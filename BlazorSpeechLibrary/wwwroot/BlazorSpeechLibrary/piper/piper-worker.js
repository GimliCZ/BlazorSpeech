// piper-worker.js – Piper (VITS) synthesis off the main thread.
//
// Phonemization: espeak-ng compiled to WASM (piper_phonemize).
// Inference:     ONNX Runtime Web, WASM backend.
// The runtime is loaded from this worker's own folder. Voice files come from the
// URLs the page passes in (by default the pinned piper-voices revision on
// Hugging Face) and are verified by SHA-256 before use; see piper-store.js.
//
// Protocol (main → worker):
//   { type: "configure", maxLoadedModels?, maxCachedVoices? }
//   { type: "load", loadId, voice }            → { type: "loaded", loadId } | { type: "loadError", loadId, message }
//   { type: "unload", modelId }                → { type: "unloaded", modelId }
//   { type: "synth", jobId, voice, text, lengthFactor, speakerId }
//                                              → { type: "chunk", jobId, samples, sampleRate }* then
//                                                { type: "done", jobId } | { type: "error", jobId, message }
//   { type: "cancel", jobId }
// voice = { key, modelId, model: { url, sha256?, size? }, config: { url, sha256?, size? } }
//         (absolute URLs; modelId identifies the model files)
// The worker also posts { type: "unloaded", modelId } when it evicts a model.

import * as ort from "./vendor/ort/ort.wasm.bundle.min.mjs";
import createPiperPhonemize from "./vendor/phonemize/piper_phonemize.mjs";
import { splitText } from "./piper-text.js";
import { clearCache, DEFAULT_MAX_CACHED_VOICES, loadFile, parseVoiceConfig, retainRecentVoices } from "./piper-store.js";

const vendorUrl = path => new URL(`./vendor/${path}`, import.meta.url).href;

/**
 * The phonemizer copies its JSON argument onto a 64 KB stack, so long texts
 * are phonemized in batches of at most this many UTF-8 bytes.
 */
const MAX_PHONEMIZE_BATCH_BYTES = 8 * 1024;

ort.env.wasm.wasmPaths = { wasm: vendorUrl("ort/ort-wasm-simd-threaded.wasm") };
// Threads need cross-origin isolation (SharedArrayBuffer); OBS pages usually are not.
ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
    : 1;
ort.env.wasm.proxy = false;

const CANCELLED = Symbol("cancelled");
const utf8 = new TextEncoder();

let maxLoadedModels = 2;
/** Voices kept in the browser's cache; 0 = don't use the cache. */
let maxCachedVoices = DEFAULT_MAX_CACHED_VOICES;
/** SHA-256 → count of loads in progress; their cached files are not evicted meanwhile. */
const loadingHashes = new Map();

/**
 * modelId → { promise, refs, retired, disposed }, least recently used first.
 * refs counts queued/running jobs; a model is released only when retired and unused.
 */
const models = new Map();

/** jobId → { cancelled, cancel(), signal } for queued and running jobs. */
const jobs = new Map();

/** Inference runs one job at a time (an ORT session can't run concurrently). */
let queue = Promise.resolve();

let phonemizeAssets = null;

self.onmessage = ({ data: msg }) => {
    switch (msg?.type) {
        case "configure":
            if (Number.isInteger(msg.maxLoadedModels) && msg.maxLoadedModels > 0) {
                maxLoadedModels = msg.maxLoadedModels;
                evict();
            }
            if (Number.isInteger(msg.maxCachedVoices) && msg.maxCachedVoices >= 0)
                maxCachedVoices = msg.maxCachedVoices;
            break;
        case "load": {
            const entry = getModel(msg.voice);
            entry.promise.then(
                () => post({ type: "loaded", loadId: msg.loadId }),
                err => post({ type: "loadError", loadId: msg.loadId, message: describe(err) }));
            break;
        }
        case "unload": {
            const entry = models.get(msg.modelId);
            if (entry)
                retire(msg.modelId, entry);
            break;
        }
        case "synth": {
            const job = createJob(msg.jobId);
            // Start loading now, outside the queue; only inference is serialized.
            const entry = getModel(msg.voice);
            entry.refs++;
            queue = queue.then(() => synth(msg, job, entry));
            break;
        }
        case "cancel":
            // Unknown ids (already finished jobs) are ignored, so nothing accumulates.
            jobs.get(msg.jobId)?.cancel();
            break;
    }
};

function post(msg, transfer) {
    self.postMessage(msg, transfer ?? []);
}

function describe(err) {
    return String(err?.message ?? err);
}

function createJob(jobId) {
    let resolveCancel;
    const job = {
        cancelled: false,
        signal: new Promise(resolve => { resolveCancel = resolve; }).then(() => CANCELLED)
    };
    job.cancel = () => {
        job.cancelled = true;
        resolveCancel();
    };
    jobs.set(jobId, job);
    return job;
}

/* ---------- models ---------- */

function getModel(voice) {
    let entry = models.get(voice.modelId);
    if (entry) {
        // Refresh LRU position.
        models.delete(voice.modelId);
        models.set(voice.modelId, entry);
        return entry;
    }

    entry = { promise: loadModel(voice), refs: 0, retired: false, disposed: false };
    models.set(voice.modelId, entry);
    entry.promise.catch(() => {
        // Let the next request try again.
        if (models.get(voice.modelId) === entry)
            models.delete(voice.modelId);
    });
    evict();
    return entry;
}

/** Drop least-recently-used models above the limit, except ones jobs are waiting for. */
function evict() {
    for (const [modelId, entry] of models) {
        if (models.size <= maxLoadedModels)
            break;
        if (entry.refs > 0)
            continue;
        retire(modelId, entry);
    }
}

function retire(modelId, entry) {
    if (models.get(modelId) === entry)
        models.delete(modelId);
    if (!entry.retired) {
        entry.retired = true;
        post({ type: "unloaded", modelId });
    }
    disposeIfUnused(entry);
}

function disposeIfUnused(entry) {
    if (!entry.retired || entry.refs > 0 || entry.disposed)
        return;
    entry.disposed = true;
    entry.promise.then(m => m.session.release?.()).catch(() => {});
}

async function loadModel({ key, model, config }) {
    // Hash-verified (and cached) when the voice carries SHA-256 values; see piper-store.js.
    const cache = maxCachedVoices > 0 ? undefined : null;   // undefined = the browser's Cache API
    const hashes = [model.sha256, config.sha256].filter(Boolean);
    for (const h of hashes)
        loadingHashes.set(h, (loadingHashes.get(h) ?? 0) + 1);
    try {
        return await loadVerified({ key, model, config }, cache);
    } finally {
        for (const h of hashes) {
            const n = loadingHashes.get(h) - 1;
            if (n > 0)
                loadingHashes.set(h, n);
            else
                loadingHashes.delete(h);
        }
    }
}

async function loadVerified({ key, model, config }, cache) {
    const [configBytes, modelBytes] = await Promise.all([
        loadFile(config, { kind: "config", caches: cache }),
        loadFile(model, { kind: "model", caches: cache })
    ]).catch(err => {
        throw new Error(`Voice '${key}': ${describe(err)}`);
    });
    if (model.sha256 && config.sha256) {
        // Keep only the most recently used voices cached (default: this one).
        const retain = maxCachedVoices > 0
            ? retainRecentVoices({ model: model.sha256, config: config.sha256 }, maxCachedVoices, undefined, loadingHashes)
            : clearCache();
        retain.catch(err => console.warn("CLEAN SPEECH: Piper cache cleanup failed:", err?.message ?? err));
    }
    const parsed = parseVoiceConfig(configBytes, config.url);
    const session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all"
    });
    return { session, config: parsed };
}

/* ---------- phonemizer ---------- */

function getPhonemizeAssets() {
    phonemizeAssets ??= (async () => {
        const wasmResponse = await fetch(vendorUrl("phonemize/piper_phonemize.wasm"));
        if (!wasmResponse.ok)
            throw new Error(`piper_phonemize.wasm returned HTTP ${wasmResponse.status}`);
        const dataResponse = await fetch(vendorUrl("phonemize/piper_phonemize.data"));
        if (!dataResponse.ok)
            throw new Error(`piper_phonemize.data returned HTTP ${dataResponse.status}`);
        const [wasmModule, data] = await Promise.all([
            WebAssembly.compile(await wasmResponse.arrayBuffer()),
            dataResponse.arrayBuffer()
        ]);
        return { wasmModule, data };
    })();
    phonemizeAssets.catch(() => { phonemizeAssets = null; });
    return phonemizeAssets;
}

/**
 * Phoneme ids for each text chunk. A fresh Emscripten instance per call keeps
 * espeak-ng state clean; the compiled module and data file are shared.
 * @returns {Promise<number[][]>}
 */
async function phonemize(chunks, espeakVoice) {
    const { wasmModule, data } = await getPhonemizeAssets();
    const lines = [];
    const errors = [];

    // Emscripten only catches synchronous instantiateWasm errors; surface async ones.
    let failInstantiate;
    const instantiateFailed = new Promise((_, reject) => { failInstantiate = reject; });
    instantiateFailed.catch(() => {});

    const instance = await Promise.race([
        createPiperPhonemize({
            print: line => lines.push(line),
            printErr: line => errors.push(line),
            locateFile: file => vendorUrl(`phonemize/${file}`),
            getPreloadedPackage: () => data,
            instantiateWasm(imports, receiveInstance) {
                WebAssembly.instantiate(wasmModule, imports)
                    .then(inst => receiveInstance(inst, wasmModule))
                    .catch(failInstantiate);
                return {};
            }
        }),
        instantiateFailed
    ]);

    instance.callMain([
        "-l", espeakVoice,
        "--input", JSON.stringify(chunks.map(text => ({ text }))),
        "--espeak_data", "/espeak-ng-data"
    ]);

    const results = [];
    for (const line of lines) {
        try {
            const parsed = JSON.parse(line);
            if (Array.isArray(parsed?.phoneme_ids))
                results.push(parsed.phoneme_ids);
        } catch {
            // not a result line
        }
    }

    if (results.length !== chunks.length)
        throw new Error(`Phonemizer returned ${results.length} results for ${chunks.length} chunks` +
            (errors.length ? `: ${errors.join(" ")}` : ""));
    return results;
}

/** Group chunks so each phonemizer call stays under MAX_PHONEMIZE_BATCH_BYTES. The first chunk goes alone. */
function* phonemizeBatches(chunks) {
    let batch = [];
    let bytes = 0;
    for (let i = 0; i < chunks.length; i++) {
        const cost = utf8.encode(JSON.stringify({ text: chunks[i] })).length + 1;
        if (batch.length && (i === 1 || bytes + cost > MAX_PHONEMIZE_BATCH_BYTES)) {
            yield batch;
            batch = [];
            bytes = 0;
        }
        batch.push(chunks[i]);
        bytes += cost;
    }
    if (batch.length)
        yield batch;
}

/* ---------- synthesis ---------- */

async function synth({ jobId, text, lengthFactor, speakerId }, job, entry) {
    try {
        if (job.cancelled)
            return;

        const model = await Promise.race([entry.promise, job.signal]);
        if (model === CANCELLED || job.cancelled)
            return;

        const { session, config } = model;
        const chunks = splitText(text);
        const inference = config.inference ?? {};
        const factor = Number.isFinite(lengthFactor) && lengthFactor > 0 ? lengthFactor : 1;
        const scales = new Float32Array([
            inference.noise_scale ?? 0.667,
            (inference.length_scale ?? 1) * factor,
            inference.noise_w ?? 0.8
        ]);
        const sampleRate = config.audio?.sample_rate ?? 22050;
        const multiSpeaker = session.inputNames.includes("sid");
        const espeakVoice = config.espeak?.voice ?? "en-us";

        for (const batch of phonemizeBatches(chunks)) {
            const ids = await Promise.race([phonemize(batch, espeakVoice), job.signal]);
            if (ids === CANCELLED || job.cancelled)
                return;

            for (const phonemeIds of ids) {
                if (job.cancelled)
                    return;
                if (phonemeIds.length === 0)
                    continue;

                const feeds = {
                    input: new ort.Tensor("int64", BigInt64Array.from(phonemeIds, BigInt), [1, phonemeIds.length]),
                    input_lengths: new ort.Tensor("int64", BigInt64Array.of(BigInt(phonemeIds.length)), [1]),
                    scales: new ort.Tensor("float32", scales, [3])
                };
                if (multiSpeaker)
                    feeds.sid = new ort.Tensor("int64", BigInt64Array.of(BigInt(speakerId ?? 0)), [1]);

                const results = await session.run(feeds);
                const output = results.output ?? results[session.outputNames[0]];
                // Copy into an own buffer so it can be transferred without touching WASM memory.
                const samples = Float32Array.from(output.data);

                if (job.cancelled)
                    return;
                post({ type: "chunk", jobId, samples, sampleRate }, [samples.buffer]);
            }
        }

        post({ type: "done", jobId });
    } catch (err) {
        if (!job.cancelled)
            post({ type: "error", jobId, message: describe(err) });
    } finally {
        jobs.delete(jobId);
        entry.refs--;
        disposeIfUnused(entry);
        evict();
    }
}

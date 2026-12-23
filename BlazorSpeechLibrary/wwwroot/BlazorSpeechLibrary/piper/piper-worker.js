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
//   { type: "synth", jobId, voice, text, lengthFactor, speaker?, defaultSpeaker?, lengthScale?, noiseScale?, noiseW?, normalizeAudio? }
//                                              → { type: "chunk", jobId, samples, sampleRate, endsSentence }* then
//                                                { type: "done", jobId } | { type: "error", jobId, message }
//   { type: "cancel", jobId }
// voice = { key, modelId, model: { url, sha256?, size? }, config: { url, sha256?, size? } }
//         (absolute URLs; modelId identifies the model files)
// speaker and defaultSpeaker (used when speaker is missing or unknown) are an id or a
// name from the config's speaker_id_map; the other settings
// default to the config's. The worker also posts { type: "unloaded", modelId }
// when it evicts a model. While it downloads a model (not when the browser's cache has it):
// { type: "download", modelId, key, received, total? }* (0 bytes when the request starts), then { type: "downloadEnd", modelId, key, error? }
// once the model is ready to speak or failed.

import * as ort from "./vendor/ort/ort.wasm.bundle.min.mjs";
import createPiperPhonemize from "./vendor/phonemize/piper_phonemize.mjs";
import { hasSound, idAdapter, parsePhonemizerOutput } from "./piper-phonemes.js";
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

/** Slowest speech; more would need gigabytes of memory for one sentence. */
const MAX_LENGTH_SCALE = 10;

/** Shortest time between two "download" messages of a model. */
const DOWNLOAD_REPORT_MS = 250;

const CANCELLED = Symbol("cancelled");
const utf8 = new TextEncoder();

let maxLoadedModels = 2;
/** Voices kept in the browser's cache; 0 = don't use the cache. */
let maxCachedVoices = DEFAULT_MAX_CACHED_VOICES;
/** SHA-256 → count of loads in progress; their cached files are not evicted meanwhile. */
const loadingHashes = new Map();

/**
 * modelId → { promise, refs, loading, retired, disposed }, least recently used first.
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
            if (Number.isInteger(msg.maxCachedVoices) && msg.maxCachedVoices >= 0) {
                maxCachedVoices = msg.maxCachedVoices;
                lastUsed = "";
            }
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

    entry = {
        promise: loadModel(voice),
        refs: 0,
        loading: true,
        retired: false,
        disposed: false,
        hashes: [voice.model?.sha256, voice.config?.sha256].filter(Boolean)
    };
    models.set(voice.modelId, entry);
    entry.promise.catch(() => {
        // Let the next request try again.
        if (models.get(voice.modelId) === entry)
            models.delete(voice.modelId);
    }).then(() => {
        entry.loading = false;
        evict();
    });
    evict();
    return entry;
}

/** Drop least-recently-used models above the limit, except ones jobs are waiting for. */
function evict() {
    for (const [modelId, entry] of models) {
        if (models.size <= maxLoadedModels)
            break;
        // Dropping a model that is still loading would only make the next text download it again.
        if (entry.refs > 0 || entry.loading)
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

async function loadModel({ key, modelId, model, config }) {
    // Hash-verified (and cached) when the voice carries SHA-256 values; see piper-store.js.
    // Only fully hashed voices are cached (so the cache limit can track them), and only when
    // caching is on; maxCachedVoices 0 also keeps them out of the HTTP cache.
    const cacheable = !!(model.sha256 && config.sha256);
    const cache = cacheable && maxCachedVoices > 0
        ? {}                                                   // the browser's Cache API
        : { caches: null, cacheMode: cacheable ? "no-store" : undefined };
    const hashes = [model.sha256, config.sha256].filter(Boolean);
    for (const h of hashes)
        loadingHashes.set(h, (loadingHashes.get(h) ?? 0) + 1);
    let reported = 0;   // time of the last report; 0 = nothing was downloaded
    let settled = false;
    const onProgress = (received, total) => {
        const now = Date.now();
        // The model may still arrive after its config failed; that load is over.
        if (settled || now - reported < DOWNLOAD_REPORT_MS)
            return;
        reported = now;
        post({ type: "download", modelId, key, received, total: total ?? model.size });
    };
    let error;
    try {
        return await loadVerified({ key, model, config }, cache, onProgress);
    } catch (err) {
        error = describe(err);
        throw err;
    } finally {
        settled = true;
        if (reported)
            post({ type: "downloadEnd", modelId, key, error });
        for (const h of hashes) {
            const n = loadingHashes.get(h) - 1;
            if (n > 0)
                loadingHashes.set(h, n);
            else
                loadingHashes.delete(h);
        }
    }
}

async function loadVerified({ key, model, config }, cache, onProgress) {
    const [configBytes, modelBytes] = await Promise.all([
        loadFile(config, { kind: "config", ...cache }),
        loadFile(model, { kind: "model", onProgress, ...cache })
    ]).catch(err => {
        throw new Error(`Voice '${key}': ${describe(err)}`);
    });
    const parsed = parseVoiceConfig(configBytes, config.url);
    const session = await ort.InferenceSession.create(modelBytes, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all"
    });
    // Only a voice that actually works counts as used (and may evict others).
    markUsed({ model, config });
    return { session, config: parsed };
}

let lastUsed = "";

/**
 * Files never deleted by a cleanup: those of loads in progress (another load may be
 * writing them) and of models in memory (a voice that keeps speaking from memory
 * must not lose its cached files to a one-off load of another voice).
 */
const keepNow = {
    has(hash) {
        if (loadingHashes.has(hash))
            return true;
        for (const entry of models.values()) {
            if (entry.hashes.includes(hash))
                return true;
        }
        return false;
    }
};

/**
 * Keep only the most recently *used* voices cached: called when a model
 * loads and whenever a loaded model speaks, so a voice that keeps speaking
 * from memory is not evicted by a one-off load of another voice.
 */
function markUsed({ model, config }) {
    if (!model?.sha256 || !config?.sha256)
        return;
    const id = `${model.sha256}|${config.sha256}|${maxCachedVoices}`;
    if (id === lastUsed)
        return;
    lastUsed = id;
    const retain = maxCachedVoices > 0
        ? withCacheLock(() => retainRecentVoices({ model: model.sha256, config: config.sha256 }, maxCachedVoices, undefined, keepNow))
        : clearCache();
    retain.catch(err => {
        lastUsed = "";
        console.warn("CLEAN SPEECH: Piper cache cleanup failed:", err?.message ?? err);
    });
}

/** Serialize cache cleanups across pages and OBS sources of this origin (Web Locks), where available. */
function withCacheLock(fn) {
    const locks = self.navigator?.locks;
    return locks ? locks.request("BlazorSpeech.piper.cache", fn) : fn();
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
            printErr: line => {
                lines.push(line);
                errors.push(line);
            },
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

    const results = parsePhonemizerOutput(lines);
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

/** The id of a speaker given by name or number; the fallback when none is given or it doesn't exist. */
function resolveSpeaker(config, speaker, fallback) {
    if (speaker === undefined || speaker === null || speaker === "")
        return fallback;
    const map = config.speaker_id_map ?? {};
    if (typeof speaker === "string" && Object.hasOwn(map, speaker))
        return map[speaker];
    const id = typeof speaker === "string" && /^\d+$/.test(speaker) ? Number(speaker) : speaker;
    if (Number.isInteger(id) && id >= 0 && id < (config.num_speakers ?? 1))
        return id;
    console.warn(`CLEAN SPEECH: this Piper voice has no speaker '${speaker}'; using its default speaker.`);
    return fallback;
}

/** Scale to full volume, like Piper's normalize_audio. */
function normalize(samples) {
    let peak = 0;
    for (const s of samples)
        peak = Math.max(peak, Math.abs(s));
    if (peak < 1e-8)
        return;
    for (let i = 0; i < samples.length; i++)
        samples[i] /= peak;
}

async function synth({ jobId, voice, text, lengthFactor, speaker, defaultSpeaker, lengthScale, noiseScale, noiseW, normalizeAudio }, job, entry) {
    try {
        if (job.cancelled)
            return;

        const model = await Promise.race([entry.promise, job.signal]);
        if (model === CANCELLED || job.cancelled)
            return;

        const { session, config } = model;
        markUsed(voice);
        const espeakVoice = config.espeak?.voice ?? "en-us";
        const chunks = splitText(text, espeakVoice);
        const inference = config.inference ?? {};
        const factor = Number.isFinite(lengthFactor) && lengthFactor > 0 ? lengthFactor : 1;
        const scales = new Float32Array([
            noiseScale ?? inference.noise_scale ?? 0.667,
            Math.min(MAX_LENGTH_SCALE, (lengthScale ?? inference.length_scale ?? 1) * factor),
            noiseW ?? inference.noise_w ?? 0.8
        ]);
        const sampleRate = config.audio?.sample_rate ?? 22050;
        const speakerId = session.inputNames.includes("sid")
            ? resolveSpeaker(config, speaker, resolveSpeaker(config, defaultSpeaker, config.default_speaker_id ?? 0))
            : undefined;
        const adapt = idAdapter(config);

        let next = 0;   // index into chunks
        for (const batch of phonemizeBatches(chunks.map(c => c.text))) {
            const ids = await Promise.race([phonemize(batch, espeakVoice), job.signal]);
            if (ids === CANCELLED || job.cancelled)
                return;

            for (const rawIds of ids) {
                if (job.cancelled)
                    return;
                const { endsSentence } = chunks[next++];
                const phonemeIds = adapt(rawIds);
                if (!hasSound(phonemeIds))
                    continue;

                const feeds = {
                    input: new ort.Tensor("int64", BigInt64Array.from(phonemeIds, BigInt), [1, phonemeIds.length]),
                    input_lengths: new ort.Tensor("int64", BigInt64Array.of(BigInt(phonemeIds.length)), [1]),
                    scales: new ort.Tensor("float32", scales, [3])
                };
                if (speakerId !== undefined)
                    feeds.sid = new ort.Tensor("int64", BigInt64Array.of(BigInt(speakerId)), [1]);

                const results = await session.run(feeds);
                const output = results.output ?? results[session.outputNames[0]];
                // Copy into an own buffer so it can be transferred without touching WASM memory.
                const samples = Float32Array.from(output.data);
                if (normalizeAudio)
                    normalize(samples);

                if (job.cancelled)
                    return;
                post({ type: "chunk", jobId, samples, sampleRate, endsSentence }, [samples.buffer]);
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

// piper-worker.js – Piper (VITS) synthesis off the main thread.
//
// Phonemization: espeak-ng compiled to WASM (piper_phonemize).
// Inference:     ONNX Runtime Web, WASM backend.
// Every file is loaded from this worker's own folder or from the voice URLs the
// page passes in; nothing is fetched from the internet.
//
// Protocol (main → worker):
//   { type: "configure", maxLoadedModels }
//   { type: "load",   voice }                       → { type: "loaded", key } | { type: "loadError", key, message }
//   { type: "synth",  jobId, voice, text, lengthFactor, speakerId }
//                                                   → { type: "chunk", jobId, samples, sampleRate }* then
//                                                     { type: "done", jobId } | { type: "error", jobId, message }
//   { type: "cancel", jobId }
// voice = { key, modelUrl, configUrl } (absolute URLs)

import * as ort from "./vendor/ort/ort.wasm.bundle.min.mjs";
import createPiperPhonemize from "./vendor/phonemize/piper_phonemize.mjs";

const vendorUrl = path => new URL(`./vendor/${path}`, import.meta.url).href;

/** Longest text handed to one inference run; shorter chunks start playing sooner. */
const MAX_CHUNK_CHARS = 250;

ort.env.wasm.wasmPaths = { wasm: vendorUrl("ort/ort-wasm-simd-threaded.wasm") };
// Threads need cross-origin isolation (SharedArrayBuffer); OBS pages usually are not.
ort.env.wasm.numThreads = self.crossOriginIsolated
    ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1))
    : 1;
ort.env.wasm.proxy = false;

let maxLoadedModels = 2;

/** key → Promise<{ session, config }>, in least-recently-used order. */
const models = new Map();

/** Jobs cancelled by the page. */
const cancelled = new Set();

/** Inference runs one job at a time (an ORT session can't run concurrently). */
let queue = Promise.resolve();

let phonemizeAssets = null;

/** Voice used by the running job; never evicted while in use. */
let activeKey = null;

self.onmessage = ({ data: msg }) => {
    switch (msg?.type) {
        case "configure":
            if (Number.isInteger(msg.maxLoadedModels) && msg.maxLoadedModels > 0)
                maxLoadedModels = msg.maxLoadedModels;
            break;
        case "load":
            getModel(msg.voice).then(
                () => post({ type: "loaded", key: msg.voice.key }),
                err => post({ type: "loadError", key: msg.voice.key, message: describe(err) }));
            break;
        case "synth":
            queue = queue.then(() => synth(msg));
            break;
        case "cancel":
            cancelled.add(msg.jobId);
            break;
    }
};

function post(msg, transfer) {
    self.postMessage(msg, transfer ?? []);
}

function describe(err) {
    return String(err?.message ?? err);
}

/* ---------- models ---------- */

function getModel(voice) {
    let entry = models.get(voice.key);
    if (entry) {
        // Refresh LRU position.
        models.delete(voice.key);
        models.set(voice.key, entry);
        return entry;
    }

    entry = loadModel(voice);
    models.set(voice.key, entry);
    entry.catch(() => {
        if (models.get(voice.key) === entry)
            models.delete(voice.key);
    });

    evict();
    return entry;
}

/** Drop least-recently-used models above the limit, except the one in use. */
function evict() {
    for (const [key, entry] of models) {
        if (models.size <= maxLoadedModels)
            break;
        if (key === activeKey)
            continue;
        models.delete(key);
        entry.then(m => m.session.release?.()).catch(() => {});
    }
}

async function loadModel({ key, modelUrl, configUrl }) {
    const [configResponse, modelResponse] = await Promise.all([fetch(configUrl), fetch(modelUrl)]);
    if (!configResponse.ok)
        throw new Error(`Voice '${key}': config ${configUrl} returned HTTP ${configResponse.status}`);
    if (!modelResponse.ok)
        throw new Error(`Voice '${key}': model ${modelUrl} returned HTTP ${modelResponse.status}`);

    const config = await configResponse.json();
    if (config.phoneme_type && config.phoneme_type !== "espeak")
        throw new Error(`Voice '${key}': phoneme_type '${config.phoneme_type}' is not supported (espeak only)`);

    const model = new Uint8Array(await modelResponse.arrayBuffer());
    const session = await ort.InferenceSession.create(model, {
        executionProviders: ["wasm"],
        graphOptimizationLevel: "all"
    });
    return { session, config };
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

    const instance = await createPiperPhonemize({
        print: line => lines.push(line),
        printErr: line => errors.push(line),
        locateFile: file => vendorUrl(`phonemize/${file}`),
        getPreloadedPackage: () => data,
        instantiateWasm(imports, receiveInstance) {
            WebAssembly.instantiate(wasmModule, imports).then(inst => receiveInstance(inst, wasmModule));
            return {};
        }
    });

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

/* ---------- synthesis ---------- */

async function synth({ jobId, voice, text, lengthFactor, speakerId }) {
    if (cancelled.delete(jobId))
        return;

    activeKey = voice.key;
    try {
        const { session, config } = await getModel(voice);
        const chunks = splitText(text);
        if (chunks.length === 0) {
            post({ type: "done", jobId });
            return;
        }

        const ids = await phonemize(chunks, config.espeak?.voice ?? "en-us");
        const inference = config.inference ?? {};
        const factor = Number.isFinite(lengthFactor) && lengthFactor > 0 ? lengthFactor : 1;
        const scales = new Float32Array([
            inference.noise_scale ?? 0.667,
            (inference.length_scale ?? 1) * factor,
            inference.noise_w ?? 0.8
        ]);
        const sampleRate = config.audio?.sample_rate ?? 22050;
        const multiSpeaker = session.inputNames.includes("sid");

        for (const phonemeIds of ids) {
            if (cancelled.has(jobId))
                break;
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

            if (cancelled.has(jobId))
                break;
            post({ type: "chunk", jobId, samples, sampleRate }, [samples.buffer]);
        }

        if (!cancelled.has(jobId))
            post({ type: "done", jobId });
    } catch (err) {
        if (!cancelled.has(jobId))
            post({ type: "error", jobId, message: describe(err) });
    } finally {
        cancelled.delete(jobId);
        activeKey = null;
        evict();
    }
}

/**
 * Split text into sentence-sized chunks of at most MAX_CHUNK_CHARS, so the
 * first sentence plays while the rest is still being synthesized.
 */
function splitText(text) {
    const trimmed = String(text ?? "").trim();
    if (!trimmed)
        return [];

    const sentences = trimmed.match(/[^.!?…\n]+[.!?…]*\s*|[.!?…\n]+\s*/g) ?? [trimmed];
    const chunks = [];
    let current = "";

    const flush = () => {
        const c = current.trim();
        if (c)
            chunks.push(c);
        current = "";
    };

    for (const sentence of sentences) {
        if (sentence.length > MAX_CHUNK_CHARS) {
            flush();
            let piece = "";
            for (const word of sentence.split(/\s+/)) {
                if (!word)
                    continue;
                if (piece && piece.length + 1 + word.length > MAX_CHUNK_CHARS) {
                    chunks.push(piece);
                    piece = word;
                } else {
                    piece = piece ? `${piece} ${word}` : word;
                }
            }
            current = piece;
            continue;
        }

        // Keep the first chunk short (one sentence) for low latency.
        if (current && (chunks.length === 0 || current.length + sentence.length > MAX_CHUNK_CHARS))
            flush();
        current += sentence;
    }
    flush();
    return chunks;
}

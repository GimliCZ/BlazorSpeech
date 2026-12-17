// piper-provider.js – offline Piper (VITS) engine for BlazorSpeech.
//
// Synthesis runs in a Web Worker (espeak-ng phonemizer + ONNX Runtime Web,
// both WASM), audio plays through Web Audio. All files come from the page's
// own origin: the runtime from this folder, the voice from the URLs passed to
// addPiperVoice(). Cross-origin voice URLs are rejected, so nothing is
// downloaded from the internet at runtime.
//
// Usage:
//   import { addPiperVoice } from "/_content/BlazorSpeech.Piper/piper-provider.js";
//   addPiperVoice({
//       key: "cs_CZ-jirka-medium",              // unique; becomes VoiceInfo.Id "piper:cs_CZ-jirka-medium"
//       name: "Jirka (Piper)",
//       lang: "cs-CZ",
//       modelUrl: "/voices/cs_CZ-jirka-medium.onnx",
//       configUrl: "/voices/cs_CZ-jirka-medium.onnx.json",
//       preload: true                           // load the model now instead of on first use
//   });
//
// The engine registers itself with BlazorSpeech (engine id "piper") on first use.
// Mapping of SpeechSynthesisUtterance-style options:
//   rate   → Piper length_scale (tempo changes, pitch stays)
//   pitch  → playback rate, with length_scale compensating so tempo stays (approximation)
//   volume → gain

import { registerProvider } from "../BlazorSpeech/BlazorSpeechLibrary/cleanspeech.min.js";

const ENGINE_ID = "piper";
const INSTANCE_KEY = Symbol.for("BlazorSpeech.piper");
const KEY_PATTERN = /^[A-Za-z0-9_.\-]+$/;

const clamp = (value, min, max, fallback) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

function absoluteUrl(url) {
    return new URL(url, globalThis.document?.baseURI ?? globalThis.location?.href).href;
}

export class PiperProvider {
    /**
     * @param {object} [options]
     * @param {number} [options.maxLoadedModels=2] - models kept in memory (each 20–120 MB)
     * @param {boolean} [options.allowCrossOrigin=false] - allow voice files from other origins
     */
    constructor(options = {}) {
        this.id = ENGINE_ID;
        /** @type {(() => void) | null} set by BlazorSpeech */
        this.onvoiceschanged = null;

        this._options = {
            maxLoadedModels: 2,
            allowCrossOrigin: false,
            ...options
        };

        /** @type {Map<string, object>} key → voice descriptor */
        this._voices = new Map();
        /** @type {Map<string, {promise: Promise<void>, resolve: Function, reject: Function}>} */
        this._loads = new Map();

        this._worker = null;
        this._audio = null;
        this._job = null;
        this._jobSeq = 0;
        this._disposed = false;
    }

    /* ---------- voices ---------- */

    /**
     * @param {object} voice
     * @param {string} voice.key
     * @param {string} voice.name
     * @param {string} voice.lang - BCP 47, e.g. "cs-CZ"
     * @param {string} voice.modelUrl - .onnx file
     * @param {string} voice.configUrl - .onnx.json file
     * @param {number} [voice.speakerId] - for multi-speaker models
     * @param {boolean} [voice.isDefault]
     * @param {boolean} [voice.preload]
     */
    addVoice(voice) {
        this._throwIfDisposed();
        if (!voice || typeof voice.key !== "string" || !KEY_PATTERN.test(voice.key))
            throw new Error("Piper voice needs a key made of letters, digits, '_', '-' or '.'");
        for (const field of ["name", "lang", "modelUrl", "configUrl"]) {
            if (typeof voice[field] !== "string" || !voice[field])
                throw new Error(`Piper voice '${voice.key}' is missing ${field}`);
        }

        const modelUrl = absoluteUrl(voice.modelUrl);
        const configUrl = absoluteUrl(voice.configUrl);
        if (!this._options.allowCrossOrigin) {
            const origin = globalThis.location?.origin;
            for (const url of [modelUrl, configUrl]) {
                if (origin && new URL(url).origin !== origin)
                    throw new Error(`Piper voice '${voice.key}': ${url} is not on this origin (${origin}). ` +
                        "Voices must be served by the app itself.");
            }
        }

        const previous = this._voices.get(voice.key);
        if (previous && (previous.modelUrl !== modelUrl || previous.configUrl !== configUrl))
            this._loads.delete(voice.key);

        this._voices.set(voice.key, {
            key: voice.key,
            name: voice.name,
            lang: voice.lang,
            modelUrl,
            configUrl,
            speakerId: Number.isInteger(voice.speakerId) ? voice.speakerId : undefined,
            isDefault: !!voice.isDefault
        });
        this.onvoiceschanged?.();

        if (voice.preload)
            this.preload(voice.key).catch(err => console.error(`CLEAN SPEECH: Piper voice '${voice.key}' failed to load:`, err));
    }

    removeVoice(key) {
        if (!this._voices.delete(key))
            return;
        this._loads.delete(key);
        this.onvoiceschanged?.();
    }

    /**
     * Load a voice model ahead of time so the first sentence has no load delay.
     * @returns {Promise<void>}
     */
    preload(key) {
        this._throwIfDisposed();
        const voice = this._voices.get(key);
        if (!voice)
            return Promise.reject(new Error(`Unknown Piper voice '${key}'`));

        let load = this._loads.get(key);
        if (!load) {
            load = {};
            load.promise = new Promise((resolve, reject) => {
                load.resolve = resolve;
                load.reject = reject;
            });
            this._loads.set(key, load);
            this._post({ type: "load", voice: this._workerVoice(voice) });
        }
        return load.promise;
    }

    /* ---------- provider contract ---------- */

    init() {
        // Voices are declared by addVoice(), nothing to discover.
        return Promise.resolve();
    }

    getVoices() {
        return [...this._voices.values()].map(v => ({
            name: v.name,
            lang: v.lang,
            voiceUri: v.key,
            isDefault: v.isDefault,
            isLocalService: true
        }));
    }

    speak(item, voice, handlers) {
        this._throwIfDisposed();

        const descriptor = (voice && this._voices.get(voice.voiceUri)) ?? this._fallbackVoice(item.lang);
        if (!descriptor) {
            handlers.onerror(new Error("No Piper voice available"));
            return;
        }

        this.cancel();

        const rate = clamp(item.rate, 0.25, 4, 1);
        const pitch = clamp(item.pitch, 0.5, 2, 1);
        const volume = clamp(item.volume, 0, 1, 1);

        const ctx = this._audioContext();
        const gain = ctx.createGain();
        gain.gain.value = volume;
        gain.connect(ctx.destination);

        const job = {
            id: ++this._jobSeq,
            handlers,
            gain,
            // Playing faster raises pitch; synthesizing longer keeps the tempo.
            playbackRate: pitch,
            sources: new Set(),
            nextTime: 0,
            started: false,
            synthDone: false
        };
        this._job = job;

        // Autoplay policies may start the context suspended.
        if (ctx.state === "suspended")
            ctx.resume().catch(() => {});

        this._post({
            type: "synth",
            jobId: job.id,
            voice: this._workerVoice(descriptor),
            text: item.text,
            lengthFactor: pitch / rate,
            speakerId: descriptor.speakerId
        });
    }

    cancel() {
        const job = this._job;
        if (!job)
            return;
        this._job = null;
        this._worker?.postMessage({ type: "cancel", jobId: job.id });
        this._stopJobAudio(job);
    }

    pause() {
        if (this._audio && this._audio.state === "running")
            this._audio.suspend().catch(() => {});
    }

    resume() {
        if (this._audio && this._audio.state === "suspended")
            this._audio.resume().catch(() => {});
    }

    dispose() {
        if (this._disposed)
            return;
        this.cancel();
        this._disposed = true;
        this._worker?.terminate();
        this._worker = null;
        for (const load of this._loads.values())
            load.reject(new Error("Piper engine disposed"));
        this._loads.clear();
        this._audio?.close().catch(() => {});
        this._audio = null;
        this.onvoiceschanged = null;
    }

    /* ---------- internals ---------- */

    _fallbackVoice(lang) {
        const voices = [...this._voices.values()];
        const primary = (lang ?? "").replaceAll("_", "-").toLowerCase().split("-")[0];
        return voices.find(v => primary && v.lang.toLowerCase().split("-")[0] === primary)
            ?? voices.find(v => v.isDefault)
            ?? voices[0]
            ?? null;
    }

    _workerVoice(descriptor) {
        return { key: descriptor.key, modelUrl: descriptor.modelUrl, configUrl: descriptor.configUrl };
    }

    _audioContext() {
        if (!this._audio || this._audio.state === "closed")
            this._audio = new AudioContext();
        return this._audio;
    }

    _post(message) {
        if (!this._worker) {
            this._worker = new Worker(new URL("./piper-worker.js", import.meta.url), { type: "module" });
            this._worker.onmessage = ev => this._onWorkerMessage(ev.data);
            this._worker.onerror = ev => this._onWorkerCrash(ev);
            this._worker.postMessage({ type: "configure", maxLoadedModels: this._options.maxLoadedModels });
        }
        this._worker.postMessage(message);
    }

    _onWorkerMessage(msg) {
        switch (msg?.type) {
            case "loaded":
                this._loads.get(msg.key)?.resolve();
                break;
            case "loadError": {
                const load = this._loads.get(msg.key);
                this._loads.delete(msg.key);
                load?.reject(new Error(msg.message));
                break;
            }
            case "chunk":
                this._playChunk(msg);
                break;
            case "done":
                if (this._job?.id === msg.jobId) {
                    this._job.synthDone = true;
                    this._finishIfDone(this._job);
                }
                break;
            case "error":
                if (this._job?.id === msg.jobId)
                    this._fail(this._job, new Error(msg.message));
                break;
        }
    }

    _onWorkerCrash(ev) {
        ev?.preventDefault?.();
        const error = new Error(`Piper worker failed: ${ev?.message ?? "unknown error"}`);
        console.error("CLEAN SPEECH:", error);
        this._worker?.terminate();
        this._worker = null;
        for (const load of this._loads.values())
            load.reject(error);
        this._loads.clear();
        if (this._job)
            this._fail(this._job, error);
    }

    _playChunk({ jobId, samples, sampleRate }) {
        const job = this._job;
        if (!job || job.id !== jobId || !samples?.length)
            return;

        const ctx = this._audioContext();
        const buffer = ctx.createBuffer(1, samples.length, sampleRate);
        buffer.copyToChannel(samples, 0);

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = job.playbackRate;
        source.connect(job.gain);

        const startAt = Math.max(ctx.currentTime + 0.02, job.nextTime);
        job.nextTime = startAt + buffer.duration / job.playbackRate;
        job.sources.add(source);
        source.onended = () => {
            job.sources.delete(source);
            source.disconnect();
            this._finishIfDone(job);
        };
        source.start(startAt);

        if (!job.started) {
            job.started = true;
            job.handlers.onstart();
        }
    }

    _finishIfDone(job) {
        if (this._job !== job || !job.synthDone || job.sources.size > 0)
            return;
        this._job = null;
        job.gain.disconnect();
        job.handlers.onend();
    }

    _fail(job, error) {
        if (this._job === job)
            this._job = null;
        this._stopJobAudio(job);
        job.handlers.onerror(error);
    }

    _stopJobAudio(job) {
        for (const source of job.sources) {
            source.onended = null;
            try {
                source.stop();
            } catch {
                // not started yet
            }
            source.disconnect();
        }
        job.sources.clear();
        job.gain.disconnect();
    }

    _throwIfDisposed() {
        if (this._disposed)
            throw new Error("Piper engine disposed");
    }
}

/** The page-wide engine, registered with BlazorSpeech on first use. */
function engine() {
    let instance = globalThis[INSTANCE_KEY];
    if (!instance || instance._disposed) {
        instance = new PiperProvider();
        globalThis[INSTANCE_KEY] = instance;
        registerProvider(instance);
    }
    return instance;
}

/** Add (or replace) a Piper voice. See PiperProvider.addVoice. */
export function addPiperVoice(voice) {
    engine().addVoice(voice);
}

/** Remove a Piper voice by key. */
export function removePiperVoice(key) {
    globalThis[INSTANCE_KEY]?.removeVoice(key);
}

/** Load a voice model now. Resolves when it is ready to speak. */
export function preloadPiperVoice(key) {
    return engine().preload(key);
}

/**
 * Configure the engine. Call before adding voices.
 * @param {{maxLoadedModels?: number, allowCrossOrigin?: boolean}} options
 */
export function configurePiper(options) {
    const current = globalThis[INSTANCE_KEY];
    if (current && !current._disposed && (current._voices.size > 0 || current._worker))
        throw new Error("configurePiper must be called before any voice is added");
    current?.dispose();
    const instance = new PiperProvider(options);
    globalThis[INSTANCE_KEY] = instance;
    registerProvider(instance);
}

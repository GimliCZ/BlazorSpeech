// piper-provider.js – Piper (VITS) engine for BlazorSpeech, running in the browser.
//
// Synthesis runs in a Web Worker (espeak-ng phonemizer + ONNX Runtime Web,
// both WASM), audio plays through Web Audio. The runtime comes from this
// folder (the app's own origin).
//
// Voices: the library registers every voice of its catalog (piper-voices.js,
// generated from voices/catalog.json). A catalog voice is downloaded only when
// it is first used or preloaded, from the pinned piper-voices revision on
// Hugging Face (or the mirror set with configurePiper({ voiceBaseUrl })), and
// verified by SHA-256 and size before use, also when read back from the
// browser's cache. See piper-store.js.
//
// Own voices:
//   import { addPiperVoice } from "/_content/BlazorSpeech/BlazorSpeechLibrary/piper/piper-provider.js";
//   addPiperVoice({
//       key: "cs_CZ-jirka-medium",              // unique; becomes VoiceInfo.Id "piper:cs_CZ-jirka-medium"
//       name: "Jirka (Piper)",
//       lang: "cs-CZ",
//       modelUrl: "/voices/cs_CZ-jirka-medium.onnx",
//       configUrl: "/voices/cs_CZ-jirka-medium.onnx.json",
//       preload: true,                          // load the model now instead of on first use
//       modelSha256: "…", modelSize: 63201294,  // optional; required for another origin
//       configSha256: "…", configSize: 4890
//   });
//
// The engine registers itself with BlazorSpeech (engine id "piper") on first use.
// Mapping of SpeechSynthesisUtterance-style options:
//   rate   → Piper length_scale (tempo changes, pitch stays)
//   pitch  → playback rate, with length_scale compensating so tempo stays (approximation)
//   volume → gain
// Piper's own settings (SpeechOptions.Piper in C#), passed as speak({ piper: { … } })
// and ignored by other engines; each defaults to the voice's own value:
//   speaker         → who speaks in a multi-speaker voice: a name from the voice's
//                     speakers (e.g. "p239" in VCTK) or a speaker id
//   lengthScale     → 0.1–10, how long sounds are (Piper's own speed; rate divides it)
//   noiseScale      → 0–2, how much the sound varies (0 = flat, the same every time)
//   noiseW          → 0–2, how much the rhythm varies
//   sentenceSilence → 0–10, seconds of silence between sentences
//   normalizeAudio  → true: every sentence at full volume
// While a voice chosen by language or as the default is being downloaded, another
// voice in the same language speaks (see ondelay in cleanspeech.js), only until the
// voice was ready once; a voice asked for by id or name is waited for. Off in OBS,
// whose audio mixer doesn't get the browser's own voices; see
// configurePiper({ speakWhileDownloading }). onPiperDownload() reports the progress.
// Audio needs a running AudioContext. OBS allows that without user interaction;
// a normal browser tab needs a click on the page first. If audio stays blocked,
// the utterance fails with error "not-allowed" (like the browser's own voices).

import { registerProvider } from "../cleanspeech.min.js";
import { PIPER_VOICES, PIPER_VOICES_BASE_URL } from "./piper-voices.js";
import { clearCache, DEFAULT_MAX_CACHED_VOICES, pruneCache } from "./piper-store.js";

const ENGINE_ID = "piper";
const INSTANCE_KEY = Symbol.for("BlazorSpeech.piper");
const DOWNLOAD_LISTENERS_KEY = Symbol.for("BlazorSpeech.piper.downloadListeners");
// Letters of any script: piper-voices has keys like pt_PT-tugão-medium.
const KEY_PATTERN = /^[\p{L}\p{N}_.\-]+$/u;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;

/** How long a blocked (autoplay policy) AudioContext may stay suspended before the utterance fails. */
const AUTOPLAY_TIMEOUT_MS = 1500;

/** How long an utterance waits for a download before another voice may say it. */
const DOWNLOAD_GRACE_MS = 1500;

/** Page-wide download listeners; they outlive the engine instance. */
const downloadListeners = globalThis[DOWNLOAD_LISTENERS_KEY] ??= new Set();

const clamp = (value, min, max, fallback) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

function absoluteUrl(url) {
    return new URL(url, globalThis.document?.baseURI ?? globalThis.location?.href).href;
}

export class PiperProvider {
    /**
     * @param {object} [options]
     * @param {number} [options.maxLoadedModels=2] - models kept in memory (each 20–120 MB)
     * @param {boolean} [options.allowCrossOrigin=false] - allow voice files from other origins without SHA-256
     */
    constructor(options = {}) {
        this.id = ENGINE_ID;
        /** @type {(() => void) | null} set by BlazorSpeech */
        this.onvoiceschanged = null;

        this._options = {
            maxLoadedModels: 2,
            maxCachedVoices: DEFAULT_MAX_CACHED_VOICES,
            allowCrossOrigin: false,
            voiceBaseUrl: PIPER_VOICES_BASE_URL,
            // OBS: the OS plays the browser's voices outside the source, so viewers could miss the text.
            speakWhileDownloading: !globalThis.obsstudio
        };
        /** Keys of voices added by addCatalogVoices(), re-added when voiceBaseUrl changes. */
        this._catalogKeys = new Set();

        /** @type {Map<string, object>} key → voice descriptor */
        this._voices = new Map();
        /** @type {Map<string, object>} key → { id, modelId, promise, resolve, reject, settled } */
        this._loads = new Map();
        /** @type {Map<number, object>} loadId → unsettled load, also after it left _loads */
        this._pendingLoads = new Map();
        this._loadSeq = 0;
        /** @type {Map<string, {key: string, since: number, received: number, total?: number}>} modelId → running download */
        this._downloads = new Map();
        /** Models that were downloaded and ready once: a repeated download is waited for. */
        this._wasReady = new Set();

        this._worker = null;
        this._audio = null;
        this._job = null;
        this._jobSeq = 0;
        this._paused = false;
        this._disposed = false;

        this.configure(options);
    }

    /**
     * Change engine options; works at any time, also after voices were added
     * (the catalog's voices are added when Blazor starts).
     * @param {object} [options]
     * @param {number} [options.maxLoadedModels] - applies now: extra idle models are unloaded
     * @param {number} [options.maxCachedVoices] - downloaded voices kept in the browser's cache
     *   (default 1, the most recently used; a medium voice is about 60 MB). Applies from the
     *   next voice that loads or speaks; 0 turns the cache off and empties it now.
     * @param {boolean} [options.allowCrossOrigin] - applies to voices added afterwards
     * @param {string} [options.voiceBaseUrl] - where catalog voices are downloaded from: a
     *   mirror of piper-voices at the catalog's revision (same folder layout), e.g. "/piper-voices/"
     *   to serve them from the app itself. Files are still checked against the catalog's SHA-256.
     * @param {boolean} [options.speakWhileDownloading] - let another voice in the same language
     *   speak while an automatically chosen voice downloads for the first time (default: true,
     *   in OBS false)
     */
    configure(options = {}) {
        this._throwIfDisposed();
        const { maxLoadedModels, maxCachedVoices, allowCrossOrigin, voiceBaseUrl, speakWhileDownloading } = options ?? {};
        if (maxLoadedModels !== undefined) {
            if (!Number.isInteger(maxLoadedModels) || maxLoadedModels < 1)
                throw new Error("maxLoadedModels must be a whole number of at least 1");
            this._options.maxLoadedModels = maxLoadedModels;
            this._worker?.postMessage({ type: "configure", maxLoadedModels });
        }
        if (maxCachedVoices !== undefined) {
            if (!Number.isInteger(maxCachedVoices) || maxCachedVoices < 0)
                throw new Error("maxCachedVoices must be a whole number of at least 0");
            this._options.maxCachedVoices = maxCachedVoices;
            this._worker?.postMessage({ type: "configure", maxCachedVoices });
            if (maxCachedVoices === 0)
                clearCache().catch(() => {});
        }
        if (allowCrossOrigin !== undefined)
            this._options.allowCrossOrigin = !!allowCrossOrigin;
        if (speakWhileDownloading !== undefined)
            this._options.speakWhileDownloading = !!speakWhileDownloading;
        if (voiceBaseUrl !== undefined) {
            if (typeof voiceBaseUrl !== "string" || !voiceBaseUrl)
                throw new Error("voiceBaseUrl must be a URL");
            const base = absoluteUrl(voiceBaseUrl.endsWith("/") ? voiceBaseUrl : `${voiceBaseUrl}/`);
            if (!/^https?:$/.test(new URL(base).protocol))
                throw new Error("voiceBaseUrl must be an http(s) URL");
            this._options.voiceBaseUrl = base;
            const keys = [...this._catalogKeys];
            if (keys.length)
                this.addCatalogVoices(keys);
        }
    }

    /**
     * Register voices of the built-in catalog (all of them by default). They
     * download on first use; see the header of this file. A voice the app
     * added itself under a catalog key is kept (remove it first to replace it).
     * @param {string[]} [keys] - only these catalog keys
     */
    addCatalogVoices(keys) {
        this._throwIfDisposed();
        const wanted = keys ? new Set(keys) : null;
        const base = this._options.voiceBaseUrl;
        for (const entry of PIPER_VOICES) {
            if (wanted && !wanted.has(entry.key))
                continue;
            if (this._voices.has(entry.key) && !this._catalogKeys.has(entry.key))
                continue;
            const url = file => {
                const href = new URL(entry.path + file, base).href;
                // The catalog's paths are plain relative paths; never leave the pinned revision.
                if (!href.startsWith(base))
                    throw new Error(`Piper catalog voice '${entry.key}': path leaves ${base}`);
                return href;
            };
            this.addVoice({
                key: entry.key,
                name: entry.name,
                lang: entry.lang,
                modelUrl: url(".onnx"),
                modelSha256: entry.model.sha256,
                modelSize: entry.model.size,
                configUrl: url(".onnx.json"),
                configSha256: entry.config.sha256,
                configSize: entry.config.size,
                speakers: entry.speakers,
                defaultSpeaker: entry.defaultSpeaker
            });
            this._catalogKeys.add(entry.key);
        }
    }

    /* ---------- voices ---------- */

    /**
     * @param {object} voice
     * @param {string} voice.key
     * @param {string} voice.name
     * @param {string} voice.lang - BCP 47, e.g. "cs-CZ"
     * @param {string} voice.modelUrl - .onnx file
     * @param {string} voice.configUrl - .onnx.json file
     * @param {string} [voice.modelSha256] - lower-case hex; the model is verified and cached when given
     * @param {number} [voice.modelSize] - bytes
     * @param {string} [voice.configSha256]
     * @param {number} [voice.configSize]
     * @param {string[]} [voice.speakers] - names of a multi-speaker model's speakers, to list in getVoices()
     * @param {string|number} [voice.defaultSpeaker] - speaker name or id used when an utterance names none
     * @param {number} [voice.speakerId] - older name of defaultSpeaker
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

        const model = this._file(voice, "model");
        const config = this._file(voice, "config");
        const verified = !!(model.sha256 && config.sha256);
        if (!verified && !this._options.allowCrossOrigin) {
            const origin = globalThis.location?.origin;
            for (const { url } of [model, config]) {
                if (origin && new URL(url).origin !== origin)
                    throw new Error(`Piper voice '${voice.key}': ${url} is not on this origin (${origin}). ` +
                        "Voice files from another origin need modelSha256 and configSha256.");
            }
        }

        const descriptor = {
            key: voice.key,
            name: voice.name,
            lang: voice.lang,
            model,
            config,
            // Same hashes = same files, whatever URL they come from.
            modelId: verified ? `sha256:${model.sha256}|${config.sha256}` : `${model.url}|${config.url}`,
            speakers: speakerNames(voice),
            defaultSpeaker: speakerRef(voice.defaultSpeaker) ?? speakerRef(voice.speakerId),
            isDefault: !!voice.isDefault
        };

        const previous = this._voices.get(voice.key);
        this._voices.set(voice.key, descriptor);
        // An own voice under a catalog key stays as given (addCatalogVoices marks its voices again).
        this._catalogKeys.delete(voice.key);
        if (previous && previous.modelId !== descriptor.modelId) {
            this._dropLoad(voice.key, "replaced");
            this._unloadIfUnused(previous.modelId);
        }
        this.onvoiceschanged?.();

        if (voice.preload)
            this.preload(voice.key).catch(err => console.error(`CLEAN SPEECH: Piper voice '${voice.key}' failed to load:`, err));
    }

    removeVoice(key) {
        const previous = this._voices.get(key);
        if (!previous)
            return;
        this._voices.delete(key);
        this._catalogKeys.delete(key);
        this._dropLoad(key, "removed");
        this._unloadIfUnused(previous.modelId);
        this.onvoiceschanged?.();
    }

    /**
     * Load a voice model ahead of time so the first sentence has no load delay.
     * @returns {Promise<void>}
     */
    preload(key) {
        try {
            this._throwIfDisposed();
            const voice = this._voices.get(key);
            if (!voice)
                throw new Error(`Unknown Piper voice '${key}'`);

            const existing = this._loads.get(key);
            if (existing)
                return existing.promise;

            const load = { id: ++this._loadSeq, modelId: voice.modelId, settled: false };
            load.promise = new Promise((resolve, reject) => {
                load.resolve = () => { load.settled = true; resolve(); };
                load.reject = err => { load.settled = true; reject(err); };
            });
            // Store only after the message is out, so a failed worker start can be retried.
            this._post({ type: "load", loadId: load.id, voice: this._workerVoice(voice) });
            this._loads.set(key, load);
            this._pendingLoads.set(load.id, load);
            return load.promise;
        } catch (err) {
            return Promise.reject(err);
        }
    }

    /* ---------- provider contract ---------- */

    init() {
        // Voices are declared by addVoice(), nothing to discover.
        return Promise.resolve();
    }

    getVoices() {
        return this._sortedVoices().map(v => ({
            name: v.name,
            lang: v.lang,
            voiceUri: v.key,
            isDefault: v.isDefault,
            isLocalService: true,
            speakers: v.speakers,
            defaultSpeaker: v.defaultSpeaker === undefined ? undefined : String(v.defaultSpeaker)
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
        const piper = item.piper ?? {};

        let ctx;
        try {
            ctx = this._audioContext();
        } catch (err) {
            handlers.onerror(err);
            return;
        }

        const gain = ctx.createGain();
        gain.gain.value = volume;
        gain.connect(ctx.destination);

        const job = {
            id: ++this._jobSeq,
            modelId: descriptor.modelId,
            handlers,
            gain,
            // Playing faster raises pitch; synthesizing longer keeps the tempo.
            playbackRate: pitch,
            sources: new Set(),
            nextTime: 0,
            sentenceSilence: clamp(piper.sentenceSilence, 0, 10, 0),
            started: false,
            synthDone: false,
            autoplayTimer: null,
            delayTimer: null
        };
        this._job = job;
        this._paused = false;
        this._startAudio(job);

        try {
            this._post({
                type: "synth",
                jobId: job.id,
                voice: this._workerVoice(descriptor),
                text: item.text,
                lengthFactor: pitch / rate,
                speaker: speakerRef(piper.speaker),
                defaultSpeaker: descriptor.defaultSpeaker,
                lengthScale: clamp(piper.lengthScale, 0.1, 10, undefined),
                noiseScale: clamp(piper.noiseScale, 0, 2, undefined),
                noiseW: clamp(piper.noiseW, 0, 2, undefined),
                normalizeAudio: piper.normalizeAudio === true
            });
        } catch (err) {
            this._fail(job, err);
            return;
        }
        this._checkDelay(job);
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
        // Always call suspend(): AudioContext.state changes only after the
        // promise settles, so it can't tell whether a resume() is still pending.
        this._paused = true;
        this._audio?.suspend().catch(() => {});
    }

    resume() {
        this._paused = false;
        if (this._job) {
            this._startAudio(this._job);
            this._checkDelay(this._job);
        } else
            this._audio?.resume().catch(() => {});
    }

    dispose() {
        if (this._disposed)
            return;
        this.cancel();
        this._disposed = true;
        this._worker?.terminate();
        this._worker = null;
        for (const load of this._pendingLoads.values())
            load.reject(new Error("Piper engine disposed"));
        this._pendingLoads.clear();
        this._loads.clear();
        this._endDownloads("Piper engine disposed");
        this._audio?.close().catch(() => {});
        this._audio = null;
        this.onvoiceschanged = null;
    }

    /* ---------- internals ---------- */

    /**
     * Voices sorted by key. Voices may be added in any order, and the
     * first voice of a language is the one a language picks, so the order must
     * not depend on who registered first (cs-CZ → Jirka before Kasandra).
     */
    _sortedVoices() {
        return [...this._voices.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    }

    _fallbackVoice(lang) {
        const voices = this._sortedVoices();
        const primary = (lang ?? "").replaceAll("_", "-").toLowerCase().split("-")[0];
        return voices.find(v => primary && v.lang.toLowerCase().split("-")[0] === primary)
            ?? voices.find(v => v.isDefault)
            ?? voices[0]
            ?? null;
    }

    _workerVoice(descriptor) {
        return {
            key: descriptor.key,
            modelId: descriptor.modelId,
            model: { ...descriptor.model },
            config: { ...descriptor.config }
        };
    }

    /** { url, sha256?, size? } of a voice's model or config, validated. */
    _file(voice, kind) {
        const url = absoluteUrl(voice[`${kind}Url`]);
        // Same-origin URLs of any scheme (blob:, app:// in Blazor Hybrid); others only http(s).
        const parsed = new URL(url);
        const origin = globalThis.location?.origin;
        if (!/^https?:$/.test(parsed.protocol) && !(origin && origin !== "null" && parsed.origin === origin))
            throw new Error(`Piper voice '${voice.key}': ${kind}Url must be an http(s) URL or on this origin`);
        const file = { url };
        const sha256 = voice[`${kind}Sha256`];
        if (sha256 !== undefined) {
            if (typeof sha256 !== "string" || !SHA256_PATTERN.test(sha256.toLowerCase()))
                throw new Error(`Piper voice '${voice.key}': ${kind}Sha256 must be 64 hex digits`);
            file.sha256 = sha256.toLowerCase();
        }
        const size = voice[`${kind}Size`];
        if (size !== undefined) {
            if (!Number.isSafeInteger(size) || size < 0)
                throw new Error(`Piper voice '${voice.key}': ${kind}Size must be a whole number of bytes`);
            file.size = size;
        }
        return file;
    }

    _dropLoad(key, reason) {
        const load = this._loads.get(key);
        if (!load)
            return;
        this._loads.delete(key);
        if (!load.settled) {
            this._pendingLoads.delete(load.id);
            load.reject(new Error(`Piper voice '${key}' was ${reason} before it finished loading`));
        }
    }

    _unloadIfUnused(modelId) {
        for (const voice of this._voices.values()) {
            if (voice.modelId === modelId)
                return;
        }
        this._worker?.postMessage({ type: "unload", modelId });
    }

    _audioContext() {
        if (!this._audio || this._audio.state === "closed") {
            this._audio = new AudioContext();
            this._audio.onstatechange = () => {
                if (this._job)
                    this._maybeStart(this._job);
            };
        }
        return this._audio;
    }

    /** Resume audio and fail the job if the autoplay policy keeps it suspended. */
    _startAudio(job) {
        const ctx = this._audio;
        if (!ctx)
            return;
        // Always call resume(): it also undoes a suspend() that is still pending.
        ctx.resume().catch(() => {});
        clearTimeout(job.autoplayTimer);
        job.autoplayTimer = setTimeout(() => {
            if (this._job === job && !this._paused && ctx.state !== "running") {
                console.warn("CLEAN SPEECH: Piper audio is blocked by the browser's autoplay policy; " +
                    "the page needs a user gesture first.");
                this._fail(job, "not-allowed");
            }
        }, AUTOPLAY_TIMEOUT_MS);
    }

    _post(message) {
        if (!this._worker) {
            const worker = new Worker(new URL("./piper-worker.js", import.meta.url), { type: "module" });
            worker.onmessage = ev => this._onWorkerMessage(ev.data);
            worker.onerror = ev => this._onWorkerCrash(ev);
            worker.postMessage({
                type: "configure",
                maxLoadedModels: this._options.maxLoadedModels,
                maxCachedVoices: this._options.maxCachedVoices
            });
            this._worker = worker;
        }
        this._worker.postMessage(message);
    }

    _onWorkerMessage(msg) {
        switch (msg?.type) {
            case "loaded":
            case "loadError":
            {
                const load = this._pendingLoads.get(msg.loadId);
                if (!load)
                    break;
                this._pendingLoads.delete(msg.loadId);
                if (msg.type === "loaded") {
                    load.resolve();
                } else {
                    for (const [key, current] of this._loads) {
                        if (current === load)
                            this._loads.delete(key);
                    }
                    load.reject(new Error(msg.message));
                }
                break;
            }
            case "unloaded":
                // The worker dropped the model; a later preload must load it again. A load
                // still running is dropped too, so its later "loaded" can't mark it ready.
                for (const [key, load] of this._loads) {
                    if (load.modelId === msg.modelId)
                        this._loads.delete(key);
                }
                break;
            case "download":
            {
                const since = this._downloads.get(msg.modelId)?.since ?? Date.now();
                this._downloads.set(msg.modelId, { key: msg.key, since, received: msg.received, total: msg.total });
                notifyDownload({ key: msg.key, state: "downloading", received: msg.received, total: msg.total });
                if (this._job?.modelId === msg.modelId)
                    this._checkDelay(this._job);
                break;
            }
            case "downloadEnd":
                this._endDownload(msg.modelId, msg.error);
                break;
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
        for (const load of this._pendingLoads.values())
            load.reject(error);
        this._pendingLoads.clear();
        this._loads.clear();
        this._endDownloads(error.message);
        if (this._job)
            this._fail(this._job, error);
    }

    _endDownload(modelId, error) {
        const download = this._downloads.get(modelId);
        if (!download)
            return;
        this._downloads.delete(modelId);
        if (!error)
            this._wasReady.add(modelId);
        notifyDownload({
            key: download.key,
            state: error ? "failed" : "ready",
            received: error ? download.received : download.total ?? download.received,
            total: download.total,
            error
        });
    }

    _endDownloads(error) {
        for (const modelId of [...this._downloads.keys()])
            this._endDownload(modelId, error);
    }

    /**
     * Offer the utterance to another voice once its own voice has been downloading for
     * DOWNLOAD_GRACE_MS (a fast download, or a model in the cache, is simply waited for).
     * Only for a voice's first download: an app that rotates more voices than are kept
     * would otherwise download one for every text and never hear it.
     */
    _checkDelay(job) {
        clearTimeout(job.delayTimer);
        const download = this._downloads.get(job.modelId);
        if (!download || this._job !== job || job.started || job.sources.size > 0 || this._paused ||
            !this._options.speakWhileDownloading || this._wasReady.has(job.modelId))
            return;
        const wait = download.since + DOWNLOAD_GRACE_MS - Date.now();
        if (wait > 0)
            job.delayTimer = setTimeout(() => this._checkDelay(job), wait);
        else
            job.handlers.ondelay?.();
    }

    _playChunk({ jobId, samples, sampleRate, endsSentence }) {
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
        job.nextTime = startAt + buffer.duration / job.playbackRate + (endsSentence ? job.sentenceSilence : 0);
        job.sources.add(source);
        source.onended = () => {
            job.sources.delete(source);
            source.disconnect();
            this._finishIfDone(job);
        };
        source.start(startAt);

        this._maybeStart(job);
    }

    /** Report start once audio is actually able to play. */
    _maybeStart(job) {
        if (job.started || this._job !== job || job.sources.size === 0 || this._audio?.state !== "running")
            return;
        job.started = true;
        clearTimeout(job.autoplayTimer);
        job.handlers.onstart();
    }

    _finishIfDone(job) {
        if (this._job !== job || !job.synthDone || job.sources.size > 0)
            return;
        this._job = null;
        clearTimeout(job.autoplayTimer);
        job.gain.disconnect();
        job.handlers.onend();
    }

    _fail(job, error) {
        if (this._job === job)
            this._job = null;
        this._worker?.postMessage({ type: "cancel", jobId: job.id });
        this._stopJobAudio(job);
        job.handlers.onerror(error);
    }

    _stopJobAudio(job) {
        clearTimeout(job.autoplayTimer);
        clearTimeout(job.delayTimer);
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

/** A speaker name or id, or undefined. */
function speakerRef(value) {
    return (typeof value === "string" && value) || (Number.isInteger(value) && value >= 0) ? value : undefined;
}

function speakerNames(voice) {
    const names = voice.speakers;
    if (names === undefined || names === null)
        return undefined;
    if (!Array.isArray(names) || !names.every(n => typeof n === "string" && n))
        throw new Error(`Piper voice '${voice.key}': speakers must be a list of names`);
    return names.length ? [...names] : undefined;
}

function notifyDownload(event) {
    for (const listener of [...downloadListeners]) {
        try {
            listener(event);
        } catch (err) {
            console.error("CLEAN SPEECH: error in a Piper download listener:", err);
        }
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

/** Register voices of the built-in catalog (all, or only the given keys). See PiperProvider.addCatalogVoices. */
export function addPiperCatalogVoices(keys) {
    engine().addCatalogVoices(keys);
}

/** The built-in catalog: [{ key, name, lang, license, path, model: { sha256, size }, config: { sha256, size }, speakers?, defaultSpeaker? }]. */
export function getPiperCatalog() {
    return PIPER_VOICES;
}

/** Delete every downloaded voice file from the browser's cache. */
export function clearPiperCache() {
    return clearCache();
}

/** Delete cached voice files that belong to no catalog voice (e.g. after an update). Resolves to the number deleted. */
export function prunePiperCache() {
    return pruneCache(PIPER_VOICES.flatMap(v => [v.model.sha256, v.config.sha256]));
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
 * Follow voice downloads. Loads from the library's own cache report nothing; voices it
 * doesn't cache (no SHA-256, or no Cache API) report every load.
 * @param {(event: {key: string, state: "downloading"|"ready"|"failed", received: number, total?: number, error?: string}) => void} callback
 * @returns {() => void} unsubscribe
 */
export function onPiperDownload(callback) {
    if (typeof callback !== "function")
        throw new Error("Callback must be a function");
    const listener = event => callback(event);
    downloadListeners.add(listener);
    return () => { downloadListeners.delete(listener); };
}

/** onPiperDownload for .NET: invokes methodName(key, state, received, total, error). */
export function subscribePiperDownloads(dotNetHelper, methodName) {
    const unsubscribe = onPiperDownload(async e => {
        try {
            await dotNetHelper.invokeMethodAsync(methodName, e.key, e.state, e.received, e.total ?? null, e.error ?? null);
        } catch {
            // OnPiperDownload handles its own errors, so the .NET side (its circuit) is gone.
            unsubscribe();
        }
    });
    return { unsubscribe };
}

/**
 * Configure the engine. Can be called at any time; see PiperProvider.configure.
 * @param {{maxLoadedModels?: number, maxCachedVoices?: number, allowCrossOrigin?: boolean, voiceBaseUrl?: string, speakWhileDownloading?: boolean}} options
 */
export function configurePiper(options) {
    engine().configure(options);
}

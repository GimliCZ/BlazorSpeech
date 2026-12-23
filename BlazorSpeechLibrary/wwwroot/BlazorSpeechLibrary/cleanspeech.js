// clean-speech.js
// ES module – loaded via JSImport / dynamic import
//
// Architecture
// ------------
// SpeechController owns the queue, voice resolution and state notifications.
// Actual synthesis is delegated to "providers" (engines). Every provider
// implements the same small contract, so the rest of the library (and the
// Blazor side) does not care whether a voice comes from the browser/OS or from
// a bundled engine such as Piper.
//
// The controller and the provider registry live on globalThis, so
// cleanspeech.js and cleanspeech.min.js (two separate ES module instances)
// share one state. A provider registered through either file is visible to the
// library, and registered providers survive dispose() of the controller.
//
// Provider contract:
//   id: string                                   – unique engine id, e.g. "piper" ("native" is reserved)
//   init(): Promise<void>                        – load voice list; called once per controller.
//                                                  Slow inits do not block speech: the controller
//                                                  waits at most VOICE_INIT_TIMEOUT_MS.
//   getVoices(): ProviderVoice[]                 – voices currently available (synchronous)
//   speak(item, voice, handlers): void           – start speaking one item
//        item:     { text, lang?, rate?, pitch?, volume?, piper?: settings only Piper uses }
//        voice:    resolved voice object or null (engine default)
//        handlers: { onstart(), onend(), onerror(err) } – exactly one of onend/onerror must follow
//                  ondelay(): boolean – optional to call, before onstart: the voice needs long to get
//                  ready (a model download). true = another voice took the item and cancel() was
//                  called; false = keep going, the item waits.
//   cancel(): void                               – stop current item immediately (no handler calls needed)
//   pause(): void / resume(): void
//   dispose(): void                              – called when the provider is replaced or unregistered
//   onvoiceschanged: (() => void) | null         – assigned by the controller; call it when the voice list changes
//
// ProviderVoice: { name, lang, voiceUri, isDefault, isLocalService, speakers?, defaultSpeaker? }
// The controller adds { id: `${engine}:${voiceUri}`, engine }.

/** How long speak()/getVoices() wait for a provider to report voices. */
const VOICE_INIT_TIMEOUT_MS = 3000;
/** Interval of the pause/resume that keeps Chrome's Google voices from stalling. */
const KEEP_ALIVE_MS = 14000;

const NATIVE_ID = "native";
const CONTROLLER_KEY = Symbol.for("BlazorSpeech.controller");
const REGISTRY_KEY = Symbol.for("BlazorSpeech.providers");
const CLIENTS_KEY = Symbol.for("BlazorSpeech.clients");

/** App-registered providers (id → provider). Survives controller re-creation. */
const registry = globalThis[REGISTRY_KEY] ??= new Map();

/** Tokens of the attached library instances; the last one to detach disposes the controller. */
const clients = globalThis[CLIENTS_KEY] ??= new Set();

/** Run a provider call; log and swallow anything it throws. */
function safe(provider, method, fn, fallback = undefined) {
    try {
        return fn();
    } catch (err) {
        console.error(`CLEAN SPEECH: provider '${provider?.id}' ${method} failed:`, err);
        return fallback;
    }
}

/* ============================
 * Native provider – window.speechSynthesis
 * ============================ */

class NativeProvider {
    constructor() {
        this.id = NATIVE_ID;
        /** @type {SpeechSynthesis | null} */
        this.synth = typeof window !== "undefined" ? window.speechSynthesis ?? null : null;
        /** @type {SpeechSynthesisVoice[]} */
        this.voices = [];
        /** @type {SpeechSynthesisUtterance | null} */
        this._utterance = null;
        this._voicesChangedHandler = null;
        this._initPromise = null;
        /** @type {ReturnType<typeof setInterval> | null} */
        this._keepAlive = null;
        /** Paused by the app (tracked here: speechSynthesis.paused is not reliable everywhere). */
        this._paused = false;
        /** @type {(() => void) | null} */
        this.onvoiceschanged = null;
    }

    init() {
        if (this._initPromise)
            return this._initPromise;

        if (!this.synth) {
            this._initPromise = Promise.resolve();
            return this._initPromise;
        }

        // Keep listening for the whole lifetime: some browsers (and OBS/CEF)
        // report voices late or change them at runtime.
        this._initPromise = new Promise(resolve => {
            this._voicesChangedHandler = () => {
                const loaded = this.synth?.getVoices() ?? [];
                if (loaded.length > 0) {
                    this.voices = loaded;
                    resolve();
                    this.onvoiceschanged?.();
                }
            };
            this.synth.addEventListener("voiceschanged", this._voicesChangedHandler);

            const existing = this.synth.getVoices() ?? [];
            if (existing.length > 0) {
                this.voices = existing;
                resolve();
            }
            // Otherwise the controller's init timeout keeps a zero-voice
            // environment (common on Linux / OBS) from blocking other engines.
        });
        return this._initPromise;
    }

    getVoices() {
        return this.voices.map(v => ({
            name: v.name,
            lang: v.lang,
            voiceUri: v.voiceURI,
            isDefault: v.default,
            isLocalService: v.localService
        }));
    }

    speak(item, voice, handlers) {
        if (!this.synth) {
            handlers.onerror(new Error("speechSynthesis is not available"));
            return;
        }

        const u = new SpeechSynthesisUtterance(item.text);

        const lang = item.lang ?? voice?.lang;
        if (lang)
            u.lang = lang;
        if (typeof item.rate === "number")
            u.rate = item.rate;
        if (typeof item.pitch === "number")
            u.pitch = item.pitch;
        if (typeof item.volume === "number")
            u.volume = item.volume;
        const native = voice ? this.voices.find(v => v.voiceURI === voice.voiceUri) : undefined;
        if (native)
            u.voice = native;
        // Chrome's Google voices (network) stall on long text: speech stops while
        // speechSynthesis.speaking stays true (Chromium bug 332002367). Pausing
        // and resuming every 14 s keeps them going.
        const spoken = native ?? this.voices.find(v => v.default);
        const keepAlive = !!spoken && spoken.localService === false && /^Google\b/.test(spoken.name ?? "");

        u.onstart = () => {
            if (keepAlive && this._utterance === u)
                this._startKeepAlive();
            handlers.onstart();
        };
        u.onend = () => {
            this._release(u);
            handlers.onend();
        };
        u.onerror = ev => {
            this._release(u);
            handlers.onerror(ev?.error ?? ev);
        };

        this._utterance = u;
        this._paused = false;
        // A speechSynthesis left paused holds new utterances back (Chrome, Firefox).
        if (this.synth.paused)
            this.synth.resume();
        this.synth.speak(u);
    }

    cancel() {
        if (this._utterance)
            this._release(this._utterance);
        this._stopKeepAlive();
        this.synth?.cancel();
        // Paused, then stopped: Firefox keeps the queue paused after cancel(), so
        // later utterances would never start.
        if (this._paused || this.synth?.paused)
            this.synth?.resume();
        this._paused = false;
    }

    pause() {
        this._paused = true;
        this.synth?.pause();
    }

    resume() {
        this._paused = false;
        this.synth?.resume();
    }

    dispose() {
        this.cancel();
        if (this.synth && this._voicesChangedHandler)
            this.synth.removeEventListener("voiceschanged", this._voicesChangedHandler);
        this._voicesChangedHandler = null;
        this.onvoiceschanged = null;
        this.voices = [];
        this.synth = null;
    }

    _release(u) {
        u.onstart = null;
        u.onend = null;
        u.onerror = null;
        if (this._utterance === u) {
            this._utterance = null;
            this._stopKeepAlive();
        }
    }

    _startKeepAlive() {
        this._stopKeepAlive();
        this._keepAlive = setInterval(() => {
            const synth = this.synth;
            // Not while paused by the app: resume() would undo its pause.
            if (synth?.speaking && !this._paused && !synth.paused) {
                synth.pause();
                synth.resume();
            }
        }, KEEP_ALIVE_MS);
    }

    _stopKeepAlive() {
        if (this._keepAlive !== null) {
            clearInterval(this._keepAlive);
            this._keepAlive = null;
        }
    }
}

/* ============================
 * Controller – queue, voice resolution, state
 * ============================ */

class SpeechController {
    constructor() {
        /** @type {Map<string, any>} id → provider */
        this.providers = new Map();

        /** Providers created (and therefore disposed) by the controller itself. */
        this._owned = new Set();

        /**
         * provider → promise that settles when its init finished or timed out.
         * Created once per provider, so the timeout is paid at most once.
         * @type {Map<any, Promise<void>>}
         */
        this._inits = new Map();

        /** @type {Array<object>} */
        this.queue = [];

        /** Currently speaking item: { item, provider } */
        this._current = null;

        /** Incremented by cancel/stop; speak() calls still waiting for voices are dropped. */
        this._generation = 0;

        this._paused = false;
        this._speaking = false;

        /** @type {((isSpeaking: boolean) => void)[]} */
        this._stateChangeCallbacks = [];

        /** @type {(() => void)[]} */
        this._voicesChangedCallbacks = [];

        this.disposed = false;

        const native = new NativeProvider();
        this._owned.add(native);
        this.attachProvider(native);

        for (const provider of registry.values())
            this.attachProvider(provider);
    }

    /* ---------- providers ---------- */

    /** Add or replace a provider in this controller. */
    attachProvider(provider) {
        this._throwIfDisposed();

        const previous = this.providers.get(provider.id);
        if (previous === provider)
            return;

        // Stop the replaced engine without advancing yet: the queue must
        // continue only once the new engine is in place.
        const wasCurrent = previous ? this.detachProvider(previous.id, false) : false;

        provider.onvoiceschanged = () => this._notifyVoicesChanged();
        this.providers.set(provider.id, provider);
        this._notifyVoicesChanged();

        if (wasCurrent)
            this._next();
    }

    /**
     * Remove a provider. An item it is speaking is stopped; with advance=true
     * the queue then moves on to the next item.
     * @returns {boolean} true if the provider was speaking the current item
     */
    detachProvider(id, advance = true) {
        const provider = this.providers.get(id);
        if (!provider)
            return false;

        const wasCurrent = this._current?.provider === provider;
        if (wasCurrent) {
            // Clearing _current makes the provider's pending callbacks stale.
            this._current = null;
            this._paused = false;
            safe(provider, "cancel", () => provider.cancel());
        }

        this.providers.delete(id);
        this._inits.delete(provider);
        provider.onvoiceschanged = null;

        if (this._owned.has(provider)) {
            this._owned.delete(provider);
            safe(provider, "dispose", () => provider.dispose?.());
        }

        if (wasCurrent && advance)
            this._next();

        this._notifyVoicesChanged();
        return wasCurrent;
    }

    /**
     * Start init of every provider once and wait for each at most
     * VOICE_INIT_TIMEOUT_MS, once. Later calls return immediately for
     * providers that already finished or timed out (e.g. a browser with no
     * voices at all, which would otherwise delay every speak()).
     */
    ensureVoices() {
        const waits = [];
        for (const provider of this.providers.values()) {
            let wait = this._inits.get(provider);
            if (!wait) {
                const init = Promise.resolve()
                    .then(() => provider.init())
                    .then(() => {
                        // Slow engines may finish after the timeout below.
                        if (this.providers.get(provider.id) === provider)
                            this._notifyVoicesChanged();
                    })
                    .catch(err => console.error(`CLEAN SPEECH: provider '${provider.id}' failed to init:`, err));
                wait = Promise.race([init, delay(VOICE_INIT_TIMEOUT_MS)]);
                this._inits.set(provider, wait);
            }
            waits.push(wait);
        }
        return Promise.all(waits).then(() => undefined);
    }

    /**
     * All voices from all providers, tagged with engine and a unique id.
     * Voices of bundled engines (e.g. Piper) first, then the browser's own.
     */
    _allVoices() {
        const result = [];
        const providers = [...this.providers.values()];
        const ordered = [...providers.filter(p => p.id !== NATIVE_ID), ...providers.filter(p => p.id === NATIVE_ID)];
        for (const provider of ordered) {
            const voices = safe(provider, "getVoices", () => provider.getVoices(), []);
            if (!Array.isArray(voices)) {
                console.error(`CLEAN SPEECH: provider '${provider.id}' getVoices must return an array synchronously.`);
                continue;
            }
            for (const v of voices) {
                if (v && typeof v.voiceUri === "string")
                    result.push({ ...v, engine: provider.id, id: `${provider.id}:${v.voiceUri}` });
            }
        }
        return result;
    }

    async getVoices() {
        this._throwIfDisposed();
        await this.ensureVoices();
        if (this.disposed)
            return [];
        return this._allVoices().map(v => ({
            id: v.id,
            engine: v.engine,
            name: v.name,
            lang: v.lang,
            voiceUri: v.voiceUri,
            isDefault: !!v.isDefault,
            isLocalService: !!v.isLocalService,
            speakers: v.speakers,
            defaultSpeaker: v.defaultSpeaker
        }));
    }

    /**
     * Resolve which voice (and thus which provider) speaks an item.
     * Order: exact id → exact name → language → default voice.
     * Bundled engines (e.g. Piper) win over the browser's own voices, so the
     * same voice speaks on every OS and browser; then the browser's cloud
     * voices, then its local (system) ones. The same order is the fallback at
     * runtime when a voice fails (see _failover). Language: bundled exact tag,
     * bundled primary subtag, then native exact, native primary (cloud before
     * local within each). null means "native engine, its default voice".
     */
    _resolveVoice(item) {
        // A retry after a failure (see _failover) skips the voices that already failed.
        const voices = this._allVoices().filter(v => usable(v, item.skip));

        if (item.voiceId) {
            const v = voices.find(x => x.id === item.voiceId);
            if (v)
                return v;
        }

        if (item.voice) {
            const v = voices.find(x => x.name === item.voice);
            if (v)
                return v;
        }

        if (item.voiceId || item.voice)
            console.warn(`CLEAN SPEECH: voice '${item.voiceId ?? item.voice}' not found, falling back to language/default.`);

        if (item.lang) {
            const bundled = voices.filter(v => v.engine !== NATIVE_ID);
            const native = voices.filter(v => v.engine === NATIVE_ID);
            const v = pickByLang(bundled, item.lang, true)
                ?? pickByLang(bundled, item.lang, false)
                ?? pickByLang(native, item.lang, true, true)
                ?? pickByLang(native, item.lang, false, true);
            if (v)
                return v;
        }

        return this._defaultVoice(voices);
    }

    /**
     * Default voice: a bundled voice marked as default, else a voice for the
     * browser's languages, in their order of preference: for each language a
     * bundled voice, else one of the browser's voices (cloud before local),
     * so the user's first language wins over the engine. Else the browser's
     * own default voice. The first bundled voice only when the browser has no
     * voices at all (OBS on Linux).
     */
    _defaultVoice(voices) {
        const bundled = voices.filter(v => v.engine !== NATIVE_ID);
        const native = voices.filter(v => v.engine === NATIVE_ID);
        const marked = bundled.find(v => v.isDefault);
        if (marked)
            return marked;
        for (const lang of browserLanguages()) {
            const v = pickByLang(bundled, lang, true)
                ?? pickByLang(bundled, lang, false)
                ?? pickByLang(native, lang, true, true)
                ?? pickByLang(native, lang, false, true);
            if (v)
                return v;
        }
        // Nothing speaks the user's languages: the browser's default voice is
        // the better guess, if the browser has any.
        if (native.length > 0)
            return null;
        return bundled[0] ?? null;
    }

    /**
     * The retry after `voice` (of `engine`) failed before anything was heard:
     * the item again, minus the failed engine (or minus the cloud voices),
     * so the usual choice picks the next voice in the order bundled → cloud →
     * local. Only when that voice speaks the failed voice's language (which is
     * the requested one, or the browser's when no voice speaks the requested
     * one): a voice in another language would read the text wrong, so the item
     * is dropped instead (null).
     */
    _failover(item, voice, engine) {
        const skip = item.skip ?? { engines: [], cloud: false };
        let next;
        if (engine !== NATIVE_ID)
            next = { engines: [...skip.engines, engine], cloud: skip.cloud };
        else if (voice?.isLocalService === false && !skip.cloud)
            next = { engines: skip.engines, cloud: true };
        else
            return null;   // a local (or the default) browser voice failed: nothing better is left

        const retry = { ...item, voice: undefined, voiceId: undefined, skip: next };
        const candidate = this._resolveVoice(retry);
        return candidate && primaryLang(candidate.lang) === primaryLang(voice?.lang) ? retry : null;
    }

    /* ---------- speech ---------- */

    /**
     * @param {Object} opts
     * @param {string} opts.text
     * @param {string} [opts.lang]
     * @param {number} [opts.rate]
     * @param {number} [opts.pitch]
     * @param {number} [opts.volume]
     * @param {string} [opts.voice]   - voice name (legacy)
     * @param {string} [opts.voiceId] - voice id from getVoices() (preferred)
     * @param {boolean} [opts.queue=false]
     * @param {Object} [opts.piper]   - settings only the Piper engine uses; see piper-provider.js
     * @param {string} [opts.client]  - token from attach(); detach() drops this client's texts
     */
    async speak(opts) {
        this._throwIfDisposed();

        if (!opts || !opts.text)
            return;

        if (!opts.queue)
            this._stopAll();

        const generation = this._generation;

        // Voices must be known before we can route to the right engine.
        await this.ensureVoices();
        if (this.disposed || generation !== this._generation || (opts.client && !clients.has(opts.client)))
            return; // cancelled, or its client left, while waiting

        this.queue.push({
            text: opts.text,
            lang: opts.lang || undefined,
            rate: opts.rate,
            pitch: opts.pitch,
            volume: opts.volume,
            piper: opts.piper ?? undefined,
            client: opts.client || undefined,
            voice: opts.voice || undefined,
            voiceId: opts.voiceId || undefined
        });

        if (!this._current)
            this._next();
    }

    _next() {
        if (this.disposed)
            return;

        this._paused = false;

        const item = this.queue.shift();
        if (!item) {
            this._current = null;
            this._setSpeaking(false);
            return;
        }

        const voice = this._resolveVoice(item);
        const provider = this.providers.get(voice?.engine ?? NATIVE_ID);
        // Chosen by language or as the default, not asked for by id or name.
        const automatic = !voice || !((item.voiceId && voice.id === item.voiceId) || (item.voice && voice.name === item.voice));
        if (!provider) {
            console.error("CLEAN SPEECH: no engine available for", item);
            this._next();
            return;
        }

        const current = { item, provider };
        const stale = () => this.disposed || this._current !== current;

        this._current = current;

        const handlers = {
            onstart: () => {
                if (stale())
                    return;
                current.started = true;
                if (!this._paused)
                    this._setSpeaking(true);
            },
            onend: () => {
                if (stale())
                    return;
                this._current = null;
                this._next();
            },
            onerror: err => {
                if (stale())
                    return;
                const stopped = err === "interrupted" || err === "canceled";
                if (!stopped)
                    console.error(`CLEAN SPEECH: '${voice?.name ?? provider.id}' failed to speak:`, err);
                this._current = null;
                // The voice failed before anything was heard (a bundled engine's
                // missing model or blocked Web Audio, a cloud voice offline, ...):
                // the next voice in the same language says it instead. Where the
                // browser blocks that one too, it fails with its own error. Not for
                // a voice the app asked for by id/name, not after part of the text
                // was heard (it would be repeated), and not while paused.
                let retry = null;
                if (!stopped && automatic && !current.started && !this._paused) {
                    retry = this._failover(item, voice, provider.id);
                    // A stand-in for a voice still downloading failed too: wait for that voice after all.
                    if (!retry && item.delayed)
                        retry = { ...item.delayed, noDelay: true };
                }
                if (retry) {
                    console.warn("CLEAN SPEECH: trying another voice in the same language.");
                    this.queue.unshift(retry);
                }
                this._next();
            },
            // The voice is still downloading: the next voice in the same language says the
            // item now, under the same conditions as after a failure. The download goes on.
            ondelay: () => {
                if (stale() || !automatic || item.noDelay || current.started || this._paused)
                    return false;
                const standIn = this._failover(item, voice, provider.id);
                if (!standIn)
                    return false;
                this._current = null;
                safe(provider, "cancel", () => provider.cancel());
                this.queue.unshift({ ...standIn, delayed: item });
                this._next();
                return true;
            }
        };

        try {
            provider.speak(item, voice, handlers);
        } catch (err) {
            handlers.onerror(err);
        }
    }

    /** Drop the queue and stop the current item. Does not emit state changes. */
    _stopAll() {
        this._generation++;
        this.queue = [];
        const current = this._current;
        this._current = null;
        this._paused = false;
        if (current)
            safe(current.provider, "cancel", () => current.provider.cancel());
        // Native engine keeps its own queue – make sure it is empty too.
        const native = this.providers.get(NATIVE_ID);
        if (native && native !== current?.provider)
            safe(native, "cancel", () => native.cancel());
    }

    /** Drop the texts of one client; the others' texts go on. */
    dropClient(token) {
        this.queue = this.queue.filter(item => item.client !== token);
        const current = this._current;
        if (current?.item.client !== token)
            return;
        this._current = null;
        safe(current.provider, "cancel", () => current.provider.cancel());
        this._next();   // also ends a pause: it was this client's text that was paused
    }

    cancel() {
        this._throwIfDisposed();
        this._stopAll();
        this._speaking = false;
        // Always emit, consumers rely on a final "false" after cancel.
        this._notifySpeakingState(false);
    }

    pause() {
        this._throwIfDisposed();
        const current = this._current;
        if (!current || this._paused)
            return;
        this._paused = true;
        safe(current.provider, "pause", () => current.provider.pause());
        this._setSpeaking(false);
    }

    resume() {
        this._throwIfDisposed();
        const current = this._current;
        if (!current || !this._paused)
            return;
        this._paused = false;
        safe(current.provider, "resume", () => current.provider.resume());
        this._setSpeaking(true);
    }

    getPaused() {
        return !this.disposed && this._paused;
    }

    getPending() {
        return !this.disposed && this.queue.length > 0;
    }

    getSpeaking() {
        return !this.disposed && this._current !== null;
    }

    isSpeaking() {
        return this.getSpeaking() || this.getPending();
    }

    dispose() {
        if (this.disposed)
            return;

        this._stopAll();
        this.disposed = true;

        for (const provider of this.providers.values()) {
            provider.onvoiceschanged = null;
            // App-registered providers stay in the registry for the next controller.
            if (this._owned.has(provider))
                safe(provider, "dispose", () => provider.dispose?.());
        }
        this.providers.clear();
        this._owned.clear();
        this._inits.clear();
        this._stateChangeCallbacks = [];
        this._voicesChangedCallbacks = [];
    }

    /* ---------- notifications ---------- */

    _setSpeaking(value) {
        if (this._speaking === value)
            return;
        this._speaking = value;
        this._notifySpeakingState(value);
    }

    _notifySpeakingState(isSpeaking) {
        if (this.disposed)
            return;

        for (const callback of [...this._stateChangeCallbacks]) {
            try {
                callback(isSpeaking);
            } catch (err) {
                console.error("Error in speaking state callback:", err);
            }
        }
    }

    _notifyVoicesChanged() {
        if (this.disposed)
            return;

        for (const callback of [...this._voicesChangedCallbacks]) {
            try {
                callback();
            } catch (err) {
                console.error("Error in voices changed callback:", err);
            }
        }
    }

    onSpeakingStateChanged(callback) {
        return this._subscribe(this._stateChangeCallbacks, callback);
    }

    onVoicesChanged(callback) {
        return this._subscribe(this._voicesChangedCallbacks, callback);
    }

    _subscribe(list, callback) {
        this._throwIfDisposed();

        if (typeof callback !== "function")
            throw new Error("Callback must be a function");

        list.push(callback);

        return () => {
            const index = list.indexOf(callback);
            if (index !== -1)
                list.splice(index, 1);
        };
    }

    _throwIfDisposed() {
        if (this.disposed)
            throw new Error("SpeechController disposed");
    }
}

function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Best voice for a BCP-47 tag. exact=true matches the full tag only,
 * exact=false matches the primary language subtag. cloudFirst=true puts
 * cloud voices (isLocalService === false) before local ones; default voices
 * win the remaining ties.
 */
function pickByLang(voices, lang, exact, cloudFirst = false) {
    const norm = s => (s ?? "").replaceAll("_", "-").toLowerCase();
    const want = norm(lang);
    const primary = want.split("-")[0];
    const matches = exact
        ? voices.filter(v => norm(v.lang) === want)
        : voices.filter(v => norm(v.lang).split("-")[0] === primary);
    const local = v => Number(v.isLocalService !== false);
    matches.sort((a, b) => (cloudFirst ? local(a) - local(b) : 0) || Number(!!b.isDefault) - Number(!!a.isDefault));
    return matches[0] ?? null;
}

/** One of the browser's cloud voices (they send the text to an online service). */
function isCloud(voice) {
    return voice.engine === NATIVE_ID && voice.isLocalService === false;
}

/** Whether a retry (see SpeechController._failover) may still use this voice. */
function usable(voice, skip) {
    if (!skip)
        return true;
    if (skip.engines.includes(voice.engine))
        return false;
    return !(skip.cloud && isCloud(voice));
}

/** Primary language subtag of a BCP-47 tag (or Piper's "cs_CZ"), lower case. */
function primaryLang(tag) {
    return (tag ?? "").replaceAll("_", "-").toLowerCase().split("-")[0];
}

/** The browser's languages in order of preference (BCP-47 tags). */
function browserLanguages() {
    const nav = globalThis.navigator;
    return nav?.languages?.length ? [...nav.languages] : [nav?.language].filter(Boolean);
}

/** Shared controller (one per page, also across .js/.min.js module instances). */
function getController() {
    let c = globalThis[CONTROLLER_KEY];
    if (!c || c.disposed) {
        c = new SpeechController();
        globalThis[CONTROLLER_KEY] = c;
    }
    return c;
}

/* ============================
 * Public module API (Blazor)
 * ============================ */

/**
 * Speak text with options
 * @param {Object} options - see SpeechController.speak
 */
export async function speak(options) {
    await getController().speak(options);
}

/** Cancel all queued and current speech */
export function cancel() {
    getController().cancel();
}

/** Pause speech synthesis */
export function pause() {
    getController().pause();
}

/** Resume paused speech synthesis */
export function resume() {
    getController().resume();
}

/** @returns {boolean} speaking or pending */
export function isSpeaking() {
    return getController().isSpeaking();
}

/** @returns {boolean} */
export function getPaused() {
    return getController().getPaused();
}

/** @returns {boolean} */
export function getPending() {
    return getController().getPending();
}

/** @returns {boolean} */
export function getSpeaking() {
    return getController().getSpeaking();
}

/**
 * Get available voices from all registered engines
 * @returns {Promise<Array<{id: string, engine: string, name: string, lang: string, voiceUri: string, isDefault: boolean, isLocalService: boolean}>>}
 */
export async function getVoices() {
    return await getController().getVoices();
}

/**
 * Register an additional speech engine (see provider contract at the top).
 * Registering a different provider with an existing id replaces and disposes
 * the old one. Works before or after the library is first used, from either
 * cleanspeech.js or cleanspeech.min.js.
 * @param {object} provider
 */
export function registerProvider(provider) {
    if (!provider || typeof provider.id !== "string" || !provider.id)
        throw new Error("Provider must have a non-empty string id");
    if (provider.id === NATIVE_ID)
        throw new Error(`Provider id '${NATIVE_ID}' is reserved`);
    for (const method of ["init", "getVoices", "speak", "cancel", "pause", "resume"]) {
        if (typeof provider[method] !== "function")
            throw new Error(`Provider '${provider.id}' is missing ${method}()`);
    }

    const previous = registry.get(provider.id);
    registry.set(provider.id, provider);
    getController().attachProvider(provider);

    if (previous && previous !== provider)
        safe(previous, "dispose", () => previous.dispose?.());
}

/**
 * Remove and dispose a registered engine.
 * @param {string} id
 */
export function unregisterProvider(id) {
    const provider = registry.get(id);
    if (!provider)
        return;
    registry.delete(id);
    globalThis[CONTROLLER_KEY]?.detachProvider(id);
    safe(provider, "dispose", () => provider.dispose?.());
}

/**
 * Announce a user of the page's shared controller (one per .NET synthesizer).
 * @returns {string} token for detach()
 */
export function attach() {
    const token = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    clients.add(token);
    return token;
}

/**
 * The user with this token is gone: its own texts are dropped, the speech and
 * subscriptions of the others stay. The last one to leave disposes the controller.
 * @param {string} token
 */
export function detach(token) {
    if (!clients.delete(token))
        return;
    if (clients.size === 0)
        dispose();
    else
        globalThis[CONTROLLER_KEY]?.dropClient(token);
}

/** Dispose controller and clean up resources, for everyone on the page. Registered engines are kept. */
export function dispose() {
    const c = globalThis[CONTROLLER_KEY];
    if (c) {
        c.dispose();
        globalThis[CONTROLLER_KEY] = null;
    }
}

/**
 * Subscribe to speaking state changes
 * @param {DotNetObjectReference} dotNetHelper - .NET object reference
 * @param {string} methodName - Method name to invoke on state change
 */
export async function onSpeakingStateChanged(dotNetHelper, methodName) {
    const callback = async (isSpeaking) => {
        try {
            await dotNetHelper.invokeMethodAsync(methodName, isSpeaking);
        } catch (err) {
            console.error("Error invoking .NET callback:", err);
        }
    };

    const unsubscribe = getController().onSpeakingStateChanged(callback);
    return { callback, unsubscribe };
}

/**
 * Unsubscribe from speaking state changes
 * @param {{unsubscribe: Function}} handle - Handle returned from onSpeakingStateChanged
 */
export function unsubscribeFromSpeakingState(handle) {
    if (handle && typeof handle.unsubscribe === "function")
        handle.unsubscribe();
}

/**
 * Subscribe to voice list changes (an engine finished loading, OS voices changed, ...)
 * @param {() => void} callback
 * @returns {() => void} unsubscribe
 */
export function onVoicesChanged(callback) {
    return getController().onVoicesChanged(callback);
}

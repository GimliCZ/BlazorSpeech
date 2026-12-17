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
// Provider contract:
//   id: string                                   – unique engine id, e.g. "native", "piper"
//   init(): Promise<void>                        – load voice list; must resolve (never hang)
//   getVoices(): ProviderVoice[]                 – voices currently available
//   speak(item, voice, handlers): void           – start speaking one item
//        handlers: { onstart(), onend(), onerror(err) }
//   cancel(): void                               – stop current item immediately
//   pause(): void / resume(): void
//   dispose(): void
//   onvoiceschanged?: (() => void) | null        – set by controller, provider calls it
//
// ProviderVoice: { name, lang, voiceUri, isDefault, isLocalService }
// The controller adds { id: `${engine}:${voiceUri}`, engine }.

/** How long to wait for a provider to report voices before giving up. */
const VOICE_INIT_TIMEOUT_MS = 3000;

let controller = null;

/* ============================
 * Native provider – window.speechSynthesis
 * ============================ */

class NativeProvider {
    constructor() {
        this.id = "native";
        /** @type {SpeechSynthesis | null} */
        this.synth = typeof window !== "undefined" ? window.speechSynthesis ?? null : null;
        /** @type {SpeechSynthesisVoice[]} */
        this.voices = [];
        /** @type {SpeechSynthesisUtterance | null} */
        this._utterance = null;
        this._voicesChangedHandler = null;
        this._initPromise = null;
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
        this._voicesChangedHandler = () => {
            const loaded = this.synth.getVoices() ?? [];
            if (loaded.length > 0) {
                this.voices = loaded;
                this.onvoiceschanged?.();
            }
        };
        this.synth.addEventListener("voiceschanged", this._voicesChangedHandler);

        const existing = this.synth.getVoices() ?? [];
        if (existing.length > 0) {
            this.voices = existing;
            this._initPromise = Promise.resolve();
            return this._initPromise;
        }

        // Wait for first voices, but never forever – an environment with zero
        // native voices (common on Linux / OBS) must not block other engines.
        this._initPromise = new Promise(resolve => {
            const timer = setTimeout(resolve, VOICE_INIT_TIMEOUT_MS);
            const once = () => {
                if ((this.synth?.getVoices() ?? []).length > 0) {
                    clearTimeout(timer);
                    this.synth.removeEventListener("voiceschanged", once);
                    resolve();
                }
            };
            this.synth.addEventListener("voiceschanged", once);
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
        if (voice) {
            const native = this.voices.find(v => v.voiceURI === voice.voiceUri);
            if (native)
                u.voice = native;
        }

        u.onstart = () => handlers.onstart();
        u.onend = () => {
            this._release(u);
            handlers.onend();
        };
        u.onerror = ev => {
            this._release(u);
            handlers.onerror(ev?.error ?? ev);
        };

        this._utterance = u;
        this.synth.speak(u);
    }

    cancel() {
        if (this._utterance)
            this._release(this._utterance);
        this.synth?.cancel();
    }

    pause() {
        this.synth?.pause();
    }

    resume() {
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
        if (this._utterance === u)
            this._utterance = null;
    }
}

/* ============================
 * Controller – queue, voice resolution, state
 * ============================ */

class SpeechController {
    constructor() {
        /** @type {Map<string, any>} */
        this.providers = new Map();

        /** @type {Array<object>} */
        this.queue = [];

        /** Currently speaking item: { item, provider } */
        this._current = null;

        /** Incremented on cancel; stale provider callbacks are ignored. */
        this._generation = 0;

        this._paused = false;
        this._speaking = false;

        /** @type {((isSpeaking: boolean) => void)[]} */
        this._stateChangeCallbacks = [];

        /** @type {Promise<void> | null} */
        this._voicesPromise = null;

        this.disposed = false;

        this.registerProvider(new NativeProvider());
    }

    /* ---------- providers ---------- */

    registerProvider(provider) {
        this._throwIfDisposed();

        if (!provider || typeof provider.id !== "string")
            throw new Error("Provider must have a string id");

        const previous = this.providers.get(provider.id);
        if (previous && previous !== provider)
            previous.dispose?.();

        this.providers.set(provider.id, provider);

        // Re-initialise lazily so the new provider's voices are included.
        this._voicesPromise = null;
    }

    ensureVoices() {
        if (!this._voicesPromise) {
            const inits = [...this.providers.values()].map(p =>
                Promise.resolve()
                    .then(() => p.init())
                    .catch(err => console.error(`CLEAN SPEECH: provider '${p.id}' failed to init:`, err)));
            this._voicesPromise = Promise.all(inits).then(() => undefined);
        }
        return this._voicesPromise;
    }

    /** All voices from all providers, tagged with engine and a unique id. */
    _allVoices() {
        const result = [];
        for (const p of this.providers.values()) {
            let voices = [];
            try {
                voices = p.getVoices() ?? [];
            } catch (err) {
                console.error(`CLEAN SPEECH: provider '${p.id}' getVoices failed:`, err);
            }
            for (const v of voices)
                result.push({ ...v, engine: p.id, id: `${p.id}:${v.voiceUri}` });
        }
        return result;
    }

    async getVoices() {
        this._throwIfDisposed();
        await this.ensureVoices();
        return this._allVoices().map(v => ({
            id: v.id,
            engine: v.engine,
            name: v.name,
            lang: v.lang,
            voiceUri: v.voiceUri,
            isDefault: !!v.isDefault,
            isLocalService: !!v.isLocalService
        }));
    }

    /**
     * Resolve which voice (and thus which provider) speaks an item.
     * Order: exact id → exact name → language match (native preferred,
     * then any engine) → null (native default voice).
     */
    _resolveVoice(item) {
        const voices = this._allVoices();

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
            console.warn(`CLEAN SPEECH: voice '${item.voiceId ?? item.voice}' not found, falling back by language.`);

        if (item.lang)
            return pickByLang(voices.filter(v => v.engine === "native"), item.lang)
                ?? pickByLang(voices, item.lang);

        return null;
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
     */
    async speak(opts) {
        this._throwIfDisposed();

        if (!opts || !opts.text)
            return;

        if (!opts.queue)
            this._stopAll(false);

        const generation = this._generation;

        // Voices must be known before we can route to the right engine.
        await this.ensureVoices();
        if (this.disposed || generation !== this._generation)
            return; // cancelled while waiting

        this.queue.push({
            text: opts.text,
            lang: opts.lang || undefined,
            rate: opts.rate,
            pitch: opts.pitch,
            volume: opts.volume,
            voice: opts.voice || undefined,
            voiceId: opts.voiceId || undefined
        });

        if (!this._current)
            this._next();
    }

    _next() {
        if (this.disposed)
            return;

        const item = this.queue.shift();
        if (!item) {
            this._current = null;
            this._setSpeaking(false);
            return;
        }

        const voice = this._resolveVoice(item);
        const provider = this.providers.get(voice?.engine ?? "native");
        const generation = this._generation;
        const stale = () => this.disposed || generation !== this._generation || this._current?.item !== item;

        this._current = { item, provider };

        const handlers = {
            onstart: () => {
                if (!stale())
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
                if (err !== "interrupted" && err !== "canceled")
                    console.error(`CLEAN SPEECH: '${provider.id}' failed to speak:`, err);
                this._current = null;
                this._next();
            }
        };

        try {
            provider.speak(item, voice, handlers);
        } catch (err) {
            handlers.onerror(err);
        }
    }

    _stopAll(notify) {
        this._generation++;
        this.queue = [];
        const current = this._current;
        this._current = null;
        this._paused = false;
        current?.provider?.cancel();
        // Native engine keeps its own queue – make sure it is empty too.
        if (current?.provider?.id !== "native")
            this.providers.get("native")?.cancel();
        if (notify)
            this._setSpeaking(false);
    }

    cancel() {
        this._throwIfDisposed();
        this._stopAll(false);
        // Always emit, consumers rely on a final "false" after cancel.
        this._speaking = false;
        this._notifySpeakingState(false);
    }

    pause() {
        this._throwIfDisposed();
        if (!this._current)
            return;
        this._paused = true;
        this._current.provider.pause();
        this._notifySpeakingState(false);
    }

    resume() {
        this._throwIfDisposed();
        if (!this._current || !this._paused)
            return;
        this._paused = false;
        this._current.provider.resume();
        this._notifySpeakingState(true);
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

        this._stopAll(false);
        this.disposed = true;

        for (const p of this.providers.values()) {
            try {
                p.dispose?.();
            } catch (err) {
                console.error(`CLEAN SPEECH: provider '${p.id}' dispose failed:`, err);
            }
        }
        this.providers.clear();
        this._stateChangeCallbacks = [];
        this._voicesPromise = null;
    }

    /* ---------- state notifications ---------- */

    _setSpeaking(value) {
        if (this._speaking === value)
            return;
        this._speaking = value;
        this._notifySpeakingState(value);
    }

    _notifySpeakingState(isSpeaking) {
        if (this.disposed)
            return;

        for (const callback of this._stateChangeCallbacks) {
            try {
                callback(isSpeaking);
            } catch (err) {
                console.error("Error in speaking state callback:", err);
            }
        }
    }

    onSpeakingStateChanged(callback) {
        this._throwIfDisposed();

        if (typeof callback !== "function")
            throw new Error("Callback must be a function");

        this._stateChangeCallbacks.push(callback);

        return () => {
            const index = this._stateChangeCallbacks.indexOf(callback);
            if (index !== -1)
                this._stateChangeCallbacks.splice(index, 1);
        };
    }

    _throwIfDisposed() {
        if (this.disposed)
            throw new Error("SpeechController disposed");
    }
}

/**
 * Best voice for a BCP-47 tag: exact tag, then same primary language.
 * Default voices win ties.
 */
function pickByLang(voices, lang) {
    const norm = s => (s ?? "").replace("_", "-").toLowerCase();
    const want = norm(lang);
    const primary = want.split("-")[0];
    const byDefault = (a, b) => Number(!!b.isDefault) - Number(!!a.isDefault);

    const exact = voices.filter(v => norm(v.lang) === want).sort(byDefault);
    if (exact.length)
        return exact[0];

    const partial = voices.filter(v => norm(v.lang).split("-")[0] === primary).sort(byDefault);
    return partial[0] ?? null;
}

/**
 * Lazy singleton initializer
 */
function getController() {
    if (!controller)
        controller = new SpeechController();

    return controller;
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
 * Registering a provider with an existing id replaces it.
 * @param {object} provider
 */
export function registerProvider(provider) {
    getController().registerProvider(provider);
}

/** Dispose controller and clean up resources */
export function dispose() {
    if (controller) {
        controller.dispose();
        controller = null;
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

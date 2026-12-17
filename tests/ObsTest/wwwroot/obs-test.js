// Helpers for the OBS test page: environment info, errors the page can't see
// otherwise, and which voice actually spoke.
const errors = [];
const spoken = [];

export function installErrorCapture() {
    if (globalThis.__obsTestCapture)
        return;
    globalThis.__obsTestCapture = true;
    const original = console.error.bind(console);
    console.error = (...args) => {
        errors.push(args.map(a => a instanceof Error ? `${a.name}: ${a.message}` : String(a)).join(" "));
        original(...args);
    };
    addEventListener("error", e => errors.push(`error: ${e.message}`));
    addEventListener("unhandledrejection", e => errors.push(`unhandled rejection: ${e.reason?.message ?? e.reason}`));
}

export function takeErrors() {
    return errors.splice(0);
}

export function environment() {
    return {
        obsPluginVersion: globalThis.obsstudio?.pluginVersion ?? null,
        userAgent: navigator.userAgent,
        language: navigator.language,
        languages: navigator.languages?.length ? [...navigator.languages] : [navigator.language],
        crossOriginIsolated: !!globalThis.crossOriginIsolated,
        hasSpeechSynthesis: "speechSynthesis" in globalThis,
        url: location.href
    };
}

/** Records which engine and voice each utterance went to. */
export function installSpeechSpy() {
    if (globalThis.__obsTestSpy)
        return;
    globalThis.__obsTestSpy = true;

    const synth = globalThis.speechSynthesis;
    if (synth) {
        const speak = synth.speak.bind(synth);
        synth.speak = utterance => {
            spoken.push(`native: ${utterance.voice?.name ?? "browser default"}`);
            return speak(utterance);
        };
    }

    const piper = globalThis[Symbol.for("BlazorSpeech.piper")];
    if (piper) {
        const speak = piper.speak.bind(piper);
        piper.speak = (item, voice, handlers) => {
            spoken.push(`piper: ${voice?.name ?? "default"}`);
            return speak(item, voice, handlers);
        };
        // The stop test measures from the moment Piper is actually told to stop.
        const cancel = piper.cancel.bind(piper);
        piper.cancel = () => {
            if (cancelArmed) {
                cancelArmed = false;
                cancelMark = { liveBefore: live.size, startedAfter: 0 };
            }
            return cancel();
        };
    }
}

export function takeSpoken() {
    return spoken.splice(0);
}

// Web Audio buffer sources that are scheduled or playing. Piper plays through
// these, so the stop test can check the audio itself, not only the state event.
const live = new Set();
let cancelArmed = false;
let cancelMark = null;

export function installPlaybackSpy() {
    const proto = globalThis.AudioBufferSourceNode?.prototype;
    if (globalThis.__obsTestPlayback || !proto)
        return;
    globalThis.__obsTestPlayback = true;

    const start = proto.start;
    const stop = proto.stop;
    proto.start = function (...args) {
        live.add(this);
        this.addEventListener("ended", () => live.delete(this));
        if (cancelMark)
            cancelMark.startedAfter++;
        return start.apply(this, args);
    };
    proto.stop = function (...args) {
        live.delete(this);
        return stop.apply(this, args);
    };
}

/** Makes the next Piper cancel() record the buffers playing and count the ones started after it. */
export function armCancelCheck() {
    cancelArmed = true;
    cancelMark = null;
}

/** Buffers playing at Piper's cancel(), still playing now, and started since; null if it wasn't called. */
export function playbackAfterCancel() {
    const mark = cancelMark;
    cancelArmed = false;
    cancelMark = null;
    return mark && { liveBefore: mark.liveBefore, live: live.size, startedAfter: mark.startedAfter };
}

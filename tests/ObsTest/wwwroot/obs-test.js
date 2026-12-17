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
    }
}

export function takeSpoken() {
    return spoken.splice(0);
}

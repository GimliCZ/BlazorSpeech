// Blazor JS initializer of the BlazorSpeech library: registers the Piper voices
// of the built-in catalog when Blazor starts. Nothing is downloaded here; a
// voice is fetched (and verified by SHA-256) only when it is first used or
// preloaded. See BlazorSpeechLibrary/piper/piper-provider.js.
//
// Opt-out (no catalog voices, so nothing is ever requested from Hugging Face):
// set globalThis.BlazorSpeechPiperCatalog = false in a script that runs before
// blazor.web.js. Voices the app adds itself are unaffected.

let started = false;

async function start() {
    if (started)
        return;
    started = true;
    if (globalThis.BlazorSpeechPiperCatalog === false)
        return;
    try {
        const { addPiperCatalogVoices } = await import("./BlazorSpeechLibrary/piper/piper-provider.js");
        addPiperCatalogVoices();
    } catch (err) {
        // Never break the app's start: without Piper the browser's own voices still work.
        console.error("CLEAN SPEECH: Piper voices could not be registered:", err);
    }
}

// Blazor Web App
export function afterWebStarted() {
    return start();
}

// Blazor Server / WebAssembly with blazor.server.js / blazor.webassembly.js
export function afterStarted() {
    return start();
}

// Registers the Piper voice "pt_PT-tugão-medium" with BlazorSpeech when Blazor starts
// (Blazor JS initializer). Outside Blazor, import this module and call register().
// Generated from voices/catalog.json by voices/tools/scaffold-voices.mjs.
import { addPiperVoice } from "../BlazorSpeech/BlazorSpeechLibrary/piper/piper-provider.js";

const files = new URL("./voice/", import.meta.url);
let registered = false;

export function register() {
    if (registered)
        return;
    registered = true;
    addPiperVoice({
        key: "pt_PT-tugão-medium",
        name: "Tugão (Piper)",
        lang: "pt-PT",
        modelUrl: new URL("pt_PT-tugão-medium.onnx", files).href,
        configUrl: new URL("pt_PT-tugão-medium.onnx.json", files).href
    });
}

// Blazor Web App
export function afterWebStarted() {
    register();
}

// Blazor Server / WebAssembly with blazor.server.js / blazor.webassembly.js
export function afterStarted() {
    register();
}

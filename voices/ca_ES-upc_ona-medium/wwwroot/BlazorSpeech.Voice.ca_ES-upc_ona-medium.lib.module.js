// Registers the Piper voice "ca_ES-upc_ona-medium" with BlazorSpeech when Blazor starts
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
        key: "ca_ES-upc_ona-medium",
        name: "Ona (Piper)",
        lang: "ca-ES",
        modelUrl: new URL("ca_ES-upc_ona-medium.onnx", files).href,
        configUrl: new URL("ca_ES-upc_ona-medium.onnx.json", files).href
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

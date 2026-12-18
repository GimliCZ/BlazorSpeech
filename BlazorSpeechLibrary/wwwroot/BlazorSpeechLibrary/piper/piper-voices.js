// Generated from voices/catalog.json by voices/tools/scaffold-voices.mjs: edit the catalog, not this file.
//
// The Piper voices BlazorSpeech offers. Files are downloaded from
// PIPER_VOICES_BASE_URL + path + ".onnx" / ".onnx.json" when a voice is first
// used, and used only when they match the SHA-256 and size below
// (piper-store.js). The revision is a commit, so these URLs never change.

export const PIPER_VOICES_REVISION = "614fc090ceb399b07c52e6c9e4c8cc6523a44b9f";

export const PIPER_VOICES_BASE_URL = `https://huggingface.co/rhasspy/piper-voices/resolve/${PIPER_VOICES_REVISION}/`;

/** @type {ReadonlyArray<{key: string, name: string, lang: string, license: string, path: string, model: {sha256: string, size: number}, config: {sha256: string, size: number}}>} */
export const PIPER_VOICES = Object.freeze([
    // Not pinned yet: run voices/tools/pin-voices.mjs, then scaffold-voices.mjs.
].map(v => Object.freeze({ ...v, model: Object.freeze(v.model), config: Object.freeze(v.config) })));

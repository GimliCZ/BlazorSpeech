# Third-party notices

BlazorSpeech ships the following files for its Piper engine in
`wwwroot/BlazorSpeechLibrary/piper/vendor` (exact versions and SHA-256 hashes
are in `versions.json` in that folder).

| Files | Source | License |
|---|---|---|
| `ort/ort.wasm.bundle.min.mjs`, `ort/ort-wasm-simd-threaded.wasm` | [onnxruntime-web](https://github.com/microsoft/onnxruntime) 1.31.1 | MIT |
| `phonemize/piper_phonemize.mjs`, `phonemize/piper_phonemize.wasm` | [@diffusionstudio/piper-wasm](https://github.com/diffusion-studio/piper-wasm) 1.0.0, a WebAssembly build of [piper-phonemize](https://github.com/rhasspy/piper-phonemize) (MIT) linked with [espeak-ng](https://github.com/espeak-ng/espeak-ng) (GPL-3.0-or-later) | MIT / GPL-3.0-or-later |
| `phonemize/piper_phonemize.data` | espeak-ng language data | GPL-3.0-or-later |

`piper_phonemize.mjs` is the upstream `piper_phonemize.js` with one line
appended (`export default createPiperPhonemize;`) so it can be imported as an
ES module.

Piper voice models are not included. Each voice has its own license, stated in
its `MODEL_CARD` in the [piper-voices](https://huggingface.co/rhasspy/piper-voices) repository.

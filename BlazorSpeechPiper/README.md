# BlazorSpeech.Piper

Offline [Piper](https://github.com/rhasspy/piper) voices for **BlazorSpeech**.
Synthesis runs entirely in the browser: espeak-ng (phonemes) and ONNX Runtime
Web (inference) are compiled to WebAssembly and run in a Web Worker. Every file
is served by your app, so nothing is downloaded from the internet at runtime.
That makes it usable where the browser's own voices are limited, such as an OBS
browser source.

## Use

1. Reference the `BlazorSpeech.Piper` package next to `BlazorSpeech`.
2. Serve a Piper voice (`.onnx` + `.onnx.json`) from your app, for example from `wwwroot/voices/`.
3. Add the voice once on the page, from JavaScript:

```js
import { addPiperVoice } from "/_content/BlazorSpeech.Piper/piper-provider.js";

addPiperVoice({
    key: "cs_CZ-jirka-medium",
    name: "Jirka (Piper)",
    lang: "cs-CZ",
    modelUrl: "/voices/cs_CZ-jirka-medium.onnx",
    configUrl: "/voices/cs_CZ-jirka-medium.onnx.json",
    preload: true
});
```

The voice then appears in `ISpeechSynthesizer.GetVoicesAsync()` with
`Engine == "piper"` and `Id == "piper:cs_CZ-jirka-medium"`. Speak with it like
any other voice (`SpeechOptions.VoiceId`), or let `SpeechOptions.Language`
pick it when the browser has no voice for that language.

Voice URLs must be on the app's own origin (cross-origin URLs are rejected).
`configurePiper({ maxLoadedModels })` limits how many models stay in memory
(default 2; a model takes roughly 20–120 MB). A model is loaded on first use or
with `preloadPiperVoice(key)`; text is split into sentences, and the first
sentence plays while the rest is still being synthesized.

### Audio and autoplay
Audio plays through Web Audio. OBS browser sources may play without user
interaction. A normal browser tab needs one click on the page first (the
browser's autoplay policy); until then a Piper utterance fails after about
1.5 s with the error `not-allowed`, the same as the browser's own voices, and
the queue moves on.

### Options mapping
- `Rate` changes Piper's speaking tempo (pitch unchanged).
- `Pitch` is approximated: audio is played faster/slower and synthesized
  longer/shorter so the tempo stays the same.
- `Volume` is applied as gain.

## Building from source

`wwwroot/vendor` (about 33 MB of WebAssembly and espeak-ng data) is not
committed. The first `dotnet build` copies it from the npm packages pinned in
`package.json`, so **Node.js 18+ and npm** must be on the PATH. To refresh it
manually: `npm ci && npm run vendor`.

## Licenses

The package is GPL-3.0-only. Bundled runtimes and their licenses are listed in
`THIRD-PARTY-NOTICES.md`. Piper voices have their own licenses (see each
voice's `MODEL_CARD`); check them before shipping a voice.

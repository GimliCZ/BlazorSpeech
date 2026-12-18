# BlazorSpeech.Piper

Offline [Piper](https://github.com/rhasspy/piper) voices for **BlazorSpeech**.
Synthesis runs entirely in the browser: espeak-ng (phonemes) and ONNX Runtime
Web (inference) are compiled to WebAssembly and run in a Web Worker. Every file
is served by your app, so nothing is downloaded from the internet at runtime.
That makes it usable where the browser's own voices are limited, such as an OBS
browser source.

## Use

### With a voice package (recommended)

Reference `BlazorSpeech.Piper` next to `BlazorSpeech`, plus one
`BlazorSpeech.Voice.*` package per voice, for example
`BlazorSpeech.Voice.cs_CZ-jirka-medium` and `BlazorSpeech.Voice.en_US-ljspeech-medium`.
Each voice package carries the model files and registers the voice when Blazor
starts (a Blazor JS initializer), so no JavaScript is needed in the app.

The voice then appears in `ISpeechSynthesizer.GetVoicesAsync()` with
`Engine == "piper"` and `Id == "piper:cs_CZ-jirka-medium"`. Speak with it like
any other voice (`SpeechOptions.VoiceId`), or let `SpeechOptions.Language`
pick it: Piper is the backup for the browser's own voices. It speaks a
language the browser has no voice for (OBS often lacks some), and takes over
when the browser's voice fails before anything is heard.

A model is loaded on first use (a medium voice is about 60 MB, so the first
sentence waits for it). To load it in advance:

```cs
builder.Services.AddBlazorSpeechPiper();   // Program.cs
```
```razor
@inject BlazorSpeech.Piper.IPiperVoices PiperVoices

await PiperVoices.PreloadAsync("piper:cs_CZ-jirka-medium");
```

Outside Blazor's startup scripts (`blazor.web.js`, `blazor.server.js`,
`blazor.webassembly.js`), import the package's module and call `register()`:
`import("/_content/BlazorSpeech.Voice.cs_CZ-jirka-medium/BlazorSpeech.Voice.cs_CZ-jirka-medium.lib.module.js").then(m => m.register())`.

How voice packages are built, and how to add another voice:
[voices/README.md](../voices/README.md).

### With your own voice files

1. Serve a Piper voice (`.onnx` + `.onnx.json`) from your app, for example from `wwwroot/voices/`.
2. Add the voice once on the page, from JavaScript:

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

### Common to both

Voice URLs must be on the app's own origin (cross-origin URLs are rejected).
`configurePiper({ maxLoadedModels })` limits how many models stay in memory
(default 2; a model takes roughly 20–120 MB). It can be called at any time,
also after voice packages have added their voices; idle models above the limit
are unloaded right away. A model is loaded on first use or
with `preloadPiperVoice(key)` / `IPiperVoices.PreloadAsync`; text is split into
sentences, and the first sentence plays while the rest is still being
synthesized.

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
voice's `MODEL_CARD`, which voice packages include in their package license);
check them before shipping a voice. Some allow non-commercial use only.

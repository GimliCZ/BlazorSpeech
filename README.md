# BlazorSpeech
<p align="center">
  <a href="https://www.nuget.org/packages/BlazorSpeech" target="_blank">
    <img src="https://img.shields.io/nuget/v/BlazorSpeech.svg?label=NuGet%20v" alt="NuGet version" style="max-height:300px;" />
    <img src="https://img.shields.io/nuget/dt/BlazorSpeech.svg?label=Downloads" alt="NuGet downloads" style="max-height:300px;" />
  </a>
  <img src="https://img.shields.io/badge/Platform-.NET%2010-orange.svg" style="max-height:300px;" alt=".NET 10" />
  <img src="https://img.shields.io/github/license/GimliCZ/BlazorSpeech" alt="License" />
  <br />
  <img src="https://img.shields.io/github/issues/GimliCZ/BlazorSpeech" alt="Issues" />
  <img src="https://img.shields.io/github/stars/GimliCZ/BlazorSpeech" alt="Stars" />
  <img src="https://img.shields.io/github/forks/GimliCZ/BlazorSpeech" alt="Forks" />
  <img src="https://img.shields.io/github/last-commit/GimliCZ/BlazorSpeech" alt="Last Commit" />
</p>

**BlazorSpeech** is a lightweight Blazor library for easy and reliable speech synthesis in web applications. It
provides simple JavaScript interop for working with browser `SpeechSynthesis` APIs and managing available voices.

---

<img width="358" height="861" alt="image" src="https://github.com/user-attachments/assets/bb787c02-5c53-4a10-9a6f-99531929fb3a" />


## Features

- Automatic detection of available speech voices
- Voice loading that never hangs, even where the browser has no voices (OBS, Linux)
- Built-in Piper engine (WebAssembly, runs in the browser): the same voice on every
  OS and browser, OBS included; 77 voices in 39 languages, downloaded when first
  used and verified by SHA-256; the browser caches the last one used (no model
  files in the package)
- Pluggable engines: browser/OS voices, Piper, or your own
- Simple integration with Blazor projects
- Includes `cleanspeech.js` for easy JS interop

---
## Installation

Install via NuGet:
```
dotnet add package BlazorSpeech
```
## Quick Start
### Register
```cs
builder.Services.AddBlazorSpeech();
```
### Inject to page
```cs
@inject ISpeechSynthesizer Speech
```
### Speak
```cs
  private async Task SpeakAsync()
    {
        if (string.IsNullOrWhiteSpace(text))
            return;

        try
        {
            var options = new SpeechOptions
            {
                // selectedVoice holds VoiceInfo.Id from GetVoicesAsync()
                VoiceId = string.IsNullOrWhiteSpace(selectedVoice) ? null : selectedVoice,
                Rate = rate,
                Pitch = pitch,
                Volume = volume,
                Queue = false
            };

            await Speech.SpeakAsync(text, options);
        }
        catch (Exception ex)
        {
            Console.WriteLine("Error {0}", ex.Message);
        }
        finally
        {
            StateHasChanged();
        }
    }
```
### Subscribe on Speech Changes
```cs
    protected override async Task OnAfterRenderAsync(bool firstRender)
    {
        if (firstRender)
        {
            await LoadVoicesAsync();
            Speech.SpeakingStateChanged += OnSpeakingStateChanged;
            isSpeaking = await Speech.IsSpeakingOrPendingSpeechAsync();
        }
        await base.OnAfterRenderAsync(firstRender);
    }
```
### React to change of voice state
```cs
    private async Task OnSpeakingStateChanged(bool speaking)
    {
        isSpeaking = speaking;

        // Ensure UI update happens
        await InvokeAsync(StateHasChanged);
    }
```
### Stop Speaking
```cs
 private async Task StopAsync()
    {
        try
        {
            await Speech.CancelAsync();
        }
        catch (Exception ex)
        {
            Console.WriteLine("Error {0}", ex.Message);
        }
        finally
        {
            StateHasChanged();
        }
    }
```
### Cleanup after use
```cs
    public void Dispose()
    {
        Speech.SpeakingStateChanged -= OnSpeakingStateChanged;
    }
```
All synthesizers on a page share one speech queue. Disposing one
(`DisposeAsync`) drops its own texts and leaves the others' speech and events alone.

### Voices and engines
Voices can come from more than one engine. `VoiceInfo.Engine` says which one
(`native` = browser/OS voices), and `VoiceInfo.Id` (`engine:voiceUri`) is unique
across all of them. Prefer `VoiceId` over `VoiceName`, because names can repeat:
```cs
var voices = await Speech.GetVoicesAsync();
var czech = voices.First(v => v.LanguageTag.StartsWith("cs"));
await Speech.SpeakAsync("Ahoj!", new SpeechOptions { VoiceId = czech.Id });
```
Voices are chosen in this order: bundled engines such as Piper first, so the
same voice speaks on every OS and browser (and in OBS, where the browser has
no cloud voices), then the browser's cloud voices (Edge's "Natural" voices,
Chrome's Google voices; they need internet), then its local (system) voices.
`GetVoicesAsync` lists the voices in the same order, and every voice stays in
the list.

- `VoiceId` (or `VoiceName`) picks exactly that voice, from any engine.
- Bundled Piper voices are listed by key, so with several voices for one
  language the first key wins (`cs_CZ-jirka-medium` before
  `cs_CZ-kasandra-medium`), however the packages happen to register.
- Otherwise `Language` picks a bundled voice (exact tag, then the same language
  in another region, so `en-GB` gets an `en-US` Piper voice even when the
  system has a British one), else one of the browser's voices (exact tag, then
  the same language; cloud before local in each). Where a region means another
  spoken language (`zh-HK` is Cantonese, `zh-CN` Mandarin), a bundled voice for
  the other region would still win: ask for such voices by `VoiceId`.
- With neither, the default is a bundled voice marked as default, else a voice
  for the browser's languages, in their order: for each language a bundled
  voice, else one of the browser's voices (cloud first). So a Slovak browser
  reads with a Slovak system voice rather than an English Piper voice. Else
  the browser's default voice; only when the browser has no voices at all (OBS
  on Linux) the first bundled voice.
- If the chosen voice fails before anything is heard, the next one in the same
  order and the same language says the text: for example a missing model file
  or audio that the browser blocks until a click (Piper), or no internet (a
  cloud voice). Not for a voice asked for by id or name, not when part of the
  text was already heard (it would repeat), not while paused, and never in
  another language: when no voice is left, the text is skipped.
- While a Piper voice chosen by language or as the default is still being
  downloaded (longer than 1.5 s), that same next voice speaks instead of
  silence; Piper takes over once it is ready. The order is the same as after a
  failure, so this can be a cloud voice, which sends the text to its online
  service. A voice asked for by id or name is waited for, and so is Piper when
  no other voice speaks the language or it was ready once before.
  In OBS this is off, because the browser's own voices don't reach the source's
  audio mixer: Piper speaks late rather than unheard, so preload it. Change it
  with `configurePiper({ speakWhileDownloading: true })` (or `false`).
- Chrome's Google voices stop in the middle of long texts (Chromium bug
  332002367); the library keeps them going with a pause/resume every 14 s.

`GetVoicesAsync` is not cached, so call it again to see engines that finished
loading later.

Additional engines plug in from JavaScript through `registerProvider(provider)`:
```js
import { registerProvider } from "./_content/BlazorSpeech/BlazorSpeechLibrary/cleanspeech.min.js";
registerProvider(myEngine);
```
`cleanspeech.js` and `cleanspeech.min.js` share one state, so either works, and
providers can be registered before or after the library is first used. The
provider contract is documented at the top of `cleanspeech.js`.

### Piper voices
BlazorSpeech has a built-in [Piper](https://github.com/rhasspy/piper) engine
that runs entirely in the browser: espeak-ng (phonemes) and ONNX Runtime Web
(inference) are compiled to WebAssembly and run in a Web Worker; text spoken by
Piper never leaves the browser. That makes it usable where the browser's own voices are
missing or limited, such as an OBS browser source, and the voice sounds the
same on every OS and browser.

The engine and its voice list come with the `BlazorSpeech` package and need no
setup. Every voice of the catalog, 77 voices in 39 languages under free
licenses (public domain, CC0, CC BY, CC BY-SA, ...; see
[voices/VOICES.md](voices/VOICES.md)), appears in `GetVoicesAsync()` with
`Engine == "piper"` and an id like `"piper:cs_CZ-jirka-medium"`. Speak with it
like any other voice (`SpeechOptions.VoiceId`), or let `SpeechOptions.Language`
pick it.

No model ships with the package. When a voice is first used (or preloaded),
the browser downloads its model (a medium voice is about 60 MB) from the
[piper-voices](https://huggingface.co/rhasspy/piper-voices) repository on
Hugging Face and keeps it in the browser's cache, so later runs, also in OBS,
load it from the cache and work offline. The cache holds only the most recently
used voice, so it never grows past one model; switching to another voice
deletes the previous one. An app that alternates voices can keep more:
`configurePiper({ maxCachedVoices: 2 })` or
`IPiperVoices.SetMaxCachedVoicesAsync(2)` (0 turns the cache off). See [Security](#security-of-downloaded-voices).
To load a voice in advance, use `IPiperVoices`, which `AddBlazorSpeech()` registers:
```razor
@inject BlazorSpeech.Interfaces.IPiperVoices PiperVoices

await PiperVoices.PreloadAsync("piper:cs_CZ-jirka-medium");
```
To show the progress of a download, whatever started it, handle
`DownloadChanged` (voices loaded from the library's cache report nothing):
```cs
// in OnAfterRenderAsync, first render:
PiperVoices.DownloadChanged += OnDownloadChanged;
// in Dispose (the service outlives the page):
PiperVoices.DownloadChanged -= OnDownloadChanged;

private Task OnDownloadChanged(PiperDownload d) => InvokeAsync(() =>
{
    status = d.State == PiperDownloadState.Downloading
        ? $"{d.VoiceId}: {d.ReceivedBytes / 1_000_000} of {d.TotalBytes / 1_000_000} MB"
        : $"{d.VoiceId}: {d.State}";
    StateHasChanged();
});
```
From JavaScript: `onPiperDownload(callback)`.

Text is split into sentences, and the first sentence plays while the rest is
still being synthesized. `IPiperVoices.ClearCacheAsync()` deletes every
downloaded voice from the browser's cache.

#### Security of downloaded voices
A voice file is trusted only by its content, never by where it came from:
- The library carries the SHA-256 and size of every model and config
  ([piper-voices.js](BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-voices.js),
  generated from [voices/catalog.json](voices/catalog.json)). URLs point at a
  fixed commit of piper-voices, never at a branch.
- A download is read with a hard size limit and hashed (WebCrypto, or a
  built-in SHA-256 where WebCrypto is missing) before anything parses it. A
  mismatch fails the voice; the bytes are not used and not cached.
- The cache (Cache API, `blazorspeech-piper-v1`) holds only verified voice
  files, keyed by their hash, and every read hashes the file again: a changed
  or damaged entry is deleted and downloaded again. A small index in the same
  cache records which voices were used last; it only decides what is deleted:
  when a voice loads or speaks, the files of all but the `maxCachedVoices` most
  recently used voices (default 1) are deleted, except files of models still
  in memory or still loading. A broken index only costs a download.
- Requests to Hugging Face carry no cookies and no referrer, and a download
  that stalls for 30 s fails (the next voice takes over). Hugging Face still
  sees the user's IP address, browser (User-Agent), the app's origin (the
  `Origin` header of every cross-origin request) and which voice is
  downloaded. To avoid that, serve the voices yourself (below) or opt out.
- The config is validated (types and ranges of the fields the engine uses) and
  the model is parsed by ONNX Runtime in a worker. Before a hash is pinned,
  `voices/tools/pin-voices.mjs` checks each file against piper-voices' own
  size, MD5 and Git LFS SHA-256, and audits the model (standard ONNX operators
  only, no external data, no custom functions). See [voices/README.md](voices/README.md).

Catalog voices are listed in every app and, like all bundled voices, come
first when a language or no voice is given, so the first sentence in a
language may wait for a download. To opt out of the catalog (no request to
Hugging Face ever), run this before `blazor.web.js`; voices you add yourself
still work:
```html
<script>globalThis.BlazorSpeechPiperCatalog = false;</script>
```

Apps with a Content Security Policy need `connect-src https://huggingface.co
https://*.hf.co` for the downloads. To serve the voices yourself (an offline
setup, or no requests to Hugging Face), copy the files of the pinned revision
to your app with the same folder layout and point the engine at them; they are
still checked against the same hashes:
```js
import { configurePiper } from "/_content/BlazorSpeech/BlazorSpeechLibrary/piper/piper-provider.js";
configurePiper({ voiceBaseUrl: "/piper-voices/" });
```

#### Your own voice files
Serve a Piper voice (`.onnx` + `.onnx.json`) from your app, for example from
`wwwroot/voices/`, and add it once on the page:
```js
import { addPiperVoice } from "/_content/BlazorSpeech/BlazorSpeechLibrary/piper/piper-provider.js";

addPiperVoice({
    key: "cs_CZ-jirka-medium",
    name: "Jirka (Piper)",
    lang: "cs-CZ",
    modelUrl: "/voices/cs_CZ-jirka-medium.onnx",
    configUrl: "/voices/cs_CZ-jirka-medium.onnx.json",
    preload: true
});
```
Voice URLs without `modelSha256` and `configSha256` (hex SHA-256 of the files,
with `modelSize`/`configSize` in bytes) must be on the app's own origin; with
them, files may come from anywhere and are verified and cached like catalog
voices.
`configurePiper({ maxLoadedModels })` limits how many models stay in memory
(default 2; a model takes roughly 20–120 MB). It can be called at any time,
also after voices were added; idle models above the limit
are unloaded right away.

#### Audio and autoplay
Piper plays through Web Audio, so in OBS it shows up in the audio mixer of the
browser source (with **Control audio via OBS**). The browser's own voices are
spoken by the OS outside the browser and don't. OBS browser sources may play
without user interaction; a normal browser tab needs one click on the page
first (the browser's autoplay policy). Until then a Piper utterance fails after
about 1.5 s with the error `not-allowed`, like the browser's own voices.

#### Piper settings
`SpeechOptions.Piper` holds the settings only Piper has. Other engines ignore
them, and a value left out keeps the default the voice was published with:
```cs
var vctk = voices.First(v => v.Id == "piper:en_GB-vctk-medium");
await Speech.SpeakAsync("Hello!", new SpeechOptions
{
    VoiceId = vctk.Id,
    Piper = new PiperOptions
    {
        Speaker = vctk.Speakers[3],                      // one of 109 speakers
        NoiseScale = 0.6f,
        NoiseW = 0.6f,
        SentenceSilence = TimeSpan.FromSeconds(0.4)
    }
});
```
| Setting | Piper's name | Range | What it does |
| --- | --- | --- | --- |
| `Speaker` | speaker id | a name from `VoiceInfo.Speakers`, or a number | who speaks in a multi-speaker voice (default `VoiceInfo.DefaultSpeaker`); all speakers share one model, so switching downloads nothing |
| `LengthScale` | `length_scale` | 0.1 to 10 | length of each sound, higher is slower; `Rate` is applied on top |
| `NoiseScale` | `noise_scale` | 0 to 2 | how much the sound varies; 0 is flat |
| `NoiseW` | `noise_w` | 0 to 2 | how much the rhythm varies; 0 is even |
| `SentenceSilence` | `sentence_silence` | 0 to 10 s | extra silence between sentences |
| `NormalizeAudio` | `normalize_audio` | on/off | every sentence at full volume (default off) |

From JavaScript: `speak({ text, voiceId, piper: { speaker, lengthScale,
noiseScale, noiseW, sentenceSilence, normalizeAudio } })`, silence in seconds.
A voice you add yourself lists its speakers with `addPiperVoice({ …, speakers:
["anna", "petr"], defaultSpeaker: "petr" })`.

#### Options mapping
- `Rate` changes Piper's speaking tempo (pitch unchanged). Piper uses 0.25 to 4;
  values outside use the nearest limit.
- `Pitch` is approximated: audio is played faster/slower and synthesized
  longer/shorter so the tempo stays the same. Piper uses 0.5 to 2.
- `Volume` is applied as gain.

#### Licenses
BlazorSpeech is GPL-3.0-only. The bundled runtimes and their licenses are
listed in [THIRD-PARTY-NOTICES.md](BlazorSpeechLibrary/THIRD-PARTY-NOTICES.md).
Piper voices have their own licenses, listed in
[voices/VOICES.md](voices/VOICES.md) (each voice's `MODEL_CARD` is next to its
model on Hugging Face). BlazorSpeech does not redistribute the models: the
browser downloads them from piper-voices. Voices whose terms are not free
(non-commercial, unclear) are not in the catalog.

### Example app
[BlazorSpeechExample](BlazorSpeechExample/README.md) uses the library and its
voice catalog straight from this repository: a player for every voice at `/`, and an
automatic test for OBS, Chrome, Edge and Firefox at `/obs`.
```
dotnet run --project BlazorSpeechExample
```

### Building from source
Needs the .NET 10 SDK and **Node.js 18+ with npm**. The Piper runtime
(`wwwroot/BlazorSpeechLibrary/piper/vendor`, about 33 MB of WebAssembly and
espeak-ng data) is not committed: the first `dotnet build` copies it from the
npm packages pinned in `BlazorSpeechLibrary/package.json`. To refresh it by
hand: `npm ci && npm run vendor` in `BlazorSpeechLibrary`. No voice is
downloaded at build time; how the voice list is made:
[voices/README.md](voices/README.md).

### Warning
Blazor Server sends the voice list from the browser in one SignalR message.
Edge (250+ voices) and Firefox can exceed SignalR's 32 KB default, so raise it:
```cs
builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents()
    .AddHubOptions(o => o.MaximumReceiveMessageSize = 2 * 1024 * 1024);
```

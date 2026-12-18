# BlazorSpeech voice packages

**[VOICES.md](VOICES.md) lists every packaged voice (57 voices in 39 languages)
with its license, and the catalog voices left out and why.**

## Layout

```
voices/
  catalog.json               the list of voices (the only file to edit per voice)
  VOICES.md                  generated: voices, licenses, what was left out
  BlazorSpeech.Voices.sln    generated: every voice package + the library
  Directory.Build.props      shared settings of all voice projects
  Directory.Build.targets    shared build step: download the voice files
  VOICE-LICENSE.md           license header of every package
  tools/                     scaffold-voices.mjs, check-catalog.mjs, fetch-voice.mjs
  packages/<id>/             generated, one per voice, all the same shape:
    BlazorSpeech.Voice.<id>.csproj
    wwwroot/BlazorSpeech.Voice.<id>.lib.module.js
```

Before this layout the voice projects lived in `voices/<id>/`. After a pull,
such folders hold only downloaded voice files (ignored by git) and can be
deleted; `scaffold-voices.mjs` warns about them.

Each folder in `packages/` builds one NuGet package, `BlazorSpeech.Voice.<id>`,
that ships one [Piper](https://github.com/rhasspy/piper) voice for the Piper
engine built into `BlazorSpeech`. A package contains:

- `wwwroot/voice/<key>.onnx`, `<key>.onnx.json`, `MODEL_CARD`: the voice, served
  by the app at `_content/BlazorSpeech.Voice.<key>/voice/`;
- `wwwroot/voice/voice.lock.json`: revision, size, MD5 and SHA-256 of each file;
- `wwwroot/BlazorSpeech.Voice.<key>.lib.module.js`: a Blazor JS initializer
  that registers the voice when Blazor starts;
- `LICENSE.md`: `VOICE-LICENSE.md` followed by the voice's `MODEL_CARD`.

Using a package needs nothing but the package reference; see "Offline voices
(Piper)" in the [main README](../README.md).

## Building

The voice files are **not committed**. The first build of a voice project
downloads them from the [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices)
repository on Hugging Face and checks each file's size and MD5 against that
repository's `voices.json`. This happens only at build time, on the build
machine; the browser always loads the files from the app's own origin.

Requirements: .NET 10 SDK, **Node.js 18+** on the PATH (plus npm, for the
library's Piper runtime), and access to `huggingface.co` the first time.

```sh
dotnet build voices/BlazorSpeech.Voices.sln -c Release
dotnet pack  voices/BlazorSpeech.Voices.sln -c Release -o artifacts
```

The library itself does not depend on any voice, so building
`BlazorSpeechLibrary` alone downloads none. The example app references four
voices (Czech and English), so building it (or the whole `BlazorSpeech.sln`)
downloads about 250 MB of voices on the first build; with
`-p:ExampleVoices=all` it references every voice. Building this solution
downloads every voice, a few GB.

- Every build checks the files against `voice.lock.json` (offline; a file is
  re-hashed only when its size or modification time changed) and downloads
  again only when `PiperVoiceKey` or `PiperVoicesRevision` changes or a file
  is missing or modified, so a broken voice can't be packed. Delete
  `wwwroot/voice` to force a fresh download.
- `PiperVoicesRevision` selects the piper-voices revision. The default is the
  commit in `catalog.json` (the one whose MODEL_CARDs were reviewed), written
  into `Directory.Build.props` by `scaffold-voices.mjs`. Voices do disappear
  from `main` (e.g. at a speaker's request), so don't build packages from it.
- `PIPER_VOICES_BASE_URL` replaces
  `https://huggingface.co/rhasspy/piper-voices/resolve` (a mirror with the same
  layout). Proxies from `HTTPS_PROXY`/`NO_PROXY` are used on Node 22.21+.

## The catalog

`catalog.json` is the one list of voices: every voice this repository
considered, `"status": "include"` (a package is generated) or `"exclude"` with
the reason. A voice inherits the terms of the model it was fine-tuned from, so
voices built on lessac (Blizzard 2013 terms), ryan (CC BY-NC-SA) or
Hi-Fi CAPTAIN (CC BY-NC-SA) are left out, as are voices whose MODEL_CARD gives
no license ("see URL"). `"note"` marks what a MODEL_CARD leaves open (no base
model named, synthetic data). `"example": true` puts a voice in the example
app.

### Adding a voice

1. Read the voice's `MODEL_CARD` in piper-voices and check the license of the
   dataset and of the base model it was fine-tuned from.
2. Add it to `catalog.json` (`key`, `name`, `license`, optional `gender`,
   `base`, `note`, `example`).
3. `node voices/tools/scaffold-voices.mjs` writes its folder in `packages/` (`.csproj` and the
   JS initializer), the solution, `VOICES.md` and, for example voices, the
   example app's references and `BlazorSpeech.sln`. Run it again after any
   catalog change; it only writes what changed. A voice that is no longer
   included is reported; `--prune` deletes its folder.
4. `node voices/tools/check-catalog.mjs` (needs huggingface.co) checks the
   catalog at its revision: every voice still exists, no included voice's
   MODEL_CARD mentions lessac, ryan, Hi-Fi CAPTAIN, non-commercial terms or
   "see URL", every included voice uses espeak phonemes (the only kind the
   engine supports) with a language in the bundled espeak-ng data. It also
   lists catalog voices nobody reviewed yet. It is a safety net, not a
   license review.
5. Build.

Generated files say so in a comment: edit the catalog, not them. Keys with
diacritics get an ASCII folder and package id (`pt_PT-tugão-medium` is
`BlazorSpeech.Voice.pt_PT-tugao-medium`); the files keep the real key.

The JS initializer must be named exactly `<PackageId>.lib.module.js`, otherwise
Blazor does not run it.

## Tests

`node tests/js/voice-catalog.test.mjs` runs both catalog tools on a temporary
repository (check-catalog against a local fake of piper-voices).
`node tests/js/fetch-voice.test.mjs` runs the fetch script against a local fake
of the piper-voices repository (no network): download, offline reuse,
re-download of a deleted or modified file, MD5 mismatch, bad arguments.

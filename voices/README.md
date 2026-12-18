# BlazorSpeech voice packages

Each folder here builds one NuGet package, `BlazorSpeech.Voice.<piper key>`,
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
`BlazorSpeechLibrary` alone downloads none. The example app references both
voices, so building it (or the whole `BlazorSpeech.sln`) downloads about
120 MB of voices on the first build.

- Every build checks the files against `voice.lock.json` (offline; a file is
  re-hashed only when its size or modification time changed) and downloads
  again only when `PiperVoiceKey` or `PiperVoicesRevision` changes or a file
  is missing or modified, so a broken voice can't be packed. Delete
  `wwwroot/voice` to force a fresh download.
- `PiperVoicesRevision` (default `main`) selects the piper-voices revision.
  `main` moves; for reproducible packages pass a commit id:
  `dotnet pack ... -p:PiperVoicesRevision=<commit>`.
- `PIPER_VOICES_BASE_URL` replaces
  `https://huggingface.co/rhasspy/piper-voices/resolve` (a mirror with the same
  layout). Proxies from `HTTPS_PROXY`/`NO_PROXY` are used on Node 22.21+.

## Adding a voice

1. Pick a key from the piper-voices `voices.json`, e.g. `de_DE-thorsten-medium`.
2. **Read its `MODEL_CARD` and check the license.** Some voices are
   non-commercial or research-only; some require attribution.
3. Copy an existing folder, rename the folder and both files to the new key,
   and change in the copy:
   - `.csproj`: `PiperVoiceKey`, `Title`, `Description`;
   - `.lib.module.js`: `key`, `name`, `lang` and the two file names.
4. `dotnet sln voices/BlazorSpeech.Voices.sln add --in-root <folder>/<project>.csproj`
   and build.

The JS initializer must be named exactly `<PackageId>.lib.module.js`, otherwise
Blazor does not run it.

## Tests

`node tests/js/fetch-voice.test.mjs` runs the fetch script against a local fake
of the piper-voices repository (no network): download, offline reuse,
re-download of a deleted or modified file, MD5 mismatch, bad arguments.

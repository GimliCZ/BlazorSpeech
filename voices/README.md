# BlazorSpeech voice catalog

The Piper voices BlazorSpeech offers, and the tools that maintain the list.
No voice file is in this repository or in any NuGet package: the browser
downloads a voice from the pinned revision of
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) on
Hugging Face the first time it is used, verifies it and keeps it in its cache.

```
voices/
  catalog.json        the list: every voice considered, with license, path and hashes
  VOICES.md           generated: table of voices and licenses
  tools/
    pin-voices.mjs    downloads and audits voices, writes path + SHA-256 + size
    onnx-audit.mjs    static checks of an ONNX model (used by pin-voices)
    scaffold-voices.mjs  writes the library's voice list and VOICES.md
    check-catalog.mjs    license and compatibility checks against piper-voices
```
The library's voice list is
`BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary/piper/piper-voices.js`
(generated; edit the catalog, not that file).

## Security

The SHA-256 values in `catalog.json` decide which bytes a browser will accept,
so they are where trust is placed:

- `pin-voices.mjs` is the only tool that writes them. It downloads each
  `<key>.onnx` and `<key>.onnx.json` at the catalog's revision and stops on any
  of: size or MD5 different from piper-voices' `voices.json`; for the model,
  SHA-256 or size different from the Git LFS pointer Hugging Face reports;
  a model that is not a well-formed ONNX file, uses operators outside the
  standard ONNX domain, refers to external data or defines functions
  (`onnx-audit.mjs`); a config the engine would refuse. `catalog.json` is
  written only when every voice passed. Each pin records the revision it was
  taken at (`pinned`); `scaffold-voices.mjs` refuses a pin from another
  revision, and a `path` that is not a plain relative path.
- The revision is a full commit id, so the URLs always name the same files.
  Voices do disappear from `main` (e.g. at a speaker's request), which is why
  the catalog never follows a branch.
- Review a diff of `catalog.json` that changes `path`, `model` or `config`
  like a code change: it changes what users download.
- In the browser (`piper/piper-store.js`): download without cookies or
  referrer, hard size limit, SHA-256 before use, cache entries keyed by hash and
  verified again on every read. See the main [README](../README.md#security-of-downloaded-voices).

## The catalog

`catalog.json` lists every voice this repository considered,
`"status": "include"` (offered) or `"exclude"` with the reason. A voice
inherits the terms of the model it was fine-tuned from, so voices built on
lessac (Blizzard 2013 terms), ryan (CC BY-NC-SA) or Hi-Fi CAPTAIN (CC BY-NC-SA)
are left out, as are voices whose MODEL_CARD gives no license ("see URL").
`"note"` marks what a MODEL_CARD leaves open (no base model named, synthetic
data). `path`, `model`, `config`,
`speakers` and `modelDefaultSpeaker` are written by `pin-voices.mjs`.

### Adding a voice

1. Read the voice's `MODEL_CARD` in piper-voices and check the license of the
   dataset and of the base model it was fine-tuned from.
2. Add it to `catalog.json` (`key`, `name`, `license`, optional `gender`,
   `base`, `note`; `defaultSpeaker` to choose who speaks by default in a
   multi-speaker voice). Speaker names are read from the voice's config when it
   is pinned.
3. `node voices/tools/check-catalog.mjs --only <key>` (needs huggingface.co):
   the voice still exists, its MODEL_CARD mentions no lessac, ryan,
   Hi-Fi CAPTAIN, non-commercial terms or "see URL", it uses espeak phonemes
   (the only kind the engine supports) with a language in the bundled
   espeak-ng data. A safety net, not a license review.
4. `node voices/tools/pin-voices.mjs --only <key>` (needs huggingface.co)
   downloads, checks and pins the files.
5. `node voices/tools/scaffold-voices.mjs` writes the library's voice list and
   `VOICES.md`. It refuses a voice that is not pinned. Run it after any
   catalog change; it only writes what changed.

To move to a newer piper-voices revision, change `revision`, run
`check-catalog.mjs`, then `pin-voices.mjs` for all voices, and review the diff.
Old files leave the browser's cache when another voice is used (the cache
keeps only the most recently used voices), or with `prunePiperCache()` (JS) or
`ClearCacheAsync()` (C#).

`PIPER_VOICES_BASE_URL` replaces `https://huggingface.co/rhasspy/piper-voices/resolve`
for the tools (a mirror with the same layout, or a local server in tests).
`pin-voices.mjs` then needs `--trust-mirror`, because the Git LFS check against
Hugging Face can't be done and the hashes rest on the mirror alone.
Proxies from `HTTPS_PROXY`/`NO_PROXY` are used on Node 22.21+ with
`NODE_USE_ENV_PROXY=1`.

## Tests

`node tests/js/voice-catalog.test.mjs` runs scaffold-voices and check-catalog
on a temporary repository (check-catalog against a local fake of
piper-voices). `node tests/js/piper-store.test.mjs` covers the browser side
(verification, size limits, cache tampering) and runs `pin-voices.mjs` and
`onnx-audit.mjs` against a fake piper-voices with tampered and hostile files.

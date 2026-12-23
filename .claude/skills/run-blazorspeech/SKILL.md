---
name: run-blazorspeech
description: Build, run, start, test, screenshot and drive BlazorSpeech and its example app in a headless container. Use to hear or check a Piper or browser voice, run the OBS test page, take a screenshot of the player, or confirm a change to cleanspeech.js, the Piper engine or the C# library in the real app.
---

BlazorSpeech is a Blazor speech library; its one runnable app is
`BlazorSpeechExample` (player at `/`, automatic test at `/obs`). Drive it with
`.claude/skills/run-blazorspeech/driver.mjs`: it builds and starts the app on a
free port, opens it in headless Chrome, runs commands from stdin and stops
everything at the end. It records what Web Audio plays, so "it spoke" is checked
on real samples and saved as a WAV.

Paths are relative to the repo root.

## Prerequisites

Node 22 with npm, Playwright (global or local) and Chrome or Chromium at
`/usr/bin/google-chrome` (another path: `CHROME=...`). The .NET 10 SDK comes from
the Ubuntu archive:

```bash
apt-get update && apt-get install -y dotnet-sdk-10.0
```

## Run (agent path)

```bash
node .claude/skills/run-blazorspeech/driver.mjs <<'EOF'
voices cs_CZ
say piper:cs_CZ-jirka-medium Dobrý den, tohle je zkouška.
say lang:cs-CZ Ahoj.
ss player
errors
EOF
```

Prints for example `piper, start 5407 ms, total 8236 ms, audio 2.8 s, RMS 0.148 -> /tmp/blazorspeech/say-1.wav`.
Exits 1 if any command failed. Screenshots, WAVs and `server.log` go to
`/tmp/blazorspeech/` (`--out <dir>` changes it; use one per parallel run).

**Check `voices` first.** If it says `0 of 0 voices`, the checkout has no pinned
Piper voices (see Gotchas) and the `say` lines above fail. Test the native path
with stand-in browser voices instead, or point `--root` at a checkout whose
voices are pinned:

```bash
node .claude/skills/run-blazorspeech/driver.mjs --fake-voices <<'EOF'
voices
say lang:cs-CZ Ahoj
say native:fake-local-en Hi
ss player
EOF
```

The full OBS test needs pinned voices and about 2 minutes (it speaks in real time):

```bash
node .claude/skills/run-blazorspeech/driver.mjs <<'EOF'
obs
ss obs
EOF
```

| command | what it does |
|---|---|
| `voices [filter]` | lists voice ids in the player |
| `say <voiceId\|lang:TAG> <text>` | speaks through the player, waits for the end, reports engine and timing; Piper audio goes to a WAV and must not be silent |
| `obs` | runs `/obs`, prints its table, fails on any FAIL row |
| `ss [name]` | screenshot of the whole page |
| `errors` | console errors, page errors, failed requests since the last call |
| `nav <path>`, `click <sel>`, `fill <sel> <text>`, `text [sel]`, `wait <sel>`, `eval <js>`, `sleep <ms>`, `quit` | the usual; selectors are Playwright's, `fill`'s can't contain spaces |

## Test

Plain Node scripts, no test runner; each ends with `ALL OK` (`CLEAN SPEECH: ...
failed` lines before it are the error cases being tested). They import the JS
modules directly, so they are also the fastest way to poke at internals:

```bash
for t in tests/js/*.test.mjs; do node "$t" || echo "FAILED $t"; done
```

## After editing cleanspeech.js

The library loads `cleanspeech.min.js`. Without this step the app runs the old code:

```bash
J=BlazorSpeechLibrary/wwwroot/BlazorSpeechLibrary
npx --yes terser $J/cleanspeech.js --module -c -m -o $J/cleanspeech.min.js
```

## Run (human path)

`dotnet run --project BlazorSpeechExample`, then http://localhost:5158. See
`BlazorSpeechExample/README.md`, which also covers OBS.

## Gotchas

- **No voices at all**: headless Chrome on Linux has no voices of its own, and
  the Piper list in `piper/piper-voices.js` is empty until
  `voices/tools/pin-voices.mjs` and `scaffold-voices.mjs` have been run.
- **Input right after page load is lost.** The page is prerendered, so the
  textarea and buttons are there before Blazor connects; the app then speaks its
  default text instead of yours. "No voices available" is already in the
  prerendered HTML, so it does not mean the page is live. The driver waits for
  the voice list or the "No voices found" alert (`/obs`: until the status leaves
  "Loading…"); after a raw `click` on a link, wait yourself.
- **Every driver run downloads its Piper models again** (about 60 MB each, from
  huggingface.co): the browser profile is new each time. `start` of the first
  `say` includes that.
- **Fake voices replace `SpeechSynthesisUtterance` too**: the real class rejects
  a voice that isn't a genuine `SpeechSynthesisVoice`. They check which voice is
  chosen and the events, not sound.
- **Killing only `dotnet run` leaves the app running**; the driver kills the
  whole process group.

## Troubleshooting

- **`'native' failed to speak: synthesis-failed`**: nothing but Chrome's empty
  native engine was available. No voices, see the first gotcha.
- **`NU1903 ... Microsoft.Extensions.Validation`** during the build: a known
  warning, not an error.

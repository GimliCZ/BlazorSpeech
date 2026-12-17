# OBS and browser test app

A small Blazor app that uses the library, the Piper engine and both voice
packages straight from this repository, to check them in OBS, Chrome, Edge
and Firefox on any OS.

## Run

Needs the .NET 10 SDK, Node.js 18+ with npm, and internet access on the first
build (it downloads the voices from Hugging Face and the WebAssembly runtime
from npm, about 150 MB together; later builds work offline).

```sh
dotnet run --project tests/ObsTest
```

The app listens on http://localhost:5170.

- **http://localhost:5170/obs** runs the automatic test. In OBS it starts by
  itself; in a browser click **Start test** (browsers play audio only after a
  click). Results show on the page, in the console, and are saved to
  `tests/ObsTest/obs-test-results/<time>-<obs|chrome|edge|firefox>.json`.
- **http://localhost:5170/** is a manual player: pick any voice, speak, stop,
  preload.

The automatic test lists all voices (the browser's own and Piper's), loads
both Piper models, then speaks: Piper Czech, Piper English, the browser's
English and Czech voices (skipped when missing), a sentence chosen only by
language `cs-CZ` (must be Piper's Jirka even when the system has a Czech
voice: bundled voices come first), one with neither voice nor language (a
Piper voice when one speaks a language of the browser, otherwise the browser's
default voice), Piper with rate 1.5 and pitch 1.2, a long Czech text, and a
stop in the middle of speech. "Start ms" is the time from the call to the
first sound, "Total ms" until it finished, and "Detail" shows which voice
actually spoke. The stop step also checks Piper's audio buffers: none may keep
playing after the stop, and none may start afterwards. Its "Total ms" is the
time from the stop call to the idle event.

## In OBS

1. Start the app, then in OBS: **Sources → + → Browser**, URL
   `http://localhost:5170/obs`, width 1280, height 720.
2. Run it twice: with **Control audio via OBS** off, and on. With it on, Piper
   should show up in the OBS audio mixer (Web Audio); the system's own voices
   may keep playing straight to the speakers, because the OS speaks them
   outside the browser.
3. To run again: right-click the source → **Refresh**, or **Interact** →
   **Run again**.
4. If something fails, start OBS with `--remote-debugging-port=9222` and open
   http://localhost:9222 in Chrome to see the page's console.

## What to listen for

The numbers don't tell whether it sounds right:

- Does Jirka sound natural, including numbers and dates in the long text?
- Are the pauses between sentences of the long text short?
- Does rate 1.5 / pitch 1.2 still sound clear?
- Does Stop cut the sound off at once?

Send back the JSON files from `obs-test-results/` and what you heard.

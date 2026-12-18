# BlazorSpeech example

The one example app of this repository. It uses the library (with its built-in
Piper engine) and four voice packages (Czech: Jirka, Kasandra; English:
LJSpeech, Norman) straight from the source, so it always
shows the current code. Use it to try the voices and to test them in OBS,
Chrome, Edge and Firefox on any OS.

## Run

Needs the .NET 10 SDK, Node.js 18+ with npm, and internet access on the first
build (it downloads the voices from Hugging Face and the WebAssembly runtime
from npm, about 280 MB together; later builds work offline).

```sh
dotnet run --project BlazorSpeechExample
```

To try every voice of the catalog ([57 voices in 39 languages](../voices/VOICES.md)),
build with all voice packages (a few GB on the first build):

```sh
dotnet run --project BlazorSpeechExample -p:ExampleVoices=all
```

Use the command line for this. Rider and Visual Studio restore only the
projects in `BlazorSpeech.sln`, which holds the four default voices, so with
the switch set there they fail with NU1105.

The app listens on http://localhost:5158.

- **http://localhost:5158/** is the player: pick any voice (or let the
  language pick one), speak, stop, preload a Piper voice. The English and Czech
  sample buttons fill in a text and its language.
- **http://localhost:5158/obs** runs the automatic test. In OBS it starts by
  itself; in a browser click **Start test** (browsers play audio only after a
  click). Results show on the page, in the console, and are saved to
  `BlazorSpeechExample/obs-test-results/<time>-<obs|chrome|edge|firefox>.json`
  (only in the Development environment, which `dotnet run` uses).

The automatic test checks that all four Piper voices are registered, loads
the Jirka and LJSpeech models, then speaks: Piper Czech, Piper English, the
browser's English and Czech voices (skipped when missing), a sentence chosen
only by language `cs-CZ` (must be Piper's Jirka even when the system has a
Czech voice: bundled voices come first, and of two Czech Piper voices the first
by key), one with neither voice nor language (for the browser's first language
that any voice speaks: Piper if it speaks it, else the browser's own voice),
Piper with rate 1.5 and pitch 1.2, a long Czech text, Kasandra and Norman
(their models load when they speak), and a
stop in the middle of speech. "Start ms" is the time from the call to the
first sound, "Total ms" until it finished, and "Detail" shows which voice
actually spoke. The stop step also checks Piper's audio buffers: none may keep
playing after the stop, and none may start afterwards. Its "Total ms" is the
time from the stop call to the idle event.

## In OBS

1. Start the app, then in OBS: **Sources → + → Browser**, URL
   `http://localhost:5158/obs`, width 1280, height 720.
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

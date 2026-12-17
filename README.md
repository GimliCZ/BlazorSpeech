# BlazorSpeech
<p align="center">
  <a href="https://www.nuget.org/packages/BlazorSpeech/1.0.1" target="_blank">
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
- Pluggable engines: browser/OS voices plus your own (e.g. bundled offline voices)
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
### Voices and engines
Voices can come from more than one engine. `VoiceInfo.Engine` says which one
(`native` = browser/OS voices), and `VoiceInfo.Id` (`engine:voiceUri`) is unique
across all of them. Prefer `VoiceId` over `VoiceName`, because names can repeat:
```cs
var voices = await Speech.GetVoicesAsync();
var czech = voices.First(v => v.LanguageTag.StartsWith("cs"));
await Speech.SpeakAsync("Ahoj!", new SpeechOptions { VoiceId = czech.Id });
```
Bundled engines such as Piper come first, so the same voice speaks on every OS
and browser, and the browser's own voices are the fallback. `GetVoicesAsync`
lists bundled voices first. If the voice is not found, the library picks a voice
matching `Language`: a bundled voice (exact tag before language only), else one
of the browser's. Without `Language` it uses a bundled voice: the one marked as
default, else one matching the browser's language, else the first. The
browser's own default voice is used only when no bundled engine has voices.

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

### Offline voices (Piper)
The optional `BlazorSpeech.Piper` package adds a Piper engine that runs fully
in the browser (WebAssembly, no network at runtime), for places where the
browser's own voices are missing or limited, such as an OBS browser source.
Voices come as separate packages (`BlazorSpeech.Voice.cs_CZ-jirka-medium`,
`BlazorSpeech.Voice.en_US-ljspeech-medium`, ...) that register themselves.
See [BlazorSpeechPiper/README.md](BlazorSpeechPiper/README.md) and
[voices/README.md](voices/README.md). To try it in OBS or a browser, run the
test app in [tests/ObsTest](tests/ObsTest/README.md).

### Warning
For Firefox users its recommended to increase message size of RSignal to 2MB


namespace BlazorSpeech.Interfaces;

/// <summary>
///     Controls the offline Piper engine that is part of BlazorSpeech. Voices
///     themselves are added by voice packages (BlazorSpeech.Voice.*) or from
///     JavaScript (addPiperVoice).
/// </summary>
public interface IPiperVoices : IAsyncDisposable
{
    /// <summary>
    ///     Loads a voice model into memory now, so the first sentence spoken with it
    ///     has no load delay. Completes when the model is ready.
    /// </summary>
    /// <param name="voiceKey">
    ///     The voice key (e.g. "cs_CZ-jirka-medium") or its <c>VoiceInfo.Id</c>
    ///     ("piper:cs_CZ-jirka-medium").
    /// </param>
    /// <param name="ct">Cancellation token.</param>
    ValueTask PreloadAsync(string voiceKey, CancellationToken ct = default);
}

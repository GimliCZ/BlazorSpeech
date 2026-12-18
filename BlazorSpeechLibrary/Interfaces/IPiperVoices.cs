namespace BlazorSpeech.Interfaces;

/// <summary>
///     Controls the Piper engine that is part of BlazorSpeech. Its catalog voices
///     are registered when Blazor starts and downloaded (verified by SHA-256, then
///     cached by the browser) on first use; own voices are added from JavaScript
///     (addPiperVoice).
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

    /// <summary>
    ///     Deletes every downloaded voice file from the browser's cache. Voices
    ///     download again when next used. Models already in memory stay loaded.
    /// </summary>
    /// <param name="ct">Cancellation token.</param>
    ValueTask ClearCacheAsync(CancellationToken ct = default);
}

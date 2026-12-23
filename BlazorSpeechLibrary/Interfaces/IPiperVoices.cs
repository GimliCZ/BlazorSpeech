using BlazorSpeech.Models;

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
    ///     Raised about four times a second while a voice downloads, then once with
    ///     <see cref="PiperDownloadState.Ready" /> or <see cref="PiperDownloadState.Failed" />.
    ///     Covers every download on the page, whatever started it. Subscribe in OnAfterRenderAsync and
    ///     unsubscribe in Dispose: this service outlives the component.
    /// </summary>
    event Func<PiperDownload, Task>? DownloadChanged;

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

    /// <summary>
    ///     Sets how many downloaded voices the browser keeps in its cache (default 1, the most
    ///     recently used; a medium voice is about 60 MB). Raise it for an app that alternates
    ///     voices, so switching doesn't download again. 0 turns the cache off and empties it.
    ///     Applies to the whole page.
    /// </summary>
    /// <param name="maxCachedVoices">Number of voices, 0 or more.</param>
    /// <param name="ct">Cancellation token.</param>
    ValueTask SetMaxCachedVoicesAsync(int maxCachedVoices, CancellationToken ct = default);
}

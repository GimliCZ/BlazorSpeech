namespace BlazorSpeech.Models;

/// <summary>State of a Piper voice download.</summary>
public enum PiperDownloadState
{
    /// <summary>Bytes are arriving.</summary>
    Downloading,

    /// <summary>Downloaded, verified and loaded: the voice can speak.</summary>
    Ready,

    /// <summary>The download, its verification or loading the model failed.</summary>
    Failed
}

/// <summary>
///     Progress of a Piper voice being downloaded. Voices loaded from the library's cache report nothing;
///     own voices added without SHA-256 are not kept there and report every load.
/// </summary>
/// <param name="VoiceId">The voice's <c>VoiceInfo.Id</c>, e.g. "piper:cs_CZ-jirka-medium".</param>
/// <param name="State">Where the download is.</param>
/// <param name="ReceivedBytes">Bytes of the model received so far.</param>
/// <param name="TotalBytes">Size of the model; null when not known (own voices added without a size).</param>
/// <param name="Error">What went wrong, when <paramref name="State" /> is <see cref="PiperDownloadState.Failed" />.</param>
public sealed record PiperDownload(
    string VoiceId,
    PiperDownloadState State,
    long ReceivedBytes,
    long? TotalBytes,
    string? Error = null);

namespace BlazorSpeech.DTOs;

public sealed record VoiceDto(
    string Name,
    string Lang,
    string VoiceUri,
    bool IsDefault,
    bool IsLocalService)
{
    /// <summary>
    ///     Unique voice id across engines ("engine:voiceUri"). Null from older script versions.
    /// </summary>
    public string? Id { get; init; }

    /// <summary>
    ///     Engine that provides the voice ("native", "piper", ...). Null from older script versions.
    /// </summary>
    public string? Engine { get; init; }
}
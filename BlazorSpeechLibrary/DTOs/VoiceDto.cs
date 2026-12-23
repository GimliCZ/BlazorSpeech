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

    /// <summary>
    ///     Names of the speakers in a multi-speaker voice. Null when the voice has one speaker.
    /// </summary>
    public string[]? Speakers { get; init; }

    /// <summary>
    ///     The speaker used when none is asked for. Null when not known.
    /// </summary>
    public string? DefaultSpeaker { get; init; }
}
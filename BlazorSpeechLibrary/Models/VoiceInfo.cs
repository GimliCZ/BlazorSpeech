using BlazorSpeech.DTOs;

namespace BlazorSpeech.Models;

/// <summary>
///     Immutable voice metadata exposed to consumers
/// </summary>
public sealed record VoiceInfo
{
    internal VoiceInfo(VoiceDto dto)
    {
        Name = dto.Name;
        LanguageTag = dto.Lang;
        VoiceUri = dto.VoiceUri;
        IsDefault = dto.IsDefault;
        IsLocalService = dto.IsLocalService;
        Engine = dto.Engine ?? "native";
        Id = dto.Id ?? $"{Engine}:{dto.VoiceUri}";
        Speakers = dto.Speakers ?? [];
        DefaultSpeaker = dto.DefaultSpeaker;
    }

    /// <summary>
    ///     Unique voice id across all engines ("engine:voiceUri"). Pass it to <c>SpeechOptions.VoiceId</c>.
    /// </summary>
    public string Id { get; }

    /// <summary>
    ///     Engine that provides the voice: "native" (browser/OS) or a bundled engine such as "piper".
    /// </summary>
    public string Engine { get; }

    public string Name { get; }
    public string LanguageTag { get; }
    public string VoiceUri { get; }
    public bool IsDefault { get; }
    public bool IsLocalService { get; }

    /// <summary>
    ///     Speakers of a multi-speaker Piper voice, to pass to <c>PiperOptions.Speaker</c>.
    ///     Empty when the voice has only one speaker.
    /// </summary>
    public IReadOnlyList<string> Speakers { get; }

    /// <summary>
    ///     The speaker used when <c>PiperOptions.Speaker</c> is not set; null when the voice has only one.
    /// </summary>
    public string? DefaultSpeaker { get; }

    /// <summary>Voices are equal when all their data is, the speakers included.</summary>
    public bool Equals(VoiceInfo? other)
    {
        return other is not null
               && Id == other.Id
               && Engine == other.Engine
               && Name == other.Name
               && LanguageTag == other.LanguageTag
               && VoiceUri == other.VoiceUri
               && IsDefault == other.IsDefault
               && IsLocalService == other.IsLocalService
               && DefaultSpeaker == other.DefaultSpeaker
               && Speakers.SequenceEqual(other.Speakers);
    }

    public override int GetHashCode()
    {
        return HashCode.Combine(Id, Name, LanguageTag);
    }

    public override string ToString()
    {
        return $"{Name} [{LanguageTag}] ({Engine}){(IsDefault ? " (default)" : "")}";
    }
}
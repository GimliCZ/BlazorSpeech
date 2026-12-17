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

    public override string ToString()
    {
        return $"{Name} [{LanguageTag}] ({Engine}){(IsDefault ? " (default)" : "")}";
    }
}
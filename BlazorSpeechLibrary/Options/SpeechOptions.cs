namespace BlazorSpeech.Options;

/// <summary>
///     Speech configuration - immutable for thread safety
/// </summary>
public sealed record SpeechOptions
{
    public static readonly SpeechOptions Default = new();

    /// <summary>
    ///     Voice name. Prefer <see cref="VoiceId" />: names can repeat across engines.
    ///     With neither set (or not found), the voice is chosen by <see cref="Language" />,
    ///     else the browser's default voice is used. Bundled engines (e.g. Piper) speak only when
    ///     the browser has no voice for the language, has no voices at all (OBS on Linux), or
    ///     its voice fails before anything is heard.
    /// </summary>
    public string? VoiceName { get; init; }

    /// <summary>
    ///     Unique voice id from <c>VoiceInfo.Id</c>. Takes precedence over <see cref="VoiceName" />;
    ///     names are not unique once more engines are registered.
    /// </summary>
    public string? VoiceId { get; init; }

    /// <summary>
    ///     Speech rate: 0.1 to 10.0 (default: 1.0)
    /// </summary>
    public float Rate { get; init; } = 1.0f;

    /// <summary>
    ///     Pitch: 0.0 to 2.0 (default: 1.0)
    /// </summary>
    public float Pitch { get; init; } = 1.0f;

    /// <summary>
    ///     Volume: 0.0 to 1.0 (default: 1.0)
    /// </summary>
    public float Volume { get; init; } = 1.0f;

    /// <summary>
    ///     Language/locale (BCP 47 tag, e.g. "en-US"). Picks the voice when no voice is given or
    ///     found: the browser's own voices first (cloud before local), then bundled engines' voices
    ///     (e.g. Piper) for languages the browser can't speak.
    /// </summary>
    public string? Language { get; init; }

    /// <summary>
    ///     Enables Queue texts
    /// </summary>
    public bool Queue { get; init; } = false;
}
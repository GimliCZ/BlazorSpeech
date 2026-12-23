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
    ///     else the default voice is used: a voice for the browser's first language that any
    ///     voice speaks (a bundled engine's voice such as Piper first, then the browser's cloud
    ///     voices, then its local ones), otherwise the browser's default voice.
    /// </summary>
    public string? VoiceName { get; init; }

    /// <summary>
    ///     Unique voice id from <c>VoiceInfo.Id</c>. Takes precedence over <see cref="VoiceName" />;
    ///     names are not unique once more engines are registered.
    /// </summary>
    public string? VoiceId { get; init; }

    /// <summary>
    ///     Speech rate: 0.1 to 10.0 (default: 1.0). Piper voices speak at 0.25 to 4.0; values
    ///     outside that use the nearest limit.
    /// </summary>
    public float Rate { get; init; } = 1.0f;

    /// <summary>
    ///     Pitch: 0.0 to 2.0 (default: 1.0). Piper voices use 0.5 to 2.0; lower values use 0.5.
    /// </summary>
    public float Pitch { get; init; } = 1.0f;

    /// <summary>
    ///     Volume: 0.0 to 1.0 (default: 1.0)
    /// </summary>
    public float Volume { get; init; } = 1.0f;

    /// <summary>
    ///     Language/locale (BCP 47 tag, e.g. "en-US"). Picks the voice when no voice is given or
    ///     found: bundled engines' voices (e.g. Piper) first, so the voice is the same on every OS,
    ///     then the browser's cloud voices, then its local ones. If the chosen voice fails before
    ///     anything is heard, or a Piper voice is still being downloaded, the next one in the same
    ///     language says the text.
    /// </summary>
    public string? Language { get; init; }

    /// <summary>
    ///     Enables Queue texts
    /// </summary>
    public bool Queue { get; init; } = false;

    /// <summary>
    ///     Settings only the Piper engine has (speaker, noise and length scales, pauses).
    ///     Ignored when another engine speaks. Null = the voice's own defaults.
    /// </summary>
    public PiperOptions? Piper { get; init; }
}
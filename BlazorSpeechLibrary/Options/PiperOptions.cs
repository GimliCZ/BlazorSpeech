namespace BlazorSpeech.Options;

/// <summary>
///     Settings of the Piper engine, for voices with <c>VoiceInfo.Engine == "piper"</c>.
///     A value left null keeps the default the voice was published with.
///     Speed, pitch and volume are in <see cref="SpeechOptions" />.
/// </summary>
public sealed record PiperOptions
{
    /// <summary>
    ///     Who speaks in a multi-speaker voice: a name from <c>VoiceInfo.Speakers</c>, or a speaker
    ///     number. Voices with one speaker ignore it.
    /// </summary>
    public string? Speaker { get; init; }

    /// <summary>
    ///     How long each sound is: 0.1 to 10.0 (Piper's length_scale, usually about 1.0; higher is
    ///     slower). <see cref="SpeechOptions.Rate" /> is applied on top, so normally set only one of them.
    /// </summary>
    public float? LengthScale { get; init; }

    /// <summary>
    ///     How much the sound varies: 0.0 to 2.0 (Piper's noise_scale, usually 0.3 to 0.7).
    ///     0 is flat and the same every time; high values are livelier, then rough.
    /// </summary>
    public float? NoiseScale { get; init; }

    /// <summary>
    ///     How much the rhythm varies: 0.0 to 2.0 (Piper's noise_w, usually 0.3 to 0.8).
    ///     0 is even, like a metronome; high values stretch and shorten sounds.
    /// </summary>
    public float? NoiseW { get; init; }

    /// <summary>
    ///     Silence between sentences, up to 10 seconds (default: none beyond the voice's own pause).
    /// </summary>
    public TimeSpan? SentenceSilence { get; init; }

    /// <summary>
    ///     Plays every sentence at full volume, so voices and speakers are equally loud.
    ///     Default: false.
    /// </summary>
    public bool NormalizeAudio { get; init; }
}

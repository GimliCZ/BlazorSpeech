using BlazorSpeech.Models;
using BlazorSpeech.Options;

namespace BlazorSpeech.Interfaces;

/// <summary>
///     Core speech synthesis abstraction - minimal, performant, cancellable.
///     All instances on a page share one speech queue. Disposing one leaves the others'
///     speech and events alone; disposing the last one stops speech.
/// </summary>
public interface ISpeechSynthesizer : IAsyncDisposable
{
    /// <summary>
    ///     Speak text with specified options. Cancellable, non-blocking.
    /// </summary>
    ValueTask SpeakAsync(string text, SpeechOptions? options = null, CancellationToken ct = default);

    /// <summary>
    ///     Check if currently speaking (best effort, may not be 100% accurate in browser mode)
    /// </summary>
    ValueTask<bool> IsSpeakingOrPendingSpeechAsync(CancellationToken ct = default);

    /// <summary>
    ///     Get available voices from all engines. Not cached: engines can register
    ///     or finish loading voices later, so call again to refresh.
    /// </summary>
    ValueTask<IReadOnlyList<VoiceInfo>> GetVoicesAsync(CancellationToken ct = default);
    
    /// <summary>
    ///     Stop current speech immediately. Safe to call multiple times.
    /// </summary>
    ValueTask CancelAsync(CancellationToken ct = default);
    
    /// <summary>
    ///     Pause current speech if supported.
    /// </summary>
    ValueTask PauseAsync(CancellationToken ct = default);

    /// <summary>
    ///     Resume paused speech if supported.
    /// </summary>
    ValueTask ResumeAsync(CancellationToken ct = default);
    
    /// <summary>
    ///     True if speech is currently speaking.
    /// </summary>
    ValueTask<bool> IsSpeakingAsync(CancellationToken ct = default);

    /// <summary>
    ///     True if speech is paused.
    /// </summary>
    ValueTask<bool> IsPausedAsync(CancellationToken ct = default);

    /// <summary>
    ///     True if speech is pending in queue.
    /// </summary>
    ValueTask<bool> IsPendingAsync(CancellationToken ct = default);
    
    /// <summary>
    ///     Fired when speaking state changes (true = speaking, false = idle).
    /// </summary>
    event Func<bool, Task>? SpeakingStateChanged;
    
}
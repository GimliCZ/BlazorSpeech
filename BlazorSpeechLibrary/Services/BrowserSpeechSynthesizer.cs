using BlazorSpeech.DTOs;
using BlazorSpeech.Interfaces;
using BlazorSpeech.Models;
using BlazorSpeech.Options;
using Microsoft.Extensions.Options;
using Microsoft.JSInterop;

namespace BlazorSpeech.Services;

/// <summary>
///     Browser-based speech synthesis - minimal JS interop, zero events crossing boundary
/// </summary>
public sealed class BrowserSpeechSynthesizer : ISpeechSynthesizer
{
    private static readonly string AssemblyName =
        typeof(BrowserSpeechSynthesizer).Assembly.GetName().Name ?? "BlazorSpeechLibrary";

    private readonly Lazy<Task<IJSObjectReference>> _moduleTask;
    private string? _clientToken;
    private bool _disposed;
    private DotNetObjectReference<BrowserSpeechSynthesizer>? _objectReference;
    private Func<bool, Task>? _speakingStateChangedHandler;
    private IJSObjectReference? _subscriptionHandle;
    private Task? _subscribeTask;

    public BrowserSpeechSynthesizer(IJSRuntime jsRuntime, IOptions<BlazorSpeechOptions>? options = null)
    {
        var opts = options?.Value ?? new BlazorSpeechOptions();

        // Use custom path if provided, otherwise auto-detect
        var jsPath = opts.CustomJavaScriptPath
                     ?? $"./_content/{AssemblyName}/BlazorSpeechLibrary/{opts.JavaScriptFileName}";

        _moduleTask = new Lazy<Task<IJSObjectReference>>(() => LoadModuleAsync(jsRuntime, jsPath));
    }

    private async Task<IJSObjectReference> LoadModuleAsync(IJSRuntime jsRuntime, string jsPath)
    {
        var module = await jsRuntime.InvokeAsync<IJSObjectReference>("import", jsPath);
        // Every synthesizer on the page shares one controller in JS; the token tells it
        // when the last of them is gone.
        try
        {
            _clientToken = await module.InvokeAsync<string>("attach");
        }
        catch (JSException)
        {
            // A custom script from an older version: it still speaks, but can't count its users.
        }
        return module;
    }

    /// <summary>
    ///     Event fired when speaking state changes
    /// </summary>
    public event Func<bool, Task>? SpeakingStateChanged
    {
        add
        {
            var hadHandlers = _speakingStateChangedHandler != null;
            _speakingStateChangedHandler += value;

            // Subscribe to JS events when first handler is added
            if (!hadHandlers && _speakingStateChangedHandler != null)
                _subscribeTask = SubscribeToSpeakingStateAsync();
        }
        remove
        {
            _speakingStateChangedHandler -= value;

            // Unsubscribe from JS events when last handler is removed
            if (_speakingStateChangedHandler == null)
                _ = UnsubscribeFromSpeakingStateAsync();
        }
    }


    public async ValueTask SpeakAsync(string text, SpeechOptions? options = null, CancellationToken ct = default)
    {
        ThrowIfDisposed();

        if (string.IsNullOrWhiteSpace(text))
            return;

        options ??= SpeechOptions.Default;

        // Sanitize input to prevent injection attacks
        var sanitized = SanitizeText(text);

        var module = await _moduleTask.Value;

        // Fire-and-forget - JS owns execution completely
        // No events, no callbacks, no sync context crossing
        await module.InvokeVoidAsync("speak", ct, new
        {
            text = sanitized,
            voice = options.VoiceName,
            voiceId = options.VoiceId,
            rate = Math.Clamp(options.Rate, 0.1f, 10.0f),
            pitch = Math.Clamp(options.Pitch, 0.0f, 2.0f),
            volume = Math.Clamp(options.Volume, 0.0f, 1.0f),
            lang = options.Language,
            queue =  options.Queue,
            client = _clientToken,
            piper = options.Piper is { } piper
                ? new
                {
                    speaker = piper.Speaker,
                    lengthScale = piper.LengthScale,
                    noiseScale = piper.NoiseScale,
                    noiseW = piper.NoiseW,
                    sentenceSilence = piper.SentenceSilence?.TotalSeconds,
                    normalizeAudio = piper.NormalizeAudio
                }
                : null,
        });
    }

    public async ValueTask CancelAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        var module = await _moduleTask.Value;
        await module.InvokeVoidAsync("cancel", ct);
    }
    
    public async ValueTask PauseAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        var module = await _moduleTask.Value;
        await module.InvokeVoidAsync("pause", ct);
    }
    
    public async ValueTask ResumeAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        var module = await _moduleTask.Value;
        await module.InvokeVoidAsync("resume", ct);
    }


    public async ValueTask<bool> IsSpeakingOrPendingSpeechAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        var module = await _moduleTask.Value;
        return await module.InvokeAsync<bool>("isSpeaking", ct);
    }
    
    public async ValueTask<bool> IsPausedAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        var module = await _moduleTask.Value;
        return await module.InvokeAsync<bool>("getPaused", ct);
    }

    public async ValueTask<bool> IsPendingAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        var module = await _moduleTask.Value;
        return await module.InvokeAsync<bool>("getPending", ct);
    }

    public async ValueTask<bool> IsSpeakingAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        var module = await _moduleTask.Value;
        return await module.InvokeAsync<bool>("getSpeaking", ct);
    }

    public async ValueTask<IReadOnlyList<VoiceInfo>> GetVoicesAsync(CancellationToken ct = default)
    {
        ThrowIfDisposed();

        try
        {
            var module = await _moduleTask.Value;

            // Not cached: engines can register or finish loading their voices
            // at any time, so every call reads the live list from JS.
            // JS waits (bounded) for engines to report their voices first.
            var voices = await module.InvokeAsync<VoiceDto[]?>("getVoices", ct);

            if (voices is null || voices.Length == 0)
                return Array.Empty<VoiceInfo>();

            // The order of the voice selection in JS: bundled engines (e.g. Piper),
            // then the browser's cloud voices, then its local ones.
            return voices
                .Select(dto => new VoiceInfo(dto))
                .OrderBy(v => v.Engine == "native")
                .ThenBy(v => v.IsLocalService)
                .ThenByDescending(v => v.IsDefault)
                .ThenBy(v => v.LanguageTag)
                .ToList()
                .AsReadOnly();
        }
        catch (Exception ex)
        {
            // Log error but don't throw - return empty list
            Console.WriteLine($"CLEAN SPEECH LIBRARY: Error loading voices: {ex.Message}");
            return Array.Empty<VoiceInfo>();
        }
    }
    
    /// <summary>
    ///     JS callback - invoked when speaking state changes
    /// </summary>
    [JSInvokable]
    public async Task OnSpeakingStateChanged(bool isSpeaking)
    {
        if (_disposed)
            return;

        var handler = _speakingStateChangedHandler;
        if (handler != null)
            await handler.Invoke(isSpeaking);
    }

    private async Task SubscribeToSpeakingStateAsync()
    {
        if (_disposed || _subscriptionHandle != null)
            return;

        try
        {
            _objectReference ??= DotNetObjectReference.Create(this);

            // Loads the module if nothing else has yet, so subscribing before
            // any other call on the synthesizer still works.
            var module = await _moduleTask.Value;
            if (_disposed || _speakingStateChangedHandler == null || _subscriptionHandle != null)
                return;

            // Register callback with JS and store the handle for cleanup
            var handle = await module.InvokeAsync<IJSObjectReference>(
                "onSpeakingStateChanged",
                _objectReference,
                nameof(OnSpeakingStateChanged));

            if (_disposed || _speakingStateChangedHandler == null || _subscriptionHandle != null)
            {
                // Last handler was removed (or we were disposed) while subscribing.
                await ReleaseSubscriptionAsync(module, handle);
                return;
            }

            _subscriptionHandle = handle;
        }
        catch (Exception ex)
        {
            Console.WriteLine($"CLEAN SPEECH LIBRARY: Error subscribing to speaking state: {ex.Message}");
        }
    }

    private async Task UnsubscribeFromSpeakingStateAsync()
    {
        // Let a subscription that is still being created finish first,
        // otherwise its handle would leak.
        var pending = _subscribeTask;
        if (pending != null)
            await pending;

        if (_disposed || !_moduleTask.IsValueCreated || _subscriptionHandle == null)
            return;

        // A handler was added again while we were waiting.
        if (_speakingStateChangedHandler != null)
            return;

        try
        {
            var module = await _moduleTask.Value;
            var handle = _subscriptionHandle;
            _subscriptionHandle = null;
            await ReleaseSubscriptionAsync(module, handle);
        }
        catch (Exception ex)
        {
            Console.WriteLine($"CLEAN SPEECH LIBRARY: Error unsubscribing from speaking state: {ex.Message}");
        }
    }

    private static async Task ReleaseSubscriptionAsync(IJSObjectReference module, IJSObjectReference handle)
    {
        try
        {
            await module.InvokeVoidAsync("unsubscribeFromSpeakingState", handle);
            await handle.DisposeAsync();
        }
        catch (JSDisconnectedException)
        {
            // Circuit disconnected – NOOP
        }
    }
    
    public async ValueTask DisposeAsync()
    {
        if (_disposed)
            return;

        _disposed = true;

        _speakingStateChangedHandler = null;

        try
        {
            // A subscription still being created sees _disposed and releases itself.
            if (_subscribeTask != null)
                await _subscribeTask;

            if (_moduleTask.IsValueCreated)
            {
                var module = await _moduleTask.Value;
                if (_subscriptionHandle != null)
                    await ReleaseSubscriptionAsync(module, _subscriptionHandle);
                // Only this instance leaves: others on the page keep speaking.
                if (_clientToken != null)
                    await module.InvokeVoidAsync("detach", _clientToken);
                else
                    await module.InvokeVoidAsync("dispose");
                await module.DisposeAsync();
            }
        }
        catch (Exception e) when (e is JSDisconnectedException or JSException
                                       or InvalidOperationException or OperationCanceledException)
        {
            // Circuit already gone, or the module never loaded: Dispose must not throw.
        }
        _subscriptionHandle = null;
        // Dispose DotNetObjectReference
        _objectReference?.Dispose();
        _objectReference = null;
    }


    private static string SanitizeText(string text)
    {
        // Utterance text is plain text, not markup. Escaping to "&lt;" made some
        // engines read the entity aloud, so angle brackets are dropped instead
        // (still prevents SSML injection on engines that interpret markup).
        return text
            .Replace('<', ' ')
            .Replace('>', ' ')
            .Trim();
    }

    private void ThrowIfDisposed()
    {
        if (_disposed)
            throw new ObjectDisposedException(nameof(BrowserSpeechSynthesizer));
    }
}
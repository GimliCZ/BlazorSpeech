using BlazorSpeech.Interfaces;
using BlazorSpeech.Models;
using Microsoft.Extensions.Logging;
using Microsoft.JSInterop;

namespace BlazorSpeech.Services;

/// <summary>
///     JS interop wrapper around piper/piper-provider.js.
/// </summary>
public sealed class PiperVoices : IPiperVoices
{
    private static readonly string ModulePath =
        $"./_content/{typeof(PiperVoices).Assembly.GetName().Name ?? "BlazorSpeech"}/BlazorSpeechLibrary/piper/piper-provider.js";
    private const string IdPrefix = "piper:";

    private readonly Lazy<Task<IJSObjectReference>> _moduleTask;
    private readonly ILogger<PiperVoices>? _logger;
    private bool _disposed;
    private Func<PiperDownload, Task>? _downloadChanged;
    private DotNetObjectReference<PiperVoices>? _self;
    private Task<IJSObjectReference?>? _subscription;

    public PiperVoices(IJSRuntime jsRuntime, ILogger<PiperVoices>? logger = null)
    {
        _logger = logger;
        _moduleTask = new Lazy<Task<IJSObjectReference>>(() =>
            jsRuntime.InvokeAsync<IJSObjectReference>("import", ModulePath).AsTask());
    }

    public event Func<PiperDownload, Task>? DownloadChanged
    {
        add
        {
            _downloadChanged += value;
            // One JS subscription, kept until dispose: it is silent unless a voice downloads.
            if (!_disposed && _downloadChanged != null)
                _subscription ??= SubscribeAsync();
        }
        remove => _downloadChanged -= value;
    }

    /// <summary>JS callback: a voice download made progress or ended.</summary>
    [JSInvokable]
    public async Task OnPiperDownload(string key, string state, long received, long? total, string? error)
    {
        var handlers = _downloadChanged;
        if (_disposed || handlers == null || !Enum.TryParse<PiperDownloadState>(state, true, out var parsed))
            return;

        var download = new PiperDownload(IdPrefix + key, parsed, received, total, error);
        // Started together: a slow handler must not let another one see events out of order.
        await Task.WhenAll(handlers.GetInvocationList().Cast<Func<PiperDownload, Task>>().Select(Notify));

        async Task Notify(Func<PiperDownload, Task> handler)
        {
            try
            {
                await handler(download);
            }
            catch (Exception e)
            {
                _logger?.LogError(e, "A handler of DownloadChanged failed.");
            }
        }
    }

    private async Task<IJSObjectReference?> SubscribeAsync()
    {
        try
        {
            _self = DotNetObjectReference.Create(this);
            var module = await _moduleTask.Value;
            return await module.InvokeAsync<IJSObjectReference>("subscribePiperDownloads", _self, nameof(OnPiperDownload));
        }
        catch (Exception e) when (e is JSDisconnectedException or JSException
                                       or InvalidOperationException or OperationCanceledException)
        {
            // InvalidOperationException: prerendering, where no JS runs; the interactive instance subscribes.
            if (!_disposed && e is JSException)
                _logger?.LogWarning(e, "Piper download progress is not available.");
            return null;
        }
    }

    public async ValueTask PreloadAsync(string voiceKey, CancellationToken ct = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentNullException.ThrowIfNull(voiceKey);

        var key = voiceKey.StartsWith(IdPrefix, StringComparison.Ordinal)
            ? voiceKey[IdPrefix.Length..]
            : voiceKey;
        if (string.IsNullOrWhiteSpace(key))
            throw new ArgumentException("A Piper voice key or \"piper:\" voice id is required.", nameof(voiceKey));

        var module = await _moduleTask.Value;
        await module.InvokeVoidAsync("preloadPiperVoice", ct, key);
    }

    public async ValueTask ClearCacheAsync(CancellationToken ct = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        var module = await _moduleTask.Value;
        await module.InvokeAsync<bool>("clearPiperCache", ct);
    }

    public async ValueTask SetMaxCachedVoicesAsync(int maxCachedVoices, CancellationToken ct = default)
    {
        ObjectDisposedException.ThrowIf(_disposed, this);
        ArgumentOutOfRangeException.ThrowIfNegative(maxCachedVoices);
        var module = await _moduleTask.Value;
        await module.InvokeVoidAsync("configurePiper", ct, new { maxCachedVoices });
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
            return;
        _disposed = true;
        _downloadChanged = null;

        if (!_moduleTask.IsValueCreated)
            return;

        try
        {
            if (_subscription != null && await _subscription is { } subscription)
            {
                await subscription.InvokeVoidAsync("unsubscribe");
                await subscription.DisposeAsync();
            }
            var module = await _moduleTask.Value;
            await module.DisposeAsync();
        }
        catch (Exception e) when (e is JSDisconnectedException or JSException
                                       or InvalidOperationException or OperationCanceledException)
        {
            // Circuit already gone, or the module never loaded (its import failed or was
            // cancelled): nothing to release, and Dispose must not throw.
        }
        finally
        {
            _self?.Dispose();
        }
    }
}

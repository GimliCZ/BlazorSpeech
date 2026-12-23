using BlazorSpeech.Interfaces;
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
    private bool _disposed;

    public PiperVoices(IJSRuntime jsRuntime)
    {
        _moduleTask = new Lazy<Task<IJSObjectReference>>(() =>
            jsRuntime.InvokeAsync<IJSObjectReference>("import", ModulePath).AsTask());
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

        if (!_moduleTask.IsValueCreated)
            return;

        try
        {
            var module = await _moduleTask.Value;
            await module.DisposeAsync();
        }
        catch (Exception e) when (e is JSDisconnectedException or JSException
                                       or InvalidOperationException or OperationCanceledException)
        {
            // Circuit already gone, or the module never loaded (its import failed or was
            // cancelled): nothing to release, and Dispose must not throw.
        }
    }
}

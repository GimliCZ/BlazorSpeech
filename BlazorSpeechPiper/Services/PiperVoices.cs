using Microsoft.JSInterop;

namespace BlazorSpeech.Piper.Services;

/// <summary>
///     JS interop wrapper around piper-provider.js.
/// </summary>
public sealed class PiperVoices : IPiperVoices
{
    private const string ModulePath = "./_content/BlazorSpeech.Piper/piper-provider.js";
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
        catch (JSDisconnectedException)
        {
            // Circuit already gone – nothing to release.
        }
    }
}

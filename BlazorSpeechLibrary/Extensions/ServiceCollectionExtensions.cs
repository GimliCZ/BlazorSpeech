using BlazorSpeech.Interfaces;
using BlazorSpeech.Options;
using BlazorSpeech.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace BlazorSpeech.Extensions;

public static class ServiceCollectionExtensions
{
    /// <summary>
    ///     Registers BlazorSpeech: <see cref="ISpeechSynthesizer" /> (browser voices plus
    ///     bundled engines such as Piper) and <see cref="IPiperVoices" /> (Piper control,
    ///     e.g. preloading a voice).
    /// </summary>
    public static IServiceCollection AddBlazorSpeech(
        this IServiceCollection services,
        Action<BlazorSpeechOptions>? configureOptions = null)
    {
        services.AddTransient<ISpeechSynthesizer, BrowserSpeechSynthesizer>();
        // One per circuit (Server) or app (WebAssembly): it only holds the JS module handle.
        services.TryAddScoped<IPiperVoices, PiperVoices>();

        if (configureOptions != null) services.Configure(configureOptions);

        return services;
    }
}
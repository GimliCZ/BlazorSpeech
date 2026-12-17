using BlazorSpeech.Piper;
using BlazorSpeech.Piper.Services;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace BlazorSpeech.Extensions;

public static class PiperServiceCollectionExtensions
{
    /// <summary>
    ///     Registers <see cref="IPiperVoices" /> for controlling the offline Piper engine
    ///     (e.g. preloading a voice). Voices from BlazorSpeech.Voice.* packages are
    ///     available without this; it is only needed for the .NET API.
    /// </summary>
    public static IServiceCollection AddBlazorSpeechPiper(this IServiceCollection services)
    {
        services.TryAddTransient<IPiperVoices, PiperVoices>();
        return services;
    }
}

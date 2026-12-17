using BlazorSpeech.Extensions;
using BlazorSpeech.ObsTest.Components;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents()
    .AddCircuitOptions(o => o.DetailedErrors = true)
    // Firefox needs larger SignalR messages for long voice lists (see README).
    .AddHubOptions(o => o.MaximumReceiveMessageSize = 2 * 1024 * 1024);

builder.Services.AddBlazorSpeech();
builder.Services.AddBlazorSpeechPiper();

var app = builder.Build();

app.UseAntiforgery();
app.MapStaticAssets();
app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode();

app.Run();

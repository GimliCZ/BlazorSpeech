using BlazorSpeech.Extensions;
using CleanSpeech.Components;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container.
builder.Services.AddRazorComponents()
    .AddInteractiveServerComponents()
    .AddCircuitOptions(options => { options.DetailedErrors = true; })
    .AddHubOptions(o =>
    {
        // The voice list goes from the browser to the server in one message: Edge
        // lists 250+ voices, far over SignalR's 32 KB default. 2 MB is plenty.
        o.MaximumReceiveMessageSize = 2 * 1024 * 1024;
    });

builder.Services.AddSignalR(options => { options.EnableDetailedErrors = true; });


// Browser voices plus the built-in offline Piper engine; the voices come from
// the BlazorSpeech.Voice.* projects referenced in the .csproj.
builder.Services.AddBlazorSpeech();

var app = builder.Build();

// Configure the HTTP request pipeline.
if (!app.Environment.IsDevelopment())
{
    app.UseExceptionHandler("/Error", true);
    // The default HSTS value is 30 days. You may want to change this for production scenarios, see https://aka.ms/aspnetcore-hsts.
    app.UseHsts();
}

app.UseStatusCodePagesWithReExecute("/not-found", createScopeForStatusCodePages: true);
app.UseHttpsRedirection();

app.UseAntiforgery();

app.MapStaticAssets();
app.MapRazorComponents<App>()
    .AddInteractiveServerRenderMode();

app.UseStaticFiles();

app.Run();
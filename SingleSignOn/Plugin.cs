using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace SingleSignOn;

public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Where people open Jellyfin, such as https://jellyfin.example.com. Never guessed from a request: behind a proxy that goes wrong.</summary>
    public string ServerAddress { get; set; } = string.Empty;

    public string IssuerUrl { get; set; } = string.Empty;

    public string ClientId { get; set; } = string.Empty;

    public string ClientSecret { get; set; } = string.Empty;

    public string ButtonText { get; set; } = "Sign In with Single Sign-On";

    public string ButtonColor { get; set; } = "#5865f2";

    /// <summary>The name of a Material icon, or a link to a picture.</summary>
    public string ButtonIcon { get; set; } = "key";

    public bool CreateAccounts { get; set; }

    /// <summary>Whose permissions new accounts start with. Empty: Jellyfin's own defaults.</summary>
    public string TemplateUserId { get; set; } = string.Empty;

    public bool IsReady() => ServerAddress.Length > 0 && IssuerUrl.Length > 0 && ClientId.Length > 0 && ClientSecret.Length > 0;
}

public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths paths, IXmlSerializer serializer) : base(paths, serializer) => Instance = this;

    public static Plugin Instance { get; private set; } = null!;

    public override string Name => "Single Sign-On";

    public override string Description => "Adds a sign-in button for any OpenID Connect provider.";

    public override Guid Id => new("6f0f2c0e-7d0b-4b52-9a55-2d3f6c1c8a7e");

    /// <summary>Next to the settings, so that updates keep it.</summary>
    public string AccountsPath => Path.ChangeExtension(ConfigurationFilePath, ".accounts.json");

    public IEnumerable<PluginPageInfo> GetPages() =>
    [
        new() { Name = "SingleSignOn", DisplayName = Name, EmbeddedResourcePath = "settings.html", EnableInMainMenu = true, MenuIcon = "key" },
        new() { Name = "SingleSignOn.js", EmbeddedResourcePath = "settings.js" },
    ];
}

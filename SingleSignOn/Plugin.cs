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

    /// <summary>Only for a new one on its way in. It is kept in a file of its own, and never sent out again.</summary>
    public string ClientSecret { get; set; } = string.Empty;

    public bool HasClientSecret => Plugin.Instance.Secret.Length > 0;

    public string ButtonText { get; set; } = "Sign In with Single Sign-On";

    public string ButtonColor { get; set; } = "#5865f2";

    /// <summary>The name of a Material icon, or a link to a picture.</summary>
    public string ButtonIcon { get; set; } = "key";

    /// <summary>Solid or Outline.</summary>
    public string ButtonFill { get; set; } = "Solid";

    /// <summary>Square, Rounded or Pill.</summary>
    public string ButtonCorners { get; set; } = "Rounded";

    /// <summary>Above or Below the password form.</summary>
    public string ButtonPosition { get; set; } = "Below";

    public bool HidePassword { get; set; }

    public bool CreateAccounts { get; set; }

    // What new accounts can do. Off until libraries are picked, so that nobody sees more than was meant.
    public bool EnableAllFolders { get; set; }

    public Guid[] EnabledFolders { get; set; } = [];

    // The rest starts as Jellyfin's own defaults, and is named the same.
    public bool EnableRemoteAccess { get; set; } = true;

    public bool EnableContentDownloading { get; set; } = true;

    public bool EnableVideoPlaybackTranscoding { get; set; } = true;

    public bool EnableSyncPlay { get; set; } = true;

    public bool EnableSharedDeviceControl { get; set; } = true;

    public bool EnableLiveTvAccess { get; set; } = true;

    public bool EnableLiveTvManagement { get; set; }

    public bool EnableCollectionManagement { get; set; }

    public bool EnableSubtitleManagement { get; set; }

    public bool EnableContentDeletion { get; set; }

    public bool IsReady() => ServerAddress.Length > 0 && IssuerUrl.Length > 0 && ClientId.Length > 0 && HasClientSecret;
}

public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths paths, IXmlSerializer serializer) : base(paths, serializer)
    {
        Instance = this;
        Secret = File.Exists(SecretPath) ? File.ReadAllText(SecretPath) : string.Empty;
        // Up to version 1.9, it was among the settings.
        if (Configuration.ClientSecret.Length > 0)
        {
            Keep(Configuration.ClientSecret);
            Configuration.ClientSecret = string.Empty;
            SaveConfiguration();
        }
    }

    public string Secret { get; private set; } = string.Empty;

    private string SecretPath => Path.ChangeExtension(ConfigurationFilePath, ".secret");

    public override void UpdateConfiguration(BasePluginConfiguration configuration)
    {
        var next = (PluginConfiguration)configuration;
        if (!string.IsNullOrWhiteSpace(next.ClientSecret)) Keep(next.ClientSecret.Trim());
        // Or else whoever changes the settings could have it sent to a provider of their own.
        else if (next.IssuerUrl != Configuration.IssuerUrl) Keep(string.Empty);
        next.ClientSecret = string.Empty;
        base.UpdateConfiguration(next);
    }

    private void Keep(string secret)
    {
        Secret = secret;
        Directory.CreateDirectory(Path.GetDirectoryName(SecretPath)!);
        var options = new FileStreamOptions { Mode = FileMode.Create, Access = FileAccess.Write };
        if (!OperatingSystem.IsWindows()) options.UnixCreateMode = UnixFileMode.UserRead | UnixFileMode.UserWrite;
        using var file = new StreamWriter(SecretPath, options);
        file.Write(secret);
    }

    public static Plugin Instance { get; private set; } = null!;

    public override string Name => "Jellyfin SSO";

    public override string Description => "Adds a sign-in button for any OpenID Connect provider.";

    public override Guid Id => new("6f0f2c0e-7d0b-4b52-9a55-2d3f6c1c8a7e");

    /// <summary>Next to the settings, so that updates keep it.</summary>
    public string AccountsPath => Path.ChangeExtension(ConfigurationFilePath, ".accounts.json");

    public IEnumerable<PluginPageInfo> GetPages() =>
    [
        new() { Name = "SingleSignOn", DisplayName = Name, EmbeddedResourcePath = "settings.html", EnableInMainMenu = true, MenuIcon = "key" },
        new() { Name = "SingleSignOn.js", EmbeddedResourcePath = "settings.js" },
        new() { Name = "SingleSignOnColor.js", EmbeddedResourcePath = "color.js" },
    ];
}

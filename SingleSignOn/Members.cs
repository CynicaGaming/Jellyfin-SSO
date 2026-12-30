using System.Security.Cryptography;
using System.Text.RegularExpressions;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using MediaBrowser.Common.Net;
using MediaBrowser.Controller.Authentication;
using MediaBrowser.Controller.Library;
using Microsoft.Extensions.Logging;

namespace SingleSignOn;

/// <summary>The Jellyfin side: whose account it is, and whether it may be used.</summary>
public partial class Members(IUserManager users, INetworkManager network, Accounts accounts, ILogger<Members> logger)
{
    public User? Of(Person person) => accounts.Find(person.Issuer, person.Subject) is { } account ? users.GetUserById(account.UserId) : null;

    /// <summary>Jellyfin makes these checks along with the password, so without one they have to be made here.</summary>
    public void RequireMayUse(User user, string address)
    {
        if (user.HasPermission(PermissionKind.IsDisabled)) throw new SignOnException("Your account is disabled. Contact an administrator.");
        if (!user.HasPermission(PermissionKind.EnableRemoteAccess) && !network.IsInLocalNetwork(address)) throw new SignOnException("Your account can only be used at home.");
        if (!user.IsParentalScheduleAllowed()) throw new SignOnException("Your account can't be used at this time.");
    }

    /// <summary>Connects an account to whoever knows its password. Null if it is wrong.</summary>
    public async Task<User?> Connect(Person person, string name, string password, string address)
    {
        // Counts wrong passwords, and locks the account after too many, as the sign-in page does.
        User? user;
        try
        {
            user = await users.AuthenticateUser(name, password, address, true).ConfigureAwait(false);
        }
        catch (AuthenticationException)
        {
            return null;
        }

        if (user is null) return null;
        if (accounts.All().Any(a => a.Issuer == person.Issuer && a.UserId == user.Id && a.Subject != person.Subject)) throw new SignOnException("This account is already connected to someone else. Contact an administrator.");
        accounts.Connect(new(person.Issuer, person.Subject, user.Id, person.Name));
        logger.LogInformation("{Name} connected to the account {User}", person.Name, user.Username);
        return user;
    }

    public async Task<User> Create(Person person, PluginConfiguration settings)
    {
        var user = await users.CreateUserAsync(FreeName(person.Name)).ConfigureAwait(false);
        try
        {
            // Without a password, anyone could sign in by name alone.
            await users.ChangePassword(user.Id, Convert.ToHexString(RandomNumberGenerator.GetBytes(32))).ConfigureAwait(false);
            var policy = users.GetUserDto(user).Policy;
            policy.EnableAllFolders = settings.EnableAllFolders;
            policy.EnabledFolders = settings.EnableAllFolders ? [] : settings.EnabledFolders;
            policy.EnableRemoteAccess = settings.EnableRemoteAccess;
            policy.EnableContentDownloading = settings.EnableContentDownloading;
            policy.EnableVideoPlaybackTranscoding = settings.EnableVideoPlaybackTranscoding;
            policy.SyncPlayAccess = settings.EnableSyncPlay ? SyncPlayUserAccessType.CreateAndJoinGroups : SyncPlayUserAccessType.None;
            policy.EnableSharedDeviceControl = settings.EnableSharedDeviceControl;
            policy.EnableLiveTvAccess = settings.EnableLiveTvAccess;
            policy.EnableLiveTvManagement = settings.EnableLiveTvManagement;
            policy.EnableCollectionManagement = settings.EnableCollectionManagement;
            policy.EnableSubtitleManagement = settings.EnableSubtitleManagement;
            policy.EnableContentDeletion = settings.EnableContentDeletion;
            await users.UpdatePolicyAsync(user.Id, policy).ConfigureAwait(false);

            accounts.Connect(new(person.Issuer, person.Subject, user.Id, person.Name));
        }
        catch
        {
            await users.DeleteUserAsync(user.Id).ConfigureAwait(false);
            throw;
        }

        logger.LogInformation("Created the account {User} for {Name}", user.Username, person.Name);
        return users.GetUserById(user.Id)!;
    }

    /// <summary>What their account would be called: an existing one is never taken over by name.</summary>
    public string FreeName(string wanted)
    {
        var name = Clean(wanted);
        var free = name;
        for (var i = 2; users.GetUserByName(free) is not null; i++) free = $"{name}-{i}";
        return free;
    }

    /// <summary>Whether someone here already has their name. It may be them, so they are asked.</summary>
    public bool IsTaken(string wanted) => users.GetUserByName(Clean(wanted)) is not null;

    private static string Clean(string wanted)
    {
        var name = NotAllowed().Replace(wanted, string.Empty).Trim().Trim('.').Trim();
        if (name.Length > 60) name = name[..60].Trim();
        return name.Length == 0 ? "member" : name;
    }

    [GeneratedRegex(@"[^\w \-'._@+]")]
    private static partial Regex NotAllowed();
}

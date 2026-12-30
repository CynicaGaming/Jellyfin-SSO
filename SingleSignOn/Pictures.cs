using System.Net;
using System.Net.Sockets;
using Jellyfin.Database.Implementations.Entities;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Providers;
using Microsoft.Extensions.Logging;

namespace SingleSignOn;

/// <summary>Uses the picture from the provider as the one in Jellyfin.</summary>
public class Pictures(IUserManager users, IProviderManager images, IServerApplicationPaths paths, Accounts accounts, ILogger<Pictures> logger)
{
    /// <summary>What the file is called, which tells it from one that someone picked in Jellyfin.</summary>
    private const string FileName = "sign-on-picture";
    private const int Most = 8 * 1024 * 1024;

    /// <summary>Never keeps anyone from signing in: without a picture, they still get in.</summary>
    public async Task Update(User user, Person person)
    {
        if (accounts.Find(person.Issuer, person.Subject) is not { } account || person.Picture is null || person.Picture == account.Picture) return;
        // One they picked here is left alone.
        var old = user.ProfileImage?.Path;
        if (old is not null && !Path.GetFileName(old).StartsWith(FileName, StringComparison.Ordinal)) return;
        try
        {
            using var stop = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            var bytes = await Download(new Uri(person.Picture), new Uri(person.Issuer), stop.Token).ConfigureAwait(false);
            var (type, extension) = KindOf(bytes) ?? throw new InvalidDataException("It isn't a PNG, JPEG, GIF or WebP picture");
            await users.ClearProfileImageAsync(user).ConfigureAwait(false);
            // By ID, since a username can change. The time makes browsers load the new one.
            var path = Path.Combine(paths.UserConfigurationDirectoryPath, user.Id.ToString("N"), $"{FileName}-{DateTime.UtcNow.Ticks}{extension}");
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            user.ProfileImage = new ImageInfo(path);
            using var stream = new MemoryStream(bytes);
            await images.SaveImage(stream, type, path).ConfigureAwait(false);
            await users.UpdateUserAsync(user).ConfigureAwait(false);
            accounts.Connect(account with { Picture = person.Picture });
            if (old is not null) File.Delete(old);
        }
        catch (Exception error)
        {
            logger.LogWarning(error, "The picture of {User} couldn't be used", user.Username);
        }
    }

    private static async Task<byte[]> Download(Uri url, Uri issuer, CancellationToken stop)
    {
        // The provider itself may be at home. Anywhere else, a picture must not be a way to reach what only this server can.
        var isProvider = url.Scheme == issuer.Scheme && url.Authority == issuer.Authority;
        if (!isProvider && url.Scheme != Uri.UriSchemeHttps) throw new InvalidDataException("Its address isn't secure");
        using var handler = new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            UseProxy = false,
            ConnectCallback = async (context, cancel) =>
            {
                var found = await Dns.GetHostAddressesAsync(context.DnsEndPoint.Host, cancel).ConfigureAwait(false);
                var allowed = isProvider ? found : [.. found.Where(IsPublic)];
                if (allowed.Length == 0) throw new InvalidDataException("Its address isn't public");
                var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                try
                {
                    await socket.ConnectAsync(allowed, context.DnsEndPoint.Port, cancel).ConfigureAwait(false);
                    return new NetworkStream(socket, true);
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            },
        };
        using var client = new HttpClient(handler) { MaxResponseContentBufferSize = Most };
        return await client.GetByteArrayAsync(url, stop).ConfigureAwait(false);
    }

    public static bool IsPublic(IPAddress address)
    {
        if (address.IsIPv4MappedToIPv6) address = address.MapToIPv4();
        var b = address.GetAddressBytes();
        // Only 2000::/3 is the internet, and parts of it lead to IPv4 addresses.
        if (b.Length == 16) return (b[0] & 0xe0) == 0x20 && !(b[0] == 0x20 && b[1] == 0x02) && !(b[0] == 0x20 && b[1] == 0x01 && b[2] == 0 && b[3] == 0);
        return !(b[0] is 0 or 10 or 127 or >= 224 || (b[0] == 100 && b[1] is >= 64 and < 128) || (b[0] == 169 && b[1] == 254) || (b[0] == 172 && b[1] is >= 16 and < 32) || (b[0] == 192 && b[1] is (0 or 168)) || (b[0] == 198 && b[1] is (18 or 19)));
    }

    /// <summary>From what is in it. Whatever the address or the answer says could be wrong.</summary>
    private static (string Type, string Extension)? KindOf(ReadOnlySpan<byte> b)
    {
        if (b.Length > 8 && b[0] == 0x89 && b[1..4].SequenceEqual("PNG"u8)) return ("image/png", ".png");
        if (b.Length > 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff) return ("image/jpeg", ".jpg");
        if (b.StartsWith("GIF8"u8)) return ("image/gif", ".gif");
        return b.Length > 12 && b.StartsWith("RIFF"u8) && b[8..12].SequenceEqual("WEBP"u8) ? ("image/webp", ".webp") : null;
    }
}

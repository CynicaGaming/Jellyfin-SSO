using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.IdentityModel.Tokens;

namespace SingleSignOn;

/// <summary>Someone on their way through the provider. A restart means starting over.</summary>
public class Sessions
{
    private const int IvSize = 12;
    private const int TagSize = 16;

    private readonly byte[] _key = RandomNumberGenerator.GetBytes(32);
    private readonly ConcurrentDictionary<string, Session> _all = new();

    /// <summary>What has to come back from the provider with them.</summary>
    public sealed record Start(string State, string Nonce, string Verifier, DateTime Until);

    /// <summary>The provider has said who it is.</summary>
    public sealed class Session(Person person)
    {
        public DateTime Until { get; } = DateTime.UtcNow.AddMinutes(10);

        public Person Person { get; } = person;

        public int Tries { get; set; }
    }

    /// <summary>Kept by their browser, which can't read or change it. Anyone can start any number of these, so none may take up room here.</summary>
    public (Start Start, string Cookie) Begin()
    {
        var start = new Start(Random(), Random(), Random(), DateTime.UtcNow.AddMinutes(10));
        var text = JsonSerializer.SerializeToUtf8Bytes(start);
        var sealed_ = new byte[IvSize + TagSize + text.Length];
        var iv = sealed_.AsSpan(0, IvSize);
        RandomNumberGenerator.Fill(iv);
        using var aes = new AesGcm(_key, TagSize);
        aes.Encrypt(iv, text, sealed_.AsSpan(IvSize + TagSize), sealed_.AsSpan(IvSize, TagSize));
        return (start, Base64UrlEncoder.Encode(sealed_));
    }

    public Start? Open(string? cookie)
    {
        try
        {
            var all = Base64UrlEncoder.DecodeBytes(cookie ?? string.Empty);
            var text = new byte[all.Length - IvSize - TagSize];
            using var aes = new AesGcm(_key, TagSize);
            aes.Decrypt(all.AsSpan(0, IvSize), all.AsSpan(IvSize + TagSize), all.AsSpan(IvSize, TagSize), text);
            return JsonSerializer.Deserialize<Start>(text) is { } start && start.Until > DateTime.UtcNow ? start : null;
        }
        catch (Exception error) when (error is CryptographicException or FormatException or ArgumentException or OverflowException)
        {
            return null;
        }
    }

    public string Add(Session session)
    {
        foreach (var (key, old) in _all) if (old.Until < DateTime.UtcNow) _all.TryRemove(key, out _);
        var id = Random();
        _all[id] = session;
        return id;
    }

    /// <summary>Each step can be taken once, however often it is asked for at the same time.</summary>
    public Session? Take(string? id) => id is not null && _all.TryRemove(id, out var session) && session.Until > DateTime.UtcNow ? session : null;

    /// <summary>For another try, such as after a wrong password.</summary>
    public void PutBack(string id, Session session) => _all[id] = session;

    private static string Random() => Base64UrlEncoder.Encode(RandomNumberGenerator.GetBytes(32));
}

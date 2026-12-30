using System.Collections.Concurrent;
using System.Security.Cryptography;
using Microsoft.IdentityModel.Tokens;

namespace SingleSignOn;

/// <summary>Someone on their way through the provider, known by a cookie. Only in memory: a restart means signing in again.</summary>
public class Sessions
{
    /// <summary>Anyone can start one, so there is a limit. The oldest goes first.</summary>
    private const int Most = 5000;

    private readonly ConcurrentDictionary<string, Session> _all = new();

    public sealed class Session
    {
        public string State { get; } = Random();

        public string Nonce { get; } = Random();

        public string Verifier { get; } = Random();

        public DateTime Until { get; init; } = DateTime.UtcNow.AddMinutes(10);

        /// <summary>Set once the provider has said who it is.</summary>
        public Person? Person { get; init; }

        public int Tries { get; set; }
    }

    public string Add(Session session)
    {
        foreach (var (key, old) in _all) if (old.Until < DateTime.UtcNow) _all.TryRemove(key, out _);
        while (_all.Count >= Most && _all.MinBy(s => s.Value.Until) is { Key: not null } oldest) _all.TryRemove(oldest.Key, out _);
        var id = Random();
        _all[id] = session;
        return id;
    }

    public Session? Get(string? id) => id is not null && _all.TryGetValue(id, out var session) && session.Until > DateTime.UtcNow ? session : null;

    /// <summary>Each step can be taken once, however often it is asked for at the same time.</summary>
    public Session? Take(string? id) => Get(id) is { } session && _all.TryRemove(new(id!, session)) ? session : null;

    /// <summary>For another try, such as after a wrong password.</summary>
    public void PutBack(string id, Session session) => _all[id] = session;

    private static string Random() => Base64UrlEncoder.Encode(RandomNumberGenerator.GetBytes(32));
}

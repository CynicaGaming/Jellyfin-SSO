using System.Text.Json;

namespace SingleSignOn;

/// <summary>Which person at the provider has which Jellyfin account. Only ever by the provider's permanent ID: names can be changed or taken over.</summary>
public class Accounts
{
    private readonly Lock _lock = new();
    private readonly string _path;
    private readonly List<Account> _all;

    public Accounts() : this(Plugin.Instance.AccountsPath)
    {
    }

    public Accounts(string path)
    {
        _path = path;
        // A damaged file must not turn everyone into a new member, so this may fail.
        _all = File.Exists(path) ? JsonSerializer.Deserialize<List<Account>>(File.ReadAllText(path))! : [];
    }

    /// <summary>Picture: the address of the one that was used last.</summary>
    public record Account(string Issuer, string Subject, Guid UserId, string Name, string? Picture = null);

    public IReadOnlyList<Account> All()
    {
        lock (_lock)
        {
            return [.. _all];
        }
    }

    public Account? Find(string issuer, string subject)
    {
        lock (_lock)
        {
            return _all.Find(a => a.Issuer == issuer && a.Subject == subject);
        }
    }

    /// <summary>One person has one account, and an account one person.</summary>
    public void Connect(Account account)
    {
        lock (_lock)
        {
            _all.RemoveAll(a => a.Issuer == account.Issuer && (a.Subject == account.Subject || a.UserId == account.UserId));
            _all.Add(account);
            Save();
        }
    }

    public void Disconnect(Guid userId)
    {
        lock (_lock)
        {
            _all.RemoveAll(a => a.UserId == userId);
            Save();
        }
    }

    private void Save()
    {
        // Written next to it first: a crash halfway leaves the old one.
        File.WriteAllText(_path + ".new", JsonSerializer.Serialize(_all));
        File.Move(_path + ".new", _path, true);
    }
}

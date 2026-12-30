using Jellyfin.Data.Enums;
using Jellyfin.Database.Implementations;
using Jellyfin.Database.Implementations.Entities;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Playlists;
using MediaBrowser.Controller.Session;
using MediaBrowser.Model.Entities;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;

namespace SingleSignOn;

/// <summary>Moves what someone watched, rated and collected from one account to another.</summary>
public class Merger(IDbContextFactory<JellyfinDbContext> database, ILibraryManager library, IUserDataManager history, ISessionManager sessions, ILogger<Merger> logger)
{
    /// <summary>Moved title by title: after a crash halfway, doing it again moves the rest.</summary>
    public async Task Move(User from, User to)
    {
        // So that nothing is still being watched there.
        await sessions.RevokeUserTokens(from.Id, null).ConfigureAwait(false);

        var db = await database.CreateDbContextAsync().ConfigureAwait(false);
        await using var _ = db.ConfigureAwait(false);
        var titles = (await db.UserData.AsNoTracking().Where(d => d.UserId == from.Id).ToListAsync().ConfigureAwait(false)).GroupBy(d => d.ItemId).ToList();
        foreach (var title in titles)
        {
            if (library.GetItemById(title.Key) is not { } item) continue;
            var keys = item.GetUserDataKeys();
            var there = await db.UserData.AsNoTracking().Where(d => d.UserId == to.Id && d.ItemId == title.Key).ToListAsync().ConfigureAwait(false);
            // Through Jellyfin, which remembers what it read before.
            history.SaveUserData(to, item, Combine(Current(title, keys)!, Current(there, keys)), UserDataSaveReason.Import, CancellationToken.None);
            await db.UserData.Where(d => d.UserId == from.Id && d.ItemId == title.Key).ExecuteDeleteAsync().ConfigureAwait(false);
        }

        // Titles that are gone from the library are remembered in case they return. If both accounts have one, the other account's stays.
        await db.UserData.Where(d => d.UserId == from.Id && !db.UserData.Any(o => o.UserId == to.Id && o.ItemId == d.ItemId && o.CustomDataKey == d.CustomDataKey))
            .ExecuteUpdateAsync(d => d.SetProperty(x => x.UserId, to.Id)).ConfigureAwait(false);

        foreach (var playlist in library.GetItemList(new InternalItemsQuery { IncludeItemTypes = [BaseItemKind.Playlist], Recursive = true }).OfType<Playlist>())
        {
            if (playlist.OwnerUserId != from.Id && playlist.Shares.All(s => s.UserId != from.Id)) continue;
            if (playlist.OwnerUserId == from.Id) playlist.OwnerUserId = to.Id;
            playlist.Shares = [.. playlist.Shares.GroupBy(s => s.UserId == from.Id ? to.Id : s.UserId).Where(g => g.Key != playlist.OwnerUserId).Select(g => new PlaylistUserPermissions(g.Key, g.Any(s => s.CanEdit)))];
            await playlist.UpdateToRepositoryAsync(ItemUpdateType.MetadataEdit, CancellationToken.None).ConfigureAwait(false);
        }

        logger.LogInformation("Merged {From} into {To}: {Count} titles", from.Username, to.Username, titles.Count);
    }

    /// <summary>A title can have several entries, from before its details changed. Jellyfin goes by the first key it has now.</summary>
    private static UserData? Current(IEnumerable<UserData> entries, List<string> keys) => entries.MinBy(d => keys.IndexOf(d.CustomDataKey) is >= 0 and var at ? at : int.MaxValue);

    private static UserItemData Combine(UserData one, UserData? other)
    {
        // Where they stopped, and in which language, is as they last watched it.
        var last = other is null || (one.LastPlayedDate ?? DateTime.MinValue) > (other.LastPlayedDate ?? DateTime.MinValue) ? one : other;
        return new()
        {
            Key = one.CustomDataKey,
            Played = one.Played || other?.Played == true,
            PlayCount = one.PlayCount + (other?.PlayCount ?? 0),
            IsFavorite = one.IsFavorite || other?.IsFavorite == true,
            Rating = other?.Rating ?? one.Rating,
            LastPlayedDate = last.LastPlayedDate,
            PlaybackPositionTicks = last.PlaybackPositionTicks,
            AudioStreamIndex = last.AudioStreamIndex,
            SubtitleStreamIndex = last.SubtitleStreamIndex,
        };
    }
}

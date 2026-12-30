using System.Security.Cryptography;
using System.Text;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Enums;
using MediaBrowser.Common.Extensions;
using MediaBrowser.Controller.Authentication;
using MediaBrowser.Controller.Library;
using MediaBrowser.Controller.Net;
using MediaBrowser.Controller.Session;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.IdentityModel.Tokens;

namespace SingleSignOn;

[ApiController]
[Route("SignOn")]
public class SignOnController(Provider provider, Sessions sessions, Members members, Pictures pictures, Merger merger, Accounts accounts, IUserManager users, ISessionManager jellyfin, IAuthorizationContext auth, ILogger<SignOnController> logger) : ControllerBase
{
    private const int MaxTries = 5;

    private static PluginConfiguration Settings => Plugin.Instance.Configuration;

    private static string Address => Settings.ServerAddress.TrimEnd('/');

    private static string RedirectUri => Address + "/SignOn/Callback";

    // __Host-: no other website on the same domain can set it, and sign someone in as somebody else.
    private static bool IsSecure => Address.StartsWith("https:", StringComparison.OrdinalIgnoreCase);

    private static string Cookie => IsSecure ? "__Host-signon" : "signon";

    /// <summary>The script on the sign-in page.</summary>
    [HttpGet("login.js")]
    public IActionResult Script() => Script("login.js");

    /// <summary>The script before all others when the sign-in page is shown in the settings.</summary>
    [HttpGet("preview.js")]
    public IActionResult Preview() => Script("preview.js");

    private FileStreamResult Script(string name)
    {
        Response.Headers.CacheControl = "no-cache";
        return File(typeof(Plugin).Assembly.GetManifestResourceStream(name)!, "text/javascript");
    }

    /// <summary>What the button looks like, or nothing until the plugin is set up.</summary>
    [HttpGet("Button")]
    public IActionResult Button() => Settings.IsReady()
        ? Ok(new { text = Settings.ButtonText, color = Settings.ButtonColor, icon = Settings.ButtonIcon, fill = Settings.ButtonFill, corners = Settings.ButtonCorners, position = Settings.ButtonPosition, hidePassword = Settings.HidePassword, url = Address + "/SignOn/Start" })
        : NoContent();

    [HttpGet("Start")]
    public async Task<IActionResult> Start(CancellationToken stop)
    {
        if (!Settings.IsReady()) return NotFound();
        string authorize;
        try
        {
            authorize = (await provider.Discover(Settings.IssuerUrl, stop).ConfigureAwait(false)).AuthorizationEndpoint;
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            logger.LogError(error, "The sign-in provider can't be reached");
            return Back("unreachable");
        }

        var session = new Sessions.Session();
        Remember(sessions.Add(session));
        return Redirect(QueryHelpers.AddQueryString(authorize, new Dictionary<string, string?>
        {
            ["client_id"] = Settings.ClientId,
            ["redirect_uri"] = RedirectUri,
            ["response_type"] = "code",
            ["scope"] = "openid profile",
            ["state"] = session.State,
            ["nonce"] = session.Nonce,
            ["code_challenge"] = Base64UrlEncoder.Encode(SHA256.HashData(Encoding.ASCII.GetBytes(session.Verifier))),
            ["code_challenge_method"] = "S256",
        }));
    }

    /// <summary>Where the provider sends them back to.</summary>
    [HttpGet("Callback")]
    public async Task<IActionResult> Callback([FromQuery] string? code, [FromQuery] string? state, [FromQuery] string? error, CancellationToken stop)
    {
        var session = sessions.Take(Request.Cookies[Cookie]);
        if (session is null || session.Person is not null || state != session.State) return Back("expired");
        if (error is not null || code is null)
        {
            logger.LogInformation("The provider didn't sign someone in: {Error}", error);
            return Back(error == "access_denied" ? "denied" : "failed");
        }

        try
        {
            var person = await provider.Exchange(Settings, code, RedirectUri, session.Verifier, session.Nonce, stop).ConfigureAwait(false);
            // A new cookie: whoever knew the old one gets nothing.
            Remember(sessions.Add(new() { Person = person }));
            return Back("done");
        }
        catch (Exception problem) when (problem is not OperationCanceledException)
        {
            logger.LogError(problem, "Someone couldn't be signed in");
            return Back("failed");
        }
    }

    public record Choice(string? Action, string? Username, string? Password);

    /// <summary>Ends in a Jellyfin session, or in the question which account it should be.</summary>
    [HttpPost("Session")]
    public async Task<ActionResult<AuthenticationResult>> Enter([FromBody] Choice choice)
    {
        // Cookies come along from other websites on the same domain.
        if (Request.Headers.Origin is [{ Length: > 0 } origin] && !Address.StartsWith(origin + "/", StringComparison.OrdinalIgnoreCase) && !Address.Equals(origin, StringComparison.OrdinalIgnoreCase)) return StatusCode(403);
        var id = Request.Cookies[Cookie];
        var session = sessions.Take(id);
        if (session?.Person is not { } person) return Problem("This sign-in has expired. Start again.", statusCode: 410);

        var address = HttpContext.GetNormalizedRemoteIP().ToString();
        var user = members.Of(person);
        try
        {
            if (user is null)
            {
                switch (choice.Action)
                {
                    case "create" or null when Settings.CreateAccounts && (choice.Action is not null || !members.IsTaken(person.Name)):
                        user = await members.Create(person, Settings).ConfigureAwait(false);
                        break;
                    case "connect" when !string.IsNullOrWhiteSpace(choice.Username):
                        user = await members.Connect(person, choice.Username, choice.Password ?? string.Empty, address).ConfigureAwait(false);
                        if (user is not null) break;
                        // Not 401, which tells the web app that its own sign-in is over.
                        if (++session.Tries >= MaxTries) return Problem("Too many incorrect passwords. Start again.", statusCode: 403);
                        sessions.PutBack(id!, session);
                        return Problem("Incorrect username or password.", statusCode: 422);
                    default:
                        sessions.PutBack(id!, session);
                        return Conflict(new { name = members.FreeName(person.Name), canCreate = Settings.CreateAccounts });
                }
            }

            members.RequireMayUse(user, address);
            await pictures.Update(user, person).ConfigureAwait(false);
            var device = await auth.GetAuthorizationInfo(Request).ConfigureAwait(false);
            var result = await jellyfin.AuthenticateDirect(new AuthenticationRequest
            {
                UserId = user.Id, Username = user.Username, RemoteEndPoint = address,
                App = device.Client, AppVersion = device.Version, DeviceId = device.DeviceId, DeviceName = device.Device,
            }).ConfigureAwait(false);
            Response.Cookies.Delete(Cookie, Kind());
            return result;
        }
        catch (Exception error) when (error is SignOnException or SecurityException)
        {
            return Problem(error.Message, statusCode: 403);
        }
    }

    // ---------- For administrators ----------

    public record Found(string Name, string User, Guid UserId);

    [HttpGet("Accounts")]
    [Authorize(Policy = "RequiresElevation")]
    public IEnumerable<Found> List() => accounts.All().Select(a => (a, user: users.GetUserById(a.UserId))).Where(x => x.user is not null).Select(x => new Found(x.a.Name, x.user!.Username, x.a.UserId)).OrderBy(x => x.User);

    [HttpDelete("Accounts/{userId}")]
    [Authorize(Policy = "RequiresElevation")]
    public IActionResult Disconnect(Guid userId)
    {
        accounts.Disconnect(userId);
        return NoContent();
    }

    private static readonly SemaphoreSlim _oneMove = new(1);

    /// <summary>Signs someone in to another account from now on, such as the one they had before. Merging moves everything there, and deletes the one they leave.</summary>
    [HttpPut("Accounts/{userId}")]
    [Authorize(Policy = "RequiresElevation")]
    public async Task<IActionResult> Move(Guid userId, [FromBody] Guid to, [FromQuery] bool merge)
    {
        await _oneMove.WaitAsync().ConfigureAwait(false);
        try
        {
            return await MoveNow(userId, to, merge).ConfigureAwait(false);
        }
        finally
        {
            _oneMove.Release();
        }
    }

    private async Task<IActionResult> MoveNow(Guid userId, Guid to, bool merge)
    {
        var all = accounts.All();
        if (all.FirstOrDefault(a => a.UserId == userId) is not { } account || users.GetUserById(userId) is not { } old || users.GetUserById(to) is not { } next) return NotFound();
        if (all.Any(a => a.UserId == to)) return Conflict();
        // Never deletes an administrator, who may be the only one, or whoever is asking.
        if (merge && old.HasPermission(PermissionKind.IsAdministrator)) return Conflict();
        if (merge) await merger.Move(old, next).ConfigureAwait(false);
        accounts.Connect(account with { UserId = to, Picture = null });
        if (merge) await users.DeleteUserAsync(old.Id).ConfigureAwait(false);
        return NoContent();
    }

    /// <summary>Whether the provider answers at an address, before it is saved.</summary>
    [HttpPost("Test")]
    [Authorize(Policy = "RequiresElevation")]
    public async Task<IActionResult> Test([FromBody] string issuerUrl)
    {
        try
        {
            // Not the one that is kept, which would answer from memory.
            var found = await new Provider(HttpContext.RequestServices.GetRequiredService<IHttpClientFactory>()).Discover(issuerUrl, HttpContext.RequestAborted).ConfigureAwait(false);
            return Ok(new { issuer = found.Issuer });
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            logger.LogWarning(error, "No provider answered at {Url}", issuerUrl);
            return BadRequest();
        }
    }

    private IActionResult Back(string how) => Redirect($"{Address}/web/?signon={how}#/login");

    private static CookieOptions Kind() => new() { HttpOnly = true, Secure = IsSecure, SameSite = SameSiteMode.Lax, Path = "/", IsEssential = true };

    private void Remember(string id) => Response.Cookies.Append(Cookie, id, Kind());
}

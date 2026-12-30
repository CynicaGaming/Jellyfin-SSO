using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Protocols;
using Microsoft.IdentityModel.Protocols.OpenIdConnect;
using Microsoft.IdentityModel.Tokens;

namespace SingleSignOn;

/// <summary>Something the person or an administrator can read. Everything else that goes wrong only goes in the log.</summary>
public class SignOnException(string message) : Exception(message);

/// <summary>Who signed in. The name and the picture are what they chose there, and prove nothing.</summary>
public record Person(string Issuer, string Subject, string Name, string? Picture);

/// <summary>Talks to the OpenID Connect provider.</summary>
public class Provider(IHttpClientFactory clients)
{
    private readonly Lock _lock = new();
    private ConfigurationManager<OpenIdConnectConfiguration>? _discovery;
    private string _from = string.Empty;

    /// <summary>The addresses and keys of the provider. Kept, and looked up again by itself now and then.</summary>
    public async Task<OpenIdConnectConfiguration> Discover(string issuerUrl, CancellationToken stop)
    {
        var from = AddressOf(issuerUrl);
        ConfigurationManager<OpenIdConnectConfiguration> discovery;
        lock (_lock)
        {
            if (_discovery is null || _from != from)
            {
                _discovery = new(from, new OpenIdConnectConfigurationRetriever(), new HttpDocumentRetriever(Client()) { RequireHttps = from.StartsWith("https:", StringComparison.OrdinalIgnoreCase) });
                _from = from;
            }

            discovery = _discovery;
        }

        return await discovery.GetConfigurationAsync(stop).ConfigureAwait(false);
    }

    /// <summary>People paste either address.</summary>
    public static string AddressOf(string issuerUrl)
    {
        const string End = "/.well-known/openid-configuration";
        var url = issuerUrl.Trim().TrimEnd('/');
        return url.EndsWith(End, StringComparison.Ordinal) ? url : url + End;
    }

    /// <summary>Exchanges the code for who signed in, and checks every part of the answer.</summary>
    public async Task<Person> Exchange(PluginConfiguration settings, string code, string redirectUri, string verifier, string nonce, CancellationToken stop)
    {
        var provider = await Discover(settings.IssuerUrl, stop).ConfigureAwait(false);
        var form = new Dictionary<string, string> { ["grant_type"] = "authorization_code", ["code"] = code, ["redirect_uri"] = redirectUri, ["code_verifier"] = verifier };
        using var request = new HttpRequestMessage(HttpMethod.Post, provider.TokenEndpoint);
        // Basic is what a provider supports when it doesn't say.
        if (provider.TokenEndpointAuthMethodsSupported.Contains("client_secret_post"))
        {
            form["client_id"] = settings.ClientId;
            form["client_secret"] = settings.ClientSecret;
        }
        else
        {
            var pair = $"{Uri.EscapeDataString(settings.ClientId)}:{Uri.EscapeDataString(settings.ClientSecret)}";
            request.Headers.Authorization = new("Basic", Convert.ToBase64String(Encoding.UTF8.GetBytes(pair)));
        }

        request.Content = new FormUrlEncodedContent(form);
        using var answer = await Read(request, stop).ConfigureAwait(false);
        var tokens = answer.RootElement;
        var idToken = tokens.TryGetProperty("id_token", out var found) ? found.GetString() : null;
        if (idToken is null) throw new InvalidOperationException("The provider sent no ID token");

        var result = await Validate(settings, provider, idToken).ConfigureAwait(false);
        if (result.Exception is SecurityTokenSignatureKeyNotFoundException)
        {
            // It has new keys since they were last looked up.
            _discovery!.RequestRefresh();
            result = await Validate(settings, await Discover(settings.IssuerUrl, stop).ConfigureAwait(false), idToken).ConfigureAwait(false);
        }

        if (!result.IsValid) throw new InvalidOperationException("The ID token isn't valid", result.Exception);
        var token = (JsonWebToken)result.SecurityToken;
        if (Claim(token, "nonce") != nonce) throw new InvalidOperationException("The ID token is for another sign-in");
        if (string.IsNullOrEmpty(token.Subject)) throw new InvalidOperationException("The ID token names nobody");

        var (name, picture) = (Claim(token, "preferred_username"), Claim(token, "picture"));
        if ((name is null || picture is null) && !string.IsNullOrEmpty(provider.UserInfoEndpoint) && tokens.TryGetProperty("access_token", out var access))
        {
            // Some providers only tell these here.
            using var ask = new HttpRequestMessage(HttpMethod.Get, provider.UserInfoEndpoint);
            ask.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access.GetString());
            using var info = await Read(ask, stop).ConfigureAwait(false);
            string? Text(string key) => info.RootElement.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String && !string.IsNullOrWhiteSpace(value.GetString()) ? value.GetString() : null;
            if (Text("sub") == token.Subject) (name, picture) = (name ?? Text("preferred_username") ?? Text("name"), picture ?? Text("picture"));
        }

        return new Person(token.Issuer, token.Subject, name ?? Claim(token, "name") ?? token.Subject, picture);
    }

    private static Task<TokenValidationResult> Validate(PluginConfiguration settings, OpenIdConnectConfiguration provider, string idToken) =>
        new JsonWebTokenHandler().ValidateTokenAsync(idToken, new TokenValidationParameters
        {
            ValidIssuer = provider.Issuer,
            ValidAudience = settings.ClientId,
            IssuerSigningKeys = provider.SigningKeys,
            // Never one that is checked with a shared secret.
            ValidAlgorithms = ["RS256", "RS384", "RS512", "PS256", "PS384", "PS512", "ES256", "ES384", "ES512"],
            ClockSkew = TimeSpan.FromMinutes(2),
        });

    private static string? Claim(JsonWebToken token, string name) => token.TryGetPayloadValue<string>(name, out var value) && !string.IsNullOrWhiteSpace(value) ? value : null;

    private HttpClient Client()
    {
        var client = clients.CreateClient();
        client.Timeout = TimeSpan.FromSeconds(15);
        return client;
    }

    private async Task<JsonDocument> Read(HttpRequestMessage request, CancellationToken stop)
    {
        using var client = Client();
        using var response = await client.SendAsync(request, stop).ConfigureAwait(false);
        var text = await response.Content.ReadAsStringAsync(stop).ConfigureAwait(false);
        // The answer to a mistake holds no secrets, and says what is wrong.
        if (!response.IsSuccessStatusCode) throw new InvalidOperationException($"{request.RequestUri} answered {(int)response.StatusCode}: {text[..Math.Min(text.Length, 300)]}");
        return JsonDocument.Parse(text);
    }
}

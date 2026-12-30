using System.Text;
using MediaBrowser.Controller;
using MediaBrowser.Controller.Plugins;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;

namespace SingleSignOn;

public class Registrator : IPluginServiceRegistrator
{
    public void RegisterServices(IServiceCollection services, IServerApplicationHost host)
    {
        RemoveOldName(Path.GetDirectoryName(typeof(Plugin).Assembly.Location)!);
        services.AddSingleton<Accounts>();
        services.AddSingleton<Provider>();
        services.AddSingleton<Sessions>();
        services.AddSingleton<Members>();
        services.AddSingleton<Pictures>();
        services.AddSingleton<Merger>();
        services.AddSingleton<IStartupFilter, AddScript>();
    }

    /// <summary>Version 1.0 had another name, and so another folder, which Jellyfin would load next to this one.</summary>
    private static void RemoveOldName(string folder)
    {
        var old = Path.Combine(Path.GetDirectoryName(folder)!, "Single Sign-On_1.0.0.0");
        try
        {
            if (Directory.Exists(old) && old != folder) Directory.Delete(old, true);
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            Console.Error.WriteLine($"Jellyfin SSO: delete {old} and restart Jellyfin. {error.Message}");
        }
    }
}

/// <summary>Adds the script to the web app as it is sent. Its files stay as they are, so updates of Jellyfin can't undo or break it.</summary>
public class AddScript : IStartupFilter
{
    private const string Tag = "<script src=\"../SignOn/login.js\" defer></script>";

    private const string PreviewTag = "<script src=\"../SignOn/preview.js\"></script>";

    public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
    {
        app.Use(Change);
        next(app);
    };

    public static string With(string page) => page.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase) is >= 0 and var at ? page.Insert(at, Tag) : page + Tag;

    private static async Task Change(HttpContext context, Func<Task> next)
    {
        var path = context.Request.Path.Value ?? string.Empty;
        var isPage = path.EndsWith("/web/", StringComparison.OrdinalIgnoreCase) || path.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase);
        if (!isPage || !HttpMethods.IsGet(context.Request.Method))
        {
            await next().ConfigureAwait(false);
            return;
        }

        // The whole page, readable, and never "not modified": the browser may still have one without the script.
        foreach (var header in (string[])["Accept-Encoding", "If-None-Match", "If-Modified-Since", "Range"]) context.Request.Headers.Remove(header);
        var body = context.Response.Body;
        using var page = new MemoryStream();
        context.Response.Body = page;
        try
        {
            await next().ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = body;
        }

        var bytes = page.ToArray();
        if (context.Response.StatusCode == 200 && context.Response.ContentType?.StartsWith("text/html", StringComparison.OrdinalIgnoreCase) == true)
        {
            var text = With(Encoding.UTF8.GetString(bytes));
            if (context.Request.Query.ContainsKey("signon-preview")) text = text.Replace("<head>", "<head>" + PreviewTag, StringComparison.OrdinalIgnoreCase);
            bytes = Encoding.UTF8.GetBytes(text);
            context.Response.ContentLength = bytes.Length;
            context.Response.Headers.Remove("ETag");
            context.Response.Headers.Remove("Last-Modified");
        }

        await body.WriteAsync(bytes, context.RequestAborted).ConfigureAwait(false);
    }
}

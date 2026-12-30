# Jellyfin SSO

<img src="images/plugin.png" alt="" width="480">

Adds a sign-in button for any **OpenID Connect** provider to Jellyfin's sign-in page. Needs Jellyfin 12.

## Install

1. In Jellyfin, open **Dashboard > Plugins** and add this repository: `https://raw.githubusercontent.com/CynicaGaming/Jellyfin-SSO/main/manifest.json`
2. Install **Jellyfin SSO** and restart Jellyfin.
3. Open **Dashboard > Jellyfin SSO**. Copy the **Redirect URL** to your provider, and enter the **Issuer URL**, **Client ID** and **Client Secret** it gives you.

## Accounts

- With **Create Accounts** on, people get an account the first time they sign in. If their username is already taken, they are asked for its password, in case the account is theirs.
- With it off, they connect the account they already have with its password.
- Accounts use the person's picture from the provider, and follow it when it changes. A picture somebody picks in Jellyfin is left alone.
- Under **Connected Accounts**, open someone to change their libraries, permissions and account, or to disable or disconnect them.
- **Merge Account** moves someone's watch history, favorites, ratings and playlists to another account and deletes the one they had. The other one keeps its own permissions and password.
- An account is recognized by the provider's permanent ID, never by a name. A new account whose name is taken gets a number.
- New accounts get a long random password that nobody knows, so nobody can sign in by name alone. Under **New Members** you pick their libraries and permissions. These apply when an account is created, and nobody becomes an administrator.
- Disabled accounts, remote access and access schedules work as they do with a password.
- Whoever loses access at the provider can't sign in again. If the provider supports back-channel logout, enter the **Logout URL** there, and they are signed out of Jellyfin too. Otherwise they stay signed in on their devices until you disconnect them.
- Disconnecting someone signs them out everywhere. People can also see and end the connection themselves, at the bottom of their profile.

The provider and Jellyfin need `https://` addresses, except in your home network. The client secret is kept in `plugins/configurations/SingleSignOn.secret`, readable only by Jellyfin, and is never shown again.

Password sign-in stays available. Keep it for your administrator account, for when the provider is down.

The button is for the web app and for apps that show it. On TVs and in other apps, use **Quick Connect**: sign in on the web, then enter the code there.

## Development

`./build.sh` needs the .NET 10 SDK and writes the plugin to `dist/`. `./release.sh "What changed"` also adds it to the catalog. `node --test test/color.test.mjs` checks the color picker. `node --test test/flow.mjs` signs in to a running server with a provider that lies. Only use a server made for it, since it creates accounts. Set `JELLYFIN_URL` and `JELLYFIN_ADMIN=name:password`.

## License

GPL-3.0, like the Jellyfin libraries it is built with.

#!/bin/sh
# Builds the plugin and adds it to the catalog: ./release.sh "What changed". Raise <Version> in SingleSignOn.csproj first.
# The zip is part of the repository, so that the catalog and what it points to always change together.
set -e
cd "$(dirname "$0")"
version=$(sed -n 's/.*<Version>\(.*\)<\/Version>.*/\1/p' SingleSignOn/SingleSignOn.csproj)
file="releases/single-sign-on_$version.zip"
[ ! -e "$file" ] || { echo "$version is already released"; exit 1; }
./build.sh
cp "dist/single-sign-on_$version.zip" "$file"
python3 - "$version" "$file" "$1" <<'P'
import datetime, hashlib, json, sys
version, file, changes = sys.argv[1:]
catalog = json.load(open('manifest.json'))
catalog[0]['versions'].insert(0, {
    'version': version,
    'changelog': changes,
    'targetAbi': '12.0.0.0',
    'sourceUrl': f'https://raw.githubusercontent.com/CynicaGaming/Jellyfin-SSO/main/{file}',
    'checksum': hashlib.md5(open(file, 'rb').read()).hexdigest(),
    'timestamp': datetime.datetime.now(datetime.UTC).strftime('%Y-%m-%dT%H:%M:%SZ'),
})
json.dump(catalog, open('manifest.json', 'w'), indent=2)
P

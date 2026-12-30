#!/bin/sh
# Builds the plugin into dist/. Needs the .NET 10 SDK.
set -e
cd "$(dirname "$0")"
rm -rf dist && mkdir dist
dotnet publish SingleSignOn -c Release -o dist/files -v q --nologo
version=$(sed -n 's/.*<Version>\(.*\)<\/Version>.*/\1/p' SingleSignOn/SingleSignOn.csproj)
cp LICENSE dist/files/
rm -f dist/files/*.pdb dist/files/*.json
(cd dist/files && zip -q "../single-sign-on_$version.zip" *)
echo "dist/single-sign-on_$version.zip"

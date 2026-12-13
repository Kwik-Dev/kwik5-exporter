#!/bin/bash
set -e

# This script can be run from any directory.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

dst="$SCRIPT_DIR/plugin/kwik/base-proj/Solar2D"
src="${KWIK5_TEMPLATE_SOLAR2D:-$HOME/GitHub/kwik5-project-template/Solar2D}"
template_src="${KWIK5_TEMPLATE_RESOURCE_DIR:-$src/../UXP/kwik-exporter/kwik/base-proj/Solar2D/lua_modules/kwiksher/resources/template}"

if [[ ! -d "$src" ]]; then
	echo "Source Solar2D folder not found: $src"
	echo "Set KWIK5_TEMPLATE_SOLAR2D to override."
	exit 1
fi

if [[ ! -d "$template_src" ]]; then
	echo "Template folder not found: $template_src"
	echo "Set KWIK5_TEMPLATE_RESOURCE_DIR to override."
	exit 1
fi

mkdir -p "$dst/AndroidResources"
mkdir -p "$dst/en.lproj"
mkdir -p "$dst/Images.xcassets"
mkdir -p "$dst/LaunchScreen.storyboardc"
mkdir -p "$dst/custom"
mkdir -p "$dst/App"
mkdir -p "$dst/lua_modules/kwiksher/resources"

cp -rf "$src/AndroidResources" "$dst"
cp -rf "$src/App/book" "$dst/App"
cp -rf "$src/App/bookstore.lua" "$dst/App"
cp -rf "$src/App/uiHandler.lua" "$dst/App"
cp -f "$src/kwikEditorLandscape.lua" "$dst"
cp -rf "$src/custom" "$dst"
# Project-side components at the Solar2D root (currently the In-App Purchase store:
# components/store/{model,IAP,view}.lua, which `require("components.store.IAP")` resolves
# through the resource directory). kwik4 kept them here too. Without this line a project
# created from the exporter's base-proj could not run Buy Product.
cp -rf "$src/components" "$dst"
cp -rf "$src/en.lproj" "$dst"
cp -rf "$src/Images.xcassets" "$dst"
cp -f "$src/build.settings" "$dst"
cp -f "$src/config.lua" "$dst"
cp -f "$src/Icon-osx.icns" "$dst"
cp -f "$src/Icon-win32.ico" "$dst"
cp -rf "$src/LaunchScreen.storyboardc" "$dst"
cp -f "$src/License.md" "$dst"
cp -f "$src/main.lua" "$dst"
cp -f "$src/env.lua" "$dst"
cp -f "$src/mySplashScreen.png" "$dst"
cp -f "$src/README.md" "$dst"

cp -rf "$template_src" "$dst/lua_modules/kwiksher/resources"

# Copy third-party Lua modules
cp -rf "$src/lua_modules/"* "$dst/lua_modules/"

cp -f "$src/../update_kwik.sh" "$dst/../"
cp -f "$src/../update_kwik.bat" "$dst/../"
cp -f "$src/../Scripts/solar2d.reg" "$dst/../"
cp -f "$src/../Scripts/uninstall_solar2d.reg" "$dst/../"
cp -f "$src/../Scripts/startSolar2D.bat" "$dst/../"

echo "Solar2D files copied successfully."
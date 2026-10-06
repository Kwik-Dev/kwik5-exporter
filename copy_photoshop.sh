#!/bin/bash
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

dst="$SCRIPT_DIR/plugin/kwik/base-proj/Photoshop"
src="${KWIK5_TEMPLATE_DIR:-$HOME/GitHub/kwik5-project-template}/Photoshop"

if [[ ! -d "$src" ]]; then
	echo "Source not found: $src"
	echo "Set KWIK5_TEMPLATE_DIR to override."
	exit 1
fi

mkdir -p "$dst"
cp -r "$src/book" "$dst/"
cp -r "$src/icon" "$dst/"

echo "Photoshop files copied successfully."
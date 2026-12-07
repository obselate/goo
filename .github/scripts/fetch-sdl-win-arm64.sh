#!/usr/bin/env bash
set -euo pipefail

output="${1:?usage: fetch-sdl-win-arm64.sh OUTPUT_DLL}"
version=3.4.0
archive_sha256=1e0af6b516cf6b09a6684305cbb6e643816ec25f1029c8ea5ee6d59c97804892
dll_sha256=209049e7b7f5c1e3ec05bf6798293e85c629fa737d2105aa92c322cf93a05797
temporary="$(mktemp -d)"
trap 'rm -rf "$temporary"' EXIT

curl --fail --location --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 \
  "https://github.com/libsdl-org/SDL/releases/download/release-$version/SDL3-$version-win32-arm64.zip" \
  --output "$temporary/SDL3.zip"
printf '%s  %s\n' "$archive_sha256" "$temporary/SDL3.zip" | sha256sum --check --status
unzip -q "$temporary/SDL3.zip" SDL3.dll -d "$temporary"
printf '%s  %s\n' "$dll_sha256" "$temporary/SDL3.dll" | sha256sum --check --status
install -Dm0644 "$temporary/SDL3.dll" "$output"

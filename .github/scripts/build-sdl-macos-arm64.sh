#!/usr/bin/env bash
set -euo pipefail

output="${1:?usage: build-sdl-macos-arm64.sh OUTPUT_DYLIB}"
version=3.4.22
sha256=60311d7eb782ba4db8dcf29c01c25e04071973a464a31dd96016dcdbe3ec9427
deployment_target=14.0
work="$(mktemp -d -t goo-sdl-macos.XXXXXX)"
trap 'rm -rf -- "$work"' EXIT

for command_name in awk cmake codesign curl file install_name_tool lipo nm otool patch shasum tar; do
  command -v "$command_name" >/dev/null || { printf 'required command missing: %s\n' "$command_name" >&2; exit 1; }
done

mkdir -p "$work/src" "$work/build" "$work/install"
curl -fsSL --retry 5 --retry-delay 2 --retry-max-time 120 --retry-all-errors \
  "https://github.com/libsdl-org/SDL/releases/download/release-${version}/SDL3-${version}.tar.gz" \
  -o "$work/SDL3.tar.gz"
printf '%s  %s\n' "$sha256" "$work/SDL3.tar.gz" | shasum -a 256 -c -
tar -xzf "$work/SDL3.tar.gz" -C "$work/src" --strip-components=1
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/cocoa-open-documents.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/cocoa-programmatic-resize.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/cocoa-data-transfer.patch"
nice -n 10 cmake -S "$work/src" -B "$work/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX="$work/install" \
  -DCMAKE_OSX_ARCHITECTURES=arm64 \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="$deployment_target" \
  -DSDL_AUDIO=ON \
  -DSDL_CAMERA=OFF \
  -DSDL_DIALOG=ON \
  -DSDL_GPU=OFF \
  -DSDL_HAPTIC=OFF \
  -DSDL_HIDAPI=OFF \
  -DSDL_JOYSTICK=OFF \
  -DSDL_OPENGL=OFF \
  -DSDL_OPENGLES=OFF \
  -DSDL_POWER=OFF \
  -DSDL_RENDER=OFF \
  -DSDL_SENSOR=OFF \
  -DSDL_SHARED=ON \
  -DSDL_STATIC=OFF \
  -DSDL_TEST_LIBRARY=OFF \
  -DSDL_TRAY=OFF \
  -DSDL_VULKAN=ON
nice -n 10 cmake --build "$work/build" --parallel 4
nice -n 10 cmake --install "$work/build"

library="$(find "$work/install" -type f -name 'libSDL3*.dylib' -print | LC_ALL=C sort | head -n 1)"
[[ -n "$library" ]]
mkdir -p "$(dirname -- "$output")"
install -m0755 "$library" "$output"
install_name_tool -id @rpath/libSDL3.dylib "$output"
codesign --force --sign - --timestamp=none "$output"
file "$output" | grep -Fq 'Mach-O 64-bit dynamically linked shared library arm64'
[[ "$(lipo -archs "$output")" == arm64 ]]
minos="$(otool -l "$output" | awk '$1 == "minos" { print $2; exit }')"
[[ "$minos" == "$deployment_target" ]]
symbols="$(nm -gjU "$output")"
for symbol in Goo_GetDataTransferCapabilities Goo_StartDataDrag Goo_CancelDataDrag \
    Goo_SetDataDropCallback Goo_ReceiveDataDrop Goo_FinishDataDrop; do
  grep -Fxq "_$symbol" <<< "$symbols" || { printf 'missing SDL transfer entry: %s\n' "$symbol" >&2; exit 1; }
done

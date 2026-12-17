#!/usr/bin/env bash
set -euo pipefail

# Build pinned SDL 3.4.22 for macOS (osx-arm64, osx-x64, or universal) with Goo Cocoa patches.
# Uses Direct Metal only (SDL_METAL=ON, SDL_VULKAN=OFF).
# Cross-compiles x86_64 cleanly on Apple Silicon hosts via CMAKE_OSX_ARCHITECTURES.
#
# Usage:
#   build-sdl-macos.sh --rid osx-arm64|osx-x64|universal --output PATH/libSDL3.dylib \
#     [--static-output PATH/libSDL3.a] [--deployment-target 13.0]

rid="osx-arm64"
output=""
static_output=""
deployment_target="13.0"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --rid) rid="$2"; shift 2 ;;
    --output) output="$2"; shift 2 ;;
    --static-output) static_output="$2"; shift 2 ;;
    --deployment-target) deployment_target="$2"; shift 2 ;;
    *) printf 'unknown option: %s\n' "$1" >&2; exit 2 ;;
  esac
done

[[ -n "$output" ]] || {
  printf 'usage: build-sdl-macos.sh --rid osx-arm64|osx-x64|universal --output OUTPUT_DYLIB [--static-output OUTPUT_A]\n' >&2
  exit 2
}

case "$rid" in
  osx-arm64)
    cmake_archs="arm64"
    expected_lipo="arm64"
    expected_file="Mach-O 64-bit dynamically linked shared library arm64"
    ;;
  osx-x64)
    cmake_archs="x86_64"
    expected_lipo="x86_64"
    expected_file="Mach-O 64-bit dynamically linked shared library x86_64"
    ;;
  universal)
    cmake_archs="arm64;x86_64"
    expected_lipo="arm64 x86_64"
    expected_file="Mach-O universal binary with 2 architectures"
    ;;
  *)
    printf 'unsupported macOS RID: %s (expected osx-arm64, osx-x64, or universal)\n' "$rid" >&2
    exit 2
    ;;
esac

version=3.4.22
sha256=60311d7eb782ba4db8dcf29c01c25e04071973a464a31dd96016dcdbe3ec9427
script_dir="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
patch_root="${GOO_SDL_PATCH_ROOT:-$script_dir/../patches/sdl}"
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

for p in cocoa-open-documents.patch cocoa-programmatic-resize.patch cocoa-data-transfer.patch; do
  patch -d "$work/src" -p1 --fuzz=0 < "$patch_root/$p"
done

build_static="OFF"
if [[ -n "$static_output" ]]; then
  build_static="ON"
fi

nice -n 10 cmake -S "$work/src" -B "$work/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_INSTALL_PREFIX="$work/install" \
  -DCMAKE_OSX_ARCHITECTURES="$cmake_archs" \
  -DCMAKE_OSX_DEPLOYMENT_TARGET="$deployment_target" \
  -DSDL_AUDIO=ON \
  -DSDL_CAMERA=OFF \
  -DSDL_DIALOG=ON \
  -DSDL_GPU=OFF \
  -DSDL_HAPTIC=OFF \
  -DSDL_HIDAPI=OFF \
  -DSDL_JOYSTICK=OFF \
  -DSDL_METAL=ON \
  -DSDL_OPENGL=OFF \
  -DSDL_OPENGLES=OFF \
  -DSDL_POWER=OFF \
  -DSDL_RENDER=OFF \
  -DSDL_SENSOR=OFF \
  -DSDL_SHARED=ON \
  -DSDL_STATIC="$build_static" \
  -DSDL_TEST_LIBRARY=OFF \
  -DSDL_TRAY=OFF \
  -DSDL_VULKAN=OFF
nice -n 10 cmake --build "$work/build" --parallel "$(sysctl -n hw.logicalcpu)"
nice -n 10 cmake --install "$work/build"

library="$(find "$work/install" -type f -name 'libSDL3*.dylib' -print | LC_ALL=C sort | head -n 1)"
[[ -n "$library" ]]
mkdir -p "$(dirname -- "$output")"
install -m0755 "$library" "$output"
install_name_tool -id @rpath/libSDL3.dylib "$output"
codesign --force --sign - --timestamp=none "$output"

file "$output" | grep -Fq "$expected_file"
actual_archs="$(lipo -archs "$output" | tr ' ' '\n' | LC_ALL=C sort | paste -sd ' ' -)"
expected_sorted="$(printf '%s\n' $expected_lipo | LC_ALL=C sort | paste -sd ' ' -)"
[[ "$actual_archs" == "$expected_sorted" ]]

for arch in $expected_lipo; do
  minos="$(otool -arch "$arch" -l "$output" | awk '$1 == "minos" { print $2; exit }')"
  [[ "$minos" == "$deployment_target" ]] || {
    printf 'arch %s minos mismatch: got %s expected %s\n' "$arch" "$minos" "$deployment_target" >&2
    exit 1
  }
  symbols="$(nm -arch "$arch" -gjU "$output")"
  for symbol in SDL_Metal_CreateView SDL_Metal_GetLayer SDL_Metal_DestroyView \
      Goo_GetDataTransferCapabilities Goo_StartDataDrag Goo_CancelDataDrag \
      Goo_SetDataDropCallback Goo_ReceiveDataDrop Goo_FinishDataDrop; do
    grep -Fxq "_$symbol" <<< "$symbols" || {
      printf 'arch %s missing required symbol: %s\n' "$arch" "$symbol" >&2
      exit 1
    }
  done
done

if [[ -n "$static_output" ]]; then
  archive="$(find "$work/install" -type f -name 'libSDL3.a' -print | LC_ALL=C sort | head -n 1)"
  [[ -n "$archive" ]]
  mkdir -p "$(dirname -- "$static_output")"
  install -m0644 "$archive" "$static_output"
fi

printf 'Built SDL %s (%s, deployment target %s, Direct Metal): %s\n' "$version" "$rid" "$deployment_target" "$output"

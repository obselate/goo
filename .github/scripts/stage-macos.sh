#!/usr/bin/env bash
set -euo pipefail

# Stage and codesign a macOS .app bundle for osx-arm64, osx-x64, or universal (lipo) builds.
# Direct Metal only (no MoltenVK).
#
# Usage:
#   stage-macos.sh --rid osx-arm64|osx-x64|universal \
#     --publish PUBLISH_DIR [--publish-x64 PUBLISH_X64_DIR] \
#     --app APP_PATH --symbols SYMBOLS_DIR --executable NAME --plist INFO_PLIST \
#     [--version VERSION]

rid="osx-arm64"
publish=""
publish_x64=""
app=""
symbols=""
executable=""
plist=""
version=""
identity="${GOO_MACOS_CODESIGN_IDENTITY:--}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --rid) rid="$2"; shift 2 ;;
    --publish) publish="$2"; shift 2 ;;
    --publish-x64) publish_x64="$2"; shift 2 ;;
    --app) app="$2"; shift 2 ;;
    --symbols) symbols="$2"; shift 2 ;;
    --executable) executable="$2"; shift 2 ;;
    --plist) plist="$2"; shift 2 ;;
    --version) version="$2"; shift 2 ;;
    *) printf 'unknown option: %s\n' "$1" >&2; exit 2 ;;
  esac
done

[[ -n "$publish" && -n "$app" && -n "$symbols" && -n "$executable" && -n "$plist" ]] || {
  printf 'usage: stage-macos.sh --rid osx-arm64|osx-x64|universal --publish DIR --app APP --symbols DIR --executable NAME --plist PLIST\n' >&2
  exit 2
}

if [[ -z "$version" ]]; then
  version="$(dotnet msbuild Directory.Build.props -getProperty:GooReleaseVersion -nologo)"
fi
bundle_version="${version%%-*}"
macos="$app/Contents/MacOS"
resources="$app/Contents/Resources"

test -d "$publish"
test -f "$publish/$executable"
test -f "$plist"
test -f "$publish/libSDL3.dylib"
test -f "$publish/libgoo-harfbuzz.dylib"
test -f "$publish/libgoo-harfbuzz-gpu.dylib"
test -f "$publish/Vulkan/Runtime/HarfBuzz-COPYING.txt"
test ! -e "$publish/libMoltenVK.dylib"
test ! -e "$publish/Vulkan/Runtime/MoltenVK-LICENSE.txt"

if [[ "$rid" == "universal" ]]; then
  [[ -n "$publish_x64" && -d "$publish_x64" ]] || {
    printf 'universal staging requires --publish-x64 PUBLISH_X64_DIR\n' >&2
    exit 2
  }
  test -f "$publish_x64/$executable"
  test -f "$publish_x64/libSDL3.dylib"
  test -f "$publish_x64/libgoo-harfbuzz.dylib"
  test -f "$publish_x64/libgoo-harfbuzz-gpu.dylib"
  test ! -e "$publish_x64/libMoltenVK.dylib"
fi

rm -rf "$app" "$symbols"
mkdir -p "$macos" "$resources" "$symbols"
install -m0644 "$plist" "$app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $version" "$app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $bundle_version" "$app/Contents/Info.plist"

while IFS= read -r -d '' source; do
  relative="${source#"$publish/"}"
  case "$relative" in
    *.pdb|*.dbg|*.xml|*.dSYM/*|Vulkan/Shaders/*|*/Authoring/*|Goo.ShaderTool.*|*.so|SDL3.dll|goo-harfbuzz.dll|goo-harfbuzz-gpu.dll|gsc.dll|gsfmt.dll|text-native-build.json|*/text-native-build.json)
      continue
      ;;
  esac
  if [[ "$relative" == "$executable" || "$relative" == *.dylib ]]; then
    destination="$macos/$relative"
  else
    destination="$resources/$relative"
  fi
  mkdir -p "$(dirname -- "$destination")"
  install -m0644 "$source" "$destination"
done < <(find "$publish" -type f -print0)

add_rpath_if_needed() {
  local bin="$1"
  if otool -L "$bin" | grep -Fq '@rpath/' && ! otool -l "$bin" | grep -A2 LC_RPATH | grep -Fq '@executable_path'; then
    install_name_tool -add_rpath @executable_path "$bin"
  fi
}

if [[ "$rid" == "universal" ]]; then
  install -m0755 "$publish/$executable" "$macos/$executable.arm64"
  install -m0755 "$publish_x64/$executable" "$macos/$executable.x64"
  add_rpath_if_needed "$macos/$executable.arm64"
  add_rpath_if_needed "$macos/$executable.x64"
  lipo -create "$macos/$executable.arm64" "$macos/$executable.x64" -output "$macos/$executable"
  rm -f "$macos/$executable.arm64" "$macos/$executable.x64"
  for dylib in "$macos"/*.dylib; do
    name="$(basename -- "$dylib")"
    if [[ -f "$publish_x64/$name" ]]; then
      lipo -create "$publish/$name" "$publish_x64/$name" -output "$dylib"
    fi
  done
  while IFS= read -r -d '' x64_dylib; do
    name="$(basename -- "$x64_dylib")"
    if [[ ! -f "$macos/$name" ]]; then
      install -m0755 "$x64_dylib" "$macos/$name"
    fi
  done < <(find "$publish_x64" -maxdepth 1 -type f -name '*.dylib' -print0)
fi

while IFS= read -r -d '' resource; do
  name="$(basename -- "$resource")"
  ln -s "../Resources/$name" "$macos/$name"
done < <(find "$resources" -mindepth 1 -maxdepth 1 -print0)

chmod 0755 "$macos/$executable"
for library in "$macos"/*.dylib; do
  chmod 0755 "$library"
done

if [[ "$rid" != "universal" ]]; then
  add_rpath_if_needed "$macos/$executable"
fi

case "$rid" in
  osx-arm64) expected_archs="arm64" ;;
  osx-x64)   expected_archs="x86_64" ;;
  universal) expected_archs="arm64 x86_64" ;;
  *) printf 'unsupported rid: %s\n' "$rid" >&2; exit 2 ;;
esac

# Signing the executable also checks the libraries beside it, so sign those first.
for bin in "$macos"/*.dylib "$macos/$executable"; do
  name="$(basename -- "$bin")"
  bin_expected="$expected_archs"
  if [[ "$rid" == "universal" && "$name" != "$executable" ]]; then
    if [[ "$name" == "libSDL3.dylib" || "$name" == "libgoo-harfbuzz.dylib" || "$name" == "libgoo-harfbuzz-gpu.dylib" ]]; then
      bin_expected="arm64 x86_64"
    elif [[ -f "$publish/$name" && ! -f "$publish_x64/$name" ]]; then
      bin_expected="arm64"
    elif [[ ! -f "$publish/$name" && -f "$publish_x64/$name" ]]; then
      bin_expected="x86_64"
    fi
  fi
  actual="$(lipo -archs "$bin" | tr ' ' '\n' | LC_ALL=C sort | paste -sd ' ' -)"
  [[ "$actual" == "$bin_expected" ]] || {
    printf '%s arch mismatch: got "%s", expected "%s"\n' "$bin" "$actual" "$bin_expected" >&2
    exit 1
  }
  codesign --force --sign "$identity" --timestamp=none "$bin"
done

codesign --force --sign "$identity" --timestamp=none "$app"
codesign --verify --deep --strict "$app"
plutil -lint "$app/Contents/Info.plist"

if [[ -d "$publish/$executable.dSYM" ]]; then
  ditto "$publish/$executable.dSYM" "$symbols/$executable.dSYM"
fi
printf 'Staged %s (%s, Direct Metal)\n' "$app" "$rid"

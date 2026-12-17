#!/usr/bin/env bash
set -euo pipefail

# Build pinned HarfBuzz 15.0.0 + hb-gpu + Goo image codecs for macOS (osx-arm64 or osx-x64).
# Cross-compiles osx-x64 cleanly on Apple Silicon macOS hosts using clang -arch x86_64
# and a generated Meson cross file.
#
# Usage:
#   build-text-native-macos.sh --rid osx-arm64|osx-x64 --output OUTPUT_DIR [--deployment-target 13.0]

rid="osx-arm64"
output=""
deployment_target="13.0"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --rid) rid="$2"; shift 2 ;;
    --output) output="$2"; shift 2 ;;
    --deployment-target) deployment_target="$2"; shift 2 ;;
    *) printf 'unknown option: %s\n' "$1" >&2; exit 2 ;;
  esac
done

[[ -n "$output" ]] || {
  printf 'usage: build-text-native-macos.sh --rid osx-arm64|osx-x64 --output OUTPUT_DIR\n' >&2
  exit 2
}

case "$rid" in
  osx-arm64)
    clang_arch="arm64"
    meson_cpu_family="aarch64"
    meson_cpu="arm64"
    arch_hardening="-mbranch-protection=standard"
    ;;
  osx-x64)
    clang_arch="x86_64"
    meson_cpu_family="x86_64"
    meson_cpu="x86_64"
    arch_hardening="-fcf-protection=full"
    ;;
  *)
    printf 'unsupported macOS RID: %s (expected osx-arm64 or osx-x64)\n' "$rid" >&2
    exit 2
    ;;
esac

script_dir="$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="${GOO_REPO_ROOT:-$(CDPATH= cd -- "$script_dir/../.." && pwd)}"
manifest="$repo_root/tools/Goo.TextNative/manifest.json"
hb_url='https://github.com/harfbuzz/harfbuzz/releases/download/15.0.0/harfbuzz-15.0.0.tar.xz'
hb_sha256='968536e9abd782f07f7954044c0c4020199fcdd39b41d221ec42d2a3be4a44df'

for command_name in awk clang clang++ codesign curl file install_name_tool lipo meson ninja nm otool patch python3 shasum strip tar; do
  command -v "$command_name" >/dev/null || { printf 'required command missing: %s\n' "$command_name" >&2; exit 1; }
done

work="$(mktemp -d -t goo-text-native-macos.XXXXXX)"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$output"
output="$(CDPATH= cd -- "$output" && pwd)"
staging="$work/output"
mkdir -p "$staging"

curl -fsSL --retry 5 --retry-delay 2 --retry-max-time 120 --retry-all-errors \
  "$hb_url" -o "$work/harfbuzz.tar.xz"
printf '%s  %s\n' "$hb_sha256" "$work/harfbuzz.tar.xz" | shasum -a 256 -c -
tar -xJf "$work/harfbuzz.tar.xz" -C "$work"

python3 - "$work/harfbuzz-15.0.0/src/meson.build" <<'PY'
import sys
from pathlib import Path

path = Path(sys.argv[1])
text = path.read_text(encoding="utf-8")

def patch_target(text, start_marker, end_marker, old_name, new_name, indent):
    start = text.find(start_marker)
    if start < 0 or text.find(start_marker, start + 1) >= 0:
        raise SystemExit(f"Meson target drift: {old_name}")
    end = text.find(end_marker, start)
    if end < 0:
        raise SystemExit(f"Meson target boundary drift: {old_name}")
    end += len(end_marker)
    block = text[start:end]
    block = block.replace(f"library('{old_name}'", f"library('{new_name}'", 1)
    versions = f"{indent}soversion: hb_so_version,\n{indent}version: version,\n"
    if block.count(versions) != 1:
        raise SystemExit(f"Meson versioned target drift: {old_name}")
    block = block.replace(versions, "", 1)
    return text[:start] + block + text[end:]

text = patch_target(
    text,
    "libharfbuzz = library('harfbuzz', hb_sources,\n",
    "\n)\n\nlibharfbuzz_dep",
    "harfbuzz",
    "goo-harfbuzz",
    "  ",
)
text = patch_target(
    text,
    "  libharfbuzz_gpu = library('harfbuzz-gpu',\n",
    "\n  )\n\n  install_headers(hb_gpu_headers",
    "harfbuzz-gpu",
    "goo-harfbuzz-gpu",
    "    ",
)
path.write_text(text, encoding="utf-8")
PY

python3 "$repo_root/tools/Goo.TextNative/add-image-sources.py" --manifest "$manifest" --source-root "$work/harfbuzz-15.0.0"

export SOURCE_DATE_EPOCH=0
export MACOSX_DEPLOYMENT_TARGET="$deployment_target"
common_cflags="-arch $clang_arch -mmacosx-version-min=$deployment_target -O3 -g0 -U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=2 -fstack-protector-strong $arch_hardening -ffile-prefix-map=$work=."
export CFLAGS="$common_cflags"
export CXXFLAGS="$common_cflags"
export LDFLAGS="-arch $clang_arch -mmacosx-version-min=$deployment_target -Wl,-dead_strip"

cross_args=()
host_arch="$(uname -m)"
if [[ "$host_arch" != "$clang_arch" ]]; then
  cat > "$work/meson-cross.ini" <<EOF
[binaries]
c = 'clang'
cpp = 'clang++'
ar = 'ar'
strip = 'strip'

[host_machine]
system = 'darwin'
cpu_family = '$meson_cpu_family'
cpu = '$meson_cpu'
endian = 'little'
EOF
  cross_args=(--cross-file "$work/meson-cross.ini")
fi

common_options=(--prefix=/usr --libdir=lib --buildtype=release --default-library=shared --wrap-mode=nodownload)
harfbuzz_options=(
  -Dglib=disabled -Dgobject=disabled -Dcairo=disabled -Dchafa=disabled -Dpng=disabled
  -Dzlib=disabled -Dicu=disabled -Dgraphite=disabled -Dgraphite2=disabled -Dfreetype=disabled
  -Dfontations=disabled -Dgdi=disabled -Ddirectwrite=disabled -Dcoretext=disabled
  -Dharfrust=disabled -Dkbts=disabled -Dwasm=disabled -Draster=disabled -Dvector=disabled
  -Dgpu=enabled -Dsubset=disabled -Dtests=disabled -Dintrospection=disabled -Ddocs=disabled
  -Ddoc_tests=false -Dutilities=disabled -Dbenchmark=disabled -Dgpu_demo=disabled -Dwith_libstdcxx=false
)

meson setup "$work/harfbuzz-build" "$work/harfbuzz-15.0.0" ${cross_args[@]+"${cross_args[@]}"} "${common_options[@]}" "${harfbuzz_options[@]}"
python3 "$repo_root/tools/Goo.TextNative/validate-build-options.py" "$work/harfbuzz-build"
ninja -C "$work/harfbuzz-build" -j"$(sysctl -n hw.logicalcpu)"

harfbuzz_library="$(find "$work/harfbuzz-build" -type f -name 'libgoo-harfbuzz.dylib' -print | LC_ALL=C sort | head -n 1)"
gpu_library="$(find "$work/harfbuzz-build" -type f -name 'libgoo-harfbuzz-gpu.dylib' -print | LC_ALL=C sort | head -n 1)"
[[ -n "$harfbuzz_library" && -n "$gpu_library" ]]

harfbuzz_output="$staging/libgoo-harfbuzz.dylib"
gpu_output="$staging/libgoo-harfbuzz-gpu.dylib"
install -m 0755 "$harfbuzz_library" "$harfbuzz_output"
install -m 0755 "$gpu_library" "$gpu_output"
install_name_tool -id @rpath/libgoo-harfbuzz.dylib "$harfbuzz_output"
install_name_tool -id @rpath/libgoo-harfbuzz-gpu.dylib "$gpu_output"
hb_dep="$(otool -L "$gpu_output" | awk 'NR > 1 && $1 ~ /libgoo-harfbuzz\.dylib$/ { print $1; exit }')"
if [[ -n "$hb_dep" && "$hb_dep" != "@rpath/libgoo-harfbuzz.dylib" ]]; then
  install_name_tool -change "$hb_dep" @rpath/libgoo-harfbuzz.dylib "$gpu_output"
fi
if ! otool -l "$gpu_output" | grep -A2 LC_RPATH | grep -Fq '@loader_path'; then
  install_name_tool -add_rpath @loader_path "$gpu_output"
fi
strip -x "$harfbuzz_output"
strip -x "$gpu_output"
codesign --force --sign - --timestamp=none "$harfbuzz_output"
codesign --force --sign - --timestamp=none "$gpu_output"

for library in "$harfbuzz_output" "$gpu_output"; do
  [[ "$(lipo -archs "$library")" == "$clang_arch" ]] || { printf '%s architecture drift\n' "$library" >&2; exit 1; }
  minos="$(otool -l "$library" | awk '$1 == "minos" { print $2; exit }')"
  [[ "$minos" == "$deployment_target" ]] || { printf '%s minos mismatch: %s\n' "$library" "$minos" >&2; exit 1; }
done

python3 "$repo_root/tools/Goo.TextNative/record-build.py" \
  --manifest "$manifest" \
  --target "$rid" \
  --artifact "harfbuzz=$harfbuzz_output" \
  --artifact "gpu=$gpu_output"

install -m 0755 "$harfbuzz_output" "$output/libgoo-harfbuzz.dylib"
install -m 0755 "$gpu_output" "$output/libgoo-harfbuzz-gpu.dylib"
printf 'Built HarfBuzz + hb-gpu (%s, deployment target %s): %s\n' "$rid" "$deployment_target" "$output"

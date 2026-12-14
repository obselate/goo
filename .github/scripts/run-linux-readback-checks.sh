#!/usr/bin/env bash
set -euo pipefail

dll="tests/Goo.AsyncReadbackTests/bin/Release/net10.0/Goo.AsyncReadbackTests.dll"

while (( $# > 0 )); do
  case "$1" in
    --dll)
      dll="${2:?--dll requires a path}"
      shift 2
      ;;
    --help|-h)
      printf '%s\n' 'Usage: run-linux-readback-checks.sh [--dll PATH]'
      exit 0
      ;;
    *)
      if [[ "$1" != --* && "$dll" == "tests/Goo.AsyncReadbackTests/bin/Release/net10.0/Goo.AsyncReadbackTests.dll" ]]; then
        dll="$1"
        shift
      else
        printf 'Unknown argument: %s\n' "$1" >&2
        exit 2
      fi
      ;;
  esac
done

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/../.." && pwd)"
cd "$repo_root"

[[ -f "$dll" ]] || {
  printf 'Missing async readback test assembly: %s\n' "$dll" >&2
  exit 1
}

export SDL_VIDEODRIVER=wayland
export LIBGL_ALWAYS_SOFTWARE=1
export VK_INSTANCE_LAYERS=VK_LAYER_KHRONOS_validation
export LD_LIBRARY_PATH="$repo_root/artifacts/native${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
if [[ -z "${VK_DRIVER_FILES:-}" ]]; then
  lvp_icds=(/usr/share/vulkan/icd.d/lvp_icd*.json)
  if [[ -f "${lvp_icds[0]}" ]]; then
    export VK_DRIVER_FILES="${lvp_icds[0]}"
  fi
fi

tmp_root="$(mktemp -d "${RUNNER_TEMP:-/tmp}/goo-readback-checks.XXXXXX")"
trap 'rm -rf -- "$tmp_root"' EXIT
base_cache="$tmp_root/mesa-shader-cache"
mkdir -p "$base_cache" "$repo_root/artifacts/reports"

echo "Running unified Linux GPU readback, Vulkan verification, and profiler suite..."
if ! "$script_dir/with-headless-wayland.sh" env \
  MESA_SHADER_CACHE_DIR="$base_cache" \
  MESA_SHADER_CACHE_DISABLE=false \
  dotnet "$dll" --renderer vulkan 2>"$tmp_root/readback.stderr"; then
  grep -v '^{"kind":' "$tmp_root/readback.stderr" >&2 || tail -n 80 "$tmp_root/readback.stderr" >&2
  exit 1
fi

if [[ "${CI:-}" == true ]] || command -v sway >/dev/null 2>&1; then
  echo "Running layer-shell close, resize, input-region, and failure suite under kwin..."
  if ! GOO_WAYLAND_COMPOSITOR=kwin "$script_dir/with-headless-wayland.sh" env \
    MESA_SHADER_CACHE_DIR="$base_cache" \
    MESA_SHADER_CACHE_DISABLE=false \
    dotnet "$dll" --renderer vulkan --case layer-window-close 2>"$tmp_root/layer-close.stderr"; then
    grep -v '^{"kind":' "$tmp_root/layer-close.stderr" >&2 || tail -n 80 "$tmp_root/layer-close.stderr" >&2
    exit 1
  fi
else
  echo "Skipping layer-window-close locally (sway not installed, enforced in CI)."
fi

echo "All Linux readback checks passed."

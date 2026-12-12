#!/usr/bin/env bash
set -euo pipefail

output="${1:?usage: build-text-native-wasm.sh OUTPUT_DIRECTORY [net10.0|net11.0 ...]}"
shift || true
if [ "$#" -gt 0 ]; then
  tfms=("$@")
else
  tfms=("net10.0" "net11.0")
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
manifest="$root/tools/Goo.TextNative/manifest.json"
mkdir -p "$output"
output="$(cd "$output" && pwd)"

work="$(mktemp -d "${TMPDIR:-$output}/goo-text-wasm.XXXXXX")"
trap 'rm -rf "$work"' EXIT

sdk="$(dirname "$(readlink -f "$(command -v dotnet)")")"
curl -fL "$(jq -r .source.harfbuzz.archiveUrl "$manifest")" -o "$work/harfbuzz.tar.xz"
printf '%s  %s\n' "$(jq -r .source.harfbuzz.archiveSha256 "$manifest")" "$work/harfbuzz.tar.xz" | sha256sum -c -
tar -xJf "$work/harfbuzz.tar.xz" -C "$work"
source="$work/harfbuzz-$(jq -r .source.harfbuzz.version "$manifest")"
python3 "$root/tools/Goo.TextNative/add-image-sources.py" --manifest "$manifest" --source-root "$source"

mapfile -t options < <(jq -r '.build.harfbuzzOptions[]' "$manifest")

resolve_emscripten_sdk_pack() {
  local tfm="$1"
  local manifest_file=""
  if [ "$tfm" = "net10.0" ]; then
    manifest_file="$(find "$sdk/sdk-manifests" -path '*/microsoft.net.workload.emscripten.net10/*/WorkloadManifest.json' -type f 2>/dev/null | sort -V | tail -1)"
    if [ -z "$manifest_file" ]; then
      manifest_file="$(find "$sdk/sdk-manifests/10."* -path '*/microsoft.net.workload.emscripten.current/*/WorkloadManifest.json' -type f 2>/dev/null | sort -V | tail -1)"
    fi
  elif [ "$tfm" = "net11.0" ]; then
    manifest_file="$(find "$sdk/sdk-manifests/11."* -path '*/microsoft.net.workload.emscripten.current/*/WorkloadManifest.json' -type f 2>/dev/null | sort -V | tail -1)"
  else
    echo "Unsupported browser-wasm TFM: $tfm" >&2
    return 1
  fi
  if [ -z "$manifest_file" ]; then
    echo "Unable to find Emscripten WorkloadManifest.json for $tfm under $sdk/sdk-manifests" >&2
    return 1
  fi
  jq -er 'first(.packs | to_entries[] | select(.key | contains("Emscripten.Sdk")) | .value["alias-to"]["linux-x64"])' "$manifest_file"
}

for tfm in "${tfms[@]}"; do
  sdk_pack="$(resolve_emscripten_sdk_pack "$tfm")"
  node_pack="${sdk_pack%.Sdk.linux-x64}.Node.linux-x64"
  cache_pack="${sdk_pack%.Sdk.linux-x64}.Cache.linux-x64"

  emscripten="$(find "$sdk/packs/$sdk_pack" -name emcc -type f 2>/dev/null | sort -V | tail -1 || true)"
  node="$(find "$sdk/packs/$node_pack" -name node -type f 2>/dev/null | sort -V | tail -1 || true)"
  sysroot="$(find "$sdk/packs/$cache_pack" -name sysroot -type d 2>/dev/null | sort -V | tail -1 || true)"
  if [ -z "$emscripten" ] || [ -z "$node" ] || [ -z "$sysroot" ]; then
    echo "Missing Emscripten packs for $tfm ($sdk_pack). Run: dotnet workload install wasm-tools wasm-tools-net10 --skip-manifest-update" >&2
    exit 1
  fi

  em_bin="$(dirname "$emscripten")"
  em_root="$(dirname "$em_bin")"
  em_cache="$(dirname "$sysroot")"

  cat > "$work/cross-$tfm.ini" <<EOF
[binaries]
c = 'emcc'
cpp = 'em++'
ar = 'emar'
strip = 'emstrip'
[host_machine]
system = 'emscripten'
cpu_family = 'wasm32'
cpu = 'wasm32'
endian = 'little'
[properties]
needs_exe_wrapper = true
EOF

  (
    export PATH="$em_bin:$PATH"
    export EM_NODE_JS="$node"
    export EM_CACHE="$em_cache"
    export DOTNET_EMSCRIPTEN_NODE_JS="$node"
    export DOTNET_EMSCRIPTEN_LLVM_ROOT="$em_root/bin"
    export DOTNET_EMSCRIPTEN_BINARYEN_ROOT="$em_root"
    CFLAGS='-Oz -g0 -DHB_NO_MT' CXXFLAGS='-Oz -g0 -DHB_NO_MT' meson setup "$work/build-$tfm" "$source" \
      --cross-file "$work/cross-$tfm.ini" --buildtype=minsize --default-library=static --wrap-mode=nodownload "${options[@]}"
    ninja -C "$work/build-$tfm" -t targets all | awk -F: '/hb-gpu-.*\.hh/ {print $1}' | xargs -r ninja -C "$work/build-$tfm"
    ninja -C "$work/build-$tfm" -j8
  )

  mkdir -p "$output/$tfm"
  install -m644 "$work/build-$tfm/src/libharfbuzz.a" "$output/$tfm/goo-harfbuzz.a"
  install -m644 "$work/build-$tfm/src/libharfbuzz-gpu.a" "$output/$tfm/goo-harfbuzz-gpu.a"
  echo "Built browser-wasm text/image archives for $tfm ($sdk_pack)"
done

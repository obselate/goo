#!/usr/bin/env bash
set -euo pipefail

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd -- "$script_dir/../.."
export script_dir
export readback="$PWD/tests/Goo.AsyncReadbackSmoke/bin/Release/net10.0/Goo.AsyncReadbackSmoke.dll"
export package="$PWD/tests/Goo.PackageSmoke/bin/Release/net10.0/Goo.PackageSmoke.dll"
for dll in "$readback" "$package"; do
  [[ -f "$dll" ]] || { printf 'Missing smoke assembly: %s\n' "$dll" >&2; exit 1; }
done

mkdir -p artifacts
run_dir="$(mktemp -d "${RUNNER_TEMP:-$PWD/artifacts}/goo-software-smokes.XXXXXX")"
trap 'rm -rf -- "$run_dir"' EXIT
mkdir -p "$run_dir"/{cache,config,data,tmp,empty-icds}
export run_dir RUNNER_TEMP="$run_dir" TMPDIR="$run_dir/tmp"
export XDG_CACHE_HOME="$run_dir/cache" XDG_CONFIG_HOME="$run_dir/config" XDG_DATA_HOME="$run_dir/data"
export GOO_WAYLAND_COMPOSITOR=kwin SDL_VIDEODRIVER=wayland
export LD_LIBRARY_PATH="$PWD/artifacts/native${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
unset VK_INSTANCE_LAYERS VK_ICD_FILENAMES VK_ADD_DRIVER_FILES

failed=0
VK_DRIVER_FILES="$run_dir/empty-icds" VK_ICD_FILENAMES="$run_dir/empty-icds" \
  "$script_dir/with-headless-wayland.sh" bash -s <<'WORKER' || failed=1
set -euo pipefail
failed=0
run_case() {
  local name="$1" status=0
  shift
  (cd -- "$run_dir"; timeout -k 3s 45s "$@") > "$run_dir/$name.log" 2>&1 || status=$?
  if (( status == 0 )); then
    printf 'PASS %s\n' "$name"
  else
    printf 'FAIL %s (exit %d)\n' "$name" "$status"
    tail -n 30 "$run_dir/$name.log" >&2
    failed=1
  fi
}

for case_name in \
  readback \
  backdrop-blur \
  fragment-correctness \
  batched-ui \
  image-file \
  image-staging \
  image-budget-pressure \
  pixel-edge \
  scrollbar \
  portal-capture \
  non-scaling-stroke \
  svg-corpus
do
  run_case "readback-$case_name" dotnet "$readback" --renderer software --report-software-coverage --case "$case_name"
done
run_case readback-layer-still-image dotnet "$readback" --renderer software --report-software-coverage --case layer-still-image --expect shm

run_case package-desktop dotnet "$package" --renderer software --case desktop --output "$run_dir/printing.pdf"
run_case package-software-fallback dotnet "$package" --case software-renderer
run_case package-renderer-unavailable dotnet "$package" --case renderer-unavailable
run_case package-render-command env GOO_RENDER_OUT="$run_dir/render-command.png" \
  GOO_RENDER_SCENE=registered GOO_RENDER_SIZE=160x48 GOO_RENDER_SCALE=1.5 \
  bash -ec 'dotnet "$package"; python3 "$script_dir/check-render-command.py" "$GOO_RENDER_OUT"'
exit "$failed"
WORKER

"$script_dir/run-linux-renderer-selection-smokes.sh" --builtin-only || failed=1
exit "$failed"

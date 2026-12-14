#!/usr/bin/env bash
set -euo pipefail

dll="tests/Goo.AsyncReadbackTests/bin/Release/net10.0/Goo.AsyncReadbackTests.dll"
hardware=false
builtin_only=false

while (( $# > 0 )); do
  case "$1" in
    --dll)
      dll="${2:?--dll requires a path}"
      shift 2
      ;;
    --hardware)
      hardware=true
      shift
      ;;
    --builtin-only)
      builtin_only=true
      shift
      ;;
    --help|-h)
      printf '%s\n' 'Usage: run-linux-renderer-selection-checks.sh [--dll PATH] [--hardware | --builtin-only]'
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$1" >&2
      exit 2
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

tmp_root="$(mktemp -d "${RUNNER_TEMP:-/tmp}/goo-renderer-selection-checks.XXXXXX")"
trap 'rm -rf -- "$tmp_root"' EXIT
empty_dir="$tmp_root/empty"
mkdir -- "$empty_dir" "$tmp_root"/{cache,config,data}
export XDG_CACHE_HOME="$tmp_root/cache" XDG_CONFIG_HOME="$tmp_root/config" XDG_DATA_HOME="$tmp_root/data"

export SDL_VIDEODRIVER=wayland
export LD_LIBRARY_PATH="$repo_root/artifacts/native${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
unset SDL_VULKAN_LIBRARY LIBGL_ALWAYS_SOFTWARE VK_INSTANCE_LAYERS VK_DRIVER_FILES VK_ICD_FILENAMES VK_ADD_DRIVER_FILES

failed=0
run_case() {
  local case_name="$1" expected="$2" status=0 summary
  local log="$tmp_root/case.log"
  shift 2
  local -a env_vars=()
  local -a cli_args=()
  while (( $# > 0 )); do
    if [[ "$1" == "--" ]]; then
      shift
      cli_args=("$@")
      break
    fi
    env_vars+=("$1")
    shift
  done

  local summary_prefix='renderer-selection:'
  local -a command=(dotnet "$dll")
  if [[ "$expected" == offscreen ]]; then
    summary_prefix='software-offscreen:'
    command+=(--case software-offscreen "${cli_args[@]}")
  else
    command+=(--case renderer-selection --expected "$expected" "${cli_args[@]}")
  fi

  local weston_debug= capture= ready= expect_rgb=31,113,197
  if [[ "$case_name" == failover-automatic && -n "${GOO_RENDERER_FAILOVER_SCREENSHOT:-}" ]]; then
    [[ "${GOO_WAYLAND_COMPOSITOR:-}" == weston ]]
    weston_debug=1
    capture="$GOO_RENDERER_FAILOVER_SCREENSHOT"
    ready=renderer-failover-ready
  elif [[ "$case_name" == handoff-* && -n "${GOO_RENDERER_HANDOFF_CAPTURE_DIR:-}" ]]; then
    weston_debug=handoff
    capture="$GOO_RENDERER_HANDOFF_CAPTURE_DIR/$case_name.png"
    ready=renderer-handoff-after
    if [[ "$case_name" == handoff-transparent ]]; then expect_rgb=100,50,20; fi
    if [[ "$case_name" == handoff-multi ]]; then expect_rgb=31,113,197/71,151,63; fi
  fi
  if [[ -n "$capture" ]]; then
    command+=(--hold)
    command=(bash -euc '
      output="$1"; ready="$2"; expected_rgb="$3"; shift 3
      log="$XDG_RUNTIME_DIR/failover.log"
      "$@" >"$log" 2>&1 &
      app=$!
      cleanup() { kill "$app" 2>/dev/null || true; wait "$app" 2>/dev/null || true; cat "$log"; }
      trap cleanup EXIT
      for (( i=0; i<160; i++ )); do
        grep -q "^$ready:" "$log" && break
        kill -0 "$app"
        sleep 0.05
      done
      grep -q "^$ready:" "$log"
      sleep 0.35
      width=0 height=0 stride=0 format=0
      if [[ "$GOO_WAYLAND_COMPOSITOR" == kwin ]]; then
        screenshot="$XDG_RUNTIME_DIR/workspace.raw"
        read -r width height stride format < <("$GOO_KWIN_SCREENSHOT_CLIENT" "$screenshot")
      else
        (cd "$XDG_RUNTIME_DIR"; timeout 3s weston-screenshooter)
        screenshots=("$XDG_RUNTIME_DIR"/*.png)
        screenshot="${screenshots[0]}"
      fi
      python3 - "$screenshot" "$output" "$expected_rgb" "$GOO_WAYLAND_COMPOSITOR" "$width" "$height" "$stride" "$format" <<'"'"'PY'"'"'
from PIL import Image
import os, sys
from itertools import product
from pathlib import Path

source, output, rgb, compositor = sys.argv[1:5]
width, height, stride, format = map(int, sys.argv[5:])
if width:
    assert format in (4, 5, 6, 16, 17, 18), f"Unsupported KWin screenshot format: {format}"
    raw = "BGRA" if format in (4, 5, 6) else "RGBA"
    image = Image.frombytes("RGBA", (width, height), Path(source).read_bytes(), "raw", raw, stride).convert("RGB")
else:
    image = Image.open(source).convert("RGB")
os.makedirs(os.path.dirname(os.path.abspath(output)), exist_ok=True)
image.save(output)
width = image.width
for color in rgb.split("/"):
    expected = tuple(map(int, color.split(",")))
    nearby = set(product(*(range(value - 1, value + 2) for value in expected)))
    matches = {divmod(i, width) for i, pixel in enumerate(image.getdata()) if pixel in nearby}
    assert len(matches) >= 4096, f"Expected {color} across at least 4096 pixels, found {len(matches)}"
    cy = (min(row for row, _ in matches) + max(row for row, _ in matches)) // 2
    cx = (min(col for _, col in matches) + max(col for _, col in matches)) // 2
    y, x = min(((row, col) for row, col in matches if all((row + dy, col + dx) in matches
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)))),
               key=lambda point: ((point[0] - cy) ** 2 + (point[1] - cx) ** 2, point))
    sample = ",".join(map(str, image.getpixel((x, y))))
    line = f"compositor={compositor} x={x} y={y} rgb={sample} matching-pixels={len(matches)}"
    if expected == (100, 50, 20):
        reference = image.getpixel((8, image.height - 8))
        assert reference == (0, 0, 0), f"Expected black backdrop, found {reference}"
        line += " backdrop=0,0,0"
    print(f"renderer-failover-pixel: {line}")
PY
      wait "$app"
    ' _ "$capture" "$ready" "$expect_rgb" "${command[@]}")
  fi

  GOO_WESTON_SCREENSHOT="$weston_debug" "$script_dir/with-headless-wayland.sh" env "${env_vars[@]}" \
    timeout -k 3s 30s "${command[@]}" >"$log" 2>&1 || status=$?
  summary="$(grep -m 1 "^$summary_prefix" "$log" || true)"
  if [[ "$case_name" == builtin-opaque-alpha ]] \
    && ! grep -Eq 'wl_shm_pool[#@][0-9]+\.create_buffer\(new id wl_buffer[#@][0-9]+, 0, [0-9]+, [0-9]+, [0-9]+, 1\)' "$log"; then
    status=1
  fi
  local pixel
  pixel="$(grep '^renderer-failover-pixel:' "$log" | paste -sd ' ' - || true)"
  if (( status == 0 )) && [[ -n "$summary" ]]; then
    printf 'PASS %s %s%s\n' "$case_name" "$summary" "${pixel:+ $pixel}"
  else
    printf 'FAIL %s %s\n' "$case_name" "${summary:-$summary_prefix no result (exit $status)}"
    cat "$log" >&2
    failed=1
  fi
}

no_driver=("VK_DRIVER_FILES=$empty_dir" "VK_ICD_FILENAMES=$empty_dir")

run_case builtin-by-api software -- --api software --report-software-coverage
run_case builtin-without-driver software "${no_driver[@]}" -- --report-software-coverage
run_case builtin-without-loader software SDL_VULKAN_LIBRARY=/nonexistent/libvulkan.so.1 -- --report-software-coverage
run_case builtin-idle software -- --api software --idle --report-software-coverage
run_case builtin-offscreen offscreen --
run_case builtin-transparent software -- --api software --presentation transparent --report-software-coverage
run_case builtin-opaque-alpha software WAYLAND_DEBUG=client -- --api software --presentation opaque-alpha --report-software-coverage
run_case builtin-undecorated software -- --api software --presentation undecorated --report-software-coverage
run_case builtin-resize software -- --api software --presentation resize --report-software-coverage
run_case builtin-expose software -- --api software --presentation expose --report-software-coverage
if [[ "$builtin_only" == true ]]; then exit "$failed"; fi

run_case vulkan-without-driver unavailable "${no_driver[@]}" -- --api vulkan

if [[ "$hardware" == true ]]; then
  export GOO_WAYLAND_COMPOSITOR="${GOO_WAYLAND_COMPOSITOR:-kwin}"
  if [[ "$GOO_WAYLAND_COMPOSITOR" == weston ]]; then export GOO_WESTON_RENDERER="${GOO_WESTON_RENDERER:-gl}"; fi
  if [[ "$GOO_WAYLAND_COMPOSITOR" == kwin && -n "${GOO_RENDERER_HANDOFF_CAPTURE_DIR:-}" ]]; then
    export GOO_KWIN_SCREENSHOT_CLIENT="$tmp_root/capture-kwin-workspace"
    cc "$script_dir/capture-kwin-workspace.c" -o "$GOO_KWIN_SCREENSHOT_CLIENT" $(pkg-config --cflags --libs gio-unix-2.0)
  fi
  for mode in opaque transparent undecorated multi popup popup-chain popup-dismiss resize idle close-veto; do
    run_case "handoff-$mode" gpu -- --handoff "$mode"
  done
  run_case hardware-first gpu --
  run_case vulkan-by-api gpu -- --api vulkan
  gpu_icds=()
  for icd in /usr/share/vulkan/icd.d/*.json; do
    [[ -f "$icd" ]] || continue
    [[ "$(basename -- "$icd")" == lvp_icd* ]] && continue
    gpu_icds+=("$icd")
  done
  if (( ${#gpu_icds[@]} > 0 )); then
    gpu_icd_list="$(IFS=:; echo "${gpu_icds[*]}")"
    run_case candidate-failure-fallback software "VK_DRIVER_FILES=$gpu_icd_list" "VK_ICD_FILENAMES=$gpu_icd_list" -- --fault candidate
  fi
  run_case software-with-gpu-present software -- --api software
  run_case failover-recover gpu -- --failover recover
  run_case failover-automatic gpu -- --failover automatic
  run_case failover-vulkan gpu -- --failover vulkan --api vulkan
  run_case failover-vulkan-handled gpu -- --failover vulkan-handled --api vulkan
  run_case failover-vulkan-limit gpu -- --failover vulkan-limit --api vulkan
  run_case failover-limit gpu -- --failover limit
  run_case failover-capture gpu -- --failover capture
  run_case failover-capture-recover gpu -- --failover capture-recover --api vulkan
  run_case failover-offscreen gpu -- --failover offscreen
  run_case failover-secondary gpu -- --failover secondary
  run_case failover-startup-device-lost gpu -- --failover startup-device-lost
  run_case failover-startup-oom gpu -- --failover startup-oom
fi
exit "$failed"

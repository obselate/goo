#!/usr/bin/env bash
set -euo pipefail

out=artifacts/software-parity
case "$#" in
  0) ;;
  2) [[ "$1" == --out && -n "$2" ]] || { echo 'Usage: run-software-parity.sh [--out DIR]' >&2; exit 2; }; out="$2" ;;
  *) echo 'Usage: run-software-parity.sh [--out DIR]' >&2; exit 2 ;;
esac
out="$(realpath -m -- "$out")"
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
dll=tests/Goo.SoftwareRendererFixtures/bin/Release/net10.0/Goo.SoftwareRendererFixtures.dll
[[ -f "$dll" ]] || { printf 'Missing fixture assembly: %s\n' "$dll" >&2; exit 1; }
icds=(/usr/share/vulkan/icd.d/lvp_icd*.json)
reference_icd="${VK_DRIVER_FILES:-${icds[0]}}"
[[ -f "$reference_icd" ]] || { printf 'Missing lavapipe ICD manifest: %s\n' "$reference_icd" >&2; exit 1; }
mkdir -p -- "$out"
export GOO_RENDER_THEME=light
export LD_LIBRARY_PATH="$PWD/artifacts/native${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
unset GOO_RENDER_LIST VK_ADD_DRIVER_FILES VK_ICD_FILENAMES

failed=0
scenes=(shapes text images shadows borders paths transforms layers textstyles transformedcontent)

run_parity() {
  local scene="$1" render_size="$2" render_scale="$3" pixel_width="$4" pixel_height="$5" tag="$6"
  local reference="$out/$scene-$tag-vulkan.png"
  local software="$out/$scene-$tag-software.png"
  local log skipped
  if ! log=$(env VK_LOADER_DEBUG=driver "VK_DRIVER_FILES=$reference_icd" \
    "GOO_RENDER_SIZE=$render_size" "GOO_RENDER_SCALE=$render_scale" \
    "GOO_RENDER_SCENE=$scene" "GOO_RENDER_OUT=$reference" dotnet "$dll" --renderer vulkan 2>&1); then
    printf 'FAIL %s (%s) Vulkan render failed\n' "$scene" "$tag"
    printf '%s\n' "$log" >&2
    failed=1
    return
  fi
  if ! grep -Eiq 'Using "[^"]*(llvmpipe|lavapipe)[^"]*" with driver:' <<< "$log"; then
    printf 'FAIL %s (%s) Vulkan reference did not select lavapipe\n' "$scene" "$tag"
    printf '%s\n' "$log" >&2
    failed=1
    return
  fi
  if ! log=$(env VK_DRIVER_FILES=/dev/null \
    "GOO_RENDER_SIZE=$render_size" "GOO_RENDER_SCALE=$render_scale" \
    "GOO_RENDER_SCENE=$scene" "GOO_RENDER_OUT=$software" dotnet "$dll" --renderer software 2>&1); then
    printf 'FAIL %s (%s) software render failed\n' "$scene" "$tag"
    printf '%s\n' "$log" >&2
    failed=1
    return
  fi
  skipped=$(sed -n 's/^\[goo\.software\] skipped=\([0-9][0-9]*\)$/\1/p' <<< "$log")
  python3 - "$scene" "$tag" "$reference" "$software" "$skipped" "$pixel_width" "$pixel_height" <<'PY' || failed=1
import struct
import sys
import zlib
from pathlib import Path

scene, tag, reference, software, skipped, width_s, height_s = sys.argv[1:]
width, height = int(width_s), int(height_s)
row_bytes = width * 4 + 1

def rows(path):
    png = Path(path).read_bytes()
    if png[:8] != b'\x89PNG\r\n\x1a\n':
        raise ValueError('invalid PNG signature')
    offset = 8
    chunks = []
    while offset < len(png):
        length, kind = struct.unpack_from('>I4s', png, offset)
        data = png[offset + 8:offset + 8 + length]
        if kind == b'IHDR' and struct.unpack('>IIBBBBB', data) != (width, height, 8, 6, 0, 0, 0):
            raise ValueError(f'expected noninterlaced {width}x{height} RGBA8')
        if kind == b'IDAT':
            chunks.append(data)
        offset += length + 12
    pixels = zlib.decompress(b''.join(chunks))
    if len(pixels) != row_bytes * height or any(pixels[::row_bytes]):
        raise ValueError('expected unfiltered Goo PNG rows')
    for offset in range(0, len(pixels), row_bytes):
        yield struct.iter_unpack('4B', memoryview(pixels)[offset + 1:offset + row_bytes])

within = maximum = 0
try:
    for a, b in zip(rows(reference), rows(software)):
        for p, q in zip(a, b):
            difference = 0 if p == q else max(abs(r - s) for r, s in zip(p, q))
            maximum = max(maximum, difference)
            within += difference <= 2
except (OSError, ValueError, struct.error, zlib.error) as error:
    print(f'FAIL {scene} ({tag}) comparison failed: {error}')
    sys.exit(1)

total = width * height
passed = within * 1000 >= total * 999 and skipped == '0'
print(f'{"PASS" if passed else "FAIL"} {scene} ({tag}) within_2={within}/{total} ({within / total:.5%}) '
      f'max_difference={maximum} skipped={skipped or "missing"}')
sys.exit(not passed)
PY
}

for scene in "${scenes[@]}"; do
  run_parity "$scene" "1440x900" "1" 1440 900 "1x"
done

hidpi_scenes=(shapes text borders paths shadows layers textstyles transformedcontent)
for scene in "${hidpi_scenes[@]}"; do
  run_parity "$scene" "720x450" "2" 1440 900 "2x"
done

for scene in "${scenes[@]}"; do
  status=0
  log=$(dotnet "$dll" region "$scene" "1440x900" 2>&1) || status=$?
  printf '%s\n' "$log"
  if (( status != 0 )) || ! grep -Fxq "software-region: scene=$scene identical=true threads_identical=true" <<< "$log"; then
    failed=1
  fi
done
exit "$failed"

#!/usr/bin/env bash
# Cross-compile slim Win32/Vulkan/Audio/Dialog/Tray SDL3.dll for win-x64 and win-arm64
# using the pinned llvm-mingw toolchain with zero MinGW/VCRUNTIME DLL dependencies.
set -euo pipefail

arch="${1:?usage: build-sdl-windows.sh x64|arm64 OUTPUT_DLL}"
output="${2:?usage: build-sdl-windows.sh x64|arm64 OUTPUT_DLL}"

case "$arch" in
  x64)
    triple="x86_64-w64-mingw32"
    cmake_processor="AMD64"
    expected_machine=34404 # 0x8664 IMAGE_FILE_MACHINE_AMD64
    ;;
  arm64)
    triple="aarch64-w64-mingw32"
    cmake_processor="ARM64"
    expected_machine=43620 # 0xAA64 IMAGE_FILE_MACHINE_ARM64
    ;;
  *)
    printf 'Unsupported Windows SDL arch: %s (expected x64 or arm64)\n' "$arch" >&2
    exit 1
    ;;
esac

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
sdl_version="3.4.0"
sdl_sha256="082cbf5f429e0d80820f68dc2b507a94d4cc1b4e70817b119bbb8ec6a69584b8"
llvm_mingw_name="llvm-mingw-20261202-ucrt-ubuntu-22.04-x86_64.tar.xz"
llvm_mingw_sha256="a6e2251b0e80035795726afe6b8f5be7c095826ff28434188ce18c4b82f0802b"
docker_image="ubuntu:22.04@sha256:3b06811b2afd352be909dd088a004166d665dc76d38b13eada33522a9d915c6f"

work="$(mktemp -d "${TMPDIR:-/tmp}/goo-sdl-win-${arch}.XXXXXX")"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work/input" "$work/output"

if [[ -f "$root/artifacts/llvm-mingw/$llvm_mingw_name" ]]; then
  cp "$root/artifacts/llvm-mingw/$llvm_mingw_name" "$work/input/$llvm_mingw_name"
else
  curl --fail --location --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 \
    "https://github.com/mstorsjo/llvm-mingw/releases/download/20261202/$llvm_mingw_name" \
    -o "$work/input/$llvm_mingw_name"
fi
printf '%s  %s\n' "$llvm_mingw_sha256" "$work/input/$llvm_mingw_name" | sha256sum --check --status

curl --fail --location --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 \
  "https://github.com/libsdl-org/SDL/releases/download/release-${sdl_version}/SDL3-${sdl_version}.tar.gz" \
  -o "$work/input/SDL3.tar.gz"
printf '%s  %s\n' "$sdl_sha256" "$work/input/SDL3.tar.gz" | sha256sum --check --status

cp "$root/.github/patches/sdl/event-wakeup-race.patch" "$work/input/event-wakeup-race.patch"

docker run --rm \
  --mount "type=bind,src=$work/input,dst=/input,readonly" \
  --mount "type=bind,src=$work/output,dst=/output" \
  -e "TRIPLE=$triple" \
  -e "CMAKE_PROCESSOR=$cmake_processor" \
  -e "LLVM_MINGW_NAME=$llvm_mingw_name" \
  "$docker_image" \
  bash -lc '
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends cmake ninja-build patch xz-utils >/dev/null
mkdir -p /opt/llvm-mingw /build/src
tar -xJf "/input/$LLVM_MINGW_NAME" -C /opt/llvm-mingw --strip-components=1
export PATH="/opt/llvm-mingw/bin:$PATH"
tar -xzf /input/SDL3.tar.gz -C /build/src --strip-components=1
patch -d /build/src -p1 --fuzz=0 < /input/event-wakeup-race.patch

cat > /build/toolchain.cmake <<EOF
set(CMAKE_SYSTEM_NAME Windows)
set(CMAKE_SYSTEM_PROCESSOR ${CMAKE_PROCESSOR})
set(CMAKE_C_COMPILER /opt/llvm-mingw/bin/${TRIPLE}-clang)
set(CMAKE_CXX_COMPILER /opt/llvm-mingw/bin/${TRIPLE}-clang++)
set(CMAKE_RC_COMPILER /opt/llvm-mingw/bin/${TRIPLE}-windres)
set(CMAKE_FIND_ROOT_PATH /opt/llvm-mingw/${TRIPLE})
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY ONLY)
set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE ONLY)
EOF

cmake -S /build/src -B /build/out -G Ninja \
  -DCMAKE_TOOLCHAIN_FILE=/build/toolchain.cmake \
  -DCMAKE_BUILD_TYPE=MinSizeRel \
  -DCMAKE_C_FLAGS_MINSIZEREL="-Os -DNDEBUG -ffunction-sections -fdata-sections" \
  -DCMAKE_SHARED_LINKER_FLAGS="-Wl,--gc-sections -s" \
  -DSDL_SHARED=ON \
  -DSDL_STATIC=OFF \
  -DSDL_LIBC=OFF \
  -DSDL_VIDEO=ON \
  -DSDL_AUDIO=ON \
  -DSDL_WASAPI=ON \
  -DSDL_DUMMYAUDIO=ON \
  -DSDL_DISKAUDIO=OFF \
  -DSDL_EVENTS=ON \
  -DSDL_DIALOG=ON \
  -DSDL_TRAY=ON \
  -DSDL_VULKAN=ON \
  -DSDL_RENDER=OFF \
  -DSDL_GPU=OFF \
  -DSDL_OPENGL=OFF \
  -DSDL_OPENGLES=OFF \
  -DSDL_DIRECTX=OFF \
  -DSDL_JOYSTICK=OFF \
  -DSDL_HAPTIC=OFF \
  -DSDL_HIDAPI=OFF \
  -DSDL_SENSOR=OFF \
  -DSDL_CAMERA=OFF \
  -DSDL_POWER=OFF \
  -DSDL_OFFSCREEN=OFF \
  -DSDL_DUMMYVIDEO=OFF \
  -DSDL_TEST_LIBRARY=OFF \
  -DSDL_TESTS=OFF \
  -DSDL_EXAMPLES=OFF

cmake --build /build/out -j"$(nproc)"
cp /build/out/SDL3.dll /output/SDL3.dll
'

python3 - "$work/output/SDL3.dll" "$expected_machine" "$root/Goo/Platform/Sdl/Bindings/Sdl3Native.gs" <<'PY'
import re, struct, sys
from pathlib import Path

dll_path = Path(sys.argv[1])
expected_machine = int(sys.argv[2])
bindings_text = Path(sys.argv[3]).read_text(encoding="utf-8")
required_exports = sorted(set(re.findall(r'EntryPoint:\s*"(SDL_[^"]+)"', bindings_text)))

data = dll_path.read_bytes()
pe = struct.unpack_from("<I", data, 0x3C)[0]
assert data[pe:pe+4] == b"PE\0\0", "Not a PE binary"
machine = struct.unpack_from("<H", data, pe + 4)[0]
assert machine == expected_machine, f"Unexpected PE machine {hex(machine)} != {hex(expected_machine)}"
num_sec = struct.unpack_from("<H", data, pe + 6)[0]
opt_size = struct.unpack_from("<H", data, pe + 20)[0]
opt = pe + 24
exp_rva, _ = struct.unpack_from("<II", data, opt + 112)
imp_rva, _ = struct.unpack_from("<II", data, opt + 112 + 8)
secs = []
for i in range(num_sec):
    s = opt + opt_size + i * 40
    vsize, vrva, rsize, roff = struct.unpack_from("<IIII", data, s + 8)
    secs.append((vrva, max(vsize, rsize), roff))
def r2o(rva):
    for vrva, sz, roff in secs:
        if vrva <= rva < vrva + sz:
            return roff + (rva - vrva)
    raise ValueError(f"RVA not in sections: {hex(rva)}")

imports = []
off = r2o(imp_rva)
while True:
    ilt, ts, fc, name_rva, iat = struct.unpack_from("<IIIII", data, off)
    if not (ilt or name_rva or iat):
        break
    noff = r2o(name_rva)
    imports.append(data[noff:data.index(b"\x00", noff)].decode("ascii"))
    off += 20

forbidden = ("vcruntime", "msvcp", "libstdc++", "libgcc", "libssp", "libunwind", "winpthread", "msvcrt")
for imp in imports:
    low = imp.lower()
    for bad in forbidden:
        assert bad not in low, f"Forbidden runtime DLL import: {imp}"

eoff = r2o(exp_rva)
num_names, _, names_rva = struct.unpack_from("<III", data, eoff + 24)
names_off = r2o(names_rva)
exports = set()
for i in range(num_names):
    nrva = struct.unpack_from("<I", data, names_off + i * 4)[0]
    noff = r2o(nrva)
    exports.add(data[noff:data.index(b"\x00", noff)].decode("ascii"))

missing = [sym for sym in required_exports if sym not in exports]
assert not missing, f"SDL3.dll missing required exports: {missing}"
print(f"Verified {dll_path.name}: {len(data)} bytes, machine={hex(machine)}, exports={len(exports)}, imports={sorted(imports)}")
PY

install -D -m 0644 "$work/output/SDL3.dll" "$output"
printf 'Built %s (%s bytes)\n' "$output" "$(stat -c %s "$output")"

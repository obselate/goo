#!/usr/bin/env bash
# Reproduce the optional AccessKit Windows x64 and arm64 payloads without VCRUNTIME140.dll.
set -euo pipefail

accesskit_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
accesskit_work="$accesskit_root/artifacts/accesskit-win-build"
llvm_mingw_archive="$accesskit_work/llvm-mingw-20261202-ucrt-ubuntu-22.04-x86_64.tar.xz"
llvm_mingw_sha256=a6e2251b0e80035795726afe6b8f5be7c095826ff28434188ce18c4b82f0802b
mkdir -p "$accesskit_work/output"

curl --fail --location --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 \
  https://github.com/AccessKit/accesskit-c/archive/refs/tags/0.23.0.tar.gz \
  -o "$accesskit_work/source.tar.gz"
printf '%s  %s\n' ee989c2b98bdd201ce026237214c98c39b2f6e40182b6df311a193780e63d075 "$accesskit_work/source.tar.gz" | sha256sum --check

if [[ -f "$accesskit_root/artifacts/llvm-mingw/llvm-mingw-20261202-ucrt-ubuntu-22.04-x86_64.tar.xz" ]]; then
  cp "$accesskit_root/artifacts/llvm-mingw/llvm-mingw-20261202-ucrt-ubuntu-22.04-x86_64.tar.xz" "$llvm_mingw_archive"
elif [[ ! -f "$llvm_mingw_archive" ]]; then
  curl --fail --location --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 \
    https://github.com/mstorsjo/llvm-mingw/releases/download/20261202/llvm-mingw-20261202-ucrt-ubuntu-22.04-x86_64.tar.xz \
    -o "$llvm_mingw_archive"
fi
printf '%s  %s\n' "$llvm_mingw_sha256" "$llvm_mingw_archive" | sha256sum --check

docker run --rm --name goo-accesskit-win-build \
  --mount "type=bind,src=$accesskit_work,dst=/input,readonly" \
  --mount "type=bind,src=$accesskit_work/output,dst=/output" \
  ubuntu:22.04@sha256:3b06811b2afd352be909dd088a004166d665dc76d38b13eada33522a9d915c6f \
  bash -lc '
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq --no-install-recommends build-essential curl ca-certificates xz-utils python3 >/dev/null
mkdir -p /opt/llvm-mingw
tar -xJf /input/llvm-mingw-20261202-ucrt-ubuntu-22.04-x86_64.tar.xz -C /opt/llvm-mingw --strip-components=1
export PATH="/opt/llvm-mingw/bin:/root/.cargo/bin:$PATH"
curl --proto "=https" --tlsv1.2 -fsS --retry 5 --retry-connrefused --retry-delay 2 \
  https://static.rust-lang.org/rustup/archive/1.28.2/x86_64-unknown-linux-gnu/rustup-init -o /tmp/rustup-init
printf "%s  %s\n" 20a06e644b0d9bd2fbdbfd52d42540bdde820ea7df86e92e533c073da0cdd43c /tmp/rustup-init | sha256sum --check
chmod +x /tmp/rustup-init
/tmp/rustup-init -y --profile minimal --default-toolchain 1.98.0
rustup target add x86_64-pc-windows-gnullvm aarch64-pc-windows-gnullvm
mkdir -p /build
tar -xzf /input/source.tar.gz -C /build --strip-components=1
cd /build
cargo fetch --locked
export CARGO_TARGET_X86_64_PC_WINDOWS_GNULLVM_LINKER=x86_64-w64-mingw32-clang
export CARGO_TARGET_AARCH64_PC_WINDOWS_GNULLVM_LINKER=aarch64-w64-mingw32-clang
rm -f /opt/llvm-mingw/*/lib/libunwind.dll.a
export RUSTFLAGS="-C strip=symbols"
cargo build --release --locked --target x86_64-pc-windows-gnullvm
cargo build --release --locked --target aarch64-pc-windows-gnullvm
mkdir -p /output/win-x64 /output/win-arm64
cp target/x86_64-pc-windows-gnullvm/release/accesskit.dll /output/win-x64/goo-accesskit-0.23.dll
cp target/aarch64-pc-windows-gnullvm/release/accesskit.dll /output/win-arm64/goo-accesskit-0.23.dll
'

python3 - "$accesskit_root/Goo/Accessibility/Native/AccessKitNative.gs" \
  "$accesskit_work/output/win-x64/goo-accesskit-0.23.dll" \
  "$accesskit_work/output/win-arm64/goo-accesskit-0.23.dll" <<'PY'
import re, struct, sys
from pathlib import Path

text = Path(sys.argv[1]).read_text(encoding="utf-8")
required = [
    m.group(1)
    for m in re.finditer(r'EntryPoint:\s*"([^"]+)"', text)
    if not m.group(1).startswith(("accesskit_unix_", "accesskit_macos_"))
]

def inspect_pe(path):
    data = Path(path).read_bytes()
    pe = struct.unpack_from("<I", data, 0x3C)[0]
    mach = struct.unpack_from("<H", data, pe + 4)[0]
    num_sec = struct.unpack_from("<H", data, pe + 6)[0]
    opt_size = struct.unpack_from("<H", data, pe + 20)[0]
    opt = pe + 24
    exp_rva, exp_sz = struct.unpack_from("<II", data, opt + 112)
    imp_rva, imp_sz = struct.unpack_from("<II", data, opt + 112 + 8)
    secs = []
    for i in range(num_sec):
        s = opt + opt_size + i * 40
        vsize, vrva, rsize, roff = struct.unpack_from("<IIII", data, s + 8)
        secs.append((vrva, max(vsize, rsize), roff))
    def r2o(rva):
        for vrva, sz, roff in secs:
            if vrva <= rva < vrva + sz:
                return roff + (rva - vrva)
        raise ValueError(hex(rva))
    imports = []
    off = r2o(imp_rva)
    while True:
        ilt, ts, fc, name_rva, iat = struct.unpack_from("<IIIII", data, off)
        if not (ilt or name_rva or iat):
            break
        noff = r2o(name_rva)
        imports.append(data[noff:data.index(b"\x00", noff)].decode("ascii"))
        off += 20
    exports = set()
    eoff = r2o(exp_rva)
    num_names = struct.unpack_from("<I", data, eoff + 24)[0]
    names_rva = struct.unpack_from("<I", data, eoff + 32)[0]
    names_off = r2o(names_rva)
    for i in range(num_names):
        nrva = struct.unpack_from("<I", data, names_off + i * 4)[0]
        noff = r2o(nrva)
        exports.add(data[noff:data.index(b"\x00", noff)].decode("ascii"))
    return mach, sorted(imports), exports

for expected_mach, path in ((0x8664, sys.argv[2]), (0xAA64, sys.argv[3])):
    mach, imports, exports = inspect_pe(path)
    assert mach == expected_mach, f"{path}: unexpected machine 0x{mach:04x}"
    for imp in imports:
        low = imp.lower()
        for bad in ("vcruntime", "msvcp", "libgcc", "libstdc++", "libunwind", "winpthread"):
            assert bad not in low, f"{path}: forbidden import {imp}"
    missing = [sym for sym in required if sym not in exports]
    assert not missing, f"{path}: missing exports {missing}"
    print(f"{Path(path).parent.name}: machine=0x{mach:04x} imports={imports} exports={len(exports)} OK")
PY

mkdir -p "$accesskit_root/Goo.Accessibility/Runtime/win-x64" "$accesskit_root/Goo.Accessibility/Runtime/win-arm64"
cp "$accesskit_work/output/win-x64/goo-accesskit-0.23.dll" "$accesskit_root/Goo.Accessibility/Runtime/win-x64/goo-accesskit-0.23.dll"
cp "$accesskit_work/output/win-arm64/goo-accesskit-0.23.dll" "$accesskit_root/Goo.Accessibility/Runtime/win-arm64/goo-accesskit-0.23.dll"

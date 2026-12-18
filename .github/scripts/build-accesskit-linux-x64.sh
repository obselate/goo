#!/usr/bin/env bash
# Reproduce the optional AccessKit Linux x64 or arm64 payload on Goo's glibc 2.27 baseline.
set -euo pipefail
target_rid="${1:-linux-x64}"
if [[ "$target_rid" != "linux-x64" && "$target_rid" != "linux-arm64" ]]; then
  printf 'Unsupported AccessKit Linux RID: %s (expected linux-x64 or linux-arm64)\n' "$target_rid" >&2
  exit 1
fi
accesskit_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
accesskit_work="$accesskit_root/artifacts/accesskit-build-$target_rid"
mkdir -p "$accesskit_work"
curl --fail --location --silent --show-error --retry 5 --retry-all-errors --retry-delay 2 https://github.com/AccessKit/accesskit-c/archive/refs/tags/0.23.0.tar.gz -o "$accesskit_work/source.tar.gz"
printf '%s  %s\n' ee989c2b98bdd201ce026237214c98c39b2f6e40182b6df311a193780e63d075 "$accesskit_work/source.tar.gz" | sha256sum --check
mkdir -p "$accesskit_work/output"
cp "$accesskit_root/.github/patches/accesskit/atspi-cache-signal-arguments.patch" "$accesskit_work/atspi-cache-signal-arguments.patch"
cp "$accesskit_root/.github/patches/accesskit/atspi-relations-states-level.patch" "$accesskit_work/atspi-relations-states-level.patch"

host_arch="$(uname -m)"
if [[ "$host_arch" == "aarch64" && "$target_rid" == "linux-arm64" ]]; then
  docker_image="ubuntu:18.04@sha256:f97a5103cca28097326814718e711c9c41b54853c26959d73495e40b1dd608f2"
  rustup_arch="aarch64-unknown-linux-gnu"
  rustup_sha256="e3853c5a252fca15252d07cb23a1bdd9377a8c6f3efa01531109281ae47f841c"
  cross_arm64="0"
else
  docker_image="ubuntu:18.04@sha256:dca176c9663a7ba4c1f0e710986f5a25e672842963d95b960191e2d9f7185ebe"
  rustup_arch="x86_64-unknown-linux-gnu"
  rustup_sha256="20a06e644b0d9bd2fbdbfd52d42540bdde820ea7df86e92e533c073da0cdd43c"
  if [[ "$target_rid" == "linux-arm64" ]]; then
    cross_arm64="1"
  else
    cross_arm64="0"
  fi
fi

docker run --rm --name "goo-accesskit-build-$target_rid" \
  --mount "type=bind,src=$accesskit_work,dst=/input,readonly" \
  --mount "type=bind,src=$accesskit_work/output,dst=/output" \
  -e "RUSTUP_ARCH=$rustup_arch" \
  -e "RUSTUP_SHA256=$rustup_sha256" \
  -e "CROSS_ARM64=$cross_arm64" \
  "$docker_image" bash -c '
set -euo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
extra_pkgs=""
if [[ "$CROSS_ARM64" == "1" ]]; then
  extra_pkgs="gcc-aarch64-linux-gnu libc6-dev-arm64-cross"
fi
apt-get install -y -qq --no-install-recommends build-essential curl ca-certificates pkg-config $extra_pkgs
curl --proto "=https" --tlsv1.2 -fsS --retry 5 --retry-connrefused --retry-delay 2 "https://static.rust-lang.org/rustup/archive/1.28.2/$RUSTUP_ARCH/rustup-init" -o /tmp/rustup-init
printf "%s  %s\n" "$RUSTUP_SHA256" /tmp/rustup-init | sha256sum --check
chmod +x /tmp/rustup-init
/tmp/rustup-init -y --profile minimal --default-toolchain 1.98.0
export PATH="/root/.cargo/bin:$PATH"
mkdir /build
tar -xzf /input/source.tar.gz -C /build --strip-components=1
cd /build
cargo fetch --locked
accesskit_dependency=$(find /root/.cargo/registry/src -maxdepth 2 -type d -name accesskit_unix-0.23.0)
test -n "$accesskit_dependency"
patch --directory="$accesskit_dependency" -p1 < /input/atspi-cache-signal-arguments.patch
atspi_dependency=$(find /root/.cargo/registry/src -maxdepth 2 -type d -name accesskit_atspi_common-0.20.0)
test -n "$atspi_dependency"
patch --directory="$atspi_dependency" -p1 < /input/atspi-relations-states-level.patch
if [[ "$CROSS_ARM64" == "1" ]]; then
  rustup target add aarch64-unknown-linux-gnu
  export CARGO_TARGET_AARCH64_UNKNOWN_LINUX_GNU_LINKER=aarch64-linux-gnu-gcc
  export CC_aarch64_unknown_linux_gnu=aarch64-linux-gnu-gcc
  cargo build --release --locked --target aarch64-unknown-linux-gnu
  cp target/aarch64-unknown-linux-gnu/release/libaccesskit.so /output/
  aarch64-linux-gnu-strip --strip-unneeded /output/libaccesskit.so
else
  cargo build --release --locked
  cp target/release/libaccesskit.so /output/
  strip --strip-unneeded /output/libaccesskit.so
fi
rustc --version > /output/toolchain.txt
ldd --version > /output/glibc.txt
'
mkdir -p "$accesskit_root/Goo.Accessibility/Runtime/$target_rid"
cp "$accesskit_work/output/libaccesskit.so" "$accesskit_root/Goo.Accessibility/Runtime/$target_rid/libgoo-accesskit-0.23.so"

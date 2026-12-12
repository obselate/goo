#!/usr/bin/env bash
set -euo pipefail

output="${1:?usage: build-sdl-linux-x64.sh OUTPUT_PATH [STATIC_OUTPUT_PATH]}"
static_output="${2:-}"
static_enabled=OFF
[[ -z "$static_output" ]] || static_enabled=ON
version="3.4.0"
sha256="082cbf5f429e0d80820f68dc2b507a94d4cc1b4e70817b119bbb8ec6a69584b8"
cmake_version="3.31.8"
host_arch="$(uname -m)"
if [[ "$host_arch" == "aarch64" ]]; then
  cmake_arch="aarch64"
  cmake_sha256="609735983e3bdf24b6ab379d918458d64196fe72b98226f62dd5e9fe7b2997cc"
  multiarch_triplet="aarch64-linux-gnu"
else
  cmake_arch="x86_64"
  cmake_sha256="630615d8e98ac33eba7fbe472626dff5c899c85af3c024585ae109166a6909d0"
  multiarch_triplet="x86_64-linux-gnu"
fi
wayland_version="1.18.0"
wayland_sha256="4675a79f091020817a98fd0484e7208c8762242266967f55a67776936c2e294d"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
for command_name in curl meson ninja patch pkg-config python3 readelf sha256sum tar; do
  command -v "$command_name" >/dev/null || {
    printf 'required command missing: %s\n' "$command_name" >&2
    exit 1
  }
done

curl -fsSL --retry 5 --retry-connrefused --retry-delay 2 \
  "https://github.com/Kitware/CMake/releases/download/v${cmake_version}/cmake-${cmake_version}-linux-${cmake_arch}.tar.gz" \
  -o "$work/cmake.tar.gz"
printf '%s  %s\n' "$cmake_sha256" "$work/cmake.tar.gz" | sha256sum -c -
mkdir "$work/cmake"
tar -xzf "$work/cmake.tar.gz" -C "$work/cmake" --strip-components=1
cmake="$work/cmake/bin/cmake"

curl -fsSL --retry 5 --retry-connrefused --retry-delay 2 \
  "https://wayland.freedesktop.org/releases/wayland-${wayland_version}.tar.xz" \
  -o "$work/wayland.tar.xz"
printf '%s  %s\n' "$wayland_sha256" "$work/wayland.tar.xz" | sha256sum -c -
mkdir "$work/wayland-src"
tar -xJf "$work/wayland.tar.xz" -C "$work/wayland-src" --strip-components=1
meson setup "$work/wayland-build" "$work/wayland-src" \
  --prefix="$work/wayland-install" \
  -Ddocumentation=false \
  -Ddtd_validation=false
ninja -C "$work/wayland-build" install
export PATH="$work/wayland-install/bin:$PATH"
export PKG_CONFIG_PATH="$work/wayland-install/lib/${multiarch_triplet}/pkgconfig:$work/wayland-install/lib/pkgconfig${PKG_CONFIG_PATH:+:$PKG_CONFIG_PATH}"

curl -fsSL --retry 5 --retry-connrefused --retry-delay 2 "https://github.com/libsdl-org/SDL/releases/download/release-${version}/SDL3-${version}.tar.gz" \
  -o "$work/SDL3.tar.gz"
printf '%s  %s\n' "$sha256" "$work/SDL3.tar.gz" | sha256sum -c -
mkdir "$work/src"
tar -xzf "$work/SDL3.tar.gz" -C "$work/src" --strip-components=1
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/event-wakeup-race.patch"
python3 "$(dirname "$0")/../../tests/NativeWindow/test_sdl_wakeup.py" "$work/src"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-wakeup-pipe.patch"
python3 "$(dirname "$0")/../../tests/NativeWindow/test_sdl_wakeup_pipe.py" "$work/src"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-window-interactions.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-drop-mime-priority.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-no-pointer-cursor.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-data-transfer.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-disconnect.patch"
python3 "$(dirname "$0")/../../tests/NativeWindow/test_sdl_drop.py" "$work/src"
python3 "$(dirname "$0")/../../tests/NativeWindow/test_sdl_no_pointer.py" "$work/src"
python3 "$(dirname "$0")/../../tests/NativeWindow/test_sdl_disconnect.py" "$work/src"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/portal-dialog-lifetime.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-foreign-parent.patch"
printf '%s  %s\n' \
  "5cac7e4f15540477490ea3903e374a1d3f959c70ffed1c2c15ec2ab695c69dd2" \
  "$(dirname "$0")/../patches/sdl/wayland-popup-grab.patch" | sha256sum -c -
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-popup-grab.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/static-no-dynapi.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-secondary-startup.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-activation-token.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-clipboard-replacement.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-selection-serial.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-resize-border.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-vulkan-frame.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-begin-interaction.patch"
patch -d "$work/src" -p1 --fuzz=0 < \
  "$(dirname "$0")/../patches/sdl/wayland-session-lock.patch"
python3 "$(dirname "$0")/../../tests/NativeWindow/test_sdl_wayland.py" "$work/src"

# SDL vendors protocols newer than the baseline wayland-scanner schema.
find "$work/src/wayland-protocols" -type f -name '*.xml' \
  -exec sed -i 's/ deprecated-since="[^"]*"//g' {} +

"$cmake" -S "$work/src" -B "$work/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_C_FLAGS_RELEASE=-Os \
  -DCMAKE_POSITION_INDEPENDENT_CODE=ON \
  -DCMAKE_INSTALL_PREFIX="$work/install" \
  -DSDL_AUDIO=ON \
  -DSDL_ALSA=ON \
  -DSDL_ALSA_SHARED=ON \
  -DSDL_PULSEAUDIO=ON \
  -DSDL_PULSEAUDIO_SHARED=ON \
  -DSDL_CAMERA=OFF \
  -DSDL_DIALOG=ON \
  -DSDL_GPU=OFF \
  -DSDL_HAPTIC=OFF \
  -DSDL_HIDAPI=OFF \
  -DSDL_JOYSTICK=OFF \
  -DSDL_KMSDRM=OFF \
  -DSDL_OPENGL=OFF \
  -DSDL_OPENGLES=OFF \
  -DSDL_POWER=OFF \
  -DSDL_RENDER=OFF \
  -DSDL_SENSOR=OFF \
  -DSDL_SHARED=ON \
  -DSDL_STATIC="$static_enabled" \
  -DSDL_TEST_LIBRARY=OFF \
  -DSDL_TRAY=ON \
  -DSDL_VULKAN=ON \
  -DSDL_WAYLAND=ON \
  -DSDL_X11=OFF
"$cmake" --build "$work/build"
"$cmake" --install "$work/build" --strip
LD_LIBRARY_PATH="$work/install/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" python3 "$(dirname "$0")/../../tests/NativeWindow/test_sdl_popup_handlers.py" "$work/src" "$work/install/lib/libSDL3.so"

candidate="$(readlink -f "$work/install/lib/libSDL3.so")"
for symbol in Goo_ShowPortalFileDialog Goo_CancelFileDialog Goo_GetDataTransferCapabilities Goo_StartDataDrag Goo_CancelDataDrag Goo_SetDataDropCallback Goo_ReceiveDataDrop Goo_FinishDataDrop Goo_SetForeignParent Goo_ConfigurePopup Goo_SetWindowResizeBorder Goo_WaylandVulkanGeometryVersion Goo_WaylandVulkanFrameReady Goo_PrepareWaylandVulkanFrame Goo_FinishWaylandVulkanFrame Goo_BeginWindowInteraction Goo_GetWaylandKeyboardLayoutName; do
  if ! readelf --dyn-syms --wide "$candidate" | grep " $symbol@@" >/dev/null; then
    printf 'libSDL3.so is missing the Goo bridge export: %s\n' "$symbol" >&2
    exit 1
  fi
done
max_glibc="$(readelf --version-info "$candidate" | grep -o 'GLIBC_[0-9.]*' | sort -Vu | tail -1 | cut -d_ -f2)"
if [[ "$(printf '%s\n' 2.27 "$max_glibc" | sort -V | tail -1)" != "2.27" ]]; then
  printf 'libSDL3.so requires glibc %s; maximum allowed is 2.27\n' "$max_glibc" >&2
  exit 1
fi
install -D -m 0644 "$candidate" "$output"
if [[ -n "$static_output" ]]; then
  install -D -m 0644 "$work/install/lib/libSDL3.a" "$static_output"
fi
printf 'Built %s (%s bytes, GLIBC <= %s)\n' \
  "$output" "$(stat -c %s "$output")" "$max_glibc"

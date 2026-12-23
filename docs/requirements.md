# Requirements

## Minimum versions

| Platform | Architectures | Minimum |
| --- | --- | --- |
| Windows | x64, ARM64 | Windows 10 version 1607. Tested only on Windows 11 so far. |
| Linux | x64, ARM64 | glibc 2.27, a Wayland 1.18 session, and a TrueType or OpenType sans-serif font. X11 and XWayland are not supported. |
| macOS | ARM64, x64 | macOS 13 |
| Android | ARM64, 32-bit ARM, x64 | Android 13 (API 33) |
| Browser | WebAssembly | Chrome or Edge 113, Safari 26, or Firefox 141 for WebGPU |

These are Goo's own minimums. Microsoft may support .NET only on newer versions. See its lists for [.NET 10](https://github.com/dotnet/core/blob/main/release-notes/10.0/supported-os.md) and [.NET 11](https://github.com/dotnet/core/blob/main/release-notes/11.0/supported-os.md).

## Graphics

Goo draws with Vulkan 1.3 on Windows, Linux, and Android, Metal on macOS, and WebGPU in browsers. Without them it uses the [built-in CPU renderer](shipping.md#built-in-software-renderer), which draws everything except custom shaders.

## Build tools

Building an app needs .NET SDK 10.0.404 or newer. List the installed versions with `dotnet --list-sdks`.

## Custom shaders

Only projects with custom `.slang` files need Slang `2026.16`, and only to build:

| Platform | Slang 2026.16 |
| --- | --- |
| Windows x64 | [Download `.zip`](https://github.com/shader-slang/slang/releases/download/v2026.16/slang-2026.16-windows-x86_64.zip) |
| Linux x64 | [Download `.tar.gz`](https://github.com/shader-slang/slang/releases/download/v2026.16/slang-2026.16-linux-x86_64-glibc-2.27.tar.gz) |
| Linux ARM64 | [Download `.tar.gz`](https://github.com/shader-slang/slang/releases/download/v2026.16/slang-2026.16-linux-aarch64-glibc-2.28.tar.gz) |
| macOS ARM64 | [Download `.tar.gz`](https://github.com/shader-slang/slang/releases/download/v2026.16/slang-2026.16-macos-aarch64.tar.gz) |

Set `SLANG_SDK` to the extracted folder or put `slangc` on `PATH`. The build also runs `spirv-val` (from `VULKAN_SDK`) and `naga` (from `NAGA_SDK`) when they are present.

## Linux packages

These commands install the runtime libraries, a font, and the Mesa Vulkan driver for AMD and Intel GPUs. For NVIDIA, install your distribution's NVIDIA driver instead of the Mesa one. None of them installs a Wayland desktop.

### Arch Linux

```sh
sudo pacman -S vulkan-icd-loader wayland libxkbcommon fontconfig ttf-dejavu vulkan-radeon
```

For Intel, use `vulkan-intel` instead of `vulkan-radeon`.

### Debian and Ubuntu

```sh
sudo apt install libvulkan1 mesa-vulkan-drivers libwayland-client0 libwayland-cursor0 libwayland-egl1 libxkbcommon0 fontconfig fonts-dejavu-core
```

### Fedora

```sh
sudo dnf install vulkan-loader mesa-vulkan-drivers wayland-libs libxkbcommon fontconfig dejavu-sans-fonts
```

## Linux checks

Run these in a terminal inside the Wayland session. `wayland-info` and `vulkaninfo` are optional packages that Goo does not need.

```sh
getconf GNU_LIBC_VERSION
printf 'XDG_SESSION_TYPE=%s\nWAYLAND_DISPLAY=%s\nXDG_RUNTIME_DIR=%s\n' "$XDG_SESSION_TYPE" "$WAYLAND_DISPLAY" "$XDG_RUNTIME_DIR"
test -S "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY" && printf 'Wayland socket exists\n'
wayland-info
fc-match -f '%{family}\n%{file}\n' sans-serif
env -u DISPLAY vulkaninfo --summary
env -u DISPLAY vulkaninfo | grep -E 'apiVersion|timelineSemaphore|synchronization2|dynamicRendering'
```

| Check | Expected result |
| --- | --- |
| C library | At least the version in [minimum versions](#minimum-versions). |
| Session and socket | `XDG_SESSION_TYPE=wayland`, a display and runtime directory, and `Wayland socket exists`. |
| Compositor | A report that lists `wl_compositor`, `xdg_wm_base`, and `wl_output`. |
| Font | A sans-serif family and the path of an existing `.ttf` or `.otf` file. |
| Vulkan | `apiVersion` 1.3 or newer and the three features `true` for the device, not only the loader. |

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| No window, or the Wayland connection fails | Run the app in the signed-in Wayland session. Remote shells and containers need access to the compositor. |
| The Vulkan loader, device, or a feature is missing | Update the GPU driver. Virtual machines and old GPUs can lack required features. |
| `No Vulkan text font file could be resolved` | Install a TrueType or OpenType sans-serif font, or register one with `FontSource`. |
| A native `.dll`, `.so`, or `.dylib` is missing | Check the runtime identifier, and ship the whole publish output. |
| An asset is missing after publish | Follow [asset copying and lookup](shipping.md#optional-assets). |

In a bug report, include the package versions, `dotnet --info`, the GPU and driver, the session type, the launch command, and the full error output. Remove private data first.

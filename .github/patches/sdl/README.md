# Goo SDL 3.4.22 patches

```sh
.github/scripts/build-sdl-linux-x64.sh /absolute/path/to/libSDL3.so
dotnet build path/to/App.gsproj -c Release \
  -p:GooLinuxSdlPath=/absolute/path/to/libSDL3.so
```

```sh
.github/scripts/build-sdl-macos.sh --rid osx-arm64 --output /absolute/path/to/libSDL3.dylib
dotnet build path/to/App.gsproj -c Release \
  -p:GooMacOsArm64NativeRoot=/absolute/path/to/osx-arm64
```

The build scripts apply these patches to checksum-pinned SDL `3.4.22` with `--fuzz=0`. Review backports when upgrading SDL. Linux release payloads use the Ubuntu 18.04 environment and glibc 2.27 baseline, and macOS release payloads target `osx-arm64` and `osx-x64` with deployment target `13.0` and Direct Metal (`-DSDL_METAL=ON -DSDL_VULKAN=OFF`). A newer-host build is for local checks only. System SDL does not include Goo's patches. Windows payloads use stock SDL `3.4.22` without patches.

## Linux Wayland patches

| Patch | Purpose | Check |
| --- | --- | --- |
| `wayland-wakeup-pipe.patch` | Wake blocked display reads and flushes with a local pipe | `test_sdl_wakeup_pipe.py` |
| `wayland-window-interactions.patch` | Custom-titlebar maximize/restore and resize exposure | `test_sdl_wayland.py` |
| `wayland-drop-mime-priority.patch` | Prefer file URI and portal transfers to text fallback | `test_sdl_drop.py` |
| `wayland-data-transfer.patch` | MIME drag sources and owned drop captures | `test_sdl_drop.py` |
| `wayland-popup-grab.patch` | Bind popup placement and grabs to the originating input serial | `test_sdl_wayland.py` |
| `static-no-dynapi.patch` | Disable dynamic API indirection for static SDL | Static NativeAOT package checks |
| `wayland-secondary-startup.patch` | Allow secondary-process activation forwarding | AppHost checks |
| `wayland-resize-border.patch` | Outside resize hit area for undecorated toplevels via `Goo_SetWindowResizeBorder` using transparent 1x1 `wp_viewport` border strips without a square shadow | Idle resize qualification |
| `wayland-vulkan-frame.patch` | Expose `Goo_WaitWaylandVulkanFrame` for compositor frame pacing | `test_sdl_wayland.py` |
| `wayland-begin-interaction.patch` | `Goo_BeginWindowInteraction` starts `xdg_toplevel.move` or `resize` with the latest pointer, touch or key serial | `test_sdl_wayland.py` |

## macOS Cocoa patches

| Patch | Purpose | Check |
| --- | --- | --- |
| `cocoa-open-documents.patch` | Forward Finder open-document Apple events to Goo | macOS AppHost checks |
| `cocoa-programmatic-resize.patch` | Synchronize programmatic window resize metrics and Metal surface bounds | macOS host checks |
| `cocoa-data-transfer.patch` | Expose `Goo_*Data*` drag and drop transfer entrypoints on Cocoa | `build-sdl-macos.sh` symbol check |

Python check names without a prefix are under `.github/patches/sdl/checks`. `test_sdl_wakeup.py` and `test_sdl_no_pointer.py` also run during Linux builds to guard upstream SDL `3.4.22` fixes against regressions. The build scripts own patch order and automatic native checks.

## Popups

Popup checks require an input serial from the originating seat. Missing input or removed seats fail rather than opening an ungrabbed menu. Tooltips stay ungrabbed.

## Idle resize qualification

Use a private compositor and the patched `GooLinuxSdlPath`:

1. Open an undecorated resizable window with a `Container` that sets `DragsWindow` and a `MetricsChanged` listener.
2. Let it idle. Double-click the titlebar to maximize and restore.
3. Hold a resize edge. Verify multiple metric changes and a capture with relaid-out content before releasing the button.
4. Repeat with interactive titlebar children and fixed-size windows.

Do not animate continuously. Animation can conceal an idle resize failure.

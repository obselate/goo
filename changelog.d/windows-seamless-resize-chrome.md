### Fixed

- Synchronized Windows live-resize Vulkan queue and in-flight GPU slot completion inside `WM_SIZE` and modal resize servicing so swapchain recreation does not abort on busy frames, handled `WM_NCCALCSIZE` (`wparam == 0` and `wparam != 0`) with `WS_CAPTION` retained for flush top chrome without custom `WM_NCPAINT` overrides, enabled `SWP_NOCOPYBITS` on all resizes, and applied client-compensated sizing to undecorated Windows frames.

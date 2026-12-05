## Fixed

- Start the next frame on macOS as soon as the GPU frees its frame slot instead of retrying one display refresh interval later, removing up to an interval of idle time per frame while animating or scrolling under GPU load.

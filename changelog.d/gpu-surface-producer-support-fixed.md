## Fixed

- Fix window capture failing with "Vulkan image is not available for recording" when a `GpuSurface` frame was replaced between the capture's presented frame and its replay.
- Fix a repaint being dropped when the window changed while a capture readback was pending, which could delay the release of a cleared `GpuSurface` frame.

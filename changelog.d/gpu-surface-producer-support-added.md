## Added

- Add `GpuSurface.PixelsPerUnit` and `GpuSurface.Sampling` with `GpuSurfaceSampling.Linear` and `Nearest` for pixel-exact frames at fractional display scales.
- Accept `VK_FORMAT_R8G8B8A8_SRGB` and `VK_FORMAT_B8G8R8A8_SRGB` textures in `GpuSurfaceSession.ImportVulkan` without a copy: DMA-BUF imports need no change, and other handle kinds need `VK_IMAGE_CREATE_MUTABLE_FORMAT_BIT` with an SRGB and UNORM format list.
- Add `GpuSurfaceSession.QueryFormat` and `GpuSurfaceFormatSupport` to report importable formats and DRM format modifiers before a producer allocates.
- Add `GpuSurfaceSession.FrameSampled` so a producer can publish one frame for each frame that Goo draws.
- Add the GPU surfaces guide in `docs/guides/gpu-surface.md`.

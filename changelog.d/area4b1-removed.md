## Removed

- Remove `ImageDecodeLimits`, `ImageDecodeResult`, `DecodeColorManaged`, `TryDecodeColorManaged`, `LoadColorManaged`, `TryLoadColorManaged`, and `package Goo.Images` (`ImageVariants`, `ImageAssetStatus`, `ImageAssetResult`).
- Remove `ExternalImageSession`, `ExternalImageSource`, `ExternalImage`, `ExternalImage*`, `ExternalFrame*`, `VulkanExternalImageDescription`, and `ExternalImageSyncKind.KeyedMutex` in favor of `GpuSurface`, `Window.CreateGpuSurfaceSession()`, and `GpuSurfaceSession`.

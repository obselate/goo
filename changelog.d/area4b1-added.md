## Added

- Add `ImageDecodeOptions` with `ColorManaged = true` by default and `StrictColorProfile = false` fallback control, unifying `ImageSource.Load`, `LoadAsync`, `Decode`, `TryDecode`, and `LoadThumbnail`.
- Add `ImageSource(width, height, ReadOnlySpan[uint8])`, `ImageSource.Crop`, `ImageSource.Resize`, `ImageSource.CopyStraightPixels`, `ImageSource.SavePng`, and `TrayOptions.FromImage`.
- Add `DynamicImageSource` for mutable CPU bitmap frames that update mounted `Image` elements without rebuilding their owning `Cell`.
- Add `ImageVariant`, `ImageVariantMatch`, and `ImageSourceCache.LoadVariantAsync` in package `Goo`.
- Add `GpuSurface` element, `Window.CreateGpuSurfaceSession()`, `GpuSurfaceSession` with direct `Publish` and `Clear`, `GpuSurfaceTexture`, and clean `GpuSurface*` / `GpuTexture*` types for zero-copy GPU texture presentation.

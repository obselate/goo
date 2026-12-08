## Added

- Add a built-in CPU software renderer with portable x64 and Arm64 SIMD rasterization, incremental damage and scroll blitting, offscreen rendering, and native presenters for Wayland (`wl_shm`), Windows (`SetDIBitsToDevice` and `UpdateLayeredWindow`), and macOS (`IOSurface` and `CALayer`).
- Add `RendererPreference` (`Automatic`, `Vulkan`, `Software`), `Application.Renderer`, `Application.GraphicsUnavailable`, `GraphicsUnavailableEventArgs`, and `Window.SupportsCustomShaderEffects`.

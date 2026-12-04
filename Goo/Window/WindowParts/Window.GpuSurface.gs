package Goo

/// Provides zero-copy GPU surface session creation for a window.
public partial class Window {
  /// Opens a zero-copy GPU surface session for this window's active graphics device generation.
  /// @returns Success with a caller-owned session, or an explicit device or platform status.
  public func CreateGpuSurfaceSession() GpuSurfaceSessionResult {
    requireUiThread("Window.CreateGpuSurfaceSession")
    if !IsOpen { return GpuSurfaceSessionResult(GpuSurfaceStatus.Closed) }
    guard let target = windowTarget as VulkanWindowTarget? else {
      return GpuSurfaceSessionResult(GpuSurfaceStatus.Unsupported)
    }
    return target.OpenGpuSurfaceSession(this)
  }
}

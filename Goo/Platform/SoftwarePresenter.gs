package Goo

import System

/// Shows CPU-rendered pixels in a native window.
internal interface SoftwarePresenter : IDisposable {
  prop SupportsPerPixelAlpha bool { get; }

  /// Hands one frame to the window system.
  /// The pixels are premultiplied 0xAARRGGBB values in row order from the top-left corner, width pixels per row.
  /// The damage rectangle is in pixels. Returns false when the window system cannot take a frame now.
  func Present(pixels ReadOnlySpan[uint32], width int32, height int32, damage VulkanDamageRegion) bool;
}

/// A window host that can show CPU-rendered pixels.
internal interface SoftwareSurfaceHost {
  /// Creates the presenter for this window.
  func CreateSoftwarePresenter() SoftwarePresenter;
}

package Goo

import System

/// Reports an independent render operation without exposing GPU resource handles.
public enum OffscreenRenderStatus {
  Success; Busy; NotReady; Unsupported; BudgetExceeded; DeviceLost; Cancelled; Failed
}

/// Specifies Size in layout units, PixelWidth, PixelHeight, Background and the MaxBytes allocation limit.
public data struct OffscreenRenderOptions(Size LayoutSize,
  PixelWidth uint32, PixelHeight uint32, Background Color, MaxBytes int64) {
  /// Creates render options from a logical size and pixel scale.
  /// @param size Finite positive layout viewport size.
  /// @param scale Finite positive pixel density scale.
  /// @param background Clear color, defaulting to transparent.
  /// @param maxBytes Maximum operation byte budget, defaulting to 64 MiB.
  public init(size LayoutSize, scale float64 = 1.0, background Color = default(Color),
    maxBytes int64 = 67_108_864L) {
      if !Double.IsFinite(size.Width) || !Double.IsFinite(size.Height)
        || size.Width <= 0.0 || size.Height <= 0.0
        || size.Width >= float64(Int32.MaxValue) || size.Height >= float64(Int32.MaxValue) {
          throw ArgumentOutOfRangeException("size")
        }
      if !Double.IsFinite(scale) || scale <= 0.0 {
        throw ArgumentOutOfRangeException("scale")
      }
      let pw = Math.Round(size.Width * scale, MidpointRounding.AwayFromZero)
      let ph = Math.Round(size.Height * scale, MidpointRounding.AwayFromZero)
      if pw < 1.0 || pw > float64(UInt32.MaxValue) || ph < 1.0 || ph > float64(UInt32.MaxValue) {
        throw ArgumentOutOfRangeException("scale")
      }
      if maxBytes <= 0L {
        throw ArgumentOutOfRangeException("maxBytes")
      }
      Size = size
      PixelWidth = uint32(pw)
      PixelHeight = uint32(ph)
      Background = background
      MaxBytes = maxBytes
    }
}

/// Contains Status, owned Capture pixels on Success and Error detail on failure.
public data struct OffscreenRenderResult(Status OffscreenRenderStatus, Capture WindowCapture?, Error string) { }

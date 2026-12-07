package Goo

import System
import System.Threading

/// Reports an independent render operation without exposing GPU resource handles.
public enum OffscreenRenderStatus {
  Success; Busy; NotReady; Unsupported; BudgetExceeded; DeviceLost; Cancelled; Failed
}

/// Specifies Size in layout units, PixelWidth, PixelHeight, Background and the MaxBytes allocation limit.
public data struct OffscreenRenderOptions(Size LayoutSize,
  PixelWidth uint32, PixelHeight uint32, Background Color, MaxBytes int64) {
  /// Default operation byte budget (128 MiB), sufficient for 4K UHD RGBA8 readback.
  private const DefaultMaxBytes int64 = 134_217_728L

  shared {
    /// Creates render options from explicit output pixel dimensions and a display scale.
    /// @param pixelWidth Positive output width in pixels.
    /// @param pixelHeight Positive output height in pixels.
    /// @param scale Finite positive pixel density scale, defaulting to 1.
    /// @param background Clear color, defaulting to transparent.
    /// @param maxBytes Maximum operation byte budget, defaulting to 128 MiB.
    /// @returns Validated offscreen render options with derived logical layout size.
    public func FromPixels(pixelWidth uint32, pixelHeight uint32, scale float64 = 1.0,
      background Color = default(Color), maxBytes int64 = DefaultMaxBytes) OffscreenRenderOptions {
        if pixelWidth == 0u { throw ArgumentOutOfRangeException("pixelWidth") }
        if pixelHeight == 0u { throw ArgumentOutOfRangeException("pixelHeight") }
        if !Double.IsFinite(scale) || scale <= 0.0 { throw ArgumentOutOfRangeException("scale") }
        if maxBytes <= 0L { throw ArgumentOutOfRangeException("maxBytes") }
        let logicalWidth = float64(pixelWidth) / scale
        let logicalHeight = float64(pixelHeight) / scale
        if !Double.IsFinite(logicalWidth) || !Double.IsFinite(logicalHeight)
          || logicalWidth <= 0.0 || logicalHeight <= 0.0
          || logicalWidth >= float64(Int32.MaxValue) || logicalHeight >= float64(Int32.MaxValue) {
          throw ArgumentOutOfRangeException("scale")
        }
        return OffscreenRenderOptions{
          Size: LayoutSize(logicalWidth, logicalHeight),
          PixelWidth: pixelWidth,
          PixelHeight: pixelHeight,
          Background: background,
          MaxBytes: maxBytes,
        }
      }
  }

  /// Creates render options from a logical size and pixel scale.
  /// @param size Finite positive layout viewport size.
  /// @param scale Finite positive pixel density scale.
  /// @param background Clear color, defaulting to transparent.
  /// @param maxBytes Maximum operation byte budget, defaulting to 128 MiB.
  public init(size LayoutSize, scale float64 = 1.0, background Color = default(Color),
    maxBytes int64 = DefaultMaxBytes) {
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

internal func renderSoftwareOffscreen(root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
  closed CancellationToken, reusable WindowCapture?, out skipped int32, renderWindow Window? = nil,
  context SoftwareOffscreenContext? = nil) OffscreenRenderResult {
  skipped = 0
  if root.contextWindow != nil {
    throw InvalidOperationException("The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
  }
  if cancellation.IsCancellationRequested || closed.IsCancellationRequested {
    return OffscreenRenderResult{Status: OffscreenRenderStatus.Cancelled, Error: ""}
  }
  let pixelCount = uint64(options.PixelWidth) * uint64(options.PixelHeight)
  if pixelCount > uint64(Array.MaxLength) / 4uL || pixelCount > uint64(options.MaxBytes) / 4uL {
    return OffscreenRenderResult{Status: OffscreenRenderStatus.BudgetExceeded, Error: ""}
  }

  let page = renderWindow ?? Window{Root: root, Size: options.Size, Background: options.Background}
  try {
    page.PrepareOffscreenPage(options)
    if cancellation.IsCancellationRequested || closed.IsCancellationRequested {
      return OffscreenRenderResult{Status: OffscreenRenderStatus.Cancelled, Error: ""}
    }
    let pixels = if let warm = context { warm.Render(page.Tree, options, out skipped) }
      else { SoftwareOffscreenRenderer.Render(page.Tree, options, out skipped) }
    if cancellation.IsCancellationRequested || closed.IsCancellationRequested {
      return OffscreenRenderResult{Status: OffscreenRenderStatus.Cancelled, Error: ""}
    }
    if let target = reusable?.Pixels && target.Length == pixels.Length {
      pixels.AsSpan().CopyTo(target.AsSpan())
    }
    let capture = WindowCapture(SoftwareReadbackResult(options.PixelWidth, options.PixelHeight, pixels), reusable)
    return OffscreenRenderResult{Status: OffscreenRenderStatus.Success, Capture: capture, Error: ""}
  } catch (error Exception) {
    return OffscreenRenderResult{Status: OffscreenRenderStatus.Failed, Error: error.Message}
  } finally { page.Close() }
}

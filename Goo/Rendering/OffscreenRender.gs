package Goo

import System
import System.Threading

/// Reports an independent render operation without exposing GPU resource handles.
internal enum OffscreenRenderStatus {
  Success; Busy; NotReady; Unsupported; BudgetExceeded; DeviceLost; Cancelled; Failed
}

/// Specifies Size in layout units, PixelWidth, PixelHeight, Background, MaxBytes, and Settle convergence.
public struct OffscreenRenderOptions : IEquatable[OffscreenRenderOptions] {
  /// Default operation byte budget (128 MiB), sufficient for 4K UHD RGBA8 readback.
  public const DefaultMaxBytes int64 = 134_217_728L

  /// Gets the logical layout viewport size.
  public prop Size LayoutSize { get; init; }
  /// Gets the output pixel width.
  public prop PixelWidth int32 { get; init; }
  /// Gets the output pixel height.
  public prop PixelHeight int32 { get; init; }
  /// Gets the clear background color.
  public prop Background Color { get; init; }
  /// Gets the maximum operation byte budget.
  public prop MaxBytes int64 { get; init; }
  /// Gets whether offscreen preparation settles multi-pass layout, virtualization, and immediate Post work before capturing.
  public prop Settle bool { get; init; }

  shared {
    /// Creates render options from explicit output pixel dimensions and a display scale.
    public func FromPixels(pixelWidth int32, pixelHeight int32, scale float64 = 1.0,
      background Color = default(Color), maxBytes int64 = DefaultMaxBytes,
      settle bool = false) OffscreenRenderOptions {
        if pixelWidth <= 0 { throw ArgumentOutOfRangeException("pixelWidth") }
        if pixelHeight <= 0 { throw ArgumentOutOfRangeException("pixelHeight") }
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
          Settle: settle,
        }
      }
  }

  /// Creates render options from a logical size and pixel scale.
  public init(size LayoutSize, scale float64 = 1.0, background Color = default(Color),
    maxBytes int64 = DefaultMaxBytes, settle bool = false) {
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
      if pw < 1.0 || pw > float64(Int32.MaxValue) || ph < 1.0 || ph > float64(Int32.MaxValue) {
        throw ArgumentOutOfRangeException("scale")
      }
      if maxBytes <= 0L {
        throw ArgumentOutOfRangeException("maxBytes")
      }
      Size = size
      PixelWidth = int32(pw)
      PixelHeight = int32(ph)
      Background = background
      MaxBytes = maxBytes
      Settle = settle
    }

  /// Reports whether these options equal another.
  public func Equals(other OffscreenRenderOptions) bool ->
    Size == other.Size && PixelWidth == other.PixelWidth && PixelHeight == other.PixelHeight
      && Background == other.Background && MaxBytes == other.MaxBytes && Settle == other.Settle

  /// Reports whether these options equal another object.
  public override func Equals(obj object?) bool -> if obj is OffscreenRenderOptions other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Size, PixelWidth, PixelHeight, Background, MaxBytes, Settle)
}

/// Reports whether two offscreen render option sets are equal.
public func (left OffscreenRenderOptions) operator == (right OffscreenRenderOptions) bool -> left.Equals(right)

/// Reports whether two offscreen render option sets differ.
public func (left OffscreenRenderOptions) operator != (right OffscreenRenderOptions) bool -> !left.Equals(right)

/// Contains Status, owned Capture pixels on Success and Error detail on failure.
internal data struct OffscreenRenderResult(Status OffscreenRenderStatus, Capture WindowCapture?, Error string = "") {
  /// Gets whether the render succeeded.
  internal prop IsSuccess bool { get -> Status == OffscreenRenderStatus.Success }
}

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
    let capture = WindowCapture(SoftwareReadbackResult(uint32(options.PixelWidth), uint32(options.PixelHeight), pixels), reusable)
    return OffscreenRenderResult{Status: OffscreenRenderStatus.Success, Capture: capture, Error: ""}
  } catch (error Exception) {
    return OffscreenRenderResult{Status: OffscreenRenderStatus.Failed, Error: error.Message}
  } finally { page.Close() }
}

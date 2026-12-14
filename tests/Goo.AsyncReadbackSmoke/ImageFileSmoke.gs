package GooAsyncReadbackSmoke

import Goo
import System
import System.IO

class ImageFileCell : Cell {
  private var source ImageSource
  private var visible bool = true
  private var density float32 = 1.0F
  private var fit ContentFit = ContentFit.Fill
  private var keepPreviousWhilePending bool

  init(image ImageSource) { source = image }

  func Remount(image ImageSource, pixelsPerUnit float32 = 1.0F, mode ContentFit = ContentFit.Fill,
    keepPrevious bool = false) {
    source = image
    density = pixelsPerUnit
    fit = mode
    keepPreviousWhilePending = keepPrevious
    visible = true
    Rebuild()
  }

  protected override func Build() Blob {
    var child Blob = Container{}
    if visible {
      child = Image{Source: source, Width: 96, Height: 96, Fit: fit, PixelsPerUnit: density,
        KeepPreviousWhilePending: keepPreviousWhilePending}
    }
    return Container() {.Width: 96,.Height: 96,.BackgroundColor: Color.Rgb(0, 0, 0), child,
    }
  }
}

private class PendingImageFileProvider : ImageSource {
  let Lease ImageSourceLease = ImageSourceLease()
  init() : base() { }
  internal override prop ContentVersion int64 { get -> 1L }
  internal override prop SubscribesContentChanged bool { get -> true }
  internal override func Acquire() ImageSourceLease -> Lease
}

func VerifyPendingImageReplacement(window Window, root ImageFileCell, metrics WindowMetrics) {
  using let red = ImageSource(1, 1, []uint8{255, 0, 0, 255})
  using let blue = ImageSource(1, 1, []uint8{0, 0, 255, 255})
  for keepPrevious in []bool{true, false} {
    root.Remount(red, keepPrevious: keepPrevious)
    ImageStagingSettle(window)
    let initial = PrimitiveReadback(window, metrics)
    PrimitiveRequirePixelNear(initial.Pixels, initial.Width, metrics, 48.0, 48.0,
      uint8(255), uint8(0), uint8(0), 2, "replacement_initial")

    let pending = PendingImageFileProvider()
    root.Remount(pending, keepPrevious: keepPrevious)
    ImageStagingSettle(window)
    let loading = PrimitiveReadback(window, metrics)
    let expectedRed = if keepPrevious { uint8(255) } else { uint8(0) }
    PrimitiveRequirePixelNear(loading.Pixels, loading.Width, metrics, 48.0, 48.0,
      expectedRed, uint8(0), uint8(0), 2, "replacement_pending")

    Require(pending.Lease.Complete(blue), "Pending image source did not complete")
    ImageStagingSettle(window)
    let completed = PrimitiveReadback(window, metrics)
    PrimitiveRequirePixelNear(completed.Pixels, completed.Width, metrics, 48.0, 48.0,
      uint8(0), uint8(0), uint8(255), 2, "replacement_completed")
  }
}

func RunImageFileSmoke() {
  using let cache = ImageSourceCache()
  let imagePath = Path.Combine(AppContext.BaseDirectory, "local-rgba.png")
  using let source = cache.LoadAsync(imagePath).GetAwaiter().GetResult()
  let root = ImageFileCell(source)
  using let primaryIcon = ImageSource.FromFile(imagePath)
  using let alternateIcon = ImageSource.FromBytes(Convert.FromBase64String(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAE0lEQVR4nGNgGAWjYBSMAgYwAAAEEAABsax5zAAAAABJRU5ErkJggg=="))
  let window = Window{ Title: "Goo local PNG gate", Size: LayoutSize(96, 96),  VSync: false,
    Icon: primaryIcon, Icons: []ImageSource{alternateIcon}, Root: root }
  let capturedError = StringWriter()
  let originalError = Console.Error
  try {
    Console.SetError(capturedError)
    window.Open()
    ImageStagingSettle(window)
    source.Dispose()
    cache.Dispose()
    ImageStagingSettle(window)
    let metrics = WindowReadbackTestFixture.Metrics(window)
    let frame = PrimitiveReadback(window, metrics)
    PrimitiveRequirePixelNear(frame.Pixels, frame.Width, metrics, 12.0, 12.0,
      uint8(224), uint8(48), uint8(32), 3, "local_png_red")
    PrimitiveRequirePixelNear(frame.Pixels, frame.Width, metrics, 84.0, 12.0,
      uint8(16), uint8(104), uint8(36), 3, "local_png_encoded_alpha")
    PrimitiveRequirePixelNear(frame.Pixels, frame.Width, metrics, 12.0, 84.0,
      uint8(48), uint8(96), uint8(224), 3, "local_png_blue")
    PrimitiveRequirePixelNear(frame.Pixels, frame.Width, metrics, 84.0, 84.0,
      uint8(240), uint8(192), uint8(48), 3, "local_png_yellow")
    let densePixels = [64 * 64 * 4]uint8
    Array.Fill[uint8](densePixels, uint8(255))
    using let dense = ImageSource(64, 64, densePixels)
    root.Remount(dense, 2.0F, ContentFit.None)
    ImageStagingSettle(window)
    let densityFrame = PrimitiveReadback(window, metrics)
    PrimitiveRequirePixelNear(densityFrame.Pixels, densityFrame.Width, metrics, 16.0, 16.0,
      uint8(255), uint8(255), uint8(255), 1, "density_none_inside")
    PrimitiveRequirePixelNear(densityFrame.Pixels, densityFrame.Width, metrics, 40.0, 40.0,
      uint8(0), uint8(0), uint8(0), 1, "density_none_outside")
    VerifyPendingImageReplacement(window, root, metrics)
    window.RequestClose()
    WindowReadbackTestFixture.ForceRender(window, 0.0)
    Require(!window.IsOpen && WindowReadbackTestFixture.ResidentResourceBytes(window) == 0uL,
      "Local PNG resources remained after close")
  } finally {
    Console.SetError(originalError)
    if window.IsOpen {
      window.RequestClose()
      WindowReadbackTestFixture.ForceRender(window, 0.0)
    }
  }
  ReadbackValidateCommonDiagnostics(capturedError.ToString())
  Console.WriteLine("image-file-smoke: png_pixels=4 density_none=verified replacement=verified close=1")
}

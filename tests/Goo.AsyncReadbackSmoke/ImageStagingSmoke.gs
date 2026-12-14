package GooAsyncReadbackSmoke

import Goo
import Goo.Embedding
import System
import System.Diagnostics
import System.IO
import System.Threading

class ImageStagingProvider : ImageSource {
  private var source ImageSource
  private var version int64
  private var disposed bool

  init(initial ImageSource) : base() {
    source = initial
    version = 1L
  }

  internal override prop ContentVersion int64 { get -> version }
  internal override prop SubscribesContentChanged bool { get -> true }

  internal override func Acquire() ImageSourceLease -> source.Acquire()

  internal func Replace(next ImageSource) {
    if disposed {
      next.Dispose()
      throw ObjectDisposedException("ImageStagingProvider")
    }
    if version == Int64.MaxValue {
      next.Dispose()
      throw InvalidOperationException("Image staging provider version overflow")
    }
    let prior = source
    source = next
    version = version + 1L
    try {
      RaiseContentChanged()
    } finally {
      prior.Dispose()
    }
  }

  internal func DisposeSource() {
    if disposed {
      return
    }
    disposed = true
    source.Dispose()
  }
}

class ImageStagingCell : Cell {
  private var provider ImageSource?

  init(sourceProvider ImageSource?) {
    provider = sourceProvider
  }

  func Swap(next ImageSource?) {
    provider = next
    Rebuild()
  }

  protected override func Build() Blob {
    guard let active = provider else {
      return Container{ Width: 96, Height: 96, BackgroundColor: Color.Rgb(12, 20, 32) }
    }
    return Container() {.Width: 96,.Height: 96,.BackgroundColor: Color.Rgb(12, 20, 32),
      Image{
        Width: 96,
        Height: 96,
        Source: active,
        Fit: ContentFit.Fill,
      },
    }
  }
}

func ImageReleasePumpUntilEmpty(window Window) VulkanImageResourceStats {
  let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5L
  var stats = WindowReadbackTestFixture.ImageResourceStats(window)
  while stats.LiveCount != 0 && Stopwatch.GetTimestamp() < deadline {
    WindowReadbackTestFixture.Pump(window, 0.0166666666666667)
    Thread.Sleep(1)
    stats = WindowReadbackTestFixture.ImageResourceStats(window)
  }
  return stats
}

func ImageStagingSource(width int32, height int32, red uint8,
  green uint8, blue uint8) ImageSource{
    let pixels = [width * height * 4]uint8
    var offset int32 = 0
    while offset < pixels.Length {
      pixels[offset] = red
      pixels[offset + 1] = green
      pixels[offset + 2] = blue
      pixels[offset + 3] = uint8(255)
      offset = offset + 4
    }
    return ImageSource(width, height, pixels)
  }

func ImageStagingChunkedSource() ImageSource {
  const width int32 = 2048
  const height int32 = 2304
  const splitRow int32 = 2048
  let pixels = [width * height * 4]uint8
  var pixel int32 = 0
  while pixel < width * height {
    let offset = pixel * 4
    if pixel / width < splitRow {
      pixels[offset] = uint8(48)
      pixels[offset + 1] = uint8(96)
      pixels[offset + 2] = uint8(224)
    } else {
      pixels[offset] = uint8(240)
      pixels[offset + 1] = uint8(192)
      pixels[offset + 2] = uint8(48)
    }
    pixels[offset + 3] = uint8(255)
    pixel = pixel + 1
  }
  return ImageSource(width, height, pixels)
}

func ImageStagingSettle(window Window) {
  var frame int32 = 0
  while frame < 8 {
    WindowReadbackTestFixture.ForceRender(window, 0.0166666666666667)
    frame = frame + 1
  }
  WindowReadbackTestFixture.DrainWindowQueue(window, 10000)
  WindowReadbackTestFixture.ForceRender(window, 0.0166666666666667)
}

func ImageStagingVerify(window Window, expectedRed uint8,
  expectedGreen uint8, expectedBlue uint8) VulkanImageResourceStats{
    ImageStagingSettle(window)
    let metrics = WindowReadbackTestFixture.Metrics(window)
    let readback = PrimitiveReadback(window, metrics)
    PrimitiveRequirePixelNear(readback.Pixels, readback.Width, metrics,
      48.0, 48.0, expectedRed, expectedGreen, expectedBlue, 2,
      "image_staging_center")
    if let software = window.SoftwareImageCacheForTest() {
      Require(software.Count == 1 && software.ResidentBytes > 0L && software.ResidentBytes <= software.ByteBudget,
        "Software did not retain exactly the rendered image version")
      return VulkanImageResourceStats{}
    }
    let stats = WindowReadbackTestFixture.ImageResourceStats(window)
    Require(stats.LiveCount == 1
        && stats.Upload.ActiveRanges == 0
        && stats.Upload.SubmittedRanges == 0
        && stats.Upload.UsedBytes == 0uL,
      "Image staging upload lifecycle did not settle")
    return stats
  }

func RunImageStagingSmoke() {
  const initialCapacity uint64 = 65536uL
  const maximumCapacity uint64 = 16777216uL
  let provider = ImageStagingProvider(
    ImageStagingSource(4, 4, uint8(224), uint8(48), uint8(32)))
  let root = ImageStagingCell(provider)
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  var swapped ImageStagingProvider? = nil
  try {
    let opened = Window{
      Title: "Goo image staging growth gate",
      Size: LayoutSize(96, 96),
      VSync: false,
      Root: root,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    if let software = opened.SoftwareImageCacheForTest() {
      VerifySoftwareImageStaging(opened, root, provider, software)
      return
    }
    let tiny = ImageStagingVerify(opened,
      uint8(224), uint8(48), uint8(32))
    Require(tiny.Upload.Capacity == initialCapacity,
      "Tiny image did not retain the initial staging capacity")

    provider.Replace(ImageStagingSource(640, 360,
      uint8(32), uint8(208), uint8(72)))
    let medium = ImageStagingVerify(opened,
      uint8(32), uint8(208), uint8(72))
    Require(medium.Upload.Capacity >= 921600uL
        && medium.Upload.Capacity > tiny.Upload.Capacity
        && medium.Upload.Capacity <= maximumCapacity,
      "Medium image did not grow staging capacity to demand")

    provider.Replace(ImageStagingChunkedSource())
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    let pending = WindowReadbackTestFixture.ImageResourceStats(opened)
    Require(pending.Upload.Capacity == maximumCapacity
        && pending.Upload.ActiveRanges > 0,
      "Large image did not retain an incomplete first upload chunk")
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    let staged = WindowReadbackTestFixture.Request(opened,
      uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
    Require(staged == WindowReadbackRequestStatus.NotReady,
      "Image staging unpublished frame was not staged: " + staged.ToString())
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)
    let accepted = WindowReadbackTestFixture.Request(opened,
      uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
    Require(accepted == WindowReadbackRequestStatus.Accepted,
      "Image staging unpublished readback was not accepted: " + accepted.ToString())
    ReadbackAwaitReadbackReady(opened, 10000)
    let early = ReadbackTakeReadback(opened)
    PrimitiveValidateResult(early, metrics)
    PrimitiveRequirePixelNear(early.Pixels, early.Width, metrics,
      48.0, 48.0, uint8(32), uint8(208), uint8(72), 2,
      "image_staging_unpublished")
    let large = ImageStagingVerify(opened,
      uint8(48), uint8(96), uint8(224))
    Require(large.Upload.Capacity == maximumCapacity
        && large.Upload.Capacity >= medium.Upload.Capacity,
      "Large image did not use the bounded staging capacity")
    let finalReadback = PrimitiveReadback(opened, metrics)
    PrimitiveRequirePixelNear(finalReadback.Pixels, finalReadback.Width, metrics,
      48.0, 92.0, uint8(240), uint8(192), uint8(48), 3,
      "image_staging_final_chunk")

    let next = ImageStagingProvider(ImageStagingSource(2048, 2304,
      uint8(200), uint8(40), uint8(160)))
    swapped = next
    root.Swap(next)
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)
    WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
    Require(WindowReadbackTestFixture.ImageResourceStats(opened).Upload.ActiveRanges > 0,
      "Swapped image did not retain an incomplete first upload chunk")
    let swapStaged = WindowReadbackTestFixture.Request(opened,
      uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
    Require(swapStaged == WindowReadbackRequestStatus.NotReady,
      "Image swap unpublished frame was not staged: " + swapStaged.ToString())
    WindowReadbackTestFixture.DrainWindowQueue(opened, 10000)
    let swapAccepted = WindowReadbackTestFixture.Request(opened,
      uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
    Require(swapAccepted == WindowReadbackRequestStatus.Accepted,
      "Image swap unpublished readback was not accepted: " + swapAccepted.ToString())
    ReadbackAwaitReadbackReady(opened, 10000)
    let during = ReadbackTakeReadback(opened)
    PrimitiveValidateResult(during, metrics)
    PrimitiveRequirePixelNear(during.Pixels, during.Width, metrics,
      48.0, 48.0, uint8(48), uint8(96), uint8(224), 2,
      "image_swap_unpublished")
    ImageStagingSettle(opened)
    let settled = PrimitiveReadback(opened, metrics)
    PrimitiveRequirePixelNear(settled.Pixels, settled.Width, metrics,
      48.0, 48.0, uint8(200), uint8(40), uint8(160), 2,
      "image_swap_final")
    let swapStats = WindowReadbackTestFixture.ImageResourceStats(opened)
    Require(swapStats.Upload.ActiveRanges == 0 && swapStats.Upload.SubmittedRanges == 0,
      "Image swap upload lifecycle did not settle")

    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Image staging gate window did not close")
    Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Image staging gate resources remain resident after close")
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        WindowReadbackTestFixture.ForceRender(active, 0.0)
      }
    }
    provider.DisposeSource()
    swapped?.DisposeSource()
  }
  let diagnostics = capturedError.ToString()
  ReadbackValidateCommonDiagnostics(diagnostics)
  Require(!diagnostics.Contains("\"event\":325")
      && !diagnostics.Contains("\"event\":326"),
    "Image staging gate emitted unsupported-scene diagnostics")
  RunImageReleaseCheck()
  Console.WriteLine("image-staging-release-smoke: tiny=65536 medium=grown large=16777216 chunks=2 unpublished=1 swap=1 release=verified close=1")
}

func RunImageReleaseCheck() {
  let root = ImageStagingCell(nil)
  let first = ImageStagingSource(64, 64, uint8(224), uint8(48), uint8(32))
  let second = ImageStagingSource(64, 64, uint8(32), uint8(208), uint8(72))
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    let opened = Window{ Title: "Goo image release gate", Size: LayoutSize(96, 96), VSync: false, Root: root }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    root.Swap(first)
    ImageStagingVerify(opened, uint8(224), uint8(48), uint8(32))

    root.Swap(nil)
    ImageStagingSettle(opened)
    Require(WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount == 1,
      "An image source that is not disposed lost its texture")
    first.Dispose()
    let idle = ImageReleasePumpUntilEmpty(opened)
    Require(idle.LiveCount == 0 && idle.ResidentBytes == 0uL,
      "A disposed image source kept its texture while the window was idle")

    root.Swap(second)
    ImageStagingVerify(opened, uint8(32), uint8(208), uint8(72))
    second.Dispose()
    let mounted = ImageStagingVerify(opened, uint8(32), uint8(208), uint8(72))
    Require(mounted.LiveCount == 1,
      "A disposed image source lost its texture while an element draws it")
    root.Swap(nil)
    let unmounted = ImageReleasePumpUntilEmpty(opened)
    Require(unmounted.LiveCount == 0 && unmounted.ResidentBytes == 0uL,
      "A disposed image source kept its texture after its element was removed")

    opened.RequestClose()
    Application.Run(opened)
    Require(!opened.IsOpen, "Image release gate window did not close")
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        Application.Run(active)
      }
    }
    first.Dispose()
    second.Dispose()
  }
  ReadbackValidateCommonDiagnostics(capturedError.ToString())
}

func VerifySoftwareImageStaging(window Window, root ImageStagingCell, provider ImageStagingProvider,
  cache SoftwareImageScene) {
    Require(GpuSurfaceSession.OpenResult(window).Status == GpuSurfaceStatus.Unsupported,
      "Software accepted an external GPU image session")
    ImageStagingVerify(window, uint8(224), uint8(48), uint8(32))
    let tiny = cache.ResidentBytes
    provider.Replace(ImageStagingSource(640, 360, uint8(32), uint8(208), uint8(72)))
    ImageStagingVerify(window, uint8(32), uint8(208), uint8(72))
    let medium = cache.ResidentBytes
    Require(medium > tiny, "Software image residency did not grow with the replacement")
    provider.Replace(ImageStagingChunkedSource())
    ImageStagingVerify(window, uint8(48), uint8(96), uint8(224))
    let large = cache.ResidentBytes
    Require(large > medium, "Large software image did not replace its predecessor")
    let metrics = WindowReadbackTestFixture.Metrics(window)
    let readback = PrimitiveReadback(window, metrics)
    PrimitiveRequirePixelNear(readback.Pixels, readback.Width, metrics,
      48.0, 92.0, uint8(240), uint8(192), uint8(48), 3, "image_software_final_rows")
    let next = ImageStagingProvider(ImageStagingSource(1, 1, uint8(200), uint8(40), uint8(160)))
    try {
      root.Swap(next)
      provider.DisposeSource()
      ImageStagingSettle(window)
      let swapped = PrimitiveReadback(window, metrics)
      PrimitiveRequirePixelNear(swapped.Pixels, swapped.Width, metrics,
        48.0, 48.0, uint8(200), uint8(40), uint8(160), 2, "image_software_swap")
      window.RequestClose()
      WindowReadbackTestFixture.ForceRender(window, 0.0)
      Require(!window.IsOpen && cache.ResidentBytes == 0L, "Closing software left cached image pixels")
    } finally { next.DisposeSource() }
    Console.WriteLine("image-staging-smoke: software tiny=$tiny medium=$medium large=$large pixels=5 swap=1 close=1 external=unsupported")
  }

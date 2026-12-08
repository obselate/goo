package GooAsyncReadbackSmoke

import Goo
import System
import System.IO
import System.Numerics

class ImageBudgetPressureCell : Cell {
  private var sources []ImageSource

  init(imageSources []ImageSource) {
    sources = imageSources
  }

  func Show(imageSources []ImageSource) {
    sources = imageSources
    Rebuild()
  }

  protected override func Build() Blob {
    let root = Container{Width: 640, Height: 480, BackgroundColor: Color.Rgb(12, 20, 32)}
    var index int32 = 0
    while index < sources.Length {
      root.Add(Image{Position: PositionType.Absolute, Left: float64((index % 10) * 64), Top: float64((index / 10) * 48),
        Width: 64, Height: 48, Source: sources[index], Fit: ContentFit.Fill})
      index = index + 1
    }
    return root
  }
}

func ImageBudgetPressureSources(count int32, width int32, height int32) []ImageSource {
  let sources = [count]ImageSource
  for index in 0 ... count {
    sources[index] = ImageStagingSource(width, height, uint8(index * 2), uint8(255 - index * 2), uint8(96))
  }
  return sources
}

func ImageBudgetPressureSettle(window Window) VulkanDiagnosticCounterSnapshot {
  for round in 0 ... 8 {
    ImageStagingSettle(window)
  }
  return WindowReadbackTestFixture.DiagnosticCounters(window)
}

func ImageBudgetPressureReload(cell ImageBudgetPressureCell, window Window, sources []ImageSource) {
  cell.Show([0]ImageSource)
  ImageStagingSettle(window)
  cell.Show(sources)
}

func ImageBudgetPressureCapture(window Window) WindowCapture {
  let deadline = Environment.TickCount64 + 10000L
  var request = window.requestCaptureInternal(nil)
  while (request == WindowReadbackRequestStatus.NotReady || request == WindowReadbackRequestStatus.Busy)
    && Environment.TickCount64 < deadline {
      window.Pump(1.0 / 60.0)
      request = window.requestCaptureInternal(nil)
    }
  Require(request == WindowReadbackRequestStatus.Accepted,
    "Capture under image pressure was not accepted: " + request.ToString())
  var capture WindowCapture? = nil
  while capture == nil && Environment.TickCount64 < deadline {
    capture = window.pollCaptureInternal()
    if capture == nil {
      window.Pump(1.0 / 60.0)
    }
  }
  guard let result = capture else { throw InvalidOperationException("Capture under image pressure timed out") }
  return result
}

func RunImageBudgetPressureSmoke() {
  if RendererSelection.Software {
    RunSoftwareImageBudgetPressureSmoke()
    return
  }
  let mebibyte = 1048576L
  let sources = ImageBudgetPressureSources(100, 1024, 768)
  let pooled = ImageBudgetPressureSources(64, 256, 256)
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  var summary = ""
  try {
    let cell = ImageBudgetPressureCell(pooled[0..32])
    let opened = Window{
      Title: "Goo image budget pressure gate",
      Size: LayoutSize(640, 480),
      VSync: false,
      Root: cell,
    }
    window = opened
    Console.SetError(capturedError)
    opened.Open()
    guard let target = WindowReadbackTestFixture.CaptureTarget(opened) else {
      throw InvalidOperationException("Image budget pressure target is unavailable")
    }
    ImageBudgetPressureSettle(opened)
    target.SetMemoryHeadroomForTest(0L)
    let pooledStart = WindowReadbackTestFixture.DiagnosticCounters(opened)
    cell.Show(pooled[32..64])
    let pooledSwapped = ImageBudgetPressureSettle(opened)
    let pooledEnd = ImageBudgetPressureSettle(opened)
    Require(pooledEnd[VulkanCounterId.MemoryAllocationRetryCount] > pooledStart[VulkanCounterId.MemoryAllocationRetryCount]
        && pooledEnd[VulkanCounterId.MemoryEvictionCount] > pooledStart[VulkanCounterId.MemoryEvictionCount]
        && pooledEnd[VulkanCounterId.MemoryEvictionCount] <= pooledStart[VulkanCounterId.MemoryEvictionCount] + 32uL
        && pooledEnd[VulkanCounterId.MemoryPressureCount] == pooledSwapped[VulkanCounterId.MemoryPressureCount]
        && pooledEnd[VulkanCounterId.ImagePressureFailureCount] == pooledSwapped[VulkanCounterId.ImagePressureFailureCount],
      "Pooled image spans were not reused through eviction: retries="
      + (pooledEnd[VulkanCounterId.MemoryAllocationRetryCount] - pooledStart[VulkanCounterId.MemoryAllocationRetryCount]).ToString()
      +" evictions=" + (pooledEnd[VulkanCounterId.MemoryEvictionCount] - pooledStart[VulkanCounterId.MemoryEvictionCount]).ToString()
      +" steadyPressure=" + (pooledEnd[VulkanCounterId.MemoryPressureCount] - pooledSwapped[VulkanCounterId.MemoryPressureCount]).ToString())
    target.SetMemoryHeadroomForTest(nil)
    cell.Show([0]ImageSource)
    ImageBudgetPressureSettle(opened)
    let pooledBeforeShrinkLive = WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount
    target.SetMemoryHeadroomForTest(-1L)
    let pooledShrunk = ImageBudgetPressureSettle(opened)
    let pooledAfterShrinkLive = WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount
    Require(pooledBeforeShrinkLive > 0
        && pooledAfterShrinkLive < pooledBeforeShrinkLive
        && pooledShrunk[VulkanCounterId.MemoryEvictionCount] > pooledEnd[VulkanCounterId.MemoryEvictionCount],
      "Budget shrink did not evict multi-allocation pooled image blocks: before="
      + pooledBeforeShrinkLive.ToString() + " after=" + pooledAfterShrinkLive.ToString())
    target.SetMemoryHeadroomForTest(nil)
    for source in pooled {
      source.Dispose()
    }
    ImageBudgetPressureSettle(opened)

    target.SetMemoryHeadroomForTest(160L * mebibyte)
    let limitedStart = WindowReadbackTestFixture.DiagnosticCounters(opened)
    cell.Show(sources)
    let limited = ImageBudgetPressureSettle(opened)
    let limitedLive = WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount
    Require(opened.IsOpen && limitedLive > 0 && limitedLive < sources.Length
        && limited[VulkanCounterId.ImagePressureFailureCount] > limitedStart[VulkanCounterId.ImagePressureFailureCount],
      "Limited headroom did not keep a partial resident set: live=" + limitedLive.ToString())
    let limitedSteady = ImageBudgetPressureSettle(opened)
    Require(limitedSteady[VulkanCounterId.MemoryAllocationRetryCount] == limited[VulkanCounterId.MemoryAllocationRetryCount]
        && limitedSteady[VulkanCounterId.ImagePressureFailureCount] == limited[VulkanCounterId.ImagePressureFailureCount],
      "Refused images retried without freed memory: retries="
      + (limitedSteady[VulkanCounterId.MemoryAllocationRetryCount] - limited[VulkanCounterId.MemoryAllocationRetryCount]).ToString())
    let pressureCapture = ImageBudgetPressureCapture(opened)
    Require(pressureCapture.Width == WindowReadbackTestFixture.Metrics(opened).FramebufferWidth
        && WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount == limitedLive,
      "Capture under image pressure changed the resident images: live="
      + WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount.ToString())

    target.SetMemoryHeadroomForTest(nil)
    ImageBudgetPressureReload(cell, opened, sources)
    let unlimitedStart = ImageBudgetPressureSettle(opened)
    let unlimited = ImageBudgetPressureSettle(opened)
    Require(WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount == sources.Length
        && unlimited[VulkanCounterId.ImagePressureFailureCount] == unlimitedStart[VulkanCounterId.ImagePressureFailureCount],
      "Driver budget did not keep all images resident: live="
      + WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount.ToString()
      +" pressure=" + (unlimited[VulkanCounterId.ImagePressureFailureCount] - unlimitedStart[VulkanCounterId.ImagePressureFailureCount]).ToString()
      +" headroom=" + unlimited[VulkanCounterId.HeapHeadroom].ToString())

    cell.Show(sources[0..50])
    ImageBudgetPressureSettle(opened)
    target.SetMemoryHeadroomForTest(-160L * mebibyte)
    let shrunk = ImageBudgetPressureSettle(opened)
    let shrunkLive = WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount
    Require(opened.IsOpen && shrunkLive >= 50 && shrunkLive < sources.Length
        && shrunk[VulkanCounterId.MemoryEvictionCount] > unlimited[VulkanCounterId.MemoryEvictionCount],
      "Budget shrink did not evict unreferenced images: live=" + shrunkLive.ToString())

    target.SetMemoryHeadroomForTest(nil)
    target.FailMemoryAllocationsForTest(1)
    ImageBudgetPressureReload(cell, opened, sources)
    let retried = ImageBudgetPressureSettle(opened)
    Require(WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount == sources.Length
        && retried[VulkanCounterId.MemoryAllocationRetryCount] > shrunk[VulkanCounterId.MemoryAllocationRetryCount]
        && retried[VulkanCounterId.MemoryPressureCount] == shrunk[VulkanCounterId.MemoryPressureCount],
      "One allocation failure was not recovered by eviction and retry")

    cell.Show(sources[0..50])
    ImageBudgetPressureSettle(opened)
    target.SetMemoryHeadroomForTest(-160L * mebibyte)
    ImageBudgetPressureSettle(opened)
    target.SetMemoryHeadroomForTest(nil)
    let failedStart = WindowReadbackTestFixture.DiagnosticCounters(opened)
    target.FailMemoryAllocationsForTest(2)
    ImageBudgetPressureReload(cell, opened, sources)
    ImageBudgetPressureSettle(opened)
    ImageBudgetPressureReload(cell, opened, sources)
    let failed = ImageBudgetPressureSettle(opened)
    Require(opened.IsOpen && WindowReadbackTestFixture.ImageResourceStats(opened).LiveCount == sources.Length
        && failed[VulkanCounterId.MemoryPressureCount] > failedStart[VulkanCounterId.MemoryPressureCount],
      "Two allocation failures did not degrade to a pressure event and recover")
    summary = "image-budget-pressure-smoke: limited_live=" + limitedLive.ToString()
      +" shrunk_live=" + shrunkLive.ToString()
      +" evictions=" + failed[VulkanCounterId.MemoryEvictionCount].ToString()
      +" retries=" + failed[VulkanCounterId.MemoryAllocationRetryCount].ToString()
      +" pressure=" + failed[VulkanCounterId.MemoryPressureCount].ToString()
    opened.RequestClose()
    Application.Run(opened)
    Require(!opened.IsOpen, "Image budget pressure gate window did not close")
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        Application.Run(active)
      }
    }
    for source in sources {
      source.Dispose()
    }
  }
  ReadbackValidateCommonDiagnostics(capturedError.ToString())
  Console.WriteLine(summary)
}

func CompileSoftwareBudgetImages(window Window, cell ImageBudgetPressureCell, compiler VulkanSceneCompiler,
  sources []ImageSource) SceneFrame {
    cell.Show(sources)
    window.UpdateTree()
    compiler.Compile(window.Tree, Color.Black, 640.0F, 480.0F)
    return compiler.Frame
  }

func RunSoftwareImageBudgetPressureSmoke() {
  using let a = ImageStagingSource(8, 8, 250, 0, 0)
  using let b = ImageStagingSource(8, 8, 0, 250, 0)
  using let c = ImageStagingSource(8, 8, 0, 0, 250)
  using let large = ImageStagingSource(32, 32, 250, 100, 20)
  let cell = ImageBudgetPressureCell([]ImageSource{a})
  let window = Window{Root: cell, Size: LayoutSize(640, 480)}
  let cache = SoftwareImageScene(680L)
  let compiler = VulkanSceneCompiler()
  compiler.SetImageScene(cache)
  let options = OffscreenRenderOptions{ Size: LayoutSize(640, 480), PixelWidth: 640, PixelHeight: 480, Background: Color.Black, MaxBytes: 2097152L }
  try {
    window.PrepareOffscreenPage(options)
    let aId = CompileSoftwareBudgetImages(window, cell, compiler, []ImageSource{a}).CachedImages[0].ImageId
    let bId = CompileSoftwareBudgetImages(window, cell, compiler, []ImageSource{b}).CachedImages[0].ImageId
    CompileSoftwareBudgetImages(window, cell, compiler, []ImageSource{a})
    CompileSoftwareBudgetImages(window, cell, compiler, []ImageSource{c})
    Require(cache.Lookup(aId) != nil && cache.Lookup(bId) == nil && cache.Evictions == 1,
      "Software did not evict the least recently referenced image")

    let pressure = CompileSoftwareBudgetImages(window, cell, compiler, []ImageSource{a, b, c})
    Require(pressure.CachedImageCount == 3 && cache.Count == 3 && cache.ResidentBytes <= cache.ByteBudget
        && cache.Lookup(aId)?.MipCount == 1 && cache.Demotions > 0,
      "Pinned software images were not preserved by mip demotion")
    let first = CompileSoftwareBudgetImages(window, cell, compiler, []ImageSource{large})
    let reduced = cache.Lookup(first.CachedImages[0].ImageId)
    Require(first.CachedImageCount == 1 && reduced?.BaseMip == 2 && reduced?.Width == 32
        && reduced?.Levels[0].Width == 8 && cache.ResidentBytes <= cache.ByteBudget,
      "Oversized software image did not retain its intrinsic size with a smaller resident mip")
    using let atlases = VulkanTextAtlasSet(1048576uL)
    let text = VulkanTextScene(atlases)
    using let rasterizer = SoftwareSceneRasterizer()
    let pixels = [640 * 480]uint32
    rasterizer.Rasterize(first, text, atlases, Vector2.One, SoftwarePixelBuffer.FromWords(pixels, 640 * 480), 640, 480,
      VulkanDamageRegion{Width: 640, Height: 480}, cache)
    Require(pixels[24 * 640 + 32] == 0xfffa6414u && rasterizer.SkippedDraws == 0,
      "Oversized software image did not draw its resident mip")
    Console.WriteLine("image-budget-pressure-smoke: software bytes=${cache.ResidentBytes}/${cache.ByteBudget} evictions=${cache.Evictions} demotions=${cache.Demotions} oversized_mip=${reduced!!.BaseMip}")
  } finally { window.Close() }
}

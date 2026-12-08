package GooAsyncReadbackSmoke

import Goo
import System
import System.Diagnostics
import System.IO
import System.Threading

class PendingPathReadinessCell : Cell {
  internal var clip VectorPath

  shared {
    let CoveredPath VectorPath = VectorPath.Parse("M 0.5 0 L 1 0.5 L 0.5 1 L 0 0.5 Z", 1.0, 1.0)
    let UncoveredPath VectorPath = VectorPath.Parse("M 0 0 L 1 0 L 0.5 1 Z", 1.0, 1.0)
  }

  init(path VectorPath) {
    clip = path
  }

  protected override func Build() Blob -> Container {
    Width: Length.Percent(100),
    Height: Length.Percent(100),
    ClipPath: clip,
    ClipPathFit: ContentFit.Fill,
    BackgroundColor: Color.Rgb(48, 208, 112),
  }
}

class RoundedResizeFirstFrameCell : Cell {
  protected override func Build() Blob -> Container() {.Width: Length.Percent(100),.Height: Length.Percent(100),.BorderRadius: 24,.OverflowX: Overflow.Hidden,.OverflowY: Overflow.Hidden,.BackgroundColor: Color.Rgb(220, 48, 64),
    Container{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        BackgroundColor: Color.Rgb(48, 208, 112),
    },
  }
}

func RoundedResizeCaptureFirstFrame(window Window, metrics WindowMetrics)
WindowReadbackResult{
  let staged = WindowReadbackTestFixture.Request(window,
    uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
  Require(staged == WindowReadbackRequestStatus.NotReady,
    "Rounded resize first frame was not staged: " + staged.ToString())
  WindowReadbackTestFixture.DrainWindowQueue(window, 10000)
  let accepted = WindowReadbackTestFixture.Request(window,
    uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
  Require(accepted == WindowReadbackRequestStatus.Accepted,
    "Rounded resize first frame readback was not accepted: " + accepted.ToString())
  ReadbackAwaitReadbackReady(window, 10000)
  let result = ReadbackTakeReadback(window)
  PrimitiveValidateResult(result, metrics)
  return result
}

func RoundedResizeRequireFirstFrame(result WindowReadbackResult,
  metrics WindowMetrics, iteration int32) {
    PrimitiveRequirePixelNear(result.Pixels, result.Width, metrics,
      float64(metrics.NativeWidth) * 0.5,
      float64(metrics.NativeHeight) * 0.5,
      uint8(48), uint8(208), uint8(112), 8,
      "rounded_resize_child_" + iteration.ToString())
    PrimitiveRequirePixelNear(result.Pixels, result.Width, metrics,
      1.0, 1.0, uint8(12), uint8(20), uint8(32), 8,
      "rounded_resize_corner_" + iteration.ToString())
  }

func RunRoundedResizeFirstFrameSmoke() {
  let capturedError = StringWriter()
  let originalError = Console.Error
  var window Window? = nil
  try {
    Console.SetError(capturedError)
    let opened = Window{
      Title: "Goo rounded resize first frame gate",
      Size: LayoutSize(300, 170),
      VSync: false,
      Background: Color.Rgb(12, 20, 32),
      Root: RoundedResizeFirstFrameCell{},
    }
    window = opened
    opened.Open()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    WindowReadbackTestFixture.ForceRender(opened, 0.0)

    let widths = []int32{ 244, 332, 276, 360, 245 }
    let heights = []int32{ 142, 188, 154, 202, 143 }
    var iteration int32 = 0
    while iteration < widths.Length {
      let width = widths[iteration]
      let height = heights[iteration]
      let scale = iteration == 4 ? 1.5 : 1.0
      let pixelWidth = int32(Math.Ceiling(float64(width) * scale))
      let pixelHeight = int32(Math.Ceiling(float64(height) * scale))
      Require(WindowReadbackTestFixture.Resize(
        opened, width, height, pixelWidth, pixelHeight),
        "Rounded resize synthetic resize failed at " + iteration.ToString())
      WindowReadbackTestFixture.UpdateTreeOnly(opened, 0.0)
      let metrics = WindowReadbackTestFixture.Metrics(opened)
      Require(metrics.NativeWidth == width && metrics.NativeHeight == height
          && metrics.FramebufferWidth == pixelWidth && metrics.FramebufferHeight == pixelHeight,
        "Rounded resize metrics were incorrect at " + iteration.ToString())
      let result = RoundedResizeCaptureFirstFrame(opened, metrics)
      RoundedResizeRequireFirstFrame(result, metrics, iteration)
      let corner = int32(result.Height - 1u) * int32(result.RowBytes) + int32(result.Width - 1u) * 4
      Require(result.Pixels[corner + 3] == uint8(255),
        "Rounded resize left an uncovered framebuffer edge at " + iteration.ToString())
      guard let target = WindowReadbackTestFixture.CaptureTarget(opened) else {
        throw InvalidOperationException("Resize target is unavailable")
      }
      let idleFrame = target.DiagnosticFrameIdForTest()
      let retirementDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
      while target.RetirementWorkPending && Stopwatch.GetTimestamp() < retirementDeadline {
        Require(WindowReadbackTestFixture.SchedulerWaitMs(opened,
          float64(Stopwatch.GetTimestamp())) <= 1,
          "Retired swapchain did not schedule idle service")
        WindowReadbackTestFixture.PollQueueCompletion(opened)
        Thread.Yield()
      }
      Require(!target.RetirementWorkPending, "Swapchain remained retired while idle")
      Require(target.DiagnosticFrameIdForTest() == idleFrame,
        "Swapchain retirement rendered an extra frame")
      let counts = DiagnosticExcerpt(capturedError.ToString(), "swapchain")
      let imageCount = DiagnosticField(counts, "swapchainLiveImageCount") ?? 0uL
      Require(DiagnosticField(counts, "swapchainLiveCount") == 1uL
          && imageCount > 0uL
          && DiagnosticField(counts, "swapchainRetiredCount") == 0uL
          && DiagnosticField(counts, "swapchainRetiredImageCount") == 0uL
          && DiagnosticField(counts, "swapchainEstimatedPayloadBytes")
            == uint64(pixelWidth) * uint64(pixelHeight) * 4uL * imageCount,
        "Idle swapchain diagnostics did not report one live generation and no retired images: " + counts)
      iteration++
    }

    Require(WindowReadbackTestFixture.RequestCount(opened) == uint64(widths.Length)
        && WindowReadbackTestFixture.CompletionCount(opened) == uint64(widths.Length),
      "Rounded resize readback lifecycle counts are incorrect")
    opened.RequestClose()
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    Require(!opened.IsOpen, "Rounded resize first frame window did not close")
    Require(WindowReadbackTestFixture.ResidentResourceBytes(opened) == 0uL,
      "Rounded resize readback resources remain resident after close")
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        active.RequestClose()
        WindowReadbackTestFixture.ForceRender(active, 0.0)
      }
    }
  }
  ReadbackValidateCommonDiagnostics(capturedError.ToString())
  Console.WriteLine("rounded-resize-first-frame-gate: covered_submitted=1 uncovered_deferred=1 resizes=5 first_frames=5 children=visible corners=rounded edges=covered close=1")
}

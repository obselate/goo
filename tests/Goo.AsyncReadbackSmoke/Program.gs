package GooAsyncReadbackSmoke

import Goo
import System
import System.Diagnostics
import System.IO
import System.Threading

internal sealed class EmptySmokeCell : Cell {
  protected override func Build() Blob -> Container{}
}

class ReadbackSmokeCell : Cell {
  shared {
    let Root ElementHandle = ElementHandle{}
  }

  protected override func Build() Blob -> Container() {.Width: Length.Percent(100),.Height: Length.Percent(100),.Handle: ReadbackSmokeCell.Root,.Position: PositionType.Relative,.BackgroundColor: Color.Rgb(12, 20, 32),
    Container() {.Position: PositionType.Absolute,.Left: 8,.Top: 8,.Width: 48,.Height: 40,.Opacity: 0.5,
      Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            BackgroundColor: Color.Rgb(220, 40, 64),
          },
          Container{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            BackgroundColor: Color.Rgb(40, 80, 220),
      },
    },
  }
}

func Require(condition bool, message string) {
  if !condition {
    throw InvalidOperationException(message)
  }
}

func DiagnosticField(line string, name string) uint64? {
  let marker = "\"" + name + "\":"
  let fieldIndex = line.IndexOf(marker)
  if fieldIndex < 0 {
    return nil
  }
  let valueStart = fieldIndex + marker.Length
  let remaining = line.Substring(valueStart)
  let commaIndex = remaining.IndexOf(",")
  let valueText = if commaIndex < 0 {
    remaining.TrimEnd('}')
  } else {
    remaining.Substring(0, commaIndex)
  }
  try {
    return UInt64.Parse(valueText)
  } catch (error Exception) {
    return nil
  }
}

func DiagnosticCounter(diagnostics string, name string) uint64 {
  let marker = "\"kind\":\"counters\""
  let countersIndex = diagnostics.LastIndexOf(marker)
  if countersIndex < 0 {
    return 0uL
  }
  let lineEnd = diagnostics.IndexOf("\n", countersIndex)
  let line = if lineEnd < 0 {
    diagnostics.Substring(countersIndex)
  } else {
    diagnostics.Substring(countersIndex, lineEnd - countersIndex)
  }
  let value = DiagnosticField(line, name)
  return if let result = value { result } else { 0uL }
}

func DiagnosticExcerpt(diagnostics string, kind string) string {
  let marker = "{\"kind\":\"" + kind + "\""
  let start = diagnostics.LastIndexOf(marker)
  if start < 0 {
    return "missing"
  }
  let lineEnd = diagnostics.IndexOf("\n", start)
  let line = if lineEnd < 0 {
    diagnostics.Substring(start)
  } else {
    diagnostics.Substring(start, lineEnd - start)
  }
  return if line.Length > 512 { line.Substring(0, 512) } else { line }
}

func ReadbackOpenCell(root ReadbackSmokeCell) Window {
  let opened = Window{
    Title: "Goo Readback async readback",
    Size: LayoutSize(64, 64),
    Decorated: !RendererSelection.Software,
    VSync: false,
    Root: root,
  }
  opened.Open()
  return opened
}

func ReadbackAwaitReadbackReady(window Window, timeoutMs int32) {
  let timeoutTicks = int64(float64(Stopwatch.Frequency) * float64(timeoutMs) / 1000.0)
  let start = Stopwatch.GetTimestamp()
  while Stopwatch.GetTimestamp() - start < timeoutTicks {
    let status = WindowReadbackTestFixture.Poll(window)
    if status == VkConstants.VK_SUCCESS {
      return
    }
    Require(status == VkConstants.VK_NOT_READY,
      "Readback completion failed: " + status.ToString())
    Thread.Yield()
  }
  throw InvalidOperationException("Readback did not become ready within the timeout")
}

func ReadbackRequestReadbackUntilAccepted(window Window, width uint32, height uint32) {
  let timeoutTicks = int64(float64(Stopwatch.Frequency) * 15.0)
  let start = Stopwatch.GetTimestamp()
  var status = WindowReadbackTestFixture.Request(window, width, height)
  while status == WindowReadbackRequestStatus.Busy
    || status == WindowReadbackRequestStatus.NotReady{
      let elapsed = Stopwatch.GetTimestamp() - start
      if elapsed >= timeoutTicks {
        throw InvalidOperationException(
          "Readback request did not become accepted within the timeout")
      }
      let remainingMs = int32(Math.Max(1L, (timeoutTicks - elapsed) * 1000L / Stopwatch.Frequency))
      WindowReadbackTestFixture.Pump(window, 0.0)
      WindowReadbackTestFixture.CompleteRenderWork(window, Math.Min(remainingMs, 250))
      status = WindowReadbackTestFixture.Request(window, width, height)
    }
  Require(status == WindowReadbackRequestStatus.Accepted,
    "Readback request was not accepted: " + status.ToString())
}

func ReadbackTakeReadback(window Window) WindowReadbackResult {
  let result = WindowReadbackTestFixture.Take(window)
  if let ready = result {
    return ready
  }
  throw InvalidOperationException("Readback result was unavailable after completion")
}

func ReadbackCloseWindow(window Window) {
  if !window.IsOpen { return }
  WindowReadbackTestFixture.DrainWindowQueue(window, 10000)
  window.RequestClose()
  let deadline = Stopwatch.GetTimestamp() + int64(Stopwatch.Frequency) * 5L
  WindowReadbackTestFixture.ForceRender(window, 0.0)
  while window.IsOpen && Stopwatch.GetTimestamp() < deadline {
    Thread.Sleep(5)
    WindowReadbackTestFixture.ForceRender(window, 0.0)
  }
}

func ReadbackBeginReadback(window Window, metrics WindowMetrics) int64 {
  let requestStart = Stopwatch.GetTimestamp()
  ReadbackRequestReadbackUntilAccepted(window, uint32(metrics.FramebufferWidth), uint32(metrics.FramebufferHeight))
  return requestStart
}

func ReadbackValidateReadbackResult(result WindowReadbackResult, metrics WindowMetrics) {
  let fbW = uint32(metrics.FramebufferWidth)
  let fbH = uint32(metrics.FramebufferHeight)
  let expectedBytes = int32(fbW * fbH * 4u)
  Require(result.Width == fbW && result.Height == fbH,
    "Readback result extent does not match framebuffer: "
    + result.Width.ToString() + "x" + result.Height.ToString()
    + " vs " + fbW.ToString() + "x" + fbH.ToString())
  Require(result.RowBytes == fbW * 4u,
    "Readback result row bytes are not " + (fbW * 4u).ToString())
  if let vulkan = result as VulkanReadbackResult? {
    Require(int32(vulkan.Format) == 37,
      "Readback result format is not VK_FORMAT_R8G8B8A8_UNORM")
    Require(vulkan.Generation > 0uL && vulkan.SubmissionSerial > 0uL,
      "Readback result identity is invalid")
  }
  Require(result.Premultiplied && !result.OriginBottomLeft && result.SrgbEncoded,
    "Readback result metadata is invalid")
  let pixels = result.Pixels
  Require(pixels.Length == expectedBytes,
    "Readback result byte count does not match framebuffer RGBA8")
  let topLeftPx = PrimitiveLogicalPixel(pixels, fbW, metrics, 0.0, 0.0)
  let topLeft = PrimitivePixelText(topLeftPx)
  Require((topLeftPx[0] == uint8(12) || topLeftPx[0] == uint8(13))
      && topLeftPx[1] == uint8(20)
      && topLeftPx[2] == uint8(32)
      && topLeftPx[3] == uint8(255),
    "Readback top-left pixel is incorrect: " + topLeft)
  let centerPx = PrimitiveLogicalPixel(pixels, fbW, metrics, 32.0, 32.0)
  let center = PrimitivePixelText(centerPx)
  Require(Math.Abs(int32(centerPx[0]) - 116) <= 1
      && Math.Abs(int32(centerPx[1]) - 30) <= 1
      && Math.Abs(int32(centerPx[2]) - 48) <= 1
      && centerPx[3] == uint8(255),
    "Readback center pixel is incorrect: " + center)
}

func ReadbackValidateCommonDiagnostics(diagnostics string) {
  ReadbackValidateCommonDiagnostics(diagnostics, 0uL)
}

func ReadbackValidateCommonDiagnostics(diagnostics string, expectedResultFailureCount uint64) {
  Require(!diagnostics.Contains("\"kind\":\"fatal\""),
    "Readback render emitted a fatal diagnostic: "
    + DiagnosticExcerpt(diagnostics, "fatal")
    + " validation=" + DiagnosticExcerpt(diagnostics, "validation")
    + " validationError=" + DiagnosticExcerpt(diagnostics, "\"severity\":4096"))
  Require(DiagnosticCounter(diagnostics, "validationErrorCount") == 0uL,
    "Readback render validation error counter is nonzero: "
    + DiagnosticExcerpt(diagnostics, "validation"))
  let resultFailureCount = DiagnosticCounter(diagnostics, "resultFailureCount")
  Require(resultFailureCount == expectedResultFailureCount,
    "Readback render result failure count is " + resultFailureCount.ToString()
    + ", expected " + expectedResultFailureCount.ToString())
  Require(DiagnosticCounter(diagnostics, "vulkanObjectCount") == 0uL,
    "Readback render leaked Vulkan objects")
}

func RunReadbackSmoke() {
  let software = RendererSelection.Software
  if !software {
    WindowReadbackTestFixture.VerifyCandidateStartup(ReadbackSmokeCell{})
  }
  let root = ReadbackSmokeCell{}
  let capturedError = StringWriter()
  let originalError = Console.Error
  Console.SetError(capturedError)
  var window Window? = nil
  var residentBeforeClose uint64 = 0uL
  var fbW uint32 = 64u
  var fbH uint32 = 64u
  try {
    let opened = ReadbackOpenCell(root)
    window = opened
    WindowReadbackTestFixture.ForceRender(opened, 0.0)
    if software && opened.Size != LayoutSize(64, 64) {
      opened.Size = LayoutSize(64, 64)
      WindowReadbackTestFixture.StabilizeNativeMetrics(opened)
    }
    var frame int32 = 0
    while frame < 8 {
      WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
      frame = frame + 1
    }
    if !software {
      WindowReadbackTestFixture.CaptureTarget(opened)!!.VerifySwapchainCreationRecoveryForTest()
      WindowReadbackTestFixture.CaptureTarget(opened)!!.VerifyEncodedSurfaceForTest()
      WindowReadbackTestFixture.ForceRender(opened, 0.0)
    }
    let metrics = WindowReadbackTestFixture.Metrics(opened)
    fbW = uint32(metrics.FramebufferWidth)
    fbH = uint32(metrics.FramebufferHeight)
    Require(ReadbackSmokeCell.Root.IsMounted
        && ReadbackSmokeCell.Root.BorderBox.Width == 64.0
        && ReadbackSmokeCell.Root.BorderBox.Height == 64.0,
      "Readback render smoke did not retain 64x64 geometry")
    let _ = ReadbackBeginReadback(opened, metrics)
    ReadbackAwaitReadbackReady(opened, 30000)
    let result = ReadbackTakeReadback(opened)
    ReadbackValidateReadbackResult(result, metrics)
    if software {
      ReadbackCloseWindow(opened)
      Require(!opened.IsOpen, "Readback render smoke window did not close")
      Console.WriteLine("readback: width=" + fbW.ToString() + " height=" + fbH.ToString()
        + " row_bytes=" + result.RowBytes.ToString() + " bytes=" + result.Pixels.Length.ToString()
        + " origin=top-left premultiplied=1 close=1")
      return
    }
    Require(WindowReadbackTestFixture.RequestCount(opened) == 1uL
        && WindowReadbackTestFixture.CompletionCount(opened) == 1uL,
      "Readback request and completion counts are incorrect")
    residentBeforeClose = WindowReadbackTestFixture.ResidentResourceBytes(opened)
    Require(residentBeforeClose >= uint64(fbW) * uint64(fbH) * 4uL,
      "Readback staging resources are not resident after completion")
    ReadbackCloseWindow(opened)
    Require(!opened.IsOpen, "Readback render smoke window did not close")
  } finally {
    Console.SetError(originalError)
    if let active = window {
      if active.IsOpen {
        ReadbackCloseWindow(active)
      }
    }
  }
  let diagnostics = capturedError.ToString()
  ReadbackValidateCommonDiagnostics(diagnostics)
  var creationFailures int32
  for line in diagnostics.Split('\n') {
    if !line.StartsWith("{\"kind\":\"trace\",") { continue }
    using let record = System.Text.Json.JsonDocument.Parse(line)
    let entry = record.RootElement
    if entry.GetProperty("event").GetUInt64() != 120uL
      || entry.GetProperty("severity").GetUInt64() != 1uL { continue }
    Require(entry.GetProperty("result").GetInt32() == (if creationFailures == 0 { int32(VkConstants.VK_ERROR_OUT_OF_DATE_KHR) } else { 0 })
        && entry.GetProperty("value0").GetUInt64() == 0uL
        && (entry.GetProperty("value1").GetUInt64() != 0uL) == (creationFailures == 0)
        && entry.GetProperty("requestedWidth").GetUInt32() == fbW
        && entry.GetProperty("requestedHeight").GetUInt32() == fbH,
      "Swapchain creation diagnostics lost the native result, handles or extent")
    creationFailures++
  }
  Require(creationFailures == 2,
    "Swapchain creation failure diagnostics count is " + creationFailures.ToString()
    + ", traceDropped=" + DiagnosticCounter(diagnostics, "traceDropped").ToString())
  Console.WriteLine("readback: frames=9 width=" + fbW.ToString() + " height=" + fbH.ToString()
    + " bytes=" + (uint64(fbW) * uint64(fbH) * 4uL).ToString() + " resource_resident_before_close="
    + residentBeforeClose.ToString() + " cleanup=1 close=1")
}

func PrimitivePixelIndex(width uint32, x int32, y int32) int32 -> int32((uint64(y) * uint64(width) + uint64(x)) * 4uL)

func PrimitiveLogicalPixel(pixels []uint8, width uint32, metrics WindowMetrics,
  x float64, y float64) []uint8{
    let scaleX = if metrics.DisplayScaleX > 0.0 { metrics.DisplayScaleX } else { 1.0 }
    let scaleY = if metrics.DisplayScaleY > 0.0 { metrics.DisplayScaleY } else { 1.0 }
    let px = int32(Math.Floor(x * scaleX))
    let py = int32(Math.Floor(y * scaleY))
    let index = PrimitivePixelIndex(width, px, py)
    return []uint8{
      pixels[index],
      pixels[index + 1],
      pixels[index + 2],
      pixels[index + 3],
    }
  }

func PrimitivePixelText(pixel []uint8) string -> pixel[0].ToString() + "/" + pixel[1].ToString() + "/"
  + pixel[2].ToString() + "/" + pixel[3].ToString()

func PrimitiveNear(pixel []uint8, red uint8, green uint8, blue uint8,
  tolerance int32) bool -> Math.Abs(int32(pixel[0]) - int32(red)) <= tolerance
  && Math.Abs(int32(pixel[1]) - int32(green)) <= tolerance
  && Math.Abs(int32(pixel[2]) - int32(blue)) <= tolerance
  && pixel[3] >= uint8(240)

func PrimitiveRequirePixelNear(pixels []uint8, width uint32, metrics WindowMetrics,
  x float64, y float64, red uint8, green uint8, blue uint8, tolerance int32,
  name string) {
    let pixel = PrimitiveLogicalPixel(pixels, width, metrics, x, y)
    if !PrimitiveNear(pixel, red, green, blue, tolerance) {
      throw InvalidOperationException("Primitive pixel " + name + " at "
        + x.ToString() + "," + y.ToString() + " was "
        + PrimitivePixelText(pixel))
    }
  }

func PrimitiveRequirePixelDifferent(pixels []uint8, width uint32, metrics WindowMetrics,
  x float64, y float64, red uint8, green uint8, blue uint8, tolerance int32,
  name string) {
    let pixel = PrimitiveLogicalPixel(pixels, width, metrics, x, y)
    let distance = Math.Abs(int32(pixel[0]) - int32(red))
      + Math.Abs(int32(pixel[1]) - int32(green))
      + Math.Abs(int32(pixel[2]) - int32(blue))
    if distance <= tolerance {
      throw InvalidOperationException("Primitive pixel " + name
        + " did not change: " + PrimitivePixelText(pixel))
    }
  }

func RequireTextCoverage(pixels []uint8, width uint32, metrics WindowMetrics,
  left int32, top int32, right int32, bottom int32, name string) {
    var covered int32 = 0
    var y = top
    while y <= bottom {
      var x = left
      while x <= right {
        let pixel = PrimitiveLogicalPixel(pixels, width, metrics, float64(x), float64(y))
        if pixel[0] >= uint8(180) && pixel[1] >= uint8(180)
          && pixel[2] >= uint8(180) && pixel[3] >= uint8(240) {
            covered = covered + 1
          }
        x = x + 1
      }
      y = y + 1
    }
    if covered < 3 {
      throw InvalidOperationException("Readback text " + name
        + " did not produce white coverage: " + covered.ToString())
    }
  }

func PrimitiveValidateResult(result WindowReadbackResult, metrics WindowMetrics) {
  let expectedBytes = uint64(result.Width) * uint64(result.Height) * 4uL
  Require(result.Width == uint32(metrics.FramebufferWidth)
      && result.Height == uint32(metrics.FramebufferHeight),
    "Primitive readback extent does not match the framebuffer")
  Require(result.RowBytes == result.Width * 4u,
    "Primitive readback row bytes are incorrect")
  Require(uint64(result.Pixels.Length) == expectedBytes,
    "Primitive readback byte count is incorrect")
  Require(result.Premultiplied && !result.OriginBottomLeft && result.SrgbEncoded,
    "Primitive readback metadata is incorrect")
  if let vulkan = result as VulkanReadbackResult? {
    Require(int32(vulkan.Format) == 37, "Primitive readback metadata is incorrect")
    Require(vulkan.Generation > 0uL && vulkan.SubmissionSerial > 0uL,
      "Primitive readback identity is invalid")
  }
}

func PrimitiveReadback(window Window, metrics WindowMetrics) WindowReadbackResult {
  Require(metrics.FramebufferWidth > 0 && metrics.FramebufferHeight > 0,
    "Primitive framebuffer metrics are invalid")
  ReadbackRequestReadbackUntilAccepted(window, uint32(metrics.FramebufferWidth),
    uint32(metrics.FramebufferHeight))
  ReadbackAwaitReadbackReady(window, 10000)
  let result = ReadbackTakeReadback(window)
  PrimitiveValidateResult(result, metrics)
  return result
}

func RunLayerWindowCloseSuite() {
  LayerStillImageSmoke.Run(nil)
  LayerWindowCloseSmoke.Run()
  for script in []string{"test_layer_window_resize.py", "test_window_input_region.py", "test_layer_window_failure.py"} {
    let usesSway = script == "test_window_input_region.py"
    let info = ProcessStartInfo(usesSway ? "bash" : "python3")
    if usesSway {
      info.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "with-headless-wayland.sh"))
      info.ArgumentList.Add("python3")
      info.Environment.Remove("GOO_HEADLESS_PRIVATE_BUS")
      info.Environment["GOO_WAYLAND_COMPOSITOR"] = "sway"
    }
    info.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, script))
    info.ArgumentList.Add(Path.Combine(AppContext.BaseDirectory, "Goo.AsyncReadbackSmoke.dll"))
    using let fixture = Process.Start(info)!!
    fixture.WaitForExit()
    Require(fixture.ExitCode == 0, "$script failed")
  }
}

func RunAllReadbackSuites() {
  RunReadbackSmoke()
  ProfilerSmoke.Run()
  RunBackdropBlurSmoke()
  RunPaintCacheAndBackdropSmoke()
  RunShaderEffectSmoke()
  RunShaderGeneratorSmoke()
  RunFragmentCorrectnessSmoke()
  RunSvgCorpusSmoke()
  RunNonScalingStrokeSmoke()
  DiagnosticCaptureFixture.Run()
  EmbeddedHostSmoke.Run()
  RunClipCaptureSmoke()
  RunHideResourcesSmoke()
  RunHiddenDeviceRecoverySmoke()
  RunPendingDeviceRecoverySmoke()
  RunZeroExtentDeviceRecoverySmoke()
  RunPartialRedrawSmoke()
  RunRetainedFrameEqualitySmoke()
  RunGlyphUploadSmoke()
  RunScrollbarSmoke()
  RunScrollPlacementSmoke()
  RunPortalCaptureSmoke()
  RunPixelEdgeSmoke()
  RunRoundedResizeFirstFrameSmoke()
  RunPathAtlasGrowthSmoke()
  RunImageFileSmoke()
  RunImageStagingSmoke()
  RunImageBudgetPressureSmoke()
  RunTransparentWindowSmoke()
  RunBatchedUiAndScissorSmoke()
  Require(VulkanProofFixture.Run() == 0, "VulkanProofFixture failed")
}

func ReadCliValue(args []string, index int32, flag string) string {
  Require(index + 1 < args.Length, flag + " requires a value")
  return args[index + 1]
}

Application.Configure("Goo Readback async readback smoke", "0.1.0", "io.github.obselate.goo.readback.readback")
WindowReadbackTestFixture.SetReducedMotionOverride(false)
VulkanDiagnostics.Enabled = true
let fontPath = Path.Combine(AppContext.BaseDirectory, "VendSans-VariableFont_wght.ttf")
Require(File.Exists(fontPath), "Readback gate font asset is missing: " + fontPath)
using let gateFont = FontSource.FromMemory("ReadbackGateFont", File.ReadAllBytes(fontPath))
gateFont.Register()

let cli = Environment.GetCommandLineArgs()
var selectedCase string? = nil
var failureMode string? = nil
var expectStillImage string? = nil
var rendererSpecified = false
var selection = RendererSelectionSmokeOptions{}
var argIndex = 1
while argIndex < cli.Length {
  let arg = cli[argIndex]
  if arg == "--case" {
    selectedCase = ReadCliValue(cli, argIndex, "--case")
    argIndex += 2
  } else if arg == "--renderer" {
    let value = ReadCliValue(cli, argIndex, "--renderer")
    Application.Renderer = switch value {
      case "auto": RendererPreference.Automatic
      case "vulkan": RendererPreference.Vulkan
      case "software": RendererPreference.Software
      case _: throw ArgumentException("Unsupported --renderer value: " + value)
    }
    rendererSpecified = true
    argIndex += 2
  } else if arg == "--report-software-coverage" {
    WindowReadbackTestFixture.ReportSoftwareCoverage = true
    argIndex += 1
  } else if arg == "--mode" {
    failureMode = ReadCliValue(cli, argIndex, "--mode")
    argIndex += 2
  } else if arg == "--expect" {
    let expected = ReadCliValue(cli, argIndex, "--expect")
    Require(expected == "swapchain" || expected == "shm" || expected == "dmabuf",
      "Unsupported --expect value: " + expected)
    expectStillImage = expected
    argIndex += 2
  } else if arg == "--expected" {
    selection.Expected = ReadCliValue(cli, argIndex, "--expected")
    argIndex += 2
  } else if arg == "--api" {
    selection.ApiPreference = ReadCliValue(cli, argIndex, "--api")
    argIndex += 2
  } else if arg == "--fault" {
    selection.Fault = ReadCliValue(cli, argIndex, "--fault")
    argIndex += 2
  } else if arg == "--presentation" {
    selection.Presentation = ReadCliValue(cli, argIndex, "--presentation")
    argIndex += 2
  } else if arg == "--idle" {
    selection.CheckIdle = true
    argIndex += 1
  } else if arg == "--hold" {
    selection.Hold = true
    argIndex += 1
  } else if arg == "--failover" {
    selection.Failover = ReadCliValue(cli, argIndex, "--failover")
    argIndex += 2
  } else if arg == "--handoff" {
    selection.Handoff = ReadCliValue(cli, argIndex, "--handoff")
    argIndex += 2
  } else {
    throw ArgumentException("Unknown argument: " + arg)
  }
}

if let name = selectedCase {
  switch name {
    case "readback": RunReadbackSmoke()
    case "software-offscreen": RunSoftwareOffscreenSmoke()
    case "renderer-selection": RunRendererSelectionSmoke(selection)
    case "backdrop-blur": RunBackdropBlurSmoke()
    case "paint-cache": RunPaintCacheAndBackdropSmoke()
    case "shader-effect": RunShaderEffectSmoke()
    case "shader-generator": RunShaderGeneratorSmoke()
    case "fragment-correctness": RunFragmentCorrectnessSmoke()
    case "svg-corpus": RunSvgCorpusSmoke()
    case "non-scaling-stroke": RunNonScalingStrokeSmoke()
    case "diagnostic-capture": DiagnosticCaptureFixture.Run()
    case "profiler": ProfilerSmoke.Run()
    case "embedded-host": EmbeddedHostSmoke.Run()
    case "clip-capture": RunClipCaptureSmoke()
    case "hide-resources": RunHideResourcesSmoke()
    case "hidden-device-recovery": RunHiddenDeviceRecoverySmoke()
    case "pending-device-recovery": RunPendingDeviceRecoverySmoke()
    case "zero-extent-device-recovery": RunZeroExtentDeviceRecoverySmoke()
    case "partial-redraw": RunPartialRedrawSmoke()
    case "retained-frame-equality": RunRetainedFrameEqualitySmoke()
    case "glyph-upload": RunGlyphUploadSmoke()
    case "scrollbar": RunScrollbarSmoke()
    case "scroll-placement": RunScrollPlacementSmoke()
    case "portal-capture": RunPortalCaptureSmoke()
    case "pixel-edge": RunPixelEdgeSmoke()
    case "rounded-overflow": RunRoundedOverflowCoverageSmoke()
    case "rounded-resize": RunRoundedResizeFirstFrameSmoke()
    case "path-atlas-growth": RunPathAtlasGrowthSmoke()
    case "image-file": RunImageFileSmoke()
    case "image-staging": RunImageStagingSmoke()
    case "image-budget-pressure": RunImageBudgetPressureSmoke()
    case "transparent-window": RunTransparentWindowSmoke()
    case "batched-ui": RunBatchedUiAndScissorSmoke()
    case "vulkan-proof": Require(VulkanProofFixture.Run() == 0, "VulkanProofFixture failed")
    case "layer-window-close": RunLayerWindowCloseSuite()
    case "layer-window-resize": LayerWindowCloseSmoke.RunResize()
    case "window-input-region": LayerWindowCloseSmoke.RunInputRegion()
    case "layer-still-image": LayerStillImageSmoke.Run(expectStillImage)
    case "layer-window-failure": {
      Require(failureMode == "protocol" || failureMode == "disconnect",
        "layer-window-failure requires --mode protocol or disconnect")
      LayerWindowCloseSmoke.RunFailure(failureMode == "protocol")
    }
    case _: throw ArgumentException("Unknown readback smoke case: " + name)
  }
} else {
  if !rendererSpecified { Application.Renderer = RendererPreference.Vulkan }
  RunAllReadbackSuites()
}

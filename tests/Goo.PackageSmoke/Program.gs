package GooPackageSmoke

import Goo
import Goo.Embedding
import System
import System.IO
import System.Linq
import System.Reflection
import System.Threading
import System.Threading.Tasks

internal class EmptySmokeCell : Cell {
  protected override func Build() Blob -> Container{}
}

class SmokeCell : Cell {
  internal var TextValue string
  private let imageProvider ImageSourceProvider
  private let backgroundProvider ImageSourceProvider

  shared {
    let Root ElementHandle = ElementHandle{}
    let Viewport ElementHandle = ElementHandle{}
    let ScrollLeaf ElementHandle = ElementHandle{}
  }

  init(imageProvider ImageSourceProvider, backgroundProvider ImageSourceProvider) {
    TextValue = "Goo Vulkan text"
    this.imageProvider = imageProvider
    this.backgroundProvider = backgroundProvider
  }

  internal func Refresh() { Rebuild() }

  protected override func Build() Blob {
    let imageSource = imageProvider
    let backgroundSource = backgroundProvider
    return Container{
      Width: Length.Percent(100), Height: Length.Percent(100), Handle: SmokeCell.Root, Padding: 12, Gap: 8,
      Position: PositionType.Relative, BackgroundColor: Color.Rgb(12, 20, 32),
      Text{ Content: TextValue, FontSize: 24, Color: Color.White },
      Container{
        Width: 224, Height: 48, BackgroundImageSource: backgroundSource, BackgroundImageFit: ContentFit.Cover,
        BorderStyle: BorderStyle.Solid, BorderWidth: 2,
        BorderColor: Edges[Color](Color.Rgb(236, 128, 64), Color.Rgb(128, 236, 96), Color.Rgb(64, 160, 236), Color.Rgb(212, 96, 212)),
        Image{ Width: 96, Height: 48, Source: imageSource, Fit: ContentFit.Contain },
      },
      Container{
        Width: 224, Height: 48, BorderRadius: 12,
        BoxShadow: BoxShadow{ OffsetX: 3, OffsetY: 4, Blur: 6, Spread: 1, Color: Color.Rgba(0, 0, 0, 160) },
        BackgroundGradient: LinearGradient(90.0, []GradientStop{
          GradientStop{ Offset: 0.0, Color: Color.Rgb(24, 68, 132) },
          GradientStop{ Offset: 0.3, Color: Color.Rgb(46, 126, 196) },
          GradientStop{ Offset: 0.7, Color: Color.Rgb(88, 172, 210) },
          GradientStop{ Offset: 1.0, Color: Color.Rgb(38, 92, 152) },
        }),
      },
      Container{
        Width: 224, Height: 48, BorderRadius: 12,
        BackgroundGradient: RadialGradient(0.5, 0.5, 0.5, []GradientStop{
          GradientStop{ Offset: 0.0, Color: Color.Rgb(232, 178, 78) },
          GradientStop{ Offset: 1.0, Color: Color.Rgb(128, 54, 92) },
        }),
      },
      Container{
        Width: 224, Height: 20, BorderStyle: BorderStyle.Dashed,
        BorderWidth: Edges{Top: 3, Right: 4, Bottom: 2, Left: 5},
        BorderColor: Edges[Color]{Top: Color.Rgb(224, 72, 72), Right: Color.Rgb(72, 224, 128), Bottom: Color.Rgb(72, 128, 224), Left: Color.Rgb(224, 184, 72)},
      },
      Container{
        Width: 224, Height: 20, BorderStyle: BorderStyle.Dotted,
        BorderWidth: Edges{Top: 2, Right: 3, Bottom: 4, Left: 3},
        BorderColor: Edges[Color]{Top: Color.Rgb(236, 128, 64), Right: Color.Rgb(128, 236, 96), Bottom: Color.Rgb(64, 160, 236), Left: Color.Rgb(212, 96, 212)},
      },
      Container{
        Position: PositionType.Absolute, Left: 236, Top: 8, Width: 72, Height: 156,
        Container{
          Position: PositionType.Absolute, Width: 28, Height: 28, Transform: Transform{ TranslateX: 2, TranslateY: 2 },
          Container{ Width: 12, Height: 12, Transform: Transform{ TranslateX: 3, TranslateY: 3 }, BackgroundColor: Color.Rgb(46, 126, 196) },
        },
        Container{
          Position: PositionType.Absolute, Top: 36, Width: 64, Height: 48, Overflow: Overflow.Scroll, Handle: SmokeCell.Viewport,
          Container{
            Width: 120, Height: 40, Overflow: Overflow.Hidden,
            Container{ Width: 20, Height: 20, Handle: SmokeCell.ScrollLeaf, BackgroundColor: Color.Rgb(28, 180, 92) },
          },
        },
        Container{ Position: PositionType.Absolute, Top: 90, Width: 16, Height: 16, Visibility: Visibility.Hidden, BackgroundColor: Color.Rgb(210, 30, 30) },
        Container{ Position: PositionType.Absolute, Left: 20, Top: 90, Width: 16, Height: 16, Opacity: 0.5, BackgroundColor: Color.Rgb(220, 180, 20) },
        Container{ Position: PositionType.Absolute, Left: 40, Width: 24, Height: 24, ZIndex: -1, BackgroundColor: Color.Rgb(20, 60, 220) },
        Container{ Position: PositionType.Absolute, Left: 40, Width: 24, Height: 24, ZIndex: 1, BackgroundColor: Color.Rgb(220, 40, 40) },
      },
    }
  }
}

public class VersionedImageProvider : ImageSourceProvider {
  private let gate object
  private var version uint64
  private var currentLease ImageSourceLease?
  private var staleLease ImageSourceLease?
  private var acquireCount int32
  private var releasedCount int32

  init() {
    gate = Object()
    version = 1uL
  }

  public prop ContentVersion uint64 {
    get {
      var result uint64
      lock gate { result = version }
      return result
    }
  }

  public event ContentChanged Action

  public prop AcquireCount int32 {
    get {
      var result int32
      lock gate { result = acquireCount }
      return result
    }
  }

  public prop ReleasedCount int32 {
    get {
      var result int32
      lock gate { result = releasedCount }
      return result
    }
  }

  public func Acquire() ImageSourceLease {
    let lease = ImageSourceLease()
    lease.Released += func() {
      lock gate { releasedCount = releasedCount + 1 }
    }
    lock gate {
      if let current = currentLease { staleLease = current }
      currentLease = lease
      acquireCount = acquireCount + 1
    }
    return lease
  }

  public func CompleteCurrent(source ImageSource) bool {
    var lease ImageSourceLease?
    lock gate {
      lease = currentLease
      if let current = currentLease { staleLease = current }
      currentLease = nil
    }
    guard let current = lease else { return false }
    return current.Complete(source)
  }

  public func CompleteStale(source ImageSource) bool {
    var lease ImageSourceLease?
    lock gate { lease = staleLease }
    guard let current = lease else { return false }
    return current.Complete(source)
  }

  public func FailCurrent() bool {
    var lease ImageSourceLease?
    lock gate {
      lease = currentLease
      if let current = currentLease { staleLease = current }
      currentLease = nil
    }
    guard let current = lease else { return false }
    return current.Fail()
  }

  public func CompleteAndAdvanceAsync(source ImageSource) Thread {
    let worker = Thread(func() {
      CompleteCurrent(source)
      Advance()
    })
    worker.Start()
    return worker
  }

  public func Advance() {
    var changed Action?
    lock gate {
      if version == UInt64.MaxValue { throw InvalidOperationException("Image provider version overflow") }
      version = version + 1uL
      changed = ContentChanged
    }
    changed?.Invoke()
  }
}

func CloseWindow(window Window) bool {
  if !window.IsOpen { return true }
  window.RequestClose()
  Application.Run(window)
  return !window.IsOpen
}

func VerifyImageDecode() {
  let png = []uint8{
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 1, 8, 6, 0, 0, 0,
    244, 34, 127, 138, 0, 0, 0, 14, 73, 68, 65, 84, 120, 218, 99, 248, 207, 192, 0, 66, 255, 1, 15, 249, 3, 253, 152,
    121, 215, 0, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  }
  using let image = ImageSource.Decode(png)
  if image.Width != 2 || image.Height != 1 { throw InvalidOperationException("Packaged image decoder returned a wrong size") }
  using let asset = ImageSource.Decode(Assets.ReadAllBytes(Assembly.GetExecutingAssembly(), "Resources/local-rgba.png"))
  if asset.Width != 2 || asset.Height != 2 { throw InvalidOperationException("GooAsset lookup failed") }
}

func RunRendererSmoke(direct bool, expectSoftware bool = false) {
  if direct {
    for name in []string{"VK_ADD_DRIVER_FILES", "VK_DRIVER_FILES", "VK_ICD_FILENAMES"} {
      if !String.IsNullOrEmpty(Environment.GetEnvironmentVariable(name)) {
        throw InvalidOperationException(name + " must not be set for the direct driver smoke.")
      }
    }
    let driverName = if OperatingSystem.IsWindows() { "vulkan_lvp.dll" } else { "libvulkan_lvp.so" }
    let localDriver = Path.Combine(AppContext.BaseDirectory, driverName)
    let driverPath = if File.Exists(localDriver) { localDriver }
      else if OperatingSystem.IsLinux() && File.Exists("/usr/lib/x86_64-linux-gnu/libvulkan_lvp.so") { "/usr/lib/x86_64-linux-gnu/libvulkan_lvp.so" }
      else { localDriver }
    VulkanDrivers.Direct = []string{driverPath}
    VulkanDrivers.Exclusive = true
  }
  if expectSoftware {
    VulkanDrivers.StartupReportPath = ""
  }
  try {
    let window = Window{
      Title: "Goo renderer smoke",
      Size: LayoutSize(64, 64),
      VSync: false,
      Background: Color.Rgb(12, 20, 32),
      Root: EmptySmokeCell{},
    }
    var captured WindowCapture?
    var device = RenderingDeviceInfo{}
    var requested = false
    window.PresentationAccepted += _ -> {
      device = window.RenderingDevice
      if requested { return }
      requested = true
      window.CaptureAsync().ContinueWith((task Task[OffscreenRenderResult]) -> {
        let result = task.GetAwaiter().GetResult()
        window.Post(() -> {
          if result.Status == OffscreenRenderStatus.Busy || result.Status == OffscreenRenderStatus.NotReady {
            requested = false
            return
          }
          if result.Status != OffscreenRenderStatus.Success || result.Capture == nil {
            throw InvalidOperationException("Renderer capture failed: " + result.Status.ToString())
          }
          captured = result.Capture
          window.RequestClose()
        })
      })
    }
    window.Open()
    window.After(30000.0, () -> { throw InvalidOperationException("Renderer capture timed out.") })
    Application.Run(window)
    guard let capture = captured else { throw InvalidOperationException("Renderer capture timed out.") }
    for pixel in 0 ... capture.Pixels.Length / 4 {
      let offset = pixel * 4
      if Math.Abs(int32(capture.Pixels[offset]) - 12) > 1
        || Math.Abs(int32(capture.Pixels[offset + 1]) - 20) > 1
        || Math.Abs(int32(capture.Pixels[offset + 2]) - 32) > 1
        || capture.Pixels[offset + 3] != 255 {
        throw InvalidOperationException("Renderer pixel mismatch at " + pixel.ToString())
      }
    }
    Console.WriteLine("rendering_device kind=${device.Kind} name=${device.Name}")
    if (direct || expectSoftware) && device.Kind != RenderingDeviceKind.Cpu {
      throw InvalidOperationException("Expected CPU rendering device, got: " + device.Kind.ToString() + " " + device.Name)
    }
    if expectSoftware && Application.Renderer != RendererPreference.Software {
      let reportPath = VulkanDrivers.StartupReportPath
      if string.IsNullOrEmpty(reportPath) || !File.Exists(reportPath) {
        throw InvalidOperationException("Expected startup graphics report after software fallback")
      }
      let report = File.ReadAllText(reportPath)
      Console.WriteLine(report)
      if !report.Contains("Outcome: software fallback succeeded") || !report.Contains("Fallback reason:") {
        throw InvalidOperationException("Startup graphics report did not record software fallback outcome and reason")
      }
    }
    Console.WriteLine((if direct { "direct-drivers" } else { "renderer" }) + ": pixels matched rgba=12,20,32,255 count=" + (capture.Pixels.Length / 4).ToString())
  } finally {
    if expectSoftware && Application.Renderer != RendererPreference.Software {
      let reportPath = VulkanDrivers.StartupReportPath
      if !string.IsNullOrEmpty(reportPath) && File.Exists(reportPath) {
        try { File.Delete(reportPath) } catch (IOException) { }
      }
    }
  }
}

func RunDesktopWindowSmoke() {
  let imageProvider = VersionedImageProvider{}
  let backgroundProvider = VersionedImageProvider{}
  using let imageV1 = ImageSource(2, 2, []uint8{
    255, 64, 64, 255, 255, 192, 64, 255, 64, 192, 255, 255, 64, 96, 255, 255,
  })
  using let imageV2 = ImageSource(2, 2, []uint8{
    64, 255, 96, 255, 64, 255, 224, 255, 192, 64, 255, 255, 255, 64, 192, 255,
  })
  using let backgroundV1 = ImageSource(2, 2, []uint8{
    64, 255, 96, 255, 64, 255, 224, 255, 192, 64, 255, 255, 255, 64, 192, 255,
  })
  using let backgroundV2 = ImageSource(2, 2, []uint8{
    255, 64, 64, 255, 255, 192, 64, 255, 64, 192, 255, 255, 64, 96, 255, 255,
  })
  let smokeRoot = SmokeCell(imageProvider, backgroundProvider)
  let window = Window{
    Title: "Goo package smoke test",
    Size: LayoutSize(320, 180),
    VSync: false,
    Root: smokeRoot,
  }
  var latestMetrics = WindowMetrics{}
  var windowMetricEvents int32
  var minimizedStateEvents int32
  var latestRootMetrics = ElementMetrics{}
  var rootMetricEvents int32
  window.MetricsChanged += func(value WindowMetrics) {
    latestMetrics = value
    windowMetricEvents = windowMetricEvents + 1
  }
  window.StateChanged += func(value WindowState) {
    if value == WindowState.Minimized { minimizedStateEvents = minimizedStateEvents + 1 }
  }
  SmokeCell.Root.MetricsChanged += func(value ElementMetrics) {
    latestRootMetrics = value
    rootMetricEvents = rootMetricEvents + 1
  }

  window.Open()
  try {
    window.Pump(0.0)
    let device = window.RenderingDevice
    Console.WriteLine("rendering_device kind=${device.Kind} name=${device.Name}")
    if !SmokeCell.Viewport.IsMounted || !SmokeCell.ScrollLeaf.IsMounted {
      throw InvalidOperationException("Native smoke public handles did not mount")
    }
    if !SmokeCell.Root.IsMounted || windowMetricEvents == 0 || rootMetricEvents == 0 {
      throw InvalidOperationException("Native smoke resize handles did not report initial metrics")
    }
    if imageProvider.ContentVersion != 1uL || backgroundProvider.ContentVersion != 1uL {
      throw InvalidOperationException("Versioned image providers did not start at version one")
    }
    let imageWorker = imageProvider.CompleteAndAdvanceAsync(imageV1)
    let backgroundWorker = backgroundProvider.CompleteAndAdvanceAsync(backgroundV1)
    var asyncAttempts int32
    while asyncAttempts < 120 && (imageWorker.IsAlive || backgroundWorker.IsAlive) {
      window.Pump(0.016)
      asyncAttempts = asyncAttempts + 1
    }
    imageWorker.Join()
    backgroundWorker.Join()
    window.Pump(0.0)
    if imageProvider.ContentVersion != 2uL || backgroundProvider.ContentVersion != 2uL
      || imageProvider.AcquireCount != 2 || backgroundProvider.AcquireCount != 2
      || imageProvider.ReleasedCount != 1 || backgroundProvider.ReleasedCount != 1 {
      throw InvalidOperationException("Versioned image providers did not marshal async completion and change")
    }
    if imageProvider.CompleteStale(imageV1) {
      throw InvalidOperationException("Versioned image stale completion was accepted")
    }
    if !imageProvider.CompleteCurrent(imageV2) || !backgroundProvider.CompleteCurrent(backgroundV2) {
      throw InvalidOperationException("Versioned image providers rejected the second completion")
    }
    window.Pump(0.0)
    window.Pump(0.0)
    imageProvider.Advance()
    backgroundProvider.Advance()
    if imageProvider.ContentVersion != 3uL || backgroundProvider.ContentVersion != 3uL
      || imageProvider.AcquireCount != 3 || backgroundProvider.AcquireCount != 3
      || imageProvider.ReleasedCount != 2 || backgroundProvider.ReleasedCount != 2 {
      throw InvalidOperationException("Versioned image providers did not enter the failed version")
    }
    if !imageProvider.FailCurrent() || !backgroundProvider.FailCurrent() {
      throw InvalidOperationException("Versioned image providers did not fail the terminal leases")
    }
    window.Pump(0.0)
    window.Pump(0.0)
    if imageProvider.AcquireCount != 3 || backgroundProvider.AcquireCount != 3
      || imageProvider.ReleasedCount != 2 || backgroundProvider.ReleasedCount != 2 {
      throw InvalidOperationException("Versioned image providers retried an unchanged failed version")
    }
    imageProvider.Advance()
    backgroundProvider.Advance()
    if imageProvider.ContentVersion != 4uL || backgroundProvider.ContentVersion != 4uL
      || imageProvider.AcquireCount != 4 || backgroundProvider.AcquireCount != 4
      || imageProvider.ReleasedCount != 3 || backgroundProvider.ReleasedCount != 3 {
      throw InvalidOperationException("Versioned image providers did not make one recovery transition")
    }
    if !imageProvider.CompleteCurrent(imageV2) || !backgroundProvider.CompleteCurrent(backgroundV2) {
      throw InvalidOperationException("Versioned image providers rejected the recovery completion")
    }
    window.Pump(0.0)
    window.Pump(0.0)

    if !OperatingSystem.IsLinux() {
      let beforeMetrics = latestMetrics
      let beforeRoot = SmokeCell.Root.BorderBox
      let targetWidth int32 = 481
      let targetHeight int32 = 261
      window.Size = LayoutSize(targetWidth, targetHeight)
      var attempts int32
      var resized bool
      while attempts < 120 && !resized {
        window.Pump(0.016)
        resized = latestMetrics.NativeWidth == targetWidth
          && latestMetrics.NativeHeight == targetHeight
          && latestMetrics.FramebufferWidth > 0
          && latestMetrics.FramebufferHeight > 0
        attempts = attempts + 1
      }
      let scaleConsistent = latestMetrics.DisplayScaleX > 0.0
        && latestMetrics.DisplayScaleY > 0.0
        && Math.Abs(float64(latestMetrics.FramebufferWidth) - float64(latestMetrics.NativeWidth) * latestMetrics.DisplayScaleX) < 1.0
        && Math.Abs(float64(latestMetrics.FramebufferHeight) - float64(latestMetrics.NativeHeight) * latestMetrics.DisplayScaleY) < 1.0
        && latestMetrics.DisplayScaleX == beforeMetrics.DisplayScaleX
        && latestMetrics.DisplayScaleY == beforeMetrics.DisplayScaleY
      let finalRoot = SmokeCell.Root.BorderBox
      if !resized || !scaleConsistent || !latestRootMetrics.IsMounted
        || finalRoot.Width != float64(targetWidth) || finalRoot.Height != float64(targetHeight)
        || finalRoot.Width == beforeRoot.Width || finalRoot.Height == beforeRoot.Height
        || latestRootMetrics.BorderBox.Width != finalRoot.Width
        || latestRootMetrics.BorderBox.Height != finalRoot.Height
        || (latestMetrics.FramebufferWidth == beforeMetrics.FramebufferWidth && latestMetrics.FramebufferHeight == beforeMetrics.FramebufferHeight) {
        throw InvalidOperationException("Native smoke resize metrics or layout did not settle")
      }
      Console.WriteLine("native-resize: logical=" + latestMetrics.NativeWidth.ToString()
        + "x" + latestMetrics.NativeHeight.ToString()
        + " framebuffer=" + latestMetrics.FramebufferWidth.ToString()
        + "x" + latestMetrics.FramebufferHeight.ToString()
        + " scale=" + latestMetrics.DisplayScaleX.ToString()
        + "x" + latestMetrics.DisplayScaleY.ToString())
      window.Pump(0.0)
      if !window.IsOpen { throw InvalidOperationException("Native smoke resize closed the window") }
    }

    let beforeOffset = SmokeCell.Viewport.ScrollOffset.X
    let before = SmokeCell.ScrollLeaf.BorderBox
    if !SmokeCell.Viewport.ScrollTo(24.0, 0.0) {
      throw InvalidOperationException("Native smoke public scroll failed")
    }
    window.Pump(0.05)
    let afterOffset = SmokeCell.Viewport.ScrollOffset.X
    let after = SmokeCell.ScrollLeaf.BorderBox
    let density = float32(latestMetrics.DisplayScaleX) * float32(latestMetrics.UiScale)
    let offsetShift = if density > 0.0f {
      float64((MathF.Round(float32(afterOffset) * density) - MathF.Round(float32(beforeOffset) * density)) / density)
    } else {
      afterOffset - beforeOffset
    }
    let borderShift = before.X - after.X
    if afterOffset <= beforeOffset || after.Y != before.Y
      || after.Width != before.Width || after.Height != before.Height
      || Math.Abs(borderShift - offsetShift) > 0.01 {
      throw InvalidOperationException("Native smoke public scroll geometry was not single-shifted")
    }

    if OperatingSystem.IsWindows() {
      let minimizedStateEventStart = minimizedStateEvents
      window.State = WindowState.Minimized
      var attempts int32
      var minimized bool
      while attempts < 60 && !minimized {
        window.Pump(0.016)
        minimized = minimizedStateEvents > minimizedStateEventStart
        attempts = attempts + 1
      }
      if !window.IsOpen || !minimized || window.State != WindowState.Minimized {
        throw InvalidOperationException("Native smoke window did not report minimized state")
      }
      window.State = WindowState.Normal
      var restored bool
      attempts = 0
      while attempts < 60 && !restored {
        window.Pump(0.016)
        let scaleX = latestMetrics.DisplayScaleX
        let scaleY = latestMetrics.DisplayScaleY
        let scaleConsistent = scaleX > 0.0 && scaleY > 0.0
          && Math.Abs(float64(latestMetrics.FramebufferWidth) - float64(latestMetrics.NativeWidth) * scaleX) < 1.0
          && Math.Abs(float64(latestMetrics.FramebufferHeight) - float64(latestMetrics.NativeHeight) * scaleY) < 1.0
        restored = window.State == WindowState.Normal
          && latestMetrics.FramebufferWidth > 0
          && latestMetrics.FramebufferHeight > 0
          && scaleConsistent
        attempts = attempts + 1
      }
      let restoredRoot = SmokeCell.Root.BorderBox
      if !window.IsOpen || !restored || window.State != WindowState.Normal
        || restoredRoot.Width != float64(latestMetrics.NativeWidth)
        || restoredRoot.Height != float64(latestMetrics.NativeHeight)
        || latestRootMetrics.BorderBox.Width != restoredRoot.Width
        || latestRootMetrics.BorderBox.Height != restoredRoot.Height {
        throw InvalidOperationException("Native smoke window did not restore metrics or layout")
      }
    }

    smokeRoot.TextValue = "Goo Vulkan text 2"
    smokeRoot.Refresh()
    window.Pump(0.0)
    window.Background = Color.Rgb(16, 24, 36)
    window.Pump(0.0)
    window.Background = Color.Rgb(20, 28, 40)
    window.Pump(0.0)
  } finally {
    if !CloseWindow(window) {
      throw InvalidOperationException("Native smoke window did not close")
    }
  }
  if imageProvider.ReleasedCount != imageProvider.AcquireCount
    || backgroundProvider.ReleasedCount != backgroundProvider.AcquireCount {
    throw InvalidOperationException("Versioned image leases did not release on close")
  }
}

func RunMultiWindowSmoke() {
  let first = Window{ Title: "Goo package smoke first", Size: LayoutSize(160, 90), VSync: false, Root: EmptySmokeCell{} }
  let second = Window{ Title: "Goo package smoke second", Size: LayoutSize(160, 90), VSync: false, Root: EmptySmokeCell{} }
  let third = Window{ Title: "Goo package smoke third", Size: LayoutSize(160, 90), VSync: false, Root: EmptySmokeCell{} }
  first.Open()
  second.Open()
  third.Open()
  first.Pump(0.0)
  second.Pump(0.0)
  third.Pump(0.0)
  if !first.IsOpen || !second.IsOpen || !third.IsOpen {
    throw InvalidOperationException("Native multi-window smoke did not present all windows")
  }
  if OperatingSystem.IsWindows() { first.State = WindowState.Minimized }
  second.Background = Color.Rgb(20, 28, 40)
  var secondScheduled int32 = 0
  var thirdScheduled int32 = 0
  var closingCount int32 = 0
  using let done = ManualResetEventSlim(false)
  first.OnClosing = () -> {
    Interlocked.Increment(&closingCount)
    third.Post(() -> {
      Interlocked.Exchange(&thirdScheduled, 1)
      done.Set()
      second.RequestClose()
      third.RequestClose()
    })
    return true
  }
  second.Post(func() {
    Interlocked.Exchange(&secondScheduled, 1)
    first.RequestClose()
  })
  let watchdog = Thread(func() {
    if !done.Wait(5000) {
      if Interlocked.CompareExchange(&secondScheduled, 0, 0) == 0 { first.RequestClose() }
      if Interlocked.CompareExchange(&thirdScheduled, 0, 0) == 0 {
        second.RequestClose()
        third.RequestClose()
      }
    }
  })
  watchdog.IsBackground = true
  watchdog.Start()
  Application.Run(first)
  done.Set()
  watchdog.Join()
  if Interlocked.CompareExchange(&secondScheduled, 0, 0) == 0
    || Interlocked.CompareExchange(&thirdScheduled, 0, 0) == 0 {
    throw InvalidOperationException("Native multi-window scheduler did not continue sibling work")
  }
  if first.IsOpen || second.IsOpen || third.IsOpen {
    throw InvalidOperationException("Native multi-window smoke windows did not close")
  }
  if closingCount != 1 {
    throw InvalidOperationException("Native multi-window close callback ran " + closingCount.ToString() + " times")
  }
  Console.WriteLine("multi-window: closing=1 siblings=2 close=3")
}

func ReadPackageCliValue(arguments []string, index int32, flag string) string {
  if index + 1 >= arguments.Length { throw ArgumentException(flag + " requires a value") }
  return arguments[index + 1]
}

@STAThread
func Main() {
  let arguments = Environment.GetCommandLineArgs()
  if arguments.Length >= 2 && arguments[1] == "--notifications-smoke" {
    NotificationsSmoke.Run(arguments.Skip(2).ToArray())
    return
  }
  if arguments.Length >= 2 && arguments[1] == "--goo-notification" {
    NotificationsSmoke.RunWindows(arguments.Skip(1).ToArray())
    return
  }
  if arguments.Length >= 3 && arguments[1] == "--case" && arguments[2] == "windows-notifications" {
    NotificationsSmoke.RunWindows(Array.Empty[string]())
    return
  }
  Application.Configure("Goo package smoke", "0.1.0", "io.github.obselate.goo.smoke")
  if arguments.Length >= 2 && arguments[1] == "--profiler-ui-fixture" {
    RunProfilerUiFixture()
    return
  }
  if Environment.GetEnvironmentVariable("GOO_RENDER_OUT") != nil
    || Environment.GetEnvironmentVariable("GOO_RENDER_LIST") == "1" {
    RunRenderCommandSmoke()
    return
  }

  var caseName string? = nil
  var outputPath string? = nil
  var requireBackdrop bool? = nil
  var clipboardPreserve = false
  var transfer = NativeTransferOptions{}
  var index = 1
  while index < arguments.Length {
    let arg = arguments[index]
    if arg == "--case" {
      caseName = ReadPackageCliValue(arguments, index, "--case")
      index += 2
    } else if arg == "--renderer" {
      let value = ReadPackageCliValue(arguments, index, "--renderer")
      Application.Renderer = switch value {
        case "auto": RendererPreference.Automatic
        case "vulkan": RendererPreference.Vulkan
        case "software": RendererPreference.Software
        case _: throw ArgumentException("--renderer expects auto, vulkan, or software")
      }
      index += 2
    } else if arg == "--output" {
      outputPath = ReadPackageCliValue(arguments, index, "--output")
      index += 2
    } else if arg == "--require-backdrop" {
      let value = ReadPackageCliValue(arguments, index, "--require-backdrop")
      if value == "1" { requireBackdrop = true }
      else if value == "0" { requireBackdrop = false }
      else { throw ArgumentException("--require-backdrop expects 0 or 1") }
      index += 2
    } else if arg == "--clipboard-preserve" {
      clipboardPreserve = true
      index += 1
    } else if arg == "--role" {
      transfer.Role = ReadPackageCliValue(arguments, index, "--role")
      index += 2
    } else if arg == "--title" {
      transfer.Title = ReadPackageCliValue(arguments, index, "--title")
      index += 2
    } else if arg == "--dir" {
      transfer.Directory = ReadPackageCliValue(arguments, index, "--dir")
      index += 2
    } else if arg == "--effect" {
      transfer.Effect = int32.Parse(ReadPackageCliValue(arguments, index, "--effect"))
      index += 2
    } else if arg == "--kind" {
      transfer.Kind = ReadPackageCliValue(arguments, index, "--kind")
      index += 2
    } else if arg == "--reject" {
      transfer.Reject = true
      index += 1
    } else if arg == "--cancel" {
      transfer.Cancel = true
      index += 1
    } else {
      throw ArgumentException("Unknown argument: " + arg)
    }
  }

  guard let selected = caseName else {
    throw ArgumentException("Expected --case desktop|decode|direct-driver|software-renderer|renderer-unavailable|windows-notifications|accessibility-available|clipboard-data|native-transfer")
  }
  switch selected {
    case "desktop": {
      VerifyImageDecode()
      NativeMenuSmoke.Run()
      RunDesktopWindowSmoke()
      RunApplicationQuitSmoke()
      RunMultiWindowSmoke()
      RunNativeBackdropSmoke(requireBackdrop)
      RunNativeDialogsSmoke()
      if !OperatingSystem.IsLinux() {
        RunNativePopupSmoke()
        RunNativePopupSmoke(PopupKind.Menu)
        RunClipboardDataSmoke(false)
      }
      if !OperatingSystem.IsLinux() || Environment.GetEnvironmentVariable("GOO_HEADLESS_PRIVATE_BUS") == "1" {
        TraySmoke.Run()
      }
      OffscreenSmoke.Run()
    }
    case "decode": {
      VerifyImageDecode()
      OffscreenSmoke.VerifyExclusiveEmptyDriverList()
    }
    case "direct-driver": RunRendererSmoke(true, false)
    case "software-renderer": RunRendererSmoke(false, true)
    case "renderer-unavailable": {
      Application.Renderer = RendererPreference.Vulkan
      try { RunRendererSmoke(false, false) } catch (error GraphicsUnavailableException) {
        Console.WriteLine("renderer-unavailable: " + error.Message)
        return
      }
      throw InvalidOperationException("The system unexpectedly has a usable Vulkan device.")
    }
    case "windows-notifications": NotificationsSmoke.RunWindows(Array.Empty[string]())
    case "accessibility-available": {
      if !NativeAccessibilityAdapter.IsAvailable {
        throw InvalidOperationException("NativeAccessibilityAdapter.IsAvailable returned false.")
      }
      Console.WriteLine("accessibility-available: passed")
    }
    case "clipboard-data": {
      VerifyImageDecode()
      RunClipboardDataSmoke(clipboardPreserve)
    }
    case "native-transfer": {
      VerifyImageDecode()
      RunNativeDataTransferSmoke(transfer)
    }
    case _: throw ArgumentException("Unknown package smoke case: " + selected)
  }
}

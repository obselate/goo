package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Numerics
import System.Runtime.ExceptionServices
import System.Threading
import System.Threading.Tasks

internal func WinSubCheck(cond bool, msg string) { if !cond { throw InvalidOperationException(msg) } }
internal func WinSubArg(cond bool, p string, msg string) { if !cond { throw ArgumentException(msg, p) } }
internal func WinSubRange(cond bool, p string, msg string? = nil) {
  if !cond { throw msg != nil ? ArgumentOutOfRangeException(p, msg) : ArgumentOutOfRangeException(p) }
}
internal func WinSubCapStr(s string?, max int32) string ->
  s == nil ? "" : (s.Length > max ? s.Substring(0, max) : s)

internal struct WinSubOriginScope : IDisposable {
  private let prev LayoutCause
  internal init(cause LayoutCause) {
    prev = LayoutOrigin.Current
    LayoutOrigin.Current = cause
  }
  public func Dispose() -> LayoutOrigin.Current = prev
}

/// Identifies the requested state of a window.
public enum WindowState { Normal; Minimized; Maximized; Fullscreen }
internal enum WindowFramePacing { Display; Uncapped }
internal enum WindowInputKind { PointerDown; Wheel; KeyDown }
/// Identifies the selected Vulkan physical device type.
public enum RenderingDeviceKind { Unknown; IntegratedGpu; DiscreteGpu; VirtualGpu; Cpu; Other }

/// Describes the selected rendering device.
public struct RenderingDeviceInfo : IEquatable[RenderingDeviceInfo] {
  private var name string?
  /// Gets the selected physical device type, or Unknown when unavailable.
  public prop Kind RenderingDeviceKind { get; init; }
  /// Gets the selected device name, or an empty string when unavailable.
  public prop Name string { get -> name ?? "" init -> name = value }
  /// Reports whether this device info equals another.
  public func Equals(other RenderingDeviceInfo) bool ->
    Kind == other.Kind && String.Equals(Name, other.Name, StringComparison.Ordinal)
  /// Reports whether this device info equals another object.
  public override func Equals(obj object?) bool -> obj is RenderingDeviceInfo o ? Equals(o) : false
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Kind), Name)
}

/// Reports whether two rendering device infos are equal.
public func (left RenderingDeviceInfo) operator == (right RenderingDeviceInfo) bool -> left.Equals(right)
/// Reports whether two rendering device infos differ.
public func (left RenderingDeviceInfo) operator != (right RenderingDeviceInfo) bool -> !left.Equals(right)

/// Reports observed occlusion, not visibility or focus.
public enum WindowOcclusion { Unknown; Unoccluded; Occluded }

internal data struct WindowPresentationAccepted {
  internal prop FrameIndex uint64 { get; init; }
  internal prop AcceptedTicks int64 { get; init; }
}

/// Owns RGBA8, sRGB, premultiplied pixels copied from a completed scene capture.
public class WindowCapture {
  /// Gets the captured width in pixels.
  public prop Width int32 { get; }
  /// Gets the captured height in pixels.
  public prop Height int32 { get; }
  /// Gets the row stride in bytes.
  public prop RowBytes int32 { get; }
  /// Gets the caller-owned, top-left-origin RGBA8 pixel array.
  public prop Pixels []uint8 { get; }
  /// Reports whether offscreen layer resolution was reduced under GPU memory pressure.
  public prop IsDegraded bool { get; }

  internal init(result WindowReadbackResult, reusable WindowCapture? = nil) {
    Width = checked(int32(result.Width))
    Height = checked(int32(result.Height))
    RowBytes = checked(int32(result.RowBytes))
    IsDegraded = result.LayerResolutionShift > 0
    let r = reusable?.Pixels
    let exp = uint64(result.RowBytes) * uint64(result.Height)
    Pixels = (result as VulkanReadbackResult?)?.OwnedPixels
      ?? (r != nil && uint64(r.Length) == exp ? r : result.Pixels)
  }

  /// Copies the captured pixels into an owned immutable ImageSource.
  /// @returns A new ImageSource containing the captured premultiplied RGBA8 pixels.
  public func ToImageSource() ImageSource {
    let row = Width * 4
    if RowBytes == row { return ImageSource(Width, Height, ReadOnlySpan[uint8](Pixels, 0, row * Height)) }
    let packed = [row * Height]uint8
    for r in 0 ... Height { Array.Copy(Pixels, r * RowBytes, packed, r * row, row) }
    return ImageSource.Adopt(Width, Height, packed)
  }

  /// Encodes this capture as a straight-RGBA PNG byte array.
  /// @returns The encoded PNG bytes.
  public func EncodePng() []uint8 {
    using let ms = MemoryStream()
    SavePng(ms)
    return ms.ToArray()
  }

  /// Writes this capture as a straight-RGBA PNG directly to the destination stream without closing it.
  /// @param stream The writable destination stream.
  public func SavePng(stream Stream) {
    ArgumentNullException.ThrowIfNull(stream, "stream")
    ImageSource.WritePng(stream, Width, Height, ReadOnlySpan[uint8](Pixels), true, Int32.MaxValue, RowBytes)
  }

  /// Writes this capture as a straight-RGBA PNG directly to the destination file path.
  /// @param path The destination file path.
  public func SavePng(path string) {
    WinSubArg(!String.IsNullOrWhiteSpace(path), "path", "A destination path is required")
    using let file = File.Create(path)
    SavePng(file)
  }
}

internal enum WindowCaptureOwner { None; Public; Diagnostics; ThemeTransition }

/// Describes one stable window size and display-scale snapshot.
public struct WindowMetrics : IEquatable[WindowMetrics] {
  private var uiScale float64
  /// Gets the reported native logical width.
  public prop NativeWidth int32 { get; init; }
  /// Gets the reported native logical height.
  public prop NativeHeight int32 { get; init; }
  /// Gets the reported framebuffer width.
  public prop FramebufferWidth int32 { get; init; }
  /// Gets the reported framebuffer height.
  public prop FramebufferHeight int32 { get; init; }
  /// Gets the horizontal framebuffer-to-logical scale.
  public prop DisplayScaleX float64 { get; init; }
  /// Gets the vertical framebuffer-to-logical scale.
  public prop DisplayScaleY float64 { get; init; }
  /// Gets the retained UI scale. A default snapshot uses 1.
  public prop UiScale float64 { get -> uiScale == 0.0F ? 1.0F : uiScale init -> uiScale = value }
  /// Reports whether these window metrics equal another snapshot.
  public func Equals(other WindowMetrics) bool ->
    NativeWidth == other.NativeWidth && NativeHeight == other.NativeHeight
      && FramebufferWidth == other.FramebufferWidth && FramebufferHeight == other.FramebufferHeight
      && DisplayScaleX.Equals(other.DisplayScaleX) && DisplayScaleY.Equals(other.DisplayScaleY)
      && UiScale.Equals(other.UiScale)
  /// Reports whether these window metrics equal another object.
  public override func Equals(obj object?) bool -> obj is WindowMetrics o ? Equals(o) : false
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(NativeWidth, NativeHeight,
    FramebufferWidth, FramebufferHeight, DisplayScaleX, DisplayScaleY, UiScale)
}

/// Reports whether two window metric snapshots are equal.
public func (left WindowMetrics) operator == (right WindowMetrics) bool -> left.Equals(right)
/// Reports whether two window metric snapshots differ.
public func (left WindowMetrics) operator != (right WindowMetrics) bool -> !left.Equals(right)

/// Describes a request to close a window.
public class WindowClosingEvent {
  internal init() { }
  /// Gets or sets whether the window stays open. Every handler can read and change it.
  public prop Cancel bool { get; set; }
}

internal struct WindowNotifications {
  internal var StateChanged CellHandlers[Action[WindowState]]
  internal var KeyPressed CellHandlers[Action[Key, KeyModifiers]]
  internal var InputActivity Action[WindowInputKind]?
  internal var PreviewKeyPressed CellHandlers[Func[Key, KeyModifiers, bool]]
  internal var FocusChanged CellHandlers[Action[bool]]
  internal var Closing CellHandlers[Action[WindowClosingEvent]]
  internal var VisibilityChanged CellHandlers[Action[bool]]
  internal var OcclusionChanged CellHandlers[Action[WindowOcclusion]]
  internal var PreferencesChanged CellHandlers[Action[PlatformPreferences]]
  internal var PresentationAccepted Action[WindowPresentationAccepted]?
  internal var FramePresented CellHandlers[Action]
  internal var DisplayChanged CellHandlers[Action]
}

private struct WinSubCapture {
  internal var Owner WindowCaptureOwner
  internal var Pending bool
  internal var LossPending bool
  internal var Status WindowReadbackPollStatus
  internal var Reusable WindowCapture?
  internal var TerminalFailure Exception?
  internal var Completion TaskCompletionSource[WindowCapture?]?
  internal var Cancellation CancellationTokenRegistration
  internal var AsyncOwned bool
}

private data struct WinSubPendingSize(LW int32, LH int32, FbW int32, FbH int32)

private struct WinSubHooks {
  internal var Installed bool
  internal var PaintResource Action?
  internal var ShaderEffect Action?
  internal var ImageCompletion ((Node, object) -> void)?
  internal var RetainedInvalidation Action[ReconcileEffects]?
  internal var Cell Action[Cell]?
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  private const FullReconcileEffects ReconcileEffects = ReconcileEffects.Layout
    | ReconcileEffects.Paint | ReconcileEffects.Input | ReconcileEffects.Accessibility
  private const CapNone = WindowCaptureOwner.None
  private const CapPub = WindowCaptureOwner.Public
  private const CapDiag = WindowCaptureOwner.Diagnostics
  private const CapTheme = WindowCaptureOwner.ThemeTransition
  private const CapReqOk = WindowReadbackRequestStatus.Accepted
  private const CapReqNotReady = WindowReadbackRequestStatus.NotReady
  private const CapReqBusy = WindowReadbackRequestStatus.Busy
  private const CapReqFailed = WindowReadbackRequestStatus.Failed
  private const CapReqLost = WindowReadbackRequestStatus.DeviceLost
  private const CapNotReady = WindowReadbackPollStatus.NotReady
  private const CapDone = WindowReadbackPollStatus.Complete
  private const CapFailed = WindowReadbackPollStatus.Failed
  private const CapLost = WindowReadbackPollStatus.DeviceLost

  internal var metricState WindowMetricSubscription?
  internal var NavigationStateChanged Action?
  private var navigationStack WindowNavigationStack?
  private var clipboard WindowClipboard?
  internal var isFocused bool
  private var node Node?
  private let portalRoot Node = Node{ Kind: NodeKind.Container, HitTestSelf: false }
  private var dirty bool = true
  private var pendingReconcileEffects ReconcileEffects = ReconcileEffects.None
  private var pendingRebuild int32
  private var paintResDirty int32
  private let retGate object = Object()
  private var retEffects ReconcileEffects = ReconcileEffects.None
  private var pendingRetainedInvalidation int32
  private var retAccept bool = true
  private let imgGate object = Object()
  private let imgQueue List[WinSubImageWork] = List[WinSubImageWork]()
  private let imgBatch List[WinSubImageWork] = List[WinSubImageWork]()
  private var imgAccept bool = true
  private var pendingImageCompletion int32
  private let cellQueueGate object = Object()
  private let pendingCells List[WinSubDirtyCell] = List[WinSubDirtyCell]()
  private let deferredCells List[WinSubDirtyCell] = List[WinSubDirtyCell]()
  private let cellBatch List[WinSubDirtyCell] = List[WinSubDirtyCell]()
  private let fiberBatch List[WinSubDirtyFiber] = List[WinSubDirtyFiber]()
  /// The Cell above a failed rebuild that took its error. It must rebuild in the same pass.
  internal var errorTaker Cell?
  private let childDiffScratch ChildDiffScratch = ChildDiffScratch()
  private var cellTransactionActive bool
  private var renderDirty bool = true
  private var forceRenderSubmission bool
  private var hooks WinSubHooks
  private var layout Layout = Layout()
  private var resolver Resolver
  private let profiler FrameProfiler = FrameProfiler()
  private let motionPump MotionPump
  private var timeS float64
  private var input InputCoordinator
  private var diagnosticsSession DevToolsSession?
  private var accessibility AccessibilityManager?
  private var host WindowHost?
  private var windowTarget WindowRenderTarget?
  private var dpi Vector2 = Vector2(1.0F, 1.0F)
  private var pendingMetrics bool
  private var framebufferWidth int32
  private var framebufferHeight int32
  private var state WindowState
  private var vsync bool = true
  private var framePacing WindowFramePacing = WindowFramePacing.Display
  private var flushMetrics bool
  private var flushMetricsTid int32
  private var acceptedFrameIndex uint64
  private var presHook Action[int64]?
  private var capture WinSubCapture
  private var captureCancelled int32
  internal var title string = ""
  private var background Color = Color.White
  private var foreground Color = Color.Black
  private var foregroundPending bool
  // These values were set by the application, so a Theme does not replace them.
  private var ownBackground bool
  private var ownForeground bool
  private var ownBackdrop bool
  private var ownBackdropFallback bool
  private var ownContentUnderTitlebar bool
  private var root Cell?
  private var icon ImageSource?
  private var width int32
  private var height int32
  private var x int32
  private var y int32
  private var positionSet bool
  private var decorated bool = true
  private var resizable bool = true
  private var resizeBand float64 = 8.0
  private var closeRequested int32
  private var postedActions Queue[WinSubPostedWork]?
  private var pendingPostedActions int32
  private var acceptingPosts bool = true
  private var uiThreadBound bool
  internal var isOpen bool
  private let settings StateDependency = StateDependency()
  private var notifications WindowNotifications

  shared {
    @ThreadStatic private var currentWindow Window?
    internal prop Current Window? { get -> currentWindow }
    internal func EnterCurrent(window Window?) Window? {
      let prev = currentWindow
      currentWindow = window
      return prev
    }
    internal func ExitCurrent(previous Window?) -> currentWindow = previous
  }

  /// Creates a window with default configuration.
  public init() {
    resolver = Resolver{ Owner: this }
    profiler.ReportExtra = () -> {
      if let s = vkTarget?.FormatLayerPromotionProfile() { Console.WriteLine(s) }
    }
    motionPump = MotionPump(this)
    motionPump.Wake = requestReconcile
    motionPump.PaintWake = () -> enqueueRetainedInvalidation(ReconcileEffects.Paint)
    input = InputCoordinator(this)
  }

  private prop sdl SdlHost? { get -> host as SdlHost? }
  private prop openHost WindowHost? { get -> isOpen && host?.IsClosing != true ? host : nil }
  private prop openSdl SdlHost? { get -> openHost as SdlHost? }
  private prop vkTarget VulkanWindowTarget? { get -> windowTarget as VulkanWindowTarget? }
  private prop swTarget SoftwareWindowTarget? { get -> windowTarget as SoftwareWindowTarget? }
  private prop queuePending bool { get -> windowTarget?.QueueWorkPending == true }
  private prop hostClosing bool { get -> host?.IsClosing == true }
  private func nowTicks() float64 -> float64(Stopwatch.GetTimestamp())
  private func ticksSec() float64 -> float64(Stopwatch.Frequency)
  private prop isDesktopOs bool {
    get -> OperatingSystem.IsLinux() || OperatingSystem.IsWindows() || OperatingSystem.IsMacOS()
  }
  private func hasCap(n WindowHost, c WindowCapabilities) bool ->
    (n.Capabilities & c) != WindowCapabilities.None
  internal func wakeHost() -> host?.Wake()
  private func track[T any](ref d WindowDependency[T]?, v T) T -> TrackWindowValue(&d, v)

  private func ui[T any](op string, value T) T {
    requireUiThread(op)
    return value
  }

  /// Follows a setting that only the app changes. A Cell that reads one setting rebuilds when any of them changes.
  internal func Follow[T any](value T) T {
    requireUiThread("Reading a Window property")
    if let reader = StateDependency.Reader() { settings.Read(reader) }
    return value
  }

  internal func SettingChanged() -> settings.Changed()

  private func setUi[T any](op string, ref field T, value T) bool {
    requireUiThread(op)
    if EqualityComparer[T].Default.Equals(field, value) { return false }
    field = value
    SettingChanged()
    return true
  }

  private func setField[T any](op string, ref field T, value T) { let _ = setUi(op, ref field, value) }

  private func setFinite(op string, ref field float64, v float64, min float64,
    inc bool = true, max float64 = Double.PositiveInfinity) {
    requireUiThread(op)
    WinSubRange(Double.IsFinite(v) && (inc ? v >= min : v > min) && v <= max, "value")
    setField(op, ref field, v)
  }

  private func setInit[T any](op string, ref field T, value T, msg string? = nil) {
    requireBeforeOpen(op, msg ?? "$op must be configured before Open")
    field = value
  }

  private func requireBeforeOpen(op string, msg string) {
    requireUiThread(op)
    WinSubCheck(!isOpen && host == nil, msg)
  }

  private func wire[T class](op string, ref slot T?, h T?, add bool) {
    requireUiThread(op)
    slot = (add ? Delegate.Combine(slot as Delegate?, h as Delegate?)
      : Delegate.Remove(slot as Delegate?, h as Delegate?)) as T?
  }

  private func wire[T Delegate](op string, ref handlers CellHandlers[T], h T?, add bool) {
    requireUiThread(op)
    if add { handlers.Add(h) } else { handlers.Remove(h) }
  }

  private func wakeRender() {
    requestRender()
    host?.Wake()
  }

  private func dirtyRender() {
    requestReconcile()
    wakeRender()
  }

  private func cleanAll(ref err Exception?, actions ...Action) { for a in actions { runCleanup(ref err, a) } }

  private func setPos(op string, ref field int32, v int32) {
    requireUiThread(op)
    dropRestored(PfPos)
    positionSet = true
    if field == v { return }
    field = v
    syncPosition()
    host?.SetPosition(x, y)
  }

  private func syncPosition() {
    tracked.X?.Sync(x)
    tracked.Y?.Sync(y)
  }

  private func setBorder(isDec bool, v bool) {
    requireUiThread(isDec ? "Window.Decorated" : "Window.Resizable")
    if (isDec ? decorated : resizable) == v { return }
    host?.SetBorder(isDec ? v : decorated, isDec ? resizable : v)
    if isDec { decorated = v } else { resizable = v }
    SettingChanged()
  }

  /// Reports whether the window is open.
  public prop IsOpen bool {
    get -> track(&tracked.Open, isOpen)
    private set(v) {
      isOpen = v
      tracked.Open?.Sync(v)
      if !v { tracked.Visible?.Sync(false) }
    }
  }
  internal prop Tree Node? { get -> node }
  internal prop DiagnosticsSession DevToolsSession? { get -> diagnosticsSession }
  internal prop PaintMotionPump MotionPump { get -> motionPump }
  internal prop ContainerFocusNodes HashSet[Node] { get -> input.ContainerFocusNodes }
  internal func RequestAutoFocus(n Node) { input.Focus.RequestAutoFocus(n) }
  internal func LayerPromotionReasonsFor(node Node) VulkanLayerPromotionReasons ->
    vkTarget?.LayerPromotionReasons(node) ?? VulkanLayerPromotionReasons.None
  /// Gets the selected rendering device, or Unknown with an empty name before Open or when unavailable.
  public prop RenderingDevice RenderingDeviceInfo {
    get -> track(&tracked.Device, windowTarget?.RenderingDevice ?? default(RenderingDeviceInfo))
  }
  /// Reports whether the active renderer draws custom Slang shaders.
  public prop SupportsShaders bool {
    get -> track(&tracked.Shaders, windowTarget?.SupportsShaders ?? false)
  }
  /// Gets or sets the window clear color. A color set here stays when the Theme changes.
  /// The default is the background color of the Theme, or white.
  public prop Background Color {
    get -> Follow(background)
    set(v) {
      requireUiThread("Window.Background")
      ownBackground = true
      applyColors(v, foreground)
    }
  }
  /// Gets or sets the inherited root text color. A color set here stays when the Theme changes.
  /// The default is the text color of the Theme, or black.
  public prop Foreground Color {
    get -> Follow(foreground)
    set(v) {
      requireUiThread("Window.Foreground")
      ownForeground = true
      applyColors(background, v)
    }
  }

  /// Sets the clear and inherited root text colors together on the owner thread. Both stay when the Theme changes.
  /// Explicit element colors take precedence over the inherited foreground.
  /// @param background The window clear color.
  /// @param foreground The inherited root text color.
  /// @exception InvalidOperationException when called off the owner thread after Open or Attach.
  public func SetColors(background Color, foreground Color) {
    requireUiThread("Window.SetColors")
    ownBackground = true
    ownForeground = true
    applyColors(background, foreground)
  }

  private func applyColors(background Color, foreground Color) {
    if this.background == background && this.foreground == foreground { return }
    if this.foreground != foreground && node != nil { foregroundPending = true }
    this.background = background
    this.foreground = foreground
    SettingChanged()
    wakeRender()
  }

  /// Gets the root cell.
  public prop Root Cell? { get -> root init -> setInit("Window.Root", ref root, value) }
  /// Configures the native window icon before Open.
  /// The icon must be non-disposed with dimensions from 1 to 1024 pixels per side.
  public prop Icon ImageSource? { get -> icon init -> setInit("Window.Icon", ref icon, value) }

  /// Gets or sets per-window GPU presentation synchronization.
  /// True selects FIFO. False prefers Immediate, then Mailbox, then FIFO on every device.
  /// Application.Run pacing is controlled separately by FramePacing.
  public prop VSync bool {
    get -> Follow(vsync)
    set(v) {
      if !setUi("Window.VSync", ref vsync, v) { return }
      host?.SetVSync(v)
      windowTarget?.SetVSync(v)
    }
  }

  internal prop FramePacing WindowFramePacing {
    get -> framePacing
    set(v) {
      requireUiThread("Window.FramePacing")
      WinSubRange(v == WindowFramePacing.Display || v == WindowFramePacing.Uncapped, "v")
      if framePacing == v { return }
      framePacing = v
      host?.Wake()
    }
  }

  internal prop QueueWorkPending bool { get -> ui("Window.QueueWorkPending", queuePending) }

  /// Gets or sets the window title.
  public prop Title string {
    get -> Follow(title)
    set(v) {
      if !setUi("Window.Title", ref title, v) { return }
      host?.SetTitle(v)
      if let a = accessibility?.Adapter as NativeAccessibilityAdapter? {
        RequestNativeAccessibilityDelivery(a)
      }
    }
  }

  /// Gets or sets the client size in layout units. Native assignments multiply by UiScale and round once.
  /// The native host's observed size is authoritative after Open.
  public prop Size LayoutSize {
    get -> TrackWindowValue(&tracked.Size, CurrentSize)
    set(v) {
      requireUiThread("Window.Size")
      WinSubRange(Double.IsFinite(v.Width) && Double.IsFinite(v.Height)
        && v.Width >= 0.0 && v.Height >= 0.0, "value")
      dropRestored(PfSize)
      if CurrentSize == v { return }
      if host == nil { requestedSize = v }
      else {
        width = scaledSize(v.Width)
        height = scaledSize(v.Height)
        pushSize()
      }
      MetricSubscriptions.MarkWindowDirty(this)
      requestRender()
    }
  }

  internal prop CurrentSize LayoutSize {
    get -> requestedSize ?? LayoutSize(float64(host?.LogicalWidth ?? width) / NativeScale,
      float64(host?.LogicalHeight ?? height) / NativeScale)
  }

  internal prop NativeLogicalWidth int32 {
    get -> DisplayScale.UnscaledLogicalSize(host?.LogicalWidth ?? width, EffectiveContentScale)
  }
  internal prop NativeLogicalHeight int32 {
    get -> DisplayScale.UnscaledLogicalSize(host?.LogicalHeight ?? height, EffectiveContentScale)
  }

  /// Gets the observed native logical size, framebuffer size, display scale, and UiScale.
  /// Reads in Build and retained builders track window metric changes.
  public prop Metrics WindowMetrics {
    get -> ui("Window.Metrics", TrackWindowValue(&tracked.Metrics, CurrentWindowMetrics()))
  }

  /// Gets or sets the requested horizontal position.
  public prop X int32 { get -> track(&tracked.X, x) set(v) -> setPos("Window.X", ref x, v) }
  /// Gets or sets the requested vertical position.
  public prop Y int32 { get -> track(&tracked.Y, y) set(v) -> setPos("Window.Y", ref y, v) }

  /// Gets or sets the window state.
  public prop State WindowState {
    get -> TrackWindowValue(&tracked.State, state)
    set(v) {
      dropRestored(PfState)
      if !setUi("Window.State", ref state, v) { return }
      host?.SetState(v)
      tracked.State?.Sync(v)
    }
  }

  internal prop IsTransparent bool {
    get -> windowTarget?.IsTransparent ?? false
  }
  /// Gets or sets whether the system draws window decorations.
  public prop Decorated bool { get -> Follow(decorated) set(v) -> setBorder(true, v) }
  /// Gets or sets whether the user can resize the window.
  public prop Resizable bool { get -> Follow(resizable) set(v) -> setBorder(false, v) }
  /// Gets or sets the undecorated edge resize band inside the window, in logical pixels multiplied by UiScale. The default is 8.
  /// Windows and Wayland with the Goo SDL build resize from an outside border and from inside corner squares of ResizeBand size.
  /// macOS uses the AppKit resize area instead.
  /// Where an inside edge band is used, controls with OnClick and scrollbars take the pointer in that band. Corners extend max(2 * ResizeBand, 16) along each edge.
  public prop ResizeBand float64 { get -> Follow(resizeBand)
    set(v) -> setFinite("Window.ResizeBand", ref resizeBand, v, 0.0) }

  /// Reports whether the window holds native input focus.
  public prop IsFocused bool {
    get -> TrackWindowValue(&tracked.Focus, isFocused)
    private set(v) {
      isFocused = v
      tracked.Focus?.Sync(v)
    }
  }

  /// Occurs after the native window reports a new window state.
  public event StateChanged Action[WindowState] {
    add { wire("Window.StateChanged", ref notifications.StateChanged, value, true) }
    remove { wire("Window.StateChanged", ref notifications.StateChanged, value, false) }
  }
  internal event InputActivity Action[WindowInputKind] {
    add { wire("Window.InputActivity", ref notifications.InputActivity, value, true) }
    remove { wire("Window.InputActivity", ref notifications.InputActivity, value, false) }
  }
  /// Occurs when RequestClose or the user asks to close the window. Set Cancel to keep it open.
  /// An error in a handler also keeps it open. Close and OS termination do not raise this event.
  /// An accepted request does not raise it again while the window closes.
  public event Closing Action[WindowClosingEvent] {
    add { wire("Window.Closing", ref notifications.Closing, value, true) }
    remove { wire("Window.Closing", ref notifications.Closing, value, false) }
  }
  /// Occurs after the native window focus state changes.
  public event FocusChanged Action[bool] {
    add { wire("Window.FocusChanged", ref notifications.FocusChanged, value, true) }
    remove { wire("Window.FocusChanged", ref notifications.FocusChanged, value, false) }
  }
  /// Occurs after the native window reports a new stable size or display scale, first after the first layout.
  /// Callbacks run on the window UI thread after native metrics and layout settle, and do not rebuild a Cell.
  public event MetricsChanged Action[WindowMetrics] {
    add { MetricSubscriptions.AddWindow(this, value) }
    remove { MetricSubscriptions.RemoveWindow(this, value) }
  }
  internal event PresentationAccepted Action[WindowPresentationAccepted] {
    add { wire("Window.PresentationAccepted", ref notifications.PresentationAccepted, value, true) }
    remove { wire("Window.PresentationAccepted", ref notifications.PresentationAccepted, value, false) }
  }
  /// Occurs on the window UI thread after a rendered frame is accepted for presentation. Does not rebuild a Cell.
  public event FramePresented Action {
    add { wire("Window.FramePresented", ref notifications.FramePresented, value, true) }
    remove { wire("Window.FramePresented", ref notifications.FramePresented, value, false) }
  }

  /// Gets clipboard services for this window's UI thread.
  public prop Clipboard WindowClipboard { get -> clipboard ??= WindowClipboard(this) }
  /// Reports whether programmatic window movement is available.
  public prop CanMove bool { get -> ui("Window.CanMove", host?.CanMove == true) }

  internal func AttachDiagnostics(allowInput bool = false) DevToolsSession {
    requireUiThread("Window.AttachDiagnostics")
    if let cur = DiagnosticsSession {
      if allowInput { cur.EnableInput() }
      return cur
    }
    let session = DevToolsSession(this, allowInput)
    diagnosticsSession = session
    resolver.DebugOverrides = session.OverrideStore
    input.SetDiagnostics(
      (r Node?, k PointerEventKind, px float32, py float32, b PointerButton) ->
        DiagnosticsSession?.PointerEvent(r, k, px, py, b) == true,
      (k Key, _ KeyModifiers) -> DiagnosticsSession?.KeyEvent(k) == true)
    DevTools.Register(session)
    wakeRender()
    return session
  }

  internal func ClearDiagnostics(session DevToolsSession) {
    if DiagnosticsSession != session { return }
    diagnosticsSession = nil
    if capture.Owner == CapDiag { resetCapture() }
    resolver.DebugOverrides = nil
    input.SetDiagnostics(nil, nil)
    requestRender()
  }

  internal func RequestDiagnosticsFrame() -> wakeRender()
  internal func SetDiagnosticsInputActive(active bool) -> input.DiagnosticsInputActive = active
  internal func ResetInputForDiagnostics() {
    input.Reset(node, resolver)
    if !isFocused { input.FocusLost(node, resolver) }
  }

  private func resetCapture(full bool = false) {
    capture.Owner = CapNone
    capture.Pending = false
    capture.LossPending = false
    capture.Status = CapNotReady
    if full {
      capture.Reusable = nil
      capture.TerminalFailure = nil
    }
  }

  private func cancelPendingCaptureAsync() {
    let tcs = capture.Completion
    capture.Completion = nil
    capture.Cancellation.Dispose()
    capture.Cancellation = default(CancellationTokenRegistration)
    tcs?.TrySetResult(nil)
  }

  /// Starts an asynchronous capture of this window and returns a Task that resolves on completion.
  public func CaptureAsync(cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[WindowCapture?] {
    requireUiThread("Window.CaptureAsync")
    if cancellation.IsCancellationRequested || Closed.IsCancellationRequested || !isOpen
      || capture.Owner != CapNone || capture.Completion != nil
      || requestCaptureInternal(reusable) != CapReqOk { return Task.FromResult[WindowCapture?](nil) }
    let tcs = TaskCompletionSource[WindowCapture?](TaskCreationOptions.RunContinuationsAsynchronously)
    capture.Completion = tcs
    capture.AsyncOwned = true
    Interlocked.Exchange(&captureCancelled, 0)
    if cancellation.CanBeCanceled {
      capture.Cancellation = cancellation.Register(() -> {
        Interlocked.Exchange(&captureCancelled, 1)
        Post(cancelPendingCaptureAsync)
      })
    }
    wakeRender()
    return tcs.Task
  }

  private func completePendingCaptureAsync() {
    if !capture.AsyncOwned { return }
    capture.AsyncOwned = false
    let tcs = capture.Completion
    capture.Completion = nil
    capture.Cancellation.Dispose()
    capture.Cancellation = default(CancellationTokenRegistration)
    var res WindowCapture?
    try { res = pollCaptureInternal() } catch (_ Exception) { }
    tcs?.TrySetResult(Volatile.Read(&captureCancelled) != 0 ? nil : res)
  }

  internal func requestCaptureInternal(reusable WindowCapture?) WindowReadbackRequestStatus {
    requireUiThread("Window.CaptureAsync")
    if !isOpen { return CapReqNotReady }
    if GraphicsFailure?.SharedRuntime == true { return CapReqLost }
    guard let target = windowTarget else { return CapReqNotReady }
    if capture.Owner != CapNone { return CapReqBusy }
    capture.Reusable = reusable
    let s = startCapture(target, CapPub)
    if s != CapReqOk { capture.Reusable = nil }
    return s
  }

  private func startCapture(target WindowRenderTarget, owner WindowCaptureOwner) WindowReadbackRequestStatus {
    if let f = GraphicsFailure { return f.SharedRuntime ? CapReqLost : CapReqFailed }
    FlushDeferredVirtualization()
    if windowTarget != target { return CapReqNotReady }
    if target.PollCapture() == CapDone { target.TakeCaptureResult() }
    flushForeground()
    let s = target.RequestCapture(node, portalRoot, RenderBackground, RenderScale, capture.Reusable?.Pixels)
    if target is SoftwareWindowTarget && s == CapReqNotReady
      && (framebufferWidth <= 0 || framebufferHeight <= 0) { return CapReqNotReady }
    capture.Pending = s == CapReqBusy || s == CapReqNotReady
    if s != CapReqOk && !capture.Pending { return s }
    capture.Owner = owner
    capture.LossPending = false
    capture.Status = CapNotReady
    return CapReqOk
  }

  internal func CompleteGraphicsFailureCapture(failure VulkanTerminalFailure) {
    if capture.Owner == CapNone { return }
    let (owner, notify) = (capture.Owner, capture.Owner == CapPub && capture.Status == CapNotReady)
    capture.Pending = false
    capture.LossPending = false
    capture.Status = failure.SharedRuntime ? CapLost : CapFailed
    capture.Reusable = nil
    capture.TerminalFailure = failure.SharedRuntime
      ? GraphicsUnavailableException("Window capture failed: Vulkan device lost", failure.Error)
      : failure.Error
    if owner == CapTheme { completePendingThemeOverlayCapture() }
    else if notify { completePendingCaptureAsync() }
  }

  private prop isPublicOrThemeCapture bool { get -> capture.Owner == CapPub || capture.Owner == CapTheme }
  private func hasPendingPublicCapture() bool ->
    isPublicOrThemeCapture && capture.Status == CapNotReady
      && (!capture.Pending || (!queuePending && (Showing || firstShowPending())))

  private func advanceCapture() bool {
    guard let target = windowTarget else { return false }
    if capture.Pending && !target.QueueWorkPending {
      let req = startCapture(target, capture.Owner)
      if req != CapReqOk {
        capture.Pending = false
        capture.Status = req == CapReqLost ? resolveCaptureLoss() : CapFailed
        return isPublicOrThemeCapture && capture.Status != CapNotReady
      }
    }
    if !isPublicOrThemeCapture || capture.Pending || capture.Status != CapNotReady { return false }
    let s = capture.LossPending ? CapLost : target.PollCapture()
    capture.Status = s == CapLost ? resolveCaptureLoss() : s
    return capture.Status != CapNotReady
  }

  private func resolveCaptureLoss() WindowReadbackPollStatus {
    if vkTarget?.RecoveryRuntime()?.Runtime.DeviceLost == true {
      VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST)
    }
    capture.LossPending = GraphicsFailure != nil || vkTarget?.RecoveryRuntime()?.Runtime.DeviceLost == true
    return capture.LossPending ? CapNotReady : CapLost
  }

  private func throwCaptureFailure() {
    if capture.Status != CapFailed && capture.Status != CapLost { return }
    let err = capture.TerminalFailure ?? windowTarget?.CaptureFailure
      ?? InvalidOperationException(capture.Status == CapLost
        ? "Window capture failed: Vulkan device lost" : "Goo capture readback failed")
    resetCapture(true)
    ExceptionDispatchInfo.Capture(err).Throw()
  }

  private func takeCapture(owner WindowCaptureOwner, throwOnFail bool) WindowCapture? {
    if capture.Owner != owner || capture.Pending { return nil }
    guard let target = windowTarget else {
      resetCapture(true)
      return nil
    }
    if capture.Status == CapNotReady {
      let s = capture.LossPending ? CapLost : target.PollCapture()
      capture.Status = s == CapLost ? resolveCaptureLoss() : s
    }
    if capture.Status == CapNotReady { return nil }
    if throwOnFail { throwCaptureFailure() }
    let (ok, reusable) = (capture.Status == CapDone, owner == CapPub ? capture.Reusable : nil)
    resetCapture(true)
    if !ok { return nil }
    guard let res = target.TakeCaptureResult() else {
      if throwOnFail { throw InvalidOperationException("Goo capture result was unavailable") }
      return nil
    }
    return WindowCapture(res, reusable)
  }

  private func takeThemeTransitionCapture() WindowCapture? -> takeCapture(CapTheme, false)

  internal func pollCaptureInternal() WindowCapture? {
    requireUiThread("Window.CaptureAsync")
    return takeCapture(CapPub, true)
  }

  internal func RequestDiagnosticsCapture() WindowReadbackRequestStatus {
    if hostState.HotReloadPending {
      host?.Wake()
      return CapReqNotReady
    }
    if capture.Owner != CapNone { return CapReqBusy }
    guard let target = windowTarget else { return CapReqNotReady }
    let s = startCapture(target, CapDiag)
    if s == CapReqFailed {
      ExceptionDispatchInfo.Capture(
        target.CaptureFailure ?? InvalidOperationException("Goo capture readback failed")).Throw()
    }
    return s
  }

  internal func PollDiagnosticsCapture() WindowReadbackResult? {
    if capture.Owner != CapDiag { return nil }
    throwCaptureFailure()
    guard let target = windowTarget else { return nil }
    let res = target.PollCapture()
    if res == CapNotReady { return nil }
    capture.Owner = CapNone
    if res != CapDone {
      capture.Status = res
      throwCaptureFailure()
    }
    return target.TakeCaptureResult() ?? throw InvalidOperationException("Goo capture result was unavailable")
  }

  internal func RequestDiagnosticsRebuild() {
    Root?.RequestHotReloadRebuild()
    dirtyRender()
  }
  internal func InvalidateDiagnosticsOverride(n Node) -> resolver.Invalidate(n, false)
  internal func CompleteDiagnosticsOverrideReset(n Node, fields IEnumerable[StyleField]) {
    for f in fields {
      if inheritable(f) { resolver.PropagateDebugInheritance(n, f) }
      resolver.RecordDebugResolvedChange(f)
    }
    // The styles and the parent can have changed during the override.
    resolver.Invalidate(n, false)
    resolver.InvalidateInherited(n, StyleFields.InheritableMask)
  }
}

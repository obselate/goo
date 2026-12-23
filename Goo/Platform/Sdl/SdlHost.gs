package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.InteropServices

internal data struct SdlHostPoint(X int32, Y int32) { }

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate SdlHostRawHitTest(nativeWindow nint, point nint, userData nint) SDLHitTestResult;

internal unsafe partial class SdlHost : IDisposable, WindowHost, VulkanSurfaceHost,
  SoftwareSurfaceHost, NativeDragHost, PinchInputHost {
  internal var CallbackContext WindowCallbackContext?
  internal var NativeDrop NativeDropState?
  internal var TitlebarBinding SdlTitlebarBinding?
  private const MousePointerId int64 = 0L
  private const ScaleEps float32 = 0.001F
  private const DensityDrift float32 = 0.1F

  private let hitTest ((int32, int32) -> WindowHitResult)
  private let hitTestDel SdlHostRawHitTest
  private let occlusionSupported bool
  private let pacing SdlFramePacing = SdlFramePacing()
  private let touchPointers Dictionary[TouchContactKey, int64] = Dictionary[TouchContactKey, int64]()
  private let waylandWindowProperties uint32
  private var window SDLWindowPtr = SDLWindowPtr.Null
  private var windowId uint32
  private var windowHandle nint
  private var windowsHwnd nint
  private var winSmallIcon nint
  private var winBigIcon nint
  private var windowDecorated bool = true
  private var disposed bool
  private var runtimeOwned bool
  private var vulkanOwned bool
  private var vsync bool
  private var pendingEvents bool
  private var textInputActive bool
  private var hitTestEnabled bool
  private var pointerButtons PointerButtons
  private var pixelDensity float32
  private var lastDisplayScale float32
  private var pixelDensityChange bool
  private var metricsDirty bool
  private var penPressures Dictionary[int64, float32]?
  private var nextTouchPointerId int64 = Int64.MinValue
  private var hasWaylandSurface bool
  private var safeAreaInsets Edges = Edges(0)
  private var popupParent SdlHost?
  private var popupTimestamp uint64
  private var popupKind PopupKind
  private var normalBounds SDLRect
  private var placementRestoredState WindowState
  private var nextPacingRefreshTicks int64

  internal init(title string, width int32, height int32, x int32, y int32,
    positionSet bool, state WindowState, decorated bool, resizable bool,
    transparent bool, vsync bool, hitTest ((int32, int32) -> WindowHitResult),
    popupParent SdlHost? = nil, popupKind PopupKind = PopupKind.Menu, popupTimestamp uint64 = 0uL,
    popupAnchor ElementRect = default(ElementRect),
    popupPlacement PortalPlacement = PortalPlacement.BottomStart,
    popupScale float32 = 1.0F, minWidth int32 = 0, minHeight int32 = 0,
    ownsVulkanPresentation bool = false) {
    this.hitTest = hitTest
    hitTestDel = HitTest
    SdlRuntime.Acquire()
    runtimeOwned = true
    let drv = SdlRuntime.VideoDriver
    occlusionSupported = drv == "wayland" || drv == "cocoa"
    try {
      if !RendererSelection.Software && !PlatOs.Mac { vulkanOwned = SdlRuntime.AcquireVulkan() }
      if let parent = popupParent {
        CreatePopup(parent, width, height, popupKind, popupTimestamp, popupAnchor, popupPlacement, popupScale)
      } else {
        waylandVulkanFrame = ownsVulkanPresentation && drv == "wayland"
        CreateWindow(title, width, height, x, y, positionSet, minWidth, minHeight, decorated, transparent)
        waylandVulkanFrame = waylandVulkanFrame && SDL.SDL_GetBooleanProperty(
          SDL.GetWindowProperties(window), "Goo.Wayland.VulkanFrameAvailable.1", 0) != 0
      }
      windowId = SDL.GetWindowID(window)
      if windowId == 0u { ThrowSdl("SDL_GetWindowID") }
      windowHandle = SDL.SDL_GetWindowFromID(windowId)
      if windowHandle == nint(0) { ThrowSdl("SDL_GetWindowFromID") }
      if drv == "wayland" { waylandWindowProperties = SDL.GetWindowPropertiesRaw(windowHandle) }
      SdlRuntime.Register(windowId, Dispatch, IsPopup ? nil : NotifyLiveExposed)
      BindNativeFocus()
      if popupParent == nil {
        if PlatOs.Win {
          let hwnd = WindowsHandle()
          WindowsBackdrop.SetFlag(hwnd, 1, transparent)
          if transparent && !RendererSelection.Software { WindowsBackdrop.SuppressTransparentErase(hwnd) }
        }
        SetBorder(decorated, resizable)
        ObserveNormalPlacement()
        SetState(state)
      } else if PlatOs.Win {
        WindowsBackdrop.ConfigurePopup(WindowsHandle(), popupKind == PopupKind.Tooltip, !RendererSelection.Software)
      }
      SetVSync(vsync)
      RefreshMetrics()
      if LogicalWidth > 0 && FramebufferWidth > 0 {
        pixelDensity = float32(FramebufferWidth) / float32(LogicalWidth)
      }
      lastDisplayScale = DisplayScale
      var px = 0
      var py = 0
      Require(SDL.SDL_GetWindowPosition(window, &px, &py), "SDL_GetWindowPosition")
      X = px
      Y = py
      RefreshDisplayPacing(true)
    } catch {
      Dispose()
      rethrow
    }
  }

  public event MetricsChanged Action[int32, int32, int32, int32]
  public event Moved Action[int32, int32]
  public event DisplayChanged Action
  public event StateChanged Action[WindowState]
  public event FocusChanged Action[bool]
  public event VisibilityChanged Action
  public event OcclusionChanged Action[WindowOcclusion]
  public event PreferencesChanged Action[PlatformPreferences]
  public event CloseRequested Action[WindowCloseReason]
  public event Closed Action?
  public event Exposed Action
  public event PointerMoved Action[int64, PointerDevice, float32, float32,
    PointerButtons, float32, KeyModifiers]
  public event PointerPressed Action[int64, PointerDevice, float32, float32,
    PointerButton, PointerButtons, float32, KeyModifiers]
  public event PointerReleased Action[int64, PointerDevice, float32, float32,
    PointerButton, PointerButtons, float32, KeyModifiers]
  public event PointerCanceled Action[int64, PointerDevice]
  public event PointerHoverInvalidated Action
  public event Wheel Action[float32, float32, float32, float32, KeyModifiers, WheelPrecision]
  public event KeyPressed Action[Key, KeyModifiers, int32]
  public event KeyReleased Action[Key, KeyModifiers, int32]
  public event TextEntered Action[string]
  public event TextEditing Action[string, int32, int32]
  public event TextEditingCandidates Action[IReadOnlyList[string], int32, bool]
  public event TextCompositionCanceled Action
  internal event SafeAreaChanged Action

  public prop LogicalWidth int32 { get; private set }
  public prop LogicalHeight int32 { get; private set }
  public prop FramebufferWidth int32 { get; private set }
  public prop FramebufferHeight int32 { get; private set }
  public prop DisplayScale float32 { get -> SDL.SDL_GetWindowDisplayScale(window) }
  public prop PixelDensity float32 { get -> SDL.SDL_GetWindowPixelDensity(window) }
  public prop X int32 { get; private set }
  public prop Y int32 { get; private set }
  public prop IsClosing bool { get; private set }
  public prop IsTextInputActive bool { get -> textInputActive }
  public prop VSync bool { get -> vsync }
  public prop HasPendingEvents bool { get -> pendingEvents }
  public prop OutsideResizeBorder bool { get; private set }
  public prop IsPopup bool { get -> popupParent != nil }
  public prop Transparent bool { get -> LiveFlag(SDLWindowFlags.Transparent) }
  public prop NativeResizable bool { get -> LiveFlag(SDLWindowFlags.Resizable) }
  public prop WindowHandle nint { get -> LiveHandle() }
  public prop CanMove bool { get -> !LiveBool(hasWaylandSurface) }
  internal prop NativeWindow SDLWindowPtr { get -> window }
  internal prop FramePacing SdlFramePacing { get -> pacing }
  internal prop SafeAreaInsets Edges { get -> safeAreaInsets; private set -> safeAreaInsets = value }
  public prop SchedulerPacingAvailable bool {
    get -> !disposed && !IsClosing && FramebufferWidth > 0 && FramebufferHeight > 0
      && !HasFlag(SDLWindowFlags.Hidden | SDLWindowFlags.Minimized | SDLWindowFlags.Occluded)
      && IsPresentationFrameReady()
  }
  internal prop HasPopupKeyboardFocus bool {
    get -> !disposed && SDL.SDL_GetKeyboardFocus() == window
      && (!focusHookInstalled || IsChild(focusWindow, GetFocus()) == 0)
  }
  internal prop ResizeConstraints WindowResizeConstraints {
    get -> waylandWindowProperties == 0u || disposed ? WindowResizeConstraints.None
      : WindowResizeConstraints(
          SDL.SDL_GetNumberProperty(waylandWindowProperties, "Goo.Window.ResizeConstraints.1", 0L))
  }

  shared {
    internal func BuildWindowFlags(transparent bool) SDLWindowFlags {
      var f = SDLWindowFlags.HighPixelDensity | SDLWindowFlags.Hidden | SDLWindowFlags.Resizable
      if !RendererSelection.Software {
        if PlatOs.Mac { f |= SDLWindowFlags.Metal }
        else if !VulkanDrivers.ManualLoader { f |= SDLWindowFlags.Vulkan }
      }
      return transparent ? f | SDLWindowFlags.Transparent : f
    }

    internal func EvaluateHitTest(hitTest ((int32, int32) -> WindowHitResult),
      x int32, y int32) SDLHitTestResult {
      try { return SdlHitTest(hitTest(x, y)) } catch (_ Exception) { return SDLHitTestResult.Normal }
    }

    internal func SdlHitTest(r WindowHitResult) SDLHitTestResult ->
      r <= WindowHitResult.Left ? SDLHitTestResult(int32(r)) : SDLHitTestResult.Normal

    internal func ConstrainInitialBounds(req ElementRect, minW int32, minH int32,
      posSet bool, usable ElementRect) ElementRect {
      if usable.Width <= 0.0 || usable.Height <= 0.0 { return req }
      let w = Math.Max(Math.Max(1, minW), Math.Min(req.Width, usable.Width))
      let h = Math.Max(Math.Max(1, minH), Math.Min(req.Height, usable.Height))
      let r = usable.X + Math.Max(0.0, usable.Width - w)
      let b = usable.Y + Math.Max(0.0, usable.Height - h)
      return ElementRect{
        X: posSet ? Math.Clamp(req.X, usable.X, r) : Math.Floor((usable.X + r) / 2.0),
        Y: posSet ? Math.Clamp(req.Y, usable.Y, b) : Math.Floor((usable.Y + b) / 2.0),
        Width: w, Height: h,
      }
    }

    internal func ReadDisplays() IReadOnlyList[WindowDisplay] {
      var count = 0
      let raw = SDL.SDL_GetDisplays(&count)
      if raw == nil { throw InvalidOperationException("SDL_GetDisplays failed: " + SDL.GetErrorS()) }
      try {
        let res = List[WindowDisplay](count)
        for i in 0 ... count {
          res.Add(ReadDisplay(raw[i])
            ?? throw InvalidOperationException("SDL_GetDisplayBounds failed: " + SDL.GetErrorS()))
        }
        return res.AsReadOnly()
      } finally { SDL.Free(raw) }
    }

    private func ToRect(r SDLRect) ElementRect ->
      ElementRect{ X: float64(r.X), Y: float64(r.Y), Width: float64(r.W), Height: float64(r.H) }

    private func ReadDisplay(id uint32) WindowDisplay? {
      var nb = SDLRect{}
      if id == 0u || SDL.SDL_GetDisplayBounds(id, &nb) == 0 { return nil }
      var nu = SDLRect{}
      let usable ElementRect? = SDL.SDL_GetDisplayUsableBounds(id, &nu) != 0 ? ToRect(nu) : nil
      let scale = SDL.SDL_GetDisplayContentScale(id)
      return WindowDisplay(WindowDisplayId{ NativeValue: id }, SdlRuntime.GetDisplayName(id),
        ToRect(nb), usable, scale > 0.0F ? scale : 0.0F)
    }

    private func HasDisplay(id uint32) bool {
      var count = 0
      let raw = SDL.SDL_GetDisplays(&count)
      if raw == nil { return false }
      try {
        for i in 0 ... count { if raw[i] == id { return true } }
        return false
      } finally { SDL.Free(raw) }
    }

    private func PlRes(op WindowOperationResult, pl WindowPlacement = default(WindowPlacement),
      applied WindowPlacementFields = WindowPlacementFields.None, err string = "") WindowPlacementResult ->
      WindowPlacementResult(op, pl, applied, err)
  }

  public func PollEvents() {
    ThrowIfDisposed()
    SdlRuntime.PollEvents()
    FinishEventPump()
  }

  public func WaitEvents(timeoutMs int32) {
    ThrowIfDisposed()
    SdlRuntime.WaitEvents(timeoutMs)
    FinishEventPump()
  }

  private func FinishEventPump() {
    ThrowNativeTransferFailure()
    if !disposed { RefreshMetricsIfChanged() }
  }

  public func ClearPendingEvents() { pendingEvents = false }
  public func MarkFrame(nowTicks float64) -> pacing.MarkFrame(nowTicks)
  public func DeferFrame(nowTicks float64) -> pacing.Defer(nowTicks)
  public func RetryFrame(nowTicks float64) -> pacing.Retry(nowTicks)
  public func IsFrameDue(nowTicks float64) bool -> pacing.IsDue(nowTicks)
  public func FrameWaitMilliseconds(nowTicks float64, fallbackMs int32) int32 ->
    pacing.WaitMilliseconds(nowTicks, fallbackMs)
  public func Wake() { if !disposed { SdlRuntime.Wake() } }
  public func SetTitle(value string) -> Require(SDL.SDL_SetWindowTitle(Live(), value), "SDL_SetWindowTitle")
  public func SetMinimumSize(w int32, h int32) {
    let live = Live()
    ApplySdlBounds(() -> Require(SDL.SDL_SetWindowMinimumSize(live, w, h), "SDL_SetWindowMinimumSize"))
  }
  public func SetMaximumSize(w int32, h int32) {
    let live = Live()
    ApplySdlBounds(() -> Require(SDL.SDL_SetWindowMaximumSize(live, w, h), "SDL_SetWindowMaximumSize"))
  }

  // SDL re-applies the size of this window and its owned windows after a limit, size or position change.
  private func ApplySdlBounds(apply Action) {
    let previous = WindowsBackdrop.SdlAppliesBounds
    WindowsBackdrop.SdlAppliesBounds = true
    try { apply() } finally { WindowsBackdrop.SdlAppliesBounds = previous }
  }
  public func SetVSync(value bool) {
    ThrowIfDisposed()
    vsync = value
  }
  public func BeginClose() {
    ThrowIfDisposed()
    IsClosing = true
  }
  public func SetCursor(value Cursor) { if SDL.SDL_GetMouseFocus() == Live() { SdlRuntime.SetCursor(value) } }
  public func GetDisplays() IReadOnlyList[WindowDisplay] {
    ThrowIfDisposed()
    return ReadDisplays()
  }
  public func GetCurrentDisplay() WindowDisplay? -> ReadDisplay(SDL.GetDisplayForWindow(Live()))

  public func RefreshDisplayPacing(reset bool) {
    if disposed || window.IsNull { return }
    let now = Stopwatch.GetTimestamp()
    nextPacingRefreshTicks = now + Stopwatch.Frequency / 4L
    let did = SDL.GetDisplayForWindow(window)
    var rate = 0.0
    if did != 0u {
      var mode = HasFlag(SDLWindowFlags.Fullscreen)
        ? SDL.SDL_GetCurrentDisplayMode(did) : SDL.SDL_GetDesktopDisplayMode(did)
      if mode == nil { mode = SDL.SDL_GetCurrentDisplayMode(did) }
      if mode != nil {
        rate = mode -> RefreshRateNumerator > 0 && mode -> RefreshRateDenominator > 0
          ? float64(mode -> RefreshRateNumerator) / float64(mode -> RefreshRateDenominator)
          : float64(mode -> RefreshRate)
      }
    }
    pacing.Refresh(did, rate, float64(now), reset)
  }

  internal func RefreshDisplayPacingForDisplay(displayId uint32) {
    if disposed || window.IsNull { return }
    let cur = SDL.GetDisplayForWindow(window)
    if displayId == 0u || cur == 0u || cur == displayId || pacing.DisplayId == displayId {
      RefreshDisplayPacing(true)
    }
  }

  private func CanSyncWinClient() bool ->
    PlatOs.Win && !WindowsBackdrop.IsFullscreen(WindowsHandle()) && !HasFlag(SDLWindowFlags.Maximized)

  public func SetSize(width int32, height int32) {
    ThrowIfDisposed()
    PreferRequestedExtentForTest = false
    ApplySdlBounds(() -> Require(SDL.SDL_SetWindowSize(window, width, height), "SDL_SetWindowSize"))
    if CanSyncWinClient() { WindowsBackdrop.SyncClient(WindowsHandle(), 0, 0, width, height, false, true) }
  }

  public func SetPosition(x int32, y int32) {
    if !CanMove { return }
    ApplySdlBounds(() -> Require(SDL.SDL_SetWindowPosition(window, x, y), "SDL_SetWindowPosition"))
    if CanSyncWinClient() { WindowsBackdrop.SyncClient(WindowsHandle(), x, y, 0, 0, true, false) }
  }

  public func SetBorder(decorated bool, resizable bool) {
    ThrowIfDisposed()
    windowDecorated = decorated
    if !decorated { SetHitTestEnabled(true) }
    let winFrame = PlatOs.Win && !decorated && resizable
    SyncExtent(false)
    let w = LogicalWidth
    let h = LogicalHeight
    Require(SDL.SDL_SetWindowBordered(window, WinApi.U8(decorated || winFrame)), "SDL_SetWindowBordered")
    Require(SDL.SDL_SetWindowResizable(window, WinApi.U8(resizable)), "SDL_SetWindowResizable")
    if contentUnderTitlebar { MacBackdrop.SetContentUnderTitlebar(macWindow, true) }
    if decorated && !contentUnderTitlebar { SetHitTestEnabled(false) }
    if PlatOs.Win {
      let hwnd = WindowsHandle()
      let fs = WindowsBackdrop.IsFullscreen(hwnd)
      WindowsBackdrop.SetCaption(hwnd, decorated)
      if !fs { WindowsBackdrop.SyncClient(hwnd, 0, 0, w, h, false, true) }
    }
    let outside = !decorated && resizable
    var wlBorder = false
    if hasWaylandSurface {
      try { wlBorder = SDL.Goo_SetWindowResizeBorder(windowHandle, outside ? 12 : 0) != 0 }
      catch (_ EntryPointNotFoundException) { }
    }
    OutsideResizeBorder = outside && (wlBorder || winFrame || PlatOs.Mac)
  }

  public func StartTextInput() bool {
    if LiveBool(textInputActive) { return true }
    if SDL.SDL_StartTextInput(window) == 0 { return false }
    textInputActive = true
    return true
  }

  public func StopTextInput() {
    if !LiveBool(textInputActive) { return }
    Require(SDL.SDL_StopTextInput(window), "SDL_StopTextInput")
    textInputActive = false
  }

  public func SetImeArea(x int32, y int32, w int32, h int32, cursor int32) bool {
    if !LiveBool(textInputActive) { return false }
    var area = SDLRect(x, y, w, h)
    return SDL.SDL_SetTextInputArea(window, &area, cursor) != 0
  }

  public func GetClipboardText() ClipboardTextResult {
    ThrowIfDisposed()
    SDL.SDL_ClearError()
    let native = SDL.SDL_GetClipboardText()
    try {
      let err = SDL.GetErrorS()
      if !String.IsNullOrEmpty(err) { return ClipboardTextResult(ClipboardReadStatus.Failed, error: err) }
      let text = ClipboardTransfer.BoundedUtf8(nint(native), ClipboardTransfer.MaxTextBytes)
      return ClipboardTextResult(
        text.Length == 0 ? ClipboardReadStatus.Empty : ClipboardReadStatus.Success, text)
    } catch (e ClipboardLimitException) {
      return ClipboardTextResult(ClipboardReadStatus.TooLarge, error: e.Message)
    } catch (e Exception) { return ClipboardTextResult(ClipboardReadStatus.Failed, error: e.Message) }
    finally { SDL.Free(*void(native)) }
  }

  public func SetClipboardText(value string) ClipboardWriteResult {
    ThrowIfDisposed()
    SDL.SDL_ClearError()
    return SDL.SDL_SetClipboardText(value) != 0
      ? ClipboardWriteResult(DataTransferStatus.Success)
      : ClipboardWriteResult(DataTransferStatus.Failed, SDL.GetErrorS())
  }

  internal func SetOwner(parent SdlHost, modal bool) {
    if SDL.SDL_SetWindowParent(Live(), parent.NativeWindow) == 0 {
      throw NotSupportedException("Backend could not establish window ownership: " + SDL.GetErrorS())
    }
    if modal && SDL.SDL_SetWindowModal(window, uint8(1)) == 0 {
      throw NotSupportedException("Backend could not establish modal semantics: " + SDL.GetErrorS())
    }
  }

  internal func GetNativeWindowHandle() NativeWindowHandle {
    let p = SDL.GetWindowPropertiesRaw(LiveHandle())
    if p == 0u { return default(NativeWindowHandle) }
    let drv = SdlRuntime.VideoDriver
    if drv == "wayland" {
      let h = SDL.GetPointerPropertyRaw(p, "SDL.window.wayland.surface", nint(0))
      let d = SDL.GetPointerPropertyRaw(p, "SDL.window.wayland.display", nint(0))
      return h != nint(0) && d != nint(0)
        ? NativeWindowHandle(NativeWindowKind.Wayland, h, d) : default(NativeWindowHandle)
    }
    let key = drv == "windows" ? "SDL.window.win32.hwnd"
      : (drv == "cocoa" ? "SDL.window.cocoa.window" : "")
    let h = key != "" ? SDL.GetPointerPropertyRaw(p, key, nint(0)) : nint(0)
    return h == nint(0) ? default(NativeWindowHandle)
      : NativeWindowHandle(drv == "windows" ? NativeWindowKind.Win32 : NativeWindowKind.Cocoa, h, nint(0))
  }

  public func SetFullscreenDisplay(display WindowDisplayId) WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    let id = display.NativeValue
    if id == 0u || !HasDisplay(id) { return WindowOperationResult.Failed }
    let pos = int32(0x2FFF0000u | id)
    if (SDL.SDL_SetWindowPosition(window, pos, pos) == 0 && CanMove) || !EnterNativeFullscreen() {
      return WindowOperationResult.Failed
    }
    RefreshMetricsIfChanged()
    Wake()
    return WindowOperationResult.Accepted
  }

  private func CreatePopup(parent SdlHost, w int32, h int32, kind PopupKind,
    ts uint64, anchor ElementRect, placement PortalPlacement, scale float32) {
    popupParent = parent
    popupKind = kind
    popupTimestamp = ts
    let pos = PopupWindow.PopupPosition(anchor, w, h, placement, scale)
    let f = (BuildWindowFlags(true) & ~SDLWindowFlags.Resizable)
      | (kind == PopupKind.Menu ? SDLWindowFlags.PopupMenu : SDLWindowFlags.Tooltip)
      // Only popup creation accepts this flag. WindowsBackdrop removes it while the owner is not topmost.
      | (PlatOs.Win ? SDLWindowFlags.AlwaysOnTop : SDLWindowFlags.None)
    window = SDL.SDL_CreatePopupWindow(parent.window, int32(pos.X), int32(pos.Y), w, h, uint64(f))
    if window.IsNull { ThrowSdl("SDL_CreatePopupWindow") }
    hasWaylandSurface = WinProp("SDL.window.wayland.surface") != nint(0)
    if hasWaylandSurface && !ConfigurePopupGrab(anchor, placement, scale) {
      throw PopupActivationException(SDL.GetErrorS())
    }
  }

  private func ConfigurePopupGrab(anchor ElementRect, placement PortalPlacement, scale float32) bool {
    guard let parent = popupParent else { return false }
    let x = PopupWindow.PopupCoordinate(anchor.X, scale)
    let y = PopupWindow.PopupCoordinate(anchor.Y, scale)
    let w = PopupWindow.PopupCoordinate(anchor.Width, scale)
    let h = PopupWindow.PopupCoordinate(anchor.Height, scale)
    if x < 0 || y < 0 || int64(x) + w > parent.LogicalWidth || int64(y) + h > parent.LogicalHeight {
      throw ArgumentOutOfRangeException("anchor", "A Wayland popup anchor must be inside its parent")
    }
    let ts = popupKind == PopupKind.Menu ? popupTimestamp : 0uL
    return SDL.Goo_ConfigurePopup(parent.WindowHandle, nint(window.Handle), ts,
      Math.Min(x, parent.LogicalWidth - 1), Math.Min(y, parent.LogicalHeight - 1),
      Math.Max(1, w), Math.Max(1, h), int32(placement)) != 0
  }

  internal func ShowPopup() {
    ThrowIfDisposed()
    let winMenu = PlatOs.Win && popupKind == PopupKind.Menu
    if winMenu { Require(SDL.SDL_RaiseWindow(popupParent!!.window), "SDL_RaiseWindow") }
    firstShowMapping = true
    Require(SDL.SDL_ShowWindow(window), "SDL_ShowWindow")
    if winMenu { Require(SDL.SDL_RaiseWindow(window), "SDL_RaiseWindow") }
  }

  internal func UpdatePopup(anchor ElementRect, w int32, h int32,
    placement PortalPlacement, scale float32) WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    let pos = PopupWindow.PopupPosition(anchor, w, h, placement, scale)
    if hasWaylandSurface && !ConfigurePopupGrab(anchor, placement, scale) {
      return WindowOperationResult.Unsupported
    }
    return WinOp(SDL.SDL_SetWindowSize(window, w, h) != 0
      && SDL.SDL_SetWindowPosition(window, int32(pos.X), int32(pos.Y)) != 0)
  }

  private func IsNormalPlacement(flags uint64) bool ->
    (flags & uint64(SDLWindowFlags.Maximized | SDLWindowFlags.Minimized | SDLWindowFlags.Fullscreen)) == 0uL

  private func ObserveNormalPlacement() uint64 {
    let flags = SDL.GetWindowFlags(window)
    if !IsNormalPlacement(flags) { return flags }
    var x = 0
    var y = 0
    var w = 0
    var h = 0
    Require(SDL.SDL_GetWindowPosition(window, &x, &y), "SDL_GetWindowPosition")
    Require(SDL.SDL_GetWindowSize(window, &w, &h), "SDL_GetWindowSize")
    normalBounds = SDLRect(x, y, w, h)
    return flags
  }

  private func NativePlacementState(flags uint64) WindowState ->
    (flags & uint64(SDLWindowFlags.Minimized)) != 0uL ? WindowState.Minimized
      : ((flags & uint64(SDLWindowFlags.Fullscreen)) != 0uL ? WindowState.Fullscreen
      : ((flags & uint64(SDLWindowFlags.Maximized)) != 0uL ? WindowState.Maximized : WindowState.Normal))

  public func CapturePlacement() WindowPlacementResult {
    if disposed || IsClosing { return PlRes(WindowOperationResult.Closed) }
    try {
      let flags = ObserveNormalPlacement()
      if normalBounds.W <= 0 || normalBounds.H <= 0 {
        return PlRes(WindowOperationResult.Failed, err: "Normal bounds are unavailable")
      }
      let actual = NativePlacementState(flags)
      let restored = (flags & uint64(SDLWindowFlags.Fullscreen)) != 0uL ? WindowState.Fullscreen
        : (actual == WindowState.Minimized ? placementRestoredState : actual)
      let d = GetCurrentDisplay()
      var f = WindowPlacementFields.NormalSize | WindowPlacementFields.State
      if CanMove { f |= WindowPlacementFields.Position }
      if restored == WindowState.Fullscreen && d != nil { f |= WindowPlacementFields.FullscreenDisplay }
      return PlRes(WindowOperationResult.Accepted, WindowPlacement{
        Fields: f, State: restored, DisplayName: d?.Name ?? "", DisplayBounds: d?.Bounds ?? ElementRect{},
        DisplayScale: d?.ContentScale ?? 0.0, NormalBounds: ToRect(normalBounds),
      })
    } catch (e InvalidOperationException) { return PlRes(WindowOperationResult.Failed, err: e.Message) }
  }

  private func HasField(fs WindowPlacementFields, f WindowPlacementFields) bool ->
    (fs & f) != WindowPlacementFields.None

  public func ApplyPlacement(value WindowPlacement) WindowPlacementResult {
    if disposed || IsClosing { return PlRes(WindowOperationResult.Closed) }
    var applied = WindowPlacementFields.None
    try {
      let orig = NativePlacementState(SDL.GetWindowFlags(window))
      let hasState = HasField(value.Fields, WindowPlacementFields.State)
      let target = hasState ? value.State : orig
      var display WindowDisplay? = nil
      if HasField(value.Fields, WindowPlacementFields.FullscreenDisplay) {
        for c in GetDisplays() {
          if String.Equals(c.Name, value.DisplayName, StringComparison.Ordinal)
            && c.Bounds.Equals(value.DisplayBounds)
            && (value.DisplayScale == 0.0 || c.ContentScale == value.DisplayScale) {
            display = c
            break
          }
        }
        if display == nil {
          return PlRes(WindowOperationResult.Failed, err: "The saved fullscreen display is unavailable")
        }
      }
      if hasState && target != WindowState.Minimized { minimizePending = false }
      let size = HasField(value.Fields, WindowPlacementFields.NormalSize)
      let pos = CanMove && HasField(value.Fields, WindowPlacementFields.Position)
      if (size || pos) && orig != WindowState.Normal {
        SetState(WindowState.Normal)
        Require(SDL.SyncWindow(window), "SDL_SyncWindow")
      }
      if size {
        SetSize(int32(Math.Round(value.NormalBounds.Width)), int32(Math.Round(value.NormalBounds.Height)))
        applied |= WindowPlacementFields.NormalSize
      }
      if pos {
        SetPosition(int32(Math.Round(value.NormalBounds.X)), int32(Math.Round(value.NormalBounds.Y)))
        applied |= WindowPlacementFields.Position
      }
      if size || pos {
        Require(SDL.SyncWindow(window), "SDL_SyncWindow")
        ObserveNormalPlacement()
      }
      if let chosen = display {
        let res = SetFullscreenDisplay(chosen.Id)
        if res != WindowOperationResult.Accepted {
          return PlRes(res, applied: applied, err: "Fullscreen display selection failed")
        }
        applied |= WindowPlacementFields.FullscreenDisplay | WindowPlacementFields.State
      } else if hasState || ((size || pos) && orig != WindowState.Normal) {
        if target != NativePlacementState(SDL.GetWindowFlags(window)) { SetState(target) }
        if hasState { applied |= WindowPlacementFields.State }
      }
      return PlRes(applied == WindowPlacementFields.None
        ? WindowOperationResult.Unsupported : WindowOperationResult.Accepted, applied: applied)
    } catch (e InvalidOperationException) {
      return PlRes(WindowOperationResult.Failed, applied: applied, err: e.Message)
    }
  }

  public func Dispose() {
    if disposed { return }
    SdlRuntime.RequireMainThread("SdlHost.Dispose")
    CancelNativeDrag()
    if nativeDrag?.WindowsSource != nil {
      windowsDragDisposePending = true
      return
    }
    try {
      UncloakWindowsIfNeeded()
      windowsDrop?.Dispose()
      windowsDrop = nil
      ReleasePreferencePortal()
      nativeBackdrop?.Dispose()
      nativeBackdrop = nil
      BackdropAvailable = false
      disposed = true
      SdlTitlebarHooks.Unbind(this)
      UnbindNativeFocus()
      if windowId != 0u {
        SdlRuntime.Unregister(windowId)
        windowId = 0u
      }
      if !window.IsNull {
        if textInputActive {
          SDL.SDL_StopTextInput(window)
          textInputActive = false
        }
        if hitTestEnabled {
          hitTestEnabled = false
          SDL.SDL_SetWindowHitTest(windowHandle, nint(0), nint(0))
        }
        let hwnd = PlatOs.Win ? WindowsHandle() : nint(0)
        if PlatOs.Mac {
          WaitMacFullscreenTransition()
          SDL.SyncWindow(window)
          if HasFlag(SDLWindowFlags.Fullscreen) {
            SDL.SDL_SetWindowFullscreen(window, 0)
            WaitMacFullscreenTransition()
            SDL.SyncWindow(window)
          }
        }
        if PlatOs.Win && popupParent != nil && popupKind == PopupKind.Menu {
          SDL.SDL_HideWindow(window)
        }
        SDL.SDL_DestroyWindow(window)
        if PlatOs.Win { WindowsBackdrop.DestroyWindowIcons(ref winSmallIcon, ref winBigIcon) }
        if hwnd != nint(0) { WindowsBackdrop.ClearWindow(hwnd) }
        window = SDLWindowPtr.Null
        windowHandle = nint(0)
        windowsHwnd = nint(0)
      }
      if vulkanOwned {
        vulkanOwned = false
        SdlRuntime.ReleaseVulkan()
      }
      if runtimeOwned {
        runtimeOwned = false
        SdlRuntime.Release()
      }
    } finally {
      let closed = Closed
      Closed = nil
      closed?.Invoke()
    }
  }

  private func CreateWindow(title string, w int32, h int32, x int32, y int32,
    posSet bool, minW int32, minH int32, decorated bool, transparent bool) {
    var flags = BuildWindowFlags(transparent) | (decorated ? SDLWindowFlags.None : SDLWindowFlags.Borderless)
    var req = ElementRect{ X: x, Y: y, Width: w, Height: h }
    var sMinW = minW
    var sMinH = minH
    let r = SDLRect(x, y, w, h)
    let did = posSet ? SDL.SDL_GetDisplayForRect(in r) : SDL.SDL_GetPrimaryDisplay()
    let scale = DisplayScale.ResolveInitialContentScale(SDL.SDL_GetDisplayContentScale(did))
    if scale != 1.0 {
      req = ElementRect{ X: req.X, Y: req.Y, Width: Math.Max(1.0, Math.Round(req.Width * scale)),
        Height: Math.Max(1.0, Math.Round(req.Height * scale)) }
      if sMinW > 0 { sMinW = Math.Max(1, int32(Math.Round(float64(sMinW) * scale))) }
      if sMinH > 0 { sMinH = Math.Max(1, int32(Math.Round(float64(sMinH) * scale))) }
    }
    let usable = ReadDisplay(did)?.UsableBounds
    let b = usable != nil ? ConstrainInitialBounds(req, sMinW, sMinH, posSet, usable) : req
    let props = SDL.SDL_CreateProperties()
    if props == 0u { ThrowSdl("SDL_CreateProperties") }
    try {
      Require(SDL.SDL_SetStringProperty(props, "SDL.window.create.title", title), "SDL_SetStringProperty")
      for p in [](string, int64){
        ("width", int64(b.Width)), ("height", int64(b.Height)),
        ("flags", int64(flags)), ("x", int64(b.X)), ("y", int64(b.Y)),
      } { Require(SDL.SetNumberProperty(props, "SDL.window.create." + p.Item1, p.Item2), "SetNumberProperty") }
      if waylandVulkanFrame {
        Require(SDL.SDL_SetBooleanProperty(props, "Goo.Wayland.VulkanFrame.1", uint8(1)), "SetBooleanProperty")
      }
      window = SDL.SDL_CreateWindowWithProperties(props)
    } finally { SDL.SDL_DestroyProperties(props) }
    if window.IsNull { ThrowSdl("SDL_CreateWindowWithProperties") }
    hasWaylandSurface = WinProp("SDL.window.wayland.surface") != nint(0)
    if decorated && CanMove && usable != nil {
      var top = 0
      var left = 0
      var bottom = 0
      var right = 0
      if SDL.SDL_GetWindowBordersSize(window, &top, &left, &bottom, &right) != 0
        && (top != 0 || left != 0 || bottom != 0 || right != 0) {
        let a = usable
        let fb = ConstrainInitialBounds(req, sMinW, sMinH, posSet, ElementRect{
          X: a.X + float64(left), Y: a.Y + float64(top),
          Width: a.Width - float64(left + right), Height: a.Height - float64(top + bottom) })
        Require(SDL.SDL_SetWindowPosition(window, int32(fb.X), int32(fb.Y)), "SDL_SetWindowPosition")
        Require(SDL.SDL_SetWindowSize(window, int32(fb.Width), int32(fb.Height)), "SDL_SetWindowSize")
      }
    }
  }

  internal func SetIcon(source ImageSource) {
    ThrowIfDisposed()
    ArgumentNullException.ThrowIfNull(source, "icon")
    ObjectDisposedException.ThrowIf(source.IsDisposed, "ImageSource")
    if source.Width < 1 || source.Width > 1024 || source.Height < 1 || source.Height > 1024 {
      throw ArgumentOutOfRangeException("icon", "Window icons must be 1 to 1024 pixels per side")
    }
    using let image = NativeImage.Allocate(source.Width, source.Height)
    source.CopyStraightPixels(image.Pixels)
    let fmt = BitConverter.IsLittleEndian ? 0x16762004 : 0x16462004
    let surf = SDL.SDL_CreateSurfaceFrom(
      image.Width, image.Height, fmt, nint(image.Pointer), image.Width * 4)
    if surf == nint(0) { ThrowSdl("SDL_CreateSurfaceFrom") }
    try {
      if SDL.SDL_SetWindowIcon(window, surf) == 0 {
        let err = SDL.GetErrorS()
        if !err.Contains("xdg_toplevel_icon_v1 protocol not supported", StringComparison.Ordinal) {
          throw InvalidOperationException("SDL_SetWindowIcon failed: " + err)
        }
      }
      if PlatOs.Win {
        WindowsBackdrop.SetWindowIcons(
          WindowsHandle(), image.Pixels, image.Width, image.Height, ref winSmallIcon, ref winBigIcon)
      }
    } finally { SDL.SDL_DestroySurface(surf) }
  }

  private func SetHitTestEnabled(enabled bool) {
    if hitTestEnabled == enabled { return }
    Require(SDL.SDL_SetWindowHitTest(windowHandle, enabled ? Marshal.GetFunctionPointerForDelegate(hitTestDel) : nint(0), nint(0)),
      "SDL_SetWindowHitTest")
    hitTestEnabled = enabled
  }

  private func RefreshLogical() -> SyncExtent(false)
  private func RefreshFramebuffer() -> SyncExtent(true)
  internal func WaylandVulkanGeometryVersion() uint64 -> PresentationGeometryVersion()

  private func RefreshMetrics() {
    if PlatOs.Mac && contentUnderTitlebar && !HasFlag(SDLWindowFlags.Fullscreen)
      && !MacBackdrop.IsFullscreenOrTransitioning(macWindow) && !MacBackdrop.HasFullSizeContent(macWindow) {
      MacBackdrop.SetContentUnderTitlebar(macWindow, true)
    }
    SyncExtent(false)
    SyncExtent(true)
    RefreshTitlebarControls()
    RefreshSafeArea()
  }

  internal func RefreshSafeArea() {
    var next = Edges(0)
    if !window.IsNull && LogicalWidth > 0 && LogicalHeight > 0 {
      var r = SDLRect{}
      var ok = false
      try { ok = SDL.SDL_GetWindowSafeArea(window, ref r) != 0 } catch (_ EntryPointNotFoundException) { }
      if ok {
        next = Edges(Length.Px(float64(Math.Max(0, r.Y))),
          Length.Px(float64(Math.Max(0, LogicalWidth - (r.X + r.W)))),
          Length.Px(float64(Math.Max(0, LogicalHeight - (r.Y + r.H)))),
          Length.Px(float64(Math.Max(0, r.X))))
      }
    }
    if SafeAreaInsets == next { return }
    SafeAreaInsets = next
    SafeAreaChanged?.Invoke()
  }

  public func RefreshMetricsIfChanged() {
    RefreshPreferences(false)
    RefreshBackdrop()
    let lw = LogicalWidth
    let lh = LogicalHeight
    let fw = FramebufferWidth
    let fh = FramebufferHeight
    RefreshMetrics()
    let sizeChanged = lw != LogicalWidth || lh != LogicalHeight
      || fw != FramebufferWidth || fh != FramebufferHeight
    if metricsDirty || sizeChanged || Stopwatch.GetTimestamp() >= nextPacingRefreshTicks {
      RefreshDisplayPacing(false)
    }
    let scale = DisplayScale
    let changed = MathF.Abs(scale - lastDisplayScale) > ScaleEps
    if changed {
      lastDisplayScale = scale
      pixelDensityChange = true
    }
    if metricsDirty || changed || sizeChanged { RaiseMetrics() }
  }

  private func SyncExtent(pixels bool) {
    var w = 0
    var h = 0
    if PlatOs.Win && WindowsBackdrop.TryGetPendingClientSize(WindowsHandle(), out var pw, out var ph) {
      let scale = !pixels && pixelDensity > 0.0F && MathF.Abs(pixelDensity - 1.0F) > ScaleEps
      w = scale ? Math.Max(1, int32(Math.Round(float64(pw) / float64(pixelDensity)))) : pw
      h = scale ? Math.Max(1, int32(Math.Round(float64(ph) / float64(pixelDensity)))) : ph
    } else {
      Require(pixels ? SDL.SDL_GetWindowSizeInPixels(window, &w, &h) : SDL.SDL_GetWindowSize(window, &w, &h),
        pixels ? "SDL_GetWindowSizeInPixels" : "SDL_GetWindowSize")
      if contentUnderTitlebar && macWindow != nint(0) {
        let b = MacBackdrop.ContentBounds(macWindow, pixels)
        w = int32(Math.Round(b.Width))
        h = int32(Math.Round(b.Height))
      }
    }
    if pixels {
      FramebufferWidth = w
      FramebufferHeight = h
    } else {
      LogicalWidth = w
      LogicalHeight = h
    }
  }

  private func RaiseMetrics() {
    RefreshBackdrop()
    if LogicalWidth > 100 && LogicalHeight > 100 && FramebufferWidth > 0 && FramebufferHeight > 0 {
      let dx = float32(FramebufferWidth) / float32(LogicalWidth)
      let dy = float32(FramebufferHeight) / float32(LogicalHeight)
      if Math.Abs(dx - dy) > DensityDrift
        || (pixelDensity > 0.0F && !pixelDensityChange && Math.Abs(dx - pixelDensity) > DensityDrift) {
        metricsDirty = true
        return
      }
      pixelDensity = dx
      pixelDensityChange = false
    }
    metricsDirty = false
    MetricsChanged?.Invoke(LogicalWidth, LogicalHeight, FramebufferWidth, FramebufferHeight)
  }

  private func RequestClose(reason WindowCloseReason = WindowCloseReason.WindowRequest) {
    if !IsClosing { CloseRequested?.Invoke(reason) }
  }

  private func HitTest(nativeWindow nint, pointAddress nint, userData nint) SDLHitTestResult {
    if !hitTestEnabled || pointerButtons != PointerButtons.None || SDL.SDL_GetMouseState(nil, nil) != 0u {
      return SDLHitTestResult.Normal
    }
    let pt = *SdlHostPoint(pointAddress)
    let res = EvaluateHitTest(hitTest, pt -> X, pt -> Y)
    return hasWaylandSurface && res == SDLHitTestResult.Draggable ? SDLHitTestResult.Normal : res
  }

  private func WinOp(ok bool) WindowOperationResult ->
    ok ? WindowOperationResult.Accepted : WindowOperationResult.Failed
  private func HasFlag(f SDLWindowFlags) bool -> (SDL.GetWindowFlags(window) & uint64(f)) != 0uL
  private func LiveFlag(f SDLWindowFlags) bool -> (SDL.GetWindowFlags(Live()) & uint64(f)) != 0uL
  private func WinProp(key string) nint ->
    window.IsNull ? nint(0) : SDL.GetPointerPropertyRaw(SDL.GetWindowProperties(window), key, nint(0))

  private func WindowsHandle() nint {
    if windowsHwnd == nint(0) && windowHandle != nint(0) { windowsHwnd = WinApi.SdlWin(windowHandle) }
    return windowsHwnd
  }

  private func Live() SDLWindowPtr {
    ThrowIfDisposed()
    return window
  }
  private func LiveHandle() nint {
    ThrowIfDisposed()
    return windowHandle
  }
  private func LiveBool(v bool) bool {
    ThrowIfDisposed()
    return v
  }
  private func ThrowIfDisposed() {
    SdlRuntime.RequireMainThread("SdlHost.")
    ObjectDisposedException.ThrowIf(disposed, "SdlHost")
  }
  private func Require(ok bool, op string) { if !ok { ThrowSdl(op) } }
  private func Require(ok uint8, op string) { if ok == 0 { ThrowSdl(op) } }
  private func ThrowSdl(op string) -> throw InvalidOperationException(op + " failed: " + SDL.GetErrorS())
}

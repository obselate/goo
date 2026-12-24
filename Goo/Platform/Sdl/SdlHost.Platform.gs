package Goo

import Microsoft.Win32
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading

internal interface NativeBackdrop : IDisposable {
  func Refresh() bool;
}

@StructLayout(LayoutKind.Sequential)
internal data struct WlSurfInfo(sType VkStructureType, pNext nint, flags uint32,
  display nint, surface nint) { }

@StructLayout(LayoutKind.Sequential)
private data struct WinGuiInfo(Size uint32, Flags uint32 = 0u, Active nint = default(nint),
  Focus nint = default(nint), Capture nint = default(nint), MenuOwner nint = default(nint),
  MoveSize nint = default(nint), Caret nint = default(nint),
  CaretRect WindowsRect = default(WindowsRect)) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinTrackMouse(Size uint32, Flags uint32, Window nint, HoverTime uint32 = 0u) { }

internal class SdlTitlebarBinding(host SdlHost, owner Window) {
  internal let Host SdlHost = host
  internal let Owner Window = owner
  internal var NativeHandle nint
}

internal unsafe shared class SdlTitlebarHooks {
  private var macWindows Dictionary[nint, SdlTitlebarBinding]?
  private var macMonitor nint
  private var macBlock nint

  internal func Bind(host SdlHost, owner Window?) {
    if owner == nil {
      Unbind(host)
      return
    }
    if host.TitlebarBinding != nil { return }
    let b = SdlTitlebarBinding(host, owner)
    host.TitlebarBinding = b
    try { if PlatOs.Mac { BindMac(b) } }
    catch {
      Unbind(host)
      rethrow
    }
  }

  internal func Unbind(host SdlHost) {
    guard let b = host.TitlebarBinding else { return }
    if PlatOs.Mac {
      if b.NativeHandle != nint(0) {
        macWindows?.Remove(b.NativeHandle)
        b.NativeHandle = nint(0)
      }
      if macWindows?.Count == 0 && macMonitor != nint(0) {
        ObjC.CM("NSEvent", "removeMonitor:", macMonitor)
        macMonitor = nint(0)
      }
    }
    host.TitlebarBinding = nil
  }

  private func BindMac(b SdlTitlebarBinding) {
    let h = WinApi.SdlMac(b.Host.WindowHandle)
    if h == nint(0) { throw InvalidOperationException("Native titlebar NSWindow is unavailable") }
    if macMonitor == nint(0) {
      if macBlock == nint(0) {
        let lib = NativeLibrary.Load("/usr/lib/libSystem.B.dylib")
        let desc = *nint(Marshal.AllocHGlobal(24))
        let blk = *nint(Marshal.AllocHGlobal(32))
        desc[0] = nint(0)
        desc[1] = nint(32)
        desc[2] = Marshal.StringToCoTaskMemUTF8("@16@?0@8")
        blk[0] = NativeLibrary.GetExport(lib, "_NSConcreteGlobalBlock")
        (*int32(blk))[2] = 0x50000000
        (*int32(blk))[3] = 0
        blk[2] = nint(&MacEvent)
        blk[3] = nint(desc)
        macBlock = nint(blk)
      }
      macMonitor = ObjC.AddMon(ObjC.Cls("NSEvent"),
        ObjC.Sel("addLocalMonitorForEventsMatchingMask:handler:"), nuint(2), macBlock)
      if macMonitor == nint(0) { throw InvalidOperationException("Unable to install titlebar monitor") }
    }
    macWindows ??= Dictionary[nint, SdlTitlebarBinding]()
    macWindows!![h] = b
    b.NativeHandle = h
  }

  @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvCdecl)})
  private func MacEvent(block nint, ev nint) nint {
    try {
      if ev == nint(0) || ObjC.M(ev, "clickCount") != nint(2) { return ev }
      if let vals = macWindows && vals.TryGetValue(ObjC.M(ev, "window"), out var b) {
        let pt = ObjC.GetPt(ev, ObjC.Sel("locationInWindow"))
        if b.Owner.NativeTitlebarDoubleClick(pt.X, float64(b.Host.LogicalHeight) - pt.Y) { return nint(0) }
      }
    } catch (_ Exception) { }
    return ev
  }
}

internal unsafe partial class SdlHost {
  private const PortalDest string = "org.freedesktop.portal.Desktop"
  private const PortalPath string = "/org/freedesktop/portal/desktop"
  private const PortalIface string = "org.freedesktop.portal.Settings"
  private var deferFirstShow bool
  private var firstShowRequested bool
  private var firstShowMapping bool
  private var pendingActivationToken string?
  private var windowsCloakedUntilPresent bool
  private var minimizePending bool
  private var waylandVulkanFrame bool
  private var nativeBackdrop NativeBackdrop?
  private var frameTheme SystemTheme
  private var contentUnderTitlebar bool
  private var macWindow nint
  private var focusHookInstalled bool
  private var focusWindow nint
  private var keyboardFocused bool
  private var preferences PlatformPreferences
  private var nextPreferencesTicks int64
  private var preferredLocales IReadOnlyList[string]?
  private var preferredLocalesRead bool
  private var prefBus DBusClient?
  private var prefSub IDisposable?
  private var prefOwnerSub IDisposable?
  private var portalUnavailable bool
  private var linuxPrefsLoaded bool
  private var portalDirty int32 = 1
  private var portalTheme SystemTheme?
  private var portalSounds bool?
  private var portalAccent Color?
  private var portalContrast bool?
  internal var CanMinimize Func[bool]?
  internal var PreferRequestedExtentForTest bool
  internal prop BackdropAvailable bool { get; private set }
  internal prop TitlebarControlsRect ElementRect? { get; private set }
  internal event TitlebarControlsChanged Action
  internal prop MinimizeReady bool { get -> minimizePending && CanMinimize?.Invoke() != false }
  internal prop FirstShowPending bool { get -> deferFirstShow && firstShowRequested }
  public prop PreferRequestedFramebufferExtent bool { get -> PreferRequestedExtentForTest }
  public prop AllowInheritedCompositeAlpha bool { get -> PlatOs.Mac || PlatOs.Win }
  public prop WindowsPresentationHandle nint { get -> PlatOs.Win ? WindowsHandle() : nint(0) }
  public prop HasPresentationSurface bool { get -> true }
  public prop PreferMinimumSwapchainImageCount bool { get -> false }
  public prop IsPresentationUnavailable bool { get -> !IsVisible && !FirstShowPending }
  public prop IsVisible bool {
    get -> !disposed && !IsClosing && !HasFlag(SDLWindowFlags.Hidden | SDLWindowFlags.Minimized)
  }
  public prop Capabilities WindowCapabilities {
    get -> SdlRuntime.VideoDriver == "windows" || SdlRuntime.VideoDriver == "cocoa"
      ? WindowCapabilities.Visibility | WindowCapabilities.ShowWithoutActivation
        | WindowCapabilities.Focusability | WindowCapabilities.Topmost
      : WindowCapabilities.Visibility
  }
  public prop Preferences PlatformPreferences {
    get {
      RefreshPreferences(false)
      return preferences
    }
  }

  shared {
    internal var ReducedMotionOverrideForTest bool?
    private let winHitCodes []int32 = []int32{ 2, 2, 13, 12, 14, 11, 17, 15, 16, 10 }
    private let wlEdgeMask []WindowResizeConstraints = []WindowResizeConstraints{
      WindowResizeConstraints.None, WindowResizeConstraints.None,
      WindowResizeConstraints.Top | WindowResizeConstraints.Left, WindowResizeConstraints.Top,
      WindowResizeConstraints.Top | WindowResizeConstraints.Right, WindowResizeConstraints.Right,
      WindowResizeConstraints.Bottom | WindowResizeConstraints.Right, WindowResizeConstraints.Bottom,
      WindowResizeConstraints.Bottom | WindowResizeConstraints.Left, WindowResizeConstraints.Left,
    }
    private let macSoundKey nint = PlatOs.Mac
      ? ObjC.CFStringCreateWithCString(nint(0), "com.apple.sound.uiaudio.enabled", 0x08000100u) : nint(0)
    private let macGlobalPrefs nint = PlatOs.Mac
      ? ObjC.CFStringCreateWithCString(nint(0), ".GlobalPreferences", 0x08000100u) : nint(0)

    @DllImport("user32.dll") private func ReleaseCapture() int32;
    @DllImport("user32.dll") private func TrackMouseEvent(ref v WinTrackMouse) int32;
    @DllImport("user32.dll") private func GetFocus() nint;
    @DllImport("user32.dll") private func SetFocus(w nint) nint;
    @DllImport("user32.dll") private func IsChild(parent nint, child nint) int32;
    @DllImport("user32.dll") private func GetGUIThreadInfo(tid uint32, ref info WinGuiInfo) int32;
    @DllImport("user32.dll", EntryPoint: "SystemParametersInfoW")
    private func ReadAnimPref(a uint32, p uint32, out v int32, f uint32) int32;

    internal func SupportsBuiltinSoftwarePresentation() bool {
      SdlRuntime.Acquire()
      try {
        let d = SdlRuntime.VideoDriver
        return d == "windows" || d == "wayland" || d == "cocoa"
      } finally { SdlRuntime.Release() }
    }

    private func ReadWindowsPreferences(theme SystemTheme) PlatformPreferences {
      let motion bool? = ReadAnimPref(0x1042u, 0u, out var anim, 0u) != 0 ? anim == 0 : nil
      let pal = [7]Color?
      var sounds bool?
      try {
        let accKey = "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Accent"
        if Registry.GetValue(accKey, "AccentPalette", nil) is []uint8 b && b.Length >= 28 {
          for i in 0 ... 7 { pal[i] = Color.Rgb(int32(b[i * 4]), int32(b[i * 4 + 1]), int32(b[i * 4 + 2])) }
        }
        if Registry.GetValue("HKEY_CURRENT_USER\\AppEvents\\Schemes", "", nil) is string s {
          sounds = !String.Equals(s, ".None", StringComparison.OrdinalIgnoreCase)
        }
      } catch (e Exception) when (e is System.Security.SecurityException
        || e is UnauthorizedAccessException || e is IOException) { }
      return PlatformPreferences{
        Theme: theme, ReducedMotion: motion, HighContrast: WindowsBackdrop.ReadHighContrast(),
        EventSoundsEnabled: sounds, AccentColor: pal[3], AccentLight3: pal[0], AccentLight2: pal[1],
        AccentLight1: pal[2], AccentDark1: pal[4], AccentDark2: pal[5], AccentDark3: pal[6],
      }
    }

    private func ReadMacPreferences(theme SystemTheme) PlatformPreferences {
      ObjC.CFPreferencesAppSynchronize(macGlobalPrefs)
      let enabled = ObjC.CFPreferencesGetAppBooleanValue(macSoundKey, macGlobalPrefs, out var valid)
      let sounds bool? = valid != 0 ? enabled != 0 : nil
      var accent Color?
      let col = ObjC.CM("NSColor", "controlAccentColor")
      let sp = ObjC.CM("NSColorSpace", "sRGBColorSpace")
      let rgb = col != nint(0) && sp != nint(0) ? ObjC.M(col, "colorUsingColorSpace:", sp) : nint(0)
      if rgb != nint(0) {
        accent = Color.FromNormalized(float32(ObjC.D(rgb, "redComponent")),
          float32(ObjC.D(rgb, "greenComponent")), float32(ObjC.D(rgb, "blueComponent")),
          float32(ObjC.D(rgb, "alphaComponent")))
      }
      let ws = ObjC.CM("NSWorkspace", "sharedWorkspace")
      return PlatformPreferences{
        Theme: theme, EventSoundsEnabled: sounds, AccentColor: accent,
        ReducedMotion: ws != nint(0) ? ObjC.B(ws, "accessibilityDisplayShouldReduceMotion") : nil,
        HighContrast: ws != nint(0) ? ObjC.B(ws, "accessibilityDisplayShouldIncreaseContrast") : nil,
      }
    }
  }

  internal func BindMinimizeGuard(check Func[bool]) { if hasWaylandSurface { CanMinimize = check } }

  private func UncloakWindowsIfNeeded() {
    if !windowsCloakedUntilPresent { return }
    windowsCloakedUntilPresent = false
    WindowsBackdrop.SetCloaked(WindowsHandle(), false)
  }

  internal func UncloakPresentedWindow() {
    if !windowsCloakedUntilPresent { return }
    windowsCloakedUntilPresent = false
    WindowsBackdrop.UncloakAfterPresent(WindowsHandle())
  }

  internal func ApplyPendingMinimize() {
    if !MinimizeReady { return }
    minimizePending = false
    ApplyState(WindowState.Minimized)
  }

  public func DeferFirstShow() bool {
    if SDL.SDL_GetBooleanProperty(
      SDL.GetWindowProperties(window), "Goo.Wayland.NonblockingFirstShowAvailable.1", 0) == 0 {
      return false
    }
    deferFirstShow = true
    return true
  }

  public func PrepareFirstPresent() bool {
    let props = SDL.GetWindowProperties(window)
    if deferFirstShow {
      deferFirstShow = false
      if firstShowRequested {
        Require(SDL.SDL_SetBooleanProperty(props, "Goo.Wayland.NonblockingFirstShow.1", uint8(1)),
          "SDL_SetBooleanProperty")
        let tok = pendingActivationToken
        pendingActivationToken = nil
        if RequestActivationWithToken(tok) != WindowOperationResult.Accepted {
          throw InvalidOperationException("Native secondary window show failed")
        }
      }
    }
    if firstShowMapping {
      if SDL.SDL_GetBooleanProperty(props, "Goo.Wayland.InitialConfigurePending.1", 0) != 0 { return false }
      firstShowMapping = false
    }
    return true
  }

  public func SetState(value WindowState) {
    ThrowIfDisposed()
    minimizePending = value == WindowState.Minimized && CanMinimize?.Invoke() == false
    if minimizePending { Wake() } else { ApplyState(value) }
  }

  private func ApplyState(value WindowState) {
    if PlatOs.Mac {
      WaitMacFullscreenTransition()
      SDL.SyncWindow(window)
    }
    let wasFs = HasFlag(SDLWindowFlags.Fullscreen)
    if value != WindowState.Fullscreen {
      if PlatOs.Win { WindowsBackdrop.SetFullscreen(WindowsHandle(), false, windowDecorated) }
      Require(SDL.SDL_SetWindowFullscreen(window, 0), "SDL_SetWindowFullscreen")
      if PlatOs.Mac && wasFs { SyncMacFullscreen(false) }
    }
    switch value {
      case WindowState.Normal {
        Require(SDL.SDL_RestoreWindow(window), "SDL_RestoreWindow")
        if PlatOs.Win && wasFs && normalBounds.W > 0 && normalBounds.H > 0 {
          WindowsBackdrop.SyncClient(WindowsHandle(), normalBounds.X, normalBounds.Y,
            normalBounds.W, normalBounds.H, true, true)
          ObserveNormalPlacement()
        }
      }
      case WindowState.Minimized { Require(SDL.SDL_MinimizeWindow(window), "SDL_MinimizeWindow") }
      case WindowState.Maximized { Require(SDL.SDL_MaximizeWindow(window), "SDL_MaximizeWindow") }
      case WindowState.Fullscreen { Require(EnterNativeFullscreen(), "SDL_SetWindowFullscreen") }
      default { throw ArgumentOutOfRangeException("value") }
    }
    RefreshMetricsIfChanged()
    Wake()
  }

  private func EnterNativeFullscreen() bool {
    ObserveNormalPlacement()
    if PlatOs.Win {
      let hwnd = WindowsHandle()
      let wasFs = WindowsBackdrop.IsFullscreen(hwnd)
      WindowsBackdrop.SetFullscreen(hwnd, true, windowDecorated)
      if SDL.SDL_SetWindowFullscreen(window, uint8(1)) == 0 {
        if !wasFs { WindowsBackdrop.SetFullscreen(hwnd, false, windowDecorated) }
        return false
      }
      WindowsBackdrop.EnsureFullscreenBounds(hwnd)
      return true
    }
    if SDL.SDL_SetWindowFullscreen(window, uint8(1)) == 0 { return false }
    if PlatOs.Mac { SyncMacFullscreen(true) }
    return true
  }

  private func ShowMappedWindow() bool {
    firstShowMapping = true
    if PlatOs.Win && HasFlag(SDLWindowFlags.Hidden) && !windowsCloakedUntilPresent
      && WindowsBackdrop.SetCloaked(WindowsHandle(), true) { windowsCloakedUntilPresent = true }
    if SDL.SDL_ShowWindow(window) != 0 { return true }
    UncloakWindowsIfNeeded()
    return false
  }

  public func RequestActivation() WindowOperationResult ->
    RequestActivationWithToken(PlatOs.Lin ? Application.CurrentActivationToken : nil)

  private func RequestActivationWithToken(token string?) WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    minimizePending = false
    if deferFirstShow {
      pendingActivationToken = token
      firstShowRequested = true
      Wake()
      return WindowOperationResult.Accepted
    }
    let flags = SDL.GetWindowFlags(window)
    if (flags & uint64(SDLWindowFlags.Minimized)) != 0uL && SDL.SDL_RestoreWindow(window) == 0 {
      return WindowOperationResult.Failed
    }
    if (flags & uint64(SDLWindowFlags.Hidden)) != 0uL {
      if let tok = token && hasWaylandSurface {
        let env = SDL.SDL_GetEnvironment()
        if env != nint(0) { SDL.SDL_SetEnvironmentVariable(env, "XDG_ACTIVATION_TOKEN", tok, uint8(1)) }
      }
      if !ShowMappedWindow() { return WindowOperationResult.Failed }
      if token != nil && hasWaylandSurface { return WindowOperationResult.Accepted }
    } else if let tok = token && hasWaylandSurface {
      let d = SDL.GetPointerPropertyRaw(waylandWindowProperties, "SDL.window.wayland.display", nint(0))
      let s = SDL.GetPointerPropertyRaw(waylandWindowProperties, "SDL.window.wayland.surface", nint(0))
      if WaylandActivation.Activate(d, s, tok) { return WindowOperationResult.Accepted }
    }
    return WinOp(SDL.SDL_RaiseWindow(window) != 0)
  }

  private func RequireCap(cap WindowCapabilities, msg string) {
    if (Capabilities & cap) == WindowCapabilities.None {
      ThrowIfDisposed()
      throw NotSupportedException(msg)
    }
  }

  public func SetFocusable(value bool) {
    RequireCap(WindowCapabilities.Focusability, "The native backend cannot change top-level focusability")
    Require(SDL.SDL_SetWindowFocusable(Live(), WinApi.U8(value)), "SDL_SetWindowFocusable")
  }

  public func SetTopmost(value bool) {
    RequireCap(WindowCapabilities.Topmost, "The native backend does not support topmost windows")
    Require(SDL.SDL_SetWindowAlwaysOnTop(Live(), WinApi.U8(value)), "SDL_SetWindowAlwaysOnTop")
  }

  // SDL accepts progress on macOS but has nothing there to show it.
  internal func SetTaskbarProgress(value float64?, state TaskbarProgressState) bool {
    if PlatOs.Mac { return false }
    let native = switch state {
      case TaskbarProgressState.Indeterminate: 1
      case TaskbarProgressState.Paused: 3
      case TaskbarProgressState.Error: 4
      default: 2
    }
    let shown = value != nil || state == TaskbarProgressState.Indeterminate
    return SDL.SDL_SetWindowProgressValue(Live(), float32(value ?? 0.0)) != 0
      && SDL.SDL_SetWindowProgressState(Live(), shown ? native : 0) != 0
  }

  internal func RequestAttention() bool -> SDL.SDL_FlashWindow(Live(), 2) != 0

  internal func StackPopupWithOwner() {
    if PlatOs.Win { WindowsBackdrop.StackPopupWithOwner(WindowsHandle()) }
  }

  public func ShowWithoutActivation() WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    if (Capabilities & WindowCapabilities.ShowWithoutActivation) == WindowCapabilities.None {
      return WindowOperationResult.Unsupported
    }
    let prev = SdlRuntime.GetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN")
    if SDL.SDL_SetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN", "0") == 0 {
      return WindowOperationResult.Unsupported
    }
    try { return WinOp(ShowMappedWindow()) }
    finally {
      if let v = prev { SDL.SDL_SetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN", v) }
      else { SDL.SDL_ResetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN") }
    }
  }

  public func Hide() WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    minimizePending = false
    UncloakWindowsIfNeeded()
    if deferFirstShow {
      firstShowRequested = false
      return WindowOperationResult.Accepted
    }
    return WinOp(SDL.SDL_HideWindow(window) != 0)
  }

  private func CocoaWindow() nint -> macWindow != nint(0) ? macWindow : WinProp("SDL.window.cocoa.window")

  internal func SetFrameTheme(value SystemTheme) {
    ThrowIfDisposed()
    frameTheme = value
    RefreshPreferences(false)
    ApplyFrameTheme()
  }

  private func ApplyFrameTheme() {
    if PlatOs.Win {
      WindowsBackdrop.SetFrameTheme(
        WindowsHandle(), frameTheme == SystemTheme.Unknown ? preferences.Theme : frameTheme)
    } else if PlatOs.Mac { MacBackdrop.SetFrameTheme(CocoaWindow(), frameTheme) }
  }

  internal func SetContentUnderTitlebar(value bool) {
    ThrowIfDisposed()
    if !PlatOs.Mac { return }
    contentUnderTitlebar = value
    macWindow = CocoaWindow()
    MacBackdrop.SetContentUnderTitlebar(macWindow, value)
    if value { SetHitTestEnabled(true) }
    else if !HasFlag(SDLWindowFlags.Borderless) { SetHitTestEnabled(false) }
    RefreshMetrics()
    RaiseMetrics()
  }

  private func RefreshTitlebarControls() ->
    SetTitlebarControlsRectForTest(contentUnderTitlebar ? MacBackdrop.ControlsRect(macWindow) : nil)

  internal func SetTitlebarControlsRectForTest(rect ElementRect?) {
    if TitlebarControlsRect == rect { return }
    TitlebarControlsRect = rect
    TitlebarControlsChanged?.Invoke()
  }

  private func PollMacFullscreen(done Func[nint, bool], delay uint32) {
    let cocoa = PlatOs.Mac ? CocoaWindow() : nint(0)
    if cocoa == nint(0) { return }
    let deadline = Stopwatch.GetTimestamp() + (Stopwatch.Frequency * 3) / 2
    while Stopwatch.GetTimestamp() < deadline {
      let ok = done(cocoa)
      SDL.SDL_PumpEvents()
      if ok { return }
      SDL.SDL_Delay(delay)
    }
  }

  internal func WaitMacFullscreenTransition() {
    PollMacFullscreen((c) -> !MacBackdrop.IsFullscreenTransitioning(c), 1u)
  }

  internal func SyncMacFullscreen(targetFs bool) {
    if !HasFlag(SDLWindowFlags.Hidden) {
      PollMacFullscreen((c) ->
        MacBackdrop.HasFullscreenStyle(c) == targetFs && !MacBackdrop.IsFullscreenTransitioning(c), 2u)
    }
  }

  internal func SetBackdrop(enabled bool, windows WindowsBackdropOptions,
    macOS MacOSBackdropOptions, wayland WaylandBackdropOptions) {
    ThrowIfDisposed()
    if !enabled {
      nativeBackdrop?.Dispose()
      nativeBackdrop = nil
      BackdropAvailable = false
      return
    }
    if nativeBackdrop == nil && Transparent {
      try {
        if SdlRuntime.VideoDriver == "wayland" {
          nativeBackdrop = WaylandBackdrop(
            WinProp("SDL.window.wayland.display"), WinProp("SDL.window.wayland.surface"))
        } else if OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22621) {
          nativeBackdrop = WindowsBackdrop(WindowsHandle())
        } else if PlatOs.Mac { nativeBackdrop = MacBackdrop(CocoaWindow(), LogicalWidth, LogicalHeight) }
      } catch (e Exception) when (e is DllNotFoundException || e is EntryPointNotFoundException) { }
    }
    if let wn = nativeBackdrop as WindowsBackdrop? { wn.Configure(windows) }
    if let mn = nativeBackdrop as MacBackdrop? { mn.Configure(macOS) }
    if let wl = nativeBackdrop as WaylandBackdrop? { wl.Configure(wayland, LogicalWidth, LogicalHeight) }
    RefreshBackdrop()
  }

  private func RefreshBackdrop() {
    if let wl = nativeBackdrop as WaylandBackdrop? { wl.Resize(LogicalWidth, LogicalHeight) }
    let avail = nativeBackdrop?.Refresh() ?? false
    if BackdropAvailable == avail { return }
    BackdropAvailable = avail
    Exposed?.Invoke()
  }

  internal func SoftwareHandoffUnavailableReason() string? ->
    !PlatOs.Win ? nil
      : (IsPopup ? "Win32 popup presentation cannot switch in place"
      : (WindowsSoftwarePresenter.HasRedirection(WindowsHandle(), Transparent)
        ? nil : "Win32 window has no compatible redirection surface"))

  public func CreateSoftwarePresenter() SoftwarePresenter {
    ThrowIfDisposed()
    return switch SdlRuntime.VideoDriver {
      case "windows": WindowsSoftwarePresenter(WindowsHandle(), Transparent, QueuePresentationExpose)
      case "cocoa": MacSoftwarePresenter(CocoaWindow(), Transparent)
      case "wayland": WaylandSoftwarePresenter(
        this, WinProp("SDL.window.wayland.display"), WinProp("SDL.window.wayland.surface"))
      default: throw PlatformNotSupportedException("Software presentation requires Windows, macOS, Wayland")
    }
  }

  public func IsPresentationFrameReady() bool ->
    !waylandVulkanFrame || SDL.Goo_WaylandVulkanFrameReady(windowHandle) != 0
  public func PresentationGeometryVersion() uint64 ->
    waylandVulkanFrame ? SDL.Goo_WaylandVulkanGeometryVersion(windowHandle) : 0uL
  public func PresentationGeometryMatches(v uint64, ext VkExtent2D) bool -> WaylandVulkanFrameMatches(v, ext)
  public func PrepareNativePresent() {
    if waylandVulkanFrame { SDL.Goo_PrepareWaylandVulkanFrame(windowHandle) }
  }
  public func FinishNativePresent(ok bool) {
    if waylandVulkanFrame { SDL.Goo_FinishWaylandVulkanFrame(windowHandle, WinApi.U8(ok)) }
  }

  internal func WaylandVulkanFrameMatches(version uint64, extent VkExtent2D,
    verifyPixels bool = false) bool {
    let cur = PresentationGeometryVersion()
    if cur == 0uL && !verifyPixels { return true }
    if cur != version { return false }
    var w = 0
    var h = 0
    return SDL.SDL_GetWindowSizeInPixels(window, &w, &h) != 0
      && uint32(w) == extent.width && uint32(h) == extent.height
  }

  public func LoadVulkanLibrary() bool {
    if LiveBool(vulkanOwned) { return true }
    vulkanOwned = SdlRuntime.AcquireVulkan()
    return vulkanOwned
  }

  public func RetainVulkanLibrary() Action {
    ThrowIfDisposed()
    SdlRuntime.Acquire()
    try { if !SdlRuntime.AcquireVulkan() { throw InvalidOperationException("Vulkan loader init failed") } }
    catch {
      SdlRuntime.Release()
      rethrow
    }
    return () -> { try { SdlRuntime.ReleaseVulkan() } finally { SdlRuntime.Release() } }
  }

  public func GetVulkanGetInstanceProcAddr() nint {
    ThrowIfDisposed()
    return SdlRuntime.GetVulkanGetInstanceProcAddress()
  }

  public func UnloadVulkanLibrary() {
    if !LiveBool(vulkanOwned) { return }
    vulkanOwned = false
    SdlRuntime.ReleaseVulkan()
  }

  public func GetVulkanInstanceExtensions() []string {
    ThrowIfDisposed()
    return SdlRuntime.GetVulkanInstanceExtensions()
  }

  public func CreateVulkanSurface(instance nint, out surface uint64) bool {
    ThrowIfDisposed()
    var created = VkSurfaceKHR.Null
    if VulkanDrivers.ManualLoader {
      var res VkResult
      if PlatOs.Lin {
        guard let fn = DirectVulkanProc(instance, "vkCreateWaylandSurfaceKHR") as (unmanaged[Cdecl](
          VkInstance, *WlSurfInfo, *VkAllocationCallbacks, *VkSurfaceKHR) -> VkResult)?
          else { throw InvalidOperationException("vkCreateWaylandSurfaceKHR is unavailable.") }
        var info = WlSurfInfo(VkConstants.VK_STRUCTURE_TYPE_WAYLAND_SURFACE_CREATE_INFO_KHR,
          nint(0), 0u, WinProp("SDL.window.wayland.display"), WinProp("SDL.window.wayland.surface"))
        res = fn(VkInstance(instance), &info, nil, &created)
      } else {
        guard let fn = DirectVulkanProc(instance, "vkCreateWin32SurfaceKHR") as (unmanaged[Cdecl](
          VkInstance, *VkWin32SurfaceCreateInfoKHR, *VkAllocationCallbacks, *VkSurfaceKHR) -> VkResult)?
          else { throw InvalidOperationException("vkCreateWin32SurfaceKHR is unavailable.") }
        var info = VkWin32SurfaceCreateInfoKHR{
          sType: VkConstants.VK_STRUCTURE_TYPE_WIN32_SURFACE_CREATE_INFO_KHR,
          hwnd: WinProp("SDL.window.win32.hwnd"), hinstance: WinProp("SDL.window.win32.instance"),
        }
        res = fn(VkInstance(instance), &info, nil, &created)
      }
      surface = created.Raw
      return res == VkConstants.VK_SUCCESS
    }
    let ok = SDL.SDL_Vulkan_CreateSurface(window, VkInstance(instance), nil, &created) != 0
    surface = ok ? created.Raw : 0uL
    return ok
  }

  public func DestroyVulkanSurface(instance nint, surface uint64) {
    ThrowIfDisposed()
    if surface == 0uL { return }
    if VulkanDrivers.ManualLoader {
      guard let fn = DirectVulkanProc(instance, "vkDestroySurfaceKHR")
        as (unmanaged[Cdecl](VkInstance, VkSurfaceKHR, *VkAllocationCallbacks) -> void)?
        else { throw InvalidOperationException("vkDestroySurfaceKHR is unavailable.") }
      fn(VkInstance(instance), VkSurfaceKHR(surface), nil)
      return
    }
    SDL.SDL_Vulkan_DestroySurface(VkInstance(instance), VkSurfaceKHR(surface), nil)
  }

  private func DirectVulkanProc(instance nint, name string) nint {
    guard let fn = SdlRuntime.GetVulkanGetInstanceProcAddress()
      as (unmanaged[Cdecl](VkInstance, *int8) -> nint)?
      else { throw InvalidOperationException("vkGetInstanceProcAddr is unavailable.") }
    let mem = Marshal.StringToCoTaskMemUTF8(name)
    try { return fn(VkInstance(instance), *int8(mem)) }
    finally { Marshal.FreeCoTaskMem(mem) }
  }

  private func GuiInfo(out info WinGuiInfo) bool {
    info = WinGuiInfo(uint32(Marshal.SizeOf[WinGuiInfo]()))
    return GetGUIThreadInfo(0u, ref info) != 0
  }

  private func HasDescendantFocus(parent nint) bool {
    if parent == nint(0) { return false }
    let local = GetFocus()
    let f = local != nint(0) ? local : (GuiInfo(out var info) ? info.Focus : nint(0))
    return f != nint(0) && f != parent && IsChild(parent, f) != 0
  }

  private func ShouldReclaimFocus(parent nint) bool {
    if parent == nint(0) || (WinApi.GetLong(parent, -20) & nint(0x08000000)) != nint(0) { return false }
    return HasDescendantFocus(parent)
      || (GetFocus() != parent && GuiInfo(out var info) && info.Active == parent && info.Focus != parent)
  }

  private func BindNativeFocus() {
    let h = PlatOs.Win ? WindowsHandle() : nint(0)
    if h == nint(0) || !WindowsBackdrop.RegisterHost(h, this) { return }
    focusWindow = h
    focusHookInstalled = true
  }

  private func UnbindNativeFocus() {
    if !focusHookInstalled { return }
    WindowsBackdrop.UnregisterHost(focusWindow, this)
    focusHookInstalled = false
    focusWindow = nint(0)
  }

  internal func TryHandleWindowsTitlebarDoubleClick(h nint, lp nint) bool {
    guard let b = TitlebarBinding else { return false }
    var pt = WindowsBackdrop.UnpackPt(lp)
    return WinApi.ScreenToClient(h, ref pt) != 0
      && b.Owner.NativeTitlebarDoubleClick(float64(pt.X), float64(pt.Y))
  }

  internal func ObserveWindowsFocusMessage(h nint, msg uint32) {
    if msg == 0x7u || msg == 0x8u {
      var ev = SDLEvent{}
      ev.Window.Type = msg == 0x7u ? SDLEventType.WindowFocusGained : SDLEventType.WindowFocusLost
      ev.Window.WindowID = windowId
      SDL.PeepEvents(&ev, 1, SDLEventAction.Addevent, 0u, 0u)
    } else if ShouldReclaimFocus(h) { SetFocus(h) }
    else if GetFocus() == h && !keyboardFocused && !HasDescendantFocus(h) { RaiseFocusChanged(true) }
  }

  private func SyncRestoredFocus() {
    if PlatOs.Win && focusHookInstalled && focusWindow != nint(0)
      && !HasDescendantFocus(focusWindow) && GetFocus() == focusWindow { RaiseFocusChanged(true) }
  }

  private func RaiseFocusChanged(value bool) {
    if focusHookInstalled && (keyboardFocused == value || (value && HasDescendantFocus(focusWindow))) {
      return
    }
    keyboardFocused = value
    FocusChanged?.Invoke(value)
  }

  internal func BeginInteraction(edge WindowHitResult) WindowOperationResult {
    ThrowIfDisposed()
    let idx = int32(edge)
    if PlatOs.Win {
      let h = WindowsHandle()
      let code = idx < winHitCodes.Length ? winHitCodes[idx] : 2
      let sent = if (SDL.SDL_GetMouseState(nil, nil) & 1u) != 0u && WinApi.GetCursorPos(out var cur) != 0 {
        ReleaseCapture()
        WinApi.PostMessageW(h, 0xA1u, nuint(uint32(code)), WindowsBackdrop.PackPt(cur))
      } else {
        WinApi.PostMessageW(h, 0x112u, nuint(edge == WindowHitResult.Draggable ? 0xF010u : 0xF000u), nint(0))
      }
      return WinOp(sent != 0)
    }
    if !hasWaylandSurface { return WindowOperationResult.Unsupported }
    let edges = idx >= 0 && idx < wlEdgeMask.Length ? wlEdgeMask[idx] : WindowResizeConstraints.None
    if edges != WindowResizeConstraints.None && (ResizeConstraints & edges) != WindowResizeConstraints.None {
      return WindowOperationResult.Unsupported
    }
    try {
      return SDL.Goo_BeginWindowInteraction(windowHandle, int32(SdlHitTest(edge))) != 0
        ? WindowOperationResult.Accepted : WindowOperationResult.Unsupported
    } catch (_ EntryPointNotFoundException) { return WindowOperationResult.Unsupported }
  }

  internal func ShowSystemMenu(x int32, y int32) WindowOperationResult ->
    WinOp(SDL.SDL_ShowWindowSystemMenu(Live(), x, y) != 0)

  internal func DispatchMaximizeButton(h nint, msg uint32, wp nuint, lp nint) nint {
    if msg == 0x84u {
      let res = WinApi.DefSub(h, msg, wp, lp)
      return res == nint(1) && IsMaxButton(h, WindowsBackdrop.UnpackPt(lp)) ? nint(9) : res
    }
    if msg == 0x2A3u && WinApi.GetCursorPos(out var cur) != 0 && IsMaxButton(h, cur) {
      TrackLeave(h, 0x12u)
      return nint(0)
    }
    if msg == 0x2A2u { TrackLeave(h, 0x2u) }
    if msg < 0xA0u || msg > 0xA3u || wp != nuint(9) { return WinApi.DefSub(h, msg, wp, lp) }
    var pt = WindowsBackdrop.UnpackPt(lp)
    WinApi.ScreenToClient(h, ref pt)
    if msg == 0xA0u { TrackLeave(h, 0x12u) }
    WinApi.DefSub(h, msg + 0x160u, msg == 0xA1u || msg == 0xA3u ? nuint(1) : nuint(0),
      WindowsBackdrop.PackPt(pt))
    return nint(0)
  }

  private func IsMaxButton(h nint, screen WinPt) bool {
    var pt = screen
    if !hitTestEnabled || pointerButtons != PointerButtons.None
      || WinApi.ScreenToClient(h, ref pt) == 0 { return false }
    try { return hitTest(pt.X, pt.Y) == WindowHitResult.MaximizeButton } catch (_ Exception) { return false }
  }

  private func TrackLeave(h nint, flags uint32) {
    var v = WinTrackMouse(uint32(Marshal.SizeOf[WinTrackMouse]()), flags, h)
    TrackMouseEvent(ref v)
  }

  private func RefreshPreferences(force bool) bool {
    if disposed { return false }
    if PlatOs.Lin {
      if !force && linuxPrefsLoaded && Volatile.Read(in portalDirty) == 0 { return false }
    } else {
      let now = Stopwatch.GetTimestamp()
      if !force && now < nextPreferencesTicks { return false }
      nextPreferencesTicks = now + Stopwatch.Frequency
    }
    if !preferredLocalesRead {
      preferredLocales = ReadPreferredLocales()
      preferredLocalesRead = true
    }
    let rawTheme = SDL.SDL_GetSystemTheme()
    let theme = rawTheme == 1 ? SystemTheme.Light : (rawTheme == 2 ? SystemTheme.Dark : SystemTheme.Unknown)
    var val = (PlatOs.Win ? ReadWindowsPreferences(theme)
      : PlatOs.Mac ? ReadMacPreferences(theme)
      : PlatOs.Lin ? ReadLinuxPreferences(theme)
      : PlatformPreferences{ Theme: theme }).WithPreferredLocales(preferredLocales)
    if let motion = ReducedMotionOverrideForTest { val = val.WithReducedMotion(motion) }
    if preferences == val { return false }
    preferences = val
    if frameTheme == SystemTheme.Unknown && PlatOs.Win { ApplyFrameTheme() }
    PreferencesChanged?.Invoke(val)
    return true
  }

  private func ReadPreferredLocales() IReadOnlyList[string]? {
    if PlatOs.Lin {
      let env = Environment.GetEnvironmentVariable("LANGUAGE")
        ?? Environment.GetEnvironmentVariable("LC_ALL") ?? Environment.GetEnvironmentVariable("LANG")
      if !String.IsNullOrEmpty(env) {
        let list = List[string]()
        for e in env.Split(':') {
          let tag = e.Split('.')[0].Split('@')[0].Replace('_', '-')
          if tag.Length > 0 && tag != "C" && tag != "POSIX" && !list.Contains(tag) { list.Add(tag) }
        }
        return list.Count == 0 ? nil : PreferredLocaleList(list)
      }
    }
    var count = 0
    let native = SDL.SDL_GetPreferredLocales(ref count)
    if native == nil { return nil }
    try {
      let list = List[string](count)
      for i in 0 ... count {
        let loc = native[i][0]
        let lang = Marshal.PtrToStringUTF8(loc.Language) ?? ""
        let ctry = Marshal.PtrToStringUTF8(loc.Country)
        if lang.Length > 0 {
          list.Add((lang + (String.IsNullOrEmpty(ctry) ? "" : "-" + ctry)).Replace('_', '-'))
        }
      }
      return list.Count == 0 ? nil : PreferredLocaleList(list)
    } finally { SDL.Free(*void(native)) }
  }

  private func ReadLinuxPreferences(theme SystemTheme) PlatformPreferences {
    if !portalUnavailable {
      if prefBus == nil { ConnectPreferencePortal() }
      if let bus = prefBus && bus.IsConnected && Interlocked.Exchange(ref portalDirty, 0) != 0 {
        ReadPortalPreferencesAll(bus)
      } else if prefBus?.IsConnected != true { Interlocked.Exchange(ref portalDirty, 0) }
    }
    linuxPrefsLoaded = true
    return PlatformPreferences{
      Theme: portalTheme ?? theme, EventSoundsEnabled: portalSounds,
      AccentColor: portalAccent, HighContrast: portalContrast,
    }
  }

  private func MarkPortalDirty() {
    Interlocked.Exchange(ref portalDirty, 1)
    nextPreferencesTicks = 0
    SdlRuntime.Wake()
  }

  private func ConnectPreferencePortal() {
    guard let addr = DBusAddress.Session else {
      portalUnavailable = true
      Interlocked.Exchange(ref portalDirty, 0)
      return
    }
    let client = DBusClient(addr, (_ Exception) -> MarkPortalDirty())
    try {
      using let cts = CancellationTokenSource(75)
      client.ConnectAsync(cts.Token).GetAwaiter().GetResult()
      let onSig Action[DBusMessage] = (_) -> MarkPortalDirty()
      prefSub = client.AddMatchAsync(PortalDest, PortalPath, PortalIface, "SettingChanged", onSig)
        .GetAwaiter().GetResult()
      prefOwnerSub = client.AddMatchAsync(
        DBusClient.Bus, DBusClient.BusPath, DBusClient.Bus, "NameOwnerChanged", onSig, PortalDest)
        .GetAwaiter().GetResult()
      prefBus = client
    } catch (_ Exception) {
      ReleasePreferencePortal()
      client.Dispose()
      portalUnavailable = true
      Interlocked.Exchange(ref portalDirty, 0)
    }
  }

  private func ReadPortalPreferencesAll(bus DBusClient) {
    var nt SystemTheme?
    var ns bool?
    var na Color?
    var nc bool?
    try {
      let body = DBusWriter(96)
        .SArr([]string{ "org.freedesktop.appearance", "org.gnome.desktop.sound" }).ToArray()
      using let cts = CancellationTokenSource(75)
      let reply = bus.CallAsync(PortalDest, PortalPath, PortalIface, "ReadAll", "as",
        body, DBusWire.FlagNoAutoStart, cts.Token).GetAwaiter().GetResult()
      if reply.Signature == "a{sa{sv}}" {
        let rd = reply.Reader()
        rd.Dict((nsName) -> rd.Dict((key) -> {
          if nsName == "org.freedesktop.appearance"
            && (key == "color-scheme" || key == "accent-color" || key == "contrast") {
            let sig = rd.UnwrapSig()
            if key == "color-scheme" && sig == "u" {
              let lv = rd.U()
              if lv == 1u { nt = SystemTheme.Dark } else if lv == 2u { nt = SystemTheme.Light }
            } else if key == "accent-color" && sig == "(ddd)" {
              rd.A(8)
              let r = rd.D()
              let g = rd.D()
              let b = rd.D()
              if r >= 0.0 && r <= 1.0 && g >= 0.0 && g <= 1.0 && b >= 0.0 && b <= 1.0 {
                na = Color.FromNormalized(float32(r), float32(g), float32(b), 1.0F)
              }
            } else if key == "contrast" && sig == "u" {
              let lv = rd.U()
              if lv <= 2u { nc = lv == 1u }
            } else { rd.Skip(sig) }
          } else if nsName == "org.gnome.desktop.sound" && key == "event-sounds" {
            let sig = rd.UnwrapSig()
            if sig == "b" { ns = rd.Bool() } else { rd.Skip(sig) }
          } else { rd.SkipVar() }
        }))
      }
    } catch (_ Exception) { }
    portalTheme = nt
    portalSounds = ns
    portalAccent = na
    portalContrast = nc
  }

  private func ReleasePreferencePortal() {
    for d in []IDisposable?{ prefSub, prefOwnerSub, prefBus } {
      try { d?.Dispose() } catch (_ Exception) { }
    }
    prefSub = nil
    prefOwnerSub = nil
    prefBus = nil
  }
}

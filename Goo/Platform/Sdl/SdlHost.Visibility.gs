package Goo

import System
import System.Runtime.InteropServices
import Hexa.NET.SDL3

internal unsafe partial class SdlHost {
  shared {
    @DllImport("SDL3", EntryPoint: "SDL_GetHint", CallingConvention: CallingConvention.Cdecl)
    private func NativeGetHint(name string) nint;
  }
  private var deferFirstShow bool
  private var firstShowRequested bool
  private var firstShowMapping bool
  private var presentedOnce bool
  private var windowsCloakedUntilPresent bool
  private var minimizePending bool
  internal var CanMinimize Func[bool]?

  private func CloakWindowsBeforeFirstShow() {
    if !OperatingSystem.IsWindows() || presentedOnce || windowsCloakedUntilPresent { return }
    let hwnd = WindowsHandle()
    if hwnd != nint(0) && WindowsBackdrop.SetCloaked(hwnd, true) {
      windowsCloakedUntilPresent = true
    }
  }

  private func UncloakWindowsIfNeeded() {
    if !windowsCloakedUntilPresent { return }
    windowsCloakedUntilPresent = false
    let hwnd = WindowsHandle()
    if hwnd != nint(0) {
      WindowsBackdrop.SetCloaked(hwnd, false)
    }
  }

  internal func NotifyFirstPresent() {
    if presentedOnce { return }
    presentedOnce = true
    if !windowsCloakedUntilPresent { return }
    windowsCloakedUntilPresent = false
    let hwnd = WindowsHandle()
    if hwnd != nint(0) {
      WindowsBackdrop.UncloakAfterPresent(hwnd)
    }
  }

  internal prop MinimizeReady bool { get -> minimizePending && CanMinimize?.Invoke() != false }

  internal func ApplyPendingMinimize() {
    if !MinimizeReady { return }
    minimizePending = false
    ApplyState(WindowState.Minimized)
  }

  internal prop FirstShowPending bool { get -> deferFirstShow && firstShowRequested }
  public prop IsLayerWindow bool { get -> layerWindow != nil }
  internal prop LayerResizePending bool { get -> layerWindow?.ResizePending == true }
  public prop UsesStillImage bool { get -> layerWindow?.UsesStillImage == true }

  public func DeferFirstShow() bool {
    if !IsWayland() || layerWindow != nil || lockWindow != nil { return false }
    let properties = SDL.GetWindowProperties(window)
    if !SDL.GetBooleanProperty(properties, "Goo.Wayland.NonblockingFirstShowAvailable.1", false) {
      return false
    }
    deferFirstShow = true
    return true
  }

  public func PrepareFirstPresent() bool {
    if let role = lockWindow { return role.Configured }
    if let layer = layerWindow {
      if layer.Visible { layer.Presented = true }
      return layer.Visible
    }
    if deferFirstShow {
      deferFirstShow = false
      if firstShowRequested {
        let properties = SDL.GetWindowProperties(window)
        Require(SDL.SetBooleanProperty(properties, "Goo.Wayland.NonblockingFirstShow.1", true),
          "SDL_SetBooleanProperty")
        if RequestActivation() != WindowOperationResult.Accepted {
          throw InvalidOperationException("Native secondary window show failed")
        }
      }
    }
    if firstShowMapping {
      if SDL.GetBooleanProperty(SDL.GetWindowProperties(window),
        "Goo.Wayland.InitialConfigurePending.1", false) { return false }
      firstShowMapping = false
    }
    return true
  }

  public prop IsVisible bool {
    get -> !disposed && !IsClosing && (lockWindow?.Configured ?? layerWindow?.Visible
      ?? ((SDL.GetWindowFlags(window) & uint64(SDLWindowFlags.Hidden | SDLWindowFlags.Minimized)) == 0uL))
  }

  public prop Capabilities WindowCapabilities {
    get {
      if lockWindow != nil { return WindowCapabilities.None }
      if layerWindow != nil { return WindowCapabilities.Visibility | WindowCapabilities.ShowWithoutActivation }
      let driver = SdlRuntime.VideoDriver
      return if driver == "windows" || driver == "cocoa" || driver == "x11" {
        WindowCapabilities.Visibility | WindowCapabilities.ShowWithoutActivation
          | WindowCapabilities.Focusability | WindowCapabilities.Topmost
      } else { WindowCapabilities.Visibility }
    }
  }

  public func SetState(value WindowState) {
    ThrowIfDisposed()
    RequireStandardWindow("normal window states")
    minimizePending = value == WindowState.Minimized && CanMinimize?.Invoke() == false
    if minimizePending {
      Wake()
      return
    }
    ApplyState(value)
  }

  private func ApplyState(value WindowState) {
    if OperatingSystem.IsMacOS() {
      WaitMacFullscreenTransition()
      SDL.SyncWindow(window)
    }
    let wasFullscreen = (SDL.GetWindowFlags(window) & uint64(SDLWindowFlags.Fullscreen)) != 0uL
    if value == WindowState.Normal || value == WindowState.Minimized || value == WindowState.Maximized {
      if OperatingSystem.IsWindows() {
        WindowsBackdrop.SetFullscreen(WindowsHandle(), false, windowDecorated)
      }
      Require(SDL.SetWindowFullscreen(window, false), "SDL_SetWindowFullscreen")
      if OperatingSystem.IsMacOS() && wasFullscreen {
        SyncMacFullscreen(false)
      }
    }
    switch value {
      case WindowState.Normal {
        Require(SDL.RestoreWindow(window), "SDL_RestoreWindow")
        if OperatingSystem.IsWindows() && wasFullscreen && placementWidth > 0 && placementHeight > 0 {
          WindowsBackdrop.SyncClientBounds(WindowsHandle(), placementX, placementY, placementWidth, placementHeight)
          ObserveNormalPlacement()
        }
      }
      case WindowState.Minimized { Require(SDL.MinimizeWindow(window), "SDL_MinimizeWindow") }
      case WindowState.Maximized { Require(SDL.MaximizeWindow(window), "SDL_MaximizeWindow") }
      case WindowState.Fullscreen { Require(EnterNativeFullscreen(), "SDL_SetWindowFullscreen") }
      case _ { throw ArgumentOutOfRangeException("value") }
    }
    RefreshMetricsIfChanged()
    Wake()
  }

  private func EnterNativeFullscreen() bool {
    ObserveNormalPlacement()
    if OperatingSystem.IsWindows() {
      let hwnd = WindowsHandle()
      let wasFullscreen = WindowsBackdrop.IsFullscreen(hwnd)
      WindowsBackdrop.SetFullscreen(hwnd, true, windowDecorated)
      if !SDL.SetWindowFullscreen(window, true) {
        if !wasFullscreen { WindowsBackdrop.SetFullscreen(hwnd, false, windowDecorated) }
        return false
      }
      WindowsBackdrop.EnsureFullscreenBounds(hwnd)
      return true
    }
    if !SDL.SetWindowFullscreen(window, true) { return false }
    if OperatingSystem.IsMacOS() { SyncMacFullscreen(true) }
    return true
  }

  private func ShowMappedWindow() bool {
    firstShowMapping = true
    CloakWindowsBeforeFirstShow()
    if !SDL.ShowWindow(window) {
      UncloakWindowsIfNeeded()
      return false
    }
    return true
  }

  public func RequestActivation() WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    minimizePending = false
    if lockWindow != nil {
      return SDL.ShowWindow(window) ? WindowOperationResult.Accepted : WindowOperationResult.Failed
    }
    if let layer = layerWindow {
      if let target = layer.Output {
        if !HasDisplay(target.NativeValue) {
          CloseRequested?.Invoke(WindowCloseReason.Terminating)
          return WindowOperationResult.Closed
        }
      }
      if !SDL.ShowWindow(window) { return WindowOperationResult.Failed }
      layer.Show()
      RefreshMetricsIfChanged()
      VisibilityChanged?.Invoke()
      return WindowOperationResult.Accepted
    }
    if OperatingSystem.IsLinux() && Application.CurrentActivationToken != nil {
      if !SDL.SetStringProperty(SDL.GetWindowProperties(window), "Goo.Wayland.ActivationToken.1",
        Application.CurrentActivationToken!!) { return WindowOperationResult.Failed }
    }
    if deferFirstShow {
      firstShowRequested = true
      Wake()
      return WindowOperationResult.Accepted
    }
    let flags = SDL.GetWindowFlags(window)
    if (flags & uint64(SDLWindowFlags.Minimized)) != 0uL && !SDL.RestoreWindow(window) {
      return WindowOperationResult.Failed
    }
    if (flags & uint64(SDLWindowFlags.Hidden)) != 0uL && !ShowMappedWindow() {
      return WindowOperationResult.Failed
    }
    return SDL.RaiseWindow(window) ? WindowOperationResult.Accepted : WindowOperationResult.Failed
  }

  public func SetFocusable(value bool) {
    ThrowIfDisposed()
    if (Capabilities & WindowCapabilities.Focusability) == WindowCapabilities.None {
      throw NotSupportedException("The native backend cannot change top-level focusability")
    }
    Require(SDL.SetWindowFocusable(window, value), "SDL_SetWindowFocusable")
  }

  public func SetTopmost(value bool) {
    ThrowIfDisposed()
    if (Capabilities & WindowCapabilities.Topmost) == WindowCapabilities.None {
      throw NotSupportedException("The native backend does not support topmost windows")
    }
    Require(SDL.SetWindowAlwaysOnTop(window, value), "SDL_SetWindowAlwaysOnTop")
  }

  public func ShowWithoutActivation() WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    if layerWindow != nil || lockWindow != nil { return RequestActivation() }
    if (Capabilities & WindowCapabilities.ShowWithoutActivation) == WindowCapabilities.None {
      return WindowOperationResult.Unsupported
    }
    let raw = NativeGetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN")
    let previous = if raw != nint(0) { Marshal.PtrToStringUTF8(raw) } else { nil }
    if !SDL.SetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN", "0") {
      return WindowOperationResult.Unsupported
    }
    try {
      return ShowMappedWindow() ? WindowOperationResult.Accepted : WindowOperationResult.Failed
    } finally {
      if let value = previous { SDL.SetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN", value) }
      else { SDL.ResetHint("SDL_WINDOW_ACTIVATE_WHEN_SHOWN") }
    }
  }

  public func Hide() WindowOperationResult {
    if disposed || IsClosing { return WindowOperationResult.Closed }
    minimizePending = false
    UncloakWindowsIfNeeded()
    inputRegion?.Invalidate()
    if let role = lockWindow {
      role.StopPresenting()
      return WindowOperationResult.Accepted
    }
    if let layer = layerWindow {
      layer.Hide()
      let result = SDL.HideWindow(window) ? WindowOperationResult.Accepted : WindowOperationResult.Failed
      VisibilityChanged?.Invoke()
      return result
    }
    if deferFirstShow {
      firstShowRequested = false
      return WindowOperationResult.Accepted
    }
    return SDL.HideWindow(window) ? WindowOperationResult.Accepted : WindowOperationResult.Failed
  }
}

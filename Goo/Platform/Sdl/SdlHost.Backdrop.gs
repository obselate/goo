package Goo

import System
import System.Diagnostics

internal interface NativeBackdrop : IDisposable {
  func Refresh() bool;
}

internal unsafe partial class SdlHost {
  private var nativeBackdrop NativeBackdrop?
  internal prop BackdropAvailable bool { get; private set }
  private var frameTheme SystemTheme
  private var contentUnderTitlebar bool
  private var macWindow nint
  internal prop TitlebarControlsRect ElementRect? { get; private set }
  internal event TitlebarControlsChanged Action

  internal func SetFrameTheme(value SystemTheme) {
    ThrowIfDisposed()
    frameTheme = value
    RefreshPreferences(false)
    ApplyFrameTheme()
  }

  private func ApplyFrameTheme() {
    if OperatingSystem.IsWindows() {
      WindowsBackdrop.SetFrameTheme(WindowsHandle(),
        frameTheme == SystemTheme.Unknown ? preferences.Theme : frameTheme)
    } else if OperatingSystem.IsMacOS() {
      MacBackdrop.SetFrameTheme(NativePointer(NativeProperties(WindowHandle), "SDL.window.cocoa.window", nint(0)), frameTheme)
    }
  }

  internal func SetContentUnderTitlebar(value bool) {
    ThrowIfDisposed()
    if !OperatingSystem.IsMacOS() { return }
    contentUnderTitlebar = value
    macWindow = NativePointer(NativeProperties(WindowHandle), "SDL.window.cocoa.window", nint(0))
    MacBackdrop.SetContentUnderTitlebar(macWindow, value)
    if value { SetHitTestEnabled(true) }
    else if (SDL.GetWindowFlags(window) & uint64(SDLWindowFlags.Borderless)) == 0uL { SetHitTestEnabled(false) }
    RefreshMetrics()
    RaiseMetrics()
  }

  private func RefreshTitlebarControls() {
    let rect = contentUnderTitlebar ? MacBackdrop.ControlsRect(macWindow) : nil
    if TitlebarControlsRect == rect { return }
    TitlebarControlsRect = rect
    TitlebarControlsChanged?.Invoke()
  }

  internal func SetTitlebarControlsRectForTest(rect ElementRect?) {
    if TitlebarControlsRect == rect { return }
    TitlebarControlsRect = rect
    TitlebarControlsChanged?.Invoke()
  }

  internal func WaitMacFullscreenTransition() {
    if !OperatingSystem.IsMacOS() { return }
    let cocoa = macWindow != nint(0) ? macWindow
      : (windowHandle != nint(0) ? NativePointer(NativeProperties(windowHandle), "SDL.window.cocoa.window", nint(0)) : nint(0))
    if cocoa == nint(0) { return }
    let deadline = Stopwatch.GetTimestamp() + (Stopwatch.Frequency * 3) / 2
    while MacBackdrop.IsFullscreenTransitioning(cocoa) && Stopwatch.GetTimestamp() < deadline {
      SDL.PumpEvents()
      SDL.Delay(1u)
    }
  }

  internal func SyncMacFullscreen(targetFullscreen bool) {
    if !OperatingSystem.IsMacOS() { return }
    if (SDL.GetWindowFlags(window) & uint64(SDLWindowFlags.Hidden)) != 0uL { return }
    let cocoa = macWindow != nint(0) ? macWindow
      : (windowHandle != nint(0) ? NativePointer(NativeProperties(windowHandle), "SDL.window.cocoa.window", nint(0)) : nint(0))
    if cocoa == nint(0) { return }
    let deadline = Stopwatch.GetTimestamp() + (Stopwatch.Frequency * 3) / 2
    while Stopwatch.GetTimestamp() < deadline {
      if MacBackdrop.HasFullscreenStyle(cocoa) == targetFullscreen && !MacBackdrop.IsFullscreenTransitioning(cocoa) {
        SDL.PumpEvents()
        return
      }
      SDL.PumpEvents()
      SDL.Delay(2u)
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
      let properties = NativeProperties(WindowHandle)
      try {
        if SdlRuntime.VideoDriver == "wayland" {
          nativeBackdrop = WaylandBackdrop(
            NativePointer(properties, "SDL.window.wayland.display", nint(0)),
            NativePointer(properties, "SDL.window.wayland.surface", nint(0)))
        } else if OperatingSystem.IsWindowsVersionAtLeast(10, 0, 22621) {
          nativeBackdrop = WindowsBackdrop(WindowsHandle())
        } else if OperatingSystem.IsMacOS() {
          nativeBackdrop = MacBackdrop(NativePointer(properties, "SDL.window.cocoa.window", nint(0)), LogicalWidth, LogicalHeight)
        }
      } catch (error DllNotFoundException) { }
      catch (error EntryPointNotFoundException) { }
    }
    if let windowsNative = nativeBackdrop as WindowsBackdrop? { windowsNative.Configure(windows) }
    if let macNative = nativeBackdrop as MacBackdrop? { macNative.Configure(macOS) }
    if let waylandNative = nativeBackdrop as WaylandBackdrop? { waylandNative.Configure(wayland, LogicalWidth, LogicalHeight) }
    RefreshBackdrop()
  }

  private func RefreshBackdrop() {
    if let waylandNative = nativeBackdrop as WaylandBackdrop? { waylandNative.Resize(LogicalWidth, LogicalHeight) }
    let available = nativeBackdrop?.Refresh() ?? false
    if BackdropAvailable == available { return }
    BackdropAvailable = available
    Exposed?.Invoke()
  }
}

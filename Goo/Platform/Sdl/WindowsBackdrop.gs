package Goo

import Microsoft.Win32
import System
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Sequential)
internal data struct WindowsRect(Left int32, Top int32, Right int32, Bottom int32) { }

@StructLayout(LayoutKind.Sequential)
private struct WindowsPoint {
  internal var X int32
  internal var Y int32
}

@StructLayout(LayoutKind.Sequential)
internal struct WindowsMonitorInfo {
  internal var Size uint32
  internal var Monitor WindowsRect
  internal var Work WindowsRect
  internal var Flags uint32
}

@StructLayout(LayoutKind.Sequential)
internal struct WindowsAppBarData {
  internal var Size uint32
  internal var Window nint
  internal var CallbackMessage uint32
  internal var Edge uint32
  internal var Rect WindowsRect
  internal var Param nint
}

@StructLayout(LayoutKind.Sequential)
internal struct BackdropWindowsMargins {
  internal var Left int32
  internal var Right int32
  internal var Top int32
  internal var Bottom int32
}

@StructLayout(LayoutKind.Sequential)
internal struct BackdropWindowsBlurBehind {
  internal var Flags uint32
  internal var Enable int32
  internal var Region nint
  internal var TransitionOnMaximized int32
}

@StructLayout(LayoutKind.Sequential)
internal struct BackdropWindowsContrast {
  internal var Size uint32
  internal var Flags uint32
  internal var Scheme nint
}

@UnmanagedFunctionPointer(CallingConvention.Winapi)
internal delegate WindowsSubclassProc(window nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint;

private struct WindowsBackdropWindowState {
  internal var Fullscreen bool
  internal var Decorated bool
  internal var Transparent bool
  internal var BackdropSheet bool
  internal var EraseSubclassInstalled bool
  internal var PendingClientWidth int32
  internal var PendingClientHeight int32
  internal var Host SdlHost?
}

internal class WindowsBackdrop : NativeBackdrop {
  private let window nint
  private var frameExtended bool
  private var available bool
  private var disposed bool
  private var nextRefresh int64
  private var options WindowsBackdropOptions
  private var appliedMaterial int32 = -1

  internal init(window nint) {
    this.window = window
    if window == nint(0) { return }
    SetTransparent(window, true)
    SetBackdropSheet(window, true)
    SuppressTransparentErase(window)
    frameExtended = SyncFrameMargins(window)
  }

  internal func Configure(value WindowsBackdropOptions) {
    if options == value { return }
    options = value
    nextRefresh = 0
  }

  public func Refresh() bool {
    if disposed || !frameExtended { return false }
    let now = Stopwatch.GetTimestamp()
    if now < nextRefresh { return available }
    nextRefresh = now + Stopwatch.Frequency
    var contrast = BackdropWindowsContrast{Size: uint32(Marshal.SizeOf[BackdropWindowsContrast]())}
    let highContrast = SystemParametersInfo(0x0042u, contrast.Size, ref contrast, 0u) != 0
      && (contrast.Flags & 1u) != 0u
    var transparency = true
    try {
      let setting = Registry.GetValue("HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", "EnableTransparency", 1)
      transparency = !Object.Equals(setting, 0)
    } catch (error System.Security.SecurityException) { transparency = false }
    catch (error UnauthorizedAccessException) { transparency = false }
    let enabled = transparency && !highContrast
    var material = switch options.Material {
      case WindowsBackdropMaterial.Automatic: 0
      case WindowsBackdropMaterial.Mica: 2
      case WindowsBackdropMaterial.MicaAlt: 4
      default: 3
    }
    if !enabled { material = 1 }
    if material != appliedMaterial {
      let accepted = DwmSetWindowAttribute(window, 38u, ref material, 4u) >= 0
      appliedMaterial = accepted ? material : -1
      available = accepted && enabled
    }
    return available
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    if !frameExtended { return }
    SetBackdropSheet(window, false)
    var material = 1
    DwmSetWindowAttribute(window, 38u, ref material, 4u)
    SyncFrameMargins(window)
    available = false
  }

  shared {
    internal func ComputeMaximizedWorkRect(monitor WindowsRect, work WindowsRect, autoHideEdges uint32) WindowsRect {
      var left = work.Left
      var top = work.Top
      var right = work.Right
      var bottom = work.Bottom
      if (autoHideEdges & 1u) != 0u && work.Left == monitor.Left && left < right { left = left + 1 }
      if (autoHideEdges & 2u) != 0u && work.Top == monitor.Top && top < bottom { top = top + 1 }
      if (autoHideEdges & 4u) != 0u && work.Right == monitor.Right && right > left { right = right - 1 }
      if (autoHideEdges & 8u) != 0u && work.Bottom == monitor.Bottom && bottom > top { bottom = bottom - 1 }
      return WindowsRect(left, top, right, bottom)
    }

    internal func ComputeNormalTopResizeHit(winRect WindowsRect, sideInset int32, topBand int32,
      cornerWidth int32, px int32, py int32) nint {
      if topBand <= 0 || py < winRect.Top || py >= winRect.Top + topBand { return nint(0) }
      let visibleLeft = winRect.Left + Math.Max(0, sideInset)
      let visibleRight = winRect.Right - Math.Max(0, sideInset)
      if px < visibleLeft || px >= visibleRight { return nint(0) }
      if px < visibleLeft + cornerWidth { return nint(13) }
      if px >= visibleRight - cornerWidth { return nint(14) }
      return nint(12)
    }

    internal func ResolveWindowStyle(style nint, decorated bool) nint {
      if decorated { return style | nint(0x00C80000) }
      if (style & nint(0x00040000)) != nint(0) {
        return (style | nint(0x00C00000)) & ~nint(0x00080000)
      }
      return style & ~nint(0x00C80000)
    }

    internal func ComputeClientCompensatedOuterRect(
      targetX int32, targetY int32, clientW int32, clientH int32,
      windowRect WindowsRect, clientOriginX int32, clientOriginY int32,
      clientRectW int32, clientRectH int32) WindowsRect {
        let outerW = (windowRect.Right - windowRect.Left) - clientRectW + clientW
        let outerH = (windowRect.Bottom - windowRect.Top) - clientRectH + clientH
        let frameLeft = clientOriginX - windowRect.Left
        let frameTop = clientOriginY - windowRect.Top
        let left = targetX - frameLeft
        let top = targetY - frameTop
        return WindowsRect(left, top, left + outerW, top + outerH)
      }

    internal func SyncClientBounds(window nint, x int32, y int32, clientW int32, clientH int32) {
      if window == nint(0) || clientW <= 0 || clientH <= 0 { return }
      var winRect = default(WindowsRect)
      var clientRect = default(WindowsRect)
      var origin = WindowsPoint{}
      if GetWindowRect(window, ref winRect) == 0 || GetClientRect(window, ref clientRect) == 0
        || ClientToScreen(window, ref origin) == 0 { return }
      let rect = ComputeClientCompensatedOuterRect(
        x, y, clientW, clientH, winRect, origin.X, origin.Y,
        clientRect.Right - clientRect.Left, clientRect.Bottom - clientRect.Top)
      SetWindowPos(window, nint(0), rect.Left, rect.Top, rect.Right - rect.Left, rect.Bottom - rect.Top, 0x0014u)
    }

    internal func SyncClientSize(window nint, clientW int32, clientH int32) {
      if window == nint(0) || clientW <= 0 || clientH <= 0 { return }
      var winRect = default(WindowsRect)
      var clientRect = default(WindowsRect)
      var origin = WindowsPoint{}
      if GetWindowRect(window, ref winRect) == 0 || GetClientRect(window, ref clientRect) == 0
        || ClientToScreen(window, ref origin) == 0 { return }
      if clientRect.Right - clientRect.Left == clientW && clientRect.Bottom - clientRect.Top == clientH { return }
      let rect = ComputeClientCompensatedOuterRect(
        origin.X, origin.Y, clientW, clientH, winRect, origin.X, origin.Y,
        clientRect.Right - clientRect.Left, clientRect.Bottom - clientRect.Top)
      SetWindowPos(window, nint(0), 0, 0, rect.Right - rect.Left, rect.Bottom - rect.Top, 0x0016u)
    }

    internal func SyncClientPosition(window nint, x int32, y int32) {
      if window == nint(0) { return }
      var winRect = default(WindowsRect)
      var clientRect = default(WindowsRect)
      var origin = WindowsPoint{}
      if GetWindowRect(window, ref winRect) == 0 || GetClientRect(window, ref clientRect) == 0
        || ClientToScreen(window, ref origin) == 0 { return }
      let rect = ComputeClientCompensatedOuterRect(
        x, y, clientRect.Right - clientRect.Left, clientRect.Bottom - clientRect.Top,
        winRect, origin.X, origin.Y,
        clientRect.Right - clientRect.Left, clientRect.Bottom - clientRect.Top)
      SetWindowPos(window, nint(0), rect.Left, rect.Top, 0, 0, 0x0015u)
    }

    internal func SetFrameTheme(window nint, theme SystemTheme) {
      if window == nint(0) { return }
      var dark = theme == SystemTheme.Dark ? 1 : 0
      DwmSetWindowAttribute(window, 20u, ref dark, 4u)
    }

    internal func SetCloaked(window nint, cloaked bool) bool {
      if window == nint(0) { return false }
      var value = cloaked ? 1 : 0
      return DwmSetWindowAttribute(window, 13u, ref value, 4u) >= 0
    }

    internal func UncloakAfterPresent(window nint) {
      if window == nint(0) { return }
      DwmFlush()
      var value = 0
      DwmSetWindowAttribute(window, 13u, ref value, 4u)
    }

    internal func SetTransparent(window nint, transparent bool) {
      if window == nint(0) { return }
      lock (stateGate) {
        var state = ReadStateLocked(window)
        state.Transparent = transparent
        windowStates[window] = state
      }
    }

    internal func SetBackdropSheet(window nint, enabled bool) {
      if window == nint(0) { return }
      lock (stateGate) {
        var state = ReadStateLocked(window)
        state.BackdropSheet = enabled
        windowStates[window] = state
      }
    }

    internal func IsFullscreen(window nint) bool {
      if window == nint(0) { return false }
      lock (stateGate) {
        return windowStates.TryGetValue(window, out var state) && state.Fullscreen
      }
    }

    internal func ClearWindow(window nint) {
      if window == nint(0) { return }
      lock (stateGate) {
        windowStates.Remove(window)
      }
    }

    internal func SetFullscreen(window nint, fullscreen bool, decorated bool) {
      if window == nint(0) { return }
      var wasFullscreen = false
      lock (stateGate) {
        var state = ReadStateLocked(window)
        wasFullscreen = state.Fullscreen
        state.Fullscreen = fullscreen
        state.Decorated = decorated
        windowStates[window] = state
      }
      if fullscreen {
        var corner = 1
        DwmSetWindowAttribute(window, 33u, ref corner, 4u)
        EnsureCaptionSubclass(window)
        SyncFrameMargins(window)
      } else if wasFullscreen {
        ApplyCaption(window, decorated)
      } else {
        var corner = CornerPreference(window, decorated)
        DwmSetWindowAttribute(window, 33u, ref corner, 4u)
        EnsureCaptionSubclass(window)
        SyncFrameMargins(window)
        let style = GetWindowLongPtr(window, -16)
        let nextStyle = ResolveWindowStyle(style, decorated)
        if nextStyle != style {
          SetWindowLongPtr(window, -16, nextStyle)
          SetWindowPos(window, nint(0), 0, 0, 0, 0, 0x37u)
        }
      }
    }

    internal func EnsureFullscreenBounds(window nint) {
      if window == nint(0) || !IsFullscreen(window) || IsZoomed(window) == 0 { return }
      let style = GetWindowLongPtr(window, -16)
      if (style & nint(0x01000000)) != nint(0) {
        SetWindowLongPtr(window, -16, style & ~nint(0x01000000))
      }
      let monitorHandle = MonitorFromWindow(window, 2u)
      if monitorHandle != nint(0) {
        var info = WindowsMonitorInfo{Size: uint32(Marshal.SizeOf[WindowsMonitorInfo]())}
        if GetMonitorInfo(monitorHandle, ref info) != 0 {
          SetWindowPos(
            window,
            nint(0),
            info.Monitor.Left,
            info.Monitor.Top,
            info.Monitor.Right - info.Monitor.Left,
            info.Monitor.Bottom - info.Monitor.Top,
            0x34u
          )
          return
        }
      }
      SetWindowPos(window, nint(0), 0, 0, 0, 0, 0x37u)
    }

    internal func SetMaximizedCorner(window nint, maximized bool, decorated bool) {
      if window == nint(0) || IsFullscreen(window) { return }
      var corner = if decorated { 0 } else if maximized { 1 } else { 2 }
      DwmSetWindowAttribute(window, 33u, ref corner, 4u)
    }

    internal func SetCaption(window nint, decorated bool) {
      if window == nint(0) { return }
      var fullscreen = false
      lock (stateGate) {
        var state = ReadStateLocked(window)
        state.Decorated = decorated
        fullscreen = state.Fullscreen
        windowStates[window] = state
      }
      if fullscreen { return }
      ApplyCaption(window, decorated)
    }

    private func ApplyCaption(window nint, decorated bool) {
      var corner = CornerPreference(window, decorated)
      DwmSetWindowAttribute(window, 33u, ref corner, 4u)
      EnsureCaptionSubclass(window)
      let style = GetWindowLongPtr(window, -16)
      let nextStyle = ResolveWindowStyle(style, decorated)
      if nextStyle != style {
        SetWindowLongPtr(window, -16, nextStyle)
      }
      SyncFrameMargins(window)
      SetWindowPos(window, nint(0), 0, 0, 0, 0, 0x37u)
    }

    private func SyncFrameMargins(window nint) bool {
      var state = WindowsBackdropWindowState{}
      lock (stateGate) {
        state = ReadStateLocked(window)
      }
      var margins = if (state.BackdropSheet || state.Transparent) && !state.Fullscreen {
        BackdropWindowsMargins{Left: -1, Right: -1, Top: -1, Bottom: -1}
      } else if !state.Fullscreen && !state.Decorated && (GetWindowLongPtr(window, -16) & nint(0x00040000)) != nint(0) {
        BackdropWindowsMargins{Left: 0, Right: 0, Top: 1, Bottom: 0}
      } else {
        BackdropWindowsMargins{}
      }
      return DwmExtendFrameIntoClientArea(window, ref margins) >= 0
    }

    internal func RegisterHost(window nint, host SdlHost) bool {
      if window == nint(0) { return false }
      EnsureCaptionSubclass(window)
      lock (stateGate) {
        var state = ReadStateLocked(window)
        state.Host = host
        windowStates[window] = state
      }
      return true
    }

    internal func UnregisterHost(window nint, host SdlHost) {
      if window == nint(0) { return }
      lock (stateGate) {
        if windowStates.TryGetValue(window, out var state) && Object.ReferenceEquals(state.Host, host) {
          state.Host = nil
          windowStates[window] = state
        }
      }
    }

    private func RegisteredHost(window nint) SdlHost? {
      if window == nint(0) { return nil }
      lock (stateGate) {
        return if windowStates.TryGetValue(window, out var state) { state.Host } else { nil }
      }
    }

    private func HasEraseSuppression(window nint) bool {
      if window == nint(0) { return false }
      lock (stateGate) {
        return windowStates.TryGetValue(window, out var state) && state.EraseSubclassInstalled
      }
    }

    private func EnsureCaptionSubclass(window nint) {
      if captionAddress == nint(0) {
        captionCallback = CaptionMessage
        captionAddress = Marshal.GetFunctionPointerForDelegate(captionCallback!!)
      }
      SetWindowSubclass(window, captionAddress, nuint(1), nuint(0))
    }

    private func RemoveCaptionSubclass(window nint) {
      if captionAddress != nint(0) {
        RemoveWindowSubclass(window, captionAddress, nuint(1))
      }
    }

    private func ReadStateLocked(window nint) WindowsBackdropWindowState ->
      if windowStates.TryGetValue(window, out var existing) { existing } else { WindowsBackdropWindowState{Decorated: true} }

    private func IsDecorated(window nint) bool {
      if window == nint(0) { return true }
      lock (stateGate) {
        return ReadStateLocked(window).Decorated
      }
    }

    private func IsTransparentWindow(window nint) bool {
      if window == nint(0) { return false }
      lock (stateGate) {
        return windowStates.TryGetValue(window, out var state) && state.Transparent
      }
    }

    private func HasBackdropSheet(window nint) bool {
      if window == nint(0) { return false }
      lock (stateGate) {
        return windowStates.TryGetValue(window, out var state) && state.BackdropSheet
      }
    }

    internal func TryGetPendingClientSize(window nint, out width int32, out height int32) bool {
      width = 0
      height = 0
      if window == nint(0) { return false }
      lock (stateGate) {
        if windowStates.TryGetValue(window, out var state)
          && state.PendingClientWidth > 0 && state.PendingClientHeight > 0 {
          width = state.PendingClientWidth
          height = state.PendingClientHeight
          return true
        }
      }
      return false
    }

    private func SetPendingClientSize(window nint, width int32, height int32) {
      if window == nint(0) { return }
      lock (stateGate) {
        var state = ReadStateLocked(window)
        state.PendingClientWidth = width
        state.PendingClientHeight = height
        windowStates[window] = state
      }
    }

    private func ClearPendingClientSize(window nint) {
      if window == nint(0) { return }
      lock (stateGate) {
        if windowStates.TryGetValue(window, out var state) {
          state.PendingClientWidth = 0
          state.PendingClientHeight = 0
          windowStates[window] = state
        }
      }
    }

    internal func ShouldPreRenderClientResize(oldW int32, oldH int32, newW int32, newH int32) bool ->
      newW > 0 && newH > 0 && newW >= oldW && newH >= oldH && (newW > oldW || newH > oldH)

    private func PreRenderClientResizeIfNeeded(window nint, lparam nint) {
      if !SdlRuntime.InEventPump || inSizeMoveTimer || !IsTransparentWindow(window) || IsIconic(window) != 0 {
        return
      }
      let newW = Marshal.ReadInt32(lparam, 8) - Marshal.ReadInt32(lparam, 0)
      let newH = Marshal.ReadInt32(lparam, 12) - Marshal.ReadInt32(lparam, 4)
      if newW <= 0 || newH <= 0 { return }
      var cur = default(WindowsRect)
      if GetClientRect(window, ref cur) != 0 {
        let oldW = cur.Right - cur.Left
        let oldH = cur.Bottom - cur.Top
        if !ShouldPreRenderClientResize(oldW, oldH, newW, newH) { return }
      }
      SetPendingClientSize(window, newW, newH)
      try { ServiceLiveResizeGuarded() }
      catch (_ Exception) {
        ClearPendingClientSize(window)
        rethrow
      }
    }

    private func CornerPreference(window nint, decorated bool) int32 ->
      if decorated { 0 } else if IsZoomed(window) != 0 { 1 } else { 2 }

    private func SizingFrame(window nint) bool ->
      !IsDecorated(window) && (GetWindowLongPtr(window, -16) & nint(0x00040000)) != nint(0)

    private func ProbeAutoHideEdges(monitor WindowsRect) uint32 {
      var stateData = WindowsAppBarData{Size: uint32(Marshal.SizeOf[WindowsAppBarData]())}
      if (SHAppBarMessage(4u, ref stateData) & nuint(1u)) == nuint(0u) { return 0u }
      var edges = 0u
      for edge in 0 ... 4 {
        var barData = WindowsAppBarData{
          Size: uint32(Marshal.SizeOf[WindowsAppBarData]()),
          Edge: uint32(edge),
          Rect: monitor,
        }
        if SHAppBarMessage(0x0Bu, ref barData) != nuint(0u) {
          edges = edges | (1u << edge)
        }
      }
      return edges
    }

    private func TryGetMaximizedWorkRect(window nint, out monitor WindowsRect, out adjusted WindowsRect) bool {
      let handle = MonitorFromWindow(window, 2u)
      if handle == nint(0) {
        monitor = default(WindowsRect)
        adjusted = default(WindowsRect)
        return false
      }
      var info = WindowsMonitorInfo{Size: uint32(Marshal.SizeOf[WindowsMonitorInfo]())}
      if GetMonitorInfo(handle, ref info) == 0 {
        monitor = default(WindowsRect)
        adjusted = default(WindowsRect)
        return false
      }
      monitor = info.Monitor
      adjusted = ComputeMaximizedWorkRect(info.Monitor, info.Work, ProbeAutoHideEdges(info.Monitor))
      return true
    }

    internal func ApplyResizeNoCopyBitsFlags(flags uint32) uint32 ->
      if (flags & 0x0001u) == 0u || (flags & 0x0020u) != 0u { flags | 0x0100u } else { flags }

    private func ServiceLiveResizeGuarded() {
      if !SdlRuntime.InEventPump || inSizeMoveTimer { return }
      inSizeMoveTimer = true
      try { Window.ServiceLiveResize() }
      catch (error Exception) { SdlRuntime.CaptureCallbackException(error) }
      finally { inSizeMoveTimer = false }
    }

    private func CaptionMessage(window nint, message uint32, wparam nuint, lparam nint, id nuint, data nuint) nint {
      if message == 0x82u {
        ClearWindow(window)
        RemoveCaptionSubclass(window)
        return DefSubclassProc(window, message, wparam, lparam)
      }
      let host = RegisteredHost(window)
      if let activeHost = host {
        if message == 0xA3u && wparam == nuint(2) && activeHost.TryHandleWindowsTitlebarDoubleClick(window, lparam) {
          return nint(0)
        }
        if message == 0x2A2u || message == 0x2A3u || (message >= 0xA0u && message <= 0xA3u && wparam == nuint(9)) {
          return activeHost.DispatchMaximizeButton(window, message, wparam, lparam)
        }
        if message == 0x7u || message == 0x8u
          || message == 0x201u || message == 0x204u || message == 0x207u || message == 0x20Bu || message == 0x246u {
          activeHost.ObserveWindowsFocusMessage(window, message)
        }
      }
      let suppressErase = HasEraseSuppression(window)
      if message == 0x0014u {
        if suppressErase {
          let dc = nint(wparam)
          var rect = default(WindowsRect)
          if dc != nint(0) && GetClientRect(window, ref rect) != 0 {
            let brush = GetStockObject(4)
            if brush != nint(0) { FillRect(dc, ref rect, brush) }
          }
          return nint(1)
        }
        if IsTransparentWindow(window) {
          return DefSubclassProc(window, message, wparam, lparam)
        }
        return nint(1)
      }
      if message == 0x000Fu && suppressErase {
        ClearRedirectionSurface(window)
      }
      if message == 0x0005u {
        if wparam == nuint(1) || wparam == nuint(4) {
          ClearPendingClientSize(window)
          return DefSubclassProc(window, message, wparam, lparam)
        }
        let result = DefSubclassProc(window, message, wparam, lparam)
        if suppressErase { ClearRedirectionSurface(window) }
        ClearPendingClientSize(window)
        ServiceLiveResizeGuarded()
        return result
      }
      if message == 0x0232u {
        ClearPendingClientSize(window)
      }
      if IsFullscreen(window) {
        return DefSubclassProc(window, message, wparam, lparam)
      }
      if message == 0x7Cu && (wparam & nuint(0xffffffffu)) == nuint(0xfffffff0u) {
        let style = nint(Marshal.ReadInt32(lparam, 4))
        Marshal.WriteInt32(lparam, 4, int32(ResolveWindowStyle(style, IsDecorated(window))))
      } else if message == 0x84u {
        if SizingFrame(window) {
          let hit = DefWindowProc(window, message, wparam, lparam)
          if hit >= nint(10) && hit <= nint(17) { return hit }
          if hit == nint(1) && IsZoomed(window) == 0 {
            let px = int32(int16(int64(lparam) & 0xffffL))
            let py = int32(int16((int64(lparam) >> 16) & 0xffffL))
            var winRect = default(WindowsRect)
            if GetWindowRect(window, ref winRect) != 0 {
              let dpi = if OperatingSystem.IsWindowsVersionAtLeast(10, 0, 14393) { GetDpiForWindow(window) } else { 96u }
              let effectiveDpi = dpi == 0u ? 96u : dpi
              let frameX = if OperatingSystem.IsWindowsVersionAtLeast(10, 0, 14393) {
                GetSystemMetricsForDpi(32, effectiveDpi) + GetSystemMetricsForDpi(92, effectiveDpi)
              } else {
                GetSystemMetrics(32) + GetSystemMetrics(92)
              }
              let topBand = Math.Max(4, if OperatingSystem.IsWindowsVersionAtLeast(10, 0, 14393) {
                GetSystemMetricsForDpi(33, effectiveDpi)
              } else {
                GetSystemMetrics(33)
              })
              let cornerWidth = Math.Max(topBand * 2, int32(Math.Round(16.0 * float64(effectiveDpi) / 96.0)))
              let topHit = ComputeNormalTopResizeHit(winRect, frameX, topBand, cornerWidth, px, py)
              if topHit != nint(0) { return topHit }
            }
          }
        }
        if let activeHost = host {
          return activeHost.DispatchMaximizeButton(window, message, wparam, lparam)
        }
      } else if message == 0x24u && lparam != nint(0) && SizingFrame(window) {
        let result = DefSubclassProc(window, message, wparam, lparam)
        if TryGetMaximizedWorkRect(window, out var monitor, out var adjusted) {
          let maxWidth = adjusted.Right - adjusted.Left
          let maxHeight = adjusted.Bottom - adjusted.Top
          Marshal.WriteInt32(lparam, 8, maxWidth)
          Marshal.WriteInt32(lparam, 12, maxHeight)
          Marshal.WriteInt32(lparam, 16, adjusted.Left - monitor.Left)
          Marshal.WriteInt32(lparam, 20, adjusted.Top - monitor.Top)
          let maxTrackWidth = Marshal.ReadInt32(lparam, 32)
          let maxTrackHeight = Marshal.ReadInt32(lparam, 36)
          if maxTrackWidth < maxWidth { Marshal.WriteInt32(lparam, 32, maxWidth) }
          if maxTrackHeight < maxHeight { Marshal.WriteInt32(lparam, 36, maxHeight) }
          return nint(0)
        }
        return result
      } else if message == 0x83u && lparam != nint(0) && SizingFrame(window) {
        if IsZoomed(window) != 0 {
          if TryGetMaximizedWorkRect(window, out var _, out var adjusted) {
            Marshal.WriteInt32(lparam, 0, adjusted.Left)
            Marshal.WriteInt32(lparam, 4, adjusted.Top)
            Marshal.WriteInt32(lparam, 8, adjusted.Right)
            Marshal.WriteInt32(lparam, 12, adjusted.Bottom)
            if wparam != nuint(0) { PreRenderClientResizeIfNeeded(window, lparam) }
            return nint(0)
          }
        } else {
          let originalTop = Marshal.ReadInt32(lparam, 4)
          let result = DefSubclassProc(window, message, wparam, lparam)
          Marshal.WriteInt32(lparam, 4, originalTop)
          if wparam != nuint(0) { PreRenderClientResizeIfNeeded(window, lparam) }
          return result
        }
      } else if message == 0x83u && wparam != nuint(0) && lparam != nint(0) {
        let result = DefSubclassProc(window, message, wparam, lparam)
        PreRenderClientResizeIfNeeded(window, lparam)
        return result
      } else if message == 0x46u && lparam != nint(0) && !IsTransparentWindow(window) {
        let flagsOffset = nint.Size * 2 + 16
        let flags = uint32(Marshal.ReadInt32(lparam, flagsOffset))
        let nextFlags = ApplyResizeNoCopyBitsFlags(flags)
        if nextFlags != flags {
          Marshal.WriteInt32(lparam, flagsOffset, int32(nextFlags))
        }
      }
      return DefSubclassProc(window, message, wparam, lparam)
    }

    private let stateGate Object = Object()
    private let windowStates Dictionary[nint, WindowsBackdropWindowState] = Dictionary[nint, WindowsBackdropWindowState]()
    private var captionCallback WindowsSubclassProc?
    private var captionAddress nint
    private var inSizeMoveTimer bool

    internal func SuppressTransparentErase(window nint) {
      if window == nint(0) { return }
      var blur = BackdropWindowsBlurBehind{Flags: 1u, Enable: 0}
      DwmEnableBlurBehindWindow(window, ref blur)
      if !HasBackdropSheet(window) {
        var material = 1
        DwmSetWindowAttribute(window, 38u, ref material, 4u)
      }
      let _ = SyncFrameMargins(window)
      SetClassLongPtr(window, -10, nint(0))
      let classStyle = GetClassLongPtr(window, -26)
      if (classStyle & nint(3)) != nint(0) {
        SetClassLongPtr(window, -26, classStyle & ~nint(3))
      }
      EnsureCaptionSubclass(window)
      lock (stateGate) {
        var state = ReadStateLocked(window)
        state.EraseSubclassInstalled = true
        windowStates[window] = state
      }
      ClearRedirectionSurface(window)
    }

    internal func RestoreTransparentErase(window nint) {
      lock (stateGate) {
        if !windowStates.TryGetValue(window, out var state) || !state.EraseSubclassInstalled { return }
        state.EraseSubclassInstalled = false
        windowStates[window] = state
      }
    }

    private func ClearRedirectionSurface(window nint) {
      var rect = default(WindowsRect)
      if GetClientRect(window, ref rect) == 0 { return }
      let dc = GetDC(window)
      if dc == nint(0) { return }
      try {
        let brush = GetStockObject(4)
        if brush != nint(0) { FillRect(dc, ref rect, brush) }
      } finally { ReleaseDC(window, dc) }
    }

    @DllImport("user32.dll", EntryPoint: "GetClassLongPtrW") private func GetClassLongPtr(window nint, index int32) nint;
    @DllImport("user32.dll", EntryPoint: "SetClassLongPtrW") private func SetClassLongPtr(window nint, index int32, value nint) nint;
    @DllImport("gdi32.dll") private func GetStockObject(index int32) nint;
    @DllImport("user32.dll") private func GetDC(window nint) nint;
    @DllImport("user32.dll") private func ReleaseDC(window nint, dc nint) int32;
    @DllImport("user32.dll") private func FillRect(dc nint, ref rect WindowsRect, brush nint) int32;
    @DllImport("dwmapi.dll") private func DwmEnableBlurBehindWindow(window nint, ref blurBehind BackdropWindowsBlurBehind) int32;
    @DllImport("dwmapi.dll") private func DwmSetWindowAttribute(window nint, attribute uint32, ref value int32, size uint32) int32;
    @DllImport("dwmapi.dll") private func DwmExtendFrameIntoClientArea(window nint, ref margins BackdropWindowsMargins) int32;
    @DllImport("dwmapi.dll") private func DwmFlush() int32;
    @DllImport("comctl32.dll") private func SetWindowSubclass(window nint, callback nint, id nuint, data nuint) int32;
    @DllImport("comctl32.dll") private func RemoveWindowSubclass(window nint, callback nint, id nuint) int32;
    @DllImport("comctl32.dll") internal func DefSubclassProc(window nint, message uint32, wparam nuint, lparam nint) nint;
    @DllImport("user32.dll", EntryPoint: "GetWindowLongPtrW") private func GetWindowLongPtr(window nint, index int32) nint;
    @DllImport("user32.dll", EntryPoint: "SetWindowLongPtrW") private func SetWindowLongPtr(window nint, index int32, value nint) nint;
    @DllImport("user32.dll") private func SetWindowPos(window nint, after nint, x int32, y int32, width int32, height int32, flags uint32) int32;
    @DllImport("user32.dll", EntryPoint: "DefWindowProcW") private func DefWindowProc(window nint, message uint32, wparam nuint, lparam nint) nint;
    @DllImport("user32.dll") private func IsZoomed(window nint) int32;
    @DllImport("user32.dll") private func IsIconic(window nint) int32;
    @DllImport("user32.dll") private func GetWindowRect(window nint, ref rect WindowsRect) int32;
    @DllImport("user32.dll") private func GetClientRect(window nint, ref rect WindowsRect) int32;
    @DllImport("user32.dll") private func ClientToScreen(window nint, ref point WindowsPoint) int32;
    @DllImport("user32.dll") private func GetDpiForWindow(window nint) uint32;
    @DllImport("user32.dll") private func GetSystemMetricsForDpi(index int32, dpi uint32) int32;
    @DllImport("user32.dll") private func GetSystemMetrics(index int32) int32;
    @DllImport("user32.dll") private func MonitorFromWindow(window nint, flags uint32) nint;
    @DllImport("user32.dll", EntryPoint: "GetMonitorInfoW") private func GetMonitorInfo(monitor nint, ref info WindowsMonitorInfo) int32;
    @DllImport("shell32.dll") private func SHAppBarMessage(message uint32, ref data WindowsAppBarData) nuint;
    @DllImport("user32.dll", EntryPoint: "SystemParametersInfoW")
    private func SystemParametersInfo(action uint32, parameter uint32, ref value BackdropWindowsContrast, flags uint32) int32;
  }
}

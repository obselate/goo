package Goo

import Microsoft.Win32
import System
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Sequential)
internal data struct WindowsRect(Left int32, Top int32, Right int32, Bottom int32) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinContrast(Size uint32, Flags uint32 = 0u, Scheme nint = default(nint)) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WindowsMonitorInfo(Size uint32 = 0u, Monitor WindowsRect = default(WindowsRect),
  Work WindowsRect = default(WindowsRect), Flags uint32 = 0u) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinAppBar(Size uint32, Window nint = default(nint), CallbackMessage uint32 = 0u,
  Edge uint32 = 0u, Rect WindowsRect = default(WindowsRect), Param nint = default(nint)) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinMargins(Left int32 = 0, Right int32 = 0, Top int32 = 0, Bottom int32 = 0) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinBlurBehind(Flags uint32, Enable int32 = 0, Region nint = default(nint),
  TransitionOnMaximized int32 = 0) { }

internal unsafe class WindowsBackdrop : NativeBackdrop {
  private sealed class WinState {
    internal var Fullscreen bool
    internal var Decorated bool = true
    internal var Transparent bool
    internal var BackdropSheet bool
    internal var EraseSub bool
    internal var PendingW int32
    internal var PendingH int32
    internal var Host SdlHost?
  }

  private let window nint
  private var frameExtended bool
  private var available bool
  private var disposed bool
  private var nextRefresh int64
  private var options WindowsBackdropOptions
  private var appliedMat int32 = -1

  internal init(window nint) {
    this.window = window
    if window == nint(0) { return }
    SetFlag(window, 1, true)
    SetFlag(window, 2, true)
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
    var trans = true
    try {
      let key = "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize"
      trans = !Object.Equals(Registry.GetValue(key, "EnableTransparency", 1), 0)
    } catch (e Exception) when (e is System.Security.SecurityException || e is UnauthorizedAccessException) {
      trans = false
    }
    let enabled = trans && ReadHighContrast() != true
    let mat = !enabled ? 1 : switch options.Material {
      case WindowsBackdropMaterial.Automatic: 0
      case WindowsBackdropMaterial.Mica: 2
      case WindowsBackdropMaterial.MicaAlt: 4
      default: 3
    }
    if mat != appliedMat {
      let ok = DwmAttr(window, 38u, mat)
      appliedMat = ok ? mat : -1
      available = ok && enabled
    }
    return available
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    if !frameExtended { return }
    SetFlag(window, 2, false)
    DwmAttr(window, 38u, 1)
    SyncFrameMargins(window)
    available = false
  }

  shared {
    private let gate Object = Object()
    private let states Dictionary[nint, WinState] = Dictionary[nint, WinState]()
    private var inLiveResize bool

    internal func DwmAttr(w nint, a uint32, val int32) bool {
      var v = val
      return DwmSetWindowAttribute(w, a, ref v, 4u) >= 0
    }

    internal func ReadHighContrast() bool? {
      let sz = uint32(Marshal.SizeOf[WinContrast]())
      var c = WinContrast(sz)
      return SystemParametersInfo(0x0042u, sz, ref c, 0u) != 0 ? (c.Flags & 1u) != 0u : nil
    }

    internal func PackPt(p WinPt) nint -> nint((int64(p.Y & 0xffff) << 16) | int64(p.X & 0xffff))
    internal func UnpackPt(v nint) WinPt ->
      WinPt(int32(int16(int64(v) & 0xffffL)), int32(int16((int64(v) >> 16) & 0xffffL)))

    private func StateOf(w nint, create bool = false) WinState? {
      if w == nint(0) { return nil }
      lock (gate) {
        if states.TryGetValue(w, out var st) { return st }
        if !create { return nil }
        st = WinState()
        states[w] = st
        return st
      }
    }

    internal func SetFlag(w nint, which int32, v bool) {
      if let st = StateOf(w, v) {
        lock (gate) {
          if which == 1 { st.Transparent = v }
          else if which == 2 { st.BackdropSheet = v }
          else { st.EraseSub = v }
        }
      }
    }

    internal func ComputeMaximizedWorkRect(mon WindowsRect, work WindowsRect, edges uint32) WindowsRect {
      let l = (edges & 1u) != 0u && work.Left == mon.Left && work.Left < work.Right
        ? work.Left + 1 : work.Left
      let t = (edges & 2u) != 0u && work.Top == mon.Top && work.Top < work.Bottom ? work.Top + 1 : work.Top
      let r = (edges & 4u) != 0u && work.Right == mon.Right && work.Right > l ? work.Right - 1 : work.Right
      let b = (edges & 8u) != 0u && work.Bottom == mon.Bottom && work.Bottom > t
        ? work.Bottom - 1 : work.Bottom
      return WindowsRect(l, t, r, b)
    }

    internal func ComputeNormalTopResizeHit(wr WindowsRect, sideInset int32, topBand int32,
      cornerW int32, px int32, py int32) nint {
      if topBand <= 0 || py < wr.Top || py >= wr.Top + topBand { return nint(0) }
      let vl = wr.Left + Math.Max(0, sideInset)
      let vr = wr.Right - Math.Max(0, sideInset)
      if px < vl || px >= vr { return nint(0) }
      return px < vl + cornerW ? nint(13) : (px >= vr - cornerW ? nint(14) : nint(12))
    }

    internal func ResolveWindowStyle(style nint, decorated bool) nint ->
      decorated ? style | nint(0x00C80000)
        : ((style & nint(0x00040000)) != nint(0)
          ? (style | nint(0x00C00000)) & ~nint(0x00080000) : style & ~nint(0x00C80000))

    internal func ComputeClientCompensatedOuterRect(tx int32, ty int32, cw int32, ch int32,
      wr WindowsRect, cx int32, cy int32, crw int32, crh int32) WindowsRect {
      let l = tx - (cx - wr.Left)
      let t = ty - (cy - wr.Top)
      return WindowsRect(l, t, l + (wr.Right - wr.Left) - crw + cw, t + (wr.Bottom - wr.Top) - crh + ch)
    }

    internal func SyncClient(w nint, x int32, y int32, cw int32, ch int32, move bool, resize bool) {
      if w == nint(0) || (resize && (cw <= 0 || ch <= 0)) { return }
      var orig = WinPt()
      if GetWindowRect(w, out var wr) == 0 || GetClientRect(w, out var cr) == 0
        || WinApi.ClientToScreen(w, ref orig) == 0 { return }
      let curW = cr.Right - cr.Left
      let curH = cr.Bottom - cr.Top
      if !move && curW == cw && curH == ch { return }
      let r = ComputeClientCompensatedOuterRect(move ? x : orig.X, move ? y : orig.Y,
        resize ? cw : curW, resize ? ch : curH, wr, orig.X, orig.Y, curW, curH)
      let f = 0x0014u | (move ? 0u : 2u) | (resize ? 0u : 1u)
      SetWindowPos(w, nint(0), move ? r.Left : 0, move ? r.Top : 0,
        resize ? r.Right - r.Left : 0, resize ? r.Bottom - r.Top : 0, f)
    }

    internal func SetFrameTheme(w nint, t SystemTheme) {
      if w != nint(0) { DwmAttr(w, 20u, t == SystemTheme.Dark ? 1 : 0) }
    }
    internal func SetCloaked(w nint, v bool) bool -> w != nint(0) && DwmAttr(w, 13u, v ? 1 : 0)
    internal func IsFullscreen(w nint) bool -> StateOf(w)?.Fullscreen == true
    internal func ClearWindow(w nint) { if w != nint(0) { lock (gate) { states.Remove(w) } } }
    internal func ShouldPreRenderClientResize(ow int32, oh int32, nw int32, nh int32) bool ->
      nw > 0 && nh > 0 && nw >= ow && nh >= oh && (nw > ow || nh > oh)
    internal func ApplyResizeNoCopyBitsFlags(f uint32) uint32 ->
      (f & 0x0001u) == 0u || (f & 0x0020u) != 0u ? f | 0x0100u : f

    internal func UncloakAfterPresent(w nint) {
      if w == nint(0) { return }
      DwmFlush()
      DwmAttr(w, 13u, 0)
    }

    internal func SetFullscreen(w nint, fs bool, dec bool) {
      guard let st = StateOf(w, true) else { return }
      var wasFs = false
      lock (gate) {
        wasFs = st.Fullscreen
        st.Fullscreen = fs
        st.Decorated = dec
      }
      ApplyFrame(w, fs, dec, !fs && wasFs)
    }

    internal func SetCaption(w nint, dec bool) {
      guard let st = StateOf(w, true) else { return }
      var fs = false
      lock (gate) {
        st.Decorated = dec
        fs = st.Fullscreen
      }
      if !fs { ApplyFrame(w, false, dec, true) }
    }

    private func ApplyFrame(w nint, fs bool, dec bool, forcePos bool) {
      DwmAttr(w, 33u, fs ? 1 : (dec ? 0 : (IsZoomed(w) != 0 ? 1 : 2)))
      WinApi.Sub(w, nint(&CaptionMessage), nuint(1), nuint(0))
      var changed = false
      if !fs {
        let style = WinApi.GetLong(w, -16)
        let next = ResolveWindowStyle(style, dec)
        changed = next != style
        if changed { WinApi.SetLong(w, -16, next) }
      }
      SyncFrameMargins(w)
      if forcePos || changed { SetWindowPos(w, nint(0), 0, 0, 0, 0, 0x37u) }
    }

    internal func EnsureFullscreenBounds(w nint) {
      if w == nint(0) || !IsFullscreen(w) || IsZoomed(w) == 0 { return }
      let style = WinApi.GetLong(w, -16)
      if (style & nint(0x01000000)) != nint(0) { WinApi.SetLong(w, -16, style & ~nint(0x01000000)) }
      let mon = WinApi.MonitorFromWindow(w, 2u)
      var info = WindowsMonitorInfo{ Size: uint32(Marshal.SizeOf[WindowsMonitorInfo]()) }
      if mon != nint(0) && GetMonitorInfo(mon, ref info) != 0 {
        let m = info.Monitor
        SetWindowPos(w, nint(0), m.Left, m.Top, m.Right - m.Left, m.Bottom - m.Top, 0x34u)
      } else { SetWindowPos(w, nint(0), 0, 0, 0, 0, 0x37u) }
    }

    internal func SetMaximizedCorner(w nint, max bool, dec bool) {
      if w != nint(0) && !IsFullscreen(w) { DwmAttr(w, 33u, dec ? 0 : (max ? 1 : 2)) }
    }

    private func SyncFrameMargins(w nint) bool {
      let st = StateOf(w)
      let fs = st?.Fullscreen == true
      let dec = st?.Decorated ?? true
      var m = (st?.BackdropSheet == true || st?.Transparent == true) && !fs
        ? WinMargins(-1, -1, -1, -1)
        : (!fs && !dec && (WinApi.GetLong(w, -16) & nint(0x00040000)) != nint(0)
          ? WinMargins(Top: 1) : WinMargins())
      return DwmExtendFrameIntoClientArea(w, ref m) >= 0
    }

    internal func RegisterHost(w nint, host SdlHost) bool {
      guard let st = StateOf(w, true) else { return false }
      WinApi.Sub(w, nint(&CaptionMessage), nuint(1), nuint(0))
      lock (gate) { st.Host = host }
      return true
    }

    internal func UnregisterHost(w nint, host SdlHost) {
      if let st = StateOf(w) { lock (gate) { if Object.ReferenceEquals(st.Host, host) { st.Host = nil } } }
    }

    internal func TryGetPendingClientSize(w nint, out cw int32, out ch int32) bool {
      cw = 0
      ch = 0
      guard let st = StateOf(w) else { return false }
      lock (gate) {
        if st.PendingW <= 0 || st.PendingH <= 0 { return false }
        cw = st.PendingW
        ch = st.PendingH
        return true
      }
    }

    private func SetPendingSize(w nint, cw int32, ch int32) {
      if let st = StateOf(w, cw > 0) {
        lock (gate) {
          st.PendingW = cw
          st.PendingH = ch
        }
      }
    }

    private func PreRenderResize(w nint, lp nint) {
      if !SdlRuntime.InEventPump || inLiveResize || StateOf(w)?.Transparent != true || IsIconic(w) != 0 {
        return
      }
      let p = *int32(lp)
      let nw = p[2] - p[0]
      let nh = p[3] - p[1]
      if nw <= 0 || nh <= 0 { return }
      if GetClientRect(w, out var cur) != 0
        && !ShouldPreRenderClientResize(cur.Right - cur.Left, cur.Bottom - cur.Top, nw, nh) { return }
      SetPendingSize(w, nw, nh)
      try { ServiceLiveResizeGuarded() }
      catch {
        SetPendingSize(w, 0, 0)
        rethrow
      }
    }

    private func SizingFrame(w nint) bool ->
      (StateOf(w)?.Decorated ?? true) == false && (WinApi.GetLong(w, -16) & nint(0x00040000)) != nint(0)

    private func Metric(i int32, dpi uint32) int32 ->
      dpi != 0u ? GetSystemMetricsForDpi(i, dpi) : GetSystemMetrics(i)

    private func TryMaxWorkRect(w nint, out mon WindowsRect, out adj WindowsRect) bool {
      mon = default(WindowsRect)
      adj = default(WindowsRect)
      let h = WinApi.MonitorFromWindow(w, 2u)
      var info = WindowsMonitorInfo{ Size: uint32(Marshal.SizeOf[WindowsMonitorInfo]()) }
      if h == nint(0) || GetMonitorInfo(h, ref info) == 0 { return false }
      let sz = uint32(Marshal.SizeOf[WinAppBar]())
      var bar = WinAppBar(sz)
      var edges = 0u
      if (SHAppBarMessage(4u, ref bar) & nuint(1u)) != nuint(0u) {
        for e in 0 ... 4 {
          bar = WinAppBar(sz, Edge: uint32(e), Rect: info.Monitor)
          if SHAppBarMessage(0x0Bu, ref bar) != nuint(0u) { edges |= 1u << e }
        }
      }
      mon = info.Monitor
      adj = ComputeMaximizedWorkRect(info.Monitor, info.Work, edges)
      return true
    }

    private func ServiceLiveResizeGuarded() {
      if !SdlRuntime.InEventPump || inLiveResize { return }
      inLiveResize = true
      try { Window.ServiceLiveResize() }
      catch (err Exception) { SdlRuntime.CaptureCallbackException(err) }
      finally { inLiveResize = false }
    }

    private func FillBlack(w nint, dc nint) {
      if dc != nint(0) && GetClientRect(w, out var r) != 0 {
        let br = GetStockObject(4)
        if br != nint(0) { FillRect(dc, ref r, br) }
      }
    }

    private func ClearRedirection(w nint) {
      let dc = GetDC(w)
      if dc == nint(0) { return }
      try { FillBlack(w, dc) } finally { ReleaseDC(w, dc) }
    }

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func CaptionMessage(w nint, msg uint32, wp nuint, lp nint, id nuint, data nuint) nint {
      try {
        if msg == 0x82u {
          ClearWindow(w)
          WinApi.Unsub(w, nint(&CaptionMessage), nuint(1))
          return WinApi.DefSub(w, msg, wp, lp)
        }
        let st = StateOf(w)
        if let host = st?.Host {
          if msg == 0xA3u && wp == nuint(2) && host.TryHandleWindowsTitlebarDoubleClick(w, lp) {
            return nint(0)
          }
          if msg == 0x2A2u || msg == 0x2A3u || (msg >= 0xA0u && msg <= 0xA3u && wp == nuint(9)) {
            return host.DispatchMaximizeButton(w, msg, wp, lp)
          }
          if msg == 0x7u || msg == 0x8u || msg == 0x201u || msg == 0x204u
            || msg == 0x207u || msg == 0x20Bu || msg == 0x246u { host.ObserveWindowsFocusMessage(w, msg) }
        }
        let suppress = st?.EraseSub == true
        if msg == 0x0014u {
          if suppress {
            FillBlack(w, nint(wp))
            return nint(1)
          }
          return st?.Transparent == true ? WinApi.DefSub(w, msg, wp, lp) : nint(1)
        }
        if msg == 0x000Fu && suppress { ClearRedirection(w) }
        if msg == 0x0005u {
          if wp == nuint(1) || wp == nuint(4) {
            SetPendingSize(w, 0, 0)
            return WinApi.DefSub(w, msg, wp, lp)
          }
          let res = WinApi.DefSub(w, msg, wp, lp)
          if suppress { ClearRedirection(w) }
          SetPendingSize(w, 0, 0)
          ServiceLiveResizeGuarded()
          return res
        }
        if msg == 0x0232u { SetPendingSize(w, 0, 0) }
        if st?.Fullscreen == true { return WinApi.DefSub(w, msg, wp, lp) }
        let p = *int32(lp)
        if msg == 0x7Cu && (wp & nuint(0xffffffffu)) == nuint(0xfffffff0u) {
          p[1] = int32(ResolveWindowStyle(nint(p[1]), st?.Decorated ?? true))
        } else if msg == 0x84u {
          if SizingFrame(w) {
            let hit = DefWindowProc(w, msg, wp, lp)
            if hit >= nint(10) && hit <= nint(17) { return hit }
            if hit == nint(1) && IsZoomed(w) == 0 && GetWindowRect(w, out var wr) != 0 {
              let pt = UnpackPt(lp)
              let d = OperatingSystem.IsWindowsVersionAtLeast(10, 0, 14393) ? GetDpiForWindow(w) : 0u
              let band = Math.Max(4, Metric(33, d))
              let cw = Math.Max(band * 2, int32(Math.Round(16.0 * float64(d == 0u ? 96u : d) / 96.0)))
              let top = ComputeNormalTopResizeHit(wr, Metric(32, d) + Metric(92, d), band, cw, pt.X, pt.Y)
              if top != nint(0) { return top }
            }
          }
          if let host = st?.Host { return host.DispatchMaximizeButton(w, msg, wp, lp) }
        } else if msg == 0x24u && lp != nint(0) && SizingFrame(w) {
          let res = WinApi.DefSub(w, msg, wp, lp)
          if !TryMaxWorkRect(w, out var mon, out var adj) { return res }
          let mw = adj.Right - adj.Left
          let mh = adj.Bottom - adj.Top
          p[2] = mw
          p[3] = mh
          p[4] = adj.Left - mon.Left
          p[5] = adj.Top - mon.Top
          if p[8] < mw { p[8] = mw }
          if p[9] < mh { p[9] = mh }
          return nint(0)
        } else if msg == 0x83u && lp != nint(0) {
          if SizingFrame(w) && IsZoomed(w) != 0 && TryMaxWorkRect(w, out var _, out var adj) {
            p[0] = adj.Left
            p[1] = adj.Top
            p[2] = adj.Right
            p[3] = adj.Bottom
            if wp != nuint(0) { PreRenderResize(w, lp) }
            return nint(0)
          }
          let origTop = p[1]
          let res = WinApi.DefSub(w, msg, wp, lp)
          if SizingFrame(w) { p[1] = origTop }
          if wp != nuint(0) { PreRenderResize(w, lp) }
          return res
        } else if msg == 0x46u && lp != nint(0) && st?.Transparent != true {
          let off = nint.Size * 2 + 16
          let f = uint32(Marshal.ReadInt32(lp, off))
          let nf = ApplyResizeNoCopyBitsFlags(f)
          if nf != f { Marshal.WriteInt32(lp, off, int32(nf)) }
        }
      } catch (_ Exception) { }
      return WinApi.DefSub(w, msg, wp, lp)
    }

    internal func SuppressTransparentErase(w nint) {
      if w == nint(0) { return }
      var blur = WinBlurBehind(1u)
      DwmEnableBlurBehindWindow(w, ref blur)
      if StateOf(w)?.BackdropSheet != true { DwmAttr(w, 38u, 1) }
      let _ = SyncFrameMargins(w)
      SetClassLongPtr(w, -10, nint(0))
      let cs = GetClassLongPtr(w, -26)
      if (cs & nint(3)) != nint(0) { SetClassLongPtr(w, -26, cs & ~nint(3)) }
      WinApi.Sub(w, nint(&CaptionMessage), nuint(1), nuint(0))
      SetFlag(w, 3, true)
      ClearRedirection(w)
    }

    @DllImport("user32.dll") internal func GetDC(w nint) nint;
    @DllImport("user32.dll") internal func ReleaseDC(w nint, dc nint) int32;
    @DllImport("user32.dll") private func FillRect(dc nint, ref r WindowsRect, b nint) int32;
    @DllImport("gdi32.dll") private func GetStockObject(i int32) nint;
    @DllImport("user32.dll") internal func GetClientRect(w nint, out r WindowsRect) int32;
    @DllImport("user32.dll") internal func GetWindowRect(w nint, out r WindowsRect) int32;
    @DllImport("user32.dll") private func IsZoomed(w nint) int32;
    @DllImport("user32.dll") private func IsIconic(w nint) int32;
    @DllImport("user32.dll")
    private func SetWindowPos(w nint, a nint, x int32, y int32, cx int32, cy int32, f uint32) int32;
    @DllImport("user32.dll", EntryPoint: "DefWindowProcW")
    internal func DefWindowProc(w nint, m uint32, wp nuint, lp nint) nint;
    @DllImport("user32.dll", EntryPoint: "GetClassLongPtrW")
    private func GetClassLongPtr(w nint, i int32) nint;
    @DllImport("user32.dll", EntryPoint: "SetClassLongPtrW")
    private func SetClassLongPtr(w nint, i int32, v nint) nint;
    @DllImport("user32.dll", EntryPoint: "SystemParametersInfoW")
    private func SystemParametersInfo(a uint32, p uint32, ref v WinContrast, f uint32) int32;
    @DllImport("dwmapi.dll")
    private func DwmSetWindowAttribute(w nint, a uint32, ref v int32, sz uint32) int32;
    @DllImport("dwmapi.dll") private func DwmFlush() int32;
    @DllImport("dwmapi.dll") private func DwmEnableBlurBehindWindow(w nint, ref b WinBlurBehind) int32;
    @DllImport("dwmapi.dll") private func DwmExtendFrameIntoClientArea(w nint, ref m WinMargins) int32;
    @DllImport("user32.dll") private func GetDpiForWindow(w nint) uint32;
    @DllImport("user32.dll") private func GetSystemMetricsForDpi(i int32, dpi uint32) int32;
    @DllImport("user32.dll") private func GetSystemMetrics(i int32) int32;
    @DllImport("user32.dll", EntryPoint: "GetMonitorInfoW")
    private func GetMonitorInfo(m nint, ref i WindowsMonitorInfo) int32;
    @DllImport("shell32.dll") private func SHAppBarMessage(m uint32, ref d WinAppBar) nuint;
  }
}

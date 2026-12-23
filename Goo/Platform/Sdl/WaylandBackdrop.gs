package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Runtime.InteropServices
import System.Text
import System.Threading

internal enum WheelPrecision { PlatformDefault = 0; Precise = 1; Discrete = 2 }

internal shared class MacWheelPrecision {
  private data struct Entry(Ts uint64, Wid uint32, Tag uint32) { }
  private let ring []Entry = [16]Entry
  private var writeIdx int32

  internal func DetectCurrentEvent() uint32 {
    if !PlatOs.Mac { return 0u }
    let app = ObjC.CM("NSApplication", "sharedApplication")
    let cur = app != nint(0) ? ObjC.M(app, "currentEvent") : nint(0)
    return cur == nint(0) || int64(ObjC.M(cur, "type")) != 22L
      ? 0u : (ObjC.B(cur, "hasPreciseScrollingDeltas") ? 1u : 2u)
  }

  internal func Record(ts uint64, wid uint32, tag uint32) {
    if tag == 0u { return }
    ring[writeIdx] = Entry(ts, wid, tag)
    writeIdx = (writeIdx + 1) % 16
  }

  internal func Consume(ts uint64, wid uint32, fallback uint32) WheelPrecision {
    for i in 0 ... 16 {
      if ring[i].Tag != 0u && ring[i].Ts == ts && ring[i].Wid == wid {
        let tag = ring[i].Tag
        ring[i] = default(Entry)
        return Decode(tag)
      }
    }
    return Decode(fallback)
  }

  internal func Decode(v uint32) WheelPrecision -> v == 1u ? WheelPrecision.Precise
    : (v == 2u ? WheelPrecision.Discrete : WheelPrecision.PlatformDefault)
}

internal class MacBackdrop : NativeBackdrop {
  private var view nint
  private var workspace nint
  private var available bool
  private var nextRefresh int64
  private var options MacOSBackdropOptions
  private var configured bool

  internal init(window nint, width int32, height int32) {
    let content = window != nint(0) ? ObjC.M(window, "contentView") : nint(0)
    if content == nint(0) { return }
    view = ObjC.AllocInit("NSVisualEffectView")
    if view == nint(0) { return }
    ObjC.SetRect(view, "setFrame:", MacRect(Width: float64(width), Height: float64(height)))
    ObjC.M(view, "setAutoresizingMask:", nint(18))
    ObjC.M(view, "setBlendingMode:", nint(0))
    ObjC.M(content, "addSubview:positioned:relativeTo:", view, nint(-1), nint(0))
    workspace = ObjC.CM("NSWorkspace", "sharedWorkspace")
  }

  internal func Configure(value MacOSBackdropOptions) {
    if view == nint(0) || (configured && options == value) { return }
    let mat = value.Material == MacOSBackdropMaterial.UnderWindowBackground ? 21 : int32(value.Material)
    ObjC.M(view, "setMaterial:", nint(mat))
    ObjC.M(view, "setState:", nint(value.State))
    ObjC.SetB(view, "setEmphasized:", value.Emphasized)
    options = value
    configured = true
  }

  public func Refresh() bool {
    if view == nint(0) { return false }
    let now = Stopwatch.GetTimestamp()
    if now < nextRefresh { return available }
    nextRefresh = now + Stopwatch.Frequency
    available = workspace != nint(0)
      && !ObjC.B(workspace, "accessibilityDisplayShouldReduceTransparency")
      && !ObjC.B(workspace, "accessibilityDisplayShouldIncreaseContrast")
    ObjC.M(view, "setHidden:", available ? nint(0) : nint(1))
    return available
  }

  public func Dispose() {
    if view == nint(0) { return }
    ObjC.M(view, "removeFromSuperview")
    ObjC.ZeroRel(ref view)
    available = false
  }

  shared {
    internal func Tx(body Action, flush bool = false) {
      let cls = ObjC.Cls("CATransaction")
      ObjC.M(cls, "begin")
      ObjC.SetB(cls, "setDisableActions:", true)
      body()
      ObjC.M(cls, "commit")
      if flush { ObjC.M(cls, "flush") }
    }

    internal func SetFrameTheme(w nint, theme SystemTheme) {
      if w == nint(0) { return }
      let app = theme == SystemTheme.Unknown ? nint(0) : ObjC.CMS("NSAppearance",
        "appearanceNamed:", theme == SystemTheme.Dark ? "NSAppearanceNameDarkAqua" : "NSAppearanceNameAqua")
      ObjC.M(w, "setAppearance:", app)
    }

    internal func SetContentUnderTitlebar(w nint, enabled bool) {
      if w == nint(0) { return }
      if !IsFullscreenOrTransitioning(w) {
        let s = ObjC.M(w, "styleMask")
        ObjC.M(w, "setStyleMask:", enabled ? s | nint(32768) : s & ~nint(32768))
      }
      ObjC.SetB(w, "setTitlebarAppearsTransparent:", enabled)
      ObjC.M(w, "setTitleVisibility:", enabled ? nint(1) : nint(0))
    }

    internal func HasFullSizeContent(w nint) bool -> (ObjC.M(w, "styleMask") & nint(32768)) != nint(0)
    internal func HasFullscreenStyle(w nint) bool ->
      w != nint(0) && (ObjC.M(w, "styleMask") & nint(16384)) != nint(0)

    internal func IsFullscreenTransitioning(w nint) bool {
      let l = Listener(w)
      return l != nint(0) && ObjC.B(l, "isInFullscreenSpaceTransition")
    }

    internal func IsFullscreenOrTransitioning(w nint) bool {
      if HasFullscreenStyle(w) { return true }
      let l = Listener(w)
      return l != nint(0)
        && (ObjC.B(l, "isInFullscreenSpaceTransition") || ObjC.B(l, "isInFullscreenSpace"))
    }

    private func Listener(w nint) nint {
      if w == nint(0) { return nint(0) }
      let resp = ObjC.Sel("respondsToSelector:")
      let sel = ObjC.Sel("isInFullscreenSpaceTransition")
      for c in []nint{ ObjC.M(w, "delegate"), ObjC.M(w, "nextResponder") } {
        if c != nint(0) && ObjC.BoolRaw(c, resp, sel) != 0 { return c }
      }
      return nint(0)
    }

    internal func ContentBounds(w nint, pixels bool = false) MacRect {
      let b = ObjC.Rect(ObjC.M(w, "contentView"), "bounds")
      if !pixels { return b }
      let s = ObjC.D(w, "backingScaleFactor")
      return MacRect(b.X, b.Y, b.Width * s, b.Height * s)
    }

    internal func ControlsRect(w nint) ElementRect? {
      let content = w != nint(0) && !HasFullscreenStyle(w) ? ObjC.M(w, "contentView") : nint(0)
      if content == nint(0) { return nil }
      let bounds = ObjC.Rect(content, "bounds")
      let layout = ObjC.Rect(w, "contentLayoutRect")
      let conv = ObjC.Sel("convertPoint:toView:")
      let flipped = ObjC.B(content, "isFlipped")
      var left = Double.PositiveInfinity
      var right = 0.0
      var height = bounds.Height - layout.Y - layout.Height
      for i in 0 ... 3 {
        let btn = ObjC.M(w, "standardWindowButton:", nint(i))
        if btn == nint(0) || ObjC.B(btn, "isHiddenOrHasHiddenAncestor") { continue }
        let r = ObjC.Rect(btn, "frame")
        let p = ObjC.M(btn, "superview")
        let a = ObjC.ConvPt(p, conv, MacPt(r.X, r.Y), content)
        let b = ObjC.ConvPt(p, conv, MacPt(r.X + r.Width, r.Y + r.Height), content)
        left = Math.Min(left, Math.Min(a.X, b.X))
        right = Math.Max(right, Math.Max(a.X, b.X))
        height = Math.Max(height, flipped ? Math.Max(a.Y, b.Y) : bounds.Height - Math.Min(a.Y, b.Y))
      }
      return Double.IsPositiveInfinity(left) ? nil
        : ElementRect{ X: left, Width: right - left, Height: height }
    }
  }
}

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate WlGlobal(d nint, r nint, n uint32, iface nint, v uint32);
@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate WlRemove(d nint, r nint, n uint32);
@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate WlCaps(data nint, manager nint, flags uint32);

@StructLayout(LayoutKind.Sequential)
internal data struct WlIface(Name nint, Version int32, MethodCount int32, Methods nint,
  EventCount int32 = 0, Events nint = default(nint)) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WlMsg(Name nint, Signature nint, Types nint) { }

@StructLayout(LayoutKind.Sequential)
internal data struct PollFd(Descriptor int32, Events int16, Returned int16 = int16(0)) { }

internal unsafe class WaylandBackdrop : NativeBackdrop {
  private let display nint
  private let surface nint
  private let allocs List[nint] = List[nint]()
  private let onGlobal WlGlobal
  private let onRemove WlRemove
  private let onCaps WlCaps
  private var queue nint
  private var registry nint
  private var compositor nint
  private var manager nint
  private var effect nint
  private var mgrIface nint
  private var effIface nint
  private var mgrName uint32
  private var canBlur bool
  private var disposed bool
  private var options WaylandBackdropOptions
  private var configured bool
  private var surfW int32
  private var surfH int32

  internal init(display nint, surface nint) {
    this.display = display
    this.surface = surface
    onGlobal = Global
    onRemove = (_, _, n) -> {
      if n == mgrName {
        mgrName = 0u
        canBlur = false
      }
    }
    onCaps = (_, _, f) -> { canBlur = (f & 1u) != 0u }
    if display == nint(0) || surface == nint(0) { return }
    try { Initialize() }
    catch {
      Dispose()
      rethrow
    }
  }

  private func Initialize() {
    effIface = DefIface(allocs, "ext_background_effect_surface_v1", [](string, string, nint){
      ("destroy", "", nint(0)),
      ("set_blur_region", "?o", AllocPtrs(allocs, Export("wl_region_interface"))),
    })
    mgrIface = DefIface(allocs, "ext_background_effect_manager_v1", [](string, string, nint){
      ("destroy", "", nint(0)),
      ("get_background_effect", "no", AllocPtrs(allocs, effIface, Export("wl_surface_interface"))),
    }, [](string, string, nint){ ("capabilities", "u", nint(0)) })
    if !BindRegistry(display, allocs, onGlobal, onRemove, out queue, out registry)
      || manager == nint(0) || compositor == nint(0)
      || wl_display_roundtrip_queue(display, queue) < 0 { return }
    let a = []nint{ nint(0), surface }
    fixed p *nint = a { effect = Construct(manager, 1u, p, effIface, 1u) }
  }

  internal func Resize(w int32, h int32) { if configured { Configure(options, w, h) } }

  internal func Configure(value WaylandBackdropOptions, w int32, h int32) {
    if effect == nint(0) || disposed
      || (configured && options == value && surfW == w && surfH == h) { return }
    var arg = nint(0)
    let region = Construct(compositor, 1u, &arg, Export("wl_region_interface"), 1u)
    if region == nint(0) { return }
    var x = 0
    var y = 0
    var r = Math.Max(0, w)
    var b = Math.Max(0, h)
    if let bounds = value.Region {
      x = Math.Min(r, int32(Math.Floor(bounds.X)))
      y = Math.Min(b, int32(Math.Floor(bounds.Y)))
      r = bounds.Width == 0 ? x : Math.Min(r, int32(Math.Ceiling(bounds.X + bounds.Width)))
      b = bounds.Height == 0 ? y : Math.Min(b, int32(Math.Ceiling(bounds.Y + bounds.Height)))
    }
    let rad = Math.Min(value.CornerRadius, float64(Math.Min(r - x, b - y)) * 0.5)
    let rows = int32(Math.Ceiling(rad))
    AddRect(region, x, y + rows, r - x, b - y - rows * 2)
    for row in 0 ... rows {
      let d = Math.Max(0.0, rad - float64(row))
      let ins = int32(Math.Ceiling(rad - Math.Sqrt(rad * rad - d * d)))
      AddRect(region, x + ins, y + row, r - x - ins * 2, 1)
      AddRect(region, x + ins, b - row - 1, r - x - ins * 2, 1)
    }
    Send(effect, 1u, region)
    DestroyReq(region)
    wl_display_flush(display)
    options = value
    surfW = w
    surfH = h
    configured = true
  }

  private func AddRect(region nint, x int32, y int32, w int32, h int32) {
    if w > 0 && h > 0 { Send(region, 1u, nint(x), nint(y), nint(w), nint(h)) }
  }

  public func Refresh() bool ->
    !disposed && queue != nint(0) && wl_display_dispatch_queue_pending(display, queue) >= 0
      && configured && effect != nint(0) && mgrName != 0u && canBlur

  public func Dispose() {
    if disposed { return }
    disposed = true
    DestroyReq(effect)
    DestroyReq(manager)
    Cleanup(queue, allocs, compositor, registry)
    GC.KeepAlive(onGlobal)
    GC.KeepAlive(onRemove)
    GC.KeepAlive(onCaps)
  }

  private func Global(data nint, reg nint, name uint32, iface nint, version uint32) {
    let text = Marshal.PtrToStringUTF8(iface)
    if text == "wl_compositor" && compositor == nint(0) {
      compositor = BindGlobal(reg, name, iface, Export("wl_compositor_interface"))
    } else if text == "ext_background_effect_manager_v1" && manager == nint(0) {
      manager = BindGlobal(reg, name, iface, mgrIface)
      if manager == nint(0) { return }
      mgrName = name
      wl_proxy_add_listener(manager, AllocPtrs(allocs, Marshal.GetFunctionPointerForDelegate(onCaps)), nint(0))
    }
  }

  shared {
    private const Wl string = "libwayland-client.so.0"
    private let noopRemove WlRemove = (_, _, _) -> {}
    private var lib nint

    internal func Export(name string) nint {
      if lib == nint(0) { lib = NativeLibrary.Load(Wl) }
      return NativeLibrary.GetExport(lib, name)
    }

    internal func Send(p nint, op uint32, args ...nint) { fixed a *nint = args { MarshalArgs(p, op, a) } }

    internal func BindRegistry(display nint, allocs List[nint], onG WlGlobal,
      onR WlRemove?, out q nint, out reg nint) bool {
      q = wl_display_create_queue(display)
      reg = nint(0)
      if q != nint(0) {
        let w = wl_proxy_create_wrapper(display)
        if w != nint(0) {
          try {
            wl_proxy_set_queue(w, q)
            var arg = nint(0)
            reg = Construct(w, 1u, &arg, Export("wl_registry_interface"), 1u)
          } finally { wl_proxy_wrapper_destroy(w) }
        }
      }
      if reg == nint(0) { return false }
      let l = AllocPtrs(allocs, Marshal.GetFunctionPointerForDelegate(onG), Marshal.GetFunctionPointerForDelegate(onR ?? noopRemove))
      return wl_proxy_add_listener(reg, l, nint(0)) == 0 && wl_display_roundtrip_queue(display, q) >= 0
    }

    internal func BindGlobal(reg nint, name uint32, ifaceName nint, iface nint) nint {
      let a = []nint{ nint(name), ifaceName, nint(1), nint(0) }
      fixed p *nint = a { return Construct(reg, 0u, p, iface, 1u) }
    }

    internal func DestroyReq(p nint, op uint32 = 0u) {
      if p == nint(0) { return }
      MarshalArgs(p, op, nil)
      wl_proxy_destroy(p)
    }

    internal func Cleanup(queue nint, allocs List[nint], proxies ...nint) {
      for p in proxies { if p != nint(0) { wl_proxy_destroy(p) } }
      if queue != nint(0) { wl_event_queue_destroy(queue) }
      for p in allocs { Marshal.FreeHGlobal(p) }
      allocs.Clear()
    }

    internal func Alloc(a List[nint], sz int32) nint {
      let p = Marshal.AllocHGlobal(sz)
      a.Add(p)
      return p
    }

    internal func AllocPtrs(a List[nint], vals ...nint) nint {
      let p = Alloc(a, IntPtr.Size * vals.Length)
      let dst = *nint(p)
      for i in 0 ... vals.Length { dst[i] = vals[i] }
      return p
    }

    internal func Utf8(a List[nint], s string) nint {
      let b = Encoding.UTF8.GetBytes(s)
      let p = Alloc(a, b.Length + 1)
      if b.Length > 0 { Marshal.Copy(b, 0, p, b.Length) }
      Marshal.WriteByte(p, b.Length, uint8(0))
      return p
    }

    private func AllocMsgs(a List[nint], msgs [](string, string, nint)) nint {
      if msgs.Length == 0 { return nint(0) }
      let sz = Marshal.SizeOf[WlMsg]()
      let ptr = Alloc(a, sz * msgs.Length)
      for i in 0 ... msgs.Length {
        let m = msgs[i]
        Marshal.StructureToPtr[WlMsg](
          WlMsg(Utf8(a, m.Item1), Utf8(a, m.Item2), m.Item3), ptr + nint(i * sz), false)
      }
      return ptr
    }

    internal func DefIface(a List[nint], name string, methods [](string, string, nint),
      events []?(string, string, nint) = nil) nint {
      let evs = events ?? Array.Empty[(string, string, nint)]()
      let ptr = Alloc(a, Marshal.SizeOf[WlIface]())
      Marshal.StructureToPtr[WlIface](WlIface(
        Utf8(a, name), 1, methods.Length, AllocMsgs(a, methods), evs.Length, AllocMsgs(a, evs)), ptr, false)
      return ptr
    }

    @DllImport("libwayland-client.so.0") internal func wl_display_create_queue(d nint) nint;
    @DllImport("libwayland-client.so.0") internal func wl_event_queue_destroy(q nint);
    @DllImport("libwayland-client.so.0") internal func wl_proxy_create_wrapper(p nint) nint;
    @DllImport("libwayland-client.so.0") internal func wl_proxy_wrapper_destroy(p nint);
    @DllImport("libwayland-client.so.0") internal func wl_proxy_set_queue(p nint, q nint);
    @DllImport("libwayland-client.so.0") internal func wl_proxy_add_listener(p nint, l nint, d nint) int32;
    @DllImport("libwayland-client.so.0", EntryPoint: "wl_proxy_marshal_array_constructor_versioned")
    internal func Construct(p nint, op uint32, a *nint, i nint, v uint32) nint;
    @DllImport("libwayland-client.so.0", EntryPoint: "wl_proxy_marshal_array")
    internal func MarshalArgs(p nint, op uint32, a *nint);
    @DllImport("libwayland-client.so.0") internal func wl_proxy_destroy(p nint);
    @DllImport("libwayland-client.so.0") internal func wl_proxy_get_version(p nint) uint32;
    @DllImport("libwayland-client.so.0") internal func wl_display_roundtrip_queue(d nint, q nint) int32;
    @DllImport("libwayland-client.so.0")
    internal func wl_display_dispatch_queue_pending(d nint, q nint) int32;
    @DllImport("libwayland-client.so.0") internal func wl_display_flush(d nint) int32;
    @DllImport("libwayland-client.so.0") internal func wl_display_get_error(d nint) int32;
  }
}

internal unsafe sealed class WaylandActivation {
  private let display nint
  private let allocs List[nint] = List[nint]()
  private let onGlobal WlGlobal
  private var manager nint
  private var mgrIface nint

  private init(display nint) {
    this.display = display
    onGlobal = (_, r, n, i, _) -> {
      if manager == nint(0) && Marshal.PtrToStringUTF8(i) == "xdg_activation_v1" {
        manager = WaylandBackdrop.BindGlobal(r, n, i, mgrIface)
      }
    }
  }

  private func Run(surface nint, token string) bool {
    var queue nint
    var reg nint
    try {
      mgrIface = WaylandBackdrop.DefIface(allocs, "xdg_activation_v1", [](string, string, nint){
        ("destroy", "", nint(0)),
        ("get_activation_token", "n", WaylandBackdrop.AllocPtrs(allocs, nint(0))),
        ("activate", "so", WaylandBackdrop.AllocPtrs(allocs, nint(0),
          WaylandBackdrop.Export("wl_surface_interface"))),
      })
      if !WaylandBackdrop.BindRegistry(display, allocs, onGlobal, nil, out queue, out reg)
        || manager == nint(0) { return false }
      WaylandBackdrop.Send(manager, 2u, WaylandBackdrop.Utf8(allocs, token), surface)
      WaylandBackdrop.wl_display_flush(display)
      return true
    } catch (e Exception) when (e is DllNotFoundException || e is EntryPointNotFoundException) {
      return false
    } finally {
      WaylandBackdrop.DestroyReq(manager)
      WaylandBackdrop.Cleanup(queue, allocs, reg)
      GC.KeepAlive(onGlobal)
    }
  }

  shared {
    internal func Activate(display nint, surface nint, token string) bool ->
      display != nint(0) && surface != nint(0) && token.Length > 0
        && WaylandActivation(display).Run(surface, token)
  }
}

internal unsafe shared class WaylandTransferPipe {
  @DllImport("libc", EntryPoint: "read", SetLastError: true)
  private func ReadNative(fd int32, b nint, l nuint) nint;
  @DllImport("libc", EntryPoint: "write", SetLastError: true)
  private func WriteNative(fd int32, b nint, l nuint) nint;
  @DllImport("libc", EntryPoint: "poll", SetLastError: true)
  private func Poll(fds nint, c nuint, ms int32) int32;

  private func RetryOrThrow(fd int32, ev int16, op string, cancel CancellationToken) {
    let err = Marshal.GetLastPInvokeError()
    if err == 4 { return }
    if err != 11 { throw IOException("Native pipe " + op + " failed: " + err.ToString()) }
    var st = PollFd(fd, ev)
    if Poll(nint(&st), nuint(1), 50) < 0 && Marshal.GetLastPInvokeError() != 4 {
      throw IOException("Native pipe wait failed")
    }
    cancel.ThrowIfCancellationRequested()
  }

  internal func Read(fd int32, buf nint, len int32, cancel CancellationToken) int32 {
    while true {
      cancel.ThrowIfCancellationRequested()
      let n = ReadNative(fd, buf, nuint(len))
      if n >= nint(0) { return int32(n) }
      RetryOrThrow(fd, int16(1), "read", cancel)
    }
  }

  internal func Write(fd int32, buf nint, len int32, cancel CancellationToken) {
    var off = 0
    while off < len {
      cancel.ThrowIfCancellationRequested()
      let n = WriteNative(fd, buf + nint(off), nuint(len - off))
      if n > nint(0) { off += int32(n) }
      else if n == nint(0) { throw IOException("Native pipe write made no progress") }
      else { RetryOrThrow(fd, int16(4), "write", cancel) }
    }
  }
}

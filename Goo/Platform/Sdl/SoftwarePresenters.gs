package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Sequential)
internal data struct WinLayeredFrame(Size uint32, DestDc nint, Dest nint, Extent nint, SrcDc nint,
  Src nint, ColorKey uint32, Blend nint, Flags uint32, Dirty nint) { }

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate WlRelease(data nint, proxy nint);

internal unsafe shared class SwPixels {
  internal func ReqGfx(v nint, m string) nint -> v != nint(0) ? v : throw GraphicsUnavailableException(m)

  internal func AdvanceStale(stale []VulkanDamageRegion, active []nint, idx int32, d VulkanDamageRegion) {
    stale[idx] = VulkanDamageRegion{}
    for i in 0 ... stale.Length {
      if i != idx && active[i] != nint(0) { stale[i] = unionSoftwareDamage(stale[i], d) }
    }
  }

  internal func Copy(dst nint, stride int32, dx int32, dy int32, px ReadOnlySpan[uint32],
    w int32, r VulkanDamageRegion, opaque bool = false) {
    fixed src *uint32 = px {
      if !opaque && dx == 0 && dy == 0 && stride == w * 4 && r.Width == w {
        let n = int64(r.Height) * w * 4
        let off = r.Y * w
        Buffer.MemoryCopy(*void(src + off), *void(dst + nint(off * 4)), n, n)
        return
      }
      let rowBytes = int64(r.Width) * 4
      for row in r.Y ... r.Bottom {
        let sRow = src + row * w + r.X
        let dRow = *uint32(dst + nint((dy + row) * stride + (dx + r.X) * 4))
        if opaque { for col in 0 ... r.Width { dRow[col] = sRow[col] | 0xFF000000u } }
        else { Buffer.MemoryCopy(*void(sRow), *void(dRow), rowBytes, rowBytes) }
      }
    }
  }
}

/// Shows opaque pixels through GDI and premultiplied alpha through a layered Win32 window.
internal unsafe sealed class WindowsSoftwarePresenter : SoftwarePresenter {
  private let window nint
  private let expose Action
  private let handle GCHandle
  private let powerNotif nint
  private let sessionNotif bool
  private var memDc nint
  private var bmp nint
  private var origBmp nint
  private var mapped nint
  private var bmpW int32
  private var bmpH int32
  private var resetSurface bool
  private var disposed bool

  internal init(hwnd nint, transparent bool, expose Action) {
    window = hwnd
    this.expose = expose
    SupportsPerPixelAlpha = transparent
    if transparent {
      WindowsBackdrop.SetFlag(hwnd, 3, false)
      let st = GetExtendedStyle(hwnd)
      if (st & 0x200000L) != 0L {
        throw PlatformNotSupportedException("Layered presentation requires a Win32 redirection surface")
      }
      if (st & 0x80000L) != 0L { SetExtStyle(hwnd, st & ~0x80000L) }
      SetExtStyle(hwnd, st | 0x80000L)
    }
    handle = GCHandle.Alloc(this)
    if WinApi.Sub(window, nint(&OnMsg), SubId, nuint(GCHandle.ToIntPtr(handle))) == 0 {
      handle.Free()
      throw InvalidOperationException("Cannot attach Win32 presentation notifications")
    }
    sessionNotif = WTSRegisterSessionNotification(window, 0u) != 0
    var g = DisplayStatusGuid
    powerNotif = RegisterPowerSettingNotification(window, ref g, 0u)
  }

  public prop SupportsPerPixelAlpha bool { get; }

  public func Present(pixels ReadOnlySpan[uint32], width int32, height int32,
    damage VulkanDamageRegion) bool {
    if WindowsBackdrop.GetClientRect(window, out var c) == 0
      || c.Right != width || c.Bottom != height { return false }
    if SupportsPerPixelAlpha { return PresentLayered(pixels, width, height, damage) }
    let dc = WindowsBackdrop.GetDC(window)
    if dc == nint(0) { return false }
    try {
      var hdr = WinApi.BmpHdr(width, damage.Height)
      return SetDIBitsToDevice(dc, damage.X, damage.Y, uint32(damage.Width), uint32(damage.Height),
        damage.X, 0, 0u, uint32(damage.Height), in pixels[damage.Y * width], in hdr, 0u) != 0
    } finally { WindowsBackdrop.ReleaseDC(window, dc) }
  }

  private func PresentLayered(pixels ReadOnlySpan[uint32], w int32, h int32,
    damage VulkanDamageRegion) bool {
    var orig = WinPt()
    if WindowsBackdrop.GetWindowRect(window, out var outer) == 0
      || WinApi.ClientToScreen(window, ref orig) == 0 { return false }
    let ex = outer.Right - outer.Left
    let ey = outer.Bottom - outer.Top
    let left = orig.X - outer.Left
    let top = orig.Y - outer.Top
    if left < 0 || top < 0 || w > ex - left || h > ey - top { return false }
    let recreated = resetSurface || memDc == nint(0) || ex != bmpW || ey != bmpH
    if !EnsureBitmap(ex, ey) { return false }
    let nativeFrame = left != 0 || top != 0 || w != ex || h != ey
    if nativeFrame {
      NativeMemory.Clear(*void(mapped), nuint(ex * ey * 4))
      WindowsBackdrop.DefWindowProc(window, 0x0317u, nuint(memDc), nint(2))
      GdiFlush()
      let p = *int32(mapped)
      for row in 0 ... ey {
        let rs = row * ex
        let inside = row >= top && row < top + h
        for col in 0 ... (inside ? left : ex) { p[rs + col] |= Int32.MinValue }
        if inside { for col in (left + w) ... ex { p[rs + col] |= Int32.MinValue } }
      }
    }
    let copy = nativeFrame || recreated ? VulkanDamageRegion{ Width: w, Height: h } : damage
    SwPixels.Copy(mapped, ex * 4, left, top, pixels, w, copy)
    let vals = []int32{ ex, ey, 0, 0, int32(0x01FF0000u), 0, copy.X, copy.Y, copy.Right, copy.Bottom }
    fixed s *int32 = vals {
      let b = nint(s)
      var frame = WinLayeredFrame(uint32(Marshal.SizeOf[WinLayeredFrame]()), nint(0), nint(0),
        b, memDc, b + nint(8), 0u, b + nint(16), 10u, nativeFrame || recreated ? nint(0) : b + nint(24))
      return UpdateLayeredWindowIndirect(window, in frame) != 0
    }
  }

  private func EnsureBitmap(w int32, h int32) bool {
    if !resetSurface && memDc != nint(0) && w == bmpW && h == bmpH { return true }
    ReleaseBitmap()
    resetSurface = false
    if int64(w) * h > Array.MaxLength / 4 { return false }
    memDc = CreateCompatibleDC(nint(0))
    if memDc == nint(0) { return false }
    var hdr = WinApi.BmpHdr(w, h)
    bmp = WinApi.CreateDIBSection(memDc, in hdr, 0u, out mapped, nint(0), 0u)
    if bmp != nint(0) { origBmp = SelectObject(memDc, bmp) }
    if origBmp == nint(0) || origBmp == nint(-1) {
      ReleaseBitmap()
      return false
    }
    bmpW = w
    bmpH = h
    return true
  }

  private func ReleaseBitmap() {
    if origBmp != nint(0) && origBmp != nint(-1) { SelectObject(memDc, origBmp) }
    if bmp != nint(0) { WinApi.DeleteObject(bmp) }
    if memDc != nint(0) { DeleteDC(memDc) }
    origBmp = nint(0)
    bmp = nint(0)
    memDc = nint(0)
    mapped = nint(0)
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    WinApi.Unsub(window, nint(&OnMsg), SubId)
    if handle.IsAllocated { handle.Free() }
    if sessionNotif { WTSUnRegisterSessionNotification(window) }
    if powerNotif != nint(0) { UnregisterPowerSettingNotification(powerNotif) }
    ReleaseBitmap()
  }

  shared {
    private let SubId nuint = nuint(0x474F53u)
    private let DisplayStatusGuid Guid = Guid("2b84c20e-ad23-4ddf-93db-05ffbd7efca5")
    internal func GetExtendedStyle(hwnd nint) int64 -> int64(WinApi.GetLong(hwnd, -20))
    internal func HasRedirection(hwnd nint, transparent bool) bool ->
      hwnd != nint(0) && (GetExtendedStyle(hwnd) & (0x200000L | (transparent ? 0L : 0x80000L))) == 0L

    @UnmanagedCallersOnly(CallConvs: []Type{typeof(CallConvStdcall)})
    private func OnMsg(hwnd nint, msg uint32, wp nuint, lp nint, id nuint, data nuint) nint {
      let res = WinApi.DefSub(hwnd, msg, wp, lp)
      try {
        if let self = GCHandle.FromIntPtr(nint(data)).Target as WindowsSoftwarePresenter? {
          let sess = msg == 0x02B1u && (wp == nuint(1) || wp == nuint(3) || wp == nuint(8))
          let pwr = msg == 0x0218u && (wp == nuint(18) || wp == nuint(0x8013u) && lp != nint(0)
            && Marshal.PtrToStructure[Guid](lp) == DisplayStatusGuid && (*int32(lp))[5] != 0)
          if msg == 0x007Eu || sess || pwr {
            self.resetSurface = true
            self.expose()
          } else if msg == 0x0086u && self.SupportsPerPixelAlpha { self.expose() }
        }
      } catch (_ Exception) { }
      return res
    }

    private func SetExtStyle(hwnd nint, style int64) {
      if WinApi.SetLong(hwnd, -20, nint(style)) == nint(0) && Marshal.GetLastPInvokeError() != 0
        || (GetExtendedStyle(hwnd) & 0x80000L) != (style & 0x80000L) {
        throw InvalidOperationException("Cannot enable per-pixel alpha on the Win32 window")
      }
    }

    @DllImport("user32.dll", SetLastError: true)
    private func UpdateLayeredWindowIndirect(w nint, in f WinLayeredFrame) int32;
    @DllImport("user32.dll")
    private func RegisterPowerSettingNotification(w nint, ref g Guid, f uint32) nint;
    @DllImport("user32.dll") private func UnregisterPowerSettingNotification(n nint) int32;
    @DllImport("wtsapi32.dll") private func WTSRegisterSessionNotification(w nint, f uint32) int32;
    @DllImport("wtsapi32.dll") private func WTSUnRegisterSessionNotification(w nint) int32;
    @DllImport("gdi32.dll") private func CreateCompatibleDC(dc nint) nint;
    @DllImport("gdi32.dll") private func SelectObject(dc nint, v nint) nint;
    @DllImport("gdi32.dll") private func DeleteDC(dc nint) int32;
    @DllImport("gdi32.dll") private func GdiFlush() int32;
    @DllImport("gdi32.dll")
    private func SetDIBitsToDevice(dc nint, x int32, y int32, w uint32, h uint32, sx int32, sy int32,
      s0 uint32, lines uint32, in bits uint32, in hdr WinBmpHdr, u uint32) int32;
  }
}

/// Shows CPU-rendered pixels in a Cocoa NSWindow via a CALayer backed by a 3-slot BGRA IOSurface ring.
internal sealed class MacSoftwarePresenter : SoftwarePresenter {
  private let window nint
  private let surfaces []nint = [3]nint
  private let stale []VulkanDamageRegion = [3]VulkanDamageRegion
  private var layer nint
  private var surfW int32
  private var surfH int32
  private var disposed bool

  internal init(nsWindow nint, transparent bool) {
    window = SwPixels.ReqGfx(nsWindow, "macOS software presentation requires a Cocoa NSWindow")
    SupportsPerPixelAlpha = transparent
    EnsureFrameworks()
    let cv = SwPixels.ReqGfx(ObjC.M(window, "contentView"),
      "macOS software presentation requires a Cocoa contentView")
    let mv = ObjC.M(cv, "viewWithTag:", nint(255))
    if mv != nint(0) && mv != cv { ObjC.M(mv, "removeFromSuperview") }
    ObjC.SetB(cv, "setWantsLayer:", true)
    let root = SwPixels.ReqGfx(ObjC.M(cv, "layer"), "Requires a layer-backed contentView")
    layer = SwPixels.ReqGfx(ObjC.AllocInit("CALayer"), "Cannot allocate QuartzCore CALayer")
    MacBackdrop.Tx(() -> {
      ObjC.SetRect(layer, "setFrame:", ObjC.Rect(root, "bounds"))
      ObjC.M(layer, "setAutoresizingMask:", nint(18))
      ObjC.SetD(layer, "setZPosition:", 1000.0)
      ObjC.SetB(layer, "setOpaque:", !transparent)
      ObjC.M(root, "addSublayer:", layer)
    })
  }

  public prop SupportsPerPixelAlpha bool { get; }

  public func Present(pixels ReadOnlySpan[uint32], width int32, height int32,
    damage VulkanDamageRegion) bool {
    if disposed || layer == nint(0) || width <= 0 || height <= 0 { return false }
    if surfW != width || surfH != height {
      ReleaseSurfaces()
      surfW = width
      surfH = height
    }
    var idx = -1
    for i in 0 ... 3 {
      if surfaces[i] == nint(0) || IOSurfaceIsInUse(surfaces[i]) == 0 {
        idx = i
        break
      }
    }
    if idx < 0 { return false }
    if surfaces[idx] == nint(0) {
      let s = CreateSurface(width, height)
      if s == nint(0) { return false }
      surfaces[idx] = s
      stale[idx] = VulkanDamageRegion{ Width: width, Height: height }
    }
    let surf = surfaces[idx]
    if IOSurfaceLock(surf, 0u, nint(0)) != 0 { return false }
    try {
      let addr = IOSurfaceGetBaseAddress(surf)
      let stride = int32(IOSurfaceGetBytesPerRow(surf))
      if addr == nint(0) || stride < width * 4 { return false }
      SwPixels.Copy(addr, stride, 0, 0, pixels, width,
        unionSoftwareDamage(stale[idx], damage), !SupportsPerPixelAlpha)
    } finally { IOSurfaceUnlock(surf, 0u, nint(0)) }
    SwPixels.AdvanceStale(stale, surfaces, idx, damage)
    let cv = ObjC.M(window, "contentView")
    let root = cv != nint(0) ? ObjC.M(cv, "layer") : nint(0)
    let rawScale = ObjC.D(window, "backingScaleFactor")
    MacBackdrop.Tx(() -> {
      if root != nint(0) { ObjC.SetRect(layer, "setFrame:", ObjC.Rect(root, "bounds")) }
      ObjC.SetD(layer, "setContentsScale:", rawScale <= 0.0 ? 1.0 : rawScale)
      ObjC.M(layer, "setContents:", surf)
    }, true)
    return true
  }

  private func ReleaseSurfaces() {
    if layer != nint(0) { MacBackdrop.Tx(() -> { ObjC.M(layer, "setContents:", nint(0)) }) }
    for i in 0 ... 3 {
      if surfaces[i] == nint(0) { continue }
      ObjC.CFRelease(surfaces[i])
      surfaces[i] = nint(0)
      stale[i] = VulkanDamageRegion{}
    }
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    ReleaseSurfaces()
    if layer != nint(0) {
      ObjC.M(layer, "removeFromSuperlayer")
      ObjC.ZeroRel(ref layer)
    }
  }

  shared {
    private const IO string = "/System/Library/Frameworks/IOSurface.framework/IOSurface"
    private var loaded bool
    private var cfKeys nint
    private var cfVals nint
    private let keys []nint = [6]nint

    private func EnsureFrameworks() {
      if loaded { return }
      NativeLibrary.Load("/System/Library/Frameworks/QuartzCore.framework/QuartzCore")
      let cf = NativeLibrary.Load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
      let io = NativeLibrary.Load(IO)
      cfKeys = NativeLibrary.GetExport(cf, "kCFTypeDictionaryKeyCallBacks")
      cfVals = NativeLibrary.GetExport(cf, "kCFTypeDictionaryValueCallBacks")
      let names = []string{ "kIOSurfaceWidth", "kIOSurfaceHeight", "kIOSurfaceBytesPerElement",
        "kIOSurfaceBytesPerRow", "kIOSurfaceAllocSize", "kIOSurfacePixelFormat" }
      for i in 0 ... 6 { keys[i] = Marshal.ReadIntPtr(NativeLibrary.GetExport(io, names[i])) }
      loaded = true
    }

    private func CreateSurface(w int32, h int32) nint {
      let bpr = (w * 4 + 63) & ~63
      let vals = []int32{ w, h, 4, bpr, checked(bpr * h), 0x42475241 }
      let dict = ObjC.CFDictionaryCreateMutable(nint(0), nint(6), cfKeys, cfVals)
      if dict == nint(0) { return nint(0) }
      try {
        for i in 0 ... 6 {
          var v = vals[i]
          let num = ObjC.CFNumberCreate(nint(0), 3, in v)
          if num == nint(0) { continue }
          try { ObjC.CFDictionarySetValue(dict, keys[i], num) } finally { ObjC.CFRelease(num) }
        }
        return IOSurfaceCreate(dict)
      } finally { ObjC.CFRelease(dict) }
    }

    @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
    private func IOSurfaceCreate(p nint) nint;
    @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
    private func IOSurfaceIsInUse(s nint) uint8;
    @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
    private func IOSurfaceLock(s nint, o uint32, seed nint) int32;
    @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
    private func IOSurfaceUnlock(s nint, o uint32, seed nint) int32;
    @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
    private func IOSurfaceGetBaseAddress(s nint) nint;
    @DllImport("/System/Library/Frameworks/IOSurface.framework/IOSurface")
    private func IOSurfaceGetBytesPerRow(s nint) nint;
  }
}

internal unsafe sealed class WaylandSoftwarePresenter : SoftwarePresenter {
  private let host SdlHost
  private let display nint
  private let surface nint
  private let allocs List[nint] = List[nint]()
  private let proxies []nint = [3]nint
  private let mems []nint = [3]nint
  private let busy []bool = [3]bool
  private let stale []VulkanDamageRegion = [3]VulkanDamageRegion
  private let onGlobal WlGlobal
  private let onRelease WlRelease
  private var queue nint
  private var registry nint
  private var shm nint
  private var relListener nint
  private var width int32
  private var height int32
  private var byteSize int32
  private var disposed bool

  internal init(host SdlHost, display nint, surface nint) {
    this.host = host
    this.display = display
    this.surface = surface
    onGlobal = (_, proxy, name, iface, _) -> {
      if shm == nint(0) && Marshal.PtrToStringUTF8(iface) == "wl_shm" {
        shm = WaylandBackdrop.BindGlobal(proxy, name, iface, WaylandBackdrop.Export("wl_shm_interface"))
      }
    }
    onRelease = (_, proxy) -> { for i in 0 ... 3 { if proxies[i] == proxy { busy[i] = false } } }
    var ok = false
    try {
      if display == nint(0) || surface == nint(0) || WaylandBackdrop.wl_proxy_get_version(surface) < 4u {
        throw GraphicsUnavailableException("Wayland software presentation requires damage_buffer v4")
      }
      relListener = WaylandBackdrop.AllocPtrs(allocs, Marshal.GetFunctionPointerForDelegate(onRelease))
      if !WaylandBackdrop.BindRegistry(display, allocs, onGlobal, nil, out queue, out registry)
        || shm == nint(0) { throw GraphicsUnavailableException("Cannot bind Wayland wl_shm") }
      ok = true
    } finally { if !ok { Dispose() } }
  }

  public prop SupportsPerPixelAlpha bool { get -> host.Transparent }

  public func Present(pixels ReadOnlySpan[uint32], width int32, height int32,
    damage VulkanDamageRegion) bool {
    if WaylandBackdrop.wl_display_dispatch_queue_pending(display, queue) < 0 {
      throw InvalidOperationException("Cannot dispatch Wayland buffer events")
    }
    let ver = host.PresentationGeometryVersion()
    let ext = VkExtent2D{ width: uint32(width), height: uint32(height) }
    if !host.PrepareFirstPresent() || !host.IsPresentationFrameReady()
      || !host.WaylandVulkanFrameMatches(ver, ext, verifyPixels: true) { return false }
    if this.width != width || this.height != height {
      DestroyBuffers()
      this.width = width
      this.height = height
      byteSize = checked(width * height * 4)
    }
    var idx = 0
    while idx < 3 && busy[idx] { idx++ }
    if idx == 3 { return false }
    if proxies[idx] == nint(0) { CreateBuffer(idx) }
    var committed = false
    try {
      host.PrepareNativePresent()
      if SupportsPerPixelAlpha { WaylandBackdrop.Send(surface, 4u, nint(0)) }
      let d = unionSoftwareDamage(stale[idx], damage)
      SwPixels.Copy(mems[idx], width * 4, 0, 0, pixels, width, d)
      WaylandBackdrop.Send(surface, 1u, proxies[idx], nint(0), nint(0))
      WaylandBackdrop.Send(surface, 9u, nint(damage.X), nint(damage.Y),
        nint(damage.Width), nint(damage.Height))
      WaylandBackdrop.MarshalArgs(surface, 6u, nil)
      busy[idx] = true
      SwPixels.AdvanceStale(stale, proxies, idx, damage)
      committed = true
    } finally { host.FinishNativePresent(committed) }
    if WaylandBackdrop.wl_display_flush(display) < 0 && WaylandBackdrop.wl_display_get_error(display) != 0 {
      throw InvalidOperationException("Cannot flush the Wayland frame")
    }
    return true
  }

  private func CreateBuffer(idx int32) {
    using let fd = ExternalNativeHandle(nint(MemFd("goo-window-frame", 1u)), false)
    if fd.IsInvalid || Truncate(int32(fd.DangerousGetHandle()), int64(byteSize)) != 0 {
      throw InvalidOperationException("Cannot allocate Wayland frame storage")
    }
    let mem = Map(nint(0), nuint(byteSize), 3, 1, int32(fd.DangerousGetHandle()), 0L)
    if mem == nint(-1) { throw InvalidOperationException("Cannot map Wayland frame storage") }
    var pool nint
    var buf nint
    var ok = false
    try {
      let pa = []nint{ nint(0), fd.DangerousGetHandle(), nint(byteSize) }
      fixed p *nint = pa {
        pool = WaylandBackdrop.Construct(shm, 0u, p, WaylandBackdrop.Export("wl_shm_pool_interface"), 1u)
      }
      if pool == nint(0) { throw InvalidOperationException("Cannot create Wayland shm pool") }
      let ba = []nint{ nint(0), nint(0), nint(width), nint(height), nint(width * 4),
        SupportsPerPixelAlpha ? nint(0) : nint(1) }
      fixed b *nint = ba {
        buf = WaylandBackdrop.Construct(pool, 0u, b, WaylandBackdrop.Export("wl_buffer_interface"), 1u)
      }
      if buf == nint(0) || WaylandBackdrop.wl_proxy_add_listener(buf, relListener, nint(0)) != 0 {
        throw InvalidOperationException("Cannot create Wayland shm buffer")
      }
      proxies[idx] = buf
      mems[idx] = mem
      stale[idx] = VulkanDamageRegion{ Width: width, Height: height }
      ok = true
    } finally {
      WaylandBackdrop.DestroyReq(pool, 1u)
      if !ok {
        WaylandBackdrop.DestroyReq(buf, 0u)
        Unmap(mem, nuint(byteSize))
      }
    }
  }

  private func DestroyBuffers() {
    for i in 0 ... 3 {
      if proxies[i] == nint(0) { continue }
      WaylandBackdrop.DestroyReq(proxies[i], 0u)
      Unmap(mems[i], nuint(byteSize))
      proxies[i] = nint(0)
      mems[i] = nint(0)
      busy[i] = false
      stale[i] = VulkanDamageRegion{}
    }
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    DestroyBuffers()
    WaylandBackdrop.Cleanup(queue, allocs, shm, registry)
    GC.KeepAlive(onGlobal)
    GC.KeepAlive(onRelease)
  }

  shared {
    @DllImport("libc", EntryPoint: "memfd_create") private func MemFd(n string, f uint32) int32;
    @DllImport("libc", EntryPoint: "ftruncate") private func Truncate(fd int32, sz int64) int32;
    @DllImport("libc", EntryPoint: "mmap")
    private func Map(a nint, sz nuint, pr int32, f int32, fd int32, o int64) nint;
    @DllImport("libc", EntryPoint: "munmap") private func Unmap(a nint, sz nuint) int32;
  }
}

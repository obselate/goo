package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

internal shared class PlatOs {
  internal let Win bool = OperatingSystem.IsWindows()
  internal let Mac bool = OperatingSystem.IsMacOS()
  internal let Lin bool = OperatingSystem.IsLinux()
  internal let Droid bool = OperatingSystem.IsAndroid()
  internal let Desktop bool = !Droid && (Win || Mac || Lin)
}

@StructLayout(LayoutKind.Sequential)
internal data struct MacRect(
  X float64 = 0.0, Y float64 = 0.0, Width float64 = 0.0, Height float64 = 0.0) { }

@StructLayout(LayoutKind.Sequential)
internal data struct MacPt(X float64 = 0.0, Y float64 = 0.0) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinPt(X int32 = 0, Y int32 = 0) { }

@StructLayout(LayoutKind.Sequential)
internal data struct WinBmpHdr(Size uint32, Width int32, Height int32, Planes uint16, BitCount uint16,
  Compression uint32 = 0u, SizeImage uint32 = 0u, XPels int32 = 0, YPels int32 = 0,
  ColorsUsed uint32 = 0u, ColorsImp uint32 = 0u) { }

internal sealed class Utf8Arena : IDisposable {
  private let ptrs List[nint] = List[nint]()
  internal var Table nint

  internal func Add(v string) nint {
    let p = Marshal.StringToCoTaskMemUTF8(v)
    ptrs.Add(p)
    return p
  }

  internal func BuildTable(types IReadOnlyList[string]) nint {
    Table = Marshal.AllocHGlobal(types.Count * nint.Size)
    try {
      for i in 0 ... types.Count { Marshal.WriteIntPtr(Table, i * nint.Size, Add(types[i])) }
      return Table
    } catch {
      Dispose()
      rethrow
    }
  }

  public func Dispose() {
    for p in ptrs { Marshal.FreeCoTaskMem(p) }
    ptrs.Clear()
    WinApi.FreeHG(ref Table)
  }
}

internal unsafe struct ComApi(ptr nint) : IDisposable {
  internal let Ptr nint = ptr
  public func Dispose() { if Ptr != nint(0) { Marshal.Release(Ptr) } }

  shared {
    internal func Method(o nint, slot int32) nint ->
      Marshal.ReadIntPtr(Marshal.ReadIntPtr(o), slot * nint.Size)
    internal func AddRef(o nint) {
      if o != nint(0) { cast[unmanaged[Stdcall](nint) -> uint32](Method(o, 1))(o) }
    }
    internal func Rel(o nint) {
      if o != nint(0) { cast[unmanaged[Stdcall](nint) -> uint32](Method(o, 2))(o) }
    }
    internal func RelAll(vals ...nint) { for v in vals { Rel(v) } }
    internal func Zero(ref o nint) {
      Rel(o)
      o = nint(0)
    }
    internal func Call0(o nint, slot int32) int32 ->
      cast[unmanaged[Stdcall](nint) -> int32](Method(o, slot))(o)
    internal func CallI32(o nint, slot int32, v int32) int32 ->
      cast[unmanaged[Stdcall](nint, int32) -> int32](Method(o, slot))(o, v)
    internal func CallPtr(o nint, slot int32, v nint) int32 ->
      cast[unmanaged[Stdcall](nint, nint) -> int32](Method(o, slot))(o, v)
    internal func CallU32U32(o nint, slot int32, a uint32, b uint32) int32 ->
      cast[unmanaged[Stdcall](nint, uint32, uint32) -> int32](Method(o, slot))(o, a, b)
    internal func GetI32(o nint, slot int32, out r int32) int32 {
      var v int32
      let hr = cast[unmanaged[Stdcall](nint, *int32) -> int32](Method(o, slot))(o, &v)
      r = v
      return hr
    }
    internal func GetPtr(o nint, slot int32, out r nint) int32 {
      var v nint
      let hr = cast[unmanaged[Stdcall](nint, *nint) -> int32](Method(o, slot))(o, &v)
      r = v
      return hr
    }
    internal func GetPtr(o nint, slot int32, a nint, out r nint) int32 {
      var v nint
      let hr = cast[unmanaged[Stdcall](nint, nint, *nint) -> int32](Method(o, slot))(o, a, &v)
      r = v
      return hr
    }
    internal func GetPtr(o nint, slot int32, a nint, b nint, out r nint) int32 {
      var v nint
      let hr = cast[unmanaged[Stdcall](nint, nint, nint, *nint) -> int32](Method(o, slot))(o, a, b, &v)
      r = v
      return hr
    }
    internal func GetPtrU32(o nint, slot int32, a uint32, out r nint) int32 {
      var v nint
      let hr = cast[unmanaged[Stdcall](nint, uint32, *nint) -> int32](Method(o, slot))(o, a, &v)
      r = v
      return hr
    }
    internal func GetU32(o nint, slot int32, out r uint32) int32 {
      var v uint32
      let hr = cast[unmanaged[Stdcall](nint, *uint32) -> int32](Method(o, slot))(o, &v)
      r = v
      return hr
    }
    internal func Query(o nint, iid Guid, out r nint) int32 {
      var g = iid
      return Marshal.QueryInterface(o, in g, out r)
    }
    internal func Query(o nint, iid string, out r nint) int32 -> Query(o, Guid(iid), out r)
  }
}

internal unsafe shared class ObjC {
  private let send nint = PlatOs.Mac
    ? NativeLibrary.GetExport(NativeLibrary.Load("/usr/lib/libobjc.A.dylib"), "objc_msgSend") : nint(0)

  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_getClass") internal func Cls(name string) nint;
  @DllImport("/usr/lib/libobjc.A.dylib")
  private func objc_allocateClassPair(p nint, n string, e nuint) nint;
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_registerClassPair(v nint);
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_disposeClassPair(v nint);
  @DllImport("/usr/lib/libobjc.A.dylib") private func objc_getProtocol(n string) nint;
  @DllImport("/usr/lib/libobjc.A.dylib") private func class_addProtocol(v nint, p nint) uint8;
  @DllImport("/usr/lib/libobjc.A.dylib")
  private func class_addMethod(v nint, s nint, cb nint, t string) uint8;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "sel_registerName") internal func Sel(n string) nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_autoreleasePoolPush")
  internal func PoolPush() nint;
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_autoreleasePoolPop")
  internal func PoolPop(pool nint);
  @DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "objc_msgSend_stret")
  private func _rectX64(out r MacRect, v nint, s nint);
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFRelease(v nint);
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFStringCreateWithCString(a nint, v string, enc uint32) nint;
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFPreferencesGetAppBooleanValue(k nint, app nint, out ok uint8) uint8;
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFPreferencesAppSynchronize(app nint) uint8;
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFDataCreate(a nint, b *uint8, n nint) nint;
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFDataGetLength(d nint) nint;
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFDataGetBytePtr(d nint) nint;
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFDictionaryCreateMutable(a nint, cap nint, k nint, v nint) nint;
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFDictionarySetValue(d nint, k nint, v nint);
  @DllImport("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation")
  internal func CFNumberCreate(a nint, t int32, in v int32) nint;
  @DllImport("/System/Library/Frameworks/CoreServices.framework/CoreServices")
  internal func UTTypeCreatePreferredIdentifierForTag(c nint, t nint, cf nint) nint;
  @DllImport("/System/Library/Frameworks/CoreServices.framework/CoreServices")
  internal func UTTypeCopyPreferredTagWithClass(id nint, c nint) nint;

  internal func Msg(v nint, s nint) nint ->
    cast[unmanaged[Cdecl](nint, nint) -> nint](send)(v, s)
  internal func Msg(v nint, s nint, a nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nint) -> nint](send)(v, s, a)
  internal func Msg(v nint, s nint, a nint, b nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nint, nint) -> nint](send)(v, s, a, b)
  internal func Msg(v nint, s nint, a nint, b nint, c nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nint, nint, nint) -> nint](send)(v, s, a, b, c)
  internal func Msg(v nint, s nint, a nint, b nint, c nint, d nint) ->
    cast[unmanaged[Cdecl](nint, nint, nint, nint, nint, nint) -> void](send)(v, s, a, b, c, d)
  internal func BoolRaw(v nint, s nint) uint8 ->
    cast[unmanaged[Cdecl](nint, nint) -> uint8](send)(v, s)
  internal func BoolRaw(v nint, s nint, a nint) uint8 ->
    cast[unmanaged[Cdecl](nint, nint, nint) -> uint8](send)(v, s, a)
  internal func BoolRaw(v nint, s nint, a nint, b nint) uint8 ->
    cast[unmanaged[Cdecl](nint, nint, nint, nint) -> uint8](send)(v, s, a, b)
  internal func DblArg(v nint, s nint, a float64) nint ->
    cast[unmanaged[Cdecl](nint, nint, float64) -> nint](send)(v, s, a)
  internal func GetU64(v nint, s nint) uint64 ->
    cast[unmanaged[Cdecl](nint, nint) -> uint64](send)(v, s)
  internal func GetPt(v nint, s nint) MacPt ->
    cast[unmanaged[Cdecl](nint, nint) -> MacPt](send)(v, s)
  internal func ConvPt(v nint, s nint, p MacPt, vw nint) MacPt ->
    cast[unmanaged[Cdecl](nint, nint, MacPt, nint) -> MacPt](send)(v, s, p, vw)
  internal func Popup(v nint, s nint, it nint, p MacPt, vw nint) uint8 ->
    cast[unmanaged[Cdecl](nint, nint, nint, MacPt, nint) -> uint8](send)(v, s, it, p, vw)
  internal func InitSize(v nint, s nint, sz MacPt) nint ->
    cast[unmanaged[Cdecl](nint, nint, MacPt) -> nint](send)(v, s, sz)
  internal func AddMon(v nint, s nint, mask nuint, blk nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nuint, nint) -> nint](send)(v, s, mask, blk)
  internal func InitBmp(v nint, s nint, pl nint, w nint, h nint, bits nint, samp nint,
    a uint8, planar uint8, sp nint, fmt nuint, row nint, px nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nint, nint, nint, nint, nint, uint8, uint8,
      nint, nuint, nint, nint) -> nint](send)(v, s, pl, w, h, bits, samp, a, planar, sp, fmt, row, px)

  internal func M(v nint, s string) nint -> Msg(v, Sel(s))
  internal func M(v nint, s string, a nint) nint -> Msg(v, Sel(s), a)
  internal func M(v nint, s string, a nint, b nint) nint -> Msg(v, Sel(s), a, b)
  internal func M(v nint, s string, a nint, b nint, c nint) nint -> Msg(v, Sel(s), a, b, c)
  internal func M(v nint, s string, a nint, b nint, c nint, d nint) -> Msg(v, Sel(s), a, b, c, d)
  internal func CM(c string, s string) nint -> M(Cls(c), s)
  internal func CM(c string, s string, a nint) nint -> M(Cls(c), s, a)
  internal func CM(c string, s string, a nint, b nint, x nint) nint -> M(Cls(c), s, a, b, x)
  internal func MS(v nint, s string, a string) nint -> M(v, s, Str(a))
  internal func CMS(c string, s string, a string) nint -> CM(c, s, Str(a))
  internal func Cnt(v nint, s string) nuint ->
    cast[unmanaged[Cdecl](nint, nint) -> nuint](send)(v, Sel(s))
  internal func At(v nint, s string, i nuint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nuint) -> nint](send)(v, Sel(s), i)
  internal func B(v nint, s string) bool -> BoolRaw(v, Sel(s)) != uint8(0)
  internal func B(v nint, s string, a nint) bool -> BoolRaw(v, Sel(s), a) != uint8(0)
  internal func B(v nint, s string, a nint, b nint) bool -> BoolRaw(v, Sel(s), a, b) != uint8(0)
  internal func D(v nint, s string) float64 ->
    cast[unmanaged[Cdecl](nint, nint) -> float64](send)(v, Sel(s))
  internal func SetB(v nint, s string, b bool) { Msg(v, Sel(s), nint(b ? 1 : 0)) }
  internal func SetD(v nint, s string, d float64) { DblArg(v, Sel(s), d) }
  internal func SetRect(v nint, s string, r MacRect) ->
    cast[unmanaged[Cdecl](nint, nint, MacRect) -> void](send)(v, Sel(s), r)
  internal func New(cls string) nint -> CM(cls, "new")
  internal func Alloc(cls string) nint -> CM(cls, "alloc")
  internal func AllocInit(cls nint) nint -> cls == nint(0) ? nint(0) : M(M(cls, "alloc"), "init")
  internal func AllocInit(cls string) nint -> AllocInit(Cls(cls))
  internal func Retain(v nint) nint -> v == nint(0) ? nint(0) : M(v, "retain")
  internal func Rel(v nint) { if v != nint(0) { M(v, "release") } }
  internal func ZeroRel(ref v nint) {
    Rel(v)
    v = nint(0)
  }

  internal func WithPool[T](fn Func[T]) T {
    let pool = PoolPush()
    try { return fn() } finally { PoolPop(pool) }
  }

  internal func Rect(v nint, s string) MacRect {
    let sel = Sel(s)
    if RuntimeInformation.ProcessArchitecture == Architecture.X64 {
      _rectX64(out var rect, v, sel)
      return rect
    }
    return cast[unmanaged[Cdecl](nint, nint) -> MacRect](send)(v, sel)
  }

  internal func Str(value string) nint {
    let p = Marshal.StringToCoTaskMemUTF8(value)
    try { return CM("NSString", "stringWithUTF8String:", p) }
    finally { Marshal.FreeCoTaskMem(p) }
  }

  internal func ReadStr(v nint) string ->
    v == nint(0) ? "" : Marshal.PtrToStringUTF8(M(v, "UTF8String")) ?? ""
  internal func ReadStr(v nint, s string) string -> ReadStr(M(v, s))

  internal func RegClass(name string, sels []string, cb nint, types string, proto string = "") nint {
    let cls = objc_allocateClassPair(Cls("NSObject"), name, nuint(0))
    if cls == nint(0) { return nint(0) }
    if proto.Length != 0 { class_addProtocol(cls, objc_getProtocol(proto)) }
    for s in sels {
      if class_addMethod(cls, Sel(s), cb, types) == uint8(0) {
        objc_disposeClassPair(cls)
        return nint(0)
      }
    }
    objc_registerClassPair(cls)
    return cls
  }
}

internal unsafe shared class WinApi {
  @DllImport("user32.dll") internal func PostMessageW(w nint, m uint32, wp nuint, lp nint) int32;
  @DllImport("user32.dll") internal func ClientToScreen(w nint, ref p WinPt) int32;
  @DllImport("user32.dll") internal func ScreenToClient(w nint, ref p WinPt) int32;
  @DllImport("user32.dll") internal func GetCursorPos(out p WinPt) int32;
  @DllImport("user32.dll") internal func MonitorFromWindow(w nint, f uint32) nint;
  @DllImport("user32.dll", EntryPoint: "GetWindowLongPtrW") internal func GetLong(w nint, i int32) nint;
  @DllImport("user32.dll", EntryPoint: "SetWindowLongPtrW", SetLastError: true)
  internal func SetLong(w nint, i int32, v nint) nint;
  @DllImport("user32.dll", EntryPoint: "RegisterClipboardFormatW", CharSet: CharSet.Unicode)
  internal func RegClipFmt(name string) uint32;
  @DllImport("gdi32.dll")
  internal func CreateDIBSection(dc nint, in h WinBmpHdr, u uint32, out p nint, s nint, o uint32) nint;
  @DllImport("gdi32.dll") internal func DeleteObject(v nint) int32;
  @DllImport("kernel32.dll") internal func CloseHandle(h nint) int32;
  @DllImport("comctl32.dll", EntryPoint: "SetWindowSubclass", SetLastError: true)
  internal func Sub(w nint, cb nint, id nuint, data nuint) int32;
  @DllImport("comctl32.dll", EntryPoint: "RemoveWindowSubclass")
  internal func Unsub(w nint, cb nint, id nuint) int32;
  @DllImport("comctl32.dll", EntryPoint: "DefSubclassProc")
  internal func DefSub(w nint, m uint32, wp nuint, lp nint) nint;

  internal func U8(v bool) uint8 -> v ? uint8(1) : uint8(0)
  internal func FnPtr(d Delegate) nint -> Marshal.GetFunctionPointerForDelegate(d)
  internal func FreeGC(ref h GCHandle) { if h.IsAllocated { h.Free() } }
  internal func FreeHG(ref p nint) {
    if p != nint(0) {
      Marshal.FreeHGlobal(p)
      p = nint(0)
    }
  }
  internal func SdlProp(window nint, key string) nint ->
    SDL.GetPointerPropertyRaw(SDL.GetWindowPropertiesRaw(window), key, nint(0))
  internal func SdlWin(window nint) nint -> SdlProp(window, "SDL.window.win32.hwnd")
  internal func SdlMac(window nint) nint -> SdlProp(window, "SDL.window.cocoa.window")
  internal func BmpHdr(w int32, h int32) WinBmpHdr ->
    WinBmpHdr(uint32(Marshal.SizeOf[WinBmpHdr]()), w, -h, uint16(1), uint16(32))

  internal func Utf8Len(p nint, limit int32) int32 {
    var len = 0
    while len <= limit && Marshal.ReadByte(p, len) != uint8(0) { len++ }
    return len
  }
}

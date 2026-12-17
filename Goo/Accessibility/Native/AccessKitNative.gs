package Goo.Embedding

import System
import System.Collections.Concurrent
import System.Runtime.InteropServices
import System.Text

// AccessKit C 0.23.0 uses a 64-bit ABI in the shipped x64/arm64 runtimes.
@StructLayout(LayoutKind.Sequential)
internal struct AccessKitRect {
    public var X0 float64
    public var Y0 float64
    public var X1 float64
    public var Y1 float64
}

@StructLayout(LayoutKind.Sequential)
internal struct AccessKitTextPosition {
    public var Node uint64
    public var CharacterIndex uint64
}

@StructLayout(LayoutKind.Sequential)
internal struct AccessKitTextSelection {
    public var Anchor AccessKitTextPosition
    public var Focus AccessKitTextPosition
}

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate AccessKitActivation(data nint) nint;
@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate AccessKitAction(request nint, data nint);
@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate AccessKitDeactivation(data nint);

internal unsafe shared class AccessKitNative {
    internal const Library string = "goo-accesskit-0.23"
    private let gate object = Object()
    private let syms ConcurrentDictionary[string, nint] =
        ConcurrentDictionary[string, nint](StringComparer.Ordinal)
    private var lib nint

    internal func TryLoad() bool {
        lock gate {
            return lib != nint(0)
                || NativeLibrary.TryLoad(Library, typeof(AccessKitNative).Assembly, nil, out lib)
        }
    }

    internal func Sym(k string) nint {
        return syms.GetOrAdd(k, (n string) -> {
            if !TryLoad() { lib = NativeLibrary.Load(Library, typeof(AccessKitNative).Assembly, nil) }
            return NativeLibrary.GetExport(lib, "accesskit_" + n)
        })
    }

    internal func TreeUpdateFree(u nint) -> akCall("tree_update_free", u)
    internal func MacFocusForwarder(name nint, len uint64) ->
        akU64("macos_add_focus_forwarder_to_window_class_with_length", name, len)
}

private func sym(k string) nint -> AccessKitNative.Sym(k)

internal unsafe func akCall(k string, a nint) -> cast[unmanaged[Cdecl](nint) -> void](sym(k))(a)
internal unsafe func akPtr(k string, a nint, b nint) -> cast[unmanaged[Cdecl](nint, nint) -> void](sym(k))(a, b)
internal unsafe func akU8(k string, a nint, v uint8) -> cast[unmanaged[Cdecl](nint, uint8) -> void](sym(k))(a, v)
internal unsafe func akU64(k string, a nint, v uint64) ->
    cast[unmanaged[Cdecl](nint, uint64) -> void](sym(k))(a, v)
internal unsafe func akNu(k string, a nint, v nuint) -> cast[unmanaged[Cdecl](nint, nuint) -> void](sym(k))(a, v)
internal unsafe func akF64(k string, a nint, v float64) ->
    cast[unmanaged[Cdecl](nint, float64) -> void](sym(k))(a, v)
internal unsafe func akBuf(k string, a nint, len uint64, p nint) ->
    cast[unmanaged[Cdecl](nint, uint64, nint) -> void](sym(k))(a, len, p)
internal unsafe func akNewU8(k string, v uint8) nint -> cast[unmanaged[Cdecl](uint8) -> nint](sym(k))(v)
internal unsafe func akNewI32(k string, v int32) nint -> cast[unmanaged[Cdecl](int32) -> nint](sym(k))(v)
internal unsafe func akNewU64(k string, v uint64) nint -> cast[unmanaged[Cdecl](uint64) -> nint](sym(k))(v)
internal unsafe func akRect(n nint, r AccessKitRect) ->
    cast[unmanaged[Cdecl](nint, AccessKitRect) -> void](sym("node_set_bounds"))(n, r)
internal unsafe func akSel(n nint, s AccessKitTextSelection) ->
    cast[unmanaged[Cdecl](nint, AccessKitTextSelection) -> void](sym("node_set_text_selection"))(n, s)
internal unsafe func akUnixUpd(a nint, f nint, d nint) ->
    cast[unmanaged[Cdecl](nint, nint, nint) -> void](sym("unix_adapter_update_if_active"))(a, f, d)
internal unsafe func akSubUpd(k string, a nint, f nint, d nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nint) -> nint](sym(k))(a, f, d)
internal unsafe func akMacFocus(a nint, v uint8) nint ->
    cast[unmanaged[Cdecl](nint, uint8) -> nint](sym("macos_subclassing_adapter_update_view_focus_state"))(a, v)
internal unsafe func akUnixNew(a nint, ad nint, b nint, bd nint, c nint, cd nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nint, nint, nint, nint) -> nint](
        sym("unix_adapter_new"))(a, ad, b, bd, c, cd)
internal unsafe func akSubNew(k string, w nint, a nint, ad nint, b nint, bd nint) nint ->
    cast[unmanaged[Cdecl](nint, nint, nint, nint, nint) -> nint](sym(k))(w, a, ad, b, bd)

internal unsafe func akStr(t nint, k string, text string, allowEmpty bool = false) {
    if text.Length == 0 && !allowEmpty { return }
    let p = Marshal.StringToCoTaskMemUTF8(text)
    try {
        let fn = cast[unmanaged[Cdecl](nint, nint, uint64) -> void](sym(k + "_with_length"))
        fn(t, p, uint64(Encoding.UTF8.GetByteCount(text)))
    } finally { Marshal.FreeCoTaskMem(p) }
}

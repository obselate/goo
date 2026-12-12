package GooGallery

import Goo
import System
import System.Runtime.InteropServices

@StructLayout(LayoutKind.Explicit, Size: 128)
private struct GallerySdlMouseButtonEvent {
    @FieldOffset(0) internal var Type uint32
    @FieldOffset(16) internal var WindowID uint32
    @FieldOffset(20) internal var Which uint32
    @FieldOffset(24) internal var Button uint8
    @FieldOffset(25) internal var Down uint8
    @FieldOffset(26) internal var Clicks uint8
    @FieldOffset(28) internal var X float32
    @FieldOffset(32) internal var Y float32
}

@DllImport("SDL3", EntryPoint: "SDL_PushEvent", CallingConvention: CallingConvention.Cdecl)
unsafe func GallerySdlPushEvent(ev *GallerySdlMouseButtonEvent) uint8;

@DllImport("SDL3", EntryPoint: "SDL_GetWindows", CallingConvention: CallingConvention.Cdecl)
unsafe func GallerySdlGetWindows(count *int32) nint;

@DllImport("SDL3", EntryPoint: "SDL_GetWindowID", CallingConvention: CallingConvention.Cdecl)
func GallerySdlGetWindowId(window nint) uint32;

@DllImport("SDL3", EntryPoint: "SDL_free", CallingConvention: CallingConvention.Cdecl)
func GallerySdlFree(value nint);

unsafe func GallerySdlWindowId() uint32 {
    var count int32 = 0
    let windows = GallerySdlGetWindows(&count)
    if windows == nint.Zero || count != 1 {
        if windows != nint.Zero {
            GallerySdlFree(windows)
        }
        throw InvalidOperationException("Goo Gallery input smoke could not identify its SDL window")
    }
    let window = (*nint(*void(windows)))[0]
    let id = GallerySdlGetWindowId(window)
    GallerySdlFree(windows)
    return id
}

unsafe func GalleryPushClick(windowId uint32, bounds ElementRect) {
    let x = float32(bounds.X + bounds.Width * 0.5)
    let y = float32(bounds.Y + bounds.Height * 0.5)
    var down = GallerySdlMouseButtonEvent{
        Type: 1025u,
        WindowID: windowId,
        Which: 0u,
        Button: uint8(1),
        Down: uint8(1),
        Clicks: uint8(1),
        X: x,
        Y: y,
    }
    var up = GallerySdlMouseButtonEvent{
        Type: 1026u,
        WindowID: windowId,
        Which: 0u,
        Button: uint8(1),
        Down: uint8(0),
        Clicks: uint8(1),
        X: x,
        Y: y,
    }
    if GallerySdlPushEvent(&down) == uint8(0) || GallerySdlPushEvent(&up) == uint8(0) {
        throw InvalidOperationException("Goo Gallery input smoke could not queue native pointer input")
    }
}

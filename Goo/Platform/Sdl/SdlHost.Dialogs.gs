package Goo

import System
import System.Runtime.InteropServices

internal unsafe partial class SdlHost {
  shared {
    @DllImport("SDL3", EntryPoint: "SDL_GetWindowProperties", CallingConvention: CallingConvention.Cdecl)
    internal func NativeProperties(window nint) uint32;
    @DllImport("SDL3", EntryPoint: "SDL_GetPointerProperty", CallingConvention: CallingConvention.Cdecl)
    internal func NativePointer(properties uint32, name string, fallback nint) nint;
  }
}

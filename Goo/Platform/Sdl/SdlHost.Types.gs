package Goo

import System
import System.Runtime.InteropServices

internal data struct SdlHostPoint(X int32, Y int32) { }

internal func SDL_SetWindowHitTestRaw(window nint, callback nint, userData nint) uint8 ->
  SDL.SetWindowHitTestRaw(window, callback, userData) ? uint8(1) : uint8(0)

internal func SDL_GetWindowFromIdRaw(windowId uint32) nint -> SDL.GetWindowFromIdRaw(windowId)

internal func Goo_SetWindowResizeBorderRaw(window nint, size int32) uint8 ->
  SDL.GooSetWindowResizeBorder(window, size)

internal func SDL_Vulkan_GetVkGetInstanceProcAddrRaw() nint -> SDL.VulkanGetVkGetInstanceProcAddr()

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate SdlHostRawHitTest(nativeWindow nint, point nint, userData nint) SDLHitTestResult;

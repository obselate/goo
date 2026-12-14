package Goo

internal unsafe partial class SdlHost {
  shared {
    internal func NativeProperties(window nint) uint32 -> SDL.GetWindowPropertiesRaw(window)
    internal func NativePointer(properties uint32, name string, fallback nint) nint ->
      SDL.GetPointerPropertyRaw(properties, name, fallback)
  }
}

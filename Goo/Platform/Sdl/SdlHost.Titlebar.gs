package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

internal class SdlTitlebarBinding {
  internal let Host SdlHost
  internal let Owner Window
  internal let Properties uint32
  internal var NativeHandle nint
  internal init(host SdlHost, owner Window) {
    Host = host
    Owner = owner
    Properties = SdlTitlebarHooks.Properties(host.WindowHandle)
  }
}

internal unsafe partial class SdlTitlebarHooks {
  shared {
    internal func Properties(window nint) uint32 -> SdlHost.NativeProperties(window)
    private func PointerProperty(properties uint32, name string, fallback nint) nint ->
      SdlHost.NativePointer(properties, name, fallback)

    internal func Bind(host SdlHost, owner Window?) {
      if owner == nil { Unbind(host)
        return }
      if host.TitlebarBinding != nil { return }
      let binding = SdlTitlebarBinding(host, owner)
      host.TitlebarBinding = binding
      try {
        if OperatingSystem.IsMacOS() { BindMac(binding) }
      } catch (error Exception) { Unbind(host)
        rethrow }
    }
    internal func Unbind(host SdlHost) {
      guard let binding = host.TitlebarBinding else { return }
      if OperatingSystem.IsMacOS() { UnbindMac(binding) }
      host.TitlebarBinding = nil
    }
  }
}

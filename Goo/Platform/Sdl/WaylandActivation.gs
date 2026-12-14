package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

internal sealed class WaylandActivation {
  private let display nint
  private let allocations List[nint] = List[nint]()
  private let onGlobal BackdropWaylandGlobal
  private let onRemove BackdropWaylandRemove
  private var library nint
  private var queue nint
  private var registry nint
  private var manager nint
  private var managerInterface nint

  private init(display nint) {
    this.display = display
    onGlobal = Global
    onRemove = Remove
  }

  private func Run(surface nint, token string) bool {
    try {
      library = NativeLibrary.Load("libwayland-client.so.0")
      queue = WaylandBackdrop.wl_display_create_queue(display)
      if queue == nint(0) { return false }
      CreateInterface()
      let wrapper = WaylandBackdrop.wl_proxy_create_wrapper(display)
      if wrapper == nint(0) { return false }
      try {
        WaylandBackdrop.wl_proxy_set_queue(wrapper, queue)
        let args = Allocate(IntPtr.Size)
        Marshal.WriteIntPtr(args, nint(0))
        registry = wl_proxy_marshal_array_constructor_versioned(wrapper, 1u, args,
          NativeLibrary.GetExport(library, "wl_registry_interface"), 1u)
      } finally { WaylandBackdrop.wl_proxy_wrapper_destroy(wrapper) }
      if registry == nint(0) { return false }
      let listener = Allocate(IntPtr.Size * 2)
      Marshal.WriteIntPtr(listener, Marshal.GetFunctionPointerForDelegate(onGlobal))
      Marshal.WriteIntPtr(listener, IntPtr.Size, Marshal.GetFunctionPointerForDelegate(onRemove))
      if WaylandBackdrop.wl_proxy_add_listener(registry, listener, nint(0)) != 0 { return false }
      if WaylandBackdrop.wl_display_roundtrip_queue(display, queue) < 0 || manager == nint(0) { return false }
      let tokenPtr = TextUtf8(token)
      let activateArgs = Allocate(IntPtr.Size * 2)
      Marshal.WriteIntPtr(activateArgs, 0, tokenPtr)
      Marshal.WriteIntPtr(activateArgs, IntPtr.Size, surface)
      wl_proxy_marshal_array(manager, 2u, activateArgs)
      WaylandBackdrop.wl_display_flush(display)
      return true
    } catch (_ DllNotFoundException) {
      return false
    } catch (_ EntryPointNotFoundException) {
      return false
    } finally {
      Cleanup()
    }
  }

  private func Global(data nint, registryHandle nint, name uint32, interfaceName nint, version uint32) {
    if manager != nint(0) { return }
    let nameText = Marshal.PtrToStringUTF8(interfaceName)
    if nameText != "xdg_activation_v1" { return }
    let args = Allocate(IntPtr.Size * 4)
    Marshal.WriteIntPtr(args, 0, nint(name))
    Marshal.WriteIntPtr(args, IntPtr.Size, interfaceName)
    Marshal.WriteIntPtr(args, IntPtr.Size * 2, nint(1))
    Marshal.WriteIntPtr(args, IntPtr.Size * 3, nint(0))
    manager = wl_proxy_marshal_array_constructor_versioned(registry, 0u, args, managerInterface, 1u)
  }

  private func Remove(data nint, registryHandle nint, name uint32) { }

  private func CreateInterface() {
    managerInterface = Allocate(Marshal.SizeOf[BackdropWaylandInterface]())
    let surfaceType = NativeLibrary.GetExport(library, "wl_surface_interface")
    let messageSize = Marshal.SizeOf[BackdropWaylandMessage]()
    let methods = Allocate(messageSize * 3)
    WriteMessage(methods, "destroy", "", nint(0))
    let tokenTypes = Allocate(IntPtr.Size)
    Marshal.WriteIntPtr(tokenTypes, nint(0))
    WriteMessage(methods + nint(messageSize), "get_activation_token", "n", tokenTypes)
    let activateTypes = Allocate(IntPtr.Size * 2)
    Marshal.WriteIntPtr(activateTypes, 0, nint(0))
    Marshal.WriteIntPtr(activateTypes, IntPtr.Size, surfaceType)
    WriteMessage(methods + nint(messageSize * 2), "activate", "so", activateTypes)
    Marshal.StructureToPtr[BackdropWaylandInterface](BackdropWaylandInterface{
      Name: TextUtf8("xdg_activation_v1"), Version: 1, MethodCount: 3, Methods: methods,
    }, managerInterface, false)
  }

  private func WriteMessage(address nint, name string, signature string, types nint) {
    Marshal.StructureToPtr[BackdropWaylandMessage](BackdropWaylandMessage{
      Name: TextUtf8(name), Signature: TextUtf8(signature), Types: types,
    }, address, false)
  }

  private func Allocate(size int32) nint {
    let value = Marshal.AllocHGlobal(size)
    allocations.Add(value)
    return value
  }

  private func TextUtf8(value string) nint {
    let bytes = System.Text.Encoding.UTF8.GetBytes(value)
    let ptr = Allocate(bytes.Length + 1)
    if bytes.Length > 0 { Marshal.Copy(bytes, 0, ptr, bytes.Length) }
    Marshal.WriteByte(ptr, bytes.Length, uint8(0))
    return ptr
  }

  private func Cleanup() {
    if manager != nint(0) {
      wl_proxy_marshal_array(manager, 0u, nint(0))
      WaylandBackdrop.wl_proxy_destroy(manager)
      manager = nint(0)
    }
    if registry != nint(0) {
      WaylandBackdrop.wl_proxy_destroy(registry)
      registry = nint(0)
    }
    if queue != nint(0) {
      WaylandBackdrop.wl_event_queue_destroy(queue)
      queue = nint(0)
    }
    for allocation in allocations { Marshal.FreeHGlobal(allocation) }
    allocations.Clear()
    if library != nint(0) {
      NativeLibrary.Free(library)
      library = nint(0)
    }
    GC.KeepAlive(onGlobal)
    GC.KeepAlive(onRemove)
  }

  shared {
    @DllImport("libwayland-client.so.0", EntryPoint: "wl_proxy_marshal_array_constructor_versioned")
    private func wl_proxy_marshal_array_constructor_versioned(proxy nint, opcode uint32, arguments nint, nativeInterface nint, version uint32) nint;
    @DllImport("libwayland-client.so.0", EntryPoint: "wl_proxy_marshal_array")
    private func wl_proxy_marshal_array(proxy nint, opcode uint32, arguments nint);

    internal func Activate(display nint, surface nint, token string) bool {
      if display == nint(0) || surface == nint(0) || token.Length == 0 { return false }
      return WaylandActivation(display).Run(surface, token)
    }
  }
}

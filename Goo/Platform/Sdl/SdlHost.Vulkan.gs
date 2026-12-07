package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices
import Hexa.NET.SDL3

internal unsafe struct SdlVulkanExtensionPointer {
  var Value * int8
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct SdlVulkanWaylandSurfaceInfo {
  var sType VkStructureType
  var pNext *void
  var flags uint32
  var display nint
  var surface nint
}

internal unsafe partial class SdlHost {
  private var waylandVulkanFrame bool

  shared {
    @DllImport("SDL3", EntryPoint: "Goo_WaylandVulkanGeometryVersion", CallingConvention: CallingConvention.Cdecl)
    private func WaylandVulkanGeometryVersionNative(window nint) uint64;
    @DllImport("SDL3", EntryPoint: "Goo_WaylandVulkanFrameReady", CallingConvention: CallingConvention.Cdecl)
    private func WaylandVulkanFrameReadyNative(window nint) uint8;
    @DllImport("SDL3", EntryPoint: "Goo_PrepareWaylandVulkanFrame", CallingConvention: CallingConvention.Cdecl)
    private func PrepareWaylandVulkanFrameNative(window nint);
    @DllImport("SDL3", EntryPoint: "Goo_FinishWaylandVulkanFrame", CallingConvention: CallingConvention.Cdecl)
    private func FinishWaylandVulkanFrameNative(window nint, committed uint8);

    internal func SupportsBuiltinSoftwarePresentation() bool {
      SdlRuntime.Acquire()
      try {
        let driver = SDL.GetCurrentVideoDriverS()
        return driver == "windows" || driver == "wayland" || driver == "cocoa"
      } finally { SdlRuntime.Release() }
    }
  }

  internal func SoftwareHandoffUnavailableReason() string? {
    if !OperatingSystem.IsWindows() { return nil }
    if IsPopup { return "Win32 popup presentation cannot switch in place" }
    if !WindowsSoftwarePresenter.HasRedirection(WindowsHandle(), Transparent) { return "Win32 window has no compatible redirection surface" }
    return nil
  }

  public func CreateSoftwarePresenter() SoftwarePresenter {
    ThrowIfDisposed()
    let driver = SDL.GetCurrentVideoDriverS()
    if driver == "windows" {
      return WindowsSoftwarePresenter(WindowsHandle(), Transparent, QueuePresentationExpose)
    }
    if driver == "cocoa" {
      let properties = NativeProperties(WindowHandle)
      let nsWindow = properties != 0u ? NativePointer(properties, "SDL.window.cocoa.window", nint(0)) : nint(0)
      return MacSoftwarePresenter(nsWindow, Transparent)
    }
    if IsWayland() {
      let properties = NativeProperties(WindowHandle)
      let display = properties != 0u ? NativePointer(properties, "SDL.window.wayland.display", nint(0)) : nint(0)
      let surface = properties != 0u ? NativePointer(properties, "SDL.window.wayland.surface", nint(0)) : nint(0)
      return WaylandSoftwarePresenter(this, display, surface)
    }
    throw PlatformNotSupportedException("Software window presentation requires Windows, macOS, or Wayland")
  }

  internal prop WaylandLayer WindowLayer? { get -> layerWindow?.Layer }

  internal func WaylandVulkanFrameReady() bool ->
    lockWindow?.FrameReady ?? layerWindow?.FrameReady ?? (!waylandVulkanFrame || WaylandVulkanFrameReadyNative(windowHandle) != uint8(0))

  internal func WaylandVulkanGeometryVersion() uint64 ->
    waylandVulkanFrame ? WaylandVulkanGeometryVersionNative(windowHandle) : 0uL

  internal func WaylandVulkanFrameMatches(version uint64, extent VkExtent2D, verifyPixels bool = false) bool {
    if let role = lockWindow {
      var surfaceWidth int32 = 0
      var surfaceHeight int32 = 0
      if !SDL.GetWindowSize(window, ref surfaceWidth, ref surfaceHeight)
        || !role.Matches(surfaceWidth, surfaceHeight) {
        return false
      }
    }
    let current = WaylandVulkanGeometryVersion()
    if current == 0uL && !verifyPixels { return true }
    if current != version { return false }
    var width int32 = 0
    var height int32 = 0
    let hasSize = SDL.GetWindowSizeInPixels(window, ref width, ref height)
    if !hasSize { return false }
    return uint32(width) == extent.width && uint32(height) == extent.height
  }

  internal func PrepareLockPresent() { lockWindow?.PreparePresent() }

  internal func CancelLockPresent() { lockWindow?.FinishPresent(false) }

  internal func PrepareWaylandVulkanFrame() {
    layerWindow?.PreparePresent()
    if waylandVulkanFrame { PrepareWaylandVulkanFrameNative(windowHandle) }
    inputRegion?.Apply(LogicalWidth, LogicalHeight, FramebufferWidth, FramebufferHeight, DisplayScale)
  }

  internal func FinishWaylandVulkanFrame(committed bool) {
    lockWindow?.FinishPresent(committed)
    layerWindow?.FinishPresent(committed)
    if waylandVulkanFrame { FinishWaylandVulkanFrameNative(windowHandle, committed ? uint8(1) : uint8(0)) }
    if !committed { inputRegion?.Invalidate() }
  }

  internal var PreferRequestedExtentForTest bool
  public prop PreferRequestedFramebufferExtent bool{ get -> PreferRequestedExtentForTest }
  public prop AllowInheritedCompositeAlpha bool{ get -> OperatingSystem.IsMacOS() || OperatingSystem.IsWindows() }
  public prop WindowsPresentationHandle nint {
    get -> if OperatingSystem.IsWindows() { WindowsHandle() } else { nint(0) }
  }
  public prop HasPresentationSurface bool { get -> true }
  public prop PreferMinimumSwapchainImageCount bool { get -> WaylandLayer == WindowLayer.Background }
  public prop IsPresentationUnavailable bool { get -> !IsLayerWindow && !IsVisible && !FirstShowPending }
  public func IsPresentationFrameReady() bool -> WaylandVulkanFrameReady()
  public func PresentationGeometryVersion() uint64 -> WaylandVulkanGeometryVersion()
  public func PresentationGeometryMatches(version uint64, extent VkExtent2D) bool ->
    WaylandVulkanFrameMatches(version, extent)
  public func PreparePresentLock() { PrepareLockPresent() }
  public func CancelPresentLock() { CancelLockPresent() }
  public func PrepareNativePresent() { PrepareWaylandVulkanFrame() }
  public func FinishNativePresent(committed bool) { FinishWaylandVulkanFrame(committed) }
  public func LoadVulkanLibrary() bool {
    ThrowIfDisposed()
    if vulkanOwned {
      return true
    }
    let loaded = SdlRuntime.AcquireVulkan()
    if loaded {
      vulkanOwned = true
    }
    return loaded
  }

  public func RetainVulkanLibrary() Action {
    ThrowIfDisposed()
    SdlRuntime.Acquire()
    try {
      if !SdlRuntime.AcquireVulkan() {
        throw InvalidOperationException("Vulkan loader initialization failed")
      }
    } catch {
      SdlRuntime.Release()
      rethrow
    }
    return () -> {
      try { SdlRuntime.ReleaseVulkan() } finally { SdlRuntime.Release() }
    }
  }

  public func GetVulkanGetInstanceProcAddr() nint {
    ThrowIfDisposed()
    return SdlRuntime.GetVulkanGetInstanceProcAddress()
  }

  public func UnloadVulkanLibrary() {
    ThrowIfDisposed()
    if !vulkanOwned {
      return
    }
    vulkanOwned = false
    SdlRuntime.ReleaseVulkan()
  }

  public func GetVulkanInstanceExtensions() []string {
    ThrowIfDisposed()
    return SdlRuntime.GetVulkanInstanceExtensions()
  }

  public func CreateVulkanSurface(instance nint, out surface uint64) bool {
    ThrowIfDisposed()
    if VulkanDrivers.ManualLoader && OperatingSystem.IsLinux() {
      let createSurface = DirectVulkanProc(instance, "vkCreateWaylandSurfaceKHR")
        as (unmanaged[Cdecl](VkInstance, *SdlVulkanWaylandSurfaceInfo, *VkAllocationCallbacks, *VkSurfaceKHR) -> VkResult)?
      if createSurface == nil { throw InvalidOperationException("vkCreateWaylandSurfaceKHR is unavailable.") }
      let properties = SDL.GetWindowProperties(window)
      var info = SdlVulkanWaylandSurfaceInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_WAYLAND_SURFACE_CREATE_INFO_KHR,
        display: nint(SDL.GetPointerProperty(properties, "SDL.window.wayland.display", nil)),
        surface: nint(SDL.GetPointerProperty(properties, "SDL.window.wayland.surface", nil)) }
      var createdSurface = VkSurfaceKHR.Null
      let create = createSurface
      let result = create(VkInstance(instance), &info, nil, &createdSurface)
      surface = createdSurface.Raw
      return result == VkConstants.VK_SUCCESS
    }
    if VulkanDrivers.ManualLoader {
      let createSurface = DirectVulkanProc(instance, "vkCreateWin32SurfaceKHR")
        as (unmanaged[Cdecl](VkInstance, *VkWin32SurfaceCreateInfoKHR, *VkAllocationCallbacks, *VkSurfaceKHR) -> VkResult)?
      if createSurface == nil { throw InvalidOperationException("vkCreateWin32SurfaceKHR is unavailable.") }
      let properties = SDL.GetWindowProperties(window)
      var info = VkWin32SurfaceCreateInfoKHR{}
      info.sType = VkConstants.VK_STRUCTURE_TYPE_WIN32_SURFACE_CREATE_INFO_KHR
      info.hwnd = nint(SDL.GetPointerProperty(properties, "SDL.window.win32.hwnd", nil))
      info.hinstance = nint(SDL.GetPointerProperty(properties, "SDL.window.win32.instance", nil))
      var createdSurface = VkSurfaceKHR.Null
      let create = createSurface
      let result = create(VkInstance(instance), &info, nil, &createdSurface)
      surface = createdSurface.Raw
      return result == VkConstants.VK_SUCCESS
    }
    var nativeSurface = Hexa.NET.SDL3.VkSurfaceKHR.Null
    if !SDL.VulkanCreateSurface(
      window,
      Hexa.NET.SDL3.VkInstance(instance),
      Hexa.NET.SDL3.VkAllocationCallbacksPtr.Null,
      &nativeSurface) {
        surface = 0uL
        return false
      }
    surface = uint64(nativeSurface.Handle)
    return true
  }

  public func DestroyVulkanSurface(instance nint, surface uint64) {
    ThrowIfDisposed()
    if surface == 0uL {
      return
    }
    if VulkanDrivers.ManualLoader {
      let destroySurface = DirectVulkanProc(instance, "vkDestroySurfaceKHR")
        as (unmanaged[Cdecl](VkInstance, VkSurfaceKHR, *VkAllocationCallbacks) -> void)?
      if destroySurface == nil { throw InvalidOperationException("vkDestroySurfaceKHR is unavailable.") }
      let destroy = destroySurface
      destroy(VkInstance(instance), VkSurfaceKHR(surface), nil)
      return
    }
    SDL.VulkanDestroySurface(
      Hexa.NET.SDL3.VkInstance(instance),
      Hexa.NET.SDL3.VkSurfaceKHR(nint(surface)),
      Hexa.NET.SDL3.VkAllocationCallbacksPtr.Null)
  }

  private func DirectVulkanProc(instance nint, name string) nint {
    let address = SdlRuntime.GetVulkanGetInstanceProcAddress()
    let getProc = address as (unmanaged[Cdecl](VkInstance, *int8) -> nint)?
    if getProc == nil { throw InvalidOperationException("vkGetInstanceProcAddr is unavailable.") }
    let storage = Marshal.StringToCoTaskMemUTF8(name)
    try {
      let lookup = getProc
      return lookup(VkInstance(instance), *int8(storage))
    } finally { Marshal.FreeCoTaskMem(storage) }
  }
}

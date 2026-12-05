package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

internal unsafe struct VulkanExternalExtensionInfo {
  internal const Memory uint32 = 1u
  internal const Semaphore uint32 = 2u
  internal const Dma uint32 = 4u
  internal const Modifier uint32 = 8u
  internal const Foreign uint32 = 16u
  internal const Android uint32 = 32u
  internal const Metal uint32 = 64u
  internal const Swizzle uint32 = 128u

  var Flags uint32
  internal func Has(flag uint32) bool -> (Flags & flag) != 0u
}

internal unsafe struct VulkanDeviceCapabilities {
  var SwapchainSupported bool
  var SwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  var PortabilitySubsetSupported bool
  var MemoryBudgetSupported bool
  var SwapchainMutableFormat bool
  var IncrementalPresent bool
  var ExternalInfo VulkanExternalExtensionInfo
}

internal unsafe data struct VulkanQueueSelection(
  GraphicsFamilyIndex uint32, GraphicsQueueCount uint32, PresentFamilyIndex uint32, TimestampValidBits uint32) { }

internal unsafe data struct VulkanSecondaryDeviceResult(Device VkDevice, Dispatch VkDeviceDispatch) { }

internal unsafe class VulkanDeviceBootstrap {
  private const MaxProcNameLength int32 = 128
  private const MaxStackQueues int32 = 32

  shared {
    private func WriteAsciiName(name string, dst *int8, capacity int32) bool {
      if name.Length == 0 || name.Length >= capacity { return false }
      for i in 0 ... name.Length {
        let c = name[i]
        if c > '\u007f' { return false }
        dst[i] = int8(c)
      }
      dst[name.Length] = int8(0)
      return true
    }

    internal func ResolveGlobalProc(getProcAddress nint, nativeInstance VkInstance, name string) nint {
      let lookup = getProcAddress as (unmanaged[Cdecl](VkInstance, *int8) -> unmanaged[Cdecl]() -> void)?
      if lookup == nil { throw InvalidOperationException("Vulkan global procedure lookup has an invalid address") }
      let utf8 *int8 = stackalloc[MaxProcNameLength]int8
      if !WriteAsciiName(name, utf8, MaxProcNameLength) { return nint(0) }
      return (lookup(nativeInstance, utf8) as nint?) ?? nint(0)
    }

    internal func ResolveDeviceProc(instanceDispatch VkInstanceDispatch, device VkDevice, name string) nint {
      let utf8 *int8 = stackalloc[MaxProcNameLength]int8
      if !WriteAsciiName(name, utf8, MaxProcNameLength) { return nint(0) }
      return (instanceDispatch.vkGetDeviceProcAddr(device, utf8) as nint?) ?? nint(0)
    }

    private func LoadGlobal(getProcAddress nint, instance VkInstance, name string, dst *void) {
      let addr = ResolveGlobalProc(getProcAddress, instance, name)
      if addr == nint(0) { throw InvalidOperationException("$name is unavailable") }
      (*nint(dst))[0] = addr
    }

    private func LoadDevice(instanceDispatch VkInstanceDispatch, device VkDevice, name string, dst *void) {
      let addr = ResolveDeviceProc(instanceDispatch, device, name)
      if addr == nint(0) { throw InvalidOperationException("$name is unavailable") }
      (*nint(dst))[0] = addr
    }

    private func TryLoadDevice(instanceDispatch VkInstanceDispatch, device VkDevice, name string, dst *void) bool {
      let addr = ResolveDeviceProc(instanceDispatch, device, name)
      if addr == nint(0) { return false }
      (*nint(dst))[0] = addr
      return true
    }

    private func TryDestroyInstance(getProcAddress nint, instance VkInstance) {
      let destroy = ResolveGlobalProc(getProcAddress, instance, "vkDestroyInstance")
        as (unmanaged[Cdecl](VkInstance, *VkAllocationCallbacks) -> void)?
      if destroy != nil { try { destroy(instance, nil) } catch (cleanup Exception) { } }
    }

    private func TryDestroyDevice(getProcAddress nint, instance VkInstance, device VkDevice) {
      let destroy = ResolveGlobalProc(getProcAddress, instance, "vkDestroyDevice")
        as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
      if destroy != nil { try { destroy(device, nil) } catch (cleanup Exception) { } }
    }

    internal func ExtensionNameEquals(property *VkExtensionProperties, expected string) bool {
      let len = expected.Length
      if len >= int32(VkConstants.VK_MAX_EXTENSION_NAME_SIZE) { return false }
      let actual = *uint8(property)
      if actual[len] != uint8(0) { return false }
      for i in 0 ... len {
        let c = expected[i]
        if c > '\u007f' || actual[i] != uint8(c) { return false }
      }
      return true
    }

    internal func ContainsExtensionName(extensions []string, expected string) bool {
      for i in 0 ... extensions.Length { if extensions[i] == expected { return true } }
      return false
    }

    private func HasExtension(extensions []VkExtensionProperties, expected string) bool {
      fixed ptr *VkExtensionProperties = extensions {
        for i in 0 ... extensions.Length { if ExtensionNameEquals(ptr + i, expected) { return true } }
      }
      return false
    }

    private func EnumerateExtensions(
      instanceEnum unmanaged[Cdecl](*int8, *uint32, *VkExtensionProperties) -> VkResult,
      deviceEnum unmanaged[Cdecl](VkPhysicalDevice, *int8, *uint32, *VkExtensionProperties) -> VkResult,
      physicalDevice VkPhysicalDevice) []VkExtensionProperties {
        var count uint32 = 0u
        let isDevice = physicalDevice != VkPhysicalDevice.Null
        let first = if isDevice { deviceEnum(physicalDevice, nil, &count, nil) } else { instanceEnum(nil, &count, nil) }
        if first != VkConstants.VK_SUCCESS || count == 0u { return Array.Empty[VkExtensionProperties]() }
        var buffer = [int32(count)]VkExtensionProperties
        while true {
          var result VkResult
          fixed ptr *VkExtensionProperties = buffer {
            result = if isDevice { deviceEnum(physicalDevice, nil, &count, ptr) } else { instanceEnum(nil, &count, ptr) }
          }
          if result == VkConstants.VK_SUCCESS {
            if int32(count) == buffer.Length { return buffer }
            let trimmed = [int32(count)]VkExtensionProperties
            Array.Copy(buffer, trimmed, int32(count))
            return trimmed
          }
          if result != VkConstants.VK_INCOMPLETE { return Array.Empty[VkExtensionProperties]() }
          count = 0u
          let retry = if isDevice { deviceEnum(physicalDevice, nil, &count, nil) } else { instanceEnum(nil, &count, nil) }
          if retry != VkConstants.VK_SUCCESS || count == 0u { return Array.Empty[VkExtensionProperties]() }
          if int32(count) > buffer.Length { buffer = [int32(count)]VkExtensionProperties }
        }
      }

    private func AllocUtf8Names(names []string, out pointers []VulkanWindowTargetExtensionPointer) []nint {
      let storage = [names.Length]nint
      pointers = [names.Length]VulkanWindowTargetExtensionPointer
      try {
        for i in 0 ... names.Length {
          let mem = Marshal.StringToCoTaskMemUTF8(names[i])
          storage[i] = mem
          pointers[i].Value = *int8(mem)
        }
        return storage
      } catch (error Exception) {
        FreeUtf8Names(storage)
        rethrow
      }
    }

    private func FreeUtf8Names(storage []nint) {
      for i in 0 ... storage.Length {
        if storage[i] != nint(0) { Marshal.FreeCoTaskMem(storage[i]) }
      }
    }

    private func ResolveInstanceMaintenanceVariant(available []VkExtensionProperties) VulkanSwapchainMaintenanceVariant {
      if !HasExtension(available, VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME) {
        return VulkanSwapchainMaintenanceVariant.None
      }
      if HasExtension(available, VulkanWindowTargetExtensionNames.SurfaceMaintenanceKhr) {
        return VulkanSwapchainMaintenanceVariant.Khr
      }
      return if HasExtension(available, VulkanWindowTargetExtensionNames.SurfaceMaintenanceExt) {
        VulkanSwapchainMaintenanceVariant.Ext
      } else { VulkanSwapchainMaintenanceVariant.None }
    }

    private func AddOptionalHeadlessSurfaceExtensions(available []VkExtensionProperties, enabled List[string]) {
      if !HasExtension(available, VkConstants.VK_KHR_SURFACE_EXTENSION_NAME) { return }
      if !enabled.Contains(VkConstants.VK_KHR_SURFACE_EXTENSION_NAME) { enabled.Add(VkConstants.VK_KHR_SURFACE_EXTENSION_NAME) }
      let candidates = if OperatingSystem.IsWindows() { []string{"VK_KHR_win32_surface"} }
        else if OperatingSystem.IsLinux() { []string{"VK_KHR_wayland_surface", "VK_KHR_xcb_surface", "VK_KHR_xlib_surface"} }
        else if OperatingSystem.IsMacOS() { []string{"VK_EXT_metal_surface"} }
        else if OperatingSystem.IsAndroid() { []string{"VK_KHR_android_surface"} }
        else { Array.Empty[string]() }
      for name in candidates {
        if HasExtension(available, name) && !enabled.Contains(name) { enabled.Add(name) }
      }
    }

    internal func CreateInstance(
      getProcAddress nint, host VulkanSurfaceHost, diagnostics VulkanDiagnostics?,
      sharedObjectAccounting VulkanObjectAccounting?, diagnosticWindowHandle uint64,
      out instanceMaintenanceVariant VulkanSwapchainMaintenanceVariant, out debugUtilsEnabled bool,
      out validation VulkanDiagnosticsValidation?, out enabledInstanceExtensions []string) VkInstance {
        let requiredExtensions = host.GetVulkanInstanceExtensions()
        if host.HasPresentationSurface && requiredExtensions.Length == 0 {
          throw InvalidOperationException("Vulkan instance extensions are unavailable")
        }
        let directDrivers = VulkanDrivers.Load()
        if VulkanDrivers.Exclusive && directDrivers.Length == 0 {
          throw InvalidOperationException("VulkanDrivers.Exclusive requires at least one driver in VulkanDrivers.Direct.")
        }
        let enumInst = ResolveGlobalProc(getProcAddress, VkInstance.Null, "vkEnumerateInstanceExtensionProperties")
          as (unmanaged[Cdecl](*int8, *uint32, *VkExtensionProperties) -> VkResult)?
        let available = if enumInst != nil {
          EnumerateExtensions(enumInst, nil, VkPhysicalDevice.Null)
        } else { Array.Empty[VkExtensionProperties]() }
        let useDirectDrivers = directDrivers.Length != 0 || VulkanDrivers.Exclusive
        if useDirectDrivers && !HasExtension(available, VkConstants.VK_LUNARG_DIRECT_DRIVER_LOADING_EXTENSION_NAME) {
          throw InvalidOperationException("Direct Vulkan drivers require VK_LUNARG_direct_driver_loading from Vulkan loader 1.3.238 or later.")
        }
        instanceMaintenanceVariant = ResolveInstanceMaintenanceVariant(available)
        debugUtilsEnabled = diagnostics != nil && HasExtension(available, VkConstants.VK_EXT_DEBUG_UTILS_EXTENSION_NAME)
        validation = VulkanDiagnosticsValidation.Create(diagnostics, debugUtilsEnabled)
        let portabilityEnabled = HasExtension(available, VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME)
        let enabled = List[string](requiredExtensions.Length + 8)
        for ext in requiredExtensions {
          if !portabilityEnabled && ext == VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME { continue }
          if !host.HasPresentationSurface && !HasExtension(available, ext) { continue }
          if !enabled.Contains(ext) { enabled.Add(ext) }
        }
        if !host.HasPresentationSurface { AddOptionalHeadlessSurfaceExtensions(available, enabled) }
        if instanceMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None {
          let maint = if instanceMaintenanceVariant == VulkanSwapchainMaintenanceVariant.Khr {
            VulkanWindowTargetExtensionNames.SurfaceMaintenanceKhr
          } else { VulkanWindowTargetExtensionNames.SurfaceMaintenanceExt }
          if !enabled.Contains(maint) { enabled.Add(maint) }
          if !enabled.Contains(VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME) {
            enabled.Add(VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME)
          }
        }
        if debugUtilsEnabled && !enabled.Contains(VkConstants.VK_EXT_DEBUG_UTILS_EXTENSION_NAME) {
          enabled.Add(VkConstants.VK_EXT_DEBUG_UTILS_EXTENSION_NAME)
        }
        if portabilityEnabled && !enabled.Contains(VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME) {
          enabled.Add(VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME)
        }
        if useDirectDrivers && !enabled.Contains(VkConstants.VK_LUNARG_DIRECT_DRIVER_LOADING_EXTENSION_NAME) {
          enabled.Add(VkConstants.VK_LUNARG_DIRECT_DRIVER_LOADING_EXTENSION_NAME)
        }
        enabledInstanceExtensions = enabled.ToArray()
        var extensionPointers []VulkanWindowTargetExtensionPointer = Array.Empty[VulkanWindowTargetExtensionPointer]()
        let extensionStorage = AllocUtf8Names(enabledInstanceExtensions, out extensionPointers)
        try {
          let gooName *int8 = stackalloc[4]int8{int8('G'), int8('o'), int8('o'), int8(0)}
          var appInfo = VkApplicationInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_APPLICATION_INFO,
            pApplicationName: gooName, applicationVersion: 1u,
            pEngineName: gooName, engineVersion: 1u, apiVersion: VkConstants.VK_API_VERSION_1_3,
          }
          var createInfo = VkInstanceCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO, pApplicationInfo: &appInfo,
            flags: if portabilityEnabled { uint32(VkConstants.VK_INSTANCE_CREATE_ENUMERATE_PORTABILITY_BIT_KHR) } else { 0u },
            enabledExtensionCount: uint32(enabledInstanceExtensions.Length),
          }
          var debugInfo = VkDebugUtilsMessengerCreateInfoEXT{}
          if let currentValidation = validation {
            debugInfo = currentValidation.CreateInfo()
            createInfo.pNext = *void(&debugInfo)
          }
          let driverInfos *VkDirectDriverLoadingInfoLUNARG = stackalloc[directDrivers.Length]VkDirectDriverLoadingInfoLUNARG
          var driverList = VkDirectDriverLoadingListLUNARG{}
          if useDirectDrivers {
            for index in 0 ... directDrivers.Length {
              driverInfos[index] = VkDirectDriverLoadingInfoLUNARG{
                sType: VkConstants.VK_STRUCTURE_TYPE_DIRECT_DRIVER_LOADING_INFO_LUNARG, pfnGetInstanceProcAddr: directDrivers[index],
              }
            }
            driverList = VkDirectDriverLoadingListLUNARG{
              sType: VkConstants.VK_STRUCTURE_TYPE_DIRECT_DRIVER_LOADING_LIST_LUNARG, pNext: createInfo.pNext,
              mode: if VulkanDrivers.Exclusive { VkConstants.VK_DIRECT_DRIVER_LOADING_MODE_EXCLUSIVE_LUNARG }
                else { VkConstants.VK_DIRECT_DRIVER_LOADING_MODE_INCLUSIVE_LUNARG },
              driverCount: uint32(directDrivers.Length), pDrivers: driverInfos,
            }
            createInfo.pNext = *void(&driverList)
          }
          var metalExports = VkExportMetalObjectCreateInfoEXT{
            sType: VkConstants.VK_STRUCTURE_TYPE_EXPORT_METAL_OBJECT_CREATE_INFO_EXT, pNext: createInfo.pNext,
            exportObjectType: VkConstants.VK_EXPORT_METAL_OBJECT_TYPE_METAL_DEVICE_BIT_EXT,
          }
          if OperatingSystem.IsMacOS() { createInfo.pNext = *void(&metalExports) }
          diagnostics?.CaptureInstanceFacts(
            VkConstants.VK_API_VERSION_1_3, uint32(enabledInstanceExtensions.Length), if debugUtilsEnabled { 1u } else { 0u })
          let createAddr = ResolveGlobalProc(getProcAddress, VkInstance.Null, "vkCreateInstance")
          if createAddr == nint(0) { throw InvalidOperationException("vkCreateInstance is unavailable") }
          let createInstance = cast[unmanaged[Cdecl](*VkInstanceCreateInfo, *VkAllocationCallbacks, *VkInstance) -> VkResult](createAddr)
          var createdInstance = VkInstance.Null
          if let currentValidation = validation { currentValidation.DriverProbe = VulkanDrivers.ManualLoader && !VulkanDrivers.Enabled }
          var result VkResult
          try {
            fixed pinnedExt *VulkanWindowTargetExtensionPointer = extensionPointers {
              createInfo.ppEnabledExtensionNames = if enabledInstanceExtensions.Length > 0 { &pinnedExt[0].Value } else { nil }
              result = createInstance(&createInfo, nil, &createdInstance)
            }
          } finally {
            if let currentValidation = validation { currentValidation.DriverProbe = false }
          }
          if result == VkConstants.VK_ERROR_INCOMPATIBLE_DRIVER || result == VkConstants.VK_ERROR_INITIALIZATION_FAILED
            || result == VkConstants.VK_ERROR_EXTENSION_NOT_PRESENT {
            throw VulkanDeviceUnavailableException(VulkanWindowTarget.NoUsableDriverMessage() + " vkCreateInstance failed: " + result.ToString())
          }
          if result != VkConstants.VK_SUCCESS || createdInstance == VkInstance.Null {
            throw InvalidOperationException("vkCreateInstance failed: " + result.ToString())
          }
          try { sharedObjectAccounting?.Allocate() } catch (error Exception) {
            TryDestroyInstance(getProcAddress, createdInstance)
            rethrow
          }
          validation?.KeepAlive()
          return createdInstance
        } finally {
          FreeUtf8Names(extensionStorage)
        }
      }

    internal func LoadInstanceDispatch(
      getProcAddress nint, instance VkInstance, hasPresentationSurface bool,
      surfaceExtensionEnabled bool, debugUtilsEnabled bool,
      out instanceDispatch VkInstanceDispatch, out instanceDestroyAvailable bool,
      out surfaceDispatchAvailable bool) {
        var d = VkInstanceDispatch{}
        LoadGlobal(getProcAddress, instance, "vkDestroyInstance", *void(&d.vkDestroyInstance))
        instanceDestroyAvailable = true
        LoadGlobal(getProcAddress, instance, "vkEnumeratePhysicalDevices", *void(&d.vkEnumeratePhysicalDevices))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceQueueFamilyProperties", *void(&d.vkGetPhysicalDeviceQueueFamilyProperties))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceProperties", *void(&d.vkGetPhysicalDeviceProperties))
        surfaceDispatchAvailable = false
        if hasPresentationSurface {
          LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceSupportKHR", *void(&d.vkGetPhysicalDeviceSurfaceSupportKHR))
          LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceCapabilitiesKHR", *void(&d.vkGetPhysicalDeviceSurfaceCapabilitiesKHR))
          LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceFormatsKHR", *void(&d.vkGetPhysicalDeviceSurfaceFormatsKHR))
          LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceSurfacePresentModesKHR", *void(&d.vkGetPhysicalDeviceSurfacePresentModesKHR))
          surfaceDispatchAvailable = true
        } else if surfaceExtensionEnabled {
          let s0 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceSupportKHR")
          let s1 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceCapabilitiesKHR")
          let s2 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceFormatsKHR")
          let s3 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfacePresentModesKHR")
          if s0 != nint(0) && s1 != nint(0) && s2 != nint(0) && s3 != nint(0) {
            (*nint(&d.vkGetPhysicalDeviceSurfaceSupportKHR))[0] = s0
            (*nint(&d.vkGetPhysicalDeviceSurfaceCapabilitiesKHR))[0] = s1
            (*nint(&d.vkGetPhysicalDeviceSurfaceFormatsKHR))[0] = s2
            (*nint(&d.vkGetPhysicalDeviceSurfacePresentModesKHR))[0] = s3
            surfaceDispatchAvailable = true
          }
        }
        LoadGlobal(getProcAddress, instance, "vkGetDeviceProcAddr", *void(&d.vkGetDeviceProcAddr))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceFeatures2", *void(&d.vkGetPhysicalDeviceFeatures2))
        LoadGlobal(getProcAddress, instance, "vkEnumerateDeviceExtensionProperties", *void(&d.vkEnumerateDeviceExtensionProperties))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceMemoryProperties", *void(&d.vkGetPhysicalDeviceMemoryProperties))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceMemoryProperties2", *void(&d.vkGetPhysicalDeviceMemoryProperties2))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceFormatProperties", *void(&d.vkGetPhysicalDeviceFormatProperties))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceProperties2", *void(&d.vkGetPhysicalDeviceProperties2))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceImageFormatProperties2", *void(&d.vkGetPhysicalDeviceImageFormatProperties2))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceFormatProperties2", *void(&d.vkGetPhysicalDeviceFormatProperties2))
        LoadGlobal(getProcAddress, instance, "vkGetPhysicalDeviceExternalSemaphoreProperties", *void(&d.vkGetPhysicalDeviceExternalSemaphoreProperties))
        LoadGlobal(getProcAddress, instance, "vkCreateDevice", *void(&d.vkCreateDevice))
        if debugUtilsEnabled {
          LoadGlobal(getProcAddress, instance, "vkCreateDebugUtilsMessengerEXT", *void(&d.vkCreateDebugUtilsMessengerEXT))
          LoadGlobal(getProcAddress, instance, "vkDestroyDebugUtilsMessengerEXT", *void(&d.vkDestroyDebugUtilsMessengerEXT))
        }
        instanceDispatch = d
      }

    internal func SelectQueueFamilies(
      instanceDispatch VkInstanceDispatch, candidate VkPhysicalDevice,
      hasPresentationSurface bool, surface VkSurfaceKHR, out selection VulkanQueueSelection) bool {
        selection = VulkanQueueSelection{}
        var count uint32 = 0u
        let getProps = instanceDispatch.vkGetPhysicalDeviceQueueFamilyProperties
        getProps(candidate, &count, nil)
        if count == 0u { return false }
        let stackBuf *VkQueueFamilyProperties = stackalloc[MaxStackQueues]VkQueueFamilyProperties
        let heapBuf = if int32(count) > MaxStackQueues { [int32(count)]VkQueueFamilyProperties } else { Array.Empty[VkQueueFamilyProperties]() }
        fixed pinnedHeap *VkQueueFamilyProperties = heapBuf {
          let families = if int32(count) > MaxStackQueues { pinnedHeap } else { stackBuf }
          getProps(candidate, &count, families)
          var firstGfx uint32 = uint32.MaxValue
          var firstGfxCount uint32 = 0u
          var firstGfxTsBits uint32 = 0u
          var firstPresent uint32 = uint32.MaxValue
          for i in 0 ... int32(count) {
            let idx = uint32(i)
            let f = families[i]
            let isGfxCompute = f.queueCount > 0u
              && (f.queueFlags & uint32(VkConstants.VK_QUEUE_GRAPHICS_BIT)) != 0u
              && (f.queueFlags & uint32(VkConstants.VK_QUEUE_COMPUTE_BIT)) != 0u
            if isGfxCompute && firstGfx == uint32.MaxValue {
              firstGfx = idx
              firstGfxCount = f.queueCount
              firstGfxTsBits = f.timestampValidBits
            }
            if !hasPresentationSurface {
              if isGfxCompute {
                selection = VulkanQueueSelection(idx, f.queueCount, idx, f.timestampValidBits)
                return true
              }
              continue
            }
            if f.queueCount > 0u {
              var supported VkBool32 = VkConstants.VK_FALSE
              let r = instanceDispatch.vkGetPhysicalDeviceSurfaceSupportKHR(candidate, idx, surface, &supported)
              if r == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
                throw ExternalException("Vulkan surface was lost during device selection", int32(r))
              }
              if r == VkConstants.VK_SUCCESS && supported == VkConstants.VK_TRUE {
                if firstPresent == uint32.MaxValue { firstPresent = idx }
                if isGfxCompute {
                  selection = VulkanQueueSelection(idx, f.queueCount, idx, f.timestampValidBits)
                  return true
                }
              }
            }
          }
          if hasPresentationSurface && firstGfx != uint32.MaxValue && firstPresent != uint32.MaxValue {
            selection = VulkanQueueSelection(firstGfx, firstGfxCount, firstPresent, firstGfxTsBits)
            return true
          }
        }
        return false
      }

    private func PlatformMemoryExt() string ->
      if OperatingSystem.IsWindows() { "VK_KHR_external_memory_win32" } else { "VK_KHR_external_memory_fd" }

    private func PlatformSemaphoreExt() string ->
      if OperatingSystem.IsWindows() { "VK_KHR_external_semaphore_win32" } else { "VK_KHR_external_semaphore_fd" }

    private func DiscoverExternalExtension(extension *VkExtensionProperties, ref info VulkanExternalExtensionInfo) {
      if OperatingSystem.IsMacOS() {
        if ExtensionNameEquals(extension, "VK_EXT_metal_objects") { info.Flags |= VulkanExternalExtensionInfo.Metal }
        return
      }
      if !OperatingSystem.IsWindows() && !OperatingSystem.IsLinux() && !OperatingSystem.IsAndroid() { return }
      if ExtensionNameEquals(extension, PlatformMemoryExt()) { info.Flags |= VulkanExternalExtensionInfo.Memory }
      if ExtensionNameEquals(extension, PlatformSemaphoreExt()) { info.Flags |= VulkanExternalExtensionInfo.Semaphore }
      if OperatingSystem.IsLinux() {
        if ExtensionNameEquals(extension, "VK_EXT_external_memory_dma_buf") { info.Flags |= VulkanExternalExtensionInfo.Dma }
        if ExtensionNameEquals(extension, "VK_EXT_image_drm_format_modifier") { info.Flags |= VulkanExternalExtensionInfo.Modifier }
        if ExtensionNameEquals(extension, "VK_EXT_queue_family_foreign") { info.Flags |= VulkanExternalExtensionInfo.Foreign }
      } else if OperatingSystem.IsAndroid() {
        if ExtensionNameEquals(extension, "VK_EXT_queue_family_foreign") { info.Flags |= VulkanExternalExtensionInfo.Foreign }
        if ExtensionNameEquals(extension, "VK_ANDROID_external_memory_android_hardware_buffer") { info.Flags |= VulkanExternalExtensionInfo.Android }
      }
    }

    internal func HasRequiredDeviceExtensions(
      instanceDispatch VkInstanceDispatch, candidate VkPhysicalDevice,
      instanceMaintenanceVariant VulkanSwapchainMaintenanceVariant,
      out capabilities VulkanDeviceCapabilities, requireSwapchain bool = true) bool {
        capabilities = VulkanDeviceCapabilities{}
        capabilities.ExternalInfo.Flags = VulkanExternalExtensionInfo.Swizzle
        let extensionValues = EnumerateExtensions(nil, instanceDispatch.vkEnumerateDeviceExtensionProperties, candidate)
        if extensionValues.Length == 0 { return false }
        var hasSwapchain = false
        var hasMaintExt = false
        var hasMaintKhr = false
        fixed extensions *VkExtensionProperties = extensionValues {
          for index in 0 ... extensionValues.Length {
            let ext = extensions + index
            DiscoverExternalExtension(ext, ref capabilities.ExternalInfo)
            if ExtensionNameEquals(ext, VkConstants.VK_KHR_SWAPCHAIN_EXTENSION_NAME) { hasSwapchain = true }
            else if ExtensionNameEquals(ext, VulkanWindowTargetExtensionNames.SwapchainMaintenanceExt) { hasMaintExt = true }
            else if ExtensionNameEquals(ext, VulkanWindowTargetExtensionNames.SwapchainMaintenanceKhr) { hasMaintKhr = true }
            else if ExtensionNameEquals(ext, VkConstants.VK_KHR_PORTABILITY_SUBSET_EXTENSION_NAME) { capabilities.PortabilitySubsetSupported = true }
            else if ExtensionNameEquals(ext, VkConstants.VK_EXT_MEMORY_BUDGET_EXTENSION_NAME) { capabilities.MemoryBudgetSupported = true }
            else if ExtensionNameEquals(ext, VulkanWindowTargetExtensionNames.SwapchainMutableFormat) { capabilities.SwapchainMutableFormat = true }
            else if ExtensionNameEquals(ext, VulkanWindowTargetExtensionNames.IncrementalPresentKhr) { capabilities.IncrementalPresent = true }
          }
        }
        capabilities.SwapchainSupported = hasSwapchain
        if !hasSwapchain && requireSwapchain { return false }
        if hasSwapchain {
          if instanceMaintenanceVariant == VulkanSwapchainMaintenanceVariant.Khr && hasMaintKhr {
            capabilities.SwapchainMaintenanceVariant = VulkanSwapchainMaintenanceVariant.Khr
          } else if instanceMaintenanceVariant == VulkanSwapchainMaintenanceVariant.Ext && hasMaintExt {
            capabilities.SwapchainMaintenanceVariant = VulkanSwapchainMaintenanceVariant.Ext
          }
        }
        if capabilities.ExternalInfo.Has(VulkanExternalExtensionInfo.Dma) && !capabilities.ExternalInfo.Has(VulkanExternalExtensionInfo.Memory) {
          capabilities.ExternalInfo.Flags &= ~VulkanExternalExtensionInfo.Dma
        }
        if capabilities.ExternalInfo.Has(VulkanExternalExtensionInfo.Android) && !capabilities.ExternalInfo.Has(VulkanExternalExtensionInfo.Foreign) {
          capabilities.ExternalInfo.Flags &= ~VulkanExternalExtensionInfo.Android
        }
        return true
      }

    internal func MissingRequiredFeatures(
      instanceDispatch VkInstanceDispatch, candidate VkPhysicalDevice, ref capabilities VulkanDeviceCapabilities) string {
        var f2 = VkPhysicalDeviceFeatures2{ sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2 }
        var f12 = VkPhysicalDeviceVulkan12Features{ sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES }
        var f13 = VkPhysicalDeviceVulkan13Features{ sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES }
        var maint = VkPhysicalDeviceSwapchainMaintenance1FeaturesEXT{ sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT }
        f2.pNext = *void(&f12)
        f12.pNext = *void(&f13)
        if capabilities.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None { f13.pNext = *void(&maint) }
        var portability = VkPhysicalDevicePortabilitySubsetFeaturesKHR{
          sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PORTABILITY_SUBSET_FEATURES_KHR, pNext: f13.pNext,
        }
        if capabilities.PortabilitySubsetSupported { f13.pNext = *void(&portability) }
        instanceDispatch.vkGetPhysicalDeviceFeatures2(candidate, &f2)
        if capabilities.PortabilitySubsetSupported && portability.imageViewFormatSwizzle == 0u {
          capabilities.ExternalInfo.Flags &= ~VulkanExternalExtensionInfo.Swizzle
        } else { capabilities.ExternalInfo.Flags |= VulkanExternalExtensionInfo.Swizzle }
        var textFmt = VkFormatProperties{}
        instanceDispatch.vkGetPhysicalDeviceFormatProperties(candidate, VkConstants.VK_FORMAT_R16G16B16A16_SINT, &textFmt)
        if f12.timelineSemaphore != VkConstants.VK_TRUE { return "timeline semaphores unavailable" }
        if f13.synchronization2 != VkConstants.VK_TRUE { return "synchronization2 unavailable" }
        if f13.dynamicRendering != VkConstants.VK_TRUE { return "dynamic rendering unavailable" }
        if f13.shaderDemoteToHelperInvocation != VkConstants.VK_TRUE { return "shaderDemoteToHelperInvocation unavailable" }
        if (textFmt.bufferFeatures & uint32(VkConstants.VK_FORMAT_FEATURE_UNIFORM_TEXEL_BUFFER_BIT)) == 0u { return "required text format unavailable" }
        if capabilities.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None && maint.swapchainMaintenance1 != VkConstants.VK_TRUE {
          return "swapchain maintenance unavailable"
        }
        return ""
      }

    private func TestAtlasPageBytes(maxAtlasBytes uint64) uint64 {
      let testBytes = VulkanTextAtlasSet.FixedPageBytesForTest
      return if testBytes >= 8192uL && testBytes <= 1048576uL && testBytes <= maxAtlasBytes { testBytes & ~7uL } else { 0uL }
    }

    internal func ResolveTextAtlasByteSize(maxAtlasBytes uint64) uint64 {
      let fixedBytes = TestAtlasPageBytes(maxAtlasBytes)
      return if fixedBytes >= 8192uL { fixedBytes } else { Math.Min(maxAtlasBytes, 1048576uL) }
    }

    internal func ResolveTextAtlasMaxByteSize(maxAtlasBytes uint64, initialByteSize uint64) uint64 {
      if TestAtlasPageBytes(maxAtlasBytes) >= 8192uL { return initialByteSize }
      return Math.Max(Math.Min(maxAtlasBytes, uint64(VulkanTextAtlasSet.MaxGrowableAtlasByteSize)), initialByteSize)
    }

    internal func DeviceRank(deviceType int32) int32 -> switch deviceType {
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU: 5
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU: 4
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU: 3
      case VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU: 1
      default: 2
    }

    internal func ShouldPreserveLoaderDeviceOrder() bool ->
      !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DRI_PRIME"))
        || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("VK_LOADER_DEVICE_SELECT"))
        || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("MESA_VK_DEVICE_SELECT"))
        || Environment.GetEnvironmentVariable("MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE") == "1"
        || Environment.GetEnvironmentVariable("__NV_PRIME_RENDER_OFFLOAD") == "1"
        || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("__VK_LAYER_NV_optimus"))

    internal func EnumeratePhysicalDevices(instanceDispatch VkInstanceDispatch, instance VkInstance) []VkPhysicalDevice {
      var count uint32 = 0u
      let enumerate = instanceDispatch.vkEnumeratePhysicalDevices
      var status = enumerate(instance, &count, nil)
      if status == VkConstants.VK_ERROR_INITIALIZATION_FAILED || (status == VkConstants.VK_SUCCESS && count == 0u) {
        throw VulkanDeviceUnavailableException(VulkanWindowTarget.NoUsableDriverMessage())
      }
      if status != VkConstants.VK_SUCCESS { throw InvalidOperationException("Vulkan physical device enumeration failed") }
      var buffer = [int32(count)]VkPhysicalDevice
      while true {
        fixed ptr *VkPhysicalDevice = buffer { status = enumerate(instance, &count, ptr) }
        if status == VkConstants.VK_SUCCESS {
          if count == 0u { throw VulkanDeviceUnavailableException(VulkanWindowTarget.NoUsableDriverMessage()) }
          if int32(count) == buffer.Length { return buffer }
          let trimmed = [int32(count)]VkPhysicalDevice
          Array.Copy(buffer, trimmed, int32(count))
          return trimmed
        }
        if status != VkConstants.VK_INCOMPLETE { throw InvalidOperationException("Vulkan physical device enumeration failed") }
        count = 0u
        status = enumerate(instance, &count, nil)
        if status == VkConstants.VK_ERROR_INITIALIZATION_FAILED || (status == VkConstants.VK_SUCCESS && count == 0u) {
          throw VulkanDeviceUnavailableException(VulkanWindowTarget.NoUsableDriverMessage())
        }
        if status != VkConstants.VK_SUCCESS { throw InvalidOperationException("Vulkan physical device enumeration failed") }
        if int32(count) > buffer.Length { buffer = [int32(count)]VkPhysicalDevice }
      }
    }

    internal func BuildDeviceFacts(
      properties *VkPhysicalDeviceProperties, timestampValidBits uint32,
      swapchainMutableFormat bool, incrementalPresent bool) VulkanSharedDeviceFacts -> VulkanSharedDeviceFacts{
        ApiVersion: properties -> apiVersion, DriverVersion: properties -> driverVersion,
        VendorId: properties -> vendorID, DeviceId: properties -> deviceID, DeviceType: properties -> deviceType,
        MaxImageDimension2D: properties -> limits.maxImageDimension2D,
        DeviceName: Marshal.PtrToStringUTF8(nint(&properties -> deviceName[0])) ?? "",
        TimestampValidBits: timestampValidBits, TimestampPeriod: properties -> limits.timestampPeriod,
        TimestampComputeAndGraphics: properties -> limits.timestampComputeAndGraphics,
        SwapchainMutableFormat: swapchainMutableFormat, IncrementalPresent: incrementalPresent,
      }

    internal func MaintenanceDeviceExtensionName(variant VulkanSwapchainMaintenanceVariant) string ->
      if variant == VulkanSwapchainMaintenanceVariant.Khr { VulkanWindowTargetExtensionNames.SwapchainMaintenanceKhr }
      else { VulkanWindowTargetExtensionNames.SwapchainMaintenanceExt }

    internal func CreateDevice(
      getProcAddress nint, instance VkInstance, instanceDispatch VkInstanceDispatch,
      physicalDevice VkPhysicalDevice, queueSelection VulkanQueueSelection,
      capabilities VulkanDeviceCapabilities, sharedObjectAccounting VulkanObjectAccounting?) VkDevice {
        var f2 = VkPhysicalDeviceFeatures2{ sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2 }
        var f12 = VkPhysicalDeviceVulkan12Features{ sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES, timelineSemaphore: VkConstants.VK_TRUE }
        var f13 = VkPhysicalDeviceVulkan13Features{
          sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES,
          synchronization2: VkConstants.VK_TRUE, dynamicRendering: VkConstants.VK_TRUE, shaderDemoteToHelperInvocation: VkConstants.VK_TRUE,
        }
        var maint = VkPhysicalDeviceSwapchainMaintenance1FeaturesEXT{
          sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT, swapchainMaintenance1: VkConstants.VK_TRUE,
        }
        f2.pNext = *void(&f12)
        f12.pNext = *void(&f13)
        if capabilities.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None { f13.pNext = *void(&maint) }
        var portability = VkPhysicalDevicePortabilitySubsetFeaturesKHR{
          sType: VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_PORTABILITY_SUBSET_FEATURES_KHR, pNext: f13.pNext,
          imageViewFormatSwizzle: if capabilities.ExternalInfo.Has(VulkanExternalExtensionInfo.Swizzle) { VkConstants.VK_TRUE } else { VkConstants.VK_FALSE },
        }
        if capabilities.PortabilitySubsetSupported { f13.pNext = *void(&portability) }
        let priorities *float32 = stackalloc[2]float32{1.0F, 1.0F}
        let queueInfos *VkDeviceQueueCreateInfo = stackalloc[2]VkDeviceQueueCreateInfo
        let sameFamily = queueSelection.GraphicsFamilyIndex == queueSelection.PresentFamilyIndex
        queueInfos[0] = VkDeviceQueueCreateInfo{
          sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO, queueFamilyIndex: queueSelection.GraphicsFamilyIndex,
          queueCount: if sameFamily && queueSelection.GraphicsQueueCount >= 2u { 2u } else { 1u }, pQueuePriorities: priorities,
        }
        if !sameFamily {
          queueInfos[1] = VkDeviceQueueCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
            queueFamilyIndex: queueSelection.PresentFamilyIndex, queueCount: 1u, pQueuePriorities: priorities,
          }
        }
        let extList = List[string](13)
        if capabilities.SwapchainSupported { extList.Add(VkConstants.VK_KHR_SWAPCHAIN_EXTENSION_NAME) }
        if capabilities.PortabilitySubsetSupported { extList.Add(VkConstants.VK_KHR_PORTABILITY_SUBSET_EXTENSION_NAME) }
        if capabilities.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None {
          extList.Add(MaintenanceDeviceExtensionName(capabilities.SwapchainMaintenanceVariant))
        }
        if capabilities.MemoryBudgetSupported { extList.Add(VkConstants.VK_EXT_MEMORY_BUDGET_EXTENSION_NAME) }
        if capabilities.SwapchainMutableFormat { extList.Add(VulkanWindowTargetExtensionNames.SwapchainMutableFormat) }
        if capabilities.IncrementalPresent { extList.Add(VulkanWindowTargetExtensionNames.IncrementalPresentKhr) }
        let extInfo = capabilities.ExternalInfo
        if extInfo.Has(VulkanExternalExtensionInfo.Memory) { extList.Add(PlatformMemoryExt()) }
        if extInfo.Has(VulkanExternalExtensionInfo.Semaphore) { extList.Add(PlatformSemaphoreExt()) }
        if extInfo.Has(VulkanExternalExtensionInfo.Dma) { extList.Add("VK_EXT_external_memory_dma_buf") }
        if extInfo.Has(VulkanExternalExtensionInfo.Modifier) { extList.Add("VK_EXT_image_drm_format_modifier") }
        if extInfo.Has(VulkanExternalExtensionInfo.Foreign) { extList.Add("VK_EXT_queue_family_foreign") }
        if extInfo.Has(VulkanExternalExtensionInfo.Android) { extList.Add("VK_ANDROID_external_memory_android_hardware_buffer") }
        if extInfo.Has(VulkanExternalExtensionInfo.Metal) { extList.Add("VK_EXT_metal_objects") }
        var extensionPointers []VulkanWindowTargetExtensionPointer = Array.Empty[VulkanWindowTargetExtensionPointer]()
        let extensionStorage = AllocUtf8Names(extList.ToArray(), out extensionPointers)
        try {
          var createInfo = VkDeviceCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO, pNext: *void(&f2),
            queueCreateInfoCount: if sameFamily { 1u } else { 2u }, pQueueCreateInfos: queueInfos,
            enabledExtensionCount: uint32(extensionPointers.Length),
          }
          var createdDevice = VkDevice.Null
          var result VkResult
          fixed pinnedExt *VulkanWindowTargetExtensionPointer = extensionPointers {
            createInfo.ppEnabledExtensionNames = if extensionPointers.Length > 0 { &pinnedExt[0].Value } else { nil }
            result = instanceDispatch.vkCreateDevice(physicalDevice, &createInfo, nil, &createdDevice)
          }
          if result != VkConstants.VK_SUCCESS || createdDevice == VkDevice.Null {
            throw VulkanDeviceUnavailableException("vkCreateDevice failed: " + result.ToString())
          }
          try { sharedObjectAccounting?.Allocate() } catch (error Exception) {
            TryDestroyDevice(getProcAddress, instance, createdDevice)
            rethrow
          }
          return createdDevice
        } finally {
          FreeUtf8Names(extensionStorage)
        }
      }

    internal func LoadDeviceDispatch(
      instanceDispatch VkInstanceDispatch, device VkDevice, externalInfo VulkanExternalExtensionInfo,
      loadTimestamps bool, out dispatch VkDeviceDispatch, out deviceDestroyAvailable bool,
      out deviceWaitIdleAddress nint, loadSwapchain bool = true) {
        var d = VkDeviceDispatch{}
        LoadDevice(instanceDispatch, device, "vkDestroyDevice", *void(&d.vkDestroyDevice))
        deviceDestroyAvailable = true
        LoadDevice(instanceDispatch, device, "vkGetDeviceQueue", *void(&d.vkGetDeviceQueue))
        if loadSwapchain {
          LoadDevice(instanceDispatch, device, "vkCreateSwapchainKHR", *void(&d.vkCreateSwapchainKHR))
          LoadDevice(instanceDispatch, device, "vkDestroySwapchainKHR", *void(&d.vkDestroySwapchainKHR))
          LoadDevice(instanceDispatch, device, "vkGetSwapchainImagesKHR", *void(&d.vkGetSwapchainImagesKHR))
          LoadDevice(instanceDispatch, device, "vkAcquireNextImageKHR", *void(&d.vkAcquireNextImageKHR))
          LoadDevice(instanceDispatch, device, "vkQueuePresentKHR", *void(&d.vkQueuePresentKHR))
        }
        LoadDevice(instanceDispatch, device, "vkCreateCommandPool", *void(&d.vkCreateCommandPool))
        LoadDevice(instanceDispatch, device, "vkDestroyCommandPool", *void(&d.vkDestroyCommandPool))
        LoadDevice(instanceDispatch, device, "vkAllocateCommandBuffers", *void(&d.vkAllocateCommandBuffers))
        LoadDevice(instanceDispatch, device, "vkFreeCommandBuffers", *void(&d.vkFreeCommandBuffers))
        LoadDevice(instanceDispatch, device, "vkResetCommandBuffer", *void(&d.vkResetCommandBuffer))
        LoadDevice(instanceDispatch, device, "vkCreateSemaphore", *void(&d.vkCreateSemaphore))
        LoadDevice(instanceDispatch, device, "vkDestroySemaphore", *void(&d.vkDestroySemaphore))
        LoadDevice(instanceDispatch, device, "vkGetSemaphoreCounterValue", *void(&d.vkGetSemaphoreCounterValue))
        LoadDevice(instanceDispatch, device, "vkWaitSemaphores", *void(&d.vkWaitSemaphores))
        LoadDevice(instanceDispatch, device, "vkCreateFence", *void(&d.vkCreateFence))
        LoadDevice(instanceDispatch, device, "vkDestroyFence", *void(&d.vkDestroyFence))
        LoadDevice(instanceDispatch, device, "vkWaitForFences", *void(&d.vkWaitForFences))
        LoadDevice(instanceDispatch, device, "vkGetFenceStatus", *void(&d.vkGetFenceStatus))
        LoadDevice(instanceDispatch, device, "vkResetFences", *void(&d.vkResetFences))
        LoadDevice(instanceDispatch, device, "vkBeginCommandBuffer", *void(&d.vkBeginCommandBuffer))
        LoadDevice(instanceDispatch, device, "vkEndCommandBuffer", *void(&d.vkEndCommandBuffer))
        LoadDevice(instanceDispatch, device, "vkCmdPipelineBarrier2", *void(&d.vkCmdPipelineBarrier2))
        LoadDevice(instanceDispatch, device, "vkCmdClearColorImage", *void(&d.vkCmdClearColorImage))
        LoadDevice(instanceDispatch, device, "vkCmdCopyImage", *void(&d.vkCmdCopyImage))
        LoadDevice(instanceDispatch, device, "vkCmdBlitImage", *void(&d.vkCmdBlitImage))
        LoadDevice(instanceDispatch, device, "vkCmdCopyImageToBuffer", *void(&d.vkCmdCopyImageToBuffer))
        LoadDevice(instanceDispatch, device, "vkQueueSubmit2", *void(&d.vkQueueSubmit2))
        if loadTimestamps { LoadTimestampDispatch(instanceDispatch, device, ref d) }
        LoadDevice(instanceDispatch, device, "vkCreateImageView", *void(&d.vkCreateImageView))
        LoadDevice(instanceDispatch, device, "vkDestroyImageView", *void(&d.vkDestroyImageView))
        LoadDevice(instanceDispatch, device, "vkCreateShaderModule", *void(&d.vkCreateShaderModule))
        LoadDevice(instanceDispatch, device, "vkDestroyShaderModule", *void(&d.vkDestroyShaderModule))
        LoadDevice(instanceDispatch, device, "vkCreatePipelineLayout", *void(&d.vkCreatePipelineLayout))
        LoadDevice(instanceDispatch, device, "vkDestroyPipelineLayout", *void(&d.vkDestroyPipelineLayout))
        LoadDevice(instanceDispatch, device, "vkCreatePipelineCache", *void(&d.vkCreatePipelineCache))
        LoadDevice(instanceDispatch, device, "vkDestroyPipelineCache", *void(&d.vkDestroyPipelineCache))
        LoadDevice(instanceDispatch, device, "vkGetPipelineCacheData", *void(&d.vkGetPipelineCacheData))
        LoadDevice(instanceDispatch, device, "vkCreateGraphicsPipelines", *void(&d.vkCreateGraphicsPipelines))
        LoadDevice(instanceDispatch, device, "vkCreateComputePipelines", *void(&d.vkCreateComputePipelines))
        LoadDevice(instanceDispatch, device, "vkDestroyPipeline", *void(&d.vkDestroyPipeline))
        LoadDevice(instanceDispatch, device, "vkCmdBeginRendering", *void(&d.vkCmdBeginRendering))
        LoadDevice(instanceDispatch, device, "vkCmdEndRendering", *void(&d.vkCmdEndRendering))
        LoadDevice(instanceDispatch, device, "vkCmdBindPipeline", *void(&d.vkCmdBindPipeline))
        LoadDevice(instanceDispatch, device, "vkCmdPushConstants", *void(&d.vkCmdPushConstants))
        LoadDevice(instanceDispatch, device, "vkCmdDraw", *void(&d.vkCmdDraw))
        LoadDevice(instanceDispatch, device, "vkCmdDispatch", *void(&d.vkCmdDispatch))
        LoadDevice(instanceDispatch, device, "vkCmdSetViewport", *void(&d.vkCmdSetViewport))
        LoadDevice(instanceDispatch, device, "vkCmdSetScissor", *void(&d.vkCmdSetScissor))
        LoadDevice(instanceDispatch, device, "vkCreateImage", *void(&d.vkCreateImage))
        LoadDevice(instanceDispatch, device, "vkDestroyImage", *void(&d.vkDestroyImage))
        LoadDevice(instanceDispatch, device, "vkGetImageMemoryRequirements2", *void(&d.vkGetImageMemoryRequirements2))
        LoadDevice(instanceDispatch, device, "vkBindImageMemory2", *void(&d.vkBindImageMemory2))
        LoadDevice(instanceDispatch, device, "vkCreateBuffer", *void(&d.vkCreateBuffer))
        LoadDevice(instanceDispatch, device, "vkDestroyBuffer", *void(&d.vkDestroyBuffer))
        LoadDevice(instanceDispatch, device, "vkGetBufferMemoryRequirements2", *void(&d.vkGetBufferMemoryRequirements2))
        LoadDevice(instanceDispatch, device, "vkAllocateMemory", *void(&d.vkAllocateMemory))
        LoadDevice(instanceDispatch, device, "vkFreeMemory", *void(&d.vkFreeMemory))
        LoadDevice(instanceDispatch, device, "vkBindBufferMemory2", *void(&d.vkBindBufferMemory2))
        LoadDevice(instanceDispatch, device, "vkMapMemory", *void(&d.vkMapMemory))
        LoadDevice(instanceDispatch, device, "vkUnmapMemory", *void(&d.vkUnmapMemory))
        LoadDevice(instanceDispatch, device, "vkInvalidateMappedMemoryRanges", *void(&d.vkInvalidateMappedMemoryRanges))
        LoadDevice(instanceDispatch, device, "vkFlushMappedMemoryRanges", *void(&d.vkFlushMappedMemoryRanges))
        LoadDevice(instanceDispatch, device, "vkCmdCopyBuffer", *void(&d.vkCmdCopyBuffer))
        LoadDevice(instanceDispatch, device, "vkCmdCopyBufferToImage", *void(&d.vkCmdCopyBufferToImage))
        LoadDevice(instanceDispatch, device, "vkCreateBufferView", *void(&d.vkCreateBufferView))
        LoadDevice(instanceDispatch, device, "vkDestroyBufferView", *void(&d.vkDestroyBufferView))
        LoadDevice(instanceDispatch, device, "vkCreateSampler", *void(&d.vkCreateSampler))
        LoadDevice(instanceDispatch, device, "vkDestroySampler", *void(&d.vkDestroySampler))
        LoadDevice(instanceDispatch, device, "vkCreateDescriptorSetLayout", *void(&d.vkCreateDescriptorSetLayout))
        LoadDevice(instanceDispatch, device, "vkDestroyDescriptorSetLayout", *void(&d.vkDestroyDescriptorSetLayout))
        LoadDevice(instanceDispatch, device, "vkCreateDescriptorPool", *void(&d.vkCreateDescriptorPool))
        LoadDevice(instanceDispatch, device, "vkDestroyDescriptorPool", *void(&d.vkDestroyDescriptorPool))
        LoadDevice(instanceDispatch, device, "vkAllocateDescriptorSets", *void(&d.vkAllocateDescriptorSets))
        LoadDevice(instanceDispatch, device, "vkUpdateDescriptorSets", *void(&d.vkUpdateDescriptorSets))
        LoadDevice(instanceDispatch, device, "vkCmdBindDescriptorSets", *void(&d.vkCmdBindDescriptorSets))
        ResolveExternalDeviceDispatch(instanceDispatch, device, externalInfo, ref d)
        dispatch = d
        deviceWaitIdleAddress = ResolveDeviceProc(instanceDispatch, device, "vkDeviceWaitIdle")
        if deviceWaitIdleAddress == nint(0) { throw InvalidOperationException("vkDeviceWaitIdle is unavailable") }
      }

    internal func LoadTimestampDispatch(instanceDispatch VkInstanceDispatch, device VkDevice, ref dispatch VkDeviceDispatch) {
      var d = dispatch
      LoadDevice(instanceDispatch, device, "vkCreateQueryPool", *void(&d.vkCreateQueryPool))
      LoadDevice(instanceDispatch, device, "vkDestroyQueryPool", *void(&d.vkDestroyQueryPool))
      LoadDevice(instanceDispatch, device, "vkGetQueryPoolResults", *void(&d.vkGetQueryPoolResults))
      LoadDevice(instanceDispatch, device, "vkCmdResetQueryPool", *void(&d.vkCmdResetQueryPool))
      LoadDevice(instanceDispatch, device, "vkCmdWriteTimestamp2", *void(&d.vkCmdWriteTimestamp2))
      dispatch = d
    }

    internal func ResolveExternalDeviceDispatch(
      instanceDispatch VkInstanceDispatch, device VkDevice,
      externalInfo VulkanExternalExtensionInfo, ref dispatch VkDeviceDispatch) {
        var d = dispatch
        let hasMem = externalInfo.Has(VulkanExternalExtensionInfo.Memory)
        d.ExternalMemoryKinds = if !hasMem { 0u }
          else if OperatingSystem.IsWindows() { VkExternalConstants.OpaqueWin32 | VkExternalConstants.D3D11Texture | VkExternalConstants.D3D12Resource }
          else { VkExternalConstants.OpaqueFd }
        d.ForeignQueueFamily = externalInfo.Has(VulkanExternalExtensionInfo.Foreign)
        if hasMem && externalInfo.Has(VulkanExternalExtensionInfo.Dma) && externalInfo.Has(VulkanExternalExtensionInfo.Modifier)
          && TryLoadDevice(instanceDispatch, device, "vkGetMemoryFdPropertiesKHR", *void(&d.vkGetMemoryFdPropertiesKHR)) {
          d.ExternalMemoryKinds |= VkExternalConstants.DmaBuf
        }
        if OperatingSystem.IsAndroid() && externalInfo.Has(VulkanExternalExtensionInfo.Android) && d.ForeignQueueFamily
          && TryLoadDevice(instanceDispatch, device, "vkGetAndroidHardwareBufferPropertiesANDROID", *void(&d.vkGetAndroidHardwareBufferPropertiesANDROID)) {
          d.ExternalMemoryKinds |= VkExternalConstants.AndroidHardwareBuffer
        }
        d.ImageViewFormatSwizzle = externalInfo.Has(VulkanExternalExtensionInfo.Swizzle)
        if externalInfo.Has(VulkanExternalExtensionInfo.Metal)
          && TryLoadDevice(instanceDispatch, device, "vkExportMetalObjectsEXT", *void(&d.vkExportMetalObjectsEXT)) {
          var identity = VkExportMetalDeviceInfoEXT{ sType: VkConstants.VK_STRUCTURE_TYPE_EXPORT_METAL_DEVICE_INFO_EXT }
          var info = VkExportMetalObjectsInfoEXT{ sType: VkConstants.VK_STRUCTURE_TYPE_EXPORT_METAL_OBJECTS_INFO_EXT, pNext: *void(&identity) }
          d.vkExportMetalObjectsEXT(device, &info)
          d.MetalDevice = identity.mtlDevice
          d.MetalObjects = identity.mtlDevice != nint(0)
        }
        if OperatingSystem.IsWindows() && hasMem
          && !TryLoadDevice(instanceDispatch, device, "vkGetMemoryWin32HandlePropertiesKHR", *void(&d.vkGetMemoryWin32HandlePropertiesKHR)) {
          d.ExternalMemoryKinds = VkExternalConstants.OpaqueWin32
        }
        if externalInfo.Has(VulkanExternalExtensionInfo.Semaphore) {
          if OperatingSystem.IsWindows() {
            if TryLoadDevice(instanceDispatch, device, "vkImportSemaphoreWin32HandleKHR", *void(&d.vkImportSemaphoreWin32HandleKHR)) {
              d.ExternalSemaphoreKinds = VkExternalConstants.SemaphoreOpaqueWin32 | VkExternalConstants.SemaphoreD3D12Fence
            }
          } else if TryLoadDevice(instanceDispatch, device, "vkImportSemaphoreFdKHR", *void(&d.vkImportSemaphoreFdKHR)) {
            d.ExternalSemaphoreKinds = VkExternalConstants.SemaphoreOpaqueFd | VkExternalConstants.SemaphoreSyncFd
          }
        }
        dispatch = d
      }

    internal func AcquireQueues(
      dispatch VkDeviceDispatch, device VkDevice, queueSelection VulkanQueueSelection,
      out graphicsQueue VkQueue, out presentQueue VkQueue) {
        graphicsQueue = VkQueue.Null
        presentQueue = VkQueue.Null
        dispatch.vkGetDeviceQueue(device, queueSelection.GraphicsFamilyIndex, 0u, &graphicsQueue)
        if graphicsQueue == VkQueue.Null { throw InvalidOperationException("Vulkan queue acquisition failed") }
        if queueSelection.GraphicsFamilyIndex == queueSelection.PresentFamilyIndex {
          if queueSelection.GraphicsQueueCount >= 2u { dispatch.vkGetDeviceQueue(device, queueSelection.GraphicsFamilyIndex, 1u, &presentQueue) }
          if presentQueue == VkQueue.Null { presentQueue = graphicsQueue }
        } else {
          dispatch.vkGetDeviceQueue(device, queueSelection.PresentFamilyIndex, 0u, &presentQueue)
          if presentQueue == VkQueue.Null { throw InvalidOperationException("Vulkan present queue acquisition failed") }
        }
      }

    internal func CreateSecondaryDevice(
      getProcAddress nint, instance VkInstance, instanceDispatch VkInstanceDispatch,
      physicalDevice VkPhysicalDevice, queueSelection VulkanQueueSelection,
      capabilities VulkanDeviceCapabilities, accounting VulkanObjectAccounting?,
      loadTimestamps bool) VulkanSecondaryDeviceResult {
        let created = CreateDevice(getProcAddress, instance, instanceDispatch, physicalDevice, queueSelection, capabilities, accounting)
        try {
          LoadDeviceDispatch(instanceDispatch, created, capabilities.ExternalInfo, loadTimestamps,
            out var dispatch, out _, out _, capabilities.SwapchainSupported)
          return VulkanSecondaryDeviceResult(created, dispatch)
        } catch (error Exception) {
          TryDestroyDevice(getProcAddress, instance, created)
          accounting?.Release()
          rethrow
        }
      }

    internal func BootstrapHeadlessSharedRuntime(host VulkanSurfaceHost, out vulkanLoaded bool) VulkanSharedLease {
      vulkanLoaded = false
      if let existing = VulkanSharedRuntime.TryAcquire() { return existing }
      if !host.LoadVulkanLibrary() { throw InvalidOperationException("Vulkan loader initialization failed") }
      vulkanLoaded = true
      let getProcAddress = host.GetVulkanGetInstanceProcAddr()
      if getProcAddress == nint(0) {
        try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
        vulkanLoaded = false
        throw InvalidOperationException("Vulkan global procedure lookup is unavailable")
      }
      let diagnostics = VulkanDiagnostics.Create(Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS") == "1")
      let accounting = if diagnostics != nil { VulkanObjectAccounting(nil) } else { nil }
      let sharedAccounting = if accounting != nil { VulkanObjectAccounting(accounting) } else { nil }
      var softwareEligible = true
      var attempt = 0
      while true {
        attempt++
        var instance = VkInstance.Null
        var instanceDispatch = VkInstanceDispatch{}
        var instanceDestroyAvailable = false
        var validation VulkanDiagnosticsValidation?
        var validationMessenger = VkDebugUtilsMessengerEXT.Null
        var validationMessengerCreated = false
        try {
          instance = CreateInstance(getProcAddress, host, diagnostics, sharedAccounting, 0uL,
            out var instanceMaintenance, out var debugUtilsEnabled, out validation, out var enabledExtensions)
          let hasSurfaceExt = ContainsExtensionName(enabledExtensions, VkConstants.VK_KHR_SURFACE_EXTENSION_NAME)
          LoadInstanceDispatch(getProcAddress, instance, false, hasSurfaceExt, debugUtilsEnabled,
            out instanceDispatch, out instanceDestroyAvailable, out var surfaceDispatchAvailable)
          if debugUtilsEnabled {
            if let currentValidation = validation {
              var createInfo = currentValidation.CreateInfo()
              let r = instanceDispatch.vkCreateDebugUtilsMessengerEXT(instance, &createInfo, nil, &validationMessenger)
              if r == VkConstants.VK_SUCCESS && validationMessenger != VkDebugUtilsMessengerEXT.Null {
                sharedAccounting?.Allocate()
                validationMessengerCreated = true
                currentValidation.KeepAlive()
              }
            }
          }
          return SelectHeadlessDeviceAndPublish(getProcAddress, host, instance, instanceDispatch,
            instanceMaintenance, enabledExtensions, surfaceDispatchAvailable, diagnostics, debugUtilsEnabled,
            validation, validationMessenger, validationMessengerCreated, instanceDestroyAvailable,
            accounting, sharedAccounting, out softwareEligible)
        } catch (error Exception) {
          if validationMessengerCreated && instance != VkInstance.Null && instanceDispatch.vkDestroyDebugUtilsMessengerEXT != nil {
            try { instanceDispatch.vkDestroyDebugUtilsMessengerEXT(instance, validationMessenger, nil) } catch (cleanup Exception) { }
            sharedAccounting?.Release()
          }
          validation?.KeepAlive()
          if instance != VkInstance.Null {
            if instanceDestroyAvailable { try { instanceDispatch.vkDestroyInstance(instance, nil) } catch (cleanup Exception) { } }
            else { TryDestroyInstance(getProcAddress, instance) }
            sharedAccounting?.Release()
          }
          if error is VulkanDeviceUnavailableException && attempt == 1 && softwareEligible
            && host.SupportsSoftwareFallback && VulkanDrivers.TryUseSoftware(error.Message) {
            continue
          }
          try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
          vulkanLoaded = false
          rethrow
        }
      }
    }

    private func SelectHeadlessDeviceAndPublish(
      getProcAddress nint, host VulkanSurfaceHost, instance VkInstance, instanceDispatch VkInstanceDispatch,
      instanceMaintenance VulkanSwapchainMaintenanceVariant, enabledInstanceExtensions []string,
      surfaceDispatchAvailable bool, diagnostics VulkanDiagnostics?, debugUtilsEnabled bool,
      validation VulkanDiagnosticsValidation?, validationMessenger VkDebugUtilsMessengerEXT,
      validationMessengerCreated bool, instanceDestroyAvailable bool, accounting VulkanObjectAccounting?,
      sharedAccounting VulkanObjectAccounting?, out softwareEligible bool) VulkanSharedLease {
        softwareEligible = true
        let devices = EnumeratePhysicalDevices(instanceDispatch, instance)
        let properties = [devices.Length]VkPhysicalDeviceProperties
        let order = [devices.Length]int32
        let preserveOrder = ShouldPreserveLoaderDeviceOrder()
        for i in 0 ... devices.Length {
          instanceDispatch.vkGetPhysicalDeviceProperties(devices[i], &properties[i])
          order[i] = i
          if preserveOrder { continue }
          var pos = i
          while pos > 0 && DeviceRank(properties[order[pos]].deviceType) > DeviceRank(properties[order[pos - 1]].deviceType) {
            let tmp = order[pos - 1]
            order[pos - 1] = order[pos]
            order[pos] = tmp
            pos--
          }
        }
        var rejected = ""
        for index in 0 ... devices.Length {
          let candidate = devices[order[index]]
          var props = properties[order[index]]
          if props.deviceType == VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU
            && host.SupportsSoftwareFallback && VulkanDrivers.ManualLoader && !VulkanDrivers.Enabled { continue }
          if props.apiVersion < VkConstants.VK_API_VERSION_1_3 { continue }
          if !SelectQueueFamilies(instanceDispatch, candidate, false, VkSurfaceKHR.Null, out var queueSelection) { continue }
          if !HasRequiredDeviceExtensions(instanceDispatch, candidate, instanceMaintenance, out var caps, false) { continue }
          let missing = MissingRequiredFeatures(instanceDispatch, candidate, ref caps)
          if missing != "" {
            rejected += (if rejected == "" { "" } else { ", " }) + missing
            continue
          }
          var createdDevice = VkDevice.Null
          try {
            createdDevice = CreateDevice(getProcAddress, instance, instanceDispatch, candidate, queueSelection, caps, sharedAccounting)
            LoadDeviceDispatch(instanceDispatch, createdDevice, caps.ExternalInfo, diagnostics != nil,
              out var createdDispatch, out var deviceDestroyAvailable, out var deviceWaitIdleAddress, caps.SwapchainSupported)
            AcquireQueues(createdDispatch, createdDevice, queueSelection, out var gQueue, out var pQueue)
            var memProps = VkPhysicalDeviceMemoryProperties{}
            instanceDispatch.vkGetPhysicalDeviceMemoryProperties(candidate, &memProps)
            let facts = BuildDeviceFacts(&props, queueSelection.TimestampValidBits, caps.SwapchainMutableFormat, caps.IncrementalPresent)
            let lease = VulkanSharedRuntime.Create(
              instance, instanceDispatch, candidate, createdDevice, createdDispatch, gQueue, queueSelection.GraphicsFamilyIndex,
              deviceWaitIdleAddress, instanceMaintenance, caps.SwapchainMaintenanceVariant, facts, &props.pipelineCacheUUID[0],
              memProps, props.limits.maxMemoryAllocationCount, props.limits.maxStorageBufferRange, props.limits.nonCoherentAtomSize,
              props.limits.bufferImageGranularity, caps.MemoryBudgetSupported, diagnostics, debugUtilsEnabled, validation,
              validationMessenger, validationMessengerCreated, instanceDestroyAvailable, deviceDestroyAvailable, accounting,
              sharedAccounting, host, pQueue, queueSelection.PresentFamilyIndex, enabledInstanceExtensions,
              surfaceDispatchAvailable && caps.SwapchainSupported)
            lease.Runtime.Publish()
            return lease
          } catch (error Exception) {
            if !(error is VulkanDeviceUnavailableException) { softwareEligible = false }
            if createdDevice != VkDevice.Null {
              TryDestroyDevice(getProcAddress, instance, createdDevice)
              sharedAccounting?.Release()
            }
            rejected += (if rejected == "" { "" } else { ", " }) + error.Message
          }
        }
        let message = "No Vulkan physical device satisfies the Goo offscreen requirements: " + rejected
        if softwareEligible { throw VulkanDeviceUnavailableException(message) }
        throw InvalidOperationException(message)
      }
  }
}

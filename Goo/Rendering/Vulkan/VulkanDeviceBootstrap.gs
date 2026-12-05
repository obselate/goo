package Goo

import System
import System.Diagnostics
import System.Runtime.InteropServices

internal unsafe struct VulkanExternalExtensionInfo {
  var MemoryExtension string?
  var SemaphoreExtension string?
  var DmaExtension string?
  var ModifierExtension string?
  var ForeignExtension string?
  var AndroidExtension string?
  var MetalExtension string?
  var FormatModifierQueryAvailable bool
  var SwizzleSupported bool
}

internal unsafe struct VulkanDeviceCapabilities {
  var SwapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  var PortabilitySubsetSupported bool
  var MemoryBudgetSupported bool
  var SwapchainMutableFormat bool
  var IncrementalPresent bool
  var ExternalInfo VulkanExternalExtensionInfo
}

internal unsafe struct VulkanQueueSelection {
  var GraphicsFamilyIndex uint32
  var GraphicsQueueCount uint32
  var PresentFamilyIndex uint32
  var TimestampValidBits uint32
}

internal unsafe struct VulkanSecondaryDeviceResult {
  var Device VkDevice
  var Dispatch VkDeviceDispatch
  var DeviceDestroyAvailable bool
  var DeviceWaitIdleAddress nint
}

internal unsafe class VulkanDeviceBootstrap {
  private const ExternalExtensionCount int32 = 7
  private const DeviceExtensionCapacity int32 = 6 + ExternalExtensionCount

  shared {
    internal func ResolveGlobalProc(getProcAddress nint, nativeInstance VkInstance, name string) nint {
      let storage = Marshal.StringToCoTaskMemUTF8(name)
      try {
        let nullable = getProcAddress as (unmanaged[Cdecl](VkInstance, *int8) -> unmanaged[Cdecl]() -> void)?
        if nullable == nil {
          throw InvalidOperationException("Vulkan global procedure lookup has an invalid address")
        }
        let getProcAddressFunction = nullable
        let result = getProcAddressFunction(nativeInstance, *int8(storage))
        let address = result as nint?
        if address == nil {
          return nint(0)
        }
        return address
      } finally {
        Marshal.FreeCoTaskMem(storage)
      }
    }

    internal func ResolveDeviceProc(instanceDispatch VkInstanceDispatch, device VkDevice, name string) nint {
      let storage = Marshal.StringToCoTaskMemUTF8(name)
      try {
        let getDeviceProcAddr = instanceDispatch.vkGetDeviceProcAddr
        let result = getDeviceProcAddr(device, *int8(storage))
        let address = result as nint?
        if address == nil {
          return nint(0)
        }
        return address
      } finally {
        Marshal.FreeCoTaskMem(storage)
      }
    }

    internal func ExtensionNameEquals(property * VkExtensionProperties, expected string) bool {
      let expectedStorage = Marshal.StringToCoTaskMemUTF8(expected)
      try {
        let expectedPointer = *int8(expectedStorage)
        let actualPointer = property -> extensionName
        var index uint32 = 0u
        while index < VkConstants.VK_MAX_EXTENSION_NAME_SIZE {
          let actual = actualPointer[index]
          let wanted = expectedPointer[index]
          if actual != wanted {
            return false
          }
          if actual == 0 {
            return true
          }
          index = index + 1u
        }
        return false
      } finally {
        Marshal.FreeCoTaskMem(expectedStorage)
      }
    }

    internal func ContainsExtensionName(extensions []string, expected string) bool {
      var index int32 = 0
      while index < extensions.Length {
        if extensions[index] == expected {
          return true
        }
        index = index + 1
      }
      return false
    }

    internal func HasInstanceExtensionName(getProcAddress nint, expected string) bool {
      let address = ResolveGlobalProc(getProcAddress, VkInstance.Null, "vkEnumerateInstanceExtensionProperties")
      let nullable = address as (unmanaged[Cdecl](*int8, *uint32, *VkExtensionProperties) -> VkResult)?
      if nullable == nil {
        return false
      }
      let enumerate = nullable
      var count uint32 = 0u
      if enumerate(nil, &count, nil) != VkConstants.VK_SUCCESS || count == 0u {
        return false
      }
      let initialExtensions * VkExtensionProperties = stackalloc[int32(count)]VkExtensionProperties
      var extensionValues = Span[VkExtensionProperties](initialExtensions, int32(count))
      while true {
        var result VkResult
        fixed extensions * VkExtensionProperties = extensionValues {
          result = enumerate(nil, &count, extensions)
        }
        if result == VkConstants.VK_SUCCESS { break }
        if result != VkConstants.VK_INCOMPLETE { return false }
        count = 0u
        if enumerate(nil, &count, nil) != VkConstants.VK_SUCCESS || count == 0u { return false }
        if count > uint32(extensionValues.Length) {
          extensionValues = Span[VkExtensionProperties]([int32(count)]VkExtensionProperties)
        }
      }
      var index uint32 = 0u
      fixed extensions * VkExtensionProperties = extensionValues {
        while index < count {
          if ExtensionNameEquals(&extensions[index], expected) {
            return true
          }
          index = index + 1u
        }
      }
      return false
    }

    internal func ResolveInstanceMaintenanceVariant(getProcAddress nint) VulkanSwapchainMaintenanceVariant {
      if Environment.GetEnvironmentVariable("GOO_VK_DISABLE_SWAPCHAIN_MAINTENANCE") == "1" {
        return VulkanSwapchainMaintenanceVariant.None
      }
      if !HasInstanceExtensionName(getProcAddress, VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME) {
        return VulkanSwapchainMaintenanceVariant.None
      }
      if HasInstanceExtensionName(getProcAddress, VulkanWindowTargetExtensionNames.SurfaceMaintenanceKhr) {
        return VulkanSwapchainMaintenanceVariant.Khr
      }
      return if HasInstanceExtensionName(getProcAddress, VulkanWindowTargetExtensionNames.SurfaceMaintenanceExt) {
        VulkanSwapchainMaintenanceVariant.Ext
      } else {
        VulkanSwapchainMaintenanceVariant.None
      }
    }

    internal func CreateInstance(
      getProcAddress nint,
      host VulkanSurfaceHost,
      diagnostics VulkanDiagnostics?,
      sharedObjectAccounting VulkanObjectAccounting?,
      diagnosticWindowHandle uint64,
      out instanceMaintenanceVariant VulkanSwapchainMaintenanceVariant,
      out debugUtilsEnabled bool,
      out validation VulkanDiagnosticsValidation?) VkInstance {
        let requiredExtensions = host.GetVulkanInstanceExtensions()
        if host.HasPresentationSurface && requiredExtensions.Length == 0 {
          throw InvalidOperationException("Vulkan instance extensions are unavailable")
        }
        let directDrivers = VulkanDrivers.Load()
        if (directDrivers.Length != 0 || VulkanDrivers.Exclusive)
          && !HasInstanceExtensionName(getProcAddress, VkConstants.VK_LUNARG_DIRECT_DRIVER_LOADING_EXTENSION_NAME) {
          throw InvalidOperationException("Direct Vulkan drivers require VK_LUNARG_direct_driver_loading from Vulkan loader 1.3.238 or later.")
        }
        instanceMaintenanceVariant = ResolveInstanceMaintenanceVariant(getProcAddress)
        debugUtilsEnabled = diagnostics != nil
          && HasInstanceExtensionName(getProcAddress, VkConstants.VK_EXT_DEBUG_UTILS_EXTENSION_NAME)
        validation = VulkanDiagnosticsValidation.Create(diagnostics, debugUtilsEnabled)
        let surfaceMaintenanceName = if instanceMaintenanceVariant == VulkanSwapchainMaintenanceVariant.Khr {
          VulkanWindowTargetExtensionNames.SurfaceMaintenanceKhr
        } else {
          VulkanWindowTargetExtensionNames.SurfaceMaintenanceExt
        }
        let addDebugUtilsExtension = debugUtilsEnabled
          && !ContainsExtensionName(requiredExtensions, VkConstants.VK_EXT_DEBUG_UTILS_EXTENSION_NAME)
        let portabilityEnumerationEnabled = HasInstanceExtensionName(
          getProcAddress, VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME)
        let skipRequiredPortabilityEnumeration = !portabilityEnumerationEnabled
          && ContainsExtensionName(
            requiredExtensions, VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME)
        let addPortabilityEnumerationExtension = portabilityEnumerationEnabled
          && !ContainsExtensionName(
            requiredExtensions, VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME)
        var enabledExtensionCount int32 = requiredExtensions.Length - (if skipRequiredPortabilityEnumeration { 1 } else { 0 })
        if instanceMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None
          && !ContainsExtensionName(requiredExtensions, surfaceMaintenanceName) {
            enabledExtensionCount = enabledExtensionCount + 1
          }
        if instanceMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None
          && !ContainsExtensionName(requiredExtensions, VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME) {
            enabledExtensionCount = enabledExtensionCount + 1
          }
        if addDebugUtilsExtension {
          enabledExtensionCount = enabledExtensionCount + 1
        }
        if addPortabilityEnumerationExtension {
          enabledExtensionCount = enabledExtensionCount + 1
        }
        if directDrivers.Length != 0 || VulkanDrivers.Exclusive { enabledExtensionCount++ }
        var extensionStorage []nint = [enabledExtensionCount]nint
        var appNameStorage nint = nint(0)
        var engineNameStorage nint = nint(0)
        try {
          let extensionPointers * VulkanWindowTargetExtensionPointer =
            stackalloc[enabledExtensionCount]VulkanWindowTargetExtensionPointer
          var extensionIndex int32 = 0
          var requiredExtensionIndex int32 = 0
          while requiredExtensionIndex < requiredExtensions.Length {
            let requiredExtension = requiredExtensions[requiredExtensionIndex]
            requiredExtensionIndex = requiredExtensionIndex + 1
            if skipRequiredPortabilityEnumeration
              && requiredExtension == VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME {
                continue
              }
            let storage = Marshal.StringToCoTaskMemUTF8(requiredExtension)
            extensionStorage[extensionIndex] = storage
            extensionPointers[extensionIndex].Value = *int8(storage)
            extensionIndex = extensionIndex + 1
          }
          if instanceMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None
            && !ContainsExtensionName(requiredExtensions, surfaceMaintenanceName) {
              let storage = Marshal.StringToCoTaskMemUTF8(surfaceMaintenanceName)
              extensionStorage[extensionIndex] = storage
              extensionPointers[extensionIndex].Value = *int8(storage)
              extensionIndex = extensionIndex + 1
            }
          if instanceMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None
            && !ContainsExtensionName(requiredExtensions, VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME) {
              let storage = Marshal.StringToCoTaskMemUTF8(VkConstants.VK_KHR_GET_SURFACE_CAPABILITIES_2_EXTENSION_NAME)
              extensionStorage[extensionIndex] = storage
              extensionPointers[extensionIndex].Value = *int8(storage)
              extensionIndex = extensionIndex + 1
            }
          if addDebugUtilsExtension {
            let storage = Marshal.StringToCoTaskMemUTF8(VkConstants.VK_EXT_DEBUG_UTILS_EXTENSION_NAME)
            extensionStorage[extensionIndex] = storage
            extensionPointers[extensionIndex].Value = *int8(storage)
            extensionIndex = extensionIndex + 1
          }
          if addPortabilityEnumerationExtension {
            let storage = Marshal.StringToCoTaskMemUTF8(
              VkConstants.VK_KHR_PORTABILITY_ENUMERATION_EXTENSION_NAME)
            extensionStorage[extensionIndex] = storage
            extensionPointers[extensionIndex].Value = *int8(storage)
            extensionIndex = extensionIndex + 1
          }
          if directDrivers.Length != 0 || VulkanDrivers.Exclusive {
            let storage = Marshal.StringToCoTaskMemUTF8(VkConstants.VK_LUNARG_DIRECT_DRIVER_LOADING_EXTENSION_NAME)
            extensionStorage[extensionIndex] = storage
            extensionPointers[extensionIndex].Value = *int8(storage)
            extensionIndex++
          }
          appNameStorage = Marshal.StringToCoTaskMemUTF8("Goo")
          engineNameStorage = Marshal.StringToCoTaskMemUTF8("Goo")
          var applicationInfo = VkApplicationInfo{}
          applicationInfo.sType = VkConstants.VK_STRUCTURE_TYPE_APPLICATION_INFO
          applicationInfo.pApplicationName = *int8(appNameStorage)
          applicationInfo.applicationVersion = 1u
          applicationInfo.pEngineName = *int8(engineNameStorage)
          applicationInfo.engineVersion = 1u
          applicationInfo.apiVersion = VkConstants.VK_API_VERSION_1_3
          var createInfo = VkInstanceCreateInfo{}
          createInfo.sType = VkConstants.VK_STRUCTURE_TYPE_INSTANCE_CREATE_INFO
          createInfo.pApplicationInfo = &applicationInfo
          if portabilityEnumerationEnabled {
            createInfo.flags = uint32(
              VkConstants.VK_INSTANCE_CREATE_ENUMERATE_PORTABILITY_BIT_KHR)
          }
          createInfo.enabledExtensionCount = uint32(enabledExtensionCount)
          createInfo.ppEnabledExtensionNames = if enabledExtensionCount > 0 { &extensionPointers[0].Value } else { nil }
          var debugMessengerCreateInfo = VkDebugUtilsMessengerCreateInfoEXT{}
          if let currentValidation = validation {
            debugMessengerCreateInfo = currentValidation.CreateInfo()
            createInfo.pNext = *void(&debugMessengerCreateInfo)
          }
          let driverInfos * VkDirectDriverLoadingInfoLUNARG =
            stackalloc[directDrivers.Length]VkDirectDriverLoadingInfoLUNARG
          var driverList = VkDirectDriverLoadingListLUNARG{}
          if directDrivers.Length != 0 || VulkanDrivers.Exclusive {
            for index in 0 ... directDrivers.Length {
              driverInfos[index] = VkDirectDriverLoadingInfoLUNARG{}
              driverInfos[index].sType = VkConstants.VK_STRUCTURE_TYPE_DIRECT_DRIVER_LOADING_INFO_LUNARG
              driverInfos[index].pfnGetInstanceProcAddr = directDrivers[index]
            }
            driverList.sType = VkConstants.VK_STRUCTURE_TYPE_DIRECT_DRIVER_LOADING_LIST_LUNARG
            driverList.pNext = createInfo.pNext
            driverList.mode = if VulkanDrivers.Exclusive { VkConstants.VK_DIRECT_DRIVER_LOADING_MODE_EXCLUSIVE_LUNARG }
              else { VkConstants.VK_DIRECT_DRIVER_LOADING_MODE_INCLUSIVE_LUNARG }
            driverList.driverCount = uint32(directDrivers.Length)
            driverList.pDrivers = driverInfos
            createInfo.pNext = *void(&driverList)
          }
          var metalExports = VkExportMetalObjectCreateInfoEXT{
            sType: 1000311000, pNext: createInfo.pNext, exportObjectType: 1u }
          if OperatingSystem.IsMacOS() { createInfo.pNext = *void(&metalExports) }
          if let currentDiagnostics = diagnostics {
            currentDiagnostics.CaptureInstanceFacts(
              VkConstants.VK_API_VERSION_1_3,
              uint32(enabledExtensionCount),
              if debugUtilsEnabled { 1u } else { 0u })
          }
          let address = ResolveGlobalProc(getProcAddress, VkInstance.Null, "vkCreateInstance")
          let nullable = address as (unmanaged[Cdecl](*VkInstanceCreateInfo, *VkAllocationCallbacks, *VkInstance) -> VkResult)?
          if nullable == nil {
            throw InvalidOperationException("vkCreateInstance is unavailable")
          }
          let createInstance = nullable
          var createdInstance VkInstance = VkInstance.Null
          if let currentValidation = validation {
            currentValidation.DriverProbe = VulkanDrivers.ManualLoader && !VulkanDrivers.Enabled
          }
          var result VkResult
          try {
            result = createInstance(&createInfo, nil, &createdInstance)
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
          try {
            if let accounting = sharedObjectAccounting {
              accounting.Allocate()
            }
          } catch (error Exception) {
            let destroyInstance = ResolveGlobalProc(getProcAddress, createdInstance, "vkDestroyInstance") as (unmanaged[Cdecl](VkInstance, *VkAllocationCallbacks) -> void)?
            if destroyInstance != nil {
              let destroyInstanceFunction = destroyInstance
              destroyInstanceFunction(createdInstance, nil)
            }
            rethrow
          }
          if let currentValidation = validation {
            currentValidation.KeepAlive()
          }
          return createdInstance
        } finally {
          var index int32 = 0
          while index < extensionStorage.Length {
            if extensionStorage[index] != nint(0) {
              Marshal.FreeCoTaskMem(extensionStorage[index])
              extensionStorage[index] = nint(0)
            }
            index = index + 1
          }
          if appNameStorage != nint(0) {
            Marshal.FreeCoTaskMem(appNameStorage)
          }
          if engineNameStorage != nint(0) {
            Marshal.FreeCoTaskMem(engineNameStorage)
          }
        }
      }

    internal func LoadInstanceDispatch(
      getProcAddress nint,
      instance VkInstance,
      hasPresentationSurface bool,
      debugUtilsEnabled bool,
      out instanceDispatch VkInstanceDispatch,
      out instanceDestroyAvailable bool,
      out formatModifierQueryAvailable bool) {
        instanceDispatch = VkInstanceDispatch{}
        let destroyInstance = ResolveGlobalProc(getProcAddress, instance, "vkDestroyInstance") as (unmanaged[Cdecl](VkInstance, *VkAllocationCallbacks) -> void)?
        if destroyInstance == nil { throw InvalidOperationException("vkDestroyInstance is unavailable") }
        instanceDispatch.vkDestroyInstance = destroyInstance
        instanceDestroyAvailable = true
        let enumeratePhysicalDevices = ResolveGlobalProc(getProcAddress, instance, "vkEnumeratePhysicalDevices") as (unmanaged[Cdecl](VkInstance, *uint32, *VkPhysicalDevice) -> VkResult)?
        if enumeratePhysicalDevices == nil { throw InvalidOperationException("vkEnumeratePhysicalDevices is unavailable") }
        instanceDispatch.vkEnumeratePhysicalDevices = enumeratePhysicalDevices
        let getPhysicalDeviceQueueFamilyProperties = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceQueueFamilyProperties") as (unmanaged[Cdecl](VkPhysicalDevice, *uint32, *VkQueueFamilyProperties) -> void)?
        if getPhysicalDeviceQueueFamilyProperties == nil { throw InvalidOperationException("vkGetPhysicalDeviceQueueFamilyProperties is unavailable") }
        instanceDispatch.vkGetPhysicalDeviceQueueFamilyProperties = getPhysicalDeviceQueueFamilyProperties
        let getPhysicalDeviceProperties = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceProperties") as (unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceProperties) -> void)?
        if getPhysicalDeviceProperties == nil { throw InvalidOperationException("vkGetPhysicalDeviceProperties is unavailable") }
        instanceDispatch.vkGetPhysicalDeviceProperties = getPhysicalDeviceProperties
        if hasPresentationSurface {
          let getPhysicalDeviceSurfaceSupport = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceSupportKHR") as (unmanaged[Cdecl](VkPhysicalDevice, uint32, VkSurfaceKHR, *VkBool32) -> VkResult)?
          if getPhysicalDeviceSurfaceSupport == nil { throw InvalidOperationException("vkGetPhysicalDeviceSurfaceSupportKHR is unavailable") }
          instanceDispatch.vkGetPhysicalDeviceSurfaceSupportKHR = getPhysicalDeviceSurfaceSupport
          let getPhysicalDeviceSurfaceCapabilities = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceCapabilitiesKHR") as (unmanaged[Cdecl](VkPhysicalDevice, VkSurfaceKHR, *VkSurfaceCapabilitiesKHR) -> VkResult)?
          if getPhysicalDeviceSurfaceCapabilities == nil { throw InvalidOperationException("vkGetPhysicalDeviceSurfaceCapabilitiesKHR is unavailable") }
          instanceDispatch.vkGetPhysicalDeviceSurfaceCapabilitiesKHR = getPhysicalDeviceSurfaceCapabilities
          let getPhysicalDeviceSurfaceFormats = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfaceFormatsKHR") as (unmanaged[Cdecl](VkPhysicalDevice, VkSurfaceKHR, *uint32, *VkSurfaceFormatKHR) -> VkResult)?
          if getPhysicalDeviceSurfaceFormats == nil { throw InvalidOperationException("vkGetPhysicalDeviceSurfaceFormatsKHR is unavailable") }
          instanceDispatch.vkGetPhysicalDeviceSurfaceFormatsKHR = getPhysicalDeviceSurfaceFormats
          let getPhysicalDeviceSurfacePresentModes = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceSurfacePresentModesKHR") as (unmanaged[Cdecl](VkPhysicalDevice, VkSurfaceKHR, *uint32, *VkPresentModeKHR) -> VkResult)?
          if getPhysicalDeviceSurfacePresentModes == nil { throw InvalidOperationException("vkGetPhysicalDeviceSurfacePresentModesKHR is unavailable") }
          instanceDispatch.vkGetPhysicalDeviceSurfacePresentModesKHR = getPhysicalDeviceSurfacePresentModes
        }
        let getDeviceProcAddr = ResolveGlobalProc(getProcAddress, instance, "vkGetDeviceProcAddr") as (unmanaged[Cdecl](VkDevice, *int8) -> unmanaged[Cdecl]() -> void)?
        if getDeviceProcAddr == nil { throw InvalidOperationException("vkGetDeviceProcAddr is unavailable") }
        instanceDispatch.vkGetDeviceProcAddr = getDeviceProcAddr
        let getPhysicalDeviceFeatures2 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceFeatures2") as (unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceFeatures2) -> void)?
        if getPhysicalDeviceFeatures2 == nil { throw InvalidOperationException("vkGetPhysicalDeviceFeatures2 is unavailable") }
        instanceDispatch.vkGetPhysicalDeviceFeatures2 = getPhysicalDeviceFeatures2
        let enumerateDeviceExtensionProperties = ResolveGlobalProc(getProcAddress, instance, "vkEnumerateDeviceExtensionProperties") as (unmanaged[Cdecl](VkPhysicalDevice, *int8, *uint32, *VkExtensionProperties) -> VkResult)?
        if enumerateDeviceExtensionProperties == nil { throw InvalidOperationException("vkEnumerateDeviceExtensionProperties is unavailable") }
        instanceDispatch.vkEnumerateDeviceExtensionProperties = enumerateDeviceExtensionProperties
        let getPhysicalDeviceMemoryProperties = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceMemoryProperties") as (unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceMemoryProperties) -> void)?
        if getPhysicalDeviceMemoryProperties == nil { throw InvalidOperationException("vkGetPhysicalDeviceMemoryProperties is unavailable") }
        instanceDispatch.vkGetPhysicalDeviceMemoryProperties = getPhysicalDeviceMemoryProperties
        let getPhysicalDeviceMemoryProperties2 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceMemoryProperties2") as (unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceMemoryProperties2) -> void)?
        if getPhysicalDeviceMemoryProperties2 == nil { throw InvalidOperationException("vkGetPhysicalDeviceMemoryProperties2 is unavailable") }
        instanceDispatch.vkGetPhysicalDeviceMemoryProperties2 = getPhysicalDeviceMemoryProperties2
        let getPhysicalDeviceFormatProperties = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceFormatProperties") as (unmanaged[Cdecl](VkPhysicalDevice, VkFormat, *VkFormatProperties) -> void)?
        if getPhysicalDeviceFormatProperties == nil { throw InvalidOperationException("vkGetPhysicalDeviceFormatProperties is unavailable") }
        instanceDispatch.vkGetPhysicalDeviceFormatProperties = getPhysicalDeviceFormatProperties

        let properties2 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceProperties2") as (unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceProperties2) -> void)?
        if properties2 != nil { instanceDispatch.vkGetPhysicalDeviceProperties2 = properties2 }
        let formats2 = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceImageFormatProperties2") as (unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceImageFormatInfo2, *VkImageFormatProperties2) -> VkResult)?
        if formats2 != nil { instanceDispatch.vkGetPhysicalDeviceImageFormatProperties2 = formats2 }
        let modifierFormats = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceFormatProperties2") as (unmanaged[Cdecl](VkPhysicalDevice, VkFormat, *VkFormatProperties2) -> void)?
        formatModifierQueryAvailable = modifierFormats != nil
        if modifierFormats != nil { instanceDispatch.vkGetPhysicalDeviceFormatProperties2 = modifierFormats }
        let semaphores = ResolveGlobalProc(getProcAddress, instance, "vkGetPhysicalDeviceExternalSemaphoreProperties") as (unmanaged[Cdecl](VkPhysicalDevice, *VkPhysicalDeviceExternalSemaphoreInfo, *VkExternalSemaphoreProperties) -> void)?
        if semaphores != nil { instanceDispatch.vkGetPhysicalDeviceExternalSemaphoreProperties = semaphores }

        let createDevice = ResolveGlobalProc(getProcAddress, instance, "vkCreateDevice") as (unmanaged[Cdecl](VkPhysicalDevice, *VkDeviceCreateInfo, *VkAllocationCallbacks, *VkDevice) -> VkResult)?
        if createDevice == nil { throw InvalidOperationException("vkCreateDevice is unavailable") }
        instanceDispatch.vkCreateDevice = createDevice
        if debugUtilsEnabled {
          let createMessenger = ResolveGlobalProc(getProcAddress, instance, "vkCreateDebugUtilsMessengerEXT") as (unmanaged[Cdecl](VkInstance, *VkDebugUtilsMessengerCreateInfoEXT, *VkAllocationCallbacks, *VkDebugUtilsMessengerEXT) -> VkResult)?
          if createMessenger == nil { throw InvalidOperationException("vkCreateDebugUtilsMessengerEXT is unavailable") }
          instanceDispatch.vkCreateDebugUtilsMessengerEXT = createMessenger
          let destroyMessenger = ResolveGlobalProc(getProcAddress, instance, "vkDestroyDebugUtilsMessengerEXT") as (unmanaged[Cdecl](VkInstance, VkDebugUtilsMessengerEXT, *VkAllocationCallbacks) -> void)?
          if destroyMessenger == nil { throw InvalidOperationException("vkDestroyDebugUtilsMessengerEXT is unavailable") }
          instanceDispatch.vkDestroyDebugUtilsMessengerEXT = destroyMessenger
        }
      }

    internal func SelectQueueFamilies(
      instanceDispatch VkInstanceDispatch,
      candidate VkPhysicalDevice,
      hasPresentationSurface bool,
      surface VkSurfaceKHR,
      out selection VulkanQueueSelection) bool {
        selection = VulkanQueueSelection{}
        var count uint32 = 0u
        let getProperties = instanceDispatch.vkGetPhysicalDeviceQueueFamilyProperties
        getProperties(candidate, &count, nil)
        if count == 0u {
          return false
        }
        let families * VkQueueFamilyProperties = stackalloc[int32(count)]VkQueueFamilyProperties
        getProperties(candidate, &count, families)

        var firstGraphicsFamily uint32 = uint32.MaxValue
        var firstGraphicsQueueCount uint32 = 0u
        var firstGraphicsTimestampBits uint32 = 0u
        var firstPresentFamily uint32 = uint32.MaxValue

        var familyIndex uint32 = 0u
        while familyIndex < count {
          let family = families[familyIndex]
          let isGraphicsCompute = family.queueCount > 0u
            && (family.queueFlags & uint32(VkConstants.VK_QUEUE_GRAPHICS_BIT)) != 0u
            && (family.queueFlags & uint32(VkConstants.VK_QUEUE_COMPUTE_BIT)) != 0u
          if isGraphicsCompute && firstGraphicsFamily == uint32.MaxValue {
            firstGraphicsFamily = familyIndex
            firstGraphicsQueueCount = family.queueCount
            firstGraphicsTimestampBits = family.timestampValidBits
          }
          if !hasPresentationSurface {
            if isGraphicsCompute {
              selection.GraphicsFamilyIndex = familyIndex
              selection.GraphicsQueueCount = family.queueCount
              selection.PresentFamilyIndex = familyIndex
              selection.TimestampValidBits = family.timestampValidBits
              return true
            }
            familyIndex = familyIndex + 1u
            continue
          }
          if family.queueCount > 0u {
            var supported VkBool32 = VkConstants.VK_FALSE
            let surfaceSupport = instanceDispatch.vkGetPhysicalDeviceSurfaceSupportKHR
            let supportResult = surfaceSupport(candidate, familyIndex, surface, &supported)
            if supportResult == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
              throw ExternalException("Vulkan surface was lost during device selection", int32(supportResult))
            }
            if supportResult == VkConstants.VK_SUCCESS && supported == VkConstants.VK_TRUE {
              if firstPresentFamily == uint32.MaxValue {
                firstPresentFamily = familyIndex
              }
              if isGraphicsCompute {
                selection.GraphicsFamilyIndex = familyIndex
                selection.GraphicsQueueCount = family.queueCount
                selection.PresentFamilyIndex = familyIndex
                selection.TimestampValidBits = family.timestampValidBits
                return true
              }
            }
          }
          familyIndex = familyIndex + 1u
        }
        if hasPresentationSurface && firstGraphicsFamily != uint32.MaxValue && firstPresentFamily != uint32.MaxValue {
          selection.GraphicsFamilyIndex = firstGraphicsFamily
          selection.GraphicsQueueCount = firstGraphicsQueueCount
          selection.PresentFamilyIndex = firstPresentFamily
          selection.TimestampValidBits = firstGraphicsTimestampBits
          return true
        }
        return false
      }

    internal func DiscoverExternalExtension(extension * VkExtensionProperties, ref info VulkanExternalExtensionInfo) {
      if OperatingSystem.IsMacOS() {
        if ExtensionNameEquals(extension, "VK_EXT_metal_objects") { info.MetalExtension = "VK_EXT_metal_objects" }
        return
      }
      let memoryName = if OperatingSystem.IsWindows() { "VK_KHR_external_memory_win32" } else { "VK_KHR_external_memory_fd" }
      let semaphoreName = if OperatingSystem.IsWindows() { "VK_KHR_external_semaphore_win32" } else { "VK_KHR_external_semaphore_fd" }
      if !OperatingSystem.IsWindows() && !OperatingSystem.IsLinux() && !OperatingSystem.IsAndroid() { return }
      if ExtensionNameEquals(extension, memoryName) { info.MemoryExtension = memoryName }
      if ExtensionNameEquals(extension, semaphoreName) { info.SemaphoreExtension = semaphoreName }
      if OperatingSystem.IsLinux() {
        if ExtensionNameEquals(extension, "VK_EXT_external_memory_dma_buf") { info.DmaExtension = "VK_EXT_external_memory_dma_buf" }
        if ExtensionNameEquals(extension, "VK_EXT_image_drm_format_modifier") { info.ModifierExtension = "VK_EXT_image_drm_format_modifier" }
        if ExtensionNameEquals(extension, "VK_EXT_queue_family_foreign") { info.ForeignExtension = "VK_EXT_queue_family_foreign" }
      } else if OperatingSystem.IsAndroid() {
        if ExtensionNameEquals(extension, "VK_EXT_queue_family_foreign") { info.ForeignExtension = "VK_EXT_queue_family_foreign" }
        if ExtensionNameEquals(extension, "VK_ANDROID_external_memory_android_hardware_buffer") { info.AndroidExtension = "VK_ANDROID_external_memory_android_hardware_buffer" }
      }
    }

    internal func HasRequiredDeviceExtensions(
      instanceDispatch VkInstanceDispatch,
      candidate VkPhysicalDevice,
      instanceMaintenanceVariant VulkanSwapchainMaintenanceVariant,
      formatModifierQueryAvailable bool,
      out capabilities VulkanDeviceCapabilities) bool {
        capabilities = VulkanDeviceCapabilities{}
        capabilities.ExternalInfo.FormatModifierQueryAvailable = formatModifierQueryAvailable
        capabilities.ExternalInfo.SwizzleSupported = true
        var count uint32 = 0u
        let enumerate = instanceDispatch.vkEnumerateDeviceExtensionProperties
        if enumerate(candidate, nil, &count, nil) != VkConstants.VK_SUCCESS || count == 0u {
          return false
        }
        let initialExtensions * VkExtensionProperties = stackalloc[int32(count)]VkExtensionProperties
        var extensionValues = Span[VkExtensionProperties](initialExtensions, int32(count))
        while true {
          var result VkResult
          fixed extensions * VkExtensionProperties = extensionValues {
            result = enumerate(candidate, nil, &count, extensions)
          }
          if result == VkConstants.VK_SUCCESS { break }
          if result != VkConstants.VK_INCOMPLETE { return false }
          count = 0u
          if enumerate(candidate, nil, &count, nil) != VkConstants.VK_SUCCESS || count == 0u { return false }
          if count > uint32(extensionValues.Length) {
            extensionValues = Span[VkExtensionProperties]([int32(count)]VkExtensionProperties)
          }
        }
        var hasSwapchain = false
        var hasMaintenanceExt = false
        var hasMaintenanceKhr = false
        var hasPortabilitySubset = false
        var hasMemoryBudget = false
        var index uint32 = 0u
        fixed extensions * VkExtensionProperties = extensionValues {
          while index < count {
            DiscoverExternalExtension(&extensions[index], ref capabilities.ExternalInfo)
            if ExtensionNameEquals(&extensions[index], VkConstants.VK_KHR_SWAPCHAIN_EXTENSION_NAME) {
              hasSwapchain = true
            }
            if ExtensionNameEquals(&extensions[index], VulkanWindowTargetExtensionNames.SwapchainMaintenanceExt) {
              hasMaintenanceExt = true
            }
            if ExtensionNameEquals(&extensions[index], VulkanWindowTargetExtensionNames.SwapchainMaintenanceKhr) {
              hasMaintenanceKhr = true
            }
            if ExtensionNameEquals(&extensions[index], VkConstants.VK_KHR_PORTABILITY_SUBSET_EXTENSION_NAME) {
              hasPortabilitySubset = true
            }
            if ExtensionNameEquals(&extensions[index], VkConstants.VK_EXT_MEMORY_BUDGET_EXTENSION_NAME) {
              hasMemoryBudget = true
            }
            if ExtensionNameEquals(&extensions[index], VulkanWindowTargetExtensionNames.SwapchainMutableFormat) {
              capabilities.SwapchainMutableFormat = true
            }
            if ExtensionNameEquals(&extensions[index], VulkanWindowTargetExtensionNames.IncrementalPresentKhr) {
              capabilities.IncrementalPresent = true
            }
            index = index + 1u
          }
        }
        if instanceMaintenanceVariant == VulkanSwapchainMaintenanceVariant.Khr && hasMaintenanceKhr {
          capabilities.SwapchainMaintenanceVariant = VulkanSwapchainMaintenanceVariant.Khr
        } else if instanceMaintenanceVariant == VulkanSwapchainMaintenanceVariant.Ext && hasMaintenanceExt {
          capabilities.SwapchainMaintenanceVariant = VulkanSwapchainMaintenanceVariant.Ext
        }
        if !hasSwapchain {
          return false
        }
        if capabilities.ExternalInfo.DmaExtension != nil && capabilities.ExternalInfo.MemoryExtension == nil {
          capabilities.ExternalInfo.DmaExtension = nil
        }
        if capabilities.ExternalInfo.AndroidExtension != nil && capabilities.ExternalInfo.ForeignExtension == nil {
          capabilities.ExternalInfo.AndroidExtension = nil
        }
        capabilities.PortabilitySubsetSupported = hasPortabilitySubset
        capabilities.MemoryBudgetSupported = hasMemoryBudget
        return true
      }

    internal func MissingRequiredFeatures(
      instanceDispatch VkInstanceDispatch,
      candidate VkPhysicalDevice,
      ref capabilities VulkanDeviceCapabilities) string {
        var features2 = VkPhysicalDeviceFeatures2{}
        var features12 = VkPhysicalDeviceVulkan12Features{}
        var features13 = VkPhysicalDeviceVulkan13Features{}
        var maintenance = VkPhysicalDeviceSwapchainMaintenance1FeaturesEXT{}
        features2.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2
        features2.pNext = *void(&features12)
        features12.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES
        features12.pNext = *void(&features13)
        features13.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES
        if capabilities.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None {
          features13.pNext = *void(&maintenance)
          maintenance.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT
        }
        var portability = VkPhysicalDevicePortabilitySubsetFeaturesKHR{ sType: 1000163000, pNext: features13.pNext }
        if capabilities.PortabilitySubsetSupported { features13.pNext = *void(&portability) }
        let getFeatures = instanceDispatch.vkGetPhysicalDeviceFeatures2
        getFeatures(candidate, &features2)
        capabilities.ExternalInfo.SwizzleSupported = !capabilities.PortabilitySubsetSupported || portability.imageViewFormatSwizzle != 0u
        let maintenanceSupported = capabilities.SwapchainMaintenanceVariant == VulkanSwapchainMaintenanceVariant.None
          || maintenance.swapchainMaintenance1 == VkConstants.VK_TRUE
        var textFormatProperties = VkFormatProperties{}
        let getFormatProperties = instanceDispatch.vkGetPhysicalDeviceFormatProperties
        getFormatProperties(candidate, VkConstants.VK_FORMAT_R16G16B16A16_SINT,
          &textFormatProperties)
        let textBufferSupported = (textFormatProperties.bufferFeatures
          & uint32(VkConstants.VK_FORMAT_FEATURE_UNIFORM_TEXEL_BUFFER_BIT)) != 0u
        if features12.timelineSemaphore != VkConstants.VK_TRUE { return "timeline semaphores unavailable" }
        if features13.synchronization2 != VkConstants.VK_TRUE { return "synchronization2 unavailable" }
        if features13.dynamicRendering != VkConstants.VK_TRUE { return "dynamic rendering unavailable" }
        if features13.shaderDemoteToHelperInvocation != VkConstants.VK_TRUE { return "shaderDemoteToHelperInvocation unavailable" }
        if !textBufferSupported { return "required text format unavailable" }
        if !maintenanceSupported { return "swapchain maintenance unavailable" }
        return ""
      }

    internal func ResolveTextAtlasByteSize(maxAtlasBytes uint64, diagnostics VulkanDiagnostics?) uint64 {
      var atlasByteSize = maxAtlasBytes < 1048576uL ? maxAtlasBytes : 1048576uL
      if diagnostics == nil
        || Environment.GetEnvironmentVariable("GOO_TEXT_ATLAS_SMOKE") != "1" {
        return atlasByteSize
      }
      let overrideValue = Environment.GetEnvironmentVariable("GOO_VK_TEXT_ATLAS_BYTES")
      if overrideValue != nil && overrideValue != "" {
        try {
          let requested = UInt64.Parse(overrideValue)
          if requested >= 8192uL && requested <= 1048576uL && requested <= maxAtlasBytes {
            let aligned = requested - (requested % 8uL)
            if aligned >= 8192uL {
              atlasByteSize = aligned
            }
          }
        } catch (error Exception) { }
      }
      return atlasByteSize
    }

    internal func ResolveTextAtlasMaxByteSize(maxAtlasBytes uint64, initialByteSize uint64,
      diagnostics VulkanDiagnostics?) uint64 {
        if diagnostics != nil
          && Environment.GetEnvironmentVariable("GOO_TEXT_ATLAS_SMOKE") == "1" {
          let overrideValue = Environment.GetEnvironmentVariable("GOO_VK_TEXT_ATLAS_BYTES")
          if overrideValue != nil && overrideValue != "" {
            return initialByteSize
          }
        }
        let capped = maxAtlasBytes < uint64(VulkanTextAtlasSet.MaxGrowableAtlasByteSize)
          ? maxAtlasBytes
          : uint64(VulkanTextAtlasSet.MaxGrowableAtlasByteSize)
        return capped < initialByteSize ? initialByteSize : capped
      }

    internal func DeviceRank(deviceType int32) int32 {
      if deviceType == int32(VkConstants.VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU) { return 5 }
      if deviceType == int32(VkConstants.VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU) { return 4 }
      if deviceType == int32(VkConstants.VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU) { return 3 }
      if deviceType == int32(VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU) { return 1 }
      return 2
    }

    internal func MaintenanceDeviceExtensionName(variant VulkanSwapchainMaintenanceVariant) string {
      if variant == VulkanSwapchainMaintenanceVariant.Khr {
        return VulkanWindowTargetExtensionNames.SwapchainMaintenanceKhr
      }
      return VulkanWindowTargetExtensionNames.SwapchainMaintenanceExt
    }

    internal func CreateDevice(
      getProcAddress nint,
      instance VkInstance,
      instanceDispatch VkInstanceDispatch,
      physicalDevice VkPhysicalDevice,
      queueSelection VulkanQueueSelection,
      capabilities VulkanDeviceCapabilities,
      sharedObjectAccounting VulkanObjectAccounting?) VkDevice {
        var features2 = VkPhysicalDeviceFeatures2{}
        var features12 = VkPhysicalDeviceVulkan12Features{}
        var features13 = VkPhysicalDeviceVulkan13Features{}
        var maintenance = VkPhysicalDeviceSwapchainMaintenance1FeaturesEXT{}
        features2.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_FEATURES_2
        features2.pNext = *void(&features12)
        features12.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_2_FEATURES
        features12.pNext = *void(&features13)
        features12.timelineSemaphore = VkConstants.VK_TRUE
        features13.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_VULKAN_1_3_FEATURES
        features13.synchronization2 = VkConstants.VK_TRUE
        features13.dynamicRendering = VkConstants.VK_TRUE
        features13.shaderDemoteToHelperInvocation = VkConstants.VK_TRUE
        if capabilities.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None {
          features13.pNext = *void(&maintenance)
          maintenance.sType = VkConstants.VK_STRUCTURE_TYPE_PHYSICAL_DEVICE_SWAPCHAIN_MAINTENANCE_1_FEATURES_EXT
          maintenance.swapchainMaintenance1 = VkConstants.VK_TRUE
        }
        var portability = VkPhysicalDevicePortabilitySubsetFeaturesKHR{
          sType: 1000163000, pNext: features13.pNext,
          imageViewFormatSwizzle: if capabilities.ExternalInfo.SwizzleSupported { VkConstants.VK_TRUE } else { VkConstants.VK_FALSE } }
        if capabilities.PortabilitySubsetSupported { features13.pNext = *void(&portability) }
        let priorities * float32 = stackalloc[2]float32{1.0F, 1.0F}
        let queueInfos * VkDeviceQueueCreateInfo = stackalloc[2]VkDeviceQueueCreateInfo
        var queueInfoCount uint32 = 1u
        if queueSelection.GraphicsFamilyIndex == queueSelection.PresentFamilyIndex {
          queueInfos[0] = VkDeviceQueueCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
            queueFamilyIndex: queueSelection.GraphicsFamilyIndex,
            queueCount: if queueSelection.GraphicsQueueCount >= 2u { 2u } else { 1u },
            pQueuePriorities: priorities,
          }
        } else {
          queueInfoCount = 2u
          queueInfos[0] = VkDeviceQueueCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
            queueFamilyIndex: queueSelection.GraphicsFamilyIndex,
            queueCount: 1u,
            pQueuePriorities: priorities,
          }
          queueInfos[1] = VkDeviceQueueCreateInfo{
            sType: VkConstants.VK_STRUCTURE_TYPE_DEVICE_QUEUE_CREATE_INFO,
            queueFamilyIndex: queueSelection.PresentFamilyIndex,
            queueCount: 1u,
            pQueuePriorities: priorities,
          }
        }
        var extensionStorage []nint = [DeviceExtensionCapacity]nint
        try {
          extensionStorage[0] = Marshal.StringToCoTaskMemUTF8(VkConstants.VK_KHR_SWAPCHAIN_EXTENSION_NAME)
          let extensionPointers * VulkanWindowTargetExtensionPointer = stackalloc[DeviceExtensionCapacity]VulkanWindowTargetExtensionPointer
          extensionPointers[0].Value = *int8(extensionStorage[0])
          var deviceExtensionCount uint32 = 1u
          if capabilities.PortabilitySubsetSupported {
            let extensionIndex = int32(deviceExtensionCount)
            extensionStorage[extensionIndex] = Marshal.StringToCoTaskMemUTF8(
              VkConstants.VK_KHR_PORTABILITY_SUBSET_EXTENSION_NAME)
            extensionPointers[extensionIndex].Value = *int8(extensionStorage[extensionIndex])
            deviceExtensionCount = deviceExtensionCount + 1u
          }
          if capabilities.SwapchainMaintenanceVariant != VulkanSwapchainMaintenanceVariant.None {
            let extensionIndex = int32(deviceExtensionCount)
            extensionStorage[extensionIndex] = Marshal.StringToCoTaskMemUTF8(
              MaintenanceDeviceExtensionName(capabilities.SwapchainMaintenanceVariant))
            extensionPointers[extensionIndex].Value = *int8(extensionStorage[extensionIndex])
            deviceExtensionCount = deviceExtensionCount + 1u
          }
          if capabilities.MemoryBudgetSupported {
            let extensionIndex = int32(deviceExtensionCount)
            extensionStorage[extensionIndex] = Marshal.StringToCoTaskMemUTF8(VkConstants.VK_EXT_MEMORY_BUDGET_EXTENSION_NAME)
            extensionPointers[extensionIndex].Value = *int8(extensionStorage[extensionIndex])
            deviceExtensionCount = deviceExtensionCount + 1u
          }
          if capabilities.SwapchainMutableFormat {
            let extensionIndex = int32(deviceExtensionCount)
            extensionStorage[extensionIndex] = Marshal.StringToCoTaskMemUTF8(VulkanWindowTargetExtensionNames.SwapchainMutableFormat)
            extensionPointers[extensionIndex].Value = *int8(extensionStorage[extensionIndex])
            deviceExtensionCount++
          }
          if capabilities.IncrementalPresent {
            let extensionIndex = int32(deviceExtensionCount)
            extensionStorage[extensionIndex] = Marshal.StringToCoTaskMemUTF8(VulkanWindowTargetExtensionNames.IncrementalPresentKhr)
            extensionPointers[extensionIndex].Value = *int8(extensionStorage[extensionIndex])
            deviceExtensionCount++
          }
          for externalIndex in 0 ... ExternalExtensionCount {
            let extension = switch externalIndex {
              case 0: capabilities.ExternalInfo.MemoryExtension
              case 1: capabilities.ExternalInfo.SemaphoreExtension
              case 2: capabilities.ExternalInfo.DmaExtension
              case 3: capabilities.ExternalInfo.ModifierExtension
              case 4: capabilities.ExternalInfo.ForeignExtension
              case 5: capabilities.ExternalInfo.AndroidExtension
              default: capabilities.ExternalInfo.MetalExtension
            }
            if extension == nil || extension == "" { continue }
            let extensionIndex = int32(deviceExtensionCount)
            extensionStorage[extensionIndex] = Marshal.StringToCoTaskMemUTF8(extension)
            extensionPointers[extensionIndex].Value = *int8(extensionStorage[extensionIndex])
            deviceExtensionCount++
          }
          var createInfo = VkDeviceCreateInfo{}
          createInfo.sType = VkConstants.VK_STRUCTURE_TYPE_DEVICE_CREATE_INFO
          createInfo.pNext = *void(&features2)
          createInfo.queueCreateInfoCount = queueInfoCount
          createInfo.pQueueCreateInfos = queueInfos
          createInfo.enabledExtensionCount = deviceExtensionCount
          createInfo.ppEnabledExtensionNames = &extensionPointers[0].Value
          let createDevice = instanceDispatch.vkCreateDevice
          var createdDevice VkDevice = VkDevice.Null
          let result = createDevice(physicalDevice, &createInfo, nil, &createdDevice)
          if result != VkConstants.VK_SUCCESS || createdDevice == VkDevice.Null {
            throw VulkanDeviceUnavailableException("vkCreateDevice failed: " + result.ToString())
          }
          try {
            if let accounting = sharedObjectAccounting {
              accounting.Allocate()
            }
          } catch (error Exception) {
            let destroyDevice = ResolveGlobalProc(getProcAddress, instance, "vkDestroyDevice") as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
            if destroyDevice != nil {
              let destroyDeviceFunction = destroyDevice
              destroyDeviceFunction(createdDevice, nil)
            }
            rethrow
          }
          return createdDevice
        } finally {
          var index int32 = 0
          while index < extensionStorage.Length {
            if extensionStorage[index] != nint(0) {
              Marshal.FreeCoTaskMem(extensionStorage[index])
              extensionStorage[index] = nint(0)
            }
            index = index + 1
          }
        }
      }

    internal func LoadDeviceDispatch(
      instanceDispatch VkInstanceDispatch,
      device VkDevice,
      externalInfo VulkanExternalExtensionInfo,
      loadTimestamps bool,
      out dispatch VkDeviceDispatch,
      out deviceDestroyAvailable bool,
      out deviceWaitIdleAddress nint) {
        dispatch = VkDeviceDispatch{}
        let destroyDevice = ResolveDeviceProc(instanceDispatch, device, "vkDestroyDevice") as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
        if destroyDevice == nil { throw InvalidOperationException("vkDestroyDevice is unavailable") }
        dispatch.vkDestroyDevice = destroyDevice
        deviceDestroyAvailable = true
        let getDeviceQueue = ResolveDeviceProc(instanceDispatch, device, "vkGetDeviceQueue") as (unmanaged[Cdecl](VkDevice, uint32, uint32, *VkQueue) -> void)?
        if getDeviceQueue == nil { throw InvalidOperationException("vkGetDeviceQueue is unavailable") }
        dispatch.vkGetDeviceQueue = getDeviceQueue
        let createSwapchain = ResolveDeviceProc(instanceDispatch, device, "vkCreateSwapchainKHR") as (unmanaged[Cdecl](VkDevice, *VkSwapchainCreateInfoKHR, *VkAllocationCallbacks, *VkSwapchainKHR) -> VkResult)?
        if createSwapchain == nil { throw InvalidOperationException("vkCreateSwapchainKHR is unavailable") }
        dispatch.vkCreateSwapchainKHR = createSwapchain
        let destroySwapchain = ResolveDeviceProc(instanceDispatch, device, "vkDestroySwapchainKHR") as (unmanaged[Cdecl](VkDevice, VkSwapchainKHR, *VkAllocationCallbacks) -> void)?
        if destroySwapchain == nil { throw InvalidOperationException("vkDestroySwapchainKHR is unavailable") }
        dispatch.vkDestroySwapchainKHR = destroySwapchain
        let getSwapchainImages = ResolveDeviceProc(instanceDispatch, device, "vkGetSwapchainImagesKHR") as (unmanaged[Cdecl](VkDevice, VkSwapchainKHR, *uint32, *VkImage) -> VkResult)?
        if getSwapchainImages == nil { throw InvalidOperationException("vkGetSwapchainImagesKHR is unavailable") }
        dispatch.vkGetSwapchainImagesKHR = getSwapchainImages
        let createCommandPool = ResolveDeviceProc(instanceDispatch, device, "vkCreateCommandPool") as (unmanaged[Cdecl](VkDevice, *VkCommandPoolCreateInfo, *VkAllocationCallbacks, *VkCommandPool) -> VkResult)?
        if createCommandPool == nil { throw InvalidOperationException("vkCreateCommandPool is unavailable") }
        dispatch.vkCreateCommandPool = createCommandPool
        let destroyCommandPool = ResolveDeviceProc(instanceDispatch, device, "vkDestroyCommandPool") as (unmanaged[Cdecl](VkDevice, VkCommandPool, *VkAllocationCallbacks) -> void)?
        if destroyCommandPool == nil { throw InvalidOperationException("vkDestroyCommandPool is unavailable") }
        dispatch.vkDestroyCommandPool = destroyCommandPool
        let allocateCommandBuffers = ResolveDeviceProc(instanceDispatch, device, "vkAllocateCommandBuffers") as (unmanaged[Cdecl](VkDevice, *VkCommandBufferAllocateInfo, *VkCommandBuffer) -> VkResult)?
        if allocateCommandBuffers == nil { throw InvalidOperationException("vkAllocateCommandBuffers is unavailable") }
        dispatch.vkAllocateCommandBuffers = allocateCommandBuffers
        let freeCommandBuffers = ResolveDeviceProc(instanceDispatch, device, "vkFreeCommandBuffers") as (unmanaged[Cdecl](VkDevice, VkCommandPool, uint32, *VkCommandBuffer) -> void)?
        if freeCommandBuffers == nil { throw InvalidOperationException("vkFreeCommandBuffers is unavailable") }
        dispatch.vkFreeCommandBuffers = freeCommandBuffers
        let resetCommandBuffer = ResolveDeviceProc(instanceDispatch, device, "vkResetCommandBuffer") as (unmanaged[Cdecl](VkCommandBuffer, VkCommandBufferResetFlags) -> VkResult)?
        if resetCommandBuffer == nil { throw InvalidOperationException("vkResetCommandBuffer is unavailable") }
        dispatch.vkResetCommandBuffer = resetCommandBuffer
        let createSemaphore = ResolveDeviceProc(instanceDispatch, device, "vkCreateSemaphore") as (unmanaged[Cdecl](VkDevice, *VkSemaphoreCreateInfo, *VkAllocationCallbacks, *VkSemaphore) -> VkResult)?
        if createSemaphore == nil { throw InvalidOperationException("vkCreateSemaphore is unavailable") }
        dispatch.vkCreateSemaphore = createSemaphore
        let destroySemaphore = ResolveDeviceProc(instanceDispatch, device, "vkDestroySemaphore") as (unmanaged[Cdecl](VkDevice, VkSemaphore, *VkAllocationCallbacks) -> void)?
        if destroySemaphore == nil { throw InvalidOperationException("vkDestroySemaphore is unavailable") }
        dispatch.vkDestroySemaphore = destroySemaphore
        let getSemaphoreCounterValue = ResolveDeviceProc(instanceDispatch, device, "vkGetSemaphoreCounterValue") as (unmanaged[Cdecl](VkDevice, VkSemaphore, *uint64) -> VkResult)?
        if getSemaphoreCounterValue == nil { throw InvalidOperationException("vkGetSemaphoreCounterValue is unavailable") }
        dispatch.vkGetSemaphoreCounterValue = getSemaphoreCounterValue
        let waitSemaphores = ResolveDeviceProc(instanceDispatch, device, "vkWaitSemaphores") as (unmanaged[Cdecl](VkDevice, *VkSemaphoreWaitInfo, uint64) -> VkResult)?
        if waitSemaphores == nil { throw InvalidOperationException("vkWaitSemaphores is unavailable") }
        dispatch.vkWaitSemaphores = waitSemaphores
        let createFence = ResolveDeviceProc(instanceDispatch, device, "vkCreateFence") as (unmanaged[Cdecl](VkDevice, *VkFenceCreateInfo, *VkAllocationCallbacks, *VkFence) -> VkResult)?
        if createFence == nil { throw InvalidOperationException("vkCreateFence is unavailable") }
        dispatch.vkCreateFence = createFence
        let destroyFence = ResolveDeviceProc(instanceDispatch, device, "vkDestroyFence") as (unmanaged[Cdecl](VkDevice, VkFence, *VkAllocationCallbacks) -> void)?
        if destroyFence == nil { throw InvalidOperationException("vkDestroyFence is unavailable") }
        dispatch.vkDestroyFence = destroyFence
        let waitForFences = ResolveDeviceProc(instanceDispatch, device, "vkWaitForFences") as (unmanaged[Cdecl](VkDevice, uint32, *VkFence, VkBool32, uint64) -> VkResult)?
        if waitForFences == nil { throw InvalidOperationException("vkWaitForFences is unavailable") }
        dispatch.vkWaitForFences = waitForFences
        let getFenceStatus = ResolveDeviceProc(instanceDispatch, device, "vkGetFenceStatus") as (unmanaged[Cdecl](VkDevice, VkFence) -> VkResult)?
        if getFenceStatus == nil { throw InvalidOperationException("vkGetFenceStatus is unavailable") }
        dispatch.vkGetFenceStatus = getFenceStatus
        let resetFences = ResolveDeviceProc(instanceDispatch, device, "vkResetFences") as (unmanaged[Cdecl](VkDevice, uint32, *VkFence) -> VkResult)?
        if resetFences == nil { throw InvalidOperationException("vkResetFences is unavailable") }
        dispatch.vkResetFences = resetFences
        let acquireNextImage = ResolveDeviceProc(instanceDispatch, device, "vkAcquireNextImageKHR") as (unmanaged[Cdecl](VkDevice, VkSwapchainKHR, uint64, VkSemaphore, VkFence, *uint32) -> VkResult)?
        if acquireNextImage == nil { throw InvalidOperationException("vkAcquireNextImageKHR is unavailable") }
        dispatch.vkAcquireNextImageKHR = acquireNextImage
        let beginCommandBuffer = ResolveDeviceProc(instanceDispatch, device, "vkBeginCommandBuffer") as (unmanaged[Cdecl](VkCommandBuffer, *VkCommandBufferBeginInfo) -> VkResult)?
        if beginCommandBuffer == nil { throw InvalidOperationException("vkBeginCommandBuffer is unavailable") }
        dispatch.vkBeginCommandBuffer = beginCommandBuffer
        let endCommandBuffer = ResolveDeviceProc(instanceDispatch, device, "vkEndCommandBuffer") as (unmanaged[Cdecl](VkCommandBuffer) -> VkResult)?
        if endCommandBuffer == nil { throw InvalidOperationException("vkEndCommandBuffer is unavailable") }
        dispatch.vkEndCommandBuffer = endCommandBuffer
        let pipelineBarrier = ResolveDeviceProc(instanceDispatch, device, "vkCmdPipelineBarrier2") as (unmanaged[Cdecl](VkCommandBuffer, *VkDependencyInfo) -> void)?
        if pipelineBarrier == nil { throw InvalidOperationException("vkCmdPipelineBarrier2 is unavailable") }
        dispatch.vkCmdPipelineBarrier2 = pipelineBarrier
        let clearColorImage = ResolveDeviceProc(instanceDispatch, device, "vkCmdClearColorImage") as (unmanaged[Cdecl](VkCommandBuffer, VkImage, VkImageLayout, *VkClearColorValue, uint32, *VkImageSubresourceRange) -> void)?
        if clearColorImage == nil { throw InvalidOperationException("vkCmdClearColorImage is unavailable") }
        dispatch.vkCmdClearColorImage = clearColorImage
        let clearAttachments = ResolveDeviceProc(instanceDispatch, device, "vkCmdClearAttachments") as (unmanaged[Cdecl](VkCommandBuffer, uint32, *VkClearAttachment, uint32, *VkClearRect) -> void)?
        if clearAttachments == nil { throw InvalidOperationException("vkCmdClearAttachments is unavailable") }
        dispatch.vkCmdClearAttachments = clearAttachments
        let copyImage = ResolveDeviceProc(instanceDispatch, device, "vkCmdCopyImage") as (unmanaged[Cdecl](VkCommandBuffer, VkImage, VkImageLayout, VkImage, VkImageLayout, uint32, *VkImageCopy) -> void)?
        if copyImage == nil { throw InvalidOperationException("vkCmdCopyImage is unavailable") }
        dispatch.vkCmdCopyImage = copyImage
        let blitImage = ResolveDeviceProc(instanceDispatch, device, "vkCmdBlitImage") as (unmanaged[Cdecl](VkCommandBuffer, VkImage, VkImageLayout, VkImage, VkImageLayout, uint32, *VkImageBlit, VkFilter) -> void)?
        if blitImage == nil { throw InvalidOperationException("vkCmdBlitImage is unavailable") }
        dispatch.vkCmdBlitImage = blitImage
        let copyImageToBuffer = ResolveDeviceProc(instanceDispatch, device, "vkCmdCopyImageToBuffer") as (unmanaged[Cdecl](VkCommandBuffer, VkImage, VkImageLayout, VkBuffer, uint32, *VkBufferImageCopy) -> void)?
        if copyImageToBuffer == nil { throw InvalidOperationException("vkCmdCopyImageToBuffer is unavailable") }
        dispatch.vkCmdCopyImageToBuffer = copyImageToBuffer
        let queueSubmit = ResolveDeviceProc(instanceDispatch, device, "vkQueueSubmit2") as (unmanaged[Cdecl](VkQueue, uint32, *VkSubmitInfo2, VkFence) -> VkResult)?
        if queueSubmit == nil { throw InvalidOperationException("vkQueueSubmit2 is unavailable") }
        dispatch.vkQueueSubmit2 = queueSubmit
        let queuePresent = ResolveDeviceProc(instanceDispatch, device, "vkQueuePresentKHR") as (unmanaged[Cdecl](VkQueue, *VkPresentInfoKHR) -> VkResult)?
        if queuePresent == nil { throw InvalidOperationException("vkQueuePresentKHR is unavailable") }
        dispatch.vkQueuePresentKHR = queuePresent
        if loadTimestamps { LoadTimestampDispatch(instanceDispatch, device, ref dispatch) }
        let createImageView = ResolveDeviceProc(instanceDispatch, device, "vkCreateImageView") as (unmanaged[Cdecl](VkDevice, *VkImageViewCreateInfo, *VkAllocationCallbacks, *VkImageView) -> VkResult)?
        if createImageView == nil { throw InvalidOperationException("vkCreateImageView is unavailable") }
        dispatch.vkCreateImageView = createImageView
        let destroyImageView = ResolveDeviceProc(instanceDispatch, device, "vkDestroyImageView") as (unmanaged[Cdecl](VkDevice, VkImageView, *VkAllocationCallbacks) -> void)?
        if destroyImageView == nil { throw InvalidOperationException("vkDestroyImageView is unavailable") }
        dispatch.vkDestroyImageView = destroyImageView
        let createShaderModule = ResolveDeviceProc(instanceDispatch, device, "vkCreateShaderModule") as (unmanaged[Cdecl](VkDevice, *VkShaderModuleCreateInfo, *VkAllocationCallbacks, *VkShaderModule) -> VkResult)?
        if createShaderModule == nil { throw InvalidOperationException("vkCreateShaderModule is unavailable") }
        dispatch.vkCreateShaderModule = createShaderModule
        let destroyShaderModule = ResolveDeviceProc(instanceDispatch, device, "vkDestroyShaderModule") as (unmanaged[Cdecl](VkDevice, VkShaderModule, *VkAllocationCallbacks) -> void)?
        if destroyShaderModule == nil { throw InvalidOperationException("vkDestroyShaderModule is unavailable") }
        dispatch.vkDestroyShaderModule = destroyShaderModule
        let createPipelineLayout = ResolveDeviceProc(instanceDispatch, device, "vkCreatePipelineLayout") as (unmanaged[Cdecl](VkDevice, *VkPipelineLayoutCreateInfo, *VkAllocationCallbacks, *VkPipelineLayout) -> VkResult)?
        if createPipelineLayout == nil { throw InvalidOperationException("vkCreatePipelineLayout is unavailable") }
        dispatch.vkCreatePipelineLayout = createPipelineLayout
        let destroyPipelineLayout = ResolveDeviceProc(instanceDispatch, device, "vkDestroyPipelineLayout") as (unmanaged[Cdecl](VkDevice, VkPipelineLayout, *VkAllocationCallbacks) -> void)?
        if destroyPipelineLayout == nil { throw InvalidOperationException("vkDestroyPipelineLayout is unavailable") }
        dispatch.vkDestroyPipelineLayout = destroyPipelineLayout
        let createPipelineCache = ResolveDeviceProc(instanceDispatch, device, "vkCreatePipelineCache") as (unmanaged[Cdecl](VkDevice, *VkPipelineCacheCreateInfo, *VkAllocationCallbacks, *VkPipelineCache) -> VkResult)?
        if createPipelineCache == nil { throw InvalidOperationException("vkCreatePipelineCache is unavailable") }
        dispatch.vkCreatePipelineCache = createPipelineCache
        let destroyPipelineCache = ResolveDeviceProc(instanceDispatch, device, "vkDestroyPipelineCache") as (unmanaged[Cdecl](VkDevice, VkPipelineCache, *VkAllocationCallbacks) -> void)?
        if destroyPipelineCache == nil { throw InvalidOperationException("vkDestroyPipelineCache is unavailable") }
        dispatch.vkDestroyPipelineCache = destroyPipelineCache
        let getPipelineCacheData = ResolveDeviceProc(instanceDispatch, device, "vkGetPipelineCacheData") as (unmanaged[Cdecl](VkDevice, VkPipelineCache, *nuint, *void) -> VkResult)?
        if getPipelineCacheData == nil { throw InvalidOperationException("vkGetPipelineCacheData is unavailable") }
        dispatch.vkGetPipelineCacheData = getPipelineCacheData
        let createGraphicsPipelines = ResolveDeviceProc(instanceDispatch, device, "vkCreateGraphicsPipelines") as (unmanaged[Cdecl](VkDevice, VkPipelineCache, uint32, *VkGraphicsPipelineCreateInfo, *VkAllocationCallbacks, *VkPipeline) -> VkResult)?
        if createGraphicsPipelines == nil { throw InvalidOperationException("vkCreateGraphicsPipelines is unavailable") }
        dispatch.vkCreateGraphicsPipelines = createGraphicsPipelines
        let createComputePipelines = ResolveDeviceProc(instanceDispatch, device, "vkCreateComputePipelines") as (unmanaged[Cdecl](VkDevice, VkPipelineCache, uint32, *VkComputePipelineCreateInfo, *VkAllocationCallbacks, *VkPipeline) -> VkResult)?
        if createComputePipelines == nil { throw InvalidOperationException("vkCreateComputePipelines is unavailable") }
        dispatch.vkCreateComputePipelines = createComputePipelines
        let destroyPipeline = ResolveDeviceProc(instanceDispatch, device, "vkDestroyPipeline") as (unmanaged[Cdecl](VkDevice, VkPipeline, *VkAllocationCallbacks) -> void)?
        if destroyPipeline == nil { throw InvalidOperationException("vkDestroyPipeline is unavailable") }
        dispatch.vkDestroyPipeline = destroyPipeline
        let beginRendering = ResolveDeviceProc(instanceDispatch, device, "vkCmdBeginRendering") as (unmanaged[Cdecl](VkCommandBuffer, *VkRenderingInfo) -> void)?
        if beginRendering == nil { throw InvalidOperationException("vkCmdBeginRendering is unavailable") }
        dispatch.vkCmdBeginRendering = beginRendering
        let endRendering = ResolveDeviceProc(instanceDispatch, device, "vkCmdEndRendering") as (unmanaged[Cdecl](VkCommandBuffer) -> void)?
        if endRendering == nil { throw InvalidOperationException("vkCmdEndRendering is unavailable") }
        dispatch.vkCmdEndRendering = endRendering
        let bindPipeline = ResolveDeviceProc(instanceDispatch, device, "vkCmdBindPipeline") as (unmanaged[Cdecl](VkCommandBuffer, VkPipelineBindPoint, VkPipeline) -> void)?
        if bindPipeline == nil { throw InvalidOperationException("vkCmdBindPipeline is unavailable") }
        dispatch.vkCmdBindPipeline = bindPipeline
        let pushConstants = ResolveDeviceProc(instanceDispatch, device, "vkCmdPushConstants") as (unmanaged[Cdecl](VkCommandBuffer, VkPipelineLayout, VkShaderStageFlags, uint32, uint32, *void) -> void)?
        if pushConstants == nil { throw InvalidOperationException("vkCmdPushConstants is unavailable") }
        dispatch.vkCmdPushConstants = pushConstants
        let draw = ResolveDeviceProc(instanceDispatch, device, "vkCmdDraw") as (unmanaged[Cdecl](VkCommandBuffer, uint32, uint32, uint32, uint32) -> void)?
        if draw == nil { throw InvalidOperationException("vkCmdDraw is unavailable") }
        dispatch.vkCmdDraw = draw
        let dispatchCompute = ResolveDeviceProc(instanceDispatch, device, "vkCmdDispatch") as (unmanaged[Cdecl](VkCommandBuffer, uint32, uint32, uint32) -> void)?
        if dispatchCompute == nil { throw InvalidOperationException("vkCmdDispatch is unavailable") }
        dispatch.vkCmdDispatch = dispatchCompute
        let setViewport = ResolveDeviceProc(instanceDispatch, device, "vkCmdSetViewport") as (unmanaged[Cdecl](VkCommandBuffer, uint32, uint32, *VkViewport) -> void)?
        if setViewport == nil { throw InvalidOperationException("vkCmdSetViewport is unavailable") }
        dispatch.vkCmdSetViewport = setViewport
        let setScissor = ResolveDeviceProc(instanceDispatch, device, "vkCmdSetScissor") as (unmanaged[Cdecl](VkCommandBuffer, uint32, uint32, *VkRect2D) -> void)?
        if setScissor == nil { throw InvalidOperationException("vkCmdSetScissor is unavailable") }
        dispatch.vkCmdSetScissor = setScissor
        let createImage = ResolveDeviceProc(instanceDispatch, device, "vkCreateImage") as (unmanaged[Cdecl](VkDevice, *VkImageCreateInfo, *VkAllocationCallbacks, *VkImage) -> VkResult)?
        if createImage == nil { throw InvalidOperationException("vkCreateImage is unavailable") }
        dispatch.vkCreateImage = createImage
        let destroyImage = ResolveDeviceProc(instanceDispatch, device, "vkDestroyImage") as (unmanaged[Cdecl](VkDevice, VkImage, *VkAllocationCallbacks) -> void)?
        if destroyImage == nil { throw InvalidOperationException("vkDestroyImage is unavailable") }
        dispatch.vkDestroyImage = destroyImage
        let getImageMemoryRequirements2 = ResolveDeviceProc(instanceDispatch, device, "vkGetImageMemoryRequirements2") as (unmanaged[Cdecl](VkDevice, *VkImageMemoryRequirementsInfo2, *VkMemoryRequirements2) -> void)?
        if getImageMemoryRequirements2 == nil { throw InvalidOperationException("vkGetImageMemoryRequirements2 is unavailable") }
        dispatch.vkGetImageMemoryRequirements2 = getImageMemoryRequirements2
        let bindImageMemory2 = ResolveDeviceProc(instanceDispatch, device, "vkBindImageMemory2") as (unmanaged[Cdecl](VkDevice, uint32, *VkBindImageMemoryInfo) -> VkResult)?
        if bindImageMemory2 == nil { throw InvalidOperationException("vkBindImageMemory2 is unavailable") }
        dispatch.vkBindImageMemory2 = bindImageMemory2
        let createBuffer = ResolveDeviceProc(instanceDispatch, device, "vkCreateBuffer") as (unmanaged[Cdecl](VkDevice, *VkBufferCreateInfo, *VkAllocationCallbacks, *VkBuffer) -> VkResult)?
        if createBuffer == nil { throw InvalidOperationException("vkCreateBuffer is unavailable") }
        dispatch.vkCreateBuffer = createBuffer
        let destroyBuffer = ResolveDeviceProc(instanceDispatch, device, "vkDestroyBuffer") as (unmanaged[Cdecl](VkDevice, VkBuffer, *VkAllocationCallbacks) -> void)?
        if destroyBuffer == nil { throw InvalidOperationException("vkDestroyBuffer is unavailable") }
        dispatch.vkDestroyBuffer = destroyBuffer
        let getBufferMemoryRequirements2 = ResolveDeviceProc(instanceDispatch, device, "vkGetBufferMemoryRequirements2") as (unmanaged[Cdecl](VkDevice, *VkBufferMemoryRequirementsInfo2, *VkMemoryRequirements2) -> void)?
        if getBufferMemoryRequirements2 == nil { throw InvalidOperationException("vkGetBufferMemoryRequirements2 is unavailable") }
        dispatch.vkGetBufferMemoryRequirements2 = getBufferMemoryRequirements2
        let allocateMemory = ResolveDeviceProc(instanceDispatch, device, "vkAllocateMemory") as (unmanaged[Cdecl](VkDevice, *VkMemoryAllocateInfo, *VkAllocationCallbacks, *VkDeviceMemory) -> VkResult)?
        if allocateMemory == nil { throw InvalidOperationException("vkAllocateMemory is unavailable") }
        dispatch.vkAllocateMemory = allocateMemory
        let freeMemory = ResolveDeviceProc(instanceDispatch, device, "vkFreeMemory") as (unmanaged[Cdecl](VkDevice, VkDeviceMemory, *VkAllocationCallbacks) -> void)?
        if freeMemory == nil { throw InvalidOperationException("vkFreeMemory is unavailable") }
        dispatch.vkFreeMemory = freeMemory
        let bindBufferMemory2 = ResolveDeviceProc(instanceDispatch, device, "vkBindBufferMemory2") as (unmanaged[Cdecl](VkDevice, uint32, *VkBindBufferMemoryInfo) -> VkResult)?
        if bindBufferMemory2 == nil { throw InvalidOperationException("vkBindBufferMemory2 is unavailable") }
        dispatch.vkBindBufferMemory2 = bindBufferMemory2
        let mapMemory = ResolveDeviceProc(instanceDispatch, device, "vkMapMemory") as (unmanaged[Cdecl](VkDevice, VkDeviceMemory, VkDeviceSize, VkDeviceSize, VkMemoryMapFlags, *void) -> VkResult)?
        if mapMemory == nil { throw InvalidOperationException("vkMapMemory is unavailable") }
        dispatch.vkMapMemory = mapMemory
        let unmapMemory = ResolveDeviceProc(instanceDispatch, device, "vkUnmapMemory") as (unmanaged[Cdecl](VkDevice, VkDeviceMemory) -> void)?
        if unmapMemory == nil { throw InvalidOperationException("vkUnmapMemory is unavailable") }
        dispatch.vkUnmapMemory = unmapMemory
        let invalidateMappedMemoryRanges = ResolveDeviceProc(instanceDispatch, device, "vkInvalidateMappedMemoryRanges") as (unmanaged[Cdecl](VkDevice, uint32, *VkMappedMemoryRange) -> VkResult)?
        if invalidateMappedMemoryRanges == nil { throw InvalidOperationException("vkInvalidateMappedMemoryRanges is unavailable") }
        dispatch.vkInvalidateMappedMemoryRanges = invalidateMappedMemoryRanges
        let flushMappedMemoryRanges = ResolveDeviceProc(instanceDispatch, device, "vkFlushMappedMemoryRanges") as (unmanaged[Cdecl](VkDevice, uint32, *VkMappedMemoryRange) -> VkResult)?
        if flushMappedMemoryRanges == nil { throw InvalidOperationException("vkFlushMappedMemoryRanges is unavailable") }
        dispatch.vkFlushMappedMemoryRanges = flushMappedMemoryRanges
        let copyBuffer = ResolveDeviceProc(instanceDispatch, device, "vkCmdCopyBuffer") as (unmanaged[Cdecl](VkCommandBuffer, VkBuffer, VkBuffer, uint32, *VkBufferCopy) -> void)?
        if copyBuffer == nil { throw InvalidOperationException("vkCmdCopyBuffer is unavailable") }
        dispatch.vkCmdCopyBuffer = copyBuffer
        let copyBufferToImage = ResolveDeviceProc(instanceDispatch, device, "vkCmdCopyBufferToImage") as (unmanaged[Cdecl](VkCommandBuffer, VkBuffer, VkImage, VkImageLayout, uint32, *VkBufferImageCopy) -> void)?
        if copyBufferToImage == nil { throw InvalidOperationException("vkCmdCopyBufferToImage is unavailable") }
        dispatch.vkCmdCopyBufferToImage = copyBufferToImage
        let createBufferView = ResolveDeviceProc(instanceDispatch, device, "vkCreateBufferView") as (unmanaged[Cdecl](VkDevice, *VkBufferViewCreateInfo, *VkAllocationCallbacks, *VkBufferView) -> VkResult)?
        if createBufferView == nil { throw InvalidOperationException("vkCreateBufferView is unavailable") }
        dispatch.vkCreateBufferView = createBufferView
        let destroyBufferView = ResolveDeviceProc(instanceDispatch, device, "vkDestroyBufferView") as (unmanaged[Cdecl](VkDevice, VkBufferView, *VkAllocationCallbacks) -> void)?
        if destroyBufferView == nil { throw InvalidOperationException("vkDestroyBufferView is unavailable") }
        dispatch.vkDestroyBufferView = destroyBufferView
        let createSampler = ResolveDeviceProc(instanceDispatch, device, "vkCreateSampler") as (unmanaged[Cdecl](VkDevice, *VkSamplerCreateInfo, *VkAllocationCallbacks, *VkSampler) -> VkResult)?
        if createSampler == nil { throw InvalidOperationException("vkCreateSampler is unavailable") }
        dispatch.vkCreateSampler = createSampler
        let destroySampler = ResolveDeviceProc(instanceDispatch, device, "vkDestroySampler") as (unmanaged[Cdecl](VkDevice, VkSampler, *VkAllocationCallbacks) -> void)?
        if destroySampler == nil { throw InvalidOperationException("vkDestroySampler is unavailable") }
        dispatch.vkDestroySampler = destroySampler
        let createDescriptorSetLayout = ResolveDeviceProc(instanceDispatch, device, "vkCreateDescriptorSetLayout") as (unmanaged[Cdecl](VkDevice, *VkDescriptorSetLayoutCreateInfo, *VkAllocationCallbacks, *VkDescriptorSetLayout) -> VkResult)?
        if createDescriptorSetLayout == nil { throw InvalidOperationException("vkCreateDescriptorSetLayout is unavailable") }
        dispatch.vkCreateDescriptorSetLayout = createDescriptorSetLayout
        let destroyDescriptorSetLayout = ResolveDeviceProc(instanceDispatch, device, "vkDestroyDescriptorSetLayout") as (unmanaged[Cdecl](VkDevice, VkDescriptorSetLayout, *VkAllocationCallbacks) -> void)?
        if destroyDescriptorSetLayout == nil { throw InvalidOperationException("vkDestroyDescriptorSetLayout is unavailable") }
        dispatch.vkDestroyDescriptorSetLayout = destroyDescriptorSetLayout
        let createDescriptorPool = ResolveDeviceProc(instanceDispatch, device, "vkCreateDescriptorPool") as (unmanaged[Cdecl](VkDevice, *VkDescriptorPoolCreateInfo, *VkAllocationCallbacks, *VkDescriptorPool) -> VkResult)?
        if createDescriptorPool == nil { throw InvalidOperationException("vkCreateDescriptorPool is unavailable") }
        dispatch.vkCreateDescriptorPool = createDescriptorPool
        let destroyDescriptorPool = ResolveDeviceProc(instanceDispatch, device, "vkDestroyDescriptorPool") as (unmanaged[Cdecl](VkDevice, VkDescriptorPool, *VkAllocationCallbacks) -> void)?
        if destroyDescriptorPool == nil { throw InvalidOperationException("vkDestroyDescriptorPool is unavailable") }
        dispatch.vkDestroyDescriptorPool = destroyDescriptorPool
        let allocateDescriptorSets = ResolveDeviceProc(instanceDispatch, device, "vkAllocateDescriptorSets") as (unmanaged[Cdecl](VkDevice, *VkDescriptorSetAllocateInfo, *VkDescriptorSet) -> VkResult)?
        if allocateDescriptorSets == nil { throw InvalidOperationException("vkAllocateDescriptorSets is unavailable") }
        dispatch.vkAllocateDescriptorSets = allocateDescriptorSets
        let updateDescriptorSets = ResolveDeviceProc(instanceDispatch, device, "vkUpdateDescriptorSets") as (unmanaged[Cdecl](VkDevice, uint32, *VkWriteDescriptorSet, uint32, *VkCopyDescriptorSet) -> void)?
        if updateDescriptorSets == nil { throw InvalidOperationException("vkUpdateDescriptorSets is unavailable") }
        dispatch.vkUpdateDescriptorSets = updateDescriptorSets
        let bindDescriptorSets = ResolveDeviceProc(instanceDispatch, device, "vkCmdBindDescriptorSets") as (unmanaged[Cdecl](VkCommandBuffer, VkPipelineBindPoint, VkPipelineLayout, uint32, uint32, *VkDescriptorSet, uint32, *uint32) -> void)?
        if bindDescriptorSets == nil { throw InvalidOperationException("vkCmdBindDescriptorSets is unavailable") }
        dispatch.vkCmdBindDescriptorSets = bindDescriptorSets
        ResolveExternalDeviceDispatch(instanceDispatch, device, externalInfo, ref dispatch)
        deviceWaitIdleAddress = ResolveDeviceProc(instanceDispatch, device, "vkDeviceWaitIdle")
        if deviceWaitIdleAddress == nint(0) {
          throw InvalidOperationException("vkDeviceWaitIdle is unavailable")
        }
      }

    internal func LoadTimestampDispatch(instanceDispatch VkInstanceDispatch, device VkDevice, ref dispatch VkDeviceDispatch) {
      let createQueryPool = ResolveDeviceProc(instanceDispatch, device, "vkCreateQueryPool") as (unmanaged[Cdecl](VkDevice, *VkQueryPoolCreateInfo, *VkAllocationCallbacks, *VkQueryPool) -> VkResult)?
      if createQueryPool == nil { throw InvalidOperationException("vkCreateQueryPool is unavailable") }
      dispatch.vkCreateQueryPool = createQueryPool
      let destroyQueryPool = ResolveDeviceProc(instanceDispatch, device, "vkDestroyQueryPool") as (unmanaged[Cdecl](VkDevice, VkQueryPool, *VkAllocationCallbacks) -> void)?
      if destroyQueryPool == nil { throw InvalidOperationException("vkDestroyQueryPool is unavailable") }
      dispatch.vkDestroyQueryPool = destroyQueryPool
      let getQueryPoolResults = ResolveDeviceProc(instanceDispatch, device, "vkGetQueryPoolResults") as (unmanaged[Cdecl](VkDevice, VkQueryPool, uint32, uint32, nuint, *void, VkDeviceSize, VkQueryResultFlags) -> VkResult)?
      if getQueryPoolResults == nil { throw InvalidOperationException("vkGetQueryPoolResults is unavailable") }
      dispatch.vkGetQueryPoolResults = getQueryPoolResults
      let resetQueryPool = ResolveDeviceProc(instanceDispatch, device, "vkCmdResetQueryPool") as (unmanaged[Cdecl](VkCommandBuffer, VkQueryPool, uint32, uint32) -> void)?
      if resetQueryPool == nil { throw InvalidOperationException("vkCmdResetQueryPool is unavailable") }
      dispatch.vkCmdResetQueryPool = resetQueryPool
      let writeTimestamp = ResolveDeviceProc(instanceDispatch, device, "vkCmdWriteTimestamp2") as (unmanaged[Cdecl](VkCommandBuffer, VkPipelineStageFlags2, VkQueryPool, uint32) -> void)?
      if writeTimestamp == nil { throw InvalidOperationException("vkCmdWriteTimestamp2 is unavailable") }
      dispatch.vkCmdWriteTimestamp2 = writeTimestamp
    }

    internal func ResolveExternalDeviceDispatch(
      instanceDispatch VkInstanceDispatch,
      device VkDevice,
      externalInfo VulkanExternalExtensionInfo,
      ref dispatch VkDeviceDispatch) {
        let memExt = externalInfo.MemoryExtension ?? ""
        let semExt = externalInfo.SemaphoreExtension ?? ""
        let dmaExt = externalInfo.DmaExtension ?? ""
        let modExt = externalInfo.ModifierExtension ?? ""
        let foreignExt = externalInfo.ForeignExtension ?? ""
        let androidExt = externalInfo.AndroidExtension ?? ""
        let metalExt = externalInfo.MetalExtension ?? ""
        dispatch.ExternalMemoryKinds = if memExt == "" { 0u }
            else if OperatingSystem.IsWindows() { VkExternalConstants.OpaqueWin32 | VkExternalConstants.D3D11Texture | VkExternalConstants.D3D12Resource }
            else { VkExternalConstants.OpaqueFd }
        dispatch.ForeignQueueFamily = foreignExt != ""
        if memExt != "" && dmaExt != "" && modExt != "" && externalInfo.FormatModifierQueryAvailable {
          let properties = ResolveDeviceProc(instanceDispatch, device, "vkGetMemoryFdPropertiesKHR") as (unmanaged[Cdecl](VkDevice, uint32, int32, *VkMemoryFdPropertiesKHR) -> VkResult)?
          if properties != nil {
            dispatch.vkGetMemoryFdPropertiesKHR = properties
            dispatch.ExternalMemoryKinds |= VkExternalConstants.DmaBuf
          }
        }
        if OperatingSystem.IsAndroid() && androidExt != "" && dispatch.ForeignQueueFamily {
          let ahbProperties = ResolveDeviceProc(instanceDispatch, device, "vkGetAndroidHardwareBufferPropertiesANDROID") as (unmanaged[Cdecl](VkDevice, nint, *VkAndroidHardwareBufferPropertiesANDROID) -> VkResult)?
          if ahbProperties != nil {
            dispatch.vkGetAndroidHardwareBufferPropertiesANDROID = ahbProperties
            dispatch.ExternalMemoryKinds |= VkExternalConstants.AndroidHardwareBuffer
          }
        }
        dispatch.ImageViewFormatSwizzle = externalInfo.SwizzleSupported
        if metalExt != "" {
          let exportObjects = ResolveDeviceProc(instanceDispatch, device, "vkExportMetalObjectsEXT") as (unmanaged[Cdecl](VkDevice, *VkExportMetalObjectsInfoEXT) -> void)?
          if exportObjects != nil {
            var identity = VkExportMetalDeviceInfoEXT{ sType: 1000311002 }
            var info = VkExportMetalObjectsInfoEXT{ sType: 1000311001, pNext: *void(&identity) }
            exportObjects(device, &info)
            dispatch.vkExportMetalObjectsEXT = exportObjects
            dispatch.MetalDevice = identity.mtlDevice
            dispatch.MetalObjects = identity.mtlDevice != nint(0)
          }
        }
        if OperatingSystem.IsWindows() && memExt != "" {
          let properties = ResolveDeviceProc(instanceDispatch, device, "vkGetMemoryWin32HandlePropertiesKHR") as (unmanaged[Cdecl](VkDevice, uint32, nint, *VkMemoryWin32HandlePropertiesKHR) -> VkResult)?
          if properties != nil { dispatch.vkGetMemoryWin32HandlePropertiesKHR = properties }
          else { dispatch.ExternalMemoryKinds = VkExternalConstants.OpaqueWin32 }
        }
        if semExt == "" { return }
        if OperatingSystem.IsWindows() {
          let importSemaphore = ResolveDeviceProc(instanceDispatch, device, "vkImportSemaphoreWin32HandleKHR") as (unmanaged[Cdecl](VkDevice, *VkImportSemaphoreWin32HandleInfoKHR) -> VkResult)?
          if importSemaphore != nil {
            dispatch.vkImportSemaphoreWin32HandleKHR = importSemaphore
            dispatch.ExternalSemaphoreKinds = VkExternalConstants.SemaphoreOpaqueWin32 | VkExternalConstants.SemaphoreD3D12Fence
          }
        } else {
          let importSemaphore = ResolveDeviceProc(instanceDispatch, device, "vkImportSemaphoreFdKHR") as (unmanaged[Cdecl](VkDevice, *VkImportSemaphoreFdInfoKHR) -> VkResult)?
          if importSemaphore != nil {
            dispatch.vkImportSemaphoreFdKHR = importSemaphore
            dispatch.ExternalSemaphoreKinds = VkExternalConstants.SemaphoreOpaqueFd | VkExternalConstants.SemaphoreSyncFd
          }
        }
      }

    internal func AcquireQueues(
      dispatch VkDeviceDispatch,
      device VkDevice,
      queueSelection VulkanQueueSelection,
      out graphicsQueue VkQueue,
      out presentQueue VkQueue) {
        graphicsQueue = VkQueue.Null
        presentQueue = VkQueue.Null
        let getDeviceQueue = dispatch.vkGetDeviceQueue
        getDeviceQueue(device, queueSelection.GraphicsFamilyIndex, 0u, &graphicsQueue)
        if graphicsQueue == VkQueue.Null {
          throw InvalidOperationException("Vulkan queue acquisition failed")
        }
        if queueSelection.GraphicsFamilyIndex == queueSelection.PresentFamilyIndex {
          if queueSelection.GraphicsQueueCount >= 2u {
            getDeviceQueue(device, queueSelection.GraphicsFamilyIndex, 1u, &presentQueue)
          }
          if presentQueue == VkQueue.Null {
            presentQueue = graphicsQueue
          }
        } else {
          getDeviceQueue(device, queueSelection.PresentFamilyIndex, 0u, &presentQueue)
          if presentQueue == VkQueue.Null {
            throw InvalidOperationException("Vulkan present queue acquisition failed")
          }
        }
      }

    internal func CreateSecondaryDevice(
      getProcAddress nint,
      instance VkInstance,
      instanceDispatch VkInstanceDispatch,
      physicalDevice VkPhysicalDevice,
      queueSelection VulkanQueueSelection,
      capabilities VulkanDeviceCapabilities,
      accounting VulkanObjectAccounting?,
      loadTimestamps bool) VulkanSecondaryDeviceResult {
        let created = CreateDevice(getProcAddress, instance, instanceDispatch, physicalDevice,
          queueSelection, capabilities, accounting)
        try {
          LoadDeviceDispatch(instanceDispatch, created, capabilities.ExternalInfo, loadTimestamps,
            out var dispatch, out var destroyAvailable, out var idleAddress)
          return VulkanSecondaryDeviceResult{
            Device: created,
            Dispatch: dispatch,
            DeviceDestroyAvailable: destroyAvailable,
            DeviceWaitIdleAddress: idleAddress,
          }
        } catch (error Exception) {
          let destroy = ResolveGlobalProc(getProcAddress, instance, "vkDestroyDevice") as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
          if destroy != nil {
            let fn = destroy
            fn(created, nil)
          }
          accounting?.Release()
          rethrow
        }
      }

    internal func BootstrapHeadlessSharedRuntime(host VulkanSurfaceHost, out vulkanLoaded bool) VulkanSharedLease {
      vulkanLoaded = false
      if let existing = VulkanSharedRuntime.TryAcquire() {
        return existing
      }
      if !host.LoadVulkanLibrary() {
        throw InvalidOperationException("Vulkan loader initialization failed")
      }
      vulkanLoaded = true
      let getProcAddress = host.GetVulkanGetInstanceProcAddr()
      if getProcAddress == nint(0) {
        try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
        vulkanLoaded = false
        throw InvalidOperationException("Vulkan global procedure lookup is unavailable")
      }
      let diagnostics = VulkanDiagnostics.Create(Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS") == "1")
      var accounting VulkanObjectAccounting?
      var sharedAccounting VulkanObjectAccounting?
      if diagnostics != nil {
        accounting = VulkanObjectAccounting(nil)
        sharedAccounting = VulkanObjectAccounting(accounting)
      }
      var softwareEligible = true
      var attempt = 0
      while true {
        attempt++
        var instance VkInstance = VkInstance.Null
        var instanceDispatch = VkInstanceDispatch{}
        var instanceDestroyAvailable = false
        var debugUtilsEnabled = false
        var validation VulkanDiagnosticsValidation?
        var validationMessenger = VkDebugUtilsMessengerEXT.Null
        var validationMessengerCreated = false
        var instanceMaintenance = VulkanSwapchainMaintenanceVariant.None
        try {
          var formatModifierQueryAvailable = false
          instance = CreateInstance(getProcAddress, host, diagnostics, sharedAccounting, 0uL,
            out instanceMaintenance, out debugUtilsEnabled, out validation)
          LoadInstanceDispatch(getProcAddress, instance, false, debugUtilsEnabled,
            out instanceDispatch, out instanceDestroyAvailable, out formatModifierQueryAvailable)
          if debugUtilsEnabled {
            if let currentValidation = validation {
              var createInfo = currentValidation.CreateInfo()
              let createMessenger = instanceDispatch.vkCreateDebugUtilsMessengerEXT
              let result = createMessenger(instance, &createInfo, nil, &validationMessenger)
              if result == VkConstants.VK_SUCCESS && validationMessenger != VkDebugUtilsMessengerEXT.Null {
                sharedAccounting?.Allocate()
                validationMessengerCreated = true
                currentValidation.KeepAlive()
              }
            }
          }
          return SelectHeadlessDeviceAndPublish(getProcAddress, host, instance, instanceDispatch,
            instanceMaintenance, diagnostics, debugUtilsEnabled, validation, validationMessenger,
            validationMessengerCreated, instanceDestroyAvailable, accounting, sharedAccounting,
            formatModifierQueryAvailable, out softwareEligible)
        } catch (error VulkanDeviceUnavailableException) when (attempt == 1 && softwareEligible && host.SupportsSoftwareFallback) {
          CleanupFailedHeadlessBootstrap(getProcAddress, instance, instanceDispatch, instanceDestroyAvailable,
            validation, validationMessenger, validationMessengerCreated, sharedAccounting)
          if !VulkanDrivers.TryUseSoftware(error.Message) {
            try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
            vulkanLoaded = false
            rethrow
          }
        } catch (error Exception) {
          CleanupFailedHeadlessBootstrap(getProcAddress, instance, instanceDispatch, instanceDestroyAvailable,
            validation, validationMessenger, validationMessengerCreated, sharedAccounting)
          try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
          vulkanLoaded = false
          rethrow
        }
      }
    }

    private func SelectHeadlessDeviceAndPublish(
      getProcAddress nint,
      host VulkanSurfaceHost,
      instance VkInstance,
      instanceDispatch VkInstanceDispatch,
      instanceMaintenance VulkanSwapchainMaintenanceVariant,
      diagnostics VulkanDiagnostics?,
      debugUtilsEnabled bool,
      validation VulkanDiagnosticsValidation?,
      validationMessenger VkDebugUtilsMessengerEXT,
      validationMessengerCreated bool,
      instanceDestroyAvailable bool,
      accounting VulkanObjectAccounting?,
      sharedAccounting VulkanObjectAccounting?,
      formatModifierQueryAvailable bool,
      out softwareEligible bool) VulkanSharedLease {
        softwareEligible = true
        var count uint32 = 0u
        let enumerate = instanceDispatch.vkEnumeratePhysicalDevices
        let enumerated = enumerate(instance, &count, nil)
        if enumerated == VkConstants.VK_ERROR_INITIALIZATION_FAILED || (enumerated == VkConstants.VK_SUCCESS && count == 0u) {
          throw VulkanDeviceUnavailableException(VulkanWindowTarget.NoUsableDriverMessage())
        }
        if enumerated != VkConstants.VK_SUCCESS { throw InvalidOperationException("Vulkan physical device enumeration failed") }
        let deviceValues * VkPhysicalDevice = stackalloc[int32(count)]VkPhysicalDevice
        let result = enumerate(instance, &count, deviceValues)
        if result != VkConstants.VK_SUCCESS || count == 0u {
          throw InvalidOperationException("Vulkan physical device enumeration failed")
        }
        let properties * VkPhysicalDeviceProperties = stackalloc[int32(count)]VkPhysicalDeviceProperties
        let order * int32 = stackalloc[int32(count)]int32
        let getProperties = instanceDispatch.vkGetPhysicalDeviceProperties
        for index in 0 ... int32(count) {
          getProperties(deviceValues[index], &properties[index])
          order[index] = index
          var pos = index
          while pos > 0 {
            let cur = order[pos]
            let prev = order[pos - 1]
            if DeviceRank(properties[cur].deviceType) <= DeviceRank(properties[prev].deviceType) {
              break
            }
            order[pos - 1] = cur
            order[pos] = prev
            pos = pos - 1
          }
        }
        var rejected = ""
        for index in 0 ... int32(count) {
          let candidateIdx = order[index]
          let candidate = deviceValues[candidateIdx]
          let props = properties[candidateIdx]
          if props.deviceType == VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU
            && host.SupportsSoftwareFallback && VulkanDrivers.ManualLoader && !VulkanDrivers.Enabled {
            continue
          }
          if props.apiVersion < VkConstants.VK_API_VERSION_1_3 { continue }
          if !SelectQueueFamilies(instanceDispatch, candidate, false, VkSurfaceKHR.Null, out var queueSelection) { continue }
          if !HasRequiredDeviceExtensions(instanceDispatch, candidate, instanceMaintenance, formatModifierQueryAvailable, out var caps) { continue }
          let missing = MissingRequiredFeatures(instanceDispatch, candidate, ref caps)
          if missing != "" {
            rejected += (if rejected == "" { "" } else { ", " }) + missing
            continue
          }
          var createdDevice = VkDevice.Null
          var createdDispatch = VkDeviceDispatch{}
          var deviceDestroyAvailable = false
          var deviceWaitIdleAddress = nint(0)
          try {
            createdDevice = CreateDevice(getProcAddress, instance, instanceDispatch, candidate,
              queueSelection, caps, sharedAccounting)
            LoadDeviceDispatch(instanceDispatch, createdDevice, caps.ExternalInfo, diagnostics != nil,
              out createdDispatch, out deviceDestroyAvailable, out deviceWaitIdleAddress)
            AcquireQueues(createdDispatch, createdDevice, queueSelection, out var gQueue, out var pQueue)
            var memProps = VkPhysicalDeviceMemoryProperties{}
            instanceDispatch.vkGetPhysicalDeviceMemoryProperties(candidate, &memProps)
            var physProps = VkPhysicalDeviceProperties{}
            getProperties(candidate, &physProps)
            let facts = VulkanSharedDeviceFacts{
              ApiVersion: physProps.apiVersion,
              DriverVersion: physProps.driverVersion,
              VendorId: physProps.vendorID,
              DeviceId: physProps.deviceID,
              DeviceType: physProps.deviceType,
              MaxImageDimension2D: physProps.limits.maxImageDimension2D,
              DeviceName: Marshal.PtrToStringUTF8(nint(&physProps.deviceName[0])) ?? "",
              TimestampValidBits: queueSelection.TimestampValidBits,
              TimestampPeriod: physProps.limits.timestampPeriod,
              TimestampComputeAndGraphics: physProps.limits.timestampComputeAndGraphics,
              SwapchainMutableFormat: caps.SwapchainMutableFormat,
              IncrementalPresent: caps.IncrementalPresent,
            }
            let lease = VulkanSharedRuntime.Create(
              instance, instanceDispatch, candidate, createdDevice, createdDispatch,
              gQueue, queueSelection.GraphicsFamilyIndex, deviceWaitIdleAddress,
              instanceMaintenance, caps.SwapchainMaintenanceVariant, facts,
              &physProps.pipelineCacheUUID[0], memProps,
              physProps.limits.maxMemoryAllocationCount, physProps.limits.maxStorageBufferRange,
              physProps.limits.nonCoherentAtomSize, physProps.limits.bufferImageGranularity,
              caps.MemoryBudgetSupported, diagnostics, debugUtilsEnabled, validation,
              validationMessenger, validationMessengerCreated, instanceDestroyAvailable,
              deviceDestroyAvailable, accounting, sharedAccounting, host,
              pQueue, queueSelection.PresentFamilyIndex)
            lease.Runtime.Publish()
            return lease
          } catch (error Exception) {
            if !(error is VulkanDeviceUnavailableException) { softwareEligible = false }
            if createdDevice != VkDevice.Null {
              let destroy = ResolveGlobalProc(getProcAddress, instance, "vkDestroyDevice") as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
              if destroy != nil {
                let fn = destroy
                fn(createdDevice, nil)
              }
              sharedAccounting?.Release()
            }
            rejected += (if rejected == "" { "" } else { ", " }) + error.Message
          }
        }
        if softwareEligible {
          throw VulkanDeviceUnavailableException("No Vulkan physical device satisfies the Goo offscreen requirements: " + rejected)
        }
        throw InvalidOperationException("No Vulkan physical device satisfies the Goo offscreen requirements: " + rejected)
      }

    private func CleanupFailedHeadlessBootstrap(
      getProcAddress nint,
      instance VkInstance,
      instanceDispatch VkInstanceDispatch,
      instanceDestroyAvailable bool,
      validation VulkanDiagnosticsValidation?,
      validationMessenger VkDebugUtilsMessengerEXT,
      validationMessengerCreated bool,
      sharedAccounting VulkanObjectAccounting?) {
        if validationMessengerCreated && instance != VkInstance.Null && instanceDispatch.vkDestroyDebugUtilsMessengerEXT != nil {
          let destroyMessenger = instanceDispatch.vkDestroyDebugUtilsMessengerEXT
          try { destroyMessenger(instance, validationMessenger, nil) } catch (cleanup Exception) { }
          sharedAccounting?.Release()
        }
        validation?.KeepAlive()
        if instance != VkInstance.Null {
          if instanceDestroyAvailable {
            try { instanceDispatch.vkDestroyInstance(instance, nil) } catch (cleanup Exception) { }
          } else {
            let destroy = ResolveGlobalProc(getProcAddress, instance, "vkDestroyInstance") as (unmanaged[Cdecl](VkInstance, *VkAllocationCallbacks) -> void)?
            if destroy != nil {
              let fn = destroy
              try { fn(instance, nil) } catch (cleanup Exception) { }
            }
          }
          sharedAccounting?.Release()
        }
      }
  }
}

package Goo

import System
import System.Diagnostics
import System.Runtime.InteropServices

internal class VulkanDeviceUnavailableException : InvalidOperationException {
  internal init(message string) : base(message) { }
}

internal unsafe partial class VulkanWindowTarget {
  private var softwareFallbackEligible bool = true
  private func Bootstrap() {
    if let recorder = FrameRecorder.Current { activeTraceId = recorder.TraceId }
    var libraryStart uint64 = 0uL
    var libraryEnd uint64 = 0uL
    if !vulkanLoaded {
      let captureLibrary = diagnostics != nil
        || Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS") == "1"
        || FrameRecorder.Current != nil
      if captureLibrary {
        libraryStart = uint64(Stopwatch.GetTimestamp())
      }
      if !host.LoadVulkanLibrary() {
        throw InvalidOperationException("Vulkan loader initialization failed")
      }
      vulkanLoaded = true
      getProcAddress = host.GetVulkanGetInstanceProcAddr()
      if captureLibrary {
        libraryEnd = uint64(Stopwatch.GetTimestamp())
      }
    }
    if getProcAddress == nint(0) {
      throw InvalidOperationException("Vulkan global procedure lookup is unavailable")
    }
    if let shared = VulkanSharedRuntime.TryAcquire() {
      runtime = shared
      ApplySharedRuntime(shared)
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.ReuseRuntime() }
      let surfaceStart = DiagnosticTimestamp()
      if host.HasPresentationSurface {
        CreateSurface()
        if host.DeferFirstShow() {
          startupState = VulkanWindowStartupState.Pending
        } else {
          ValidateSharedPresentationSupport()
        }
        if host.Transparent {
          if let capabilities = QuerySurfaceCapabilities() {
            IsTransparent = SelectCompositeAlpha(capabilities.supportedCompositeAlpha,
              true, host.AllowInheritedCompositeAlpha) != VkCompositeAlphaFlagBitsKHR(0)
              || CanUseWindowsComposition(physicalDevice)
          }
        }
      }
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.SurfaceCreate,
        VulkanDiagnosticCategories.Window, surfaceStart)
      CreateCommandResources()
    } else {
      if diagnostics == nil {
        diagnostics = VulkanDiagnostics.Create(
          Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS") == "1")
      }
      if diagnostics != nil && objectAccounting == nil {
        objectAccounting = VulkanObjectAccounting(nil)
        sharedObjectAccounting = VulkanObjectAccounting(objectAccounting)
        windowObjectAccounting = VulkanObjectAccounting(objectAccounting)
      }
      if libraryStart != 0uL {
        if let recorder = TraceRecorder {
          recorder.Duration(VulkanDiagnosticEventIds.VulkanLibrary, VulkanDiagnosticCategories.Runtime,
            TraceContext(), int64(libraryStart), int64(libraryEnd), source: "vulkan.library")
        }
        try {
          if let current = diagnostics {
            current.RecordStage(
              0uL, 0uL, 0uL, DiagnosticWindowValue(), 0uL, 0uL, 0uL, 0uL, 0uL,
              VulkanDiagnosticEventIds.VulkanLibrary,
              VulkanDiagnosticCategories.Runtime,
              libraryStart,
              libraryEnd)
          }
        } catch (cleanup Exception) { }
      }
      let instanceStart = DiagnosticTimestamp()
      try {
        CreateInstance()
        LoadInstanceDispatch()
        RecordDiagnosticTiming(VulkanDiagnosticEventIds.RuntimeInstance,
          VulkanDiagnosticCategories.Runtime, instanceStart)
        let surfaceStart = DiagnosticTimestamp()
        if host.HasPresentationSurface { CreateSurface() }
        RecordDiagnosticTiming(VulkanDiagnosticEventIds.SurfaceCreate,
          VulkanDiagnosticCategories.Window, surfaceStart)
        SelectPhysicalDevice()
      } catch (error VulkanDeviceUnavailableException) when (host.SupportsSoftwareFallback) {
        if !VulkanDrivers.TryUseSoftware(error.Message) { rethrow }
        if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.Fallback(error) }
        CleanupUnpublishedBootstrap()
        instanceDispatch = VkInstanceDispatch{}
        instanceDestroyAvailable = false
        CreateInstance()
        LoadInstanceDispatch()
        CreateSurface()
        SelectPhysicalDevice()
      }
    }
    if let activeRuntime = runtime {
      queueMailbox = activeRuntime.Runtime.QueueWorker.CreateMailbox(host)
    }
  }

  private func CreateCandidateRuntime() {
    let deviceStart = DiagnosticTimestamp()
    CreateDevice()
    LoadDeviceDispatch()
    AcquireQueue()
    RecordDiagnosticTiming(VulkanDiagnosticEventIds.RuntimeDevice,
      VulkanDiagnosticCategories.Runtime, deviceStart)

    var sharedMemoryProperties = VkPhysicalDeviceMemoryProperties{}
    let getMemoryProperties = instanceDispatch.vkGetPhysicalDeviceMemoryProperties
    getMemoryProperties(physicalDevice, &sharedMemoryProperties)
    var sharedPhysicalProperties = VkPhysicalDeviceProperties{}
    let getPhysicalDeviceProperties = instanceDispatch.vkGetPhysicalDeviceProperties
    getPhysicalDeviceProperties(physicalDevice, &sharedPhysicalProperties)
    runtime = VulkanSharedRuntime.Create(
      instance,
      instanceDispatch,
      physicalDevice,
      device,
      dispatch,
      queue,
      queueFamilyIndex,
      deviceWaitIdleAddress,
      instanceMaintenanceVariant,
      swapchainMaintenanceVariant,
      deviceFacts,
      &sharedPhysicalProperties.pipelineCacheUUID[0],
      sharedMemoryProperties,
      sharedPhysicalProperties.limits.maxMemoryAllocationCount,
      sharedPhysicalProperties.limits.maxStorageBufferRange,
      sharedPhysicalProperties.limits.nonCoherentAtomSize,
      sharedPhysicalProperties.limits.bufferImageGranularity,
      memoryBudgetSupported,
      diagnostics,
      debugUtilsEnabled,
      validation,
      validationMessenger,
      validationMessengerCreated,
      instanceDestroyAvailable,
      deviceDestroyAvailable,
      objectAccounting,
      sharedObjectAccounting,
      host,
      presentQueue,
      presentFamilyIndex)

    CreateCommandResources()
    let width = if requestedWidth > 0 { requestedWidth } else { Math.Max(1, host.FramebufferWidth) }
    let height = if requestedHeight > 0 { requestedHeight } else { Math.Max(1, host.FramebufferHeight) }
    if host.HasPresentationSurface && !RecreateSwapchain(width, height, true) {
      throw InvalidOperationException("Vulkan initial swapchain creation failed")
    }
    if let probe = CandidateStartupForTest { probe(this) }
    runtime!!.Runtime.Publish()
    validation = nil
    validationMessenger = VkDebugUtilsMessengerEXT.Null
    validationMessengerCreated = false
  }

  private func CreateSurface() {
    var createdSurfaceRaw uint64 = 0uL
    if !host.CreateVulkanSurface(instance.Raw, out createdSurfaceRaw) || createdSurfaceRaw == 0uL {
      throw InvalidOperationException("Vulkan surface creation failed")
    }
    let createdSurface = VkSurfaceKHR(createdSurfaceRaw)
    try {
      if let accounting = windowObjectAccounting {
        accounting.Allocate()
      }
    } catch (error Exception) {
      try { host.DestroyVulkanSurface(instance.Raw, createdSurface.Raw) } catch (cleanup Exception) { }
      rethrow
    }
    surface = createdSurface
    surfaceCreated = true
  }

  private func ApplySharedRuntime(shared VulkanSharedLease) {
    let owner = shared.Runtime
    diagnostics = owner.Diagnostics
    objectAccounting = owner.ObjectAccounting
    sharedObjectAccounting = nil
    windowObjectAccounting = nil
    if let accounting = objectAccounting {
      sharedObjectAccounting = VulkanObjectAccounting(accounting)
      windowObjectAccounting = VulkanObjectAccounting(accounting)
    }
    instance = owner.Instance
    instanceDispatch = owner.InstanceDispatch
    physicalDevice = owner.PhysicalDevice
    device = owner.Device
    dispatch = owner.Dispatch
    queue = owner.GraphicsQueue
    presentQueue = owner.PresentQueue
    queueFamilyIndex = owner.GraphicsFamilyIndex
    presentFamilyIndex = owner.PresentFamilyIndex
    deviceWaitIdleAddress = owner.DeviceWaitIdleAddress
    instanceMaintenanceVariant = owner.InstanceMaintenanceVariant
    swapchainMaintenanceVariant = owner.SwapchainMaintenanceVariant
    debugUtilsEnabled = owner.DebugUtilsEnabled
    deviceFacts = owner.Facts
    memoryAllocator = owner.MemoryAllocator
    imageResources = owner.ImageResources
    timestampValidBits = deviceFacts.TimestampValidBits
    timestampPeriod = deviceFacts.TimestampPeriod
    timestampComputeAndGraphics = deviceFacts.TimestampComputeAndGraphics
    instanceDestroyAvailable = true
    deviceDestroyAvailable = true
  }

  private func ValidateSharedPresentationSupport() {
    var supported VkBool32 = VkConstants.VK_FALSE
    let surfaceSupport = instanceDispatch.vkGetPhysicalDeviceSurfaceSupportKHR
    let result = surfaceSupport(physicalDevice, presentFamilyIndex, surface, &supported)
    if result != VkConstants.VK_SUCCESS || supported != VkConstants.VK_TRUE {
      throw InvalidOperationException("Vulkan shared queue does not support the SDL surface")
    }
  }

  private func CreateInstance() {
    instance = VulkanDeviceBootstrap.CreateInstance(
      getProcAddress,
      host,
      diagnostics,
      sharedObjectAccounting,
      diagnosticWindowHandle,
      out instanceMaintenanceVariant,
      out debugUtilsEnabled,
      out validation)
  }

  private func LoadInstanceDispatch() {
    VulkanDeviceBootstrap.LoadInstanceDispatch(
      getProcAddress,
      instance,
      host.HasPresentationSurface,
      debugUtilsEnabled,
      out instanceDispatch,
      out instanceDestroyAvailable,
      out formatModifierQueryAvailable)
    if debugUtilsEnabled {
      CreateValidationMessenger()
    }
  }

  private func CreateValidationMessenger() {
    if !debugUtilsEnabled || validation == nil || instance == VkInstance.Null {
      return
    }
    let currentValidation = validation!!
    var createInfo = currentValidation.CreateInfo()
    let createMessenger = instanceDispatch.vkCreateDebugUtilsMessengerEXT
    var createdMessenger VkDebugUtilsMessengerEXT = VkDebugUtilsMessengerEXT.Null
    let result = createMessenger(instance, &createInfo, nil, &createdMessenger)
    RecordDiagnosticResult(VulkanDiagnosticEventIds.ValidationMessage, result)
    if result != VkConstants.VK_SUCCESS || createdMessenger == VkDebugUtilsMessengerEXT.Null {
      throw InvalidOperationException("vkCreateDebugUtilsMessengerEXT failed: " + result.ToString())
    }
    validationMessenger = createdMessenger
    try {
      if let accounting = sharedObjectAccounting {
        accounting.Allocate()
      }
    } catch (error Exception) {
      let destroyMessenger = instanceDispatch.vkDestroyDebugUtilsMessengerEXT
      destroyMessenger(instance, validationMessenger, nil)
      validationMessenger = VkDebugUtilsMessengerEXT.Null
      rethrow
    }
    validationMessengerCreated = true
    currentValidation.KeepAlive()
  }

  private func DestroyValidationMessenger() {
    if validationMessengerCreated && instance != VkInstance.Null
      && instanceDispatch.vkDestroyDebugUtilsMessengerEXT != nil {
        let destroyMessenger = instanceDispatch.vkDestroyDebugUtilsMessengerEXT
        destroyMessenger(instance, validationMessenger, nil)
        if let accounting = sharedObjectAccounting {
          accounting.Release()
        }
        validationMessenger = VkDebugUtilsMessengerEXT.Null
        validationMessengerCreated = false
      }
    if let currentValidation = validation {
      currentValidation.KeepAlive()
    }
  }

  shared {
    internal var CandidateStartupForTest Action[VulkanWindowTarget]?
    internal func NoUsableDriverMessage() string {
      var message = "No usable Vulkan driver was found."
      for name in []string{"VK_DRIVER_FILES", "VK_ICD_FILENAMES"} {
        if let value = Environment.GetEnvironmentVariable(name) {
          message += " " + name + "='" + value + "'."
        }
      }
      return message + " See https://github.com/obselate/goo/blob/main/docs/platform-preflight.md."
    }

    private func DeviceRank(deviceType int32) int32
    -> VulkanDeviceBootstrap.DeviceRank(deviceType)
  }

  private func SelectPhysicalDevice() {
    softwareFallbackEligible = true
    var count uint32 = 0u
    let enumerate = instanceDispatch.vkEnumeratePhysicalDevices
    let enumerated = enumerate(instance, &count, nil)
    if enumerated == VkConstants.VK_ERROR_INITIALIZATION_FAILED
      || (enumerated == VkConstants.VK_SUCCESS && count == 0u) {
      throw VulkanDeviceUnavailableException(NoUsableDriverMessage())
    }
    if enumerated != VkConstants.VK_SUCCESS { throw InvalidOperationException("Vulkan physical device enumeration failed") }
    let initialDevices * VkPhysicalDevice = stackalloc[int32(count)]VkPhysicalDevice
    var deviceValues = Span[VkPhysicalDevice](initialDevices, int32(count))
    while true {
      var result VkResult
      fixed devices * VkPhysicalDevice = deviceValues {
        result = enumerate(instance, &count, devices)
      }
      if result == VkConstants.VK_SUCCESS { break }
      if result != VkConstants.VK_INCOMPLETE {
        throw InvalidOperationException("Vulkan physical device enumeration failed")
      }
      count = 0u
      let recounted = enumerate(instance, &count, nil)
      if recounted == VkConstants.VK_ERROR_INITIALIZATION_FAILED
        || (recounted == VkConstants.VK_SUCCESS && count == 0u) {
        throw VulkanDeviceUnavailableException(NoUsableDriverMessage())
      }
      if recounted != VkConstants.VK_SUCCESS { throw InvalidOperationException("Vulkan physical device enumeration failed") }
      if count > uint32(deviceValues.Length) {
        deviceValues = Span[VkPhysicalDevice]([int32(count)]VkPhysicalDevice)
      }
    }
    let properties * VkPhysicalDeviceProperties = stackalloc[int32(count)]VkPhysicalDeviceProperties
    let order * int32 = stackalloc[int32(count)]int32
    let ranks * int32 = stackalloc[int32(count)]int32
    let getProperties = instanceDispatch.vkGetPhysicalDeviceProperties
    let preserveOrder = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("DRI_PRIME"))
      || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("VK_LOADER_DEVICE_SELECT"))
      || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("MESA_VK_DEVICE_SELECT"))
      || Environment.GetEnvironmentVariable("MESA_VK_DEVICE_SELECT_FORCE_DEFAULT_DEVICE") == "1"
      || Environment.GetEnvironmentVariable("__NV_PRIME_RENDER_OFFLOAD") == "1"
      || !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("__VK_LAYER_NV_optimus"))
    let preferredLuid = if !preserveOrder && OperatingSystem.IsWindows()
      && host.Transparent && host.WindowsPresentationHandle != nint(0) {
      WindowsCompositionDevice.TryGetPreferredAdapterLuid(host.WindowsPresentationHandle)
    } else { 0uL }
    for index in 0 ... int32(count) {
      getProperties(deviceValues[index], &properties[index])
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.Adapter(&properties[index]) }
      var candidateRank = DeviceRank(properties[index].deviceType)
      if preferredLuid != 0uL
        && properties[index].deviceType != VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU
        && VulkanCompositionPresentation.TryGetDeviceLuid(instanceDispatch, deviceValues[index]) == preferredLuid {
        candidateRank = candidateRank + 10
      }
      ranks[index] = candidateRank
      order[index] = index
      if preserveOrder { continue }
      var position = index
      while position > 0 {
          let currentIndex = order[position]
          let previousIndex = order[position - 1]
          if ranks[currentIndex] <= ranks[previousIndex] {
            break
          }
          order[position - 1] = currentIndex
          order[position] = previousIndex
          position = position - 1
        }
    }
    var selectedName = ""
    var rejected = ""
    var opaqueCount = 0
    let preferTransparency = host.Transparent && host.HasPresentationSurface
    for pass in 0 ... 2 {
      let candidateCount = pass == 0 ? int32(count) : opaqueCount
      for index in 0 ... candidateCount {
        let candidateIndex = order[index]
        var deferred = false
        let reason = if selectedName != "" {
          "lower priority, not attempted"
        } else if properties[candidateIndex].deviceType == VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU
          && host.SupportsSoftwareFallback && VulkanDrivers.ManualLoader && !VulkanDrivers.Enabled {
          "bundled software renderer preferred"
        } else {
          TryStartPhysicalDevice(deviceValues[candidateIndex], properties[candidateIndex],
            preferTransparency && pass == 0, out deferred)
        }
        if deferred {
          order[opaqueCount] = candidateIndex
          opaqueCount++
        } else {
          let name = Marshal.PtrToStringUTF8(nint(&properties[candidateIndex].deviceName[0])) ?? "unknown"
          if reason == "" {
            selectedName = name
          } else {
            rejected = rejected + (if rejected == "" { "" } else { ", " }) + name + ": " + reason
          }
        }
      }
      if selectedName != "" || opaqueCount == 0 { break }
    }
    if selectedName == "" {
      if softwareFallbackEligible {
        throw VulkanDeviceUnavailableException("No Vulkan physical device satisfies the Goo presentation requirements: " + rejected)
      }
      throw InvalidOperationException("No Vulkan physical device satisfies the Goo presentation requirements: " + rejected)
    }
    if let current = diagnostics {
      current.WriteDevice(Console.Error, selectedName,
        if preserveOrder { "loader" } else { "deviceType" }, rejected, VulkanDrivers.FallbackReason)
    }
  }

  private func CanUseWindowsComposition(candidate VkPhysicalDevice) bool ->
    OperatingSystem.IsWindows()
      && !host.IsPopup
      && host.WindowsPresentationHandle != nint(0)
      && VulkanCompositionPresentation.CanPresent(instanceDispatch, candidate)

  private func TryStartPhysicalDevice(candidate VkPhysicalDevice, properties VkPhysicalDeviceProperties,
    preferTransparency bool, out deferred bool) string {
    deferred = false
    if properties.apiVersion < VkConstants.VK_API_VERSION_1_3 { return "Vulkan 1.3 unavailable" }
    if !HasGraphicsPresentationQueue(candidate) { return "graphics presentation queue unavailable" }
    if !HasRequiredDeviceExtensions(candidate) { return "required device extensions unavailable" }
    let missingFeatures = MissingRequiredFeatures(candidate)
    if missingFeatures != "" { return missingFeatures }
    physicalDevice = candidate
    timestampPeriod = properties.limits.timestampPeriod
    timestampComputeAndGraphics = properties.limits.timestampComputeAndGraphics
    deviceFacts = VulkanSharedDeviceFacts{
      ApiVersion: properties.apiVersion,
      DriverVersion: properties.driverVersion,
      VendorId: properties.vendorID,
      DeviceId: properties.deviceID,
      DeviceType: properties.deviceType,
      MaxImageDimension2D: properties.limits.maxImageDimension2D,
      DeviceName: Marshal.PtrToStringUTF8(nint(&properties.deviceName[0])) ?? "",
      TimestampValidBits: timestampValidBits,
      TimestampPeriod: timestampPeriod,
      TimestampComputeAndGraphics: timestampComputeAndGraphics,
      SwapchainMutableFormat: deviceFacts.SwapchainMutableFormat,
      IncrementalPresent: deviceFacts.IncrementalPresent,
    }
    try {
      if preferTransparency {
        guard let capabilities = QuerySurfaceCapabilities() else {
          surfaceLost = true
          throw InvalidOperationException("Vulkan surface was lost during device selection")
        }
        if SelectCompositeAlpha(capabilities.supportedCompositeAlpha, true, host.AllowInheritedCompositeAlpha)
          == VkCompositeAlphaFlagBitsKHR(0)
          && !CanUseWindowsComposition(candidate) {
          deferred = true
          return ""
        }
      }
      CreateCandidateRuntime()
    } catch (error Exception) {
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.Exception(error) }
      if !(error is VulkanDeviceUnavailableException) { softwareFallbackEligible = false }
      DestroyWindowResources()
      if let candidateRuntime = runtime {
        candidateRuntime.ReleaseAfterIdle()
        runtime = nil
      } else if device != VkDevice.Null {
        let destroyDevice = ResolveGlobalProc(instance, "vkDestroyDevice") as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
        if destroyDevice == nil {
          throw InvalidOperationException("vkDestroyDevice is unavailable during candidate rollback", error)
        }
        let destroy = destroyDevice
        destroy(device, nil)
        sharedObjectAccounting?.Release()
      }
      device = VkDevice.Null
      dispatch = VkDeviceDispatch{}
      deviceDestroyAvailable = false
      deviceWaitIdleAddress = nint(0)
      memoryAllocator = nil
      startupFirstSwapchainRecorded = false
      startupFirstRendererRecorded = false
      if surfaceLost || (error is ExternalException && error.ErrorCode == int32(VkConstants.VK_ERROR_SURFACE_LOST_KHR)) {
        rethrow
      }
      return error.Message
    }
    CaptureDiagnosticDeviceFacts(properties)
    CaptureDiagnosticTimestampCapabilities()
    return ""
  }

  private func HasGraphicsPresentationQueue(candidate VkPhysicalDevice) bool {
    if !VulkanDeviceBootstrap.SelectQueueFamilies(
      instanceDispatch,
      candidate,
      host.HasPresentationSurface,
      surface,
      out var selection) {
      return false
    }
    queueFamilyIndex = selection.GraphicsFamilyIndex
    graphicsFamilyQueueCount = selection.GraphicsQueueCount
    presentFamilyIndex = selection.PresentFamilyIndex
    timestampValidBits = selection.TimestampValidBits
    return true
  }

  private func HasRequiredDeviceExtensions(candidate VkPhysicalDevice) bool {
    if !VulkanDeviceBootstrap.HasRequiredDeviceExtensions(
      instanceDispatch,
      candidate,
      instanceMaintenanceVariant,
      formatModifierQueryAvailable,
      out var capabilities) {
      deviceCapabilities = capabilities
      swapchainMaintenanceVariant = capabilities.SwapchainMaintenanceVariant
      portabilitySubsetSupported = capabilities.PortabilitySubsetSupported
      memoryBudgetSupported = capabilities.MemoryBudgetSupported
      deviceFacts.SwapchainMutableFormat = capabilities.SwapchainMutableFormat
      deviceFacts.IncrementalPresent = capabilities.IncrementalPresent
      return false
    }
    deviceCapabilities = capabilities
    swapchainMaintenanceVariant = capabilities.SwapchainMaintenanceVariant
    portabilitySubsetSupported = capabilities.PortabilitySubsetSupported
    memoryBudgetSupported = capabilities.MemoryBudgetSupported
    deviceFacts.SwapchainMutableFormat = capabilities.SwapchainMutableFormat
    deviceFacts.IncrementalPresent = capabilities.IncrementalPresent
    return true
  }

  private func MissingRequiredFeatures(candidate VkPhysicalDevice) string ->
    VulkanDeviceBootstrap.MissingRequiredFeatures(instanceDispatch, candidate, ref deviceCapabilities)

  private func CreateDevice() {
    device = VulkanDeviceBootstrap.CreateDevice(
      getProcAddress,
      instance,
      instanceDispatch,
      physicalDevice,
      VulkanQueueSelection{
        GraphicsFamilyIndex: queueFamilyIndex,
        GraphicsQueueCount: graphicsFamilyQueueCount,
        PresentFamilyIndex: presentFamilyIndex,
        TimestampValidBits: timestampValidBits,
      },
      deviceCapabilities,
      sharedObjectAccounting)
  }

  private func CreateCommandResources() {
    guard let activeRuntime = runtime else {
      throw InvalidOperationException("Vulkan shared runtime is unavailable")
    }
    startupRendererStart = DiagnosticTimestamp()
    memoryAllocator = activeRuntime.Runtime.MemoryAllocator
    imageResources = activeRuntime.Runtime.ImageResources
    if let currentDiagnostics = diagnostics {
      let currentTimestampState = VulkanDiagnosticTimestampState(currentDiagnostics, windowObjectAccounting)
      timestampState = currentTimestampState
      currentTimestampState.CreateTimestampQueryPool(
        device,
        dispatch,
        timestampValidBits,
        timestampPeriod,
        timestampComputeAndGraphics,
        activeRuntime)
    }
    let buffers * VkCommandBuffer = stackalloc[2]VkCommandBuffer
    let commandAllocation = VulkanCommandFactory.CreatePoolAndAllocate(
      device,
      dispatch,
      windowObjectAccounting,
      queueFamilyIndex,
      uint32(VkConstants.VK_COMMAND_POOL_CREATE_TRANSIENT_BIT)
      | uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
      VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY,
      2u,
      buffers)
    commandPool = commandAllocation.Pool
    commandBufferObjectCount = commandAllocation.BufferCount
    frameSlots.Create(
      device,
      dispatch,
      buffers[0],
      buffers[1],
      windowObjectAccounting,
      activeRuntime)
    imageScene = VulkanImageScene(
      activeRuntime.Runtime.ImageIdentityRegistry,
      activeRuntime.Runtime.ImageResources,
      activeRuntime.Runtime.Generation)
    var physicalProperties = VkPhysicalDeviceProperties{}
    let getPhysicalDeviceProperties = instanceDispatch.vkGetPhysicalDeviceProperties
    getPhysicalDeviceProperties(physicalDevice, &physicalProperties)
    let maxAtlasBytes = uint64(physicalProperties.limits.maxTexelBufferElements) * 8uL
    let atlasByteSize = VulkanDeviceBootstrap.ResolveTextAtlasByteSize(maxAtlasBytes, diagnostics)
    let atlasMaxByteSize = VulkanDeviceBootstrap.ResolveTextAtlasMaxByteSize(maxAtlasBytes, atlasByteSize, diagnostics)
    if atlasByteSize < 8192uL {
      throw InvalidOperationException("Vulkan text atlas capacity is too small")
    }
    textAtlas = VulkanTextAtlasSet(device, dispatch, memoryAllocator!!, atlasByteSize,
      physicalProperties.limits.maxTexelBufferElements,
      activeRuntime.Runtime.PrimitiveState.TextDescriptorSetLayout, windowObjectAccounting,
      diagnostics, activeRuntime.Runtime.Generation, atlasMaxByteSize)
    colorGlyphAtlas = VulkanColorGlyphAtlas(device, dispatch, memoryAllocator!!,
      activeRuntime.Runtime.ImageResources, activeRuntime.Runtime.ImageIdentityRegistry,
      activeRuntime.Runtime.Generation, windowObjectAccounting, diagnostics)
    textScene = VulkanTextScene(textAtlas!!, colorGlyphAtlas)
    RebuildFrameResources()
    if let currentDiagnostics = diagnostics {
      textAtlasDiagnosticsToken = currentDiagnostics.RegisterTextAtlasContribution()
    }
  }

  private func AcquireQueue() {
    VulkanDeviceBootstrap.AcquireQueues(
      dispatch,
      device,
      VulkanQueueSelection{
        GraphicsFamilyIndex: queueFamilyIndex,
        GraphicsQueueCount: graphicsFamilyQueueCount,
        PresentFamilyIndex: presentFamilyIndex,
        TimestampValidBits: timestampValidBits,
      },
      out queue,
      out presentQueue)
  }
}

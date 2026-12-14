package Goo

import Goo.Embedding

internal unsafe partial class VulkanWindowTarget {
  private var forceFullRedraw bool
  private var recoveryPending bool
  private var recoveryFailure VulkanTerminalFailure?
  private var nativePresentationReleased bool
  private var nativePresentationReleaseFailure string?
  internal prop TerminalFailure VulkanTerminalFailure? { get -> recoveryFailure ?? swapchainPresenter.StartupFailure }
  internal prop HasDesktopHost bool { get -> host is SdlHost }

  public func DrainStartupForRecovery() bool -> DrainStartup(false)

  public func RecoveryRuntime() VulkanSharedLease? -> runtime

  internal func ReleasePresentationForSoftware() string? {
    if let failure = nativePresentationReleaseFailure ?? swapchainPresenter.StartupReleaseFailure { return failure }
    if recoveryFailure == nil || !nativePresentationReleased || runtime != nil || QueueWorkPending
      || swapchainPresenter.HasStartupTask || surfaceCreated || generation != nil || retiredSwapchains.Count != 0 {
      return "Vulkan native presentation teardown did not finish"
    }
    Dispose()
    return if disposed { nil } else { "Vulkan target disposal did not finish" }
  }

  public func ServiceRecoveryQueueCompletion() {
    if queueStage == QueueStageSubmit || queueStage == QueueStageSubmitRetry {
      PollQueueCompletion()
    }
    offscreenRenderer?.PollQueueCompletion()
  }

  public func RecordDeviceRecovery(result VkResult, oldGeneration uint64,
    targetCount int32) {
      if let currentDiagnostics = diagnostics {
        currentDiagnostics.AddCounter(VulkanCounterId.DeviceRecoveryCount)
      }
      let newGeneration = if let currentRuntime = runtime {
        currentRuntime.Runtime.Generation
      } else {
        0uL
      }
      RecordDiagnosticEvent(
        VulkanDiagnosticEventIds.RuntimeDeviceLost,
        VulkanDiagnosticCategories.Recovery,
        1uL,
        int32(result),
        oldGeneration,
        0uL)
      RecordDiagnosticEvent(
        VulkanDiagnosticEventIds.RuntimeRecovery,
        VulkanDiagnosticCategories.Recovery,
        0uL,
        0,
        newGeneration,
        targetCount > 1 ? uint64(targetCount) : 1uL)
    }

  public func RecordDeviceRecoveryFailure(result VkResult) {
    CaptureDiagnosticFatal(int32(result), VulkanDiagnosticEventIds.RuntimeRecovery)
  }

  public func AbandonForDeviceRecovery() {
    let staleLease = runtime
    offscreenRenderer?.AbandonForDeviceRecovery(releaseRuntime: true)
    offscreenRenderer = nil
    AbandonReadbackAfterDeviceLoss()
    PrepareForDeviceRecovery()
    runtime = nil
    if let lease = staleLease {
      lease.AbandonAfterDeviceLoss()
    }
  }

  public func CleanupFailedDeviceRecovery() {
    try { DrainStartup(true) } catch (cleanup Exception) { nativePresentationReleaseFailure ??= cleanup.Message }
    let staleLease = runtime
    offscreenRenderer?.AbandonForDeviceRecovery(releaseRuntime: true)
    offscreenRenderer = nil
    AbandonReadbackAfterDeviceLoss()
    if staleLease == nil {
      CleanupUnpublishedBootstrap()
    }
    try { PrepareForDeviceRecovery() } catch (cleanup Exception) { nativePresentationReleaseFailure ??= cleanup.Message }
    runtime = nil
    if let lease = staleLease {
      try { lease.AbandonAfterDeviceLoss() } catch (cleanup Exception) { nativePresentationReleaseFailure ??= cleanup.Message }
    }
  }

  private func CleanupUnpublishedBootstrap() {
    let staleInstance = instance
    let staleDevice = device
    let staleSurface = surface
    let staleSurfaceCreated = surfaceCreated
    surface = VkSurfaceKHR.Null
    surfaceCreated = false
    ReleaseSurfaceAfterDeviceLoss(staleSurfaceCreated, staleInstance, staleSurface)
    if staleDevice != VkDevice.Null {
      var destroyed = false
      if deviceDestroyAvailable {
        try {
          let destroyDevice = dispatch.vkDestroyDevice
          destroyDevice(staleDevice, nil)
          destroyed = true
        } catch (cleanup Exception) { }
      } else if staleInstance != VkInstance.Null {
        try {
          let nullable = ResolveGlobalProc(staleInstance, "vkDestroyDevice") as (unmanaged[Cdecl](VkDevice, *VkAllocationCallbacks) -> void)?
          if nullable != nil {
            let destroyDevice = nullable
            destroyDevice(staleDevice, nil)
            destroyed = true
          }
        } catch (cleanup Exception) { }
      }
      if destroyed {
        if let accounting = sharedObjectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
      }
      device = VkDevice.Null
    }
    try { DestroyValidationMessenger() } catch (cleanup Exception) { }
    if staleInstance != VkInstance.Null {
      var destroyed = false
      if instanceDestroyAvailable {
        try {
          let destroyInstance = instanceDispatch.vkDestroyInstance
          destroyInstance(staleInstance, nil)
          destroyed = true
        } catch (cleanup Exception) { }
      } else {
        try {
          let nullable = ResolveGlobalProc(staleInstance, "vkDestroyInstance") as (unmanaged[Cdecl](VkInstance, *VkAllocationCallbacks) -> void)?
          if nullable != nil {
            let destroyInstance = nullable
            destroyInstance(staleInstance, nil)
            destroyed = true
          }
        } catch (cleanup Exception) { }
      }
      if destroyed {
        if let accounting = sharedObjectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
      }
      instance = VkInstance.Null
    }
  }

  private func AbandonAfterDeviceLossForClose() {
    let staleLease = runtime
    AbandonReadbackAfterDeviceLoss()
    try { PrepareForDeviceRecovery() } catch (cleanup Exception) { }
    runtime = nil
    if let lease = staleLease {
      try { lease.AbandonAfterDeviceLoss() } catch (cleanup Exception) { }
    }
    if vulkanLoaded {
      try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
      vulkanLoaded = false
    }
  }

  private func PrepareForDeviceRecovery() {
    nativePresentationReleased = false
    if runtime?.Runtime.QueueWorker.HasOutstandingWork == true {
      nativePresentationReleaseFailure ??= "Vulkan queue worker still has outstanding work"
    }
    DrainStartup(true)
    CloseExternalSessions(GpuSurfaceStatus.DeviceLost)
    startupState = VulkanWindowStartupState.None
    InvalidateLastPresentedImageState()
    frameFailed = false
    recoveryPending = true
    if queueStage == QueueStagePresent {
      if queueMailbox?.TakePresentCompletion(out let result) == true {
        host.FinishNativePresent(result == VkConstants.VK_SUCCESS || result == VkConstants.VK_SUBOPTIMAL_KHR)
      } else { nativePresentationReleaseFailure ??= "Vulkan native present had not completed" }
    }
    submissionWake = nil
    queueMailbox = nil
    queueStage = QueueStageIdle
    pendingGlobalSubmissionSerial = 0uL
    pendingSubmitStart = 0uL
    pendingPresentStart = 0uL
    pendingPresentFence = VkFence.Null
    completedGraphicsSubmissionSerial = 0uL
    let staleImageScene = imageScene
    imageScene = nil
    if let scene = staleImageScene {
      try { scene.Dispose() } catch (cleanup Exception) { }
    }
    textScene = nil
    RemoveTextAtlasDiagnosticContribution()
    let resources = frameResources
    colorGlyphAtlas = nil
    textAtlas = nil
    primitiveRenderer = nil
    layerPool = nil
    RebuildFrameResources()
    for resource in resources {
      try { resource.DisposeAfterDeviceLoss() } catch (cleanup Exception) { }
    }
    let staleTimestampState = timestampState
    timestampState = nil
    if let current = staleTimestampState {
      try { current.ForceDestroyTimestampQueryPool() } catch (cleanup Exception) {
        try { current.AbandonTimestampQueryPool() } catch (cleanup Exception) { }
      }
    }
    let staleGeneration = generation
    var swapchainFailure = swapchainPresenter.StartupReleaseFailure
    try {
      let currentFailure = staleGeneration?.DisposeAfterDeviceLoss()
      let retiredFailure = retiredSwapchains.DisposeAfterDeviceLoss()
      swapchainFailure ??= currentFailure ?? retiredFailure
      generation = nil
      CaptureDiagnosticSwapchains()
    } catch (cleanup Exception) { swapchainFailure ??= cleanup.Message }
    nativePresentationReleaseFailure ??= swapchainFailure
    presentationRetirement.ResetAfterDeviceLoss()
    frameSlots.DisposeAfterDeviceLoss()
    let staleDevice = device
    let staleCommandPool = commandPool
    let staleCommandBufferCount = commandBufferObjectCount
    commandPool = VkCommandPool.Null
    commandBufferObjectCount = 0
    if staleCommandPool != VkCommandPool.Null && staleDevice != VkDevice.Null {
      let destroyCommandPool = dispatch.vkDestroyCommandPool
      try { destroyCommandPool(staleDevice, staleCommandPool, nil) } catch (cleanup Exception) { }
      var bufferIndex int32 = 0
      while bufferIndex < staleCommandBufferCount {
        if let accounting = windowObjectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
        bufferIndex = bufferIndex + 1
      }
      if let accounting = windowObjectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    if swapchainFailure == nil {
      ReleaseSurfaceAfterDeviceLoss(surfaceCreated, instance, surface)
    }
    runtime = nil
    memoryAllocator = nil
    imageResources = nil
    instance = VkInstance.Null
    instanceDispatch = VkInstanceDispatch{}
    instanceMaintenanceVariant = VulkanSwapchainMaintenanceVariant.None
    swapchainMaintenanceVariant = VulkanSwapchainMaintenanceVariant.None
    portabilitySubsetSupported = false
    physicalDevice = VkPhysicalDevice.Null
    device = VkDevice.Null
    dispatch = VkDeviceDispatch{}
    queue = VkQueue.Null
    presentQueue = VkQueue.Null
    queueFamilyIndex = 0u
    presentFamilyIndex = 0u
    graphicsFamilyQueueCount = 1u
    deviceCapabilities = VulkanDeviceCapabilities{}
    deviceWaitIdleAddress = nint(0)
    memoryBudgetSupported = false
    debugUtilsEnabled = false
    instanceDestroyAvailable = false
    deviceDestroyAvailable = false
    validation = nil
    validationMessenger = VkDebugUtilsMessengerEXT.Null
    validationMessengerCreated = false
    timestampValidBits = 0u
    timestampPeriod = 0.0F
    timestampComputeAndGraphics = VkConstants.VK_FALSE
    deviceFacts = VulkanSharedDeviceFacts{}
    surface = VkSurfaceKHR.Null
    surfaceCreated = false
    frameBegun = false
    renderingBegun = false
    frameRendered = false
    frameRenderDeferred = false
    initialImageUploadFrame = false
    clipMaskFrameStarted = false
    clipMaskFramePrepared = false
    activeFrameSlot = nil
    activeFrameSlotIndex = 0u
    activeImageIndex = 0u
    activeImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
    activeFrameId = 0uL
    recreatePending = true
    surfaceLost = false
    forceFullRedraw = true
    nativePresentationReleased = nativePresentationReleaseFailure == nil && swapchainPresenter.StartupReleaseFailure == nil
  }

  private func ReleaseSurfaceAfterDeviceLoss(created bool, owner VkInstance, handle VkSurfaceKHR) {
    if !created { return }
    if handle == VkSurfaceKHR.Null || owner == VkInstance.Null {
      nativePresentationReleaseFailure ??= "Vulkan surface ownership was not recorded"
      return
    }
    try {
      host.DestroyVulkanSurface(owner.Raw, handle.Raw)
      windowObjectAccounting?.Release()
    } catch (cleanup Exception) { nativePresentationReleaseFailure ??= cleanup.Message }
  }

  public func RebuildAfterDeviceRecovery() {
    nativePresentationReleased = false
    Bootstrap()
    if let probe = RecoveryStartupForTest { probe(this) }
    sceneCompiler.SetTextScene(textScene)
    sceneCompiler.SetImageScene(imageScene)
    let width = if requestedWidth > 0 { requestedWidth } else { framebufferWidth }
    let height = if requestedHeight > 0 { requestedHeight } else { framebufferHeight }
    if hidden {
      hideReleasePending = true
    } else if !StartupPending && generation == nil && width > 0 && height > 0 {
      if !RecreateSwapchain(width, height) {
        throw InvalidOperationException("Vulkan swapchain recreation failed during device recovery")
      }
    }
    frameFailed = false
    recoveryPending = false
    forceFullRedraw = true
  }

  public func FinishDeviceRecovery() {
    frameFailed = false
    recoveryPending = false
    forceFullRedraw = true
  }

  public func MarkRecoveryTerminal(failure VulkanTerminalFailure) {
    recoveryFailure = failure
    frameFailed = true
    recoveryPending = false
    runtime = nil
  }
}

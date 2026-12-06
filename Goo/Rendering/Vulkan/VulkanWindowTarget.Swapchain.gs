package Goo

import System.Threading.Tasks

internal unsafe partial class VulkanWindowTarget {
  private var nextGenerationId uint64 = 1uL
  private var hidden bool
  private var hideReleasePending bool
  private var startupState VulkanWindowStartupState
  private let swapchainPresenter VulkanSwapchainPresenter = VulkanSwapchainPresenter()
  internal prop StartupPending bool { get -> startupState == VulkanWindowStartupState.Pending
    || startupState == VulkanWindowStartupState.Ready
    || (startupState == VulkanWindowStartupState.Closing && swapchainPresenter.HasStartupTask) }

  public func SetHidden(value bool) {
    if disposed || hidden == value { return }
    hidden = value
    hideReleasePending = value
    if value {
      CancelDeferredInitialFrame()
    } else if host.IsLayerWindow {
      firstPresentationPending = true
      initialImageWaitStarted = 0
    }
    recreatePending = true
    forceFullRedraw = true
    PollQueueCompletion()
    host.Wake()
  }

  private func ReleaseHiddenResources() {
    if runtime?.Runtime.DeviceLost == true {
      hideReleasePending = false
      return
    }
    if readbackRequest?.State == VulkanReadbackState.Pending {
      let result = PollReadback()
      if result == VkConstants.VK_NOT_READY || result == VkConstants.VK_TIMEOUT { return }
      if result != VkConstants.VK_SUCCESS {
        HandleFrameFailure(result, VulkanDiagnosticEventIds.PresentWait)
        return
      }
    }
    if !WaitForGpu() || !RetireCurrentSwapchain(false) { return }
    PollRetiredSwapchains()
    if retiredSwapchains.Count != 0 { return }
    ClearReadbackPrerequisite()
    let completed = CompletedGlobalSubmissionSerial()
    primitiveRenderer?.Collect(completed)
    primitiveRenderer?.Dispose()
    primitiveRenderer = nil
    layerPool?.Dispose()
    layerPool = nil
    RebuildFrameResources()
    hideReleasePending = false
  }

  private func RecreateSwapchain(width int32, height int32, startup bool = false) bool {
    using let profile = FrameProfileScope(FrameProfileStage.Swapchain)
    if width <= 0 || height <= 0 {
      recreatePending = true
      return true
    }
    if !startup && !surfaceLost && primitiveRenderer != nil && layerPool != nil
      && generation?.TryResizeComposition(width, height, vsync) == true {
      InvalidateLastPresentedImageState()
      framebufferWidth = width
      framebufferHeight = height
      requestedWidth = width
      requestedHeight = height
      recreatePending = false
      forceFullRedraw = true
      return true
    }
    if !WaitForGpu() {
      return false
    }
    let completedGlobalSubmissionSerial = CompletedGlobalSubmissionSerial()
    if let renderer = primitiveRenderer {
      renderer.Collect(completedGlobalSubmissionSerial)
    }
    layerPool?.Collect(completedGlobalSubmissionSerial, resizing: true)
    var surfaceRecovery = false
    if surfaceLost {
      surfaceRecovery = true
      if !RetireCurrentSwapchain(true) {
        return false
      }
      if !RecreateSurface() {
        return false
      }
      surfaceLost = false
    }
    var next VulkanSwapchainGeneration?
    try {
      if !TryCreateGeneration(width, height, out next) {
        if startup { return false }
        if !surfaceLost {
          return false
        }
        surfaceRecovery = true
        if !RetireCurrentSwapchain(true) {
          return false
        }
        if !RecreateSurface() {
          return false
        }
        surfaceLost = false
        if !TryCreateGeneration(width, height, out next) {
          return false
        }
      }
    } catch (error System.Runtime.InteropServices.ExternalException) {
      recreatePending = true
      if error.ErrorCode == int32(VkConstants.VK_ERROR_DEVICE_LOST) {
        HandleFrameFailure(VkConstants.VK_ERROR_DEVICE_LOST, VulkanDiagnosticEventIds.SwapchainCreate)
      } else {
        frameFailureRetryable = true
        surfaceLost = error.ErrorCode == int32(VkConstants.VK_ERROR_SURFACE_LOST_KHR)
        RetireCurrentSwapchain(false)
      }
      return false
    }
    guard let created = next else {
      recreatePending = true
      return true
    }
    let oldFormat = if let old = generation { old.Format } else { VkFormat(-1) }
    nextGenerationId++
    let old = generation
    if primitiveRenderer != nil && oldFormat != created.Format {
      primitiveRenderer!!.Dispose()
      primitiveRenderer = nil
    }
    if layerPool != nil && oldFormat != created.Format {
      layerPool!!.Dispose()
      layerPool = nil
    }
    RebuildFrameResources()
    generation = created
    IsTransparent = created.IsTransparent
    if let previous = old {
      InvalidateLastPresentedImageState()
      retiredSwapchains.Enqueue(previous, presentationRetirement)
      CaptureDiagnosticSwapchains()
      if !previous.PresentFenceEnabled {
        let idleResult = WaitDeviceIdleResult()
        if idleResult != VkConstants.VK_SUCCESS {
          RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, idleResult)
          HandleFrameFailure(idleResult, VulkanDiagnosticEventIds.PresentWait)
          return false
        }
        DisposeRetiredSwapchains()
      }
    }
    if old == nil { CaptureDiagnosticSwapchains() }
    created.ResetSceneVersions()
    if primitiveRenderer == nil {
      guard let activeRuntime = runtime else {
        throw InvalidOperationException("Vulkan shared runtime is unavailable")
      }
      primitiveRenderer = VulkanPrimitiveRenderer(
        device,
        dispatch,
        created.Format,
        64,
        imageResources,
        activeRuntime.Runtime.Generation,
        activeRuntime.Runtime.MaxStorageBufferRange,
        activeRuntime.Runtime.PrimitiveState,
        2,
        textAtlas,
        windowObjectAccounting,
        memoryAllocator,
        memoryOwnerId)
    }
    if layerPool == nil {
      guard let allocator = memoryAllocator,
      let resources = imageResources,
      let layerRuntime = runtime else {
        throw InvalidOperationException("Vulkan layer pool resources are unavailable")
      }
      let policy = layerRuntime.Runtime.ResourcePolicy
      layerPool = VulkanOffscreenLayerPool(
        device,
        dispatch,
        allocator,
        resources.DescriptorSetLayout,
        layerRuntime.Runtime.PrimitiveState.BackdropMipSampledDescriptorSetLayout,
        layerRuntime.Runtime.PrimitiveState.BackdropMipStorageDescriptorSetLayout,
        created.Format,
        windowObjectAccounting,
        policy.OffscreenLayerInitialCapacity,
        layerRuntime.Runtime.Facts.MaxImageDimension2D,
        diagnostics,
        memoryOwnerId)
    }
    primitiveRenderer!!.SetLayerPool(layerPool)
    RebuildFrameResources()
    if !startupFirstRendererRecorded {
      startupFirstRendererRecorded = true
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.PerWindowRenderer,
        VulkanDiagnosticCategories.Window, startupRendererStart)
    }
    if surfaceRecovery {
      primitiveRenderer!!.InvalidateClipFrameRetention()
    }
    framebufferWidth = int32(created.Extent.width)
    framebufferHeight = int32(created.Extent.height)
    requestedWidth = width
    requestedHeight = height
    recreatePending = false
    forceFullRedraw = true
    if surfaceRecovery {
      diagnostics?.AddCounter(VulkanCounterId.SurfaceRecoveryCount)
    }
    return true
  }

  private func RetireCurrentSwapchain(destroySurface bool) bool {
    if let old = generation {
      if let activeRuntime = runtime {
        if activeRuntime.Runtime.QueueWorker.HasOutstandingWork {
          frameFailureRetryable = true
          host.Wake()
          return false
        }
      }
      InvalidateLastPresentedImageState()
      if !old.PresentFenceEnabled {
        let idleResult = WaitDeviceIdleResult()
        if idleResult != VkConstants.VK_SUCCESS {
          RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, idleResult)
          HandleFrameFailure(idleResult, VulkanDiagnosticEventIds.PresentWait)
          return false
        }
        retiredSwapchains.Enqueue(old, presentationRetirement)
        generation = nil
        CaptureDiagnosticSwapchains()
        DisposeRetiredSwapchains()
        if destroySurface {
          DestroyCurrentSurface()
        }
        return true
      }
      if destroySurface {
        let presentCompletionResult = old.PollForPresentCompletion(presentationRetirement)
        RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, presentCompletionResult)
        if presentCompletionResult == VkConstants.VK_NOT_READY
          || presentCompletionResult == VkConstants.VK_TIMEOUT{
            frameFailureRetryable = true
            return false
          }
        if presentCompletionResult != VkConstants.VK_SUCCESS {
          HandleFrameFailure(presentCompletionResult, VulkanDiagnosticEventIds.PresentWait)
          return false
        }
        if OperatingSystem.IsMacOS() {
          let idleResult = WaitDeviceIdleResult()
          if idleResult != VkConstants.VK_SUCCESS {
            RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, idleResult)
            HandleFrameFailure(idleResult, VulkanDiagnosticEventIds.PresentWait)
            return false
          }
        }
        old.Dispose()
        generation = nil
        CaptureDiagnosticSwapchains()
        DestroyCurrentSurface()
        return true
      }
      retiredSwapchains.Enqueue(old, presentationRetirement)
      generation = nil
      CaptureDiagnosticSwapchains()
      return true
    }
    if destroySurface {
      DestroyCurrentSurface()
    }
    return true
  }

  private func DestroyCurrentSurface() {
    if surfaceCreated && instance != VkInstance.Null {
      host.DestroyVulkanSurface(instance.Raw, surface.Raw)
      if let accounting = windowObjectAccounting {
        accounting.Release()
      }
    }
    surface = VkSurfaceKHR.Null
    surfaceCreated = false
  }

  private func CollectRetiredSwapchains() {
    let count = retiredSwapchains.Count
    if count == 0 { return }
    if OperatingSystem.IsMacOS() && presentationRetirement.HasReadyRetiredGeneration() {
      let idleResult = WaitDeviceIdleResult()
      if idleResult != VkConstants.VK_SUCCESS {
        RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, idleResult)
        HandleFrameFailure(idleResult, VulkanDiagnosticEventIds.PresentWait)
        return
      }
    }
    retiredSwapchains.CollectReady(presentationRetirement)
    if retiredSwapchains.Count != count { CaptureDiagnosticSwapchains() }
  }

  private func PollRetiredSwapchains() {
    var index int32 = 0
    while index < retiredSwapchains.Count {
      let retired = retiredSwapchains.Generation(index)
      let result = retired.PollForPresentCompletion(presentationRetirement)
      if result == VkConstants.VK_SUCCESS {
        if OperatingSystem.IsMacOS() {
          let idleResult = WaitDeviceIdleResult()
          if idleResult != VkConstants.VK_SUCCESS {
            RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, idleResult)
            HandleFrameFailure(idleResult, VulkanDiagnosticEventIds.PresentWait)
            return
          }
        }
        retiredSwapchains.CollectCompleted(index, presentationRetirement)
        CaptureDiagnosticSwapchains()
      } else if result == VkConstants.VK_NOT_READY || result == VkConstants.VK_TIMEOUT {
        index = index + 1
      } else {
        HandleFrameFailure(result, VulkanDiagnosticEventIds.PresentWait)
        return
      }
    }
  }

  private func DisposeRetiredSwapchains() {
    var presentCompletionResult VkResult = VkConstants.VK_SUCCESS
    while retiredSwapchains.TryWaitAndDisposeNext(
      presentationRetirement, out presentCompletionResult) {
        CaptureDiagnosticSwapchains()
        if presentCompletionResult != VkConstants.VK_SUCCESS {
          RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, presentCompletionResult)
        }
      }
  }

  private func WaitForOwnedWorkCompletion() VkResult {
    if frameBegun {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    if let activeRuntime = runtime {
      if activeRuntime.Runtime.QueueWorker.HasOutstandingWork {
        return VkConstants.VK_NOT_READY
      }
    }
    if let slot = frameSlots.Slot(0u) {
      let result = slot.WaitForCompletion()
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result != VkConstants.VK_SUCCESS {
        return result
      }
      presentationRetirement.CollectCompleted(0u, slot.LastCompletedSerial)
    }
    if let slot = frameSlots.Slot(1u) {
      let result = slot.WaitForCompletion()
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result != VkConstants.VK_SUCCESS {
        return result
      }
      presentationRetirement.CollectCompleted(1u, slot.LastCompletedSerial)
    }
    if let current = generation {
      if !current.PresentFenceEnabled {
        return VkConstants.VK_ERROR_FEATURE_NOT_PRESENT
      }
      let result = current.WaitForPresentCompletion(presentationRetirement)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result != VkConstants.VK_SUCCESS {
        return result
      }
    }
    var index int32 = 0
    while index < retiredSwapchains.Count {
      let retired = retiredSwapchains.Generation(index)
      if !retired.PresentFenceEnabled {
        return VkConstants.VK_ERROR_FEATURE_NOT_PRESENT
      }
      let result = retired.WaitForPresentCompletion(presentationRetirement)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result != VkConstants.VK_SUCCESS {
        return result
      }
      index = index + 1
    }
    return VkConstants.VK_SUCCESS
  }

  private func RecreateSurface() bool {
    DestroyCurrentSurface()
    var createdSurfaceRaw uint64 = 0uL
    if !host.CreateVulkanSurface(instance.Raw, out createdSurfaceRaw) || createdSurfaceRaw == 0uL {
      return false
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
    return true
  }

  private func TryCreateGeneration(width int32, height int32,
    out next VulkanSwapchainGeneration?) bool {
    next = nil
    if nextGenerationId == uint64.MaxValue {
      throw OverflowException("Vulkan swapchain generation overflow")
    }
    let created = swapchainPresenter.TryCreateGeneration(
      device,
      dispatch,
      instanceDispatch,
      physicalDevice,
      surface,
      queueFamilyIndex,
      presentFamilyIndex,
      deviceFacts.SwapchainMutableFormat,
      swapchainMaintenanceVariant,
      windowObjectAccounting,
      diagnostics,
      host,
      runtime?.Runtime,
      generation?.Handle ?? VkSwapchainKHR.Null,
      generation?.Composition,
      nextGenerationId,
      width,
      height,
      vsync,
      ref startupState,
      out next,
      out let lost,
      out let retryable,
      (swapStart uint64) -> {
        if !startupFirstSwapchainRecorded {
          startupFirstSwapchainRecorded = true
          if swapStart != 0uL {
            RecordDiagnosticTiming(VulkanDiagnosticEventIds.SwapchainCreate,
              VulkanDiagnosticCategories.Window, swapStart)
          }
        }
      })
    if lost { surfaceLost = true }
    if retryable { frameFailureRetryable = true }
    return created
  }

  private func CreateGeneration(width int32, height int32, requestedVsync bool,
    transparent bool, allowInherited bool, preferExtent bool,
    generationId uint64, oldSwapchain VkSwapchainKHR) VulkanSwapchainCreationResult
  -> VulkanSwapchainPresenter.CreateGeneration(
    device,
    dispatch,
    instanceDispatch,
    physicalDevice,
    surface,
    queueFamilyIndex,
    presentFamilyIndex,
    deviceFacts.SwapchainMutableFormat,
    swapchainMaintenanceVariant,
    windowObjectAccounting,
    diagnostics,
    runtime?.Runtime,
    width,
    height,
    requestedVsync,
    transparent,
    allowInherited,
    preferExtent,
    host.PreferMinimumSwapchainImageCount,
    host.IsPopup,
    host.WindowsPresentationHandle,
    generationId,
    oldSwapchain,
    generation?.Composition,
    (swapStart uint64) -> {
      if !startupFirstSwapchainRecorded {
        startupFirstSwapchainRecorded = true
        if swapStart != 0uL {
          RecordDiagnosticTiming(VulkanDiagnosticEventIds.SwapchainCreate,
            VulkanDiagnosticCategories.Window, swapStart)
        }
      }
    })

  internal func DrainStartup(afterDeviceLoss bool = false) bool
  -> swapchainPresenter.DrainStartup(host, afterDeviceLoss)

  private func QuerySelection(requestedVsync bool, transparent bool,
    allowInherited bool) VulkanWindowTargetSelection?
  -> VulkanSwapchainPresenter.QuerySelection(
    instanceDispatch,
    physicalDevice,
    presentFamilyIndex,
    surface,
    requestedVsync,
    transparent,
    allowInherited,
    deviceFacts.SwapchainMutableFormat)

  private func QuerySurfaceCapabilities() VkSurfaceCapabilitiesKHR?
  -> VulkanSwapchainPresenter.QuerySurfaceCapabilities(instanceDispatch, physicalDevice, surface)

  private func SelectEncodedFormat(
    formats * VkSurfaceFormatKHR,
    count uint32,
    out selected VkSurfaceFormatKHR) bool
  -> VulkanSwapchainPresenter.SelectEncodedFormat(formats, count, deviceFacts.SwapchainMutableFormat, out selected)

  shared {
    internal var SecondaryStartupForTest Action?
    internal var RecoveryStartupForTest Action[VulkanWindowTarget]?
    internal var CompositeAlphaForTest Func[VkCompositeAlphaFlagsKHR, VkCompositeAlphaFlagsKHR]?

    internal func SelectCompositeAlpha(
      supported VkCompositeAlphaFlagsKHR,
      transparent bool,
      allowInherited bool = false) VkCompositeAlphaFlagBitsKHR
    -> VulkanSwapchainPresenter.SelectCompositeAlpha(supported, transparent, allowInherited)
  }

  private func WaitForGpu() bool {
    if let activeRuntime = runtime {
      if activeRuntime.Runtime.QueueWorker.HasOutstandingWork {
        frameFailureRetryable = true
        host.Wake()
        return false
      }
    }
    var slot0Prepared bool
    var slot1Prepared bool
    if let slot = frameSlots.Slot(0u) {
      let result = slot.PrepareAcquire()
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result != VkConstants.VK_SUCCESS {
        if result == VkConstants.VK_NOT_READY || result == VkConstants.VK_TIMEOUT {
          frameFailureRetryable = true
          return false
        }
        HandleFrameFailure(result, VulkanDiagnosticEventIds.PresentWait)
        return false
      }
      slot0Prepared = true
      presentationRetirement.CollectCompleted(0u, slot.LastCompletedSerial)
    }
    if let slot = frameSlots.Slot(1u) {
      let result = slot.PrepareAcquire()
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result != VkConstants.VK_SUCCESS {
        if slot0Prepared {
          frameSlots.Slot(0u)?.AbortPrepared()
        }
        if result == VkConstants.VK_NOT_READY || result == VkConstants.VK_TIMEOUT {
          frameFailureRetryable = true
          return false
        }
        HandleFrameFailure(result, VulkanDiagnosticEventIds.PresentWait)
        return false
      }
      slot1Prepared = true
      presentationRetirement.CollectCompleted(1u, slot.LastCompletedSerial)
    }
    if slot0Prepared {
      frameSlots.Slot(0u)?.AbortPrepared()
    }
    if slot1Prepared {
      frameSlots.Slot(1u)?.AbortPrepared()
    }
    if let current = generation {
      if current.PresentFenceEnabled {
        let result = current.PollForPresentCompletion(presentationRetirement)
        RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
        if result == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
          surfaceLost = true
          return true
        }
        if result == VkConstants.VK_NOT_READY || result == VkConstants.VK_TIMEOUT {
          frameFailureRetryable = true
          return false
        }
        if result != VkConstants.VK_SUCCESS {
          HandleFrameFailure(result, VulkanDiagnosticEventIds.PresentWait)
          return false
        }
      }
    }
    return true
  }

  private func WaitDeviceIdleResult() VkResult {
    if let activeRuntime = runtime {
      return activeRuntime.Runtime.WaitDeviceIdleResult()
    }
    if device == VkDevice.Null || deviceWaitIdleAddress == nint(0) {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    let nullable = deviceWaitIdleAddress as (unmanaged[Cdecl](VkDevice) -> VkResult)?
    if nullable == nil {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    let deviceWaitIdleFunction = nullable
    using let profile = FrameProfileScope(FrameProfileStage.DeviceIdle)
    return deviceWaitIdleFunction(device)
  }

  private func CompletedGlobalSubmissionSerial() uint64 {
    guard let activeRuntime = runtime else { return 0uL }
    var completed uint64
    let result = activeRuntime.Runtime.GetCompletedGraphicsSubmissionSerial(out completed)
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
    if result != VkConstants.VK_SUCCESS {
      if result == VkConstants.VK_ERROR_DEVICE_LOST { activeRuntime.Runtime.MarkDeviceLost() }
      throw InvalidOperationException("Vulkan graphics timeline query failed: " + result.ToString())
    }
    return completed
  }
}

package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading

internal unsafe partial class VulkanWindowTarget {
  public func Resize(width int32, height int32) bool {
    if disposed || width < 0 || height < 0 {
      return false
    }
    if startupState == VulkanWindowStartupState.Closing { return true }
    guard let activeRuntime = runtime else {
      return false
    }
    if activeRuntime.Runtime.Terminal {
      return false
    }
    if activeRuntime.Runtime.DeviceLost {
      if VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST) != nil { return false }
      if runtime?.Runtime.DeviceLost == true { return true }
    }
    if !recreatePending && !surfaceLost && width == requestedWidth && height == requestedHeight {
      return true
    }
    requestedWidth = width
    requestedHeight = height
    framebufferWidth = width
    framebufferHeight = height
    CancelDeferredInitialFrame()
    if startupState == VulkanWindowStartupState.Pending {
      recreatePending = true
      return true
    }
    if !host.IsPresentationFrameReady() {
      recreatePending = true
      return true
    }
    if hidden || hideReleasePending || QueueWorkPending || DeferForPendingReadbackSubmission() {
      recreatePending = true
      return true
    }
    if width == 0 || height == 0 {
      recreatePending = true
      return true
    }
    if frameBegun {
      return false
    }
    if !recreatePending && !surfaceLost && primitiveRenderer != nil && layerPool != nil
      && generation?.TryResizeComposition(width, height, vsync) == true {
      InvalidateLastPresentedImageState()
      framebufferWidth = width
      framebufferHeight = height
      requestedWidth = width
      requestedHeight = height
      forceFullRedraw = true
      return true
    }
    frameFailureRetryable = false
    let recreated = RecreateSwapchain(width, height)
    if !recreated && frameFailureRetryable {
      recreatePending = true
    }
    return recreated || frameFailureRetryable || recoveryPending
  }

  public func WaitForClose() {
    while !PrepareClose() {
      if swapchainPresenter.HasStartupTask {
        swapchainPresenter.WaitForStartup(16)
        continue
      }
      if let activeRuntime = runtime {
        if let mailbox = queueMailbox {
          if queueStage != QueueStageIdle || activeRuntime.Runtime.QueueWorker.NotifyWhenIdle(mailbox) {
            mailbox.WaitForSignal(16)
            continue
          }
        }
      }
      if offscreenRenderer?.HasActiveWork == true {
        offscreenRenderer?.WaitForClose()
        continue
      }
      Thread.Sleep(1)
    }
  }

  public func Dispose() {
    if disposed {
      return
    }
    if QueueWorkPending || !DrainStartup() {
      return
    }
    InvalidateLastPresentedImageState()
    let lostRuntime = runtime
    if let activeRuntime = lostRuntime {
      if activeRuntime.Runtime.Terminal {
        disposed = true
        VulkanDeviceRecoveryCoordinator.Unregister(this)
        RemoveTextAtlasDiagnosticContribution()
        RecordDiagnosticResult(
          VulkanDiagnosticEventIds.PresentWait,
          activeRuntime.Runtime.TerminalIdleResult)
        RecordDiagnosticEvent(
          VulkanDiagnosticEventIds.WindowDestroy,
          VulkanDiagnosticCategories.Window,
          1uL,
          int32(activeRuntime.Runtime.TerminalIdleResult),
          0uL,
          0uL)
        VulkanWindowTarget.RetainTerminalTarget(this)
        if let currentDiagnostics = diagnostics {
          CaptureDiagnosticLiveMemory(VulkanDiagnosticEventIds.LiveMemory)
          currentDiagnostics.Seal()
          try { currentDiagnostics.FlushNdjson(Console.Error) } catch (cleanup Exception) { }
        }
        return
      }
      if activeRuntime.Runtime.DeviceLost {
        AbandonReadbackAfterDeviceLoss()
      }
    }
    disposed = true
    VulkanDeviceRecoveryCoordinator.Unregister(this)
    if let activeRuntime = lostRuntime {
      if activeRuntime.Runtime.DeviceLost && VulkanDeviceRecoveryCoordinator.Count > 0 {
        AbandonAfterDeviceLossForClose()
        return
      }
    }
    CaptureDiagnosticWsi()
    CaptureDiagnosticResources()
    CaptureDiagnosticLiveMemory(VulkanDiagnosticEventIds.LiveMemory)
    let liveTargetsRemain = VulkanDeviceRecoveryCoordinator.Count > 0
    var deviceIdleCompleted = device == VkDevice.Null
    var idleResult VkResult = if deviceIdleCompleted {
      VkConstants.VK_SUCCESS
    } else {
      VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    if device != VkDevice.Null {
      if liveTargetsRemain {
        idleResult = WaitForOwnedWorkCompletion()
      }
      if !liveTargetsRemain || idleResult == VkConstants.VK_ERROR_FEATURE_NOT_PRESENT
        || (OperatingSystem.IsMacOS() && idleResult == VkConstants.VK_SUCCESS) {
        idleResult = WaitDeviceIdleResult()
        deviceIdleCompleted = !liveTargetsRemain && idleResult == VkConstants.VK_SUCCESS
      }
    }
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, idleResult)
    let ownedWorkCompleted = device == VkDevice.Null || idleResult == VkConstants.VK_SUCCESS
    if ownedWorkCompleted {
      if !DrainReadbackForClose(deviceIdleCompleted) {
        disposed = false
        VulkanDeviceRecoveryCoordinator.Register(this)
        throw InvalidOperationException("Vulkan readback could not be drained during close")
      }
    } else {
      var deviceLoss = idleResult == VkConstants.VK_ERROR_DEVICE_LOST
      if let activeRuntime = runtime {
        deviceLoss = deviceLoss || activeRuntime.Runtime.DeviceLost
      }
      if deviceLoss {
        AbandonReadbackAfterDeviceLoss()
      } else {
        disposed = false
        VulkanDeviceRecoveryCoordinator.Register(this)
        throw InvalidOperationException("Vulkan window work did not complete during close")
      }
    }
    CloseExternalSessions(if runtime?.Runtime.DeviceLost == true { GpuSurfaceStatus.DeviceLost } else { GpuSurfaceStatus.Closed })
    CaptureDiagnosticValidationBoundary()
    if !ownedWorkCompleted {
      RemoveTextAtlasDiagnosticContribution()
      if let activeRuntime = runtime {
        activeRuntime.Runtime.MarkTeardownFailed(idleResult)
      } else {
        VulkanSharedRuntime.MarkGlobalTerminalFailure(idleResult)
      }
      RecordDiagnosticEvent(
        VulkanDiagnosticEventIds.WindowDestroy,
        VulkanDiagnosticCategories.Window,
        1uL,
        int32(idleResult),
        uint64(surface),
        DiagnosticSwapchainValue())
      VulkanWindowTarget.RetainTerminalTarget(this)
      if let currentDiagnostics = diagnostics {
        currentDiagnostics.Seal()
        try { currentDiagnostics.FlushNdjson(Console.Error) } catch (cleanup Exception) { }
      }
      return
    }
    let timestampPoolDestroyed = DestroyWindowResources()
    if surfaceCreated && instance != VkInstance.Null {
      try { host.DestroyVulkanSurface(instance.Raw, surface.Raw) } catch (cleanup Exception) { }
      if let accounting = windowObjectAccounting {
        accounting.Release()
      }
      surface = VkSurfaceKHR.Null
      surfaceCreated = false
    }
    if runtime == nil {
      try { DestroyValidationMessenger() } catch (cleanup Exception) { }
    }
    if runtime == nil && device != VkDevice.Null && deviceDestroyAvailable {
      let destroyDevice = dispatch.vkDestroyDevice
      destroyDevice(device, nil)
      if let accounting = sharedObjectAccounting {
        accounting.Release()
      }
      device = VkDevice.Null
    }
    if runtime == nil && instance != VkInstance.Null && instanceDestroyAvailable {
      let destroyInstance = instanceDispatch.vkDestroyInstance
      destroyInstance(instance, nil)
      if let accounting = sharedObjectAccounting {
        accounting.Release()
      }
      instance = VkInstance.Null
    }
    var flushDiagnostics = runtime == nil
    if let activeRuntime = runtime {
      var releasedLastLease = false
      try {
        releasedLastLease = if deviceIdleCompleted {
          activeRuntime.ReleaseAfterIdle()
        } else {
          activeRuntime.Release()
        }
      } catch (cleanup Exception) { }
      if !releasedLastLease && activeRuntime.Runtime.Terminal {
        RemoveTextAtlasDiagnosticContribution()
        RecordDiagnosticResult(
          VulkanDiagnosticEventIds.PresentWait,
          activeRuntime.Runtime.TerminalIdleResult)
        RecordDiagnosticEvent(
          VulkanDiagnosticEventIds.WindowDestroy,
          VulkanDiagnosticCategories.Window,
          1uL,
          int32(activeRuntime.Runtime.TerminalIdleResult),
          0uL,
          0uL)
        VulkanWindowTarget.RetainTerminalTarget(this)
        if let currentDiagnostics = diagnostics {
          currentDiagnostics.Seal()
          try { currentDiagnostics.FlushNdjson(Console.Error) } catch (cleanup Exception) { }
        }
        return
      }
      runtime = nil
      if releasedLastLease {
        flushDiagnostics = true
      }
    }
    if !timestampPoolDestroyed {
      AbandonDiagnosticTimestampPool()
    }
    RemoveTextAtlasDiagnosticContribution()
    instance = VkInstance.Null
    device = VkDevice.Null
    CaptureDiagnosticResources()
    memoryAllocator = nil
    if vulkanLoaded {
      try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
      vulkanLoaded = false
    }
    CaptureDiagnosticValidationBoundary()
    RecordDiagnosticEvent(
      VulkanDiagnosticEventIds.WindowDestroy,
      VulkanDiagnosticCategories.Window,
      0uL,
      0,
      0uL,
      0uL)
    if flushDiagnostics {
      if let currentDiagnostics = diagnostics {
        currentDiagnostics.Seal()
        try { currentDiagnostics.FlushNdjson(Console.Error) } catch (cleanup Exception) { }
      }
    }
    activeFrameSlot = nil
    activeFrameSlotIndex = 0u
    activeImageIndex = 0u
    activeImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
    activeFrameId = 0uL
    frameBegun = false
    if let error = externalCloseError {
      externalCloseError = nil
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
    }
  }

  private func DestroyWindowResources() bool {
    if let offscreen = offscreenRenderer {
      offscreenRenderer = nil
      try { offscreen.Dispose() } catch (cleanup Exception) { }
    }
    if let scene = imageScene {
      try { scene.Dispose() } catch (cleanup Exception) { }
    }
    if let renderer = primitiveRenderer {
      try { renderer.ReleaseImageReferences(sceneCompiler.Frame) } catch (cleanup Exception) { }
    }
    try { AbortUnsubmittedImageUploads() } catch (cleanup Exception) { }
    try { AbortUnsubmittedClipMask() } catch (cleanup Exception) { }
    CloseDiagnosticFrame(false)
    ClearActiveFrame()
    DestroyDiagnosticTimestampPool()
    let timestampPoolDestroyed = ForceDestroyDiagnosticTimestampPool()
    let resources = frameResources
    if let renderer = primitiveRenderer {
      try { renderer.Collect(CompletedGlobalSubmissionSerial()) } catch (cleanup Exception) { }
    }
    if let colorAtlas = colorGlyphAtlas {
      try { colorAtlas.Collect(uint64.MaxValue) } catch (cleanup Exception) { }
      try { colorAtlas.AbortUploads() } catch (cleanup Exception) { }
    }
    if let atlas = textAtlas {
      try { atlas.RetireAll(uint64.MaxValue) } catch (cleanup Exception) { }
      try { atlas.Collect(uint64.MaxValue) } catch (cleanup Exception) { }
      try { atlas.AbortUploads() } catch (cleanup Exception) { }
    }
    primitiveRenderer = nil
    layerPool = nil
    clipMaskFrameStarted = false
    clipMaskFramePrepared = false
    colorGlyphAtlas = nil
    textAtlas = nil
    RebuildFrameResources()
    for resource in resources {
      try { resource.Dispose() } catch (cleanup Exception) { }
    }
    textScene = nil
    RemoveTextAtlasDiagnosticContribution()
    textRedrawPending = false
    imageScene = nil
    imageRedrawPending = false
    imageResources = nil
    if let current = generation {
      try {
        let presentCompletionResult = current.WaitForPresentCompletion(presentationRetirement)
        RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, presentCompletionResult)
      } catch (cleanup Exception) { }
      try { current.Dispose() } catch (cleanup Exception) { }
      generation = nil
      CaptureDiagnosticSwapchains()
    }
    DisposeRetiredSwapchains()
    frameSlots.Dispose()
    if commandPool != VkCommandPool.Null && device != VkDevice.Null {
      let destroyCommandPool = dispatch.vkDestroyCommandPool
      destroyCommandPool(device, commandPool, nil)
      var bufferIndex int32 = 0
      while bufferIndex < commandBufferObjectCount {
        if let accounting = windowObjectAccounting {
          accounting.Release()
        }
        bufferIndex = bufferIndex + 1
      }
      commandBufferObjectCount = 0
      if let accounting = windowObjectAccounting {
        accounting.Release()
      }
      commandPool = VkCommandPool.Null
    }
    return timestampPoolDestroyed
  }

}

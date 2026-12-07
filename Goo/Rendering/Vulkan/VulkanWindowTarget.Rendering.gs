package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading

internal unsafe partial class VulkanWindowTarget {
  public func BeginFrame() {
    lastFrameSubmitted = false
    lastDamageResult = DamageResult.Unchanged
    preAcquireReady = false
    if frameFailed {
      throw InvalidOperationException("Vulkan window target cannot continue after a failed frame")
    }
    if disposed || frameBegun || queueStage != QueueStageIdle || offscreenRenderer?.HasActiveWork == true
      || startupState == VulkanWindowStartupState.Closing {
      return
    }
    if hideReleasePending { ReleaseHiddenResources() }
    if hidden || hideReleasePending { return }
    if host.IsLayerWindow && !host.IsPresentationFrameReady() { return }
    if let activeRuntime = runtime {
      if activeRuntime.Runtime.DeviceLost {
        if !VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST) {
          frameFailed = true
          throw InvalidOperationException("Vulkan device recovery failed")
        }
      } else if activeRuntime.Runtime.DeviceLost || activeRuntime.Runtime.Terminal {
        return
      }
    }
    VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(this)
    if DeferForPendingReadbackSubmission() {
      lastDamageResult = DamageResult.Rendered
      return
    }
    if let activeRuntime = runtime {
      if activeRuntime.Runtime.DeviceLost || activeRuntime.Runtime.Terminal {
        return
      }
    }
    if framebufferWidth <= 0 || framebufferHeight <= 0 {
      return
    }
    frameFailureRetryable = false
    frameRenderDeferred = false
    try {
      if recreatePending {
        if !RecreateSwapchain(requestedWidth, requestedHeight) || recreatePending {
          lastDamageResult = DamageResult.Rendered
          return
        }
      }
      guard let current = generation else {
        return
      }
      guard let activeRuntime = runtime else {
        throw InvalidOperationException("Vulkan shared runtime is unavailable")
      }
      var completed uint64
      let completionResult = activeRuntime.Runtime.GetCompletedGraphicsSubmissionSerial(out completed)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, completionResult)
      if completionResult != VkConstants.VK_SUCCESS {
        HandleFrameFailure(completionResult, VulkanDiagnosticEventIds.PresentWait)
        return
      }
      completedGraphicsSubmissionSerial = completed
      for resource in frameResources {
        resource.CollectFrameResource(completedGraphicsSubmissionSerial)
      }
      textScene?.PublishCompletedUploads()
      if let resources = imageResources {
        resources.Collect(completedGraphicsSubmissionSerial)
      }
      memoryAllocator?.BeginFrame(completedGraphicsSubmissionSerial)
      pressureWaiting = false
      if pressureHeapIndex >= 0 {
        attemptHeadroom = memoryAllocator?.Headroom(uint32(pressureHeapIndex)) ?? 0uL
      }
      CollectRetiredSwapchains()
      if let slot = frameSlots.Current {
        if slot.InFlight {
          let slotStatus = slot.PollForCompletion()
          RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, slotStatus)
          if slotStatus != VkConstants.VK_SUCCESS {
            lastDamageResult = DamageResult.Rendered
            if slotStatus == VkConstants.VK_NOT_READY || slotStatus == VkConstants.VK_TIMEOUT {
              frameFailureRetryable = true
              return
            }
            HandleFrameFailure(slotStatus, VulkanDiagnosticEventIds.PresentWait)
            return
          }
        }
      }
      preAcquireReady = true
    } catch (error Exception) {
      CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.SwapchainAcquire)
      rethrow
    }
  }

  private func AcquireSwapchainForRender(current VulkanSwapchainGeneration) bool {
    if current.UsesPersistentTarget {
      guard let allocator = memoryAllocator else {
        throw InvalidOperationException("Vulkan memory allocator is unavailable")
      }
      current.EnsurePersistentTarget(allocator, memoryOwnerId)
    }
    activeFrameId = nextFrameId + 1uL
    nextFrameId = activeFrameId
    frameFailureRetryable = false
    activeWaylandGeometryVersion = host.PresentationGeometryVersion()
    let slotIndex = frameSlots.CurrentIndex
    let slot = frameSlots.Current
    guard let selectedSlot = slot else {
      throw InvalidOperationException("Vulkan frame slots are unavailable")
    }
    RecordDiagnosticEvent(
      VulkanDiagnosticEventIds.FrameBegin,
      VulkanDiagnosticCategories.Timing,
      0uL,
      0,
      uint64(framebufferWidth),
      uint64(framebufferHeight))
    let prepareResult = selectedSlot.PrepareAcquire()
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, prepareResult)
    if prepareResult != VkConstants.VK_SUCCESS {
      if prepareResult == VkConstants.VK_NOT_READY || prepareResult == VkConstants.VK_TIMEOUT {
        frameFailureRetryable = true
        return false
      }
      HandleFrameFailure(prepareResult, VulkanDiagnosticEventIds.PresentWait)
      return false
    }
    ResolveDiagnosticTimestamp(selectedSlot, slotIndex)
    presentationRetirement.CollectCompleted(slotIndex, selectedSlot.LastCompletedSerial)
    if let activeRuntime = runtime {
      var postWaitCompleted uint64
      let completionResult = activeRuntime.Runtime.GetCompletedGraphicsSubmissionSerial(out postWaitCompleted)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, completionResult)
      if completionResult != VkConstants.VK_SUCCESS {
        selectedSlot.AbortPrepared()
        HandleFrameFailure(completionResult, VulkanDiagnosticEventIds.PresentWait)
        return false
      }
      if selectedSlot.LastCompletedSerial > postWaitCompleted {
        postWaitCompleted = selectedSlot.LastCompletedSerial
      }
      if postWaitCompleted > completedGraphicsSubmissionSerial {
        completedGraphicsSubmissionSerial = postWaitCompleted
        for resource in frameResources {
          resource.CollectFrameResource(completedGraphicsSubmissionSerial)
        }
        textScene?.PublishCompletedUploads()
        imageResources?.Collect(completedGraphicsSubmissionSerial)
        memoryAllocator?.BeginFrame(completedGraphicsSubmissionSerial)
        CollectRetiredSwapchains()
      }
    }
    var imageIndex uint32 = 0u
    let acquireNextImage = dispatch.vkAcquireNextImageKHR
    let acquire = if current.Composition != nil { VkConstants.VK_SUCCESS } else {
      acquireNextImage(
        device,
        current.Handle,
        1000000uL,
        selectedSlot.AcquireSemaphore,
        VkFence.Null,
        &imageIndex)
    }
    RecordDiagnosticResult(VulkanDiagnosticEventIds.SwapchainAcquire, acquire)
    let markedAcquire = selectedSlot.MarkAcquired(acquire, current.Composition == nil)
    if markedAcquire != acquire {
      RecordDiagnosticResult(VulkanDiagnosticEventIds.SwapchainAcquire, markedAcquire)
    }
    if markedAcquire == VkConstants.VK_ERROR_OUT_OF_DATE_KHR
      || markedAcquire == VkConstants.VK_ERROR_SURFACE_LOST_KHR{
        recreatePending = true
        surfaceLost = markedAcquire == VkConstants.VK_ERROR_SURFACE_LOST_KHR
        return false
      }
    if markedAcquire == VkConstants.VK_NOT_READY || markedAcquire == VkConstants.VK_TIMEOUT {
      frameFailureRetryable = true
      return false
    }
    if markedAcquire != VkConstants.VK_SUCCESS && markedAcquire != VkConstants.VK_SUBOPTIMAL_KHR {
      HandleFrameFailure(markedAcquire, VulkanDiagnosticEventIds.SwapchainAcquire)
      return false
    }
    activeFrameSlot = selectedSlot
    activeFrameSlotIndex = slotIndex
    activeImageIndex = imageIndex
    if TraceRecorder != nil { activeTraceContext.ImageIndex = imageIndex }
    frameBegun = true
    renderingBegun = false
    frameRendered = false
    if imageIndex >= current.ImageCount {
      throw InvalidOperationException("Vulkan acquired image index is invalid")
    }
    activeImageLayout = current.CurrentLayout(imageIndex)
    activeImagePromoted = current.PromoteAcquiredSceneVersion(imageIndex)
    activeAppliedSceneVersion = current.AppliedSceneVersion(imageIndex)
    if let target = current.PersistentTarget {
      target.AbandonRecorded()
      activeImagePromoted = target.SceneVersion != 0uL
      activeAppliedSceneVersion = target.SceneVersion
    }
    activeSceneVersion = 0uL
    activeDamageRegion = VulkanDamageRegion{}
    activePartialRedraw = false
    CaptureDiagnosticWsi()
    if markedAcquire == VkConstants.VK_SUBOPTIMAL_KHR && !current.SuboptimalExpected {
      recreatePending = true
    }
    if !BeginCommandBuffer(selectedSlot) {
      return false
    }
    return true
  }

  internal func Render(root Node?, background Color, dpi Vector2) {
    Render(root, nil, background, dpi, nil)
  }

  public func Render(root Node?, portalRoot Node?, background Color, dpi Vector2,
    overlay DiagnosticOverlay?) {
    if disposed || frameRendered || (!preAcquireReady && !frameBegun) {
      return
    }
    preAcquireReady = false
    if let activeRuntime = runtime {
      if activeRuntime.Runtime.DeviceLost || activeRuntime.Runtime.Terminal {
        if frameBegun { CancelDeferredInitialFrame() }
        return
      }
      if frameRenderDeferred {
        let result = activeRuntime.Runtime.GetCompletedGraphicsSubmissionSerial(out var completed)
        if result != VkConstants.VK_SUCCESS {
          HandleFrameFailure(result, VulkanDiagnosticEventIds.PresentWait)
          return
        }
        completedGraphicsSubmissionSerial = completed
        textAtlas?.Collect(completed)
        colorGlyphAtlas?.Collect(completed)
        textScene?.PublishCompletedUploads()
      }
    }
    guard let renderer = primitiveRenderer, let current = generation else {
      return
    }
    if let recorder = FrameRecorder.Current {
      if pendingTraceId == recorder.TraceId {
        activeTraceContext = pendingTraceContext
        activeTraceId = pendingTraceId
      }
    }
    frameRenderDeferred = false
    initialImageUploadFrame = false
    var shouldCloseDiagnosticsOnAbort = false
    try {
      let scaleX = ResolveScale(dpi.X)
      let scaleY = ResolveScale(dpi.Y)
      let logicalWidth = float32(framebufferWidth) / scaleX
      let logicalHeight = float32(framebufferHeight) / scaleY
      let blendModesSupported = current.SupportsTransferSource
      sceneCompiler.SetBlendModeSupport(blendModesSupported)
      textScene?.BeginCompile(completedGraphicsSubmissionSerial, scaleY)
      let planStart = DiagnosticTimestamp()
      ClearReadbackPrerequisite()
      let compileResult = sceneCompiler.Compile(root, portalRoot, background,
        logicalWidth, logicalHeight, overlay)
      RecordDiagnosticPlan(planStart, compileResult,
        sceneCompiler.Frame.RecordOperations, sceneCompiler.Frame)
      if sceneCompiler.LastCompileDamaged {
        unpresentedCompilePending = true
      }
      if !startupFirstSceneRecorded {
        startupFirstSceneRecorded = true
        RecordDiagnosticTiming(VulkanDiagnosticEventIds.FirstSceneCompile,
          VulkanDiagnosticCategories.FramePlan, planStart)
      }
      if textScene?.ResourceDeferred == true {
        frameRenderDeferred = true
        lastDamageResult = DamageResult.Rendered
        host.Wake()
        return
      }
      textRedrawPending = textScene?.RedrawRequired == true
      imageRedrawPending = imageScene?.RedrawRequired == true
      let stillImage = host.UsesStillImage
      let waitingForImage = (firstPresentationPending || stillImage) && imageScene?.PendingImages == true
      if waitingForImage && initialImageWaitStarted == 0 {
        initialImageWaitStarted = Stopwatch.GetTimestamp()
      } else if stillImage && !waitingForImage {
        initialImageWaitStarted = 0
      }
      let needsPresent = frameBegun
        || unpresentedCompilePending
        || forceFullRedraw
        || textRedrawPending
        || imageRedrawPending
        || waitingForImage
        || presentRequiredDemand
        || forceRenderDemand
      if !needsPresent {
        lastDamageResult = DamageResult.Unchanged
        presentRequiredDemand = false
        forceRenderDemand = false
        return
      }
      if !frameBegun {
        shouldCloseDiagnosticsOnAbort = true
        if !AcquireSwapchainForRender(current) || !frameBegun {
          lastDamageResult = DamageResult.Rendered
          if !frameBegun {
            CloseDiagnosticFrame(false)
          }
          return
        }
        shouldCloseDiagnosticsOnAbort = false
      }
      let uploadStart = DiagnosticTimestamp()
      var uploadBytes uint64 = 0uL
      if let slot = activeFrameSlot {
        BeginDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Upload)
      }
      if let resources = imageResources {
        if let slot = activeFrameSlot {
          imageScene?.StageUploads(slot.UploadBatch)
          var imageUploadBytes VkDeviceSize = 0uL
          var imageUploadBarriers int32 = 0
          slot.UploadBatch.Record(
            slot.CommandBuffer,
            resources.Generation,
            out imageUploadBytes,
            out imageUploadBarriers)
          RecordDiagnosticBarrierCount(imageUploadBarriers)
          if imageUploadBytes > 0uL {
            RecordDiagnosticEvent(
              VulkanDiagnosticEventIds.ResourceUpload,
              VulkanDiagnosticCategories.Image,
              0uL,
              0,
              uint64(imageUploadBytes),
              resources.Generation)
          }
          uploadBytes = uploadBytes + uint64(imageUploadBytes)
        }
      }
      if let resources = textScene {
        resources.PrepareUpload()
        if let slot = activeFrameSlot, let atlas = textAtlas {
          var recordedBytes VkDeviceSize = 0uL
          var recordedBarriers int32 = 0
          atlas.RecordUploads(slot.CommandBuffer, out recordedBytes, out recordedBarriers)
          colorGlyphAtlas?.RecordUploads(slot.CommandBuffer)
          RecordDiagnosticBarrierCount(recordedBarriers)
          uploadBytes = uploadBytes + uint64(recordedBytes)
        }
      }
      if let slot = activeFrameSlot {
        EndDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Upload)
      }
      RecordDiagnosticUpload(uploadStart, uploadBytes)
      if waitingForImage && (stillImage && uploadBytes != 0uL
        || Stopwatch.GetElapsedTime(initialImageWaitStarted).TotalMilliseconds < float64(InitialImageWaitMilliseconds)) {
        if stillImage && uploadBytes != 0uL { initialImageWaitStarted = Stopwatch.GetTimestamp() }
        initialImageUploadFrame = uploadBytes != 0uL
        frameRendered = initialImageUploadFrame
        frameRenderDeferred = true
        lastDamageResult = DamageResult.Rendered
        host.Wake()
        return
      }
      activeSceneVersion = compileResult.FrameVersion
      if TraceRecorder != nil { activeTraceContext.SceneVersion = activeSceneVersion }
      var damageRegion VulkanDamageRegion
      var fullRedraw bool
      var hasDamage = sceneCompiler.BuildDamage(
        activeAppliedSceneVersion,
        activeSceneVersion,
        scaleX,
        scaleY,
        current.Extent.width,
        current.Extent.height,
        out damageRegion,
        out fullRedraw)
      if forceFullRedraw || textRedrawPending || imageRedrawPending {
          fullRedraw = true
          hasDamage = true
          damageRegion = VulkanDamageRegion{
            X: 0,
            Y: 0,
            Width: int32(current.Extent.width),
            Height: int32(current.Extent.height),
          }
        } else if !hasDamage {
          let imageInPresentLayout = activeImagePromoted
            || current.PersistentTarget == nil && activeImageLayout == VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR
          if imageInPresentLayout && !forceRenderDemand {
            activeDamageRegion = VulkanDamageRegion{}
            activePartialRedraw = false
            RecordDiagnosticDamage(activeDamageRegion, false)
            lastDamageResult = DamageResult.PresentOnly
            presentRequiredDemand = false
            forceRenderDemand = false
            unpresentedCompilePending = false
            frameRendered = true
            pressureHeapIndex = -1
            return
          }
          fullRedraw = true
          hasDamage = true
          damageRegion = VulkanDamageRegion{
            X: 0,
            Y: 0,
            Width: int32(current.Extent.width),
            Height: int32(current.Extent.height),
          }
        }
      ScaleFrame(sceneCompiler.Frame, scaleX, scaleY)
      activeDamageRegion = damageRegion
      activePartialRedraw = hasDamage && !fullRedraw
      if let slot = activeFrameSlot {
        let recordStart = DiagnosticTimestamp()
        renderer.ReserveImageReferences(sceneCompiler.Frame)
        clipMaskFrameStarted = true
        renderer.PrepareClipMasks(
          sceneCompiler.Frame,
          current.Extent,
          int32(activeFrameSlotIndex),
          completedGraphicsSubmissionSerial)
        clipMaskFramePrepared = true
        if activePartialRedraw && !renderer.CanRedrawBackdrops(sceneCompiler.Frame, activeDamageRegion, current.Extent) {
          activePartialRedraw = false
          activeDamageRegion = VulkanDamageRegion{
            Width: int32(current.Extent.width), Height: int32(current.Extent.height),
          }
        }
        RecordDiagnosticDamage(activeDamageRegion, hasDamage)
        renderer.SetPrimitiveFrameSlot(int32(activeFrameSlotIndex))
        renderer.PreparePrimitiveFrame(
          sceneCompiler.Frame,
          current.Extent,
          scaleX,
          scaleY,
          completedGraphicsSubmissionSerial)
        BeginDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.PrimitiveUpload)
        renderer.RecordPrimitiveFrameUpload(slot.CommandBuffer)
        EndDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.PrimitiveUpload)
        renderer.ConfigureLayerFrame(
          slot.CommandBuffer,
          current.RenderImage(activeImageIndex),
          current.RenderImageView(activeImageIndex),
          current.Extent,
          completedGraphicsSubmissionSerial)
        if let ts = timestampState {
          renderer.ConfigureTimestampRecording(
            ts,
            int32(activeFrameSlotIndex),
            DiagnosticTimestampRecordingContext(slot))
        }
        let hoistedResult = renderer.RecordPreRootLayers(
          slot.CommandBuffer,
          sceneCompiler.Frame,
          current.Extent,
          activeDamageRegion,
          activePartialRedraw)
        BeginRendering(current, slot, activeImageIndex, activeDamageRegion)
        var recordResult = renderer.RecordInsideRendering(
          slot.CommandBuffer,
          sceneCompiler.Frame,
          current.Extent,
          activeDamageRegion,
          activePartialRedraw)
        recordResult.drawCallCount += hoistedResult.drawCallCount
        recordResult.pipelineChangeCount += hoistedResult.pipelineChangeCount
        recordResult.descriptorChangeCount += hoistedResult.descriptorChangeCount
        if timestampState != nil { renderer.ClearTimestampRecording() }
        RecordDiagnosticRecord(recordStart, sceneCompiler.Frame, recordResult)
        lastDamageResult = DamageResult.Rendered
        presentRequiredDemand = false
        forceRenderDemand = false
        unpresentedCompilePending = false
        frameRendered = true
        pressureHeapIndex = -1
      }
    } catch (error Exception) {
      if !(error is VulkanMemoryPressureException) {
        CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.CommandRecord)
      }
      if frameBegun {
        if let renderer = primitiveRenderer {
          try { renderer.ClearTimestampRecording() } catch (cleanup Exception) { }
          try { renderer.ReleaseImageReferences(sceneCompiler.Frame) } catch (cleanup Exception) { }
        }
        try { AbortUnsubmittedTextUpload() } catch (cleanup Exception) { }
        try { AbortUnsubmittedImageUploads() } catch (cleanup Exception) { }
        try { AbortUnsubmittedClipMask() } catch (cleanup Exception) { }
        layerPool?.Abort()
        if !recoveryPending {
          try { AbandonRecordedFrameForRetry() } catch (cleanup Exception) { frameFailed = true }
        }
      }
      CaptureDiagnosticResources()
      if frameBegun || shouldCloseDiagnosticsOnAbort {
        CloseDiagnosticFrame(false)
      }
      CaptureDiagnosticValidationBoundary()
      if frameBegun {
        ClearActiveFrame()
      }
      if let pressure = error as VulkanMemoryPressureException? {
        frameFailureRetryable = true
        let sameHeap = pressureHeapIndex == int32(pressure.HeapIndex)
        pressureWaiting = sameHeap && attemptHeadroom <= pressureHeadroom
        pressureHeapIndex = int32(pressure.HeapIndex)
        pressureHeadroom = if sameHeap { attemptHeadroom } else { memoryAllocator?.Headroom(pressure.HeapIndex) ?? 0uL }
        if !pressureWaiting {
          host.Wake()
        }
        return
      }
      rethrow
    }
  }

}

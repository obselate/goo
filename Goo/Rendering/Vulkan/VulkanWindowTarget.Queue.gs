package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading

internal unsafe partial class VulkanWindowTarget {
  public func Present() {
    if disposed || !frameBegun || queueStage != QueueStageIdle
      || (frameRenderDeferred && !initialImageUploadFrame) {
      return
    }
    guard let current = generation, let slot = activeFrameSlot, let mailbox = queueMailbox,
    let activeRuntime = runtime else {
      return
    }
    if activeRuntime.Runtime.DeviceLost || activeRuntime.Runtime.Terminal {
      return
    }
    try {
      let rendered = lastDamageResult != DamageResult.PresentOnly
      let sceneRecorded = renderingBegun
      if !initialImageUploadFrame && rendered {
        if !renderingBegun {
          if activeDamageRegion.IsEmpty {
            activeDamageRegion = VulkanDamageRegion{
              X: 0,
              Y: 0,
              Width: int32(current.Extent.width),
              Height: int32(current.Extent.height),
            }
          }
          BeginRendering(current, slot, activeImageIndex, activeDamageRegion)
        }
        EndRendering(current, slot)
      }
      if !initialImageUploadFrame {
        if let target = current.PersistentTarget {
          target.RecordPresentCopy(slot.CommandBuffer, current.Image(activeImageIndex), rendered,
            if !rendered { target.SceneVersion } else if sceneRecorded { activeSceneVersion } else { 0uL })
        }
      }
      EndDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Frame)
      let endStart = DiagnosticTimestamp()
      let endCommandBuffer = dispatch.vkEndCommandBuffer
      let endResult = endCommandBuffer(slot.CommandBuffer)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.CommandRecord, endResult)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.CommandRecord,
        VulkanDiagnosticCategories.Timing, endStart)
      if endResult != VkConstants.VK_SUCCESS {
        HandleFrameFailure(endResult, VulkanDiagnosticEventIds.CommandRecord)
        return
      }
      if let atlas = textAtlas {
        let flushResult = atlas.FlushBeforeSubmit()
        RecordDiagnosticResult(VulkanDiagnosticEventIds.UploadStage, flushResult)
        if flushResult != VkConstants.VK_SUCCESS {
          HandleFrameFailure(flushResult, VulkanDiagnosticEventIds.UploadStage)
          return
        }
      }
      if let colorAtlas = colorGlyphAtlas {
        let flushResult = colorAtlas.FlushBeforeSubmit()
        RecordDiagnosticResult(VulkanDiagnosticEventIds.UploadStage, flushResult)
        if flushResult != VkConstants.VK_SUCCESS {
          HandleFrameFailure(flushResult, VulkanDiagnosticEventIds.UploadStage)
          return
        }
      }
      if let slot = activeFrameSlot, let resources = imageResources {
        let flushResult = slot.UploadBatch.FlushBeforeSubmit()
        RecordDiagnosticResult(VulkanDiagnosticEventIds.UploadStage, flushResult)
        if flushResult != VkConstants.VK_SUCCESS {
          HandleFrameFailure(flushResult, VulkanDiagnosticEventIds.UploadStage)
          return
        }
      }
      if let renderer = primitiveRenderer {
        let flushResult = renderer.FlushPrimitiveFrameBeforeSubmit()
        RecordDiagnosticResult(VulkanDiagnosticEventIds.UploadStage, flushResult)
        if flushResult != VkConstants.VK_SUCCESS {
          HandleFrameFailure(flushResult, VulkanDiagnosticEventIds.UploadStage)
          return
        }
      }
      pendingSubmitStart = DiagnosticTimestamp()
      let prepareSubmit = slot.PrepareSubmit()
      RecordDiagnosticResult(VulkanDiagnosticEventIds.Submit, prepareSubmit)
      if prepareSubmit != VkConstants.VK_SUCCESS {
        HandleFrameFailure(prepareSubmit, VulkanDiagnosticEventIds.Submit)
        return
      }
      mailbox.PrepareSubmit(slot.CommandBuffer, slot.SubmitWaitSemaphore,
        if initialImageUploadFrame || current.Composition != nil { VkSemaphore.Null } else { current.RenderSemaphore(activeImageIndex) })
      imageResources?.AppendExternalWaits(mailbox, slot.CommandBuffer)
      if !initialImageUploadFrame { current.Composition?.PrepareSubmit(mailbox) }
      if !mailbox.BeginSubmit() {
        throw InvalidOperationException("Vulkan queue mailbox rejected graphics submission")
      }
      if !activeRuntime.Runtime.EnqueueGraphicsSubmission(mailbox, validateGraphicsSubmission) {
        queueStage = QueueStageSubmitRetry
        if !activeRuntime.Runtime.QueueWorker.NotifyWhenIdle(mailbox) { host.Wake() }
        return
      }
      queueStage = QueueStageSubmit
    } catch (error Exception) {
      try { AbortUnsubmittedTextUpload() } catch (cleanup Exception) { }
      try { AbortUnsubmittedImageUploads() } catch (cleanup Exception) { }
      try { AbortUnsubmittedClipMask() } catch (cleanup Exception) { }
      layerPool?.Abort()
      try { AbandonRecordedFrameForRetry() } catch (cleanup Exception) { }
      CloseDiagnosticFrame(false)
      ClearActiveFrame()
      rethrow
    }
  }

  private func ValidateGraphicsSubmission(serial uint64) {
    guard let slot = activeFrameSlot else {
      throw InvalidOperationException("Vulkan active frame slot is unavailable")
    }
    if let resources = imageResources {
      slot.UploadBatch.ValidateSubmission(slot.CommandBuffer, serial, resources.Generation)
    }
    if clipMaskFramePrepared {
      guard let renderer = primitiveRenderer else {
        throw InvalidOperationException("Vulkan clip renderer is unavailable after preparation")
      }
      renderer.ValidateClipFrameSubmission(int32(activeFrameSlotIndex), serial)
    }
    pendingGlobalSubmissionSerial = serial
    if let recorder = TraceRecorder {
      activeTraceContext.SubmissionId = serial
      if let mailbox = queueMailbox {
        mailbox.TraceId = recorder.TraceId
        mailbox.TraceContext = TraceContext()
      }
    }
    imageResources?.AcceptExternalAcquires(slot.CommandBuffer, serial)
  }

  private func RetryQueueSubmit() bool {
    guard let mailbox = queueMailbox, let activeRuntime = runtime else {
      return false
    }
    if activeRuntime.Runtime.DeviceLost {
      if !VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST) {
        frameFailed = true
        throw InvalidOperationException("Vulkan device recovery failed")
      }
      return false
    }
    if activeRuntime.Runtime.Terminal {
      queueStage = QueueStageIdle
      frameFailed = true
      CloseDiagnosticFrame(false)
      ClearActiveFrame()
      return false
    }
    try {
      if !activeRuntime.Runtime.EnqueueGraphicsSubmission(mailbox, validateGraphicsSubmission) {
        if !activeRuntime.Runtime.QueueWorker.NotifyWhenIdle(mailbox) { host.Wake() }
        return false
      }
    } catch (error Exception) {
      queueStage = QueueStageIdle
      try { AbortUnsubmittedTextUpload() } catch (cleanup Exception) { }
      try { AbortUnsubmittedImageUploads() } catch (cleanup Exception) { }
      try { AbortUnsubmittedClipMask() } catch (cleanup Exception) { }
      layerPool?.Abort()
      try { AbandonRecordedFrameForRetry() } catch (cleanup Exception) { frameFailed = true }
      CloseDiagnosticFrame(false)
      ClearActiveFrame()
      rethrow
    }
    queueStage = QueueStageSubmit
    return true
  }

  // Advances a completed graphics submission into presentation.
  public func ServicePendingSubmission() bool {
    if queueStage != QueueStageSubmit {
      return false
    }
    guard let mailbox = queueMailbox else {
      return false
    }
    var submitResult VkResult = VkConstants.VK_NOT_READY
    if !mailbox.TakeSubmitCompletion(out submitResult) {
      return false
    }
    if let recorder = TraceRecorder {
      recorder.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
        TraceContext(), int32(submitResult), source: "submit.completion-observed")
    }
    if submitResult != VkConstants.VK_SUCCESS {
      mailbox.ResetSubmitCompletion()
      if mailbox.SyntheticDrainPerformed {
        RecordDiagnosticResult(
          VulkanDiagnosticEventIds.PresentWait,
          mailbox.SyntheticDrainResult)
      }
      let marked = activeFrameSlot?.MarkSubmitted(submitResult, pendingGlobalSubmissionSerial)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.Submit, marked ?? submitResult)
      runtime?.Runtime.MarkDeviceLost()
      queueStage = QueueStageIdle
      try {
        HandleFrameFailure(VkConstants.VK_ERROR_DEVICE_LOST,
          VulkanDiagnosticEventIds.Submit)
      } finally {
        FinishFailedFrame()
      }
      return true
    }
    CompleteQueueSubmit()
    return true
  }

  public func PollQueueCompletion() bool {
    offscreenRenderer?.Poll(!frameBegun && queueStage == QueueStageIdle)
    if RetirementWorkPending && queueStage == QueueStageIdle && !frameBegun {
      if hideReleasePending { ReleaseHiddenResources() }
      PollRetiredSwapchains()
    }
    if timestampState != nil && FrameRecorder.Current == nil
      && queueStage == QueueStageIdle && !frameBegun {
      RetireDetachedTimestampPool()
    }
    if queueStage == QueueStageSubmitRetry {
      if !RetryQueueSubmit() {
        return false
      }
    }
    guard let mailbox = queueMailbox else {
      return false
    }
    if queueStage == QueueStageSubmit {
      ServicePendingSubmission()
      return false
    }
    if queueStage == QueueStagePresentPrepare {
      TryQueuePresent()
      return false
    }
    if queueStage == QueueStagePresent {
      var presentResult VkResult = VkConstants.VK_NOT_READY
      if !mailbox.TakePresentCompletion(out presentResult) {
        return false
      }
      let completed = CompleteQueuePresent(presentResult)
      return completed
    }
    return false
  }

  // Advances and awaits in-flight submit/present work (and optionally GPU frame
  // slots before swapchain recreation) up to timeoutMs so Windows live-resize
  // presents the resized swapchain image before returning to DWM.
  internal func CompletePendingQueueWork(timeoutMs int32, waitForGpu bool = false) bool {
    let deadline = Stopwatch.GetTimestamp() + int64(timeoutMs) * Stopwatch.Frequency / 1000L
    while QueueWorkPending {
      let epoch = queueMailbox?.SignalEpoch ?? 0L
      let _ = PollQueueCompletion()
      if !QueueWorkPending { break }
      let remainingTicks = deadline - Stopwatch.GetTimestamp()
      if remainingTicks <= 0L { return false }
      let remainingMs = int32(Math.Max(1L, (remainingTicks * 1000L + Stopwatch.Frequency - 1L) / Stopwatch.Frequency))
      if let mailbox = queueMailbox {
        mailbox.WaitForSignalSince(epoch, remainingMs)
      } else {
        Thread.Sleep(1)
      }
    }
    if waitForGpu && !QueueWorkPending {
      var maxSerial uint64 = 0uL
      if let slot0 = frameSlots.Slot(0u) {
        if slot0.InFlight && slot0.GlobalSubmissionSerial > maxSerial {
          maxSerial = slot0.GlobalSubmissionSerial
        }
      }
      if let slot1 = frameSlots.Slot(1u) {
        if slot1.InFlight && slot1.GlobalSubmissionSerial > maxSerial {
          maxSerial = slot1.GlobalSubmissionSerial
        }
      }
      if maxSerial != 0uL {
        let remainingTicks = deadline - Stopwatch.GetTimestamp()
        if remainingTicks > 0L {
          let remainingMs = Math.Max(1L, (remainingTicks * 1000L + Stopwatch.Frequency - 1L) / Stopwatch.Frequency)
          let remainingNs = uint64(remainingMs) * 1000000uL
          if let activeRuntime = runtime {
            let _ = activeRuntime.Runtime.WaitGraphicsSubmission(maxSerial, remainingNs)
          }
        }
      }
    }
    return !QueueWorkPending
  }

  private func CompleteQueueSubmit() {
    guard let mailbox = queueMailbox else {
      queueStage = QueueStageIdle
      ClearActiveFrame()
      return
    }
    guard let current = generation, let slot = activeFrameSlot,
    let activeRuntime = runtime else {
      mailbox.ResetSubmitCompletion()
      queueStage = QueueStageIdle
      frameFailed = true
      ClearActiveFrame()
      return
    }
    let markedSubmit = slot.MarkSubmitted(VkConstants.VK_SUCCESS, pendingGlobalSubmissionSerial)
    if markedSubmit != VkConstants.VK_SUCCESS {
      mailbox.ResetSubmitCompletion()
      queueStage = QueueStageIdle
      try {
        HandleFrameFailure(markedSubmit, VulkanDiagnosticEventIds.Submit)
      } finally {
        FinishFailedFrame()
      }
      return
    }
    lastFrameSubmitted = !initialImageUploadFrame
    current.PersistentTarget?.CommitSubmitted()
    try {
      if !initialImageUploadFrame { layerPool?.MarkSubmitted(pendingGlobalSubmissionSerial) }
      if clipMaskFramePrepared {
        if let renderer = primitiveRenderer {
          renderer.MarkClipFrameSubmitted(int32(activeFrameSlotIndex), pendingGlobalSubmissionSerial)
          renderer.MarkPrimitiveFrameSubmitted(pendingGlobalSubmissionSerial)
        }
      }
      if let resources = imageResources {
        slot.UploadBatch.MarkSubmitted(slot.CommandBuffer, pendingGlobalSubmissionSerial, resources.Generation)
        var imageIndex int32 = 0
        while !initialImageUploadFrame && lastDamageResult != DamageResult.PresentOnly
          && imageIndex < sceneCompiler.Frame.CachedImageCount {
          let image = sceneCompiler.Frame.CachedImages[imageIndex]
          if image.ImageId.IsValid {
            resources.MarkUsed(image.ImageId, resources.Generation, pendingGlobalSubmissionSerial)
          }
          imageIndex = imageIndex + 1
        }
      }
      SubmitDiagnosticTimestamp(slot)
      RecordDiagnosticSubmit(pendingSubmitStart)
      if let atlas = textAtlas {
        atlas.MarkSubmitted(slot.CommandBuffer, pendingGlobalSubmissionSerial)
        colorGlyphAtlas?.MarkSubmitted(slot.CommandBuffer, pendingGlobalSubmissionSerial)
        var segmentIndex int32 = 0
        while !initialImageUploadFrame && lastDamageResult != DamageResult.PresentOnly
          && segmentIndex < sceneCompiler.Frame.CachedTextSegmentCount {
          let reference = sceneCompiler.Frame.CachedTextSegments[segmentIndex]
          guard let segment = reference.Segment else {
            throw InvalidOperationException("cached text segment is unavailable at submit")
          }
          var runIndex int32 = 0
          while runIndex < segment.RunCount {
            atlas.MarkUsed(segment.Runs[runIndex].AtlasId,
              pendingGlobalSubmissionSerial)
            runIndex = runIndex + 1
          }
          segmentIndex = segmentIndex + 1
        }
      }
      if !initialImageUploadFrame && activeImageLayout == VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR {
        presentationRetirement.TryBindPriorSameImageToCompletion(current.Generation,
          activeImageIndex, activeFrameSlotIndex, slot.SubmissionSerial)
      }
      pendingPresentStart = DiagnosticTimestamp()
      queueStage = QueueStagePresentPrepare
    } catch (error Exception) {
      frameFailed = true
      recreatePending = true
      forceFullRedraw = true
      CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.Submit)
      try { mailbox.ResetSubmitCompletion() } catch (cleanup Exception) { }
      queueStage = QueueStageIdle
      try { CaptureDiagnosticResources() } catch (cleanup Exception) { }
      try { CaptureDiagnosticValidationBoundary() } catch (cleanup Exception) { }
      try { CloseDiagnosticFrame(false) } catch (cleanup Exception) { }
      ClearActiveFrame()
      rethrow
    }
    TryQueuePresent()
  }

  private func ReplayInitialImageFrame() {
    guard let slot = activeFrameSlot, let mailbox = queueMailbox else { return }
    let ready = slot.PrepareAcquiredImageReplay()
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, ready)
    if ready == VkConstants.VK_NOT_READY || ready == VkConstants.VK_TIMEOUT {
      runtime?.Runtime.QueueWorker.EnqueueCompletionWait(mailbox, device,
        slot.GlobalSubmissionSerial, VkFence.Null)
      return
    }
    mailbox.ResetSubmitCompletion()
    queueStage = QueueStageIdle
    if ready != VkConstants.VK_SUCCESS {
      try { HandleFrameFailure(ready, VulkanDiagnosticEventIds.PresentWait) }
      finally { FinishFailedFrame() }
      return
    }
    if recreatePending {
      AbandonRecordedFrameForRetry()
      CloseDiagnosticFrame(false)
      ClearActiveFrame()
      return
    }
    completedGraphicsSubmissionSerial = slot.LastCompletedGlobalSubmissionSerial
    ResolveDiagnosticTimestamp(slot, activeFrameSlotIndex)
    imageResources?.Collect(completedGraphicsSubmissionSerial)
    textAtlas?.Collect(completedGraphicsSubmissionSerial)
    colorGlyphAtlas?.Collect(completedGraphicsSubmissionSerial)
    textScene?.PublishCompletedUploads()
    frameRendered = false
    renderingBegun = false
    frameRenderDeferred = true
    initialImageUploadFrame = false
    forceFullRedraw = true
    BeginCommandBuffer(slot)
    host.Wake()
  }

  private func TryQueuePresent() {
    if queueMailbox?.CompletionWaitPending == true { return }
    if let mailbox = queueMailbox {
      if mailbox.CompletionResult != VkConstants.VK_SUCCESS {
        mailbox.ResetSubmitCompletion()
        queueStage = QueueStageIdle
        try { HandleFrameFailure(mailbox.CompletionResult, VulkanDiagnosticEventIds.PresentWait) }
        finally { FinishFailedFrame() }
        return
      }
    }
    let nativeUnavailable = !hidden && !closing && host.IsPresentationUnavailable
    var obsoleteGeometry = false
    if !hidden && !closing && !nativeUnavailable && !initialImageUploadFrame {
      if !host.PrepareFirstPresent() { return }
      if let current = generation {
        obsoleteGeometry = !host.PresentationGeometryMatches(activeWaylandGeometryVersion, current.Extent)
      }
      if !obsoleteGeometry && !host.IsPresentationFrameReady() { return }
    }
    if hidden || closing || nativeUnavailable || obsoleteGeometry {
      // The submitted frame reuses a swapchain image. Retire that image's earlier present here,
      // as queueing the present would, so its record is not also retired by the submission.
      var completedPresentId uint64 = 0uL
      var completion = VkConstants.VK_SUCCESS
      if let current = generation {
        completion = current.TryCompletePendingPresent(activeImageIndex, out completedPresentId)
      }
      if completion == VkConstants.VK_NOT_READY || completion == VkConstants.VK_TIMEOUT {
        if let current = generation, let mailbox = queueMailbox {
          runtime?.Runtime.QueueWorker.EnqueueCompletionWait(mailbox, device, 0uL,
            current.PendingPresentFence(activeImageIndex))
        }
        return
      }
      queueMailbox?.ResetSubmitCompletion()
      queueStage = QueueStageIdle
      if completion != VkConstants.VK_SUCCESS {
        try {
          HandleFrameFailure(completion, VulkanDiagnosticEventIds.PresentWait)
        } finally {
          FinishFailedFrame()
        }
        return
      }
      if completedPresentId != 0uL { presentationRetirement.CompletePresent(completedPresentId) }
      if nativeUnavailable || obsoleteGeometry {
        recreatePending = true
        forceFullRedraw = true
      }
      CloseDiagnosticFrame(false)
      ClearActiveFrame()
      return
    }
    guard let current = generation, let mailbox = queueMailbox,
    let activeRuntime = runtime else {
      queueStage = QueueStageIdle
      ClearActiveFrame()
      return
    }
    if activeRuntime.Runtime.DeviceLost || activeRuntime.Runtime.Terminal {
      mailbox.ResetSubmitCompletion()
      queueStage = QueueStageIdle
      try {
        HandleFrameFailure(VkConstants.VK_ERROR_DEVICE_LOST,
          VulkanDiagnosticEventIds.PresentWait)
      } finally {
        FinishFailedFrame()
      }
      return
    }
    if initialImageUploadFrame {
      ReplayInitialImageFrame()
      return
    }
    var completedPresentId uint64 = 0uL
    try {
      let prepareResult = current.TryPreparePresent(activeImageIndex,
        out pendingPresentFence, out completedPresentId)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, prepareResult)
      if prepareResult == VkConstants.VK_NOT_READY || prepareResult == VkConstants.VK_TIMEOUT {
        activeRuntime.Runtime.QueueWorker.EnqueueCompletionWait(mailbox, device, 0uL,
          current.PendingPresentFence(activeImageIndex))
        return
      }
      if prepareResult != VkConstants.VK_SUCCESS {
        mailbox.ResetSubmitCompletion()
        queueStage = QueueStageIdle
        try {
          HandleFrameFailure(prepareResult, VulkanDiagnosticEventIds.PresentWait)
        } finally {
          FinishFailedFrame()
        }
        return
      }
      if completedPresentId != 0uL {
        presentationRetirement.CompletePresent(completedPresentId)
      }
      mailbox.PreparePresent(current.Handle, activeImageIndex,
        current.RenderSemaphore(activeImageIndex), pendingPresentFence, current.PresentFenceEnabled)
      mailbox.PresentComposition = current.Composition
      mailbox.PresentCompositionValue = mailbox.SubmitSignalValue
      mailbox.PresentCompositionWidth = current.Extent.width
      mailbox.PresentCompositionHeight = current.Extent.height
      mailbox.PresentCompositionDamage = activeDamageRegion
      mailbox.PresentCompositionPartial = activePartialRedraw
        && lastDamageResult == DamageResult.Rendered
        && !activeDamageRegion.IsEmpty
      mailbox.PresentIncrementalEnabled = deviceFacts.IncrementalPresent && current.Composition == nil
      host.PreparePresentLock()
    } catch (error Exception) {
      frameFailed = true
      recreatePending = true
      forceFullRedraw = true
      CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.PresentWait)
      try { current.ReconcilePreparedPresent(activeImageIndex, false) } catch (cleanup Exception) { }
      try { mailbox.ResetSubmitCompletion() } catch (cleanup Exception) { }
      queueStage = QueueStageIdle
      try { CaptureDiagnosticResources() } catch (cleanup Exception) { }
      try { CaptureDiagnosticValidationBoundary() } catch (cleanup Exception) { }
      try { CloseDiagnosticFrame(false) } catch (cleanup Exception) { }
      ClearActiveFrame()
      rethrow
    }
    if !mailbox.BeginPresent() {
      host.CancelPresentLock()
      mailbox.ResetSubmitCompletion()
      queueStage = QueueStageIdle
      frameFailed = true
      try {
        try { current.ReconcilePreparedPresent(activeImageIndex, false) } catch (cleanup Exception) { }
        HandleFrameFailure(VkConstants.VK_ERROR_UNKNOWN,
          VulkanDiagnosticEventIds.SwapchainPresent)
      } finally {
        FinishFailedFrame()
      }
      return
    }
    if !activeRuntime.Runtime.QueueWorker.EnqueuePresent(mailbox) {
      host.CancelPresentLock()
      mailbox.RetryPresent()
      try { current.ReconcilePreparedPresent(activeImageIndex, false) } catch (cleanup Exception) { }
      pendingPresentFence = VkFence.Null
      if !activeRuntime.Runtime.QueueWorker.NotifyWhenIdle(mailbox) { host.Wake() }
      return
    }
    queueStage = QueueStagePresent
  }

  private func CompleteQueuePresent(presentResult VkResult) bool {
    host.FinishNativePresent(presentResult == VkConstants.VK_SUCCESS || presentResult == VkConstants.VK_SUBOPTIMAL_KHR)
    if let recorder = TraceRecorder {
      recorder.Instant(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing,
        TraceContext(), int32(presentResult), source: "present.completion-observed")
    }
    var completed = false
    var acceptedTicks int64
    guard let current = generation else {
      queueStage = QueueStageIdle
      ClearActiveFrame()
      return false
    }
    try {
      RecordDiagnosticResult(VulkanDiagnosticEventIds.SwapchainPresent, presentResult)
      RecordDiagnosticPresent(pendingPresentStart)
      if presentResult == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
        current.MarkPresented(activeImageIndex, presentResult, 0uL)
        surfaceLost = true
        recreatePending = true
      } else {
        var presentId uint64 = 0uL
        if presentResult == VkConstants.VK_SUCCESS || presentResult == VkConstants.VK_SUBOPTIMAL_KHR {
          presentId = presentationRetirement.RecordPresent(current.Generation, activeImageIndex)
        }
        let markedPresent = current.MarkPresented(activeImageIndex, presentResult, presentId)
        if markedPresent != VkConstants.VK_SUCCESS && markedPresent != VkConstants.VK_SUBOPTIMAL_KHR
          && markedPresent != VkConstants.VK_ERROR_OUT_OF_DATE_KHR{
            HandleFrameFailure(markedPresent, VulkanDiagnosticEventIds.SwapchainPresent)
          }
        completed = (presentResult == VkConstants.VK_SUCCESS
            || presentResult == VkConstants.VK_SUBOPTIMAL_KHR)
          && (markedPresent == VkConstants.VK_SUCCESS
              || markedPresent == VkConstants.VK_SUBOPTIMAL_KHR)
        if completed {
          acceptedTicks = Stopwatch.GetTimestamp()
          RecordFirstSuccessfulPresent()
          if let recorder = TraceRecorder {
            recorder.Instant(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing,
              TraceContext(), int32(presentResult), source: "present.accepted")
          }
        }
        if presentId != 0uL {
          presentationRetirement.AnchorRetiredGenerations(current.Generation)
        }
        if (presentResult == VkConstants.VK_SUCCESS || presentResult == VkConstants.VK_SUBOPTIMAL_KHR)
          && (markedPresent == VkConstants.VK_SUCCESS || markedPresent == VkConstants.VK_SUBOPTIMAL_KHR)
          && activeSceneVersion != 0uL {
            current.SetPendingSceneVersion(activeImageIndex, activeSceneVersion)
            PublishLastPresentedImageState(activeImageIndex, activeAppliedSceneVersion,
              activeSceneVersion, activeImagePromoted)
          }
        let suboptimal = presentResult == VkConstants.VK_SUBOPTIMAL_KHR
        if presentResult == VkConstants.VK_ERROR_OUT_OF_DATE_KHR
          || (suboptimal && !current.SuboptimalExpected) {
          recreatePending = true
        } else if presentResult != VkConstants.VK_SUCCESS && !suboptimal {
          HandleFrameFailure(presentResult, VulkanDiagnosticEventIds.SwapchainPresent)
        } else {
          current.CommitLayout(activeImageIndex, VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR)
        }
      }
      if startupState == VulkanWindowStartupState.Ready && (completed || recreatePending) {
        startupState = VulkanWindowStartupState.None
      }
      CaptureDiagnosticWsi()
      clipMaskFrameStarted = false
      clipMaskFramePrepared = false
      if !recoveryPending && (presentResult == VkConstants.VK_SUCCESS
        || (presentResult == VkConstants.VK_SUBOPTIMAL_KHR && current.SuboptimalExpected)) {
        forceFullRedraw = false
      }
    } catch (error Exception) {
      recreatePending = true
      forceFullRedraw = true
      rethrow
    } finally {
      queueStage = QueueStageIdle
      CaptureDiagnosticResources()
      if startupFirstPresentTicks != 0uL {
        CaptureDiagnosticLiveMemory(VulkanDiagnosticEventIds.FirstSuccessfulPresent)
        startupFirstPresentTicks = 0uL
      }
      CaptureDiagnosticValidationBoundary()
      CloseDiagnosticFrame(completed)
      ClearActiveFrame()
    }
    if completed {
      firstPresentationPending = false
      initialImageWaitStarted = 0
      PresentationAccepted?.Invoke(acceptedTicks)
      runtime?.Runtime.PrimitiveState.PreparePipelinesAfterPresent(
        deviceFacts.DeviceType != VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU
      )
    }
    return completed
  }

  private func FinishFailedFrame() {
    CaptureDiagnosticResources()
    CaptureDiagnosticValidationBoundary()
    CloseDiagnosticFrame(false)
    ClearActiveFrame()
  }

  // Arms a completion wake on macOS when the next frame slot is still running on the GPU.
  internal func FrameSlotPending() bool {
    if !OperatingSystem.IsMacOS() || disposed || frameBegun || queueStage != QueueStageIdle {
      return false
    }
    guard let slot = frameSlots.Current, let activeRuntime = runtime else {
      return false
    }
    if !slot.InFlight {
      return false
    }
    let serial = slot.GlobalSubmissionSerial
    if activeRuntime.Runtime.PollGraphicsSubmission(serial) != VkConstants.VK_NOT_READY {
      return false
    }
    let wake = submissionWake ?? VulkanSubmissionWake(host)
    submissionWake = wake
    return activeRuntime.Runtime.QueueWorker.EnqueueSubmissionWake(wake, device, serial)
  }

}

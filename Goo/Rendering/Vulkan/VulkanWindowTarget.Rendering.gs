package Goo

import System
import System.Diagnostics
import System.Numerics
import System.Threading

internal unsafe partial class VulkanWindowTarget {
  private func FullDamage(ext VkExtent2D) VulkanDamageRegion ->
    VulkanDamageRegion{ Width: int32(ext.width), Height: int32(ext.height) }

  private func CollectCompletedResources(serial uint64) {
    completedSerial = serial
    for res in frameResources { res.CollectFrameResource(serial) }
    textScene?.PublishCompletedUploads()
    imageResources?.Collect(serial)
    memoryAllocator?.BeginFrame(serial)
  }

  private func CheckResult(r VkResult, ev uint64) bool {
    RecordDiagnosticResult(ev, r)
    if r == VkConstants.VK_SUCCESS { return true }
    HandleFrameFailure(r, ev)
    return false
  }

  private func QueryCompletedSerial(out done uint64, record bool = true) bool {
    done = 0uL
    let r = vkReq(runtime, "Vulkan shared runtime is unavailable")
      .Runtime.GetCompletedGraphicsSubmissionSerial(out done)
    if record { return CheckResult(r, VulkanDiagnosticEventIds.PresentWait) }
    if r == VkConstants.VK_SUCCESS { return true }
    HandleFrameFailure(r, VulkanDiagnosticEventIds.PresentWait)
    return false
  }

  public func BeginFrame() {
    lastFrameSubmitted = false
    lastDamageResult = DamageResult.Unchanged
    preAcquireReady = false
    if TerminalFailure != nil { return }
    vkCheck(!frameFailed, "Vulkan window target cannot continue after a failed frame")
    if disposed || frameBegun || queueStage != QueueStageIdle
      || offscreenRenderer?.HasActiveWork == true || startupState == VulkanWindowStartupState.Closing { return }
    if hideReleasePending { ReleaseHiddenResources() }
    if hidden || hideReleasePending { return }
    if let active = runtime {
      if active.Runtime.DeviceLost {
        if VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST) != nil { return }
      } else if active.Runtime.Terminal { return }
    }
    VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(this)
    if TerminalFailure != nil { return }
    if DeferForPendingReadbackSubmission() {
      lastDamageResult = DamageResult.Rendered
      return
    }
    if RuntimeBad() || framebufferWidth <= 0 || framebufferHeight <= 0 { return }
    frameFailureRetryable = false
    frameRenderDeferred = false
    try {
      if recreatePending || liveResizeSwitching {
        if !RecreateSwapchain(requestedWidth, requestedHeight) || recreatePending {
          lastDamageResult = DamageResult.Rendered
          return
        }
      }
      if generation == nil || !QueryCompletedSerial(out var done) { return }
      CollectCompletedResources(done)
      pressWaiting = false
      if pressHeap >= 0 { attemptHeadroom = memoryAllocator?.Headroom(uint32(pressHeap)) ?? 0uL }
      CollectRetiredSwapchains()
      if let slot = frameSlots.Current && slot.InFlight {
        if !CheckPresentWait(slot.PollForCompletion()) {
          lastDamageResult = DamageResult.Rendered
          return
        }
      }
      preAcquireReady = true
    } catch (_ Exception) {
      CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.SwapchainAcquire)
      rethrow
    }
  }

  private func AcquireSwapchainForRender(cur VulkanSwapchainGeneration) bool {
    if cur.UsesPersistentTarget {
      cur.EnsurePersistentTarget(vkReq(memoryAllocator, "Vulkan memory allocator is unavailable"),
        memoryOwnerId)
    }
    af.FrameId = nextFrameId + 1uL
    nextFrameId = af.FrameId
    frameFailureRetryable = false
    af.WaylandVer = host.PresentationGeometryVersion()
    let slotIdx = frameSlots.CurrentIndex
    let slot = vkReq(frameSlots.Current, "Vulkan frame slots are unavailable")
    RecordDiagnosticEvent(VulkanDiagnosticEventIds.FrameBegin, VulkanDiagnosticCategories.Timing, 0uL, 0,
      uint64(framebufferWidth), uint64(framebufferHeight))
    if !CheckPresentWait(slot.PrepareAcquire()) { return false }
    ResolveDiagnosticTimestamp(slot, slotIdx)
    presentationRetirement.CollectCompleted(slotIdx, slot.LastCompletedSerial)
    if runtime != nil {
      if !QueryCompletedSerial(out var post) {
        slot.AbortPrepared()
        return false
      }
      if slot.LastCompletedSerial > post { post = slot.LastCompletedSerial }
      if post > completedSerial {
        CollectCompletedResources(post)
        CollectRetiredSwapchains()
      }
    }
    var imgIdx = 0u
    let acq = cur.Composition != nil ? VkConstants.VK_SUCCESS
      : dispatch.vkAcquireNextImageKHR(
        device, cur.Handle, 1000000uL, slot.AcquireSemaphore, VkFence.Null, &imgIdx)
    RecordDiagnosticResult(VulkanDiagnosticEventIds.SwapchainAcquire, acq)
    let marked = slot.MarkAcquired(acq, cur.Composition == nil)
    if marked != acq { RecordDiagnosticResult(VulkanDiagnosticEventIds.SwapchainAcquire, marked) }
    if marked == VkConstants.VK_ERROR_OUT_OF_DATE_KHR || marked == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
      recreatePending = true
      surfaceLost = marked == VkConstants.VK_ERROR_SURFACE_LOST_KHR
      return false
    }
    if IsPending(marked) {
      frameFailureRetryable = true
      return false
    }
    if !IsPresentOk(marked) {
      HandleFrameFailure(marked, VulkanDiagnosticEventIds.SwapchainAcquire)
      return false
    }
    activeFrameSlot = slot
    activeFrameSlotIndex = slotIdx
    af.ImageIndex = imgIdx
    if TraceRecorder != nil { activeTraceContext.ImageIndex = imgIdx }
    frameBegun = true
    af.RenderingBegun = false
    af.FrameRendered = false
    vkCheck(imgIdx < cur.ImageCount, "Vulkan acquired image index is invalid")
    af.ImageLayout = cur.CurrentLayout(imgIdx)
    af.ImgPromoted = cur.PromoteAcquiredSceneVersion(imgIdx)
    af.AppliedVer = cur.AppliedSceneVersion(imgIdx)
    if let pt = cur.PersistentTarget {
      pt.AbandonRecorded()
      af.ImgPromoted = pt.SceneVersion != 0uL
      af.AppliedVer = pt.SceneVersion
    }
    cur.ScrollCache?.AbandonRecorded()
    af.SceneVer = 0uL
    af.Damage = VulkanDamageRegion{}
    af.Partial = false
    af.ScrollBlitted = false
    af.ScrollCaptureArmed = false
    af.ScrollUpdateRect = VulkanDamageRegion{}
    CaptureDiagnosticWsi()
    if marked == VkConstants.VK_SUBOPTIMAL_KHR && !cur.SuboptimalExpected { recreatePending = true }
    return BeginCommandBuffer(slot)
  }

  private func BeginCommandBuffer(slot VulkanFrameSlot) bool {
    var info = VkCommandBufferBeginInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
      flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
    }
    let t0 = DiagnosticTimestamp()
    let r = dispatch.vkBeginCommandBuffer(slot.CommandBuffer, &info)
    RecordDiagnosticResult(VulkanDiagnosticEventIds.CommandRecord, r)
    RecordDiagnosticTiming(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.Timing, t0)
    if r != VkConstants.VK_SUCCESS {
      try { HandleFrameFailure(r, VulkanDiagnosticEventIds.CommandRecord) } finally {
        if !recoveryPending && frameBegun {
          try { AbandonRecordedFrameForRetry() } catch (_ Exception) { frameFailed = true }
        }
        FinishAbortedFrame()
      }
      return false
    }
    ResetDiagnosticTimestamp(slot)
    return true
  }

  private func ComputeScrollOffsetHash(frame SceneFrame) uint64 {
    var h = 14695981039346656037uL
    for i in 0 ... frame.TransformCount {
      let tr = frame.Transforms[i]
      if tr.Kind == SceneTransformKind.ScrollPlacement {
        h = (h ^ tr.ScrollOwnerId) * 1099511628211uL
        h = (h ^ uint64(uint32(BitConverter.SingleToInt32Bits(tr.TX == 0.0F ? 0.0F : tr.TX)))) * 1099511628211uL
        h = (h ^ uint64(uint32(BitConverter.SingleToInt32Bits(tr.TY == 0.0F ? 0.0F : tr.TY)))) * 1099511628211uL
      }
    }
    return h
  }

  private func BeginRendering(
    cur VulkanSwapchainGeneration, slot VulkanFrameSlot, imgIdx uint32, dmg VulkanDamageRegion,
    transitionImage bool = true, recordTimestamp bool = true) {
    if transitionImage {
      let oldL = cur.CurrentLayout(imgIdx)
      let srcS = if oldL == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED { VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT }
        else if oldL == VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR { VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT }
        else { throw InvalidOperationException("Vulkan swapchain image layout is invalid") }
      if let target = cur.PersistentTarget { target.RecordBeginRendering(slot.CommandBuffer) }
      else if let comp = cur.Composition {
        comp.RecordOwnership(slot.CommandBuffer, queueFamilyIndex, true,
          oldL == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED)
      } else {
        VulkanTransitions.RecordImage(slot.CommandBuffer, dispatch.vkCmdPipelineBarrier2,
          cur.Image(imgIdx), VulkanTransitions.ColorSubresourceRange(), oldL,
          VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, srcS, VkConstants.VK_ACCESS_2_NONE,
          VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT, VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT)
      }
      AddBarriers(1)
    }
    var att = VkRenderingAttachmentInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO,
      imageView: cur.RenderImageView(imgIdx),
      imageLayout: VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      resolveMode: VkConstants.VK_RESOLVE_MODE_NONE, loadOp: VkConstants.VK_ATTACHMENT_LOAD_OP_CLEAR,
      storeOp: VkConstants.VK_ATTACHMENT_STORE_OP_STORE,
    }
    if cur.OpaqueClear {
      var opaque = VkClearValue{}
      (*float32(&opaque))[3] = 1.0F
      att.clearValue = opaque
    }
    let renderPreTransform = cur.UsesPersistentTarget ? 0u : cur.PreTransformCode
    var rend = VkRenderingInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_INFO,
      renderArea: VulkanPreTransform.TransformDamage(dmg, cur.Extent, renderPreTransform),
      layerCount: 1u, colorAttachmentCount: 1u, pColorAttachments: &att,
    }
    if recordTimestamp { BeginDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Main) }
    dispatch.vkCmdBeginRendering(slot.CommandBuffer, &rend)
    if let d = diagnostics { try { d.AddCounter(VulkanCounterId.PassCount) } catch (_ Exception) { } }
    af.RenderingBegun = true
  }

  private func EndRendering(cur VulkanSwapchainGeneration, slot VulkanFrameSlot) {
    dispatch.vkCmdEndRendering(slot.CommandBuffer)
    EndDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Main)
    if cur.PersistentTarget != nil { return }
    if let comp = cur.Composition {
      comp.RecordOwnership(slot.CommandBuffer, queueFamilyIndex, false)
    } else if af.ScrollBlitted {
      cur.ScrollCache!!.RecordCaptureFromSwapchain(slot.CommandBuffer, cur.Image(af.ImageIndex),
        af.ScrollUpdateRect, af.SceneVer, sceneCompiler.Frame, true)
      AddBarriers(2)
      return
    } else if let sc = cur.ScrollCache && af.ScrollCaptureArmed {
      if VulkanScrollCache.IsFrameEligible(cur, sceneCompiler.Frame)
        && (!af.Partial || sc.CanUpdatePartial(af.AppliedVer)) {
        sc.RecordCaptureFromSwapchain(slot.CommandBuffer, cur.Image(af.ImageIndex),
          af.Partial ? af.Damage : FullDamage(cur.Extent), af.SceneVer, sceneCompiler.Frame, false)
        AddBarriers(2)
        return
      }
      sc.Invalidate()
      VulkanTransitions.RecordImage(slot.CommandBuffer, dispatch.vkCmdPipelineBarrier2,
        cur.Image(af.ImageIndex), VulkanTransitions.ColorSubresourceRange(),
        VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT, VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
        VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE)
    } else {
      cur.ScrollCache?.Invalidate()
      VulkanTransitions.RecordImage(slot.CommandBuffer, dispatch.vkCmdPipelineBarrier2,
        cur.Image(af.ImageIndex), VulkanTransitions.ColorSubresourceRange(),
        VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT, VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
        VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE)
    }
    AddBarriers(1)
  }

  private func RecordUploads(slot VulkanFrameSlot?) uint64 {
    guard let s = slot else {
      textScene?.PrepareUpload()
      return 0uL
    }
    var upBytes = 0uL
    BeginDiagnosticTimestamp(s, VulkanDiagnosticTimestampStage.Upload)
    if let imgs = imageResources {
      imageScene?.StageUploads(s.UploadBatch)
      s.UploadBatch.Record(s.CommandBuffer, imgs.Generation, out var b, out var bar)
      AddBarriers(bar)
      if b > 0uL {
        RecordDiagnosticEvent(VulkanDiagnosticEventIds.ResourceUpload, VulkanDiagnosticCategories.Image, 0uL, 0, uint64(b), imgs.Generation)
      }
      upBytes += uint64(b)
    }
    if let ts = textScene {
      ts.PrepareUpload()
      if let atlas = textAtlas {
        atlas.RecordUploads(s.CommandBuffer, out var b, out var bar)
        colorGlyphAtlas?.RecordUploads(s.CommandBuffer)
        AddBarriers(bar)
        upBytes += uint64(b)
      }
    }
    EndDiagnosticTimestamp(s, VulkanDiagnosticTimestampStage.Upload)
    return upBytes
  }

  internal func Render(root Node?, background Color, dpi Vector2) ->
    Render(root, nil, background, dpi, nil)

  public func Render(
    root Node?, portalRoot Node?, background Color, dpi Vector2, overlay DiagnosticOverlay?) {
    if disposed || af.FrameRendered || (!preAcquireReady && !frameBegun) { return }
    preAcquireReady = false
    if let active = runtime {
      if active.Runtime.DeviceLost || active.Runtime.Terminal {
        if frameBegun { CancelDeferredInitialFrame() }
        return
      }
      if frameRenderDeferred {
        if !QueryCompletedSerial(out var done, false) { return }
        completedSerial = done
        textAtlas?.Collect(done)
        colorGlyphAtlas?.Collect(done)
        textScene?.PublishCompletedUploads()
      }
    }
    guard let renderer = primitiveRenderer, let cur = generation else { return }
    if let rec = FrameRecorder.Current && pendingTraceId == rec.TraceId {
      activeTraceContext = pendingTraceContext
      activeTraceId = pendingTraceId
    }
    frameRenderDeferred = false
    initialImageUploadFrame = false
    var closeOnAbort = false
    try {
      let sx = ResolveScale(dpi.X)
      let sy = ResolveScale(dpi.Y)
      let rootPreTransform = cur.UsesPersistentTarget ? 0u : cur.PreTransformCode
      sceneCompiler.SetBlendModeSupport(
        cur.SupportsTransferSource && !VulkanPreTransform.IsQuarterTurn(rootPreTransform))
      textScene?.BeginCompile(completedSerial, sy)
      let p0 = DiagnosticTimestamp()
      ClearReadbackPrerequisite()
      let comp = sceneCompiler.Compile(root, portalRoot, background,
        float32(framebufferWidth) / sx, float32(framebufferHeight) / sy, overlay)
      RecordDiagnosticPlan(p0, comp, sceneCompiler.Frame.RecordOperations, sceneCompiler.Frame)
      if sceneCompiler.LastCompileDamaged { unpresentedCompile = true }
      if MarkOnce(4u) { RecordDiagnosticTiming(VulkanDiagnosticEventIds.FirstSceneCompile, VulkanDiagnosticCategories.FramePlan, p0) }
      if textScene?.ResourceDeferred == true {
        frameRenderDeferred = true
        lastDamageResult = DamageResult.Rendered
        host.Wake()
        return
      }
      textRedrawPending = textScene?.RedrawRequired == true
      imageRedrawPending = imageScene?.RedrawRequired == true
      let waitImg = firstPresentPending && imageScene?.PendingImages == true
      if waitImg && initImgWaitStart == 0 { initImgWaitStart = Stopwatch.GetTimestamp() }
      if !(frameBegun || unpresentedCompile || forceFullRedraw || textRedrawPending
        || imageRedrawPending || waitImg || presentDemand || forceRenderDemand) {
        lastDamageResult = DamageResult.Unchanged
        presentDemand = false
        forceRenderDemand = false
        return
      }
      if !frameBegun {
        closeOnAbort = true
        if !AcquireSwapchainForRender(cur) || !frameBegun {
          lastDamageResult = DamageResult.Rendered
          if !frameBegun { CloseDiagnosticFrame(false) }
          return
        }
        closeOnAbort = false
      }
      let up0 = DiagnosticTimestamp()
      let upBytes = RecordUploads(activeFrameSlot)
      RecordDiagnosticUpload(up0, upBytes)
      if waitImg && Stopwatch.GetElapsedTime(initImgWaitStart).TotalMilliseconds
        < float64(InitialImageWaitMs) {
        initialImageUploadFrame = upBytes != 0uL
        af.FrameRendered = initialImageUploadFrame
        frameRenderDeferred = true
        lastDamageResult = DamageResult.Rendered
        host.Wake()
        return
      }
      af.SceneVer = comp.FrameVersion
      if TraceRecorder != nil { activeTraceContext.SceneVersion = af.SceneVer }
      var hasDmg = sceneCompiler.BuildDamageMulti(
        af.AppliedVer, af.SceneVer, sx, sy, cur.Extent.width, cur.Extent.height,
        out var dmg, activeDamageRects, out var dmgCount, out var full)
      if forceFullRedraw || textRedrawPending || imageRedrawPending {
        full = true
        hasDmg = true
        dmg = FullDamage(cur.Extent)
        activeDamageRects[0] = dmg
        dmgCount = 1
      } else if !hasDmg {
        let inPres = af.ImgPromoted || (cur.PersistentTarget == nil
          && af.ImageLayout == VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR)
        if inPres && !forceRenderDemand {
          af.Damage = VulkanDamageRegion{}
          af.DamageRectCount = 0
          af.Partial = false
          RecordDiagnosticDamage(af.Damage, false)
          FinishRenderState(DamageResult.PresentOnly)
          return
        }
        full = true
        hasDmg = true
        dmg = FullDamage(cur.Extent)
        activeDamageRects[0] = dmg
        dmgCount = 1
      }
      ScaleSceneFrame(sceneCompiler.Frame, sx, sy)
      af.Damage = dmg
      af.DamageRectCount = full ? 1 : dmgCount
      if full { activeDamageRects[0] = dmg }
      af.Partial = hasDmg && !full
      if let slot = activeFrameSlot {
        let r0 = DiagnosticTimestamp()
        renderer.ReserveImageReferences(sceneCompiler.Frame)
        af.ClipMaskStarted = true
        renderer.PrepareClipMasks(
          sceneCompiler.Frame, cur.Extent, int32(activeFrameSlotIndex), completedSerial, rootPreTransform)
        af.ClipMaskPrepared = true
        if af.Partial && !renderer.CanRedrawBackdrops(sceneCompiler.Frame, af.Damage, cur.Extent) {
          af.Partial = false
          af.Damage = FullDamage(cur.Extent)
          activeDamageRects[0] = af.Damage
          af.DamageRectCount = 1
        }
        if af.Partial && af.DamageRectCount > 1 && sceneCompiler.Frame.BackdropBlurCount > 0 {
          activeDamageRects[0] = af.Damage
          af.DamageRectCount = 1
        }
        RecordDiagnosticDamage(af.Damage, hasDmg)
        renderer.SetPrimitiveFrameSlot(int32(activeFrameSlotIndex))
        renderer.PreparePrimitiveFrame(
          sceneCompiler.Frame, cur.Extent, sx, sy, completedSerial, rootPreTransform)
        BeginDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.PrimitiveUpload)
        renderer.RecordPrimitiveFrameUpload(slot.CommandBuffer)
        EndDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.PrimitiveUpload)
        renderer.ConfigureLayerFrame(slot.CommandBuffer, cur.RenderImage(af.ImageIndex),
          cur.RenderImageView(af.ImageIndex), cur.Extent, completedSerial, rootPreTransform)
        if let ts = timestampState {
          renderer.ConfigureTimestampRecording(
            ts, int32(activeFrameSlotIndex), TimestampCtx(slot.NextSubmissionSerial))
        }
        let scrollEligible = VulkanScrollCache.IsFrameEligible(cur, sceneCompiler.Frame)
        var scrollCacheArmed = false
        if scrollEligible {
          let sh = ComputeScrollOffsetHash(sceneCompiler.Frame)
          if !hasScrollOffsetHash {
            hasScrollOffsetHash = true
            lastScrollOffsetHash = sh
          } else if sh != lastScrollOffsetHash {
            lastScrollOffsetHash = sh
            scrollCacheActiveFrames = 120
          } else if scrollCacheActiveFrames > 0 {
            scrollCacheActiveFrames--
          }
          scrollCacheArmed = scrollCacheActiveFrames > 0
        } else {
          hasScrollOffsetHash = false
          scrollCacheActiveFrames = 0
        }
        af.ScrollCaptureArmed = scrollCacheArmed
        var scrollCache VulkanScrollCache? = nil
        if scrollCacheArmed {
          let sc = cur.EnsureScrollCache(vkReq(memoryAllocator, "Vulkan memory allocator is unavailable"), memoryOwnerId)
          sc.SetDisplayScale(sx, sy)
          scrollCache = sc
          if af.Partial && !sc.HasValidSnapshot {
            af.Partial = false
            af.Damage = FullDamage(cur.Extent)
            activeDamageRects[0] = af.Damage
            af.DamageRectCount = 1
          }
        }
        var scrollPlan = VulkanScrollBlitPlan{}
        let useScrollBlit = scrollCacheArmed && !forceFullRedraw
          && !textRedrawPending && !imageRedrawPending && scrollCache != nil
          && scrollCache.TryPlan(sceneCompiler.Frame, af.SceneVer, cur.Extent, out scrollPlan)
        var res VulkanPrimitiveRecordResult
        if useScrollBlit && scrollCache != nil {
          let hoisted = renderer.RecordPreRootLayers(
            slot.CommandBuffer, sceneCompiler.Frame, cur.Extent, scrollPlan.DirtyUnion, true)
          scrollCache.RecordBlitToSwapchain(
            slot.CommandBuffer, cur.Image(af.ImageIndex), cur.CurrentLayout(af.ImageIndex), scrollPlan)
          AddBarriers(2)
          res = hoisted
          for p in 0 ... scrollPlan.DirtyCount {
            let last = p + 1 == scrollPlan.DirtyCount
            BeginRendering(cur, slot, af.ImageIndex, scrollPlan.DirtyRects[p], transitionImage: false, recordTimestamp: p == 0)
            let part = renderer.RecordInsideRendering(
              slot.CommandBuffer, sceneCompiler.Frame, cur.Extent, scrollPlan.DirtyRects[p], true, releaseHoisted: last)
            res.drawCallCount += part.drawCallCount
            res.pipelineChangeCount += part.pipelineChangeCount
            res.descriptorChangeCount += part.descriptorChangeCount
            if !last { dispatch.vkCmdEndRendering(slot.CommandBuffer) }
          }
          af.ScrollBlitted = true
          af.ScrollUpdateRect = scrollPlan.CacheUpdateUnion
        } else if af.Partial && af.DamageRectCount > 1 {
          let hoisted = renderer.RecordPreRootLayers(
            slot.CommandBuffer, sceneCompiler.Frame, cur.Extent, af.Damage, true)
          res = hoisted
          for p in 0 ... af.DamageRectCount {
            let last = p + 1 == af.DamageRectCount
            BeginRendering(cur, slot, af.ImageIndex, activeDamageRects[p], transitionImage: p == 0, recordTimestamp: p == 0)
            let part = renderer.RecordInsideRendering(
              slot.CommandBuffer, sceneCompiler.Frame, cur.Extent, activeDamageRects[p], true, releaseHoisted: last)
            res.drawCallCount += part.drawCallCount
            res.pipelineChangeCount += part.pipelineChangeCount
            res.descriptorChangeCount += part.descriptorChangeCount
            if !last { dispatch.vkCmdEndRendering(slot.CommandBuffer) }
          }
        } else {
          let hoisted = renderer.RecordPreRootLayers(
            slot.CommandBuffer, sceneCompiler.Frame, cur.Extent, af.Damage, af.Partial)
          BeginRendering(cur, slot, af.ImageIndex, af.Damage)
          res = renderer.RecordInsideRendering(
            slot.CommandBuffer, sceneCompiler.Frame, cur.Extent, af.Damage, af.Partial)
          res.drawCallCount += hoisted.drawCallCount
          res.pipelineChangeCount += hoisted.pipelineChangeCount
          res.descriptorChangeCount += hoisted.descriptorChangeCount
        }
        if timestampState != nil { renderer.ClearTimestampRecording() }
        RecordDiagnosticRecord(r0, sceneCompiler.Frame, res)
        FinishRenderState(DamageResult.Rendered)
      }
    } catch (err Exception) {
      if !(err is VulkanMemoryPressureException) { CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.CommandRecord) }
      if frameBegun {
        if let r = primitiveRenderer {
          try { r.ClearTimestampRecording() } catch (_ Exception) { }
          try { r.ReleaseImageReferences(sceneCompiler.Frame) } catch (_ Exception) { }
        }
        AbortPendingFrameWork()
        if !recoveryPending {
          try { AbandonRecordedFrameForRetry() } catch (_ Exception) { frameFailed = true }
        }
      }
      CaptureDiagnosticResources()
      if frameBegun || closeOnAbort { CloseDiagnosticFrame(false) }
      CaptureDiagnosticValidationBoundary()
      if frameBegun { ClearActiveFrame() }
      if let p = err as VulkanMemoryPressureException? {
        frameFailureRetryable = true
        let same = pressHeap == int32(p.HeapIndex)
        pressWaiting = same && attemptHeadroom <= pressHeadroom
        pressHeap = int32(p.HeapIndex)
        pressHeadroom = same ? attemptHeadroom : (memoryAllocator?.Headroom(p.HeapIndex) ?? 0uL)
        if !pressWaiting { host.Wake() }
        return
      }
      rethrow
    }
  }

  private func FinishRenderState(dmgResult DamageResult) {
    lastDamageResult = dmgResult
    presentDemand = false
    forceRenderDemand = false
    unpresentedCompile = false
    af.FrameRendered = true
    pressHeap = -1
  }

  private func FlushUploadStage(r VkResult) bool -> CheckResult(r, VulkanDiagnosticEventIds.UploadStage)

  private func AbortUnsubmittedFrameWork(markFailed bool) {
    if af.ChainedPresent {
      af.ChainedPresent = false
      try { generation?.ReconcilePreparedPresent(af.ImageIndex, false) } catch (_ Exception) { }
    }
    AbortPendingFrameWork()
    try { AbandonRecordedFrameForRetry() } catch (_ Exception) {
      if markFailed { frameFailed = true }
    }
    FinishAbortedFrame()
  }

  private func FailQueue(
    r VkResult, eventId uint64, fatal bool = false,
    reconcilePresent bool = false, presentAttempted bool = false) {
    if fatal {
      frameFailed = true
      recreatePending = true
      forceFullRedraw = true
      CaptureDiagnosticFatal(-1, eventId)
    }
    try { queueMailbox?.ResetSubmitCompletion() } catch (_ Exception) { }
    queueStage = QueueStageIdle
    try {
      if reconcilePresent {
        try { generation?.ReconcilePreparedPresent(af.ImageIndex, presentAttempted) } catch (_ Exception) { }
      }
      if !fatal { HandleFrameFailure(r, eventId) }
    } finally {
      try { CaptureDiagnosticResources() } catch (_ Exception) { }
      try { CaptureDiagnosticValidationBoundary() } catch (_ Exception) { }
      try { CloseDiagnosticFrame(false) } catch (_ Exception) { }
      ClearActiveFrame()
    }
  }

  public func Present() {
    if disposed || !frameBegun || queueStage != QueueStageIdle
      || (frameRenderDeferred && !initialImageUploadFrame) { return }
    guard let cur = generation, let slot = activeFrameSlot,
      let mb = queueMailbox, let active = runtime else { return }
    if active.Runtime.DeviceLost || active.Runtime.Terminal { return }
    try {
      let rendered = lastDamageResult != DamageResult.PresentOnly
      let recorded = af.RenderingBegun
      if !initialImageUploadFrame && rendered {
        if !af.RenderingBegun {
          if af.Damage.IsEmpty { af.Damage = FullDamage(cur.Extent) }
          BeginRendering(cur, slot, af.ImageIndex, af.Damage)
        }
        EndRendering(cur, slot)
      }
      if !initialImageUploadFrame {
        cur.PersistentTarget?.RecordPresentCopy(
          slot.CommandBuffer, cur.Image(af.ImageIndex), rendered,
          !rendered ? cur.PersistentTarget!!.SceneVersion : (recorded ? af.SceneVer : 0uL))
      }
      EndDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Frame)
      let e0 = DiagnosticTimestamp()
      let endR = dispatch.vkEndCommandBuffer(slot.CommandBuffer)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.Timing, e0)
      if !CheckResult(endR, VulkanDiagnosticEventIds.CommandRecord) { return }
      if let a = textAtlas && !FlushUploadStage(a.FlushBeforeSubmit()) { return }
      if let c = colorGlyphAtlas && !FlushUploadStage(c.FlushBeforeSubmit()) { return }
      if imageResources != nil && !FlushUploadStage(slot.UploadBatch.FlushBeforeSubmit()) { return }
      if let r = primitiveRenderer && !FlushUploadStage(r.FlushPrimitiveFrameBeforeSubmit()) { return }
      af.SubmitStart = DiagnosticTimestamp()
      if !CheckResult(slot.PrepareSubmit(), VulkanDiagnosticEventIds.Submit) { return }
      let sig = initialImageUploadFrame || cur.Composition != nil
        ? VkSemaphore.Null : cur.RenderSemaphore(af.ImageIndex)
      mb.PrepareSubmit(slot.CommandBuffer, slot.SubmitWaitSemaphore, sig)
      imageResources?.AppendExternalWaits(mb, slot.CommandBuffer)
      if !initialImageUploadFrame { cur.Composition?.PrepareSubmit(mb) }
      af.ChainedPresent = false
      if !initialImageUploadFrame && cur.Composition == nil && !hidden && !closing
        && !host.IsPresentationUnavailable && host.PrepareFirstPresent()
        && host.PresentationGeometryMatches(af.WaylandVer, cur.Extent)
        && host.IsPresentationFrameReady() {
        var doneId = 0uL
        let prep = cur.TryPreparePresent(af.ImageIndex, out af.PresentFence, out doneId)
        if prep == VkConstants.VK_SUCCESS {
          RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, prep)
          if doneId != 0uL { presentationRetirement.CompletePresent(doneId) }
          mb.PreparePresent(cur.Handle, af.ImageIndex, cur.RenderSemaphore(af.ImageIndex),
            af.PresentFence, cur.PresentFenceEnabled)
          mb.PresentCompositionWidth = cur.Extent.width
          mb.PresentCompositionHeight = cur.Extent.height
          mb.PresentCompositionDamage = af.Damage
          mb.PresentCompositionPartial =
            af.Partial && lastDamageResult == DamageResult.Rendered && !af.Damage.IsEmpty
          mb.PresentIncrementalEnabled = deviceFacts.IncrementalPresent
          if mb.PresentIncrementalEnabled && mb.PresentCompositionPartial {
            PopulatePresentRegions(mb, cur)
          }
          mb.ChainPresent = true
          af.ChainedPresent = true
          af.PresentStart = af.SubmitStart
        } else {
          af.PresentFence = VkFence.Null
        }
      }
      vkCheck(mb.BeginSubmit(), "Vulkan queue mailbox rejected graphics submission")
      if !active.Runtime.EnqueueGraphicsSubmission(mb, validateGraphicsSubmission) {
        queueStage = QueueStageSubmitRetry
        if !active.Runtime.QueueWorker.NotifyWhenIdle(mb) { host.Wake() }
        return
      }
      queueStage = QueueStageSubmit
    } catch (_ Exception) {
      AbortUnsubmittedFrameWork(false)
      rethrow
    }
  }

  private func ValidateGraphicsSubmission(serial uint64) {
    let slot = vkReq(activeFrameSlot, "Vulkan active frame slot is unavailable")
    if let imgs = imageResources {
      slot.UploadBatch.ValidateSubmission(slot.CommandBuffer, serial, imgs.Generation)
    }
    if af.ClipMaskPrepared {
      vkReq(primitiveRenderer, "Vulkan clip renderer is unavailable")
        .ValidateClipFrameSubmission(int32(activeFrameSlotIndex), serial)
    }
    pendingGlobalSubmissionSerial = serial
    if let rec = TraceRecorder {
      activeTraceContext.SubmissionId = serial
      if let mb = queueMailbox {
        mb.TraceId = rec.TraceId
        mb.TraceContext = TraceContext()
      }
    }
    imageResources?.AcceptExternalAcquires(slot.CommandBuffer, serial)
  }

  private func RetryQueueSubmit() bool {
    guard let mb = queueMailbox, let active = runtime else { return false }
    if active.Runtime.DeviceLost {
      VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST)
      return false
    }
    if active.Runtime.Terminal {
      if af.ChainedPresent {
        af.ChainedPresent = false
        try { generation?.ReconcilePreparedPresent(af.ImageIndex, false) } catch (_ Exception) { }
      }
      queueStage = QueueStageIdle
      frameFailed = true
      FinishAbortedFrame()
      return false
    }
    try {
      if !active.Runtime.EnqueueGraphicsSubmission(mb, validateGraphicsSubmission) {
        if !active.Runtime.QueueWorker.NotifyWhenIdle(mb) { host.Wake() }
        return false
      }
    } catch (_ Exception) {
      queueStage = QueueStageIdle
      AbortUnsubmittedFrameWork(true)
      rethrow
    }
    queueStage = QueueStageSubmit
    return true
  }

  private func HandleSubmitFailure(mb VulkanQueueMailbox, subR VkResult, reconcilePresent bool) {
    TraceRecorder?.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing, TraceContext(), int32(subR),
      source: "submit.completion-observed")
    if mb.SyntheticDrainPerformed {
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, mb.SyntheticDrainResult)
    }
    let m = activeFrameSlot?.MarkSubmitted(subR, pendingGlobalSubmissionSerial)
    RecordDiagnosticResult(VulkanDiagnosticEventIds.Submit, m ?? subR)
    runtime?.Runtime.MarkDeviceLost()
    FailQueue(VkConstants.VK_ERROR_DEVICE_LOST, VulkanDiagnosticEventIds.Submit,
      reconcilePresent: reconcilePresent)
  }

  public func ServicePendingSubmission() bool {
    if queueStage != QueueStageSubmit || af.ChainedPresent { return false }
    guard let mb = queueMailbox else { return false }
    if !mb.TakeSubmitCompletion(out var subR) { return false }
    if subR != VkConstants.VK_SUCCESS {
      HandleSubmitFailure(mb, subR, false)
      return true
    }
    TraceRecorder?.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing, TraceContext(), int32(subR),
      source: "submit.completion-observed")
    CompleteQueueSubmit()
    return true
  }

  public func PollQueueCompletion() bool {
    offscreenRenderer?.Poll(!frameBegun && queueStage == QueueStageIdle)
    if RetirementWorkPending && queueStage == QueueStageIdle && !frameBegun {
      if hideReleasePending { ReleaseHiddenResources() }
      PollRetiredSwapchains()
    }
    if timestampState != nil && FrameRecorder.Current == nil && !OperatingSystem.IsAndroid()
      && queueStage == QueueStageIdle && !frameBegun { RetireDetachedTimestampPool() }
    if queueStage == QueueStageSubmitRetry && !RetryQueueSubmit() { return false }
    guard let mb = queueMailbox else { return false }
    if queueStage == QueueStageSubmit {
      if af.ChainedPresent {
        if mb.TakeChainedCompletion(out var subR, out var presR) {
          TraceRecorder?.Instant(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
            TraceContext(), int32(subR), source: "submit.completion-observed")
          if mb.PresentStartTicks != 0uL { af.PresentStart = mb.PresentStartTicks }
          if CompleteQueueSubmitCore(true) { return CompleteQueuePresent(presR) }
          return false
        }
        if mb.TakeSubmitCompletion(out var failSubR) {
          HandleSubmitFailure(mb, failSubR, true)
        }
        return false
      }
      ServicePendingSubmission()
      return false
    }
    if queueStage == QueueStagePresentPrepare {
      TryQueuePresent()
      return false
    }
    if queueStage == QueueStagePresent && mb.TakePresentCompletion(out var presR) {
      return CompleteQueuePresent(presR)
    }
    return false
  }

  private func RemMs(deadline int64) int64 {
    let rem = deadline - Stopwatch.GetTimestamp()
    return rem <= 0L ? 0L : Math.Max(1L, (rem * 1000L + Stopwatch.Frequency - 1L) / Stopwatch.Frequency)
  }

  internal prop SubmitWorkerTid int32 { get -> runtime?.Runtime.QueueWorker.SubmitWorkerTid ?? 0 }
  internal prop LastGpuFrameDurationNanos int64 { get -> timestampState?.LastFrameDurationNanos ?? 0L }

  internal func WaitPendingQueueCompletion(timeoutMs int32) bool {
    let deadline = Stopwatch.GetTimestamp() + int64(timeoutMs) * Stopwatch.Frequency / 1000L
    while QueueWorkPending {
      let epoch = queueMailbox?.SignalEpoch ?? 0L
      if PollQueueCompletion() { return true }
      if !QueueWorkPending { return false }
      let ms = RemMs(deadline)
      if ms == 0L { return false }
      if let mb = queueMailbox { mb.WaitForSignalSince(epoch, int32(ms)) } else { Thread.Sleep(1) }
    }
    return false
  }

  internal func CompletePendingQueueWork(timeoutMs int32, waitForGpu bool = false) bool {
    let deadline = Stopwatch.GetTimestamp() + int64(timeoutMs) * Stopwatch.Frequency / 1000L
    while QueueWorkPending {
      let epoch = queueMailbox?.SignalEpoch ?? 0L
      let _ = PollQueueCompletion()
      if !QueueWorkPending { break }
      let ms = RemMs(deadline)
      if ms == 0L { return false }
      if let mb = queueMailbox { mb.WaitForSignalSince(epoch, int32(ms)) } else { Thread.Sleep(1) }
    }
    if waitForGpu && !QueueWorkPending {
      var maxS = 0uL
      for i in 0 ... 2 {
        if let s = frameSlots.Slot(uint32(i)) && s.InFlight && s.GlobalSubmissionSerial > maxS {
          maxS = s.GlobalSubmissionSerial
        }
      }
      let ms = RemMs(deadline)
      if maxS != 0uL && ms > 0L {
        let _ = runtime?.Runtime.WaitGraphicsSubmission(maxS, uint64(ms) * 1000000uL)
      }
    }
    return !QueueWorkPending
  }

  private func CompleteQueueSubmit() {
    if CompleteQueueSubmitCore(false) { TryQueuePresent() }
  }

  private func CompleteQueueSubmitCore(chained bool) bool {
    guard let mb = queueMailbox else {
      queueStage = QueueStageIdle
      ClearActiveFrame()
      return false
    }
    guard let cur = generation, let slot = activeFrameSlot, let _ = runtime else {
      if !chained { mb.ResetSubmitCompletion() }
      queueStage = QueueStageIdle
      frameFailed = true
      ClearActiveFrame()
      return false
    }
    let serial = pendingGlobalSubmissionSerial
    let m = slot.MarkSubmitted(VkConstants.VK_SUCCESS, serial)
    if m != VkConstants.VK_SUCCESS {
      FailQueue(m, VulkanDiagnosticEventIds.Submit, reconcilePresent: chained, presentAttempted: chained)
      return false
    }
    lastFrameSubmitted = !initialImageUploadFrame
    cur.PersistentTarget?.CommitSubmitted()
    cur.ScrollCache?.CommitSubmitted()
    try {
      if !initialImageUploadFrame { layerPool?.MarkSubmitted(serial) }
      if af.ClipMaskPrepared {
        if let r = primitiveRenderer {
          r.MarkClipFrameSubmitted(int32(activeFrameSlotIndex), serial)
          r.MarkPrimitiveFrameSubmitted(serial)
        }
      }
      let activeRender = !initialImageUploadFrame && lastDamageResult != DamageResult.PresentOnly
      if let imgs = imageResources {
        slot.UploadBatch.MarkSubmitted(slot.CommandBuffer, serial, imgs.Generation)
        if activeRender {
          for i in 0 ... sceneCompiler.Frame.CachedImageCount {
            let img = sceneCompiler.Frame.CachedImages[i]
            if img.ImageId.IsValid { imgs.MarkUsed(img.ImageId, imgs.Generation, serial) }
          }
        }
      }
      SubmitDiagnosticTimestamp(slot)
      RecordDiagnosticSubmit(af.SubmitStart)
      if let atlas = textAtlas {
        atlas.MarkSubmitted(slot.CommandBuffer, serial)
        colorGlyphAtlas?.MarkSubmitted(slot.CommandBuffer, serial)
        if activeRender {
          for i in 0 ... sceneCompiler.Frame.CachedTextSegmentCount {
            guard let seg = sceneCompiler.Frame.CachedTextSegments[i].Segment else {
              throw InvalidOperationException("cached text segment is unavailable at submit")
            }
            for r in 0 ... seg.RunCount { atlas.MarkUsed(seg.Runs[r].AtlasId, serial) }
          }
        }
      }
      if !initialImageUploadFrame && af.ImageLayout == VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR {
        presentationRetirement.TryBindPriorSameImageToCompletion(
          cur.Generation, af.ImageIndex, activeFrameSlotIndex, slot.SubmissionSerial)
      }
      if !chained {
        af.PresentStart = DiagnosticTimestamp()
        queueStage = QueueStagePresentPrepare
      }
    } catch (_ Exception) {
      FailQueue(VkConstants.VK_ERROR_UNKNOWN, VulkanDiagnosticEventIds.Submit,
        fatal: true, reconcilePresent: chained, presentAttempted: chained)
      rethrow
    }
    return true
  }

  private func ReplayInitialImageFrame() {
    guard let slot = activeFrameSlot, let mb = queueMailbox else { return }
    let ready = slot.PrepareAcquiredImageReplay()
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, ready)
    if IsPending(ready) {
      runtime?.Runtime.QueueWorker.EnqueueCompletionWait(
        mb, device, slot.GlobalSubmissionSerial, VkFence.Null)
      return
    }
    if ready != VkConstants.VK_SUCCESS {
      FailQueue(ready, VulkanDiagnosticEventIds.PresentWait)
      return
    }
    mb.ResetSubmitCompletion()
    queueStage = QueueStageIdle
    if recreatePending {
      AbandonRecordedFrameForRetry()
      FinishAbortedFrame()
      return
    }
    completedSerial = slot.LastCompletedGlobalSubmissionSerial
    ResolveDiagnosticTimestamp(slot, activeFrameSlotIndex)
    imageResources?.Collect(completedSerial)
    textAtlas?.Collect(completedSerial)
    colorGlyphAtlas?.Collect(completedSerial)
    textScene?.PublishCompletedUploads()
    af.FrameRendered = false
    af.RenderingBegun = false
    frameRenderDeferred = true
    initialImageUploadFrame = false
    forceFullRedraw = true
    BeginCommandBuffer(slot)
    host.Wake()
  }

  private func WaitPresentFence(r VkResult, cur VulkanSwapchainGeneration?, mb VulkanQueueMailbox?) bool {
    if IsPending(r) {
      if let g = cur, let m = mb {
        runtime?.Runtime.QueueWorker.EnqueueCompletionWait(
          m, device, 0uL, g.PendingPresentFence(af.ImageIndex))
      }
      return false
    }
    if r == VkConstants.VK_SUCCESS { return true }
    FailQueue(r, VulkanDiagnosticEventIds.PresentWait)
    return false
  }

  private func TryQueuePresent() {
    if queueMailbox?.CompletionWaitPending == true { return }
    if let mb = queueMailbox && mb.CompletionResult != VkConstants.VK_SUCCESS {
      FailQueue(mb.CompletionResult, VulkanDiagnosticEventIds.PresentWait)
      return
    }
    let unavail = !hidden && !closing && host.IsPresentationUnavailable
    var staleGeom = false
    if !hidden && !closing && !unavail && !initialImageUploadFrame {
      if !host.PrepareFirstPresent() { return }
      if let cur = generation {
        staleGeom = !host.PresentationGeometryMatches(af.WaylandVer, cur.Extent)
      }
      if !staleGeom && !host.IsPresentationFrameReady() { return }
    }
    if hidden || closing || unavail || staleGeom {
      var doneId = 0uL
      let comp = generation?.TryCompletePendingPresent(af.ImageIndex, out doneId) ?? VkConstants.VK_SUCCESS
      if !WaitPresentFence(comp, generation, queueMailbox) { return }
      queueMailbox?.ResetSubmitCompletion()
      queueStage = QueueStageIdle
      if doneId != 0uL { presentationRetirement.CompletePresent(doneId) }
      if unavail || staleGeom {
        recreatePending = true
        forceFullRedraw = true
      }
      FinishAbortedFrame()
      return
    }
    guard let cur = generation, let mb = queueMailbox, let active = runtime else {
      queueStage = QueueStageIdle
      ClearActiveFrame()
      return
    }
    if active.Runtime.DeviceLost || active.Runtime.Terminal {
      FailQueue(VkConstants.VK_ERROR_DEVICE_LOST, VulkanDiagnosticEventIds.PresentWait)
      return
    }
    if initialImageUploadFrame {
      ReplayInitialImageFrame()
      return
    }
    var doneId = 0uL
    try {
      let prep = cur.TryPreparePresent(af.ImageIndex, out af.PresentFence, out doneId)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, prep)
      if !WaitPresentFence(prep, cur, mb) { return }
      if doneId != 0uL { presentationRetirement.CompletePresent(doneId) }
      mb.PreparePresent(cur.Handle, af.ImageIndex, cur.RenderSemaphore(af.ImageIndex),
        af.PresentFence, cur.PresentFenceEnabled)
      mb.PresentComposition = cur.Composition
      mb.PresentCompositionValue = mb.SubmitSignalValue
      mb.PresentCompositionWidth = cur.Extent.width
      mb.PresentCompositionHeight = cur.Extent.height
      mb.PresentCompositionDamage = af.Damage
      mb.PresentCompositionPartial =
        af.Partial && lastDamageResult == DamageResult.Rendered && !af.Damage.IsEmpty
      mb.PresentIncrementalEnabled = deviceFacts.IncrementalPresent && cur.Composition == nil
      if mb.PresentIncrementalEnabled && mb.PresentCompositionPartial {
        PopulatePresentRegions(mb, cur)
      }
    } catch (_ Exception) {
      FailQueue(VkConstants.VK_ERROR_UNKNOWN, VulkanDiagnosticEventIds.PresentWait, fatal: true, reconcilePresent: true)
      rethrow
    }
    if !mb.BeginPresent() {
      frameFailed = true
      FailQueue(VkConstants.VK_ERROR_UNKNOWN, VulkanDiagnosticEventIds.SwapchainPresent, reconcilePresent: true)
      return
    }
    if !active.Runtime.QueueWorker.EnqueuePresent(mb) {
      mb.RetryPresent()
      try { cur.ReconcilePreparedPresent(af.ImageIndex, false) } catch (_ Exception) { }
      af.PresentFence = VkFence.Null
      if !active.Runtime.QueueWorker.NotifyWhenIdle(mb) { host.Wake() }
      return
    }
    queueStage = QueueStagePresent
  }

  private func PopulatePresentRegions(mb VulkanQueueMailbox, cur VulkanSwapchainGeneration) {
    let phys = cur.SwapchainExtent
    let maxW = int32(phys.width)
    let maxH = int32(phys.height)
    if maxW <= 0 || maxH <= 0 {
      mb.PresentRegionCount = 0u
      return
    }
    let cnt = af.DamageRectCount > 0 ? af.DamageRectCount : 1
    var outCount = 0u
    for i in 0 ... cnt {
      let logical = af.DamageRectCount > 0 ? activeDamageRects[i] : af.Damage
      if logical.IsEmpty { continue }
      let tr = VulkanPreTransform.TransformDamage(logical, cur.Extent, cur.PreTransformCode)
      let x0 = Math.Clamp(tr.offset.x, 0, maxW)
      let y0 = Math.Clamp(tr.offset.y, 0, maxH)
      let x1 = Math.Clamp(tr.offset.x + int32(tr.extent.width), x0, maxW)
      let y1 = Math.Clamp(tr.offset.y + int32(tr.extent.height), y0, maxH)
      if x1 <= x0 || y1 <= y0 { continue }
      if outCount < uint32(mb.PresentRegions.Length) {
        mb.PresentRegions[int32(outCount++)] = VkRectLayerKHR{
          offset: VkOffset2D{ x: x0, y: y0 },
          extent: VkExtent2D{ width: uint32(x1 - x0), height: uint32(y1 - y0) },
        }
      }
    }
    if outCount == 1u {
      let r0 = mb.PresentRegions[0]
      if r0.offset.x == 0 && r0.offset.y == 0 && r0.extent.width == phys.width && r0.extent.height == phys.height {
        outCount = 0u
      }
    }
    mb.PresentRegionCount = outCount
  }

  private func CompleteQueuePresent(presR VkResult) bool {
    let ok = IsPresentOk(presR)
    host.FinishNativePresent(ok)
    TraceRecorder?.Instant(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing, TraceContext(), int32(presR),
      source: "present.completion-observed")
    var completed = false
    var acceptedTicks = 0L
    guard let cur = generation else {
      queueStage = QueueStageIdle
      ClearActiveFrame()
      return false
    }
    try {
      RecordDiagnosticResult(VulkanDiagnosticEventIds.SwapchainPresent, presR)
      RecordDiagnosticPresent(af.PresentStart)
      if presR == VkConstants.VK_ERROR_SURFACE_LOST_KHR {
        cur.MarkPresented(af.ImageIndex, presR, 0uL)
        surfaceLost = true
        recreatePending = true
      } else {
        let pId = ok ? presentationRetirement.RecordPresent(cur.Generation, af.ImageIndex) : 0uL
        let mp = cur.MarkPresented(af.ImageIndex, presR, pId)
        let okMp = IsPresentOk(mp)
        if !okMp && mp != VkConstants.VK_ERROR_OUT_OF_DATE_KHR { HandleFrameFailure(mp, VulkanDiagnosticEventIds.SwapchainPresent) }
        completed = ok && okMp
        if completed {
          acceptedTicks = Stopwatch.GetTimestamp()
          if diagnostics != nil && MarkOnce(16u) {
            firstPresTicks = uint64(acceptedTicks)
            let o = diagnostics!!.OriginTicks
            EmitStage(VulkanDiagnosticEventIds.FirstSuccessfulPresent, VulkanDiagnosticCategories.Timing,
              o == 0uL ? firstPresTicks : o, firstPresTicks)
          }
          TraceRecorder?.Instant(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing, TraceContext(), int32(presR),
            source: "present.accepted")
        }
        if pId != 0uL { presentationRetirement.AnchorRetiredGenerations(cur.Generation) }
        if completed && af.SceneVer != 0uL { cur.SetPendingSceneVersion(af.ImageIndex, af.SceneVer) }
        let subopt = presR == VkConstants.VK_SUBOPTIMAL_KHR
        if presR == VkConstants.VK_ERROR_OUT_OF_DATE_KHR || (subopt && !cur.SuboptimalExpected) {
          recreatePending = true
        } else if presR != VkConstants.VK_SUCCESS && !subopt {
          HandleFrameFailure(presR, VulkanDiagnosticEventIds.SwapchainPresent)
        } else { cur.CommitLayout(af.ImageIndex, VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR) }
      }
      if startupState == VulkanWindowStartupState.Ready && (completed || recreatePending) { startupState = VulkanWindowStartupState.None }
      CaptureDiagnosticWsi()
      af.ClipMaskStarted = false
      af.ClipMaskPrepared = false
      if !recoveryPending && (presR == VkConstants.VK_SUCCESS
        || (presR == VkConstants.VK_SUBOPTIMAL_KHR && cur.SuboptimalExpected)) { forceFullRedraw = false }
    } catch (_ Exception) {
      recreatePending = true
      forceFullRedraw = true
      rethrow
    } finally {
      queueStage = QueueStageIdle
      CaptureDiagnosticResources()
      if firstPresTicks != 0uL {
        CaptureDiagnosticLiveMemory(VulkanDiagnosticEventIds.FirstSuccessfulPresent)
        firstPresTicks = 0uL
      }
      CaptureDiagnosticValidationBoundary()
      CloseDiagnosticFrame(completed)
      ClearActiveFrame()
    }
    if completed {
      AdvanceResizeCover()
      if restoreFrames > 0 {
        restoreFrames--
        forceFullRedraw = true
        host.Wake()
      }
      firstPresentPending = false
      initImgWaitStart = 0L
      PresentationAccepted?.Invoke(acceptedTicks)
      runtime?.Runtime.PrimitiveState.PreparePipelinesAfterPresent(
        deviceFacts.DeviceType != VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU, cur.Format)
    }
    return completed
  }

  internal func FrameSlotPending() bool {
    if !OperatingSystem.IsMacOS() || disposed || frameBegun || queueStage != QueueStageIdle {
      return false
    }
    guard let slot = frameSlots.Current, let active = runtime else { return false }
    if !slot.InFlight { return false }
    let serial = slot.GlobalSubmissionSerial
    if active.Runtime.PollGraphicsSubmission(serial) != VkConstants.VK_NOT_READY { return false }
    submissionWake ??= VulkanSubmissionWake(host)
    return active.Runtime.QueueWorker.EnqueueSubmissionWake(submissionWake!!, device, serial)
  }
}

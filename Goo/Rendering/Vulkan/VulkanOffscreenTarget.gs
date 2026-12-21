package Goo

import System
import System.Threading

internal enum VulkanOffscreenState {
  Idle;
  Prepared;
  Recorded;
  Pending;
  Complete;
}

internal unsafe sealed class VulkanOffscreenTarget : IDisposable {
  private const TimestampQueryCount int32 = 4
  private const ReconcileClip uint32 = 1u
  private const ReconcilePrim uint32 = 2u
  private const ReconcileLayer uint32 = 4u

  private let sharedLease VulkanSharedLease
  private let runtime VulkanSharedRuntime
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let validateGraphicsSubmission Action[uint64]
  private let queueMailbox VulkanQueueMailbox
  private let textAtlases VulkanTextAtlasSet?
  private let colorGlyphAtlas VulkanColorGlyphAtlas?
  private let accounting VulkanObjectAccounting?
  private let diagnostics VulkanDiagnostics?
  private var partialRepeat VulkanDamageRegion
  private var retainPreviousFrame bool
  private var timestampEnabled bool
  private let timestampMask uint64
  private let timestampPeriod float32
  private var image VkImage
  private var imageView VkImageView
  private var imageAlloc VulkanMemoryAllocation? = nil
  private var stagingBuf VkBuffer
  private var stagingAlloc VulkanMemoryAllocation? = nil
  private var commandBuffer VkCommandBuffer
  private var commandPool VkCommandPool
  private var timestampPool VkQueryPool
  private var imageLayout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
  private var imageRefsReserved bool
  private var reservedImageIds []ResourceId = Array.Empty[ResourceId]()
  private var reservedTextAtlasIds []ResourceId = Array.Empty[ResourceId]()
  private var reservedImageCount int32
  private var reservedTextCount int32
  private var clipMaskSerial uint64
  private var reconcileMask uint32
  private var readbackRegion VulkanReadbackRegion
  private var lastResult VkResult = VkConstants.VK_SUCCESS
  private var unsafeTeardown bool
  private var deviceIdleConfirmed bool
  private var disposed bool
  private var queuePending bool
  private var primitiveRenderer VulkanPrimitiveRenderer? = nil
  private var layerPool VulkanOffscreenLayerPool? = nil
  private var uploadImageScene VulkanImageScene? = nil
  private var uploadBatch VulkanUploadBatch? = nil
  private var includeUploads bool

  internal prop PendingSubmissionSerial uint64 { get; private set }
  internal prop Extent VkExtent2D { get; private set }
  internal prop StagingByteSize VkDeviceSize { get; private set }
  internal prop ResourceByteSize VkDeviceSize { get; private set }
  internal prop ReadbackByteSize VkDeviceSize { get; private set }
  internal prop TargetFormat VkFormat { get; private set }
  internal prop LayerResolutionShift int32 { get -> layerPool?.LayerResolutionShift ?? 0 }
  internal prop ResourceGeneration uint64 { get; private set }
  internal prop State VulkanOffscreenState { get; private set }
  internal prop SubmissionPendingReconcile bool { get -> queuePending }
  internal prop SubmissionReadyForReconcile bool {
    get -> queuePending && queueMailbox.Phase == VulkanQueueMailboxPhase.SubmitComplete
  }
  internal prop DeviceLossDetected bool {
    get -> lastResult == VkConstants.VK_ERROR_DEVICE_LOST
      || runtime.MemoryAllocator.LastResult == VkConstants.VK_ERROR_DEVICE_LOST
  }
  internal prop GpuTimingAvailable bool { get; private set }
  internal prop GpuSceneReplayNanoseconds uint64 { get; private set }
  internal prop GpuCopyNanoseconds uint64 { get; private set }
  internal prop MemoryOwnerId uint64 { get; private set }
  internal func SnapshotMemory() VulkanOwnerMemorySnapshot ->
    runtime.MemoryAllocator.SnapshotOwnerMemory(MemoryOwnerId)

  internal prop ReadbackPointer *void {
    get {
      EnsureOpen()
      vkCheck(State == VulkanOffscreenState.Complete, "Vulkan offscreen readback is not complete")
      guard let alloc = stagingAlloc else {
        throw InvalidOperationException("Staging allocation is unavailable")
      }
      vkCheck(alloc.mapped != nil, "Staging allocation is not mapped")
      return alloc.mapped
    }
  }

  internal func EnableResourceUploads(imageScene VulkanImageScene? = nil) {
    includeUploads = true
    uploadImageScene = imageScene
    uploadBatch ??= VulkanUploadBatch(runtime.ImageResources)
  }

  shared {
    private func ResolvePlan(extent VkExtent2D, reqStaging VkDeviceSize, param string)
      (VulkanReadbackPlan, VkDeviceSize) {
      let full = VulkanReadbackPlan.Full(extent)
      let sel = reqStaging == 0uL ? full.ByteSize : reqStaging
      vkRange(sel != 0uL && sel <= full.ByteSize && sel <= uint64(Int32.MaxValue), param)
      if full.ImageByteSize > uint64.MaxValue - sel {
        throw OverflowException("Offscreen resource byte size overflow")
      }
      return (full, VkDeviceSize(sel))
    }
  }

  internal init(
    targetExtent VkExtent2D, nativeStagingByteSize VkDeviceSize, colorFormat VkFormat,
    nativeTextAtlases VulkanTextAtlasSet?, nativeObjectAccounting VulkanObjectAccounting?,
    nativeDiagnostics VulkanDiagnostics?, nativeTimestampState VulkanDiagnosticTimestampState?,
    nativeQueueMailbox VulkanQueueMailbox, nativeSharedLease VulkanSharedLease,
    nativeColorGlyphAtlas VulkanColorGlyphAtlas? = nil) {
    ArgumentNullException.ThrowIfNull(nativeSharedLease, "nativeSharedLease")
    ArgumentNullException.ThrowIfNull(nativeQueueMailbox, "nativeQueueMailbox")
    let owner = nativeSharedLease.Runtime
    vkArg(owner.Device != VkDevice.Null && owner.GraphicsQueue != VkQueue.Null, "Invalid Vulkan device/queue")
    vkRange(targetExtent.width != 0u && targetExtent.height != 0u, "targetExtent")
    vkArg(colorFormat == VkConstants.VK_FORMAT_R8G8B8A8_UNORM, "VK_FORMAT_R8G8B8A8_UNORM required")
    vkRange(owner.MaxStorageBufferRange != 0uL && owner.Generation != 0uL
      && owner.ImageResources.Generation == owner.Generation
      && owner.PrimitiveState.Generation == owner.Generation, "nativeSharedLease")
    let (full, sel) = ResolvePlan(targetExtent, nativeStagingByteSize, "nativeStagingByteSize")
    sharedLease = nativeSharedLease
    runtime = owner
    device = owner.Device
    dispatch = owner.Dispatch
    validateGraphicsSubmission = (serial uint64) -> ValidateGraphicsSubmission(serial)
    queueMailbox = nativeQueueMailbox
    Extent = targetExtent
    StagingByteSize = sel
    ResourceByteSize = VkDeviceSize(full.ImageByteSize + sel)
    TargetFormat = colorFormat
    textAtlases = nativeTextAtlases
    colorGlyphAtlas = nativeColorGlyphAtlas
    ResourceGeneration = owner.Generation
    accounting = nativeObjectAccounting
    diagnostics = nativeDiagnostics
    MemoryOwnerId = VulkanMemoryAllocator.NextOwnerId()
    if let ts = nativeTimestampState && ts.TimestampQueriesSupported
      && ts.TimestampValidBits > 0u && ts.TimestampValidBits <= 64u && ts.TimestampPeriod > 0.0F
      && dispatch.vkCreateQueryPool != nil && dispatch.vkDestroyQueryPool != nil
      && dispatch.vkGetQueryPoolResults != nil && dispatch.vkCmdResetQueryPool != nil
      && dispatch.vkCmdWriteTimestamp2 != nil {
      timestampEnabled = true
      timestampMask = VulkanTimestamp.BuildMask(ts.TimestampValidBits)
      timestampPeriod = ts.TimestampPeriod
    }
    State = VulkanOffscreenState.Idle
    readbackRegion = full.Region
    ReadbackByteSize = StagingByteSize
    try {
      let buffers *VkCommandBuffer = stackalloc[1]VkCommandBuffer
      let cmd = VulkanCommandFactory.CreatePoolAndAllocate(device, dispatch, accounting,
        owner.GraphicsFamilyIndex, uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
        VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY, 1u, buffers)
      commandPool = cmd.Pool
      commandBuffer = buffers[0]
      CreateImageResources()
      CreateStagingResources()
      primitiveRenderer = VulkanPrimitiveRenderer(device, dispatch, TargetFormat, 64,
        owner.ImageResources, ResourceGeneration, owner.MaxStorageBufferRange, owner.PrimitiveState,
        1, textAtlases, accounting, owner.MemoryAllocator, MemoryOwnerId)
      layerPool = VulkanOffscreenLayerPool(device, dispatch, owner.MemoryAllocator,
        owner.ImageResources.DescriptorSetLayout, owner.PrimitiveState.BackdropMipSampledDescriptorSetLayout,
        owner.PrimitiveState.BackdropMipStorageDescriptorSetLayout, TargetFormat, accounting,
        owner.ResourcePolicy.OffscreenLayerInitialCapacity, owner.Facts.MaxImageDimension2D,
        nil, MemoryOwnerId)
      primitiveRenderer!!.SetLayerPool(layerPool)
      CreateTimestampQueryPool()
    } catch (_ Exception) {
      CleanupFailed()
      rethrow
    }
  }

  internal func EnsureExtent(targetExtent VkExtent2D, requiredStagingBytes VkDeviceSize = 0uL) {
    EnsureOpen()
    vkCheck(!queuePending && (State == VulkanOffscreenState.Idle || State == VulkanOffscreenState.Complete),
      "Vulkan offscreen target cannot resize while active")
    let (full, sel) = ResolvePlan(targetExtent, requiredStagingBytes, "requiredStagingBytes")
    let imgChanged = targetExtent.width != Extent.width || targetExtent.height != Extent.height
    let growStaging = sel > StagingByteSize
    if !imgChanged && !growStaging {
      readbackRegion = full.Region
      ReadbackByteSize = sel
      return
    }
    try {
      if !deviceIdleConfirmed { runtime.EnsureMacCommandBuffersRetired(clipMaskSerial) }
      if imgChanged {
        vkDestroyImageBundle(device, dispatch, runtime.MemoryAllocator, accounting,
          ref imageView, ref image, ref imageAlloc, false)
        Extent = targetExtent
        imageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
        CreateImageResources()
      }
      if growStaging {
        VulkanBufferFactory.Destroy(
          device, dispatch, runtime.MemoryAllocator, accounting, ref stagingBuf, ref stagingAlloc)
        StagingByteSize = sel
        CreateStagingResources()
      }
      ResourceByteSize = VkDeviceSize(full.ImageByteSize + StagingByteSize)
      readbackRegion = full.Region
      ReadbackByteSize = sel
      State = VulkanOffscreenState.Idle
    } catch (_ Exception) {
      CleanupFailed()
      rethrow
    }
  }

  private func CleanupFailed() ->
    vkIgnore(() -> { if unsafeTeardown || DeviceLossDetected { AbandonAfterDeviceLoss() } else { Dispose() } })

  internal func ReserveImageReferences(frame SceneFrame) {
    EnsureOpen()
    vkCheck(State == VulkanOffscreenState.Prepared, "Image references require prepared work")
    ArgumentNullException.ThrowIfNull(frame, "frame")
    if imageRefsReserved { return }
    if reservedImageIds.Length < frame.CachedImageCount { reservedImageIds = [frame.CachedImageCount]ResourceId }
    for i in 0 ... frame.CachedImageCount { reservedImageIds[i] = frame.CachedImages[i].ImageId }
    var textCount = 0
    for segIdx in 0 ... frame.CachedTextSegmentCount {
      guard let seg = frame.CachedTextSegments[segIdx].Segment else {
        throw InvalidOperationException("cached text segment unavailable")
      }
      let needed = textCount + seg.RunCount
      if reservedTextAtlasIds.Length < needed {
        reservedTextAtlasIds = GrowArray(reservedTextAtlasIds, textCount, needed, 8)
      }
      for ri in 0 ... seg.RunCount { reservedTextAtlasIds[textCount++] = seg.Runs[ri].AtlasId }
    }
    var reserved = 0
    try {
      while reserved < frame.CachedImageCount {
        let id = reservedImageIds[reserved]
        if id.IsValid { runtime.ImageResources.ReserveRecording(id, ResourceGeneration) }
        reserved++
      }
    } catch (_ Exception) {
      for i in 0 ... reserved {
        let id = reservedImageIds[i]
        if id.IsValid { vkIgnore(() -> runtime.ImageResources.ReleaseRecording(id, ResourceGeneration)) }
      }
      rethrow
    }
    reservedImageCount = frame.CachedImageCount
    reservedTextCount = textCount
    imageRefsReserved = true
  }

  internal func PrepareSubmit() VkResult -> PrepareSubmit(VulkanReadbackPlan.Full(Extent).Region)

  internal func PrepareSubmit(requestedRegion VulkanReadbackRegion) VkResult {
    EnsureOpen()
    let plan = VulkanReadbackPlan.Create(requestedRegion, Extent)
    vkRange(plan.ByteSize <= StagingByteSize, "requestedRegion")
    vkCheck(includeUploads || textAtlases?.HasUnsubmittedUpload != true, "Resident glyph uploads required")
    if State == VulkanOffscreenState.Pending {
      lastResult = VkConstants.VK_NOT_READY
      return VkConstants.VK_NOT_READY
    }
    vkCheck(State == VulkanOffscreenState.Idle || State == VulkanOffscreenState.Complete,
      "Vulkan offscreen target has prepared work")
    let cmdRes = dispatch.vkResetCommandBuffer(commandBuffer, VkCommandBufferResetFlags(0u))
    NoteResult(cmdRes)
    if cmdRes != VkConstants.VK_SUCCESS { return cmdRes }
    let compRes = runtime.GetCompletedGraphicsSubmissionSerial(out var completed)
    NoteResult(compRes)
    if compRes != VkConstants.VK_SUCCESS { return compRes }
    readbackRegion = requestedRegion
    ReadbackByteSize = plan.ByteSize
    ClearGpuTiming()
    primitiveRenderer?.Collect(completed)
    layerPool?.Collect(completed)
    reconcileMask = 0u
    State = VulkanOffscreenState.Prepared
    return VkConstants.VK_SUCCESS
  }

  internal func SetPartialRepeat(damage VulkanDamageRegion, retainPrevious bool = false) {
    partialRepeat = damage
    retainPreviousFrame = retainPrevious
  }

  private func RecordRenderPass(
    renderer VulkanPrimitiveRenderer, frame SceneFrame, clearColor VkClearColorValue,
    area VkRect2D, damage VulkanDamageRegion, partial bool, ref active bool) {
    renderer.ConfigureLayerFrame(commandBuffer, image, imageView, Extent, clipMaskSerial)
    if !partial { renderer.ClearTimestampRecording() }
    let _ = partial
      ? renderer.RecordPreRootLayers(commandBuffer, frame, Extent, damage, true)
      : renderer.RecordPreRootLayers(commandBuffer, frame, Extent)
    var att = VkRenderingAttachmentInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO,
      imageView: imageView, imageLayout: VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      resolveMode: VkConstants.VK_RESOLVE_MODE_NONE, loadOp: VkConstants.VK_ATTACHMENT_LOAD_OP_CLEAR,
      storeOp: VkConstants.VK_ATTACHMENT_STORE_OP_STORE, clearValue: VkClearValue{ color: clearColor },
    }
    var rendering = VkRenderingInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_INFO,
      renderArea: area, layerCount: 1u, colorAttachmentCount: 1u, pColorAttachments: &att,
    }
    dispatch.vkCmdBeginRendering(commandBuffer, &rendering)
    active = true
    if partial { renderer.RecordInsideRendering(commandBuffer, frame, Extent, damage, true) }
    else { renderer.RecordInsideRendering(commandBuffer, frame, Extent) }
  }

  internal func RecordScene(
    frame SceneFrame, clearColor VkClearColorValue, textScaleX float32, textScaleY float32) {
    EnsureOpen()
    vkCheck(State == VulkanOffscreenState.Prepared, "PrepareSubmit must precede RecordScene")
    ArgumentNullException.ThrowIfNull(frame, "frame")
    vkCheck(frame.ActiveChunk < 0, "Recording requires a closed scene frame")
    let prevLayout = imageLayout
    var active = false
    try {
      ReserveImageReferences(frame)
      let renderer = RequireRenderer()
      renderer.PrepareClipMasks(frame, Extent, 0, clipMaskSerial)
      renderer.SetPrimitiveFrameSlot(0)
      renderer.PreparePrimitiveFrame(frame, Extent, textScaleX, textScaleY, clipMaskSerial)
      BeginRecord()
      if includeUploads {
        if let batch = uploadBatch {
          uploadImageScene?.StageUploads(batch)
          let _ = batch.Record(commandBuffer, ResourceGeneration, out _, out _)
        }
        textAtlases?.RecordUploads(commandBuffer, out _, out _)
        colorGlyphAtlas?.RecordUploads(commandBuffer)
      }
      renderer.RecordPrimitiveFrameUpload(commandBuffer)
      if !retainPreviousFrame || partialRepeat.IsEmpty {
        RecordRenderPass(renderer, frame, clearColor, VkRect2D{ extent: Extent },
          VulkanDamageRegion{}, false, ref active)
      }
      if !partialRepeat.IsEmpty {
        if active { dispatch.vkCmdEndRendering(commandBuffer) }
        active = false
        let area = VkRect2D{
          offset: VkOffset2D{ x: partialRepeat.X, y: partialRepeat.Y },
          extent: VkExtent2D{ width: uint32(partialRepeat.Width), height: uint32(partialRepeat.Height) },
        }
        RecordRenderPass(renderer, frame, clearColor, area, partialRepeat, true, ref active)
      }
      renderer.ClearTimestampRecording()
      dispatch.vkCmdEndRendering(commandBuffer)
      active = false
      WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, 1u)
      FinishRecord()
      let endRes = dispatch.vkEndCommandBuffer(commandBuffer)
      NoteResult(endRes)
      if endRes != VkConstants.VK_SUCCESS { throw InvalidOperationException("vkEndCommandBuffer failed: $endRes") }
      State = VulkanOffscreenState.Recorded
    } catch (_ Exception) {
      if active { try { dispatch.vkCmdEndRendering(commandBuffer) } catch (_ Exception) { } }
      ResetCmdOrThrow("while aborting offscreen record")
      imageLayout = prevLayout
      AbortActiveWork(true, true)
      rethrow
    }
  }

  private func RequireRenderer() VulkanPrimitiveRenderer {
    guard let r = primitiveRenderer else { throw InvalidOperationException("Primitive renderer unavailable") }
    return r
  }

  private func ResetCmdOrThrow(context string) {
    let r = dispatch.vkResetCommandBuffer(commandBuffer, VkCommandBufferResetFlags(0u))
    NoteResult(r)
    if r != VkConstants.VK_SUCCESS { throw InvalidOperationException("vkResetCommandBuffer failed $context: $r") }
  }

  private func AbortActiveWork(ignoreRendererErrors bool, abortUploads bool) {
    if let r = primitiveRenderer { vkTry(ignoreRendererErrors, () -> r.Abort(0)) }
    layerPool?.Abort()
    if abortUploads && includeUploads {
      uploadBatch?.Abort()
      textAtlases?.AbortUploads(commandBuffer)
      colorGlyphAtlas?.AbortUploads()
    }
    ReleaseReservedImageRefs()
    reconcileMask = 0u
    State = VulkanOffscreenState.Idle
  }

  internal func Submit() VkResult {
    EnsureOpen()
    vkCheck(State == VulkanOffscreenState.Recorded, "Offscreen commands are not recorded")
    let primFlush = RequireRenderer().FlushPrimitiveFrameBeforeSubmit()
    if primFlush != VkConstants.VK_SUCCESS {
      NoteResult(primFlush)
      if primFlush == VkConstants.VK_ERROR_DEVICE_LOST { runtime.MarkDeviceLost() }
      return primFlush
    }
    if includeUploads {
      if let r = uploadBatch?.FlushBeforeSubmit() && r != VkConstants.VK_SUCCESS { return r }
      if let r = textAtlases?.FlushBeforeSubmit() && r != VkConstants.VK_SUCCESS { return r }
      if let r = colorGlyphAtlas?.FlushBeforeSubmit() && r != VkConstants.VK_SUCCESS { return r }
    }
    queueMailbox.PrepareSubmit(commandBuffer, VkSemaphore.Null, VkSemaphore.Null)
    runtime.ImageResources.AppendExternalWaits(queueMailbox, commandBuffer)
    if !queueMailbox.BeginSubmit() { return VkConstants.VK_NOT_READY }
    if !runtime.EnqueueGraphicsSubmission(queueMailbox, validateGraphicsSubmission) {
      queueMailbox.CancelSubmit()
      try { AbortPrepared() } catch (_ Exception) { }
      return VkConstants.VK_NOT_READY
    }
    queuePending = true
    deviceIdleConfirmed = false
    return VkConstants.VK_SUCCESS
  }

  private func ValidateGraphicsSubmission(serial uint64) {
    vkRange(serial != 0uL && serial > clipMaskSerial, "serial")
    let renderer = RequireRenderer()
    if includeUploads { uploadBatch?.ValidateSubmission(commandBuffer, serial, ResourceGeneration) }
    renderer.ValidateClipFrameSubmission(0, serial)
    PendingSubmissionSerial = serial
    runtime.ImageResources.AcceptExternalAcquires(commandBuffer, serial)
  }

  internal func MarkSubmitted(result VkResult, submissionSerial uint64) VkResult {
    EnsureOpen()
    vkCheck(State == VulkanOffscreenState.Recorded, "Offscreen commands are not ready for submission")
    vkRange(submissionSerial != 0uL && submissionSerial > clipMaskSerial, "submissionSerial")
    NoteResult(result)
    if result == VkConstants.VK_SUCCESS {
      imageLayout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
      clipMaskSerial = submissionSerial
      State = VulkanOffscreenState.Pending
      reconcileMask = (primitiveRenderer != nil ? ReconcileClip | ReconcilePrim : 0u)
        | (layerPool != nil ? ReconcileLayer : 0u)
      ReconcileUploads(submissionSerial)
      MarkSubmittedResourceUses(submissionSerial)
      let renderer = RequireRenderer()
      try {
        renderer.MarkSubmitted(0, submissionSerial)
        reconcileMask &= ~ReconcileClip
        renderer.MarkPrimitiveFrameSubmitted(submissionSerial)
        reconcileMask &= ~ReconcilePrim
      } catch (_ Exception) { return result }
      vkIgnore(() -> {
        layerPool?.MarkSubmitted(submissionSerial)
        reconcileMask &= ~ReconcileLayer
      })
      return result
    }
    if result == VkConstants.VK_ERROR_DEVICE_LOST {
      runtime.MarkDeviceLost()
      vkIgnore(() -> AbandonAfterDeviceLoss())
      return result
    }
    let resetRes = dispatch.vkResetCommandBuffer(commandBuffer, VkCommandBufferResetFlags(0u))
    NoteResult(resetRes)
    ReleaseReservedImageRefs()
    if resetRes != VkConstants.VK_SUCCESS {
      if resetRes == VkConstants.VK_ERROR_DEVICE_LOST || DeviceLossDetected {
        vkIgnore(() -> AbandonAfterDeviceLoss())
      } else { AbortActiveWork(false, false) }
      throw InvalidOperationException("vkResetCommandBuffer failed after submit failure: $resetRes")
    }
    AbortActiveWork(true, false)
    return result
  }

  internal func AbortPrepared() {
    EnsureOpen()
    if queuePending {
      vkCheck(queueMailbox.CancelSubmit(), "Offscreen submit is already running")
      queuePending = false
    }
    vkCheck(State != VulkanOffscreenState.Pending, "Submitted offscreen work cannot be aborted")
    if State == VulkanOffscreenState.Idle || State == VulkanOffscreenState.Complete { return }
    ResetCmdOrThrow("while aborting offscreen work")
    AbortActiveWork(false, true)
  }

  internal func PollCompletion() VkResult {
    EnsureOpen()
    if queuePending {
      if !queueMailbox.TakeSubmitCompletion(out var submitRes) { return VkConstants.VK_NOT_READY }
      queuePending = false
      if submitRes == VkConstants.VK_ERROR_DEVICE_LOST { runtime.MarkDeviceLost() }
      var marked = VkConstants.VK_NOT_READY
      try { marked = MarkSubmitted(submitRes, PendingSubmissionSerial) }
      finally { queueMailbox.ResetSubmitCompletion() }
      if marked != VkConstants.VK_SUCCESS { return marked }
    }
    if State == VulkanOffscreenState.Complete {
      lastResult = VkConstants.VK_SUCCESS
      return VkConstants.VK_SUCCESS
    }
    if State != VulkanOffscreenState.Pending {
      lastResult = VkConstants.VK_NOT_READY
      return VkConstants.VK_NOT_READY
    }
    let qRes = runtime.GetCompletedGraphicsSubmissionSerial(out var completed)
    let status = qRes != VkConstants.VK_SUCCESS ? qRes
      : (completed < clipMaskSerial ? VkConstants.VK_NOT_READY : VkConstants.VK_SUCCESS)
    NoteResult(status)
    if status != VkConstants.VK_SUCCESS {
      if status != VkConstants.VK_NOT_READY { unsafeTeardown = true }
      return status
    }
    guard let alloc = stagingAlloc else {
      throw InvalidOperationException("Staging allocation is unavailable")
    }
    let invRes = runtime.MemoryAllocator.InvalidateAfterFence(alloc, 0uL, ReadbackByteSize)
    NoteResult(invRes)
    if invRes != VkConstants.VK_SUCCESS { return invRes }
    ResolveGpuTiming()
    ReconcileSubmittedBookkeeping()
    primitiveRenderer?.Collect(completed)
    layerPool?.Collect(completed)
    runtime.ImageResources.Collect(completed)
    textAtlases?.Collect(completed)
    colorGlyphAtlas?.Collect(completed)
    State = VulkanOffscreenState.Complete
    diagnostics?.AddCounter(VulkanCounterId.ReadbackCount)
    return VkConstants.VK_SUCCESS
  }

  private func ReconcileSubmittedBookkeeping() {
    ReconcileUploads(clipMaskSerial)
    if (reconcileMask & (ReconcileClip | ReconcilePrim)) != 0u {
      let renderer = RequireRenderer()
      if (reconcileMask & ReconcileClip) != 0u {
        renderer.ReconcileClipFrameSubmitted(0, clipMaskSerial)
        reconcileMask &= ~ReconcileClip
      }
      if (reconcileMask & ReconcilePrim) != 0u {
        renderer.ReconcilePrimitiveFrameSubmitted(clipMaskSerial)
        reconcileMask &= ~ReconcilePrim
      }
    }
    ReleaseReservedImageRefs()
    if (reconcileMask & ReconcileLayer) != 0u {
      guard let pool = layerPool else { throw InvalidOperationException("Layer pool unavailable") }
      pool.MarkSubmitted(clipMaskSerial)
      reconcileMask &= ~ReconcileLayer
    }
  }

  private func ReconcileUploads(serial uint64) {
    if !includeUploads { return }
    uploadBatch?.MarkSubmitted(commandBuffer, serial, ResourceGeneration)
    textAtlases?.MarkSubmitted(commandBuffer, serial)
    colorGlyphAtlas?.MarkSubmitted(commandBuffer, serial)
  }

  internal func ConfirmDeviceIdleForTeardown() {
    if disposed { return }
    if State == VulkanOffscreenState.Pending {
      ReconcileSubmittedBookkeeping()
      State = VulkanOffscreenState.Complete
    }
    unsafeTeardown = false
    deviceIdleConfirmed = true
  }

  internal func AbandonAfterDeviceLoss() -> DisposeCore(true)

  private func CheckSafeTeardown() ->
    vkCheck(!unsafeTeardown, "Unsafe teardown after failed completion: $lastResult")

  private func RequireWait(r VkResult, msg string) {
    NoteResult(r)
    if r != VkConstants.VK_SUCCESS {
      unsafeTeardown = true
      throw InvalidOperationException("$msg: $r")
    }
  }

  public func Dispose() {
    if disposed { return }
    CheckSafeTeardown()
    while queuePending {
      let comp = PollCompletion()
      if comp == VkConstants.VK_NOT_READY { Thread.Yield() }
      else { vkCheck(comp == VkConstants.VK_SUCCESS, "Offscreen queue completion failed: $comp") }
    }
    if State == VulkanOffscreenState.Pending {
      RequireWait(runtime.WaitGraphicsSubmission(clipMaskSerial, VkConstants.VK_WHOLE_SIZE),
        "Timeline wait failed for offscreen submission")
      let comp = PollCompletion()
      vkCheck(comp == VkConstants.VK_SUCCESS, "Offscreen readback completion failed: $comp")
    }
    if State == VulkanOffscreenState.Prepared || State == VulkanOffscreenState.Recorded { AbortPrepared() }
    vkIgnore(() -> uploadBatch?.Abort())
    CheckSafeTeardown()
    if clipMaskSerial != 0uL && !deviceIdleConfirmed {
      RequireWait(runtime.WaitDeviceIdleResult(), "Device idle wait failed for offscreen teardown")
      deviceIdleConfirmed = true
    }
    DisposeCore(false)
  }

  private func DisposeCore(ignoreErrors bool) {
    if disposed { return }
    if ignoreErrors { uploadBatch?.AbandonAfterDeviceLoss() }
    ReleaseReservedImageRefs()
    VulkanImageFactory.DestroyQueryPool(device, dispatch, ref timestampPool, accounting, ignoreErrors)
    timestampEnabled = false
    ClearGpuTiming()
    if let renderer = primitiveRenderer {
      primitiveRenderer = nil
      vkTry(ignoreErrors, () -> {
        if ignoreErrors { renderer.DisposeAfterDeviceLoss() }
        else {
          renderer.Collect(clipMaskSerial)
          renderer.Dispose()
        }
      })
    }
    if let pool = layerPool {
      layerPool = nil
      vkTry(ignoreErrors, () -> { if ignoreErrors { pool.AbandonAfterDeviceLoss() } else { pool.Dispose() } })
    }
    VulkanBufferFactory.Destroy(
      device, dispatch, runtime.MemoryAllocator, accounting, ref stagingBuf, ref stagingAlloc)
    vkDestroyImageBundle(device, dispatch, runtime.MemoryAllocator, accounting,
      ref imageView, ref image, ref imageAlloc, ignoreErrors)
    if commandBuffer != VkCommandBuffer.Null {
      var stale = commandBuffer
      commandBuffer = VkCommandBuffer.Null
      if commandPool != VkCommandPool.Null {
        vkTry(ignoreErrors, () -> dispatch.vkFreeCommandBuffers(device, commandPool, 1u, &stale))
      }
      VulkanImageFactory.ReleaseAccounting(accounting, 1, ignoreErrors)
    }
    if commandPool != VkCommandPool.Null {
      let stale = commandPool
      commandPool = VkCommandPool.Null
      vkTry(ignoreErrors, () -> dispatch.vkDestroyCommandPool(device, stale, nil))
      VulkanImageFactory.ReleaseAccounting(accounting, 1, ignoreErrors)
    }
    if ignoreErrors {
      State = VulkanOffscreenState.Complete
      reconcileMask = 0u
      unsafeTeardown = false
    }
    reservedImageIds = Array.Empty[ResourceId]()
    reservedTextAtlasIds = Array.Empty[ResourceId]()
    disposed = true
  }

  private func BeginRecord() {
    vkCheck(State == VulkanOffscreenState.Prepared, "Offscreen recording is not prepared")
    var beginInfo = VkCommandBufferBeginInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
      flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
    }
    let beginRes = dispatch.vkBeginCommandBuffer(commandBuffer, &beginInfo)
    NoteResult(beginRes)
    if beginRes != VkConstants.VK_SUCCESS { throw InvalidOperationException("vkBeginCommandBuffer failed: $beginRes") }
    if timestampEnabled {
      dispatch.vkCmdResetQueryPool(commandBuffer, timestampPool, 0u, uint32(TimestampQueryCount))
      WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0u)
    }
    let (srcStage, srcAccess) = if imageLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED {
      (VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE)
    } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
      (VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT, VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT)
    } else { throw InvalidOperationException("Unsupported offscreen image layout") }
    VulkanTransitions.RecordImage(commandBuffer, dispatch.vkCmdPipelineBarrier2, image,
      VulkanTransitions.ColorSubresourceRange(), imageLayout,
      VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, srcStage, srcAccess,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT)
  }

  private func FinishRecord() {
    let xSrc = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
    VulkanTransitions.RecordImage(commandBuffer, dispatch.vkCmdPipelineBarrier2, image,
      VulkanTransitions.ColorSubresourceRange(), VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      xSrc, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT, VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT)
    WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, 2u)
    var copyRegion = VkBufferImageCopy{
      imageSubresource: VkImageSubresourceLayers{
        aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
      },
      imageOffset: VkOffset3D{ x: int32(readbackRegion.X), y: int32(readbackRegion.Y) },
      imageExtent: VkExtent3D{ width: readbackRegion.Width, height: readbackRegion.Height, depth: 1u },
    }
    dispatch.vkCmdCopyImageToBuffer(commandBuffer, image, xSrc, stagingBuf, 1u, &copyRegion)
    VulkanTransitions.RecordBuffer(commandBuffer, dispatch.vkCmdPipelineBarrier2, stagingBuf,
      0uL, ReadbackByteSize, VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT, VkConstants.VK_PIPELINE_STAGE_2_HOST_BIT,
      VkConstants.VK_ACCESS_2_HOST_READ_BIT)
    WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, 3u)
  }

  private func ClearGpuTiming() {
    GpuTimingAvailable = false
    GpuSceneReplayNanoseconds = 0uL
    GpuCopyNanoseconds = 0uL
  }

  private func ResolveGpuTiming() {
    ClearGpuTiming()
    if !timestampEnabled || timestampPool == VkQueryPool.Null { return }
    let vals *uint64 = stackalloc[TimestampQueryCount]uint64
    let res = dispatch.vkGetQueryPoolResults(device, timestampPool, 0u, uint32(TimestampQueryCount),
      nuint(TimestampQueryCount * 8), *void(vals), VkDeviceSize(8),
      VkQueryResultFlags(uint32(VkConstants.VK_QUERY_RESULT_64_BIT)))
    if res != VkConstants.VK_SUCCESS { return }
    GpuSceneReplayNanoseconds = VulkanTimestamp.Nanoseconds(
      VulkanTimestamp.ElapsedTicks(vals[0], vals[1], timestampMask), timestampPeriod)
    GpuCopyNanoseconds = VulkanTimestamp.Nanoseconds(
      VulkanTimestamp.ElapsedTicks(vals[2], vals[3], timestampMask), timestampPeriod)
    GpuTimingAvailable = true
  }

  private func WriteTimestamp(stage VkPipelineStageFlags2, query uint32) {
    if timestampEnabled && timestampPool != VkQueryPool.Null {
      dispatch.vkCmdWriteTimestamp2(commandBuffer, stage, timestampPool, query)
    }
  }

  private func ReleaseReservedImageRefs() {
    if !imageRefsReserved { return }
    let n = reservedImageCount
    reservedImageCount = 0
    reservedTextCount = 0
    imageRefsReserved = false
    for i in 0 ... n {
      let id = reservedImageIds[i]
      if id.IsValid { try { runtime.ImageResources.ReleaseRecording(id, ResourceGeneration) } catch (_ Exception) { } }
    }
  }

  private func MarkSubmittedResourceUses(serial uint64) {
    if !imageRefsReserved { return }
    for i in 0 ... reservedImageCount {
      let id = reservedImageIds[i]
      if id.IsValid { runtime.ImageResources.MarkUsed(id, ResourceGeneration, serial) }
    }
    if let atlases = textAtlases {
      for i in 0 ... reservedTextCount {
        let id = reservedTextAtlasIds[i]
        if id.IsValid { atlases.MarkUsed(id, serial) }
      }
    }
    reservedImageCount = 0
    reservedTextCount = 0
    imageRefsReserved = false
  }

  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanOffscreenTarget")

  private func NoteResult(r VkResult) {
    lastResult = r
    if r != VkConstants.VK_SUCCESS && r != VkConstants.VK_NOT_READY && r != VkConstants.VK_TIMEOUT {
      if let d = diagnostics { try { d.RecordResult(VulkanDiagnosticEventIds.VulkanResult, int32(r)) } catch (_ Exception) { } }
    }
    if r == VkConstants.VK_ERROR_DEVICE_LOST { unsafeTeardown = true }
  }

  private func CreateImageResources() {
    try {
      let usage = uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)
      let c = VulkanImageFactory.Create2D(device, dispatch, runtime.MemoryAllocator, accounting,
        Extent, TargetFormat, usage, uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.LayerTarget, ownerId: MemoryOwnerId)
      image = c.Image
      imageView = c.ImageView
      imageAlloc = c.Allocation
    } catch (error Exception) {
      throw InvalidOperationException(
        "Readback image allocation failed (${runtime.MemoryAllocator.LastResult}): ${error.Message}", error)
    }
  }

  private func CreateStagingResources() {
    let c = VulkanBufferFactory.CreateMapped(device, dispatch, runtime.MemoryAllocator, accounting,
      StagingByteSize, uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_DST_BIT),
      VulkanMemoryPolicy.HostVisibleCoherentCached, VulkanMemoryOwnerKind.Staging, MemoryOwnerId)
    stagingBuf = c.Buffer
    stagingAlloc = c.Allocation
  }

  private func CreateTimestampQueryPool() {
    if !timestampEnabled { return }
    var info = VkQueryPoolCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
      queryType: VkConstants.VK_QUERY_TYPE_TIMESTAMP, queryCount: uint32(TimestampQueryCount),
    }
    var created VkQueryPool
    let r = dispatch.vkCreateQueryPool(device, &info, nil, &created)
    timestampPool = created
    if r == VkConstants.VK_ERROR_DEVICE_LOST {
      NoteResult(r)
      throw InvalidOperationException("vkCreateQueryPool failed: $r")
    }
    if r != VkConstants.VK_SUCCESS || timestampPool == VkQueryPool.Null {
      timestampPool = VkQueryPool.Null
      timestampEnabled = false
      return
    }
    try { accounting?.Allocate() } catch (_ Exception) {
      dispatch.vkDestroyQueryPool(device, timestampPool, nil)
      timestampPool = VkQueryPool.Null
      timestampEnabled = false
    }
  }
}

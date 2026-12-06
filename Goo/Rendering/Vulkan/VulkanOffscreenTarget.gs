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
  private const MaxClipDepth int32 = 64
  private const ClipFrameSlot int32 = 0
  private const TimestampQueryCount int32 = 4

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let sharedLease VulkanSharedLease
  private let validateGraphicsSubmission Action[uint64]
  private let queueMailbox VulkanQueueMailbox
  private let graphicsFamilyIndex uint32
  private let allocator VulkanMemoryAllocator
  private var extent VkExtent2D
  private var stagingByteSize VkDeviceSize
  private var resourceByteSize VkDeviceSize
  private let targetFormat VkFormat
  private let imageResources VulkanImageResources
  private let primitiveState VulkanSharedPrimitiveState
  private let textAtlases VulkanTextAtlasSet?
  private let colorGlyphAtlas VulkanColorGlyphAtlas?
  private let resourceGeneration uint64
  private let maxStorageBufferRange VkDeviceSize
  private let resourcePolicy VulkanResourcePolicy
  private let objectAccounting VulkanObjectAccounting?
  private let diagnostics VulkanDiagnostics?
  private let memoryOwnerId uint64
  private var partialRepeat VulkanDamageRegion
  private var retainPreviousFrame bool
  private var timestampEnabled bool
  private let timestampMask uint64
  private let timestampPeriod float32
  private var image VkImage
  private var imageView VkImageView
  private var imageAllocation VulkanMemoryAllocation? = nil
  private var stagingBuffer VkBuffer
  private var stagingAllocation VulkanMemoryAllocation? = nil
  private var commandBuffer VkCommandBuffer
  private var commandPool VkCommandPool
  private var timestampQueryPool VkQueryPool
  private var imageLayout VkImageLayout
  private var state VulkanOffscreenState
  private var imageReferencesReserved bool
  private var reservedImageIds []ResourceId
  private var reservedTextAtlasIds []ResourceId
  private var reservedImageIdCount int32
  private var reservedTextAtlasIdCount int32
  private var imageAccounted bool
  private var imageViewAccounted bool
  private var stagingBufferAccounted bool
  private var commandPoolAccounted bool
  private var commandBufferAccounted bool
  private var timestampQueryPoolAccounted bool
  private var clipMaskSubmissionSerial uint64
  private var clipFrameSubmissionReconcilePending bool
  private var primitiveFrameSubmissionReconcilePending bool
  private var layerSubmissionReconcilePending bool
  private var readbackRegion VulkanReadbackRegion
  private var readbackByteSize VkDeviceSize
  private var lastResult VkResult = VkConstants.VK_SUCCESS
  private var gpuTimingAvailable bool
  private var gpuSceneReplayNanoseconds uint64
  private var gpuCopyNanoseconds uint64
  private var unsafeTeardown bool
  private var deviceIdleConfirmed bool
  private var disposed bool
  private var queuePending bool
  private var pendingSubmissionSerial uint64
  private var primitiveRenderer VulkanPrimitiveRenderer? = nil
  private var layerPool VulkanOffscreenLayerPool? = nil
  private var resourceUploadImageScene VulkanImageScene? = nil
  private var uploadBatch VulkanUploadBatch? = nil
  private var includeResourceUploads bool

  internal func EnableResourceUploads(imageScene VulkanImageScene? = nil) {
    includeResourceUploads = true
    resourceUploadImageScene = imageScene
    uploadBatch ??= VulkanUploadBatch(imageResources)
  }

  internal prop PendingSubmissionSerial uint64 { get -> pendingSubmissionSerial }
  internal prop Extent VkExtent2D { get -> extent }
  internal prop StagingByteSize VkDeviceSize { get -> stagingByteSize }
  internal prop ResourceByteSize VkDeviceSize { get -> resourceByteSize }
  internal prop ReadbackByteSize VkDeviceSize { get -> readbackByteSize }
  internal prop TargetFormat VkFormat { get -> targetFormat }
  internal prop LayerResolutionShift int32 { get -> layerPool?.LayerResolutionShift ?? 0 }
  internal prop ResourceGeneration uint64 { get -> resourceGeneration }
  internal prop State VulkanOffscreenState { get -> state }
  internal prop SubmissionPendingReconcile bool { get -> queuePending }
  internal prop SubmissionReadyForReconcile bool {
    get -> queuePending && queueMailbox.Phase == VulkanQueueMailboxPhase.SubmitComplete
  }
  internal prop DeviceLossDetected bool {
    get -> lastResult == VkConstants.VK_ERROR_DEVICE_LOST || allocator.LastResult == VkConstants.VK_ERROR_DEVICE_LOST
  }
  internal prop GpuTimingAvailable bool { get -> gpuTimingAvailable }
  internal prop GpuSceneReplayNanoseconds uint64 { get -> gpuSceneReplayNanoseconds }
  internal prop GpuCopyNanoseconds uint64 { get -> gpuCopyNanoseconds }
  internal prop MemoryOwnerId uint64 { get -> memoryOwnerId }
  internal func SnapshotMemory() VulkanOwnerMemorySnapshot -> allocator.SnapshotOwnerMemory(memoryOwnerId)

  internal prop ReadbackPointer * void {
    get {
      EnsureOpen()
      if state != VulkanOffscreenState.Complete { throw InvalidOperationException("Vulkan offscreen readback is not complete") }
      guard let allocation = stagingAllocation else { throw InvalidOperationException("Vulkan offscreen staging allocation is unavailable") }
      if allocation.mapped == nil { throw InvalidOperationException("Vulkan offscreen staging allocation is not mapped") }
      return allocation.mapped
    }
  }

  internal init(targetExtent VkExtent2D, nativeStagingByteSize VkDeviceSize, colorFormat VkFormat,
    nativeTextAtlases VulkanTextAtlasSet?, nativeObjectAccounting VulkanObjectAccounting?,
    nativeDiagnostics VulkanDiagnostics?, nativeTimestampState VulkanDiagnosticTimestampState?,
    nativeQueueMailbox VulkanQueueMailbox, nativeSharedLease VulkanSharedLease,
    nativeColorGlyphAtlas VulkanColorGlyphAtlas? = nil) {
      if nativeSharedLease == nil { throw ArgumentNullException("nativeSharedLease") }
      if nativeQueueMailbox == nil { throw ArgumentNullException("nativeQueueMailbox") }
      let owner = nativeSharedLease.Runtime
      if owner.Device == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeSharedLease") }
      if owner.GraphicsQueue == VkQueue.Null { throw ArgumentException("Vulkan queue is null", "nativeSharedLease") }
      if targetExtent.width == 0u || targetExtent.height == 0u { throw ArgumentOutOfRangeException("targetExtent") }
      if colorFormat != VkConstants.VK_FORMAT_R8G8B8A8_UNORM { throw ArgumentException("Vulkan readback target requires VK_FORMAT_R8G8B8A8_UNORM", "colorFormat") }
      if owner.MaxStorageBufferRange == 0uL { throw ArgumentOutOfRangeException("nativeSharedLease") }
      let fullReadbackPlan = VulkanReadbackPlan.Full(targetExtent)
      let selectedStagingByteSize = nativeStagingByteSize == 0uL ? fullReadbackPlan.ByteSize : nativeStagingByteSize
      if selectedStagingByteSize == 0uL || selectedStagingByteSize > fullReadbackPlan.ByteSize || selectedStagingByteSize > uint64(Int32.MaxValue) {
        throw ArgumentOutOfRangeException("nativeStagingByteSize")
      }
      if fullReadbackPlan.ImageByteSize > uint64.MaxValue - selectedStagingByteSize { throw OverflowException("Offscreen resource byte size overflow") }
      if owner.Generation == 0uL || owner.ImageResources.Generation != owner.Generation || owner.PrimitiveState.Generation != owner.Generation {
        throw ArgumentOutOfRangeException("nativeSharedLease")
      }
      device = owner.Device
      dispatch = owner.Dispatch
      sharedLease = nativeSharedLease
      validateGraphicsSubmission = (serial uint64) -> { ValidateGraphicsSubmission(serial) }
      queueMailbox = nativeQueueMailbox
      graphicsFamilyIndex = owner.GraphicsFamilyIndex
      allocator = owner.MemoryAllocator
      extent = targetExtent
      stagingByteSize = VkDeviceSize(selectedStagingByteSize)
      resourceByteSize = VkDeviceSize(fullReadbackPlan.ImageByteSize + selectedStagingByteSize)
      targetFormat = colorFormat
      imageResources = owner.ImageResources
      primitiveState = owner.PrimitiveState
      textAtlases = nativeTextAtlases
      colorGlyphAtlas = nativeColorGlyphAtlas
      resourceGeneration = owner.Generation
      maxStorageBufferRange = owner.MaxStorageBufferRange
      resourcePolicy = owner.ResourcePolicy
      objectAccounting = nativeObjectAccounting
      diagnostics = nativeDiagnostics
      memoryOwnerId = VulkanMemoryAllocator.NextOwnerId()
      if let ts = nativeTimestampState && ts.TimestampQueriesSupported
        && ts.TimestampValidBits > 0u && ts.TimestampValidBits <= 64u && ts.TimestampPeriod > 0.0F
        && dispatch.vkCreateQueryPool != nil && dispatch.vkDestroyQueryPool != nil
        && dispatch.vkGetQueryPoolResults != nil && dispatch.vkCmdResetQueryPool != nil
        && dispatch.vkCmdWriteTimestamp2 != nil {
        timestampEnabled = true
        timestampMask = VulkanTimestamp.BuildMask(ts.TimestampValidBits)
        timestampPeriod = ts.TimestampPeriod
      }
      imageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      state = VulkanOffscreenState.Idle
      reservedImageIds = Array.Empty[ResourceId]()
      reservedTextAtlasIds = Array.Empty[ResourceId]()
      commandPool = VkCommandPool.Null
      timestampQueryPool = VkQueryPool.Null
      readbackRegion = fullReadbackPlan.Region
      readbackByteSize = stagingByteSize
      Create()
    }

  internal func EnsureExtent(targetExtent VkExtent2D, requiredStagingBytes VkDeviceSize = 0uL) {
    EnsureOpen()
    if queuePending || (state != VulkanOffscreenState.Idle && state != VulkanOffscreenState.Complete) {
      throw InvalidOperationException("Vulkan offscreen target cannot resize while active")
    }
    let fullPlan = VulkanReadbackPlan.Full(targetExtent)
    let selectedStaging = requiredStagingBytes == 0uL ? fullPlan.ByteSize : requiredStagingBytes
    if selectedStaging == 0uL || selectedStaging > fullPlan.ByteSize || selectedStaging > uint64(Int32.MaxValue) {
      throw ArgumentOutOfRangeException("requiredStagingBytes")
    }
    if fullPlan.ImageByteSize > uint64.MaxValue - selectedStaging {
      throw OverflowException("Offscreen resource byte size overflow")
    }
    let imageChanged = targetExtent.width != extent.width || targetExtent.height != extent.height
    let stagingNeedsGrowth = selectedStaging > stagingByteSize
    if !imageChanged && !stagingNeedsGrowth {
      readbackRegion = fullPlan.Region
      readbackByteSize = selectedStaging
      return
    }
    try {
      if !deviceIdleConfirmed {
        sharedLease.Runtime.EnsureMacCommandBuffersRetired(clipMaskSubmissionSerial)
      }
      if imageChanged {
        DestroyImageResources(ignoreErrors: false)
        extent = targetExtent
        imageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
        CreateImageResources()
      }
      if stagingNeedsGrowth {
        DestroyStagingResources(ignoreErrors: false)
        stagingByteSize = selectedStaging
        CreateStagingResources()
      }
      resourceByteSize = VkDeviceSize(fullPlan.ImageByteSize + stagingByteSize)
      readbackRegion = fullPlan.Region
      readbackByteSize = selectedStaging
      state = VulkanOffscreenState.Idle
    } catch (_ Exception) {
      if unsafeTeardown || DeviceLossDetected { try { AbandonAfterDeviceLoss() } catch (_ Exception) { } }
      else { try { Dispose() } catch (_ Exception) { } }
      rethrow
    }
  }

  internal func ReserveImageReferences(frame SceneFrame) {
    EnsureOpen()
    if state != VulkanOffscreenState.Prepared { throw InvalidOperationException("Vulkan offscreen image references require prepared work") }
    if frame == nil { throw ArgumentNullException("frame") }
    if imageReferencesReserved { return }
    if frame.CachedImageCount < 0 || frame.CachedImageCount > frame.CachedImages.Length { throw ArgumentOutOfRangeException("CachedImageCount") }
    if frame.AnalyticPathBandCount < 0 || frame.AnalyticPathBandCount > frame.AnalyticPathBands.Length { throw ArgumentOutOfRangeException("AnalyticPathBandCount") }
    if frame.ClipMaskCount < 0 || frame.ClipMaskCount > frame.ClipMasks.Length { throw ArgumentOutOfRangeException("ClipMaskCount") }
    if frame.AnalyticPathBandCount > Int32.MaxValue - frame.ClipMaskCount { throw OverflowException("pathCount overflow") }
    if frame.CachedTextSegmentCount < 0 || frame.CachedTextSegmentCount > frame.CachedTextSegments.Length { throw ArgumentOutOfRangeException("CachedTextSegmentCount") }
    if reservedImageIds.Length < frame.CachedImageCount { reservedImageIds = [frame.CachedImageCount]ResourceId }
    let imageIds = reservedImageIds
    for i in 0 ... frame.CachedImageCount { imageIds[i] = frame.CachedImages[i].ImageId }

    var textAtlasCount int32 = 0
    for segmentIndex in 0 ... frame.CachedTextSegmentCount {
      let reference = frame.CachedTextSegments[segmentIndex]
      guard let segment = reference.Segment else { throw InvalidOperationException("cached text segment is unavailable") }
      if reference.SegmentId == 0uL || reference.SegmentVersion == 0uL
        || reference.SegmentId != segment.Id || reference.SegmentVersion != segment.Version
        || reference.GlyphCount != segment.GlyphCount || segment.ClipChainId < 0
        || reference.TransformIndex < -1 || reference.TransformIndex >= frame.TransformCount
        || segment.RunCount <= 0 || segment.RunCount > segment.Runs.Length {
        throw InvalidOperationException("cached text segment reference is invalid")
      }
      if textAtlasCount > Int32.MaxValue - segment.RunCount { throw OverflowException("textAtlasCount overflow") }
      let needed = textAtlasCount + segment.RunCount
      if reservedTextAtlasIds.Length < needed {
        let next = [Math.Max(needed, Math.Max(8, reservedTextAtlasIds.Length * 2))]ResourceId
        if textAtlasCount > 0 { Array.Copy(reservedTextAtlasIds, next, textAtlasCount) }
        reservedTextAtlasIds = next
      }
      let textAtlasIds = reservedTextAtlasIds
      for runIndex in 0 ... segment.RunCount {
        let atlasId = segment.Runs[runIndex].AtlasId
        if !atlasId.IsValid || atlasId.Kind != SceneResourceKind.Atlas { throw InvalidOperationException("cached text segment atlas id is invalid") }
        textAtlasIds[textAtlasCount] = atlasId
        textAtlasCount++
      }
    }

    var reservedCount int32 = 0
    try {
      while reservedCount < frame.CachedImageCount {
        let imageId = imageIds[reservedCount]
        if imageId.IsValid { imageResources.ReserveRecording(imageId, resourceGeneration) }
        reservedCount++
      }
    } catch (_ Exception) {
      for rollback in 0 ... reservedCount {
        let imageId = imageIds[rollback]
        if imageId.IsValid { try { imageResources.ReleaseRecording(imageId, resourceGeneration) } catch (_ Exception) { } }
      }
      rethrow
    }
    reservedImageIdCount = frame.CachedImageCount
    reservedTextAtlasIdCount = textAtlasCount
    imageReferencesReserved = true
  }

  internal func PrepareSubmit() VkResult -> PrepareSubmit(VulkanReadbackPlan.Full(extent).Region)

  internal func PrepareSubmit(requestedRegion VulkanReadbackRegion) VkResult {
    EnsureOpen()
    let plan = VulkanReadbackPlan.Create(requestedRegion, extent)
    if plan.ByteSize > stagingByteSize { throw ArgumentOutOfRangeException("requestedRegion") }
    if !includeResourceUploads { EnsureResidentResources() }
    if state == VulkanOffscreenState.Pending {
      lastResult = VkConstants.VK_NOT_READY
      return VkConstants.VK_NOT_READY
    }
    if state != VulkanOffscreenState.Idle && state != VulkanOffscreenState.Complete {
      throw InvalidOperationException("Vulkan offscreen target has prepared work")
    }
    let commandResult = dispatch.vkResetCommandBuffer(commandBuffer, VkCommandBufferResetFlags(0u))
    NoteResult(commandResult)
    if commandResult != VkConstants.VK_SUCCESS { return commandResult }
    var completed uint64
    let completionResult = sharedLease.Runtime.GetCompletedGraphicsSubmissionSerial(out completed)
    NoteResult(completionResult)
    if completionResult != VkConstants.VK_SUCCESS { return completionResult }
    readbackRegion = requestedRegion
    readbackByteSize = plan.ByteSize
    gpuTimingAvailable = false
    gpuSceneReplayNanoseconds = 0uL
    gpuCopyNanoseconds = 0uL
    primitiveRenderer?.Collect(completed)
    layerPool?.Collect(completed)
    clipFrameSubmissionReconcilePending = false
    primitiveFrameSubmissionReconcilePending = false
    layerSubmissionReconcilePending = false
    state = VulkanOffscreenState.Prepared
    return VkConstants.VK_SUCCESS
  }

  internal func SetPartialRepeat(damage VulkanDamageRegion, retainPrevious bool = false) {
    partialRepeat = damage
    retainPreviousFrame = retainPrevious
  }

  internal func RecordScene(frame SceneFrame, clearColor VkClearColorValue,
    textScaleX float32, textScaleY float32) {
      EnsureOpen()
      if state != VulkanOffscreenState.Prepared { throw InvalidOperationException("PrepareSubmit must precede RecordScene") }
      if frame == nil { throw ArgumentNullException("frame") }
      if frame.ActiveChunk >= 0 { throw InvalidOperationException("Vulkan offscreen recording requires a closed scene frame") }
      let previousLayout = imageLayout
      var renderingActive = false
      try {
        ReserveImageReferences(frame)
        guard let renderer = primitiveRenderer else {
          throw InvalidOperationException("Vulkan offscreen primitive renderer is unavailable")
        }
        renderer.PrepareClipMasks(frame, extent, ClipFrameSlot, clipMaskSubmissionSerial)
        renderer.SetPrimitiveFrameSlot(0)
        renderer.PreparePrimitiveFrame(frame, extent, textScaleX, textScaleY, clipMaskSubmissionSerial)
        BeginRecord()
        if includeResourceUploads {
          if let batch = uploadBatch {
            resourceUploadImageScene?.StageUploads(batch)
            let _ = batch.Record(commandBuffer, resourceGeneration, out _, out _)
          }
          textAtlases?.RecordUploads(commandBuffer, out _, out _)
          colorGlyphAtlas?.RecordUploads(commandBuffer)
        }
        renderer.RecordPrimitiveFrameUpload(commandBuffer)
        if !retainPreviousFrame || partialRepeat.IsEmpty {
          renderer.ConfigureLayerFrame(commandBuffer, image, imageView, extent, clipMaskSubmissionSerial)
          renderer.ClearTimestampRecording()
          let _ = renderer.RecordPreRootLayers(commandBuffer, frame, extent)
          BeginRendering(clearColor, VkRect2D{ extent: extent })
          renderingActive = true
          renderer.RecordInsideRendering(commandBuffer, frame, extent)
        }
        if !partialRepeat.IsEmpty {
          if renderingActive { dispatch.vkCmdEndRendering(commandBuffer) }
          renderingActive = false
          renderer.ConfigureLayerFrame(commandBuffer, image, imageView, extent, clipMaskSubmissionSerial)
          let _ = renderer.RecordPreRootLayers(commandBuffer, frame, extent, partialRepeat, true)
          BeginRendering(clearColor, VkRect2D{
            offset: VkOffset2D{ x: partialRepeat.X, y: partialRepeat.Y },
            extent: VkExtent2D{ width: uint32(partialRepeat.Width), height: uint32(partialRepeat.Height) },
          })
          renderingActive = true
          renderer.RecordInsideRendering(commandBuffer, frame, extent, partialRepeat, true)
        }
        renderer.ClearTimestampRecording()
        dispatch.vkCmdEndRendering(commandBuffer)
        renderingActive = false
        WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, 1u)
        FinishRecord()
        let endResult = dispatch.vkEndCommandBuffer(commandBuffer)
        NoteResult(endResult)
        if endResult != VkConstants.VK_SUCCESS {
          throw InvalidOperationException("vkEndCommandBuffer failed: " + endResult.ToString())
        }
        state = VulkanOffscreenState.Recorded
      } catch (_ Exception) {
        if renderingActive { try { dispatch.vkCmdEndRendering(commandBuffer) } catch (_ Exception) { } }
        let resetResult = dispatch.vkResetCommandBuffer(commandBuffer, VkCommandBufferResetFlags(0u))
        NoteResult(resetResult)
        if resetResult != VkConstants.VK_SUCCESS {
          throw InvalidOperationException("vkResetCommandBuffer failed while aborting offscreen record: " + resetResult.ToString())
        }
        imageLayout = previousLayout
        if let renderer = primitiveRenderer { try { renderer.Abort(ClipFrameSlot) } catch (_ Exception) { } }
        layerPool?.Abort()
        AbortResourceUploads()
        ReleaseReservedImageReferences()
        state = VulkanOffscreenState.Idle
        rethrow
      }
    }

  internal func Submit() VkResult {
    EnsureOpen()
    if state != VulkanOffscreenState.Recorded { throw InvalidOperationException("Vulkan offscreen commands are not recorded") }
    guard let renderer = primitiveRenderer else { throw InvalidOperationException("Vulkan offscreen primitive renderer is unavailable") }
    let primitiveFlushResult = renderer.FlushPrimitiveFrameBeforeSubmit()
    if primitiveFlushResult != VkConstants.VK_SUCCESS {
      NoteResult(primitiveFlushResult)
      if primitiveFlushResult == VkConstants.VK_ERROR_DEVICE_LOST { sharedLease.Runtime.MarkDeviceLost() }
      return primitiveFlushResult
    }
    if includeResourceUploads {
      if let batch = uploadBatch {
        let imageFlush = batch.FlushBeforeSubmit()
        if imageFlush != VkConstants.VK_SUCCESS { return imageFlush }
      }
      if let atlases = textAtlases {
        let textFlush = atlases.FlushBeforeSubmit()
        if textFlush != VkConstants.VK_SUCCESS { return textFlush }
      }
      if let colorAtlas = colorGlyphAtlas {
        let colorFlush = colorAtlas.FlushBeforeSubmit()
        if colorFlush != VkConstants.VK_SUCCESS { return colorFlush }
      }
    }
    queueMailbox.PrepareSubmit(commandBuffer, VkSemaphore.Null, VkSemaphore.Null)
    imageResources.AppendExternalWaits(queueMailbox, commandBuffer)
    if !queueMailbox.BeginSubmit() { return VkConstants.VK_NOT_READY }
    if !sharedLease.Runtime.EnqueueGraphicsSubmission(queueMailbox, validateGraphicsSubmission) {
      queueMailbox.CancelSubmit()
      try { AbortPrepared() } catch (_ Exception) { }
      return VkConstants.VK_NOT_READY
    }
    queuePending = true
    deviceIdleConfirmed = false
    return VkConstants.VK_SUCCESS
  }

  private func ValidateGraphicsSubmission(serial uint64) {
    if serial == 0uL || serial <= clipMaskSubmissionSerial { throw ArgumentOutOfRangeException("serial") }
    guard let renderer = primitiveRenderer else { throw InvalidOperationException("Vulkan offscreen primitive renderer is unavailable") }
    if includeResourceUploads { uploadBatch?.ValidateSubmission(commandBuffer, serial, resourceGeneration) }
    renderer.ValidateClipFrameSubmission(ClipFrameSlot, serial)
    pendingSubmissionSerial = serial
    imageResources.AcceptExternalAcquires(commandBuffer, serial)
  }

  internal func MarkSubmitted(result VkResult, submissionSerial uint64) VkResult {
    EnsureOpen()
    if state != VulkanOffscreenState.Recorded { throw InvalidOperationException("Vulkan offscreen commands are not ready for submission") }
    if submissionSerial == 0uL || submissionSerial <= clipMaskSubmissionSerial { throw ArgumentOutOfRangeException("submissionSerial") }
    NoteResult(result)
    if result == VkConstants.VK_SUCCESS {
      imageLayout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
      clipMaskSubmissionSerial = submissionSerial
      state = VulkanOffscreenState.Pending
      clipFrameSubmissionReconcilePending = primitiveRenderer != nil
      primitiveFrameSubmissionReconcilePending = primitiveRenderer != nil
      layerSubmissionReconcilePending = layerPool != nil
      ReconcileUploadSubmission(submissionSerial)
      MarkSubmittedResourceUses(submissionSerial)
      guard let renderer = primitiveRenderer else { throw InvalidOperationException("Vulkan offscreen primitive renderer is unavailable") }
      try {
        renderer.MarkSubmitted(ClipFrameSlot, submissionSerial)
        clipFrameSubmissionReconcilePending = false
        renderer.MarkPrimitiveFrameSubmitted(submissionSerial)
        primitiveFrameSubmissionReconcilePending = false
      } catch (_ Exception) { return result }
      try {
        layerPool?.MarkSubmitted(submissionSerial)
        layerSubmissionReconcilePending = false
      } catch (_ Exception) { }
      return result
    }
    if result == VkConstants.VK_ERROR_DEVICE_LOST {
      sharedLease.Runtime.MarkDeviceLost()
      try { AbandonAfterDeviceLoss() } catch (_ Exception) { }
      return result
    }
    let resetResult = dispatch.vkResetCommandBuffer(commandBuffer, VkCommandBufferResetFlags(0u))
    NoteResult(resetResult)
    ReleaseReservedImageReferences()
    if resetResult != VkConstants.VK_SUCCESS {
      if resetResult == VkConstants.VK_ERROR_DEVICE_LOST || DeviceLossDetected {
        try { AbandonAfterDeviceLoss() } catch (_ Exception) { }
      } else {
        primitiveRenderer?.Abort(ClipFrameSlot)
        layerPool?.Abort()
        ClearReconcileFlagsAndResetIdle()
      }
      throw InvalidOperationException("vkResetCommandBuffer failed after offscreen submit failure: " + resetResult.ToString())
    }
    if let renderer = primitiveRenderer { try { renderer.Abort(ClipFrameSlot) } catch (_ Exception) { } }
    layerPool?.Abort()
    ClearReconcileFlagsAndResetIdle()
    return result
  }

  private func ClearReconcileFlagsAndResetIdle() {
    clipFrameSubmissionReconcilePending = false
    primitiveFrameSubmissionReconcilePending = false
    layerSubmissionReconcilePending = false
    state = VulkanOffscreenState.Idle
  }

  internal func AbortPrepared() {
    EnsureOpen()
    if queuePending {
      if !queueMailbox.CancelSubmit() {
        throw InvalidOperationException("Vulkan offscreen submit is already running")
      }
      queuePending = false
    }
    if state == VulkanOffscreenState.Pending {
      throw InvalidOperationException("Submitted Vulkan offscreen work cannot be aborted")
    }
    if state == VulkanOffscreenState.Idle || state == VulkanOffscreenState.Complete { return }
    let result = dispatch.vkResetCommandBuffer(commandBuffer, VkCommandBufferResetFlags(0u))
    NoteResult(result)
    if result != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("vkResetCommandBuffer failed while aborting offscreen work: " + result.ToString())
    }
    primitiveRenderer?.Abort(ClipFrameSlot)
    layerPool?.Abort()
    AbortResourceUploads()
    ReleaseReservedImageReferences()
    ClearReconcileFlagsAndResetIdle()
  }

  internal func PollCompletion() VkResult {
    EnsureOpen()
    if queuePending {
      var submitResult VkResult = VkConstants.VK_NOT_READY
      if !queueMailbox.TakeSubmitCompletion(out submitResult) { return VkConstants.VK_NOT_READY }
      queuePending = false
      if submitResult == VkConstants.VK_ERROR_DEVICE_LOST { sharedLease.Runtime.MarkDeviceLost() }
      var marked VkResult = VkConstants.VK_NOT_READY
      try { marked = MarkSubmitted(submitResult, pendingSubmissionSerial) }
      finally { queueMailbox.ResetSubmitCompletion() }
      if marked != VkConstants.VK_SUCCESS { return marked }
    }
    if state == VulkanOffscreenState.Complete {
      lastResult = VkConstants.VK_SUCCESS
      return VkConstants.VK_SUCCESS
    }
    if state != VulkanOffscreenState.Pending {
      lastResult = VkConstants.VK_NOT_READY
      return VkConstants.VK_NOT_READY
    }
    var completed uint64
    let queryResult = sharedLease.Runtime.GetCompletedGraphicsSubmissionSerial(out completed)
    let status = if queryResult != VkConstants.VK_SUCCESS { queryResult }
      else if completed < clipMaskSubmissionSerial { VkConstants.VK_NOT_READY }
      else { VkConstants.VK_SUCCESS }
    NoteResult(status)
    if status != VkConstants.VK_SUCCESS {
      if status != VkConstants.VK_NOT_READY { unsafeTeardown = true }
      return status
    }
    guard let allocation = stagingAllocation else {
      throw InvalidOperationException("Vulkan offscreen staging allocation is unavailable")
    }
    let invalidateResult = allocator.InvalidateAfterFence(allocation, 0uL, readbackByteSize)
    NoteResult(invalidateResult)
    if invalidateResult != VkConstants.VK_SUCCESS { return invalidateResult }
    ResolveGpuTiming()
    ReconcileSubmittedBookkeeping()
    primitiveRenderer?.Collect(completed)
    layerPool?.Collect(completed)
    imageResources.Collect(completed)
    textAtlases?.Collect(completed)
    colorGlyphAtlas?.Collect(completed)
    state = VulkanOffscreenState.Complete
    diagnostics?.AddCounter(VulkanCounterId.ReadbackCount)
    return VkConstants.VK_SUCCESS
  }

  private func ReconcileSubmittedBookkeeping() {
    ReconcileUploadSubmission(clipMaskSubmissionSerial)
    if clipFrameSubmissionReconcilePending {
      guard let renderer = primitiveRenderer else {
        throw InvalidOperationException("Vulkan offscreen clip renderer is unavailable during submission reconciliation")
      }
      renderer.ReconcileClipFrameSubmitted(ClipFrameSlot, clipMaskSubmissionSerial)
      clipFrameSubmissionReconcilePending = false
    }
    if primitiveFrameSubmissionReconcilePending {
      guard let renderer = primitiveRenderer else {
        throw InvalidOperationException("Vulkan offscreen primitive renderer is unavailable during submission reconciliation")
      }
      renderer.ReconcilePrimitiveFrameSubmitted(clipMaskSubmissionSerial)
      primitiveFrameSubmissionReconcilePending = false
    }
    ReleaseReservedImageReferences()
    if layerSubmissionReconcilePending {
      guard let pool = layerPool else {
        throw InvalidOperationException("Vulkan offscreen layer pool is unavailable during submission reconciliation")
      }
      pool.MarkSubmitted(clipMaskSubmissionSerial)
      layerSubmissionReconcilePending = false
    }
  }

  private func ReconcileUploadSubmission(serial uint64) {
    if !includeResourceUploads { return }
    uploadBatch?.MarkSubmitted(commandBuffer, serial, resourceGeneration)
    textAtlases?.MarkSubmitted(commandBuffer, serial)
    colorGlyphAtlas?.MarkSubmitted(commandBuffer, serial)
  }

  private func AbortResourceUploads() {
    if !includeResourceUploads { return }
    uploadBatch?.Abort()
    textAtlases?.AbortUploads(commandBuffer)
    colorGlyphAtlas?.AbortUploads()
  }

  internal func ConfirmDeviceIdleForTeardown() {
    if disposed { return }
    if state == VulkanOffscreenState.Pending {
      ReconcileSubmittedBookkeeping()
      state = VulkanOffscreenState.Complete
    }
    unsafeTeardown = false
    deviceIdleConfirmed = true
  }

  internal func AbandonAfterDeviceLoss() -> DisposeCore(ignoreErrors: true)

  public func Dispose() {
    if disposed { return }
    if unsafeTeardown { throw InvalidOperationException("Vulkan offscreen target cannot safely tear down after a failed completion operation: " + lastResult.ToString()) }
    while queuePending {
      let completion = PollCompletion()
      if completion == VkConstants.VK_NOT_READY { Thread.Yield() }
      else if completion != VkConstants.VK_SUCCESS { throw InvalidOperationException("Vulkan offscreen queue completion failed: " + completion.ToString()) }
    }
    if state == VulkanOffscreenState.Pending {
      let waitResult = sharedLease.Runtime.WaitGraphicsSubmission(clipMaskSubmissionSerial, VkConstants.VK_WHOLE_SIZE)
      NoteResult(waitResult)
      if waitResult != VkConstants.VK_SUCCESS {
        unsafeTeardown = true
        throw InvalidOperationException("Vulkan timeline wait failed for offscreen submission: " + waitResult.ToString())
      }
      let completion = PollCompletion()
      if completion != VkConstants.VK_SUCCESS { throw InvalidOperationException("Vulkan offscreen readback completion failed: " + completion.ToString()) }
    }
    if state == VulkanOffscreenState.Prepared || state == VulkanOffscreenState.Recorded { AbortPrepared() }
    try { uploadBatch?.Abort() } catch (_ Exception) { }
    if unsafeTeardown { throw InvalidOperationException("Vulkan offscreen target cannot safely tear down after a failed completion operation: " + lastResult.ToString()) }
    if clipMaskSubmissionSerial != 0uL && !deviceIdleConfirmed {
      let idleResult = sharedLease.Runtime.WaitDeviceIdleResult()
      NoteResult(idleResult)
      if idleResult != VkConstants.VK_SUCCESS {
        unsafeTeardown = true
        throw InvalidOperationException("Vulkan device idle wait failed for offscreen teardown: " + idleResult.ToString())
      }
      deviceIdleConfirmed = true
    }
    DisposeCore(ignoreErrors: false)
  }

  private func DisposeCore(ignoreErrors bool) {
    if disposed { return }
    if ignoreErrors { uploadBatch?.AbandonAfterDeviceLoss() }
    ReleaseReservedImageReferences()
    DestroyTimestampQueryPool(ignoreErrors)
    gpuTimingAvailable = false
    gpuSceneReplayNanoseconds = 0uL
    gpuCopyNanoseconds = 0uL
    if let renderer = primitiveRenderer {
      primitiveRenderer = nil
      if ignoreErrors { try { renderer.DisposeAfterDeviceLoss() } catch (_ Exception) { } }
      else {
        renderer.Collect(clipMaskSubmissionSerial)
        renderer.Dispose()
      }
    }
    if let pool = layerPool {
      layerPool = nil
      if ignoreErrors { try { pool.AbandonAfterDeviceLoss() } catch (_ Exception) { } }
      else { pool.Dispose() }
    }
    DestroyStagingResources(ignoreErrors)
    DestroyImageResources(ignoreErrors)
    if commandBuffer != VkCommandBuffer.Null {
      var stale = commandBuffer
      commandBuffer = VkCommandBuffer.Null
      if commandPool != VkCommandPool.Null {
        let free = dispatch.vkFreeCommandBuffers
        if ignoreErrors { try { free(device, commandPool, 1u, &stale) } catch (_ Exception) { } } else { free(device, commandPool, 1u, &stale) }
      }
      ReleaseFlag(ref commandBufferAccounted, ignoreErrors)
    }
    if commandPool != VkCommandPool.Null {
      let stale = commandPool
      commandPool = VkCommandPool.Null
      let destroy = dispatch.vkDestroyCommandPool
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
      ReleaseFlag(ref commandPoolAccounted, ignoreErrors)
    }
    if ignoreErrors {
      state = VulkanOffscreenState.Complete
      clipFrameSubmissionReconcilePending = false
      primitiveFrameSubmissionReconcilePending = false
      layerSubmissionReconcilePending = false
      unsafeTeardown = false
    }
    reservedImageIds = Array.Empty[ResourceId]()
    reservedTextAtlasIds = Array.Empty[ResourceId]()
    disposed = true
  }

  private func DestroyImageResources(ignoreErrors bool) {
    if imageView != VkImageView.Null {
      let stale = imageView
      imageView = VkImageView.Null
      let destroy = dispatch.vkDestroyImageView
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
      ReleaseFlag(ref imageViewAccounted, ignoreErrors)
    }
    if image != VkImage.Null {
      let stale = image
      image = VkImage.Null
      let destroy = dispatch.vkDestroyImage
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
      ReleaseFlag(ref imageAccounted, ignoreErrors)
    }
    if let alloc = imageAllocation {
      imageAllocation = nil
      if ignoreErrors { try { allocator.Release(alloc) } catch (_ Exception) { } } else { allocator.Release(alloc) }
    }
  }

  private func DestroyStagingResources(ignoreErrors bool) {
    if stagingBuffer != VkBuffer.Null {
      let stale = stagingBuffer
      stagingBuffer = VkBuffer.Null
      let destroy = dispatch.vkDestroyBuffer
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
      ReleaseFlag(ref stagingBufferAccounted, ignoreErrors)
    }
    if let alloc = stagingAllocation {
      stagingAllocation = nil
      if ignoreErrors { try { allocator.Release(alloc) } catch (_ Exception) { } } else { allocator.Release(alloc) }
    }
  }

  private func DestroyTimestampQueryPool(ignoreErrors bool) {
    if timestampQueryPool != VkQueryPool.Null {
      let stale = timestampQueryPool
      timestampQueryPool = VkQueryPool.Null
      let destroy = dispatch.vkDestroyQueryPool
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
    }
    ReleaseFlag(ref timestampQueryPoolAccounted, ignoreErrors)
    timestampEnabled = false
  }

  private func ReleaseFlag(ref accounted bool, ignoreErrors bool) {
    if !accounted { return }
    accounted = false
    guard let accounting = objectAccounting else { return }
    if ignoreErrors { try { accounting.Release() } catch (_ Exception) { } } else { accounting.Release() }
  }

  private func BeginRecord() {
    if state != VulkanOffscreenState.Prepared {
      throw InvalidOperationException("Vulkan offscreen recording is not prepared")
    }
    var beginInfo = VkCommandBufferBeginInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
      flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
    }
    let beginResult = dispatch.vkBeginCommandBuffer(commandBuffer, &beginInfo)
    NoteResult(beginResult)
    if beginResult != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("vkBeginCommandBuffer failed: " + beginResult.ToString())
    }
    if timestampEnabled {
      dispatch.vkCmdResetQueryPool(commandBuffer, timestampQueryPool, 0u, uint32(TimestampQueryCount))
      WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, 0u)
    }
    var srcStageMask VkPipelineStageFlags2
    var srcAccessMask VkAccessFlags2
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_NONE
    } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
    } else {
      throw InvalidOperationException("Vulkan offscreen image has an unsupported layout")
    }
    VulkanTransitions.RecordImage(
      commandBuffer, dispatch.vkCmdPipelineBarrier2, image,
      VulkanTransitions.ColorSubresourceRange(), imageLayout,
      VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      srcStageMask, srcAccessMask,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT)
  }

  private func FinishRecord() {
    VulkanTransitions.RecordImage(
      commandBuffer, dispatch.vkCmdPipelineBarrier2, image,
      VulkanTransitions.ColorSubresourceRange(),
      VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT)
    WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, 2u)
    var copyRegion = VkBufferImageCopy{
      imageSubresource: VkImageSubresourceLayers{
        aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
      },
      imageOffset: VkOffset3D{ x: int32(readbackRegion.X), y: int32(readbackRegion.Y), z: 0 },
      imageExtent: VkExtent3D{ width: readbackRegion.Width, height: readbackRegion.Height, depth: 1u },
    }
    dispatch.vkCmdCopyImageToBuffer(commandBuffer, image,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL, stagingBuffer, 1u, &copyRegion)
    VulkanTransitions.RecordBuffer(
      commandBuffer, dispatch.vkCmdPipelineBarrier2, stagingBuffer, 0uL, readbackByteSize,
      VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_HOST_BIT, VkConstants.VK_ACCESS_2_HOST_READ_BIT)
    WriteTimestamp(VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, 3u)
  }

  private func ResolveGpuTiming() {
    gpuTimingAvailable = false
    gpuSceneReplayNanoseconds = 0uL
    gpuCopyNanoseconds = 0uL
    if !timestampEnabled || timestampQueryPool == VkQueryPool.Null { return }
    let values * uint64 = stackalloc[TimestampQueryCount]uint64
    let result = dispatch.vkGetQueryPoolResults(
      device, timestampQueryPool, 0u, uint32(TimestampQueryCount), nuint(TimestampQueryCount * 8),
      *void(values), VkDeviceSize(8), VkQueryResultFlags(uint32(VkConstants.VK_QUERY_RESULT_64_BIT)))
    if result != VkConstants.VK_SUCCESS { return }
    gpuSceneReplayNanoseconds = VulkanTimestamp.Nanoseconds(
      VulkanTimestamp.ElapsedTicks(values[0], values[1], timestampMask), timestampPeriod)
    gpuCopyNanoseconds = VulkanTimestamp.Nanoseconds(
      VulkanTimestamp.ElapsedTicks(values[2], values[3], timestampMask), timestampPeriod)
    gpuTimingAvailable = true
  }

  private func WriteTimestamp(stage VkPipelineStageFlags2, query uint32) {
    if !timestampEnabled || timestampQueryPool == VkQueryPool.Null { return }
    dispatch.vkCmdWriteTimestamp2(commandBuffer, stage, timestampQueryPool, query)
  }

  private func BeginRendering(clearColor VkClearColorValue, area VkRect2D) {
    var clearValue = VkClearValue{ color: clearColor }
    var attachment = VkRenderingAttachmentInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO,
      imageView: imageView,
      imageLayout: VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      resolveMode: VkConstants.VK_RESOLVE_MODE_NONE,
      loadOp: VkConstants.VK_ATTACHMENT_LOAD_OP_CLEAR,
      storeOp: VkConstants.VK_ATTACHMENT_STORE_OP_STORE,
      clearValue: clearValue,
    }
    var rendering = VkRenderingInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_INFO,
      renderArea: area,
      layerCount: 1u,
      colorAttachmentCount: 1u,
      pColorAttachments: &attachment,
    }
    dispatch.vkCmdBeginRendering(commandBuffer, &rendering)
  }

  private func ReleaseReservedImageReferences() {
    if !imageReferencesReserved { return }
    let imageCount = reservedImageIdCount
    reservedImageIdCount = 0
    reservedTextAtlasIdCount = 0
    imageReferencesReserved = false
    for i in 0 ... imageCount {
      let imageId = reservedImageIds[i]
      if imageId.IsValid { try { imageResources.ReleaseRecording(imageId, resourceGeneration) } catch (_ Exception) { } }
    }
  }

  private func MarkSubmittedResourceUses(submissionSerial uint64) {
    if !imageReferencesReserved { return }
    for i in 0 ... reservedImageIdCount {
      let imageId = reservedImageIds[i]
      if imageId.IsValid { imageResources.MarkUsed(imageId, resourceGeneration, submissionSerial) }
    }
    if let atlases = textAtlases {
      for i in 0 ... reservedTextAtlasIdCount {
        let atlasId = reservedTextAtlasIds[i]
        if atlasId.IsValid { atlases.MarkUsed(atlasId, submissionSerial) }
      }
    }
    reservedImageIdCount = 0
    reservedTextAtlasIdCount = 0
    imageReferencesReserved = false
  }

  private func EnsureResidentResources() {
    if let atlases = textAtlases {
      let stats = atlases.Stats
      if (stats.UploadPending && !stats.UploadSubmitted) || (stats.UploadRecorded && !stats.UploadSubmitted) {
        throw InvalidOperationException("Vulkan readback requires resident glyph uploads")
      }
    }
  }

  private func EnsureOpen() {
    if disposed { throw ObjectDisposedException("VulkanOffscreenTarget") }
  }

  private func NoteResult(result VkResult) {
    lastResult = result
    if result != VkConstants.VK_SUCCESS && result != VkConstants.VK_NOT_READY && result != VkConstants.VK_TIMEOUT {
      try { diagnostics?.RecordResult(VulkanDiagnosticEventIds.VulkanResult, int32(result)) } catch (_ Exception) { }
    }
    if result == VkConstants.VK_ERROR_DEVICE_LOST { unsafeTeardown = true }
  }

  private func CreateImageResources() {
    var created VulkanImageCreation
    try {
      created = VulkanImageFactory.Create2D(
        device, dispatch, allocator, objectAccounting, extent, targetFormat,
        uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT),
        uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequiredPreferred, VulkanMemoryOwnerKind.LayerTarget, ownerId: memoryOwnerId)
    } catch (error Exception) {
      throw InvalidOperationException("Readback image allocation failed (Vulkan result " + allocator.LastResult.ToString() + "): " + error.Message, error)
    }
    image = created.Image
    imageView = created.ImageView
    imageAllocation = created.Allocation
    imageAccounted = objectAccounting != nil
    imageViewAccounted = objectAccounting != nil
  }

  private func CreateStagingResources() {
    let created = VulkanBufferFactory.CreateMapped(
      device, dispatch, allocator, objectAccounting, stagingByteSize,
      uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_DST_BIT),
      VulkanMemoryPolicy.HostVisibleCoherentCached,
      VulkanMemoryOwnerKind.Staging, memoryOwnerId)
    stagingBuffer = created.Buffer
    stagingAllocation = created.Allocation
    stagingBufferAccounted = objectAccounting != nil
  }

  private func Create() {
    try {
      let buffers * VkCommandBuffer = stackalloc[1]VkCommandBuffer
      let cmd = VulkanCommandFactory.CreatePoolAndAllocate(
        device, dispatch, objectAccounting, graphicsFamilyIndex,
        uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
        VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY, 1u, buffers)
      commandPool = cmd.Pool
      commandBuffer = buffers[0]
      commandPoolAccounted = objectAccounting != nil
      commandBufferAccounted = objectAccounting != nil
      CreateImageResources()
      CreateStagingResources()
      primitiveRenderer = VulkanPrimitiveRenderer(
        device, dispatch, targetFormat, MaxClipDepth, imageResources, resourceGeneration,
        maxStorageBufferRange, primitiveState, 1, textAtlases, objectAccounting, allocator, memoryOwnerId)
      layerPool = VulkanOffscreenLayerPool(
        device, dispatch, allocator, imageResources.DescriptorSetLayout,
        primitiveState.BackdropMipSampledDescriptorSetLayout,
        primitiveState.BackdropMipStorageDescriptorSetLayout,
        targetFormat, objectAccounting, resourcePolicy.OffscreenLayerInitialCapacity,
        sharedLease.Runtime.Facts.MaxImageDimension2D, nil, memoryOwnerId)
      primitiveRenderer!!.SetLayerPool(layerPool)
      CreateTimestampQueryPool()
    } catch (_ Exception) {
      if unsafeTeardown || DeviceLossDetected { try { AbandonAfterDeviceLoss() } catch (_ Exception) { } }
      else { try { Dispose() } catch (_ Exception) { } }
      rethrow
    }
  }

  private func CreateTimestampQueryPool() {
    if !timestampEnabled { return }
    var createInfo = VkQueryPoolCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
      queryType: VkConstants.VK_QUERY_TYPE_TIMESTAMP,
      queryCount: uint32(TimestampQueryCount),
    }
    var createdPool VkQueryPool
    let result = dispatch.vkCreateQueryPool(device, &createInfo, nil, &createdPool)
    timestampQueryPool = createdPool
    if result == VkConstants.VK_ERROR_DEVICE_LOST {
      NoteResult(result)
      throw InvalidOperationException("vkCreateQueryPool failed: " + result.ToString())
    }
    if result != VkConstants.VK_SUCCESS || timestampQueryPool == VkQueryPool.Null {
      timestampQueryPool = VkQueryPool.Null
      timestampEnabled = false
      return
    }
    try {
      if let accounting = objectAccounting {
        accounting.Allocate()
        timestampQueryPoolAccounted = true
      }
    } catch (_ Exception) {
      dispatch.vkDestroyQueryPool(device, timestampQueryPool, nil)
      timestampQueryPool = VkQueryPool.Null
      timestampEnabled = false
    }
  }
}

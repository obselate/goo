package Goo

import System
import System.Collections.Generic
import System.IO
import System.Runtime.InteropServices

internal data struct VulkanPrimitiveRecordResult {
  var drawCallCount uint64
  var pipelineChangeCount uint64
  var descriptorChangeCount uint64
}

internal unsafe partial class VulkanPrimitiveRenderer : IVulkanFrameResource {
  private const DefaultClipDepth int32 = 64
  private const PathPushConstantSize uint32 = 80u
  private const TextPushConstantSize uint32 = 48u
  private const MaxLayerDepth int32 = 32

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let targetFormat VkFormat
  private let imageResources VulkanImageResources?
  private let textAtlases VulkanTextAtlasSet?
  private let pathFrameData VulkanPathFrameData
  private let scissorTable VulkanScissorTable
  private let primitiveState VulkanSharedPrimitiveState
  private let primitivePipelines VulkanSharedPrimitiveFormatState
  private let primitiveFrameData VulkanPrimitiveFrameData
  private let textFrameData VulkanTextFrameData
  private var pathStrokeFrameData VulkanPathStrokeFrameData?
  private let frameAllocator VulkanMemoryAllocator
  private let primitiveFrameSlotCount int32
  private var primitiveFrameSlot int32
  private var textFrameScaleX float32
  private var textFrameScaleY float32
  private let resourceGeneration uint64
  private let maxStorageBufferRange VkDeviceSize
  private let objectAccounting VulkanObjectAccounting?
  private let clipStack []PrimitiveClip
  private let activeRectClipStack []int32
  private let layerStates []VulkanLayerRenderState
  private let layerClipSnapshots []PrimitiveClip
  private let layerRectClipSnapshots []int32
  private let pendingGradientStops List[PendingGradientStops]
  private let usedEffectPrograms List[ShaderEffectProgram]
  private let capturedBlurRecords List[BackdropBlurRecord] = List[BackdropBlurRecord](8)
  private var pipelineLayout VkPipelineLayout
  private var blendPipelineLayout VkPipelineLayout
  private var shaderEffectPipelineLayout VkPipelineLayout
  private var backdropBlurPipelineLayout VkPipelineLayout
  private var pathPipelineLayout VkPipelineLayout
  private var textPipelineLayout VkPipelineLayout
  private var activePipeline VkPipeline
  private var boundDescriptorLayout VkPipelineLayout
  private var clipDescriptorLayout VkPipelineLayout
  private var clipDescriptorBound bool
  private var clipDescriptorSlot int32
  private var sampledDescriptorBound bool
  private var sampledTarget VulkanOffscreenLayerTarget?
  private var sampledImageId ResourceId
  private var sampledSamplerId ResourceId
  private var sampledSamplerMode VulkanImageSamplerMode
  private var sampledGeneration uint64
  private var pathDescriptorBound bool
  private var strokeDescriptorBound bool
  private var textDescriptorBound bool
  private var textAtlasId ResourceId
  private var textInstanceDescriptorBound bool
  private var textInstanceDescriptorLayout VkPipelineLayout
  private var textInstanceDescriptorSlot int32 = -1
  private var clipDepth int32
  private var activeExtent VkExtent2D
  private var physicalExtent VkExtent2D
  private var rootCommandBuffer VkCommandBuffer
  private var rootImage VkImage
  private var rootImageView VkImageView
  private var rootExtent VkExtent2D
  private var rootLayout VkImageLayout
  private var layerPool VulkanOffscreenLayerPool?
  private var activeBackdropPyramid VulkanBackdropMipPyramid?
  private var boundBackdropPyramid VulkanBackdropMipPyramid?
  private let interveningDirtyRects List[ConservativeBounds] = List[ConservativeBounds](32)
  private let dirtyRectsSincePyramidGrab List[ConservativeBounds] = List[ConservativeBounds](32)
  private var activeDrawIndex int32
  private var activeDrawChunkIndex int32
  private var activeDamageRegion VulkanDamageRegion
  private var activeDamageClip PrimitiveClip
  private var activePartialFlag bool
  private var currentTarget VulkanOffscreenLayerTarget?
  private var currentOriginX float32
  private var currentOriginY float32
  private var layerDepth int32
  private var completedLayerSerial uint64
  private var timestampState VulkanDiagnosticTimestampState? = nil
  private var timestampSlot int32 = -1
  private var timestampContext VulkanDiagnosticTimestampContext
  private var currentDrawOrdinal uint32
  private var currentDrawClipChainId int32
  private var forceZeroScissor bool
  private var primitiveRecordOrdinal uint32
  private var primitiveRecordCount int32
  private var primitiveRecordPlan []uint32
  private var primitivePrepass bool
  private var primitivePrepared bool
  private var primitiveDescriptorBound bool
  private var primitiveDescriptorLayout VkPipelineLayout
  private var primitiveDescriptorSlot int32 = -1
  private var preparedClipFrame SceneFrame?
  private var preparedClipExtent VkExtent2D
  private var preparedClipSlot int32 = -1
  private var fallbackImage VkImage
  private var fallbackImageView VkImageView
  private var fallbackImageAllocation VulkanMemoryAllocation?
  private var fallbackSampler VkSampler
  private var fallbackImagePool VkDescriptorPool
  private var fallbackImageDescriptorSet VkDescriptorSet
  private var fallbackImageAccounted bool
  private var fallbackImageViewAccounted bool
  private var fallbackSamplerAccounted bool
  private var fallbackImagePoolAccounted bool
  private var fallbackImageSetAccounted bool
  private var fallbackImageInitialized bool
  private var fallbackImageRecorded bool
  private var fallbackStrokeBuffer VkBuffer
  private var fallbackStrokeAllocation VulkanMemoryAllocation?
  private var fallbackStrokePool VkDescriptorPool
  private var fallbackStrokeDescriptorSet VkDescriptorSet
  private var fallbackStrokeBufferAccounted bool
  private var fallbackStrokePoolAccounted bool
  private var fallbackStrokeSetAccounted bool
  private var recordPipelineChangeCount uint64
  private var recordDescriptorChangeCount uint64
  private var disposed bool

  internal prop ClipCapacity int32{ get -> clipStack.Length }

  internal prop PrimitiveFrameStats VulkanPrimitiveFrameStats{
    get -> primitiveFrameData.LastStats
  }
  internal prop TextFrameStats VulkanTextFrameStats{
    get -> textFrameData.LastStats
  }

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    colorFormat VkFormat,
    maxClipDepth int32,
    nativeImageResources VulkanImageResources?,
    expectedGeneration uint64,
    nativeMaxStorageBufferRange VkDeviceSize,
    nativePrimitiveState VulkanSharedPrimitiveState?,
    nativePrimitiveFrameSlotCount int32,
    nativeTextAtlases VulkanTextAtlasSet?,
    nativeObjectAccounting VulkanObjectAccounting?,
    nativeAllocator VulkanMemoryAllocator?) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan device is null", "nativeDevice")
      }
      if colorFormat != VkConstants.VK_FORMAT_R8G8B8A8_UNORM
        && colorFormat != VkConstants.VK_FORMAT_B8G8R8A8_UNORM{
          throw ArgumentException("Vulkan primitive renderer requires a UNORM RGBA target", "colorFormat")
        }
      if maxClipDepth <= 0 || maxClipDepth > Int32.MaxValue {
        throw ArgumentOutOfRangeException("maxClipDepth")
      }
      if nativeMaxStorageBufferRange == 0uL {
        throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange")
      }
      guard let sharedState = nativePrimitiveState else {
        throw ArgumentNullException("nativePrimitiveState")
      }
      if nativePrimitiveFrameSlotCount < 1 || nativePrimitiveFrameSlotCount > 2 {
        throw ArgumentOutOfRangeException("nativePrimitiveFrameSlotCount")
      }
      guard let sharedImages = nativeImageResources else {
        throw ArgumentNullException("nativeImageResources")
      }
      guard let suppliedAllocator = nativeAllocator else {
        throw ArgumentNullException("nativeAllocator")
      }
      if expectedGeneration == 0uL
        || sharedImages.Generation != expectedGeneration
        || sharedState.Generation != expectedGeneration{
          throw ArgumentOutOfRangeException("expectedGeneration")
        }
      if let suppliedAtlases = nativeTextAtlases {
        if suppliedAtlases.Generation != expectedGeneration {
          throw ArgumentOutOfRangeException("expectedGeneration")
        }
      }
      let pipelines = sharedState.PipelinesFor(colorFormat)
      this.device = nativeDevice
      this.dispatch = nativeDispatch
      this.targetFormat = colorFormat
      this.imageResources = sharedImages
      this.textAtlases = nativeTextAtlases
      this.primitiveState = sharedState
      this.primitivePipelines = pipelines
      this.pathFrameData = VulkanPathFrameData(device, dispatch, suppliedAllocator,
        sharedState.PathDescriptorSetLayout, nativeMaxStorageBufferRange,
        nativePrimitiveFrameSlotCount, nativeObjectAccounting)
      this.scissorTable = VulkanScissorTable(device, dispatch, suppliedAllocator,
        sharedState.ClipDescriptorSetLayout, nativeMaxStorageBufferRange,
        nativePrimitiveFrameSlotCount, nativeObjectAccounting)
      this.primitiveFrameData = VulkanPrimitiveFrameData(device, dispatch, suppliedAllocator,
        sharedState.PrimitiveDescriptorSetLayout, sharedState.EffectDataDescriptorSetLayout,
        nativeMaxStorageBufferRange, nativePrimitiveFrameSlotCount, nativeObjectAccounting)
      this.textFrameData = VulkanTextFrameData(device, dispatch, suppliedAllocator,
        sharedState.PrimitiveDescriptorSetLayout, nativeMaxStorageBufferRange,
        nativePrimitiveFrameSlotCount, nativeObjectAccounting)
      frameAllocator = suppliedAllocator
      primitiveFrameSlotCount = nativePrimitiveFrameSlotCount
      textFrameScaleX = 1.0F
      textFrameScaleY = 1.0F
      this.resourceGeneration = expectedGeneration
      maxStorageBufferRange = nativeMaxStorageBufferRange
      objectAccounting = nativeObjectAccounting
      pipelineLayout = pipelines.PipelineLayout
      blendPipelineLayout = pipelines.BlendPipelineLayout
      shaderEffectPipelineLayout = pipelines.ShaderEffectPipelineLayout
      backdropBlurPipelineLayout = pipelines.BackdropBlurPipelineLayout
      pathPipelineLayout = pipelines.PathPipelineLayout
      textPipelineLayout = pipelines.TextPipelineLayout
      this.clipStack = [maxClipDepth + 1]PrimitiveClip
      this.activeRectClipStack = [maxClipDepth + 1]int32
      this.layerStates = [MaxLayerDepth]VulkanLayerRenderState
      this.layerClipSnapshots = [MaxLayerDepth * (maxClipDepth + 1)]PrimitiveClip
      this.layerRectClipSnapshots = [MaxLayerDepth * (maxClipDepth + 1)]int32
      this.primitiveRecordPlan = [1]uint32
      this.pendingGradientStops = List[PendingGradientStops](8)
      this.usedEffectPrograms = List[ShaderEffectProgram](8)
      CreateFallbackDescriptors()
    }

  internal func SetLayerPool(value VulkanOffscreenLayerPool?) {
    if disposed {
      throw ObjectDisposedException("VulkanPrimitiveRenderer")
    }
    layerPool = value
  }

  internal func SetPrimitiveFrameSlot(value int32) {
    if value < 0 || value >= primitiveFrameSlotCount {
      throw ArgumentOutOfRangeException("value")
    }
    primitiveFrameSlot = value
  }

  internal func ConfigureLayerFrame(
    commandBuffer VkCommandBuffer,
    image VkImage,
    imageView VkImageView,
    extent VkExtent2D,
    completedSubmissionSerial uint64) {
      if disposed {
        throw ObjectDisposedException("VulkanPrimitiveRenderer")
      }
      if commandBuffer == VkCommandBuffer.Null || image == VkImage.Null || imageView == VkImageView.Null {
        throw ArgumentException("Vulkan layer frame target is invalid")
      }
      if extent.width == 0u || extent.height == 0u {
        throw ArgumentOutOfRangeException("extent")
      }
      rootCommandBuffer = commandBuffer
      rootImage = image
      rootImageView = imageView
      rootExtent = extent

      completedLayerSerial = completedSubmissionSerial
      rootLayout = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
    }
  internal func ConfigureTimestampRecording(
    state VulkanDiagnosticTimestampState?,
    slot int32,
    context VulkanDiagnosticTimestampContext) {
      timestampState = state
      timestampSlot = slot
      timestampContext = context
    }

  internal func ClearTimestampRecording() {
    timestampState = nil
    timestampSlot = -1
    timestampContext = VulkanDiagnosticTimestampContext{}
  }

  private func BeginLayerTimestamp(stage VulkanDiagnosticTimestampStage,
    pipelineStage VkPipelineStageFlags2) int32{
      if primitivePrepass {
        return -1
      }
      guard let state = timestampState else {
        return -1
      }
      return state.BeginTimestampScope(
        rootCommandBuffer, timestampSlot, stage, pipelineStage, timestampContext)
    }

  private func EndLayerTimestamp(handle int32,
    pipelineStage VkPipelineStageFlags2) {
      if primitivePrepass || handle < 0 {
        return
      }
      if let state = timestampState {
        state.EndTimestampScope(
          rootCommandBuffer, handle, pipelineStage, timestampContext)
      }
    }

  internal func ReserveImageReferences(frame SceneFrame) {
    if disposed {
      throw ObjectDisposedException("VulkanPrimitiveRenderer")
    }
    if frame == nil {
      throw ArgumentNullException("frame")
    }
    guard let resources = imageResources else {
      return
    }
    var index int32 = 0
    try {
      while index < frame.CachedImageCount {
        let image = frame.CachedImages[index]
        if image.ImageId.IsValid {
          resources.ReserveRecording(image.ImageId, resourceGeneration)
        }
        index++
      }
    } catch (error Exception) {
      var rollbackIndex int32 = 0
      while rollbackIndex < index {
        let image = frame.CachedImages[rollbackIndex]
        if image.ImageId.IsValid {
          try { resources.ReleaseRecording(image.ImageId, resourceGeneration) } catch (cleanup Exception) { }
        }
        rollbackIndex++
      }
      rethrow
    }
  }

  internal func ReleaseImageReferences(frame SceneFrame) {
    if frame == nil {
      return
    }
    guard let resources = imageResources else {
      return
    }
    var index int32 = 0
    while index < frame.CachedImageCount {
      let image = frame.CachedImages[index]
      if image.ImageId.IsValid {
        try { resources.ReleaseRecording(image.ImageId, resourceGeneration) } catch (cleanup Exception) { }
      }
      index++
    }
  }

  internal func PreparePrimitiveFrame(frame SceneFrame, extent VkExtent2D,
    scaleX float32, scaleY float32, completedSubmissionSerial uint64) VulkanPrimitiveFrameStats{
      if disposed {
        throw ObjectDisposedException("VulkanPrimitiveRenderer")
      }
      if frame == nil {
        throw ArgumentNullException("frame")
      }
      if extent.width == 0u || extent.height == 0u {
        throw ArgumentOutOfRangeException("extent")
      }
      if Single.IsNaN(scaleX) || Single.IsInfinity(scaleX) || scaleX <= 0.0F {
        throw ArgumentOutOfRangeException("scaleX")
      }
      if Single.IsNaN(scaleY) || Single.IsInfinity(scaleY) || scaleY <= 0.0F {
        throw ArgumentOutOfRangeException("scaleY")
      }
      EnsurePrimitivePlanCapacity(frame.DrawRefCount)
      let maximumRecordCount = ComputeMaximumAnalyticRecordCount(frame, scaleX, scaleY)
      primitivePrepass = true
      primitivePrepared = false
      primitiveRecordCount = 0
      primitiveRecordOrdinal = 0u
      currentDrawOrdinal = 0u
      currentDrawClipChainId = 0
      forceZeroScissor = false
      layerDepth = 0
      currentTarget = nil
      currentOriginX = 0.0F
      currentOriginY = 0.0F
      activeExtent = extent
      physicalExtent = extent
      clipStack[0] = FullClip()
      activeRectClipStack[0] = -1
      clipDepth = 1
      textFrameScaleX = scaleX
      textFrameScaleY = scaleY
      pendingGradientStops.Clear()
      usedEffectPrograms.Clear()
      try {
        if !Object.ReferenceEquals(preparedClipFrame, frame) || preparedClipSlot != primitiveFrameSlot {
          pathFrameData.Prepare(frame, primitiveFrameSlot, completedSubmissionSerial)
          scissorTable.BeginBuild(frame, pathFrameData.Buffer(primitiveFrameSlot),
            pathFrameData.WordCapacity(primitiveFrameSlot), primitiveFrameSlot, completedSubmissionSerial)
          preparedClipFrame = frame
          preparedClipExtent = extent
          preparedClipSlot = primitiveFrameSlot
        }
        let textClipOverrides = scissorTable.ResolveTextClipChains(frame, layerPool)
        textFrameData.Prepare(frame, primitiveFrameSlot, completedSubmissionSerial, textClipOverrides)
        pathStrokeFrameData?.Begin(frame.AnalyticPathBandCount, frame.ClipMaskCount)
        primitiveFrameData.BeginPrepare(primitiveFrameSlot, maximumRecordCount,
          frame.ShaderEffectDataByteCount, frame.ShaderEffectDataVersion,
          completedSubmissionSerial)
        primitiveFrameData.WriteEffectData(frame.ShaderEffectDataBytes,
          frame.ShaderEffectDataByteCount)
        var drawIndex int32 = 0
        while drawIndex < frame.DrawRefCount {
          currentDrawOrdinal = uint32(drawIndex)
          primitiveRecordPlan[drawIndex] = uint32(primitiveRecordCount)
          let reference = frame.DrawRefs[drawIndex]
          ProcessDraw(VkCommandBuffer.Null, reference, frame)
          drawIndex = drawIndex + 1
        }
        if clipDepth != 1 || layerDepth != 0 || currentTarget != nil {
          throw InvalidOperationException("Vulkan primitive prepass stack is not balanced")
        }
        FlushPendingGradientStops(frame)
        primitiveFrameData.FinishPrepare()
        PrepareStrokeMasks(frame)
        pathStrokeFrameData?.FinishPrepare(primitiveFrameSlot, completedSubmissionSerial)
        scissorTable.FinishPrepare(pathStrokeFrameData, scaleX, scaleY)
        primitivePrepared = true
        return primitiveFrameData.LastStats
      } catch (error Exception) {
        try { primitiveFrameData.Abort(primitiveFrameSlot) } catch (cleanup Exception) { }
        try { textFrameData.Abort(primitiveFrameSlot) } catch (cleanup Exception) { }
        try { pathStrokeFrameData?.Abort(primitiveFrameSlot) } catch (cleanup Exception) { }
        try { pathFrameData.Abort(primitiveFrameSlot) } catch (cleanup Exception) { }
        try { scissorTable.Abort(primitiveFrameSlot) } catch (cleanup Exception) { }
        textFrameScaleX = 1.0F
        textFrameScaleY = 1.0F
        primitivePrepared = false
        rethrow
      } finally {
        primitivePrepass = false
      }
    }

  internal func RecordPrimitiveFrameUpload(commandBuffer VkCommandBuffer) {
    if !primitivePrepared {
      throw InvalidOperationException("Vulkan primitive frame data was not prepared")
    }
    if !fallbackImageInitialized && fallbackImage != VkImage.Null {
      RecordFallbackImageInit(commandBuffer)
      fallbackImageRecorded = true
    }
    imageResources?.RecordExternalAcquires(commandBuffer)
    primitiveFrameData.RecordUpload(commandBuffer)
    textFrameData.RecordUpload(commandBuffer)
    pathFrameData.Record(commandBuffer)
    pathStrokeFrameData?.Record(commandBuffer)
    scissorTable.Record(commandBuffer)
  }

  internal func FlushPrimitiveFrameBeforeSubmit() VkResult {
    let primitiveResult = primitiveFrameData.FlushBeforeSubmit()
    let textResult = textFrameData.FlushBeforeSubmit()
    return if primitiveResult != VkConstants.VK_SUCCESS { primitiveResult } else { textResult }
  }

  internal func ValidatePrimitiveFrameSubmission(submissionSerial uint64) {
    primitivePipelines.StampShaderEffectSubmission(usedEffectPrograms, submissionSerial)
    primitiveFrameData.ValidateSubmission(primitiveFrameSlot, submissionSerial)
    textFrameData.ValidateSubmission(primitiveFrameSlot, submissionSerial)
    pathStrokeFrameData?.ValidateSubmission(submissionSerial)
  }

  internal func MarkPrimitiveFrameSubmitted(submissionSerial uint64) {
    primitivePipelines.StampShaderEffectSubmission(usedEffectPrograms, submissionSerial)
    usedEffectPrograms.Clear()
    primitiveFrameData.MarkSubmitted(primitiveFrameSlot, submissionSerial)
    textFrameData.MarkSubmitted(primitiveFrameSlot, submissionSerial)
    pathStrokeFrameData?.MarkSubmitted(primitiveFrameSlot, submissionSerial)
    if fallbackImageRecorded {
      fallbackImageInitialized = true
      fallbackImageRecorded = false
    }
    primitivePrepared = false
    textFrameScaleX = 1.0F
    textFrameScaleY = 1.0F
  }

  internal func ReconcilePrimitiveFrameSubmitted(submissionSerial uint64) {
    primitivePipelines.StampShaderEffectSubmission(usedEffectPrograms, submissionSerial)
    usedEffectPrograms.Clear()
    primitiveFrameData.ReconcileSubmitted(primitiveFrameSlot, submissionSerial)
    textFrameData.ReconcileSubmitted(primitiveFrameSlot, submissionSerial)
    pathStrokeFrameData?.MarkSubmitted(primitiveFrameSlot, submissionSerial)
    if fallbackImageRecorded {
      fallbackImageInitialized = true
      fallbackImageRecorded = false
    }
    primitivePrepared = false
    textFrameScaleX = 1.0F
    textFrameScaleY = 1.0F
  }

  internal func AbortPrimitiveFrame() {
    usedEffectPrograms.Clear()
    fallbackImageRecorded = false
    try {
      pathStrokeFrameData?.Abort(primitiveFrameSlot)
      try {
        primitiveFrameData.Abort(primitiveFrameSlot)
      } finally {
        textFrameData.Abort(primitiveFrameSlot)
      }
    } finally {
      primitivePrepared = false
      textFrameScaleX = 1.0F
      textFrameScaleY = 1.0F
    }
  }

  internal func CollectPrimitiveFrame(completedSubmissionSerial uint64) {
    primitiveFrameData.Collect(completedSubmissionSerial)
    textFrameData.Collect(completedSubmissionSerial)
    pathStrokeFrameData?.Collect(completedSubmissionSerial)
    primitiveState.Collect(completedSubmissionSerial)
  }

  internal func RecordInsideRendering(
    commandBuffer VkCommandBuffer,
    frame SceneFrame,
    extent VkExtent2D) VulkanPrimitiveRecordResult -> RecordInsideRendering(commandBuffer, frame, extent,
      VulkanDamageRegion{
        X: 0,
        Y: 0,
        Width: int32(extent.width),
        Height: int32(extent.height),
      }, false)

  internal func RecordInsideRendering(
    commandBuffer VkCommandBuffer,
    frame SceneFrame,
    extent VkExtent2D,
    damage VulkanDamageRegion,
    partial bool) VulkanPrimitiveRecordResult{
      if disposed {
        throw ObjectDisposedException("VulkanPrimitiveRenderer")
      }
      if commandBuffer == VkCommandBuffer.Null {
        throw ArgumentException("Command buffer is null", "commandBuffer")
      }
      if extent.width == 0u || extent.height == 0u {
        throw ArgumentOutOfRangeException("extent")
      }
      if uint64(extent.width) > uint64(Int32.MaxValue)
        || uint64(extent.height) > uint64(Int32.MaxValue) {
          throw ArgumentOutOfRangeException("extent")
        }
      if frame == nil {
        throw ArgumentNullException("frame")
      }
      if frame.ActiveChunk >= 0 {
        throw InvalidOperationException("Vulkan primitive renderer requires a closed scene frame")
      }
      if !primitivePrepared || primitiveFrameData.PreparedSlot != primitiveFrameSlot
        || textFrameData.PreparedSlot != primitiveFrameSlot{
          throw InvalidOperationException("Vulkan primitive and text frame data must be prepared before scene recording")
        }
      if rootCommandBuffer != commandBuffer || rootImage == VkImage.Null || rootImageView == VkImageView.Null {
        throw InvalidOperationException("Vulkan layer frame target was not configured")
      }
      if rootExtent.width != extent.width || rootExtent.height != extent.height {
        throw InvalidOperationException("Vulkan layer frame extent changed after configuration")
      }
      if damage.IsEmpty || damage.X < 0 || damage.Y < 0
        || damage.Right > int32(extent.width)
        || damage.Bottom > int32(extent.height) {
          throw ArgumentOutOfRangeException("damage")
        }

      reuseBackdrops = partial
      activePartialFlag = partial
      activeBackdropPyramid = nil
      boundBackdropPyramid = nil
      dirtyRectsSincePyramidGrab.Clear()
      layerPool?.DiscardBackdrops(frame, !partial)
      layerDepth = 0
      currentTarget = nil
      currentOriginX = 0.0F
      currentOriginY = 0.0F
      activePipeline = VkPipeline.Null
      boundDescriptorLayout = VkPipelineLayout.Null
      clipDescriptorLayout = VkPipelineLayout.Null
      clipDescriptorBound = false
      clipDescriptorSlot = -1
      currentDrawOrdinal = 0u
      currentDrawClipChainId = 0
      forceZeroScissor = false
      primitiveRecordOrdinal = 0u
      sampledDescriptorBound = false
      sampledTarget = nil
      sampledImageId = ResourceId{}
      sampledSamplerId = ResourceId{}
      sampledSamplerMode = VulkanImageSamplerMode.Nearest
      sampledGeneration = 0uL
      pathDescriptorBound = false
      strokeDescriptorBound = false
      textDescriptorBound = false
      textAtlasId = ResourceId{}
      textInstanceDescriptorBound = false
      textInstanceDescriptorLayout = VkPipelineLayout.Null
      textInstanceDescriptorSlot = -1
      recordPipelineChangeCount = 0uL
      recordDescriptorChangeCount = 0uL
      ResetPrimitiveBatching()
      if !Object.ReferenceEquals(preparedClipFrame, frame) || preparedClipSlot != primitiveFrameSlot {
        throw InvalidOperationException("Vulkan clip frame data must be prepared before scene recording")
      }
      var viewport = VkViewport{}
      viewport.x = 0.0F
      viewport.y = 0.0F
      viewport.width = float32(extent.width)
      viewport.height = float32(extent.height)
      viewport.minDepth = 0.0F
      viewport.maxDepth = 1.0F
      let setViewport = dispatch.vkCmdSetViewport
      setViewport(commandBuffer, 0u, 1u, &viewport)
      let baseClip = PrimitiveClip{
        Left: damage.X,
        Top: damage.Y,
        Right: damage.Right,
        Bottom: damage.Bottom,
      }
      activeExtent = extent
      physicalExtent = extent
      clipStack[0] = baseClip
      activeDamageRegion = damage
      activeDamageClip = baseClip
      activeRectClipStack[0] = -1
      clipDepth = 1
      SetScissor(commandBuffer, baseClip)

      var drawIndex int32 = 0
      var chunkIndex int32 = 0
      var validatedChunkIndex int32 = -1
      var skippedLayerDepth int32 = 0
      while drawIndex < frame.DrawRefCount {
        while chunkIndex < frame.ChunkCount
          && drawIndex >= frame.Chunks[chunkIndex].FirstDraw
        +frame.Chunks[chunkIndex].DrawCount{
          if validatedChunkIndex != chunkIndex {
            ValidateChunk(frame, frame.Chunks[chunkIndex])
            validatedChunkIndex = chunkIndex
          }
          chunkIndex = chunkIndex + 1
        }
        if chunkIndex >= frame.ChunkCount
          || drawIndex < frame.Chunks[chunkIndex].FirstDraw{
            throw InvalidOperationException("Vulkan scene draw reference is outside its chunk")
          }
        if validatedChunkIndex != chunkIndex {
          ValidateChunk(frame, frame.Chunks[chunkIndex])
          validatedChunkIndex = chunkIndex
        }
        let reference = frame.DrawRefs[drawIndex]
        let kind = reference.Kind
        if skippedLayerDepth > 0 {
          if kind == SceneDrawKind.LayerBegin {
            skippedLayerDepth = skippedLayerDepth + 1
          } else if kind == SceneDrawKind.LayerEnd {
            skippedLayerDepth = skippedLayerDepth - 1
          }
        } else if kind == SceneDrawKind.LayerBegin
          && (VulkanGpuExperiments.Selected == VulkanGpuExperiment.NoLayers
            || (partial && layerDepth == 0 && !LayerIntersectsDamage(frame, reference.Index, damage))) {
            skippedLayerDepth = 1
          } else if !partial || layerDepth > 0
          || kind == SceneDrawKind.RectClipBegin || kind == SceneDrawKind.RectClipEnd
          || kind == SceneDrawKind.LayerBegin || kind == SceneDrawKind.LayerEnd
          || (kind == SceneDrawKind.GeneratorEffect
            ? LayerIntersectsDamage(frame, reference.Index, damage)
            : ChunkIntersectsDamage(frame.Chunks[chunkIndex], damage)) {
            currentDrawOrdinal = uint32(drawIndex)
            activeDrawIndex = drawIndex
            activeDrawChunkIndex = chunkIndex
            primitiveRecordOrdinal = primitiveRecordPlan[drawIndex]
            ProcessDraw(commandBuffer, reference, frame)
            if activeBackdropPyramid != nil
              && kind != SceneDrawKind.BackdropBlur
              && kind != SceneDrawKind.Transform
              && kind != SceneDrawKind.RectClipBegin
              && kind != SceneDrawKind.RectClipEnd {
              let drawnBounds = if kind == SceneDrawKind.GeneratorEffect || kind == SceneDrawKind.LayerBegin {
                frame.Layer(reference.Index).Bounds
              } else if kind != SceneDrawKind.LayerEnd {
                frame.Chunks[chunkIndex].Bounds
              } else { ConservativeBounds{} }
              AddDirtyRect(dirtyRectsSincePyramidGrab, drawnBounds)
            }
          }
        drawIndex = drawIndex + 1
      }

      while chunkIndex < frame.ChunkCount {
        ValidateChunk(frame, frame.Chunks[chunkIndex])
        chunkIndex = chunkIndex + 1
      }

      if clipDepth != 1 {
        throw InvalidOperationException("Vulkan primitive clip stack is not balanced")
      }
      if layerDepth != 0 || currentTarget != nil {
        throw InvalidOperationException("Vulkan layer stack is not balanced")
      }
      FlushPendingPrimitiveDraw(commandBuffer)
      if activeBackdropPyramid != nil {
        layerPool?.ReleasePyramidForReuse(activeBackdropPyramid)
        activeBackdropPyramid = nil
        boundBackdropPyramid = nil
        dirtyRectsSincePyramidGrab.Clear()
      }
      return VulkanPrimitiveRecordResult{
        drawCallCount: recordDrawCallCount,
        pipelineChangeCount: recordPipelineChangeCount,
        descriptorChangeCount: recordDescriptorChangeCount,
      }
    }

  private func ProcessDraw(commandBuffer VkCommandBuffer, reference DrawRef, frame SceneFrame) {
    if (VulkanGpuExperiments.Selected == VulkanGpuExperiment.NoText && reference.Kind == SceneDrawKind.CachedTextSegment)
      || (VulkanGpuExperiments.Selected == VulkanGpuExperiment.NoShadows && reference.Kind == SceneDrawKind.Shadow)
      || (VulkanGpuExperiments.Selected == VulkanGpuExperiment.NoImages && reference.Kind == SceneDrawKind.CachedImage)
      || (VulkanGpuExperiments.Selected == VulkanGpuExperiment.NoLayers
          && (reference.Kind == SceneDrawKind.GeneratorEffect || reference.Kind == SceneDrawKind.BackdropBlur)) {
      return
    }
    currentDrawClipChainId = reference.ClipChainId
    switch reference.Kind {
      case SceneDrawKind.SolidBox {
        RequireRecordIndex(reference.Index, frame.SolidBoxCount, "solid box index")
        let value = frame.SolidBoxes[reference.Index]
        EmitSolid(commandBuffer, activeExtent, value.Bounds, 0.0F, 0.0F, 0.0F, 0.0F,
          0.0F, 0.0F, value.Color, value.Opacity, value.TransformIndex, frame, value.SnapToPixels)
      }
      case SceneDrawKind.RoundedBox {
        RequireRecordIndex(reference.Index, frame.RoundedBoxCount, "rounded box index")
        let value = frame.RoundedBoxes[reference.Index]
        EmitSolid(commandBuffer, activeExtent, value.Bounds, value.RadiusTopLeft,
          value.RadiusTopRight, value.RadiusBottomRight, value.RadiusBottomLeft,
          value.OpaqueBorderWidth, value.OpaqueBorderHeight, value.Color, value.Opacity,
          value.TransformIndex, frame)
      }
      case SceneDrawKind.PerEdgeBorder {
        RequireRecordIndex(reference.Index, frame.PerEdgeBorderCount, "border index")
        EmitBorder(commandBuffer, activeExtent, frame.PerEdgeBorders[reference.Index], frame)
      }
      case SceneDrawKind.LinearGradient {
        RequireRecordIndex(reference.Index, frame.LinearGradientCount, "linear gradient index")
        EmitLinear(commandBuffer, activeExtent, frame.LinearGradients[reference.Index], frame)
      }
      case SceneDrawKind.RadialGradient {
        RequireRecordIndex(reference.Index, frame.RadialGradientCount, "radial gradient index")
        EmitRadial(commandBuffer, activeExtent, frame.RadialGradients[reference.Index], frame)
      }
      case SceneDrawKind.RectClipBegin {
        RequireRecordIndex(reference.Index, frame.RectClipCount, "clip index")
        ValidateRectClip(frame, frame.RectClips[reference.Index], activeExtent)
        PushClip(reference.Index)
      }
      case SceneDrawKind.RectClipEnd {
        RequireRecordIndex(reference.Index, frame.RectClipCount, "clip index")
        ValidateRectClip(frame, frame.RectClips[reference.Index], activeExtent)
        PopClip()
      }
      case SceneDrawKind.Underline {
        RequireRecordIndex(reference.Index, frame.UnderlineCount, "underline index")
        let value = frame.Underlines[reference.Index]
        ValidateRadius(value.Thickness)
        EmitSolid(commandBuffer, activeExtent, value.Bounds, 0.0F, 0.0F, 0.0F, 0.0F,
          0.0F, 0.0F, value.Color, 1.0F, value.TransformIndex, frame)
      }
      case SceneDrawKind.LayerBegin {
        RequireRecordIndex(reference.Index, frame.LayerCount, "layer index")
        BeginLayer(commandBuffer, frame.Layer(reference.Index), frame, reference.Index)
      }
      case SceneDrawKind.LayerEnd {
        RequireRecordIndex(reference.Index, frame.LayerCount, "layer index")
        EndLayer(commandBuffer, frame.Layer(reference.Index), frame, reference.Index)
      }
      case SceneDrawKind.GeneratorEffect {
        RequireRecordIndex(reference.Index, frame.LayerCount, "generator effect index")
        EmitShaderEffectLayer(commandBuffer, activeExtent, frame.Layer(reference.Index),
          nil, nil, frame, reference.Index, true)
      }
      case SceneDrawKind.Transform {
        RequireRecordIndex(reference.Index, frame.TransformCount, "transform index")
        ResolveTransform(frame, reference.Index)
      }
      case SceneDrawKind.CachedImage {
        RequireRecordIndex(reference.Index, frame.CachedImageCount, "cached image index")
        EmitImage(commandBuffer, activeExtent, frame.CachedImages[reference.Index], frame)
      }
      case SceneDrawKind.CachedTextSegment {
        RequireRecordIndex(reference.Index, frame.CachedTextSegmentCount, "cached text segment index")
        EmitTextSegment(commandBuffer, activeExtent, frame.CachedTextSegments[reference.Index],
          reference.ClipChainId, frame)
      }
      case SceneDrawKind.AnalyticPathBand {
        RequireRecordIndex(reference.Index, frame.AnalyticPathBandCount, "analytic path band index")
        if primitivePrepass {
          let _ = ActiveScissorChainId()
          if frame.AnalyticPathBands[reference.Index].Stroke.Width > 0.0F {
            PrepareStroke(reference.Index, false, frame)
          }
        } else {
          EmitPath(commandBuffer, activeExtent, frame.AnalyticPathBands[reference.Index], frame, reference.Index)
        }
      }
      case SceneDrawKind.Shadow {
        RequireRecordIndex(reference.Index, frame.ShadowCount, "shadow index")
        EmitShadow(commandBuffer, activeExtent, frame.Shadows[reference.Index], frame)
      }
      case SceneDrawKind.BackdropBlur {
        RequireRecordIndex(reference.Index, frame.BackdropBlurCount, "backdrop blur index")
        EmitBackdropBlurDraw(commandBuffer, activeExtent, frame.BackdropBlurs[reference.Index], frame)
      }
      default {
        throw NotSupportedException("Vulkan primitive renderer received an unknown draw kind")
      }
    }
  }

  private func LayerIntersectsDamage(frame SceneFrame, index int32,
    damage VulkanDamageRegion) bool{
      RequireRecordIndex(index, frame.LayerCount, "layer index")
      let layer = frame.Layer(index)
      return layer.OriginX + float32(layer.ExtentWidth) > float32(damage.X)
        && layer.OriginX < float32(damage.Right)
        && layer.OriginY + float32(layer.ExtentHeight) > float32(damage.Y)
        && layer.OriginY < float32(damage.Bottom)
    }

  private func ChunkIntersectsDamage(chunk SceneChunk, damage VulkanDamageRegion) bool {
    if chunk.Bounds.IsEmpty {
      return false
    }
    return chunk.Bounds.Right > float32(damage.X)
      && chunk.Bounds.X < float32(damage.Right)
      && chunk.Bounds.Bottom > float32(damage.Y)
      && chunk.Bounds.Y < float32(damage.Bottom)
  }

  private func EnsurePrimitivePlanCapacity(required int32) {
    if required < 0 || required > Int32.MaxValue - 1 {
      throw ArgumentOutOfRangeException("draw count")
    }
    let needed = required + 1
    if needed <= primitiveRecordPlan.Length {
      return
    }
    primitiveRecordPlan = GrowArray(primitiveRecordPlan,
      primitiveRecordPlan.Length, needed, 8)
  }
  private func ComputeMaximumAnalyticRecordCount(frame SceneFrame, scaleX float32, scaleY float32) uint64 {
    if frame.DrawRefCount < 0 || frame.DrawRefCount > Int32.MaxValue {
      throw ArgumentOutOfRangeException("draw count")
    }
    var total uint64 = 0uL
    var index int32 = 0
    while index < frame.DrawRefCount {
      let reference = frame.DrawRefs[index]
      let kind = reference.Kind
      var count uint64 = 0uL
      switch kind {
        case SceneDrawKind.SolidBox {
          RequireRecordIndex(reference.Index, frame.SolidBoxCount, "solid box index")
          count = 1uL
        }
        case SceneDrawKind.RoundedBox {
          RequireRecordIndex(reference.Index, frame.RoundedBoxCount, "rounded box index")
          count = 1uL
        }
        case SceneDrawKind.PerEdgeBorder {
          RequireRecordIndex(reference.Index, frame.PerEdgeBorderCount, "border index")
          let value = frame.PerEdgeBorders[reference.Index]
          count = if value.Style == uint32(int32(BorderStyle.Solid)) { 4uL } else { 1uL }
        }
        case SceneDrawKind.LinearGradient {
          RequireRecordIndex(frame.DrawRefs[index].Index, frame.LinearGradientCount, "linear gradient index")
          let value = frame.LinearGradients[frame.DrawRefs[index].Index]
          ValidateGradientStops(frame, value.StopStart, value.StopCount)
          count = GradientRecordCount(value.StopCount)
        }
        case SceneDrawKind.RadialGradient {
          RequireRecordIndex(frame.DrawRefs[index].Index, frame.RadialGradientCount, "radial gradient index")
          let value = frame.RadialGradients[frame.DrawRefs[index].Index]
          ValidateGradientStops(frame, value.StopStart, value.StopCount)
          count = GradientRecordCount(value.StopCount)
        }
        case SceneDrawKind.Underline {
          RequireRecordIndex(reference.Index, frame.UnderlineCount, "underline index")
          count = 1uL
        }
        case SceneDrawKind.LayerBegin {
          let layer = frame.Layer(frame.DrawRefs[index].Index)
          let radius = BackdropBlurRadius(layer, frame)
          if radius > 0.0F {
            count = 3uL + uint64(MathF.Ceiling(MathF.Log2(MathF.Max(1.0F, radius * scaleX))))
              + uint64(MathF.Ceiling(MathF.Log2(MathF.Max(1.0F, radius * scaleY))))
          }
        }
        case SceneDrawKind.LayerEnd {
          let layer = frame.Layer(reference.Index)
          count = layer.EffectIndex >= 0 ? 2uL : 1uL
        }
        case SceneDrawKind.GeneratorEffect { count = 2uL }
        case SceneDrawKind.BackdropBlur {
          RequireRecordIndex(reference.Index, frame.BackdropBlurCount, "backdrop blur index")
          count = 1uL
        }
        case SceneDrawKind.CachedImage { count = 1uL }
        case SceneDrawKind.Shadow { count = 1uL }
        default { count = 0uL }
      }
      if count > 0uL {
        if total > uint64(Int32.MaxValue) - count {
          throw ArgumentOutOfRangeException("draw count")
        }
        total = total + count
      }
      index = index + 1
    }
    return if total == 0uL { 1uL } else { total }
  }

  private func ValidateBorrowedBackdrop(
    record LayerRecord) VulkanOffscreenLayerTarget? {
      if (record.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) == 0u {
        return nil
      }
      if record.EffectIndex < 0
        || (record.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) == 0u {
          throw InvalidOperationException(
            "Vulkan borrowed backdrop requires a sampling effect")
        }
      if layerDepth <= 0 {
        throw InvalidOperationException(
          "Vulkan borrowed backdrop has no outer layer")
      }
      let outer = layerStates[layerDepth - 1]
      let outerHasBackdrop = outer.Record.BlendMode != 0u
        || (outer.Record.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u
      if !outerHasBackdrop {
        throw InvalidOperationException(
          "Vulkan borrowed backdrop outer layer has no backdrop")
      }
      if outer.Record.OriginX != record.OriginX
        || outer.Record.OriginY != record.OriginY
        || outer.Record.ExtentWidth != record.ExtentWidth
        || outer.Record.ExtentHeight != record.ExtentHeight{
          throw InvalidOperationException(
            "Vulkan borrowed backdrop geometry does not match outer layer")
        }
      if primitivePrepass {
        return nil
      }
      guard let backdrop = outer.BackdropTarget else {
        throw InvalidOperationException(
          "Vulkan borrowed backdrop target is unavailable")
      }
      return backdrop
    }

  private func BeginLayer(
    commandBuffer VkCommandBuffer,
    record LayerRecord,
    frame SceneFrame, layerIndex int32) {
      guard let pool = layerPool else {
        throw NotSupportedException("Vulkan layer pool is unavailable")
      }
      let borrowedBackdrop = ValidateBorrowedBackdrop(record)
      let canonical = frame.Layers[layerIndex]
      let canonicalOriginX = canonical.ReferenceIndex >= 0
      ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginX: canonical.OriginX
      let canonicalOriginY = canonical.ReferenceIndex >= 0
      ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginY: canonical.OriginY
      let ditherOffsetX = record.OriginX - canonicalOriginX
      let ditherOffsetY = record.OriginY - canonicalOriginY
      if !primitivePrepass {
        FlushPendingPrimitiveDraw(commandBuffer)
      }
      if primitivePrepass {
        if layerDepth >= layerStates.Length {
          throw InvalidOperationException("Vulkan layer depth exceeded")
        }
        if record.ExtentWidth == 0u || record.ExtentHeight == 0u {
          throw ArgumentOutOfRangeException("layer extent")
        }
        BlurBackdrop(commandBuffer, record, frame, nil)
        let state = VulkanLayerRenderState{
          Record: record,
          Target: pool.PreparedLayer(layerIndex),
          BackdropTarget: pool.PreparedLayer(layerIndex, true),
          ParentTarget: currentTarget,
          ParentOriginX: currentOriginX,
          ParentOriginY: currentOriginY,
          ParentDitherOffsetX: currentDitherOffsetX,
          ParentDitherOffsetY: currentDitherOffsetY,
          ParentExtent: activeExtent,
          ParentPhysicalExtent: physicalExtent,
          ParentClipDepth: clipDepth,
          ClipSnapshotOffset: layerDepth * clipStack.Length,
          TimestampHandle: -1,
        }
        var snapshotIndex int32 = 0
        while snapshotIndex < clipDepth {
          layerClipSnapshots[state.ClipSnapshotOffset + snapshotIndex] = clipStack[snapshotIndex]
          layerRectClipSnapshots[state.ClipSnapshotOffset + snapshotIndex] = activeRectClipStack[snapshotIndex]
          snapshotIndex++
        }
        layerStates[layerDepth] = state
        layerDepth = layerDepth + 1
        currentTarget = nil
        currentOriginX = record.OriginX
        currentOriginY = record.OriginY
        currentDitherOffsetX = ditherOffsetX
        currentDitherOffsetY = ditherOffsetY
        activeExtent = VkExtent2D{ width: record.ExtentWidth, height: record.ExtentHeight }
        physicalExtent = pool.LayerExtent(layerIndex)
        var clipIndex int32 = 0
        while clipIndex < clipDepth {
          clipStack[clipIndex] = TranslateClip(
            layerClipSnapshots[state.ClipSnapshotOffset + clipIndex],
            record.OriginX - state.ParentOriginX,
            record.OriginY - state.ParentOriginY,
            activeExtent)
          clipIndex++
        }
        return
      }
      if layerDepth >= layerStates.Length {
        throw InvalidOperationException("Vulkan layer depth exceeded")
      }
      if record.ExtentWidth == 0u || record.ExtentHeight == 0u {
        throw ArgumentOutOfRangeException("layer extent")
      }
      let borrowsParentBackdrop =
      (record.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u
      let preservesBackdrop = (record.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
      let backdropOnly = BackdropBlurRadius(record, frame) > 0.0F
        && frame.ShaderEffects[record.EffectIndex].Program == BackdropBlurEffect.Shared
      let cached = if backdropOnly && reuseBackdrops && pool.LayerResolutionShift == 0
        && pool.FindBackdrop(record, true) != nil {
        pool.FindBackdrop(record, acquire: true)
      } else { nil }
      let target = cached ?? pool.AcquireLayer(layerIndex)
      var retainBackdrop = cached != nil
      let needsBackdrop = preservesBackdrop || record.BlendMode != 0u
        || (record.EffectIndex >= 0
            && (record.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u)
      let backdropTarget = if cached != nil {
        pool.FindBackdrop(record, true, true)
      } else if borrowsParentBackdrop {
        borrowedBackdrop
      } else if needsBackdrop {
        pool.AcquireLayer(layerIndex, true)
      } else { nil }
      pool.RecordLayerPass(uint64(record.ExtentWidth), uint64(record.ExtentHeight))
      var state = VulkanLayerRenderState{
        Record: record,
        Target: target,
        BackdropTarget: backdropTarget,
        ParentTarget: currentTarget,
        ParentOriginX: currentOriginX,
        ParentOriginY: currentOriginY,
        ParentDitherOffsetX: currentDitherOffsetX,
        ParentDitherOffsetY: currentDitherOffsetY,
        ParentExtent: activeExtent,
        ParentPhysicalExtent: physicalExtent,
        ParentClipDepth: clipDepth,
        ClipSnapshotOffset: layerDepth * clipStack.Length,
        TimestampHandle: -1,
      }
      var snapshotIndex int32 = 0
      while snapshotIndex < clipDepth {
        layerClipSnapshots[state.ClipSnapshotOffset + snapshotIndex] = clipStack[snapshotIndex]
        layerRectClipSnapshots[state.ClipSnapshotOffset + snapshotIndex] = activeRectClipStack[snapshotIndex]
        snapshotIndex = snapshotIndex + 1
      }
      let endRendering = dispatch.vkCmdEndRendering
      endRendering(commandBuffer)
      ClearSampledDescriptor()
      if activeBackdropPyramid != nil {
        pool.ReleasePyramidForReuse(activeBackdropPyramid)
        activeBackdropPyramid = nil
        boundBackdropPyramid = nil
        dirtyRectsSincePyramidGrab.Clear()
      }
      if needsBackdrop && !borrowsParentBackdrop && cached == nil {
        guard let capturedBackdrop = backdropTarget else {
          throw InvalidOperationException("Vulkan layer backdrop target is unavailable")
        }
        let effectHandle = BeginLayerTimestamp(
          VulkanDiagnosticTimestampStage.Effects,
          VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
        CopyBackdrop(commandBuffer, record, capturedBackdrop)
        EndLayerTimestamp(effectHandle, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
      }
      if needsBackdrop && BackdropBlurRadius(record, frame) > 0.0F && cached == nil {
        let blurred = BlurBackdrop(commandBuffer, record, frame, backdropTarget, backdropOnly,
          backdropOnly ? target : nil)
        if backdropOnly {
          retainBackdrop = blurred == target
          if blurred != target {
            guard let source = blurred else {
              throw InvalidOperationException("Vulkan layer backdrop source is unavailable")
            }
            let effectHandle = BeginLayerTimestamp(
              VulkanDiagnosticTimestampStage.Effects,
              VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
            CopyBackdropCapture(commandBuffer, source, target)
            EndLayerTimestamp(effectHandle, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
          }
        } else {
          state.BackdropTarget = blurred
          if blurred != backdropTarget { state.Record.Flags &= ~uint32(LayerRecordFlags.BorrowsParentBackdrop) }
        }
      }
      guard let layerTarget = state.Target else {
        throw InvalidOperationException("Vulkan layer target is unavailable")
      }
      if state.Target == state.BackdropTarget { state.BackdropTarget = nil }
      if backdropOnly && retainBackdrop {
        layerTarget.RetainedBackdrop = record
        layerTarget.RetainedBackdropSource = false
        if let backdrop = state.BackdropTarget {
          backdrop.RetainedBackdrop = record
          backdrop.RetainedBackdropSource = true
        }
      }
      if preservesBackdrop {
        let effectHandle = BeginLayerTimestamp(
          VulkanDiagnosticTimestampStage.Effects,
          VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
        CopyBackdrop(commandBuffer, record, layerTarget)
        EndLayerTimestamp(effectHandle, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
      }
      layerTarget.TransitionToColorAttachment(commandBuffer)
      state.TimestampHandle = BeginLayerTimestamp(
        VulkanDiagnosticTimestampStage.Offscreen,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      BeginLayerRendering(commandBuffer, layerTarget.ContentExtent, layerTarget.ImageView,
        backdropOnly || preservesBackdrop)
      currentTarget = layerTarget
      currentOriginX = record.OriginX
      currentOriginY = record.OriginY
      currentDitherOffsetX = ditherOffsetX
      currentDitherOffsetY = ditherOffsetY
      activeExtent = VkExtent2D{ width: record.ExtentWidth, height: record.ExtentHeight }
      physicalExtent = layerTarget.ContentExtent
      var clipIndex int32 = 0
      while clipIndex < clipDepth {
        clipStack[clipIndex] = TranslateClip(
          layerClipSnapshots[state.ClipSnapshotOffset + clipIndex],
          record.OriginX - state.ParentOriginX,
          record.OriginY - state.ParentOriginY,
          activeExtent)
        clipIndex = clipIndex + 1
      }
      if (record.Flags & uint32(LayerRecordFlags.ExpandedBackdropCapture)) != 0u {
        let clip = PrimitiveClip{
          Left: int32(MathF.Floor(record.Bounds.X - record.OriginX)),
          Top: int32(MathF.Floor(record.Bounds.Y - record.OriginY)),
          Right: int32(MathF.Ceiling(record.Bounds.Right - record.OriginX)),
          Bottom: int32(MathF.Ceiling(record.Bounds.Bottom - record.OriginY)),
        }
        clipStack[0] = clip
        for index in 1 ... clipDepth {
          clipStack[index] = Intersect(clipStack[index], clip)
        }
      } else if record.EffectIndex >= 0 || needsBackdrop {
        clipStack[0] = FullClip()
      }
      layerStates[layerDepth] = state
      layerDepth = layerDepth + 1
      SetLayerViewport(commandBuffer)
      SetScissor(commandBuffer, clipStack[clipDepth - 1])
    }

  private func EndLayer(
    commandBuffer VkCommandBuffer,
    record LayerRecord,
    frame SceneFrame,
    layerIndex int32) {
      if layerDepth <= 0 {
        throw InvalidOperationException("Vulkan layer stack underflow")
      }
      let state = layerStates[layerDepth - 1]
      if state.Record.OffscreenTargetId.Kind != record.OffscreenTargetId.Kind
        || state.Record.OffscreenTargetId.LogicalId != record.OffscreenTargetId.LogicalId
        || state.Record.OffscreenTargetId.Version != record.OffscreenTargetId.Version{
          throw InvalidOperationException("Vulkan layer record does not match layer stack")
        }
      if !primitivePrepass {
        FlushPendingPrimitiveDraw(commandBuffer)
      }
      if primitivePrepass {
        layerDepth = layerDepth - 1
        currentTarget = state.ParentTarget
        currentOriginX = state.ParentOriginX
        currentOriginY = state.ParentOriginY
        currentDitherOffsetX = state.ParentDitherOffsetX
        currentDitherOffsetY = state.ParentDitherOffsetY
        activeExtent = state.ParentExtent
        physicalExtent = state.ParentPhysicalExtent
        clipDepth = state.ParentClipDepth
        var clipIndex int32 = 0
        while clipIndex < clipDepth {
          clipStack[clipIndex] = layerClipSnapshots[state.ClipSnapshotOffset + clipIndex]
          activeRectClipStack[clipIndex] = layerRectClipSnapshots[state.ClipSnapshotOffset + clipIndex]
          clipIndex++
        }
        EmitLayer(commandBuffer, activeExtent, state.Record, state.Target, state.BackdropTarget, frame, layerIndex)
        return
      }
      guard let target = state.Target else {
        throw InvalidOperationException("Vulkan layer target is unavailable")
      }
      let borrowedBackdrop =
      (state.Record.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u
      let endRendering = dispatch.vkCmdEndRendering
      endRendering(commandBuffer)
      ClearSampledDescriptor()
      if activeBackdropPyramid != nil {
        layerPool?.ReleasePyramidForReuse(activeBackdropPyramid)
        activeBackdropPyramid = nil
        boundBackdropPyramid = nil
        dirtyRectsSincePyramidGrab.Clear()
      }
      EndLayerTimestamp(
        state.TimestampHandle,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      target.TransitionToShaderRead(commandBuffer)
      if !borrowedBackdrop {
        if let backdrop = state.BackdropTarget {
          backdrop.TransitionToShaderRead(commandBuffer)
        }
      }
      layerDepth = layerDepth - 1
      currentTarget = state.ParentTarget
      currentOriginX = state.ParentOriginX
      currentOriginY = state.ParentOriginY
      currentDitherOffsetX = state.ParentDitherOffsetX
      currentDitherOffsetY = state.ParentDitherOffsetY
      activeExtent = state.ParentExtent
      physicalExtent = state.ParentPhysicalExtent
      clipDepth = state.ParentClipDepth
      var clipIndex int32 = 0
      while clipIndex < clipDepth {
        clipStack[clipIndex] = layerClipSnapshots[state.ClipSnapshotOffset + clipIndex]
        activeRectClipStack[clipIndex] = layerRectClipSnapshots[state.ClipSnapshotOffset + clipIndex]
        clipIndex = clipIndex + 1
      }
      let parentImageView = if let parent = state.ParentTarget {
        parent.ImageView
      } else {
        rootImageView
      }
      if state.ParentTarget == nil {
        let clip = clipStack[0]
        BeginRendering(commandBuffer, VkRect2D{
            offset: VkOffset2D{ x: clip.Left, y: clip.Top },
            extent: VkExtent2D{ width: uint32(clip.Right - clip.Left), height: uint32(clip.Bottom - clip.Top) },
          }, parentImageView, true)
      } else {
        BeginLayerRendering(commandBuffer, physicalExtent, parentImageView, true)
      }
      SetLayerViewport(commandBuffer)
      SetScissor(commandBuffer, clipStack[clipDepth - 1])
      if let pool = layerPool {
        pool.RecordLayerComposite(uint64(record.ExtentWidth), uint64(record.ExtentHeight))
      }
      let effectHandle = BeginLayerTimestamp(
        VulkanDiagnosticTimestampStage.Effects,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      EmitLayer(commandBuffer, activeExtent, state.Record, target, state.BackdropTarget, frame, layerIndex)
      FlushPendingPrimitiveDraw(commandBuffer)
      if sampledTarget != nil {
        ClearSampledDescriptor()
      }
      EndLayerTimestamp(
        effectHandle,
        VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
      if let pool = layerPool {
        pool.ReleaseForReuse(target)
        if !borrowedBackdrop {
          if let backdrop = state.BackdropTarget {
            pool.ReleaseForReuse(backdrop)
          }
        }
      }
    }

  private func ClearSampledDescriptor() {
    sampledDescriptorBound = false
    sampledTarget = nil
    sampledImageId = ResourceId{}
    sampledSamplerId = ResourceId{}
    sampledSamplerMode = VulkanImageSamplerMode.Nearest
    sampledGeneration = 0uL
  }

  private func BeginLayerRendering(
    commandBuffer VkCommandBuffer,
    extent VkExtent2D,
    imageView VkImageView,
    loadExisting bool) {
      BeginRendering(commandBuffer, VkRect2D{
          offset: VkOffset2D{ x: 0, y: 0 },
          extent: extent,
        }, imageView, loadExisting)
    }

  private func BeginRendering(
    commandBuffer VkCommandBuffer,
    area VkRect2D,
    imageView VkImageView,
    loadExisting bool) {
      var attachment = VkRenderingAttachmentInfo{}
      attachment.sType = VkConstants.VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO
      attachment.imageView = imageView
      attachment.imageLayout = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
      attachment.resolveMode = VkConstants.VK_RESOLVE_MODE_NONE
      attachment.loadOp = if loadExisting {
        VkConstants.VK_ATTACHMENT_LOAD_OP_LOAD
      } else {
        VkConstants.VK_ATTACHMENT_LOAD_OP_CLEAR
      }
      attachment.storeOp = VkConstants.VK_ATTACHMENT_STORE_OP_STORE
      var rendering = VkRenderingInfo{}
      rendering.sType = VkConstants.VK_STRUCTURE_TYPE_RENDERING_INFO
      rendering.renderArea = area
      rendering.layerCount = 1u
      rendering.colorAttachmentCount = 1u
      rendering.pColorAttachments = &attachment
      let beginRendering = dispatch.vkCmdBeginRendering
      beginRendering(commandBuffer, &rendering)
    }

  private func CopyBackdropCapture(commandBuffer VkCommandBuffer,
    source VulkanOffscreenLayerTarget, destination VulkanOffscreenLayerTarget) {
    source.TransitionToTransferSource(commandBuffer)
    destination.TransitionToTransferDestination(commandBuffer)
    var region = VkImageCopy{}
    region.srcSubresource = VkImageSubresourceLayers{
      aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
    }
    region.dstSubresource = region.srcSubresource
    region.extent = VkExtent3D{
      width: destination.ContentExtent.width, height: destination.ContentExtent.height, depth: 1u,
    }
    let copyImage = dispatch.vkCmdCopyImage
    copyImage(commandBuffer, source.Image, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
      destination.Image, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1u, &region)
    source.TransitionToShaderRead(commandBuffer)
    destination.TransitionToShaderRead(commandBuffer)
  }

  private func CopyBackdrop(
    commandBuffer VkCommandBuffer,
    record LayerRecord,
    destination VulkanOffscreenLayerTarget) {
      let sourceImage = if let parent = currentTarget {
        parent.Image
      } else { rootImage }
      let sourceWidth = int32(activeExtent.width)
      let sourceHeight = int32(activeExtent.height)
      let sourceX = int32(MathF.Floor(record.OriginX - currentOriginX))
      let sourceY = int32(MathF.Floor(record.OriginY - currentOriginY))
      var copySourceX = sourceX
      var copySourceY = sourceY
      var copyDestinationX int32 = 0
      var copyDestinationY int32 = 0
      var copyWidth = int32(record.ExtentWidth)
      var copyHeight = int32(record.ExtentHeight)
      if copySourceX < 0 {
        copyDestinationX = -copySourceX
        copyWidth = copyWidth + copySourceX
        copySourceX = 0
      }
      if copySourceY < 0 {
        copyDestinationY = -copySourceY
        copyHeight = copyHeight + copySourceY
        copySourceY = 0
      }
      if copySourceX + copyWidth > sourceWidth {
        copyWidth = sourceWidth - copySourceX
      }
      if copySourceY + copyHeight > sourceHeight {
        copyHeight = sourceHeight - copySourceY
      }
      let clearBackdrop = copyDestinationX != 0 || copyDestinationY != 0
        || copyWidth != int32(record.ExtentWidth)
        || copyHeight != int32(record.ExtentHeight)
      destination.TransitionToTransferDestination(commandBuffer)
      if clearBackdrop {
        var clear = VkClearColorValue{}
        var subresourceRange = VkImageSubresourceRange{}
        subresourceRange.aspectMask = uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT)
        subresourceRange.baseMipLevel = 0u
        subresourceRange.levelCount = 1u
        subresourceRange.baseArrayLayer = 0u
        subresourceRange.layerCount = 1u
        let clearImage = dispatch.vkCmdClearColorImage
        clearImage(commandBuffer, destination.Image,
          VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, &clear, 1u, &subresourceRange)
      }
      if let parent = currentTarget {
        parent.TransitionToTransferSource(commandBuffer)
      } else {
        TransitionRootToTransferSource(commandBuffer)
      }
      if copyWidth > 0 && copyHeight > 0 {
        if clearBackdrop {
          VulkanTransitions.RecordImage(
            commandBuffer,
            dispatch.vkCmdPipelineBarrier2,
            destination.Image,
            VulkanTransitions.ColorSubresourceRange(),
            VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
            VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
            VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
            VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
            VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
            VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
        }
        var region = VkImageCopy{}
        region.srcSubresource = VkImageSubresourceLayers{
          aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
          mipLevel: 0u,
          baseArrayLayer: 0u,
          layerCount: 1u,
        }
        region.srcOffset = VkOffset3D{ x: copySourceX, y: copySourceY, z: 0 }
        region.dstSubresource = region.srcSubresource
        region.dstOffset = VkOffset3D{ x: copyDestinationX, y: copyDestinationY, z: 0 }
        region.extent = VkExtent3D{
          width: uint32(copyWidth),
          height: uint32(copyHeight),
          depth: 1u,
        }
        if physicalExtent.width != activeExtent.width || physicalExtent.height != activeExtent.height
          || destination.ContentExtent.width != record.ExtentWidth || destination.ContentExtent.height != record.ExtentHeight {
          let sourceScaleX = float32(physicalExtent.width) / float32(activeExtent.width)
          let sourceScaleY = float32(physicalExtent.height) / float32(activeExtent.height)
          let destinationScaleX = float32(destination.ContentExtent.width) / float32(record.ExtentWidth)
          let destinationScaleY = float32(destination.ContentExtent.height) / float32(record.ExtentHeight)
          var blit = VkImageBlit{}
          blit.srcSubresource = region.srcSubresource
          blit.dstSubresource = region.dstSubresource
          blit.srcOffset0 = VkOffset3D{
            x: int32(MathF.Floor(float32(copySourceX) * sourceScaleX)),
            y: int32(MathF.Floor(float32(copySourceY) * sourceScaleY)),
          }
          blit.srcOffset1 = VkOffset3D{
            x: Math.Min(int32(physicalExtent.width), int32(MathF.Ceiling(float32(copySourceX + copyWidth) * sourceScaleX))),
            y: Math.Min(int32(physicalExtent.height), int32(MathF.Ceiling(float32(copySourceY + copyHeight) * sourceScaleY))), z: 1,
          }
          blit.dstOffset0 = VkOffset3D{
            x: int32(MathF.Floor(float32(copyDestinationX) * destinationScaleX)),
            y: int32(MathF.Floor(float32(copyDestinationY) * destinationScaleY)),
          }
          blit.dstOffset1 = VkOffset3D{
            x: Math.Min(int32(destination.ContentExtent.width), int32(MathF.Ceiling(float32(copyDestinationX + copyWidth) * destinationScaleX))),
            y: Math.Min(int32(destination.ContentExtent.height), int32(MathF.Ceiling(float32(copyDestinationY + copyHeight) * destinationScaleY))), z: 1,
          }
          let blitImage = dispatch.vkCmdBlitImage
          blitImage(commandBuffer, sourceImage, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
            destination.Image, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1u, &blit,
            VkConstants.VK_FILTER_LINEAR)
        } else {
          let copyImage = dispatch.vkCmdCopyImage
          copyImage(commandBuffer, sourceImage,
            VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
            destination.Image, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
            1u, &region)
        }
      }
      destination.TransitionToShaderRead(commandBuffer)
      if let parent = currentTarget {
        parent.TransitionToColorAttachment(commandBuffer)
      } else {
        TransitionRootToColorAttachment(commandBuffer)
      }
    }

  private func TransitionRootToTransferSource(commandBuffer VkCommandBuffer) {
    if rootLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
      return
    }
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      rootImage,
      VulkanTransitions.ColorSubresourceRange(),
      rootLayout,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT)
    rootLayout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
  }

  private func TransitionRootToColorAttachment(commandBuffer VkCommandBuffer) {
    if rootLayout == VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL {
      return
    }
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      rootImage,
      VulkanTransitions.ColorSubresourceRange(),
      rootLayout,
      VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT | VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT)
    rootLayout = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
  }

  private func SetLayerViewport(commandBuffer VkCommandBuffer) {
    var viewport = VkViewport{}
    viewport.width = float32(physicalExtent.width)
    viewport.height = float32(physicalExtent.height)
    viewport.minDepth = 0.0F
    viewport.maxDepth = 1.0F
    let setViewport = dispatch.vkCmdSetViewport
    setViewport(commandBuffer, 0u, 1u, &viewport)
  }

  private func FullClip() PrimitiveClip -> PrimitiveClip {
    Left: 0,
    Top: 0,
    Right: int32(activeExtent.width),
    Bottom: int32(activeExtent.height),
  }

  private func TranslateClip(
    value PrimitiveClip,
    deltaX float32,
    deltaY float32,
    extent VkExtent2D) PrimitiveClip{
      var result = PrimitiveClip{
        Left: int32(MathF.Floor(float32(value.Left) - deltaX)),
        Top: int32(MathF.Floor(float32(value.Top) - deltaY)),
        Right: int32(MathF.Ceiling(float32(value.Right) - deltaX)),
        Bottom: int32(MathF.Ceiling(float32(value.Bottom) - deltaY)),
      }
      let width = int32(extent.width)
      let height = int32(extent.height)
      result.Left = result.Left < 0 ? 0 : result.Left > width ? width : result.Left
      result.Top = result.Top < 0 ? 0 : result.Top > height ? height : result.Top
      result.Right = result.Right < 0 ? 0 : result.Right > width ? width : result.Right
      result.Bottom = result.Bottom < 0 ? 0 : result.Bottom > height ? height : result.Bottom
      if result.Right < result.Left { result.Right = result.Left }
      if result.Bottom < result.Top { result.Bottom = result.Top }
      return result
    }

  public func Dispose() {
    if disposed {
      return
    }
    pathFrameData.Dispose()
    scissorTable.Dispose()
    DisposeFallbackDescriptors()
    primitiveFrameData.Dispose()
    textFrameData.Dispose()
    pathStrokeFrameData?.Dispose()
    disposed = true
  }

  private func CreateFallbackDescriptors() {
    let imageCreation = VulkanImageFactory.Create2D(
      device,
      dispatch,
      frameAllocator,
      objectAccounting,
      VkExtent2D{ width: 1u, height: 1u },
      VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
      uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT),
      uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
      VulkanMemoryPolicy.DeviceLocalRequiredPreferred,
      forceDedicated: true
    )
    fallbackImage = imageCreation.Image
    fallbackImageView = imageCreation.ImageView
    fallbackImageAllocation = imageCreation.Allocation
    fallbackImageAccounted = objectAccounting != nil
    fallbackImageViewAccounted = objectAccounting != nil

    var samplerInfo = VkSamplerCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO,
      magFilter: VkConstants.VK_FILTER_NEAREST,
      minFilter: VkConstants.VK_FILTER_NEAREST,
      mipmapMode: VkConstants.VK_SAMPLER_MIPMAP_MODE_NEAREST,
      addressModeU: VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
      addressModeV: VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
      addressModeW: VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE,
      maxLod: 1.0F,
    }
    let createSampler = dispatch.vkCreateSampler
    let samplerResult = createSampler(device, &samplerInfo, nil, &fallbackSampler)
    if samplerResult != VkConstants.VK_SUCCESS || fallbackSampler == VkSampler.Null {
      throw InvalidOperationException("vkCreateSampler failed for fallback image")
    }
    if let accounting = objectAccounting {
      accounting.Allocate()
      fallbackSamplerAccounted = true
    }

    var imagePoolSize = VkDescriptorPoolSize{
      _type: VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER,
      descriptorCount: 1u,
    }
    var imageSetLayout = imageResources!!.DescriptorSetLayout
    var imageSet VkDescriptorSet
    let imageAlloc = VulkanDescriptorFactory.CreatePoolAndAllocate(
      device,
      dispatch,
      objectAccounting,
      &imagePoolSize,
      1u,
      &imageSetLayout,
      1u,
      &imageSet
    )
    fallbackImagePool = imageAlloc.Pool
    fallbackImageDescriptorSet = imageSet
    if objectAccounting != nil {
      fallbackImagePoolAccounted = true
      fallbackImageSetAccounted = true
    }
    VulkanDescriptorFactory.WriteCombinedImageSampler(
      device,
      dispatch,
      fallbackImageDescriptorSet,
      0u,
      fallbackSampler,
      fallbackImageView,
      VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
    )

    let strokeCreation = VulkanBufferFactory.CreateMapped(
      device,
      dispatch,
      frameAllocator,
      objectAccounting,
      16uL,
      uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT),
      VulkanMemoryPolicy.HostVisibleCoherentCached
    )
    fallbackStrokeBuffer = strokeCreation.Buffer
    fallbackStrokeAllocation = strokeCreation.Allocation
    fallbackStrokeBufferAccounted = objectAccounting != nil
    let zeroWords = *uint32(nint(strokeCreation.Allocation.mapped))
    for i in 0 ... 4 {
      zeroWords[i] = 0u
    }
    let _ = frameAllocator.FlushBeforeSubmit(strokeCreation.Allocation, 0uL, 16uL)

    var strokePoolSize = VkDescriptorPoolSize{
      _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
      descriptorCount: 1u,
    }
    var strokeSetLayout = primitiveState.StrokeDescriptorSetLayout
    var strokeSet VkDescriptorSet
    let strokeAlloc = VulkanDescriptorFactory.CreatePoolAndAllocate(
      device,
      dispatch,
      objectAccounting,
      &strokePoolSize,
      1u,
      &strokeSetLayout,
      1u,
      &strokeSet
    )
    fallbackStrokePool = strokeAlloc.Pool
    fallbackStrokeDescriptorSet = strokeSet
    if objectAccounting != nil {
      fallbackStrokePoolAccounted = true
      fallbackStrokeSetAccounted = true
    }
    VulkanDescriptorFactory.WriteStorageBuffer(
      device,
      dispatch,
      fallbackStrokeDescriptorSet,
      0u,
      fallbackStrokeBuffer,
      0uL,
      16uL
    )
  }

  private func RecordFallbackImageInit(commandBuffer VkCommandBuffer) {
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      fallbackImage,
      VulkanTransitions.ColorSubresourceRange(),
      VkConstants.VK_IMAGE_LAYOUT_UNDEFINED,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT,
      VkConstants.VK_ACCESS_2_NONE,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
    )
    var clear = VkClearColorValue{}
    let clearFloats = *float32(&clear)
    clearFloats[0] = 1.0F
    clearFloats[1] = 1.0F
    clearFloats[2] = 1.0F
    clearFloats[3] = 1.0F
    var subresource = VkImageSubresourceRange{
      aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
      baseMipLevel: 0u,
      levelCount: 1u,
      baseArrayLayer: 0u,
      layerCount: 1u,
    }
    let clearImage = dispatch.vkCmdClearColorImage
    clearImage(
      commandBuffer,
      fallbackImage,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
      &clear,
      1u,
      &subresource
    )
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      fallbackImage,
      VulkanTransitions.ColorSubresourceRange(),
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
      VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
      VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
    )
  }

  private func DisposeFallbackDescriptors() {
    if fallbackStrokePool != VkDescriptorPool.Null {
      let stalePool = fallbackStrokePool
      fallbackStrokePool = VkDescriptorPool.Null
      let destroyPool = dispatch.vkDestroyDescriptorPool
      try { destroyPool(device, stalePool, nil) } catch (cleanup Exception) { }
      if let accounting = objectAccounting {
        if fallbackStrokeSetAccounted {
          try { accounting.Release() } catch (cleanup Exception) { }
          fallbackStrokeSetAccounted = false
        }
        if fallbackStrokePoolAccounted {
          try { accounting.Release() } catch (cleanup Exception) { }
          fallbackStrokePoolAccounted = false
        }
      }
      fallbackStrokeDescriptorSet = VkDescriptorSet.Null
    }
    if fallbackStrokeBuffer != VkBuffer.Null {
      let staleBuffer = fallbackStrokeBuffer
      fallbackStrokeBuffer = VkBuffer.Null
      let destroyBuffer = dispatch.vkDestroyBuffer
      try { destroyBuffer(device, staleBuffer, nil) } catch (cleanup Exception) { }
      if fallbackStrokeBufferAccounted {
        if let accounting = objectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
        fallbackStrokeBufferAccounted = false
      }
    }
    if let strokeAlloc = fallbackStrokeAllocation {
      fallbackStrokeAllocation = nil
      try { frameAllocator.Release(strokeAlloc) } catch (cleanup Exception) { }
    }
    if fallbackImagePool != VkDescriptorPool.Null {
      let stalePool = fallbackImagePool
      fallbackImagePool = VkDescriptorPool.Null
      let destroyPool = dispatch.vkDestroyDescriptorPool
      try { destroyPool(device, stalePool, nil) } catch (cleanup Exception) { }
      if let accounting = objectAccounting {
        if fallbackImageSetAccounted {
          try { accounting.Release() } catch (cleanup Exception) { }
          fallbackImageSetAccounted = false
        }
        if fallbackImagePoolAccounted {
          try { accounting.Release() } catch (cleanup Exception) { }
          fallbackImagePoolAccounted = false
        }
      }
      fallbackImageDescriptorSet = VkDescriptorSet.Null
    }
    if fallbackSampler != VkSampler.Null {
      let staleSampler = fallbackSampler
      fallbackSampler = VkSampler.Null
      let destroySampler = dispatch.vkDestroySampler
      try { destroySampler(device, staleSampler, nil) } catch (cleanup Exception) { }
      if fallbackSamplerAccounted {
        if let accounting = objectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
        fallbackSamplerAccounted = false
      }
    }
    if fallbackImageView != VkImageView.Null {
      let staleView = fallbackImageView
      fallbackImageView = VkImageView.Null
      let destroyView = dispatch.vkDestroyImageView
      try { destroyView(device, staleView, nil) } catch (cleanup Exception) { }
      if fallbackImageViewAccounted {
        if let accounting = objectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
        fallbackImageViewAccounted = false
      }
    }
    if fallbackImage != VkImage.Null {
      let staleImage = fallbackImage
      fallbackImage = VkImage.Null
      let destroyImage = dispatch.vkDestroyImage
      try { destroyImage(device, staleImage, nil) } catch (cleanup Exception) { }
      if fallbackImageAccounted {
        if let accounting = objectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
        fallbackImageAccounted = false
      }
    }
    if let imgAlloc = fallbackImageAllocation {
      fallbackImageAllocation = nil
      try { frameAllocator.Release(imgAlloc) } catch (cleanup Exception) { }
    }
  }

  deinit{
    Dispose()
  }


}

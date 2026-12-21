package Goo

import System
import System.Collections.Generic

internal struct RendererBatchState {
  var Pipe VkPipeline
  var FirstRec uint32
  var RecCount uint32
  var Batched bool
  var HasSampled bool
  var TextPipe VkPipeline
  var TextAtlas ResourceId
  var TextFirst uint32
  var TextCount uint32
  var TextScrollX float32
  var TextScrollY float32
  var TextScissor uint32
  var TextPushValid bool
  var DrawCalls uint64
  var PipeChanges uint64
  var DescChanges uint64
  var PassValid bool
  var Pass BatchedPrimitivePassConstants
}

internal struct PendingTextDraw {
  var Record CachedTextSegmentRefRecord
  var Segment VulkanRetainedTextSegment?
  var ClipChain int32
  var RectScissor uint32
  var ScrollX float32
  var ScrollY float32
  var Unclipped bool
}

internal struct PendingPathDraw {
  var FirstRec uint32
  var Count uint32
  var Stroke bool
  var Fast bool
}

internal struct PendingFlatDraw {
  var Pipe VkPipeline
  var FirstRec uint32
  var Count uint32
}

internal struct RendererSampledState {
  var Bound bool
  var Target VulkanOffscreenLayerTarget?
  var ImageId ResourceId
  var SamplerId ResourceId
  var Mode VulkanImageSamplerMode
  var Gen uint64
}

internal unsafe struct RendererFallbackState {
  var Img VkImage
  var ImgView VkImageView
  var ImgAlloc VulkanMemoryAllocation?
  var Sampler VkSampler
  var Pool VkDescriptorPool
  var ImgSet VkDescriptorSet
  var ImgInit bool
  var ImgRec bool
  var StrokeBuf VkBuffer
  var StrokeAlloc VulkanMemoryAllocation?
  var StrokeSet VkDescriptorSet
}

private func colorSubLayers() VkImageSubresourceLayers -> VkImageSubresourceLayers{
  aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
}

private func clipCopyAxis(ref s0 int32, out d0 int32, ref len int32, srcLim int32) {
  d0 = 0
  if s0 < 0 {
    d0 = -s0
    len += s0
    s0 = 0
  }
  len = Math.Min(len, srcLim - s0)
}

private func blitEnd(pos int32, scale float32, lim uint32) int32 ->
  Math.Min(int32(lim), int32(MathF.Ceiling(float32(pos) * scale)))

private func translateClip(v PrimitiveClip, dx float32, dy float32, ext VkExtent2D) PrimitiveClip {
  let (w, h) = (int32(ext.width), int32(ext.height))
  let l = Math.Clamp(int32(MathF.Floor(float32(v.Left) - dx)), 0, w)
  let t = Math.Clamp(int32(MathF.Floor(float32(v.Top) - dy)), 0, h)
  return PrimitiveClip{
    Left: l, Top: t,
    Right: Math.Clamp(int32(MathF.Ceiling(float32(v.Right) - dx)), l, w),
    Bottom: Math.Clamp(int32(MathF.Ceiling(float32(v.Bottom) - dy)), t, h),
  }
}

private func stepSkip(k SceneDrawKind, ref depth int32) {
  if k == SceneDrawKind.LayerBegin { depth++ } else if k == SceneDrawKind.LayerEnd { depth-- }
}

private func layerDither(rec LayerRecord, frame SceneFrame, idx int32) (float32, float32) {
  let c = frame.Layers[idx]
  if c.ReferenceIndex < 0 { return (rec.OriginX - c.OriginX, rec.OriginY - c.OriginY) }
  let cov = frame.LayerCoverage[c.ReferenceIndex]
  return (rec.OriginX - cov.CaptureOriginX, rec.OriginY - cov.CaptureOriginY)
}

internal unsafe partial class VulkanPrimitiveRenderer : IVulkanFrameResource {
  private const TextPushBytes uint32 = 48u
  private const MaxLayerDepth int32 = 32
  private const FallbackBufBytes VkDeviceSize = 16uL
  private const PendingTextCap int32 = 256
  private const PendingPathCap int32 = 128
  private const PendingFlatCap int32 = 256

  private let dev VkDevice
  private let vk VkDeviceDispatch
  private let imgs VulkanImageResources?
  private let textAtlases VulkanTextAtlasSet?
  private let pathData VulkanPathFrameData
  private let scissorTable VulkanScissorTable
  private let primState VulkanSharedPrimitiveState
  private let primitivePipelines VulkanSharedPrimitiveFormatState
  private let primData VulkanPrimitiveFrameData
  private let textData VulkanTextFrameData
  private var strokeData VulkanPathStrokeFrameData?
  private let alloc VulkanMemoryAllocator
  private let slotCount int32
  private var slotIdx int32
  private var scaleX float32 = 1.0F
  private var scaleY float32 = 1.0F
  private let resGen uint64
  private let maxStor VkDeviceSize
  private let acc VulkanObjectAccounting?
  private let ownerId uint64
  private let clipStack []PrimitiveClip
  private let rectClipStack []int32
  private let layerStates []VulkanLayerRenderState = [MaxLayerDepth]VulkanLayerRenderState
  private let layerClipSnaps []PrimitiveClip
  private let layerRectSnaps []int32
  private let usedEffects List[ShaderProgram] = List[ShaderProgram](8)
  private let capBlurs List[BackdropBlurRecord] = List[BackdropBlurRecord](8)
  private let dirtyRects List[ConservativeBounds] = List[ConservativeBounds](32)
  private let pyramidDirty List[ConservativeBounds] = List[ConservativeBounds](32)
  private let pendingTexts []PendingTextDraw = [PendingTextCap]PendingTextDraw
  private let pendingTextBounds []PrimitiveClip = [PendingTextCap]PrimitiveClip
  private var pendingTextCount int32
  private var pendingTextUnion PrimitiveClip
  private var pendingTextAnyOverlap bool
  private let pendingPaths []PendingPathDraw = [PendingPathCap]PendingPathDraw
  private let pendingPathBounds []PrimitiveClip = [PendingPathCap]PrimitiveClip
  private var pendingPathCount int32
  private var pendingPathUnion PrimitiveClip
  private let pendingFlats []PendingFlatDraw = [PendingFlatCap]PendingFlatDraw
  private let pendingFlatBounds []PrimitiveClip = [PendingFlatCap]PrimitiveClip
  private var pendingFlatCount int32
  private var pendingFlatUnion PrimitiveClip
  private var pendingFlatAnyOverlap bool
  private var inOccludedBand bool

  private var batch RendererBatchState
  private var sampled RendererSampledState
  private var view RendererTargetView
  private var fb RendererFallbackState
  private var activePipe VkPipeline
  private var boundLayout VkPipelineLayout
  private var clipDesc DescriptorBindCache = DescriptorBindCache{ Slot: -1 }
  private var primDesc DescriptorBindCache = DescriptorBindCache{ Slot: -1 }
  private var textDesc DescriptorBindCache = DescriptorBindCache{ Slot: -1 }
  private var strokeBound bool
  private var textBound bool
  private var textAtlasId ResourceId
  private var clipDepth int32
  private var rootCmd VkCommandBuffer
  private var rootImg VkImage
  private var rootView VkImageView
  private var rootExt VkExtent2D
  private var rootPreTransform uint32
  private var rootLayout VkImageLayout
  private var layerPool VulkanOffscreenLayerPool?
  private var activePyramid VulkanBackdropMipPyramid?
  private var boundPyramid VulkanBackdropMipPyramid?
  private var activeDrawIdx int32
  private var activeChunkIdx int32
  private var activeDmg VulkanDamageRegion
  private var activeDmgClip PrimitiveClip
  private var activePartial bool
  private var curTarget VulkanOffscreenLayerTarget?
  private var layerDepth int32
  private var doneSerial uint64
  private var tsState VulkanDiagnosticTimestampState?
  private var tsSlot int32 = -1
  private var tsCtx VulkanDiagnosticTimestampContext
  private var drawOrdinal uint32
  private var drawClipChain int32
  private var primOrdinal uint32
  private var resTrans []ResolvedTransformEntry = [8]ResolvedTransformEntry
  private var transStamp uint64
  private var prepass bool
  private var prepared bool
  private var prepClipFrame SceneFrame?
  private var prepClipSlot int32 = -1
  private var disposed bool

  private var hoists []HoistedLayerSlot = [0]HoistedLayerSlot
  private var rootTsActive bool
  private var preRootDiscarded bool
  private var lastHoistedCount int32

  internal prop PrimitiveFrameStats VulkanPrimitiveFrameStats { get -> primData.LastStats }
  internal prop TextFrameStats VulkanTextFrameStats { get -> textData.LastStats }
  internal prop ClipMaskFrameStats VulkanScissorTableStats { get -> scissorTable.LastStats }
  internal prop ClipMaskFrameTotals VulkanScissorTableTotals { get -> scissorTable.Totals }
  internal prop LastPreRootHoistedLayerCount int32 { get -> lastHoistedCount }

  private func Pipe(k VulkanBuiltInPipeline) VkPipeline -> primitivePipelines.Pipe(k)
  private func Layout(id VulkanPipelineLayoutId) VkPipelineLayout -> primitivePipelines.Layout(id)
  private func PrimLayout() VkPipelineLayout -> Layout(VulkanPipelineLayoutId.Primitive)

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, colorFormat VkFormat,
    maxClipDepth int32, nativeImageResources VulkanImageResources?, expectedGeneration uint64,
    nativeMaxStorageBufferRange VkDeviceSize, nativePrimitiveState VulkanSharedPrimitiveState?,
    nativePrimitiveFrameSlotCount int32, nativeTextAtlases VulkanTextAtlasSet?,
    nativeObjectAccounting VulkanObjectAccounting?, nativeAllocator VulkanMemoryAllocator?,
    ownerId uint64 = 0uL) {
    vkArg(nativeDevice != VkDevice.Null, "Vulkan device is null")
    vkArg(colorFormat == VkConstants.VK_FORMAT_R8G8B8A8_UNORM || colorFormat == VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
      "Vulkan primitive renderer requires UNORM RGBA")
    vkRng(maxClipDepth > 0 && nativeMaxStorageBufferRange != 0uL
      && nativePrimitiveFrameSlotCount >= 1 && nativePrimitiveFrameSlotCount <= 2, "renderer config")
    guard let st = nativePrimitiveState, let im = nativeImageResources,
      let al = nativeAllocator else { throw ArgumentNullException("renderer deps") }
    vkRng(expectedGeneration != 0uL && im.Generation == expectedGeneration
      && st.Generation == expectedGeneration
      && (nativeTextAtlases == nil || nativeTextAtlases.Generation == expectedGeneration),
      "expectedGeneration")
    dev = nativeDevice
    vk = nativeDispatch
    imgs = im
    textAtlases = nativeTextAtlases
    primState = st
    primitivePipelines = st.PipelinesFor(colorFormat)
    this.ownerId = ownerId
    alloc = al
    slotCount = nativePrimitiveFrameSlotCount
    resGen = expectedGeneration
    maxStor = nativeMaxStorageBufferRange
    acc = nativeObjectAccounting
    pathData = VulkanPathFrameData(dev, vk, al, maxStor, slotCount, acc, ownerId)
    scissorTable = VulkanScissorTable(
      dev, vk, al, st.ClipDescriptorSetLayout, maxStor, slotCount, acc, ownerId)
    primData = VulkanPrimitiveFrameData(dev, vk, al, st.PrimitiveDescriptorSetLayout,
      st.RecordBufferDescriptorSetLayout, st.EffectDataDescriptorSetLayout,
      maxStor, slotCount, acc, ownerId)
    textData = VulkanTextFrameData(
      dev, vk, al, st.TextFrameDescriptorSetLayout, maxStor, slotCount, acc, ownerId)
    let depth = maxClipDepth + 1
    clipStack = [depth]PrimitiveClip
    rectClipStack = [depth]int32
    layerClipSnaps = [MaxLayerDepth * depth]PrimitiveClip
    layerRectSnaps = [MaxLayerDepth * depth]int32
    CreateFallbackDescriptors()
  }

  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanPrimitiveRenderer")

  internal func SetLayerPool(v VulkanOffscreenLayerPool?) {
    EnsureOpen()
    layerPool = v
  }

  internal func SetPrimitiveFrameSlot(v int32) {
    reqIdx(v, slotCount, "value")
    slotIdx = v
  }

  internal func ConfigureLayerFrame(
    cmd VkCommandBuffer, img VkImage, imgView VkImageView, ext VkExtent2D, done uint64,
    preTransform uint32 = 0u) {
    EnsureOpen()
    vkArg(cmd != VkCommandBuffer.Null && img != VkImage.Null && imgView != VkImageView.Null,
      "Vulkan layer frame target is invalid")
    vkRng(ext.width != 0u && ext.height != 0u, "extent")
    rootCmd = cmd
    rootImg = img
    rootView = imgView
    rootExt = ext
    rootPreTransform = preTransform & 3u
    doneSerial = done
    rootLayout = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
  }

  private func ActivePreTransform() uint32 -> layerDepth == 0 && curTarget == nil ? rootPreTransform : 0u

  internal func ConfigureTimestampRecording(
    st VulkanDiagnosticTimestampState?, slot int32, ctx VulkanDiagnosticTimestampContext) {
    tsState = st
    tsSlot = slot
    tsCtx = ctx
  }

  internal func ClearTimestampRecording() {
    tsState = nil
    tsSlot = -1
    tsCtx = VulkanDiagnosticTimestampContext{}
  }

  private func BeginTs(stage VulkanDiagnosticTimestampStage, pStage VkPipelineStageFlags2) int32 ->
    prepass || tsState == nil ? -1 : tsState!!.BeginTimestampScope(rootCmd, tsSlot, stage, pStage, tsCtx)

  private func EndTs(h int32, pStage VkPipelineStageFlags2) {
    if !prepass && h >= 0 { tsState?.EndTimestampScope(rootCmd, h, pStage, tsCtx) }
  }

  internal func ReserveImageReferences(frame SceneFrame) {
    EnsureOpen()
    vkNotNull(frame != nil, "frame")
    guard let im = imgs else { return }
    var i = 0
    try {
      while i < frame.CachedImageCount {
        let img = frame.CachedImages[i]
        if img.ImageId.IsValid { im.ReserveRecording(img.ImageId, resGen) }
        i++
      }
    } catch (_ Exception) {
      ReleaseImagePrefix(frame, i)
      rethrow
    }
  }

  internal func ReleaseImageReferences(frame SceneFrame) {
    if frame != nil { ReleaseImagePrefix(frame, frame.CachedImageCount) }
  }

  private func ReleaseImagePrefix(frame SceneFrame, n int32) {
    guard let im = imgs else { return }
    for i in 0 ... n {
      let img = frame.CachedImages[i]
      if img.ImageId.IsValid { try { im.ReleaseRecording(img.ImageId, resGen) } catch (_ Exception) { } }
    }
  }

  internal func PrepareClipMasks(
    frame SceneFrame, ext VkExtent2D, slot int32, done uint64,
    preTransform uint32 = 0u) VulkanScissorTableStats {
    EnsureOpen()
    vkNotNull(frame != nil, "frame")
    vkRng(ext.width != 0u && ext.height != 0u && slot >= 0 && slot < slotCount, "clip args")
    layerPool?.PrepareLayerBudget(frame, done)
    rootPreTransform = preTransform & 3u
    prepClipFrame = frame
    prepClipSlot = slot
    pathData.Prepare(frame, slot, done)
    scissorTable.BeginBuild(frame, pathData.Buffer(slot), pathData.BufferGeneration(slot),
      pathData.WordCapacity(slot), slot, done, ext, rootPreTransform)
    return scissorTable.LastStats
  }

  internal func ValidateClipFrameSubmission(slot int32, serial uint64) {
    EnsureOpen()
    pathData.ValidateSubmission(slot, serial)
    scissorTable.ValidateSubmission(slot, serial)
  }

  internal func MarkSubmitted(slot int32, serial uint64) -> FinishClip(false, slot, serial)
  internal func MarkClipFrameSubmitted(slot int32, serial uint64) -> FinishClip(false, slot, serial)
  internal func ReconcileClipFrameSubmitted(slot int32, serial uint64) -> FinishClip(true, slot, serial)

  private func FinishClip(reconcile bool, slot int32, serial uint64) {
    EnsureOpen()
    if reconcile {
      pathData.ReconcileSubmitted(slot, serial)
      scissorTable.ReconcileSubmitted(slot, serial)
    } else {
      pathData.MarkSubmitted(slot, serial)
      scissorTable.MarkSubmitted(slot, serial)
    }
    prepClipFrame = nil
    prepClipSlot = -1
  }

  internal func Abort(slot int32) {
    if disposed { return }
    pathData.Abort(slot)
    scissorTable.Abort(slot)
    prepClipFrame = nil
    prepClipSlot = -1
    AbortPrimitiveFrame()
  }

  internal func Collect(done uint64) {
    if disposed { return }
    pathData.Collect(done)
    scissorTable.Collect(done)
    primData.Collect(done)
    textData.Collect(done)
    strokeData?.Collect(done)
    primState.Collect(done)
  }

  internal func CollectPrimitiveFrame(done uint64) -> Collect(done)
  public func CollectFrameResource(done uint64) -> Collect(done)

  internal func InvalidateClipFrameRetention() {
    if disposed { return }
    pathData.InvalidateRetention()
    scissorTable.InvalidateRetention()
  }

  internal func PreparePrimitiveFrame(
    frame SceneFrame, ext VkExtent2D, sx float32, sy float32, done uint64,
    preTransform uint32 = 0u) VulkanPrimitiveFrameStats {
    EnsureOpen()
    vkNotNull(frame != nil, "frame")
    vkRng(ext.width != 0u && ext.height != 0u && Single.IsFinite(sx) && sx > 0.0F
      && Single.IsFinite(sy) && sy > 0.0F, "frame args")
    EnsureRetainedPlanCapacity(frame.DrawRefCount)
    BeginTransformCache(frame.TransformCount)
    let maxRec = ComputeMaxAnalyticRecords(frame, sx, sy)
    prepass = true
    prepared = false
    primOrdinal = 0u
    drawOrdinal = 0u
    drawClipChain = 0
    layerDepth = 0
    curTarget = nil
    rootPreTransform = preTransform & 3u
    view = RendererTargetView{ Extent: ext, PhysExtent: ext }
    clipStack[0] = FullClip()
    rectClipStack[0] = -1
    clipDepth = 1
    scaleX = sx
    scaleY = sy
    usedEffects.Clear()
    try {
      if !Object.ReferenceEquals(prepClipFrame, frame) || prepClipSlot != slotIdx {
        pathData.Prepare(frame, slotIdx, done)
        scissorTable.BeginBuild(frame, pathData.Buffer(slotIdx),
          pathData.BufferGeneration(slotIdx), pathData.WordCapacity(slotIdx), slotIdx, done, ext, rootPreTransform)
        prepClipFrame = frame
        prepClipSlot = slotIdx
      }
      textData.Prepare(frame, slotIdx, done, scissorTable.ResolveTextClipChains(frame, layerPool))
      strokeData?.Begin(frame.AnalyticPathBandCount, frame.ClipMaskCount)
      primData.BeginRetainedPrepare(slotIdx, maxRec, frame.ShaderEffectDataByteCount,
        frame.ShaderEffectDataVersion, done)
      primData.WriteEffectData(frame.ShaderEffectDataBytes, frame.ShaderEffectDataByteCount)
      PrepareRetainedChunks(frame, sx, sy)
      vkCheck(clipDepth == 1 && layerDepth == 0 && curTarget == nil, "Prepass stack unbalanced")
      primData.FinishPrepare()
      for i in 0 ... frame.ClipMaskCount {
        if frame.ClipMasks[i].Stroke.Width > 0.0F { PrepareStroke(i, true, frame) }
      }
      strokeData?.FinishPrepare(slotIdx, done)
      scissorTable.FinishPrepare(strokeData, sx, sy)
      prepared = true
      return primData.LastStats
    } catch (_ Exception) {
      try { primData.Abort(slotIdx) } catch (_ Exception) { }
      try { textData.Abort(slotIdx) } catch (_ Exception) { }
      try { strokeData?.Abort(slotIdx) } catch (_ Exception) { }
      try { pathData.Abort(slotIdx) } catch (_ Exception) { }
      try { scissorTable.Abort(slotIdx) } catch (_ Exception) { }
      scaleX = 1.0F
      scaleY = 1.0F
      prepared = false
      rethrow
    } finally { prepass = false }
  }

  internal func RecordPrimitiveFrameUpload(cmd VkCommandBuffer) {
    vkCheck(prepared, "Vulkan primitive frame data not prepared")
    if !fb.ImgInit && fb.Img != VkImage.Null {
      RecordFallbackImageInit(cmd)
      fb.ImgRec = true
    }
    imgs?.RecordExternalAcquires(cmd)
    primData.RecordUpload(cmd)
    textData.RecordUpload(cmd)
    pathData.Record(cmd)
    strokeData?.Record(cmd)
    scissorTable.Record(cmd)
  }

  internal func FlushPrimitiveFrameBeforeSubmit() VkResult {
    let r = primData.FlushBeforeSubmit()
    return r != VkConstants.VK_SUCCESS ? r : textData.FlushBeforeSubmit()
  }

  internal func MarkPrimitiveFrameSubmitted(serial uint64) -> FinishPrimSub(false, serial)
  internal func ReconcilePrimitiveFrameSubmitted(serial uint64) -> FinishPrimSub(true, serial)

  private func FinishPrimSub(reconcile bool, serial uint64) {
    primitivePipelines.StampShaderEffectSubmission(usedEffects, serial)
    usedEffects.Clear()
    if reconcile {
      primData.ReconcileSubmitted(slotIdx, serial)
      textData.ReconcileSubmitted(slotIdx, serial)
      strokeData?.ReconcileSubmitted(slotIdx, serial)
    } else {
      primData.MarkSubmitted(slotIdx, serial)
      textData.MarkSubmitted(slotIdx, serial)
      strokeData?.MarkSubmitted(slotIdx, serial)
    }
    if fb.ImgRec {
      fb.ImgInit = true
      fb.ImgRec = false
    }
    prepared = false
    scaleX = 1.0F
    scaleY = 1.0F
  }

  internal func AbortPrimitiveFrame() {
    usedEffects.Clear()
    fb.ImgRec = false
    try {
      strokeData?.Abort(slotIdx)
      try { primData.Abort(slotIdx) } finally { textData.Abort(slotIdx) }
    } finally {
      prepared = false
      scaleX = 1.0F
      scaleY = 1.0F
    }
  }

  private func ValidateRecording(
    cmd VkCommandBuffer, frame SceneFrame, ext VkExtent2D, dmg VulkanDamageRegion, full bool) {
    EnsureOpen()
    vkArg(cmd != VkCommandBuffer.Null, "Command buffer is null")
    vkRng(ext.width != 0u && ext.height != 0u && (!full || (uint64(ext.width) <= uint64(Int32.MaxValue)
      && uint64(ext.height) <= uint64(Int32.MaxValue))), "extent")
    vkNotNull(frame != nil, "frame")
    vkCheck(frame.ActiveChunk < 0, "Scene frame is not closed")
    vkCheck(prepared && primData.PreparedSlot == slotIdx && textData.PreparedSlot == slotIdx,
      "Primitive and text frame data must be prepared")
    vkCheck(rootCmd == cmd && rootImg != VkImage.Null && rootView != VkImageView.Null,
      "Layer frame target was not configured")
    vkCheck(!full || (rootExt.width == ext.width && rootExt.height == ext.height),
      "Layer frame extent changed after configuration")
    vkRng(!dmg.IsEmpty && dmg.X >= 0 && dmg.Y >= 0
      && dmg.Right <= int32(ext.width) && dmg.Bottom <= int32(ext.height), "damage")
  }

  private func ResetRecording(
    ext VkExtent2D, dmg VulkanDamageRegion, partial bool, resetPrimDesc bool) PrimitiveClip {
    reuseBackdrops = partial
    activePartial = partial
    activePyramid = nil
    boundPyramid = nil
    pyramidDirty.Clear()
    layerDepth = 0
    curTarget = nil
    activePipe = VkPipeline.Null
    boundLayout = VkPipelineLayout.Null
    clipDesc.Reset()
    textDesc.Reset()
    if resetPrimDesc { primDesc.Reset() }
    drawOrdinal = 0u
    drawClipChain = 0
    primOrdinal = 0u
    ClearStageDescriptors()
    ClearPendingTexts()
    ClearPendingPaths()
    ClearPendingFlats()
    inOccludedBand = false
    strokeBound = false
    batch = RendererBatchState{}
    let baseClip = PrimitiveClip{ Left: dmg.X, Top: dmg.Y, Right: dmg.Right, Bottom: dmg.Bottom }
    view = RendererTargetView{ Extent: ext, PhysExtent: ext }
    clipStack[0] = baseClip
    activeDmg = dmg
    activeDmgClip = baseClip
    rectClipStack[0] = -1
    clipDepth = 1
    return baseClip
  }

  private func SelectDraw(drawIdx int32, chunkIdx int32) {
    drawOrdinal = uint32(drawIdx)
    activeDrawIdx = drawIdx
    activeChunkIdx = chunkIdx
    let dr = drawRanges[drawIdx]
    primOrdinal = dr.OrderStart
    curDirectCursor = dr.DirectStart
  }

  private func DispatchDraw(
    cmd VkCommandBuffer, r DrawRef, frame SceneFrame, drawIdx int32, chunkIdx int32) {
    if !TryEmitOccludedDraw(cmd, r, frame, drawIdx) { ProcessDraw(cmd, r, frame) }
    let k = r.Kind
    if activePyramid != nil && k != SceneDrawKind.BackdropBlur && k != SceneDrawKind.Transform
      && k != SceneDrawKind.RectClipBegin && k != SceneDrawKind.RectClipEnd {
      let b = if k == SceneDrawKind.GeneratorEffect || k == SceneDrawKind.LayerBegin { frame.Layer(r.Index).Bounds }
        else if k != SceneDrawKind.LayerEnd && chunkIdx < frame.ChunkCount { frame.Chunks[chunkIdx].Bounds }
        else { ConservativeBounds{} }
      addDirtyRect(pyramidDirty, b)
    }
  }

  private func MakeResult() VulkanPrimitiveRecordResult -> VulkanPrimitiveRecordResult{
    drawCallCount: batch.DrawCalls, pipelineChangeCount: batch.PipeChanges,
    descriptorChangeCount: batch.DescChanges,
  }

  internal func RecordPreRootLayers(
    cmd VkCommandBuffer, frame SceneFrame, ext VkExtent2D) VulkanPrimitiveRecordResult ->
    RecordPreRootLayers(cmd, frame, ext,
      VulkanDamageRegion{ Width: int32(ext.width), Height: int32(ext.height) }, false)

  private func ComputeHoistedContentKey(
    frame SceneFrame, beginDrawIdx int32, layerIdx int32, rec LayerRecord,
    parentClip PrimitiveClip, out endLayerIdx int32) uint64 {
    endLayerIdx = -1
    if (layerPool?.LayerResolutionShift ?? 1) != 0 || rec.EffectIndex >= 0 || rec.BlendMode != 0u
      || rec.OffscreenTargetId.LogicalId == 0uL
      || (rec.Flags & (uint32(LayerRecordFlags.SamplesBackdrop)
        | uint32(LayerRecordFlags.BorrowsParentBackdrop)
        | uint32(LayerRecordFlags.PreservesBackdrop)
        | uint32(LayerRecordFlags.ExpandedBackdropCapture))) != 0u { return 0uL }
    let localClip = translateClip(parentClip, rec.OriginX, rec.OriginY,
      VkExtent2D{ width: rec.ExtentWidth, height: rec.ExtentHeight })
    if localClip.Left != 0 || localClip.Top != 0
      || localClip.Right != int32(rec.ExtentWidth) || localClip.Bottom != int32(rec.ExtentHeight) {
      return 0uL
    }
    let (dx, dy) = layerDither(rec, frame, layerIdx)
    var h = mixHash(DigestBasis, rec.OffscreenTargetId.LogicalId)
    h = mixHash(mixHash(mixHash(h, uint64(rec.ExtentWidth)), uint64(rec.ExtentHeight)), uint64(rec.Flags))
    h = mixHashF(mixHashF(mixHashF(mixHashF(h, dx), dy), scaleX), scaleY)
    var cIdx = ChunkOfDraw(frame, beginDrawIdx, 0)
    var lastChunk = -1
    var lastTr = -2
    var depth = 1
    var j = beginDrawIdx + 1
    while j < frame.DrawRefCount && depth > 0 {
      let dr = frame.DrawRefs[j]
      let k = dr.Kind
      if k == SceneDrawKind.LayerBegin || k == SceneDrawKind.BackdropBlur || k == SceneDrawKind.GeneratorEffect {
        return 0uL
      }
      if k == SceneDrawKind.LayerEnd {
        depth--
        if depth == 0 {
          endLayerIdx = dr.Index
          break
        }
      }
      cIdx = ChunkOfDraw(frame, j, cIdx)
      if cIdx != lastChunk && cIdx < frame.ChunkCount {
        let ch = frame.Chunks[cIdx]
        h = mixHash(mixHash(h, ch.OwnerId), ch.ContentKey)
        lastChunk = cIdx
      }
      h = mixHash(mixHash(mixHash(h, uint64(int32(k))), uint64(dr.Flags)), uint64(dr.ClipChainId))
      if dr.ClipChainId > 0 && dr.ClipChainId < frame.ClipChainCount {
        let cc = frame.ClipChains[dr.ClipChainId]
        h = mixHash(h, cc.ContentKey)
        if cc.MaskIndex >= 0 && cc.MaskIndex < frame.ClipMaskCount {
          let mt = ResolveTransform(frame, frame.ClipMasks[cc.MaskIndex].TransformIndex)
          h = mixHashF(mixHashF(mixHashF(mixHashF(mixHashF(mixHashF(h, mt.A), mt.B), mt.C), mt.D),
            mt.TX - rec.OriginX), mt.TY - rec.OriginY)
        }
      }
      var tIdx = -2
      switch k {
        case SceneDrawKind.SolidBox { tIdx = frame.SolidBoxes[dr.Index].TransformIndex }
        case SceneDrawKind.RoundedBox { tIdx = frame.RoundedBoxes[dr.Index].TransformIndex }
        case SceneDrawKind.PerEdgeBorder { tIdx = frame.PerEdgeBorders[dr.Index].TransformIndex }
        case SceneDrawKind.LinearGradient { tIdx = frame.LinearGradients[dr.Index].TransformIndex }
        case SceneDrawKind.RadialGradient { tIdx = frame.RadialGradients[dr.Index].TransformIndex }
        case SceneDrawKind.Shadow { tIdx = frame.Shadows[dr.Index].TransformIndex }
        case SceneDrawKind.Underline { tIdx = frame.Underlines[dr.Index].TransformIndex }
        case SceneDrawKind.RectClipBegin, SceneDrawKind.RectClipEnd {
          tIdx = frame.RectClips[dr.Index].TransformIndex
        }
        case SceneDrawKind.AnalyticPathBand {
          let p = frame.AnalyticPathBands[dr.Index]
          tIdx = p.TransformIndex
          h = mixHash(mixHash(mixHash(h, p.GeometryRevision), uint64(p.AtlasWordCount)), uint64(p.CurveCount))
          h = mixHashF(mixHashF(mixHashF(mixHashF(mixHashF(mixHash(h, uint64(p.FillColor)),
            p.Opacity), p.ScaleX), p.ScaleY), p.TranslateX), p.TranslateY)
        }
        case SceneDrawKind.CachedTextSegment {
          let ts = frame.CachedTextSegments[dr.Index]
          tIdx = ts.TransformIndex
          let sc = ResolveScroll(frame, tIdx)
          h = mixHash(mixHash(mixHash(h, ts.SegmentId), ts.SegmentVersion), uint64(ts.GlyphCount))
          h = mixHashF(mixHashF(h, -sc.PixelX - rec.OriginX), -sc.PixelY - rec.OriginY)
        }
        case SceneDrawKind.CachedImage {
          let ci = frame.CachedImages[dr.Index]
          if let im = imgs {
            let mode = ci.Sampling == 0u ? VulkanImageSamplerMode.Nearest : VulkanImageSamplerMode.Linear
            if im.Lookup(ci.ImageId, ci.SamplerId, mode, resGen).External != nil { return 0uL }
          }
          tIdx = ci.TransformIndex
          h = mixHash(mixHash(mixHash(mixHash(h, ci.ImageId.LogicalId), ci.ImageId.Version),
            ci.SamplerId.LogicalId), uint64(ci.Sampling))
          h = mixHashF(h, ci.Opacity)
        }
        default { }
      }
      if tIdx != -2 && tIdx != lastTr {
        lastTr = tIdx
        let t = ResolveTransform(frame, tIdx)
        h = mixHashF(mixHashF(mixHashF(mixHashF(mixHashF(mixHashF(h, t.A), t.B), t.C), t.D),
          t.TX - rec.OriginX), t.TY - rec.OriginY)
      }
      j++
    }
    return depth == 0 && endLayerIdx >= 0 ? (h == 0uL ? 1uL : h) : 0uL
  }

  internal func RecordPreRootLayers(
    cmd VkCommandBuffer, frame SceneFrame, ext VkExtent2D,
    dmg VulkanDamageRegion, partial bool) VulkanPrimitiveRecordResult {
    lastHoistedCount = 0
    rootTsActive = false
    preRootDiscarded = false
    guard let pool = layerPool else { return VulkanPrimitiveRecordResult{} }
    if !pool.HasHoistedLayers || frame == nil || frame.LayerCount == 0 {
      return VulkanPrimitiveRecordResult{}
    }
    ValidateRecording(cmd, frame, ext, dmg, false)
    if hoists.Length < frame.LayerCount { hoists = [frame.LayerCount]HoistedLayerSlot }
    Array.Clear(hoists, 0, frame.LayerCount)
    pool.DiscardBackdrops(frame, !partial)
    preRootDiscarded = true
    let _ = ResetRecording(ext, dmg, partial, true)
    var chunkIdx = 0
    var skipDepth = 0
    for i in 0 ... frame.DrawRefCount {
      chunkIdx = ChunkOfDraw(frame, i, chunkIdx)
      let r = frame.DrawRefs[i]
      let k = r.Kind
      if skipDepth > 0 { stepSkip(k, ref skipDepth) }
      else if layerDepth == 0 {
        if k == SceneDrawKind.RectClipBegin { PushClip(r.Index) }
        else if k == SceneDrawKind.RectClipEnd { PopClip() }
        else if k == SceneDrawKind.LayerBegin {
          if (partial && !LayerIntersectsDamage(frame, r.Index, dmg))
            || !pool.IsLayerHoisted(r.Index) { skipDepth = 1 }
          else {
            reqIdx(r.Index, frame.LayerCount, "layer index")
            let rec = frame.Layer(r.Index)
            let key = ComputeHoistedContentKey(frame, i, r.Index, rec, clipStack[clipDepth - 1], out var endIdx)
            let reqExt = pool.PreparedLayer(r.Index)?.Extent
              ?? VkExtent2D{ width: rec.ExtentWidth, height: rec.ExtentHeight }
            if key != 0uL && endIdx >= 0 {
              if let cached = pool.FindRetainedContent(rec.OffscreenTargetId.LogicalId, key,
                rec.ExtentWidth, rec.ExtentHeight, reqExt, acquire: true) {
                hoists[r.Index].Recorded = true
                hoists[endIdx].Target = cached
                hoists[endIdx].Record = rec
                hoists[endIdx].ContentKey = key
                lastHoistedCount++
                skipDepth = 1
                continue
              }
            }
            SelectDraw(i, chunkIdx)
            drawClipChain = r.ClipChainId
            BeginHoistedLayer(cmd, rec, frame, r.Index)
            hoists[r.Index].Recorded = true
            if endIdx >= 0 { hoists[endIdx].ContentKey = key }
            lastHoistedCount++
          }
        }
      } else {
        SelectDraw(i, chunkIdx)
        if layerDepth == 1 && k == SceneDrawKind.LayerEnd {
          reqIdx(r.Index, frame.LayerCount, "layer index")
          drawClipChain = r.ClipChainId
          EndHoistedLayer(cmd, frame.Layer(r.Index), r.Index)
        } else { DispatchDraw(cmd, r, frame, i, chunkIdx) }
      }
    }
    vkCheck(clipDepth == 1 && layerDepth == 0 && curTarget == nil, "Hoisted layer stack unbalanced")
    ReleaseActivePyramid()
    return MakeResult()
  }

  internal func RecordInsideRendering(
    cmd VkCommandBuffer, frame SceneFrame, ext VkExtent2D) VulkanPrimitiveRecordResult ->
    RecordInsideRendering(cmd, frame, ext,
      VulkanDamageRegion{ Width: int32(ext.width), Height: int32(ext.height) }, false)

  internal func RecordInsideRendering(
    cmd VkCommandBuffer, frame SceneFrame, ext VkExtent2D,
    dmg VulkanDamageRegion, partial bool, releaseHoisted bool = true) VulkanPrimitiveRecordResult {
    ValidateRecording(cmd, frame, ext, dmg, true)
    rootTsActive = tsState != nil
    if !preRootDiscarded { layerPool?.DiscardBackdrops(frame, !partial) }
    if releaseHoisted { preRootDiscarded = false }
    let baseClip = ResetRecording(ext, dmg, partial, false)
    vkCheck(Object.ReferenceEquals(prepClipFrame, frame) && prepClipSlot == slotIdx,
      "Vulkan clip frame data must be prepared")
    SetLayerViewport(cmd)
    SetScissor(cmd, baseClip)
    PlanOcclusion(frame, baseClip)
    var (chunkIdx, validChunk, skipLayer, skipHoist) = (0, -1, 0, 0)
    for i in 0 ... frame.DrawRefCount {
      while chunkIdx < frame.ChunkCount
        && i >= frame.Chunks[chunkIdx].FirstDraw + frame.Chunks[chunkIdx].DrawCount {
        if validChunk != chunkIdx { ValidateChunk(frame, frame.Chunks[chunkIdx]) }
        validChunk = chunkIdx
        chunkIdx++
      }
      vkCheck(chunkIdx < frame.ChunkCount && i >= frame.Chunks[chunkIdx].FirstDraw,
        "Vulkan scene draw reference is outside its chunk")
      if validChunk != chunkIdx {
        ValidateChunk(frame, frame.Chunks[chunkIdx])
        validChunk = chunkIdx
      }
      let r = frame.DrawRefs[i]
      let k = r.Kind
      if skipLayer > 0 { stepSkip(k, ref skipLayer) }
      else if skipHoist > 0 {
        stepSkip(k, ref skipHoist)
        if skipHoist == 0 {
          reqIdx(r.Index, frame.LayerCount, "layer index")
          SelectDraw(i, chunkIdx)
          drawClipChain = r.ClipChainId
          CompositeHoistedLayer(cmd, frame, r.Index, releaseHoisted)
        }
      } else if layerDepth == 0 && i < plannedOccCount && occPlan[i] == OccCovered {
        skippedOccCount++
      } else if k == SceneDrawKind.LayerBegin && partial && layerDepth == 0
        && !LayerIntersectsDamage(frame, r.Index, dmg) { skipLayer = 1 }
      else if k == SceneDrawKind.LayerBegin && layerDepth == 0
        && r.Index >= 0 && r.Index < hoists.Length && hoists[r.Index].Recorded {
        if releaseHoisted { hoists[r.Index].Recorded = false }
        skipHoist = 1
        if activePyramid != nil { addDirtyRect(pyramidDirty, frame.Layer(r.Index).Bounds) }
      } else if !partial || layerDepth > 0 || k == SceneDrawKind.RectClipBegin || k == SceneDrawKind.RectClipEnd
        || k == SceneDrawKind.LayerBegin || k == SceneDrawKind.LayerEnd || (k == SceneDrawKind.GeneratorEffect
          ? LayerIntersectsDamage(frame, r.Index, dmg)
          : boundsHitsDmg(frame.Chunks[chunkIdx].Bounds, dmg)) {
        SelectDraw(i, chunkIdx)
        DispatchDraw(cmd, r, frame, i, chunkIdx)
      }
    }
    while chunkIdx < frame.ChunkCount {
      ValidateChunk(frame, frame.Chunks[chunkIdx])
      chunkIdx++
    }
    vkCheck(clipDepth == 1 && layerDepth == 0 && curTarget == nil, "Primitive stack unbalanced")
    FlushPendingDraws(cmd)
    if releaseHoisted {
      for j in 0 ... hoists.Length {
        hoists[j].Recorded = false
        if let t = hoists[j].Target {
          hoists[j].Target = nil
          layerPool?.ReleaseForReuse(t)
        }
      }
    }
    ReleaseActivePyramid()
    return MakeResult()
  }

  private func LayerIntersectsDamage(frame SceneFrame, idx int32, dmg VulkanDamageRegion) bool {
    reqIdx(idx, frame.LayerCount, "layer index")
    let l = frame.Layer(idx)
    return l.OriginX + float32(l.ExtentWidth) > float32(dmg.X) && l.OriginX < float32(dmg.Right)
      && l.OriginY + float32(l.ExtentHeight) > float32(dmg.Y) && l.OriginY < float32(dmg.Bottom)
  }

  private func BeginTransformCache(n int32) {
    vkGrow(ref resTrans, resTrans.Length, n)
    transStamp++
    if transStamp == 0uL {
      for i in 0 ... resTrans.Length { resTrans[i].Stamp = 0uL }
      transStamp = 1uL
    }
  }

  private func ReleaseActivePyramid() {
    if activePyramid == nil { return }
    layerPool?.ReleasePyramidForReuse(activePyramid)
    activePyramid = nil
    boundPyramid = nil
    pyramidDirty.Clear()
  }

  private func GradRecs(frame SceneFrame, start int32, count int32) uint64 {
    ValidateGradientStops(frame, start, count)
    return count <= 4 ? 1uL : 1uL + (uint64(count) + 3uL) / 4uL
  }

  private func Req1(i int32, n int32, name string) uint64 {
    reqIdx(i, n, name)
    return 1uL
  }

  private func ComputeMaxAnalyticRecords(frame SceneFrame, sx float32, sy float32) uint64 {
    vkRng(frame.DrawRefCount >= 0, "draw count")
    var total = 0uL
    for j in 0 ... frame.DrawRefCount {
      let r = frame.DrawRefs[j]
      let i = r.Index
      let n = switch r.Kind {
        case SceneDrawKind.SolidBox: Req1(i, frame.SolidBoxCount, "solid")
        case SceneDrawKind.RoundedBox: {
          reqIdx(i, frame.RoundedBoxCount, "rounded")
          5uL
        }
        case SceneDrawKind.Underline: Req1(i, frame.UnderlineCount, "underline")
        case SceneDrawKind.BackdropBlur: Req1(i, frame.BackdropBlurCount, "blur")
        case SceneDrawKind.CachedImage, SceneDrawKind.AnalyticPathBand: 1uL
        case SceneDrawKind.Shadow: 4uL
        case SceneDrawKind.GeneratorEffect: 2uL
        case SceneDrawKind.PerEdgeBorder: {
          reqIdx(i, frame.PerEdgeBorderCount, "border")
          frame.PerEdgeBorders[i].Style == uint32(int32(BorderStyle.Solid)) ? 8uL : 1uL
        }
        case SceneDrawKind.LinearGradient: {
          reqIdx(i, frame.LinearGradientCount, "linear")
          let g = frame.LinearGradients[i]
          let recs = GradRecs(frame, g.StopStart, g.StopCount)
          g.StopCount == 2 ? 5uL : recs
        }
        case SceneDrawKind.RadialGradient: {
          reqIdx(i, frame.RadialGradientCount, "radial")
          GradRecs(frame, frame.RadialGradients[i].StopStart, frame.RadialGradients[i].StopCount)
        }
        case SceneDrawKind.LayerBegin: {
          let rad = BackdropBlurRadius(frame.Layer(i), frame)
          rad > 0.0F ? 3uL + uint64(MathF.Ceiling(MathF.Log2(MathF.Max(1.0F, rad * sx))))
            + uint64(MathF.Ceiling(MathF.Log2(MathF.Max(1.0F, rad * sy)))) : 0uL
        }
        case SceneDrawKind.LayerEnd: frame.Layer(i).EffectIndex >= 0 ? 2uL : 1uL
        default: 0uL
      }
      if n > 0uL {
        vkRng(total <= uint64(Int32.MaxValue) - n, "draw count")
        total += n
      }
    }
    return total == 0uL ? 1uL : total
  }

  private func ValidateBorrowedBackdrop(rec LayerRecord) VulkanOffscreenLayerTarget? {
    if (rec.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) == 0u { return nil }
    vkCheck(rec.EffectIndex >= 0 && (rec.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u
      && layerDepth > 0, "Invalid borrowed backdrop")
    let outer = layerStates[layerDepth - 1]
    vkCheck((outer.Record.BlendMode != 0u || (outer.Record.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u)
      && outer.Record.OriginX == rec.OriginX && outer.Record.OriginY == rec.OriginY
      && outer.Record.ExtentWidth == rec.ExtentWidth
      && outer.Record.ExtentHeight == rec.ExtentHeight, "Borrowed backdrop geometry mismatch")
    return prepass ? nil
      : (outer.BackdropTarget ?? throw InvalidOperationException("Borrowed backdrop unavailable"))
  }

  private func EnterLayerPass(
    cmd VkCommandBuffer, rec LayerRecord, target VulkanOffscreenLayerTarget,
    backdrop VulkanOffscreenLayerTarget?, dx float32, dy float32,
    load bool, needsBackdrop bool) {
    target.TransitionToColorAttachment(cmd, discardContents: !load)
    let ts = BeginTs(VulkanDiagnosticTimestampStage.Offscreen, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
    BeginRender(cmd, VkRect2D{ extent: target.ContentExtent }, target.ImageView, load)
    PushLayerState(rec, target, backdrop, target, dx, dy, target.ContentExtent, ts)
    if (rec.Flags & uint32(LayerRecordFlags.ExpandedBackdropCapture)) != 0u {
      let clip = PrimitiveClip{
        Left: int32(MathF.Floor(rec.Bounds.X - rec.OriginX)),
        Top: int32(MathF.Floor(rec.Bounds.Y - rec.OriginY)),
        Right: int32(MathF.Ceiling(rec.Bounds.Right - rec.OriginX)),
        Bottom: int32(MathF.Ceiling(rec.Bounds.Bottom - rec.OriginY)),
      }
      clipStack[0] = clip
      for i in 1 ... clipDepth { clipStack[i] = Intersect(clipStack[i], clip) }
    } else if rec.EffectIndex >= 0 || needsBackdrop { clipStack[0] = FullClip() }
    SetLayerViewport(cmd)
    SetScissor(cmd, clipStack[clipDepth - 1])
  }

  private func PushLayerState(
    rec LayerRecord, target VulkanOffscreenLayerTarget?, backdrop VulkanOffscreenLayerTarget?,
    nextTarget VulkanOffscreenLayerTarget?, dx float32, dy float32,
    nextPhys VkExtent2D, ts int32) {
    let off = layerDepth * clipStack.Length
    let prevView = view
    layerStates[layerDepth] = VulkanLayerRenderState{
      Record: rec, Target: target, BackdropTarget: backdrop, ParentTarget: curTarget,
      ParentView: prevView, ParentClipDepth: clipDepth, ClipSnapOffset: off, TimestampHandle: ts,
    }
    Array.Copy(clipStack, 0, layerClipSnaps, off, clipDepth)
    Array.Copy(rectClipStack, 0, layerRectSnaps, off, clipDepth)
    layerDepth++
    curTarget = nextTarget
    view = RendererTargetView{
      OriginX: rec.OriginX, OriginY: rec.OriginY, DitherX: dx, DitherY: dy,
      Extent: VkExtent2D{ width: rec.ExtentWidth, height: rec.ExtentHeight },
      PhysExtent: nextPhys, ForceZeroScissor: prevView.ForceZeroScissor,
    }
    let ox = rec.OriginX - prevView.OriginX
    let oy = rec.OriginY - prevView.OriginY
    for i in 0 ... clipDepth {
      clipStack[i] = translateClip(layerClipSnaps[off + i], ox, oy, view.Extent)
    }
  }

  private func PopLayerState(st VulkanLayerRenderState) {
    layerDepth--
    curTarget = st.ParentTarget
    view = st.ParentView
    clipDepth = st.ParentClipDepth
    Array.Copy(layerClipSnaps, st.ClipSnapOffset, clipStack, 0, clipDepth)
    Array.Copy(layerRectSnaps, st.ClipSnapOffset, rectClipStack, 0, clipDepth)
  }

  private func ComputeRemainingRootClip(frame SceneFrame, startDrawIdx int32) PrimitiveClip {
    let baseC = clipStack[0]
    if startDrawIdx < 0 || startDrawIdx >= frame.DrawRefCount { return baseC }
    var (hasAny, minL, minT, maxR, maxB) = (false, Int32.MaxValue, Int32.MaxValue, Int32.MinValue, Int32.MinValue)
    var (depth, cIdx) = (0, activeChunkIdx)
    for j in startDrawIdx ... frame.DrawRefCount {
      cIdx = ChunkOfDraw(frame, j, cIdx)
      let r = frame.DrawRefs[j]
      let k = r.Kind
      if k == SceneDrawKind.LayerBegin {
        if depth == 0 && (!activePartial || LayerIntersectsDamage(frame, r.Index, activeDmg)) {
          let b = frame.Layer(r.Index).Bounds
          if b.IsEmpty { return baseC }
          let pb = paddedBounds(b.X, b.Y, b.Right, b.Bottom)
          hasAny = true
          minL = Math.Min(minL, pb.Left)
          minT = Math.Min(minT, pb.Top)
          maxR = Math.Max(maxR, pb.Right)
          maxB = Math.Max(maxB, pb.Bottom)
        }
        depth++
        continue
      }
      if k == SceneDrawKind.LayerEnd {
        if depth > 0 { depth-- }
        else {
          let b = frame.Layer(r.Index).Bounds
          if b.IsEmpty { return baseC }
          let pb = paddedBounds(b.X, b.Y, b.Right, b.Bottom)
          hasAny = true
          minL = Math.Min(minL, pb.Left)
          minT = Math.Min(minT, pb.Top)
          maxR = Math.Max(maxR, pb.Right)
          maxB = Math.Max(maxB, pb.Bottom)
        }
        continue
      }
      if depth > 0 || k == SceneDrawKind.Transform || k == SceneDrawKind.RectClipBegin || k == SceneDrawKind.RectClipEnd {
        continue
      }
      if k == SceneDrawKind.GeneratorEffect {
        if activePartial && !LayerIntersectsDamage(frame, r.Index, activeDmg) { continue }
        let b = frame.Layer(r.Index).Bounds
        if b.IsEmpty { return baseC }
        let pb = paddedBounds(b.X, b.Y, b.Right, b.Bottom)
        hasAny = true
        minL = Math.Min(minL, pb.Left)
        minT = Math.Min(minT, pb.Top)
        maxR = Math.Max(maxR, pb.Right)
        maxB = Math.Max(maxB, pb.Bottom)
      } else {
        if cIdx >= frame.ChunkCount { return baseC }
        let cb = frame.Chunks[cIdx].Bounds
        if activePartial && !boundsHitsDmg(cb, activeDmg) { continue }
        if cb.IsEmpty { return baseC }
        let pb = paddedBounds(cb.X, cb.Y, cb.Right, cb.Bottom)
        hasAny = true
        minL = Math.Min(minL, pb.Left)
        minT = Math.Min(minT, pb.Top)
        maxR = Math.Max(maxR, pb.Right)
        maxB = Math.Max(maxB, pb.Bottom)
      }
    }
    if !hasAny { return baseC }
    let tight = Intersect(baseC, PrimitiveClip{ Left: minL, Top: minT, Right: maxR, Bottom: maxB })
    return isEmptyClip(tight) ? baseC : tight
  }

  private func ResumeActiveTarget(cmd VkCommandBuffer, frame SceneFrame? = nil, transitionParent bool = false) {
    if let p = curTarget {
      if transitionParent { p.TransitionToColorAttachment(cmd) }
      SetActiveTs(true)
      BeginRender(cmd, VkRect2D{ extent: view.PhysExtent }, p.ImageView, true)
    } else {
      if transitionParent { TransitionRoot(cmd, false) }
      let c = if let f = frame { ComputeRemainingRootClip(f, activeDrawIdx) } else { clipStack[0] }
      SetActiveTs(true)
      BeginRender(cmd, VulkanPreTransform.TransformRect(VkRect2D{
        offset: VkOffset2D{ x: c.Left, y: c.Top },
        extent: VkExtent2D{ width: uint32(c.Right - c.Left), height: uint32(c.Bottom - c.Top) },
      }, rootExt, rootPreTransform), rootView, true)
      SetLayerViewport(cmd)
      SetScissor(cmd, Intersect(clipStack[clipDepth - 1], c))
      return
    }
    SetLayerViewport(cmd)
    SetScissor(cmd, clipStack[clipDepth - 1])
  }

  private func TimedCopyBackdrop(
    cmd VkCommandBuffer, rec LayerRecord, dst VulkanOffscreenLayerTarget) {
    let h = BeginTs(VulkanDiagnosticTimestampStage.Effects, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
    CopyBackdrop(cmd, rec, dst)
    EndTs(h, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
  }

  private func SuspendActivePass(cmd VkCommandBuffer) {
    FlushPendingDraws(cmd)
    vk.vkCmdEndRendering(cmd)
    SetActiveTs(false)
    ClearSampled()
  }

  private func CheckLayerStart(
    rec LayerRecord, frame SceneFrame, idx int32, out dx float32, out dy float32) VulkanOffscreenLayerPool {
    guard let pool = layerPool else { throw NotSupportedException("Layer pool unavailable") }
    vkCheck(layerDepth < layerStates.Length, "Layer depth exceeded")
    vkRng(rec.ExtentWidth != 0u && rec.ExtentHeight != 0u, "extent")
    let d = layerDither(rec, frame, idx)
    dx = d.Item1
    dy = d.Item2
    return pool
  }

  private func BeginHoistedLayer(
    cmd VkCommandBuffer, rec LayerRecord, frame SceneFrame, idx int32) {
    let pool = CheckLayerStart(rec, frame, idx, out var dx, out var dy)
    let target = pool.AcquireLayer(idx)
    pool.RecordLayerPass(uint64(rec.ExtentWidth), uint64(rec.ExtentHeight))
    EnterLayerPass(cmd, rec, target, nil, dx, dy, false, false)
  }

  private func EndHoistedLayer(cmd VkCommandBuffer, rec LayerRecord, idx int32) {
    vkCheck(layerDepth == 1, "Hoisted layer stack underflow")
    let st = layerStates[0]
    vkCheck(SameResourceId(st.Record.OffscreenTargetId, rec.OffscreenTargetId), "Hoisted layer mismatch")
    FlushPendingDraws(cmd)
    let target = vkReq(st.Target, "Hoisted target missing")
    CloseLayerPass(cmd, st, target, false)
    let key = hoists[idx].ContentKey
    if key != 0uL {
      target.RetainedContentId = st.Record.OffscreenTargetId.LogicalId
      target.RetainedContentKey = key
    }
    hoists[idx].Target = target
    hoists[idx].Record = st.Record
  }

  private func CompositeLayerAndRelease(
    cmd VkCommandBuffer, rec LayerRecord, target VulkanOffscreenLayerTarget,
    backdrop VulkanOffscreenLayerTarget?, frame SceneFrame, idx int32,
    releaseBackdrop bool, releaseTarget bool = true) {
    layerPool?.RecordLayerComposite(uint64(rec.ExtentWidth), uint64(rec.ExtentHeight))
    EmitLayer(cmd, rec, target, backdrop, frame, idx)
    FlushPendingDraws(cmd)
    if sampled.Target != nil { ClearSampled() }
    if let pool = layerPool {
      if releaseTarget { pool.ReleaseForReuse(target) }
      if releaseBackdrop { if let b = backdrop { pool.ReleaseForReuse(b) } }
    }
  }

  private func CompositeHoistedLayer(
    cmd VkCommandBuffer, frame SceneFrame, idx int32, releaseTarget bool = true) {
    if HasPendingDraws() { FlushPendingDraws(cmd) }
    reqIdx(idx, hoists.Length, "hoisted layer")
    let target = vkReq(hoists[idx].Target, "Hoisted layer target unavailable")
    let saved = hoists[idx].Record
    if releaseTarget { hoists[idx].Target = nil }
    CompositeLayerAndRelease(cmd, saved, target, nil, frame, idx, false, releaseTarget)
  }

  private func BeginLayer(cmd VkCommandBuffer, rec LayerRecord, frame SceneFrame, idx int32) {
    let pool = CheckLayerStart(rec, frame, idx, out var dx, out var dy)
    let borrowed = ValidateBorrowedBackdrop(rec)
    if prepass {
      BlurBackdrop(cmd, rec, frame, nil)
      PushLayerState(rec, pool.PreparedLayer(idx), pool.PreparedLayer(idx, true),
        nil, dx, dy, pool.LayerExtent(idx), -1)
      return
    }
    let borrows = (rec.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u
    let preserves = (rec.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
    let blurRad = BackdropBlurRadius(rec, frame)
    let blurOnly = blurRad > 0.0F
      && frame.ShaderEffects[rec.EffectIndex].Program == BackdropBlurEffect.Shared
    let cached = blurOnly && reuseBackdrops && pool.LayerResolutionShift == 0
      && pool.FindBackdrop(rec, true) != nil ? pool.FindBackdrop(rec, acquire: true) : nil
    let target = cached ?? pool.AcquireLayer(idx)
    var retain = cached != nil
    let needsBack = preserves || rec.BlendMode != 0u
      || (rec.EffectIndex >= 0 && (rec.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u)
    var active = rec
    var back = if cached != nil { pool.FindBackdrop(rec, true, true) }
      else if borrows { borrowed }
      else if needsBack { pool.AcquireLayer(idx, true) } else { nil }
    pool.RecordLayerPass(uint64(rec.ExtentWidth), uint64(rec.ExtentHeight))
    SuspendActivePass(cmd)
    ReleaseActivePyramid()
    if needsBack && !borrows && cached == nil {
      guard let cap = back else { throw InvalidOperationException("Layer backdrop unavailable") }
      TimedCopyBackdrop(cmd, rec, cap)
    }
    if needsBack && blurRad > 0.0F && cached == nil {
      let blurred = BlurBackdrop(cmd, rec, frame, back, blurOnly, blurOnly ? target : nil)
      if blurOnly {
        retain = blurred == target
        if blurred != target {
          guard let src = blurred else { throw InvalidOperationException("Backdrop source missing") }
          let h = BeginTs(VulkanDiagnosticTimestampStage.Effects, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
          CopyBackdropCapture(cmd, src, target)
          EndTs(h, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT)
        }
      } else {
        if blurred != back { active.Flags &= ~uint32(LayerRecordFlags.BorrowsParentBackdrop) }
        back = blurred
      }
    }
    if target == back { back = nil }
    if blurOnly && retain {
      target.RetainedBackdrop = rec
      target.RetainedBackdropSource = false
      if let b = back {
        b.RetainedBackdrop = rec
        b.RetainedBackdropSource = true
      }
    }
    if preserves { TimedCopyBackdrop(cmd, rec, target) }
    EnterLayerPass(cmd, active, target, back, dx, dy, blurOnly || preserves, needsBack)
  }

  private func CloseLayerPass(
    cmd VkCommandBuffer, st VulkanLayerRenderState,
    target VulkanOffscreenLayerTarget, transitionBack bool) {
    vk.vkCmdEndRendering(cmd)
    ClearSampled()
    ReleaseActivePyramid()
    EndTs(st.TimestampHandle, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT)
    target.TransitionToShaderRead(cmd)
    if transitionBack { st.BackdropTarget?.TransitionToShaderRead(cmd) }
    PopLayerState(st)
  }

  private func EndLayer(cmd VkCommandBuffer, rec LayerRecord, frame SceneFrame, idx int32) {
    vkCheck(layerDepth > 0, "Layer stack underflow")
    let st = layerStates[layerDepth - 1]
    vkCheck(SameResourceId(st.Record.OffscreenTargetId, rec.OffscreenTargetId),
      "Layer record mismatch")
    if prepass {
      PopLayerState(st)
      EmitLayer(cmd, st.Record, st.Target, st.BackdropTarget, frame, idx)
      return
    }
    FlushPendingDraws(cmd)
    guard let target = st.Target else { throw InvalidOperationException("Layer target missing") }
    let borrows = (st.Record.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u
    CloseLayerPass(cmd, st, target, !borrows)
    ResumeActiveTarget(cmd, frame)
    CompositeLayerAndRelease(cmd, st.Record, target, st.BackdropTarget, frame, idx, !borrows)
  }

  private func SetActiveTs(resume bool) {
    if prepass { return }
    let stage = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
    if curTarget != nil {
      if layerDepth <= 0 { return }
      if resume { layerStates[layerDepth - 1].TimestampHandle = BeginTs(VulkanDiagnosticTimestampStage.Offscreen, stage) }
      else if layerStates[layerDepth - 1].TimestampHandle >= 0 {
        EndTs(layerStates[layerDepth - 1].TimestampHandle, stage)
        layerStates[layerDepth - 1].TimestampHandle = -1
      }
    } else if resume && tsState != nil && !rootTsActive {
      let _ = BeginTs(VulkanDiagnosticTimestampStage.Main, stage)
      rootTsActive = true
    } else if !resume && rootTsActive {
      let _ = tsState?.EndTimestampStage(rootCmd, tsSlot, VulkanDiagnosticTimestampStage.Main, tsCtx)
      rootTsActive = false
    }
  }

  private func BeginRender(cmd VkCommandBuffer, area VkRect2D, imgView VkImageView, load bool) {
    var att = VkRenderingAttachmentInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_ATTACHMENT_INFO, imageView: imgView,
      imageLayout: VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, resolveMode: VkConstants.VK_RESOLVE_MODE_NONE,
      loadOp: load ? VkConstants.VK_ATTACHMENT_LOAD_OP_LOAD : VkConstants.VK_ATTACHMENT_LOAD_OP_CLEAR,
      storeOp: VkConstants.VK_ATTACHMENT_STORE_OP_STORE,
    }
    var rend = VkRenderingInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_RENDERING_INFO,
      renderArea: area, layerCount: 1u, colorAttachmentCount: 1u, pColorAttachments: &att,
    }
    vk.vkCmdBeginRendering(cmd, &rend)
  }

  private func RecordPairedBarriers(
    cmd VkCommandBuffer, a VulkanOffscreenLayerTarget, aL VkImageLayout,
    b VulkanOffscreenLayerTarget, bL VkImageLayout) {
    let bars *VkImageMemoryBarrier2 = stackalloc[2]VkImageMemoryBarrier2
    var n = 0u
    if a.TryBuildBarrier(aL, out var b0) {
      bars[int32(n)] = b0
      n++
    }
    if b.TryBuildBarrier(bL, out var b1) {
      bars[int32(n)] = b1
      n++
    }
    if n == 0u { return }
    var dep = VkDependencyInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
      imageMemoryBarrierCount: n, pImageMemoryBarriers: bars,
    }
    vk.vkCmdPipelineBarrier2(cmd, &dep)
  }

  private func CopyBackdropCapture(
    cmd VkCommandBuffer, src VulkanOffscreenLayerTarget, dst VulkanOffscreenLayerTarget) {
    let (srcL, dstL, readL) = (VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
    RecordPairedBarriers(cmd, src, srcL, dst, dstL)
    let sub = colorSubLayers()
    var reg = VkImageCopy{
      srcSubresource: sub, dstSubresource: sub,
      extent: VkExtent3D{
        width: dst.ContentExtent.width, height: dst.ContentExtent.height, depth: 1u,
      },
    }
    vk.vkCmdCopyImage(cmd, src.Image, srcL, dst.Image, dstL, 1u, &reg)
    RecordPairedBarriers(cmd, src, readL, dst, readL)
  }

  private func CopyBackdrop(
    cmd VkCommandBuffer, rec LayerRecord, dst VulkanOffscreenLayerTarget) {
    let srcImg = curTarget?.Image ?? rootImg
    let (srcL, dstL) = (VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL)
    var sx0 = int32(MathF.Floor(rec.OriginX - view.OriginX))
    var sy0 = int32(MathF.Floor(rec.OriginY - view.OriginY))
    var (w, h) = (int32(rec.ExtentWidth), int32(rec.ExtentHeight))
    clipCopyAxis(ref sx0, out var dx0, ref w, int32(view.Extent.width))
    clipCopyAxis(ref sy0, out var dy0, ref h, int32(view.Extent.height))
    let needClear = dx0 != 0 || dy0 != 0 || w != int32(rec.ExtentWidth) || h != int32(rec.ExtentHeight)
    dst.TransitionToTransferDestination(cmd)
    if needClear {
      var clear = VkClearColorValue{}
      var sr = VulkanTransitions.ColorSubresourceRange()
      vk.vkCmdClearColorImage(cmd, dst.Image, dstL, &clear, 1u, &sr)
    }
    if let p = curTarget { p.TransitionToTransferSource(cmd) } else { TransitionRoot(cmd, true) }
    if w > 0 && h > 0 {
      if needClear {
        VulkanTransitions.RecordImage(cmd, vk.vkCmdPipelineBarrier2, dst.Image,
          VulkanTransitions.ColorSubresourceRange(), dstL, dstL,
          VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
          VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
      }
      let sub = colorSubLayers()
      let pt = ActivePreTransform()
      if pt == 2u || view.PhysExtent.width != view.Extent.width || view.PhysExtent.height != view.Extent.height
        || dst.ContentExtent.width != rec.ExtentWidth || dst.ContentExtent.height != rec.ExtentHeight {
        let sx = float32(view.PhysExtent.width) / float32(view.Extent.width)
        let sy = float32(view.PhysExtent.height) / float32(view.Extent.height)
        let dx = float32(dst.ContentExtent.width) / float32(rec.ExtentWidth)
        let dy = float32(dst.ContentExtent.height) / float32(rec.ExtentHeight)
        let bx0 = int32(MathF.Floor(float32(sx0) * sx))
        let by0 = int32(MathF.Floor(float32(sy0) * sy))
        let bx1 = blitEnd(sx0 + w, sx, view.PhysExtent.width)
        let by1 = blitEnd(sy0 + h, sy, view.PhysExtent.height)
        let (rx0, ry0, rx1, ry1) = pt == 2u
          ? (int32(view.PhysExtent.width) - bx0, int32(view.PhysExtent.height) - by0,
             int32(view.PhysExtent.width) - bx1, int32(view.PhysExtent.height) - by1)
          : (bx0, by0, bx1, by1)
        var blit = VkImageBlit{
          srcSubresource: sub, dstSubresource: sub,
          srcOffset0: VkOffset3D{ x: rx0, y: ry0 },
          srcOffset1: VkOffset3D{ x: rx1, y: ry1, z: 1 },
          dstOffset0: VkOffset3D{
            x: int32(MathF.Floor(float32(dx0) * dx)), y: int32(MathF.Floor(float32(dy0) * dy)),
          },
          dstOffset1: VkOffset3D{
            x: blitEnd(dx0 + w, dx, dst.ContentExtent.width),
            y: blitEnd(dy0 + h, dy, dst.ContentExtent.height), z: 1,
          },
        }
        vk.vkCmdBlitImage(cmd, srcImg, srcL, dst.Image, dstL, 1u, &blit, VkConstants.VK_FILTER_LINEAR)
      } else {
        var reg = VkImageCopy{
          srcSubresource: sub, srcOffset: VkOffset3D{ x: sx0, y: sy0 },
          dstSubresource: sub, dstOffset: VkOffset3D{ x: dx0, y: dy0 },
          extent: VkExtent3D{ width: uint32(w), height: uint32(h), depth: 1u },
        }
        vk.vkCmdCopyImage(cmd, srcImg, srcL, dst.Image, dstL, 1u, &reg)
      }
    }
    dst.TransitionToShaderRead(cmd)
    if let p = curTarget { p.TransitionToColorAttachment(cmd) } else { TransitionRoot(cmd, false) }
  }

  private func TransitionRoot(cmd VkCommandBuffer, toSrc bool) {
    let dstL = toSrc ? VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL : VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
    if rootLayout == dstL { return }
    let colorS = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
    let xferS = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
    let colorW = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
    let xferR = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
    VulkanTransitions.RecordImage(cmd, vk.vkCmdPipelineBarrier2, rootImg,
      VulkanTransitions.ColorSubresourceRange(), rootLayout, dstL,
      toSrc ? colorS : xferS, toSrc ? colorW : xferR,
      toSrc ? xferS : colorS, toSrc ? xferR : (VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT | colorW))
    rootLayout = dstL
  }

  private func SetLayerViewport(cmd VkCommandBuffer) {
    batch.TextPushValid = false
    let phys = VulkanPreTransform.SwapExtent(view.PhysExtent, ActivePreTransform())
    var vp = VkViewport{
      width: float32(phys.width), height: float32(phys.height),
      minDepth: 0.0F, maxDepth: 1.0F,
    }
    vk.vkCmdSetViewport(cmd, 0u, 1u, &vp)
  }

  private func FullClip() PrimitiveClip ->
    PrimitiveClip{ Right: int32(view.Extent.width), Bottom: int32(view.Extent.height) }

  private func DisposeAll(afterLoss bool) {
    if disposed { return }
    disposed = true
    if afterLoss {
      pathData.DisposeAfterDeviceLoss()
      scissorTable.DisposeAfterDeviceLoss()
      DisposeFallbackDescriptors()
      primData.DisposeAfterDeviceLoss()
      textData.DisposeAfterDeviceLoss()
      strokeData?.DisposeAfterDeviceLoss()
    } else {
      pathData.Dispose()
      scissorTable.Dispose()
      DisposeFallbackDescriptors()
      primData.Dispose()
      textData.Dispose()
      strokeData?.Dispose()
    }
  }

  public func Dispose() -> DisposeAll(false)
  public func DisposeAfterDeviceLoss() -> DisposeAll(true)

  private func CreateFallbackDescriptors() {
    try {
      let im = VulkanImageFactory.Create2D(dev, vk, alloc, acc,
        VkExtent2D{ width: 1u, height: 1u }, VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
        uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT) | uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT),
        uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequired, forceDedicated: true, ownerId: ownerId)
      fb.Img = im.Image
      fb.ImgView = im.ImageView
      fb.ImgAlloc = im.Allocation
      fb.Sampler = VulkanImageFactory.CreateSampler(dev, vk, acc, VkConstants.VK_FILTER_NEAREST,
        VkConstants.VK_SAMPLER_MIPMAP_MODE_NEAREST, 1.0F, "vkCreateSampler failed")
      let st = VulkanBufferFactory.CreateMapped(dev, vk, alloc, acc, FallbackBufBytes,
        uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT),
        VulkanMemoryPolicy.HostVisibleCoherentCached, ownerId: ownerId)
      fb.StrokeBuf = st.Buffer
      fb.StrokeAlloc = st.Allocation
      Span[uint32](st.Allocation.mapped, 4).Clear()
      let _ = alloc.FlushBeforeSubmit(st.Allocation, 0uL, FallbackBufBytes)
      let sizes *VkDescriptorPoolSize = stackalloc[2]VkDescriptorPoolSize
      sizes[0] = VkDescriptorPoolSize{ _type: VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, descriptorCount: 1u }
      sizes[1] = VkDescriptorPoolSize{ _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER, descriptorCount: 1u }
      let layouts *VkDescriptorSetLayout = stackalloc[2]VkDescriptorSetLayout
      layouts[0] = imgs!!.DescriptorSetLayout
      layouts[1] = primState.StrokeDescriptorSetLayout
      let sets *VkDescriptorSet = stackalloc[2]VkDescriptorSet
      fb.Pool = VulkanDescriptorFactory.CreatePoolAndAllocate(
        dev, vk, acc, sizes, 2u, layouts, 2u, sets).Pool
      fb.ImgSet = sets[0]
      fb.StrokeSet = sets[1]
      VulkanDescriptorFactory.WriteCombinedImageSampler(dev, vk, fb.ImgSet, 0u, fb.Sampler,
        fb.ImgView, VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
      VulkanDescriptorFactory.WriteStorageBuffer(dev, vk, fb.StrokeSet, 0u, fb.StrokeBuf, 0uL,
        FallbackBufBytes)
    } catch (_ Exception) {
      DisposeFallbackDescriptors()
      rethrow
    }
  }

  private func RecordFallbackImageInit(cmd VkCommandBuffer) {
    var sr = VulkanTransitions.ColorSubresourceRange()
    let dstL = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
    VulkanTransitions.RecordImage(cmd, vk.vkCmdPipelineBarrier2, fb.Img, sr,
      VkConstants.VK_IMAGE_LAYOUT_UNDEFINED, dstL, VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT,
      VkConstants.VK_ACCESS_2_NONE, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
    var clear = VkClearColorValue{}
    Span[float32](*float32(&clear), 4).Fill(1.0F)
    vk.vkCmdClearColorImage(cmd, fb.Img, dstL, &clear, 1u, &sr)
    VulkanTransitions.RecordImage(cmd, vk.vkCmdPipelineBarrier2, fb.Img, sr, dstL,
      VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL, VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT, VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
      VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
  }

  private func DisposeFallbackDescriptors() {
    if fb.Pool != VkDescriptorPool.Null {
      VulkanImageFactory.DestroyDescriptorPool(dev, vk, ref fb.Pool, acc, true)
      VulkanImageFactory.ReleaseAccounting(acc, 2, true)
    }
    VulkanImageFactory.DestroyBuffer(dev, vk, ref fb.StrokeBuf, acc, true)
    if let a = fb.StrokeAlloc { VulkanImageFactory.ReleaseAllocation(alloc, a, true) }
    VulkanImageFactory.DestroySampler(dev, vk, ref fb.Sampler, acc, true)
    VulkanImageFactory.DestroyImageView(dev, vk, ref fb.ImgView, acc, true)
    VulkanImageFactory.DestroyImage(dev, vk, ref fb.Img, acc, true)
    if let a = fb.ImgAlloc { VulkanImageFactory.ReleaseAllocation(alloc, a, true) }
    fb = RendererFallbackState{}
  }
}

package Goo.Wasm

import Goo
import Goo.Embedding
import Goo.Wasm.Interop
import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.InteropServices

private struct BrowserTextParamKey : IEquatable[BrowserTextParamKey] {
  internal let OriginXBits uint32
  internal let OriginYBits uint32
  internal let ScrollXBits uint32
  internal let ScrollYBits uint32
  internal let RectScissor uint32
  internal let ViewportW int32
  internal let ViewportH int32

  internal init(
    originXBits uint32, originYBits uint32,
    scrollXBits uint32, scrollYBits uint32,
    rectScissor uint32, viewportW int32, viewportH int32
  ) {
    OriginXBits = originXBits
    OriginYBits = originYBits
    ScrollXBits = scrollXBits
    ScrollYBits = scrollYBits
    RectScissor = rectScissor
    ViewportW = viewportW
    ViewportH = viewportH
  }

  public func Equals(other BrowserTextParamKey) bool ->
    OriginXBits == other.OriginXBits && OriginYBits == other.OriginYBits
      && ScrollXBits == other.ScrollXBits && ScrollYBits == other.ScrollYBits
      && RectScissor == other.RectScissor
      && ViewportW == other.ViewportW && ViewportH == other.ViewportH

  public override func Equals(obj object?) bool ->
    if let other = obj as BrowserTextParamKey? { Equals(other) } else { false }

  public override func GetHashCode() int32 ->
    HashCode.Combine(OriginXBits, OriginYBits, ScrollXBits, ScrollYBits, RectScissor, ViewportW, ViewportH)
}

private sealed class BrowserUploadedImage {
  internal var Slot int32
  internal var LogicalId uint64
  internal var Version uint64
  internal var GlyphCount int32
  internal var Stamp int32
  internal var Width int32
  internal var Height int32
  internal var Pixels []uint8 = Array.Empty[uint8]()
  internal var Pin GCHandle
  internal var LastFrame uint64
}

private struct BrowserLayerPoolSlot {
  internal var AllocWidth int32
  internal var AllocHeight int32
  internal var InUse bool
}

private struct BrowserLayerState {
  internal var Record LayerRecord
  internal var TargetSlot int32
  internal var BackdropSlot int32
  internal var ParentTargetSlot uint32
  internal var ParentOriginX float32
  internal var ParentOriginY float32
  internal var ParentExtent VkExtent2D
  internal var ParentPassConstIndex uint32
  internal var ParentClipDepth int32
  internal var ClipSnapshotOffset int32
  internal var NeedsBackdrop bool
  internal var PreservesBackdrop bool
  internal var BorrowedBackdrop bool
}

internal unsafe sealed class WebGpuWindowTarget : WindowRenderTarget {
  private const PipelineBatchedUiFast uint32 = 0u
  private const PipelineBatchedUi uint32 = 1u
  private const PipelinePathBand uint32 = 2u
  private const PipelinePathStroke uint32 = 3u
  private const PipelineTextFast uint32 = 4u
  private const PipelineText uint32 = 5u
  private const PipelineTextPaint uint32 = 6u
  private const PipelineBlend uint32 = 7u
  private const PipelineBlendReplace uint32 = 8u
  private const CmdShaderEffect uint32 = 9u
  private const CmdAcquireLayer uint32 = 16u
  private const CmdCopyTexture uint32 = 17u
  private const CmdBeginTarget uint32 = 18u
  private const RootTargetSlot uint32 = 0xFFFFFFFFu
  private const UniformStride int32 = 256
  private const PathMinPixelsPerUnit float32 = 0.0000152587890625F
  private const MaxLayerDepth int32 = 32
  private const ClipStackWidth int32 = 64

  private let handle int32
  private let atlases VulkanTextAtlasSet = VulkanTextAtlasSet(1048576uL)
  private let text VulkanTextScene
  private let images SoftwareImageScene = SoftwareImageScene()
  private let compiler VulkanSceneCompiler = VulkanSceneCompiler()
  private let scissorEncoder VulkanScissorEncoder = VulkanScissorEncoder()
  private let strokeEncoder VulkanPathStrokeEncoder = VulkanPathStrokeEncoder()

  private var packet *uint32
  private var primitives *VulkanPrimitiveGpuRecord
  private var primitiveCapacity int32
  private var primitiveCount int32
  private var transforms *VulkanTransformGpuRecord
  private var transformCapacity int32
  private var transformCount int32
  private var orders *uint32
  private var orderCapacity int32
  private var orderCount int32
  private var passConsts *uint8
  private var passConstCapacity int32
  private var passConstCount int32
  private var scissors *uint32
  private var scissorCapacity int32
  private var scissorWordCount int32
  private var paths *uint32
  private var pathCapacity int32
  private var pathWordCount int32
  private var strokes *uint32
  private var strokeCapacity int32
  private var strokeWordCount int32
  private var textRecords *HbGpuTextInstanceRecord
  private var textRecordCapacity int32
  private var textRecordCount int32
  private var textParams *uint8
  private var textParamCapacity int32
  private var textParamCount int32
  private var commands *uint32
  private var commandCapacity int32
  private var commandCount int32
  private var atlasPins []GCHandle = [32]GCHandle
  private var atlasUploads *int32
  private var atlasCapacity int32
  private var atlasCount int32
  private var imageUploads *int32
  private var imageUploadCapacity int32
  private var imageUploadCount int32
  private var passMetas *int32
  private var passMetaCapacity int32
  private var passMetaCount int32
  private var effectData *uint8
  private var effectDataCapacity int32
  private var effectDataByteCount int32
  private var effectParams *uint8
  private var effectParamCapacity int32
  private var effectParamCount int32
  private var effectMetas *int32
  private var effectMetaCapacity int32
  private var effectMetaCount int32
  private let effectPipelines Dictionary[uint64, int32] = Dictionary[uint64, int32]()
  private var nextEffectPipelineId int32
  private var forceZeroScissor bool
  private var backdropBlurEffect ShaderEffect?

  private let uploadedImages Dictionary[uint64, BrowserUploadedImage] = Dictionary[uint64, BrowserUploadedImage]()
  private let freeImageSlots Stack[int32] = Stack[int32]()
  private let staleImageIds List[uint64] = List[uint64]()
  private var nextImageSlot int32
  private var frameSerial uint64

  private let layerPool List[BrowserLayerPoolSlot] = List[BrowserLayerPoolSlot]()
  private var layerStates []BrowserLayerState = [MaxLayerDepth]BrowserLayerState
  private var layerClipSnapshots []int32 = [MaxLayerDepth * ClipStackWidth]int32
  private var layerDepth int32
  private var currentTargetSlot uint32 = RootTargetSlot
  private var currentOriginX float32
  private var currentOriginY float32
  private var currentPassConstIndex uint32

  private var activeRectClipStack []int32 = [ClipStackWidth]int32
  private var clipDepth int32 = 1
  private var currentDrawClipChainId int32
  private var activeExtent VkExtent2D
  private var frameScaleX float32 = 1.0F
  private var frameScaleY float32 = 1.0F

  private var resolvedTransforms []PrimitiveTransform = [8]PrimitiveTransform
  private var resolvedContentTransforms []PrimitiveTransform = [8]PrimitiveTransform
  private var resolvedScrollOffsets []ScrollTranslation = [8]ScrollTranslation
  private var resolvedTransformSlots []uint32 = [8]uint32
  private var resolvedTransformStamps []uint64 = [8]uint64
  private var transformCacheStamp uint64
  private let scrollSlotMap Dictionary[uint64, uint32] = Dictionary[uint64, uint32](16)
  private let textParamMap Dictionary[BrowserTextParamKey, uint32] = Dictionary[BrowserTextParamKey, uint32](16)

  private var width int32
  private var height int32
  private var hidden bool
  private var submitted bool
  private var needsRender bool = true
  private var hasPacket bool
  private var captureFailure Exception?

  internal init(handle int32) {
    this.handle = handle
    text = VulkanTextScene(atlases, VulkanColorGlyphAtlas(nativeBudgetBytes: 32uL * 1024uL * 1024uL, deferOfflineUploads: false))
    compiler.SetTextScene(text)
    compiler.SetImageScene(images)
    packet = *uint32(NativeMemory.AllocZeroed(32u, 4u))
  }

  public event PresentationAccepted Action[int64]
  public prop ProfileSink FrameProfileSink? { get -> nil }
  public prop NeedsRender bool {
    get -> (needsRender || images.RedrawRequired || text.RedrawRequired || text.ResourceDeferred
      || compiler.Frame.ShaderPlaybackActive) && !hidden
  }
  public prop MemoryPressureWaiting bool { get -> false }
  public prop LastFrameSubmitted bool { get -> submitted }
  public prop LastFrameDamageResult DamageResult {
    get -> submitted ? DamageResult.Rendered : DamageResult.Unchanged
  }
  public prop QueueWorkPending bool { get -> false }
  public prop RetirementWorkPending bool { get -> false }
  public prop SupportsCustomShaderEffects bool { get -> true }
  public prop CaptureFailure Exception? { get -> captureFailure }

  public func PrepareClose() bool -> true
  public func WaitForClose() { }
  public func SetVSync(value bool) { }
  public func SetHidden(value bool) { hidden = value }
  public func SetFrameDemand(presentRequired bool, forceRender bool) {
    if presentRequired || forceRender {
      needsRender = true
    }
  }
  public func BeginFrame() { submitted = false }
  public func ServicePendingSubmission() bool -> false
  public func PollQueueCompletion() bool -> false
  public func Resize(width int32, height int32) bool {
    this.width = width
    this.height = height
    needsRender = true
    return width >= 0 && height >= 0
  }

  public func Render(root Node?, portalRoot Node?, background Color, dpi Vector2, overlay DiagnosticOverlay?) {
    if overlay != nil { throw NotSupportedException("Browser diagnostic overlays are not supported") }
    if width <= 0 || height <= 0 {
      hasPacket = false
      needsRender = false
      return
    }
    let scaleX = dpi.X
    let scaleY = dpi.Y
    frameScaleX = scaleX
    frameScaleY = scaleY
    let logicalWidth = float32(width) / scaleX
    let logicalHeight = float32(height) / scaleY
    text.BeginCompile(uint64.MaxValue, MathF.Min(scaleX, scaleY))
    let result = compiler.Compile(root, portalRoot, background, logicalWidth, logicalHeight)
    images.CollectDisposed()
    if text.ResourceDeferred {
      hasPacket = false
      needsRender = true
      return
    }
    let frame = compiler.Frame
    if result.HasUnsupported {
      throw NotSupportedException("Unsupported scene node or primitive in browser renderer")
    }
    if frame.BackdropBlurCount != 0 {
      throw NotSupportedException("BackdropBlur is not supported in browser WebGPU")
    }
    VulkanWindowTarget.ScaleSceneFrame(frame, scaleX, scaleY)

    frameSerial++
    AssemblePathWords(frame)
    scissorEncoder.BeginBuild(frame, uint64(pathWordCount))
    strokeEncoder.Begin(frame.AnalyticPathBandCount, frame.ClipMaskCount)

    primitiveCount = 0
    transformCount = 0
    orderCount = 0
    passConstCount = 0
    textRecordCount = 0
    textParamCount = 0
    commandCount = 0
    passMetaCount = 0
    effectDataByteCount = 0
    effectParamCount = 0
    effectMetaCount = 0
    forceZeroScissor = false
    scrollSlotMap.Clear()
    textParamMap.Clear()
    BeginTransformCache(frame.TransformCount)
    AssembleEffectDataBytes(frame)

    for index in 0 ... layerPool.Count {
      var slot = layerPool[index]
      slot.InUse = false
      layerPool[index] = slot
    }

    for maskIndex in 0 ... frame.ClipMaskCount {
      let mask = frame.ClipMasks[maskIndex]
      if mask.Stroke.Width > 0.0F {
        strokeEncoder.Add(
          maskIndex, true, mask.Encoding!!, mask.AtlasWordOffset, mask.CurveCount,
          mask.ScaleX, mask.ScaleY, mask.Stroke, ResolveTransform(frame, mask.TransformIndex), scaleX, scaleY
        )
      }
    }

    AppendTransform(VulkanTransformGpuRecord{ row0_x: 1.0F, row1_y: 1.0F })
    currentPassConstIndex = AppendPassConstants(BatchedPrimitivePassConstants{
      targetTransform_x: 0.0F,
      targetTransform_y: 0.0F,
      targetTransform_z: 2.0F / float32(width),
      targetTransform_w: 2.0F / float32(height),
    })

    layerDepth = 0
    currentTargetSlot = RootTargetSlot
    currentOriginX = 0.0F
    currentOriginY = 0.0F
    activeExtent = VkExtent2D{ width: uint32(width), height: uint32(height) }
    activeRectClipStack[0] = -1
    clipDepth = 1
    currentDrawClipChainId = 0

    let rootMeta = AppendPassMeta(width, height, 0, 0, 0, 0, 0, 0)
    AppendCommand(CmdBeginTarget, RootTargetSlot, 0u, rootMeta)

    for index in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[index]
      currentDrawClipChainId = reference.ClipChainId
      switch reference.Kind {
        case SceneDrawKind.SolidBox {
          let value = frame.SolidBoxes[reference.Index]
          EmitSolid(value.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F,
            value.Color, value.Opacity, value.TransformIndex, frame, value.SnapToPixels)
        }
        case SceneDrawKind.RoundedBox {
          let value = frame.RoundedBoxes[reference.Index]
          EmitSolid(value.Bounds, value.RadiusTopLeft, value.RadiusTopRight,
            value.RadiusBottomRight, value.RadiusBottomLeft,
            value.OpaqueBorderWidth, value.OpaqueBorderHeight,
            value.Color, value.Opacity, value.TransformIndex, frame, false)
        }
        case SceneDrawKind.Underline {
          let value = frame.Underlines[reference.Index]
          EmitSolid(value.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F,
            value.Color, 1.0F, value.TransformIndex, frame, false)
        }
        case SceneDrawKind.PerEdgeBorder {
          EmitBorder(frame.PerEdgeBorders[reference.Index], frame)
        }
        case SceneDrawKind.LinearGradient {
          EmitLinear(frame.LinearGradients[reference.Index], frame)
        }
        case SceneDrawKind.RadialGradient {
          EmitRadial(frame.RadialGradients[reference.Index], frame)
        }
        case SceneDrawKind.Shadow {
          EmitShadow(frame.Shadows[reference.Index], frame)
        }
        case SceneDrawKind.AnalyticPathBand {
          EmitPathBand(frame.AnalyticPathBands[reference.Index], reference.Index, frame)
        }
        case SceneDrawKind.CachedImage {
          EmitImage(frame.CachedImages[reference.Index], frame)
        }
        case SceneDrawKind.RectClipBegin {
          PushClip(reference.Index)
        }
        case SceneDrawKind.RectClipEnd {
          PopClip()
        }
        case SceneDrawKind.Transform {
          let _ = ResolveTransform(frame, reference.Index)
        }
        case SceneDrawKind.CachedTextSegment {
          EmitTextSegment(frame.CachedTextSegments[reference.Index], reference.ClipChainId, frame, scaleX, scaleY)
        }
        case SceneDrawKind.LayerBegin {
          BeginLayer(frame.Layer(reference.Index), frame, reference.Index)
        }
        case SceneDrawKind.LayerEnd {
          EndLayer(frame.Layer(reference.Index), frame)
        }
        case SceneDrawKind.GeneratorEffect {
          EmitShaderEffectLayer(frame.Layer(reference.Index), -1, -1, frame, true)
        }
        case SceneDrawKind.BackdropBlur {
          throw NotSupportedException("BackdropBlur is not supported in browser WebGPU")
        }
        default {
          throw NotSupportedException("Browser WebGPU draw kind is not supported yet: ${reference.Kind}")
        }
      }
    }
    if layerDepth != 0 {
      throw InvalidOperationException("Browser layer stack is not balanced")
    }
    if clipDepth != 1 {
      throw InvalidOperationException("Browser clip stack is not balanced")
    }

    AssembleStrokeWords()

    let builtScissors = scissorEncoder.FinishBuild(strokeEncoder, scaleX, scaleY, out var builtScissorWords)
    scissorWordCount = Math.Max(4, builtScissorWords)
    EnsureScissorCapacity(scissorWordCount)
    fixed srcPtr *uint32 = builtScissors {
      Buffer.MemoryCopy(srcPtr, scissors, int64(scissorCapacity) * 4L, int64(builtScissorWords) * 4L)
    }
    if builtScissorWords < scissorWordCount {
      Span[uint32](scissors + builtScissorWords, scissorWordCount - builtScissorWords).Clear()
    }
    scissorEncoder.ClearActiveBuild()

    EnsureMinimumBuffers()
    CollectAtlasUploads()
    CollectImageUploads()

    packet[0] = uint32(nint(primitives))
    packet[1] = uint32(primitiveCount)
    packet[2] = uint32(nint(transforms))
    packet[3] = uint32(transformCount)
    packet[4] = uint32(nint(orders))
    packet[5] = uint32(orderCount)
    packet[6] = uint32(nint(passConsts))
    packet[7] = uint32(passConstCount)
    packet[8] = uint32(nint(scissors))
    packet[9] = uint32(scissorWordCount)
    packet[10] = uint32(nint(paths))
    packet[11] = uint32(pathWordCount)
    packet[12] = uint32(nint(textRecords))
    packet[13] = uint32(textRecordCount)
    packet[14] = uint32(nint(textParams))
    packet[15] = uint32(textParamCount)
    packet[16] = uint32(nint(commands))
    packet[17] = uint32(commandCount)
    packet[18] = uint32(nint(atlasUploads))
    packet[19] = uint32(atlasCount)
    packet[20] = uint32(nint(strokes))
    packet[21] = uint32(strokeWordCount)
    packet[22] = uint32(nint(imageUploads))
    packet[23] = uint32(imageUploadCount)
    packet[24] = uint32(nint(passMetas))
    packet[25] = uint32(passMetaCount)
    packet[26] = uint32(nint(effectData))
    packet[27] = uint32(effectDataByteCount)
    packet[28] = uint32(nint(effectParams))
    packet[29] = uint32(effectParamCount)
    packet[30] = uint32(nint(effectMetas))
    packet[31] = uint32(effectMetaCount)
    hasPacket = true
  }

  public func Present() {
    if hasPacket {
      BrowserInterop.Submit(handle, int32(nint(packet)))
    }
    needsRender = false
    submitted = true
    PresentationAccepted?.Invoke(int64(compiler.LastResult.FrameVersion))
  }

  public func RequestCapture(root Node?, portalRoot Node?, background Color, dpi Vector2,
    reusablePixels([]uint8)? = nil) WindowReadbackRequestStatus {
    captureFailure = NotSupportedException("Browser window capture is not supported")
    return WindowReadbackRequestStatus.Failed
  }
  public func PollCapture() WindowReadbackPollStatus -> WindowReadbackPollStatus.Failed
  public func TakeCaptureResult() WindowReadbackResult? -> nil

  public func Dispose() {
    NativeMemory.Free(packet)
    packet = nil
    NativeMemory.Free(primitives)
    primitives = nil
    NativeMemory.Free(transforms)
    transforms = nil
    NativeMemory.Free(orders)
    orders = nil
    NativeMemory.Free(passConsts)
    passConsts = nil
    NativeMemory.Free(scissors)
    scissors = nil
    NativeMemory.Free(paths)
    paths = nil
    NativeMemory.Free(strokes)
    strokes = nil
    NativeMemory.Free(textRecords)
    textRecords = nil
    NativeMemory.Free(textParams)
    textParams = nil
    NativeMemory.Free(commands)
    commands = nil
    NativeMemory.Free(atlasUploads)
    atlasUploads = nil
    NativeMemory.Free(imageUploads)
    imageUploads = nil
    NativeMemory.Free(passMetas)
    passMetas = nil
    NativeMemory.Free(effectData)
    effectData = nil
    NativeMemory.Free(effectParams)
    effectParams = nil
    NativeMemory.Free(effectMetas)
    effectMetas = nil
    effectPipelines.Clear()
    for index in 0 ... atlasPins.Length {
      if atlasPins[index].IsAllocated { atlasPins[index].Free() }
    }
    for entry in uploadedImages.Values {
      if entry.Pin.IsAllocated { entry.Pin.Free() }
    }
    uploadedImages.Clear()
    images.Clear()
    atlases.Dispose()
    BrowserInterop.Dispose(handle)
  }

  private func AssemblePathWords(frame SceneFrame) {
    let words = if frame.PathWordCount > 0u { int32(frame.PathWordCount) } else { 4 }
    pathWordCount = words
    EnsurePathCapacity(words)
    if frame.PathWordCount > 0u {
      var cursor int32 = 0
      for index in 0 ... frame.PathCount {
        guard let encoding = frame.PathEncodings[index] else {
          throw InvalidOperationException("Browser path encoding is missing")
        }
        let count = encoding.WordCount
        if cursor != int32(frame.PathOffsets[index]) {
          throw InvalidOperationException("Browser path word offset mismatch")
        }
        fixed srcPtr *uint32 = encoding.Words {
          Buffer.MemoryCopy(srcPtr, paths + cursor, int64(pathCapacity - cursor) * 4L, int64(count) * 4L)
        }
        cursor += count
      }
    } else {
      paths[0] = 0u
      paths[1] = 0u
      paths[2] = 0u
      paths[3] = 0u
    }
  }

  private func AssembleStrokeWords() {
    let built = strokeEncoder.FinishWords(uint64(Int32.MaxValue) * 4uL, out var words)
    strokeWordCount = Math.Max(4, words)
    EnsureStrokeCapacity(strokeWordCount)
    if words > 0 {
      fixed srcPtr *uint32 = built {
        Buffer.MemoryCopy(srcPtr, strokes, int64(strokeCapacity) * 4L, int64(words) * 4L)
      }
    }
    if words < strokeWordCount {
      Span[uint32](strokes + words, strokeWordCount - words).Clear()
    }
  }

  private func CollectAtlasUploads() {
    atlasCount = 0
    if atlasCapacity < atlases.AtlasSlotCapacity {
      atlasCapacity = Math.Max(atlases.AtlasSlotCapacity, 4)
      Array.Resize(ref atlasPins, atlasCapacity)
      NativeMemory.Free(atlasUploads)
      atlasUploads = *int32(NativeMemory.Alloc(nuint(atlasCapacity * 16)))
    }
    for index in 0 ... atlases.AtlasSlotCapacity {
      if !atlases.IsActive(index) { continue }
      let bytes = text.AtlasBytes(index, out var length)
      if length == 0 { continue }
      if !atlasPins[index].IsAllocated || !Object.ReferenceEquals(atlasPins[index].Target, bytes) {
        if atlasPins[index].IsAllocated { atlasPins[index].Free() }
        atlasPins[index] = GCHandle.Alloc(bytes, GCHandleType.Pinned)
      }
      atlasUploads[atlasCount * 4] = index
      atlasUploads[atlasCount * 4 + 1] = int32(atlases.IdentityAt(index).Version)
      atlasUploads[atlasCount * 4 + 2] = int32(atlasPins[index].AddrOfPinnedObject())
      atlasUploads[atlasCount * 4 + 3] = length
      atlasCount++
    }
  }

  private func CollectImageUploads() {
    staleImageIds.Clear()
    for entry in uploadedImages.Values {
      if entry.LastFrame != frameSerial {
        staleImageIds.Add(entry.LogicalId)
      }
    }
    for index in 0 ... staleImageIds.Count {
      let id = staleImageIds[index]
      if uploadedImages.TryGetValue(id, out var entry) {
        if entry.Pin.IsAllocated { entry.Pin.Free() }
        freeImageSlots.Push(entry.Slot)
        uploadedImages.Remove(id)
      }
    }
    imageUploadCount = 0
    if uploadedImages.Count == 0 { return }
    if imageUploadCapacity < uploadedImages.Count {
      imageUploadCapacity = Math.Max(uploadedImages.Count, 8)
      NativeMemory.Free(imageUploads)
      imageUploads = *int32(NativeMemory.Alloc(nuint(imageUploadCapacity * 24)))
    }
    for entry in uploadedImages.Values {
      let baseIndex = imageUploadCount * 6
      imageUploads[baseIndex] = entry.Slot
      imageUploads[baseIndex + 1] = entry.Stamp
      imageUploads[baseIndex + 2] = entry.Width
      imageUploads[baseIndex + 3] = entry.Height
      imageUploads[baseIndex + 4] = int32(entry.Pin.AddrOfPinnedObject())
      imageUploads[baseIndex + 5] = entry.Pixels.Length
      imageUploadCount++
    }
  }

  private func ResolveImageSlot(id ResourceId, source SoftwareImage) int32 {
    let glyphCount = text.BitmapGlyphCount(id)
    var entry BrowserUploadedImage
    if !uploadedImages.TryGetValue(id.LogicalId, out entry) {
      let slot = if freeImageSlots.Count > 0 { freeImageSlots.Pop() } else {
        let allocated = nextImageSlot
        nextImageSlot++
        allocated
      }
      entry = BrowserUploadedImage{ Slot: slot, LogicalId: id.LogicalId }
      uploadedImages[id.LogicalId] = entry
    }
    entry.LastFrame = frameSerial
    if entry.Version != id.Version || entry.GlyphCount != glyphCount || entry.Pixels.Length == 0 {
      let level = source.Levels[0]
      let pixelCount = level.Width * level.Height
      let byteCount = pixelCount * 4
      if entry.Pixels.Length != byteCount {
        if entry.Pin.IsAllocated { entry.Pin.Free() }
        entry.Pixels = [byteCount]uint8
        entry.Pin = GCHandle.Alloc(entry.Pixels, GCHandleType.Pinned)
      }
      let src = level.Pixels
      let dst = entry.Pixels
      for index in 0 ... pixelCount {
        let pixel = src[index]
        let dstOffset = index * 4
        dst[dstOffset] = uint8((pixel >> 16) & 255u)
        dst[dstOffset + 1] = uint8((pixel >> 8) & 255u)
        dst[dstOffset + 2] = uint8(pixel & 255u)
        dst[dstOffset + 3] = uint8(pixel >> 24)
      }
      entry.Width = level.Width
      entry.Height = level.Height
      entry.Version = id.Version
      entry.GlyphCount = glyphCount
      entry.Stamp++
    }
    return entry.Slot
  }

  private func EmitSolid(
    bounds ConservativeBounds,
    radiusTopLeft float32, radiusTopRight float32,
    radiusBottomRight float32, radiusBottomLeft float32,
    opaqueBorderWidth float32, opaqueBorderHeight float32,
    color uint32, opacity float32, transformIndex int32,
    frame SceneFrame, snapToPixels bool
  ) {
    let contentTransform = ResolveContentTransform(frame, transformIndex)
    let scroll = ResolveScrollOffset(frame, transformIndex)
    var transformSlot = ResolveTransformSlot(frame, transformIndex)
    var transform = contentTransform
    var solidBounds = bounds
    if snapToPixels && transform.B == 0.0F && transform.C == 0.0F {
      let fractionalScroll = scroll.X != MathF.Truncate(scroll.X) || scroll.Y != MathF.Truncate(scroll.Y)
      if fractionalScroll {
        let worldTransform = ResolveTransform(frame, transformIndex)
        let x0 = MathF.Round(worldTransform.A * bounds.X + worldTransform.TX)
        let x1 = MathF.Round(worldTransform.A * bounds.Right + worldTransform.TX)
        let y0 = MathF.Round(worldTransform.D * bounds.Y + worldTransform.TY)
        let y1 = MathF.Round(worldTransform.D * bounds.Bottom + worldTransform.TY)
        solidBounds = ConservativeBounds{
          X: MathF.Min(x0, x1), Y: MathF.Min(y0, y1),
          Width: MathF.Abs(x1 - x0), Height: MathF.Abs(y1 - y0),
        }
        transform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
        transformSlot = 0u
      } else {
        let x0 = MathF.Round(contentTransform.A * bounds.X + contentTransform.TX)
        let x1 = MathF.Round(contentTransform.A * bounds.Right + contentTransform.TX)
        let y0 = MathF.Round(contentTransform.D * bounds.Y + contentTransform.TY)
        let y1 = MathF.Round(contentTransform.D * bounds.Bottom + contentTransform.TY)
        solidBounds = ConservativeBounds{
          X: MathF.Min(x0, x1), Y: MathF.Min(y0, y1),
          Width: MathF.Abs(x1 - x0), Height: MathF.Abs(y1 - y0),
        }
        transform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      }
    }
    if solidBounds.IsEmpty { return }
    EmitSolidResolved(solidBounds, radiusTopLeft, radiusTopRight, radiusBottomRight, radiusBottomLeft,
      opaqueBorderWidth, opaqueBorderHeight, color, opacity, transform, transformSlot)
  }

  private func EmitSolidResolved(
    bounds ConservativeBounds,
    radiusTopLeft float32, radiusTopRight float32,
    radiusBottomRight float32, radiusBottomLeft float32,
    opaqueBorderWidth float32, opaqueBorderHeight float32,
    color uint32, opacity float32,
    contentTransform PrimitiveTransform, transformSlot uint32
  ) {
    var push = VulkanPrimitiveGpuRecord{}
    FillContentTransform(ref push, bounds, contentTransform, transformSlot)
    let expand = radiusTopLeft > 0.0F || radiusTopRight > 0.0F
      || radiusBottomRight > 0.0F || radiusBottomLeft > 0.0F
      || contentTransform.B != 0.0F || contentTransform.C != 0.0F
    push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSolid, expand)
    push.radii_x = radiusTopLeft
    push.radii_y = radiusTopRight
    push.radii_z = radiusBottomRight
    push.radii_w = radiusBottomLeft
    push.params_x = SnapBorderWidth(opaqueBorderWidth)
    push.params_y = SnapBorderWidth(opaqueBorderHeight)
    let packed = PackColor(color, opacity)
    push.packedColors_x = packed.Rgb
    push.packedColors_w = packed.Alpha
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push, 0u)
  }

  private func EmitBorder(value PerEdgeBorderRecord, frame SceneFrame) {
    let bounds = value.Bounds
    if bounds.IsEmpty { return }
    let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
    let transformSlot = ResolveTransformSlot(frame, value.TransformIndex)
    let topWidth = Math.Clamp(SnapBorderWidth(value.TopWidth), 0.0F, bounds.Height)
    let bottomWidth = Math.Clamp(SnapBorderWidth(value.BottomWidth), 0.0F, MathF.Max(bounds.Height - topWidth, 0.0F))
    let rightWidth = Math.Clamp(SnapBorderWidth(value.RightWidth), 0.0F, bounds.Width)
    let leftWidth = Math.Clamp(SnapBorderWidth(value.LeftWidth), 0.0F, MathF.Max(bounds.Width - rightWidth, 0.0F))
    let rounded = value.RadiusTopLeft > 0.0F || value.RadiusTopRight > 0.0F
      || value.RadiusBottomRight > 0.0F || value.RadiusBottomLeft > 0.0F
    let rotated = contentTransform.B != 0.0F || contentTransform.C != 0.0F
    if value.Style != uint32(int32(BorderStyle.Solid)) || rounded {
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, bounds, contentTransform, transformSlot)
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindBorder, rounded || rotated)
      push.radii_x = topWidth
      push.radii_y = rightWidth
      push.radii_z = bottomWidth
      push.radii_w = leftWidth
      push.stopPositions_x = value.RadiusTopLeft
      push.stopPositions_y = value.RadiusTopRight
      push.stopPositions_z = value.RadiusBottomRight
      push.stopPositions_w = value.RadiusBottomLeft
      let top = PackColor(value.TopColor, 1.0F)
      let right = PackColor(value.RightColor, 1.0F)
      let bottom = PackColor(value.BottomColor, 1.0F)
      let left = PackColor(value.LeftColor, 1.0F)
      push.packedColors_x = top.Rgb
      push.packedColors_y = right.Rgb
      push.packedColors_z = bottom.Rgb
      push.packedColors_w = PackAlphaTriplet(top.Alpha, right.Alpha, bottom.Alpha)
      push.packedColorsExtra_x = left.Rgb
      push.packedColorsExtra_y = left.Alpha
      push.packedColorsExtra_z = value.ClipOwnsOuterCoverage ? 1u : 0u
      push.packedColorsExtra_w = value.Style
      if value.Style == uint32(int32(BorderStyle.Solid)) {
        let pipeline = SelectBatchedUiPipeline()
        if !rotated {
          let extraX = MathF.Max(2.0F, 2.0F / MathF.Max(MathF.Abs(contentTransform.A), 0.25F))
          let extraY = MathF.Max(2.0F, 2.0F / MathF.Max(MathF.Abs(contentTransform.D), 0.25F))
          let topBand = MathF.Max(MathF.Max(value.RadiusTopLeft, value.RadiusTopRight), topWidth) + extraY
          let bottomBand = MathF.Max(MathF.Max(value.RadiusBottomLeft, value.RadiusBottomRight), bottomWidth) + extraY
          let leftBand = MathF.Max(MathF.Max(value.RadiusTopLeft, value.RadiusBottomLeft), leftWidth) + extraX
          let rightBand = MathF.Max(MathF.Max(value.RadiusTopRight, value.RadiusBottomRight), rightWidth) + extraX
          if topBand + bottomBand < bounds.Height - 16.0F && leftBand + rightBand < bounds.Width - 16.0F {
            let padU = 1.0F / bounds.Width
            let padV = 1.0F / bounds.Height
            let vTop = topBand / bounds.Height
            let vBottom = 1.0F - bottomBand / bounds.Height
            let uLeft = leftBand / bounds.Width
            let uRight = 1.0F - rightBand / bounds.Width
            DrawBorderBand(pipeline, ref push, -padU, -padV, 1.0F + padU, vTop)
            DrawBorderBand(pipeline, ref push, -padU, vBottom, 1.0F + padU, 1.0F + padV)
            DrawBorderBand(pipeline, ref push, -padU, vTop, uLeft, vBottom)
            DrawBorderBand(pipeline, ref push, uRight, vTop, 1.0F + padU, vBottom)
            return
          }
        }
        DrawBorderBand(pipeline, ref push, 0.0F, 0.0F, 0.0F, 0.0F)
        return
      }
      DrawBorderBand(PipelineBatchedUi, ref push,
        0.0F, bounds.Width, bounds.Width + bounds.Height, bounds.Width + bounds.Height + bounds.Width)
      return
    }
    let interiorHeight = MathF.Max(bounds.Height - topWidth - bottomWidth, 0.0F)
    if topWidth > 0.0F {
      EmitSolidResolved(ConservativeBounds{ X: bounds.X, Y: bounds.Y, Width: bounds.Width, Height: topWidth },
        0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.TopColor, 1.0F, contentTransform, transformSlot)
    }
    if rightWidth > 0.0F && interiorHeight > 0.0F {
      EmitSolidResolved(ConservativeBounds{ X: bounds.X + bounds.Width - rightWidth, Y: bounds.Y + topWidth, Width: rightWidth, Height: interiorHeight },
        0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.RightColor, 1.0F, contentTransform, transformSlot)
    }
    if bottomWidth > 0.0F {
      EmitSolidResolved(ConservativeBounds{ X: bounds.X, Y: bounds.Y + bounds.Height - bottomWidth, Width: bounds.Width, Height: bottomWidth },
        0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.BottomColor, 1.0F, contentTransform, transformSlot)
    }
    if leftWidth > 0.0F && interiorHeight > 0.0F {
      EmitSolidResolved(ConservativeBounds{ X: bounds.X, Y: bounds.Y + topWidth, Width: leftWidth, Height: interiorHeight },
        0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, value.LeftColor, 1.0F, contentTransform, transformSlot)
    }
  }

  private func DrawBorderBand(pipeline uint32, ref push VulkanPrimitiveGpuRecord, x float32, y float32, z float32, w float32) {
    push.params_x = x
    push.params_y = y
    push.params_z = z
    push.params_w = w
    EmitBatchedRecord(pipeline, ref push, 0u)
  }

  private func EmitLinear(value LinearGradientRecord, frame SceneFrame) {
    let w = MathF.Max(value.Bounds.Width, 0.0001F)
    let h = MathF.Max(value.Bounds.Height, 0.0001F)
    EmitGradient(value.Bounds, value.RadiusTopLeft, value.RadiusTopRight,
      value.RadiusBottomRight, value.RadiusBottomLeft,
      (value.StartX - value.Bounds.X) / w, (value.StartY - value.Bounds.Y) / h,
      (value.EndX - value.Bounds.X) / w, (value.EndY - value.Bounds.Y) / h,
      value.StopStart, value.StopCount, value.Opacity, value.TransformIndex,
      VulkanShaderAbi.GooUiKindLinearGradient, frame)
  }

  private func EmitRadial(value RadialGradientRecord, frame SceneFrame) {
    let w = MathF.Max(value.Bounds.Width, 0.0001F)
    let h = MathF.Max(value.Bounds.Height, 0.0001F)
    EmitGradient(value.Bounds, value.RadiusTopLeft, value.RadiusTopRight,
      value.RadiusBottomRight, value.RadiusBottomLeft,
      (value.CenterX - value.Bounds.X) / w, (value.CenterY - value.Bounds.Y) / h,
      MathF.Max(value.RadiusX / w, 0.0001F), MathF.Max(value.RadiusY / h, 0.0001F),
      value.StopStart, value.StopCount, value.Opacity, value.TransformIndex,
      VulkanShaderAbi.GooUiKindRadialGradient, frame)
  }

  private func EmitGradient(
    bounds ConservativeBounds,
    rTL float32, rTR float32, rBR float32, rBL float32,
    p0 float32, p1 float32, p2 float32, p3 float32,
    stopStart int32, stopCount int32, opacity float32,
    transformIndex int32, kind uint32, frame SceneFrame
  ) {
    if bounds.IsEmpty { return }
    let contentTransform = ResolveContentTransform(frame, transformIndex)
    let transformSlot = ResolveTransformSlot(frame, transformIndex)
    var push = VulkanPrimitiveGpuRecord{}
    FillContentTransform(ref push, bounds, contentTransform, transformSlot)
    let expand = rTL > 0.0F || rTR > 0.0F || rBR > 0.0F || rBL > 0.0F
      || contentTransform.B != 0.0F || contentTransform.C != 0.0F
    push.transform1_w = PackBatchedUiHeader(kind, expand)
    push.radii_x = rTL
    push.radii_y = rTR
    push.radii_z = rBR
    push.radii_w = rBL
    push.params_x = p0
    push.params_y = p1
    push.params_z = p2
    push.params_w = p3
    FillGradientStops(ref push, frame, stopStart, stopCount, opacity)
    push.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true))
    let primarySlot = uint32(primitiveCount)
    if stopCount > 4 {
      push.packedColorsExtra_w = primarySlot + 1u
    }
    AppendPrimitiveRecord(ref push)
    if stopCount > 4 {
      var offset int32 = 0
      while offset < stopCount {
        let groupCount = Math.Min(4, stopCount - offset)
        var group = VulkanPrimitiveGpuRecord{}
        FillGradientStops(ref group, frame, stopStart + offset, groupCount, opacity)
        AppendPrimitiveRecord(ref group)
        offset += groupCount
      }
    }
    let orderIndex = AppendOrder(primarySlot)
    AppendDraw(SelectBatchedUiPipeline(), orderIndex, 1u, PackBatchedAux(0u))
  }

  private func FillGradientStops(ref push VulkanPrimitiveGpuRecord, frame SceneFrame, start int32, count int32, opacity float32) {
    let first = frame.GradientStops[start]
    let second = frame.GradientStops[start + Math.Min(1, count - 1)]
    let third = count >= 3 ? frame.GradientStops[start + 2] : second
    let fourth = count >= 4 ? frame.GradientStops[start + 3] : second
    push.stopPositions_x = first.Offset
    push.stopPositions_y = second.Offset
    push.stopPositions_z = third.Offset
    push.stopPositions_w = fourth.Offset
    let packedFirst = PackColor(first.Color, opacity)
    let packedSecond = PackColor(second.Color, opacity)
    let packedThird = PackColor(third.Color, opacity)
    let packedFourth = PackColor(fourth.Color, opacity)
    push.packedColors_x = packedFirst.Rgb
    push.packedColors_y = packedSecond.Rgb
    push.packedColors_z = packedThird.Rgb
    push.packedColors_w = PackAlphaTriplet(packedFirst.Alpha, packedSecond.Alpha, packedThird.Alpha)
    push.packedColorsExtra_x = packedFourth.Rgb
    push.packedColorsExtra_y = packedFourth.Alpha
    push.packedColorsExtra_z = uint32(count)
    push.packedColorsExtra_w = 0u
  }

  private func EmitShadow(value ShadowRecord, frame SceneFrame) {
    if value.Bounds.IsEmpty { return }
    let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
    let transformSlot = ResolveTransformSlot(frame, value.TransformIndex)
    let sourceWidth = value.Bounds.Width + value.Spread + value.Spread
    let sourceHeight = value.Bounds.Height + value.Spread + value.Spread
    if !value.Inset && (sourceWidth <= 0.0F || sourceHeight <= 0.0F) { return }
    let spread = value.Spread
    let blurExtent = value.Blur > 0.0F ? value.Blur * 2.0F + 2.0F : 0.0F
    let offsetExtent = MathF.Max(MathF.Abs(value.OffsetX), MathF.Abs(value.OffsetY))
    let expansion = value.Inset ? MathF.Max(blurExtent, offsetExtent) : blurExtent + MathF.Max(spread, 0.0F)
    let shadowBounds = ConservativeBounds{
      X: value.Bounds.X + value.OffsetX - expansion,
      Y: value.Bounds.Y + value.OffsetY - expansion,
      Width: value.Bounds.Width + expansion + expansion,
      Height: value.Bounds.Height + expansion + expansion,
    }
    if shadowBounds.IsEmpty { return }
    var push = VulkanPrimitiveGpuRecord{}
    FillContentTransform(ref push, shadowBounds, contentTransform, transformSlot)
    push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindShadow, false)
    push.radii_x = value.RadiusTopLeft
    push.radii_y = value.RadiusTopRight
    push.radii_z = value.RadiusBottomRight
    push.radii_w = value.RadiusBottomLeft
    push.params_x = spread
    push.params_y = value.Blur
    push.params_z = value.OffsetX
    push.params_w = value.OffsetY
    let packed = PackColor(value.Color, 1.0F)
    push.packedColors_x = packed.Rgb
    push.packedColors_w = packed.Alpha
    push.packedColorsExtra_x = value.Inset ? 1u : 0u
    if value.MaskIndex >= 0 {
      let mask = frame.ClipMasks[value.MaskIndex]
      if mask.Stroke.Width > 0.0F && !mask.IsAnalytic {
        let (inflateX, inflateY) = StrokeSampleInflation(
          ResolveTransform(frame, mask.TransformIndex), mask.ScaleX, mask.ScaleY, mask.Stroke, true
        )
        push.stopPositions_z = inflateX
        push.stopPositions_w = inflateY
      }
      push.packedColorsExtra_y = (scissorEncoder.MaskRecordIndex(value.MaskIndex) << 1) | 1u
    }
    EmitBatchedRecord(PipelineBatchedUi, ref push, 0u)
  }

  private func EmitPathBand(value AnalyticPathBandRecord, index int32, frame SceneFrame) {
    if value.Bounds.IsEmpty { return }
    guard let encoding = value.Encoding else {
      throw ArgumentException("Browser analytic path encoding is missing")
    }
    let stroke = value.Stroke.Width > 0.0F
    if stroke {
      strokeEncoder.Add(
        index, false, encoding, value.AtlasWordOffset, value.CurveCount,
        value.ScaleX, value.ScaleY, value.Stroke, ResolveTransform(frame, value.TransformIndex),
        frameScaleX, frameScaleY
      )
    }
    let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
    let transformSlot = ResolveTransformSlot(frame, value.TransformIndex)
    let m00 = contentTransform.A * value.ScaleX
    let m01 = contentTransform.C * value.ScaleY
    let m10 = contentTransform.B * value.ScaleX
    let m11 = contentTransform.D * value.ScaleY
    let (inflationX, inflationY) = StrokeSampleInflation(contentTransform, value.ScaleX, value.ScaleY, value.Stroke, stroke)
    let rgba = int32(value.FillColor)
    let red = (rgba >> 24) & 255
    let green = (rgba >> 16) & 255
    let blue = (rgba >> 8) & 255
    let alpha = float32(rgba & 255) / 255.0F
    let effectiveAlpha = Math.Clamp(alpha * value.Opacity, 0.0F, 1.0F)
    var record = VulkanPrimitiveGpuRecord{
      rect_x: encoding.MinimumX,
      rect_y: encoding.MinimumY,
      rect_z: encoding.MaximumX,
      rect_w: encoding.MaximumY,
      transform0_x: m00,
      transform0_y: m01,
      transform0_z: contentTransform.A * value.TranslateX + contentTransform.C * value.TranslateY + contentTransform.TX,
      transform1_x: m10,
      transform1_y: m11,
      transform1_z: contentTransform.B * value.TranslateX + contentTransform.D * value.TranslateY + contentTransform.TY,
      radii_x: MathF.Max(MathF.Sqrt(m00 * m00 + m10 * m10), PathMinPixelsPerUnit),
      radii_y: MathF.Max(MathF.Sqrt(m01 * m01 + m11 * m11), PathMinPixelsPerUnit),
      radii_z: inflationX,
      radii_w: inflationY,
      params_x: float32(red) / 255.0F * effectiveAlpha,
      params_y: float32(green) / 255.0F * effectiveAlpha,
      params_z: float32(blue) / 255.0F * effectiveAlpha,
      params_w: effectiveAlpha,
      packedColors_x: value.AtlasWordOffset,
      packedColors_y: value.FillRule == 1u ? 1u : 0u,
      packedColors_z: stroke ? strokeEncoder.StyleOffset(index, false) : 0u,
      packedColors_w: transformSlot,
    }
    EmitBatchedRecord(stroke ? PipelinePathStroke : PipelinePathBand, ref record, 0u)
  }

  private func StrokeSampleInflation(
    transform PrimitiveTransform, scaleX float32, scaleY float32,
    stroke PathStrokeStyle, includeStroke bool
  ) (float32, float32) {
    let matrix00 = transform.A * scaleX
    let matrix01 = transform.C * scaleY
    let matrix10 = transform.B * scaleX
    let matrix11 = transform.D * scaleY
    let determinant = matrix00 * matrix11 - matrix01 * matrix10
    if MathF.Abs(determinant) <= 0.0000001F { return (0.0F, 0.0F) }
    let inverseDeterminant = 1.0F / MathF.Abs(determinant)
    var inflationX = (MathF.Abs(matrix11) + MathF.Abs(matrix01)) * inverseDeterminant
    var inflationY = (MathF.Abs(matrix10) + MathF.Abs(matrix00)) * inverseDeterminant
    if includeStroke {
      let half = stroke.Width * 0.5F
      let miterExtent = if stroke.Join == StrokeJoin.Miter && stroke.MiterLimit > 1.0F { half * stroke.MiterLimit } else { half }
      let extent = MathF.Max(miterExtent, stroke.Cap == StrokeCap.Square ? stroke.Width * 0.70710678F : 0.0F)
      let padding = extent * MathF.Max(frameScaleX, frameScaleY) + 1.0F
      inflationX *= padding
      inflationY *= padding
    }
    return (inflationX, inflationY)
  }

  private func EmitImage(value CachedImageRefRecord, frame SceneFrame) {
    if value.Bounds.IsEmpty || value.Opacity <= 0.0F { return }
    guard let img = images.Lookup(value.ImageId) ?? text.LookupBitmap(value.ImageId) else { return }
    let slot = ResolveImageSlot(value.ImageId, img)
    let contentTransform = ResolveContentTransform(frame, value.TransformIndex)
    let transformSlot = ResolveTransformSlot(frame, value.TransformIndex)
    var push = VulkanPrimitiveGpuRecord{
      radii_x: value.Opacity,
      radii_y: 1.0F,
      params_x: value.SourceX,
      params_y: value.SourceY,
      params_z: value.SourceWidth,
      params_w: value.SourceHeight,
      stopPositions_x: 1.0F,
      stopPositions_y: 1.0F,
    }
    FillContentTransform(ref push, value.Bounds, contentTransform, transformSlot)
    push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
    let sampledKey = (uint32(slot + 1) << 1) | (value.Sampling == 0u ? 1u : 0u)
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push, sampledKey)
  }

  private func EmitTextSegment(
    cached CachedTextSegmentRefRecord, clipChainId int32, frame SceneFrame, scaleX float32, scaleY float32
  ) {
    let segment = cached.Segment ?? throw InvalidOperationException("Missing text segment")
    if cached.Bounds.IsEmpty { return }
    let rectOnlyScissor = ActiveScissorChainId(false)
    let resolvedClipChainId = if layerDepth > 0 && clipChainId > 0 {
      scissorEncoder.ResolveChainId(-1, clipChainId, currentOriginX, currentOriginY, activeExtent, activeExtent)
    } else {
      uint32(clipChainId)
    }
    let scroll = ResolveScrollOffset(frame, cached.TransformIndex)
    let textParamIndex = ResolveTextParamIndex(scroll.PixelX, scroll.PixelY, rectOnlyScissor, scaleX, scaleY)
    let textHasPathBand = (resolvedClipChainId > 0u && scissorEncoder.ChainHasPathBand(resolvedClipChainId))
      || scissorEncoder.ChainHasPathBand(rectOnlyScissor)
    let canUseFastText = segment.EffectMode == 0u && !textHasPathBand
    for runIndex in 0 ... segment.RunCount {
      let run = segment.Runs[runIndex]
      let pipeline = if run.PipelineKind != 0u {
        PipelineTextPaint
      } else if canUseFastText && segment.Records[run.FirstInstance].glyphInput_y == 0u {
        PipelineTextFast
      } else {
        PipelineText
      }
      let atlasIndex = atlases.FindIndex(run.AtlasId)
      let firstInstance = uint32(textRecordCount)
      EnsureTextRecordCapacity(textRecordCount + run.InstanceCount)
      for glyphIndex in run.FirstInstance ... (run.FirstInstance + run.InstanceCount) {
        var record = segment.Records[glyphIndex]
        record.glyphInput_z = resolvedClipChainId
        textRecords[textRecordCount] = record
        textRecordCount++
      }
      let aux = (uint32(atlasIndex) & 0xFFFFu) | (textParamIndex << 16)
      AppendDraw(pipeline, firstInstance, uint32(run.InstanceCount), aux)
    }
  }

  private func ResolveTextParamIndex(
    scrollPixelX float32, scrollPixelY float32, rectScissor uint32, scaleX float32, scaleY float32
  ) uint32 {
    let key = BrowserTextParamKey(
      uint32(BitConverter.SingleToInt32Bits(currentOriginX)),
      uint32(BitConverter.SingleToInt32Bits(currentOriginY)),
      uint32(BitConverter.SingleToInt32Bits(scrollPixelX)),
      uint32(BitConverter.SingleToInt32Bits(scrollPixelY)),
      rectScissor,
      int32(activeExtent.width),
      int32(activeExtent.height)
    )
    if textParamMap.TryGetValue(key, out var existing) { return existing }
    let index = uint32(textParamCount)
    EnsureTextParamCapacity(textParamCount + 1)
    let dst = *HbGpuTextFrameConstants(textParams + textParamCount * UniformStride)
    dst[0] = HbGpuTextFrameConstants{
      viewport_x: float32(activeExtent.width),
      viewport_y: float32(activeExtent.height),
      viewport_z: scaleX,
      viewport_w: scaleY,
      origin_x: currentOriginX,
      origin_y: currentOriginY,
      origin_z: -scrollPixelX,
      origin_w: -scrollPixelY,
      scissor_x: rectScissor,
    }
    textParamCount++
    textParamMap[key] = index
    return index
  }

  private func AcquireLayerPoolSlot(contentW int32, contentH int32, exactExtent bool = false) int32 {
    let allocW = if exactExtent { Math.Max(1, contentW) } else { Math.Max(64, (contentW + 63) & ~63) }
    let allocH = if exactExtent { Math.Max(1, contentH) } else { Math.Max(64, (contentH + 63) & ~63) }
    var bestIndex = -1
    var bestArea = Int64.MaxValue
    for index in 0 ... layerPool.Count {
      let slot = layerPool[index]
      if !slot.InUse {
        let fits = if exactExtent {
          slot.AllocWidth == allocW && slot.AllocHeight == allocH
        } else {
          slot.AllocWidth >= contentW && slot.AllocHeight >= contentH
        }
        if fits {
          let area = int64(slot.AllocWidth) * int64(slot.AllocHeight)
          if area < bestArea {
            bestArea = area
            bestIndex = index
          }
        }
      }
    }
    if bestIndex >= 0 {
      var slot = layerPool[bestIndex]
      slot.InUse = true
      layerPool[bestIndex] = slot
      AppendCommand(CmdAcquireLayer, uint32(bestIndex), uint32(slot.AllocWidth), uint32(slot.AllocHeight))
      return bestIndex
    }
    for index in 0 ... layerPool.Count {
      var slot = layerPool[index]
      if !slot.InUse {
        slot.AllocWidth = exactExtent ? allocW : Math.Max(slot.AllocWidth, allocW)
        slot.AllocHeight = exactExtent ? allocH : Math.Max(slot.AllocHeight, allocH)
        slot.InUse = true
        layerPool[index] = slot
        AppendCommand(CmdAcquireLayer, uint32(index), uint32(slot.AllocWidth), uint32(slot.AllocHeight))
        return index
      }
    }
    let createdIndex = layerPool.Count
    layerPool.Add(BrowserLayerPoolSlot{ AllocWidth: allocW, AllocHeight: allocH, InUse: true })
    AppendCommand(CmdAcquireLayer, uint32(createdIndex), uint32(allocW), uint32(allocH))
    return createdIndex
  }

  private func ReleaseLayerPoolSlot(index int32) {
    if index >= 0 && index < layerPool.Count {
      var slot = layerPool[index]
      slot.InUse = false
      layerPool[index] = slot
    }
  }

  private func EmitBackdropCopy(record LayerRecord, dstSlot int32) {
    var copySourceX = int32(MathF.Floor(record.OriginX - currentOriginX))
    var copySourceY = int32(MathF.Floor(record.OriginY - currentOriginY))
    var copyDestX int32 = 0
    var copyDestY int32 = 0
    var copyWidth = int32(record.ExtentWidth)
    var copyHeight = int32(record.ExtentHeight)
    if copySourceX < 0 {
      copyDestX = -copySourceX
      copyWidth += copySourceX
      copySourceX = 0
    }
    if copySourceY < 0 {
      copyDestY = -copySourceY
      copyHeight += copySourceY
      copySourceY = 0
    }
    copyWidth = Math.Max(0, Math.Min(copyWidth, int32(activeExtent.width) - copySourceX))
    copyHeight = Math.Max(0, Math.Min(copyHeight, int32(activeExtent.height) - copySourceY))
    let clearFirst = (copyDestX != 0 || copyDestY != 0
      || copyWidth != int32(record.ExtentWidth) || copyHeight != int32(record.ExtentHeight)) ? 1 : 0
    let metaIndex = AppendPassMeta(copySourceX, copySourceY, copyDestX, copyDestY, copyWidth, copyHeight, clearFirst, 0)
    AppendCommand(CmdCopyTexture, currentTargetSlot, uint32(dstSlot), metaIndex)
  }

  private func BeginLayer(record LayerRecord, frame SceneFrame, layerIndex int32) {
    if layerDepth >= MaxLayerDepth {
      throw InvalidOperationException("Browser layer stack depth exceeded")
    }
    if record.ExtentWidth == 0u || record.ExtentHeight == 0u {
      throw ArgumentOutOfRangeException("layer extent")
    }
    let isEffect = record.EffectIndex >= 0
    let borrowsParentBackdrop = (record.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u
    let preservesBackdrop = (record.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
    let samplesBackdrop = isEffect && (record.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u
    let needsBackdrop = preservesBackdrop || record.BlendMode != 0u || samplesBackdrop
    let targetSlot = AcquireLayerPoolSlot(int32(record.ExtentWidth), int32(record.ExtentHeight), isEffect)
    var borrowedBackdrop = false
    var backdropSlot = -1
    if needsBackdrop {
      if borrowsParentBackdrop && layerDepth > 0 && layerStates[layerDepth - 1].BackdropSlot >= 0 {
        let parentBackdrop = layerStates[layerDepth - 1].BackdropSlot
        let parentSlot = layerPool[parentBackdrop]
        if !isEffect || (parentSlot.AllocWidth == int32(record.ExtentWidth) && parentSlot.AllocHeight == int32(record.ExtentHeight)) {
          backdropSlot = parentBackdrop
          borrowedBackdrop = true
        } else {
          backdropSlot = AcquireLayerPoolSlot(int32(record.ExtentWidth), int32(record.ExtentHeight), true)
          let copyMeta = AppendPassMeta(0, 0, 0, 0, int32(record.ExtentWidth), int32(record.ExtentHeight), 0, 0)
          AppendCommand(CmdCopyTexture, uint32(parentBackdrop), uint32(backdropSlot), copyMeta)
        }
      } else {
        backdropSlot = AcquireLayerPoolSlot(int32(record.ExtentWidth), int32(record.ExtentHeight), isEffect)
        EmitBackdropCopy(record, backdropSlot)
      }
      if samplesBackdrop {
        let blurredSlot = BlurBackdrop(record, frame, backdropSlot, borrowedBackdrop)
        if blurredSlot != backdropSlot {
          backdropSlot = blurredSlot
          borrowedBackdrop = false
        }
      }
      if preservesBackdrop {
        EmitBackdropCopy(record, targetSlot)
      }
    }
    let canonical = frame.Layers[layerIndex]
    let canonicalOriginX = canonical.ReferenceIndex >= 0
      ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginX : canonical.OriginX
    let canonicalOriginY = canonical.ReferenceIndex >= 0
      ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginY : canonical.OriginY
    let ditherOffsetX = record.OriginX - canonicalOriginX
    let ditherOffsetY = record.OriginY - canonicalOriginY

    let snapshotOffset = layerDepth * ClipStackWidth
    Array.Copy(activeRectClipStack, 0, layerClipSnapshots, snapshotOffset, clipDepth)
    layerStates[layerDepth] = BrowserLayerState{
      Record: record,
      TargetSlot: targetSlot,
      BackdropSlot: backdropSlot,
      ParentTargetSlot: currentTargetSlot,
      ParentOriginX: currentOriginX,
      ParentOriginY: currentOriginY,
      ParentExtent: activeExtent,
      ParentPassConstIndex: currentPassConstIndex,
      ParentClipDepth: clipDepth,
      ClipSnapshotOffset: snapshotOffset,
      NeedsBackdrop: needsBackdrop,
      PreservesBackdrop: preservesBackdrop,
      BorrowedBackdrop: borrowedBackdrop,
    }
    layerDepth++

    currentTargetSlot = uint32(targetSlot)
    currentOriginX = record.OriginX
    currentOriginY = record.OriginY
    activeExtent = VkExtent2D{ width: record.ExtentWidth, height: record.ExtentHeight }
    currentPassConstIndex = AppendPassConstants(BatchedPrimitivePassConstants{
      targetTransform_x: record.OriginX,
      targetTransform_y: record.OriginY,
      targetTransform_z: 2.0F / float32(record.ExtentWidth),
      targetTransform_w: 2.0F / float32(record.ExtentHeight),
      ditherOffset_x: ditherOffsetX,
      ditherOffset_y: ditherOffsetY,
    })
    let layerMeta = AppendPassMeta(int32(record.ExtentWidth), int32(record.ExtentHeight), 0, 0, 0, 0, 0, 0)
    AppendCommand(CmdBeginTarget, uint32(targetSlot), preservesBackdrop ? 1u : 0u, layerMeta)
  }

  private func EndLayer(record LayerRecord, frame SceneFrame) {
    if layerDepth <= 0 {
      throw InvalidOperationException("Browser layer stack underflow")
    }
    layerDepth--
    let state = layerStates[layerDepth]
    currentTargetSlot = state.ParentTargetSlot
    currentOriginX = state.ParentOriginX
    currentOriginY = state.ParentOriginY
    activeExtent = state.ParentExtent
    currentPassConstIndex = state.ParentPassConstIndex
    clipDepth = state.ParentClipDepth
    Array.Copy(layerClipSnapshots, state.ClipSnapshotOffset, activeRectClipStack, 0, clipDepth)

    let parentMeta = AppendPassMeta(int32(activeExtent.width), int32(activeExtent.height), 0, 0, 0, 0, 0, 0)
    AppendCommand(CmdBeginTarget, currentTargetSlot, 1u, parentMeta)

    if !state.Record.Bounds.IsEmpty {
      if state.Record.EffectIndex >= 0 {
        EmitShaderEffectLayer(state.Record, state.TargetSlot, state.BackdropSlot, frame, false)
      } else if state.NeedsBackdrop {
        EmitBlendLayer(state.Record, state.TargetSlot, state.BackdropSlot, state.PreservesBackdrop)
      } else {
        EmitSampledLayer(state.Record, state.TargetSlot)
      }
    }
    ReleaseLayerPoolSlot(state.TargetSlot)
    if state.BackdropSlot >= 0 && !state.BorrowedBackdrop {
      ReleaseLayerPoolSlot(state.BackdropSlot)
    }
  }

  private func AssembleEffectDataBytes(frame SceneFrame) {
    let byteCount = frame.ShaderEffectDataByteCount
    let padded = Math.Max(16, (byteCount + 3) & ~3)
    if padded > effectDataCapacity {
      let next = Math.Max(padded, Math.Max(64, effectDataCapacity * 2))
      effectData = *uint8(NativeMemory.Realloc(effectData, nuint(next)))
      effectDataCapacity = next
    }
    if byteCount > 0 {
      fixed srcPtr *uint8 = frame.ShaderEffectDataBytes {
        Buffer.MemoryCopy(srcPtr, effectData, int64(effectDataCapacity), int64(byteCount))
      }
    }
    if padded > byteCount {
      Span[uint8](effectData + byteCount, padded - byteCount).Clear()
    }
    effectDataByteCount = padded
  }

  private func ResolveEffectPipeline(program ShaderEffectProgram) int32 {
    let key = (program.ProgramId << 1) | (program.ReplacesBackdrop ? 1uL : 0uL)
    if effectPipelines.TryGetValue(key, out var existing) {
      return existing
    }
    let id = nextEffectPipelineId
    nextEffectPipelineId++
    BrowserInterop.RegisterEffect(handle, id, program.WebGpuWgsl, program.ReplacesBackdrop)
    effectPipelines[key] = id
    return id
  }

  private func AppendEffectParams(effect ShaderEffectRecord) int32 {
    if effectParamCount >= effectParamCapacity {
      let next = Math.Max(effectParamCount + 1, Math.Max(8, effectParamCapacity * 2))
      effectParams = *uint8(NativeMemory.Realloc(effectParams, nuint(next * UniformStride)))
      effectParamCapacity = next
    }
    let index = effectParamCount
    let dst = *VulkanShaderEffectPushConstants(effectParams + index * UniformStride)
    dst[0] = VulkanShaderEffectPushConstants{
      Parameter0: effect.Parameter0, Parameter1: effect.Parameter1,
      Parameter2: effect.Parameter2, Parameter3: effect.Parameter3,
      Parameter4: effect.Parameter4, Parameter5: effect.Parameter5,
      Parameter6: effect.Parameter6, Parameter7: effect.Parameter7,
    }
    effectParamCount++
    return index
  }

  private func AppendEffectMeta(pipelineId int32, sourceSlot int32, backdropSlot int32, paramIndex int32) uint32 {
    if effectMetaCount >= effectMetaCapacity {
      let next = Math.Max(effectMetaCount + 1, Math.Max(16, effectMetaCapacity * 2))
      effectMetas = *int32(NativeMemory.Realloc(effectMetas, nuint(next * 16)))
      effectMetaCapacity = next
    }
    let index = uint32(effectMetaCount)
    let baseIndex = effectMetaCount * 4
    effectMetas[baseIndex] = pipelineId
    effectMetas[baseIndex + 1] = sourceSlot
    effectMetas[baseIndex + 2] = backdropSlot
    effectMetas[baseIndex + 3] = paramIndex
    effectMetaCount++
    return index
  }

  private func EmitShaderEffectLayer(
    value LayerRecord, targetSlot int32, backdropSlot int32, frame SceneFrame, generator bool
  ) {
    if value.EffectIndex < 0 || value.EffectIndex >= frame.ShaderEffectCount {
      throw InvalidOperationException("Browser shader effect index is out of range")
    }
    let effect = frame.ShaderEffects[value.EffectIndex]
    if effect.ProgramId != value.EffectProgramId || effect.Version != value.EffectVersion {
      throw InvalidOperationException("Browser shader effect snapshot does not match its layer")
    }
    var reference = frame.LayerCoverage[value.ReferenceIndex].Bounds
    let scroll = ResolveScrollOffset(frame, value.TransformIndex)
    reference.X -= scroll.X
    reference.Y -= scroll.Y
    EmitShaderEffect(value, targetSlot, backdropSlot, effect, reference, generator)
  }

  private func EmitShaderEffect(
    value LayerRecord,
    targetSlot int32,
    backdropSlot int32,
    effect ShaderEffectRecord,
    reference ConservativeBounds,
    generator bool
  ) {
    guard let program = effect.Program else {
      throw InvalidOperationException("Browser shader effect program is unavailable")
    }
    if generator != program.SourceIndependent {
      throw InvalidOperationException("Browser shader effect source mode does not match")
    }
    if value.BlendMode != 0u {
      throw NotSupportedException("ShaderEffect cannot be combined with a non-normal BlendMode")
    }
    if !generator && targetSlot < 0 {
      throw InvalidOperationException("Browser shader effect source is unavailable")
    }
    if effect.SamplesBackdrop && backdropSlot < 0 {
      throw InvalidOperationException("Browser shader effect backdrop is unavailable")
    }
    if !forceZeroScissor && ActiveScissorChainId(true) != 0u {
      EmitClippedShaderEffect(value, targetSlot, backdropSlot, effect, reference, generator, program.Program)
      return
    }
    let pipelineId = ResolveEffectPipeline(program.Program)
    var primitive = VulkanPrimitiveGpuRecord{}
    let w = float32(activeExtent.width)
    let h = float32(activeExtent.height)
    primitive.rect_x = value.Bounds.X
    primitive.rect_y = value.Bounds.Y
    primitive.rect_z = value.Bounds.Width
    primitive.rect_w = value.Bounds.Height
    primitive.transform0_x = 2.0F / w
    primitive.transform0_y = 0.0F
    primitive.transform0_z = 2.0F * (-currentOriginX) / w - 1.0F
    primitive.transform0_w = 0.0F
    primitive.transform1_x = 0.0F
    primitive.transform1_y = 2.0F / h
    primitive.transform1_z = 2.0F * (-currentOriginY) / h - 1.0F
    primitive.transform1_w = 0.0F
    primitive.radii_x = value.Opacity
    let targetW = float32(value.ExtentWidth)
    let targetH = float32(value.ExtentHeight)
    primitive.params_x = (reference.X - value.OriginX) / targetW
    primitive.params_y = (reference.Y - value.OriginY) / targetH
    primitive.params_z = reference.Width / targetW
    primitive.params_w = reference.Height / targetH
    primitive.stopPositions_x = effect.ElapsedSeconds
    primitive.stopPositions_y = (value.Bounds.X - reference.X) / reference.Width
    primitive.stopPositions_z = (value.Bounds.Y - reference.Y) / reference.Height
    primitive.stopPositions_w = value.Bounds.Width / reference.Width
    primitive.radii_y = value.Bounds.Height / reference.Height
    primitive.packedColorsExtra_w = effect.DataWordOffset

    let paramIndex = AppendEffectParams(effect)
    let srcSlot = generator ? -1 : targetSlot
    let bgSlot = generator ? -1 : (backdropSlot >= 0 ? backdropSlot : targetSlot)
    let metaIndex = AppendEffectMeta(pipelineId, srcSlot, bgSlot, paramIndex)
    let primSlot = uint32(primitiveCount)
    AppendPrimitiveRecord(ref primitive)
    AppendCommand(CmdShaderEffect, primSlot, metaIndex, 0u)
  }

  private func EmitClippedShaderEffect(
    value LayerRecord,
    targetSlot int32,
    backdropSlot int32,
    effect ShaderEffectRecord,
    reference ConservativeBounds,
    generator bool,
    program ShaderEffectProgram
  ) {
    let savedTargetSlot = currentTargetSlot
    let savedOriginX = currentOriginX
    let savedOriginY = currentOriginY
    let savedExtent = activeExtent
    let savedForceZero = forceZeroScissor

    let scratchTarget = AcquireLayerPoolSlot(int32(value.ExtentWidth), int32(value.ExtentHeight), true)
    var scratchBackdrop = -1
    if program.ReplacesBackdrop {
      scratchBackdrop = AcquireLayerPoolSlot(int32(value.ExtentWidth), int32(value.ExtentHeight), true)
      EmitBackdropCopy(value, scratchBackdrop)
    }

    let scratchMeta = AppendPassMeta(int32(value.ExtentWidth), int32(value.ExtentHeight), 0, 0, 0, 0, 0, 0)
    AppendCommand(CmdBeginTarget, uint32(scratchTarget), 0u, scratchMeta)
    currentTargetSlot = uint32(scratchTarget)
    currentOriginX = value.OriginX
    currentOriginY = value.OriginY
    activeExtent = VkExtent2D{ width: value.ExtentWidth, height: value.ExtentHeight }
    forceZeroScissor = true
    EmitShaderEffect(value, targetSlot, backdropSlot, effect, reference, generator)

    currentTargetSlot = savedTargetSlot
    currentOriginX = savedOriginX
    currentOriginY = savedOriginY
    activeExtent = savedExtent
    forceZeroScissor = savedForceZero

    let parentMeta = AppendPassMeta(int32(activeExtent.width), int32(activeExtent.height), 0, 0, 0, 0, 0, 0)
    AppendCommand(CmdBeginTarget, currentTargetSlot, 1u, parentMeta)

    var composite = value
    composite.Opacity = value.Opacity <= 0.0F ? 0.0F : 1.0F
    composite.BlendMode = 0u
    if program.ReplacesBackdrop {
      composite.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
      EmitBlendLayer(composite, scratchTarget, scratchBackdrop, true)
    } else {
      EmitSampledLayer(composite, scratchTarget)
    }
    ReleaseLayerPoolSlot(scratchTarget)
    if scratchBackdrop >= 0 {
      ReleaseLayerPoolSlot(scratchBackdrop)
    }
  }

  private func BlurBackdrop(
    record LayerRecord, frame SceneFrame, capturedSlot int32, borrowedBackdrop bool
  ) int32 {
    let radius = if record.EffectIndex >= 0 && record.EffectIndex < frame.ShaderEffectCount {
      frame.ShaderEffects[record.EffectIndex].BackdropBlur
    } else { 0.0F }
    if radius <= 0.0F || capturedSlot < 0 {
      return capturedSlot
    }
    let blur = backdropBlurEffect ?? ShaderEffect(ShaderEffectProgram.LoadEmbedded("filtered_backdrop.goo-effect"))
    backdropBlurEffect = blur
    let sigma = Vector2(radius * frameScaleX, radius * frameScaleY)
    let paddingX = MathF.Ceiling(sigma.X * 3.0F)
    let paddingY = MathF.Ceiling(sigma.Y * 3.0F)
    let paddedWidth = record.ExtentWidth + uint32(paddingX) * 2u
    let paddedHeight = record.ExtentHeight + uint32(paddingY) * 2u
    var extent = VkExtent2D{ width: paddedWidth, height: paddedHeight }
    let identity = Vector4(0.0F, 0.0F, 1.0F, 1.0F)
    var mapping = Vector4(
      -paddingX / float32(record.ExtentWidth),
      -paddingY / float32(record.ExtentHeight),
      float32(paddedWidth) / float32(record.ExtentWidth),
      float32(paddedHeight) / float32(record.ExtentHeight)
    )
    let savedTargetSlot = currentTargetSlot
    let savedOriginX = currentOriginX
    let savedOriginY = currentOriginY
    let savedExtent = activeExtent
    let savedForceZero = forceZeroScissor
    var sourceSlot = capturedSlot
    try {
      var scale = Vector2.One
      var variance = Vector2.Zero
      while extent.width > 1u || extent.height > 1u {
        let nextWidth = (extent.width + 1u) / 2u
        let nextHeight = (extent.height + 1u) / 2u
        let nextScale = Vector2(
          float32(paddedWidth) / float32(nextWidth),
          float32(paddedHeight) / float32(nextHeight)
        )
        let nextVariance = variance + 1.25F * scale * scale
        let interpolation = (nextScale * nextScale + Vector2(0.5F)) / 6.0F
        let downX = extent.width > 1u && nextVariance.X + interpolation.X <= 0.81F * sigma.X * sigma.X
        let downY = extent.height > 1u && nextVariance.Y + interpolation.Y <= 0.81F * sigma.Y * sigma.Y
        if !downX && !downY { break }
        if downX {
          extent.width = nextWidth
          scale.X = nextScale.X
          variance.X = nextVariance.X
        }
        if downY {
          extent.height = nextHeight
          scale.Y = nextScale.Y
          variance.Y = nextVariance.Y
        }
        let targetSlot = RenderBackdropBlurPass(
          extent, sourceSlot, blur,
          Vector4(downX ? 1.0F : 0.0F, downY ? 1.0F : 0.0F, 2.0F, 0.0F), mapping
        )
        if sourceSlot != capturedSlot { ReleaseLayerPoolSlot(sourceSlot) }
        sourceSlot = targetSlot
        mapping = identity
      }
      for axis in 0 ... 2 {
        let horizontal = axis == 0
        let requested = horizontal ? sigma.X : sigma.Y
        let dimension = horizontal ? extent.width : extent.height
        let axisScale = horizontal ? scale.X : scale.Y
        let axisVariance = horizontal ? variance.X : variance.Y
        let interpolationVariance = if axisScale > 1.0F { (axisScale * axisScale + 0.5F) / 6.0F } else { 0.0F }
        let residual = if dimension == 1u { 0.0F } else {
          MathF.Sqrt(MathF.Max(0.0F, requested * requested - axisVariance - interpolationVariance)) / axisScale
        }
        let targetSlot = RenderBackdropBlurPass(
          extent, sourceSlot, blur,
          Vector4(residual, residual, float32(axis), 0.0F), mapping
        )
        if sourceSlot != capturedSlot { ReleaseLayerPoolSlot(sourceSlot) }
        sourceSlot = targetSlot
        mapping = identity
      }
      let croppedSlot = RenderBackdropBlurPass(
        VkExtent2D{ width: record.ExtentWidth, height: record.ExtentHeight },
        sourceSlot, blur,
        Vector4(0.0F, 0.0F, 4.0F, 0.0F),
        Vector4(
          paddingX / float32(paddedWidth),
          paddingY / float32(paddedHeight),
          float32(record.ExtentWidth) / float32(paddedWidth),
          float32(record.ExtentHeight) / float32(paddedHeight)
        )
      )
      if sourceSlot != capturedSlot { ReleaseLayerPoolSlot(sourceSlot) }
      sourceSlot = croppedSlot
      if !borrowedBackdrop {
        ReleaseLayerPoolSlot(capturedSlot)
      }
      let result = sourceSlot
      sourceSlot = capturedSlot
      return result
    } finally {
      currentTargetSlot = savedTargetSlot
      currentOriginX = savedOriginX
      currentOriginY = savedOriginY
      activeExtent = savedExtent
      forceZeroScissor = savedForceZero
      if sourceSlot != capturedSlot {
        ReleaseLayerPoolSlot(sourceSlot)
      }
    }
  }

  private func RenderBackdropBlurPass(
    extent VkExtent2D, sourceSlot int32, blur ShaderEffect, parameter Vector4, mapping Vector4
  ) int32 {
    let targetSlot = AcquireLayerPoolSlot(int32(extent.width), int32(extent.height), true)
    let passMeta = AppendPassMeta(int32(extent.width), int32(extent.height), 0, 0, 0, 0, 0, 0)
    AppendCommand(CmdBeginTarget, uint32(targetSlot), 0u, passMeta)
    currentTargetSlot = uint32(targetSlot)
    currentOriginX = 0.0F
    currentOriginY = 0.0F
    activeExtent = extent
    forceZeroScissor = true
    let bounds = ConservativeBounds{
      X: 0.0F, Y: 0.0F,
      Width: float32(extent.width), Height: float32(extent.height),
    }
    let layer = LayerRecord{
      Bounds: bounds,
      ReferenceIndex: -1,
      OriginX: 0.0F, OriginY: 0.0F,
      ExtentWidth: extent.width, ExtentHeight: extent.height,
      Opacity: 1.0F,
    }
    let effect = ShaderEffectRecord{
      Program: blur,
      Parameter0: parameter,
      Parameter1: mapping,
      Parameter2: Vector4(1.0F, 1.0F, 0.0F, 0.0F),
    }
    EmitShaderEffect(layer, sourceSlot, -1, effect, bounds, false)
    return targetSlot
  }

  private func PackLayerUvClamp(
    poolSlot int32, contentW uint32, contentH uint32,
    out scaleX float32, out scaleY float32, out halfU uint32, out halfV uint32
  ) {
    let slot = layerPool[poolSlot]
    scaleX = float32(contentW) / float32(slot.AllocWidth)
    scaleY = float32(contentH) / float32(slot.AllocHeight)
    halfU = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(slot.AllocWidth)))
    halfV = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(slot.AllocHeight)))
  }

  private func EmitSampledLayer(value LayerRecord, targetSlot int32) {
    var push = VulkanPrimitiveGpuRecord{}
    FillContentTransform(ref push, value.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, 0u)
    push.radii_x = value.Opacity
    push.radii_y = 1.0F
    let targetW = float32(value.ExtentWidth)
    let targetH = float32(value.ExtentHeight)
    push.params_x = (value.Bounds.X - value.OriginX) / targetW
    push.params_y = (value.Bounds.Y - value.OriginY) / targetH
    push.params_z = value.Bounds.Width / targetW
    push.params_w = value.Bounds.Height / targetH
    push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
    PackLayerUvClamp(targetSlot, value.ExtentWidth, value.ExtentHeight,
      out push.stopPositions_x, out push.stopPositions_y, out push.packedColors_x, out push.packedColors_y)
    let sampledKey = 0x8000u | uint32(targetSlot)
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push, sampledKey)
  }

  private func EmitBlendLayer(value LayerRecord, targetSlot int32, backdropSlot int32, preservesBackdrop bool) {
    var push = VulkanPrimitiveGpuRecord{}
    let w = float32(activeExtent.width)
    let h = float32(activeExtent.height)
    let originX = value.Bounds.X - currentOriginX
    let originY = value.Bounds.Y - currentOriginY
    push.rect_x = 0.0F
    push.rect_y = 0.0F
    push.rect_z = value.Bounds.Width
    push.rect_w = value.Bounds.Height
    push.transform0_x = 2.0F / w
    push.transform0_y = 0.0F
    push.transform0_z = 2.0F * originX / w - 1.0F
    push.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true))
    push.transform1_x = 0.0F
    push.transform1_y = 2.0F / h
    push.transform1_z = 2.0F * originY / h - 1.0F
    push.transform1_w = 0.0F
    push.radii_x = value.Opacity
    let targetW = float32(value.ExtentWidth)
    let targetH = float32(value.ExtentHeight)
    push.params_x = (value.Bounds.X - value.OriginX) / targetW
    push.params_y = (value.Bounds.Y - value.OriginY) / targetH
    push.params_z = value.Bounds.Width / targetW
    push.params_w = value.Bounds.Height / targetH
    PackLayerUvClamp(targetSlot, value.ExtentWidth, value.ExtentHeight,
      out push.stopPositions_x, out push.stopPositions_y, out push.packedColors_x, out push.packedColors_y)
    PackLayerUvClamp(backdropSlot, value.ExtentWidth, value.ExtentHeight,
      out push.stopPositions_z, out push.stopPositions_w, out push.packedColors_z, out push.packedColors_w)
    push.packedColorsExtra_z = preservesBackdrop ? 1u : 0u
    push.packedColorsExtra_w = value.BlendMode
    let slot = uint32(primitiveCount)
    AppendPrimitiveRecord(ref push)
    AppendCommand(preservesBackdrop ? PipelineBlendReplace : PipelineBlend, slot, uint32(targetSlot), uint32(backdropSlot))
  }

  private func PackBatchedAux(sampledKey uint32) uint32 ->
    (currentPassConstIndex & 0xFFFFu) | (sampledKey << 16)

  private func EmitBatchedRecord(pipeline uint32, ref record VulkanPrimitiveGpuRecord, sampledKey uint32) {
    record.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true))
    let slot = uint32(primitiveCount)
    AppendPrimitiveRecord(ref record)
    let orderIndex = AppendOrder(slot)
    AppendDraw(pipeline, orderIndex, 1u, PackBatchedAux(sampledKey))
  }

  private func SelectBatchedUiPipeline() uint32 ->
    currentDrawClipChainId > 0 && scissorEncoder.ChainHasPathBand(uint32(currentDrawClipChainId))
      ? PipelineBatchedUi : PipelineBatchedUiFast

  private func ActiveScissorChainId(useDrawClipChain bool) uint32 ->
    scissorEncoder.ResolveChainId(
      activeRectClipStack[clipDepth - 1],
      useDrawClipChain ? currentDrawClipChainId : 0,
      currentOriginX, currentOriginY, activeExtent, activeExtent
    )

  private func PushClip(clipIndex int32) {
    if clipDepth >= activeRectClipStack.Length {
      throw InvalidOperationException("Browser clip stack overflow")
    }
    activeRectClipStack[clipDepth] = clipIndex
    clipDepth++
  }

  private func PopClip() {
    if clipDepth <= 1 {
      throw InvalidOperationException("Browser clip stack underflow")
    }
    clipDepth--
  }

  private func BeginTransformCache(count int32) {
    if count > resolvedTransforms.Length {
      let next = Math.Max(count, Math.Max(8, resolvedTransforms.Length * 2))
      Array.Resize(ref resolvedTransforms, next)
      Array.Resize(ref resolvedContentTransforms, next)
      Array.Resize(ref resolvedScrollOffsets, next)
      Array.Resize(ref resolvedTransformSlots, next)
      Array.Resize(ref resolvedTransformStamps, next)
    }
    transformCacheStamp++
    if transformCacheStamp == 0uL {
      Array.Clear(resolvedTransformStamps, 0, resolvedTransformStamps.Length)
      transformCacheStamp = 1uL
    }
  }

  private func ResolveTransformEntry(frame SceneFrame, index int32) {
    if resolvedTransformStamps[index] == transformCacheStamp { return }
    var content = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var scroll = ScrollTranslation{}
    var current = index
    var steps int32 = 0
    while current >= 0 {
      if current >= frame.TransformCount || steps >= frame.TransformCount {
        throw InvalidOperationException("Browser transform chain is invalid")
      }
      let value = frame.Transforms[current]
      if value.IsScrollPlacement {
        scroll.X += value.TX
        scroll.Y += value.TY
        scroll.PixelX += value.ScrollPixelX
        scroll.PixelY += value.ScrollPixelY
      } else {
        content = PrimitiveTransform{
          A: value.A * content.A + value.C * content.B,
          B: value.B * content.A + value.D * content.B,
          C: value.A * content.C + value.C * content.D,
          D: value.B * content.C + value.D * content.D,
          TX: value.A * content.TX + value.C * content.TY + value.TX,
          TY: value.B * content.TX + value.D * content.TY + value.TY,
        }
      }
      current = value.ParentIndex
      steps++
    }
    var world = content
    world.TX -= scroll.X
    world.TY -= scroll.Y
    var slot uint32 = 0u
    if scroll.X != 0.0F || scroll.Y != 0.0F {
      let key = (uint64(uint32(BitConverter.SingleToInt32Bits(scroll.X))) << 32)
        | uint64(uint32(BitConverter.SingleToInt32Bits(scroll.Y)))
      if scrollSlotMap.TryGetValue(key, out var existing) {
        slot = existing
      } else {
        slot = uint32(transformCount)
        AppendTransform(VulkanTransformGpuRecord{
          row0_x: 1.0F, row0_y: 0.0F, row0_z: -scroll.X, row0_w: scroll.X,
          row1_x: 0.0F, row1_y: 1.0F, row1_z: -scroll.Y, row1_w: scroll.Y,
        })
        scrollSlotMap[key] = slot
      }
    }
    resolvedContentTransforms[index] = content
    resolvedTransforms[index] = world
    resolvedScrollOffsets[index] = scroll
    resolvedTransformSlots[index] = slot
    resolvedTransformStamps[index] = transformCacheStamp
  }

  private func ResolveTransform(frame SceneFrame, index int32) PrimitiveTransform {
    if index < 0 { return PrimitiveTransform{ A: 1.0F, D: 1.0F } }
    ResolveTransformEntry(frame, index)
    return resolvedTransforms[index]
  }

  private func ResolveContentTransform(frame SceneFrame, index int32) PrimitiveTransform {
    if index < 0 { return PrimitiveTransform{ A: 1.0F, D: 1.0F } }
    ResolveTransformEntry(frame, index)
    return resolvedContentTransforms[index]
  }

  private func ResolveTransformSlot(frame SceneFrame, index int32) uint32 {
    if index < 0 { return 0u }
    ResolveTransformEntry(frame, index)
    return resolvedTransformSlots[index]
  }

  private func ResolveScrollOffset(frame SceneFrame, index int32) ScrollTranslation {
    if index < 0 { return ScrollTranslation{} }
    ResolveTransformEntry(frame, index)
    return resolvedScrollOffsets[index]
  }

  private func FillContentTransform(
    ref push VulkanPrimitiveGpuRecord, bounds ConservativeBounds,
    contentTransform PrimitiveTransform, transformSlot uint32
  ) {
    let originX = contentTransform.A * bounds.X + contentTransform.C * bounds.Y + contentTransform.TX
    let originY = contentTransform.B * bounds.X + contentTransform.D * bounds.Y + contentTransform.TY
    push.rect_x = BitConverter.UInt32BitsToSingle(transformSlot)
    push.rect_y = 0.0F
    push.rect_z = bounds.Width
    push.rect_w = bounds.Height
    push.transform0_x = contentTransform.A
    push.transform0_y = contentTransform.C
    push.transform0_z = originX
    push.transform0_w = 0.0F
    push.transform1_x = contentTransform.B
    push.transform1_y = contentTransform.D
    push.transform1_z = originY
    push.transform1_w = 0.0F
  }

  private func PackBatchedUiHeader(kind uint32, expandQuad bool) float32 ->
    BitConverter.UInt32BitsToSingle((expandQuad ? 1u : 0u) | ((kind & 7u) << 1))

  private func SnapBorderWidth(value float32) float32 ->
    value > 0.0F ? MathF.Max(MathF.Round(value, MidpointRounding.AwayFromZero), 1.0F) : 0.0F

  private func PackColor(value uint32, opacity float32) PackedPrimitiveColor {
    let alpha = Math.Clamp(float32(value & 255u) / 255.0F * opacity, 0.0F, 1.0F)
    let red = uint32(float32((value >> 24) & 255u) / 255.0F * alpha * 2047.0F + 0.5F)
    let green = uint32(float32((value >> 16) & 255u) / 255.0F * alpha * 2047.0F + 0.5F)
    let blue = uint32(float32((value >> 8) & 255u) / 255.0F * alpha * 1023.0F + 0.5F)
    return PackedPrimitiveColor{ Rgb: red | (green << 11) | (blue << 22), Alpha: uint32(alpha * 1023.0F + 0.5F) }
  }

  private func PackAlphaTriplet(first uint32, second uint32, third uint32) uint32 ->
    uint32((int32(first) & 1023) | ((int32(second) & 1023) << 10) | ((int32(third) & 1023) << 20))

  private func AppendPrimitiveRecord(ref record VulkanPrimitiveGpuRecord) {
    if primitiveCount >= primitiveCapacity {
      let next = Math.Max(primitiveCount + 1, Math.Max(32, primitiveCapacity * 2))
      primitives = *VulkanPrimitiveGpuRecord(NativeMemory.Realloc(primitives, nuint(next * 128)))
      primitiveCapacity = next
    }
    primitives[primitiveCount] = record
    primitiveCount++
  }

  private func AppendTransform(record VulkanTransformGpuRecord) {
    if transformCount >= transformCapacity {
      let next = Math.Max(transformCount + 1, Math.Max(16, transformCapacity * 2))
      transforms = *VulkanTransformGpuRecord(NativeMemory.Realloc(transforms, nuint(next * 32)))
      transformCapacity = next
    }
    transforms[transformCount] = record
    transformCount++
  }

  private func AppendOrder(primitiveSlot uint32) uint32 {
    if orderCount >= orderCapacity {
      let next = Math.Max(orderCount + 1, Math.Max(32, orderCapacity * 2))
      orders = *uint32(NativeMemory.Realloc(orders, nuint(next * 4)))
      orderCapacity = next
    }
    let idx = uint32(orderCount)
    orders[orderCount] = primitiveSlot
    orderCount++
    return idx
  }

  private func AppendPassConstants(constants BatchedPrimitivePassConstants) uint32 {
    if passConstCount >= passConstCapacity {
      let next = Math.Max(passConstCount + 1, Math.Max(8, passConstCapacity * 2))
      passConsts = *uint8(NativeMemory.Realloc(passConsts, nuint(next * UniformStride)))
      passConstCapacity = next
    }
    let idx = uint32(passConstCount)
    let dst = *BatchedPrimitivePassConstants(passConsts + passConstCount * UniformStride)
    dst[0] = constants
    passConstCount++
    return idx
  }

  private func AppendPassMeta(
    m0 int32, m1 int32, m2 int32, m3 int32,
    m4 int32, m5 int32, m6 int32, m7 int32
  ) uint32 {
    if passMetaCount >= passMetaCapacity {
      let next = Math.Max(passMetaCount + 1, Math.Max(16, passMetaCapacity * 2))
      passMetas = *int32(NativeMemory.Realloc(passMetas, nuint(next * 32)))
      passMetaCapacity = next
    }
    let idx = uint32(passMetaCount)
    let baseIndex = passMetaCount * 8
    passMetas[baseIndex] = m0
    passMetas[baseIndex + 1] = m1
    passMetas[baseIndex + 2] = m2
    passMetas[baseIndex + 3] = m3
    passMetas[baseIndex + 4] = m4
    passMetas[baseIndex + 5] = m5
    passMetas[baseIndex + 6] = m6
    passMetas[baseIndex + 7] = m7
    passMetaCount++
    return idx
  }

  private func AppendCommand(op uint32, a uint32, b uint32, c uint32) {
    if commandCount >= commandCapacity {
      let next = Math.Max(commandCount + 1, Math.Max(32, commandCapacity * 2))
      commands = *uint32(NativeMemory.Realloc(commands, nuint(next * 16)))
      commandCapacity = next
    }
    let baseIndex = commandCount * 4
    commands[baseIndex] = op
    commands[baseIndex + 1] = a
    commands[baseIndex + 2] = b
    commands[baseIndex + 3] = c
    commandCount++
  }

  private func AppendDraw(pipeline uint32, first uint32, count uint32, aux uint32) {
    if count == 0u { return }
    if commandCount > 0 {
      let baseIndex = (commandCount - 1) * 4
      if commands[baseIndex] == pipeline
        && commands[baseIndex + 3] == aux
        && commands[baseIndex + 1] + commands[baseIndex + 2] == first {
        commands[baseIndex + 2] += count
        return
      }
    }
    AppendCommand(pipeline, first, count, aux)
  }

  private func EnsureScissorCapacity(words int32) {
    if words <= scissorCapacity { return }
    let next = Math.Max(words, Math.Max(64, scissorCapacity * 2))
    scissors = *uint32(NativeMemory.Realloc(scissors, nuint(next * 4)))
    scissorCapacity = next
  }

  private func EnsurePathCapacity(words int32) {
    if words <= pathCapacity { return }
    let next = Math.Max(words, Math.Max(64, pathCapacity * 2))
    paths = *uint32(NativeMemory.Realloc(paths, nuint(next * 4)))
    pathCapacity = next
  }

  private func EnsureStrokeCapacity(words int32) {
    if words <= strokeCapacity { return }
    let next = Math.Max(words, Math.Max(64, strokeCapacity * 2))
    strokes = *uint32(NativeMemory.Realloc(strokes, nuint(next * 4)))
    strokeCapacity = next
  }

  private func EnsureTextRecordCapacity(count int32) {
    if count <= textRecordCapacity { return }
    let next = Math.Max(count, Math.Max(32, textRecordCapacity * 2))
    textRecords = *HbGpuTextInstanceRecord(NativeMemory.Realloc(textRecords, nuint(next * 128)))
    textRecordCapacity = next
  }

  private func EnsureTextParamCapacity(count int32) {
    if count <= textParamCapacity { return }
    let next = Math.Max(count, Math.Max(8, textParamCapacity * 2))
    textParams = *uint8(NativeMemory.Realloc(textParams, nuint(next * UniformStride)))
    textParamCapacity = next
  }

  private func EnsureMinimumBuffers() {
    if primitives == nil {
      primitives = *VulkanPrimitiveGpuRecord(NativeMemory.AllocZeroed(1u, 128u))
      primitiveCapacity = 1
    }
    if orders == nil {
      orders = *uint32(NativeMemory.AllocZeroed(4u, 4u))
      orderCapacity = 4
    }
    if textRecords == nil {
      textRecords = *HbGpuTextInstanceRecord(NativeMemory.AllocZeroed(1u, 128u))
      textRecordCapacity = 1
    }
    if textParams == nil {
      textParams = *uint8(NativeMemory.AllocZeroed(1u, nuint(UniformStride)))
      textParamCapacity = 1
    }
    if commands == nil {
      commands = *uint32(NativeMemory.AllocZeroed(4u, 4u))
      commandCapacity = 1
    }
    if atlasUploads == nil {
      atlasUploads = *int32(NativeMemory.AllocZeroed(4u, 4u))
      atlasCapacity = 1
    }
    if imageUploads == nil {
      imageUploads = *int32(NativeMemory.AllocZeroed(6u, 4u))
      imageUploadCapacity = 1
    }
    if passMetas == nil {
      passMetas = *int32(NativeMemory.AllocZeroed(8u, 4u))
      passMetaCapacity = 1
    }
    if effectData == nil {
      effectData = *uint8(NativeMemory.AllocZeroed(16u, 1u))
      effectDataCapacity = 16
    }
    if effectParams == nil {
      effectParams = *uint8(NativeMemory.AllocZeroed(1u, nuint(UniformStride)))
      effectParamCapacity = 1
    }
    if effectMetas == nil {
      effectMetas = *int32(NativeMemory.AllocZeroed(4u, 4u))
      effectMetaCapacity = 1
    }
  }
}

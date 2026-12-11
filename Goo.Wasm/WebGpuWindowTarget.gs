package Goo.Wasm

import Goo
import Goo.Embedding
import Goo.Wasm.Interop
import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.InteropServices

private struct BrowserTextParamKey : IEquatable[BrowserTextParamKey] {
  internal let ScrollXBits uint32
  internal let ScrollYBits uint32
  internal let RectScissor uint32

  internal init(scrollXBits uint32, scrollYBits uint32, rectScissor uint32) {
    ScrollXBits = scrollXBits
    ScrollYBits = scrollYBits
    RectScissor = rectScissor
  }

  public func Equals(other BrowserTextParamKey) bool ->
    ScrollXBits == other.ScrollXBits && ScrollYBits == other.ScrollYBits && RectScissor == other.RectScissor

  public override func Equals(obj object?) bool ->
    if let other = obj as BrowserTextParamKey? { Equals(other) } else { false }

  public override func GetHashCode() int32 ->
    HashCode.Combine(ScrollXBits, ScrollYBits, RectScissor)
}

internal unsafe sealed class WebGpuWindowTarget : WindowRenderTarget {
  private const PipelineBatchedUiFast uint32 = 0u
  private const PipelineBatchedUi uint32 = 1u
  private const PipelineText uint32 = 2u
  private const UniformStride int32 = 256

  private let handle int32
  private let atlases VulkanTextAtlasSet = VulkanTextAtlasSet(1048576uL)
  private let text VulkanTextScene
  private let compiler VulkanSceneCompiler = VulkanSceneCompiler()
  private let scissorEncoder VulkanScissorEncoder = VulkanScissorEncoder()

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

  private var activeRectClipStack []int32 = [64]int32
  private var clipDepth int32 = 1
  private var currentDrawClipChainId int32
  private var activeExtent VkExtent2D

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
    text = VulkanTextScene(atlases)
    compiler.SetTextScene(text)
    packet = *uint32(NativeMemory.AllocZeroed(20u, 4u))
  }

  public event PresentationAccepted Action[int64]
  public prop ProfileSink FrameProfileSink? { get -> nil }
  public prop NeedsRender bool { get -> needsRender && !hidden }
  public prop MemoryPressureWaiting bool { get -> false }
  public prop LastFrameSubmitted bool { get -> submitted }
  public prop LastFrameDamageResult DamageResult {
    get -> submitted ? DamageResult.Rendered : DamageResult.Unchanged
  }
  public prop QueueWorkPending bool { get -> false }
  public prop RetirementWorkPending bool { get -> false }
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
    let logicalWidth = float32(width) / scaleX
    let logicalHeight = float32(height) / scaleY
    text.BeginCompile(uint64.MaxValue, MathF.Min(scaleX, scaleY))
    let result = compiler.Compile(root, portalRoot, background, logicalWidth, logicalHeight)
    let frame = compiler.Frame
    if result.HasUnsupported {
      throw NotSupportedException("Unsupported scene node or primitive in browser renderer")
    }
    if frame.BackdropBlurCount != 0 {
      throw NotSupportedException("BackdropBlur is not supported in browser WebGPU")
    }
    VulkanWindowTarget.ScaleSceneFrame(frame, scaleX, scaleY)

    AssemblePathWords(frame)
    scissorEncoder.BeginBuild(frame, uint64(pathWordCount))

    primitiveCount = 0
    transformCount = 0
    orderCount = 0
    passConstCount = 0
    textRecordCount = 0
    textParamCount = 0
    commandCount = 0
    scrollSlotMap.Clear()
    textParamMap.Clear()
    BeginTransformCache(frame.TransformCount)

    AppendTransform(VulkanTransformGpuRecord{ row0_x: 1.0F, row1_y: 1.0F })
    AppendPassConstants(BatchedPrimitivePassConstants{
      targetTransform_x: 0.0F,
      targetTransform_y: 0.0F,
      targetTransform_z: 2.0F / float32(width),
      targetTransform_w: 2.0F / float32(height),
    })

    activeExtent = VkExtent2D{ width: uint32(width), height: uint32(height) }
    activeRectClipStack[0] = -1
    clipDepth = 1
    currentDrawClipChainId = 0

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
        case SceneDrawKind.GeneratorEffect {
          throw NotSupportedException("Custom ShaderEffect is not supported in browser WebGPU")
        }
        case SceneDrawKind.BackdropBlur {
          throw NotSupportedException("BackdropBlur is not supported in browser WebGPU")
        }
        default {
          throw NotSupportedException("Browser WebGPU draw kind is not supported yet: ${reference.Kind}")
        }
      }
    }
    if clipDepth != 1 {
      throw InvalidOperationException("Browser clip stack is not balanced")
    }

    let builtScissors = scissorEncoder.FinishBuild(nil, scaleX, scaleY, out var builtScissorWords)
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
    NativeMemory.Free(textRecords)
    textRecords = nil
    NativeMemory.Free(textParams)
    textParams = nil
    NativeMemory.Free(commands)
    commands = nil
    NativeMemory.Free(atlasUploads)
    atlasUploads = nil
    for index in 0 ... atlasPins.Length {
      if atlasPins[index].IsAllocated { atlasPins[index].Free() }
    }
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
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push)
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
    EmitBatchedRecord(pipeline, ref push)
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
    AppendDraw(SelectBatchedUiPipeline(), orderIndex, 1u, 0u)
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
        throw NotSupportedException("Stroked path shadows are not supported yet in browser WebGPU")
      }
      push.packedColorsExtra_y = (scissorEncoder.MaskRecordIndex(value.MaskIndex) << 1) | 1u
    }
    EmitBatchedRecord(PipelineBatchedUi, ref push)
  }

  private func EmitTextSegment(
    cached CachedTextSegmentRefRecord, clipChainId int32, frame SceneFrame, scaleX float32, scaleY float32
  ) {
    let segment = cached.Segment ?? throw InvalidOperationException("Missing text segment")
    if segment.EffectMode != 0u {
      throw NotSupportedException("Browser text effects are not supported yet")
    }
    let rectOnlyScissor = ActiveScissorChainId(false)
    let scroll = ResolveScrollOffset(frame, cached.TransformIndex)
    let textParamIndex = ResolveTextParamIndex(scroll.PixelX, scroll.PixelY, rectOnlyScissor, scaleX, scaleY)
    for runIndex in 0 ... segment.RunCount {
      let run = segment.Runs[runIndex]
      if run.PipelineKind != 0u {
        throw NotSupportedException("Browser color glyphs are not supported yet")
      }
      let atlasIndex = atlases.FindIndex(run.AtlasId)
      let firstInstance = uint32(textRecordCount)
      EnsureTextRecordCapacity(textRecordCount + run.InstanceCount)
      for glyphIndex in run.FirstInstance ... (run.FirstInstance + run.InstanceCount) {
        var record = segment.Records[glyphIndex]
        record.glyphInput_z = uint32(clipChainId)
        textRecords[textRecordCount] = record
        textRecordCount++
      }
      let aux = (uint32(atlasIndex) & 0xFFFFu) | (textParamIndex << 16)
      AppendDraw(PipelineText, firstInstance, uint32(run.InstanceCount), aux)
    }
  }

  private func ResolveTextParamIndex(
    scrollPixelX float32, scrollPixelY float32, rectScissor uint32, scaleX float32, scaleY float32
  ) uint32 {
    let key = BrowserTextParamKey(
      uint32(BitConverter.SingleToInt32Bits(scrollPixelX)),
      uint32(BitConverter.SingleToInt32Bits(scrollPixelY)),
      rectScissor
    )
    if textParamMap.TryGetValue(key, out var existing) { return existing }
    let index = uint32(textParamCount)
    EnsureTextParamCapacity(textParamCount + 1)
    let dst = *HbGpuTextFrameConstants(textParams + textParamCount * UniformStride)
    dst[0] = HbGpuTextFrameConstants{
      viewport_x: float32(width),
      viewport_y: float32(height),
      viewport_z: scaleX,
      viewport_w: scaleY,
      origin_x: 0.0F,
      origin_y: 0.0F,
      origin_z: -scrollPixelX,
      origin_w: -scrollPixelY,
      scissor_x: rectScissor,
    }
    textParamCount++
    textParamMap[key] = index
    return index
  }

  private func EmitBatchedRecord(pipeline uint32, ref record VulkanPrimitiveGpuRecord) {
    record.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true))
    let slot = uint32(primitiveCount)
    AppendPrimitiveRecord(ref record)
    let orderIndex = AppendOrder(slot)
    AppendDraw(pipeline, orderIndex, 1u, 0u)
  }

  private func SelectBatchedUiPipeline() uint32 ->
    currentDrawClipChainId > 0 && scissorEncoder.ChainHasPathBand(uint32(currentDrawClipChainId))
      ? PipelineBatchedUi : PipelineBatchedUiFast

  private func ActiveScissorChainId(useDrawClipChain bool) uint32 ->
    scissorEncoder.ResolveChainId(
      activeRectClipStack[clipDepth - 1],
      useDrawClipChain ? currentDrawClipChainId : 0,
      0.0F, 0.0F, activeExtent, activeExtent
    )

  private func PushClip(clipIndex int32) {
    if clipDepth >= activeRectClipStack.Length {
      Array.Resize(ref activeRectClipStack, activeRectClipStack.Length * 2)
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

  private func AppendPassConstants(constants BatchedPrimitivePassConstants) {
    if passConstCount >= passConstCapacity {
      let next = Math.Max(passConstCount + 1, Math.Max(4, passConstCapacity * 2))
      passConsts = *uint8(NativeMemory.Realloc(passConsts, nuint(next * UniformStride)))
      passConstCapacity = next
    }
    let dst = *BatchedPrimitivePassConstants(passConsts + passConstCount * UniformStride)
    dst[0] = constants
    passConstCount++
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
    if commandCount >= commandCapacity {
      let next = Math.Max(commandCount + 1, Math.Max(32, commandCapacity * 2))
      commands = *uint32(NativeMemory.Realloc(commands, nuint(next * 16)))
      commandCapacity = next
    }
    let baseIndex = commandCount * 4
    commands[baseIndex] = pipeline
    commands[baseIndex + 1] = first
    commands[baseIndex + 2] = count
    commands[baseIndex + 3] = aux
    commandCount++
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
  }
}

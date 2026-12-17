package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.InteropServices

private struct MetalTextParamKey : IEquatable[MetalTextParamKey] {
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

  public func Equals(other MetalTextParamKey) bool ->
    OriginXBits == other.OriginXBits && OriginYBits == other.OriginYBits
      && ScrollXBits == other.ScrollXBits && ScrollYBits == other.ScrollYBits
      && RectScissor == other.RectScissor
      && ViewportW == other.ViewportW && ViewportH == other.ViewportH

  public override func Equals(obj object?) bool ->
    obj is MetalTextParamKey other && Equals(other)

  public override func GetHashCode() int32 ->
    HashCode.Combine(OriginXBits, OriginYBits, ScrollXBits, ScrollYBits, RectScissor, ViewportW, ViewportH)
}

private struct MetalCommand {
  internal var Op uint32
  internal var A uint32
  internal var B uint32
  internal var C uint32
}

private struct MetalCopyMeta {
  internal var SrcX int32
  internal var SrcY int32
  internal var DstX int32
  internal var DstY int32
  internal var Width int32
  internal var Height int32
  internal var ClearFirst bool
}

private struct MetalEffectCall {
  internal var Pipeline nint
  internal var SourceSlot int32
  internal var BackdropSlot int32
  internal var ParamIndex int32
}

private struct MetalBackdropBlurCall {
  internal var PrimSlot uint32
  internal var SourceTarget uint32
  internal var TargetWidth int32
  internal var TargetHeight int32
  internal var MipLevels int32
}

private struct MetalLayerState {
  internal var Record LayerRecord
  internal var TargetSlot int32
  internal var BackdropSlot int32
  internal var ParentTargetSlot uint32
  internal var ParentOriginX float32
  internal var ParentOriginY float32
  internal var ParentExtent SceneExtent2D
  internal var ParentPassConstIndex uint32
  internal var ParentClipDepth int32
  internal var ClipSnapshotOffset int32
  internal var NeedsBackdrop bool
  internal var PreservesBackdrop bool
  internal var BorrowedBackdrop bool
}

@StructLayout(LayoutKind.Sequential)
private struct MetalBackdropMipPushConstants {
  internal var DstWidth uint32
  internal var DstHeight uint32
  internal var InvSrcWidth float32
  internal var InvSrcHeight float32
  internal var SrcMaxU float32
  internal var SrcMaxV float32
}

/// Compiles a Goo SceneFrame and encodes all GPU passes directly onto a Metal command buffer.
internal unsafe sealed class MetalSceneRenderer : IDisposable {
  private const CmdBatchedUiFast uint32 = 0u
  private const CmdBatchedUi uint32 = 1u
  private const CmdPathBand uint32 = 2u
  private const CmdPathStroke uint32 = 3u
  private const CmdTextFast uint32 = 4u
  private const CmdText uint32 = 5u
  private const CmdTextPaint uint32 = 6u
  private const CmdBlend uint32 = 7u
  private const CmdBlendReplace uint32 = 8u
  private const CmdShaderEffect uint32 = 9u
  private const CmdBackdropBlur uint32 = 10u
  private const CmdCopyTexture uint32 = 16u
  private const CmdBeginTarget uint32 = 17u
  private const RootTargetSlot uint32 = 0xFFFFFFFFu
  private const UniformStride int32 = 256
  private const MaxLayerDepth int32 = 32
  private const ClipStackWidth int32 = 64

  private let ctx MetalDeviceContext
  private let format MtlPixelFormat
  private let texturePool MetalTexturePool
  private let atlases VulkanTextAtlasSet = VulkanTextAtlasSet(1048576uL)
  private let text VulkanTextScene
  private let images SoftwareImageScene = SoftwareImageScene()
  private let compiler VulkanSceneCompiler = VulkanSceneCompiler()
  private let scissorEncoder VulkanScissorEncoder = VulkanScissorEncoder()
  private let strokeEncoder VulkanPathStrokeEncoder = VulkanPathStrokeEncoder()

  private var primitives []VulkanPrimitiveGpuRecord = [64]VulkanPrimitiveGpuRecord
  private var primitiveCount int32
  private var transforms []VulkanTransformGpuRecord = [16]VulkanTransformGpuRecord
  private var transformCount int32
  private var orders []uint32 = [64]uint32
  private var orderCount int32
  private var passConsts []uint8 = [8 * UniformStride]uint8
  private var passConstCount int32
  private var pathWords []uint32 = [64]uint32
  private var pathWordCount int32
  private var strokeWords []uint32 = [64]uint32
  private var strokeWordCount int32
  private var scissorWords []uint32 = [64]uint32
  private var scissorWordCount int32
  private var textRecords []HbGpuTextInstanceRecord = [64]HbGpuTextInstanceRecord
  private var textRecordCount int32
  private var textParams []uint8 = [8 * UniformStride]uint8
  private var textParamCount int32
  private var effectData []uint8 = [64]uint8
  private var effectDataCount int32
  private var effectParams []uint8 = [8 * UniformStride]uint8
  private var effectParamCount int32

  private let commands List[MetalCommand] = List[MetalCommand](128)
  private let copyMetas List[MetalCopyMeta] = List[MetalCopyMeta](16)
  private let effectCalls List[MetalEffectCall] = List[MetalEffectCall](16)
  private let blurCalls List[MetalBackdropBlurCall] = List[MetalBackdropBlurCall](8)
  private let sampledImages List[nint] = List[nint](16)
  private var backdropBlurEffect Shader?

  private var layerStates []MetalLayerState = [MaxLayerDepth]MetalLayerState
  private var layerClipSnapshots []int32 = [MaxLayerDepth * ClipStackWidth]int32
  private var layerDepth int32
  private var currentTargetSlot uint32 = RootTargetSlot
  private var currentOriginX float32
  private var currentOriginY float32
  private var currentPassConstIndex uint32
  private var forceZeroScissor bool

  private var activeRectClipStack []int32 = [ClipStackWidth]int32
  private var clipDepth int32 = 1
  private var currentDrawClipChainId int32
  private var activeExtent SceneExtent2D
  private var frameScaleX float32 = 1.0F
  private var frameScaleY float32 = 1.0F
  private var frameSerial uint64

  private var resolvedTransforms []PrimitiveTransform = [8]PrimitiveTransform
  private var resolvedContentTransforms []PrimitiveTransform = [8]PrimitiveTransform
  private var resolvedScrollOffsets []ScrollTranslation = [8]ScrollTranslation
  private var resolvedTransformSlots []uint32 = [8]uint32
  private var resolvedTransformStamps []uint64 = [8]uint64
  private var transformCacheStamp uint64
  private let scrollSlotMap Dictionary[uint64, uint32] = Dictionary[uint64, uint32](16)
  private let textParamMap Dictionary[MetalTextParamKey, uint32] = Dictionary[MetalTextParamKey, uint32](16)
  private var disposed bool

  internal init(context MetalDeviceContext, targetFormat MtlPixelFormat, cacheTextAtNode bool = true) {
    ctx = context
    format = targetFormat
    texturePool = MetalTexturePool(context)
    text = VulkanTextScene(atlases, VulkanColorGlyphAtlas(nativeBudgetBytes: 32uL * 1024uL * 1024uL, deferOfflineUploads: false))
    text.CacheAtNode = cacheTextAtNode
    compiler.SetTextScene(text)
    compiler.SetImageScene(images)
  }

  internal prop NeedsRedraw bool {
    get -> images.RedrawRequired || text.RedrawRequired || text.ResourceDeferred || compiler.Frame.ShaderPlaybackActive
  }
  internal prop LastFrameVersion uint64 { get -> compiler.LastResult.FrameVersion }
  internal prop LastCompileDamaged bool { get -> compiler.LastCompileDamaged }

  internal func CompileAndEncode(
    commandBuffer nint, targetTexture nint, slot MetalFrameSlot,
    root Node?, portalRoot Node?, background Color,
    width int32, height int32, dpi Vector2, overlay DiagnosticOverlay? = nil
  ) bool {
    if width <= 0 || height <= 0 { return false }
    let scaleX = dpi.X > 0.0F ? dpi.X : 1.0F
    let scaleY = dpi.Y > 0.0F ? dpi.Y : 1.0F
    frameScaleX = scaleX
    frameScaleY = scaleY
    let logicalW = float32(width) / scaleX
    let logicalH = float32(height) / scaleY

    text.BeginCompile(uint64.MaxValue, MathF.Min(scaleX, scaleY))
    let result = compiler.Compile(root, portalRoot, background, logicalW, logicalH, overlay)
    images.CollectDisposed()
    if text.ResourceDeferred { return false }
    if result.HasUnsupported {
      throw NotSupportedException("Unsupported scene node or primitive in Metal renderer")
    }

    let frame = compiler.Frame
    VulkanWindowTarget.ScaleSceneFrame(frame, scaleX, scaleY)
    frameSerial++

    BuildFramePlan(frame, width, height, scaleX, scaleY)
    UploadSlotBuffers(slot)
    texturePool.UploadTextAtlases(atlases, text, frameSerial)
    texturePool.SweepStaleImages(frameSerial)
    EncodeCommandStream(commandBuffer, targetTexture, slot, background, width, height)
    if !text.CacheAtNode { text.ClearEphemeralSegments() }
    return true
  }

  private func BuildFramePlan(frame SceneFrame, width int32, height int32, scaleX float32, scaleY float32) {
    AssemblePathWords(frame)
    scissorEncoder.BeginBuild(frame, uint64(pathWordCount))
    strokeEncoder.Begin(frame.AnalyticPathBandCount, frame.ClipMaskCount)

    primitiveCount = 0
    transformCount = 0
    orderCount = 0
    passConstCount = 0
    textRecordCount = 0
    textParamCount = 0
    effectParamCount = 0
    commands.Clear()
    copyMetas.Clear()
    effectCalls.Clear()
    blurCalls.Clear()
    sampledImages.Clear()
    forceZeroScissor = false
    scrollSlotMap.Clear()
    textParamMap.Clear()
    texturePool.ResetFrameLayers()
    BeginTransformCache(frame.TransformCount)
    AssembleEffectDataBytes(frame)

    for maskIndex in 0 ... frame.ClipMaskCount {
      let mask = frame.ClipMasks[maskIndex]
      if mask.Stroke.Width > 0.0F {
        strokeEncoder.Add(maskIndex, true, mask.Encoding!!, mask.AtlasWordOffset, mask.CurveCount,
          mask.ScaleX, mask.ScaleY, mask.Stroke, ResolveTransform(frame, mask.TransformIndex), scaleX, scaleY)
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
    activeExtent = SceneExtent2D{ Width: uint32(width), Height: uint32(height) }
    activeRectClipStack[0] = -1
    clipDepth = 1
    currentDrawClipChainId = 0

    AppendCommand(CmdBeginTarget, RootTargetSlot, 0u, uint32(width) | (uint32(height) << 16))

    for index in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[index]
      currentDrawClipChainId = reference.ClipChainId
      switch reference.Kind {
        case SceneDrawKind.SolidBox {
          let v = frame.SolidBoxes[reference.Index]
          EmitSolid(v.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, v.Color, v.Opacity, v.TransformIndex, frame, v.SnapToPixels)
        }
        case SceneDrawKind.RoundedBox {
          let v = frame.RoundedBoxes[reference.Index]
          EmitSolid(v.Bounds, v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft,
            v.OpaqueBorderWidth, v.OpaqueBorderHeight, v.Color, v.Opacity, v.TransformIndex, frame, false)
        }
        case SceneDrawKind.Underline {
          let v = frame.Underlines[reference.Index]
          EmitSolid(v.Bounds, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, v.Color, 1.0F, v.TransformIndex, frame, false)
        }
        case SceneDrawKind.PerEdgeBorder { EmitBorder(frame.PerEdgeBorders[reference.Index], frame) }
        case SceneDrawKind.LinearGradient { EmitLinear(frame.LinearGradients[reference.Index], frame) }
        case SceneDrawKind.RadialGradient { EmitRadial(frame.RadialGradients[reference.Index], frame) }
        case SceneDrawKind.Shadow { EmitShadow(frame.Shadows[reference.Index], frame) }
        case SceneDrawKind.AnalyticPathBand { EmitPathBand(frame.AnalyticPathBands[reference.Index], reference.Index, frame) }
        case SceneDrawKind.CachedImage { EmitImage(frame.CachedImages[reference.Index], frame) }
        case SceneDrawKind.RectClipBegin { PushClip(reference.Index) }
        case SceneDrawKind.RectClipEnd { PopClip() }
        case SceneDrawKind.Transform { let _ = ResolveTransform(frame, reference.Index) }
        case SceneDrawKind.CachedTextSegment {
          EmitTextSegment(frame.CachedTextSegments[reference.Index], reference.ClipChainId, frame, scaleX, scaleY)
        }
        case SceneDrawKind.LayerBegin { BeginLayer(frame.Layer(reference.Index), frame, reference.Index) }
        case SceneDrawKind.LayerEnd { EndLayer(frame.Layer(reference.Index), frame) }
        case SceneDrawKind.GeneratorEffect { EmitShaderEffectLayer(frame.Layer(reference.Index), -1, -1, frame, true) }
        case SceneDrawKind.BackdropBlur { EmitBackdropBlur(frame.BackdropBlurs[reference.Index]) }
        default { throw NotSupportedException("Metal draw kind is not supported: ${reference.Kind}") }
      }
    }
    if layerDepth != 0 { throw InvalidOperationException("Metal layer stack is not balanced") }
    if clipDepth != 1 { throw InvalidOperationException("Metal clip stack is not balanced") }

    AssembleStrokeWords()
    let builtScissors = scissorEncoder.FinishBuild(strokeEncoder, scaleX, scaleY, out var builtScissorWords)
    scissorWordCount = Math.Max(4, builtScissorWords)
    if scissorWords.Length < scissorWordCount { scissorWords = [Math.Max(scissorWordCount, scissorWords.Length * 2)]uint32 }
    if builtScissorWords > 0 { Array.Copy(builtScissors, 0, scissorWords, 0, builtScissorWords) }
    if builtScissorWords < scissorWordCount { Array.Clear(scissorWords, builtScissorWords, scissorWordCount - builtScissorWords) }
    scissorEncoder.ClearActiveBuild()
  }

  private func UploadSlotBuffers(slot MetalFrameSlot) {
    if primitiveCount > 0 {
      fixed p *VulkanPrimitiveGpuRecord = primitives { slot.Primitives.UploadBytes(nint(p), uint64(primitiveCount) * 128uL) }
    } else { slot.Primitives.UploadBytes(nint(0), 0uL) }

    if transformCount > 0 {
      fixed p *VulkanTransformGpuRecord = transforms { slot.Transforms.UploadBytes(nint(p), uint64(transformCount) * 32uL) }
    } else { slot.Transforms.UploadBytes(nint(0), 0uL) }

    if orderCount > 0 {
      fixed p *uint32 = orders { slot.Orders.UploadBytes(nint(p), uint64(orderCount) * 4uL) }
    } else { slot.Orders.UploadBytes(nint(0), 0uL) }

    if passConstCount > 0 {
      fixed p *uint8 = passConsts { slot.PassConsts.UploadBytes(nint(p), uint64(passConstCount) * uint64(UniformStride)) }
    } else { slot.PassConsts.UploadBytes(nint(0), 0uL) }

    fixed p *uint32 = scissorWords { slot.Scissors.UploadBytes(nint(p), uint64(scissorWordCount) * 4uL) }
    fixed p *uint32 = pathWords { slot.Paths.UploadBytes(nint(p), uint64(pathWordCount) * 4uL) }
    fixed p *uint32 = strokeWords { slot.Strokes.UploadBytes(nint(p), uint64(strokeWordCount) * 4uL) }

    if textRecordCount > 0 {
      fixed p *HbGpuTextInstanceRecord = textRecords { slot.TextInstances.UploadBytes(nint(p), uint64(textRecordCount) * 128uL) }
    } else { slot.TextInstances.UploadBytes(nint(0), 0uL) }

    if textParamCount > 0 {
      fixed p *uint8 = textParams { slot.TextParams.UploadBytes(nint(p), uint64(textParamCount) * uint64(UniformStride)) }
    } else { slot.TextParams.UploadBytes(nint(0), 0uL) }

    if effectDataCount > 0 {
      fixed p *uint8 = effectData { slot.EffectData.UploadBytes(nint(p), uint64(effectDataCount)) }
    } else { slot.EffectData.UploadBytes(nint(0), 0uL) }

    if effectParamCount > 0 {
      fixed p *uint8 = effectParams { slot.EffectParams.UploadBytes(nint(p), uint64(effectParamCount) * uint64(UniformStride)) }
    } else { slot.EffectParams.UploadBytes(nint(0), 0uL) }
  }

  private func ResolveTargetTexture(targetSlot uint32, rootTexture nint) nint ->
    targetSlot == RootTargetSlot ? rootTexture : texturePool.GetLayer(int32(targetSlot)).Handle

  private func EncodeCommandStream(
    cmdBuf nint, rootTexture nint, slot MetalFrameSlot,
    background Color, rootWidth int32, rootHeight int32
  ) {
    var encoder = nint(0)
    var activeTarget = RootTargetSlot
    var activeW = rootWidth
    var activeH = rootHeight
    var rootCleared = false

    let endRender = () -> {
      if encoder != nint(0) {
        MetalAbi.SendVoid(encoder, MetalSelectors.EndEncoding)
        encoder = nint(0)
      }
    }

    let beginRender = (targetSlot uint32, load bool, w int32, h int32) -> {
      endRender()
      let tex = ResolveTargetTexture(targetSlot, rootTexture)
      let passDesc = MetalAbi.SendPtr(MetalAbi.GetClass("MTLRenderPassDescriptor"), MetalSelectors.RenderPassDescriptor)
      let attachments = MetalAbi.SendPtr(passDesc, MetalSelectors.ColorAttachments)
      let color0 = MetalAbi.SendPtrUInt64(attachments, MetalSelectors.ObjectAtIndexedSubscript, 0uL)
      MetalAbi.SendVoidPtr(color0, MetalSelectors.SetTexture, tex)
      let shouldLoad = load || (targetSlot == RootTargetSlot && rootCleared)
      MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetLoadAction,
        uint64(shouldLoad ? MtlLoadAction.Load : MtlLoadAction.Clear))
      MetalAbi.SendVoidUInt64(color0, MetalSelectors.SetStoreAction, uint64(MtlStoreAction.Store))
      if !shouldLoad {
        if targetSlot == RootTargetSlot {
          rootCleared = true
          let a = float64(background.A) / 255.0
          MetalAbi.SendVoidClearColor(color0, MetalSelectors.SetClearColor, MtlClearColor{
            Red: (float64(background.R) / 255.0) * a,
            Green: (float64(background.G) / 255.0) * a,
            Blue: (float64(background.B) / 255.0) * a,
            Alpha: a,
          })
        } else {
          MetalAbi.SendVoidClearColor(color0, MetalSelectors.SetClearColor, MtlClearColor{})
        }
      }
      encoder = MetalAbi.SendPtrPtr(cmdBuf, MetalSelectors.RenderCommandEncoderWithDescriptor, passDesc)
      activeTarget = targetSlot
      activeW = w
      activeH = h
      if encoder != nint(0) {
        MetalAbi.SendVoidViewport(encoder, MetalSelectors.SetViewport, MtlViewport{
          OriginX: 0.0, OriginY: 0.0, Width: float64(w), Height: float64(h), ZNear: 0.0, ZFar: 1.0,
        })
        MetalAbi.SendVoidScissor(encoder, MetalSelectors.SetScissorRect, MtlScissorRect{
          X: 0uL, Y: 0uL, Width: uint64(w), Height: uint64(h),
        })
      }
    }

    for i in 0 ... commands.Count {
      let cmd = commands[i]
      switch cmd.Op {
        case CmdBeginTarget {
          let w = int32(cmd.C & 0xFFFFu)
          let h = int32(cmd.C >> 16)
          beginRender(cmd.A, cmd.B != 0u, w, h)
        }
        case CmdCopyTexture {
          endRender()
          let meta = copyMetas[int32(cmd.C)]
          let srcTex = ResolveTargetTexture(cmd.A, rootTexture)
          let dstTex = ResolveTargetTexture(cmd.B, rootTexture)
          if meta.ClearFirst {
            let dstLayer = texturePool.GetLayer(int32(cmd.B))
            beginRender(cmd.B, false, dstLayer.Width, dstLayer.Height)
            endRender()
          }
          if meta.Width > 0 && meta.Height > 0 {
            let blit = MetalAbi.SendPtr(cmdBuf, MetalSelectors.BlitCommandEncoder)
            if blit != nint(0) {
              MetalAbi.SendCopyTextureToTexture(blit, MetalSelectors.CopyFromTextureToTexture,
                srcTex, 0uL, 0uL,
                MtlOrigin{ X: uint64(meta.SrcX), Y: uint64(meta.SrcY), Z: 0uL },
                MtlSize{ Width: uint64(meta.Width), Height: uint64(meta.Height), Depth: 1uL },
                dstTex, 0uL, 0uL,
                MtlOrigin{ X: uint64(meta.DstX), Y: uint64(meta.DstY), Z: 0uL })
              MetalAbi.SendVoid(blit, MetalSelectors.EndEncoding)
            }
          }
        }
        case CmdBatchedUiFast, CmdBatchedUi, CmdPathBand, CmdPathStroke {
          if encoder == nint(0) { continue }
          let passIdx = cmd.C & 0xFFFFu
          let sampledKey = cmd.C >> 16
          let pso = ctx.GetBuiltInPipeline(MetalBuiltInPipeline(int32(cmd.Op)), format)
          MetalAbi.SendVoidPtr(encoder, MetalSelectors.SetRenderPipelineState, pso)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.Primitives.Handle, 0uL, 0uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.Transforms.Handle, 0uL, 1uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.Orders.Handle, 0uL, 2uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.PassConsts.Handle, uint64(passIdx) * uint64(UniformStride), 3uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Primitives.Handle, 0uL, 0uL)
          if cmd.Op == CmdBatchedUiFast {
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Scissors.Handle, 0uL, 1uL)
            BindSampled(encoder, sampledKey)
          } else if cmd.Op == CmdBatchedUi {
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Strokes.Handle, 0uL, 1uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Scissors.Handle, 0uL, 2uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Paths.Handle, 0uL, 3uL)
            BindSampled(encoder, sampledKey)
          } else if cmd.Op == CmdPathBand {
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Scissors.Handle, 0uL, 1uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Paths.Handle, 0uL, 2uL)
          } else {
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Scissors.Handle, 0uL, 1uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Paths.Handle, 0uL, 2uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Strokes.Handle, 0uL, 3uL)
          }
          MetalAbi.SendDrawPrimitivesBaseInstance(encoder, MetalSelectors.DrawPrimitivesBaseInstance,
            uint64(MtlPrimitiveType.TriangleStrip), 0uL, 4uL, uint64(cmd.B), uint64(cmd.A))
        }
        case CmdTextFast, CmdText, CmdTextPaint {
          if encoder == nint(0) { continue }
          let atlasSlot = int32(cmd.C & 0xFFFFu)
          let textParamIdx = cmd.C >> 16
          let atlasTex = texturePool.GetTextAtlasHandle(atlasSlot)
          if atlasTex == nint(0) { continue }
          let pso = ctx.GetBuiltInPipeline(MetalBuiltInPipeline(int32(cmd.Op)), format)
          MetalAbi.SendVoidPtr(encoder, MetalSelectors.SetRenderPipelineState, pso)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.TextInstances.Handle, 0uL, 0uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.TextParams.Handle, uint64(textParamIdx) * uint64(UniformStride), 1uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Scissors.Handle, 0uL, 0uL)
          if cmd.Op != CmdTextFast {
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Paths.Handle, 0uL, 1uL)
          }
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentTextureAtIndex, atlasTex, 0uL)
          MetalAbi.SendDrawPrimitivesBaseInstance(encoder, MetalSelectors.DrawPrimitivesBaseInstance,
            uint64(MtlPrimitiveType.Triangle), 0uL, 6uL, uint64(cmd.B), uint64(cmd.A))
        }
        case CmdBlend, CmdBlendReplace {
          if encoder == nint(0) { continue }
          let pso = ctx.GetBuiltInPipeline(
            cmd.Op == CmdBlendReplace ? MetalBuiltInPipeline.BlendReplace : MetalBuiltInPipeline.Blend, format)
          let srcTex = texturePool.GetLayer(int32(cmd.B)).Handle
          let bgTex = texturePool.GetLayer(int32(cmd.C)).Handle
          MetalAbi.SendVoidPtr(encoder, MetalSelectors.SetRenderPipelineState, pso)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.Primitives.Handle, 0uL, 0uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Primitives.Handle, 0uL, 0uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Scissors.Handle, 0uL, 1uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Paths.Handle, 0uL, 2uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentTextureAtIndex, srcTex, 0uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentSamplerStateAtIndex, ctx.LinearSampler, 0uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentTextureAtIndex, bgTex, 1uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentSamplerStateAtIndex, ctx.LinearSampler, 1uL)
          MetalAbi.SendDrawPrimitivesBaseInstance(encoder, MetalSelectors.DrawPrimitivesBaseInstance,
            uint64(MtlPrimitiveType.TriangleStrip), 0uL, 4uL, 1uL, uint64(cmd.A))
        }
        case CmdShaderEffect {
          if encoder == nint(0) { continue }
          let call = effectCalls[int32(cmd.B)]
          let srcTex = call.SourceSlot >= 0 ? texturePool.GetLayer(call.SourceSlot).Handle : ctx.FallbackTransparentTexture
          let bgTex = call.BackdropSlot >= 0 ? texturePool.GetLayer(call.BackdropSlot).Handle : ctx.FallbackTransparentTexture
          MetalAbi.SendVoidPtr(encoder, MetalSelectors.SetRenderPipelineState, call.Pipeline)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.Primitives.Handle, 0uL, 0uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.EffectData.Handle, 0uL, 0uL)
          MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.EffectParams.Handle, uint64(call.ParamIndex) * uint64(UniformStride), 1uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentTextureAtIndex, srcTex, 0uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentSamplerStateAtIndex, ctx.LinearSampler, 0uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentTextureAtIndex, bgTex, 1uL)
          MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentSamplerStateAtIndex, ctx.LinearSampler, 1uL)
          MetalAbi.SendDrawPrimitivesBaseInstance(encoder, MetalSelectors.DrawPrimitivesBaseInstance,
            uint64(MtlPrimitiveType.TriangleStrip), 0uL, 4uL, 1uL, uint64(cmd.A))
        }
        case CmdBackdropBlur {
          let blur = blurCalls[int32(cmd.A)]
          endRender()
          let pyramid = texturePool.EnsureMipPyramid(blur.TargetWidth, blur.TargetHeight, blur.MipLevels, format)
          let srcTex = ResolveTargetTexture(blur.SourceTarget, rootTexture)
          let blit = MetalAbi.SendPtr(cmdBuf, MetalSelectors.BlitCommandEncoder)
          if blit != nint(0) {
            MetalAbi.SendCopyTextureToTexture(blit, MetalSelectors.CopyFromTextureToTexture,
              srcTex, 0uL, 0uL,
              MtlOrigin{ X: 0uL, Y: 0uL, Z: 0uL },
              MtlSize{ Width: uint64(blur.TargetWidth), Height: uint64(blur.TargetHeight), Depth: 1uL },
              pyramid.Handle, 0uL, 0uL, MtlOrigin{ X: 0uL, Y: 0uL, Z: 0uL })
            MetalAbi.SendVoid(blit, MetalSelectors.EndEncoding)
          }
          if blur.MipLevels > 1 {
            let computePso = ctx.GetBackdropMipComputePipeline()
            let comp = MetalAbi.SendPtr(cmdBuf, MetalSelectors.ComputeCommandEncoder)
            if comp != nint(0) {
              MetalAbi.SendVoidPtr(comp, MetalSelectors.SetComputePipelineState, computePso)
              MetalAbi.SendVoidPtrUInt64(comp, MetalSelectors.SetSamplerStateAtIndex, ctx.LinearSampler, 0uL)
              var srcW = pyramid.Width
              var srcH = pyramid.Height
              var srcContentW = blur.TargetWidth
              var srcContentH = blur.TargetHeight
              for level in 1 ... blur.MipLevels {
                let dstW = Math.Max(1, srcW / 2)
                let dstH = Math.Max(1, srcH / 2)
                var mipPc = MetalBackdropMipPushConstants{
                  DstWidth: uint32(dstW), DstHeight: uint32(dstH),
                  InvSrcWidth: 1.0F / float32(srcW), InvSrcHeight: 1.0F / float32(srcH),
                  SrcMaxU: (float32(srcContentW) - 0.5F) / float32(srcW),
                  SrcMaxV: (float32(srcContentH) - 0.5F) / float32(srcH),
                }
                MetalAbi.SendVoidBytesUInt64UInt64(comp, MetalSelectors.SetBytesLengthAtIndex, nint(&mipPc), 24uL, 0uL)
                MetalAbi.SendVoidPtrUInt64(comp, MetalSelectors.SetTextureAtIndex, pyramid.LevelViews[level - 1], 0uL)
                MetalAbi.SendVoidPtrUInt64(comp, MetalSelectors.SetTextureAtIndex, pyramid.LevelViews[level], 1uL)
                MetalAbi.SendDispatchThreadgroups(comp, MetalSelectors.DispatchThreadgroups,
                  MtlSize{ Width: uint64((dstW + 7) / 8), Height: uint64((dstH + 7) / 8), Depth: 1uL },
                  MtlSize{ Width: 8uL, Height: 8uL, Depth: 1uL })
                srcW = dstW
                srcH = dstH
                srcContentW = Math.Max(1, (srcContentW + 1) / 2)
                srcContentH = Math.Max(1, (srcContentH + 1) / 2)
              }
              MetalAbi.SendVoid(comp, MetalSelectors.EndEncoding)
            }
          }
          beginRender(activeTarget, true, activeW, activeH)
          if encoder != nint(0) {
            let pso = ctx.GetBuiltInPipeline(MetalBuiltInPipeline.BackdropBlur, format)
            let pw = float32(pyramid.Width)
            let ph = float32(pyramid.Height)
            let cw = float32(blur.TargetWidth)
            let ch = float32(blur.TargetHeight)
            var blurPc = BackdropBlurPushConstants{
              grabRect_x: 0.0F, grabRect_y: 0.0F,
              grabRect_z: cw / (pw * cw), grabRect_w: ch / (ph * ch),
              pyramidScale_x: cw / pw, pyramidScale_y: ch / ph,
              pyramidScale_z: 1.0F / pw, pyramidScale_w: 1.0F / ph,
            }
            MetalAbi.SendVoidPtr(encoder, MetalSelectors.SetRenderPipelineState, pso)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetVertexBufferOffsetAtIndex, slot.Primitives.Handle, 0uL, 0uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Primitives.Handle, 0uL, 0uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Scissors.Handle, 0uL, 1uL)
            MetalAbi.SendVoidPtrUInt64UInt64(encoder, MetalSelectors.SetFragmentBufferOffsetAtIndex, slot.Paths.Handle, 0uL, 2uL)
            MetalAbi.SendVoidBytesUInt64UInt64(encoder, MetalSelectors.SetFragmentBytesLengthAtIndex, nint(&blurPc), 32uL, 3uL)
            MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentTextureAtIndex, pyramid.Handle, 0uL)
            MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentSamplerStateAtIndex, ctx.MipLinearSampler, 0uL)
            MetalAbi.SendDrawPrimitivesBaseInstance(encoder, MetalSelectors.DrawPrimitivesBaseInstance,
              uint64(MtlPrimitiveType.TriangleStrip), 0uL, 4uL, 1uL, uint64(blur.PrimSlot))
          }
        }
        default { }
      }
    }
    endRender()
  }

  private func BindSampled(encoder nint, sampledKey uint32) {
    var tex = ctx.FallbackWhiteTexture
    var samp = ctx.LinearSampler
    if sampledKey != 0u {
      if (sampledKey & 0x8000u) != 0u {
        tex = texturePool.GetLayer(int32(sampledKey & 0x7FFFu)).Handle
      } else {
        let imgIdx = int32((sampledKey >> 1) - 1u)
        if imgIdx >= 0 && imgIdx < sampledImages.Count { tex = sampledImages[imgIdx] }
        if (sampledKey & 1u) != 0u { samp = ctx.NearestSampler }
      }
    }
    MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentTextureAtIndex, tex, 0uL)
    MetalAbi.SendVoidPtrUInt64(encoder, MetalSelectors.SetFragmentSamplerStateAtIndex, samp, 0uL)
  }

  private func AssemblePathWords(frame SceneFrame) {
    pathWordCount = frame.PathWordCount > 0u ? int32(frame.PathWordCount) : 4
    if pathWords.Length < pathWordCount { pathWords = [Math.Max(pathWordCount, pathWords.Length * 2)]uint32 }
    if frame.PathWordCount > 0u {
      var cursor = 0
      for i in 0 ... frame.PathCount {
        let enc = frame.PathEncodings[i] ?? throw InvalidOperationException("Metal path encoding is missing")
        Array.Copy(enc.Words, 0, pathWords, cursor, enc.WordCount)
        cursor += enc.WordCount
      }
    } else {
      Array.Clear(pathWords, 0, 4)
    }
  }

  private func AssembleStrokeWords() {
    let built = strokeEncoder.FinishWords(uint64(Int32.MaxValue) * 4uL, out var words)
    strokeWordCount = Math.Max(4, words)
    if strokeWords.Length < strokeWordCount { strokeWords = [Math.Max(strokeWordCount, strokeWords.Length * 2)]uint32 }
    if words > 0 { Array.Copy(built, 0, strokeWords, 0, words) }
    if words < strokeWordCount { Array.Clear(strokeWords, words, strokeWordCount - words) }
  }

  private func AssembleEffectDataBytes(frame SceneFrame) {
    let byteCount = frame.ShaderEffectDataByteCount
    let padded = Math.Max(16, (byteCount + 3) & ~3)
    if effectData.Length < padded { effectData = [Math.Max(padded, effectData.Length * 2)]uint8 }
    if byteCount > 0 { Array.Copy(frame.ShaderEffectDataBytes, 0, effectData, 0, byteCount) }
    if padded > byteCount { Array.Clear(effectData, byteCount, padded - byteCount) }
    effectDataCount = padded
  }

  private func EmitSolid(
    bounds ConservativeBounds,
    rTL float32, rTR float32, rBR float32, rBL float32,
    opaqueBW float32, opaqueBH float32,
    color uint32, opacity float32, transformIndex int32, frame SceneFrame, snapToPixels bool
  ) {
    let contentTransform = ResolveContentTransform(frame, transformIndex)
    let scroll = ResolveScrollOffset(frame, transformIndex)
    var transformSlot = ResolveTransformSlot(frame, transformIndex)
    var transform = contentTransform
    var solidBounds = bounds
    if snapToPixels && transform.B == 0.0F && transform.C == 0.0F {
      let fractional = scroll.X != MathF.Truncate(scroll.X) || scroll.Y != MathF.Truncate(scroll.Y)
      let st = fractional ? ResolveTransform(frame, transformIndex) : contentTransform
      let x0 = MathF.Round(st.A * bounds.X + st.TX)
      let x1 = MathF.Round(st.A * bounds.Right + st.TX)
      let y0 = MathF.Round(st.D * bounds.Y + st.TY)
      let y1 = MathF.Round(st.D * bounds.Bottom + st.TY)
      solidBounds = ConservativeBounds{
        X: MathF.Min(x0, x1), Y: MathF.Min(y0, y1),
        Width: MathF.Abs(x1 - x0), Height: MathF.Abs(y1 - y0),
      }
      transform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      if fractional { transformSlot = 0u }
    }
    if solidBounds.IsEmpty { return }
    var push = SceneGpuPacking.PackSolid(solidBounds, rTL, rTR, rBR, rBL, opaqueBW, opaqueBH,
      color, opacity, transform, transformSlot)
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push, 0u)
  }

  private func EmitBorder(v PerEdgeBorderRecord, frame SceneFrame) {
    let b = v.Bounds
    if b.IsEmpty { return }
    let ct = ResolveContentTransform(frame, v.TransformIndex)
    let slot = ResolveTransformSlot(frame, v.TransformIndex)
    let tw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.TopWidth), 0.0F, b.Height)
    let bw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.BottomWidth), 0.0F, MathF.Max(b.Height - tw, 0.0F))
    let rw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.RightWidth), 0.0F, b.Width)
    let lw = Math.Clamp(SceneGpuPacking.SnapBorderWidth(v.LeftWidth), 0.0F, MathF.Max(b.Width - rw, 0.0F))
    let rounded = v.RadiusTopLeft > 0.0F || v.RadiusTopRight > 0.0F
      || v.RadiusBottomRight > 0.0F || v.RadiusBottomLeft > 0.0F
    let rotated = ct.B != 0.0F || ct.C != 0.0F
    if v.Style != uint32(int32(BorderStyle.Solid)) || rounded {
      var push = SceneGpuPacking.PackBorder(v, tw, rw, bw, lw, ct, slot, rounded, rotated)
      if v.Style == uint32(int32(BorderStyle.Solid)) {
        let pipe = SelectBatchedUiPipeline()
        if !rotated {
          let ex = MathF.Max(2.0F, 2.0F / MathF.Max(MathF.Abs(ct.A), 0.25F))
          let ey = MathF.Max(2.0F, 2.0F / MathF.Max(MathF.Abs(ct.D), 0.25F))
          let tb = MathF.Max(MathF.Max(v.RadiusTopLeft, v.RadiusTopRight), tw) + ey
          let bb = MathF.Max(MathF.Max(v.RadiusBottomLeft, v.RadiusBottomRight), bw) + ey
          let lb = MathF.Max(MathF.Max(v.RadiusTopLeft, v.RadiusBottomLeft), lw) + ex
          let rb = MathF.Max(MathF.Max(v.RadiusTopRight, v.RadiusBottomRight), rw) + ex
          if tb + bb < b.Height - 16.0F && lb + rb < b.Width - 16.0F {
            let pu = 1.0F / b.Width
            let pv = 1.0F / b.Height
            DrawBorderBand(pipe, ref push, -pu, -pv, 1.0F + pu, tb / b.Height)
            DrawBorderBand(pipe, ref push, -pu, 1.0F - bb / b.Height, 1.0F + pu, 1.0F + pv)
            DrawBorderBand(pipe, ref push, -pu, tb / b.Height, lb / b.Width, 1.0F - bb / b.Height)
            DrawBorderBand(pipe, ref push, 1.0F - rb / b.Width, tb / b.Height, 1.0F + pu, 1.0F - bb / b.Height)
            return
          }
        }
        DrawBorderBand(pipe, ref push, 0.0F, 0.0F, 0.0F, 0.0F)
        return
      }
      DrawBorderBand(CmdBatchedUi, ref push, 0.0F, b.Width, b.Width + b.Height, b.Width * 2.0F + b.Height)
      return
    }
    let ih = MathF.Max(b.Height - tw - bw, 0.0F)
    if tw > 0.0F { EmitSolidBox(b.X, b.Y, b.Width, tw, v.TopColor, ct, slot) }
    if rw > 0.0F && ih > 0.0F { EmitSolidBox(b.X + b.Width - rw, b.Y + tw, rw, ih, v.RightColor, ct, slot) }
    if bw > 0.0F { EmitSolidBox(b.X, b.Y + b.Height - bw, b.Width, bw, v.BottomColor, ct, slot) }
    if lw > 0.0F && ih > 0.0F { EmitSolidBox(b.X, b.Y + tw, lw, ih, v.LeftColor, ct, slot) }
  }

  private func EmitSolidBox(x float32, y float32, w float32, h float32, color uint32, ct PrimitiveTransform, slot uint32) {
    var push = SceneGpuPacking.PackSolid(ConservativeBounds{ X: x, Y: y, Width: w, Height: h },
      0.0F, 0.0F, 0.0F, 0.0F, 0.0F, 0.0F, color, 1.0F, ct, slot)
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push, 0u)
  }

  private func DrawBorderBand(pipe uint32, ref push VulkanPrimitiveGpuRecord, x float32, y float32, z float32, w float32) {
    push.params_x = x
    push.params_y = y
    push.params_z = z
    push.params_w = w
    EmitBatchedRecord(pipe, ref push, 0u)
  }

  private func EmitLinear(v LinearGradientRecord, frame SceneFrame) {
    let w = MathF.Max(v.Bounds.Width, 0.0001F)
    let h = MathF.Max(v.Bounds.Height, 0.0001F)
    EmitGradient(v.Bounds, v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft,
      (v.StartX - v.Bounds.X) / w, (v.StartY - v.Bounds.Y) / h,
      (v.EndX - v.Bounds.X) / w, (v.EndY - v.Bounds.Y) / h,
      v.StopStart, v.StopCount, v.Opacity, v.TransformIndex, VulkanShaderAbi.GooUiKindLinearGradient, frame)
  }

  private func EmitRadial(v RadialGradientRecord, frame SceneFrame) {
    let w = MathF.Max(v.Bounds.Width, 0.0001F)
    let h = MathF.Max(v.Bounds.Height, 0.0001F)
    EmitGradient(v.Bounds, v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft,
      (v.CenterX - v.Bounds.X) / w, (v.CenterY - v.Bounds.Y) / h,
      MathF.Max(v.RadiusX / w, 0.0001F), MathF.Max(v.RadiusY / h, 0.0001F),
      v.StopStart, v.StopCount, v.Opacity, v.TransformIndex, VulkanShaderAbi.GooUiKindRadialGradient, frame)
  }

  private func EmitGradient(
    bounds ConservativeBounds, rTL float32, rTR float32, rBR float32, rBL float32,
    p0 float32, p1 float32, p2 float32, p3 float32,
    stopStart int32, stopCount int32, opacity float32, transformIndex int32, kind uint32, frame SceneFrame
  ) {
    if bounds.IsEmpty { return }
    let ct = ResolveContentTransform(frame, transformIndex)
    let slot = ResolveTransformSlot(frame, transformIndex)
    var push = SceneGpuPacking.PackGradient(bounds, rTL, rTR, rBR, rBL, p0, p1, p2, p3,
      frame, stopStart, stopCount, opacity, ct, slot, kind)
    push.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true))
    let primarySlot = uint32(primitiveCount)
    if stopCount > 4 { push.packedColorsExtra_w = primarySlot + 1u }
    AppendPrimitive(ref push)
    if stopCount > 4 {
      var off = 0
      while off < stopCount {
        let count = Math.Min(4, stopCount - off)
        var group = VulkanPrimitiveGpuRecord{}
        SceneGpuPacking.FillGradientStops(ref group, frame, stopStart + off, count, opacity)
        AppendPrimitive(ref group)
        off += count
      }
    }
    let orderIdx = AppendOrder(primarySlot)
    AppendDraw(SelectBatchedUiPipeline(), orderIdx, 1u, PackBatchedAux(0u))
  }

  private func EmitShadow(v ShadowRecord, frame SceneFrame) {
    let ct = ResolveContentTransform(frame, v.TransformIndex)
    let slot = ResolveTransformSlot(frame, v.TransformIndex)
    if !SceneGpuPacking.TryPackShadowBase(v, ct, slot, out var push) { return }
    if v.MaskIndex >= 0 {
      let mask = frame.ClipMasks[v.MaskIndex]
      if mask.Stroke.Width > 0.0F && !mask.IsAnalytic {
        let (ix, iy) = SceneGpuPacking.StrokeSampleInflation(
          ResolveTransform(frame, mask.TransformIndex), mask.ScaleX, mask.ScaleY, mask.Stroke, true,
          frameScaleX, frameScaleY)
        push.stopPositions_z = ix
        push.stopPositions_w = iy
      }
      push.packedColorsExtra_y = (scissorEncoder.MaskRecordIndex(v.MaskIndex) << 1) | 1u
    }
    EmitBatchedRecord(CmdBatchedUi, ref push, 0u)
  }

  private func EmitPathBand(v AnalyticPathBandRecord, index int32, frame SceneFrame) {
    if v.Bounds.IsEmpty { return }
    let enc = v.Encoding ?? throw ArgumentException("Metal analytic path encoding is missing")
    let stroke = v.Stroke.Width > 0.0F
    if stroke {
      strokeEncoder.Add(index, false, enc, v.AtlasWordOffset, v.CurveCount,
        v.ScaleX, v.ScaleY, v.Stroke, ResolveTransform(frame, v.TransformIndex), frameScaleX, frameScaleY)
    }
    let ct = ResolveContentTransform(frame, v.TransformIndex)
    let slot = ResolveTransformSlot(frame, v.TransformIndex)
    var rec = SceneGpuPacking.PackPathBand(v, enc, ct, slot, stroke,
      stroke ? strokeEncoder.StyleOffset(index, false) : 0u, frameScaleX, frameScaleY)
    EmitBatchedRecord(stroke ? CmdPathStroke : CmdPathBand, ref rec, 0u)
  }

  private func EmitImage(v CachedImageRefRecord, frame SceneFrame) {
    if v.Bounds.IsEmpty || v.Opacity <= 0.0F { return }
    guard let img = images.Lookup(v.ImageId) ?? text.LookupBitmap(v.ImageId) else { return }
    let tex = texturePool.ResolveImageTexture(v.ImageId, img, text, frameSerial)
    let imgSlot = sampledImages.Count
    sampledImages.Add(tex)
    let ct = ResolveContentTransform(frame, v.TransformIndex)
    let slot = ResolveTransformSlot(frame, v.TransformIndex)
    var push = VulkanPrimitiveGpuRecord{
      radii_x: v.Opacity, radii_y: 1.0F,
      params_x: v.SourceX, params_y: v.SourceY, params_z: v.SourceWidth, params_w: v.SourceHeight,
      stopPositions_x: 1.0F, stopPositions_y: 1.0F,
    }
    SceneGpuPacking.FillContentTransform(ref push, v.Bounds, ct, slot)
    push.transform1_w = SceneGpuPacking.PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
    let sampledKey = (uint32(imgSlot + 1) << 1) | (v.Sampling == 0u ? 1u : 0u)
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push, sampledKey)
  }

  private func EmitTextSegment(
    cached CachedTextSegmentRefRecord, clipChainId int32, frame SceneFrame, scaleX float32, scaleY float32
  ) {
    let seg = cached.Segment ?? throw InvalidOperationException("Missing text segment")
    if cached.Bounds.IsEmpty { return }
    let rectScissor = ActiveScissorChainId(false)
    let resolvedClip = layerDepth > 0 && clipChainId > 0
      ? scissorEncoder.ResolveChainId(-1, clipChainId, currentOriginX, currentOriginY, activeExtent, activeExtent)
      : uint32(clipChainId)
    let scroll = ResolveScrollOffset(frame, cached.TransformIndex)
    let textParamIdx = ResolveTextParamIndex(scroll.PixelX, scroll.PixelY, rectScissor, scaleX, scaleY)
    let hasPath = (resolvedClip > 0u && scissorEncoder.ChainHasPathBand(resolvedClip))
      || scissorEncoder.ChainHasPathBand(rectScissor)
    let canFast = seg.EffectMode == 0u && !hasPath
    for runIndex in 0 ... seg.RunCount {
      let run = seg.Runs[runIndex]
      let pipe = if run.PipelineKind != 0u { CmdTextPaint }
        else if canFast && seg.Records[run.FirstInstance].glyphInput_y == 0u { CmdTextFast }
        else { CmdText }
      let atlasIndex = atlases.FindIndex(run.AtlasId)
      let firstInstance = uint32(textRecordCount)
      EnsureTextRecordCapacity(textRecordCount + run.InstanceCount)
      for glyphIndex in run.FirstInstance ... (run.FirstInstance + run.InstanceCount) {
        var rec = seg.Records[glyphIndex]
        rec.glyphInput_z = resolvedClip
        textRecords[textRecordCount] = rec
        textRecordCount++
      }
      let aux = (uint32(atlasIndex) & 0xFFFFu) | (textParamIdx << 16)
      AppendDraw(pipe, firstInstance, uint32(run.InstanceCount), aux)
    }
  }

  private func ResolveTextParamIndex(
    scrollPixelX float32, scrollPixelY float32, rectScissor uint32, scaleX float32, scaleY float32
  ) uint32 {
    let key = MetalTextParamKey(
      uint32(BitConverter.SingleToInt32Bits(currentOriginX)),
      uint32(BitConverter.SingleToInt32Bits(currentOriginY)),
      uint32(BitConverter.SingleToInt32Bits(scrollPixelX)),
      uint32(BitConverter.SingleToInt32Bits(scrollPixelY)),
      rectScissor, int32(activeExtent.Width), int32(activeExtent.Height))
    if textParamMap.TryGetValue(key, out var existing) { return existing }
    let idx = uint32(textParamCount)
    EnsureByteCapacity(ref textParams, (textParamCount + 1) * UniformStride)
    fixed ptr *uint8 = textParams {
      let dst = *HbGpuTextFrameConstants(ptr + textParamCount * UniformStride)
      dst[0] = HbGpuTextFrameConstants{
        viewport_x: float32(activeExtent.Width), viewport_y: float32(activeExtent.Height),
        viewport_z: scaleX, viewport_w: scaleY,
        origin_x: currentOriginX, origin_y: currentOriginY,
        origin_z: -scrollPixelX, origin_w: -scrollPixelY, scissor_x: rectScissor,
      }
    }
    textParamCount++
    textParamMap[key] = idx
    return idx
  }

  private func EmitBackdropBlur(v BackdropBlurRecord) {
    if v.Bounds.IsEmpty { return }
    let sx = v.Sigma * frameScaleX
    let sy = v.Sigma * frameScaleY
    let maxMip = Math.Clamp(int32(MathF.Floor(MathF.Log2(MathF.Max(1.0F, MathF.Max(sx, sy))))) + 1, 1, 7)
    let w = float32(activeExtent.Width)
    let h = float32(activeExtent.Height)
    var prim = VulkanPrimitiveGpuRecord{
      rect_x: 0.0F, rect_y: 0.0F, rect_z: v.Bounds.Width, rect_w: v.Bounds.Height,
      transform0_x: 2.0F / w, transform0_y: 0.0F,
      transform0_z: 2.0F * (v.Bounds.X - currentOriginX) / w - 1.0F,
      transform0_w: BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true)),
      transform1_x: 0.0F, transform1_y: 2.0F / h,
      transform1_z: 2.0F * (v.Bounds.Y - currentOriginY) / h - 1.0F,
      transform1_w: 0.0F,
      radii_x: v.Opacity, radii_y: sx, radii_z: sy, radii_w: float32(maxMip),
      stopPositions_x: 1.0F, stopPositions_y: 1.0F,
      stopPositions_z: v.Bounds.X - currentOriginX, stopPositions_w: v.Bounds.Y - currentOriginY,
    }
    let primSlot = uint32(primitiveCount)
    AppendPrimitive(ref prim)
    let callIdx = uint32(blurCalls.Count)
    blurCalls.Add(MetalBackdropBlurCall{
      PrimSlot: primSlot, SourceTarget: currentTargetSlot,
      TargetWidth: int32(activeExtent.Width), TargetHeight: int32(activeExtent.Height),
      MipLevels: maxMip + 1,
    })
    AppendCommand(CmdBackdropBlur, callIdx, 0u, 0u)
  }

  private func EmitBackdropCopy(rec LayerRecord, dstSlot int32) {
    var srcX = int32(MathF.Floor(rec.OriginX - currentOriginX))
    var srcY = int32(MathF.Floor(rec.OriginY - currentOriginY))
    var dstX = 0
    var dstY = 0
    var w = int32(rec.ExtentWidth)
    var h = int32(rec.ExtentHeight)
    if srcX < 0 {
      dstX = -srcX
      w += srcX
      srcX = 0
    }
    if srcY < 0 {
      dstY = -srcY
      h += srcY
      srcY = 0
    }
    w = Math.Max(0, Math.Min(w, int32(activeExtent.Width) - srcX))
    h = Math.Max(0, Math.Min(h, int32(activeExtent.Height) - srcY))
    let clearFirst = dstX != 0 || dstY != 0 || w != int32(rec.ExtentWidth) || h != int32(rec.ExtentHeight)
    let metaIdx = uint32(copyMetas.Count)
    copyMetas.Add(MetalCopyMeta{ SrcX: srcX, SrcY: srcY, DstX: dstX, DstY: dstY, Width: w, Height: h, ClearFirst: clearFirst })
    AppendCommand(CmdCopyTexture, currentTargetSlot, uint32(dstSlot), metaIdx)
  }

  private func BeginLayer(rec LayerRecord, frame SceneFrame, layerIndex int32) {
    if layerDepth >= MaxLayerDepth { throw InvalidOperationException("Metal layer stack depth exceeded") }
    let isEffect = rec.EffectIndex >= 0
    let borrows = (rec.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) != 0u
    let preserves = (rec.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u
    let samplesBg = isEffect && (rec.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u
    let needsBg = preserves || rec.BlendMode != 0u || samplesBg
    let targetSlot = texturePool.AcquireLayer(int32(rec.ExtentWidth), int32(rec.ExtentHeight), format, isEffect)
    var borrowed = false
    var bgSlot = -1
    if needsBg {
      if borrows && layerDepth > 0 && layerStates[layerDepth - 1].BackdropSlot >= 0 {
        let parentBg = layerStates[layerDepth - 1].BackdropSlot
        let parentTex = texturePool.GetLayer(parentBg)
        if !isEffect || (parentTex.Width == int32(rec.ExtentWidth) && parentTex.Height == int32(rec.ExtentHeight)) {
          bgSlot = parentBg
          borrowed = true
        } else {
          bgSlot = texturePool.AcquireLayer(int32(rec.ExtentWidth), int32(rec.ExtentHeight), format, true)
          let metaIdx = uint32(copyMetas.Count)
          copyMetas.Add(MetalCopyMeta{ Width: int32(rec.ExtentWidth), Height: int32(rec.ExtentHeight) })
          AppendCommand(CmdCopyTexture, uint32(parentBg), uint32(bgSlot), metaIdx)
        }
      } else {
        bgSlot = texturePool.AcquireLayer(int32(rec.ExtentWidth), int32(rec.ExtentHeight), format, isEffect)
        EmitBackdropCopy(rec, bgSlot)
      }
      if samplesBg {
        let blurred = BlurBackdrop(rec, frame, bgSlot, borrowed)
        if blurred != bgSlot {
          bgSlot = blurred
          borrowed = false
        }
      }
      if preserves { EmitBackdropCopy(rec, targetSlot) }
    }
    let canonical = frame.Layers[layerIndex]
    let cOx = canonical.ReferenceIndex >= 0 ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginX : canonical.OriginX
    let cOy = canonical.ReferenceIndex >= 0 ? frame.LayerCoverage[canonical.ReferenceIndex].CaptureOriginY : canonical.OriginY
    let snapOff = layerDepth * ClipStackWidth
    Array.Copy(activeRectClipStack, 0, layerClipSnapshots, snapOff, clipDepth)
    layerStates[layerDepth] = MetalLayerState{
      Record: rec, TargetSlot: targetSlot, BackdropSlot: bgSlot,
      ParentTargetSlot: currentTargetSlot, ParentOriginX: currentOriginX, ParentOriginY: currentOriginY,
      ParentExtent: activeExtent, ParentPassConstIndex: currentPassConstIndex,
      ParentClipDepth: clipDepth, ClipSnapshotOffset: snapOff,
      NeedsBackdrop: needsBg, PreservesBackdrop: preserves, BorrowedBackdrop: borrowed,
    }
    layerDepth++
    currentTargetSlot = uint32(targetSlot)
    currentOriginX = rec.OriginX
    currentOriginY = rec.OriginY
    activeExtent = SceneExtent2D{ Width: rec.ExtentWidth, Height: rec.ExtentHeight }
    currentPassConstIndex = AppendPassConstants(BatchedPrimitivePassConstants{
      targetTransform_x: rec.OriginX, targetTransform_y: rec.OriginY,
      targetTransform_z: 2.0F / float32(rec.ExtentWidth), targetTransform_w: 2.0F / float32(rec.ExtentHeight),
      ditherOffset_x: rec.OriginX - cOx, ditherOffset_y: rec.OriginY - cOy,
    })
    AppendCommand(CmdBeginTarget, uint32(targetSlot), preserves ? 1u : 0u, rec.ExtentWidth | (rec.ExtentHeight << 16))
  }

  private func EndLayer(rec LayerRecord, frame SceneFrame) {
    if layerDepth <= 0 { throw InvalidOperationException("Metal layer stack underflow") }
    layerDepth--
    let st = layerStates[layerDepth]
    currentTargetSlot = st.ParentTargetSlot
    currentOriginX = st.ParentOriginX
    currentOriginY = st.ParentOriginY
    activeExtent = st.ParentExtent
    currentPassConstIndex = st.ParentPassConstIndex
    clipDepth = st.ParentClipDepth
    Array.Copy(layerClipSnapshots, st.ClipSnapshotOffset, activeRectClipStack, 0, clipDepth)
    AppendCommand(CmdBeginTarget, currentTargetSlot, 1u, activeExtent.Width | (activeExtent.Height << 16))
    if !st.Record.Bounds.IsEmpty {
      if st.Record.EffectIndex >= 0 {
        EmitShaderEffectLayer(st.Record, st.TargetSlot, st.BackdropSlot, frame, false)
      } else if st.NeedsBackdrop {
        EmitBlendLayer(st.Record, st.TargetSlot, st.BackdropSlot, st.PreservesBackdrop)
      } else {
        EmitSampledLayer(st.Record, st.TargetSlot)
      }
    }
    texturePool.ReleaseLayer(st.TargetSlot)
    if st.BackdropSlot >= 0 && !st.BorrowedBackdrop { texturePool.ReleaseLayer(st.BackdropSlot) }
  }

  private func EmitShaderEffectLayer(v LayerRecord, targetSlot int32, bgSlot int32, frame SceneFrame, generator bool) {
    let eff = frame.ShaderEffects[v.EffectIndex]
    var refB = frame.LayerCoverage[v.ReferenceIndex].Bounds
    let sc = ResolveScrollOffset(frame, v.TransformIndex)
    refB.X -= sc.X
    refB.Y -= sc.Y
    EmitShaderEffect(v, targetSlot, bgSlot, eff, refB, generator)
  }

  private func EmitShaderEffect(
    v LayerRecord, targetSlot int32, bgSlot int32, eff ShaderEffectRecord, refB ConservativeBounds, generator bool
  ) {
    let shader = eff.Program ?? throw InvalidOperationException("Metal shader effect program is unavailable")
    if !forceZeroScissor && ActiveScissorChainId(true) != 0u {
      EmitClippedShaderEffect(v, targetSlot, bgSlot, eff, refB, generator, shader.Program)
      return
    }
    let pso = ctx.GetShaderEffectPipeline(shader.Program, format)
    let w = float32(activeExtent.Width)
    let h = float32(activeExtent.Height)
    let tw = float32(v.ExtentWidth)
    let th = float32(v.ExtentHeight)
    var prim = VulkanPrimitiveGpuRecord{
      rect_x: v.Bounds.X, rect_y: v.Bounds.Y, rect_z: v.Bounds.Width, rect_w: v.Bounds.Height,
      transform0_x: 2.0F / w, transform0_y: 0.0F, transform0_z: 2.0F * (-currentOriginX) / w - 1.0F, transform0_w: 0.0F,
      transform1_x: 0.0F, transform1_y: 2.0F / h, transform1_z: 2.0F * (-currentOriginY) / h - 1.0F, transform1_w: 0.0F,
      radii_x: v.Opacity, radii_y: v.Bounds.Height / refB.Height,
      params_x: (refB.X - v.OriginX) / tw, params_y: (refB.Y - v.OriginY) / th,
      params_z: refB.Width / tw, params_w: refB.Height / th,
      stopPositions_x: eff.ElapsedSeconds,
      stopPositions_y: (v.Bounds.X - refB.X) / refB.Width,
      stopPositions_z: (v.Bounds.Y - refB.Y) / refB.Height,
      stopPositions_w: v.Bounds.Width / refB.Width,
      packedColorsExtra_w: eff.DataWordOffset,
    }
    let paramIdx = AppendEffectParams(eff)
    let callIdx = uint32(effectCalls.Count)
    effectCalls.Add(MetalEffectCall{
      Pipeline: pso,
      SourceSlot: generator ? -1 : targetSlot,
      BackdropSlot: generator ? -1 : (bgSlot >= 0 ? bgSlot : targetSlot),
      ParamIndex: paramIdx,
    })
    let primSlot = uint32(primitiveCount)
    AppendPrimitive(ref prim)
    AppendCommand(CmdShaderEffect, primSlot, callIdx, 0u)
  }

  private func EmitClippedShaderEffect(
    v LayerRecord, targetSlot int32, bgSlot int32, eff ShaderEffectRecord,
    refB ConservativeBounds, generator bool, prog ShaderProgram
  ) {
    let savedTarget = currentTargetSlot
    let savedOx = currentOriginX
    let savedOy = currentOriginY
    let savedExt = activeExtent
    let savedZero = forceZeroScissor
    let scratch = texturePool.AcquireLayer(int32(v.ExtentWidth), int32(v.ExtentHeight), format, true)
    var scratchBg = -1
    try {
      if prog.ReplacesBackdrop {
        scratchBg = texturePool.AcquireLayer(int32(v.ExtentWidth), int32(v.ExtentHeight), format, true)
        EmitBackdropCopy(v, scratchBg)
      }
      AppendCommand(CmdBeginTarget, uint32(scratch), 0u, v.ExtentWidth | (v.ExtentHeight << 16))
      currentTargetSlot = uint32(scratch)
      currentOriginX = v.OriginX
      currentOriginY = v.OriginY
      activeExtent = SceneExtent2D{ Width: v.ExtentWidth, Height: v.ExtentHeight }
      forceZeroScissor = true
      EmitShaderEffect(v, targetSlot, bgSlot, eff, refB, generator)

      currentTargetSlot = savedTarget
      currentOriginX = savedOx
      currentOriginY = savedOy
      activeExtent = savedExt
      forceZeroScissor = savedZero
      AppendCommand(CmdBeginTarget, currentTargetSlot, 1u, activeExtent.Width | (activeExtent.Height << 16))

      var comp = v
      comp.Opacity = v.Opacity <= 0.0F ? 0.0F : 1.0F
      comp.BlendMode = 0u
      if prog.ReplacesBackdrop {
        comp.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
        EmitBlendLayer(comp, scratch, scratchBg, true)
      } else {
        EmitSampledLayer(comp, scratch)
      }
    } finally {
      currentTargetSlot = savedTarget
      currentOriginX = savedOx
      currentOriginY = savedOy
      activeExtent = savedExt
      forceZeroScissor = savedZero
      texturePool.ReleaseLayer(scratch)
      if scratchBg >= 0 { texturePool.ReleaseLayer(scratchBg) }
    }
  }

  private func BlurBackdrop(rec LayerRecord, frame SceneFrame, capSlot int32, borrowed bool) int32 {
    let radius = rec.EffectIndex >= 0 && rec.EffectIndex < frame.ShaderEffectCount
      ? frame.ShaderEffects[rec.EffectIndex].BackdropBlur : 0.0F
    if radius <= 0.0F || capSlot < 0 { return capSlot }
    let blur = backdropBlurEffect ?? Shader(ShaderProgram.LoadBuiltIn("filtered_backdrop"))
    backdropBlurEffect = blur
    let sigma = Vector2(radius * frameScaleX, radius * frameScaleY)
    let px = MathF.Ceiling(sigma.X * 3.0F)
    let py = MathF.Ceiling(sigma.Y * 3.0F)
    let pw = rec.ExtentWidth + uint32(px) * 2u
    let ph = rec.ExtentHeight + uint32(py) * 2u
    var ext = SceneExtent2D{ Width: pw, Height: ph }
    let id = Vector4(0.0F, 0.0F, 1.0F, 1.0F)
    var mapping = Vector4(-px / float32(rec.ExtentWidth), -py / float32(rec.ExtentHeight),
      float32(pw) / float32(rec.ExtentWidth), float32(ph) / float32(rec.ExtentHeight))
    let savedTarget = currentTargetSlot
    let savedOx = currentOriginX
    let savedOy = currentOriginY
    let savedExt = activeExtent
    let savedZero = forceZeroScissor
    var srcSlot = capSlot
    try {
      var scale = Vector2.One
      var variance = Vector2.Zero
      while ext.Width > 1u || ext.Height > 1u {
        let nw = (ext.Width + 1u) / 2u
        let nh = (ext.Height + 1u) / 2u
        let nsc = Vector2(float32(pw) / float32(nw), float32(ph) / float32(nh))
        let nvr = variance + 1.25F * scale * scale
        let interp = (nsc * nsc + Vector2(0.5F)) / 6.0F
        let dx = ext.Width > 1u && nvr.X + interp.X <= 0.81F * sigma.X * sigma.X
        let dy = ext.Height > 1u && nvr.Y + interp.Y <= 0.81F * sigma.Y * sigma.Y
        if !dx && !dy { break }
        if dx {
          ext.Width = nw
          scale.X = nsc.X
          variance.X = nvr.X
        }
        if dy {
          ext.Height = nh
          scale.Y = nsc.Y
          variance.Y = nvr.Y
        }
        let nextSlot = RenderBackdropBlurPass(ext, srcSlot, blur, Vector4(dx ? 1.0F : 0.0F, dy ? 1.0F : 0.0F, 2.0F, 0.0F), mapping)
        if srcSlot != capSlot { texturePool.ReleaseLayer(srcSlot) }
        srcSlot = nextSlot
        mapping = id
      }
      for axis in 0 ... 2 {
        let horiz = axis == 0
        let req = horiz ? sigma.X : sigma.Y
        let dim = horiz ? ext.Width : ext.Height
        let asc = horiz ? scale.X : scale.Y
        let avr = horiz ? variance.X : variance.Y
        let iv = asc > 1.0F ? (asc * asc + 0.5F) / 6.0F : 0.0F
        let res = dim == 1u ? 0.0F : MathF.Sqrt(MathF.Max(0.0F, req * req - avr - iv)) / asc
        let nextSlot = RenderBackdropBlurPass(ext, srcSlot, blur, Vector4(res, res, float32(axis), 0.0F), mapping)
        if srcSlot != capSlot { texturePool.ReleaseLayer(srcSlot) }
        srcSlot = nextSlot
        mapping = id
      }
      let cropped = RenderBackdropBlurPass(SceneExtent2D{ Width: rec.ExtentWidth, Height: rec.ExtentHeight },
        srcSlot, blur, Vector4(0.0F, 0.0F, 4.0F, 0.0F),
        Vector4(px / float32(pw), py / float32(ph), float32(rec.ExtentWidth) / float32(pw), float32(rec.ExtentHeight) / float32(ph)))
      if srcSlot != capSlot { texturePool.ReleaseLayer(srcSlot) }
      if !borrowed { texturePool.ReleaseLayer(capSlot) }
      srcSlot = capSlot
      return cropped
    } finally {
      currentTargetSlot = savedTarget
      currentOriginX = savedOx
      currentOriginY = savedOy
      activeExtent = savedExt
      forceZeroScissor = savedZero
      if srcSlot != capSlot { texturePool.ReleaseLayer(srcSlot) }
    }
  }

  private func RenderBackdropBlurPass(
    ext SceneExtent2D, srcSlot int32, blur Shader, param Vector4, mapping Vector4
  ) int32 {
    let targetSlot = texturePool.AcquireLayer(int32(ext.Width), int32(ext.Height), format, true)
    AppendCommand(CmdBeginTarget, uint32(targetSlot), 0u, ext.Width | (ext.Height << 16))
    currentTargetSlot = uint32(targetSlot)
    currentOriginX = 0.0F
    currentOriginY = 0.0F
    activeExtent = ext
    forceZeroScissor = true
    let b = ConservativeBounds{ Width: float32(ext.Width), Height: float32(ext.Height) }
    let layer = LayerRecord{ Bounds: b, ReferenceIndex: -1, ExtentWidth: ext.Width, ExtentHeight: ext.Height, Opacity: 1.0F }
    let eff = ShaderEffectRecord{ Program: blur, Parameter0: param, Parameter1: mapping, Parameter2: Vector4(1.0F, 1.0F, 0.0F, 0.0F) }
    EmitShaderEffect(layer, srcSlot, -1, eff, b, false)
    return targetSlot
  }

  private func PackLayerUvClamp(
    poolSlot int32, contentW uint32, contentH uint32,
    out sx float32, out sy float32, out halfU uint32, out halfV uint32
  ) {
    let tex = texturePool.GetLayer(poolSlot)
    sx = float32(contentW) / float32(tex.Width)
    sy = float32(contentH) / float32(tex.Height)
    halfU = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(tex.Width)))
    halfV = uint32(BitConverter.SingleToInt32Bits(0.5F / float32(tex.Height)))
  }

  private func EmitSampledLayer(v LayerRecord, targetSlot int32) {
    var push = VulkanPrimitiveGpuRecord{ radii_x: v.Opacity, radii_y: 1.0F }
    SceneGpuPacking.FillContentTransform(ref push, v.Bounds, PrimitiveTransform{ A: 1.0F, D: 1.0F }, 0u)
    let tw = float32(v.ExtentWidth)
    let th = float32(v.ExtentHeight)
    push.params_x = (v.Bounds.X - v.OriginX) / tw
    push.params_y = (v.Bounds.Y - v.OriginY) / th
    push.params_z = v.Bounds.Width / tw
    push.params_w = v.Bounds.Height / th
    push.transform1_w = SceneGpuPacking.PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSampledImage, false)
    PackLayerUvClamp(targetSlot, v.ExtentWidth, v.ExtentHeight,
      out push.stopPositions_x, out push.stopPositions_y, out push.packedColors_x, out push.packedColors_y)
    EmitBatchedRecord(SelectBatchedUiPipeline(), ref push, 0x8000u | uint32(targetSlot))
  }

  private func EmitBlendLayer(v LayerRecord, targetSlot int32, bgSlot int32, preserves bool) {
    let w = float32(activeExtent.Width)
    let h = float32(activeExtent.Height)
    let tw = float32(v.ExtentWidth)
    let th = float32(v.ExtentHeight)
    var push = VulkanPrimitiveGpuRecord{
      rect_z: v.Bounds.Width, rect_w: v.Bounds.Height,
      transform0_x: 2.0F / w, transform0_z: 2.0F * (v.Bounds.X - currentOriginX) / w - 1.0F,
      transform0_w: BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true)),
      transform1_y: 2.0F / h, transform1_z: 2.0F * (v.Bounds.Y - currentOriginY) / h - 1.0F,
      radii_x: v.Opacity,
      params_x: (v.Bounds.X - v.OriginX) / tw, params_y: (v.Bounds.Y - v.OriginY) / th,
      params_z: v.Bounds.Width / tw, params_w: v.Bounds.Height / th,
      packedColorsExtra_z: preserves ? 1u : 0u, packedColorsExtra_w: v.BlendMode,
    }
    PackLayerUvClamp(targetSlot, v.ExtentWidth, v.ExtentHeight,
      out push.stopPositions_x, out push.stopPositions_y, out push.packedColors_x, out push.packedColors_y)
    PackLayerUvClamp(bgSlot, v.ExtentWidth, v.ExtentHeight,
      out push.stopPositions_z, out push.stopPositions_w, out push.packedColors_z, out push.packedColors_w)
    let slot = uint32(primitiveCount)
    AppendPrimitive(ref push)
    AppendCommand(preserves ? CmdBlendReplace : CmdBlend, slot, uint32(targetSlot), uint32(bgSlot))
  }

  private func PackBatchedAux(sampledKey uint32) uint32 -> (currentPassConstIndex & 0xFFFFu) | (sampledKey << 16)

  private func EmitBatchedRecord(pipe uint32, ref rec VulkanPrimitiveGpuRecord, sampledKey uint32) {
    rec.transform0_w = BitConverter.UInt32BitsToSingle(ActiveScissorChainId(true))
    let slot = uint32(primitiveCount)
    AppendPrimitive(ref rec)
    let orderIdx = AppendOrder(slot)
    AppendDraw(pipe, orderIdx, 1u, PackBatchedAux(sampledKey))
  }

  private func SelectBatchedUiPipeline() uint32 ->
    currentDrawClipChainId > 0 && scissorEncoder.ChainHasPathBand(uint32(currentDrawClipChainId))
      ? CmdBatchedUi : CmdBatchedUiFast

  private func ActiveScissorChainId(useDrawClip bool) uint32 ->
    scissorEncoder.ResolveChainId(activeRectClipStack[clipDepth - 1],
      useDrawClip ? currentDrawClipChainId : 0, currentOriginX, currentOriginY, activeExtent, activeExtent)

  private func PushClip(clipIndex int32) {
    if clipDepth >= activeRectClipStack.Length { throw InvalidOperationException("Metal clip stack overflow") }
    activeRectClipStack[clipDepth] = clipIndex
    clipDepth++
  }

  private func PopClip() {
    if clipDepth <= 1 { throw InvalidOperationException("Metal clip stack underflow") }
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
    var cur = index
    var steps = 0
    while cur >= 0 {
      if cur >= frame.TransformCount || steps >= frame.TransformCount {
        throw InvalidOperationException("Metal transform chain is invalid")
      }
      let v = frame.Transforms[cur]
      if v.IsScrollPlacement {
        scroll.X += v.TX
        scroll.Y += v.TY
        scroll.PixelX += v.ScrollPixelX
        scroll.PixelY += v.ScrollPixelY
      } else {
        content = PrimitiveTransform{
          A: v.A * content.A + v.C * content.B, B: v.B * content.A + v.D * content.B,
          C: v.A * content.C + v.C * content.D, D: v.B * content.C + v.D * content.D,
          TX: v.A * content.TX + v.C * content.TY + v.TX, TY: v.B * content.TX + v.D * content.TY + v.TY,
        }
      }
      cur = v.ParentIndex
      steps++
    }
    var world = content
    world.TX -= scroll.X
    world.TY -= scroll.Y
    var slot = 0u
    if scroll.X != 0.0F || scroll.Y != 0.0F {
      let key = (uint64(uint32(BitConverter.SingleToInt32Bits(scroll.X))) << 32)
        | uint64(uint32(BitConverter.SingleToInt32Bits(scroll.Y)))
      if scrollSlotMap.TryGetValue(key, out var existing) { slot = existing }
      else {
        slot = uint32(transformCount)
        AppendTransform(VulkanTransformGpuRecord{
          row0_x: 1.0F, row0_z: -scroll.X, row0_w: scroll.X,
          row1_y: 1.0F, row1_z: -scroll.Y, row1_w: scroll.Y,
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

  private func EnsureByteCapacity(ref arr []uint8, required int32) {
    if required > arr.Length { Array.Resize(ref arr, Math.Max(required, arr.Length * 2)) }
  }
  private func EnsureTextRecordCapacity(required int32) {
    if required > textRecords.Length { Array.Resize(ref textRecords, Math.Max(required, textRecords.Length * 2)) }
  }

  private func AppendPrimitive(ref rec VulkanPrimitiveGpuRecord) {
    if primitiveCount >= primitives.Length { Array.Resize(ref primitives, primitives.Length * 2) }
    primitives[primitiveCount] = rec
    primitiveCount++
  }

  private func AppendTransform(rec VulkanTransformGpuRecord) {
    if transformCount >= transforms.Length { Array.Resize(ref transforms, transforms.Length * 2) }
    transforms[transformCount] = rec
    transformCount++
  }

  private func AppendOrder(primSlot uint32) uint32 {
    if orderCount >= orders.Length { Array.Resize(ref orders, orders.Length * 2) }
    let idx = uint32(orderCount)
    orders[orderCount] = primSlot
    orderCount++
    return idx
  }

  private func AppendPassConstants(constants BatchedPrimitivePassConstants) uint32 {
    let idx = uint32(passConstCount)
    EnsureByteCapacity(ref passConsts, (passConstCount + 1) * UniformStride)
    fixed ptr *uint8 = passConsts {
      let dst = *BatchedPrimitivePassConstants(ptr + passConstCount * UniformStride)
      dst[0] = constants
    }
    passConstCount++
    return idx
  }

  private func AppendEffectParams(eff ShaderEffectRecord) int32 {
    let idx = effectParamCount
    EnsureByteCapacity(ref effectParams, (effectParamCount + 1) * UniformStride)
    fixed ptr *uint8 = effectParams {
      let dst = *VulkanShaderEffectPushConstants(ptr + effectParamCount * UniformStride)
      dst[0] = VulkanShaderEffectPushConstants{
        Parameter0: eff.Parameter0, Parameter1: eff.Parameter1,
        Parameter2: eff.Parameter2, Parameter3: eff.Parameter3,
        Parameter4: eff.Parameter4, Parameter5: eff.Parameter5,
        Parameter6: eff.Parameter6, Parameter7: eff.Parameter7,
      }
    }
    effectParamCount++
    return idx
  }

  private func AppendCommand(op uint32, a uint32, b uint32, c uint32) {
    commands.Add(MetalCommand{ Op: op, A: a, B: b, C: c })
  }

  private func AppendDraw(op uint32, first uint32, count uint32, aux uint32) {
    if count == 0u { return }
    if commands.Count > 0 {
      let prev = commands[commands.Count - 1]
      if prev.Op == op && prev.C == aux && prev.A + prev.B == first {
        commands[commands.Count - 1] = MetalCommand{ Op: op, A: prev.A, B: prev.B + count, C: aux }
        return
      }
    }
    commands.Add(MetalCommand{ Op: op, A: first, B: count, C: aux })
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    images.Clear()
    texturePool.Dispose()
    atlases.Dispose()
  }
}

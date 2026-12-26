package Goo

import System

internal class BackdropBlurEffect {
  shared {
    internal let Shared Shader =
      Shader(ShaderProgram.LoadBuiltIn("backdrop_blur")){ .SamplesBackdrop: true }
  }
}

internal partial class VulkanSceneCompiler {
  private func BeginCh(ownerId uint64, b ConservativeBounds, rec bool = true) int32 ->
    frame.BeginChunk(ownerId, frameVersion, b, rec)

  private func NodeShader(n Node) Shader? -> styleMaskHas(n.AppliedMask, StyleField.Shader) ? n.Shader : nil

  private func FrameMarks(slot int32 = 0) ArenaCaptureOrigin -> ArenaCaptureOrigin(
    slot, frame.DrawRefCount, frame.TransformCount, frame.RectClipCount,
    frame.ClipMaskCount, frame.ClipChainCount)

  private func MixChunk(ref sig uint64, ci int32) {
    if ci >= 0 { sig = SceneSubHashMix(sig, frame.Chunks[ci].ContentKey) }
  }

  private func ClosePost(ci int32, ref sig uint64, ref vis bool) int32 {
    frame.EndChunk()
    MixChunk(ref sig, ci)
    vis = true
    return ci
  }

  private func SyncCtxTr(ref c SceneSubCtx) {
    if c.Tr < 0 {
      c.WTr = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      c.WTrKey = TransformKey(c.WTr)
      c.NoScKey = 0uL
      c.TrId = true
      return
    }
    FrameTrs(c.Tr, out var w, out var ns)
    c.WTr = w
    c.WTrKey = TransformKey(w)
    c.NoScKey = TransformKey(ns)
    c.TrId = w.B == 0.0F && w.C == 0.0F && w.A == 1.0F && w.D == 1.0F && w.TX == 0.0F && w.TY == 0.0F
  }

  private func MakeChildCtx(
    ctx SceneSubCtx, tr int32, rc int32, op float32, axis bool, depth int32, chain int32,
    iso bool, ovOwner Node?, ovTr int32, ovLayer int32, clip ConservativeBounds) SceneSubCtx {
    var c = SceneSubCtx{
      Tr: tr, RectClip: rc, Op: op, Axis: axis, ClipDepth: depth, Chain: chain, Iso: iso, Sib: ctx.Sib,
      OvOwner: ovOwner, OvTr: ovTr, OvLayer: ovLayer, Clip: clip,
      WTr: ctx.WTr, WTrKey: ctx.WTrKey, NoScKey: ctx.NoScKey, ChainDig: ctx.ChainDig, TrId: ctx.TrId,
    }
    if tr != ctx.Tr { SyncCtxTr(ref c) }
    if chain != ctx.Chain { c.ChainDig = chain > 0 ? frame.ClipChainContentDigest(chain) : 0uL }
    return c
  }

  private func IsNodeImageSettled(n Node) bool ->
    (n.Kind != NodeKind.Image
      || (n.HasGpuSurfaceState ? imageScene?.IsGpuSurfaceSettled(GpuSurfaceLayouts.Binding(n)) != false
        : imageScene?.IsBindingSettled(ImageLayouts.Binding(n)) != false))
      && (!n.HasBackgroundImageState
        || imageScene?.IsBindingSettled(BackgroundImageLayouts.Binding(n)) != false)
      && (n.Kind != NodeKind.Shape || n.ShapePainter?.AreImagesSettled(imageScene) != false)

  private func RecordVisitAndComp(
    slot int32, hasVis bool, worldB ConservativeBounds, localSig uint64, worldTrKey uint64,
    ctx SceneSubCtx, firstDraw int32, hasPrecise bool = false,
    precise ConservativeBounds = default(ConservativeBounds),
    compSig uint64 = 0uL, compB ConservativeBounds = default(ConservativeBounds)) {
    let clipped = hasVis ? ClipB(ClipB(worldB, ctx.Clip), frame.ViewportBounds) : ConservativeBounds{}
    let preSig = SceneSubHashMix(SceneSubHashMix(PathHashOffset, localSig), uint64(ctx.Sib))
    let wSig = ctx.Chain > 0 ? SceneSubHashMix(SceneSubHashMix(preSig, worldTrKey), ctx.ChainDig)
      : SceneSubHashMix(preSig, worldTrKey)
    paintCache.RecordVisitDamage(slot, !clipped.IsEmpty, clipped, wSig, preSig, firstDraw, hasPrecise, precise)
    paintCache.RecordCompositeDamage(slot, compSig, compB, firstDraw)
  }

  private func UnionChunkTextBounds(
    ci int32, tr int32, worldB ConservativeBounds, ref hasVis bool) ConservativeBounds {
    if ci < 0 || frame.Chunks[ci].TextBounds.IsEmpty { return worldB }
    let sc = frame.ScrollOffset(tr)
    let raw = frame.Chunks[ci].TextBounds
    let tb = SceneSubRect(raw.X - sc.X, raw.Y - sc.Y, raw.Width, raw.Height)
    let outB = hasVis ? unionVulkanSceneBounds(worldB, tb) : tb
    hasVis = true
    return outB
  }

  private func CtxFlagBits(c SceneSubCtx, extra bool) uint32 ->
    (c.Axis ? 1u : 0u) | (c.ClipDepth >= MaxRectClipDepth ? 2u : 0u) | (c.Iso ? 4u : 0u)
      | (c.OvOwner != nil ? 16u : 0u) | (blendModeSupported ? 32u : 0u) | (extra ? 64u : 0u)

  private func BuildSelfContextKey(
    n Node, b ConservativeBounds, op float32, ctx SceneSubCtx, matchesParentOv bool) uint64 {
    var h = SceneSubHasher{ V: PathHashOffset }
    h.F(op)
    h.U2(uint64(CtxFlagBits(ctx, matchesParentOv)),
      n.Kind == NodeKind.Shape ? (n.Dashes?.Revision ?? 0uL) : 0uL)
    if n.Kind == NodeKind.Image {
      h.U(n.HasGpuSurfaceState ? (imageScene?.GpuSurfaceStateKey(GpuSurfaceLayouts.Binding(n)) ?? 0uL)
        : (imageScene?.BindingStateKey(ImageLayouts.Binding(n)) ?? 0uL))
    }
    if n.HasBackgroundImageState {
      h.U(imageScene?.BindingStateKey(BackgroundImageLayouts.Binding(n)) ?? 0uL)
    }
    if n.Kind == NodeKind.Shape {
      if let sp = n.ShapePainter && sp.HasImages { h.U(sp.ImageBindingStateKey(imageScene)) }
    }
    if ctx.Tr >= 0 {
      let cx = n.OverflowX != Overflow.Visible
      let cy = n.OverflowY != Overflow.Visible
      if n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor
        || n.Kind == NodeKind.Shape || n.HasClipPath || n.HasOverflowFade || cx != cy
        || (((cx && cy) || n.Kind == NodeKind.Image || n.HasBackgroundImageState) && HasRadius(n, b)) {
        h.U(ctx.NoScKey)
      }
    }
    if n.HasOverflowFade && (n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll) {
      let pad = PadB(n, b)
      let sb = ScrollbarViewportBounds(n, pad)
      let _ = ResolveEffectiveOverflowFade(n, sb.IsEmpty ? pad : sb,
        out var ft, out var fr, out var fb, out var fl)
      h.F4(ft, fr, fb, fl)
    }
    if ctx.Chain > 0 { h.U(ctx.ChainDig) }
    return h.V
  }

  private func TryReplaySelfCache(
    n Node, slot int32, ownerId uint64, b ConservativeBounds, op float32, opBits uint32,
    ownWorld ConservativeBounds, ownWorldTrKey uint64, preflightBoth bool, ctx SceneSubCtx,
    matchesParentOv bool) bool {
    let cKey = BuildSelfContextKey(n, b, op, ctx, matchesParentOv)
    if !paintCache.IsSelfCacheMatch(slot, n, b, opBits, cKey,
      ctx.Chain, frame.ClipChainCount, textScene, imageScene) { return false }
    let e = paintCache.Entries[slot]
    paintCache.HitCount++
    if e.Has(SceneSubNodeEntry.FText) { IncText(ref retainedTextHitCount) }
    BoundTr()
    let firstDraw = frame.DrawRefCount
    let baseT = frame.TransformCount
    let baseRC = frame.RectClipCount
    let baseCC = frame.ClipChainCount
    let (childT, childRC, ovCC, preChunk) = paintCache.ReplayPre(
      slot, frame, frameVersion, baseT, baseRC, frame.ClipMaskCount, baseCC, ctx)
    cs.Clips += e.EmittedRectClips
    ex.PathClips += e.EmittedPathClips
    cs.Emitted++
    var hasVis = e.Has(SceneSubNodeEntry.FVis)
    let hitWorld = UnionChunkTextBounds(preChunk, childT, ownWorld, ref hasVis)
    RecordVisitAndComp(slot, hasVis, hitWorld, e.LocalContentSignature, ownWorldTrKey, ctx, firstDraw)
    if n.Children.Count != 0 {
      let iso = ctx.Iso || n.HasTransformState || n.HasClipPath || preflightBoth
        || n.OverflowX != Overflow.Visible || n.OverflowY != Overflow.Visible
      let ov = e.Has(SceneSubNodeEntry.FRoundOv)
      let clip = e.ChildClipBounds.IsEmpty ? ctx.Clip
        : ClipB(ctx.Clip, XformB(e.ChildClipBounds, childT == ctx.Tr ? ctx.WTr : FrameTr(childT, true)))
      let c = MakeChildCtx(ctx, childT, childRC, op, e.Has(SceneSubNodeEntry.FAxis),
        ctx.ClipDepth + (childRC != ctx.RectClip ? 1 : 0), ovCC, iso,
        ov ? n : ctx.OvOwner, ov ? childT : ctx.OvTr, ctx.OvLayer, clip)
      CompileContentChildren(n, c, ownerId, false, op, true, out _, out _)
    }
    paintCache.ReplayPost(slot, frame, frameVersion, childT, baseT, baseRC, baseCC, ctx)
    SetClip(ctx.Chain)
    return true
  }

  private func CompileNode(n Node, ctx SceneSubCtx) {
    let op = EffectiveOpacity(ctx.Op, n.Opacity)
    if n.Retired || n.Display == Display.None || n.Visibility == Visibility.Hidden || op <= 0.0F {
      paintCache.InvalidateSubtreeSlot(paintCache.PeekSlot(n))
      cs.Skipped++
      return
    }
    let sub = n.SubtreeBounds
    let hasVisTr = n.HasVisualTransform
    let ownWorldTr = hasVisTr ? MulTr(ctx.WTr, CompilerTransform(n)) : ctx.WTr
    var worldSub = ConservativeBounds{}
    if n.SubtreeCullable && sub.W >= 0.0F && sub.H >= 0.0F {
      worldSub = !hasVisTr && ctx.TrId ? SceneSubToBounds(sub) : XformB(SceneSubToBounds(sub), ownWorldTr)
      if IsDisjoint(worldSub, ctx.Clip) {
        cs.Skipped++
        return
      }
    }
    if !((n.Fiber != nil || n.Children.Count >= 8) && n.SubtreeCullable && !hasVisTr
      && n.Kind != NodeKind.Editor && sub.W >= 0.0F && sub.H >= 0.0F) {
      paintCache.InvalidateSubtreeSlot(paintCache.PeekSlot(n))
      CompileNodeCore(n, ctx, op, hasVisTr, ownWorldTr)
      return
    }
    let visClip = ClipB(ctx.Clip, frame.ViewportBounds)
    let unclipped = ctx.Axis && !visClip.IsEmpty && worldSub.X >= visClip.X && worldSub.Y >= visClip.Y
      && worldSub.Right <= visClip.Right && worldSub.Bottom <= visClip.Bottom
    var kh = SceneSubHasher{ V: PathHashOffset }
    kh.F(op)
    kh.U4(uint64(CtxFlagBits(ctx, unclipped)), uint64(ctx.Sib),
      uint64(ctx.Chain), unclipped ? 0uL : ctx.WTrKey)
    kh.U3(ctx.NoScKey, ctx.ChainDig, ctx.OvOwner?.ScenePaintVersion ?? 0uL)
    if !unclipped { kh.Rect(ClipB(worldSub, ctx.Clip)) }
    kh.F4(sub.X, sub.Y, sub.W, sub.H)
    let peekSlot = paintCache.PeekSlot(n)
    if peekSlot >= 0 && !n.SceneSubtreeDirty && !n.SceneContentDirty && !n.SceneResourcesDirty
      && textScene?.ScaleChanged != true && paintCache.TryReplaySubtree(peekSlot, n, kh.V, worldSub, ctx,
        frame, frameVersion, textScene, imageScene, ref cs, ref retainedTextHitCount,
        lastResult.VisibleNodeCount) { return }
    let start = paintCache.BeginSubtreeCapture(frame, cs,
      ex.UnsupNodes + ex.UnsupPrims + ex.UnsupDetails, ex.NonCacheable)
    CompileNodeCore(n, ctx, op, hasVisTr, ownWorldTr)
    let capSlot = paintCache.PeekSlot(n)
    if capSlot >= 0 && !n.Retired && n.SubtreeCullable && !n.SceneSubtreeDirty {
      paintCache.CaptureSubtree(capSlot, n, kh.V, worldSub, ctx, start, frame, cs,
        ex.UnsupNodes + ex.UnsupPrims + ex.UnsupDetails, ex.NonCacheable,
        textScene?.ResourceDeferred == true)
    } else if capSlot >= 0 { paintCache.InvalidateSubtreeSlot(capSlot) }
  }

  private func CompileNodeCore(
    n Node, ctx SceneSubCtx, op float32, hasVisTr bool, ownWorldTr PrimitiveTransform) {
    SetClip(ctx.Chain)
    SetTr(ctx.Tr)
    let b = NodeBounds(n)
    let (hasSB, scrolls) = (HasActiveScrollbars(n), ScrollsContent(n))
    let ownWorldTrKey = hasVisTr ? TransformKey(ownWorldTr) : ctx.WTrKey
    let slot = paintCache.ResolveSlot(n, BackdropBlurMaskBit)
    paintCache.Entries[slot].LayerReasonsBits = 0u8
    let ownerId = paintCache.Entries[slot].OwnerId
    let dirtyBefore = n.SceneContentDirty
    if n.Kind == NodeKind.Image || n.HasBackgroundImageState || n.Kind == NodeKind.Shape
      || n.HasVectorState || scrolls || hasSB || n.Kind == NodeKind.Editor { ex.NonCacheable++ }
    let opBits = uint32(BitConverter.SingleToInt32Bits(op))
    let localOp = EffectiveOpacity(1.0F, n.Opacity)
    let fx = NodeShader(n)
    let isoOp = localOp < 1.0F && ((Portals.SourceChildCount(n) != 0 && NeedsOpLayer(n, b, hasSB))
      || ((n.Kind == NodeKind.Shape || n.HasVectorState) && OwnOutsetPaintLayerCount(n) > 1))
    let isoBlend = blendModeSupported && int32(n.BlendMode) > int32(BlendMode.Normal)
      && int32(n.BlendMode) <= int32(BlendMode.Luminosity)
    let combinesEB = fx != nil && isoBlend
    let isolates = isoOp || isoBlend || fx != nil
    let ce = paintCache.Entries[slot]
    let warmExp = !dirtyBefore && !n.SceneResourcesDirty && ce.Has(SceneSubNodeEntry.FSelf)
      && ce.PaintVersion == n.ScenePaintVersion && SceneSubSameBounds(ce.Bounds, b)
    var ownExp = warmExp ? ce.LocalExpandedBounds : ExpandedChunkBounds(n, b, CanShadow(n))
    if !warmExp {
      if n.BackdropBlur > 0.0F { ownExp = SceneSubUnionBounds(ownExp, b.Inflate(n.BackdropBlur * 3.0F)) }
      if let e = fx && e.EffectiveBackdropOutset > 0.0F {
        ownExp = SceneSubUnionBounds(ownExp, b.Inflate(e.EffectiveBackdropOutset))
      }
    }
    let ownWorld = !hasVisTr && ctx.TrId ? ownExp : XformB(ownExp, ownWorldTr)
    let preflightBoth = n.Kind == NodeKind.Editor
      || (n.OverflowX != Overflow.Visible && n.OverflowY != Overflow.Visible)
    if preflightBoth && !hasSB && !isolates && ClipB(ownWorld, ctx.Clip).IsEmpty {
      cs.Skipped++
      return
    }
    let subtreeDirty = n.SceneSubtreeDirty
    if ConsumeNodeState {
      n.SceneSubtreeDirty = false
      n.SceneContentDirty = false
    }
    if n.BackdropBlur > 0.0F || isoBlend
      || (fx != nil && (fx.SamplesBackdrop || fx.Program.ReplacesBackdrop)) {
      var id = ctx.OvLayer
      let stop = uint32(LayerRecordFlags.OpaqueBackground) | uint32(LayerRecordFlags.PreservesBackdrop)
      while id != 0 && (frame.Layers[id - 1].Flags & stop) == 0u {
        frame.Layers[id - 1].Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
        id = frame.Layers[id - 1].ParentClipLayerId
      }
    }
    cs.Visible++
    if n.ScrollX != 0.0F || n.ScrollY != 0.0F { cs.Scrolls++ }
    if (n.Kind == NodeKind.Container || n.Kind == NodeKind.Button) && !n.HasVectorState && !hasSB
      && !isolates && n.BackgroundColor.A == uint8(0) && HasNoBoxDecoration(n, b)
      && !n.HasClipPath && n.OverflowX == Overflow.Visible && n.OverflowY == Overflow.Visible
      && !scrolls && !n.HasTransformState && !hasVisTr {
      BeginCh(ownerId, b, false)
      frame.EndChunk()
      cs.Emitted++
      paintCache.HitCount++
      paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, 0uL, frame.DrawRefCount)
      paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, frame.DrawRefCount)
      if n.Children.Count != 0 {
        var c = ctx
        c.Op = op
        CompileContentChildren(n, c, ownerId, false, op, true, out _, out _)
        SetClip(ctx.Chain)
      }
      return
    }
    if !hasSB && StrictTextViewportCulled(n, b, ctx.Clip, ctx.Tr, ctx.Axis, ctx.Iso) {
      BeginCh(ownerId, b, false)
      frame.EndChunk()
      cs.Skipped++
      paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, 0uL, frame.DrawRefCount)
      return
    }
    let ovPF = OvClip(n, b, ctx.ClipDepth)
    let matchesParentOv = fx == nil && MatchesRoundedOverflow(n, b, ctx.Tr, ctx)
    let hasBorder = HasBorder(n, b)
    let roundedHasBack = n.BackgroundColor.A > uint8(0) || hasBorder
      || n.BackgroundGradient != nil || n.HasBackgroundImageState
    let roundedCand = ovPF.HasRadius && (Portals.SourceChildCount(n) != 0 || hasSB) && !(warmExp && !subtreeDirty)
    let hasRepBd = roundedCand && HasReplacesBackdropDescendant(n)
    let roundedNeedsLayer = roundedCand && (hasRepBd || (roundedHasBack
      && NeedsRoundedLayer(n, b, hasBorder, scrolls, hasSB, ownWorldTr, ctx.Clip)))
    let canSelfCache = !isolates && !roundedNeedsLayer && !scrolls && !hasSB && !n.HasVectorState
      && n.Kind != NodeKind.Editor && fx == nil && n.BackdropBlur <= 0.0F && IsNodeImageSettled(n)
    if canSelfCache && !dirtyBefore && TryReplaySelfCache(n, slot, ownerId, b, op, opBits,
      ownWorld, ownWorldTrKey, preflightBoth, ctx, matchesParentOv) { return }
    paintCache.InvalidateSelf(slot, out var wasText)
    if wasText { IncText(ref retainedTextInvalidationCount) }
    paintCache.CompileCount++
    let unsupBefore = ex.UnsupNodes + ex.UnsupPrims + ex.UnsupDetails
    let preOrigin = FrameMarks(slot)
    let firstDraw = preOrigin.StartDraw
    let chunkB = ExpandedChunkBounds(n, b, CanShadow(n))
    MarkUnsupportedNode(n)
    RecordUnsupportedFields(n, b)
    let (rcBefore, pcBefore) = (cs.Clips, ex.PathClips)
    let chunk = BeginCh(ownerId, chunkB)
    let tr = AddNodeTransform(n, ctx.Tr, out var trAxis)
    SetTr(tr)
    let axisAligned = ctx.Axis && trAxis
    let subB = isolates ? LayerSubtreeBounds(n, FrameTr(ctx.Tr), ctx.Clip) : VulkanSceneLayerCoverage{}
    if n.BackdropBlur > 0.0F { EmitBackdropBlur(n, ownerId, b, op, tr, axisAligned, ctx) }
    var mainRec LayerRecord
    var outerRec LayerRecord
    let genFx = fx?.SourceIndependent ?? false
    if isolates && !genFx {
      EmitIsolationLayerBegin(n, ownerId, subB, localOp, isoBlend, combinesEB, fx, ctx,
        out mainRec, out outerRec)
    }
    let pathClipParent = isolates && !genFx ? 0 : ctx.Chain
    let pathClip = ResolvePathClip(n, b, tr, pathClipParent)
    var activeChain = pathClipParent
    if n.HasClipPath && ClipPaths.Path(n).CommandCount != 0 {
      if pathClip >= 0 {
        activeChain = pathClip
        ex.PathClips++
      } else { MarkPathClipUnsupported(n) }
    }
    let padB = OverflowB(n, b)
    let sbB = ScrollbarViewportBounds(n, padB)
    var ovChain = activeChain
    var (roundedOv, mixedOv) = (false, false)
    let selfMatchesOv = fx == nil && MatchesRoundedOverflow(n, b, tr, ctx)
    let coincidentOv = ovPF.HasRadius && selfMatchesOv && SceneSubExactBounds(padB, b)
    if coincidentOv { roundedOv = true }
    else if ovPF.HasRadius {
      let rc = ResolveRoundedOverflowClip(n, b, padB, tr, activeChain)
      if rc >= 0 {
        ovChain = rc
        roundedOv = true
      }
    } else if ovPF.ClipsX != ovPF.ClipsY {
      let mc = ResolveMixedOverflowClip(n, padB, tr, activeChain, ovPF.ClipsX)
      if mc >= 0 {
        ovChain = mc
        mixedOv = true
      }
    }
    if let gen = fx && gen.SourceIndependent {
      EmitGeneratorEffectNode(n, slot, ownerId, chunk, firstDraw, subB, ownWorld, ownWorldTrKey,
        localOp, isoBlend, gen, ovChain, ovPF, padB, tr, ctx)
      return
    }
    let contentOp = isolates ? 1.0F : op
    let roundedCompChain = ovChain
    let roundedLayer = roundedOv && (!coincidentOv || activeChain != 0) && roundedNeedsLayer
    let reasons = (isoOp ? 1 : 0) | (isoBlend ? 2 : 0) | (fx != nil ? 4 : 0)
      | (n.BackdropBlur > 0.0F ? 8 : 0) | (roundedLayer ? (hasRepBd ? 32 : 16) : 0)
    if reasons != 0 { paintCache.Entries[slot].LayerReasonsBits = uint8(reasons) }
    let bgInRounded = roundedLayer && SceneSubExactBounds(padB, b)
    let opaqueBg = n.BackgroundColor.A == uint8(255) && contentOp >= 1.0F
      && n.BackgroundGradient == nil && !n.HasBackgroundImageState
    let opaqueBordered = roundedLayer && !bgInRounded && n.Kind != NodeKind.Shape
      && n.Kind != NodeKind.Image && opaqueBg && boxShadowCount(n.BoxShadows) == 0
    let outerChain = activeChain
    var roundedIdx = -1
    if roundedLayer {
      if n.Kind != NodeKind.Shape {
        SetClip(activeChain)
        if bgInRounded { PaintBoxShadows(n, b, contentOp, tr, false) }
        else { PaintNodeBackground(n, b, contentOp, tr, selfMatchesOv) }
      }
      let pb = XformB(padB, FrameTr(tr)).Inflate(1.0F)
      var rr = MakeLayerRecord(ownerId,
        VulkanSceneLayerCoverage{ Bounds: ClipB(ctx.Clip, pb), PaintBounds: pb }, 1.0F, BlendMode.Normal, nil)
      rr.ParentClipLayerId = isolates ? 0 : ctx.OvLayer
      if (bgInRounded || opaqueBordered) && opaqueBg {
        rr.Flags |= uint32(LayerRecordFlags.OpaqueBackground)
      }
      SetClip(0)
      roundedIdx = frame.AddLayerBegin(rr)
      if opaqueBordered {
        frame.AddSolidBox(SolidBoxRecord{
          Bounds: padB, Color: n.BackgroundColor.ToPackedRgba(), Opacity: 1.0F, TransformIndex: tr,
        })
      }
      activeChain = 0
      ovChain = 0
    }
    var ovFadeEmitted = false
    if (ovPF.ClipsX || ovPF.ClipsY) && n.HasOverflowFade
      && !(n.Kind == NodeKind.Text && n.TextTrimming == TextTrimming.Fade) {
      let fc = ResolveOverflowFadeClip(n, sbB.IsEmpty ? padB : sbB, tr, ovChain)
      if fc >= 0 {
        ovChain = fc
        ex.PathClips++
        ovFadeEmitted = true
      }
    }
    let shapeGeom = HasShapePath(n)
      ? ShapeGeometry.Resolve(n, Rect{ X: b.X, Y: b.Y, W: b.Width, H: b.Height }, PathDeviceScale(tr))
      : ResolvedShapeGeometry{ Path: VectorPath.Empty }
    var shapePaintClip = false
    let nodeContentChain = n.Kind == NodeKind.Shape ? ovChain : activeChain
    var paintChain = nodeContentChain
    if ShapePaintNeedsMask(n) {
      let sc = ResolveShapePaintClip(n, b, shapeGeom, tr, nodeContentChain)
      if sc >= 0 {
        paintChain = sc
        shapePaintClip = true
      } else { MarkShapePaintUnsupported(n) }
    }
    if n.Kind == NodeKind.Shape && n.ShapePainterDraw != nil {
      SetClip(activeChain)
      PaintBoxShadows(n, b, contentOp, tr, false)
    }
    SetClip(paintChain)
    if n.Kind != NodeKind.Shape && (!roundedLayer || bgInRounded) {
      PaintNodeBackground(n, b, contentOp, tr, bgInRounded || selfMatchesOv, !bgInRounded)
      if !roundedLayer && n.Kind != NodeKind.Image && hasBorder {
        SetClip(activeChain)
        PaintBorder(n, b, contentOp, tr, selfMatchesOv)
      }
    }
    var (clipIdx, childClipDepth) = (-1, ctx.ClipDepth)
    if ovPF.ClipsX || ovPF.ClipsY {
      let pathDepthEx = activeChain > 0 && activeChain < frame.ClipChainCount
        && frame.ClipChains[activeChain].Depth >= MaxPathClipDepth
      if ovPF.BothAxes {
        // The rounded clip of a picture has the same bounds.
        if ovPF.RectOk && !(roundedOv && n.Kind == NodeKind.Image) {
          clipIdx = AddRC(padB, tr, ctx.RectClip)
          cs.Clips++
          childClipDepth++
        }
        if !roundedOv && (ovPF.HasRadius || ovPF.DepthExceeded) {
          MarkUnsupported(n, ovPF.HasRadius ? SceneSubUField.BorderRadius : SceneSubUField.ClipDepth,
            ovPF.HasRadius ? SceneSubUPrim.RectClipRounded : SceneSubUPrim.RectClipDepth)
          if ovPF.HasRadius && (ovPF.DepthExceeded || pathDepthEx) {
            RecUnsup(n, SceneSubUField.ClipDepth, SceneSubUPrim.RectClipDepth)
          }
        }
      } else if !mixedOv {
        MarkUnsupported(n, ovPF.ClipsX ? SceneSubUField.OverflowX : SceneSubUField.OverflowY,
          SceneSubUPrim.RectClipMixedAxis)
        if pathDepthEx { RecUnsup(n, SceneSubUField.ClipDepth, SceneSubUPrim.RectClipDepth) }
      }
    }
    PaintNode(n, ownerId, b, contentOp, tr, axisAligned, childClipDepth,
      shapePaintClip, nodeContentChain, ovChain, ctx.Clip, shapeGeom, out var textComplete)
    if n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry {
      if textComplete { IncText(ref retainedTextRebuildCount) }
      else { IncText(ref retainedTextFallbackCount) }
    }
    let ownerContentClip = clipIdx >= 0 ? clipIdx : ctx.RectClip
    var sbClipIdx = -1
    if !sbB.IsEmpty {
      sbClipIdx = AddRC(sbB, tr, ownerContentClip)
      cs.Clips++
      childClipDepth++
    }
    SetClip(ovChain)
    frame.EndChunk()
    cs.Emitted++
    let preEnd = FrameMarks()
    let preKey = frame.Chunks[chunk].ContentKey
    let (ownRC, ownPC) = (cs.Clips - rcBefore, ex.PathClips - pcBefore)
    let preHadVis = (preEnd.StartDraw - firstDraw) > ownRC + (preEnd.StartTransform - preOrigin.StartTransform)
    var childClipB = ctx.Clip
    let resTr = FrameTr(tr, true)
    if clipIdx >= 0 { childClipB = ClipB(childClipB, XformB(padB, resTr)) }
    if sbClipIdx >= 0 { childClipB = ClipB(childClipB, XformB(sbB, resTr)) }
    if pathClip >= 0 { childClipB = ClipB(childClipB, EmittedPathClipBounds(pathClip)) }
    if roundedOv && !coincidentOv { childClipB = ClipB(childClipB, EmittedPathClipBounds(roundedCompChain)) }
    if mixedOv { childClipB = ClipB(childClipB, EmittedPathClipBounds(ovChain)) }
    let setsRoundedOv = roundedLayer || (roundedOv && !scrolls && !isolates && fx == nil)
    let childIso = ctx.Iso || isolates || n.HasTransformState || n.HasClipPath
      || ovPF.ClipsX || ovPF.ClipsY || scrolls || n.BlendMode != BlendMode.Normal
    let childCtx = MakeChildCtx(ctx, tr, sbClipIdx >= 0 ? sbClipIdx : ownerContentClip, contentOp,
      axisAligned, childClipDepth, ovChain, childIso,
      setsRoundedOv ? n : fx == nil ? ctx.OvOwner : nil, setsRoundedOv ? tr : ctx.OvTr,
      roundedLayer ? roundedIdx + 1 : isolates ? 0 : ctx.OvLayer, childClipB)
    let edSup = n.Kind != NodeKind.Editor
      || (n.EditorState != nil && textScene != nil && TextClipSupported(n, childClipDepth))
    CompileContentChildren(n, childCtx, ownerId, scrolls, contentOp, edSup, out var edStart, out var edEnd)

    let postStartDraw = frame.DrawRefCount
    var postChunk = -1
    var scrollbarChunk = -1
    var postHadVis = false
    var localSig = preKey
    if fx == nil && n.Kind == NodeKind.Editor {
      for ci in edStart ... edEnd { MixChunk(ref localSig, ci) }
    }
    SetTr(tr)
    if sbClipIdx >= 0 || clipIdx >= 0 {
      SetClip(ctx.Chain)
      postChunk = BeginCh(ownerId, b, false)
      if sbClipIdx >= 0 { let _ = AddRC(sbB, tr, ownerContentClip, false) }
      if clipIdx >= 0 { let _ = AddRC(padB, tr, ctx.RectClip, false) }
      frame.EndChunk()
    }
    if roundedLayer {
      if hasSB {
        scrollbarChunk = CompileScrollbars(n, ownerId, b, ctx, tr, activeChain, clipIdx, contentOp, out var v)
        if v { postHadVis = true }
      }
      let rEndRec = frame.Layers[roundedIdx]
      SetClip(roundedCompChain)
      SetTr(-1)
      let rcEnd = BeginCh(ownerId, rEndRec.Bounds, false)
      frame.AddLayerEnd(rEndRec)
      frame.EndChunk()
      MixChunk(ref localSig, rcEnd)
      activeChain = outerChain
      SetTr(tr)
      if !bgInRounded && n.Kind != NodeKind.Shape && n.Kind != NodeKind.Image {
        SetClip(activeChain)
        postChunk = BeginCh(ownerId, b)
        PaintBorder(n, b, contentOp, tr, selfMatchesOv)
        postChunk = ClosePost(postChunk, ref localSig, ref postHadVis)
      }
    }
    if n.Kind == NodeKind.Image && (hasBorder || boxShadowCount(n.BoxShadows) != 0) {
      SetClip(activeChain)
      postChunk = BeginCh(ownerId, b)
      PaintBoxShadows(n, b, contentOp, tr, true)
      PaintBorder(n, b, contentOp, tr, selfMatchesOv)
      postChunk = ClosePost(postChunk, ref localSig, ref postHadVis)
    }
    if !roundedLayer && hasSB {
      scrollbarChunk = CompileScrollbars(n, ownerId, b, ctx, tr, activeChain, clipIdx, contentOp, out var v)
      if v {
        postChunk = scrollbarChunk
        postHadVis = true
      }
    }
    MixChunk(ref localSig, scrollbarChunk)
    let outB = OutlineBounds(n, b)
    if !outB.IsEmpty {
      SetClip(activeChain)
      postChunk = BeginCh(ownerId, outB)
      PaintOutline(n, b, contentOp, tr)
      postChunk = ClosePost(postChunk, ref localSig, ref postHadVis)
    }
    if isolates {
      SetClip(ctx.Chain)
      SetTr(-1)
      BeginCh(ownerId, subB.Bounds, false)
      if combinesEB { SetClip(0) }
      frame.AddLayerEnd(mainRec)
      if combinesEB {
        SetClip(ctx.Chain)
        frame.AddLayerEnd(outerRec)
      }
      frame.EndChunk()
    }
    let postEndDraw = frame.DrawRefCount
    let postKey = postChunk >= 0 ? frame.Chunks[postChunk].ContentKey : 0uL
    if fx != nil {
      localSig = preKey
      for ci in chunk + 1 ... frame.ChunkCount { MixChunk(ref localSig, ci) }
    }
    if canSelfCache && !roundedLayer && ex.UnsupNodes + ex.UnsupPrims + ex.UnsupDetails == unsupBefore
      && textComplete && !n.Retired
      && (Portals.SourceChildCount(n) == 0 || (pathClip < 0 && !roundedOv && !mixedOv && !ovFadeEmitted)) {
      let flags = uint8((preHadVis || postHadVis ? int32(SceneSubNodeEntry.FVis) : 0)
        | (n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry ? int32(SceneSubNodeEntry.FText) : 0)
        | (axisAligned ? int32(SceneSubNodeEntry.FAxis) : 0)
        | (setsRoundedOv ? int32(SceneSubNodeEntry.FRoundOv) : 0))
      paintCache.SaveSelfCache(frame, preOrigin, preEnd, ctx, n, b, chunkB, opBits,
        BuildSelfContextKey(n, b, op, ctx, matchesParentOv), localSig, preKey, postKey,
        postStartDraw, postEndDraw, ownRC, ownPC,
        tr, clipIdx, activeChain, ovChain, clipIdx >= 0 ? padB : ConservativeBounds{}, flags)
    } else { ex.NonCacheable++ }
    var hasAnyVis = preHadVis || postHadVis || fx != nil
    if !hasAnyVis && n.Kind == NodeKind.Editor {
      for ci in edStart ... edEnd {
        let ec = frame.Chunks[ci]
        if !ec.TextBounds.IsEmpty { hasAnyVis = true }
        for di in ec.FirstDraw ... ec.FirstDraw + ec.DrawCount {
          let k = frame.DrawRefs[di].Kind
          if k != SceneDrawKind.Transform && k != SceneDrawKind.RectClipBegin
            && k != SceneDrawKind.RectClipEnd { hasAnyVis = true }
        }
      }
    }
    var finalWorld = UnionChunkTextBounds(chunk, tr, ownWorld, ref hasAnyVis)
    if fx != nil && !subB.Bounds.IsEmpty { finalWorld = unionVulkanSceneBounds(finalWorld, subB.Bounds) }
    let effWorld = hasAnyVis ? ClipB(ClipB(finalWorld, ctx.Clip), frame.ViewportBounds) : ConservativeBounds{}
    let precise = if TrackSoftwareEditorDamage && n.Kind == NodeKind.Editor && tr == -1
      && activeChain == 0 && !isolates && !roundedLayer && outB.IsEmpty {
      let postSig = scrollbarChunk >= 0
        ? SceneSubHashMix(postKey, frame.Chunks[scrollbarChunk].ContentKey) : postKey
      let staticKey = SceneSubHashMix(SceneSubHashMix(preKey, postSig), uint64(ctx.Sib))
      UpdateSoftwareEditorDamage(slot, n, edStart, edEnd, staticKey, effWorld, ctx.Clip)
    } else { nil }
    var compSig = 0uL
    var compB = ConservativeBounds{}
    if isolates && fx == nil {
      var ch = SceneSubHasher{ V: PathHashOffset }
      ch.F(op)
      ch.U(uint64(int32(n.BlendMode)))
      compSig = ch.V | 1uL
      compB = ClipB(ClipB(subB.Bounds, ctx.Clip), frame.ViewportBounds)
    }
    if let p = precise {
      RecordVisitAndComp(slot, hasAnyVis, finalWorld, localSig, ownWorldTrKey, ctx,
        firstDraw, true, p, compSig, compB)
    } else {
      RecordVisitAndComp(slot, hasAnyVis, finalWorld, localSig, ownWorldTrKey, ctx,
        firstDraw, false, ConservativeBounds{}, compSig, compB)
    }
    SetClip(ctx.Chain)
  }

  private func ScrollsContent(n Node) bool -> n.Kind == NodeKind.Editor
    || n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll
    || n.ScrollX != 0.0F || n.ScrollY != 0.0F || Virtualization.State(n) != nil

  private func ScrollTransform(
    n Node, parentIdx int32, ownerId uint64, vertOnly bool = false) TransformRecord {
    let off = TransformGeometry.ScrollOffset(n, TransformGeometry.WindowMatrix(n),
      vertOnly ? 0.0F : n.PlacedScrollX, n.PlacedScrollY)
    return TransformRecord{
      A: 1.0F, D: 1.0F, TX: off.X, TY: off.Y, ParentIndex: parentIdx,
      Kind: vertOnly ? SceneTransformKind.VerticalScrollPlacement : SceneTransformKind.ScrollPlacement,
      ScrollOwnerId: ownerId, ScrollPixelX: off.PixelX, ScrollPixelY: off.PixelY,
    }
  }

  private func CompileContentChildren(
    n Node, ctx SceneSubCtx, ownerId uint64, scrolls bool, op float32, canEd bool,
    out edStart int32, out edEnd int32) {
    edStart = frame.ChunkCount
    edEnd = edStart
    let ed = n.Kind == NodeKind.Editor
    if (ed && !canEd) || (!ed && n.Children.Count == 0) { return }
    var childCtx = ctx
    var vertTr = ctx.Tr
    var sx = 0.0F
    var sy = 0.0F
    var vy = 0.0F
    let b = NodeBounds(n)
    if scrolls {
      BoundTr()
      SetTr(ctx.Tr)
      SetClip(ctx.Chain)
      BeginCh(ownerId, b)
      if n.PlacedScrollX != MathF.Truncate(n.PlacedScrollX)
        || n.PlacedScrollY != MathF.Truncate(n.PlacedScrollY) { ex.ScrollFractional = true }
      let rec = ScrollTransform(n, ctx.Tr, ownerId)
      sx = rec.TX
      sy = rec.TY
      childCtx.Tr = frame.AddTransform(rec)
      SyncCtxTr(ref childCtx)
      if ed {
        let vRec = ScrollTransform(n, ctx.Tr, ownerId, true)
        vy = vRec.TY
        vertTr = frame.AddTransform(vRec)
      }
      frame.EndChunk()
    }
    var edB ConservativeBounds
    if ed {
      if n.EditorShowLineNumbers {
        SetTr(vertTr)
        BeginCh(ownerId, SceneSubRect(b.X, b.Y + vy, b.Width, b.Height))
        PaintEditorContent(n, op, vertTr, true, ctx.Tr)
        frame.EndChunk()
      }
      edB = TextEditorContentBounds(n)
      if !edB.IsEmpty {
        SetTr(childCtx.Tr)
        BeginCh(ownerId, SceneSubRect(edB.X + sx, edB.Y + sy, edB.Width, edB.Height))
        childCtx.RectClip = AddRC(edB, ctx.Tr, ctx.RectClip)
        childCtx.ClipDepth++
        childCtx.Clip = ClipB(ctx.Clip, XformB(edB, FrameTr(ctx.Tr, true)))
        cs.Clips++
        PaintEditorContent(n, op, childCtx.Tr, false, -1, vertTr)
        frame.EndChunk()
      }
      edEnd = frame.ChunkCount
    }
    if !ed || !edB.IsEmpty {
      let children = Stacking.Children(n)
      let blocks = !ed && Object.ReferenceEquals(children, n.Children) ? n.SubtreeChildBlocks : nil
      let blkArr = blocks != nil && blocks.Length == ((children.Count + 31) >> 5) ? blocks : nil
      for idx in 0 ... (blkArr != nil ? blkArr.Length : children.Count) {
        var (start, end) = (idx, idx + 1)
        if let ba = blkArr {
          start = idx << 5
          end = Math.Min(children.Count, start + 32)
          let blk = ba[idx]
          let wb = childCtx.TrId ? SceneSubToBounds(blk) : XformB(SceneSubToBounds(blk), childCtx.WTr)
          if blk.W < 0.0F || blk.H < 0.0F || IsDisjoint(wb, childCtx.Clip) {
            cs.Skipped += end - start
            continue
          }
        }
        for i in start ... end {
          let child = children[i]
          if child.IsPortal { continue }
          var c = childCtx
          c.Sib = i
          if ed && child.EditorSlotBlock {
            c.Tr = vertTr
            SyncCtxTr(ref c)
          }
          CompileNode(child, c)
        }
      }
    }
    if ed && !edB.IsEmpty {
      SetTr(ctx.Tr)
      BeginCh(ownerId, b, false)
      let _ = AddRC(edB, ctx.Tr, ctx.RectClip, false)
      frame.EndChunk()
    }
  }

  private func HasActiveScrollbars(n Node) bool ->
    (n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll || n.Kind == NodeKind.Editor)
      && (scrollbarAlpha(n, true) > 0.0F || scrollbarAlpha(n, false) > 0.0F || ScrollState.HasOverscroll(n))

  private func EmitOverscrollEdge(
    bounds ConservativeBounds, cx float32, cy float32, rx float32, ry float32,
    strength float32, ownerOp float32, tr int32) bool {
    if bounds.IsEmpty || rx <= 0.0F || ry <= 0.0F || strength <= 0.002F || ownerOp <= 0.0F { return false }
    let start = frame.GradientStopCount
    let alpha = Math.Clamp(strength * 0.34F * ownerOp, 0.0F, 1.0F)
    frame.AddGradientStop(GradientStopRecord{
      Offset: 0.0F,
      Color: Color.FromNormalized(0.56F, 0.74F, 1.0F, alpha).ToPackedRgba(),
    })
    frame.AddGradientStop(GradientStopRecord{
      Offset: 1.0F,
      Color: Color.FromNormalized(0.56F, 0.74F, 1.0F, 0.0F).ToPackedRgba(),
    })
    frame.AddRadialGradient(RadialGradientRecord{
      Bounds: bounds, CenterX: cx, CenterY: cy, RadiusX: rx, RadiusY: ry,
      StopStart: start, StopCount: 2, Opacity: 1.0F, TransformIndex: tr,
    })
    return true
  }

  private func EmitOverscrollGlow(n Node, b ConservativeBounds, ownerOp float32, tr int32) bool {
    if !ScrollState.TryOverscroll(n, out var ot, out var ob, out var ol, out var or_) { return false }
    let pad = PadB(n, b)
    if pad.IsEmpty { return false }
    var any = false
    if ot > 0.002F {
      let depth = MathF.Min(pad.Height * 0.35F, 12.0F + 38.0F * ot)
      let strip = SceneSubRect(pad.X, pad.Y, pad.Width, depth)
      any = EmitOverscrollEdge(strip, pad.X + pad.Width * 0.5F, pad.Y - depth * 0.15F,
        pad.Width * 0.68F, depth * 1.15F, ot, ownerOp, tr) || any
    }
    if ob > 0.002F {
      let depth = MathF.Min(pad.Height * 0.35F, 12.0F + 38.0F * ob)
      let strip = SceneSubRect(pad.X, pad.Bottom - depth, pad.Width, depth)
      any = EmitOverscrollEdge(strip, pad.X + pad.Width * 0.5F, pad.Bottom + depth * 0.15F,
        pad.Width * 0.68F, depth * 1.15F, ob, ownerOp, tr) || any
    }
    if ol > 0.002F {
      let depth = MathF.Min(pad.Width * 0.35F, 12.0F + 38.0F * ol)
      let strip = SceneSubRect(pad.X, pad.Y, depth, pad.Height)
      any = EmitOverscrollEdge(strip, pad.X - depth * 0.15F, pad.Y + pad.Height * 0.5F,
        depth * 1.15F, pad.Height * 0.68F, ol, ownerOp, tr) || any
    }
    if or_ > 0.002F {
      let depth = MathF.Min(pad.Width * 0.35F, 12.0F + 38.0F * or_)
      let strip = SceneSubRect(pad.Right - depth, pad.Y, depth, pad.Height)
      any = EmitOverscrollEdge(strip, pad.Right + depth * 0.15F, pad.Y + pad.Height * 0.5F,
        depth * 1.15F, pad.Height * 0.68F, or_, ownerOp, tr) || any
    }
    return any
  }

  private func EmitScrollbarAxis(n Node, vert bool, ownerOp float32, tr int32) bool {
    let alpha = scrollbarAlpha(n, vert)
    if alpha <= 0.0F { return false }
    guard let desc = effectiveScrollbar(n, vert) else { return false }
    var geom ScrollThumbGeometry
    if !(vert ? verticalScrollThumb(n, out geom) : horizontalScrollThumb(n, out geom)) { return false }
    let act = ScrollActivityStates.TryGet(n)
    let axis = vert ? act?.Vertical : act?.Horizontal
    let (hov, effOp) = (axis?.Hovered == true, ownerOp * alpha)
    let trkR = MathF.Min(float32(desc.Radius ?? (desc.Thickness * 0.5)),
      MathF.Min(geom.TrackBounds.W, geom.TrackBounds.H) * 0.5F)
    let trackOk = EmitBox(SceneSubToBounds(geom.TrackBounds), trkR, trkR, trkR, trkR,
      hov ? (desc.TrackHoverColor ?? desc.TrackColor) : desc.TrackColor, effOp, tr)
    var thumb = geom.Bounds
    if let exp = desc.ThumbThickness {
      let tw = MathF.Min(float32(exp), vert ? thumb.W : thumb.H)
      if vert {
        thumb.X += (thumb.W - tw) * 0.5F
        thumb.W = tw
      } else {
        thumb.Y += (thumb.H - tw) * 0.5F
        thumb.H = tw
      }
    }
    let thumbCol = axis?.ThumbPressed == true
      ? (desc.ThumbActiveColor ?? desc.ThumbHoverColor ?? desc.ThumbColor)
      : hov ? (desc.ThumbHoverColor ?? desc.ThumbColor) : desc.ThumbColor
    let thR = MathF.Min(float32(desc.Radius ?? ((desc.ThumbThickness ?? desc.Thickness) * 0.5)),
      MathF.Min(thumb.W, thumb.H) * 0.5F)
    return EmitBox(SceneSubToBounds(thumb), thR, thR, thR, thR, thumbCol, effOp, tr) || trackOk
  }

  private func CompileScrollbars(
    n Node, ownerId uint64, b ConservativeBounds, ctx SceneSubCtx,
    tr int32, activeChain int32, ownerClip int32, ownerOp float32, out hadVis bool) int32 {
    hadVis = false
    if !HasActiveScrollbars(n) { return -1 }
    let pClip = ownerClip >= 0 ? ownerClip : ctx.RectClip
    SetClip(activeChain)
    SetTr(tr)
    let chunk = BeginCh(ownerId, b)
    let _ = AddRC(b, tr, pClip)
    cs.Clips++
    let g = EmitOverscrollGlow(n, b, ownerOp, tr)
    let h = EmitScrollbarAxis(n, false, ownerOp, tr)
    hadVis = EmitScrollbarAxis(n, true, ownerOp, tr) || h || g
    let _ = AddRC(b, tr, pClip, false)
    frame.EndChunk()
    SetClip(ctx.Chain)
    return chunk
  }

  private func EmitBackdropBlur(
    n Node, ownerId uint64, b ConservativeBounds, op float32,
    tr int32, axisAligned bool, ctx SceneSubCtx) {
    FrameTrs(tr, out var worldTr, out var noScrollTr)
    let vis = ClipB(XformB(b, worldTr), ctx.Clip)
    if vis.IsEmpty { return }
    var clipChain = ctx.Chain
    if HasRadius(n, b) || !axisAligned {
      clipChain = ResolveRoundedOverflowClip(n, b, b, tr, clipChain, true)
      if clipChain < 0 { return }
    }
    let sigma = n.BackdropBlur * MathF.Sqrt(MathF.Abs(noScrollTr.A * noScrollTr.D - noScrollTr.B * noScrollTr.C))
    let cap = ClipB(vis.Inflate(sigma * 3.0F), ctx.Clip)
    let (ox, oy, ew, eh) = SceneSubPixelExtent(cap.X, cap.Y, cap.Right, cap.Bottom)
    SetClip(clipChain)
    frame.AddBackdropBlur(BackdropBlurRecord{
      Bounds: vis, PaintBounds: XformB(b, noScrollTr),
      OriginX: ox, OriginY: oy, ExtentWidth: ew, ExtentHeight: eh,
      Opacity: op, Sigma: sigma, TransformIndex: frame.ActiveTransformIndex,
      OffscreenTargetId: ResourceId{
        Kind: SceneResourceKind.OffscreenTarget, LogicalId: ownerId | BackdropBlurMaskBit, Version: 1uL,
      },
    })
    SetClip(ctx.Chain)
  }

  private func HasReplacesBackdropDescendant(n Node) bool {
    if !ShaderProgram.HasReplacesBackdropPrograms { return false }
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.IsPortal || c.Retired || c.Display == Display.None
        || c.Visibility == Visibility.Hidden { continue }
      if NodeShader(c)?.Program.ReplacesBackdrop == true || HasReplacesBackdropDescendant(c) { return true }
    }
    return false
  }

  private func EmitIsolationLayerBegin(
    n Node, ownerId uint64, sub VulkanSceneLayerCoverage, localOp float32,
    isoBlend bool, combinesEB bool, fx Shader?, ctx SceneSubCtx,
    out mainRec LayerRecord, out outerRec LayerRecord) {
    outerRec = LayerRecord{}
    SetClip(ctx.Chain)
    mainRec = MakeLayerRecord(ownerId, sub, combinesEB ? 1.0F : localOp,
      !combinesEB && isoBlend ? n.BlendMode : BlendMode.Normal, fx)
    if fx?.EffectiveBackdropOutset > 0.0F { mainRec.ParentClipLayerId = ctx.OvLayer }
    if combinesEB {
      outerRec = MakeLayerRecord(ownerId, sub, localOp, n.BlendMode, nil)
      if (mainRec.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u {
        mainRec.Flags |= uint32(LayerRecordFlags.BorrowsParentBackdrop)
        outerRec.OriginX = mainRec.OriginX
        outerRec.OriginY = mainRec.OriginY
        outerRec.ExtentWidth = mainRec.ExtentWidth
        outerRec.ExtentHeight = mainRec.ExtentHeight
      }
      frame.AddLayerBegin(outerRec)
    }
    frame.AddLayerBegin(mainRec)
  }

  private func EmitGeneratorEffectNode(
    n Node, slot int32, ownerId uint64, chunk int32, firstDraw int32,
    sub VulkanSceneLayerCoverage, ownWorld ConservativeBounds, ownWorldTrKey uint64,
    localOp float32, isoBlend bool, gen Shader, ovChain int32, ovPF SceneSubOvClip,
    padB ConservativeBounds, tr int32, ctx SceneSubCtx) {
    let blendRec = isoBlend ? MakeLayerRecord(ownerId, sub, localOp, n.BlendMode, nil) : LayerRecord{}
    if isoBlend { frame.AddLayerBegin(blendRec) }
    SetClip(ovChain)
    let rectClip = ovPF.BothAxes && ovPF.RectOk
    if rectClip {
      let _ = AddRC(padB, tr, ctx.RectClip)
      cs.Clips++
    }
    frame.AddGeneratorEffect(
      MakeLayerRecord(ownerId, sub, isoBlend ? 1.0F : localOp, BlendMode.Normal, gen))
    if rectClip { let _ = AddRC(padB, tr, ctx.RectClip, false) }
    if isoBlend {
      SetClip(ctx.Chain)
      frame.AddLayerEnd(blendRec)
    }
    frame.EndChunk()
    cs.Emitted++
    RecordVisitAndComp(slot, true, ownWorld, frame.Chunks[chunk].ContentKey, ownWorldTrKey, ctx, firstDraw)
  }
}

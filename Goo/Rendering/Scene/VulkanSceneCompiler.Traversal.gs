package Goo

import System

internal partial class VulkanSceneCompiler {
  private func SyncContextTransform(ref context VulkanSceneTraversalContext) {
    if context.ParentTransformIndex < 0 {
      let identity = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      context.ParentWorldTransform = identity
      context.ParentWorldTransformKey = TransformKey(identity)
      context.ParentNoScrollTransformKey = 0uL
      context.ParentTransformIdentity = true
      return
    }
    ResolveCompilerFrameTransforms(context.ParentTransformIndex, out var world, out var noScroll)
    context.ParentWorldTransform = world
    context.ParentWorldTransformKey = TransformKey(world)
    context.ParentNoScrollTransformKey = TransformKey(noScroll)
    context.ParentTransformIdentity = world.B == 0.0F && world.C == 0.0F
      && world.A == 1.0F && world.D == 1.0F && world.TX == 0.0F && world.TY == 0.0F
  }

  private func SyncContextClipChain(ref context VulkanSceneTraversalContext) {
    context.ParentClipChainDigest = context.ParentPathClipChainId > 0
      ? frame.ClipChainContentDigest(context.ParentPathClipChainId) : 0uL
  }

  private func ExpandedCullOwnBounds(
    node Node,
    bounds ConservativeBounds,
    shadowEligible bool,
    shaderEffect Shader?) ConservativeBounds {
      var result = ExpandedChunkBounds(node, bounds, shadowEligible)
      if node.BackdropBlur > 0.0F {
        let blurBounds = bounds.Inflate(node.BackdropBlur * BackdropBlurSigmaRadius)
        result = result.IsEmpty ? blurBounds : unionVulkanSceneBounds(result, blurBounds)
      }
      if let effect = shaderEffect {
        let outset = effect.EffectiveBackdropOutset
        if outset > 0.0F {
          let effectBounds = bounds.Inflate(outset)
          result = result.IsEmpty ? effectBounds : unionVulkanSceneBounds(result, effectBounds)
        }
      }
      return result
    }

  private func IsNodeImageSettled(node Node) bool ->
    (node.Kind != NodeKind.Image
        || (if node.HasGpuSurfaceState { imageScene?.IsGpuSurfaceSettled(GpuSurfaceLayouts.Binding(node)) != false }
            else { imageScene?.IsBindingSettled(ImageLayouts.Binding(node)) != false }))
      && (!node.HasBackgroundImageState
        || imageScene?.IsBindingSettled(BackgroundImageLayouts.Binding(node)) != false)
      && (node.Kind != NodeKind.Shape
        || node.ShapePainter?.AreImagesSettled(imageScene) != false)

  private func MixHashValue(hash uint64, value uint64) uint64 -> (hash ^ value) * PathHashPrime

  private func ComputeNodePreTransformSignature(localSignature uint64, siblingOrdinal int32) uint64 ->
    MixHashValue(MixHashValue(PathHashOffset, localSignature), uint64(siblingOrdinal))

  private func ComputeNodeWorldSignature(
    preTransformSig uint64,
    worldTransformKey uint64,
    parentClipChainId int32,
    parentClipChainDigest uint64) uint64 {
      var sig = MixHashValue(preTransformSig, worldTransformKey)
      if parentClipChainId > 0 { sig = MixHashValue(sig, parentClipChainDigest) }
      return sig
    }

  private func RecordNodeVisitDamage(
    slot int32,
    hasVisualDraws bool,
    worldBounds ConservativeBounds,
    localSignature uint64,
    worldTransformKey uint64,
    context VulkanSceneTraversalContext,
    firstDrawOrdinal int32,
    precise ConservativeBounds? = nil) {
      let clippedVisible = hasVisualDraws
        ? IntersectBounds(IntersectBounds(worldBounds, context.ActiveClipBounds), frame.ViewportBounds)
        : ConservativeBounds{}
      let preTransformSig = ComputeNodePreTransformSignature(localSignature, context.SiblingOrdinal)
      let worldSig = ComputeNodeWorldSignature(preTransformSig, worldTransformKey,
        context.ParentPathClipChainId, context.ParentClipChainDigest)
      paintCache.RecordVisitDamage(slot, !clippedVisible.IsEmpty, clippedVisible,
        worldSig, preTransformSig, firstDrawOrdinal, precise)
    }

  private func UnionChunkTextBounds(
    chunkIndex int32,
    transformIndex int32,
    worldBounds ConservativeBounds,
    ref hasVisualDraws bool) ConservativeBounds {
      if chunkIndex < 0 || frame.Chunks[chunkIndex].TextBounds.IsEmpty { return worldBounds }
      let scroll = frame.ScrollOffset(transformIndex)
      let rawText = frame.Chunks[chunkIndex].TextBounds
      let textBounds = ConservativeBounds{
        X: rawText.X - scroll.X, Y: rawText.Y - scroll.Y,
        Width: rawText.Width, Height: rawText.Height,
      }
      let combined = hasVisualDraws ? unionVulkanSceneBounds(worldBounds, textBounds) : textBounds
      hasVisualDraws = true
      return combined
    }

  private func BuildSelfContextKey(
    node Node,
    bounds ConservativeBounds,
    opacity float32,
    context VulkanSceneTraversalContext,
    matchesParentOverflow bool) uint64 {
      var key = PathHashOffset
      key = MixHashValue(key, uint64(uint32(BitConverter.SingleToInt32Bits(opacity))))
      key = MixHashValue(key, context.ParentAxisAligned ? 1uL : 0uL)
      key = MixHashValue(key, context.ParentRectClipDepth >= MaxRectClipDepth ? 1uL : 0uL)
      key = MixHashValue(key, context.ParentIsolation ? 1uL : 0uL)
      key = MixHashValue(key, context.ExactCullContextSafe ? 1uL : 0uL)
      key = MixHashValue(key, blendModeSupported ? 1uL : 0uL)
      key = MixHashValue(key, matchesParentOverflow ? 1uL : 0uL)
      key = MixHashValue(key, context.RoundedOverflowOwner != nil ? 1uL : 0uL)
      key = MixHashValue(key, node.Kind == NodeKind.Shape ? (node.Dashes?.Revision ?? 0uL) : 0uL)
      if node.Kind == NodeKind.Image {
        let stateKey = if node.HasGpuSurfaceState {
          imageScene?.GpuSurfaceStateKey(GpuSurfaceLayouts.Binding(node)) ?? 0uL
        } else {
          imageScene?.BindingStateKey(ImageLayouts.Binding(node)) ?? 0uL
        }
        key = MixHashValue(key, stateKey)
      }
      if node.HasBackgroundImageState {
        key = MixHashValue(key, imageScene?.BindingStateKey(BackgroundImageLayouts.Binding(node)) ?? 0uL)
      }
      if node.Kind == NodeKind.Shape {
        if let painter = node.ShapePainter && painter.HasImages {
          key = MixHashValue(key, painter.ImageBindingStateKey(imageScene))
        }
      }
      if context.ParentTransformIndex >= 0 {
        let clipsX = node.OverflowX != Overflow.Visible
        let clipsY = node.OverflowY != Overflow.Visible
        let transformDependentSelf = node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry
          || node.Kind == NodeKind.Editor || node.Kind == NodeKind.Shape
          || node.HasClipPath || node.HasOverflowFade || clipsX != clipsY
          || (clipsX && clipsY && HasRadius(node, bounds))
        if transformDependentSelf { key = MixHashValue(key, context.ParentNoScrollTransformKey) }
      }
      if node.HasOverflowFade && (node.OverflowX == Overflow.Scroll || node.OverflowY == Overflow.Scroll) {
        let paddingBounds = PaddingEdgeBounds(node, bounds)
        let sbBounds = ScrollbarViewportBounds(node, paddingBounds)
        let fadeBox = sbBounds.IsEmpty ? paddingBounds : sbBounds
        let _ = ResolveEffectiveOverflowFade(node, fadeBox, out var ft, out var fr, out var fb, out var fl)
        key = MixHashValue(key, uint64(uint32(BitConverter.SingleToInt32Bits(ft))))
        key = MixHashValue(key, uint64(uint32(BitConverter.SingleToInt32Bits(fr))))
        key = MixHashValue(key, uint64(uint32(BitConverter.SingleToInt32Bits(fb))))
        key = MixHashValue(key, uint64(uint32(BitConverter.SingleToInt32Bits(fl))))
      }
      if context.ParentPathClipChainId > 0 { key = MixHashValue(key, context.ParentClipChainDigest) }
      return key
    }

  private func BuildSubtreeSliceKey(
    node Node,
    opacity float32,
    effectiveClip ConservativeBounds,
    fullyUnclipped bool,
    context VulkanSceneTraversalContext) SubtreeSliceKey {
      var flags uint32 = 0u
      if context.ParentAxisAligned { flags |= SubtreeSliceFlagAxisAligned }
      if context.ParentRectClipDepth >= MaxRectClipDepth { flags |= SubtreeSliceFlagClipDepthExceeded }
      if context.ParentIsolation { flags |= SubtreeSliceFlagIsolation }
      if context.ExactCullContextSafe { flags |= SubtreeSliceFlagExactCullSafe }
      if context.RoundedOverflowOwner != nil { flags |= SubtreeSliceFlagRoundedOverflow }
      if blendModeSupported { flags |= SubtreeSliceFlagBlendSupported }
      if fullyUnclipped { flags |= SubtreeSliceFlagFullyUnclipped }
      return SubtreeSliceKey{
        MountGeneration: node.MountGeneration,
        PaintVersion: node.ScenePaintVersion,
        OpacityBits: uint32(BitConverter.SingleToInt32Bits(opacity)),
        Flags: flags,
        SiblingOrdinal: context.SiblingOrdinal,
        ParentPathClipChainId: context.ParentPathClipChainId,
        WorldTransformKey: fullyUnclipped ? 0uL : context.ParentWorldTransformKey,
        NoScrollTransformKey: context.ParentNoScrollTransformKey,
        ParentClipChainDigest: context.ParentClipChainDigest,
        RoundedOverflowVersion: context.RoundedOverflowOwner?.ScenePaintVersion ?? 0uL,
        EffectiveClip: fullyUnclipped ? ConservativeBounds{} : effectiveClip,
        SubtreeBounds: node.SubtreeBounds,
      }
    }

  private func ReplaySelfCacheHit(
    node Node,
    slot int32,
    ownerId uint64,
    opacity float32,
    ownWorldBounds ConservativeBounds,
    ownWorldTransformKey uint64,
    preflightBothAxes bool,
    context VulkanSceneTraversalContext,
    setTransformLimit bool) {
      let entry = paintCache.EntryAt(slot)
      paintCache.MarkHit()
      if entry.IsTextNode { IncrementRetainedTextCounter(ref retainedTextHitCount) }
      if setTransformLimit {
        frame.SetTransformNodeLimit(Math.Max(lastResult.VisibleNodeCount, visibleNodeCount))
      }
      let hitFirstDraw = frame.DrawRefCount
      paintCache.ReplayPre(slot, frame, frameVersion,
        context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId,
        out var replayedTransform, out var replayedClip,
        out _, out var replayedOverflowChain,
        out var baseT, out var baseRC, out var baseCC, out var preChunkIdx)
      clipCount += entry.EmittedRectClips
      pathClipCount += entry.EmittedPathClips
      clipMaskCount = frame.ClipMaskCount
      clipChainCount = frame.ClipChainCount - 1
      emittedNodeCount++

      var hasVisualDraws = entry.HasVisualDraws
      let hitWorldBounds = UnionChunkTextBounds(preChunkIdx, replayedTransform, ownWorldBounds,
        ref hasVisualDraws)
      RecordNodeVisitDamage(slot, hasVisualDraws, hitWorldBounds, entry.LocalContentSignature,
        ownWorldTransformKey, context, hitFirstDraw)
      paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, hitFirstDraw)

      if node.Children.Count != 0 {
        var childClipBounds = context.ActiveClipBounds
        if !entry.ChildClipBounds.IsEmpty {
          let childLocalTr = replayedTransform == context.ParentTransformIndex
            ? context.ParentWorldTransform : ResolveCompilerFrameTransform(replayedTransform, true)
          childClipBounds = IntersectBounds(childClipBounds,
            TransformCompilerBounds(entry.ChildClipBounds, childLocalTr))
        }
        var childContext = context
        childContext.ParentTransformIndex = replayedTransform
        childContext.ParentRectClipIndex = replayedClip
        childContext.ParentOpacity = opacity
        childContext.ParentAxisAligned = entry.ChildAxisAligned
        childContext.ParentRectClipDepth = context.ParentRectClipDepth
          + (replayedClip != context.ParentRectClipIndex ? 1 : 0)
        childContext.ParentPathClipChainId = replayedOverflowChain
        childContext.ParentIsolation = context.ParentIsolation || node.HasTransformState
          || node.HasClipPath || preflightBothAxes || node.OverflowX != Overflow.Visible
          || node.OverflowY != Overflow.Visible
        if entry.SetsRoundedOverflow {
          childContext.RoundedOverflowOwner = node
          childContext.RoundedOverflowTransformIndex = replayedTransform
        }
        childContext.ExactCullContextSafe = entry.ChildExactCullSafe
        childContext.ActiveClipBounds = childClipBounds
        if replayedTransform != context.ParentTransformIndex { SyncContextTransform(ref childContext) }
        if replayedOverflowChain != context.ParentPathClipChainId { SyncContextClipChain(ref childContext) }
        CompileContentChildren(node, childContext, ownerId, false, opacity, true)
      }
      paintCache.ReplayPost(slot, frame, frameVersion, replayedTransform,
        baseT, baseRC, baseCC,
        context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId)
      frame.SetActiveClipChain(context.ParentPathClipChainId)
    }

  private func CompileNode(node Node, context VulkanSceneTraversalContext) {
    let sliceCandidate = (node.Fiber != nil || node.Children.Count >= 8)
      && node.SubtreeCullable
      && !node.HasVisualTransform
      && node.Kind != NodeKind.Editor
      && !node.Retired && node.Display != Display.None && node.Visibility != Visibility.Hidden
    if !sliceCandidate {
      subtreeSliceCache.InvalidateNode(node, paintCache)
      CompileNodeCore(node, context)
      return
    }
    let opacity = EffectiveOpacity(context.ParentOpacity, node.Opacity)
    let sub = node.SubtreeBounds
    if opacity <= 0.0F || sub.W < 0.0F || sub.H < 0.0F {
      subtreeSliceCache.InvalidateNode(node, paintCache)
      CompileNodeCore(node, context)
      return
    }
    let subBounds = ConservativeBounds{ X: sub.X, Y: sub.Y, Width: sub.W, Height: sub.H }
    let worldSub = context.ParentTransformIdentity
      ? subBounds : TransformCompilerBounds(subBounds, context.ParentWorldTransform)
    if DisjointFromClip(worldSub, context.ActiveClipBounds) {
      skippedNodeCount = skippedNodeCount + 1
      return
    }
    let effectiveClip = IntersectBounds(worldSub, context.ActiveClipBounds)
    let visClip = IntersectBounds(context.ActiveClipBounds, frame.ViewportBounds)
    let fullyUnclipped = context.ParentAxisAligned
      && !visClip.IsEmpty
      && worldSub.X >= visClip.X && worldSub.Y >= visClip.Y
      && worldSub.Right <= visClip.Right && worldSub.Bottom <= visClip.Bottom
    let sliceKey = BuildSubtreeSliceKey(node, opacity, effectiveClip, fullyUnclipped, context)
    let peekSlot = paintCache.PeekSlot(node)
    if peekSlot >= 0 && !node.SceneSubtreeDirty && !node.SceneContentDirty
      && !node.SceneResourcesDirty && textScene?.ScaleChanged != true {
      if subtreeSliceCache.TryReplay(
        peekSlot, sliceKey, worldSub,
        context.ParentWorldTransform.TX, context.ParentWorldTransform.TY,
        context.ParentWorldTransformKey, context.ParentClipChainDigest,
        frame, frameVersion,
        context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId,
        paintCache, textScene, imageScene,
        ref visibleNodeCount, ref emittedNodeCount, ref skippedNodeCount,
        ref clipCount, ref scrollNodeCount, ref retainedTextHitCount,
        lastResult.VisibleNodeCount) {
        return
      }
    }
    let captureStart = subtreeSliceCache.BeginCapture(frame, paintCache,
      visibleNodeCount, emittedNodeCount, skippedNodeCount, clipCount, scrollNodeCount,
      unsupportedNodeCount + unsupportedPrimitiveCount + unsupportedDetailCount,
      nonCacheableSubtreeNodeCount, context.ParentTransformIndex, context.ParentRectClipIndex)
    CompileNodeCore(node, context)
    let captureSlot = paintCache.PeekSlot(node)
    if captureSlot >= 0 && !node.Retired && node.SubtreeCullable && !node.SceneSubtreeDirty {
      let unsupportedAfter = unsupportedNodeCount + unsupportedPrimitiveCount + unsupportedDetailCount
      subtreeSliceCache.Capture(
        captureSlot, sliceKey, worldSub,
        context.ParentWorldTransform.TX, context.ParentWorldTransform.TY,
        context.ParentWorldTransformKey, captureStart, frame, paintCache,
        visibleNodeCount - captureStart.VisibleNodesStart,
        emittedNodeCount - captureStart.EmittedNodesStart,
        skippedNodeCount - captureStart.SkippedNodesStart,
        clipCount - captureStart.ClipCountStart,
        scrollNodeCount - captureStart.ScrollNodesStart,
        unsupportedAfter, nonCacheableSubtreeNodeCount, textScene?.ResourceDeferred == true)
    } else if captureSlot >= 0 {
      subtreeSliceCache.InvalidateSlot(captureSlot)
    }
  }

  private func CompileNodeCore(node Node, context VulkanSceneTraversalContext) {
    frame.SetActiveClipChain(context.ParentPathClipChainId)
    frame.SetActiveTransform(context.ParentTransformIndex)
    if node.Retired || node.Display == Display.None || node.Visibility == Visibility.Hidden {
      skippedNodeCount = skippedNodeCount + 1
      return
    }
    let opacity = EffectiveOpacity(context.ParentOpacity, node.Opacity)
    if opacity <= 0.0F {
      skippedNodeCount = skippedNodeCount + 1
      return
    }

    let parentWorldTransform = context.ParentWorldTransform
    let hasVisualTransform = node.HasVisualTransform
    let ownWorldTransform = hasVisualTransform
      ? ComposeCompilerTransform(parentWorldTransform, CompilerTransform(node))
      : parentWorldTransform

    if node.SubtreeCullable {
      let sub = node.SubtreeBounds
      if sub.W >= 0.0F && sub.H >= 0.0F {
        let subBounds = ConservativeBounds{ X: sub.X, Y: sub.Y, Width: sub.W, Height: sub.H }
        let worldSub = !hasVisualTransform && context.ParentTransformIdentity
          ? subBounds : TransformCompilerBounds(subBounds, ownWorldTransform)
        if DisjointFromClip(worldSub, context.ActiveClipBounds) {
          skippedNodeCount = skippedNodeCount + 1
          return
        }
      }
    }

    let bounds = NodeBounds(node)
    let hasActiveScrollbars = HasActiveScrollbars(node)
    let scrolls = ScrollsContent(node)
    let ownWorldTransformKey = hasVisualTransform
      ? TransformKey(ownWorldTransform) : context.ParentWorldTransformKey

    let slot = paintCache.ResolveSlot(node, BackdropBlurMaskBit, subtreeSliceCache)
    paintCache.SetLayerReasons(slot, VulkanLayerPromotionReasons.None)
    let ownerId = paintCache.EntryOwnerId(slot)
    let dirtyBefore = node.SceneContentDirty
    if node.Kind == NodeKind.Image || node.HasBackgroundImageState || node.Kind == NodeKind.Shape
      || node.HasVectorState || scrolls || hasActiveScrollbars || node.Kind == NodeKind.Editor {
      nonCacheableSubtreeNodeCount++
    }

    if !dirtyBefore && !node.SceneResourcesDirty && !scrolls && !hasActiveScrollbars
      && node.Kind != NodeKind.Editor
      && (!node.SceneSubtreeDirty
        || !(node.OverflowX != Overflow.Visible && node.OverflowY != Overflow.Visible && HasRadius(node, bounds))) {
        let opacityBits = uint32(BitConverter.SingleToInt32Bits(opacity))
        if paintCache.IsFastCacheCandidate(slot, node, bounds, opacityBits, out var localExpanded)
          && (node.Kind != NodeKind.Text || !IntersectBounds(bounds, context.ActiveClipBounds).IsEmpty) {
            let ownWorldBounds = !hasVisualTransform && context.ParentTransformIdentity
              ? localExpanded : TransformCompilerBounds(localExpanded, ownWorldTransform)
            let preflightBothAxes = node.OverflowX != Overflow.Visible && node.OverflowY != Overflow.Visible
            if preflightBothAxes && IntersectBounds(ownWorldBounds, context.ActiveClipBounds).IsEmpty {
              skippedNodeCount = skippedNodeCount + 1
              return
            }
            if IsNodeImageSettled(node) {
              let matchesParentOverflow = context.RoundedOverflowOwner != nil
                && MatchesRoundedOverflow(node, bounds, context.ParentTransformIndex, context)
              let contextKey = BuildSelfContextKey(node, bounds, opacity, context, matchesParentOverflow)
              if paintCache.IsSelfCacheMatch(slot, node, bounds, opacityBits, contextKey,
                context.ParentPathClipChainId, frame.ClipChainCount,
                textScene, imageScene, out _) {
                  if ConsumeNodeState { node.SceneSubtreeDirty = false }
                  visibleNodeCount = visibleNodeCount + 1
                  if node.ScrollX != 0.0F || node.ScrollY != 0.0F { scrollNodeCount = scrollNodeCount + 1 }
                  ReplaySelfCacheHit(node, slot, ownerId, opacity, ownWorldBounds,
                    ownWorldTransformKey, preflightBothAxes, context, false)
                  return
                }
            }
          }
      }

    let localOpacity = EffectiveOpacity(1.0F, node.Opacity)
    let shaderEffect = styleMaskHas(node.AppliedMask, StyleField.Shader) ? node.Shader : nil
    let generatorEffect = shaderEffect?.SourceIndependent ?? false
    let hasLocalOpacityChildren = localOpacity < 1.0F && Portals.SourceChildCount(node) != 0
    let isolatesOpacity = (hasLocalOpacityChildren
      && OpacityRequiresIsolation(node, bounds, hasActiveScrollbars))
      || (localOpacity < 1.0F && (node.Kind == NodeKind.Shape || node.HasVectorState) && OwnOutsetPaintLayerCount(node) > 1)
    let isolatesBlend = blendModeSupported && BlendModeSupported(node.BlendMode)
      && node.BlendMode != BlendMode.Normal
    let combinesEffectAndBlend = shaderEffect != nil && isolatesBlend
    let isolates = isolatesOpacity || isolatesBlend || shaderEffect != nil
    let shadowEligible = ShadowContextSupported(node)
    let ownExpandedBounds = ExpandedCullOwnBounds(node, bounds, shadowEligible, shaderEffect)
    let ownWorldBounds = !hasVisualTransform && context.ParentTransformIdentity
      ? ownExpandedBounds : TransformCompilerBounds(ownExpandedBounds, ownWorldTransform)

    let preflightBothAxes = node.Kind == NodeKind.Editor
      || (node.OverflowX != Overflow.Visible && node.OverflowY != Overflow.Visible)
    if preflightBothAxes && !hasActiveScrollbars && !isolates
      && IntersectBounds(ownWorldBounds, context.ActiveClipBounds).IsEmpty {
        skippedNodeCount = skippedNodeCount + 1
        return
      }

    if ConsumeNodeState {
      node.SceneSubtreeDirty = false
      node.SceneContentDirty = false
    }
    let usesBackdrop = shaderEffect != nil
      && (shaderEffect.SamplesBackdrop || shaderEffect.Program.ReplacesBackdrop)
    if node.BackdropBlur > 0.0F || isolatesBlend || usesBackdrop {
      PreserveAncestorBackdropLayers(context.RoundedOverflowLayerId)
    }
    visibleNodeCount = visibleNodeCount + 1
    if node.ScrollX != 0.0F || node.ScrollY != 0.0F { scrollNodeCount = scrollNodeCount + 1 }

    if (node.Kind == NodeKind.Container || node.Kind == NodeKind.Button)
      && !node.HasVectorState && !hasActiveScrollbars && !isolates
      && node.BackgroundColor.A == uint8(0) && !HasBorderWidth(node, bounds)
      && node.BackgroundGradient == nil && !node.HasBackgroundImageState
      && !node.HasOutlineState && boxShadowCount(node.BoxShadows) == 0
      && !node.HasClipPath && node.OverflowX == Overflow.Visible && node.OverflowY == Overflow.Visible
      && !scrolls && !node.HasTransformState && !node.HasVisualTransform
      && node.BlendMode == BlendMode.Normal && shaderEffect == nil && node.BackdropBlur <= 0.0F {
        frame.BeginChunk(ownerId, frameVersion, bounds, false)
        frame.EndChunk()
        emittedNodeCount++
        paintCache.MarkHit()
        paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, 0uL, frame.DrawRefCount)
        paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, frame.DrawRefCount)
        if node.Children.Count != 0 {
          var childContext = context
          childContext.ParentOpacity = opacity
          childContext.ExactCullContextSafe = ExactCullContextForChildren(context.ExactCullContextSafe,
            node, false, context.ParentAxisAligned, VulkanRectOverflowClipPreflight{})
          CompileContentChildren(node, childContext, ownerId, false, opacity, true)
          frame.SetActiveClipChain(context.ParentPathClipChainId)
        }
        return
      }

    let earlyOverflowPreflight = PreflightRectOverflowClip(
      node, bounds, context.ParentAxisAligned, context.ParentRectClipDepth)
    if ExactTextClipCullEligible(node, bounds, context.ExactCullContextSafe,
      context.ParentAxisAligned, earlyOverflowPreflight) {
      if exactTextClipCullEnabled && !hasActiveScrollbars
        && IntersectBounds(bounds, context.ActiveClipBounds).IsEmpty {
          frame.BeginChunk(ownerId, frameVersion, bounds, false)
          frame.EndChunk()
          skippedNodeCount = skippedNodeCount + 1
          paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, 0uL, frame.DrawRefCount)
          return
        }
    }
    if StrictTextViewportCulled(node, bounds, context.ActiveClipBounds,
      context.ParentTransformIndex, context.ParentAxisAligned, context.ParentIsolation)
      && !hasActiveScrollbars {
      frame.BeginChunk(ownerId, frameVersion, bounds, false)
      frame.EndChunk()
      skippedNodeCount = skippedNodeCount + 1
      paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, 0uL, frame.DrawRefCount)
      return
    }

    let matchesParentOverflow = shaderEffect == nil
      && MatchesRoundedOverflow(node, bounds, context.ParentTransformIndex, context)
    let hasBorderWidth = HasBorderWidth(node, bounds)
    let roundedHasBacking = node.BackgroundColor.A > uint8(0) || hasBorderWidth
      || node.BackgroundGradient != nil || node.HasBackgroundImageState
    let roundedCandidate = earlyOverflowPreflight.HasRadius
      && (Portals.SourceChildCount(node) != 0 || hasActiveScrollbars)
    let hasReplacesBackdrop = roundedCandidate && HasReplacesBackdropDescendant(node)
    let roundedNeedsLayer = roundedCandidate && (hasReplacesBackdrop
      || (roundedHasBacking && RoundedCornerOverlapRequiresLayer(node, bounds, hasBorderWidth,
        scrolls, hasActiveScrollbars, ownWorldTransform, context.ActiveClipBounds)))
    let canSelfCache = !isolates && !roundedNeedsLayer && !scrolls && !hasActiveScrollbars
      && !node.HasVectorState && node.Kind != NodeKind.Editor && shaderEffect == nil && node.BackdropBlur <= 0.0F
      && IsNodeImageSettled(node)

    if canSelfCache && !dirtyBefore {
      let contextKey = BuildSelfContextKey(node, bounds, opacity, context, matchesParentOverflow)
      let opacityBits = uint32(BitConverter.SingleToInt32Bits(opacity))
      if paintCache.IsSelfCacheMatch(slot, node, bounds, opacityBits, contextKey,
        context.ParentPathClipChainId, frame.ClipChainCount, textScene, imageScene, out _) {
          ReplaySelfCacheHit(node, slot, ownerId, opacity, ownWorldBounds,
            ownWorldTransformKey, preflightBothAxes, context, true)
          return
        }
    }

    paintCache.InvalidateSelf(slot, out var wasText)
    if wasText { IncrementRetainedTextCounter(ref retainedTextInvalidationCount) }
    paintCache.MarkCompile()

    let unsupportedBefore = unsupportedNodeCount + unsupportedPrimitiveCount + unsupportedDetailCount
    let preOrigin = paintCache.CaptureSelfStart(slot, frame,
      context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId)
    let firstDrawOrdinal = frame.DrawRefCount

    let chunkBounds = ExpandedChunkBounds(node, bounds, shadowEligible)
    MarkUnsupportedNode(node)
    RecordUnsupportedFields(node, bounds)

    let rectClipsBefore = clipCount
    let pathClipsBefore = pathClipCount
    let chunk = frame.BeginChunk(ownerId, frameVersion, chunkBounds, true)
    let transform = AddNodeTransform(node, context.ParentTransformIndex)
    frame.SetActiveTransform(transform.Index)
    let axisAligned = context.ParentAxisAligned && transform.AxisAligned
    let subtreeBounds = isolates
      ? LayerSubtreeBounds(node, ResolveCompilerFrameTransform(context.ParentTransformIndex),
        context.ActiveClipBounds)
      : VulkanSceneLayerCoverage{}
    EmitBackdropBlur(node, ownerId, bounds, opacity, transform.Index, axisAligned, context)
    var layerRecord LayerRecord
    var outerLayerRecord LayerRecord
    var innerLayerRecord LayerRecord
    if isolates && !generatorEffect {
      EmitIsolationLayerBegin(node, ownerId, subtreeBounds, localOpacity, isolatesBlend,
        combinesEffectAndBlend, shaderEffect, context,
        out layerRecord, out outerLayerRecord, out innerLayerRecord)
    }
    let pathClipParent = isolates && !generatorEffect ? 0 : context.ParentPathClipChainId
    let pathClip = ResolvePathClip(node, bounds, transform.Index, pathClipParent)
    var activePathClipChainId = pathClipParent
    if node.HasClipPath && ClipPaths.Path(node).CommandCount != 0 {
      if pathClip.Emitted {
        activePathClipChainId = pathClip.ChainIndex
        pathClipCount = pathClipCount + 1
      } else {
        MarkPathClipUnsupported(node)
      }
    }
    let overflowPreflight = PreflightRectOverflowClip(
      node, bounds, axisAligned, context.ParentRectClipDepth)
    let clipsX = overflowPreflight.ClipsX
    let clipsY = overflowPreflight.ClipsY
    let bothAxes = overflowPreflight.BothAxes
    let hasRadius = overflowPreflight.HasRadius
    let paddingEdgeBounds = PaddingEdgeBounds(node, bounds)
    let scrollbarContentBounds = ScrollbarViewportBounds(node, paddingEdgeBounds)
    var overflowPathClipChainId = activePathClipChainId
    var roundedOverflowClip = false
    var mixedOverflowClip = false
    let selfMatchesParentOverflow = shaderEffect == nil
      && MatchesRoundedOverflow(node, bounds, transform.Index, context)
    let coincidentOverflow = hasRadius && !HasBorderWidth(node, bounds) && selfMatchesParentOverflow
    if coincidentOverflow {
      roundedOverflowClip = true
    } else if hasRadius {
      let roundedClip = ResolveRoundedOverflowClip(node, bounds, paddingEdgeBounds,
        transform.Index, activePathClipChainId)
      if roundedClip.Emitted {
        overflowPathClipChainId = roundedClip.ChainIndex
        roundedOverflowClip = true
      }
    } else if clipsX != clipsY {
      let mixedClip = ResolveMixedOverflowClip(node, paddingEdgeBounds, transform.Index,
        activePathClipChainId, clipsX)
      if mixedClip.Emitted {
        overflowPathClipChainId = mixedClip.ChainIndex
        mixedOverflowClip = true
      }
    }
    if let generator = shaderEffect {
      if generator.SourceIndependent {
        EmitGeneratorEffectNode(node, slot, ownerId, chunk, firstDrawOrdinal, subtreeBounds,
          ownWorldBounds, ownWorldTransformKey, localOpacity, isolatesBlend, generator,
          overflowPathClipChainId, overflowPreflight, paddingEdgeBounds, transform, context)
        return
      }
    }

    let contentOpacity = isolates ? 1.0F : opacity
    let roundedCompositeClipChainId = overflowPathClipChainId
    let roundedLayer = roundedOverflowClip && (!coincidentOverflow || activePathClipChainId != 0)
      && roundedNeedsLayer
    var promotionReasons = VulkanLayerPromotionReasons.None
    if isolatesOpacity { promotionReasons = VulkanLayerPromotionReasons(int32(promotionReasons) | int32(VulkanLayerPromotionReasons.Opacity)) }
    if isolatesBlend { promotionReasons = VulkanLayerPromotionReasons(int32(promotionReasons) | int32(VulkanLayerPromotionReasons.BlendMode)) }
    if shaderEffect != nil { promotionReasons = VulkanLayerPromotionReasons(int32(promotionReasons) | int32(VulkanLayerPromotionReasons.ShaderEffect)) }
    if node.BackdropBlur > 0.0F { promotionReasons = VulkanLayerPromotionReasons(int32(promotionReasons) | int32(VulkanLayerPromotionReasons.BackdropBlur)) }
    if roundedLayer {
      promotionReasons = VulkanLayerPromotionReasons(int32(promotionReasons)
        | int32(hasReplacesBackdrop ? VulkanLayerPromotionReasons.RoundedBackdrop : VulkanLayerPromotionReasons.RoundedCorner))
    }
    if promotionReasons != VulkanLayerPromotionReasons.None {
      paintCache.SetLayerReasons(slot, promotionReasons)
    }
    let backgroundInRoundedLayer = roundedLayer && !HasBorderWidth(node, bounds)
    let opaqueBorderedRoundedLayer = roundedLayer && !backgroundInRoundedLayer
      && node.Kind != NodeKind.Shape && node.Kind != NodeKind.Image
      && node.BackgroundColor.A == uint8(255) && contentOpacity >= 1.0F
      && node.BackgroundGradient == nil && !node.HasBackgroundImageState
      && boxShadowCount(node.BoxShadows) == 0
    let outerPathClipChainId = activePathClipChainId
    var roundedLayerRecord LayerRecord
    var roundedLayerIndex int32 = -1
    if roundedLayer {
      if node.Kind != NodeKind.Shape {
        frame.SetActiveClipChain(activePathClipChainId)
        if backgroundInRoundedLayer {
          PaintBoxShadows(node, bounds, contentOpacity, transform.Index, false)
        } else {
          PaintNodeBackground(node, bounds, contentOpacity, transform.Index, selfMatchesParentOverflow)
        }
      }
      let paintBounds = TransformCompilerBounds(paddingEdgeBounds,
        ResolveCompilerFrameTransform(transform.Index)).Inflate(1.0F)
      let layerBounds = VulkanSceneLayerCoverage{
        Bounds: IntersectBounds(context.ActiveClipBounds, paintBounds), PaintBounds: paintBounds,
      }
      roundedLayerRecord = MakeLayerRecord(ownerId, layerBounds, 1.0F, BlendMode.Normal, nil)
      roundedLayerRecord.ParentClipLayerId = isolates ? 0 : context.RoundedOverflowLayerId
      if (backgroundInRoundedLayer || opaqueBorderedRoundedLayer)
        && node.BackgroundColor.A == uint8(255) && contentOpacity >= 1.0F
        && node.BackgroundGradient == nil && !node.HasBackgroundImageState {
        roundedLayerRecord.Flags |= uint32(LayerRecordFlags.OpaqueBackground)
      }
      frame.SetActiveClipChain(0)
      roundedLayerIndex = frame.AddLayerBegin(roundedLayerRecord)
      if opaqueBorderedRoundedLayer {
        frame.AddSolidBox(SolidBoxRecord{
          Bounds: paddingEdgeBounds, Color: node.BackgroundColor.ToPackedRgba(),
          Opacity: 1.0F, TransformIndex: transform.Index,
        })
      }
      activePathClipChainId = 0
      overflowPathClipChainId = 0
    }
    var overflowFadeEmitted = false
    if (clipsX || clipsY) && node.HasOverflowFade && !(node.Kind == NodeKind.Text && node.TextTrimming == TextTrimming.Fade) {
      let fadeBox = scrollbarContentBounds.IsEmpty ? paddingEdgeBounds : scrollbarContentBounds
      let fadeClip = ResolveOverflowFadeClip(node, fadeBox, transform.Index, overflowPathClipChainId)
      if fadeClip.Emitted {
        overflowPathClipChainId = fadeClip.ChainIndex
        pathClipCount = pathClipCount + 1
        overflowFadeEmitted = true
      }
    }

    let shapeGeometry = node.Kind == NodeKind.Shape
      ? ShapeGeometry.Resolve(node,
        Rect{ X: bounds.X, Y: bounds.Y, W: bounds.Width, H: bounds.Height },
        PathDeviceScale(transform.Index))
      : ResolvedShapeGeometry{ Path: VectorPath.Empty }
    var shapePaintClip = false
    let nodeContentClipChainId = node.Kind == NodeKind.Shape
      ? overflowPathClipChainId : activePathClipChainId
    var paintPathClipChainId = nodeContentClipChainId
    if ShapePaintNeedsMask(node) {
      let shapeClip = ResolveShapePaintClip(node, bounds, shapeGeometry, transform.Index,
        nodeContentClipChainId)
      if shapeClip.Emitted {
        paintPathClipChainId = shapeClip.ChainIndex
        shapePaintClip = true
      } else {
        MarkShapePaintUnsupported(node)
      }
    }
    frame.SetActiveClipChain(paintPathClipChainId)
    if node.Kind != NodeKind.Shape && (!roundedLayer || backgroundInRoundedLayer) {
      PaintNodeBackground(node, bounds, contentOpacity, transform.Index,
        backgroundInRoundedLayer || selfMatchesParentOverflow, !backgroundInRoundedLayer)
      if !roundedLayer && node.Kind != NodeKind.Image && HasBorderWidth(node, bounds) {
        frame.SetActiveClipChain(activePathClipChainId)
        PaintBorder(node, bounds, contentOpacity, transform.Index, selfMatchesParentOverflow)
      }
    }
    var clipIndex int32 = -1
    var childClipDepth = context.ParentRectClipDepth
    if clipsX || clipsY {
      let pathDepthExceeded = activePathClipChainId >= 0 && activePathClipChainId < frame.ClipChainCount
        && (activePathClipChainId == 0 ? 0 : frame.ClipChains[activePathClipChainId].Depth) >= MaxPathClipDepth
      if bothAxes {
        if overflowPreflight.RectangularEmittable {
          clipIndex = frame.AddRectClipBegin(RectClipRecord{
            Bounds: paddingEdgeBounds, TransformIndex: transform.Index,
            ParentIndex: context.ParentRectClipIndex,
          })
          clipCount = clipCount + 1
          childClipDepth = context.ParentRectClipDepth + 1
        }
        if !roundedOverflowClip && hasRadius {
          MarkUnsupported(node, VulkanSceneUnsupportedKind.Clip,
            VulkanSceneUnsupportedField.BorderRadius, VulkanSceneUnsupportedPrimitive.RectClipRounded)
          if overflowPreflight.DepthExceeded || pathDepthExceeded {
            RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.ClipDepth,
              VulkanSceneUnsupportedPrimitive.RectClipDepth)
          }
        } else if !roundedOverflowClip && overflowPreflight.DepthExceeded {
          MarkUnsupported(node, VulkanSceneUnsupportedKind.Clip,
            VulkanSceneUnsupportedField.ClipDepth, VulkanSceneUnsupportedPrimitive.RectClipDepth)
        }
      } else if !mixedOverflowClip {
        MarkUnsupported(node, VulkanSceneUnsupportedKind.Clip,
          clipsX ? VulkanSceneUnsupportedField.OverflowX : VulkanSceneUnsupportedField.OverflowY,
          VulkanSceneUnsupportedPrimitive.RectClipMixedAxis)
        if pathDepthExceeded {
          RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.ClipDepth,
            VulkanSceneUnsupportedPrimitive.RectClipDepth)
        }
      }
    }
    var textComplete bool
    PaintNode(node, ownerId, bounds, contentOpacity, transform.Index, axisAligned, childClipDepth,
      shapePaintClip, nodeContentClipChainId, overflowPathClipChainId, context.ActiveClipBounds,
      shapeGeometry, out textComplete)
    if node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry {
      if textComplete { IncrementRetainedTextCounter(ref retainedTextRebuildCount) }
      else { IncrementRetainedTextCounter(ref retainedTextFallbackCount) }
    }
    let ownerContentClipIndex = clipIndex >= 0 ? clipIndex : context.ParentRectClipIndex
    var scrollbarContentClipIndex int32 = -1
    if !scrollbarContentBounds.IsEmpty {
      scrollbarContentClipIndex = frame.AddRectClipBegin(RectClipRecord{
        Bounds: scrollbarContentBounds, TransformIndex: transform.Index,
        ParentIndex: ownerContentClipIndex,
      })
      clipCount = clipCount + 1
      childClipDepth = childClipDepth + 1
    }
    let inheritedChildClipIndex = scrollbarContentClipIndex >= 0
      ? scrollbarContentClipIndex : ownerContentClipIndex
    frame.SetActiveClipChain(overflowPathClipChainId)
    frame.EndChunk()
    emittedNodeCount = emittedNodeCount + 1

    let preEndDraw = frame.DrawRefCount
    let preEndTransform = frame.TransformCount
    let preEndClipMask = frame.ClipMaskCount
    let preEndClipChain = frame.ClipChainCount
    let preContentKey = frame.Chunks[chunk].ContentKey
    let ownEmittedRectClips = clipCount - rectClipsBefore
    let ownEmittedPathClips = pathClipCount - pathClipsBefore
    let preHadVisualDraws = (preEndDraw - firstDrawOrdinal)
      > ownEmittedRectClips + (preEndTransform - preOrigin.Arena.StartTransform)

    var childClipBounds = context.ActiveClipBounds
    var childLocalClipBounds ConservativeBounds
    let resolvedTransform = ResolveCompilerFrameTransform(transform.Index, true)
    if clipIndex >= 0 {
      childClipBounds = IntersectBounds(childClipBounds,
        TransformCompilerBounds(paddingEdgeBounds, resolvedTransform))
      childLocalClipBounds = paddingEdgeBounds
    }
    if scrollbarContentClipIndex >= 0 {
      childClipBounds = IntersectBounds(childClipBounds,
        TransformCompilerBounds(scrollbarContentBounds, resolvedTransform))
    }
    if pathClip.Emitted { childClipBounds = IntersectBounds(childClipBounds, EmittedPathClipBounds(pathClip)) }
    if roundedOverflowClip && !coincidentOverflow {
      childClipBounds = IntersectBounds(childClipBounds,
        EmittedPathClipBounds(VulkanScenePathClipResult{ Emitted: true, ChainIndex: roundedCompositeClipChainId }))
    }
    if mixedOverflowClip {
      childClipBounds = IntersectBounds(childClipBounds,
        EmittedPathClipBounds(VulkanScenePathClipResult{ Emitted: true, ChainIndex: overflowPathClipChainId }))
    }
    let childExactCullContextSafe = ExactCullContextForChildren(
      context.ExactCullContextSafe, node, isolates, axisAligned, overflowPreflight) && !scrolls
    var childContext = context
    childContext.ParentTransformIndex = transform.Index
    childContext.ParentRectClipIndex = inheritedChildClipIndex
    childContext.ParentOpacity = isolates ? 1.0F : opacity
    childContext.ParentAxisAligned = axisAligned
    childContext.ParentRectClipDepth = childClipDepth
    childContext.ParentPathClipChainId = overflowPathClipChainId
    childContext.ParentIsolation = context.ParentIsolation || isolates || node.HasTransformState
      || node.HasClipPath || clipsX || clipsY || scrolls || node.BlendMode != BlendMode.Normal
    let setsRoundedOverflow = roundedLayer
      || (roundedOverflowClip && !scrolls && !isolates && shaderEffect == nil)
    childContext.RoundedOverflowOwner = setsRoundedOverflow ? node
      : shaderEffect == nil ? context.RoundedOverflowOwner : nil
    childContext.RoundedOverflowTransformIndex = setsRoundedOverflow
      ? transform.Index : context.RoundedOverflowTransformIndex
    childContext.RoundedOverflowLayerId = roundedLayer ? roundedLayerIndex + 1
      : isolates ? 0 : context.RoundedOverflowLayerId
    childContext.ExactCullContextSafe = childExactCullContextSafe
    childContext.ActiveClipBounds = childClipBounds
    if transform.Index != context.ParentTransformIndex { SyncContextTransform(ref childContext) }
    if overflowPathClipChainId != context.ParentPathClipChainId { SyncContextClipChain(ref childContext) }
    let editorSupported = node.Kind != NodeKind.Editor
      || TextEditorSupported(node) && TextClipSupported(node, childClipDepth)
    CompileContentChildren(node, childContext, ownerId, scrolls, contentOpacity, editorSupported,
      out var editorChunkStart, out var editorChunkEnd)

    let postStartDraw = frame.DrawRefCount
    var postChunk = -1
    var roundedEndChunk = -1
    var borderPostChunk = -1
    var imagePostChunk = -1
    var scrollbarChunk = -1
    var outlinePostChunk = -1
    var postHadVisualDraws = false
    frame.SetActiveTransform(transform.Index)
    if scrollbarContentClipIndex >= 0 || clipIndex >= 0 {
      frame.SetActiveClipChain(context.ParentPathClipChainId)
      postChunk = frame.BeginChunk(ownerId, frameVersion, bounds, false)
      if scrollbarContentClipIndex >= 0 {
        frame.AddRectClipEnd(RectClipRecord{
          Bounds: scrollbarContentBounds, TransformIndex: transform.Index,
          ParentIndex: ownerContentClipIndex,
        })
      }
      if clipIndex >= 0 {
        frame.AddRectClipEnd(RectClipRecord{
          Bounds: paddingEdgeBounds, TransformIndex: transform.Index,
          ParentIndex: context.ParentRectClipIndex,
        })
      }
      frame.EndChunk()
    }
    if roundedLayer {
      if hasActiveScrollbars {
        var scrollbarContext = context
        scrollbarContext.RoundedOverflowOwner = childContext.RoundedOverflowOwner
        scrollbarContext.RoundedOverflowTransformIndex = childContext.RoundedOverflowTransformIndex
        scrollbarContext.RoundedOverflowLayerId = childContext.RoundedOverflowLayerId
        scrollbarChunk = CompileScrollbars(node, ownerId, bounds, scrollbarContext, transform,
          activePathClipChainId, clipIndex, contentOpacity, out var scrollbarHadDraws)
        if scrollbarHadDraws { postHadVisualDraws = true }
      }
      roundedLayerRecord = frame.Layers[roundedLayerIndex]
      frame.SetActiveClipChain(roundedCompositeClipChainId)
      frame.SetActiveTransform(-1)
      roundedEndChunk = frame.BeginChunk(ownerId, frameVersion, roundedLayerRecord.Bounds, false)
      frame.AddLayerEnd(roundedLayerRecord)
      frame.EndChunk()
      activePathClipChainId = outerPathClipChainId
      frame.SetActiveTransform(transform.Index)
      if !backgroundInRoundedLayer && node.Kind != NodeKind.Shape && node.Kind != NodeKind.Image {
        frame.SetActiveClipChain(activePathClipChainId)
        borderPostChunk = frame.BeginChunk(ownerId, frameVersion, bounds, true)
        postChunk = borderPostChunk
        PaintBorder(node, bounds, contentOpacity, transform.Index, selfMatchesParentOverflow)
        frame.EndChunk()
        postHadVisualDraws = true
      }
    }
    if node.Kind == NodeKind.Image && (HasBorderWidth(node, bounds)
      || boxShadowCount(node.BoxShadows) != 0) {
        frame.SetActiveClipChain(activePathClipChainId)
        imagePostChunk = frame.BeginChunk(ownerId, frameVersion, bounds, true)
        postChunk = imagePostChunk
        PaintBoxShadows(node, bounds, contentOpacity, transform.Index, true)
        PaintBorder(node, bounds, contentOpacity, transform.Index, selfMatchesParentOverflow)
        frame.EndChunk()
        postHadVisualDraws = true
      }
    if !roundedLayer && hasActiveScrollbars {
      scrollbarChunk = CompileScrollbars(node, ownerId, bounds, context, transform,
        activePathClipChainId, clipIndex, contentOpacity, out var scrollbarHadDraws)
      if scrollbarHadDraws {
        postChunk = scrollbarChunk
        postHadVisualDraws = true
      }
    }
    let outlineBounds = OutlineBounds(node, bounds)
    if !outlineBounds.IsEmpty {
      frame.SetActiveClipChain(activePathClipChainId)
      outlinePostChunk = frame.BeginChunk(ownerId, frameVersion, outlineBounds, true)
      postChunk = outlinePostChunk
      PaintOutline(node, bounds, contentOpacity, transform.Index)
      frame.EndChunk()
      postHadVisualDraws = true
    }
    if isolates {
      EmitIsolationLayerEnd(ownerId, subtreeBounds, combinesEffectAndBlend,
        layerRecord, outerLayerRecord, innerLayerRecord, context.ParentPathClipChainId)
    }
    let postEndDraw = frame.DrawRefCount
    let postContentKey = postChunk >= 0 ? frame.Chunks[postChunk].ContentKey : 0uL
    var localSig = preContentKey
    if shaderEffect != nil {
      for chunkIdx in chunk + 1 ... frame.ChunkCount {
        localSig = MixHashValue(localSig, frame.Chunks[chunkIdx].ContentKey)
      }
    } else {
      if node.Kind == NodeKind.Editor {
        for chunkIdx in editorChunkStart ... editorChunkEnd {
          localSig = MixHashValue(localSig, frame.Chunks[chunkIdx].ContentKey)
        }
      }
      if roundedEndChunk >= 0 { localSig = MixHashValue(localSig, frame.Chunks[roundedEndChunk].ContentKey) }
      if borderPostChunk >= 0 { localSig = MixHashValue(localSig, frame.Chunks[borderPostChunk].ContentKey) }
      if imagePostChunk >= 0 { localSig = MixHashValue(localSig, frame.Chunks[imagePostChunk].ContentKey) }
      if scrollbarChunk >= 0 { localSig = MixHashValue(localSig, frame.Chunks[scrollbarChunk].ContentKey) }
      if outlinePostChunk >= 0 { localSig = MixHashValue(localSig, frame.Chunks[outlinePostChunk].ContentKey) }
    }

    let unsupportedAfter = unsupportedNodeCount + unsupportedPrimitiveCount + unsupportedDetailCount
    let canStoreCache = canSelfCache && !roundedLayer && unsupportedAfter == unsupportedBefore
      && textComplete && !node.Retired
      && (Portals.SourceChildCount(node) == 0
        || (!pathClip.Emitted && !roundedOverflowClip && !mixedOverflowClip && !overflowFadeEmitted))
    if canStoreCache {
      let contextKey = BuildSelfContextKey(node, bounds, opacity, context, matchesParentOverflow)
      let opacityBits = uint32(BitConverter.SingleToInt32Bits(opacity))
      paintCache.CaptureSelfCommit(NodeSelfCapture{
        PreOrigin: preOrigin,
        PreEndDraw: preEndDraw,
        PreEndTransform: preEndTransform,
        PreEndClipMask: preEndClipMask,
        PreEndClipChain: preEndClipChain,
        PostStartDraw: postStartDraw,
        PostEndDraw: postEndDraw,
        Node: node,
        Bounds: bounds,
        ExpandedBounds: chunkBounds,
        OpacityBits: opacityBits,
        ContextKey: contextKey,
        IsTextNode: node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry,
        ChildTransform: transform.Index,
        RectClipIndex: clipIndex,
        ActiveChainId: activePathClipChainId,
        OverflowChainId: overflowPathClipChainId,
        ChildClipBounds: childLocalClipBounds,
        ChildAxisAligned: axisAligned,
        ChildExactCullSafe: childExactCullContextSafe,
        SetsRoundedOverflow: setsRoundedOverflow,
        EmittedRectClips: ownEmittedRectClips,
        EmittedPathClips: ownEmittedPathClips,
        HasVisualDraws: preHadVisualDraws || postHadVisualDraws,
        LocalContentSignature: localSig,
        ChunkContentKey: preContentKey,
        PostContentKey: postContentKey,
      }, frame)
    } else {
      nonCacheableSubtreeNodeCount++
    }

    var hasAnyVisualDraws = preHadVisualDraws || postHadVisualDraws || shaderEffect != nil
    if !hasAnyVisualDraws && node.Kind == NodeKind.Editor && editorChunkEnd > editorChunkStart {
      for chunkIdx in editorChunkStart ... editorChunkEnd {
        let editorChunk = frame.Chunks[chunkIdx]
        if !editorChunk.TextBounds.IsEmpty {
          hasAnyVisualDraws = true
          break
        }
        for drawIdx in editorChunk.FirstDraw ... editorChunk.FirstDraw + editorChunk.DrawCount {
          let kind = frame.DrawRefs[drawIdx].Kind
          if kind != SceneDrawKind.Transform && kind != SceneDrawKind.RectClipBegin
            && kind != SceneDrawKind.RectClipEnd {
            hasAnyVisualDraws = true
            break
          }
        }
        if hasAnyVisualDraws { break }
      }
    }
    var finalWorldBounds = UnionChunkTextBounds(chunk, transform.Index, ownWorldBounds,
      ref hasAnyVisualDraws)
    if shaderEffect != nil && !subtreeBounds.Bounds.IsEmpty {
      finalWorldBounds = unionVulkanSceneBounds(finalWorldBounds, subtreeBounds.Bounds)
    }
    let effectiveWorld = hasAnyVisualDraws
      ? IntersectBounds(IntersectBounds(finalWorldBounds, context.ActiveClipBounds), frame.ViewportBounds)
      : ConservativeBounds{}
    let precise = if TrackSoftwareEditorDamage && node.Kind == NodeKind.Editor && transform.Index == -1
      && activePathClipChainId == 0 && !isolates && !roundedLayer && outlinePostChunk < 0 {
        var postSig = postContentKey
        if scrollbarChunk >= 0 { postSig = MixHashValue(postSig, frame.Chunks[scrollbarChunk].ContentKey) }
        let staticKey = MixHashValue(MixHashValue(preContentKey, postSig), uint64(context.SiblingOrdinal))
        UpdateSoftwareEditorDamage(slot, node, editorChunkStart, editorChunkEnd, staticKey, effectiveWorld, context.ActiveClipBounds)
      } else { nil }
    RecordNodeVisitDamage(slot, hasAnyVisualDraws, finalWorldBounds, localSig,
      ownWorldTransformKey, context, firstDrawOrdinal, precise)
    if isolates && shaderEffect == nil {
      let opacityBitsForSig = uint64(uint32(BitConverter.SingleToInt32Bits(opacity)))
      let compositeSig = MixHashValue(
        MixHashValue(PathHashOffset, opacityBitsForSig), uint64(int32(node.BlendMode))) | 1uL
      let clippedSubtree = IntersectBounds(
        IntersectBounds(subtreeBounds.Bounds, context.ActiveClipBounds), frame.ViewportBounds)
      paintCache.RecordCompositeDamage(slot, compositeSig, clippedSubtree, firstDrawOrdinal)
    } else {
      paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, firstDrawOrdinal)
    }
    frame.SetActiveClipChain(context.ParentPathClipChainId)
  }
}

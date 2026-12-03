package Goo

import System
import System.Collections.Generic

internal partial class VulkanSceneCompiler {
  private func PreserveAncestorBackdropLayers(firstLayer int32) {
    var layerId = firstLayer
    while layerId != 0 {
      var layer = frame.Layers[layerId - 1]
      if (layer.Flags & uint32(LayerRecordFlags.OpaqueBackground)) != 0u {
        return
      }
      if (layer.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u {
        return
      }
      layer.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
      frame.Layers[layerId - 1] = layer
      layerId = layer.ParentClipLayerId
    }
  }

  private func SyncContextTransform(ref context VulkanSceneTraversalContext) {
    if context.ParentTransformIndex < 0 {
      let identity = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      context.ParentWorldTransform = identity
      context.ParentWorldTransformKey = TransformKey(identity)
      context.ParentNoScrollTransformKey = 0uL
      context.ParentTransformIdentity = true
      return
    }
    let world = ResolveCompilerFrameTransform(context.ParentTransformIndex, true)
    context.ParentWorldTransform = world
    context.ParentWorldTransformKey = TransformKey(world)
    context.ParentNoScrollTransformKey = TransformKey(ResolveCompilerFrameTransform(context.ParentTransformIndex, false))
    context.ParentTransformIdentity = world.B == 0.0F && world.C == 0.0F
      && world.A == 1.0F && world.D == 1.0F && world.TX == 0.0F && world.TY == 0.0F
  }

  private func SyncContextClipChain(ref context VulkanSceneTraversalContext) {
    context.ParentClipChainDigest = context.ParentPathClipChainId > 0
      ? frame.ClipChainContentDigest(context.ParentPathClipChainId) : 0uL
  }

  private func CompileScrollbarParts(
    node Node,
    parts IList[Node],
    ownerId uint64,
    bounds ConservativeBounds,
    context VulkanSceneTraversalContext,
    transform VulkanSceneTransformState,
    activePathClipChainId int32,
    ownerClipIndex int32,
    ownerOpacity float32) {
      if parts.Count == 0 { return }
      let parentClipIndex = ownerClipIndex >= 0
        ? ownerClipIndex : context.ParentRectClipIndex
      let parentClipDepth = context.ParentRectClipDepth + (ownerClipIndex >= 0 ? 1 : 0)
      let resolvedTransform = ResolveCompilerFrameTransform(transform.Index, true)
      let activeBounds = IntersectBounds(context.ActiveClipBounds,
        TransformCompilerBounds(bounds, resolvedTransform))
      frame.SetActiveClipChain(activePathClipChainId)
      frame.BeginChunk(ownerId, frameVersion, bounds, false)
      let sidecarClipIndex = frame.AddRectClipBegin(RectClipRecord{
        Bounds: bounds,
        TransformIndex: transform.Index,
        ParentIndex: parentClipIndex,
      })
      clipCount = clipCount + 1
      frame.EndChunk()
      var partContext = VulkanSceneTraversalContext{
        ParentTransformIndex: transform.Index,
        ParentRectClipIndex: sidecarClipIndex,
        ParentOpacity: ownerOpacity,
        ParentAxisAligned: context.ParentAxisAligned && transform.AxisAligned,
        ParentRectClipDepth: parentClipDepth + 1,
        ParentPathClipChainId: activePathClipChainId,
        ParentIsolation: context.ParentIsolation || transform.Index != context.ParentTransformIndex
          || node.HasClipPath || ownerClipIndex >= 0,
        RoundedOverflowOwner: context.RoundedOverflowOwner,
        RoundedOverflowTransformIndex: context.RoundedOverflowTransformIndex,
        RoundedOverflowLayerId: context.RoundedOverflowLayerId,
        ExactCullContextSafe: context.ExactCullContextSafe,
        ActiveClipBounds: activeBounds,
        ParentWorldTransform: context.ParentWorldTransform,
        ParentWorldTransformKey: context.ParentWorldTransformKey,
        ParentNoScrollTransformKey: context.ParentNoScrollTransformKey,
        ParentClipChainDigest: context.ParentClipChainDigest,
        ParentTransformIdentity: context.ParentTransformIdentity,
      }
      if transform.Index != context.ParentTransformIndex { SyncContextTransform(ref partContext) }
      if activePathClipChainId != context.ParentPathClipChainId { SyncContextClipChain(ref partContext) }
      for index in 0 ... parts.Count {
        let part = parts[index]
        let alpha = scrollbarAlpha(node, ScrollbarParts.IsVertical(node, part))
        var childContext = partContext
        childContext.ParentOpacity = ownerOpacity * alpha
        childContext.SiblingOrdinal = index
        CompileNode(part, childContext)
      }
      frame.SetActiveClipChain(context.ParentPathClipChainId)
      frame.SetActiveTransform(transform.Index)
      frame.BeginChunk(ownerId, frameVersion, bounds, false)
      frame.AddRectClipEnd(RectClipRecord{
        Bounds: bounds,
        TransformIndex: transform.Index,
        ParentIndex: parentClipIndex,
      })
      frame.EndChunk()
    }

  private func ExpandedCullOwnBounds(
    node Node,
    bounds ConservativeBounds,
    shadowEligible bool,
    shaderEffect ShaderEffect?) ConservativeBounds {
      var result = ExpandedChunkBounds(node, bounds, shadowEligible)
      if node.BackdropBlur > 0.0F {
        let blurBounds = bounds.Inflate(node.BackdropBlur * 3.0F)
        result = result.IsEmpty ? blurBounds : unionVulkanSceneBounds(result, blurBounds)
      }
      if let effect = shaderEffect {
        if effect.BackdropOutset > 0.0F {
          let effectBounds = bounds.Inflate(effect.BackdropOutset)
          result = result.IsEmpty ? effectBounds : unionVulkanSceneBounds(result, effectBounds)
        }
      }
      return result
    }

  private func BuildSelfContextKey(
    node Node,
    bounds ConservativeBounds,
    opacity float32,
    context VulkanSceneTraversalContext,
    matchesParentOverflow bool) uint64 {
      var key = PathHashOffset
      key = (key ^ uint64(uint32(BitConverter.SingleToInt32Bits(opacity)))) * PathHashPrime
      key = (key ^ (context.ParentAxisAligned ? 1uL : 0uL)) * PathHashPrime
      key = (key ^ (context.ParentRectClipDepth >= MaxRectClipDepth ? 1uL : 0uL)) * PathHashPrime
      key = (key ^ (context.ParentIsolation ? 1uL : 0uL)) * PathHashPrime
      key = (key ^ (context.ExactCullContextSafe ? 1uL : 0uL)) * PathHashPrime
      key = (key ^ (blendModeSupported ? 1uL : 0uL)) * PathHashPrime
      key = (key ^ (matchesParentOverflow ? 1uL : 0uL)) * PathHashPrime
      key = (key ^ (context.RoundedOverflowOwner != nil ? 1uL : 0uL)) * PathHashPrime
      key = (key ^ (node.Kind == NodeKind.Shape ? (node.Dashes?.Revision ?? 0uL) : 0uL)) * PathHashPrime
      if node.Kind == NodeKind.Image {
        key = (key ^ (imageScene?.BindingStateKey(ImageLayouts.Binding(node)) ?? 0uL)) * PathHashPrime
      }
      if node.HasBackgroundImageState {
        key = (key ^ (imageScene?.BindingStateKey(BackgroundImageLayouts.Binding(node)) ?? 0uL)) * PathHashPrime
      }
      if context.ParentTransformIndex >= 0 {
        let clipsX = node.OverflowX != Overflow.Visible
        let clipsY = node.OverflowY != Overflow.Visible
        let transformDependentSelf = node.Kind == NodeKind.Text
          || node.Kind == NodeKind.Entry
          || node.Kind == NodeKind.Editor
          || node.Kind == NodeKind.Shape
          || node.HasClipPath
          || clipsX != clipsY
          || (clipsX && clipsY && HasRadius(node, bounds))
        if transformDependentSelf {
          key = (key ^ context.ParentNoScrollTransformKey) * PathHashPrime
        }
      }
      if context.ParentPathClipChainId > 0 {
        key = (key ^ context.ParentClipChainDigest) * PathHashPrime
      }
      return key
    }

  private func MixHashValue(hash uint64, value uint64) uint64 -> (hash ^ value) * PathHashPrime

  private func ComputeNodeWorldSignature(
    localSignature uint64,
    worldTransformKey uint64,
    parentClipChainId int32,
    parentClipChainDigest uint64,
    siblingOrdinal int32) uint64 {
      var sig = MixHashValue(PathHashOffset, localSignature)
      sig = MixHashValue(sig, uint64(siblingOrdinal))
      sig = MixHashValue(sig, worldTransformKey)
      if parentClipChainId > 0 {
        sig = MixHashValue(sig, parentClipChainDigest)
      }
      return sig
    }

  private func HasReplacesBackdropDescendant(node Node) bool {
    if !ShaderEffectProgram.HasReplacesBackdropPrograms {
      return false
    }
    let children = node.Children
    for index in 0 ... children.Count {
      let child = children[index]
      if child.IsPortal || child.Retired || child.Display == Display.None
        || child.Visibility == Visibility.Hidden {
        continue
      }
      if styleMaskHas(child.AppliedMask, StyleField.ShaderEffect) {
        if let effect = child.ShaderEffect {
          if effect.Program.ReplacesBackdrop { return true }
        }
      }
      if HasReplacesBackdropDescendant(child) {
        return true
      }
    }
    return false
  }

  private func BuildSubtreeSliceKey(
    node Node,
    opacity float32,
    effectiveClip ConservativeBounds,
    context VulkanSceneTraversalContext) SubtreeSliceKey {
      var flags uint32 = 0u
      if context.ParentAxisAligned { flags |= 1u }
      if context.ParentRectClipDepth >= MaxRectClipDepth { flags |= 2u }
      if context.ParentIsolation { flags |= 4u }
      if context.ExactCullContextSafe { flags |= 8u }
      if context.RoundedOverflowOwner != nil { flags |= 16u }
      if blendModeSupported { flags |= 32u }
      return SubtreeSliceKey{
        MountGeneration: node.MountGeneration,
        PaintVersion: node.ScenePaintVersion,
        OpacityBits: uint32(BitConverter.SingleToInt32Bits(opacity)),
        Flags: flags,
        SiblingOrdinal: context.SiblingOrdinal,
        ParentPathClipChainId: context.ParentPathClipChainId,
        WorldTransformKey: context.ParentWorldTransformKey,
        NoScrollTransformKey: context.ParentNoScrollTransformKey,
        ParentClipChainDigest: context.ParentClipChainDigest,
        RoundedOverflowVersion: context.RoundedOverflowOwner?.ScenePaintVersion ?? 0uL,
        EffectiveClip: effectiveClip,
        SubtreeBounds: node.SubtreeBounds,
      }
    }

  private func CompileNode(node Node, context VulkanSceneTraversalContext) {
    let sliceCandidate = (node.Fiber != nil || node.Children.Count >= 8)
      && node.SubtreeCullable
      && !node.HasVisualTransform
      && node.Kind != NodeKind.Editor
      && !node.Retired && node.Display != Display.None && node.Visibility != Visibility.Hidden
    if !sliceCandidate {
      subtreeSliceCache.InvalidateNode(node)
      CompileNodeCore(node, context)
      return
    }
    let opacity = EffectiveOpacity(context.ParentOpacity, node.Opacity)
    if opacity <= 0.0F {
      subtreeSliceCache.InvalidateNode(node)
      CompileNodeCore(node, context)
      return
    }
    let sub = node.SubtreeBounds
    if sub.W < 0.0F || sub.H < 0.0F {
      subtreeSliceCache.InvalidateNode(node)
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
    let sliceKey = BuildSubtreeSliceKey(node, opacity, effectiveClip, context)
    if !node.SceneSubtreeDirty && !node.SceneContentDirty && !node.SceneResourcesDirty
      && textScene?.ScaleChanged != true {
      if subtreeSliceCache.TryReplay(
        node, sliceKey, frame, frameVersion,
        context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId,
        paintCache, textScene, imageScene,
        ref visibleNodeCount, ref emittedNodeCount, ref skippedNodeCount,
        ref clipCount, ref scrollNodeCount, ref retainedTextHitCount,
        lastResult.VisibleNodeCount) {
        return
      }
    }
    let captureStart = SubtreeSliceCaptureStart{
      ChunkStart: frame.ChunkCount,
      DrawStart: frame.DrawRefCount,
      TransformStart: frame.TransformCount,
      RectClipStart: frame.RectClipCount,
      ClipMaskStart: frame.ClipMaskCount,
      ClipChainStart: frame.ClipChainCount,
      LayerStart: frame.LayerCount,
      BackdropBlurStart: frame.BackdropBlurCount,
      LinearStart: frame.LinearGradientCount,
      RadialStart: frame.RadialGradientCount,
      PathStart: frame.AnalyticPathBandCount,
      ActiveVisibleStart: paintCache.ActiveVisibleCount,
      VisibleNodesStart: visibleNodeCount,
      EmittedNodesStart: emittedNodeCount,
      SkippedNodesStart: skippedNodeCount,
      ClipCountStart: clipCount,
      ScrollNodesStart: scrollNodeCount,
      UnsupportedStart: unsupportedNodeCount + unsupportedPrimitiveCount + unsupportedDetailCount,
      NonCacheableStart: nonCacheableSubtreeNodeCount,
      ParentTransformIndex: context.ParentTransformIndex,
      ParentRectClipIndex: context.ParentRectClipIndex,
    }
    CompileNodeCore(node, context)
    if !node.Retired && node.SubtreeCullable && !node.SceneSubtreeDirty {
      let unsupportedAfter = unsupportedNodeCount + unsupportedPrimitiveCount + unsupportedDetailCount
      subtreeSliceCache.Capture(
        node, sliceKey, captureStart, frame, paintCache,
        visibleNodeCount - captureStart.VisibleNodesStart,
        emittedNodeCount - captureStart.EmittedNodesStart,
        skippedNodeCount - captureStart.SkippedNodesStart,
        clipCount - captureStart.ClipCountStart,
        scrollNodeCount - captureStart.ScrollNodesStart,
        unsupportedAfter,
        nonCacheableSubtreeNodeCount,
        textScene?.ResourceDeferred == true)
    } else {
      subtreeSliceCache.InvalidateNode(node)
    }
  }

  private func CompileNodeCore(
    node Node,
    context VulkanSceneTraversalContext) {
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

      let bounds = NodeBounds(node)
      let scrollbarParts = ScrollbarParts.ActiveChildren(node)
      let hasActiveScrollbarParts = scrollbarParts.Count != 0
      let scrolls = ScrollsContent(node)
      let parentWorldTransform = context.ParentWorldTransform
      let hasVisualTransform = node.HasVisualTransform
      let ownWorldTransform = if hasVisualTransform {
        ComposeCompilerTransform(parentWorldTransform, CompilerTransform(node))
      } else { parentWorldTransform }
      let ownWorldTransformKey = if hasVisualTransform {
        TransformKey(ownWorldTransform)
      } else { context.ParentWorldTransformKey }

      if node.SubtreeCullable {
        let sub = node.SubtreeBounds
        if sub.W >= 0.0F && sub.H >= 0.0F {
          let subBounds = ConservativeBounds{ X: sub.X, Y: sub.Y, Width: sub.W, Height: sub.H }
          let worldSub = if !hasVisualTransform && context.ParentTransformIdentity {
            subBounds
          } else {
            TransformCompilerBounds(subBounds, ownWorldTransform)
          }
          if DisjointFromClip(worldSub, context.ActiveClipBounds) {
            skippedNodeCount = skippedNodeCount + 1
            return
          }
        }
      }

      let slot = paintCache.ResolveSlot(node, BackdropBlurMaskBit)
      let ownerId = paintCache.EntryOwnerId(slot)
      let dirtyBefore = node.SceneContentDirty
      if node.Kind == NodeKind.Image || node.HasBackgroundImageState || node.Kind == NodeKind.Shape
        || scrolls || hasActiveScrollbarParts || node.Kind == NodeKind.Editor {
        nonCacheableSubtreeNodeCount++
      }

      if !dirtyBefore && !node.SceneResourcesDirty && !scrolls && !hasActiveScrollbarParts
        && node.Kind != NodeKind.Editor {
          let opacityBits = uint32(BitConverter.SingleToInt32Bits(opacity))
          if paintCache.IsFastCacheCandidate(slot, node, bounds, opacityBits, out var localExpanded)
            && (node.Kind != NodeKind.Text || !IntersectBounds(bounds, context.ActiveClipBounds).IsEmpty) {
              let ownWorldBounds = if !hasVisualTransform && context.ParentTransformIdentity {
                localExpanded
              } else {
                TransformCompilerBounds(localExpanded, ownWorldTransform)
              }
              let preflightBothAxes = node.OverflowX != Overflow.Visible && node.OverflowY != Overflow.Visible
              if preflightBothAxes && IntersectBounds(ownWorldBounds, context.ActiveClipBounds).IsEmpty {
                skippedNodeCount = skippedNodeCount + 1
                return
              }
              let imageSettled = (node.Kind != NodeKind.Image
                || imageScene?.IsBindingSettled(ImageLayouts.Binding(node)) != false)
                && (!node.HasBackgroundImageState
                  || imageScene?.IsBindingSettled(BackgroundImageLayouts.Binding(node)) != false)
              if imageSettled {
                let matchesParentOverflow = context.RoundedOverflowOwner != nil
                  && MatchesRoundedOverflow(node, bounds, context.ParentTransformIndex, context)
                let contextKey = BuildSelfContextKey(node, bounds, opacity, context, matchesParentOverflow)
                if paintCache.IsSelfCacheMatch(slot, node, bounds, opacityBits, contextKey,
                  context.ParentPathClipChainId, frame.ClipChainCount,
                  textScene, imageScene, out var isTextInvalid) {
                    let cachedEntry = paintCache.EntryAt(slot)
                    node.SceneSubtreeDirty = false
                    visibleNodeCount = visibleNodeCount + 1
                    if node.ScrollX != 0.0F || node.ScrollY != 0.0F {
                      scrollNodeCount = scrollNodeCount + 1
                    }
                    paintCache.MarkHit()
                    if cachedEntry.IsTextNode { IncrementRetainedTextCounter(ref retainedTextHitCount) }
                    let hitFirstDraw = frame.DrawRefCount
                    paintCache.ReplayPre(slot, frame, frameVersion,
                      context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId,
                      out var replayedTransform, out var replayedClip,
                      out var replayedActiveChain, out var replayedOverflowChain,
                      out var baseT, out var baseRC, out var baseCC, out var preChunkIdx)
                    clipCount += cachedEntry.EmittedRectClips
                    pathClipCount += cachedEntry.EmittedPathClips
                    clipMaskCount = frame.ClipMaskCount
                    clipChainCount = frame.ClipChainCount - 1
                    emittedNodeCount++

                    var hasVisualDraws = cachedEntry.HasVisualDraws
                    var hitWorldBounds = ownWorldBounds
                    if preChunkIdx >= 0 && !frame.Chunks[preChunkIdx].TextBounds.IsEmpty {
                      let scroll = frame.ScrollOffset(replayedTransform)
                      let rawText = frame.Chunks[preChunkIdx].TextBounds
                      let textBounds = ConservativeBounds{
                        X: rawText.X - scroll.X,
                        Y: rawText.Y - scroll.Y,
                        Width: rawText.Width,
                        Height: rawText.Height,
                      }
                      hitWorldBounds = hasVisualDraws
                        ? unionVulkanSceneBounds(hitWorldBounds, textBounds) : textBounds
                      hasVisualDraws = true
                    }
                    let clippedVisible = hasVisualDraws
                      ? IntersectBounds(IntersectBounds(hitWorldBounds, context.ActiveClipBounds), frame.ViewportBounds)
                      : ConservativeBounds{}
                    let worldSig = ComputeNodeWorldSignature(cachedEntry.LocalContentSignature,
                      ownWorldTransformKey, context.ParentPathClipChainId, context.ParentClipChainDigest,
                      context.SiblingOrdinal)
                    paintCache.RecordVisitDamage(slot, !clippedVisible.IsEmpty, clippedVisible, worldSig, hitFirstDraw)
                    paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, hitFirstDraw)

                    if node.Children.Count != 0 {
                      var childClipBounds = context.ActiveClipBounds
                      if !cachedEntry.ChildClipBounds.IsEmpty {
                        let childLocalTr = replayedTransform == context.ParentTransformIndex
                          ? parentWorldTransform : ResolveCompilerFrameTransform(replayedTransform, true)
                        childClipBounds = IntersectBounds(childClipBounds,
                          TransformCompilerBounds(cachedEntry.ChildClipBounds, childLocalTr))
                      }
                      var childContext = VulkanSceneTraversalContext{
                        ParentTransformIndex: replayedTransform,
                        ParentRectClipIndex: replayedClip,
                        ParentOpacity: opacity,
                        ParentAxisAligned: cachedEntry.ChildAxisAligned,
                        ParentRectClipDepth: context.ParentRectClipDepth + (replayedClip != context.ParentRectClipIndex ? 1 : 0),
                        ParentPathClipChainId: replayedOverflowChain,
                        ParentIsolation: context.ParentIsolation || node.HasTransformState
                          || node.HasClipPath || preflightBothAxes || node.OverflowX != Overflow.Visible
                          || node.OverflowY != Overflow.Visible,
                        RoundedOverflowOwner: context.RoundedOverflowOwner,
                        RoundedOverflowTransformIndex: context.RoundedOverflowTransformIndex,
                        RoundedOverflowLayerId: context.RoundedOverflowLayerId,
                        ExactCullContextSafe: cachedEntry.ChildExactCullSafe,
                        ActiveClipBounds: childClipBounds,
                        ParentWorldTransform: context.ParentWorldTransform,
                        ParentWorldTransformKey: context.ParentWorldTransformKey,
                        ParentNoScrollTransformKey: context.ParentNoScrollTransformKey,
                        ParentClipChainDigest: context.ParentClipChainDigest,
                        ParentTransformIdentity: context.ParentTransformIdentity,
                      }
                      if replayedTransform != context.ParentTransformIndex { SyncContextTransform(ref childContext) }
                      if replayedOverflowChain != context.ParentPathClipChainId { SyncContextClipChain(ref childContext) }
                      CompileContentChildren(node, childContext, ownerId, false, opacity, true)
                    }
                    paintCache.ReplayPost(slot, frame, frameVersion, replayedTransform,
                      baseT, baseRC, baseCC,
                      context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId)
                    frame.SetActiveClipChain(context.ParentPathClipChainId)
                    return
                  }
              }
            }
        }

      let localOpacity = EffectiveOpacity(1.0F, node.Opacity)
      let shaderEffect = if styleMaskHas(node.AppliedMask, StyleField.ShaderEffect) {
        node.ShaderEffect
      } else { nil }
      let generatorEffect = if let effect = shaderEffect { effect.SourceIndependent } else { false }
      let hasLocalOpacityChildren = localOpacity < 1.0F && Portals.SourceChildCount(node) != 0
      let isolatesOpacity = hasLocalOpacityChildren
        && OpacityRequiresIsolation(node, bounds, hasActiveScrollbarParts)
      let isolatesBlend = blendModeSupported && BlendModeSupported(node.BlendMode)
        && node.BlendMode != BlendMode.Normal
      let combinesEffectAndBlend = shaderEffect != nil && isolatesBlend
      let isolates = isolatesOpacity || isolatesBlend || shaderEffect != nil
      let shadowEligible = ShadowContextSupported(node)
      let ownExpandedBounds = ExpandedCullOwnBounds(node, bounds, shadowEligible, shaderEffect)
      let ownWorldBounds = if !hasVisualTransform && context.ParentTransformIdentity {
        ownExpandedBounds
      } else {
        TransformCompilerBounds(ownExpandedBounds, ownWorldTransform)
      }

      let preflightBothAxes = node.Kind == NodeKind.Editor
        || (node.OverflowX != Overflow.Visible && node.OverflowY != Overflow.Visible)
      if preflightBothAxes && !hasActiveScrollbarParts && !isolates
        && IntersectBounds(ownWorldBounds, context.ActiveClipBounds).IsEmpty {
          skippedNodeCount = skippedNodeCount + 1
          return
        }

      node.SceneSubtreeDirty = false
      node.SceneContentDirty = false
      let usesBackdrop = if let effect = shaderEffect {
        effect.SamplesBackdrop || effect.Program.ReplacesBackdrop
      } else { false }
      if node.BackdropBlur > 0.0F || isolatesBlend || usesBackdrop {
        PreserveAncestorBackdropLayers(context.RoundedOverflowLayerId)
      }
      visibleNodeCount = visibleNodeCount + 1
      if node.ScrollX != 0.0F || node.ScrollY != 0.0F {
        scrollNodeCount = scrollNodeCount + 1
      }

      if (node.Kind == NodeKind.Container || node.Kind == NodeKind.Button)
        && !hasActiveScrollbarParts && !isolates
        && node.BackgroundColor.A == 0.0F && !HasBorderWidth(node, bounds)
        && node.BackgroundGradient == nil && !node.HasBackgroundImageState
        && !node.HasOutlineState && boxShadowCount(node.BoxShadows) == 0
        && !node.HasClipPath && node.OverflowX == Overflow.Visible && node.OverflowY == Overflow.Visible
        && !scrolls && !node.HasTransformState && !node.HasVisualTransform
        && node.BlendMode == BlendMode.Normal && shaderEffect == nil && node.BackdropBlur <= 0.0F {
          frame.BeginChunk(ownerId, frameVersion, bounds, false)
          frame.EndChunk()
          emittedNodeCount++
          paintCache.MarkHit()
          paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, frame.DrawRefCount)
          paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, frame.DrawRefCount)
          if node.Children.Count != 0 {
            var childContext = VulkanSceneTraversalContext{
              ParentTransformIndex: context.ParentTransformIndex,
              ParentRectClipIndex: context.ParentRectClipIndex,
              ParentOpacity: opacity,
              ParentAxisAligned: context.ParentAxisAligned,
              ParentRectClipDepth: context.ParentRectClipDepth,
              ParentPathClipChainId: context.ParentPathClipChainId,
              ParentIsolation: context.ParentIsolation,
              RoundedOverflowOwner: context.RoundedOverflowOwner,
              RoundedOverflowTransformIndex: context.RoundedOverflowTransformIndex,
              RoundedOverflowLayerId: context.RoundedOverflowLayerId,
              ExactCullContextSafe: ExactCullContextForChildren(context.ExactCullContextSafe, node, false,
                context.ParentAxisAligned, VulkanRectOverflowClipPreflight{}),
              ActiveClipBounds: context.ActiveClipBounds,
              ParentWorldTransform: context.ParentWorldTransform,
              ParentWorldTransformKey: context.ParentWorldTransformKey,
              ParentNoScrollTransformKey: context.ParentNoScrollTransformKey,
              ParentClipChainDigest: context.ParentClipChainDigest,
              ParentTransformIdentity: context.ParentTransformIdentity,
            }
            CompileContentChildren(node, childContext, ownerId, false, opacity, true)
            frame.SetActiveClipChain(context.ParentPathClipChainId)
          }
          return
        }

      let earlyOverflowPreflight = PreflightRectOverflowClip(
        node, bounds, context.ParentAxisAligned, context.ParentRectClipDepth)
      let exactCandidate = ExactTextClipCullEligible(node, bounds,
        context.ExactCullContextSafe, context.ParentAxisAligned, earlyOverflowPreflight)
      if exactCandidate {
        exactTextClipCandidateCount = exactTextClipCandidateCount + 1
        if exactTextClipCullEnabled && !hasActiveScrollbarParts
          && IntersectBounds(bounds, context.ActiveClipBounds).IsEmpty {
            frame.BeginChunk(ownerId, frameVersion, bounds, false)
            frame.EndChunk()
            skippedNodeCount = skippedNodeCount + 1
            exactTextClipCullCount = exactTextClipCullCount + 1
            paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, frame.DrawRefCount)
            return
          }
      }
      let viewportCulled = StrictTextViewportCulled(
        node, bounds, context.ActiveClipBounds,
        context.ParentTransformIndex, context.ParentAxisAligned, context.ParentIsolation)
      if viewportCulled && !hasActiveScrollbarParts {
        cachedTextPaintCullCount = cachedTextPaintCullCount + 1
        frame.BeginChunk(ownerId, frameVersion, bounds, false)
        frame.EndChunk()
        skippedNodeCount = skippedNodeCount + 1
        paintCache.RecordVisitDamage(slot, false, ConservativeBounds{}, 0uL, frame.DrawRefCount)
        return
      }

      let matchesParentOverflow = shaderEffect == nil
        && MatchesRoundedOverflow(node, bounds, context.ParentTransformIndex, context)
      let hasBorderWidth = HasBorderWidth(node, bounds)
      let roundedHasBacking = node.BackgroundColor.A > 0.0F
        || hasBorderWidth
        || node.BackgroundGradient != nil
        || node.HasBackgroundImageState
      let roundedCandidate = earlyOverflowPreflight.HasRadius
        && (Portals.SourceChildCount(node) != 0 || hasActiveScrollbarParts)
      let hasReplacesBackdrop = roundedCandidate && HasReplacesBackdropDescendant(node)
      let roundedNeedsLayer = roundedCandidate
        && (hasReplacesBackdrop
          || (roundedHasBacking
            && RoundedCornerOverlapRequiresLayer(node, bounds, hasBorderWidth, scrolls, hasActiveScrollbarParts,
              ownWorldTransform, context.ActiveClipBounds)))
      let potentialRoundedLayer = roundedCandidate && (roundedHasBacking || hasReplacesBackdrop)
      let imageSettled = (node.Kind != NodeKind.Image
        || imageScene?.IsBindingSettled(ImageLayouts.Binding(node)) != false)
        && (!node.HasBackgroundImageState
          || imageScene?.IsBindingSettled(BackgroundImageLayouts.Binding(node)) != false)
      let canSelfCache = !isolates && !roundedNeedsLayer && !scrolls
        && !hasActiveScrollbarParts && node.Kind != NodeKind.Editor
        && shaderEffect == nil && node.BackdropBlur <= 0.0F && imageSettled

      if canSelfCache && !dirtyBefore {
        let contextKey = BuildSelfContextKey(node, bounds, opacity, context, matchesParentOverflow)
        let opacityBits = uint32(BitConverter.SingleToInt32Bits(opacity))
        if paintCache.IsSelfCacheMatch(slot, node, bounds, opacityBits, contextKey,
          context.ParentPathClipChainId, frame.ClipChainCount,
          textScene, imageScene, out var isTextInvalid) {
            let entry = paintCache.EntryAt(slot)
            paintCache.MarkHit()
            if entry.IsTextNode { IncrementRetainedTextCounter(ref retainedTextHitCount) }
            frame.SetTransformNodeLimit(Math.Max(lastResult.VisibleNodeCount, visibleNodeCount))
            let hitFirstDraw = frame.DrawRefCount
            paintCache.ReplayPre(slot, frame, frameVersion,
              context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId,
              out var replayedTransform, out var replayedClip,
              out var replayedActiveChain, out var replayedOverflowChain,
              out var baseT, out var baseRC, out var baseCC, out var preChunkIdx)
            clipCount += entry.EmittedRectClips
            pathClipCount += entry.EmittedPathClips
            clipMaskCount = frame.ClipMaskCount
            clipChainCount = frame.ClipChainCount - 1
            emittedNodeCount++

            var hasVisualDraws = entry.HasVisualDraws
            var hitWorldBounds = ownWorldBounds
            if preChunkIdx >= 0 && !frame.Chunks[preChunkIdx].TextBounds.IsEmpty {
              let scroll = frame.ScrollOffset(replayedTransform)
              let rawText = frame.Chunks[preChunkIdx].TextBounds
              let textBounds = ConservativeBounds{
                X: rawText.X - scroll.X,
                Y: rawText.Y - scroll.Y,
                Width: rawText.Width,
                Height: rawText.Height,
              }
              hitWorldBounds = hasVisualDraws
                ? unionVulkanSceneBounds(hitWorldBounds, textBounds) : textBounds
              hasVisualDraws = true
            }
            let clippedVisible = hasVisualDraws
              ? IntersectBounds(IntersectBounds(hitWorldBounds, context.ActiveClipBounds), frame.ViewportBounds)
              : ConservativeBounds{}
            let worldSig = ComputeNodeWorldSignature(entry.LocalContentSignature, ownWorldTransformKey,
              context.ParentPathClipChainId, context.ParentClipChainDigest, context.SiblingOrdinal)
            paintCache.RecordVisitDamage(slot, !clippedVisible.IsEmpty, clippedVisible, worldSig, hitFirstDraw)
            paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, hitFirstDraw)

            var childClipBounds = context.ActiveClipBounds
            if !entry.ChildClipBounds.IsEmpty {
              let childLocalTr = replayedTransform == context.ParentTransformIndex
                ? parentWorldTransform : ResolveCompilerFrameTransform(replayedTransform, true)
              childClipBounds = IntersectBounds(childClipBounds,
                TransformCompilerBounds(entry.ChildClipBounds, childLocalTr))
            }
            var childContext = VulkanSceneTraversalContext{
              ParentTransformIndex: replayedTransform,
              ParentRectClipIndex: replayedClip,
              ParentOpacity: opacity,
              ParentAxisAligned: entry.ChildAxisAligned,
              ParentRectClipDepth: context.ParentRectClipDepth + (replayedClip != context.ParentRectClipIndex ? 1 : 0),
              ParentPathClipChainId: replayedOverflowChain,
              ParentIsolation: context.ParentIsolation || node.HasTransformState
                || node.HasClipPath || preflightBothAxes || node.OverflowX != Overflow.Visible
                || node.OverflowY != Overflow.Visible,
              RoundedOverflowOwner: context.RoundedOverflowOwner,
              RoundedOverflowTransformIndex: context.RoundedOverflowTransformIndex,
              RoundedOverflowLayerId: context.RoundedOverflowLayerId,
              ExactCullContextSafe: entry.ChildExactCullSafe,
              ActiveClipBounds: childClipBounds,
              ParentWorldTransform: context.ParentWorldTransform,
              ParentWorldTransformKey: context.ParentWorldTransformKey,
              ParentNoScrollTransformKey: context.ParentNoScrollTransformKey,
              ParentClipChainDigest: context.ParentClipChainDigest,
              ParentTransformIdentity: context.ParentTransformIdentity,
            }
            if replayedTransform != context.ParentTransformIndex { SyncContextTransform(ref childContext) }
            if replayedOverflowChain != context.ParentPathClipChainId { SyncContextClipChain(ref childContext) }
            CompileContentChildren(node, childContext, ownerId, false, opacity, true)
            paintCache.ReplayPost(slot, frame, frameVersion, replayedTransform,
              baseT, baseRC, baseCC,
              context.ParentTransformIndex, context.ParentRectClipIndex, context.ParentPathClipChainId)
            frame.SetActiveClipChain(context.ParentPathClipChainId)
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
        if combinesEffectAndBlend {
          innerLayerRecord = MakeLayerRecord(ownerId, subtreeBounds, 1.0F,
            BlendMode.Normal, shaderEffect)
          if shaderEffect?.BackdropOutset > 0.0F {
            innerLayerRecord.ParentClipLayerId = context.RoundedOverflowLayerId
          }
          outerLayerRecord = MakeLayerRecord(ownerId, subtreeBounds, localOpacity,
            node.BlendMode, nil)
          if (innerLayerRecord.Flags & uint32(LayerRecordFlags.SamplesBackdrop)) != 0u {
            innerLayerRecord.Flags = innerLayerRecord.Flags
              | uint32(LayerRecordFlags.BorrowsParentBackdrop)
            outerLayerRecord.OriginX = innerLayerRecord.OriginX
            outerLayerRecord.OriginY = innerLayerRecord.OriginY
            outerLayerRecord.ExtentWidth = innerLayerRecord.ExtentWidth
            outerLayerRecord.ExtentHeight = innerLayerRecord.ExtentHeight
          }
        } else {
          layerRecord = MakeLayerRecord(ownerId, subtreeBounds, localOpacity,
            isolatesBlend ? node.BlendMode : BlendMode.Normal, shaderEffect)
          if shaderEffect?.BackdropOutset > 0.0F {
            layerRecord.ParentClipLayerId = context.RoundedOverflowLayerId
          }
        }
        frame.SetActiveClipChain(context.ParentPathClipChainId)
        if combinesEffectAndBlend {
          frame.AddLayerBegin(outerLayerRecord)
          frame.AddLayerBegin(innerLayerRecord)
        } else {
          frame.AddLayerBegin(layerRecord)
        }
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
          if isolatesBlend {
            frame.AddLayerBegin(MakeLayerRecord(ownerId, subtreeBounds,
              localOpacity, node.BlendMode, nil))
          }
          frame.SetActiveClipChain(overflowPathClipChainId)
          let rectangularClip = bothAxes && overflowPreflight.RectangularEmittable
          if rectangularClip {
            frame.AddRectClipBegin(RectClipRecord{
              Bounds: paddingEdgeBounds,
              TransformIndex: transform.Index,
              ParentIndex: context.ParentRectClipIndex,
            })
            clipCount = clipCount + 1
          }
          frame.AddGeneratorEffect(MakeLayerRecord(ownerId, subtreeBounds,
            isolatesBlend ? 1.0F : localOpacity, BlendMode.Normal, generator))
          if rectangularClip {
            frame.AddRectClipEnd(RectClipRecord{
              Bounds: paddingEdgeBounds,
              TransformIndex: transform.Index,
              ParentIndex: context.ParentRectClipIndex,
            })
          }
          if isolatesBlend {
            frame.SetActiveClipChain(context.ParentPathClipChainId)
            frame.AddLayerEnd(MakeLayerRecord(ownerId, subtreeBounds,
              localOpacity, node.BlendMode, nil))
          }
          frame.EndChunk()
          emittedNodeCount = emittedNodeCount + 1
          let genVisible = IntersectBounds(IntersectBounds(ownWorldBounds, context.ActiveClipBounds),
            frame.ViewportBounds)
          let genSig = ComputeNodeWorldSignature(frame.Chunks[chunk].ContentKey, ownWorldTransformKey,
            context.ParentPathClipChainId, context.ParentClipChainDigest, context.SiblingOrdinal)
          paintCache.RecordVisitDamage(slot, !genVisible.IsEmpty, genVisible, genSig, firstDrawOrdinal)
          paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, firstDrawOrdinal)
          return
        }
      }

      let contentOpacity = isolates ? 1.0F : opacity
      let roundedCompositeClipChainId = overflowPathClipChainId
      let roundedLayer = roundedOverflowClip && (!coincidentOverflow || activePathClipChainId != 0)
        && roundedNeedsLayer
      let backgroundInRoundedLayer = roundedLayer && !HasBorderWidth(node, bounds)
      let opaqueBorderedRoundedLayer = roundedLayer && !backgroundInRoundedLayer
        && node.Kind != NodeKind.Shape && node.Kind != NodeKind.Image
        && node.BackgroundColor.A >= 1.0F && contentOpacity >= 1.0F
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
            if node.Kind != NodeKind.Image {
              PaintBorder(node, bounds, contentOpacity, transform.Index, selfMatchesParentOverflow)
            }
          }
        }
        let paintBounds = TransformCompilerBounds(paddingEdgeBounds,
            ResolveCompilerFrameTransform(transform.Index)).Inflate(1.0F)
        let layerBounds = VulkanSceneLayerCoverage{
          Bounds: IntersectBounds(context.ActiveClipBounds, paintBounds),
          PaintBounds: paintBounds,
        }
        roundedLayerRecord = MakeLayerRecord(ownerId, layerBounds, 1.0F, BlendMode.Normal, nil)
        roundedLayerRecord.ParentClipLayerId = isolates ? 0 : context.RoundedOverflowLayerId
        if (backgroundInRoundedLayer || opaqueBorderedRoundedLayer)
          && node.BackgroundColor.A >= 1.0F && contentOpacity >= 1.0F
          && node.BackgroundGradient == nil && !node.HasBackgroundImageState {
          roundedLayerRecord.Flags |= uint32(LayerRecordFlags.OpaqueBackground)
        }
        frame.SetActiveClipChain(0)
        roundedLayerIndex = frame.AddLayerBegin(roundedLayerRecord)
        if opaqueBorderedRoundedLayer {
          frame.AddSolidBox(SolidBoxRecord{
            Bounds: paddingEdgeBounds,
            Color: node.BackgroundColor.ToPackedRgba(),
            Opacity: 1.0F,
            TransformIndex: transform.Index,
          })
        }
        activePathClipChainId = 0
        overflowPathClipChainId = 0
      }

      let shapeGeometry = node.Kind == NodeKind.Shape
        ? ShapeGeometry.Resolve(
          node,
          Rect{X: bounds.X, Y: bounds.Y, W: bounds.Width, H: bounds.Height},
          PathDeviceScale(transform.Index))
        : ResolvedShapeGeometry{Path: VectorPath.Empty}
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
        if bothAxes {
          let depthExceeded = overflowPreflight.DepthExceeded
          let pathDepthExceeded = activePathClipChainId >= 0
            && activePathClipChainId < frame.ClipChainCount
            && (activePathClipChainId == 0
              ? 0 : frame.ClipChains[activePathClipChainId].Depth) >= MaxPathClipDepth
          if overflowPreflight.RectangularEmittable {
            let clip = RectClipRecord{
              Bounds: paddingEdgeBounds,
              TransformIndex: transform.Index,
              ParentIndex: context.ParentRectClipIndex,
            }
            clipIndex = frame.AddRectClipBegin(clip)
            clipCount = clipCount + 1
            childClipDepth = context.ParentRectClipDepth + 1
          }
          if !roundedOverflowClip && hasRadius {
            MarkUnsupported(node, VulkanSceneUnsupportedKind.Clip,
              VulkanSceneUnsupportedField.BorderRadius,
              VulkanSceneUnsupportedPrimitive.RectClipRounded)
            if depthExceeded || pathDepthExceeded {
              RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.ClipDepth,
                VulkanSceneUnsupportedPrimitive.RectClipDepth)
            }
          } else if !roundedOverflowClip && depthExceeded {
            MarkUnsupported(node, VulkanSceneUnsupportedKind.Clip,
              VulkanSceneUnsupportedField.ClipDepth,
              VulkanSceneUnsupportedPrimitive.RectClipDepth)
          }
        } else {
          if !mixedOverflowClip {
            MarkUnsupported(node, VulkanSceneUnsupportedKind.Clip,
              clipsX ? VulkanSceneUnsupportedField.OverflowX : VulkanSceneUnsupportedField.OverflowY,
              VulkanSceneUnsupportedPrimitive.RectClipMixedAxis)
            let pathDepthExceeded = activePathClipChainId >= 0
              && activePathClipChainId < frame.ClipChainCount
              && (activePathClipChainId == 0
                ? 0 : frame.ClipChains[activePathClipChainId].Depth) >= MaxPathClipDepth
            if pathDepthExceeded {
              RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.ClipDepth,
                VulkanSceneUnsupportedPrimitive.RectClipDepth)
            }
          }
        }
      }
      var textComplete bool
      PaintNode(node, bounds, contentOpacity, transform.Index, axisAligned, childClipDepth,
        shapePaintClip, nodeContentClipChainId, overflowPathClipChainId,
        shapeGeometry, out textComplete)
      if node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry {
        if textComplete {
          IncrementRetainedTextCounter(ref retainedTextRebuildCount)
        } else {
          IncrementRetainedTextCounter(ref retainedTextFallbackCount)
        }
      }
      let ownerContentClipIndex = clipIndex >= 0 ? clipIndex : context.ParentRectClipIndex
      var scrollbarContentClipIndex int32 = -1
      if !scrollbarContentBounds.IsEmpty {
        scrollbarContentClipIndex = frame.AddRectClipBegin(RectClipRecord{
          Bounds: scrollbarContentBounds,
          TransformIndex: transform.Index,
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
      let preTopologyKey = frame.Chunks[chunk].TopologyKey
      let ownEmittedRectClips = clipCount - rectClipsBefore
      let ownEmittedPathClips = pathClipCount - pathClipsBefore
      let preHadVisualDraws = (preEndDraw - firstDrawOrdinal)
        > ownEmittedRectClips + (preEndTransform - preOrigin.StartTransform)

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
      if pathClip.Emitted {
        childClipBounds = IntersectBounds(childClipBounds, EmittedPathClipBounds(pathClip))
      }
      if roundedOverflowClip && !coincidentOverflow {
        childClipBounds = IntersectBounds(childClipBounds,
          EmittedPathClipBounds(VulkanScenePathClipResult{
            Emitted: true,
            ChainIndex: roundedCompositeClipChainId,
          }))
      }
      if mixedOverflowClip {
        childClipBounds = IntersectBounds(childClipBounds,
          EmittedPathClipBounds(VulkanScenePathClipResult{
            Emitted: true,
            ChainIndex: overflowPathClipChainId,
          }))
      }
      let childExactCullContextSafe = ExactCullContextForChildren(
        context.ExactCullContextSafe, node, isolates, axisAligned, overflowPreflight) && !scrolls
      var childContext = VulkanSceneTraversalContext{
        ParentTransformIndex: transform.Index,
        ParentRectClipIndex: inheritedChildClipIndex,
        ParentOpacity: isolates ? 1.0F : opacity,
        ParentAxisAligned: axisAligned,
        ParentRectClipDepth: childClipDepth,
        ParentPathClipChainId: overflowPathClipChainId,
        ParentIsolation: context.ParentIsolation || isolates || node.HasTransformState
          || node.HasClipPath || clipsX || clipsY || scrolls
          || node.BlendMode != BlendMode.Normal,
        RoundedOverflowOwner: roundedLayer ? node
          : shaderEffect == nil ? context.RoundedOverflowOwner : nil,
        RoundedOverflowTransformIndex: roundedLayer
          ? transform.Index : context.RoundedOverflowTransformIndex,
        RoundedOverflowLayerId: roundedLayer ? roundedLayerIndex + 1
          : isolates ? 0 : context.RoundedOverflowLayerId,
        ExactCullContextSafe: childExactCullContextSafe,
        ActiveClipBounds: childClipBounds,
        ParentWorldTransform: context.ParentWorldTransform,
        ParentWorldTransformKey: context.ParentWorldTransformKey,
        ParentNoScrollTransformKey: context.ParentNoScrollTransformKey,
        ParentClipChainDigest: context.ParentClipChainDigest,
        ParentTransformIdentity: context.ParentTransformIdentity,
      }
      if transform.Index != context.ParentTransformIndex { SyncContextTransform(ref childContext) }
      if overflowPathClipChainId != context.ParentPathClipChainId { SyncContextClipChain(ref childContext) }
      let editorSupported = node.Kind != NodeKind.Editor
        || TextEditorSupported(node) && TextClipSupported(node, axisAligned, childClipDepth)
      CompileContentChildren(node, childContext, ownerId, scrolls, contentOpacity, editorSupported,
        out var editorChunkStart, out var editorChunkEnd)

      let postStartDraw = frame.DrawRefCount
      var postChunk = -1
      var roundedEndChunk = -1
      var imagePostChunk = -1
      var outlinePostChunk = -1
      var postHadVisualDraws = false
      frame.SetActiveTransform(transform.Index)
      if scrollbarContentClipIndex >= 0 || clipIndex >= 0 {
        frame.SetActiveClipChain(context.ParentPathClipChainId)
        postChunk = frame.BeginChunk(ownerId, frameVersion, bounds, false)
        if scrollbarContentClipIndex >= 0 {
          frame.AddRectClipEnd(RectClipRecord{
            Bounds: scrollbarContentBounds,
            TransformIndex: transform.Index,
            ParentIndex: ownerContentClipIndex,
          })
        }
        if clipIndex >= 0 {
          frame.AddRectClipEnd(RectClipRecord{
            Bounds: paddingEdgeBounds,
            TransformIndex: transform.Index,
            ParentIndex: context.ParentRectClipIndex,
          })
        }
        frame.EndChunk()
      }
      if roundedLayer {
        var scrollbarContext = context
        scrollbarContext.RoundedOverflowOwner = childContext.RoundedOverflowOwner
        scrollbarContext.RoundedOverflowTransformIndex = childContext.RoundedOverflowTransformIndex
        scrollbarContext.RoundedOverflowLayerId = childContext.RoundedOverflowLayerId
        CompileScrollbarParts(node, scrollbarParts, ownerId, bounds, scrollbarContext, transform,
          activePathClipChainId, clipIndex, contentOpacity)
        roundedLayerRecord = frame.Layers[roundedLayerIndex]
        frame.SetActiveClipChain(roundedCompositeClipChainId)
        frame.SetActiveTransform(-1)
        roundedEndChunk = frame.BeginChunk(ownerId, frameVersion, roundedLayerRecord.Bounds, false)
        frame.AddLayerEnd(roundedLayerRecord)
        frame.EndChunk()
        activePathClipChainId = outerPathClipChainId
        frame.SetActiveTransform(transform.Index)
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
      if !roundedLayer {
        CompileScrollbarParts(node, scrollbarParts, ownerId, bounds, context, transform,
          activePathClipChainId, clipIndex, contentOpacity)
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
        frame.SetActiveClipChain(context.ParentPathClipChainId)
        frame.SetActiveTransform(-1)
        frame.BeginChunk(ownerId, frameVersion, subtreeBounds.Bounds, false)
        if combinesEffectAndBlend {
          frame.SetActiveClipChain(0)
          frame.AddLayerEnd(innerLayerRecord)
          frame.SetActiveClipChain(context.ParentPathClipChainId)
          frame.AddLayerEnd(outerLayerRecord)
        } else {
          frame.AddLayerEnd(layerRecord)
        }
        frame.EndChunk()
      }
      let postEndDraw = frame.DrawRefCount
      let postContentKey = postChunk >= 0 ? frame.Chunks[postChunk].ContentKey : 0uL
      let postTopologyKey = postChunk >= 0 ? frame.Chunks[postChunk].TopologyKey : 0uL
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
        if roundedEndChunk >= 0 {
          localSig = MixHashValue(localSig, frame.Chunks[roundedEndChunk].ContentKey)
        }
        if imagePostChunk >= 0 {
          localSig = MixHashValue(localSig, frame.Chunks[imagePostChunk].ContentKey)
        }
        if outlinePostChunk >= 0 {
          localSig = MixHashValue(localSig, frame.Chunks[outlinePostChunk].ContentKey)
        }
      }

      let unsupportedAfter = unsupportedNodeCount + unsupportedPrimitiveCount + unsupportedDetailCount
      let canStoreCache = canSelfCache && !roundedLayer && unsupportedAfter == unsupportedBefore
        && textComplete && !node.Retired
        && (Portals.SourceChildCount(node) == 0 || (!pathClip.Emitted && !roundedOverflowClip && !mixedOverflowClip))
      if canStoreCache {
        let contextKey = BuildSelfContextKey(node, bounds, opacity, context, matchesParentOverflow)
        let opacityBits = uint32(BitConverter.SingleToInt32Bits(opacity))
        paintCache.CaptureSelfCommit(
          preOrigin,
          preEndDraw,
          preEndTransform,
          preEndClipMask,
          preEndClipChain,
          postStartDraw,
          postEndDraw,
          frame,
          node,
          bounds,
          chunkBounds,
          opacityBits,
          contextKey,
          node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry,
          transform.Index,
          clipIndex,
          activePathClipChainId,
          overflowPathClipChainId,
          childLocalClipBounds,
          axisAligned,
          childExactCullContextSafe,
          ownEmittedRectClips,
          ownEmittedPathClips,
          preHadVisualDraws || postHadVisualDraws,
          localSig,
          preContentKey,
          preTopologyKey,
          postContentKey,
          postTopologyKey)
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
      var finalWorldBounds = ownWorldBounds
      if !frame.Chunks[chunk].TextBounds.IsEmpty {
        let scroll = frame.ScrollOffset(transform.Index)
        let rawText = frame.Chunks[chunk].TextBounds
        let textBounds = ConservativeBounds{
          X: rawText.X - scroll.X,
          Y: rawText.Y - scroll.Y,
          Width: rawText.Width,
          Height: rawText.Height,
        }
        finalWorldBounds = hasAnyVisualDraws
          ? unionVulkanSceneBounds(finalWorldBounds, textBounds) : textBounds
        hasAnyVisualDraws = true
      }
      if shaderEffect != nil && !subtreeBounds.Bounds.IsEmpty {
        finalWorldBounds = unionVulkanSceneBounds(finalWorldBounds, subtreeBounds.Bounds)
      }
      let effectiveWorld = if !hasAnyVisualDraws {
        ConservativeBounds{}
      } else {
        IntersectBounds(IntersectBounds(finalWorldBounds, context.ActiveClipBounds), frame.ViewportBounds)
      }
      let worldSig = ComputeNodeWorldSignature(localSig, ownWorldTransformKey, context.ParentPathClipChainId,
        context.ParentClipChainDigest, context.SiblingOrdinal)
      paintCache.RecordVisitDamage(slot, !effectiveWorld.IsEmpty, effectiveWorld, worldSig, firstDrawOrdinal)
      if isolates && shaderEffect == nil {
        let opacityBitsForSig = uint64(uint32(BitConverter.SingleToInt32Bits(opacity)))
        let compositeSig = MixHashValue(
          MixHashValue(PathHashOffset, opacityBitsForSig),
          uint64(int32(node.BlendMode))) | 1uL
        let clippedSubtree = IntersectBounds(
          IntersectBounds(subtreeBounds.Bounds, context.ActiveClipBounds),
          frame.ViewportBounds)
        paintCache.RecordCompositeDamage(slot, compositeSig, clippedSubtree, firstDrawOrdinal)
      } else {
        paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, firstDrawOrdinal)
      }

      frame.SetActiveClipChain(context.ParentPathClipChainId)
    }
}

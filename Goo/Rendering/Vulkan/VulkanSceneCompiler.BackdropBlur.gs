package Goo

import System
import System.Numerics

internal class BackdropBlurEffect {
  shared {
    internal let Shared ShaderEffect =
      ShaderEffect(ShaderEffectProgram.LoadEmbedded("backdrop_blur.goo-effect", true), true)
  }
}

internal partial class VulkanSceneCompiler {
  private func EmitBackdropBlur(
    node Node,
    ownerId uint64,
    bounds ConservativeBounds,
    opacity float32,
    transformIndex int32,
    axisAligned bool,
    context VulkanSceneTraversalContext) {
      if node.BackdropBlur <= 0.0F {
        return
      }
      let transform = ResolveCompilerFrameTransform(transformIndex)
      let paintBounds = TransformCompilerBounds(bounds, transform)
      let worldTransform = ResolveCompilerFrameTransform(transformIndex, true)
      let worldBounds = TransformCompilerBounds(bounds, worldTransform)
      let visible = IntersectBounds(worldBounds, context.ActiveClipBounds)
      if visible.IsEmpty {
        return
      }
      var clipChainId = context.ParentPathClipChainId
      if HasRadius(node, bounds) || !axisAligned {
        let clip = ResolveRoundedOverflowClip(node, bounds, bounds, transformIndex, clipChainId, true)
        if !clip.Emitted {
          return
        }
        clipChainId = clip.ChainIndex
      }
      let sigma = node.BackdropBlur * MathF.Sqrt(MathF.Abs(transform.A * transform.D - transform.B * transform.C))
      let capture = IntersectBounds(visible.Inflate(sigma * BackdropBlurSigmaRadius), context.ActiveClipBounds)
      let originX = MathF.Floor(capture.X)
      let originY = MathF.Floor(capture.Y)
      let extentWidth = MathF.Max(1.0F, MathF.Ceiling(capture.Right) - originX)
      let extentHeight = MathF.Max(1.0F, MathF.Ceiling(capture.Bottom) - originY)
      let record = BackdropBlurRecord{
        Bounds: visible,
        PaintBounds: paintBounds,
        OriginX: originX,
        OriginY: originY,
        ExtentWidth: uint32(extentWidth),
        ExtentHeight: uint32(extentHeight),
        Opacity: opacity,
        Sigma: sigma,
        OffscreenTargetId: ResourceId{
          Kind: SceneResourceKind.OffscreenTarget,
          LogicalId: ownerId | BackdropBlurMaskBit,
          Version: 1uL,
        },
        TransformIndex: frame.ActiveTransformIndex,
      }
      frame.SetActiveClipChain(clipChainId)
      frame.AddBackdropBlur(record)
      frame.SetActiveClipChain(context.ParentPathClipChainId)
    }

  private func PreserveAncestorBackdropLayers(firstLayer int32) {
    var layerId = firstLayer
    while layerId != 0 {
      var layer = frame.Layers[layerId - 1]
      if (layer.Flags & uint32(LayerRecordFlags.OpaqueBackground)) != 0u
        || (layer.Flags & uint32(LayerRecordFlags.PreservesBackdrop)) != 0u {
        return
      }
      layer.Flags |= uint32(LayerRecordFlags.PreservesBackdrop)
      frame.Layers[layerId - 1] = layer
      layerId = layer.ParentClipLayerId
    }
  }

  private func HasReplacesBackdropDescendant(node Node) bool {
    if !ShaderEffectProgram.HasReplacesBackdropPrograms { return false }
    let children = node.Children
    for index in 0 ... children.Count {
      let child = children[index]
      if child.IsPortal || child.Retired || child.Display == Display.None
        || child.Visibility == Visibility.Hidden { continue }
      if styleMaskHas(child.AppliedMask, StyleField.ShaderEffect) {
        if let effect = child.ShaderEffect {
          if effect.Program.ReplacesBackdrop { return true }
        }
      }
      if HasReplacesBackdropDescendant(child) { return true }
    }
    return false
  }

  private func EmitIsolationLayerBegin(
    node Node,
    ownerId uint64,
    subtreeBounds VulkanSceneLayerCoverage,
    localOpacity float32,
    isolatesBlend bool,
    combinesEffectAndBlend bool,
    shaderEffect ShaderEffect?,
    context VulkanSceneTraversalContext,
    out layerRecord LayerRecord,
    out outerLayerRecord LayerRecord,
    out innerLayerRecord LayerRecord) {
      layerRecord = LayerRecord{}
      outerLayerRecord = LayerRecord{}
      innerLayerRecord = LayerRecord{}
      if combinesEffectAndBlend {
        innerLayerRecord = MakeLayerRecord(ownerId, subtreeBounds, 1.0F, BlendMode.Normal, shaderEffect)
        if shaderEffect?.BackdropOutset > 0.0F {
          innerLayerRecord.ParentClipLayerId = context.RoundedOverflowLayerId
        }
        outerLayerRecord = MakeLayerRecord(ownerId, subtreeBounds, localOpacity, node.BlendMode, nil)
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

  private func EmitIsolationLayerEnd(
    ownerId uint64,
    subtreeBounds VulkanSceneLayerCoverage,
    combinesEffectAndBlend bool,
    layerRecord LayerRecord,
    outerLayerRecord LayerRecord,
    innerLayerRecord LayerRecord,
    parentPathClipChainId int32) {
      frame.SetActiveClipChain(parentPathClipChainId)
      frame.SetActiveTransform(-1)
      frame.BeginChunk(ownerId, frameVersion, subtreeBounds.Bounds, false)
      if combinesEffectAndBlend {
        frame.SetActiveClipChain(0)
        frame.AddLayerEnd(innerLayerRecord)
        frame.SetActiveClipChain(parentPathClipChainId)
        frame.AddLayerEnd(outerLayerRecord)
      } else {
        frame.AddLayerEnd(layerRecord)
      }
      frame.EndChunk()
    }

  private func EmitGeneratorEffectNode(
    node Node,
    slot int32,
    ownerId uint64,
    chunk int32,
    firstDrawOrdinal int32,
    subtreeBounds VulkanSceneLayerCoverage,
    ownWorldBounds ConservativeBounds,
    ownWorldTransformKey uint64,
    localOpacity float32,
    isolatesBlend bool,
    generator ShaderEffect,
    overflowPathClipChainId int32,
    overflowPreflight VulkanRectOverflowClipPreflight,
    paddingEdgeBounds ConservativeBounds,
    transform VulkanSceneTransformState,
    context VulkanSceneTraversalContext) {
      if isolatesBlend {
        frame.AddLayerBegin(MakeLayerRecord(ownerId, subtreeBounds, localOpacity, node.BlendMode, nil))
      }
      frame.SetActiveClipChain(overflowPathClipChainId)
      let rectangularClip = overflowPreflight.BothAxes && overflowPreflight.RectangularEmittable
      if rectangularClip {
        frame.AddRectClipBegin(RectClipRecord{
          Bounds: paddingEdgeBounds, TransformIndex: transform.Index,
          ParentIndex: context.ParentRectClipIndex,
        })
        clipCount = clipCount + 1
      }
      frame.AddGeneratorEffect(MakeLayerRecord(ownerId, subtreeBounds,
        isolatesBlend ? 1.0F : localOpacity, BlendMode.Normal, generator))
      if rectangularClip {
        frame.AddRectClipEnd(RectClipRecord{
          Bounds: paddingEdgeBounds, TransformIndex: transform.Index,
          ParentIndex: context.ParentRectClipIndex,
        })
      }
      if isolatesBlend {
        frame.SetActiveClipChain(context.ParentPathClipChainId)
        frame.AddLayerEnd(MakeLayerRecord(ownerId, subtreeBounds, localOpacity, node.BlendMode, nil))
      }
      frame.EndChunk()
      emittedNodeCount = emittedNodeCount + 1
      RecordNodeVisitDamage(slot, true, ownWorldBounds, frame.Chunks[chunk].ContentKey,
        ownWorldTransformKey, context, firstDrawOrdinal)
      paintCache.RecordCompositeDamage(slot, 0uL, ConservativeBounds{}, firstDrawOrdinal)
    }
}

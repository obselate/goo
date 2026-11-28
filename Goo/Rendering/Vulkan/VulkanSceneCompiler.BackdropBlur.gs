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
      let capture = IntersectBounds(visible.Inflate(sigma * 3.0F), context.ActiveClipBounds)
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
}

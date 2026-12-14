package Goo

import System

internal partial class VulkanSceneCompiler {
  private const MaxVectorRenderDepth int32 = 1024

  private func PaintVectorAsset(
    node Node,
    ownerId uint64,
    bounds ConservativeBounds,
    opacity float32,
    transformIndex int32,
    parentClipChainId int32,
    activeClipBounds ConservativeBounds) {
      if bounds.IsEmpty || opacity <= 0.0F { return }
      guard let vectorState = VectorLayouts.Get(node), let asset = vectorState.Source else { return }
      let destX = BoxGeometry.ContentLeft(node)
      let destY = BoxGeometry.ContentTop(node)
      let destW = BoxGeometry.ContentWidth(node)
      let destH = BoxGeometry.ContentHeight(node)
      if destW <= 0.0F || destH <= 0.0F { return }
      if !PathCurves.ComputeShapeFitScaleAndOffset(
        float32(asset.ViewBoxWidth),
        float32(asset.ViewBoxHeight),
        destX,
        destY,
        destW,
        destH,
        vectorState.Fit,
        out var scaleX,
        out var scaleY,
        out var offsetX,
        out var offsetY) {
        return
      }
      let vpRecord = TransformRecord{
        A: scaleX,
        B: 0.0F,
        C: 0.0F,
        D: scaleY,
        TX: offsetX - scaleX * float32(asset.ViewBoxX),
        TY: offsetY - scaleY * float32(asset.ViewBoxY),
        ParentIndex: transformIndex,
      }
      painterTransformCount++
      frame.SetTransformNodeLimit(Math.Max(lastResult.VisibleNodeCount, visibleNodeCount) + painterTransformCount)
      let viewportTransformIndex = frame.AddTransform(vpRecord)
      let svgBox = ConservativeBounds{
        X: 0.0F,
        Y: 0.0F,
        Width: float32(asset.ViewBoxWidth),
        Height: float32(asset.ViewBoxHeight),
      }
      let doc = asset.Document
      let player = vectorState.Player
      frame.SetActiveTransform(viewportTransformIndex)
      frame.SetActiveClipChain(parentClipChainId)
      for i in 0 ... doc.Roots.Length {
        PaintVectorNode(node, vectorState, asset, doc, player, doc.Roots[i], 0,
          ownerId, svgBox, opacity, node.Color, viewportTransformIndex, parentClipChainId, activeClipBounds)
      }
      frame.SetActiveTransform(transformIndex)
      frame.SetActiveClipChain(parentClipChainId)
    }

  private func isIdentityVectorTransform(t Transform) bool ->
    (t.TranslateX.Unit == LengthUnit.Unset || (t.TranslateX.Unit == LengthUnit.Px && t.TranslateX.Value == 0.0F))
      && (t.TranslateY.Unit == LengthUnit.Unset || (t.TranslateY.Unit == LengthUnit.Px && t.TranslateY.Value == 0.0F))
      && t.Rotate == 0.0 && t.Scale == 1.0 && t.ScaleX == 1.0 && t.ScaleY == 1.0
      && t.SkewX == 0.0 && t.SkewY == 0.0

  private func buildVectorTransform(t Transform, svgBox ConservativeBounds) PrimitiveTransform {
    let rad = (t.Rotate % 360.0) * Math.PI / 180.0
    let cosR = float32(Math.Cos(rad))
    let sinR = float32(Math.Sin(rad))
    let tanX = t.SkewX == 0.0 ? 0.0F : float32(Math.Tan((t.SkewX % 360.0) * Math.PI / 180.0))
    let tanY = t.SkewY == 0.0 ? 0.0F : float32(Math.Tan((t.SkewY % 360.0) * Math.PI / 180.0))
    let sx = float32(t.Scale * t.ScaleX)
    let sy = float32(t.Scale * t.ScaleY)
    let tx = t.TranslateX.Unit == LengthUnit.Percent ? t.TranslateX.Value * 0.01F * svgBox.Width : t.TranslateX.PxValue
    let ty = t.TranslateY.Unit == LengthUnit.Percent ? t.TranslateY.Value * 0.01F * svgBox.Height : t.TranslateY.PxValue
    return PrimitiveTransform{
      A: (cosR - sinR * tanY) * sx,
      B: (sinR + cosR * tanY) * sx,
      C: (cosR * tanX - sinR) * sy,
      D: (sinR * tanX + cosR) * sy,
      TX: tx,
      TY: ty,
    }
  }

  private func CountNodeVectorDraws(node Node) int32 {
    guard let vectorState = VectorLayouts.Get(node), let asset = vectorState.Source else { return 0 }
    let doc = asset.Document
    let player = vectorState.Player
    var draws int32 = 0
    for i in 0 ... doc.Roots.Length {
      countVectorDraws(asset, doc, player, doc.Roots[i], 0, ref draws)
      if draws >= 2 { return 2 }
    }
    return draws
  }

  private func countVectorDraws(
    asset VectorAsset,
    doc VectorAssetDocument,
    player VectorAnimationPlayer?,
    nodeIndex int32,
    depth int32,
    ref draws int32) {
      if draws >= 2 || depth >= MaxVectorRenderDepth { return }
      let vnode = doc.Nodes[nodeIndex]
      let localOpacity = player != nil ? player.EffectiveOpacity(nodeIndex, vnode.Opacity) : float32(vnode.Opacity)
      if localOpacity <= 0.0F { return }
      let rawPath = player != nil ? player.EffectivePath(nodeIndex, vnode.Path) : vnode.Path
      if rawPath.CommandCount != 0 {
        if vnode.Fill != nil {
          draws++
          if draws >= 2 { return }
        }
        if asset.IsStrokeVisible(nodeIndex, vnode.Stroke) {
          draws++
          if draws >= 2 { return }
        }
      }
      if vnode.Text != nil {
        draws++
        if draws >= 2 { return }
      }
      let firstChild = doc.FirstChildren[nodeIndex]
      let childCount = doc.ChildCounts[nodeIndex]
      if firstChild >= 0 {
        for ci in firstChild ... firstChild + childCount {
          countVectorDraws(asset, doc, player, ci, depth + 1, ref draws)
          if draws >= 2 { return }
        }
      }
    }

  private func computeVectorSubtreeWorldBounds(
    asset VectorAsset,
    doc VectorAssetDocument,
    player VectorAnimationPlayer?,
    nodeIndex int32,
    depth int32,
    svgBox ConservativeBounds,
    worldTransform PrimitiveTransform,
    ref hasBounds bool,
    ref acc ConservativeBounds) {
      if depth >= MaxVectorRenderDepth { return }
      let vnode = doc.Nodes[nodeIndex]
      let localOpacity = player != nil ? player.EffectiveOpacity(nodeIndex, vnode.Opacity) : float32(vnode.Opacity)
      if localOpacity <= 0.0F { return }
      let rawPath = player != nil ? player.EffectivePath(nodeIndex, vnode.Path) : vnode.Path
      if rawPath.CommandCount != 0 {
        let geom = PathGeometry.For(rawPath)
        var localBounds = ConservativeBounds{
          X: geom.MinX,
          Y: geom.MinY,
          Width: geom.MaxX - geom.MinX,
          Height: geom.MaxY - geom.MinY,
        }
        if let baseStroke = vnode.Stroke {
          var sw = float32(baseStroke.Width)
          var miter = float32(baseStroke.MiterLimit)
          var cap = baseStroke.Cap
          var join = baseStroke.Join
          if let p = player && p.TryEffectiveStroke(nodeIndex, out var ov) {
            sw = ov.Width
            miter = ov.MiterLimit
            cap = ov.Cap
            join = ov.Join
          }
          if sw > 0.0F {
            localBounds = localBounds.Inflate(resolveShapeStrokeExtent(sw, join, miter, cap))
          }
        }
        if !localBounds.IsEmpty {
          let wb = TransformCompilerBounds(localBounds, worldTransform).Inflate(1.0F)
          if !wb.IsEmpty {
            acc = hasBounds ? unionVulkanSceneBounds(acc, wb) : wb
            hasBounds = true
          }
        }
      }
      if vnode.Text != nil {
        let wb = TransformCompilerBounds(svgBox, worldTransform).Inflate(1.0F)
        if !wb.IsEmpty {
          acc = hasBounds ? unionVulkanSceneBounds(acc, wb) : wb
          hasBounds = true
        }
      }
      let firstChild = doc.FirstChildren[nodeIndex]
      let childCount = doc.ChildCounts[nodeIndex]
      if firstChild >= 0 {
        for ci in firstChild ... firstChild + childCount {
          let childVNode = doc.Nodes[ci]
          let ct = player != nil ? player.EffectiveTransform(ci, childVNode.Transform) : childVNode.Transform
          let childWorld = isIdentityVectorTransform(ct)
            ? worldTransform
            : ComposeCompilerTransform(worldTransform, buildVectorTransform(ct, svgBox))
          computeVectorSubtreeWorldBounds(asset, doc, player, ci, depth + 1, svgBox, childWorld, ref hasBounds, ref acc)
        }
      }
    }

  private func PaintVectorNode(
    node Node,
    vectorState NodeVectorState,
    asset VectorAsset,
    doc VectorAssetDocument,
    player VectorAnimationPlayer?,
    nodeIndex int32,
    depth int32,
    ownerId uint64,
    svgBox ConservativeBounds,
    inheritedOpacity float32,
    inheritedColor Color,
    parentTransformIndex int32,
    parentClipChainId int32,
    activeClipBounds ConservativeBounds) {
      if depth >= MaxVectorRenderDepth {
        throw InvalidOperationException("Vector asset render depth exceeded")
      }
      let vnode = doc.Nodes[nodeIndex]
      let localOpacity = player != nil ? player.EffectiveOpacity(nodeIndex, vnode.Opacity) : float32(vnode.Opacity)
      if localOpacity <= 0.0F { return }
      let localColor = vnode.LocalColor ?? inheritedColor

      var activeTransformIndex = parentTransformIndex
      let localTransform = player != nil ? player.EffectiveTransform(nodeIndex, vnode.Transform) : vnode.Transform
      if !isIdentityVectorTransform(localTransform) {
        let m = buildVectorTransform(localTransform, svgBox)
        painterTransformCount++
        frame.SetTransformNodeLimit(Math.Max(lastResult.VisibleNodeCount, visibleNodeCount) + painterTransformCount)
        activeTransformIndex = frame.AddTransform(TransformRecord{
          A: m.A, B: m.B, C: m.C, D: m.D, TX: m.TX, TY: m.TY,
          ParentIndex: parentTransformIndex,
        })
      }
      frame.SetActiveTransform(activeTransformIndex)

      var draws int32 = 0
      let isolates = if localOpacity < 1.0F {
        countVectorDraws(asset, doc, player, nodeIndex, depth, ref draws)
        draws >= 2
      } else { false }

      var layerRecord LayerRecord
      var layerBaseClipChainId = parentClipChainId
      var nodeOpacity = inheritedOpacity * localOpacity
      if isolates {
        let worldTransform = ResolveCompilerFrameTransform(activeTransformIndex)
        var hasWorldBounds = false
        var worldBounds = ConservativeBounds{}
        computeVectorSubtreeWorldBounds(asset, doc, player, nodeIndex, depth, svgBox, worldTransform,
          ref hasWorldBounds, ref worldBounds)
        if !hasWorldBounds {
          worldBounds = TransformCompilerBounds(svgBox, worldTransform).Inflate(1.0F)
        }
        let clippedBounds = IntersectBounds(worldBounds, activeClipBounds)
        let coverage = VulkanSceneLayerCoverage{
          Bounds: clippedBounds.IsEmpty ? worldBounds : clippedBounds,
          PaintBounds: worldBounds,
        }
        let layerOwnerId = ownerId ^ (uint64(nodeIndex + 1) * 11400714819323198485uL)
        frame.SetActiveClipChain(parentClipChainId)
        frame.SetActiveTransform(activeTransformIndex)
        layerRecord = MakeLayerRecord(layerOwnerId, coverage, inheritedOpacity * localOpacity, BlendMode.Normal, nil)
        frame.AddLayerBegin(layerRecord)
        layerBaseClipChainId = 0
        nodeOpacity = 1.0F
      }

      var activeClipChainId = layerBaseClipChainId
      frame.SetActiveClipChain(activeClipChainId)
      let identityMapping = PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F }
      let deviceScale = PathDeviceScale(activeTransformIndex)

      if vnode.ClipPath.CommandCount != 0 && TryResolvePathClipParentDepth(activeClipChainId, out var clipParentDepth) {
        let drawClip = deviceScale > 0.0F ? PathGeometry.ForDrawing(vnode.ClipPath, deviceScale) : vnode.ClipPath
        let clipGeom = PathGeometry.For(drawClip)
        let closedBounds = ClosedPathBounds(clipGeom)
        var clipKey = ClipContentKey(node, drawClip, ContentFit.Fill, uint32(vnode.ClipPathFillRule), svgBox, activeTransformIndex)
        clipKey = MixPathHash(clipKey, uint64(nodeIndex + 1) * 1315423911uL)
        if !clipGeom.HasFillContour || closedBounds.IsEmpty {
          let zeroClip = AppendZeroPathClip(activeClipChainId, clipKey)
          activeClipChainId = zeroClip.ChainIndex
          frame.SetActiveClipChain(activeClipChainId)
        } else if let encoding = PathBandEncoder.EnsureEncoded(drawClip) {
          let clipCoverage = unionVulkanSceneBounds(svgBox, closedBounds.Inflate(1.0F))
          let clip = PublishPathClip(activeClipChainId, clipParentDepth, clipKey, encoding,
            clipCoverage, identityMapping, ContentFit.Fill, uint32(vnode.ClipPathFillRule), activeTransformIndex)
          if clip.Emitted {
            activeClipChainId = clip.ChainIndex
            pathClipCount = pathClipCount + 1
            frame.SetActiveClipChain(activeClipChainId)
          }
        }
      }

      let rawPath = player != nil ? player.EffectivePath(nodeIndex, vnode.Path) : vnode.Path
      if rawPath.CommandCount != 0 {
        let drawPath = deviceScale > 0.0F ? PathGeometry.ForDrawing(rawPath, deviceScale) : rawPath
        if drawPath.CommandCount != 0 {
          let geom = PathGeometry.For(drawPath)
          let pathBounds = ConservativeBounds{
            X: geom.MinX,
            Y: geom.MinY,
            Width: geom.MaxX - geom.MinX,
            Height: geom.MaxY - geom.MinY,
          }
          let coverage = pathBounds.IsEmpty ? svgBox : unionVulkanSceneBounds(svgBox, pathBounds.Inflate(1.0F))
          if let fill = vnode.Fill {
            if let gradient = fill.Gradient {
              if geom.HasFillContour && TryResolvePathClipParentDepth(activeClipChainId, out var parentDepth) {
                if let encoding = PathBandEncoder.EnsureEncoded(drawPath) {
                  var key = ClipContentKey(node, drawPath, ContentFit.Fill, uint32(vnode.FillRule), coverage, activeTransformIndex)
                  key = MixPathHash(key, uint64(nodeIndex + 1) * 2654435761uL)
                  let clip = PublishPathClip(activeClipChainId, parentDepth, key, encoding,
                    coverage, identityMapping, ContentFit.Fill, uint32(vnode.FillRule), activeTransformIndex)
                  if clip.Emitted {
                    frame.SetActiveClipChain(clip.ChainIndex)
                    PaintGradient(node, gradient, svgBox, nodeOpacity, activeTransformIndex,
                      clipOwnsOuterCoverage: true, paintBounds: coverage, currentColorOverride: localColor)
                    frame.SetActiveClipChain(activeClipChainId)
                  }
                }
              }
            } else {
              var fillColor Color
              if let p = player && p.TryEffectiveFillColor(nodeIndex, out var animatedColor) {
                fillColor = animatedColor
              } else if fill.IsCurrentColor {
                let alpha = fill.Color.A01
                fillColor = alpha >= 1.0F
                  ? localColor
                  : Color.FromNormalized(localColor.R01, localColor.G01, localColor.B01, localColor.A01 * alpha)
              } else {
                fillColor = fill.Color
              }
              if fillColor.A > uint8(0) {
                let needsStrokeBands = asset.IsStrokeVisible(nodeIndex, vnode.Stroke)
                  && vnode.Stroke?.VectorEffect == VectorEffect.NonScalingStroke
                TryEmitShapeBand(drawPath, needsStrokeBands, coverage, PathStrokeStyle{}, false,
                  fillColor.ToPackedRgba(), uint32(vnode.FillRule), nodeOpacity, identityMapping, activeTransformIndex)
              }
            }
          }

          if let baseStroke = vnode.Stroke {
            var sw = float32(baseStroke.Width)
            var miter = float32(baseStroke.MiterLimit)
            var cap = baseStroke.Cap
            var join = baseStroke.Join
            var dashes = baseStroke.InternalDashes
            if let p = player && p.TryEffectiveStroke(nodeIndex, out var ov) {
              sw = ov.Width
              miter = ov.MiterLimit
              cap = ov.Cap
              join = ov.Join
              dashes = ov.Dashes
            }
            var strokeColor Color
            if let p = player && p.TryEffectiveStrokeColor(nodeIndex, out var animatedStrokeColor) {
              strokeColor = animatedStrokeColor
            } else if baseStroke.Paint.IsCurrentColor {
              let alpha = baseStroke.Paint.Color.A01
              strokeColor = alpha >= 1.0F
                ? localColor
                : Color.FromNormalized(localColor.R01, localColor.G01, localColor.B01, localColor.A01 * alpha)
            } else {
              strokeColor = baseStroke.Paint.Color
            }
            if sw > 0.0F && strokeColor.A > uint8(0) {
              let extent = resolveShapeStrokeExtent(sw, join, miter, cap)
              if baseStroke.VectorEffect == VectorEffect.NonScalingStroke {
                let style = PathStrokeStyle{
                  Width: sw, Cap: cap, Join: join, MiterLimit: miter, Start: 0.0F, End: 1.0F, Dashes: dashes,
                }
                TryEmitShapeBand(drawPath, true, coverage.Inflate(extent), style, true,
                  strokeColor.ToPackedRgba(), 0u, nodeOpacity, identityMapping, activeTransformIndex)
              } else {
                let outline = PathStrokeCache.Shared.Resolve(drawPath, identityMapping, sw,
                  cap, join, miter, dashes, 0.0, 1.0)
                if outline.CommandCount != 0 {
                  TryEmitShapeBand(outline, false, coverage.Inflate(extent), PathStrokeStyle{}, true,
                    strokeColor.ToPackedRgba(), 0u, nodeOpacity, identityMapping, activeTransformIndex)
                }
              }
            }
          }
        }
      }

      if let vtext = vnode.Text {
        if let renderer = textScene {
          let textNode = vectorState.EnsureTextNode(nodeIndex, doc.Nodes.Length, vtext, localColor)
          var complete bool
          let emitted = renderer.Emit(frame, textNode, nodeOpacity, activeTransformIndex, out complete,
            baseClipChainId: activeClipChainId)
          FinishTextEmit(renderer, node, emitted, VulkanSceneUnsupportedKind.Text, VulkanSceneUnsupportedPrimitive.Text)
        }
      }

      let firstChild = doc.FirstChildren[nodeIndex]
      let childCount = doc.ChildCounts[nodeIndex]
      if firstChild >= 0 {
        for ci in firstChild ... firstChild + childCount {
          PaintVectorNode(node, vectorState, asset, doc, player, ci, depth + 1,
            ownerId, svgBox, nodeOpacity, localColor, activeTransformIndex, activeClipChainId, activeClipBounds)
        }
      }

      frame.SetActiveClipChain(layerBaseClipChainId)
      if isolates {
        frame.SetActiveClipChain(parentClipChainId)
        frame.SetActiveTransform(-1)
        frame.AddLayerEnd(layerRecord)
      }
      frame.SetActiveTransform(parentTransformIndex)
      frame.SetActiveClipChain(parentClipChainId)
    }
}

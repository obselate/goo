package Goo

import System
import System.Runtime.CompilerServices

internal partial class VulkanSceneCompiler {
  private func ShapePaintNeedsMask(node Node) bool {
    if node.Kind != NodeKind.Shape || node.ShapePainterDraw != nil {
      return false
    }
    if node.ShapeFillGradient != nil {
      return true
    }
    if !node.HasBackgroundImageState {
      return false
    }
    return BackgroundImageLayouts.Source(node) != nil
  }

  private func TryResolvePathClipParentDepth(
    parentChainId int32,
    out parentDepth int32) bool{
      parentDepth = 0
      if parentChainId < 0 || parentChainId >= frame.ClipChainCount {
        return false
      }
      parentDepth = parentChainId == 0 ? 0 : frame.ClipChains[parentChainId].Depth
      return parentDepth < MaxPathClipDepth
    }

  private func AppendZeroPathClip(
    parentChainId int32,
    contentKey uint64) VulkanScenePathClipResult{
      let chain = frame.AddZeroClipChain(parentChainId, contentKey)
      clipChainCount = frame.ClipChainCount - 1
      return VulkanScenePathClipResult{ Emitted: true, ChainIndex: chain }
    }

  private func PublishPathClip(
    parentChainId int32,
    parentDepth int32,
    contentKey uint64,
    encoding PathBandEncoding,
    bounds ConservativeBounds,
    mapping PathMapping,
    fit ContentFit,
    fillRule uint32,
    transformIndex int32) VulkanScenePathClipResult{
      let baseWord = frame.GetOrAddPath(encoding)
      let mask = frame.AddClipMask(ClipMaskRecord{
        Encoding: encoding,
        GeometryRevision: encoding.GeometryRevision,
        AtlasWordOffset: baseWord,
        AtlasWordCount: uint32(encoding.WordCount),
        Bounds: bounds,
        PathBounds: MappedPathBounds(encoding.Bounds, mapping),
        Fit: fit,
        FillRule: fillRule,
        ScaleX: mapping.ScaleX,
        ScaleY: mapping.ScaleY,
        TranslateX: mapping.TranslateX,
        TranslateY: mapping.TranslateY,
        TransformIndex: transformIndex,
        ContentKey: contentKey,
      })
      clipMaskCount = frame.ClipMaskCount
      let chain = frame.AddClipChain(ClipChainRecord{
        ParentIndex: parentChainId,
        MaskIndex: mask,
        Depth: parentDepth + 1,
        Flags: uint32(SceneClipChainFlags.None),
        ContentKey: contentKey,
      })
      clipChainCount = frame.ClipChainCount - 1
      return VulkanScenePathClipResult{ Emitted: true, ChainIndex: chain }
    }

  private func ResolveShapePaintClip(
    node Node,
    bounds ConservativeBounds,
    shape ResolvedShapeGeometry,
    transformIndex int32,
    parentChainId int32) VulkanScenePathClipResult{
      if !TryResolvePathClipParentDepth(parentChainId, out var parentDepth) {
        return VulkanScenePathClipResult{}
      }
      let mapping = shape.Mapping
      let shapePath = shape.Path
      let contentKey = ClipContentKey(node, shapePath, ContentFit.Fill,
        uint32(node.ShapeFillRule), bounds, transformIndex)
      let geometry = PathGeometry.For(shapePath)
      let closedBounds = ClosedPathBounds(geometry)
      if !geometry.HasFillContour || closedBounds.IsEmpty {
        return AppendZeroPathClip(parentChainId, contentKey)
      }
      guard let encoding = PathBandEncoder.EnsureEncoded(shapePath) else {
        return AppendZeroPathClip(parentChainId, contentKey)
      }
      let coverage = node.ShapeFillGradient != nil
      ? unionVulkanSceneBounds(bounds, MappedPathBounds(closedBounds, mapping).Inflate(1.0F))
      : bounds
      return PublishPathClip(parentChainId, parentDepth, contentKey, encoding,
        coverage, mapping, ContentFit.Fill, uint32(node.ShapeFillRule), transformIndex)
    }

  private func MatchesRoundedOverflow(
    node Node,
    bounds ConservativeBounds,
    transformIndex int32,
    context VulkanSceneTraversalContext) bool {
      guard let owner = context.RoundedOverflowOwner else { return false }
      if !HasRadius(node, bounds) { return false }
      let ownerBounds = NodeBounds(owner)
      let clipBounds = PaddingEdgeBounds(owner, ownerBounds)
      if bounds.IsEmpty || clipBounds.IsEmpty { return false }
      let transform = ResolveCompilerFrameTransform(transformIndex)
      let clipTransform = ResolveCompilerFrameTransform(context.RoundedOverflowTransformIndex)
      if transform.A * bounds.Width != clipTransform.A * clipBounds.Width
        || transform.B * bounds.Width != clipTransform.B * clipBounds.Width
        || transform.C * bounds.Height != clipTransform.C * clipBounds.Height
        || transform.D * bounds.Height != clipTransform.D * clipBounds.Height
        || transform.A * bounds.X + transform.C * bounds.Y + transform.TX
          != clipTransform.A * clipBounds.X + clipTransform.C * clipBounds.Y + clipTransform.TX
        || transform.B * bounds.X + transform.D * bounds.Y + transform.TY
          != clipTransform.B * clipBounds.X + clipTransform.D * clipBounds.Y + clipTransform.TY {
          return false
        }
      let topLeft = PaddingEdgeRadius(owner, owner.BorderTopLeftRadius,
        owner.BorderRadius, ownerBounds, clipBounds, true, true)
      let topRight = PaddingEdgeRadius(owner, owner.BorderTopRightRadius,
        owner.BorderRadius, ownerBounds, clipBounds, false, true)
      let bottomRight = PaddingEdgeRadius(owner, owner.BorderBottomRightRadius,
        owner.BorderRadius, ownerBounds, clipBounds, false, false)
      let bottomLeft = PaddingEdgeRadius(owner, owner.BorderBottomLeftRadius,
        owner.BorderRadius, ownerBounds, clipBounds, true, false)
      return Radius(node.BorderTopLeftRadius, node.BorderRadius, bounds) / bounds.Width
          == topLeft / clipBounds.Width
        && Radius(node.BorderTopLeftRadius, node.BorderRadius, bounds) / bounds.Height
          == topLeft / clipBounds.Height
        && Radius(node.BorderTopRightRadius, node.BorderRadius, bounds) / bounds.Width
          == topRight / clipBounds.Width
        && Radius(node.BorderTopRightRadius, node.BorderRadius, bounds) / bounds.Height
          == topRight / clipBounds.Height
        && Radius(node.BorderBottomRightRadius, node.BorderRadius, bounds) / bounds.Width
          == bottomRight / clipBounds.Width
        && Radius(node.BorderBottomRightRadius, node.BorderRadius, bounds) / bounds.Height
          == bottomRight / clipBounds.Height
        && Radius(node.BorderBottomLeftRadius, node.BorderRadius, bounds) / bounds.Width
          == bottomLeft / clipBounds.Width
        && Radius(node.BorderBottomLeftRadius, node.BorderRadius, bounds) / bounds.Height
          == bottomLeft / clipBounds.Height
    }


  private func PublishAnalyticBoxClip(
    parentChainId int32,
    parentDepth int32,
    contentKey uint64,
    bounds ConservativeBounds,
    topLeft float32,
    topRight float32,
    bottomRight float32,
    bottomLeft float32,
    transformIndex int32) VulkanScenePathClipResult {
      let mask = frame.AddClipMask(ClipMaskRecord{
        Bounds: bounds,
        ScaleX: bounds.Width,
        ScaleY: bounds.Height,
        TranslateX: bounds.X,
        TranslateY: bounds.Y,
        TransformIndex: transformIndex,
        ContentKey: contentKey,
        AnalyticBox: true,
        RadiusTopLeft: topLeft,
        RadiusTopRight: topRight,
        RadiusBottomRight: bottomRight,
        RadiusBottomLeft: bottomLeft,
      })
      clipMaskCount = frame.ClipMaskCount
      let chain = frame.AddClipChain(ClipChainRecord{
        ParentIndex: parentChainId,
        MaskIndex: mask,
        Depth: parentDepth + 1,
        Flags: uint32(SceneClipChainFlags.None),
        ContentKey: contentKey,
      })
      clipChainCount = frame.ClipChainCount - 1
      return VulkanScenePathClipResult{ Emitted: true, ChainIndex: chain }
    }

  private func PublishLinearMaskClip(
    parentChainId int32,
    parentDepth int32,
    contentKey uint64,
    bounds ConservativeBounds,
    fadeTop float32,
    fadeRight float32,
    fadeBottom float32,
    fadeLeft float32,
    transformIndex int32) VulkanScenePathClipResult {
      let mask = frame.AddClipMask(ClipMaskRecord{
        Bounds: bounds,
        ScaleX: bounds.Width,
        ScaleY: bounds.Height,
        TranslateX: bounds.X,
        TranslateY: bounds.Y,
        TransformIndex: transformIndex,
        ContentKey: contentKey,
        LinearMask: true,
        RadiusTopLeft: fadeTop,
        RadiusTopRight: fadeRight,
        RadiusBottomRight: fadeBottom,
        RadiusBottomLeft: fadeLeft,
      })
      clipMaskCount = frame.ClipMaskCount
      let chain = frame.AddClipChain(ClipChainRecord{
        ParentIndex: parentChainId,
        MaskIndex: mask,
        Depth: parentDepth + 1,
        Flags: uint32(SceneClipChainFlags.None),
        ContentKey: contentKey,
      })
      clipChainCount = frame.ClipChainCount - 1
      return VulkanScenePathClipResult{ Emitted: true, ChainIndex: chain }
    }

  private func ResolveEffectiveOverflowFade(
    node Node,
    clipBounds ConservativeBounds,
    out fadeTop float32,
    out fadeRight float32,
    out fadeBottom float32,
    out fadeLeft float32) bool {
      fadeTop = 0.0F
      fadeRight = 0.0F
      fadeBottom = 0.0F
      fadeLeft = 0.0F
      if !node.HasOverflowFade || clipBounds.IsEmpty { return false }
      if !OverflowFading.ResolveEdges(node, clipBounds.Width, clipBounds.Height,
        out fadeLeft, out fadeTop, out fadeRight, out fadeBottom) {
        return false
      }
      if node.OverflowX == Overflow.Visible {
        fadeLeft = 0.0F
        fadeRight = 0.0F
      } else if node.OverflowX == Overflow.Scroll {
        let sx = MathF.Max(0.0F, node.ScrollX)
        let remX = MathF.Max(0.0F, maxScrollX(node) - sx)
        fadeLeft = MathF.Min(fadeLeft, sx)
        fadeRight = MathF.Min(fadeRight, remX)
      }
      if node.OverflowY == Overflow.Visible {
        fadeTop = 0.0F
        fadeBottom = 0.0F
      } else if node.OverflowY == Overflow.Scroll {
        let sy = MathF.Max(0.0F, node.ScrollY)
        let remY = MathF.Max(0.0F, maxScrollY(node) - sy)
        fadeTop = MathF.Min(fadeTop, sy)
        fadeBottom = MathF.Min(fadeBottom, remY)
      }
      return fadeTop > 0.0F || fadeRight > 0.0F || fadeBottom > 0.0F || fadeLeft > 0.0F
    }

  private func ResolveOverflowFadeClip(
    node Node,
    clipBounds ConservativeBounds,
    transformIndex int32,
    parentChainId int32) VulkanScenePathClipResult {
      if !ResolveEffectiveOverflowFade(node, clipBounds,
        out var fadeTop, out var fadeRight, out var fadeBottom, out var fadeLeft) {
        return VulkanScenePathClipResult{}
      }
      if !TryResolvePathClipParentDepth(parentChainId, out var parentDepth) {
        return VulkanScenePathClipResult{}
      }
      let stableId = OwnerId(node) | LinearFadeMaskBit
      var contentKey = AnalyticClipContentKey(
        stableId, clipBounds, fadeTop, fadeRight, fadeBottom, fadeLeft, transformIndex)
      contentKey = MixPathHash(contentKey, LinearFadeMaskBit)
      return PublishLinearMaskClip(
        parentChainId, parentDepth, contentKey,
        clipBounds, fadeTop, fadeRight, fadeBottom, fadeLeft, transformIndex)
    }

  private func ResolveTextTrimmingFadeClip(
    node Node,
    transformIndex int32,
    parentChainId int32) VulkanScenePathClipResult {
      if node.Kind != NodeKind.Text || node.TextTrimming != TextTrimming.Fade {
        return VulkanScenePathClipResult{}
      }
      let contentWidth = BoxGeometry.ContentWidth(node)
      let contentHeight = BoxGeometry.ContentHeight(node)
      if contentWidth <= 0.0F || contentHeight <= 0.0F {
        return VulkanScenePathClipResult{}
      }
      let layout = TextLayouts.For(node, contentWidth)
      let overflows = layout.Width > contentWidth + 0.5F || layout.Clamped
      if !overflows {
        return VulkanScenePathClipResult{}
      }
      if !TryResolvePathClipParentDepth(parentChainId, out var parentDepth) {
        return VulkanScenePathClipResult{}
      }
      let rtl = layout.Lines.Count > 0
        ? layout.Lines[layout.Lines.Count - 1].RightToLeft
        : node.Direction == Direction.RightToLeft
      var fadeWidth = OverflowFading.ResolveEdge(
        OverflowFading.GetEdge(node, rtl ? StyleField.OverflowFadeLeft : StyleField.OverflowFadeRight),
        contentWidth)
      if fadeWidth <= 0.0F {
        fadeWidth = DefaultTextTrimFadeLineHeights * TextLayouts.resolvedLineHeight(node)
      }
      fadeWidth = MathF.Min(fadeWidth, contentWidth)
      if fadeWidth <= 0.0F {
        return VulkanScenePathClipResult{}
      }
      var contentBounds = ConservativeBounds{
        X: BoxGeometry.ContentLeft(node),
        Y: BoxGeometry.ContentTop(node),
        Width: contentWidth,
        Height: contentHeight,
      }
      if layout.Clamped && layout.Width <= contentWidth + 0.5F && layout.Lines.Count > 0 {
        let lastIndex = layout.Lines.Count - 1
        let lastLine = layout.Lines[lastIndex]
        let lastWidth = if let rich = layout.Rich { rich.Lines[lastIndex].Width } else { lastLine.Width }
        if lastWidth > 0.0F {
          let lastX = contentBounds.X + TextLayouts.lineOffset(node, lastWidth, lastLine.RightToLeft, contentWidth)
          let clampedLeft = MathF.Max(contentBounds.X, lastX)
          let clampedRight = MathF.Min(contentBounds.X + contentWidth, lastX + lastWidth)
          if clampedRight > clampedLeft {
            contentBounds = ConservativeBounds{
              X: clampedLeft,
              Y: contentBounds.Y,
              Width: clampedRight - clampedLeft,
              Height: contentHeight,
            }
            fadeWidth = MathF.Min(fadeWidth, contentBounds.Width)
          }
        }
      }
      let fadeLeft = rtl ? fadeWidth : 0.0F
      let fadeRight = rtl ? 0.0F : fadeWidth
      let stableId = OwnerId(node) | LinearFadeMaskBit
      var contentKey = AnalyticClipContentKey(
        stableId, contentBounds, 0.0F, fadeRight, 0.0F, fadeLeft, transformIndex)
      contentKey = MixPathHash(contentKey, LinearFadeMaskBit)
      return PublishLinearMaskClip(
        parentChainId, parentDepth, contentKey,
        contentBounds, 0.0F, fadeRight, 0.0F, fadeLeft, transformIndex)
    }

  private func AnalyticClipContentKey(
    stableId uint64,
    bounds ConservativeBounds,
    topLeft float32,
    topRight float32,
    bottomRight float32,
    bottomLeft float32,
    transformIndex int32) uint64 {
      var hash = PathHashOffset
      hash = MixPathHash(hash, stableId)
      hash = HashPathBounds(hash, bounds)
      hash = HashPathFloat(hash, topLeft)
      hash = HashPathFloat(hash, topRight)
      hash = HashPathFloat(hash, bottomRight)
      hash = HashPathFloat(hash, bottomLeft)
      var index = transformIndex
      var guardCount int32 = 0
      while index >= 0 && index < frame.TransformCount && guardCount < frame.TransformCount {
        let transform = frame.Transforms[index]
        hash = HashPathFloat(hash, transform.A)
        hash = HashPathFloat(hash, transform.B)
        hash = HashPathFloat(hash, transform.C)
        hash = HashPathFloat(hash, transform.D)
        hash = HashPathFloat(hash, transform.TX)
        hash = HashPathFloat(hash, transform.TY)
        index = transform.ParentIndex
        guardCount = guardCount + 1
      }
      return hash
    }

  private func ResolveRoundedOverflowClip(
    node Node,
    bounds ConservativeBounds,
    clipBounds ConservativeBounds,
    transformIndex int32,
    parentChainId int32,
    borderBox bool = false) VulkanScenePathClipResult{
      let maskBit = borderBox ? BackdropBlurMaskBit : OverflowClipMaskBit
      if bounds.IsEmpty {
        return VulkanScenePathClipResult{}
      }
      if !TryResolvePathClipParentDepth(parentChainId, out var parentDepth) {
        return VulkanScenePathClipResult{}
      }
      if clipBounds.IsEmpty {
        let stableId = OwnerId(node) | maskBit
        var contentKey = HashPathBounds(stableId, clipBounds)
        contentKey = MixPathHash(contentKey, maskBit)
        return AppendZeroPathClip(parentChainId, contentKey)
      }
      let topLeft = borderBox ? Radius(node.BorderTopLeftRadius, node.BorderRadius, bounds)
        : PaddingEdgeRadius(node, node.BorderTopLeftRadius,
          node.BorderRadius, bounds, clipBounds, true, true)
      let topRight = borderBox ? Radius(node.BorderTopRightRadius, node.BorderRadius, bounds)
        : PaddingEdgeRadius(node, node.BorderTopRightRadius,
          node.BorderRadius, bounds, clipBounds, false, true)
      let bottomRight = borderBox ? Radius(node.BorderBottomRightRadius, node.BorderRadius, bounds)
        : PaddingEdgeRadius(node, node.BorderBottomRightRadius,
          node.BorderRadius, bounds, clipBounds, false, false)
      let bottomLeft = borderBox ? Radius(node.BorderBottomLeftRadius, node.BorderRadius, bounds)
        : PaddingEdgeRadius(node, node.BorderBottomLeftRadius,
          node.BorderRadius, bounds, clipBounds, true, false)
      let stableId = OwnerId(node) | maskBit
      let contentKey = AnalyticClipContentKey(
        stableId, clipBounds, topLeft, topRight, bottomRight, bottomLeft, transformIndex)
      return PublishAnalyticBoxClip(
        parentChainId, parentDepth, contentKey,
        clipBounds, topLeft, topRight, bottomRight, bottomLeft, transformIndex)
    }

  private func ResolveMixedOverflowClip(
    node Node,
    bounds ConservativeBounds,
    transformIndex int32,
    parentChainId int32,
    clipsX bool) VulkanScenePathClipResult{
      if !TryResolvePathClipParentDepth(parentChainId, out var parentDepth) {
        return VulkanScenePathClipResult{}
      }
      if clipsX ? bounds.Width <= 0.0F : bounds.Height <= 0.0F {
        let stableId = OwnerId(node) | OverflowClipMaskBit
        var contentKey = HashPathBounds(stableId, bounds)
        contentKey = MixPathHash(contentKey, OverflowClipMaskBit)
        contentKey = MixPathHash(contentKey, clipsX ? 1uL : 2uL)
        return AppendZeroPathClip(parentChainId, contentKey)
      }
      let clipBounds = MixedOverflowBounds(node, bounds, clipsX)
      if clipBounds.IsEmpty {
        return VulkanScenePathClipResult{}
      }
      mixedOverflowClipCount++
      let stableId = OwnerId(node) | OverflowClipMaskBit
      var contentKey = AnalyticClipContentKey(
        stableId, clipBounds, 0.0F, 0.0F, 0.0F, 0.0F, transformIndex)
      contentKey = MixPathHash(contentKey, clipsX ? 1uL : 2uL)
      return PublishAnalyticBoxClip(
        parentChainId, parentDepth, contentKey,
        clipBounds, 0.0F, 0.0F, 0.0F, 0.0F, transformIndex)
    }

  private func MixedOverflowBounds(
    node Node,
    bounds ConservativeBounds,
    clipsX bool) ConservativeBounds{
      let clippedExtent = clipsX ? bounds.Width : bounds.Height
      if clippedExtent <= 0.0F || clipViewportWidth <= 0.0F
        || clipViewportHeight <= 0.0F {
          return ConservativeBounds{}
        }
      let topLeft = TransformGeometry.WindowToNode(node, 0.0F, 0.0F)
      let topRight = TransformGeometry.WindowToNode(node, clipViewportWidth, 0.0F)
      let bottomLeft = TransformGeometry.WindowToNode(node, 0.0F, clipViewportHeight)
      let bottomRight = TransformGeometry.WindowToNode(node,
        clipViewportWidth, clipViewportHeight)
      if !topLeft.Valid || !topRight.Valid || !bottomLeft.Valid || !bottomRight.Valid {
        return ConservativeBounds{}
      }
      if clipsX {
        let minimum = MathF.Min(MathF.Min(topLeft.Y, topRight.Y),
          MathF.Min(bottomLeft.Y, bottomRight.Y))
        let maximum = MathF.Max(MathF.Max(topLeft.Y, topRight.Y),
          MathF.Max(bottomLeft.Y, bottomRight.Y))
        let height = maximum - minimum + MixedOverflowMargin * 2.0F
        if !finiteVulkanSceneValue(minimum) || !finiteVulkanSceneValue(maximum)
          || !finiteVulkanSceneValue(height) || height <= 0.0F {
            return ConservativeBounds{}
          }
        return ConservativeBounds{
          X: bounds.X,
          Y: minimum - MixedOverflowMargin,
          Width: bounds.Width,
          Height: height,
        }
      }
      let minimum = MathF.Min(MathF.Min(topLeft.X, topRight.X),
        MathF.Min(bottomLeft.X, bottomRight.X))
      let maximum = MathF.Max(MathF.Max(topLeft.X, topRight.X),
        MathF.Max(bottomLeft.X, bottomRight.X))
      let width = maximum - minimum + MixedOverflowMargin * 2.0F
      if !finiteVulkanSceneValue(minimum) || !finiteVulkanSceneValue(maximum)
        || !finiteVulkanSceneValue(width) || width <= 0.0F {
          return ConservativeBounds{}
        }
      return ConservativeBounds{
        X: minimum - MixedOverflowMargin,
        Y: bounds.Y,
        Width: width,
        Height: bounds.Height,
      }
    }

  private func MarkShapePaintUnsupported(node Node) {
    if let gradient = node.BackgroundGradient {
      let primitive = switch gradient {
        case linear is VectorLinearGradient: VulkanSceneUnsupportedPrimitive.LinearGradient
        case radial is VectorRadialGradient: VulkanSceneUnsupportedPrimitive.RadialGradient
        case linear is LinearGradient: VulkanSceneUnsupportedPrimitive.LinearGradient
        case radial is RadialGradient: VulkanSceneUnsupportedPrimitive.RadialGradient
        case _: VulkanSceneUnsupportedPrimitive.Gradient
      }
      MarkUnsupported(node, VulkanSceneUnsupportedKind.Gradient,
        VulkanSceneUnsupportedField.BackgroundGradient, primitive)
    }
    if node.HasBackgroundImageState {
      let source = BackgroundImageLayouts.Source(node)
      if source != nil {
        RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.BackgroundImageSource,
          VulkanSceneUnsupportedPrimitive.BackgroundImage)
      }
    }
  }

  private func ResolvePathClip(
    node Node,
    bounds ConservativeBounds,
    transformIndex int32,
    parentChainId int32) VulkanScenePathClipResult{
      if !node.HasClipPath {
        return VulkanScenePathClipResult{}
      }
      guard let clip = ClipPaths.Get(node) else {
        return VulkanScenePathClipResult{}
      }
      if !TryResolvePathClipParentDepth(parentChainId, out var parentDepth) {
        return VulkanScenePathClipResult{}
      }
      let contentKey = ClipContentKey(node, clip.Path, clip.Fit,
        uint32(clip.FillRule), bounds, transformIndex)
      let geometry = PathGeometry.For(clip.Path)
      let closedBounds = ClosedPathBounds(geometry)
      if !geometry.HasFillContour || closedBounds.IsEmpty {
        return AppendZeroPathClip(parentChainId, contentKey)
      }
      let mapping = PathGeometry.Map(clip.Path, clip.Fit,
        bounds.X, bounds.Y, bounds.Width, bounds.Height)
      if !mapping.Valid || mapping.ScaleX == 0.0F || mapping.ScaleY == 0.0F {
        return AppendZeroPathClip(parentChainId, contentKey)
      }
      guard let encoding = PathBandEncoder.EnsureEncoded(PathGeometry.ForDrawing(clip.Path,
        PathDeviceScale(transformIndex) * MathF.Max(MathF.Abs(mapping.ScaleX), MathF.Abs(mapping.ScaleY)))) else {
        return AppendZeroPathClip(parentChainId, contentKey)
      }
      return PublishPathClip(parentChainId, parentDepth, contentKey, encoding,
        bounds, mapping, clip.Fit, uint32(clip.FillRule), transformIndex)
    }

  private func MarkPathClipUnsupported(node Node) {
    MarkUnsupported(node, VulkanSceneUnsupportedKind.Clip,
      VulkanSceneUnsupportedField.ClipPath,
      VulkanSceneUnsupportedPrimitive.ClipPath)
    if ClipPaths.Fit(node) != ContentFit.Fill {
      RecordUnsupportedDetail(node, VulkanSceneUnsupportedField.ClipPathFit,
        VulkanSceneUnsupportedPrimitive.ClipPath)
    }
  }

  private func ClosedPathBounds(geometry PathGeometry) ConservativeBounds {
    if geometry.EdgeCount == 0 {
      return ConservativeBounds{}
    }
    var minimumX = Single.PositiveInfinity
    var minimumY = Single.PositiveInfinity
    var maximumX = Single.NegativeInfinity
    var maximumY = Single.NegativeInfinity
    var index int32 = 0
    while index < geometry.EdgeCount {
      let edge = geometry.Edges[index]
      if edge.X0 < minimumX { minimumX = edge.X0 }
      if edge.X1 < minimumX { minimumX = edge.X1 }
      if edge.Y0 < minimumY { minimumY = edge.Y0 }
      if edge.Y1 < minimumY { minimumY = edge.Y1 }
      if edge.X0 > maximumX { maximumX = edge.X0 }
      if edge.X1 > maximumX { maximumX = edge.X1 }
      if edge.Y0 > maximumY { maximumY = edge.Y0 }
      if edge.Y1 > maximumY { maximumY = edge.Y1 }
      index = index + 1
    }
    if !finiteVulkanSceneValue(minimumX) || !finiteVulkanSceneValue(minimumY)
      || !finiteVulkanSceneValue(maximumX) || !finiteVulkanSceneValue(maximumY) {
        return ConservativeBounds{}
      }
    return ConservativeBounds{
      X: minimumX,
      Y: minimumY,
      Width: maximumX - minimumX,
      Height: maximumY - minimumY,
    }
  }

  private func MappedPathBounds(source ConservativeBounds, mapping PathMapping) ConservativeBounds {
    let left = source.X * mapping.ScaleX + mapping.TranslateX
    let top = source.Y * mapping.ScaleY + mapping.TranslateY
    let right = (source.X + source.Width) * mapping.ScaleX + mapping.TranslateX
    let bottom = (source.Y + source.Height) * mapping.ScaleY + mapping.TranslateY
    let x = left < right ? left : right
    let y = top < bottom ? top : bottom
    let width = MathF.Abs(right - left)
    let height = MathF.Abs(bottom - top)
    return ConservativeBounds{ X: x, Y: y, Width: width, Height: height }
  }

  private func ClipContentKey(
    node Node,
    path VectorPath,
    fit ContentFit,
    fillRule uint32,
    bounds ConservativeBounds,
    transformIndex int32) uint64{
      var hash = PathHashOffset
      hash = MixPathHash(hash, OwnerId(node))
      hash = MixPathHash(hash, path.Hash)
      hash = MixPathHash(hash, path.GeometryRevision)
      hash = MixPathHash(hash, uint64(int32(fit)))
      hash = MixPathHash(hash, uint64(fillRule))
      if node.Kind == NodeKind.Shape {
        hash = MixPathHash(hash, node.ShapeStrokeInset ? 1uL : 0uL)
      }
      if node.Kind == NodeKind.Shape && node.ShapeVectorEffect == VectorEffect.NonScalingStroke {
        hash = MixPathHash(hash, uint64(int32(node.ShapeVectorEffect)))
        hash = HashPathFloat(hash, node.ShapeStrokeWidth.PxValue)
        hash = MixPathHash(hash, uint64(int32(node.ShapeStrokeCap)))
        hash = MixPathHash(hash, uint64(int32(node.ShapeStrokeJoin)))
        hash = HashPathFloat(hash, float32(node.MiterLimit))
        hash = HashPathFloat(hash, float32(node.StrokeStart))
        hash = HashPathFloat(hash, float32(node.StrokeEnd))
        if let dashes = node.Dashes {
          hash = MixPathHash(hash, uint64(uint32(System.Runtime.CompilerServices.RuntimeHelpers.GetHashCode(dashes))))
          hash = MixPathHash(hash, dashes.Revision)
        }
      }
      hash = HashPathBounds(hash, bounds)
      var index = transformIndex
      var guardCount int32 = 0
      while index >= 0 && index < frame.TransformCount && guardCount < frame.TransformCount {
        let transform = frame.Transforms[index]
        hash = HashPathFloat(hash, transform.A)
        hash = HashPathFloat(hash, transform.B)
        hash = HashPathFloat(hash, transform.C)
        hash = HashPathFloat(hash, transform.D)
        hash = HashPathFloat(hash, transform.TX)
        hash = HashPathFloat(hash, transform.TY)
        index = transform.ParentIndex
        guardCount = guardCount + 1
      }
      return hash
    }

  private func HashPathBounds(hash uint64, value ConservativeBounds) uint64 {
    var result = HashPathFloat(hash, value.X)
    result = HashPathFloat(result, value.Y)
    result = HashPathFloat(result, value.Width)
    return HashPathFloat(result, value.Height)
  }

  private func HashPathFloat(hash uint64, value float32) uint64 -> MixPathHash(hash, uint64(uint32(BitConverter.SingleToInt32Bits(value))))

  private func MixPathHash(hash uint64, value uint64) uint64 -> (hash ^ value) * PathHashPrime

}

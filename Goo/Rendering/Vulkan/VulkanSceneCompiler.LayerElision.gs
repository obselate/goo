package Goo

import System

internal partial class VulkanSceneCompiler {
  private const MaxCornerProbeNodes int32 = 2048
  private const MaxOpacityProbeNodes int32 = 32
  private const TextEffectCornerInflate float32 = 8.0F
  private const CornerSafeRadiusInset float32 = 0.5F

  private let opacityProbeBounds []ConservativeBounds = [8]ConservativeBounds

  private func OwnBoxPaintLayerCount(node Node) int32 {
    var layers int32 = 0
    if node.BackgroundColor.A > 0.0F || node.BackgroundGradient != nil {
      layers++
    }
    if node.HasBackgroundImageState {
      layers++
    }
    if node.Kind == NodeKind.Text {
      layers++
      if node.TextDecoration != TextDecoration.None {
        layers++
      }
    } else if node.Kind == NodeKind.Entry || node.Kind == NodeKind.Editor {
      layers++
      if node.Focused || node.Anchor != node.Caret {
        layers++
      }
    } else if node.Kind == NodeKind.Image {
      layers++
    }
    if node.BackdropBlur > 0.0F || styleMaskHas(node.AppliedMask, StyleField.ShaderEffect)
      || node.BlendMode != BlendMode.Normal {
      layers += 2
    }
    return layers
  }

  private func OwnOutsetPaintLayerCount(node Node) int32 {
    var layers int32 = 0
    if node.HasOutlineState {
      layers++
    }
    if boxShadowCount(node.BoxShadows) != 0 {
      layers++
    }
    if node.Kind == NodeKind.Text && (node.HasTextShadowState || node.HasTextStrokeState) {
      layers++
    } else if node.Kind == NodeKind.Shape {
      if node.EffectiveShapeFillColor().A > 0.0F || node.ShapeFillGradient != nil {
        layers++
      }
      if node.ShapeStrokeWidth.HasMagnitude && node.EffectiveShapeStrokeColor().A > 0.0F {
        layers++
      }
    }
    return layers
  }

  private func OwnPaintLayerCount(node Node, bounds ConservativeBounds, includeBorder bool = true) int32 {
    var layers = OwnBoxPaintLayerCount(node) + OwnOutsetPaintLayerCount(node)
    if includeBorder && HasBorderWidth(node, bounds) {
      layers++
    }
    return layers
  }

  private func TransformProbeBounds(expanded ConservativeBounds, childTransform PrimitiveTransform) ConservativeBounds {
    if expanded.IsEmpty {
      return ConservativeBounds{}
    }
    if childTransform.A == 1.0F && childTransform.B == 0.0F
      && childTransform.C == 0.0F && childTransform.D == 1.0F {
      return ConservativeBounds{
        X: expanded.X + childTransform.TX,
        Y: expanded.Y + childTransform.TY,
        Width: expanded.Width,
        Height: expanded.Height,
      }
    }
    return TransformCompilerBounds(expanded, childTransform).Inflate(0.5F)
  }

  private func TextOnlyCornerBounds(node Node, rect ConservativeBounds) ConservativeBounds {
    if node.Kind != NodeKind.Text
      || node.BackgroundColor.A > 0.0F || node.BackgroundGradient != nil
      || node.HasBackgroundImageState || HasBorderWidth(node, rect)
      || node.HasOutlineState || boxShadowCount(node.BoxShadows) != 0
      || node.BackdropBlur > 0.0F || node.BlendMode != BlendMode.Normal
      || styleMaskHas(node.AppliedMask, StyleField.ShaderEffect) {
      return ExpandedPaintBounds(node, rect)
    }
    var baseBounds = rect
    if let scene = textScene {
      if scene.TryGetCachedTextPaintBounds(node, rect, out var cached) {
        baseBounds = cached
      } else if node.TextWrap == TextWrap.Wrap {
        baseBounds = ConservativeBounds{
          X: BoxGeometry.ContentLeft(node),
          Y: BoxGeometry.ContentTop(node),
          Width: BoxGeometry.ContentWidth(node),
          Height: BoxGeometry.ContentHeight(node),
        }
      }
    } else if node.TextWrap == TextWrap.Wrap {
      baseBounds = ConservativeBounds{
        X: BoxGeometry.ContentLeft(node),
        Y: BoxGeometry.ContentTop(node),
        Width: BoxGeometry.ContentWidth(node),
        Height: BoxGeometry.ContentHeight(node),
      }
    }
    if node.HasTextShadowState || node.HasTextStrokeState {
      baseBounds = baseBounds.Inflate(TextEffectCornerInflate)
    }
    return baseBounds
  }

  private func BorderOverlapsCorner(
    node Node,
    rect ConservativeBounds,
    childTransform PrimitiveTransform,
    clipBox ConservativeBounds,
    radius float32,
    isLeft bool,
    isTop bool) bool {
      if radius <= 0.0F || rect.IsEmpty {
        return false
      }
      let minDim = MinDimension(rect)
      let topW = ResolveLength(node.BorderTopWidth, minDim)
      let bottomW = ResolveLength(node.BorderBottomWidth, minDim)
      let leftW = ResolveLength(node.BorderLeftWidth, minDim)
      let rightW = ResolveLength(node.BorderRightWidth, minDim)
      if topW > 0.0F {
        let tlR = leftW > 0.0F ? Radius(node.BorderTopLeftRadius, node.BorderRadius, rect) : 0.0F
        let trR = rightW > 0.0F ? Radius(node.BorderTopRightRadius, node.BorderRadius, rect) : 0.0F
        let topH = MathF.Max(topW, MathF.Max(tlR, trR))
        let strip = TransformProbeBounds(
          ConservativeBounds{ X: rect.X, Y: rect.Y, Width: rect.Width, Height: topH },
          childTransform)
        if OverlapsRoundedCorner(strip, clipBox, radius, isLeft, isTop) { return true }
      }
      if bottomW > 0.0F {
        let blR = leftW > 0.0F ? Radius(node.BorderBottomLeftRadius, node.BorderRadius, rect) : 0.0F
        let brR = rightW > 0.0F ? Radius(node.BorderBottomRightRadius, node.BorderRadius, rect) : 0.0F
        let bottomH = MathF.Max(bottomW, MathF.Max(blR, brR))
        let strip = TransformProbeBounds(
          ConservativeBounds{ X: rect.X, Y: rect.Bottom - bottomH, Width: rect.Width, Height: bottomH },
          childTransform)
        if OverlapsRoundedCorner(strip, clipBox, radius, isLeft, isTop) { return true }
      }
      if leftW > 0.0F {
        let tlR = topW > 0.0F ? Radius(node.BorderTopLeftRadius, node.BorderRadius, rect) : 0.0F
        let blR = bottomW > 0.0F ? Radius(node.BorderBottomLeftRadius, node.BorderRadius, rect) : 0.0F
        let leftSpan = MathF.Max(leftW, MathF.Max(tlR, blR))
        let strip = TransformProbeBounds(
          ConservativeBounds{ X: rect.X, Y: rect.Y, Width: leftSpan, Height: rect.Height },
          childTransform)
        if OverlapsRoundedCorner(strip, clipBox, radius, isLeft, isTop) { return true }
      }
      if rightW > 0.0F {
        let trR = topW > 0.0F ? Radius(node.BorderTopRightRadius, node.BorderRadius, rect) : 0.0F
        let brR = bottomW > 0.0F ? Radius(node.BorderBottomRightRadius, node.BorderRadius, rect) : 0.0F
        let rightSpan = MathF.Max(rightW, MathF.Max(trR, brR))
        let strip = TransformProbeBounds(
          ConservativeBounds{ X: rect.Right - rightSpan, Y: rect.Y, Width: rightSpan, Height: rect.Height },
          childTransform)
        if OverlapsRoundedCorner(strip, clipBox, radius, isLeft, isTop) { return true }
      }
      return false
    }

  private func ExpandedPaintBounds(node Node, bounds ConservativeBounds) ConservativeBounds {
    if !node.HasOutlineState && boxShadowCount(node.BoxShadows) == 0
      && node.Kind != NodeKind.Shape && !node.HasTextShadowState
      && !node.HasTextStrokeState && !node.SvgAlphabeticBaseline {
      return bounds
    }
    var result = ExpandedChunkBounds(node, bounds, ShadowContextSupported(node))
    if node.HasTextShadowState || node.HasTextStrokeState {
      result = result.Inflate(TextEffectCornerInflate)
    }
    return result
  }

  private func ExpandedProbeBounds(node Node, bounds ConservativeBounds) ConservativeBounds {
    var result = ExpandedPaintBounds(node, bounds)
    if node.BackdropBlur > 0.0F {
      result = unionVulkanSceneBounds(result, bounds.Inflate(node.BackdropBlur * 3.0F))
    }
    return result
  }

  private func OverlapsRoundedCorner(
    world ConservativeBounds,
    clipBox ConservativeBounds,
    radius float32,
    isLeft bool,
    isTop bool) bool {
      if radius <= 0.0F || world.IsEmpty {
        return false
      }
      let cx = isLeft ? clipBox.X + radius : clipBox.Right - radius
      let cy = isTop ? clipBox.Y + radius : clipBox.Bottom - radius
      if isLeft {
        if world.X >= cx - 0.001F || world.Right <= clipBox.X { return false }
      } else {
        if world.Right <= cx + 0.001F || world.X >= clipBox.Right { return false }
      }
      if isTop {
        if world.Y >= cy - 0.001F || world.Bottom <= clipBox.Y { return false }
      } else {
        if world.Bottom <= cy + 0.001F || world.Y >= clipBox.Bottom { return false }
      }
      let safeR = radius - CornerSafeRadiusInset
      if safeR <= 0.0F {
        return true
      }
      let px = isLeft ? MathF.Max(world.X, clipBox.X) : MathF.Min(world.Right, clipBox.Right)
      let py = isTop ? MathF.Max(world.Y, clipBox.Y) : MathF.Min(world.Bottom, clipBox.Bottom)
      let dx = cx - px
      let dy = cy - py
      return dx * dx + dy * dy > safeR * safeR
    }

  private func CornerVisibleInClip(
    clipBox ConservativeBounds,
    radius float32,
    isLeft bool,
    isTop bool,
    worldTransform PrimitiveTransform,
    activeClip ConservativeBounds) bool {
      if radius <= 0.0F { return false }
      if worldTransform.B != 0.0F || worldTransform.C != 0.0F { return true }
      let cx = isLeft ? clipBox.X : clipBox.Right - radius
      let cy = isTop ? clipBox.Y : clipBox.Bottom - radius
      let cornerBox = ConservativeBounds{ X: cx, Y: cy, Width: radius, Height: radius }
      let worldCorner = TransformCompilerBounds(cornerBox, worldTransform)
      return !DisjointFromClip(worldCorner, activeClip)
    }

  private func OverlapsAnyRoundedCorner(
    world ConservativeBounds,
    clipBox ConservativeBounds,
    tl float32,
    tr float32,
    br float32,
    bl float32) bool ->
    OverlapsRoundedCorner(world, clipBox, tl, true, true)
      || OverlapsRoundedCorner(world, clipBox, tr, false, true)
      || OverlapsRoundedCorner(world, clipBox, br, false, false)
      || OverlapsRoundedCorner(world, clipBox, bl, true, false)

  private func RoundedCornerOverlapRequiresLayer(
    node Node,
    bounds ConservativeBounds,
    hasBorder bool,
    scrolls bool,
    hasActiveScrollbarParts bool,
    worldTransform PrimitiveTransform,
    activeClip ConservativeBounds) bool {
      let clipBox = hasBorder ? PaddingEdgeBounds(node, bounds) : bounds
      if clipBox.IsEmpty {
        return false
      }
      var tl = hasBorder
        ? PaddingEdgeRadius(node, node.BorderTopLeftRadius, node.BorderRadius, bounds, clipBox, true, true)
        : Radius(node.BorderTopLeftRadius, node.BorderRadius, bounds)
      var tr = hasBorder
        ? PaddingEdgeRadius(node, node.BorderTopRightRadius, node.BorderRadius, bounds, clipBox, false, true)
        : Radius(node.BorderTopRightRadius, node.BorderRadius, bounds)
      var br = hasBorder
        ? PaddingEdgeRadius(node, node.BorderBottomRightRadius, node.BorderRadius, bounds, clipBox, false, false)
        : Radius(node.BorderBottomRightRadius, node.BorderRadius, bounds)
      var bl = hasBorder
        ? PaddingEdgeRadius(node, node.BorderBottomLeftRadius, node.BorderRadius, bounds, clipBox, true, false)
        : Radius(node.BorderBottomLeftRadius, node.BorderRadius, bounds)
      if !CornerVisibleInClip(clipBox, tl, true, true, worldTransform, activeClip) { tl = 0.0F }
      if !CornerVisibleInClip(clipBox, tr, false, true, worldTransform, activeClip) { tr = 0.0F }
      if !CornerVisibleInClip(clipBox, br, false, false, worldTransform, activeClip) { br = 0.0F }
      if !CornerVisibleInClip(clipBox, bl, true, false, worldTransform, activeClip) { bl = 0.0F }
      if tl <= 0.0F && tr <= 0.0F && br <= 0.0F && bl <= 0.0F {
        return false
      }
      let limit = if hasBorder && node.Kind != NodeKind.Image { 1 } else { 0 }
      var cTL int32 = 0
      var cTR int32 = 0
      var cBR int32 = 0
      var cBL int32 = 0
      var visited int32 = 0
      if node.Kind == NodeKind.Editor {
        let editorContent = TextEditorContentBounds(node)
        let editorLayers = node.Focused || node.Anchor != node.Caret ? 2 : 1
        if OverlapsRoundedCorner(editorContent, clipBox, tl, true, true) {
          cTL += editorLayers
          if cTL > limit { return true }
        }
        if OverlapsRoundedCorner(editorContent, clipBox, tr, false, true) {
          cTR += editorLayers
          if cTR > limit { return true }
        }
        if OverlapsRoundedCorner(editorContent, clipBox, br, false, false) {
          cBR += editorLayers
          if cBR > limit { return true }
        }
        if OverlapsRoundedCorner(editorContent, clipBox, bl, true, false) {
          cBL += editorLayers
          if cBL > limit { return true }
        }
        if node.EditorShowLineNumbers {
          let gutterW = TextEditorLayouts.GutterWidth(node)
          if gutterW > 0.0F {
            let gutter = ConservativeBounds{ X: bounds.X, Y: bounds.Y, Width: gutterW, Height: bounds.Height }
            if OverlapsRoundedCorner(gutter, clipBox, tl, true, true) {
              cTL++
              if cTL > limit { return true }
            }
            if OverlapsRoundedCorner(gutter, clipBox, bl, true, false) {
              cBL++
              if cBL > limit { return true }
            }
          }
        }
      }
      let identity = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      if hasActiveScrollbarParts {
        let parts = ScrollbarParts.ActiveChildren(node)
        for index in 0 ... parts.Count {
          if ProbeRoundedCorners(parts[index], identity, clipBox, tl, tr, br, bl, limit,
            ref cTL, ref cTR, ref cBR, ref cBL, ref visited) {
            return true
          }
        }
      }
      var contentTransform = identity
      if scrolls {
        contentTransform.TX = -node.ScrollX
        contentTransform.TY = -node.ScrollY
      }
      let children = node.Children
      let blocks = node.SubtreeChildBlocks
      if blocks != nil && blocks.Length == ((children.Count + 31) >> 5) {
        for b in 0 ... blocks.Length {
          let blk = blocks[b]
          if blk.W < 0.0F || blk.H < 0.0F { continue }
          let blkWorld = TransformProbeBounds(ConservativeBounds{ X: blk.X, Y: blk.Y, Width: blk.W, Height: blk.H }, contentTransform)
          if !OverlapsAnyRoundedCorner(blkWorld, clipBox, tl, tr, br, bl) { continue }
          let blockStart = b << 5
          let blockEnd = Math.Min(children.Count, blockStart + 32)
          for index in blockStart ... blockEnd {
            if ProbeRoundedCorners(children[index], contentTransform, clipBox, tl, tr, br, bl, limit,
              ref cTL, ref cTR, ref cBR, ref cBL, ref visited) {
              return true
            }
          }
        }
      } else {
        for index in 0 ... children.Count {
          if ProbeRoundedCorners(children[index], contentTransform, clipBox, tl, tr, br, bl, limit,
            ref cTL, ref cTR, ref cBR, ref cBL, ref visited) {
            return true
          }
        }
      }
      return false
    }

  private func BoundsOverlaps(a ConservativeBounds, b ConservativeBounds) bool ->
    !a.IsEmpty && !b.IsEmpty
      && a.X < b.Right && a.Right > b.X
      && a.Y < b.Bottom && a.Bottom > b.Y

  private func ProbeRoundedCorners(
    node Node,
    relTransform PrimitiveTransform,
    clipBox ConservativeBounds,
    tl float32,
    tr float32,
    br float32,
    bl float32,
    limit int32,
    ref cTL int32,
    ref cTR int32,
    ref cBR int32,
    ref cBL int32,
    ref visited int32) bool {
      if node.IsPortal || node.Retired || node.Display == Display.None
        || node.Visibility == Visibility.Hidden || node.Opacity <= 0.0F {
        return false
      }
      if visited >= MaxCornerProbeNodes {
        return true
      }
      visited++
      let childTransform = if node.HasVisualTransform {
        ComposeCompilerTransform(relTransform, CompilerTransform(node))
      } else {
        relTransform
      }
      let rect = NodeBounds(node)
      let expanded = node.Kind == NodeKind.Text
        ? TextOnlyCornerBounds(node, rect)
        : ExpandedPaintBounds(node, rect)
      let world = TransformProbeBounds(expanded, childTransform)
      let hitTL = OverlapsRoundedCorner(world, clipBox, tl, true, true)
      let hitTR = OverlapsRoundedCorner(world, clipBox, tr, false, true)
      let hitBR = OverlapsRoundedCorner(world, clipBox, br, false, false)
      let hitBL = OverlapsRoundedCorner(world, clipBox, bl, true, false)
      let hitAny = hitTL || hitTR || hitBR || hitBL
      if hitAny {
        let hasBorder = HasBorderWidth(node, rect)
        let boxLayers = OwnBoxPaintLayerCount(node)
        let outsetLayers = OwnOutsetPaintLayerCount(node)
        if boxLayers > 0 || outsetLayers > 0 || hasBorder {
          let expandedDiffers = expanded.X != rect.X || expanded.Y != rect.Y
            || expanded.Width != rect.Width || expanded.Height != rect.Height
          let boxWorld = expandedDiffers && node.Kind != NodeKind.Text
            ? TransformProbeBounds(rect, childTransform) : world
          if hitTL {
            let inBox = !expandedDiffers || node.Kind == NodeKind.Text
              || OverlapsRoundedCorner(boxWorld, clipBox, tl, true, true)
            let cornerLayers = outsetLayers + (inBox ? boxLayers : 0)
              + (hasBorder && inBox && BorderOverlapsCorner(node, rect, childTransform, clipBox, tl, true, true) ? 1 : 0)
            cTL += cornerLayers
            if cTL > limit { return true }
          }
          if hitTR {
            let inBox = !expandedDiffers || node.Kind == NodeKind.Text
              || OverlapsRoundedCorner(boxWorld, clipBox, tr, false, true)
            let cornerLayers = outsetLayers + (inBox ? boxLayers : 0)
              + (hasBorder && inBox && BorderOverlapsCorner(node, rect, childTransform, clipBox, tr, false, true) ? 1 : 0)
            cTR += cornerLayers
            if cTR > limit { return true }
          }
          if hitBR {
            let inBox = !expandedDiffers || node.Kind == NodeKind.Text
              || OverlapsRoundedCorner(boxWorld, clipBox, br, false, false)
            let cornerLayers = outsetLayers + (inBox ? boxLayers : 0)
              + (hasBorder && inBox && BorderOverlapsCorner(node, rect, childTransform, clipBox, br, false, false) ? 1 : 0)
            cBR += cornerLayers
            if cBR > limit { return true }
          }
          if hitBL {
            let inBox = !expandedDiffers || node.Kind == NodeKind.Text
              || OverlapsRoundedCorner(boxWorld, clipBox, bl, true, false)
            let cornerLayers = outsetLayers + (inBox ? boxLayers : 0)
              + (hasBorder && inBox && BorderOverlapsCorner(node, rect, childTransform, clipBox, bl, true, false) ? 1 : 0)
            cBL += cornerLayers
            if cBL > limit { return true }
          }
        }
      } else if node.PaintContained || node.Kind == NodeKind.Editor
        || (node.OverflowX != Overflow.Visible && node.OverflowY != Overflow.Visible) {
        return false
      } else if node.SubtreeCullable && node.SubtreeBounds.W >= 0.0F && node.SubtreeBounds.H >= 0.0F {
        let sub = node.SubtreeBounds
        let subWorld = TransformProbeBounds(ConservativeBounds{ X: sub.X, Y: sub.Y, Width: sub.W, Height: sub.H }, childTransform)
        if !OverlapsAnyRoundedCorner(subWorld, clipBox, tl, tr, br, bl) {
          return false
        }
      }
      let mayScroll = node.Kind == NodeKind.Editor
        || node.OverflowX == Overflow.Scroll || node.OverflowY == Overflow.Scroll
        || node.ScrollX != 0.0F || node.ScrollY != 0.0F
      if mayScroll {
        let parts = ScrollbarParts.ActiveChildren(node)
        for index in 0 ... parts.Count {
          if ProbeRoundedCorners(parts[index], childTransform, clipBox, tl, tr, br, bl, limit,
            ref cTL, ref cTR, ref cBR, ref cBL, ref visited) {
            return true
          }
        }
      }
      let children = node.Children
      if children.Count == 0 {
        return false
      }
      var contentTransform = childTransform
      if mayScroll {
        contentTransform.TX -= node.ScrollX
        contentTransform.TY -= node.ScrollY
      }
      for index in 0 ... children.Count {
        if ProbeRoundedCorners(children[index], contentTransform, clipBox, tl, tr, br, bl, limit,
          ref cTL, ref cTR, ref cBR, ref cBL, ref visited) {
          return true
        }
      }
      return false
    }

  private func OpacityRequiresIsolation(
    node Node,
    bounds ConservativeBounds,
    hasActiveScrollbarParts bool) bool {
      if hasActiveScrollbarParts || node.Kind == NodeKind.Editor {
        return true
      }
      if OwnPaintLayerCount(node, bounds) != 0 {
        return true
      }
      var count int32 = 0
      var visited int32 = 0
      var contentTransform = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      if ScrollsContent(node) {
        contentTransform.TX = -node.ScrollX
        contentTransform.TY = -node.ScrollY
      }
      let children = node.Children
      for index in 0 ... children.Count {
        if ProbeOpacityOverlap(children[index], contentTransform, ref count, ref visited) {
          return true
        }
      }
      return false
    }

  private func ProbeOpacityOverlap(
    node Node,
    relTransform PrimitiveTransform,
    ref count int32,
    ref visited int32) bool {
      if node.IsPortal || node.Retired || node.Display == Display.None
        || node.Visibility == Visibility.Hidden || node.Opacity <= 0.0F {
        return false
      }
      if visited >= MaxOpacityProbeNodes {
        return true
      }
      visited++
      let mayScroll = node.Kind == NodeKind.Editor
        || node.OverflowX == Overflow.Scroll || node.OverflowY == Overflow.Scroll
        || node.ScrollX != 0.0F || node.ScrollY != 0.0F
      if node.Kind == NodeKind.Editor || node.BackdropBlur > 0.0F
        || styleMaskHas(node.AppliedMask, StyleField.ShaderEffect)
        || node.BlendMode != BlendMode.Normal
        || (mayScroll && ScrollbarParts.ActiveChildren(node).Count != 0) {
        return true
      }
      let rect = NodeBounds(node)
      let layers = OwnPaintLayerCount(node, rect)
      if layers > 1 {
        return true
      }
      let childTransform = if node.HasVisualTransform {
        ComposeCompilerTransform(relTransform, CompilerTransform(node))
      } else {
        relTransform
      }
      if layers == 1 {
        if count >= opacityProbeBounds.Length {
          return true
        }
        let expanded = ExpandedProbeBounds(node, rect)
        let painted = if expanded.IsEmpty {
          ConservativeBounds{}
        } else if childTransform.A == 1.0F && childTransform.B == 0.0F
          && childTransform.C == 0.0F && childTransform.D == 1.0F {
          ConservativeBounds{
            X: expanded.X + childTransform.TX - 1.0F,
            Y: expanded.Y + childTransform.TY - 1.0F,
            Width: expanded.Width + 2.0F,
            Height: expanded.Height + 2.0F,
          }
        } else {
          TransformCompilerBounds(expanded, childTransform).Inflate(1.0F)
        }
        if !painted.IsEmpty {
          for index in 0 ... count {
            if BoundsOverlaps(opacityProbeBounds[index], painted) {
              return true
            }
          }
          opacityProbeBounds[count] = painted
          count++
        }
      }
      let children = node.Children
      if children.Count == 0 {
        return false
      }
      var contentTransform = childTransform
      if mayScroll {
        contentTransform.TX -= node.ScrollX
        contentTransform.TY -= node.ScrollY
      }
      for index in 0 ... children.Count {
        if ProbeOpacityOverlap(children[index], contentTransform, ref count, ref visited) {
          return true
        }
      }
      return false
    }
}

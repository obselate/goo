package Goo

import System

internal partial class VulkanSceneCompiler {
  private let opacityProbeBounds []ConservativeBounds = [8]ConservativeBounds

  private func OwnPaintLayerCount(node Node, bounds ConservativeBounds) int32 {
    var layers int32 = 0
    if node.BackgroundColor.A > 0.0F || node.BackgroundGradient != nil {
      layers++
    }
    if node.HasBackgroundImageState {
      layers++
    }
    if HasBorderWidth(node, bounds) {
      layers++
    }
    if node.HasOutlineState {
      layers++
    }
    if boxShadowCount(node.BoxShadows) != 0 {
      layers++
    }
    if node.Kind == NodeKind.Text || node.Kind == NodeKind.Entry || node.Kind == NodeKind.Editor {
      layers++
      if node.Kind != NodeKind.Text || node.HasTextShadowState || node.HasTextStrokeState
        || node.TextDecoration != TextDecoration.None {
        layers++
      }
    } else if node.Kind == NodeKind.Image {
      layers++
    } else if node.Kind == NodeKind.Shape {
      if node.ShapeFillColor.A > 0.0F || node.ShapeFillGradient != nil {
        layers++
      }
      if node.ShapeStrokeWidth.HasMagnitude && node.ShapeStrokeColor.A > 0.0F {
        layers++
      }
    }
    if node.BackdropBlur > 0.0F || styleMaskHas(node.AppliedMask, StyleField.ShaderEffect)
      || node.BlendMode != BlendMode.Normal {
      layers += 2
    }
    return layers
  }

  private func ExpandedProbeBounds(node Node, bounds ConservativeBounds) ConservativeBounds {
    if !node.HasOutlineState && boxShadowCount(node.BoxShadows) == 0
      && node.Kind != NodeKind.Shape && !node.HasTextShadowState
      && !node.HasTextStrokeState && node.BackdropBlur <= 0.0F {
      return bounds
    }
    var result = ExpandedChunkBounds(node, bounds, ShadowContextSupported(node))
    if node.HasTextShadowState || node.HasTextStrokeState {
      result = result.Inflate(8.0F)
    }
    if node.BackdropBlur > 0.0F {
      result = unionVulkanSceneBounds(result, bounds.Inflate(node.BackdropBlur * 3.0F))
    }
    return result
  }

  private func RoundedCornerOverlapRequiresLayer(
    node Node,
    bounds ConservativeBounds,
    hasBorder bool,
    scrolls bool,
    hasActiveScrollbarParts bool) bool {
      if node.Kind == NodeKind.Editor {
        return true
      }
      let clipBox = hasBorder ? PaddingEdgeBounds(node, bounds) : bounds
      if clipBox.IsEmpty {
        return false
      }
      let tl = hasBorder
        ? PaddingEdgeRadius(node, node.BorderTopLeftRadius, node.BorderRadius, bounds, clipBox, true, true)
        : Radius(node.BorderTopLeftRadius, node.BorderRadius, bounds)
      let tr = hasBorder
        ? PaddingEdgeRadius(node, node.BorderTopRightRadius, node.BorderRadius, bounds, clipBox, false, true)
        : Radius(node.BorderTopRightRadius, node.BorderRadius, bounds)
      let br = hasBorder
        ? PaddingEdgeRadius(node, node.BorderBottomRightRadius, node.BorderRadius, bounds, clipBox, false, false)
        : Radius(node.BorderBottomRightRadius, node.BorderRadius, bounds)
      let bl = hasBorder
        ? PaddingEdgeRadius(node, node.BorderBottomLeftRadius, node.BorderRadius, bounds, clipBox, true, false)
        : Radius(node.BorderBottomLeftRadius, node.BorderRadius, bounds)
      if tl <= 0.0F && tr <= 0.0F && br <= 0.0F && bl <= 0.0F {
        return false
      }
      let tlBox = tl > 0.0F
        ? ConservativeBounds{ X: clipBox.X, Y: clipBox.Y, Width: tl + 1.0F, Height: tl + 1.0F }
        : ConservativeBounds{}
      let trBox = tr > 0.0F
        ? ConservativeBounds{ X: clipBox.Right - tr - 1.0F, Y: clipBox.Y, Width: tr + 1.0F, Height: tr + 1.0F }
        : ConservativeBounds{}
      let brBox = br > 0.0F
        ? ConservativeBounds{ X: clipBox.Right - br - 1.0F, Y: clipBox.Bottom - br - 1.0F, Width: br + 1.0F, Height: br + 1.0F }
        : ConservativeBounds{}
      let blBox = bl > 0.0F
        ? ConservativeBounds{ X: clipBox.X, Y: clipBox.Bottom - bl - 1.0F, Width: bl + 1.0F, Height: bl + 1.0F }
        : ConservativeBounds{}
      let limit = if hasBorder && node.Kind != NodeKind.Image { 1 } else { 0 }
      var cTL int32 = 0
      var cTR int32 = 0
      var cBR int32 = 0
      var cBL int32 = 0
      var visited int32 = 0
      let identity = PrimitiveTransform{ A: 1.0F, D: 1.0F }
      if hasActiveScrollbarParts {
        let parts = ScrollbarParts.ActiveChildren(node)
        for index in 0 ... parts.Count {
          if ProbeRoundedCorners(parts[index], identity, tlBox, trBox, brBox, blBox, limit,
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
      for index in 0 ... children.Count {
        if ProbeRoundedCorners(children[index], contentTransform, tlBox, trBox, brBox, blBox, limit,
          ref cTL, ref cTR, ref cBR, ref cBL, ref visited) {
          return true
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
    tlBox ConservativeBounds,
    trBox ConservativeBounds,
    brBox ConservativeBounds,
    blBox ConservativeBounds,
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
      if visited >= 256 {
        return true
      }
      visited++
      let childTransform = if node.HasVisualTransform {
        ComposeCompilerTransform(relTransform, CompilerTransform(node))
      } else {
        relTransform
      }
      let rect = NodeBounds(node)
      let expanded = ExpandedProbeBounds(node, rect)
      let world = if expanded.IsEmpty {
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
      let hitTL = BoundsOverlaps(world, tlBox)
      let hitTR = BoundsOverlaps(world, trBox)
      let hitBR = BoundsOverlaps(world, brBox)
      let hitBL = BoundsOverlaps(world, blBox)
      let hitAny = hitTL || hitTR || hitBR || hitBL
      if hitAny {
        let layers = OwnPaintLayerCount(node, rect)
        if layers > 0 {
          if hitTL {
            cTL += layers
            if cTL > limit { return true }
          }
          if hitTR {
            cTR += layers
            if cTR > limit { return true }
          }
          if hitBR {
            cBR += layers
            if cBR > limit { return true }
          }
          if hitBL {
            cBL += layers
            if cBL > limit { return true }
          }
        }
      } else if node.Kind == NodeKind.Editor
        || (node.OverflowX != Overflow.Visible && node.OverflowY != Overflow.Visible) {
        return false
      }
      let mayScroll = node.Kind == NodeKind.Editor
        || node.OverflowX == Overflow.Scroll || node.OverflowY == Overflow.Scroll
        || node.ScrollX != 0.0F || node.ScrollY != 0.0F
      if mayScroll {
        let parts = ScrollbarParts.ActiveChildren(node)
        for index in 0 ... parts.Count {
          if ProbeRoundedCorners(parts[index], childTransform, tlBox, trBox, brBox, blBox, limit,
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
        if ProbeRoundedCorners(children[index], contentTransform, tlBox, trBox, brBox, blBox, limit,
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
      if visited >= 32 {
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

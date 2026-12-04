package Goo

import System

internal data struct ResolvedShapeGeometry(Content Rect, Mapping PathMapping, Path VectorPath,
  StrokeWidth float32, StrokeExtent float32, StrokeVisible bool) { }

internal data struct PathStrokeStyle {
  internal let Width float32
  internal let Cap StrokeCap
  internal let Join StrokeJoin
  internal let MiterLimit float32
  internal let Start float32
  internal let End float32
  internal let Dashes DashPattern?
}

internal partial class ShapeGeometry {
  shared {
    internal func Resolve(n Node, bounds Rect, deviceScale float32 = 0.0F) ResolvedShapeGeometry {
      let strokeWidth = n.ShapeStrokeWidth.Px
      let strokeInset = if n.ShapeStrokeInset && n.ShapeVectorEffect == VectorEffect.None {
        let fit = PathGeometry.Map(n.ShapePath, n.ShapeFit, 0.0F, 0.0F, bounds.W, bounds.H)
        strokeWidth * MathF.Max(fit.ScaleX, fit.ScaleY)
      } else { 0.0F }
      let halfStroke = strokeInset * 0.5F
      let left = resolveEdgePadding(n, PhysicalEdge.Left, bounds.W)
      let top = resolveEdgePadding(n, PhysicalEdge.Top, bounds.W)
      let right = resolveEdgePadding(n, PhysicalEdge.Right, bounds.W)
      let bottom = resolveEdgePadding(n, PhysicalEdge.Bottom, bounds.W)
      let content = Rect{
        X: bounds.X + left + halfStroke,
        Y: bounds.Y + top + halfStroke,
        W: bounds.W - left - right - strokeInset,
        H: bounds.H - top - bottom - strokeInset,
      }
      let mapping = PathGeometry.Map(n.ShapePath, n.ShapeFit, content.X, content.Y, content.W, content.H)
      let rounded = mapping.Valid
      ? PathRoundedCache.Shared.Resolve(n.ShapePath, mapping, n.ShapeCornerRadius) : VectorPath.Empty
      let path = if mapping.Valid && deviceScale > 0.0F {
        PathGeometry.ForDrawing(rounded,
          deviceScale * MathF.Max(MathF.Abs(mapping.ScaleX), MathF.Abs(mapping.ScaleY)))
      } else { rounded }
      let strokeVisible = strokeWidth > 0.0F && n.EffectiveShapeStrokeColor().A > 0.0F
        && n.StrokeStart < n.StrokeEnd
      return ResolvedShapeGeometry(content, mapping, path, strokeWidth,
        if strokeVisible { StrokeExtent(n, strokeWidth) } else { 0.0F }, strokeVisible)
    }

    internal func StrokeStyle(n Node) PathStrokeStyle -> if n.ShapeVectorEffect == VectorEffect.NonScalingStroke {
      PathStrokeStyle{
        Width: n.ShapeStrokeWidth.Px, Cap: n.ShapeStrokeCap, Join: n.ShapeStrokeJoin,
        MiterLimit: float32(n.MiterLimit), Start: float32(n.StrokeStart), End: float32(n.StrokeEnd),
        Dashes: n.Dashes,
      }
    } else { PathStrokeStyle{} }

    internal func StrokeExtent(n Node, width float32) float32 {
      let extent = resolveShapeStrokeExtent(width, n.ShapeStrokeJoin, float32(n.MiterLimit))
      if n.ShapeVectorEffect != VectorEffect.NonScalingStroke {
        let mapping = PathGeometry.Map(n.ShapePath, n.ShapeFit, 0.0F, 0.0F, n.Rect.W, n.Rect.H)
        return extent * MathF.Max(mapping.ScaleX, mapping.ScaleY)
      }
      let hostExtent = resolveShapeStrokeExtent(width, n.ShapeStrokeJoin, float32(n.MiterLimit), n.ShapeStrokeCap)
      let matrix = TransformGeometry.WindowMatrix(n)
      let determinant = MathF.Abs(matrix.A * matrix.D - matrix.B * matrix.C)
      if determinant <= 0.000000000001F { return 0.0F }
      return hostExtent * MathF.Max(MathF.Abs(matrix.D) + MathF.Abs(matrix.C),
        MathF.Abs(matrix.B) + MathF.Abs(matrix.A)) / determinant
    }

    internal func Stroke(n Node, geometry ResolvedShapeGeometry) VectorPath {
      if n.ShapeVectorEffect == VectorEffect.NonScalingStroke { return VectorPath.Empty }
      if !geometry.StrokeVisible || geometry.Path.CommandCount == 0 {
        return VectorPath.Empty
      }
      return PathStrokeCache.Shared.Resolve(
        geometry.Path,
        geometry.Mapping,
        geometry.StrokeWidth,
        n.ShapeStrokeCap,
        n.ShapeStrokeJoin,
        float32(n.MiterLimit),
        n.Dashes,
        n.StrokeStart,
        n.StrokeEnd)
    }

    internal func HitTest(n Node, x float32, y float32) bool {
      let geometry = Resolve(n, n.Rect)
      let content = geometry.Content
      let extent = geometry.StrokeExtent
      if content.W <= 0.0F || content.H <= 0.0F
        || x < content.X - extent || y < content.Y - extent
        || x >= content.X + content.W + extent || y >= content.Y + content.H + extent{
          return !PathGeometry.For(n.ShapePath).HasFillContour && geometry.StrokeWidth <= 0.0F
        }
      let mapping = geometry.Mapping
      if !mapping.Valid || mapping.ScaleX == 0.0F || mapping.ScaleY == 0.0F {
        return !PathGeometry.For(n.ShapePath).HasFillContour && geometry.StrokeWidth <= 0.0F
      }
      if geometry.Path.CommandCount == 0 {
        return !PathGeometry.For(n.ShapePath).HasFillContour && !geometry.StrokeVisible
      }
      let localX = (x - mapping.TranslateX) / mapping.ScaleX
      let localY = (y - mapping.TranslateY) / mapping.ScaleY
      let fillHit = PathGeometry.For(geometry.Path).Contains(localX, localY, n.ShapeFillRule)
      if !geometry.StrokeVisible {
        return fillHit
      }
      if n.ShapeVectorEffect == VectorEffect.NonScalingStroke {
        return fillHit || NonScalingStrokeHit(n, geometry, x, y)
      }
      let outline = Stroke(n, geometry)
      let strokeHit = outline.CommandCount != 0
        && PathGeometry.For(outline).Contains(localX, localY, FillRule.NonZero)
      return fillHit || strokeHit
    }

  }
}

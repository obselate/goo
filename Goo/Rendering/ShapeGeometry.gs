package Goo

import System
import System.Collections.Generic
import System.Threading

internal func resolveEdgePadding(n Node, edge PhysicalEdge, percentBasis float32) float32 {
  if n.LogicalLayout.Valid { return n.LogicalLayout.Padding.Get(edge) }
  let v = switch edge {
    case PhysicalEdge.Left: n.PaddingLeft
    case PhysicalEdge.Top: n.PaddingTop
    case PhysicalEdge.Right: n.PaddingRight
    case PhysicalEdge.Bottom: n.PaddingBottom
    default: NodeLength{}
  }
  return v.Unit == LengthUnit.Px ? v.Value
    : (v.Unit == LengthUnit.Percent ? percentBasis * v.Value / 100.0F : 0.0F)
}

internal data struct ResolvedShapeGeometry(Content Rect, Mapping PathMapping, Path VectorPath,
  StrokeWidth float32, StrokeExtent float32, StrokeVisible bool)
internal data struct PathStrokeStyle(Width float32, Cap StrokeCap, Join StrokeJoin,
  MiterLimit float32, Start float32, End float32, Dashes DashPattern?)

internal class ShapeStrokeHitSource {
  internal var Curves []PathQuadratic = []PathQuadratic{}
  internal var Owner VectorPathNormalizedOwner?
  internal var Path VectorPath = VectorPath.Empty
  internal var Revision uint64
  internal var Matrix Affine2D

  internal func Update(g PathGeometry, m Affine2D) {
    if Revision == g.GeometryRevision && Matrix.A == m.A && Matrix.B == m.B
      && Matrix.C == m.C && Matrix.D == m.D { return }
    Curves = GrowArray(Curves, 0, g.QuadraticCount, 16)
    for i in 0 ... g.QuadraticCount {
      let s = g.Quadratics[i]
      Curves[i] = PathQuadratic(m.A * s.X0 + m.C * s.Y0, m.B * s.X0 + m.D * s.Y0,
        m.A * s.CX + m.C * s.CY, m.B * s.CX + m.D * s.CY,
        m.A * s.X1 + m.C * s.Y1, m.B * s.X1 + m.D * s.Y1)
    }
    if Owner == nil || Owner!!.Quadratics.Length < g.QuadraticCount
      || Owner!!.Contours.Length < g.ContourCount {
      let owner = VectorPathNormalizedOwner(Curves.Length, g.ContourCount, 0.0, 0.0, 1.0, 1.0)
      Owner = owner
      Path = VectorPath.CreateMutableNormalized(owner, 0.0, 0.0, 1.0, 1.0)
    }
    Owner!!.Update(Curves, g.QuadraticCount, g.Contours, g.ContourCount)
    Matrix = m
    Revision = g.GeometryRevision
  }
}

internal class ShapeGeometry {
  shared {
    private func paddedRect(n Node, b Rect, inset float32) Rect {
      let l = resolveEdgePadding(n, PhysicalEdge.Left, b.W)
      let t = resolveEdgePadding(n, PhysicalEdge.Top, b.W)
      let r = resolveEdgePadding(n, PhysicalEdge.Right, b.W)
      let bo = resolveEdgePadding(n, PhysicalEdge.Bottom, b.W)
      return Rect{ X: b.X + l + inset * 0.5F, Y: b.Y + t + inset * 0.5F,
        W: b.W - l - r - inset, H: b.H - t - bo - inset }
    }

    internal func Resolve(n Node, bounds Rect, deviceScale float32 = 0.0F) ResolvedShapeGeometry {
      let sw = n.ShapeStrokeWidth.PxValue
      let inset = n.ShapeStrokeInset && n.ShapeVectorEffect == VectorEffect.None ? sw : 0.0F
      let content = paddedRect(n, bounds, inset)
      let mapping = PathGeometry.Map(n.ShapePath, n.ShapeFit, content.X, content.Y, content.W, content.H)
      let rounded = mapping.Valid
        ? PathRoundedCache.Shared.Resolve(n.ShapePath, mapping, n.ShapeCornerRadius) : VectorPath.Empty
      let path = mapping.Valid && deviceScale > 0.0F
        ? PathGeometry.ForDrawing(rounded,
          deviceScale * MathF.Max(MathF.Abs(mapping.ScaleX), MathF.Abs(mapping.ScaleY))) : rounded
      let vis = sw > 0.0F && n.EffectiveShapeStrokeColor().A > uint8(0) && n.StrokeStart < n.StrokeEnd
      return ResolvedShapeGeometry(content, mapping, path, sw, vis ? StrokeExtent(n, sw) : 0.0F, vis)
    }

    internal func StrokeStyle(n Node) PathStrokeStyle ->
      n.ShapeVectorEffect == VectorEffect.NonScalingStroke
        ? PathStrokeStyle(n.ShapeStrokeWidth.PxValue, n.ShapeStrokeCap, n.ShapeStrokeJoin,
          float32(n.MiterLimit), float32(n.StrokeStart), float32(n.StrokeEnd), n.Dashes) : PathStrokeStyle{}

    internal func StrokeExtent(n Node, width float32) float32 {
      let host = resolveShapeStrokeExtent(width, n.ShapeStrokeJoin, float32(n.MiterLimit), n.ShapeStrokeCap)
      if n.ShapeVectorEffect != VectorEffect.NonScalingStroke { return host }
      let m = TransformGeometry.WindowMatrix(n)
      let det = MathF.Abs(m.A * m.D - m.B * m.C)
      return det <= 0.000000000001F ? 0.0F
        : host * MathF.Max(MathF.Abs(m.D) + MathF.Abs(m.C), MathF.Abs(m.B) + MathF.Abs(m.A)) / det
    }

    internal func Stroke(n Node, g ResolvedShapeGeometry) VectorPath ->
      n.ShapeVectorEffect == VectorEffect.NonScalingStroke || !g.StrokeVisible || g.Path.CommandCount == 0
        ? VectorPath.Empty : PathStrokeCache.Shared.Resolve(g.Path, g.Mapping, g.StrokeWidth,
          n.ShapeStrokeCap, n.ShapeStrokeJoin, float32(n.MiterLimit), n.Dashes, n.StrokeStart, n.StrokeEnd)

    internal func EnsurePainter(n Node, bounds Rect) Painter? {
      guard let draw = n.ShapePainterDraw else { return nil }
      let c = paddedRect(n, bounds, 0.0F)
      let painter = n.ShapePainter ??= Painter()
      try { painter.EnsureRecorded(n, draw, MathF.Max(0.0F, c.W), MathF.Max(0.0F, c.H), c.X, c.Y, n.ScenePaintVersion) }
      catch (error Exception) { if !CellOwnership.CatchError(n, error) { rethrow } }
      return painter
    }

    internal func PainterTransform(
      cmd PainterDrawCommand, w float32, h float32, cx float32, cy float32) PrimitiveTransform {
      var m = TransformGeometry.Affine(cmd.TransformValue, w, h)
      let (ox, oy) = (cx + cmd.OriginX, cy + cmd.OriginY)
      m.TX += ox - m.A * ox - m.C * oy
      m.TY += oy - m.B * ox - m.D * oy
      return m
    }

    internal func HitTest(n Node, windowX float32, windowY float32) bool {
      var (x, y) = (windowX, windowY)
      if n.ShapePainterDraw != nil {
        guard let painter = EnsurePainter(n, n.Rect) else { return false }
        let cx = n.Rect.X + resolveEdgePadding(n, PhysicalEdge.Left, n.Rect.W)
        let cy = n.Rect.Y + resolveEdgePadding(n, PhysicalEdge.Top, n.Rect.W)
        // The point and whether every open clip contains it, for each open clip or transform.
        var outer Stack[(float32, float32, bool)]? = nil
        var inside = true
        for cmd in painter.Commands {
          switch cmd.Kind {
            case PainterCommandKind.TransformBegin, PainterCommandKind.ClipRectBegin, PainterCommandKind.ClipPathBegin {
              (outer ??= Stack[(float32, float32, bool)]()).Push((x, y, inside))
              if cmd.Kind == PainterCommandKind.TransformBegin {
                let p = TransformGeometry.Invert(PainterTransform(cmd, n.Rect.W, n.Rect.H, cx, cy), x, y)
                x = p.X
                y = p.Y
                inside = inside && p.Valid
              } else if cmd.Kind == PainterCommandKind.ClipRectBegin {
                inside = inside && inBounds(cmd, x - cx, y - cy)
              } else { inside = inside && PathGeometry.For(cmd.Path).Contains(x - cx, y - cy, cmd.FillRule) }
              continue
            }
            case PainterCommandKind.TransformEnd, PainterCommandKind.ClipEnd {
              let (px, py, was) = outer!!.Pop()
              x = px
              y = py
              inside = was
              continue
            }
            case _ { if !inside { continue } }
          }
          if cmd.Kind == PainterCommandKind.Text || cmd.Kind == PainterCommandKind.Image {
            if inBounds(cmd, x - cx, y - cy) { return true }
            continue
          }
          if cmd.Kind == PainterCommandKind.Box {
            let bx = cx + cmd.BoundsX
            let by = cy + cmd.BoundsY
            let bw = cmd.BoundsW
            let bh = cmd.BoundsH
            let r = MathF.Min(cmd.ClipRadius, MathF.Min(bw, bh) * 0.5F)
            if let fill = cmd.Fill {
              let a = fill.IsCurrentColor ? n.Color.A : (fill.Gradient != nil ? uint8(255) : fill.Color.A)
              if a > uint8(0) && pointInRoundedBox(x, y, bx, by, bw, bh, r) { return true }
            }
            if let st = cmd.Stroke && st.Width > 0.0
              && (st.Paint.IsCurrentColor ? n.Color.A : st.Paint.Color.A) > uint8(0) {
              let half = float32(st.Width) * 0.5F
              let outerR = r > 0.0F ? r + half : 0.0F
              if pointInRoundedBox(x, y, bx - half, by - half, bw + float32(st.Width), bh + float32(st.Width), outerR) {
                let innerW = bw - float32(st.Width)
                let innerH = bh - float32(st.Width)
                if innerW <= 0.0F || innerH <= 0.0F
                  || !pointInRoundedBox(x, y, bx + half, by + half, innerW, innerH, MathF.Max(0.0F, r - half)) {
                  return true
                }
              }
            }
            continue
          }
          if cmd.Kind == PainterCommandKind.BoxBatch {
            if let fill = cmd.Fill {
              let a = fill.IsCurrentColor ? n.Color.A : (fill.Gradient != nil ? uint8(255) : fill.Color.A)
              if a > uint8(0) {
                let rects = painter.BatchRects
                let end = cmd.ResourceIndex + cmd.BatchCount
                for j in cmd.ResourceIndex ... end {
                  let er = rects[j]
                  let bw = float32(er.Width)
                  let bh = float32(er.Height)
                  let r = cmd.ClipRadius > 0.0F ? MathF.Min(cmd.ClipRadius, MathF.Min(bw, bh) * 0.5F) : 0.0F
                  if pointInRoundedBox(x, y, cx + float32(er.X), cy + float32(er.Y), bw, bh, r) { return true }
                }
              }
            }
            continue
          }
          if cmd.Kind != PainterCommandKind.Path { continue }
          let mp = cmd.HasCustomBounds
            ? PathGeometry.Map(cmd.Path, cmd.Fit, cx + cmd.BoundsX, cy + cmd.BoundsY, cmd.BoundsW, cmd.BoundsH)
            : PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F, TranslateX: cx, TranslateY: cy }
          if !mp.Valid || mp.ScaleX == 0.0F || mp.ScaleY == 0.0F { continue }
          let lx = (x - mp.TranslateX) / mp.ScaleX
          let ly = (y - mp.TranslateY) / mp.ScaleY
          if let fill = cmd.Fill {
            let a = fill.IsCurrentColor ? n.Color.A : (fill.Gradient != nil ? uint8(255) : fill.Color.A)
            if a > uint8(0) && PathGeometry.For(cmd.Path).Contains(lx, ly, cmd.FillRule) { return true }
          }
          if let st = cmd.Stroke && st.Width > 0.0
            && (st.Paint.IsCurrentColor ? n.Color.A : st.Paint.Color.A) > uint8(0) {
            let outPath = PathStrokeCache.Shared.Resolve(cmd.Path, mp, float32(st.Width),
              st.Cap, st.Join, float32(st.MiterLimit), st.InternalDashes, 0.0, 1.0)
            if outPath.CommandCount != 0 && PathGeometry.For(outPath).Contains(lx, ly, FillRule.NonZero) {
              return true
            }
          }
        }
        return false
      }
      let g = Resolve(n, n.Rect)
      let c = g.Content
      let ext = g.StrokeExtent
      let m = g.Mapping
      if c.W <= 0.0F || c.H <= 0.0F || x < c.X - ext || y < c.Y - ext
        || x >= c.X + c.W + ext || y >= c.Y + c.H + ext
        || !m.Valid || m.ScaleX == 0.0F || m.ScaleY == 0.0F {
        return !PathGeometry.For(n.ShapePath).HasFillContour && g.StrokeWidth <= 0.0F
      }
      if g.Path.CommandCount == 0 { return !PathGeometry.For(n.ShapePath).HasFillContour && !g.StrokeVisible }
      let lx = (x - m.TranslateX) / m.ScaleX
      let ly = (y - m.TranslateY) / m.ScaleY
      let fillHit = PathGeometry.For(g.Path).Contains(lx, ly, n.ShapeFillRule)
      if !g.StrokeVisible || fillHit { return fillHit }
      if n.ShapeVectorEffect == VectorEffect.NonScalingStroke { return nonScalingStrokeHit(n, g, lx, ly) }
      let outPath = Stroke(n, g)
      return outPath.CommandCount != 0 && PathGeometry.For(outPath).Contains(lx, ly, FillRule.NonZero)
    }

    private func inBounds(cmd PainterDrawCommand, x float32, y float32) bool ->
      pointInRoundedBox(x, y, cmd.BoundsX, cmd.BoundsY, cmd.BoundsW, cmd.BoundsH,
        MathF.Min(cmd.ClipRadius, MathF.Min(cmd.BoundsW, cmd.BoundsH) * 0.5F))

    private func pointInRoundedBox(
      px float32, py float32, x float32, y float32, w float32, h float32, r float32) bool {
      if px < x || py < y || px >= x + w || py >= y + h { return false }
      if r <= 0.0F { return true }
      let cx = x + w * 0.5F
      let cy = y + h * 0.5F
      let dx = MathF.Max(0.0F, MathF.Abs(px - cx) - (w * 0.5F - r))
      let dy = MathF.Max(0.0F, MathF.Abs(py - cy) - (h * 0.5F - r))
      return dx * dx + dy * dy <= r * r
    }

    private func nonScalingStrokeHit(n Node, g ResolvedShapeGeometry, lx float32, ly float32) bool {
      guard let payload = g.Path.payload else { return false }
      let world = TransformGeometry.WindowMatrix(n)
      let mp = g.Mapping
      let m = Affine2D{ A: world.A * mp.ScaleX, B: world.B * mp.ScaleX,
        C: world.C * mp.ScaleY, D: world.D * mp.ScaleY }
      let path = PathGeometry.For(g.Path)
      let ex = g.StrokeExtent / MathF.Abs(mp.ScaleX)
      let ey = g.StrokeExtent / MathF.Abs(mp.ScaleY)
      if lx < path.MinX - ex || lx > path.MaxX + ex || ly < path.MinY - ey || ly > path.MaxY + ey {
        return false
      }
      var source = Volatile.Read(in payload.CachedStrokeHitSource)
      if source == nil {
        let created = ShapeStrokeHitSource()
        source = Interlocked.CompareExchange(ref payload.CachedStrokeHitSource, created, nil) ?? created
      }
      lock (source) {
        source.Update(path, m)
        let outPath = PathStrokeCache.Shared.Resolve(source.Path,
          PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F }, g.StrokeWidth, n.ShapeStrokeCap,
          n.ShapeStrokeJoin, float32(n.MiterLimit), n.Dashes, n.StrokeStart, n.StrokeEnd)
        return PathGeometry.For(outPath).Contains(m.A * lx + m.C * ly, m.B * lx + m.D * ly, FillRule.NonZero)
      }
    }
  }
}

package Goo

import System
import System.Numerics

internal data struct TransformPoint(Valid bool, X float32, Y float32)
internal data struct Affine2D(A float32, B float32, C float32, D float32, TX float32, TY float32)
internal data struct TransformBounds(X float32, Y float32, W float32, H float32)
internal struct ScrollTranslation {
  internal var X float32
  internal var Y float32
  internal var PixelX float32
  internal var PixelY float32
  internal init(x float32, y float32, px float32, py float32) {
    X = x
    Y = y
    PixelX = px
    PixelY = py
  }
}

internal class TransformGeometry {
  shared {
    internal func RawBoundsToWindow(n Node) TransformBounds {
      let m = rawWindowMatrix(n, out var rect)
      let c = mapAffinePoint(m, rect.X + rect.W * 0.5F, rect.Y + rect.H * 0.5F)
      if !c.Valid { return TransformBounds(rect.X, rect.Y, rect.W, rect.H) }
      let w = MathF.Abs(m.A) * rect.W + MathF.Abs(m.C) * rect.H
      let h = MathF.Abs(m.B) * rect.W + MathF.Abs(m.D) * rect.H
      return TransformBounds(c.X - w * 0.5F, c.Y - h * 0.5F, w, h)
    }

    private func parentScroll(n Node, parent Node, outer Affine2D) ScrollTranslation ->
      ScrollOffset(parent, outer,
        parent.Kind == NodeKind.Editor && n.EditorSlotBlock ? 0.0F : parent.PlacedScrollX,
        parent.PlacedScrollY)

    private func composeWithScroll(n Node, parent Node, outer Affine2D, local Affine2D) Affine2D {
      let res = compose(outer, local)
      if parent.PlacedScrollX == 0.0F && parent.PlacedScrollY == 0.0F { return res }
      let off = parentScroll(n, parent, outer)
      return Affine2D(res.A, res.B, res.C, res.D, res.TX - off.X, res.TY - off.Y)
    }

    private func rawWindowMatrix(n Node, out rect Rect) Affine2D {
      var (parentRect, outer) = (n.Parent?.Rect ?? Rect{}, Affine2D{ A: 1.0F, D: 1.0F })
      rect = n.Rect
      if let parent = n.Parent && !n.IsPortal {
        outer = rawWindowMatrix(parent, out parentRect)
        rect.X += parentRect.X - parent.Rect.X
        rect.Y += parentRect.Y - parent.Rect.Y
      }
      if n.LogicalLayout.Valid {
        rect.X += n.LogicalLayout.Raw.X - n.LogicalLayout.Snapped.X
        rect.Y += n.LogicalLayout.Raw.Y - n.LogicalLayout.Snapped.Y
        rect.W = n.LogicalLayout.Raw.W
        rect.H = n.LogicalLayout.Raw.H
      }
      var local = matrix(n, rect, parentRect)
      if n.HasVisualTransform {
        let authored = matrix(n, n.Rect, n.Parent?.Rect ?? Rect{})
        let drawn = Matrix(n)
        local = Affine2D(local.A, local.B, local.C, local.D,
          local.TX + drawn.TX - authored.TX, local.TY + drawn.TY - authored.TY)
      }
      return if let parent = n.Parent && !n.IsPortal { composeWithScroll(n, parent, outer, local) }
        else { compose(outer, local) }
    }

    internal func Matrix(n Node) Affine2D {
      var local = matrix(n, n.Rect, n.Parent?.Rect ?? Rect{})
      if !n.HasVisualTransform || !translationOnly(local) { return local }
      var (x, y) = (0.0F, 0.0F)
      if let parent = n.Parent && !n.IsPortal && !translationToWindow(parent, out x, out y) { return local }
      let s = PixelDensity(n)
      return Affine2D(local.A, local.B, local.C, local.D,
        (MathF.Round((x + local.TX) * s) - MathF.Round(x * s)) / s,
        (MathF.Round((y + local.TY) * s) - MathF.Round(y * s)) / s)
    }

    private func translationOnly(v Affine2D) bool ->
      v.A == 1.0F && v.B == 0.0F && v.C == 0.0F && v.D == 1.0F

    private func translationToWindow(n Node, out x float32, out y float32) bool {
      x = 0.0F
      y = 0.0F
      if let parent = n.Parent && !n.IsPortal && !translationToWindow(parent, out x, out y) { return false }
      let local = matrix(n, n.Rect, n.Parent?.Rect ?? Rect{})
      if !translationOnly(local) { return false }
      x += local.TX
      y += local.TY
      return true
    }

    private func matrix(n Node, rect Rect, parentRect Rect) Affine2D {
      let state = Transforming.Get(n)
      let authored = if let v = state { authoredMatrix(rect, v) } else { Affine2D{ A: 1.0F, D: 1.0F } }
      guard let value = state, let vp = value.Viewport, let parent = n.Parent else { return authored }
      let v = parent.HasVectorState
      if !PathCurves.ComputeShapeFitScaleAndOffset(float32(vp.NativeWidth), float32(vp.NativeHeight),
        v ? BoxGeometry.ContentLeft(parent) : parentRect.X, v ? BoxGeometry.ContentTop(parent) : parentRect.Y,
        v ? BoxGeometry.ContentWidth(parent) : parentRect.W, v ? BoxGeometry.ContentHeight(parent) : parentRect.H,
        vp.Fit, out var sx, out var sy, out var ox, out var oy) { return Affine2D{} }
      return compose(Affine2D{ A: sx, D: sy, TX: ox - sx * rect.X, TY: oy - sy * rect.Y }, authored)
    }

    internal func WindowMatrix(n Node) Affine2D {
      let local = Matrix(n)
      if n.IsPortal { return local }
      guard let parent = n.Parent else { return local }
      return composeWithScroll(n, parent, WindowMatrix(parent), local)
    }

    internal func PixelDensity(n Node) float32 ->
      n.LogicalLayout.Density > 0.0F ? n.LogicalLayout.Density : 1.0F

    internal func ScrollOffset(n Node, window Affine2D) ScrollTranslation ->
      ScrollOffset(n, window, n.PlacedScrollX, n.PlacedScrollY)

    internal func ScrollOffset(n Node, w Affine2D, x float32, y float32) ScrollTranslation {
      if x == 0.0F && y == 0.0F { return ScrollTranslation{} }
      let s = PixelDensity(n)
      let px = float32(Math.Floor(float64((w.A * x + w.C * y) * s) + 0.5))
      let py = float32(Math.Floor(float64((w.B * x + w.D * y) * s) + 0.5))
      return ScrollTranslation(px / s, py / s, px, py)
    }

    private func invertLinear(m Affine2D, px float32, py float32, checkFinite bool) TransformPoint {
      let det = m.A * m.D - m.B * m.C
      if !Single.IsFinite(det) || MathF.Abs(det) <= 0.000000000001F { return TransformPoint{} }
      let (rx, ry) = ((m.D * px - m.C * py) / det, (-m.B * px + m.A * py) / det)
      return checkFinite && (!Single.IsFinite(rx) || !Single.IsFinite(ry))
        ? TransformPoint{} : TransformPoint(true, rx, ry)
    }

    internal func Affine(t Transform, refW float32, refH float32) PrimitiveTransform {
      let rad = (t.Rotate % 360.0) * Math.PI / 180.0
      let (cosR, sinR) = (float32(Math.Cos(rad)), float32(Math.Sin(rad)))
      let tanX = t.SkewX == 0.0 ? 0.0F : float32(Math.Tan((t.SkewX % 360.0) * Math.PI / 180.0))
      let tanY = t.SkewY == 0.0 ? 0.0F : float32(Math.Tan((t.SkewY % 360.0) * Math.PI / 180.0))
      let (sx, sy) = (float32(t.Scale * t.ScaleX), float32(t.Scale * t.ScaleY))
      return PrimitiveTransform{
        A: (cosR - sinR * tanY) * sx, B: (sinR + cosR * tanY) * sx,
        C: (cosR * tanX - sinR) * sy, D: (sinR * tanX + cosR) * sy,
        TX: t.TranslateX.Unit == LengthUnit.Percent ? t.TranslateX.Value * 0.01F * refW : t.TranslateX.PxValue,
        TY: t.TranslateY.Unit == LengthUnit.Percent ? t.TranslateY.Value * 0.01F * refH : t.TranslateY.PxValue,
      }
    }

    /// Maps a point from outside a transform to inside it.
    internal func Invert(m PrimitiveTransform, x float32, y float32) TransformPoint ->
      invertLinear(Affine2D{ A: m.A, B: m.B, C: m.C, D: m.D }, x - m.TX, y - m.TY, true)

    internal func ContentPoint(n Node, x float32, y float32, verticalOnly bool = false) TransformPoint ->
      ContentPoint(n, x, y, verticalOnly ? 0.0F : n.PlacedScrollX, n.PlacedScrollY)

    internal func ContentPoint(n Node, x float32, y float32, scrollX float32, scrollY float32) TransformPoint {
      if scrollX == 0.0F && scrollY == 0.0F { return TransformPoint(true, x, y) }
      let w = WindowMatrix(n)
      let off = ScrollOffset(n, w, scrollX, scrollY)
      let delta = invertLinear(w, off.X, off.Y, false)
      return delta.Valid ? TransformPoint(true, x + delta.X, y + delta.Y) : TransformPoint{}
    }

    private func authoredMatrix(rect Rect, v TransformValue) Affine2D {
      let (sx, sy) = (v.Scale * v.ScaleX, v.Scale * v.ScaleY)
      let (a, b) = ((v.Cos - v.Sin * v.TanY) * sx, (v.Sin + v.Cos * v.TanY) * sx)
      let (c, d) = ((v.Cos * v.TanX - v.Sin) * sy, (v.Sin * v.TanX + v.Cos) * sy)
      let (ox, oy) = (rect.X + resolve(v.OriginX, rect.W), rect.Y + resolve(v.OriginY, rect.H))
      return Affine2D(a, b, c, d, ox + resolve(v.TranslateX, rect.W) - a * ox - c * oy,
        oy + resolve(v.TranslateY, rect.H) - b * ox - d * oy)
    }

    private func compose(o Affine2D, i Affine2D) Affine2D ->
      Affine2D(o.A * i.A + o.C * i.B, o.B * i.A + o.D * i.B,
        o.A * i.C + o.C * i.D, o.B * i.C + o.D * i.D,
        o.A * i.TX + o.C * i.TY + o.TX, o.B * i.TX + o.D * i.TY + o.TY)

    internal func Unmap(n Node, x float32, y float32) TransformPoint {
      if !n.HasVisualTransform { return TransformPoint(true, x, y) }
      let m = Matrix(n)
      return invertLinear(m, x - m.TX, y - m.TY, true)
    }

    internal func Map(n Node, x float32, y float32) TransformPoint ->
      n.HasVisualTransform ? mapAffinePoint(Matrix(n), x, y) : TransformPoint(true, x, y)

    private func mapAffinePoint(m Affine2D, x float32, y float32) TransformPoint {
      let (mx, my) = (m.A * x + m.C * y + m.TX, m.B * x + m.D * y + m.TY)
      return Single.IsFinite(mx) && Single.IsFinite(my) ? TransformPoint(true, mx, my) : TransformPoint{}
    }

    private func inheritedScrollOffset(n Node) Vector2 {
      var res = Vector2.Zero
      var cur = n
      while let parent = cur.Parent {
        if cur.IsPortal { break }
        if parent.PlacedScrollX != 0.0F || parent.PlacedScrollY != 0.0F {
          let off = parentScroll(cur, parent, WindowMatrix(parent))
          res += Vector2(off.X, off.Y)
        }
        cur = parent
      }
      return res
    }

    private func unmapWindow(n Node, x float32, y float32) TransformPoint {
      if n.IsPortal { return Unmap(n, x, y) }
      let pt = if let p = n.Parent { unmapWindow(p, x, y) } else { TransformPoint(true, x, y) }
      return pt.Valid ? Unmap(n, pt.X, pt.Y) : pt
    }

    private func mapWindow(n Node, x float32, y float32) TransformPoint {
      let pt = Map(n, x, y)
      if !pt.Valid || n.IsPortal { return pt }
      return if let p = n.Parent { mapWindow(p, pt.X, pt.Y) } else { pt }
    }

    internal func WindowToNode(n Node, x float32, y float32) TransformPoint {
      let off = inheritedScrollOffset(n)
      return unmapWindow(n, x + off.X, y + off.Y)
    }

    internal func NodeToWindow(n Node, x float32, y float32) TransformPoint {
      let pt = mapWindow(n, x, y)
      if !pt.Valid { return pt }
      let off = inheritedScrollOffset(n)
      return TransformPoint(true, pt.X - off.X, pt.Y - off.Y)
    }

    private func mapCorners(x float32, y float32, w float32, h float32,
      fn Func[float32, float32, TransformPoint], out b TransformBounds) bool {
      let (p0, p1) = (fn(x, y), fn(x + w, y))
      let (p2, p3) = (fn(x, y + h), fn(x + w, y + h))
      if !p0.Valid || !p1.Valid || !p2.Valid || !p3.Valid {
        b = TransformBounds{}
        return false
      }
      let (l, t) = (min4(p0.X, p1.X, p2.X, p3.X), min4(p0.Y, p1.Y, p2.Y, p3.Y))
      b = TransformBounds(l, t, max4(p0.X, p1.X, p2.X, p3.X) - l, max4(p0.Y, p1.Y, p2.Y, p3.Y) - t)
      return true
    }

    internal func BoundsToWindow(n Node) TransformBounds ->
      BoundsToWindow(n, n.Rect.X, n.Rect.Y, n.Rect.W, n.Rect.H)

    internal func BoundsToWindow(n Node, x float32, y float32, w float32, h float32) TransformBounds {
      if !mapCorners(x, y, w, h, (px, py) -> mapWindow(n, px, py), out var b) {
        return TransformBounds(x, y, w, h)
      }
      let off = inheritedScrollOffset(n)
      return TransformBounds(b.X - off.X, b.Y - off.Y, b.W, b.H)
    }

    internal func BoundsToNode(n Node, target Node, windowX float32 = 0.0F,
      windowY float32 = 0.0F) TransformBounds {
      let r = n.Rect
      if n.Parent == target && !n.IsPortal && !n.HasVisualTransform && windowX == 0.0F && windowY == 0.0F {
        let off = ContentPoint(target, 0.0F, 0.0F, target.Kind == NodeKind.Editor && n.EditorSlotBlock)
        return TransformBounds(r.X - off.X, r.Y - off.Y, r.W, r.H)
      }
      return mapCorners(r.X, r.Y, r.W, r.H, (px, py) -> {
        let wp = NodeToWindow(n, px, py)
        return wp.Valid ? WindowToNode(target, wp.X + windowX, wp.Y + windowY) : wp
      }, out var b) ? b : TransformBounds(r.X, r.Y, r.W, r.H)
    }

    private func resolve(v Length, basis float32) float32 ->
      v.Unit == LengthUnit.Percent ? basis * v.Value / 100.0F : v.Value

    internal func min4(a float32, b float32, c float32, d float32) float32 ->
      MathF.Min(MathF.Min(a, b), MathF.Min(c, d))
    internal func max4(a float32, b float32, c float32, d float32) float32 ->
      MathF.Max(MathF.Max(a, b), MathF.Max(c, d))

    internal func VisibleBoundsToWindow(n Node, border ElementRect,
      width float64, height float64) ElementRect? {
      var (left, top) = (Math.Max(0.0, border.X), Math.Max(0.0, border.Y))
      var (right, bottom) = (Math.Min(width, border.X + border.Width), Math.Min(height, border.Y + border.Height))
      if right <= left || bottom <= top { return nil }
      var (current, child) = (cast[Node?](n), cast[Node?](nil))
      while let anc = current {
        let ed = anc.Kind == NodeKind.Editor
        let clips = anc.HasClipPath || (child != nil && (anc.OverflowX != Overflow.Visible
          || anc.OverflowY != Overflow.Visible || ed
          || verticalScrollbarGutter(anc) != 0.0F || horizontalScrollbarGutter(anc) != 0.0F))
        if clips {
          if !mapCorners(float32(left), float32(top), float32(right - left), float32(bottom - top),
            (px, py) -> WindowToNode(anc, px, py), out var b) { return nil }
          var (lo, hi) = (Vector2(b.X, b.Y), Vector2(b.X + b.W, b.Y + b.H))
          if child != nil {
            let r0 = Vector2(anc.Rect.X, anc.Rect.Y)
            let r1 = r0 + Vector2(anc.Rect.W, anc.Rect.H)
            if anc.OverflowX != Overflow.Visible {
              lo.X = MathF.Max(lo.X, r0.X)
              hi.X = MathF.Min(hi.X, r1.X)
            }
            if anc.OverflowY != Overflow.Visible {
              lo.Y = MathF.Max(lo.Y, r0.Y)
              hi.Y = MathF.Min(hi.Y, r1.Y)
            }
            if ed || verticalScrollbarGutter(anc) > 0.0F {
              hi.X = MathF.Min(hi.X, BoxGeometry.ContentLeft(anc) + scrollViewportWidth(anc))
            }
            if ed || horizontalScrollbarGutter(anc) > 0.0F {
              hi.Y = MathF.Min(hi.Y, BoxGeometry.ContentTop(anc) + scrollViewportHeight(anc))
            }
            if ed { lo = Vector2.Max(lo, Vector2(BoxGeometry.ContentLeft(anc), BoxGeometry.ContentTop(anc))) }
          }
          if let clip = ClipPaths.Get(anc) {
            let m = PathGeometry.Map(clip.Path, clip.Fit, anc.Rect.X, anc.Rect.Y, anc.Rect.W, anc.Rect.H)
            let g = PathGeometry.For(clip.Path)
            if !m.Valid || !g.HasFillContour { return nil }
            let (sc, tr) = (Vector2(m.ScaleX, m.ScaleY), Vector2(m.TranslateX, m.TranslateY))
            lo = Vector2.Max(lo, Vector2.Max(Vector2(anc.Rect.X, anc.Rect.Y), Vector2(g.MinX, g.MinY) * sc + tr))
            hi = Vector2.Min(hi, Vector2.Min(Vector2(anc.Rect.X + anc.Rect.W, anc.Rect.Y + anc.Rect.H),
              Vector2(g.MaxX, g.MaxY) * sc + tr))
          }
          if hi.X <= lo.X || hi.Y <= lo.Y { return nil }
          let mapped = BoundsToWindow(anc, lo.X, lo.Y, hi.X - lo.X, hi.Y - lo.Y)
          left = Math.Max(left, float64(mapped.X))
          top = Math.Max(top, float64(mapped.Y))
          right = Math.Min(right, float64(mapped.X + mapped.W))
          bottom = Math.Min(bottom, float64(mapped.Y + mapped.H))
          if right <= left || bottom <= top { return nil }
        }
        if anc.IsPortal { break }
        child = anc
        current = anc.Parent
      }
      return ElementRect{ X: left, Y: top, Width: right - left, Height: bottom - top }
    }
  }
}

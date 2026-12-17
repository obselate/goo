package Goo

import System

internal enum PhysicalEdge { Left; Top; Right; Bottom }

internal class BoxGeometry {
  shared {
    internal func Radius(value Length, fallback Length, width float32, height float32) float32 {
      let src = value.HasMagnitude ? value : fallback
      if !src.HasMagnitude || !Single.IsFinite(src.Value) { return 0.0F }
      let basis = MathF.Min(width, height)
      let r = src.Unit == LengthUnit.Percent ? basis * src.Value / 100.0F : src.Value
      return !Single.IsFinite(r) || r <= 0.0F ? 0.0F : MathF.Min(r, basis * 0.5F)
    }

    internal func ContainsRounded(n Node, x float32, y float32) bool {
      let lx = x - n.Rect.X
      let ly = y - n.Rect.Y
      let corner = ly < n.Rect.H * 0.5F
        ? (lx < n.Rect.W * 0.5F ? n.BorderTopLeftRadius : n.BorderTopRightRadius)
        : (lx < n.Rect.W * 0.5F ? n.BorderBottomLeftRadius : n.BorderBottomRightRadius)
      let r = Radius(corner, n.BorderRadius, n.Rect.W, n.Rect.H)
      if r <= 0.0F { return true }
      let dx = MathF.Max(r - MathF.Min(lx, n.Rect.W - lx), 0.0F)
      let dy = MathF.Max(r - MathF.Min(ly, n.Rect.H - ly), 0.0F)
      return dx * dx + dy * dy <= r * r
    }

    private func useLogical(n Node) bool -> n.RetainedLayoutTransition != nil && n.LogicalLayout.Valid

    private func innerSpan(n Node, h bool, pad bool, layout bool) float32 {
      let total = layout ? (h ? LayoutWidth(n) : LayoutHeight(n)) : (h ? n.Rect.W : n.Rect.H)
      let a = h ? PhysicalEdge.Left : PhysicalEdge.Top
      let b = h ? PhysicalEdge.Right : PhysicalEdge.Bottom
      var v = total - BorderWidth(n, a) - BorderWidth(n, b)
      if pad { v = v - padding(n, a) - padding(n, b) }
      return v > 0.0F ? v : 0.0F
    }

    internal func ContentLeft(n Node) float32 -> n.Rect.X + Inset(n, PhysicalEdge.Left)
    internal func ContentTop(n Node) float32 -> n.Rect.Y + Inset(n, PhysicalEdge.Top)
    internal func LayoutWidth(n Node) float32 -> useLogical(n) ? n.LogicalLayout.Snapped.W : n.Rect.W
    internal func LayoutHeight(n Node) float32 -> useLogical(n) ? n.LogicalLayout.Snapped.H : n.Rect.H
    internal func ContentWidth(n Node, layout bool = false) float32 -> innerSpan(n, true, true, layout)
    internal func ContentHeight(n Node, layout bool = false) float32 -> innerSpan(n, false, true, layout)
    internal func PaddingEdgeLeft(n Node) float32 -> n.Rect.X + BorderWidth(n, PhysicalEdge.Left)
    internal func PaddingEdgeTop(n Node) float32 -> n.Rect.Y + BorderWidth(n, PhysicalEdge.Top)
    internal func PaddingEdgeWidth(n Node) float32 -> innerSpan(n, true, false, false)
    internal func PaddingEdgeHeight(n Node) float32 -> innerSpan(n, false, false, false)
    internal func Inset(n Node, edge PhysicalEdge) float32 -> BorderWidth(n, edge) + padding(n, edge)
    internal func PaddingRight(n Node) float32 -> padding(n, PhysicalEdge.Right)
    internal func PaddingBottom(n Node) float32 -> padding(n, PhysicalEdge.Bottom)
    internal func ViewportWidth(n Node) float32 -> scrollViewportWidth(n)
    internal func ViewportHeight(n Node) float32 -> scrollViewportHeight(n)

    private func padding(n Node, edge PhysicalEdge) float32 -> resolveEdgePadding(n, edge, 0.0F)

    internal func BorderWidth(n Node, edge PhysicalEdge) float32 -> n.LogicalLayout.Valid
      ? n.LogicalLayout.Border.Get(edge)
      : (edge == PhysicalEdge.Left ? n.BorderLeftWidth.Px : edge == PhysicalEdge.Top ? n.BorderTopWidth.Px
        : edge == PhysicalEdge.Right ? n.BorderRightWidth.Px : edge == PhysicalEdge.Bottom ? n.BorderBottomWidth.Px : 0.0F)
  }
}

package Goo

import System

internal struct ScrollThumbGeometry {
  internal var Bounds Rect
  internal var TrackBounds Rect
  internal var HitBounds Rect
  internal var TrackStart float32
  internal var TrackLength float32
  internal var ThumbLength float32
  internal var Maximum float32
  internal var Vertical bool
}

internal func scrollRange(n Node) Point -> Point{ X: float64(maxScrollX(n)), Y: float64(maxScrollY(n)) }
internal func scrollViewportWidth(n Node) float32 ->
  MathF.Max(0.0F, BoxGeometry.ContentWidth(n) - verticalScrollbarGutter(n))
internal func scrollViewportHeight(n Node) float32 ->
  MathF.Max(0.0F, BoxGeometry.ContentHeight(n) - horizontalScrollbarGutter(n))
internal func verticalScrollbarGutter(n Node) float32 -> scrollbarGutter(n, true)
internal func horizontalScrollbarGutter(n Node) float32 -> scrollbarGutter(n, false)

private func axisScrolls(n Node, v bool) bool ->
  (v ? n.OverflowY : n.OverflowX) == Overflow.Scroll || n.Kind == NodeKind.Editor

internal func effectiveScrollbar(n Node, vertical bool) Scrollbar? ->
  !axisScrolls(n, vertical) ? nil : (vertical ? ScrollbarStyles.EffectiveY(n) : ScrollbarStyles.EffectiveX(n))

internal func scrollbarAlpha(n Node, vertical bool) float32 {
  guard let cur = effectiveScrollbar(n, vertical) else { return 0.0F }
  if cur.Visibility == ScrollbarVisibility.Hidden || (vertical ? maxScrollY(n) : maxScrollX(n)) <= 0.0F { return 0.0F }
  return cur.Visibility == ScrollbarVisibility.Always ? 1.0F : Math.Clamp(ScrollState.Alpha(n, vertical), 0.0F, 1.0F)
}

internal func verticalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool ->
  scrollThumb(n, true, out geometry)
internal func horizontalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool ->
  scrollThumb(n, false, out geometry)

private func scrollThumb(n Node, v bool, out geometry ScrollThumbGeometry) bool {
  geometry = ScrollThumbGeometry{}
  guard let d = effectiveScrollbar(n, v) else { return false }
  if d.Visibility == ScrollbarVisibility.Hidden { return false }
  scrollbarGutters(n, out var gv, out var gh)
  let (vw, vh) = (BoxGeometry.ContentWidth(n) - gv, BoxGeometry.ContentHeight(n) - gh)
  let vp = MathF.Max(0.0F, v ? vh : vw)
  let content = v ? n.ContentH : n.ContentW
  let max = v ? maxScrollY(n) : maxScrollX(n)
  if max <= 0.0F || vp <= 0.0F || content <= 0.0F { return false }
  let crossSlot = reservedSlot(n, !v, v ? vw : vh)
  let track = trackBounds(n, d, v, crossSlot)
  if track.W <= 0.0F || track.H <= 0.0F { return false }
  let trackLen = v ? track.H : track.W
  let thumb = MathF.Min(trackLen, MathF.Max(trackLen * vp / content, float32(d.MinThumbLength)))
  let shift = (trackLen - thumb) * (clampOffset(v ? n.ScrollY : n.ScrollX, max) / max)
  let bounds = v
    ? Rect{ X: track.X, Y: track.Y + shift, W: track.W, H: thumb }
    : Rect{ X: track.X + shift, Y: track.Y, W: thumb, H: track.H }
  geometry = ScrollThumbGeometry{
    Bounds: bounds, TrackBounds: track, HitBounds: hitBounds(n, d, v, track),
    TrackStart: v ? track.Y : track.X, TrackLength: trackLen,
    ThumbLength: thumb, Maximum: max, Vertical: v,
  }
  return true
}

internal func scrollThumbContains(g ScrollThumbGeometry, x float32, y float32) bool {
  let rx = g.Vertical ? g.HitBounds : g.Bounds
  let ry = g.Vertical ? g.Bounds : g.HitBounds
  return x >= rx.X && x <= rx.X + rx.W && y >= ry.Y && y <= ry.Y + ry.H
}

internal func scrollOffsetFromThumb(g ScrollThumbGeometry, pointer float32, grab float32) float32 {
  let travel = g.TrackLength - g.ThumbLength
  if travel <= 0.0F || g.Maximum <= 0.0F { return 0.0F }
  return clampOffset(pointer - grab - g.TrackStart, travel) / travel * g.Maximum
}

private func scrollbarGutter(n Node, v bool) float32 {
  scrollbarGutters(n, out var gv, out var gh)
  return v ? gv : gh
}

private func scrollbarGutters(n Node, out v float32, out h float32) {
  v = 0.0F
  h = 0.0F
  if !axisScrolls(n, true) && !axisScrolls(n, false) { return }
  let (cw, ch) = (BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
  for _ in 0 ... 3 {
    let nv = MathF.Max(0.0F, reservedSlot(n, true, ch - h) - BoxGeometry.PaddingRight(n))
    let nh = MathF.Max(0.0F, reservedSlot(n, false, cw - v) - BoxGeometry.PaddingBottom(n))
    if nv == v && nh == h { break }
    v = nv
    h = nh
  }
}

private func reservedSlot(n Node, v bool, vp float32) float32 {
  guard let d = effectiveScrollbar(n, v) else { return 0.0F }
  let content = v ? n.ContentH : n.ContentW
  if !d.ReserveSpace || d.Visibility == ScrollbarVisibility.Hidden || vp <= 0.0F || content <= vp { return 0.0F }
  return float32(d.Thickness + d.Inset)
}

private func trackBounds(n Node, d Scrollbar, v bool, crossSlot float32) Rect {
  let inset = float32(d.Inset)
  let m0 = v ? BoxGeometry.PaddingEdgeTop(n) : BoxGeometry.PaddingEdgeLeft(n)
  let mLen = v ? BoxGeometry.PaddingEdgeHeight(n) : BoxGeometry.PaddingEdgeWidth(n)
  let c0 = v ? BoxGeometry.PaddingEdgeLeft(n) : BoxGeometry.PaddingEdgeTop(n)
  let cLen = v ? BoxGeometry.PaddingEdgeWidth(n) : BoxGeometry.PaddingEdgeHeight(n)
  let ms = MathF.Min(m0 + mLen, m0 + inset)
  let ml = MathF.Max(0.0F, MathF.Max(m0, m0 + mLen - inset - crossSlot) - ms)
  let ce = MathF.Max(c0, c0 + cLen - inset)
  let cs = MathF.Max(c0, ce - float32(d.Thickness))
  let cl = MathF.Max(0.0F, ce - cs)
  return v ? Rect{ X: cs, Y: ms, W: cl, H: ml } : Rect{ X: ms, Y: cs, W: ml, H: cl }
}

private func hitBounds(n Node, d Scrollbar, v bool, b Rect) Rect {
  let half = float32(d.HitThickness) * 0.5F
  let center = v ? b.X + b.W * 0.5F : b.Y + b.H * 0.5F
  let edge = v ? BoxGeometry.PaddingEdgeLeft(n) : BoxGeometry.PaddingEdgeTop(n)
  let span = v ? BoxGeometry.PaddingEdgeWidth(n) : BoxGeometry.PaddingEdgeHeight(n)
  let s = MathF.Max(edge, center - half)
  let w = MathF.Max(0.0F, MathF.Min(edge + span, center + half) - s)
  return v ? Rect{ X: s, Y: b.Y, W: w, H: b.H } : Rect{ X: b.X, Y: s, W: b.W, H: w }
}

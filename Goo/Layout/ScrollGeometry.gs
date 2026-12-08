package Goo

import System

internal data struct ScrollbarGutters {
  internal var Vertical float32
  internal var Horizontal float32
}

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

internal func scrollRange(n Node) Point -> Point{
  X: float64(maxScrollX(n)),
  Y: float64(maxScrollY(n)),
}

internal func scrollViewportWidth(n Node) float32 ->
  MathF.Max(0.0F, BoxGeometry.ContentWidth(n) - verticalScrollbarGutter(n))

internal func scrollViewportHeight(n Node) float32 ->
  MathF.Max(0.0F, BoxGeometry.ContentHeight(n) - horizontalScrollbarGutter(n))

internal func verticalScrollbarGutter(n Node) float32 -> scrollbarGutters(n).Vertical

internal func horizontalScrollbarGutter(n Node) float32 -> scrollbarGutters(n).Horizontal

internal func effectiveScrollbar(n Node, vertical bool) Scrollbar? {
  let scrolls = vertical
    ? (n.OverflowY == Overflow.Scroll || n.Kind == NodeKind.Editor)
    : (n.OverflowX == Overflow.Scroll || n.Kind == NodeKind.Editor)
  if !scrolls { return nil }
  return vertical ? ScrollbarStyles.EffectiveY(n) : ScrollbarStyles.EffectiveX(n)
}

internal func scrollbarAlpha(n Node, vertical bool) float32 {
  guard let current = effectiveScrollbar(n, vertical) else { return 0.0F }
  if current.Visibility == ScrollbarVisibility.Hidden { return 0.0F }
  if vertical {
    if maxScrollY(n) <= 0.0F { return 0.0F }
  } else if maxScrollX(n) <= 0.0F { return 0.0F }
  return switch current.Visibility {
    case ScrollbarVisibility.Always: 1.0F
    case _: Math.Clamp(ScrollState.Alpha(n, vertical), 0.0F, 1.0F)
  }
}

internal func verticalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool ->
  scrollThumb(n, true, out geometry)

internal func horizontalScrollThumb(n Node, out geometry ScrollThumbGeometry) bool ->
  scrollThumb(n, false, out geometry)

private func scrollThumb(n Node, vertical bool, out geometry ScrollThumbGeometry) bool {
  geometry = ScrollThumbGeometry{}
  guard let descriptor = effectiveScrollbar(n, vertical) else { return false }
  if descriptor.Visibility == ScrollbarVisibility.Hidden { return false }
  let gutters = scrollbarGutters(n)
  let contentWidth = BoxGeometry.ContentWidth(n)
  let contentHeight = BoxGeometry.ContentHeight(n)
  let viewportW = contentWidth - gutters.Vertical
  let viewportH = contentHeight - gutters.Horizontal
  let viewport = MathF.Max(0.0F, vertical ? viewportH : viewportW)
  let contentSize = vertical ? n.ContentH : n.ContentW
  let maximum = vertical ? maxScrollY(n) : maxScrollX(n)
  if maximum <= 0.0F || viewport <= 0.0F || contentSize <= 0.0F { return false }
  let crossSlot = if vertical { reservedHorizontalSlot(n, viewportW, viewportH) }
    else { reservedVerticalSlot(n, viewportW, viewportH) }
  let track = trackBounds(n, descriptor, vertical, crossSlot)
  if track.W <= 0.0F || track.H <= 0.0F { return false }
  let trackLength = vertical ? track.H : track.W
  var thumb = trackLength * viewport / contentSize
  if thumb < float32(descriptor.MinThumbLength) { thumb = float32(descriptor.MinThumbLength) }
  if thumb > trackLength { thumb = trackLength }
  let travel = trackLength - thumb
  let scrollPos = vertical ? n.ScrollY : n.ScrollX
  let offset = clampOffset(scrollPos, maximum) / maximum
  let bounds = if vertical {
    Rect{ X: track.X, Y: track.Y + travel * offset, W: track.W, H: thumb }
  } else {
    Rect{ X: track.X + travel * offset, Y: track.Y, W: thumb, H: track.H }
  }
  geometry = ScrollThumbGeometry{
    Bounds: bounds,
    TrackBounds: track,
    HitBounds: hitBounds(n, descriptor, vertical, track),
    TrackStart: vertical ? track.Y : track.X,
    TrackLength: trackLength,
    ThumbLength: thumb,
    Maximum: maximum,
    Vertical: vertical,
  }
  return true
}

internal func scrollThumbContains(geometry ScrollThumbGeometry,
  x float32, y float32) bool -> if geometry.Vertical {
    x >= geometry.HitBounds.X && x <= geometry.HitBounds.X + geometry.HitBounds.W
      && y >= geometry.Bounds.Y && y <= geometry.Bounds.Y + geometry.Bounds.H
  } else {
    x >= geometry.Bounds.X && x <= geometry.Bounds.X + geometry.Bounds.W
      && y >= geometry.HitBounds.Y && y <= geometry.HitBounds.Y + geometry.HitBounds.H
  }

internal func scrollOffsetFromThumb(geometry ScrollThumbGeometry, pointer float32,
  grabOffset float32) float32{
    let travel = geometry.TrackLength - geometry.ThumbLength
    if travel <= 0.0F || geometry.Maximum <= 0.0F { return 0.0F }
    let position = clampOffset(pointer - grabOffset - geometry.TrackStart, travel)
    return position / travel * geometry.Maximum
  }

private func scrollbarGutters(n Node) ScrollbarGutters {
  if n.OverflowY != Overflow.Scroll && n.OverflowX != Overflow.Scroll && n.Kind != NodeKind.Editor {
    return ScrollbarGutters{}
  }
  let width = BoxGeometry.ContentWidth(n)
  let height = BoxGeometry.ContentHeight(n)
  var vertical = 0.0F
  var horizontal = 0.0F
  var pass = 0
  while pass < 3 {
    let nextVertical = reservedVerticalGutter(n, width - vertical, height - horizontal)
    let nextHorizontal = reservedHorizontalGutter(n, width - vertical, height - horizontal)
    if nextVertical == vertical && nextHorizontal == horizontal { break }
    vertical = nextVertical
    horizontal = nextHorizontal
    pass++
  }
  return ScrollbarGutters{ Vertical: vertical, Horizontal: horizontal }
}

private func reservedVerticalSlot(n Node, width float32, height float32) float32 {
  guard let descriptor = effectiveScrollbar(n, true) else { return 0.0F }
  if !descriptor.ReserveSpace || descriptor.Visibility == ScrollbarVisibility.Hidden
    || !scrollAxisOverflowsY(n, height) { return 0.0F }
  return float32(descriptor.Thickness + descriptor.Inset)
}

private func reservedHorizontalSlot(n Node, width float32, height float32) float32 {
  guard let descriptor = effectiveScrollbar(n, false) else { return 0.0F }
  if !descriptor.ReserveSpace || descriptor.Visibility == ScrollbarVisibility.Hidden
    || !scrollAxisOverflowsX(n, width) { return 0.0F }
  return float32(descriptor.Thickness + descriptor.Inset)
}

private func reservedVerticalGutter(n Node, width float32, height float32) float32 ->
  MathF.Max(0.0F, reservedVerticalSlot(n, width, height) - BoxGeometry.PaddingRight(n))

private func reservedHorizontalGutter(n Node, width float32, height float32) float32 ->
  MathF.Max(0.0F, reservedHorizontalSlot(n, width, height) - BoxGeometry.PaddingBottom(n))

private func scrollAxisOverflowsX(n Node, viewport float32) bool ->
  viewport > 0.0F && n.ContentW > viewport &&
  (n.OverflowX == Overflow.Scroll || n.Kind == NodeKind.Editor)

private func scrollAxisOverflowsY(n Node, viewport float32) bool ->
  viewport > 0.0F && n.ContentH > viewport &&
  (n.OverflowY == Overflow.Scroll || n.Kind == NodeKind.Editor)

private func trackBounds(n Node, descriptor Scrollbar, vertical bool, crossSlot float32) Rect {
  let paddingX = BoxGeometry.PaddingEdgeLeft(n)
  let paddingY = BoxGeometry.PaddingEdgeTop(n)
  let paddingWidth = BoxGeometry.PaddingEdgeWidth(n)
  let paddingHeight = BoxGeometry.PaddingEdgeHeight(n)
  let inset = float32(descriptor.Inset)
  let thickness = float32(descriptor.Thickness)
  if vertical {
    let right = MathF.Max(paddingX, paddingX + paddingWidth - inset)
    let left = MathF.Max(paddingX, right - thickness)
    let top = MathF.Min(paddingY + paddingHeight, paddingY + inset)
    let bottom = MathF.Max(paddingY, paddingY + paddingHeight - inset - crossSlot)
    return Rect{ X: left, Y: top, W: MathF.Max(0.0F, right - left), H: MathF.Max(0.0F, bottom - top) }
  }
  let left = MathF.Min(paddingX + paddingWidth, paddingX + inset)
  let right = MathF.Max(paddingX, paddingX + paddingWidth - inset - crossSlot)
  let bottom = MathF.Max(paddingY, paddingY + paddingHeight - inset)
  let top = MathF.Max(paddingY, bottom - thickness)
  return Rect{ X: left, Y: top, W: MathF.Max(0.0F, right - left), H: MathF.Max(0.0F, bottom - top) }
}

private func hitBounds(n Node, descriptor Scrollbar, vertical bool, bounds Rect) Rect {
  let half = float32(descriptor.HitThickness) * 0.5F
  if vertical {
    let center = bounds.X + bounds.W * 0.5F
    let paddingX = BoxGeometry.PaddingEdgeLeft(n)
    let left = MathF.Max(paddingX, center - half)
    let right = MathF.Min(paddingX + BoxGeometry.PaddingEdgeWidth(n), center + half)
    return Rect{ X: left, Y: bounds.Y, W: MathF.Max(0.0F, right - left), H: bounds.H }
  }
  let center = bounds.Y + bounds.H * 0.5F
  let paddingY = BoxGeometry.PaddingEdgeTop(n)
  let top = MathF.Max(paddingY, center - half)
  let bottom = MathF.Min(paddingY + BoxGeometry.PaddingEdgeHeight(n), center + half)
  return Rect{ X: bounds.X, Y: top, W: bounds.W, H: MathF.Max(0.0F, bottom - top) }
}

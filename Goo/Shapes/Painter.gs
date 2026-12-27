package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

internal enum PainterCommandKind {
  Path = 0; ClipRectBegin = 1; ClipPathBegin = 2; ClipEnd = 3;
  TransformBegin = 4; TransformEnd = 5; Text = 6; Image = 7;
  Box = 8; BoxBatch = 9
}

/// Restores a Painter clip or transform scope when disposed.
public struct PainterScope : IDisposable {
  private var painter Painter?
  private let token int32

  internal init(painter Painter, token int32) {
    this.painter = painter
    this.token = token
  }

  /// Pops the active clip or transform scope if it is still open.
  public func Dispose() {
    guard let active = painter else { return }
    painter = nil
    active.EndScope(token)
  }
}

internal data struct PainterDrawCommand(
  Kind PainterCommandKind, Path VectorPath = default(VectorPath),
  Fill Paint? = nil, Stroke Stroke? = nil, Opacity float32 = 1.0F,
  FillRule FillRule = FillRule.NonZero, Fit ContentFit = ContentFit.None,
  HasCustomBounds bool = false, BoundsX float32 = 0.0F, BoundsY float32 = 0.0F,
  BoundsW float32 = 0.0F, BoundsH float32 = 0.0F, HasSourceRect bool = false,
  SourceX float32 = 0.0F, SourceY float32 = 0.0F, SourceW float32 = 0.0F, SourceH float32 = 0.0F,
  ClipRadius float32 = 0.0F, TransformValue Transform = default(Transform),
  OriginX float32 = 0.0F, OriginY float32 = 0.0F, ResourceIndex int32 = -1,
  BatchCount int32 = 0
) { }

private data struct PainterFrameKey(
  Draw Action[Painter, LayoutSize]?, W float32, H float32,
  OX float32, OY float32, PaintVer uint64, StyleKey uint64
) { }

/// Immediate-style 2D vector, text, and image drawing surface passed to Shape((p, size) -> ...).
/// Commands are recorded into a retained per-node list in local element layout coordinates.
public class Painter {
  private let cmds List[PainterDrawCommand] = List[PainterDrawCommand]()
  private let batchRects List[ElementRect] = List[ElementRect]()
  private let contour List[VectorPathCommand] = List[VectorPathCommand]()
  private let scopes List[int32] = List[int32]()
  private let texts List[Node] = List[Node]()
  private let imgs List[ImageSourceBinding] = List[ImageSourceBinding]()
  private let actImgs Dictionary[ImageSource, ImageSourceBinding] =
    Dictionary[ImageSource, ImageSourceBinding]()
  private let seenImgs HashSet[ImageSource] = HashSet[ImageSource]()
  private var measureNode Node?
  private var ownerNode Node?
  private var ownerWindow Window?
  private var onInvalidated Action[ReconcileEffects]?
  private var fill Paint?
  private var stroke Stroke?
  private var opacity float64 = 1.0
  private var fillRule FillRule = FillRule.NonZero
  private var activeTexts int32
  private var trPushes int32
  private var scopeToken int32
  private var fkey PainterFrameKey =
    PainterFrameKey(nil, -1.0F, -1.0F, Single.NaN, Single.NaN, 0uL, 0uL)

  internal init() { }

  internal prop Commands List[PainterDrawCommand] { get -> cmds }
  internal prop BatchRects List[ElementRect] { get -> batchRects }
  internal prop HasText bool { get -> activeTexts > 0 }
  internal prop HasImages bool { get -> imgs.Count > 0 }
  internal prop TransformPushCount int32 { get -> trPushes }

  internal func BindOwner(window Window?, invalidated Action[ReconcileEffects]?) {
    ownerWindow = window
    onInvalidated = invalidated
  }

  internal func TextNodeAt(index int32) Node -> texts[index]
  internal func ImageBindingAt(index int32) ImageSourceBinding -> imgs[index]

  /// Gets or sets the active fill paint for subsequent draw calls. Starts as the Fill of the Shape.
  public prop Fill Paint? { get -> fill; set -> setState(&fill, value) }

  /// Gets or sets the active stroke for subsequent draw calls. Starts as the Stroke of the Shape.
  public prop Stroke Stroke? { get -> stroke; set -> setState(&stroke, value) }

  /// Gets or sets the active opacity multiplier from 0 through 1 for subsequent draw calls.
  public prop Opacity float64 {
    get -> opacity
    set -> setState(&opacity, clampedFraction(value, "Opacity"))
  }

  /// Gets or sets the active fill rule for subsequent draw calls. Starts as the FillRule of the Shape.
  public prop FillRule FillRule {
    get -> fillRule
    set {
      check(Enum.IsDefined(value), "FillRule")
      setState(&fillRule, value)
    }
  }

  internal func EnsureRecorded(
    draw Action[Painter, LayoutSize], width float32, height float32, paintVersion uint64
  ) -> EnsureRecorded(Node(), draw, width, height, 0.0F, 0.0F, paintVersion)

  internal func EnsureRecorded(
    node Node, draw Action[Painter, LayoutSize], width float32, height float32,
    contentX float32, contentY float32, paintVersion uint64
  ) {
    let key = PainterFrameKey(draw, width, height, contentX, contentY, paintVersion, styleKey(node))
    if fkey == key { return }
    fkey = key
    ownerNode = node
    resetFrame()
    startPaint(node)
    if width > 0.0F && height > 0.0F {
      try {
        draw(this, LayoutSize(float64(width), float64(height)))
        flushContour()
      } finally { unwindScopes(0) }
    }
    if actImgs.Count != seenImgs.Count {
      for k in List[ImageSource](actImgs.Keys) {
        if !seenImgs.Contains(k) && actImgs.Remove(k, out var b) { releaseImg(b) }
      }
    }
    trimTexts(activeTexts)
  }

  internal func AreImagesSettled(scene ImageScene?) bool {
    if let s = scene { for b in imgs { if !s.IsBindingSettled(b) { return false } } }
    return true
  }

  internal func ImageBindingStateKey(scene ImageScene?) uint64 {
    if imgs.Count == 0 { return 0uL }
    guard let s = scene else { return 0uL }
    var key = 14695981039346656037uL
    for b in imgs { key = CoreSubShapeHash.Mix(key, s.BindingStateKey(b)) }
    return key
  }

  internal func Dispose() {
    resetFrame()
    for b in actImgs.Values { releaseImg(b) }
    actImgs.Clear()
    trimTexts(0)
    if let m = measureNode { TextLayouts.Dispose(m) }
    measureNode = nil
    ownerNode = nil
    ownerWindow = nil
    onInvalidated = nil
    fkey = PainterFrameKey(nil, -1.0F, -1.0F, Single.NaN, Single.NaN, 0uL, 0uL)
  }

  /// Pushes a rectangular clip scope with optional corner radius in local coordinates.
  /// Dispose the returned PainterScope (with `using`) to restore the previous clip.
  public func Clip(rect ElementRect, radius float64 = 0.0) PainterScope {
    check(finiteRect(rect) && Double.IsFinite(radius) && radius >= 0.0, "rect")
    return pushScope(true, boundsCmd(PainterCommandKind.ClipRectBegin, rect, clipRadius: float32(radius)))
  }

  /// Pushes a vector path clip scope in local coordinates.
  /// Dispose the returned PainterScope (with `using`) to restore the previous clip.
  public func Clip(path VectorPath, fillRule FillRule = FillRule.NonZero) PainterScope {
    check(Enum.IsDefined(fillRule), "fillRule")
    return pushScope(true,
      PainterDrawCommand(PainterCommandKind.ClipPathBegin, Path: path, FillRule: fillRule))
  }

  /// Pushes an affine transform scope relative to origin in local coordinates.
  /// Dispose the returned PainterScope (with `using`) to restore the previous transform.
  public func Transform(transform Transform, origin Point = default(Point)) PainterScope {
    check(finite2(origin.X, origin.Y), "origin")
    trPushes++
    return pushScope(false, PainterDrawCommand(
      PainterCommandKind.TransformBegin, TransformValue: transform,
      OriginX: float32(origin.X), OriginY: float32(origin.Y)))
  }

  internal func EndScope(token int32) {
    flushContour()
    var i = scopes.Count - 1
    while i >= 0 {
      if scopes[i] == token {
        unwindScopes(i)
        return
      }
      i--
    }
  }

  /// Measures text in local layout units using this Shape's inherited typography and DPI scale.
  public func MeasureText(text string, style Style? = nil, maxWidth float64? = nil) LayoutSize {
    measureNode ??= Node{Kind: NodeKind.Text}
    return TextLayouts.MeasureStandalone(text, style, maxWidth, ownerNode, measureNode)
  }

  /// Draws text at position in local coordinates, inheriting typography and color from this Shape unless overridden by style.
  public func Text(text string, position Point, style Style? = nil) ->
    drawText(text, ElementRect{X: position.X, Y: position.Y}, style, false, "position")

  /// Draws text inside bounds in local coordinates with wrapping, alignment, and trimming governed by style.
  public func Text(text string, bounds ElementRect, style Style? = nil) ->
    drawText(text, bounds, style, true, "bounds")

  /// Draws an ImageSource into destination in local coordinates with optional source pixel crop and fit mode.
  public func Image(
    source ImageSource, destination ElementRect, sourceRect ElementRect? = nil,
    fit ContentFit = ContentFit.Fill
  ) {
    flushContour()
    ArgumentNullException.ThrowIfNull(source)
    check(Enum.IsDefined(fit), "fit")
    check(finiteRect(destination), "destination")
    if let crop = sourceRect {
      check(finiteRect(crop), "sourceRect")
      if crop.Width <= 0.0 || crop.Height <= 0.0 { return }
    }
    if source is NoImage || destination.Width <= 0.0 || destination.Height <= 0.0 || opacity <= 0.0 { return }
    cmds.Add(boundsCmd(PainterCommandKind.Image, destination, op: float32(opacity),
      fit: fit, src: sourceRect, resIdx: acquireImage(source)))
  }

  /// Draws a rectangle with optional corner radius.
  public func Rect(x float64, y float64, width float64, height float64, radius float64 = 0.0) {
    flushContour()
    check(finite4(x, y, width, height) && Double.IsFinite(radius) && radius >= 0.0, "width")
    if width <= 0.0 || height <= 0.0 { return }
    if fill == nil && stroke == nil { return }
    let canBox = if let st = stroke {
      st.InternalDashes == nil && st.VectorEffect == VectorEffect.None
        && (st.Join == StrokeJoin.Miter || radius > 0.0)
    } else { true }
    if canBox {
      let r = Math.Min(radius, Math.Min(width, height) * 0.5)
      cmds.Add(PainterDrawCommand(PainterCommandKind.Box, Fill: fill, Stroke: stroke,
        Opacity: float32(opacity), HasCustomBounds: true, BoundsX: float32(x), BoundsY: float32(y),
        BoundsW: float32(width), BoundsH: float32(height), ClipRadius: float32(r)))
      return
    }
    VectorPath.appendRectCommands(contour, x, y, width, height, radius)
    flushContour()
  }

  /// Draws a rectangle with optional corner radius.
  public func Rect(rect ElementRect, radius float64 = 0.0) ->
    Rect(rect.X, rect.Y, rect.Width, rect.Height, radius)

  /// Draws a pill/capsule shape filling the given rectangle.
  public func Capsule(x float64, y float64, width float64, height float64) ->
    Rect(x, y, width, height, Math.Min(Math.Max(0.0, width), Math.Max(0.0, height)) * 0.5)

  /// Draws a pill/capsule shape filling the given rectangle.
  public func Capsule(rect ElementRect) -> Capsule(rect.X, rect.Y, rect.Width, rect.Height)

  /// Draws a circle centered at center with the given radius.
  public func Circle(center Point, radius float64) -> Circle(center.X, center.Y, radius)

  /// Draws a circle centered at (cx, cy) with the given radius.
  public func Circle(cx float64, cy float64, radius float64) {
    flushContour()
    check(finite2(cx, cy) && Double.IsFinite(radius), "rx")
    if radius <= 0.0 { return }
    if fill == nil && stroke == nil { return }
    let canBox = if let st = stroke {
      st.InternalDashes == nil && st.VectorEffect == VectorEffect.None
    } else { true }
    if canBox {
      let d = radius * 2.0
      cmds.Add(PainterDrawCommand(PainterCommandKind.Box, Fill: fill, Stroke: stroke,
        Opacity: float32(opacity), HasCustomBounds: true,
        BoundsX: float32(cx - radius), BoundsY: float32(cy - radius),
        BoundsW: float32(d), BoundsH: float32(d), ClipRadius: float32(radius)))
      return
    }
    VectorPath.appendEllipseCommands(contour, cx, cy, radius, radius)
    flushContour()
  }

  /// Fills a span of rectangles with optional uniform corner radius in one batched draw command.
  /// @param rects The rectangles to fill in local coordinates.
  /// @param fill The fill paint applied to every rectangle in the batch.
  /// @param radius The optional non-negative corner radius in local units.
  @OverloadResolutionPriority(1)
  public func FillRects(rects ReadOnlySpan[ElementRect], fill Paint, radius float64 = 0.0) {
    flushContour()
    ArgumentNullException.ThrowIfNull(fill, "fill")
    check(Double.IsFinite(radius) && radius >= 0.0, "radius")
    if rects.Length == 0 || opacity <= 0.0 { return }
    let start = batchRects.Count
    batchRects.EnsureCapacity(start + rects.Length)
    for i in 0 ... rects.Length {
      let r = rects[i]
      check(finiteRect(r), "rects")
      if r.Width > 0.0 && r.Height > 0.0 { batchRects.Add(r) }
    }
    let count = batchRects.Count - start
    if count > 0 {
      cmds.Add(PainterDrawCommand(PainterCommandKind.BoxBatch, Fill: fill,
        Opacity: float32(opacity), ClipRadius: float32(radius),
        ResourceIndex: start, BatchCount: count))
    }
  }

  /// Fills an array of rectangles with optional uniform corner radius in one batched draw command.
  /// @param rects The rectangles to fill in local coordinates.
  /// @param fill The fill paint applied to every rectangle in the batch.
  /// @param radius The optional non-negative corner radius in local units.
  public func FillRects(rects []ElementRect, fill Paint, radius float64 = 0.0) {
    ArgumentNullException.ThrowIfNull(rects, "rects")
    FillRects(ReadOnlySpan[ElementRect](rects), fill, radius)
  }

  /// Fills a span of circles with uniform radius in one batched draw command.
  /// @param centers The circle center points in local coordinates.
  /// @param radius The positive finite circle radius in local units.
  /// @param fill The fill paint applied to every circle in the batch.
  @OverloadResolutionPriority(1)
  public func FillCircles(centers ReadOnlySpan[Point], radius float64, fill Paint) {
    flushContour()
    ArgumentNullException.ThrowIfNull(fill, "fill")
    check(Double.IsFinite(radius), "radius")
    if radius <= 0.0 || centers.Length == 0 || opacity <= 0.0 { return }
    let d = radius * 2.0
    let start = batchRects.Count
    batchRects.EnsureCapacity(start + centers.Length)
    for i in 0 ... centers.Length {
      let p = centers[i]
      check(finite2(p.X, p.Y), "centers")
      batchRects.Add(ElementRect{ X: p.X - radius, Y: p.Y - radius, Width: d, Height: d })
    }
    cmds.Add(PainterDrawCommand(PainterCommandKind.BoxBatch, Fill: fill,
      Opacity: float32(opacity), ClipRadius: float32(radius),
      ResourceIndex: start, BatchCount: centers.Length))
  }

  /// Fills an array of circles with uniform radius in one batched draw command.
  /// @param centers The circle center points in local coordinates.
  /// @param radius The positive finite circle radius in local units.
  /// @param fill The fill paint applied to every circle in the batch.
  public func FillCircles(centers []Point, radius float64, fill Paint) {
    ArgumentNullException.ThrowIfNull(centers, "centers")
    FillCircles(ReadOnlySpan[Point](centers), radius, fill)
  }

  /// Draws an ellipse centered at center with radii (rx, ry).
  public func Ellipse(center Point, rx float64, ry float64) ->
    drawBuilt(finite4(center.X, center.Y, rx, ry), "rx", rx > 0.0 && ry > 0.0,
      () -> VectorPath.appendEllipseCommands(contour, center.X, center.Y, rx, ry))

  /// Draws an annular ring with the given outer and inner radii.
  public func Ring(center Point, outerRadius float64, innerRadius float64) ->
    drawBuilt(finite4(center.X, center.Y, outerRadius, innerRadius), "outerRadius",
      outerRadius > 0.0, () -> {
        VectorPath.appendEllipseCommands(contour, center.X, center.Y, outerRadius, outerRadius)
        if innerRadius > 0.0 && innerRadius < outerRadius {
          VectorPath.appendEllipseCommands(contour, center.X, center.Y, innerRadius, innerRadius, false)
        }
      })

  /// Draws an open circular arc in degrees (0 is +X, positive sweeps clockwise).
  public func Arc(center Point, radius float64, startAngle float64, sweepAngle float64) ->
    drawArc(center, radius, startAngle, sweepAngle, false)

  /// Draws a closed pie wedge in degrees (0 is +X, positive sweeps clockwise).
  public func Pie(center Point, radius float64, startAngle float64, sweepAngle float64) ->
    drawArc(center, radius, startAngle, sweepAngle, true)

  /// Draws a straight line segment between two points.
  public func Line(from Point, to Point) -> Line(from.X, from.Y, to.X, to.Y)

  /// Draws a straight line segment from (x1, y1) to (x2, y2).
  public func Line(x1 float64, y1 float64, x2 float64, y2 float64) ->
    emitChecked(finite4(x1, y1, x2, y2), "x1", []VectorPathCommand{vpM(x1, y1), vpL(x2, y2)})

  /// Draws a connected sequence of straight line segments.
  @OverloadResolutionPriority(1)
  public func Polyline(points ReadOnlySpan[Point], closed bool = false) {
    flushContour()
    if points.Length < 2 { return }
    let cmds = [points.Length + (closed ? 1 : 0)]VectorPathCommand
    for i in 0 ... points.Length {
      let pt = points[i]
      check(finite2(pt.X, pt.Y), "points")
      cmds[i] = i == 0 ? vpM(pt.X, pt.Y) : vpL(pt.X, pt.Y)
    }
    if closed { cmds[points.Length] = vpZ() }
    emitArray(cmds)
  }

  /// Draws a connected sequence of straight line segments.
  public func Polyline(points IReadOnlyList[Point], closed bool = false) ->
    Polyline(ReadOnlySpan[Point](toPoints(points)), closed)

  /// Draws a smooth Catmull-Rom curve passing through the given points.
  @OverloadResolutionPriority(1)
  public func LineSmooth(points ReadOnlySpan[Point], closed bool = false) {
    flushContour()
    let n = points.Length
    if n < 2 { return }
    if n == 2 {
      Line(points[0], points[1])
      return
    }
    for i in 0 ... n { check(finite2(points[i].X, points[i].Y), "points") }
    let segs = closed ? n : n - 1
    let cmds = [1 + segs + (closed ? 1 : 0)]VectorPathCommand
    cmds[0] = vpM(points[0].X, points[0].Y)
    for i in 0 ... segs {
      let p0 = points[closed ? (i - 1 + n) % n : Math.Max(0, i - 1)]
      let (p1, p2) = (points[i], points[(i + 1) % n])
      let p3 = points[closed ? (i + 2) % n : Math.Min(n - 1, i + 2)]
      cmds[i + 1] = vpC(p1.X + (p2.X - p0.X) / 6.0, p1.Y + (p2.Y - p0.Y) / 6.0,
        p2.X - (p3.X - p1.X) / 6.0, p2.Y - (p3.Y - p1.Y) / 6.0, p2.X, p2.Y)
    }
    if closed { cmds[segs + 1] = vpZ() }
    emitArray(cmds)
  }

  /// Draws a smooth Catmull-Rom curve passing through the given points.
  public func LineSmooth(points IReadOnlyList[Point], closed bool = false) ->
    LineSmooth(ReadOnlySpan[Point](toPoints(points)), closed)

  /// Draws a cubic Bezier curve from p0 to p1 with control points c1 and c2.
  public func Bezier(p0 Point, c1 Point, c2 Point, p1 Point) ->
    emitChecked(finite4(p0.X, p0.Y, c1.X, c1.Y) && finite4(c2.X, c2.Y, p1.X, p1.Y), "p0",
      []VectorPathCommand{vpM(p0.X, p0.Y), vpC(c1.X, c1.Y, c2.X, c2.Y, p1.X, p1.Y)})

  /// Draws a quadratic Bezier curve from p0 to p1 with control point c.
  public func Quadratic(p0 Point, c Point, p1 Point) ->
    emitChecked(finite4(p0.X, p0.Y, c.X, c.Y) && finite2(p1.X, p1.Y), "p0",
      []VectorPathCommand{vpM(p0.X, p0.Y), vpQ(c.X, c.Y, p1.X, p1.Y)})

  /// Draws a line with an open arrowhead at the destination point.
  public func Arrow(from Point, to Point, headSize float64 = 8.0) {
    flushContour()
    check(finite4(from.X, from.Y, to.X, to.Y) && Double.IsFinite(headSize) && headSize >= 0.0, "headSize")
    let (dx, dy) = (to.X - from.X, to.Y - from.Y)
    let len = Math.Sqrt(dx * dx + dy * dy)
    if len <= 0.000001 { return }
    let hs = Math.Min(headSize, len) / len
    let (cx, cy) = (dx * hs * 0.8660254037844386, dy * hs * 0.8660254037844386)
    let (sx, sy) = (dx * hs * 0.5, dy * hs * 0.5)
    emitArray([]VectorPathCommand{
      vpM(from.X, from.Y), vpL(to.X, to.Y),
      vpM(to.X - cx + sy, to.Y - cy - sx), vpL(to.X, to.Y), vpL(to.X - cx - sy, to.Y - cy + sx),
    })
  }

  /// Draws a closed triangle through vertices a, b, and c.
  public func Triangle(a Point, b Point, c Point) ->
    emitChecked(finite4(a.X, a.Y, b.X, b.Y) && finite2(c.X, c.Y), "a",
      []VectorPathCommand{vpM(a.X, a.Y), vpL(b.X, b.Y), vpL(c.X, c.Y), vpZ()})

  /// Draws a regular polygon centered at center with the given radius and side count.
  public func Polygon(center Point, radius float64, sides int32, rotationDegrees float64 = -90.0) {
    check(sides >= 3, "sides")
    drawBuilt(finite4(center.X, center.Y, radius, rotationDegrees), "radius", radius > 0.0,
      () -> VectorPath.appendRadial(contour, center.X, center.Y, radius, radius, sides, rotationDegrees))
  }

  /// Draws a star centered at center with outer/inner radii and point count.
  public func Star(
    center Point, outerRadius float64, innerRadius float64, points int32, rotationDegrees float64 = -90.0
  ) {
    check(points >= 2, "points")
    drawBuilt(finite4(center.X, center.Y, outerRadius, innerRadius) && Double.IsFinite(rotationDegrees),
      "outerRadius", outerRadius > 0.0 && innerRadius > 0.0, () -> VectorPath.appendRadial(
        contour, center.X, center.Y, outerRadius, innerRadius, points * 2, rotationDegrees))
  }

  /// Draws a checkmark/tick inside bounds.
  public func Tick(bounds ElementRect) {
    flushContour()
    if bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    emitArray([]VectorPathCommand{
      vpM(bounds.X + bounds.Width * 0.18, bounds.Y + bounds.Height * 0.52),
      vpL(bounds.X + bounds.Width * 0.42, bounds.Y + bounds.Height * 0.76),
      vpL(bounds.X + bounds.Width * 0.84, bounds.Y + bounds.Height * 0.24),
    })
  }

  /// Draws an X cross inside bounds.
  public func Cross(bounds ElementRect) {
    flushContour()
    if bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    let (x0, x1) = (bounds.X + bounds.Width * 0.2, bounds.X + bounds.Width * 0.8)
    let (y0, y1) = (bounds.Y + bounds.Height * 0.2, bounds.Y + bounds.Height * 0.8)
    emitArray([]VectorPathCommand{vpM(x0, y0), vpL(x1, y1), vpM(x1, y0), vpL(x0, y1)})
  }

  /// Draws an immutable VectorPath in local coordinates.
  public func Path(path VectorPath) {
    flushContour()
    if path.CommandCount > 0 && (fill != nil || stroke != nil) { addPath(path) }
  }

  /// Draws an immutable VectorPath fitted into bounds.
  public func Path(path VectorPath, bounds ElementRect, fit ContentFit = ContentFit.Contain) {
    flushContour()
    check(Enum.IsDefined(fit), "fit")
    if path.CommandCount > 0 && bounds.Width > 0.0 && bounds.Height > 0.0 && (fill != nil || stroke != nil) {
      cmds.Add(boundsCmd(PainterCommandKind.Path, bounds, path, fill, stroke, float32(opacity), fillRule, fit))
    }
  }

  // As in the canvas of a browser: the first point starts the path, and a closed path goes on from its start.
  private func addSegment(ok bool, name string, x float64, y float64, cmd VectorPathCommand) {
    check(ok, name)
    if contour.Count == 0 { contour.Add(vpM(x, y)) }
    else if contour[contour.Count - 1].Kind == VectorPathCommandKind.Close {
      contour.Add(contour[contour.FindLastIndex(c -> c.Kind == VectorPathCommandKind.MoveTo)])
    }
    contour.Add(cmd)
  }

  /// Begins a new freeform subpath at (x, y).
  public func MoveTo(x float64, y float64) -> addContour(finite2(x, y), "x", vpM(x, y))

  /// Begins a new freeform subpath at point.
  public func MoveTo(point Point) -> MoveTo(point.X, point.Y)

  /// Appends a line segment to (x, y) on the current freeform subpath. Without a subpath, the point starts one.
  public func LineTo(x float64, y float64) -> addSegment(finite2(x, y), "x", x, y, vpL(x, y))

  /// Appends a line segment to point on the current freeform subpath.
  public func LineTo(point Point) -> LineTo(point.X, point.Y)

  /// Appends a quadratic Bezier segment to the current freeform subpath.
  public func QuadraticTo(controlX float64, controlY float64, x float64, y float64) ->
    addSegment(finite4(controlX, controlY, x, y), "x", controlX, controlY, vpQ(controlX, controlY, x, y))

  /// Appends a cubic Bezier segment to the current freeform subpath.
  public func CubicTo(
    controlX1 float64, controlY1 float64, controlX2 float64, controlY2 float64, x float64, y float64
  ) -> addSegment(finite4(controlX1, controlY1, controlX2, controlY2) && finite2(x, y), "x", controlX1, controlY1,
    vpC(controlX1, controlY1, controlX2, controlY2, x, y))

  /// Appends an elliptical arc segment to the current freeform subpath.
  public func ArcTo(
    radiusX float64, radiusY float64, rotationDegrees float64,
    largeArc bool, sweepClockwise bool, x float64, y float64
  ) -> addSegment(finite4(radiusX, radiusY, rotationDegrees, x) && Double.IsFinite(y), "radiusX", x, y,
    vpA(x, y, radiusX, radiusY, largeArc, sweepClockwise, rotationDegrees))

  /// Closes the current freeform subpath. The next segment starts where it started.
  public func ClosePath() { if contour.Count > 0 { contour.Add(vpZ()) } }

  internal func Close() -> ClosePath()
  internal func Flush() -> flushContour()

  private func setState[T](ref f T, v T) {
    flushContour()
    f = v
  }

  private func emitChecked(ok bool, name string, cmds []VectorPathCommand) {
    flushContour()
    check(ok, name)
    emitArray(cmds)
  }

  private func drawBuilt(ok bool, name string, run bool, build () -> void) {
    flushContour()
    check(ok, name)
    if !run { return }
    build()
    flushContour()
  }

  private func addContour(ok bool, name string, cmd VectorPathCommand) {
    check(ok, name)
    contour.Add(cmd)
  }

  private func releaseImg(b ImageSourceBinding) {
    b.ReleaseRetainedFallback()
    b.ReleaseSource()
  }

  private func boundsCmd(
    kind PainterCommandKind, b ElementRect, path VectorPath = default(VectorPath),
    f Paint? = nil, s Stroke? = nil, op float32 = 1.0F, rule FillRule = FillRule.NonZero,
    fit ContentFit = ContentFit.None, src ElementRect? = nil, clipRadius float32 = 0.0F, resIdx int32 = -1
  ) PainterDrawCommand {
    let c = src ?? ElementRect{}
    return PainterDrawCommand(kind, path, f, s, op, rule, fit, true,
      float32(b.X), float32(b.Y), float32(b.Width), float32(b.Height),
      src != nil, float32(c.X), float32(c.Y), float32(c.Width), float32(c.Height),
      clipRadius, ResourceIndex: resIdx)
  }

  private func resetFrame() {
    cmds.Clear()
    batchRects.Clear()
    contour.Clear()
    scopes.Clear()
    imgs.Clear()
    seenImgs.Clear()
    activeTexts = 0
    trPushes = 0
    scopeToken = 0
    fill = nil
    stroke = nil
    opacity = 1.0
    fillRule = FillRule.NonZero
  }

  private func startPaint(n Node) {
    let color = n.EffectiveShapeFillColor()
    if let gradient = n.ShapeFillGradient { fill = Paint(gradient) }
    else if color.A > uint8(0) { fill = Paint(color) }
    let line = n.EffectiveShapeStrokeColor()
    if n.ShapeStrokeWidth.PxValue > 0.0F && line.A > uint8(0) {
      stroke = Stroke(Paint(line), float64(n.ShapeStrokeWidth.PxValue), n.ShapeStrokeCap, n.ShapeStrokeJoin,
        float64(n.MiterLimit), n.ShapeVectorEffect, n.Dashes?.Intervals, n.Dashes?.Offset ?? 0.0)
    }
    fillRule = n.ShapeFillRule
  }

  private func trimTexts(keep int32) {
    if keep >= texts.Count { return }
    for i in keep ... texts.Count { TextLayouts.Dispose(texts[i]) }
    texts.RemoveRange(keep, texts.Count - keep)
  }

  private func pushScope(clip bool, cmd PainterDrawCommand) PainterScope {
    flushContour()
    let tok = clip ? ++scopeToken : -++scopeToken
    scopes.Add(tok)
    cmds.Add(cmd)
    return PainterScope(this, tok)
  }

  private func unwindScopes(target int32) {
    while scopes.Count > target {
      let top = scopes[^1]
      scopes.RemoveAt(scopes.Count - 1)
      cmds.Add(PainterDrawCommand(top > 0 ? PainterCommandKind.ClipEnd : PainterCommandKind.TransformEnd))
    }
  }

  private func drawText(text string, b ElementRect, style Style?, bounded bool, param string) {
    flushContour()
    ArgumentNullException.ThrowIfNull(text)
    check(bounded ? finiteRect(b) : finite2(b.X, b.Y), param)
    if text.Length == 0 || opacity <= 0.0 || (bounded && (b.Width <= 0.0 || b.Height <= 0.0)) { return }
    let idx = activeTexts++
    if idx >= texts.Count { texts.Add(Node{Kind: NodeKind.Text}) }
    let node = texts[idx]
    TextLayouts.PopulateScratchNode(node, text, style, ownerNode, bounded)
    let box = if bounded { b } else {
      let m = TextLayouts.MeasureStandalone(text, style, nil, ownerNode, node)
      ElementRect{X: b.X, Y: b.Y, Width: m.Width, Height: m.Height}
    }
    node.Rect = Rect{
      X: fkey.OX + float32(box.X), Y: fkey.OY + float32(box.Y), W: float32(box.Width), H: float32(box.Height)
    }
    cmds.Add(boundsCmd(PainterCommandKind.Text, box, op: float32(opacity), resIdx: idx))
  }

  private func drawArc(center Point, radius float64, start float64, sweep float64, asPie bool) ->
    drawBuilt(finite4(center.X, center.Y, radius, start) && Double.IsFinite(sweep), "radius",
      radius > 0.0 && Math.Abs(sweep) >= 0.000001,
      () -> VectorPath.appendArcCommands(contour, center.X, center.Y, radius, start, sweep, asPie))

  private func toPoints(points IReadOnlyList[Point]) []Point {
    ArgumentNullException.ThrowIfNull(points)
    let arr = [points.Count]Point
    for i in 0 ... points.Count { arr[i] = points[i] }
    return arr
  }

  private func acquireImage(source ImageSource) int32 {
    seenImgs.Add(source)
    if !actImgs.TryGetValue(source, out var binding) {
      let inv = onInvalidated
      let created = ImageSourceBinding{Mount: NodeMount(ownerNode ?? Node())}
      let notify = () -> {
        if let cur = created.Mount.Current {
          cur.BumpScenePaintVersion()
          inv?.Invoke(ReconcileEffects.Paint)
        }
      }
      created.SetSourceChanged(notify)
      created.BindSource(source, ownerWindow)
      if created.Lease?.IsComplete != true { created.WatchSource((_ ImageSourceBindingToken) -> notify()) }
      actImgs[source] = created
      binding = created
    }
    imgs.Add(binding)
    return imgs.Count - 1
  }

  private func styleKey(n Node) uint64 {
    let m = (h uint64, v uint64) -> CoreSubShapeHash.Mix(h, v)
    let f = (v float32) -> uint64(uint32(BitConverter.SingleToInt32Bits(v)))
    var h = m(14695981039346656037uL, uint64(n.Color.ToPackedRgba()))
    h = m(m(m(h, f(n.FontSize.Px)), f(n.TextScaleFactor)), f(n.LogicalLayout.Density))
    h = m(m(h, uint64(n.FontWeight)), uint64(int32(n.FontStyle)))
    return m(m(h, uint64(uint32(n.FontFamily.GetHashCode(StringComparison.Ordinal)))),
      uint64(FontRegistry.Generation))
  }

  private func flushContour() {
    if contour.Count == 0 { return }
    emitArray(contour.ToArray())
    contour.Clear()
  }

  private func addPath(path VectorPath) -> cmds.Add(PainterDrawCommand(
    PainterCommandKind.Path, path, fill, stroke, float32(opacity), fillRule))

  private func emitArray(arr []VectorPathCommand) {
    if arr.Length == 0 || (fill == nil && stroke == nil) { return }
    addPath(VectorPath.Create(arr, 0.0, 0.0,
      fkey.W > 0.0F ? float64(fkey.W) : 1.0, fkey.H > 0.0F ? float64(fkey.H) : 1.0))
  }

  private func check(ok bool, name string) { if !ok { throw ArgumentOutOfRangeException(name) } }
  private func finite2(a float64, b float64) bool -> Double.IsFinite(a) && Double.IsFinite(b)
  private func finiteRect(r ElementRect) bool -> finite4(r.X, r.Y, r.Width, r.Height)
  private func finite4(a float64, b float64, c float64, d float64) bool -> finite2(a, b) && finite2(c, d)
}

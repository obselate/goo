package Goo

import System
import System.Collections.Generic

internal data struct PainterDrawCommand(
  Path VectorPath,
  Fill Paint?,
  Stroke Stroke?,
  Opacity float32,
  FillRule FillRule,
  Fit ContentFit,
  HasCustomBounds bool,
  BoundsX float32,
  BoundsY float32,
  BoundsW float32,
  BoundsH float32
) { }

/// Immediate-style 2D vector drawing surface passed to Shape((p, size) -> ...).
/// Commands are recorded into a retained per-node list in local element layout coordinates.
public class Painter {
  private let commands List[PainterDrawCommand] = List[PainterDrawCommand]()
  private let contour List[VectorPathCommand] = List[VectorPathCommand]()
  private let scratch List[VectorPathCommand] = List[VectorPathCommand]()
  private var fill Paint?
  private var stroke Stroke?
  private var opacity float64 = 1.0
  private var fillRule FillRule = FillRule.NonZero
  private var viewWidth float64 = 1.0
  private var viewHeight float64 = 1.0
  private var cachedDraw Action[Painter, LayoutSize]?
  private var cachedWidth float32 = -1.0F
  private var cachedHeight float32 = -1.0F
  private var cachedPaintVersion uint64

  internal init() { }

  internal prop Commands List[PainterDrawCommand] { get -> commands }

  /// Gets or sets the active fill paint for subsequent draw calls.
  public prop Fill Paint? {
    get -> fill
    set {
      flushContour()
      fill = value
    }
  }

  /// Gets or sets the active stroke for subsequent draw calls.
  public prop Stroke Stroke? {
    get -> stroke
    set {
      flushContour()
      stroke = value
    }
  }

  /// Gets or sets the active opacity multiplier from 0 through 1 for subsequent draw calls.
  public prop Opacity float64 {
    get -> opacity
    set {
      if !Double.IsFinite(value) || value < 0.0 || value > 1.0 {
        throw ArgumentOutOfRangeException("Opacity")
      }
      flushContour()
      opacity = value
    }
  }

  /// Gets or sets the active fill rule for subsequent draw calls.
  public prop FillRule FillRule {
    get -> fillRule
    set {
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("FillRule") }
      flushContour()
      fillRule = value
    }
  }

  internal func EnsureRecorded(draw Action[Painter, LayoutSize], width float32, height float32, paintVersion uint64) {
    if Object.ReferenceEquals(cachedDraw, draw) && cachedWidth == width
      && cachedHeight == height && cachedPaintVersion == paintVersion {
      return
    }
    cachedDraw = draw
    cachedWidth = width
    cachedHeight = height
    cachedPaintVersion = paintVersion
    commands.Clear()
    contour.Clear()
    scratch.Clear()
    fill = nil
    stroke = nil
    opacity = 1.0
    fillRule = FillRule.NonZero
    viewWidth = width > 0.0F ? float64(width) : 1.0
    viewHeight = height > 0.0F ? float64(height) : 1.0
    if width <= 0.0F || height <= 0.0F { return }
    draw(this, LayoutSize(float64(width), float64(height)))
    flushContour()
  }

  /// Draws a rectangle with optional corner radius.
  public func Rect(x float64, y float64, width float64, height float64, radius float64 = 0.0) {
    flushContour()
    if !Double.IsFinite(x) || !Double.IsFinite(y) || !Double.IsFinite(width) || !Double.IsFinite(height)
      || !Double.IsFinite(radius) || radius < 0.0 {
      throw ArgumentOutOfRangeException("width")
    }
    if width <= 0.0 || height <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendRectCommands(scratch, x, y, width, height, radius)
    emitScratch()
  }

  /// Draws a rectangle with optional corner radius.
  public func Rect(rect ElementRect, radius float64 = 0.0) {
    Rect(rect.X, rect.Y, rect.Width, rect.Height, radius)
  }

  /// Draws a pill/capsule shape filling the given rectangle.
  public func Capsule(x float64, y float64, width float64, height float64) {
    Rect(x, y, width, height, Math.Min(Math.Max(0.0, width), Math.Max(0.0, height)) * 0.5)
  }

  /// Draws a pill/capsule shape filling the given rectangle.
  public func Capsule(rect ElementRect) {
    Capsule(rect.X, rect.Y, rect.Width, rect.Height)
  }

  /// Draws a circle centered at center with the given radius.
  public func Circle(center Point, radius float64) {
    Circle(center.X, center.Y, radius)
  }

  /// Draws a circle centered at (cx, cy) with the given radius.
  public func Circle(cx float64, cy float64, radius float64) {
    Ellipse(Point(cx, cy), radius, radius)
  }

  /// Draws an ellipse centered at center with radii (rx, ry).
  public func Ellipse(center Point, rx float64, ry float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(rx) || !Double.IsFinite(ry) {
      throw ArgumentOutOfRangeException("rx")
    }
    if rx <= 0.0 || ry <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendEllipseCommands(scratch, center.X, center.Y, rx, ry)
    emitScratch()
  }

  /// Draws an annular ring with the given outer and inner radii.
  public func Ring(center Point, outerRadius float64, innerRadius float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y)
      || !Double.IsFinite(outerRadius) || !Double.IsFinite(innerRadius) {
      throw ArgumentOutOfRangeException("outerRadius")
    }
    if outerRadius <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendEllipseCommands(scratch, center.X, center.Y, outerRadius, outerRadius)
    if innerRadius > 0.0 && innerRadius < outerRadius {
      VectorPath.appendEllipseCcwCommands(scratch, center.X, center.Y, innerRadius, innerRadius)
    }
    emitScratch()
  }

  /// Draws an open circular arc in degrees (0 is +X, positive sweeps clockwise).
  public func Arc(center Point, radius float64, startAngle float64, sweepAngle float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(radius)
      || !Double.IsFinite(startAngle) || !Double.IsFinite(sweepAngle) {
      throw ArgumentOutOfRangeException("radius")
    }
    if radius <= 0.0 || Math.Abs(sweepAngle) < 0.000001 { return }
    scratch.Clear()
    VectorPath.appendArcCommands(scratch, center.X, center.Y, radius, startAngle, sweepAngle, false)
    emitScratch()
  }

  /// Draws a closed pie wedge in degrees (0 is +X, positive sweeps clockwise).
  public func Pie(center Point, radius float64, startAngle float64, sweepAngle float64) {
    flushContour()
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(radius)
      || !Double.IsFinite(startAngle) || !Double.IsFinite(sweepAngle) {
      throw ArgumentOutOfRangeException("radius")
    }
    if radius <= 0.0 || Math.Abs(sweepAngle) < 0.000001 { return }
    scratch.Clear()
    VectorPath.appendArcCommands(scratch, center.X, center.Y, radius, startAngle, sweepAngle, true)
    emitScratch()
  }

  /// Draws a straight line segment between two points.
  public func Line(from Point, to Point) {
    Line(from.X, from.Y, to.X, to.Y)
  }

  /// Draws a straight line segment from (x1, y1) to (x2, y2).
  public func Line(x1 float64, y1 float64, x2 float64, y2 float64) {
    flushContour()
    if !Double.IsFinite(x1) || !Double.IsFinite(y1) || !Double.IsFinite(x2) || !Double.IsFinite(y2) {
      throw ArgumentOutOfRangeException("x1")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: x1, Y1: y1 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: x2, Y1: y2 })
    emitScratch()
  }

  /// Draws a connected sequence of straight line segments.
  public func Polyline(points ReadOnlySpan[Point], closed bool = false) {
    flushContour()
    if points.Length < 2 { return }
    scratch.Clear()
    for i in 0 ... points.Length {
      let pt = points[i]
      if !Double.IsFinite(pt.X) || !Double.IsFinite(pt.Y) { throw ArgumentOutOfRangeException("points") }
      scratch.Add(VectorPathCommand{
        Kind: i == 0 ? VectorPathCommandKind.MoveTo : VectorPathCommandKind.LineTo,
        X1: pt.X, Y1: pt.Y,
      })
    }
    if closed { scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close }) }
    emitScratch()
  }

  /// Draws a connected sequence of straight line segments.
  public func Polyline(points IReadOnlyList[Point], closed bool = false) {
    if points == nil { throw ArgumentNullException("points") }
    let arr = [points.Count]Point
    for i in 0 ... points.Count { arr[i] = points[i] }
    Polyline(ReadOnlySpan[Point](arr), closed)
  }

  /// Draws a smooth Catmull-Rom curve passing through the given points.
  public func LineSmooth(points ReadOnlySpan[Point], closed bool = false) {
    flushContour()
    let n = points.Length
    if n < 2 { return }
    if n == 2 {
      Line(points[0], points[1])
      return
    }
    for i in 0 ... n {
      if !Double.IsFinite(points[i].X) || !Double.IsFinite(points[i].Y) {
        throw ArgumentOutOfRangeException("points")
      }
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: points[0].X, Y1: points[0].Y })
    let segCount = closed ? n : n - 1
    for i in 0 ... segCount {
      let p0 = points[closed ? (i - 1 + n) % n : Math.Max(0, i - 1)]
      let p1 = points[i]
      let p2 = points[(i + 1) % n]
      let p3 = points[closed ? (i + 2) % n : Math.Min(n - 1, i + 2)]
      let c1x = p1.X + (p2.X - p0.X) / 6.0
      let c1y = p1.Y + (p2.Y - p0.Y) / 6.0
      let c2x = p2.X - (p3.X - p1.X) / 6.0
      let c2y = p2.Y - (p3.Y - p1.Y) / 6.0
      scratch.Add(VectorPathCommand{
        Kind: VectorPathCommandKind.CubicTo,
        X1: c1x, Y1: c1y, X2: c2x, Y2: c2y, X3: p2.X, Y3: p2.Y,
      })
    }
    if closed { scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close }) }
    emitScratch()
  }

  /// Draws a smooth Catmull-Rom curve passing through the given points.
  public func LineSmooth(points IReadOnlyList[Point], closed bool = false) {
    if points == nil { throw ArgumentNullException("points") }
    let arr = [points.Count]Point
    for i in 0 ... points.Count { arr[i] = points[i] }
    LineSmooth(ReadOnlySpan[Point](arr), closed)
  }

  /// Draws a cubic Bezier curve from p0 to p1 with control points c1 and c2.
  public func Bezier(p0 Point, c1 Point, c2 Point, p1 Point) {
    flushContour()
    if !Double.IsFinite(p0.X) || !Double.IsFinite(p0.Y) || !Double.IsFinite(c1.X) || !Double.IsFinite(c1.Y)
      || !Double.IsFinite(c2.X) || !Double.IsFinite(c2.Y) || !Double.IsFinite(p1.X) || !Double.IsFinite(p1.Y) {
      throw ArgumentOutOfRangeException("p0")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: p0.X, Y1: p0.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.CubicTo, X1: c1.X, Y1: c1.Y, X2: c2.X, Y2: c2.Y, X3: p1.X, Y3: p1.Y })
    emitScratch()
  }

  /// Draws a quadratic Bezier curve from p0 to p1 with control point c.
  public func Quadratic(p0 Point, c Point, p1 Point) {
    flushContour()
    if !Double.IsFinite(p0.X) || !Double.IsFinite(p0.Y) || !Double.IsFinite(c.X) || !Double.IsFinite(c.Y)
      || !Double.IsFinite(p1.X) || !Double.IsFinite(p1.Y) {
      throw ArgumentOutOfRangeException("p0")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: p0.X, Y1: p0.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.QuadraticTo, X1: c.X, Y1: c.Y, X2: p1.X, Y2: p1.Y })
    emitScratch()
  }

  /// Draws a line with an open arrowhead at the destination point.
  public func Arrow(from Point, to Point, headSize float64 = 8.0) {
    flushContour()
    if !Double.IsFinite(from.X) || !Double.IsFinite(from.Y) || !Double.IsFinite(to.X) || !Double.IsFinite(to.Y)
      || !Double.IsFinite(headSize) || headSize < 0.0 {
      throw ArgumentOutOfRangeException("headSize")
    }
    let dx = to.X - from.X
    let dy = to.Y - from.Y
    let len = Math.Sqrt(dx * dx + dy * dy)
    if len <= 0.000001 { return }
    let ux = dx / len
    let uy = dy / len
    let hs = Math.Min(headSize, len)
    let angle = Math.PI / 6.0
    let cosA = Math.Cos(angle)
    let sinA = Math.Sin(angle)
    let lx = to.X - hs * (ux * cosA - uy * sinA)
    let ly = to.Y - hs * (uy * cosA + ux * sinA)
    let rx = to.X - hs * (ux * cosA + uy * sinA)
    let ry = to.Y - hs * (uy * cosA - ux * sinA)
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: from.X, Y1: from.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: to.X, Y1: to.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: lx, Y1: ly })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: to.X, Y1: to.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: rx, Y1: ry })
    emitScratch()
  }

  /// Draws a closed triangle through vertices a, b, and c.
  public func Triangle(a Point, b Point, c Point) {
    flushContour()
    if !Double.IsFinite(a.X) || !Double.IsFinite(a.Y) || !Double.IsFinite(b.X) || !Double.IsFinite(b.Y)
      || !Double.IsFinite(c.X) || !Double.IsFinite(c.Y) {
      throw ArgumentOutOfRangeException("a")
    }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: a.X, Y1: a.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: b.X, Y1: b.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: c.X, Y1: c.Y })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close })
    emitScratch()
  }

  /// Draws a regular polygon centered at center with the given radius and side count.
  public func Polygon(center Point, radius float64, sides int32, rotationDegrees float64 = -90.0) {
    flushContour()
    if sides < 3 { throw ArgumentOutOfRangeException("sides") }
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(radius)
      || !Double.IsFinite(rotationDegrees) {
      throw ArgumentOutOfRangeException("radius")
    }
    if radius <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendPolygonCommands(scratch, center.X, center.Y, radius, sides, rotationDegrees)
    emitScratch()
  }

  /// Draws a star centered at center with outer/inner radii and point count.
  public func Star(center Point, outerRadius float64, innerRadius float64, points int32, rotationDegrees float64 = -90.0) {
    flushContour()
    if points < 2 { throw ArgumentOutOfRangeException("points") }
    if !Double.IsFinite(center.X) || !Double.IsFinite(center.Y) || !Double.IsFinite(outerRadius)
      || !Double.IsFinite(innerRadius) || !Double.IsFinite(rotationDegrees) {
      throw ArgumentOutOfRangeException("outerRadius")
    }
    if outerRadius <= 0.0 || innerRadius <= 0.0 { return }
    scratch.Clear()
    VectorPath.appendStarCommands(scratch, center.X, center.Y, outerRadius, innerRadius, points, rotationDegrees)
    emitScratch()
  }

  /// Draws a checkmark/tick inside bounds.
  public func Tick(bounds ElementRect) {
    flushContour()
    if bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: bounds.X + bounds.Width * 0.18, Y1: bounds.Y + bounds.Height * 0.52 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.42, Y1: bounds.Y + bounds.Height * 0.76 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.84, Y1: bounds.Y + bounds.Height * 0.24 })
    emitScratch()
  }

  /// Draws an X cross inside bounds.
  public func Cross(bounds ElementRect) {
    flushContour()
    if bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    scratch.Clear()
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: bounds.X + bounds.Width * 0.2, Y1: bounds.Y + bounds.Height * 0.2 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.8, Y1: bounds.Y + bounds.Height * 0.8 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: bounds.X + bounds.Width * 0.8, Y1: bounds.Y + bounds.Height * 0.2 })
    scratch.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: bounds.X + bounds.Width * 0.2, Y1: bounds.Y + bounds.Height * 0.8 })
    emitScratch()
  }

  /// Draws an immutable VectorPath in local coordinates.
  public func Path(path VectorPath) {
    flushContour()
    if path.CommandCount == 0 { return }
    if fill == nil && stroke == nil { return }
    commands.Add(PainterDrawCommand(path, fill, stroke, float32(opacity), fillRule, ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
  }

  /// Draws an immutable VectorPath fitted into bounds.
  public func Path(path VectorPath, bounds ElementRect, fit ContentFit = ContentFit.Contain) {
    flushContour()
    if !Enum.IsDefined(fit) { throw ArgumentOutOfRangeException("fit") }
    if path.CommandCount == 0 || bounds.Width <= 0.0 || bounds.Height <= 0.0 { return }
    if fill == nil && stroke == nil { return }
    commands.Add(PainterDrawCommand(path, fill, stroke, float32(opacity), fillRule, fit, true,
      float32(bounds.X), float32(bounds.Y), float32(bounds.Width), float32(bounds.Height)))
  }

  /// Begins a new freeform subpath at (x, y).
  public func MoveTo(x float64, y float64) {
    if !Double.IsFinite(x) || !Double.IsFinite(y) { throw ArgumentOutOfRangeException("x") }
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: x, Y1: y })
  }

  /// Begins a new freeform subpath at point.
  public func MoveTo(point Point) { MoveTo(point.X, point.Y) }

  /// Appends a line segment to (x, y) on the current freeform subpath.
  public func LineTo(x float64, y float64) {
    if !Double.IsFinite(x) || !Double.IsFinite(y) { throw ArgumentOutOfRangeException("x") }
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: x, Y1: y })
  }

  /// Appends a line segment to point on the current freeform subpath.
  public func LineTo(point Point) { LineTo(point.X, point.Y) }

  /// Appends a quadratic Bezier segment to the current freeform subpath.
  public func QuadraticTo(controlX float64, controlY float64, x float64, y float64) {
    if !Double.IsFinite(controlX) || !Double.IsFinite(controlY) || !Double.IsFinite(x) || !Double.IsFinite(y) {
      throw ArgumentOutOfRangeException("x")
    }
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.QuadraticTo, X1: controlX, Y1: controlY, X2: x, Y2: y })
  }

  /// Appends a cubic Bezier segment to the current freeform subpath.
  public func CubicTo(controlX1 float64, controlY1 float64, controlX2 float64, controlY2 float64, x float64, y float64) {
    if !Double.IsFinite(controlX1) || !Double.IsFinite(controlY1) || !Double.IsFinite(controlX2)
      || !Double.IsFinite(controlY2) || !Double.IsFinite(x) || !Double.IsFinite(y) {
      throw ArgumentOutOfRangeException("x")
    }
    contour.Add(VectorPathCommand{
      Kind: VectorPathCommandKind.CubicTo,
      X1: controlX1, Y1: controlY1, X2: controlX2, Y2: controlY2, X3: x, Y3: y,
    })
  }

  /// Appends an elliptical arc segment to the current freeform subpath.
  public func ArcTo(radiusX float64, radiusY float64, rotationDegrees float64,
    largeArc bool, sweepClockwise bool, x float64, y float64) {
    if !Double.IsFinite(radiusX) || !Double.IsFinite(radiusY) || !Double.IsFinite(rotationDegrees)
      || !Double.IsFinite(x) || !Double.IsFinite(y) {
      throw ArgumentOutOfRangeException("radiusX")
    }
    contour.Add(VectorPathCommand{
      Kind: VectorPathCommandKind.ArcTo,
      X1: x, Y1: y, RadiusX: radiusX, RadiusY: radiusY,
      RotationDegrees: rotationDegrees, LargeArc: largeArc, SweepClockwise: sweepClockwise,
    })
  }

  /// Closes the current freeform subpath.
  public func Close() {
    contour.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close })
  }

  /// Commits any pending freeform contour commands using the active Fill and Stroke.
  public func Flush() {
    flushContour()
  }

  private func flushContour() {
    if contour.Count == 0 { return }
    if fill != nil || stroke != nil {
      let path = VectorPath.Create(contour.ToArray(), 0.0, 0.0, viewWidth, viewHeight)
      commands.Add(PainterDrawCommand(path, fill, stroke, float32(opacity), fillRule, ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
    }
    contour.Clear()
  }

  private func emitScratch() {
    if scratch.Count == 0 || (fill == nil && stroke == nil) { return }
    let path = VectorPath.Create(scratch.ToArray(), 0.0, 0.0, viewWidth, viewHeight)
    commands.Add(PainterDrawCommand(path, fill, stroke, float32(opacity), fillRule, ContentFit.None, false, 0.0F, 0.0F, 0.0F, 0.0F))
  }
}

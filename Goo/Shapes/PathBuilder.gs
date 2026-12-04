package Goo

import System
import System.Collections.Generic

/// Builds an immutable vector path from drawing commands.
/// Drawing commands and Reset return this builder.
public class PathBuilder {
  private let commands List[VectorPathCommand]
  private let viewBoxX float64
  private let viewBoxY float64
  private let viewBoxWidth float64
  private let viewBoxHeight float64
  private var hasContour bool

  /// Creates a builder with a unit view box.
  public convenience init() {
    init(0.0, 0.0, 1.0, 1.0)
  }

  /// Creates a builder with an origin-anchored view box of the specified size.
  /// @param viewBoxWidth The positive view-box width.
  /// @param viewBoxHeight The positive view-box height.
  public convenience init(viewBoxWidth float64, viewBoxHeight float64) {
    init(0.0, 0.0, viewBoxWidth, viewBoxHeight)
  }

  /// Creates a builder with the specified view box.
  /// @param viewBoxX The view-box left coordinate.
  /// @param viewBoxY The view-box top coordinate.
  /// @param viewBoxWidth The positive view-box width.
  /// @param viewBoxHeight The positive view-box height.
  public init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64, viewBoxHeight float64) {
    validateViewBox(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)
    this.viewBoxX = viewBoxX
    this.viewBoxY = viewBoxY
    this.viewBoxWidth = viewBoxWidth
    this.viewBoxHeight = viewBoxHeight
    commands = List[VectorPathCommand]()
  }

  /// Begins a new contour at a point.
  /// @param x The point x coordinate.
  /// @param y The point y coordinate.
  /// @returns This builder.
  public func MoveTo(x float64, y float64) PathBuilder {
    validateFinite(x, "x")
    validateFinite(y, "y")
    commands.Add(VectorPathCommand{ Kind: VectorPathCommandKind.MoveTo, X1: x, Y1: y })
    hasContour = true
    return this
  }

  /// Adds a straight line to a point.
  /// @param x The point x coordinate.
  /// @param y The point y coordinate.
  /// @returns This builder.
  public func LineTo(x float64, y float64) PathBuilder {
    ensureContour()
    validateFinite(x, "x")
    validateFinite(y, "y")
    commands.Add(VectorPathCommand{ Kind: VectorPathCommandKind.LineTo, X1: x, Y1: y })
    return this
  }

  /// Adds a quadratic Bézier curve to a point.
  /// @param controlX The control-point x coordinate.
  /// @param controlY The control-point y coordinate.
  /// @param x The endpoint x coordinate.
  /// @param y The endpoint y coordinate.
  /// @returns This builder.
  public func QuadraticTo(controlX float64, controlY float64, x float64, y float64) PathBuilder {
    ensureContour()
    validateFinite(controlX, "controlX")
    validateFinite(controlY, "controlY")
    validateFinite(x, "x")
    validateFinite(y, "y")
    commands.Add(VectorPathCommand{
      Kind: VectorPathCommandKind.QuadraticTo,
      X1: controlX,
      Y1: controlY,
      X2: x,
      Y2: y,
    })
    return this
  }

  /// Adds a cubic Bézier curve to a point.
  /// @param controlX1 The first control-point x coordinate.
  /// @param controlY1 The first control-point y coordinate.
  /// @param controlX2 The second control-point x coordinate.
  /// @param controlY2 The second control-point y coordinate.
  /// @param x The endpoint x coordinate.
  /// @param y The endpoint y coordinate.
  /// @returns This builder.
  public func CubicTo(controlX1 float64, controlY1 float64,
    controlX2 float64, controlY2 float64, x float64, y float64) PathBuilder{
      ensureContour()
      validateFinite(controlX1, "controlX1")
      validateFinite(controlY1, "controlY1")
      validateFinite(controlX2, "controlX2")
      validateFinite(controlY2, "controlY2")
      validateFinite(x, "x")
      validateFinite(y, "y")
      commands.Add(VectorPathCommand{
        Kind: VectorPathCommandKind.CubicTo,
        X1: controlX1,
        Y1: controlY1,
        X2: controlX2,
        Y2: controlY2,
        X3: x,
        Y3: y,
      })
      return this
    }

  /// Adds an elliptical arc to a point.
  /// @param radiusX The non-negative horizontal radius.
  /// @param radiusY The non-negative vertical radius.
  /// @param rotationDegrees The ellipse rotation in degrees.
  /// @param largeArc Whether to use the larger arc.
  /// @param sweepClockwise Whether the arc sweeps clockwise.
  /// @param x The endpoint x coordinate.
  /// @param y The endpoint y coordinate.
  /// @returns This builder.
  public func ArcTo(radiusX float64, radiusY float64, rotationDegrees float64,
    largeArc bool, sweepClockwise bool, x float64, y float64) PathBuilder{
      ensureContour()
      validateRadius(radiusX, "radiusX")
      validateRadius(radiusY, "radiusY")
      validateFinite(rotationDegrees, "rotationDegrees")
      validateFinite(x, "x")
      validateFinite(y, "y")
      commands.Add(VectorPathCommand{
        Kind: VectorPathCommandKind.ArcTo,
        X1: x,
        Y1: y,
        RadiusX: radiusX,
        RadiusY: radiusY,
        RotationDegrees: rotationDegrees,
        LargeArc: largeArc,
        SweepClockwise: sweepClockwise,
      })
      return this
    }

  /// Adds a polyline contour through the specified points.
  /// @param points The two or more contour points.
  /// @param close Whether to close the contour.
  /// @returns This builder.
  public func Polyline(points []Point, close bool) PathBuilder {
    if points.Length < 2 {
      throw ArgumentException("points must contain at least two points", "points")
    }
    MoveTo(points[0].X, points[0].Y)
    for i in 1 ... points.Length {
      LineTo(points[i].X, points[i].Y)
    }
    if close {
      Close()
    }
    return this
  }

  /// Appends a closed circle in view-box coordinates.
  /// @param centerX The center x coordinate.
  /// @param centerY The center y coordinate.
  /// @param radius The non-negative radius.
  /// @returns This builder.
  public func Circle(centerX float64, centerY float64, radius float64) PathBuilder {
    validateFinite(centerX, "centerX")
    validateFinite(centerY, "centerY")
    validateRadius(radius, "radius")
    return Ellipse(centerX - radius, centerY - radius, radius * 2.0, radius * 2.0)
  }

  /// Appends a closed ellipse in view-box coordinates.
  /// @param x The left coordinate.
  /// @param y The top coordinate.
  /// @param width The non-negative width.
  /// @param height The non-negative height.
  /// @returns This builder.
  public func Ellipse(x float64, y float64, width float64, height float64) PathBuilder {
    validateFinite(x, "x")
    validateFinite(y, "y")
    validateRadius(width, "width")
    validateRadius(height, "height")
    let radiusX = width / 2.0
    let radiusY = height / 2.0
    return MoveTo(x, y + radiusY)
      .ArcTo(radiusX, radiusY, 0.0, false, true, x + width, y + radiusY)
      .ArcTo(radiusX, radiusY, 0.0, false, true, x, y + radiusY).Close()
  }

  /// Appends a closed rectangle in view-box coordinates.
  /// @param x The left coordinate.
  /// @param y The top coordinate.
  /// @param width The non-negative width.
  /// @param height The non-negative height.
  /// @returns This builder.
  public func Rectangle(x float64, y float64, width float64, height float64) PathBuilder {
    validateFinite(x, "x")
    validateFinite(y, "y")
    validateRadius(width, "width")
    validateRadius(height, "height")
    return MoveTo(x, y).LineTo(x + width, y).LineTo(x + width, y + height)
      .LineTo(x, y + height).Close()
  }

  /// Appends a closed rounded rectangle in view-box coordinates.
  /// The radius is clamped to half the smaller dimension.
  /// @param x The left coordinate.
  /// @param y The top coordinate.
  /// @param width The non-negative width.
  /// @param height The non-negative height.
  /// @param radius The non-negative corner radius.
  /// @returns This builder.
  public func RoundedRectangle(x float64, y float64, width float64, height float64,
    radius float64) PathBuilder {
      validateFinite(x, "x")
      validateFinite(y, "y")
      validateRadius(width, "width")
      validateRadius(height, "height")
      validateRadius(radius, "radius")
      let r = Math.Min(radius, Math.Min(width, height) / 2.0)
      if r == 0.0 { return Rectangle(x, y, width, height) }
      return MoveTo(x + r, y).LineTo(x + width - r, y)
        .ArcTo(r, r, 0.0, false, true, x + width, y + r)
        .LineTo(x + width, y + height - r)
        .ArcTo(r, r, 0.0, false, true, x + width - r, y + height)
        .LineTo(x + r, y + height)
        .ArcTo(r, r, 0.0, false, true, x, y + height - r)
        .LineTo(x, y + r).ArcTo(r, r, 0.0, false, true, x + r, y).Close()
    }

  /// Closes the current contour.
  /// @returns This builder.
  public func Close() PathBuilder {
    ensureContour()
    commands.Add(VectorPathCommand{ Kind: VectorPathCommandKind.Close })
    hasContour = false
    return this
  }

  /// Builds an immutable snapshot while allowing further commands and builds.
  /// @returns The completed vector path.
  public func Build() VectorPath ->
    VectorPath.Create(commands.ToArray(), viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight)

  /// Clears the commands and contour while retaining the view box and storage for continued use.
  /// Previously built paths remain immutable. Each Build copies the commands.
  /// @returns This builder.
  public func Reset() PathBuilder {
    commands.Clear()
    hasContour = false
    return this
  }

  private func ensureContour() {
    if !hasContour {
      throw InvalidOperationException("A contour must begin with MoveTo")
    }
  }

  private func validateViewBox(x float64, y float64, width float64, height float64) {
    validateFinite(x, "viewBoxX")
    validateFinite(y, "viewBoxY")
    validateFinite(width, "viewBoxWidth")
    validateFinite(height, "viewBoxHeight")
    if width <= 0.0 {
      throw ArgumentOutOfRangeException("viewBoxWidth")
    }
    if height <= 0.0 {
      throw ArgumentOutOfRangeException("viewBoxHeight")
    }
  }

  private func validateRadius(value float64, name string) {
    validateFinite(value, name)
    if value < 0.0 {
      throw ArgumentOutOfRangeException(name)
    }
  }

  private func validateFinite(value float64, name string) {
    if !motionFiniteFloat32(value) {
      throw ArgumentOutOfRangeException(name)
    }
  }
}

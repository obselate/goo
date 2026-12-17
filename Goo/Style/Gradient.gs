package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

/// Specifies one immutable gradient color stop.
public struct GradientStop : IEquatable[GradientStop] {
  private var offset float64
  private var color Color

  /// Creates an immutable gradient color stop.
  /// @param offset The stop position from 0 through 1.
  /// @param color The stop color.
  public init(offset float64, color Color) {
    if Double.IsNaN(offset) || Double.IsInfinity(offset) || offset < 0.0 || offset > 1.0 {
      throw ArgumentOutOfRangeException("offset")
    }
    this.offset = offset
    this.color = color
  }

  /// Gets the stop position from 0 through 1.
  public prop Offset float64 {
    get -> offset
    init {
      if Double.IsNaN(value) || Double.IsInfinity(value) || value < 0.0 || value > 1.0 {
        throw ArgumentOutOfRangeException("Offset")
      }
      offset = value
    }
  }

  /// Gets the stop color.
  public prop Color Color {
    get -> color
    init -> color = value
  }

  /// Reports whether this gradient stop equals another.
  public func Equals(other GradientStop) bool -> offset.Equals(other.offset) && color == other.color

  /// Reports whether this gradient stop equals another object.
  public override func Equals(obj object?) bool -> if obj is GradientStop other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(offset, color)
}

/// Reports whether two gradient stops are equal.
public func (left GradientStop) operator == (right GradientStop) bool -> left.Equals(right)

/// Reports whether two gradient stops differ.
public func (left GradientStop) operator != (right GradientStop) bool -> !left.Equals(right)

/// Paints a surface with interpolated color stops.
public abstract class Gradient {
  internal init() { }

  /// Gets the ordered color stops.
  public abstract prop Stops IReadOnlyList[GradientStop] { get; }
}

internal interface IStyleGradient {
  func SameGeometry(other Gradient) bool;
  func CloneForTransition() Gradient;
  func SampleTransition(from Gradient, to Gradient, t float64);
}

/// Paints a straight-line gradient at an angle.
public class LinearGradient : Gradient, IEquatable[LinearGradient] {
  private let stops []GradientStop
  private let stopView IReadOnlyList[GradientStop]
  private var angle float64
  private var contentHash int32

  /// Gets the ordered color stops.
  public override prop Stops IReadOnlyList[GradientStop] { get -> stopView }
  /// Gets the direction in degrees. Zero points up and positive angles turn clockwise.
  public prop Angle float64 { get -> angle }
  internal prop ContentHashForCache int32 { get -> contentHash }

  /// Creates a top-to-bottom linear gradient from evenly spread colors.
  public init(colors ... Color) {
    ArgumentNullException.ThrowIfNull(colors, "colors")
    angle = 180.0
    stops = spreadGradientColorsSpan(colors.AsSpan())
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(1, angle, 0.0, 0.0, stops)
  }

  /// Creates a top-to-bottom linear gradient from a span of evenly spread colors.
  /// @param colors At least two evenly spaced colors.
  public init(@ParamCollection colors ReadOnlySpan[Color]) {
    angle = 180.0
    stops = spreadGradientColorsSpan(colors)
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(1, angle, 0.0, 0.0, stops)
  }

  /// Creates an angled linear gradient from evenly spread colors.
  public init(angle float64, colors ... Color) {
    ArgumentNullException.ThrowIfNull(colors, "colors")
    this.angle = validateGradientAngle(angle)
    stops = spreadGradientColorsSpan(colors.AsSpan())
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(1, this.angle, 0.0, 0.0, stops)
  }

  /// Creates an angled linear gradient from a span of evenly spread colors.
  /// @param angle The direction in degrees.
  /// @param colors At least two evenly spaced colors.
  public init(angle float64, @ParamCollection colors ReadOnlySpan[Color]) {
    this.angle = validateGradientAngle(angle)
    stops = spreadGradientColorsSpan(colors)
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(1, this.angle, 0.0, 0.0, stops)
  }

  /// Creates a top-to-bottom linear gradient from explicit stops.
  public init(stops ... GradientStop) {
    ArgumentNullException.ThrowIfNull(stops, "stops")
    angle = 180.0
    this.stops = validateGradientStopsSpan(stops.AsSpan())
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(1, angle, 0.0, 0.0, this.stops)
  }

  /// Creates a top-to-bottom linear gradient from a span of explicit stops.
  /// @param stops At least two ordered gradient stops.
  public init(@ParamCollection stops ReadOnlySpan[GradientStop]) {
    angle = 180.0
    this.stops = validateGradientStopsSpan(stops)
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(1, angle, 0.0, 0.0, this.stops)
  }

  /// Creates an angled linear gradient from explicit stops.
  public init(angle float64, stops ... GradientStop) {
    ArgumentNullException.ThrowIfNull(stops, "stops")
    this.angle = validateGradientAngle(angle)
    this.stops = validateGradientStopsSpan(stops.AsSpan())
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(1, this.angle, 0.0, 0.0, this.stops)
  }

  /// Creates an angled linear gradient from a span of explicit stops.
  /// @param angle The direction in degrees.
  /// @param stops At least two ordered gradient stops.
  public init(angle float64, @ParamCollection stops ReadOnlySpan[GradientStop]) {
    this.angle = validateGradientAngle(angle)
    this.stops = validateGradientStopsSpan(stops)
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(1, this.angle, 0.0, 0.0, this.stops)
  }

  /// Creates an angled linear gradient from a read-only stop list.
  public init(angle float64, stops IReadOnlyList[GradientStop]) {
    this.angle = validateGradientAngle(angle)
    this.stops = validateGradientStopList(stops)
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(1, this.angle, 0.0, 0.0, this.stops)
  }

  internal init(source LinearGradient) {
    angle = source.angle
    stops = cloneGradientStops(source.stops)
    stopView = Array.AsReadOnly(stops)
    contentHash = source.contentHash
  }

  /// Reports whether another linear gradient has the same angle and stops.
  public func Equals(other LinearGradient?) bool -> sameGradient(this, other)

  /// Reports whether an object is an equal linear gradient.
  public override func Equals(obj object?) bool -> if obj is LinearGradient other { sameGradient(this, other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> contentHash

  internal func SameGeometry(other Gradient) bool ->
    if other is LinearGradient target { angle == target.angle } else { false }

  internal func CloneForTransition() Gradient -> LinearGradient(this)

  internal func SampleTransition(from Gradient, to Gradient, t float64) {
    let a = cast[LinearGradient](from)
    let b = cast[LinearGradient](to)
    angle = a.angle + (b.angle - a.angle) * t
    interpolateGradientStops(a.stops, b.stops, stops, t)
    contentHash = computeGradientContentHash(1, angle, 0.0, 0.0, stops)
  }
}

/// Reports whether two linear gradients are equal.
public func (left LinearGradient?) operator == (right LinearGradient?) bool -> sameGradient(left, right)

/// Reports whether two linear gradients differ.
public func (left LinearGradient?) operator != (right LinearGradient?) bool -> !sameGradient(left, right)

/// Paints an elliptical gradient in box-normalized coordinates.
public class RadialGradient : Gradient, IEquatable[RadialGradient] {
  private let stops []GradientStop
  private let stopView IReadOnlyList[GradientStop]
  private var centerX float64
  private var centerY float64
  private var radius float64
  private var contentHash int32

  /// Gets the ordered color stops.
  public override prop Stops IReadOnlyList[GradientStop] { get -> stopView }
  /// Gets the normalized horizontal center from 0 through 1.
  public prop CenterX float64 { get -> centerX }
  /// Gets the normalized vertical center from 0 through 1.
  public prop CenterY float64 { get -> centerY }
  /// Gets the normalized radius above 0 and at most 1.
  public prop Radius float64 { get -> radius }
  internal prop ContentHashForCache int32 { get -> contentHash }

  /// Creates a centered radial gradient from evenly spread colors.
  public init(colors ... Color) {
    ArgumentNullException.ThrowIfNull(colors, "colors")
    centerX = 0.5
    centerY = 0.5
    radius = 0.5
    stops = spreadGradientColorsSpan(colors.AsSpan())
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(2, centerX, centerY, radius, stops)
  }

  /// Creates a centered radial gradient from a span of evenly spread colors.
  /// @param colors At least two evenly spaced colors.
  public init(@ParamCollection colors ReadOnlySpan[Color]) {
    centerX = 0.5
    centerY = 0.5
    radius = 0.5
    stops = spreadGradientColorsSpan(colors)
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(2, centerX, centerY, radius, stops)
  }

  /// Creates a centered radial gradient from explicit stops.
  public init(stops ... GradientStop) {
    ArgumentNullException.ThrowIfNull(stops, "stops")
    centerX = 0.5
    centerY = 0.5
    radius = 0.5
    this.stops = validateGradientStopsSpan(stops.AsSpan())
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(2, centerX, centerY, radius, this.stops)
  }

  /// Creates a centered radial gradient from a span of explicit stops.
  /// @param stops At least two ordered gradient stops.
  public init(@ParamCollection stops ReadOnlySpan[GradientStop]) {
    centerX = 0.5
    centerY = 0.5
    radius = 0.5
    this.stops = validateGradientStopsSpan(stops)
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(2, centerX, centerY, radius, this.stops)
  }

  /// Creates a radial gradient from explicit geometry and evenly spread colors.
  public init(centerX float64, centerY float64, radius float64, colors ... Color) {
    ArgumentNullException.ThrowIfNull(colors, "colors")
    this.centerX = validateGradientCenter(centerX, "centerX")
    this.centerY = validateGradientCenter(centerY, "centerY")
    this.radius = validateGradientRadius(radius)
    stops = spreadGradientColorsSpan(colors.AsSpan())
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(2, this.centerX, this.centerY, this.radius, stops)
  }

  /// Creates a radial gradient from explicit geometry and a span of evenly spread colors.
  /// @param centerX The normalized horizontal center from 0 through 1.
  /// @param centerY The normalized vertical center from 0 through 1.
  /// @param radius The normalized radius above 0 and at most 1.
  /// @param colors At least two evenly spaced colors.
  public init(centerX float64, centerY float64, radius float64, @ParamCollection colors ReadOnlySpan[Color]) {
    this.centerX = validateGradientCenter(centerX, "centerX")
    this.centerY = validateGradientCenter(centerY, "centerY")
    this.radius = validateGradientRadius(radius)
    stops = spreadGradientColorsSpan(colors)
    stopView = Array.AsReadOnly(stops)
    contentHash = computeGradientContentHash(2, this.centerX, this.centerY, this.radius, stops)
  }

  /// Creates a radial gradient from explicit geometry and stops.
  public init(centerX float64, centerY float64, radius float64, stops ... GradientStop) {
    ArgumentNullException.ThrowIfNull(stops, "stops")
    this.centerX = validateGradientCenter(centerX, "centerX")
    this.centerY = validateGradientCenter(centerY, "centerY")
    this.radius = validateGradientRadius(radius)
    this.stops = validateGradientStopsSpan(stops.AsSpan())
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(2, this.centerX, this.centerY, this.radius, this.stops)
  }

  /// Creates a radial gradient from explicit geometry and a span of explicit stops.
  /// @param centerX The normalized horizontal center from 0 through 1.
  /// @param centerY The normalized vertical center from 0 through 1.
  /// @param radius The normalized radius above 0 and at most 1.
  /// @param stops At least two ordered gradient stops.
  public init(centerX float64, centerY float64, radius float64, @ParamCollection stops ReadOnlySpan[GradientStop]) {
    this.centerX = validateGradientCenter(centerX, "centerX")
    this.centerY = validateGradientCenter(centerY, "centerY")
    this.radius = validateGradientRadius(radius)
    this.stops = validateGradientStopsSpan(stops)
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(2, this.centerX, this.centerY, this.radius, this.stops)
  }

  /// Creates a radial gradient from explicit geometry and a read-only stop list.
  public init(centerX float64, centerY float64, radius float64, stops IReadOnlyList[GradientStop]) {
    this.centerX = validateGradientCenter(centerX, "centerX")
    this.centerY = validateGradientCenter(centerY, "centerY")
    this.radius = validateGradientRadius(radius)
    this.stops = validateGradientStopList(stops)
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash(2, this.centerX, this.centerY, this.radius, this.stops)
  }

  internal init(source RadialGradient) {
    centerX = source.centerX
    centerY = source.centerY
    radius = source.radius
    stops = cloneGradientStops(source.stops)
    stopView = Array.AsReadOnly(stops)
    contentHash = source.contentHash
  }

  /// Reports whether another radial gradient has the same geometry and stops.
  public func Equals(other RadialGradient?) bool -> sameGradient(this, other)

  /// Reports whether an object is an equal radial gradient.
  public override func Equals(obj object?) bool -> if obj is RadialGradient other { sameGradient(this, other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> contentHash

  internal func SameGeometry(other Gradient) bool ->
    if other is RadialGradient target {
      centerX == target.centerX && centerY == target.centerY && radius == target.radius
    } else { false }

  internal func CloneForTransition() Gradient -> RadialGradient(this)

  internal func SampleTransition(from Gradient, to Gradient, t float64) {
    let a = cast[RadialGradient](from)
    let b = cast[RadialGradient](to)
    centerX = a.centerX + (b.centerX - a.centerX) * t
    centerY = a.centerY + (b.centerY - a.centerY) * t
    radius = a.radius + (b.radius - a.radius) * t
    interpolateGradientStops(a.stops, b.stops, stops, t)
    contentHash = computeGradientContentHash(2, centerX, centerY, radius, stops)
  }
}

/// Reports whether two radial gradients are equal.
public func (left RadialGradient?) operator == (right RadialGradient?) bool -> sameGradient(left, right)

/// Reports whether two radial gradients differ.
public func (left RadialGradient?) operator != (right RadialGradient?) bool -> !sameGradient(left, right)

internal func cloneGradientStops(stops []GradientStop) []GradientStop {
  let copy = [stops.Length]GradientStop
  Array.Copy(stops, copy, stops.Length)
  return copy
}

internal func spreadGradientColorsSpan(colors ReadOnlySpan[Color]) []GradientStop {
  if colors.Length < 2 { throw ArgumentException("colors must contain at least two colors", "colors") }
  let result = [colors.Length]GradientStop
  let denom = float64(colors.Length - 1)
  for i in 0 ... colors.Length {
    result[i] = GradientStop(float64(i) / denom, colors[i])
  }
  return result
}

internal func validateGradientStopsSpan(stops ReadOnlySpan[GradientStop]) []GradientStop {
  if stops.Length < 2 { throw ArgumentException("stops must contain at least two stops", "stops") }
  let result = [stops.Length]GradientStop
  for i in 0 ... stops.Length {
    if i > 0 && stops[i].Offset < stops[i - 1].Offset {
      throw ArgumentException("stops must have non-decreasing offsets", "stops")
    }
    result[i] = stops[i]
  }
  return result
}

internal func spreadGradientColors(colors []Color) []GradientStop {
  ArgumentNullException.ThrowIfNull(colors, "colors")
  return spreadGradientColorsSpan(colors.AsSpan())
}

internal func validateGradientStops(stops []GradientStop) []GradientStop {
  ArgumentNullException.ThrowIfNull(stops, "stops")
  return validateGradientStopsSpan(stops.AsSpan())
}

internal func validateGradientStopList(stops IReadOnlyList[GradientStop]) []GradientStop {
  ArgumentNullException.ThrowIfNull(stops, "stops")
  if stops.Count < 2 { throw ArgumentException("stops must contain at least two stops", "stops") }
  let result = [stops.Count]GradientStop
  for i in 0 ... stops.Count {
    if i > 0 && stops[i].Offset < stops[i - 1].Offset {
      throw ArgumentException("stops must have non-decreasing offsets", "stops")
    }
    result[i] = stops[i]
  }
  return result
}

internal func validateGradientAngle(value float64) float64 {
  if Double.IsNaN(value) || Double.IsInfinity(value) || Single.IsInfinity(float32(value)) {
    throw ArgumentOutOfRangeException("angle")
  }
  return value
}

internal func validateGradientCenter(value float64, name string) float64 {
  if Double.IsNaN(value) || Double.IsInfinity(value) || value < 0.0 || value > 1.0 {
    throw ArgumentOutOfRangeException(name)
  }
  return value
}

internal func validateGradientRadius(value float64) float64 {
  if Double.IsNaN(value) || Double.IsInfinity(value) || value <= 0.0 || value > 1.0 {
    throw ArgumentOutOfRangeException("radius")
  }
  return value
}

internal func sameGradientGeometry(left Gradient, right Gradient) bool -> switch left {
  case linear is LinearGradient: linear.SameGeometry(right)
  case radial is RadialGradient: radial.SameGeometry(right)
  case vector is IStyleGradient: vector.SameGeometry(right)
  case _: false
}

internal func sameGradient(a Gradient?, b Gradient?) bool {
  if Object.ReferenceEquals(a, b) { return true }
  guard let left = a, let right = b else { return false }
  if !sameGradientGeometry(left, right) || left.Stops.Count != right.Stops.Count { return false }
  for i in 0 ... left.Stops.Count {
    let leftStop = left.Stops[i]
    let rightStop = right.Stops[i]
    if leftStop.Offset != rightStop.Offset || leftStop.Color != rightStop.Color { return false }
  }
  return true
}

internal func computeGradientContentHash(kind int32, a float64, b float64, c float64,
  stops []GradientStop) int32 {
  var result = HashCode.Combine(kind, a, b, c, stops.Length)
  for i in 0 ... stops.Length {
    let stop = stops[i]
    result = HashCode.Combine(result, stop.Offset, stop.Color.R, stop.Color.G, stop.Color.B, stop.Color.A)
  }
  return result
}

internal func computeGradientContentHash4(kind int32, a float64, b float64, c float64,
  d float64, stops []GradientStop) int32 {
  var result = HashCode.Combine(kind, a, b, c, d, stops.Length)
  for i in 0 ... stops.Length {
    let stop = stops[i]
    result = HashCode.Combine(result, stop.Offset, stop.Color.R, stop.Color.G, stop.Color.B, stop.Color.A)
  }
  return result
}

internal sealed class GradientTransitionValues {
  internal let From Gradient
  internal let To Gradient
  internal let Work Gradient

  internal init(from Gradient, to Gradient) {
    From = from
    To = to
    Work = switch from {
      case linear is LinearGradient: linear.CloneForTransition()
      case radial is RadialGradient: radial.CloneForTransition()
      case vector is IStyleGradient: vector.CloneForTransition()
      case _: throw InvalidOperationException("Unsupported gradient transition")
    }
  }

  internal func Sample(t float64) {
    switch Work {
      case linear is LinearGradient { linear.SampleTransition(From, To, t) }
      case radial is RadialGradient { radial.SampleTransition(From, To, t) }
      case vector is IStyleGradient { vector.SampleTransition(From, To, t) }
      case _ { }
    }
  }
}

internal func compatibleGradients(left Gradient?, right Gradient?) bool ->
  left != nil && right != nil && left.GetType() == right.GetType() && left.Stops.Count == right.Stops.Count

internal func interpolateGradientStops(from []GradientStop, to []GradientStop,
  work []GradientStop, t float64) {
  let ft = float32(t)
  for i in 0 ... work.Length {
    let a = from[i]
    let b = to[i]
    work[i] = GradientStop(a.Offset + (b.Offset - a.Offset) * t, interpolateStyleColor(a.Color, b.Color, ft))
  }
}

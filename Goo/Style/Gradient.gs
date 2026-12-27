package Goo

import System
import System.Collections.Generic
import System.Linq
import System.Runtime.CompilerServices

/// Specifies one immutable gradient color stop.
public struct GradientStop : IEquatable[GradientStop] {
  private var offset float64
  private var color Color

  /// Creates an immutable gradient color stop.
  /// @param offset The stop position from 0 through 1.
  /// @param color The stop color.
  public init(offset float64, color Color) {
    this.offset = clampedFraction(offset, "offset")
    this.color = color
  }

  /// Gets the stop position from 0 through 1.
  public prop Offset float64 { get -> offset init -> offset = clampedFraction(value, "Offset") }
  /// Gets the stop color.
  public prop Color Color { get -> color init -> color = value }

  /// Reports whether this gradient stop equals another.
  public func Equals(other GradientStop) bool -> offset.Equals(other.offset) && color == other.color
  /// Reports whether this gradient stop equals another object.
  public override func Equals(obj object?) bool ->
    if obj is GradientStop other { Equals(other) } else { false }
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(offset, color)
}

/// Reports whether two gradient stops are equal.
public func (left GradientStop) operator == (right GradientStop) bool -> left.Equals(right)
/// Reports whether two gradient stops differ.
public func (left GradientStop) operator != (right GradientStop) bool -> !left.Equals(right)

/// Paints a surface with interpolated color stops.
public abstract class Gradient {
  shared {
    private let none Gradient = NoGradient()
    /// Gets a gradient that paints nothing and removes an inherited gradient.
    public prop None Gradient { get -> none }
  }

  internal var stops []GradientStop = Array.Empty[GradientStop]()
  internal var stopView IReadOnlyList[GradientStop] = Array.Empty[GradientStop]()
  internal var contentHash int32

  internal init() { }

  internal func initStops(kind int32, a float64, b float64, c float64, s []GradientStop) {
    stops = s
    stopView = Array.AsReadOnly(s)
    contentHash = computeGradientContentHash(kind, a, b, c, s)
  }

  internal func initClone(src Gradient) {
    stops = cloneGradientStops(src.stops)
    stopView = Array.AsReadOnly(stops)
    contentHash = src.contentHash
  }

  internal open func sameGeo(other Gradient) bool ->
    this is IStyleGradient g && g.SameGeometry(other)
  internal open func cloneTr() Gradient ->
    this is IStyleGradient g ? g.CloneForTransition()
      : throw InvalidOperationException("Unsupported gradient transition")
  internal open func sampleTr(from Gradient, to Gradient, t float64) {
    if this is IStyleGradient g { g.SampleTransition(from, to, t) }
  }

  /// Gets the ordered color stops.
  public abstract prop Stops IReadOnlyList[GradientStop] { get; }
}

internal sealed class NoGradient : Gradient {
  public override prop Stops IReadOnlyList[GradientStop] { get -> stopView }
}

internal interface IStyleGradient {
  func SameGeometry(other Gradient) bool;
  func CloneForTransition() Gradient;
  func SampleTransition(from Gradient, to Gradient, t float64);
}

/// Paints a straight-line gradient at an angle.
public class LinearGradient : Gradient, IEquatable[LinearGradient] {
  private var angle float64

  /// Gets the ordered color stops.
  public override prop Stops IReadOnlyList[GradientStop] { get -> stopView }
  /// Gets the direction in degrees. Zero points up and positive angles turn clockwise.
  public prop Angle float64 { get -> angle }
  internal prop ContentHashForCache int32 { get -> contentHash }

  private func setup(a float64, s []GradientStop) {
    angle = validateGradientAngle(a)
    initStops(1, angle, 0.0, 0.0, s)
  }

  /// Creates a top-to-bottom linear gradient from evenly spread colors.
  public init(colors ... Color) { setup(180.0, spreadColorsArr(colors)) }
  /// Creates a top-to-bottom linear gradient from a span of evenly spread colors.
  /// @param colors At least two evenly spaced colors.
  public init(@ParamCollection colors ReadOnlySpan[Color]) { setup(180.0, spreadColors(colors)) }
  /// Creates an angled linear gradient from evenly spread colors.
  public init(angle float64, colors ... Color) { setup(angle, spreadColorsArr(colors)) }
  /// Creates an angled linear gradient from a span of evenly spread colors.
  /// @param angle The direction in degrees.
  /// @param colors At least two evenly spaced colors.
  public init(angle float64, @ParamCollection colors ReadOnlySpan[Color]) {
    setup(angle, spreadColors(colors)) }
  /// Creates a top-to-bottom linear gradient from explicit stops.
  public init(stops ... GradientStop) { setup(180.0, validateGradientStops(stops)) }
  /// Creates a top-to-bottom linear gradient from a span of explicit stops.
  /// @param stops At least two ordered gradient stops.
  public init(@ParamCollection stops ReadOnlySpan[GradientStop]) { setup(180.0, validateStopsSpan(stops)) }
  /// Creates an angled linear gradient from explicit stops.
  public init(angle float64, stops ... GradientStop) { setup(angle, validateGradientStops(stops)) }
  /// Creates an angled linear gradient from a span of explicit stops.
  /// @param angle The direction in degrees.
  /// @param stops At least two ordered gradient stops.
  public init(angle float64, @ParamCollection stops ReadOnlySpan[GradientStop]) {
    setup(angle, validateStopsSpan(stops)) }
  /// Creates an angled linear gradient from a stop sequence.
  public init(angle float64, stops IEnumerable[GradientStop]) {
    setup(angle, validateGradientStopList(stops)) }

  internal init(source LinearGradient) {
    angle = source.angle
    initClone(source)
  }

  /// Reports whether another linear gradient has the same angle and stops.
  public func Equals(other LinearGradient?) bool -> sameGradient(this, other)
  /// Reports whether an object is an equal linear gradient.
  public override func Equals(obj object?) bool ->
    obj is LinearGradient other && sameGradient(this, other)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> contentHash

  internal override func sameGeo(other Gradient) bool ->
    other is LinearGradient t && angle == t.angle
  internal override func cloneTr() Gradient -> LinearGradient(this)
  internal override func sampleTr(from Gradient, to Gradient, t float64) {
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
  private var centerX float64
  private var centerY float64
  private var radius float64

  /// Gets the ordered color stops.
  public override prop Stops IReadOnlyList[GradientStop] { get -> stopView }
  /// Gets the normalized horizontal center. 0 is the left edge and 1 the right edge. It can be outside.
  public prop CenterX float64 { get -> centerX }
  /// Gets the normalized vertical center. 0 is the top edge and 1 the bottom edge. It can be outside.
  public prop CenterY float64 { get -> centerY }
  /// Gets the normalized radius above 0 and at most 1.
  public prop Radius float64 { get -> radius }
  internal prop ContentHashForCache int32 { get -> contentHash }

  private func setup(cx float64, cy float64, r float64, s []GradientStop) {
    centerX = checkedCenter(cx, "centerX")
    centerY = checkedCenter(cy, "centerY")
    radius = validateGradientRadius(r)
    initStops(2, centerX, centerY, radius, s)
  }

  /// Creates a centered radial gradient from evenly spread colors.
  public init(colors ... Color) { setup(0.5, 0.5, 0.5, spreadColorsArr(colors)) }
  /// Creates a centered radial gradient from a span of evenly spread colors.
  /// @param colors At least two evenly spaced colors.
  public init(@ParamCollection colors ReadOnlySpan[Color]) { setup(0.5, 0.5, 0.5, spreadColors(colors)) }
  /// Creates a centered radial gradient from explicit stops.
  public init(stops ... GradientStop) { setup(0.5, 0.5, 0.5, validateGradientStops(stops)) }
  /// Creates a centered radial gradient from a span of explicit stops.
  /// @param stops At least two ordered gradient stops.
  public init(@ParamCollection stops ReadOnlySpan[GradientStop]) {
    setup(0.5, 0.5, 0.5, validateStopsSpan(stops)) }
  /// Creates a radial gradient from explicit geometry and evenly spread colors.
  public init(centerX float64, centerY float64, radius float64, colors ... Color) {
    setup(centerX, centerY, radius, spreadColorsArr(colors)) }
  /// Creates a radial gradient from explicit geometry and a span of evenly spread colors.
  public init(centerX float64, centerY float64, radius float64,
    @ParamCollection colors ReadOnlySpan[Color]) { setup(centerX, centerY, radius, spreadColors(colors)) }
  /// Creates a radial gradient from explicit geometry and stops.
  public init(centerX float64, centerY float64, radius float64, stops ... GradientStop) {
    setup(centerX, centerY, radius, validateGradientStops(stops)) }
  /// Creates a radial gradient from explicit geometry and a span of explicit stops.
  public init(centerX float64, centerY float64, radius float64,
    @ParamCollection stops ReadOnlySpan[GradientStop]) {
    setup(centerX, centerY, radius, validateStopsSpan(stops)) }
  /// Creates a radial gradient from explicit geometry and a stop sequence.
  public init(centerX float64, centerY float64, radius float64, stops IEnumerable[GradientStop]) {
    setup(centerX, centerY, radius, validateGradientStopList(stops)) }

  internal init(source RadialGradient) {
    centerX = source.centerX
    centerY = source.centerY
    radius = source.radius
    initClone(source)
  }

  /// Reports whether another radial gradient has the same geometry and stops.
  public func Equals(other RadialGradient?) bool -> sameGradient(this, other)
  /// Reports whether an object is an equal radial gradient.
  public override func Equals(obj object?) bool ->
    obj is RadialGradient other && sameGradient(this, other)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> contentHash

  internal override func sameGeo(other Gradient) bool ->
    other is RadialGradient t && centerX == t.centerX && centerY == t.centerY && radius == t.radius
  internal override func cloneTr() Gradient -> RadialGradient(this)
  internal override func sampleTr(from Gradient, to Gradient, t float64) {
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

private func checkedCenter(v float64, name string) float64 ->
  !Double.IsFinite(v) ? throw ArgumentOutOfRangeException(name) : v

internal func cloneGradientStops(stops []GradientStop) []GradientStop {
  let copy = [stops.Length]GradientStop
  Array.Copy(stops, copy, stops.Length)
  return copy
}

private func spreadColorsArr(colors []Color) []GradientStop {
  ArgumentNullException.ThrowIfNull(colors, "colors")
  return spreadColors(colors.AsSpan())
}

private func spreadColors(colors ReadOnlySpan[Color]) []GradientStop {
  if colors.Length < 2 { throw ArgumentException("colors must contain at least two colors", "colors") }
  let r = [colors.Length]GradientStop
  let d = float64(colors.Length - 1)
  for i in 0 ... colors.Length { r[i] = GradientStop(float64(i) / d, colors[i]) }
  return r
}

private func validateStopsSpan(stops ReadOnlySpan[GradientStop]) []GradientStop {
  if stops.Length < 2 { throw ArgumentException("stops must contain at least two stops", "stops") }
  let r = [stops.Length]GradientStop
  for i in 0 ... stops.Length {
    if i > 0 && stops[i].Offset < stops[i - 1].Offset {
      throw ArgumentException("stops must have non-decreasing offsets", "stops")
    }
    r[i] = stops[i]
  }
  return r
}

internal func validateGradientStops(stops []GradientStop) []GradientStop {
  ArgumentNullException.ThrowIfNull(stops, "stops")
  return validateStopsSpan(stops.AsSpan())
}

private func validateGradientStopList(stops IEnumerable[GradientStop]) []GradientStop {
  ArgumentNullException.ThrowIfNull(stops, "stops")
  if stops is IReadOnlyList[GradientStop] list {
    let arr = [list.Count]GradientStop
    for i in 0 ... list.Count { arr[i] = list[i] }
    return validateStopsSpan(arr.AsSpan())
  }
  return validateStopsSpan(Enumerable.ToArray(stops).AsSpan())
}

private func validateGradientAngle(v float64) float64 ->
  !Double.IsFinite(v) || Single.IsInfinity(float32(v)) ? throw ArgumentOutOfRangeException("angle") : v

private func validateGradientRadius(v float64) float64 ->
  !Double.IsFinite(v) || v <= 0.0 || v > 1.0 ? throw ArgumentOutOfRangeException("radius") : v

internal func sameGradient(a Gradient?, b Gradient?) bool {
  if Object.ReferenceEquals(a, b) { return true }
  guard let l = a, let r = b else { return false }
  if !l.sameGeo(r) || l.Stops.Count != r.Stops.Count { return false }
  for i in 0 ... l.Stops.Count { if l.Stops[i] != r.Stops[i] { return false } }
  return true
}

private func hashStops(seed int32, stops []GradientStop) int32 {
  var h = seed
  for s in stops { h = HashCode.Combine(h, s.Offset, s.Color.R, s.Color.G, s.Color.B, s.Color.A) }
  return h
}

internal func computeGradientContentHash(kind int32, a float64, b float64, c float64,
  stops []GradientStop) int32 -> hashStops(HashCode.Combine(kind, a, b, c, stops.Length), stops)

internal func computeGradientContentHash4(kind int32, a float64, b float64, c float64,
  d float64, stops []GradientStop) int32 -> hashStops(HashCode.Combine(kind, a, b, c, d, stops.Length), stops)

internal sealed class GradientTransitionValues(from Gradient, to Gradient) {
  internal let From Gradient = from
  internal let To Gradient = to
  internal let Work Gradient = from.cloneTr()
  internal func Sample(t float64) { Work.sampleTr(From, To, t) }
}

internal func compatibleGradients(l Gradient?, r Gradient?) bool ->
  l != nil && r != nil && l.GetType() == r.GetType() && l.Stops.Count == r.Stops.Count

internal func interpolateGradientStops(from []GradientStop, to []GradientStop,
  work []GradientStop, t float64) {
  let ft = float32(t)
  for i in 0 ... work.Length {
    let a = from[i]
    let b = to[i]
    work[i] = GradientStop(a.Offset + (b.Offset - a.Offset) * t, interpolateStyleColor(a.Color, b.Color, ft))
  }
}

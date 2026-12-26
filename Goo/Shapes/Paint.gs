package Goo

import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.Threading

/// Describes one immutable vector fill or stroke paint (solid color, gradient, or inherited CurrentColor).
public struct Paint : IEquatable[Paint] {
  /// Gets the solid color, or transparent when this paint is a gradient.
  /// For CurrentColor paints, the alpha channel carries the opacity multiplier.
  public prop Color Color { get; }
  /// Gets the gradient, or nil for a solid or currentColor paint.
  public prop Gradient Gradient? { get; }
  /// Gets whether this paint resolves against the element's inherited Color.
  public prop IsCurrentColor bool { get; }

  /// Creates a solid color paint.
  public init(color Color) { Color = color }

  /// Creates a gradient paint.
  public init(gradient Gradient) {
    ArgumentNullException.ThrowIfNull(gradient)
    Color = Color.Transparent
    Gradient = gradient is NoGradient ? nil : gradient
  }

  private init(alpha uint8, currentColor bool) {
    Color = Color(uint8(0), uint8(0), uint8(0), alpha)
    IsCurrentColor = currentColor
  }

  /// Returns a paint with its opacity scaled by the given factor from 0 through 1.
  public func WithOpacity(opacity float64) Paint {
    if Double.IsNaN(opacity) { throw ArgumentOutOfRangeException("opacity") }
    let f = float32(Math.Clamp(opacity, 0.0, 1.0))
    if f >= 1.0F { return this }
    if IsCurrentColor { return Paint(uint8(clamp255(Color.A01 * f)), true) }
    if let g = Gradient { return Paint(scaleGradientOpacity(g, f)) }
    return Paint(Color.WithOpacity(float64(Color.A01 * f)))
  }

  /// Converts a solid color into a paint.
  public func operator implicit(value Color) Paint -> Paint(value)

  /// Converts a gradient into a paint.
  public func operator implicit(value Gradient) Paint -> Paint(value)

  shared {
    private let currentColorPaint Paint = Paint(uint8(255), true)
    /// Gets a paint that draws nothing and removes an inherited fill.
    public prop None Paint { get -> Paint(Color.Transparent) }
    /// Gets a paint that resolves dynamically against the element's inherited Color.
    public prop CurrentColor Paint { get -> currentColorPaint }
  }

  /// Reports whether this paint equals another.
  public func Equals(other Paint) bool ->
    Color == other.Color && Object.Equals(Gradient, other.Gradient)
      && IsCurrentColor == other.IsCurrentColor

  /// Reports whether this paint equals another object.
  public override func Equals(obj object?) bool -> obj is Paint other && Equals(other)

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Color, Gradient, IsCurrentColor)
}

/// Reports whether two paints are equal.
public func (left Paint) operator == (right Paint) bool -> left.Equals(right)

/// Reports whether two paints differ.
public func (left Paint) operator != (right Paint) bool -> !left.Equals(right)

internal sealed class CachedDashStrokeWords {
  internal let Revision uint64
  internal let Total float32
  internal let Words []uint32

  internal init(p DashPattern) {
    Revision = p.Revision
    Words = [p.Intervals.Count]uint32
    var total = 0.0F
    for i in 0 ... Words.Length {
      let v = float32(p.Intervals[i])
      Words[i] = uint32(BitConverter.SingleToInt32Bits(v))
      total += v
    }
    Total = total
  }
}

internal class DashPattern {
  private let vals []float64
  private var cachedWords CachedDashStrokeWords?

  internal prop Intervals IReadOnlyList[float64] { get; }
  internal prop Offset float64 { get; private set }
  internal prop Revision uint64 { get; private set }
  internal prop TransitionOwned bool { get; init }

  internal func ResolveStrokeWords() CachedDashStrokeWords {
    if let cur = Volatile.Read(in cachedWords) && cur.Revision == Revision { return cur }
    let created = CachedDashStrokeWords(this)
    Volatile.Write(ref cachedWords, created)
    return created
  }

  internal init(intervals []float64, offset float64 = 0.0) {
    if !Double.IsFinite(offset) { throw ArgumentOutOfRangeException("offset") }
    if intervals.Length == 0 || sumDashes(intervals, "intervals") <= 0.0 { vals = []float64{} }
    else {
      let odd = (intervals.Length & 1) != 0
      vals = [odd ? intervals.Length * 2 : intervals.Length]float64
      for i in 0 ... intervals.Length {
        vals[i] = intervals[i]
        if odd { vals[i + intervals.Length] = intervals[i] }
      }
    }
    Intervals = ReadOnlyCollection[float64](vals)
    Offset = offset
  }

  internal init(source DashPattern, offset float64) {
    vals = source.vals.AsSpan().ToArray()
    Intervals = ReadOnlyCollection[float64](vals)
    Offset = offset
    TransitionOwned = true
  }

  internal func SampleFrom(from DashPattern, to DashPattern, t float64) {
    for i in 0 ... vals.Length {
      vals[i] = t >= 1.0 ? to.vals[i] : from.vals[i] + (to.vals[i] - from.vals[i]) * t
    }
    Revision++
  }

  internal func SetOffset(next float64) {
    if !motionFiniteFloat32(next) { throw ArgumentOutOfRangeException("offset") }
    if Offset != next {
      Offset = next
      Revision++
    }
  }

  shared {
    internal func Normalize(dashes IReadOnlyList[float64]?, offset float64) DashPattern? {
      if !Double.IsFinite(offset) { throw ArgumentOutOfRangeException("offset") }
      guard let src = dashes && src.Count > 0 else { return nil }
      let arr = [src.Count]float64
      for i in 0 ... src.Count { arr[i] = src[i] }
      return sumDashes(arr, "dashes") <= 0.0 ? nil : DashPattern(arr, offset)
    }

    private func sumDashes(arr []float64, name string) float64 {
      var sum = 0.0
      for v in arr {
        if !Double.IsFinite(v) || v < 0.0 { throw ArgumentOutOfRangeException(name) }
        sum += v
      }
      return sum
    }
  }
}

internal sealed class DashTransitionValues(from DashPattern, to DashPattern) {
  internal let From DashPattern = from
  internal let To DashPattern = to
  internal let Work DashPattern = DashPattern(from, from.Offset)
  internal func Sample(t float64) -> Work.SampleFrom(from, to, t)
}

internal func sameDashIntervals(left DashPattern?, right DashPattern?) bool {
  if Object.ReferenceEquals(left, right) { return true }
  if (left?.Intervals.Count ?? 0) != (right?.Intervals.Count ?? 0) { return false }
  guard let a = left, let b = right else { return true }
  for i in 0 ... a.Intervals.Count { if a.Intervals[i] != b.Intervals[i] { return false } }
  return true
}

/// Describes one immutable vector stroke.
public struct Stroke : IEquatable[Stroke] {
  private let dashes DashPattern?

  /// Gets the stroke paint.
  public prop Paint Paint { get; }
  /// Gets the non-negative stroke width in logical pixels, whatever units the path uses.
  public prop Width float64 { get; }
  /// Gets the line cap style.
  public prop Cap StrokeCap { get; }
  /// Gets the line join style.
  public prop Join StrokeJoin { get; }
  /// Gets the miter limit.
  public prop MiterLimit float64 { get; }
  /// Gets the stroke scaling behavior.
  public prop VectorEffect VectorEffect { get; }
  /// Gets the normalized dash interval lengths in logical pixels, or nil for a solid stroke.
  public prop Dashes IReadOnlyList[float64]? { get -> dashes?.Intervals }
  /// Gets the dash pattern phase offset in logical pixels.
  public prop DashOffset float64 { get -> dashes?.Offset ?? 0.0 }

  internal prop InternalDashes DashPattern? { get -> dashes }

  /// Creates an immutable solid or dashed stroke.
  /// @exception ArgumentException Thrown when paint is a gradient.
  public init(
    paint Paint, width float64 = 1.0, cap StrokeCap = StrokeCap.Butt,
    join StrokeJoin = StrokeJoin.Miter, miterLimit float64 = 4.0,
    vectorEffect VectorEffect = VectorEffect.None,
    dashes IReadOnlyList[float64]? = nil, dashOffset float64 = 0.0
  ) {
    if paint.Gradient != nil { throw ArgumentException("A stroke cannot have a gradient.", "paint") }
    if !Double.IsFinite(width) || width < 0.0 { throw ArgumentOutOfRangeException("width") }
    if !Enum.IsDefined(cap) { throw ArgumentOutOfRangeException("cap") }
    if !Enum.IsDefined(join) { throw ArgumentOutOfRangeException("join") }
    if !Double.IsFinite(miterLimit) || miterLimit < 0.0 { throw ArgumentOutOfRangeException("miterLimit") }
    if !Enum.IsDefined(vectorEffect) { throw ArgumentOutOfRangeException("vectorEffect") }
    Paint = paint
    Width = width
    Cap = cap
    Join = join
    MiterLimit = miterLimit
    VectorEffect = vectorEffect
    this.dashes = DashPattern.Normalize(dashes, dashOffset)
  }

  /// Reports whether another stroke has equal paint, geometry, and dash settings.
  public func Equals(other Stroke) bool ->
    Paint.Equals(other.Paint) && Width == other.Width && Cap == other.Cap && Join == other.Join
      && MiterLimit == other.MiterLimit && VectorEffect == other.VectorEffect
      && sameDashIntervals(dashes, other.dashes) && DashOffset == other.DashOffset

  /// Reports whether an object is an equal stroke.
  public override func Equals(obj object?) bool -> obj is Stroke other && Equals(other)

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(Paint, Width, int32(Cap), int32(Join), MiterLimit, int32(VectorEffect), dashes)

  shared {
    /// Gets a stroke that draws nothing and removes an inherited stroke.
    public prop None Stroke { get -> Stroke(Paint.None, 0.0) }

    /// Creates a solid stroke.
    public func Solid(
      paint Paint, width float64 = 1.0, cap StrokeCap = StrokeCap.Butt,
      join StrokeJoin = StrokeJoin.Miter, miterLimit float64 = 4.0,
      vectorEffect VectorEffect = VectorEffect.None
    ) Stroke -> Stroke(paint, width, cap, join, miterLimit, vectorEffect, nil, 0.0)

    /// Creates a dashed stroke.
    public func Dashed(
      paint Paint, width float64, dashes IReadOnlyList[float64],
      offset float64 = 0.0, cap StrokeCap = StrokeCap.Butt,
      join StrokeJoin = StrokeJoin.Miter, miterLimit float64 = 4.0,
      vectorEffect VectorEffect = VectorEffect.None
    ) Stroke -> Stroke(paint, width, cap, join, miterLimit, vectorEffect, dashes, offset)
  }
}

/// Reports whether two strokes are equal.
public func (left Stroke) operator == (right Stroke) bool -> left.Equals(right)

/// Reports whether two strokes differ.
public func (left Stroke) operator != (right Stroke) bool -> !left.Equals(right)

internal func compatibleDashIntervals(a DashPattern?, b DashPattern?) bool ->
  a != nil && b != nil && a.Intervals.Count > 0 && a.Intervals.Count == b.Intervals.Count

private func scaleGradientOpacity(s Gradient, factor float32) Gradient {
  let (src, scaled) = (s.Stops, [s.Stops.Count]GradientStop)
  for i in 0 ... src.Count {
    scaled[i] = GradientStop(src[i].Offset, src[i].Color.WithOpacity(float64(src[i].Color.A01 * factor)))
  }
  return switch s {
    case lin is LinearGradient: LinearGradient(lin.Angle, scaled)
    case rad is RadialGradient: RadialGradient(rad.CenterX, rad.CenterY, rad.Radius, scaled)
    case vl is VectorLinearGradient:
      VectorLinearGradient(vl.X0, vl.Y0, vl.X1, vl.Y1, scaled, vl.CurrentColorStops)
    case vr is VectorRadialGradient:
      VectorRadialGradient(vr.CenterX, vr.CenterY, vr.RadiusX, vr.RadiusY, scaled, vr.CurrentColorStops)
    case _: throw NotSupportedException("Unsupported gradient type: " + s.GetType().Name)
  }
}

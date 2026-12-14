package Goo

import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.Threading

/// Describes one immutable vector fill or stroke paint (solid color, gradient, or inherited CurrentColor).
public struct Paint : IEquatable[Paint] {
  private let color Color
  private let gradient Gradient?
  private let isCurrentColor bool

  /// Gets the solid color, or transparent when this paint is a gradient.
  /// For CurrentColor paints, the alpha channel carries the opacity multiplier.
  public prop Color Color { get -> color }
  /// Gets the gradient, or nil for a solid or currentColor paint.
  public prop Gradient Gradient? { get -> gradient }
  /// Gets whether this paint resolves against the element's inherited Color.
  public prop IsCurrentColor bool { get -> isCurrentColor }

  /// Creates a solid color paint.
  public init(color Color) {
    this.color = color
    gradient = nil
    isCurrentColor = false
  }

  /// Creates a gradient paint.
  public init(gradient Gradient) {
    if Object.ReferenceEquals(gradient, nil) { throw ArgumentNullException("gradient") }
    color = Color.Transparent
    this.gradient = gradient
    isCurrentColor = false
  }

  private init(alpha uint8, currentColor bool) {
    color = Color(uint8(0), uint8(0), uint8(0), alpha)
    gradient = nil
    isCurrentColor = currentColor
  }

  /// Returns a paint with its opacity scaled by the given factor from 0 through 1.
  public func WithOpacity(opacity float64) Paint {
    if Double.IsNaN(opacity) { throw ArgumentOutOfRangeException("opacity") }
    let factor = if opacity <= 0.0 { 0.0F } else if opacity >= 1.0 { 1.0F } else { float32(opacity) }
    if factor >= 1.0F { return this }
    if isCurrentColor {
      return Paint(uint8(clamp255(color.A01 * factor)), true)
    }
    if let grad = gradient {
      return Paint(scaleGradientOpacity(grad, factor))
    }
    return Paint(color.WithOpacity(float64(color.A01 * factor)))
  }

  /// Converts a solid color into a paint.
  public func operator implicit(value Color) Paint -> Paint(value)

  /// Converts a gradient into a paint.
  public func operator implicit(value Gradient) Paint -> Paint(value)

  shared {
    private let currentColorPaint Paint = Paint(uint8(255), true)

    /// Gets a paint that resolves dynamically against the element's inherited Color.
    public prop CurrentColor Paint { get -> currentColorPaint }
  }

  /// Reports whether this paint equals another.
  public func Equals(other Paint) bool ->
    color == other.color && Object.Equals(gradient, other.gradient) && isCurrentColor == other.isCurrentColor

  /// Reports whether this paint equals another object.
  public override func Equals(obj object?) bool -> if obj is Paint other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(color, gradient, isCurrentColor)
}

/// Reports whether two paints are equal.
public func (left Paint) operator == (right Paint) bool -> left.Equals(right)

/// Reports whether two paints differ.
public func (left Paint) operator != (right Paint) bool -> !left.Equals(right)

internal sealed class CachedDashStrokeWords {
  internal let Revision uint64
  internal let Total float32
  internal let Words []uint32

  internal init(pattern DashPattern) {
    Revision = pattern.Revision
    let count = pattern.Intervals.Count
    let packed = [count]uint32
    var total = 0.0F
    for index in 0 ... count {
      let interval = float32(pattern.Intervals[index])
      packed[index] = uint32(BitConverter.SingleToInt32Bits(interval))
      total += interval
    }
    Total = total
    Words = packed
  }
}

internal class DashPattern {
  private let intervals ReadOnlyCollection[float64]
  private let values []float64
  private var offset float64
  private var revision uint64
  private var transitionOwned bool
  private var cachedStrokeWords CachedDashStrokeWords?

  internal prop Intervals IReadOnlyList[float64] { get -> intervals }
  internal prop RawValues []float64 { get -> values }
  internal prop Offset float64 { get -> offset }
  internal prop Revision uint64 { get -> revision }
  internal prop TransitionOwned bool { get -> transitionOwned init -> transitionOwned = value }
  internal prop Count int32 { get -> values.Length }
  internal prop IsEmpty bool { get -> values.Length == 0 }

  internal func At(index int32) float64 -> values[index]

  internal func ResolveStrokeWords() CachedDashStrokeWords {
    let current = Volatile.Read(in cachedStrokeWords)
    if current != nil && current.Revision == revision { return current }
    let created = CachedDashStrokeWords(this)
    Volatile.Write(ref cachedStrokeWords, created)
    return created
  }

  internal init(intervals []float64, offset float64 = 0.0) {
    if !Double.IsFinite(offset) { throw ArgumentOutOfRangeException("offset") }
    if intervals.Length == 0 {
      values = []float64{}
      this.intervals = ReadOnlyCollection[float64](values)
      this.offset = offset
      return
    }
    var sum = 0.0
    for i in 0 ... intervals.Length {
      let v = intervals[i]
      if !Double.IsFinite(v) || v < 0.0 { throw ArgumentOutOfRangeException("intervals") }
      sum += v
    }
    if sum <= 0.0 {
      values = []float64{}
      this.intervals = ReadOnlyCollection[float64](values)
      this.offset = offset
      return
    }
    let odd = (intervals.Length & 1) != 0
    let count = odd ? intervals.Length * 2 : intervals.Length
    let normalized = [count]float64
    for i in 0 ... intervals.Length {
      normalized[i] = intervals[i]
      if odd { normalized[i + intervals.Length] = intervals[i] }
    }
    values = normalized
    this.intervals = ReadOnlyCollection[float64](normalized)
    this.offset = offset
  }

  internal init(source DashPattern, offset float64) {
    values = [source.values.Length]float64
    Array.Copy(source.values, values, values.Length)
    intervals = ReadOnlyCollection[float64](values)
    this.offset = offset
    transitionOwned = true
  }

  internal func InterpolateIntervals(from DashPattern, to DashPattern, t float64) {
    for i in 0 ... values.Length {
      values[i] = if t >= 1.0 { to.values[i] } else { from.values[i] + (to.values[i] - from.values[i]) * t }
    }
    revision++
  }

  internal func SetOffset(next float64) {
    if !motionFiniteFloat32(next) { throw ArgumentOutOfRangeException("offset") }
    if offset != next {
      offset = next
      revision++
    }
  }

  shared {
    internal func Normalize(dashes IReadOnlyList[float64]?, offset float64) DashPattern? {
      if !Double.IsFinite(offset) { throw ArgumentOutOfRangeException("offset") }
      guard let source = dashes else { return nil }
      if source.Count == 0 { return nil }
      var sum = 0.0
      for i in 0 ... source.Count {
        let v = source[i]
        if !Double.IsFinite(v) || v < 0.0 { throw ArgumentOutOfRangeException("dashes") }
        sum += v
      }
      if sum <= 0.0 { return nil }
      let arr = [source.Count]float64
      for i in 0 ... source.Count { arr[i] = source[i] }
      return DashPattern(arr, offset)
    }
  }
}

internal sealed class DashTransitionValues {
  internal let From DashPattern
  internal let To DashPattern
  internal let Work DashPattern

  internal init(from DashPattern, to DashPattern) {
    From = from
    To = to
    Work = DashPattern(from, from.Offset)
  }

  internal func Sample(t float64) {
    Work.InterpolateIntervals(From, To, t)
  }
}

internal func sameDashIntervals(left DashPattern?, right DashPattern?) bool {
  if Object.ReferenceEquals(left, right) { return true }
  if (left?.Intervals.Count ?? 0) != (right?.Intervals.Count ?? 0) { return false }
  guard let a = left, let b = right else { return true }
  for i in 0 ... a.Intervals.Count {
    if a.Intervals[i] != b.Intervals[i] { return false }
  }
  return true
}

internal func sameDashPattern(left DashPattern?, right DashPattern?) bool ->
  sameDashIntervals(left, right) && (left?.Offset ?? 0.0) == (right?.Offset ?? 0.0)

/// Describes one immutable vector stroke.
public struct Stroke : IEquatable[Stroke] {
  private let paint Paint
  private let width float64
  private let cap StrokeCap
  private let join StrokeJoin
  private let miterLimit float64
  private let vectorEffect VectorEffect
  private let dashes DashPattern?

  /// Gets the stroke paint.
  public prop Paint Paint { get -> paint }
  /// Gets the non-negative stroke width.
  public prop Width float64 { get -> width }
  /// Gets the line cap style.
  public prop Cap StrokeCap { get -> cap }
  /// Gets the line join style.
  public prop Join StrokeJoin { get -> join }
  /// Gets the miter limit.
  public prop MiterLimit float64 { get -> miterLimit }
  /// Gets the stroke scaling behavior.
  public prop VectorEffect VectorEffect { get -> vectorEffect }
  /// Gets the normalized dash interval lengths, or nil for a solid stroke.
  public prop Dashes IReadOnlyList[float64]? { get -> if let d = dashes { d.Intervals } else { nil } }
  /// Gets the dash pattern phase offset.
  public prop DashOffset float64 { get -> dashes?.Offset ?? 0.0 }

  internal prop InternalDashes DashPattern? { get -> dashes }

  /// Creates an immutable solid or dashed stroke.
  public init(paint Paint, width float64 = 1.0, cap StrokeCap = StrokeCap.Butt,
    join StrokeJoin = StrokeJoin.Miter, miterLimit float64 = 4.0,
    vectorEffect VectorEffect = VectorEffect.None,
    dashes IReadOnlyList[float64]? = nil, dashOffset float64 = 0.0) {
    if !Double.IsFinite(width) || width < 0.0 { throw ArgumentOutOfRangeException("width") }
    if !Enum.IsDefined(cap) { throw ArgumentOutOfRangeException("cap") }
    if !Enum.IsDefined(join) { throw ArgumentOutOfRangeException("join") }
    if !Double.IsFinite(miterLimit) || miterLimit < 0.0 { throw ArgumentOutOfRangeException("miterLimit") }
    if !Enum.IsDefined(vectorEffect) { throw ArgumentOutOfRangeException("vectorEffect") }
    this.paint = paint
    this.width = width
    this.cap = cap
    this.join = join
    this.miterLimit = miterLimit
    this.vectorEffect = vectorEffect
    this.dashes = DashPattern.Normalize(dashes, dashOffset)
  }

  /// Reports whether another stroke has equal paint, geometry, and dash settings.
  public func Equals(other Stroke) bool ->
    paint.Equals(other.paint)
      && width == other.width
      && cap == other.cap
      && join == other.join
      && miterLimit == other.miterLimit
      && vectorEffect == other.vectorEffect
      && sameDashPattern(dashes, other.dashes)

  /// Reports whether an object is an equal stroke.
  public override func Equals(obj object?) bool -> if obj is Stroke other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(paint, width, int32(cap), int32(join), miterLimit, int32(vectorEffect), dashes)

  shared {
    /// Creates a solid stroke.
    public func Solid(paint Paint, width float64 = 1.0, cap StrokeCap = StrokeCap.Butt,
      join StrokeJoin = StrokeJoin.Miter, miterLimit float64 = 4.0,
      vectorEffect VectorEffect = VectorEffect.None) Stroke ->
      Stroke(paint, width, cap, join, miterLimit, vectorEffect, nil, 0.0)

    /// Creates a dashed stroke.
    public func Dashed(paint Paint, width float64, dashes IReadOnlyList[float64],
      offset float64 = 0.0, cap StrokeCap = StrokeCap.Butt,
      join StrokeJoin = StrokeJoin.Miter, miterLimit float64 = 4.0,
      vectorEffect VectorEffect = VectorEffect.None) Stroke ->
      Stroke(paint, width, cap, join, miterLimit, vectorEffect, dashes, offset)
  }
}

/// Reports whether two strokes are equal.
public func (left Stroke) operator == (right Stroke) bool -> left.Equals(right)

/// Reports whether two strokes differ.
public func (left Stroke) operator != (right Stroke) bool -> !left.Equals(right)

internal func compatibleDashIntervals(a DashPattern?, b DashPattern?) bool ->
  a != nil && b != nil && a.Intervals.Count > 0 && a.Intervals.Count == b.Intervals.Count

private func scaleGradientOpacity(source Gradient, factor float32) Gradient {
  let srcStops = source.Stops
  let scaled = [srcStops.Count]GradientStop
  for i in 0 ... srcStops.Count {
    let s = srcStops[i]
    scaled[i] = GradientStop(s.Offset, s.Color.WithOpacity(float64(s.Color.A01 * factor)))
  }
  if let lin = source as LinearGradient { return LinearGradient(lin.Angle, scaled) }
  if let rad = source as RadialGradient { return RadialGradient(rad.CenterX, rad.CenterY, rad.Radius, scaled) }
  if let vlin = source as VectorLinearGradient {
    return VectorLinearGradient(vlin.X0, vlin.Y0, vlin.X1, vlin.Y1, scaled, vlin.CurrentColorStops)
  }
  if let vrad = source as VectorRadialGradient {
    return VectorRadialGradient(vrad.CenterX, vrad.CenterY, vrad.RadiusX, vrad.RadiusY, scaled, vrad.CurrentColorStops)
  }
  throw NotSupportedException("Unsupported gradient type: " + source.GetType().Name)
}

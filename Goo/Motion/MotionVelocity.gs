package Goo

import System
import System.Globalization

/// Specifies initial scalar velocities in converter-coordinate units per second.
/// The default value represents zero uniform velocity.
public struct MotionVelocity : IEquatable[MotionVelocity] {
  private let c0 float64
  private let c1 float64
  private let c2 float64
  private let c3 float64
  private let extra []?float64
  // 0 means uniform (default is uniform 0.0), >0 means component count.
  private let count int32

  private prop isUniform bool { get -> count == 0 }
  /// Gets the number of stored velocity components (1 for uniform velocities).
  public prop Count int32 { get -> count == 0 ? 1 : count }
  /// Gets the uniform velocity value, or the first component for multi-component velocities.
  public prop Value float64 { get -> c0 }

  /// Gets the velocity component at index.
  public prop this[index int32] float64 {
    get {
      if index < 0 || index >= Count { throw ArgumentOutOfRangeException("index") }
      return at(index)
    }
  }

  private func at(i int32) float64 ->
    i == 0 ? c0 : (i == 1 ? c1 : (i == 2 ? c2 : (i == 3 ? c3 : extra!![i - 4])))

  private func dim(i int32) float64 -> isUniform ? c0 : at(i)

  shared {
    private func build(n int32, fn (int32) -> float64, p string) MotionVelocity {
      let get = (i int32) -> i < n ? CoreSubMotionFin(fn(i), p) : 0.0
      var ov []?float64
      if n > 4 {
        let extraBuf = [n - 4]float64
        for i in 0 ... (n - 4) { extraBuf[i] = CoreSubMotionFin(fn(i + 4), p) }
        ov = extraBuf
      }
      return MotionVelocity{ c0: get(0), c1: get(1), c2: get(2), c3: get(3), extra: ov, count: n }
    }

    /// Creates a velocity shared by every converter dimension.
    public func Uniform(value float64) MotionVelocity ->
      MotionVelocity{ c0: CoreSubMotionFin(value, "value"), count: 0 }

    /// Creates velocities ordered by converter dimension (zero heap allocation up to 4 dimensions).
    public func Components(values ... float64) MotionVelocity {
      if values.Length == 0 { throw ArgumentException("components must not be empty", "values") }
      return build(values.Length, (i int32) -> values[i], "values")
    }
  }

  /// Adds another velocity in the same converter-coordinate space.
  public func Add(other MotionVelocity) MotionVelocity {
    if isUniform && other.isUniform { return MotionVelocity.Uniform(c0 + other.c0) }
    if !isUniform && !other.isUniform && count != other.count {
      throw ArgumentException("velocity component counts do not match", "other")
    }
    let self = this
    return build(isUniform ? other.count : count, (i int32) -> self.dim(i) + other.dim(i), "other")
  }

  internal func CopyInto(into []float64) {
    if !isUniform && count != into.Length { throw ArgumentException("velocity count mismatch", "into") }
    for i in 0 ... into.Length { into[i] = dim(i) }
  }

  /// Reports whether another velocity has equal uniformity and component values.
  public func Equals(other MotionVelocity) bool {
    if count != other.count { return false }
    for i in 0 ... Count { if at(i) != other.at(i) { return false } }
    return true
  }

  /// Reports whether an object is an equal velocity.
  public override func Equals(obj object?) bool -> if obj is MotionVelocity o { Equals(o) } else { false }

  /// Computes a hash code from the velocity components.
  public override func GetHashCode() int32 {
    var h = HashCode()
    h.Add(count)
    for i in 0 ... Count { h.Add(at(i)) }
    return h.ToHashCode()
  }

  /// Formats this velocity as a readable string.
  public override func ToString() string {
    if isUniform { return "Uniform(" + c0.ToString("G", CultureInfo.InvariantCulture) + ")" }
    let parts = [count]string
    for i in 0 ... count { parts[i] = at(i).ToString("G", CultureInfo.InvariantCulture) }
    return "Components(" + String.Join(", ", parts) + ")"
  }
}

/// Adds two velocities component-wise.
public func (left MotionVelocity) operator + (right MotionVelocity) MotionVelocity -> left.Add(right)
/// Reports whether two velocities are equal.
public func (left MotionVelocity) operator == (right MotionVelocity) bool -> left.Equals(right)
/// Reports whether two velocities differ.
public func (left MotionVelocity) operator != (right MotionVelocity) bool -> !left.Equals(right)

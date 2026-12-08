package Goo

import System
import System.Globalization
import System.Text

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
      let n = Count
      if index < 0 || index >= n { throw ArgumentOutOfRangeException("index") }
      return componentAt(index)
    }
  }

  private func componentAt(index int32) float64 -> switch index {
    case 0: c0
    case 1: c1
    case 2: c2
    case 3: c3
    case _: extra!![index - 4]
  }

  shared {
    /// Creates a velocity shared by every converter dimension.
    public func Uniform(value float64) MotionVelocity {
      if !motionFinite(value) { throw ArgumentOutOfRangeException("value") }
      return MotionVelocity{ c0: value, count: 0 }
    }

    /// Creates velocities ordered by converter dimension (zero heap allocation up to 4 dimensions).
    public func Components(values ... float64) MotionVelocity {
      if values.Length == 0 { throw ArgumentException("components must not be empty", "values") }
      for var i = 0; i < values.Length; i++ {
        if !motionFinite(values[i]) { throw ArgumentOutOfRangeException("values") }
      }
      if values.Length == 1 {
        return MotionVelocity{ c0: values[0], count: 1 }
      }
      if values.Length == 2 {
        return MotionVelocity{ c0: values[0], c1: values[1], count: 2 }
      }
      if values.Length == 3 {
        return MotionVelocity{ c0: values[0], c1: values[1], c2: values[2], count: 3 }
      }
      if values.Length == 4 {
        return MotionVelocity{ c0: values[0], c1: values[1], c2: values[2], c3: values[3], count: 4 }
      }
      let overflow = [values.Length - 4]float64
      Array.Copy(values, 4, overflow, 0, overflow.Length)
      return MotionVelocity{
        c0: values[0], c1: values[1], c2: values[2], c3: values[3],
        extra: overflow, count: values.Length
      }
    }

    private func fromSum(n int32, at (int32) -> float64) MotionVelocity {
      if n == 1 {
        let v0 = checkedSum(at(0))
        return MotionVelocity{ c0: v0, count: 1 }
      }
      if n == 2 {
        return MotionVelocity{ c0: checkedSum(at(0)), c1: checkedSum(at(1)), count: 2 }
      }
      if n == 3 {
        return MotionVelocity{ c0: checkedSum(at(0)), c1: checkedSum(at(1)), c2: checkedSum(at(2)), count: 3 }
      }
      if n == 4 {
        return MotionVelocity{ c0: checkedSum(at(0)), c1: checkedSum(at(1)), c2: checkedSum(at(2)), c3: checkedSum(at(3)), count: 4 }
      }
      let overflow = [n - 4]float64
      for var i = 4; i < n; i++ { overflow[i - 4] = checkedSum(at(i)) }
      return MotionVelocity{
        c0: checkedSum(at(0)), c1: checkedSum(at(1)), c2: checkedSum(at(2)), c3: checkedSum(at(3)),
        extra: overflow, count: n
      }
    }

    private func checkedSum(value float64) float64 {
      if !motionFinite(value) { throw ArgumentOutOfRangeException("other") }
      return value
    }
  }

  /// Adds another velocity in the same converter-coordinate space.
  public func Add(other MotionVelocity) MotionVelocity {
    if isUniform && other.isUniform {
      return MotionVelocity.Uniform(c0 + other.c0)
    }
    if isUniform {
      let baseVal = c0
      return fromSum(other.count, (i int32) -> baseVal + other.componentAt(i))
    }
    if other.isUniform {
      let addVal = other.c0
      let self = this
      return fromSum(count, (i int32) -> self.componentAt(i) + addVal)
    }
    if count != other.count {
      throw ArgumentException("velocity component counts do not match", "other")
    }
    let self = this
    return fromSum(count, (i int32) -> self.componentAt(i) + other.componentAt(i))
  }

  internal func CopyInto(into []float64) {
    if isUniform {
      for var i = 0; i < into.Length; i++ { into[i] = c0 }
      return
    }
    if count != into.Length {
      throw ArgumentException("velocity component count does not match converter dimensions", "into")
    }
    for var i = 0; i < into.Length; i++ { into[i] = componentAt(i) }
  }

  /// Reports whether another velocity has equal uniformity and component values.
  public func Equals(other MotionVelocity) bool {
    if count != other.count { return false }
    let n = Count
    for var i = 0; i < n; i++ {
      if componentAt(i) != other.componentAt(i) { return false }
    }
    return true
  }

  /// Reports whether an object is an equal velocity.
  public override func Equals(obj object?) bool -> if obj is MotionVelocity other { Equals(other) } else { false }

  /// Computes a hash code from the velocity components.
  public override func GetHashCode() int32 {
    var hash = HashCode()
    hash.Add(count)
    let n = Count
    for var i = 0; i < n; i++ { hash.Add(componentAt(i)) }
    return hash.ToHashCode()
  }

  /// Formats this velocity as a readable string.
  public override func ToString() string {
    if isUniform {
      return "Uniform(" + c0.ToString("G", CultureInfo.InvariantCulture) + ")"
    }
    let sb = StringBuilder("Components(")
    for var i = 0; i < count; i++ {
      if i > 0 { sb.Append(", ") }
      sb.Append(componentAt(i).ToString("G", CultureInfo.InvariantCulture))
    }
    sb.Append(')')
    return sb.ToString()
  }
}

/// Adds two velocities component-wise.
public func (left MotionVelocity) operator + (right MotionVelocity) MotionVelocity -> left.Add(right)

/// Reports whether two velocities are equal.
public func (left MotionVelocity) operator == (right MotionVelocity) bool -> left.Equals(right)

/// Reports whether two velocities differ.
public func (left MotionVelocity) operator != (right MotionVelocity) bool -> !left.Equals(right)

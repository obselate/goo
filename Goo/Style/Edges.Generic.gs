package Goo

import System
import System.Collections.Generic

/// Specifies typed values for the top, right, bottom, and left edges.
/// @typeparam T edge value type
public struct Edges[T] : IEquatable[Edges[T]] {
  private var top T
  private var right T
  private var bottom T
  private var left T
  private var uniformValue T
  private var mask uint8

  /// Sets the top edge independently.
  public prop Top T {
    get -> HasTop ? top : uniformValue
    init {
      top = value
      mask = mask | uint8(1)
    }
  }
  /// Sets the right edge independently.
  public prop Right T {
    get -> HasRight ? right : uniformValue
    init {
      right = value
      mask = mask | uint8(2)
    }
  }
  /// Sets the bottom edge independently.
  public prop Bottom T {
    get -> HasBottom ? bottom : uniformValue
    init {
      bottom = value
      mask = mask | uint8(4)
    }
  }
  /// Sets the left edge independently.
  public prop Left T {
    get -> HasLeft ? left : uniformValue
    init {
      left = value
      mask = mask | uint8(8)
    }
  }

  internal prop HasTop bool { get -> (mask & uint8(1)) != uint8(0) }
  internal prop HasRight bool { get -> (mask & uint8(2)) != uint8(0) }
  internal prop HasBottom bool { get -> (mask & uint8(4)) != uint8(0) }
  internal prop HasLeft bool { get -> (mask & uint8(8)) != uint8(0) }
  internal prop Uniform bool { get -> (mask & uint8(16)) != uint8(0) }
  internal prop UniformValue T { get -> uniformValue }

  internal func WithTop(value T) Edges[T] {
    var copy = this
    copy.top = value
    copy.mask = copy.mask | uint8(1)
    return copy
  }
  internal func WithRight(value T) Edges[T] {
    var copy = this
    copy.right = value
    copy.mask = copy.mask | uint8(2)
    return copy
  }
  internal func WithBottom(value T) Edges[T] {
    var copy = this
    copy.bottom = value
    copy.mask = copy.mask | uint8(4)
    return copy
  }
  internal func WithLeft(value T) Edges[T] {
    var copy = this
    copy.left = value
    copy.mask = copy.mask | uint8(8)
    return copy
  }

  /// Applies one value to every edge.
  /// @param all value for every edge
  public init(all T) {
    uniformValue = all
    mask = uint8(16)
  }

  /// Applies one value vertically and another horizontally.
  /// @param vertical top and bottom value
  /// @param horizontal right and left value
  public init(vertical T, horizontal T) {
    Top = vertical
    Right = horizontal
    Bottom = vertical
    Left = horizontal
  }

  /// Applies top, horizontal, and bottom values.
  /// @param top top value
  /// @param horizontal right and left value
  /// @param bottom bottom value
  public init(top T, horizontal T, bottom T) {
    Top = top
    Right = horizontal
    Bottom = bottom
    Left = horizontal
  }

  /// Applies values in CSS top, right, bottom, left order.
  /// @param top top value
  /// @param right right value
  /// @param bottom bottom value
  /// @param left left value
  public init(top T, right T, bottom T, left T) {
    Top = top
    Right = right
    Bottom = bottom
    Left = left
  }

  /// Reports whether this edge set specifies the same edges and equal values as another.
  /// @param other The edge set to compare with.
  /// @returns True when both specify the same edges with equal values.
  public func Equals(other Edges[T]) bool {
    let cmp = EqualityComparer[T].Default
    let hasT = Uniform || HasTop
    let hasR = Uniform || HasRight
    let hasB = Uniform || HasBottom
    let hasL = Uniform || HasLeft
    if hasT != (other.Uniform || other.HasTop) || hasR != (other.Uniform || other.HasRight)
      || hasB != (other.Uniform || other.HasBottom) || hasL != (other.Uniform || other.HasLeft) {
      return false
    }
    return (!hasT || cmp.Equals(Top, other.Top))
      && (!hasR || cmp.Equals(Right, other.Right))
      && (!hasB || cmp.Equals(Bottom, other.Bottom))
      && (!hasL || cmp.Equals(Left, other.Left))
  }

  /// Reports whether this edge set equals another object.
  /// @param obj The object to compare with.
  /// @returns True when obj is an equal Edges value.
  public override func Equals(obj object?) bool -> if obj is Edges[T] other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  /// @returns The hash code for this edge set.
  public override func GetHashCode() int32 {
    let cmp = EqualityComparer[T].Default
    var h = HashCode()
    let hasT = Uniform || HasTop
    let hasR = Uniform || HasRight
    let hasB = Uniform || HasBottom
    let hasL = Uniform || HasLeft
    let bits = (hasT ? 1 : 0) | (hasR ? 2 : 0) | (hasB ? 4 : 0) | (hasL ? 8 : 0)
    h.Add(bits)
    if hasT { h.Add(Top, cmp) }
    if hasR { h.Add(Right, cmp) }
    if hasB { h.Add(Bottom, cmp) }
    if hasL { h.Add(Left, cmp) }
    return h.ToHashCode()
  }

  shared {
    /// Applies one value to the left and right edges, leaving top and bottom unset.
    /// @param value The horizontal edge value.
    /// @returns An edge set with left and right set.
    public func Horizontal(value T) Edges[T] -> Edges[T]{ Right: value, Left: value }

    /// Applies one value to the top and bottom edges, leaving left and right unset.
    /// @param value The vertical edge value.
    /// @returns An edge set with top and bottom set.
    public func Vertical(value T) Edges[T] -> Edges[T]{ Top: value, Bottom: value }
  }
}

/// Reports whether two edge sets are equal.
/// @param left The first edge set.
/// @param right The second edge set.
/// @returns True when both edge sets are equal.
public func (left Edges[T]) operator == (right Edges[T]) bool -> left.Equals(right)

/// Reports whether two edge sets are not equal.
/// @param left The first edge set.
/// @param right The second edge set.
/// @returns True when the edge sets differ.
public func (left Edges[T]) operator != (right Edges[T]) bool -> !left.Equals(right)

/// Converts a color into a uniform edge value.
/// @param value color for every edge
/// @returns a uniform edge value
public func operator implicit(value Color) Edges[Color] -> Edges[Color](value)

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
  private var mask uint8

  private func setEdge(ref slot T, bit uint8, v T) {
    slot = v
    mask = (mask & ~uint8(16)) | bit
  }

  /// Gets or initializes the top edge independently.
  public prop Top T { get -> top init -> setEdge(ref top, uint8(1), value) }
  /// Gets or initializes the right edge independently.
  public prop Right T { get -> right init -> setEdge(ref right, uint8(2), value) }
  /// Gets or initializes the bottom edge independently.
  public prop Bottom T { get -> bottom init -> setEdge(ref bottom, uint8(4), value) }
  /// Gets or initializes the left edge independently.
  public prop Left T { get -> left init -> setEdge(ref left, uint8(8), value) }

  internal prop HasTop bool { get -> (mask & uint8(1)) != uint8(0) }
  internal prop HasRight bool { get -> (mask & uint8(2)) != uint8(0) }
  internal prop HasBottom bool { get -> (mask & uint8(4)) != uint8(0) }
  internal prop HasLeft bool { get -> (mask & uint8(8)) != uint8(0) }
  internal prop Uniform bool { get -> (mask & uint8(16)) != uint8(0) }
  internal prop UniformValue T { get -> top }

  internal func withEdge(edge int32, v T) Edges[T] {
    var c = this
    if edge == 0 { c.setEdge(ref c.top, uint8(1), v) }
    else if edge == 1 { c.setEdge(ref c.right, uint8(2), v) }
    else if edge == 2 { c.setEdge(ref c.bottom, uint8(4), v) }
    else { c.setEdge(ref c.left, uint8(8), v) }
    return c
  }

  private func setAll(t T, r T, b T, l T, m uint8) {
    top = t
    right = r
    bottom = b
    left = l
    mask = m
  }

  /// Applies one value to every edge.
  /// @param all value for every edge
  public init(all T) { setAll(all, all, all, all, uint8(31)) }
  /// Applies one value vertically and another horizontally.
  /// @param vertical top and bottom value
  /// @param horizontal right and left value
  public init(vertical T, horizontal T) { setAll(vertical, horizontal, vertical, horizontal, uint8(15)) }
  /// Applies top, horizontal, and bottom values.
  /// @param top top value
  /// @param horizontal right and left value
  /// @param bottom bottom value
  public init(top T, horizontal T, bottom T) { setAll(top, horizontal, bottom, horizontal, uint8(15)) }
  /// Applies values in CSS top, right, bottom, left order.
  /// @param top top value
  /// @param right right value
  /// @param bottom bottom value
  /// @param left left value
  public init(top T, right T, bottom T, left T) { setAll(top, right, bottom, left, uint8(15)) }

  /// Deconstructs this edge set into top, right, bottom, and left components.
  public func Deconstruct(out top T, out right T, out bottom T, out left T) {
    top = this.top
    right = this.right
    bottom = this.bottom
    left = this.left
  }

  /// Reports whether this edge set specifies the same edges and equal values as another.
  /// @param other The edge set to compare with.
  /// @returns True when both specify the same edges with equal values.
  public func Equals(other Edges[T]) bool {
    if (mask & uint8(15)) != (other.mask & uint8(15)) { return false }
    let cmp = EqualityComparer[T].Default
    return (!HasTop || cmp.Equals(top, other.top))
      && (!HasRight || cmp.Equals(right, other.right))
      && (!HasBottom || cmp.Equals(bottom, other.bottom))
      && (!HasLeft || cmp.Equals(left, other.left))
  }

  /// Reports whether this edge set equals the specified object.
  /// @param obj The object to compare with.
  /// @returns True when obj is an Edges<T> specifying the same edges with equal values.
  public override func Equals(obj object?) bool ->
    if obj is Edges[T] other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  /// @returns The hash code for this edge set.
  public override func GetHashCode() int32 {
    let cmp = EqualityComparer[T].Default
    var h = HashCode()
    h.Add(int32(mask & uint8(15)))
    if HasTop { h.Add(top, cmp) }
    if HasRight { h.Add(right, cmp) }
    if HasBottom { h.Add(bottom, cmp) }
    if HasLeft { h.Add(left, cmp) }
    return h.ToHashCode()
  }

  /// Formats this edge set as a string.
  public override func ToString() string ->
    "Edges(" + (top?.ToString() ?? "") + ", " + (right?.ToString() ?? "") + ", "
      + (bottom?.ToString() ?? "") + ", " + (left?.ToString() ?? "") + ")"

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
public func (left Edges[T]) operator == (right Edges[T]) bool -> left.Equals(right)
/// Reports whether two edge sets are not equal.
public func (left Edges[T]) operator != (right Edges[T]) bool -> !left.Equals(right)
/// Converts a color into a uniform edge value.
public func operator implicit(value Color) Edges[Color] -> Edges[Color](value)

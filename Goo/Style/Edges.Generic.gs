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

  /// Gets or initializes the top edge independently.
  public prop Top T {
    get -> top
    init {
      top = value
      mask = (mask & ~uint8(16)) | uint8(1)
    }
  }
  /// Gets or initializes the right edge independently.
  public prop Right T {
    get -> right
    init {
      right = value
      mask = (mask & ~uint8(16)) | uint8(2)
    }
  }
  /// Gets or initializes the bottom edge independently.
  public prop Bottom T {
    get -> bottom
    init {
      bottom = value
      mask = (mask & ~uint8(16)) | uint8(4)
    }
  }
  /// Gets or initializes the left edge independently.
  public prop Left T {
    get -> left
    init {
      left = value
      mask = (mask & ~uint8(16)) | uint8(8)
    }
  }

  internal prop HasTop bool { get -> (mask & uint8(1)) != uint8(0) }
  internal prop HasRight bool { get -> (mask & uint8(2)) != uint8(0) }
  internal prop HasBottom bool { get -> (mask & uint8(4)) != uint8(0) }
  internal prop HasLeft bool { get -> (mask & uint8(8)) != uint8(0) }
  internal prop Uniform bool { get -> (mask & uint8(16)) != uint8(0) }
  internal prop UniformValue T { get -> top }

  internal func WithTop(value T) Edges[T] {
    var copy = this
    copy.top = value
    copy.mask = (copy.mask & ~uint8(16)) | uint8(1)
    return copy
  }
  internal func WithRight(value T) Edges[T] {
    var copy = this
    copy.right = value
    copy.mask = (copy.mask & ~uint8(16)) | uint8(2)
    return copy
  }
  internal func WithBottom(value T) Edges[T] {
    var copy = this
    copy.bottom = value
    copy.mask = (copy.mask & ~uint8(16)) | uint8(4)
    return copy
  }
  internal func WithLeft(value T) Edges[T] {
    var copy = this
    copy.left = value
    copy.mask = (copy.mask & ~uint8(16)) | uint8(8)
    return copy
  }

  /// Applies one value to every edge.
  /// @param all value for every edge
  public init(all T) {
    top = all
    right = all
    bottom = all
    left = all
    mask = uint8(31)
  }

  /// Applies one value vertically and another horizontally.
  /// @param vertical top and bottom value
  /// @param horizontal right and left value
  public init(vertical T, horizontal T) {
    top = vertical
    right = horizontal
    bottom = vertical
    left = horizontal
    mask = uint8(15)
  }

  /// Applies top, horizontal, and bottom values.
  /// @param top top value
  /// @param horizontal right and left value
  /// @param bottom bottom value
  public init(top T, horizontal T, bottom T) {
    this.top = top
    right = horizontal
    this.bottom = bottom
    left = horizontal
    mask = uint8(15)
  }

  /// Applies values in CSS top, right, bottom, left order.
  /// @param top top value
  /// @param right right value
  /// @param bottom bottom value
  /// @param left left value
  public init(top T, right T, bottom T, left T) {
    this.top = top
    this.right = right
    this.bottom = bottom
    this.left = left
    mask = uint8(15)
  }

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
    let cmp = EqualityComparer[T].Default
    let hasT = HasTop
    let hasR = HasRight
    let hasB = HasBottom
    let hasL = HasLeft
    if hasT != other.HasTop || hasR != other.HasRight || hasB != other.HasBottom || hasL != other.HasLeft {
      return false
    }
    return (!hasT || cmp.Equals(top, other.top))
      && (!hasR || cmp.Equals(right, other.right))
      && (!hasB || cmp.Equals(bottom, other.bottom))
      && (!hasL || cmp.Equals(left, other.left))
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
    let bits = int32(mask & uint8(15))
    h.Add(bits)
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

package Goo

import System

/// Specifies CSS-style top, right, bottom, and left lengths.
/// One value applies to all edges. Two values mean vertical and horizontal.
/// Three values mean top, horizontal, and bottom.
public struct Edges : IEquatable[Edges] {
  private var inner Edges[Length]

  /// Sets the top edge independently.
  public prop Top Length { get -> inner.Top; init -> inner = inner.WithTop(value) }
  /// Sets the right edge independently.
  public prop Right Length { get -> inner.Right; init -> inner = inner.WithRight(value) }
  /// Sets the bottom edge independently.
  public prop Bottom Length { get -> inner.Bottom; init -> inner = inner.WithBottom(value) }
  /// Sets the left edge independently.
  public prop Left Length { get -> inner.Left; init -> inner = inner.WithLeft(value) }

  internal prop HasTop bool { get -> inner.HasTop }
  internal prop HasRight bool { get -> inner.HasRight }
  internal prop HasBottom bool { get -> inner.HasBottom }
  internal prop HasLeft bool { get -> inner.HasLeft }
  internal prop Uniform bool { get -> inner.Uniform }
  internal prop UniformValue Length { get -> inner.UniformValue }

  private init(backing Edges[Length]) { inner = backing }

  /// Applies one length to every edge.
  /// @param all length for every edge
  public init(all Length) { inner = Edges[Length](all) }

  /// Applies one length vertically and another horizontally.
  /// @param vertical top and bottom length
  /// @param horizontal right and left length
  public init(vertical Length, horizontal Length) { inner = Edges[Length](vertical, horizontal) }

  /// Applies top, horizontal, and bottom lengths.
  /// @param top top length
  /// @param horizontal right and left length
  /// @param bottom bottom length
  public init(top Length, horizontal Length, bottom Length) { inner = Edges[Length](top, horizontal, bottom) }

  /// Applies top, right, bottom, and left lengths in CSS order.
  /// @param top top length
  /// @param right right length
  /// @param bottom bottom length
  /// @param left left length
  public init(top Length, right Length, bottom Length, left Length) { inner = Edges[Length](top, right, bottom, left) }

  /// Reports whether this edge set specifies the same edges and equal lengths as another.
  /// @param other The edge set to compare with.
  /// @returns True when both specify the same edges with equal lengths.
  public func Equals(other Edges) bool -> inner.Equals(other.inner)

  /// Reports whether this edge set equals another object.
  /// @param obj The object to compare with.
  /// @returns True when obj is an equal Edges value.
  public override func Equals(obj object?) bool -> if obj is Edges other { inner.Equals(other.inner) } else { false }

  /// Returns a hash code consistent with value equality.
  /// @returns The hash code for this edge set.
  public override func GetHashCode() int32 -> inner.GetHashCode()

  shared {
    /// Applies one length to the left and right edges, leaving top and bottom unset.
    /// @param value The horizontal edge length.
    /// @returns An edge set with left and right set.
    public func Horizontal(value Length) Edges -> Edges(Edges[Length].Horizontal(value))

    /// Applies one length to the top and bottom edges, leaving left and right unset.
    /// @param value The vertical edge length.
    /// @returns An edge set with top and bottom set.
    public func Vertical(value Length) Edges -> Edges(Edges[Length].Vertical(value))
  }
}

/// Reports whether two edge sets are equal.
/// @param left The first edge set.
/// @param right The second edge set.
/// @returns True when both edge sets are equal.
public func(left Edges) operator == (right Edges) bool -> left.Equals(right)

/// Reports whether two edge sets are not equal.
/// @param left The first edge set.
/// @param right The second edge set.
/// @returns True when the edge sets differ.
public func(left Edges) operator != (right Edges) bool -> !left.Equals(right)

/// Converts a length into a uniform edge value.
/// @param value length for every edge
/// @returns a uniform edge value
public func operator implicit(value Length) Edges -> Edges(value)

/// Converts integer pixels into a uniform edge value.
/// @param value pixel length for every edge
/// @returns a uniform edge value
public func operator implicit(value int32) Edges -> Edges(Length{Unit: LengthUnit.Px, Value: float32(value)})

/// Converts pixel values into a uniform edge value.
/// @param value pixel length for every edge
/// @returns a uniform edge value
public func operator implicit(value float64) Edges -> Edges(Length{Unit: LengthUnit.Px, Value: float32(value)})

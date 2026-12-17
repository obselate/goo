package Goo

import System

/// Specifies CSS-style top, right, bottom, and left lengths.
/// One value applies to all edges. Two values mean vertical and horizontal.
/// Three values mean top, horizontal, and bottom.
public struct Edges : IEquatable[Edges] {
  private var inner Edges[Length]

  /// Gets or initializes the top edge independently.
  public prop Top Length { get -> inner.Top; init -> inner = inner.WithTop(value) }
  /// Gets or initializes the right edge independently.
  public prop Right Length { get -> inner.Right; init -> inner = inner.WithRight(value) }
  /// Gets or initializes the bottom edge independently.
  public prop Bottom Length { get -> inner.Bottom; init -> inner = inner.WithBottom(value) }
  /// Gets or initializes the left edge independently.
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

  /// Applies one pixel length to every edge.
  /// @param all pixel length for every edge
  public init(all float64) { inner = Edges[Length](Length.Px(all)) }

  /// Applies one length vertically and another horizontally.
  /// @param vertical top and bottom length
  /// @param horizontal right and left length
  public init(vertical Length, horizontal Length) { inner = Edges[Length](vertical, horizontal) }

  /// Applies one pixel length vertically and another horizontally.
  /// @param vertical top and bottom pixel length
  /// @param horizontal right and left pixel length
  public init(vertical float64, horizontal float64) { inner = Edges[Length](Length.Px(vertical), Length.Px(horizontal)) }

  /// Applies top, horizontal, and bottom lengths.
  /// @param top top length
  /// @param horizontal right and left length
  /// @param bottom bottom length
  public init(top Length, horizontal Length, bottom Length) { inner = Edges[Length](top, horizontal, bottom) }

  /// Applies top, horizontal, and bottom pixel lengths.
  /// @param top top pixel length
  /// @param horizontal right and left pixel length
  /// @param bottom bottom pixel length
  public init(top float64, horizontal float64, bottom float64) {
    inner = Edges[Length](Length.Px(top), Length.Px(horizontal), Length.Px(bottom))
  }

  /// Applies top, right, bottom, and left lengths in CSS order.
  /// @param top top length
  /// @param right right length
  /// @param bottom bottom length
  /// @param left left length
  public init(top Length, right Length, bottom Length, left Length) { inner = Edges[Length](top, right, bottom, left) }

  /// Applies top, right, bottom, and left pixel lengths in CSS order.
  /// @param top top pixel length
  /// @param right right pixel length
  /// @param bottom bottom pixel length
  /// @param left left pixel length
  public init(top float64, right float64, bottom float64, left float64) {
    inner = Edges[Length](Length.Px(top), Length.Px(right), Length.Px(bottom), Length.Px(left))
  }

  /// Deconstructs this edge set into top, right, bottom, and left lengths.
  public func Deconstruct(out top Length, out right Length, out bottom Length, out left Length) {
    inner.Deconstruct(out top, out right, out bottom, out left)
  }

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

  /// Formats this edge set as a string.
  public override func ToString() string -> inner.ToString()

  /// Converts a length into a uniform edge value.
  public func operator implicit(value Length) Edges -> Edges(value)

  /// Converts integer pixels into a uniform edge value.
  public func operator implicit(value int32) Edges -> Edges(Length{Unit: LengthUnit.Px, Value: float32(value)})

  /// Converts pixel values into a uniform edge value.
  public func operator implicit(value float64) Edges -> Edges(Length{Unit: LengthUnit.Px, Value: float32(value)})

  shared {
    /// Applies one length to the left and right edges, leaving top and bottom unset.
    /// @param value The horizontal edge length.
    /// @returns An edge set with left and right set.
    public func Horizontal(value Length) Edges -> Edges(Edges[Length].Horizontal(value))

    /// Applies one pixel length to the left and right edges, leaving top and bottom unset.
    /// @param value The horizontal edge length in pixels.
    /// @returns An edge set with left and right set.
    public func Horizontal(value float64) Edges -> Edges(Edges[Length].Horizontal(Length.Px(value)))

    /// Applies one length to the top and bottom edges, leaving left and right unset.
    /// @param value The vertical edge length.
    /// @returns An edge set with top and bottom set.
    public func Vertical(value Length) Edges -> Edges(Edges[Length].Vertical(value))

    /// Applies one pixel length to the top and bottom edges, leaving left and right unset.
    /// @param value The vertical edge length in pixels.
    /// @returns An edge set with top and bottom set.
    public func Vertical(value float64) Edges -> Edges(Edges[Length].Vertical(Length.Px(value)))

    /// Sets only the specified edges, leaving omitted edges unset.
    /// @param top Optional top length.
    /// @param right Optional right length.
    /// @param bottom Optional bottom length.
    /// @param left Optional left length.
    /// @returns An edge set containing only the specified edges.
    public func Only(top Length? = nil, right Length? = nil, bottom Length? = nil, left Length? = nil) Edges {
      var result = Edges[Length]{}
      if let t = top { result = result.WithTop(t) }
      if let r = right { result = result.WithRight(r) }
      if let b = bottom { result = result.WithBottom(b) }
      if let l = left { result = result.WithLeft(l) }
      return Edges(result)
    }
  }
}

/// Reports whether two edge sets are equal.
public func (left Edges) operator == (right Edges) bool -> left.Equals(right)

/// Reports whether two edge sets are not equal.
public func (left Edges) operator != (right Edges) bool -> !left.Equals(right)

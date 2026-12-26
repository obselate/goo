package Goo

import System

/// Describes a logical Width and Height, with positive infinity on unbounded axes.
public data struct LayoutSize(Width float64, Height float64)

/// Selects how a custom layout constrains a child along one axis.
public enum LayoutMeasureMode {
  /// Allows the child to take its unconstrained natural size.
  Unbounded;
  /// Limits a child without its own size to the specified size. A Width, a Height or a minimum of the child can be bigger.
  AtMost;
  /// Forces the child to exactly the specified size.
  Exactly;
  /// Measures the child's minimum intrinsic content size.
  MinContent
}

/// Specifies a single-axis measurement constraint for LayoutContext.MeasureChild.
public struct LayoutConstraint : IEquatable[LayoutConstraint] {
  private let mode LayoutMeasureMode
  private let size float64

  private init(mode LayoutMeasureMode, size float64) {
    this.mode = mode
    this.size = size
  }

  /// Gets the constraint mode.
  public prop Mode LayoutMeasureMode { get -> mode }
  /// Gets the constraint size in layout units when Mode is AtMost or Exactly.
  public prop Size float64 { get -> size }

  /// Reports whether this constraint equals another.
  public func Equals(other LayoutConstraint) bool -> mode == other.mode && size.Equals(other.size)

  /// Reports whether this constraint equals another object.
  public override func Equals(obj object?) bool ->
    if obj is LayoutConstraint other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(mode), size)

  shared {
    /// Returns an unconstrained measurement constraint.
    public prop Unbounded LayoutConstraint {
      get -> LayoutConstraint(LayoutMeasureMode.Unbounded, Double.PositiveInfinity)
    }
    /// Returns a minimum-content intrinsic measurement constraint.
    public prop MinContent LayoutConstraint { get -> LayoutConstraint(LayoutMeasureMode.MinContent, 0.0) }

    private func makeFinite(mode LayoutMeasureMode, size float64) LayoutConstraint {
      if !Double.IsFinite(size) || size < 0.0 || size > float64(Single.MaxValue) {
        throw ArgumentOutOfRangeException("size")
      }
      return LayoutConstraint(mode, size)
    }

    /// Returns a constraint that caps the child to at most the given finite, nonnegative size.
    /// @param size Maximum size in layout units, or positive infinity for Unbounded.
    /// @returns A LayoutConstraint for the axis.
    public func AtMost(size float64) LayoutConstraint ->
      Double.IsPositiveInfinity(size) ? Unbounded : makeFinite(LayoutMeasureMode.AtMost, size)

    /// Returns a constraint that forces the child to the exact finite, nonnegative size.
    /// @param size Exact size in layout units.
    /// @returns A LayoutConstraint for the axis.
    public func Exactly(size float64) LayoutConstraint -> makeFinite(LayoutMeasureMode.Exactly, size)
  }
}

/// Reports whether two layout constraints are equal.
public func (left LayoutConstraint) operator == (right LayoutConstraint) bool -> left.Equals(right)

/// Reports whether two layout constraints differ.
public func (left LayoutConstraint) operator != (right LayoutConstraint) bool -> !left.Equals(right)

/// Measures and arranges the non-Portal children of a Container. Implementations must be immutable and must not mutate UI state during layout.
public interface LayoutAlgorithm {
  /// Returns the desired content size under the available constraints, excluding the container's padding and border.
  /// @param context The retained children available only during this callback.
  /// @param available The maximum content size, with positive infinity on an unbounded axis.
  /// @returns A finite, nonnegative desired content size, clamped by the parent constraints.
  func Measure(context LayoutContext, available LayoutSize) LayoutSize;
  /// Places every child of the flow in the final content area. Indices follow Container.Children order without Portals and absolutely positioned children.
  /// @param context The retained children available only during this callback.
  /// @param finalSize The finite content size after the surrounding layout resolves the container. On an axis that scrolls, it is at least the size that Measure returns.
  func Arrange(context LayoutContext, finalSize LayoutSize);
}

/// Selects how a child aligns within its allocated layout slot on one axis.
public enum LayoutAlign {
  /// Stretches the child to fill the available slot dimension.
  /// A child with a Width, Height, maximum or bigger minimum keeps that size at the start edge of the slot.
  /// With an AspectRatio, the child fills one axis and the ratio gives the other.
  Stretch;
  /// Aligns the child to the start edge of the slot (mirrored horizontally in right-to-left layouts).
  Start;
  /// Centers the child within the slot.
  Center;
  /// Aligns the child to the end edge of the slot (mirrored horizontally in right-to-left layouts).
  End
}

/// Selects a horizontal or vertical length reference.
public enum LayoutAxis {
  /// Uses the available content width.
  Horizontal;
  /// Uses the available content height.
  Vertical
}

/// Provides bounded access to retained non-Portal children during custom measure and arrange callbacks.
public class LayoutContext {
  private let state CustomLayoutState
  internal init(state CustomLayoutState) { this.state = state }
  internal prop State CustomLayoutState { get -> state }
  /// Gets the number of retained direct children, excluding Portals and absolutely positioned children. Access outside a layout callback throws.
  public prop ChildCount int32{ get -> state.ChildCount() }
  /// Gets the effective reading direction of the container during the current callback.
  public prop Direction Goo.Direction { get -> state.EffectiveDirection() }
  /// Gets the pixel density used for layout rounding during the current callback.
  public prop PixelDensity float64 { get -> state.EffectiveDensity() }
  /// Gets the resolved vertical gap between rows or stacked items in layout units during the current callback.
  public prop RowGap float64 { get -> state.RowGap() }
  /// Gets the resolved horizontal gap between columns or adjacent items in layout units during the current callback.
  public prop ColumnGap float64 { get -> state.ColumnGap() }
  /// Gets the monotonic invalidation version of this container's children and layout traits.
  public prop Version int64 { get -> state.ContextVersion() }
  /// Gets or creates a retained per-node scratch buffer owned by this custom layout instance.
  public func Scratch[T class init()]() T -> state.GetScratch[T]()
  /// Gets the Display mode of a retained child. Access outside a layout callback throws.
  /// @param index The zero-based child index, excluding Portals and absolutely positioned children.
  /// @returns The child's Display value.
  public func ChildDisplay(index int32) Display -> state.ChildDisplay(index)
  /// Reports whether a retained child explicitly declared a typed layout trait.
  /// @typeparam T The trait value type.
  /// @param index The zero-based child index, excluding Portals and absolutely positioned children.
  /// @param key The trait key.
  /// @returns True when the child declared the trait.
  public func HasChildTrait[T any](index int32, key LayoutKey[T]) bool ->
    state.TryGetChildTrait(index, key, out _)
  /// Reads a typed layout trait attached to a retained child, or returns the key's default value when absent.
  /// @typeparam T The trait value type.
  /// @param index The zero-based child index, excluding Portals and absolutely positioned children.
  /// @param key The trait key.
  /// @returns The attached trait value or the key default.
  public func GetChildTrait[T any](index int32, key LayoutKey[T]) T -> state.ChildTrait(index, key)
  /// Measures a retained child subtree without rebuilding it. Root margins are included in the returned size.
  /// @param index The zero-based child index, excluding Portals and absolutely positioned children.
  /// @param available Maximum width and height; positive infinity means unconstrained.
  /// @returns The child's desired margin-box size. It is bigger than available when a size or minimum of the child is.
  public func MeasureChild(index int32, available LayoutSize) LayoutSize -> state.MeasureChild(index, available)
  /// Measures a retained child subtree with explicit per-axis constraints. Root margins are included in the returned size.
  /// @param index The zero-based child index, excluding Portals and absolutely positioned children.
  /// @param width Horizontal measurement constraint.
  /// @param height Vertical measurement constraint.
  /// @returns The child's desired margin-box size under these constraints.
  public func MeasureChild(index int32, width LayoutConstraint, height LayoutConstraint) LayoutSize ->
    state.MeasureChild(index, width, height)
  /// Measures a retained child subtree and returns its first text baseline offset from its margin box top, when available.
  /// @param index The zero-based child index, excluding Portals and absolutely positioned children.
  /// @param width Horizontal measurement constraint.
  /// @param height Vertical measurement constraint.
  /// @returns Baseline offset from margin-box top, or nil when the child has no text baseline.
  public func MeasureChildBaseline(index int32, width LayoutConstraint, height LayoutConstraint) float64? ->
    state.MeasureChildBaseline(index, width, height)
  /// Resolves a length to layout units during the current callback.
  /// Em uses this container's font size. Percent uses the available size of the current callback.
  /// @param value The pixel or relative length.
  /// @param axis The available content axis for percentages.
  /// @returns Layout units, or nil for automatic or intrinsic values, or a nonzero percentage part without a finite basis.
  public func ResolveLength(value Length, axis LayoutAxis) float64? -> state.ResolveLength(value, axis)
  /// Places a child in a slot relative to the container's content origin. Every non-Portal child must be placed exactly once per arrange callback.
  /// The child fills the slot, but keeps its own Width, Height, minimum, maximum and AspectRatio, also when they are bigger than the slot.
  /// Percentages of the child refer to its last measurement in this callback, or to the slot without one.
  /// @param index The zero-based child index, excluding Portals and absolutely positioned children.
  /// @param bounds The slot for the margin box of the child, with a finite, nonnegative size. Offsets may be negative.
  /// @param horizontal The horizontal place of the child in the slot. A child without a Width fills the slot only with Stretch.
  /// @param vertical The vertical place of the child in the slot. A child without a Height fills the slot only with Stretch.
  /// @exception ArgumentOutOfRangeException Thrown for bounds that are not finite, a negative size or an undefined LayoutAlign.
  public func ArrangeChild(
    index int32, bounds ElementRect, horizontal LayoutAlign = LayoutAlign.Stretch, vertical LayoutAlign = LayoutAlign.Stretch) {
    state.ArrangeChild(index, bounds, horizontal, vertical)
  }
}

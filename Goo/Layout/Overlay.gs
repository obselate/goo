package Goo

import System
import System.Collections.Generic

/// Configures per-child alignment and sizing participation inside an Overlay layout.
public struct OverlayPlacement : IEquatable[OverlayPlacement] {
  /// Gets or initializes the horizontal alignment override, or nil to inherit the container's HorizontalAlign.
  public prop HorizontalAlign LayoutAlign? { get; init }
  /// Gets or initializes the vertical alignment override, or nil to inherit the container's VerticalAlign.
  public prop VerticalAlign LayoutAlign? { get; init }
  /// Gets or initializes whether this child is excluded from the container's measured size.
  public prop IgnoreSize bool { get; init }

  /// Initializes an Overlay placement configuration.
  public init(horizontalAlign LayoutAlign? = nil, verticalAlign LayoutAlign? = nil, ignoreSize bool = false) {
    HorizontalAlign = horizontalAlign
    VerticalAlign = verticalAlign
    IgnoreSize = ignoreSize
  }

  /// Reports whether this placement equals another.
  public func Equals(other OverlayPlacement) bool ->
    EqualityComparer[LayoutAlign?].Default.Equals(HorizontalAlign, other.HorizontalAlign)
      && EqualityComparer[LayoutAlign?].Default.Equals(VerticalAlign, other.VerticalAlign)
      && IgnoreSize == other.IgnoreSize

  /// Reports whether this placement equals another object.
  public override func Equals(obj object?) bool ->
    if obj is OverlayPlacement other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(HorizontalAlign, VerticalAlign, IgnoreSize)
}

/// Reports whether two overlay placements are equal.
public func (left OverlayPlacement) operator == (right OverlayPlacement) bool -> left.Equals(right)

/// Reports whether two overlay placements differ.
public func (left OverlayPlacement) operator != (right OverlayPlacement) bool -> !left.Equals(right)

/// Stacks children in the same content box in paint order and sizes the container to participating children.
public class Overlay : LayoutAlgorithm, IEquatable[Overlay] {
  shared {
    private let defaultOverlay Overlay = Overlay()
    private let centerOverlay Overlay = Overlay(LayoutAlign.Center, LayoutAlign.Center)
    private let placementKey LayoutKey[OverlayPlacement] = LayoutKey[OverlayPlacement](OverlayPlacement{})

    /// Gets a shared Overlay instance with default Stretch alignment on both axes.
    public prop Default Overlay { get -> defaultOverlay }

    /// Gets a shared Overlay instance that centers children on both axes.
    public prop Center Overlay { get -> centerOverlay }

    /// Identifies the per-child OverlayPlacement trait.
    public prop Placement LayoutKey[OverlayPlacement] { get -> placementKey }

    internal func CheckAlign(align LayoutAlign, name string) LayoutAlign {
      if !Enum.IsDefined(align) { throw ArgumentOutOfRangeException(name) }
      return align
    }

    /// Merges Overlay placement options onto a child blob and returns that child for fluent composition.
    public func Place[TBlob Blob](
      child TBlob, horizontal LayoutAlign? = nil, vertical LayoutAlign? = nil, ignoreSize bool? = nil
    ) TBlob {
      if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
      if let h = horizontal { CheckAlign(h, "horizontal") }
      if let v = vertical { CheckAlign(v, "vertical") }
      let ex = Placement.Get(child)
      return Placement.Set(child, OverlayPlacement(
        horizontal ?? ex.HorizontalAlign, vertical ?? ex.VerticalAlign, ignoreSize ?? ex.IgnoreSize))
    }

    internal func AlignOffset(align LayoutAlign, avail float64, size float64, rtl bool) float64 ->
      align == LayoutAlign.Center ? (avail - size) * 0.5 : (align == LayoutAlign.End) != rtl ? avail - size : 0.0

    internal func IsSet(len NodeLength) bool -> len.Unit != LengthUnit.Unset && len.Unit != LengthUnit.Auto

    /// Reports whether the child can have another width than its slot.
    internal func KeepsWidth(n Node, align LayoutAlign) bool ->
      align != LayoutAlign.Stretch || IsSet(n.Width) || IsSet(n.MaxWidth) || n.AspectRatio > 0.0F && IsSet(n.Height)

    internal func SlotConstraint(align LayoutAlign, size float64) LayoutConstraint ->
      align == LayoutAlign.Stretch ? LayoutConstraint.Exactly(size) : LayoutConstraint.AtMost(size)

    /// Measures a child in a slot. The child fills only an axis whose size the container knows.
    internal func MeasureSlot(
      ctx LayoutContext, idx int32, sw float64, sh float64, hAlign LayoutAlign, vAlign LayoutAlign) LayoutSize {
      let (state, exact) = (ctx.State, FlexMeasureMode.Exactly)
      return ctx.MeasureChild(idx,
        state.WidthMode == exact ? SlotConstraint(hAlign, sw) : LayoutConstraint.AtMost(sw),
        state.HeightMode == exact ? SlotConstraint(vAlign, sh) : LayoutConstraint.AtMost(sh))
    }

    internal func ArrangeAligned(
      ctx LayoutContext, idx int32, slot ElementRect, hAlign LayoutAlign, vAlign LayoutAlign, rtl bool) {
      if hAlign == LayoutAlign.Stretch && vAlign == LayoutAlign.Stretch {
        ctx.ArrangeChild(idx, slot)
        return
      }
      let m = MeasureSlot(ctx, idx, slot.Width, slot.Height, hAlign, vAlign)
      ctx.ArrangeChild(idx, ElementRect{
        X: slot.X + AlignOffset(hAlign, slot.Width, m.Width, rtl), Y: slot.Y + AlignOffset(vAlign, slot.Height, m.Height, false),
        Width: m.Width, Height: m.Height
      })
    }
  }

  private var horizontalAlign LayoutAlign = LayoutAlign.Stretch
  private var verticalAlign LayoutAlign = LayoutAlign.Stretch

  /// Gets or sets the default horizontal alignment for children without an explicit override. Defaults to Stretch.
  /// @exception ArgumentOutOfRangeException Thrown when set to an undefined LayoutAlign.
  public prop HorizontalAlign LayoutAlign {
    get -> horizontalAlign init -> horizontalAlign = CheckAlign(value, "HorizontalAlign")
  }

  /// Gets or sets the default vertical alignment for children without an explicit override. Defaults to Stretch.
  /// @exception ArgumentOutOfRangeException Thrown when set to an undefined LayoutAlign.
  public prop VerticalAlign LayoutAlign {
    get -> verticalAlign init -> verticalAlign = CheckAlign(value, "VerticalAlign")
  }

  /// Initializes an Overlay layout with Stretch alignment on both axes.
  public init() { }

  /// Initializes an Overlay layout with explicit horizontal and vertical default alignment.
  public init(horizontalAlign LayoutAlign, verticalAlign LayoutAlign = LayoutAlign.Stretch) {
    this.horizontalAlign = CheckAlign(horizontalAlign, "horizontalAlign")
    this.verticalAlign = CheckAlign(verticalAlign, "verticalAlign")
  }

  func (LayoutAlgorithm) Measure(context LayoutContext, available LayoutSize) LayoutSize {
    var (maxW, maxH) = (0.0, 0.0)
    for i in 0 ... context.ChildCount {
      let p = context.GetChildTrait(i, Placement)
      if context.ChildDisplay(i) == Display.None || p.IgnoreSize { continue }
      let m = MeasureSlot(context, i, available.Width, available.Height,
        p.HorizontalAlign ?? horizontalAlign, p.VerticalAlign ?? verticalAlign)
      maxW = Math.Max(maxW, m.Width)
      maxH = Math.Max(maxH, m.Height)
    }
    return LayoutSize(maxW, maxH)
  }

  /// Arranges every child inside the final content box in declaration paint order.
  /// @param context The bounded layout context for the current arrange pass.
  /// @param finalSize The resolved content size.
  func (LayoutAlgorithm) Arrange(context LayoutContext, finalSize LayoutSize) {
    let rtl = context.Direction == Direction.RightToLeft
    for i in 0 ... context.ChildCount {
      if context.ChildDisplay(i) == Display.None {
        context.ArrangeChild(i, ElementRect{})
        continue
      }
      let p = context.GetChildTrait(i, Placement)
      ArrangeAligned(context, i, ElementRect{ Width: finalSize.Width, Height: finalSize.Height },
        CheckAlign(p.HorizontalAlign ?? horizontalAlign, "OverlayPlacement"),
        CheckAlign(p.VerticalAlign ?? verticalAlign, "OverlayPlacement"), rtl)
    }
  }

  /// Determines whether this Overlay has the same configuration as another Overlay.
  public func Equals(other Overlay?) bool ->
    other != nil && horizontalAlign == other.horizontalAlign && verticalAlign == other.verticalAlign

  /// Determines whether this Overlay equals another object.
  public override func Equals(obj object?) bool -> Equals(obj as Overlay?)

  /// Computes a hash code from the Overlay configuration.
  public override func GetHashCode() int32 -> HashCode.Combine(horizontalAlign, verticalAlign)
}

/// Checks whether two Overlay configurations are equal.
public func (left Overlay?) operator == (right Overlay?) bool ->
  Object.ReferenceEquals(left, right) || (left != nil && left.Equals(right))

/// Checks whether two Overlay configurations differ.
public func (left Overlay?) operator != (right Overlay?) bool -> !(left == right)

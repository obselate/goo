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
    private let placementKey LayoutKey[OverlayPlacement] = LayoutKey[OverlayPlacement]()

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

    internal func AlignOffset(align LayoutAlign, avail float64, measured float64, rtl bool) float64 {
      let eff = rtl && align == LayoutAlign.Start ? LayoutAlign.End : rtl && align == LayoutAlign.End ? LayoutAlign.Start : align
      return eff == LayoutAlign.Center ? Math.Max(0.0, (avail - measured) * 0.5)
        : eff == LayoutAlign.End ? Math.Max(0.0, avail - measured) : 0.0
    }

    private func isSet(len NodeLength) bool -> len.Unit != LengthUnit.Unset && len.Unit != LengthUnit.Auto

    /// Reports whether a size or a maximum size of the child stops it from filling a stretched slot.
    internal func KeepsSize(n Node, h bool) bool -> isSet(h ? n.Width : n.Height) || isSet(h ? n.MaxWidth : n.MaxHeight)

    internal func SlotAlign(n Node, align LayoutAlign, h bool) LayoutAlign ->
      align == LayoutAlign.Stretch && KeepsSize(n, h) ? LayoutAlign.Start : align

    internal func SlotConstraint(n Node, align LayoutAlign, h bool, size float64) LayoutConstraint ->
      align == LayoutAlign.Stretch && !isSet(h ? n.Width : n.Height)
        ? LayoutConstraint.Exactly(size) : LayoutConstraint.AtMost(size)

    internal func ArrangeAligned(
      ctx LayoutContext, idx int32, sx float64, sy float64, sw float64, sh float64,
      hAlign LayoutAlign, vAlign LayoutAlign, rtl bool) {
      let n = ctx.State.Children[idx].Node
      let (ha, va) = (SlotAlign(n, hAlign, true), SlotAlign(n, vAlign, false))
      let (hs, vs) = (ha == LayoutAlign.Stretch, va == LayoutAlign.Stretch)
      if hs && vs {
        ctx.ArrangeChild(idx, ElementRect{ X: sx, Y: sy, Width: sw, Height: sh })
        return
      }
      let m = ctx.MeasureChild(idx, SlotConstraint(n, hAlign, true, sw), SlotConstraint(n, vAlign, false, sh))
      let w = hs ? sw : Math.Min(m.Width, sw)
      let h = vs ? sh : Math.Min(m.Height, sh)
      ctx.ArrangeChild(idx, ElementRect{
        X: sx + AlignOffset(ha, sw, w, rtl),
        Y: sy + AlignOffset(va, sh, h, false), Width: w, Height: h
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
    let (wc, hc) = (LayoutConstraint.AtMost(available.Width), LayoutConstraint.AtMost(available.Height))
    for i in 0 ... context.ChildCount {
      if context.ChildDisplay(i) == Display.None || context.GetChildTrait(i, Placement).IgnoreSize { continue }
      let m = context.MeasureChild(i, wc, hc)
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
      ArrangeAligned(context, i, 0.0, 0.0, finalSize.Width, finalSize.Height,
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

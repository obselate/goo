package Goo

import System
import System.Collections.Generic

/// Configures per-child alignment and sizing participation inside an Overlay layout.
public struct OverlayPlacement : IEquatable[OverlayPlacement] {
  private var horizontalAlign LayoutAlign?
  private var verticalAlign LayoutAlign?
  private var ignoreSize bool

  /// Initializes an Overlay placement configuration.
  public init(horizontalAlign LayoutAlign? = nil, verticalAlign LayoutAlign? = nil, ignoreSize bool = false) {
    this.horizontalAlign = horizontalAlign
    this.verticalAlign = verticalAlign
    this.ignoreSize = ignoreSize
  }

  /// Gets or initializes the horizontal alignment override, or nil to inherit the container's HorizontalAlign.
  public prop HorizontalAlign LayoutAlign? { get -> horizontalAlign; init -> horizontalAlign = value }
  /// Gets or initializes the vertical alignment override, or nil to inherit the container's VerticalAlign.
  public prop VerticalAlign LayoutAlign? { get -> verticalAlign; init -> verticalAlign = value }
  /// Gets or initializes whether this child is excluded from the container's measured size.
  public prop IgnoreSize bool { get -> ignoreSize; init -> ignoreSize = value }

  /// Reports whether this placement equals another.
  public func Equals(other OverlayPlacement) bool ->
    EqualityComparer[LayoutAlign?].Default.Equals(horizontalAlign, other.horizontalAlign)
      && EqualityComparer[LayoutAlign?].Default.Equals(verticalAlign, other.verticalAlign) && ignoreSize == other.ignoreSize

  /// Reports whether this placement equals another object.
  public override func Equals(obj object?) bool -> if obj is OverlayPlacement other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(horizontalAlign, verticalAlign, ignoreSize)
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

    /// Attaches Overlay placement options to a child blob and returns that child for fluent composition.
    public func Place[TBlob Blob](
      child TBlob,
      horizontal LayoutAlign? = nil,
      vertical LayoutAlign? = nil,
      ignoreSize bool = false
    ) TBlob {
      if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
      if let h = horizontal {
        if !Enum.IsDefined(h) { throw ArgumentOutOfRangeException("horizontal") }
      }
      if let v = vertical {
        if !Enum.IsDefined(v) { throw ArgumentOutOfRangeException("vertical") }
      }
      return Placement.Set(child, OverlayPlacement(horizontal, vertical, ignoreSize))
    }

    internal func AlignOffset(align LayoutAlign, available float64, measured float64, rtl bool) float64 {
      let effective = if rtl && align == LayoutAlign.Start {
        LayoutAlign.End
      } else if rtl && align == LayoutAlign.End {
        LayoutAlign.Start
      } else {
        align
      }
      return switch effective {
        case LayoutAlign.Center: Math.Max(0.0, (available - measured) * 0.5)
        case LayoutAlign.End: Math.Max(0.0, available - measured)
        case _: 0.0
      }
    }

    internal func ArrangeAligned(
      context LayoutContext,
      childIndex int32,
      slotX float64,
      slotY float64,
      slotW float64,
      slotH float64,
      hAlign LayoutAlign,
      vAlign LayoutAlign,
      rtl bool
    ) {
      if hAlign == LayoutAlign.Stretch && vAlign == LayoutAlign.Stretch {
        context.ArrangeChild(childIndex, ElementRect{ X: slotX, Y: slotY, Width: slotW, Height: slotH })
        return
      }
      let wConstraint = hAlign == LayoutAlign.Stretch
        ? LayoutConstraint.Exactly(slotW) : LayoutConstraint.AtMost(slotW)
      let hConstraint = vAlign == LayoutAlign.Stretch
        ? LayoutConstraint.Exactly(slotH) : LayoutConstraint.AtMost(slotH)
      let measured = context.MeasureChild(childIndex, wConstraint, hConstraint)
      let w = hAlign == LayoutAlign.Stretch ? slotW : Math.Min(measured.Width, slotW)
      let h = vAlign == LayoutAlign.Stretch ? slotH : Math.Min(measured.Height, slotH)
      let x = slotX + AlignOffset(hAlign, slotW, w, rtl)
      let y = slotY + AlignOffset(vAlign, slotH, h, false)
      context.ArrangeChild(childIndex, ElementRect{ X: x, Y: y, Width: w, Height: h })
    }
  }

  private var horizontalAlign LayoutAlign = LayoutAlign.Stretch
  private var verticalAlign LayoutAlign = LayoutAlign.Stretch

  /// Gets or sets the default horizontal alignment for children without an explicit override. Defaults to Stretch.
  /// @exception ArgumentOutOfRangeException Thrown when set to an undefined LayoutAlign.
  public prop HorizontalAlign LayoutAlign {
    get -> horizontalAlign
    init {
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("HorizontalAlign") }
      horizontalAlign = value
    }
  }

  /// Gets or sets the default vertical alignment for children without an explicit override. Defaults to Stretch.
  /// @exception ArgumentOutOfRangeException Thrown when set to an undefined LayoutAlign.
  public prop VerticalAlign LayoutAlign {
    get -> verticalAlign
    init {
      if !Enum.IsDefined(value) { throw ArgumentOutOfRangeException("VerticalAlign") }
      verticalAlign = value
    }
  }

  /// Initializes an Overlay layout with Stretch alignment on both axes.
  public init() { }

  /// Initializes an Overlay layout with explicit horizontal and vertical default alignment.
  public init(horizontalAlign LayoutAlign, verticalAlign LayoutAlign = LayoutAlign.Stretch) {
    if !Enum.IsDefined(horizontalAlign) { throw ArgumentOutOfRangeException("horizontalAlign") }
    if !Enum.IsDefined(verticalAlign) { throw ArgumentOutOfRangeException("verticalAlign") }
    this.horizontalAlign = horizontalAlign
    this.verticalAlign = verticalAlign
  }

  func (LayoutAlgorithm) Measure(context LayoutContext, available LayoutSize) LayoutSize {
    let count = context.ChildCount
    var maxW = 0.0
    var maxH = 0.0
    let wLimit = LayoutConstraint.AtMost(available.Width)
    let hLimit = LayoutConstraint.AtMost(available.Height)
    for i in 0 ... count {
      if context.ChildDisplay(i) == Display.None { continue }
      let placement = context.GetChildTrait(i, Placement)
      if placement.IgnoreSize { continue }
      let measured = context.MeasureChild(i, wLimit, hLimit)
      if measured.Width > maxW { maxW = measured.Width }
      if measured.Height > maxH { maxH = measured.Height }
    }
    return LayoutSize(maxW, maxH)
  }

  /// Arranges every child inside the final content box in declaration paint order.
  /// @param context The bounded layout context for the current arrange pass.
  /// @param finalSize The resolved content size.
  func (LayoutAlgorithm) Arrange(context LayoutContext, finalSize LayoutSize) {
    let count = context.ChildCount
    let rtl = context.Direction == Direction.RightToLeft
    let finalW = finalSize.Width
    let finalH = finalSize.Height
    for i in 0 ... count {
      if context.ChildDisplay(i) == Display.None {
        context.ArrangeChild(i, ElementRect{})
        continue
      }
      let placement = context.GetChildTrait(i, Placement)
      let hAlign = placement.HorizontalAlign ?? horizontalAlign
      let vAlign = placement.VerticalAlign ?? verticalAlign
      if !Enum.IsDefined(hAlign) || !Enum.IsDefined(vAlign) {
        throw ArgumentOutOfRangeException("OverlayPlacement")
      }
      ArrangeAligned(context, i, 0.0, 0.0, finalW, finalH, hAlign, vAlign, rtl)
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

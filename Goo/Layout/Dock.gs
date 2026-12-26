package Goo

import System

/// Selects the edge or center region occupied by a child inside a Dock layout.
public enum DockEdge {
  /// Docks the child to the inline-start edge (left in left-to-right, right in right-to-left).
  Start;
  /// Docks the child to the inline-end edge (right in left-to-right, left in right-to-left).
  End;
  /// Docks the child to the top edge.
  Top;
  /// Docks the child to the bottom edge.
  Bottom;
  /// Docks the child to the physical left edge regardless of reading direction.
  Left;
  /// Docks the child to the physical right edge regardless of reading direction.
  Right;
  /// Places the child in the remaining center area after all docked edges are carved out.
  Fill
}

/// Sequentially docks children along container edges and gives remaining space to Fill children.
public class Dock : LayoutAlgorithm, IEquatable[Dock] {
  shared {
    private let defaultDock Dock = Dock()
    private let edgeKey LayoutKey[DockEdge] = LayoutKey[DockEdge](DockEdge.Start)

    /// Gets a shared Dock instance with LastChildFill enabled.
    public prop Default Dock { get -> defaultDock }

    /// Identifies the per-child DockEdge trait.
    public prop Edge LayoutKey[DockEdge] { get -> edgeKey }

    /// Docks a child to the specified edge and returns it for fluent composition.
    public func Place[TBlob Blob](child TBlob, edge DockEdge) TBlob {
      if Object.ReferenceEquals(child, nil) { throw ArgumentNullException("child") }
      if !Enum.IsDefined(edge) { throw ArgumentOutOfRangeException("edge") }
      child.CheckMutable()
      LayoutTraits.SetDockEdgeBlob(child, edge)
      return child
    }

    /// Docks a child to the top edge and returns it for fluent composition.
    public func Top[TBlob Blob](child TBlob) TBlob -> Place(child, DockEdge.Top)

    /// Docks a child to the bottom edge and returns it for fluent composition.
    public func Bottom[TBlob Blob](child TBlob) TBlob -> Place(child, DockEdge.Bottom)

    /// Docks a child to the inline-start edge and returns it for fluent composition.
    public func Start[TBlob Blob](child TBlob) TBlob -> Place(child, DockEdge.Start)

    /// Docks a child to the inline-end edge and returns it for fluent composition.
    public func End[TBlob Blob](child TBlob) TBlob -> Place(child, DockEdge.End)

    /// Docks a child to the physical left edge and returns it for fluent composition.
    public func Left[TBlob Blob](child TBlob) TBlob -> Place(child, DockEdge.Left)

    /// Docks a child to the physical right edge and returns it for fluent composition.
    public func Right[TBlob Blob](child TBlob) TBlob -> Place(child, DockEdge.Right)

    /// Assigns a child to fill the remaining center area and returns it for fluent composition.
    public func Fill[TBlob Blob](child TBlob) TBlob -> Place(child, DockEdge.Fill)

    internal func PhysicalEdge(edge DockEdge, rtl bool) DockEdge ->
      edge == DockEdge.Start ? (rtl ? DockEdge.Right : DockEdge.Left)
      : edge == DockEdge.End ? (rtl ? DockEdge.Left : DockEdge.Right) : edge
  }

  private var lastChildFill bool = true

  /// Gets or initializes whether the last visible child without an explicit Dock.Edge trait fills the remaining area.
  public prop LastChildFill bool { get -> lastChildFill init -> lastChildFill = value }

  /// Initializes a Dock layout with LastChildFill enabled.
  public init() { }

  /// Initializes a Dock layout with explicit LastChildFill behavior.
  public init(lastChildFill bool) { this.lastChildFill = lastChildFill }

  private func effectiveEdge(ctx LayoutContext, i int32, lastVis int32) DockEdge {
    if !ctx.HasChildTrait(i, Edge) { return lastChildFill && i == lastVis ? DockEdge.Fill : DockEdge.Start }
    let edge = ctx.GetChildTrait(i, Edge)
    if !Enum.IsDefined(edge) { throw ArgumentOutOfRangeException("DockEdge") }
    return edge
  }

  private func scan(ctx LayoutContext, count int32, out lastVis int32, out edges int32, out hasFill bool) {
    lastVis = -1
    edges = 0
    hasFill = false
    for k in 0 ... count {
      let i = count - 1 - k
      if ctx.ChildDisplay(i) == Display.None { continue }
      if lastVis < 0 { lastVis = i }
      if effectiveEdge(ctx, i, lastVis) == DockEdge.Fill { hasFill = true } else { edges++ }
    }
  }

  private func dockAxis(
    mMain float64, mCross float64, gap float64,
    ref usedM float64, usedC float64, ref minM float64, ref minC float64, ref remM float64
  ) {
    minC = Math.Max(minC, usedC + mCross)
    let step = mMain + gap
    usedM += step
    minM = Math.Max(minM, usedM)
    if Double.IsFinite(remM) { remM = Math.Max(0.0, remM - step) }
  }

  /// Measures docked edge strips followed by any Fill children to determine the container's desired content size.
  /// @param context The bounded layout context for the current measure pass.
  /// @param available The maximum available content size.
  /// @returns The minimum content size needed to accommodate all docked edges and Fill children.
  func (LayoutAlgorithm) Measure(context LayoutContext, available LayoutSize) LayoutSize {
    let count = context.ChildCount
    scan(context, count, out var lastVis, out var remEdges, out var hasFill)
    var (remW, remH) = (available.Width, available.Height)
    var (usedW, usedH, minW, minH) = (0.0, 0.0, 0.0, 0.0)
    for i in 0 ... count {
      if context.ChildDisplay(i) == Display.None { continue }
      let edge = effectiveEdge(context, i, lastVis)
      if edge == DockEdge.Fill { continue }
      remEdges--
      let m = context.MeasureChild(i, LayoutConstraint.AtMost(remW), LayoutConstraint.AtMost(remH))
      let vert = edge == DockEdge.Top || edge == DockEdge.Bottom
      let g = (remEdges > 0 || hasFill) ? (vert ? context.RowGap : context.ColumnGap) : 0.0
      if vert { dockAxis(m.Height, m.Width, g, ref usedH, usedW, ref minH, ref minW, ref remH) }
      else { dockAxis(m.Width, m.Height, g, ref usedW, usedH, ref minW, ref minH, ref remW) }
    }
    if hasFill {
      let (wc, hc) = (LayoutConstraint.AtMost(remW), LayoutConstraint.AtMost(remH))
      for i in 0 ... count {
        if context.ChildDisplay(i) != Display.None && effectiveEdge(context, i, lastVis) == DockEdge.Fill {
          let m = context.MeasureChild(i, wc, hc)
          minW = Math.Max(minW, usedW + m.Width)
          minH = Math.Max(minH, usedH + m.Height)
        }
      }
    }
    return LayoutSize(minW, minH)
  }

  /// Arranges docked edge strips in child order, then places all Fill children in the remaining rectangle.
  /// @param context The bounded layout context for the current arrange pass.
  /// @param finalSize The resolved content size.
  func (LayoutAlgorithm) Arrange(context LayoutContext, finalSize LayoutSize) {
    let count = context.ChildCount
    scan(context, count, out var lastVis, out var remEdges, out var hasFill)
    let rtl = context.Direction == Direction.RightToLeft
    var (remX, remY, remW, remH) = (0.0, 0.0, finalSize.Width, finalSize.Height)
    for i in 0 ... count {
      if context.ChildDisplay(i) == Display.None {
        context.ArrangeChild(i, ElementRect{})
        continue
      }
      let edge = effectiveEdge(context, i, lastVis)
      if edge == DockEdge.Fill { continue }
      remEdges--
      let phys = PhysicalEdge(edge, rtl)
      let vert = phys == DockEdge.Top || phys == DockEdge.Bottom
      let lead = phys == DockEdge.Top || phys == DockEdge.Left
      let n = context.State.Children[i].Node
      let m = context.MeasureChild(i,
        Overlay.SlotConstraint(n, vert ? LayoutAlign.Stretch : LayoutAlign.Start, true, remW),
        Overlay.SlotConstraint(n, vert ? LayoutAlign.Start : LayoutAlign.Stretch, false, remH))
      let rem = vert ? remH : remW
      let len = Math.Min(vert ? m.Height : m.Width, rem)
      let g = (remEdges > 0 || hasFill) ? (vert ? context.RowGap : context.ColumnGap) : 0.0
      let step = Math.Min(rem, len + g)
      let w = !vert ? len : (Overlay.KeepsSize(n, true) ? Math.Min(m.Width, remW) : remW)
      let h = vert ? len : (Overlay.KeepsSize(n, false) ? Math.Min(m.Height, remH) : remH)
      context.ArrangeChild(i, ElementRect{
        X: (vert ? !rtl : lead) ? remX : remX + remW - w, Y: !vert || lead ? remY : remY + remH - h, Width: w, Height: h
      })
      if vert {
        if lead { remY += step }
        remH = Math.Max(0.0, remH - step)
      } else {
        if lead { remX += step }
        remW = Math.Max(0.0, remW - step)
      }
    }
    if hasFill {
      for i in 0 ... count {
        if context.ChildDisplay(i) != Display.None && effectiveEdge(context, i, lastVis) == DockEdge.Fill {
          Overlay.ArrangeAligned(context, i, remX, remY, remW, remH, LayoutAlign.Stretch, LayoutAlign.Stretch, rtl)
        }
      }
    }
  }

  /// Determines whether this Dock has the same configuration as another Dock.
  public func Equals(other Dock?) bool -> other != nil && lastChildFill == other.lastChildFill

  /// Determines whether this Dock equals another object.
  public override func Equals(obj object?) bool -> Equals(obj as Dock?)

  /// Computes a hash code from the Dock configuration.
  public override func GetHashCode() int32 -> lastChildFill.GetHashCode()
}

/// Checks whether two Dock configurations are equal.
public func (left Dock?) operator == (right Dock?) bool ->
  Object.ReferenceEquals(left, right) || (left != nil && left.Equals(right))

/// Checks whether two Dock configurations differ.
public func (left Dock?) operator != (right Dock?) bool -> !(left == right)

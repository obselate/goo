package Goo

import System
import System.Numerics

private func plInFlow(n Node) bool ->
  n.LogicalLayout.Valid && !n.IsPortal && n.Display != Display.None && n.Position != PositionType.Absolute

private func plBox(n Node, basis Vector2) FlexBox {
  let req = FlexRequest{OwnerWidth: basis.X, OwnerHeight: basis.Y, Density: n.LogicalLayout.Density}
  return FlexLayoutEngine.Shared.ResolveBox(n, in req)
}

private func plTarget(n Node, raw bool) Vector2 -> raw
  ? Vector2(n.LogicalLayout.Raw.W, n.LogicalLayout.Raw.H)
  : Vector2(n.LogicalLayout.Snapped.W, n.LogicalLayout.Snapped.H)

private func plSize(n Node, raw bool, vis bool) Vector2 {
  let t = plTarget(n, raw)
  if !vis { return t }
  return if let s = n.RetainedLayoutTransition { Vector2.Max(Vector2.Zero, t + s.SizeOffset) } else { t }
}

private func plAlign(p Node, c Node) AlignItems ->
  c.AlignSelf == AlignSelf.Auto ? p.AlignItems : AlignItems(int32(c.AlignSelf) - 1)

private func plExt(v Vector2, ax FlexAxis) float32 -> ax.Select(v.X, v.Y)

private struct PlacementPass {
  internal var Size Vector2
  internal var Inner Vector2
  internal var Cursor float32
  internal var Between float32
  internal var Auto float32
  internal var Ascent float32

  internal init(n Node, main FlexAxis, cross FlexAxis, raw bool, vis bool) {
    let eng = FlexLayoutEngine.Shared
    let ll = n.LogicalLayout
    Size = plSize(n, raw, vis)
    let dec = Vector2(ll.Padding.Sum(true) + ll.Border.Sum(true), ll.Padding.Sum(false) + ll.Border.Sum(false))
    Inner = Vector2.Max(Vector2.Zero, Size - dec)
    if n.FlexWrap != FlexWrap.NoWrap { return }
    var count = 0
    var autoM = 0
    var used = 0.0F
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if !plInFlow(c) { continue }
      let box = plBox(c, Inner)
      count++
      if main.AutoStart(box.AutoMargins) { autoM++ }
      if main.AutoEnd(box.AutoMargins) { autoM++ }
      used += plExt(plSize(c, raw, vis), main) + box.Margin.Sum(main.Horizontal)
      if main.Horizontal && plAlign(n, c) == AlignItems.Baseline {
        Ascent = MathF.Max(Ascent, c.LogicalLayout.Baseline + box.Margin.Start(cross))
      }
    }
    Between = eng.Gap(n, main.Horizontal, plExt(Inner, main))
    let free = plExt(Inner, main) - used - Between * Math.Max(0, count - 1)
    Cursor = ll.Padding.Start(main) + ll.Border.Start(main)
    if autoM != 0 {
      Auto = MathF.Max(0.0F, free) / autoM
    } else {
      Cursor += eng.Distribute(n.JustifyContent, free, count, out var sp)
      Between += sp
    }
  }

  private func absAxis(n Node, c Node, cs Vector2, main FlexAxis, cross FlexAxis, h bool) float32 {
    let eng = FlexLayoutEngine.Shared
    let bdr = n.LogicalLayout.Border
    let padBox = Size - Vector2(bdr.Sum(true), bdr.Sum(false))
    let avail = h ? padBox.X : padBox.Y
    let sz = h ? cs.X : cs.Y
    let s = eng.LengthValue(h ? c.Left : c.Top, avail)
    let e = eng.LengthValue(h ? c.Right : c.Bottom, avail)
    let box = plBox(c, padBox)
    if Single.IsFinite(s) || Single.IsFinite(e) {
      return (h ? bdr.Left : bdr.Top) + eng.AbsoluteOffset(s, e, avail, sz,
        h ? box.Margin.Left : box.Margin.Top, h ? box.Margin.Right : box.Margin.Bottom,
        (box.AutoMargins & (h ? 1 : 2)) != 0, (box.AutoMargins & (h ? 4 : 8)) != 0,
        h && n.LogicalLayout.Direction == Direction.RightToLeft)
    }
    return eng.StaticOffset(n, c, box.Margin, main, cross, h, h ? Size.X : Size.Y, sz)
  }

  internal func Next(n Node, c Node, main FlexAxis, cross FlexAxis, raw bool, vis bool) Vector2 {
    let cs = plSize(c, raw, vis)
    if c.Position == PositionType.Absolute {
      return Vector2(absAxis(n, c, cs, main, cross, true), absAxis(n, c, cs, main, cross, false))
    }
    if n.FlexWrap != FlexWrap.NoWrap { return Vector2.Zero }
    let box = plBox(c, Inner)
    if main.AutoStart(box.AutoMargins) { Cursor += Auto }
    let mp = main.Offset(plExt(Size, main), Cursor + box.Margin.Start(main), plExt(cs, main))
    let lead = n.LogicalLayout.Padding.Start(cross) + n.LogicalLayout.Border.Start(cross)
    let free = plExt(Inner, cross) - plExt(cs, cross) - box.Margin.Sum(cross.Horizontal)
    let off = lead + box.Margin.Start(cross)
    let sA = cross.AutoStart(box.AutoMargins)
    let eA = cross.AutoEnd(box.AutoMargins)
    let a = plAlign(n, c)
    let cStart = sA ? off + MathF.Max(0.0F, free) / (eA ? 2.0F : 1.0F)
      : eA ? off
      : a == AlignItems.Center ? off + free * 0.5F
      : a == AlignItems.End ? off + free
      : main.Horizontal && a == AlignItems.Baseline ? lead + Ascent - c.LogicalLayout.Baseline : off
    let cp = cross.Offset(plExt(Size, cross), cStart, plExt(cs, cross))
    Cursor += plExt(cs, main) + box.Margin.Sum(main.Horizontal) + Between
    if main.AutoEnd(box.AutoMargins) { Cursor += Auto }
    let eng = FlexLayoutEngine.Shared
    let dir = n.LogicalLayout.Direction
    let rx = eng.RelativeOffset(c, true, Inner.X, dir)
    let ry = eng.RelativeOffset(c, false, Inner.Y, dir)
    return main.Horizontal ? Vector2(mp + rx, cp + ry) : Vector2(cp + rx, mp + ry)
  }
}

internal struct LayoutPlacement {
  private var parent Node?
  private var rawTarget bool
  private var main FlexAxis
  private var cross FlexAxis
  private var from PlacementPass
  private var to PlacementPass

  internal init(n Node, rawTarget bool = false) {
    parent = n
    this.rawTarget = rawTarget
    let eng = FlexLayoutEngine.Shared
    main = eng.MainAxis(n, n.LogicalLayout.Direction)
    cross = eng.CrossAxis(n, main, n.LogicalLayout.Direction)
    from = PlacementPass(n, main, cross, rawTarget, false)
    to = PlacementPass(n, main, cross, false, true)
  }

  internal func Next(child Node) Vector2 {
    guard let n = parent else { return Vector2.Zero }
    if !child.LogicalLayout.Valid || child.IsPortal || child.Display == Display.None { return Vector2.Zero }
    return to.Next(n, child, main, cross, false, true) - from.Next(n, child, main, cross, rawTarget, false)
  }

  shared {
    internal func NeedsProjection(n Node, ref ideal bool) bool {
      let count = n.Children.Count
      if n.RetainedVirtualState != nil || n.SolverMode == LayoutSolverMode.Sized
        || count == 0 || !n.LogicalLayout.Valid { return false }
      var active = n.RetainedLayoutTransition?.HasSizeOffset == true
      var retained = false
      var diff = plTarget(n, false) != plTarget(n, true)
      for i in 0 ... count {
        let c = n.Children[i]
        if c.IsPortal || c.Display == Display.None { continue }
        if let st = c.RetainedLayoutTransition {
          retained = true
          active = active || st.HasSizeOffset
        }
        if !diff && c.LogicalLayout.Valid && plTarget(c, false) != plTarget(c, true) { diff = true }
      }
      if retained { ideal = diff }
      return active
    }
  }
}

package Goo

import System
import System.Collections.Generic
import System.Numerics

internal class ScrollTopology {
  shared {
    internal func Version(root Node) int64 -> root.ScrollTopologyVersion

    internal func Invalidate(node Node) {
      var root = node
      while let parent = root.Parent { root = parent }
      root.ScrollTopologyVersion++
    }
  }
}

internal partial class Layout {
  internal var TransitionPhase LayoutTransitionPhase
  internal var HasWindowLayoutTransitions bool
  private var standalone bool
  private var standaloneTransitions bool
  private var pruneReadRect bool
  internal let Engine FlexLayoutEngine = FlexLayoutEngine.Shared
  internal var Density float32 = 1.0F
  internal var lastWidth float32
  internal var lastHeight float32
  internal var lastRoot Node?
  internal var laidOut bool
  internal var NormalPasses int32
  internal var PopupMeasuredWidth float32?
  internal var PopupMeasuredHeight float32?
  internal var scrollNodes List[Node] = List[Node]()
  internal var scrollListDirty bool = true
  internal var scrollSeen int64
  private var scrollRoot Node?
  private var portalRoot Node?
  private var portalLastWidth float32
  private var portalLastHeight float32
  private var portalLaidOut bool
  private var portalStructureDirty bool = true
  private let placedPortals HashSet[Node] = HashSet[Node]()

  internal init() { }

  internal func SetPixelDensity(value float32) {
    if Density == value { return }
    Density = value
    laidOut = false
    portalLaidOut = false
  }

  internal func Calculate(root Node, width float32, height float32) {
    standalone = true
    CalculateCore(root, nil, width, height)
  }

  internal func Calculate(root Node, overlayRoot Node, width float32, height float32) {
    CalculateCore(root, overlayRoot, width, height)
  }

  private func readRootPruned(root Node, prune bool) {
    pruneReadRect = prune
    try { readRect(root, 0.0F, 0.0F) } finally { pruneReadRect = false }
  }

  private func CalculateCore(root Node, overlayRoot Node?, width float32, height float32) {
    if CustomLayouts.Depth != 0 {
      throw InvalidOperationException("Custom layout callback reentered window layout.")
    }
    CustomLayouts.ViewportWidth = width
    CustomLayouts.ViewportHeight = height
    CustomLayouts.Density = Density
    if let overlays = overlayRoot { overlays.Rect = Rect{W: width, H: height} }
    resolveLengths(root, width, height)
    if !root.IsPortal && NormalNeedsLayout(root, width, height) {
      NormalPasses++
      var req = Engine.RootRequest(width, height, Density, root.Direction)
      if root.Kind == NodeKind.Entry && root.Height.Unit == LengthUnit.Unset { req.Height = FlexConstraint{} }
      if root.Width.Unit == LengthUnit.Percent && PopupMeasuredWidth is {} mw { req.Width = FlexConstraint.Exact(mw) }
      if root.Height.Unit == LengthUnit.Percent && PopupMeasuredHeight is {} mh { req.Height = FlexConstraint.Exact(mh) }
      try { Engine.ArrangeSubtree(root, req) }
      catch (_ Exception) {
        laidOut = false
        FlexLayoutEngine.Invalidate(root)
        rethrow
      }
      if overlayRoot == nil {
        standaloneTransitions = false
        TransitionPhase = LayoutTransitionPhase.StandaloneSizes
        try {
          readRootPruned(root, LayoutTransitions.ActiveCount == 0)
          if standaloneTransitions {
            TransitionPhase = LayoutTransitionPhase.StandalonePositions
            readRect(root, 0.0F, 0.0F)
          }
        } finally { TransitionPhase = LayoutTransitionPhase.Immediate }
      } else { readRootPruned(root, TransitionPhase != LayoutTransitionPhase.StandaloneSizes) }
    }
    lastRoot = root
    lastWidth = width
    lastHeight = height
    laidOut = true
    if let overlays = overlayRoot { CalculatePortals(root, overlays, width, height) }
  }

  private func portalsStale(overlayRoot Node, w float32, h float32) bool ->
    portalStructureDirty || overlayRoot != portalRoot || !portalLaidOut
      || w != portalLastWidth || h != portalLastHeight

  private func CalculatePortals(sourceRoot Node, overlayRoot Node, width float32, height float32) {
    let (forceAll, portals) = (portalsStale(overlayRoot, width, height), overlayRoot.Children)
    for i in 0 ... portals.Count {
      let p = portals[i]
      if p.PortalAnchor != nil || (!forceAll && p.FlexMeasures.HasCommitted) { continue }
      Engine.ArrangeSubtree(p, Engine.RootRequest(width, height, Density, p.Direction))
    }
    portalStructureDirty = false
    pruneReadRect = TransitionPhase != LayoutTransitionPhase.StandaloneSizes
    try { placePortals(sourceRoot, overlayRoot, width, height) } finally { pruneReadRect = false }
    portalRoot = overlayRoot
    portalLastWidth = width
    portalLastHeight = height
    portalLaidOut = true
  }

  internal func MarkStructureDirty() {
    portalStructureDirty = true
    scrollListDirty = true
    sizedListDirty = true
    if LengthDeclarations.Active { lengthRoot = nil }
  }

  internal func ScrollNodes(root Node) List[Node] {
    let ver = ScrollTopology.Version(root)
    if scrollListDirty || scrollRoot != root || scrollSeen != ver {
      scrollNodes.Clear()
      collectScroll(root)
      scrollListDirty = false
      scrollRoot = root
      scrollSeen = ver
    }
    return scrollNodes
  }

  private func collectScroll(n Node) {
    if n.Kind == NodeKind.Editor || n.OverflowX == Overflow.Scroll
      || n.OverflowY == Overflow.Scroll || Virtualization.State(n) != nil { scrollNodes.Add(n) }
    for i in 0 ... n.Children.Count { collectScroll(n.Children[i]) }
  }

  internal func NeedsLayout(root Node) bool -> NormalNeedsLayout(root, lastWidth, lastHeight)
  internal func NeedsLayout(root Node, overlayRoot Node) bool ->
    NeedsLayout(root, overlayRoot, lastWidth, lastHeight)

  internal func NeedsLayout(root Node, overlayRoot Node, width float32, height float32) bool {
    if NormalNeedsLayout(root, width, height) || portalsStale(overlayRoot, width, height) { return true }
    let portals = overlayRoot.Children
    for i in 0 ... portals.Count {
      let p = portals[i]
      if (!p.FlexMeasures.HasCommitted && !p.PortalPlacementHidden && p.Display != Display.None)
        || portalPlacementChanged(root, p) { return true }
    }
    return false
  }

  private func NormalNeedsLayout(root Node, w float32, h float32) bool ->
    root != lastRoot || !laidOut || w != lastWidth || h != lastHeight
      || (!root.IsPortal && !root.FlexMeasures.HasCommitted
        && (root.Display != Display.None || root.LogicalLayout.Valid))

  internal func RefreshRects(root Node) {
    if laidOut && !root.IsPortal { readRect(root, 0.0F, 0.0F) }
  }

  internal func RefreshRects(root Node, overlayRoot Node) {
    if !laidOut { return }
    pruneReadRect = TransitionPhase != LayoutTransitionPhase.StandaloneSizes
    try {
      if !root.IsPortal { readRect(root, 0.0F, 0.0F) }
      if portalLaidOut { placePortals(root, overlayRoot, overlayRoot.Rect.W, overlayRoot.Rect.H) }
    } finally { pruneReadRect = false }
  }

  internal func RefreshScrollPlacement(root Node, overlayRoot Node) {
    if !laidOut || root != lastRoot { return }
    let scrollers = ScrollNodes(root)
    for i in 0 ... scrollers.Count {
      let s = scrollers[i]
      if s.Kind == NodeKind.Editor { ScrollState.SyncEditor(s) }
      s.PlacedScrollX = s.ScrollX
      s.PlacedScrollY = s.ScrollY
      if s.Kind == NodeKind.Editor { readEditorSlotRects(s, s.PaintInputHidden, false) }
    }
    if portalLaidOut && overlayRoot == portalRoot {
      placePortals(root, overlayRoot, overlayRoot.Rect.W, overlayRoot.Rect.H)
    }
  }

  private func portalPlacementChanged(sourceRoot Node, p Node) bool {
    if p.PortalAnchor == nil { return p.PortalAnchorResolved || p.PortalPlacementHidden }
    guard let anc = portalAnchor(sourceRoot, p) else {
      return p.PortalAnchorResolved || !p.PortalPlacementHidden
    }
    let b = portalAnchorBounds(p, anc)
    return !p.PortalAnchorResolved || !samePortalRect(p.PortalAnchorBounds, b)
      || p.PortalAnchorClipped != portalAnchorClipped(p, anc, b)
  }

  private func placePortals(sourceRoot Node, overlayRoot Node, width float32, height float32) {
    placedPortals.Clear()
    let portals = overlayRoot.Children
    for _ in 0 ... portals.Count {
      var progressed = false
      for i in 0 ... portals.Count {
        let p = portals[i]
        if placedPortals.Contains(p) { continue }
        if p.PortalAnchor == nil {
          p.PortalAnchorResolved = false
          p.PortalPlacementHidden = false
          p.PortalAnchorClipped = false
          readRect(p, 0.0F, 0.0F)
        } else if let anc = portalAnchor(sourceRoot, p) {
          let dep = portalDepState(anc, p)
          if dep == 0 { continue }
          let b = portalAnchorBounds(p, anc)
          if dep < 0 { hidePortal(p, true, b) }
          else {
            let col = p.PortalBounds?.CollisionBounds
              ?? ElementRect{Width: float64(width), Height: float64(height)}
            var req = Engine.RootRequest(width, height, Density, p.Direction)
            req.Override = FlexOverride.Capped
            req.Width = FlexConstraint.Cap(float32(col.Width))
            req.Height = FlexConstraint.Cap(float32(col.Height))
            let pl = resolvePortalPlacement(p, b, col, Engine.MeasureSubtree(p, req))
            let space = portalSideSpace(pl, b, col)
            if int32(pl) < int32(PortalPlacement.RightStart) { req.Height = FlexConstraint.Cap(space) }
            else { req.Width = FlexConstraint.Cap(space) }
            Engine.ArrangeSubtree(p, req)
            let orig = portalOrigin(p, pl, b, col)
            p.PortalAnchorBounds = toRect(b)
            p.PortalAnchorResolved = true
            p.PortalPlacementHidden = false
            p.PortalAnchorClipped = portalAnchorClipped(p, anc, b)
            readRect(p, 0.0F, 0.0F,
              snapPlacement(0.0F, orig.X, Density) - p.LogicalLayout.Snapped.X,
              snapPlacement(0.0F, orig.Y, Density) - p.LogicalLayout.Snapped.Y)
          }
        } else { hidePortal(p, false, TransformBounds{}) }
        placedPortals.Add(p)
        progressed = true
      }
      if !progressed { break }
    }
    for i in 0 ... portals.Count {
      let p = portals[i]
      if placedPortals.Contains(p) { continue }
      if let anc = portalAnchor(sourceRoot, p) { hidePortal(p, true, portalAnchorBounds(p, anc)) }
      else { hidePortal(p, false, TransformBounds{}) }
    }
  }

  private func portalAnchor(sourceRoot Node, portal Node) Node? {
    guard let h = portal.PortalAnchor, let anc = h.AttachedNode() else { return nil }
    if anc.Retired || !ElementHandles.Owns(anc, h) { return nil }
    var cur = anc
    while true {
      if cur == portal || cur.PaintInputState != 0 { return nil }
      guard let parent = cur.Parent else { return cur == sourceRoot ? anc : nil }
      cur = parent
    }
  }

  private func portalAnchorBounds(p Node, anc Node) TransformBounds {
    guard let r = p.PortalBounds?.AnchorRect else { return TransformGeometry.BoundsToWindow(anc) }
    return TransformGeometry.BoundsToWindow(anc,
      anc.Rect.X + float32(r.X), anc.Rect.Y + float32(r.Y), float32(r.Width), float32(r.Height))
  }

  private func portalAnchorClipped(p Node, anc Node, b TransformBounds) bool {
    if p.PortalBounds?.HideWhenAnchorClipped != true { return false }
    var cur Node? = anc
    while let n = cur {
      if n.PortalAnchorClipped { return true }
      if n.IsPortal { break }
      cur = n.Parent
    }
    return TransformGeometry.VisibleBoundsToWindow(anc,
      ElementRect{ X: float64(b.X), Y: float64(b.Y), Width: float64(b.W), Height: float64(b.H) },
      float64(lastWidth), float64(lastHeight)) == nil
  }

  private func toRect(b TransformBounds) Rect -> Rect{ X: b.X, Y: b.Y, W: b.W, H: b.H }

  private func portalDepState(node Node, portal Node) int32 {
    var cur Node? = node
    while let n = cur {
      if n.IsPortal {
        if n == portal { return -1 }
        if !placedPortals.Contains(n) { return 0 }
        if n.PortalPlacementHidden { return -1 }
      }
      cur = n.Parent
    }
    return 1
  }

  private func hidePortal(p Node, resolved bool, b TransformBounds) {
    p.PortalAnchorResolved = resolved
    if resolved { p.PortalAnchorBounds = toRect(b) }
    p.PortalPlacementHidden = true
  }

  private func portalSideSpace(pl PortalPlacement, anc TransformBounds, b ElementRect) float32 {
    let side = int32(pl) / 3
    let sp = side == 0 ? float32(b.Y + b.Height) - anc.Y - anc.H : side == 1 ? anc.Y - float32(b.Y)
      : side == 2 ? float32(b.X + b.Width) - anc.X - anc.W : anc.X - float32(b.X)
    return sp < 0.0F ? 0.0F : MathF.Min(sp, side < 2 ? float32(b.Height) : float32(b.Width))
  }

  private func resolvePortalPlacement(
    p Node, anc TransformBounds, b ElementRect, des FlexSize) PortalPlacement {
    let ord = int32(p.PortalPlacement)
    let opp = PortalPlacement(ord + ((ord / 3) % 2 == 0 ? 3 : -3))
    let av = portalSideSpace(p.PortalPlacement, anc, b)
    return (ord < int32(PortalPlacement.RightStart) ? des.Height : des.Width) > av
      && portalSideSpace(opp, anc, b) > av ? opp : p.PortalPlacement
  }

  private func alignEdge(start float32, span float32, size float32, align int32) float32 ->
    align == 1 ? start + (span - size) * 0.5F : (align == 2 ? start + span - size : start)

  private func portalOrigin(p Node, pl PortalPlacement, anc TransformBounds, b ElementRect) Rect {
    let (pw, ph) = (p.LogicalLayout.Snapped.W, p.LogicalLayout.Snapped.H)
    let (side, align) = (int32(pl) / 3, int32(pl) % 3)
    let x = side < 2
      ? alignEdge(anc.X, anc.W, pw, p.Direction == Direction.RightToLeft && align != 1 ? 2 - align : align)
      : (side == 2 ? anc.X + anc.W : anc.X - pw)
    let y = side < 2 ? (side == 0 ? anc.Y + anc.H : anc.Y - ph) : alignEdge(anc.Y, anc.H, ph, align)
    let (l, t) = (float32(b.X), float32(b.Y))
    return Rect{
      X: l + clampPortalOrigin(x - l, pw, float32(b.Width)),
      Y: t + clampPortalOrigin(y - t, ph, float32(b.Height)),
    }
  }

  private func clampPortalOrigin(origin float32, size float32, avail float32) float32 ->
    size >= avail || origin < 0.0F ? 0.0F : MathF.Min(origin, avail - size)

  private func samePortalRect(l Rect, r TransformBounds) bool ->
    l.X == r.X && l.Y == r.Y && l.W == r.W && l.H == r.H

  private func ovDelta(a LayoutAlign, vis float32, tgt float32, len float32, off float32, rtl bool) float32 ->
    float32(Overlay.AlignOffset(a, float64(vis), float64(MathF.Max(0.0F, len + off)), rtl)
      - Overlay.AlignOffset(a, float64(tgt), float64(len), rtl))

  private func readCustomChildren(n Node, state CustomLayoutState, visual Rect, hidden bool) {
    let ov = state.Algorithm as Overlay
    let dk = ov == nil ? state.Algorithm as Dock : nil
    var (anyOff, lastVis) = (n.RetainedLayoutTransition?.HasSizeOffset == true, -1)
    for i in 0 ... state.Count {
      let cn = state.Children[i].Node
      if cn.Display == Display.None { continue }
      lastVis = i
      if cn.RetainedLayoutTransition?.HasSizeOffset == true { anyOff = true }
    }
    let canProj = !hidden && anyOff && (ov != nil || dk != nil) && TransitionPhase != LayoutTransitionPhase.StandaloneSizes
      && (HasWindowLayoutTransitions || standaloneTransitions)
    let inH = BoxGeometry.Inset(n, PhysicalEdge.Left) + BoxGeometry.Inset(n, PhysicalEdge.Right)
    let inV = BoxGeometry.Inset(n, PhysicalEdge.Top) + BoxGeometry.Inset(n, PhysicalEdge.Bottom)
    let (tw, th) = (MathF.Max(0.0F, n.LogicalLayout.Snapped.W - inH),
      MathF.Max(0.0F, n.LogicalLayout.Snapped.H - inV))
    let (vw, vh) = (MathF.Max(0.0F, visual.W - inH), MathF.Max(0.0F, visual.H - inV))
    let rtl = n.LogicalLayout.Direction == Direction.RightToLeft
    var (rl, rt, rr, rb) = (0.0F, 0.0F, vw - tw, vh - th)
    for i in 0 ... state.Count {
      let c = state.Children[i].Node
      var (px, py) = (0.0F, 0.0F)
      if canProj && c.Display != Display.None {
        let off = c.RetainedLayoutTransition?.SizeOffset ?? Vector2.Zero
        if let overlay = ov {
          LayoutTraits.TryGetNode(c, Overlay.Placement, out var p)
          let (ha, va) = (p.HorizontalAlign ?? overlay.HorizontalAlign, p.VerticalAlign ?? overlay.VerticalAlign)
          let (target, margin) = (c.LogicalLayout.Snapped, c.LogicalLayout.Margin)
          if Overlay.KeepsWidth(c, ha) { px = ovDelta(ha, vw, tw, target.W + margin.Sum(true), off.X, rtl) }
          py = ovDelta(va, vh, th, target.H + margin.Sum(false), off.Y, false)
        } else {
          let edge = LayoutTraits.TryGetNode(c, Dock.Edge, out var ex) ? ex
            : (dk!!.LastChildFill && i == lastVis ? DockEdge.Fill : DockEdge.Start)
          let phys = Dock.PhysicalEdge(edge, rtl)
          let atRight = phys == DockEdge.Right || (rtl && phys != DockEdge.Left
            && Overlay.KeepsWidth(c, LayoutAlign.Stretch))
          px = atRight ? rr - off.X : rl
          py = phys == DockEdge.Bottom ? rb - off.Y : rt
          if phys == DockEdge.Top { rt += off.Y }
          else if phys == DockEdge.Bottom { rb -= off.Y }
          else if phys == DockEdge.Left { rl += off.X }
          else if phys == DockEdge.Right { rr -= off.X }
        }
      }
      readRect(c, visual.X, visual.Y, hidden: hidden, projectedX: px, projectedY: py, idealX: px, idealY: py)
    }
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if !c.IsPortal && c.Position == PositionType.Absolute { readRect(c, visual.X, visual.Y, hidden: hidden) }
    }
  }

  private func childOverflows(n Node, c Node) bool ->
    (n.OverflowX == Overflow.Visible && (c.Rect.X < n.Rect.X || c.Rect.X + c.Rect.W > n.Rect.X + n.Rect.W))
      || (n.OverflowY == Overflow.Visible && (c.Rect.Y < n.Rect.Y || c.Rect.Y + c.Rect.H > n.Rect.Y + n.Rect.H))

  internal func readRect(
    n Node, originX float32, originY float32, placementX float32 = 0.0F, placementY float32 = 0.0F,
    hidden bool = false, projectedX float32 = 0.0F, projectedY float32 = 0.0F,
    idealX float32 = 0.0F, idealY float32 = 0.0F) bool {
    if !n.LogicalLayout.Valid && !hidden && n.Display != Display.None { return false }
    let (localX, localY) = (n.LogicalLayout.Snapped.X + placementX, n.LogicalLayout.Snapped.Y + placementY)
    if TransitionPhase == LayoutTransitionPhase.StandaloneSizes && n.RetainedLayoutTransition != nil {
      standaloneTransitions = true
    }
    let visual = LayoutTransitions.Resolve(n, originX + localX + projectedX, originY + localY + projectedY,
      localX, localY, n.LogicalLayout.Snapped.W, n.LogicalLayout.Snapped.H,
      TransitionPhase, projectedX, projectedY, idealX, idealY)
    let hiddenSub = hidden || n.Display == Display.None
    if pruneReadRect && !hiddenSub && n.LogicalLayout.RectSynced && projectedX == 0.0F && projectedY == 0.0F
      && n.Rect.X == visual.X && n.Rect.Y == visual.Y && n.Rect.W == visual.W && n.Rect.H == visual.H
      && n.PlacedScrollX == n.ScrollX && n.PlacedScrollY == n.ScrollY { return true }
    n.Rect = visual
    let editor = n.Kind == NodeKind.Editor
    ScrollState.RefreshAxes(n)
    if editor { ScrollState.SyncEditor(n) }
    else if n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll { measureScrollExtent(n) }
    n.PlacedScrollX = n.ScrollX
    n.PlacedScrollY = n.ScrollY
    if editor {
      if !LayoutOrigin.Baseline && TransitionPhase != LayoutTransitionPhase.Staged { n.EditorState?.AcceptPresentation() }
      readEditorSlotRects(n, hiddenSub)
      n.HitContained = true
      n.PaintContained = false
      clearCull(n)
      n.LogicalLayout.RectSynced = false
      return false
    }
    let media = n.Kind == NodeKind.Image || n.HasVectorState
    var syncable = !media && !hiddenSub && n.OverflowX != Overflow.Scroll && n.OverflowY != Overflow.Scroll
      && !n.HasVisualTransform && n.RetainedLayoutTransition == nil
      && !(n.Kind == NodeKind.Shape && n.ShapeVectorEffect == VectorEffect.NonScalingStroke)
    if media {
      for i in 0 ... n.Children.Count {
        if !n.Children[i].IsPortal { readRect(n.Children[i], visual.X, visual.Y, hidden: hiddenSub) }
      }
    } else if let state = CustomLayouts.State(n) {
      syncable = false
      readCustomChildren(n, state, visual, hiddenSub)
    } else if n.SolverMode == LayoutSolverMode.Sized {
      let (ix, iy) = (BoxGeometry.Inset(n, PhysicalEdge.Left), BoxGeometry.Inset(n, PhysicalEdge.Top))
      for i in 0 ... n.Children.Count {
        let c = n.Children[i]
        if !c.IsPortal && !readRect(c, visual.X + ix, visual.Y + iy, hidden: hiddenSub) { syncable = false }
      }
    } else {
      var ideal = false
      let proj = !hiddenSub && TransitionPhase != LayoutTransitionPhase.StandaloneSizes
        && (HasWindowLayoutTransitions || standaloneTransitions) && LayoutPlacement.NeedsProjection(n, ref ideal)
      var placement = proj ? LayoutPlacement(n) : LayoutPlacement{}
      var idealPl = ideal ? LayoutPlacement(n, true) : LayoutPlacement{}
      for i in 0 ... n.Children.Count {
        let c = n.Children[i]
        if c.IsPortal { continue }
        let off = proj ? placement.Next(c) : Vector2.Zero
        let iOff = ideal ? idealPl.Next(c) : off
        if !readRect(c, visual.X, visual.Y, hidden: hiddenSub,
          projectedX: off.X, projectedY: off.Y, idealX: iOff.X, idealY: iOff.Y) { syncable = false }
      }
    }
    refreshContainment(n, media)
    n.LogicalLayout.RectSynced = syncable
    return syncable
  }

  private func refreshContainment(n Node, media bool) {
    n.HitContained = !media && !(n.Kind == NodeKind.Shape && n.ShapeVectorEffect == VectorEffect.NonScalingStroke)
    if n.HitContained {
      for i in 0 ... n.Children.Count {
        let c = n.Children[i]
        if !c.IsPortal && (!c.HitContained || c.HasVisualTransform || childOverflows(n, c)) {
          n.HitContained = false
          break
        }
      }
    }
    n.PaintContained = computePaintContained(n)
    if !trySubtreeBounds(n) { clearCull(n) }
  }

  private func clearCull(n Node) {
    n.SubtreeCullable = false
    n.SubtreeChildBlocks = nil
    n.SubtreeHitBlocksValid = false
  }

  private func clipAxis(ref pos float32, ref len float32, lo float32, hi float32) bool {
    let (s, e) = (MathF.Max(pos, lo), MathF.Min(pos + len, hi))
    if e <= s { return false }
    pos = s
    len = e - s
    return true
  }

  private func trySubtreeBounds(n Node) bool {
    if n.Kind == NodeKind.Editor || n.Kind == NodeKind.Shape || n.HasVisualTransform
      || n.BackdropBlur > 0.0F || n.BlendMode != BlendMode.Normal
      || styleMaskHas(n.AppliedMask, StyleField.Shader) { return false }
    var own = n.Rect
    if n.BorderRadius.Value > 0.0F || n.BorderCornerMask != uint8(0) { own = inflateLayoutRect(own, 1.0F) }
    if n.HasOutlineState {
      own = inflateLayoutRect(own,
        MathF.Max(0.0F, n.OutlineOffset.Value) + MathF.Max(0.0F, n.OutlineWidth.Value) + 1.0F)
    }
    for i in 0 ... boxShadowCount(n.BoxShadows) {
      let sh = boxShadowAt(n.BoxShadows, i)
      if !Double.IsFinite(sh.OffsetX) || !Double.IsFinite(sh.OffsetY)
        || !Double.IsFinite(sh.Blur) || !Double.IsFinite(sh.Spread) { return false }
      if !sh.Inset && sh.Color.A > uint8(0) && sh.Blur >= 0.0 {
        let blur = float32(sh.Blur)
        let ext = (blur > 0.0F ? blur * 2.0F + 2.0F : 0.0F) + MathF.Max(0.0F, float32(sh.Spread))
        own = unionLayoutRect(own, inflateLayoutRect(Rect{
          X: n.Rect.X + float32(sh.OffsetX), Y: n.Rect.Y + float32(sh.OffsetY), W: n.Rect.W, H: n.Rect.H
        }, ext))
      }
    }
    if n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry {
      let fs = n.FontSize.Unit == LengthUnit.Px && finiteVulkanSceneValue(n.FontSize.Value)
        ? MathF.Max(0.0F, n.FontSize.Value) : 16.0F
      let pad = MathF.Max(4.0F, fs * 0.5F) + 2.0F + (n.HasTextStrokeState || n.HasTextShadowState
        ? textPaintPad(n.TextStrokeWidth.Value, n.TextShadows) : 0.0F)
      if n.SvgAlphabeticBaseline {
        let asc = fs * 1.25F
        own = unionLayoutRect(own, Rect{ X: n.Rect.X, Y: n.Rect.Y - asc, W: n.Rect.W, H: n.Rect.H + asc })
      }
      own = inflateLayoutRect(own, pad)
    }
    let (clipsX, clipsY) = (n.OverflowX != Overflow.Visible, n.OverflowY != Overflow.Visible)
    let children = n.Children
    let count = children.Count
    if !(clipsX && clipsY) {
      if n.ScrollX != 0.0F || n.ScrollY != 0.0F { return false }
      for i in 0 ... count {
        let c = children[i]
        if c.IsPortal || c.Display == Display.None { continue }
        if !c.SubtreeCullable || c.HasVisualTransform { return false }
        var cr = c.SubtreeBounds
        if clipsX && !clipAxis(ref cr.X, ref cr.W, n.Rect.X, n.Rect.X + n.Rect.W) { continue }
        if clipsY && !clipAxis(ref cr.Y, ref cr.H, n.Rect.Y, n.Rect.Y + n.Rect.H) { continue }
        own = unionLayoutRect(own, cr)
      }
    }
    var blocks ([]Rect)? = nil
    var allHit = true
    if count >= 32 {
      var canBlock = true
      for i in 0 ... count {
        let c = children[i]
        if c.IsPortal || c.zIndexValue != 0 || (c.Display != Display.None && !c.SubtreeCullable) {
          canBlock = false
          break
        }
        if c.Display != Display.None && (!c.HitContained || c.HasVisualTransform) { allHit = false }
      }
      if canBlock {
        let bc = (count + 31) >> 5
        let ex = n.SubtreeChildBlocks
        let arr = ex != nil && ex.Length == bc ? ex : [bc]Rect
        for b in 0 ... bc {
          var (hasAny, blk) = (false, Rect{ W: -1.0F, H: -1.0F })
          for i in (b << 5) ... Math.Min(count, (b << 5) + 32) {
            if children[i].Display == Display.None { continue }
            blk = hasAny ? unionLayoutRect(blk, children[i].SubtreeBounds) : children[i].SubtreeBounds
            hasAny = true
          }
          arr[b] = blk
        }
        blocks = arr
      }
    }
    n.SubtreeChildBlocks = blocks
    n.SubtreeHitBlocksValid = blocks != nil && allHit
    n.SubtreeBounds = own
    n.SubtreeCullable = true
    return true
  }

  private func inflateLayoutRect(r Rect, pad float32) Rect ->
    Rect{ X: r.X - pad, Y: r.Y - pad, W: r.W + pad + pad, H: r.H + pad + pad }

  private func unionLayoutRect(a Rect, b Rect) Rect {
    let (l, t) = (MathF.Min(a.X, b.X), MathF.Min(a.Y, b.Y))
    return Rect{ X: l, Y: t, W: MathF.Max(a.X + a.W, b.X + b.W) - l, H: MathF.Max(a.Y + a.H, b.Y + b.H) - t }
  }

  private func computePaintContained(n Node) bool {
    if n.HasOutlineState || boxShadowCount(n.BoxShadows) != 0 || n.HasTextShadowState || n.HasTextStrokeState
      || n.Kind == NodeKind.Shape || n.Kind == NodeKind.Editor || n.HasVisualTransform { return false }
    if n.OverflowX != Overflow.Visible && n.OverflowY != Overflow.Visible { return true }
    if n.ScrollX != 0.0F || n.ScrollY != 0.0F { return false }
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if !c.IsPortal && (!c.PaintContained || c.HasVisualTransform || childOverflows(n, c)) { return false }
    }
    return true
  }

  private func snapPlacement(origin float32, offset float32, density float32) float32 ->
    density > 0.0F ? float32(Math.Floor(float64((origin + offset) * density) + 0.5)) / density - origin : offset

  private func readEditorSlotRects(n Node, hidden bool, calculate bool = true) {
    let cw = TextEditorLayouts.For(n, BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n)).ParagraphWidth
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.IsPortal { continue }
      if !c.FlexMeasures.HasCommitted && !hidden {
        var req = Engine.RootRequest(
          c.EditorSlotBlock ? cw : Single.NaN, Single.NaN, Density, n.LogicalLayout.Direction)
        req.Baseline = true
        Engine.ArrangeSubtree(c, req)
      }
      guard let orig = TextEditorLayouts.SlotOrigin(n, c.EditorSlotKey) else {
        if c.Visibility != Visibility.Hidden {
          c.Visibility = Visibility.Hidden
          c.MarkSceneDirty()
        }
        continue
      }
      let wasVis = c.Visibility == Visibility.Visible
      c.Visibility = Visibility.Visible
      let (x, y, s) = (n.Rect.X + orig.X, n.Rect.Y + orig.Y, c.LogicalLayout.Snapped)
      if calculate || !wasVis || c.Rect.X != x + s.X || c.Rect.Y != y + s.Y || c.Rect.W != s.W || c.Rect.H != s.H {
        readRect(c, x, y, hidden: hidden)
        c.MarkSceneDirty()
      }
    }
  }

  private func measureScrollExtent(n Node) {
    if let ext = Virtualization.ContentExtent(n) {
      ScrollState.SetExtent(n, ext.Width, ext.Height)
      return
    }
    var (cw, ch) = (0.0F, 0.0F)
    let sized = n.SolverMode == LayoutSolverMode.Sized
    let (ix, iy) = sized ? (0.0F, 0.0F)
      : (BoxGeometry.Inset(n, PhysicalEdge.Left), BoxGeometry.Inset(n, PhysicalEdge.Top))
    let (w, h) = (BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
    let (rawW, rawH) = sized ? (w, h) : (w + n.LogicalLayout.Raw.W - n.LogicalLayout.Snapped.W,
      h + n.LogicalLayout.Raw.H - n.LogicalLayout.Snapped.H)
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.IsPortal || !c.LogicalLayout.Valid { continue }
      let (box, raw, margin) = (c.LogicalLayout.Snapped, c.LogicalLayout.Raw, c.LogicalLayout.Margin)
      cw = MathF.Max(cw, box.X + box.W - ix)
      ch = MathF.Max(ch, box.Y + box.H - iy)
      if c.Position == PositionType.Absolute { continue }
      if margin.Right > 0.0F { cw = MathF.Max(cw, w + snapLength(raw.X + raw.W + margin.Right - ix - rawW)) }
      if margin.Bottom > 0.0F { ch = MathF.Max(ch, h + snapLength(raw.Y + raw.H + margin.Bottom - iy - rawH)) }
    }
    ScrollState.SetExtent(n, cw, ch)
  }

  private func snapLength(v float32) float32 -> float32(FlexLayoutEngine.PixelRound(v, Density))
}

internal func clampOffset(v float32, max float32) float32 -> v < 0.0F ? 0.0F : (v > max ? max : v)

private func maxScrollAxis(n Node, v bool) float32 ->
  (v ? n.OverflowY : n.OverflowX) != Overflow.Scroll && n.Kind != NodeKind.Editor ? 0.0F
    : scrollRange(n, (v ? n.ContentH - scrollViewportHeight(n) : n.ContentW - scrollViewportWidth(n)))

internal func maxScrollX(n Node) float32 -> maxScrollAxis(n, false)
internal func maxScrollY(n Node) float32 -> maxScrollAxis(n, true)

internal func scrollRange(n Node, overflow float32) float32 {
  if overflow <= 0.0F { return 0.0F }
  let scale = TransformGeometry.PixelDensity(n)
  return MathF.Ceiling(overflow * scale) / scale
}

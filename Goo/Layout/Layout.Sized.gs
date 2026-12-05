package Goo

import System.Collections.Generic

internal partial class Layout {
  private let sizedNodes List[Node] = List[Node]()
  private var sizedRoot Node?
  private var sizedListDirty bool = true

  private func collectSized(node Node) {
    if node.IsPortal && !node.FlexMeasures.HasCommitted { return }
    if node.RetainedSizedState != nil { sizedNodes.Add(node) }
    let children = node.Children
    for i in 0 ... children.Count { collectSized(children[i]) }
  }

  internal func MarkPortalStructureDirty() { portalStructureDirty = true }

  internal func HasSized(root Node) bool {
    if SizedNodeState.ActiveCount == 0 {
      sizedNodes.Clear()
      sizedRoot = root
      sizedListDirty = false
      return false
    }
    if sizedListDirty || sizedRoot != root {
      sizedNodes.Clear()
      collectSized(root)
      sizedRoot = root
      sizedListDirty = false
    }
    return sizedNodes.Count != 0
  }

  internal func HasApplicationSized(root Node) bool {
    if !HasSized(root) { return false }
    for node in sizedNodes {
      if let state = node.RetainedSizedState && state.Dirty
        && LayoutOrigin.IsApplication(state.DirtyCause) { return true }
    }
    return false
  }

  internal func NeedsSizedRefresh(root Node) bool {
    if !HasSized(root) { return false }
    let scale = Density
    for node in sizedNodes {
      guard let state = node.RetainedSizedState else { continue }
      if node.Retired { continue }
      if state.Dirty || state.Width != BoxGeometry.LayoutWidth(node)
        || state.Height != BoxGeometry.LayoutHeight(node) || state.Scale != scale {
        return true
      }
      let children = node.Children
      for i in 0 ... children.Count {
        let child = children[i]
        if !child.IsPortal && !child.FlexMeasures.HasCommitted && child.Display != Display.None { return true }
      }
    }
    return false
  }

  internal func RefreshSized(root Node, rec Reconciler) {
    if !standalone {
      refreshSizedCore(root, rec)
      return
    }
    TransitionPhase = LayoutTransitionPhase.StandaloneSizes
    try {
      refreshSizedCore(root, rec)
      if standaloneTransitions {
        TransitionPhase = LayoutTransitionPhase.StandalonePositions
        RefreshRects(root)
      }
    } finally { TransitionPhase = LayoutTransitionPhase.Immediate }
  }

  private func refreshSizedCore(root Node, rec Reconciler) {
    if !HasSized(root) { return }
    let scale = Density
    var index = 0
    while index < sizedNodes.Count {
      let node = sizedNodes[index]
      index++
      if node.Retired { continue }
      guard let state = node.RetainedSizedState else { continue }
      let width = BoxGeometry.LayoutWidth(node)
      let height = BoxGeometry.LayoutHeight(node)
      let resized = state.Width != width || state.Height != height || state.Scale != scale
      if rec.CauseFilter == LayoutCause.Environment && state.Dirty
        && LayoutOrigin.IsApplication(state.DirtyCause) {
        arrangeSized(node)
        continue
      }
      if state.Dirty || resized {
        rec.BuildSized(node, LayoutSize(float64(width), float64(height)))
        rec.FlushStyles()
        let children = node.Children
        for i in 0 ... children.Count {
          collectSized(children[i])
        }
        lengthRoot = nil
        resolveLengths(root, CustomLayouts.ViewportWidth, CustomLayouts.ViewportHeight)
        state.Width = width
        state.Height = height
        state.Scale = scale
      }
      arrangeSized(node)
    }
    if (rec.Effects & ReconcileEffects.Structure) != ReconcileEffects.None {
      scrollListDirty = true
      sizedListDirty = true
      lengthRoot = nil
    }
  }

  private func arrangeSized(node Node, hidden bool = false) {
    if !node.LogicalLayout.Valid { return }
    let width = BoxGeometry.ContentWidth(node, true)
    let height = BoxGeometry.ContentHeight(node, true)
    let x = node.Rect.X + BoxGeometry.Inset(node, PhysicalEdge.Left)
    let y = node.Rect.Y + BoxGeometry.Inset(node, PhysicalEdge.Top)
    let state = node.RetainedSizedState!!
    let resized = state.ContentWidth != width || state.ContentHeight != height
    for i in 0 ... node.Children.Count {
      let child = node.Children[i]
      if child.IsPortal { continue }
      if !hidden && (resized || !child.FlexMeasures.HasCommitted) {
        let request = Engine.RootRequest(width, height, Density, child.Direction)
        Engine.ArrangeSubtree(child, request)
      }
      readRect(child, x, y, hidden: hidden)
    }
    state.ContentWidth = width
    state.ContentHeight = height
    if node.OverflowX == Overflow.Scroll || node.OverflowY == Overflow.Scroll {
      measureScrollExtent(node)
    }
  }
}

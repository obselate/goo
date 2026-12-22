package Goo

import System.Collections.Generic

internal partial class Layout {
  private let sizedNodes List[Node] = List[Node]()
  private var sizedRoot Node?
  private var sizedListDirty bool = true

  private func collectSized(node Node) {
    if node.IsPortal && !node.FlexMeasures.HasCommitted { return }
    if node.SolverMode == LayoutSolverMode.Sized && node.RetainedSizedState != nil
      && !sizedNodes.Contains(node) {
      sizedNodes.Add(node)
    }
    let children = node.Children
    for i in 0 ... children.Count { collectSized(children[i]) }
  }

  internal func HasSized(root Node) bool {
    if SizedNodeState.ActiveCount == 0 {
      if sizedNodes.Count != 0 { sizedNodes.Clear() }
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
    for i in 0 ... sizedNodes.Count {
      let node = sizedNodes[i]
      if !node.Retired {
        if let state = node.RetainedSizedState && state.Dirty
          && LayoutOrigin.IsApplication(state.DirtyCause) { return true }
      }
    }
    return false
  }

  internal func NeedsSizedRefresh(root Node) bool {
    if !HasSized(root) { return false }
    let scale = Density
    for i in 0 ... sizedNodes.Count {
      let node = sizedNodes[i]
      if node.Retired || !node.LogicalLayout.Valid { continue }
      guard let state = node.RetainedSizedState else { continue }
      let cw = BoxGeometry.ContentWidth(node, true)
      let ch = BoxGeometry.ContentHeight(node, true)
      if state.Dirty || state.Width != cw || state.Height != ch || state.Scale != scale {
        return true
      }
      let children = node.Children
      for ci in 0 ... children.Count {
        let child = children[ci]
        if !child.IsPortal && !child.FlexMeasures.HasCommitted && child.Display != Display.None { return true }
      }
    }
    return false
  }

  internal func RefreshSized(root Node, rec Reconciler) bool {
    if !standalone { return refreshSizedCore(root, rec) }
    TransitionPhase = LayoutTransitionPhase.StandaloneSizes
    try {
      let arranged = refreshSizedCore(root, rec)
      if standaloneTransitions {
        TransitionPhase = LayoutTransitionPhase.StandalonePositions
        RefreshRects(root)
      }
      return arranged
    } finally { TransitionPhase = LayoutTransitionPhase.Immediate }
  }

  private func refreshSizedCore(root Node, rec Reconciler) bool {
    if !HasSized(root) { return false }
    let scale = Density
    var anyWork = false
    var index = 0
    while index < sizedNodes.Count {
      let node = sizedNodes[index]
      index++
      if node.Retired || !node.LogicalLayout.Valid { continue }
      guard let state = node.RetainedSizedState else { continue }
      let cw = BoxGeometry.ContentWidth(node, true)
      let ch = BoxGeometry.ContentHeight(node, true)
      let resized = state.Width != cw || state.Height != ch || state.Scale != scale
      if rec.CauseFilter == LayoutCause.Environment && state.Dirty
        && LayoutOrigin.IsApplication(state.DirtyCause) {
        if arrangeSized(node, resized) { anyWork = true }
        continue
      }
      if state.Dirty || resized {
        let rebuilt = rec.BuildSized(node, LayoutSize(float64(cw), float64(ch)), state.Dirty)
        if rebuilt {
          rec.FlushStyles()
          let children = node.Children
          for i in 0 ... children.Count { collectSized(children[i]) }
          if LengthDeclarations.Active {
            lengthRoot = nil
            resolveLengths(root, CustomLayouts.ViewportWidth, CustomLayouts.ViewportHeight)
          }
          anyWork = true
        }
        state.Width = cw
        state.Height = ch
        state.Scale = scale
      }
      if arrangeSized(node, resized) { anyWork = true }
    }
    if (rec.Effects & ReconcileEffects.Structure) != ReconcileEffects.None {
      scrollListDirty = true
      sizedListDirty = true
      if LengthDeclarations.Active { lengthRoot = nil }
    }
    return anyWork
  }

  private func arrangeSized(node Node, resized bool, hidden bool = false) bool {
    if !node.LogicalLayout.Valid { return false }
    let cw = BoxGeometry.ContentWidth(node, true)
    let ch = BoxGeometry.ContentHeight(node, true)
    let x = node.Rect.X + BoxGeometry.Inset(node, PhysicalEdge.Left)
    let y = node.Rect.Y + BoxGeometry.Inset(node, PhysicalEdge.Top)
    var arranged = false
    for i in 0 ... node.Children.Count {
      let child = node.Children[i]
      if child.IsPortal { continue }
      if !hidden && (resized || !child.FlexMeasures.HasCommitted) {
        let request = Engine.RootRequest(cw, ch, Density, child.Direction)
        Engine.ArrangeSubtree(child, request)
        arranged = true
      }
      let _ = readRect(child, x, y, hidden: hidden)
    }
    if arranged {
      refreshContainment(node, false)
      var anc = node.Parent
      while let parent = anc {
        parent.SubtreeCullable = false
        parent.LogicalLayout.RectSynced = false
        anc = parent.Parent
      }
    }
    if node.OverflowX == Overflow.Scroll || node.OverflowY == Overflow.Scroll {
      measureScrollExtent(node)
    }
    return arranged
  }
}

package Goo

import System.Collections.Generic

internal class Stacking {
  shared {
    private func clearOrder(n Node) {
      if let rare = n.RareStyle {
        rare.StackingOrder = nil
        NodeRareStyle.Prune(n)
      }
    }

    internal func Remove(n Node) {
      clearOrder(n)
      n.zIndexValue = 0
      n.StackingChildren = false
      n.HasZIndex = false
    }

    internal func Children(n Node) IList[Node] ->
      n.StackingChildren ? (n.RareStyle?.StackingOrder ?? rebuild(n)) : n.Children

    internal func GetZIndex(n Node) int32 -> n.HasZIndex ? n.zIndexValue : 0

    internal func SetZIndex(n Node, value int32) {
      if GetZIndex(n) == value { return }
      n.zIndexValue = value
      n.HasZIndex = value != 0
      InvalidateChild(n)
    }

    internal func InvalidateChild(n Node) {
      if let parent = n.Parent { InvalidateStructure(parent) }
      if n.IsPortal { Portals.InvalidateStacking(n) }
    }

    internal func InvalidateStructure(parent Node) {
      parent.MarkSceneDirty()
      parent.StackingChildren = true
      clearOrder(parent)
    }

    private func rebuild(parent Node) IList[Node] {
      let count = parent.Children.Count
      var active = false
      for i in 0 ... count {
        if parent.Children[i].ZIndex != 0 {
          active = true
          break
        }
      }
      if !active {
        parent.StackingChildren = false
        return parent.Children
      }
      let ordered = List[Node](count)
      for i in 0 ... count { ordered.Add(parent.Children[i]) }
      for i in 1 ... ordered.Count {
        let child = ordered[i]
        var j = i
        while j > 0 && ordered[j - 1].ZIndex > child.ZIndex {
          ordered[j] = ordered[j - 1]
          j--
        }
        ordered[j] = child
      }
      NodeRareStyle.Ensure(parent).StackingOrder = ordered
      return ordered
    }
  }
}

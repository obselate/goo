package Goo

import System.Collections.Generic

internal class Stacking {
  shared {
    internal func Remove(n Node) {
      if let rare = n.RareStyle {
        rare.StackingOrder = nil
        NodeRareStyle.Prune(n)
      }
      n.zIndexValue = 0
      n.StackingChildren = false
      n.HasZIndex = false
    }

    internal func Children(n Node) IList[Node] {
      if !n.StackingChildren {
        return n.Children
      }
      if let ordered = n.RareStyle?.StackingOrder {
        return ordered
      }
      return rebuild(n)
    }

    internal func GetZIndex(n Node) int32 -> n.HasZIndex ? n.zIndexValue : 0

    internal func SetZIndex(n Node, value int32) {
      if GetZIndex(n) == value {
        return
      }
      n.zIndexValue = value
      n.HasZIndex = value != 0
      InvalidateChild(n)
    }

    internal func InvalidateChild(n Node) {
      if let parent = n.Parent {
        invalidate(parent)
      }
      if n.IsPortal {
        Portals.InvalidateStacking(n)
      }
    }

    internal func InvalidateStructure(parent Node) {
      invalidate(parent)
    }

    private func invalidate(parent Node) {
      parent.MarkSceneDirty()
      parent.StackingChildren = true
      if let rare = parent.RareStyle {
        rare.StackingOrder = nil
        NodeRareStyle.Prune(parent)
      }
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
      for i in 0 ... count {
        ordered.Add(parent.Children[i])
      }
      var i int32 = 1
      while i < ordered.Count {
        let child = ordered[i]
        var j = i
        while j > 0 && ordered[j - 1].ZIndex > child.ZIndex {
          ordered[j] = ordered[j - 1]
          j--
        }
        ordered[j] = child
        i++
      }
      NodeRareStyle.Ensure(parent).StackingOrder = ordered
      return ordered
    }
  }
}

package Goo

import System
import System.Collections.Generic

internal class CellOwnership {
  shared {
    internal func ForCallback(node Node) Cell? -> node.CallbackOwner ?? Nearest(node)

    /// Offers an error of code that draws or lays out this node to the nearest OnError.
    internal func CatchError(node Node, error Exception) bool {
      let owner = ForCallback(node)
      return owner?.CatchError(error, owner!!) != nil
    }

    internal func Nearest(node Node) Cell? {
      var current Node? = node
      while let value = current {
        if let owner = renderingCell(value) { return owner }
        current = value.Parent
      }
      return nil
    }

    internal func Within(root Node?, target Node) Cell? {
      if root == nil { return nil }
      var current = target
      var owner Cell?
      while true {
        owner ??= renderingCell(current)
        if current == root { return target.CallbackOwner ?? owner }
        guard let parent = current.Parent && parent.Children.Contains(current) else { return nil }
        current = parent
      }
    }

    // Event routes retain their ancestry even if a callback changes the live tree.
    internal func InRoute(route List[NodeMount], index int32) Cell? {
      if let owner = route[index].Captured?.CallbackOwner { return owner }
      var i = index
      while i >= 0 {
        if let node = route[i].Captured, let owner = renderingCell(node) { return owner }
        i--
      }
      return nil
    }

    internal func CaptureRoute(route List[NodeMount], owners List[Cell?]) {
      owners.Clear()
      var owner Cell?
      for mount in route {
        if let node = mount.Current {
          owner = renderingCell(node) ?? owner
          owners.Add(node.CallbackOwner ?? owner)
        } else { owners.Add(owner) }
      }
    }

    private func renderingCell(node Node) Cell? {
      var owner = node.Fiber
      while let child = owner?.directChild { owner = child }
      return owner
    }
  }
}

package Goo

import System
import System.Collections.Generic

internal partial class Reconciler {
  private var recyclingRow bool

  private func recycleVirtualRow(state VirtualNodeState, blob Blob) Node? {
    if blob.Kind != BlobKind.Container { return nil }
    let wrapper = cast[Element](blob)
    let children = wrapper.GetChildren()
    if children.Count != 1 { return nil }
    let content = children[0]
    if content.Kind == BlobKind.VirtualRetained { return nil }
    let type = if content.Kind == BlobKind.Cell { cast[CellElement](content).CellType } else { content.GetType() }
    guard let root = state.TakeRecycledRow(type) else { return nil }
    let previous = recyclingRow
    recyclingRow = true
    try {
      activateRecycledTree(root)
      return Diff(root, blob)
    } catch (_ Exception) {
      NodeLifecycle.DisposeTree(root)
      rethrow
    } finally {
      recyclingRow = previous
    }
  }

  private func activateRecycledTree(n Node) {
    if !n.TryBeginRebind() { throw InvalidOperationException("Node mount generation is exhausted") }
    Res.Invalidate(n, true)
    for i in 0 ... n.Children.Count {
      activateRecycledTree(n.Children[i])
    }
  }

  private func retireVirtualNode(state VirtualNodeState, node Node, firstError Exception?) Exception? {
    let storage = state.CaptureRetirement(node)
    try {
      NodeLifecycle.DisposeTree(node)
      if let row = storage { state.Quarantine(row) }
    } catch (error Exception) {
      return firstError ?? error
    }
    return firstError
  }

  private func retireVirtualRows(state VirtualNodeState, nodes []?Node, count int32, extra List[Node]? = nil) Exception? {
    var firstError Exception?
    if let buffer = nodes {
      for i in 0 ... count {
        firstError = retireVirtualNode(state, buffer[i], firstError)
      }
    }
    if let list = extra {
      for i in 0 ... list.Count {
        firstError = retireVirtualNode(state, list[i], firstError)
      }
    }
    return firstError
  }
}

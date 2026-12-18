package Goo

import System

internal partial class Reconciler {
  private var recyclingRow bool

  private func recycleVirtualRow(state VirtualNodeState, blob Blob) Node? {
    if blob.Kind != BlobKind.Container { return nil }
    let children = cast[Element](blob).GetChildren()
    if children.Count != 1 || children[0].Kind == BlobKind.VirtualRetained { return nil }
    let content = children[0]
    let type = content.Kind == BlobKind.Cell ? content.DeclaredCellType : content.GetType()
    guard let root = state.TakeRecycledRow(type) else { return nil }
    let prev = recyclingRow
    recyclingRow = true
    try {
      activateRecycledTree(root)
      return Diff(root, blob)
    } catch (_ Exception) {
      NodeLifecycle.DisposeTree(root)
      rethrow
    } finally { recyclingRow = prev }
  }

  private func activateRecycledTree(n Node) {
    if !n.TryBeginRebind() { throw InvalidOperationException("Node mount generation is exhausted") }
    Res.Invalidate(n, true)
    for i in 0 ... n.Children.Count { activateRecycledTree(n.Children[i]) }
  }
}

package Goo

import System
import System.Collections.Generic

internal partial class Reconciler {
  private func syncElementHandle(n Node, handle ElementHandle?) {
    pendingHandleMoves?.Remove(n)
    if let next = handle && next.AttachedNode() != n && styleRetryRoot != nil {
      var cur = next.AttachedNode()
      while let src = cur {
        if src == styleRetryRoot {
          ElementHandles.Detach(n)
          (pendingHandleMoves ??= Dictionary[Node, ElementHandle]())[n] = next
          return
        }
        cur = src.Parent
      }
    }
    ElementHandles.Bind(n, handle, Owner)
  }

  private func flushHandleMoves() {
    guard let pending = pendingHandleMoves else { return }
    for (node, handle) in pending {
      if !node.Retired { ElementHandles.Bind(node, handle, Owner) }
    }
    pending.Clear()
  }

  private func retireOne(virtual VirtualNodeState?, node Node, err Exception?) Exception? {
    let storage = virtual?.CaptureRetirement(node)
    try {
      NodeLifecycle.DisposeTree(node)
      if let row = storage { virtual!!.Quarantine(row) }
    } catch (e Exception) { return err ?? e }
    return err
  }

  private func retireNodes(virtual VirtualNodeState?, nodes []?Node, count int32,
    extra List[Node]? = nil) Exception? {
    var err Exception?
    if let buf = nodes { for i in 0 ... count { err = retireOne(virtual, buf[i], err) } }
    if let list = extra { for i in 0 ... list.Count { err = retireOne(virtual, list[i], err) } }
    return err
  }

  private func rollbackReplacements(replacements List[ChildDiffReplacement]?) {
    guard let list = replacements else { return }
    for r in list {
      try {
        r.Replacement.Fiber = nil
        r.Old.Fiber = r.Cell
        r.Old.Key = r.OldKey
        r.Old.Retired = r.OldRetired
        r.Cell.outputKey = r.OldOutputKey
        if let mounted = r.OldMountedNode { r.Cell.AttachMount(mounted, r.OldMountedOwner) }
        else {
          r.Cell.mountedNode = nil
          r.Cell.mountedOwner = r.OldMountedOwner
        }
        r.Cell.RefreshDirectMounts(r.Old)
        var child = r.Cell.directChild
        while let desc = child {
          desc.MarkDirtyFromInput()
          child = desc.directChild
        }
        r.Cell.RestoreDirtyAndSubmit()
      } catch (_ Exception) { }
      try { NodeLifecycle.DisposeTree(r.Replacement) } catch (_ Exception) { }
      try { if let h = r.OldHandle { ElementHandles.Bind(r.Old, h, Owner) } } catch (_ Exception) { }
    }
  }

  private func rollbackHandleReplacements(replacements List[ChildDiffHandleReplacement]?) {
    guard let list = replacements else { return }
    for r in list {
      try {
        if let cur = r.OldHandle.AttachedNode() && cur != r.Old { ElementHandles.Detach(cur) }
        ElementHandles.Bind(r.Old, r.OldHandle, Owner)
      } catch (_ Exception) { }
    }
  }
}

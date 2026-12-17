package Goo

import System
import System.Collections.Generic
import System.Numerics

internal class DiagnosticHitIndex {
  private let nodes List[NodeMount] = List[NodeMount]()
  private let bounds []Vector4

  internal init(root Node) {
    if let overlay = Portals.Overlay(root) {
      let portals = Stacking.Children(overlay)
      for var i = portals.Count; i > 0; i-- {
        if Portals.Presented(portals[i - 1]) { collect(portals[i - 1]) }
      }
    }
    collect(root)
    bounds = [nodes.Count * 4]Vector4
    if nodes.Count > 0 { build(0, nodes.Count, 1) }
  }

  private func collect(n Node) {
    if n.Retired || n.PaintInputHidden { return }
    let children = Stacking.Children(n)
    for var i = children.Count; i > 0; i-- {
      if !children[i - 1].IsPortal { collect(children[i - 1]) }
    }
    if n.HitTestSelf { nodes.Add(NodeMount(n)) }
  }

  private func build(start int32, end int32, index int32) Vector4 {
    if end - start == 1 {
      guard let n = nodes[start].Current else { return Vector4.Zero }
      var current Node? = n
      var transformed = false
      while let ancestor = current {
        transformed = transformed || ancestor.HasVisualTransform
        if ancestor.IsPortal { break }
        current = ancestor.Parent
      }
      let mapped = TransformGeometry.BoundsToWindow(n)
      bounds[index] = if transformed || (n.Kind == NodeKind.Shape && n.ShapeVectorEffect == VectorEffect.NonScalingStroke) {
        Vector4(Single.NegativeInfinity, Single.NegativeInfinity, Single.PositiveInfinity, Single.PositiveInfinity)
      } else { Vector4(mapped.X, mapped.Y, mapped.X + mapped.W, mapped.Y + mapped.H) }
    } else {
      let middle = start + (end - start) / 2
      let left = build(start, middle, index * 2)
      let right = build(middle, end, index * 2 + 1)
      bounds[index] = Vector4(MathF.Min(left.X, right.X), MathF.Min(left.Y, right.Y),
        MathF.Max(left.Z, right.Z), MathF.Max(left.W, right.W))
    }
    return bounds[index]
  }

  internal func Hit(x float32, y float32) Node? -> if nodes.Count == 0 { nil } else { find(0, nodes.Count, 1, x, y) }

  private func find(start int32, end int32, index int32, x float32, y float32) Node? {
    let box = bounds[index]
    if !(x >= box.X && y >= box.Y && x < box.Z && y < box.W) { return nil }
    if end - start == 1 {
      guard let n = nodes[start].Current else { return nil }
      let point = TransformGeometry.WindowToNode(n, x, y)
      if !point.Valid || !hitsMapped(n, point.X, point.Y) { return nil }
      var current Node? = n
      var child Node? = nil
      while let ancestor = current {
        let mapped = TransformGeometry.WindowToNode(ancestor, x, y)
        if !mapped.Valid || !hitCanTraverseMapped(ancestor, mapped.X, mapped.Y) { return nil }
        if child != nil {
          if !hitCanTraverseChildrenMapped(ancestor, mapped.X, mapped.Y) { return nil }
        }
        if ancestor.IsPortal { break }
        child = ancestor
        current = ancestor.Parent
      }
      return n
    }
    let middle = start + (end - start) / 2
    if let hit = find(start, middle, index * 2, x, y) { return hit }
    return find(middle, end, index * 2 + 1, x, y)
  }
}

private func hitWithinMapped(n Node, x float32, y float32) bool {
  if n.PaintInputHidden { return false }
  if n.Kind == NodeKind.Shape && n.ShapeVectorEffect == VectorEffect.NonScalingStroke {
    let extent = ShapeGeometry.StrokeExtent(n, n.ShapeStrokeWidth.PxValue)
    return x >= n.Rect.X - extent && y >= n.Rect.Y - extent
      && x < n.Rect.X + n.Rect.W + extent && y < n.Rect.Y + n.Rect.H + extent
  }
  return n.Rect.Contains(x, y)
}

private func clipPathContains(n Node, x float32, y float32) bool {
  if !n.HasClipPath { return true }
  guard let clip = ClipPaths.Get(n) else { return true }
  if x < n.Rect.X || y < n.Rect.Y || x >= n.Rect.X + n.Rect.W || y >= n.Rect.Y + n.Rect.H {
    return false
  }
  let mapping = PathGeometry.Map(clip.Path, clip.Fit, n.Rect.X, n.Rect.Y, n.Rect.W, n.Rect.H)
  if !mapping.Valid || mapping.ScaleX == 0.0F || mapping.ScaleY == 0.0F { return false }
  return PathGeometry.For(clip.Path).Contains(
    (x - mapping.TranslateX) / mapping.ScaleX,
    (y - mapping.TranslateY) / mapping.ScaleY,
    clip.FillRule)
}

private func hitCanTraverseMapped(n Node, x float32, y float32) bool {
  if n.Retired || n.PaintInputHidden { return false }
  if n.HitContained && !n.Rect.Contains(x, y) { return false }
  if n.HasClipPath && !clipPathContains(n, x, y) { return false }
  if n.OverflowX != Overflow.Visible && (x < n.Rect.X || x >= n.Rect.X + n.Rect.W) {
    return false
  }
  return !(n.OverflowY != Overflow.Visible && (y < n.Rect.Y || y >= n.Rect.Y + n.Rect.H))
}

private func hitCanTraverseChildrenMapped(n Node, x float32, y float32) bool {
  if n.OverflowX != Overflow.Visible && n.OverflowY != Overflow.Visible
    && !BoxGeometry.ContainsRounded(n, x, y) { return false }
  let left = BoxGeometry.ContentLeft(n)
  let top = BoxGeometry.ContentTop(n)
  if verticalScrollbarGutter(n) > 0.0F
    && x >= left + scrollViewportWidth(n) {
      return false
    }
  if horizontalScrollbarGutter(n) > 0.0F
    && y >= top + scrollViewportHeight(n) {
      return false
    }
  if n.Kind != NodeKind.Editor { return true }
  return x >= left && x < left + scrollViewportWidth(n)
    && y >= top && y < top + scrollViewportHeight(n)
}

private func hitsMapped(n Node, x float32, y float32) bool {
  if !hitWithinMapped(n, x, y) || !n.HitTestSelf {
    return false
  }
  return if n.Kind == NodeKind.Shape { ShapeGeometry.HitTest(n, x, y) } else { BoxGeometry.ContainsRounded(n, x, y) }
}

internal func hitTopmost(root Node, x float32, y float32, semantics AccessibilityManager? = nil) Node? {
  if let overlay = Portals.Overlay(root) {
    let portals = Stacking.Children(overlay)
    for var i = portals.Count; i > 0; i-- {
      let portal = portals[i - 1]
      if Portals.Presented(portal) {
        if let hit = hitTreeTopmost(portal, x, y, semantics) { return hit }
      }
    }
  }
  return hitTreeTopmost(root, x, y, semantics)
}

private func hitTreeTopmost(root Node, x float32, y float32, semantics AccessibilityManager?) Node? {
  let point = TransformGeometry.Unmap(root, x, y)
  if !point.Valid || !hitCanTraverseMapped(root, point.X, point.Y) {
    return nil
  }
  if hitCanTraverseChildrenMapped(root, point.X, point.Y) {
    let content = TransformGeometry.ContentPoint(root, point.X, point.Y)
    if !content.Valid { return nil }
    let children = Stacking.Children(root)
    let blocks = if root.Kind != NodeKind.Editor && root.SubtreeHitBlocksValid
      && Object.ReferenceEquals(children, root.Children) {
      root.SubtreeChildBlocks
    } else { nil }
    if blocks != nil && blocks.Length == ((children.Count + 31) >> 5) {
      for var b = blocks.Length; b > 0; b-- {
        let blk = blocks[b - 1]
        if blk.W < 0.0F || !blk.Contains(content.X, content.Y) { continue }
        let blockStart = (b - 1) << 5
        let blockEnd = Math.Min(children.Count, b << 5)
        for var i = blockEnd; i > blockStart; i-- {
          let child = children[i - 1]
          if let hit = hitTreeTopmost(child, content.X, content.Y, semantics) { return hit }
        }
      }
    } else {
      for var i = children.Count; i > 0; i-- {
        let child = children[i - 1]
        if !child.IsPortal {
          let childPoint = root.Kind == NodeKind.Editor && child.EditorSlotBlock
            ? TransformGeometry.ContentPoint(root, point.X, point.Y, true) : content
          if childPoint.Valid {
            if let hit = hitTreeTopmost(child, childPoint.X, childPoint.Y, semantics) { return hit }
          }
        }
      }
    }
  }
  if let manager = semantics {
    if manager.DiagnosticNodeFor(root) == nil || !hitWithinMapped(root, point.X, point.Y) { return nil }
    return root.Kind == NodeKind.Shape && !ShapeGeometry.HitTest(root, point.X, point.Y) ? nil : root
  }
  return hitsMapped(root, point.X, point.Y) ? root : nil
}

internal func hitActivate(root Node?, target Node) bool {
  guard let tree = root else { return false }
  return if !canReceiveInput(target) { false } else { hitFire(target, CellOwnership.Within(tree, target)) }
}

// Append the committed path from the root to the topmost node.
internal func hitChainInto(n Node, x float32, y float32, sink List[NodeMount]) {
  if let overlay = Portals.Overlay(n) {
    let portals = Stacking.Children(overlay)
    for var i = portals.Count; i > 0; i-- {
      let portal = portals[i - 1]
      let start = sink.Count
      if Portals.Presented(portal) && appendHitChain(portal, x, y, sink) {
        prependPortalAncestors(portal, start, sink)
        return
      }
      while sink.Count > start { sink.RemoveAt(sink.Count - 1) }
    }
  }
  appendHitChain(n, x, y, sink)
}

private func prependPortalAncestors(portal Node, start int32, sink List[NodeMount]) {
  var current = portal.Parent
  while let ancestor = current {
    sink.Insert(start, NodeMount(ancestor))
    current = ancestor.Parent
  }
}

private func appendHitChain(n Node, x float32, y float32, sink List[NodeMount]) bool {
  let point = TransformGeometry.Unmap(n, x, y)
  if !point.Valid || !hitCanTraverseMapped(n, point.X, point.Y) { return false }
  let start = sink.Count
  sink.Add(NodeMount(n))
  if hitCanTraverseChildrenMapped(n, point.X, point.Y) {
    let content = TransformGeometry.ContentPoint(n, point.X, point.Y)
    if !content.Valid {
      sink.RemoveAt(start)
      return false
    }
    let children = Stacking.Children(n)
    let blocks = if n.Kind != NodeKind.Editor && n.SubtreeHitBlocksValid
      && Object.ReferenceEquals(children, n.Children) {
      n.SubtreeChildBlocks
    } else { nil }
    if blocks != nil && blocks.Length == ((children.Count + 31) >> 5) {
      for var b = blocks.Length; b > 0; b-- {
        let blk = blocks[b - 1]
        if blk.W < 0.0F || !blk.Contains(content.X, content.Y) { continue }
        let blockStart = (b - 1) << 5
        let blockEnd = Math.Min(children.Count, b << 5)
        for var i = blockEnd; i > blockStart; i-- {
          let child = children[i - 1]
          if appendHitChain(child, content.X, content.Y, sink) { return true }
        }
      }
    } else {
      for var i = children.Count; i > 0; i-- {
        let child = children[i - 1]
        if child.IsPortal { continue }
        let childPoint = n.Kind == NodeKind.Editor && child.EditorSlotBlock
          ? TransformGeometry.ContentPoint(n, point.X, point.Y, true) : content
        if childPoint.Valid && appendHitChain(child, childPoint.X, childPoint.Y, sink) { return true }
      }
    }
  }
  if hitsMapped(n, point.X, point.Y) { return true }
  sink.RemoveAt(start)
  return false
}

internal func hasActivation(n Node) bool -> n.HasClickHandler

private func hitFire(n Node, owner Cell?) bool {
  var fired = false
  if let onClick = n.OnClick {
    CallbackDispatch.Invoke(onClick, owner)
    fired = true
  }
  if let onClickAsync = n.OnClickAsync {
    CallbackDispatch.InvokeAsync(onClickAsync, owner)
    fired = true
  }
  return fired
}

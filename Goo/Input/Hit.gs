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
    for var i = children.Count; i > 0; i-- { if !children[i - 1].IsPortal { collect(children[i - 1]) } }
    if n.HitTestSelf { nodes.Add(NodeMount(n)) }
  }

  private func build(start int32, end int32, idx int32) Vector4 {
    if end - start == 1 {
      guard let n = nodes[start].Current else { return Vector4.Zero }
      var cur Node? = n
      var inf = n.Kind == NodeKind.Shape && n.ShapeVectorEffect == VectorEffect.NonScalingStroke
      while let anc = cur && !inf {
        if anc.HasVisualTransform { inf = true }
        if anc.IsPortal { break }
        cur = anc.Parent
      }
      let m = TransformGeometry.BoundsToWindow(n)
      bounds[idx] = inf
        ? Vector4(Single.NegativeInfinity, Single.NegativeInfinity,
          Single.PositiveInfinity, Single.PositiveInfinity)
        : Vector4(m.X, m.Y, m.X + m.W, m.Y + m.H)
    } else {
      let mid = start + (end - start) / 2
      let (l, r) = (build(start, mid, idx * 2), build(mid, end, idx * 2 + 1))
      bounds[idx] = Vector4(MathF.Min(l.X, r.X), MathF.Min(l.Y, r.Y),
        MathF.Max(l.Z, r.Z), MathF.Max(l.W, r.W))
    }
    return bounds[idx]
  }

  internal func Hit(x float32, y float32) Node? -> nodes.Count == 0 ? nil : find(0, nodes.Count, 1, x, y)

  private func find(start int32, end int32, idx int32, x float32, y float32) Node? {
    let box = bounds[idx]
    if !(x >= box.X && y >= box.Y && x < box.Z && y < box.W) { return nil }
    if end - start > 1 {
      let mid = start + (end - start) / 2
      return find(start, mid, idx * 2, x, y) ?? find(mid, end, idx * 2 + 1, x, y)
    }
    guard let n = nodes[start].Current else { return nil }
    let pt = TransformGeometry.WindowToNode(n, x, y)
    if !pt.Valid || !hitsMapped(n, pt.X, pt.Y) { return nil }
    var cur Node? = n
    var hasChild = false
    while let anc = cur {
      let m = TransformGeometry.WindowToNode(anc, x, y)
      if !m.Valid || !hitCanTraverseMapped(anc, m.X, m.Y)
        || (hasChild && !hitCanTraverseChildrenMapped(anc, m.X, m.Y)) { return nil }
      if anc.IsPortal { break }
      hasChild = true
      cur = anc.Parent
    }
    return n
  }
}

private func hitWithinMapped(n Node, x float32, y float32) bool {
  if n.PaintInputHidden { return false }
  if n.Kind == NodeKind.Shape && n.ShapeVectorEffect == VectorEffect.NonScalingStroke {
    let e = ShapeGeometry.StrokeExtent(n, n.ShapeStrokeWidth.PxValue)
    return x >= n.Rect.X - e && y >= n.Rect.Y - e
      && x < n.Rect.X + n.Rect.W + e && y < n.Rect.Y + n.Rect.H + e
  }
  return n.Rect.Contains(x, y)
}

private func clipPathContains(n Node, x float32, y float32) bool {
  guard let clip = n.HasClipPath ? ClipPaths.Get(n) : nil else { return true }
  if !n.Rect.Contains(x, y) { return false }
  let m = PathGeometry.Map(clip.Path, clip.Fit, n.Rect.X, n.Rect.Y, n.Rect.W, n.Rect.H)
  return m.Valid && m.ScaleX != 0.0F && m.ScaleY != 0.0F
    && PathGeometry.For(clip.Path).Contains((x - m.TranslateX) / m.ScaleX,
      (y - m.TranslateY) / m.ScaleY, clip.FillRule)
}

private func hitCanTraverseMapped(n Node, x float32, y float32) bool ->
  !n.Retired && !n.PaintInputHidden && (!n.HitContained || n.Rect.Contains(x, y))
    && (!n.HasClipPath || clipPathContains(n, x, y))
    && (n.OverflowX == Overflow.Visible || (x >= n.Rect.X && x < n.Rect.X + n.Rect.W))
    && (n.OverflowY == Overflow.Visible || (y >= n.Rect.Y && y < n.Rect.Y + n.Rect.H))

private func hitCanTraverseChildrenMapped(n Node, x float32, y float32) bool {
  if n.OverflowX != Overflow.Visible && n.OverflowY != Overflow.Visible
    && !BoxGeometry.ContainsRounded(n, x, y) { return false }
  let (l, t, vw, vh) = (BoxGeometry.ContentLeft(n), BoxGeometry.ContentTop(n),
    scrollViewportWidth(n), scrollViewportHeight(n))
  if (verticalScrollbarGutter(n) > 0.0F && x >= l + vw)
    || (horizontalScrollbarGutter(n) > 0.0F && y >= t + vh) { return false }
  return n.Kind != NodeKind.Editor || (x >= l && x < l + vw && y >= t && y < t + vh)
}

private func hitsMapped(n Node, x float32, y float32) bool ->
  hitWithinMapped(n, x, y) && n.HitTestSelf
    && (n.Kind == NodeKind.Shape ? ShapeGeometry.HitTest(n, x, y) : BoxGeometry.ContainsRounded(n, x, y))

private func hitWalk(n Node, x float32, y float32, sink List[NodeMount]?, sem AccessibilityManager?) Node? {
  let pt = TransformGeometry.Unmap(n, x, y)
  if !pt.Valid || !hitCanTraverseMapped(n, pt.X, pt.Y) { return nil }
  let start = sink?.Count ?? 0
  sink?.Add(NodeMount(n))
  if hitCanTraverseChildrenMapped(n, pt.X, pt.Y) {
    let content = TransformGeometry.ContentPoint(n, pt.X, pt.Y)
    if !content.Valid {
      sink?.RemoveAt(start)
      return nil
    }
    let kids = Stacking.Children(n)
    let blocks = n.Kind != NodeKind.Editor && n.SubtreeHitBlocksValid
      && Object.ReferenceEquals(kids, n.Children) ? n.SubtreeChildBlocks : nil
    if blocks != nil && blocks.Length == ((kids.Count + 31) >> 5) {
      for var b = blocks.Length; b > 0; b-- {
        let blk = blocks[b - 1]
        if blk.W < 0.0F || !blk.Contains(content.X, content.Y) { continue }
        for var i = Math.Min(kids.Count, b << 5); i > ((b - 1) << 5); i-- {
          if let hit = hitWalk(kids[i - 1], content.X, content.Y, sink, sem) { return hit }
        }
      }
    } else {
      for var i = kids.Count; i > 0; i-- {
        let child = kids[i - 1]
        if child.IsPortal { continue }
        let cp = n.Kind == NodeKind.Editor && child.EditorSlotBlock
          ? TransformGeometry.ContentPoint(n, pt.X, pt.Y, true) : content
        if cp.Valid { if let hit = hitWalk(child, cp.X, cp.Y, sink, sem) { return hit } }
      }
    }
  }
  if let mgr = sem {
    return mgr.DiagnosticNodeFor(n) != nil && hitWithinMapped(n, pt.X, pt.Y)
      && (n.Kind != NodeKind.Shape || ShapeGeometry.HitTest(n, pt.X, pt.Y)) ? n : nil
  }
  if hitsMapped(n, pt.X, pt.Y) { return n }
  sink?.RemoveAt(start)
  return nil
}

internal func hitTopmost(root Node, x float32, y float32, sem AccessibilityManager? = nil) Node? {
  if let overlay = Portals.Overlay(root) {
    let portals = Stacking.Children(overlay)
    for var i = portals.Count; i > 0; i-- {
      let p = portals[i - 1]
      if Portals.Presented(p) { if let hit = hitWalk(p, x, y, nil, sem) { return hit } }
    }
  }
  return hitWalk(root, x, y, nil, sem)
}

internal func hitChainInto(n Node, x float32, y float32, sink List[NodeMount]) {
  if let overlay = Portals.Overlay(n) {
    let portals = Stacking.Children(overlay)
    for var i = portals.Count; i > 0; i-- {
      let p = portals[i - 1]
      let start = sink.Count
      if Portals.Presented(p) && hitWalk(p, x, y, sink, nil) != nil {
        var cur = p.Parent
        while let anc = cur {
          sink.Insert(start, NodeMount(anc))
          cur = anc.Parent
        }
        return
      }
      if sink.Count > start { sink.RemoveRange(start, sink.Count - start) }
    }
  }
  let _ = hitWalk(n, x, y, sink, nil)
}

// Cuts the path at the first disabled node, which blocks only the click of the nodes above it.
// Returns false when a disabled portal or a focus scope keeps all input.
internal func cutDisabled(root Node, path List[NodeMount], out disabled Node?) bool {
  disabled = nil
  if path.Count == 0 { return true }
  guard let top = path[path.Count - 1].Current && (!root.HasFocusScopes || FocusScopes.Allows(root, top)) else {
    return false
  }
  for i in 0 ... path.Count {
    guard let n = path[i].Current else { return false }
    if !n.Disabled { continue }
    for j in i ... path.Count {
      guard let d = path[j].Current else { return false }
      if d.FocusScopeBoundary || d.IsPortal { return false }
    }
    disabled = top
    path.RemoveRange(i, path.Count - i)
    break
  }
  return true
}

internal func hasActivation(n Node) bool -> n.HasClickHandler

internal func hitActivate(root Node?, target Node) bool {
  guard let tree = root && canReceiveInput(target) else { return false }
  let owner = CellOwnership.Within(tree, target)
  if let h = target.OnClick { CallbackDispatch.Invoke(h, owner) }
  if let h = target.OnClickAsync { CallbackDispatch.InvokeAsync(h, owner) }
  return target.OnClick != nil || target.OnClickAsync != nil
}

internal func isInteractiveContent(n Node) bool -> n.HasClickHandler || n.Focusable

private func takesPointer(t Text?) bool -> t != nil && (t.Selectable || t.LinkSpans != nil)

internal func resolvedHitTestSelf(b Blob, focusable bool, entries StyleEntries?,
  hover StyleEntries?, active StyleEntries?) bool {
  guard let el = b as Element? else { return focusable }
  if el.HasAuthoredHitTestSelf { return el.AuthoredHitTestSelf }
  return focusable || hover != nil || active != nil
    || el.HasAuthoredFocusable && takesPointer(el as Text?)
    || b.Kind == BlobKind.Button || b.Kind == BlobKind.TextEntry || b.Kind == BlobKind.TextEditor
    || (b.Kind == BlobKind.Container && (el.Rare?.ContainerDragsWindow ?? false))
    || el.OnClick != nil || el.OnClickAsync != nil || el.OnPointerDown != nil || el.OnPointerMove != nil
    || el.OnPointerUp != nil || el.OnPointerCancel != nil || el.OnPointerDrag != nil
    || el.OnPointerEnter != nil || el.OnPointerLeave != nil || el.OnWheel != nil
    || (el.HasSparseInputState && (DragDropMetadata.HasBlobBindings(b) || GestureMetadata.Get(b) != nil))
    || inputStyleRequiresHitTest(entries, b.Kind == BlobKind.Virtual)
}

internal func inputStyleRequiresHitTest(entries StyleEntries?, defaultScroll bool = false) bool {
  guard let values = entries else { return defaultScroll }
  let m = values.FieldMask
  if !styleMaskHas(m, StyleField.Cursor) && !styleMaskHas(m, StyleField.OverflowX)
    && !styleMaskHas(m, StyleField.OverflowY) { return defaultScroll }
  let defOv = defaultScroll ? Overflow.Scroll : Overflow.Visible
  var (cursor, ox, oy) = (Cursor.Default, defOv, defOv)
  var c = values.Cursor()
  while c.MoveNext() {
    switch c.Current.Field {
      case StyleField.Cursor: cursor = Cursor(int32(c.Current.A))
      case StyleField.OverflowX: ox = Overflow(int32(c.Current.A))
      case StyleField.OverflowY: oy = Overflow(int32(c.Current.A))
      case _: { }
    }
  }
  return cursor != Cursor.Default || ox == Overflow.Scroll || oy == Overflow.Scroll
}

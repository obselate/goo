package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Text

internal shared class SelectableText {
  internal func Set(n Node, anchor int32, caret int32) bool {
    let (a, c) = (Math.Clamp(anchor, 0, n.Content.Length), Math.Clamp(caret, 0, n.Content.Length))
    if n.Anchor != a || n.Caret != c {
      n.Anchor = a
      n.Caret = c
      n.BumpScenePaintVersion()
    }
    return true
  }

  internal func Line(n Node, offset int32) TextRange {
    let cl = Math.Clamp(offset, 0, n.Content.Length)
    var (s, e) = (cl, cl)
    while s > 0 && n.Content[s - 1] != '\n' { s-- }
    while e < n.Content.Length && n.Content[e] != '\n' { e++ }
    return TextRange(s, e - s)
  }

  internal func ClickRange(n Node, offset int32, clicks int32) TextRange ->
    clicks >= 3 ? Line(n, offset) : TextSelectionRanges.Word(n.Content, offset)

  internal func Pointer(n Node, x float32, y float32, extend bool, clicks int32, origin TextRange?) bool {
    TextGeometryQueries.Prepare(n)
    if !TextGeometryQueries.PositionAt(n, inputSubPt(x, y), TextCoordinateSpace.Element, out var pos) {
      return false
    }
    n.CaretAffinity = pos.Affinity
    if clicks < 2 { return Set(n, extend ? n.Anchor : pos.Offset, pos.Offset) }
    let r = ClickRange(n, pos.Offset, clicks)
    if !extend { return Set(n, r.Start, r.Start + r.Length) }
    let sel = TextSelectionRanges.Extend(origin ?? TextRange(n.Anchor, 0), r)
    return Set(n, sel.Anchor.Offset, sel.Active.Offset)
  }

  internal func Execute(n Node, cmd TextCommand) bool {
    let ext = cmd.ExtendSelection
    if cmd.Kind == TextCommandKind.MoveUp || cmd.Kind == TextCommandKind.MoveDown
      || cmd.Kind == TextCommandKind.PageUp || cmd.Kind == TextCommandKind.PageDown {
      TextGeometryQueries.Prepare(n)
      if !TextGeometryQueries.CaretRect(n, TextPosition(n.Caret, n.CaretAffinity),
        TextCoordinateSpace.Element, out var r) { return false }
      let up = cmd.Kind == TextCommandKind.MoveUp || cmd.Kind == TextCommandKind.PageUp
      let dy = cmd.Kind == TextCommandKind.PageUp || cmd.Kind == TextCommandKind.PageDown
        ? float64(n.Rect.H) : r.Height
      return Pointer(n, float32(r.X), float32(r.Y + r.Height * 0.5 + (up ? -dy : dy)), ext, 1, nil)
    }
    if cmd.Kind == TextCommandKind.MoveLeft || cmd.Kind == TextCommandKind.MoveRight {
      let left = cmd.Kind == TextCommandKind.MoveLeft
      let off = !ext && n.Anchor != n.Caret
        ? (left ? Math.Min(n.Anchor, n.Caret) : Math.Max(n.Anchor, n.Caret))
        : Edit.StepGrapheme(n.Content, n.Caret, left ? -1 : 1)
      return Set(n, ext ? n.Anchor : off, off)
    }
    let before = EditState{ Text: n.Content, Anchor: n.Anchor, Caret: n.Caret }
    let line = Line(n, cmd.Kind == TextCommandKind.SelectLine ? (cmd.Position?.Offset ?? n.Caret) : n.Caret)
    let res EditState? = switch cmd.Kind {
      case TextCommandKind.SelectAll: Edit.SelectAll(before)
      case TextCommandKind.MoveWordLeft: Edit.WordLeft(before, ext)
      case TextCommandKind.MoveWordRight: Edit.WordRight(before, ext)
      case TextCommandKind.MoveDocumentStart: Edit.Home(before, ext)
      case TextCommandKind.MoveDocumentEnd: Edit.End(before, ext)
      case TextCommandKind.MoveLineStart:
        EditState{ Text: n.Content, Anchor: ext ? n.Anchor : line.Start, Caret: line.Start }
      case TextCommandKind.MoveLineEnd:
        EditState{ Text: n.Content, Anchor: ext ? n.Anchor : line.Start + line.Length,
          Caret: line.Start + line.Length }
      case TextCommandKind.SelectWord: Edit.SelectWordAt(before, cmd.Position?.Offset ?? n.Caret)
      case TextCommandKind.SelectLine:
        EditState{ Text: n.Content, Anchor: line.Start, Caret: line.Start + line.Length }
      case _: nil
    }
    return if let r = res { Set(n, r.Anchor, r.Caret) } else { false }
  }

  internal func ScopeFor(tree Node, target Node) Node {
    var boundary = FocusScopes.TraversalRoot(tree)
    var scroll Node?
    var cur Node? = target
    while let n = cur {
      if inputSubIsScrollable(n) { scroll = n }
      if n == tree || inputSubStopBoundary(n) {
        boundary = n
        break
      }
      cur = n.Parent
    }
    return scroll ?? boundary
  }

  internal func GapScopeAt(tree Node, pressChain List[NodeMount], wy float32) Node? {
    for i in pressChain.Count ... 0 {
      guard let leaf = pressChain[i - 1].Current else { continue }
      let (region, nodes) = (ScopeFor(tree, leaf), List[Node]())
      CollectNodes(region, nodes)
      for n in nodes {
        if let b = visibleBounds(region, n) && wy >= b.Y - 32.0F && wy <= b.W + 32.0F { return region }
      }
      return nil
    }
    return nil
  }

  internal func CollectNodes(region Node, dst List[Node]) {
    dst.Clear()
    collect(region, region, dst)
  }

  private func collect(region Node, n Node, dst List[Node]) {
    if n.Retired || n.Disabled || n.PaintInputState != 0 || n.PortalPlacementHidden
      || (n != region && inputSubStopBoundary(n)) { return }
    if n.Kind == NodeKind.Text && n.Selectable && canReceiveInput(n) { dst.Add(n) }
    for child in n.Children { collect(region, child, dst) }
  }

  private func visibleBounds(region Node, n Node) Vector4? {
    let bx = TransformGeometry.BoundsToWindow(n)
    var (l, t, r, b) = (bx.X, bx.Y, bx.X + bx.W, bx.Y + bx.H)
    var cur = n.Parent
    while let anc = cur {
      if anc.OverflowX != Overflow.Visible || anc.OverflowY != Overflow.Visible {
        let ab = TransformGeometry.BoundsToWindow(anc)
        if anc.OverflowX != Overflow.Visible {
          l = MathF.Max(l, ab.X)
          r = MathF.Min(r, ab.X + ab.W)
        }
        if anc.OverflowY != Overflow.Visible {
          t = MathF.Max(t, ab.Y)
          b = MathF.Min(b, ab.Y + ab.H)
        }
      }
      if anc == region { break }
      cur = anc.Parent
    }
    return b > t && (bx.W > 0.0F ? r > l : r >= l) ? Vector4(l, t, r, b) : nil
  }

  internal func HitEndpoint(region Node, nodes List[Node], anchorIdx int32, wx float32, wy float32,
    out hitIdx int32, out pos TextPosition) bool {
    hitIdx = -1
    pos = TextPosition{}
    if nodes.Count == 0 { return false }
    var (direct, band, above, below) = (-1, -1, -1, -1)
    var (directBox, bandBox) = (Vector4.Zero, Vector4.Zero)
    var (bandDx, aboveDy, belowDy) = (Single.MaxValue, Single.MaxValue, Single.MaxValue)
    for i in 0 ... nodes.Count {
      guard let box = visibleBounds(region, nodes[i]) else { continue }
      if wy >= box.Y && wy <= box.W {
        if wx >= box.X && wx <= box.Z {
          direct = i
          directBox = box
        }
        let dx = wx < box.X ? box.X - wx : wx > box.Z ? wx - box.Z : 0.0F
        if dx < bandDx {
          bandDx = dx
          band = i
          bandBox = box
        }
      } else if wy > box.W {
        above = i
        aboveDy = wy - box.W
      } else if wy < box.Y && below < 0 {
        below = i
        belowDy = box.Y - wy
      }
    }
    let resolved = direct >= 0 ? direct : band
    if resolved >= 0 {
      hitIdx = resolved
      let (target, box) = (nodes[resolved], direct >= 0 ? directBox : bandBox)
      let cx = Math.Clamp(wx, box.X, box.Z)
      let cy = box.Y + 0.5F <= box.W - 0.5F ? Math.Clamp(wy, box.Y + 0.5F, box.W - 0.5F)
        : (box.Y + box.W) * 0.5F
      TextGeometryQueries.Prepare(target)
      if !inputSubLocalPt(target, cx, cy, out var local)
        || !TextGeometryQueries.PositionAt(target, local, TextCoordinateSpace.Element, out pos) {
        pos = TextPosition(0, TextAffinity.Downstream)
      }
      return true
    }
    let pickAbove = above >= 0 && (below < 0 || (anchorIdx >= 0 ? anchorIdx <= above : aboveDy <= belowDy))
    hitIdx = pickAbove ? above : below >= 0 ? below : 0
    pos = pickAbove ? TextPosition(nodes[hitIdx].Content.Length, TextAffinity.Upstream)
      : TextPosition(0, TextAffinity.Downstream)
    return true
  }

  internal func SeparatorBetween(prev Node, curr Node) string {
    let ancs = List[Node]()
    var cur Node? = prev
    while let n = cur {
      ancs.Add(n)
      cur = n.Parent
    }
    cur = curr
    while let n = cur {
      if let p = n.Parent {
        let idx = ancs.IndexOf(p)
        if idx > 0 {
          let pb = ancs[idx - 1]
          let row = p.FlexDirection == FlexDirection.Row || p.FlexDirection == FlexDirection.RowReverse
          let ov = n.Rect.Y < pb.Rect.Y + pb.Rect.H - 0.5F && pb.Rect.Y < n.Rect.Y + n.Rect.H - 0.5F
          return row && ov ? "\t" : "\n"
        }
      }
      cur = n.Parent
    }
    return "\n"
  }
}

internal sealed class SelectableRangeState {
  private var scopeM NodeMount
  private var anchorM NodeMount
  private var activeM NodeMount
  private var anchorPos TextPosition
  private var activePos TextPosition
  internal var OriginRange TextRange
  private let selectedMounts List[NodeMount] = List[NodeMount]()
  private let scratch List[Node] = List[Node]()

  internal prop AnchorNode Node? { get -> anchorM.Current }
  internal prop IsMultiNode bool {
    get -> scopeM.Current != nil && anchorM.Current != nil
      && activeM.Current != nil && anchorM.Current != activeM.Current
  }
  internal prop HasSelection bool {
    get -> scopeM.Current != nil && anchorM.Current != nil
      && activeM.Current != nil && GetSelectedText().Length > 0
  }

  private func setEndpoints(sc Node, anchor Node, active Node, aPos TextPosition, cPos TextPosition) {
    scopeM = NodeMount(sc)
    anchorM = NodeMount(anchor)
    activeM = NodeMount(active)
    anchorPos = aPos
    activePos = cPos
  }

  private func clearMounts(except Node? = nil) {
    for m in selectedMounts {
      if let n = m.Current && n != except && n.Selectable { SelectableText.Set(n, 0, 0) }
    }
    selectedMounts.Clear()
    scopeM = NodeMount{}
    anchorM = NodeMount{}
    activeM = NodeMount{}
  }

  internal func TrackSingle(tree Node?, target Node) {
    if !target.Selectable { return }
    if target.Anchor == target.Caret {
      Clear()
      return
    }
    clearMounts(target)
    setEndpoints(tree != nil ? SelectableText.ScopeFor(tree, target) : target, target, target,
      TextPosition(target.Anchor, target.AnchorAffinity), TextPosition(target.Caret, target.CaretAffinity))
    selectedMounts.Add(NodeMount(target))
  }

  internal func Clear() {
    clearMounts()
    anchorPos = TextPosition{}
    activePos = TextPosition{}
    OriginRange = TextRange{}
  }

  internal func CollapseToFocused(n Node) -> clearMounts(n)

  internal func Prune(root Node?) {
    if selectedMounts.Count == 0 && scopeM.Current == nil { return }
    guard let tree = root, let region = scopeM.Current, let a = anchorM.Current, let c = activeM.Current
      && containsPath(tree, region) && containsPath(tree, a) && containsPath(tree, c) else {
      Clear()
      return
    }
    for i in selectedMounts.Count ... 0 {
      if let n = selectedMounts[i - 1].Current && containsPath(tree, n) { continue }
      selectedMounts.RemoveAt(i - 1)
    }
  }

  internal func RetainsInteraction(root Node) bool {
    if FocusScopes.Contains(root, anchorM.Current) || FocusScopes.Contains(root, activeM.Current) { return true }
    for m in selectedMounts { if FocusScopes.Contains(root, m.Current) { return true } }
    return false
  }

  internal func BeginPress(tree Node, target Node, lx float32, ly float32, extend bool, clicks int32) bool {
    let region = SelectableText.ScopeFor(tree, target)
    if let anchor = anchorM.Current && extend && scopeM.Current == region {
      let wp = TransformGeometry.NodeToWindow(target, target.Rect.X + lx, target.Rect.Y + ly)
      if wp.Valid { return ExtendAt(region, anchor, wp.X, wp.Y, clicks) }
    }
    Clear()
    if !SelectableText.Pointer(target, lx, ly, extend, clicks, nil) { return false }
    setEndpoints(region, target, target, TextPosition(target.Anchor, target.AnchorAffinity),
      TextPosition(target.Caret, target.CaretAffinity))
    OriginRange = inputSubSpan(target.Anchor, target.Caret)
    if target.Anchor != target.Caret { selectedMounts.Add(NodeMount(target)) }
    return true
  }

  internal func FindGapAnchor(region Node, px float32, py float32) Node? {
    SelectableText.CollectNodes(region, scratch)
    return SelectableText.HitEndpoint(region, scratch, -1, px, py, out var idx, out _) ? scratch[idx] : nil
  }

  internal func StartFromGap(region Node, px float32, py float32, clicks int32) Node? {
    SelectableText.CollectNodes(region, scratch)
    if !SelectableText.HitEndpoint(region, scratch, -1, px, py, out var idx, out var pos) { return nil }
    Clear()
    let target = scratch[idx]
    setEndpoints(region, target, target, pos, pos)
    OriginRange = clicks >= 2 ? SelectableText.ClickRange(target, pos.Offset, clicks) : TextRange(pos.Offset, 0)
    target.AnchorAffinity = pos.Affinity
    target.CaretAffinity = pos.Affinity
    SelectableText.Set(target, pos.Offset, pos.Offset)
    return target
  }

  internal func ExtendAt(region Node, anchor Node, wx float32, wy float32, clicks int32) bool {
    SelectableText.CollectNodes(region, scratch)
    if scratch.Count == 0 { return false }
    if anchorM.Current != anchor || scopeM.Current != region {
      scopeM = NodeMount(region)
      anchorM = NodeMount(anchor)
      anchorPos = TextPosition(anchor.Anchor, anchor.AnchorAffinity)
      OriginRange = inputSubSpan(anchor.Anchor, anchor.Caret)
    }
    let aIdx = scratch.IndexOf(anchor)
    if aIdx < 0 || !SelectableText.HitEndpoint(region, scratch, aIdx, wx, wy, out var hIdx, out var pos) {
      return false
    }
    let changed = activeM.Current != scratch[hIdx] || activePos != pos
    activeM = NodeMount(scratch[hIdx])
    activePos = pos
    return applyRange(scratch, aIdx, hIdx, clicks) || changed
  }

  internal func DragTo(region Node, wx float32, wy float32, clicks int32) bool ->
    anchorM.Current != nil && ExtendAt(region, anchorM.Current!!, wx, wy, clicks)

  internal func SelectAllInScope(tree Node, focused Node) bool {
    let region = SelectableText.ScopeFor(tree, focused)
    SelectableText.CollectNodes(region, scratch)
    if scratch.Count <= 1 {
      Clear()
      return SelectableText.Set(focused, 0, focused.Content.Length)
    }
    let last = scratch[scratch.Count - 1]
    setEndpoints(region, scratch[0], last, TextPosition(0, TextAffinity.Downstream),
      TextPosition(last.Content.Length, TextAffinity.Upstream))
    OriginRange = TextRange(0, 0)
    return applyRange(scratch, 0, scratch.Count - 1, 1)
  }

  private func collectEndpoints(out aIdx int32, out cIdx int32) bool {
    aIdx = -1
    cIdx = -1
    guard let region = scopeM.Current, let a = anchorM.Current, let c = activeM.Current else { return false }
    SelectableText.CollectNodes(region, scratch)
    aIdx = scratch.IndexOf(a)
    cIdx = scratch.IndexOf(c)
    return aIdx >= 0 && cIdx >= 0
  }

  internal func GetSelectedText() string {
    if let a = anchorM.Current && a == activeM.Current && a.Selectable {
      return TextInput.SliceClamped(a.Content, a.Anchor, a.Caret)
    }
    if !collectEndpoints(out var aIdx, out var cIdx) { return "" }
    let (lo, hi, sb) = (Math.Min(aIdx, cIdx), Math.Max(aIdx, cIdx), StringBuilder())
    var prev Node?
    for i in lo ... (hi + 1) {
      let n = scratch[i]
      let (from, to) = (Math.Min(n.Anchor, n.Caret), Math.Max(n.Anchor, n.Caret))
      if n.Content.Length > 0 && from == to && (i == lo || i == hi) { continue }
      if let p = prev { sb.Append(SelectableText.SeparatorBetween(p, n)) }
      if to > from { sb.Append(n.Content, from, to - from) }
      prev = n
    }
    return sb.ToString()
  }

  internal func SummarySelection() TextSelection {
    let text = GetSelectedText()
    let hasEnds = collectEndpoints(out var aIdx, out var cIdx)
    let back = hasEnds && aIdx > cIdx
    return TextSelection{
      Anchor: TextPosition(back ? text.Length : 0, hasEnds ? anchorPos.Affinity : TextAffinity.Downstream),
      Active: TextPosition(back ? 0 : text.Length, hasEnds ? activePos.Affinity : TextAffinity.Upstream),
    }
  }

  private func applyRange(nodes List[Node], aIdx int32, cIdx int32, clicks int32) bool {
    let (lo, hi) = (Math.Min(aIdx, cIdx), Math.Max(aIdx, cIdx))
    var changed = false
    for m in selectedMounts {
      guard let old = m.Current else { continue }
      let idx = nodes.IndexOf(old)
      if idx < lo || idx > hi {
        if old.Anchor != 0 || old.Caret != 0 { changed = true }
        SelectableText.Set(old, 0, 0)
      }
    }
    selectedMounts.Clear()
    if aIdx == cIdx {
      let n = nodes[aIdx]
      let (pa, pc) = (n.Anchor, n.Caret)
      if clicks >= 2 {
        let sel = TextSelectionRanges.Extend(OriginRange, SelectableText.ClickRange(n, activePos.Offset, clicks))
        SelectableText.Set(n, sel.Anchor.Offset, sel.Active.Offset)
      } else { SelectableText.Set(n, anchorPos.Offset, activePos.Offset) }
      n.AnchorAffinity = anchorPos.Affinity
      n.CaretAffinity = activePos.Affinity
      if n.Anchor != n.Caret { selectedMounts.Add(NodeMount(n)) }
      return changed || n.Anchor != pa || n.Caret != pc
    }
    let (fwd, first, last) = (aIdx < cIdx, nodes[lo], nodes[hi])
    let edge = clicks >= 2 ? SelectableText.ClickRange(fwd ? last : first, activePos.Offset, clicks)
      : TextRange(activePos.Offset, 0)
    changed = setAndTrack(first, fwd ? (clicks >= 2 ? OriginRange.Start : anchorPos.Offset)
      : first.Content.Length, fwd ? first.Content.Length : edge.Start) || changed
    for i in (lo + 1) ... hi {
      let len = nodes[i].Content.Length
      changed = setAndTrack(nodes[i], fwd ? 0 : len, fwd ? len : 0) || changed
    }
    return setAndTrack(last, fwd ? 0 : (clicks >= 2 ? OriginRange.Start + OriginRange.Length
      : anchorPos.Offset), fwd ? edge.Start + edge.Length : 0) || changed
  }

  private func setAndTrack(n Node, anchor int32, caret int32) bool {
    let ch = n.Anchor != Math.Clamp(anchor, 0, n.Content.Length)
      || n.Caret != Math.Clamp(caret, 0, n.Content.Length)
    SelectableText.Set(n, anchor, caret)
    selectedMounts.Add(NodeMount(n))
    return ch
  }
}

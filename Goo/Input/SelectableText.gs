package Goo

import System
import System.Collections.Generic
import System.Text

internal class SelectableText {
  shared {
    internal func Set(n Node, anchor int32, caret int32) bool {
      let nextAnchor = Math.Clamp(anchor, 0, n.Content.Length)
      let nextCaret = Math.Clamp(caret, 0, n.Content.Length)
      if n.Anchor != nextAnchor || n.Caret != nextCaret {
        n.Anchor = nextAnchor
        n.Caret = nextCaret
        n.BumpScenePaintVersion()
      }
      return true
    }

    internal func Line(n Node, offset int32) TextRange {
      var start = Math.Clamp(offset, 0, n.Content.Length)
      var end = start
      while start > 0 && n.Content[start - 1] != '\n' { start-- }
      while end < n.Content.Length && n.Content[end] != '\n' { end++ }
      return TextRange(start, end - start)
    }

    internal func Pointer(n Node, x float32, y float32, extend bool, clicks int32, origin TextRange?) bool {
      TextGeometryQueries.Prepare(n)
      if !TextGeometryQueries.PositionAt(n, Point{X: float64(x), Y: float64(y)}, TextCoordinateSpace.Element, out var position) { return false }
      n.CaretAffinity = position.Affinity
      if clicks >= 2 {
        let selectedRange = clicks >= 3 ? Line(n, position.Offset) : TextSelectionRanges.Word(n.Content, position.Offset)
        if extend {
          let selected = TextSelectionRanges.Extend(origin ?? TextRange(n.Anchor, 0), selectedRange)
          return Set(n, selected.Anchor.Offset, selected.Active.Offset)
        }
        return Set(n, selectedRange.Start, selectedRange.Start + selectedRange.Length)
      }
      return Set(n, extend ? n.Anchor : position.Offset, position.Offset)
    }

    internal func Execute(n Node, command TextCommand) bool {
      let before = EditState{Text: n.Content, Anchor: n.Anchor, Caret: n.Caret}
      let extend = command.ExtendSelection
      var after = before
      if command.Kind == TextCommandKind.MoveUp || command.Kind == TextCommandKind.MoveDown
        || command.Kind == TextCommandKind.PageUp || command.Kind == TextCommandKind.PageDown {
        TextGeometryQueries.Prepare(n)
        if !TextGeometryQueries.CaretRect(n, TextPosition{Offset: n.Caret, Affinity: n.CaretAffinity}, TextCoordinateSpace.Element, out var rect) { return false }
        let up = command.Kind == TextCommandKind.MoveUp || command.Kind == TextCommandKind.PageUp
        let page = command.Kind == TextCommandKind.PageUp || command.Kind == TextCommandKind.PageDown
        let delta = page ? float64(n.Rect.H) : rect.Height
        return Pointer(n, float32(rect.X), float32(rect.Y + rect.Height * 0.5 + (up ? -delta : delta)), extend, 1, nil)
      }
      switch command.Kind {
        case TextCommandKind.SelectAll { after = Edit.SelectAll(before) }
        case TextCommandKind.MoveWordLeft { after = Edit.WordLeft(before, extend) }
        case TextCommandKind.MoveWordRight { after = Edit.WordRight(before, extend) }
        case TextCommandKind.MoveLeft { return Move(n, true, extend) }
        case TextCommandKind.MoveRight { return Move(n, false, extend) }
        case TextCommandKind.MoveDocumentStart { after = Edit.Home(before, extend) }
        case TextCommandKind.MoveDocumentEnd { after = Edit.End(before, extend) }
        case TextCommandKind.MoveLineStart { after.Caret = Line(n, n.Caret).Start }
        case TextCommandKind.MoveLineEnd {
          let line = Line(n, n.Caret)
          after.Caret = line.Start + line.Length
        }
        case TextCommandKind.SelectWord { after = Edit.SelectWordAt(before, command.Position?.Offset ?? n.Caret) }
        case TextCommandKind.SelectLine {
          let line = Line(n, command.Position?.Offset ?? n.Caret)
          return Set(n, line.Start, line.Start + line.Length)
        }
        case _ { return false }
      }
      if !extend && command.Kind != TextCommandKind.SelectAll && command.Kind != TextCommandKind.SelectWord { after.Anchor = after.Caret }
      return Set(n, after.Anchor, after.Caret)
    }

    internal func ScopeFor(tree Node, target Node) Node {
      var boundary = FocusScopes.TraversalRoot(tree)
      var current Node? = target
      while let n = current {
        if n == tree || n.IsPortal || n.FocusScopeBoundary {
          boundary = n
          break
        }
        current = n.Parent
      }
      var outermostScroll Node?
      current = target
      while let n = current {
        if n.Kind != NodeKind.Editor
          && (n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll || Virtualization.State(n) != nil) {
          outermostScroll = n
        }
        if n == boundary { break }
        current = n.Parent
      }
      return outermostScroll ?? boundary
    }

    internal func GapScopeAt(tree Node, pressChain List[NodeMount], wy float32) Node? {
      var leaf Node?
      for var i = pressChain.Count; i > 0; i-- {
        if let n = pressChain[i - 1].Current {
          leaf = n
          break
        }
      }
      guard let start = leaf else { return nil }
      let region = ScopeFor(tree, start)
      let nodes = List[Node]()
      CollectNodes(region, nodes)
      if nodes.Count == 0 { return nil }
      for n in nodes {
        if !visibleWindowBounds(region, n, out _, out var top, out _, out var bottom) { continue }
        if wy >= top - 32.0F && wy <= bottom + 32.0F { return region }
      }
      return nil
    }

    internal func CollectNodes(region Node, destination List[Node]) {
      destination.Clear()
      collectRecursive(region, region, destination)
    }

    private func collectRecursive(region Node, n Node, destination List[Node]) {
      if n.Retired || n.Disabled || n.PaintInputState != 0 || n.PortalPlacementHidden { return }
      if n != region && (n.IsPortal || n.FocusScopeBoundary) { return }
      if n.Kind == NodeKind.Text && n.Selectable && canReceiveInput(n) {
        destination.Add(n)
      }
      for i in 0 ... n.Children.Count {
        collectRecursive(region, n.Children[i], destination)
      }
    }

    private func visibleWindowBounds(region Node, n Node, out left float32, out top float32,
      out right float32, out bottom float32) bool {
      let b = TransformGeometry.BoundsToWindow(n)
      left = b.X
      top = b.Y
      right = b.X + b.W
      bottom = b.Y + b.H
      var current = n.Parent
      while let anc = current {
        if anc.OverflowX != Overflow.Visible || anc.OverflowY != Overflow.Visible {
          let ab = TransformGeometry.BoundsToWindow(anc)
          if anc.OverflowX != Overflow.Visible {
            if ab.X > left { left = ab.X }
            if ab.X + ab.W < right { right = ab.X + ab.W }
          }
          if anc.OverflowY != Overflow.Visible {
            if ab.Y > top { top = ab.Y }
            if ab.Y + ab.H < bottom { bottom = ab.Y + ab.H }
          }
        }
        if anc == region { break }
        current = anc.Parent
      }
      return bottom > top && (b.W > 0.0F ? right > left : right >= left)
    }

    internal func HitEndpoint(region Node, nodes List[Node], anchorIdx int32, wx float32, wy float32,
      out hitIdx int32, out position TextPosition) bool {
      hitIdx = -1
      position = TextPosition{}
      if nodes.Count == 0 { return false }
      var directIdx = -1
      var bandIdx = -1
      var bandDx = Single.MaxValue
      var lastAboveIdx = -1
      var lastAboveDy = Single.MaxValue
      var firstBelowIdx = -1
      var firstBelowDy = Single.MaxValue
      for i in 0 ... nodes.Count {
        let n = nodes[i]
        if !visibleWindowBounds(region, n, out var left, out var top, out var right, out var bottom) { continue }
        if wx >= left && wx <= right && wy >= top && wy <= bottom {
          directIdx = i
        }
        if wy >= top && wy <= bottom {
          let dx = wx < left ? left - wx : (wx > right ? wx - right : 0.0F)
          if dx < bandDx {
            bandDx = dx
            bandIdx = i
          }
        } else if wy > bottom {
          lastAboveIdx = i
          lastAboveDy = wy - bottom
        } else if wy < top && firstBelowIdx < 0 {
          firstBelowIdx = i
          firstBelowDy = top - wy
        }
      }
      let resolved = directIdx >= 0 ? directIdx : bandIdx
      if resolved >= 0 {
        hitIdx = resolved
        let target = nodes[resolved]
        var clampedX = wx
        var clampedY = wy
        if visibleWindowBounds(region, target, out var left, out var top, out var right, out var bottom) {
          clampedX = Math.Clamp(wx, left, right)
          let minY = top + 0.5F
          let maxY = bottom - 0.5F
          clampedY = minY <= maxY ? Math.Clamp(wy, minY, maxY) : (top + bottom) * 0.5F
        }
        let pt = TransformGeometry.WindowToNode(target, clampedX, clampedY)
        TextGeometryQueries.Prepare(target)
        if !pt.Valid || !TextGeometryQueries.PositionAt(target,
          Point{X: float64(pt.X - target.Rect.X), Y: float64(pt.Y - target.Rect.Y)},
          TextCoordinateSpace.Element, out position) {
          position = TextPosition{Offset: 0, Affinity: TextAffinity.Downstream}
        }
        return true
      }
      if lastAboveIdx < 0 {
        hitIdx = firstBelowIdx >= 0 ? firstBelowIdx : 0
        position = TextPosition{Offset: 0, Affinity: TextAffinity.Downstream}
        return true
      }
      if firstBelowIdx < 0 {
        hitIdx = lastAboveIdx
        position = TextPosition{Offset: nodes[hitIdx].Content.Length, Affinity: TextAffinity.Upstream}
        return true
      }
      if anchorIdx >= 0 {
        if anchorIdx <= lastAboveIdx {
          hitIdx = lastAboveIdx
          position = TextPosition{Offset: nodes[hitIdx].Content.Length, Affinity: TextAffinity.Upstream}
        } else {
          hitIdx = firstBelowIdx
          position = TextPosition{Offset: 0, Affinity: TextAffinity.Downstream}
        }
        return true
      }
      if lastAboveDy <= firstBelowDy {
        hitIdx = lastAboveIdx
        position = TextPosition{Offset: nodes[hitIdx].Content.Length, Affinity: TextAffinity.Upstream}
      } else {
        hitIdx = firstBelowIdx
        position = TextPosition{Offset: 0, Affinity: TextAffinity.Downstream}
      }
      return true
    }

    internal func SeparatorBetween(prev Node, curr Node) string {
      let ancestors = List[Node]()
      var cursor Node? = prev
      while let n = cursor {
        ancestors.Add(n)
        cursor = n.Parent
      }
      cursor = curr
      while let n = cursor {
        if let parent = n.Parent {
          var idx = -1
          for i in 0 ... ancestors.Count {
            if ancestors[i] == parent {
              idx = i
              break
            }
          }
          if idx > 0 {
            let prevBranch = ancestors[idx - 1]
            if (parent.FlexDirection == FlexDirection.Row || parent.FlexDirection == FlexDirection.RowReverse)
              && n.Rect.Y < prevBranch.Rect.Y + prevBranch.Rect.H - 0.5F
              && prevBranch.Rect.Y < n.Rect.Y + n.Rect.H - 0.5F {
              return "\t"
            }
            return "\n"
          }
        }
        cursor = n.Parent
      }
      return "\n"
    }

    private func Move(n Node, left bool, extend bool) bool {
      if !extend && n.Anchor != n.Caret {
        let offset = left ? Math.Min(n.Anchor, n.Caret) : Math.Max(n.Anchor, n.Caret)
        return Set(n, offset, offset)
      }
      var offset = left ? 0 : n.Content.Length
      for boundary in UnicodeGraphemes.Starts(n.Content) {
        if left && boundary < n.Caret { offset = boundary }
        if !left && boundary > n.Caret {
          offset = boundary
          break
        }
      }
      return Set(n, extend ? n.Anchor : offset, offset)
    }
  }
}

internal sealed class SelectableRangeState {
  private var scopeMount NodeMount
  private var anchorMount NodeMount
  private var activeMount NodeMount
  internal var AnchorOffset int32
  internal var AnchorAffinity TextAffinity
  internal var ActiveOffset int32
  internal var ActiveAffinity TextAffinity
  internal var OriginRange TextRange
  private let selectedMounts List[NodeMount] = List[NodeMount]()
  private let scratchNodes List[Node] = List[Node]()

  internal prop Scope Node? {
    get -> scopeMount.Current
    set -> scopeMount = NodeMount(value)
  }

  internal prop AnchorNode Node? {
    get -> anchorMount.Current
    set -> anchorMount = NodeMount(value)
  }

  internal prop ActiveNode Node? {
    get -> activeMount.Current
    set -> activeMount = NodeMount(value)
  }

  internal prop IsMultiNode bool {
    get -> Scope != nil && AnchorNode != nil && ActiveNode != nil && AnchorNode != ActiveNode
  }

  internal prop HasSelection bool {
    get -> Scope != nil && AnchorNode != nil && ActiveNode != nil && GetSelectedText().Length > 0
  }

  internal func TrackSingle(tree Node?, target Node) {
    if !target.Selectable { return }
    if target.Anchor == target.Caret {
      Clear()
      return
    }
    CollapseToFocused(target)
    Scope = if let root = tree { SelectableText.ScopeFor(root, target) } else { target }
    AnchorNode = target
    ActiveNode = target
    AnchorOffset = target.Anchor
    ActiveOffset = target.Caret
    AnchorAffinity = target.AnchorAffinity
    ActiveAffinity = target.CaretAffinity
    selectedMounts.Add(NodeMount(target))
  }

  internal func Clear() {
    for mount in selectedMounts {
      if let n = mount.Current && n.Selectable {
        SelectableText.Set(n, 0, 0)
      }
    }
    selectedMounts.Clear()
    Scope = nil
    AnchorNode = nil
    ActiveNode = nil
    AnchorOffset = 0
    ActiveOffset = 0
    OriginRange = TextRange{}
  }

  internal func CollapseToFocused(n Node) {
    for mount in selectedMounts {
      if let other = mount.Current && other != n && other.Selectable {
        SelectableText.Set(other, 0, 0)
      }
    }
    selectedMounts.Clear()
    Scope = nil
    AnchorNode = nil
    ActiveNode = nil
  }

  internal func Prune(root Node?) {
    if selectedMounts.Count == 0 && Scope == nil { return }
    guard let tree = root else {
      Clear()
      return
    }
    guard let region = Scope, let anchor = AnchorNode, let active = ActiveNode else {
      Clear()
      return
    }
    if !containsPath(tree, region) || !containsPath(tree, anchor) || !containsPath(tree, active) {
      Clear()
      return
    }
    for var i = selectedMounts.Count - 1; i >= 0; i-- {
      guard let n = selectedMounts[i].Current else {
        selectedMounts.RemoveAt(i)
        continue
      }
      if !containsPath(tree, n) {
        selectedMounts.RemoveAt(i)
      }
    }
  }

  internal func RetainsInteraction(root Node) bool {
    if FocusScopes.Contains(root, AnchorNode) || FocusScopes.Contains(root, ActiveNode) { return true }
    for mount in selectedMounts {
      if FocusScopes.Contains(root, mount.Current) { return true }
    }
    return false
  }

  internal func BeginPress(tree Node, target Node, localX float32, localY float32,
    extend bool, clicks int32) bool {
    let region = SelectableText.ScopeFor(tree, target)
    if extend && AnchorNode != nil && Scope == region {
      let windowPoint = TransformGeometry.NodeToWindow(target, target.Rect.X + localX, target.Rect.Y + localY)
      if windowPoint.Valid {
        return ExtendAt(region, AnchorNode!!, windowPoint.X, windowPoint.Y, clicks)
      }
    }
    Clear()
    if !SelectableText.Pointer(target, localX, localY, extend, clicks, nil) { return false }
    Scope = region
    AnchorNode = target
    ActiveNode = target
    AnchorOffset = target.Anchor
    AnchorAffinity = target.AnchorAffinity
    ActiveOffset = target.Caret
    ActiveAffinity = target.CaretAffinity
    OriginRange = TextRange(Math.Min(target.Anchor, target.Caret), Math.Abs(target.Caret - target.Anchor))
    if target.Anchor != target.Caret {
      selectedMounts.Add(NodeMount(target))
    }
    return true
  }

  internal func FindGapAnchor(region Node, pressX float32, pressY float32) Node? {
    SelectableText.CollectNodes(region, scratchNodes)
    if !SelectableText.HitEndpoint(region, scratchNodes, -1, pressX, pressY, out var hitIdx, out _) {
      return nil
    }
    return scratchNodes[hitIdx]
  }

  internal func StartFromGap(region Node, pressX float32, pressY float32, clicks int32) Node? {
    SelectableText.CollectNodes(region, scratchNodes)
    if !SelectableText.HitEndpoint(region, scratchNodes, -1, pressX, pressY, out var hitIdx, out var pos) {
      return nil
    }
    Clear()
    let target = scratchNodes[hitIdx]
    Scope = region
    AnchorNode = target
    ActiveNode = target
    AnchorOffset = pos.Offset
    AnchorAffinity = pos.Affinity
    ActiveOffset = pos.Offset
    ActiveAffinity = pos.Affinity
    OriginRange = clicks >= 3 ? SelectableText.Line(target, pos.Offset)
      : clicks == 2 ? TextSelectionRanges.Word(target.Content, pos.Offset)
      : TextRange(pos.Offset, 0)
    target.AnchorAffinity = pos.Affinity
    target.CaretAffinity = pos.Affinity
    SelectableText.Set(target, pos.Offset, pos.Offset)
    return target
  }

  internal func ExtendAt(region Node, anchor Node, wx float32, wy float32, clicks int32) bool {
    SelectableText.CollectNodes(region, scratchNodes)
    if scratchNodes.Count == 0 { return false }
    if AnchorNode != anchor || Scope != region {
      Scope = region
      AnchorNode = anchor
      AnchorOffset = anchor.Anchor
      AnchorAffinity = anchor.AnchorAffinity
      OriginRange = TextRange(Math.Min(anchor.Anchor, anchor.Caret), Math.Abs(anchor.Caret - anchor.Anchor))
    }
    let anchorIdx = scratchNodes.IndexOf(anchor)
    if anchorIdx < 0 { return false }
    if !SelectableText.HitEndpoint(region, scratchNodes, anchorIdx, wx, wy, out var hitIdx, out var pos) {
      return false
    }
    let changed = ActiveNode != scratchNodes[hitIdx] || ActiveOffset != pos.Offset || ActiveAffinity != pos.Affinity
    ActiveNode = scratchNodes[hitIdx]
    ActiveOffset = pos.Offset
    ActiveAffinity = pos.Affinity
    let applied = applyRange(scratchNodes, anchorIdx, hitIdx, clicks)
    return changed || applied
  }

  internal func DragTo(region Node, wx float32, wy float32, clicks int32) bool {
    guard let anchor = AnchorNode else { return false }
    return ExtendAt(region, anchor, wx, wy, clicks)
  }

  internal func SelectAllInScope(tree Node, focused Node) bool {
    let region = SelectableText.ScopeFor(tree, focused)
    SelectableText.CollectNodes(region, scratchNodes)
    if scratchNodes.Count <= 1 {
      Clear()
      return SelectableText.Set(focused, 0, focused.Content.Length)
    }
    Scope = region
    AnchorNode = scratchNodes[0]
    AnchorOffset = 0
    AnchorAffinity = TextAffinity.Downstream
    let last = scratchNodes[scratchNodes.Count - 1]
    ActiveNode = last
    ActiveOffset = last.Content.Length
    ActiveAffinity = TextAffinity.Upstream
    OriginRange = TextRange(0, 0)
    return applyRange(scratchNodes, 0, scratchNodes.Count - 1, 1)
  }

  internal func GetSelectedText() string {
    guard let region = Scope, let anchor = AnchorNode, let active = ActiveNode else { return "" }
    if anchor == active && anchor.Selectable {
      let from = Math.Clamp(Math.Min(anchor.Anchor, anchor.Caret), 0, anchor.Content.Length)
      let to = Math.Clamp(Math.Max(anchor.Anchor, anchor.Caret), 0, anchor.Content.Length)
      return from == to ? "" : anchor.Content.Substring(from, to - from)
    }
    SelectableText.CollectNodes(region, scratchNodes)
    let anchorIdx = scratchNodes.IndexOf(anchor)
    let activeIdx = scratchNodes.IndexOf(active)
    if anchorIdx < 0 || activeIdx < 0 { return "" }
    let minIdx = Math.Min(anchorIdx, activeIdx)
    let maxIdx = Math.Max(anchorIdx, activeIdx)
    let sb = StringBuilder()
    var prev Node?
    for i in minIdx ... (maxIdx + 1) {
      let n = scratchNodes[i]
      let from = Math.Min(n.Anchor, n.Caret)
      let to = Math.Max(n.Anchor, n.Caret)
      if n.Content.Length > 0 && from == to && (i == minIdx || i == maxIdx) { continue }
      if let p = prev {
        sb.Append(SelectableText.SeparatorBetween(p, n))
      }
      if to > from {
        sb.Append(n.Content, from, to - from)
      }
      prev = n
    }
    return sb.ToString()
  }

  internal func SummarySelection() TextSelection {
    let text = GetSelectedText()
    guard let region = Scope, let anchor = AnchorNode, let active = ActiveNode else {
      return TextSelection{
        Anchor: TextPosition{Offset: 0, Affinity: TextAffinity.Downstream},
        Active: TextPosition{Offset: text.Length, Affinity: TextAffinity.Upstream},
      }
    }
    SelectableText.CollectNodes(region, scratchNodes)
    let anchorIdx = scratchNodes.IndexOf(anchor)
    let activeIdx = scratchNodes.IndexOf(active)
    let backward = anchorIdx >= 0 && activeIdx >= 0 && anchorIdx > activeIdx
    return TextSelection{
      Anchor: TextPosition{Offset: backward ? text.Length : 0, Affinity: AnchorAffinity},
      Active: TextPosition{Offset: backward ? 0 : text.Length, Affinity: ActiveAffinity},
    }
  }

  private func applyRange(nodes List[Node], anchorIdx int32, activeIdx int32, clicks int32) bool {
    let minIdx = Math.Min(anchorIdx, activeIdx)
    let maxIdx = Math.Max(anchorIdx, activeIdx)
    var changed = false
    for mount in selectedMounts {
      guard let old = mount.Current else { continue }
      let idx = nodes.IndexOf(old)
      if idx < minIdx || idx > maxIdx {
        if old.Anchor != 0 || old.Caret != 0 { changed = true }
        SelectableText.Set(old, 0, 0)
      }
    }
    selectedMounts.Clear()
    if anchorIdx == activeIdx {
      let n = nodes[anchorIdx]
      let prevAnchor = n.Anchor
      let prevCaret = n.Caret
      if clicks >= 2 {
        let targetRange = clicks >= 3 ? SelectableText.Line(n, ActiveOffset)
          : TextSelectionRanges.Word(n.Content, ActiveOffset)
        let selected = TextSelectionRanges.Extend(OriginRange, targetRange)
        SelectableText.Set(n, selected.Anchor.Offset, selected.Active.Offset)
      } else {
        SelectableText.Set(n, AnchorOffset, ActiveOffset)
      }
      n.AnchorAffinity = AnchorAffinity
      n.CaretAffinity = ActiveAffinity
      if n.Anchor != n.Caret { selectedMounts.Add(NodeMount(n)) }
      return changed || n.Anchor != prevAnchor || n.Caret != prevCaret
    }
    if anchorIdx < activeIdx {
      let first = nodes[anchorIdx]
      let startOffset = clicks >= 2 ? OriginRange.Start : AnchorOffset
      changed = setAndTrack(first, startOffset, first.Content.Length) || changed
      for i in (anchorIdx + 1) ... activeIdx {
        let mid = nodes[i]
        changed = setAndTrack(mid, 0, mid.Content.Length) || changed
      }
      let last = nodes[activeIdx]
      var endOffset = ActiveOffset
      if clicks >= 2 {
        let r = clicks >= 3 ? SelectableText.Line(last, ActiveOffset)
          : TextSelectionRanges.Word(last.Content, ActiveOffset)
        endOffset = r.Start + r.Length
      }
      changed = setAndTrack(last, 0, endOffset) || changed
      return changed
    }
    let first = nodes[activeIdx]
    var startOffset = ActiveOffset
    if clicks >= 2 {
      let r = clicks >= 3 ? SelectableText.Line(first, ActiveOffset)
        : TextSelectionRanges.Word(first.Content, ActiveOffset)
      startOffset = r.Start
    }
    changed = setAndTrack(first, first.Content.Length, startOffset) || changed
    for i in (activeIdx + 1) ... anchorIdx {
      let mid = nodes[i]
      changed = setAndTrack(mid, mid.Content.Length, 0) || changed
    }
    let last = nodes[anchorIdx]
    let endOffset = clicks >= 2 ? OriginRange.Start + OriginRange.Length : AnchorOffset
    changed = setAndTrack(last, endOffset, 0) || changed
    return changed
  }

  private func setAndTrack(n Node, anchor int32, caret int32) bool {
    let prevAnchor = n.Anchor
    let prevCaret = n.Caret
    SelectableText.Set(n, anchor, caret)
    selectedMounts.Add(NodeMount(n))
    return n.Anchor != prevAnchor || n.Caret != prevCaret
  }
}

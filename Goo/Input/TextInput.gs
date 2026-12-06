package Goo

import System
import System.Collections.Generic
import System.Text

internal partial class TextInput {
  private let focus FocusManager
  private var host WindowHost?
  private var nativeTextInputActive bool
  private var clipFallback string
  internal let SelectableRange SelectableRangeState = SelectableRangeState()
  internal var UiScale float32 = 1.0F

  internal init(focus FocusManager) {
    this.focus = focus
    clipFallback = ""
    focus.BeforeBlur = beforeBlur
    focus.AfterFocus = afterFocus
    focus.Changed = RefreshFocus
  }

  internal func Attach(host WindowHost) {
    this.host = host
    syncNativeTextInput()
  }

  internal func Dispose() {
    syncNativeTextInput()
    host = nil
    nativeTextInputActive = false
  }

  internal func RefreshFocus() {
    syncNativeTextInput()
    if let current = focus.FocusedNode() {
      if current.Kind == NodeKind.Entry && current.EditorReadOnly { cancelEntryComposition(current) }
      if current.Kind == NodeKind.Entry || current.Kind == NodeKind.Editor {
        updateTextInputArea(current)
      }
    }
  }

  private func beforeBlur(n Node) {
    SelectableRange.Clear()
    if n.Selectable { SelectableText.Set(n, 0, 0) }
    if let history = n.EntryHistory { history.Typing = false }
    cancelEntryComposition(n)
    blurEditor(n)
  }

  internal func PruneSelectable(root Node?) -> SelectableRange.Prune(root)

  internal func RetainsInteraction(root Node) bool -> SelectableRange.RetainsInteraction(root)

  internal func BeginSelectablePress(tree Node, target Node, localX float32, localY float32,
    extend bool, clicks int32) bool ->
    SelectableRange.BeginPress(tree, target, localX, localY, extend, clicks)

  internal func ExtendSelectableAt(tree Node, region Node, anchorNode Node, wx float32, wy float32,
    clicks int32) bool ->
    SelectableRange.ExtendAt(tree, region, anchorNode, wx, wy, clicks)

  internal func StartSelectableFromGap(tree Node, resolver Resolver, region Node, pressX float32,
    pressY float32, clicks int32) Node? {
    guard let candidate = SelectableRange.FindGapAnchor(region, pressX, pressY) else {
      return nil
    }
    focus.SetFocus(resolver, candidate)
    if focus.FocusedNode() != candidate { return nil }
    return SelectableRange.StartFromGap(tree, region, pressX, pressY, clicks)
  }

  internal func DragSelectableTo(tree Node, region Node, wx float32, wy float32, clicks int32) bool ->
    SelectableRange.DragTo(tree, region, wx, wy, clicks)

  private func afterFocus(n Node) {
    let restoring = focus.Restoring
    if n.Kind == NodeKind.Entry {
      n.PreFocus = n.Buffer
      var clamped = false
      if restoring {
        if n.Caret > n.Buffer.Length {
          n.Caret = n.Buffer.Length
          clamped = true
        }
        if n.Anchor > n.Buffer.Length {
          n.Anchor = n.Buffer.Length
          clamped = true
        }
      } else {
        n.Caret = n.Buffer.Length
        n.Anchor = n.Caret
        n.CaretAffinity = TextAffinity.Upstream
        n.AnchorAffinity = TextAffinity.Upstream
      }
      n.BlinkT = 0.0
      if !restoring || clamped { FollowCaret(n) }
    } else if n.Kind == NodeKind.Editor {
      if let controller = n.EditorController {
        n.BlinkT = 0.0
        controller.Focus()
        if !restoring { TextEditorLayouts.FollowCaret(n, controller.Selection.Active) }
      }
    }
  }

  // Reports caret visibility flips so the render gate repaints on blink edges.
  internal func Step(dt float64) bool {
    guard let f = blinkingCaret() else {
      return false
    }
    let before = f.BlinkT - Math.Floor(f.BlinkT) < 0.5
    f.BlinkT = f.BlinkT + dt
    let after = f.BlinkT - Math.Floor(f.BlinkT) < 0.5
    return before != after
  }

  internal func BlinkDeadlineSeconds() float64 {
    guard let f = blinkingCaret() else {
      return Double.PositiveInfinity
    }
    let phase = f.BlinkT - Math.Floor(f.BlinkT)
    return phase < 0.5 ? 0.5 - phase : 1.0 - phase
  }

  // Focused text field whose caret paints. Transparent carets never wake the frame loop.
  private func blinkingCaret() Node? {
    guard let f = focus.FocusedNode() else {
      return nil
    }
    if (f.Kind != NodeKind.Entry && f.Kind != NodeKind.Editor) || f.Opacity <= 0.0F || !canReceiveInput(f) {
      return nil
    }
    let caretColor = f.Kind == NodeKind.Editor ? f.EditorCaretColor : f.Color
    return caretColor.A > 0.0F ? f : nil
  }

  internal func SetClipboardFallback(value string) {
    clipFallback = value
  }

  internal func AccessibilitySetValue(root Node?, target Node, value string) bool {
    if !canReceiveInput(target) || target.EditorReadOnly { return false }
    if target.Kind == NodeKind.Entry {
      let before = editState(target)
      let editor = Edit()
      commitEdit(root, target, before, editor.Insert(editor.SelectAll(before), value))
      return true
    }
    if target.Kind == NodeKind.Editor && !target.EditorReadOnly {
      if let controller = target.EditorController {
        controller.Execute(TextCommand{ Kind: TextCommandKind.SelectAll })
        return controller.Execute(TextCommand{ Kind: TextCommandKind.Insert, Text: value })
      }
    }
    return false
  }

  internal func AccessibilitySetSelection(target Node, start int32, length int32, caret int32) bool {
    if !canReceiveInput(target) || start < 0 || length < 0 { return false }
    let end = start + length
    if end < start || (caret != start && caret != end) { return false }
    let anchor = caret == start ? end : start
    if target.Selectable {
      if end > target.Content.Length { return false }
      let low = textBoundary(target.Content, start, false)
      let high = textBoundary(target.Content, end, length != 0)
      return SelectableText.Set(target, caret == start ? high : low, caret == start ? low : high)
    }
    if target.Kind == NodeKind.Entry {
      let starts = UnicodeGraphemes.Starts(target.Buffer)
      let semanticLength = target.Password ? starts.Length : target.Buffer.Length
      if end > semanticLength { return false }
      if let history = target.EntryHistory { history.Typing = false }
      let low = target.Password ? protectedTextSourceOffset(target.Buffer, start)
        : start == target.Buffer.Length ? start : compositionBoundaryBefore(starts, start)
      let high = target.Password ? protectedTextSourceOffset(target.Buffer, end)
        : length == 0 ? low : compositionBoundaryAfter(starts, target.Buffer.Length, end)
      target.Anchor = caret == start ? high : low
      target.Caret = caret == start ? low : high
      target.AnchorAffinity = TextAffinity.Upstream
      target.CaretAffinity = TextAffinity.Downstream
      target.BlinkT = 0.0
      return true
    }
    if target.Kind == NodeKind.Editor {
      guard let controller = target.EditorController else { return false }
      if end > controller.Document.Length { return false }
      let snappedAnchor = controller.SnapPosition(TextPosition{ Offset: anchor,
        Affinity: anchor <= caret ? TextAffinity.Upstream : TextAffinity.Downstream })
      let snappedCaret = controller.SnapPosition(TextPosition{ Offset: caret,
        Affinity: caret <= anchor ? TextAffinity.Upstream : TextAffinity.Downstream })
      controller.Selection = TextSelection{
        Anchor: TextPosition{ Offset: snappedAnchor.Offset, Affinity: TextAffinity.Upstream },
        Active: TextPosition{ Offset: snappedCaret.Offset, Affinity: TextAffinity.Downstream },
      }
      return true
    }
    return false
  }

  internal func RefreshInputArea(n Node) {
    if focus.FocusedNode() == n { updateTextInputArea(n)
    }
  }

  internal func HandleChar(root Node?, value string) bool {
    guard let n = focus.FocusedNode() else {
      return false
    }
    if n.Kind == NodeKind.Editor && canReceiveInput(n) {
      var committed = n.EditorReadOnly
      if !n.EditorReadOnly {
        if let controller = n.EditorController {
          committed = controller.Composition != nil
          ? controller.CommitComposition(value) : controller.Execute(TextCommand{ Kind: TextCommandKind.Insert, Text: value })
          if committed {
            n.BlinkT = 0.0
            updateTextInputArea(n)
          }
        }
      }
      dispatchTextInput(n, value)
      return committed
    }
    if n.Kind == NodeKind.Entry && canReceiveInput(n) {
      if n.EditorReadOnly {
        dispatchTextInput(n, value)
        return true
      }
      let clean = sanitize(value)
      if let current = entryComposition {
        let before = entryCompositionBefore
        cancelEntryComposition(n)
        commitEdit(root, n, before, replaceEntryComposition(before, current, clean))
        dispatchTextInput(n, value)
        return true
      }
      if clean.Length != 0 {
        let s = editState(n)
        commitEdit(root, n, s, Edit().Insert(s, clean), typing: true)
      }
      dispatchTextInput(n, value)
      return clean.Length != 0
    }
    dispatchTextInput(n, value)
    return false
  }

  internal func HandleComposition(root Node?, value string, selectionStart int32,
    selectionLength int32) bool{
      guard let n = focus.FocusedNode() else { return false }
      if !canReceiveInput(n) { return false }
      let composition = normalizeComposition(value, selectionStart, selectionLength)
      var updated = false
      if n.Kind == NodeKind.Editor && !n.EditorReadOnly {
        if let controller = n.EditorController {
          updated = controller.UpdateComposition(composition.Text, composition.SelectionStart,
            composition.SelectionLength)
          if updated {
            n.BlinkT = 0.0
            updateTextInputArea(n)
          }
        }
      } else if n.Kind == NodeKind.Entry && !n.EditorReadOnly {
        updated = updateEntryComposition(n, composition)
      }
      dispatchTextComposition(n, composition)
      return updated
    }

  internal func HandleCompositionCandidates(candidates IReadOnlyList[string]?, selected int32,
    horizontal bool) {
      guard let n = focus.FocusedNode() else {
        return
      }
      if !canReceiveInput(n) {
        return
      }
      let values = candidates ?? TextInputCallbacks.EmptyCandidates()
      let selectedCandidate = selected >= 0 && selected < values.Count ? selected : -1
      if let callback = TextInputCallbacks.TextCandidates(n) {
        let owner = CellOwnership.ForCallback(n)
        let previousContext = owner?.BeginCallback()
        try {
          callback(TextCandidateEvent{ Candidates: values, SelectedCandidate: selectedCandidate,
            Horizontal: horizontal })
        } finally { owner?.EndCallback(previousContext) }
      }
    }

  internal func HandleCompositionCancel(root Node?) bool {
    guard let n = focus.FocusedNode() else { return false }
    if !canReceiveInput(n) { return false }
    var canceled = false
    if n.Kind == NodeKind.Editor {
      if let controller = n.EditorController {
        if controller.Composition != nil {
          canceled = controller.Execute(TextCommand{ Kind: TextCommandKind.CancelComposition })
          if canceled { updateTextInputArea(n) }
        }
      }
    } else if n.Kind == NodeKind.Entry {
      canceled = cancelEntryComposition(n)
    }
    dispatchTextCompositionCancel(n)
    return canceled
  }

  private func dispatchTextInput(n Node, value string) {
    if let callback = TextInputCallbacks.TextInput(n) {
      let owner = CellOwnership.ForCallback(n)
      let previousContext = owner?.BeginCallback()
      try { callback(value) }
      finally { owner?.EndCallback(previousContext) }
    }
  }

  private func dispatchTextComposition(n Node, value TextCompositionEvent) {
    if let callback = TextInputCallbacks.TextComposition(n) {
      let owner = CellOwnership.ForCallback(n)
      let previousContext = owner?.BeginCallback()
      try { callback(value) }
      finally { owner?.EndCallback(previousContext) }
    }
  }

  private func dispatchTextCompositionCancel(n Node) {
    if let callback = TextInputCallbacks.TextCompositionCancel(n) {
      let owner = CellOwnership.ForCallback(n)
      let previousContext = owner?.BeginCallback()
      try { callback() }
      finally { owner?.EndCallback(previousContext) }
    }
  }

  private func normalizeComposition(value string, selectionStart int32,
    selectionLength int32) TextCompositionEvent{
      if selectionStart < 0 || selectionLength < 0
        || selectionStart > value.Length - selectionLength
        || splitsSurrogatePair(value, selectionStart)
        || splitsSurrogatePair(value, selectionStart + selectionLength) {
          return TextCompositionEvent{ Text: value, SelectionStart: 0, SelectionLength: 0 }
        }
      let starts = UnicodeGraphemes.Starts(value)
      let start = if selectionStart == value.Length { value.Length }
      else { compositionBoundaryBefore(starts, selectionStart) }
      let end = if selectionLength == 0 { start }
      else { compositionBoundaryAfter(starts, value.Length, selectionStart + selectionLength) }
      return TextCompositionEvent{ Text: value, SelectionStart: start,
        SelectionLength: end - start }
    }

  private func compositionBoundaryBefore(starts []int32, offset int32) int32 {
    var result int32 = 0
    for start in starts {
      if start > offset { break }
      result = start
    }
    return result
  }

  private func compositionBoundaryAfter(starts []int32, length int32, offset int32) int32 {
    for start in starts {
      if start >= offset { return start }
    }
    return length
  }

  private func splitsSurrogatePair(value string, offset int32) bool -> offset > 0 && offset < value.Length
    && Char.IsHighSurrogate(value[offset - 1]) && Char.IsLowSurrogate(value[offset])

  private func syncNativeTextInput() {
    let desired = if let current = focus.FocusedNode() {
      focus.NativeFocusAllowed && canReceiveInput(current) && (current.Kind == NodeKind.Entry || current.Kind == NodeKind.Editor
          || TextInputCallbacks.HasNodeCallbacks(current))
    } else { false }
    if desired == nativeTextInputActive {
      return
    }
    guard let native = host else {
      return
    }
    if desired {
      nativeTextInputActive = native.StartTextInput()
    } else {
      native.StopTextInput()
      nativeTextInputActive = false
    }
  }

  private func commitEdit(root Node?, n Node, before EditState, after EditState,
    record bool = true, typing bool = false) {
    if record && after.Text != before.Text {
      n.EntryHistory ??= EntryUndoHistory()
      n.EntryHistory!!.Record(before, after, typing)
    } else if let history = n.EntryHistory {
      history.Typing = false
    }
    let priorAnchorAffinity = n.AnchorAffinity
    n.Buffer = after.Text
    n.Caret = after.Caret
    n.Anchor = after.Anchor
    if after.Text != before.Text {
      n.CaretAffinity = TextAffinity.Upstream
    } else if after.Caret < before.Caret {
      n.CaretAffinity = TextAffinity.Downstream
    } else if after.Caret > before.Caret {
      n.CaretAffinity = TextAffinity.Upstream
    }
    if after.Caret == after.Anchor {
      n.AnchorAffinity = n.CaretAffinity
    } else if after.Anchor == before.Anchor {
      n.AnchorAffinity = priorAnchorAffinity
    } else {
      n.AnchorAffinity = after.Anchor <= after.Caret
      ? TextAffinity.Downstream : TextAffinity.Upstream
    }
    n.BlinkT = 0.0
    let generation = focus.Generation
    let callback = after.Text != before.Text ? n.OnChange : nil
    let owner = callback != nil ? CellOwnership.Within(root, n) : nil
    let previousContext = owner?.BeginCallback()
    try { callback?.Invoke(after.Text) }
    finally {
      owner?.EndCallback(previousContext)
      if generation == focus.Generation {
        FollowCaret(n)
        updateTextInputArea(n)
      }
    }
  }

  private func commitVisualMove(n Node, delta int32, extend bool) {
    if let history = n.EntryHistory { history.Typing = false }
    let metrics = TextMetrics.Shared
    let hit = n.Caret != n.Anchor && !extend
    ? metrics.Collapse(n, delta) : metrics.MoveCaret(n, delta)
    n.Caret = hit.Index
    n.CaretAffinity = TextAffinity(hit.Affinity)
    if !extend {
      n.Anchor = hit.Index
      n.AnchorAffinity = n.CaretAffinity
    }
    n.BlinkT = 0.0
    FollowCaret(n)
    updateTextInputArea(n)
  }

  private func commitVisualEdge(n Node, end bool, extend bool) {
    if let history = n.EntryHistory { history.Typing = false }
    let hit = TextMetrics.Shared.LineEdge(n, end)
    n.Caret = hit.Index
    n.CaretAffinity = TextAffinity(hit.Affinity)
    if !extend {
      n.Anchor = hit.Index
      n.AnchorAffinity = n.CaretAffinity
    }
    n.BlinkT = 0.0
    FollowCaret(n)
    updateTextInputArea(n)
  }

  private func editState(n Node) EditState -> EditState { Text: n.Buffer, Caret: n.Caret, Anchor: n.Anchor }

  private func clipboardGet() string {
    try {
      if let native = host {
        let result = native.GetClipboardText()
        if result.Status != ClipboardReadStatus.Success && result.Status != ClipboardReadStatus.Empty {
          Console.Error.WriteLine("Goo clipboard read failed: " + result.Error)
        }
        return result.Text
      }
      return clipFallback
    }
    catch (error Exception) {
      Console.Error.WriteLine("Goo clipboard read failed: " + error.Message)
      return ""
    }
  }

  private func clipboardSet(value string) bool {
    try {
      if let native = host {
        let result = native.SetClipboardText(value)
        if result.Status != DataTransferStatus.Success {
          Console.Error.WriteLine("Goo clipboard write failed: " + result.Error)
          return false
        }
      }
      else { clipFallback = value }
      return true
    } catch (error Exception) {
      Console.Error.WriteLine("Goo clipboard write failed: " + error.Message)
      return false
    }
  }

  private func updateTextInputArea(n Node) {
    if let native = host {
      if n.Kind == NodeKind.Editor {
        TextEditorInputAdapter.UpdateImeArea(native, n, UiScale)
        return
      }
      if n.Kind != NodeKind.Entry {
        return
      }
      let metrics = TextMetrics.Shared
      let shaped = metrics.BufferShape(n)
      let caretX = metrics.EntryOriginX(n, shaped)
      +metrics.CaretX(n, n.Caret)
      let topY = BoxGeometry.ContentTop(n)
      let bottomY = topY + BoxGeometry.ContentHeight(n)
      let p0 = TransformGeometry.NodeToWindow(n, caretX, topY)
      let p1 = TransformGeometry.NodeToWindow(n, caretX + 1.5F, topY)
      let p2 = TransformGeometry.NodeToWindow(n, caretX, bottomY)
      let p3 = TransformGeometry.NodeToWindow(n, caretX + 1.5F, bottomY)
      TextEditorInputAdapter.ApplyImeArea(native, p0, p1, p2, p3, UiScale)
    }
  }

  private func sanitize(value string) string {
    let sb = StringBuilder()
    var separator = false
    for c in value {
      if c == '\r' || c == '\n' || c == '\t' { separator = true }
      if c >= 32 && c != 127 {
        if separator && sb.Length > 0 { sb.Append(' ') }
        separator = false
        sb.Append(c)
      }
    }
    return sb.ToString()
  }

  private func blurEditor(n Node) {
    if n.Kind == NodeKind.Editor {
      n.EditorController?.Blur()
    }
  }

}

internal class EntryUndoHistory {
  shared {
    private const HistoryLimit int32 = 1000
    private const RetainedTextLimit int64 = 64L * 1024L * 1024L
  }

  internal let Undo LinkedList[EntryUndoStep] = LinkedList[EntryUndoStep]()
  internal let Redo LinkedList[EntryUndoStep] = LinkedList[EntryUndoStep]()
  internal var Typing bool
  private var retainedTextBytes int64

  internal func Record(before EditState, after EditState, typing bool) {
    while Redo.Count != 0 {
      retainedTextBytes -= Redo.Last!!.Value.RetainedTextBytes
      Redo.RemoveLast()
    }
    var step = EntryUndoStep{ Before: before, After: after }
    var coalescing = false
    if typing && Typing && Undo.Count != 0 {
      let last = Undo.Last!!.Value
      if before.Text == last.After.Text && before.Caret == last.After.Caret
        && before.Anchor == last.After.Anchor {
        step.Before = last.Before
        retainedTextBytes -= last.RetainedTextBytes
        coalescing = true
      }
    }
    if coalescing { Undo.Last!!.Value = step }
    else { Undo.AddLast(step) }
    retainedTextBytes += step.RetainedTextBytes
    while Undo.Count > HistoryLimit || retainedTextBytes > RetainedTextLimit {
      retainedTextBytes -= Undo.First!!.Value.RetainedTextBytes
      Undo.RemoveFirst()
    }
    Typing = typing
  }
}

internal data struct EntryUndoStep {
  internal var Before EditState
  internal var After EditState
  internal prop RetainedTextBytes int64 {
    get -> (int64(Before.Text.Length) + int64(After.Text.Length)) * 2L
  }
}

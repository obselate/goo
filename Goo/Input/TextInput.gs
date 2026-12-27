package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Text

internal class TextInput {
  private let focus FocusManager
  private let owner Window?
  private var host WindowHost?
  private var nativeActive bool
  private var clipFallback string = ""
  private var entryComp TextComposition?
  private var entryCompBefore EditState
  private var clientComposing bool
  internal let SelectableRange SelectableRangeState = SelectableRangeState()
  internal var UiScale float32 = 1.0F
  internal var PreservingPassiveSelection bool

  internal init(focus FocusManager, owner Window? = nil) {
    this.focus = focus
    this.owner = owner
    focus.BeforeBlur = beforeBlur
    focus.AfterFocus = afterFocus
    focus.Changed = RefreshFocus
  }

  internal func Attach(host WindowHost) {
    this.host = host
    syncNative()
  }

  internal func Dispose() {
    syncNative()
    host = nil
    nativeActive = false
  }

  internal func RefreshFocus() {
    syncNative()
    guard let n = focus.FocusedNode() else { return }
    if n.Kind == NodeKind.Entry && n.EditorReadOnly { cancelEntryComp(n) }
    if inputSubIsTextKind(n) { updateImeArea(n) }
  }

  internal prop IsComposing bool { get ->
    if let n = focusedActive() { clientComposing || !String.IsNullOrEmpty(compositionOf(n)?.Text) } else { false }
  }

  internal func SetClipboardFallback(v string) -> clipFallback = v
  internal func RefreshInputArea(n Node) { if focus.FocusedNode() == n { updateImeArea(n) } }

  internal func StartSelectableFromGap(r Resolver, region Node, x float32, y float32, clicks int32) Node? {
    guard let c = SelectableRange.FindGapAnchor(region, x, y) else { return nil }
    focus.SetFocus(r, c)
    return focus.FocusedNode() == c ? SelectableRange.StartFromGap(region, x, y, clicks) : nil
  }

  private func focusedActive() Node? ->
    if let n = focus.FocusedNode() && canReceiveInput(n) { n } else { nil }
  private func editState(n Node) EditState -> EditState{ Text: n.Buffer, Caret: n.Caret, Anchor: n.Anchor }
  private func compositionOf(n Node) TextComposition? ->
    editorOf(n)?.Composition ?? (n.Kind == NodeKind.Entry ? entryComp : nil)
  private func editorOf(n Node) TextEditorController? -> n.Kind == NodeKind.Editor ? n.EditorController : nil

  private func setEntrySel(n Node, anchor int32, caret int32, aAff TextAffinity, cAff TextAffinity) {
    n.Anchor = anchor
    n.Caret = caret
    n.AnchorAffinity = aAff
    n.CaretAffinity = cAff
    n.BlinkT = 0.0
  }

  private func poke(n Node) {
    n.BlinkT = 0.0
    updateImeArea(n)
  }

  private func followEntry(n Node) {
    FollowCaret(n)
    poke(n)
  }

  private func isWithinPortal(node Node?) bool {
    var cur = node
    while let n = cur {
      if n.IsPortal { return true }
      cur = n.Parent
    }
    return false
  }

  private func beforeBlur(n Node) {
    if !PreservingPassiveSelection && !isWithinPortal(focus.FocusedNode()) {
      SelectableRange.Clear()
      if n.Selectable { SelectableText.Set(n, 0, 0) }
    }
    if let h = n.EntryHistory { h.Typing = false }
    clientComposing = false
    cancelEntryComp(n)
    editorOf(n)?.Blur()
  }

  private func afterFocus(n Node) {
    if !PreservingPassiveSelection && !isWithinPortal(n) && !n.Selectable { SelectableRange.Clear() }
    let restoring = focus.Restoring
    if n.Kind == NodeKind.Entry {
      n.PreFocus = n.Buffer
      let len = n.Buffer.Length
      let clamped = restoring && (n.Caret > len || n.Anchor > len)
      if restoring {
        n.Caret = Math.Min(n.Caret, len)
        n.Anchor = Math.Min(n.Anchor, len)
        n.BlinkT = 0.0
      } else { setEntrySel(n, len, len, TextAffinity.Upstream, TextAffinity.Upstream) }
      if !restoring || clamped { FollowCaret(n) }
    } else if let c = editorOf(n) {
      n.BlinkT = 0.0
      c.Focus()
      if !restoring { TextEditorLayouts.FollowCaret(n, c.Selection.Active) }
    }
  }

  internal func Step(dt float64) bool {
    guard let f = blinkingCaret() else { return false }
    let before = f.BlinkT - Math.Floor(f.BlinkT) < 0.5
    f.BlinkT += dt
    return before != (f.BlinkT - Math.Floor(f.BlinkT) < 0.5)
  }

  internal func BlinkDeadlineSeconds() float64 {
    guard let f = blinkingCaret() else { return Double.PositiveInfinity }
    let phase = f.BlinkT - Math.Floor(f.BlinkT)
    return phase < 0.5 ? 0.5 - phase : 1.0 - phase
  }

  private func blinkingCaret() Node? {
    if let w = owner && w.isOpen && !w.IsFocused { return nil }
    guard let f = focusedActive() && inputSubIsTextKind(f) && f.Opacity > 0.0F else { return nil }
    return (f.Kind == NodeKind.Editor ? f.EditorCaretColor : f.EntryCaretColor).A > 0.0F ? f : nil
  }

  internal func SyncControlledEntry(n Node, value string) bool {
    var canceled = false
    if focus.FocusedNode() == n && entryComp != nil {
      if value == entryCompBefore.Text { return false }
      entryComp = nil
      canceled = true
      if nativeActive {
        host?.StopTextInput()
        nativeActive = false
        syncNative()
      }
    }
    let changed = ReplaceEntryValue(n, value)
    if changed && focus.FocusedNode() == n { FollowCaret(n) }
    return changed || canceled
  }

  shared {
    /// Returns the text of an entry: a line break or a tab becomes a space, other control characters go away.
    internal func SingleLine(value string?) string? {
      if value == nil || !value.AsSpan().ContainsAnyInRange('\0', '\u001F') && !value.Contains('\u007F') { return value }
      let sb = StringBuilder()
      var sep = false
      for c in value {
        if c == '\r' || c == '\n' || c == '\t' { sep = true }
        if c >= 32 && c != 127 {
          if sep && sb.Length > 0 { sb.Append(' ') }
          sep = false
          sb.Append(c)
        }
      }
      return sb.ToString()
    }

    internal func ReplaceEntryValue(n Node, value string) bool {
      if n.Buffer == value { return false }
      n.EntryHistory = nil
      let (caret, anchor) = (Math.Min(n.Caret, value.Length), Math.Min(n.Anchor, value.Length))
      var (lo, hi) = (Math.Min(caret, anchor), Math.Max(caret, anchor))
      if (lo > 0 && lo < value.Length) || (hi > 0 && hi < value.Length) {
        let starts = UnicodeGraphemes.Starts(value)
        if lo > 0 && lo < value.Length { lo = graphemeBound(starts, value.Length, lo, false) }
        hi = caret == anchor ? lo
          : hi > 0 && hi < value.Length ? graphemeBound(starts, value.Length, hi, true) : hi
      }
      n.Buffer = value
      n.Anchor = anchor <= caret ? lo : hi
      n.Caret = anchor <= caret ? hi : lo
      n.BlinkT = 0.0
      return true
    }

    internal func SliceClamped(value string, a int32, b int32) string {
      let (lo, hi) = (Math.Clamp(Math.Min(a, b), 0, value.Length), Math.Clamp(Math.Max(a, b), 0, value.Length))
      return lo == hi ? "" : value.Substring(lo, hi - lo)
    }

    private func graphemeBound(starts []int32, length int32, offset int32, forward bool) int32 {
      if forward {
        for s in starts { if s >= offset { return s } }
        return length
      }
      var res = 0
      for s in starts { if s > offset { break } else { res = s } }
      return res
    }
  }

  private func snapBounds(text string, s int32, e int32, out lo int32, out hi int32) bool {
    lo = 0
    hi = 0
    if s < 0 || e < 0 { return false }
    let (first, last) = (Math.Min(Math.Min(s, e), text.Length), Math.Min(Math.Max(s, e), text.Length))
    lo = textBound(text, first, false)
    hi = textBound(text, last, first != last)
    return true
  }

  private func refreshGen(n Node, gen int64) { if gen == focus.Generation { updateImeArea(n) } }
  private func restoreSnap(root Node?, snap FocusedEditorSnapshot) {
    if snap.FocusId == focus.Generation { SetEditorSelection(root, snap.SelectionStart, snap.SelectionEnd) }
  }

  private func compSelection(c TextComposition) TextSelection {
    let bs = c.Range.Start + c.SelectionStart
    return c.EffectiveSelection ?? TextSelection(TextPosition(bs, TextAffinity.Upstream),
      TextPosition(bs + c.SelectionLength, TextAffinity.Downstream))
  }

  internal func EditorSnapshot() FocusedEditorSnapshot? {
    guard let n = focusedActive() && inputSubIsTextKind(n) else { return nil }
    var (value, anchor, active, comp) = (n.Buffer, n.Anchor, n.Caret, entryComp)
    if n.Kind == NodeKind.Editor {
      guard let c = n.EditorController else { return nil }
      value = c.Document.GetText()
      anchor = c.Selection.Anchor.Offset
      active = c.Selection.Active.Offset
      comp = c.Composition
      if let cur = comp {
        value = value.Substring(0, cur.Range.Start) + cur.Text
          + value.Substring(cur.Range.Start + cur.Range.Length)
        let sel = compSelection(cur)
        anchor = sel.Anchor.Offset
        active = sel.Active.Offset
      }
    }
    let cs = comp?.Range.Start ?? -1
    let ce = if let cur = comp { cs + cur.Text.Length } else { -1 }
    return FocusedEditorSnapshot{
      FocusId: focus.Generation, Text: value, SelectionStart: anchor, SelectionEnd: active,
      CompositionStart: cs, CompositionEnd: ce,
      IsPassword: n.Password || n.InputOptions?.Purpose == InputPurpose.Password,
      IsMultiline: n.Kind == NodeKind.Editor, IsReadOnly: n.EditorReadOnly,
      CaretArea: tryCaretArea(n, out var area) ? area : ElementRect{}, InputOptions: n.InputOptions }
  }

  internal func CommitPlatformText(root Node?, value string) bool {
    if value != "" {
      let gen = focusedActive() != nil && !inputSubIsTextKind(focusedActive()!!)
        && TextInputCallbacks.TextInput(focusedActive()!!) != nil
      return HandleChar(root, value) || gen
    }
    guard let n = focusedActive() && !n.EditorReadOnly else { return false }
    if let c = editorOf(n) {
      let gen = focus.Generation
      let ok = c.CommitComposition(value)
      if ok { refreshGen(n, gen) }
      return ok
    }
    if n.Kind != NodeKind.Entry { return false }
    if entryComp != nil { return HandleChar(root, value) }
    let before = editState(n)
    commitEdit(root, n, before, Edit.Insert(before, value))
    return true
  }

  internal func EditorSelection() TextSelection? {
    guard let n = focusedActive() else { return nil }
    if n.Selectable && SelectableRange.IsMultiNode { return SelectableRange.SummarySelection() }
    if n.Selectable || n.Kind == NodeKind.Entry {
      let direct = TextSelection(TextPosition(n.Anchor, n.AnchorAffinity), TextPosition(n.Caret, n.CaretAffinity))
      return n.Kind == NodeKind.Entry ? (entryComp?.EffectiveSelection ?? direct) : direct
    }
    guard let c = editorOf(n) else { return nil }
    return c.Composition != nil ? compSelection(c.Composition!!) : c.Selection
  }

  internal func SelectedText() string {
    if SelectableRange.IsMultiNode { return SelectableRange.GetSelectedText() }
    guard let n = focus.FocusedNode() else {
      return SelectableRange.HasSelection ? SelectableRange.GetSelectedText() : ""
    }
    if !canReceiveInput(n) { return "" }
    if n.Selectable { return SliceClamped(n.Content, n.Anchor, n.Caret) }
    if inputSubIsTextKind(n) {
      guard let snap = EditorSnapshot() && !snap.IsPassword else { return "" }
      return SliceClamped(snap.Text, snap.SelectionStart, snap.SelectionEnd)
    }
    return isWithinPortal(n) && SelectableRange.HasSelection ? SelectableRange.GetSelectedText() : ""
  }

  internal func SetEditorSelection(root Node?, start int32, end int32, sel TextSelection? = nil) bool {
    let (aAff, cAff) = (sel?.Anchor.Affinity ?? TextAffinity.Upstream,
      sel?.Active.Affinity ?? TextAffinity.Downstream)
    if let t = focusedActive() && t.Selectable {
      if !snapBounds(t.Content, start, end, out var lo, out var hi) { return false }
      SelectableRange.CollapseToFocused(t)
      t.AnchorAffinity = aAff
      t.CaretAffinity = cAff
      let ok = SelectableText.Set(t, start <= end ? lo : hi, start <= end ? hi : lo)
      SelectableRange.TrackSingle(root, t)
      return ok
    }
    guard let snap = EditorSnapshot(), let n = focus.FocusedNode()
      && snapBounds(snap.Text, start, end, out var lo, out var hi) else { return false }
    let (anchor, active) = (start <= end ? lo : hi, start <= end ? hi : lo)
    if snap.CompositionStart >= 0 {
      setEffectiveCompSel(n, anchor, active, aAff, cAff)
      updateImeArea(n)
      return true
    }
    if !FinishComposition(root) || snap.FocusId != focus.Generation { return false }
    if n.Kind == NodeKind.Editor {
      guard let c = n.EditorController else { return false }
      c.Selection = TextSelection(TextPosition(anchor, aAff), TextPosition(active, cAff))
    } else {
      commitEdit(root, n, editState(n), EditState{ Text: n.Buffer, Anchor: anchor, Caret: active })
      if sel != nil && snap.FocusId == focus.Generation {
        n.AnchorAffinity = aAff
        n.CaretAffinity = cAff
        FollowCaret(n)
      }
    }
    refreshGen(n, snap.FocusId)
    return true
  }

  internal func SetEditorCompositionRange(root Node?, start int32, end int32) bool {
    guard let snap = EditorSnapshot() && !snap.IsReadOnly && start >= 0 && end >= start
      && end <= snap.Text.Length && FinishComposition(root) && snap.FocusId == focus.Generation else {
      return false
    }
    if start == end { return true }
    let (lo, hi) = (textBound(snap.Text, start, false), textBound(snap.Text, end, true))
    guard let n = focus.FocusedNode() else { return false }
    if let c = editorOf(n) {
      let ok = c.SetPlatformCompositionRange(TextRange(lo, hi - lo))
      if ok { refreshGen(n, snap.FocusId) }
      return ok
    }
    let before = editState(n)
    if !SetEditorSelection(root, lo, hi) || snap.FocusId != focus.Generation { return false }
    if !HandleComposition(root, snap.Text.Substring(lo, hi - lo), 0, hi - lo) {
      restoreSnap(root, snap)
      return false
    }
    if snap.FocusId != focus.Generation { return false }
    entryCompBefore = before
    return SetEditorSelection(root, snap.SelectionStart, snap.SelectionEnd)
  }

  internal func FinishComposition(root Node?) bool {
    guard let n = focus.FocusedNode() else { return false }
    let gen = focus.Generation
    if let c = editorOf(n) {
      if c.Composition == nil { return true }
      if n.EditorReadOnly { return false }
      guard let snap = EditorSnapshot() else { return false }
      let ok = c.CommitComposition()
      if ok { restoreSnap(root, snap) }
      return ok
    }
    if n.Kind != NodeKind.Entry { return false }
    guard let cur = entryComp else { return true }
    if n.EditorReadOnly { return false }
    let (before, a, c) = (entryCompBefore, n.Anchor, n.Caret)
    cancelEntryComp(n)
    commitEdit(root, n, before, replaceEntryComp(before, cur, cur.Text))
    if gen == focus.Generation { SetEditorSelection(root, a, c) }
    return true
  }

  internal func DeleteSurroundingText(root Node?, beforeLen int32, afterLen int32) bool {
    guard let cur = EditorSnapshot(), let n = focus.FocusedNode()
      && !cur.IsReadOnly && beforeLen >= 0 && afterLen >= 0 else { return false }
    let (selLo, selHi) = (Math.Min(cur.SelectionStart, cur.SelectionEnd),
      Math.Max(cur.SelectionStart, cur.SelectionEnd))
    let low = cur.CompositionStart < 0 ? selLo : Math.Min(selLo, cur.CompositionStart)
    let high = cur.CompositionEnd < 0 ? selHi : Math.Max(selHi, cur.CompositionEnd)
    let start = beforeLen == 0 ? low : textBound(cur.Text, low - Math.Min(beforeLen, low), false)
    let end = afterLen == 0 ? high : textBound(cur.Text, high + Math.Min(afterLen, cur.Text.Length - high), true)
    if start == low && end == high { return true }
    if cur.CompositionStart >= 0 { return deleteAroundComp(root, n, cur, start, low, high, end) }
    let sel = cur.Text.Substring(low, high - low)
    if !SetEditorSelection(root, start, end) || cur.FocusId != focus.Generation { return false }
    if let c = editorOf(n) {
      if !c.RunDefault(TextCommand(sel.Length == 0 ? TextCommandKind.DeleteBackward : TextCommandKind.Insert, sel)) {
        restoreSnap(root, cur)
        return false
      }
    } else {
      let before = editState(n)
      commitEdit(root, n, before, Edit.Insert(before, sel))
    }
    if cur.FocusId != focus.Generation { return true }
    let fwd = cur.SelectionStart <= cur.SelectionEnd
    return SetEditorSelection(root, fwd ? start : start + sel.Length, fwd ? start + sel.Length : start)
  }

  private func deleteAroundComp(root Node?, n Node, snap FocusedEditorSnapshot,
    start int32, low int32, high int32, end int32) bool {
    guard let cur = compositionOf(n) else { return false }
    let docCh = List[TextChange]()
    if start < low { docCh.Add(TextChange(TextRange(start, low - start), "")) }
    if high < end { docCh.Add(TextChange(TextRange(high - cur.Text.Length + cur.Range.Length, end - high), "")) }
    if let c = editorOf(n) {
      if !c.ApplyPlatformCompositionDeletion(docCh.ToArray()) { return false }
      refreshGen(n, snap.FocusId)
      return true
    }
    let eff = []TextChange{ TextChange(TextRange(start, low - start), ""),
      TextChange(TextRange(high, end - high), "") }
    let selected = TextSelection(
      rebaseTextPosition(TextPosition(snap.SelectionStart, TextAffinity.Upstream), eff),
      rebaseTextPosition(TextPosition(snap.SelectionEnd, TextAffinity.Downstream), eff))
    let before = entryCompBefore
    var (committed, removed) = (before.Text, 0)
    for ch in docCh {
      committed = committed.Remove(ch.Range.Start - removed, ch.Range.Length)
      removed += ch.Range.Length
    }
    entryCompBefore = EditState{ Text: committed,
      Anchor: rebaseTextPosition(TextPosition{ Offset: before.Anchor }, docCh).Offset,
      Caret: rebaseTextPosition(TextPosition{ Offset: before.Caret }, docCh).Offset }
    entryComp = TextComposition{ Range: rebaseTextRange(cur.Range, docCh), Text: cur.Text,
      SelectionStart: cur.SelectionStart, SelectionLength: cur.SelectionLength, EffectiveSelection: selected }
    n.Buffer = snap.Text.Substring(0, start) + snap.Text.Substring(low, high - low) + snap.Text.Substring(end)
    n.Anchor = selected.Anchor.Offset
    n.Caret = selected.Active.Offset
    n.BlinkT = 0.0
    FollowCaret(n)
    let changed = before.Text != committed
    if changed { (n.EntryHistory ??= EntryUndoHistory()).Record(before, entryCompBefore, false) }
    try { if changed { CallbackDispatch.Invoke(n.OnChange, committed, CellOwnership.Within(root, n)) } }
    finally { refreshGen(n, snap.FocusId) }
    return true
  }

  internal func ExecuteEditorCommand(root Node?, resolver Resolver, requested TextCommand) bool {
    var cmd = requested
    let focused = focus.FocusedNode()
    if cmd.Kind == TextCommandKind.Copy && SelectableRange.HasSelection && (focused == nil
      || (isWithinPortal(focused) && !focused.Selectable && !inputSubIsTextKind(focused))) {
      let v = SelectableRange.GetSelectedText()
      return v == "" || clipboardSet(v)
    }
    guard let n = focused && canReceiveInput(n) else { return false }
    if n.Selectable {
      if cmd.Kind == TextCommandKind.Copy {
        let v = SelectedText()
        return v == "" || clipboardSet(v)
      }
      if let tree = root && cmd.Kind == TextCommandKind.SelectAll {
        return SelectableRange.SelectAllInScope(tree, n)
      }
      if !cmd.ExtendSelection && SelectableRange.IsMultiNode { SelectableRange.CollapseToFocused(n) }
      return SelectableText.Execute(n, cmd)
    }
    if n.EditorReadOnly && !readOnlyCmd(cmd.Kind) { return false }
    switch cmd.Kind {
      case TextCommandKind.CancelEdit {
        if n.Kind != NodeKind.Entry { return false }
        HandleCompositionCancel(root)
        let pf = n.PreFocus
        commitEdit(root, n, editState(n), EditState{ Text: pf, Anchor: pf.Length, Caret: pf.Length })
        if focus.FocusedNode() == n { focus.SetFocus(resolver, nil) }
        return true
      }
      case TextCommandKind.CancelComposition { return HandleCompositionCancel(root) }
      case TextCommandKind.CommitComposition { return FinishComposition(root) }
      case TextCommandKind.UpdateComposition, TextCommandKind.BeginComposition {
        return HandleComposition(root, cmd.Text ?? "", 0, 0)
      }
      case TextCommandKind.Insert { return HandleChar(root, cmd.Text ?? "") }
      case _ { }
    }
    let isPaste = isPasteCmd(cmd.Kind)
    if n.Kind == NodeKind.Editor {
      if !isPaste && !FinishComposition(root) { return false }
      let ok = ExecuteEditor(resolver, n, cmd)
      if ok { poke(n) }
      return ok
    }
    if isPaste {
      guard let paste = withPasteText(resolver, n, cmd, out let later) else { return later }
      cmd = paste
    }
    if !FinishComposition(root) { return false }
    if n.Kind != NodeKind.Entry { return false }
    if let h = n.EntryHistory { h.Typing = false }
    let before = editState(n)
    let ext = cmd.ExtendSelection
    switch cmd.Kind {
      case TextCommandKind.Undo { return restoreEntry(root, n, false) }
      case TextCommandKind.Redo { return restoreEntry(root, n, true) }
      case TextCommandKind.MoveLeft { return applyVisualHit(n, visualMoveHit(n, -1, ext), ext) }
      case TextCommandKind.MoveRight { return applyVisualHit(n, visualMoveHit(n, 1, ext), ext) }
      case TextCommandKind.MoveLineStart { return applyVisualHit(n, TextMetrics.Shared.LineEdge(n, false), ext) }
      case TextCommandKind.MoveLineEnd { return applyVisualHit(n, TextMetrics.Shared.LineEdge(n, true), ext) }
      case TextCommandKind.Copy { return !n.Password && clipboardSet(Edit.Selected(before)) }
      case TextCommandKind.Submit {
        CallbackDispatch.Invoke(n.OnSubmit, n.Buffer, CellOwnership.Within(root, n))
        return true
      }
      case _ { }
    }
    let after EditState? = switch cmd.Kind {
      case TextCommandKind.DeleteBackward: Edit.Backspace(before)
      case TextCommandKind.DeleteForward: Edit.Delete(before)
      case TextCommandKind.DeleteWordBackward: Edit.KillWordLeft(before)
      case TextCommandKind.DeleteWordForward: Edit.KillWordRight(before)
      case TextCommandKind.MoveWordLeft: Edit.WordLeft(before, ext)
      case TextCommandKind.MoveWordRight: Edit.WordRight(before, ext)
      case TextCommandKind.MoveDocumentStart: Edit.Home(before, ext)
      case TextCommandKind.MoveDocumentEnd: Edit.End(before, ext)
      case TextCommandKind.SelectAll, TextCommandKind.SelectLine: Edit.SelectAll(before)
      case TextCommandKind.Paste, TextCommandKind.PastePlainText: Edit.Insert(before, SingleLine(cmd.Text) ?? "")
      case TextCommandKind.Cut: !n.Password && clipboardSet(Edit.Selected(before)) ? Edit.Insert(before, "") : nil
      case TextCommandKind.SelectWord: selectEntryWord(before, cmd)
      case _: nil
    }
    guard let next = after else { return false }
    commitEdit(root, n, before, next)
    return true
  }

  private func selectEntryWord(before EditState, cmd TextCommand) EditState {
    var after = Edit.SelectWordAt(before, cmd.Position?.Offset ?? before.Caret)
    if cmd.ExtendSelection {
      let sel = TextSelectionRanges.Extend(TextRange{ Start: before.Anchor },
        TextRange(after.Anchor, after.Caret - after.Anchor))
      after.Anchor = sel.Anchor.Offset
      after.Caret = sel.Active.Offset
    }
    return after
  }

  // Runs a command of a mounted editor for the keyboard and for its controller.
  internal func ExecuteEditor(resolver Resolver, n Node, cmd TextCommand) bool {
    guard let c = n.EditorController && (!n.EditorReadOnly || readOnlyCmd(cmd.Kind)) else { return false }
    if !c.RunsDefault(cmd) { return true }
    if cmd.Kind == TextCommandKind.Copy || cmd.Kind == TextCommandKind.Cut {
      let v = c.SelectedText()
      return v == "" || clipboardSet(v) && c.ExecuteIntercepted(cmd)
    }
    if !isPasteCmd(cmd.Kind) { return c.ExecuteIntercepted(cmd) }
    guard let paste = withPasteText(resolver, n, cmd, out let later) else { return later }
    return c.ExecuteIntercepted(paste)
  }

  // Adds the clipboard text to a paste. Returns nil without text, or when the clipboard answers later.
  private func withPasteText(resolver Resolver, n Node, cmd TextCommand, out later bool) TextCommand? {
    later = false
    var text = cmd.Text
    if text == nil {
      if let owner = resolver.Owner && host != nil {
        let pending = owner.Clipboard.ReadTextAsync()
        if !pending.IsCompleted {
          later = true
          applyAsyncPaste(owner, resolver, NodeMount(n), focus.FocusedNode() == n ? focus.Generation : -1L,
            cmd.Kind, pending)
          return nil
        }
        if pending.IsCompletedSuccessfully { text = pending.Result }
      } else { text = clipboardGet() }
    }
    return if let v = text && v != "" && ClipboardTransfer.TextFits(v) { TextCommand(cmd.Kind, v) } else { nil }
  }

  private async func applyAsyncPaste(owner Window, resolver Resolver, targetM NodeMount,
    gen int64, kind TextCommandKind, pending System.Threading.Tasks.Task[string?]) void {
    var pasted string?
    try { pasted = await pending.ConfigureAwait(false) } catch (_ Exception) { return }
    guard let v = pasted && v != "" && ClipboardTransfer.TextFits(v) else { return }
    owner.Post(() -> {
      guard let live = targetM.Current && !live.EditorReadOnly
        && (gen < 0L || focus.FocusedNode() == live && focus.Generation == gen) else { return }
      let paste = TextCommand(kind, v)
      if gen < 0L ? ExecuteEditor(resolver, live, paste) : ExecuteEditorCommand(owner.Tree, resolver, paste) {
        resolver.Flush()
        owner.InvalidatePlatformInput()
      }
    })
  }

  private func restoreEntry(root Node?, n Node, redo bool) bool {
    guard let h = n.EntryHistory else { return false }
    let src = redo ? h.Redo : h.Undo
    if src.Count == 0 { return false }
    let node = src.Last!!
    src.RemoveLast()
    (redo ? h.Undo : h.Redo).AddLast(node)
    commitEdit(root, n, editState(n), redo ? node.Value.After : node.Value.Before, record: false)
    return true
  }

  internal func AccessibilitySetValue(root Node?, target Node, value string) bool {
    if !canReceiveInput(target) || target.EditorReadOnly { return false }
    if target.Kind == NodeKind.Entry {
      let before = editState(target)
      commitEdit(root, target, before, Edit.Insert(Edit.SelectAll(before), value))
      return true
    }
    guard let c = editorOf(target) else { return false }
    c.RunDefault(TextCommand(TextCommandKind.SelectAll))
    return c.RunDefault(TextCommand(TextCommandKind.Insert, value))
  }

  internal func AccessibilitySetSelection(target Node, start int32, len int32, caret int32) bool {
    let end = start + len
    if !canReceiveInput(target) || start < 0 || len < 0 || end < start || (caret != start && caret != end) {
      return false
    }
    let anchor = caret == start ? end : start
    if target.Selectable {
      if end > target.Content.Length { return false }
      let (lo, hi) = (textBound(target.Content, start, false), textBound(target.Content, end, len != 0))
      return SelectableText.Set(target, caret == start ? hi : lo, caret == start ? lo : hi)
    }
    if target.Kind == NodeKind.Entry {
      let starts = UnicodeGraphemes.Starts(target.Buffer)
      if end > (target.Password ? starts.Length : target.Buffer.Length) { return false }
      if let h = target.EntryHistory { h.Typing = false }
      let lo = target.Password ? protectedTextSourceOffset(target.Buffer, start)
        : start == target.Buffer.Length ? start : graphemeBound(starts, target.Buffer.Length, start, false)
      let hi = target.Password ? protectedTextSourceOffset(target.Buffer, end)
        : len == 0 ? lo : graphemeBound(starts, target.Buffer.Length, end, true)
      setEntrySel(target, caret == start ? hi : lo, caret == start ? lo : hi,
        TextAffinity.Upstream, TextAffinity.Downstream)
      return true
    }
    if let c = editorOf(target) && end <= c.Document.Length {
      let aAff = anchor <= caret ? TextAffinity.Upstream : TextAffinity.Downstream
      let cAff = caret <= anchor ? TextAffinity.Upstream : TextAffinity.Downstream
      c.Selection = TextSelection(
        TextPosition(c.SnapPosition(TextPosition(anchor, aAff)).Offset, TextAffinity.Upstream),
        TextPosition(c.SnapPosition(TextPosition(caret, cAff)).Offset, TextAffinity.Downstream))
      return true
    }
    return false
  }

  internal func HandleChar(root Node?, value string) bool {
    guard let n = focus.FocusedNode() else { return false }
    var res = false
    if canReceiveInput(n) {
      if n.Kind == NodeKind.Editor {
        res = n.EditorReadOnly
        if let c = n.EditorController && !n.EditorReadOnly {
          let insert = TextCommand(TextCommandKind.Insert, value)
          res = c.Composition != nil ? c.CommitComposition(value)
            : !c.RunsDefault(insert) || c.ExecuteIntercepted(insert)
          if res { poke(n) }
        }
      } else if n.Kind == NodeKind.Entry {
        if n.EditorReadOnly { res = true }
        else {
          let clean = SingleLine(value)!!
          if let cur = entryComp {
            let before = entryCompBefore
            cancelEntryComp(n)
            commitEdit(root, n, before, replaceEntryComp(before, cur, clean))
            res = true
          } else if clean.Length != 0 {
            let s = editState(n)
            commitEdit(root, n, s, Edit.Insert(s, clean), typing: true)
            res = true
          }
        }
      }
    }
    clientComposing = false
    if let cb = TextInputCallbacks.TextInput(n) {
      CallbackDispatch.Invoke(cb, value, CellOwnership.ForCallback(n))
    }
    return res
  }

  internal func HandleComposition(root Node?, value string, selStart int32, selLen int32) bool {
    guard let n = focusedActive() else { return false }
    let comp = normalizeComp(value, selStart, selLen)
    var updated = false
    if let c = editorOf(n) && !n.EditorReadOnly {
      updated = c.UpdateComposition(comp.Text, comp.SelectionStart, comp.SelectionLength)
      if updated { poke(n) }
    } else if n.Kind == NodeKind.Entry && !n.EditorReadOnly { updated = updateEntryComp(n, comp) }
    clientComposing = !inputSubIsTextKind(n) && comp.Text.Length != 0
    if let cb = TextInputCallbacks.TextComposition(n) {
      CallbackDispatch.Invoke(cb, comp, CellOwnership.ForCallback(n))
    }
    return updated
  }

  internal func HandleCompositionCandidates(cands IReadOnlyList[string]?, sel int32, horiz bool) {
    guard let n = focusedActive(), let cb = TextInputCallbacks.TextCandidates(n) else { return }
    let vals = cands ?? TextInputCallbacks.EmptyCandidates()
    CallbackDispatch.Invoke(cb, TextCandidateEvent(vals, sel >= 0 && sel < vals.Count ? sel : -1, horiz),
      CellOwnership.ForCallback(n))
  }

  internal func HandleCompositionCancel(root Node?) bool {
    guard let n = focusedActive() else { return false }
    var canceled = false
    if let c = editorOf(n) && c.Composition != nil {
      canceled = c.RunDefault(TextCommand(TextCommandKind.CancelComposition))
      if canceled { updateImeArea(n) }
    } else if n.Kind == NodeKind.Entry { canceled = cancelEntryComp(n) }
    clientComposing = false
    if let cb = TextInputCallbacks.TextCompositionCancel(n) {
      CallbackDispatch.Invoke(cb, CellOwnership.ForCallback(n))
    }
    return canceled
  }

  private func updateEntryComp(n Node, v TextCompositionEvent) bool {
    let clean = SingleLine(v.Text)!!
    let cs = Math.Min(v.SelectionStart, clean.Length)
    let sel = normalizeComp(clean, cs, Math.Min(v.SelectionLength, clean.Length - cs))
    if entryComp == nil { entryCompBefore = editState(n) }
    let before = entryCompBefore
    let r = entryComp?.Range ?? inputSubSpan(before.Caret, before.Anchor)
    entryComp = TextComposition(r, clean, sel.SelectionStart, sel.SelectionLength)
    n.Buffer = before.Text.Substring(0, r.Start) + clean + before.Text.Substring(r.Start + r.Length)
    n.Anchor = r.Start + sel.SelectionStart
    n.Caret = n.Anchor + sel.SelectionLength
    followEntry(n)
    return true
  }

  private func setEffectiveCompSel(n Node, anchor int32, active int32,
    aAff TextAffinity = TextAffinity.Upstream, cAff TextAffinity = TextAffinity.Downstream) {
    let sel = TextSelection(TextPosition(anchor, aAff), TextPosition(active, cAff))
    if let c = editorOf(n) { c.SetEffectiveCompositionSelection(sel) }
    else {
      setEntrySel(n, anchor, active, aAff, cAff)
      guard let cur = entryComp else { return }
      entryComp = TextComposition{ Range: cur.Range, Text: cur.Text,
        SelectionStart: cur.SelectionStart, SelectionLength: cur.SelectionLength, EffectiveSelection: sel }
      FollowCaret(n)
    }
    n.BlinkT = 0.0
  }

  private func cancelEntryComp(n Node) bool {
    if n.Kind != NodeKind.Entry || entryComp == nil { return false }
    n.Buffer = entryCompBefore.Text
    n.Caret = entryCompBefore.Caret
    n.Anchor = entryCompBefore.Anchor
    entryComp = nil
    followEntry(n)
    return true
  }

  private func replaceEntryComp(before EditState, cur TextComposition, value string) EditState ->
    Edit.Insert(EditState{ Text: before.Text, Anchor: cur.Range.Start, Caret: cur.Range.Start + cur.Range.Length },
      value)

  private func isPasteCmd(k TextCommandKind) bool ->
    k == TextCommandKind.Paste || k == TextCommandKind.PastePlainText

  private func readOnlyCmd(k TextCommandKind) bool ->
    k == TextCommandKind.Copy || k == TextCommandKind.SelectAll || k == TextCommandKind.Submit
      || k == TextCommandKind.SelectWord || k == TextCommandKind.SelectLine
      || (k >= TextCommandKind.MoveLeft && k <= TextCommandKind.PageDown)

  private func textBound(v string, off int32, fwd bool) int32 ->
    off == v.Length ? off : graphemeBound(UnicodeGraphemes.Starts(v), v.Length, off, fwd)

  private func normalizeComp(v string, s int32, l int32) TextCompositionEvent {
    if s < 0 || l < 0 || s > v.Length - l || splitsSurrogate(v, s) || splitsSurrogate(v, s + l) {
      return TextCompositionEvent{ Text: v }
    }
    let starts = UnicodeGraphemes.Starts(v)
    let start = s == v.Length ? v.Length : graphemeBound(starts, v.Length, s, false)
    let end = l == 0 ? start : graphemeBound(starts, v.Length, s + l, true)
    return TextCompositionEvent(v, start, end - start)
  }

  private func splitsSurrogate(v string, o int32) bool ->
    o > 0 && o < v.Length && Char.IsHighSurrogate(v[o - 1]) && Char.IsLowSurrogate(v[o])

  private func syncNative() {
    let desired = focusedActive() != nil && focus.NativeFocusAllowed
      && (inputSubIsTextKind(focusedActive()!!) || TextInputCallbacks.HasNodeCallbacks(focusedActive()!!))
    if desired == nativeActive { return }
    guard let native = host else { return }
    if desired { nativeActive = native.StartTextInput() }
    else {
      native.StopTextInput()
      nativeActive = false
    }
  }

  private func commitEdit(root Node?, n Node, before EditState, after EditState,
    record bool = true, typing bool = false) {
    if record && after.Text != before.Text {
      (n.EntryHistory ??= EntryUndoHistory()).Record(before, after, typing)
    }
    else if let h = n.EntryHistory { h.Typing = false }
    let priorAff = n.AnchorAffinity
    n.Buffer = after.Text
    n.Caret = after.Caret
    n.Anchor = after.Anchor
    if after.Text != before.Text || after.Caret > before.Caret { n.CaretAffinity = TextAffinity.Upstream }
    else if after.Caret < before.Caret { n.CaretAffinity = TextAffinity.Downstream }
    n.AnchorAffinity = after.Caret == after.Anchor ? n.CaretAffinity
      : after.Anchor == before.Anchor ? priorAff
      : after.Anchor <= after.Caret ? TextAffinity.Downstream : TextAffinity.Upstream
    n.BlinkT = 0.0
    let (gen, cb) = (focus.Generation, after.Text != before.Text ? n.OnChange : nil)
    try { CallbackDispatch.Invoke(cb, after.Text, cb != nil ? CellOwnership.Within(root, n) : nil) }
    finally { if gen == focus.Generation { followEntry(n) } }
  }

  private func visualMoveHit(n Node, delta int32, extend bool) TextHit ->
    n.Caret != n.Anchor && !extend ? TextMetrics.Shared.Collapse(n, delta) : TextMetrics.Shared.MoveCaret(n, delta)

  private func applyVisualHit(n Node, hit TextHit, extend bool) bool {
    if let h = n.EntryHistory { h.Typing = false }
    n.Caret = hit.Index
    n.CaretAffinity = TextAffinity(hit.Affinity)
    if !extend {
      n.Anchor = hit.Index
      n.AnchorAffinity = n.CaretAffinity
    }
    followEntry(n)
    return true
  }

  private func clipboardGet() string {
    try { return host != nil ? host!!.GetClipboardText().Text : clipFallback } catch (_ Exception) { return "" }
  }

  private func clipboardSet(v string) bool {
    try {
      if let native = host { return native.SetClipboardText(v).Status == DataTransferStatus.Success }
      clipFallback = v
      return true
    } catch (_ Exception) { return false }
  }

  private func nodeRectToWindow(n Node, r Rect, out area ElementRect) bool {
    area = ElementRect{}
    let (p0, p1) = (TransformGeometry.NodeToWindow(n, r.X, r.Y), TransformGeometry.NodeToWindow(n, r.X + r.W, r.Y))
    let (p2, p3) = (TransformGeometry.NodeToWindow(n, r.X, r.Y + r.H),
      TransformGeometry.NodeToWindow(n, r.X + r.W, r.Y + r.H))
    if !p0.Valid || !p1.Valid || !p2.Valid || !p3.Valid { return false }
    let (x, y) = (TransformGeometry.min4(p0.X, p1.X, p2.X, p3.X), TransformGeometry.min4(p0.Y, p1.Y, p2.Y, p3.Y))
    area = ElementRect{ X: float64(x), Y: float64(y),
      Width: float64(TransformGeometry.max4(p0.X, p1.X, p2.X, p3.X) - x),
      Height: float64(TransformGeometry.max4(p0.Y, p1.Y, p2.Y, p3.Y) - y) }
    return true
  }

  private func tryOffsetArea(n Node, offset int32, aff TextAffinity, out area ElementRect) bool {
    area = ElementRect{}
    var r Rect
    if editorOf(n) != nil {
      let cr = TextEditorLayouts.CaretRect(n, TextPosition(offset, aff))
      r = Rect{ X: n.Rect.X + cr.X, Y: n.Rect.Y + cr.Y, W: cr.W, H: cr.H }
    } else if n.Kind == NodeKind.Entry {
      let m = TextMetrics.Shared
      let clamped = Math.Clamp(offset, 0, n.Buffer.Length)
      r = Rect{ X: m.EntryOriginX(n, m.BufferShape(n)) + m.CaretX(n, clamped), Y: BoxGeometry.ContentTop(n),
        W: 1.5F, H: BoxGeometry.ContentHeight(n) }
    } else { return false }
    return nodeRectToWindow(n, r, out area)
  }

  private func tryCaretArea(n Node, out area ElementRect) bool {
    area = ElementRect{}
    var r Rect
    if let c = editorOf(n) {
      let cr = c.Composition != nil ? TextEditorLayouts.CompositionCaretRect(n, c.Composition!!)
        : TextEditorLayouts.CaretRect(n, c.Selection.Active)
      r = Rect{ X: n.Rect.X + cr.X, Y: n.Rect.Y + cr.Y, W: cr.W, H: cr.H }
    } else if n.Kind == NodeKind.Entry {
      let m = TextMetrics.Shared
      r = Rect{ X: m.EntryOriginX(n, m.BufferShape(n)) + m.CaretX(n, n.Caret), Y: BoxGeometry.ContentTop(n),
        W: 1.5F, H: BoxGeometry.ContentHeight(n) }
    } else { return false }
    return nodeRectToWindow(n, r, out area)
  }

  internal func TrySelectionHandleAreas(out startArea ElementRect, out endArea ElementRect) bool {
    startArea = ElementRect{}
    endArea = ElementRect{}
    guard let n = focusedActive() && inputSubIsTextKind(n) else { return false }
    var (a, b) = (n.Anchor, n.Caret)
    var (aAff, bAff) = (n.AnchorAffinity, n.CaretAffinity)
    if let c = editorOf(n) {
      let sel = c.Composition != nil ? compSelection(c.Composition!!) : c.Selection
      a = sel.Anchor.Offset
      b = sel.Active.Offset
      aAff = sel.Anchor.Affinity
      bAff = sel.Active.Affinity
    }
    let (lo, loAff) = a <= b ? (a, aAff) : (b, bAff)
    let (hi, hiAff) = a <= b ? (b, bAff) : (a, aAff)
    return tryOffsetArea(n, lo, loAff, out startArea) && tryOffsetArea(n, hi, hiAff, out endArea)
  }

  internal func TryFocusedCaretColor(out color Color) bool {
    color = Color{}
    guard let n = focusedActive() && inputSubIsTextKind(n) else { return false }
    guard let c = n.CaretColor && c.A > uint8(0) else { return false }
    color = c
    return true
  }

  internal func HitTestFocusedTextOffset(windowX float32, windowY float32) int32 {
    guard let n = focusedActive() && inputSubIsTextKind(n) else { return -1 }
    let pt = TransformGeometry.WindowToNode(n, windowX, windowY)
    if !pt.Valid { return -1 }
    if editorOf(n) != nil {
      return TextEditorLayouts.HitTest(n, pt.X - n.Rect.X, pt.Y - n.Rect.Y, false).Offset
    }
    if n.Kind == NodeKind.Entry {
      return TextMetrics.Shared.HitAt(n, pt.X - BoxGeometry.ContentLeft(n), false).Index
    }
    return -1
  }

  internal func SelectFocusedWordAt(root Node?, windowX float32, windowY float32) bool {
    guard let n = focusedActive() && inputSubIsTextKind(n) else { return false }
    let pt = TransformGeometry.WindowToNode(n, windowX, windowY)
    if !pt.Valid { return false }
    if editorOf(n) != nil {
      return TextEditorInputAdapter.SelectAt(n, pt.X - n.Rect.X, pt.Y - n.Rect.Y, false, 2)
    }
    if n.Kind == NodeKind.Entry && n.Buffer.Length > 0 {
      let hit = TextMetrics.Shared.HitAt(n, pt.X - BoxGeometry.ContentLeft(n), true)
      let word = TextSelectionRanges.Word(n.Buffer, hit.Index)
      if word.Length == 0 { return false }
      n.Anchor = word.Start
      n.Caret = word.End
      n.AnchorAffinity = TextAffinity.Downstream
      n.CaretAffinity = TextAffinity.Upstream
      n.BlinkT = 0.0
      FollowCaret(n)
      return true
    }
    return false
  }

  private func updateImeArea(n Node) {
    guard let native = host && tryCaretArea(n, out var a) else { return }
    let s = float64(UiScale)
    let (l, t) = (Math.Floor(a.X * s), Math.Floor(a.Y * s))
    native.SetImeArea(int32(l), int32(t), Math.Max(1, int32(Math.Ceiling((a.X + a.Width) * s) - l)),
      Math.Max(1, int32(Math.Ceiling((a.Y + a.Height) * s) - t)), 0)
  }
}

internal shared class TextEditorInputAdapter {
  internal func SelectAt(n Node, lx float32, ly float32, ext bool, clicks int32) bool ->
    selectOrDrag(n, lx, ly, ext, clicks, nil, false)
  internal func DragTo(n Node, lx float32, ly float32, clicks int32, origin TextRange) bool ->
    selectOrDrag(n, lx, ly, true, clicks, origin, true)

  private func selectOrDrag(n Node, lx float32, ly float32, ext bool, clicks int32,
    origin TextRange?, isDrag bool) bool {
    if n.Selectable { return SelectableText.Pointer(n, lx, ly, ext, clicks, origin) }
    guard let c = n.EditorController else { return false }
    let inGutter = TextEditorLayouts.InGutter(n, lx)
    if !isDrag && inGutter { return false }
    let pos = TextEditorLayouts.HitTest(n,
      inGutter ? TextEditorLayouts.TextLeft(n) - n.Rect.X : lx, ly, clicks >= 2)
    if clicks >= 2 {
      if isDrag {
        let tgt = clicks >= 3 ? TextSelectionRanges.Line(c.Document, pos.Offset)
          : TextSelectionRanges.Word(c.Document, pos.Offset)
        c.Selection = TextSelectionRanges.Extend(origin ?? TextRange{}, tgt)
      } else if !c.RunDefault(TextCommand(clicks >= 3 ? TextCommandKind.SelectLine : TextCommandKind.SelectWord,
        extendSelection: ext, position: pos)) { return false }
    } else { c.Selection = TextSelection(ext ? c.Selection.Anchor : pos, pos) }
    n.BlinkT = 0.0
    return true
  }
}

internal data struct EntryUndoStep(Before EditState, After EditState) {
  internal prop RetainedTextBytes int64 { get -> (int64(Before.Text.Length) + int64(After.Text.Length)) * 2L }
}

internal class EntryUndoHistory {
  internal let Undo LinkedList[EntryUndoStep] = LinkedList[EntryUndoStep]()
  internal let Redo LinkedList[EntryUndoStep] = LinkedList[EntryUndoStep]()
  internal var Typing bool
  private var retainedBytes int64

  internal func Record(before EditState, after EditState, typing bool) {
    while Redo.Count != 0 {
      retainedBytes -= Redo.Last!!.Value.RetainedTextBytes
      Redo.RemoveLast()
    }
    var step = EntryUndoStep(before, after)
    var coalescing = false
    if typing && Typing && Undo.Count != 0 {
      let last = Undo.Last!!.Value
      if before.Text == last.After.Text && before.Caret == last.After.Caret && before.Anchor == last.After.Anchor {
        step = EntryUndoStep(last.Before, after)
        retainedBytes -= last.RetainedTextBytes
        coalescing = true
      }
    }
    if coalescing { Undo.Last!!.Value = step } else { Undo.AddLast(step) }
    retainedBytes += step.RetainedTextBytes
    while Undo.Count > 1000 || retainedBytes > 64L * 1024L * 1024L {
      retainedBytes -= Undo.First!!.Value.RetainedTextBytes
      Undo.RemoveFirst()
    }
    Typing = typing
  }
}

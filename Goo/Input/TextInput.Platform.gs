package Goo

import Goo.Embedding
import System
import System.Collections.Generic

internal partial class TextInput {
  private var entryComposition TextComposition?
  private var entryCompositionBefore EditState

  internal func SyncControlledEntry(n Node, value string) bool {
    var canceled = false
    if focus.FocusedNode() == n && entryComposition != nil {
      if value == entryCompositionBefore.Text {
        return false
      }
      entryComposition = nil
      canceled = true
      if nativeTextInputActive {
        host?.StopTextInput()
        nativeTextInputActive = false
        syncNativeTextInput()
      }
    }
    let changed = ReplaceEntryValue(n, value)
    if changed && focus.FocusedNode() == n {
      FollowCaret(n)
    }
    return changed || canceled
  }

  shared {
    internal func ReplaceEntryValue(n Node, value string) bool {
      if n.Buffer == value {
        return false
      }
      n.EntryHistory = nil
      let caret = Math.Min(n.Caret, value.Length)
      let anchor = Math.Min(n.Anchor, value.Length)
      var low = Math.Min(caret, anchor)
      var high = Math.Max(caret, anchor)
      if low > 0 && low < value.Length || high > 0 && high < value.Length {
        let starts = UnicodeGraphemes.Starts(value)
        if low > 0 && low < value.Length {
          var start = 0
          for boundary in starts {
            if boundary > low {
              break
            }
            start = boundary
          }
          low = start
        }
        if caret == anchor {
          high = low
        } else if high > 0 && high < value.Length {
          var end = value.Length
          for boundary in starts {
            if boundary >= high {
              end = boundary
              break
            }
          }
          high = end
        }
      }
      n.Buffer = value
      n.Anchor = anchor <= caret ? low : high
      n.Caret = anchor <= caret ? high : low
      n.BlinkT = 0.0
      return true
    }
  }

  internal func EditorSnapshot() FocusedEditorSnapshot? {
    guard let n = focus.FocusedNode() else { return nil }
    if !canReceiveInput(n) { return nil }
    var value = n.Buffer
    var anchor = n.Anchor
    var active = n.Caret
    var composing = entryComposition
    if n.Kind == NodeKind.Editor {
      guard let controller = n.EditorController else { return nil }
      value = controller.Document.GetText()
      anchor = controller.Selection.Anchor.Offset
      active = controller.Selection.Active.Offset
      composing = controller.Composition
      if let current = composing {
        value = value.Substring(0, current.Range.Start) + current.Text
        +value.Substring(current.Range.Start + current.Range.Length)
        anchor = current.Range.Start + current.SelectionStart
        active = anchor + current.SelectionLength
        if let selected = current.EffectiveSelection {
          anchor = selected.Anchor.Offset
          active = selected.Active.Offset
        }
      }
    } else if n.Kind != NodeKind.Entry {
      return nil
    }
    let compositionStart = if let current = composing { current.Range.Start } else { -1 }
    let compositionEnd = if let current = composing { compositionStart + current.Text.Length } else { -1 }
    return FocusedEditorSnapshot{
      FocusId: focus.Generation,
      Text: value,
      SelectionStart: anchor,
      SelectionEnd: active,
      CompositionStart: compositionStart,
      CompositionEnd: compositionEnd,
      IsPassword: n.Password || n.InputOptions?.Purpose == InputPurpose.Password,
      IsMultiline: n.Kind == NodeKind.Editor,
      IsReadOnly: n.EditorReadOnly,
      CaretArea: editorCaretArea(n),
      InputOptions: n.InputOptions,
    }
  }

  internal func CommitPlatformText(root Node?, value string) bool {
    if value != "" {
      let genericClient = if let n = focus.FocusedNode() {
        n.Kind != NodeKind.Entry && n.Kind != NodeKind.Editor && canReceiveInput(n)
          && TextInputCallbacks.TextInput(n) != nil
      } else { false }
      return HandleChar(root, value) || genericClient
    }
    guard let n = focus.FocusedNode() else { return false }
    if !canReceiveInput(n) || n.EditorReadOnly { return false }
    if n.Kind == NodeKind.Editor && !n.EditorReadOnly {
      guard let controller = n.EditorController else { return false }
      let generation = focus.Generation
      let result = controller.CommitComposition(value)
      if result && generation == focus.Generation { updateTextInputArea(n) }
      return result
    }
    if n.Kind != NodeKind.Entry { return false }
    if entryComposition != nil { return HandleChar(root, value) }
    let before = editState(n)
    commitEdit(root, n, before, Edit.Insert(before, value))
    return true
  }

  internal func EditorSelection() TextSelection? {
    guard let n = focus.FocusedNode() else { return nil }
    if !canReceiveInput(n) { return nil }
    if n.Selectable {
      if SelectableRange.IsMultiNode {
        return SelectableRange.SummarySelection()
      }
      return TextSelection{
        Anchor: TextPosition(n.Anchor, n.AnchorAffinity),
        Active: TextPosition(n.Caret, n.CaretAffinity),
      }
    }
    if n.Kind == NodeKind.Entry {
      return entryComposition?.EffectiveSelection ?? TextSelection{
        Anchor: TextPosition{ Offset: n.Anchor, Affinity: n.AnchorAffinity },
        Active: TextPosition{ Offset: n.Caret, Affinity: n.CaretAffinity },
      }
    }
    if n.Kind != NodeKind.Editor { return nil }
    guard let controller = n.EditorController else { return nil }
    guard let composition = controller.Composition else { return controller.Selection }
    return composition.EffectiveSelection ?? TextSelection{
      Anchor: TextPosition{ Offset: composition.Range.Start + composition.SelectionStart,
        Affinity: TextAffinity.Upstream },
      Active: TextPosition{ Offset: composition.Range.Start + composition.SelectionStart
        + composition.SelectionLength, Affinity: TextAffinity.Downstream },
    }
  }

  internal func SelectedText() string {
    if SelectableRange.IsMultiNode {
      return SelectableRange.GetSelectedText()
    }
    guard let n = focus.FocusedNode() else {
      return SelectableRange.HasSelection ? SelectableRange.GetSelectedText() : ""
    }
    if !canReceiveInput(n) { return "" }
    if n.Selectable {
      let from = Math.Clamp(Math.Min(n.Anchor, n.Caret), 0, n.Content.Length)
      let to = Math.Clamp(Math.Max(n.Anchor, n.Caret), 0, n.Content.Length)
      return from == to ? "" : n.Content.Substring(from, to - from)
    }
    if n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor {
      guard let snapshot = EditorSnapshot() else { return "" }
      if snapshot.IsPassword { return "" }
      let from = Math.Clamp(Math.Min(snapshot.SelectionStart, snapshot.SelectionEnd), 0, snapshot.Text.Length)
      let to = Math.Clamp(Math.Max(snapshot.SelectionStart, snapshot.SelectionEnd), 0, snapshot.Text.Length)
      return from == to ? "" : snapshot.Text.Substring(from, to - from)
    }
    if isWithinPortal(n) && SelectableRange.HasSelection {
      return SelectableRange.GetSelectedText()
    }
    return ""
  }

  internal func SetEditorSelection(root Node?, start int32, end int32, selection TextSelection? = nil) bool {
    if let target = focus.FocusedNode() && target.Selectable && canReceiveInput(target) {
      if start < 0 || end < 0 || start > target.Content.Length || end > target.Content.Length { return false }
      SelectableRange.CollapseToFocused(target)
      let low = textBoundary(target.Content, Math.Min(start, end), false)
      let high = textBoundary(target.Content, Math.Max(start, end), start != end)
      target.AnchorAffinity = selection?.Anchor.Affinity ?? TextAffinity.Upstream
      target.CaretAffinity = selection?.Active.Affinity ?? TextAffinity.Downstream
      let updated = SelectableText.Set(target, start <= end ? low : high, start <= end ? high : low)
      SelectableRange.TrackSingle(root, target)
      return updated
    }
    guard let snapshot = EditorSnapshot(), let n = focus.FocusedNode() else { return false }
    if start < 0 || end < 0 || start > snapshot.Text.Length || end > snapshot.Text.Length {
      return false
    }
    let low = textBoundary(snapshot.Text, Math.Min(start, end), false)
    let high = textBoundary(snapshot.Text, Math.Max(start, end), start != end)
    let anchor = start <= end ? low : high
    let active = start <= end ? high : low
    let anchorAffinity = selection?.Anchor.Affinity ?? TextAffinity.Upstream
    let activeAffinity = selection?.Active.Affinity ?? TextAffinity.Downstream
    if snapshot.CompositionStart >= 0 {
      setEffectiveCompositionSelection(n, anchor, active, anchorAffinity, activeAffinity)
      updateTextInputArea(n)
      return true
    }
    if !FinishComposition(root) || snapshot.FocusId != focus.Generation { return false }
    if n.Kind == NodeKind.Editor {
      guard let controller = n.EditorController else { return false }
      controller.Selection = TextSelection{
        Anchor: TextPosition{ Offset: anchor, Affinity: anchorAffinity },
        Active: TextPosition{ Offset: active, Affinity: activeAffinity },
      }
    } else {
      let before = editState(n)
      commitEdit(root, n, before, EditState{ Text: n.Buffer, Anchor: anchor, Caret: active })
      if selection != nil && snapshot.FocusId == focus.Generation {
        n.AnchorAffinity = anchorAffinity
        n.CaretAffinity = activeAffinity
        FollowCaret(n)
      }
    }
    if snapshot.FocusId != focus.Generation { return true }
    updateTextInputArea(n)
    return true
  }

  internal func SetEditorCompositionRange(root Node?, start int32, end int32) bool {
    guard let snapshot = EditorSnapshot() else { return false }
    if snapshot.IsReadOnly || start < 0 || end < start || end > snapshot.Text.Length { return false }
    if !FinishComposition(root) || snapshot.FocusId != focus.Generation { return false }
    if start == end { return true }
    let low = textBoundary(snapshot.Text, start, false)
    let high = textBoundary(snapshot.Text, end, true)
    guard let n = focus.FocusedNode() else { return false }
    if n.Kind == NodeKind.Editor {
      guard let controller = n.EditorController else { return false }
      let result = controller.SetPlatformCompositionRange(TextRange{ Start: low, Length: high - low })
      if result && snapshot.FocusId == focus.Generation { updateTextInputArea(n) }
      return result
    }
    let before = editState(n)
    if !SetEditorSelection(root, low, high) { return false }
    if snapshot.FocusId != focus.Generation { return false }
    if !HandleComposition(root, snapshot.Text.Substring(low, high - low), 0, high - low) {
      if snapshot.FocusId == focus.Generation {
        SetEditorSelection(root, snapshot.SelectionStart, snapshot.SelectionEnd)
      }
      return false
    }
    if snapshot.FocusId != focus.Generation { return false }
    entryCompositionBefore = before
    return SetEditorSelection(root, snapshot.SelectionStart, snapshot.SelectionEnd)
  }

  internal func FinishComposition(root Node?) bool {
    guard let n = focus.FocusedNode() else { return false }
    let generation = focus.Generation
    if n.Kind == NodeKind.Editor {
      guard let controller = n.EditorController else { return false }
      if controller.Composition == nil { return true }
      if n.EditorReadOnly { return false }
      guard let snapshot = EditorSnapshot() else { return false }
      let result = controller.CommitComposition()
      if result && generation == focus.Generation {
        SetEditorSelection(root, snapshot.SelectionStart, snapshot.SelectionEnd)
      }
      return result
    }
    if n.Kind != NodeKind.Entry { return false }
    guard let current = entryComposition else { return true }
    if n.EditorReadOnly { return false }
    let before = entryCompositionBefore
    let anchor = n.Anchor
    let active = n.Caret
    cancelEntryComposition(n)
    commitEdit(root, n, before, replaceEntryComposition(before, current, current.Text))
    if generation == focus.Generation { SetEditorSelection(root, anchor, active) }
    return true
  }

  internal func DeleteSurroundingText(root Node?, beforeLength int32, afterLength int32) bool {
    guard let current = EditorSnapshot(), let n = focus.FocusedNode() else { return false }
    if current.IsReadOnly || beforeLength < 0 || afterLength < 0 { return false }
    let selectionLow = Math.Min(current.SelectionStart, current.SelectionEnd)
    let selectionHigh = Math.Max(current.SelectionStart, current.SelectionEnd)
    let low = current.CompositionStart < 0 ? selectionLow : Math.Min(selectionLow, current.CompositionStart)
    let high = current.CompositionEnd < 0 ? selectionHigh : Math.Max(selectionHigh, current.CompositionEnd)
    let start = beforeLength == 0 ? low : textBoundary(current.Text, low - Math.Min(beforeLength, low), false)
    let end = afterLength == 0 ? high : textBoundary(current.Text, high + Math.Min(afterLength, current.Text.Length - high), true)
    let selected = current.Text.Substring(low, high - low)
    if start == low && end == high { return true }
    if current.CompositionStart >= 0 {
      return deleteAroundComposition(root, n, current, start, low, high, end)
    }
    if !SetEditorSelection(root, start, end) { return false }
    if current.FocusId != focus.Generation { return false }
    if n.Kind == NodeKind.Editor {
      guard let controller = n.EditorController else { return false }
      if !controller.Execute(TextCommand {
        Kind: selected.Length == 0 ? TextCommandKind.DeleteBackward : TextCommandKind.Insert,
        Text: selected }) {
          if current.FocusId == focus.Generation {
            SetEditorSelection(root, current.SelectionStart, current.SelectionEnd)
          }
          return false
        }
    } else {
      let before = editState(n)
      commitEdit(root, n, before, Edit.Insert(before, selected))
    }
    if current.FocusId != focus.Generation { return true }
    let anchor = current.SelectionStart <= current.SelectionEnd ? start : start + selected.Length
    let active = current.SelectionStart <= current.SelectionEnd ? start + selected.Length : start
    return SetEditorSelection(root, anchor, active)
  }

  private func deleteAroundComposition(root Node?, n Node, snapshot FocusedEditorSnapshot,
    start int32, low int32, high int32, end int32) bool{
      let pending = if n.Kind == NodeKind.Editor { n.EditorController?.Composition }
      else { entryComposition }
      guard let current = pending else { return false }
      let effectiveChanges = []TextChange{
        TextChange{ Range: TextRange{ Start: start, Length: low - start }, InsertedText: "" },
        TextChange{ Range: TextRange{ Start: high, Length: end - high }, InsertedText: "" },
      }
      let documentChanges = List[TextChange]()
      if start < low {
        documentChanges.Add(TextChange{ Range: TextRange{ Start: start, Length: low - start }, InsertedText: "" })
      }
      if high < end {
        documentChanges.Add(TextChange{ Range: TextRange{
          Start: high - current.Text.Length + current.Range.Length,
          Length: end - high }, InsertedText: "" })
      }
      let value = snapshot.Text.Substring(0, start) + snapshot.Text.Substring(low, high - low)
      +snapshot.Text.Substring(end)
      let selected = TextSelection{
        Anchor: rebaseTextPosition(TextPosition{ Offset: snapshot.SelectionStart,
          Affinity: TextAffinity.Upstream }, effectiveChanges),
        Active: rebaseTextPosition(TextPosition{ Offset: snapshot.SelectionEnd,
          Affinity: TextAffinity.Downstream }, effectiveChanges),
      }
      let next = TextComposition{
        Range: rebaseTextRange(current.Range, documentChanges),
        Text: current.Text,
        SelectionStart: current.SelectionStart,
        SelectionLength: current.SelectionLength,
        EffectiveSelection: selected,
      }
      if n.Kind == NodeKind.Editor {
        guard let controller = n.EditorController else { return false }
        if !controller.ApplyPlatformCompositionDeletion(documentChanges.ToArray()) { return false }
      } else {
        let before = entryCompositionBefore
        var committed = before.Text
        var removed int32 = 0
        for change in documentChanges {
          committed = committed.Remove(change.Range.Start - removed, change.Range.Length)
          removed = removed + change.Range.Length
        }
        entryCompositionBefore = EditState{ Text: committed,
          Anchor: rebaseTextPosition(TextPosition{ Offset: before.Anchor }, documentChanges).Offset,
          Caret: rebaseTextPosition(TextPosition{ Offset: before.Caret }, documentChanges).Offset }
        entryComposition = next
        n.Buffer = value
        n.Anchor = selected.Anchor.Offset
        n.Caret = selected.Active.Offset
        n.BlinkT = 0.0
        FollowCaret(n)
        let changed = before.Text != committed
        if changed {
          n.EntryHistory ??= EntryUndoHistory()
          n.EntryHistory!!.Record(before, entryCompositionBefore, false)
        }
        let owner = changed ? CellOwnership.Within(root, n) : nil
        try {
          if changed { CallbackDispatch.Invoke(n.OnChange, committed, owner) }
        } finally {
          if snapshot.FocusId == focus.Generation { updateTextInputArea(n) }
        }
        return true
      }
      if snapshot.FocusId == focus.Generation { updateTextInputArea(n) }
      return true
    }

  internal func ExecuteEditorCommand(root Node?, resolver Resolver, requested TextCommand) bool {
    var command = requested
    let focused = focus.FocusedNode()
    if command.Kind == TextCommandKind.Copy && SelectableRange.HasSelection
      && (focused == nil || (isWithinPortal(focused) && !focused.Selectable
        && focused.Kind != NodeKind.Entry && focused.Kind != NodeKind.Editor)) {
      let value = SelectableRange.GetSelectedText()
      return value == "" || clipboardSet(value)
    }
    guard let n = focused else { return false }
    if !canReceiveInput(n) { return false }
    if n.Selectable {
      if command.Kind == TextCommandKind.Copy {
        let value = SelectedText()
        return value == "" || clipboardSet(value)
      }
      if command.Kind == TextCommandKind.SelectAll {
        if let tree = root {
          return SelectableRange.SelectAllInScope(tree, n)
        }
        return SelectableText.Execute(n, command)
      }
      if !command.ExtendSelection && SelectableRange.IsMultiNode {
        SelectableRange.CollapseToFocused(n)
      }
      return SelectableText.Execute(n, command)
    }
    if n.Kind == NodeKind.Entry && n.EditorReadOnly && !readOnlyCommand(command.Kind) { return false }
    if command.Kind == TextCommandKind.CancelEdit {
      if n.Kind != NodeKind.Entry { return false }
      HandleCompositionCancel(root)
      commitEdit(root, n, editState(n), EditState{
        Text: n.PreFocus, Anchor: n.PreFocus.Length, Caret: n.PreFocus.Length })
      if focus.FocusedNode() == n { focus.SetFocus(resolver, nil) }
      return true
    }
    if command.Kind == TextCommandKind.CancelComposition { return HandleCompositionCancel(root) }
    if command.Kind == TextCommandKind.CommitComposition { return FinishComposition(root) }
    if command.Kind == TextCommandKind.UpdateComposition || command.Kind == TextCommandKind.BeginComposition {
      return HandleComposition(root, command.Text ?? "", 0, 0)
    }
    if command.Kind == TextCommandKind.Insert {
      return HandleChar(root, command.Text ?? "")
    }
    let isPaste = command.Kind == TextCommandKind.Paste || command.Kind == TextCommandKind.PastePlainText
    if isPaste && command.Text != nil
      && (command.Text == "" || !ClipboardTransfer.TextFits(command.Text)) { return false }
    if n.Kind == NodeKind.Editor && isPaste {
      if n.EditorReadOnly { return false }
      guard let controller = n.EditorController else { return false }
      if !controller.InterceptPaste(command) { return false }
    }
    if isPaste && command.Text == nil {
      if let owner = resolver.Owner && host != nil {
        let pending = owner.Clipboard.ReadTextAsync()
        if pending.IsCompletedSuccessfully {
          command = TextCommand{ Kind: command.Kind, Text: pending.Result ?? "" }
        } else if !pending.IsCompleted {
          applyAsyncPaste(owner, resolver, NodeMount(n), focus.Generation, command.Kind, pending)
          return true
        } else {
          return false
        }
      } else {
        command = TextCommand{ Kind: command.Kind, Text: clipboardGet() }
      }
    }
    if isPaste
      && (command.Text == "" || !ClipboardTransfer.TextFits(command.Text ?? "")) { return false }
    if (n.Kind != NodeKind.Editor || !isPaste)
      && !FinishComposition(root) { return false }
    if n.Kind == NodeKind.Editor {
      if n.EditorReadOnly && !readOnlyCommand(command.Kind) { return false }
      guard let controller = n.EditorController else { return false }
      if command.Kind == TextCommandKind.Copy || command.Kind == TextCommandKind.Cut {
        let value = controller.CopySelection(command)
        if value == "" { return true }
        if !clipboardSet(value) { return false }
        return command.Kind != TextCommandKind.Cut || controller.ExecuteIntercepted(command)
      }
      let result = isPaste
        ? controller.ExecuteIntercepted(command) : controller.Execute(command)
      if result {
        n.BlinkT = 0.0
        updateTextInputArea(n)
      }
      return result
    }
    if n.Kind != NodeKind.Entry { return false }
    if let history = n.EntryHistory { history.Typing = false }
    let before = editState(n)
    var after = before
    switch command.Kind {
      case TextCommandKind.Undo { return restoreEntry(root, n, false) }
      case TextCommandKind.Redo { return restoreEntry(root, n, true) }
      case TextCommandKind.DeleteBackward { after = Edit.Backspace(before) }
      case TextCommandKind.DeleteForward { after = Edit.Delete(before) }
      case TextCommandKind.DeleteWordBackward { after = Edit.KillWordLeft(before) }
      case TextCommandKind.DeleteWordForward { after = Edit.KillWordRight(before) }
      case TextCommandKind.MoveLeft { commitVisualMove(n, -1, command.ExtendSelection)
        return true }
      case TextCommandKind.MoveRight { commitVisualMove(n, 1, command.ExtendSelection)
        return true }
      case TextCommandKind.MoveWordLeft { after = Edit.WordLeft(before, command.ExtendSelection) }
      case TextCommandKind.MoveWordRight { after = Edit.WordRight(before, command.ExtendSelection) }
      case TextCommandKind.MoveLineStart { commitVisualEdge(n, false, command.ExtendSelection)
        return true }
      case TextCommandKind.MoveLineEnd { commitVisualEdge(n, true, command.ExtendSelection)
        return true }
      case TextCommandKind.MoveDocumentStart { after = Edit.Home(before, command.ExtendSelection) }
      case TextCommandKind.MoveDocumentEnd { after = Edit.End(before, command.ExtendSelection) }
      case TextCommandKind.SelectAll { after = Edit.SelectAll(before) }
      case TextCommandKind.SelectWord {
        let position = command.Position?.Offset ?? before.Caret
        after = Edit.SelectWordAt(before, position)
        if command.ExtendSelection {
          let selected = TextSelectionRanges.Extend(TextRange{ Start: before.Anchor },
            TextRange{ Start: after.Anchor, Length: after.Caret - after.Anchor })
          after.Anchor = selected.Anchor.Offset
          after.Caret = selected.Active.Offset
        }
      }
      case TextCommandKind.SelectLine { after = Edit.SelectAll(before) }
      case TextCommandKind.Copy {
        if n.Password { return false }
        return clipboardSet(Edit.Selected(before))
      }
      case TextCommandKind.Cut {
        if n.Password { return false }
        if !clipboardSet(Edit.Selected(before)) { return false }
        after = Edit.Insert(before, "")
      }
      case TextCommandKind.Paste, TextCommandKind.PastePlainText { after = Edit.Insert(before, sanitize(command.Text ?? "")) }
      case TextCommandKind.Submit {
        let owner = CellOwnership.Within(root, n)
        CallbackDispatch.Invoke(n.OnSubmit, n.Buffer, owner)
        return true
      }
      case _ { return false }
    }
    commitEdit(root, n, before, after)
    return true
  }

  private async func applyAsyncPaste(owner Window, resolver Resolver, targetMount NodeMount,
    generation int64, kind TextCommandKind, pending System.Threading.Tasks.Task[string?]) void {
    var pasted string? = nil
    try { pasted = await pending.ConfigureAwait(false) }
    catch (_ Exception) { return }
    guard let textValue = pasted else { return }
    if textValue == "" || !ClipboardTransfer.TextFits(textValue) { return }
    owner.Post(() -> {
      guard let live = targetMount.Current else { return }
      if focus.FocusedNode() != live || focus.Generation != generation || live.EditorReadOnly { return }
      if ExecuteEditorCommand(owner.Tree, resolver, TextCommand{ Kind: kind, Text: textValue }) {
        resolver.Flush()
        owner.InvalidatePlatformInput()
      }
    })
  }

  private func restoreEntry(root Node?, n Node, redo bool) bool {
    guard let history = n.EntryHistory else { return false }
    let source = redo ? history.Redo : history.Undo
    if source.Count == 0 { return false }
    let target = redo ? history.Undo : history.Redo
    let before = editState(n)
    let node = source.Last!!
    let step = node.Value
    source.RemoveLast()
    target.AddLast(node)
    commitEdit(root, n, before, redo ? step.After : step.Before, record: false)
    return true
  }

  private func updateEntryComposition(n Node, value TextCompositionEvent) bool {
    let clean = sanitize(value.Text)
    let selected = normalizeComposition(clean, Math.Min(value.SelectionStart, clean.Length),
      Math.Min(value.SelectionLength, clean.Length - Math.Min(value.SelectionStart, clean.Length)))
    if entryComposition == nil { entryCompositionBefore = editState(n) }
    let before = entryCompositionBefore
    let textRange = if let current = entryComposition { current.Range }
    else { TextRange{ Start: Math.Min(before.Caret, before.Anchor), Length: Math.Abs(before.Caret - before.Anchor) } }
    entryComposition = TextComposition{ Range: textRange, Text: clean,
      SelectionStart: selected.SelectionStart, SelectionLength: selected.SelectionLength }
    n.Buffer = before.Text.Substring(0, textRange.Start) + clean + before.Text.Substring(textRange.Start + textRange.Length)
    n.Anchor = textRange.Start + selected.SelectionStart
    n.Caret = n.Anchor + selected.SelectionLength
    n.BlinkT = 0.0
    FollowCaret(n)
    updateTextInputArea(n)
    return true
  }

  private func setEffectiveCompositionSelection(n Node, anchor int32, active int32,
    anchorAffinity TextAffinity = TextAffinity.Upstream, activeAffinity TextAffinity = TextAffinity.Downstream) {
    let selected = TextSelection{
      Anchor: TextPosition{ Offset: anchor, Affinity: anchorAffinity },
      Active: TextPosition{ Offset: active, Affinity: activeAffinity },
    }
    if n.Kind == NodeKind.Editor {
      n.EditorController?.SetEffectiveCompositionSelection(selected)
    } else {
      n.Anchor = anchor
      n.Caret = active
      n.AnchorAffinity = anchorAffinity
      n.CaretAffinity = activeAffinity
      guard let current = entryComposition else { return }
      entryComposition = TextComposition{ Range: current.Range, Text: current.Text,
        SelectionStart: current.SelectionStart, SelectionLength: current.SelectionLength,
        EffectiveSelection: selected }
      FollowCaret(n)
    }
    n.BlinkT = 0.0
  }

  private func cancelEntryComposition(n Node) bool {
    if n.Kind != NodeKind.Entry || entryComposition == nil { return false }
    n.Buffer = entryCompositionBefore.Text
    n.Caret = entryCompositionBefore.Caret
    n.Anchor = entryCompositionBefore.Anchor
    entryComposition = nil
    n.BlinkT = 0.0
    FollowCaret(n)
    updateTextInputArea(n)
    return true
  }

  private func replaceEntryComposition(before EditState, current TextComposition, value string) EditState ->
  Edit.Insert(EditState{ Text: before.Text, Anchor: current.Range.Start,
    Caret: current.Range.Start + current.Range.Length }, value)

  private func readOnlyCommand(kind TextCommandKind) bool -> kind == TextCommandKind.Copy
    || kind == TextCommandKind.SelectAll || kind == TextCommandKind.Submit
    || kind == TextCommandKind.SelectWord || kind == TextCommandKind.SelectLine
    || (kind >= TextCommandKind.MoveLeft && kind <= TextCommandKind.PageDown)

  private func textBoundary(value string, offset int32, forward bool) int32 {
    if offset == value.Length { return offset }
    let starts = UnicodeGraphemes.Starts(value)
    return forward ? compositionBoundaryAfter(starts, value.Length, offset) : compositionBoundaryBefore(starts, offset)
  }

  private func editorCaretArea(n Node) ElementRect {
    var left float32
    var top float32
    var width float32 = 1.5F
    var height float32
    if n.Kind == NodeKind.Editor {
      guard let controller = n.EditorController else { return ElementRect{} }
      let caret = if let current = controller.Composition {
        TextEditorLayouts.CompositionCaretRect(n, current)
      } else { TextEditorLayouts.CaretRect(n, controller.Selection.Active) }
      left = n.Rect.X + caret.X
      top = n.Rect.Y + caret.Y
      width = caret.W
      height = caret.H
    } else {
      let metrics = TextMetrics.Shared
      left = metrics.EntryOriginX(n, metrics.BufferShape(n)) + metrics.CaretX(n, n.Caret)
      top = BoxGeometry.ContentTop(n)
      height = BoxGeometry.ContentHeight(n)
    }
    let p0 = TransformGeometry.NodeToWindow(n, left, top)
    let p1 = TransformGeometry.NodeToWindow(n, left + width, top)
    let p2 = TransformGeometry.NodeToWindow(n, left, top + height)
    let p3 = TransformGeometry.NodeToWindow(n, left + width, top + height)
    if !p0.Valid || !p1.Valid || !p2.Valid || !p3.Valid { return ElementRect{} }
    let x = TransformGeometry.min4(p0.X, p1.X, p2.X, p3.X)
    let y = TransformGeometry.min4(p0.Y, p1.Y, p2.Y, p3.Y)
    return ElementRect{ X: float64(x), Y: float64(y),
      Width: float64(TransformGeometry.max4(p0.X, p1.X, p2.X, p3.X) - x),
      Height: float64(TransformGeometry.max4(p0.Y, p1.Y, p2.Y, p3.Y) - y) }
  }
}

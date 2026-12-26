package Goo

import System
import System.Collections.Generic
import System.Threading

internal enum TextDocumentMutationKind { Normal; Undo; Redo }

internal data struct TextDocumentMutation(
  Kind TextDocumentMutationKind, Transaction TextHistoryTransaction,
  DiscardedTransactions IReadOnlyList[TextHistoryTransaction]?
) { }

/// Provides an immutable, thread-safe view of one text document version.
public class TextSnapshot {
  private let root TextPieceNode

  internal init(document TextDocument) {
    ArgumentNullException.ThrowIfNull(document)
    root = document.SnapshotRoot()
    Version = document.Version
  }

  /// Gets the version represented by this snapshot.
  public prop Version int64 { get; }
  /// Gets the document length in UTF-16 code units.
  public prop Length int32 { get -> root.Length }
  /// Gets the number of logical lines.
  public prop LineCount int32 { get -> root.LineCount }

  /// Gets all text in this snapshot.
  /// @returns The complete snapshot text.
  public func GetText() string -> root.Text

  /// Gets text in a UTF-16 range.
  /// @param textRange The range to read.
  /// @returns The text in the range.
  public func GetText(textRange TextRange) string -> root.GetText(textRange)

  /// Gets the content range of a logical line, excluding its line ending.
  /// @param line The zero-based line index.
  /// @returns The line content range.
  public func GetLineRange(line int32) TextRange -> root.GetLineRange(line)

  /// Gets the content of a logical line, excluding its line ending.
  /// @param line The zero-based line index.
  /// @returns The line content.
  public func GetLineText(line int32) string -> root.GetLineText(line)

  /// Gets the logical line that contains a UTF-16 offset.
  /// @param offset The zero-based UTF-16 offset.
  /// @returns The zero-based line index.
  public func GetLineIndex(offset int32) int32 -> root.GetLineIndex(offset)
}

/// Stores editable text and versioned immutable snapshots.
public class TextDocument {
  shared { private const HistoryLimit int32 = 1000 }

  private var root TextPieceNode = TextPieceNode("")
  private var version int64
  private var changed CellHandlers[Action[TextDocumentChange]]
  private let undoHistory LinkedList[(List[TextHistoryTransaction], object?)] =
    LinkedList[(List[TextHistoryTransaction], object?)]()
  private let redoHistory LinkedList[(List[TextHistoryTransaction], object?)] =
    LinkedList[(List[TextHistoryTransaction], object?)]()
  private let groupHistory List[TextHistoryTransaction] = List[TextHistoryTransaction]()
  private var undoGroupDepth int32

  /// Occurs after one document transaction commits.
  public event Changed Action[TextDocumentChange] {
    add { changed.Add(value) }
    remove { changed.Remove(value) }
  }
  internal var Committed Action[TextDocumentChange]?

  /// Creates an empty document.
  public init() { }

  /// Creates a document from text without normalizing its line endings.
  /// @param text The initial UTF-16 text.
  public convenience init(text string) {
    init()
    validateUtf16Text(text, "text")
    if text.Length != 0 { root = TextPieceNode(text) }
  }

  /// Gets the document length in UTF-16 code units.
  public prop Length int32 { get -> root.Length }
  /// Gets the number of logical lines.
  public prop LineCount int32 { get -> root.LineCount }
  /// Gets the monotonically increasing document version.
  public prop Version int64 { get -> version }
  /// Gets whether an undo operation is available.
  public prop CanUndo bool { get -> undoHistory.Count != 0 || groupHistory.Count != 0 }
  /// Gets whether a redo operation is available.
  public prop CanRedo bool { get -> redoHistory.Count != 0 }

  /// Creates an immutable snapshot of the current document version.
  /// @returns The immutable snapshot.
  public func Snapshot() TextSnapshot -> TextSnapshot(this)

  internal func SnapshotRoot() TextPieceNode -> root
  internal prop CurrentMutation TextDocumentMutation? { get; private set }

  /// Gets all document text.
  /// @returns The complete document text.
  public func GetText() string -> root.Text

  /// Gets text in a UTF-16 range.
  /// @param textRange The range to read.
  /// @returns The text in the range.
  public func GetText(textRange TextRange) string -> root.GetText(textRange)

  /// Gets the content range of a logical line, excluding its line ending.
  /// @param line The zero-based line index.
  /// @returns The line content range.
  public func GetLineRange(line int32) TextRange -> root.GetLineRange(line)

  /// Gets the content of a logical line, excluding its line ending.
  /// @param line The zero-based line index.
  /// @returns The line content.
  public func GetLineText(line int32) string -> root.GetLineText(line)

  /// Gets the logical line that contains a UTF-16 offset.
  /// @param offset The zero-based UTF-16 offset.
  /// @returns The zero-based line index.
  public func GetLineIndex(offset int32) int32 -> root.GetLineIndex(offset)

  /// Applies one replacement against the current document version.
  /// @param change The replacement to apply.
  /// @returns The committed change description.
  public func Apply(change TextChange) TextDocumentChange ->
    applyTransaction([]TextChange{change}, true, nil, TextDocumentMutationKind.Normal, nil)

  /// Applies ordered, non-overlapping replacements against the current version.
  /// @param changes The replacements, interpreted against the pre-edit snapshot.
  /// @returns The committed change description.
  public func ApplyTransaction(changes IReadOnlyList[TextChange]) TextDocumentChange ->
    applyTransaction(copyList(changes), true, nil, TextDocumentMutationKind.Normal, nil)

  internal func ApplyControllerTransaction(changes []TextChange, historyGroup object) TextDocumentChange ->
    applyTransaction(changes, true, historyGroup, TextDocumentMutationKind.Normal, nil)

  internal func ApplyStyledTransaction(
    changes IReadOnlyList[TextChange], layer TextPresentationLayer, styles IReadOnlyList[TextStyleRange]
  ) TextDocumentChange {
    let copied = copyList(changes)
    return applyTransaction(copied.Length == 0 ? []TextChange{TextChange(TextRange{}, "")} : copied,
      true, nil, TextDocumentMutationKind.Normal, nil, layer, styles)
  }

  private func copyList(changes IReadOnlyList[TextChange]) []TextChange {
    ArgumentNullException.ThrowIfNull(changes)
    let copy = [changes.Count]TextChange
    for i in 0 ... copy.Length { copy[i] = changes[i] }
    return copy
  }

  /// Starts an undo group scope. Dispose the returned scope to commit its edits as one history entry.
  /// Nested scopes commit when the outer scope is disposed.
  /// @returns A disposable scope that closes this undo group.
  public func UndoGroup() UndoGroupScope {
    undoGroupDepth++
    return UndoGroupScope(this)
  }

  internal func endUndoGroup() {
    if undoGroupDepth == 0 { throw InvalidOperationException("No undo group is active") }
    if --undoGroupDepth == 0 { commitUndoGroup() }
  }

  /// Creates an undo boundary within an active group.
  public func BreakUndoGroup() -> commitUndoGroup()

  /// Reverts the most recent undo group.
  /// @returns True when a group was reverted.
  public func Undo() bool -> stepHistory(false)

  /// Reapplies the most recently reverted undo group.
  /// @returns True when a group was reapplied.
  public func Redo() bool -> stepHistory(true)

  private func stepHistory(redo bool) bool {
    commitUndoGroup()
    let from = redo ? redoHistory : undoHistory
    if from.Count == 0 { return false }
    let node = from.Last!!
    from.RemoveLast()
    let txs = node.Value.Item1
    let kind = redo ? TextDocumentMutationKind.Redo : TextDocumentMutationKind.Undo
    for k in 0 ... txs.Count {
      let tx = txs[redo ? k : txs.Count - 1 - k]
      applyTransaction(redo ? tx.ForwardChanges : tx.UndoChanges, false, nil, kind, tx)
    }
    (redo ? undoHistory : redoHistory).AddLast(node)
    return true
  }

  private func applyTransaction(
    changes []TextChange, recordHistory bool, historyGroup object?,
    mutationKind TextDocumentMutationKind, transaction TextHistoryTransaction?,
    layer TextPresentationLayer? = nil, styles IReadOnlyList[TextStyleRange]? = nil
  ) TextDocumentChange {
    var (prevEnd, noOp, totalDelta) = (0, true, 0)
    for i in 0 ... changes.Length {
      let c = changes[i]
      validateTextRange(root, c.Range)
      validateUtf16Text(c.InsertedText, "changes")
      if i != 0 && c.Range.Start < prevEnd {
        throw ArgumentException("Changes must be ordered and non-overlapping", "changes")
      }
      if c.Range.Length != 0 || c.InsertedText.Length != 0 { noOp = false }
      totalDelta += c.InsertedText.Length - c.Range.Length
      prevEnd = c.Range.End
    }
    if layer == nil && transaction == nil && noOp {
      return TextDocumentChange(version, version, Array.AsReadOnly(changes))
    }
    let (before, beforeVersion) = (root.Text, version)
    let inv = transaction == nil ? [changes.Length]TextChange : nil
    let text = [before.Length + totalDelta]char
    var (pos, end, delta) = (0, 0, 0)
    for i in 0 ... changes.Length {
      let c = changes[i]
      let (kept, added) = (c.Range.Start - pos, c.InsertedText.Length)
      if kept > 0 { before.CopyTo(pos, text, end, kept) }
      if added > 0 { c.InsertedText.CopyTo(0, text, end + kept, added) }
      end += kept + added
      if inv != nil {
        inv[i] = TextChange(TextRange(c.Range.Start + delta, added),
          c.Range.Length == 0 ? "" : before.Substring(c.Range.Start, c.Range.Length))
        delta += added - c.Range.Length
      }
      pos = c.Range.End
    }
    if pos < before.Length { before.CopyTo(pos, text, end, before.Length - pos) }
    let tx = transaction ?? TextHistoryTransaction(changes, inv!!)
    let nextRoot = noOp ? root : TextPieceNode(String(text))
    if let fmt = layer { fmt.RecordFormatting(tx, styles!!, nextRoot) }
    root = nextRoot
    version++
    let committed = TextDocumentChange(beforeVersion, version, Array.AsReadOnly(changes))
    let discarded = recordHistory ? record(tx, historyGroup) : nil
    let prevMutation = CurrentMutation
    CurrentMutation = TextDocumentMutation(mutationKind, tx, discarded)
    if let fmt = layer { fmt.RestoreFormatting(tx, false) }
    else if let src = tx.FormattingLayer?.Target as TextPresentationLayer? {
      src.RestoreFormatting(tx, mutationKind == TextDocumentMutationKind.Undo)
    }
    try {
      Committed?(committed)
      changed.Raise(committed, (h, v) -> h(v))
    } finally { CurrentMutation = prevMutation }
    return committed
  }

  private func record(
    tx TextHistoryTransaction, historyGroup object?
  ) IReadOnlyList[TextHistoryTransaction]? {
    var discarded List[TextHistoryTransaction]? = nil
    if redoHistory.Count != 0 {
      discarded = List[TextHistoryTransaction]()
      for entry in redoHistory { discarded.AddRange(entry.Item1) }
      redoHistory.Clear()
    }
    let coalescing = undoGroupDepth == 0 && historyGroup != nil
      && undoHistory.Count != 0 && undoHistory.Last!!.Value.Item2 == historyGroup
    if !coalescing && groupHistory.Count == 0 && undoHistory.Count == HistoryLimit {
      (discarded ??= List[TextHistoryTransaction]()).AddRange(undoHistory.First!!.Value.Item1)
      undoHistory.RemoveFirst()
    }
    if undoGroupDepth != 0 { groupHistory.Add(tx) }
    else if coalescing { undoHistory.Last!!.Value.Item1.Add(tx) }
    else { undoHistory.AddLast((List[TextHistoryTransaction]{tx}, historyGroup)) }
    return discarded
  }

  private func commitUndoGroup() {
    if groupHistory.Count == 0 { return }
    undoHistory.AddLast((List[TextHistoryTransaction](groupHistory), nil))
    while undoHistory.Count > HistoryLimit { undoHistory.RemoveFirst() }
    groupHistory.Clear()
  }
}

/// Closes an undo group opened by TextDocument.UndoGroup when disposed.
public struct UndoGroupScope : IDisposable {
  private var document TextDocument?
  internal init(document TextDocument) { this.document = document }

  /// Ends the undo group if this scope has not already been disposed.
  public func Dispose() {
    guard let target = document else { return }
    document = nil
    target.endUndoGroup()
  }
}

internal sealed class TextHistoryTransaction(forward []TextChange, undo []TextChange) {
  internal let ForwardChanges []TextChange = forward
  internal let UndoChanges []TextChange = undo
  internal var FormattingLayer WeakReference?
}

internal sealed class TextPieceNode(text string) {
  internal let Text string = text
  private var lineStarts ([]int32)?

  internal prop Length int32 { get -> Text.Length }
  internal prop LineCount int32 { get -> starts().Length }

  internal func GetText(r TextRange) string {
    validateTextRange(this, r)
    return r.Length == 0 ? "" : Text.Substring(r.Start, r.Length)
  }

  internal func GetLineRange(line int32) TextRange {
    let s = starts()
    if line < 0 || line >= s.Length { throw ArgumentOutOfRangeException("line") }
    let start = s[line]
    if line == s.Length - 1 { return TextRange(start, Text.Length - start) }
    let next = s[line + 1]
    let crlf = Text[next - 1] == '\n' && next - 2 >= start && Text[next - 2] == '\r'
    return TextRange(start, next - (crlf ? 2 : 1) - start)
  }

  internal func GetLineText(line int32) string -> GetText(GetLineRange(line))

  internal func GetLineIndex(offset int32) int32 {
    validateTextOffset(this, offset)
    let idx = Array.BinarySearch(starts(), offset)
    return idx >= 0 ? idx : ~idx - 1
  }

  private func starts() []int32 {
    if let cached = Volatile.Read(in lineStarts) { return cached }
    let list = List[int32]{0}
    var i = 0
    while i < Text.Length {
      let ch = Text[i]
      if ch == '\r' && i + 1 < Text.Length && Text[i + 1] == '\n' { i++ }
      if ch is '\r' or '\n' { list.Add(i + 1) }
      i++
    }
    let arr = list.ToArray()
    Volatile.Write(ref lineStarts, arr)
    return arr
  }
}

internal func isSplitSurrogate(text string, offset int32) bool ->
  offset > 0 && offset < text.Length && Char.IsHighSurrogate(text[offset - 1])
    && Char.IsLowSurrogate(text[offset])

internal func textLength(root TextPieceNode?) int32 -> root?.Length ?? 0

internal func validateTextRange(root TextPieceNode?, r TextRange) {
  if r.Start < 0 || r.Length < 0 || r.Start > textLength(root) - r.Length {
    throw ArgumentOutOfRangeException("textRange")
  }
  validateTextOffset(root, r.Start)
  validateTextOffset(root, r.End)
}

internal func validateTextOffset(root TextPieceNode?, offset int32) {
  let len = textLength(root)
  if offset < 0 || offset > len || (root != nil && isSplitSurrogate(root.Text, offset)) {
    throw ArgumentOutOfRangeException("offset")
  }
}

internal func CoreSubTextUtf16Error(text string) string? {
  var i = 0
  while i < text.Length {
    let ch = text[i++]
    if Char.IsHighSurrogate(ch) {
      if i >= text.Length || !Char.IsLowSurrogate(text[i++]) {
        return "Text contains an unpaired high surrogate"
      }
    } else if Char.IsLowSurrogate(ch) { return "Text contains an unpaired low surrogate" }
  }
  return nil
}

internal func validateUtf16Text(text string, name string) {
  if text == nil { throw ArgumentNullException(name) }
  if let err = CoreSubTextUtf16Error(text) { throw ArgumentException(err, name) }
}

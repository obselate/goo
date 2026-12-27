package Goo

import System
import System.Collections.Generic
import System.Threading

internal enum TextProjectionKind { Replacement; Hidden; InlineSlot; BlockSlot }

internal data struct TextPresentationLayerChange(
  Range TextRange, All bool, SlotChildrenChanged bool
) { }

internal sealed class TextPresentationProjection {
  internal prop Key string { get; }
  internal prop Kind TextProjectionKind { get; private set }
  internal prop Range TextRange { get; private set }
  internal prop Text string { get; private set }
  internal prop Content Blob? { get; private set }

  internal init(key string, textRange TextRange) {
    if String.IsNullOrEmpty(key) { throw ArgumentException("Key must be non-empty", "key") }
    if textRange.Start < 0 || textRange.Length <= 0 {
      throw ArgumentException("A projection requires a non-empty range", "textRange")
    }
    Key = key
    Kind = TextProjectionKind.Hidden
    Range = textRange
    Text = ""
  }

  internal func Update(nextKind TextProjectionKind, nextRange TextRange, nextText string, nextContent Blob?) {
    Kind = nextKind
    Range = nextRange
    Text = nextText
    Content = nextContent
  }

  internal func Rebase(nextRange TextRange) -> Range = nextRange
}

private sealed data class HistoryEntry(
  Key string, OriginalRange TextRange, Index int32, Proj TextPresentationProjection?
) {
  internal var Active bool
}

private sealed class HistoryMap {
  private let byTx Dictionary[TextHistoryTransaction, List[HistoryEntry]] =
    Dictionary[TextHistoryTransaction, List[HistoryEntry]]()

  internal func TryGet(tx TextHistoryTransaction, out list List[HistoryEntry]) bool ->
    byTx.TryGetValue(tx, out list)

  internal func Find(tx TextHistoryTransaction, key string) HistoryEntry? {
    if byTx.TryGetValue(tx, out var list) { for e in list { if e.Key == key { return e } } }
    return nil
  }

  internal func Record(
    mutation TextDocumentMutation?, key string, orig TextRange, index int32 = 0,
    proj TextPresentationProjection? = nil
  ) {
    guard let cur = mutation && cur.Kind != TextDocumentMutationKind.Undo else { return }
    if !byTx.TryGetValue(cur.Transaction, out var list) {
      list = List[HistoryEntry]()
      byTx.Add(cur.Transaction, list)
    }
    list.RemoveAll(e -> e.Key == key)
    list.Add(HistoryEntry(key, orig, index, proj))
  }

  internal func Discard(key string) {
    for tx in List[TextHistoryTransaction](byTx.Keys) {
      let list = byTx[tx]
      list.RemoveAll(e -> e.Key == key)
      if list.Count == 0 { byTx.Remove(tx) }
    }
  }

  internal func DiscardTx(tx TextHistoryTransaction) -> byTx.Remove(tx)
  internal func Clear() -> byTx.Clear()
}

/// Owns keyed text styles and atomic source projections for one document.
public class TextPresentationLayer : IDisposable {
  shared { private var nextIdentity int64 }

  private let styleSpans List[TextStyleRange] = List[TextStyleRange]()
  private let projections List[TextPresentationProjection] = List[TextPresentationProjection]()
  private let projHistory HistoryMap = HistoryMap()
  private let styleHistory HistoryMap = HistoryMap()
  private let formattingHistory Dictionary[TextHistoryTransaction, ([]TextStyleRange, []TextStyleRange)] =
    Dictionary[TextHistoryTransaction, ([]TextStyleRange, []TextStyleRange)]()
  private var cachedStyleSpans ([]TextStyleRange)?
  private var cachedProjections ([]TextPresentationProjection)?
  private var revision int64
  private var disposed bool

  internal var Changed ((TextPresentationLayerChange) -> void)?

  /// Creates a presentation layer bound to one document.
  /// @param document The document whose source ranges this layer references.
  public init(document TextDocument) {
    ArgumentNullException.ThrowIfNull(document)
    Document = document
    Identity = Interlocked.Increment(ref nextIdentity)
    Document.Committed += onDocumentChanged
  }

  /// Gets the document whose source ranges this layer references.
  public prop Document TextDocument { get; }
  internal prop Identity int64 { get; }
  /// Gets the monotonic revision of presentation-layer mutations.
  public prop Revision int64 { get -> revision }

  /// Returns an owned immutable snapshot of the layer's current source style spans.
  /// @returns Keyed source spans in declaration order.
  public func GetStyles() IReadOnlyList[TextStyleRange] {
    ensureLive()
    return Array.AsReadOnly[TextStyleRange](styleSpans.ToArray())
  }

  /// Commits source changes and the complete final style state as one undoable operation.
  /// @param changes Ordered source replacements against the current document.
  /// @param styles The complete post-edit style state. Projections retain normal rebase behavior.
  /// @returns The committed document change.
  public func ApplyTransaction(
    changes IReadOnlyList[TextChange], styles IReadOnlyList[TextStyleRange]
  ) TextDocumentChange {
    ensureLive()
    ArgumentNullException.ThrowIfNull(styles)
    return Document.ApplyStyledTransaction(changes, this, styles)
  }

  internal func RecordFormatting(
    tx TextHistoryTransaction, styles IReadOnlyList[TextStyleRange], finalRoot TextPieceNode?
  ) {
    formattingHistory.Add(tx, (styleSpans.ToArray(), validateStyles(styles, finalRoot, "styles")))
    tx.FormattingLayer = WeakReference(this)
  }

  internal func RestoreFormatting(tx TextHistoryTransaction, undo bool) {
    if disposed || !formattingHistory.TryGetValue(tx, out var h) { return }
    styleSpans.Clear()
    styleSpans.AddRange(undo ? h.Item1 : h.Item2)
  }

  /// Adds or updates a keyed style span.
  /// @param key The stable style-span key.
  /// @param textRange The source range to style.
  /// @param style Inline text fields only. Paragraph and box fields are rejected. An edit after this call throws.
  public func SetStyle(key string, textRange TextRange, style Style) {
    ensureLive()
    validateKey(key)
    validateTextRange(Document.SnapshotRoot(), textRange)
    validateInlineStyle(style, "style")
    style.FreezeStyle(typeof(TextPresentationLayer))
    styleHistory.Discard(key)
    formattingHistory.Clear()
    let (val, idx) = (TextStyleRange(key, textRange, style), styleIndex(key))
    let prev = idx < 0 ? textRange : styleSpans[idx].Range
    if idx < 0 { styleSpans.Add(val) } else { styleSpans[idx] = val }
    notify(TextPresentationLayerChange(rangeUnion(prev, textRange), false, false))
  }

  /// Replaces every style span in this layer without changing its projections.
  /// @param spans Ordered keyed inline styles. Later overlapping spans override earlier fields.
  public func ReplaceStyles(spans IReadOnlyList[TextStyleRange]) {
    ensureLive()
    ArgumentNullException.ThrowIfNull(spans)
    let next = validateStyles(spans, Document.SnapshotRoot(), "spans")
    if styleSpans.Count == 0 && next.Length == 0 { return }
    styleHistory.Clear()
    formattingHistory.Clear()
    styleSpans.Clear()
    styleSpans.AddRange(next)
    notify(TextPresentationLayerChange(TextRange{}, true, false))
  }

  /// Removes a keyed style span.
  /// @param key The style-span key.
  /// @returns True when a span was removed.
  public func RemoveStyle(key string) bool {
    ensureLive()
    formattingHistory.Clear()
    return removeItems(key, true, false)
  }

  /// Adds or updates an atomic source-range text replacement.
  /// @param key The stable projection key.
  /// @param textRange The source range to replace.
  /// @param text The replacement text.
  public func SetReplacement(key string, textRange TextRange, text string) {
    ArgumentNullException.ThrowIfNull(text)
    setProjection(key, TextProjectionKind.Replacement, textRange, text, nil)
  }

  /// Adds or updates a hidden atomic source range.
  /// @param key The stable projection key.
  /// @param textRange The source range to hide.
  public func SetHiddenRange(key string, textRange TextRange) ->
    setProjection(key, TextProjectionKind.Hidden, textRange, "", nil)

  /// Adds or updates an atomic inline Goo slot.
  /// @param key The stable projection key.
  /// @param textRange The source range represented by the slot.
  /// @param content The retained inline slot content.
  public func SetInlineSlot(key string, textRange TextRange, content Blob) ->
    setProjection(key, TextProjectionKind.InlineSlot, textRange, "", content)

  /// Adds or updates an atomic block Goo slot.
  /// @param key The stable projection key.
  /// @param textRange The source range represented by the slot.
  /// @param content The retained block slot content.
  public func SetBlockSlot(key string, textRange TextRange, content Blob) ->
    setProjection(key, TextProjectionKind.BlockSlot, textRange, "", content)

  /// Removes a keyed atomic projection.
  /// @param key The projection key.
  /// @returns True when a projection was removed.
  public func RemoveProjection(key string) bool -> removeItems(key, false, true)

  /// Removes matching style and projection keys.
  /// @param key The key to remove.
  /// @returns True when at least one item was removed.
  public func Remove(key string) bool -> removeItems(key, true, true)

  private func removeItems(key string, remStyle bool, remProj bool) bool {
    ensureLive()
    let (si, pi) = (remStyle ? styleIndex(key) : -1, remProj ? projectionIndex(key) : -1)
    if remProj { projHistory.Discard(key) }
    if remStyle { styleHistory.Discard(key) }
    if si < 0 && pi < 0 { return false }
    var changed = si >= 0 ? styleSpans[si].Range : projections[pi].Range
    let slotChanged = pi >= 0 && isSlot(projections[pi].Kind)
    if si >= 0 { styleSpans.RemoveAt(si) }
    if pi >= 0 {
      changed = rangeUnion(changed, projections[pi].Range)
      projections.RemoveAt(pi)
    }
    notify(TextPresentationLayerChange(changed, false, slotChanged))
    return true
  }

  /// Removes every style span and atomic projection from this layer.
  public func Clear() {
    ensureLive()
    clearHistories()
    if styleSpans.Count == 0 && projections.Count == 0 { return }
    let slotChanged = projections.Exists(p -> isSlot(p.Kind))
    styleSpans.Clear()
    projections.Clear()
    notify(TextPresentationLayerChange(TextRange{}, true, slotChanged))
  }

  /// Releases document subscriptions held by this layer.
  public func Dispose() {
    if disposed { return }
    disposed = true
    Document.Committed -= onDocumentChanged
    clearHistories()
  }

  internal func ReadStyleSpans() []TextStyleRange -> cachedStyleSpans ??= styleSpans.ToArray()
  internal func ReadProjections() []TextPresentationProjection ->
    cachedProjections ??= projections.ToArray()

  private func ensureLive() { if disposed { throw ObjectDisposedException("TextPresentationLayer") } }

  private func clearHistories() {
    projHistory.Clear()
    styleHistory.Clear()
    formattingHistory.Clear()
  }

  private func validateStyles(
    spans IReadOnlyList[TextStyleRange], root TextPieceNode?, paramName string
  ) []TextStyleRange {
    let (keys, next) = (HashSet[string](StringComparer.Ordinal), [spans.Count]TextStyleRange)
    for i in 0 ... next.Length {
      let span = spans[i]
      let key = span.Key ?? ""
      validateKey(key)
      if !keys.Add(key) { throw ArgumentException("Style keys must be unique", paramName) }
      validateTextRange(root, span.Range)
      validateInlineStyle(span.Style, paramName)
      next[i] = span
    }
    for span in next { span.Style.FreezeStyle(typeof(TextPresentationLayer)) }
    return next
  }

  private func setProjection(
    key string, kind TextProjectionKind, r TextRange, text string, content Blob?
  ) {
    ensureLive()
    validateKey(key)
    validateTextRange(Document.SnapshotRoot(), r)
    if r.Length == 0 {
      throw ArgumentException("Layout-affecting projections require a non-empty range", "textRange")
    }
    if isSlot(kind) && content == nil { throw ArgumentNullException("content") }
    let idx = projectionIndex(key)
    let prev = idx < 0 ? r : projections[idx].Range
    let nextSlot = isSlot(kind)
    let slotChanged = (idx >= 0 && isSlot(projections[idx].Kind)) != nextSlot
      || (nextSlot && (idx < 0 || projections[idx].Content != content))
    for i in 0 ... projections.Count {
      if i != idx && rangesOverlap(projections[i].Range, r) {
        throw ArgumentException("Layout-affecting projections cannot overlap", "range")
      }
    }
    TextEditorLayerBindings.EnsureNonOverlapping(this, r)
    projHistory.Discard(key)
    let p = idx < 0 ? TextPresentationProjection(key, r) : projections[idx]
    p.Update(kind, r, text, content)
    if idx < 0 { projections.Add(p) }
    notify(TextPresentationLayerChange(rangeUnion(prev, r), false, slotChanged))
  }

  private func validateKey(key string) {
    if String.IsNullOrEmpty(key) { throw ArgumentException("Key must be non-empty", "key") }
  }

  private func isSlot(kind TextProjectionKind) bool ->
    kind is TextProjectionKind.InlineSlot or TextProjectionKind.BlockSlot

  private func rangesOverlap(a TextRange, b TextRange) bool ->
    a.Length != 0 && b.Length != 0 && a.Start < b.End && b.Start < a.End

  private func styleIndex(key string) int32 -> styleSpans.FindIndex(v -> v.Key == key)
  private func projectionIndex(key string) int32 -> projections.FindIndex(v -> v.Key == key)

  private func onDocumentChanged(change TextDocumentChange) {
    var (changed, slotChanged) = (false, false)
    let (mutation, firstStart) = (Document.CurrentMutation, change.Changes[0].Range.Start)
    for var i = projections.Count - 1; i >= 0; i-- {
      let p = projections[i]
      if p.Range.End < firstStart { continue }
      if textRangeFullyDeleted(p.Range, change.Changes) {
        let orig = p.Range
        if isSlot(p.Kind) { slotChanged = true }
        p.Rebase(rebaseTextRange(p.Range, change.Changes))
        projections.RemoveAt(i)
        projHistory.Record(mutation, p.Key, orig, i, p)
        changed = true
      } else {
        let next = rebaseNonExpanding(p.Range, change.Changes)
        if next != p.Range {
          p.Rebase(next)
          changed = true
        }
      }
    }
    if let cur = mutation && cur.Kind == TextDocumentMutationKind.Undo
      && projHistory.TryGet(cur.Transaction, out var histories) {
      for h in histories {
        guard let item = h.Proj else { continue }
        if h.Active || projections.Exists(p -> p != item && rangesOverlap(p.Range, h.OriginalRange))
          || !TextEditorLayerBindings.CanRestoreNonOverlapping(this, h.OriginalRange) { continue }
        item.Rebase(h.OriginalRange)
        projections.Insert(Math.Min(h.Index, projections.Count), item)
        h.Active = true
        if isSlot(item.Kind) { slotChanged = true }
        changed = true
      }
    }
    let formatting = mutation != nil && formattingHistory.ContainsKey(mutation.Transaction)
    changed = formatting || rebaseStyles(change, mutation, firstStart) || changed
    if let cur = mutation, let discarded = cur.DiscardedTransactions {
      for tx in discarded {
        formattingHistory.Remove(tx)
        projHistory.DiscardTx(tx)
        styleHistory.DiscardTx(tx)
      }
    }
    if changed {
      var dirty = change.Changes[0].Range
      for c in change.Changes { dirty = rangeUnion(dirty, c.Range) }
      notify(TextPresentationLayerChange(formatting ? TextRange{} : dirty, formatting, slotChanged))
    }
  }

  private func rebaseStyles(change TextDocumentChange, mutation TextDocumentMutation?, firstStart int32) bool {
    var changed = false
    for i in 0 ... styleSpans.Count {
      let span = styleSpans[i]
      if span.Range.End < firstStart { continue }
      let key = span.Key ?? ""
      if let cur = mutation && cur.Kind == TextDocumentMutationKind.Undo {
        if let h = styleHistory.Find(cur.Transaction, key) && !h.Active {
          styleSpans[i] = TextStyleRange(key, h.OriginalRange, span.Style)
          h.Active = true
          changed = true
          continue
        }
      }
      if deletionTouches(span.Range, change.Changes) { styleHistory.Record(mutation, key, span.Range) }
      let next = if textRangeFullyDeleted(span.Range, change.Changes) {
        TextRange(
          rebaseTextPosition(TextPosition(span.Range.Start, TextAffinity.Upstream), change.Changes).Offset, 0)
      } else {
        span.Range.Length == 0
          ? rebaseNonExpanding(span.Range, change.Changes) : rebaseTextRange(span.Range, change.Changes)
      }
      if next != span.Range {
        styleSpans[i] = TextStyleRange(key, next, span.Style)
        changed = true
      }
    }
    return changed
  }

  private func notify(change TextPresentationLayerChange) {
    cachedStyleSpans = nil
    cachedProjections = nil
    revision++
    Changed?(change)
    TextEditorLayerBindings.Changed(this, change)
  }
}

internal func validateInlineStyle(style Style, name string) {
  ArgumentNullException.ThrowIfNull(style, name)
  guard let entries = style.Entries() else { return }
  var cursor = entries.Cursor()
  while cursor.MoveNext() {
    let e = cursor.Current
    if e.Payload is PaintBinding || !inlinePresentationStyleField(e.Field) {
      throw ArgumentException("Inline text styles support inline text fields only", name)
    }
    if isRelativeStyleLength(e) && entryLength(e).DependsOnContainer {
      throw ArgumentException("Inline text styles take lengths in pixels, em and rem", name)
    }
  }
}

private func inlinePresentationStyleField(field StyleField) bool ->
  field is StyleField.Color or StyleField.BackgroundColor or StyleField.Language
    or StyleField.FontFamily or StyleField.FontSize or StyleField.FontStyle
    or StyleField.FontWeight or StyleField.LetterSpacing or StyleField.LineHeight
    or StyleField.TextDecoration or StyleField.TextShadows or StyleField.TextStrokeWidth
    or StyleField.TextStrokeColor or StyleField.Direction or StyleField.TextTransform

internal func textEditorSlotKey(layer TextPresentationLayer, projection TextPresentationProjection) string ->
  "\u001Eeditor-slot:${layer.Identity}:${projection.Key}"

private func rebaseNonExpanding(r TextRange, changes IReadOnlyList[TextChange]) TextRange {
  let s = rebaseTextPosition(TextPosition(r.Start, TextAffinity.Downstream), changes)
  let e = rebaseTextPosition(TextPosition(r.End, TextAffinity.Upstream), changes)
  return TextRange(s.Offset, Math.Max(0, e.Offset - s.Offset))
}

private func deletionTouches(r TextRange, changes IReadOnlyList[TextChange]) bool {
  for c in changes { if c.Range.Length != 0 && c.Range.Start <= r.End && c.Range.End >= r.Start { return true } }
  return false
}

private func rangeUnion(a TextRange, b TextRange) TextRange {
  let start = Math.Min(a.Start, b.Start)
  return TextRange(start, Math.Max(a.End, b.End) - start)
}

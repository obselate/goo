package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Text

/// Selects a semantic text-editor operation.
public enum TextCommandKind {
  Insert; DeleteBackward; DeleteForward; DeleteWordBackward; DeleteWordForward;
  MoveLeft; MoveRight; MoveUp; MoveDown; MoveWordLeft; MoveWordRight;
  MoveLineStart; MoveLineEnd; MoveDocumentStart; MoveDocumentEnd;
  PageUp; PageDown; SelectAll; Copy; Cut; Paste; Undo; Redo;
  Indent; Outdent; Submit; ToggleOverwrite;
  BeginComposition; UpdateComposition; CommitComposition; CancelComposition;
  /// Restores the focused TextEntry's value from focus time and blurs it through PlatformInput.
  CancelEdit;
  /// Selects the word, whitespace, punctuation, or symbol run at Position or the caret.
  SelectWord;
  /// Selects the logical line at Position or the caret, including its line ending.
  SelectLine;
  /// Inserts a tab at the caret, or indents every selected logical line.
  InsertTab;
  /// Pastes plain text from the system clipboard without rich formatting.
  PastePlainText;
}

/// Describes an operation with a Kind, optional Text, ExtendSelection flag, and optional Position.
public struct TextCommand : IEquatable[TextCommand] {
  /// Gets or initializes the command kind.
  public prop Kind TextCommandKind { get; init; }
  /// Gets or initializes the optional text payload. Nil on Paste reads from the system clipboard.
  public prop Text string? { get; init; }
  /// Gets or initializes whether navigation extends the selection.
  public prop ExtendSelection bool { get; init; }
  /// Gets or initializes the optional target text position.
  public prop Position TextPosition? { get; init; }

  /// Initializes a text command.
  public init(kind TextCommandKind, text string? = nil, extendSelection bool = false, position TextPosition? = nil) {
    Kind = kind
    Text = text
    ExtendSelection = extendSelection
    Position = position
  }

  /// Initializes a command without inserted text.
  public init(kind TextCommandKind, extendSelection bool) {
    Kind = kind
    Text = nil
    ExtendSelection = extendSelection
    Position = nil
  }

  /// Reports whether this command equals another.
  public func Equals(other TextCommand) bool ->
    Kind == other.Kind && String.Equals(Text, other.Text, StringComparison.Ordinal)
      && ExtendSelection == other.ExtendSelection && EqualityComparer[TextPosition?].Default.Equals(Position, other.Position)

  /// Reports whether this command equals another object.
  public override func Equals(obj object?) bool -> if obj is TextCommand other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Kind), Text, ExtendSelection, Position)

  shared {
    /// Creates an Insert command for the specified text.
    public func Insert(text string) TextCommand {
      ArgumentNullException.ThrowIfNull(text)
      return TextCommand(TextCommandKind.Insert, text, false, nil)
    }

    /// Creates a Paste command that reads from the system clipboard.
    public func PasteFromClipboard() TextCommand ->
      TextCommand(TextCommandKind.Paste, nil, false, nil)

    /// Creates a PastePlainText command that pastes unformatted plain text from the system clipboard.
    public func PastePlainText() TextCommand ->
      TextCommand(TextCommandKind.PastePlainText, nil, false, nil)
  }
}

/// Reports whether two text commands are equal.
public func (left TextCommand) operator == (right TextCommand) bool -> left.Equals(right)

/// Reports whether two text commands differ.
public func (left TextCommand) operator != (right TextCommand) bool -> !left.Equals(right)

/// Describes preedit Range, Text, SelectionStart, and SelectionLength values.
public struct TextComposition : IEquatable[TextComposition] {
  private var text string?
  /// Gets or initializes the document preedit range.
  public prop Range TextRange { get; init; }
  /// Gets or initializes the preedit text.
  public prop Text string { get -> text ?? ""; init -> text = value }
  /// Gets or initializes the UTF-16 selection start within Text.
  public prop SelectionStart int32 { get; init; }
  /// Gets or initializes the UTF-16 selection length within Text.
  public prop SelectionLength int32 { get; init; }
  internal prop EffectiveSelection TextSelection? { get; init; }

  /// Initializes a text composition.
  public init(textRange TextRange, text string, selectionStart int32, selectionLength int32) {
    Range = textRange
    this.text = text
    SelectionStart = selectionStart
    SelectionLength = selectionLength
  }

  /// Reports whether this composition equals another.
  public func Equals(other TextComposition) bool ->
    Range == other.Range && String.Equals(Text, other.Text, StringComparison.Ordinal)
      && SelectionStart == other.SelectionStart && SelectionLength == other.SelectionLength
      && EqualityComparer[TextSelection?].Default.Equals(EffectiveSelection, other.EffectiveSelection)

  /// Reports whether this composition equals another object.
  public override func Equals(obj object?) bool -> if obj is TextComposition other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(Range, Text, SelectionStart, SelectionLength, EffectiveSelection)
}

/// Reports whether two text compositions are equal.
public func (left TextComposition) operator == (right TextComposition) bool -> left.Equals(right)

/// Reports whether two text compositions differ.
public func (left TextComposition) operator != (right TextComposition) bool -> !left.Equals(right)

internal data struct TextEditorScrollRequest {
  internal var X float64
  internal var Y float64
  internal var Reveal TextPosition?
}

/// Owns editing state and semantic commands for one text document view.
public class TextEditorController : IDisposable {
  shared {
    private const HeadlessPageLines int32 = 10
  }

  private let document TextDocument
  private var selection TextSelection = TextSelection{
    Anchor: TextPosition{ Offset: 0, Affinity: TextAffinity.Upstream },
    Active: TextPosition{ Offset: 0, Affinity: TextAffinity.Upstream },
  }
  private var composition TextComposition?
  private var desiredHorizontalPosition float64
  private var hasDesiredHorizontalPosition bool
  private var scrollTargetX float64
  private var scrollTargetY float64
  private var focused bool
  private var overwrite bool
  private var useTabs bool = true
  private var indentWidth int32 = 4
  private var tabWidth int32 = 4
  private var onCommand Func[TextCommand, bool]?
  private var undoGroup object?
  private var undoCommand TextCommandKind
  private var applyingDocumentEdit bool
  private var replacingSelection bool
  private var disposed bool
  private var mountedEditor object?
  private var graphemeScalars List[UnicodeGraphemeScalar]?
  private var graphemeStarts List[int32]?

  internal var Changed Action?
  internal var Submitted Action?
  internal var ScrollRequest TextEditorScrollRequest?

  /// Creates a controller owning a new document initialized with initialText.
  public convenience init(initialText string = "") {
    init(TextDocument(initialText ?? ""))
  }

  /// Creates a controller for one document.
  /// @param document The document edited by this controller.
  public init(document TextDocument) {
    if document == nil { throw ArgumentNullException("document") }
    this.document = document
    document.Committed += onDocumentChanged
  }

  private func setOption[T](ref field T, value T) {
    if EqualityComparer[T].Default.Equals(field, value) { return }
    field = value
    breakUndoGroup()
    changed()
  }

  /// Gets the document edited by this controller.
  public prop Document TextDocument { get -> document }
  /// Gets or sets the current selection.
  public prop Selection TextSelection { get -> selection set(v) -> setSelection(v, true) }
  internal prop DesiredHorizontalPosition float64? { get -> hasDesiredHorizontalPosition ? desiredHorizontalPosition : nil }
  /// Gets the horizontal scroll target in logical pixels.
  public prop ScrollTargetX float64 { get -> scrollTargetX }
  /// Gets the vertical scroll target in logical pixels.
  public prop ScrollTargetY float64 { get -> scrollTargetY }
  /// Gets whether this controller owns editor focus.
  public prop IsFocused bool { get -> focused }
  /// Gets the transient IME composition, or nil when none is active.
  public prop Composition TextComposition? { get -> composition }
  /// Gets or sets whether typed text overwrites following grapheme clusters.
  public prop Overwrite bool { get -> overwrite set(v) -> setOption(&overwrite, v) }
  /// Gets or sets whether indentation inserts tabs instead of spaces.
  public prop UseTabs bool { get -> useTabs set(v) -> setOption(&useTabs, v) }
  /// Gets or sets the number of columns in one indentation level.
  public prop IndentWidth int32 {
    get -> indentWidth
    set(v) {
      if v <= 0 { throw ArgumentOutOfRangeException("IndentWidth") }
      setOption(&indentWidth, v)
    }
  }
  /// Gets or sets the number of columns between displayed tab stops.
  public prop TabWidth int32 {
    get -> tabWidth
    set(v) {
      if v <= 0 { throw ArgumentOutOfRangeException("TabWidth") }
      setOption(&tabWidth, v)
    }
  }
  /// Gets or sets the interceptor called before every semantic command.
  /// Return true to handle the command and skip default behavior, or false to run default handling.
  public prop OnCommand Func[TextCommand, bool]? { get -> onCommand set(v) -> onCommand = v }

  /// Dispatches and performs a semantic text-editor command. MoveLeft and MoveRight use visual
  /// order while mounted and logical document order otherwise. Text edits snap the caret downstream
  /// to a grapheme boundary.
  /// @param command The command to dispatch.
  /// @returns True when default handling ran.
  public func Execute(command TextCommand) bool -> beginCommand(command) && ExecuteIntercepted(command)

  internal func InterceptPaste(command TextCommand) bool ->
    onCommand?.Invoke(command) != true

  internal func ExecuteIntercepted(command TextCommand) bool -> switch command.Kind {
    case TextCommandKind.Insert: insertDefault(command.Text ?? "", TextCommandKind.Insert)
    case TextCommandKind.DeleteBackward: deleteDefault(false, false)
    case TextCommandKind.DeleteForward: deleteDefault(true, false)
    case TextCommandKind.DeleteWordBackward: deleteDefault(false, true)
    case TextCommandKind.DeleteWordForward: deleteDefault(true, true)
    case TextCommandKind.MoveLeft: moveHorizontal(-1, command.ExtendSelection)
    case TextCommandKind.MoveRight: moveHorizontal(1, command.ExtendSelection)
    case TextCommandKind.MoveUp: moveVertical(-1, command.ExtendSelection)
    case TextCommandKind.MoveDown: moveVertical(1, command.ExtendSelection)
    case TextCommandKind.MoveWordLeft: moveWord(-1, command.ExtendSelection)
    case TextCommandKind.MoveWordRight: moveWord(1, command.ExtendSelection)
    case TextCommandKind.MoveLineStart: moveLineEdge(false, command.ExtendSelection)
    case TextCommandKind.MoveLineEnd: moveLineEdge(true, command.ExtendSelection)
    case TextCommandKind.MoveDocumentStart: placeSelection(0, TextAffinity.Upstream, command.ExtendSelection, false)
    case TextCommandKind.MoveDocumentEnd: placeSelection(document.Length, TextAffinity.Downstream, command.ExtendSelection, false)
    case TextCommandKind.PageUp: moveVertical(-1, command.ExtendSelection, true)
    case TextCommandKind.PageDown: moveVertical(1, command.ExtendSelection, true)
    case TextCommandKind.SelectAll: selectAllDefault()
    case TextCommandKind.SelectWord: selectUnit(command, false)
    case TextCommandKind.SelectLine: selectUnit(command, true)
    case TextCommandKind.InsertTab:
      selectedRange().Length == 0
        ? insertDefault(tabInsertion(selection.Active.Offset), TextCommandKind.InsertTab)
        : indentDefault(false)
    case TextCommandKind.Copy: true
    case TextCommandKind.Cut: cutDefault()
    case TextCommandKind.Paste, TextCommandKind.PastePlainText: insertDefault(command.Text ?? "", command.Kind)
    case TextCommandKind.Undo: historyStep(false)
    case TextCommandKind.Redo: historyStep(true)
    case TextCommandKind.Indent: indentDefault(false)
    case TextCommandKind.Outdent: indentDefault(true)
    case TextCommandKind.Submit: submitDefault()
    case TextCommandKind.ToggleOverwrite: toggleOverwriteDefault()
    case TextCommandKind.BeginComposition: beginCompositionDefault()
    case TextCommandKind.UpdateComposition: updateCompositionDefault(command.Text ?? "", 0, 0)
    case TextCommandKind.CommitComposition: commitCompositionDefault(String.IsNullOrEmpty(command.Text) ? nil : command.Text)
    case TextCommandKind.CancelComposition: cancelCompositionDefault()
    case TextCommandKind.CancelEdit: false
    case _: throw ArgumentOutOfRangeException("command")
  }

  private func submitDefault() bool {
    Submitted?.Invoke()
    return true
  }

  private func toggleOverwriteDefault() bool {
    Overwrite = !Overwrite
    return true
  }

  /// Gets the selected text after command interception.
  /// @returns The selected text, or an empty string when canceled.
  public func Copy() string -> CopySelection(TextCommand{ Kind: TextCommandKind.Copy })

  internal func CopySelection(command TextCommand) string ->
    if !beginCommand(command) { "" } else { selectedText() }

  /// Gets and deletes the selected text after command interception.
  /// @returns The deleted text, or an empty string when canceled.
  public func Cut() string {
    if !beginCommand(TextCommand{ Kind: TextCommandKind.Cut }) { return "" }
    let copied = selectedText()
    cutDefault()
    return copied
  }

  /// Replaces the selection with source text and persistent fragment-relative styles as one undoable edit.
  /// Snaps the resulting caret downstream to a grapheme boundary.
  /// @param layer The persistent formatting layer bound to this controller's document.
  /// @param text The replacement source text.
  /// @param fragmentRelativeStyles The replacement's inline styles, measured from zero.
  /// @returns True when the Paste interceptor allowed the edit.
  public func ReplaceSelection(layer TextPresentationLayer, text string,
    fragmentRelativeStyles IReadOnlyList[TextStyleRange]) bool {
    if layer == nil { throw ArgumentNullException("layer") }
    if layer.Document != document { throw ArgumentException("The layer belongs to another document", "layer") }
    if fragmentRelativeStyles == nil { throw ArgumentNullException("fragmentRelativeStyles") }
    validateUtf16Text(text, "text")
    if !beginCommand(TextCommand{ Kind: TextCommandKind.Paste, Text: text }) { return false }
    let selected = selectedRange()
    var replaced = overwrite && selected.Length == 0 ? overwriteRange(text) : selected
    if replaced.Length != 0 {
      if let mounted = mountedEditor as Node? { replaced = TextEditorLayouts.ExpandAtomicRange(mounted, replaced) }
    }
    let finalStyles = spliceTextStyles(layer.GetStyles(), replaced, text, fragmentRelativeStyles)
    breakUndoGroup()
    applyingDocumentEdit = true
    replacingSelection = true
    try {
      layer.ApplyTransaction([]TextChange{ TextChange{ Range: replaced, InsertedText: text } }, finalStyles)
    } finally {
      replacingSelection = false
      applyingDocumentEdit = false
    }
    finishCaretEdit(replaced.Start + text.Length)
    return true
  }

  internal func UpdateComposition(text string, selectionStart int32, selectionLength int32) bool ->
    beginCommand(TextCommand{ Kind: TextCommandKind.UpdateComposition, Text: text })
      && updateCompositionDefault(text, selectionStart, selectionLength)

  internal func CommitComposition() bool ->
    beginCommand(TextCommand{ Kind: TextCommandKind.CommitComposition }) && commitCompositionDefault(nil)

  internal func CommitComposition(text string) bool ->
    beginCommand(TextCommand{ Kind: TextCommandKind.CommitComposition, Text: text }) && commitCompositionDefault(text)

  internal func Focus() {
    if focused { return }
    focused = true
    changed()
  }

  internal func Blur() {
    if !focused && composition == nil { return }
    focused = false
    composition = nil
    breakUndoGroup()
    changed()
  }

  /// Requests a logical scroll target. The mounted editor retains the request until lines near the target are measured, then clamps against the measured extent.
  /// @param x The non-negative horizontal target.
  /// @param y The non-negative vertical target.
  public func ScrollTo(x float64, y float64) {
    if Double.IsNaN(x) || Double.IsInfinity(x) || x < 0.0 { throw ArgumentOutOfRangeException("x") }
    if Double.IsNaN(y) || Double.IsInfinity(y) || y < 0.0 { throw ArgumentOutOfRangeException("y") }
    ScrollRequest = TextEditorScrollRequest{ X: x, Y: y }
    SetScrollTarget(x, y)
  }

  internal func SetScrollTarget(x float64, y float64) {
    if scrollTargetX == x && scrollTargetY == y { return }
    scrollTargetX = x
    scrollTargetY = y
    changed()
  }

  /// Creates an undo boundary without ending an active group.
  public func BreakUndoGroup() -> breakUndoGroup()

  /// Releases document subscriptions held by this controller.
  public func Dispose() {
    if disposed { return }
    disposed = true
    undoGroup = nil
    document.Committed -= onDocumentChanged
    mountedEditor = nil
  }

  internal func Attach(editor object) {
    if disposed { throw ObjectDisposedException("TextEditorController") }
    if mountedEditor != nil && mountedEditor != editor {
      throw InvalidOperationException("A TextEditorController can mount only one editor")
    }
    mountedEditor = editor
  }

  internal func Detach(editor object) {
    if mountedEditor != editor { return }
    mountedEditor = nil
    Blur()
  }

  internal func SetEffectiveCompositionSelection(value TextSelection) {
    guard let current = composition else { return }
    composition = TextComposition{
      Range: current.Range, Text: current.Text, SelectionStart: current.SelectionStart,
      SelectionLength: current.SelectionLength, EffectiveSelection: value,
    }
    changed()
  }

  internal func SetPlatformCompositionRange(value TextRange) bool {
    let text = document.GetText(value)
    if !beginCommand(TextCommand{ Kind: TextCommandKind.UpdateComposition, Text: text }) { return false }
    composition = TextComposition{
      Range: value, Text: text, SelectionStart: 0, SelectionLength: value.Length,
      EffectiveSelection: selection,
    }
    breakUndoGroup()
    changed()
    return true
  }

  internal func ApplyPlatformCompositionDeletion(changes []TextChange) bool {
    if !beginCommand(TextCommand{ Kind: TextCommandKind.DeleteBackward }) { return false }
    commitControllerTransaction(changes, beginEditGroup(TextCommandKind.DeleteBackward))
    hasDesiredHorizontalPosition = false
    followCaret()
    changed()
    return true
  }

  private func commitControllerTransaction(changes []TextChange, group object) {
    applyingDocumentEdit = true
    try { document.ApplyControllerTransaction(changes, group) }
    finally { applyingDocumentEdit = false }
  }

  private func finishCaretEdit(offset int32) {
    let caret = SnapPosition(TextPosition{ Offset: offset, Affinity: TextAffinity.Downstream })
    selection = TextSelection{ Anchor: caret, Active: caret }
    composition = nil
    hasDesiredHorizontalPosition = false
    followCaret()
    changed()
  }

  private func beginCommand(command TextCommand) bool {
    validateCommand(command)
    return onCommand?.Invoke(command) != true
  }

  private func validateCommand(command TextCommand) {
    if int32(command.Kind) < int32(TextCommandKind.Insert) || int32(command.Kind) > int32(TextCommandKind.PastePlainText) {
      throw ArgumentOutOfRangeException("command")
    }
    if (command.Kind == TextCommandKind.Insert
      || command.Kind == TextCommandKind.UpdateComposition) && command.Text == nil {
      throw ArgumentNullException("command")
    }
  }

  private func insertDefault(text string, kind TextCommandKind) bool {
    if text == nil { throw ArgumentNullException("text") }
    if text.Length == 0 { return true }
    let textRange = selectedRange()
    let replace = overwrite && textRange.Length == 0 ? overwriteRange(text) : textRange
    applyTextChange(kind, TextChange{ Range: replace, InsertedText: text })
    return true
  }

  private func deleteDefault(forward bool, word bool) bool {
    let kind = if forward { word ? TextCommandKind.DeleteWordForward : TextCommandKind.DeleteForward }
      else { word ? TextCommandKind.DeleteWordBackward : TextCommandKind.DeleteBackward }
    let textRange = selectedRange()
    if textRange.Length != 0 {
      applyTextChange(kind, TextChange{ Range: textRange, InsertedText: "" })
      return true
    }
    let active = selection.Active.Offset
    let edge = if forward { word ? nextWord(active) : nextDocumentElement(active) }
      else { word ? previousWord(active) : previousDocumentElement(active) }
    if edge == active { return true }
    let deleteRange = forward
      ? TextRange{ Start: active, Length: edge - active }
      : TextRange{ Start: edge, Length: active - edge }
    applyTextChange(kind, TextChange{ Range: deleteRange, InsertedText: "" })
    return true
  }

  private func moveHorizontal(direction int32, extend bool) bool {
    if let collapsed = collapseToEdgeIfNotExtending(direction, extend) { return collapsed }
    if let mounted = mountedEditor as Node? {
      if let target = TextEditorLayouts.MoveHorizontal(mounted, selection.Active, direction) {
        return placeSelection(target.Offset, target.Affinity, extend, false)
      }
    }
    let target = direction < 0
      ? previousDocumentElement(selection.Active.Offset) : nextDocumentElement(selection.Active.Offset)
    return placeSelection(target, direction < 0 ? TextAffinity.Upstream : TextAffinity.Downstream, extend, false)
  }

  private func moveWord(direction int32, extend bool) bool {
    if let collapsed = collapseToEdgeIfNotExtending(direction, extend) { return collapsed }
    let target = direction < 0 ? previousWord(selection.Active.Offset) : nextWord(selection.Active.Offset)
    return placeSelection(target, direction < 0 ? TextAffinity.Upstream : TextAffinity.Downstream, extend, false)
  }

  private func collapseToEdgeIfNotExtending(direction int32, extend bool) bool? {
    let textRange = selectedRange()
    if textRange.Length != 0 && !extend {
      return placeSelection(direction < 0 ? textRange.Start : textRange.Start + textRange.Length,
        direction < 0 ? TextAffinity.Upstream : TextAffinity.Downstream, false, false)
    }
    return nil
  }

  private func moveVertical(lines int32, extend bool, page bool = false) bool {
    if let mounted = mountedEditor as Node? {
      let contentLeft = TextEditorLayouts.TextLeft(mounted) - mounted.Rect.X
      if !hasDesiredHorizontalPosition {
        let rect = TextEditorLayouts.CaretRect(mounted, selection.Active)
        desiredHorizontalPosition = float64(rect.X - contentLeft + float32(scrollTargetX))
        hasDesiredHorizontalPosition = true
      }
      if let target = TextEditorLayouts.MoveVertical(mounted, selection.Active,
        float32(desiredHorizontalPosition), lines, page) {
        return placeSelection(target.Offset, target.Affinity, extend, true)
      }
    }
    let delta = page ? lines * HeadlessPageLines : lines
    let current = document.GetLineIndex(selection.Active.Offset)
    let target = Math.Clamp(current + delta, 0, document.LineCount - 1)
    if !hasDesiredHorizontalPosition {
      desiredHorizontalPosition = lineColumn(current, selection.Active.Offset)
      hasDesiredHorizontalPosition = true
    }
    return placeSelection(offsetAtColumn(target, desiredHorizontalPosition), TextAffinity.Downstream, extend, true)
  }

  private func moveLineEdge(end bool, extend bool) bool {
    let lineRange = document.GetLineRange(document.GetLineIndex(selection.Active.Offset))
    return placeSelection(end ? lineRange.Start + lineRange.Length : lineRange.Start,
      end ? TextAffinity.Downstream : TextAffinity.Upstream, extend, false)
  }

  private func selectAllDefault() bool {
    setSelection(TextSelection{
      Anchor: TextPosition{ Offset: 0, Affinity: TextAffinity.Upstream },
      Active: TextPosition{ Offset: document.Length, Affinity: TextAffinity.Downstream },
    }, true)
    return true
  }

  private func selectUnit(command TextCommand, line bool) bool {
    let position = normalizePosition(command.Position ?? selection.Active)
    let textRange = line ? TextSelectionRanges.Line(document, position.Offset)
      : TextSelectionRanges.Word(document, position.Offset)
    let origin = command.ExtendSelection ? TextRange{ Start: selection.Anchor.Offset, Length: 0 } : textRange
    setSelection(TextSelectionRanges.Extend(origin, textRange), true)
    return true
  }

  private func cutDefault() bool {
    let textRange = selectedRange()
    if textRange.Length == 0 { return true }
    applyTextChange(TextCommandKind.Cut, TextChange{ Range: textRange, InsertedText: "" })
    return true
  }

  private func historyStep(redo bool) bool {
    breakUndoGroup()
    applyingDocumentEdit = true
    var result = false
    try { result = redo ? document.Redo() : document.Undo() }
    finally { applyingDocumentEdit = false }
    if result { changed() }
    return result
  }

  private func indentDefault(outdent bool) bool {
    let textRange = selectedRange()
    let first = document.GetLineIndex(textRange.Start)
    var last = document.GetLineIndex(textRange.Start + textRange.Length)
    if textRange.Length != 0 && last > first && document.GetLineRange(last).Start == textRange.Start + textRange.Length {
      last--
    }
    let changes = List[TextChange]()
    let indentation = useTabs ? "\t" : String(' ', indentWidth)
    for line in first ... last + 1 {
      let lineRange = document.GetLineRange(line)
      if !outdent {
        changes.Add(TextChange{ Range: TextRange{ Start: lineRange.Start, Length: 0 }, InsertedText: indentation })
      } else {
        let count = indentationRemoval(document.GetLineText(line))
        if count != 0 {
          changes.Add(TextChange{ Range: TextRange{ Start: lineRange.Start, Length: count }, InsertedText: "" })
        }
      }
    }
    if changes.Count == 0 { return true }
    let committed = outdent && mountedEditor != nil ? expandAtomicDeletions(changes) : changes.ToArray()
    commitControllerTransaction(committed, beginEditGroup(outdent ? TextCommandKind.Outdent : TextCommandKind.Indent))
    changed()
    return true
  }

  private func tabInsertion(offset int32) string {
    if useTabs { return "\t" }
    let line = document.GetLineRange(document.GetLineIndex(offset))
    let text = document.GetText(TextRange{ Start: line.Start, Length: offset - line.Start })
    var column int32 = 0
    if Ascii.IsValid(text.AsSpan()) {
      var prevCr = false
      for i in 0 ... text.Length {
        let ch = text[i]
        if !(prevCr && ch == '\n') {
          column = ch == '\t' ? column + tabWidth - column % tabWidth : column + 1
        }
        prevCr = ch == '\r'
      }
    } else {
      let starts = graphemeStartsFor(text)
      for i in 0 ... starts.Count {
        column = text[starts[i]] == '\t' ? column + tabWidth - column % tabWidth : column + 1
      }
    }
    return String(' ', indentWidth - column % indentWidth)
  }

  private func indentationRemoval(text string) int32 {
    var count int32 = 0
    var column int32 = 0
    while count < text.Length && column < indentWidth {
      if text[count] == ' ' { column++ }
      else if text[count] == '\t' { column = column + tabWidth - column % tabWidth }
      else { break }
      count++
    }
    return count
  }

  private func expandAtomicDeletions(changes List[TextChange]) []TextChange {
    guard let mounted = mountedEditor as Node else { return changes.ToArray() }
    let result = List[TextChange]()
    for change in changes {
      let textRange = TextEditorLayouts.ExpandAtomicRange(mounted, change.Range)
      if result.Count != 0 {
        let index = result.Count - 1
        let previous = result[index]
        let previousEnd = previous.Range.Start + previous.Range.Length
        if textRange.Start <= previousEnd {
          let end = Math.Max(textRange.Start + textRange.Length, previousEnd)
          result[index] = TextChange{ Range: TextRange{ Start: previous.Range.Start, Length: end - previous.Range.Start }, InsertedText: "" }
          continue
        }
      }
      result.Add(TextChange{ Range: textRange, InsertedText: "" })
    }
    return result.ToArray()
  }

  private func beginCompositionDefault() bool {
    if composition != nil { return true }
    breakUndoGroup()
    composition = TextComposition{ Range: selectedRange(), Text: "", SelectionStart: 0, SelectionLength: 0 }
    changed()
    return true
  }

  private func updateCompositionDefault(text string, selectionStart int32, selectionLength int32) bool {
    if text == nil { throw ArgumentNullException("text") }
    if selectionStart < 0 || selectionLength < 0 || selectionStart > text.Length - selectionLength {
      throw ArgumentOutOfRangeException("selectionStart")
    }
    let selectionEnd = selectionStart + selectionLength
    if !wellFormedUtf16(text) || !graphemeBoundary(text, selectionStart) || !graphemeBoundary(text, selectionEnd) {
      throw ArgumentException("Composition selection must use grapheme boundaries", "selectionStart")
    }
    if composition == nil { beginCompositionDefault() }
    composition = TextComposition{
      Range: composition!!.Range, Text: text,
      SelectionStart: selectionStart, SelectionLength: selectionLength,
    }
    changed()
    return true
  }

  private func commitCompositionDefault(text string?) bool {
    let textRange = if let current = composition { current.Range } else { selectedRange() }
    let committed = text ?? composition?.Text ?? ""
    applyTextChange(TextCommandKind.CommitComposition, TextChange{ Range: textRange, InsertedText: committed })
    return true
  }

  private func cancelCompositionDefault() bool {
    if composition == nil { return true }
    composition = nil
    breakUndoGroup()
    changed()
    return true
  }

  private func applyTextChange(kind TextCommandKind, change TextChange) {
    var actual = change
    if change.Range.Length != 0 {
      if let mounted = mountedEditor as Node? {
        actual = TextChange{ Range: TextEditorLayouts.ExpandAtomicRange(mounted, change.Range), InsertedText: change.InsertedText }
      }
    }
    let group = beginEditGroup(kind)
    applyingDocumentEdit = true
    replacingSelection = true
    try { document.ApplyControllerTransaction([]TextChange{ actual }, group) }
    finally {
      replacingSelection = false
      applyingDocumentEdit = false
    }
    finishCaretEdit(actual.Range.Start + actual.InsertedText.Length)
  }

  private func beginEditGroup(kind TextCommandKind) object {
    if !coalescesEdit(kind) {
      breakUndoGroup()
      return Object()
    }
    if undoGroup == nil || undoCommand != kind { undoGroup = Object() }
    undoCommand = kind
    return undoGroup!!
  }

  private func coalescesEdit(kind TextCommandKind) bool ->
    kind == TextCommandKind.Insert || kind == TextCommandKind.DeleteBackward
      || kind == TextCommandKind.DeleteForward || kind == TextCommandKind.DeleteWordBackward
      || kind == TextCommandKind.DeleteWordForward

  private func breakUndoGroup() {
    undoGroup = nil
    undoCommand = TextCommandKind.Insert
  }

  private func placeSelection(offset int32, affinity TextAffinity, extend bool, preserveDesired bool) bool {
    let active = normalizePosition(TextPosition{ Offset: offset, Affinity: affinity })
    let next = TextSelection{ Anchor: extend ? selection.Anchor : active, Active: active }
    if sameSelection(selection, next) { return true }
    selection = next
    if !preserveDesired { hasDesiredHorizontalPosition = false }
    breakUndoGroup()
    followCaret()
    changed()
    return true
  }

  private func setSelection(value TextSelection, breakUndo bool) {
    let next = TextSelection{ Anchor: normalizePosition(value.Anchor), Active: normalizePosition(value.Active) }
    if sameSelection(selection, next) { return }
    selection = next
    hasDesiredHorizontalPosition = false
    if breakUndo { breakUndoGroup() }
    followCaret()
    changed()
  }

  private func normalizePosition(position TextPosition) TextPosition {
    if position.Affinity != TextAffinity.Downstream && position.Affinity != TextAffinity.Upstream {
      throw ArgumentOutOfRangeException("position")
    }
    if !documentGraphemeBoundary(position.Offset) {
      throw ArgumentException("Position must be at a grapheme boundary", "position")
    }
    return position
  }

  private func onDocumentChanged(change TextDocumentChange) {
    if replacingSelection { return }
    selection = TextSelection{
      Anchor: SnapPosition(rebaseTextPosition(selection.Anchor, change.Changes)),
      Active: SnapPosition(rebaseTextPosition(selection.Active, change.Changes)),
    }
    if let current = composition {
      let nextRange = rebaseTextRange(current.Range, change.Changes)
      let effective TextSelection? = if let selected = current.EffectiveSelection {
        TextSelection{
          Anchor: rebaseCompositionPosition(selected.Anchor, current, nextRange, change.Changes),
          Active: rebaseCompositionPosition(selected.Active, current, nextRange, change.Changes),
        }
      } else { nil }
      composition = TextComposition{
        Range: nextRange, Text: current.Text, SelectionStart: current.SelectionStart,
        SelectionLength: current.SelectionLength, EffectiveSelection: effective,
      }
    }
    breakUndoGroup()
    changed()
  }

  private func rebaseCompositionPosition(position TextPosition, current TextComposition,
    nextRange TextRange, changes IReadOnlyList[TextChange]) TextPosition {
    let start = current.Range.Start
    let end = start + current.Text.Length
    if position.Offset >= start && position.Offset <= end {
      return TextPosition{ Offset: nextRange.Start + position.Offset - start, Affinity: position.Affinity }
    }
    let sourceOffset = position.Offset < start ? position.Offset : position.Offset - current.Text.Length + current.Range.Length
    let source = SnapPosition(rebaseTextPosition(TextPosition{ Offset: sourceOffset, Affinity: position.Affinity }, changes))
    let nextEnd = nextRange.Start + nextRange.Length
    var offset = source.Offset
    if offset > nextEnd || (offset == nextEnd && (nextRange.Length > 0 || source.Affinity == TextAffinity.Downstream)) {
      offset = offset - nextRange.Length + current.Text.Length
    } else if offset > nextRange.Start {
      offset = source.Affinity == TextAffinity.Upstream ? nextRange.Start : nextRange.Start + current.Text.Length
    }
    return TextPosition{ Offset: offset, Affinity: source.Affinity }
  }

  private func selectedRange() TextRange {
    let a = selection.Anchor.Offset
    let b = selection.Active.Offset
    return TextRange{ Start: Math.Min(a, b), Length: Math.Abs(a - b) }
  }

  internal func SnapPosition(position TextPosition) TextPosition {
    let root = document.SnapshotRoot()
    let split = position.Offset > 0 && position.Offset < document.Length
      && Char.IsHighSurrogate(textCharAt(root, position.Offset - 1))
      && Char.IsLowSurrogate(textCharAt(root, position.Offset))
    if !split && documentGraphemeBoundary(position.Offset) { return position }
    let offset = position.Affinity == TextAffinity.Upstream
      ? previousDocumentElement(position.Offset + (split ? 1 : 0))
      : nextDocumentElement(position.Offset - (split ? 1 : 0))
    return TextPosition{ Offset: offset, Affinity: position.Affinity }
  }

  private func selectedText() string -> document.GetText(selectedRange())

  private func ensureGraphemeScratch() (List[UnicodeGraphemeScalar], List[int32]) {
    let scalars = graphemeScalars ?? List[UnicodeGraphemeScalar]()
    graphemeScalars = scalars
    let starts = graphemeStarts ?? List[int32]()
    graphemeStarts = starts
    return (scalars, starts)
  }

  private func graphemeStartsFor(text string) List[int32] {
    let scratch = ensureGraphemeScratch()
    return UnicodeGraphemes.Starts(text, scratch.Item1, scratch.Item2)
  }

  private func overwriteRange(text string) TextRange {
    var end = selection.Active.Offset
    let scratch = ensureGraphemeScratch()
    let count = UnicodeGraphemes.Count(text, scratch.Item1, scratch.Item2)
    for _ in 0 ... count { end = nextDocumentElement(end) }
    return TextRange{ Start: selection.Active.Offset, Length: end - selection.Active.Offset }
  }

  private func documentGraphemeBoundary(offset int32) bool {
    validateTextOffset(document.SnapshotRoot(), offset)
    if offset == 0 || offset == document.Length { return true }
    if safeWordWindowBoundary(offset) { return true }
    var window int32 = 256
    while true {
      let start = wordWindowStart(offset, window)
      if start >= 0 {
        var end = Math.Min(offset + 16, document.Length)
        if end < document.Length && Char.IsLowSurrogate(textCharAt(document.SnapshotRoot(), end)) { end-- }
        return graphemeBoundary(document.GetText(TextRange{ Start: start, Length: end - start }), offset - start)
      }
      if window >= offset { return false }
      window = growWordWindow(window, offset)
    }
  }

  private func previousDocumentElement(offset int32) int32 {
    if offset <= 0 { return 0 }
    let root = document.SnapshotRoot()
    let curr = textCharAt(root, offset - 1)
    if curr <= '\u007F' {
      if curr == '\n' && offset >= 2 && textCharAt(root, offset - 2) == '\r' { return offset - 2 }
      if offset == 1 || textCharAt(root, offset - 2) <= '\u007F' { return offset - 1 }
    }
    let line = document.GetLineIndex(offset)
    let textRange = document.GetLineRange(line)
    let end = textRange.Start + textRange.Length
    if offset > end { return end }
    if offset > textRange.Start {
      let scratch = ensureGraphemeScratch()
      return textRange.Start + UnicodeGraphemes.Previous(document.GetText(textRange), offset - textRange.Start, scratch.Item1, scratch.Item2)
    }
    if line == 0 { return 0 }
    let prior = document.GetLineRange(line - 1)
    return prior.Start + prior.Length
  }

  private func nextDocumentElement(offset int32) int32 {
    let len = document.Length
    if offset >= len { return len }
    let root = document.SnapshotRoot()
    let curr = textCharAt(root, offset)
    if curr <= '\u007F' {
      if curr == '\r' { return offset + 1 < len && textCharAt(root, offset + 1) == '\n' ? offset + 2 : offset + 1 }
      if curr == '\n' || offset + 1 == len || textCharAt(root, offset + 1) <= '\u007F' { return offset + 1 }
    }
    let line = document.GetLineIndex(offset)
    let textRange = document.GetLineRange(line)
    let end = textRange.Start + textRange.Length
    if offset < end {
      let scratch = ensureGraphemeScratch()
      return textRange.Start + UnicodeGraphemes.Next(document.GetText(textRange), offset - textRange.Start, scratch.Item1, scratch.Item2)
    }
    return if line + 1 < document.LineCount { document.GetLineRange(line + 1).Start } else { len }
  }

  private func lineColumn(line int32, offset int32) float64 {
    let lineRange = document.GetLineRange(line)
    let text = document.GetText(lineRange)
    let local = offset - lineRange.Start
    var count int32 = 0
    let starts = graphemeStartsFor(text)
    for i in 0 ... starts.Count {
      if starts[i] >= local { break }
      count++
    }
    return float64(count)
  }

  private func offsetAtColumn(line int32, column float64) int32 {
    let lineRange = document.GetLineRange(line)
    let index = int32(column)
    if index <= 0 { return lineRange.Start }
    let starts = graphemeStartsFor(document.GetText(lineRange))
    if starts.Count == 0 { return lineRange.Start }
    return if index >= starts.Count { lineRange.Start + lineRange.Length } else { lineRange.Start + starts[index] }
  }

  private func graphemeBoundary(text string, offset int32) bool {
    let scratch = ensureGraphemeScratch()
    return UnicodeGraphemes.IsBoundary(text, offset, scratch.Item1, scratch.Item2)
  }

  private func wellFormedUtf16(text string) bool {
    var i int32 = 0
    while i < text.Length {
      if Char.IsHighSurrogate(text[i]) {
        if i + 1 >= text.Length || !Char.IsLowSurrogate(text[i + 1]) { return false }
        i = i + 2
      } else {
        if Char.IsLowSurrogate(text[i]) { return false }
        i++
      }
    }
    return true
  }

  private func previousWord(offset int32) int32 {
    var window int32 = 256
    while true {
      let start = wordWindowStart(offset, window)
      if start >= 0 {
        let text = document.GetText(TextRange{ Start: start, Length: offset - start })
        let local = previousWordInText(text, text.Length)
        if start == 0 || local > 0 { return start + local }
      }
      if window >= offset { return 0 }
      window = growWordWindow(window, offset)
    }
  }

  private func nextWord(offset int32) int32 {
    var window int32 = 256
    let remaining = document.Length - offset
    while true {
      var end = offset + (window < remaining ? window : remaining)
      if end < document.Length && Char.IsLowSurrogate(textCharAt(document.SnapshotRoot(), end)) { end-- }
      let text = document.GetText(TextRange{ Start: offset, Length: end - offset })
      let local = nextWordInText(text, 0)
      if end == document.Length || local < text.Length { return offset + local }
      if window >= remaining { return document.Length }
      window = growWordWindow(window, remaining)
    }
  }

  private func wordWindowStart(offset int32, window int32) int32 {
    var start = offset - window
    if start <= 0 { return 0 }
    if Char.IsLowSurrogate(textCharAt(document.SnapshotRoot(), start)) { start-- }
    var candidate = start
    while candidate < offset {
      if safeWordWindowBoundary(candidate) { return candidate }
      candidate++
    }
    return -1
  }

  private func safeWordWindowBoundary(offset int32) bool {
    let root = document.SnapshotRoot()
    let left = textCharAt(root, offset - 1)
    let right = textCharAt(root, offset)
    return left <= '\u007F' && right <= '\u007F' && !(left == '\r' && right == '\n')
  }

  private func growWordWindow(window int32, limit int32) int32 ->
    if window >= limit { limit } else { window > limit / 2 ? limit : window * 2 }

  private func previousWordInText(text string, offset int32) int32 {
    let starts = graphemeStartsFor(text)
    var i = starts.Count
    while i > 0 && starts[i - 1] >= offset { i-- }
    while i > 0 && !TextSelectionRanges.IsWord(text, starts[i - 1]) { i-- }
    while i > 0 && TextSelectionRanges.IsWord(text, starts[i - 1]) { i-- }
    return i < starts.Count ? starts[i] : 0
  }

  private func nextWordInText(text string, offset int32) int32 {
    let starts = graphemeStartsFor(text)
    var i int32 = 0
    while i < starts.Count && starts[i] < offset { i++ }
    while i < starts.Count && !TextSelectionRanges.IsWord(text, starts[i]) { i++ }
    while i < starts.Count && TextSelectionRanges.IsWord(text, starts[i]) { i++ }
    return i < starts.Count ? starts[i] : text.Length
  }

  private func sameSelection(left TextSelection, right TextSelection) bool ->
    left.Anchor.Offset == right.Anchor.Offset && left.Anchor.Affinity == right.Anchor.Affinity
      && left.Active.Offset == right.Active.Offset && left.Active.Affinity == right.Active.Affinity

  private func changed() { Changed?.Invoke() }

  private func followCaret() {
    if let mounted = mountedEditor as Node? { TextEditorLayouts.FollowCaret(mounted, selection.Active) }
  }
}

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
  public prop Kind TextCommandKind { get; init }
  /// Gets or initializes the optional text payload. Nil on Paste reads from the system clipboard.
  public prop Text string? { get; init }
  /// Gets or initializes whether navigation extends the selection.
  public prop ExtendSelection bool { get; init }
  /// Gets or initializes the optional target text position.
  public prop Position TextPosition? { get; init }

  /// Initializes a text command.
  public init(
    kind TextCommandKind, text string? = nil, extendSelection bool = false, position TextPosition? = nil
  ) {
    Kind = kind
    Text = text
    ExtendSelection = extendSelection
    Position = position
  }

  /// Initializes a command without inserted text.
  public init(kind TextCommandKind, extendSelection bool) {
    Kind = kind
    ExtendSelection = extendSelection
  }

  /// Reports whether this command equals another.
  public func Equals(other TextCommand) bool ->
    Kind == other.Kind && String.Equals(Text, other.Text, StringComparison.Ordinal)
      && ExtendSelection == other.ExtendSelection
      && EqualityComparer[TextPosition?].Default.Equals(Position, other.Position)

  /// Reports whether this command equals another object.
  public override func Equals(obj object?) bool -> obj is TextCommand other && Equals(other)

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(int32(Kind), Text, ExtendSelection, Position)

  shared {
    /// Creates an Insert command for the specified text.
    public func Insert(text string) TextCommand {
      ArgumentNullException.ThrowIfNull(text)
      return TextCommand(TextCommandKind.Insert, text)
    }

    /// Creates a Paste command that reads from the system clipboard.
    public func PasteFromClipboard() TextCommand -> TextCommand(TextCommandKind.Paste)

    /// Creates a PastePlainText command that pastes unformatted plain text from the system clipboard.
    public func PastePlainText() TextCommand -> TextCommand(TextCommandKind.PastePlainText)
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
  public prop Range TextRange { get; init }
  /// Gets or initializes the preedit text.
  public prop Text string { get -> text ?? ""; init -> text = value }
  /// Gets or initializes the UTF-16 selection start within Text.
  public prop SelectionStart int32 { get; init }
  /// Gets or initializes the UTF-16 selection length within Text.
  public prop SelectionLength int32 { get; init }
  internal prop EffectiveSelection TextSelection? { get; init }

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
  public override func Equals(obj object?) bool -> obj is TextComposition other && Equals(other)

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(Range, Text, SelectionStart, SelectionLength, EffectiveSelection)
}

/// Reports whether two text compositions are equal.
public func (left TextComposition) operator == (right TextComposition) bool -> left.Equals(right)

/// Reports whether two text compositions differ.
public func (left TextComposition) operator != (right TextComposition) bool -> !left.Equals(right)

internal data struct TextEditorScrollRequest(
  X float64 = 0.0, Y float64 = 0.0, Reveal TextPosition? = nil)

/// Owns editing state and semantic commands for one text document view.
public class TextEditorController : IDisposable {
  private var sel TextSelection
  private var comp TextComposition?
  private var scrollX float64
  private var scrollY float64
  private var focused bool
  private var overwrite bool
  private var useTabs bool = true
  private var indentW int32 = 4
  private var tabW int32 = 4
  private var undoGroup object?
  private var undoCmd TextCommandKind
  private var replacing bool
  private var disposed bool
  private var mounted object?
  private let gScalars List[UnicodeGraphemeScalar] = List[UnicodeGraphemeScalar]()
  private let gStarts List[int32] = List[int32]()

  internal var Changed Action?
  internal var Submitted Action?
  // Reports whether the mounted editor handled the command.
  internal var Intercept Func[TextCommand, bool]?
  // Runs a command through the Window of the mounted editor.
  internal var Run Func[TextCommand, bool]?
  internal var ScrollRequest TextEditorScrollRequest?

  /// Creates a controller owning a new document initialized with initialText.
  public convenience init(initialText string = "") { init(TextDocument(initialText ?? "")) }

  /// Creates a controller for one document.
  /// @param document The document edited by this controller.
  public init(document TextDocument) {
    ArgumentNullException.ThrowIfNull(document)
    Document = document
    let z = TextPosition(0, TextAffinity.Upstream)
    sel = TextSelection(z, z)
    Document.Committed += onDocChanged
  }

  private func notify(breakGroup bool = false) {
    if breakGroup { undoGroup = nil }
    Changed?.Invoke()
  }

  private func setOpt[T](ref field T, value T) {
    if EqualityComparer[T].Default.Equals(field, value) { return }
    field = value
    notify(true)
  }

  private func setPos(ref field int32, value int32, name string) {
    if value <= 0 { throw ArgumentOutOfRangeException(name) }
    setOpt(&field, value)
  }

  /// Gets the document edited by this controller.
  public prop Document TextDocument { get; }
  /// Gets or sets the current selection. It grows to whole characters. It starts and ends with the document.
  public prop Selection TextSelection { get -> sel; set(v) -> setSel(v, true) }
  internal prop DesiredHorizontalPosition float64? { get; private set }
  /// Gets the horizontal scroll target in logical pixels.
  public prop ScrollTargetX float64 { get -> scrollX }
  /// Gets the vertical scroll target in logical pixels.
  public prop ScrollTargetY float64 { get -> scrollY }
  /// Gets whether this controller owns editor focus.
  public prop IsFocused bool { get -> focused }
  /// Gets the transient IME composition, or nil when none is active.
  public prop Composition TextComposition? { get -> comp }
  /// Gets or sets whether typed text overwrites following grapheme clusters.
  public prop Overwrite bool { get -> overwrite; set(v) -> setOpt(&overwrite, v) }
  /// Gets or sets whether indentation inserts tabs instead of spaces.
  public prop UseTabs bool { get -> useTabs; set(v) -> setOpt(&useTabs, v) }
  /// Gets or sets the number of columns in one indentation level.
  public prop IndentWidth int32 { get -> indentW; set(v) -> setPos(&indentW, v, "IndentWidth") }
  /// Gets or sets the number of columns between displayed tab stops.
  public prop TabWidth int32 { get -> tabW; set(v) -> setPos(&tabW, v, "TabWidth") }

  /// Dispatches and performs a semantic text-editor command. MoveLeft and MoveRight use visual
  /// order while mounted and logical document order otherwise. Text edits snap the caret downstream
  /// to a grapheme boundary. The OnCommand callback of the mounted TextEditor runs first.
  /// Copy, Cut and Paste without Text use the clipboard of the Window and need a mounted TextEditor.
  /// Cut keeps the text when the clipboard fails.
  /// @param command The command to dispatch.
  /// @returns True when the command ran or OnCommand handled it. False when the clipboard failed, or
  /// when the command would edit a ReadOnly TextEditor.
  public func Execute(command TextCommand) bool {
    checkCmd(command)
    if let run = Run { return run(command) }
    let usesClipboard = command.Kind == TextCommandKind.Copy || command.Kind == TextCommandKind.Cut
      || command.Text == nil && command.Kind is TextCommandKind.Paste or TextCommandKind.PastePlainText
    return !usesClipboard && ExecuteIntercepted(command)
  }

  // Runs the default unless OnCommand handles the command. Returns true only when the default ran.
  internal func RunDefault(command TextCommand) bool -> beginCmd(command) && ExecuteIntercepted(command)

  internal func RunsDefault(command TextCommand) bool -> Intercept?(command) != true

  internal func ExecuteIntercepted(command TextCommand) bool -> switch command.Kind {
    case TextCommandKind.Insert: insert(command.Text ?? "", TextCommandKind.Insert)
    case TextCommandKind.DeleteBackward: del(false, false)
    case TextCommandKind.DeleteForward: del(true, false)
    case TextCommandKind.DeleteWordBackward: del(false, true)
    case TextCommandKind.DeleteWordForward: del(true, true)
    case TextCommandKind.MoveLeft: moveHoriz(-1, command.ExtendSelection, false)
    case TextCommandKind.MoveRight: moveHoriz(1, command.ExtendSelection, false)
    case TextCommandKind.MoveUp: moveVert(-1, command.ExtendSelection)
    case TextCommandKind.MoveDown: moveVert(1, command.ExtendSelection)
    case TextCommandKind.MoveWordLeft: moveHoriz(-1, command.ExtendSelection, true)
    case TextCommandKind.MoveWordRight: moveHoriz(1, command.ExtendSelection, true)
    case TextCommandKind.MoveLineStart: moveLineEdge(false, command.ExtendSelection)
    case TextCommandKind.MoveLineEnd: moveLineEdge(true, command.ExtendSelection)
    case TextCommandKind.MoveDocumentStart: place(0, TextAffinity.Upstream, command.ExtendSelection, false)
    case TextCommandKind.MoveDocumentEnd:
      place(Document.Length, TextAffinity.Downstream, command.ExtendSelection, false)
    case TextCommandKind.PageUp: moveVert(-1, command.ExtendSelection, true)
    case TextCommandKind.PageDown: moveVert(1, command.ExtendSelection, true)
    case TextCommandKind.SelectAll:
      done(() -> setSel(TextSelection(TextPosition(0, TextAffinity.Upstream),
        TextPosition(Document.Length, TextAffinity.Downstream)), true))
    case TextCommandKind.SelectWord: selectUnit(command, false)
    case TextCommandKind.SelectLine: selectUnit(command, true)
    case TextCommandKind.InsertTab:
      selRange().Length == 0 ? insert(tabText(sel.Active.Offset), TextCommandKind.InsertTab) : indent(false)
    case TextCommandKind.Copy: true
    case TextCommandKind.Cut: done(() -> {
      if selRange().Length != 0 { applyChange(TextCommandKind.Cut, TextChange(selRange(), "")) }
    })
    case TextCommandKind.Paste, TextCommandKind.PastePlainText: insert(command.Text ?? "", command.Kind)
    case TextCommandKind.Undo: history(false)
    case TextCommandKind.Redo: history(true)
    case TextCommandKind.Indent: indent(false)
    case TextCommandKind.Outdent: indent(true)
    case TextCommandKind.Submit: done(() -> { Submitted?.Invoke() })
    case TextCommandKind.ToggleOverwrite: done(() -> { Overwrite = !Overwrite })
    case TextCommandKind.BeginComposition: beginComp()
    case TextCommandKind.UpdateComposition: updateComp(command.Text ?? "", 0, 0)
    case TextCommandKind.CommitComposition: commitComp(String.IsNullOrEmpty(command.Text) ? nil : command.Text)
    case TextCommandKind.CancelComposition: done(() -> {
      if comp != nil {
        comp = nil
        notify(true)
      }
    })
    case TextCommandKind.CancelEdit: false
    case _: throw ArgumentOutOfRangeException("command")
  }

  internal func SelectedText() string -> Document.GetText(selRange())

  /// Replaces the selection with source text and persistent fragment-relative styles as one undoable edit.
  /// Snaps the resulting caret downstream to a grapheme boundary.
  /// @param layer The persistent formatting layer bound to this controller's document.
  /// @param text The replacement source text.
  /// @param fragmentRelativeStyles The replacement's inline styles, measured from zero.
  /// @returns True when the Paste interceptor allowed the edit.
  public func ReplaceSelection(
    layer TextPresentationLayer, text string, fragmentRelativeStyles IReadOnlyList[TextStyleRange]
  ) bool {
    ArgumentNullException.ThrowIfNull(layer)
    if layer.Document != Document { throw ArgumentException("The layer belongs to another document", "layer") }
    ArgumentNullException.ThrowIfNull(fragmentRelativeStyles)
    validateUtf16Text(text, "text")
    if !beginCmd(TextCommand(TextCommandKind.Paste, text)) { return false }
    let r = selRange()
    let replaced = expandAtomic(overwrite && r.Length == 0 ? overwriteRange(text) : r)
    let styles = spliceTextStyles(layer.GetStyles(), replaced, text, fragmentRelativeStyles)
    undoGroup = nil
    runReplacing(() -> { layer.ApplyTransaction([]TextChange{TextChange(replaced, text)}, styles) })
    finishCaret(replaced.Start + text.Length)
    return true
  }

  internal func UpdateComposition(text string, selectionStart int32, selectionLength int32) bool ->
    beginCmd(TextCommand(TextCommandKind.UpdateComposition, text))
      && updateComp(text, selectionStart, selectionLength)

  internal func CommitComposition() bool ->
    beginCmd(TextCommand(TextCommandKind.CommitComposition)) && commitComp(nil)

  internal func CommitComposition(text string) bool ->
    beginCmd(TextCommand(TextCommandKind.CommitComposition, text)) && commitComp(text)

  internal func Focus() {
    if focused { return }
    focused = true
    notify()
  }

  internal func Blur() {
    if !focused && comp == nil { return }
    focused = false
    comp = nil
    notify(true)
  }

  /// Requests a logical scroll target. The mounted editor retains the request until lines near the target are measured, then clamps against the measured extent.
  /// @param x The finite horizontal target. A negative value is the start.
  /// @param y The finite vertical target. A negative value is the start.
  public func ScrollTo(x float64, y float64) {
    if !Double.IsFinite(x) { throw ArgumentOutOfRangeException("x") }
    if !Double.IsFinite(y) { throw ArgumentOutOfRangeException("y") }
    let (left, top) = (Math.Max(0.0, x), Math.Max(0.0, y))
    ScrollRequest = TextEditorScrollRequest{X: left, Y: top}
    SetScrollTarget(left, top)
  }

  internal func SetScrollTarget(x float64, y float64) {
    if scrollX == x && scrollY == y { return }
    scrollX = x
    scrollY = y
    notify()
  }

  /// Creates an undo boundary without ending an active group.
  public func BreakUndoGroup() -> undoGroup = nil

  /// Releases document subscriptions held by this controller.
  public func Dispose() {
    if disposed { return }
    disposed = true
    undoGroup = nil
    Document.Committed -= onDocChanged
    mounted = nil
  }

  internal func Attach(editor object) {
    if disposed { throw ObjectDisposedException("TextEditorController") }
    if mounted != nil && mounted != editor {
      throw InvalidOperationException("A TextEditorController can mount only one editor")
    }
    mounted = editor
  }

  internal func Detach(editor object) {
    if mounted != editor { return }
    mounted = nil
    Blur()
  }

  internal func SetEffectiveCompositionSelection(value TextSelection) {
    guard let c = comp else { return }
    comp = makeComp(c.Range, c.Text, c.SelectionStart, c.SelectionLength, value)
    notify()
  }

  internal func SetPlatformCompositionRange(value TextRange) bool {
    let text = Document.GetText(value)
    if !beginCmd(TextCommand(TextCommandKind.UpdateComposition, text)) { return false }
    comp = makeComp(value, text, 0, value.Length, sel)
    notify(true)
    return true
  }

  internal func ApplyPlatformCompositionDeletion(changes []TextChange) bool {
    if !beginCmd(TextCommand(TextCommandKind.DeleteBackward)) { return false }
    Document.ApplyControllerTransaction(changes, editGroup(TextCommandKind.DeleteBackward))
    DesiredHorizontalPosition = nil
    followCaret()
    notify()
    return true
  }

  private func done(action () -> void) bool {
    action()
    return true
  }

  private func docText() string -> Document.SnapshotRoot().Text
  private func lineRange(off int32) TextRange -> Document.GetLineRange(Document.GetLineIndex(off))
  private func gStartsOf(s string) List[int32] -> UnicodeGraphemes.Starts(s, gScalars, gStarts)
  private func gBound(s string, off int32) bool -> UnicodeGraphemes.IsBoundary(s, off, gScalars, gStarts)

  private func makeComp(
    r TextRange, text string, start int32, len int32, eff TextSelection?
  ) TextComposition -> TextComposition{
    Range: r, Text: text, SelectionStart: start, SelectionLength: len, EffectiveSelection: eff,
  }

  private func expandAtomic(r TextRange) TextRange ->
    if let node = mounted as Node? && r.Length != 0 { TextEditorLayouts.ExpandAtomicRange(node, r) } else { r }

  private func runReplacing(action () -> void) {
    replacing = true
    try { action() } finally { replacing = false }
  }

  private func finishCaret(offset int32) {
    let caret = SnapPosition(TextPosition(offset, TextAffinity.Downstream))
    sel = TextSelection(caret, caret)
    comp = nil
    DesiredHorizontalPosition = nil
    followCaret()
    notify()
  }

  private func beginCmd(cmd TextCommand) bool {
    checkCmd(cmd)
    return RunsDefault(cmd)
  }

  private func checkCmd(cmd TextCommand) {
    if int32(cmd.Kind) < int32(TextCommandKind.Insert)
      || int32(cmd.Kind) > int32(TextCommandKind.PastePlainText) {
      throw ArgumentOutOfRangeException("command")
    }
    if (cmd.Kind is TextCommandKind.Insert or TextCommandKind.UpdateComposition) && cmd.Text == nil {
      throw ArgumentNullException("command")
    }
  }

  private func insert(text string, kind TextCommandKind) bool {
    ArgumentNullException.ThrowIfNull(text)
    if text.Length != 0 {
      let r = selRange()
      applyChange(kind, TextChange(overwrite && r.Length == 0 ? overwriteRange(text) : r, text))
    }
    return true
  }

  private func del(forward bool, word bool) bool {
    let kind = if forward { word ? TextCommandKind.DeleteWordForward : TextCommandKind.DeleteForward }
      else { word ? TextCommandKind.DeleteWordBackward : TextCommandKind.DeleteBackward }
    let r = selRange()
    if r.Length != 0 {
      applyChange(kind, TextChange(r, ""))
      return true
    }
    let cur = sel.Active.Offset
    let edge = word ? stepWord(cur, forward) : stepElem(cur, forward)
    if edge != cur {
      applyChange(kind, TextChange(forward ? TextRange(cur, edge - cur) : TextRange(edge, cur - edge), ""))
    }
    return true
  }

  private func moveHoriz(dir int32, extend bool, word bool) bool {
    let (aff, r) = (dir < 0 ? TextAffinity.Upstream : TextAffinity.Downstream, selRange())
    if r.Length != 0 && !extend { return place(dir < 0 ? r.Start : r.End, aff, false, false) }
    if !word {
      if let node = mounted as Node?,
        let target = TextEditorLayouts.MoveHorizontal(node, sel.Active, dir) {
        return place(target.Offset, target.Affinity, extend, false)
      }
    }
    return place(word ? stepWord(sel.Active.Offset, dir > 0) : stepElem(sel.Active.Offset, dir > 0),
      aff, extend, false)
  }

  private func moveVert(lines int32, extend bool, page bool = false) bool {
    if let node = mounted as Node? {
      let left = TextEditorLayouts.TextLeft(node) - node.Rect.X
      let dx = DesiredHorizontalPosition ??
        float64(TextEditorLayouts.CaretRect(node, sel.Active).X - left + float32(scrollX))
      DesiredHorizontalPosition = dx
      if let target = TextEditorLayouts.MoveVertical(node, sel.Active, float32(dx), lines, page) {
        return place(target.Offset, target.Affinity, extend, true)
      }
    }
    let cur = Document.GetLineIndex(sel.Active.Offset)
    let target = Math.Clamp(cur + (page ? lines * 10 : lines), 0, Document.LineCount - 1)
    let dx = DesiredHorizontalPosition ?? {
      let r = Document.GetLineRange(cur)
      let i = gStartsOf(Document.GetText(r)).BinarySearch(sel.Active.Offset - r.Start)
      let col = float64(i >= 0 ? i : ~i)
      DesiredHorizontalPosition = col
      col
    }
    let (tr, idx) = (Document.GetLineRange(target), int32(dx))
    var off = tr.Start
    if idx > 0 {
      let starts = gStartsOf(Document.GetText(tr))
      if starts.Count > 0 { off = idx >= starts.Count ? tr.End : tr.Start + starts[idx] }
    }
    return place(off, TextAffinity.Downstream, extend, true)
  }

  private func moveLineEdge(end bool, extend bool) bool {
    let r = lineRange(sel.Active.Offset)
    return place(end ? r.End : r.Start, end ? TextAffinity.Downstream : TextAffinity.Upstream, extend, false)
  }

  private func selectUnit(command TextCommand, line bool) bool {
    let pos = normalizePos(command.Position ?? sel.Active, false)
    let r = line ? TextSelectionRanges.Line(Document, pos.Offset)
      : TextSelectionRanges.Word(Document, pos.Offset)
    setSel(TextSelectionRanges.Extend(command.ExtendSelection ? TextRange(sel.Anchor.Offset, 0) : r, r), true)
    return true
  }

  private func history(redo bool) bool {
    undoGroup = nil
    let ok = redo ? Document.Redo() : Document.Undo()
    if ok { notify() }
    return ok
  }

  private func indent(outdent bool) bool {
    let r = selRange()
    let first = Document.GetLineIndex(r.Start)
    var last = Document.GetLineIndex(r.End)
    if r.Length != 0 && last > first && Document.GetLineRange(last).Start == r.End { last-- }
    let (changes, pad) = (List[TextChange](), useTabs ? "\t" : String(' ', indentW))
    for line in first ... (last + 1) {
      let lr = Document.GetLineRange(line)
      if !outdent { changes.Add(TextChange(TextRange(lr.Start, 0), pad)) } else {
        let lt = Document.GetLineText(line)
        var (n, col) = (0, 0)
        while n < lt.Length && col < indentW && (lt[n] is ' ' or '\t') {
          col += lt[n++] == ' ' ? 1 : tabW - col % tabW
        }
        if n != 0 { changes.Add(TextChange(TextRange(lr.Start, n), "")) }
      }
    }
    if changes.Count == 0 { return true }
    let committed = if let node = mounted as Node? && outdent {
      let exp = List[TextChange]()
      for c in changes {
        let er = TextEditorLayouts.ExpandAtomicRange(node, c.Range)
        if exp.Count != 0 && er.Start <= exp[^1].Range.End {
          let prev = exp[^1].Range
          exp[^1] = TextChange(TextRange(prev.Start, Math.Max(er.End, prev.End) - prev.Start), "")
        } else { exp.Add(TextChange(er, "")) }
      }
      exp.ToArray()
    } else { changes.ToArray() }
    Document.ApplyControllerTransaction(
      committed, editGroup(outdent ? TextCommandKind.Outdent : TextCommandKind.Indent))
    notify()
    return true
  }

  private func tabText(offset int32) string {
    if useTabs { return "\t" }
    let line = lineRange(offset)
    let text = Document.GetText(TextRange(line.Start, offset - line.Start))
    var col = 0
    for s in gStartsOf(text) { col = text[s] == '\t' ? col + tabW - col % tabW : col + 1 }
    return String(' ', indentW - col % indentW)
  }

  private func beginComp() bool {
    if comp == nil {
      comp = TextComposition(selRange(), "", 0, 0)
      notify(true)
    }
    return true
  }

  private func updateComp(text string, start int32, len int32) bool {
    ArgumentNullException.ThrowIfNull(text)
    if start < 0 || len < 0 || start > text.Length - len {
      throw ArgumentOutOfRangeException("selectionStart")
    }
    if CoreSubTextUtf16Error(text) != nil || !gBound(text, start) || !gBound(text, start + len) {
      throw ArgumentException("Composition selection must use grapheme boundaries", "selectionStart")
    }
    if comp == nil { beginComp() }
    comp = TextComposition(comp?.Range ?? selRange(), text, start, len)
    notify()
    return true
  }

  private func commitComp(text string?) bool {
    applyChange(TextCommandKind.CommitComposition,
      TextChange(comp?.Range ?? selRange(), text ?? comp?.Text ?? ""))
    return true
  }

  private func applyChange(kind TextCommandKind, change TextChange) {
    let actual = TextChange(expandAtomic(change.Range), change.InsertedText)
    let group = editGroup(kind)
    runReplacing(() -> { Document.ApplyControllerTransaction([]TextChange{actual}, group) })
    finishCaret(actual.Range.Start + actual.InsertedText.Length)
  }

  private func editGroup(kind TextCommandKind) object {
    if kind is not (TextCommandKind.Insert or TextCommandKind.DeleteBackward
      or TextCommandKind.DeleteForward or TextCommandKind.DeleteWordBackward
      or TextCommandKind.DeleteWordForward) {
      undoGroup = nil
      return Object()
    }
    let g = undoCmd == kind ? (undoGroup ?? Object()) : Object()
    undoGroup = g
    undoCmd = kind
    return g
  }

  private func place(offset int32, affinity TextAffinity, extend bool, keepDesired bool) bool {
    let active = TextPosition(offset, affinity)
    setSel(TextSelection(extend ? sel.Anchor : active, active), true, keepDesired)
    return true
  }

  private func setSel(value TextSelection, breakGroup bool, keepDesired bool = false) {
    let (anchor, active) = (value.Anchor.Offset, value.Active.Offset)
    let next = TextSelection(normalizePos(value.Anchor, anchor > active), normalizePos(value.Active, active > anchor))
    if sel == next { return }
    sel = next
    if !keepDesired { DesiredHorizontalPosition = nil }
    followCaret()
    notify(breakGroup)
  }

  private func normalizePos(pos TextPosition, forward bool) TextPosition {
    if pos.Affinity is not (TextAffinity.Downstream or TextAffinity.Upstream) {
      throw ArgumentOutOfRangeException("position")
    }
    return TextPosition(snapOffset(Math.Clamp(pos.Offset, 0, Document.Length), forward), pos.Affinity)
  }

  private func onDocChanged(change TextDocumentChange) {
    if replacing { return }
    sel = TextSelection(
      SnapPosition(rebaseTextPosition(sel.Anchor, change.Changes)),
      SnapPosition(rebaseTextPosition(sel.Active, change.Changes)))
    if let cur = comp {
      let nr = rebaseTextRange(cur.Range, change.Changes)
      let eff TextSelection? = if let s = cur.EffectiveSelection {
        TextSelection(rebaseCompPos(s.Anchor, cur, nr, change.Changes),
          rebaseCompPos(s.Active, cur, nr, change.Changes))
      } else { nil }
      comp = makeComp(nr, cur.Text, cur.SelectionStart, cur.SelectionLength, eff)
    }
    notify(true)
  }

  private func rebaseCompPos(
    pos TextPosition, cur TextComposition, nr TextRange, changes IReadOnlyList[TextChange]
  ) TextPosition {
    let start = cur.Range.Start
    if pos.Offset >= start && pos.Offset <= start + cur.Text.Length {
      return TextPosition(nr.Start + pos.Offset - start, pos.Affinity)
    }
    let srcOff = pos.Offset < start ? pos.Offset : pos.Offset - cur.Text.Length + cur.Range.Length
    let src = SnapPosition(rebaseTextPosition(TextPosition(srcOff, pos.Affinity), changes))
    var off = src.Offset
    if off > nr.End || (off == nr.End && (nr.Length > 0 || src.Affinity == TextAffinity.Downstream)) {
      off = off - nr.Length + cur.Text.Length
    } else if off > nr.Start {
      off = src.Affinity == TextAffinity.Upstream ? nr.Start : nr.Start + cur.Text.Length
    }
    return TextPosition(off, src.Affinity)
  }

  private func selRange() TextRange ->
    TextRange(Math.Min(sel.Anchor.Offset, sel.Active.Offset), Math.Abs(sel.Anchor.Offset - sel.Active.Offset))

  internal func SnapPosition(pos TextPosition) TextPosition ->
    TextPosition(snapOffset(pos.Offset, pos.Affinity != TextAffinity.Upstream), pos.Affinity)

  private func snapOffset(offset int32, forward bool) int32 {
    let split = isSplitSurrogate(docText(), offset)
    if !split && isDocBoundary(offset) { return offset }
    return stepElem(offset + (split ? (forward ? -1 : 1) : 0), forward)
  }

  private func overwriteRange(text string) TextRange {
    var end = sel.Active.Offset
    for _ in 0 ... UnicodeGraphemes.Count(text, gScalars, gStarts) { end = stepElem(end, true) }
    return TextRange(sel.Active.Offset, end - sel.Active.Offset)
  }

  private func isDocBoundary(offset int32) bool {
    let root = Document.SnapshotRoot()
    validateTextOffset(root, offset)
    let txt = root.Text
    if offset == 0 || offset == txt.Length { return true }
    let (l, r) = (txt[offset - 1], txt[offset])
    if l <= '\u007F' && r <= '\u007F' { return !(l == '\r' && r == '\n') }
    let line = lineRange(offset)
    return offset <= line.End && gBound(Document.GetText(line), offset - line.Start)
  }

  private func stepElem(offset int32, forward bool) int32 {
    let len = Document.Length
    if forward ? offset >= len : offset <= 0 { return forward ? len : 0 }
    let line = Document.GetLineIndex(offset)
    let r = Document.GetLineRange(line)
    if forward {
      return offset < r.End
        ? r.Start + UnicodeGraphemes.Next(Document.GetText(r), offset - r.Start, gScalars, gStarts)
        : (line + 1 < Document.LineCount ? Document.GetLineRange(line + 1).Start : len)
    }
    if offset > r.End { return r.End }
    return offset > r.Start
      ? r.Start + UnicodeGraphemes.Previous(Document.GetText(r), offset - r.Start, gScalars, gStarts)
      : (line == 0 ? 0 : Document.GetLineRange(line - 1).End)
  }

  private func stepWord(offset int32, forward bool) int32 {
    let txt = docText()
    var pos = offset
    for wantWord in []bool{false, true} {
      while true {
        let next = stepElem(pos, forward)
        if next == pos { return pos }
        if TextSelectionRanges.IsWord(txt, forward ? pos : next) != wantWord { break }
        pos = next
      }
    }
    return pos
  }

  private func followCaret() {
    if let node = mounted as Node? { TextEditorLayouts.FollowCaret(node, sel.Active) }
  }
}

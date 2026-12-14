package Goo

import Goo.Embedding
import System
import System.Collections.Generic

/// Captures FocusId, effective UTF-16 Text, SelectionStart, SelectionEnd, CompositionStart,
/// CompositionEnd, IsPassword, IsMultiline, IsReadOnly, logical CaretArea, and optional InputOptions for one editor.
/// Password text is available only to the trusted host, which must apply platform privacy rules.
public struct FocusedEditorSnapshot : IEquatable[FocusedEditorSnapshot] {
  private var text string?
  /// Gets or initializes the focused editor identity.
  public prop FocusId int64 { get; init; }
  /// Gets or initializes the effective UTF-16 text.
  public prop Text string { get -> text ?? ""; init -> text = value }
  /// Gets or initializes the UTF-16 selection start.
  public prop SelectionStart int32 { get; init; }
  /// Gets or initializes the UTF-16 selection end.
  public prop SelectionEnd int32 { get; init; }
  /// Gets or initializes the UTF-16 composition start.
  public prop CompositionStart int32 { get; init; }
  /// Gets or initializes the UTF-16 composition end.
  public prop CompositionEnd int32 { get; init; }
  /// Gets or initializes whether the editor masks input as a password.
  public prop IsPassword bool { get; init; }
  /// Gets or initializes whether the editor accepts multiple lines.
  public prop IsMultiline bool { get; init; }
  /// Gets or initializes whether the editor is read-only.
  public prop IsReadOnly bool { get; init; }
  /// Gets or initializes the logical caret area.
  public prop CaretArea ElementRect { get; init; }
  /// Gets or initializes optional platform text input options.
  public prop InputOptions TextInputOptions? { get; init; }

  /// Initializes a focused editor snapshot.
  public init(focusId int64, text string, selectionStart int32, selectionEnd int32,
    compositionStart int32, compositionEnd int32, isPassword bool, isMultiline bool,
    isReadOnly bool, caretArea ElementRect, inputOptions TextInputOptions? = nil) {
    FocusId = focusId
    this.text = text
    SelectionStart = selectionStart
    SelectionEnd = selectionEnd
    CompositionStart = compositionStart
    CompositionEnd = compositionEnd
    IsPassword = isPassword
    IsMultiline = isMultiline
    IsReadOnly = isReadOnly
    CaretArea = caretArea
    InputOptions = inputOptions
  }

  /// Reports whether this snapshot equals another.
  public func Equals(other FocusedEditorSnapshot) bool ->
    FocusId == other.FocusId && String.Equals(Text, other.Text, StringComparison.Ordinal)
      && SelectionStart == other.SelectionStart && SelectionEnd == other.SelectionEnd
      && CompositionStart == other.CompositionStart && CompositionEnd == other.CompositionEnd
      && IsPassword == other.IsPassword && IsMultiline == other.IsMultiline
      && IsReadOnly == other.IsReadOnly && CaretArea == other.CaretArea
      && EqualityComparer[TextInputOptions?].Default.Equals(InputOptions, other.InputOptions)

  /// Reports whether this snapshot equals another object.
  public override func Equals(obj object?) bool -> if obj is FocusedEditorSnapshot other { Equals(other) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 {
    let hash = HashCode()
    hash.Add(FocusId)
    hash.Add(Text, StringComparer.Ordinal)
    hash.Add(SelectionStart)
    hash.Add(SelectionEnd)
    hash.Add(CompositionStart)
    hash.Add(CompositionEnd)
    hash.Add(IsPassword)
    hash.Add(IsMultiline)
    hash.Add(IsReadOnly)
    hash.Add(CaretArea)
    hash.Add(InputOptions)
    return hash.ToHashCode()
  }
}

/// Reports whether two focused editor snapshots are equal.
public func (left FocusedEditorSnapshot) operator == (right FocusedEditorSnapshot) bool -> left.Equals(right)

/// Reports whether two focused editor snapshots differ.
public func (left FocusedEditorSnapshot) operator != (right FocusedEditorSnapshot) bool -> !left.Equals(right)

/// Provides owner-thread focus state, selection, and text commands for one window.
/// Getter reads in Build and retained builders subscribe to changes.
public class WindowFocus {
  private let owner Window
  private let input InputCoordinator
  private let resolver Resolver
  private var published FocusedEditorSnapshot?
  private var publishedSelection TextSelection?
  private var editorChanged Action[FocusedEditorSnapshot?]?

  internal init(owner Window, input InputCoordinator, resolver Resolver) {
    this.owner = owner
    this.input = input
    this.resolver = resolver
  }

  /// Reports whether the focused element accepts text editing.
  public prop EditsText bool {
    get {
      owner.PlatformInput.requireThread()
      return owner.TrackWindowValue(&owner.trackedEditsText, TargetEditsText(input.FocusedNode()))
    }
  }

  /// Gets a current immutable editor snapshot, or nil when no text editor has focus.
  public prop Editor FocusedEditorSnapshot? {
    get {
      owner.PlatformInput.requireThread()
      return owner.TrackWindowValue(&owner.trackedEditor, input.EditorSnapshot())
    }
  }

  /// Gets the effective selection and endpoint affinities, or nil without a text selection.
  public prop Selection TextSelection? {
    get {
      owner.PlatformInput.requireThread()
      return owner.TrackWindowValue(&owner.trackedSelection, input.EditorSelection())
    }
  }

  /// Gets the currently selected unmasked text, or an empty string without a selection.
  public prop SelectedText string {
    get {
      owner.PlatformInput.requireThread()
      return owner.TrackWindowValue(&owner.trackedSelectedText, input.SelectedText())
    }
  }

  /// Reports settled focus, text, selection, composition, and caret-area changes.
  public event EditorChanged Action[FocusedEditorSnapshot?]{
    add{
      owner.PlatformInput.requireThread()
      editorChanged = Delegate.Combine(editorChanged, value) as Action[FocusedEditorSnapshot?]?
    }
    remove{
      owner.PlatformInput.requireThread()
      editorChanged = Delegate.Remove(editorChanged, value) as Action[FocusedEditorSnapshot?]?
    }
  }

  /// Selects effective UTF-16 offsets, expanding ranges to whole grapheme clusters.
  /// Selection direction and composing ranges remain independent.
  public func SetSelection(start int32, end int32) bool {
    owner.PlatformInput.requireInput()
    try { return input.SetEditorSelection(owner.Tree, start, end) }
    finally { owner.PlatformInput.finish() }
  }

  /// Selects effective UTF-16 positions while preserving endpoint affinities.
  /// Grapheme normalization and composition use the same rules as the offset-only overload.
  public func SetSelection(selection TextSelection) bool {
    owner.PlatformInput.requireInput()
    try { return input.SetEditorSelection(owner.Tree, selection) }
    finally { owner.PlatformInput.finish() }
  }

  /// Executes shared navigation, editing, clipboard, submit, or entry CancelEdit behavior.
  /// Paste without Text reads the clipboard. Supplied paste text retains interception and undo grouping.
  public func Execute(command TextCommand) bool {
    owner.PlatformInput.requireInput()
    try { return input.ExecuteEditorCommand(owner.Tree, resolver, command) }
    finally { owner.PlatformInput.finish() }
  }

  /// Moves focus in retained tree order, independent of editor indentation.
  public func Move(forward bool) bool {
    owner.PlatformInput.requireInput()
    try { return input.MoveEditorFocus(owner.Tree, resolver, forward) }
    finally { owner.PlatformInput.finish() }
  }

  /// Clears focus and cancels transient composition.
  public func Clear() {
    owner.PlatformInput.requireThread()
    try { input.ClearEditorFocus(resolver) }
    finally { owner.PlatformInput.finish() }
  }

  internal func Refresh() {
    if input.IsDispatching { return }
    let current = input.EditorSnapshot()
    let selection = input.EditorSelection()
    owner.SyncWindowFocus(current, selection)
    var selectionChanged = (publishedSelection == nil) != (selection == nil)
    if let prior = publishedSelection, let next = selection {
      selectionChanged = prior.Anchor.Offset != next.Anchor.Offset || prior.Active.Offset != next.Active.Offset
        || prior.Anchor.Affinity != next.Anchor.Affinity || prior.Active.Affinity != next.Active.Affinity
    }
    if published == nil && current == nil { return }
    if let prior = published, let next = current {
      if prior.Equals(next) && !selectionChanged && prior.InputOptions == next.InputOptions { return }
    }
    published = current
    publishedSelection = selection
    editorChanged?.Invoke(current)
  }

  shared {
    internal func TargetEditsText(target Node?) bool {
      guard let node = target else { return false }
      return canReceiveInput(node) && ((node.Kind == NodeKind.Entry || node.Kind == NodeKind.Editor) && !node.EditorReadOnly
        || node.Kind != NodeKind.Entry && node.Kind != NodeKind.Editor && !TextInputCallbacks.TextInput(node).IsEmpty)
    }
  }
}

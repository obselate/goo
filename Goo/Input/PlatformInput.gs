package Goo.Embedding

import Goo
import System
import System.Collections.Generic
import System.Diagnostics

/// Captures FocusId, effective UTF-16 Text, SelectionStart, SelectionEnd, CompositionStart,
/// CompositionEnd, IsPassword, IsMultiline, IsReadOnly, logical CaretArea, and optional InputOptions.
/// Password text is available only to the trusted host, which must apply platform privacy rules.
public struct FocusedEditorSnapshot : IEquatable[FocusedEditorSnapshot] {
  private var text string?
  /// Gets or initializes the focused editor identity.
  public prop FocusId int64 { get; init; }
  /// Gets or initializes the effective UTF-16 text.
  public prop Text string { get -> text ?? "" init -> text = value }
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
  public override func Equals(obj object?) bool -> obj is FocusedEditorSnapshot o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(
    HashCode.Combine(FocusId, StringComparer.Ordinal.GetHashCode(Text), SelectionStart, SelectionEnd,
      CompositionStart, CompositionEnd, IsPassword, IsMultiline), IsReadOnly, CaretArea, InputOptions)
}

/// Reports whether two focused editor snapshots are equal.
public func (left FocusedEditorSnapshot) operator == (right FocusedEditorSnapshot) bool -> left.Equals(right)
/// Reports whether two focused editor snapshots differ.
public func (left FocusedEditorSnapshot) operator != (right FocusedEditorSnapshot) bool -> !left.Equals(right)

/// Routes platform events and composition through the window's existing input system.
/// Call on the window owner thread. Use Application.Post to dispatch from another thread.
public class PlatformInput {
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

  shared {
    /// Returns the owner-thread host input bridge for the specified window.
    /// @param window The target Goo window.
    /// @returns The window's host input bridge.
    public func For(window Window) PlatformInput {
      ArgumentNullException.ThrowIfNull(window)
      return window.PlatformInputHost
    }
  }

  /// Gets a current immutable editor snapshot, or nil when no text editor has focus.
  /// Password text is available only to the trusted host, which must apply platform privacy rules.
  public prop Editor FocusedEditorSnapshot? {
    get {
      requireThread()
      return owner.TrackWindowValue(&owner.trackedEditor, input.EditorSnapshot())
    }
  }

  /// Reports settled focus, text, selection, composition, and caret-area changes.
  public event EditorChanged Action[FocusedEditorSnapshot?] {
    add {
      requireThread()
      editorChanged = Delegate.Combine(editorChanged, value) as Action[FocusedEditorSnapshot?]?
    }
    remove {
      requireThread()
      editorChanged = Delegate.Remove(editorChanged, value) as Action[FocusedEditorSnapshot?]?
    }
  }

  private func exec(checkInput bool, action () -> bool) bool {
    if checkInput { requireInput() } else { requireThread() }
    try { return action() } finally { finish() }
  }

  private func run(checkInput bool, action () -> void, flush bool = true, invalidate bool = true) {
    if checkInput { requireInput(flush) } else { requireThread(flush) }
    action()
    drain(invalidate)
  }

  private func dragWith(handle ElementHandle, action (Node) -> bool) bool -> exec(true, () -> {
    ArgumentNullException.ThrowIfNull(handle)
    return if let n = handle.AttachedNodeFor(owner) { action(n) } else { false }
  })

  private func sc(v float64) float32 -> float32(v / owner.UiScale)

  /// Moves a platform pointer in native logical window coordinates.
  public func PointerMove(pointerId int64, device PointerDevice, x float64, y float64,
    modifiers KeyModifiers, pressure float32) ->
    run(true, () -> input.QueuePointerMove(pointerId, device, sc(x), sc(y), modifiers, pressure))

  /// Presses a platform pointer in native logical window coordinates.
  public func PointerPress(pointerId int64, device PointerDevice, x float64, y float64,
    button PointerButton, modifiers KeyModifiers, pressure float32) ->
    run(true, () -> input.QueuePointerPress(pointerId, device, sc(x), sc(y), button, modifiers, pressure))

  /// Releases a platform pointer in native logical window coordinates.
  public func PointerRelease(pointerId int64, device PointerDevice, x float64, y float64,
    button PointerButton, modifiers KeyModifiers, pressure float32) ->
    run(true, () -> input.QueuePointerRelease(pointerId, device, sc(x), sc(y), button, modifiers, pressure))

  internal func PointerMotionFrame(samples ReadOnlySpan[QueuedPointerEvent]) {
    requireInput(true)
    input.QueuePointerFrame(samples, float32(owner.UiScale))
    drain(true)
  }

  /// Cancels one pointer, releasing capture without generating a click.
  public func PointerCancel(pointerId int64, device PointerDevice) ->
    run(false, () -> input.QueuePointerCancel(pointerId, device))

  /// Starts an in-app drag from a mounted source, using its center as the event position.
  /// Uses the source's DragSource callback without pressing or capturing a pointer.
  public func BeginDrag(source ElementHandle, modifiers KeyModifiers = default(KeyModifiers)) bool ->
    dragWith(source, t -> input.BeginDrag(owner.Tree, resolver, t, modifiers))
  /// Targets a drag started with BeginDrag at an element's center, negotiating with its ancestors.
  /// Calls from the same drag's negotiation or terminal callback return false.
  /// @returns True when a drop target accepts the drag.
  public func UpdateDrag(target ElementHandle, modifiers KeyModifiers = default(KeyModifiers)) bool ->
    dragWith(target, n -> input.UpdateDrag(owner.Tree, resolver, n, modifiers))
  /// Completes the active drag through its negotiated target and terminal source callback.
  /// Calls from the same drag's negotiation or terminal callback return false.
  /// @returns True when a drop was delivered, or false when no target accepted it.
  public func DropDrag() bool -> exec(true, () -> input.DropDrag(owner.Tree, resolver))
  /// Cancels the current in-app drag and releases any pointer capture.
  /// @returns True when an active drag was canceled.
  public func CancelDrag() bool -> exec(false, () -> input.CancelDrag(owner.Tree, resolver))

  /// Dispatches wheel deltas at a native logical window position.
  public func PointerWheel(x float64, y float64, deltaX float64, deltaY float64, modifiers KeyModifiers) ->
    PointerWheel(x, y, deltaX, deltaY, modifiers, WheelPrecision.PlatformDefault)

  internal func PointerWheel(x float64, y float64, dx float64, dy float64,
    mods KeyModifiers, prec WheelPrecision) ->
    run(true, () -> input.QueuePointerWheel(sc(x), sc(y), float32(dx), float32(dy), mods, prec), false, false)

  internal func PointerHoverInvalidated() ->
    run(false, () -> input.Queue.Add(QueuedPointerEvent{ Kind: PointerEventKind.HoverInvalidation }), false)

  internal func QueueTextInput(value string) {
    requireInput()
    if value.Length == 0 { return }
    input.QueueText(value)
    drain()
  }

  internal func QueueTextComposition(v string, s int32, l int32) ->
    run(true, () -> {
      if v.Length == 0 { input.QueueCompositionCancel() } else { input.QueueComposition(v, s, l) }
    })

  internal func QueueTextCompositionCancel() -> run(false, () -> input.QueueCompositionCancel())

  internal prop HasTextInputTarget bool {
    get -> input.EditorSnapshot()?.IsReadOnly == false
      || (input.FocusedNode() != nil && TextInputCallbacks.HasNodeCallbacks(input.FocusedNode()!!))
  }

  /// Dispatches a physical key press through the existing keyboard routing.
  public func KeyPress(key Key, modifiers KeyModifiers) -> run(true, () -> input.QueueKeyPress(key, modifiers))

  /// Dispatches a physical key press with its host platform key code through the existing keyboard routing.
  public func KeyPress(key Key, modifiers KeyModifiers, platformCode int32) ->
    run(true, () -> input.QueueKeyPress(key, modifiers, platformCode))

  internal func DispatchKeyPress(key Key, mods KeyModifiers, platformCode int32 = 0,
    repeat bool = false, autoRepeat bool = true) bool {
    requireInput()
    input.QueueKeyPress(key, mods, platformCode, repeat, !autoRepeat)
    return drainResult(false)
  }

  /// Releases a physical key and stops its repeat state.
  public func KeyRelease(key Key) -> KeyRelease(key, KeyModifiers{})
  /// Releases a physical key with the modifiers still held after the release.
  public func KeyRelease(key Key, modifiers KeyModifiers) ->
    run(false, () -> input.QueueKeyRelease(key, modifiers))
  /// Releases a physical key with the modifiers still held and its host platform key code.
  public func KeyRelease(key Key, modifiers KeyModifiers, platformCode int32) ->
    run(false, () -> input.QueueKeyRelease(key, modifiers, platformCode))

  internal func DispatchKeyRelease(key Key, mods KeyModifiers, platformCode int32 = 0) bool {
    requireThread()
    input.QueueKeyRelease(key, mods, platformCode)
    return drainResult(false)
  }

  /// Clears editor focus, composition, pressed keys, and pointer capture.
  public func FocusLost() {
    requireThread()
    try { input.FocusLost(owner.Tree, resolver) } finally { drain() }
  }

  /// Replaces editor selection or preedit, or delivers text to a focused generic text client.
  public func CommitText(value string) bool -> exec(true, () -> {
    ArgumentNullException.ThrowIfNull(value)
    return input.CommitEditorText(owner.Tree, value)
  })

  /// Updates preedit and its selected UTF-16 segment without committing the value.
  public func SetComposition(value string, selectionStart int32, selectionLength int32) bool -> exec(true, () -> {
    ArgumentNullException.ThrowIfNull(value)
    return input.Text.HandleComposition(owner.Tree, value, selectionStart, selectionLength)
  })

  /// Marks an existing effective UTF-16 range as composing text.
  public func SetCompositionRange(start int32, end int32) bool ->
    exec(true, () -> input.SetEditorCompositionRange(owner.Tree, start, end))
  /// Commits the existing preedit without changing its text.
  public func FinishComposition() bool -> exec(true, () -> input.Text.FinishComposition(owner.Tree))
  /// Discards preedit and restores the committed value and selection.
  public func CancelComposition() bool -> exec(false, () -> input.Text.HandleCompositionCancel(owner.Tree))
  /// Deletes UTF-16 lengths outside the union of selection and composition, retaining both.
  /// Deletion expands to whole grapheme clusters without committing preedit.
  public func DeleteSurroundingText(beforeLength int32, afterLength int32) bool ->
    exec(true, () -> input.Text.DeleteSurroundingText(owner.Tree, beforeLength, afterLength))

  internal func Refresh() {
    if input.IsDispatching { return }
    let (cur, sel) = (input.EditorSnapshot(), input.EditorSelection())
    owner.SyncWindowFocus(cur, sel)
    var selChanged = (publishedSelection == nil) != (sel == nil)
    if let p = publishedSelection, let n = sel {
      selChanged = p.Anchor.Offset != n.Anchor.Offset || p.Active.Offset != n.Active.Offset
        || p.Anchor.Affinity != n.Anchor.Affinity || p.Active.Affinity != n.Active.Affinity
    }
    if published == nil && cur == nil { return }
    if let p = published, let c = cur && p.Equals(c) && !selChanged
      && p.InputOptions == c.InputOptions { return }
    published = cur
    publishedSelection = sel
    editorChanged?.Invoke(cur)
  }

  internal func StepAt(dt float64, nowTicks int64) -> input.Step(owner.Tree, resolver, dt, nowTicks)

  internal func PointerPinch(kind PointerEventKind, x float32, y float32, scale float32) ->
    run(true, () -> input.Queue.Add(QueuedPointerEvent{
      Kind: kind, X: x / float32(owner.UiScale), Y: y / float32(owner.UiScale), PinchScale: scale }))

  internal func requireThread(flush bool = true) {
    owner.RequireElementHandleThread("Window.PlatformInput")
    if flush { owner.FlushDeferredVirtualization() }
  }

  internal func requireInput(flush bool = true) {
    requireThread(flush)
    if owner.IsInputBlocked { throw InvalidOperationException("Window input is blocked by its modal child") }
  }

  private func drain(invalidate bool = true) { let _ = drainResult(invalidate) }

  private func drainResult(invalidate bool = true) bool {
    var (drained, changed) = (false, invalidate)
    try {
      let nowTicks = Stopwatch.GetTimestamp()
      drained = input.Drain(owner.Tree, resolver, float64(nowTicks) / float64(Stopwatch.Frequency),
        owner.PlatformKeyPressedCallbacks, owner.IsOpen ? nowTicks : 0)
      changed = drained || changed
    } finally { finish(changed) }
    return drained
  }

  internal func finish(invalidate bool = true) {
    if input.IsDispatching { return }
    resolver.Flush()
    if invalidate { owner.InvalidatePlatformInput() }
    Refresh()
  }
}

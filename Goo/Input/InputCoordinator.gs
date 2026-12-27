package Goo

import Goo.Embedding
import System
import System.Buffers
import System.Collections.Generic
import System.Diagnostics

internal class InputCoordinator {
  internal let Focus FocusManager
  internal let Queue InputEventQueue
  private let keyboard KeyboardInput
  internal let Pointer PointerInput
  internal let Text TextInput
  private var attachedHost WindowHost?
  private var scopes FocusScopeStack?
  internal let ContainerFocusNodes HashSet[Node] = HashSet[Node]()
  private var disposed bool
  internal var DiagnosticsInputActive bool
  internal prop IsDispatching bool { get -> Queue.IsDispatching }

  internal init(owner Window? = nil) {
    Focus = FocusManager()
    Queue = InputEventQueue(owner)
    keyboard = KeyboardInput(Focus, Queue)
    Text = TextInput(Focus, owner)
    Pointer = PointerInput(Focus, Queue, Text)
  }

  internal func RetainsInteraction(root Node) bool ->
    Focus.RetainsInteraction(root) || scopes?.RetainsInteraction(root) == true
      || keyboard.RetainsInteraction(root) || Pointer.RetainsInteraction(root)
      || Text.SelectableRange.RetainsInteraction(root)

  internal func SetDiagnostics(
    pointerHook((Node?, PointerEventKind, float32, float32, PointerButton) -> bool)?,
    keyboardHook((Key, KeyModifiers) -> bool)?) {
    Pointer.SetDiagnosticsHook(pointerHook)
    keyboard.SetDiagnosticsHook(keyboardHook)
  }

  internal func SetWheelScrollScale(v float32) -> Pointer.WheelScrollScale = v
  internal func SetDragStartDistance(v float32) -> Pointer.DragStartDistance = v
  internal func SetUiScale(v float32) {
    Pointer.UiScale = v
    this.Text.UiScale = v
  }
  internal func ChangeUiScale(root Node?, resolver Resolver, v float32) {
    Pointer.ChangeUiScale(root, resolver, v)
    this.Text.UiScale = v
  }
  internal func SyncControlledEntry(n Node, v string) bool -> Text.SyncControlledEntry(n, v)
  internal func RefreshFocusProjection(r Resolver) bool -> Focus.RefreshProjection(r)

  internal func Attach(host WindowHost) {
    ObjectDisposedException.ThrowIf(disposed, "InputCoordinator")
    if attachedHost == host { return }
    if attachedHost != nil { throw InvalidOperationException("Input is already attached to another host") }
    attachedHost = host
    Text.Attach(host)
    Pointer.Bind(host)
    keyboard.Bind(host)
    host.TextEntered += QueueText
    host.TextEditing += QueueComposition
    host.TextEditingCandidates += QueueCompositionCandidates
    host.TextCompositionCanceled += QueueCompositionCancel
  }

  internal func AfterTreeUpdated(root Node?, resolver Resolver, rebuilt bool) {
    if let tree = root, let owner = resolver.Owner {
      if let overlay = Portals.Overlay(tree) {
        for p in overlay.Children {
          guard let st = Portals.State(p) else { continue }
          if st.Scope?.IsActive != true { st.Scope = nil }
          if let opts = st.Options {
            if st.Scope == nil && Portals.Presented(p, true) && p.Focusable {
              st.Scope = BeginFocusScope(owner, tree, p, opts)
            }
          } else {
            st.Scope?.Dispose()
            st.Scope = nil
          }
        }
      }
      if ContainerFocusNodes.Count > 0 {
        ContainerFocusScopes.Sync(owner, ContainerFocusNodes, tree, BeginFocusScope)
      }
    }
    refreshScopes(root, resolver)
    if !rebuilt { return }
    try {
      Focus.AfterTreeUpdated(root, resolver)
      Text.SelectableRange.Prune(root)
      Text.RefreshFocus()
      keyboard.AfterTreeUpdated(resolver)
      Pointer.AfterTreeUpdated(root, resolver)
    } finally { resolver.Flush() }
  }

  internal func NextTickDeadlineSeconds(elapsed float64 = 0.0) float64 ->
    Math.Min(Math.Min(Text.BlinkDeadlineSeconds() - elapsed, keyboard.RepeatDeadlineSeconds(elapsed)),
      Pointer.GestureDeadlineSeconds() - float64(Stopwatch.GetTimestamp()) / float64(Stopwatch.Frequency))

  private func flush(r Resolver, fn () -> bool) bool { try { return fn() } finally { r.Flush() } }

  internal func RefreshHover(root Node?, r Resolver) bool -> flush(r, () -> Pointer.RefreshHover(root, r))
  internal func RefreshTextPlacement() { if let cur = Focus.FocusedNode() { Text.RefreshInputArea(cur) } }
  internal func CurrentCursor() Cursor -> Pointer.CurrentCursor()
  internal func ConsumeScrollRectsDirty() bool -> Pointer.ConsumeScrollRectsDirty()

  internal func FocusLost(root Node?, r Resolver) {
    if Queue.IsDispatching || Queue.HasPending { Queue.AddFocusLost() } else { loseFocus(root, r) }
  }

  private func loseFocus(root Node?, r Resolver) {
    r.Owner?.SetInputModifiers(KeyModifiers.None)
    var err = inputSubTry(nil, () -> Focus.SetNativeFocus(false))
    try { err = inputSubTry(err, () -> Reset(root, r, true, true)) }
    finally { err = inputSubTry(err, () -> Focus.SetNativeFocus(false)) }
    inputSubThrow(err)
  }

  internal func FocusGained() {
    if Queue.IsDispatching || Queue.HasPending { Queue.AddFocusGained() } else { Focus.SetNativeFocus(true) }
  }

  internal func FocusElement(r Resolver, target Node) bool {
    if !Focus.CanFocus(target) { return false }
    Focus.SetFocus(r, target)
    return Focus.FocusedNode() == target
  }

  internal func CancelDrag(root Node?, r Resolver) bool -> flush(r, () -> Pointer.CancelDrag(root))
  internal func CancelGestures(root Node?, r Resolver, t Node) bool ->
    flush(r, () -> Pointer.CancelGestures(root, t))
  internal func BeginDrag(root Node?, r Resolver, src Node, m KeyModifiers) bool ->
    flush(r, () -> Pointer.BeginDrag(root, src, m))
  internal func UpdateDrag(root Node?, r Resolver, t Node, m KeyModifiers) bool ->
    flush(r, () -> Pointer.UpdateDrag(root, t, m))
  internal func DropDrag(root Node?, r Resolver) bool -> flush(r, () -> Pointer.DropDrag(root))

  internal func BeginFocusScope(owner Window, root Node, scopeRoot Node,
    options FocusScopeOptions) FocusScope {
    ObjectDisposedException.ThrowIf(disposed, "InputCoordinator")
    return (scopes ??= FocusScopeStack(owner)).Add(root, scopeRoot, Focus.FocusedNode(), options)
  }

  private func refreshScopes(root Node?, r Resolver) {
    guard let cur = scopes else { return }
    cur.Refresh(root, r, Focus)
    if cur.IsEmpty { scopes = nil }
  }

  internal func FocusedNode() Node? -> Focus.FocusedNode()
  internal func EditorSnapshot() FocusedEditorSnapshot? -> Text.EditorSnapshot()
  internal func EditorSelection() TextSelection? -> Text.EditorSelection()
  internal func TrySelectionHandleAreas(out startArea ElementRect, out endArea ElementRect) bool ->
    Text.TrySelectionHandleAreas(out startArea, out endArea)
  internal func TryFocusedCaretColor(out color Color) bool -> Text.TryFocusedCaretColor(out color)
  internal func HitTestFocusedTextOffset(windowX float32, windowY float32) int32 ->
    Text.HitTestFocusedTextOffset(windowX, windowY)
  internal func SelectFocusedWordAt(root Node?, windowX float32, windowY float32) bool ->
    Text.SelectFocusedWordAt(root, windowX, windowY)
  internal func SelectedText() string -> Text.SelectedText()
  internal func CommitEditorText(root Node?, v string) bool -> Text.CommitPlatformText(root, v)
  internal func ClearEditorFocus(r Resolver) {
    Text.SelectableRange.Clear()
    Focus.SetFocus(r, nil)
  }
  internal func MoveEditorFocus(root Node?, r Resolver, fwd bool) bool -> Focus.MoveFocus(root, r, fwd)
  internal func MoveEditorFocus(root Node?, r Resolver, dir FocusDirection) bool -> Focus.MoveFocus(root, r, dir)
  internal func SetEditorSelection(root Node?, s int32, e int32) bool -> Text.SetEditorSelection(root, s, e)
  internal func SetEditorSelection(root Node?, sel TextSelection) bool ->
    Text.SetEditorSelection(root, sel.Anchor.Offset, sel.Active.Offset, sel)
  internal func SetEditorCompositionRange(root Node?, s int32, e int32) bool ->
    Text.SetEditorCompositionRange(root, s, e)
  internal func ExecuteEditorCommand(root Node?, r Resolver, cmd TextCommand) bool ->
    Text.ExecuteEditorCommand(root, r, cmd)

  internal func BlurElement(r Resolver, t Node) bool {
    if t.Retired || Focus.FocusedNode() != t { return false }
    Focus.SetFocus(r, nil)
    return true
  }

  internal func Dispose() {
    if disposed { return }
    disposed = true
    scopes?.Dispose()
    scopes = nil
    Focus.Dispose()
    Text.Dispose()
  }

  internal func SetClipboardFallback(v string) -> Text.SetClipboardFallback(v)

  internal func AccessibilitySetValue(root Node?, r Resolver, t Node, v string) bool {
    let ok = Text.AccessibilitySetValue(root, t, v)
    if ok { r.Invalidate(t, false) }
    return ok
  }

  internal func AccessibilitySetSelection(r Resolver, t Node, s int32, len int32, caret int32) bool {
    let ok = Text.AccessibilitySetSelection(t, s, len, caret)
    if ok { r.Invalidate(t, false) }
    return ok
  }

  internal func QueueKeyPress(k Key, m KeyModifiers, platformCode int32 = 0,
    repeat bool = false, suppressAutoRepeat bool = false) ->
    keyboard.QueueKeyPress(k, m, platformCode, repeat, suppressAutoRepeat)
  internal func QueueKeyRelease(k Key, m KeyModifiers = default(KeyModifiers), platformCode int32 = 0) ->
    keyboard.QueueKeyRelease(k, m, platformCode)
  internal func QueueText(v string) -> keyboard.QueueText(v, Focus.Generation)
  internal func QueueComposition(v string, s int32, l int32) ->
    keyboard.QueueComposition(v, s, l, Focus.Generation)
  internal func QueueCompositionCandidates(c IReadOnlyList[string], sel int32, h bool) ->
    keyboard.QueueCompositionCandidates(c, sel, h, Focus.Generation)
  internal func QueueCompositionCancel() -> keyboard.QueueCompositionCancel(Focus.Generation)

  internal func QueuePointerMove(x float32, y float32, m KeyModifiers = default(KeyModifiers)) ->
    Pointer.Enqueue(PointerEventKind.Move, 0, PointerDevice.Mouse, x, y, modifiers: m)
  internal func QueuePointerMove(id int64, dev PointerDevice, x float32, y float32,
    m KeyModifiers, p float32? = nil) ->
    Pointer.Enqueue(PointerEventKind.Move, id, dev, x, y, pressure: p ?? 0.0F, hasPressure: p != nil, modifiers: m)
  internal func QueuePointerPress(x float32, y float32, b PointerButton = PointerButton.Primary,
    m KeyModifiers = default(KeyModifiers)) ->
    Pointer.Enqueue(PointerEventKind.Press, 0, PointerDevice.Mouse, x, y, b, modifiers: m)
  internal func QueuePointerPress(id int64, dev PointerDevice, x float32, y float32,
    b PointerButton, m KeyModifiers, p float32? = nil) ->
    Pointer.Enqueue(PointerEventKind.Press, id, dev, x, y, b,
      pressure: p ?? 0.0F, hasPressure: p != nil, modifiers: m)
  internal func QueuePointerRelease(x float32, y float32, b PointerButton = PointerButton.Primary,
    m KeyModifiers = default(KeyModifiers)) ->
    Pointer.Enqueue(PointerEventKind.Release, 0, PointerDevice.Mouse, x, y, b, modifiers: m)
  internal func QueuePointerRelease(id int64, dev PointerDevice, x float32, y float32,
    b PointerButton, m KeyModifiers, p float32? = nil) ->
    Pointer.Enqueue(PointerEventKind.Release, id, dev, x, y, b,
      pressure: p ?? 0.0F, hasPressure: p != nil, modifiers: m)
  internal func QueuePointerWheel(x float32, y float32, dx float32, dy float32,
    m KeyModifiers = default(KeyModifiers), prec WheelPrecision = WheelPrecision.PlatformDefault) ->
    Pointer.QueueWheel(x, y, dx, dy, m, prec)
  internal func QueuePointerFrame(samples ReadOnlySpan[QueuedPointerEvent], scale float32) ->
    Queue.AddPointerFrame(samples, scale)
  internal func QueuePointerCancel(id int64, dev PointerDevice) -> Pointer.QueueCancel(id, dev)
  internal func HitInfo(root Node?, x float32, y float32) InputHitInfo -> Pointer.HitInfo(root, x, y)
  internal func ScrollbarAt(root Node, x float32, y float32) bool -> Pointer.ScrollbarAt(root, x, y)

  internal func Drain(root Node?, r Resolver, timeS float64, repeatStartTicks int64 = 0) bool {
    if !Queue.Begin() { return false }
    try { return drain(root, r, timeS, repeatStartTicks) }
    finally { Queue.Finish() }
  }

  private func drain(root Node?, r Resolver, timeS float64, repeatStartTicks int64) bool {
    let ingressGen = Focus.Generation
    var curRoot = root
    refreshScopes(root, r)
    var changed = keyboard.ClearStalePress(r)
    r.Flush()
    while Queue.Take(out var e) {
      let prevTs = PopupInputContext.Timestamp
      PopupInputContext.Timestamp = e.NativeTimestamp
      try {
        if e.IsFocusLost {
          loseFocus(curRoot, r)
          changed = true
          continue
        }
        if r.Owner?.NativeInputSuppressed == true { continue }
        if e.IsFocusGained {
          Focus.SetNativeFocus(true)
          changed = true
          continue
        }
        if !Focus.NativeFocusAllowed && !DiagnosticsInputActive {
          if !e.IsPointer { continue }
          let k = e.Pointer.Kind
          if k != PointerEventKind.Move && k != PointerEventKind.Wheel
            && k != PointerEventKind.HoverInvalidation {
            guard let o = r.Owner && !o.IsInputBlocked && !o.HasChildPopup
              && k == PointerEventKind.Press && o.IsFocused else { continue }
            Focus.SetNativeFocus(true)
            if !Focus.NativeFocusAllowed { continue }
          }
        }
        if let o = r.Owner && (!e.IsPointer || !Pointer.CanDeferVirtualization(e.Pointer)) {
          o.FlushDeferredVirtualization()
          curRoot = o.Tree
        }
        if !e.IsPointer && e.Keyboard.TextFocusGeneration >= ingressGen {
          e.Keyboard.TextFocusGeneration = Focus.Generation
        }
        if e.IsPointer && e.Pointer.Kind == PointerEventKind.Press
          && Portals.Dismiss(curRoot, PopupDismissReason.OutsideInteraction, e.Pointer.X, e.Pointer.Y) {
          changed = true
          continue
        }
        let dispatched = if let frame = e.PointerFrame {
          Pointer.DispatchFrame(frame, e.PointerFrameCount, curRoot, r, timeS, Text)
        } else if e.IsPointer { Pointer.Dispatch(e.Pointer, curRoot, r, timeS, Text) }
        else { keyboard.Dispatch(e.Keyboard, curRoot, r, Text, repeatStartTicks, Pointer) }
        if dispatched { changed = true }
      } finally {
        if let frame = e.PointerFrame { ArrayPool[QueuedPointerEvent].Shared.Return(frame) }
        PopupInputContext.Timestamp = prevTs
        if keyboard.ClearStalePress(r) { changed = true }
        r.Flush()
      }
    }
    return changed
  }

  internal func Step(root Node?, r Resolver, dt float64) bool -> Step(root, r, dt, Stopwatch.GetTimestamp())

  internal func Step(root Node?, r Resolver, dt float64, nowTicks int64) bool {
    if !Queue.Begin() { return false }
    var changed = false
    try {
      let nowS = float64(nowTicks) / float64(Stopwatch.Frequency)
      changed = Text.Step(dt)
      if keyboard.Step(dt, nowTicks, root, r, Text, Pointer) { changed = true }
      if Queue.HasPending && drain(root, r, nowS, nowTicks) {
        changed = true
      }
      if Pointer.StepGestures(root, r, nowS) { changed = true }
    } finally {
      try {
        if keyboard.ClearStalePress(r) { changed = true }
        r.Flush()
      } finally { Queue.Finish() }
    }
    return changed
  }

  internal func Reset(root Node?, r Resolver, preserveQueue bool = false, preserveNative bool = false) {
    let entered = Queue.Begin()
    try {
      ScrollState.StopMomentumTree(root)
      var err = inputSubTry(nil, () -> keyboard.Reset(r))
      err = inputSubTry(err, () -> Pointer.Reset(root, r, preserveNative))
      Pointer.ResetScrollbars(r)
      try {
        this.Text.PreservingPassiveSelection = preserveNative
        err = inputSubTry(err, () -> Focus.SetFocus(r, nil))
      } finally { this.Text.PreservingPassiveSelection = false }
      err = inputSubTry(err, () -> r.Flush())
      inputSubThrow(err)
    } finally {
      if !preserveQueue { Queue.Clear() }
      if entered { Queue.Finish() }
    }
  }
}

/// Provides owner-thread live pointer, modifier, keyboard, focus, and text-editing operations for one window.
/// Reactive getters subscribe in Build. PointerPosition and PointerButtons are non-reactive snapshots.
public class WindowInput {
  private let owner Window
  private let input InputCoordinator
  private let resolver Resolver

  internal init(owner Window, input InputCoordinator, resolver Resolver) {
    this.owner = owner
    this.input = input
    this.resolver = resolver
  }
  private func onUi[T any](op string, v T) T {
    owner.RequireUiThreadForInput(op)
    return v
  }
  private func trackPlat[T any](ref dep WindowDependency[T]?, v T) T {
    owner.PlatformInputHost.requireThread()
    return owner.TrackWindowValue(&dep, v)
  }

  /// Gets the last known pointer position in layout coordinates, or nil when no pointer position is active.
  /// Non-reactive: reading this property in Build does not subscribe the Cell to pointer motion.
  public prop PointerPosition Point? {
    get -> onUi("WindowInput.PointerPosition", input.Pointer.CurrentPointerPosition())
  }
  /// Gets the currently pressed pointer buttons as a non-reactive snapshot.
  /// Reading this property in Build does not subscribe the Cell to pointer button changes.
  public prop PointerButtons PointerButtons {
    get -> onUi("WindowInput.PointerButtons", input.Pointer.CurrentPointerButtons())
  }
  /// Gets the modifiers of the current input event, or the last known state outside dispatch.
  /// Reading this property in Build subscribes the owning Cell to modifier changes.
  public prop Modifiers KeyModifiers {
    get -> owner.TrackWindowValue(&owner.trackedModifiers, owner.CurrentModifiers)
  }
  /// Enables animated scrolling and touch momentum. The default is true.
  public prop SmoothScrolling bool {
    get -> owner.Follow(owner.SmoothScrollingInternal)
    set -> owner.SmoothScrollingInternal = value
  }
  /// Scales the platform wheel distance for this window. The default is 1.
  public prop WheelScrollScale float64 {
    get -> owner.Follow(owner.WheelScrollScaleInternal) set -> owner.WheelScrollScaleInternal = value
  }
  /// Sets the Euclidean distance in layout units a pressed mouse or pen pointer must move before a drag source starts a drag.
  /// Touch contacts start at 4 layout units. The default is 8.
  public prop DragStartDistance float64 {
    get -> owner.Follow(owner.DragStartDistanceInternal) set -> owner.DragStartDistanceInternal = value
  }
  /// Enables unmodified arrow-key spatial focus navigation across this window when not overridden by a subtree. The default is false.
  public prop DirectionalFocus bool {
    get -> onUi("WindowInput.DirectionalFocus", owner.Follow(input.Focus.DirectionalFocusEnabled))
    set {
      owner.RequireUiThreadForInput("WindowInput.DirectionalFocus")
      if input.Focus.DirectionalFocusEnabled == value { return }
      input.Focus.DirectionalFocusEnabled = value
      owner.SettingChanged()
    }
  }
  /// Reports whether the focused element accepts text editing.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop EditsText bool {
    get -> trackPlat(&owner.trackedEditsText, TargetEditsText(input.FocusedNode()))
  }
  /// Gets the effective selection and endpoint affinities, or nil without a text selection.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop Selection TextSelection? { get -> trackPlat(&owner.trackedSelection, input.EditorSelection()) }
  /// Gets the currently selected unmasked text, or an empty string without a selection.
  /// Reading this property in Build subscribes the owning Cell to changes.
  public prop SelectedText string { get -> trackPlat(&owner.trackedSelectedText, input.SelectedText()) }

  /// Occurs for each physical key press before focused-element routing.
  public event KeyPressed Action[Key, KeyModifiers] {
    add { owner.AddKeyPressed(value) }
    remove { owner.RemoveKeyPressed(value) }
  }
  /// Occurs before KeyPressed and focused-element routing, including in modal scopes.
  /// Return true to consume the key and stop later preview handlers.
  public event PreviewKeyPressed Func[Key, KeyModifiers, bool] {
    add { owner.AddPreviewKeyPressed(value) }
    remove { owner.RemovePreviewKeyPressed(value) }
  }

  private func exec(action () -> bool) bool {
    owner.PlatformInputHost.requireThread()
    if owner.IsInputBlocked { return false }
    try { return action() } finally { owner.PlatformInputHost.finish() }
  }

  /// Selects effective UTF-16 offsets, expanding ranges to whole grapheme clusters. A selection ends with the text.
  /// Selection direction and composing ranges remain independent.
  public func SetSelection(start int32, end int32) bool ->
    exec(() -> input.SetEditorSelection(owner.Tree, start, end))
  /// Selects effective UTF-16 positions while preserving endpoint affinities.
  /// Grapheme normalization and composition use the same rules as the offset-only overload.
  public func SetSelection(selection TextSelection) bool ->
    exec(() -> input.SetEditorSelection(owner.Tree, selection))
  /// Executes shared navigation, editing, clipboard, submit, or entry CancelEdit behavior.
  /// Paste without Text reads the clipboard. Supplied paste text retains interception and undo grouping.
  public func Execute(command TextCommand) bool ->
    exec(() -> input.ExecuteEditorCommand(owner.Tree, resolver, command))
  /// Moves focus in retained tree order, independent of editor indentation.
  /// @param forward True to move to the next focusable element; false to move to the previous one.
  public func MoveFocus(forward bool = true) bool ->
    exec(() -> input.MoveEditorFocus(owner.Tree, resolver, forward))
  /// Moves focus to the nearest eligible element in the given cardinal direction within the active focus scope.
  /// Respects explicit FocusNavigation neighbor overrides and scrolls the target into view.
  /// @param direction The cardinal direction to search.
  /// @returns True when focus moved to a new element.
  public func MoveFocus(direction FocusDirection) bool ->
    exec(() -> input.MoveEditorFocus(owner.Tree, resolver, direction))
  /// Clears focus and cancels transient composition.
  public func ClearFocus() {
    owner.PlatformInputHost.requireThread()
    try { input.ClearEditorFocus(resolver) } finally { owner.PlatformInputHost.finish() }
  }

  shared {
    internal func TargetEditsText(target Node?) bool ->
      target != nil && canReceiveInput(target)
        && (inputSubIsTextKind(target) ? !target.EditorReadOnly : TextInputCallbacks.TextInput(target) != nil)
  }
}

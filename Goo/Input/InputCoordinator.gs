package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Runtime.ExceptionServices

internal partial class InputCoordinator {
  private let focus FocusManager
  private let queue InputEventQueue
  private let keyboard KeyboardInput
  private let pointer PointerInput
  private let text TextInput
  private var attachedHost WindowHost?
  private var scopes FocusScopeStack?
  internal let ContainerFocusNodes HashSet[Node] = HashSet[Node]()
  private var disposed bool
  internal var DiagnosticsInputActive bool
  internal prop IsDispatching bool{ get -> queue.IsDispatching }

  internal init(owner Window? = nil) {
    focus = FocusManager()
    queue = InputEventQueue(owner)
    keyboard = KeyboardInput(focus, queue)
    text = TextInput(focus)
    pointer = PointerInput(focus, queue, text)
  }

  internal func RetainsInteraction(root Node) bool ->
    focus.RetainsInteraction(root) || scopes?.RetainsInteraction(root) == true
      || keyboard.RetainsInteraction(root) || pointer.RetainsInteraction(root)
      || text.RetainsInteraction(root)

  internal func SetDiagnostics(
    pointerHook((Node?, PointerEventKind, float32, float32, PointerButton) -> bool)?,
    keyboardHook((Key, KeyModifiers) -> bool)?) {
      pointer.SetDiagnosticsHook(pointerHook)
      keyboard.SetDiagnosticsHook(keyboardHook)
    }

  internal func SetWheelScrollScale(value float32) { pointer.WheelScrollScale = value }

  internal func SetDragStartDistance(value float32) { pointer.DragStartDistance = value }

  internal func SetUiScale(value float32) {
    pointer.UiScale = value
    text.UiScale = value
  }

  internal func ChangeUiScale(root Node?, resolver Resolver, value float32) {
    pointer.ChangeUiScale(root, resolver, value)
    text.UiScale = value
  }

  internal func SyncControlledEntry(n Node, value string) bool -> text.SyncControlledEntry(n, value)

  internal func RefreshFocusProjection(resolver Resolver) bool -> focus.RefreshProjection(resolver)

  internal func Attach(host WindowHost) {
    if disposed { throw ObjectDisposedException("InputCoordinator") }
    if attachedHost == host {
      return
    }
    if attachedHost != nil {
      throw InvalidOperationException("Input is already attached to another host")
    }
    attachedHost = host
    text.Attach(host)
    pointer.Bind(host)
    keyboard.Bind(host)
    host.TextEntered += (value string) -> {
      QueueText(value)
    }
    host.TextEditing += (value string, selectionStart int32, selectionLength int32) -> {
      QueueComposition(value, selectionStart, selectionLength)
    }
    host.TextEditingCandidates += (candidates IReadOnlyList[string], selected int32,
      horizontal bool) -> {
        QueueCompositionCandidates(candidates, selected, horizontal)
      }
    host.TextCompositionCanceled += () -> {
      QueueCompositionCancel()
    }
  }

  internal func AfterTreeUpdated(root Node?, resolver Resolver, rebuilt bool) {
    if let tree = root, let owner = resolver.Owner {
      if let overlay = Portals.Overlay(tree) {
        for portal in overlay.Children {
          guard let state = Portals.State(portal) else { continue }
          if state.Scope?.IsActive != true { state.Scope = nil }
          if let options = state.Options {
            if state.Scope == nil && Portals.Presented(portal, true) && portal.Focusable {
              state.Scope = BeginFocusScope(owner, tree, portal, options)
            }
          } else {
            state.Scope?.Dispose()
            state.Scope = nil
          }
        }
      }
      ContainerFocusScopes.Sync(owner, ContainerFocusNodes, tree, (w, t, n, opts) -> BeginFocusScope(w, t, n, opts))
    }
    refreshScopes(root, resolver)
    if !rebuilt {
      return
    }
    try {
      focus.AfterTreeUpdated(root, resolver)
      text.PruneSelectable(root)
      text.RefreshFocus()
      keyboard.AfterTreeUpdated(resolver)
      pointer.AfterTreeUpdated(root, resolver)
    } finally {
      resolver.Flush()
    }
  }

  internal func NextTickDeadlineSeconds(elapsed float64 = 0.0) float64 ->
    Math.Min(Math.Min(text.BlinkDeadlineSeconds() - elapsed, keyboard.RepeatDeadlineSeconds(elapsed)),
      pointer.GestureDeadlineSeconds() - float64(System.Diagnostics.Stopwatch.GetTimestamp())
        / float64(System.Diagnostics.Stopwatch.Frequency))

  internal func RefreshHover(root Node?, resolver Resolver) bool {
    try {
      return pointer.RefreshHover(root, resolver)
    } finally {
      resolver.Flush()
    }
  }

  internal func RefreshTextPlacement() {
    if let current = focus.FocusedNode() { text.RefreshInputArea(current) }
  }

  internal func CurrentCursor() Cursor -> pointer.CurrentCursor()
  internal func CurrentPointerPosition() Point? -> pointer.CurrentPointerPosition()
  internal func CurrentPointerButtons() PointerButtons -> pointer.CurrentPointerButtons()
  internal func ConsumeScrollRectsDirty() bool -> pointer.ConsumeScrollRectsDirty()

  internal func FocusLost(root Node?, resolver Resolver) {
    if queue.IsDispatching || queue.HasPending {
      queue.AddFocusLost()
      return
    }
    loseFocus(root, resolver)
  }

  private func loseFocus(root Node?, resolver Resolver) {
    resolver.Owner?.SetInputModifiers(KeyModifiers.None)
    var failure Exception?
    try { focus.SetNativeFocus(false) }
    catch (error Exception) { failure = error }
    try {
      Reset(root, resolver, true, true)
    } catch (error Exception) {
      failure ??= error
    } finally {
      try { focus.SetNativeFocus(false) }
      catch (error Exception) { failure ??= error }
    }
    if let error = failure { ExceptionDispatchInfo.Capture(error).Throw() }
  }

  internal func FocusGained() {
    if queue.IsDispatching || queue.HasPending { queue.AddFocusGained() }
    else { focus.SetNativeFocus(true) }
  }

  internal func FocusElement(resolver Resolver, target Node) bool {
    if !focus.CanFocus(target) {
      return false
    }
    focus.SetFocus(resolver, target)
    return focus.FocusedNode() == target
  }

  internal func CancelDrag(root Node?, resolver Resolver) bool {
    try { return pointer.CancelDrag(root) }
    finally { resolver.Flush() }
  }

  internal func CancelGestures(root Node?, resolver Resolver, target Node) bool {
    try { return pointer.CancelGestures(root, target) }
    finally { resolver.Flush() }
  }

  internal func BeginDrag(root Node?, resolver Resolver, source Node, modifiers KeyModifiers) bool {
    try { return pointer.BeginDrag(root, source, modifiers) }
    finally { resolver.Flush() }
  }

  internal func UpdateDrag(root Node?, resolver Resolver, target Node, modifiers KeyModifiers) bool {
    try { return pointer.UpdateDrag(root, target, modifiers) }
    finally { resolver.Flush() }
  }

  internal func DropDrag(root Node?, resolver Resolver) bool {
    try { return pointer.DropDrag(root) }
    finally { resolver.Flush() }
  }

  internal func BeginPress(resolver Resolver, target Node) bool -> keyboard.BeginPress(resolver, target)

  internal func EndPress(root Node?, resolver Resolver, target Node, activate bool) bool ->
    keyboard.EndPress(root, resolver, target, activate)

  internal func BeginFocusScope(owner Window, root Node, scopeRoot Node, options FocusScopeOptions) FocusScope {
    if disposed {
      throw ObjectDisposedException("InputCoordinator")
    }
    let current = scopes ?? FocusScopeStack(owner)
    scopes = current
    return current.Add(root, scopeRoot, focus.FocusedNode(), options)
  }

  private func refreshScopes(root Node?, resolver Resolver) {
    if let current = scopes {
      current.Refresh(root, resolver, focus)
      if current.IsEmpty {
        scopes = nil
      }
    }
  }

  internal func FocusedNode() Node ? -> focus.FocusedNode()

  internal func HasCustomTextInput() bool {
    guard let n = focus.FocusedNode() else { return false }
    return TextInputCallbacks.HasNodeCallbacks(n)
  }

  internal func EditorSnapshot() FocusedEditorSnapshot ? -> text.EditorSnapshot()

  internal func EditorSelection() TextSelection? -> text.EditorSelection()

  internal func SelectedText() string -> text.SelectedText()

  internal func CommitEditorText(root Node?, value string) bool -> text.CommitPlatformText(root, value)

  internal func ClearEditorFocus(resolver Resolver) {
    text.ClearPassiveSelection()
    focus.SetFocus(resolver, nil)
  }

  internal func MoveEditorFocus(root Node?, resolver Resolver, forward bool) bool ->
  focus.MoveFocus(root, resolver, forward)

  internal func SetEditorSelection(root Node?, start int32, end int32) bool ->
  text.SetEditorSelection(root, start, end)

  internal func SetEditorSelection(root Node?, selection TextSelection) bool ->
    text.SetEditorSelection(root, selection.Anchor.Offset, selection.Active.Offset, selection)

  internal func SetEditorComposition(root Node?, value string, start int32, length int32) bool ->
  text.HandleComposition(root, value, start, length)

  internal func SetEditorCompositionRange(root Node?, start int32, end int32) bool ->
  text.SetEditorCompositionRange(root, start, end)

  internal func FinishEditorComposition(root Node?) bool -> text.FinishComposition(root)

  internal func CancelEditorComposition(root Node?) bool -> text.HandleCompositionCancel(root)

  internal func DeleteEditorSurroundingText(root Node?, before int32, after int32) bool ->
  text.DeleteSurroundingText(root, before, after)

  internal func ExecuteEditorCommand(root Node?, resolver Resolver, command TextCommand) bool ->
  text.ExecuteEditorCommand(root, resolver, command)

  internal func BlurElement(resolver Resolver, target Node) bool {
    if target.Retired || focus.FocusedNode() != target {
      return false
    }
    focus.SetFocus(resolver, nil)
    return true
  }

  internal func Dispose() {
    if disposed {
      return
    }
    disposed = true
    scopes?.Dispose()
    scopes = nil
    focus.Dispose()
    text.Dispose()
  }

  internal func SetClipboardFallback(value string) {
    text.SetClipboardFallback(value)
  }

  internal func AccessibilitySetValue(root Node?, resolver Resolver, target Node, value string) bool {
    let result = text.AccessibilitySetValue(root, target, value)
    if result { resolver.Invalidate(target, false) }
    return result
  }

  internal func AccessibilitySetSelection(resolver Resolver, target Node, start int32,
    length int32, caret int32) bool{
      let result = text.AccessibilitySetSelection(target, start, length, caret)
      if result { resolver.Invalidate(target, false) }
      return result
    }

  internal func QueueKeyPress(key Key, modifiers KeyModifiers) {
    keyboard.QueueKeyPress(key, modifiers)
  }

  internal func QueueKeyRelease(key Key, modifiers KeyModifiers = default(KeyModifiers)) {
    keyboard.QueueKeyRelease(key, modifiers)
  }

  internal func QueueText(value string) {
    keyboard.QueueText(value, focus.Generation)
  }

  internal func QueueComposition(value string, selectionStart int32, selectionLength int32) {
    keyboard.QueueComposition(value, selectionStart, selectionLength, focus.Generation)
  }

  internal func QueueCompositionCandidates(candidates IReadOnlyList[string], selected int32,
    horizontal bool) {
      keyboard.QueueCompositionCandidates(candidates, selected, horizontal, focus.Generation)
    }

  internal func QueueCompositionCancel() -> keyboard.QueueCompositionCancel(focus.Generation)
  internal func QueuePointerMove(x float32, y float32) -> pointer.QueueMove(x, y)
  internal func QueuePointerPress(x float32, y float32) -> pointer.QueuePress(x, y)
  internal func QueuePointerPress(x float32, y float32, button PointerButton, modifiers KeyModifiers) -> pointer.QueuePress(x, y, button, modifiers)
  internal func QueuePointerRelease(x float32, y float32) -> pointer.QueueRelease(x, y)
  internal func QueuePointerRelease(x float32, y float32, button PointerButton, modifiers KeyModifiers) -> pointer.QueueRelease(x, y, button, modifiers)
  internal func QueuePointerWheel(x float32, y float32, dx float32, dy float32) -> pointer.QueueWheel(x, y, dx, dy)
  internal func QueuePointerWheel(x float32, y float32, dx float32, dy float32, modifiers KeyModifiers,
    precision WheelPrecision = WheelPrecision.PlatformDefault) -> pointer.QueueWheel(x, y, dx, dy, modifiers, precision)
  internal func QueuePointerMove(x float32, y float32, modifiers KeyModifiers) -> pointer.QueueMove(x, y, modifiers)
  internal func QueuePointerMove(pointerId int64, device PointerDevice, x float32, y float32, modifiers KeyModifiers) -> pointer.QueueMove(pointerId, device, x, y, modifiers)
  internal func QueuePointerMove(pointerId int64, device PointerDevice, x float32, y float32, modifiers KeyModifiers, pressure float32) -> pointer.QueueMove(pointerId, device, x, y, modifiers, pressure)
  internal func QueuePointerFrame(samples ReadOnlySpan[QueuedPointerEvent], scale float32) -> queue.AddPointerFrame(samples, scale)
  internal func QueuePointerEvent(e QueuedPointerEvent) -> queue.Add(e)
  internal func QueuePointerPress(pointerId int64, device PointerDevice, x float32, y float32, button PointerButton, modifiers KeyModifiers) -> pointer.QueuePress(pointerId, device, x, y, button, modifiers)
  internal func QueuePointerPress(pointerId int64, device PointerDevice, x float32, y float32, button PointerButton, modifiers KeyModifiers, pressure float32) -> pointer.QueuePress(pointerId, device, x, y, button, modifiers, pressure)
  internal func QueuePointerRelease(pointerId int64, device PointerDevice, x float32, y float32, button PointerButton, modifiers KeyModifiers) -> pointer.QueueRelease(pointerId, device, x, y, button, modifiers)
  internal func QueuePointerRelease(pointerId int64, device PointerDevice, x float32, y float32, button PointerButton, modifiers KeyModifiers, pressure float32) -> pointer.QueueRelease(pointerId, device, x, y, button, modifiers, pressure)
  internal func QueuePointerCancel(pointerId int64, device PointerDevice) -> pointer.QueueCancel(pointerId, device)
  internal func HitInfo(root Node?, x float32, y float32) InputHitInfo -> pointer.HitInfo(root, x, y)
  internal func ScrollbarAt(root Node, x float32, y float32) bool -> pointer.ScrollbarAt(root, x, y)
}

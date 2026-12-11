package Goo.Embedding

import Goo
import System
import System.Diagnostics

/// Routes platform events and composition through the window's existing input system.
/// Call on the window owner thread. Use Window.Post to dispatch from another thread.
public class PlatformInput {
  private let owner Window
  private let input InputCoordinator
  private let resolver Resolver

  internal init(owner Window, input InputCoordinator, resolver Resolver) {
    this.owner = owner
    this.input = input
    this.resolver = resolver
  }

  /// Moves a platform pointer in native logical window coordinates.
  public func PointerMove(pointerId int64, device PointerDevice, x float64, y float64,
    modifiers KeyModifiers, pressure float32) {
      requireInput()
      input.QueuePointerMove(pointerId, device, float32(x / owner.UiScale), float32(y / owner.UiScale), modifiers, pressure)
      drain()
    }

  /// Presses a platform pointer in native logical window coordinates.
  public func PointerPress(pointerId int64, device PointerDevice, x float64, y float64,
    button PointerButton, modifiers KeyModifiers, pressure float32) {
      requireInput()
      input.QueuePointerPress(pointerId, device, float32(x / owner.UiScale), float32(y / owner.UiScale), button, modifiers, pressure)
      drain()
    }

  /// Releases a platform pointer in native logical window coordinates.
  public func PointerRelease(pointerId int64, device PointerDevice, x float64, y float64,
    button PointerButton, modifiers KeyModifiers, pressure float32) {
      requireInput()
      input.QueuePointerRelease(pointerId, device, float32(x / owner.UiScale), float32(y / owner.UiScale), button, modifiers, pressure)
      drain()
    }

  internal func PointerMotionFrame(samples ReadOnlySpan[QueuedPointerEvent]) {
    requireInput()
    input.QueuePointerFrame(samples, float32(owner.UiScale))
    drain()
  }

  /// Cancels one pointer, releasing capture without generating a click.
  public func PointerCancel(pointerId int64, device PointerDevice) {
    requireThread()
    input.QueuePointerCancel(pointerId, device)
    drain()
  }

  /// Starts an in-app drag from a mounted source, using its center as the event position.
  /// Uses the source's DragSource callback without pressing or capturing a pointer.
  public func BeginDrag(source ElementHandle, modifiers KeyModifiers = default(KeyModifiers)) bool {
    requireInput()
    if source == nil { throw ArgumentNullException("source") }
    guard let target = source.AttachedNodeFor(owner) else { return false }
    try { return input.BeginDrag(owner.Tree, resolver, target, modifiers) }
    finally { finish() }
  }

  /// Targets a drag started with BeginDrag at an element's center, negotiating with its ancestors.
  /// Calls from the same drag's negotiation or terminal callback return false.
  /// @returns True when a drop target accepts the drag.
  public func UpdateDrag(target ElementHandle, modifiers KeyModifiers = default(KeyModifiers)) bool {
    requireInput()
    if target == nil { throw ArgumentNullException("target") }
    guard let node = target.AttachedNodeFor(owner) else { return false }
    try { return input.UpdateDrag(owner.Tree, resolver, node, modifiers) }
    finally { finish() }
  }

  /// Completes the active drag through its negotiated target and terminal source callback.
  /// Calls from the same drag's negotiation or terminal callback return false.
  /// @returns True when a drop was delivered, or false when no target accepted it.
  public func DropDrag() bool {
    requireInput()
    try { return input.DropDrag(owner.Tree, resolver) }
    finally { finish() }
  }

  /// Cancels the current in-app drag and releases any pointer capture.
  /// @returns True when an active drag was canceled.
  public func CancelDrag() bool {
    requireThread()
    try { return input.CancelDrag(owner.Tree, resolver) }
    finally { finish() }
  }

  /// Dispatches wheel deltas at a native logical window position.
  public func PointerWheel(x float64, y float64, deltaX float64, deltaY float64,
    modifiers KeyModifiers) {
      requireInput(false)
      input.QueuePointerWheel(float32(x / owner.UiScale), float32(y / owner.UiScale), float32(deltaX), float32(deltaY), modifiers)
      drain(false)
    }

  internal func PointerWheel(x float64, y float64, deltaX float64, deltaY float64,
    modifiers KeyModifiers, precision WheelPrecision) {
      requireInput(false)
      input.QueuePointerWheel(float32(x / owner.UiScale), float32(y / owner.UiScale),
        float32(deltaX), float32(deltaY), modifiers, precision)
      drain(false)
    }

  internal func PointerHoverInvalidated() {
    requireThread(false)
    input.QueuePointerEvent(QueuedPointerEvent{ Kind: PointerEventKind.HoverInvalidation })
    drain()
  }

  internal func QueueTextInput(value string) {
    requireInput()
    if value.Length == 0 { return }
    input.QueueText(value)
    drain()
  }

  internal func QueueTextComposition(value string, selectionStart int32, selectionLength int32) {
    requireInput()
    if value.Length == 0 {
      input.QueueCompositionCancel()
    } else {
      input.QueueComposition(value, selectionStart, selectionLength)
    }
    drain()
  }

  internal func QueueTextCompositionCancel() {
    requireThread()
    input.QueueCompositionCancel()
    drain()
  }

  /// Dispatches a physical key press through the existing keyboard routing.
  public func KeyPress(key Key, modifiers KeyModifiers) {
    requireInput()
    input.QueueKeyPress(key, modifiers)
    drain()
  }

  /// Releases a physical key and stops its repeat state.
  public func KeyRelease(key Key) {
    KeyRelease(key, KeyModifiers{})
  }

  /// Releases a physical key with the modifiers still held after the release.
  public func KeyRelease(key Key, modifiers KeyModifiers) {
    requireThread()
    input.QueueKeyRelease(key, modifiers)
    drain()
  }

  /// Clears editor focus, composition, pressed keys, and pointer capture.
  public func FocusLost() {
    requireThread()
    try { input.FocusLost(owner.Tree, resolver) }
    finally { drain() }
  }

  /// Replaces editor selection or preedit, or delivers text to a focused generic text client.
  public func CommitText(value string) bool {
    requireInput()
    if value == nil { throw ArgumentNullException("value") }
    try { return input.CommitEditorText(owner.Tree, value) }
    finally { finish() }
  }

  /// Updates preedit and its selected UTF-16 segment without committing the value.
  public func SetComposition(value string, selectionStart int32, selectionLength int32) bool {
    requireInput()
    if value == nil { throw ArgumentNullException("value") }
    try { return input.SetEditorComposition(owner.Tree, value, selectionStart, selectionLength) }
    finally { finish() }
  }

  /// Marks an existing effective UTF-16 range as composing text.
  public func SetCompositionRange(start int32, end int32) bool {
    requireInput()
    try { return input.SetEditorCompositionRange(owner.Tree, start, end) }
    finally { finish() }
  }

  /// Commits the existing preedit without changing its text.
  public func FinishComposition() bool {
    requireInput()
    try { return input.FinishEditorComposition(owner.Tree) }
    finally { finish() }
  }

  /// Discards preedit and restores the committed value and selection.
  public func CancelComposition() bool {
    requireThread()
    try { return input.CancelEditorComposition(owner.Tree) }
    finally { finish() }
  }

  /// Deletes UTF-16 lengths outside the union of selection and composition, retaining both.
  /// Deletion expands to whole grapheme clusters without committing preedit.
  public func DeleteSurroundingText(beforeLength int32, afterLength int32) bool {
    requireInput()
    try { return input.DeleteEditorSurroundingText(owner.Tree, beforeLength, afterLength) }
    finally { finish() }
  }

  internal func Refresh() { owner.Focus.Refresh() }

  internal func StepAt(dt float64, nowTicks int64) -> input.Step(owner.Tree, resolver, dt, nowTicks)

  internal func PointerPinch(kind PointerEventKind, x float32, y float32, scale float32) {
    requireInput()
    input.QueuePointerEvent(QueuedPointerEvent{
      Kind: kind, X: x / float32(owner.UiScale), Y: y / float32(owner.UiScale), PinchScale: scale
    })
    drain()
  }

  internal func requireThread(flush bool = true) {
    owner.RequireElementHandleThread("Window.PlatformInput")
    if flush { owner.FlushDeferredVirtualization() }
  }

  internal func requireInput(flush bool = true) {
    requireThread(flush)
    if owner.IsInputBlocked { throw InvalidOperationException("Window input is blocked by its modal child") }
  }

  private func drain(invalidate bool = true) {
    var changed = invalidate
    try {
      let nowTicks = Stopwatch.GetTimestamp()
      changed = input.Drain(owner.Tree, resolver, float64(nowTicks) / float64(Stopwatch.Frequency),
        owner.PlatformKeyPressedCallbacks, owner.IsOpen ? nowTicks : 0) || changed
    } finally { finish(changed) }
  }

  internal func finish(invalidate bool = true) {
    if input.IsDispatching { return }
    resolver.Flush()
    if invalidate { owner.InvalidatePlatformInput() }
    Refresh()
  }
}

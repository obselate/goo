package Goo

import System

/// Describes a keyboard callback.
public struct KeyEvent {
  /// Gets the physical key.
  public prop Key Key{ get; init; }
  /// Gets the modifier keys held for this event.
  public prop Modifiers KeyModifiers{ get; init; }
  /// Reports whether this key down came from Goo key repeat.
  public prop Repeat bool{ get; init; }
  /// Reports whether platform text composition is active.
  public prop IsComposing bool{ get; init; }
  /// Reports whether the focused target accepts text editing at dispatch.
  public prop TargetEditsText bool { get -> targetEditsText }
  internal var targetEditsText bool
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64{ get; init; }

  /// Stops this event before the next ancestor callback and binding without preventing local bindings.
  public func StopPropagation() {
    if let control = Control { control.Stop(Generation) }
  }

  /// Prevents assigned key bindings and direct committed text without stopping ancestor callbacks.
  /// Key down callbacks still repeat while the key is held.
  public func PreventDefault() {
    if let control = Control { control.Prevent(Generation) }
  }
}

/// Describes a non-cancelable focus lifecycle callback.
public struct FocusEvent {
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64{ get; init; }

  /// Stops this lifecycle event before the next ancestor callback. Focus has already changed.
  public func StopPropagation() {
    if let control = Control { control.Stop(Generation) }
  }
}

internal class InputCallbackSet {
  internal var Bindings ([]KeyBinding)?
  internal var FocusTarget ElementHandle?
  internal var OnKeyDown((KeyEvent) -> void)?
  internal var OnKeyUp((KeyEvent) -> void)?
  internal var OnFocus((FocusEvent) -> void)?
  internal var OnBlur((FocusEvent) -> void)?
  internal var OnPointerEnter((PointerEvent) -> void)?
  internal var OnPointerLeave((PointerEvent) -> void)?
  internal var TextInput TextInputCallbackSet?
  internal var DragDrop DragDropBinding?
  internal var Gestures GestureBinding?

  internal func Empty() bool -> OnKeyDown == nil && OnKeyUp == nil && OnFocus == nil && OnBlur == nil
    && OnPointerEnter == nil && OnPointerLeave == nil && Bindings == nil && FocusTarget == nil
    && TextInput == nil && DragDrop == nil && Gestures == nil
}

// Sparse callback state keeps ordinary declarations and retained nodes unchanged.
internal class InputCallbacks {
  shared {
    internal func Remove(node Node) { node.InputCallbacksState = nil }

    internal func EnsureNodeCallbacks(node Node) InputCallbackSet {
      if let existing = node.InputCallbacksState { return existing }
      let created = InputCallbackSet()
      node.InputCallbacksState = created
      return created
    }

    internal func PruneNodeCallbacks(node Node, set InputCallbackSet) {
      if set.Empty() { node.InputCallbacksState = nil }
    }

    internal func BlobFocusTarget(blob Blob) ElementHandle? -> blob.inputCallbacks?.FocusTarget

    internal func SetBlobFocusTarget(blob Blob, target ElementHandle?) {
      guard let callbacks = blobCallbacks(blob, target != nil) else { return }
      callbacks.FocusTarget = target
      finishBlob(blob, callbacks)
    }

    internal func FocusTarget(node Node) ElementHandle? -> nodeCallbacks(node)?.FocusTarget

    internal func SetFocusTarget(node Node, target ElementHandle?) bool {
      if FocusTarget(node) == target { return false }
      var callbacks = node.InputCallbacksState
      if callbacks == nil {
        callbacks = InputCallbackSet()
        node.InputCallbacksState = callbacks
      }
      callbacks.FocusTarget = target
      if callbacks.Empty() { node.InputCallbacksState = nil }
      InputMetadata.Refresh(node)
      return true
    }
    internal func SetBlobBindings(blob Blob, value ([]KeyBinding)?) {
      let callbacks = blobCallbacks(blob, value != nil && value.Length > 0)
      if callbacks == nil { return }
      callbacks.Bindings = if let bindings = value {
        bindings.Length == 0 ? nil : copyBindings(bindings)
      } else { nil }
      finishBlob(blob, callbacks)
    }

    internal func BlobBindings(blob Blob) ([]KeyBinding)? {
      guard let bindings = blob.inputCallbacks?.Bindings else { return nil }
      return copyBindings(bindings)
    }

    private func copyBindings(values []KeyBinding) []KeyBinding {
      let result = [values.Length]KeyBinding
      Array.Copy(values, result, values.Length)
      return result
    }

    internal func Bindings(node Node) ([]KeyBinding)? -> nodeCallbacks(node)?.Bindings

    internal func SetBlobKeyDown(blob Blob, value((KeyEvent) -> void)?) bool {
      let callbacks = blobCallbacks(blob, value != nil)
      if callbacks == nil { return false }
      callbacks.OnKeyDown = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobKeyDown(blob Blob)((KeyEvent) -> void) ? -> blob.inputCallbacks?.OnKeyDown

    internal func SetBlobKeyUp(blob Blob, value((KeyEvent) -> void)?) bool {
      let callbacks = blobCallbacks(blob, value != nil)
      if callbacks == nil { return false }
      callbacks.OnKeyUp = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobKeyUp(blob Blob)((KeyEvent) -> void) ? -> blob.inputCallbacks?.OnKeyUp

    internal func SetBlobFocus(blob Blob, value((FocusEvent) -> void)?) bool {
      let callbacks = blobCallbacks(blob, value != nil)
      if callbacks == nil { return false }
      callbacks.OnFocus = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobFocus(blob Blob)((FocusEvent) -> void) ? -> blob.inputCallbacks?.OnFocus

    internal func SetBlobBlur(blob Blob, value((FocusEvent) -> void)?) bool {
      let callbacks = blobCallbacks(blob, value != nil)
      if callbacks == nil { return false }
      callbacks.OnBlur = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobBlur(blob Blob)((FocusEvent) -> void) ? -> blob.inputCallbacks?.OnBlur

    internal func SetBlobPointerEnter(blob Blob, value((PointerEvent) -> void)?) bool {
      let callbacks = blobCallbacks(blob, value != nil)
      if callbacks == nil { return false }
      callbacks.OnPointerEnter = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobPointerEnter(blob Blob)((PointerEvent) -> void) ? -> blob.inputCallbacks?.OnPointerEnter

    internal func SetBlobPointerLeave(blob Blob, value((PointerEvent) -> void)?) bool {
      let callbacks = blobCallbacks(blob, value != nil)
      if callbacks == nil { return false }
      callbacks.OnPointerLeave = value
      return finishBlob(blob, callbacks)
    }

    internal func BlobPointerLeave(blob Blob)((PointerEvent) -> void) ? -> blob.inputCallbacks?.OnPointerLeave

    internal func Sync(node Node, blob Blob) bool {
      let source = blob.inputCallbacks
      var destination = node.InputCallbacksState
      if source == nil && destination == nil { return false }
      let sourcePresence = presence(source)
      let destinationPresence = presence(destination)
      let targetChanged = source?.FocusTarget != destination?.FocusTarget
      if source == nil {
        if let existing = destination {
          existing.OnKeyDown = nil
          existing.FocusTarget = nil
          existing.Bindings = nil
          existing.OnKeyUp = nil
          existing.OnFocus = nil
          existing.OnBlur = nil
          existing.OnPointerEnter = nil
          existing.OnPointerLeave = nil
          PruneNodeCallbacks(node, existing)
        }
        return sourcePresence != destinationPresence || targetChanged
      }
      if destination == nil {
        destination = InputCallbackSet()
        node.InputCallbacksState = destination
      }
      destination.OnKeyDown = source.OnKeyDown
      destination.FocusTarget = source.FocusTarget
      destination.Bindings = source.Bindings
      destination.OnKeyUp = source.OnKeyUp
      destination.OnFocus = source.OnFocus
      destination.OnBlur = source.OnBlur
      destination.OnPointerEnter = source.OnPointerEnter
      destination.OnPointerLeave = source.OnPointerLeave
      return sourcePresence != destinationPresence || targetChanged
    }

    internal func KeyDown(node Node)((KeyEvent) -> void) ? -> nodeCallbacks(node)?.OnKeyDown

    internal func KeyUp(node Node)((KeyEvent) -> void) ? -> nodeCallbacks(node)?.OnKeyUp

    internal func Focus(node Node)((FocusEvent) -> void) ? -> nodeCallbacks(node)?.OnFocus

    internal func Blur(node Node)((FocusEvent) -> void) ? -> nodeCallbacks(node)?.OnBlur

    internal func PointerEnter(node Node)((PointerEvent) -> void) ? -> nodeCallbacks(node)?.OnPointerEnter

    internal func PointerLeave(node Node)((PointerEvent) -> void) ? -> nodeCallbacks(node)?.OnPointerLeave

    private func blobCallbacks(blob Blob, create bool) InputCallbackSet? {
      if let value = blob.inputCallbacks {
        return value
      }
      if !create { return nil }
      let created = InputCallbackSet()
      blob.inputCallbacks = created
      return created
    }

    internal func HasBlobCallbacks(blob Blob) bool -> blob.inputCallbacks != nil && !blob.inputCallbacks!!.Empty()

    internal func HasNodeCallbacks(node Node) bool -> node.InputCallbacksState != nil && !node.InputCallbacksState!!.Empty()

    private func finishBlob(blob Blob, callbacks InputCallbackSet) bool {
      if callbacks.Empty() {
        blob.inputCallbacks = nil
        return false
      }
      return true
    }

    private func nodeCallbacks(node Node) InputCallbackSet? -> node.InputCallbacksState

    private func presence(value InputCallbackSet?) int32 {
      if value == nil { return 0 }
      var result int32
      if value.OnKeyDown != nil { result = result | 1 }
      if value.OnKeyUp != nil { result = result | 2 }
      if value.OnFocus != nil { result = result | 4 }
      if value.OnBlur != nil { result = result | 8 }
      if value.OnPointerEnter != nil { result = result | 16 }
      if value.OnPointerLeave != nil { result = result | 32 }
      if value.Bindings != nil { result = result | 64 }
      return result
    }
  }
}

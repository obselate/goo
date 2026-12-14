package Goo

import Goo.Embedding
import System

/// Hosts per-window input state and platform input operations on the UI thread.
public partial class Window {
  private var platformInput PlatformInput?
  private var windowInput WindowInput?
  private var modifiers KeyModifiers
  private var wheelScrollScale float64 = 1.0F
  private var dragStartDistance float64 = 8.0F
  private var smoothScrolling bool = true

  /// Gets the owner-thread live pointer, modifier, keyboard, focus, and text-editing operations.
  public prop Input WindowInput {
    get {
      requireUiThread("Window.Input")
      if let existing = windowInput { return existing }
      let created = WindowInput(this, input, resolver)
      windowInput = created
      return created
    }
  }

  internal prop CurrentModifiers KeyModifiers { get -> modifiers }

  internal func RequireUiThreadForInput(operation string) { requireUiThread(operation) }

  internal func SetInputModifiers(value KeyModifiers) {
    modifiers = value
    trackedModifiers?.Sync(value)
  }

  internal prop SmoothScrollingInternal bool {
    get -> smoothScrolling
    set(value) {
      requireUiThread("WindowInput.SmoothScrolling")
      if smoothScrolling == value { return }
      smoothScrolling = value
      requestRender()
    }
  }

  internal prop WheelScrollScaleInternal float64 {
    get -> wheelScrollScale
    set(value) {
      requireUiThread("WindowInput.WheelScrollScale")
      if !Double.IsFinite(value) || value <= 0.0F || value > 10.0F { throw ArgumentOutOfRangeException("value") }
      wheelScrollScale = value
      input.SetWheelScrollScale(float32(value))
    }
  }

  internal prop DragStartDistanceInternal float64 {
    get -> dragStartDistance
    set(value) {
      requireUiThread("WindowInput.DragStartDistance")
      if !Double.IsFinite(value) || value <= 0.0F { throw ArgumentOutOfRangeException("value") }
      dragStartDistance = value
      input.SetDragStartDistance(float32(value))
    }
  }

  internal prop PlatformInputHost PlatformInput {
    get {
      requireUiThread("PlatformInput.For")
      if let existing = platformInput { return existing }
      let created = PlatformInput(this, input, resolver)
      platformInput = created
      return created
    }
  }

  internal func AddKeyPressed(value Action[Key, KeyModifiers]) {
    requireUiThread("WindowInput.KeyPressed")
    notifications.AddKeyPressed(value)
  }

  internal func RemoveKeyPressed(value Action[Key, KeyModifiers]) {
    requireUiThread("WindowInput.KeyPressed")
    notifications.RemoveKeyPressed(value)
  }

  internal func AddPreviewKeyPressed(value Func[Key, KeyModifiers, bool]) {
    requireUiThread("WindowInput.PreviewKeyPressed")
    notifications.AddPreviewKeyPressed(value)
  }

  internal func RemovePreviewKeyPressed(value Func[Key, KeyModifiers, bool]) {
    requireUiThread("WindowInput.PreviewKeyPressed")
    notifications.RemovePreviewKeyPressed(value)
  }

  internal prop PlatformKeyPressedCallbacks Action[Key, KeyModifiers]? {
    get -> notifications.KeyPressedCallbacks
  }

  internal func PreviewKeyPress(key Key, modifiers KeyModifiers) bool -> notifications.PreviewKeyPress(key, modifiers)

  internal func NotifyInputActivity(kind WindowInputKind) { notifications.RaiseInputActivity(kind) }

  internal func RefreshPlatformInput() {
    if let existing = platformInput {
      existing.Refresh()
    } else if !input.IsDispatching && (trackedEditsText != nil || trackedSelection != nil || trackedSelectedText != nil || trackedEditor != nil) {
      SyncWindowFocus()
    }
  }

  internal func InvalidatePlatformInput() {
    markDirtyAndRender()
  }
}

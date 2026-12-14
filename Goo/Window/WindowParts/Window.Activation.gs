package Goo

/// Hosts a Goo tree in a native window.
public partial class Window {
  /// Requests restoration of a minimized window, raising, and keyboard activation.
  /// Call on the owning UI thread in response to a user action. Desktop policy
  /// controls the outcome; observe IsFocused and FocusChanged for actual focus.
  /// Maximized/fullscreen state and the focused Goo element are preserved.
  /// Redirects to the active modal child. Wayland requests use SDL's xdg-activation token and recent input serial.
  /// @returns True when the host accepted the activation request.
  public func RequestActivation() bool {
    requireUiThread("Window.RequestActivation")
    if !IsOpen { return false }
    if !focusable || family?.Dialog != nil { return false }
    if let child = family?.BlockingChild { return child.RequestActivation() }
    guard let native = host else { return false }
    let accepted = !native.IsClosing && native.RequestActivation() == WindowOperationResult.Accepted
    if accepted { cancelNativeHide() }
    observeVisibility()
    return accepted
  }
}

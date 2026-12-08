package Goo

/// Describes a pointer wheel callback.
public struct WheelEvent {
  /// Gets the wheel position in the current handler coordinates.
  public prop Position Point { get; internal init; }
  /// Gets the wheel position in logical window coordinates.
  public prop WindowPosition Point { get; internal init; }
  /// Gets the raw platform wheel movement.
  public prop Delta Point { get; internal init; }
  /// Gets the modifier keys held for the event.
  public prop Modifiers KeyModifiers { get; internal init; }
  internal prop Control InputDispatchControl? { get; init; }
  internal prop Generation int64 { get; init; }

  /// Stops further callback propagation for this event.
  public func StopPropagation() { Control?.Stop(Generation) }

  /// Prevents the default behavior for this event.
  public func PreventDefault() { Control?.Prevent(Generation) }
}

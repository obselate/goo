package Goo

import System

/// Assigns OnPress to one exact physical Key and Modifiers combination, with optional OnRelease and Repeat behavior.
public data struct KeyBinding(Key Key, Modifiers KeyModifiers, OnPress Action?) {
  /// Gets the callback invoked on key up.
  public prop OnRelease Action? { get; init; }
  /// Enables repeated key downs while this key stays held and its target keeps focus.
  public prop Repeat bool{ get; init; }

  /// Assigns OnPress to one unmodified physical Key.
  /// @param key The physical key.
  /// @param onPress The callback invoked on key down.
  public init(key Key, onPress Action?) {
    Key = key
    Modifiers = KeyModifiers{}
    OnPress = onPress
  }
}

package Goo

import System

/// Exposes the host's observable accessibility and appearance preferences.
public partial class Window {
  private var preferences PlatformPreferences

  /// Gets the current host snapshot. Unsupported preferences remain unknown.
  public prop Preferences PlatformPreferences { get -> TrackWindowValue(&trackedPreferences, preferences) }

  /// Reports preference changes after affected layout and motion policy are updated on the owner thread.
  public event PreferencesChanged Action[PlatformPreferences] {
    add {
      requireUiThread("Window.PreferencesChanged")
      notifications.AddPreferencesChanged(value)
    }
    remove {
      requireUiThread("Window.PreferencesChanged")
      notifications.RemovePreferencesChanged(value)
    }
  }

  private func applyPreferences(value PlatformPreferences) {
    if preferences == value { return }
    let previousOrigin = LayoutOrigin.Current
    LayoutOrigin.Current = LayoutCause.Environment
    try {
    let previous = preferences
    preferences = value
    trackedPreferences?.Sync(value)
    if (previous.TextScaleFactor ?? 1.0) != (value.TextScaleFactor ?? 1.0) { textScaleChanged() }
    if (previous.ReducedMotion == true) != (value.ReducedMotion == true) {
      motionPump.ReducedMotion = value.ReducedMotion == true
      requestRender()
    }
    if previous.Theme != value.Theme || (previous.HighContrast == true) != (value.HighContrast == true) {
      refreshThemeForPreferences()
    }
    notifications.RaisePreferencesChanged(value)
    } finally { LayoutOrigin.Current = previousOrigin }
  }

  private func textScaleChanged() {
    if let root = node { resolver.ApplyTextScaleTree(root) }
    resolver.ApplyTextScaleTree(portalRoot)
    enqueueRetainedInvalidation(ReconcileEffects.Layout | ReconcileEffects.Paint
      | ReconcileEffects.Input | ReconcileEffects.Accessibility)
  }
}

package Goo

import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.Linq

/// Identifies the platform's preferred application color theme.
public enum SystemTheme { Unknown; Light; Dark }

/// Holds platform preferences independently of framebuffer density.
/// Nil values mean the host cannot report that preference.
public struct PlatformPreferences : IEquatable[PlatformPreferences] {
  private var theme SystemTheme
  private var reducedMotion bool?
  private var highContrast bool?
  private var textScaleFactor float64?
  private var eventSoundsEnabled bool?
  private var accentColor Color?
  private var accentLight1 Color?
  private var accentLight2 Color?
  private var accentLight3 Color?
  private var accentDark1 Color?
  private var accentDark2 Color?
  private var accentDark3 Color?
  private var preferredLocales IReadOnlyList[string]?

  /// Gets the preferred theme, or Unknown when unavailable.
  public prop Theme SystemTheme { get -> theme init -> theme = value }
  /// Gets whether nonessential motion should be reduced, or nil when unavailable.
  public prop ReducedMotion bool? { get -> reducedMotion init -> reducedMotion = value }
  /// Gets whether increased contrast is requested, or nil when unavailable.
  public prop HighContrast bool? { get -> highContrast init -> highContrast = value }
  /// Gets whether UI and event sounds are enabled, or nil when unavailable.
  public prop EventSoundsEnabled bool? { get -> eventSoundsEnabled init -> eventSoundsEnabled = value }
  /// Gets the system accent color, or nil when unavailable. On Windows this is the accent palette base.
  public prop AccentColor Color? { get -> accentColor init -> accentColor = value }
  /// Gets the lightest accent palette shade (Windows AccentLight3), or nil when unavailable.
  public prop AccentLight3 Color? { get -> accentLight3 init -> accentLight3 = value }
  /// Gets the second lightest accent palette shade (Windows AccentLight2), or nil when unavailable.
  public prop AccentLight2 Color? { get -> accentLight2 init -> accentLight2 = value }
  /// Gets the accent shade one step lighter than the base (Windows AccentLight1), or nil if unavailable.
  public prop AccentLight1 Color? { get -> accentLight1 init -> accentLight1 = value }
  /// Gets the accent shade one step darker than the base (Windows AccentDark1), or nil if unavailable.
  public prop AccentDark1 Color? { get -> accentDark1 init -> accentDark1 = value }
  /// Gets the second darkest accent palette shade (Windows AccentDark2), or nil when unavailable.
  public prop AccentDark2 Color? { get -> accentDark2 init -> accentDark2 = value }
  /// Gets the darkest accent palette shade (Windows AccentDark3), or nil when unavailable.
  public prop AccentDark3 Color? { get -> accentDark3 init -> accentDark3 = value }

  /// Gets an immutable, ordered list of preferred BCP-47 language tags, or nil when unavailable.
  public prop PreferredLocales IReadOnlyList[string]? {
    get -> preferredLocales
    init -> preferredLocales = NormalizeLocales(value)
  }

  /// Gets the positive user text scale, independently of display density, or nil when unavailable.
  public prop TextScaleFactor float64? {
    get -> textScaleFactor
    init {
      if let s = value && (!Double.IsFinite(s) || s <= 0.0) { throw ArgumentOutOfRangeException("value") }
      textScaleFactor = value
    }
  }

  /// Reports whether these platform preferences equal another.
  public func Equals(other PlatformPreferences) bool ->
    theme == other.theme && reducedMotion == other.reducedMotion && highContrast == other.highContrast
      && EqualityComparer[float64?].Default.Equals(textScaleFactor, other.textScaleFactor)
      && eventSoundsEnabled == other.eventSoundsEnabled && accentColor == other.accentColor
      && accentLight1 == other.accentLight1 && accentLight2 == other.accentLight2
      && accentLight3 == other.accentLight3 && accentDark1 == other.accentDark1
      && accentDark2 == other.accentDark2 && accentDark3 == other.accentDark3
      && Object.Equals(preferredLocales, other.preferredLocales)

  /// Reports whether these platform preferences equal another object.
  public override func Equals(obj object?) bool -> obj is PlatformPreferences other ? Equals(other) : false

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(
    HashCode.Combine(int32(theme), reducedMotion, highContrast, textScaleFactor,
      eventSoundsEnabled, accentColor, accentLight1, accentLight2),
    HashCode.Combine(accentLight3, accentDark1, accentDark2, accentDark3, preferredLocales))

  internal func WithPreferredLocales(locales IReadOnlyList[string]?) PlatformPreferences {
    var copy = this
    copy.preferredLocales = NormalizeLocales(locales)
    return copy
  }

  internal func WithReducedMotion(motion bool?) PlatformPreferences {
    var copy = this
    copy.reducedMotion = motion
    return copy
  }

  shared {
    private func NormalizeLocales(v IReadOnlyList[string]?) IReadOnlyList[string]? ->
      v is PreferredLocaleList ? v : v != nil ? PreferredLocaleList(v) : nil
  }
}

/// Reports whether two platform preference snapshots are equal.
public func (left PlatformPreferences) operator == (right PlatformPreferences) bool -> left.Equals(right)
/// Reports whether two platform preference snapshots differ.
public func (left PlatformPreferences) operator != (right PlatformPreferences) bool -> !left.Equals(right)

internal sealed class PreferredLocaleList(values IReadOnlyList[string])
  : ReadOnlyCollection[string](values.ToArray()) {
  public override func Equals(other object?) bool ->
    other is PreferredLocaleList locales && Enumerable.SequenceEqual(this, locales, StringComparer.Ordinal)

  public override func GetHashCode() int32 {
    var h HashCode
    for v in Items { h.Add(v, StringComparer.Ordinal) }
    return h.ToHashCode()
  }
}

package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Threading

/// Identifies a typed token stored on a Theme independently of other keys of the same type.
/// @typeparam T The token value type.
public class ThemeKey[T any] {
  internal let Id int32 = ThemeKeyIds.Next()
  private let name string
  private let defaultValue T

  /// Creates a theme key whose default value is the default of T.
  public init() {
    name = ""
    defaultValue = default(T)
  }

  /// Creates a theme key with an explicit fallback value used when absent from a Theme.
  /// @param defaultValue The fallback value returned when this key is not set on a Theme.
  public init(defaultValue T) {
    name = ""
    this.defaultValue = defaultValue
  }

  /// Creates a named theme key with an optional fallback value.
  /// @param name Optional diagnostic name for this key.
  /// @param defaultValue The fallback value returned when this key is not set on a Theme.
  public init(name string, defaultValue T = default(T)) {
    this.name = name ?? ""
    this.defaultValue = defaultValue
  }

  /// Gets the optional diagnostic name of this key.
  public prop Name string { get -> name }

  /// Gets the fallback value returned when this key is absent from a Theme.
  public prop Default T { get -> defaultValue }
}

internal class ThemeKeyIds {
  shared {
    private var next int32

    internal func Next() int32 -> Interlocked.Increment(ref next)
  }
}

/// Selects how a Window resolves light and dark variants of a Theme.
public enum ThemeMode {
  /// Follows the operating system light or dark preference.
  System;
  /// Uses the base light variant.
  Light;
  /// Uses the Dark variant when defined, falling back to the base theme.
  Dark;
}

internal sealed class ThemeClassMap : IDictionary[string, Style] {
  private let owner Theme
  internal let Map Dictionary[string, Style] = Dictionary[string, Style](StringComparer.Ordinal)

  internal init(owner Theme) {
    this.owner = owner
  }

  private func validate(key string, value Style) {
    owner.CheckMutable()
    if String.IsNullOrWhiteSpace(key) { throw ArgumentException("Class name must not be empty", "key") }
    if Object.ReferenceEquals(value, nil) { throw ArgumentNullException("value") }
  }

  public prop Count int32 {
    get -> owner.EffectiveClassMap().Count
  }
  public prop IsReadOnly bool { get -> owner.IsStyleFrozen }
  public prop Keys ICollection[string] { get -> owner.EffectiveClassMap().Keys }
  public prop Values ICollection[Style] { get -> owner.EffectiveClassMap().Values }

  public prop this[key string] Style {
    get -> owner.EffectiveClassMap()[key]
    set {
      validate(key, value)
      if Map.TryGetValue(key, out var existing) && !Object.ReferenceEquals(existing, value) {
        Map[key] = mergeStateStyle(existing, value)
      } else {
        Map[key] = value
      }
      owner.InvalidateMergedClasses()
    }
  }

  public func Add(key string, value Style) {
    validate(key, value)
    Map.Add(key, value)
    owner.InvalidateMergedClasses()
  }

  public func Add(item KeyValuePair[string, Style]) {
    validate(item.Key, item.Value)
    Map.Add(item.Key, item.Value)
    owner.InvalidateMergedClasses()
  }

  public func Clear() {
    owner.CheckMutable()
    Map.Clear()
    owner.InvalidateMergedClasses()
  }

  public func Contains(item KeyValuePair[string, Style]) bool ->
    owner.EffectiveClassMap().TryGetValue(item.Key, out var current) && Object.ReferenceEquals(current, item.Value)

  public func ContainsKey(key string) bool -> owner.EffectiveClassMap().ContainsKey(key)

  public func CopyTo(array []KeyValuePair[string, Style], arrayIndex int32) {
    let collection = cast[ICollection[KeyValuePair[string, Style]]](owner.EffectiveClassMap())
    collection.CopyTo(array, arrayIndex)
  }

  public func Remove(key string) bool {
    owner.CheckMutable()
    let removed = Map.Remove(key)
    if removed { owner.InvalidateMergedClasses() }
    return removed
  }

  public func Remove(item KeyValuePair[string, Style]) bool {
    owner.CheckMutable()
    if !Contains(item) { return false }
    let removed = Map.Remove(item.Key)
    if removed { owner.InvalidateMergedClasses() }
    return removed
  }

  public func TryGetValue(key string, out value Style) bool -> owner.EffectiveClassMap().TryGetValue(key, out value)

  public func GetEnumerator() IEnumerator[KeyValuePair[string, Style]] -> owner.EffectiveClassMap().GetEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> owner.EffectiveClassMap().GetEnumerator()
}

/// Defines a cascading visual theme rooted on a Window or subtree element.
/// Top-level Style declarations apply to the theme root and inherit down the tree.
/// Per-primitive slots and named Classes style matching descendants below inline overrides.
public open class Theme : Style {
  shared {
    internal let ThemeContextKey Context[Theme?] = Context[Theme?](nil)
    internal let ThemeVariantEpochKey Context[int32] = Context[int32](0)

    /// Reads the nearest active resolved theme during a Cell build or virtual callback, or nil when unthemed or outside a build.
    /// Records the active Cell or Virtual owner as a dependent so it rebuilds when the active theme or mode changes.
    /// @returns The active resolved Theme, or nil when unthemed or called outside an owned build.
    public func Read() Theme? {
      if !ContextEnvironment.HasActiveBuildScope() { return nil }
      return ThemeContextKey.Read()
    }

    /// Scopes a subtree theme, or nil for an unthemed blank slate, to the element returned by build.
    /// Resolves Dark and HighContrast variants against the window ThemeMode and platform preferences.
    /// @param theme The subtree theme, or nil to clear outer theming within this subtree.
    /// @param build Deferred builder invoked under the scoped theme.
    /// @param transition Optional simulation factory used when theme or mode changes on this subtree.
    /// @param key Optional reconciliation key for this scope.
    /// @returns A positional scope declaration.
    /// @exception ArgumentNullException when build is nil.
    public func Scope(
      theme Theme?,
      build () -> Blob,
      transition ((float64, float64, float64) -> Simulation)? = nil,
      key string? = nil
    ) Blob {
      if build == nil { throw ArgumentNullException("build") }
      theme?.FreezeStyle(typeof(Theme))
      return ThemeScopeDeclaration{
        CellType: typeof(ThemeScopeProvider),
        Key: key,
        DeclaredTheme: theme,
        Transition: transition,
        Builder: build,
      }
    }
  }

  private const SlotCount int32 = int32(BlobKind.Svg) + 1
  private var baseTheme Theme?
  private var ownSlots []?Style?
  private var ownSlotMask uint32
  private var mergedSlots []?Style?
  private var ownClasses ThemeClassMap?
  private var mergedClasses Dictionary[string, Style]?
  private var dark Theme?
  private var highContrast Theme?
  private var resolvedDark Theme?
  private var resolvedHighContrast Theme?
  private var resolvedDarkHighContrast Theme?
  private var fonts []?FontSource
  private var effectiveFonts []?FontSource
  private var customColors Dictionary[string, Color]?
  private var customMetrics Dictionary[string, float64]?
  private var customTokens Dictionary[int32, object?]?
  private var backdrop WindowBackdrop?
  private var backdropFallbackColor Color?
  private var contentUnderTitlebar bool?
  private var scopedScrollbarEntries StyleEntries?
  private var scopedRootComputed bool

  /// Creates an empty theme.
  public init() : base() { }

  /// Creates a theme initialized by deep-merging declarations, primitive slots, and classes from another theme.
  /// @param basedOn The base theme to inherit from.
  public init(basedOn Theme) : base() {
    if Object.ReferenceEquals(basedOn, nil) { throw ArgumentNullException("basedOn") }
    BasedOn = basedOn
  }

  internal override func onEntriesMutated() {
    scopedScrollbarEntries = nil
    scopedRootComputed = false
    clearResolvedVariants()
  }

  internal func InvalidateMergedClasses() {
    mergedClasses = nil
    clearResolvedVariants()
  }

  private func clearResolvedVariants() {
    resolvedDark = nil
    resolvedHighContrast = nil
    resolvedDarkHighContrast = nil
  }

  internal override func FreezeStyle(owner Type, depth int32 = 0) {
    if IsStyleFrozen { return }
    base.FreezeStyle(owner, depth)
    baseTheme?.FreezeStyle(owner, depth)
    if let table = ownSlots {
      for i in 0 ... table.Length {
        table[i]?.FreezeStyle(owner, depth)
      }
    }
    if let table = mergedSlots {
      for i in 0 ... table.Length {
        table[i]?.FreezeStyle(owner, depth)
      }
    }
    if let classMap = ownClasses {
      for pair in classMap.Map { pair.Value.FreezeStyle(owner, depth) }
    }
    if let merged = mergedClasses {
      for pair in merged { pair.Value.FreezeStyle(owner, depth) }
    }
    dark?.FreezeStyle(owner, depth)
    highContrast?.FreezeStyle(owner, depth)
  }

  /// Gets or sets the base Style or Theme whose declarations, slots, classes, and tokens apply beneath this theme's own values.
  public override prop BasedOn Style? {
    get -> base.BasedOn
    set {
      CheckMutable()
      clearResolvedVariants()
      base.BasedOn = value
      mergedSlots = nil
      mergedClasses = nil
      effectiveFonts = nil
      baseTheme = if let source = value as Theme? {
        source.IsStyleFrozen ? source : source.cloneSnapshot()
      } else {
        nil
      }
    }
  }

  private func cloneSnapshot() Theme {
    let copy = Theme()
    copy.storage.AppendEntriesFrom(this)
    copy.copyOverlayFrom(this, true)
    return copy
  }

  private func copyOverlayFrom(source Theme, includeVariants bool) {
    for i in 0 ... SlotCount {
      let kind = BlobKind(i)
      let bit = uint32(1) << i
      if let s = source.slotAt(kind) {
        let table = ensureOwnSlots()
        let existing = table[i]
        table[i] = existing == nil || Object.ReferenceEquals(existing, s) ? (s.IsStyleFrozen ? s : Style(s)) : mergeStateStyle(existing, s)
        ownSlotMask = ownSlotMask | bit
      } else if (source.ownSlotMask & bit) != uint32(0) {
        let table = ensureOwnSlots()
        table[i] = nil
        ownSlotMask = ownSlotMask | bit
      }
    }
    if source.HasClasses {
      let dst = ensureOwnClasses()
      for pair in source.EffectiveClassMap() {
        if dst.Map.TryGetValue(pair.Key, out var existing) {
          dst.Map[pair.Key] = mergeStateStyle(existing, pair.Value)
        } else {
          dst.Map[pair.Key] = pair.Value.IsStyleFrozen ? pair.Value : Style(pair.Value)
        }
      }
    }
    copyColorsFrom(source)
    copyMetricsFrom(source)
    copyTokensFrom(source)
    if let srcFonts = source.RawFonts {
      if let existingFonts = fonts {
        let combined = [existingFonts.Length + srcFonts.Length]FontSource
        Array.Copy(existingFonts, 0, combined, 0, existingFonts.Length)
        Array.Copy(srcFonts, 0, combined, existingFonts.Length, srcFonts.Length)
        fonts = combined
      } else {
        fonts = copyFonts(srcFonts)
      }
    }
    if includeVariants {
      if let d = source.Dark { dark = d }
      if let hc = source.HighContrast { highContrast = hc }
    }
    if let v = source.Backdrop { backdrop = v }
    if let v = source.BackdropFallbackColor { backdropFallbackColor = v }
    if let v = source.ContentUnderTitlebar { contentUnderTitlebar = v }
    mergedSlots = nil
    mergedClasses = nil
    effectiveFonts = nil
  }

  private func copyColorsFrom(source Theme) {
    if let bt = source.baseTheme { copyColorsFrom(bt) }
    if let srcColors = source.customColors {
      let dst = ensureColors()
      for pair in srcColors { dst[pair.Key] = pair.Value }
    }
  }

  private func copyMetricsFrom(source Theme) {
    if let bt = source.baseTheme { copyMetricsFrom(bt) }
    if let srcMetrics = source.customMetrics {
      let dst = ensureMetrics()
      for pair in srcMetrics { dst[pair.Key] = pair.Value }
    }
  }

  private func copyTokensFrom(source Theme) {
    if let bt = source.baseTheme { copyTokensFrom(bt) }
    if let srcTokens = source.customTokens {
      let dst = ensureTokens()
      for pair in srcTokens { dst[pair.Key] = pair.Value }
    }
  }

  private func ensureOwnSlots() []Style? {
    if let existing = ownSlots { return existing }
    let created = [SlotCount]Style?
    ownSlots = created
    return created
  }

  private func slotAt(kind BlobKind) Style? {
    let index = int32(kind)
    if index < 0 || index >= SlotCount { return nil }
    let bit = uint32(1) << index
    let hasOwn = (ownSlotMask & bit) != uint32(0)
    if baseTheme == nil {
      return hasOwn && ownSlots != nil ? ownSlots!![index] : nil
    }
    if !hasOwn { return baseTheme!!.slotAt(kind) }
    let own = ownSlots != nil ? ownSlots!![index] : nil
    if own == nil { return nil }
    guard let baseSlot = baseTheme!!.slotAt(kind) else { return own }
    if let cache = mergedSlots && cache[index] != nil { return cache[index] }
    let merged = mergeStateStyle(baseSlot, own)
    if IsStyleFrozen { merged.FreezeStyle(typeof(Theme)) }
    let cache = mergedSlots ?? [SlotCount]Style?
    mergedSlots = cache
    cache[index] = merged
    return merged
  }

  private func setSlot(kind BlobKind, value Style?) {
    CheckMutable()
    clearResolvedVariants()
    let index = int32(kind)
    let bit = uint32(1) << index
    ownSlotMask = ownSlotMask | bit
    mergedSlots = nil
    guard let next = value else {
      if let table = ownSlots { table[index] = nil }
      return
    }
    let table = ensureOwnSlots()
    let existing = table[index]
    table[index] = existing == nil || Object.ReferenceEquals(existing, next) ? next : mergeStateStyle(existing, next)
  }

  private func ensureOwnClasses() ThemeClassMap {
    if let existing = ownClasses { return existing }
    let created = ThemeClassMap(this)
    ownClasses = created
    return created
  }

  internal func EffectiveClassMap() Dictionary[string, Style] {
    if baseTheme == nil {
      return ensureOwnClasses().Map
    }
    if let cached = mergedClasses { return cached }
    let combined = Dictionary[string, Style](StringComparer.Ordinal)
    if baseTheme!!.HasClasses {
      for pair in baseTheme!!.EffectiveClassMap() {
        combined[pair.Key] = pair.Value
      }
    }
    if let own = ownClasses {
      for pair in own.Map {
        if combined.TryGetValue(pair.Key, out var existing) && !Object.ReferenceEquals(existing, pair.Value) {
          let merged = mergeStateStyle(existing, pair.Value)
          if IsStyleFrozen { merged.FreezeStyle(typeof(Theme)) }
          combined[pair.Key] = merged
        } else {
          combined[pair.Key] = pair.Value
        }
      }
    }
    mergedClasses = combined
    return combined
  }

  private func ensureColors() Dictionary[string, Color] {
    if let existing = customColors { return existing }
    let created = Dictionary[string, Color](StringComparer.Ordinal)
    customColors = created
    return created
  }

  private func ensureMetrics() Dictionary[string, float64] {
    if let existing = customMetrics { return existing }
    let created = Dictionary[string, float64](StringComparer.Ordinal)
    customMetrics = created
    return created
  }

  private func ensureTokens() Dictionary[int32, object?] {
    if let existing = customTokens { return existing }
    let created = Dictionary[int32, object?]()
    customTokens = created
    return created
  }

  private func tryGetToken(id int32, out value object?) bool {
    if let tokens = customTokens && tokens.TryGetValue(id, out value) { return true }
    if let bt = baseTheme { return bt.tryGetToken(id, out value) }
    value = nil
    return false
  }

  /// Gets or sets the style applied to Container elements in this theme scope.
  public prop Container Style? {
    get -> slotAt(BlobKind.Container)
    set -> setSlot(BlobKind.Container, value)
  }
  /// Gets or sets the style applied to Button elements in this theme scope.
  public prop Button Style? {
    get -> slotAt(BlobKind.Button)
    set -> setSlot(BlobKind.Button, value)
  }
  /// Gets or sets the style applied to Text elements in this theme scope.
  public prop Text Style? {
    get -> slotAt(BlobKind.Text)
    set -> setSlot(BlobKind.Text, value)
  }
  /// Gets or sets the style applied to TextEntry elements in this theme scope.
  public prop TextEntry Style? {
    get -> slotAt(BlobKind.TextEntry)
    set -> setSlot(BlobKind.TextEntry, value)
  }
  /// Gets or sets the style applied to TextEditor elements in this theme scope.
  public prop TextEditor Style? {
    get -> slotAt(BlobKind.TextEditor)
    set -> setSlot(BlobKind.TextEditor, value)
  }
  /// Gets or sets the style applied to Shape elements in this theme scope.
  public prop Shape Style? {
    get -> slotAt(BlobKind.Shape)
    set -> setSlot(BlobKind.Shape, value)
  }
  /// Gets or sets the style applied to Svg elements in this theme scope.
  public prop Svg Style? {
    get -> slotAt(BlobKind.Svg)
    set -> setSlot(BlobKind.Svg, value)
  }
  /// Gets or sets the style applied to Image elements in this theme scope.
  public prop Image Style? {
    get -> slotAt(BlobKind.Image)
    set -> setSlot(BlobKind.Image, value)
  }
  /// Gets or sets the style applied to GpuSurface elements in this theme scope.
  public prop GpuSurface Style? {
    get -> slotAt(BlobKind.GpuSurface)
    set -> setSlot(BlobKind.GpuSurface, value)
  }
  /// Gets or sets the style applied to Virtual elements in this theme scope.
  public prop Virtual Style? {
    get -> slotAt(BlobKind.Virtual)
    set -> setSlot(BlobKind.Virtual, value)
  }
  /// Gets or sets the style applied to Portal elements in this theme scope.
  public prop Portal Style? {
    get -> slotAt(BlobKind.Portal)
    set -> setSlot(BlobKind.Portal, value)
  }

  /// Gets the map of named class styles matched against space-separated Blob.Class tokens.
  public prop Classes IDictionary[string, Style] { get -> ensureOwnClasses() }

  /// Assigns a named class style and returns this theme for fluent composition.
  /// @param name The class token name.
  /// @param style The style to apply when an element carries this class token.
  /// @returns This theme.
  public func SetClass(name string, style Style) Theme {
    ensureOwnClasses()[name] = style
    return this
  }

  /// Gets or sets the dark variant selected by ThemeMode.Dark or dark system preferences.
  public prop Dark Theme? {
    get -> dark ?? baseTheme?.Dark
    set { CheckMutable()
      clearResolvedVariants()
      dark = value }
  }
  /// Gets or sets the high-contrast variant selected when the host reports high-contrast preference.
  public prop HighContrast Theme? {
    get -> highContrast ?? baseTheme?.HighContrast
    set { CheckMutable()
      clearResolvedVariants()
      highContrast = value }
  }

  /// Gets or sets fonts registered automatically when this theme is applied to a Window.
  public prop Fonts IReadOnlyList[FontSource]? {
    get {
      let resolved = RawFonts
      return resolved == nil ? nil : Array.AsReadOnly[FontSource](resolved)
    }
    set {
      CheckMutable()
      effectiveFonts = nil
      if let list = value {
        let copy = [list.Count]FontSource
        for i in 0 ... list.Count {
          let item = list[i]
          if Object.ReferenceEquals(item, nil) { throw ArgumentNullException("Fonts") }
          copy[i] = item
        }
        fonts = copy
      } else {
        fonts = nil
      }
    }
  }

  /// Reads a typed token value stored on this theme, or returns key.Default when absent.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @returns The stored value or key.Default when absent.
  public func Get[T any](key ThemeKey[T]) T {
    if Object.ReferenceEquals(key, nil) { throw ArgumentNullException("key") }
    if tryGetToken(key.Id, out var raw) { return cast[T](raw) }
    return key.Default
  }

  /// Reads a typed token value stored on this theme, or returns fallback when absent.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @param fallback The fallback value returned when absent.
  /// @returns The stored value or fallback when absent.
  public func Get[T any](key ThemeKey[T], fallback T) T {
    if Object.ReferenceEquals(key, nil) { throw ArgumentNullException("key") }
    if tryGetToken(key.Id, out var raw) { return cast[T](raw) }
    return fallback
  }

  /// Reports whether this theme or its base theme defines a value for key.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @returns True when key is present.
  public func Has[T any](key ThemeKey[T]) bool {
    if Object.ReferenceEquals(key, nil) { throw ArgumentNullException("key") }
    return tryGetToken(key.Id, out _)
  }

  /// Returns a derived mutable theme based on this theme with key set to value.
  /// Safe to call on a frozen theme returned by Theme.Read.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @param value The token value to associate with key.
  /// @returns A new derived Theme carrying the updated token.
  public func With[T any](key ThemeKey[T], value T) Theme {
    if Object.ReferenceEquals(key, nil) { throw ArgumentNullException("key") }
    let derived = Theme(this)
    derived.ensureTokens()[key.Id] = value
    return derived
  }

  /// Stores a named color value on this theme and returns this theme for fluent composition.
  /// @param key The color token key.
  /// @param value The color value.
  /// @returns This theme.
  public func SetColor(key string, value Color) Theme {
    CheckMutable()
    if String.IsNullOrWhiteSpace(key) { throw ArgumentException("Color key must not be empty", "key") }
    ensureColors()[key] = value
    return this
  }

  /// Reads a named color value stored on this theme, or nil when absent.
  /// @param key The color token key.
  /// @returns The color value, or nil when absent.
  public func GetColor(key string) Color? {
    if key == nil { return nil }
    if customColors != nil && customColors!!.TryGetValue(key, out var value) {
      return value
    }
    return baseTheme?.GetColor(key)
  }

  /// Reads a named color value stored on this theme, or returns fallback when absent.
  /// @param key The color token key.
  /// @param fallback The color returned when the key is absent.
  /// @returns The stored color or fallback.
  public func GetColor(key string, fallback Color) Color -> GetColor(key) ?? fallback

  /// Stores a named numeric metric on this theme and returns this theme for fluent composition.
  /// @param key The metric token key.
  /// @param value The finite numeric value.
  /// @returns This theme.
  public func SetMetric(key string, value float64) Theme {
    CheckMutable()
    if String.IsNullOrWhiteSpace(key) { throw ArgumentException("Metric key must not be empty", "key") }
    if !Double.IsFinite(value) { throw ArgumentOutOfRangeException("value") }
    ensureMetrics()[key] = value
    return this
  }

  /// Reads a named numeric metric stored on this theme, or nil when absent.
  /// @param key The metric token key.
  /// @returns The numeric metric value, or nil when absent.
  public func GetMetric(key string) float64? {
    if key == nil { return nil }
    if customMetrics != nil && customMetrics!!.TryGetValue(key, out var value) {
      return value
    }
    return baseTheme?.GetMetric(key)
  }

  /// Reads a named numeric metric stored on this theme, or returns fallback when absent.
  /// @param key The metric token key.
  /// @param fallback The metric value returned when the key is absent.
  /// @returns The stored metric or fallback.
  public func GetMetric(key string, fallback float64) float64 -> GetMetric(key) ?? fallback

  /// Gets or sets the native window backdrop applied when this theme is active on a Window.
  public prop Backdrop WindowBackdrop? {
    get -> backdrop ?? baseTheme?.Backdrop
    set {
      CheckMutable()
      if let v = value {
        if v != WindowBackdrop.Opaque && v != WindowBackdrop.Transparent && v != WindowBackdrop.Blurred {
          throw ArgumentOutOfRangeException("Backdrop")
        }
      }
      backdrop = value
    }
  }
  /// Gets or sets the opaque fallback background used when requested backdrop blur is unavailable.
  public prop BackdropFallbackColor Color? {
    get -> backdropFallbackColor ?? baseTheme?.BackdropFallbackColor
    set {
      CheckMutable()
      if let v = value {
        if v.A != uint8(255) { throw ArgumentException("Backdrop fallback must be opaque", "BackdropFallbackColor") }
      }
      backdropFallbackColor = value
    }
  }
  /// Gets or sets whether window content extends under the native titlebar when this theme is active.
  public prop ContentUnderTitlebar bool? {
    get -> contentUnderTitlebar ?? baseTheme?.ContentUnderTitlebar
    set { CheckMutable()
      contentUnderTitlebar = value }
  }

  internal prop RawFonts []?FontSource {
    get {
      let baseFonts = baseTheme?.RawFonts
      if baseFonts == nil { return fonts }
      if fonts == nil { return baseFonts }
      if let cached = effectiveFonts { return cached }
      let bf = baseFonts
      let own = fonts!!
      let combined = [bf.Length + own.Length]FontSource
      Array.Copy(bf, 0, combined, 0, bf.Length)
      Array.Copy(own, 0, combined, bf.Length, own.Length)
      effectiveFonts = combined
      return combined
    }
  }

  private func materializeVariant(ref slot Theme?, baseTheme Theme, overlay Theme) Theme {
    if IsStyleFrozen && overlay.IsStyleFrozen {
      if let cached = slot { return cached }
    }
    let merged = Theme(baseTheme)
    merged.storage.AppendEntriesFrom(overlay)
    merged.copyOverlayFrom(overlay, false)
    if IsStyleFrozen && overlay.IsStyleFrozen {
      merged.FreezeStyle(typeof(Theme))
      slot = merged
    }
    return merged
  }

  internal func ResolveVariant(mode ThemeMode, platform SystemTheme, highContrastPref bool) Theme {
    let wantDark = mode == ThemeMode.Dark || (mode == ThemeMode.System && platform == SystemTheme.Dark)
    if !wantDark && !highContrastPref { return this }
    let resolvedDarkVariant = Dark
    let resolvedHcVariant = HighContrast
    if wantDark && !highContrastPref {
      guard let d = resolvedDarkVariant else { return this }
      return materializeVariant(ref resolvedDark, this, d)
    }
    if !wantDark && highContrastPref {
      guard let hc = resolvedHcVariant else { return this }
      return materializeVariant(ref resolvedHighContrast, this, hc)
    }
    if let d = resolvedDarkVariant {
      let darkResolved = materializeVariant(ref resolvedDark, this, d)
      if let dhc = d.HighContrast {
        return materializeVariant(ref resolvedDarkHighContrast, darkResolved, dhc)
      }
      if let hc = resolvedHcVariant {
        return materializeVariant(ref resolvedDarkHighContrast, darkResolved, hc)
      }
      return darkResolved
    }
    if let hc = resolvedHcVariant {
      return materializeVariant(ref resolvedHighContrast, this, hc)
    }
    return this
  }

  internal func ResolveFor(owner Window?) Theme ->
    ResolveVariant(
      owner?.ThemeMode ?? ThemeMode.System,
      owner?.Preferences.Theme ?? SystemTheme.Unknown,
      owner?.Preferences.HighContrast == true
    )

  internal func SlotFor(kind BlobKind) Style? -> slotAt(kind)

  internal func TryGetClass(name ReadOnlySpan[char], out style Style?) bool {
    if !HasClasses {
      style = nil
      return false
    }
    let classMap = EffectiveClassMap()
    let lookup = classMap.GetAlternateLookup[ReadOnlySpan[char]]()
    if lookup.TryGetValue(name, out var found) {
      style = found
      return true
    }
    style = nil
    return false
  }

  internal prop HasClasses bool {
    get -> (ownClasses != nil && ownClasses!!.Map.Count > 0) || (baseTheme != nil && baseTheme!!.HasClasses)
  }

  private func computeScopedRootEntries() {
    if scopedRootComputed { return }
    scopedRootComputed = true
    guard let list = Entries() else { return }
    var scrollbars StyleEntries? = nil
    var cursor = list.Cursor()
    while cursor.MoveNext() {
      let entry = cursor.Current
      if isScopedThemeScrollbarField(entry.Field) {
        let target = scrollbars ?? StyleEntries()
        scrollbars = target
        target.Add(entry)
        if entry.Field == StyleField.ScrollbarX || entry.Field == StyleField.ScrollbarY {
          if entry.Payload != nil { target.MarkScrollbar() }
        }
      }
    }
    scopedScrollbarEntries = scrollbars
  }

  internal func ScopedScrollbarEntries() StyleEntries? {
    computeScopedRootEntries()
    return scopedScrollbarEntries
  }
}

private func copyFonts(source []FontSource) []FontSource {
  let copy = [source.Length]FontSource
  Array.Copy(source, copy, source.Length)
  return copy
}

private func isScopedThemeScrollbarField(field StyleField) bool ->
  field is StyleField.ScrollbarX or StyleField.ScrollbarY

internal sealed class ThemeScopeDeclaration : CellElement {
  internal prop DeclaredTheme Theme? { get; init; }
  internal prop Transition ((float64, float64, float64) -> Simulation)? { get; init; }
  internal prop Builder () -> Blob { get; init; }

  internal override func CreateCell() Cell -> ThemeScopeProvider()

  internal override func ApplyCellInput(cell Cell) {
    if cell is ThemeScopeProvider {
      cell.SetDeclaration(this)
    }
  }
}

internal sealed class ThemeScopeProvider : Cell, IDisposable {
  private var declaration ThemeScopeDeclaration?
  private var scopeResolver Resolver?

  internal prop DeclaredTheme Theme? { get -> declaration?.DeclaredTheme }
  internal prop Transition ((float64, float64, float64) -> Simulation)? { get -> declaration?.Transition }

  internal func AttachResolver(resolver Resolver?) {
    if Object.ReferenceEquals(scopeResolver, resolver) { return }
    if let prev = scopeResolver { prev.ThemeScopeCount-- }
    scopeResolver = resolver
    if let next = resolver { next.ThemeScopeCount++ }
  }

  public func Dispose() { AttachResolver(nil) }

  internal func SetDeclaration(value ThemeScopeDeclaration) {
    declaration = value
    MarkDirtyFromInput()
  }

  override func Build() Blob {
    let input = declaration!!
    let declared = input.DeclaredTheme
    if let t = declared {
      if (t.Dark != nil || t.HighContrast != nil) && contextWindow != nil {
        let _ = Theme.ThemeVariantEpochKey.Read()
      }
    }
    let resolved Theme? = declared?.ResolveFor(contextWindow)
    if let activeTheme = resolved { contextWindow?.RegisterThemeFonts(activeTheme) }
    let reader = EnsureContextReader()
    var frame = reader.Provider as ContextValue[Theme?]?
    if frame == nil || frame.Key != Theme.ThemeContextKey {
      reader.Provider?.Clear()
      frame = ContextValue[Theme?](Theme.ThemeContextKey, resolved, true)
      reader.Provider = frame
    }
    frame.Owner = contextWindow
    frame.Stage(incomingContext, resolved)
    outgoingContext = frame
    reader.Frame = frame
    let previous = ContextEnvironment.Enter(ContextEnvironment{
      Window: contextWindow,
      Frame: frame,
      Reader: reader,
      CallbackCell: input.CallbackOwner,
    })
    try {
      let built = input.Builder()
      if Object.ReferenceEquals(built, nil) {
        throw InvalidOperationException("Theme.Scope builder returned nil")
      }
      return built
    } finally {
      ContextEnvironment.Current = previous
    }
  }
}

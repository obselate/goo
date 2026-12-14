package Goo

import System
import System.Collections
import System.Collections.Generic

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

  public prop Count int32 { get -> Map.Count }
  public prop IsReadOnly bool { get -> owner.IsStyleFrozen }
  public prop Keys ICollection[string] { get -> Map.Keys }
  public prop Values ICollection[Style] { get -> Map.Values }

  public prop this[key string] Style {
    get -> Map[key]
    set {
      validate(key, value)
      if Map.TryGetValue(key, out var existing) && !Object.ReferenceEquals(existing, value) {
        Map[key] = mergeStateStyle(existing, value)
      } else {
        Map[key] = value
      }
    }
  }

  public func Add(key string, value Style) {
    validate(key, value)
    Map.Add(key, value)
  }

  public func Add(item KeyValuePair[string, Style]) {
    validate(item.Key, item.Value)
    Map.Add(item.Key, item.Value)
  }

  public func Clear() {
    owner.CheckMutable()
    Map.Clear()
  }

  public func Contains(item KeyValuePair[string, Style]) bool ->
    Map.TryGetValue(item.Key, out var current) && Object.ReferenceEquals(current, item.Value)

  public func ContainsKey(key string) bool -> Map.ContainsKey(key)

  public func CopyTo(array []KeyValuePair[string, Style], arrayIndex int32) {
    let collection = cast[ICollection[KeyValuePair[string, Style]]](Map)
    collection.CopyTo(array, arrayIndex)
  }

  public func Remove(key string) bool {
    owner.CheckMutable()
    return Map.Remove(key)
  }

  public func Remove(item KeyValuePair[string, Style]) bool {
    owner.CheckMutable()
    if !Contains(item) { return false }
    return Map.Remove(item.Key)
  }

  public func TryGetValue(key string, out value Style) bool -> Map.TryGetValue(key, out value)

  public func GetEnumerator() IEnumerator[KeyValuePair[string, Style]] -> Map.GetEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> Map.GetEnumerator()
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
    /// @returns A positional scope declaration.
    /// @exception ArgumentNullException when build is nil.
    public func Scope(
      theme Theme?,
      build () -> Blob,
      transition ((float64, float64, float64) -> Simulation)? = nil
    ) Blob {
      if build == nil { throw ArgumentNullException("build") }
      theme?.FreezeStyle(typeof(Theme))
      return ThemeScopeDeclaration{
        CellType: typeof(ThemeScopeProvider),
        DeclaredTheme: theme,
        Transition: transition,
        Builder: build,
      }
    }
  }

  private const SlotCount int32 = int32(BlobKind.Svg) + 1
  private var slots []?Style?
  private var classes ThemeClassMap?
  private var dark Theme?
  private var highContrast Theme?
  private var resolvedDark Theme?
  private var resolvedHighContrast Theme?
  private var resolvedDarkHighContrast Theme?
  private var fonts []?FontSource
  private var customColors Dictionary[string, Color]?
  private var customMetrics Dictionary[string, float64]?
  private var transparent bool?
  private var frameTheme SystemTheme?
  private var backdrop WindowBackdrop?
  private var backdropFallbackColor Color?
  private var windowsBackdrop WindowsBackdropOptions?
  private var macOSBackdrop MacOSBackdropOptions?
  private var waylandBackdrop WaylandBackdropOptions?
  private var contentUnderTitlebar bool?
  private var scopedInheritedEntries StyleEntries?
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
    scopedInheritedEntries = nil
    scopedScrollbarEntries = nil
    scopedRootComputed = false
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
    if let table = slots {
      for i in 0 ... table.Length {
        table[i]?.FreezeStyle(owner, depth)
      }
    }
    if let classMap = classes {
      for pair in classMap.Map { pair.Value.FreezeStyle(owner, depth) }
    }
    dark?.FreezeStyle(owner, depth)
    highContrast?.FreezeStyle(owner, depth)
  }

  /// Copies another Style or deep-merges another Theme at this declaration position.
  /// Declarations written later take precedence over earlier ones.
  public override prop BasedOn Style? {
    set {
      CheckMutable()
      clearResolvedVariants()
      base.BasedOn = value
      guard let source = value as Theme? else { return }
      mergeThemeFrom(source, true)
    }
  }

  private func mergeThemeFrom(source Theme, inheritVariants bool) {
    if let srcSlots = source.slots {
      let dst = ensureSlots()
      for i in 0 ... srcSlots.Length {
        if let s = srcSlots[i] { dst[i] = mergeStateStyle(dst[i], s) }
      }
    }
    if let srcClasses = source.classes {
      let dst = ensureClasses()
      for pair in srcClasses.Map {
        if dst.Map.TryGetValue(pair.Key, out var existing) {
          dst.Map[pair.Key] = mergeStateStyle(existing, pair.Value)
        } else {
          dst.Map[pair.Key] = pair.Value.IsStyleFrozen ? pair.Value : Style(pair.Value)
        }
      }
    }
    if let srcColors = source.customColors {
      let dst = ensureColors()
      for pair in srcColors { dst[pair.Key] = pair.Value }
    }
    if let srcMetrics = source.customMetrics {
      let dst = ensureMetrics()
      for pair in srcMetrics { dst[pair.Key] = pair.Value }
    }
    if let srcFonts = source.fonts {
      if let existingFonts = fonts {
        let combined = [existingFonts.Length + srcFonts.Length]FontSource
        Array.Copy(existingFonts, 0, combined, 0, existingFonts.Length)
        Array.Copy(srcFonts, 0, combined, existingFonts.Length, srcFonts.Length)
        fonts = combined
      } else {
        fonts = copyFonts(srcFonts)
      }
    }
    if inheritVariants {
      if dark == nil && source.dark != nil { dark = source.dark }
      if highContrast == nil && source.highContrast != nil { highContrast = source.highContrast }
    }
    if let v = source.transparent { transparent = v }
    if let v = source.frameTheme { frameTheme = v }
    if let v = source.backdrop { backdrop = v }
    if let v = source.backdropFallbackColor { backdropFallbackColor = v }
    if let v = source.windowsBackdrop { windowsBackdrop = v }
    if let v = source.macOSBackdrop { macOSBackdrop = v }
    if let v = source.waylandBackdrop { waylandBackdrop = v }
    if let v = source.contentUnderTitlebar { contentUnderTitlebar = v }
  }

  private func ensureSlots() []Style? {
    if let existing = slots { return existing }
    let created = [SlotCount]Style?
    slots = created
    return created
  }

  private func slotAt(kind BlobKind) Style? {
    guard let table = slots else { return nil }
    let index = int32(kind)
    return index >= 0 && index < table.Length ? table[index] : nil
  }

  private func setSlot(kind BlobKind, value Style?) {
    CheckMutable()
    let index = int32(kind)
    guard let next = value else {
      if let table = slots { table[index] = nil }
      return
    }
    let table = ensureSlots()
    let existing = table[index]
    table[index] = existing == nil || Object.ReferenceEquals(existing, next) ? next : mergeStateStyle(existing, next)
  }

  private func ensureClasses() ThemeClassMap {
    if let existing = classes { return existing }
    let created = ThemeClassMap(this)
    classes = created
    return created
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
  public prop Classes IDictionary[string, Style] { get -> ensureClasses() }

  /// Assigns a named class style and returns this theme for fluent composition.
  /// @param name The class token name.
  /// @param style The style to apply when an element carries this class token.
  /// @returns This theme.
  public func SetClass(name string, style Style) Theme {
    ensureClasses()[name] = style
    return this
  }

  /// Gets or sets the dark variant selected by ThemeMode.Dark or dark system preferences.
  public prop Dark Theme? {
    get -> dark
    set { CheckMutable()
      clearResolvedVariants()
      dark = value }
  }
  /// Gets or sets the high-contrast variant selected when the host reports high-contrast preference.
  public prop HighContrast Theme? {
    get -> highContrast
    set { CheckMutable()
      clearResolvedVariants()
      highContrast = value }
  }

  /// Gets or sets fonts registered automatically when this theme is applied to a Window.
  public prop Fonts []?FontSource {
    get -> fonts == nil ? nil : copyFonts(fonts!!)
    set {
      CheckMutable()
      if let list = value {
        for item in list {
          if Object.ReferenceEquals(item, nil) { throw ArgumentNullException("Fonts") }
        }
        fonts = copyFonts(list)
      } else {
        fonts = nil
      }
    }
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

  /// Tries to read a named color value stored on this theme.
  /// @param key The color token key.
  /// @param value Receives the color value, or default when absent.
  /// @returns True when the key exists on this theme.
  public func TryGetColor(key string, out value Color) bool {
    if key != nil && customColors != nil {
      return customColors!!.TryGetValue(key, out value)
    }
    value = Color{}
    return false
  }

  /// Reads a named color value stored on this theme, or nil when absent.
  public func TryGetColor(key string) Color? ->
    TryGetColor(key, out var value) ? value : nil

  /// Reads a named color value stored on this theme, or returns fallback when absent.
  public func GetColor(key string, fallback Color = default(Color)) Color ->
    TryGetColor(key, out var value) ? value : fallback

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

  /// Tries to read a named numeric metric stored on this theme.
  /// @param key The metric token key.
  /// @param value Receives the metric value, or 0 when absent.
  /// @returns True when the key exists on this theme.
  public func TryGetMetric(key string, out value float64) bool {
    if key != nil && customMetrics != nil {
      return customMetrics!!.TryGetValue(key, out value)
    }
    value = 0.0
    return false
  }

  /// Reads a named numeric metric stored on this theme, or nil when absent.
  public func TryGetMetric(key string) float64? ->
    TryGetMetric(key, out var value) ? value : nil

  /// Reads a named numeric metric stored on this theme, or returns fallback when absent.
  public func GetMetric(key string, fallback float64 = 0.0) float64 ->
    TryGetMetric(key, out var value) ? value : fallback

  /// Gets or sets whether a Window using this theme requests per-pixel transparency before Open.
  public prop Transparent bool? {
    get -> transparent
    set { CheckMutable()
      transparent = value }
  }
  /// Gets or sets the native window frame theme applied when this theme is active on a Window.
  public prop FrameTheme SystemTheme? {
    get -> frameTheme
    set {
      CheckMutable()
      if let v = value {
        if !Enum.IsDefined[SystemTheme](v) { throw ArgumentOutOfRangeException("FrameTheme") }
      }
      frameTheme = value
    }
  }
  /// Gets or sets the native window backdrop applied when this theme is active on a Window.
  public prop Backdrop WindowBackdrop? {
    get -> backdrop
    set {
      CheckMutable()
      if let v = value {
        if v != WindowBackdrop.None && v != WindowBackdrop.Blur { throw ArgumentOutOfRangeException("Backdrop") }
      }
      backdrop = value
    }
  }
  /// Gets or sets the opaque fallback background used when requested backdrop blur is unavailable.
  public prop BackdropFallbackColor Color? {
    get -> backdropFallbackColor
    set {
      CheckMutable()
      if let v = value {
        if v.A != uint8(255) { throw ArgumentException("Backdrop fallback must be opaque", "BackdropFallbackColor") }
      }
      backdropFallbackColor = value
    }
  }
  /// Gets or sets Windows-only backdrop options applied when this theme is active on a Window.
  public prop WindowsBackdrop WindowsBackdropOptions? {
    get -> windowsBackdrop
    set { CheckMutable()
      windowsBackdrop = value }
  }
  /// Gets or sets macOS-only backdrop options applied when this theme is active on a Window.
  public prop MacOSBackdrop MacOSBackdropOptions? {
    get -> macOSBackdrop
    set { CheckMutable()
      macOSBackdrop = value }
  }
  /// Gets or sets Wayland-only backdrop options applied when this theme is active on a Window.
  public prop WaylandBackdrop WaylandBackdropOptions? {
    get -> waylandBackdrop
    set { CheckMutable()
      waylandBackdrop = value }
  }
  /// Gets or sets whether window content extends under the native titlebar when this theme is active.
  public prop ContentUnderTitlebar bool? {
    get -> contentUnderTitlebar
    set { CheckMutable()
      contentUnderTitlebar = value }
  }

  internal prop RawFonts []?FontSource { get -> fonts }

  private func materializeVariant(ref slot Theme?, baseTheme Theme, overlay Theme) Theme {
    if IsStyleFrozen && overlay.IsStyleFrozen {
      if let cached = slot { return cached }
    }
    let merged = Theme()
    merged.mergeBaseStyle(baseTheme)
    merged.mergeThemeFrom(baseTheme, false)
    merged.mergeBaseStyle(overlay)
    merged.mergeThemeFrom(overlay, false)
    if IsStyleFrozen && overlay.IsStyleFrozen {
      merged.FreezeStyle(typeof(Theme))
      slot = merged
    }
    return merged
  }

  private func mergeBaseStyle(source Theme) {
    base.BasedOn = source
  }

  internal func ResolveVariant(mode ThemeMode, platform SystemTheme, highContrastPref bool) Theme {
    let wantDark = mode == ThemeMode.Dark || (mode == ThemeMode.System && platform == SystemTheme.Dark)
    if !wantDark && !highContrastPref { return this }
    if wantDark && !highContrastPref {
      guard let d = dark else { return this }
      return materializeVariant(ref resolvedDark, this, d)
    }
    if !wantDark && highContrastPref {
      guard let hc = highContrast else { return this }
      return materializeVariant(ref resolvedHighContrast, this, hc)
    }
    if let d = dark {
      let darkResolved = materializeVariant(ref resolvedDark, this, d)
      if let dhc = d.highContrast {
        return materializeVariant(ref resolvedDarkHighContrast, darkResolved, dhc)
      }
      if let hc = highContrast {
        return materializeVariant(ref resolvedDarkHighContrast, darkResolved, hc)
      }
      return darkResolved
    }
    if let hc = highContrast {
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
    if let classMap = classes {
      let lookup = classMap.Map.GetAlternateLookup[ReadOnlySpan[char]]()
      if lookup.TryGetValue(name, out var found) {
        style = found
        return true
      }
    }
    style = nil
    return false
  }

  internal prop HasClasses bool { get -> classes != nil && classes!!.Map.Count > 0 }

  private func computeScopedRootEntries() {
    if scopedRootComputed { return }
    scopedRootComputed = true
    guard let list = Entries() else { return }
    var inherited StyleEntries? = nil
    var scrollbars StyleEntries? = nil
    var cursor = list.Cursor()
    while cursor.MoveNext() {
      let entry = cursor.Current
      if isScopedThemeInheritedField(entry.Field) {
        let target = inherited ?? StyleEntries()
        inherited = target
        target.Add(entry)
      } else if isScopedThemeScrollbarField(entry.Field) {
        let target = scrollbars ?? StyleEntries()
        scrollbars = target
        target.Add(entry)
        if entry.Field == StyleField.ScrollbarX || entry.Field == StyleField.ScrollbarY {
          if entry.Payload != nil { target.MarkScrollbar() }
        }
      }
    }
    scopedInheritedEntries = inherited
    scopedScrollbarEntries = scrollbars
  }

  internal func ScopedInheritedEntries() StyleEntries? {
    computeScopedRootEntries()
    return scopedInheritedEntries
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

private func isScopedThemeInheritedField(field StyleField) bool ->
  field is StyleField.SelectionColor or StyleField.PlaceholderColor
    or StyleField.CaretColor or StyleField.LineNumberColor or StyleField.CurrentLineColor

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

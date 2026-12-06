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
        Map[key] = owner.mergeSlot(existing, value)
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

    /// Reads the window's resolved active theme without subscribing or checking subtree scopes.
    /// @param window The owner-thread window.
    /// @returns The window's resolved Theme, or nil when unthemed.
    /// @exception ArgumentNullException when window is nil.
    /// @exception InvalidOperationException when called off the window's owner thread.
    public func Read(window Window) Theme? {
      if Object.ReferenceEquals(window, nil) { throw ArgumentNullException("window") }
      window.RequireContextThread()
      return window.EffectiveTheme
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

  private var containerSlot Style?
  private var rowSlot Style?
  private var columnSlot Style?
  private var buttonSlot Style?
  private var textSlot Style?
  private var textEntrySlot Style?
  private var textEditorSlot Style?
  private var shapeSlot Style?
  private var imageSlot Style?
  private var virtualSlot Style?
  private var portalSlot Style?
  private var classes ThemeClassMap?
  private var dark Theme?
  private var highContrast Theme?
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
  }

  internal override func FreezeStyle(owner Type, depth int32 = 0) {
    if IsStyleFrozen { return }
    base.FreezeStyle(owner, depth)
    containerSlot?.FreezeStyle(owner, depth)
    rowSlot?.FreezeStyle(owner, depth)
    columnSlot?.FreezeStyle(owner, depth)
    buttonSlot?.FreezeStyle(owner, depth)
    textSlot?.FreezeStyle(owner, depth)
    textEntrySlot?.FreezeStyle(owner, depth)
    textEditorSlot?.FreezeStyle(owner, depth)
    shapeSlot?.FreezeStyle(owner, depth)
    imageSlot?.FreezeStyle(owner, depth)
    virtualSlot?.FreezeStyle(owner, depth)
    portalSlot?.FreezeStyle(owner, depth)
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
      base.BasedOn = value
      guard let source = value as Theme? else { return }
      if let s = source.containerSlot { containerSlot = mergeSlot(containerSlot, s) }
      if let s = source.rowSlot { rowSlot = mergeSlot(rowSlot, s) }
      if let s = source.columnSlot { columnSlot = mergeSlot(columnSlot, s) }
      if let s = source.buttonSlot { buttonSlot = mergeSlot(buttonSlot, s) }
      if let s = source.textSlot { textSlot = mergeSlot(textSlot, s) }
      if let s = source.textEntrySlot { textEntrySlot = mergeSlot(textEntrySlot, s) }
      if let s = source.textEditorSlot { textEditorSlot = mergeSlot(textEditorSlot, s) }
      if let s = source.shapeSlot { shapeSlot = mergeSlot(shapeSlot, s) }
      if let s = source.imageSlot { imageSlot = mergeSlot(imageSlot, s) }
      if let s = source.virtualSlot { virtualSlot = mergeSlot(virtualSlot, s) }
      if let s = source.portalSlot { portalSlot = mergeSlot(portalSlot, s) }
      if let srcClasses = source.classes {
        let dst = ensureClasses()
        for pair in srcClasses.Map {
          if dst.Map.TryGetValue(pair.Key, out var existing) {
            dst.Map[pair.Key] = mergeSlot(existing, pair.Value)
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
        fonts = copyFonts(srcFonts)
      }
      if dark == nil && source.dark != nil { dark = source.dark }
      if highContrast == nil && source.highContrast != nil { highContrast = source.highContrast }
      if let v = source.transparent { transparent = v }
      if let v = source.frameTheme { frameTheme = v }
      if let v = source.backdrop { backdrop = v }
      if let v = source.backdropFallbackColor { backdropFallbackColor = v }
      if let v = source.windowsBackdrop { windowsBackdrop = v }
      if let v = source.macOSBackdrop { macOSBackdrop = v }
      if let v = source.waylandBackdrop { waylandBackdrop = v }
      if let v = source.contentUnderTitlebar { contentUnderTitlebar = v }
    }
  }

  internal func mergeSlot(existing Style?, incoming Style) Style {
    if let prior = existing {
      let merged = Style(prior)
      merged.BasedOn = incoming
      return merged
    }
    return incoming.IsStyleFrozen ? incoming : Style(incoming)
  }

  private func assignSlot(existing Style?, value Style?) Style? {
    CheckMutable()
    guard let next = value else { return nil }
    if existing == nil || Object.ReferenceEquals(existing, next) { return next }
    return mergeSlot(existing, next)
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
    get -> containerSlot
    set -> containerSlot = assignSlot(containerSlot, value)
  }
  /// Gets or sets the style applied to Row elements in this theme scope.
  public prop Row Style? {
    get -> rowSlot
    set -> rowSlot = assignSlot(rowSlot, value)
  }
  /// Gets or sets the style applied to Column elements in this theme scope.
  public prop Column Style? {
    get -> columnSlot
    set -> columnSlot = assignSlot(columnSlot, value)
  }
  /// Gets or sets the style applied to Button elements in this theme scope.
  public prop Button Style? {
    get -> buttonSlot
    set -> buttonSlot = assignSlot(buttonSlot, value)
  }
  /// Gets or sets the style applied to Text elements in this theme scope.
  public prop Text Style? {
    get -> textSlot
    set -> textSlot = assignSlot(textSlot, value)
  }
  /// Gets or sets the style applied to TextEntry elements in this theme scope.
  public prop TextEntry Style? {
    get -> textEntrySlot
    set -> textEntrySlot = assignSlot(textEntrySlot, value)
  }
  /// Gets or sets the style applied to TextEditor elements in this theme scope.
  public prop TextEditor Style? {
    get -> textEditorSlot
    set -> textEditorSlot = assignSlot(textEditorSlot, value)
  }
  /// Gets or sets the style applied to Shape elements in this theme scope.
  public prop Shape Style? {
    get -> shapeSlot
    set -> shapeSlot = assignSlot(shapeSlot, value)
  }
  /// Gets or sets the style applied to Image elements in this theme scope.
  public prop Image Style? {
    get -> imageSlot
    set -> imageSlot = assignSlot(imageSlot, value)
  }
  /// Gets or sets the style applied to Virtual elements in this theme scope.
  public prop Virtual Style? {
    get -> virtualSlot
    set -> virtualSlot = assignSlot(virtualSlot, value)
  }
  /// Gets or sets the style applied to Portal elements in this theme scope.
  public prop Portal Style? {
    get -> portalSlot
    set -> portalSlot = assignSlot(portalSlot, value)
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
      dark = value }
  }
  /// Gets or sets the high-contrast variant selected when the host reports high-contrast preference.
  public prop HighContrast Theme? {
    get -> highContrast
    set { CheckMutable()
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
        if v.A != 1.0F { throw ArgumentException("Backdrop fallback must be opaque", "BackdropFallbackColor") }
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

  internal func ResolveVariant(mode ThemeMode, platform SystemTheme, highContrastPref bool) Theme {
    var current = this
    let wantDark = mode == ThemeMode.Dark || (mode == ThemeMode.System && platform == SystemTheme.Dark)
    if wantDark {
      if let d = current.dark { current = d }
    }
    if highContrastPref {
      if let hc = current.highContrast { current = hc }
      else if let hc = highContrast { current = hc }
    }
    return current
  }

  internal func SlotFor(kind BlobKind) Style? -> switch kind {
    case BlobKind.Container: containerSlot
    case BlobKind.Row: rowSlot
    case BlobKind.Column: columnSlot
    case BlobKind.Button: buttonSlot
    case BlobKind.Text: textSlot
    case BlobKind.TextEntry: textEntrySlot
    case BlobKind.TextEditor: textEditorSlot
    case BlobKind.Shape: shapeSlot
    case BlobKind.Image: imageSlot
    case BlobKind.Virtual: virtualSlot
    case BlobKind.Portal: portalSlot
    case _: nil
  }

  internal func TryGetClass(name string, out style Style?) bool {
    if let classMap = classes {
      if classMap.Map.TryGetValue(name, out var found) {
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
    or StyleField.ScrollbarVisibilityX or StyleField.ScrollbarVisibilityY

internal sealed class ThemeScopeDeclaration : CellElement {
  internal prop DeclaredTheme Theme? { get; init; }
  internal prop Transition ((float64, float64, float64) -> Simulation)? { get; init; }
  internal prop Builder () -> Blob { get; init; }
  internal prop ScopeCallbackOwner Cell? { get -> CallbackOwner }

  internal override func CreateCell() Cell -> ThemeScopeProvider()

  internal override func ApplyInput(cell Cell) {
    if let provider = cell as ThemeScopeProvider {
      provider.SetDeclaration(this)
    }
  }
}

internal sealed class ThemeScopeProvider : Cell {
  private var declaration ThemeScopeDeclaration?

  internal prop DeclaredTheme Theme? { get -> declaration?.DeclaredTheme }
  internal prop Transition ((float64, float64, float64) -> Simulation)? { get -> declaration?.Transition }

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
    let resolved Theme? = if let t = declared {
      let mode = contextWindow?.ThemeMode ?? ThemeMode.System
      let platform = contextWindow?.Preferences.Theme ?? SystemTheme.Unknown
      let hc = contextWindow?.Preferences.HighContrast == true
      t.ResolveVariant(mode, platform, hc)
    } else {
      nil
    }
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
      CallbackCell: input.ScopeCallbackOwner,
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

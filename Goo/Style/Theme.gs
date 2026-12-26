package Goo

import System
import System.Collections
import System.Collections.Generic
import System.Threading

/// Identifies a typed token stored on a Theme independently of other keys of the same type.
/// @typeparam T The token value type.
public class ThemeKey[T any] {
  internal let Id int32 = Theme.nextKeyId()
  private let name string = ""
  private let defaultValue T = default(T)

  /// Creates a theme key whose default value is the default of T.
  public init() { }
  /// Creates a theme key with an explicit fallback value used when absent from a Theme.
  /// @param defaultValue The fallback value returned when this key is not set on a Theme.
  public init(defaultValue T) { this.defaultValue = defaultValue }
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

/// Selects how a Window resolves light and dark variants of a Theme.
public enum ThemeMode {
  /// Follows the operating system light or dark preference.
  System;
  /// Uses the base light variant.
  Light;
  /// Uses the Dark variant when defined, falling back to the base theme.
  Dark;
}

internal sealed class ThemeClassMap(owner Theme) : IDictionary[string, Style] {
  internal let Map Dictionary[string, Style] = Dictionary[string, Style](StringComparer.Ordinal)
  internal let Removed HashSet[string] = HashSet[string](StringComparer.Ordinal)
  private func eff() Dictionary[string, Style] -> owner.EffectiveClassMap()
  private func val(k string, v Style) {
    owner.CheckMutable()
    if String.IsNullOrWhiteSpace(k) { throw ArgumentException("Class name must not be empty", "key") }
    ArgumentNullException.ThrowIfNull(v, "value")
  }

  public prop Count int32 { get -> eff().Count }
  public prop IsReadOnly bool { get -> owner.IsStyleFrozen }
  public prop Keys ICollection[string] { get -> eff().Keys }
  public prop Values ICollection[Style] { get -> eff().Values }
  public prop this[key string] Style {
    get -> eff()[key]
    set {
      val(key, value)
      Map[key] = value
      Removed.Remove(key)
      owner.InvalidateMergedClasses()
    }
  }

  public func Add(key string, value Style) {
    val(key, value)
    Map.Add(key, value)
    Removed.Remove(key)
    owner.InvalidateMergedClasses()
  }
  public func Add(item KeyValuePair[string, Style]) { Add(item.Key, item.Value) }
  public func Clear() {
    owner.CheckMutable()
    Removed.UnionWith(eff().Keys)
    Map.Clear()
    owner.InvalidateMergedClasses()
  }
  public func Contains(item KeyValuePair[string, Style]) bool ->
    eff().TryGetValue(item.Key, out var cur) && Object.ReferenceEquals(cur, item.Value)
  public func ContainsKey(key string) bool -> eff().ContainsKey(key)
  public func CopyTo(array []KeyValuePair[string, Style], arrayIndex int32) {
    cast[ICollection[KeyValuePair[string, Style]]](eff()).CopyTo(array, arrayIndex)
  }
  public func Remove(key string) bool {
    owner.CheckMutable()
    if !ContainsKey(key) { return false }
    Map.Remove(key)
    Removed.Add(key)
    owner.InvalidateMergedClasses()
    return true
  }
  public func Remove(item KeyValuePair[string, Style]) bool -> Contains(item) && Remove(item.Key)
  public func TryGetValue(key string, out value Style) bool -> eff().TryGetValue(key, out value)
  public func GetEnumerator() IEnumerator[KeyValuePair[string, Style]] -> eff().GetEnumerator()
  func (IEnumerable) GetEnumerator() IEnumerator -> eff().GetEnumerator()
}

private func mergeTS(ex Style?, inc Style, freeze bool) Style {
  let r = ex == nil || Object.ReferenceEquals(ex, inc) ? inc : mergeStateStyle(ex, inc)
  if freeze { r.FreezeStyle(typeof(Theme)) }
  return r
}

private func cloneOrMerge(ex Style?, inc Style) Style ->
  mergeStateStyle(Object.ReferenceEquals(ex, inc) ? nil : ex, inc)

private func copyDict[K, V](src Dictionary[K, V]?, dst Dictionary[K, V]) {
  if let s = src { for p in s { dst[p.Key] = p.Value } }
}

private func freezeArr(a []?Style?, owner Type, depth int32) {
  if let items = a { for s in items { s?.FreezeStyle(owner, depth) } }
}

private func freezeDict(d Dictionary[string, Style]?, owner Type, depth int32) {
  if let m = d { for p in m { p.Value.FreezeStyle(owner, depth) } }
}

/// Defines a cascading visual theme rooted on a Window or subtree element.
/// Top-level Style declarations apply to the theme root and inherit down the tree.
/// Per-primitive slots and named Classes style matching descendants below inline overrides.
public open class Theme : Style {
  shared {
    private var keyCounter int32
    internal func nextKeyId() int32 -> Interlocked.Increment(ref keyCounter)
    internal let ThemeContextKey Context[Theme?] = Context[Theme?](nil)
    internal let ThemeVariantEpochKey Context[int32] = Context[int32](0)

    /// Reads the nearest active resolved theme during a Cell build or virtual callback, or nil when unthemed or outside a build.
    /// Records the active Cell or Virtual owner as a dependent so it rebuilds when the active theme or mode changes.
    /// @returns The active resolved Theme, or nil when unthemed or called outside an owned build.
    public func Read() Theme? ->
      ContextEnvironment.HasActiveBuildScope() ? ThemeContextKey.Read() : nil

    /// Applies a theme to the element returned by build. Nil keeps the surrounding theme.
    public func Scope(theme Theme?, build () -> Blob,
      transition ((float64, float64, float64) -> Simulation)? = nil, key string? = nil) Blob {
      ArgumentNullException.ThrowIfNull(build, "build")
      theme?.FreezeStyle(typeof(Theme))
      return ThemeScopeDeclaration{
        CellType: typeof(ThemeScopeProvider), Key: key, DeclaredTheme: theme,
        Transition: transition, Builder: build,
      }
    }
  }

  private const SlotCount int32 = int32(BlobKind.Svg) + 1
  private var baseTheme Theme?
  private var ownSlots []?Style?
  private var mergedSlots []?Style?
  private var ownClasses ThemeClassMap?
  private var mergedClasses Dictionary[string, Style]?
  private var dark Theme?
  private var highContrast Theme?
  private var resolvedDark Theme?
  private var resolvedHighContrast Theme?
  private var resolvedDarkHC Theme?
  private var fonts []?FontSource
  private var effectiveFonts []?FontSource
  private var customColors Dictionary[string, Color]?
  private var customMetrics Dictionary[string, float64]?
  private var customTokens Dictionary[int32, object?]?
  private var backdrop WindowBackdrop?
  private var backdropFallback Color?
  private var contentUnderTitlebar bool?
  private var scopedSb StyleEntries?
  private var scopedRootComputed bool

  /// Creates an empty theme.
  public init() : base() { }

  /// Creates a theme initialized by deep-merging declarations, primitive slots, and classes from another theme.
  /// @param basedOn The base theme to inherit from.
  public init(basedOn Theme) : base() {
    ArgumentNullException.ThrowIfNull(basedOn, "basedOn")
    BasedOn = basedOn
  }

  internal override func onEntriesMutated() {
    scopedSb = nil
    scopedRootComputed = false
    clearResolved()
  }

  internal func InvalidateMergedClasses() {
    mergedClasses = nil
    clearResolved()
  }

  private func clearResolved() {
    resolvedDark = nil
    resolvedHighContrast = nil
    resolvedDarkHC = nil
  }

  private func setMut[T any](ref s T, v T) {
    CheckMutable()
    s = v
  }

  internal override func FreezeStyle(owner Type, depth int32 = 0) {
    if IsStyleFrozen { return }
    base.FreezeStyle(owner, depth)
    baseTheme?.FreezeStyle(owner, depth)
    freezeArr(ownSlots, owner, depth)
    freezeArr(mergedSlots, owner, depth)
    freezeDict(ownClasses?.Map, owner, depth)
    freezeDict(mergedClasses, owner, depth)
    dark?.FreezeStyle(owner, depth)
    highContrast?.FreezeStyle(owner, depth)
  }

  /// Gets or sets the base Style or Theme whose declarations, slots, classes, and tokens apply beneath this theme's own values.
  public override prop BasedOn Style? {
    get -> base.BasedOn
    set {
      CheckMutable()
      base.BasedOn = value
      mergedSlots = nil
      mergedClasses = nil
      effectiveFonts = nil
      baseTheme = if let src = value as Theme? {
        if src.IsStyleFrozen { src } else {
          let copy = Theme()
          copy.storage.AppendEntriesFrom(src)
          copy.copyOverlayFrom(src, true)
          copy
        }
      } else { nil }
    }
  }

  private func copyOverlayFrom(src Theme, includeVariants bool) {
    for i in 0 ... SlotCount {
      if let s = src.slot(BlobKind(i)) {
        let tbl = ownSlots ??= [SlotCount]Style?
        tbl[i] = cloneOrMerge(tbl[i], s)
      }
    }
    copyRemovedClassesFrom(src)
    if src.HasClasses {
      let dst = (ownClasses ??= ThemeClassMap(this)).Map
      for p in src.EffectiveClassMap() {
        dst[p.Key] = cloneOrMerge(dst.TryGetValue(p.Key, out var ex) ? ex : nil, p.Value)
      }
    }
    copyCustomDataFrom(src)
    if let sf = src.RawFonts { fonts = concatFonts(fonts ?? Array.Empty[FontSource](), sf) }
    if includeVariants {
      if let d = src.Dark { dark = d }
      if let hc = src.HighContrast { highContrast = hc }
    }
    if let v = src.Backdrop { backdrop = v }
    if let v = src.BackdropFallbackColor { backdropFallback = v }
    if let v = src.ContentUnderTitlebar { contentUnderTitlebar = v }
    mergedSlots = nil
    mergedClasses = nil
    effectiveFonts = nil
  }

  private func copyRemovedClassesFrom(src Theme) {
    if let bt = src.baseTheme { copyRemovedClassesFrom(bt) }
    if let own = src.ownClasses && own.Removed.Count != 0 {
      let dst = ownClasses ??= ThemeClassMap(this)
      for key in own.Removed {
        dst.Map.Remove(key)
        dst.Removed.Add(key)
      }
    }
  }

  private func copyCustomDataFrom(src Theme) {
    if let bt = src.baseTheme { copyCustomDataFrom(bt) }
    if src.customColors != nil {
      copyDict(src.customColors, customColors ??= Dictionary[string, Color](StringComparer.Ordinal))
    }
    if src.customMetrics != nil {
      copyDict(src.customMetrics, customMetrics ??= Dictionary[string, float64](StringComparer.Ordinal))
    }
    if src.customTokens != nil { copyDict(src.customTokens, customTokens ??= Dictionary[int32, object?]()) }
  }

  private func slot(kind BlobKind) Style? {
    let idx = int32(kind)
    if idx < 0 || idx >= SlotCount { return nil }
    let own = ownSlots != nil ? ownSlots!![idx] : nil
    guard let baseSlot = baseTheme?.slot(kind) else { return own }
    if own == nil { return baseSlot }
    if let cache = mergedSlots && cache[idx] != nil { return cache[idx] }
    let merged = mergeTS(baseSlot, own, IsStyleFrozen)
    (mergedSlots ??= [SlotCount]Style?)[idx] = merged
    return merged
  }

  private func setS(kind BlobKind, value Style?) {
    CheckMutable()
    mergedSlots = nil
    (ownSlots ??= [SlotCount]Style?)[int32(kind)] = value
  }

  internal func EffectiveClassMap() Dictionary[string, Style] {
    if baseTheme == nil { return (ownClasses ??= ThemeClassMap(this)).Map }
    if let cached = mergedClasses { return cached }
    let comb = Dictionary[string, Style](StringComparer.Ordinal)
    if baseTheme!!.HasClasses { copyDict(baseTheme!!.EffectiveClassMap(), comb) }
    if let own = ownClasses {
      for key in own.Removed { comb.Remove(key) }
      for p in own.Map {
        comb[p.Key] = mergeTS(comb.TryGetValue(p.Key, out var ex) ? ex : nil, p.Value, IsStyleFrozen)
      }
    }
    mergedClasses = comb
    return comb
  }

  private func tryGetToken(id int32, out value object?) bool {
    if let tokens = customTokens && tokens.TryGetValue(id, out value) { return true }
    if let bt = baseTheme { return bt.tryGetToken(id, out value) }
    value = nil
    return false
  }

  /// Gets or sets the style applied to Container elements in this theme scope.
  public prop Container Style? { get -> slot(BlobKind.Container) set -> setS(BlobKind.Container, value) }
  /// Gets or sets the style applied to Button elements in this theme scope.
  public prop Button Style? { get -> slot(BlobKind.Button) set -> setS(BlobKind.Button, value) }
  /// Gets or sets the style applied to Text elements in this theme scope.
  public prop Text Style? { get -> slot(BlobKind.Text) set -> setS(BlobKind.Text, value) }
  /// Gets or sets the style applied to TextEntry elements in this theme scope.
  public prop TextEntry Style? { get -> slot(BlobKind.TextEntry) set -> setS(BlobKind.TextEntry, value) }
  /// Gets or sets the style applied to TextEditor elements in this theme scope.
  public prop TextEditor Style? { get -> slot(BlobKind.TextEditor) set -> setS(BlobKind.TextEditor, value) }
  /// Gets or sets the style applied to Shape elements in this theme scope.
  public prop Shape Style? { get -> slot(BlobKind.Shape) set -> setS(BlobKind.Shape, value) }
  /// Gets or sets the style applied to Svg elements in this theme scope.
  public prop Svg Style? { get -> slot(BlobKind.Svg) set -> setS(BlobKind.Svg, value) }
  /// Gets or sets the style applied to Image elements in this theme scope.
  public prop Image Style? { get -> slot(BlobKind.Image) set -> setS(BlobKind.Image, value) }
  /// Gets or sets the style applied to GpuSurface elements in this theme scope.
  public prop GpuSurface Style? { get -> slot(BlobKind.GpuSurface) set -> setS(BlobKind.GpuSurface, value) }
  /// Gets or sets the style applied to Virtual elements in this theme scope.
  public prop Virtual Style? { get -> slot(BlobKind.Virtual) set -> setS(BlobKind.Virtual, value) }
  /// Gets or sets the style applied to Portal elements in this theme scope.
  public prop Portal Style? { get -> slot(BlobKind.Portal) set -> setS(BlobKind.Portal, value) }

  /// Gets the map of named class styles matched against space-separated Blob.Class tokens.
  public prop Classes IDictionary[string, Style] { get -> ownClasses ??= ThemeClassMap(this) }

  /// Assigns a named class style and returns this theme for fluent composition.
  /// @param name The class token name.
  /// @param style The style to apply when an element carries this class token.
  /// @returns This theme.
  public func SetClass(name string, style Style) Theme {
    (ownClasses ??= ThemeClassMap(this))[name] = style
    return this
  }

  /// Gets or sets the dark variant selected by ThemeMode.Dark or dark system preferences.
  public prop Dark Theme? { get -> dark ?? baseTheme?.Dark set -> setMut(ref dark, value) }
  /// Gets or sets the high-contrast variant selected when the host reports high-contrast preference.
  public prop HighContrast Theme? {
    get -> highContrast ?? baseTheme?.HighContrast set -> setMut(ref highContrast, value) }

  /// Gets or sets fonts registered automatically when this theme is applied to a Window.
  public prop Fonts IReadOnlyList[FontSource]? {
    get -> if let r = RawFonts { Array.AsReadOnly[FontSource](r) } else { nil }
    set {
      CheckMutable()
      effectiveFonts = nil
      if let list = value {
        let copy = [list.Count]FontSource
        for i in 0 ... list.Count {
          ArgumentNullException.ThrowIfNull(list[i], "Fonts")
          copy[i] = list[i]
        }
        fonts = copy
      } else { fonts = nil }
    }
  }

  /// Reads a typed token value stored on this theme, or returns key.Default when absent.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @returns The stored value or key.Default when absent.
  public func Get[T any](key ThemeKey[T]) T {
    ArgumentNullException.ThrowIfNull(key, "key")
    return Get(key, key.Default)
  }
  /// Reads a typed token value stored on this theme, or returns fallback when absent.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @param fallback The fallback value returned when absent.
  /// @returns The stored value or fallback when absent.
  public func Get[T any](key ThemeKey[T], fallback T) T {
    ArgumentNullException.ThrowIfNull(key, "key")
    return tryGetToken(key.Id, out var raw) ? cast[T](raw) : fallback
  }
  /// Reports whether this theme or its base theme defines a value for key.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @returns True when key is present.
  public func Has[T any](key ThemeKey[T]) bool {
    ArgumentNullException.ThrowIfNull(key, "key")
    return tryGetToken(key.Id, out _)
  }
  /// Returns a derived mutable theme based on this theme with key set to value.
  /// Safe to call on a frozen theme returned by Theme.Read.
  /// @typeparam T The token value type.
  /// @param key The typed theme key.
  /// @param value The token value to associate with key.
  /// @returns A new derived Theme carrying the updated token.
  public func With[T any](key ThemeKey[T], value T) Theme {
    ArgumentNullException.ThrowIfNull(key, "key")
    let derived = Theme(this)
    (derived.customTokens ??= Dictionary[int32, object?]())[key.Id] = value
    return derived
  }

  private func setNamed[T any](ref dict Dictionary[string, T]?, key string, v T, msg string) Theme {
    CheckMutable()
    if String.IsNullOrWhiteSpace(key) { throw ArgumentException(msg, "key") }
    (dict ??= Dictionary[string, T](StringComparer.Ordinal))[key] = v
    return this
  }

  /// Stores a named color value on this theme and returns this theme for fluent composition.
  /// @param key The color token key.
  /// @param value The color value.
  /// @returns This theme.
  public func SetColor(key string, value Color) Theme ->
    setNamed(ref customColors, key, value, "Color key must not be empty")
  /// Reads a named color value stored on this theme, or nil when absent.
  /// @param key The color token key.
  /// @returns The color value, or nil when absent.
  public func GetColor(key string) Color? ->
    key == nil ? nil
      : (customColors != nil && customColors!!.TryGetValue(key, out var v) ? v : baseTheme?.GetColor(key))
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
    if !Double.IsFinite(value) { throw ArgumentOutOfRangeException("value") }
    return setNamed(ref customMetrics, key, value, "Metric key must not be empty")
  }
  /// Reads a named numeric metric stored on this theme, or nil when absent.
  /// @param key The metric token key.
  /// @returns The numeric metric value, or nil when absent.
  public func GetMetric(key string) float64? ->
    key == nil ? nil
      : (customMetrics != nil && customMetrics!!.TryGetValue(key, out var v) ? v : baseTheme?.GetMetric(key))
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
      if let v = value && !(v is WindowBackdrop.Opaque or WindowBackdrop.Transparent
        or WindowBackdrop.Blurred or WindowBackdrop.Mica) { throw ArgumentOutOfRangeException("Backdrop") }
      backdrop = value
    }
  }
  /// Gets or sets the opaque fallback background used when requested backdrop blur is unavailable.
  public prop BackdropFallbackColor Color? {
    get -> backdropFallback ?? baseTheme?.BackdropFallbackColor
    set {
      CheckMutable()
      if let v = value && v.A != uint8(255) {
        throw ArgumentException("Backdrop fallback must be opaque", "BackdropFallbackColor")
      }
      backdropFallback = value
    }
  }
  /// Gets or sets whether window content extends under the native titlebar when this theme is active.
  public prop ContentUnderTitlebar bool? {
    get -> contentUnderTitlebar ?? baseTheme?.ContentUnderTitlebar
    set -> setMut(ref contentUnderTitlebar, value)
  }

  internal prop RawFonts []?FontSource {
    get {
      let bf = baseTheme?.RawFonts
      return bf == nil ? fonts : (fonts == nil ? bf : (effectiveFonts ??= concatFonts(bf, fonts!!)))
    }
  }

  private func materialize(ref s Theme?, baseT Theme, overlay Theme) Theme {
    let cache = IsStyleFrozen && overlay.IsStyleFrozen
    if cache && s != nil { return s }
    let merged = Theme(baseT)
    merged.storage.AppendEntriesFrom(overlay)
    merged.copyOverlayFrom(overlay, false)
    if cache {
      merged.FreezeStyle(typeof(Theme))
      s = merged
    }
    return merged
  }

  internal func ResolveVariant(mode ThemeMode, platform SystemTheme?, hcPref bool) Theme {
    let wantDark = mode == ThemeMode.Dark || (mode == ThemeMode.System && (platform ?? SystemTheme.Light) == SystemTheme.Dark)
    if !wantDark && !hcPref { return this }
    let hc = hcPref ? HighContrast : nil
    if let darkVar = wantDark ? Dark : nil {
      let darkRes = materialize(ref resolvedDark, this, darkVar)
      return if let hcO = hcPref ? (darkVar.HighContrast ?? hc) : nil {
        materialize(ref resolvedDarkHC, darkRes, hcO)
      } else { darkRes }
    }
    return if let hcVar = hc { materialize(ref resolvedHighContrast, this, hcVar) } else { this }
  }

  internal func ResolveFor(owner Window?) Theme ->
    ResolveVariant(owner?.ThemeModeInternal ?? ThemeMode.System,
      owner?.Preferences.Theme, owner?.Preferences.HighContrast == true)

  internal func SlotFor(kind BlobKind) Style? -> slot(kind)

  internal func TryGetClass(name ReadOnlySpan[char], out style Style?) bool {
    if HasClasses
      && EffectiveClassMap().GetAlternateLookup[ReadOnlySpan[char]]().TryGetValue(name, out var f) {
      style = f
      return true
    }
    style = nil
    return false
  }

  internal prop HasClasses bool {
    get -> (ownClasses != nil && ownClasses!!.Map.Count > 0)
      || (baseTheme != nil && baseTheme!!.HasClasses)
  }

  internal func ScopedScrollbarEntries() StyleEntries? {
    if scopedRootComputed { return scopedSb }
    scopedRootComputed = true
    scopedSb = pick(isScrollbar)
    return scopedSb
  }

  internal func InheritedEntries() StyleEntries? -> pick((f StyleField) -> inheritable(f) || isScrollbar(f))

  private func pick(keep Func[StyleField, bool]) StyleEntries? {
    guard let list = Entries() else { return nil }
    var found StyleEntries?
    var c = list.Cursor()
    while c.MoveNext() { if keep(c.Current.Field) { (found ??= StyleEntries()).Add(c.Current) } }
    return found
  }
}

private func concatFonts(a []FontSource, b []FontSource) []FontSource {
  let r = [a.Length + b.Length]FontSource
  Array.Copy(a, 0, r, 0, a.Length)
  Array.Copy(b, 0, r, a.Length, b.Length)
  return r
}

internal sealed class ThemeScopeDeclaration : CellElement {
  internal prop DeclaredTheme Theme? { get; init; }
  internal prop Transition ((float64, float64, float64) -> Simulation)? { get; init; }
  internal prop Builder () -> Blob { get; init; }

  internal override func CreateCell() Cell -> ThemeScopeProvider()
  internal override func ApplyCellInput(cell Cell) {
    if cell is ThemeScopeProvider { cell.SetDeclaration(this) }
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

  private func provide(theme Theme, reader ContextReader) ContextFrame {
    if (theme.Dark != nil || theme.HighContrast != nil) && contextWindow != nil {
      let _ = Theme.ThemeVariantEpochKey.Read()
    }
    let resolved = theme.ResolveFor(contextWindow)
    contextWindow?.RegisterThemeFonts(resolved)
    let frame = if let ex = reader.Provider as ContextValue[Theme?]? && ex.Key == Theme.ThemeContextKey {
      ex
    } else {
      reader.Provider?.Clear()
      let f = ContextValue[Theme?](Theme.ThemeContextKey, resolved, true)
      reader.Provider = f
      f
    }
    frame.Owner = contextWindow
    frame.Stage(incomingContext, resolved)
    return frame
  }

  override func Build() Blob {
    let input = declaration!!
    let reader = EnsureContextReader()
    let frame ContextFrame? = if let theme = input.DeclaredTheme { provide(theme, reader) } else {
      reader.Provider?.Clear()
      reader.Provider = nil
      incomingContext
    }
    outgoingContext = frame
    reader.Frame = frame
    let prev = ContextEnvironment.Enter(ContextEnvironment{
      Window: contextWindow, Frame: frame, Reader: reader, CallbackCell: input.CallbackOwner,
    })
    try {
      return input.Builder() ?? throw InvalidOperationException("Theme.Scope builder returned nil")
    } finally { ContextEnvironment.Current = prev }
  }
}

private func isScrollbar(f StyleField) bool -> f is StyleField.ScrollbarX or StyleField.ScrollbarY

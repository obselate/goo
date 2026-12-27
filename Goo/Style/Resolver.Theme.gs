package Goo

import System
import System.Collections.Generic

internal sealed class ThemeSimulationDriver {
  private let sim Simulation
  private var elapsed float64
  private var lastPass int64
  internal var Progress float64
  internal var IsDone bool

  internal init(factory (float64, float64, float64) -> Simulation) {
    let s = factory(0.0, 1.0, 0.0)
    if Object.ReferenceEquals(s, nil) {
      throw InvalidOperationException("ThemeTransition simulation factory returned nil")
    }
    sim = s
    IsDone = s.Done(TimeSpan.Zero)
    Progress = IsDone ? 1.0 : s.Position(TimeSpan.Zero)
  }

  internal func AdvanceForPass(pass int64, dt float64, reduced bool) {
    if IsDone || lastPass == pass { return }
    lastPass = pass
    let scale = Motion.TimeScale
    if reduced || scale <= 0.0 {
      Progress = 1.0
      IsDone = true
      return
    }
    elapsed += dt * scale
    let span = secondsToTimeSpan(elapsed)
    IsDone = sim.Done(span)
    Progress = IsDone ? 1.0 : sim.Position(span)
  }
}

internal partial class Resolver {
  private let cascadeStyles List[Style] = List[Style]()
  private let layers []List[StyleEntries] = []List[StyleEntries]{
    List[StyleEntries](), List[StyleEntries](), List[StyleEntries](),
    List[StyleEntries](), List[StyleEntries](),
  }
  private let layerSuffixMasks List[StyleMask] = List[StyleMask]()
  private var advancePass int64
  private var activeThemeCut bool
  private var activeThemeDriver ThemeSimulationDriver?
  internal var ThemeScopeCount int32

  internal func ApplyThemeChange(root Node, cut bool, driver ThemeSimulationDriver?) {
    invalidateThemeNodes(root, true, cut, driver, false)
  }

  internal func ApplySubtreeThemeVariants(root Node, cut bool, driver ThemeSimulationDriver?) bool ->
    invalidateSubtreeVariantNodes(root, cut, driver)

  internal func ApplySubtreeThemeChange(root Node,
    transition ((float64, float64, float64) -> Simulation)?) {
    let anim = transition != nil && Owner?.preferences.ReducedMotion != true && Motion.TimeScale > 0.0
    invalidateThemeNodes(root, true, !anim, anim ? ThemeSimulationDriver(transition!!) : nil, true)
  }

  private func invalidateThemeNodes(n Node, isRoot bool, cut bool, drv ThemeSimulationDriver?,
    stopNested bool) {
    if n.Retired || (!isRoot && stopNested && n.HasThemeScope) { return }
    n.StyleThemeCut = cut
    n.PendingThemeDriver = drv
    n.StyleDeclarationsDirty = true
    Invalidate(n, false)
    for i in 0 ... n.Children.Count { invalidateThemeNodes(n.Children[i], false, cut, drv, stopNested) }
  }

  private func invalidateSubtreeVariantNodes(n Node, cut bool, drv ThemeSimulationDriver?) bool {
    if n.Retired { return false }
    var found = false
    if n.HasThemeScope && n.DeclaredTheme != nil {
      if let tr = n.ThemeTransition { ApplySubtreeThemeChange(n, tr) }
      else { invalidateThemeNodes(n, true, cut, drv, true) }
      found = true
    }
    for i in 0 ... n.Children.Count {
      if invalidateSubtreeVariantNodes(n.Children[i], cut, drv) { found = true }
    }
    return found
  }

  internal func effectiveTheme(n Node, out isThemeRoot bool) Theme? {
    isThemeRoot = false
    if ThemeScopeCount > 0 {
      var cur Node? = n
      var atSelf = true
      while let node = cur {
        if let declared = node.DeclaredTheme {
          isThemeRoot = atSelf
          return declared.ResolveFor(Owner)
        }
        atSelf = false
        cur = node.Parent
      }
    }
    if let theme = Owner?.EffectiveThemeInternal {
      isThemeRoot = n.Parent == nil && !n.IsPortal && Owner?.TakesOnlyInheritedStyles != true
      return theme
    }
    return nil
  }

  private func startCascade(n Node, theme Theme?, isRoot bool) {
    cascadeStyles.Clear()
    for i in 0 ... 5 { layers[i].Clear() }
    if let def = n.DefaultStyle { addCascadeStyle(def) }
    guard let t = theme else { return }
    if isRoot { addCascadeStyle(t) }
    else if n.Parent == nil && !n.IsPortal { if let e = t.InheritedEntries() { layers[0].Add(e) } }
    else if (n.Kind == NodeKind.Container || n.Kind == NodeKind.Editor)
      && t.ScopedScrollbarEntries() is StyleEntries sb { layers[0].Add(sb) }
  }

  private func collectCascade(n Node) bool {
    let theme = effectiveTheme(n, out var isRoot)
    startCascade(n, theme, isRoot)
    if n.DefaultStyle == nil && theme == nil { return false }
    if let t = theme && !n.StyleResetsBase {
      if let slot = t.SlotFor(n.DeclaredBlobKind) { addCascadeStyle(slot) }
      if t.HasClasses && n.ClassName is string cls { collectClassStyles(n, t, isRoot, cls) }
    }
    if let i = n.InlineInteraction { clearResetStates(i) }
    return true
  }

  private func clearResetStates(i StyleInteractionData) {
    if i.HoverStyle?.ResetsBase == true { layers[1].Clear() }
    if i.FocusStyle?.ResetsBase == true { layers[2].Clear() }
    if i.ActiveStyle?.ResetsBase == true { layers[3].Clear() }
    if i.DisabledStyle?.ResetsBase == true { layers[4].Clear() }
  }

  private func addCascadeStyle(style Style) {
    cascadeStyles.Add(style)
    if let e = style.Entries() { layers[0].Add(e) }
    if let i = style.StyleInteraction {
      clearResetStates(i)
      if let h = i.HoverStyle?.Entries() { layers[1].Add(h) }
      if let f = i.FocusStyle?.Entries() { layers[2].Add(f) }
      if let a = i.ActiveStyle?.Entries() { layers[3].Add(a) }
      if let d = i.DisabledStyle?.Entries() { layers[4].Add(d) }
    }
  }

  private func collectClassStyles(n Node, theme Theme, isRoot bool, cls string) {
    let len = cls.Length
    var i = 0
    while i < len {
      while i < len && Char.IsWhiteSpace(cls[i]) { i++ }
      if i >= len { break }
      let start = i
      while i < len && !Char.IsWhiteSpace(cls[i]) { i++ }
      if theme.TryGetClass(cls.AsSpan(start, i - start), out var style) && style != nil {
        if style.ResetsBase { startCascade(n, theme, isRoot) }
        addCascadeStyle(style)
      }
    }
  }

  private func overlayMotion(n Node, inter StyleInteractionData, ref lt LayoutTransition?) {
    if inter.Has(uint16(16)) { n.TransitionMs = float64(inter.TransitionMs) }
    if inter.Has(uint16(32)) { n.TransitionDelayMs = float64(inter.TransitionDelayMs) }
    if inter.Has(uint16(64)) { n.TransitionEasing = inter.TransitionEasing }
    if inter.Has(uint16(128)) { n.TransitionSelection = inter.TransitionSelection }
    if inter.Has(uint16(256)) { lt = inter.LayoutTransition }
  }

  private func stateStyle(inter StyleInteractionData?, state int32) Style? -> switch state {
    case 1: inter?.HoverStyle
    case 2: inter?.FocusStyle
    case 3: inter?.ActiveStyle
    case _: inter?.DisabledStyle
  }

  private func overlayStateMotion(n Node, state int32, ref lt LayoutTransition?) {
    let inline = stateStyle(n.InlineInteraction, state)
    var i = cascadeStyles.Count
    if inline?.ResetsBase != true {
      while i > 0 {
        i--
        if stateStyle(cascadeStyles[i].StyleInteraction, state)?.ResetsBase == true { break }
      }
    }
    while i < cascadeStyles.Count {
      if let inter = stateStyle(cascadeStyles[i].StyleInteraction, state)?.StyleInteraction { overlayMotion(n, inter, ref lt) }
      i++
    }
    if let inter = inline?.StyleInteraction { overlayMotion(n, inter, ref lt) }
  }

  private func resolveMotionAndHitTest(n Node) {
    n.TransitionMs = 0.0
    n.TransitionDelayMs = 0.0
    n.TransitionEasing = Easing.Linear
    n.TransitionSelection = allTransitionSelection()
    var lt LayoutTransition? = nil
    var hit = layers[1].Count > 0 || layers[3].Count > 0
    for i in 0 ... cascadeStyles.Count {
      let s = cascadeStyles[i]
      if let inter = s.StyleInteraction {
        overlayMotion(n, inter, ref lt)
      }
      if !hit && inputStyleRequiresHitTest(s.Entries()) { hit = true }
    }
    if let inline = n.InlineInteraction { overlayMotion(n, inline, ref lt) }
    if n.Disabled { overlayStateMotion(n, 4, ref lt) }
    else {
      if n.Hovered { overlayStateMotion(n, 1, ref lt) }
      if n.FocusVisible { overlayStateMotion(n, 2, ref lt) }
      if n.Pressed { overlayStateMotion(n, 3, ref lt) }
    }
    Owner?.ConfigureNodeLayoutTransition(n, lt)
    if !n.HasExplicitHitTestSelf {
      let next = n.InlineHitTestSelf || hit
      if n.HitTestSelf != next {
        n.HitTestSelf = next
        pendingEffects = pendingEffects | ReconcileEffects.Input
      }
    }
  }

  private func layersMask(n Node, ls List[StyleEntries], inline StyleEntries?) StyleMask {
    var m = StyleMask{}
    for i in 0 ... ls.Count { m = m.Or(fieldsMask(n, ls[i], true)) }
    return inline != nil ? m.Or(fieldsMask(n, inline)) : m
  }

  private func applyCascadeLayers(n Node, ls List[StyleEntries], inline StyleEntries?,
    mask StyleMask, initial bool, upper StyleMask, remap bool) StyleMask {
    var m = mask
    let count = ls.Count
    let baseSh = inline != nil ? upper.Or(fieldsMask(n, inline)) : upper
    if count == 1 { m = applyListCore(n, ls[0], m, initial, baseSh, remap, true) }
    else if count > 1 {
      layerSuffixMasks.Clear()
      for _ in 0 ... count { layerSuffixMasks.Add(StyleMask{}) }
      var suf = baseSh
      var idx = count - 1
      while idx >= 0 {
        layerSuffixMasks[idx] = suf
        if idx > 0 { suf = suf.Or(fieldsMask(n, ls[idx], true)) }
        idx--
      }
      for i in 0 ... count { m = applyListCore(n, ls[i], m, initial, layerSuffixMasks[i], remap, true) }
    }
    return inline != nil ? applyListCore(n, inline, m, initial, upper, remap, false) : m
  }

  private func cascadeHasPaintBindings(ls List[StyleEntries]) bool {
    for i in 0 ... ls.Count { if ls[i].HasPaintBindings { return true } }
    return false
  }

  private func declaredDirectionLayers(ls List[StyleEntries], inline StyleEntries?,
    fallback Direction) Direction {
    var r = fallback
    for i in 0 ... ls.Count { r = declaredDirection(ls[i], r) }
    return declaredDirection(inline, r)
  }

  private func applyMissing(n Node, lm StyleMask, f StyleField, initial bool) {
    if !lm.Has(f) { writeField(n, defaultStyleEntryFor(n, f), initial) }
  }

  private func applyKindDefaultsIfMissing(n Node, lm StyleMask, initial bool) {
    if n.DeclaredBlobKind == BlobKind.Button || n.Kind == NodeKind.Button {
      applyMissing(n, lm, StyleField.JustifyContent, initial)
      applyMissing(n, lm, StyleField.AlignItems, initial)
    } else if n.DeclaredBlobKind == BlobKind.Virtual {
      applyMissing(n, lm, StyleField.Position, initial)
      applyMissing(n, lm, StyleField.OverflowX, initial)
      applyMissing(n, lm, StyleField.OverflowY, initial)
    }
  }
}

internal func styleFieldAppliesCascade(n Node, f StyleField) bool ->
  n.Kind != NodeKind.Shape || shapeTakesField(f)

internal func shapeTakesField(f StyleField) bool -> !StyleFields.Has(f, StyleFieldFlags.ShapeExcluded)
  && !(f is StyleField.BackgroundColor or StyleField.BackgroundGradient or StyleField.BackgroundImageSource)

internal func defaultStyleEntryFor(n Node, f StyleField) StyleEntry {
  if n.DeclaredBlobKind == BlobKind.Button || n.Kind == NodeKind.Button {
    if f == StyleField.JustifyContent { return StyleEntry{ Field: f, A: float32(int32(JustifyContent.Center)) } }
    if f == StyleField.AlignItems { return StyleEntry{ Field: f, A: float32(int32(AlignItems.Center)) } }
  } else if n.DeclaredBlobKind == BlobKind.Virtual {
    if f == StyleField.Position { return StyleEntry{ Field: f, A: float32(int32(PositionType.Relative)) } }
    if f == StyleField.OverflowX || f == StyleField.OverflowY { return StyleEntry{ Field: f, A: float32(int32(Overflow.Scroll)) } }
  }
  return StyleFields.Default(f)
}

internal func clampOvershootField(f StyleField, value float32) float32 {
  if f == StyleField.Opacity { return Math.Clamp(value, 0.0F, 1.0F) }
  if f == StyleField.BackdropBlur { return Math.Clamp(value, 0.0F, 64.0F) }
  let nonNeg = f <= StyleField.PaddingBottom || f == StyleField.RowGap || f == StyleField.ColumnGap
    || (f >= StyleField.FlexGrow && f <= StyleField.FlexBasis) || (f >= StyleField.BorderRadius && f <= StyleField.BorderBottomWidth)
    || (f >= StyleField.OverflowFadeLeft && f <= StyleField.OverflowFadeBottom)
    || f is StyleField.FontSize or StyleField.FontWeight or StyleField.LineHeight
      or StyleField.OutlineWidth or StyleField.TextStrokeWidth or StyleField.ShapeStrokeWidth
  return nonNeg && value < 0.0F ? 0.0F : value
}

internal func clampOvershootFloat64(f StyleField, value float64) float64 -> switch f {
  case StyleField.StrokeStart, StyleField.StrokeEnd: Math.Clamp(value, 0.0, 1.0)
  case StyleField.ShapeCornerRadius, StyleField.MiterLimit: value < 0.0 ? 0.0 : value
  case _: value
}

package Goo

import System
import System.Collections.Generic

internal sealed class ThemeSimulationDriver {
  private let simulation Simulation
  private var elapsed float64
  private var progress float64
  private var done bool
  private var lastPass int64

  internal init(factory (float64, float64, float64) -> Simulation) {
    let sim = factory(0.0, 1.0, 0.0)
    if Object.ReferenceEquals(sim, nil) {
      throw InvalidOperationException("ThemeTransition simulation factory returned nil")
    }
    simulation = sim
    if sim.Done(0.0) {
      progress = 1.0
      done = true
    } else {
      progress = sim.Position(0.0)
      done = false
    }
  }

  internal prop Progress float64 { get -> progress }
  internal prop IsDone bool { get -> done }

  internal func AdvanceForPass(pass int64, dt float64, reducedMotion bool) {
    if done || lastPass == pass { return }
    lastPass = pass
    let scale = Motion.TimeScale
    if reducedMotion || scale <= 0.0 {
      progress = 1.0
      done = true
      return
    }
    elapsed = elapsed + dt * scale
    if simulation.Done(elapsed) {
      progress = 1.0
      done = true
    } else {
      progress = simulation.Position(elapsed)
    }
  }
}

internal partial class Resolver {
  private let cascadeStyles List[Style] = List[Style]()
  private let baseLayers List[StyleEntries] = List[StyleEntries]()
  private let hoverLayers List[StyleEntries] = List[StyleEntries]()
  private let focusLayers List[StyleEntries] = List[StyleEntries]()
  private let activeLayers List[StyleEntries] = List[StyleEntries]()
  private let disabledLayers List[StyleEntries] = List[StyleEntries]()
  private var advancePass int64
  private var activeThemeCut bool
  private var activeThemeDriver ThemeSimulationDriver?

  internal func ApplyThemeChange(root Node, cut bool, driver ThemeSimulationDriver?) {
    invalidateThemeNodes(root, true, cut, driver, false)
  }

  internal func ApplySubtreeThemeVariants(root Node, cut bool, driver ThemeSimulationDriver?) bool ->
    invalidateSubtreeVariantNodes(root, cut, driver)

  internal func ApplySubtreeThemeChange(root Node, transition ((float64, float64, float64) -> Simulation)?) {
    let reduced = Owner?.Preferences.ReducedMotion == true
    let canAnimate = transition != nil && !reduced && Motion.TimeScale > 0.0
    let driver = if canAnimate { ThemeSimulationDriver(transition!!) } else { nil }
    invalidateThemeNodes(root, true, !canAnimate, driver, true)
  }

  private func invalidateThemeNodes(n Node, isRoot bool, cut bool, driver ThemeSimulationDriver?,
    stopAtNestedDeclared bool) {
    if n.Retired { return }
    if !isRoot && stopAtNestedDeclared && n.HasThemeScope { return }
    n.StyleThemeCut = cut
    n.PendingThemeDriver = driver
    n.StyleDeclarationsDirty = true
    Invalidate(n, false)
    for i in 0 ... n.Children.Count {
      invalidateThemeNodes(n.Children[i], false, cut, driver, stopAtNestedDeclared)
    }
  }

  private func invalidateSubtreeVariantNodes(n Node, cut bool, driver ThemeSimulationDriver?) bool {
    if n.Retired { return false }
    var found = false
    if n.HasThemeScope && n.DeclaredTheme != nil {
      invalidateThemeNodes(n, true, cut, driver, true)
      found = true
    }
    for i in 0 ... n.Children.Count {
      if invalidateSubtreeVariantNodes(n.Children[i], cut, driver) { found = true }
    }
    return found
  }

  internal func effectiveTheme(n Node, out isThemeRoot bool) Theme? {
    var current Node? = n
    var atSelf = true
    while let node = current {
      if node.HasThemeScope {
        guard let declared = node.DeclaredTheme else {
          isThemeRoot = false
          return nil
        }
        isThemeRoot = atSelf
        let mode = Owner?.ThemeMode ?? ThemeMode.System
        let platform = Owner?.Preferences.Theme ?? SystemTheme.Unknown
        let hc = Owner?.Preferences.HighContrast == true
        return declared.ResolveVariant(mode, platform, hc)
      }
      atSelf = false
      current = node.Parent
    }
    if let windowTheme = Owner?.EffectiveTheme {
      isThemeRoot = n.Parent == nil && !n.IsPortal
      return windowTheme
    }
    isThemeRoot = false
    return nil
  }

  internal func hasCascade(n Node) bool {
    if n.DefaultStyle != nil { return true }
    return effectiveTheme(n, out var _) != nil
  }

  private func collectCascade(n Node, out isThemeRoot bool) bool {
    cascadeStyles.Clear()
    baseLayers.Clear()
    hoverLayers.Clear()
    focusLayers.Clear()
    activeLayers.Clear()
    disabledLayers.Clear()
    let theme = effectiveTheme(n, out isThemeRoot)
    let defStyle = n.DefaultStyle
    if defStyle == nil && theme == nil { return false }

    if let def = defStyle { addCascadeStyle(def) }
    if let activeTheme = theme {
      if isThemeRoot {
        addCascadeStyle(activeTheme)
      } else {
        if let inherited = activeTheme.ScopedInheritedEntries() {
          baseLayers.Add(inherited)
        }
        if !n.IsScrollbarPart && (n.Kind == NodeKind.Container || n.Kind == NodeKind.Editor) {
          if let scrollbars = activeTheme.ScopedScrollbarEntries() {
            baseLayers.Add(scrollbars)
          }
        }
      }
      if let slot = activeTheme.SlotFor(n.DeclaredBlobKind) {
        addCascadeStyle(slot)
      }
      if activeTheme.HasClasses {
        if let classAttr = n.ClassName {
          collectClassStyles(activeTheme, classAttr)
        }
      }
    }
    return true
  }

  private func addCascadeStyle(style Style) {
    cascadeStyles.Add(style)
    if let baseEntries = style.Entries() { baseLayers.Add(baseEntries) }
    if let inter = style.StyleInteraction {
      if let h = inter.HoverStyle?.Entries() { hoverLayers.Add(h) }
      if let f = inter.FocusStyle?.Entries() { focusLayers.Add(f) }
      if let a = inter.ActiveStyle?.Entries() { activeLayers.Add(a) }
      if let d = inter.DisabledStyle?.Entries() { disabledLayers.Add(d) }
    }
  }

  private func collectClassStyles(theme Theme, classAttr string) {
    let len = classAttr.Length
    var i int32 = 0
    while i < len {
      while i < len && Char.IsWhiteSpace(classAttr[i]) { i++ }
      if i >= len { break }
      let start = i
      while i < len && !Char.IsWhiteSpace(classAttr[i]) { i++ }
      let token = classAttr.Substring(start, i - start)
      if theme.TryGetClass(token, out var style) {
        if let resolved = style { addCascadeStyle(resolved) }
      }
    }
  }

  private func resolveCascadeMotionAndHitTest(n Node) {
    var ms float64 = 0.0
    var delay float64 = 0.0
    var easing = Easing.Linear
    var sel = allTransitionSelection()
    var lt LayoutTransition? = nil
    var cascadeHit = false
    for i in 0 ... cascadeStyles.Count {
      let s = cascadeStyles[i]
      if let inter = s.StyleInteraction {
        if inter.HasTransitionMs { ms = float64(inter.TransitionMs) }
        if inter.HasTransitionDelayMs { delay = float64(inter.TransitionDelayMs) }
        if inter.HasTransitionEasing { easing = inter.TransitionEasing }
        if inter.HasTransitionSelection { sel = inter.TransitionSelection }
        if inter.HasLayoutTransition { lt = inter.LayoutTransition }
        if !cascadeHit && (inter.HoverStyle != nil || inter.ActiveStyle != nil) { cascadeHit = true }
      }
      if !cascadeHit && inputStyleRequiresHitTest(s.Entries()) { cascadeHit = true }
    }
    if let inline = n.InlineInteraction {
      if inline.HasTransitionMs { ms = float64(inline.TransitionMs) }
      if inline.HasTransitionDelayMs { delay = float64(inline.TransitionDelayMs) }
      if inline.HasTransitionEasing { easing = inline.TransitionEasing }
      if inline.HasTransitionSelection { sel = inline.TransitionSelection }
      if inline.HasLayoutTransition { lt = inline.LayoutTransition }
    }
    n.TransitionMs = ms
    n.TransitionDelayMs = delay
    n.TransitionEasing = easing
    n.TransitionSelection = sel
    Owner?.ConfigureNodeLayoutTransition(n, lt)
    if !n.HasExplicitHitTestSelf {
      let nextHit = n.InlineHitTestSelf || cascadeHit
      if n.HitTestSelf != nextHit {
        n.HitTestSelf = nextHit
        pendingEffects = pendingEffects | ReconcileEffects.Input
      }
    }
  }

  private func layersMask(n Node, layers List[StyleEntries], inlineEntries StyleEntries?,
    skipShapeBoxPaint bool) StyleMask {
    var m = StyleMask{}
    for i in 0 ... layers.Count {
      m = styleMaskUnion(m, fieldsMaskFiltered(n, layers[i], skipShapeBoxPaint))
    }
    if let inline = inlineEntries {
      m = styleMaskUnion(m, fieldsMask(n, inline))
    }
    return m
  }

  private func fieldsMaskFiltered(n Node, entries StyleEntries?, skipShapeBoxPaint bool) StyleMask {
    if !skipShapeBoxPaint || n.Kind != NodeKind.Shape { return fieldsMask(n, entries) }
    guard let list = entries else { return StyleMask{} }
    var m = StyleMask{}
    var cursor = list.Cursor()
    while cursor.MoveNext() {
      if cursor.Current.Payload is PaintBinding { continue }
      let field = cursor.Current.Field
      if !styleFieldAppliesCascade(n, field) { continue }
      if field == StyleField.Margin {
        m.Low = m.Low | (uint64(15) << int32(StyleField.MarginLeft))
      } else if field == StyleField.Padding {
        m.Low = m.Low | (uint64(15) << int32(StyleField.PaddingLeft))
      } else {
        m = styleMaskWith(m, styleFieldForNode(n, field))
      }
    }
    return m
  }

  private func applyCascadeLayers(n Node, layers List[StyleEntries], inlineEntries StyleEntries?,
    mask StyleMask, initial bool, directFast bool, upperShadow StyleMask, remap bool,
    ref changedInherited StyleMask) StyleMask {
    var m = mask
    let count = layers.Count
    let inlineMask = inlineEntries != nil ? fieldsMask(n, inlineEntries) : StyleMask{}
    for i in 0 ... count {
      var shadow = styleMaskUnion(upperShadow, inlineMask)
      for j in (i + 1) ... count {
        shadow = styleMaskUnion(shadow, fieldsMaskFiltered(n, layers[j], true))
      }
      m = applyListCore(n, layers[i], m, initial, directFast, shadow, remap, ref changedInherited, true)
    }
    if inlineEntries != nil {
      m = applyListCore(n, inlineEntries, m, initial, directFast, upperShadow, remap, ref changedInherited, false)
    }
    return m
  }

  private func cascadeHasLogical(layers List[StyleEntries]) bool {
    for i in 0 ... layers.Count {
      if layers[i].HasLogical { return true }
    }
    return false
  }

  private func cascadeHasPaintBindings(layers List[StyleEntries]) bool {
    for i in 0 ... layers.Count {
      if layers[i].HasPaintBindings { return true }
    }
    return false
  }

  private func declaredDirectionLayers(layers List[StyleEntries], inlineEntries StyleEntries?,
    fallback Direction) Direction {
    var result = fallback
    for i in 0 ... layers.Count {
      result = declaredDirection(layers[i], result)
    }
    return declaredDirection(inlineEntries, result)
  }

  private func applyKindDefaultsIfMissing(n Node, localMask StyleMask, initial bool, directFast bool) {
    if n.DeclaredBlobKind == BlobKind.Button || n.Kind == NodeKind.Button {
      if !styleMaskHas(localMask, StyleField.JustifyContent) {
        applyKindDefaultField(n, StyleField.JustifyContent, initial, directFast)
      }
      if !styleMaskHas(localMask, StyleField.AlignItems) {
        applyKindDefaultField(n, StyleField.AlignItems, initial, directFast)
      }
    } else if n.DeclaredBlobKind == BlobKind.Virtual {
      if !styleMaskHas(localMask, StyleField.Position) {
        applyKindDefaultField(n, StyleField.Position, initial, directFast)
      }
      if !styleMaskHas(localMask, StyleField.OverflowX) {
        applyKindDefaultField(n, StyleField.OverflowX, initial, directFast)
      }
      if !styleMaskHas(localMask, StyleField.OverflowY) {
        applyKindDefaultField(n, StyleField.OverflowY, initial, directFast)
      }
    }
  }

  private func applyKindDefaultField(n Node, f StyleField, initial bool, directFast bool) {
    let e = defaultStyleEntryFor(n, f)
    if directFast {
      if applyFieldValue(n, e, nil, Owner) {
        let info = StyleFields.Info(f)
        n.BumpScenePaintVersion()
        if (info.Effects & ReconcileEffects.Layout) != ReconcileEffects.None {
          FlexLayoutEngine.Invalidate(n)
          ResolvedLayoutCause = LayoutOrigin.Combine(ResolvedLayoutCause, LayoutOrigin.Current)
        }
        pendingEffects = ReconcileEffects(int32(pendingEffects) | int32(info.Effects))
        VisualDirty = true
      }
    } else {
      writeField(n, e, initial)
    }
  }
}

internal func styleFieldAppliesCascade(n Node, f StyleField) bool {
  if !styleFieldApplies(n, f) { return false }
  if n.Kind == NodeKind.Shape {
    if f is StyleField.BackgroundColor or StyleField.BackgroundGradient or StyleField.BackgroundImageSource {
      return false
    }
  }
  return true
}

internal func defaultStyleEntryFor(n Node, f StyleField) StyleEntry {
  if n.DeclaredBlobKind == BlobKind.Button || n.Kind == NodeKind.Button {
    if f == StyleField.JustifyContent {
      return StyleEntry{ Field: f, A: float32(int32(JustifyContent.Center)) }
    }
    if f == StyleField.AlignItems {
      return StyleEntry{ Field: f, A: float32(int32(AlignItems.Center)) }
    }
  } else if n.DeclaredBlobKind == BlobKind.Virtual {
    if f == StyleField.Position {
      return StyleEntry{ Field: f, A: float32(int32(PositionType.Relative)) }
    }
    if f == StyleField.OverflowX || f == StyleField.OverflowY {
      return StyleEntry{ Field: f, A: float32(int32(Overflow.Scroll)) }
    }
  }
  return StyleFields.Default(f)
}

internal func sameNullableColor(a Color?, b Color?) bool {
  guard let left = a else { return b == nil }
  guard let right = b else { return false }
  return left.R == right.R && left.G == right.G && left.B == right.B && left.A == right.A
}

internal func clampOvershootField(f StyleField, value float32) float32 -> switch f {
  case StyleField.Opacity: Math.Clamp(value, 0.0F, 1.0F)
  case StyleField.BackdropBlur: Math.Clamp(value, 0.0F, 64.0F)
  case StyleField.Width, StyleField.Height, StyleField.MinWidth, StyleField.MinHeight,
    StyleField.MaxWidth, StyleField.MaxHeight, StyleField.AspectRatio,
    StyleField.PaddingLeft, StyleField.PaddingTop, StyleField.PaddingRight, StyleField.PaddingBottom,
    StyleField.Gap, StyleField.RowGap, StyleField.ColumnGap,
    StyleField.FlexGrow, StyleField.FlexShrink, StyleField.FlexBasis,
    StyleField.BorderRadius, StyleField.BorderTopLeftRadius, StyleField.BorderTopRightRadius,
    StyleField.BorderBottomLeftRadius, StyleField.BorderBottomRightRadius,
    StyleField.BorderLeftWidth, StyleField.BorderTopWidth, StyleField.BorderRightWidth, StyleField.BorderBottomWidth,
    StyleField.FontSize, StyleField.FontWeight, StyleField.LineHeight,
    StyleField.OutlineWidth, StyleField.TextStrokeWidth, StyleField.ShapeStrokeWidth,
    StyleField.OverflowFadeLeft, StyleField.OverflowFadeTop, StyleField.OverflowFadeRight, StyleField.OverflowFadeBottom:
    value < 0.0F ? 0.0F : value
  case _: value
}

internal func clampOvershootFloat64(f StyleField, value float64) float64 -> switch f {
  case StyleField.StrokeStart, StyleField.StrokeEnd: Math.Clamp(value, 0.0, 1.0)
  case StyleField.ShapeCornerRadius, StyleField.MiterLimit: value < 0.0 ? 0.0 : value
  case _: value
}

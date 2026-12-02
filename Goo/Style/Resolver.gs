package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices
import System.Threading

internal data struct Transition {
  internal var Field StyleField
  internal var FromA float32
  internal var FromB float32
  internal var FromC float32
  internal var FromD float32
  internal var ToA float32
  internal var ToB float32
  internal var ToC float32
  internal var ToD float32
  internal var Easing Easing
  internal var Elapsed float64
  internal var Duration float64
  internal var Payload object?
}

internal sealed class Float64TransitionValues {
  internal let From float64
  internal let To float64

  internal init(from float64, to float64) {
    From = from
    To = to
  }
}

internal sealed class LengthTransitionValues {
  internal let From Length
  internal let To Length
  internal let Working LengthDeclaration

  internal init(from Length, to Length) {
    From = from
    To = to
    Working = LengthDeclaration{ Value: from }
  }
}

internal sealed class ShadowTransitionValues {
  internal let From []BoxShadow
  internal let To []BoxShadow
  internal let Target []?BoxShadow
  internal let Working []BoxShadow

  internal init(from []?BoxShadow, target []?BoxShadow) {
    let count = Math.Max(boxShadowCount(from), boxShadowCount(target))
    From = paddedBoxShadows(from, target, count)
    To = paddedBoxShadows(target, from, count)
    Target = target
    Working = [count]BoxShadow
  }
}

internal data struct LayoutStyleCommit {
  internal var Mount NodeMount
  internal var Entry StyleEntry
}

internal class ResolverDiagnostics {
  shared {
    private var values ConditionalWeakTable[Resolver, DiagnosticOverrideStore]?

    internal func Get(resolver Resolver) DiagnosticOverrideStore? {
      if let existing = values {
        if existing.TryGetValue(resolver, out var value) { return value }
      }
      return nil
    }

    internal func Set(resolver Resolver, value DiagnosticOverrideStore?) {
      values?.Remove(resolver)
      if let next = value {
        values ??= ConditionalWeakTable[Resolver, DiagnosticOverrideStore]()
        values?.Add(resolver, next)
      }
    }
  }
}

internal partial class Resolver {
  shared {
    private var nextStylePass int64
    private func newStylePass() int64 -> Interlocked.Increment(&nextStylePass)
    private let marginEdges []StyleField = []StyleField{
      StyleField.MarginLeft, StyleField.MarginTop, StyleField.MarginRight, StyleField.MarginBottom }
    private let paddingEdges []StyleField = []StyleField{
      StyleField.PaddingLeft, StyleField.PaddingTop, StyleField.PaddingRight, StyleField.PaddingBottom }
  }

  internal prop Owner Window? { get; init; }
  internal prop Animating List[NodeMount] { get; init; }
  internal prop DebugOverrides DiagnosticOverrideStore? {
    get -> ResolverDiagnostics.Get(this)
    set(v) -> ResolverDiagnostics.Set(this, v)
  }
  internal prop PaintResourceInvalidated Action? { get; set; }
  internal prop ShaderEffectInvalidated Action? { get; set; }
  private let pending List[NodeMount]
  internal let Scrollbars ScrollbarParts = ScrollbarParts()
  private let inheritedScratch []StyleEntry
  private let layerWinners []int32 = [StyleFields.Count]int32
  private var pendingCursor int32
  private var stylePass int64
  internal var VisualDirty bool
  private var pendingEffects ReconcileEffects
  private let layoutCommits List[LayoutStyleCommit] = List[LayoutStyleCommit]()
  private var applyingLayoutCommits bool
  private var flushing bool
  private var flushReducedMotion bool
  private var flushDeferLayout bool
  private var flushHasDebugOverrides bool
  private var flushTextScale float32 = 1.0F
  internal var ResolvedLayoutCause LayoutCause

  internal prop HasLayoutCommits bool { get -> layoutCommits.Count != 0 }

  internal init() {
    Animating = List[NodeMount]()
    pending = List[NodeMount]()
    inheritedScratch = [StyleFields.InheritableFields.Length]StyleEntry
  }

  internal func CommitLayoutTargets() {
    applyingLayoutCommits = true
    try {
      for commit in layoutCommits {
        guard let node = commit.Mount.Current else { continue }
        writeField(node, commit.Entry, false)
        if inheritable(commit.Entry.Field) { propagateInherited(node, commit.Entry.Field) }
      }
    } finally {
      layoutCommits.Clear()
      applyingLayoutCommits = false
    }
  }

  private func deferLayoutTarget(n Node, entry StyleEntry) {
    recordResolvedChange(entry.Field)
    for i in 0 ... layoutCommits.Count {
      let current = layoutCommits[i]
      if current.Mount.Current == n && current.Entry.Field == entry.Field {
        layoutCommits[i] = LayoutStyleCommit{ Mount: current.Mount, Entry: entry }
        return
      }
    }
    layoutCommits.Add(LayoutStyleCommit{ Mount: NodeMount(n), Entry: entry })
  }

  internal func Invalidate(n Node, initial bool) {
    queue(n)
    n.StylePendingSelf = true
    if initial { n.StylePendingInitial = true }
  }

  internal func Flush() int64 {
    var visits int64 = 0
    flushing = true
    flushReducedMotion = Owner?.Preferences.ReducedMotion == true
    flushDeferLayout = !applyingLayoutCommits && Owner?.DeferLayoutTargets == true
      && LayoutOrigin.IsApplication(LayoutOrigin.Current)
    flushHasDebugOverrides = DebugOverrides != nil
    flushTextScale = float32(Owner?.Preferences.TextScaleFactor ?? 1.0)
    try {
      while pendingCursor < pending.Count {
        if let node = pending[pendingCursor].Current { visits = visits + resolvePending(node) }
        pendingCursor++
      }
    } finally {
      flushing = false
      pending.Clear()
      pendingCursor = 0
    }
    return visits
  }

  internal func FlushEffects() ReconcileEffects {
    let result = pendingEffects
    pendingEffects = ReconcileEffects.None
    return result
  }

  internal func DiscardPending() {
    pending.Clear()
    Scrollbars.Discard()
    pendingCursor = 0
    pendingEffects = ReconcileEffects.None
    layoutCommits.Clear()
    ResolvedLayoutCause = LayoutCause.None
  }

  private func queue(n Node) {
    if pending.Count == 0 { stylePass = newStylePass() }
    if n.StyleQueuedPass == stylePass && n.StyleResolvedPass != stylePass { return }
    n.StyleQueuedPass = stylePass
    n.StyleResolvedPass = 0
    n.StylePendingSelf = false
    n.StylePendingInitial = false
    n.StylePendingInheritedMask = StyleMask{}
    pending.Add(NodeMount(n))
  }

  internal func InvalidateInherited(n Node, fields StyleMask) {
    if styleMaskEmpty(fields) { return }
    queue(n)
    n.StylePendingInheritedMask = styleMaskUnion(n.StylePendingInheritedMask, fields)
  }

  private func canDirectFast(n Node, initial bool) bool {
    if n.Transitions != nil || n.PaintBindings != nil || n.HasRelativeLengths { return false }
    if initial { return true }
    let deferLayout = if flushing { flushDeferLayout } else {
      !applyingLayoutCommits && Owner?.DeferLayoutTargets == true
        && LayoutOrigin.IsApplication(LayoutOrigin.Current)
    }
    if deferLayout { return false }
    let reduced = if flushing { flushReducedMotion } else { Owner?.Preferences.ReducedMotion == true }
    return reduced || n.TransitionMs <= 0.0
  }

  private func canTrackChangedInline(n Node) bool {
    if flushing && flushHasDebugOverrides { return false }
    if !flushing && DebugOverrides != nil { return false }
    if n.BaseStyle?.HasPaintBindings == true { return false }
    if n.Disabled { return n.DisabledStyle?.HasPaintBindings != true }
    return (!n.Hovered || n.HoverStyle?.HasPaintBindings != true)
      && (!n.FocusVisible || n.FocusStyle?.HasPaintBindings != true)
      && (!n.Pressed || n.ActiveStyle?.HasPaintBindings != true)
  }

  private func resolvePending(n Node) int64 {
    if n.StyleResolvedPass == stylePass { return 0 }
    if n.Retired {
      n.StyleResolvedPass = stylePass
      return 0
    }
    var visits int64 = 0
    if let parent = n.Parent {
      if parent.StyleQueuedPass == stylePass && parent.StyleResolvedPass != stylePass {
        visits = visits + resolvePending(parent)
      }
    }
    let self = n.StylePendingSelf
    let initial = n.StylePendingInitial
    let inherited = n.StylePendingInheritedMask
    n.StylePendingSelf = false
    n.StylePendingInitial = false
    n.StylePendingInheritedMask = StyleMask{}
    let effectiveInherited = if self { StyleMask{} } else { styleMaskExcept(inherited, n.LocalMask) }
    if !self && styleMaskEmpty(effectiveInherited) {
      n.StyleResolvedPass = stylePass
      return visits
    }
    var changed = StyleMask{}
    let hasDebug = if flushing { flushHasDebugOverrides } else { DebugOverrides != nil }
    if !self && !hasDebug && n.Parent != nil && canDirectFast(n, false)
      && (!styleMaskHas(effectiveInherited, StyleField.Direction)
        || (n.BaseStyle?.HasLogical != true && n.HoverStyle?.HasLogical != true
          && n.FocusStyle?.HasLogical != true && n.ActiveStyle?.HasLogical != true
          && n.DisabledStyle?.HasLogical != true)) {
      ApplyTextScale(n)
      changed = applyInheritedMaskDirect(n, n.Parent!!, effectiveInherited)
    } else if !childrenNeedInheritedDiff(n, initial) {
      var unused = StyleMask{}
      resolveNode(n, initial, ref unused)
    } else if canDirectFast(n, initial) && canTrackChangedInline(n) {
      resolveNode(n, initial, ref changed)
    } else {
      changed = resolveNodeChanged(n, initial)
    }
    n.StyleResolvedPass = stylePass
    if !styleMaskEmpty(changed) {
      for i in 0 ... n.Children.Count { InvalidateInherited(n.Children[i], changed) }
      ScrollbarParts.InvalidateInherited(this, n, changed)
    }
    return visits + 1
  }

  private func childrenNeedInheritedDiff(n Node, initial bool) bool {
    let count = n.Children.Count
    if count == 0 && ScrollbarParts.Children(n).Count == 0 { return false }
    if !initial { return true }
    if ScrollbarParts.Children(n).Count != 0 { return true }
    for i in 0 ... count {
      let child = n.Children[i]
      if child.StyleQueuedPass != stylePass || !child.StylePendingInitial { return true }
    }
    return false
  }

  private func resolveNodeChanged(n Node, initial bool) StyleMask {
    let fields = StyleFields.InheritableFields
    for i in 0 ... fields.Length { inheritedScratch[i] = readField(n, fields[i]) }
    var unused = StyleMask{}
    resolveNode(n, initial, ref unused)
    var changed = StyleMask{}
    for i in 0 ... fields.Length {
      let f = fields[i]
      if !sameStyleEntry(inheritedScratch[i], readField(n, f)) {
        changed = styleMaskWith(changed, f)
      }
    }
    return changed
  }

  private func resolveNode(n Node, initial bool, ref changedInherited StyleMask) {
    ApplyTextScale(n)
    let direction = effectiveDirection(n)
    let remap = (n.Direction == Direction.RightToLeft) != (direction == Direction.RightToLeft)
    if n.Direction != direction {
      changedInherited = styleMaskWith(changedInherited, StyleField.Direction)
      writeField(n, StyleEntry{ Field: StyleField.Direction, A: float32(int32(direction)) }, initial)
    } else if n.Transitions != nil {
      finishTransition(n, StyleField.Direction)
    }
    let paintMask = updatePaintBindings(n)
    var localMask = paintMask
    let hoverMask = !n.Disabled && n.Hovered ? fieldsMask(n, n.HoverStyle) : StyleMask{}
    let focusMask = !n.Disabled && n.FocusVisible ? fieldsMask(n, n.FocusStyle) : StyleMask{}
    let pressMask = !n.Disabled && n.Pressed ? fieldsMask(n, n.ActiveStyle) : StyleMask{}
    let disabledMask = n.Disabled ? fieldsMask(n, n.DisabledStyle) : StyleMask{}
    let allStateMasks = styleMaskUnion(styleMaskUnion(hoverMask, focusMask), styleMaskUnion(pressMask, disabledMask))
    let directFast = canDirectFast(n, initial)
    n.BorderCornerMask = 0
    localMask = applyList(n, n.BaseStyle, localMask, initial, directFast, allStateMasks, remap, ref changedInherited)
    if !n.Disabled && n.Hovered {
      localMask = applyList(n, n.HoverStyle, localMask, initial, directFast, styleMaskUnion(focusMask, pressMask), remap, ref changedInherited)
    }
    if !n.Disabled && n.FocusVisible {
      localMask = applyList(n, n.FocusStyle, localMask, initial, directFast, pressMask, remap, ref changedInherited)
    }
    if !n.Disabled && n.Pressed {
      localMask = applyList(n, n.ActiveStyle, localMask, initial, directFast, StyleMask{}, remap, ref changedInherited)
    }
    if n.Disabled {
      localMask = applyList(n, n.DisabledStyle, localMask, initial, directFast, StyleMask{}, remap, ref changedInherited)
    }
    n.LocalMask = localMask
    let inheritedMask = applyInherited(n, localMask, initial, directFast, ref changedInherited)
    let mask = styleMaskUnion(localMask, inheritedMask)
    let gone = styleMaskExcept(n.AppliedMask, mask)
    if !styleMaskEmpty(gone) {
      applyGoneBits(n, gone.Low, 0, localMask, initial, ref changedInherited)
      applyGoneBits(n, gone.High, 64, localMask, initial, ref changedInherited)
    }
    n.AppliedMask = mask
    if !flushing || flushHasDebugOverrides {
      n.AppliedMask = styleMaskUnion(n.AppliedMask, applyDebugOverrides(this, n))
    }
    samplePaintBindings(n)
  }

  private func applyGoneBits(n Node, bits uint64, baseOrd int32, localMask StyleMask,
    initial bool, ref changedInherited StyleMask) {
    var rem = bits
    while rem != uint64(0) {
      let ord = baseOrd + BitOperations.TrailingZeroCount(rem)
      rem = rem & (rem - uint64(1))
      if ord >= StyleFields.CanonicalCount { break }
      let f = StyleField(ord)
      if isBorderCorner(f) && styleMaskHas(localMask, StyleField.BorderRadius) {
        var radius = readField(n, StyleField.BorderRadius)
        radius.Field = f
        finishTransition(n, f)
        writeField(n, radius, true)
      } else {
        if inheritable(f) { changedInherited = styleMaskWith(changedInherited, f) }
        writeField(n, defaultStyleEntry(f), initial)
      }
    }
  }

  internal func applyInherited(n Node, localMask StyleMask, initial bool, directFast bool,
    ref changedInherited StyleMask) StyleMask {
    guard let parent = n.Parent else {
      if let owner = Owner {
        if !styleMaskHas(localMask, StyleField.Color) {
          let color = owner.Foreground
          if directFast {
            if n.Color.R != color.R || n.Color.G != color.G || n.Color.B != color.B || n.Color.A != color.A {
              n.Color = color
              n.BumpScenePaintVersion()
              pendingEffects = pendingEffects | ReconcileEffects.Paint
              VisualDirty = true
              changedInherited = styleMaskWith(changedInherited, StyleField.Color)
            }
          } else {
            writeField(n, StyleEntry{ Field: StyleField.Color, A: color.R, B: color.G, C: color.B, D: color.A }, initial)
          }
          return styleMaskWith(StyleMask{}, StyleField.Color)
        }
      }
      return StyleMask{}
    }
    let mask = styleMaskExcept(StyleFields.InheritableMask, localMask)
    if directFast {
      let diff = applyInheritedMaskDirect(n, parent, mask)
      changedInherited = styleMaskUnion(changedInherited, diff)
      return mask
    }
    inheritBits(n, parent, mask.Low, 0, initial)
    inheritBits(n, parent, mask.High, 64, initial)
    return mask
  }

  private func inheritBits(n Node, parent Node, bits uint64, baseOrd int32, initial bool) {
    var rem = bits
    while rem != uint64(0) {
      let ord = baseOrd + BitOperations.TrailingZeroCount(rem)
      rem = rem & (rem - uint64(1))
      writeField(n, readField(parent, StyleField(ord)), initial)
    }
  }

  private func applyInheritedMaskDirect(n Node, parent Node, fields StyleMask) StyleMask {
    var changed = StyleMask{}
    var effects = ReconcileEffects.None
    var layoutChanged = false
    var shapingChanged = false
    copyInheritedBits(n, parent, fields.Low, 0, ref changed, ref effects, ref layoutChanged, ref shapingChanged)
    copyInheritedBits(n, parent, fields.High, 64, ref changed, ref effects, ref layoutChanged, ref shapingChanged)
    finishDirectList(n, effects, layoutChanged, shapingChanged)
    return changed
  }

  private func copyInheritedBits(n Node, parent Node, bits uint64, baseOrd int32,
    ref changed StyleMask, ref effects ReconcileEffects, ref layoutChanged bool, ref shapingChanged bool) {
    var rem = bits
    while rem != uint64(0) {
      let ord = baseOrd + BitOperations.TrailingZeroCount(rem)
      rem = rem & (rem - uint64(1))
      let f = StyleField(ord)
      if copyInheritedField(n, parent, f) {
        let info = StyleFields.Info(f)
        changed = styleMaskWith(changed, f)
        effects = ReconcileEffects(int32(effects) | int32(info.Effects))
        if (info.Effects & ReconcileEffects.Layout) != ReconcileEffects.None { layoutChanged = true }
        if (int32(info.Flags) & int32(StyleFieldFlags.Shaping)) != 0 { shapingChanged = true }
      }
    }
  }

  private func copyInheritedField(n Node, parent Node, f StyleField) bool {
    switch f {
      case StyleField.Color {
        let p = parent.Color
        if n.Color.R == p.R && n.Color.G == p.G && n.Color.B == p.B && n.Color.A == p.A { return false }
        n.Color = p
        return true
      }
      case StyleField.FontFamily {
        if n.FontFamily == parent.FontFamily { return false }
        n.FontFamily = parent.FontFamily
        return true
      }
      case StyleField.FontSize {
        if n.FontSize.Unit == parent.FontSize.Unit && n.FontSize.Value == parent.FontSize.Value { return false }
        n.FontSize = parent.FontSize
        return true
      }
      case StyleField.FontStyle {
        if n.FontStyle == parent.FontStyle { return false }
        n.FontStyle = parent.FontStyle
        return true
      }
      case StyleField.FontWeight {
        if float32(n.FontWeight) == float32(parent.FontWeight) { return false }
        n.FontWeight = parent.FontWeight
        return true
      }
      case StyleField.LetterSpacing {
        if n.LetterSpacing.Unit == parent.LetterSpacing.Unit && n.LetterSpacing.Value == parent.LetterSpacing.Value { return false }
        n.LetterSpacing = parent.LetterSpacing
        return true
      }
      case StyleField.LineHeight {
        if float32(n.LineHeight) == float32(parent.LineHeight) { return false }
        n.LineHeight = parent.LineHeight
        return true
      }
      case StyleField.TextAlign {
        if n.TextAlign == parent.TextAlign { return false }
        n.TextAlign = parent.TextAlign
        return true
      }
      case StyleField.Cursor {
        if n.Cursor == parent.Cursor { return false }
        n.Cursor = parent.Cursor
        return true
      }
      case StyleField.TextWrap {
        if n.TextWrap == parent.TextWrap { return false }
        n.TextWrap = parent.TextWrap
        return true
      }
      case StyleField.TextTransform {
        if n.TextTransform == parent.TextTransform { return false }
        n.TextTransform = parent.TextTransform
        return true
      }
      case StyleField.TextDecoration {
        if n.TextDecoration == parent.TextDecoration { return false }
        n.TextDecoration = parent.TextDecoration
        return true
      }
      case StyleField.TextShadows {
        if !n.HasTextShadowState && !parent.HasTextShadowState { return false }
        let ps = parent.TextShadows
        if sameBoxShadows(n.TextShadows, ps) { return false }
        n.TextShadows = ps
        return true
      }
      case StyleField.TextStrokeWidth {
        if !n.HasTextStrokeState && !parent.HasTextStrokeState { return false }
        let pw = parent.TextStrokeWidth
        if n.TextStrokeWidth.Value == pw.Value { return false }
        n.TextStrokeWidth = Length{ Unit: LengthUnit.Px, Value: pw.Value }
        return true
      }
      case StyleField.TextStrokeColor {
        if !n.HasTextStrokeState && !parent.HasTextStrokeState { return false }
        let pc = parent.TextStrokeColor
        let cc = n.TextStrokeColor
        if cc.R == pc.R && cc.G == pc.G && cc.B == pc.B && cc.A == pc.A { return false }
        n.TextStrokeColor = pc
        return true
      }
      case StyleField.Direction {
        if n.Direction == parent.Direction { return false }
        n.Direction = parent.Direction
        return true
      }
      case StyleField.Language {
        if n.Language == parent.Language { return false }
        n.Language = parent.Language
        return true
      }
      default { return false }
    }
  }

  internal func fieldsMask(n Node, entries StyleEntries?) StyleMask {
    guard let list = entries else { return StyleMask{} }
    if !list.HasLogical && !list.HasPaintBindings && n.Kind != NodeKind.Shape {
      return list.FieldMask
    }
    var m = StyleMask{}
    var cursor = list.Cursor()
    while cursor.MoveNext() {
      if cursor.Current.Payload is PaintBinding { continue }
      let field = cursor.Current.Field
      if !styleFieldApplies(n, field) { continue }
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

  internal func applyList(n Node, entries StyleEntries?, mask StyleMask, initial bool,
    directFast bool, shadow StyleMask, remap bool, ref changedInherited StyleMask) StyleMask {
    guard let list = entries else { return mask }
    let simple = !list.HasDuplicates && !list.HasLogical && !list.HasPaintBindings
    if !simple {
      var cursor = list.Cursor()
      while cursor.MoveNext() {
        if cursor.Current.Payload is PaintBinding { continue }
        let i = cursor.Index
        let field = cursor.Current.Field
        if !styleFieldApplies(n, field) { continue }
        if field == StyleField.Margin || field == StyleField.Padding {
          let edges = field == StyleField.Margin ? marginEdges : paddingEdges
          for edge in edges { layerWinners[int32(edge)] = i }
        } else {
          layerWinners[int32(styleFieldForNode(n, field))] = i
        }
      }
    }
    var m = mask
    var effects = ReconcileEffects.None
    var layoutChanged = false
    var shapingChanged = false
    let hasShadow = !styleMaskEmpty(shadow)
    var cursor = list.Cursor()
    while cursor.MoveNext() {
      let i = cursor.Index
      var e = cursor.Current
      if !simple && e.Payload is PaintBinding { continue }
      if !styleFieldApplies(n, e.Field) { continue }
      if e.Field == StyleField.Direction {
        m = styleMaskWith(m, StyleField.Direction)
        continue
      }
      if e.Field == StyleField.Margin || e.Field == StyleField.Padding {
        let edges = e.Field == StyleField.Margin ? marginEdges : paddingEdges
        for f in edges {
          if !simple && layerWinners[int32(f)] != i { continue }
          m = styleMaskWith(m, f)
          if hasShadow && styleMaskHas(shadow, f) { continue }
          var edge = e
          edge.Field = f
          if !directFast || isRelativeStyleLength(edge) {
            writeField(n, edge, directFast ? true : initial)
          } else {
            applyDirectEntry(n, edge, ref effects, ref layoutChanged, ref shapingChanged, ref changedInherited)
          }
        }
        continue
      }
      let logical = !simple && isLogicalStyleField(e.Field)
      if logical { e.Field = styleFieldForNode(n, e.Field) }
      if !simple && layerWinners[int32(e.Field)] != i { continue }
      m = styleMaskWith(m, e.Field)
      if hasShadow && styleMaskHas(shadow, e.Field) { continue }
      if e.Field == StyleField.BorderRadius {
        n.BorderCornerMask = 0
      } else if isBorderCorner(e.Field) {
        n.BorderCornerMask = n.BorderCornerMask | borderCornerBit(e.Field)
      }
      if !directFast || isRelativeStyleLength(e) {
        writeField(n, e, directFast ? true : (initial || (logical && remap)))
      } else {
        applyDirectEntry(n, e, ref effects, ref layoutChanged, ref shapingChanged, ref changedInherited)
      }
    }
    if directFast { finishDirectList(n, effects, layoutChanged, shapingChanged) }
    return m
  }

  private func finishDirectList(n Node, effects ReconcileEffects, layoutChanged bool, shapingChanged bool) {
    if effects == ReconcileEffects.None { return }
    if shapingChanged && (n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor) {
      if n.Kind == NodeKind.Editor { TextEditorLayouts.Invalidate(n) } else { TextLayouts.Invalidate(n) }
    }
    n.BumpScenePaintVersion()
    if layoutChanged {
      FlexLayoutEngine.Invalidate(n)
      ResolvedLayoutCause = LayoutOrigin.Combine(ResolvedLayoutCause, LayoutOrigin.Current)
    }
    pendingEffects = ReconcileEffects(int32(pendingEffects) | int32(effects))
    VisualDirty = true
  }

  private func applyDirectEntry(n Node, e StyleEntry, ref effects ReconcileEffects,
    ref layoutChanged bool, ref shapingChanged bool, ref changedInherited StyleMask) {
    if !applyFieldValue(n, e, invalidationFor(e.Field), Owner) { return }
    let info = StyleFields.Info(e.Field)
    effects = ReconcileEffects(int32(effects) | int32(info.Effects))
    if (info.Effects & ReconcileEffects.Layout) != ReconcileEffects.None { layoutChanged = true }
    if (int32(info.Flags) & int32(StyleFieldFlags.Shaping)) != 0 { shapingChanged = true }
    if (int32(info.Flags) & int32(StyleFieldFlags.Inheritable)) != 0 {
      changedInherited = styleMaskWith(changedInherited, e.Field)
    }
    if e.Field == StyleField.ScrollbarX || e.Field == StyleField.ScrollbarY { Scrollbars.Queue(n) }
  }

  internal func styleFieldForNode(n Node, f StyleField) StyleField {
    if int32(f) >= int32(StyleField.MarginStart) {
      let rtl = n.Direction == Direction.RightToLeft
      return switch f {
        case StyleField.MarginStart: rtl ? StyleField.MarginRight : StyleField.MarginLeft
        case StyleField.MarginEnd: rtl ? StyleField.MarginLeft : StyleField.MarginRight
        case StyleField.PaddingStart: rtl ? StyleField.PaddingRight : StyleField.PaddingLeft
        case StyleField.PaddingEnd: rtl ? StyleField.PaddingLeft : StyleField.PaddingRight
        case StyleField.Start: rtl ? StyleField.Right : StyleField.Left
        case StyleField.End: rtl ? StyleField.Left : StyleField.Right
        case StyleField.BorderStartWidth: rtl ? StyleField.BorderRightWidth : StyleField.BorderLeftWidth
        case StyleField.BorderEndWidth: rtl ? StyleField.BorderLeftWidth : StyleField.BorderRightWidth
        case StyleField.BorderStartColor: rtl ? StyleField.BorderRightColor : StyleField.BorderLeftColor
        case StyleField.BorderEndColor: rtl ? StyleField.BorderLeftColor : StyleField.BorderRightColor
        case _: throw NotSupportedException("styleFieldForNode: unhandled logical StyleField")
      }
    }
    return f
  }

  private func effectiveDirection(n Node) Direction {
    var result = if let parent = n.Parent { parent.Direction } else { Direction.Auto }
    result = declaredDirection(n.BaseStyle, result)
    if !n.Disabled && n.Hovered { result = declaredDirection(n.HoverStyle, result) }
    if !n.Disabled && n.FocusVisible { result = declaredDirection(n.FocusStyle, result) }
    if !n.Disabled && n.Pressed { result = declaredDirection(n.ActiveStyle, result) }
    if n.Disabled { result = declaredDirection(n.DisabledStyle, result) }
    return result
  }

  private func declaredDirection(entries StyleEntries?, fallback Direction) Direction {
    guard let list = entries else { return fallback }
    if !list.HasDirection { return fallback }
    var result = fallback
    var cursor = list.Cursor()
    while cursor.MoveNext() {
      let entry = cursor.Current
      if entry.Field == StyleField.Direction { result = Direction(int32(entry.A)) }
    }
    return result
  }

  internal func writeField(n Node, e StyleEntry, initial bool) {
    if !initial && !applyingLayoutCommits && Owner?.DeferLayoutTargets == true
      && LayoutOrigin.IsApplication(LayoutOrigin.Current)
      && (styleEffects(e.Field) & (ReconcileEffects.Layout | ReconcileEffects.Content)) != ReconcileEffects.None {
      if layoutCommits.Count == 0 && !isRelativeStyleLength(e) && sameStyleEntry(readField(n, e.Field), e) { return }
      deferLayoutTarget(n, e)
      return
    }
    if isRelativeStyleLength(e) {
      if !initial && Owner?.Preferences.ReducedMotion != true && n.TransitionMs > 0.0
        && transitionSelected(n.TransitionSelection, e.Field)
        && (e.Field == StyleField.TransformTranslateX || e.Field == StyleField.TransformTranslateY
          || e.Field == StyleField.TransformOriginX || e.Field == StyleField.TransformOriginY) {
        if let state = LengthDeclarations.Get(n) {
          let target = entryLength(e)
          for current in state.Values {
            if current.Field != e.Field || current.Value.Unit != target.Unit { continue }
            if let transitions = n.Transitions {
              for transition in transitions {
                if transition.Field == e.Field && transition.Payload is LengthTransitionValues lv
                  && sameLength(lv.To, target) { return }
              }
            }
            if sameLength(current.Value, target) {
              finishTransition(n, e.Field)
              return
            }
            finishTransition(n, e.Field)
            n.Transitions ??= List[Transition]()
            n.Transitions!!.Add(Transition{
              Field: e.Field, Payload: LengthTransitionValues(current.Value, target),
              Easing: n.TransitionEasing, Elapsed: -n.TransitionDelayMs / 1000.0, Duration: n.TransitionMs / 1000.0,
            })
            if !n.TransitionQueued {
              n.TransitionQueued = true
              Animating.Add(NodeMount(n))
            }
            return
          }
        }
      }
      if LengthDeclarations.Set(n, e, this) {
        recordResolvedChange(e.Field)
        pendingEffects = pendingEffects | ReconcileEffects.Layout
      }
      finishTransition(n, e.Field)
      return
    }
    if n.HasRelativeLengths && fieldKind(e.Field) == FieldKind.KLength {
      LengthDeclarations.Set(n, e, this)
    }
    if hasPaintBinding(n, e.Field) || !styleFieldApplies(n, e.Field) {
      finishTransition(n, e.Field)
      return
    }
    if e.Field == StyleField.BoxShadows || e.Field == StyleField.TextShadows {
      writeBoxShadows(n, e, initial)
      return
    }
    let cur = readField(n, e.Field)
    if sameStyleEntry(cur, e) {
      finishTransition(n, e.Field)
      if e.Field == StyleField.BorderRadius && writeDirect(n, e) { recordResolvedChange(e.Field) }
      return
    }
    if initial || Owner?.Preferences.ReducedMotion == true || n.TransitionMs <= 0.0 || !lerpable(e.Field)
      || !transitionSelected(n.TransitionSelection, e.Field)
      || (fieldKind(e.Field) == FieldKind.KLength && cur.B != e.B)
      || ((e.Field == StyleField.BackgroundGradient || e.Field == StyleField.ShapeFillGradient)
        && !compatibleGradients(entryGradient(cur), entryGradient(e)))
      || (e.Field == StyleField.DashIntervals && !compatibleDashIntervals(entryDashes(cur), entryDashes(e))) {
      finishTransition(n, e.Field)
      var direct = e
      if e.Field == StyleField.DashIntervals && !initial && Owner?.Preferences.ReducedMotion != true
        && n.TransitionMs > 0.0 && transitionSelected(n.TransitionSelection, StyleField.DashOffset) {
        if let target = entryDashes(e) {
          let offset = n.Dashes?.Offset ?? 0.0
          if target.Offset != offset { direct = StyleEntry{ Field: e.Field, Payload: DashPattern(target, offset) } }
        }
      }
      if writeDirectWithInvalidation(n, direct, invalidationFor(e.Field), Owner) {
        if e.Field == StyleField.ScrollbarX || e.Field == StyleField.ScrollbarY { Scrollbars.Queue(n) }
        recordResolvedChange(e.Field)
      }
      return
    }
    startOrRetarget(n, e, cur)
  }

  internal func writeBoxShadows(n Node, e StyleEntry, initial bool) {
    let cur = readField(n, e.Field)
    if sameStyleEntry(cur, e) {
      finishTransition(n, e.Field)
      return
    }
    if initial || Owner?.Preferences.ReducedMotion == true || n.TransitionMs <= 0.0
      || !transitionSelected(n.TransitionSelection, e.Field)
      || !boxShadowListsCompatible(entryShadows(cur), entryShadows(e))
      || (e.Field == StyleField.TextShadows && boxShadowCount(entryShadows(cur)) != boxShadowCount(entryShadows(e))) {
      finishTransition(n, e.Field)
      if writeDirectWithInvalidation(n, e, PaintResourceInvalidated, Owner) { recordResolvedChange(e.Field) }
      return
    }
    startOrRetargetBoxShadows(n, e, cur)
  }

  internal func startOrRetarget(n Node, e StyleEntry, cur StyleEntry) {
    n.Transitions ??= List[Transition]()
    let list = n.Transitions!!
    var index = -1
    for i in 0 ... list.Count {
      let current = list[i]
      if current.Field != e.Field { continue }
      let sameTarget = if current.Payload is GradientTransitionValues values {
        sameGradient(values.To, entryGradient(e))
      } else if current.Payload is Float64TransitionValues values {
        values.To == entryFloat64(e)
      } else if current.Payload is DashTransitionValues values {
        sameDashIntervals(values.To, entryDashes(e))
      } else {
        current.ToA == e.A && current.ToB == e.B && current.ToC == e.C && current.ToD == e.D
      }
      if sameTarget { return }
      index = i
      break
    }
    if e.Field is StyleField.OutlineWidth or StyleField.OutlineColor or StyleField.OutlineOffset {
      Outlining.PrepareTransition(n)
    } else if e.Field is StyleField.TextStrokeWidth or StyleField.TextStrokeColor {
      TextStroking.PrepareTransition(n)
      propagateInherited(n, e.Field, prepareStroke: true)
    }
    var payload object? = nil
    if e.Field == StyleField.BackgroundGradient || e.Field == StyleField.ShapeFillGradient {
      payload = GradientTransitionValues(entryGradient(cur)!!, entryGradient(e)!!)
    } else if e.Field == StyleField.DashIntervals {
      let values = DashTransitionValues(entryDashes(cur)!!, entryDashes(e)!!)
      n.Dashes = values.Work
      payload = values
    } else if fieldKind(e.Field) == FieldKind.KFloat64 {
      payload = Float64TransitionValues(entryFloat64(cur), entryFloat64(e))
      if e.Field == StyleField.DashOffset {
        if let dashes = n.Dashes {
          if !dashes.TransitionOwned { n.Dashes = DashPattern(dashes, dashes.Offset) }
        } else {
          n.Dashes = DashPattern([]float64{}, 0.0){ .TransitionOwned: true }
        }
      }
    }
    let next = Transition{
      Field: e.Field,
      FromA: cur.A, FromB: cur.B, FromC: cur.C, FromD: cur.D,
      ToA: e.A, ToB: e.B, ToC: e.C, ToD: e.D, Payload: payload,
      Easing: n.TransitionEasing, Elapsed: -n.TransitionDelayMs / 1000.0, Duration: n.TransitionMs / 1000.0,
    }
    if index < 0 { list.Add(next) } else { list[index] = next }
    if !n.TransitionQueued {
      n.TransitionQueued = true
      Animating.Add(NodeMount(n))
    }
  }

  internal func startOrRetargetBoxShadows(n Node, e StyleEntry, cur StyleEntry) {
    n.Transitions ??= List[Transition]()
    let list = n.Transitions!!
    var index = -1
    for i in 0 ... list.Count {
      if list[i].Field != e.Field { continue }
      if list[i].Payload is ShadowTransitionValues sv && sameBoxShadows(sv.Target, entryShadows(e)) { return }
      index = i
      break
    }
    let values = ShadowTransitionValues(entryShadows(cur), entryShadows(e))
    let next = Transition{
      Field: e.Field, Payload: values,
      Easing: n.TransitionEasing, Elapsed: -n.TransitionDelayMs / 1000.0, Duration: n.TransitionMs / 1000.0,
    }
    if index < 0 { list.Add(next) } else { list[index] = next }
    if e.Field == StyleField.TextShadows {
      Array.Copy(values.From, values.Working, values.From.Length)
      n.TextShadows = values.Working
      propagateInherited(n, e.Field)
    }
    if !n.TransitionQueued {
      n.TransitionQueued = true
      Animating.Add(NodeMount(n))
    }
  }

  internal func finishTransition(n Node, f StyleField) bool {
    guard let list = n.Transitions else { return false }
    for i in 0 ... list.Count {
      if list[i].Field == f {
        list.RemoveAt(i)
        return true
      }
    }
    return false
  }

  internal func Advance(dt float64) {
    advancePaintBindings()
    for var ni = Animating.Count; ni > 0; ni-- {
      guard let n = Animating[ni - 1].Current else {
        Animating.RemoveAt(ni - 1)
        continue
      }
      guard let list = n.Transitions else {
        n.TransitionQueued = false
        Animating.RemoveAt(ni - 1)
        continue
      }
      for var ti = list.Count; ti > 0; ti-- {
        var tr = list[ti - 1]
        if isBorderCorner(tr.Field) && styleMaskHas(n.LocalMask, tr.Field)
          && !hasBorderCorner(n.BorderCornerMask, tr.Field) {
          list.RemoveAt(ti - 1)
          continue
        }
        tr.Elapsed = Owner?.Preferences.ReducedMotion == true ? Math.Max(tr.Duration, 1.0) : tr.Elapsed + dt
        if tr.Elapsed <= 0.0 {
          list[ti - 1] = tr
          continue
        }
        let t = tr.Duration <= 0.0 ? 1.0 : Math.Min(1.0, tr.Elapsed / tr.Duration)
        let progress = ease(tr.Easing, t)
        let ft = float32(progress)
        if tr.Payload is LengthTransitionValues lv {
          let from = lv.From
          let to = lv.To
          lv.Working.Value = Length{
            Unit: to.Unit,
            Value: from.Value + (to.Value - from.Value) * ft,
            PercentPart: from.PercentPart + (to.PercentPart - from.PercentPart) * ft,
            EmPart: from.EmPart + (to.EmPart - from.EmPart) * ft,
            RemPart: from.RemPart + (to.RemPart - from.RemPart) * ft,
            VwPart: from.VwPart + (to.VwPart - from.VwPart) * ft,
            VhPart: from.VhPart + (to.VhPart - from.VhPart) * ft,
          }
          if LengthDeclarations.Set(n, StyleEntry{ Field: tr.Field, Payload: lv.Working }, this) {
            recordResolvedChange(tr.Field)
            pendingEffects = pendingEffects | ReconcileEffects.Layout
          }
        } else if tr.Payload is ShadowTransitionValues sv {
          lerpBoxShadows(sv.From, sv.To, sv.Working, ft)
          let next []?BoxShadow = if t >= 1.0 { sv.Target } else { sv.Working }
          if tr.Field == StyleField.BoxShadows { n.BoxShadows = next } else { n.TextShadows = next }
          n.BumpScenePaintVersion()
          recordResolvedChange(tr.Field)
        } else if tr.Payload is GradientTransitionValues gv {
          gv.Sample(progress)
          let next = t >= 1.0 ? gv.To : gv.Work
          if tr.Field == StyleField.ShapeFillGradient { n.ShapeFillGradient = next } else { n.BackgroundGradient = next }
          n.BumpScenePaintVersion()
          recordResolvedChange(tr.Field)
        } else if tr.Payload is DashTransitionValues dv {
          dv.Sample(progress)
          n.BumpScenePaintVersion()
          recordResolvedChange(tr.Field)
        } else {
          if writeDirectWithInvalidation(n, interpolatedTransitionEntry(tr, progress), PaintResourceInvalidated, Owner) {
            recordResolvedChange(tr.Field)
          }
        }
        if inheritable(tr.Field) { propagateInherited(n, tr.Field) }
        if t >= 1.0 { list.RemoveAt(ti - 1) } else { list[ti - 1] = tr }
      }
      if list.Count == 0 {
        n.TransitionQueued = false
        Animating.RemoveAt(ni - 1)
      }
    }
  }

  private func interpolatedTransitionEntry(tr Transition, progress float64) StyleEntry {
    if tr.Payload is Float64TransitionValues values {
      let value = if progress >= 1.0 { values.To } else { values.From + (values.To - values.From) * progress }
      return float64StyleEntry(tr.Field, value)
    }
    let t = float32(progress)
    if fieldKind(tr.Field) != FieldKind.KColor {
      return StyleEntry{
        Field: tr.Field,
        A: tr.FromA + (tr.ToA - tr.FromA) * t, B: tr.FromB + (tr.ToB - tr.FromB) * t,
        C: tr.FromC + (tr.ToC - tr.FromC) * t, D: tr.FromD + (tr.ToD - tr.FromD) * t,
      }
    }
    let fromWeight = tr.FromD * (1.0F - t)
    let toWeight = tr.ToD * t
    let alpha = fromWeight + toWeight
    if alpha <= 0.0F {
      return StyleEntry{
        Field: tr.Field,
        A: tr.FromA + (tr.ToA - tr.FromA) * t, B: tr.FromB + (tr.ToB - tr.FromB) * t,
        C: tr.FromC + (tr.ToC - tr.FromC) * t, D: 0.0F,
      }
    }
    return StyleEntry{
      Field: tr.Field,
      A: (tr.FromA * fromWeight + tr.ToA * toWeight) / alpha,
      B: (tr.FromB * fromWeight + tr.ToB * toWeight) / alpha,
      C: (tr.FromC * fromWeight + tr.ToC * toWeight) / alpha,
      D: alpha,
    }
  }

  internal func propagateInherited(parent Node, f StyleField, prepareStroke bool = false) {
    let source = readField(parent, f)
    for i in 0 ... parent.Children.Count {
      propagateInheritedChild(parent, parent.Children[i], f, source, prepareStroke)
    }
    for child in ScrollbarParts.Children(parent) {
      propagateInheritedChild(parent, child, f, source, prepareStroke)
    }
  }

  private func propagateInheritedChild(parent Node, child Node, f StyleField, source StyleEntry, prepareStroke bool) {
    if styleMaskHas(child.LocalMask, f) { return }
    if let store = DebugOverrides {
      if let state = store.State(child) {
        if state.Values.ContainsKey(f) { return }
      }
    }
    finishTransition(child, f)
    if prepareStroke { TextStroking.PrepareTransition(child) }
    if f == StyleField.TextShadows {
      child.TextShadows = parent.TextShadows
      child.BumpScenePaintVersion()
      recordResolvedChange(f)
    } else if writeDirectWithInvalidation(child, source, PaintResourceInvalidated, Owner) {
      recordResolvedChange(f)
    }
    propagateInherited(child, f, prepareStroke)
  }

  private func recordResolvedChange(f StyleField) {
    let eff = styleEffects(f)
    if (eff & (ReconcileEffects.Layout | ReconcileEffects.Content)) != ReconcileEffects.None {
      ResolvedLayoutCause = LayoutOrigin.Combine(ResolvedLayoutCause, LayoutOrigin.Current)
    }
    pendingEffects = ReconcileEffects(int32(pendingEffects) | int32(eff))
    VisualDirty = true
  }

  internal func FinishDebugTransition(n Node, f StyleField) { finishTransition(n, f) }
  internal func RecordDebugResolvedChange(f StyleField) { recordResolvedChange(f) }
  internal func PropagateDebugInheritance(n Node, f StyleField) { propagateInherited(n, f) }
  private func invalidationFor(f StyleField) Action? ->
    if f == StyleField.ShaderEffect { ShaderEffectInvalidated } else { PaintResourceInvalidated }
}

internal func styleFieldApplies(n Node, f StyleField) bool ->
  n.Kind != NodeKind.Shape || !StyleFields.Has(f, StyleFieldFlags.ShapeExcluded)

internal func isLogicalStyleField(f StyleField) bool -> int32(f) >= int32(StyleField.MarginStart)

internal func ease(e Easing, t float64) float64 {
  if e == Easing.EaseIn { return t * t }
  if e == Easing.EaseOut { return 1.0 - (1.0 - t) * (1.0 - t) }
  return if e == Easing.EaseInOut { t < 0.5 ? 2.0 * t * t : 1.0 - (1.0 - t) * (1.0 - t) * 2.0 } else { t }
}

internal func lerpable(f StyleField) bool -> StyleFields.Has(f, StyleFieldFlags.Lerpable)
internal func inheritable(f StyleField) bool -> StyleFields.Has(f, StyleFieldFlags.Inheritable)
internal func writeDirect(n Node, e StyleEntry) bool -> writeDirectWithInvalidation(n, e, nil)

internal func writeDirectWithInvalidation(n Node, e StyleEntry, invalidated Action?, owner Window? = nil) bool {
  if !styleFieldApplies(n, e.Field) { return false }
  if !applyFieldValue(n, e, invalidated, owner) { return false }
  let info = StyleFields.Info(e.Field)
  if (int32(info.Flags) & int32(StyleFieldFlags.Shaping)) != 0
    && (n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor) {
    if n.Kind == NodeKind.Editor { TextEditorLayouts.Invalidate(n) } else { TextLayouts.Invalidate(n) }
  }
  n.BumpScenePaintVersion()
  if (info.Effects & ReconcileEffects.Layout) != ReconcileEffects.None { FlexLayoutEngine.Invalidate(n) }
  return true
}

private func sameNodeLength(a NodeLength, b NodeLength) bool -> a.Unit == b.Unit && a.Value == b.Value
private func sameColorValue(a Color, b Color) bool -> a.R == b.R && a.G == b.G && a.B == b.B && a.A == b.A
private func entryNodeLen(e StyleEntry) NodeLength -> NodeLength{ Unit: LengthUnit(int32(e.B)), Value: e.A }
private func entryColorVal(e StyleEntry) Color -> Color.FromNormalized(e.A, e.B, e.C, e.D)

// Single canonical field writer shared by fast-path list apply, transitions, paint slots, and debug overrides.
// Returns true iff the stored node state actually changed.
internal func applyFieldValue(n Node, e StyleEntry, invalidated Action?, owner Window?) bool {
  switch e.Field {
    case StyleField.Direction {
      let v = Direction(int32(e.A))
      if n.Direction == v { return false }
      n.Direction = v
      return true
    }
    case StyleField.Width {
      let v = entryNodeLen(e)
      if sameNodeLength(n.Width, v) { return false }
      n.Width = v
      return true
    }
    case StyleField.Height {
      let v = entryNodeLen(e)
      if sameNodeLength(n.Height, v) { return false }
      n.Height = v
      return true
    }
    case StyleField.MinWidth {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MinWidth, v) { return false }
      n.MinWidth = v
      return true
    }
    case StyleField.MinHeight {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MinHeight, v) { return false }
      n.MinHeight = v
      return true
    }
    case StyleField.MaxWidth {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MaxWidth, v) { return false }
      n.MaxWidth = v
      return true
    }
    case StyleField.MaxHeight {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MaxHeight, v) { return false }
      n.MaxHeight = v
      return true
    }
    case StyleField.AspectRatio {
      if n.AspectRatio == e.A { return false }
      n.AspectRatio = e.A
      return true
    }
    case StyleField.PaddingLeft {
      let v = entryNodeLen(e)
      if sameNodeLength(n.PaddingLeft, v) { return false }
      n.PaddingLeft = v
      return true
    }
    case StyleField.PaddingTop {
      let v = entryNodeLen(e)
      if sameNodeLength(n.PaddingTop, v) { return false }
      n.PaddingTop = v
      return true
    }
    case StyleField.PaddingRight {
      let v = entryNodeLen(e)
      if sameNodeLength(n.PaddingRight, v) { return false }
      n.PaddingRight = v
      return true
    }
    case StyleField.PaddingBottom {
      let v = entryNodeLen(e)
      if sameNodeLength(n.PaddingBottom, v) { return false }
      n.PaddingBottom = v
      return true
    }
    case StyleField.MarginLeft {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MarginLeft, v) { return false }
      n.MarginLeft = v
      return true
    }
    case StyleField.MarginTop {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MarginTop, v) { return false }
      n.MarginTop = v
      return true
    }
    case StyleField.MarginRight {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MarginRight, v) { return false }
      n.MarginRight = v
      return true
    }
    case StyleField.MarginBottom {
      let v = entryNodeLen(e)
      if sameNodeLength(n.MarginBottom, v) { return false }
      n.MarginBottom = v
      return true
    }
    case StyleField.Gap {
      let v = entryNodeLen(e)
      if sameNodeLength(n.Gap, v) { return false }
      n.Gap = v
      return true
    }
    case StyleField.RowGap {
      let v = entryNodeLen(e)
      if sameNodeLength(n.RowGap, v) { return false }
      n.RowGap = v
      return true
    }
    case StyleField.ColumnGap {
      let v = entryNodeLen(e)
      if sameNodeLength(n.ColumnGap, v) { return false }
      n.ColumnGap = v
      return true
    }
    case StyleField.FlexDirection {
      let v = FlexDirection(int32(e.A))
      if n.FlexDirection == v { return false }
      n.FlexDirection = v
      return true
    }
    case StyleField.FlexWrap {
      let v = FlexWrap(int32(e.A))
      if n.FlexWrap == v { return false }
      n.FlexWrap = v
      return true
    }
    case StyleField.JustifyContent {
      let v = JustifyContent(int32(e.A))
      if n.JustifyContent == v { return false }
      n.JustifyContent = v
      return true
    }
    case StyleField.AlignItems {
      let v = AlignItems(int32(e.A))
      if n.AlignItems == v { return false }
      n.AlignItems = v
      return true
    }
    case StyleField.AlignSelf {
      let v = AlignSelf(int32(e.A))
      if n.AlignSelf == v { return false }
      n.AlignSelf = v
      return true
    }
    case StyleField.AlignContent {
      let v = AlignContent(int32(e.A))
      if n.AlignContent == v { return false }
      n.AlignContent = v
      return true
    }
    case StyleField.FlexGrow {
      if n.FlexGrow == e.A { return false }
      n.FlexGrow = e.A
      return true
    }
    case StyleField.FlexShrink {
      if n.FlexShrink == e.A { return false }
      n.FlexShrink = e.A
      return true
    }
    case StyleField.FlexBasis {
      let v = entryNodeLen(e)
      if sameNodeLength(n.FlexBasis, v) { return false }
      n.FlexBasis = v
      return true
    }
    case StyleField.Position {
      let v = PositionType(int32(e.A))
      if n.Position == v { return false }
      n.Position = v
      return true
    }
    case StyleField.Left {
      let v = entryNodeLen(e)
      if sameNodeLength(n.Left, v) { return false }
      n.Left = v
      return true
    }
    case StyleField.Top {
      let v = entryNodeLen(e)
      if sameNodeLength(n.Top, v) { return false }
      n.Top = v
      return true
    }
    case StyleField.Right {
      let v = entryNodeLen(e)
      if sameNodeLength(n.Right, v) { return false }
      n.Right = v
      return true
    }
    case StyleField.Bottom {
      let v = entryNodeLen(e)
      if sameNodeLength(n.Bottom, v) { return false }
      n.Bottom = v
      return true
    }
    case StyleField.Display {
      let v = Display(int32(e.A))
      if n.Display == v { return false }
      n.Display = v
      return true
    }
    case StyleField.Visibility {
      let v = Visibility(int32(e.A))
      if n.Visibility == v { return false }
      n.Visibility = v
      return true
    }
    case StyleField.ScrollbarVisibilityX {
      let v = ScrollbarVisibility(int32(e.A))
      if n.ScrollbarVisibilityX == v { return false }
      n.ScrollbarVisibilityX = v
      ScrollState.ResetActivity(n)
      return true
    }
    case StyleField.ScrollbarVisibilityY {
      let v = ScrollbarVisibility(int32(e.A))
      if n.ScrollbarVisibilityY == v { return false }
      n.ScrollbarVisibilityY = v
      ScrollState.ResetActivity(n)
      return true
    }
    case StyleField.ScrollbarX {
      let v = entryScrollbar(e)
      if sameScrollbar(n.ScrollbarX, v) { return false }
      n.ScrollbarX = v
      ScrollState.ResetActivity(n)
      return true
    }
    case StyleField.ScrollbarY {
      let v = entryScrollbar(e)
      if sameScrollbar(n.ScrollbarY, v) { return false }
      n.ScrollbarY = v
      ScrollState.ResetActivity(n)
      return true
    }
    case StyleField.BorderStyle {
      let v = BorderStyle(int32(e.A))
      if n.BorderStyle == v { return false }
      n.BorderStyle = v
      return true
    }
    case StyleField.BlendMode {
      let v = BlendMode(int32(e.A))
      if n.BlendMode == v { return false }
      n.BlendMode = v
      return true
    }
    case StyleField.OverflowX {
      let v = Overflow(int32(e.A))
      if n.OverflowX == v { return false }
      n.OverflowX = v
      ScrollTopology.Invalidate(n)
      return true
    }
    case StyleField.OverflowY {
      let v = Overflow(int32(e.A))
      if n.OverflowY == v { return false }
      n.OverflowY = v
      ScrollTopology.Invalidate(n)
      return true
    }
    case StyleField.BackgroundColor {
      let v = entryColorVal(e)
      if sameColorValue(n.BackgroundColor, v) { return false }
      n.BackgroundColor = v
      return true
    }
    case StyleField.BackgroundGradient {
      let v = entryGradient(e)
      if sameGradient(n.BackgroundGradient, v) { return false }
      n.BackgroundGradient = v
      return true
    }
    case StyleField.BackgroundImageSource {
      let v = entryImageSource(e)
      if BackgroundImageLayouts.Source(n) == v { return false }
      BackgroundImageLayouts.SetSource(n, v, invalidated, owner)
      return true
    }
    case StyleField.ShaderEffect {
      let v = entryShaderEffect(e)
      if n.ShaderEffect == v { return false }
      ShaderEffectStyles.Set(n, v, invalidated)
      return true
    }
    case StyleField.BackgroundImageFit {
      let v = ImageFit(int32(e.A))
      if n.BackgroundImageFit == v { return false }
      n.BackgroundImageFit = v
      return true
    }
    case StyleField.ClipPath {
      let v = entryPath(e)
      if samePath(ClipPaths.Path(n), v) { return false }
      ClipPaths.SetPath(n, v)
      return true
    }
    case StyleField.ClipPathFit {
      let v = ShapeFit(int32(e.A))
      if ClipPaths.Fit(n) == v { return false }
      ClipPaths.SetFit(n, v)
      return true
    }
    case StyleField.ClipPathFillRule {
      let v = FillRule(int32(e.A))
      if ClipPaths.FillRule(n) == v { return false }
      ClipPaths.SetFillRule(n, v)
      return true
    }
    case StyleField.BorderRadius {
      let radius = entryNodeLen(e)
      var changed = !sameNodeLength(n.BorderRadius, radius)
      n.BorderRadius = radius
      let cm = n.BorderCornerMask
      if (cm & uint8(1)) == uint8(0) && !sameNodeLength(n.BorderTopLeftRadius, radius) {
        n.BorderTopLeftRadius = radius
        changed = true
      }
      if (cm & uint8(2)) == uint8(0) && !sameNodeLength(n.BorderTopRightRadius, radius) {
        n.BorderTopRightRadius = radius
        changed = true
      }
      if (cm & uint8(4)) == uint8(0) && !sameNodeLength(n.BorderBottomLeftRadius, radius) {
        n.BorderBottomLeftRadius = radius
        changed = true
      }
      if (cm & uint8(8)) == uint8(0) && !sameNodeLength(n.BorderBottomRightRadius, radius) {
        n.BorderBottomRightRadius = radius
        changed = true
      }
      return changed
    }
    case StyleField.BorderTopLeftRadius {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderTopLeftRadius, v) { return false }
      n.BorderTopLeftRadius = v
      return true
    }
    case StyleField.BorderTopRightRadius {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderTopRightRadius, v) { return false }
      n.BorderTopRightRadius = v
      return true
    }
    case StyleField.BorderBottomLeftRadius {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderBottomLeftRadius, v) { return false }
      n.BorderBottomLeftRadius = v
      return true
    }
    case StyleField.BorderBottomRightRadius {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderBottomRightRadius, v) { return false }
      n.BorderBottomRightRadius = v
      return true
    }
    case StyleField.BorderLeftWidth {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderLeftWidth, v) { return false }
      n.BorderLeftWidth = v
      return true
    }
    case StyleField.BorderTopWidth {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderTopWidth, v) { return false }
      n.BorderTopWidth = v
      return true
    }
    case StyleField.BorderRightWidth {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderRightWidth, v) { return false }
      n.BorderRightWidth = v
      return true
    }
    case StyleField.BorderBottomWidth {
      let v = entryNodeLen(e)
      if sameNodeLength(n.BorderBottomWidth, v) { return false }
      n.BorderBottomWidth = v
      return true
    }
    case StyleField.BorderLeftColor {
      let v = entryColorVal(e)
      if sameColorValue(n.BorderLeftColor, v) { return false }
      n.BorderLeftColor = v
      return true
    }
    case StyleField.BorderTopColor {
      let v = entryColorVal(e)
      if sameColorValue(n.BorderTopColor, v) { return false }
      n.BorderTopColor = v
      return true
    }
    case StyleField.BorderRightColor {
      let v = entryColorVal(e)
      if sameColorValue(n.BorderRightColor, v) { return false }
      n.BorderRightColor = v
      return true
    }
    case StyleField.BorderBottomColor {
      let v = entryColorVal(e)
      if sameColorValue(n.BorderBottomColor, v) { return false }
      n.BorderBottomColor = v
      return true
    }
    case StyleField.ShapeStrokeWidth {
      let v = entryNodeLen(e)
      if sameNodeLength(n.ShapeStrokeWidth, v) { return false }
      n.ShapeStrokeWidth = v
      return true
    }
    case StyleField.ShapeStrokeColor {
      let v = entryColorVal(e)
      if sameColorValue(n.ShapeStrokeColor, v) { return false }
      n.ShapeStrokeColor = v
      return true
    }
    case StyleField.ShapeFillColor {
      let v = entryColorVal(e)
      if sameColorValue(n.ShapeFillColor, v) { return false }
      n.ShapeFillColor = v
      return true
    }
    case StyleField.ShapeFillGradient {
      let v = entryGradient(e)
      if sameGradient(n.ShapeFillGradient, v) { return false }
      n.ShapeFillGradient = v
      return true
    }
    case StyleField.OutlineWidth {
      let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      if n.OutlineWidth.Value == v.Value { return false }
      n.OutlineWidth = v
      return true
    }
    case StyleField.OutlineColor {
      let v = entryColorVal(e)
      if sameColorValue(n.OutlineColor, v) { return false }
      n.OutlineColor = v
      return true
    }
    case StyleField.OutlineOffset {
      let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      if n.OutlineOffset.Value == v.Value { return false }
      n.OutlineOffset = v
      return true
    }
    case StyleField.Opacity {
      if n.Opacity == e.A { return false }
      n.Opacity = e.A
      return true
    }
    case StyleField.BackdropBlur {
      if n.BackdropBlur == e.A { return false }
      n.BackdropBlur = e.A
      return true
    }
    case StyleField.BoxShadows {
      let v = entryShadows(e)
      if sameBoxShadows(n.BoxShadows, v) { return false }
      n.BoxShadows = v
      return true
    }
    case StyleField.TextShadows {
      let v = entryShadows(e)
      if sameBoxShadows(n.TextShadows, v) { return false }
      n.TextShadows = v
      return true
    }
    case StyleField.TextStrokeWidth {
      let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      if n.TextStrokeWidth.Value == v.Value { return false }
      n.TextStrokeWidth = v
      return true
    }
    case StyleField.TextStrokeColor {
      let v = entryColorVal(e)
      if sameColorValue(n.TextStrokeColor, v) { return false }
      n.TextStrokeColor = v
      return true
    }
    case StyleField.FontSize {
      let v = entryNodeLen(e)
      if sameNodeLength(n.FontSize, v) { return false }
      n.FontSize = v
      return true
    }
    case StyleField.Color {
      let v = entryColorVal(e)
      if sameColorValue(n.Color, v) { return false }
      n.Color = v
      return true
    }
    case StyleField.FontFamily {
      let v = entryText(e) ?? ""
      if n.FontFamily == v { return false }
      n.FontFamily = v
      return true
    }
    case StyleField.Language {
      let v = entryText(e) ?? ""
      if n.Language == v { return false }
      n.Language = v
      return true
    }
    case StyleField.FontWeight {
      if float32(n.FontWeight) == e.A { return false }
      n.FontWeight = float64(e.A)
      return true
    }
    case StyleField.FontStyle {
      let v = FontStyle(int32(e.A))
      if n.FontStyle == v { return false }
      n.FontStyle = v
      return true
    }
    case StyleField.LetterSpacing {
      let v = entryNodeLen(e)
      if sameNodeLength(n.LetterSpacing, v) { return false }
      n.LetterSpacing = v
      return true
    }
    case StyleField.LineHeight {
      if float32(n.LineHeight) == e.A { return false }
      n.LineHeight = float64(e.A)
      return true
    }
    case StyleField.TextAlign {
      let v = TextAlign(int32(e.A))
      if n.TextAlign == v { return false }
      n.TextAlign = v
      return true
    }
    case StyleField.TextDecoration {
      let v = TextDecoration(int32(e.A))
      if n.TextDecoration == v { return false }
      n.TextDecoration = v
      return true
    }
    case StyleField.TextWrap {
      let v = TextWrap(int32(e.A))
      if n.TextWrap == v { return false }
      n.TextWrap = v
      return true
    }
    case StyleField.TextTrimming {
      let v = TextTrimming(int32(e.A))
      if n.TextTrimming == v { return false }
      n.TextTrimming = v
      return true
    }
    case StyleField.TextMaxLines {
      let v = (int32(e.A) << 16) | int32(e.B)
      if n.TextMaxLines == v { return false }
      n.TextMaxLines = v
      return true
    }
    case StyleField.TextTransform {
      let v = TextTransform(int32(e.A))
      if n.TextTransform == v { return false }
      n.TextTransform = v
      return true
    }
    case StyleField.Cursor {
      let v = Cursor(int32(e.A))
      if n.Cursor == v { return false }
      n.Cursor = v
      return true
    }
    case StyleField.TransformTranslateX {
      let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      let cur = Transforming.TranslateX(n)
      if cur.Unit == v.Unit && cur.Value == v.Value { return false }
      Transforming.SetTranslateX(n, v)
      return true
    }
    case StyleField.TransformTranslateY {
      let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      let cur = Transforming.TranslateY(n)
      if cur.Unit == v.Unit && cur.Value == v.Value { return false }
      Transforming.SetTranslateY(n, v)
      return true
    }
    case StyleField.TransformRotate {
      if Transforming.Rotate(n) == e.A { return false }
      Transforming.SetRotate(n, e.A)
      return true
    }
    case StyleField.TransformScale {
      if Transforming.Scale(n) == e.A { return false }
      Transforming.SetScale(n, e.A)
      return true
    }
    case StyleField.TransformScaleX {
      if Transforming.ScaleX(n) == e.A { return false }
      Transforming.SetScaleX(n, e.A)
      return true
    }
    case StyleField.TransformScaleY {
      if Transforming.ScaleY(n) == e.A { return false }
      Transforming.SetScaleY(n, e.A)
      return true
    }
    case StyleField.TransformSkewX {
      if Transforming.SkewX(n) == e.A { return false }
      Transforming.SetSkewX(n, e.A)
      return true
    }
    case StyleField.TransformSkewY {
      if Transforming.SkewY(n) == e.A { return false }
      Transforming.SetSkewY(n, e.A)
      return true
    }
    case StyleField.TransformOriginX {
      let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      let cur = Transforming.OriginX(n)
      if cur.Unit == v.Unit && cur.Value == v.Value { return false }
      Transforming.SetOriginX(n, v)
      return true
    }
    case StyleField.TransformOriginY {
      let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      let cur = Transforming.OriginY(n)
      if cur.Unit == v.Unit && cur.Value == v.Value { return false }
      Transforming.SetOriginY(n, v)
      return true
    }
    case StyleField.ShapeCornerRadius {
      let v = entryFloat64(e)
      if n.ShapeCornerRadius == v { return false }
      n.ShapeCornerRadius = v
      return true
    }
    case StyleField.StrokeStart {
      let v = entryFloat64(e)
      if n.StrokeStart == v { return false }
      n.StrokeStart = v
      return true
    }
    case StyleField.StrokeEnd {
      let v = entryFloat64(e)
      if n.StrokeEnd == v { return false }
      n.StrokeEnd = v
      return true
    }
    case StyleField.MiterLimit {
      let v = entryFloat64(e)
      if n.MiterLimit == v { return false }
      n.MiterLimit = v
      return true
    }
    case StyleField.DashOffset {
      let v = entryFloat64(e)
      if (n.Dashes?.Offset ?? 0.0) == v { return false }
      if let dashes = n.Dashes {
        if dashes.TransitionOwned { dashes.SetOffset(v) } else { n.Dashes = DashPattern(dashes, v) }
      } else {
        n.Dashes = DashPattern([]float64{}, v){ .TransitionOwned: true }
      }
      return true
    }
    case StyleField.DashIntervals {
      let v = entryDashes(e)
      if sameDashIntervals(n.Dashes, v) { return false }
      n.Dashes = v
      return true
    }
    case StyleField.SelectionColor {
      let v = entryColorVal(e)
      if sameColorValue(n.SelectionColor, v) { return false }
      n.SelectionColor = v
      return true
    }
    case StyleField.CaretColor {
      let v = entryColorVal(e)
      if sameColorValue(n.EditorCaretColor, v) { return false }
      n.EditorCaretColor = v
      return true
    }
    case StyleField.ZIndex {
      let v = (int32(e.A) << 16) | int32(e.B)
      if n.ZIndex == v { return false }
      n.ZIndex = v
      return true
    }
    default { throw NotSupportedException("applyFieldValue: unhandled StyleField") }
  }
}

private func packNodeLength(f StyleField, v NodeLength) StyleEntry -> StyleEntry{ Field: f, A: v.Value, B: float32(int32(v.Unit)) }
private func packColor(f StyleField, v Color) StyleEntry -> StyleEntry{ Field: f, A: v.R, B: v.G, C: v.B, D: v.A }

// The reverse of applyFieldValue: node field -> packed StyleEntry, same slot rules.
internal func readField(n Node, f StyleField) StyleEntry -> switch f {
  case StyleField.Direction: StyleEntry{ Field: f, A: float32(int32(n.Direction)) }
  case StyleField.Width: packNodeLength(f, n.Width)
  case StyleField.Height: packNodeLength(f, n.Height)
  case StyleField.MinWidth: packNodeLength(f, n.MinWidth)
  case StyleField.MinHeight: packNodeLength(f, n.MinHeight)
  case StyleField.MaxWidth: packNodeLength(f, n.MaxWidth)
  case StyleField.MaxHeight: packNodeLength(f, n.MaxHeight)
  case StyleField.AspectRatio: StyleEntry{ Field: f, A: n.AspectRatio }
  case StyleField.PaddingLeft: packNodeLength(f, n.PaddingLeft)
  case StyleField.PaddingTop: packNodeLength(f, n.PaddingTop)
  case StyleField.PaddingRight: packNodeLength(f, n.PaddingRight)
  case StyleField.PaddingBottom: packNodeLength(f, n.PaddingBottom)
  case StyleField.MarginLeft: packNodeLength(f, n.MarginLeft)
  case StyleField.MarginTop: packNodeLength(f, n.MarginTop)
  case StyleField.MarginRight: packNodeLength(f, n.MarginRight)
  case StyleField.MarginBottom: packNodeLength(f, n.MarginBottom)
  case StyleField.Gap: packNodeLength(f, n.Gap)
  case StyleField.RowGap: packNodeLength(f, n.RowGap)
  case StyleField.ColumnGap: packNodeLength(f, n.ColumnGap)
  case StyleField.FlexDirection: StyleEntry{ Field: f, A: float32(int32(n.FlexDirection)) }
  case StyleField.FlexWrap: StyleEntry{ Field: f, A: float32(int32(n.FlexWrap)) }
  case StyleField.JustifyContent: StyleEntry{ Field: f, A: float32(int32(n.JustifyContent)) }
  case StyleField.AlignItems: StyleEntry{ Field: f, A: float32(int32(n.AlignItems)) }
  case StyleField.AlignSelf: StyleEntry{ Field: f, A: float32(int32(n.AlignSelf)) }
  case StyleField.AlignContent: StyleEntry{ Field: f, A: float32(int32(n.AlignContent)) }
  case StyleField.FlexGrow: StyleEntry{ Field: f, A: n.FlexGrow }
  case StyleField.FlexShrink: StyleEntry{ Field: f, A: n.FlexShrink }
  case StyleField.FlexBasis: packNodeLength(f, n.FlexBasis)
  case StyleField.Position: StyleEntry{ Field: f, A: float32(int32(n.Position)) }
  case StyleField.Left: packNodeLength(f, n.Left)
  case StyleField.Top: packNodeLength(f, n.Top)
  case StyleField.Right: packNodeLength(f, n.Right)
  case StyleField.Bottom: packNodeLength(f, n.Bottom)
  case StyleField.Display: StyleEntry{ Field: f, A: float32(int32(n.Display)) }
  case StyleField.Visibility: StyleEntry{ Field: f, A: float32(int32(n.Visibility)) }
  case StyleField.ScrollbarVisibilityX: StyleEntry{ Field: f, A: float32(int32(n.ScrollbarVisibilityX)) }
  case StyleField.ScrollbarVisibilityY: StyleEntry{ Field: f, A: float32(int32(n.ScrollbarVisibilityY)) }
  case StyleField.ScrollbarX: StyleEntry{ Field: f, Payload: n.ScrollbarX }
  case StyleField.ScrollbarY: StyleEntry{ Field: f, Payload: n.ScrollbarY }
  case StyleField.BorderStyle: StyleEntry{ Field: f, A: float32(int32(n.BorderStyle)) }
  case StyleField.BlendMode: StyleEntry{ Field: f, A: float32(int32(n.BlendMode)) }
  case StyleField.OverflowX: StyleEntry{ Field: f, A: float32(int32(n.OverflowX)) }
  case StyleField.OverflowY: StyleEntry{ Field: f, A: float32(int32(n.OverflowY)) }
  case StyleField.BackgroundColor: packColor(f, n.BackgroundColor)
  case StyleField.BackgroundGradient: StyleEntry{ Field: f, Payload: n.BackgroundGradient }
  case StyleField.BackgroundImageSource: StyleEntry{ Field: f, Payload: BackgroundImageLayouts.Source(n) }
  case StyleField.ShaderEffect: StyleEntry{ Field: f, Payload: n.ShaderEffect }
  case StyleField.BackgroundImageFit: StyleEntry{ Field: f, A: float32(int32(n.BackgroundImageFit)) }
  case StyleField.ClipPath: StyleEntry{ Field: f, Payload: ClipPaths.Path(n).payload }
  case StyleField.ClipPathFit: StyleEntry{ Field: f, A: float32(int32(ClipPaths.Fit(n))) }
  case StyleField.ClipPathFillRule: StyleEntry{ Field: f, A: float32(int32(ClipPaths.FillRule(n))) }
  case StyleField.BorderRadius: packNodeLength(f, n.BorderRadius)
  case StyleField.BorderTopLeftRadius: packNodeLength(f, n.BorderTopLeftRadius)
  case StyleField.BorderTopRightRadius: packNodeLength(f, n.BorderTopRightRadius)
  case StyleField.BorderBottomLeftRadius: packNodeLength(f, n.BorderBottomLeftRadius)
  case StyleField.BorderBottomRightRadius: packNodeLength(f, n.BorderBottomRightRadius)
  case StyleField.BorderLeftWidth: packNodeLength(f, n.BorderLeftWidth)
  case StyleField.BorderTopWidth: packNodeLength(f, n.BorderTopWidth)
  case StyleField.BorderRightWidth: packNodeLength(f, n.BorderRightWidth)
  case StyleField.BorderBottomWidth: packNodeLength(f, n.BorderBottomWidth)
  case StyleField.BorderLeftColor: packColor(f, n.BorderLeftColor)
  case StyleField.BorderTopColor: packColor(f, n.BorderTopColor)
  case StyleField.BorderRightColor: packColor(f, n.BorderRightColor)
  case StyleField.BorderBottomColor: packColor(f, n.BorderBottomColor)
  case StyleField.ShapeStrokeWidth: packNodeLength(f, n.ShapeStrokeWidth)
  case StyleField.ShapeStrokeColor: packColor(f, n.ShapeStrokeColor)
  case StyleField.ShapeFillColor: packColor(f, n.ShapeFillColor)
  case StyleField.ShapeFillGradient: StyleEntry{ Field: f, Payload: n.ShapeFillGradient }
  case StyleField.OutlineWidth: StyleEntry{ Field: f, A: n.OutlineWidth.Value, B: float32(int32(LengthUnit.Px)) }
  case StyleField.OutlineColor: packColor(f, n.OutlineColor)
  case StyleField.OutlineOffset: StyleEntry{ Field: f, A: n.OutlineOffset.Value, B: float32(int32(LengthUnit.Px)) }
  case StyleField.Opacity: StyleEntry{ Field: f, A: n.Opacity }
  case StyleField.BackdropBlur: StyleEntry{ Field: f, A: n.BackdropBlur }
  case StyleField.BoxShadows: StyleEntry{ Field: f, Payload: n.BoxShadows }
  case StyleField.TextShadows: StyleEntry{ Field: f, Payload: n.TextShadows }
  case StyleField.TextStrokeWidth: StyleEntry{ Field: f, A: n.TextStrokeWidth.Value, B: float32(int32(LengthUnit.Px)) }
  case StyleField.TextStrokeColor: packColor(f, n.TextStrokeColor)
  case StyleField.FontSize: packNodeLength(f, n.FontSize)
  case StyleField.Color: packColor(f, n.Color)
  case StyleField.FontFamily: StyleEntry{ Field: f, Payload: n.FontFamily }
  case StyleField.Language: StyleEntry{ Field: f, Payload: n.Language }
  case StyleField.FontWeight: StyleEntry{ Field: f, A: float32(n.FontWeight) }
  case StyleField.FontStyle: StyleEntry{ Field: f, A: float32(int32(n.FontStyle)) }
  case StyleField.LetterSpacing: packNodeLength(f, n.LetterSpacing)
  case StyleField.LineHeight: StyleEntry{ Field: f, A: float32(n.LineHeight) }
  case StyleField.TextAlign: StyleEntry{ Field: f, A: float32(int32(n.TextAlign)) }
  case StyleField.TextDecoration: StyleEntry{ Field: f, A: float32(int32(n.TextDecoration)) }
  case StyleField.TextWrap: StyleEntry{ Field: f, A: float32(int32(n.TextWrap)) }
  case StyleField.TextTrimming: StyleEntry{ Field: f, A: float32(int32(n.TextTrimming)) }
  case StyleField.TextMaxLines: StyleEntry{ Field: f, A: float32(n.TextMaxLines >> 16), B: float32(n.TextMaxLines & int32(65535)) }
  case StyleField.TextTransform: StyleEntry{ Field: f, A: float32(int32(n.TextTransform)) }
  case StyleField.Cursor: StyleEntry{ Field: f, A: float32(int32(n.Cursor)) }
  case StyleField.TransformTranslateX: packNodeLength(f, Transforming.TranslateX(n))
  case StyleField.TransformTranslateY: packNodeLength(f, Transforming.TranslateY(n))
  case StyleField.TransformRotate: StyleEntry{ Field: f, A: Transforming.Rotate(n) }
  case StyleField.TransformScale: StyleEntry{ Field: f, A: Transforming.Scale(n) }
  case StyleField.TransformScaleX: StyleEntry{ Field: f, A: Transforming.ScaleX(n) }
  case StyleField.TransformScaleY: StyleEntry{ Field: f, A: Transforming.ScaleY(n) }
  case StyleField.TransformSkewX: StyleEntry{ Field: f, A: Transforming.SkewX(n) }
  case StyleField.TransformSkewY: StyleEntry{ Field: f, A: Transforming.SkewY(n) }
  case StyleField.TransformOriginX: packNodeLength(f, Transforming.OriginX(n))
  case StyleField.TransformOriginY: packNodeLength(f, Transforming.OriginY(n))
  case StyleField.ShapeCornerRadius: float64StyleEntry(f, n.ShapeCornerRadius)
  case StyleField.StrokeStart: float64StyleEntry(f, n.StrokeStart)
  case StyleField.StrokeEnd: float64StyleEntry(f, n.StrokeEnd)
  case StyleField.MiterLimit: float64StyleEntry(f, n.MiterLimit)
  case StyleField.DashOffset: float64StyleEntry(f, n.Dashes?.Offset ?? 0.0)
  case StyleField.DashIntervals: StyleEntry{ Field: f, Payload: n.Dashes }
  case StyleField.SelectionColor: packColor(f, n.SelectionColor)
  case StyleField.CaretColor: packColor(f, n.EditorCaretColor)
  case StyleField.ZIndex: StyleEntry{ Field: f, A: float32(n.ZIndex >> 16), B: float32(n.ZIndex & int32(65535)) }
  case _: throw NotSupportedException("readField: unhandled StyleField")
}

internal func ApplyAllDefaults(n Node) {
  for field in StyleFields.InitialFields { applyDefault(n, field) }
}

internal func defaultStyleEntry(f StyleField) StyleEntry -> StyleFields.Default(f)
internal func applyDefault(n Node, f StyleField) bool -> writeDirect(n, defaultStyleEntry(f))
internal func styleEffects(f StyleField) ReconcileEffects -> StyleFields.Effects(f)
internal func fieldKind(f StyleField) FieldKind -> StyleFields.Kind(f)

private func isBorderCorner(f StyleField) bool ->
  int32(f) >= int32(StyleField.BorderTopLeftRadius) && int32(f) <= int32(StyleField.BorderBottomRightRadius)

private func borderCornerBit(f StyleField) uint8 ->
  uint8(1 << (int32(f) - int32(StyleField.BorderTopLeftRadius)))

private func hasBorderCorner(mask uint8, f StyleField) bool -> (mask & borderCornerBit(f)) != uint8(0)

package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.CompilerServices
import System.Threading

internal data struct Transition(
  Field StyleField = default(StyleField), From Vector4 = default(Vector4), To Vector4 = default(Vector4),
  Easing Easing = default(Easing), Elapsed float64 = 0.0, Duration float64 = 0.0,
  Payload object? = nil, ThemeSim ThemeSimulationDriver? = nil)

private sealed data class TransitionPair[T any](From T, To T) { }

private sealed class ShadowTransitionValues {
  internal let From []BoxShadow
  internal let To []BoxShadow
  internal let Target []?BoxShadow
  internal let Working []BoxShadow
  internal init(from []?BoxShadow, target []?BoxShadow) {
    let n = Math.Max(boxShadowCount(from), boxShadowCount(target))
    From = paddedBoxShadows(from, target, n)
    To = paddedBoxShadows(target, from, n)
    Target = target
    Working = [n]BoxShadow
  }
}

private data struct LayoutStyleCommit(Mount NodeMount, Entry StyleEntry) { }

internal partial class Resolver {
  shared {
    private var nextStylePass int64
    private func newStylePass() int64 -> Interlocked.Increment(&nextStylePass)
    private let marginEdges []StyleField = []StyleField{ StyleField.MarginLeft, StyleField.MarginTop, StyleField.MarginRight, StyleField.MarginBottom }
    private let paddingEdges []StyleField = []StyleField{ StyleField.PaddingLeft, StyleField.PaddingTop, StyleField.PaddingRight, StyleField.PaddingBottom }
    private let gapAxes []StyleField = []StyleField{ StyleField.RowGap, StyleField.ColumnGap }
    private let gradientMask StyleMask = StyleMask{}.With(StyleField.BackgroundGradient)
    private let logicalLeft []StyleField = []StyleField{
      StyleField.MarginLeft, StyleField.PaddingLeft, StyleField.Left, StyleField.BorderLeftWidth, StyleField.BorderLeftColor }
  }

  internal prop Owner Window? { get; init; }
  internal prop Animating List[NodeMount] { get; init; }
  internal var DebugOverrides DiagnosticOverrideStore?
  internal prop PaintResourceInvalidated Action? { get; set; }
  internal prop ShaderEffectInvalidated Action? { get; set; }
  private let pending List[NodeMount] = List[NodeMount]()
  private let inheritedScratch []StyleEntry = [StyleFields.InheritableFields.Length]StyleEntry
  private let layerWinners []int32 = [StyleFields.Count]int32
  private var pendingCursor int32
  private var stylePass int64
  internal var VisualDirty bool
  private var pendingEffects ReconcileEffects
  private let layoutCommits List[LayoutStyleCommit] = List[LayoutStyleCommit]()
  private var applyingLayoutCommits bool
  private var flushing bool
  private var flushTextScale float32 = 1.0F
  internal var ResolvedLayoutCause LayoutCause

  internal prop HasLayoutCommits bool { get -> layoutCommits.Count != 0 }
  internal init() { Animating = List[NodeMount]() }

  internal func CommitLayoutTargets() {
    applyingLayoutCommits = true
    try {
      for i in 0 ... layoutCommits.Count {
        let c = layoutCommits[i]
        guard let node = c.Mount.Current else { continue }
        writeField(node, c.Entry, false)
        if inheritable(c.Entry.Field) { propagateInherited(node, c.Entry.Field) }
      }
    } finally {
      layoutCommits.Clear()
      applyingLayoutCommits = false
    }
  }

  private func deferLayoutTarget(n Node, e StyleEntry) {
    recordResolvedChange(e.Field)
    for i in 0 ... layoutCommits.Count {
      let cur = layoutCommits[i]
      if cur.Mount.Current == n && cur.Entry.Field == e.Field {
        layoutCommits[i] = LayoutStyleCommit(cur.Mount, e)
        return
      }
    }
    layoutCommits.Add(LayoutStyleCommit(NodeMount(n), e))
  }

  internal func Invalidate(n Node, initial bool) {
    queue(n)
    n.StylePendingSelf = true
    if initial { n.StylePendingInitial = true }
  }

  internal func Flush() int64 {
    var visits = 0L
    flushing = true
    flushTextScale = float32(Owner?.preferences.TextScaleFactor ?? 1.0)
    try {
      while pendingCursor < pending.Count {
        if let node = pending[pendingCursor++].Current { visits += resolvePending(node) }
      }
    } finally {
      flushing = false
      pending.Clear()
      pendingCursor = 0
    }
    return visits
  }

  internal func FlushEffects() ReconcileEffects {
    let r = pendingEffects
    pendingEffects = ReconcileEffects.None
    return r
  }

  internal func DiscardPending() {
    pending.Clear()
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
    if fields.IsEmpty { return }
    queue(n)
    n.StylePendingInheritedMask = n.StylePendingInheritedMask.Or(fields)
  }

  private func resolvePending(n Node) int64 {
    if n.StyleResolvedPass == stylePass { return 0 }
    if n.Retired {
      n.StyleResolvedPass = stylePass
      return 0
    }
    var visits = 0L
    if let p = n.Parent && p.StyleQueuedPass == stylePass && p.StyleResolvedPass != stylePass {
      visits += resolvePending(p)
    }
    let (isSelf, initF, inh) = (n.StylePendingSelf, n.StylePendingInitial, n.StylePendingInheritedMask)
    n.StylePendingSelf = false
    n.StylePendingInitial = false
    n.StylePendingInheritedMask = StyleMask{}
    if !isSelf && inh.Sub(n.LocalMask).IsEmpty {
      n.StyleResolvedPass = stylePass
      return visits
    }
    var changed = StyleMask{}
    if needsInheritedDiff(n, initF, inh) {
      let fields = StyleFields.InheritableFields
      for i in 0 ... fields.Length { inheritedScratch[i] = readField(n, fields[i]) }
      resolveNode(n, initF, inh)
      for i in 0 ... fields.Length {
        if !sameStyleEntry(inheritedScratch[i], readField(n, fields[i])) { changed = changed.With(fields[i]) }
      }
    } else { resolveNode(n, initF, inh) }
    n.StyleResolvedPass = stylePass
    if !changed.IsEmpty {
      for i in 0 ... n.Children.Count { InvalidateInherited(n.Children[i], changed) }
    }
    return visits + 1
  }

  private func mayTouchInherited(n Node, inh StyleMask) bool {
    if !inh.IsEmpty || n.Parent == nil || n.DefaultStyle != nil
      || ThemeScopeCount > 0 || Owner?.EffectiveThemeInternal != nil
      || DebugOverrides != nil || (n.Transitions != nil && n.Transitions!!.Count > 0) { return true }
    let im = StyleFields.InheritableMask
    if !n.LocalMask.And(im).IsEmpty { return true }
    if let bs = n.BaseStyle && !bs.FieldMask.And(im).IsEmpty { return true }
    if let hs = n.HoverStyle && !hs.FieldMask.And(im).IsEmpty { return true }
    if let fs = n.FocusStyle && !fs.FieldMask.And(im).IsEmpty { return true }
    if let act = n.ActiveStyle && !act.FieldMask.And(im).IsEmpty { return true }
    if let ds = n.DisabledStyle && !ds.FieldMask.And(im).IsEmpty { return true }
    return false
  }

  private func needsInheritedDiff(n Node, initial bool, inh StyleMask) bool {
    if n.Children.Count == 0 { return false }
    if !initial { return mayTouchInherited(n, inh) }
    for i in 0 ... n.Children.Count {
      let c = n.Children[i]
      if c.StyleQueuedPass != stylePass || !c.StylePendingInitial { return true }
    }
    return false
  }

  private func stateMask(n Node, on bool, casc bool, idx int32, s StyleEntries?) StyleMask ->
    !on ? StyleMask{} : (casc ? layersMask(n, layers[idx], s) : fieldsMask(n, s))

  private func applyLayer(n Node, on bool, casc bool, idx int32, s StyleEntries?,
    m StyleMask, initF bool, sh StyleMask, remap bool) StyleMask ->
    !on ? m : (casc ? applyCascadeLayers(n, layers[idx], s, m, initF, sh, remap)
      : applyListCore(n, s, m, initF, sh, remap, false))

  private func resetWord(n Node, word uint64, baseOrd int32, lm StyleMask, initF bool) {
    var rem = word
    while rem != uint64(0) {
      let ord = baseOrd + BitOperations.TrailingZeroCount(rem)
      rem = rem & (rem - uint64(1))
      if ord >= StyleFields.CanonicalCount { break }
      resetMissing(n, StyleField(ord), lm, initF)
    }
  }

  private func resetMissing(n Node, f StyleField, lm StyleMask, initF bool) {
    if isBorderCorner(f) && lm.Has(StyleField.BorderRadius) {
      var r = readField(n, StyleField.BorderRadius)
      r.Field = f
      finishTransition(n, f)
      writeField(n, r, true)
    } else { writeField(n, defaultStyleEntryFor(n, f), initF) }
  }

  private func resolveNode(n Node, initF bool, inh StyleMask) {
    let (prevCut, prevDrv) = (activeThemeCut, activeThemeDriver)
    activeThemeCut = n.StyleThemeCut
    activeThemeDriver = n.PendingThemeDriver
    n.StyleThemeCut = false
    n.PendingThemeDriver = nil
    try {
      ApplyTextScale(n)
      let casc = collectCascade(n)
      if casc || n.InlineInteraction?.HasStateMotion == true { resolveMotionAndHitTest(n) }
      let dir = effectiveDirection(n, casc)
      let remap = (n.Direction == Direction.RightToLeft) != (dir == Direction.RightToLeft)
      if n.Direction != dir { writeField(n, StyleEntry{ Field: StyleField.Direction, A: float32(int32(dir)) }, initF) }
      else if n.Transitions != nil { finishTransition(n, StyleField.Direction) }
      var lm = updatePaintBindings(n, casc)
      n.BorderCornerMask = 0
      let en = !n.Disabled
      let (hov, foc, prs) = (en && n.Hovered, en && n.FocusVisible, en && n.Pressed)
      let hm = stateMask(n, hov, casc, 1, n.HoverStyle)
      let fm = stateMask(n, foc, casc, 2, n.FocusStyle)
      let pm = stateMask(n, prs, casc, 3, n.ActiveStyle)
      let dm = stateMask(n, n.Disabled, casc, 4, n.DisabledStyle)
      let empty = StyleMask{}
      lm = applyLayer(n, true, casc, 0, n.BaseStyle, lm, initF, hm.Or(fm).Or(pm).Or(dm), remap)
      lm = applyLayer(n, hov, casc, 1, n.HoverStyle, lm, initF, fm.Or(pm), remap)
      lm = applyLayer(n, foc, casc, 2, n.FocusStyle, lm, initF, pm, remap)
      lm = applyLayer(n, prs, casc, 3, n.ActiveStyle, lm, initF, empty, remap)
      lm = applyLayer(n, n.Disabled, casc, 4, n.DisabledStyle, lm, initF, empty, remap)
      if initF { applyKindDefaultsIfMissing(n, lm, true) }
      let prevLm = n.LocalMask
      n.LocalMask = lm
      let im = StyleFields.InheritableMask
      let skipInh = !initF && n.Parent != nil && inh.IsEmpty
        && prevLm.And(im).IsEmpty && lm.And(im).IsEmpty
        && (n.Transitions == nil || n.Transitions!!.Count == 0)
      let inhMask = skipInh ? im.Sub(lm) : applyInherited(n, lm, initF)
      let mask = lm.Or(inhMask)
      let gone = n.AppliedMask.Sub(mask)
      if !gone.IsEmpty {
        resetWord(n, gone.Low, 0, lm, initF)
        resetWord(n, gone.High, 64, lm, initF)
      }
      if let list = n.Transitions && list.Count > 0 {
        let canKeep = !initF && !activeThemeCut && Owner?.preferences.ReducedMotion != true
          && Motion.TimeScale > 0.0 && n.TransitionMs > 0.0
        var ti = list.Count
        while ti > 0 {
          ti--
          if ti >= list.Count { continue }
          let f = list[ti].Field
          if !mask.Has(f) && !gone.Has(f) && !(canKeep && n.TransitionSelection.Has(f)) {
            resetMissing(n, f, lm, initF)
          }
        }
      }
      n.AppliedMask = DebugOverrides != nil ? mask.Or(applyDebugOverrides(this, n)) : mask
      n.StyleDeclarationsDirty = false
      samplePaintBindings(n)
    } finally {
      activeThemeCut = prevCut
      activeThemeDriver = prevDrv
    }
  }

  private func applyInherited(n Node, lm StyleMask, initF bool) StyleMask {
    guard let parent = n.Parent else {
      if let owner = Owner && !lm.Has(StyleField.Color) {
        let c = owner.Foreground
        writeField(n, StyleEntry{ Field: StyleField.Color, A: c.R01, B: c.G01, C: c.B01, D: c.A01 }, initF)
        return StyleMask{}.With(StyleField.Color)
      }
      return StyleMask{}
    }
    let m = StyleFields.InheritableMask.Sub(lm)
    let fields = StyleFields.InheritableFields
    for i in 0 ... fields.Length {
      let f = fields[i]
      if m.Has(f) { writeField(n, readField(parent, f), initF) }
    }
    return m
  }

  private func fieldApplies(n Node, f StyleField, skipShape bool) bool ->
    skipShape ? styleFieldAppliesCascade(n, f) : styleFieldApplies(n, f)

  private func shorthandFields(f StyleField) []?StyleField -> switch f {
    case StyleField.Padding: paddingEdges
    case StyleField.Margin: marginEdges
    case StyleField.Gap: gapAxes
    case _: nil
  }

  // A background color also hides the gradient of the layers below it.
  internal func fieldsMask(n Node, entries StyleEntries?, skipShape bool = false) StyleMask {
    let m = declaredMask(n, entries, skipShape)
    return entries?.HasBackgroundColor == true ? m.With(StyleField.BackgroundGradient) : m
  }

  private func declaredMask(n Node, entries StyleEntries?, skipShape bool) StyleMask {
    guard let list = entries else { return StyleMask{} }
    if !list.HasLogical && !list.HasPaintBindings && n.Kind != NodeKind.Shape { return list.FieldMask }
    var m = StyleMask{}
    var c = list.Cursor()
    while c.MoveNext() {
      let f = c.Current.Field
      if c.Current.Payload is PaintBinding || !fieldApplies(n, f, skipShape) { continue }
      if f >= StyleField.Padding && f <= StyleField.Gap { m.Low = m.Low | shorthandBits(f) }
      else { m = m.With(styleFieldForNode(n, f)) }
    }
    return m
  }

  internal func applyListCore(n Node, entries StyleEntries?, mask StyleMask, initF bool,
    shadow StyleMask, remap bool, skipShape bool) StyleMask {
    guard let list = entries else { return mask }
    let simple = !list.HasDuplicates && !list.HasLogical && !list.HasPaintBindings
    if !simple {
      var c = list.Cursor()
      while c.MoveNext() {
        let f = c.Current.Field
        if c.Current.Payload is PaintBinding || !fieldApplies(n, f, skipShape) { continue }
        if let edges = shorthandFields(f) { for edge in edges { layerWinners[int32(edge)] = c.Index } }
        else { layerWinners[int32(styleFieldForNode(n, f))] = c.Index }
      }
    }
    var m = mask
    let hasSh = !shadow.IsEmpty
    var c = list.Cursor()
    while c.MoveNext() {
      let i = c.Index
      var e = c.Current
      if (!simple && e.Payload is PaintBinding) || !fieldApplies(n, e.Field, skipShape) { continue }
      if e.Field == StyleField.Direction {
        m = m.With(StyleField.Direction)
        continue
      }
      if let edges = shorthandFields(e.Field) {
        for f in edges {
          if !simple && layerWinners[int32(f)] != i { continue }
          m = m.With(f)
          if hasSh && shadow.Has(f) { continue }
          var edge = e
          edge.Field = f
          writeField(n, edge, initF)
        }
        continue
      }
      let logical = !simple && int32(e.Field) >= int32(StyleField.MarginStart)
      if logical { e.Field = styleFieldForNode(n, e.Field) }
      if !simple && layerWinners[int32(e.Field)] != i { continue }
      m = m.With(e.Field)
      if hasSh && shadow.Has(e.Field) { continue }
      if e.Field == StyleField.BorderRadius { n.BorderCornerMask = 0 }
      else if isBorderCorner(e.Field) { n.BorderCornerMask = n.BorderCornerMask | borderCornerBit(e.Field) }
      writeField(n, e, initF || (logical && remap))
    }
    return list.HidesGradient ? m.Sub(gradientMask) : m
  }

  internal func styleFieldForNode(n Node, f StyleField) StyleField {
    let idx = int32(f) - int32(StyleField.MarginStart)
    if idx < 0 { return f }
    if idx >= 10 { throw NotSupportedException("styleFieldForNode: unhandled logical StyleField") }
    let useRight = ((idx & 1) != 0) != (n.Direction == Direction.RightToLeft)
    return StyleField(int32(logicalLeft[idx >> 1]) + (useRight ? 2 : 0))
  }

  private func dirLayer(casc bool, idx int32, s StyleEntries?, cur Direction) Direction ->
    casc ? declaredDirectionLayers(layers[idx], s, cur) : declaredDirection(s, cur)

  private func effectiveDirection(n Node, casc bool) Direction {
    var r = dirLayer(casc, 0, n.BaseStyle, n.Parent?.Direction ?? Direction.Auto)
    if n.Disabled { return dirLayer(casc, 4, n.DisabledStyle, r) }
    if n.Hovered { r = dirLayer(casc, 1, n.HoverStyle, r) }
    if n.FocusVisible { r = dirLayer(casc, 2, n.FocusStyle, r) }
    return n.Pressed ? dirLayer(casc, 3, n.ActiveStyle, r) : r
  }

  private func declaredDirection(entries StyleEntries?, fallback Direction) Direction {
    guard let list = entries && list.HasDirection else { return fallback }
    var r = fallback
    var c = list.Cursor()
    while c.MoveNext() { if c.Current.Field == StyleField.Direction { r = Direction(int32(c.Current.A)) } }
    return r
  }

  private func syncPortalScrim(n Node) {
    if !n.IsPortal { return }
    let eff = Portals.SyncScrim(n, n.PortalScrimColor, Portals.State(n)?.Options?.Modal == true, n.Context)
    if eff != ReconcileEffects.None {
      pendingEffects = ReconcileEffects(int32(pendingEffects) | int32(eff))
      VisualDirty = true
    }
  }

  private func canAnimate(n Node, f StyleField, cut bool, out drv ThemeSimulationDriver?) bool {
    let ok = !cut && Owner?.preferences.ReducedMotion != true && Motion.TimeScale > 0.0
    drv = ok ? activeThemeDriver : nil
    return ok && (drv != nil || (n.TransitionMs > 0.0 && n.TransitionSelection.Has(f)))
  }

  private func makeTr(n Node, f StyleField, payload object?, drv ThemeSimulationDriver?,
    from Vector4 = default(Vector4), to Vector4 = default(Vector4)) Transition -> Transition(
    f, from, to, n.TransitionEasing, drv != nil ? 0.0 : -n.TransitionDelayMs / 1000.0,
    drv != nil ? 0.0 : n.TransitionMs / 1000.0, payload, drv)

  internal func writeField(n Node, e StyleEntry, initF bool) {
    let f = e.Field
    let cut = initF || activeThemeCut
    if !cut && !applyingLayoutCommits && Owner?.DeferLayoutTargets == true
      && LayoutOrigin.IsApplication(LayoutOrigin.Current)
      && (StyleFields.Effects(f) & (ReconcileEffects.Layout | ReconcileEffects.Content)) != ReconcileEffects.None {
      if layoutCommits.Count == 0 && !isRelativeStyleLength(e) && sameStyleEntry(readField(n, f), e) {
        finishTransition(n, f)
      } else { deferLayoutTarget(n, e) }
      return
    }
    if (n.PaintBindings != nil && hasPaintBinding(n, f)) || !styleFieldApplies(n, f) {
      finishTransition(n, f)
      return
    }
    let canAnim = canAnimate(n, f, cut, out var drv)
    let relative = isRelativeStyleLength(e)
    if relative && canAnim && LengthDeclarations.Get(n) is LengthNode st {
      let target = entryLength(e)
      for cur in st.Values {
        if cur.Field != f || cur.Value.Unit != target.Unit { continue }
        if let trs = n.Transitions {
          for i in 0 ... trs.Count {
            let tr = trs[i]
            if tr.Field == f && tr.Payload is TransitionPair[Length] lv
              && sameLength(lv.To, target) && Object.ReferenceEquals(tr.ThemeSim, drv) { return }
          }
        }
        finishTransition(n, f)
        if !sameLength(cur.Value, target) {
          queueTransition(n, -1, makeTr(n, f, TransitionPair[Length](cur.Value, target), drv))
        }
        return
      }
    }
    if (relative || n.HasRelativeLengths) && declareLength(n, e) {
      finishTransition(n, f)
      return
    }
    let cur = readField(n, f)
    if sameStyleEntry(cur, e) {
      finishTransition(n, f)
      if f == StyleField.BorderRadius && writeDirect(n, e) { recordResolvedChange(f) }
      if f == StyleField.Scrim { syncPortalScrim(n) }
      return
    }
    if !canAnim || !canLerpEntries(f, cur, e) {
      finishTransition(n, f)
      var direct = e
      if f == StyleField.DashIntervals && e.Payload is DashPattern target
        && (hasPaintBinding(n, StyleField.DashOffset) || canAnimate(n, StyleField.DashOffset, cut, out var _)) {
        let off = n.Dashes?.Offset ?? 0.0
        if target.Offset != off { direct = StyleEntry{ Field: f, Payload: DashPattern(target, off) } }
      }
      if writeDirectWithInvalidation(n, direct, invalidationFor(f), Owner) {
        if f == StyleField.Scrim { syncPortalScrim(n) }
        recordResolvedChange(f)
      }
      return
    }
    startOrRetarget(n, e, cur, drv)
  }

  /// Records a relative length for the next layout. Returns false for any other value and forgets the relative length of the field.
  private func declareLength(n Node, e StyleEntry) bool {
    if !isRelativeStyleLength(e) {
      if n.HasRelativeLengths && StyleFields.Kind(e.Field) == FieldKind.KLength { LengthDeclarations.Set(n, e, this) }
      return false
    }
    if LengthDeclarations.Set(n, e, this) {
      recordResolvedChange(e.Field)
      pendingEffects = pendingEffects | ReconcileEffects.Layout
    }
    return true
  }

  private func startOrRetarget(n Node, e StyleEntry, cur StyleEntry, drv ThemeSimulationDriver?) {
    let f = e.Field
    var idx = -1
    let toV = Vector4(e.A, e.B, e.C, e.D)
    if let list = n.Transitions {
      for i in 0 ... list.Count {
        let tr = list[i]
        if tr.Field != f { continue }
        let same = if tr.Payload is ShadowTransitionValues sv { sameBoxShadows(sv.Target, entryShadows(e)) }
          else if tr.Payload is GradientTransitionValues gv { sameGradient(gv.To, e.Payload as Gradient?) }
          else if tr.Payload is TransitionPair[float64] pv { pv.To == entryFloat64(e) }
          else if tr.Payload is DashTransitionValues dv { sameDashIntervals(dv.To, e.Payload as DashPattern?) }
          else { tr.To == toV }
        if same && Object.ReferenceEquals(tr.ThemeSim, drv) { return }
        idx = i
        break
      }
    }
    if f == StyleField.BoxShadows || f == StyleField.TextShadows {
      let sv = ShadowTransitionValues(entryShadows(cur), entryShadows(e))
      queueTransition(n, idx, makeTr(n, f, sv, drv))
      if f == StyleField.TextShadows {
        Array.Copy(sv.From, sv.Working, sv.From.Length)
        n.TextShadows = sv.Working
        propagateInherited(n, f)
      }
      return
    }
    if f is StyleField.OutlineWidth or StyleField.OutlineColor or StyleField.OutlineOffset { Outlining.PrepareTransition(n) }
    else if f is StyleField.TextStrokeWidth or StyleField.TextStrokeColor {
      TextStroking.PrepareTransition(n)
      propagateInherited(n, f, prepareStroke: true)
    }
    var payload object? = nil
    if f == StyleField.BackgroundGradient || f == StyleField.ShapeFillGradient {
      payload = GradientTransitionValues((cur.Payload as Gradient?)!!, (e.Payload as Gradient?)!!)
    } else if f == StyleField.DashIntervals {
      let dv = DashTransitionValues((cur.Payload as DashPattern?)!!, (e.Payload as DashPattern?)!!)
      n.Dashes = dv.Work
      payload = dv
    } else if StyleFields.Kind(f) == FieldKind.KFloat64 {
      payload = TransitionPair[float64](entryFloat64(cur), entryFloat64(e))
      if f == StyleField.DashOffset { setOwnedDashOffset(n, n.Dashes?.Offset ?? 0.0, false) }
    }
    queueTransition(n, idx, makeTr(n, f, payload, drv, Vector4(cur.A, cur.B, cur.C, cur.D), toV))
  }

  private func queueTransition(n Node, index int32, next Transition) {
    let list = n.Transitions ??= List[Transition]()
    if index < 0 { list.Add(next) } else { list[index] = next }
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
    advancePass++
    advancePaintBindings()
    let reduced = Owner?.preferences.ReducedMotion == true
    var ni = Animating.Count
    while ni > 0 {
      ni--
      guard let n = Animating[ni].Current else {
        Animating.RemoveAt(ni)
        continue
      }
      guard let list = n.Transitions else {
        n.TransitionQueued = false
        Animating.RemoveAt(ni)
        continue
      }
      var ti = list.Count
      while ti > 0 {
        ti--
        var tr = list[ti]
        if isBorderCorner(tr.Field) && n.LocalMask.Has(tr.Field)
          && !hasBorderCorner(n.BorderCornerMask, tr.Field) {
          list.RemoveAt(ti)
          continue
        }
        var (prog, done, clamp) = (0.0, false, false)
        if let sim = tr.ThemeSim {
          sim.AdvanceForPass(advancePass, dt, reduced)
          prog = sim.Progress
          done = sim.IsDone
          clamp = prog < 0.0 || prog > 1.0
        } else {
          let scale = Motion.TimeScale
          let elapsed = (reduced || scale <= 0.0) ? Math.Max(tr.Duration, 1.0) : tr.Elapsed + dt * scale
          tr = tr with { Elapsed = elapsed }
          if elapsed <= 0.0 {
            list[ti] = tr
            continue
          }
          let t = tr.Duration <= 0.0 ? 1.0 : Math.Min(1.0, elapsed / tr.Duration)
          prog = ease(tr.Easing, t)
          done = t >= 1.0
        }
        let cp = clamp ? Math.Clamp(prog, 0.0, 1.0) : prog
        var paintStep = false
        if tr.Payload is TransitionPair[Length] lv {
          let val = lv.From.Value + (lv.To.Value - lv.From.Value) * float32(prog)
          let _ = declareLength(n, packLengthEntry(tr.Field,
            Length{ Unit: lv.To.Unit, Value: clamp ? clampOvershootField(tr.Field, val) : val }))
        } else if tr.Payload is ShadowTransitionValues sv {
          lerpBoxShadows(sv.From, sv.To, sv.Working, float32(cp))
          let next []?BoxShadow = done ? sv.Target : sv.Working
          if tr.Field == StyleField.BoxShadows { n.BoxShadows = next } else { n.TextShadows = next }
          paintStep = true
        } else if tr.Payload is GradientTransitionValues gv {
          gv.Sample(cp)
          let next = done ? gv.To : gv.Work
          if tr.Field == StyleField.ShapeFillGradient { n.ShapeFillGradient = next }
          else { n.BackgroundGradient = next }
          paintStep = true
        } else if tr.Payload is DashTransitionValues dv {
          dv.Sample(cp)
          paintStep = true
        } else {
          let entry = interpEntry(tr, prog, clamp, done)
          if writeDirectWithInvalidation(n, entry, PaintResourceInvalidated, Owner) {
            recordResolvedChange(entry.Field)
            if entry.Field == StyleField.Scrim { syncPortalScrim(n) }
          }
        }
        if paintStep {
          n.BumpScenePaintVersion()
          recordResolvedChange(tr.Field)
        }
        if inheritable(tr.Field) { propagateInherited(n, tr.Field) }
        if done { list.RemoveAt(ti) } else { list[ti] = tr }
      }
      if list.Count == 0 {
        n.TransitionQueued = false
        Animating.RemoveAt(ni)
      }
    }
  }

  private func interpEntry(tr Transition, prog float64, clamp bool, done bool) StyleEntry {
    if tr.Payload is TransitionPair[float64] v {
      let raw = done ? v.To : v.From + (v.To - v.From) * prog
      return float64StyleEntry(tr.Field, clamp ? clampOvershootFloat64(tr.Field, raw) : raw)
    }
    let t = float32(prog)
    if StyleFields.Kind(tr.Field) != FieldKind.KColor {
      let v = Vector4.Lerp(tr.From, tr.To, t)
      return StyleEntry{ Field: tr.Field, A: clamp ? clampOvershootField(tr.Field, v.X) : v.X,
        B: v.Y, C: v.Z, D: v.W }
    }
    let (fw, tw) = (tr.From.W * (1.0F - t), tr.To.W * t)
    let alpha = clamp ? Math.Clamp(fw + tw, 0.0F, 1.0F) : (fw + tw)
    var rgb = alpha <= 0.0F ? Vector4.Lerp(tr.From, tr.To, t) : (tr.From * fw + tr.To * tw) / alpha
    if clamp { rgb = Vector4.Clamp(rgb, Vector4.Zero, Vector4.One) }
    return StyleEntry{ Field: tr.Field, A: rgb.X, B: rgb.Y, C: rgb.Z, D: alpha <= 0.0F ? 0.0F : alpha }
  }

  internal func propagateInherited(parent Node, f StyleField, prepareStroke bool = false) {
    let src = readField(parent, f)
    for i in 0 ... parent.Children.Count { propagateChild(parent, parent.Children[i], f, src, prepareStroke) }
  }

  private func propagateChild(parent Node, child Node, f StyleField, src StyleEntry, prepStroke bool) {
    if child.LocalMask.Has(f) { return }
    if let state = DebugOverrides?.State(child) && state.ContainsKey(f) { return }
    finishTransition(child, f)
    if prepStroke { TextStroking.PrepareTransition(child) }
    if f == StyleField.TextShadows {
      child.TextShadows = parent.TextShadows
      child.BumpScenePaintVersion()
      recordResolvedChange(f)
    } else if writeDirectWithInvalidation(child, src, PaintResourceInvalidated, Owner) {
      recordResolvedChange(f)
    }
    propagateInherited(child, f, prepStroke)
  }

  private func recordResolvedChange(f StyleField) {
    let eff = StyleFields.Effects(f)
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
    f == StyleField.Shader ? ShaderEffectInvalidated : PaintResourceInvalidated
}

private func canLerpEntries(f StyleField, cur StyleEntry, e StyleEntry) bool {
  if f == StyleField.BoxShadows || f == StyleField.TextShadows {
    let (a, b) = (entryShadows(cur), entryShadows(e))
    return boxShadowListsCompatible(a, b) && (f != StyleField.TextShadows || boxShadowCount(a) == boxShadowCount(b))
  }
  if !StyleFields.Has(f, StyleFieldFlags.Lerpable) { return false }
  if (f is StyleField.PlaceholderColor or StyleField.CaretColor or StyleField.Scrim) && (cur.A < 0.0F || e.A < 0.0F) { return false }
  if StyleFields.Kind(f) == FieldKind.KLength && cur.B != e.B { return false }
  if f == StyleField.BackgroundGradient || f == StyleField.ShapeFillGradient {
    return compatibleGradients(cur.Payload as Gradient?, e.Payload as Gradient?)
  }
  return f != StyleField.DashIntervals
    || compatibleDashIntervals(cur.Payload as DashPattern?, e.Payload as DashPattern?)
}

internal func styleFieldApplies(n Node, f StyleField) bool -> n.Kind != NodeKind.Shape || !StyleFields.Has(f, StyleFieldFlags.ShapeExcluded)
internal func inheritable(f StyleField) bool -> StyleFields.Has(f, StyleFieldFlags.Inheritable)
internal func writeDirect(n Node, e StyleEntry) bool -> writeDirectWithInvalidation(n, e, nil)
internal func ApplyAllDefaults(n Node) { for f in StyleFields.InitialFields { writeDirect(n, StyleFields.Default(f)) } }

internal func ease(e Easing, t float64) float64 -> switch e {
  case Easing.EaseIn: t * t
  case Easing.EaseOut: 1.0 - (1.0 - t) * (1.0 - t)
  case Easing.EaseInOut: t < 0.5 ? 2.0 * t * t : 1.0 - (1.0 - t) * (1.0 - t) * 2.0
  case _: t
}

internal func writeDirectWithInvalidation(n Node, e StyleEntry, inv Action?, owner Window? = nil) bool {
  if !styleFieldApplies(n, e.Field) || !applyFieldValue(n, e, inv, owner) { return false }
  let info = StyleFields.Info(e.Field)
  if (int32(info.Flags) & int32(StyleFieldFlags.Shaping)) != 0
    && (n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor) {
    if n.Kind == NodeKind.Editor { TextEditorLayouts.Invalidate(n) } else { TextLayouts.Invalidate(n) }
  }
  n.BumpScenePaintVersion()
  if (info.Effects & ReconcileEffects.Layout) != ReconcileEffects.None { FlexLayoutEngine.Invalidate(n) }
  return true
}

internal func applyFieldValue(n Node, e StyleEntry, inv Action?, owner Window?) bool {
  var entry = e
  return visitField(n, true, ref entry, inv, owner)
}

internal func readField(n Node, f StyleField) StyleEntry {
  var entry = StyleEntry{ Field: f }
  visitField(n, false, ref entry, nil, nil)
  return entry
}

private func setE(ref e StyleEntry, v StyleEntry) bool {
  e = v
  return false
}
private func setA(ref e StyleEntry, a float32) bool {
  e.A = a
  return false
}
private func setP(ref e StyleEntry, p object?) bool {
  e.Payload = p
  return false
}
private func setV[T any](ref d T, v T) bool {
  if EqualityComparer[T].Default.Equals(d, v) { return false }
  d = v
  return true
}
private func setCol(ref d Color, v Color) bool {
  if d.ContentEquals(v) { return false }
  d = v
  return true
}
private func readCol(c Color, ref e StyleEntry) bool ->
  setE(ref e, StyleEntry{ Field: e.Field, A: c.R01, B: c.G01, C: c.B01, D: c.A01 })
private func readOptCol(c Color?, ref e StyleEntry) bool ->
  if let v = c { readCol(v, ref e) } else { setA(ref e, -1.0F) }
private func sameOptCol(a Color?, b Color?) bool ->
  if let l = a, let r = b { l.ContentEquals(r) } else { a == nil && b == nil }
private func toCol(in e StyleEntry) Color -> Color.FromNormalized(e.A, e.B, e.C, e.D)
private func toOptCol(in e StyleEntry) Color? -> e.A < 0.0F ? nil : toCol(in e)
private func uc(n Node, ch bool) bool {
  if ch { n.SubtreeCullable = false }
  return ch
}
private func sLen(ref d NodeLength, v NodeLength) bool {
  if d.Unit == v.Unit && d.Value == v.Value { return false }
  d = v
  return true
}
private func ioL(ref d NodeLength, w bool, ref e StyleEntry) bool ->
  w ? sLen(ref d, NodeLength{ Unit: LengthUnit(int32(e.B)), Value: e.A })
    : setE(ref e, StyleEntry{ Field: e.Field, A: d.Value, B: float32(int32(d.Unit)) })
private func ioLen(ref d Length, w bool, ref e StyleEntry) bool {
  if !w { return setE(ref e, packLengthEntry(e.Field, d)) }
  let v = entryLength(e)
  if sameLength(d, v) { return false }
  d = v
  return true
}
private func ioF(ref d float32, w bool, ref e StyleEntry) bool -> w ? setV(ref d, e.A) : setA(ref e, d)
private func ioF64(ref d float64, w bool, ref e StyleEntry) bool ->
  w ? setV(ref d, entryFloat64(e)) : setE(ref e, float64StyleEntry(e.Field, d))
private func ioBool(ref d bool, w bool, ref e StyleEntry) bool ->
  w ? setV(ref d, int32(e.A) != 0) : setA(ref e, float32(d ? 1 : 0))
private func ioEnum[T struct](ref d T, w bool, ref e StyleEntry) bool {
  var cur = d
  let curI = Unsafe.As[T, int32](ref cur)
  if !w { return setA(ref e, float32(curI)) }
  var nxt = int32(e.A)
  if curI == nxt { return false }
  d = Unsafe.As[int32, T](ref nxt)
  return true
}
private func ioC(ref d Color, w bool, ref e StyleEntry) bool -> w ? setCol(ref d, toCol(in e)) : readCol(d, ref e)
private func ioOC(ref d Color?, w bool, ref e StyleEntry) bool {
  if !w { return readOptCol(d, ref e) }
  let v = toOptCol(in e)
  if sameOptCol(d, v) { return false }
  d = v
  return true
}
private func ioStr(ref d string, w bool, ref e StyleEntry) bool -> w ? setV(ref d, entryText(e) ?? "") : setP(ref e, d)
private func ioInt(ref d int32, w bool, ref e StyleEntry) bool ->
  w ? setV(ref d, (int32(e.A) << 16) | int32(e.B))
    : setE(ref e, StyleEntry{ Field: e.Field, A: float32(d >> 16), B: float32(d & int32(65535)) })
private func ioLF(n Node, s int32, m uint32, w bool, ref e StyleEntry) bool ->
  w ? n.SetLayoutField(s, m, int32(e.A)) : setA(ref e, float32(int32((n.layoutFlags >> s) & m)))
private func ioSF(n Node, s int32, m int32, w bool, ref e StyleEntry) bool ->
  w ? n.SetStyleField(s, m, int32(e.A)) : setA(ref e, float32((int32(n.styleFlags) >> s) & m))
private func ioNF(n Node, s int32, m int32, w bool, ref e StyleEntry) bool ->
  w ? n.SetNodeField(s, m, int32(e.A)) : setA(ref e, float32((n.nodeState >> s) & m))
private func ioBit(n Node, bit int32, w bool, ref e StyleEntry) bool ->
  w ? n.SetNodeBit(bit, int32(e.A) == 1) : setA(ref e, float32((n.nodeState & bit) != 0 ? 1 : 0))

private func ioShrink(n Node, w bool, ref e StyleEntry) bool {
  if !w { return setE(ref e, StyleEntry{ Field: e.Field, A: n.FlexShrink, B: n.HasFlexShrink ? 0.0F : 1.0F }) }
  let changed = n.SetLayoutField(26, 1u, e.B < 1.0F ? 1 : 0)
  return setV(ref n.FlexShrink, e.A) || changed
}

private func ioShadP(n Node, box bool, w bool, ref e StyleEntry) bool {
  let cur = box ? n.BoxShadows : n.TextShadows
  if !w { return setP(ref e, cur) }
  let v = entryShadows(e)
  if sameBoxShadows(cur, v) { return false }
  if box { n.BoxShadows = v } else { n.TextShadows = v }
  return true
}
private func ioGrad(ref d Gradient?, w bool, ref e StyleEntry) bool {
  if !w { return setP(ref e, d) }
  let v = e.Payload is NoGradient ? nil : e.Payload as Gradient?
  if sameGradient(d, v) { return false }
  d = v
  return true
}

private func ioBorderRadius(n Node, w bool, ref e StyleEntry) bool {
  if !w { return ioL(ref n.BorderRadius, false, ref e) }
  let r = NodeLength{ Unit: LengthUnit(int32(e.B)), Value: e.A }
  var ch = sLen(ref n.BorderRadius, r)
  let cm = n.BorderCornerMask
  if (cm & uint8(1)) == uint8(0) && sLen(ref n.BorderTopLeftRadius, r) { ch = true }
  if (cm & uint8(2)) == uint8(0) && sLen(ref n.BorderTopRightRadius, r) { ch = true }
  if (cm & uint8(4)) == uint8(0) && sLen(ref n.BorderBottomLeftRadius, r) { ch = true }
  if (cm & uint8(8)) == uint8(0) && sLen(ref n.BorderBottomRightRadius, r) { ch = true }
  return uc(n, ch)
}

private func setOwnedDashOffset(n Node, v float64, updateOwned bool) {
  if let d = n.Dashes {
    if d.TransitionOwned { if updateOwned { d.SetOffset(v) } } else { n.Dashes = DashPattern(d, v) }
  } else { n.Dashes = DashPattern([]float64{}, v){ .TransitionOwned: true } }
}

private func ioDashOffset(n Node, w bool, ref e StyleEntry) bool {
  let cur = n.Dashes?.Offset ?? 0.0
  if !w { return setE(ref e, float64StyleEntry(e.Field, cur)) }
  let v = entryFloat64(e)
  if cur == v { return false }
  setOwnedDashOffset(n, v, true)
  return true
}

private func ioOverflow(n Node, shift int32, w bool, ref e StyleEntry) bool {
  if !ioLF(n, shift, 3u, w, ref e) { return false }
  n.SubtreeCullable = false
  ScrollTopology.Invalidate(n)
  return true
}

private func ioScrollbar(n Node, horiz bool, w bool, ref e StyleEntry) bool {
  let cur = horiz ? n.ScrollbarX : n.ScrollbarY
  if !w { return setP(ref e, cur) }
  let v = e.Payload as Scrollbar?
  if sameScrollbar(cur, v) { return false }
  if horiz { n.ScrollbarX = v } else { n.ScrollbarY = v }
  ScrollState.ResetActivity(n)
  return true
}

private func ioShapeFillGrad(n Node, w bool, ref e StyleEntry) bool {
  let ca = n.ShapeFillIsCurrentColor ? n.ShapeFillCurrentColorAlpha : 0.0F
  if !w {
    return setE(ref e, StyleEntry{
      Field: e.Field, A: n.ShapeFillIsCurrentColor ? 1.0F : 0.0F, B: ca, Payload: n.ShapeFillGradient })
  }
  let (v, cur) = (e.Payload as Gradient?, e.A != 0.0F)
  let alpha = cur ? e.B : 1.0F
  if sameGradient(n.ShapeFillGradient, v) && n.ShapeFillIsCurrentColor == cur
    && n.ShapeFillCurrentColorAlpha == alpha { return false }
  n.ShapeFillGradient = v
  n.ShapeFillIsCurrentColor = cur
  n.ShapeFillCurrentColorAlpha = alpha
  return true
}

private func ioDashIntervals(n Node, w bool, ref e StyleEntry) bool {
  if !w { return setP(ref e, n.Dashes) }
  let v = e.Payload as DashPattern?
  if sameDashIntervals(n.Dashes, v) { return false }
  if let target = v && nodeHasDashOffsetBinding(n) {
    n.Dashes = DashPattern(target, n.Dashes?.Offset ?? 0.0){ .TransitionOwned: true }
  } else { n.Dashes = v }
  return true
}

private func ioStrokeMeta(n Node, w bool, ref e StyleEntry) bool {
  let curBits = int32(n.ShapeStrokeCap) | (int32(n.ShapeStrokeJoin) << 2)
    | (int32(n.ShapeVectorEffect) << 4) | (n.ShapeStrokeUseCurrentColor ? 32 : 0)
  let curAlpha = n.ShapeStrokeUseCurrentColor ? n.ShapeStrokeCurrentColorAlpha : 1.0F
  if !w { return setE(ref e, StyleEntry{ Field: e.Field, A: float32(curBits), B: curAlpha, C: 1.0F }) }
  let bits = int32(e.A)
  let cur = (bits & 32) != 0
  let alpha = cur ? e.B : 1.0F
  if (bits & 63) == curBits && curAlpha == alpha { return false }
  n.ShapeStrokeCap = StrokeCap(bits & 3)
  n.ShapeStrokeJoin = StrokeJoin((bits >> 2) & 3)
  n.ShapeVectorEffect = VectorEffect((bits >> 4) & 1)
  n.ShapeStrokeUseCurrentColor = cur
  n.ShapeStrokeCurrentColorAlpha = alpha
  return true
}

private func ioZIndex(n Node, w bool, ref e StyleEntry) bool {
  var z = n.ZIndex
  if !ioInt(ref z, w, ref e) { return false }
  n.ZIndex = z
  if n.IsPortal && Portals.State(n)?.Scrim is Node scrim { scrim.ZIndex = z }
  if let p = n.Parent { p.SubtreeCullable = false }
  return true
}

private func ioFadeRead(n Node, ref e StyleEntry) bool {
  let v = OverflowFading.GetEdge(n, e.Field)
  return setE(ref e, StyleEntry{ Field: e.Field, A: v.Value, B: float32(int32(v.Unit)) })
}

private func skipDefault(hasState bool, w bool, ref e StyleEntry, out handled bool) bool {
  if hasState {
    handled = false
    return false
  }
  let def = StyleFields.Default(e.Field)
  if !w {
    handled = true
    return setE(ref e, def)
  }
  handled = sameStyleEntry(def, e)
  return false
}

private func visitShape(n Node, w bool, ref e StyleEntry) bool {
  if skipDefault(n.sh != nil, w, ref e, out var done) || done { return false }
  let d = n.ensureShapeState()
  return switch e.Field {
    case StyleField.ShapeStrokeWidth: ioLen(ref d.StrokeW, w, ref e)
    case StyleField.ShapeStrokeColor: ioC(ref d.StrokeColor, w, ref e)
    case StyleField.ShapeFillColor: ioC(ref d.FillColor, w, ref e)
    case StyleField.ShapeCornerRadius: ioF64(ref d.Radius, w, ref e)
    case StyleField.StrokeStart: ioF64(ref d.Start, w, ref e)
    case StyleField.StrokeEnd: ioF64(ref d.End, w, ref e)
    case StyleField.MiterLimit: ioF64(ref d.Miter, w, ref e)
    case StyleField.ShapeFit: ioEnum(ref d.Fit, w, ref e)
    case StyleField.ShapeFillRule: ioEnum(ref d.FillRule, w, ref e)
    case StyleField.ShapeUseCurrentColor: ioBool(ref d.FillCurr, w, ref e)
    case _: false
  }
}

private func visitEditCol(n Node, w bool, ref e StyleEntry) bool {
  let isEd = n.Kind == NodeKind.Editor
  let f = e.Field
  if f == StyleField.CaretColor {
    if !w { return readOptCol(n.CaretColor, ref e) }
    if e.A < 0.0F && (isEd ? n.ed == nil : n.en == nil) { return false }
    return isEd ? ioOC(ref n.ensureEditorState().CaretColor, true, ref e) : ioOC(ref n.ensureEntryState().CaretColor, true, ref e)
  }
  if f == StyleField.PlaceholderColor {
    if !w { return readOptCol(n.PlaceholderColor, ref e) }
    if e.A < 0.0F && n.en == nil { return false }
    return ioOC(ref n.ensureEntryState().PhColor, true, ref e)
  }
  let has = f == StyleField.SelectionColor ? (isEd ? n.ed != nil : n.en != nil) : n.ed != nil
  if skipDefault(has, w, ref e, out var done) || done { return false }
  return switch f {
    case StyleField.SelectionColor: isEd ? ioC(ref n.ensureEditorState().SelColor, w, ref e) : ioC(ref n.ensureEntryState().SelColor, w, ref e)
    case StyleField.LineNumberColor: ioC(ref n.ensureEditorState().LineNumColor, w, ref e)
    case _: ioC(ref n.ensureEditorState().CurrLine, w, ref e)
  }
}

private func ioBgImg(n Node, w bool, ref e StyleEntry, inv Action?, owner Window?) bool {
  let cur = BackgroundImageLayouts.Source(n)
  if !w { return setP(ref e, cur) }
  let v = e.Payload is NoImage ? nil : e.Payload as ImageSource?
  if Object.ReferenceEquals(cur, v) { return false }
  BackgroundImageLayouts.SetSource(n, v, inv, owner)
  return true
}

private func ioShader(n Node, w bool, ref e StyleEntry, inv Action?) bool {
  if !w { return setP(ref e, n.Shader) }
  let v = Object.ReferenceEquals(e.Payload, Shader.None) ? nil : e.Payload as Shader?
  if Object.ReferenceEquals(n.Shader, v) { return false }
  ShaderEffectStyles.Set(n, v, inv)
  return uc(n, true)
}

private func visitRare(n Node, w bool, ref e StyleEntry, inv Action?, owner Window?) bool -> switch e.Field {
  case StyleField.BackgroundImageSource: ioBgImg(n, w, ref e, inv, owner)
  case StyleField.Shader: ioShader(n, w, ref e, inv)
  case StyleField.ClipPath, StyleField.ClipPathFit, StyleField.ClipPathFillRule: ClipPaths.Visit(n, w, ref e)
  case StyleField.OutlineWidth, StyleField.OutlineColor, StyleField.OutlineOffset: Outlining.Visit(n, w, ref e)
  case StyleField.TextStrokeWidth, StyleField.TextStrokeColor: TextStroking.Visit(n, w, ref e)
  case StyleField.OverflowFadeLeft, StyleField.OverflowFadeTop, StyleField.OverflowFadeRight, StyleField.OverflowFadeBottom:
    w ? OverflowFading.SetEdge(n, e.Field, e) : ioFadeRead(n, ref e)
  case StyleField.ShapeStrokeWidth, StyleField.ShapeStrokeColor, StyleField.ShapeFillColor, StyleField.ShapeCornerRadius,
    StyleField.StrokeStart, StyleField.StrokeEnd, StyleField.MiterLimit, StyleField.ShapeFit, StyleField.ShapeFillRule,
    StyleField.ShapeUseCurrentColor: visitShape(n, w, ref e)
  case StyleField.SelectionColor, StyleField.CaretColor, StyleField.PlaceholderColor, StyleField.LineNumberColor,
    StyleField.CurrentLineColor: visitEditCol(n, w, ref e)
  case StyleField.ShapeFillGradient: ioShapeFillGrad(n, w, ref e)
  case StyleField.BoxShadows: ioShadP(n, true, w, ref e)
  case StyleField.TextShadows: ioShadP(n, false, w, ref e)
  case StyleField.DashOffset: ioDashOffset(n, w, ref e)
  case StyleField.DashIntervals: ioDashIntervals(n, w, ref e)
  case StyleField.ShapeStrokeMeta: ioStrokeMeta(n, w, ref e)
  case StyleField.ZIndex: ioZIndex(n, w, ref e)
  case _: throw NotSupportedException("visitField: unhandled StyleField")
}

private func visitField(n Node, w bool, ref e StyleEntry, inv Action?, owner Window?) bool ->
  switch e.Field {
    case StyleField.Direction: ioNF(n, 10, 3, w, ref e)
    case StyleField.Width: ioL(ref n.Width, w, ref e)
    case StyleField.Height: ioL(ref n.Height, w, ref e)
    case StyleField.MinWidth: ioL(ref n.MinWidth, w, ref e)
    case StyleField.MinHeight: ioL(ref n.MinHeight, w, ref e)
    case StyleField.MaxWidth: ioL(ref n.MaxWidth, w, ref e)
    case StyleField.MaxHeight: ioL(ref n.MaxHeight, w, ref e)
    case StyleField.AspectRatio: ioF(ref n.AspectRatio, w, ref e)
    case StyleField.PaddingLeft: ioL(ref n.PaddingLeft, w, ref e)
    case StyleField.PaddingTop: ioL(ref n.PaddingTop, w, ref e)
    case StyleField.PaddingRight: ioL(ref n.PaddingRight, w, ref e)
    case StyleField.PaddingBottom: ioL(ref n.PaddingBottom, w, ref e)
    case StyleField.MarginLeft: ioL(ref n.MarginLeft, w, ref e)
    case StyleField.MarginTop: ioL(ref n.MarginTop, w, ref e)
    case StyleField.MarginRight: ioL(ref n.MarginRight, w, ref e)
    case StyleField.MarginBottom: ioL(ref n.MarginBottom, w, ref e)
    case StyleField.RowGap: ioL(ref n.RowGap, w, ref e)
    case StyleField.ColumnGap: ioL(ref n.ColumnGap, w, ref e)
    case StyleField.FlexDirection: ioLF(n, 0, 3u, w, ref e)
    case StyleField.FlexWrap: ioLF(n, 2, 3u, w, ref e)
    case StyleField.JustifyContent: ioLF(n, 4, 7u, w, ref e)
    case StyleField.AlignItems: ioLF(n, 7, 7u, w, ref e)
    case StyleField.AlignSelf: ioLF(n, 10, 7u, w, ref e)
    case StyleField.AlignContent: ioLF(n, 13, 7u, w, ref e)
    case StyleField.FlexGrow: ioF(ref n.FlexGrow, w, ref e)
    case StyleField.FlexShrink: ioShrink(n, w, ref e)
    case StyleField.FlexBasis: ioL(ref n.FlexBasis, w, ref e)
    case StyleField.Position: ioLF(n, 16, 3u, w, ref e)
    case StyleField.Left: ioL(ref n.Left, w, ref e)
    case StyleField.Top: ioL(ref n.Top, w, ref e)
    case StyleField.Right: ioL(ref n.Right, w, ref e)
    case StyleField.Bottom: ioL(ref n.Bottom, w, ref e)
    case StyleField.Display: uc(n, ioBit(n, 1, w, ref e))
    case StyleField.Visibility: ioBit(n, 2, w, ref e)
    case StyleField.Reserved15, StyleField.Reserved95, StyleField.Reserved96: false
    case StyleField.ScrollbarX: ioScrollbar(n, true, w, ref e)
    case StyleField.ScrollbarY: ioScrollbar(n, false, w, ref e)
    case StyleField.BorderStyle: ioSF(n, 8, 3, w, ref e)
    case StyleField.BlendMode: uc(n, ioSF(n, 10, 15, w, ref e))
    case StyleField.ImageFit: ioSF(n, 14, 3, w, ref e)
    case StyleField.OverflowX: ioOverflow(n, 18, w, ref e)
    case StyleField.OverflowY: ioOverflow(n, 20, w, ref e)
    case StyleField.BackgroundColor: ioC(ref n.BackgroundColor, w, ref e)
    case StyleField.BackgroundGradient: ioGrad(ref n.BackgroundGradient, w, ref e)
    case StyleField.BackgroundImageFit: ioNF(n, 29, 3, w, ref e)
    case StyleField.BorderRadius: ioBorderRadius(n, w, ref e)
    case StyleField.BorderTopLeftRadius: uc(n, ioL(ref n.BorderTopLeftRadius, w, ref e))
    case StyleField.BorderTopRightRadius: uc(n, ioL(ref n.BorderTopRightRadius, w, ref e))
    case StyleField.BorderBottomLeftRadius: uc(n, ioL(ref n.BorderBottomLeftRadius, w, ref e))
    case StyleField.BorderBottomRightRadius: uc(n, ioL(ref n.BorderBottomRightRadius, w, ref e))
    case StyleField.BorderLeftWidth: ioL(ref n.BorderLeftWidth, w, ref e)
    case StyleField.BorderTopWidth: ioL(ref n.BorderTopWidth, w, ref e)
    case StyleField.BorderRightWidth: ioL(ref n.BorderRightWidth, w, ref e)
    case StyleField.BorderBottomWidth: ioL(ref n.BorderBottomWidth, w, ref e)
    case StyleField.BorderLeftColor: ioC(ref n.BorderLeftColor, w, ref e)
    case StyleField.BorderTopColor: ioC(ref n.BorderTopColor, w, ref e)
    case StyleField.BorderRightColor: ioC(ref n.BorderRightColor, w, ref e)
    case StyleField.BorderBottomColor: ioC(ref n.BorderBottomColor, w, ref e)
    case StyleField.Opacity: ioF(ref n.Opacity, w, ref e)
    case StyleField.BackdropBlur: uc(n, ioF(ref n.BackdropBlur, w, ref e))
    case StyleField.FontSize: uc(n, ioL(ref n.FontSize, w, ref e))
    case StyleField.Color: ioC(ref n.Color, w, ref e)
    case StyleField.FontFamily: ioStr(ref n.FontFamily, w, ref e)
    case StyleField.Language: ioStr(ref n.Language, w, ref e)
    case StyleField.FontWeight: ioF(ref n.fontWeight, w, ref e)
    case StyleField.FontStyle: ioSF(n, 4, 1, w, ref e)
    case StyleField.LetterSpacing: ioL(ref n.LetterSpacing, w, ref e)
    case StyleField.LineHeight: ioF(ref n.lineHeight, w, ref e)
    case StyleField.TextAlign: ioSF(n, 5, 7, w, ref e)
    case StyleField.TextDecoration: ioNF(n, 2, 3, w, ref e)
    case StyleField.TextWrap: ioBit(n, 1 << 21, w, ref e)
    case StyleField.TextTrimming:
      w ? n.SetTextTrimming(TextTrimming(int32(e.A))) : setA(ref e, float32(int32(n.TextTrimming)))
    case StyleField.TextMaxLines: ioInt(ref n.TextMaxLines, w, ref e)
    case StyleField.TextTransform: ioNF(n, 6, 3, w, ref e)
    case StyleField.Cursor: ioNF(n, 16, 31, w, ref e)
    case StyleField.Scrim: ioOC(ref n.PortalScrimColor, w, ref e)
    case StyleField.TransformTranslateX, StyleField.TransformTranslateY, StyleField.TransformRotate, StyleField.TransformScale,
      StyleField.TransformScaleX, StyleField.TransformScaleY, StyleField.TransformSkewX, StyleField.TransformSkewY,
      StyleField.TransformOriginX, StyleField.TransformOriginY: Transforming.Visit(n, w, ref e)
    case _: visitRare(n, w, ref e, inv, owner)
  }

private func nodeHasDashOffsetBinding(n Node) bool {
  guard let bindings = n.PaintBindings else { return false }
  for i in 0 ... bindings.Count { if bindings[i].Field == StyleField.DashOffset { return true } }
  return false
}

internal func isBorderCorner(f StyleField) bool -> f >= StyleField.BorderTopLeftRadius && f <= StyleField.BorderBottomRightRadius
private func borderCornerBit(f StyleField) uint8 -> uint8(1 << (int32(f) - int32(StyleField.BorderTopLeftRadius)))
private func hasBorderCorner(mask uint8, f StyleField) bool -> (mask & borderCornerBit(f)) != uint8(0)

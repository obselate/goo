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
  internal var ThemeSim ThemeSimulationDriver?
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

  internal init(from Length, to Length) {
    From = from
    To = to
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
  internal var DebugOverrides DiagnosticOverrideStore?
  internal prop PaintResourceInvalidated Action? { get; set; }
  internal prop ShaderEffectInvalidated Action? { get; set; }
  private let pending List[NodeMount]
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
    if n.PendingThemeDriver != nil || activeThemeDriver != nil { return false }
    if n.Transitions != nil || n.PaintBindings != nil || n.HasRelativeLengths { return false }
    if initial || n.StyleThemeCut || activeThemeCut { return true }
    let deferLayout = if flushing { flushDeferLayout } else {
      !applyingLayoutCommits && Owner?.DeferLayoutTargets == true
        && LayoutOrigin.IsApplication(LayoutOrigin.Current)
    }
    if deferLayout { return false }
    let reduced = if flushing { flushReducedMotion } else { Owner?.Preferences.ReducedMotion == true }
    return reduced || n.TransitionMs <= 0.0 || Motion.TimeScale <= 0.0
  }

  private func canTrackChangedInline(n Node) bool {
    if hasCascade(n) { return false }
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
        || (!hasCascade(n) && n.BaseStyle?.HasLogical != true && n.HoverStyle?.HasLogical != true
          && n.FocusStyle?.HasLogical != true && n.ActiveStyle?.HasLogical != true
          && n.DisabledStyle?.HasLogical != true)) {
      ApplyTextScale(n)
      changed = applyInheritedMaskDirect(n, n.Parent!!, effectiveInherited)
    } else if self && !initial && !n.StyleDeclarationsDirty && !hasDebug
      && tryResolvePseudoDelta(n, inherited, ref changed) {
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
    }
    return visits + 1
  }

  private func childrenNeedInheritedDiff(n Node, initial bool) bool {
    let count = n.Children.Count
    if count == 0 { return false }
    if !initial { return true }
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
    let prevCut = activeThemeCut
    let prevDriver = activeThemeDriver
    activeThemeCut = n.StyleThemeCut
    activeThemeDriver = n.PendingThemeDriver
    n.StyleThemeCut = false
    n.PendingThemeDriver = nil
    try {
      ApplyTextScale(n)
      let cascaded = collectCascade(n)
      if cascaded { resolveCascadeMotionAndHitTest(n) }
      let direction = effectiveDirection(n, cascaded)
      let remap = (n.Direction == Direction.RightToLeft) != (direction == Direction.RightToLeft)
      if n.Direction != direction {
        changedInherited = styleMaskWith(changedInherited, StyleField.Direction)
        writeField(n, StyleEntry{ Field: StyleField.Direction, A: float32(int32(direction)) }, initial)
      } else if n.Transitions != nil {
        finishTransition(n, StyleField.Direction)
      }
      let paintMask = updatePaintBindings(n, cascaded)
      var localMask = paintMask
      let directFast = canDirectFast(n, initial)
      n.BorderCornerMask = 0
      if !cascaded {
        let hoverMask = !n.Disabled && n.Hovered ? fieldsMask(n, n.HoverStyle) : StyleMask{}
        let focusMask = !n.Disabled && n.FocusVisible ? fieldsMask(n, n.FocusStyle) : StyleMask{}
        let pressMask = !n.Disabled && n.Pressed ? fieldsMask(n, n.ActiveStyle) : StyleMask{}
        let disabledMask = n.Disabled ? fieldsMask(n, n.DisabledStyle) : StyleMask{}
        let allStateMasks = styleMaskUnion(styleMaskUnion(hoverMask, focusMask), styleMaskUnion(pressMask, disabledMask))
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
      } else {
        let hoverMask = !n.Disabled && n.Hovered ? layersMask(n, hoverLayers, n.HoverStyle) : StyleMask{}
        let focusMask = !n.Disabled && n.FocusVisible ? layersMask(n, focusLayers, n.FocusStyle) : StyleMask{}
        let pressMask = !n.Disabled && n.Pressed ? layersMask(n, activeLayers, n.ActiveStyle) : StyleMask{}
        let disabledMask = n.Disabled ? layersMask(n, disabledLayers, n.DisabledStyle) : StyleMask{}
        let allStateMasks = styleMaskUnion(styleMaskUnion(hoverMask, focusMask), styleMaskUnion(pressMask, disabledMask))
        localMask = applyCascadeLayers(n, baseLayers, n.BaseStyle, localMask, initial, directFast, allStateMasks, remap, ref changedInherited)
        if !n.Disabled && n.Hovered {
          localMask = applyCascadeLayers(n, hoverLayers, n.HoverStyle, localMask, initial, directFast, styleMaskUnion(focusMask, pressMask), remap, ref changedInherited)
        }
        if !n.Disabled && n.FocusVisible {
          localMask = applyCascadeLayers(n, focusLayers, n.FocusStyle, localMask, initial, directFast, pressMask, remap, ref changedInherited)
        }
        if !n.Disabled && n.Pressed {
          localMask = applyCascadeLayers(n, activeLayers, n.ActiveStyle, localMask, initial, directFast, StyleMask{}, remap, ref changedInherited)
        }
        if n.Disabled {
          localMask = applyCascadeLayers(n, disabledLayers, n.DisabledStyle, localMask, initial, directFast, StyleMask{}, remap, ref changedInherited)
        }
      }
      if initial {
        applyKindDefaultsIfMissing(n, localMask, true, directFast)
      }
      n.LocalMask = localMask
      let inheritedMask = applyInherited(n, localMask, initial, directFast, ref changedInherited)
      let mask = styleMaskUnion(localMask, inheritedMask)
      let gone = styleMaskExcept(n.AppliedMask, mask)
      if !styleMaskEmpty(gone) {
        applyGoneBits(n, gone.Low, 0, localMask, initial, ref changedInherited)
        applyGoneBits(n, gone.High, 64, localMask, initial, ref changedInherited)
      }
      if let list = n.Transitions {
        if list.Count > 0 {
          let reduced = Owner?.Preferences.ReducedMotion == true
          var ti = list.Count
          while ti > 0 {
            ti--
            if ti >= list.Count { continue }
            let f = list[ti].Field
            if styleMaskHas(mask, f) || styleMaskHas(gone, f) { continue }
            if !initial && !activeThemeCut && !reduced && Motion.TimeScale > 0.0 && n.TransitionMs > 0.0 && transitionSelected(n.TransitionSelection, f) { continue }
            if isBorderCorner(f) && styleMaskHas(localMask, StyleField.BorderRadius) {
              var radius = readField(n, StyleField.BorderRadius)
              radius.Field = f
              finishTransition(n, f)
              writeField(n, radius, true)
            } else {
              if inheritable(f) { changedInherited = styleMaskWith(changedInherited, f) }
              writeField(n, defaultStyleEntryFor(n, f), initial)
            }
          }
        }
      }
      n.AppliedMask = mask
      n.StyleDeclarationsDirty = false
      n.ResolvedPseudoState = pseudoStateBits(n)
      if !flushing || flushHasDebugOverrides {
        n.AppliedMask = styleMaskUnion(n.AppliedMask, applyDebugOverrides(this, n))
      }
      samplePaintBindings(n)
    } finally {
      activeThemeCut = prevCut
      activeThemeDriver = prevDriver
    }
  }

  private func pseudoStateBits(n Node) uint8 ->
    if n.Disabled { uint8(8) } else {
      (n.Hovered ? uint8(1) : uint8(0))
        | (n.FocusVisible ? uint8(2) : uint8(0))
        | (n.Pressed ? uint8(4) : uint8(0))
    }

  private func layerSimpleForDelta(entries StyleEntries?) bool ->
    entries == nil || (!entries.HasLogical && !entries.HasDirection && !entries.HasShorthand && !entries.HasPaintBindings)

  private func tryResolvePseudoDelta(n Node, inherited StyleMask, ref changed StyleMask) bool {
    if hasCascade(n) { return false }
    if n.Kind == NodeKind.Shape || !canDirectFast(n, false) || !canTrackChangedInline(n) { return false }
    if !layerSimpleForDelta(n.BaseStyle) || !layerSimpleForDelta(n.HoverStyle)
      || !layerSimpleForDelta(n.FocusStyle) || !layerSimpleForDelta(n.ActiveStyle)
      || !layerSimpleForDelta(n.DisabledStyle) { return false }
    let nextPseudo = pseudoStateBits(n)
    let diffBits = nextPseudo ^ n.ResolvedPseudoState
    var deltaMask = StyleMask{}
    if (diffBits & uint8(1)) != uint8(0) { if let h = n.HoverStyle { deltaMask = styleMaskUnion(deltaMask, h.FieldMask) } }
    if (diffBits & uint8(2)) != uint8(0) { if let f = n.FocusStyle { deltaMask = styleMaskUnion(deltaMask, f.FieldMask) } }
    if (diffBits & uint8(4)) != uint8(0) { if let a = n.ActiveStyle { deltaMask = styleMaskUnion(deltaMask, a.FieldMask) } }
    if (diffBits & uint8(8)) != uint8(0) { if let d = n.DisabledStyle { deltaMask = styleMaskUnion(deltaMask, d.FieldMask) } }
    let borderRadiusBits = uint64(31) << int32(StyleField.BorderRadius)
    if (deltaMask.Low & borderRadiusBits) != uint64(0) { return false }
    ApplyTextScale(n)
    if styleMaskEmpty(deltaMask) {
      n.ResolvedPseudoState = nextPseudo
      if let parent = n.Parent {
        let inh = styleMaskExcept(inherited, n.LocalMask)
        if !styleMaskEmpty(inh) { changed = applyInheritedMaskDirect(n, parent, inh) }
      }
      return true
    }
    var remaining = deltaMask
    var effects = ReconcileEffects.None
    var layoutChanged = false
    var shapingChanged = false
    if n.Disabled {
      applyDeltaLayer(n, n.DisabledStyle, ref remaining, ref effects, ref layoutChanged, ref shapingChanged, ref changed)
    } else {
      if n.Pressed { applyDeltaLayer(n, n.ActiveStyle, ref remaining, ref effects, ref layoutChanged, ref shapingChanged, ref changed) }
      if n.FocusVisible { applyDeltaLayer(n, n.FocusStyle, ref remaining, ref effects, ref layoutChanged, ref shapingChanged, ref changed) }
      if n.Hovered { applyDeltaLayer(n, n.HoverStyle, ref remaining, ref effects, ref layoutChanged, ref shapingChanged, ref changed) }
    }
    applyDeltaLayer(n, n.BaseStyle, ref remaining, ref effects, ref layoutChanged, ref shapingChanged, ref changed)
    let covered = styleMaskExcept(deltaMask, remaining)
    n.LocalMask = styleMaskUnion(styleMaskExcept(n.LocalMask, deltaMask), covered)
    if !styleMaskEmpty(remaining) {
      restoreDeltaMissing(n, remaining.Low, 0, ref effects, ref layoutChanged, ref shapingChanged, ref changed)
      restoreDeltaMissing(n, remaining.High, 64, ref effects, ref layoutChanged, ref shapingChanged, ref changed)
    }
    if let parent = n.Parent {
      let extraInh = styleMaskExcept(inherited, styleMaskUnion(n.LocalMask, deltaMask))
      if !styleMaskEmpty(extraInh) {
        copyInheritedBits(n, parent, extraInh.Low, 0, ref changed, ref effects, ref layoutChanged, ref shapingChanged)
        copyInheritedBits(n, parent, extraInh.High, 64, ref changed, ref effects, ref layoutChanged, ref shapingChanged)
      }
      n.AppliedMask = styleMaskUnion(n.LocalMask, styleMaskExcept(StyleFields.InheritableMask, n.LocalMask))
    } else {
      n.AppliedMask = Owner != nil ? styleMaskWith(n.LocalMask, StyleField.Color) : n.LocalMask
    }
    n.ResolvedPseudoState = nextPseudo
    finishDirectList(n, effects, layoutChanged, shapingChanged)
    return true
  }

  private func applyDeltaLayer(n Node, entries StyleEntries?, ref remaining StyleMask,
    ref effects ReconcileEffects, ref layoutChanged bool, ref shapingChanged bool, ref changedInherited StyleMask) {
    guard let list = entries else { return }
    if styleMaskEmpty(remaining) || styleMaskEmpty(styleMaskIntersect(list.FieldMask, remaining)) { return }
    var i = list.Count - 1
    while i >= 0 {
      let e = list.At(i)
      if styleMaskHas(remaining, e.Field) {
        remaining = styleMaskExcept(remaining, styleMaskWith(StyleMask{}, e.Field))
        if isRelativeStyleLength(e) {
          writeField(n, e, true)
        } else {
          applyDirectEntry(n, e, ref effects, ref layoutChanged, ref shapingChanged, ref changedInherited)
        }
        if styleMaskEmpty(remaining) { return }
      }
      i--
    }
  }

  private func restoreDeltaMissing(n Node, bits uint64, baseOrd int32,
    ref effects ReconcileEffects, ref layoutChanged bool, ref shapingChanged bool, ref changedInherited StyleMask) {
    var rem = bits
    while rem != uint64(0) {
      let ord = baseOrd + BitOperations.TrailingZeroCount(rem)
      rem = rem & (rem - uint64(1))
      if ord >= StyleFields.CanonicalCount { break }
      let f = StyleField(ord)
      if inheritable(f) {
        if let parent = n.Parent {
          if copyInheritedField(n, parent, f) {
            let info = StyleFields.Info(f)
            changedInherited = styleMaskWith(changedInherited, f)
            effects = ReconcileEffects(int32(effects) | int32(info.Effects))
            if (info.Effects & ReconcileEffects.Layout) != ReconcileEffects.None { layoutChanged = true }
            if (int32(info.Flags) & int32(StyleFieldFlags.Shaping)) != 0 { shapingChanged = true }
          }
          continue
        }
        if f == StyleField.Color {
          if let owner = Owner {
            if setColorVal(ref n.Color, owner.Foreground) {
              changedInherited = styleMaskWith(changedInherited, StyleField.Color)
              effects = effects | ReconcileEffects.Paint
            }
            continue
          }
        }
      }
      applyDirectEntry(n, defaultStyleEntryFor(n, f), ref effects, ref layoutChanged, ref shapingChanged, ref changedInherited)
    }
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
        writeField(n, defaultStyleEntryFor(n, f), initial)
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
            writeField(n, StyleEntry{ Field: StyleField.Color, A: color.R01, B: color.G01, C: color.B01, D: color.A01 }, initial)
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

  private func copyInheritedField(n Node, parent Node, f StyleField) bool -> switch f {
    case StyleField.Color: setColorVal(ref n.Color, parent.Color)
    case StyleField.FontFamily: setStr(ref n.FontFamily, parent.FontFamily)
    case StyleField.FontSize: applyInheritedFontSize(n, parent.FontSize)
    case StyleField.FontStyle: n.SetStyleField(4, 1, int32(parent.FontStyle))
    case StyleField.FontWeight: setFloat(ref n.fontWeight, parent.fontWeight)
    case StyleField.LetterSpacing: setNodeLenVal(ref n.LetterSpacing, parent.LetterSpacing)
    case StyleField.LineHeight: setFloat(ref n.lineHeight, parent.lineHeight)
    case StyleField.TextAlign: n.SetStyleField(5, 7, int32(parent.TextAlign))
    case StyleField.Cursor: n.SetNodeField(16, 31, int32(parent.Cursor))
    case StyleField.TextWrap: n.SetNodeBit(1 << 21, parent.TextWrap == TextWrap.NoWrap)
    case StyleField.TextTransform: n.SetNodeField(6, 3, int32(parent.TextTransform))
    case StyleField.TextDecoration: n.SetNodeField(2, 3, int32(parent.TextDecoration))
    case StyleField.Direction: n.SetNodeField(10, 3, int32(parent.Direction))
    case StyleField.Language: setStr(ref n.Language, parent.Language)
    case StyleField.TextShadows: copyInheritedTextShadows(n, parent)
    case StyleField.TextStrokeWidth: copyInheritedTextStrokeWidth(n, parent)
    case StyleField.TextStrokeColor: copyInheritedTextStrokeColor(n, parent)
    case StyleField.SelectionColor: copyInheritedSelectionColor(n, parent)
    case StyleField.CaretColor: copyInheritedCaretColor(n, parent)
    case StyleField.PlaceholderColor: copyInheritedPlaceholderColor(n, parent)
    case StyleField.LineNumberColor: copyInheritedLineNumberColor(n, parent)
    case StyleField.CurrentLineColor: copyInheritedCurrentLineColor(n, parent)
    case _: false
  }

  private func copyInheritedSelectionColor(n Node, parent Node) bool {
    if !n.HasEditingState && !parent.HasEditingState { return false }
    let v = parent.SelectionColor
    if sameColorValue(n.SelectionColor, v) { return false }
    n.SelectionColor = v
    return true
  }

  private func copyInheritedCaretColor(n Node, parent Node) bool {
    if !n.HasEditingState && !parent.HasEditingState { return false }
    let v = parent.CaretColor
    if sameNullableColor(n.CaretColor, v) { return false }
    n.CaretColor = v
    return true
  }

  private func copyInheritedPlaceholderColor(n Node, parent Node) bool {
    if !n.HasEditingState && !parent.HasEditingState { return false }
    let v = parent.PlaceholderColor
    if sameNullableColor(n.PlaceholderColor, v) { return false }
    n.PlaceholderColor = v
    return true
  }

  private func copyInheritedLineNumberColor(n Node, parent Node) bool {
    if !n.HasEditingState && !parent.HasEditingState { return false }
    let v = parent.EditorLineNumberColor
    if sameColorValue(n.EditorLineNumberColor, v) { return false }
    n.EditorLineNumberColor = v
    return true
  }

  private func copyInheritedCurrentLineColor(n Node, parent Node) bool {
    if !n.HasEditingState && !parent.HasEditingState { return false }
    let v = parent.EditorCurrentLineColor
    if sameColorValue(n.EditorCurrentLineColor, v) { return false }
    n.EditorCurrentLineColor = v
    return true
  }

  private func copyInheritedTextShadows(n Node, parent Node) bool {
    if !n.HasTextShadowState && !parent.HasTextShadowState { return false }
    let ps = parent.TextShadows
    if sameBoxShadows(n.TextShadows, ps) { return false }
    n.TextShadows = ps
    return true
  }

  private func copyInheritedTextStrokeWidth(n Node, parent Node) bool {
    if !n.HasTextStrokeState && !parent.HasTextStrokeState { return false }
    let pw = parent.TextStrokeWidth
    if n.TextStrokeWidth.Value == pw.Value { return false }
    n.TextStrokeWidth = Length{ Unit: LengthUnit.Px, Value: pw.Value }
    return true
  }

  private func copyInheritedTextStrokeColor(n Node, parent Node) bool {
    if !n.HasTextStrokeState && !parent.HasTextStrokeState { return false }
    let pc = parent.TextStrokeColor
    if sameColorValue(n.TextStrokeColor, pc) { return false }
    n.TextStrokeColor = pc
    return true
  }

  internal func fieldsMask(n Node, entries StyleEntries?, skipShapeBoxPaint bool = false) StyleMask {
    guard let list = entries else { return StyleMask{} }
    if !list.HasLogical && !list.HasPaintBindings && n.Kind != NodeKind.Shape {
      return list.FieldMask
    }
    var m = StyleMask{}
    var cursor = list.Cursor()
    while cursor.MoveNext() {
      if cursor.Current.Payload is PaintBinding { continue }
      let field = cursor.Current.Field
      if !(skipShapeBoxPaint ? styleFieldAppliesCascade(n, field) : styleFieldApplies(n, field)) { continue }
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
    directFast bool, shadow StyleMask, remap bool, ref changedInherited StyleMask) StyleMask ->
    applyListCore(n, entries, mask, initial, directFast, shadow, remap, ref changedInherited, false)

  internal func applyListCore(n Node, entries StyleEntries?, mask StyleMask, initial bool,
    directFast bool, shadow StyleMask, remap bool, ref changedInherited StyleMask,
    skipShapeBoxPaint bool) StyleMask {
    guard let list = entries else { return mask }
    let simple = !list.HasDuplicates && !list.HasLogical && !list.HasPaintBindings
    if !simple {
      var cursor = list.Cursor()
      while cursor.MoveNext() {
        if cursor.Current.Payload is PaintBinding { continue }
        let i = cursor.Index
        let field = cursor.Current.Field
        if !(skipShapeBoxPaint ? styleFieldAppliesCascade(n, field) : styleFieldApplies(n, field)) { continue }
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
      if !(skipShapeBoxPaint ? styleFieldAppliesCascade(n, e.Field) : styleFieldApplies(n, e.Field)) { continue }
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
    if e.Field == StyleField.Scrim && n.IsPortal {
      let scrimEff = Portals.SyncScrim(n, n.PortalScrimColor, Portals.State(n)?.Options?.Modal == true, n.Context)
      if scrimEff != ReconcileEffects.None {
        effects = ReconcileEffects(int32(effects) | int32(scrimEff))
      }
    }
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

  private func effectiveDirection(n Node, cascaded bool) Direction {
    var result = if let parent = n.Parent { parent.Direction } else { Direction.Auto }
    if !cascaded {
      result = declaredDirection(n.BaseStyle, result)
      if !n.Disabled && n.Hovered { result = declaredDirection(n.HoverStyle, result) }
      if !n.Disabled && n.FocusVisible { result = declaredDirection(n.FocusStyle, result) }
      if !n.Disabled && n.Pressed { result = declaredDirection(n.ActiveStyle, result) }
      if n.Disabled { result = declaredDirection(n.DisabledStyle, result) }
    } else {
      result = declaredDirectionLayers(baseLayers, n.BaseStyle, result)
      if !n.Disabled && n.Hovered { result = declaredDirectionLayers(hoverLayers, n.HoverStyle, result) }
      if !n.Disabled && n.FocusVisible { result = declaredDirectionLayers(focusLayers, n.FocusStyle, result) }
      if !n.Disabled && n.Pressed { result = declaredDirectionLayers(activeLayers, n.ActiveStyle, result) }
      if n.Disabled { result = declaredDirectionLayers(disabledLayers, n.DisabledStyle, result) }
    }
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

  private func syncPortalScrimEffect(n Node) {
    if !n.IsPortal { return }
    let scrimEff = Portals.SyncScrim(n, n.PortalScrimColor, Portals.State(n)?.Options?.Modal == true, n.Context)
    if scrimEff != ReconcileEffects.None {
      pendingEffects = ReconcileEffects(int32(pendingEffects) | int32(scrimEff))
      VisualDirty = true
    }
  }

  internal func writeField(n Node, e StyleEntry, initial bool) {
    let cut = initial || activeThemeCut
    if !cut && !applyingLayoutCommits && Owner?.DeferLayoutTargets == true
      && LayoutOrigin.IsApplication(LayoutOrigin.Current)
      && (styleEffects(e.Field) & (ReconcileEffects.Layout | ReconcileEffects.Content)) != ReconcileEffects.None {
      if layoutCommits.Count == 0 && !isRelativeStyleLength(e) && sameStyleEntry(readField(n, e.Field), e) {
        finishTransition(n, e.Field)
        return
      }
      deferLayoutTarget(n, e)
      return
    }
    let themeDriver = if !cut && Owner?.Preferences.ReducedMotion != true && Motion.TimeScale > 0.0 {
      activeThemeDriver
    } else { nil }
    if isRelativeStyleLength(e) {
      let allowRelAnim = !cut && Owner?.Preferences.ReducedMotion != true && Motion.TimeScale > 0.0
        && (themeDriver != nil || (n.TransitionMs > 0.0 && transitionSelected(n.TransitionSelection, e.Field)))
      if allowRelAnim
        && (e.Field == StyleField.TransformTranslateX || e.Field == StyleField.TransformTranslateY
          || e.Field == StyleField.TransformOriginX || e.Field == StyleField.TransformOriginY) {
        if let state = LengthDeclarations.Get(n) {
          let target = entryLength(e)
          for current in state.Values {
            if current.Field != e.Field || current.Value.Unit != target.Unit { continue }
            if let transitions = n.Transitions {
              for transition in transitions {
                if transition.Field == e.Field && transition.Payload is LengthTransitionValues lv
                  && sameLength(lv.To, target)
                  && Object.ReferenceEquals(transition.ThemeSim, themeDriver) { return }
              }
            }
            if sameLength(current.Value, target) {
              finishTransition(n, e.Field)
              return
            }
            finishTransition(n, e.Field)
            queueTransition(n, -1, Transition{
              Field: e.Field, Payload: LengthTransitionValues(current.Value, target),
              Easing: n.TransitionEasing,
              Elapsed: themeDriver != nil ? 0.0 : -n.TransitionDelayMs / 1000.0,
              Duration: themeDriver != nil ? 0.0 : n.TransitionMs / 1000.0,
              ThemeSim: themeDriver,
            })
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
      if e.Field == StyleField.Scrim && n.IsPortal { syncPortalScrimEffect(n) }
      return
    }
    let nilSentinel = (e.Field == StyleField.PlaceholderColor || e.Field == StyleField.CaretColor || e.Field == StyleField.Scrim)
      && (cur.A < 0.0F || e.A < 0.0F)
    let useThemeSim = themeDriver != nil
    let allowCss = !cut && Owner?.Preferences.ReducedMotion != true && Motion.TimeScale > 0.0 && n.TransitionMs > 0.0
      && transitionSelected(n.TransitionSelection, e.Field)
    if (!useThemeSim && !allowCss) || !lerpable(e.Field) || nilSentinel
      || (fieldKind(e.Field) == FieldKind.KLength && cur.B != e.B)
      || ((e.Field == StyleField.BackgroundGradient || e.Field == StyleField.ShapeFillGradient)
        && !compatibleGradients(entryGradient(cur), entryGradient(e)))
      || (e.Field == StyleField.DashIntervals && !compatibleDashIntervals(entryDashes(cur), entryDashes(e))) {
      finishTransition(n, e.Field)
      var direct = e
      if e.Field == StyleField.DashIntervals {
        if let target = entryDashes(e) {
          let preserveOffset = hasPaintBinding(n, StyleField.DashOffset)
            || (!cut && Owner?.Preferences.ReducedMotion != true && Motion.TimeScale > 0.0
              && (useThemeSim || (n.TransitionMs > 0.0 && transitionSelected(n.TransitionSelection, StyleField.DashOffset))))
          if preserveOffset {
            let offset = n.Dashes?.Offset ?? 0.0
            if target.Offset != offset { direct = StyleEntry{ Field: e.Field, Payload: DashPattern(target, offset) } }
          }
        }
      }
      if writeDirectWithInvalidation(n, direct, invalidationFor(e.Field), Owner) {
        if e.Field == StyleField.Scrim && n.IsPortal { syncPortalScrimEffect(n) }
        recordResolvedChange(e.Field)
      }
      return
    }
    startOrRetarget(n, e, cur, themeDriver)
  }

  internal func writeBoxShadows(n Node, e StyleEntry, initial bool) {
    let cut = initial || activeThemeCut
    let cur = readField(n, e.Field)
    if sameStyleEntry(cur, e) {
      finishTransition(n, e.Field)
      return
    }
    let themeDriver = if !cut && Owner?.Preferences.ReducedMotion != true && Motion.TimeScale > 0.0 {
      activeThemeDriver
    } else { nil }
    let allowCss = !cut && Owner?.Preferences.ReducedMotion != true && Motion.TimeScale > 0.0 && n.TransitionMs > 0.0
      && transitionSelected(n.TransitionSelection, e.Field)
    if (themeDriver == nil && !allowCss)
      || !boxShadowListsCompatible(entryShadows(cur), entryShadows(e))
      || (e.Field == StyleField.TextShadows && boxShadowCount(entryShadows(cur)) != boxShadowCount(entryShadows(e))) {
      finishTransition(n, e.Field)
      if writeDirectWithInvalidation(n, e, PaintResourceInvalidated, Owner) { recordResolvedChange(e.Field) }
      return
    }
    startOrRetargetBoxShadows(n, e, cur, themeDriver)
  }

  internal func startOrRetarget(n Node, e StyleEntry, cur StyleEntry, themeDriver ThemeSimulationDriver? = nil) {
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
      if sameTarget && Object.ReferenceEquals(current.ThemeSim, themeDriver) { return }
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
    queueTransition(n, index, Transition{
      Field: e.Field,
      FromA: cur.A, FromB: cur.B, FromC: cur.C, FromD: cur.D,
      ToA: e.A, ToB: e.B, ToC: e.C, ToD: e.D, Payload: payload,
      Easing: n.TransitionEasing,
      Elapsed: themeDriver != nil ? 0.0 : -n.TransitionDelayMs / 1000.0,
      Duration: themeDriver != nil ? 0.0 : n.TransitionMs / 1000.0,
      ThemeSim: themeDriver,
    })
  }

  internal func startOrRetargetBoxShadows(n Node, e StyleEntry, cur StyleEntry, themeDriver ThemeSimulationDriver? = nil) {
    let list = n.Transitions
    var index = -1
    if let existing = list {
      for i in 0 ... existing.Count {
        if existing[i].Field != e.Field { continue }
        if existing[i].Payload is ShadowTransitionValues sv && sameBoxShadows(sv.Target, entryShadows(e))
          && Object.ReferenceEquals(existing[i].ThemeSim, themeDriver) { return }
        index = i
        break
      }
    }
    let values = ShadowTransitionValues(entryShadows(cur), entryShadows(e))
    queueTransition(n, index, Transition{
      Field: e.Field, Payload: values,
      Easing: n.TransitionEasing,
      Elapsed: themeDriver != nil ? 0.0 : -n.TransitionDelayMs / 1000.0,
      Duration: themeDriver != nil ? 0.0 : n.TransitionMs / 1000.0,
      ThemeSim: themeDriver,
    })
    if e.Field == StyleField.TextShadows {
      Array.Copy(values.From, values.Working, values.From.Length)
      n.TextShadows = values.Working
      propagateInherited(n, e.Field)
    }
  }

  private func queueTransition(n Node, index int32, next Transition) {
    n.Transitions ??= List[Transition]()
    let list = n.Transitions!!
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
    let reducedMotion = Owner?.Preferences.ReducedMotion == true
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
      var nodeEffects = ReconcileEffects.None
      var layoutChanged = false
      var shapingChanged = false
      for var ti = list.Count; ti > 0; ti-- {
        var tr = list[ti - 1]
        if isBorderCorner(tr.Field) && styleMaskHas(n.LocalMask, tr.Field)
          && !hasBorderCorner(n.BorderCornerMask, tr.Field) {
          list.RemoveAt(ti - 1)
          continue
        }
        var progress float64
        var done bool
        var clampOvershoot = false
        if let sim = tr.ThemeSim {
          sim.AdvanceForPass(advancePass, dt, reducedMotion)
          progress = sim.Progress
          done = sim.IsDone
          clampOvershoot = progress < 0.0 || progress > 1.0
        } else {
          let scale = Motion.TimeScale
          tr.Elapsed = (reducedMotion || scale <= 0.0) ? Math.Max(tr.Duration, 1.0) : tr.Elapsed + dt * scale
          if tr.Elapsed <= 0.0 {
            list[ti - 1] = tr
            continue
          }
          let t = tr.Duration <= 0.0 ? 1.0 : Math.Min(1.0, tr.Elapsed / tr.Duration)
          progress = ease(tr.Easing, t)
          done = t >= 1.0
        }
        let clampedProgress = clampOvershoot ? Math.Clamp(progress, 0.0, 1.0) : progress
        let ft = float32(progress)
        let cft = float32(clampedProgress)
        if tr.Payload is LengthTransitionValues lv {
          let from = lv.From
          let to = lv.To
          let interpolated = Length{
            Unit: to.Unit,
            Value: from.Value + (to.Value - from.Value) * ft,
          }
          if LengthDeclarations.Set(n, packLengthEntry(tr.Field, interpolated), this) {
            recordResolvedChange(tr.Field)
            pendingEffects = pendingEffects | ReconcileEffects.Layout
          }
        } else if tr.Payload is ShadowTransitionValues sv {
          lerpBoxShadows(sv.From, sv.To, sv.Working, cft)
          let next []?BoxShadow = if done { sv.Target } else { sv.Working }
          if tr.Field == StyleField.BoxShadows { n.BoxShadows = next } else { n.TextShadows = next }
          n.BumpScenePaintVersion()
          recordResolvedChange(tr.Field)
        } else if tr.Payload is GradientTransitionValues gv {
          gv.Sample(clampedProgress)
          let next = done ? gv.To : gv.Work
          if tr.Field == StyleField.ShapeFillGradient { n.ShapeFillGradient = next } else { n.BackgroundGradient = next }
          n.BumpScenePaintVersion()
          recordResolvedChange(tr.Field)
        } else if tr.Payload is DashTransitionValues dv {
          dv.Sample(clampedProgress)
          n.BumpScenePaintVersion()
          recordResolvedChange(tr.Field)
        } else {
          let entry = interpolatedTransitionEntry(tr, progress, clampOvershoot, done)
          if styleFieldApplies(n, entry.Field) && applyFieldValue(n, entry, PaintResourceInvalidated, Owner) {
            let info = StyleFields.Info(entry.Field)
            nodeEffects = ReconcileEffects(int32(nodeEffects) | int32(info.Effects))
            if (info.Effects & ReconcileEffects.Layout) != ReconcileEffects.None { layoutChanged = true }
            if (int32(info.Flags) & int32(StyleFieldFlags.Shaping)) != 0 { shapingChanged = true }
            if entry.Field == StyleField.Scrim && n.IsPortal { syncPortalScrimEffect(n) }
          }
        }
        if inheritable(tr.Field) { propagateInherited(n, tr.Field) }
        if done { list.RemoveAt(ti - 1) } else { list[ti - 1] = tr }
      }
      finishDirectList(n, nodeEffects, layoutChanged, shapingChanged)
      if list.Count == 0 {
        n.TransitionQueued = false
        Animating.RemoveAt(ni - 1)
      }
    }
  }

  private func interpolatedTransitionEntry(tr Transition, progress float64,
    clampOvershoot bool = false, done bool = false) StyleEntry {
    if tr.Payload is Float64TransitionValues values {
      let raw = if done { values.To } else { values.From + (values.To - values.From) * progress }
      let value = clampOvershoot ? clampOvershootFloat64(tr.Field, raw) : raw
      return float64StyleEntry(tr.Field, value)
    }
    let t = float32(progress)
    if fieldKind(tr.Field) != FieldKind.KColor {
      let a = tr.FromA + (tr.ToA - tr.FromA) * t
      let clampedA = clampOvershoot ? clampOvershootField(tr.Field, a) : a
      return StyleEntry{
        Field: tr.Field,
        A: clampedA, B: tr.FromB + (tr.ToB - tr.FromB) * t,
        C: tr.FromC + (tr.ToC - tr.FromC) * t, D: tr.FromD + (tr.ToD - tr.FromD) * t,
      }
    }
    let fromWeight = tr.FromD * (1.0F - t)
    let toWeight = tr.ToD * t
    let rawAlpha = fromWeight + toWeight
    let alpha = clampOvershoot ? Math.Clamp(rawAlpha, 0.0F, 1.0F) : rawAlpha
    if alpha <= 0.0F {
      let r = tr.FromA + (tr.ToA - tr.FromA) * t
      let g = tr.FromB + (tr.ToB - tr.FromB) * t
      let b = tr.FromC + (tr.ToC - tr.FromC) * t
      return StyleEntry{
        Field: tr.Field,
        A: clampOvershoot ? Math.Clamp(r, 0.0F, 1.0F) : r,
        B: clampOvershoot ? Math.Clamp(g, 0.0F, 1.0F) : g,
        C: clampOvershoot ? Math.Clamp(b, 0.0F, 1.0F) : b,
        D: 0.0F,
      }
    }
    let r = (tr.FromA * fromWeight + tr.ToA * toWeight) / alpha
    let g = (tr.FromB * fromWeight + tr.ToB * toWeight) / alpha
    let b = (tr.FromC * fromWeight + tr.ToC * toWeight) / alpha
    return StyleEntry{
      Field: tr.Field,
      A: clampOvershoot ? Math.Clamp(r, 0.0F, 1.0F) : r,
      B: clampOvershoot ? Math.Clamp(g, 0.0F, 1.0F) : g,
      C: clampOvershoot ? Math.Clamp(b, 0.0F, 1.0F) : b,
      D: alpha,
    }
  }

  internal func propagateInherited(parent Node, f StyleField, prepareStroke bool = false) {
    let source = readField(parent, f)
    for i in 0 ... parent.Children.Count {
      propagateInheritedChild(parent, parent.Children[i], f, source, prepareStroke)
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
    if f == StyleField.Shader { ShaderEffectInvalidated } else { PaintResourceInvalidated }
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
private func entryPackedInt(e StyleEntry) int32 -> (int32(e.A) << 16) | int32(e.B)

private func setNodeLenVal(ref dst NodeLength, v NodeLength) bool {
  if sameNodeLength(dst, v) { return false }
  dst = v
  return true
}

private func setNodeLen(ref dst NodeLength, e StyleEntry) bool -> setNodeLenVal(ref dst, entryNodeLen(e))

private func setColorVal(ref dst Color, v Color) bool {
  if sameColorValue(dst, v) { return false }
  dst = v
  return true
}

private func setNodeColor(ref dst Color, e StyleEntry) bool -> setColorVal(ref dst, entryColorVal(e))

private func setFloat(ref dst float32, v float32) bool {
  if dst == v { return false }
  dst = v
  return true
}

private func setInt(ref dst int32, v int32) bool {
  if dst == v { return false }
  dst = v
  return true
}

private func setStr(ref dst string, v string) bool {
  if dst == v { return false }
  dst = v
  return true
}

private func setGradient(ref dst Gradient?, e StyleEntry) bool {
  let v = entryGradient(e)
  if sameGradient(dst, v) { return false }
  dst = v
  return true
}

private func applyInheritedFontSize(n Node, value NodeLength) bool {
  if !setNodeLenVal(ref n.FontSize, value) { return false }
  n.SubtreeCullable = false
  return true
}

private func applyBorderRadius(n Node, e StyleEntry) bool {
  let radius = entryNodeLen(e)
  var changed = setNodeLenVal(ref n.BorderRadius, radius)
  let cm = n.BorderCornerMask
  if (cm & uint8(1)) == uint8(0) && setNodeLenVal(ref n.BorderTopLeftRadius, radius) { changed = true }
  if (cm & uint8(2)) == uint8(0) && setNodeLenVal(ref n.BorderTopRightRadius, radius) { changed = true }
  if (cm & uint8(4)) == uint8(0) && setNodeLenVal(ref n.BorderBottomLeftRadius, radius) { changed = true }
  if (cm & uint8(8)) == uint8(0) && setNodeLenVal(ref n.BorderBottomRightRadius, radius) { changed = true }
  if changed { n.SubtreeCullable = false }
  return changed
}

private func applyCornerRadius(n Node, ref field NodeLength, e StyleEntry) bool {
  if !setNodeLen(ref field, e) { return false }
  n.SubtreeCullable = false
  return true
}

private func applySubtreeFloat(n Node, ref field float32, value float32) bool {
  if !setFloat(ref field, value) { return false }
  n.SubtreeCullable = false
  return true
}

private func applySubtreeNodeLen(n Node, ref field NodeLength, e StyleEntry) bool {
  if !setNodeLen(ref field, e) { return false }
  n.SubtreeCullable = false
  return true
}

private func applyBlendMode(n Node, e StyleEntry) bool {
  if !n.SetStyleField(10, 15, int32(e.A)) { return false }
  n.SubtreeCullable = false
  return true
}

private func applyDisplay(n Node, e StyleEntry) bool {
  if !n.SetNodeBit(1, Display(int32(e.A)) == Display.None) { return false }
  n.SubtreeCullable = false
  return true
}

private func applyDashOffset(n Node, e StyleEntry) bool {
  let v = entryFloat64(e)
  if (n.Dashes?.Offset ?? 0.0) == v { return false }
  if let dashes = n.Dashes {
    if dashes.TransitionOwned { dashes.SetOffset(v) } else { n.Dashes = DashPattern(dashes, v) }
  } else {
    n.Dashes = DashPattern([]float64{}, v){ .TransitionOwned: true }
  }
  return true
}

private func applyOverflow(n Node, shift int32, e StyleEntry) bool {
  if !n.SetLayoutField(shift, 3u, int32(e.A)) { return false }
  n.SubtreeCullable = false
  ScrollTopology.Invalidate(n)
  return true
}

private func applyScrollbar(n Node, horizontal bool, e StyleEntry) bool {
  let v = entryScrollbar(e)
  if horizontal {
    if sameScrollbar(n.ScrollbarX, v) { return false }
    n.ScrollbarX = v
  } else {
    if sameScrollbar(n.ScrollbarY, v) { return false }
    n.ScrollbarY = v
  }
  ScrollState.ResetActivity(n)
  return true
}

private func applyTransformField(n Node, e StyleEntry) bool {
  switch e.Field {
    case StyleField.TransformTranslateX { return applyTransformLen(n, true, false, e) }
    case StyleField.TransformTranslateY { return applyTransformLen(n, false, false, e) }
    case StyleField.TransformOriginX { return applyTransformLen(n, true, true, e) }
    case StyleField.TransformOriginY { return applyTransformLen(n, false, true, e) }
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
    default { return false }
  }
}

private func applyTransformLen(n Node, xAxis bool, origin bool, e StyleEntry) bool {
  let v = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
  let cur = if origin {
    xAxis ? Transforming.OriginX(n) : Transforming.OriginY(n)
  } else {
    xAxis ? Transforming.TranslateX(n) : Transforming.TranslateY(n)
  }
  if cur.Unit == v.Unit && cur.Value == v.Value { return false }
  if origin {
    if xAxis { Transforming.SetOriginX(n, v) } else { Transforming.SetOriginY(n, v) }
  } else {
    if xAxis { Transforming.SetTranslateX(n, v) } else { Transforming.SetTranslateY(n, v) }
  }
  return true
}

private func applyRareField(n Node, e StyleEntry, invalidated Action?, owner Window?) bool {
  switch e.Field {
    case StyleField.BackgroundImageSource {
      let v = entryImageSource(e)
      if BackgroundImageLayouts.Source(n) == v { return false }
      BackgroundImageLayouts.SetSource(n, v, invalidated, owner)
      return true
    }
    case StyleField.Shader {
      let v = entryShader(e)
      if n.Shader == v { return false }
      ShaderEffectStyles.Set(n, v, invalidated)
      n.SubtreeCullable = false
      return true
    }
    case StyleField.ClipPath {
      let v = entryPath(e)
      if samePath(ClipPaths.Path(n), v) { return false }
      ClipPaths.SetPath(n, v)
      return true
    }
    case StyleField.ClipPathFit {
      let v = ContentFit(int32(e.A))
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
      let isCurrent = e.A != 0.0F
      let alpha = isCurrent ? e.B : 1.0F
      if sameGradient(n.ShapeFillGradient, v) && n.ShapeFillIsCurrentColor == isCurrent
        && n.ShapeFillCurrentColorAlpha == alpha { return false }
      n.ShapeFillGradient = v
      n.ShapeFillIsCurrentColor = isCurrent
      n.ShapeFillCurrentColorAlpha = alpha
      return true
    }
    case StyleField.OutlineWidth {
      if n.OutlineWidth.Value == e.A { return false }
      n.OutlineWidth = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      return true
    }
    case StyleField.OutlineColor {
      let v = entryColorVal(e)
      if sameColorValue(n.OutlineColor, v) { return false }
      n.OutlineColor = v
      return true
    }
    case StyleField.OutlineOffset {
      if n.OutlineOffset.Value == e.A { return false }
      n.OutlineOffset = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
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
      if n.TextStrokeWidth.Value == e.A { return false }
      n.TextStrokeWidth = Length{ Unit: LengthUnit(int32(e.B)), Value: e.A }
      return true
    }
    case StyleField.TextStrokeColor {
      let v = entryColorVal(e)
      if sameColorValue(n.TextStrokeColor, v) { return false }
      n.TextStrokeColor = v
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
    case StyleField.DashOffset { return applyDashOffset(n, e) }
    case StyleField.DashIntervals {
      let v = entryDashes(e)
      if sameDashIntervals(n.Dashes, v) { return false }
      if let target = v && nodeHasDashOffsetBinding(n) {
        let offset = n.Dashes?.Offset ?? 0.0
        n.Dashes = DashPattern(target, offset){ .TransitionOwned: true }
      } else {
        n.Dashes = v
      }
      return true
    }
    case StyleField.SelectionColor {
      let v = entryColorVal(e)
      if sameColorValue(n.SelectionColor, v) { return false }
      n.SelectionColor = v
      return true
    }
    case StyleField.CaretColor {
      let v Color? = e.A < 0.0F ? nil : entryColorVal(e)
      if sameNullableColor(n.CaretColor, v) { return false }
      n.CaretColor = v
      return true
    }
    case StyleField.OverflowFadeLeft, StyleField.OverflowFadeTop,
      StyleField.OverflowFadeRight, StyleField.OverflowFadeBottom {
        return OverflowFading.SetEdge(n, e.Field, e)
      }
    case StyleField.PlaceholderColor {
      let v Color? = e.A < 0.0F ? nil : entryColorVal(e)
      if sameNullableColor(n.PlaceholderColor, v) { return false }
      n.PlaceholderColor = v
      return true
    }
    case StyleField.LineNumberColor {
      let v = entryColorVal(e)
      if sameColorValue(n.EditorLineNumberColor, v) { return false }
      n.EditorLineNumberColor = v
      return true
    }
    case StyleField.CurrentLineColor {
      let v = entryColorVal(e)
      if sameColorValue(n.EditorCurrentLineColor, v) { return false }
      n.EditorCurrentLineColor = v
      return true
    }
    case StyleField.Scrim {
      let v Color? = e.A < 0.0F ? nil : entryColorVal(e)
      if sameNullableColor(n.PortalScrimColor, v) { return false }
      n.PortalScrimColor = v
      return true
    }
    case StyleField.ShapeFit {
      let v = ContentFit(int32(e.A))
      if n.ShapeFit == v { return false }
      n.ShapeFit = v
      return true
    }
    case StyleField.ShapeFillRule {
      let v = FillRule(int32(e.A))
      if n.ShapeFillRule == v { return false }
      n.ShapeFillRule = v
      return true
    }
    case StyleField.ShapeUseCurrentColor {
      let v = int32(e.A) != 0
      if n.ShapeFillIsCurrentColor == v { return false }
      n.ShapeFillIsCurrentColor = v
      return true
    }
    case StyleField.ShapeStrokeMeta {
      let bits = int32(e.A)
      if (bits & 64) != 0 && n.Kind == NodeKind.Shape {
        throw NotSupportedException("Gradient Shape strokes are not supported")
      }
      let cap = StrokeCap(bits & 3)
      let join = StrokeJoin((bits >> 2) & 3)
      let effect = VectorEffect((bits >> 4) & 1)
      let useCurrent = (bits & 32) != 0
      let alpha = useCurrent ? e.B : 1.0F
      if n.ShapeStrokeCap == cap && n.ShapeStrokeJoin == join && n.ShapeVectorEffect == effect
        && n.ShapeStrokeUseCurrentColor == useCurrent && n.ShapeStrokeCurrentColorAlpha == alpha { return false }
      n.ShapeStrokeCap = cap
      n.ShapeStrokeJoin = join
      n.ShapeVectorEffect = effect
      n.ShapeStrokeUseCurrentColor = useCurrent
      n.ShapeStrokeCurrentColorAlpha = alpha
      return true
    }
    case StyleField.ImageFit {
      let v = ContentFit(int32(e.A))
      if n.ImageFit == v { return false }
      n.ImageFit = v
      return true
    }
    case StyleField.ZIndex {
      let v = entryPackedInt(e)
      if n.ZIndex == v { return false }
      n.ZIndex = v
      if n.IsPortal {
        if let scrim = Portals.State(n)?.Scrim { scrim.ZIndex = v }
      }
      if let p = n.Parent { p.SubtreeCullable = false }
      return true
    }
    default { throw NotSupportedException("applyFieldValue: unhandled StyleField") }
  }
}

// Single canonical field writer shared by fast-path list apply, transitions, paint slots, and debug overrides.
// Returns true iff the stored node state actually changed.
internal func applyFieldValue(n Node, e StyleEntry, invalidated Action?, owner Window?) bool -> switch e.Field {
  case StyleField.Direction: n.SetNodeField(10, 3, int32(e.A))
  case StyleField.Width: setNodeLen(ref n.Width, e)
  case StyleField.Height: setNodeLen(ref n.Height, e)
  case StyleField.MinWidth: setNodeLen(ref n.MinWidth, e)
  case StyleField.MinHeight: setNodeLen(ref n.MinHeight, e)
  case StyleField.MaxWidth: setNodeLen(ref n.MaxWidth, e)
  case StyleField.MaxHeight: setNodeLen(ref n.MaxHeight, e)
  case StyleField.AspectRatio: setFloat(ref n.AspectRatio, e.A)
  case StyleField.PaddingLeft: setNodeLen(ref n.PaddingLeft, e)
  case StyleField.PaddingTop: setNodeLen(ref n.PaddingTop, e)
  case StyleField.PaddingRight: setNodeLen(ref n.PaddingRight, e)
  case StyleField.PaddingBottom: setNodeLen(ref n.PaddingBottom, e)
  case StyleField.MarginLeft: setNodeLen(ref n.MarginLeft, e)
  case StyleField.MarginTop: setNodeLen(ref n.MarginTop, e)
  case StyleField.MarginRight: setNodeLen(ref n.MarginRight, e)
  case StyleField.MarginBottom: setNodeLen(ref n.MarginBottom, e)
  case StyleField.Gap: setNodeLen(ref n.Gap, e)
  case StyleField.RowGap: setNodeLen(ref n.RowGap, e)
  case StyleField.ColumnGap: setNodeLen(ref n.ColumnGap, e)
  case StyleField.FlexDirection: n.SetLayoutField(0, 3u, int32(e.A))
  case StyleField.FlexWrap: n.SetLayoutField(2, 3u, int32(e.A))
  case StyleField.JustifyContent: n.SetLayoutField(4, 7u, int32(e.A))
  case StyleField.AlignItems: n.SetLayoutField(7, 7u, int32(e.A))
  case StyleField.AlignSelf: n.SetLayoutField(10, 7u, int32(e.A))
  case StyleField.AlignContent: n.SetLayoutField(13, 7u, int32(e.A))
  case StyleField.FlexGrow: setFloat(ref n.FlexGrow, e.A)
  case StyleField.FlexShrink: setFloat(ref n.FlexShrink, e.A)
  case StyleField.FlexBasis: setNodeLen(ref n.FlexBasis, e)
  case StyleField.Position: n.SetLayoutField(16, 3u, int32(e.A))
  case StyleField.Left: setNodeLen(ref n.Left, e)
  case StyleField.Top: setNodeLen(ref n.Top, e)
  case StyleField.Right: setNodeLen(ref n.Right, e)
  case StyleField.Bottom: setNodeLen(ref n.Bottom, e)
  case StyleField.Display: applyDisplay(n, e)
  case StyleField.Visibility: n.SetNodeBit(2, Visibility(int32(e.A)) == Visibility.Hidden)
  case StyleField.Reserved95, StyleField.Reserved96: false
  case StyleField.ScrollbarX: applyScrollbar(n, true, e)
  case StyleField.ScrollbarY: applyScrollbar(n, false, e)
  case StyleField.BorderStyle: n.SetStyleField(8, 3, int32(e.A))
  case StyleField.BlendMode: applyBlendMode(n, e)
  case StyleField.OverflowX: applyOverflow(n, 18, e)
  case StyleField.OverflowY: applyOverflow(n, 20, e)
  case StyleField.BackgroundColor: setNodeColor(ref n.BackgroundColor, e)
  case StyleField.BackgroundGradient: setGradient(ref n.BackgroundGradient, e)
  case StyleField.BackgroundImageFit: n.SetNodeField(29, 3, int32(e.A))
  case StyleField.BorderRadius: applyBorderRadius(n, e)
  case StyleField.BorderTopLeftRadius: applyCornerRadius(n, ref n.BorderTopLeftRadius, e)
  case StyleField.BorderTopRightRadius: applyCornerRadius(n, ref n.BorderTopRightRadius, e)
  case StyleField.BorderBottomLeftRadius: applyCornerRadius(n, ref n.BorderBottomLeftRadius, e)
  case StyleField.BorderBottomRightRadius: applyCornerRadius(n, ref n.BorderBottomRightRadius, e)
  case StyleField.BorderLeftWidth: setNodeLen(ref n.BorderLeftWidth, e)
  case StyleField.BorderTopWidth: setNodeLen(ref n.BorderTopWidth, e)
  case StyleField.BorderRightWidth: setNodeLen(ref n.BorderRightWidth, e)
  case StyleField.BorderBottomWidth: setNodeLen(ref n.BorderBottomWidth, e)
  case StyleField.BorderLeftColor: setNodeColor(ref n.BorderLeftColor, e)
  case StyleField.BorderTopColor: setNodeColor(ref n.BorderTopColor, e)
  case StyleField.BorderRightColor: setNodeColor(ref n.BorderRightColor, e)
  case StyleField.BorderBottomColor: setNodeColor(ref n.BorderBottomColor, e)
  case StyleField.Opacity: setFloat(ref n.Opacity, e.A)
  case StyleField.BackdropBlur: applySubtreeFloat(n, ref n.BackdropBlur, e.A)
  case StyleField.FontSize: applySubtreeNodeLen(n, ref n.FontSize, e)
  case StyleField.Color: setNodeColor(ref n.Color, e)
  case StyleField.FontFamily: setStr(ref n.FontFamily, entryText(e) ?? "")
  case StyleField.Language: setStr(ref n.Language, entryText(e) ?? "")
  case StyleField.FontWeight: setFloat(ref n.fontWeight, e.A)
  case StyleField.FontStyle: n.SetStyleField(4, 1, int32(e.A))
  case StyleField.LetterSpacing: setNodeLen(ref n.LetterSpacing, e)
  case StyleField.LineHeight: setFloat(ref n.lineHeight, e.A)
  case StyleField.TextAlign: n.SetStyleField(5, 7, int32(e.A))
  case StyleField.TextDecoration: n.SetNodeField(2, 3, int32(e.A))
  case StyleField.TextWrap: n.SetNodeBit(1 << 21, TextWrap(int32(e.A)) == TextWrap.NoWrap)
  case StyleField.TextTrimming: n.SetTextTrimming(TextTrimming(int32(e.A)))
  case StyleField.TextMaxLines: setInt(ref n.TextMaxLines, entryPackedInt(e))
  case StyleField.TextTransform: n.SetNodeField(6, 3, int32(e.A))
  case StyleField.Cursor: n.SetNodeField(16, 31, int32(e.A))
  case StyleField.TransformTranslateX, StyleField.TransformTranslateY,
    StyleField.TransformRotate, StyleField.TransformScale,
    StyleField.TransformScaleX, StyleField.TransformScaleY,
    StyleField.TransformSkewX, StyleField.TransformSkewY,
    StyleField.TransformOriginX, StyleField.TransformOriginY: applyTransformField(n, e)
  case _: applyRareField(n, e, invalidated, owner)
}

private func packNodeLength(f StyleField, v NodeLength) StyleEntry -> StyleEntry{ Field: f, A: v.Value, B: float32(int32(v.Unit)) }
private func packColor(f StyleField, v Color) StyleEntry -> StyleEntry{ Field: f, A: v.R01, B: v.G01, C: v.B01, D: v.A01 }

private func nodeHasDashOffsetBinding(n Node) bool {
  guard let bindings = n.PaintBindings else { return false }
  for i in 0 ... bindings.Count {
    if bindings[i].Field == StyleField.DashOffset { return true }
  }
  return false
}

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
  case StyleField.Reserved95, StyleField.Reserved96: StyleEntry{ Field: f }
  case StyleField.ScrollbarX: StyleEntry{ Field: f, Payload: n.ScrollbarX }
  case StyleField.ScrollbarY: StyleEntry{ Field: f, Payload: n.ScrollbarY }
  case StyleField.BorderStyle: StyleEntry{ Field: f, A: float32(int32(n.BorderStyle)) }
  case StyleField.BlendMode: StyleEntry{ Field: f, A: float32(int32(n.BlendMode)) }
  case StyleField.OverflowX: StyleEntry{ Field: f, A: float32(int32(n.OverflowX)) }
  case StyleField.OverflowY: StyleEntry{ Field: f, A: float32(int32(n.OverflowY)) }
  case StyleField.BackgroundColor: packColor(f, n.BackgroundColor)
  case StyleField.BackgroundGradient: StyleEntry{ Field: f, Payload: n.BackgroundGradient }
  case StyleField.BackgroundImageSource: StyleEntry{ Field: f, Payload: BackgroundImageLayouts.Source(n) }
  case StyleField.Shader: StyleEntry{ Field: f, Payload: n.Shader }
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
  case StyleField.ShapeFillGradient: StyleEntry{ Field: f, A: n.ShapeFillIsCurrentColor ? 1.0F : 0.0F, B: n.ShapeFillIsCurrentColor ? n.ShapeFillCurrentColorAlpha : 0.0F, Payload: n.ShapeFillGradient }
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
  case StyleField.CaretColor: if let c = n.CaretColor { packColor(f, c) } else { StyleEntry{ Field: f, A: -1.0F } }
  case StyleField.PlaceholderColor: if let c = n.PlaceholderColor { packColor(f, c) } else { StyleEntry{ Field: f, A: -1.0F } }
  case StyleField.LineNumberColor: packColor(f, n.EditorLineNumberColor)
  case StyleField.CurrentLineColor: packColor(f, n.EditorCurrentLineColor)
  case StyleField.Scrim: if let c = n.PortalScrimColor { packColor(f, c) } else { StyleEntry{ Field: f, A: -1.0F } }
  case StyleField.ShapeFit: StyleEntry{ Field: f, A: float32(int32(n.ShapeFit)) }
  case StyleField.ShapeFillRule: StyleEntry{ Field: f, A: float32(int32(n.ShapeFillRule)) }
  case StyleField.ShapeUseCurrentColor: StyleEntry{ Field: f, A: n.ShapeFillIsCurrentColor ? 1.0F : 0.0F }
  case StyleField.ShapeStrokeMeta: StyleEntry{
    Field: f,
    A: float32(int32(n.ShapeStrokeCap) | (int32(n.ShapeStrokeJoin) << 2)
      | (int32(n.ShapeVectorEffect) << 4) | (n.ShapeStrokeUseCurrentColor ? 32 : 0)),
    B: n.ShapeStrokeUseCurrentColor ? n.ShapeStrokeCurrentColorAlpha : 1.0F,
    C: 1.0F,
  }
  case StyleField.ImageFit: StyleEntry{ Field: f, A: float32(int32(n.ImageFit)) }
  case StyleField.OverflowFadeLeft, StyleField.OverflowFadeTop,
    StyleField.OverflowFadeRight, StyleField.OverflowFadeBottom:
    packNodeLength(f, OverflowFading.GetEdge(n, f))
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

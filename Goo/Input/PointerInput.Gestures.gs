package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.ExceptionServices

internal class InputSubDrag(src Node, data DragData, ptrId int64, dev PointerDevice, isPtr bool) {
  internal let SourceM NodeMount = NodeMount(src)
  internal let Data DragData = data
  internal let PointerId int64 = ptrId
  internal let Device PointerDevice = dev
  internal let IsPointer bool = isPtr
  internal var Source DragSource?
  internal var Owner Cell?
  internal var ReqM NodeMount
  internal var TargetM NodeMount
  internal var Pos Vector2
  internal var Modifiers KeyModifiers
  internal var TargetPos Point
  internal var Effect DragEffect
  internal var Terminating bool
  internal var Negotiating bool
  internal var EndDelivered bool
  internal var NativeActive bool
  internal var NativeCompletion NativeTransferResult?
}

internal class InputSubTouchPt(id int64, x float32, y float32) {
  internal let Id int64 = id
  internal var Pos Vector2 = Vector2(x, y)
  internal var Down bool = true
}

internal class InputSubCand(owner NodeMount, binding GestureBinding, index int32) {
  internal let OwnerM NodeMount = owner
  internal let Binding GestureBinding = binding
  internal let Session GestureSession = binding.Values[index].CreateSession()
  internal prop Recognizer GestureRecognizer { get -> Binding.Values[index] }
  internal let Input GestureInput = GestureInput()
  internal let Contacts List[int64] = List[int64]()
  internal var Decision GestureDecision
  internal var Accepted bool
  internal var Terminal bool
}

internal class InputSubGroup {
  internal let Contacts List[InputSubTouchPt] = List[InputSubTouchPt]()
  internal let Candidates List[InputSubCand] = List[InputSubCand]()
  internal var Winner InputSubCand?
  internal var Claimed bool
  internal var DeferredM NodeMount
  internal var Source GestureSource
  internal var WindowAnchor Point
  internal var Scale float64 = 1.0
  internal var MotionFrame int64
}

internal partial class PointerInput {
  private var gestureGroups List[InputSubGroup]?
  private var completingTouchTap bool
  private var recognizerTime float64
  private var nativePinch InputSubGroup?

  private func rememberDragCandidate() {
    dragCandM = NodeMount{}
    if dragSession != nil || !isSemanticPrimary() || current.EntryM.Current != nil
      || current.EdM.Current != nil || current.ScrollDrag != nil || current.Cap.Target.Current != nil { return }
    for i in current.PressChain.Count ... 0 {
      if let n = current.PressChain[i - 1].Current && DragDropMetadata.Source(n) != nil {
        dragCandM = NodeMount(n)
        dragPtrId = current.Id
        dragPtrDev = current.Device
        return
      }
    }
  }

  private func dragPtrMatches() bool -> current.Id == dragPtrId && current.Device == dragPtrDev

  private func dragThresholdMet(x float32, y float32) bool {
    let d = float64(current.Device == PointerDevice.Touch ? 4.0F : DragStartDistance)
    return inputSubDistSq(float64(x) - current.LastPress.X, float64(y) - current.LastPress.Y) >= d * d
  }

  private func dragSrcValid(root Node, src Node?) bool ->
    src != nil && containsPath(root, src) && canReceiveInput(src) && DragDropMetadata.Source(src) != nil

  private func activeDragMatches() bool ->
    dragSession != nil && !dragSession!!.Terminating && !dragSession!!.NativeActive
      && dragSession!!.IsPointer && dragSession!!.PointerId == current.Id && dragSession!!.Device == current.Device

  private func currentOwnsDragState() bool ->
    activeDragMatches() || (dragCandM.Current != nil && dragPtrMatches())

  private func runDragUpdate(root Node, x float32, y float32, mods KeyModifiers, promote bool) {
    try {
      updateDragTarget(root, x, y, mods, true)
      if promote { promoteNativeDrag(root, x, y) }
    } catch (e Exception) { terminateDrag(root, DragEndKind.Canceled, DragEffect.None, true, e) }
  }

  private func startDragIfReady(root Node?, x float32, y float32, mods KeyModifiers) bool {
    guard let src = dragCandM.Current && dragPtrMatches() && dragThresholdMet(x, y) else { return false }
    dragCandM = NodeMount{}
    return beginDrag(root, src, x, y, mods, true)
  }

  private func beginDrag(root Node?, src Node, x float32, y float32, mods KeyModifiers, isPtr bool) bool {
    guard let tree = root, let desc = DragDropMetadata.Source(src) && dragSession == nil && !creatingDrag
      && dragSrcValid(tree, src) && inputSubLocalPt(src, x, y, out var localPos) else { return false }
    let (srcM, gen, owner) = (NodeMount(src), dragGen, CellOwnership.Within(tree, src))
    var data DragData?
    creatingDrag = true
    try {
      let start = DragStartEvent{ IsPointer: isPtr, PointerId: isPtr ? current.Id : 0,
        Device: isPtr ? current.Device : PointerDevice.Mouse, Modifiers: mods,
        Position: localPos, WindowPosition: inputSubPt(x, y) }
      data = CallbackDispatch.Ask(CallbackDispatch.ResolveOwner(desc.Create, owner), start, desc.Create)
    } catch (e Exception) {
      if isPtr { current.ClkM = NodeMount{} }
      ExceptionDispatchInfo.Capture(e).Throw()
    } finally { creatingDrag = false }
    guard let payload = data && dragGen == gen && srcM.Current != nil && dragSrcValid(tree, src) else {
      return false
    }
    let s = InputSubDrag(src, payload, isPtr ? current.Id : 0, isPtr ? current.Device : PointerDevice.Mouse, isPtr)
    dragSession = s
    s.Source = desc
    s.Owner = owner
    s.Pos = Vector2(x, y)
    s.Modifiers = mods
    if isPtr {
      dragPtrId = current.Id
      dragPtrDev = current.Device
      current.ClkM = NodeMount{}
      current.ClearDragSel()
      current.Cap.Target = NodeMount(src)
      current.CaptureButton = PointerButton.Primary
      if !rebuildRoute(tree, current.Cap) { return abortDrag(tree, false) }
    }
    runDragUpdate(tree, x, y, mods, true)
    return dragSession == s
  }

  private func promoteNativeDrag(root Node, x float32, y float32) {
    guard let s = dragSession, let host = dragHost, let data = s.Data.Transfer else { return }
    if s.NativeActive || !s.IsPointer || s.Device != PointerDevice.Mouse
      || (x >= 0.0F && y >= 0.0F && x < float32(host.LogicalWidth) / UiScale
        && y < float32(host.LogicalHeight) / UiScale) { return }
    s.NativeActive = true
    let rootM = NodeMount(root)
    let started = (host as NativeDragHost?)?.BeginNativeDrag(data, s.Data.AllowedEffects, res -> {
      if dragSession != s || !s.NativeActive { return }
      s.NativeCompletion = res
      withContact(mouse, () -> terminateDrag(rootM.Current,
        res.Status == DataTransferStatus.Success ? DragEndKind.Dropped : DragEndKind.Canceled,
        res.Effect, false, nil))
    }) ?? NativeTransferResult(DataTransferStatus.Unsupported, error: "This host does not support native drags")
    if started.Status != DataTransferStatus.Success {
      s.NativeActive = false
      s.NativeCompletion = started
      let _ = abortDrag(root, false)
      return
    }
    clearCapture()
    current.ClkM = NodeMount{}
  }

  private func ensureDrag(root Node, s InputSubDrag) bool ->
    dragSession == s && !s.Terminating && (dragSrcValid(root, s.SourceM.Current) || abortDrag(root, true))

  private func notifyDragTarget(root Node, s InputSubDrag, target Node, kind DragEventKind,
    x float32, y float32, mods KeyModifiers, eff DragEffect) bool {
    let termLeave = kind == DragEventKind.Leave && s.Terminating
    if dragSession != s || (s.Terminating && !termLeave) || !DragTargetRouting.Available(root, target) {
      return false
    }
    guard let desc = DragDropMetadata.Target(target),
      let ev = DragTargetRouting.CreateEvent(s.Data, target, kind, x, y, mods,
        s.Data.AllowedEffects, eff, s.PointerId, s.Device, s.IsPointer) else { return false }
    let tM = NodeMount(target)
    CallbackDispatch.Invoke(desc.Changed, ev, CellOwnership.Within(root, target))
    return tM.Current != nil && DragTargetRouting.Available(root, target)
      && (termLeave ? dragSession == s : ensureDrag(root, s))
  }

  private func deliverDrag(root Node, s InputSubDrag, target Node, kind DragEventKind,
    x float32, y float32, mods KeyModifiers) {
    if !notifyDragTarget(root, s, target, kind, x, y, mods, s.Effect) && dragSession == s && !s.Terminating {
      s.TargetM = NodeMount{}
      s.Effect = DragEffect.None
    }
  }

  private func updateDragTarget(root Node, x float32, y float32, mods KeyModifiers, notifyMove bool) {
    guard let s = dragSession && !s.Terminating && !s.Negotiating else { return }
    s.Negotiating = true
    try {
      let changed = x != s.Pos.X || y != s.Pos.Y || s.Modifiers != mods
      let (prevPos, prevEff) = (s.TargetPos, s.Effect)
      s.Pos = Vector2(x, y)
      s.Modifiers = mods
      if !ensureDrag(root, s) { return }
      let prev = s.TargetM.Current
      let path = dragHitPath ??= List[NodeMount]()
      path.Clear()
      if s.IsPointer { hitChainInto(root, x, y, path) }
      else {
        var t = s.ReqM.Current
        while let n = t {
          path.Add(NodeMount(n))
          if n.FocusScopeBoundary { break }
          t = n.Parent
        }
        path.Reverse()
      }
      var selected Node?
      try {
        selected = DragTargetRouting.Query(root, path, s.Data, x, y, mods, s.PointerId, s.Device, s.IsPointer,
          false, false, nil, () -> ensureDrag(root, s), out var nextEff, out var nextPos, out var aborted)
        if aborted { return }
        s.Effect = nextEff
        if selected != nil { s.TargetPos = nextPos }
      } finally { path.Clear() }
      if dragSession != s || s.Terminating { return }
      let move = notifyMove && (changed || prevPos != s.TargetPos || prevEff != s.Effect)
      DragTargetRouting.Transition(root, prev, selected, move, () -> dragSession == s && !s.Terminating,
        ref s.TargetM,
        old -> { let _ = notifyDragTarget(root, s, old, DragEventKind.Leave, x, y, mods, DragEffect.None) },
        (t, k) -> deliverDrag(root, s, t, k, x, y, mods))
    } finally { s.Negotiating = false }
  }

  private func dropDrag(root Node, x float32, y float32, mods KeyModifiers) bool {
    guard let s = dragSession else { return false }
    try {
      updateDragTarget(root, x, y, mods, false)
      if dragSession != s || s.Terminating { return false }
      guard let target = s.TargetM.Current else { return abortDrag(root, true) }
      let eff = s.Effect
      guard let desc = DragDropMetadata.Target(target),
        let ev = DragTargetRouting.CreateEvent(s.Data, target, DragEventKind.Drop, x, y, mods,
          s.Data.AllowedEffects, eff, s.PointerId, s.Device, s.IsPointer)
        && DragTargetRouting.Available(root, target) else { return abortDrag(root, false) }
      s.Terminating = true
      let err = inputSubTry(nil,
        () -> CallbackDispatch.Invoke(desc.Changed, ev, CellOwnership.Within(root, target)))
      terminateDrag(root, err == nil ? DragEndKind.Dropped : DragEndKind.Canceled,
        err == nil ? eff : DragEffect.None, false, err, true)
      return true
    } catch (e Exception) {
      if dragSession == s { terminateDrag(root, DragEndKind.Canceled, DragEffect.None, true, e) }
      ExceptionDispatchInfo.Capture(e).Throw()
      return false
    }
  }

  private func abortDrag(root Node?, notifyLeave bool, err Exception? = nil) bool {
    terminateDrag(root, DragEndKind.Canceled, DragEffect.None, notifyLeave, err)
    return false
  }

  private func terminateDrag(root Node?, kind DragEndKind, eff DragEffect, notifyLeave bool,
    original Exception?, alreadyTerminating bool = false) {
    guard let s = dragSession && (alreadyTerminating || !s.Terminating) else {
      inputSubThrow(original)
      return
    }
    s.Terminating = true
    var err = original
    try {
      if let tree = root, let t = s.TargetM.Current && notifyLeave {
        err = inputSubTry(err, () -> {
          let _ = notifyDragTarget(tree, s, t, DragEventKind.Leave, s.Pos.X, s.Pos.Y, s.Modifiers, DragEffect.None)
        })
      }
      if !s.EndDelivered {
        s.EndDelivered = true
        let live = s.SourceM.Current
        let source = live != nil ? DragDropMetadata.Source(live) : s.Source
        if let cb = source?.End {
          err = inputSubTry(err, () -> CallbackDispatch.Invoke(cb, DragEndEvent{ Kind: kind, Effect: eff,
            SourceRemovalRequired: eff == DragEffect.Move && (s.NativeCompletion?.SourceRemovalRequired ?? true) },
            s.Owner))
        }
      }
    } finally {
      s.TargetM = NodeMount{}
      s.Effect = DragEffect.None
      if dragSession == s { dragSession = nil }
      dragGen++
      if s.IsPointer {
        clearCapture()
        current.ClkM = NodeMount{}
      }
      dragCandM = NodeMount{}
    }
    inputSubThrow(err)
  }

  private func withDragContact(s InputSubDrag, fallback bool, action () -> void) bool {
    let target = !s.IsPointer ? current : findContact(s.PointerId, s.Device, false) ?? (fallback ? current : nil)
    guard let c = target else { return false }
    withContact(c, action)
    return true
  }

  internal func CancelDrag(root Node?) bool {
    let active = dragSession != nil
    dragCandM = NodeMount{}
    if !active { dragGen++ }
    guard let s = dragSession && !s.Terminating else { return false }
    if s.NativeActive {
      (dragHost as NativeDragHost?)?.CancelNativeDrag()
      if dragSession == s { let _ = abortDrag(root, false) }
      return true
    }
    let _ = withDragContact(s, true, () -> { let _ = abortDrag(root, true) })
    return active
  }

  internal func BeginDrag(root Node?, src Node, mods KeyModifiers) bool {
    if dragCandM.Current != nil || CurrentPointerButtons() != PointerButtons.None { return false }
    let pt = inputSubNodeCenter(src)
    return pt.Valid && beginDrag(root, src, pt.X, pt.Y, mods, false)
  }

  internal func UpdateDrag(root Node?, target Node?, mods KeyModifiers) bool {
    guard let tree = root, let s = dragSession && !s.IsPointer && !s.Terminating && !s.Negotiating else {
      return false
    }
    s.ReqM = NodeMount(target)
    var (x, y) = (s.Pos.X, s.Pos.Y)
    if let n = target {
      let pt = inputSubNodeCenter(n)
      if pt.Valid && containsPath(tree, n) && canReceiveInput(n) {
        x = pt.X
        y = pt.Y
      } else { s.ReqM = NodeMount{} }
    }
    try {
      updateDragTarget(tree, x, y, mods, true)
      return dragSession == s && !s.Terminating && s.TargetM.Current != nil
    } catch (e Exception) {
      if dragSession == s { terminateDrag(tree, DragEndKind.Canceled, DragEffect.None, true, e) }
      rethrow
    }
  }

  internal func DropDrag(root Node?) bool {
    guard let tree = root, let s = dragSession && !s.Terminating && !s.Negotiating else { return false }
    var ok = false
    let _ = withDragContact(s, false, () -> { ok = dropDrag(tree, s.Pos.X, s.Pos.Y, s.Modifiers) })
    return ok
  }

  internal func UpdateDragModifiers(root Node?, mods KeyModifiers) {
    guard let s = dragSession else { return }
    if !s.IsPointer {
      if let tree = root && s.Modifiers != mods { UpdateDrag(tree, s.ReqM.Current, mods) }
      return
    }
    let _ = withDragContact(s, false, () -> {
      guard let tree = root && current.LastModifiers != mods else { return }
      current.LastModifiers = mods
      runDragUpdate(tree, current.LastEvent.X, current.LastEvent.Y, mods, false)
    })
  }

  private func afterDragTreeUpdated(root Node) {
    if let s = dragSession && s.NativeActive {
      if !dragSrcValid(root, s.SourceM.Current) { CancelDrag(root) }
      return
    }
    if (dragSession?.IsPointer == false && current != mouse)
      || (!currentOwnsDragState() && dragSession?.IsPointer != false) { return }
    if let cand = dragCandM.Current && !dragSrcValid(root, cand) { dragCandM = NodeMount{} }
    guard let s = dragSession else { return }
    if !dragSrcValid(root, s.SourceM.Current) {
      let _ = abortDrag(root, true)
      return
    }
    if s.IsPointer { runDragUpdate(root, current.LastEvent.X, current.LastEvent.Y, current.LastModifiers, false) }
    else {
      try { UpdateDrag(root, s.ReqM.Current, s.Modifiers) }
      catch (e Exception) { terminateDrag(root, DragEndKind.Canceled, DragEffect.None, true, e) }
    }
  }

  // Gestures and native pinch
  private func gestureGroupFor(id int64) InputSubGroup? {
    if let groups = gestureGroups {
      for g in groups { for c in g.Contacts { if c.Id == id { return g } } }
    }
    return nil
  }

  private func hasPendingCandidate(g InputSubGroup) bool {
    for c in g.Candidates { if !c.Terminal { return true } }
    return false
  }

  private func hasPendingTouchGesture() bool ->
    current.Device == PointerDevice.Touch && !completingTouchTap && gestureGroupFor(current.Id) != nil

  private func groupMatchesHit(g InputSubGroup) bool {
    if g.Source != GestureSource.Touch { return false }
    if let o = g.Winner?.OwnerM.Current && g.Claimed && g.Contacts.Count > 0 && containsNode(hitChain, o) {
      return true
    }
    for c in g.Candidates {
      if let o = c.OwnerM.Current && !c.Terminal && containsNode(hitChain, o) { return true }
    }
    return false
  }

  private func beginGestures(root Node?, resolver Resolver, x float32, y float32) {
    guard let tree = root && current.Device == PointerDevice.Touch && current.Cap.Target.Current == nil
      && hitEnabledChain(tree, x, y, hitChain, out let off) else { return }
    var group InputSubGroup?
    if let groups = gestureGroups {
      for g in groups {
        if groupMatchesHit(g) {
          group = g
          break
        }
      }
    }
    if group == nil {
      if dragSession != nil { return }
      if let vals = contacts {
        for c in vals { if c != current && (c.Cap.Target.Current != nil || c.TouchPan?.Active == true) { return } }
      }
      group = createGestureGroup(root, resolver, off != nil)
      if let created = group { (gestureGroups ??= List[InputSubGroup]()).Add(created) }
    }
    guard let active = group else { return }
    active.Contacts.Add(InputSubTouchPt(current.Id, x, y))
    for c in active.Candidates {
      if let o = c.OwnerM.Current && !c.Terminal && containsNode(hitChain, o) { c.Contacts.Add(current.Id) }
    }
  }

  private func createGestureGroup(root Node?, resolver Resolver, noTaps bool = false) InputSubGroup? {
    var group InputSubGroup?
    try {
      for i in hitChain.Count ... 0 {
        let mount = hitChain[i - 1]
        guard let owner = mount.Current else { continue }
        if let binding = GestureMetadata.Get(owner) {
          let g = group ??= InputSubGroup()
          for index in 0 ... binding.Values.Count {
            if noTaps && binding.Values[index] is DoubleTapGesture { continue }
            g.Candidates.Add(InputSubCand(mount, binding, index))
          }
        }
        if inputSubStopBoundary(owner) { break }
      }
    } catch (e Exception) {
      try { if let g = group { cancelGestureGroup(root, g, GestureCancelReason.CallbackFailed) } }
      finally {
        try { cancelInteraction(root, resolver, GestureCancelReason.CallbackFailed) }
        finally { ExceptionDispatchInfo.Capture(e).Throw() }
      }
    }
    return group
  }

  private func prepareGestureInput(g InputSubGroup, c InputSubCand, kind GestureInputKind, time float64) bool {
    guard let owner = c.OwnerM.Current else { return false }
    let inp = c.Input
    inp.Kind = kind
    inp.TimeSeconds = time
    inp.Pointers.Clear()
    inp.Source = g.Source
    inp.Scale = g.Scale
    if g.Source == GestureSource.Trackpad {
      if !inputSubLocalPt(owner, float32(g.WindowAnchor.X), float32(g.WindowAnchor.Y), out var pos) {
        return false
      }
      inp.Anchor = pos
      inp.WindowAnchor = g.WindowAnchor
      return true
    }
    for ct in g.Contacts {
      if !c.Contacts.Contains(ct.Id) { continue }
      if !inputSubLocalPt(owner, ct.Pos.X, ct.Pos.Y, out var pos) { return false }
      inp.Pointers.Add(GesturePointer(ct.Id, PointerDevice.Touch, pos, inputSubPt(ct.Pos.X, ct.Pos.Y), ct.Down))
    }
    return true
  }

  private func gestureAvail(root Node?, c InputSubCand) bool ->
    root != nil && nodeInteractive(root, c.OwnerM.Current)

  private func notifyGesture(root Node?, c InputSubCand, phase GesturePhase, reason GestureCancelReason) {
    if phase == GesturePhase.Completed || phase == GesturePhase.Canceled { c.Terminal = true }
    let owner = root != nil && c.OwnerM.Captured != nil ? CellOwnership.Within(root, c.OwnerM.Captured!!) : nil
    c.Session.Notify(c.Recognizer, phase, reason, owner)
  }

  private func cancelCand(root Node?, c InputSubCand, reason GestureCancelReason) ->
    notifyGesture(root, c, GesturePhase.Canceled, reason)

  private func completeOrCancel(root Node?, c InputSubCand) ->
    notifyGesture(root, c, c.Accepted ? GesturePhase.Completed : GesturePhase.Canceled,
      c.Accepted ? GestureCancelReason.None : GestureCancelReason.LostArbitration)

  private func flushDeferred(root Node?, g InputSubGroup) bool {
    let click = g.DeferredM.Current
    g.DeferredM = NodeMount{}
    return root != nil && click != nil && nodeInteractive(root, click) && hitActivate(root, click)
  }

  private func cancelGestureGroup(root Node?, g InputSubGroup, reason GestureCancelReason) {
    var err Exception?
    g.DeferredM = NodeMount{}
    for c in g.Candidates { if !c.Terminal { err = inputSubTry(err, () -> cancelCand(root, c, reason)) } }
    inputSubThrow(err)
  }

  private func abortGestureGroup(root Node?, resolver Resolver, g InputSubGroup) {
    g.Claimed = true
    var err = inputSubTry(nil, () -> cancelGestureGroup(root, g, GestureCancelReason.CallbackFailed))
    if let vals = contacts {
      for var i = 0; i < vals.Count; i++ {
        let ct = vals[i]
        if gestureGroupFor(ct.Id) != g { continue }
        withContact(ct, () -> {
          err = inputSubTry(err,
            () -> { let _ = cancelInteraction(root, resolver, GestureCancelReason.CallbackFailed) })
        })
      }
    }
    inputSubThrow(err)
  }

  private func cancelCurrentGestures(root Node?, reason GestureCancelReason) {
    if current.Device == PointerDevice.Touch {
      if let g = gestureGroupFor(current.Id) { cancelGestureGroup(root, g, reason) }
    }
  }

  private func cancelOrGroup(root Node?, g InputSubGroup, c InputSubCand, reason GestureCancelReason) {
    if c.Accepted { cancelGestureGroup(root, g, reason) } else { cancelCand(root, c, reason) }
  }

  internal func CancelGestures(root Node?, target Node) bool {
    guard let groups = gestureGroups else { return false }
    var canceled = false
    for var i = 0; i < groups.Count; i++ {
      let g = groups[i]
      for c in g.Candidates {
        if c.OwnerM.Current != target || c.Terminal { continue }
        canceled = true
        cancelOrGroup(root, g, c, GestureCancelReason.Explicit)
      }
    }
    return canceled
  }

  private func clearGestures(root Node?, reason GestureCancelReason) {
    nativePinch = nil
    guard let groups = gestureGroups else { return }
    var err Exception?
    for var i = 0; i < groups.Count; i++ {
      let g = groups[i]
      err = inputSubTry(err, () -> cancelGestureGroup(root, g, reason))
    }
    groups.Clear()
    inputSubThrow(err)
  }

  private func refreshGestures(root Node?) {
    guard let groups = gestureGroups else { return }
    for var i = 0; i < groups.Count; i++ {
      let g = groups[i]
      for c in g.Candidates {
        if c.Terminal { continue }
        let reason = if let o = c.OwnerM.Current && gestureAvail(root, c) {
          GestureMetadata.Get(o) != c.Binding ? GestureCancelReason.Replaced : GestureCancelReason.None
        } else { GestureCancelReason.OwnerUnavailable }
        if reason == GestureCancelReason.None { continue }
        cancelOrGroup(root, g, c, reason)
        if c.Accepted { break }
      }
    }
  }

  private func deeperDefaultReady(c InputSubCand, x float32, y float32) bool {
    guard let owner = c.OwnerM.Current else { return false }
    if let src = dragCandM.Current && src != owner && containsPath(owner, src) && dragThresholdMet(x, y) {
      return true
    }
    return current.TouchPan != nil && current.TouchPan!!.TargetM.Current != nil
      && current.TouchPan!!.TargetM.Current != owner
      && containsPath(owner, current.TouchPan!!.TargetM.Current!!) && touchPanReady(current.TouchPan!!, x, y)
  }

  private func claimGesture(root Node?, resolver Resolver, g InputSubGroup, winner InputSubCand) {
    g.Winner = winner
    g.Claimed = true
    g.DeferredM = NodeMount{}
    winner.Accepted = true
    if let vals = contacts {
      for var i = 0; i < vals.Count; i++ {
        let ct = vals[i]
        if !winner.Contacts.Contains(ct.Id) { continue }
        withContact(ct, () -> {
          dispatchCancel()
          current = ct
          current.TouchPan = nil
          abortPointerPress(resolver)
        })
      }
    }
    for c in g.Candidates {
      if c != winner && !c.Terminal { cancelCand(root, c, GestureCancelReason.LostArbitration) }
    }
  }

  private func evalGroup(root Node?, resolver Resolver, g InputSubGroup, kind GestureInputKind,
    id int64, time float64, x float32, y float32) bool {
    try {
      var chosen InputSubCand?
      for c in g.Candidates {
        if c.Terminal { continue }
        if !gestureAvail(root, c) {
          cancelCand(root, c, GestureCancelReason.OwnerUnavailable)
          continue
        }
        if g.Source == GestureSource.Touch && kind != GestureInputKind.Deadline && !c.Contacts.Contains(id) {
          continue
        }
        if kind == GestureInputKind.Deadline && c.Session.NextDeadlineSeconds() > time { continue }
        if !prepareGestureInput(g, c, kind, time) {
          cancelCand(root, c, GestureCancelReason.OwnerUnavailable)
          continue
        }
        c.Decision = c.Session.Evaluate(c.Input)
        if c.Decision == GestureDecision.Reject { cancelCand(root, c, GestureCancelReason.LostArbitration) }
        else if c.Decision == GestureDecision.Accept || c.Decision == GestureDecision.Recognize {
          if chosen == nil && !deeperDefaultReady(c, x, y) { chosen = c }
        } else if c.Decision == GestureDecision.Complete { completeOrCancel(root, c) }
      }
      if let pick = chosen {
        let acc = pick.Accepted
        if !acc { claimGesture(root, resolver, g, pick) }
        if !pick.Terminal && gestureAvail(root, pick) {
          let phase = pick.Decision == GestureDecision.Recognize ? GesturePhase.Completed
            : acc ? GesturePhase.Changed : GesturePhase.Started
          notifyGesture(root, pick, phase, GestureCancelReason.None)
        }
      }
      if !g.Claimed && g.DeferredM.Current != nil && !hasPendingCandidate(g) { let _ = flushDeferred(root, g) }
      return g.Claimed
    } catch (e Exception) {
      try { abortGestureGroup(root, resolver, g) }
      finally { ExceptionDispatchInfo.Capture(e).Throw() }
      return true
    }
  }

  private func updateGestures(root Node?, resolver Resolver, kind GestureInputKind, x float32, y float32) bool {
    if current.Device != PointerDevice.Touch { return false }
    guard let g = gestureGroupFor(current.Id) else { return false }
    if activeMotionFrame != 0 && g.MotionFrame == activeMotionFrame { return g.Claimed }
    if let w = g.Winner && kind == GestureInputKind.Down && g.Claimed { claimGesture(root, resolver, g, w) }
    for ct in g.Contacts {
      if ct.Id == current.Id {
        ct.Pos = Vector2(x, y)
        ct.Down = kind != GestureInputKind.Up
      }
    }
    let claimed = evalGroup(root, resolver, g, kind, current.Id, recognizerTime, x, y)
    if claimed && activeMotionFrame != 0 { g.MotionFrame = activeMotionFrame }
    return claimed
  }

  private func finishGestureContact(root Node?, id int64) {
    guard let g = gestureGroupFor(id) else { return }
    for i in g.Contacts.Count ... 0 { if g.Contacts[i - 1].Id == id { g.Contacts.RemoveAt(i - 1) } }
    for c in g.Candidates { c.Contacts.Remove(id) }
    if g.Contacts.Count > 0 { return }
    var pending = false
    for c in g.Candidates {
      if c.Terminal { continue }
      if !c.Accepted && Double.IsFinite(c.Session.NextDeadlineSeconds()) { pending = true }
      else { completeOrCancel(root, c) }
    }
    if !pending { gestureGroups?.Remove(g) }
  }

  internal func GestureDeadlineSeconds() float64 {
    var dl = Double.PositiveInfinity
    if let sel = touchSeq.Primary?.TouchSel { dl = Math.Min(dl, sel.Deadline) }
    if let groups = gestureGroups {
      for g in groups {
        for c in g.Candidates { if !c.Terminal { dl = Math.Min(dl, c.Session.NextDeadlineSeconds()) } }
      }
    }
    return dl
  }

  internal func StepGestures(root Node?, resolver Resolver, time float64) bool {
    var changed = false
    if let touch = touchSeq.Primary, let sel = touch.TouchSel && sel.Deadline <= time {
      touch.TouchSel = nil
      let (dx, dy) = (float64(touch.LastEvent.X - sel.Start.X), float64(touch.LastEvent.Y - sel.Start.Y))
      if touch.TouchPan?.Active != true && (!touch.LastEventValid || inputSubDistSq(dx, dy) < 64.0) {
        let prev = current
        current = touch
        try {
          current.TouchPan = nil
          completeTouchTap(root, resolver, textInput, sel.Start.X, sel.Start.Y, sel.Mods)
          changed = true
        } finally { current = prev }
      }
    }
    guard let groups = gestureGroups && GestureDeadlineSeconds() <= time else { return changed }
    for i in groups.Count ... 0 {
      if i > groups.Count { continue }
      let g = groups[i - 1]
      evalGroup(root, resolver, g, GestureInputKind.Deadline, -1, time, 0.0F, 0.0F)
      changed = true
      if groups.Contains(g) && g.Contacts.Count == 0 && !hasPendingCandidate(g) {
        if flushDeferred(root, g) { changed = true }
        groups.Remove(g)
      }
    }
    return changed
  }

  private func DispatchPinch(e QueuedPointerEvent, root Node?, resolver Resolver) bool {
    if e.Kind == PointerEventKind.PinchBegin {
      if let prev = nativePinch {
        cancelGestureGroup(root, prev, GestureCancelReason.Replaced)
        gestureGroups?.Remove(prev)
        nativePinch = nil
      }
      if CurrentPointerButtons() != PointerButtons.None || mouse.Cap.Target.Current != nil
        || dragSession != nil { return false }
      guard let tree = root && hitEnabledChain(tree, e.X, e.Y, hitChain, out _) else { return false }
      guard let created = createGestureGroup(root, resolver) else { return false }
      created.Source = GestureSource.Trackpad
      nativePinch = created
      (gestureGroups ??= List[InputSubGroup]()).Add(created)
    }
    guard let g = nativePinch else { return false }
    g.WindowAnchor = inputSubPt(e.X, e.Y)
    if e.Kind == PointerEventKind.PinchUpdate {
      if !Single.IsFinite(e.PinchScale) || e.PinchScale <= 0.0F { return g.Claimed }
      g.Scale *= float64(e.PinchScale)
    }
    let kind = e.Kind == PointerEventKind.PinchBegin ? GestureInputKind.Down
      : e.Kind == PointerEventKind.PinchEnd ? GestureInputKind.Up : GestureInputKind.Move
    try { return evalGroup(root, resolver, g, kind, -1, recognizerTime, e.X, e.Y) }
    finally {
      if kind == GestureInputKind.Up {
        try { cancelGestureGroup(root, g, GestureCancelReason.LostArbitration) }
        finally {
          gestureGroups?.Remove(g)
          nativePinch = nil
        }
      }
    }
  }
}

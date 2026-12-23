package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.ExceptionServices

internal partial class PointerInput {
  private let focus FocusManager
  private let textInput TextInput
  private let mouse PointerContact = PointerContact(0, PointerDevice.Mouse)
  private var contacts List[PointerContact]?
  private var current PointerContact
  private let touchSeq InputSubDevSeq = InputSubDevSeq()
  private let penSeq InputSubDevSeq = InputSubDevSeq()
  private var cursor Vector2
  private var cursorValid bool
  private let queue InputEventQueue
  private var hoverChain List[NodeMount] = List[NodeMount]()
  private var hoverOwners List[Cell?] = List[Cell?]()
  private var scratchHoverOwners List[Cell?] = List[Cell?]()
  private var hoverGen int64
  private var scratchChain List[NodeMount] = List[NodeMount]()
  private var hitChain List[NodeMount] = List[NodeMount]()
  private var routePos List[Point] = List[Point]()
  private var routeDelta List[Point] = List[Point]()
  private var scrollRectsDirty bool
  private var scrollHoverH NodeMount
  private var scrollHoverV NodeMount
  private let wheelTurnH InputSubWheelTurn = InputSubWheelTurn()
  private let wheelTurnV InputSubWheelTurn = InputSubWheelTurn()
  private var diagHook ((Node?, PointerEventKind, float32, float32, PointerButton) -> bool)?
  private var control InputDispatchControl = InputDispatchControl()
  private var dispatchGen int64
  internal var WheelScrollScale float32 = 1.0F
  internal var DragStartDistance float32 = 8.0F
  internal var UiScale float32 = 1.0F
  private var dragCandM NodeMount
  private var dragSession InputSubDrag?
  private var dragPtrId int64
  private var dragPtrDev PointerDevice
  private var dragHitPath List[NodeMount]?
  private var dragGen int64
  private var creatingDrag bool
  private var dragHost WindowHost?
  private var resetting bool
  private var motionFrameVer int64
  private var activeMotionFrame int64
  private var motionResetVer int64
  private var gestureTime float64

  internal init(focus FocusManager, queue InputEventQueue, text TextInput? = nil) {
    this.focus = focus
    textInput = text ?? TextInput(focus)
    this.queue = queue
    current = mouse
  }

  private func withContact(c PointerContact, action () -> void) {
    let saved = current
    current = c
    try { action() } finally { current = saved }
  }

  private func anyContact(pred (PointerContact) -> bool) bool {
    if pred(mouse) { return true }
    if let values = contacts { for c in values { if pred(c) { return true } } }
    return false
  }

  private func anyInScope(root Node, a Node?, b Node? = nil, c Node? = nil, d Node? = nil) bool ->
    FocusScopes.Contains(root, a) || FocusScopes.Contains(root, b)
      || FocusScopes.Contains(root, c) || FocusScopes.Contains(root, d)

  internal func RetainsInteraction(root Node) bool {
    if anyInScope(root, dragCandM.Current, dragSession?.SourceM.Current, dragSession?.TargetM.Current,
        dragSession?.ReqM.Current)
      || anyInScope(root, control.CurrentTarget, control.CaptureOwner, control.CaptureTarget,
        control.ReleaseTarget)
      || anyContact(c -> contactRetains(root, c)) { return true }
    if let groups = gestureGroups {
      for g in groups {
        if FocusScopes.Contains(root, g.DeferredM.Current) { return true }
        for c in g.Candidates { if !c.Terminal && FocusScopes.Contains(root, c.OwnerM.Current) { return true } }
      }
    }
    return false
  }

  private func contactRetains(root Node, c PointerContact) bool {
    if anyInScope(root, c.Cap.Target.Current, c.TouchPan?.TargetM.Current,
      c.ScrollDrag?.TargetMount.Current, c.ScrollbarPress?.TargetMount.Current) { return true }
    if let pan = c.TouchPan {
      for s in pan.Samples { if FocusScopes.Contains(root, s.TargetMount.Current) { return true } }
    }
    if c.HeldButtons == PointerButtons.None { return false }
    if anyInScope(root, c.Act.Target.Current, c.ClkM.Current, c.EntryM.Current, c.EdM.Current)
      || anyInScope(root, c.ScopeM.Current, c.FocM.Current) { return true }
    for m in c.PressChain { if FocusScopes.Contains(root, m.Current) { return true } }
    return false
  }

  internal func SetDiagnosticsHook(
    v ((Node?, PointerEventKind, float32, float32, PointerButton) -> bool)?) -> diagHook = v
  internal func CurrentPointerPosition() Point? ->
    if cursorValid { inputSubPt(cursor.X, cursor.Y) } else { nil }

  internal func CurrentPointerButtons() PointerButtons {
    var btns = mouse.HeldButtons
    if let values = contacts { for v in values { btns = PointerButtons(int32(btns) | int32(v.HeldButtons)) } }
    return btns
  }

  private func findContact(id int64, dev PointerDevice, create bool) PointerContact? {
    if dev == PointerDevice.Mouse { return mouse }
    if let values = contacts { for v in values { if v.Id == id && v.Device == dev { return v } } }
    if !create { return nil }
    let created = PointerContact(id, dev)
    (contacts ??= List[PointerContact]()).Add(created)
    return created
  }

  private func seqFor(d PointerDevice) InputSubDevSeq -> d == PointerDevice.Touch ? touchSeq : penSeq
  private func clearPrimaryIfCurrent() {
    if current.Device != PointerDevice.Mouse && seqFor(current.Device).Primary == current {
      seqFor(current.Device).Primary = nil
    }
  }

  private func removeCurrentContact() {
    if current == mouse { return }
    let rem = current
    contacts?.Remove(rem)
    clearPrimaryIfCurrent()
    if !hasHeld(rem.Device) { seqFor(rem.Device).Reset() }
    current = mouse
  }

  private func hasHeld(dev PointerDevice) bool {
    guard let values = contacts else { return false }
    for c in values { if c.Device == dev && c.HeldButtons != PointerButtons.None { return true } }
    return false
  }

  private func isSemanticPrimary() bool ->
    current.Device == PointerDevice.Mouse || seqFor(current.Device).Primary == current

  private func acquirePrimary(button PointerButton) bool {
    if button != PointerButton.Primary { return false }
    if current.Device == PointerDevice.Mouse { return true }
    let s = seqFor(current.Device)
    if !s.Active { s.Start(current) }
    return s.Primary == current
  }

  internal func ChangeUiScale(root Node?, resolver Resolver, value float32) {
    let (pos, had) = (cursor * (UiScale / value), cursorValid)
    Reset(root, resolver)
    UiScale = value
    if had { Enqueue(PointerEventKind.Move, 0, PointerDevice.Mouse, pos.X, pos.Y) }
  }

  internal func Bind(host WindowHost) {
    dragHost = host
    let enq = (k PointerEventKind, id int64, d PointerDevice, x float32, y float32,
      b PointerButton, bs PointerButtons, p float32, m KeyModifiers) ->
      Enqueue(k, id, d, x / UiScale, y / UiScale, b, bs, true, p, true, m)
    host.PointerMoved += (id, d, x, y, bs, p, m) ->
      enq(PointerEventKind.Move, id, d, x, y, PointerButton.None, bs, p, m)
    host.PointerPressed += (id, d, x, y, b, bs, p, m) -> enq(PointerEventKind.Press, id, d, x, y, b, bs, p, m)
    host.PointerReleased += (id, d, x, y, b, bs, p, m) ->
      enq(PointerEventKind.Release, id, d, x, y, b, bs, p, m)
    host.PointerCanceled += QueueCancel
    host.PointerHoverInvalidated += () ->
      queue.Add(QueuedPointerEvent{ Kind: PointerEventKind.HoverInvalidation })
    host.Wheel += (x, y, dx, dy, mods, prec) -> QueueWheel(x / UiScale, y / UiScale, dx, dy, mods, prec)
    if let pinch = host as PinchInputHost? {
      pinch.Pinch += (kind, x, y, scale) -> queue.Add(QueuedPointerEvent{
        Kind: kind == GestureInputKind.Down ? PointerEventKind.PinchBegin
          : kind == GestureInputKind.Up ? PointerEventKind.PinchEnd : PointerEventKind.PinchUpdate,
        X: x / UiScale, Y: y / UiScale, PinchScale: scale })
    }
  }

  internal func DispatchFrame(samples []QueuedPointerEvent, count int32, root Node?, resolver Resolver,
    timeS float64, text TextInput) bool {
    let (prev, resetVer) = (activeMotionFrame, motionResetVer)
    motionFrameVer++
    activeMotionFrame = motionFrameVer
    try {
      for i in 0 ... count {
        let s = samples[i]
        if let g = s.Device == PointerDevice.Touch ? gestureGroupFor(s.PointerId) : nil {
          for c in g.Contacts { if c.Id == s.PointerId { c.Pos = Vector2(s.X, s.Y) } }
        }
      }
      var changed = false
      for i in 0 ... count {
        if motionResetVer != resetVer { break }
        resolver.Owner?.SetInputModifiers(samples[i].Modifiers)
        if Dispatch(samples[i], root, resolver, timeS, text) { changed = true }
      }
      return changed
    } finally { activeMotionFrame = prev }
  }

  internal func Dispatch(e QueuedPointerEvent, root Node?, resolver Resolver, timeS float64,
    text TextInput) bool {
    gestureTime = timeS
    recognizerTime = e.ReceivedTime > 0.0 ? e.ReceivedTime : timeS
    try {
      if e.Kind >= PointerEventKind.PinchBegin { return DispatchPinch(e, root, resolver) }
      let creates = e.Kind == PointerEventKind.Press
        || (e.Kind == PointerEventKind.Move && e.Device == PointerDevice.Pen)
      guard let contact = findContact(e.PointerId, e.Device, creates) else { return false }
      current = contact
      switch e.Kind {
        case PointerEventKind.Move {
          if e.HasButtons { current.HeldButtons = current.MaskCanceled(e.Buttons) }
          current.UpdatePressure(e.Pressure, e.HasPressure)
          return handlePointerMove(root, resolver, e.X, e.Y, e.Modifiers)
        }
        case PointerEventKind.HoverInvalidation {
          clearHover(resolver)
          let _ = applyScrollHover(nil, nil, false)
          cursorValid = false
          return true
        }
        case PointerEventKind.Wheel {
          return handleWheel(root, e.X, e.Y, e.DX, e.DY, e.Modifiers, e.WheelPrecision)
        }
        case PointerEventKind.Press {
          let handled = handlePointerPress(root, resolver, text, timeS, e)
          let navHandled = (e.Button == PointerButton.Back || e.Button == PointerButton.Forward) && handled
          return navHandled || current.HasPressOrDrag || dragCandM.Current != nil || dragSession != nil
        }
        case PointerEventKind.Cancel {
          let diag = diagHook?.Invoke(root, PointerEventKind.Cancel, e.X, e.Y, e.Button) == true
          try { return cancelInteraction(root, resolver) || diag }
          finally {
            if current.Device == PointerDevice.Touch { finishGestureContact(root, current.Id) }
            if current != mouse { removeCurrentContact() }
          }
        }
        case _ {
          let had = current.HasPressOrDrag || currentOwnsDragState()
          let changed = handlePointerRelease(root, resolver, e, text) || had
          if current.HeldButtons == PointerButtons.None {
            if current.Device == PointerDevice.Touch {
              finishGestureContact(root, current.Id)
              removeCurrentContact()
            } else if current.Device == PointerDevice.Pen && !hasHeld(PointerDevice.Pen) { penSeq.Reset() }
          }
          return changed
        }
      }
    } finally { current = mouse }
  }

  internal func Enqueue(kind PointerEventKind, pointerId int64, device PointerDevice,
    x float32, y float32, button PointerButton = PointerButton.None,
    buttons PointerButtons = PointerButtons.None, hasButtons bool = false,
    pressure float32 = 0.0F, hasPressure bool = false,
    modifiers KeyModifiers = default(KeyModifiers)) ->
    queue.Add(QueuedPointerEvent{
      Kind: kind, PointerId: pointerId, Device: device, X: x, Y: y, Button: button, Buttons: buttons,
      HasButtons: hasButtons, Pressure: pressure, HasPressure: hasPressure, Modifiers: modifiers })

  internal func QueueWheel(x float32, y float32, dx float32, dy float32,
    modifiers KeyModifiers = default(KeyModifiers),
    precision WheelPrecision = WheelPrecision.PlatformDefault) ->
    queue.Add(QueuedPointerEvent{
      Kind: PointerEventKind.Wheel, X: x, Y: y, DX: dx, DY: dy,
      Modifiers: modifiers, WheelPrecision: precision })

  internal func QueueCancel(pointerId int64, device PointerDevice) ->
    queue.Add(QueuedPointerEvent{ Kind: PointerEventKind.Cancel, PointerId: pointerId, Device: device })

  internal func Reset(root Node?, resolver Resolver, preserveNative bool = false) {
    if resetting { return }
    motionResetVer++
    resetting = true
    try {
      let reason = focus.NativeFocusAllowed ? GestureCancelReason.Explicit : GestureCancelReason.FocusLost
      var err = inputSubTry(nil, () -> {
        clearGestures(root, reason)
        if !preserveNative || dragSession?.NativeActive != true { CancelDrag(root) }
      })
      let cancelOne = (c PointerContact) -> {
        current = c
        err = inputSubTry(err, () -> { let _ = cancelInteraction(root, resolver, reason) })
      }
      cancelOne(mouse)
      if let values = contacts { for v in values { cancelOne(v) } }
      contacts?.Clear()
      touchSeq.Reset()
      penSeq.Reset()
      current = mouse
      err = inputSubTry(err, () -> clearHover(resolver))
      scratchChain.Clear()
      hitChain.Clear()
      dragHitPath?.Clear()
      clearCapture()
      cursorValid = false
      current.Act.Clear()
      current.HeldButtons = PointerButtons.None
      current.CanceledButtons = PointerButtons.None
      current.LastEventValid = false
      current.LastModifiers = KeyModifiers{}
      current.ResetClick()
      inputSubThrow(err)
    } finally { resetting = false }
  }

  internal func AfterTreeUpdated(root Node?, resolver Resolver) {
    if dragSession?.IsPointer == false && root == nil { CancelDrag(root) }
    refreshGestures(root)
    if wheelTurnH.Holder.Current == nil { wheelTurnH.Holder = NodeMount{} }
    if wheelTurnV.Holder.Current == nil { wheelTurnV.Holder = NodeMount{} }
    current = mouse
    afterTreeUpdatedCurrent(root, resolver)
    if let values = contacts {
      for var i = 0; i < values.Count; {
        current = values[i]
        if afterTreeUpdatedCurrent(root, resolver) { removeCurrentContact() } else { i++ }
      }
    }
    current = mouse
  }

  private func afterTreeUpdatedCurrent(root Node?, resolver Resolver) bool {
    guard let tree = root else {
      let canceled = cancelInteraction(root, resolver, GestureCancelReason.OwnerUnavailable)
      if current.Device == PointerDevice.Mouse {
        clearHover(resolver)
        cursorValid = false
      }
      return canceled
    }
    if current.PointerDrag != nil && current.PointerDrag?.Target.Current?.OnPointerDrag == nil {
      clearCapture(GestureCancelReason.OwnerUnavailable)
    }
    let lost = current.Cap.Path.Count > 0 ? !rebuildRoute(tree, current.Cap)
      : current.Act.Path.Count > 0 && !rebuildRoute(tree, current.Act)
    if lost || (current.TouchPan != nil && !nodeInteractive(tree, current.TouchPan?.TargetM.Current)) {
      cancelInteraction(root, resolver, GestureCancelReason.OwnerUnavailable)
      return true
    }
    if let d = current.EntryM.Current && !nodeInteractive(tree, d) { current.EntryM = NodeMount{} }
    if let d = current.EdM.Current && !nodeInteractive(tree, d) { current.ClearDragSel() }
    else if let r = current.ScopeM.Current && !nodeVisible(tree, r) {
      current.ScopeM = NodeMount{}
      current.DragSelStarted = false
    }
    if let st = current.ScrollDrag {
      let ok = if let t = st.TargetMount.Current {
        nodeVisible(tree, t) && scrollThumbAvailable(t, st.Vertical, out _)
      } else { false }
      if !ok {
        clearScrollDrag()
        clearScrollbarPartPress()
      }
    }
    if let st = current.ScrollbarPress && !nodeVisible(tree, st.TargetMount.Current) {
      clearScrollbarPartPress()
    }
    if current.PressChain.Count > 0
      && !nodeInteractive(tree, current.PressChain[current.PressChain.Count - 1].Current) {
      clearPressChain(resolver)
      current.ClkM = NodeMount{}
    }
    afterDragTreeUpdated(tree)
    if current.Device == PointerDevice.Mouse && cursorValid {
      handleMove(tree, resolver, cursor.X, cursor.Y, true, true)
    }
    return false
  }

  private func handlePointerMove(root Node?, resolver Resolver, x float32, y float32,
    modifiers KeyModifiers) bool {
    if diagHook?.Invoke(root, PointerEventKind.Move, x, y, PointerButton.None) == true { return true }
    let delta = current.NextDelta(x, y)
    current.LastModifiers = modifiers
    if current.Device == PointerDevice.Touch && gestureGroupFor(current.Id)?.Claimed == true {
      return updateGestures(root, resolver, GestureInputKind.Move, x, y)
    }
    if current.TouchPan?.Active == true { return updateTouchPan(root, resolver, x, y, false) }
    if current.ScrollDrag != nil {
      dragCandM = NodeMount{}
      return dispatchPointer(root, PointerEventKind.Move, x, y, delta.X, delta.Y,
        PointerButton.None, modifiers) || updateScrollDrag(root, x, y)
    }
    if current.Device == PointerDevice.Touch && current.PointerDrag?.Started == false
      && updateTouchPan(root, resolver, x, y, false) {
      cancelCurrentGestures(root, GestureCancelReason.LostArbitration)
      return true
    }
    var prevented bool
    try {
      prevented = dispatchPointer(root, PointerEventKind.Move, x, y, delta.X, delta.Y,
        PointerButton.None, modifiers)
    } catch (e Exception) {
      if activeDragMatches() { abortDrag(root, true, e) }
      ExceptionDispatchInfo.Capture(e).Throw()
    }
    if prevented || current.Cap.Target.Current != nil || activeDragMatches() {
      cancelCurrentGestures(root, GestureCancelReason.LostArbitration)
    } else if updateGestures(root, resolver, GestureInputKind.Move, x, y) { return true }
    let allowHover = current.Device == PointerDevice.Mouse && !prevented
    var dragged = activeDragMatches()
    if dragged { if let tree = root { runDragUpdate(tree, x, y, modifiers, true) } }
    else if dragCandM.Current != nil {
      if prevented || current.Cap.Target.Current != nil || current.EntryM.Current != nil
        || current.DragSelStarted {
        if dragPtrMatches() { dragCandM = NodeMount{} }
      } else if startDragIfReady(root, x, y, modifiers) {
        cancelCurrentGestures(root, GestureCancelReason.LostArbitration)
        dragged = true
      }
    }
    if dragged {
      handleMove(root, resolver, x, y, allowHover, false)
      return true
    }
    if updateTouchPan(root, resolver, x, y, prevented) {
      cancelCurrentGestures(root, GestureCancelReason.LostArbitration)
      return true
    }
    let moved = handleMove(root, resolver, x, y, allowHover, isSemanticPrimary() && !prevented)
    return (allowHover && updateScrollHover(x, y)) || moved
  }

  private func handleMove(root Node?, resolver Resolver, x float32, y float32, allowHover bool,
    allowSelection bool) bool {
    if allowHover {
      cursor = Vector2(x, y)
      cursorValid = true
    }
    guard let tree = root else { return false }
    var changed = false
    if allowHover {
      hitEnabledChain(tree, x, y, scratchChain)
      changed = !sameNodes(hoverChain, scratchChain)
      if changed { commitHoverRoute(resolver, x, y) }
      else {
        CellOwnership.CaptureRoute(scratchChain, hoverOwners)
        scratchChain.Clear()
      }
    }
    if !allowSelection { return changed }
    if let d = current.EntryM.Current {
      let pt = canReceiveInput(d) ? TransformGeometry.WindowToNode(d, x, y) : TransformPoint{}
      if !pt.Valid {
        current.EntryM = NodeMount{}
        return changed
      }
      if !current.EnsureDragSel(x, y) { return changed }
      let (prevC, prevA, prevS, prevB) = (d.Caret, d.CaretAffinity, d.EditScrollX, d.BlinkT)
      let hit = TextMetrics.Shared.HitAt(d, pt.X - BoxGeometry.ContentLeft(d), current.LastPressCount >= 2)
      if current.LastPressCount >= 2 {
        let tgt = current.LastPressCount >= 3 ? TextRange(0, d.Buffer.Length)
          : TextSelectionRanges.Word(d.Buffer, hit.Index)
        let sel = TextSelectionRanges.Extend(current.DragSelOrigin, tgt)
        d.Anchor = sel.Anchor.Offset
        d.Caret = sel.Active.Offset
        d.AnchorAffinity = sel.Anchor.Affinity
        d.CaretAffinity = sel.Active.Affinity
      } else {
        d.Caret = hit.Index
        d.CaretAffinity = TextAffinity(hit.Affinity)
      }
      d.BlinkT = 0.0
      FollowCaret(d)
      if d.Caret != prevC || d.CaretAffinity != prevA || d.EditScrollX != prevS || prevB != 0.0 {
        changed = true
      }
    }
    if let region = current.ScopeM.Current {
      if !nodeVisible(tree, region) {
        current.ClearDragSel()
        return changed
      }
      if current.EnsureDragSel(x, y) {
        if current.EdM.Current == nil {
          guard let started = textInput.StartSelectableFromGap(resolver, region,
            current.LastPress.X, current.LastPress.Y, current.LastPressCount) else {
            current.ScopeM = NodeMount{}
            current.DragSelStarted = false
            return changed
          }
          current.EdM = NodeMount(started)
          changed = true
        }
        if autoScrollSelectableDrag(region, current.EdM.Current, x, y) { changed = true }
        if textInput.SelectableRange.DragTo(region, x, y, current.LastPressCount) { changed = true }
      }
    } else if let d = current.EdM.Current {
      let pt = canReceiveInput(d) ? TransformGeometry.WindowToNode(d, x, y) : TransformPoint{}
      if !pt.Valid {
        current.ClearDragSel()
        return changed
      }
      if current.EnsureDragSel(x, y) && TextEditorInputAdapter.DragTo(d, pt.X - d.Rect.X, pt.Y - d.Rect.Y,
        current.LastPressCount, current.DragSelOrigin) { changed = true }
    }
    return changed
  }

  private func handlePress(root Node?, resolver Resolver, text TextInput, x float32, y float32,
    modifiers KeyModifiers, semantic bool) bool {
    guard let tree = root else { return false }
    clearPressChain(resolver)
    current.ClkM = NodeMount{}
    current.ClearDragSel()
    if !hitEnabledChain(tree, x, y, current.PressChain) { return false }
    for m in current.PressChain {
      guard let p = m.Current else { continue }
      p.PointerPressCount++
      if !p.Pressed {
        p.Pressed = true
        resolver.Invalidate(p, false)
      }
    }
    if !semantic { return current.PressChain.Count > 0 }
    var target Node?
    for i in current.PressChain.Count ... 0 {
      if let c = current.PressChain[i - 1].Current && c.Focusable {
        target = c
        break
      }
    }
    let focusedBefore = focus.FocusedNode()
    var extendingScope Node?
    if let prior = focusedBefore && modifiers.HasShift && !hasPendingTouchGesture()
      && current.Device != PointerDevice.Touch && prior.Selectable && canReceiveInput(prior) {
      let ps = SelectableText.ScopeFor(tree, prior)
      let inScope = if let c = target { c.Selectable && SelectableText.ScopeFor(tree, c) == ps }
        else { SelectableText.GapScopeAt(tree, current.PressChain, y) == ps }
      if inScope {
        target = prior
        extendingScope = ps
      }
    }
    focus.SetFocus(resolver, target)
    current.FocM = NodeMount(focus.FocusedNode() != focusedBefore ? focus.FocusedNode() : nil)
    if let entry = target && !beginTextPress(tree, resolver, text, entry, extendingScope, x, y, modifiers) {
      return false
    }
    current.ClearClickTargets()
    for i in current.PressChain.Count ... 0 {
      guard let n = current.PressChain[i - 1].Current else { break }
      if hasActivation(n) {
        current.ClkM = NodeMount(n)
        break
      }
      if n.FocusScopeBoundary { break }
    }
    if !chainDisabled(current.PressChain) {
      for i in current.PressChain.Count ... 0 {
        if let c = current.PressChain[i - 1].Current && c.TextLinks != nil {
          let hitLink = TextLinks.HitTest(c, x, y)
          if hitLink >= 0 {
            current.LinkM = NodeMount(c)
            current.PressedLinkIdx = hitLink
            break
          }
        }
      }
    }
    if target == nil && current.ClkM.Current == nil && !hasPendingTouchGesture()
      && current.Device != PointerDevice.Touch && !chainBlocksGapSelect(current.PressChain) {
      current.ScopeM = NodeMount(SelectableText.GapScopeAt(tree, current.PressChain, y))
    }
    return current.PressChain.Count > 0
  }

  private func beginTextPress(tree Node, resolver Resolver, text TextInput, entry Node,
    extendingScope Node?, x float32, y float32, modifiers KeyModifiers) bool {
    if !inputSubIsTextKind(entry) && !entry.Selectable { return true }
    if hasPendingTouchGesture() || (current.Device == PointerDevice.Touch && !completingTouchTap) {
      current.TouchSel = InputSubTouchSel(gestureTime + 0.5, Vector2(x, y), modifiers)
      return true
    }
    let trackSel = (selScope Node?, origin TextRange) -> {
      text.RefreshInputArea(entry)
      current.EdM = NodeMount(entry)
      if selScope != nil { current.ScopeM = NodeMount(selScope) }
      current.DragSelOrigin = origin
    }
    if let sc = extendingScope && entry.Selectable {
      if text.SelectableRange.ExtendAt(sc, entry, x, y, current.LastPressCount) {
        trackSel(sc, text.SelectableRange.OriginRange)
      }
      return true
    }
    let pt = TransformGeometry.WindowToNode(entry, x, y)
    if !pt.Valid { return false }
    if entry.Kind == NodeKind.Entry {
      let hit = TextMetrics.Shared.HitAt(entry, pt.X - BoxGeometry.ContentLeft(entry),
        current.LastPressCount >= 2)
      if current.LastPressCount >= 2 {
        text.ExecuteEditorCommand(tree, resolver, TextCommand(
          current.LastPressCount >= 3 ? TextCommandKind.SelectLine : TextCommandKind.SelectWord,
          extendSelection: modifiers.HasShift, position: TextPosition(hit.Index, TextAffinity(hit.Affinity))))
      } else {
        entry.Caret = hit.Index
        entry.CaretAffinity = TextAffinity(hit.Affinity)
        if !modifiers.HasShift {
          entry.Anchor = hit.Index
          entry.AnchorAffinity = entry.CaretAffinity
        }
      }
      current.DragSelOrigin = inputSubSpan(entry.Anchor, entry.Caret)
      entry.BlinkT = 0.0
      FollowCaret(entry)
      text.RefreshInputArea(entry)
      current.EntryM = NodeMount(entry)
    } else if entry.Selectable {
      if text.SelectableRange.BeginPress(tree, entry, pt.X - entry.Rect.X, pt.Y - entry.Rect.Y,
        modifiers.HasShift, current.LastPressCount) {
        trackSel(SelectableText.ScopeFor(tree, entry), inputSubSpan(entry.Anchor, entry.Caret))
      }
    } else if TextEditorInputAdapter.SelectAt(entry, pt.X - entry.Rect.X, pt.Y - entry.Rect.Y,
      modifiers.HasShift, current.LastPressCount) {
      let origin = if let sel = entry.EditorController?.Selection {
        inputSubSpan(sel.Anchor.Offset, sel.Active.Offset)
      } else { current.DragSelOrigin }
      trackSel(nil, origin)
    }
    return true
  }

  private func handlePointerPress(root Node?, resolver Resolver, text TextInput, timeS float64,
    e QueuedPointerEvent) bool {
    focus.SetKeyboardModality(resolver, false)
    if diagHook?.Invoke(root, PointerEventKind.Press, e.X, e.Y, e.Button) == true { return true }
    current.PrepareButton(e, true)
    let semantic = acquirePrimary(e.Button)
    let prevented = dispatchPointer(root, PointerEventKind.Press, e.X, e.Y, 0.0F, 0.0F, e.Button,
      e.Modifiers, timeS)
    if prevented { return false }
    if e.Button == PointerButton.Back { return resolver.Owner?.TryNavigateBack() == true }
    if e.Button == PointerButton.Forward { return resolver.Owner?.TryNavigateForward() == true }
    if e.Button != PointerButton.Primary { return false }
    if current.Device == PointerDevice.Touch && nativePinch?.Claimed == true {
      return cancelInteraction(root, resolver, GestureCancelReason.LostArbitration)
    }
    beginGestures(root, resolver, e.X, e.Y)
    if let tree = root && semantic && tryBeginScrollInteraction(tree, resolver, e.X, e.Y) {
      current.ResetClick()
      return true
    }
    let handled = handlePress(root, resolver, text, e.X, e.Y, e.Modifiers, semantic)
    if semantic {
      rememberDragCandidate()
      beginTouchPan(e.X, e.Y)
    }
    return updateGestures(root, resolver, GestureInputKind.Down, e.X, e.Y) || handled
  }

  private func handleRelease(root Node?, resolver Resolver, x float32, y float32, allowClick bool) bool {
    var (target, linkNode, linkIdx) = (cast[Node?](nil), cast[Node?](nil), -1)
    if allowClick && !current.DragSelStarted {
      if let ln = current.LinkM.Current && current.PressedLinkIdx >= 0
        && TextLinks.HitTest(ln, x, y) == current.PressedLinkIdx {
        linkNode = ln
        linkIdx = current.PressedLinkIdx
      } else if let pressed = current.ClkM.Current, let tree = root {
        if hitEnabledChain(tree, x, y, scratchChain) && containsNode(scratchChain, pressed) {
          target = pressed
        }
        scratchChain.Clear()
      }
    }
    if let group = gestureGroupFor(current.Id), let pressed = target {
      for c in group.Candidates {
        if !c.Terminal && !c.Accepted && Double.IsFinite(c.Session.NextDeadlineSeconds()) {
          group.DeferredM = NodeMount(pressed)
          target = nil
          break
        }
      }
    }
    clearPressChain(resolver)
    current.ClearDragSel()
    current.ClearClickTargets()
    if let ln = linkNode && linkIdx >= 0 { return TextLinks.Activate(ln, linkIdx) }
    return if let act = target { hitActivate(root, act) } else { false }
  }

  private func completeTouchTap(root Node?, resolver Resolver, text TextInput, x float32, y float32,
    mods KeyModifiers) {
    completingTouchTap = true
    try { let _ = handlePress(root, resolver, text, x, y, mods, true) }
    finally { completingTouchTap = false }
  }

  private func abortPointerPress(resolver Resolver) {
    clearPressChain(resolver)
    current.ClearDragSel()
    current.ClkM = NodeMount{}
    dragCandM = NodeMount{}
    current.Act.Clear()
  }

  private func handlePointerRelease(root Node?, resolver Resolver, e QueuedPointerEvent,
    text TextInput? = nil) bool {
    if diagHook?.Invoke(root, PointerEventKind.Release, e.X, e.Y, e.Button) == true { return true }
    if (int32(current.CanceledButtons) & int32(pointerButtonMask(e.Button))) != 0 {
      current.CanceledButtons = removePointerButton(current.CanceledButtons, e.Button)
      if e.HasButtons { current.HeldButtons = current.MaskCanceled(e.Buttons) }
      return false
    }
    current.PrepareButton(e, false)
    let semantic = isSemanticPrimary()
    try {
      if current.Device == PointerDevice.Touch && gestureGroupFor(current.Id)?.Claimed == true {
        return updateGestures(root, resolver, GestureInputKind.Up, e.X, e.Y)
      }
      if e.Button == PointerButton.Primary {
        if current.TouchPan?.Active == true { return finishTouchPan(root, resolver, e.X, e.Y) }
        if current.ScrollDrag != nil {
          if !dispatchPointer(root, PointerEventKind.Release, e.X, e.Y, 0.0F, 0.0F, e.Button, e.Modifiers) {
            updateScrollDrag(root, e.X, e.Y)
          }
          return true
        }
        if semantic && activeDragMatches() {
          var prevented bool
          try {
            prevented = dispatchPointer(root, PointerEventKind.Release, e.X, e.Y, 0.0F, 0.0F,
              e.Button, e.Modifiers)
          } catch (ex Exception) { abortDrag(root, true, ex) }
          releaseCaptureAfterUp(e.Button)
          if prevented { abortDrag(root, true) }
          else if let tree = root { dropDrag(tree, e.X, e.Y, e.Modifiers) }
          else { abortDrag(nil, false) }
          handleRelease(root, resolver, e.X, e.Y, false)
          return true
        }
      }
      let prevented = dispatchPointer(root, PointerEventKind.Release, e.X, e.Y, 0.0F, 0.0F,
        e.Button, e.Modifiers)
      if prevented || current.Cap.Target.Current != nil {
        cancelCurrentGestures(root, GestureCancelReason.LostArbitration)
      } else if updateGestures(root, resolver, GestureInputKind.Up, e.X, e.Y) { return true }
      if !prevented && semantic && current.TouchSel != nil {
        current.TouchSel = nil
        if let t = text { completeTouchTap(root, resolver, t, e.X, e.Y, e.Modifiers) }
      }
      releaseCaptureAfterUp(e.Button)
      return e.Button == PointerButton.Primary && semantic && handleRelease(root, resolver, e.X, e.Y, !prevented)
    } finally {
      releaseCaptureAfterUp(e.Button)
      if e.Button == PointerButton.Primary {
        clearPressState(resolver)
        if dragCandM.Current != nil && dragPtrMatches() { dragCandM = NodeMount{} }
        current.FocM = NodeMount{}
        clearPrimaryIfCurrent()
      }
      if current.HeldButtons == PointerButtons.None { current.Act.Clear() }
    }
  }

  private func edgeScrollDelta(local float32, size float32) float32 ->
    local < 24.0F ? -Math.Clamp(24.0F - local, 4.0F, 24.0F)
      : local > size - 24.0F ? Math.Clamp(local - (size - 24.0F), 4.0F, 24.0F) : 0.0F

  private func autoScrollSelectableDrag(region Node, active Node?, x float32, y float32) bool {
    var moved = false
    var cur Node? = active ?? region
    while let n = cur {
      if inputSubIsScrollable(n) {
        let pt = TransformGeometry.WindowToNode(n, x, y)
        if pt.Valid {
          let dx = maxScrollX(n) > 0.0F ? edgeScrollDelta(pt.X - n.Rect.X, n.Rect.W) : 0.0F
          let dy = maxScrollY(n) > 0.0F ? edgeScrollDelta(pt.Y - n.Rect.Y, n.Rect.H) : 0.0F
          if dx != 0.0F || dy != 0.0F {
            let d = ScrollState.By(n, dx, dy)
            if d.X != 0.0 || d.Y != 0.0 { moved = true }
          }
        }
      }
      cur = n == region ? nil : n.Parent
    }
    return moved
  }

  private func clickSequenceTarget(route List[NodeMount]) Node? {
    for i in route.Count ... 0 {
      guard let n = route[i - 1].Current else { continue }
      if n.Focusable || n.HasClickHandler || n.OnPointerDown != nil || n.OnPointerUp != nil { return n }
    }
    return route.Count == 0 ? nil : route[route.Count - 1].Current
  }

  private func clearCapture(reason GestureCancelReason = GestureCancelReason.LostArbitration) {
    try { cancelPointerDrag(reason) }
    finally {
      current.Cap.Clear()
      current.CaptureButton = PointerButton.None
    }
  }

  private func rebuildRoute(root Node, route InputSubRoute) bool {
    guard let target = route.Target.Current && canReceiveInput(target) && containsPath(root, target) else {
      return false
    }
    route.Path.Clear()
    var cur Node? = target
    while let node = cur {
      route.Path.Add(NodeMount(node))
      if node == root {
        route.Path.Reverse()
        break
      }
      cur = node.Parent
    }
    if !savePositions(route.Path, route.Pos) { route.Path.Clear() }
    return route.Path.Count > 0
  }

  private func applyCaptureRequests(button PointerButton, route List[NodeMount]) {
    if let req = control.ReleaseTarget && current.Cap.Target.Current == req {
      clearCapture(GestureCancelReason.Explicit)
      current.LpM = NodeMount{}
    }
    guard let req = control.CaptureTarget else { return }
    if let drag = current.PointerDrag && drag.Target.Current != req {
      cancelPointerDrag(GestureCancelReason.LostArbitration)
    }
    if req != current.LpM.Current { current.LpM = NodeMount{} }
    current.Cap.Path.Clear()
    current.Cap.Target = NodeMount(req)
    current.CaptureButton = button
    for n in route {
      current.Cap.Path.Add(n)
      if n.Current == req { break }
    }
    savePositions(current.Cap.Path, current.Cap.Pos)
  }

  private func releaseCaptureAfterUp(button PointerButton) {
    if current.Cap.Target.Current != nil && (current.CaptureButton == button
      || (current.CaptureButton == PointerButton.None && current.HeldButtons == PointerButtons.None)) {
      clearCapture()
    }
  }

  private func savePositions(route List[NodeMount], positions List[Point]) bool {
    if routeHasTransform(route) {
      return mapRoute(route, current.LastEvent.X, current.LastEvent.Y, 0.0F, 0.0F, positions, nil)
    }
    positions.Clear()
    for m in route {
      guard let n = m.Current else { return false }
      positions.Add(inputSubLocal(n, current.LastEvent.X, current.LastEvent.Y))
    }
    return true
  }

  private func mapRoute(route List[NodeMount], x float32, y float32, prevX float32, prevY float32,
    positions List[Point], deltas List[Point]?) bool {
    positions.Clear()
    deltas?.Clear()
    var portal = -1
    for i in 0 ... route.Count { if route[i].Current?.IsPortal == true { portal = i } }
    var (mx, my, mpx, mpy, valid) = (x, y, prevX, prevY, true)
    for i in 0 ... route.Count {
      guard let n = route[i].Current else { return false }
      if n.IsPortal {
        mx = x
        my = y
        mpx = prevX
        mpy = prevY
        valid = true
      }
      let pt = valid ? TransformGeometry.Unmap(n, mx, my) : TransformPoint{}
      let prev = valid && deltas != nil ? TransformGeometry.Unmap(n, mpx, mpy) : TransformPoint{ Valid: true }
      if !pt.Valid || !prev.Valid {
        if i >= portal {
          positions.Clear()
          deltas?.Clear()
          return false
        }
        valid = false
        positions.Add(inputSubLocal(n, x, y))
        deltas?.Add(Point{ X: float64(x - prevX), Y: float64(y - prevY) })
      } else {
        mx = pt.X
        my = pt.Y
        positions.Add(inputSubLocal(n, mx, my))
        if let ds = deltas {
          mpx = prev.X
          mpy = prev.Y
          ds.Add(Point{ X: float64(pt.X - prev.X), Y: float64(pt.Y - prev.Y) })
        }
      }
    }
    return true
  }

  private func routeHasTransform(route List[NodeMount]) bool {
    for m in route { if m.Current?.HasVisualTransform == true { return true } }
    return false
  }

  private func runPointerRoute(route List[NodeMount], kind PointerEventKind, x float32, y float32,
    dx float64, dy float64, button PointerButton, modifiers KeyModifiers,
    transformed bool, cancelPositions List[Point]?) bool {
    let isCancel = cancelPositions != nil
    dispatchGen++
    let gen = dispatchGen
    control.Begin(gen, isCancel ? nil : current.Cap.Target.Current)
    let (contact, routeCount) = (current, route.Count)
    var interactiveChild = false
    try {
      for i in route.Count ... 0 {
        let mount = route[i - 1]
        guard let n = mount.Current else {
          if isCancel { continue }
          return true
        }
        let pos = if let cp = cancelPositions { cp[i - 1] }
          else if transformed { routePos[i - 1] } else { inputSubLocal(n, x, y) }
        let delta = isCancel ? Point{} : transformed ? routeDelta[i - 1] : Point{ X: dx, Y: dy }
        let clicks = !isCancel && kind != PointerEventKind.Move && button == current.LastPressButton
          ? current.LastPressCount : 0
        let ev = PointerEvent{
          Identity: current.Device == PointerDevice.Mouse ? nil : current,
          IsPrimary: isSemanticPrimary(), Pressure: float64(current.Pressure), Position: pos,
          WindowPosition: inputSubPt(x, y), Delta: delta, Button: isCancel ? PointerButton.None : button,
          IsFromInteractiveChild: interactiveChild, ClickCount: clicks,
          Buttons: isCancel ? PointerButtons.None : current.HeldButtons,
          Modifiers: modifiers, Control: control, Generation: gen }
        control.SetCurrentTarget(gen, n)
        let cb = isCancel ? n.OnPointerCancel : kind == PointerEventKind.Press ? n.OnPointerDown
          : kind == PointerEventKind.Move ? n.OnPointerMove : n.OnPointerUp
        if !isCancel && (current.PointerDrag != nil
          || kind == PointerEventKind.Press && n.OnPointerDrag != nil) {
          dispatchPointerDrag(n, ev, kind, route, i - 1, transformed)
        }
        try {
          if let handler = cb { CallbackDispatch.Invoke(handler, ev, CellOwnership.InRoute(route, i - 1)) }
        } finally { control.SetCurrentTarget(gen, nil) }
        if current != contact || route.Count != routeCount || mount.Current == nil
          || !route[i - 1].Equals(mount) {
          if !isCancel { current = contact }
          return true
        }
        if control.PropagationStopped || n.FocusScopeBoundary { break }
        interactiveChild = interactiveChild || isInteractiveContent(n)
      }
      if !isCancel { applyCaptureRequests(button, route) }
      return control.DefaultPrevented
    } finally { control.Finish(gen) }
  }

  private func dispatchPointer(root Node?, kind PointerEventKind, x float32, y float32,
    dx float64, dy float64, button PointerButton, modifiers KeyModifiers, timeS float64 = 0.0) bool {
    guard let tree = root else { return false }
    var captured = false
    let pendingDrag = kind != PointerEventKind.Press && current.PointerDrag?.Started == false
    if (kind == PointerEventKind.Move || kind == PointerEventKind.Release)
      && current.Cap.Target.Current != nil {
      if !rebuildRoute(tree, current.Cap) {
        current.ResetClick()
        clearCapture(GestureCancelReason.OwnerUnavailable)
        return false
      }
      captured = true
    } else if pendingDrag {
      if !rebuildRoute(tree, current.Act) {
        clearCapture(GestureCancelReason.OwnerUnavailable)
        return false
      }
    } else if !hitEnabledChain(tree, x, y, scratchChain) {
      if kind == PointerEventKind.Press { current.ResetClick() }
      return false
    }
    let route = captured ? current.Cap.Path : pendingDrag ? current.Act.Path : scratchChain
    if kind == PointerEventKind.Press {
      current.BeginClick(clickSequenceTarget(route), timeS, x, y, button)
      current.Act.SetRoute(route)
      savePositions(current.Act.Path, current.Act.Pos)
    } else {
      if current.MovedPastClick(x, y) { current.LpM = NodeMount{} }
      if kind == PointerEventKind.Release && button == current.LastPressButton {
        if captured || pendingDrag {
          scratchChain.Clear()
          hitChainInto(tree, x, y, scratchChain)
        }
        if chainDisabled(scratchChain) || clickSequenceTarget(scratchChain) != current.LpM.Current {
          current.LpM = NodeMount{}
        }
        if captured || pendingDrag { scratchChain.Clear() }
      }
    }
    let transformed = routeHasTransform(route)
    if transformed {
      let px = kind == PointerEventKind.Move ? x - float32(dx) : x
      let py = kind == PointerEventKind.Move ? y - float32(dy) : y
      if !mapRoute(route, x, y, px, py, routePos, routeDelta) { return false }
    }
    try { return runPointerRoute(route, kind, x, y, dx, dy, button, modifiers, transformed, nil) }
    finally { if !captured { scratchChain.Clear() } }
  }

  private func cancelInteraction(root Node?, resolver Resolver,
    reason GestureCancelReason = GestureCancelReason.PointerCanceled) bool {
    if current.Canceling { return false }
    if !current.HasAnyActive && !currentOwnsDragState() {
      current.ResetClick()
      return false
    }
    let (canceled, contact) = (current.HeldButtons, current)
    contact.Canceling = true
    var err Exception?
    try {
      err = inputSubTry(err, () -> cancelCurrentGestures(root, reason))
      err = inputSubTry(err, () -> dispatchCancel(reason))
      err = inputSubTry(err, () -> {
        if dragCandM.Current != nil && dragPtrMatches() { dragCandM = NodeMount{} }
        if activeDragMatches() { let _ = abortDrag(root, true) }
      })
    } finally {
      current = contact
      current.CanceledButtons = PointerButtons(int32(current.CanceledButtons) | int32(canceled))
      clearPressState(resolver)
      if let ft = current.FocM.Current && isSemanticPrimary() && focus.FocusedNode() == ft {
        err = inputSubTry(err, () -> focus.SetFocus(resolver, nil))
      }
      current.FocM = NodeMount{}
      clearCapture()
      current.Act.Clear()
      current.HeldButtons = PointerButtons.None
      current.ResetClick()
      contact.Canceling = false
      clearPrimaryIfCurrent()
    }
    inputSubThrow(err)
    return true
  }

  private func dispatchCancel(reason GestureCancelReason = GestureCancelReason.LostArbitration) {
    cancelPointerDrag(reason)
    let r = current.Cap.Path.Count > 0 ? current.Cap : current.Act
    if r.Path.Count == 0 || !current.LastEventValid { return }
    let _ = runPointerRoute(r.Path, PointerEventKind.Cancel, current.LastEvent.X, current.LastEvent.Y,
      0.0, 0.0, PointerButton.None, current.LastModifiers, false, r.Pos)
  }

  private func clearHover(resolver Resolver) {
    if hoverChain.Count == 0 { return }
    scratchChain.Clear()
    try {
      let pt = cursorValid ? cursor : current.LastEvent
      commitHoverRoute(resolver, pt.X, pt.Y)
    } finally { scratchChain.Clear() }
  }

  private func commitHoverRoute(resolver Resolver, x float32, y float32) {
    hoverGen++
    let gen = hoverGen
    var shared = 0
    let limit = Math.Min(hoverChain.Count, scratchChain.Count)
    while shared < limit && hoverChain[shared].Equals(scratchChain[shared]) { shared++ }
    CellOwnership.CaptureRoute(scratchChain, scratchHoverOwners)
    for i in shared ... hoverChain.Count {
      if let n = hoverChain[i].Captured && n.Hovered {
        n.Hovered = false
        resolver.Invalidate(n, false)
      }
    }
    for i in shared ... scratchChain.Count {
      if let n = scratchChain[i].Current && !n.Hovered {
        n.Hovered = true
        resolver.Invalidate(n, false)
      }
    }
    let (tmpC, tmpO) = (hoverChain, hoverOwners)
    hoverChain = scratchChain
    scratchChain = tmpC
    hoverOwners = scratchHoverOwners
    scratchHoverOwners = tmpO
    let leaveErr = dispatchHover(scratchChain, scratchHoverOwners, shared, x, y, false)
    scratchHoverOwners.Clear()
    if gen != hoverGen {
      inputSubThrow(leaveErr)
      return
    }
    inputSubThrow(leaveErr ?? dispatchHover(hoverChain, hoverOwners, shared, x, y, true))
  }

  private func dispatchHover(route List[NodeMount], owners List[Cell?], shared int32,
    x float32, y float32, enter bool) Exception? {
    var err Exception?
    let gen = hoverGen
    for step in 0 ... (route.Count - shared) {
      let idx = enter ? shared + step : route.Count - 1 - step
      guard let n = enter ? route[idx].Current : route[idx].Captured else { continue }
      if let handler = enter ? InputCallbacks.PointerEnter(n) : InputCallbacks.PointerLeave(n) {
        let _ = inputSubLocalPt(n, x, y, out var pos)
        let ev = PointerEvent{
          IsPrimary: true, Pressure: float64(current.Pressure), Position: pos,
          WindowPosition: inputSubPt(x, y), Buttons: current.HeldButtons, Modifiers: current.LastModifiers }
        err = inputSubTry(err, () -> CallbackDispatch.Invoke(handler, ev, owners[idx]))
      }
      if gen != hoverGen || (enter && route[idx].Current == nil) { break }
    }
    return err
  }

  internal func RefreshHover(root Node?, resolver Resolver) bool {
    current = mouse
    if !cursorValid { return false }
    let moved = handleMove(root, resolver, cursor.X, cursor.Y, true, true)
    return updateScrollHover(cursor.X, cursor.Y) || moved
  }

  internal func CurrentCursor() Cursor {
    current = mouse
    if hoverChain.Count == 0 { return Cursor.Default }
    guard let top = hoverChain[hoverChain.Count - 1].Current else { return Cursor.Default }
    return top.TextLinks != nil && TextLinks.HitTest(top, cursor.X, cursor.Y) >= 0
      ? Cursor.Pointer : top.Cursor
  }

  private func clearPressState(resolver Resolver) {
    current.TouchSel = nil
    clearPressChain(resolver)
    current.ClearDragSel()
    clearScrollDrag()
    clearScrollbarPartPress()
    clearTouchPanOverscroll()
    current.TouchPan = nil
    current.ClearClickTargets()
  }

  private func chainBlocksGapSelect(chain List[NodeMount]) bool {
    var drags = false
    for m in chain {
      guard let c = m.Current else { continue }
      if DragDropMetadata.Source(c) != nil { return true }
      if c.IsPortal { drags = false }
      if c.DragsWindow { drags = true }
    }
    return drags
  }

  internal func HitInfo(root Node?, x float32, y float32) InputHitInfo {
    guard let tree = root else { return InputHitInfo{} }
    var info InputHitInfo
    if !hitEnabledChain(tree, x, y, hitChain) { return info }
    for m in hitChain {
      guard let c = m.Current else { continue }
      if c.IsPortal { info.DragsWindow = false }
      if c.DragsWindow {
        info.DragsWindow = true
        info.HasContent = false
        info.HasActivation = false
      }
      if isInteractiveContent(c) { info.HasContent = true }
      if c.MaximizesWindow { info.MaximizeButton = true }
      if hasActivation(c) { info.HasActivation = true }
    }
    hitChain.Clear()
    return info
  }

  private func hitEnabledChain(root Node, x float32, y float32, chain List[NodeMount]) bool {
    chain.Clear()
    hitChainInto(root, x, y, chain)
    if !chainDisabled(chain) { return true }
    chain.Clear()
    return false
  }

  private func chainDisabled(chain List[NodeMount]) bool {
    if chain.Count == 0 { return false }
    guard let root = chain[0].Current, let target = chain[chain.Count - 1].Current else { return true }
    if root.HasFocusScopes && !FocusScopes.Allows(root, target) { return true }
    for m in chain {
      guard let n = m.Current else { return true }
      if n.Disabled { return true }
    }
    return false
  }

  private func sameNodes(a List[NodeMount], b List[NodeMount]) bool {
    if a.Count != b.Count { return false }
    for i in 0 ... a.Count { if !a[i].Equals(b[i]) { return false } }
    return true
  }

  private func containsNode(nodes List[NodeMount], target Node) bool {
    for m in nodes { if m.Current == target { return true } }
    return false
  }

  private func nodeVisible(root Node, target Node?) bool -> inputSubInTree(root, target, true, true)
  private func nodeInteractive(root Node, target Node?) bool ->
    if let t = target { nodeVisible(root, t) && canReceiveInput(t) } else { false }

  private func clearPressChain(resolver Resolver) {
    for m in current.PressChain {
      guard let n = m.Captured else { continue }
      if n.PointerPressCount > 0 { n.PointerPressCount-- }
      if n.PointerPressCount == 0 && !n.KeyboardPressed && n.Pressed {
        n.Pressed = false
        resolver.Invalidate(n, false)
      }
    }
    current.PressChain.Clear()
  }

  private func handleWheel(root Node?, x float32, y float32, dx float32, dy float32,
    modifiers KeyModifiers, precision WheelPrecision = WheelPrecision.PlatformDefault) bool {
    guard let tree = root else { return false }
    scratchChain.Clear()
    try {
      hitChainInto(tree, x, y, scratchChain)
      if scratchChain.Count == 0 { return false }
      guard let r0 = scratchChain[0].Current, let tgt = scratchChain[scratchChain.Count - 1].Current
        && (!r0.HasFocusScopes || FocusScopes.Allows(r0, tgt)) else { return false }
      for i in 0 ... scratchChain.Count {
        guard let n = scratchChain[i].Current else { return false }
        if !n.Disabled { continue }
        for j in i ... scratchChain.Count {
          guard let d = scratchChain[j].Current else { return false }
          if d.FocusScopeBoundary || d.IsPortal { return false }
        }
        scratchChain.RemoveRange(i, scratchChain.Count - i)
        break
      }
      if scratchChain.Count == 0 || dispatchWheel(scratchChain, x, y, dx, dy, modifiers) { return false }
      let horiz = modifiers.HasShift && dx == 0.0F && dy != 0.0F
      return turnWheel(wheelTurnH, false, horiz ? -dy : dx, x, y, precision)
        | turnWheel(wheelTurnV, true, horiz ? 0.0F : -dy, x, y, precision)
    } finally { scratchChain.Clear() }
  }

  // The area that takes the first notch keeps the turn on that axis, also at its end.
  private func turnWheel(turn InputSubWheelTurn, vert bool, delta float32, x float32, y float32,
    precision WheelPrecision) bool {
    if delta == 0.0F || scratchChain.Count == 0 { return false }
    let immediate = precision == WheelPrecision.Precise
    var target = wheelTurnHolder(turn, vert, x, y)
    if target == nil {
      turn.Holder = NodeMount{}
      for i in scratchChain.Count ... 0 {
        guard let n = scratchChain[i - 1].Current else { break }
        Virtualization.State(n)?.CancelScroll()
        if wheelHasRoom(n, vert, delta, immediate) {
          target = n
          turn.Holder = NodeMount(n)
          turn.X = x
          turn.Y = y
          break
        }
        if inputSubStopBoundary(n) { break }
      }
    }
    guard let n = target else { return false }
    turn.Time = wheelTime()
    let viewport = vert ? scrollViewportHeight(n) : scrollViewportWidth(n)
    let step = delta * InputPolicy.WheelUnit(vert, viewport, precision) * WheelScrollScale
    let moved = ScrollState.By(n, vert ? 0.0F : step, vert ? step : 0.0F, immediate)
    if moved.X == 0.0 && moved.Y == 0.0 { return false }
    if immediate { scrollRectsDirty = true }
    return true
  }

  // The platform's event time, so a stalled app does not read queued notches as a rest.
  private func wheelTime() float64 {
    let native = PopupInputContext.Timestamp
    return native != 0uL ? float64(native) / 1e9 : recognizerTime
  }

  private func wheelHasRoom(n Node, vert bool, delta float32, immediate bool) bool {
    if n.Kind == NodeKind.Editor { ScrollState.SyncEditor(n) }
    let max = vert ? maxScrollY(n) : maxScrollX(n)
    if max <= 0.0F { return false }
    let pos = vert ? (immediate ? n.ScrollY : n.ScrollTargetY) : (immediate ? n.ScrollX : n.ScrollTargetX)
    return (delta > 0.0F ? max - pos : pos) > 0.5F
  }

  private func wheelTurnHolder(turn InputSubWheelTurn, vert bool, x float32, y float32) Node? {
    guard let n = turn.Holder.Current, let hit = scratchChain[scratchChain.Count - 1].Current else { return nil }
    let rest = wheelTime() - turn.Time
    if rest < 0.0 || rest >= 0.4
      || inputSubDistSq(float64(x - turn.X), float64(y - turn.Y)) >= 36.0
      || (vert ? maxScrollY(n) : maxScrollX(n)) <= 0.0F
      || !canReceiveInput(n) || wheelRegion(n) != wheelRegion(hit) { return nil }
    return n
  }

  // Wheel scrolling does not cross the nearest portal or focus scope.
  private func wheelRegion(n Node) Node {
    var cur = n
    while !inputSubStopBoundary(cur) {
      guard let p = cur.Parent else { break }
      cur = p
    }
    return cur
  }

  private func dispatchWheel(route List[NodeMount], x float32, y float32, dx float32, dy float32,
    modifiers KeyModifiers) bool {
    let transformed = routeHasTransform(route)
    if transformed && !mapRoute(route, x, y, 0.0F, 0.0F, routePos, nil) { return false }
    dispatchGen++
    let gen = dispatchGen
    control.Begin(gen)
    try {
      for i in route.Count ... 0 {
        let mount = route[i - 1]
        guard let n = mount.Current else { return true }
        if let cb = n.OnWheel {
          let pos = transformed ? routePos[i - 1] : inputSubLocal(n, x, y)
          CallbackDispatch.Invoke(cb, WheelEvent{
            Position: pos, WindowPosition: inputSubPt(x, y), Delta: inputSubPt(dx, dy),
            Modifiers: modifiers, Control: control, Generation: gen }, CellOwnership.InRoute(route, i - 1))
        }
        if mount.Current == nil { return true }
        if control.PropagationStopped || n.FocusScopeBoundary { break }
      }
      return control.DefaultPrevented
    } finally { control.Finish(gen) }
  }

  private func unmapDragDelta(route List[NodeMount], count int32, winPt Point,
    evPos Point, rect Rect, out delta Point) bool {
    delta = Point{}
    let (x, y) = (float32(winPt.X), float32(winPt.Y))
    var (ox, oy) = (x, y)
    for i in 0 ... count {
      guard let anc = route[i].Current else { return false }
      if anc.IsPortal {
        ox = x
        oy = y
      }
      let m = TransformGeometry.Unmap(anc, ox, oy)
      if !m.Valid { return false }
      ox = m.X
      oy = m.Y
    }
    delta = Point{ X: evPos.X - float64(ox - rect.X), Y: evPos.Y - float64(oy - rect.Y) }
    return true
  }

  private func dispatchPointerDrag(node Node, event PointerEvent, kind PointerEventKind,
    route List[NodeMount], index int32, transformed bool) {
    if kind == PointerEventKind.Press && event.Button == PointerButton.Primary
      && current.PointerDrag == nil && node.OnPointerDrag != nil
      && !anyContact(c -> c.PointerDrag?.Target.Current == node) {
      current.PointerDrag = InputSubPtrDrag{
        Target: NodeMount(node), Owner: CellOwnership.InRoute(route, index), Callback: node.OnPointerDrag,
        WinOrigin: event.WindowPosition, Threshold: node.PointerDragThreshold, Axis: node.PointerDragAxis }
    }
    guard let st = current.PointerDrag && st.Target.Current == node
      && (kind != PointerEventKind.Release || event.Button == PointerButton.Primary) else { return }
    st.Callback = node.OnPointerDrag ?? st.Callback
    let (distX, distY) = (event.WindowPosition.X - st.WinOrigin.X, event.WindowPosition.Y - st.WinOrigin.Y)
    var phase = GesturePhase.Changed
    if !st.Started {
      if kind == PointerEventKind.Release {
        current.PointerDrag = nil
        return
      }
      let (ax, ay) = (st.Axis == LayoutAxis.Vertical ? 0.0 : distX,
        st.Axis == LayoutAxis.Horizontal ? 0.0 : distY)
      if ax * ax + ay * ay < st.Threshold * st.Threshold || (ax == 0.0 && ay == 0.0) { return }
      st.Started = true
      event.Capture()
      phase = GesturePhase.Started
    } else if kind == PointerEventKind.Press { return }
    if kind == PointerEventKind.Release {
      phase = GesturePhase.Completed
      current.PointerDrag = nil
    }
    var translation = Point{ X: distX, Y: distY }
    var delta = kind == PointerEventKind.Release
      ? Point{ X: event.WindowPosition.X - st.Last.WindowPosition.X,
        Y: event.WindowPosition.Y - st.Last.WindowPosition.Y } : event.Delta
    if transformed {
      if !unmapDragDelta(route, index + 1, st.WinOrigin, event.Position, node.Rect, out translation) {
        return
      }
      if kind == PointerEventKind.Release && !unmapDragDelta(route, index + 1,
        st.Last.WindowPosition, event.Position, node.Rect, out delta) { return }
    }
    current.ClkM = NodeMount{}
    current.LpM = NodeMount{}
    st.Last = PointerDragEvent{
      Control: event.Control, Generation: event.Generation, Identity: event.Identity,
      Position: event.Position, WindowPosition: event.WindowPosition, Modifiers: event.Modifiers,
      Phase: phase, Translation: translation, Delta: delta, HitInput: this, HitRoot: route[0],
      HitTarget: st.Target }
    CallbackDispatch.Invoke(st.Callback, st.Last, st.Owner)
  }

  internal func PointerDragHits(root Node?, target Node?, position Point) bool {
    guard let tree = root, let el = target else { return false }
    try {
      return hitEnabledChain(tree, float32(position.X), float32(position.Y), hitChain)
        && containsNode(hitChain, el)
    } finally { hitChain.Clear() }
  }

  private func cancelPointerDrag(reason GestureCancelReason) {
    guard let st = current.PointerDrag else { return }
    current.PointerDrag = nil
    if !st.Started { return }
    st.Callback = st.Target.Current?.OnPointerDrag ?? st.Callback
    let prev = st.Last
    CallbackDispatch.Invoke(st.Callback, PointerDragEvent{
      Identity: prev.Identity, Position: prev.Position, WindowPosition: prev.WindowPosition,
      Modifiers: prev.Modifiers, Phase: GesturePhase.Canceled, Reason: reason, Translation: prev.Translation },
      st.Owner)
  }

  internal func ConsumeScrollRectsDirty() bool {
    if !scrollRectsDirty { return false }
    scrollRectsDirty = false
    return true
  }

  internal func CanDeferVirtualization(e QueuedPointerEvent) bool ->
    e.Kind == PointerEventKind.Wheel
      || (e.Kind == PointerEventKind.Move && e.Device == PointerDevice.Mouse && mouse.ScrollDrag != nil)

  internal func ResetScrollbars(resolver Resolver) {
    clearScrollDrag()
    clearScrollbarPartPress()
    let _ = applyScrollHover(nil, nil, true)
  }

  private func scrollThumb(n Node, vert bool, out g ScrollThumbGeometry) bool ->
    vert ? verticalScrollThumb(n, out g) : horizontalScrollThumb(n, out g)

  private func scrollThumbAvailable(n Node, vert bool, out g ScrollThumbGeometry) bool {
    g = ScrollThumbGeometry{}
    guard let desc = effectiveScrollbar(n, vert) && !n.Retired && canReceiveInput(n)
      && desc.Visibility != ScrollbarVisibility.Hidden else { return false }
    if n.Kind == NodeKind.Editor { ScrollState.SyncEditor(n) }
    return scrollThumb(n, vert, out g)
  }

  private func scrollNodePoint(n Node, x float32, y float32, out pt TransformPoint) bool {
    pt = TransformPoint{}
    if n.Retired || !canReceiveInput(n) { return false }
    if n.Kind == NodeKind.Editor { ScrollState.SyncEditor(n) }
    pt = TransformGeometry.WindowToNode(n, x, y)
    return pt.Valid
  }

  private func tryBeginScrollInteraction(root Node, resolver Resolver, x float32, y float32) bool {
    if current.Cap.Target.Current != nil { return false }
    try {
      if !hitEnabledChain(root, x, y, scratchChain) { return false }
      for i in scratchChain.Count ... 0 {
        guard let n = scratchChain[i - 1].Current && scrollNodePoint(n, x, y, out var pt) else { continue }
        if tryBeginScrollAxis(n, true, pt.X, pt.Y, resolver)
          || tryBeginScrollAxis(n, false, pt.X, pt.Y, resolver) {
          current.Act.Target = NodeMount(n)
          rebuildRoute(root, current.Act)
          return true
        }
        if n.IsPortal { break }
      }
      return false
    } finally { scratchChain.Clear() }
  }

  private func tryBeginScrollAxis(n Node, vert bool, x float32, y float32, resolver Resolver) bool {
    guard let desc = effectiveScrollbar(n, vert) && desc.Visibility != ScrollbarVisibility.Hidden
      && scrollThumb(n, vert, out var g) && g.HitBounds.Contains(x, y) else { return false }
    if ScrollState.Hover(n, vert, true) { scrollRectsDirty = true }
    let (ptr, start, isThumb) = (vert ? y : x, vert ? g.Bounds.Y : g.Bounds.X, scrollThumbContains(g, x, y))
    if !isThumb {
      let page = vert ? scrollViewportHeight(n) : scrollViewportWidth(n)
      if page <= 0.0F { return false }
      let target = (vert ? n.ScrollY : n.ScrollX) + (ptr < start ? -page : page)
      ScrollState.To(n, vert ? n.ScrollX : target, vert ? target : n.ScrollY, false)
    } else {
      current.ScrollDrag = InputSubScrollDrag(NodeMount(n), vert, ptr - start)
      ScrollState.Capture(n, vert, true)
    }
    clearPressChain(resolver)
    current.ClearDragSel()
    dragCandM = NodeMount{}
    current.ClkM = NodeMount{}
    current.ScrollbarPress = InputSubScrollPress(NodeMount(n), vert, isThumb)
    ScrollState.SetPartPressed(n, vert, isThumb, true)
    scrollRectsDirty = true
    return true
  }

  private func clearScrollbarPartPress() {
    guard let st = current.ScrollbarPress else { return }
    if let t = st.TargetMount.Current { ScrollState.SetPartPressed(t, st.Vertical, st.Thumb, false) }
    current.ScrollbarPress = nil
  }

  private func updateScrollDrag(root Node?, x float32, y float32) bool {
    guard let tree = root, let st = current.ScrollDrag, let n = st.TargetMount.Current
      && !n.Retired && containsPath(tree, n) && scrollThumbAvailable(n, st.Vertical, out var g) else {
      return clearScrollDrag()
    }
    let pt = TransformGeometry.WindowToNode(n, x, y)
    if !pt.Valid { return clearScrollDrag() }
    let off = scrollOffsetFromThumb(g, st.Vertical ? pt.Y : pt.X, st.GrabOffset)
    if ScrollState.To(n, st.Vertical ? n.ScrollX : off, st.Vertical ? off : n.ScrollY, true) {
      scrollRectsDirty = true
    }
    return true
  }

  private func clearScrollDrag() bool {
    if let st = current.ScrollDrag {
      if let t = st.TargetMount.Current { ScrollState.Capture(t, st.Vertical, false) }
      current.ScrollDrag = nil
      scrollRectsDirty = true
    }
    return false
  }

  private func applyScrollHover(h Node?, v Node?, reset bool) bool {
    let ch = setScrollHover(&scrollHoverH, h, false, reset) | setScrollHover(&scrollHoverV, v, true, reset)
    if ch { scrollRectsDirty = true }
    return ch
  }

  internal func ScrollbarAt(root Node, x float32, y float32) bool {
    hitChain.Clear()
    hitChainInto(root, x, y, hitChain)
    scrollbarsAt(x, y, hitChain, out var h, out var v)
    hitChain.Clear()
    return h != nil || v != nil
  }

  private func scrollbarsAt(x float32, y float32, chain List[NodeMount],
    out horizontal Node?, out vertical Node?) {
    horizontal = nil
    vertical = nil
    if chainDisabled(chain) { return }
    for i in chain.Count ... 0 {
      guard let n = chain[i - 1].Current && scrollNodePoint(n, x, y, out var pt) else { continue }
      if vertical == nil && scrollThumb(n, true, out var vg) && vg.HitBounds.Contains(pt.X, pt.Y) {
        vertical = n
      }
      if horizontal == nil && scrollThumb(n, false, out var hg) && hg.HitBounds.Contains(pt.X, pt.Y) {
        horizontal = n
      }
      if (vertical != nil && horizontal != nil) || n.IsPortal { break }
    }
  }

  private func setScrollHover(ref mount NodeMount, next Node?, vertical bool, reset bool) bool {
    let prev = mount.Current
    if !reset && prev == next { return false }
    var changed = false
    if let p = prev {
      if reset {
        ScrollState.ResetActivity(p)
        changed = true
      } else { changed = ScrollState.Hover(p, vertical, false) || changed }
    }
    mount = NodeMount(next)
    if let t = next { changed = ScrollState.Hover(t, vertical, true) || changed }
    return changed
  }

  private func updateScrollHover(x float32, y float32) bool {
    scrollbarsAt(x, y, hoverChain, out var h, out var v)
    return applyScrollHover(h, v, false)
  }

  private func beginTouchPan(x float32, y float32) {
    clearTouchPanOverscroll()
    current.TouchPan = nil
    if current.Device != PointerDevice.Touch || !isSemanticPrimary() || current.Cap.Target.Current != nil
      || current.EntryM.Current != nil || current.EdM.Current != nil { return }
    for i in current.PressChain.Count ... 0 {
      guard let n = current.PressChain[i - 1].Current else { continue }
      if (n.OverflowX == Overflow.Scroll && maxScrollX(n) > 0.0F)
        || (n.OverflowY == Overflow.Scroll && maxScrollY(n) > 0.0F) {
        let p = Vector2(x, y)
        current.TouchPan = InputSubPan{ TargetM: NodeMount(n), Start: p, Last: p, LastTime: gestureTime }
        var anc Node? = n
        while let t = anc {
          ScrollState.To(t, t.ScrollX, t.ScrollY, true, false)
          anc = inputSubStopBoundary(t) ? nil : t.Parent
        }
        return
      }
      if inputSubStopBoundary(n) { break }
    }
  }

  private func touchPanReady(st InputSubPan, x float32, y float32) bool {
    var target = st.TargetM.Current
    while let n = target {
      let (origin, pt) = (TransformGeometry.WindowToNode(n, st.Start.X, st.Start.Y),
        TransformGeometry.WindowToNode(n, x, y))
      if !origin.Valid || !pt.Valid { return false }
      let (dx, dy) = (n.OverflowX == Overflow.Scroll && maxScrollX(n) > 0.0F ? pt.X - origin.X : 0.0F,
        n.OverflowY == Overflow.Scroll && maxScrollY(n) > 0.0F ? pt.Y - origin.Y : 0.0F)
      let proj = TransformGeometry.NodeToWindow(n, origin.X + dx, origin.Y + dy)
      if proj.Valid && inputSubDistSq(float64(proj.X - st.Start.X), float64(proj.Y - st.Start.Y)) >= 64.0 {
        return true
      }
      target = inputSubStopBoundary(n) ? nil : n.Parent
    }
    return false
  }

  private func updateTouchPan(root Node?, resolver Resolver, x float32, y float32, prevented bool) bool {
    guard let st = current.TouchPan, let tree = root else { return false }
    if prevented || current.Cap.Target.Current != nil || activeDragMatches() || current.EntryM.Current != nil
      || current.EdM.Current != nil || !nodeInteractive(tree, st.TargetM.Current) {
      clearTouchPanOverscroll()
    current.TouchPan = nil
      return false
    }
    if !st.Active {
      if !touchPanReady(st, x, y) { return false }
      st.Active = true
      current.TouchSel = nil
      try { dispatchCancel() }
      catch (_ Exception) {
        clearTouchPanOverscroll()
    current.TouchPan = nil
        rethrow
      } finally { abortPointerPress(resolver) }
    }
    if st.TargetM.Current == nil {
      clearTouchPanOverscroll()
    current.TouchPan = nil
      return false
    }
    var rem = st.Last - Vector2(x, y)
    let elapsed = gestureTime - st.LastTime
    if rem == Vector2.Zero { return true }
    st.Last = Vector2(x, y)
    st.LastTime = gestureTime
    if elapsed > 0.1 {
      st.SampleDuration = 0.0
      for s in st.Samples { s.Clear() }
    } else if elapsed > 0.0 {
      st.SampleDuration = elapsed
    } else {
      st.SampleDuration = 0.0
    }
    var target = st.TargetM.Current
    while let n = target {
      let (pt, prev) = (TransformGeometry.WindowToNode(n, x, y),
        TransformGeometry.WindowToNode(n, x + rem.X, y + rem.Y))
      if !pt.Valid || !prev.Valid { break }
      let (dx, dy) = (n.OverflowX == Overflow.Scroll ? prev.X - pt.X : 0.0F,
        n.OverflowY == Overflow.Scroll ? prev.Y - pt.Y : 0.0F)
      if dx != 0.0F || dy != 0.0F {
        let moved = ScrollState.By(n, dx, dy, true)
        if moved.X != 0.0 || moved.Y != 0.0 {
          scrollRectsDirty = true
          st.RecordVelocity(n, moved)
        }
        let unconsX = dx - float32(moved.X)
        let unconsY = dy - float32(moved.Y)
        if MathF.Abs(unconsX) > 0.1F || MathF.Abs(unconsY) > 0.1F {
          ScrollState.PullOverscroll(n, unconsX, unconsY)
        }
        let (orig, cons) = (TransformGeometry.NodeToWindow(n, pt.X, pt.Y),
          TransformGeometry.NodeToWindow(n, pt.X + float32(moved.X), pt.Y + float32(moved.Y)))
        if !orig.Valid || !cons.Valid { break }
        rem = Vector2(rem.X - cons.X + orig.X, rem.Y - cons.Y + orig.Y)
      }
      target = inputSubStopBoundary(n) ? nil : n.Parent
    }
    return true
  }

  private func clearTouchPanOverscroll() {
    var target = current.TouchPan?.TargetM.Current
    while let n = target {
      ScrollState.ReleaseOverscroll(n)
      target = inputSubStopBoundary(n) ? nil : n.Parent
    }
  }

  private func finishTouchPan(root Node?, resolver Resolver, x float32, y float32) bool {
    let changed = updateTouchPan(root, resolver, x, y, false)
    clearTouchPanOverscroll()
    if let st = current.TouchPan && st.Active && gestureTime - st.LastTime <= 0.1 {
      for s in st.Samples {
        if let t = s.TargetMount.Current {
          let v = s.Velocity()
          ScrollState.StartMomentum(t, v.X, v.Y)
        }
      }
    }
    return changed
  }
}

internal func containsPath(root Node, target Node) bool -> inputSubInTree(root, target, true, false)

internal enum PointerEventKind {
  Move; Press; Release; Cancel; Wheel; HoverInvalidation; PinchBegin; PinchUpdate; PinchEnd
}

internal data struct QueuedPointerEvent {
  internal var Kind PointerEventKind
  internal var ReceivedTime float64
  internal var PointerId int64
  internal var Device PointerDevice
  internal var X float32
  internal var Y float32
  internal var DX float32
  internal var DY float32
  internal var PinchScale float32
  internal var Button PointerButton
  internal var Buttons PointerButtons
  internal var HasButtons bool
  internal var Pressure float32
  internal var HasPressure bool
  internal var Modifiers KeyModifiers
  internal var WheelPrecision WheelPrecision
}

internal class InputSubDevSeq {
  internal var Active bool
  internal var Primary PointerContact?
  internal func Start(c PointerContact) {
    Active = true
    Primary = c
  }
  internal func Reset() {
    Active = false
    Primary = nil
  }
}

internal class InputSubWheelTurn {
  internal var Holder NodeMount
  internal var Time float64
  internal var X float32
  internal var Y float32
}

internal class InputSubRoute {
  internal var Target NodeMount
  internal let Path List[NodeMount] = List[NodeMount]()
  internal let Pos List[Point] = List[Point]()
  internal func Clear() {
    Target = NodeMount{}
    Path.Clear()
    Pos.Clear()
  }
  internal func SetRoute(route List[NodeMount]) {
    Path.Clear()
    Target = NodeMount{}
    for n in route {
      Path.Add(n)
      Target = n
    }
  }
}

internal data struct InputSubTouchSel(Deadline float64, Start Vector2, Mods KeyModifiers)

internal class PointerContact(id int64, device PointerDevice) {
  internal let Id int64 = id
  internal let Device PointerDevice = device
  internal let PressChain List[NodeMount] = List[NodeMount]()
  internal let Cap InputSubRoute = InputSubRoute()
  internal let Act InputSubRoute = InputSubRoute()
  internal var HeldButtons PointerButtons
  internal var CanceledButtons PointerButtons
  internal var Canceling bool
  internal var PointerDrag InputSubPtrDrag?
  internal var ScrollDrag InputSubScrollDrag?
  internal var ScrollbarPress InputSubScrollPress?
  internal var CaptureButton PointerButton
  internal var ClkM NodeMount
  internal var LinkM NodeMount
  internal var PressedLinkIdx int32 = -1
  internal var EntryM NodeMount
  internal var EdM NodeMount
  internal var ScopeM NodeMount
  internal var DragSelStarted bool
  internal var TouchSel InputSubTouchSel?
  internal var DragSelOrigin TextRange
  internal var LastPressT float64 = -10.0
  internal var LastPress Vector2
  internal var LpM NodeMount
  internal var LastPressButton PointerButton
  internal var LastPressCount int32
  internal var LastEvent Vector2
  internal var LastEventValid bool
  internal var LastModifiers KeyModifiers
  internal var Pressure float32
  internal var FocM NodeMount
  internal var TouchPan InputSubPan?

  internal prop HasPressOrDrag bool {
    get -> PressChain.Count > 0 || EntryM.Current != nil || EdM.Current != nil
  }

  internal prop HasAnyActive bool {
    get -> HeldButtons != PointerButtons.None || HasPressOrDrag || ScopeM.Current != nil
      || ScrollDrag != nil || ClkM.Current != nil || Cap.Target.Current != nil || Act.Target.Current != nil
  }

  internal func MaskCanceled(b PointerButtons) PointerButtons ->
    PointerButtons(int32(b) & ~int32(CanceledButtons))

  internal func UpdatePressure(value float32, hasValue bool) {
    if Device == PointerDevice.Mouse {
      Pressure = (int32(HeldButtons) & int32(PointerButtons.Primary)) != 0 ? 1.0F : 0.0F
    } else if hasValue { Pressure = Single.IsNaN(value) || value <= 0.0F ? 0.0F : MathF.Min(1.0F, value) }
  }

  internal func NextDelta(x float32, y float32) Point {
    let d = LastEventValid ? Point{ X: float64(x - LastEvent.X), Y: float64(y - LastEvent.Y) } : Point{}
    LastEvent = Vector2(x, y)
    LastEventValid = true
    return d
  }

  internal func PrepareButton(e QueuedPointerEvent, pressed bool) {
    let _ = NextDelta(e.X, e.Y)
    LastModifiers = e.Modifiers
    if pressed { CanceledButtons = removePointerButton(CanceledButtons, e.Button) }
    HeldButtons = e.HasButtons ? MaskCanceled(e.Buttons)
      : pressed ? addPointerButton(HeldButtons, e.Button) : removePointerButton(HeldButtons, e.Button)
    UpdatePressure(e.Pressure, e.HasPressure)
  }

  internal func MovedPastClick(x float32, y float32) bool ->
    MathF.Abs(x - LastPress.X) >= 4.0F || MathF.Abs(y - LastPress.Y) >= 4.0F

  internal func EnsureDragSel(x float32, y float32) bool {
    if !DragSelStarted && MovedPastClick(x, y) { DragSelStarted = true }
    return DragSelStarted
  }

  internal func BeginClick(target Node?, timeS float64, x float32, y float32, button PointerButton) {
    let el = timeS - LastPressT
    let rep = target != nil && target == LpM.Current && button == LastPressButton
      && el >= 0.0 && el < 0.4 && !MovedPastClick(x, y)
    LastPressCount = rep ? Math.Min(3, LastPressCount + 1) : 1
    LpM = NodeMount(target)
    LastPressButton = button
    LastPressT = timeS
    LastPress = Vector2(x, y)
  }

  internal func ClearClickTargets() {
    ClkM = NodeMount{}
    LinkM = NodeMount{}
    PressedLinkIdx = -1
  }

  internal func ClearDragSel() {
    EntryM = NodeMount{}
    EdM = NodeMount{}
    ScopeM = NodeMount{}
    DragSelStarted = false
  }

  internal func ResetClick() {
    LastPressT = -10.0
    LpM = NodeMount{}
    LastPressButton = PointerButton.None
    LastPressCount = 0
  }
}

internal data struct InputHitInfo {
  internal var HasContent bool
  internal var HasActivation bool
  internal var DragsWindow bool
  internal var MaximizeButton bool
}

internal class InputSubPtrDrag {
  internal var Target NodeMount
  internal var Owner Cell?
  internal var Callback ((PointerDragEvent) -> void)?
  internal var WinOrigin Point
  internal var Threshold float64
  internal var Axis LayoutAxis?
  internal var Started bool
  internal var Last PointerDragEvent
}

internal data struct InputSubScrollDrag(TargetMount NodeMount, Vertical bool, GrabOffset float32)
internal data struct InputSubScrollPress(TargetMount NodeMount, Vertical bool, Thumb bool)

internal class InputSubPanSample(target Node) {
  private const WindowSlots int32 = 6
  private const MaxWindowSec float64 = 0.08
  internal let TargetMount NodeMount = NodeMount(target)
  private let dx []float64 = [WindowSlots]float64
  private let dy []float64 = [WindowSlots]float64
  private let dt []float64 = [WindowSlots]float64
  private var head int32
  private var count int32

  internal func Record(moveX float64, moveY float64, elapsed float64) {
    if elapsed <= 0.0 {
      if count > 0 {
        let last = (head - 1 + WindowSlots) % WindowSlots
        dx[last] += moveX
        dy[last] += moveY
      }
      return
    }
    dx[head] = moveX
    dy[head] = moveY
    dt[head] = elapsed
    head = (head + 1) % WindowSlots
    if count < WindowSlots { count++ }
  }

  internal func Clear() {
    head = 0
    count = 0
  }

  internal func Velocity() Vector2 {
    var (sx, sy, st) = (0.0, 0.0, 0.0)
    for i in 0 ... count {
      let idx = (head - 1 - i + WindowSlots) % WindowSlots
      if i > 0 && st + dt[idx] > MaxWindowSec { break }
      sx += dx[idx]
      sy += dy[idx]
      st += dt[idx]
    }
    if st <= 0.0001 { return Vector2.Zero }
    return Vector2(
      float32(Math.Clamp(sx / st, -6000.0, 6000.0)),
      float32(Math.Clamp(sy / st, -6000.0, 6000.0)))
  }
}

internal class InputSubPan {
  internal var TargetM NodeMount
  internal var Start Vector2
  internal var Last Vector2
  internal var LastTime float64
  internal var SampleDuration float64
  internal var Active bool
  internal let Samples List[InputSubPanSample] = List[InputSubPanSample]()

  internal func RecordVelocity(n Node, moved Point) {
    if SampleDuration < 0.0 || SampleDuration > 0.1 { return }
    var sample InputSubPanSample?
    for c in Samples { if c.TargetMount.Current == n { sample = c } }
    let dst = sample ?? InputSubPanSample(n)
    if sample == nil { Samples.Add(dst) }
    dst.Record(moved.X, moved.Y, SampleDuration)
  }
}

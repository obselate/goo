package Goo

import System
import System.Collections.Generic
import System.Numerics
import System.Runtime.ExceptionServices

internal partial class PointerInput {
  private func nextDelta(x float32, y float32) Point {
    var delta Point
    if current.LastEventValid {
      delta = Point{ X: float64(x - current.LastEventX), Y: float64(y - current.LastEventY) }
    }
    current.LastEventX = x
    current.LastEventY = y
    current.LastEventValid = true
    return delta
  }

  private func clearCapture(reason GestureCancelReason = GestureCancelReason.LostArbitration) {
    try { cancelPointerDrag(reason) }
    finally {
      current.CaptureTarget = nil
      current.CaptureButton = PointerButton.None
      current.CapturePath.Clear()
      current.CapturePositions.Clear()
    }
  }

  private func rebuildCapturePath(root Node) bool ->
    if let target = current.CaptureTarget { rebuildPath(root, target, current.CapturePath, current.CapturePositions) } else { false }

  private func rebuildActivePath(root Node) bool ->
    if let target = current.ActiveTarget { rebuildPath(root, target, current.ActivePath, current.ActivePositions) } else { false }

  private func rebuildPath(root Node, target Node, path List[NodeMount], positions List[Point]) bool {
    if !canReceiveInput(target) || !containsPath(root, target) { return false }
    path.Clear()
    let rebuilt = appendPath(root, target, path)
    if rebuilt && !savePositions(path, positions) { path.Clear() }
    return rebuilt && path.Count > 0
  }

  private func appendPath(root Node, target Node, path List[NodeMount]) bool {
    let start = path.Count
    var cursor Node? = target
    while let node = cursor {
      if node.Retired { break }
      path.Add(NodeMount(node))
      if node == root {
        path.Reverse(start, path.Count - start)
        return true
      }
      cursor = node.Parent
    }
    path.RemoveRange(start, path.Count - start)
    return false
  }

  private func applyCaptureRequests(button PointerButton, route List[NodeMount]) {
    if let requested = control.ReleaseTarget, let owner = current.CaptureTarget {
      if owner == requested {
        clearCapture(GestureCancelReason.Explicit)
        current.LastPressNode = nil
      }
    }
    if let requested = control.CaptureTarget {
      if let drag = current.PointerDrag && drag.Target.Current != requested {
        cancelPointerDrag(GestureCancelReason.LostArbitration)
      }
      if requested != current.LastPressNode { current.LastPressNode = nil }
      current.CapturePath.Clear()
      current.CaptureTarget = requested
      current.CaptureButton = button
      for i in 0 ... route.Count {
        let n = route[i]
        current.CapturePath.Add(n)
        if n.Current == requested { break }
      }
      savePositions(current.CapturePath, current.CapturePositions)
    }
  }

  private func releaseCaptureAfterUp(button PointerButton) {
    if current.CaptureTarget == nil { return }
    if current.CaptureButton == button || (current.CaptureButton == PointerButton.None && current.HeldButtons == PointerButtons.None) {
      clearCapture()
    }
  }

  private func rememberActiveRoute(route List[NodeMount]) {
    current.ActivePath.Clear()
    current.ActiveTarget = nil
    for i in 0 ... route.Count {
      let n = route[i]
      current.ActivePath.Add(n)
      current.ActiveTarget = n.Current
    }
    savePositions(current.ActivePath, current.ActivePositions)
  }

  private func clearActiveRoute() {
    current.ActiveTarget = nil
    current.ActivePath.Clear()
    current.ActivePositions.Clear()
  }

  private func savePositions(route List[NodeMount], positions List[Point]) bool {
    positions.Clear()
    if !routeHasTransform(route) {
      for i in 0 ... route.Count {
        guard let n = route[i].Current else { return false }
        positions.Add(Point{ X: float64(current.LastEventX - n.Rect.X), Y: float64(current.LastEventY - n.Rect.Y) })
      }
      return true
    }
    return mapRoutePositions(route, current.LastEventX, current.LastEventY, positions)
  }

  private func mapRoutePositions(route List[NodeMount], x float32, y float32, positions List[Point]) bool {
    positions.Clear()
    let portal = deepestPortal(route)
    var mappedX = x
    var mappedY = y
    var valid = true
    for i in 0 ... route.Count {
      guard let n = route[i].Current else { return false }
      if n.IsPortal {
        mappedX = x
        mappedY = y
        valid = true
      }
      let point = if valid { TransformGeometry.Unmap(n, mappedX, mappedY) } else { TransformPoint{} }
      if !point.Valid {
        if i >= portal {
          positions.Clear()
          return false
        }
        valid = false
        positions.Add(Point{ X: float64(x - n.Rect.X), Y: float64(y - n.Rect.Y) })
      } else {
        mappedX = point.X
        mappedY = point.Y
        positions.Add(Point{ X: float64(mappedX - n.Rect.X), Y: float64(mappedY - n.Rect.Y) })
      }
    }
    return true
  }

  private func deepestPortal(route List[NodeMount]) int32 {
    var result = -1
    for i in 0 ... route.Count {
      if route[i].Current?.IsPortal == true { result = i }
    }
    return result
  }

  private func routeHasTransform(route List[NodeMount]) bool {
    for i in 0 ... route.Count {
      if route[i].Current?.HasVisualTransform == true { return true }
    }
    return false
  }

  private func mapRouteEvent(route List[NodeMount], x float32, y float32,
    previousX float32, previousY float32) bool {
    routePositions.Clear()
    routeDeltas.Clear()
    let portal = deepestPortal(route)
    var mappedX = x
    var mappedY = y
    var mappedPreviousX = previousX
    var mappedPreviousY = previousY
    var valid = true
    for i in 0 ... route.Count {
      guard let n = route[i].Current else { return false }
      if n.IsPortal {
        mappedX = x
        mappedY = y
        mappedPreviousX = previousX
        mappedPreviousY = previousY
        valid = true
      }
      let point = if valid { TransformGeometry.Unmap(n, mappedX, mappedY) } else { TransformPoint{} }
      let previous = if valid { TransformGeometry.Unmap(n, mappedPreviousX, mappedPreviousY) } else { TransformPoint{} }
      if !point.Valid || !previous.Valid {
        if i >= portal {
          routePositions.Clear()
          routeDeltas.Clear()
          return false
        }
        valid = false
        routePositions.Add(Point{ X: float64(x - n.Rect.X), Y: float64(y - n.Rect.Y) })
        routeDeltas.Add(Point{ X: float64(x - previousX), Y: float64(y - previousY) })
      } else {
        mappedX = point.X
        mappedY = point.Y
        mappedPreviousX = previous.X
        mappedPreviousY = previous.Y
        routePositions.Add(Point{ X: float64(mappedX - n.Rect.X), Y: float64(mappedY - n.Rect.Y) })
        routeDeltas.Add(Point{ X: float64(point.X - previous.X), Y: float64(point.Y - previous.Y) })
      }
    }
    return true
  }

  private func dispatchPointer(root Node?, kind PointerEventKind, x float32, y float32,
    dx float64, dy float64, button PointerButton, modifiers KeyModifiers, timeS float64 = 0.0) bool {
    guard let tree = root else { return false }
    var captured = false
    let pendingDrag = kind != PointerEventKind.Press && current.PointerDrag?.Started == false
    if (kind == PointerEventKind.Move || kind == PointerEventKind.Release) && current.CaptureTarget != nil {
      if !rebuildCapturePath(tree) {
        resetClickSequence()
        clearCapture(GestureCancelReason.OwnerUnavailable)
        return false
      }
      captured = true
    } else if pendingDrag {
      if !rebuildActivePath(tree) {
        clearCapture(GestureCancelReason.OwnerUnavailable)
        return false
      }
    } else {
      scratchChain.Clear()
      hitChainInto(tree, x, y, scratchChain)
      if chainDisabled(scratchChain) {
        if kind == PointerEventKind.Press { resetClickSequence() }
        scratchChain.Clear()
        return false
      }
    }
    let route = captured ? current.CapturePath : pendingDrag ? current.ActivePath : scratchChain
    if kind == PointerEventKind.Press {
      beginClickSequence(route, timeS, x, y, button)
      rememberActiveRoute(route)
    } else {
      invalidateMovedClickSequence(x, y)
      if kind == PointerEventKind.Release && button == current.LastPressButton {
        if captured || pendingDrag {
          scratchChain.Clear()
          hitChainInto(tree, x, y, scratchChain)
        }
        if chainDisabled(scratchChain) || clickSequenceTarget(scratchChain) != current.LastPressNode {
          current.LastPressNode = nil
        }
        if captured || pendingDrag { scratchChain.Clear() }
      }
    }
    let transformed = routeHasTransform(route)
    if transformed {
      let previousX = kind == PointerEventKind.Move ? x - float32(dx) : x
      let previousY = kind == PointerEventKind.Move ? y - float32(dy) : y
      if !mapRouteEvent(route, x, y, previousX, previousY) { return false }
    }
    dispatchGeneration++
    let generation = dispatchGeneration
    control.Begin(generation, current.CaptureTarget)
    let contact = current
    let routeCount = route.Count
    var prevented = false
    var interactiveChild = false
    try {
      for var i = route.Count; i > 0; i-- {
        let mount = route[i - 1]
        guard let n = mount.Current else { return true }
        let event = PointerEvent{
          Identity: current.Device == PointerDevice.Mouse ? nil : current,
          IsPrimary: isSemanticPrimary(),
          Pressure: float64(current.Pressure),
          Position: transformed ? routePositions[i - 1] : Point{ X: float64(x - n.Rect.X), Y: float64(y - n.Rect.Y) },
          WindowPosition: Point{ X: float64(x), Y: float64(y) },
          Delta: transformed ? routeDeltas[i - 1] : Point{ X: dx, Y: dy },
          Button: button,
          IsFromInteractiveChild: interactiveChild,
          ClickCount: kind != PointerEventKind.Move && button == current.LastPressButton ? current.LastPressCount : 0,
          Buttons: current.HeldButtons,
          Modifiers: modifiers,
          Control: control,
          Generation: generation,
        }
        control.SetCurrentTarget(generation, n)
        let callback = if kind == PointerEventKind.Press { n.OnPointerDown }
          else if kind == PointerEventKind.Move { n.OnPointerMove } else { n.OnPointerUp }
        let owner = callback != nil ? CellOwnership.InRoute(route, i - 1) : nil
        if current.PointerDrag != nil || kind == PointerEventKind.Press && n.OnPointerDrag != nil {
          dispatchPointerDrag(n, event, kind, route, i - 1, transformed)
        }
        try {
          CallbackDispatch.Invoke(callback, event, owner)
        } finally {
          control.ClearCurrentTarget(generation)
        }
        if current != contact || route.Count != routeCount || mount.Current == nil || !route[i - 1].Equals(mount) {
          current = contact
          return true
        }
        if control.PropagationStopped || n.FocusScopeBoundary { break }
        interactiveChild = interactiveChild || isInteractiveContent(n)
      }
      applyCaptureRequests(button, route)
      prevented = control.DefaultPrevented
    } finally {
      control.Finish(generation)
      if !captured { scratchChain.Clear() }
    }
    return prevented
  }

  private func cancelInteraction(root Node?, resolver Resolver, reason GestureCancelReason = GestureCancelReason.PointerCanceled) bool {
    if current.Canceling { return false }
    let hadInteraction = current.HeldButtons != PointerButtons.None || current.PressChain.Count > 0
      || current.DragEntry != nil || current.DragEditor != nil || current.DragSelectableScope != nil
      || hasScrollDrag()
      || current.ClickTarget != nil || current.CaptureTarget != nil || current.ActiveTarget != nil
      || currentOwnsDragState()
    if !hadInteraction {
      resetClickSequence()
      return false
    }
    let canceled = current.HeldButtons
    let contact = current
    contact.Canceling = true
    var failure Exception?
    try {
      try { cancelCurrentGestures(root, reason) } catch (error Exception) { failure = error }
      try { dispatchCancel(reason) } catch (error Exception) { failure ??= error }
      try { cancelCurrentDrag(root) } catch (error Exception) { failure ??= error }
    } finally {
      current = contact
      current.CanceledButtons = PointerButtons(int32(current.CanceledButtons) | int32(canceled))
      clearPressState(resolver)
      if isSemanticPrimary() {
        if let focusTarget = current.FocusTarget && focus.FocusedNode() == focusTarget {
          try { focus.SetFocus(resolver, nil) } catch (error Exception) { failure ??= error }
        }
      }
      current.FocusTarget = nil
      clearCapture()
      clearActiveRoute()
      current.HeldButtons = PointerButtons.None
      resetClickSequence()
      contact.Canceling = false
      clearPrimaryContact(current)
    }
    if let error = failure { ExceptionDispatchInfo.Capture(error).Throw() }
    return true
  }

  private func dispatchCancel(reason GestureCancelReason = GestureCancelReason.LostArbitration) {
    cancelPointerDrag(reason)
    let captured = current.CapturePath.Count > 0
    let route = captured ? current.CapturePath : current.ActivePath
    let positions = captured ? current.CapturePositions : current.ActivePositions
    if route.Count == 0 || !current.LastEventValid { return }
    dispatchGeneration++
    let generation = dispatchGeneration
    control.Begin(generation, nil)
    let contact = current
    let routeCount = route.Count
    var interactiveChild = false
    try {
      for var i = route.Count; i > 0; i-- {
        let mount = route[i - 1]
        guard let n = mount.Current else { continue }
        let event = PointerEvent{
          Identity: current.Device == PointerDevice.Mouse ? nil : current,
          IsPrimary: isSemanticPrimary(),
          Pressure: float64(current.Pressure),
          Position: positions[i - 1],
          WindowPosition: Point{ X: float64(current.LastEventX), Y: float64(current.LastEventY) },
          Delta: Point{},
          Button: PointerButton.None,
          IsFromInteractiveChild: interactiveChild,
          Buttons: PointerButtons.None,
          Modifiers: current.LastModifiers,
          Control: control,
          Generation: generation,
        }
        control.SetCurrentTarget(generation, n)
        try {
          if let cancel = n.OnPointerCancel {
            let owner = CellOwnership.InRoute(route, i - 1)
            CallbackDispatch.Invoke(cancel, event, owner)
          }
        } finally {
          control.ClearCurrentTarget(generation)
        }
        if current != contact || route.Count != routeCount || mount.Current == nil || !route[i - 1].Equals(mount) { return }
        if control.PropagationStopped || n.FocusScopeBoundary { break }
        interactiveChild = interactiveChild || isInteractiveContent(n)
      }
    } finally {
      control.Finish(generation)
    }
  }

  private func clearHover(resolver Resolver) {
    if hoverChain.Count == 0 { return }
    scratchChain.Clear()
    try { commitHoverRoute(resolver, hoverPositionX(), hoverPositionY()) }
    finally { scratchChain.Clear() }
  }

  private func hoverPositionX() float32 -> cursorValid ? cursor.X : current.LastEventX
  private func hoverPositionY() float32 -> cursorValid ? cursor.Y : current.LastEventY

  private func commitHoverRoute(resolver Resolver, x float32, y float32) {
    hoverGeneration++
    let generation = hoverGeneration
    let shared = sharedHoverPrefix(hoverChain, scratchChain)
    CellOwnership.CaptureRoute(scratchChain, scratchHoverOwners)
    setHoverState(hoverChain, shared, hoverChain.Count, false, resolver)
    setHoverState(scratchChain, shared, scratchChain.Count, true, resolver)
    let tmp = hoverChain
    hoverChain = scratchChain
    scratchChain = tmp
    let oldOwners = hoverOwners
    hoverOwners = scratchHoverOwners
    scratchHoverOwners = oldOwners
    let leaveFailure = dispatchHoverLeaves(scratchChain, scratchHoverOwners, shared, x, y)
    scratchHoverOwners.Clear()
    if generation != hoverGeneration {
      if let error = leaveFailure { ExceptionDispatchInfo.Capture(error).Throw() }
      return
    }
    let enterFailure = dispatchHoverEnters(hoverChain, hoverOwners, shared, x, y)
    if let error = leaveFailure ?? enterFailure { ExceptionDispatchInfo.Capture(error).Throw() }
  }

  private func sharedHoverPrefix(left List[NodeMount], right List[NodeMount]) int32 {
    var result int32
    let count = left.Count < right.Count ? left.Count : right.Count
    while result < count && left[result].Equals(right[result]) { result++ }
    return result
  }

  private func setHoverState(route List[NodeMount], start int32, end int32, hovered bool, resolver Resolver) {
    for i in start ... end {
      guard let n = hovered ? route[i].Current : route[i].Captured else { continue }
      if n.Hovered != hovered {
        n.Hovered = hovered
        resolver.Invalidate(n, false)
      }
    }
  }

  private func invokeHoverCallback(callback Action[PointerEvent]?, owner Cell?, n Node, x float32, y float32) Exception? {
    guard let handler = callback else { return nil }
    try {
      CallbackDispatch.Invoke(handler, hoverEvent(n, x, y), owner)
      return nil
    } catch (error Exception) {
      return error
    }
  }

  private func dispatchHoverLeaves(route List[NodeMount], owners List[Cell?], shared int32, x float32, y float32) Exception? {
    var failure Exception?
    let generation = hoverGeneration
    for var i = route.Count; i > shared; i-- {
      guard let n = route[i - 1].Captured else { continue }
      if let err = invokeHoverCallback(InputCallbacks.PointerLeave(n), owners[i - 1], n, x, y) { failure ??= err }
      if generation != hoverGeneration { break }
    }
    return failure
  }

  private func dispatchHoverEnters(route List[NodeMount], owners List[Cell?], shared int32, x float32, y float32) Exception? {
    var failure Exception?
    let generation = hoverGeneration
    for i in shared ... route.Count {
      guard let n = route[i].Current else { continue }
      if let err = invokeHoverCallback(InputCallbacks.PointerEnter(n), owners[i], n, x, y) { failure ??= err }
      if generation != hoverGeneration || route[i].Current == nil { break }
    }
    return failure
  }

  private func hoverEvent(n Node, x float32, y float32) PointerEvent {
    let point = TransformGeometry.WindowToNode(n, x, y)
    let position = if point.Valid {
      Point{ X: float64(point.X - n.Rect.X), Y: float64(point.Y - n.Rect.Y) }
    } else { Point{} }
    return PointerEvent{
      IsPrimary: true,
      Pressure: float64(current.Pressure),
      Position: position,
      WindowPosition: Point{ X: float64(x), Y: float64(y) },
      Delta: Point{},
      Button: PointerButton.None,
      Buttons: current.HeldButtons,
      Modifiers: current.LastModifiers,
    }
  }

  internal func RefreshHover(root Node?, resolver Resolver) bool {
    current = mouse
    if !cursorValid { return false }
    let moved = HandleMove(root, resolver, cursor.X, cursor.Y)
    return updateScrollHover(cursor.X, cursor.Y, resolver) || moved
  }

  internal func CurrentCursor() Cursor {
    current = mouse
    if hoverChain.Count == 0 { return Cursor.Default }
    guard let top = hoverChain[hoverChain.Count - 1].Current else { return Cursor.Default }
    if top.TextLinks != nil && TextLinks.HitTest(top, cursor.X, cursor.Y) >= 0 {
      return Cursor.Pointer
    }
    return top.Cursor
  }

  private func clearDragSelection() {
    current.DragEntry = nil
    current.DragEditor = nil
    current.DragSelectableScope = nil
    current.DragSelectionStarted = false
  }

  private func clearPressState(resolver Resolver) {
    current.TouchCaretPending = false
    current.TouchSelectionDeadline = Double.PositiveInfinity
    clearPressChain(resolver)
    clearDragSelection()
    clearScrollDrag()
    clearScrollbarPartPress(resolver)
    clearTouchPan()
    current.ClickTarget = nil
    current.PressedTextLinkNode = nil
    current.PressedTextLinkIndex = -1
  }

  private func clearPrimaryContact(contact PointerContact) {
    if contact.Device == PointerDevice.Touch && primaryTouch == contact { primaryTouch = nil }
    else if contact.Device == PointerDevice.Pen && primaryPen == contact { primaryPen = nil }
  }

  private func chainDragsWindow(chain List[NodeMount]) bool {
    var drags = false
    for i in 0 ... chain.Count {
      guard let child = chain[i].Current else { continue }
      if child.IsPortal { drags = false }
      if child.DragsWindow { drags = true }
    }
    return drags
  }

  private func chainHasDragSource(chain List[NodeMount]) bool {
    for var i = chain.Count; i > 0; i-- {
      guard let node = chain[i - 1].Current else { continue }
      if DragDropMetadata.Source(node) != nil { return true }
    }
    return false
  }

  internal func HitInfo(root Node?, x float32, y float32) InputHitInfo {
    guard let tree = root else { return InputHitInfo{} }
    var info InputHitInfo
    hitChain.Clear()
    hitChainInto(tree, x, y, hitChain)
    if chainDisabled(hitChain) {
      hitChain.Clear()
      return info
    }
    for i in 0 ... hitChain.Count {
      guard let child = hitChain[i].Current else { continue }
      if child.IsPortal { info.DragsWindow = false }
      if child.DragsWindow {
        info.DragsWindow = true
        info.HasContent = false
        info.HasActivation = false
      }
      if isInteractiveContent(child) { info.HasContent = true }
      if child.MaximizesWindow { info.MaximizeButton = true }
      if hasActivation(child) { info.HasActivation = true }
    }
    hitChain.Clear()
    return info
  }

  private func deepestClickable(chain List[NodeMount]) Node? {
    for var i = chain.Count; i > 0; i-- {
      guard let node = chain[i - 1].Current else { return nil }
      if hasActivation(node) { return node }
      if node.FocusScopeBoundary { break }
    }
    return nil
  }

  private func chainDisabled(chain List[NodeMount]) bool {
    if chain.Count == 0 { return false }
    guard let root = chain[0].Current, let target = chain[chain.Count - 1].Current else { return true }
    if root.HasFocusScopes && !FocusScopes.Allows(root, target) { return true }
    for mount in chain {
      guard let node = mount.Current else { return true }
      if node.Disabled { return true }
    }
    return false
  }

  private func sameNodes(a List[NodeMount], b List[NodeMount]) bool {
    if a.Count != b.Count { return false }
    for i in 0 ... a.Count {
      if !a[i].Equals(b[i]) { return false }
    }
    return true
  }

  private func containsNode(nodes List[NodeMount], target Node) bool {
    for i in 0 ... nodes.Count {
      if nodes[i].Current == target { return true }
    }
    return false
  }

  private func nodeVisibleInTree(root Node, target Node, hidden bool) bool {
    if hidden { return false }
    var cursor Node? = target
    while let node = cursor {
      if node.Retired || node.PaintInputHidden { return false }
      if node == root { return true }
      cursor = node.Parent
    }
    return false
  }

  private func pressChainVisible(root Node) bool {
    if current.PressChain.Count == 0 { return true }
    guard let target = current.PressChain[current.PressChain.Count - 1].Current else { return false }
    return nodeVisibleInTree(root, target, false) && canReceiveInput(target)
  }

  private func clearPressChain(resolver Resolver) {
    for i in 0 ... current.PressChain.Count {
      guard let n = current.PressChain[i].Captured else { continue }
      if n.PointerPressCount > 0 { n.PointerPressCount-- }
      if n.PointerPressCount == 0 && !n.KeyboardPressed && n.Pressed {
        n.Pressed = false
        resolver.Invalidate(n, false)
      }
    }
    current.PressChain.Clear()
  }
}

internal func containsPath(root Node, target Node) bool {
  var cursor Node? = target
  while let node = cursor {
    if node.Retired { return false }
    if node == root { return true }
    cursor = node.Parent
  }
  return false
}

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

internal class PointerContact {
  internal let Id int64
  internal let Device PointerDevice
  internal var PressChain List[NodeMount] = List[NodeMount]()
  internal var CapturePath List[NodeMount] = List[NodeMount]()
  internal var CapturePositions List[Point] = List[Point]()
  internal var ActivePath List[NodeMount] = List[NodeMount]()
  internal var ActivePositions List[Point] = List[Point]()
  internal var HeldButtons PointerButtons
  internal var CanceledButtons PointerButtons
  internal var Canceling bool
  internal var PointerDrag PointerDragState?
  internal var ScrollDrag PointerScrollDragState?
  internal var ScrollbarPress PointerScrollbarPressState?
  private var captureTargetMount NodeMount
  internal prop CaptureTarget Node? { get -> captureTargetMount.Current set -> captureTargetMount = NodeMount(value) }
  internal var CaptureButton PointerButton
  private var activeTargetMount NodeMount
  private var clickTargetMount NodeMount
  private var pressedTextLinkMount NodeMount
  private var dragEntryMount NodeMount
  private var dragEditorMount NodeMount
  private var dragSelectableScopeMount NodeMount
  internal prop ActiveTarget Node? { get -> activeTargetMount.Current set -> activeTargetMount = NodeMount(value) }
  internal prop ClickTarget Node? { get -> clickTargetMount.Current set -> clickTargetMount = NodeMount(value) }
  internal prop PressedTextLinkNode Node? { get -> pressedTextLinkMount.Current set -> pressedTextLinkMount = NodeMount(value) }
  internal var PressedTextLinkIndex int32 = -1
  internal prop DragEntry Node? { get -> dragEntryMount.Current set -> dragEntryMount = NodeMount(value) }
  internal prop DragEditor Node? { get -> dragEditorMount.Current set -> dragEditorMount = NodeMount(value) }
  internal prop DragSelectableScope Node? { get -> dragSelectableScopeMount.Current set -> dragSelectableScopeMount = NodeMount(value) }
  internal var DragSelectionStarted bool
  internal var TouchCaretPending bool
  internal var TouchSelectionDeadline float64 = Double.PositiveInfinity
  internal var TouchSelectionStartX float32
  internal var TouchSelectionStartY float32
  internal var TouchSelectionModifiers KeyModifiers
  internal var DragSelectionOrigin TextRange
  internal var LastPressT float64 = -10.0
  internal var LastPressX float32
  internal var LastPressY float32
  private var lastPressMount NodeMount
  internal prop LastPressNode Node? { get -> lastPressMount.Current set -> lastPressMount = NodeMount(value) }
  internal var LastPressButton PointerButton
  internal var LastPressCount int32
  internal var LastEventX float32
  internal var LastEventY float32
  internal var LastEventValid bool
  internal var LastModifiers KeyModifiers
  internal var Pressure float32
  private var focusTargetMount NodeMount
  internal prop FocusTarget Node? { get -> focusTargetMount.Current set -> focusTargetMount = NodeMount(value) }
  internal var TouchPan PointerTouchPanState?

  internal init(id int64, device PointerDevice) {
    Id = id
    Device = device
  }
}

internal data struct InputHitInfo {
  internal var HasContent bool
  internal var HasActivation bool
  internal var DragsWindow bool
  internal var MaximizeButton bool
}

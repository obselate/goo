package Goo

import System.Collections.Generic

internal class PointerScrollDragState {
  private var targetMount NodeMount
  internal prop Target Node? { get -> targetMount.Current set -> targetMount = NodeMount(value) }
  internal var Vertical bool
  internal var GrabOffset float32
}

internal class PointerScrollbarPressState {
  private var targetMount NodeMount
  internal prop Target Node? { get -> targetMount.Current set -> targetMount = NodeMount(value) }
  internal var Vertical bool
  internal var Thumb bool
}

internal partial class PointerInput {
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
    clearScrollbarPartPress(resolver)
    clearScrollHover(true, resolver)
  }

  private func scrollDragState() PointerScrollDragState? -> current.ScrollDrag
  private func hasScrollDrag() bool -> current.ScrollDrag != nil
  private func scrollbarPartPressState() PointerScrollbarPressState? -> current.ScrollbarPress

  private func scrollThumbAvailable(n Node, vertical bool) bool {
    guard let descriptor = if vertical { n.ScrollbarY } else { n.ScrollbarX } else { return false }
    if descriptor.Thumb == nil || n.Retired || !canReceiveInput(n)
      || (vertical ? n.ScrollbarVisibilityY : n.ScrollbarVisibilityX) == ScrollbarVisibility.Hidden {
      return false
    }
    if n.Kind == NodeKind.Editor { ScrollState.SyncEditor(n) }
    var geometry ScrollThumbGeometry
    return if vertical { verticalScrollThumb(n, out geometry) } else { horizontalScrollThumb(n, out geometry) }
  }

  private func tryBeginScrollInteraction(root Node, resolver Resolver, x float32, y float32) bool {
    if current.CaptureTarget != nil { return false }
    scratchChain.Clear()
    try {
      hitChainInto(root, x, y, scratchChain)
      if chainDisabled(scratchChain) { return false }
      for var i = scratchChain.Count; i > 0; i-- {
        guard let n = scratchChain[i - 1].Current else { continue }
        if n.Retired || !canReceiveInput(n) { continue }
        if n.Kind == NodeKind.Editor { ScrollState.SyncEditor(n) }
        let point = TransformGeometry.WindowToNode(n, x, y)
        if !point.Valid { continue }
        if tryBeginScrollAxis(n, true, point.X, point.Y, resolver)
          || tryBeginScrollAxis(n, false, point.X, point.Y, resolver) {
          current.ActiveTarget = n
          rebuildActivePath(root)
          return true
        }
        if n.IsPortal { break }
      }
      return false
    } finally {
      scratchChain.Clear()
    }
  }

  private func tryBeginScrollAxis(n Node, vertical bool, x float32, y float32, resolver Resolver) bool {
    guard let value = if vertical { n.ScrollbarY } else { n.ScrollbarX } else { return false }
    let visibility = if vertical { n.ScrollbarVisibilityY } else { n.ScrollbarVisibilityX }
    if visibility == ScrollbarVisibility.Hidden || (value.Track == nil && value.Thumb == nil) { return false }
    var geometry ScrollThumbGeometry
    let available = if vertical { verticalScrollThumb(n, out geometry) } else { horizontalScrollThumb(n, out geometry) }
    if !available || !geometry.HitBounds.Contains(x, y) { return false }
    if ScrollState.Hover(n, vertical, true) { scrollRectsDirty = true }
    if value.Thumb != nil && scrollThumbContains(n, geometry, x, y) {
      let grabOffset = vertical ? y - geometry.Bounds.Y : x - geometry.Bounds.X
      beginScrollDrag(n, vertical, grabOffset, resolver)
      return true
    }
    if value.Track != nil {
      let pointer = vertical ? y : x
      let thumb = vertical ? geometry.Bounds.Y : geometry.Bounds.X
      return beginScrollPage(n, vertical, pointer, pointer < thumb, resolver)
    }
    return false
  }

  private func beginScrollDrag(n Node, vertical bool, grabOffset float32, resolver Resolver) {
    clearScrollbarPress(resolver)
    current.ClickTarget = nil
    let drag = current.ScrollDrag ?? PointerScrollDragState()
    drag.Target = n
    drag.Vertical = vertical
    drag.GrabOffset = grabOffset
    current.ScrollDrag = drag
    setScrollbarPress(n, vertical, true)
    ScrollbarParts.SetPartPressed(n, vertical, true, true, resolver)
    ScrollState.Capture(n, vertical, true)
    scrollRectsDirty = true
  }

  private func beginScrollPage(n Node, vertical bool, pointer float32, before bool, resolver Resolver) bool {
    let page = vertical ? scrollViewportHeight(n) : scrollViewportWidth(n)
    if page <= 0.0F { return false }
    let currentOffset = vertical ? n.ScrollY : n.ScrollX
    let target = before ? currentOffset - page : currentOffset + page
    if vertical { ScrollState.To(n, n.ScrollX, target, false) }
    else { ScrollState.To(n, target, n.ScrollY, false) }
    clearScrollbarPress(resolver)
    setScrollbarPress(n, vertical, false)
    ScrollbarParts.SetPartPressed(n, vertical, false, true, resolver)
    current.ClickTarget = nil
    scrollRectsDirty = true
    return true
  }

  private func setScrollbarPress(target Node, vertical bool, thumb bool) {
    let press = current.ScrollbarPress ?? PointerScrollbarPressState()
    press.Target = target
    press.Vertical = vertical
    press.Thumb = thumb
    current.ScrollbarPress = press
  }

  private func clearScrollbarPress(resolver Resolver) {
    clearPressChain(resolver)
    clearDragSelection()
    clearDragCandidate()
  }

  private func clearScrollbarPartPress(resolver Resolver) {
    if let state = current.ScrollbarPress {
      if let target = state.Target {
        ScrollbarParts.SetPartPressed(target, state.Vertical, state.Thumb, false, resolver)
      }
      current.ScrollbarPress = nil
    }
  }

  private func updateScrollDrag(root Node?, x float32, y float32) bool {
    guard let tree = root, let state = current.ScrollDrag, let n = state.Target else {
      clearScrollDrag()
      return false
    }
    if n.Retired || !containsPath(tree, n) || !scrollThumbAvailable(n, state.Vertical) {
      clearScrollDrag()
      return false
    }
    let point = TransformGeometry.WindowToNode(n, x, y)
    if !point.Valid {
      clearScrollDrag()
      return false
    }
    var geometry ScrollThumbGeometry
    let available = if state.Vertical { verticalScrollThumb(n, out geometry) } else { horizontalScrollThumb(n, out geometry) }
    if !available {
      clearScrollDrag()
      return false
    }
    let pointer = state.Vertical ? point.Y : point.X
    let offset = scrollOffsetFromThumb(geometry, pointer, state.GrabOffset)
    let nextX = state.Vertical ? n.ScrollX : offset
    let nextY = state.Vertical ? offset : n.ScrollY
    if ScrollState.To(n, nextX, nextY, true) { scrollRectsDirty = true }
    return true
  }

  private func clearScrollDrag() {
    if let state = current.ScrollDrag {
      if let target = state.Target { ScrollState.Capture(target, state.Vertical, false) }
      current.ScrollDrag = nil
      scrollRectsDirty = true
    }
  }

  private func clearScrollHoverAxis(node Node?, vertical bool, reset bool, resolver Resolver) bool {
    guard let n = node else { return false }
    let changed = if reset {
      ScrollState.ResetActivity(n)
      true
    } else { ScrollState.Hover(n, vertical, false) }
    ScrollbarParts.SetHovered(n, vertical, false, resolver)
    return changed
  }

  private func clearScrollHover(reset bool, resolver Resolver) {
    var changed = clearScrollHoverAxis(scrollHoverHorizontalMount.Current, false, reset, resolver)
    changed = clearScrollHoverAxis(scrollHoverVerticalMount.Current, true, reset, resolver) || changed
    scrollHoverHorizontalMount = NodeMount{}
    scrollHoverVerticalMount = NodeMount{}
    if changed { scrollRectsDirty = true }
  }

  internal func ScrollbarAt(root Node, x float32, y float32) bool {
    hitChain.Clear()
    hitChainInto(root, x, y, hitChain)
    scrollbarsAt(x, y, hitChain, out var horizontal, out var vertical)
    hitChain.Clear()
    return horizontal != nil || vertical != nil
  }

  private func scrollbarsAt(x float32, y float32, chain List[NodeMount],
    out horizontal Node?, out vertical Node?) {
    horizontal = nil
    vertical = nil
    if chainDisabled(chain) { return }
    for var i = chain.Count; i > 0; i-- {
      guard let n = chain[i - 1].Current else { continue }
      if n.Retired || !canReceiveInput(n) { continue }
      if n.Kind == NodeKind.Editor { ScrollState.SyncEditor(n) }
      let point = TransformGeometry.WindowToNode(n, x, y)
      if !point.Valid { continue }
      if vertical == nil && scrollbarContains(n, true, point.X, point.Y) { vertical = n }
      if horizontal == nil && scrollbarContains(n, false, point.X, point.Y) { horizontal = n }
      if vertical != nil && horizontal != nil { break }
      if n.IsPortal { break }
    }
  }

  private func scrollbarContains(n Node, vertical bool, x float32, y float32) bool {
    var geometry ScrollThumbGeometry
    let available = if vertical { verticalScrollThumb(n, out geometry) } else { horizontalScrollThumb(n, out geometry) }
    return available && geometry.HitBounds.Contains(x, y)
  }

  private func updateScrollHoverAxis(ref mount NodeMount, next Node?, vertical bool, resolver Resolver) bool {
    let previous = mount.Current
    if previous == next { return false }
    var changed = false
    if let prev = previous {
      changed = ScrollState.Hover(prev, vertical, false) || changed
      ScrollbarParts.SetHovered(prev, vertical, false, resolver)
    }
    mount = NodeMount(next)
    if let target = next {
      changed = ScrollState.Hover(target, vertical, true) || changed
      ScrollbarParts.SetHovered(target, vertical, true, resolver)
    }
    return changed
  }

  private func updateScrollHover(x float32, y float32, resolver Resolver) bool {
    scrollbarsAt(x, y, hoverChain, out var horizontal, out var vertical)
    var changed = updateScrollHoverAxis(&scrollHoverHorizontalMount, horizontal, false, resolver)
    changed = updateScrollHoverAxis(&scrollHoverVerticalMount, vertical, true, resolver) || changed
    if changed { scrollRectsDirty = true }
    return changed
  }
}

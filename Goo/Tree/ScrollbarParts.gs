package Goo

import System
import System.Collections.Generic

internal class ScrollbarPartState {
  // Slots: 0 = HorizontalTrack, 1 = HorizontalThumb, 2 = VerticalTrack, 3 = VerticalThumb
  internal let Slots []Node? = [4]Node?
  internal let Parts List[Node] = List[Node]()
  internal let Active List[Node] = List[Node]()
  internal var Queued bool
}

internal partial class ScrollbarParts {
  shared {
    private let empty List[Node] = List[Node]()
    private var layoutDepth int32

    private func slotIndex(vertical bool, thumb bool) int32 -> (vertical ? 2 : 0) + (thumb ? 1 : 0)

    internal func Dispose(owner Node) {
      guard let state = stateFor(owner, false) else { return }
      state.Queued = false
      owner.ScrollbarPartState = nil
      disposeParts(state)
    }

    internal func InvalidateInherited(resolver Resolver, owner Node, fields StyleMask) {
      guard let state = stateFor(owner, false) else { return }
      if styleMaskEmpty(fields) { return }
      for i in 0 ... 4 {
        if let root = state.Slots[i] { resolver.InvalidateInherited(root, fields) }
      }
    }

    internal func Children(owner Node) IList[Node] ->
      if let state = stateFor(owner, false) { state.Parts } else { empty }

    internal func ActiveChildren(owner Node) IList[Node] {
      guard let state = stateFor(owner, false) else { return empty }
      state.Active.Clear()
      for part in state.Parts {
        if IsActive(owner, part) { state.Active.Add(part) }
      }
      return state.Active
    }

    internal func IsVertical(owner Node, part Node) bool ->
      if let state = stateFor(owner, false) { state.Slots[2] == part || state.Slots[3] == part } else { false }

    internal func IsActive(owner Node, part Node) bool {
      guard let state = stateFor(owner, false) else { return false }
      if part.Retired || part.PaintInputHidden { return false }
      let vertical = state.Slots[2] == part || state.Slots[3] == part
      if scrollbarAlpha(owner, vertical) <= 0.0F { return false }
      var geometry ScrollThumbGeometry
      let hasGeometry = vertical ? verticalScrollThumb(owner, out geometry) : horizontalScrollThumb(owner, out geometry)
      if !hasGeometry { return false }
      let baseSlot = vertical ? 2 : 0
      if state.Slots[baseSlot] == part {
        return geometry.TrackBounds.W > 0.0F && geometry.TrackBounds.H > 0.0F
      }
      if state.Slots[baseSlot + 1] == part {
        return geometry.Bounds.W > 0.0F && geometry.Bounds.H > 0.0F
      }
      return false
    }

    internal func SetHovered(owner Node, vertical bool, value bool, resolver Resolver) {
      guard let state = stateFor(owner, false) else { return }
      let baseSlot = vertical ? 2 : 0
      setHovered(state.Slots[baseSlot], value, resolver)
      setHovered(state.Slots[baseSlot + 1], value, resolver)
    }

    internal func IsPart(n Node) bool -> if let owner = n.Parent { Children(owner).Contains(n) } else { false }

    private func setHovered(part Node?, value bool, resolver Resolver) {
      guard let root = part else { return }
      if root.Retired || root.Hovered == value { return }
      root.Hovered = value
      resolver.Invalidate(root, false)
    }

    internal func SetPartPressed(owner Node, vertical bool, thumb bool, value bool, resolver Resolver) {
      guard let state = stateFor(owner, false) else { return }
      guard let root = state.Slots[slotIndex(vertical, thumb)] else { return }
      if root.Retired { return }
      if value {
        root.PointerPressCount++
        if !root.Pressed {
          root.Pressed = true
          resolver.Invalidate(root, false)
        }
        return
      }
      if root.PointerPressCount > 0 { root.PointerPressCount-- }
      let pressed = root.PointerPressCount > 0 || root.KeyboardPressed
      if root.Pressed != pressed {
        root.Pressed = pressed
        resolver.Invalidate(root, false)
      }
    }

    internal func ArrangeOwner(node Node, layout Layout) {
      if layoutDepth != 0 { return }
      layoutDepth++
      try { layoutOwner(node, layout) }
      finally { layoutDepth-- }
    }

    private func layoutOwner(node Node, layout Layout) {
      guard let state = stateFor(node, false) else { return }
      arrangeAxis(node, state, false, layout)
      arrangeAxis(node, state, true, layout)
    }

    private func arrangeAxis(node Node, state ScrollbarPartState, vertical bool, layout Layout) {
      let baseSlot = vertical ? 2 : 0
      let track = state.Slots[baseSlot]
      let thumb = state.Slots[baseSlot + 1]
      if track == nil && thumb == nil { return }
      var geometry ScrollThumbGeometry
      let hasGeometry = vertical ? verticalScrollThumb(node, out geometry) : horizontalScrollThumb(node, out geometry)
      if !hasGeometry { return }
      if let t = track { layoutPart(t, geometry.TrackBounds, layout) }
      if let t = thumb { layoutPart(t, thumbBounds(t, geometry.Bounds, vertical), layout) }
    }

    private func stateFor(owner Node, create bool = true) ScrollbarPartState? {
      if let state = owner.ScrollbarPartState { return state }
      if !create { return nil }
      let next = ScrollbarPartState()
      owner.ScrollbarPartState = next
      return next
    }

    private func disposeParts(state ScrollbarPartState) {
      var failure Exception?
      for i in 0 ... 4 {
        failure = disposePart(state.Slots[i], failure)
        state.Slots[i] = nil
      }
      state.Parts.Clear()
      state.Active.Clear()
      if let error = failure { System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw() }
    }

    private func disposePart(root Node?, failure Exception?) Exception? {
      if let node = root {
        try { NodeLifecycle.DisposeTree(node) }
        catch (error Exception) { return failure ?? error }
      }
      return failure
    }

    private func thumbBounds(thumb Node, bounds Rect, vertical bool) Rect {
      let size = vertical ? thumb.Width : thumb.Height
      if !size.HasMagnitude { return bounds }
      let track = vertical ? bounds.W : bounds.H
      let cross = MathF.Min(track, size.IsPercent ? track * size.Value / 100.0F : size.Value)
      let offset = (track - cross) * 0.5F
      return vertical ? Rect{ X: bounds.X + offset, Y: bounds.Y, W: cross, H: bounds.H }
        : Rect{ X: bounds.X, Y: bounds.Y + offset, W: bounds.W, H: cross }
    }

    private func layoutPart(root Node, bounds Rect, layout Layout) {
      root.HitContained = false
      root.PaintContained = false
      root.SubtreeCullable = false
      if bounds.W <= 0.0F || bounds.H <= 0.0F {
        root.Rect = bounds
        return
      }
      let density = root.Parent?.LogicalLayout.Density ?? layout.Density
      let engine = layout.Engine
      var request = engine.RootRequest(bounds.W, bounds.H, density, root.Direction)
      request.Override = FlexOverride.AssignedBox
      request.Width = FlexConstraint.Exact(bounds.W)
      request.Height = FlexConstraint.Exact(bounds.H)
      layout.resolveSubtreeLengths(root, CustomLayouts.ViewportWidth, CustomLayouts.ViewportHeight)
      engine.ArrangeSubtree(root, request)
      let previousPhase = layout.TransitionPhase
      layout.TransitionPhase = LayoutTransitionPhase.Immediate
      try {
        layout.readRect(
          root,
          bounds.X,
          bounds.Y,
          placementX: -root.LogicalLayout.Snapped.X,
          placementY: -root.LogicalLayout.Snapped.Y
        )
      } finally {
        layout.TransitionPhase = previousPhase
      }
      root.Rect = bounds
      root.HitContained = false
      root.PaintContained = false
      root.SubtreeCullable = false
    }
  }
}

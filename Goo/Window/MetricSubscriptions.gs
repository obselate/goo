package Goo

import System
import System.Collections.Generic

internal open class MetricSubscription[T] {
  internal event Callbacks Action[T]
  internal var Last T

  internal prop HasCallbacks bool { get -> Callbacks != nil }

  internal func AddCallback(callback Action[T]) { Callbacks += callback }
  internal func RemoveCallback(callback Action[T]) { Callbacks -= callback }
  internal func Notify(value T) { Callbacks?.Invoke(value) }
}

internal class ElementMetricSubscription : MetricSubscription[ElementMetrics] {
  internal var HasLast bool
  internal var Previous ElementMetrics
  internal var HasPrevious bool
  internal var Alternations int32
  internal var Registration ElementMetricRegistration?
}

internal class ElementMetricRegistration(handle ElementHandle) {
  internal let Handle ElementHandle = handle
  internal var Active bool
}

internal class WindowMetricSubscription : MetricSubscription[WindowMetrics] {
  internal var HasLast bool
  internal var Reported WindowMetrics
  internal var HasReported bool
  internal var Elements List[ElementMetricRegistration]?
  internal var ElementsPending bool
  internal var WindowPending bool
  internal var ElementsDelivering bool
  internal var ElementsNeedCompaction bool
}

internal class MetricSubscriptions {
  shared {
    internal func AddElement(handle ElementHandle, callback Action[ElementMetrics]) {
      if callback == nil { throw ArgumentNullException("callback") }
      if let owner = handle.AttachedWindow() { owner.RequireElementHandleThread("ElementHandle.MetricsChanged") }
      let state = handle.metricState ?? ElementMetricSubscription()
      handle.metricState = state
      state.AddCallback(callback)
      if let owner = handle.AttachedWindow() {
        attachElement(handle, owner, state)
        owner.WakeMetricSubscribers()
      }
    }

    internal func RemoveElement(handle ElementHandle, callback Action[ElementMetrics]) {
      if callback == nil { return }
      if let owner = handle.AttachedWindow() { owner.RequireElementHandleThread("ElementHandle.MetricsChanged") }
      guard let state = handle.metricState else { return }
      state.RemoveCallback(callback)
      if state.HasCallbacks { return }
      removeElement(handle, state)
      handle.metricState = nil
    }

    internal func AttachElement(handle ElementHandle, owner Window?) {
      guard let window = owner, let state = handle.metricState else { return }
      if !state.HasCallbacks { return }
      attachElement(handle, window, state)
      window.WakeMetricSubscribers()
    }

    internal func DetachElement(handle ElementHandle, owner Window?) {
      guard let window = owner, let state = handle.metricState else { return }
      if !state.HasCallbacks { return }
      guard let wState = window.metricState, let registration = state.Registration else { return }
      registration.Active = false
      wState.ElementsPending = true
      wState.ElementsNeedCompaction = true
      window.WakeMetricSubscribers()
    }

    internal func AddWindow(owner Window, callback Action[WindowMetrics]) {
      if callback == nil { throw ArgumentNullException("callback") }
      owner.RequireElementHandleThread("Window.MetricsChanged")
      let state = owner.metricState ?? WindowMetricSubscription()
      owner.metricState = state
      state.AddCallback(callback)
      if !state.HasLast {
        state.WindowPending = true
        owner.WakeMetricSubscribers()
      }
    }

    internal func RemoveWindow(owner Window, callback Action[WindowMetrics]) {
      if callback == nil { return }
      owner.RequireElementHandleThread("Window.MetricsChanged")
      guard let state = owner.metricState else { return }
      state.RemoveCallback(callback)
      if !state.HasCallbacks {
        state.HasLast = false
        state.WindowPending = false
        if state.Elements?.Count == 0 { owner.metricState = nil }
      }
    }

    internal func MarkWindowDirty(owner Window) {
      guard let state = owner.metricState else { return }
      if !state.HasCallbacks { return }
      state.WindowPending = true
      owner.WakeMetricSubscribers()
    }

    internal func ReportWindowMetrics(owner Window, metrics WindowMetrics) {
      guard let state = owner.metricState else { return }
      state.Reported = metrics
      state.HasReported = true
      MarkWindowDirty(owner)
    }

    internal func ReportedWindowMetrics(owner Window) WindowMetrics? ->
      if let state = owner.metricState && state.HasReported { state.Reported } else { nil }

    internal func MarkElementsDirty(owner Window) {
      guard let state = owner.metricState else { return }
      if state.Elements?.Count == 0 { return }
      state.ElementsPending = true
    }

    internal func Flush(owner Window) {
      owner.FlushElementRequests()
      guard let state = owner.metricState else { return }
      let windowPending = state.WindowPending
      let elementsPending = state.ElementsPending
      let elementCount = elementsPending ? (state.Elements?.Count ?? 0) : 0
      state.WindowPending = false
      state.ElementsPending = false
      state.ElementsDelivering = true
      var completed = false
      try {
        flushWindow(owner, state, windowPending)
        if elementsPending {
          for i in 0 ... elementCount { notifyElement(state.Elements!![i].Handle) }
        }
        completed = true
      } finally {
        state.ElementsDelivering = false
        compactElements(state)
        if !completed {
          state.WindowPending = true
          state.ElementsPending = true
        }
      }
    }

    internal func ClearWindow(owner Window) {
      guard let state = owner.metricState else { return }
      state.Elements?.Clear()
      state.ElementsPending = false
      state.WindowPending = false
      owner.metricState = nil
    }

    internal func HasDemand(owner Window) bool ->
      if let state = owner.metricState { state.WindowPending || state.ElementsPending } else { false }

    private func flushWindow(owner Window, state WindowMetricSubscription, accepted bool) {
      if !accepted || !state.HasCallbacks { return }
      let next = owner.CurrentWindowMetrics()
      if state.HasLast && sameWindowMetrics(state.Last, next) { return }
      state.Last = next
      state.HasLast = true
      state.Notify(next)
    }

    private func notifyElement(handle ElementHandle) {
      guard let state = handle.metricState else { return }
      if !state.HasCallbacks { return }
      let next = captureElement(handle)
      if state.HasLast && sameElementMetrics(state.Last, next) { return }
      if handle.AttachedWindow()?.DiagnosticsSession != nil {
        if state.HasPrevious && sameElementMetrics(state.Previous, next) {
          if state.Alternations < 9 { state.Alternations++ }
          if state.Alternations == 8 {
            let first = state.Last.BorderBox
            let second = next.BorderBox
            Console.Error.WriteLine("Goo diagnostics: element '${handle.AttachedNode()?.Key ?? "<unkeyed>"}' metrics alternate between ${first.Width}x${first.Height} and ${second.Width}x${second.Height}.")
          }
        } else {
          state.Alternations = 0
        }
        state.Previous = state.Last
        state.HasPrevious = state.HasLast
      } else {
        state.HasPrevious = false
        state.Alternations = 0
      }
      state.Last = next
      state.HasLast = true
      state.Notify(next)
    }

    private func captureElement(handle ElementHandle) ElementMetrics {
      guard let node = handle.AttachedNode() else { return ElementMetrics{} }
      if node.Retired || !ElementHandles.Owns(node, handle) { return ElementMetrics{} }
      let maximum = scrollRange(node)
      return ElementMetrics{
        IsMounted: true,
        BorderBox: ElementHandles.BorderBox(node),
        RawBorderBox: ElementHandles.RawBorderBox(node),
        ContentBox: ElementHandles.ContentBox(node),
        ScrollOffset: Point{ X: float64(node.ScrollX), Y: float64(node.ScrollY) },
        ScrollRange: maximum,
        IsAtEndX: atScrollEnd(float64(node.ScrollX), maximum.X, handle.AttachedWindow()?.RenderScale.X ?? 1.0F),
        IsAtEndY: atScrollEnd(float64(node.ScrollY), maximum.Y, handle.AttachedWindow()?.RenderScale.Y ?? 1.0F),
      }
    }

    private func attachElement(handle ElementHandle, owner Window, state ElementMetricSubscription) {
      let wState = owner.metricState ?? WindowMetricSubscription()
      owner.metricState = wState
      let elements = wState.Elements ?? List[ElementMetricRegistration]()
      wState.Elements = elements
      let entry = state.Registration ?? ElementMetricRegistration(handle)
      state.Registration = entry
      let wasInactive = !entry.Active
      entry.Active = true
      if !elements.Contains(entry) { elements.Add(entry) }
      if wasInactive { wState.ElementsPending = true }
    }

    private func removeElement(handle ElementHandle, state ElementMetricSubscription) {
      guard let registration = state.Registration else { return }
      registration.Active = false
      guard let owner = handle.AttachedWindow(), let wState = owner.metricState else { return }
      if wState.ElementsDelivering {
        wState.ElementsNeedCompaction = true
      } else if let elements = wState.Elements {
        let index = elements.IndexOf(registration)
        if index >= 0 { removeAt(elements, index) }
      }
    }

    private func compactElements(state WindowMetricSubscription) {
      if !state.ElementsNeedCompaction { return }
      state.ElementsNeedCompaction = false
      guard let elements = state.Elements else { return }
      var i = elements.Count - 1
      while i >= 0 {
        if !elements[i].Active { removeAt(elements, i) }
        i--
      }
    }

    private func removeAt(values List[ElementMetricRegistration], index int32) {
      let last = values.Count - 1
      if index < last { values[index] = values[last] }
      values.RemoveAt(last)
    }
  }
}

private func sameElementMetrics(left ElementMetrics, right ElementMetrics) bool ->
  left.IsMounted == right.IsMounted && sameElementRect(left.BorderBox, right.BorderBox)
    && sameElementRect(left.RawBorderBox, right.RawBorderBox)
    && sameElementRect(left.ContentBox, right.ContentBox)
    && left.ScrollOffset.X == right.ScrollOffset.X && left.ScrollOffset.Y == right.ScrollOffset.Y
    && left.ScrollRange.X == right.ScrollRange.X && left.ScrollRange.Y == right.ScrollRange.Y
    && left.IsAtEndX == right.IsAtEndX && left.IsAtEndY == right.IsAtEndY

private func sameElementRect(left ElementRect, right ElementRect) bool ->
  left.X == right.X && left.Y == right.Y && left.Width == right.Width && left.Height == right.Height

private func sameWindowMetrics(left WindowMetrics, right WindowMetrics) bool ->
  left.NativeWidth == right.NativeWidth && left.NativeHeight == right.NativeHeight
    && left.FramebufferWidth == right.FramebufferWidth && left.FramebufferHeight == right.FramebufferHeight
    && left.DisplayScaleX == right.DisplayScaleX && left.DisplayScaleY == right.DisplayScaleY
    && left.UiScale == right.UiScale

internal func atScrollEnd(offset float64, maximum float64, scale float32) bool ->
  maximum == 0.0 || Math.Abs(maximum - offset) <= 1.0 / float64(scale > 0.0F ? scale : 1.0F)

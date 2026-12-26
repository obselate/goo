package Goo

import System
import System.Collections.Generic

internal sealed class ElementMetricSubscription {
  internal var Callbacks CellHandlers[Action[ElementMetrics]]
  internal var Last ElementMetrics
  internal var HasLast bool
  internal var Registration ElementMetricRegistration?
  /// Counts the followed getters below that a Cell reads.
  internal var Reads int32
  internal var IsMounted WindowDependency[bool]?
  internal var IsFocused WindowDependency[bool]?
  internal var IsFocusVisible WindowDependency[bool]?
  internal var BorderBox WindowDependency[ElementRect]?
  internal var RawBorderBox WindowDependency[ElementRect]?
  internal var ContentBox WindowDependency[ElementRect]?
  internal var ScrollOffset WindowDependency[Point]?
  internal var ScrollRange WindowDependency[Point]?
  internal var IsAtEndX WindowDependency[bool]?
  internal var IsAtEndY WindowDependency[bool]?
  internal var VisibleAnchor WindowDependency[VirtualScrollAnchor?]?
  internal var IsScrollSettling WindowDependency[bool]?

  internal prop Wanted bool { get -> !Callbacks.IsEmpty || Reads != 0 }

  internal func Followed[T any]() WindowDependency[T] ->
    WindowDependency[T]((has bool) -> { Reads += has ? 1 : -1 })

  internal func SyncReads(h ElementHandle) {
    if Reads == 0 { return }
    IsMounted?.Sync(h.IsMounted)
    IsFocused?.Sync(h.IsFocused)
    IsFocusVisible?.Sync(h.IsFocusVisible)
    BorderBox?.Sync(h.BorderBox)
    RawBorderBox?.Sync(h.RawBorderBox)
    ContentBox?.Sync(h.ContentBox)
    ScrollOffset?.Sync(h.ScrollOffset)
    ScrollRange?.Sync(h.ScrollRange)
    IsAtEndX?.Sync(h.IsAtEndX)
    IsAtEndY?.Sync(h.IsAtEndY)
    VisibleAnchor?.Sync(h.VisibleAnchor)
    IsScrollSettling?.Sync(h.IsScrollSettling)
  }
}

internal sealed class ElementMetricRegistration(handle ElementHandle) {
  internal let Handle ElementHandle = handle
  internal var Active bool
}

internal sealed class WindowMetricSubscription {
  internal var Callbacks CellHandlers[Action[WindowMetrics]]
  internal var Last WindowMetrics
  internal var HasLast bool
  internal var Reported WindowMetrics
  internal var HasReported bool
  internal var Elements List[ElementMetricRegistration]?
  internal var ElementsPending bool
  internal var WindowPending bool
  internal var ElementsDelivering bool
  internal var ElementsNeedCompaction bool
}

internal shared class MetricSubscriptions {
  private func deliver[T any](ref hasLast bool, ref last T, next T, handlers CellHandlers[Action[T]]) {
    if hasLast && EqualityComparer[T].Default.Equals(last, next) { return }
    last = next
    hasLast = true
    handlers.RaiseFrame(next, (h, value) -> h(value))
  }

  internal func AddElement(handle ElementHandle, callback Action[ElementMetrics]) {
    if callback == nil { return }
    handle.AttachedWindow()?.RequireElementHandleThread("ElementHandle.MetricsChanged")
    let st = handle.metricState ??= ElementMetricSubscription()
    st.Callbacks.Add(callback)
    if let owner = handle.AttachedWindow() {
      if !st.HasLast && handle.AttachedAt != owner.MetricFlushes {
        st.Last = captureElement(handle)
        st.HasLast = true
      }
      attachElement(handle, owner, st)
      owner.wakeHost()
    }
  }

  /// Checks the followed getters of this handle after each layout.
  internal func Watch(handle ElementHandle) {
    guard let owner = handle.AttachedWindow(), let st = handle.metricState else { return }
    if st.Registration?.Active != true { attachElement(handle, owner, st) }
  }

  internal func RemoveElement(handle ElementHandle, callback Action[ElementMetrics]) {
    if callback == nil { return }
    handle.AttachedWindow()?.RequireElementHandleThread("ElementHandle.MetricsChanged")
    guard let st = handle.metricState else { return }
    st.Callbacks.Remove(callback)
    if !st.Callbacks.IsEmpty { return }
    st.HasLast = false
    if st.Reads != 0 { return }
    if let reg = st.Registration {
      reg.Active = false
      if let ws = handle.AttachedWindow()?.metricState {
        if ws.ElementsDelivering { ws.ElementsNeedCompaction = true }
        else { ws.Elements?.Remove(reg) }
      }
    }
    handle.metricState = nil
  }

  internal func AttachElement(handle ElementHandle, owner Window?) {
    guard let win = owner, let st = handle.metricState else { return }
    if !st.Wanted { return }
    attachElement(handle, win, st)
    win.wakeHost()
  }

  internal func DetachElement(handle ElementHandle, owner Window?) {
    guard let win = owner, let st = handle.metricState else { return }
    if !st.Wanted { return }
    guard let ws = win.metricState, let reg = st.Registration else { return }
    reg.Active = false
    ws.ElementsPending = true
    ws.ElementsNeedCompaction = true
    win.wakeHost()
  }

  internal func AddWindow(owner Window, callback Action[WindowMetrics]) {
    if callback == nil { return }
    owner.RequireElementHandleThread("Window.MetricsChanged")
    let st = owner.metricState ??= WindowMetricSubscription()
    st.Callbacks.Add(callback)
    if st.HasLast { return }
    if owner.MetricFlushes != 0 {
      st.Last = owner.CurrentWindowMetrics()
      st.HasLast = true
      return
    }
    st.WindowPending = true
    owner.wakeHost()
  }

  internal func RemoveWindow(owner Window, callback Action[WindowMetrics]) {
    if callback == nil { return }
    owner.RequireElementHandleThread("Window.MetricsChanged")
    guard let st = owner.metricState else { return }
    st.Callbacks.Remove(callback)
    if !st.Callbacks.IsEmpty { return }
    st.HasLast = false
    st.WindowPending = false
    if st.Elements?.Count == 0 { owner.metricState = nil }
  }

  internal func MarkWindowDirty(owner Window) {
    guard let st = owner.metricState else { return }
    if st.Callbacks.IsEmpty { return }
    st.WindowPending = true
    owner.wakeHost()
  }

  internal func ReportWindowMetrics(owner Window, metrics WindowMetrics) {
    guard let st = owner.metricState else { return }
    st.Reported = metrics
    st.HasReported = true
    MarkWindowDirty(owner)
  }

  internal func ReportedWindowMetrics(owner Window) WindowMetrics? ->
    if let st = owner.metricState && st.HasReported { st.Reported } else { nil }

  internal func MarkElementsDirty(owner Window) {
    if let st = owner.metricState && st.Elements?.Count != 0 { st.ElementsPending = true }
  }

  internal func Flush(owner Window) {
    owner.FlushElementRequests()
    if let st = owner.metricState { flush(owner, st) }
    owner.MetricFlushes++
  }

  private func flush(owner Window, st WindowMetricSubscription) {
    let (winPending, elemPending) = (st.WindowPending, st.ElementsPending)
    let elemCount = st.Elements?.Count ?? 0
    st.WindowPending = false
    st.ElementsPending = false
    st.ElementsDelivering = true
    var done = false
    try {
      if winPending && !st.Callbacks.IsEmpty {
        deliver(ref st.HasLast, ref st.Last, owner.CurrentWindowMetrics(), st.Callbacks)
      }
      for i in 0 ... elemCount {
        let entry = st.Elements!![i]
        let h = entry.Handle
        guard let es = h.metricState && es.Wanted else {
          entry.Active = false
          st.ElementsNeedCompaction = true
          continue
        }
        es.SyncReads(h)
        if elemPending && !es.Callbacks.IsEmpty {
          deliver(ref es.HasLast, ref es.Last, captureElement(h), es.Callbacks)
        }
      }
      done = true
    } finally {
      st.ElementsDelivering = false
      if st.ElementsNeedCompaction {
        st.ElementsNeedCompaction = false
        st.Elements?.RemoveAll(e -> !e.Active)
      }
      if !done {
        st.WindowPending = true
        st.ElementsPending = true
      }
    }
  }

  internal func ClearWindow(owner Window) {
    guard let st = owner.metricState else { return }
    st.Elements?.Clear()
    st.ElementsPending = false
    st.WindowPending = false
    owner.metricState = nil
  }

  internal func HasDemand(owner Window) bool ->
    owner.metricState?.WindowPending == true || owner.metricState?.ElementsPending == true

  private func captureElement(handle ElementHandle) ElementMetrics {
    guard let n = handle.AttachedNode() else { return ElementMetrics{} }
    if n.Retired || !ElementHandles.Owns(n, handle) { return ElementMetrics{} }
    let max = scrollRange(n)
    let scale = handle.AttachedWindow()?.RenderScale ?? System.Numerics.Vector2(1.0F, 1.0F)
    return ElementMetrics{
      IsMounted: true, BorderBox: ElementHandles.BorderBox(n),
      RawBorderBox: ElementHandles.RawBorderBox(n), ContentBox: ElementHandles.ContentBox(n),
      ScrollOffset: Point{ X: float64(n.ScrollX), Y: float64(n.ScrollY) }, ScrollRange: max,
      IsAtEndX: atScrollEnd(float64(n.ScrollX), max.X, scale.X),
      IsAtEndY: atScrollEnd(float64(n.ScrollY), max.Y, scale.Y),
    }
  }

  private func attachElement(handle ElementHandle, owner Window, st ElementMetricSubscription) {
    let ws = owner.metricState ??= WindowMetricSubscription()
    let elems = ws.Elements ??= List[ElementMetricRegistration]()
    let entry = st.Registration ??= ElementMetricRegistration(handle)
    if !entry.Active {
      entry.Active = true
      ws.ElementsPending = true
    }
    if !elems.Contains(entry) { elems.Add(entry) }
  }
}

internal func atScrollEnd(offset float64, maximum float64, scale float32) bool ->
  maximum == 0.0 || Math.Abs(maximum - offset) <= 1.0 / float64(scale > 0.0F ? scale : 1.0F)

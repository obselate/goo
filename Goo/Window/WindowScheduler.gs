package Goo

import System
import System.Collections.Generic
import System.Diagnostics

internal class WindowScheduler {
  private const EventBudget int32 = 64
  private const DefaultWaitMs int32 = 250
  private const SessionLockWaitMs int32 = 16
  private let windows List[Window] = List[Window]()
  private let windowsGate object = Object()
  private var snapshot []Window = []Window{}
  private var snapshotCount int32
  private var nextWindow int32
  private var running bool
  private var nativeStarts Queue[Action]?
  private var drainingNativeStarts bool
  private var servicingWindows bool
  private var liveResizeDepth int32
  private var closedVisibleWindow bool

  internal prop InLiveResize bool { get -> liveResizeDepth != 0 }
  internal prop IsRunning bool { get -> running }

  private func EnsureSnapshotCapacity(required int32) {
    if required <= snapshot.Length {
      return
    }
    var capacity = snapshot.Length
    if capacity == 0 {
      capacity = 4
    }
    while capacity < required {
      if capacity > 1073741823 {
        capacity = required
      } else {
        capacity = capacity * 2
      }
    }
    snapshot = [capacity]Window
  }

  private func CaptureSnapshot() int32 {
    let count = windows.Count
    EnsureSnapshotCapacity(count)
    if count < snapshotCount {
      Array.Clear(snapshot, count, snapshotCount - count)
    }
    var index int32
    while index < count {
      snapshot[index] = windows[index]
      index = index + 1
    }
    snapshotCount = count
    return count
  }

  internal func Register(window Window) {
    lock windowsGate {
      if !windows.Contains(window) {
        windows.Add(window)
      }
    }
  }

  internal func Unregister(window Window, wasVisible bool) {
    lock windowsGate {
      let index = windows.IndexOf(window)
      if index < 0 {
        return
      }
      closedVisibleWindow = closedVisibleWindow || wasVisible
      windows.RemoveAt(index)
      if windows.Count == 0 {
        closedVisibleWindow = false
        nextWindow = 0
        nativeStarts?.Clear()
        nativeStarts = nil
        Application.CloseActivations()
      } else if nextWindow >= windows.Count {
        nextWindow = 0
      }
    }
  }

  internal func DrainClosingForTest() {
    var hasLive bool
    lock windowsGate {
      hasLive = windows.Count != 0
      for window in windows {
        if window.IsOpen { window.RequestClose() }
      }
    }
    if hasLive { Run() }
  }

  internal func WakeForApplicationActivation() {
    var target Window? = nil
    lock windowsGate {
      for window in windows {
        if window.IsOpen {
          target = window
          break
        }
      }
    }
    target?.WakeForApplicationActivation()
  }

  internal func HasPendingStartup() bool {
    lock windowsGate {
      for window in windows {
        if window.SchedulerStartupPending() { return true }
      }
    }
    return false
  }

  internal func RequestHotReload() {
    let pending = List[Window]()
    lock windowsGate { pending.AddRange(windows) }
    for window in pending { window.Post(window.RebuildAllCells) }
  }
  internal func ProfileWindows(recorder FrameRecorder, exceptWindowId string) {
    let pending = List[Window]()
    lock windowsGate { pending.AddRange(windows) }
    for window in pending {
      if window.ProfileWindowId == exceptWindowId { continue }
      window.Post(() -> {
        if Object.ReferenceEquals(FrameRecorder.Current, recorder) {
          window.SampleProfile(recorder, includeShared: false)
          let metadata = window.ProfileMetadata()
          recorder.Publish(metadata)
        }
      })
    }
  }

  internal func QueueNativeStart(action Action) {
    let work = nativeStarts ?? Queue[Action]()
    nativeStarts = work
    work.Enqueue(action)
  }

  internal func DrainNativeStarts() {
    if drainingNativeStarts || servicingWindows { return }
    guard let work = nativeStarts else { return }
    drainingNativeStarts = true
    try {
      while work.Count > 0 { work.Dequeue().Invoke() }
    } finally { drainingNativeStarts = false }
  }

  internal func ServiceNativeTracking() {
    ServiceWindows()
  }

  internal func ServiceLiveResize() {
    liveResizeDepth++
    try { ServiceWindows(true) }
    finally { liveResizeDepth-- }
  }

  private func ServiceWindows(forceFrame bool = false) {
    if servicingWindows { return }
    servicingWindows = true
    try {
      let count = CaptureSnapshot()
      if count == 0 { return }
      for index in 0 ... count {
        let window = snapshot[index]
        if window.IsOpen && !window.ExternallyDriven && (!InLiveResize || !window.SchedulerClosingOrRequested()) {
          window.RefreshSchedulerMetrics()
        }
      }
      let now = float64(Stopwatch.GetTimestamp())
      let start = nextWindow % count
      for offset in 0 ... count {
        let window = snapshot[(start + offset) % count]
        if window.IsOpen && !window.ExternallyDriven && (!InLiveResize || !window.SchedulerClosingOrRequested()) {
          window.PollSchedulerQueueCompletion()
          if forceFrame && window.IsVisible && (window.SchedulerHasPendingMetrics() || window.SchedulerHasPendingQueueWork()) {
            window.DrainLiveResizeQueue(24, true)
          }
          let service = window.SchedulerHasImmediateService() || window.SchedulerHasPendingQueueWork()
          let timed = window.SchedulerTimedServiceDue(now)
          let frameDue = window.SchedulerFrameDue(now)
            || (forceFrame && window.IsVisible && window.SchedulerNeedsForcedFrame())
          if service || timed || frameDue { window.SchedulerPump(now, frameDue) }
          if forceFrame && frameDue && window.IsVisible && window.SchedulerHasPendingQueueWork() {
            window.DrainLiveResizeQueue(32, false)
          }
        }
      }
      nextWindow = (start + 1) % count
    } finally { servicingWindows = false }
  }

  internal func Run(session SessionLock? = nil) {
    if running {
      throw InvalidOperationException("Window scheduler is already running")
    }
    running = true
    nextWindow = 0
    try {
      session?.Start()
      while true {
        if session != nil && !session.Service() { break }
        let currentCount = CaptureSnapshot()
        if currentCount == 0 && session == nil {
          break
        }
        var hasOpenWindow bool
        var hasVisibleWindow bool
        var hasPendingService bool
        let now = float64(Stopwatch.GetTimestamp())
        var waitMs int32 = if (nativeStarts?.Count ?? 0) > 0 { 0 } else { DefaultWaitMs }
        if waitMs > SessionLockWaitMs && session?.AwaitingWaylandEvents() == true {
          waitMs = SessionLockWaitMs
        }
        var currentIndex int32
        while currentIndex < currentCount {
          let window = snapshot[currentIndex]
          if !window.IsOpen || window.ExternallyDriven {
            currentIndex = currentIndex + 1
            continue
          }
          hasOpenWindow = true
          hasVisibleWindow = hasVisibleWindow || window.IsVisible
          hasPendingService = hasPendingService || window.SchedulerHasImmediateService()
            || window.SchedulerHasPendingQueueWork() || window.SchedulerStartupPending()
            || window.SchedulerHasPendingPublicCapture()
            || window.nextOffscreenDeadlineSeconds() != Double.PositiveInfinity
          let candidate = window.SchedulerWaitMs(now)
          if candidate < waitMs {
            waitMs = candidate
          }
          currentIndex = currentIndex + 1
        }
        if session == nil && (!hasOpenWindow || (closedVisibleWindow && !hasVisibleWindow
          && !hasPendingService && TrayIcon.ActiveCount == 0)) {
          break
        }
        if hasVisibleWindow { closedVisibleWindow = false }
        if waitMs == 0 {
          SdlRuntime.PumpEvents(EventBudget)
        } else {
          for index in 0 ... currentCount { snapshot[index].BeginProfileCapWait(now) }
          SdlRuntime.WaitEventsBounded(waitMs, EventBudget)
          for index in 0 ... currentCount { snapshot[index].EndProfileCapWait() }
        }
        ServiceWindows()
        DrainNativeStarts()
      }
    } finally {
      running = false
    }
  }
}

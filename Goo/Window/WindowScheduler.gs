package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.ExceptionServices
import System.Threading

internal class WindowScheduler {
  private const EventBudget int32 = 64
  private const DefaultWaitMs int32 = 250
  private let windows List[Window] = List[Window]()
  private let windowsGate object = Object()
  private var snapshot []Window = []Window{}
  private var snapshotCount int32
  private var nextWindow int32
  private var running bool
  private var nativeStarts Queue[Action]?
  private var drainingNativeStarts bool
  private var servicingWindows bool
  private var dispatchingGraphicsFailure bool
  private var liveResizeDepth int32
  private var closedVisibleWindow bool
  private var quitRequested int32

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
    if let openWindow = target { openWindow.WakeForApplicationActivation() }
    else if !OperatingSystem.IsBrowser() && !OperatingSystem.IsAndroid() { SdlRuntime.Wake() }
  }

  internal func WakeForApplicationWork() {
    WakeForApplicationActivation()
  }

  internal func RequestQuit() {
    Volatile.Write(ref quitRequested, 1)
    WakeForApplicationWork()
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
    for window in pending { window.PostEnvironment(window.RebuildAllCells) }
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

  internal func ServiceLiveHeartbeat() {
    liveResizeDepth++
    try { ServiceWindows(false) }
    finally { liveResizeDepth-- }
  }

  internal func DispatchGraphicsFailure(window Window?) {
    if servicingWindows || InLiveResize || dispatchingGraphicsFailure { return }
    guard let failure = VulkanDeviceRecoveryCoordinator.PendingFailure ?? window?.GraphicsFailure else { return }
    if failure.Reported {
      if let current = window && current.IsOpen && Object.ReferenceEquals(current.GraphicsFailure, failure)
        && (failure.Propagate || !current.HasDesktopGraphicsHost) && !current.SchedulerClosingOrRequested() {
        ExceptionDispatchInfo.Capture(failure.Error).Throw()
      }
      return
    }
    failure.Reported = true
    let affected = List[Window]()
    var hasDesktopHost bool
    lock windowsGate {
      for current in windows {
        if current.IsOpen && Object.ReferenceEquals(current.GraphicsFailure, failure) {
          affected.Add(current)
          hasDesktopHost = hasDesktopHost || current.HasDesktopGraphicsHost
        }
      }
    }
    let automaticDesktop = hasDesktopHost && RendererSelection.Resolve() == RendererPreference.Automatic
      && !VulkanDrivers.ExplicitlyConfigured && SdlHost.SupportsBuiltinSoftwarePresentation()
    let fallback = failure.SharedRuntime && automaticDesktop
    failure.Propagate = !automaticDesktop
    if fallback { RendererSelection.SelectSoftware(failure.Error.Message) }
    var allSwitched = fallback && affected.Count != 0 && !VulkanSharedRuntime.HasPublishedRuntime
    var handoffFailure string?
    let trySwitch = allSwitched
    var callbackFailure Exception?
    dispatchingGraphicsFailure = true
    try {
      if trySwitch {
        for current in affected {
          if !current.IsOpen || current.SchedulerClosing() {
            allSwitched = false
            continue
          }
          if let reason = current.SwitchToSoftwareRenderer() {
            handoffFailure ??= reason
            allSwitched = false
          }
        }
      }
      for current in affected {
        try { current.CompleteGraphicsFailureCapture(failure) }
        catch (error Exception) { callbackFailure ??= error }
      }
      let reason = if let rejected = handoffFailure { failure.Error.Message + ", in-place fallback unavailable: " + rejected }
        else { failure.Error.Message }
      try {
        Application.NotifyGraphicsUnavailable(GraphicsUnavailableEventArgs(reason,
          affected.AsReadOnly(), RendererSelection.Software, allSwitched))
      } catch (error Exception) { callbackFailure ??= error }
      if automaticDesktop {
        for current in affected {
          if current.HasDesktopGraphicsHost && current.IsOpen && Object.ReferenceEquals(current.GraphicsFailure, failure) {
            try { current.CloseAfterGraphicsFailure() }
            catch (error Exception) { callbackFailure ??= error }
          }
        }
      }
    } finally { dispatchingGraphicsFailure = false }
    if let error = callbackFailure { ExceptionDispatchInfo.Capture(error).Throw() }
    for current in affected {
      if (failure.Propagate || !current.HasDesktopGraphicsHost) && current.IsOpen
        && Object.ReferenceEquals(current.GraphicsFailure, failure) && !current.SchedulerClosingOrRequested() {
        ExceptionDispatchInfo.Capture(failure.Error).Throw()
      }
    }
  }

  private func ServiceWindows(forceFrame bool = false) Window? {
    if servicingWindows || VulkanDeviceRecoveryCoordinator.PendingFailure != nil { return nil }
    servicingWindows = true
    try {
      let count = CaptureSnapshot()
      if count == 0 { return nil }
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
          if window.GraphicsFailure != nil && !window.SchedulerClosingOrRequested() { return window }
          window.PollSchedulerQueueCompletion()
          let hadPendingMetrics = window.SchedulerHasPendingMetrics()
          if forceFrame && window.IsVisible && hadPendingMetrics && window.SchedulerHasPendingQueueWork() {
            window.DrainLiveResizeQueue(24, true)
          }
          let service = window.SchedulerHasImmediateService() || window.SchedulerHasPendingQueueWork()
          let timed = window.SchedulerTimedServiceDue(now)
          let frameDue = window.SchedulerFrameDue(now)
            || (forceFrame && window.IsVisible && window.SchedulerNeedsForcedFrame())
          if service || timed || frameDue { window.SchedulerPump(now, frameDue) }
          if VulkanDeviceRecoveryCoordinator.PendingFailure != nil
            || window.IsOpen && window.GraphicsFailure != nil && !window.SchedulerClosingOrRequested() {
            return window
          }
          if forceFrame && hadPendingMetrics && frameDue && window.IsVisible && window.SchedulerHasPendingQueueWork() {
            window.DrainLiveResizeQueue(32, false)
          }
        }
      }
      nextWindow = (start + 1) % count
    } finally { servicingWindows = false }
    return nil
  }

  internal func Run() {
    if OperatingSystem.IsBrowser() {
      throw PlatformNotSupportedException("Desktop event loop is not supported in browser-wasm.")
    }
    if running {
      throw InvalidOperationException("Window scheduler is already running")
    }
    running = true
    nextWindow = 0
    Volatile.Write(ref quitRequested, 0)
    Application.BeginDispatcherSession()
    var headlessSdlAcquired = false
    try {
      while true {
        Application.DrainPostedActions()
        Application.DrainActivations()
        let quitting = Volatile.Read(in quitRequested) != 0
        let currentCount = CaptureSnapshot()
        if quitting {
          Application.BeginDispatcherShutdown()
          TrayIcon.DisposeAll()
          for index in 0 ... currentCount {
            let window = snapshot[index]
            if window.IsOpen && !window.ExternallyDriven { window.RequestClose() }
          }
        }
        var hasOpenWindow bool
        var hasVisibleWindow bool
        var hasPendingService bool
        let now = float64(Stopwatch.GetTimestamp())
        let hasAppWork = Application.HasPendingPostedWork || Application.HasPendingActivation
        var waitMs int32 = if quitting || hasAppWork || (nativeStarts?.Count ?? 0) > 0
          || VulkanDeviceRecoveryCoordinator.PendingFailure != nil { 0 } else { DefaultWaitMs }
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
        let hasTray = TrayIcon.ActiveCount > 0
        if quitting {
          if !hasOpenWindow { break }
        } else if (!hasOpenWindow && !hasTray && !hasAppWork)
          || (closedVisibleWindow && !hasVisibleWindow && !hasPendingService && !hasTray && !hasAppWork) {
          break
        }
        if hasVisibleWindow { closedVisibleWindow = false }
        if !hasOpenWindow && !headlessSdlAcquired {
          SdlRuntime.Acquire()
          headlessSdlAcquired = true
        }
        if waitMs == 0 {
          SdlRuntime.PumpEvents(EventBudget)
        } else {
          for index in 0 ... currentCount { snapshot[index].BeginProfileCapWait(now) }
          SdlRuntime.WaitEventsBounded(waitMs, EventBudget)
          for index in 0 ... currentCount { snapshot[index].EndProfileCapWait() }
        }
        DispatchGraphicsFailure(ServiceWindows())
        DrainNativeStarts()
      }
    } finally {
      running = false
      Volatile.Write(ref quitRequested, 0)
      if headlessSdlAcquired { SdlRuntime.Release() }
      Application.EndDispatcherSession()
    }
  }
}

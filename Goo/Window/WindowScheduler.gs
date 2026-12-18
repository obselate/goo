package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Runtime.ExceptionServices
import System.Threading

internal sealed class WindowScheduler {
  private const EventBudget int32 = 64
  private const DefaultWaitMs int32 = 250
  private let windows List[Window] = List[Window]()
  private let gate Object = Object()
  private let snap List[Window] = List[Window]()
  private var nextWindow int32
  private var running bool
  private var nativeStarts Queue[Action]?
  private var drainingNativeStarts bool
  private var servicingWindows bool
  private var dispatchingFailure bool
  private var liveResizeDepth int32
  private var closedVisible bool
  private var quitRequested int32

  internal prop InLiveResize bool { get -> liveResizeDepth != 0 }
  internal prop IsRunning bool { get -> running }
  private func nowTicks() float64 -> float64(Stopwatch.GetTimestamp())

  private func captureSnapshot() int32 {
    snap.Clear()
    lock gate { snap.AddRange(windows) }
    return snap.Count
  }

  internal func Register(window Window) {
    lock gate { if !windows.Contains(window) { windows.Add(window) } }
  }

  internal func Unregister(window Window, wasVisible bool) {
    lock gate {
      let i = windows.IndexOf(window)
      if i < 0 { return }
      closedVisible = closedVisible || wasVisible
      windows.RemoveAt(i)
      if windows.Count == 0 {
        closedVisible = false
        nextWindow = 0
        nativeStarts?.Clear()
        nativeStarts = nil
        Application.CloseActivations()
      } else if nextWindow >= windows.Count { nextWindow = 0 }
    }
  }

  internal func DrainClosingForTest() {
    var hasLive bool
    lock gate {
      hasLive = windows.Count != 0
      for w in windows { if w.IsOpen { w.RequestClose() } }
    }
    if hasLive { Run() }
  }

  internal func WakeForApplicationActivation() {
    var target Window? = nil
    lock gate { for w in windows { if w.IsOpen && target == nil { target = w } } }
    if let w = target { w.wakeHost() }
    else if !OperatingSystem.IsBrowser() && !OperatingSystem.IsAndroid() { SdlRuntime.Wake() }
  }

  internal func WakeForApplicationWork() -> WakeForApplicationActivation()

  internal func RequestQuit() {
    Volatile.Write(ref quitRequested, 1)
    WakeForApplicationWork()
  }

  internal func HasPendingStartup() bool {
    lock gate {
      for w in windows { if w.schedulerStartupPending() { return true } }
    }
    return false
  }

  private func copyWindows() List[Window] {
    let list = List[Window]()
    lock gate { list.AddRange(windows) }
    return list
  }

  internal func RequestHotReload() {
    for w in copyWindows() { w.PostEnvironment(w.RebuildAllCells) }
  }

  internal func ProfileWindows(recorder FrameRecorder, exceptWindowId string) {
    for w in copyWindows() {
      if w.ProfileWindowId == exceptWindowId { continue }
      w.Post(() -> {
        if Object.ReferenceEquals(FrameRecorder.Current, recorder) {
          w.SampleProfile(recorder, includeShared: false)
          recorder.Publish(w.ProfileMetadata())
        }
      })
    }
  }

  internal func QueueNativeStart(action Action) -> (nativeStarts ??= Queue[Action]()).Enqueue(action)

  internal func DrainNativeStarts() {
    if drainingNativeStarts || servicingWindows { return }
    guard let work = nativeStarts else { return }
    drainingNativeStarts = true
    try { while work.Count > 0 { work.Dequeue().Invoke() } }
    finally { drainingNativeStarts = false }
  }

  internal func ServiceNativeTracking() { let _ = serviceWindows() }
  internal func ServiceLiveResize() -> serviceLive(true)
  internal func ServiceLiveHeartbeat() -> serviceLive(false)

  private func serviceLive(force bool) {
    liveResizeDepth++
    try { let _ = serviceWindows(force) }
    finally { liveResizeDepth-- }
  }

  private func isSchedulable(w Window) bool ->
    w.IsOpen && !w.ExternallyDriven && (!InLiveResize || !w.SchedulerClosingOrRequested())

  private func shouldPropagate(w Window, f VulkanTerminalFailure) bool ->
    w.IsOpen && Object.ReferenceEquals(w.GraphicsFailure, f)
      && (f.Propagate || !w.HasDesktopGraphicsHost) && !w.SchedulerClosingOrRequested()

  private func runSafe(ref err Exception?, action Action) {
    try { action() } catch (e Exception) { err ??= e }
  }

  internal func DispatchGraphicsFailure(window Window?) {
    if servicingWindows || InLiveResize || dispatchingFailure { return }
    guard let f = VulkanDeviceRecoveryCoordinator.PendingFailure ?? window?.GraphicsFailure else { return }
    if f.Reported {
      if let w = window && shouldPropagate(w, f) { ExceptionDispatchInfo.Capture(f.Error).Throw() }
      return
    }
    f.Reported = true
    let affected = List[Window]()
    var hasDesktop = false
    lock gate {
      for w in windows {
        if w.IsOpen && Object.ReferenceEquals(w.GraphicsFailure, f) {
          affected.Add(w)
          hasDesktop = hasDesktop || w.HasDesktopGraphicsHost
        }
      }
    }
    let autoDesktop = hasDesktop && RendererSelection.Resolve() == RendererPreference.Automatic
      && !VulkanDrivers.ExplicitlyConfigured && SdlHost.SupportsBuiltinSoftwarePresentation()
    let fallback = f.SharedRuntime && autoDesktop
    f.Propagate = !autoDesktop
    if fallback { RendererSelection.SelectSoftware(f.Error.Message) }
    var allSwitched = fallback && affected.Count != 0 && !VulkanSharedRuntime.HasPublishedRuntime
    var handoffErr string?
    var cbErr Exception? = nil
    dispatchingFailure = true
    try {
      if allSwitched {
        for w in affected {
          if !w.IsOpen || w.SchedulerClosing() { allSwitched = false }
          else if let reason = w.SwitchToSoftwareRenderer() {
            handoffErr ??= reason
            allSwitched = false
          }
        }
      }
      for w in affected { runSafe(ref cbErr, () -> w.CompleteGraphicsFailureCapture(f)) }
      let reason = handoffErr != nil
        ? "${f.Error.Message}, in-place fallback unavailable: $handoffErr" : f.Error.Message
      runSafe(ref cbErr, () -> Application.NotifyGraphicsUnavailable(
        GraphicsUnavailableEventArgs(reason, affected.AsReadOnly(), RendererSelection.Software, allSwitched)))
      if autoDesktop {
        for w in affected {
          if w.HasDesktopGraphicsHost && w.IsOpen && Object.ReferenceEquals(w.GraphicsFailure, f) {
            runSafe(ref cbErr, w.CloseAfterGraphicsFailure)
          }
        }
      }
    } finally { dispatchingFailure = false }
    if let err = cbErr { ExceptionDispatchInfo.Capture(err).Throw() }
    for w in affected { if shouldPropagate(w, f) { ExceptionDispatchInfo.Capture(f.Error).Throw() } }
  }

  private func serviceWindows(forceFrame bool = false) Window? {
    if servicingWindows || VulkanDeviceRecoveryCoordinator.PendingFailure != nil { return nil }
    servicingWindows = true
    try {
      let count = captureSnapshot()
      if count == 0 { return nil }
      for w in snap { if isSchedulable(w) { w.RefreshSchedulerMetrics() } }
      let now = nowTicks()
      let start = nextWindow % count
      for off in 0 ... count {
        let w = snap[(start + off) % count]
        if isSchedulable(w) && w.serviceScheduled(now, forceFrame) { return w }
      }
      nextWindow = (start + 1) % count
    } finally { servicingWindows = false }
    return nil
  }

  internal func Run() {
    if OperatingSystem.IsBrowser() {
      throw PlatformNotSupportedException("Desktop event loop is not supported in browser-wasm.")
    }
    WinSubCheck(!running, "Window scheduler is already running")
    running = true
    nextWindow = 0
    Volatile.Write(ref quitRequested, 0)
    Application.BeginDispatcherSession()
    var headlessSdl = false
    try {
      while true {
        Application.DrainPostedActions()
        Application.DrainActivations()
        let quitting = Volatile.Read(in quitRequested) != 0
        let _ = captureSnapshot()
        if quitting {
          Application.BeginDispatcherShutdown()
          TrayIcon.DisposeAll()
          for w in snap { if w.IsOpen && !w.ExternallyDriven { w.RequestClose() } }
        }
        var (hasOpen, hasVisible, hasPending) = (false, false, false)
        let now = nowTicks()
        let hasAppWork = Application.HasPendingPostedWork || Application.HasPendingActivation
        var waitMs = quitting || hasAppWork || (nativeStarts?.Count ?? 0) > 0
          || VulkanDeviceRecoveryCoordinator.PendingFailure != nil ? 0 : DefaultWaitMs
        for w in snap {
          if !w.IsOpen || w.ExternallyDriven { continue }
          hasOpen = true
          hasVisible = hasVisible || w.IsVisible
          hasPending = hasPending || w.hasPendingRunWork()
          waitMs = Math.Min(waitMs, w.SchedulerWaitMs(now))
        }
        let hasTray = TrayIcon.ActiveCount > 0
        if quitting { if !hasOpen { break } }
        else if (!hasOpen && !hasTray && !hasAppWork)
          || (closedVisible && !hasVisible && !hasPending && !hasTray && !hasAppWork) { break }
        if hasVisible { closedVisible = false }
        if !hasOpen && !headlessSdl {
          SdlRuntime.Acquire()
          headlessSdl = true
        }
        SdlRuntime.SetHighResolutionTimer(waitMs < 16)
        if waitMs == 0 { SdlRuntime.PumpEvents(EventBudget) }
        else {
          for w in snap { w.BeginProfileCapWait(now) }
          SdlRuntime.WaitEventsBounded(waitMs, EventBudget)
          for w in snap { w.EndProfileCapWait() }
        }
        DispatchGraphicsFailure(serviceWindows())
        DrainNativeStarts()
      }
    } finally {
      SdlRuntime.SetHighResolutionTimer(false)
      running = false
      Volatile.Write(ref quitRequested, 0)
      if headlessSdl { SdlRuntime.Release() }
      Application.EndDispatcherSession()
    }
  }
}

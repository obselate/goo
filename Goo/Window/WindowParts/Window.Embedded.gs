package Goo

import Goo.Embedding
import System
import System.Diagnostics
import System.Threading

internal class WindowOwnerThread {
  shared {
    private let gate object = Object()
    private var threadId int32
    private var windowCount int32

    internal func Acquire() int32 {
      lock gate {
        let current = Environment.CurrentManagedThreadId
        if windowCount != 0 && current != threadId {
          throw InvalidOperationException("All live Goo windows must share one owner thread")
        }
        threadId = current
        windowCount++
        return current
      }
    }

    internal func Release() {
      lock gate {
        windowCount--
        if windowCount == 0 { threadId = 0 }
      }
    }
  }
}

/// Hosts a Goo tree on its application's owner thread.
public partial class Window {
  private var embeddedHost EmbeddedWindowHost?
  private var ownerThreadId int32
  private var ownerThreadRegistered bool
  private var resumedFrame bool

  /// Attaches this window to an external viewport without creating a desktop window.
  /// The host attaches its native presentation surface separately and drives RenderFrame.
  public func Attach(externalHost EmbeddedWindowHost) Window {
    if externalHost == nil { throw ArgumentNullException("externalHost") }
    requireUiThread("Window.Attach")
    if IsOpen { throw InvalidOperationException("Window is already open") }
    if popup == nil {
      if Owner != nil || ForeignParentHandle != "" || Modal { throw NotSupportedException("Embedded hosts own their native window relationships") }
      if !InitiallyVisible || !Focusable || Topmost { throw NotSupportedException("Embedded hosts own visibility, focusability and stacking") }
    }
    if accessibility?.Adapter is NativeAccessibilityAdapter { throw NotSupportedException("Embedded hosts provide their own native accessibility adapter") }
    if NativeFileDropEnabled { throw NotSupportedException("Embedded hosts own their native file-drop ingress") }
    if minWidth != 0 || minHeight != 0 || maxWidth != 0 || maxHeight != 0 {
      throw NotSupportedException("Embedded hosts own their viewport size constraints")
    }
    ownerThreadId = WindowOwnerThread.Acquire()
    ownerThreadRegistered = true
    uiThreadBound = true
    try {
      let bridge = externalHost.Bind(this)
      embeddedHost = externalHost
      host = bridge
      prepare()
      configureHost(bridge)
      if title != "" { bridge.SetTitle(title) }
      input.SetUiScale(float32(NativeScale))
      input.Attach(bridge)
      IsOpen = true
      Application.HasOpenedWindow = true
      registerOwnership()
      applyPreferences(bridge.Preferences)
      queueNativeMetrics(bridge.LogicalWidth, bridge.LogicalHeight,
        bridge.FramebufferWidth, bridge.FramebufferHeight)
      consumeNativeMetrics()
      Window.RegisterLiveWindow(this)
      attachDiagnosticsIfEnabled()
      bridge.Wake()
      return this
    } catch (_ Exception) {
      try { Close() } catch (cleanup Exception) { }
      rethrow
    }
  }

  internal prop ExternallyDriven bool{ get -> embeddedHost != nil }

  internal prop EmbeddedPresentationAttached bool{ get -> windowTarget != nil }

  internal func RequireEmbeddedThread() { requireUiThread("EmbeddedWindowHost") }

  internal func AttachEmbeddedPresentation() {
    guard let externalHost = embeddedHost, let bridge = externalHost.Bridge else {
      throw InvalidOperationException("Window is not attached to an embedded host")
    }
    if windowTarget != nil { throw InvalidOperationException("Presentation surface is already attached") }
    let target = externalHost.CreateRenderTarget(bridge)
    try {
      if !target.Resize(bridge.FramebufferWidth, bridge.FramebufferHeight) {
        throw InvalidOperationException("Embedded presentation surface could not be sized")
      }
      windowTarget = target
      profiler.Sink = target.ProfileSink
      queueNativeMetrics(bridge.LogicalWidth, bridge.LogicalHeight,
        bridge.FramebufferWidth, bridge.FramebufferHeight)
      consumeNativeMetrics()
      requestRender()
      attachPresentationNotifications(target)
    } catch (_ Exception) {
      target.Dispose()
      rethrow
    }
  }

  internal func DetachEmbeddedPresentation() {
    guard let target = windowTarget else { return }
    target.WaitForClose()
    detachPresentationNotifications(target)
    target.Dispose()
    profiler.Sink = nil
    windowTarget = nil
    requestRender()
  }

  internal func ServiceEmbeddedPendingSubmission() bool ->
  windowTarget?.ServicePendingSubmission() == true

  internal func PumpEmbedded(dt float64, suspended bool) {
    let simulationDt = if suspended || resumedFrame { 0.0 } else { dt }
    resumedFrame = false
    pumpCore(dt, false, !suspended && windowTarget != nil
        && framebufferWidth > 0 && framebufferHeight > 0, simulationDt, float64(Stopwatch.GetTimestamp()))
    scheduler.DispatchGraphicsFailure(this)
    resumedFrame = EmbeddedFrameDelay(suspended) > 0.0
  }

  internal func ResetEmbeddedClock() {
    schedulerLastTicks = float64(Stopwatch.GetTimestamp())
    schedulerSimulationBank = 0.0
    resumedFrame = true
    requestRender()
  }

  internal func EmbeddedFrameDelay(suspended bool) float64 {
    if !IsOpen { return Double.PositiveInfinity }
    if SchedulerHasImmediateService() || pendingMetrics || pendingRebuild != 0
      || pendingImageCompletion != 0 || pendingRetainedInvalidation != 0
      || (dirty && Root != nil) {
        return 0.0
      }
    if suspended || windowTarget == nil || framebufferWidth <= 0 || framebufferHeight <= 0 {
      return Double.PositiveInfinity
    }
    return if hasDemand() { 0.0 } else {
      Math.Min(nextOffscreenDeadlineSeconds(), Math.Min(nextTimerDeadlineSeconds(), input.NextTickDeadlineSeconds()))
    }
  }
}

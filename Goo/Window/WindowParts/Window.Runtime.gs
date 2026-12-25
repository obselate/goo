package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading
import System.Threading.Tasks

internal data struct WinSubCallbackWork(
  Context WindowCallbackContext, Callback SendOrPostCallback, State object?)
internal data struct WinSubPostedWork(Action Action, Cause LayoutCause)

private struct WinSubCallbacks {
  internal var Deadline float64
  internal var DrainReady bool
  internal var WasVisible bool
  internal var Late bool
  internal var Worker bool
  internal var Error Exception?
  internal var Context WindowCallbackContext?
  internal var Queue Queue[WinSubCallbackWork]?
  internal var Drain Action?
  internal var HostDrain SendOrPostCallback?
  internal var LateDrain WaitCallback?
}

/// Holds what one async callback asked for until its last await ends.
internal sealed class CallbackOperation {
  internal var SkipRebuild bool
}

internal data struct CallbackScopeState(Context SynchronizationContext?, SkipRebuild bool)

internal sealed class WindowCallbackContext(window Window, owner Cell?, hostContext SynchronizationContext? = nil,
  operation CallbackOperation? = nil) : SynchronizationContext {
  internal let Window Window = window
  internal let Owner Cell? = owner
  internal let HostContext SynchronizationContext? = hostContext
  internal let Operation CallbackOperation? = operation
  private var hostedContext WindowCallbackContext?

  public override func CreateCopy() SynchronizationContext {
    guard let host = HostContext else { return this }
    let copy = host.CreateCopy()
    return copy == host ? this : WindowCallbackContext(Window, Owner, copy, Operation)
  }

  internal func ForHost(previous SynchronizationContext?) WindowCallbackContext {
    if HostContext != nil { return this }
    let host = previous is WindowCallbackContext cur ? cur.HostContext : previous
    if host == nil { return this }
    if hostedContext?.HostContext != host { hostedContext = WindowCallbackContext(Window, Owner, host, Operation) }
    return hostedContext!!
  }

  public override func Post(callback SendOrPostCallback, state object?) {
    ArgumentNullException.ThrowIfNull(callback, "callback")
    // Work that Application posted outlives the window and must stay on the UI thread.
    if let app = HostContext as ApplicationSynchronizationContext? && Window.callbackClosing {
      app.Post(callback, state)
      return
    }
    Window.QueueContinuation(WinSubCallbackWork(this, callback, state))
  }

  public override func OperationStarted() {
    Interlocked.Increment(&Window.callbackOperations)
    HostContext?.OperationStarted()
  }

  public override func OperationCompleted() {
    Interlocked.Decrement(&Window.callbackOperations)
    Window.WakeCallbacks()
    HostContext?.OperationCompleted()
  }
}

internal struct CallbackScope : IDisposable {
  private let previous SynchronizationContext?
  private let installed bool

  internal init(context WindowCallbackContext?) {
    previous = SynchronizationContext.Current
    installed = context != nil
    if let ctx = context { SynchronizationContext.SetSynchronizationContext(ctx.ForHost(previous)) }
  }

  public func Dispose() { if installed { SynchronizationContext.SetSynchronizationContext(previous) } }
}

/// A cancellable callback scheduled on a Window's UI thread.
public class WindowTimer : IDisposable {
  private let owner Window?
  private let callback Action
  private let periodTicks float64
  internal var DueTicks float64
  private var active bool
  private var cellOwner Cell?

  internal init(window Window?, action Action, delayMs float64, intervalMs float64, scheduled bool = true) {
    owner = window
    callback = action
    let msTicks = float64(Stopwatch.Frequency) / 1000.0
    periodTicks = intervalMs * msTicks
    DueTicks = float64(Stopwatch.GetTimestamp()) + delayMs * msTicks
    active = scheduled
  }

  shared { internal func Inactive() WindowTimer -> WindowTimer(nil, () -> {}, 0.0, 0.0, false) }

  internal func SetCellOwner(cell Cell) {
    cellOwner = cell
    cell.OwnTimer(this)
  }

  /// Reports whether the callback remains scheduled.
  public prop IsActive bool { get -> active }

  /// Cancels the callback. Call this on the Window's UI thread.
  public func Dispose() {
    if !active { return }
    owner?.RemoveTimer(this)
    Cancel()
  }

  internal func Cancel() {
    active = false
    cellOwner?.ReleaseTimer(this)
    cellOwner = nil
  }

  internal func Fire(nowTicks float64) {
    if !active { return }
    let cell = cellOwner
    if periodTicks <= 0.0 { Cancel() }
    else { DueTicks += (Math.Floor(Math.Max(0.0, nowTicks - DueTicks) / periodTicks) + 1.0) * periodTicks }
    if let owner = cell { owner.RunOwnedAction(callback) } else { callback() }
  }
}

internal shared class WindowOwnerThread {
  private let gate object = Object()
  private var threadId int32
  private var windowCount int32

  internal func Acquire() int32 {
    lock gate {
      let cur = Environment.CurrentManagedThreadId
      WinSubCheck(windowCount == 0 || cur == threadId, "All live Goo windows must share one owner thread")
      threadId = cur
      windowCount++
      return cur
    }
  }

  internal func Release() {
    lock gate {
      windowCount--
      if windowCount == 0 { threadId = 0 }
    }
  }
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  internal var callbackClosing bool
  internal var callbackOperations int32
  private var cb WinSubCallbacks
  private let continuationGate object = Object()
  private var closeDrainMs float64 = 2000.0
  private var closedSource CancellationTokenSource?
  private var nativeClosed bool
  private var pendingTaskSource CancellationTokenSource?
  private var presentationWaiters List[TaskCompletionSource[WindowPresentationAccepted]]?
  private let timers List[WindowTimer] = List[WindowTimer]()
  private let timerBatch List[WindowTimer] = List[WindowTimer]()
  private var pendingCellMounts Queue[Cell]?
  private var embeddedHost EmbeddedWindowHost?
  private var ownerThreadId int32
  private var ownerThreadRegistered bool
  private var resumedFrame bool
  private var offscreenViewport Vector2?
  private var offscreenSessions List[OffscreenRenderSession]?
  private var offscreenServiceTicks float64

  internal prop CloseDrainMs float64 {
    get -> closeDrainMs set(v) -> setFinite("Window.CloseDrainMs", ref closeDrainMs, v, 0.0)
  }
  internal func CallbackContext() WindowCallbackContext -> cb.Context ??= WindowCallbackContext(this, nil)

  internal func WakeCallbacks() {
    lock continuationGate { Monitor.PulseAll(continuationGate) }
    host?.Wake()
  }

  private func hasContinuations() bool { lock continuationGate { return (cb.Queue?.Count ?? 0) != 0 } }

  internal func QueueContinuation(work WinSubCallbackWork) {
    var launch = false
    var dispatch Action?
    var hostDispatch SendOrPostCallback?
    lock continuationGate {
      (cb.Queue ??= Queue[WinSubCallbackWork]()).Enqueue(work)
      if cb.Late && !cb.Worker {
        cb.Worker = true
        launch = true
      } else if !cb.Late && !callbackClosing {
        dispatch = cb.Drain ??= () -> DrainContinuations(1)
        if work.Context.HostContext != nil {
          hostDispatch = cb.HostDrain ??= state -> {
            // A host context can post to any thread. The queued work stays for the owner thread's next frame.
            if Environment.CurrentManagedThreadId != ownerThreadId || !ownerThreadRegistered { return }
            using let _ = CallbackScope(CallbackContext().ForHost(cast[WindowCallbackContext](state)))
            drainPostedActions()
          }
        }
      }
    }
    if launch { ThreadPool.QueueUserWorkItem(cb.LateDrain ??= _ -> drainLateContinuations()) }
    else if let action = dispatch {
      if !Post(action) { WakeCallbacks() }
      else if let hcb = hostDispatch { work.Context.HostContext!!.Post(hcb, work.Context) }
    } else { WakeCallbacks() }
  }

  internal func DrainContinuations(countLimit int32 = Int32.MaxValue) {
    var count int32
    lock continuationGate {
      if cb.Late { return }
      count = Math.Min(cb.Queue?.Count ?? 0, countLimit)
    }
    for _ in 0 ... count {
      if callbackClosing && nowTicks() >= cb.Deadline { return }
      var work WinSubCallbackWork
      lock continuationGate { if cb.Late || !cb.Queue!!.TryDequeue(out work) { return } }
      using let _ = CallbackScope(work.Context)
      let owner = !callbackClosing ? work.Context.Owner : nil
      let scopeOwner = owner != nil && !owner.disposed ? owner : nil
      let prev = scopeOwner?.BeginCallbackScope(work.Context.Operation)
      var completed = false
      try {
        work.Callback(work.State)
        completed = true
      } catch (_ OperationCanceledException) {
      } catch (error Exception) {
        if !callbackClosing {
          if scopeOwner == nil || scopeOwner.disposed || !scopeOwner.TryDispatchError(error, scopeOwner) {
            rethrow
          }
        } else { cb.Error ??= error }
      } finally {
        if let s = scopeOwner { s.EndCallbackScope(prev!!, completed && !callbackClosing && !s.disposed) }
      }
    }
  }

  private func drainLateContinuations() {
    while true {
      var work WinSubCallbackWork
      lock continuationGate {
        if cb.Queue!!.Count == 0 {
          cb.Worker = false
          return
        }
        work = cb.Queue!!.Dequeue()
      }
      using let _ = CallbackScope(work.Context)
      try { work.Callback(work.State) } catch (_ OperationCanceledException) { }
    }
  }

  internal func DrainCloseCallbacks() {
    while callbackClosing && cb.DrainReady && !cb.Late {
      lock continuationGate {
        if (cb.Queue?.Count ?? 0) == 0 && Volatile.Read(&callbackOperations) != 0 {
          Monitor.Wait(continuationGate, Math.Max(1, SchedulerWaitMs(nowTicks())))
        }
      }
      Close()
    }
  }

  private func beginCallbackClose() {
    callbackClosing = true
    cb.WasVisible = hostState.ObservedVisible
    clearTimers()
    stopPosts()
    let tree = node
    cleanAll(ref cb.Error, () -> { let _ = host?.Hide() }, () -> { let _ = closeOwnedWindows() },
      () -> input.Reset(tree, resolver), clearThemeOverlayPortal, () -> Portals.Sync(nil, portalRoot))
    if let cur = tree { runCleanup(ref cb.Error, () -> NodeLifecycle.DisposeTree(cur)) }
    else if let cur = Root { runCleanup(ref cb.Error, cur.DisposeMounted) }
    node = nil
    cleanAll(ref cb.Error, () -> {
      var src CancellationTokenSource?
      lock cellQueueGate { src = pendingTaskSource }
      src?.Cancel()
    }, () -> { let _ = closeFileDialog() })
    cb.Deadline = nowTicks() + CloseDrainMs * ticksSec() / 1000.0
    cb.DrainReady = true
  }

  private func finishCallbackDrain() bool {
    lock continuationGate { if cb.Late { return true } }
    DrainContinuations()
    var launch = false
    lock continuationGate {
      if nowTicks() < cb.Deadline
        && (Volatile.Read(&callbackOperations) != 0 || (cb.Queue?.Count ?? 0) != 0) { return false }
      cb.Late = true
      if (cb.Queue?.Count ?? 0) != 0 && !cb.Worker {
        cb.Worker = true
        launch = true
      }
    }
    if launch { ThreadPool.QueueUserWorkItem(cb.LateDrain ??= _ -> drainLateContinuations()) }
    return true
  }

  internal func PendingTaskToken() CancellationToken {
    lock cellQueueGate {
      return !acceptingPosts ? CancellationToken(true)
        : (pendingTaskSource ??= CancellationTokenSource()).Token
    }
  }

  private async func awaitWithCancel[T any](ct CancellationToken,
    setup Action[TaskCompletionSource[T]]) Task[T] {
    let token = PendingTaskToken()
    let tcs = TaskCompletionSource[T](TaskCreationOptions.RunContinuationsAsynchronously)
    using let r1 = ct.Register(() -> { tcs.TrySetCanceled(ct) })
    using let r2 = token.Register(() -> { tcs.TrySetCanceled(token) })
    setup(tcs)
    return await tcs.Task.ConfigureAwait(false)
  }

  internal func InvokeAsync(action Action,
    cancellationToken CancellationToken = default(CancellationToken)) Task {
    ArgumentNullException.ThrowIfNull(action, "action")
    return InvokeAsync[bool](() -> {
      action()
      return true
    }, cancellationToken)
  }

  internal func InvokeAsync[T any](action Func[T],
    cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
    ArgumentNullException.ThrowIfNull(action, "action")
    return awaitWithCancel[T](cancellationToken, (tcs TaskCompletionSource[T]) -> {
      if !tcs.Task.IsCompleted && !Post(() -> {
        if tcs.Task.IsCompleted { return }
        try { tcs.TrySetResult(action()) }
        catch (_ OperationCanceledException) { tcs.TrySetCanceled() }
        catch (e Exception) { tcs.TrySetException(e) }
      }) { tcs.TrySetCanceled() }
    })
  }

  internal func InvokeAsync(action Func[Task],
    cancellationToken CancellationToken = default(CancellationToken)) Task {
    ArgumentNullException.ThrowIfNull(action, "action")
    return TaskExtensions.Unwrap(InvokeAsync[Task](action, cancellationToken))
      .WaitAsync(cancellationToken).WaitAsync(PendingTaskToken())
  }

  internal async func InvokeAsync[T any](action Func[Task[T]],
    cancellationToken CancellationToken = default(CancellationToken)) Task[T] {
    ArgumentNullException.ThrowIfNull(action, "action")
    let close = PendingTaskToken()
    let work = await InvokeAsync[Task[T]](action, cancellationToken).ConfigureAwait(false)
    return await work.WaitAsync(cancellationToken).WaitAsync(close).ConfigureAwait(false)
  }

  internal async func NextPresentationAsync(
    cancellationToken CancellationToken = default(CancellationToken)) Task[WindowPresentationAccepted] {
    requireUiThread("Window.NextPresentationAsync")
    var trackedTcs TaskCompletionSource[WindowPresentationAccepted]?
    try {
      return await awaitWithCancel[WindowPresentationAccepted](cancellationToken, tcs -> {
        trackedTcs = tcs
        lock cellQueueGate {
          if !tcs.Task.IsCompleted {
            (presentationWaiters ??= List[TaskCompletionSource[WindowPresentationAccepted]]()).Add(tcs)
          }
        }
        if !tcs.Task.IsCompleted { requestPresent() }
      }).ConfigureAwait(false)
    } finally { if let tcs = trackedTcs { lock cellQueueGate { presentationWaiters?.Remove(tcs) } } }
  }

  private func completePresentationWaiters(receipt WindowPresentationAccepted) {
    lock cellQueueGate {
      guard let waiters = presentationWaiters else { return }
      for w in waiters { w.TrySetResult(receipt) }
      waiters.Clear()
    }
  }

  /// Gets a token cancelled after this window's native teardown finishes or fails.
  /// Posted work stops earlier and can be discarded while the window is closing.
  public prop Closed CancellationToken {
    get {
      lock cellQueueGate {
        return nativeClosed ? CancellationToken(true) : (closedSource ??= CancellationTokenSource()).Token
      }
    }
  }

  internal func Post(action Action) bool -> postWork(action, LayoutCause.Application)
  internal func PostEnvironment(action Action) bool -> postWork(action, LayoutCause.Environment)

  private func postWork(action Action, cause LayoutCause) bool {
    ArgumentNullException.ThrowIfNull(action, "action")
    var wake = false
    lock cellQueueGate {
      if !acceptingPosts { return false }
      let q = postedActions ??= Queue[WinSubPostedWork]()
      let wasEmpty = q.Count == 0
      q.Enqueue(WinSubPostedWork(action, cause))
      wake = wasEmpty && Interlocked.Exchange(&pendingPostedActions, 1) == 0
    }
    if wake { host?.Wake() }
    return true
  }

  private func stopPosts() {
    lock cellQueueGate {
      acceptingPosts = false
      postedActions?.Clear()
      postedActions = nil
      Interlocked.Exchange(&pendingPostedActions, 0)
    }
  }

  private func completeClose() {
    var cts CancellationTokenSource?
    lock cellQueueGate {
      nativeClosed = true
      cts = closedSource
    }
    cts?.Cancel()
  }

  private func hasPostedActions() bool -> Volatile.Read(&pendingPostedActions) != 0 || hasContinuations()

  internal func drainPostedActions() {
    Application.DrainPostedActions()
    using let _ = CallbackScope(CallbackContext())
    var count int32
    lock cellQueueGate {
      count = postedActions?.Count ?? 0
      if count == 0 { Interlocked.Exchange(&pendingPostedActions, 0) }
    }
    if count == 0 { return }
    let prevWindow = Window.EnterCurrent(this)
    try {
      for _ in 0 ... count {
        var work WinSubPostedWork
        lock cellQueueGate { if postedActions == nil || !postedActions!!.TryDequeue(out work) { return } }
        using let _ = WinSubOriginScope(work.Cause)
        work.Action()
      }
    } finally {
      Window.ExitCurrent(prevWindow)
      lock cellQueueGate {
        Interlocked.Exchange(&pendingPostedActions, (postedActions?.Count ?? 0) == 0 ? 0 : 1)
      }
    }
  }

  internal func QueueCellMount(cell Cell) -> (pendingCellMounts ??= Queue[Cell]()).Enqueue(cell)

  /// Runs an action once on the UI thread after a delay. Call on the UI thread while the window is open.
  /// Rebuilds the Cell that started it after the action. Closing the window cancels pending timers.
  /// @param delay finite, nonnegative delay
  /// @param action callback to run once
  /// @returns a timer to cancel on the UI thread, or an inactive timer when the window rejects work
  /// @exception InvalidOperationException when called off the UI thread or before opening the window
  /// @exception ArgumentNullException when action is nil and the window accepts work
  /// @exception ArgumentOutOfRangeException when delay is negative and the window accepts work
  public func After(delay TimeSpan, action Action) WindowTimer ->
    scheduleTimer(action, delay.TotalMilliseconds, false, true)
  /// Runs an action repeatedly on the UI thread. Call on the UI thread while the window is open.
  /// Skips missed ticks. Rebuilds the Cell that started it after each run. Closing the window cancels pending timers.
  /// @param interval finite, positive interval
  /// @param action callback to run at each interval
  /// @returns a timer to cancel on the UI thread, or an inactive timer when the window rejects work
  /// @exception InvalidOperationException when called off the UI thread or before opening the window
  /// @exception ArgumentNullException when action is nil and the window accepts work
  /// @exception ArgumentOutOfRangeException when interval is nonpositive and the window accepts work
  public func Every(interval TimeSpan, action Action) WindowTimer ->
    scheduleTimer(action, interval.TotalMilliseconds, true, true)

  internal func AddCellTimer(cell Cell, milliseconds float64, action Action, repeating bool) WindowTimer {
    let timer = scheduleTimer(action, milliseconds, repeating)
    if timer.IsActive { timer.SetCellOwner(cell) }
    return timer
  }

  private func scheduleTimer(action Action, ms float64, repeating bool, owned bool = false) WindowTimer {
    if !acceptingPosts { return WindowTimer.Inactive() }
    requireUiThread("Window timer")
    WinSubCheck(IsOpen, "Window timers require an open window")
    ArgumentNullException.ThrowIfNull(action, "action")
    WinSubRange(Double.IsFinite(ms) && ms >= 0.0 && !(repeating && ms == 0.0),
      repeating ? "interval" : "delay")
    let timer = WindowTimer(this, owned ? CallbackDispatch.Bind(action) : action, ms, repeating ? ms : 0.0)
    timers.Add(timer)
    host?.Wake()
    return timer
  }

  internal func RemoveTimer(timer WindowTimer) {
    requireUiThread("WindowTimer.Dispose")
    timers.Remove(timer)
  }

  private func drainTimers(now float64) {
    if timers.Count == 0 { return }
    timerBatch.Clear()
    for i in 0 ... timers.Count {
      let t = timers[i]
      if t.IsActive && t.DueTicks <= now { timerBatch.Add(t) }
    }
    if timerBatch.Count == 0 { return }
    try { for i in 0 ... timerBatch.Count { if IsOpen { timerBatch[i].Fire(now) } } }
    finally {
      timerBatch.Clear()
      var i = timers.Count
      while i > 0 {
        i--
        if !timers[i].IsActive { timers.RemoveAt(i) }
      }
    }
  }

  private func nextTimerDeadlineSeconds() float64 {
    let now = nowTicks()
    var dl = Double.PositiveInfinity
    for i in 0 ... timers.Count {
      let t = timers[i]
      if t.IsActive { dl = Math.Min(dl, (t.DueTicks - now) / ticksSec()) }
    }
    return dl
  }

  private func clearTimers() {
    pendingCellMounts?.Clear()
    for t in timers { t.Cancel() }
    timers.Clear()
    timerBatch.Clear()
  }

  private func syncBridgeMetrics(b WindowHost) {
    queueNativeMetrics(b.LogicalWidth, b.LogicalHeight, b.FramebufferWidth, b.FramebufferHeight)
    consumeNativeMetrics()
  }

  /// Attaches this window to an external viewport without creating a desktop window.
  /// The host attaches its native presentation surface separately and drives RenderFrame.
  public func Attach(externalHost EmbeddedWindowHost) Window {
    ArgumentNullException.ThrowIfNull(externalHost, "externalHost")
    requireUiThread("Window.Attach")
    WinSubCheck(!IsOpen, "Window is already open")
    if popup == nil && (Owner != nil || Modal) {
      throw NotSupportedException("Embedded hosts own their native window relationships")
    }
    if accessibility?.Adapter is NativeAccessibilityAdapter {
      throw NotSupportedException("Embedded hosts provide their own native accessibility adapter")
    }
    acquireOwnerThread()
    try {
      let bridge = externalHost.Bind(this)
      embeddedHost = externalHost
      host = bridge
      prepare()
      configureHost(bridge)
      if title != "" { bridge.SetTitle(title) }
      finishHostOpen(bridge)
      syncBridgeMetrics(bridge)
      scheduler.Register(this)
      attachDiagnosticsIfEnabled()
      bridge.Wake()
      return this
    } catch (_ Exception) {
      try { Close() } catch (_ Exception) { }
      rethrow
    }
  }

  internal prop ExternallyDriven bool { get -> embeddedHost != nil }
  internal prop EmbeddedPresentationAttached bool { get -> windowTarget != nil }
  internal func RequireEmbeddedThread() -> requireUiThread("EmbeddedWindowHost")

  internal func AttachEmbeddedPresentation() {
    guard let ext = embeddedHost, let bridge = ext.Bridge else {
      throw InvalidOperationException("Window is not attached to an embedded host")
    }
    WinSubCheck(windowTarget == nil, "Presentation surface is already attached")
    let target = createEmbeddedTarget(ext, bridge)
    try {
      WinSubCheck(target.Resize(bridge.FramebufferWidth, bridge.FramebufferHeight),
        "Embedded presentation surface could not be sized")
      bindTarget(target)
      syncBridgeMetrics(bridge)
      requestRender()
    } catch (_ Exception) {
      target.Dispose()
      rethrow
    }
  }

  private func createEmbeddedTarget(ext EmbeddedWindowHost, bridge EmbeddedWindowBridge) WindowRenderTarget {
    guard let surface = SoftwareSurface else { return ext.CreateRenderTarget(bridge) }
    if !RendererSelection.Software {
      try { return ext.CreateRenderTarget(bridge) }
      catch (e Exception) when (isGraphicsStartupFailure(e) && RendererSelection.AllowsFallback
        && !VulkanSharedRuntime.HasPublishedRuntime) {
        RendererSelection.SelectSoftware(e.Message)
      }
    }
    return SoftwareWindowTarget(surface)
  }

  internal func DetachEmbeddedPresentation() {
    guard let target = windowTarget else { return }
    target.WaitForClose()
    let _ = unbindTarget()
    target.Dispose()
    requestRender()
  }

  internal func ServiceEmbeddedPendingSubmission() bool -> windowTarget?.ServicePendingSubmission() == true

  internal func PollEmbeddedQueueCompletion() bool {
    if windowTarget?.PollQueueCompletion() == true {
      hostState.PendingQueueCompleted = true
      return true
    }
    return false
  }

  internal prop EmbeddedQueueWorkerTid int32 { get -> vkTarget?.SubmitWorkerTid ?? 0 }
  internal prop EmbeddedLastGpuFrameNanos int64 { get -> vkTarget?.LastGpuFrameDurationNanos ?? 0L }

  internal func PumpEmbedded(dt float64, suspended bool) {
    let simDt = suspended || resumedFrame ? 0.0 : dt
    resumedFrame = false
    pumpCore(dt, false, !suspended && windowTarget != nil && framebufferWidth > 0 && framebufferHeight > 0,
      simDt, nowTicks())
    scheduler.DispatchGraphicsFailure(this)
    resumedFrame = EmbeddedFrameDelay(suspended) > 0.0
  }

  internal func ResetEmbeddedClock() {
    schedulerLastTicks = nowTicks()
    hostState.SimBank = 0.0
    resumedFrame = true
    requestRender()
  }

  internal func EmbeddedFrameDelay(suspended bool) float64 {
    if !IsOpen { return Double.PositiveInfinity }
    if hasImmediateService() || pendingMetrics || pendingRebuild != 0
      || pendingImageCompletion != 0 || pendingRetainedInvalidation != 0
      || (dirty && Root != nil) { return 0.0 }
    if suspended || windowTarget == nil || framebufferWidth <= 0 || framebufferHeight <= 0 {
      return Double.PositiveInfinity
    }
    return hasDemand() ? 0.0 : Math.Min(nextOffscreenDeadlineSeconds(),
      Math.Min(nextTimerDeadlineSeconds(), input.NextTickDeadlineSeconds()))
  }

  internal func OpenGpuSurfaceSessionResult() GpuSurfaceSessionResult {
    requireUiThread("GpuSurfaceSession.Open")
    return !IsOpen ? GpuSurfaceSessionResult(GpuSurfaceStatus.Closed)
      : (vkTarget?.OpenGpuSurfaceSession(this) ?? GpuSurfaceSessionResult(GpuSurfaceStatus.Unsupported))
  }

  internal func CreateOffscreenSession() OffscreenRenderSession? -> CreateOffscreenSessionResult().Session

  internal func CreateOffscreenSessionResult() OffscreenRenderSessionResult {
    requireUiThread("Window.CreateOffscreenSession")
    if !IsOpen || Closed.IsCancellationRequested {
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady, Error: "" }
    }
    let res = switch windowTarget {
      case target is VulkanWindowTarget: target.CreateOffscreenSession(Closed)
      case target is MetalWindowTarget: target.CreateOffscreenSession(Closed)
      case _ is SoftwareWindowTarget: OffscreenRenderSession.CreateSoftware(Closed)
      case _: OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.Unsupported, Error: "" }
    }
    if let s = res.Session {
      (offscreenSessions ??= List[OffscreenRenderSession]()).Add(s)
      s.SourceWindow = this
    }
    return res
  }

  internal func UnregisterOffscreenSession(session OffscreenRenderSession) {
    offscreenSessions?.Remove(session)
    session.SourceWindow = nil
  }

  internal func RequestOffscreenService() {
    if offscreenServiceTicks == 0.0 { offscreenServiceTicks = nowTicks() + ticksSec() / 1000.0 }
    host?.Wake()
  }

  internal func nextOffscreenDeadlineSeconds() float64 {
    if let sessions = offscreenSessions {
      for i in 0 ... sessions.Count {
        if sessions[i].WorkPending { return (offscreenServiceTicks - nowTicks()) / ticksSec() }
      }
    }
    return Double.PositiveInfinity
  }

  private func walkOffscreen(fn Action[OffscreenRenderSession]) {
    guard let sessions = offscreenSessions else { return }
    var i = 0
    while i < sessions.Count {
      let s = sessions[i]
      fn(s)
      if i < sessions.Count && Object.ReferenceEquals(sessions[i], s) { i++ }
    }
  }

  private func serviceOffscreenSessions() {
    walkOffscreen(s -> { if s.WorkPending { s.Service() } })
    offscreenServiceTicks = nextOffscreenDeadlineSeconds() != Double.PositiveInfinity
      ? nowTicks() + ticksSec() / 1000.0 : 0.0
  }

  private func prepareOffscreenSessionsClose() bool {
    guard let sessions = offscreenSessions else { return true }
    var ready = true
    walkOffscreen(s -> { if !s.PrepareClose() { ready = false } })
    if ready {
      for s in sessions { s.SourceWindow = nil }
      offscreenSessions = nil
      offscreenServiceTicks = 0.0
    }
    return ready
  }

  private func offscreenResult(status OffscreenRenderStatus) Task[OffscreenRenderResult] ->
    Task.FromResult(OffscreenRenderResult{ Status: status, Error: "" })

  internal func RenderOffscreenAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[WindowCapture?] ->
    OffscreenRenderSession.UnwrapCapture(RenderOffscreenResultAsync(root, options, cancellation, reusable))

  internal func RenderOffscreenResultAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[OffscreenRenderResult] {
    requireUiThread("Window.RenderOffscreenAsync")
    ArgumentNullException.ThrowIfNull(root, "root")
    validateOffscreenOptions(options)
    if cancellation.IsCancellationRequested || Closed.IsCancellationRequested {
      return offscreenResult(OffscreenRenderStatus.Cancelled)
    }
    if !IsOpen { return offscreenResult(OffscreenRenderStatus.NotReady) }
    if windowTarget is SoftwareWindowTarget {
      return Task.FromResult(renderSoftwareOffscreen(root, options, cancellation, Closed, reusable, out _))
    }
    if let mtl = windowTarget as MetalWindowTarget? {
      return mtl.RenderOffscreenAsync(root, options, cancellation, Closed, reusable)
    }
    return vkTarget?.RenderOffscreenAsync(root, options, cancellation, Closed, reusable)
      ?? offscreenResult(OffscreenRenderStatus.Unsupported)
  }

  internal func PrepareOffscreenPage(options OffscreenRenderOptions) {
    offscreenViewport = Vector2(float32(options.Size.Width), float32(options.Size.Height))
    dpi = Vector2(float32(float64(options.PixelWidth) / options.Size.Width),
      float32(float64(options.PixelHeight) / options.Size.Height))
    if let theme = env("GOO_RENDER_THEME") {
      applyPreferences(PlatformPreferences{
        Theme: theme == "dark" ? SystemTheme.Dark : SystemTheme.Light })
    }
    if !options.Settle && env("GOO_RENDER_SETTLE") != "1" {
      UpdateTree()
      return
    }
    for _ in 0 ... 32 {
      UpdateTree()
      if virtualRefreshDeferred { FlushDeferredVirtualization() }
      if hasPostedActions() { drainPostedActions() }
      if !hasPendingOffscreenSettleWork() { break }
    }
  }

  private func hasPendingOffscreenSettleWork() bool {
    if hasPostedActions() || dirty || virtualRefreshDeferred || Volatile.Read(&pendingRebuild) != 0
      || Volatile.Read(&pendingRetainedInvalidation) != 0
      || Volatile.Read(&pendingImageCompletion) != 0 { return true }
    lock cellQueueGate { return pendingCells.Count != 0 }
  }
}

internal func validateOffscreenOptions(options OffscreenRenderOptions) {
  WinSubRange(Double.IsFinite(options.Size.Width) && Double.IsFinite(options.Size.Height)
    && options.Size.Width > 0.0 && options.Size.Height > 0.0
    && options.Size.Width < float64(Int32.MaxValue) && options.Size.Height < float64(Int32.MaxValue),
    "options", "Layout dimensions must be finite and positive")
  WinSubRange(options.PixelWidth > 0 && options.PixelHeight > 0 && options.MaxBytes > 0,
    "options", "Pixel dimensions and MaxBytes must be positive")
}

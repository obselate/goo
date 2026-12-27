package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq
import System.Numerics
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading

private struct WinSubHostState {
  internal var ImageDisposeEpoch int64
  internal var SimBank float64
  internal var PendingQueueCompleted bool
  internal var QueueFrameMarked bool
  internal var HotReloadPending bool
  internal var HidePending bool
  internal var ObservedVisible bool
  internal var PresentRequired bool
  internal var MemPressure bool
  internal var PendingSize WinSubPendingSize
  internal var NativePointer Point?
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  /// Gets the current native desktop window on the UI thread after Open.
  /// Returns Unsupported before Open, during close, and on embedded hosts, including Android.
  /// Reading this property never blocks Goo input or changes focus.
  public prop NativeHandle NativeWindowHandle {
    get -> ui("Window.NativeHandle", openSdl?.GetNativeWindowHandle() ?? default(NativeWindowHandle))
  }
  /// Gets named, unattached Cell factories registered for display-free rendering.
  public prop Scenes IReadOnlyDictionary[string, Func[Cell]]? { get; init; }

  private var schedulerLastTicks float64
  private var hostState WinSubHostState

  internal func RebuildAllCells() {
    if nativeClosed || (!isOpen && node == nil) { return }
    hostState.HotReloadPending = true
    using let _ = WinSubOriginScope(LayoutCause.Environment)
    Root?.RequestHotReloadRebuild()
    if let tree = node {
      let s = Stack[Node]()
      s.Push(tree)
      while s.Count != 0 {
        let cur = s.Pop()
        var cell = cur.Fiber
        while let m = cell {
          m.RequestHotReloadRebuild()
          cell = m.directChild
        }
        if let c = cur.RetainedCustomLayout {
          c.RetainedAlgorithmScratch = nil
          c.Invalidate()
        }
        cur.RetainedVirtualState?.InvalidateForHotReload()
        for i in 0 ... cur.Children.Count { s.Push(cur.Children[i]) }
      }
    }
    dirtyRender()
  }

  shared {
    private let scheduler WindowScheduler = WindowScheduler()
    internal func WakeForApplicationActivations() -> scheduler.WakeForApplicationActivation()
    internal func WakeForApplicationWork() -> scheduler.WakeForApplicationWork()
    internal func RequestApplicationQuit() -> scheduler.RequestQuit()
    internal func RunHeadlessApplication() -> scheduler.Run()
    internal func RunLiveWindowScheduler() -> scheduler.Run()
    internal func ServiceNativeTracking() -> scheduler.ServiceNativeTracking()
    internal func ServiceLiveResize() -> scheduler.ServiceLiveResize()
    internal func ServiceLiveHeartbeat() -> scheduler.ServiceLiveHeartbeat()
    internal prop IsSchedulerRunning bool { get -> scheduler.IsRunning }
    internal func RequestHotReload() -> scheduler.RequestHotReload()
    internal func DrainLiveWindowsForTest() -> scheduler.DrainClosingForTest()
  }

  internal prop GraphicsFailure VulkanTerminalFailure? { get -> vkTarget?.TerminalFailure }
  internal prop SoftwareSurface SoftwareSurfaceHost? { get -> softwareSurfaceOf(host) }
  internal func NativeResizable() bool -> host?.NativeResizable == true

  private func postPresentationAccepted(receipt WindowPresentationAccepted) {
    Post(() -> {
      if isOpen {
        notifications.PresentationAccepted?.Invoke(receipt)
        notifications.FramePresented.RaiseFrame(this, (h, _) -> h())
      }
    })
  }

  private func bindTarget(target WindowRenderTarget) {
    windowTarget = target
    profiler.Sink = target.ProfileSink
    let cb Action[int64] = ticks -> {
      if !isOpen { return }
      acceptedFrameIndex++
      sdl?.UncloakPresentedWindow()
      let receipt = WindowPresentationAccepted{ FrameIndex: acceptedFrameIndex, AcceptedTicks: ticks }
      completePresentationWaiters(receipt)
      if notifications.PresentationAccepted != nil || !notifications.FramePresented.IsEmpty {
        postPresentationAccepted(receipt)
      }
    }
    presHook = cb
    target.PresentationAccepted += cb
  }

  private func unbindTarget() WindowRenderTarget? {
    let cur = windowTarget
    if let t = cur, let cb = presHook { t.PresentationAccepted -= cb }
    presHook = nil
    windowTarget = nil
    profiler.Sink = nil
    return cur
  }

  internal func SwitchToSoftwareRenderer() string? {
    guard let native = host, let surface = SoftwareSurface
      && (vkTarget != nil || windowTarget is MetalWindowTarget) else {
      return "The window has no surface for the software renderer"
    }
    if let reason = sdl?.SoftwareHandoffUnavailableReason() { return reason }
    native.RefreshMetricsIfChanged()
    let (w, h) = (native.FramebufferWidth, native.FramebufferHeight)
    var sw SoftwareWindowTarget
    try {
      if let old = vkTarget {
        if let reason = old.ReleasePresentationForSoftware() { return reason }
        sdl?.UnloadVulkanLibrary()
      } else if let mtl = windowTarget as MetalWindowTarget? {
        mtl.WaitForClose()
        mtl.Dispose()
      }
      sw = SoftwareWindowTarget(surface)
      if !sw.Resize(w, h) {
        sw.Dispose()
        return "Framebuffer dimensions are not supported by the software renderer"
      }
    } catch (e Exception) when (isGraphicsStartupFailure(e)) { return e.Message }
    let _ = unbindTarget()
    if let desktop = sdl { desktop.CanMinimize = nil }
    bindTarget(sw)
    sw.SetVSync(VSync)
    sw.SetHidden(sdl?.IsPresentationUnavailable == true)
    applyNativeResize(native.LogicalWidth, native.LogicalHeight, w, h)
    pendingMetrics = false
    hostState.PendingQueueCompleted = false
    hostState.QueueFrameMarked = false
    hostState.MemPressure = false
    wakeRender()
    return nil
  }

  private func forceCloseWake() {
    Interlocked.Exchange(&closeRequested, 2)
    host?.Wake()
  }

  internal func CloseAfterGraphicsFailure() {
    forceCloseWake()
    popup?.Dismiss(PopupDismissReason.PlatformDismissed)
  }

  internal prop OwnsCurrentThread bool {
    get -> !uiThreadBound || Environment.CurrentManagedThreadId == ownerThreadId
  }

  internal func requireUiThread(operation string) {
    if !OwnsCurrentThread {
      throw InvalidOperationException(
        "$operation ran on thread ${Environment.CurrentManagedThreadId} instead of window owner thread "
        + "$ownerThreadId: use Cell.Post, State.Post, or Application.Post to run work on the UI thread.")
    }
  }

  private func pushSize() {
    guard let native = host else { return }
    constrainSize()
    native.SetSize(width, height)
  }

  private func acquireOwnerThread() {
    if !scheduler.IsRunning { Application.BeginDispatcherSession() }
    ownerThreadId = WindowOwnerThread.Acquire()
    ownerThreadRegistered = true
    uiThreadBound = true
  }

  private func finishHostOpen(native WindowHost) {
    input.SetUiScale(float32(NativeScale))
    input.Attach(native)
    IsOpen = true
    Application.HasOpenedWindow = true
    registerOwnership()
    applyPreferences(native.Preferences)
  }

  /// Creates the native window inside the display's usable bounds unless the declared minimum size exceeds them.
  /// Centers the window when no position is set, otherwise keeps the requested position inside those bounds.
  /// Where the platform reports frame extents before the first show, the decorated frame stays inside too.
  /// A closed window cannot reopen. Create a new Window after closing.
  /// @returns this window after native initialization
  /// @exception GraphicsUnavailableException when the selected renderer cannot initialize.
  /// @exception InvalidOperationException when this window has started closing.
  public func Open() Window {
    if OperatingSystem.IsBrowser() {
      throw PlatformNotSupportedException("Browser apps open embedded windows via Goo.Wasm.")
    }
    requireUiThread("Window.Open")
    WinSubCheck(!callbackClosing, "A closed Window cannot be reopened. Create a new Window.")
    if isOpen {
      attachDiagnosticsIfEnabled()
      return this
    }
    SdlRuntime.RequireMainThread("Window.Open")
    validateOwnership()
    acquireOwnerThread()
    var (initGfx, ownsReport) = (false, false)
    try {
      let capStart = VulkanDiagnostics.Enabled
      if capStart { VulkanDiagnostics.BindOpenOrigin(uint64(Stopwatch.GetTimestamp())) }
      prepare()
      constrainSize()
      if VulkanDiagnostics.StartupReportEnabled { ownsReport = VulkanStartupReport.Begin() }
      let (pref, initScale) = (RendererSelection.Resolve(), contentScale)
      var (sdlStart, sdlEnd) = (0uL, 0uL)
      var target WindowRenderTarget?
      while true {
        try {
          sdlStart = capStart ? uint64(Stopwatch.GetTimestamp()) : 0uL
          initGfx = false
          let native = createNativeHost()
          sdlEnd = capStart ? uint64(Stopwatch.GetTimestamp()) : 0uL
          host = native
          configureOpeningHost(native)
          initGfx = true
          if RendererSelection.Software {
            let sw = SoftwareWindowTarget(native)
            target = sw
            if ownsReport { VulkanStartupReport.Current?.Device(sw.RenderingDevice.Name) }
            native.DeferFirstShow()
          } else if OperatingSystem.IsMacOS() {
            let mtl = MetalWindowTarget(native)
            target = mtl
            if ownsReport { VulkanStartupReport.Current?.Device(mtl.RenderingDevice.Name) }
          } else { target = VulkanWindowTarget(native) }
          break
        } catch (err Exception) when ((err is GraphicsUnavailableException
          || (initGfx && isGraphicsStartupFailure(err)))
          && pref == RendererPreference.Automatic && !RendererSelection.Software
          && !VulkanDrivers.ExplicitlyConfigured && !VulkanSharedRuntime.HasPublishedRuntime) {
          if !SdlHost.SupportsBuiltinSoftwarePresentation() { rethrow }
          VulkanStartupReport.Current?.Fallback(err)
          host?.Dispose()
          host = nil
          contentScale = initScale
          RendererSelection.SelectSoftware(err.Message)
        }
      }
      let native = sdl!!
      if ownsReport { VulkanStartupReport.Current?.StopCapture() }
      initGfx = false
      bindTarget(target)
      if let vk = vkTarget {
        native.BindMinimizeGuard(vk.CanMinimizeNativeWindow)
        if capStart { vk.RecordSdlWindowCreate(sdlStart, sdlEnd) }
      }
      applyHostBackdrop(native, backdrop)
      configureHost(native)
      initGfx = true
      if !applyNativeResize(native.LogicalWidth, native.LogicalHeight,
        native.FramebufferWidth, native.FramebufferHeight) {
        throw GraphicsUnavailableException("Window initialization could not create a render target")
      }
      initGfx = false
      if ownsReport { VulkanStartupReport.Finish() }
      ownsReport = false
      x = native.X
      y = native.Y
      syncPosition()
      native.TransferPost = Post
      native.NativeDragPost = postNativeDragStart
      finishHostOpen(native)
      syncMenuBarOnOpen()
      family?.NativeDrop?.Bind(native)
      if accessibility?.Adapter == nil && NativeAccessibilityAdapter.IsAvailable {
        let a = NativeAccessibilityAdapter()
        a.SetOwner(this)
        (accessibility ??= AccessibilityManager(this)).SetAdapter(a)
      }
      (accessibility?.Adapter as NativeAccessibilityAdapter?)?.Bind(native)
      measureInitialContent()
      if let saved = restoring { let _ = RestorePlacement(saved) }
      SyncNativeDropTargets()
      WinSubCheck(!initiallyVisible || Show(), "Native window show failed")
      schedulerLastTicks = nowTicks()
      hostState.SimBank = 0.0
      scheduler.Register(this)
      attachDiagnosticsIfEnabled()
      return this
    } catch (e Exception) {
      if ownsReport { VulkanStartupReport.Finish(e) }
      try { Close() } catch (_ Exception) { }
      if ((initGfx && isGraphicsStartupFailure(e)) || e is GraphicsUnavailableException)
        && (VulkanDiagnostics.StartupReportEnabled || e is not GraphicsUnavailableException) {
        throw GraphicsUnavailableException(VulkanDiagnostics.StartupReportEnabled
          ? VulkanStartupReport.FailureMessage(e.Message) : e.Message, e)
      }
      rethrow
    }
  }

  private func attachDiagnosticsIfEnabled() {
    if env("GOO_DEVTOOLS") == "1" { AttachDiagnostics(env("GOO_DEVTOOLS_INPUT") == "1") }
  }
  private func env(name string) string? -> Environment.GetEnvironmentVariable(name)
  private func isGraphicsStartupFailure(e Exception) bool ->
    e is GraphicsUnavailableException || e is InvalidOperationException
      || e is PlatformNotSupportedException || e is ExternalException
      || e is DllNotFoundException || e is EntryPointNotFoundException

  private func configureOpeningHost(native SdlHost) {
    contentScale = DisplayScale.ResolveContentScale(native.LogicalWidth, native.LogicalHeight,
      native.FramebufferWidth, native.FramebufferHeight, native.DisplayScale, native.PixelDensity)
    if minSize != default(LayoutSize) || maxSize != default(LayoutSize) { applySizeLimits(minSize, maxSize) }
    if let windowIcon = icon && !(windowIcon is NoImage) { native.SetIcon(windowIcon) }
    if !focusable && hasCap(native, WindowCapabilities.Focusability) { native.SetFocusable(false) }
    if popup == nil && EffectiveTopmost && hasCap(native, WindowCapabilities.Topmost) { native.SetTopmost(true) }
    SyncTitlebarHook()
    if let p = Owner && popup == nil {
      native.SetOwner(p.sdl ?? throw NotSupportedException("The owner does not have a native desktop host"),
        Modal)
    }
    native.SetFrameTheme(resolvedFrameTheme())
    native.SetContentUnderTitlebar(contentUnderTitlebar)
    native.TitlebarControlsChanged += () -> {
      tracked.TitlebarControlsRect?.Sync(native.TitlebarControlsRect)
      requestRender()
    }
    native.SafeAreaChanged += () -> {
      tracked.SafeAreaInsets?.Sync(currentSafeAreaInsets())
      requestRender()
    }
  }

  internal func ExposeSoftwareWindowForTest() -> sdl?.QueuePresentationExpose()
  internal func SetTitlebarControlsRectForTest(rect ElementRect?) -> sdl?.SetTitlebarControlsRectForTest(rect)
  internal prop SoftwareFrameDamageForTest DamageResult {
    get -> swTarget?.LastFrameDamageResult ?? DamageResult.Unchanged
  }

  internal func ObserveSoftwarePresentationForTest(observer Action[DamageResult, int32, int32]) Action {
    let target = swTarget ?? throw InvalidOperationException("Software target required")
    let cb Action[int64] = _ -> observer(target.LastFrameDamageResult, framebufferWidth, framebufferHeight)
    target.PresentationAccepted += cb
    return () -> { target.PresentationAccepted -= cb }
  }

  private func configureHost(native WindowHost) {
    if let s = native as SdlHost? { s.CallbackContext = CallbackContext() }
    native.PreferencesChanged += applyPreferences
    native.PointerPressed += (_, _, _, _, _, _, _, _) -> DismissChildMenus(PopupDismissReason.OutsideInteraction)
    native.KeyPressed += (key, _, _) -> {
      // With an open tooltip the key closes only the tooltip, in KeyboardInput.
      if !HasChildPopup && key is Key.Escape or Key.BrowserBack { popup?.Dismiss(PopupDismissReason.Escape) }
    }
    native.VisibilityChanged += observeVisibility
    observedOcclusion = WindowOcclusion.Unknown
    native.OcclusionChanged += v -> {
      if setUi("Window.OcclusionChanged", ref observedOcclusion, v) { notifications.OcclusionChanged.Raise(v, (h, v) -> h(v)) }
    }
    native.MetricsChanged += queueNativeMetrics
    native.DisplayChanged += () -> {
      using let _ = WinSubOriginScope(LayoutCause.Environment)
      notifications.DisplayChanged.Raise(h -> h())
    }
    native.StateChanged += (v WindowState) -> {
      using let _ = WinSubOriginScope(LayoutCause.Environment)
      state = v
      tracked.State?.Sync(v)
      observeVisibility()
      if nativeFocused && Showing && !isFocused { handleFocusChanged(true) }
      requestRender()
      notifications.StateChanged.Raise(State, (h, v) -> h(v))
    }
    native.Moved += (px, py) -> {
      x = px
      y = py
      syncPosition()
    }
    native.FocusChanged += hasFocus -> {
      nativeFocused = hasFocus
      handleFocusChanged(hasFocus)
    }
    native.Exposed += requestPresent
    native.CloseRequested += reason -> {
      popup?.Dismiss(PopupDismissReason.PlatformDismissed)
      if reason == WindowCloseReason.Terminating { Interlocked.Exchange(&closeRequested, 2) }
      else { Interlocked.CompareExchange(&closeRequested, 1, 0) }
    }
  }

  internal func handleFocusChanged(hasFocus bool) {
    let focused = hasFocus && focusable && !hostState.HidePending
      && (host is EmbeddedWindowBridge || host?.IsVisible == true)
    let changed = isFocused != focused
    IsFocused = focused
    if focused {
      input.FocusGained()
      let prev = pendingPopupFocus?.Target as Node?
      pendingPopupFocus = nil
      if let p = prev && !p.Retired && PopupOwnerOpen && !IsInputBlocked { FocusElement(p) }
      pendingReconcileEffects |= EfInput
    } else { input.FocusLost(node, resolver) }
    markDirtyAndRender()
    RefreshPlatformInput()
    if !changed { return }
    (accessibility?.Adapter as NativeAccessibilityAdapter?)?.FocusChanged(focused)
    notifications.FocusChanged.Raise(focused, (h, v) -> h(v))
  }

  /// Queues an idempotent close request. This is safe from any thread.
  public func RequestClose() { if Interlocked.CompareExchange(&closeRequested, 1, 0) == 0 { host?.Wake() } }

  internal func drainCloseRequest() bool {
    let s = Interlocked.CompareExchange(&closeRequested, 0, 1)
    if s == 2 { return true }
    if s != 1 { return false }
    let e = WindowClosingEvent()
    notifications.Closing.Raise(e, (h, v) -> {
      try { h(v) } catch (err Exception) {
        v.Cancel = true
        rethrow
      }
    })
    if e.Cancel { return false }
    Interlocked.Exchange(&closeRequested, 2)
    return true
  }

  private func pumpDirect(op string, dt float64, wait bool) {
    requireUiThread(op)
    hostState.SimBank = 0.0
    pumpCore(dt, wait, true, dt, nowTicks())
    schedulerLastTicks = nowTicks()
    scheduler.DispatchGraphicsFailure(this)
  }

  internal func Pump(dt float64) {
    if let ext = embeddedHost {
      requireUiThread("Window.Pump")
      hostState.SimBank = 0.0
      PumpEmbedded(dt, ext.IsSuspended)
      return
    }
    pumpDirect("Window.Pump", dt, true)
    scheduler.DrainNativeStarts()
  }

  internal func PumpScheduled(dt float64) -> pumpDirect("Window scheduled pump", dt, false)

  private func postNativeDragStart(action Action) bool {
    if openHost == nil { return false }
    scheduler.QueueNativeStart(action)
    host?.Wake()
    return true
  }

  private func nominalFrameSeconds() float64 ->
    1.0 / Math.Clamp(sdl?.FramePacing.RefreshRate ?? 60.0, 30.0, 480.0)

  internal func SchedulerPump(now float64, frameAllowed bool) {
    requireUiThread("Window scheduled pump")
    let dt = schedulerLastTicks > 0.0 ? Math.Max(0.0, (now - schedulerLastTicks) / ticksSec()) : 0.0
    schedulerLastTicks = now
    let activeDt = hasDemand() ? dt : 0.0
    let simDt = frameAllowed ? hostState.SimBank + activeDt : 0.0
    hostState.SimBank = frameAllowed ? 0.0 : hostState.SimBank + activeDt
    pumpCore(dt, false, frameAllowed, simDt, now)
  }

  private func pumpCore(dt float64, waitForEvents bool, frameAllowed bool, simDt float64, pumpTicks float64) {
    validateDelta(dt, "dt")
    validateDelta(simDt, "simulationDt")
    guard let native = host else { return }
    using let _ = CallbackScope(CallbackContext())
    var qDoneAtEntry = hostState.PendingQueueCompleted || windowTarget?.PollQueueCompletion() == true
    if !qDoneAtEntry && frameAllowed && queuePending {
      if let vk = vkTarget && vk.WaitPendingQueueCompletion(2) { qDoneAtEntry = true }
    }
    hostState.PendingQueueCompleted = false
    if callbackClosing || native.IsClosing {
      if scheduler.InLiveResize {
        native.Wake()
        return
      }
      if waitForEvents { native.PollEvents() }
      Close()
      if isOpen && waitForEvents { native.WaitEvents(1) }
      return
    }
    if !isOpen { return }
    if ImageSource.DisposeEpoch != hostState.ImageDisposeEpoch {
      hostState.ImageDisposeEpoch = ImageSource.DisposeEpoch
      requestRender()
    }
    let prof = profiler.Active
    if prof { profiler.BeginPump() }
    let (framePt, eventsPt) = (profiler.Start(), profiler.Start())
    let (prevProf, prevWin) = (FrameProfiler.Current, Window.EnterCurrent(this))
    FrameProfiler.Current = prof ? profiler : nil
    var (rendered, deferred, endFrame, eventsRecorded) = (false, false, false, false)
    try {
      if waitForEvents { waitPumpEvents(native) }
      checkPopupDismissal()
      if prof { profiler.BeginFrameTrace() }
      Application.DrainActivations()
      let repeatTicks = Stopwatch.GetTimestamp()
      nativeModal?.DrainCompletion()
      if scheduler.InLiveResize {
        if SchedulerClosingOrRequested() {
          native.Wake()
          endFrame = true
          return
        }
      } else {
        if isOpen && !native.IsClosing && drainCloseRequest() { native.BeginClose() }
        if native.IsClosing || !isOpen {
          endFrame = true
          if isOpen { Close() }
          return
        }
      }
      if GraphicsFailure != nil { return }
      if hostState.HidePending && !queuePending { hideNative(native) }
      (native as SdlHost?)?.ApplyPendingMinimize()
      consumeNativeMetrics()
      endFrame = true
      if !isOpen || GraphicsFailure != nil { return }
      native.ClearPendingEvents()
      profiler.Record(FrameProfileStage.Events, eventsPt)
      eventsRecorded = true
      drainPostedActions()
      drainTimers(nowTicks())
      if nextOffscreenDeadlineSeconds() <= 0.0 { serviceOffscreenSessions() }
      if !isOpen { return }
      let inPt = profiler.Start()
      let inputChanged = if IsInputBlocked {
        input.Reset(node, resolver)
        false
      } else { input.Drain(node, resolver, timeS, repeatTicks) }
      profiler.Record(FrameProfileStage.Input, inPt)
      if inputChanged {
        accessibility?.MarkDirty()
        resolver.VisualDirty = true
      }
      if input.ConsumeScrollRectsDirty() { pendingReconcileEffects |= EfPaint | EfScroll | EfA11y }
      var effFrameAllowed = frameAllowed
      var effSimDt = simDt
      if !effFrameAllowed && !waitForEvents && !scheduler.InLiveResize && SchedulerFrameDue(pumpTicks) {
        effFrameAllowed = true
        effSimDt = hostState.SimBank > 0.0 ? hostState.SimBank : (hasScrollDemand() ? nominalFrameSeconds() : 0.0)
        hostState.SimBank = 0.0
      }
      let allowFrame = effFrameAllowed && (Showing || firstShowPending())
        && (!swRetryPending() || native.IsFrameDue(nowTicks()))
      let treePt = profiler.Start()
      if !themeOverlayCapturePending() {
        UpdateTree(dt, allowFrame ? Math.Min(effSimDt, 1.0 / 30.0) : 0.0,
          windowTarget == nil || (allowFrame && !queuePending))
      }
      if !isOpen { return }
      RefreshPlatformInput()
      profiler.Record(FrameProfileStage.Tree, treePt)
      native.SetCursor(resolvePointerCursor())
      let qDone = qDoneAtEntry || windowTarget?.PollQueueCompletion() == true
      if GraphicsFailure != nil { return }
      if qDone {
        rendered = true
        if !hostState.QueueFrameMarked { native.MarkFrame(nowTicks()) }
        hostState.QueueFrameMarked = false
      }
      let capDemand = hasPendingPublicCapture()
      if advanceCapture() {
        if capture.Owner == CapTheme { completePendingThemeOverlayCapture() }
        else { completePendingCaptureAsync() }
        if !isOpen { return }
      }
      if GraphicsFailure != nil { return }
      let capOk = !themeOverlayCapturePending()
      if capOk && (resolver.VisualDirty
        || (windowTarget?.NeedsRender == true && !queuePending && !hostState.MemPressure)) { requestRender() }
      let needFrame = capOk && renderDirty
      if allowFrame && needFrame && windowTarget != nil && !queuePending {
        FlushDeferredVirtualization()
        if !isOpen || !submitFrame(native, pumpTicks, ref rendered) { return }
      } else if (allowFrame && !needFrame) || capDemand { native.MarkFrame(nowTicks()) }
      deferred = queuePending || (!allowFrame && needFrame)
    } catch (_ Exception) {
      endFrame = false
      profiler.Record(FrameProfileStage.Frame, framePt, -1)
      rethrow
    } finally {
      if endFrame {
        if !eventsRecorded { profiler.Record(FrameProfileStage.Events, eventsPt) }
        profiler.EndFrame(framePt, rendered, deferred)
      }
      FrameProfiler.Current = prevProf
      Window.ExitCurrent(prevWin)
    }
  }

  private func submitFrame(native WindowHost, pumpTicks float64, ref rendered bool) bool {
    let (renderPt, beginPt) = (profiler.Start(), profiler.Start())
    windowTarget?.SetFrameDemand(hostState.PresentRequired, forceRenderSubmission)
    windowTarget?.BeginFrame()
    if GraphicsFailure != nil {
      rendered = false
      return false
    }
    profiler.Record(FrameProfileStage.TargetBegin, beginPt)
    if let target = windowTarget {
      flushForeground()
      let pt = profiler.Start()
      var ok = false
      try {
        target.Render(node, portalRoot, RenderBackground, RenderScale, DiagnosticsSession?.Overlay)
        ok = true
      } finally { profiler.Record(FrameProfileStage.Paint, pt, ok ? 0 : -1) }
    }
    let swapPt = profiler.Start()
    windowTarget?.Present()
    profiler.Record(FrameProfileStage.Present, swapPt)
    profiler.Record(FrameProfileStage.Render, renderPt)
    let (submitted, queued) = (windowTarget?.LastFrameSubmitted == true, queuePending)
    hostState.MemPressure = !submitted && !queued && windowTarget?.MemoryPressureWaiting == true
    if hostState.MemPressure { resolver.VisualDirty = false }
    if submitted || queued
      || (windowTarget?.LastFrameDamageResult ?? DamageResult.Rendered) == DamageResult.Unchanged {
      markFrameRendered()
      if submitted { rendered = true }
      hostState.QueueFrameMarked = queued && !submitted
      native.MarkFrame(pumpTicks)
    } else {
      hostState.QueueFrameMarked = false
      if !hostState.MemPressure && vkTarget?.FrameFailureRetryable == true { native.RetryFrame(nowTicks()) }
      else { native.DeferFrame(nowTicks()) }
    }
    return true
  }

  private func waitPumpEvents(native WindowHost) {
    let retry = swRetryPending() ? native.FrameWaitMilliseconds(nowTicks(), 16) : 0
    if retry != 0 { native.WaitEvents(retry) }
    else if hasDemand() { native.PollEvents() }
    else if let rec = FrameRecorder.Current {
      let start = Stopwatch.GetTimestamp()
      native.WaitEvents(idleWaitMs(float64(start)))
      if Object.ReferenceEquals(FrameRecorder.Current, rec) {
        rec.Duration(VulkanDiagnosticEventIds.EventWait, VulkanDiagnosticCategories.Timing,
          profiler.Context, start, Stopwatch.GetTimestamp(), source: "idle.wait")
      }
    } else { native.WaitEvents(idleWaitMs(nowTicks())) }
  }

  private func resolvePointerCursor() Cursor {
    guard let p = hostState.NativePointer else { return input.CurrentCursor() }
    let h = hitTest(int32(p.X), int32(p.Y))
    return h >= WindowHitResult.TopLeft && h <= WindowHitResult.Left
      ? Cursor(int32(Cursor.ResizeNorthwest) + int32(h) - int32(WindowHitResult.TopLeft))
      : input.CurrentCursor()
  }

  private prop closeState int32 { get -> Volatile.Read(&closeRequested) }
  private func hasDemand() bool -> motionPump.Active || resolver.Animating.Count > 0
    || (!hostState.MemPressure && (renderDirty || windowTarget?.NeedsRender == true))
    || pendingRebuild != 0 || pendingImageCompletion != 0 || pendingRetainedInvalidation != 0
    || hasScrollDemand() || accessibility?.HasDemand == true || hasPostedActions()
    || MetricSubscriptions.HasDemand(this) || queuePending
    || (isPublicOrThemeCapture && capture.Status == CapNotReady)
    || closeState != 0 || hostClosing || hostState.HidePending || scheduler.HasPendingStartup()

  internal func schedulerStartupPending() bool -> windowTarget is SoftwareWindowTarget ? firstShowPending()
    : (vkTarget?.StartupPending == true && (Showing || firstShowPending() || queuePending))
  private func swRetryPending() bool -> swTarget?.PresentationRetryPending == true
  private func firstShowPending() bool -> sdl?.FirstShowPending == true
  private func frameSlotPending() bool -> vkTarget?.FrameSlotPending() == true
  private func hasPendingQueueWork() bool -> queuePending || windowTarget?.RetirementWorkPending == true
  internal func SchedulerClosing() bool -> callbackClosing || hostClosing || closeState == 2
  internal func SchedulerClosingOrRequested() bool -> callbackClosing || hostClosing || closeState != 0

  private func hasImmediateService() bool -> callbackClosing || host?.HasPendingEvents == true
    || hasPostedActions() || Application.HasPendingPostedWork || closeState != 0 || hostClosing
    || Application.HasPendingActivation || nativeModal?.HasCompletion == true
    || (hostState.HidePending && !queuePending) || sdl?.MinimizeReady == true

  internal func hasPendingRunWork() bool -> hasImmediateService() || hasPendingQueueWork()
    || schedulerStartupPending() || hasPendingPublicCapture()
    || nextOffscreenDeadlineSeconds() != Double.PositiveInfinity

  internal func serviceScheduled(now float64, forceFrame bool) bool {
    if GraphicsFailure != nil && !SchedulerClosingOrRequested() { return true }
    if windowTarget?.PollQueueCompletion() == true { hostState.PendingQueueCompleted = true }
    let hadMetrics = pendingMetrics
    if forceFrame && Showing && hadMetrics && hasPendingQueueWork() { DrainLiveResizeQueue(24, true) }
    let service = hasImmediateService() || hasPendingQueueWork()
    let frameDue = SchedulerFrameDue(now) || (forceFrame && Showing
      && (pendingMetrics || renderDirty || windowTarget?.NeedsRender == true) && !queuePending)
    if service || SchedulerTimedServiceDue(now) || frameDue { SchedulerPump(now, frameDue) }
    if VulkanDeviceRecoveryCoordinator.PendingFailure != nil
      || (isOpen && GraphicsFailure != nil && !SchedulerClosingOrRequested()) { return true }
    if forceFrame && hadMetrics && frameDue && Showing && hasPendingQueueWork() {
      DrainLiveResizeQueue(32, false)
    }
    return false
  }

  internal func DrainLiveResizeQueue(timeoutMs int32, waitForGpu bool = false) {
    if let vk = vkTarget { let _ = vk.CompletePendingQueueWork(timeoutMs, waitForGpu) }
    else if let mtl = windowTarget as MetalWindowTarget? && waitForGpu { mtl.DrainLiveResizeQueue(timeoutMs) }
  }

  internal func SchedulerFrameDue(now float64) bool {
    guard let native = host else { return false }
    if (!Showing && !firstShowPending()) || !hasDemand() || queuePending
      || (swRetryPending() && !native.IsFrameDue(now)) { return false }
    return firstShowPending() || (native.SchedulerPacingAvailable
      && (FramePacing == WindowFramePacing.Uncapped || native.IsFrameDue(now)) && !frameSlotPending())
  }

  internal func SchedulerWaitMs(now float64) int32 {
    if VulkanDeviceRecoveryCoordinator.PendingFailure != nil || GraphicsFailure != nil { return 0 }
    if callbackClosing {
      if hasContinuations() { return 0 }
      if Volatile.Read(&callbackOperations) == 0 { return queuePending ? idleWaitMs(now) : 1 }
      return Math.Max(1, int32(Math.Ceiling(Math.Min(250.0,
        Math.Max(0.0, cb.Deadline - now) * 1000.0 / ticksSec()))))
    }
    if hasImmediateService() { return 0 }
    if windowTarget?.RetirementWorkPending == true { return 1 }
    let idle = idleWaitMs(now)
    if SchedulerTimedServiceDue(now) { return 0 }
    if queuePending || !(Showing && hasDemand()) { return idle }
    guard let native = host && native.SchedulerPacingAvailable else { return idle }
    if FramePacing == WindowFramePacing.Uncapped && !swRetryPending() { return frameSlotPending() ? idle : 0 }
    let pacing = native.FrameWaitMilliseconds(now, idle)
    return pacing == 0 && frameSlotPending() ? idle : Math.Min(pacing, idle)
  }

  private func minDeadlineSeconds() float64 ->
    Math.Min(nextOffscreenDeadlineSeconds(), Math.Min(nextTimerDeadlineSeconds(),
      Math.Min(input.NextTickDeadlineSeconds(schedulerLastTicks > 0.0
        ? Math.Max(0.0, (nowTicks() - schedulerLastTicks) / ticksSec()) : 0.0), nextScrollDeadlineSeconds())))

  internal func SchedulerTimedServiceDue(now float64) bool ->
    (hasPendingPublicCapture() && host?.IsFrameDue(now) == true) || minDeadlineSeconds() <= 0.0
  internal func RefreshSchedulerMetrics() -> host?.RefreshMetricsIfChanged()

  private func idleWaitMs(now float64) int32 {
    let ms = Math.Max(1, int32(Math.Ceiling(Math.Min(0.25, minDeadlineSeconds()) * 1000.0)))
    return !hasPendingPublicCapture() ? ms
      : (!capture.Pending ? 1 : (host?.FrameWaitMilliseconds(now, ms) ?? ms))
  }

  private func nextScrollDeadlineSeconds() float64 {
    if !Showing { return Double.PositiveInfinity }
    guard let n = node else { return Double.PositiveInfinity }
    var d = Double.PositiveInfinity
    let scrollers = layout.ScrollNodes(n)
    for i in 0 ... scrollers.Count { d = Math.Min(d, ScrollState.DeadlineSeconds(scrollers[i])) }
    return d
  }

  private func hasScrollDemand() bool {
    guard let n = node else { return false }
    let scrollers = layout.ScrollNodes(n)
    for i in 0 ... scrollers.Count { if ScrollState.HasDemand(scrollers[i]) { return true } }
    return false
  }

  internal func RunApplication() {
    let output = env("GOO_RENDER_OUT")
    if output != nil || env("GOO_RENDER_LIST") == "1" {
      renderCommandFrame(output ?? "")
      return
    }
    WinSubCheck(embeddedHost == nil, "Embedded windows use the host frame loop")
    SdlRuntime.RequireMainThread("Application.Run")
    Open()
    try {
      Window.RunLiveWindowScheduler()
      CloseAfterRun()
    } catch (_ Exception) {
      try { CloseAfterRun() } catch (_ Exception) { }
      rethrow
    }
  }

  internal func CloseAfterRun() {
    let dl = nowTicks() + (CloseDrainMs / 1000.0 + 1.0) * ticksSec()
    while isOpen && nowTicks() < dl {
      Close()
      if isOpen { host?.WaitEvents(queuePending ? 250 : 1) }
    }
  }

  private func runCleanup(ref firstError Exception?, action Action) {
    try { action() } catch (e Exception) { firstError ??= e }
  }

  internal func teardownNative() {
    requireUiThread("Window teardown")
    var err Exception? = nil
    if let a = accessibility?.Adapter as NativeAccessibilityAdapter? { runCleanup(ref err, a.Unbind) }
    if let drop = family?.NativeDrop { runCleanup(ref err, drop.Unbind) }
    cleanAll(ref err, disposeMenuBar, () -> input.Reset(node, resolver), input.Dispose, RefreshPlatformInput)
    let (target, native) = (unbindTarget(), host)
    host = nil
    embeddedHost = nil
    schedulerLastTicks = 0.0
    hostState = WinSubHostState{}
    acceptedFrameIndex = 0uL
    cancelPendingCaptureAsync()
    capture = WinSubCapture{}
    framebufferWidth = 0
    framebufferHeight = 0
    pendingMetrics = false
    IsOpen = false
    renderDirty = true
    Interlocked.Exchange(&closeRequested, 0)
    IsFocused = false
    nativeFocused = false
    if let cur = target { runCleanup(ref err, cur.Dispose) }
    if let cur = native {
      cur.Closed += completeClose
      runCleanup(ref err, cur.Dispose)
    } else { runCleanup(ref err, completeClose) }
    if let e = err { ExceptionDispatchInfo.Capture(e).Throw() }
  }

  /// Closes the window unconditionally on its UI thread, without the Closing event.
  public func Close() {
    requireUiThread("Window.Close")
    if embeddedHost == nil && scheduler.InLiveResize {
      forceCloseWake()
      return
    }
    using let _ = CallbackScope(CallbackContext())
    if !callbackClosing { beginCallbackClose() }
    if !cb.DrainReady || !finishCallbackDrain() || !closeNativeModal()
      || !closeFileDialog() || !closeOwnedWindows() || !prepareOffscreenSessionsClose()
      || windowTarget?.PrepareClose() == false {
      forceCloseWake()
      return
    }
    scheduler.Unregister(this, callbackClosing ? cb.WasVisible : hostState.ObservedVisible)
    var err = cb.Error ?? family?.CloseError
    cb.Error = nil
    if let f = family { f.CloseError = nil }
    cleanAll(ref err, clearTimers, stopPosts, stopImageCompletions, stopRetainedInvalidations)
    if let session = DiagnosticsSession { runCleanup(ref err, session.WindowClosed) }
    cleanAll(ref err, teardownNative, unregisterOwnership)
    retiredVirtualStates.Clear()
    navigationStack?.Clear()
    navigationStack = nil
    NavigationStateChanged = nil
    ClearContextValues()
    titlebarDoubleClicked.Clear()
    cleanAll(ref err, () -> MetricSubscriptions.Flush(this),
      () -> MetricSubscriptions.ClearWindow(this), motionPump.Clear)
    resolver.DiscardPending()
    pendingRebuild = 0
    paintResDirty = 0
    hostState.HotReloadPending = false
    lock cellQueueGate {
      cellTransactionActive = false
      pendingCells.Clear()
      deferredCells.Clear()
      cellBatch.Clear()
      fiberBatch.Clear()
    }
    hooks = WinSubHooks{}
    resolver.PaintResourceInvalidated = nil
    resolver.ShaderEffectInvalidated = nil
    if ownerThreadRegistered {
      WindowOwnerThread.Release()
      ownerThreadRegistered = false
    }
    popup?.CompleteDismissal()
    if let e = err { ExceptionDispatchInfo.Capture(e).Throw() }
  }

  private func consumeNativeMetrics() {
    if !pendingMetrics { return }
    pendingMetrics = false
    let s = hostState.PendingSize
    if !applyNativeResize(s.LW, s.LH, s.FbW, s.FbH) && GraphicsFailure == nil { Close() }
  }

  internal func queueNativeMetrics(logicalWidth int32, logicalHeight int32,
    nativeWidth int32, nativeHeight int32) {
    hostState.PendingSize = WinSubPendingSize(logicalWidth, logicalHeight, nativeWidth, nativeHeight)
    pendingMetrics = true
    MetricSubscriptions.ReportWindowMetrics(this,
      DisplayScale.ResolveWindowMetrics(logicalWidth, logicalHeight, nativeWidth, nativeHeight,
        host?.DisplayScale ?? 0.0F, host?.PixelDensity ?? 0.0F))
  }

  private func applyNativeResize(logicalWidth int32, logicalHeight int32,
    newFbW int32, newFbH int32) bool {
    using let _ = FrameProfileScope(FrameProfileStage.NativeResize)
    using let _ = WinSubOriginScope(LayoutCause.Environment)
    let fbValid = newFbW > 0 && newFbH > 0
    let nextScale = DisplayScale.ResolveContentScale(logicalWidth, logicalHeight,
      newFbW, newFbH, host?.DisplayScale ?? 0.0F, host?.PixelDensity ?? 0.0F)
    if nextScale != contentScale {
      contentScale = nextScale
      propagateScaleChange(false)
    }
    HandleResize(logicalWidth, logicalHeight, fbValid)
    if let target = windowTarget { if !target.Resize(newFbW, newFbH) { return false } }
    else if embeddedHost == nil { return false }
    framebufferWidth = newFbW
    framebufferHeight = newFbH
    if fbValid {
      dpi = DisplayScale.DpiScale(logicalWidth, logicalHeight, newFbW, newFbH, host?.DisplayScale ?? 0.0F)
    }
    return true
  }

  internal func hitTest(x int32, y int32) WindowHitResult {
    let full = decorated && contentUnderTitlebar && OperatingSystem.IsMacOS()
    if (decorated && !full) || IsInputBlocked { return WindowHitResult.Normal }
    guard let n = node else { return WindowHitResult.Normal }
    let (px, py, cr) = (float32(x), float32(y), sdl?.TitlebarControlsRect)
    if let c = cr && full && px >= c.X && px < c.X + c.Width && py < c.Height {
      return WindowHitResult.Normal
    }
    let (lx, ly) = (float32(float64(px) / NativeScale), float32(float64(py) / NativeScale))
    let info = input.HitInfo(n, lx, ly)
    if !decorated && resizable && state == WindowState.Normal {
      let (sc, outB) = (NativeScale, host?.OutsideResizeBorder == true)
      let (sq, cor) = (resizeBand * sc, Math.Max(2.0 * resizeBand, 16.0) * sc)
      let (w, h) = (float32(host?.LogicalWidth ?? this.width), float32(host?.LogicalHeight ?? this.height))
      let inC = outB && px >= 0 && px < w && py >= 0 && py < h
        && (px < sq || px >= w - sq) && (py < sq || py >= h - sq)
      let bits = (d float64) ->
        (px < d ? 1 : 0) | (px >= w - d ? 2 : 0) | (py < d ? 4 : 0) | (py >= h - d ? 8 : 0)
      let on = bits(!outB || inC ? sq : 0.0)
      if on != 0 {
        let near = bits(cor) & ~int32(ResizeConstraints)
        let e = on & near
        if (near & 5) == 5 && (e & 5) != 0 { return WindowHitResult.TopLeft }
        if (near & 6) == 6 && (e & 6) != 0 { return WindowHitResult.TopRight }
        if (near & 9) == 9 && (e & 9) != 0 { return WindowHitResult.BottomLeft }
        if (near & 10) == 10 && (e & 10) != 0 { return WindowHitResult.BottomRight }
        if e != 0 && !info.HasActivation && !input.ScrollbarAt(n, lx, ly) {
          return (e & 4) != 0 ? WindowHitResult.Top : ((e & 8) != 0 ? WindowHitResult.Bottom
            : ((e & 1) != 0 ? WindowHitResult.Left : WindowHitResult.Right))
        }
      }
    }
    if info.MaximizeButton { return WindowHitResult.MaximizeButton }
    if info.HasContent { return WindowHitResult.Normal }
    return info.DragsWindow || (full && py < (cr?.Height ?? 0.0))
      ? WindowHitResult.Draggable : WindowHitResult.Normal
  }

  private func renderCommandFrame(output string) {
    if env("GOO_RENDER_LIST") == "1" {
      if let scenes = Scenes {
        for name in scenes.Keys.Order(StringComparer.Ordinal) { Console.WriteLine(name) }
      } else { Console.WriteLine("default") }
      return
    }
    applyPreferences(PlatformPreferences{
      Theme: env("GOO_RENDER_THEME") == "dark" ? SystemTheme.Dark : SystemTheme.Light })
    var root = Root ?? throw InvalidOperationException("goo render requires a window Root")
    let scene = env("GOO_RENDER_SCENE") ?? ""
    if let scenes = Scenes {
      if scene != "" {
        if !scenes.TryGetValue(scene, out var factory) {
          let avail = string.Join(", ", scenes.Keys.Order(StringComparer.Ordinal))
          throw ArgumentException("Unknown scene '$scene'. Available scenes: $avail")
        }
        root = factory()
      }
    } else if scene != "" && scene != "default" {
      throw ArgumentException("Unknown scene '$scene'. Available scenes: default")
    }
    let ic = CultureInfo.InvariantCulture
    applyRequestedSize()
    var (rw, rh) = (NativeLogicalWidth, NativeLogicalHeight)
    if let size = env("GOO_RENDER_SIZE") {
      let p = size.Split('x')
      rw = Int32.Parse(p[0], ic)
      rh = Int32.Parse(p[1], ic)
    }
    let scale = Double.Parse(env("GOO_RENDER_SCALE") ?? "1", ic)
    let opts = OffscreenRenderOptions.FromPixels(checked(int32(Math.Ceiling(rw * scale))),
      checked(int32(Math.Ceiling(rh * scale))), scale, Background, 536870912L,
      env("GOO_RENDER_SETTLE") == "1")
    this.root = root
    let creation = OffscreenRenderSession.CreateResult()
    using let session = creation.Session
      ?? throw InvalidOperationException("Offscreen renderer: " + creation.Error)
    session.RenderWindow = this
    using let cts = CancellationTokenSource(TimeSpan.FromSeconds(30))
    let pending = session.RenderResultAsync(root, opts, cts.Token)
    while !pending.IsCompleted {
      session.Service()
      Thread.Sleep(1)
    }
    let res = pending.GetAwaiter().GetResult()
    let cap = res.Capture ?? throw InvalidOperationException(
      "Offscreen render: ${res.Status}" + (res.Error == nil ? "" : ": " + res.Error.Message), res.Error)
    if RendererSelection.Software { Console.WriteLine("[goo.software] skipped=${session.SkippedDraws}") }
    Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!!)
    cap.SavePng(output)
    Console.WriteLine("[goo] frame: ${opts.PixelWidth}x${opts.PixelHeight}")
  }
}

package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading

/// Hosts a Goo tree in a native window.
public partial class Window {
  /// Gets the current native desktop window on the UI thread after Open.
  /// Returns Unsupported before Open, during close, and on embedded hosts, including Android.
  /// Reading this property never blocks Goo input or changes focus.
  public prop NativeHandle NativeWindowHandle{
    get {
      requireUiThread("Window.NativeHandle")
      if !IsOpen || host?.IsClosing == true { return default(NativeWindowHandle) }
      return (host as SdlHost?)?.GetNativeWindowHandle() ?? default(NativeWindowHandle)
    }
  }

  private var schedulerLastTicks float64
  private var imageDisposeEpoch int64
  private var schedulerSimulationBank float64
  private var pendingQueueCompleted bool
  private var queueFrameMarked bool
  private var hotReloadRebuildPending bool

  internal func RebuildAllCells() {
    if nativeClosed || (!IsOpen && node == nil) { return }
    hotReloadRebuildPending = true
    let previous = LayoutOrigin.Current
    LayoutOrigin.Current = LayoutCause.Environment
    try {
      Root?.RequestHotReloadRebuild()
      if let tree = node {
        let pending = Stack[Node]()
        pending.Push(tree)
        while pending.Count != 0 {
          let current = pending.Pop()
          var cell = current.Fiber
          while let mounted = cell {
            mounted.RequestHotReloadRebuild()
            cell = mounted.directChild
          }
          if let custom = current.RetainedCustomLayout {
            custom.RetainedAlgorithmScratch = nil
            custom.Invalidate()
          }
          current.RetainedVirtualState?.InvalidateForHotReload()
          for child in current.Children { pending.Push(child) }
        }
      }
      requestReconcile()
      requestRender()
      host?.Wake()
    } finally { LayoutOrigin.Current = previous }
  }

  shared {
    private let scheduler WindowScheduler = WindowScheduler()
    internal func WakeForApplicationActivations() -> scheduler.WakeForApplicationActivation()
    internal func RegisterLiveWindow(window Window) -> scheduler.Register(window)
    internal func UnregisterLiveWindow(window Window) ->
      scheduler.Unregister(window, window.callbackClosing ? window.callbackWasVisible : window.observedVisible)
    internal func RunLiveWindowScheduler(session SessionLock? = nil) -> scheduler.Run(session)
    internal func ServiceNativeTracking() -> scheduler.ServiceNativeTracking()
    internal func ServiceLiveResize() -> scheduler.ServiceLiveResize()
    internal prop IsSchedulerRunning bool { get -> scheduler.IsRunning }
    internal func RequestHotReload() -> scheduler.RequestHotReload()
    internal func DrainLiveWindowsForTest() -> scheduler.DrainClosingForTest()
  }

  internal func WakeForApplicationActivation() { host?.Wake() }

  internal prop GraphicsFailure VulkanTerminalFailure? { get -> (windowTarget as VulkanWindowTarget?)?.TerminalFailure }
  internal prop HasDesktopGraphicsHost bool { get -> host is SdlHost }

  internal func SwitchToSoftwareRenderer() string? {
    guard let native = host as SdlHost?, let old = windowTarget as VulkanWindowTarget? else {
      return "The window has no supported desktop rendering host"
    }
    if let reason = native.SoftwareHandoffUnavailableReason() { return reason }
    native.RefreshMetricsIfChanged()
    let width = native.FramebufferWidth
    let height = native.FramebufferHeight
    var software SoftwareWindowTarget
    try {
      if let reason = old.ReleasePresentationForSoftware() { return reason }
      native.UnloadVulkanLibrary()
      software = SoftwareWindowTarget(native)
      if !software.Resize(width, height) {
        software.Dispose()
        return "Framebuffer dimensions are not supported by the software renderer"
      }
    } catch (error Exception) when (isGraphicsStartupFailure(error)) { return error.Message }
    detachPresentationNotifications(old)
    native.CanMinimize = nil
    windowTarget = software
    profiler.Sink = software.ProfileSink
    attachPresentationNotifications(software)
    software.SetVSync(VSync)
    software.SetHidden(native.IsPresentationUnavailable)
    applyNativeResize(native.LogicalWidth, native.LogicalHeight, width, height)
    pendingMetrics = false
    pendingQueueCompleted = false
    queueFrameMarked = false
    memoryPressureWaiting = false
    requestRender()
    native.Wake()
    return nil
  }

  internal func CloseAfterGraphicsFailure() {
    Interlocked.Exchange(&closeRequested, 2)
    host?.Wake()
    popup?.Dismiss(PopupDismissReason.PlatformDismissed)
  }

  internal func requireUiThread(operation string) {
    if uiThreadBound && Environment.CurrentManagedThreadId != ownerThreadId {
      throw InvalidOperationException("$operation ran on thread ${Environment.CurrentManagedThreadId} instead of window owner thread $ownerThreadId: use Window.Post to change Cell state and call Rebuild on the UI thread (Goo best practices rule 7).")
    }
  }

  private func requireOpenThread(operation string) -> SdlRuntime.RequireMainThread(operation)

  private func pushSize() {
    if LayerShell != nil || LockSurface != nil { return }
    if let native = host {
      constrainSize()
      native.SetSize(width, height)
    }
  }

  private func pushPosition() { host?.SetPosition(x, y) }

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
    if callbackClosing {
      throw InvalidOperationException("A closed Window cannot be reopened. Create a new Window.")
    }
    if IsOpen {
      attachDiagnosticsIfEnabled()
      return this
    }
    requireOpenThread("Window.Open")
    validateOwnership()
    ownerThreadId = WindowOwnerThread.Acquire()
    ownerThreadRegistered = true
    uiThreadBound = true
    var initializingGraphics = false
    var ownsStartupReport = false
    try {
      let captureStartup = VulkanDiagnostics.Enabled
      let originTicks = if captureStartup { uint64(Stopwatch.GetTimestamp()) } else { 0uL }
      if originTicks != 0uL { VulkanDiagnostics.BindOpenOrigin(originTicks) }
      prepare()
      constrainSize()
      if VulkanDiagnostics.StartupReportEnabled { ownsStartupReport = VulkanStartupReport.Begin() }
      let preference = RendererSelection.Resolve()
      let still = LayerShell?.StillImage == true
      if still && Root != nil { throw InvalidOperationException("A still-image layer window does not have a root cell") }
      let initialContentScale = contentScale
      var sdlStart uint64
      var sdlEnd uint64
      var target WindowRenderTarget?
      while true {
        try {
          sdlStart = if captureStartup { uint64(Stopwatch.GetTimestamp()) } else { 0uL }
          initializingGraphics = false
          let native = createNativeHost()
          sdlEnd = if captureStartup { uint64(Stopwatch.GetTimestamp()) } else { 0uL }
          host = native
          initializingGraphics = false
          configureOpeningHost(native)
          initializingGraphics = true
          if RendererSelection.Software {
            let software = SoftwareWindowTarget(native)
            target = software
            if ownsStartupReport { VulkanStartupReport.Current?.Device(software.RenderingDevice.Name) }
            native.DeferFirstShow()
            if still { prepareStillImageFallback(native) }
          } else if !still || !native.SetStillImage(layerImage, RenderBackground, this) {
            target = VulkanWindowTarget(native)
            if still { prepareStillImageFallback(native) }
          }
          break
        } catch (error Exception) when ((error is GraphicsUnavailableException
          || initializingGraphics && isGraphicsStartupFailure(error))
          && preference == RendererPreference.Automatic && !RendererSelection.Software
          && !VulkanDrivers.ExplicitlyConfigured && !VulkanSharedRuntime.HasPublishedRuntime) {
          if !SdlHost.SupportsBuiltinSoftwarePresentation() { rethrow }
          VulkanStartupReport.Current?.Fallback(error)
          host?.Dispose()
          host = nil
          contentScale = initialContentScale
          RendererSelection.SelectSoftware(error.Message)
        }
      }
      let native = (host as SdlHost?)!!
      if ownsStartupReport { VulkanStartupReport.Current?.StopCapture() }
      initializingGraphics = false
      windowTarget = target
      if let vulkan = target as VulkanWindowTarget? {
        native.BindMinimizeGuard(vulkan.CanMinimizeNativeWindow)
        if captureStartup { vulkan.RecordSdlWindowCreate(sdlStart, sdlEnd) }
      }
      native.SetBackdrop(backdrop == WindowBackdrop.Blur, windowsBackdrop, macOSBackdrop, waylandBackdrop)
      configureHost(native)
      profiler.Sink = target?.ProfileSink
      initializingGraphics = true
      if !applyNativeResize(native.LogicalWidth, native.LogicalHeight, native.FramebufferWidth, native.FramebufferHeight) {
        throw GraphicsUnavailableException("Window initialization could not create a render target")
      }
      initializingGraphics = false
      if ownsStartupReport { VulkanStartupReport.Finish() }
      ownsStartupReport = false
      x = native.X
      y = native.Y
      input.SetUiScale(float32(NativeScale))
      native.TransferPost = Post
      native.NativeDragPost = postNativeDragStart
      input.Attach(native)
      IsOpen = true
      Application.HasOpenedWindow = true
      if let renderer = target { attachPresentationNotifications(renderer) }
      family?.NativeDrop?.Bind(native)
      if accessibility == nil && embeddedHost == nil && NativeAccessibilityAdapter.IsAvailable {
        let adapter = NativeAccessibilityAdapter()
        adapter.SetOwner(this)
        let manager = AccessibilityManager(this)
        manager.SetAdapter(adapter)
        accessibility = manager
      }
      if let adapter = accessibility?.Adapter as NativeAccessibilityAdapter? { adapter.Bind(native) }
      registerOwnership()
      applyPreferences(native.Preferences)
      measureInitialContent()
      if initiallyVisible {
        let shown = Show()
        if shown != WindowOperationResult.Accepted {
          throw InvalidOperationException("Native window show failed: " + shown.ToString())
        }
      }
      schedulerLastTicks = float64(Stopwatch.GetTimestamp())
      schedulerSimulationBank = 0.0
      Window.RegisterLiveWindow(this)
      attachDiagnosticsIfEnabled()
      return this
    } catch (e Exception) {
      if ownsStartupReport { VulkanStartupReport.Finish(e) }
      try { Close() } catch (_ Exception) { }
      if VulkanDiagnostics.StartupReportEnabled && e is GraphicsUnavailableException {
        throw GraphicsUnavailableException(VulkanStartupReport.FailureMessage(e.Message), e)
      }
      if initializingGraphics && isGraphicsStartupFailure(e) && e is not GraphicsUnavailableException {
        throw GraphicsUnavailableException(
          if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.FailureMessage(e.Message) } else { e.Message }, e)
      }
      rethrow
    }
  }

  private func attachDiagnosticsIfEnabled() {
    if Environment.GetEnvironmentVariable("GOO_DEVTOOLS") == "1" {
      AttachDiagnostics(Environment.GetEnvironmentVariable("GOO_DEVTOOLS_INPUT") == "1")
    }
  }

  private func isGraphicsStartupFailure(error Exception) bool ->
    error is GraphicsUnavailableException || error is InvalidOperationException
      || error is PlatformNotSupportedException || error is System.Runtime.InteropServices.ExternalException
      || error is DllNotFoundException || error is EntryPointNotFoundException

  private func configureOpeningHost(native SdlHost) {
    contentScale = DisplayScale.ResolveContentScale(native.LogicalWidth, native.LogicalHeight,
      native.FramebufferWidth, native.FramebufferHeight, native.DisplayScale, native.PixelDensity)
    if minWidth != 0 || minHeight != 0 { applyMinimumSize(minWidth, minHeight) }
    if maxWidth != 0 || maxHeight != 0 { native.SetMaximumSize(scaledSize(maxWidth), scaledSize(maxHeight)) }
    if icon != nil || (icons != nil && icons!!.Count != 0) { native.SetIcons(icon, icons) }
    if !focusable { native.SetFocusable(false) }
    if topmost && (native.Capabilities & WindowCapabilities.Topmost) != WindowCapabilities.None { native.SetTopmost(true) }
    SyncTitlebarHook()
    configureOwnership(native)
    native.SetFrameTheme(frameTheme)
    native.SetContentUnderTitlebar(contentUnderTitlebar)
    native.TitlebarControlsChanged += RebuildAllCells
  }

  internal func ExposeSoftwareWindowForTest() { (host as SdlHost?)?.QueuePresentationExpose() }

  internal prop SoftwareFrameDamageForTest DamageResult {
    get -> (windowTarget as SoftwareWindowTarget?)?.LastFrameDamageResult ?? DamageResult.Unchanged
  }

  internal func ObserveSoftwarePresentationForTest(observer Action[DamageResult, int32, int32]) Action {
    let target = (windowTarget as SoftwareWindowTarget?) ?? throw InvalidOperationException("Software target required")
    let callback Action[int64] = _ -> observer(target.LastFrameDamageResult, framebufferWidth, framebufferHeight)
    target.PresentationAccepted += callback
    return () -> { target.PresentationAccepted -= callback }
  }

  private func configureHost(native WindowHost) {
    if let sdl = native as SdlHost? { sdl.CallbackContext = CallbackContext() }
    native.PreferencesChanged += applyPreferences
    native.PointerPressed += (_, _, _, _, _, _, _, _) -> DismissChildMenus(PopupDismissReason.OutsideInteraction)
    native.KeyPressed += (key, _) -> { if key == Key.Escape { popup?.Dismiss(PopupDismissReason.Escape) } }
    native.VisibilityChanged += observeVisibility
    observedOcclusion = WindowOcclusion.Unknown
    native.OcclusionChanged += observeOcclusion
    native.MetricsChanged += queueNativeMetrics
    native.DisplayChanged += () -> {
      let previous = LayoutOrigin.Current
      LayoutOrigin.Current = LayoutCause.Environment
      if !OperatingSystem.IsBrowser() && LayerShell?.StillImage == true { requestRender() }
      try { notifications.RaiseDisplayChanged() }
      finally { LayoutOrigin.Current = previous }
    }
    native.StateChanged += (value WindowState) -> {
      let previous = LayoutOrigin.Current
      LayoutOrigin.Current = LayoutCause.Environment
      try {
        state = value
        trackedState?.Sync(value)
        observeVisibility()
        if nativeFocused && IsVisible && !IsFocused { handleFocusChanged(true) }
        requestRender()
        notifications.RaiseStateChanged(State)
      } finally { LayoutOrigin.Current = previous }
    }
    native.Moved += (px int32, py int32) -> {
      x = px
      y = py
    }
    native.FocusChanged += (hasFocus bool) -> {
      nativeFocused = hasFocus
      handleFocusChanged(hasFocus)
    }
    native.Exposed += () -> requestPresent()
    native.CloseRequested += reason -> {
      if popup != nil { popup?.Dismiss(PopupDismissReason.PlatformDismissed) }
      if reason == WindowCloseReason.Terminating { Interlocked.Exchange(&closeRequested, 2) }
      else { Interlocked.CompareExchange(&closeRequested, 1, 0) }
    }
  }

  private func attachPresentationNotifications(target WindowRenderTarget) {
    let callback Action[int64] = (ticks int64) -> {
      if !IsOpen { return }
      acceptedFrameIndex++
      if acceptedFrameIndex == 1 { (host as SdlHost?)?.NotifyFirstPresent() }
      let receipt = WindowPresentationAccepted{ FrameIndex: acceptedFrameIndex, AcceptedTicks: ticks }
      completePresentationWaiters(receipt)
      if !notifications.HasPresentationAcceptedCallbacks { return }
      Post(() -> { if IsOpen { notifications.RaisePresentationAccepted(receipt) } })
    }
    presentationAcceptedHook = callback
    target.PresentationAccepted += callback
  }

  private func detachPresentationNotifications(target WindowRenderTarget) {
    if let callback = presentationAcceptedHook {
      target.PresentationAccepted -= callback
      presentationAcceptedHook = nil
    }
  }

  internal func handleFocusChanged(hasFocus bool) {
    let focused = hasFocus && focusable && !nativeHidePending
      && (host is EmbeddedWindowBridge || host?.IsVisible == true)
    let changed = IsFocused != focused
    IsFocused = focused
    if focused {
      input.FocusGained()
      let previousPopupFocus = pendingPopupFocus?.Target as Node?
      pendingPopupFocus = nil
      if let previous = previousPopupFocus && !previous.Retired && PopupOwnerOpen && !IsInputBlocked {
        FocusElement(previous)
      }
    } else {
      input.FocusLost(node, resolver)
      markDirtyAndRender()
    }
    RefreshPlatformInput()
    if changed {
      if let adapter = accessibility?.Adapter as NativeAccessibilityAdapter? { adapter.FocusChanged(focused) }
      notifications.RaiseFocusChanged(focused)
    }
  }

  /// Queues an idempotent close request. This is safe from any thread.
  public func RequestClose() {
    if Interlocked.CompareExchange(&closeRequested, 1, 0) == 0 { host?.Wake() }
  }

  internal func drainCloseRequest() bool {
    let state = Interlocked.CompareExchange(&closeRequested, 0, 1)
    if state == 2 { return true }
    if state != 1 { return false }
    if let handler = OnClosing && !handler() { return false }
    Interlocked.Exchange(&closeRequested, 2)
    return true
  }

  /// Processes one frame with the specified elapsed time.
  /// @param dt elapsed seconds since the previous frame
  public func Pump(dt float64) {
    requireUiThread("Window.Pump")
    schedulerSimulationBank = 0.0
    if let externalHost = embeddedHost {
      PumpEmbedded(dt, externalHost.IsSuspended)
      return
    }
    pumpCore(dt, true, true, dt, float64(Stopwatch.GetTimestamp()))
    schedulerLastTicks = float64(Stopwatch.GetTimestamp())
    scheduler.DispatchGraphicsFailure(this)
    scheduler.DrainNativeStarts()
  }

  private func postNativeDragStart(action Action) bool {
    if !IsOpen || host?.IsClosing == true { return false }
    scheduler.QueueNativeStart(action)
    host?.Wake()
    return true
  }

  internal func PumpScheduled(dt float64) {
    requireUiThread("Window scheduled pump")
    schedulerSimulationBank = 0.0
    pumpCore(dt, false, true, dt, float64(Stopwatch.GetTimestamp()))
    schedulerLastTicks = float64(Stopwatch.GetTimestamp())
    scheduler.DispatchGraphicsFailure(this)
  }

  internal func SchedulerPump(nowTicks float64, frameAllowed bool) {
    requireUiThread("Window scheduled pump")
    var dt float64
    if schedulerLastTicks > 0.0 {
      dt = Math.Max(0.0, (nowTicks - schedulerLastTicks) / float64(Stopwatch.Frequency))
    }
    schedulerLastTicks = nowTicks
    var simulationDt float64
    if frameAllowed {
      simulationDt = schedulerSimulationBank + dt
      schedulerSimulationBank = 0.0
    } else {
      schedulerSimulationBank = schedulerSimulationBank + dt
    }
    pumpCore(dt, false, frameAllowed, simulationDt, nowTicks)
  }

  private func pumpCore(dt float64, waitForEvents bool, frameAllowed bool,
    simulationDt float64, pumpTicks float64) {
    if !motionFinite(dt) || dt < 0.0 { throw ArgumentOutOfRangeException("dt") }
    if !motionFinite(simulationDt) || simulationDt < 0.0 { throw ArgumentOutOfRangeException("simulationDt") }
    guard let native = host else { return }
    using let callbackScope = CallbackScope(CallbackContext())
    let queueCompletedAtEntry = pendingQueueCompleted || windowTarget?.PollQueueCompletion() == true
    pendingQueueCompleted = false
    if callbackClosing || native.IsClosing {
      if scheduler.InLiveResize {
        native.Wake()
        return
      }
      if waitForEvents { native.PollEvents() }
      Close()
      if IsOpen && waitForEvents { native.WaitEvents(1) }
      return
    }
    if !IsOpen { return }
    let imageEpoch = ImageSource.DisposeEpoch
    if imageEpoch != imageDisposeEpoch {
      imageDisposeEpoch = imageEpoch
      requestRender()
    }
    let profiling = profiler.Active
    if profiling { profiler.BeginPump() }
    let frameProfile = profiling ? profiler.Start() : FrameProfilePoint{}
    let eventsProfile = profiling ? profiler.Start() : FrameProfilePoint{}
    let previousProfiler = FrameProfiler.Current
    let previousWindow = Window.EnterCurrent(this)
    FrameProfiler.Current = profiling ? profiler : nil
    try {
      if waitForEvents {
        let retryWait = if softwarePresentationRetryPending() {
          native.FrameWaitMilliseconds(float64(Stopwatch.GetTimestamp()), 16)
        } else { 0 }
        if retryWait != 0 {
          native.WaitEvents(retryWait)
        } else if hasDemand() {
          native.PollEvents()
        } else if let recorder = FrameRecorder.Current {
          let waitStart = Stopwatch.GetTimestamp()
          native.WaitEvents(idleWaitMs(float64(waitStart)))
          if Object.ReferenceEquals(FrameRecorder.Current, recorder) {
            recorder.Duration(VulkanDiagnosticEventIds.EventWait, VulkanDiagnosticCategories.Timing,
              profiler.Context, waitStart, Stopwatch.GetTimestamp(), source: "idle.wait")
          }
        } else {
          native.WaitEvents(idleWaitMs(float64(Stopwatch.GetTimestamp())))
        }
      }
      checkPopupDismissal()
      if profiling { profiler.BeginFrameTrace() }
      Application.DrainActivations()
      let repeatStartTicks = Stopwatch.GetTimestamp()
      nativeModal?.DrainCompletion()
      if scheduler.InLiveResize {
        if SchedulerClosingOrRequested() {
          native.Wake()
          if profiling {
            profiler.Record(FrameProfileStage.Events, eventsProfile)
            profiler.EndFrame(frameProfile, false)
          }
          return
        }
      } else {
        if IsOpen && !native.IsClosing && drainCloseRequest() { native.BeginClose() }
        if native.IsClosing || !IsOpen {
          try { if IsOpen { Close() } }
          finally {
            if profiling {
              profiler.Record(FrameProfileStage.Events, eventsProfile)
              profiler.EndFrame(frameProfile, false)
            }
          }
          return
        }
      }
      if GraphicsFailure != nil { return }
      if nativeHidePending && windowTarget?.QueueWorkPending != true { hideNative(native) }
      (native as SdlHost?)?.ApplyPendingMinimize()
      if pendingLayerGeometry != nil && windowTarget?.QueueWorkPending != true {
        let geometry = pendingLayerGeometry!!
        pendingLayerGeometry = nil
        (native as SdlHost?)!!.SetLayerGeometry(geometry, pendingLayerGeometryHold)
      }
      consumeNativeMetrics()
      if !IsOpen || GraphicsFailure != nil {
        if profiling {
          profiler.Record(FrameProfileStage.Events, eventsProfile)
          profiler.EndFrame(frameProfile, false)
        }
        return
      }
      native.ClearPendingEvents()
      if profiling { profiler.Record(FrameProfileStage.Events, eventsProfile) }

      drainPostedActions()
      drainTimers(float64(Stopwatch.GetTimestamp()))
      if nextOffscreenDeadlineSeconds() <= 0.0 { serviceOffscreenSessions() }
      if !IsOpen {
        if profiling { profiler.EndFrame(frameProfile, false) }
        return
      }

      if !OperatingSystem.IsBrowser() && LayerShell?.StillImage == true {
        if let sdl = native as SdlHost? && sdl.PresentsStillImage
          && (renderDirty || sdl.StillImagePreparationReady)
          && !sdl.SetStillImage(layerImage, RenderBackground, this) {
          prepareStillImageFallback(sdl)
          let target WindowRenderTarget = RendererSelection.Software ? SoftwareWindowTarget(sdl) : VulkanWindowTarget(sdl)
          windowTarget = target
          profiler.Sink = target.ProfileSink
          attachPresentationNotifications(target)
          if !target.Resize(framebufferWidth, framebufferHeight) {
            Close()
            if profiling { profiler.EndFrame(frameProfile, false) }
            return
          }
        }
        layerImageFallback?.SetImage(layerImage)
      }

      let inputProfile = profiling ? profiler.Start() : FrameProfilePoint{}
      var inputChanged = false
      if IsInputBlocked { input.Reset(node, resolver) }
      else { inputChanged = input.Drain(node, resolver, timeS, notifications.KeyPressedCallbacks, repeatStartTicks) }
      if profiling { profiler.Record(FrameProfileStage.Input, inputProfile) }
      if inputChanged {
        accessibility?.MarkDirty()
        resolver.VisualDirty = true
      }
      if input.ConsumeScrollRectsDirty() {
        pendingReconcileEffects = combineEffects(pendingReconcileEffects,
          ReconcileEffects.Paint | ReconcileEffects.ScrollPlacement | ReconcileEffects.Accessibility)
      }
      // dt can carry a stale idle wait (up to 250 ms) plus poll/wait time.
      // Clamp only the simulation step while preserving real wall time in timeS.
      let allowFrame = frameAllowed && (IsVisible || firstShowPending())
        && (!softwarePresentationRetryPending() || native.IsFrameDue(float64(Stopwatch.GetTimestamp())))
      let stepDt = allowFrame ? Math.Min(simulationDt, 1.0 / 30.0) : 0.0
      let treeProfile = profiling ? profiler.Start() : FrameProfilePoint{}
      if !themeOverlayCapturePending() {
        UpdateTree(dt, stepDt, windowTarget == nil || (allowFrame && !windowTarget!!.QueueWorkPending))
      }
      if !IsOpen {
        if profiling { profiler.EndFrame(frameProfile, false) }
        return
      }
      RefreshPlatformInput()
      if profiling { profiler.Record(FrameProfileStage.Tree, treeProfile) }
      let contentCursor = input.CurrentCursor()
      let pointerHit = if let p = nativePointer { hitTest(int32(p.X), int32(p.Y)) } else { WindowHitResult.Normal }
      native.SetCursor(switch pointerHit {
        case WindowHitResult.TopLeft: Cursor.ResizeNorthwest
        case WindowHitResult.Top: Cursor.ResizeNorth
        case WindowHitResult.TopRight: Cursor.ResizeNortheast
        case WindowHitResult.Right: Cursor.ResizeEast
        case WindowHitResult.BottomRight: Cursor.ResizeSoutheast
        case WindowHitResult.Bottom: Cursor.ResizeSouth
        case WindowHitResult.BottomLeft: Cursor.ResizeSouthwest
        case WindowHitResult.Left: Cursor.ResizeWest
        case _: contentCursor
      })
      let queueCompleted = queueCompletedAtEntry || windowTarget?.PollQueueCompletion() == true
      if GraphicsFailure != nil {
        if profiling { profiler.EndFrame(frameProfile, false) }
        return
      }
      var rendered = false
      if queueCompleted {
        rendered = true
        if !queueFrameMarked { native.MarkFrame(float64(Stopwatch.GetTimestamp())) }
        queueFrameMarked = false
      }
      let captureDemand = SchedulerHasPendingPublicCapture()
      if advanceCapture() {
        if captureOwner == WindowCaptureOwner.ThemeTransition {
          completePendingThemeOverlayCapture()
        } else if !completePendingCaptureAsync() {
          notifications.RaiseCaptureCompleted()
        }
        if !IsOpen {
          if profiling { profiler.EndFrame(frameProfile, rendered) }
          return
        }
      }
      if GraphicsFailure != nil {
        if profiling { profiler.EndFrame(frameProfile, rendered) }
        return
      }
      if !OperatingSystem.IsBrowser() && LayerShell?.StillImage == true {
        if let sdl = native as SdlHost? && sdl.PresentsStillImage {
          let presented = sdl.PresentStillImage()
          if presented { native.MarkFrame(float64(Stopwatch.GetTimestamp())) }
          markFrameRendered()
          if profiling { profiler.EndFrame(frameProfile, presented) }
          return
        }
      }
      let frameNeeded = !stillImageFallbackPreparing() && !themeOverlayCapturePending() && needsRenderFrame(resolver.VisualDirty)
      if allowFrame && frameNeeded && windowTarget != nil && windowTarget?.QueueWorkPending != true {
        FlushDeferredVirtualization()
        if !IsOpen || pendingLayerGeometry != nil || (native as SdlHost?)?.LayerResizePending == true {
          if profiling { profiler.EndFrame(frameProfile, rendered, IsOpen) }
          return
        }
        let renderProfile = profiling ? profiler.Start() : FrameProfilePoint{}
        let currentProfile = profiling ? profiler.Start() : FrameProfilePoint{}
        windowTarget?.SetFrameDemand(presentRequired, forceRenderSubmission)
        windowTarget?.BeginFrame()
        if GraphicsFailure != nil {
          if profiling { profiler.EndFrame(frameProfile, false) }
          return
        }
        if profiling { profiler.Record(FrameProfileStage.TargetBegin, currentProfile) }
        renderFrame()
        let swapProfile = profiling ? profiler.Start() : FrameProfilePoint{}
        windowTarget?.Present()
        if profiling {
          profiler.Record(FrameProfileStage.Present, swapProfile)
          profiler.Record(FrameProfileStage.Render, renderProfile)
        }
        let submitted = windowTarget?.LastFrameSubmitted == true
        let queued = windowTarget?.QueueWorkPending == true
        let damageResult = windowTarget?.LastFrameDamageResult ?? DamageResult.Rendered
        memoryPressureWaiting = !submitted && !queued && windowTarget?.MemoryPressureWaiting == true
        if memoryPressureWaiting { resolver.VisualDirty = false }
        if submitted || queued || damageResult == DamageResult.Unchanged {
          markFrameRendered()
          if submitted { rendered = true }
          queueFrameMarked = queued && !submitted
          native.MarkFrame(pumpTicks)
        } else {
          queueFrameMarked = false
          let now = float64(Stopwatch.GetTimestamp())
          if !memoryPressureWaiting && (windowTarget as VulkanWindowTarget?)?.FrameFailureRetryable == true {
            native.RetryFrame(now)
          } else {
            native.DeferFrame(now)
          }
        }
      } else if allowFrame && !frameNeeded || captureDemand {
        native.MarkFrame(float64(Stopwatch.GetTimestamp()))
      }
      if profiling {
        profiler.EndFrame(frameProfile, rendered, windowTarget?.QueueWorkPending == true || (!allowFrame && frameNeeded))
      }
    } catch (_ Exception) {
      if profiling { profiler.Record(FrameProfileStage.Frame, frameProfile, -1) }
      rethrow
    } finally {
      FrameProfiler.Current = previousProfiler
      Window.ExitCurrent(previousWindow)
    }
  }

  private func hasDemand() bool -> motionPump.Active || resolver.Animating.Count > 0
    || !memoryPressureWaiting && (renderDirty || windowTarget?.NeedsRender == true) && !stillImageFallbackPreparing()
    || pendingRebuild != 0
    || pendingImageCompletion != 0 || pendingRetainedInvalidation != 0 || hasScrollDemand()
    || accessibility?.HasDemand == true || hasPostedActions() || MetricSubscriptions.HasDemand(this)
    || windowTarget?.QueueWorkPending == true
    || (captureOwner == WindowCaptureOwner.Public || captureOwner == WindowCaptureOwner.ThemeTransition)
      && captureStatus == WindowReadbackPollStatus.NotReady
    || LayerShell?.StillImage == true && (host as SdlHost?)?.StillImagePending == true
    || Interlocked.CompareExchange(&closeRequested, 0, 0) != 0
    || host?.IsClosing == true || nativeHidePending
    || scheduler.HasPendingStartup()

  internal func SchedulerStartupPending() bool ->
    if windowTarget is SoftwareWindowTarget { firstShowPending() }
    else {
      (windowTarget as VulkanWindowTarget?)?.StartupPending == true
        && (IsVisible || firstShowPending() || windowTarget?.QueueWorkPending == true)
    }

  private func softwarePresentationRetryPending() bool ->
    (windowTarget as SoftwareWindowTarget?)?.PresentationRetryPending == true

  private func firstShowPending() bool -> (host as SdlHost?)?.FirstShowPending == true
  private func stillImageFallbackPreparing() bool -> layerImageFallback?.Preparing(layerImage, node) == true

  internal func NotifyStillImageReady() {
    Post(() -> requestRender())
    if !OperatingSystem.IsBrowser() { SdlRuntime.Wake() }
  }

  internal func SchedulerClosing() bool -> callbackClosing || host?.IsClosing == true
    || Interlocked.CompareExchange(&closeRequested, 0, 0) == 2

  internal func SchedulerClosingOrRequested() bool -> callbackClosing || host?.IsClosing == true
    || Interlocked.CompareExchange(&closeRequested, 0, 0) != 0

  internal func SchedulerHasImmediateService() bool -> callbackClosing || host?.HasPendingEvents == true || hasPostedActions()
    || layerImageFallback != nil && pendingImageCompletion != 0
    || Interlocked.CompareExchange(&closeRequested, 0, 0) != 0
    || host?.IsClosing == true
    || Application.HasPendingActivation
    || nativeModal?.HasCompletion == true
    || LayerShell?.StillImage == true && (host as SdlHost?)?.StillImagePreparationReady == true
    || nativeHidePending && windowTarget?.QueueWorkPending != true
    || (host as SdlHost?)?.MinimizeReady == true
    || pendingLayerGeometry != nil && windowTarget?.QueueWorkPending != true

  internal func SchedulerHasPendingQueueWork() bool -> windowTarget?.QueueWorkPending == true
    || windowTarget?.RetirementWorkPending == true

  internal func SchedulerHasPendingMetrics() bool -> pendingMetrics

  internal func SchedulerNeedsForcedFrame() bool ->
    (pendingMetrics || renderDirty || windowTarget?.NeedsRender == true)
    && windowTarget?.QueueWorkPending != true

  internal func PollSchedulerQueueCompletion() {
    if windowTarget?.PollQueueCompletion() == true { pendingQueueCompleted = true }
  }

  internal func DrainLiveResizeQueue(timeoutMs int32, waitForGpu bool = false) {
    if let vulkan = windowTarget as VulkanWindowTarget? {
      let _ = vulkan.CompletePendingQueueWork(timeoutMs, waitForGpu)
    }
  }

  internal func SchedulerFrameDue(nowTicks float64) bool {
    guard let native = host else { return false }
    if (!IsVisible && !firstShowPending()) || !hasDemand() || windowTarget?.QueueWorkPending == true { return false }
    if softwarePresentationRetryPending() && !native.IsFrameDue(nowTicks) { return false }
    if firstShowPending() { return true }
    if !native.SchedulerPacingAvailable { return false }
    return (FramePacing == WindowFramePacing.Uncapped || native.IsFrameDue(nowTicks)) && !frameSlotPending()
  }

  // Returns true while the due frame's GPU slot is busy and a completion wake is armed.
  private func frameSlotPending() bool -> (windowTarget as VulkanWindowTarget?)?.FrameSlotPending() == true

  internal func SchedulerWaitMs(nowTicks float64) int32 {
    if VulkanDeviceRecoveryCoordinator.PendingFailure != nil || GraphicsFailure != nil { return 0 }
    if callbackClosing {
      if hasContinuations() { return 0 }
      if Interlocked.CompareExchange(&callbackOperations, 0, 0) == 0 {
        return windowTarget?.QueueWorkPending == true ? idleWaitMs(nowTicks) : 1
      }
      return Math.Max(1, int32(Math.Ceiling(Math.Min(250.0,
        Math.Max(0.0, callbackDeadline - nowTicks) * 1000.0 / float64(Stopwatch.Frequency)))))
    }
    if SchedulerHasImmediateService() { return 0 }
    if windowTarget?.RetirementWorkPending == true { return 1 }
    let idle = idleWaitMs(nowTicks)
    if SchedulerTimedServiceDue(nowTicks) { return 0 }
    if windowTarget?.QueueWorkPending == true || !(IsVisible && hasDemand()) { return idle }
    guard let native = host else { return idle }
    if !native.SchedulerPacingAvailable { return idle }
    if FramePacing == WindowFramePacing.Uncapped && !softwarePresentationRetryPending() { return frameSlotPending() ? idle : 0 }
    let pacingWait = native.FrameWaitMilliseconds(nowTicks, idle)
    if pacingWait == 0 && frameSlotPending() { return idle }
    return pacingWait < idle ? pacingWait : idle
  }

  internal func SchedulerTimedServiceDue(nowTicks float64) bool ->
    SchedulerHasPendingPublicCapture() && host?.IsFrameDue(nowTicks) == true
      || Math.Min(nextOffscreenDeadlineSeconds(), Math.Min(nextTimerDeadlineSeconds(),
        Math.Min(nextInputDeadlineSeconds(), nextScrollDeadlineSeconds()))) <= 0.0

  private func nextInputDeadlineSeconds() float64 {
    let elapsed = schedulerLastTicks > 0.0
      ? Math.Max(0.0, (float64(Stopwatch.GetTimestamp()) - schedulerLastTicks) / float64(Stopwatch.Frequency)) : 0.0
    return input.NextTickDeadlineSeconds(elapsed)
  }

  internal func RefreshSchedulerMetrics() { host?.RefreshMetricsIfChanged() }

  private func idleWaitMs(nowTicks float64) int32 {
    let deadline = Math.Min(0.25, Math.Min(nextOffscreenDeadlineSeconds(), Math.Min(nextTimerDeadlineSeconds(),
      Math.Min(nextInputDeadlineSeconds(), nextScrollDeadlineSeconds()))))
    let ms = Math.Max(1, int32(Math.Ceiling(deadline * 1000.0)))
    if SchedulerHasPendingPublicCapture() {
      if !capturePending { return 1 }
      return host?.FrameWaitMilliseconds(nowTicks, ms) ?? ms
    }
    return ms
  }

  private func nextScrollDeadlineSeconds() float64 {
    if !IsVisible { return Double.PositiveInfinity }
    guard let n = node else { return Double.PositiveInfinity }
    var deadline = Double.PositiveInfinity
    for scroller in layout.ScrollNodes(n) {
      let candidate = ScrollState.DeadlineSeconds(scroller)
      if candidate < deadline { deadline = candidate }
    }
    return deadline
  }

  private func hasScrollDemand() bool {
    guard let n = node else { return false }
    for scroller in layout.ScrollNodes(n) {
      if ScrollState.HasDemand(scroller) { return true }
    }
    return false
  }

  internal func RunApplication() {
    let output = Environment.GetEnvironmentVariable("GOO_RENDER_OUT")
    if output != nil || Environment.GetEnvironmentVariable("GOO_RENDER_LIST") == "1" {
      RenderCommandFrame(output ?? "")
      return
    }
    if embeddedHost != nil { throw InvalidOperationException("Embedded windows use the host frame loop") }
    requireOpenThread("Application.Run")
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
    let deadline = float64(Stopwatch.GetTimestamp()) + (CloseDrainMs / 1000.0 + 1.0) * float64(Stopwatch.Frequency)
    while IsOpen && float64(Stopwatch.GetTimestamp()) < deadline {
      Close()
      if IsOpen { host?.WaitEvents(windowTarget?.QueueWorkPending == true ? 250 : 1) }
    }
  }

  private func captureCleanupError(firstError Exception?, action Action) Exception? {
    try { action() } catch (error Exception) { return firstError ?? error }
    return firstError
  }

  internal func teardownNative() {
    requireUiThread("Window teardown")
    var firstError Exception?
    if let adapter = accessibility?.Adapter as NativeAccessibilityAdapter? {
      try { adapter.Unbind() } catch (e Exception) { firstError ??= e }
    }
    if let drop = family?.NativeDrop {
      try { drop.Unbind() } catch (e Exception) { firstError ??= e }
    }
    try { input.Reset(node, resolver) } catch (e Exception) { firstError ??= e }
    try { input.Dispose() } catch (e Exception) { firstError ??= e }
    try { RefreshPlatformInput() } catch (e Exception) { firstError ??= e }

    let target = windowTarget
    let native = host
    profiler.Sink = nil
    windowTarget = nil
    host = nil
    layerImageFallback?.ReleaseImage()
    layerImageFallback = nil
    pendingLayerGeometry = nil
    embeddedHost = nil
    nativeHidePending = false
    schedulerLastTicks = 0.0
    schedulerSimulationBank = 0.0
    acceptedFrameIndex = 0uL
    captureOwner = WindowCaptureOwner.None
    capturePending = false
    captureStatus = WindowReadbackPollStatus.NotReady
    reusableCapture = nil
    terminalCaptureFailure = nil
    captureAsyncOwned = false
    cancelPendingCaptureAsync()
    framebufferWidth = 0
    framebufferHeight = 0
    pendingMetrics = false
    pendingLogicalWidth = 0
    pendingLogicalHeight = 0
    pendingFramebufferWidth = 0
    pendingFramebufferHeight = 0
    IsOpen = false
    renderDirty = true
    pendingQueueCompleted = false
    queueFrameMarked = false
    Interlocked.Exchange(&closeRequested, 0)
    IsFocused = false
    nativeFocused = false
    observedVisible = false

    if let current = target {
      detachPresentationNotifications(current)
      try { current.Dispose() } catch (e Exception) { firstError ??= e }
    }
    if let current = native {
      current.Closed += completeClose
      try { current.Dispose() } catch (e Exception) { firstError ??= e }
    } else {
      try { completeClose() } catch (e Exception) { firstError ??= e }
    }
    if let error = firstError { System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw() }
  }

  internal func Close() {
    requireUiThread("Window.Close")
    if embeddedHost == nil && scheduler.InLiveResize {
      Interlocked.Exchange(&closeRequested, 2)
      host?.Wake()
      return
    }
    if (host as SdlHost?)?.FinishStillImagePreparation() == false { return }
    using let callbackScope = CallbackScope(CallbackContext())
    if !callbackClosing { beginCallbackClose() }
    if !callbackDrainReady || !finishCallbackDrain() || !closeNativeModal()
      || !closeFileDialog() || !closeOwnedWindows() || !prepareOffscreenSessionsClose()
      || windowTarget?.PrepareClose() == false { return }
    Window.UnregisterLiveWindow(this)
    var firstError = callbackError ?? family?.CloseError
    callbackError = nil
    if let state = family { state.CloseError = nil }
    try { clearTimers() } catch (e Exception) { firstError ??= e }
    try { stopPosts() } catch (e Exception) { firstError ??= e }
    try { stopImageCompletions() } catch (e Exception) { firstError ??= e }
    try { stopRetainedInvalidations() } catch (e Exception) { firstError ??= e }
    if let session = DiagnosticsSession { try { session.WindowClosed() } catch (e Exception) { firstError ??= e } }
    try { teardownNative() } catch (e Exception) { firstError ??= e }
    try { unregisterOwnership() } catch (e Exception) { firstError ??= e }

    retiredVirtualStates.Clear()
    ClearContextValues()
    titlebarDoubleClicked = nil
    try { MetricSubscriptions.Flush(this) } catch (e Exception) { firstError ??= e }
    try { MetricSubscriptions.ClearWindow(this) } catch (e Exception) { firstError ??= e }
    try { motionPump.Clear() } catch (e Exception) { firstError ??= e }
    resolver.DiscardPending()
    pendingRebuild = 0
    pendingPaintResourceInvalidation = 0
    hotReloadRebuildPending = false
    lock cellQueueGate {
      cellTransactionActive = false
      pendingCells.Clear()
      deferredCells.Clear()
      cellBatch.Clear()
      fiberBatch.Clear()
    }
    paintResourceHook = nil
    shaderEffectInvalidatedHook = nil
    imageCompletionHook = nil
    retainedInvalidationHook = nil
    resolver.PaintResourceInvalidated = nil
    resolver.ShaderEffectInvalidated = nil
    cellHook = nil
    hookInstalled = false
    if ownerThreadRegistered {
      WindowOwnerThread.Release()
      ownerThreadRegistered = false
    }
    popup?.CompleteDismissal()
    if let error = firstError { System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw() }
  }

  private func renderFrame() {
    guard let target = windowTarget else { return }
    flushForeground()
    if !profiler.Active {
      target.Render(node, portalRoot, RenderBackground, RenderScale, DiagnosticsSession?.Overlay)
      return
    }
    let paintProfile = profiler.Start()
    var completed = false
    try {
      target.Render(node, portalRoot, RenderBackground, RenderScale, DiagnosticsSession?.Overlay)
      completed = true
    } finally {
      if profiler.Active {
        profiler.Record(FrameProfileStage.Paint, paintProfile, if completed { 0 } else { -1 })
      }
    }
  }

  private func consumeNativeMetrics() {
    if !pendingMetrics { return }
    pendingMetrics = false
    if !applyNativeResize(pendingLogicalWidth, pendingLogicalHeight, pendingFramebufferWidth, pendingFramebufferHeight)
      && GraphicsFailure == nil {
      Close()
    }
  }

  private func applyNativeResize(logicalWidth int32, logicalHeight int32,
    newFramebufferWidth int32, newFramebufferHeight int32) bool {
    using let profile = FrameProfileScope(FrameProfileStage.NativeResize)
    let previous = LayoutOrigin.Current
    LayoutOrigin.Current = LayoutCause.Environment
    try {
      let framebufferValid = newFramebufferWidth > 0 && newFramebufferHeight > 0
      let nextContentScale = DisplayScale.ResolveContentScale(logicalWidth, logicalHeight,
        newFramebufferWidth, newFramebufferHeight, host?.DisplayScale ?? 0.0F, host?.PixelDensity ?? 0.0F)
      if nextContentScale != contentScale {
        contentScale = nextContentScale
        input.ChangeUiScale(node, resolver, float32(NativeScale))
        if embeddedHost == nil {
          applyMinimumSize(minWidth, minHeight)
          host?.SetMaximumSize(scaledSize(maxWidth), scaledSize(maxHeight))
        }
        pendingReconcileEffects = combineEffects(pendingReconcileEffects,
          ReconcileEffects.Layout | ReconcileEffects.Paint | ReconcileEffects.Input | ReconcileEffects.Accessibility)
        accessibility?.MarkDirty()
        MetricSubscriptions.MarkWindowDirty(this)
        MetricSubscriptions.MarkElementsDirty(this)
        if let children = family?.Children {
          for child in children {
            if !child.uiScaleSet { child.invalidateUiScale() }
          }
        }
      }
      HandleResize(logicalWidth, logicalHeight, framebufferValid)
      if let target = windowTarget {
        if !target.Resize(newFramebufferWidth, newFramebufferHeight) { return false }
      } else if embeddedHost == nil && (host as SdlHost?)?.PresentsStillImage != true {
        return false
      }
      framebufferWidth = newFramebufferWidth
      framebufferHeight = newFramebufferHeight
      if framebufferValid {
        dpi = DisplayScale.DpiScale(logicalWidth, logicalHeight, newFramebufferWidth, newFramebufferHeight,
          host?.DisplayScale ?? 0.0F)
      }
      return true
    } finally { LayoutOrigin.Current = previous }
  }

  private func prepareStillImageFallback(native SdlHost) {
    native.StopStillImage()
    let fallback = LayerWindowImageFallback()
    fallback.SetImage(layerImage)
    layerImageFallback = fallback
    root = fallback
    prepare()
  }
}

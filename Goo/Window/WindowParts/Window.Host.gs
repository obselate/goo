package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading

/// Hosts a Goo tree in a native window.
public partial class Window {
  private var schedulerLastTicks float64
  private var imageDisposeEpoch int64
  private var schedulerSimulationBank float64

  internal func RebuildAllCells() {
    if !IsOpen { return }
    let previous = LayoutOrigin.Current
    LayoutOrigin.Current = LayoutCause.Environment
    try {
    Root?.Rebuild()
    if let tree = node {
      let pending = Stack[Node]()
      pending.Push(tree)
      while pending.Count != 0 {
        let current = pending.Pop()
        var cell = current.Fiber
        while let mounted = cell {
          mounted.Rebuild()
          cell = mounted.directChild
        }
        for child in current.Children { pending.Push(child) }
      }
    }
    } finally { LayoutOrigin.Current = previous }
  }

  shared {
    private let scheduler WindowScheduler = WindowScheduler()
    internal func WakeForApplicationActivations() -> scheduler.WakeForApplicationActivation()


    internal func RegisterLiveWindow(window Window) {
      scheduler.Register(window)
    }

    internal func UnregisterLiveWindow(window Window) {
      scheduler.Unregister(window, window.callbackClosing ? window.callbackWasVisible : window.observedVisible)
    }

    internal func RunLiveWindowScheduler(session SessionLock? = nil) {
      scheduler.Run(session)
    }

    internal func ServiceNativeTracking() {
      scheduler.ServiceNativeTracking()
    }

    internal func ServiceLiveResize() {
      scheduler.ServiceLiveResize()
    }

    internal func RequestHotReload() {
      scheduler.RequestHotReload()
    }

  }

  internal func WakeForApplicationActivation() { host?.Wake() }

  internal func requireUiThread(operation string) {
    if uiThreadBound && Environment.CurrentManagedThreadId != ownerThreadId {
      throw InvalidOperationException("$operation ran on thread ${Environment.CurrentManagedThreadId} instead of window owner thread $ownerThreadId: use Window.Post to change Cell state and call Rebuild on the UI thread (Goo best practices rule 7).")
    }
  }

  private func requireOpenThread(operation string) {
    SdlRuntime.RequireMainThread(operation)
  }

  private func pushSize() {
    if LayerShell != nil || LockSurface != nil { return }
    if let native = host {
      constrainSize()
      native.SetSize(width, height)
    }
  }

  private func pushPosition() {
    if let native = host {
      native.SetPosition(x, y)
    }
  }

  /// Creates the native window inside the display's usable bounds unless the declared minimum size exceeds them.
  /// Centers the window when no position is set, otherwise keeps the requested position inside those bounds.
  /// Where the platform reports frame extents before the first show, the decorated frame stays inside too.
  /// A closed window cannot reopen. Create a new Window after closing.
  /// @returns this window after native initialization
  /// @exception GraphicsUnavailableException when Vulkan has no usable device, surface or required feature.
  /// @exception InvalidOperationException when this window has started closing.
  public func Open() Window {
    requireUiThread("Window.Open")
    if callbackClosing {
      throw InvalidOperationException("A closed Window cannot be reopened. Create a new Window.")
    }
    if IsOpen {
      WindowDiagnostics.AttachIfEnabled(this)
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
      let captureStartup = Environment.GetEnvironmentVariable("GOO_VK_DIAGNOSTICS") == "1"
      let originTicks = if captureStartup { uint64(Stopwatch.GetTimestamp()) } else { 0uL }
      if originTicks != 0uL {
        VulkanDiagnostics.BindOpenOrigin(originTicks)
      }
      prepare()
      constrainSize()
      if VulkanDiagnostics.StartupReportEnabled { ownsStartupReport = VulkanStartupReport.Begin() }
      let sdlStart = if captureStartup { uint64(Stopwatch.GetTimestamp()) } else { 0uL }
      let native = createNativeHost()
      let sdlEnd = if captureStartup { uint64(Stopwatch.GetTimestamp()) } else { 0uL }
      host = native
      contentScale = DisplayScale.ResolveContentScale(native.LogicalWidth, native.LogicalHeight,
        native.FramebufferWidth, native.FramebufferHeight, native.DisplayScale, native.PixelDensity)
      if minWidth != 0 || minHeight != 0 { applyMinimumSize(minWidth, minHeight) }
      if maxWidth != 0 || maxHeight != 0 { native.SetMaximumSize(scaledSize(maxWidth), scaledSize(maxHeight)) }
      if iconPng != nil || iconPngs.Length != 0 { native.SetIconPng(iconPng, iconPngs) }
      if !focusable { native.SetFocusable(false) }
      if topmost && (native.Capabilities & WindowCapabilities.Topmost) != WindowCapabilities.None {
        native.SetTopmost(true)
      }
      SyncTitlebarHook()
      configureOwnership(native)
      native.SetFrameTheme(frameTheme)
      native.SetContentUnderTitlebar(contentUnderTitlebar)
      native.TitlebarControlsChanged += RebuildAllCells
      initializingGraphics = true
      let still = LayerShell?.StillImage == true
      if still && Root != nil { throw InvalidOperationException("A still-image layer window does not have a root cell") }
      var target VulkanWindowTarget?
      if !still || !native.SetStillImage(layerImage, RenderBackground, this) {
        if still { prepareStillImageFallback(native) }
        target = VulkanWindowTarget(native)
      }
      if ownsStartupReport { VulkanStartupReport.Current?.StopCapture() }
      initializingGraphics = false
      windowTarget = target
      if native is SdlHost && SdlHost.IsWayland() && target != nil {
        (native as SdlHost?)!!.CanMinimize = target.CanMinimizeNativeWindow
      }
      native.SetBackdrop(backdrop == WindowBackdrop.Blur, windowsBackdrop, macOSBackdrop, waylandBackdrop)
      if captureStartup {
        target?.RecordSdlWindowCreate(sdlStart, sdlEnd)
      }
      configureHost(native)
      profiler.Sink = target?.ProfileSink
      initializingGraphics = true
      if !applyNativeResize(
        native.LogicalWidth,
        native.LogicalHeight,
        native.FramebufferWidth,
        native.FramebufferHeight) {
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
      WindowDiagnostics.AttachIfEnabled(this)
      return this
    } catch (e Exception) {
      if ownsStartupReport { VulkanStartupReport.Finish(e) }
      try { Close() } catch (cleanup Exception) { }
      if VulkanDiagnostics.StartupReportEnabled && e is GraphicsUnavailableException {
        throw GraphicsUnavailableException(VulkanStartupReport.FailureMessage(e.Message), e)
      }
      if initializingGraphics && (e is InvalidOperationException || e is PlatformNotSupportedException
        || e is System.Runtime.InteropServices.ExternalException || e is DllNotFoundException
        || e is EntryPointNotFoundException) {
        throw GraphicsUnavailableException(
          if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.FailureMessage(e.Message) } else { e.Message }, e)
      }
      rethrow
    }
  }

  private func configureHost(native WindowHost) {
    if let sdl = native as SdlHost? { sdl.CallbackContext = CallbackContext() }
    native.PreferencesChanged += applyPreferences
    native.PointerPressed += (id, device, px, py, button, buttons, pressure, modifiers) -> {
      DismissChildMenus(PopupDismissReason.OutsideInteraction)
    }
    native.KeyPressed += (key, modifiers) -> {
      if key == Key.Escape { popup?.Dismiss(PopupDismissReason.Escape) }
    }
    native.VisibilityChanged += observeVisibility
    observedOcclusion = WindowOcclusion.Unknown
    native.OcclusionChanged += observeOcclusion
    native.MetricsChanged += (logicalWidth int32, logicalHeight int32,
      nativeWidth int32, nativeHeight int32) -> {
        queueNativeMetrics(logicalWidth, logicalHeight, nativeWidth, nativeHeight)
      }
    native.DisplayChanged += () -> {
      let previous = LayoutOrigin.Current
      LayoutOrigin.Current = LayoutCause.Environment
      if LayerShell?.StillImage == true { requestRender() }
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
    native.Exposed += () -> {
      requestPresent()
    }
    native.CloseRequested += reason -> {
      if popup != nil { popup?.Dismiss(PopupDismissReason.PlatformDismissed) }
      if reason == WindowCloseReason.Terminating {
        Interlocked.Exchange(&closeRequested, 2)
      } else {
        Interlocked.CompareExchange(&closeRequested, 1, 0)
      }
    }
  }

  private func attachPresentationNotifications(target WindowRenderTarget) {
    let callback Action[int64] = (ticks int64) -> {
      if !IsOpen { return }
      acceptedFrameIndex++
      if acceptedFrameIndex == 1 { (host as SdlHost?)?.NotifyFirstPresent() }
      let receipt = WindowPresentationAccepted{
        FrameIndex: acceptedFrameIndex,
        AcceptedTicks: ticks,
      }
      completePresentationWaiters(receipt)
      if !notifications.HasPresentationAcceptedCallbacks { return }
      Post(() -> {
        if IsOpen { notifications.RaisePresentationAccepted(receipt) }
      })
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
      if let previous = previousPopupFocus {
        if !previous.Retired && PopupOwnerOpen && !IsInputBlocked { FocusElement(previous) }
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
    if Interlocked.CompareExchange(&closeRequested, 1, 0) == 0 {
      host?.Wake()
    }
  }

  internal func drainCloseRequest() bool {
    let state = Interlocked.CompareExchange(&closeRequested, 0, 1)
    if state == 2 {
      return true
    }
    if state != 1 {
      return false
    }
    if let handler = OnClosing {
      if !handler() {
        return false
      }
    }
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
    pumpCore(dt, true, true, dt)
    schedulerLastTicks = float64(Stopwatch.GetTimestamp())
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
    pumpCore(dt, false, true, dt)
    schedulerLastTicks = float64(Stopwatch.GetTimestamp())
  }

  internal func SchedulerPump(nowTicks float64, frameAllowed bool) {
    requireUiThread("Window scheduled pump")
    var dt float64
    if schedulerLastTicks > 0.0 {
      dt = (nowTicks - schedulerLastTicks) / float64(Stopwatch.Frequency)
      if dt < 0.0 {
        dt = 0.0
      }
    }
    schedulerLastTicks = nowTicks
    var simulationDt float64
    if frameAllowed {
      simulationDt = schedulerSimulationBank + dt
      schedulerSimulationBank = 0.0
    } else {
      schedulerSimulationBank = schedulerSimulationBank + dt
    }
    pumpCore(dt, false, frameAllowed, simulationDt)
  }

  private func pumpCore(dt float64, waitForEvents bool, frameAllowed bool,
    simulationDt float64) {
      if !motionFinite(dt) || dt < 0.0 {
        throw ArgumentOutOfRangeException("dt")
      }
      if !motionFinite(simulationDt) || simulationDt < 0.0 {
        throw ArgumentOutOfRangeException("simulationDt")
      }
      guard let native = host else {
        return
      }
      using let callbackScope = CallbackScope(CallbackContext())
      let queueCompletedAtEntry = windowTarget?.PollQueueCompletion() == true
      if callbackClosing || native.IsClosing {
        if scheduler.InLiveResize {
          native.Wake()
          return
        }
        if waitForEvents {
          native.PollEvents()
        }
        Close()
        if IsOpen && waitForEvents {
          native.WaitEvents(1)
        }
        return
      }
      if !IsOpen {
        return
      }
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
      FrameProfiler.Current = profiling ? profiler : nil
      try {
        if waitForEvents {
          if hasDemand() {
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
          if IsOpen && !native.IsClosing && drainCloseRequest() {
            native.BeginClose()
          }
          if native.IsClosing || !IsOpen {
            try {
              if IsOpen { Close() }
            } finally {
              if profiling {
                profiler.Record(FrameProfileStage.Events, eventsProfile)
                profiler.EndFrame(frameProfile, false)
              }
            }
            return
          }
        }
        if nativeHidePending && windowTarget?.QueueWorkPending != true { hideNative(native) }
        (native as SdlHost?)?.ApplyPendingMinimize()
        if pendingLayerGeometry != nil && windowTarget?.QueueWorkPending != true {
          let geometry = pendingLayerGeometry!!
          pendingLayerGeometry = nil
          (native as SdlHost?)!!.SetLayerGeometry(geometry, pendingLayerGeometryHold)
        }
        consumeNativeMetrics()
        if !IsOpen {
          if profiling {
            profiler.Record(FrameProfileStage.Events, eventsProfile)
            profiler.EndFrame(frameProfile, false)
          }
          return
        }
        native.ClearPendingEvents()
        if profiling {
          profiler.Record(FrameProfileStage.Events, eventsProfile)
        }

        // Pump drains each fixed Post batch here, after close decisions and before input.
        drainPostedActions()
        drainTimers(float64(Stopwatch.GetTimestamp()))
        if nextOffscreenDeadlineSeconds() <= 0.0 { serviceOffscreenSessions() }
        if !IsOpen {
          if profiling {
            profiler.EndFrame(frameProfile, false)
          }
          return
        }

        if LayerShell?.StillImage == true {
          if let sdl = native as SdlHost? {
            if sdl.PresentsStillImage && (renderDirty || sdl.StillImagePreparationReady)
              && !sdl.SetStillImage(layerImage, RenderBackground, this) {
              prepareStillImageFallback(sdl)
              let target = VulkanWindowTarget(sdl)
              windowTarget = target
              profiler.Sink = target.ProfileSink
              attachPresentationNotifications(target)
              if !target.Resize(framebufferWidth, framebufferHeight) {
                Close()
                if profiling { profiler.EndFrame(frameProfile, false) }
                return
              }
            }
          }
          layerImageFallback?.SetImage(layerImage)
        }

        // Drain returns true only for visually relevant input; bare moves stay quiet.
        let inputProfile = profiling ? profiler.Start() : FrameProfilePoint{}
        var inputChanged = false
        if IsInputBlocked { input.Reset(node, resolver) }
        else { inputChanged = input.Drain(node, resolver, timeS,
          notifications.KeyPressedCallbacks, repeatStartTicks) }
        if profiling {
          profiler.Record(FrameProfileStage.Input, inputProfile)
        }
        if inputChanged {
          accessibility?.MarkDirty()
          resolver.VisualDirty = true
        }
        if input.ConsumeScrollRectsDirty() {
          pendingReconcileEffects = combineEffects(pendingReconcileEffects,
            ReconcileEffects.Paint | ReconcileEffects.ScrollPlacement
            | ReconcileEffects.Accessibility)
        }
        // dt can carry a stale idle wait (up to 250 ms) plus whatever this call's
        // own poll/wait consumed. Nothing was ticking while asleep (hasDemand()
        // was false), so nothing loses banked motion; without this clamp, an
        // anim/transition/scroll retarget started by the very input that just
        // woke us would take its first (and sometimes only) step across the
        // whole stale gap instead of animating. timeS (and so input's
        // double-click clock) must NOT be clamped, or it runs slow while idle
        // and misreads two far-apart clicks as a double-click -- only the
        // simulation step is bounded; UpdateTree's wallDt/simDt split keeps them
        // separate.
        let allowFrame = frameAllowed && (IsVisible || firstShowPending())
        let stepDt = allowFrame ? Math.Min(simulationDt, 1.0 / 30.0) : 0.0
        let treeProfile = profiling ? profiler.Start() : FrameProfilePoint{}
        UpdateTree(dt, stepDt, windowTarget == nil || (allowFrame && !windowTarget!!.QueueWorkPending))
        if !IsOpen {
          if profiling { profiler.EndFrame(frameProfile, false) }
          return
        }
        RefreshPlatformInput()
        if profiling {
          profiler.Record(FrameProfileStage.Tree, treeProfile)
        }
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
        var rendered = false
        if queueCompleted {
          rendered = true
          native.MarkFrame(float64(Stopwatch.GetTimestamp()))
        }
        let captureDemand = SchedulerHasPendingPublicCapture()
        if advanceCapture() {
          notifications.RaiseCaptureCompleted()
          if !IsOpen {
            if profiling { profiler.EndFrame(frameProfile, rendered) }
            return
          }
        }
        if LayerShell?.StillImage == true {
          if let sdl = native as SdlHost? {
            if sdl.PresentsStillImage {
              let presented = sdl.PresentStillImage()
              if presented { native.MarkFrame(float64(Stopwatch.GetTimestamp())) }
              markFrameRendered()
              if profiling { profiler.EndFrame(frameProfile, presented) }
              return
            }
          }
        }
        let frameNeeded = !stillImageFallbackPreparing() && needsRenderFrame(resolver.VisualDirty)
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
          if profiling {
            profiler.Record(FrameProfileStage.TargetBegin, currentProfile)
          }
          renderFrame()
          let swapProfile = profiling ? profiler.Start() : FrameProfilePoint{}
          windowTarget?.Present()
          if profiling {
            profiler.Record(FrameProfileStage.Present, swapProfile)
            profiler.Record(FrameProfileStage.Render, renderProfile)
          }
          let submitted = windowTarget?.LastFrameSubmitted == true
          let damageResult = windowTarget?.LastFrameDamageResult ?? DamageResult.Rendered
          memoryPressureWaiting = !submitted && windowTarget?.MemoryPressureWaiting == true
          if memoryPressureWaiting {
            resolver.VisualDirty = false
          }
          if submitted || windowTarget?.QueueWorkPending == true || damageResult == DamageResult.Unchanged {
            markFrameRendered()
          }
          if submitted || damageResult == DamageResult.Unchanged {
            if submitted {
              rendered = true
            }
            native.MarkFrame(float64(Stopwatch.GetTimestamp()))
          } else {
            native.DeferFrame(float64(Stopwatch.GetTimestamp()))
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
      }
    }

  // One source of truth for "may I sleep": a running Anim, a mid-transition
  // Resolver field, an already-requested render, a not-yet-drained rebuild,
  // or scroll glide/scrollbar fade still settling. Any of these means Pump
  // must keep spinning; none of them means it is safe to block in the window host.
  // Caret blink and key repeat are deliberately NOT here: unlike the sources
  // above, they never terminate on their own (a focus caret keeps "wanting"
  // a tick for as long as it's focused), so folding them into demand would
  // latch Pump into an unpaced, unrendered poll spin instead of a bounded
  // sleep. idleWaitMs() below is where their timing actually gets honored.
  private func hasDemand() bool -> motionPump.Active || resolver.Animating.Count > 0
    || !memoryPressureWaiting && (renderDirty || windowTarget?.NeedsRender == true) && !stillImageFallbackPreparing()
    || pendingRebuild != 0 || resolver.Scrollbars.HasPending
    || pendingImageCompletion != 0 || pendingRetainedInvalidation != 0 || hasScrollDemand()
    || accessibility?.HasDemand == true || hasPostedActions() || MetricSubscriptions.HasDemand(this)
    || windowTarget?.QueueWorkPending == true
    || (captureOwner == WindowCaptureOwner.Public && captureStatus == WindowReadbackPollStatus.NotReady)
    || LayerShell?.StillImage == true && (host as SdlHost?)?.StillImagePending == true
    || Interlocked.CompareExchange(&closeRequested, 0, 0) != 0
    || host?.IsClosing == true || nativeHidePending
    || scheduler.HasPendingStartup()

  internal func SchedulerStartupPending() bool ->
    (windowTarget as VulkanWindowTarget?)?.StartupPending == true
      && (IsVisible || firstShowPending() || windowTarget?.QueueWorkPending == true)

  private func firstShowPending() bool -> (host as SdlHost?)?.FirstShowPending == true

  private func stillImageFallbackPreparing() bool ->
    layerImageFallback?.Preparing(layerImage, node) == true

  internal func NotifyStillImageReady() {
    Post(() -> requestRender())
    SdlRuntime.Wake()
  }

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
    windowTarget?.PollQueueCompletion()
  }

  internal func DrainLiveResizeQueue(timeoutMs int32, waitForGpu bool = false) {
    if let vulkan = windowTarget as VulkanWindowTarget? {
      let _ = vulkan.CompletePendingQueueWork(timeoutMs, waitForGpu)
    }
  }

  internal func SchedulerFrameDue(nowTicks float64) bool {
    guard let native = host else {
      return false
    }
    if (!IsVisible && !firstShowPending()) || !hasDemand() || windowTarget?.QueueWorkPending == true {
      return false
    }
    if firstShowPending() { return true }
    if !native.SchedulerPacingAvailable { return false }
    return FramePacing == WindowFramePacing.Uncapped || native.IsFrameDue(nowTicks)
  }

  internal func SchedulerWaitMs(nowTicks float64) int32 {
    if callbackClosing {
      if hasContinuations() { return 0 }
      if Interlocked.CompareExchange(&callbackOperations, 0, 0) == 0 {
        return windowTarget?.QueueWorkPending == true ? idleWaitMs(nowTicks) : 1
      }
      return Math.Max(1, int32(Math.Ceiling(Math.Min(250.0,
        Math.Max(0.0, callbackDeadline - nowTicks) * 1000.0 / float64(Stopwatch.Frequency)))))
    }
    if SchedulerHasImmediateService() {
      return 0
    }
    if windowTarget?.RetirementWorkPending == true {
      return 1
    }
    let idle = idleWaitMs(nowTicks)
    let demand = IsVisible && hasDemand()
    let timed = SchedulerTimedServiceDue(nowTicks)
    if timed {
      return 0
    }
    if windowTarget?.QueueWorkPending == true {
      return idle
    }
    if !demand {
      return idle
    }
    guard let native = host else {
      return idle
    }
    if !native.SchedulerPacingAvailable {
      return idle
    }
    if FramePacing == WindowFramePacing.Uncapped { return 0 }
    let pacingWait = native.FrameWaitMilliseconds(nowTicks, idle)
    return pacingWait < idle ? pacingWait : idle
  }

  internal func SchedulerTimedServiceDue(nowTicks float64) bool ->
  SchedulerHasPendingPublicCapture() && host?.IsFrameDue(nowTicks) == true ||
  Math.Min(nextOffscreenDeadlineSeconds(), Math.Min(nextTimerDeadlineSeconds(),
    Math.Min(nextInputDeadlineSeconds(), nextScrollDeadlineSeconds()))) <= 0.0

  private func nextInputDeadlineSeconds() float64 {
    let elapsed = schedulerLastTicks > 0.0
      ? Math.Max(0.0, (float64(Stopwatch.GetTimestamp()) - schedulerLastTicks)
        / float64(Stopwatch.Frequency)) : 0.0
    return input.NextTickDeadlineSeconds(elapsed)
  }

  internal func RefreshSchedulerMetrics() {
    host?.RefreshMetricsIfChanged()
  }

  // The idle wait timeout: 250ms by default, shortened to land on the next
  // caret blink or key-repeat edge when one is due sooner, so a focused,
  // otherwise-idle window still blocks (near-0 CPU) instead of polling, but
  // wakes itself in time to render each blink transition.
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
    let scrollers = layout.ScrollNodes(n)
    var deadline = Double.PositiveInfinity
    for i in 0 ... scrollers.Count {
      let candidate = ScrollState.DeadlineSeconds(scrollers[i])
      if candidate < deadline { deadline = candidate }
    }
    return deadline
  }

  private func hasScrollDemand() bool {
    guard let n = node else {
      return false
    }
    let scrollers = layout.ScrollNodes(n)
    for i in 0 ... scrollers.Count {
      if ScrollState.HasDemand(scrollers[i]) {
        return true
      }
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
    try {
      action()
    } catch (error Exception) {
      if firstError == nil {
        return error
      }
    }
    return firstError
  }

  internal func teardownNative() {
    requireUiThread("Window teardown")
    var firstError Exception?
    if let adapter = accessibility?.Adapter as NativeAccessibilityAdapter? { firstError = captureCleanupError(firstError, () -> adapter.Unbind()) }
    if let drop = family?.NativeDrop { firstError = captureCleanupError(firstError, () -> drop.Unbind()) }
    firstError = captureCleanupError(firstError, () -> input.Reset(node, resolver))
    firstError = captureCleanupError(firstError, () -> input.Dispose())
    firstError = captureCleanupError(firstError, () -> RefreshPlatformInput())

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
    framebufferWidth = 0
    framebufferHeight = 0
    pendingMetrics = false
    pendingLogicalWidth = 0
    pendingLogicalHeight = 0
    pendingFramebufferWidth = 0
    pendingFramebufferHeight = 0
    IsOpen = false
    renderDirty = true
    Interlocked.Exchange(&closeRequested, 0)
    IsFocused = false
    nativeFocused = false
    observedVisible = false

    if let current = target {
      detachPresentationNotifications(current)
      firstError = captureCleanupError(firstError, () -> current.Dispose())
    }
    if let current = native {
      current.Closed += completeClose
      firstError = captureCleanupError(firstError, () -> current.Dispose())
    } else {
      firstError = captureCleanupError(firstError, () -> completeClose())
    }
    if let error = firstError {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
    }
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
    if !callbackClosing { beginCallbackClose()
    }
    if !callbackDrainReady {
      return
    }
    if !finishCallbackDrain() { return }
    if !closeNativeModal() { return }
    if !closeFileDialog() { return }
    if !closeOwnedWindows() { return }
    if !prepareOffscreenSessionsClose() {
      return
    }
    if windowTarget?.PrepareClose() == false {
      return
    }
    Window.UnregisterLiveWindow(this)
    var firstError = callbackError ?? family?.CloseError
    callbackError = nil
    if let state = family { state.CloseError = nil }
    firstError = captureCleanupError(firstError, () -> clearTimers())
    firstError = captureCleanupError(firstError, () -> stopPosts())
    firstError = captureCleanupError(firstError, () -> stopImageCompletions())
    firstError = captureCleanupError(firstError, () -> stopRetainedInvalidations())
    if let session = DiagnosticsSession {
      firstError = captureCleanupError(firstError, () -> session.WindowClosed())
    }
    firstError = captureCleanupError(firstError, () -> teardownNative())
    firstError = captureCleanupError(firstError, () -> unregisterOwnership())

    retiredVirtualStates.Clear()
    ClearContextValues()
    firstError = captureCleanupError(firstError, () -> MetricSubscriptions.Flush(this))
    firstError = captureCleanupError(firstError, () -> MetricSubscriptions.ClearWindow(this))
    firstError = captureCleanupError(firstError, () -> motionPump.Clear())
    resolver.DiscardPending()
    pendingRebuild = 0
    pendingPaintResourceInvalidation = 0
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
    if let error = firstError {
      System.Runtime.ExceptionServices.ExceptionDispatchInfo.Capture(error).Throw()
    }
  }

  private func renderFrame() {
    if let target = windowTarget {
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
  }

  private func consumeNativeMetrics() {
    if !pendingMetrics {
      return
    }
    pendingMetrics = false
    if !applyNativeResize(
      pendingLogicalWidth,
      pendingLogicalHeight,
      pendingFramebufferWidth,
      pendingFramebufferHeight) {
        Close()
      }
  }

  private func applyNativeResize(logicalWidth int32, logicalHeight int32,
    newFramebufferWidth int32, newFramebufferHeight int32) bool{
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

internal class DisplayScale {
  shared {
    internal func ResolveContentScale(width int32, height int32, fbWidth int32, fbHeight int32,
      displayScale float32, pixelDensity float32 = 0.0F) float64 {
      if !(displayScale > 0.0F) || !Single.IsFinite(displayScale) {
        return 1.0
      }
      let density = if pixelDensity > 0.0F && Single.IsFinite(pixelDensity) {
        float64(pixelDensity)
      } else if width > 0 && fbWidth > 0 {
        float64(fbWidth) / float64(width)
      } else {
        1.0
      }
      if !(density > 0.0) || !Double.IsFinite(density) {
        return 1.0
      }
      let ratio = float64(displayScale) / density
      if Math.Abs(ratio - 1.0) < 0.01 {
        return 1.0
      }
      return Math.Clamp(ratio, 0.5, 4.0)
    }

    internal func DpiScale(width int32, height int32, fbWidth int32, fbHeight int32,
      displayScale float32 = 0.0F) Vector2 {
      if width <= 0 || height <= 0 || fbWidth <= 0 || fbHeight <= 0 {
        return Vector2(1.0F, 1.0F)
      }
      var scaleX = float64(fbWidth) / float64(width)
      var scaleY = float64(fbHeight) / float64(height)
      if displayScale > 0.0F && Single.IsFinite(displayScale)
        && Math.Abs(float64(fbWidth) - float64(width) * float64(displayScale)) < 1.0
        && Math.Abs(float64(fbHeight) - float64(height) * float64(displayScale)) < 1.0 {
          scaleX = float64(displayScale)
          scaleY = float64(displayScale)
        }
      return Vector2(float32(scaleX), float32(scaleY))
    }

    internal func UnscaledLogicalSize(size int32, contentScale float64) int32 {
      if size <= 0 || !(contentScale > 0.0) || !Double.IsFinite(contentScale) || Math.Abs(contentScale - 1.0) < 0.01 {
        return size
      }
      return Math.Max(1, int32(Math.Round(float64(size) / contentScale)))
    }

    internal func ResolveWindowMetrics(width int32, height int32, fbWidth int32, fbHeight int32,
      displayScale float32, pixelDensity float32 = 0.0F) WindowMetrics {
      var logicalWidth = width
      var logicalHeight = height
      var scaleX = width > 0 && fbWidth > 0 ? float64(fbWidth) / float64(width) : 0.0
      var scaleY = height > 0 && fbHeight > 0 ? float64(fbHeight) / float64(height) : 0.0
      if scaleX > 0.0 && scaleY > 0.0 && displayScale > 0.0F && Single.IsFinite(displayScale) {
        if Math.Abs(float64(fbWidth) - float64(width) * float64(displayScale)) < 1.0
          && Math.Abs(float64(fbHeight) - float64(height) * float64(displayScale)) < 1.0 {
            scaleX = float64(displayScale)
            scaleY = float64(displayScale)
          } else {
            let content = ResolveContentScale(width, height, fbWidth, fbHeight, displayScale, pixelDensity)
            if content != 1.0 {
              scaleX *= content
              scaleY *= content
              logicalWidth = UnscaledLogicalSize(width, content)
              logicalHeight = UnscaledLogicalSize(height, content)
            }
          }
      }
      return WindowMetrics{
        NativeWidth: logicalWidth,
        NativeHeight: logicalHeight,
        FramebufferWidth: fbWidth,
        FramebufferHeight: fbHeight,
        DisplayScaleX: scaleX,
        DisplayScaleY: scaleY,
      }
    }
  }
}

internal func ResolveContentScale(width int32, height int32, fbWidth int32, fbHeight int32,
  displayScale float32, pixelDensity float32 = 0.0F) float64 ->
  DisplayScale.ResolveContentScale(width, height, fbWidth, fbHeight, displayScale, pixelDensity)

internal func DpiScale(width int32, height int32, fbWidth int32, fbHeight int32,
  displayScale float32 = 0.0F) Vector2 ->
  DisplayScale.DpiScale(width, height, fbWidth, fbHeight, displayScale)

internal func ResolveWindowMetrics(width int32, height int32, fbWidth int32, fbHeight int32,
  displayScale float32, pixelDensity float32 = 0.0F) WindowMetrics ->
  DisplayScale.ResolveWindowMetrics(width, height, fbWidth, fbHeight, displayScale, pixelDensity)

package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Runtime.ExceptionServices
import System.Threading

internal data struct DirtyCellSubmission {
  internal var Cell Cell
  internal var Generation int64
  internal var Cause LayoutCause
}

internal data struct DirtyFiber {
  internal var Cell Cell
  internal var Depth int32
  internal var Order int32
}

internal class WindowDefaultTitle {
  shared {
    private var value string?

    internal func Value() string {
      if let cached = value {
        return cached
      }
      using let process = Process.GetCurrentProcess()
      let title = process.ProcessName
      value = title
      return title
    }
  }
}

/// Hosts a Goo tree in a native window.
public partial class Window {
  private var virtualRefreshDeferred bool
  private var sizedEffects ReconcileEffects
  private var layoutCauseFilter LayoutCause
  private var layoutApplicationPending bool
  private var fontGeneration uint64
  private var fontRegistryHook Action?

  internal func FlushDeferredVirtualization() {
    if virtualRefreshDeferred {
      virtualRefreshDeferred = false
      if node != nil { UpdateTree(0.0) }
    }
  }

  private func prepare() {
    if let size = requestedSize {
      width = scaledSize(size.Width)
      height = scaledSize(size.Height)
      requestedSize = nil
    }
    if width == 0 { width = scaledSize(1280.0) }
    if height == 0 { height = scaledSize(720.0) }
    if Title == "" {
      Title = WindowDefaultTitle.Value()
    }
    acceptImageCompletions()
    acceptRetainedInvalidations()
    if fontRegistryHook == nil {
      fontRegistryHook = requestReconcile
      FontRegistry.Changed += fontRegistryHook
    }
    if !hookInstalled {
      guard let cell = Root else {
        return
      }
      paintResourceHook = () -> {
        Interlocked.Exchange(&pendingPaintResourceInvalidation, 1)
        requestReconcile()
      }
      shaderEffectInvalidatedHook = () -> {
        if flushingMetricsBeforeRender
          && Environment.CurrentManagedThreadId == metricsFlushThreadId {
          requestRender()
        } else {
          enqueueRetainedInvalidation(ReconcileEffects.Paint)
        }
      }
      imageCompletionHook = (n Node, token object) -> {
        enqueueImageCompletion(n, token)
      }
      retainedInvalidationHook = (e ReconcileEffects) -> {
        enqueueRetainedInvalidation(e)
      }
      resolver.PaintResourceInvalidated = paintResourceHook
      resolver.ShaderEffectInvalidated = shaderEffectInvalidatedHook
      cellHook = (cell Cell) -> {
        submitCell(cell)
      }
      cell.SetRebuildSubmission(cellHook)
      hookInstalled = true
    }
  }

  private func requestReconcile() {
    if !markReconcilePending() {
      return
    }
    host?.Wake()
  }

  private func markReconcilePending() bool -> Interlocked.Exchange(&pendingRebuild, 1) == 0

  private func submitCell(cell Cell) {
    let generation = cell.TryQueueCanonical(this, out var queueRoot)
    if generation != 0 {
      lock cellQueueGate {
        let submission = DirtyCellSubmission{ Cell: queueRoot, Generation: generation, Cause: cell.DirtyCause }
        if cellTransactionActive {
          deferredCells.Add(submission)
        } else {
          pendingCells.Add(submission)
        }
      }
    }
    requestReconcile()
  }

  private func beginCellTransaction() {
    cellBatch.Clear()
    lock cellQueueGate {
      cellTransactionActive = true
      cellBatch.AddRange(pendingCells)
      pendingCells.Clear()
    }
  }

  private func endCellTransaction() {
    cellBatch.Clear()
    lock cellQueueGate {
      cellTransactionActive = false
      pendingCells.AddRange(deferredCells)
      deferredCells.Clear()
    }
  }

  internal func UpdateTree() {
    UpdateTree(0.0)
  }

  internal func UpdateTree(dt float64) bool -> UpdateTreeCore(dt, dt)

  // wallDt/simDt split for Pump's post-idle-wait frame (Window.Host.gs):
  // wallDt is the real time since the last frame -- timeS and input
  // timestamps (double-click detection) must track it exactly, or a click
  // clock that ran slow while asleep misreads two far-apart clicks as one
  // double-click. simDt is the (possibly clamped) step actually applied to
  // MotionPump/Resolver/scroll/input.Step, so a stale idle gap cannot make a
  // just-started animation jump straight to its end. Every other caller
  // passes the same value for both, unchanged from before this split.
  internal func UpdateTree(wallDt float64, simDt float64, realizeVirtual bool = true) bool ->
    UpdateTreeCore(wallDt, simDt, realizeVirtual)

  private func UpdateTreeCore(wallDt float64, simDt float64, realizeVirtual bool = true) bool {
    let previousCell = Cell.StateReader
    let previousScope = StateReadScope.Current
    let previousOrigin = LayoutOrigin.Current
    let previousBaseline = LayoutOrigin.Baseline
    let previousPresentation = LayoutOrigin.TrackPresentation
    let previousFonts = FontRegistry.EnterFrame()
    let previousContext = ContextEnvironment.Enter(ContextEnvironment{})
    Cell.StateReader = nil
    StateReadScope.Current = nil
    LayoutOrigin.Current = LayoutCause.Environment
    LayoutOrigin.Baseline = false
    LayoutOrigin.TrackPresentation = false
    try { return UpdateTreeFrame(wallDt, simDt, realizeVirtual) }
    finally {
      if layoutApplicationPending { abortLayoutApplication() }
      if cellTransactionActive { endCellTransaction() }
      layout.TransitionPhase = LayoutTransitionPhase.Immediate
      layoutCauseFilter = LayoutCause.None
      layoutApplicationPending = false
      LayoutOrigin.Current = previousOrigin
      FontRegistry.ExitFrame(previousFonts)
      LayoutOrigin.Baseline = previousBaseline
      LayoutOrigin.TrackPresentation = previousPresentation
      Cell.StateReader = previousCell
      StateReadScope.Current = previousScope
      ContextEnvironment.Current = previousContext
    }
  }

  private func UpdateTreeFrame(wallDt float64, simDt float64, realizeVirtual bool) bool {
    validateDelta(wallDt, "wallDt")
    validateDelta(simDt, "simDt")
    virtualRefreshDeferred = false
    sizedEffects = ReconcileEffects.None
    timeS = timeS + wallDt
    prepare()
    SyncWindowValues()
    if fontGeneration != FontRegistry.Generation {
      fontGeneration = FontRegistry.Generation
      if let root = node { invalidateFontMeasurements(root) }
    }
    let profiling = profiler.Active
    let motionProfile = profiling ? profiler.Start() : FrameProfilePoint{}
    let motionVersion = motionPump.ClearVersion
    motionPump.Sweep(simDt, wallDt)
    if profiling {
      profiler.Record(FrameProfileStage.Motion, motionProfile)
    }
    if motionPump.ClearVersion != motionVersion { return false }
    let retainedEffects = drainRetainedInvalidations()
    if Interlocked.Exchange(&pendingRebuild, 0) != 0 {
      dirty = true
    }
    let mayDeferVirtual = !realizeVirtual && !dirty && retainedEffects == ReconcileEffects.None
    guard let cell = Root else {
      Portals.Sync(nil, portalRoot)
      input.AfterTreeUpdated(nil, resolver, true)
      family?.NativeDrop?.Validate()
      stopImageCompletions()
      if let semantics = accessibility {
        if semantics.Publish(nil) { requestRender() }
      }
      DiagnosticsSession?.OnTreeUpdated(nil, ReconcileEffects.None, false, false)
      MetricSubscriptions.Flush(this)
      finishVirtualRetirements()
      return false
    }
    var changed = false
    let transitionFrame = layoutTransitions != nil
    layout.TransitionPhase = LayoutTransitionPhase.Immediate
    var continuationEffects = ReconcileEffects.None
    if transitionFrame {
      resolver.Advance(simDt)
      continuationEffects = combineEffects(resolver.FlushEffects(), drainImageCompletions())
    }
    var effects = combineEffects(pendingReconcileEffects, retainedEffects)
    effects = combineEffects(effects, continuationEffects)
    if dirty || resolver.Scrollbars.HasPending || transitionFrame
      && (resolver.HasLayoutCommits || LayoutOrigin.IsApplication(retainedCause)
        || LayoutOrigin.IsApplication(resolver.ResolvedLayoutCause)
        || node != nil && layout.HasApplicationSized(node!!)) {
      dirty = false
      let reconcileProfile = profiling ? profiler.Start() : FrameProfilePoint{}
      beginCellTransaction()
      let paintResourceInvalidated = Interlocked.Exchange(&pendingPaintResourceInvalidation, 0) != 0
      let rec = Reconciler{
        Owner: this,
        CellInvalidated: cellHook,
        ImageCompleted: imageCompletionHook,
        RetainedInvalidated: retainedInvalidationHook,
        Res: resolver,
        ChildScratch: childDiffScratch,
        Profiler: profiling ? profiler : nil,
        DeferStyleFlush: true,
        Pump: motionPump,
      }
      if paintResourceInvalidated {
        node?.MarkSceneResourcesDirty()
        rec.MarkEffects(ReconcileEffects.Paint)
      }
      var stylesFlushed = false
      let application = transitionFrame && hasApplicationLayoutWork()
      try {
        if let existing = node {
          if transitionFrame {
            rec.CauseFilter = LayoutCause.Environment
            layoutCauseFilter = LayoutCause.Environment
            drain(rec)
            rec.FlushStyles()
            effects = combineEffects(effects, rec.Effects)
            if hasEffect(rec.Effects, ReconcileEffects.Structure) {
              layout.MarkStructureDirty()
              Portals.Sync(existing, portalRoot, themeOverlayPortal)
            }
            if application {
              prepareLayoutBaseline(node!!, combineEffects(continuationEffects, retainedEffects))
              beginLayoutApplication()
              layoutApplicationPending = true
              layoutCauseFilter = LayoutCause.Application
              rec.CauseFilter = LayoutCause.Application
              LayoutOrigin.Current = LayoutCause.Application
              if LayoutOrigin.IsApplication(retainedCause) { TextEditorLayerBindings.ApplyPresentation(this) }
              resolver.CommitLayoutTargets()
              drain(rec)
            }
          } else {
            LayoutOrigin.Current = LayoutCause.Application
            drain(rec)
          }
        } else {
          node = rec.MountRoot(cell)
        }
        rec.FlushStyles()
        stylesFlushed = true
      } finally {
        try {
          if !stylesFlushed {
            if profiling { profiler.Record(FrameProfileStage.Reconcile, reconcileProfile, -1) }
            pendingReconcileEffects = combineEffects(pendingReconcileEffects, rec.Effects)
            rec.DiscardStyles()
          }
        } finally {
          endCellTransaction()
        }
      }
      effects = combineEffects(effects, rec.Effects)
      if profiling {
        profiler.RecordReconcileSplit(
          reconcileProfile,
          rec.ProfileBuildTicks,
          rec.ProfileBuildBytes,
          rec.ProfileBuildCalls,
          rec.ProfileResolveTicks,
          rec.ProfileResolveBytes,
          rec.ProfileResolveCalls,)
      }
      if hasEffect(effects, ReconcileEffects.Structure) {
        layout.MarkStructureDirty()
      }
    }
    LayoutOrigin.TrackPresentation = layoutTransitions != nil
    try {
      if !transitionFrame { effects = combineEffects(effects, drainImageCompletions()) }
    } catch (_ Exception) {
      pendingReconcileEffects = combineEffects(pendingReconcileEffects, effects)
      rethrow
    }
    pendingReconcileEffects = ReconcileEffects.None
    var accessibilityLayout bool
    var accessibilityScroll bool
    let resolveProfile = profiling ? profiler.Start() : FrameProfilePoint{}
    if !transitionFrame { resolver.Advance(simDt) }
    if profiling {
      profiler.Record(FrameProfileStage.Transitions, resolveProfile)
    }
    effects = combineEffects(effects, resolver.FlushEffects())
    var metricsChanged bool
    resolver.ResolvedLayoutCause = LayoutCause.None
    var layoutChanged bool
    var scrollChanged = hasEffect(effects, ReconcileEffects.ScrollPlacement)
    if let n = node {
      layout.SetPixelDensity(RenderScale.X)
      if hasEffect(effects, ReconcileEffects.Structure) {
        Portals.Sync(n, portalRoot, themeOverlayPortal)
      }
      let viewW = LayoutWidth
      let viewH = LayoutHeight
      if scrollChanged {
        layout.RefreshScrollPlacement(n, portalRoot)
        changed = true
        accessibilityScroll = true
        metricsChanged = true
      }
      let shouldLayout = hasEffect(effects, ReconcileEffects.Structure)
        || hasEffect(effects, ReconcileEffects.Layout)
        || layout.NeedsLayout(n, portalRoot, viewW, viewH)
      if shouldLayout {
        calculateLayout(n, viewW, viewH)
        layoutChanged = true
        accessibilityLayout = true
        metricsChanged = true
      }
      if !shouldLayout { refreshSized(n) }
      effects = combineEffects(effects, sizedEffects)
      let deferVirtual = mayDeferVirtual && !layoutChanged
        && !hasEffect(effects, ReconcileEffects.Structure)
        && !hasEffect(effects, ReconcileEffects.Layout)
        && !hasEffect(effects, ReconcileEffects.Content)
        && input.NextTickDeadlineSeconds() > wallDt
      if hasEffect(effects, ReconcileEffects.Rect) {
        layout.RefreshRects(n, portalRoot)
        accessibilityLayout = true
        metricsChanged = true
      }
      var virtualPass int32
      while !deferVirtual && virtualPass < 3 {
        let virtualProfile = profiling ? profiler.Start() : FrameProfilePoint{}
        let virtualEffects = refreshVirtualization(n)
        if profiling { profiler.Record(FrameProfileStage.Virtualization, virtualProfile) }
        if virtualEffects == ReconcileEffects.None { break }
        effects = combineEffects(effects, virtualEffects)
        if hasEffect(virtualEffects, ReconcileEffects.Structure) {
          layout.MarkStructureDirty()
          Portals.Sync(n, portalRoot, themeOverlayPortal)
        }
        if layout.NeedsLayout(n, portalRoot, viewW, viewH) {
          calculateLayout(n, viewW, viewH)
        } else {
          layout.RefreshRects(n, portalRoot)
        }
        layoutChanged = true
        accessibilityLayout = true
        metricsChanged = true
        virtualPass++
      }
      effects = combineEffects(effects, sizedEffects)
      if layoutApplicationPending {
        layout.RefreshRects(n, portalRoot)
        commitLayoutApplication()
        layoutApplicationPending = false
        layoutCauseFilter = LayoutCause.None
        LayoutOrigin.Current = LayoutCause.Environment
        layout.RefreshRects(n, portalRoot)
      }
      layout.TransitionPhase = LayoutTransitionPhase.Immediate
      LayoutOrigin.Current = LayoutCause.Environment
      if hasEffect(effects, ReconcileEffects.Structure)
        || hasEffect(effects, ReconcileEffects.Input)
        || hasEffect(effects, ReconcileEffects.Content)
        || hasEffect(effects, ReconcileEffects.Layout)
        || hasEffect(effects, ReconcileEffects.Rect)
        || layoutChanged{
          let inputTreeProfile = profiling ? profiler.Start() : FrameProfilePoint{}
          input.AfterTreeUpdated(n, resolver, true)
          if profiling {
            profiler.Record(FrameProfileStage.InputTree, inputTreeProfile)
          }
          effects = combineEffects(effects, resolver.FlushEffects())
          if layout.NeedsLayout(n, portalRoot, viewW, viewH) {
            calculateLayout(n, viewW, viewH)
            layoutChanged = true
            accessibilityLayout = true
            metricsChanged = true
          }
        }
      if simDt > 0.0 {
        let dtf = float32(simDt)
        let scrollers = layout.ScrollNodes(n)
        if scrollers.Count > 0 {
          if fadeScrollBars(scrollers, dtf) {
            changed = true
          }
          let instantScroll = Preferences.ReducedMotion == true || !smoothScrolling
          let k = instantScroll ? 1.0F : 1.0F - MathF.Exp(-dtf * 20.0F)
          if stepScroll(scrollers, k, dtf, instantScroll) {
            changed = true
            scrollChanged = true
            accessibilityScroll = true
            metricsChanged = true
            layout.RefreshScrollPlacement(n, portalRoot)
            let virtualProfile = profiling ? profiler.Start() : FrameProfilePoint{}
            let virtualEffects = deferVirtual ? ReconcileEffects.None : refreshVirtualization(n)
            if profiling { profiler.Record(FrameProfileStage.Virtualization, virtualProfile) }
            if virtualEffects != ReconcileEffects.None {
              effects = combineEffects(effects, virtualEffects)
              if hasEffect(virtualEffects, ReconcileEffects.Structure) {
                layout.MarkStructureDirty()
                Portals.Sync(n, portalRoot, themeOverlayPortal)
              }
              if layout.NeedsLayout(n, portalRoot, viewW, viewH) {
                calculateLayout(n, viewW, viewH)
              } else {
                layout.RefreshRects(n, portalRoot)
              }
              layoutChanged = true
              accessibilityLayout = true
              let inputTreeProfile = profiling ? profiler.Start() : FrameProfilePoint{}
              input.AfterTreeUpdated(n, resolver, true)
              if profiling { profiler.Record(FrameProfileStage.InputTree, inputTreeProfile) }
              effects = combineEffects(effects, resolver.FlushEffects())
              if layout.NeedsLayout(n, portalRoot, viewW, viewH) {
                calculateLayout(n, viewW, viewH)
              }
            }
          }
        }
      }
      if scrollChanged {
        let inputTreeProfile = profiling ? profiler.Start() : FrameProfilePoint{}
        if input.RefreshHover(n, resolver) { changed = true }
        effects = combineEffects(effects, resolver.FlushEffects())
        if layout.NeedsLayout(n, portalRoot, viewW, viewH) {
          calculateLayout(n, viewW, viewH)
          layoutChanged = true
          accessibilityLayout = true
          metricsChanged = true
        }
        input.RefreshTextPlacement()
        if profiling { profiler.Record(FrameProfileStage.InputTree, inputTreeProfile) }
      }
      // Native repeats use a monotonic dispatch deadline. Test drivers use dt.
      let inputTreeProfile = profiling ? profiler.Start() : FrameProfilePoint{}
      let previousInputOrigin = LayoutOrigin.Current
      LayoutOrigin.Current = LayoutCause.Application
      var inputStepped bool
      try { inputStepped = input.Step(n, resolver, wallDt) }
      finally { LayoutOrigin.Current = previousInputOrigin }
      if inputStepped {
        changed = true
        accessibility?.MarkDirty()
      }
      if profiling {
        profiler.Record(FrameProfileStage.InputTree, inputTreeProfile)
      }
      family?.NativeDrop?.Validate()
      if Virtualization.ActiveCount != 0 {
        let continuationNodes = layout.ScrollNodes(n)
        for i in 0 ... continuationNodes.Count {
          let candidate = continuationNodes[i]
          if Virtualization.State(candidate)?.NeedsRefresh(candidate) == true {
            if deferVirtual {
              virtualRefreshDeferred = true
              requestRender()
            } else {
              enqueueRetainedInvalidation(ReconcileEffects.Layout)
            }
            break
          }
        }
      }
    }
    effects = combineEffects(effects, sizedEffects)
    if sizedEffects != ReconcileEffects.None {
      layoutChanged = true
      accessibilityLayout = true
      metricsChanged = true
    }
    completeCellMounts()
    if hasEffect(effects, ReconcileEffects.Paint) {
      changed = true
    }
    if let semantics = accessibility {
      if accessibilityLayout || accessibilityScroll || hasEffect(effects, ReconcileEffects.Structure)
        || hasEffect(effects, ReconcileEffects.Content) || hasEffect(effects, ReconcileEffects.Input)
        || hasEffect(effects, ReconcileEffects.Rect) || hasEffect(effects, ReconcileEffects.Accessibility) {
          semantics.MarkDirty()
        }
      if !virtualRefreshDeferred && semantics.Publish(node) { requestRender() }
    }
    if changed {
      resolver.VisualDirty = true
    }
    if metricsChanged {
      MetricSubscriptions.MarkElementsDirty(this)
    }
    DiagnosticsSession?.OnTreeUpdated(node, effects, layoutChanged, changed)
    metricsFlushThreadId = Environment.CurrentManagedThreadId
    flushingMetricsBeforeRender = true
    try {
      if !virtualRefreshDeferred { MetricSubscriptions.Flush(this) }
    } finally {
      flushingMetricsBeforeRender = false
      metricsFlushThreadId = 0
    }
    finishVirtualRetirements()
    if node != nil && hasEffect(pendingReconcileEffects, ReconcileEffects.Rect) {
      layout.RefreshRects(node!!, portalRoot)
      resolver.VisualDirty = true
      changed = true
    }
    if let current = node {
      if hasEffect(pendingReconcileEffects, ReconcileEffects.ScrollPlacement) {
        layout.RefreshScrollPlacement(current, portalRoot)
        input.RefreshTextPlacement()
        resolver.VisualDirty = true
        changed = true
      }
    }
    if flushForeground() { changed = true }
    return changed
  }
  private func flushForeground() bool {
    if !foregroundPending { return false }
    if let current = node {
      resolver.InvalidateInherited(current, styleMaskWith(StyleMask{}, StyleField.Color))
    }
    resolver.Flush()
    pendingReconcileEffects = combineEffects(pendingReconcileEffects, resolver.FlushEffects())
    foregroundPending = false
    resolver.VisualDirty = true
    return true
  }

  private func validateDelta(value float64, name string) {
    if !motionFinite(value) || value < 0.0 {
      throw ArgumentOutOfRangeException(name)
    }
  }

  private func combineEffects(left ReconcileEffects, right ReconcileEffects) ReconcileEffects -> ReconcileEffects(int32(left) | int32(right))

  private func hasEffect(effects ReconcileEffects, value ReconcileEffects) bool -> (int32(effects) & int32(value)) != 0

  private func calculateLayout(n Node, width float32, height float32) {
    let previous = LayoutOrigin.Current
    if layout.TransitionPhase != LayoutTransitionPhase.Staged {
      LayoutOrigin.Current = LayoutCause.Environment
    }
    let point = profiler.Active ? profiler.Start() : FrameProfilePoint{}
    var completed = false
    try {
      layout.Calculate(n, portalRoot, width, height)
      refreshSized(n)
      completed = true
    } finally {
      LayoutOrigin.Current = previous
      if profiler.Active {
        profiler.Record(FrameProfileStage.Layout, point, if completed { 0 } else { -1 })
      }
    }
  }

  private func refreshSized(n Node) {
    if !layout.NeedsSizedRefresh(n) { return }
    let rec = Reconciler{Owner: this, CellInvalidated: cellHook,
      ImageCompleted: imageCompletionHook, RetainedInvalidated: retainedInvalidationHook,
      Res: resolver, ChildScratch: childDiffScratch, DeferStyleFlush: true, Pump: motionPump}
    rec.CauseFilter = layoutCauseFilter
    try {
      layout.RefreshSized(n, rec)
    } catch (_ Exception) {
      pendingReconcileEffects = combineEffects(pendingReconcileEffects, rec.Effects)
      rec.DiscardStyles()
      rethrow
    }
    if rec.Effects == ReconcileEffects.None { return }
    sizedEffects = combineEffects(sizedEffects, rec.Effects)
    if hasEffect(rec.Effects, ReconcileEffects.Structure) {
      Portals.Sync(n, portalRoot, themeOverlayPortal)
      layout.MarkPortalStructureDirty()
      layout.Calculate(n, portalRoot, LayoutWidth, LayoutHeight)
      refreshSized(n)
    }
    layout.RefreshRects(n, portalRoot)
    if !LayoutOrigin.Baseline && layout.TransitionPhase != LayoutTransitionPhase.Staged {
      input.AfterTreeUpdated(n, resolver, true)
    }
  }

  private func drain(rec Reconciler) {
    fiberBatch.Clear()
    for i in 0 ... cellBatch.Count {
      let submission = cellBatch[i]
      submission.Cell.ClearQueue(this)
      guard let mounted = submission.Cell.MountedNodeFor(submission.Generation) else {
        continue
      }
      if mounted.Retired {
        continue
      }
      guard let fiber = mounted.Fiber else {
        continue
      }
      var depth int32
      var current = mounted
      while let parent = current.Parent {
        depth++
        current = parent
      }
      fiberBatch.Add(DirtyFiber{Cell: fiber, Depth: depth, Order: fiberBatch.Count})
    }

    fiberBatch.Sort((left, right) -> {
      let depth = left.Depth.CompareTo(right.Depth)
      return depth != 0 ? depth : left.Order.CompareTo(right.Order)
    })
    var nextFiber int32 = 0
    try {
      for i in 0 ... fiberBatch.Count {
        nextFiber = i + 1
        let fiber = fiberBatch[i].Cell
        guard let mounted = fiber.MountedNode() else {
          continue
        }
        if mounted.Retired || mounted.Fiber != fiber || !fiber.HasDirtyFor(rec.CauseFilter) {
          continue
        }
        let replacement = rec.RebuildFiber(mounted, fiber)
        replaceFiberRoot(mounted, replacement)
      }
    } catch (error Exception) {
      try {
        while nextFiber < fiberBatch.Count {
          let fiber = fiberBatch[nextFiber].Cell
          nextFiber = nextFiber + 1
          guard let mounted = fiber.MountedNode() else {
            continue
          }
          if mounted.Retired || mounted.Fiber != fiber || !fiber.HasDirtyFor(LayoutCause.None) {
            continue
          }
          fiber.RestoreDirtyAndSubmit()
        }
      } finally {
        ExceptionDispatchInfo.Capture(error).Throw()
      }
    } finally {
      fiberBatch.Clear()
    }
  }

  private func hasApplicationLayoutWork() bool {
    if resolver.HasLayoutCommits || LayoutOrigin.IsApplication(retainedCause)
      || LayoutOrigin.IsApplication(resolver.ResolvedLayoutCause) { return true }
    if let root = node && layout.HasApplicationSized(root) { return true }
    for submission in cellBatch {
      if LayoutOrigin.IsApplication(submission.Cause)
        || submission.Cell.HasDirtyFor(LayoutCause.Application) { return true }
    }
    return false
  }

  private func prepareLayoutBaseline(root Node, continuation ReconcileEffects) {
    let previousBaseline = LayoutOrigin.Baseline
    LayoutOrigin.Baseline = true
    try {
    layout.SetPixelDensity(RenderScale.X)
    let viewW = LayoutWidth
    let viewH = LayoutHeight
    if layout.NeedsLayout(root, portalRoot, viewW, viewH)
      || hasEffect(continuation, ReconcileEffects.Layout)
      || hasEffect(continuation, ReconcileEffects.Structure) {
      calculateLayout(root, viewW, viewH)
    } else {
      refreshSized(root)
      if hasEffect(continuation, ReconcileEffects.Rect) { layout.RefreshRects(root, portalRoot) }
    }
    var pass int32
    while pass < 3 {
      let effects = refreshVirtualization(root)
      if effects == ReconcileEffects.None { break }
      if hasEffect(effects, ReconcileEffects.Structure) {
        layout.MarkStructureDirty()
        Portals.Sync(root, portalRoot, themeOverlayPortal)
      }
      calculateLayout(root, viewW, viewH)
      pass++
    }
    } finally { LayoutOrigin.Baseline = previousBaseline }
  }

  private func invalidateFontMeasurements(root Node) {
    if root.Kind == NodeKind.Text || root.Kind == NodeKind.Entry {
      if root.Kind == NodeKind.Entry { TextLayouts.Dispose(root) }
      TextLayouts.Invalidate(root)
      root.MarkSceneDirty()
    } else if root.Kind == NodeKind.Editor {
      TextEditorLayouts.Invalidate(root)
      root.MarkSceneDirty()
    }
    for child in root.Children { invalidateFontMeasurements(child) }
  }

  private func replaceFiberRoot(previous Node, replacement Node) {
    if previous == replacement {
      return
    }
    if let parent = previous.Parent {
      let i = parent.Children.IndexOf(previous)
      if i >= 0 {
        replacement.Parent = parent
        parent.Children[i] = replacement
        Stacking.InvalidateStructure(parent)
        return
      }
    }
    if node == previous {
      node = replacement
    }
  }

  internal func HandleResize(w int32, h int32, invalidateRender bool = true) {
    if w <= 0 || h <= 0 {
      return
    }
    // OS events write backing fields to prevent a configure feedback loop.
    width = w
    height = h
    MetricSubscriptions.MarkWindowDirty(this)
    if invalidateRender {
      requestRender()
    }
  }

  private func stepScroll(scrollers List[Node], k float32, dt float32,
    reducedMotion bool) bool {
    var moved = false
    for i in 0 ... scrollers.Count {
      if ScrollState.Step(scrollers[i], k, dt, reducedMotion) {
        moved = true
      }
    }
    return moved
  }

  private func refreshVirtualization(root Node) ReconcileEffects {
    if Virtualization.ActiveCount == 0 { return ReconcileEffects.None }
    let candidates = layout.ScrollNodes(root)
    var needed = false
    for i in 0 ... candidates.Count {
      if let state = Virtualization.State(candidates[i]) {
        if state.NeedsRefresh(candidates[i]) {
          needed = true
          break
        }
      }
    }
    if !needed { return ReconcileEffects.None }

    let profiling = profiler.Active
    let reconcileProfile = profiling ? profiler.Start() : FrameProfilePoint{}
    let rec = Reconciler{
      Owner: this,
      CellInvalidated: cellHook,
      ImageCompleted: imageCompletionHook,
      RetainedInvalidated: retainedInvalidationHook,
      Res: resolver,
      ChildScratch: childDiffScratch,
      Profiler: profiling ? profiler : nil,
      DeferStyleFlush: true,
      Pump: motionPump,
    }
    rec.CauseFilter = layoutCauseFilter
    var stylesFlushed = false
    try {
      for i in 0 ... candidates.Count {
        Virtualization.Refresh(candidates[i], rec)
      }
      rec.FlushStyles()
      stylesFlushed = true
      if profiling {
        profiler.RecordReconcileSplit(
          reconcileProfile,
          rec.ProfileBuildTicks,
          rec.ProfileBuildBytes,
          rec.ProfileBuildCalls,
          rec.ProfileResolveTicks,
          rec.ProfileResolveBytes,
          rec.ProfileResolveCalls,)
      }
      return rec.Effects
    } finally {
      if !stylesFlushed {
          if profiling { profiler.Record(FrameProfileStage.Reconcile, reconcileProfile, -1) }
          pendingReconcileEffects = combineEffects(pendingReconcileEffects, rec.Effects)
          rec.DiscardStyles()
        }
      }
  }

  private func fadeScrollBars(scrollers List[Node], dt float32) bool {
    var changed = false
    for i in 0 ... scrollers.Count {
      if ScrollState.Fade(scrollers[i], dt) {
        changed = true
      }
    }
    return changed
  }

  internal func needsRenderFrame(changed bool) bool {
    if changed {
      requestRender()
    }
    if windowTarget?.NeedsRender == true && windowTarget?.QueueWorkPending != true && !memoryPressureWaiting {
      requestRender()
    }
    return renderDirty
  }

  internal func markFrameRendered() {
    renderDirty = false
    presentRequired = false
    forceRenderSubmission = false
    resolver.VisualDirty = false
  }

  internal func RenderPending() bool -> resolver.VisualDirty || renderDirty

  private func requestPresent() {
    presentRequired = true
    requestRender()
  }

  private func requestRender() {
    renderDirty = true
    memoryPressureWaiting = false
    embeddedHost?.Wake()
  }

}

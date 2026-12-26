package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Runtime.ExceptionServices
import System.Threading

internal data struct WinSubDirtyCell(Cell Cell, Generation int64, Cause LayoutCause)
internal data struct WinSubDirtyFiber(Cell Cell, Depth int32, Order int32)
internal data struct WinSubImageWork(Mount NodeMount, Token object)

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  private const EfNone = ReconcileEffects.None
  private const EfLayout = ReconcileEffects.Layout
  private const EfPaint = ReconcileEffects.Paint
  private const EfStruct = ReconcileEffects.Structure
  private const EfRect = ReconcileEffects.Rect
  private const EfScroll = ReconcileEffects.ScrollPlacement
  private const EfInput = ReconcileEffects.Input
  private const EfA11y = ReconcileEffects.Accessibility
  private const EfContent = ReconcileEffects.Content

  shared { private var defaultTitle string? }

  private var virtualRefreshDeferred bool
  private var layoutCauseFilter LayoutCause
  private var layoutApplicationPending bool
  private var layoutApplicationRetry bool
  private var fontGeneration uint64
  private var fontRegistryHook Action?
  private var pendingRetainedCause LayoutCause
  private var retainedCause LayoutCause
  private let retiredVirtualStates List[VirtualNodeState] = List[VirtualNodeState]()

  internal func FlushDeferredVirtualization() {
    if !virtualRefreshDeferred { return }
    virtualRefreshDeferred = false
    if node != nil { UpdateTree(0.0) }
  }

  private func makeReconciler(deferFlush bool = true, prof FrameProfiler? = nil,
    ctx ContextFrame? = nil) Reconciler -> Reconciler{
    Owner: this, CellInvalidated: hooks.Cell, ImageCompleted: hooks.ImageCompletion,
    RetainedInvalidated: hooks.RetainedInvalidation, Res: resolver, ChildScratch: childDiffScratch,
    Profiler: prof, DeferStyleFlush: deferFlush, Pump: motionPump, Context: ctx }

  private func syncPortals(n Node) {
    layout.MarkStructureDirty()
    Portals.Sync(n, portalRoot, themeOverlayPortal)
  }

  private func applyRequestedSize() {
    if let size = requestedSize {
      width = scaledSize(size.Width)
      height = scaledSize(size.Height)
      requestedSize = nil
    }
    if width == 0 { width = scaledSize(1280.0) }
    if height == 0 { height = scaledSize(720.0) }
  }

  private func prepare() {
    applyRequestedSize()
    if !IsOpen && Owner != nil { applyThemeResolved(SourceTheme, nil, nil, false) }
    if Title == "" {
      if defaultTitle == nil {
        using let p = Process.GetCurrentProcess()
        defaultTitle = p.ProcessName
      }
      Title = defaultTitle!!
    }
    lock imgGate { imgAccept = true }
    lock retGate { retAccept = true }
    if fontRegistryHook == nil {
      fontRegistryHook = requestReconcile
      FontRegistry.Changed += fontRegistryHook
    }
    if hooks.Installed || Root == nil { return }
    hooks = WinSubHooks{
      Installed: true, ImageCompletion: enqueueImageCompletion,
      RetainedInvalidation: enqueueRetainedInvalidation, Cell: submitCell,
      PaintResource: () -> {
        Interlocked.Exchange(&paintResDirty, 1)
        requestReconcile()
      },
      ShaderEffect: () -> {
        if flushMetrics && Environment.CurrentManagedThreadId == flushMetricsTid { requestRender() }
        else { enqueueRetainedInvalidation(EfPaint) }
      } }
    resolver.PaintResourceInvalidated = hooks.PaintResource
    resolver.ShaderEffectInvalidated = hooks.ShaderEffect
    Root!!.SetRebuildSubmission(hooks.Cell)
  }

  private func requestReconcile() { if Interlocked.Exchange(&pendingRebuild, 1) == 0 { host?.Wake() } }

  private func submitCell(cell Cell) {
    let gen = cell.TryQueueCanonical(this, out var qRoot)
    if gen != 0 {
      lock cellQueueGate {
        (cellTransactionActive ? deferredCells : pendingCells)
          .Add(WinSubDirtyCell(qRoot, gen, cell.DirtyCause))
      }
    }
    requestReconcile()
  }

  private func endCellTransaction() {
    cellBatch.Clear()
    lock cellQueueGate {
      cellTransactionActive = false
      pendingCells.AddRange(deferredCells)
      deferredCells.Clear()
    }
  }

  internal func UpdateTree() { UpdateTree(0.0) }
  internal func UpdateTree(dt float64) bool -> UpdateTree(dt, dt)

  internal func UpdateTree(wallDt float64, simDt float64, realizeVirtual bool = true) bool {
    let (prevWin, prevCell, prevScope) = (Window.EnterCurrent(this), Cell.StateReader, StateReadScope.Current)
    let (prevOrigin, prevBase, prevPres) = (
      LayoutOrigin.Current, LayoutOrigin.Baseline, LayoutOrigin.TrackPresentation)
    let (prevFonts, prevCtx) = (FontRegistry.EnterFrame(), ContextEnvironment.Enter(ContextEnvironment{}))
    Cell.StateReader = nil
    StateReadScope.Current = nil
    LayoutOrigin.Current = LayoutCause.Environment
    LayoutOrigin.Baseline = false
    LayoutOrigin.TrackPresentation = false
    try { return updateTreeBody(wallDt, simDt, realizeVirtual) }
    finally {
      if layoutApplicationPending { abortLayoutApplication() }
      if cellTransactionActive { endCellTransaction() }
      layout.TransitionPhase = LayoutTransitionPhase.Immediate
      layoutCauseFilter = LayoutCause.None
      layoutApplicationPending = false
      LayoutOrigin.Current = prevOrigin
      FontRegistry.ExitFrame(prevFonts)
      LayoutOrigin.Baseline = prevBase
      LayoutOrigin.TrackPresentation = prevPres
      Cell.StateReader = prevCell
      StateReadScope.Current = prevScope
      ContextEnvironment.Current = prevCtx
      Window.ExitCurrent(prevWin)
    }
  }

  private func updateTreeBody(wallDt float64, simDt float64, realizeVirtual bool) bool {
    validateDelta(wallDt, "wallDt")
    validateDelta(simDt, "simDt")
    virtualRefreshDeferred = false
    timeS += wallDt
    prepare()
    SyncWindowValues()
    if fontGeneration != FontRegistry.Generation {
      fontGeneration = FontRegistry.Generation
      if let root = node { invalidateFontMeasurements(root) }
    }
    let (mPt, mVer) = (profiler.Start(), motionPump.ClearVersion)
    motionPump.Sweep(simDt, wallDt)
    profiler.Record(FrameProfileStage.Motion, mPt)
    if motionPump.ClearVersion != mVer { return false }
    let retEf = drainRetainedInvalidations()
    if Interlocked.Exchange(&pendingRebuild, 0) != 0 { dirty = true }
    let mayDeferV = !realizeVirtual && !dirty && retEf == EfNone
    guard let cell = Root else {
      Portals.Sync(nil, portalRoot)
      input.AfterTreeUpdated(nil, resolver, true)
      SyncNativeDropTargets()
      family?.NativeDrop?.Validate()
      stopImageCompletions()
      if accessibility?.Publish(nil) == true { requestRender() }
      DiagnosticsSession?.OnTreeUpdated(nil, EfNone, false, false)
      MetricSubscriptions.Flush(this)
      finishVirtualRetirements()
      return false
    }
    var changed = false
    let trans = layoutTransitions != nil
    layout.TransitionPhase = LayoutTransitionPhase.Immediate
    var cont = EfNone
    if trans {
      resolver.Advance(simDt)
      cont = resolver.FlushEffects() | drainImageCompletions()
    }
    var effects = pendingReconcileEffects | retEf | cont
    if dirty || layoutApplicationRetry || (trans && hasAppLayoutFlag()) {
      dirty = false
      effects |= runReconcilePass(cell, trans, cont | retEf)
      if hasEffect(effects, EfStruct) { layout.MarkStructureDirty() }
    }
    LayoutOrigin.TrackPresentation = layoutTransitions != nil
    try { if !trans { effects |= drainImageCompletions() } }
    catch (_ Exception) {
      pendingReconcileEffects |= effects
      rethrow
    }
    pendingReconcileEffects = EfNone
    let tPt = profiler.Start()
    if !trans { resolver.Advance(simDt) }
    profiler.Record(FrameProfileStage.Transitions, tPt)
    effects |= resolver.FlushEffects()
    resolver.ResolvedLayoutCause = LayoutCause.None
    var layoutChanged = false
    var scrollChanged = hasEffect(effects, EfScroll)
    if let n = node {
      layout.SetPixelDensity(RenderScale.X)
      if hasEffect(effects, EfStruct) { Portals.Sync(n, portalRoot, themeOverlayPortal) }
      let (vw, vh) = (LayoutWidth, LayoutHeight)
      if scrollChanged {
        layout.RefreshScrollPlacement(n, portalRoot)
        changed = true
      }
      if hasEffect(effects, EfStruct | EfLayout) || layout.NeedsLayout(n, portalRoot, vw, vh) {
        try { calculateLayout(n, vw, vh) }
        catch (_ Exception) {
          if layoutApplicationPending { layoutApplicationRetry = true }
          pendingReconcileEffects |= effects
          rethrow
        }
        layoutChanged = true
      }
      let deferV = mayDeferV && !layoutChanged && !hasEffect(effects, EfStruct | EfLayout | EfContent)
        && input.NextTickDeadlineSeconds() > wallDt
      if hasEffect(effects, EfRect) { layout.RefreshRects(n, portalRoot) }
      if runSized(n, vw, vh, ref effects) { layoutChanged = true }
      let ve = deferV ? EfNone : runVirtual(n, vw, vh, 3, false)
      if ve != EfNone {
        effects |= ve
        layoutChanged = true
        if runSized(n, vw, vh, ref effects) { layoutChanged = true }
      }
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
      if (layoutChanged || hasEffect(effects, EfStruct | EfInput | EfContent | EfLayout | EfRect))
        && syncInputAfterTree(n, ref effects, effects, vw, vh) { layoutChanged = true }
      if simDt > 0.0 {
        let scrollers = layout.ScrollNodes(n)
        if scrollers.Count > 0 {
          let dtf = float32(simDt)
          let inst = Preferences.ReducedMotion == true || !smoothScrolling
          let k = inst ? 1.0F : 1.0F - MathF.Exp(-dtf * 20.0F)
          var moved = false
          for si in 0 ... scrollers.Count {
            let s = scrollers[si]
            if ScrollState.Fade(s, dtf) { changed = true }
            if ScrollState.Step(s, k, dtf, inst) { moved = true }
          }
          if moved {
            changed = true
            scrollChanged = true
            layout.RefreshScrollPlacement(n, portalRoot)
            let ve2 = deferV ? EfNone : runVirtual(n, vw, vh, 1, false)
            if ve2 != EfNone {
              effects |= ve2
              layoutChanged = true
              if runSized(n, vw, vh, ref effects) { layoutChanged = true }
              let _ = syncInputAfterTree(n, ref effects, ve2, vw, vh)
            }
          }
        }
      }
      if scrollChanged {
        using let _ = profiler.Scope(FrameProfileStage.InputTree)
        if input.RefreshHover(n, resolver) { changed = true }
        effects |= resolver.FlushEffects()
        if layout.NeedsLayout(n, portalRoot, vw, vh) {
          calculateLayout(n, vw, vh)
          let _ = runSized(n, vw, vh, ref effects)
          layoutChanged = true
        }
        input.RefreshTextPlacement()
      }
      let sPt = profiler.Start()
      using let _ = WinSubOriginScope(LayoutCause.Application)
      if input.Step(n, resolver, wallDt) {
        changed = true
        accessibility?.MarkDirty()
      }
      profiler.Record(FrameProfileStage.InputTree, sPt)
      family?.NativeDrop?.Validate()
      if Virtualization.ActiveCount != 0 {
        let scrollers = layout.ScrollNodes(n)
        for si in 0 ... scrollers.Count {
          let c = scrollers[si]
          if Virtualization.State(c)?.NeedsRefresh(c) != true { continue }
          if deferV {
            virtualRefreshDeferred = true
            requestRender()
          } else { enqueueRetainedInvalidation(EfLayout) }
          break
        }
      }
    }
    if let pending = pendingCellMounts {
      for _ in 0 ... pending.Count {
        if !pending.TryDequeue(out var c) { break }
        c.CompleteMount()
      }
    }
    if hasEffect(effects, EfPaint) { changed = true }
    if let sem = accessibility {
      if layoutChanged || scrollChanged
        || hasEffect(effects, EfStruct | EfContent | EfInput | EfRect | EfA11y) { sem.MarkDirty() }
      if !virtualRefreshDeferred && sem.Publish(node) { requestRender() }
    }
    if changed { resolver.VisualDirty = true }
    if layoutChanged || scrollChanged || hasEffect(effects, EfRect) {
      MetricSubscriptions.MarkElementsDirty(this)
    }
    DiagnosticsSession?.OnTreeUpdated(node, effects, layoutChanged, changed)
    flushMetricsTid = Environment.CurrentManagedThreadId
    flushMetrics = true
    syncNavigation()
    try { if !virtualRefreshDeferred { MetricSubscriptions.Flush(this) } }
    finally {
      flushMetrics = false
      flushMetricsTid = 0
    }
    finishVirtualRetirements()
    if let cur = node {
      let (postRect, postScroll) = (
        hasEffect(pendingReconcileEffects, EfRect), hasEffect(pendingReconcileEffects, EfScroll))
      if postRect { layout.RefreshRects(cur, portalRoot) }
      if postScroll {
        layout.RefreshScrollPlacement(cur, portalRoot)
        input.RefreshTextPlacement()
      }
      if postRect || postScroll {
        resolver.VisualDirty = true
        changed = true
      }
    }
    if flushForeground() { changed = true }
    if !virtualRefreshDeferred { hostState.HotReloadPending = false }
    return changed
  }

  private func finishReconcile(rec Reconciler, pt FrameProfilePoint, flushed bool) {
    if !flushed {
      profiler.Record(FrameProfileStage.Reconcile, pt, -1)
      pendingReconcileEffects |= rec.Effects
      rec.DiscardStyles()
      return
    }
    profiler.RecordReconcileSplit(pt, rec.ProfileBuildTicks, rec.ProfileBuildBytes,
      rec.ProfileBuildCalls, rec.ProfileResolveTicks, rec.ProfileResolveBytes, rec.ProfileResolveCalls)
  }

  private func runReconcilePass(cell Cell, trans bool, baseEf ReconcileEffects) ReconcileEffects {
    let pt = profiler.Start()
    cellBatch.Clear()
    lock cellQueueGate {
      cellTransactionActive = true
      cellBatch.AddRange(pendingCells)
      pendingCells.Clear()
    }
    let rec = makeReconciler(true, profiler.Active ? profiler : nil)
    if Interlocked.Exchange(&paintResDirty, 0) != 0 {
      node?.MarkSceneResourcesDirty()
      rec.MarkEffects(EfPaint)
    }
    var (extra, flushed) = (EfNone, false)
    let app = trans && hasApplicationLayoutWork()
    try {
      if node == nil { node = rec.MountRoot(cell) }
      else if !trans {
        LayoutOrigin.Current = LayoutCause.Application
        drain(rec)
      } else {
        rec.CauseFilter = LayoutCause.Environment
        layoutCauseFilter = LayoutCause.Environment
        drain(rec)
        rec.FlushStyles()
        extra = rec.Effects
        if hasEffect(extra, EfStruct) { syncPortals(node!!) }
        if app {
          if !layoutApplicationRetry { prepareLayoutBaseline(node!!, baseEf) }
          layoutApplicationRetry = false
          beginLayoutApplication()
          layoutApplicationPending = true
          layoutCauseFilter = LayoutCause.Application
          rec.CauseFilter = LayoutCause.Application
          LayoutOrigin.Current = LayoutCause.Application
          if LayoutOrigin.IsApplication(retainedCause) { TextEditorLayerBindings.ApplyPresentation(this) }
          resolver.CommitLayoutTargets()
          drain(rec)
        }
      }
      rec.FlushStyles()
      flushed = true
    } finally {
      finishReconcile(rec, pt, flushed)
      endCellTransaction()
    }
    return extra | rec.Effects
  }

  private func runSized(n Node, vw float32, vh float32, ref allEffects ReconcileEffects) bool {
    var changed = false
    for _ in 0 ... 3 {
      if !layout.NeedsSizedRefresh(n) { break }
      let rPt = profiler.Start()
      let rec = makeReconciler(true, profiler.Active ? profiler : nil)
      rec.CauseFilter = layoutCauseFilter
      var flushed = false
      var arranged = false
      try {
        arranged = layout.RefreshSized(n, rec)
        rec.FlushStyles()
        flushed = true
      } finally { finishReconcile(rec, rPt, flushed) }
      let se = rec.Effects
      if se != EfNone {
        allEffects |= se
        changed = true
      }
      if arranged { changed = true }
      if hasEffect(se, EfStruct) {
        syncPortals(n)
        if layout.NeedsLayout(n, portalRoot, vw, vh) { calculateLayout(n, vw, vh) }
      }
      if se == EfNone && !arranged { break }
    }
    return changed
  }

  private func runVirtual(n Node, vw float32, vh float32, passes int32, force bool) ReconcileEffects {
    var total = EfNone
    for _ in 0 ... passes {
      let pt = profiler.Start()
      var ve = EfNone
      if Virtualization.ActiveCount != 0 {
        let cands = layout.ScrollNodes(n)
        var needed = false
        for i in 0 ... cands.Count {
          if Virtualization.State(cands[i])?.NeedsRefresh(cands[i]) == true { needed = true }
        }
        if needed {
          let rPt = profiler.Start()
          let rec = makeReconciler(true, profiler.Active ? profiler : nil)
          rec.CauseFilter = layoutCauseFilter
          var flushed = false
          try {
            for i in 0 ... cands.Count { Virtualization.Refresh(cands[i], rec) }
            rec.FlushStyles()
            flushed = true
          } finally { finishReconcile(rec, rPt, flushed) }
          ve = rec.Effects
        }
      }
      profiler.Record(FrameProfileStage.Virtualization, pt)
      if ve == EfNone { break }
      if hasEffect(ve, EfStruct) { syncPortals(n) }
      if force || layout.NeedsLayout(n, portalRoot, vw, vh) { calculateLayout(n, vw, vh) }
      else { layout.RefreshRects(n, portalRoot) }
      total |= ve
    }
    return total
  }

  private func syncInputAfterTree(n Node, ref allEffects ReconcileEffects,
    checkEffects ReconcileEffects, vw float32, vh float32) bool {
    let pt = profiler.Start()
    input.AfterTreeUpdated(n, resolver, true)
    if hasEffect(checkEffects, EfStruct | EfInput) { SyncNativeDropTargets() }
    profiler.Record(FrameProfileStage.InputTree, pt)
    allEffects |= resolver.FlushEffects()
    if !layout.NeedsLayout(n, portalRoot, vw, vh) { return false }
    calculateLayout(n, vw, vh)
    let _ = runSized(n, vw, vh, ref allEffects)
    return true
  }

  private func flushForeground() bool {
    if !foregroundPending { return false }
    if let cur = node { resolver.InvalidateInherited(cur, styleMaskWith(StyleMask{}, StyleField.Color)) }
    resolver.Flush()
    pendingReconcileEffects |= resolver.FlushEffects()
    foregroundPending = false
    resolver.VisualDirty = true
    return true
  }

  private func validateDelta(v float64, name string) -> WinSubRange(motionFinite(v) && v >= 0.0, name)
  private func hasEffect(effects ReconcileEffects, value ReconcileEffects) bool -> (effects & value) != EfNone

  private func calculateLayout(n Node, w float32, h float32) {
    let prev = LayoutOrigin.Current
    if layout.TransitionPhase != LayoutTransitionPhase.Staged {
      LayoutOrigin.Current = LayoutCause.Environment
    }
    let pt = profiler.Start()
    var ok = false
    try {
      layout.Calculate(n, portalRoot, w, h)
      ok = true
    } finally {
      profiler.Record(FrameProfileStage.Layout, pt, ok ? 0 : -1)
      LayoutOrigin.Current = prev
    }
  }

  private func drain(rec Reconciler) {
    fiberBatch.Clear()
    for i in 0 ... cellBatch.Count {
      let sub = cellBatch[i]
      sub.Cell.ClearQueue(this)
      guard let m = sub.Cell.MountedNodeFor(sub.Generation), let f = m.Fiber && !m.Retired else { continue }
      var (depth, cur) = (0, m)
      while let parent = cur.Parent {
        depth++
        cur = parent
      }
      fiberBatch.Add(WinSubDirtyFiber(f, depth, fiberBatch.Count))
    }
    for var i = 1; i < fiberBatch.Count; i++ {
      let cur = fiberBatch[i]
      var j = i - 1
      while j >= 0 && (fiberBatch[j].Depth > cur.Depth
        || (fiberBatch[j].Depth == cur.Depth && fiberBatch[j].Order > cur.Order)) {
        fiberBatch[j + 1] = fiberBatch[j]
        j--
      }
      fiberBatch[j + 1] = cur
    }
    var next = 0
    try {
      for var i = 0; i < fiberBatch.Count; i++ {
        next = i + 1
        let f = fiberBatch[i].Cell
        guard let m = f.MountedNode() && !m.Retired && m.Fiber == f && f.HasDirtyFor(rec.CauseFilter) else {
          continue
        }
        let repl = rec.RebuildFiber(m, f)
        if let top = rec.ErrorTaker?.MountedNode()?.Fiber { fiberBatch.Add(WinSubDirtyFiber(top, 0, fiberBatch.Count)) }
        rec.ErrorTaker = nil
        if m == repl { continue }
        if let parent = m.Parent {
          let idx = parent.Children.IndexOf(m)
          if idx >= 0 {
            repl.Parent = parent
            parent.Children[idx] = repl
            Stacking.InvalidateStructure(parent)
            continue
          }
        }
        if node == m { node = repl }
      }
    } catch (error Exception) {
      try {
        for i in next ... fiberBatch.Count {
          let f = fiberBatch[i].Cell
          if let m = f.MountedNode() && !m.Retired && m.Fiber == f && f.HasDirtyFor(LayoutCause.None) {
            f.RestoreDirtyAndSubmit()
          }
        }
      } finally { ExceptionDispatchInfo.Capture(error).Throw() }
    } finally { fiberBatch.Clear() }
  }

  private func hasAppLayoutFlag() bool -> resolver.HasLayoutCommits
    || LayoutOrigin.IsApplication(retainedCause) || LayoutOrigin.IsApplication(resolver.ResolvedLayoutCause)

  private func hasApplicationLayoutWork() bool {
    if layoutApplicationRetry || hasAppLayoutFlag() { return true }
    if let root = node && layout.HasApplicationSized(root) { return true }
    for i in 0 ... cellBatch.Count {
      let sub = cellBatch[i]
      if LayoutOrigin.IsApplication(sub.Cause) || sub.Cell.HasDirtyFor(LayoutCause.Application) { return true }
    }
    return false
  }

  private func prepareLayoutBaseline(root Node, cont ReconcileEffects) {
    let prev = LayoutOrigin.Baseline
    LayoutOrigin.Baseline = true
    try {
      layout.SetPixelDensity(RenderScale.X)
      let (vw, vh) = (LayoutWidth, LayoutHeight)
      if layout.NeedsLayout(root, portalRoot, vw, vh) || hasEffect(cont, EfLayout | EfStruct) {
        calculateLayout(root, vw, vh)
      } else if hasEffect(cont, EfRect) { layout.RefreshRects(root, portalRoot) }
      var baseSized = EfNone
      let _ = runSized(root, vw, vh, ref baseSized)
      let _ = runVirtual(root, vw, vh, 3, true)
      let _ = runSized(root, vw, vh, ref baseSized)
    } finally { LayoutOrigin.Baseline = prev }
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
    for i in 0 ... root.Children.Count { invalidateFontMeasurements(root.Children[i]) }
  }

  internal func HandleResize(w int32, h int32, invalidateRender bool = true) {
    if w <= 0 || h <= 0 { return }
    width = w
    height = h
    MetricSubscriptions.MarkWindowDirty(this)
    if invalidateRender { requestRender() }
  }

  internal func markFrameRendered() {
    renderDirty = false
    hostState.PresentRequired = false
    forceRenderSubmission = false
    resolver.VisualDirty = false
  }

  internal func RenderPending() bool -> resolver.VisualDirty || renderDirty
  private func requestPresent() {
    hostState.PresentRequired = true
    requestRender()
  }
  private func requestRender() {
    renderDirty = true
    hostState.MemPressure = false
    embeddedHost?.Wake()
  }

  private func stopRetainedInvalidations() {
    if let hook = fontRegistryHook {
      FontRegistry.Changed -= hook
      fontRegistryHook = nil
    }
    lock retGate {
      retAccept = false
      retEffects = EfNone
      pendingRetainedCause = LayoutCause.None
      Interlocked.Exchange(&pendingRetainedInvalidation, 0)
    }
  }

  private func enqueueRetainedInvalidation(e ReconcileEffects) {
    var wake = false
    lock retGate {
      if !retAccept { return }
      retEffects |= e
      if hasEffect(e, EfLayout | EfContent) {
        pendingRetainedCause = LayoutOrigin.Combine(pendingRetainedCause, LayoutOrigin.Current)
      }
      wake = Interlocked.Exchange(&pendingRetainedInvalidation, 1) == 0
    }
    if wake && (embeddedHost != nil || Environment.CurrentManagedThreadId != ownerThreadId) { host?.Wake() }
  }

  private func drainRetainedInvalidations() ReconcileEffects {
    lock retGate {
      let res = retAccept ? retEffects : EfNone
      if retAccept {
        retainedCause = pendingRetainedCause
        pendingRetainedCause = LayoutCause.None
      }
      retEffects = EfNone
      Interlocked.Exchange(&pendingRetainedInvalidation, 0)
      return res
    }
  }

  private func stopImageCompletions() {
    lock imgGate {
      imgAccept = false
      imgQueue.Clear()
      Interlocked.Exchange(&pendingImageCompletion, 0)
    }
  }

  private func enqueueImageCompletion(n Node, token object) {
    guard let mount = (token as ImageSourceBindingToken?)?.Binding.Mount
      ?? (token as GpuSurfaceBinding?)?.Mount && mount.Captured == n else { return }
    var wake = false
    lock imgGate {
      if !imgAccept { return }
      imgQueue.Add(WinSubImageWork(mount, token))
      wake = Interlocked.Exchange(&pendingImageCompletion, 1) == 0
    }
    if wake { host?.Wake() }
  }

  private func drainImageCompletions() ReconcileEffects {
    imgBatch.Clear()
    lock imgGate {
      let ok = imgAccept && imgQueue.Count != 0
      if ok { imgBatch.AddRange(imgQueue) }
      imgQueue.Clear()
      Interlocked.Exchange(&pendingImageCompletion, 0)
      if !ok { return EfNone }
    }
    var (effects, next) = (EfNone, 0)
    try {
      for i in 0 ... imgBatch.Count {
        next = i + 1
        let work = imgBatch[i]
        guard let n = work.Mount.Current && n.Kind == NodeKind.Image else { continue }
        let (isGpu, tok) = (n.HasGpuSurfaceState, work.Token)
        if !(isGpu ? GpuSurfaceLayouts.IsCurrent(n, tok) : ImageLayouts.IsCurrent(n, tok)) { continue }
        if isGpu ? GpuSurfaceLayouts.Refresh(n) : ImageLayouts.Refresh(n) {
          effects |= EfContent | EfLayout | EfPaint
        }
        let gpuDecl = isGpu ? GpuSurfaceLayouts.Binding(n)?.Declaration : nil
        let imgDecl = !isGpu ? ImageLayouts.Binding(n)?.Declaration : nil
        if gpuDecl?.Fallback != nil || imgDecl?.Placeholder != nil || imgDecl?.Fallback != nil {
          let rec = makeReconciler(false, nil, n.Context)
          try {
            if isGpu { rec.RefreshGpuSurfaceContent(n, gpuDecl!!) }
            else { rec.RefreshImageContent(n, imgDecl!!) }
          } catch (error Exception) {
            if !rec.CatchContentError(n, CellOwnership.ForCallback(n), error) { rethrow }
          }
          effects |= rec.Effects
          if hasEffect(rec.Effects, EfStruct) { layout.MarkStructureDirty() }
        }
        if let failed = imgDecl?.OnLoadFailed, let error = ImageLayouts.Lease(n)?.Error {
          Post(() -> CallbackDispatch.Invoke(failed, error, CellOwnership.ForCallback(n)))
        }
      }
    } catch (_ Exception) {
      var wake = false
      lock imgGate {
        if imgAccept {
          for i in (next - 1) ... imgBatch.Count { imgQueue.Add(imgBatch[i]) }
          wake = Interlocked.Exchange(&pendingImageCompletion, 1) == 0
        }
      }
      pendingReconcileEffects |= effects
      if wake { host?.Wake() }
      rethrow
    } finally { imgBatch.Clear() }
    return effects
  }

  internal func CanRecycleVirtualRow(root Node) bool {
    var cur = root.Parent
    while let anc = cur {
      if anc.Kind == NodeKind.Entry || anc.Kind == NodeKind.Editor { return false }
      cur = anc.Parent
    }
    return !input.RetainsInteraction(root) && family?.NativeDrop?.RetainsInteraction(root) != true
  }

  internal func QueueVirtualRetirements(state VirtualNodeState) {
    if !retiredVirtualStates.Contains(state) { retiredVirtualStates.Add(state) }
  }

  private func finishVirtualRetirements() {
    if retiredVirtualStates.Count == 0 { return }
    using let _ = profiler.Scope(FrameProfileStage.Reconcile)
    try { for i in 0 ... retiredVirtualStates.Count { retiredVirtualStates[i].FinishRetirements(this) } }
    finally { retiredVirtualStates.Clear() }
  }
}

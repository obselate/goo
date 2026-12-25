package Goo

import System
import System.Diagnostics
import System.Text

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  internal prop ProfileWindowId string { get -> profiler.WindowId }

  shared {
    internal func ProfileWindows(recorder FrameRecorder, exceptWindowId string) ->
      scheduler.ProfileWindows(recorder, exceptWindowId)
  }

  internal func PostDiagnostics(action Action) -> Post(() -> {
    using let _ = profiler.Scope(FrameProfileStage.Diagnostics)
    action()
  })

  internal func SampleProfile(recorder FrameRecorder, force bool = false, includeShared bool = true) ->
    profiler.Sink?.Sample(recorder, force, includeShared)

  internal func BeginProfileCapWait(now float64) {
    if !profiler.Active { return }
    profiler.CapWaitStart = FrameProfilePoint{}
    if !IsOpen || ExternallyDriven || !IsVisible || !hasDemand() || FramePacing == WindowFramePacing.Uncapped
      || queuePending || host?.SchedulerPacingAvailable != true || SchedulerFrameDue(now) { return }
    profiler.CapWaitStart = profiler.Start()
  }

  internal func EndProfileCapWait() {
    if profiler.CapWaitStart.Ticks > 0L { profiler.Record(FrameProfileStage.CapWait, profiler.CapWaitStart) }
  }

  internal func ProfileMetadata() FrameTraceRecord {
    var v = profiler.Sink?.Describe() ?? FrameTraceRecord{
      Kind: FrameTraceKind.Metadata, Source: "renderer", Validity: "unavailable" }
    v.Context.WindowId = profiler.WindowId
    return v
  }
}

internal enum FrameProfileStage {
  Frame; Events; Input; Tree; Motion; Reconcile; Build; Diff; StyleResolve;
  Transitions; Layout; InputTree; Render; TargetBegin; Paint; CanvasFlush; TargetFlush;
  Present; Virtualization; CapWait; Diagnostics; NativeResize; Swapchain; DeviceIdle;
  ClipAtlas; LayerCollect; LayerCreate; Count
}

internal data struct FrameProfilePoint {
  internal var Ticks int64
  internal var Bytes int64
  internal var PauseTicks int64
}

internal struct FrameProfileScope : IDisposable {
  private let profiler FrameProfiler?
  private let stage FrameProfileStage
  private let start FrameProfilePoint

  internal init(stage FrameProfileStage, enabled bool = true, owner FrameProfiler? = nil) {
    profiler = enabled ? (owner ?? FrameProfiler.Current) : nil
    this.stage = stage
    start = profiler?.Start() ?? FrameProfilePoint{}
  }

  public func Dispose() -> profiler?.Record(stage, start)
}

internal class FrameWorkCounters {
  shared {
    @ThreadStatic internal var VirtualMounts int64
    @ThreadStatic internal var VirtualReuses int64
    @ThreadStatic internal var VirtualDiscards int64
    @ThreadStatic internal var ShapeCalls int64
  }
}

internal interface FrameProfileSink {
  prop Active bool { get }
  func BeginPump(recorder FrameRecorder, context FrameTraceContext);
  func Describe() FrameTraceRecord;
  func Sample(recorder FrameRecorder, force bool, includeShared bool);
  func Record(stage FrameProfileStage, start FrameProfilePoint, end FrameProfilePoint, result int32);
  func RecordDerived(stage FrameProfileStage, ticks int64, bytes int64);
}

private sealed class WinSubProfileTotal {
  internal var Ticks int64
  internal var Bytes int64
  internal var Calls int64
  internal var FrameTicks int64
  internal var PauseTicks int64
  internal var GcExclusive int64
  internal var GcMeasured bool
  internal var PauseFrames int32
  internal let Samples []int64 = [240]int64
}

internal sealed class FrameProfiler {
  shared {
    @ThreadStatic internal var Current FrameProfiler?
    internal var ConsoleEnabled bool
    private let stageNames []string = []string{
      "frame", "events", "input", "tree", "motion", "reconcile", "build", "diff",
      "style_resolve", "transitions", "layout", "input_tree", "render", "target_begin",
      "paint", "canvas_flush", "target_flush", "present", "virtualization", "cap_wait",
      "diagnostics", "native_resize", "swapchain", "device_idle", "clip_atlas",
      "layer_collect", "layer_create" }
    private let workNames []string = []string{
      "virtual.rows.mount", "virtual.rows.reuse", "virtual.rows.discard", "text.shape.calls" }
  }

  private let enabled bool = FrameProfiler.ConsoleEnabled
  private var workStart (int64, int64, int64, int64)
  private var totals ([]WinSubProfileTotal)?
  private var warmup int32 = 60
  private var frames int32
  private var rendered int32
  private var styleNodes int64
  private var windowId string?
  private var context FrameTraceContext
  private var traceId string?
  private var frameStart FrameProfilePoint
  internal var CapWaitStart FrameProfilePoint
  internal prop Sink FrameProfileSink? { get; set; }
  internal var ReportExtra Action?
  internal prop Context FrameTraceContext { get -> context }
  internal prop Enabled bool { get -> enabled }
  internal prop Active bool { get -> enabled || FrameRecorder.Current != nil || Sink?.Active == true }
  internal prop WindowId string { get -> windowId ??= "window-" + Guid.NewGuid().ToString("N") }

  internal init() { BeginPump() }
  internal func Scope(stage FrameProfileStage) FrameProfileScope -> FrameProfileScope(stage, Active, this)

  internal func Run(stage FrameProfileStage, action Action) {
    if !Active {
      action()
      return
    }
    let pt = Start()
    var ok = false
    try {
      action()
      ok = true
    } finally { Record(stage, pt, ok ? 0 : -1) }
  }

  internal func BeginPump() {
    guard let cur = FrameRecorder.Current else { return }
    traceId = cur.TraceId
    frameStart = FrameProfilePoint{}
    context = FrameTraceContext{ WindowId: WindowId, PumpId: cur.NextPump() }
    workStart = (FrameWorkCounters.VirtualMounts, FrameWorkCounters.VirtualReuses,
      FrameWorkCounters.VirtualDiscards, FrameWorkCounters.ShapeCalls)
    Sink?.BeginPump(cur, context)
  }

  internal func Start() FrameProfilePoint {
    let cur = FrameRecorder.Current
    if cur == nil && !enabled && Sink?.Active != true { return FrameProfilePoint{} }
    if cur != nil && traceId != cur.TraceId { BeginPump() }
    return FrameProfilePoint{ Ticks: Stopwatch.GetTimestamp(), Bytes: GC.GetAllocatedBytesForCurrentThread(),
      PauseTicks: GC.GetTotalPauseDuration().Ticks }
  }

  internal func BeginFrameTrace() { if FrameRecorder.Current != nil { frameStart = Start() } }

  internal func Record(stage FrameProfileStage, start FrameProfilePoint, result int32 = 0) {
    if !Active { return }
    let end = Start()
    if enabled {
      add(stage, end.Ticks - start.Ticks, end.Bytes - start.Bytes, 1, end.PauseTicks - start.PauseTicks)
    }
    RecordTrace(stage, start, end, result)
    Sink?.Record(stage, start, end, result)
  }

  internal func RecordTrace(stage FrameProfileStage, start FrameProfilePoint,
    end FrameProfilePoint, result int32 = 0, cellType Type? = nil) {
    guard let cur = FrameRecorder.Current && traceId == cur.TraceId else { return }
    let pt = (stage == FrameProfileStage.Frame || stage == FrameProfileStage.Events)
      && frameStart.Ticks > 0L ? frameStart : start
    cur.Duration(uint64(int32(stage)), 0uL, context, pt.Ticks, end.Ticks, end.Bytes - pt.Bytes,
      result, source: stage == FrameProfileStage.Paint ? "target.render" : "cpu.phase",
      gcPauseTicks: Math.Max(0L, end.PauseTicks - pt.PauseTicks), name: cellType?.Name)
  }

  internal func RecordStyleResolveNodes(nodes int64) { if enabled { styleNodes += nodes } }

  internal func RecordReconcileSplit(start FrameProfilePoint, buildTicks int64, buildBytes int64,
    buildCalls int64, resolveTicks int64, resolveBytes int64, resolveCalls int64) {
    if !Active { return }
    let end = Start()
    let (dt, db) = (end.Ticks - start.Ticks, end.Bytes - start.Bytes)
    let (diffT, diffB) = (Math.Max(0L, dt - buildTicks - resolveTicks),
      Math.Max(0L, db - buildBytes - resolveBytes))
    if enabled {
      add(FrameProfileStage.Reconcile, dt, db, 1, end.PauseTicks - start.PauseTicks)
      add(FrameProfileStage.Build, buildTicks, buildBytes, buildCalls)
      add(FrameProfileStage.StyleResolve, resolveTicks, resolveBytes, resolveCalls)
      add(FrameProfileStage.Diff, diffT, diffB, 1)
    }
    RecordTrace(FrameProfileStage.Reconcile, start, end)
    if let s = Sink {
      s.Record(FrameProfileStage.Reconcile, start, end, 0)
      s.RecordDerived(FrameProfileStage.Build, buildTicks, buildBytes)
      s.RecordDerived(FrameProfileStage.StyleResolve, resolveTicks, resolveBytes)
      s.RecordDerived(FrameProfileStage.Diff, diffT, diffB)
    }
  }

  private func add(stage FrameProfileStage, ticks int64, bytes int64,
    calls int64, pauseTicks int64? = nil) {
    let t = totalsOrCreate()[int32(stage)]
    t.Ticks += ticks
    t.FrameTicks += ticks
    t.Bytes += bytes
    t.Calls += calls
    if let pause = pauseTicks {
      t.GcMeasured = true
      let p = Math.Max(0L, pause)
      t.PauseTicks += p
      let pSw = int64(float64(p) * float64(Stopwatch.Frequency) / float64(TimeSpan.TicksPerSecond))
      t.GcExclusive += Math.Max(0L, ticks - pSw)
      if stage == FrameProfileStage.Frame && pause >= 20000L { t.PauseFrames++ }
    }
  }

  private func emitWork(cur FrameRecorder, i int32, delta int64, t int64) ->
    cur.Counter(workNames[i], "cpu.work", uint64(delta), t, unit: "count", context: context)

  internal func EndFrame(start FrameProfilePoint, didRender bool, deferred bool = false) {
    if !enabled && FrameRecorder.Current == nil { return }
    Record(FrameProfileStage.Frame, start, didRender ? 1 : (deferred ? 2 : 0))
    if let cur = FrameRecorder.Current && traceId == cur.TraceId {
      let t = Stopwatch.GetTimestamp()
      emitWork(cur, 0, FrameWorkCounters.VirtualMounts - workStart.Item1, t)
      emitWork(cur, 1, FrameWorkCounters.VirtualReuses - workStart.Item2, t)
      emitWork(cur, 2, FrameWorkCounters.VirtualDiscards - workStart.Item3, t)
      emitWork(cur, 3, FrameWorkCounters.ShapeCalls - workStart.Item4, t)
    }
    if !enabled { return }
    if warmup > 0 {
      warmup--
      reset()
      return
    }
    for t in totalsOrCreate() {
      t.Samples[frames] = t.FrameTicks
      t.FrameTicks = 0L
    }
    frames++
    if didRender { rendered++ }
    if frames >= 240 {
      report()
      reset()
    }
  }

  private func writeRow(sb StringBuilder, hdr string, val Func[int32, string]) {
    sb.Clear().Append(hdr).Append(val(0))
    for i in 1 ... stageNames.Length { sb.Append(" ").Append(stageNames[i]).Append("=").Append(val(i)) }
    Console.WriteLine(sb.ToString())
  }

  private func fmtMs(ticks float64) string ->
    (ticks * 1000.0 / float64(Stopwatch.Frequency)).ToString("F3")

  private func report() {
    let v = totalsOrCreate()
    let c = (s FrameProfileStage) -> v[int32(s)].Calls
    let (sty, f) = (c(FrameProfileStage.StyleResolve), float64(frames))
    let perF = (x int64) -> frames == 0 ? "0.00" : (float64(x) / f).ToString("F2")
    Console.WriteLine("[goo.profile] frames=$frames rendered=$rendered "
      + "calls(reconcile/build/diff/layout/paint)="
      + "${c(FrameProfileStage.Reconcile)}/${c(FrameProfileStage.Build)}/"
      + "${c(FrameProfileStage.Diff)}/${c(FrameProfileStage.Layout)}/${c(FrameProfileStage.Paint)}")
    Console.WriteLine("[goo.profile.reconcile_style] total(entry/node)=$sty/$styleNodes "
      + "per_frame(entry/node)=${perF(sty)}/${perF(styleNodes)}")
    let sb = StringBuilder()
    writeRow(sb, "[goo.profile.time_ms/frame] total=",
      i -> frames == 0 ? "0.000" : fmtMs(float64(v[i].Ticks) / f))
    for i in 0 ... v.Length {
      let t = v[i]
      Array.Sort(t.Samples, 0, frames)
      let p50 = fmtMs(float64(t.Samples[(frames - 1) / 2]))
      let p99 = fmtMs(float64(t.Samples[int32(Math.Ceiling(f * 0.99)) - 1]))
      let (mx, nm) = (fmtMs(float64(t.Samples[frames - 1])), stageNames[i])
      Console.WriteLine("[goo.profile.tail_ms/frame] phase=$nm window=$frames p50=$p50 p99=$p99 max=$mx")
      if t.GcMeasured {
        let pMs = (float64(t.PauseTicks) / 10000.0).ToString("F3")
        Console.WriteLine("[goo.profile.gc] phase=$nm process_pause_ms=$pMs "
          + "gc_exclusive_ms/frame=${fmtMs(float64(t.GcExclusive) / f)} "
          + "frames_pause_ge_2ms=${t.PauseFrames}")
      }
    }
    writeRow(sb, "[goo.profile.alloc_B/frame] total=",
      i -> (frames == 0 ? 0L : v[i].Bytes / int64(frames)).ToString())
    ReportExtra?.Invoke()
  }

  private func reset() {
    frames = 0
    rendered = 0
    styleNodes = 0L
    totals = nil
  }

  private func totalsOrCreate() []WinSubProfileTotal {
    if let vals = totals { return vals }
    let vals = [int32(FrameProfileStage.Count)]WinSubProfileTotal
    for i in 0 ... vals.Length { vals[i] = WinSubProfileTotal() }
    totals = vals
    return vals
  }
}

package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Diagnostics.Tracing
import System.Globalization
import System.IO
import System.Runtime.CompilerServices
import System.Threading

internal enum FrameTraceKind {
  Duration; Instant; Counter; ResourceBaseline; ResourceLifecycle; Metadata; Gap; End
}

internal data struct FrameTraceContext {
  internal var WindowId string?
  internal var PumpId uint64
  internal var FrameId uint64
  internal var SubmissionId uint64
  internal var SceneVersion uint64
  internal var DeviceId uint64
  internal var DeviceGeneration uint64
  internal var Generation uint64
  internal var ImageIndex uint32?
}

internal data struct FrameTraceRecord {
  internal var Seq int64
  internal var Kind FrameTraceKind
  internal var Ticks int64
  internal var EndTicks int64
  internal var ThreadId int32?
  internal var Context FrameTraceContext
  internal var EventId uint64
  internal var Category uint64
  internal var ResourceId uint64
  internal var ParentId uint64
  internal var ResourceGeneration uint64
  internal var ResourceKind int32?
  internal var OwnerKind int32?
  internal var Result int32
  internal var AllocatedBytes int64?
  internal var GcPauseTicks int64?
  internal var Value0 uint64?
  internal var Value1 uint64?
  internal var GpuElapsedNs uint64?
  internal var PayloadBytes uint64?
  internal var RequirementBytes uint64?
  internal var PlacementBytes uint64?
  internal var BlockBytes uint64?
  internal var X int32?
  internal var Y int32?
  internal var Width int32?
  internal var Height int32?
  internal var MemoryType int32?
  internal var HeapIndex int32?
  internal var HeapFlags uint64?
  internal var Dedicated bool?
  internal var SampleTicks int64?
  internal var GcIndex int64?
  internal var Source string?
  internal var Validity string?
  internal var Name string?
  internal var Unit string?
}

internal interface IProfiledManagedResource {
  prop ProfileIdentity FrameResourceIdentity? { get; set }
}

internal sealed class FrameResourceIdentity(traceId string, value uint64) {
  internal let TraceId string = traceId
  internal let Value uint64 = value
  internal var PayloadBytes uint64?
  internal var Width int32?
  internal var Height int32?
}

private data struct WinSubNativeKey(Device uint64, Kind FrameResourceKind, Handle uint64)
private data struct WinSubGpuKey(Device uint64, Gen uint64, Sub uint64, Ev uint64)

internal sealed class FrameRecorder {
  internal const DefaultBufferBytes int32 = 16 * 1024 * 1024
  internal const MaxBatchBytes int32 = 256 * 1024
  internal const RecordBudgetBytes int32 = 512
  internal const WireRecordBudgetBytes int32 = 4096
  private const MaxIds int32 = 8192

  private let gate object = Object()
  private let records []FrameTraceRecord
  private let wake AutoResetEvent = AutoResetEvent(false)
  private let nativeRes Dictionary[WinSubNativeKey, uint64] = Dictionary[WinSubNativeKey, uint64]()
  private let pendingGpu Dictionary[WinSubGpuKey, FrameTraceRecord] =
    Dictionary[WinSubGpuKey, FrameTraceRecord]()
  private let resRecords HashSet[uint64] = HashSet[uint64]()
  internal let TraceId string = Guid.NewGuid().ToString("N")
  internal let Origin int64 = Stopwatch.GetTimestamp()
  internal let StartedUtc string = DateTime.UtcNow.ToString("O")
  internal let BufferBytes int32
  private var owner Guid
  private var head int32
  private var count int32
  private var nextSeq int64
  private var pumpId int64
  private var lost int64
  private var dropped int64
  private var complete bool
  private var partial bool
  private var delivered int64
  private var acked int64
  private var stopping int32
  private var resId int64
  private var baseVer int64
  private var managedCount int32
  private var allocCapture WinSubAllocCapture?

  shared {
    private var current FrameRecorder?
    private let gcCountNames []string = []string{
      "gc.gen0.collections", "gc.gen1.collections", "gc.gen2.collections" }
    private let gcSizeNames []string = []string{
      "gc.gen0.size.last_gc", "gc.gen1.size.last_gc", "gc.gen2.size.last_gc",
      "gc.loh.size.last_gc", "gc.poh.size.last_gc" }

    internal prop Current FrameRecorder? { get -> Volatile.Read(&current) }

    internal func Start(client Guid, bufferBytes int32) FrameRecorder? {
      lock typeof(FrameRecorder) {
        if let cur = Current {
          if cur.owner != Guid.Empty { return nil }
          cur.owner = client
          return cur
        }
        let created = FrameRecorder(client, bufferBytes)
        Volatile.Write(&current, created)
        return created
      }
    }
  }

  private init(client Guid, bufferBytes int32) {
    owner = client
    BufferBytes = Math.Clamp(bufferBytes, 64 * 1024, DefaultBufferBytes)
    records = [BufferBytes / RecordBudgetBytes]FrameTraceRecord
    Publish(FrameTraceRecord{ Kind: FrameTraceKind.Metadata, Name: "cpu.stopwatch", Source: "Stopwatch",
      Validity: "available", Value0: uint64(Stopwatch.Frequency) })
    let w = Thread(sampleLoop)
    w.IsBackground = true
    w.Start()
  }

  private prop isCur bool { get -> Object.ReferenceEquals(Current, this) }
  private func now() int64 -> Stopwatch.GetTimestamp()
  private func rel() int64 -> now() - Origin
  private func tid() int32 -> Environment.CurrentManagedThreadId
  internal prop BaselineVersion int64 { get -> Volatile.Read(&baseVer) }
  internal prop AcceptsGpu bool { get -> !Volatile.Read(&complete) }
  internal func Owns(client Guid) bool -> owner == client
  internal func NextPump() uint64 -> uint64(Interlocked.Increment(&pumpId))
  internal func ResourceIdentity() uint64 -> uint64(Interlocked.Increment(&resId))
  internal func NeedsResourceBaseline(id uint64) bool { lock gate { return !resRecords.Contains(id) } }
  internal func HasAllocationSamples(typeName string) bool -> allocCapture?.HasSampledType(typeName) ?? false

  internal func Duration(eventId uint64, category uint64, context FrameTraceContext, start int64,
    end int64, bytes int64? = nil, result int32 = 0, source string? = nil,
    gcPauseTicks int64? = nil, name string? = nil) {
    if start < Origin || end < start || !isCur { return }
    Publish(FrameTraceRecord{ Kind: FrameTraceKind.Duration, Ticks: start - Origin, EndTicks: end - Origin,
      ThreadId: tid(), Context: context, EventId: eventId, Category: category,
      AllocatedBytes: bytes, GcPauseTicks: gcPauseTicks, Result: result, Name: name, Source: source })
  }

  internal func Instant(eventId uint64, category uint64, context FrameTraceContext,
    result int32 = 0, value0 uint64? = nil, value1 uint64? = nil, source string? = nil) {
    if !isCur { return }
    Publish(FrameTraceRecord{ Kind: FrameTraceKind.Instant, Ticks: rel(), ThreadId: tid(), Context: context,
      EventId: eventId, Category: category, Result: result, Value0: value0, Value1: value1, Source: source })
  }

  internal func Counter(name string, source string, value uint64?, ticks int64, validity string = "available",
    gcIndex int64? = nil, unit string = "bytes", context FrameTraceContext? = nil) {
    let dt = ticks - Origin
    Publish(FrameTraceRecord{ Kind: FrameTraceKind.Counter, Ticks: dt, Context: context ?? FrameTraceContext{},
      EventId: VulkanDiagnosticEventIds.LiveMemory, Category: VulkanDiagnosticCategories.Runtime,
      ThreadId: tid(), Name: name, Source: source, Value0: value,
      SampleTicks: dt, GcIndex: gcIndex, Validity: validity, Unit: unit })
  }

  internal func Publish(value FrameTraceRecord) {
    lock gate {
      if complete || (stopping != 0 && value.Kind != FrameTraceKind.Counter) { return }
      flushGap()
      if count >= records.Length - 2 {
        lost++
        return
      }
      put(value)
      if value.ResourceId == 0uL { return }
      let ev = value.EventId
      let rm = value.Kind == FrameTraceKind.ResourceLifecycle && (ev == VulkanDiagnosticEventIds.ResourceEvict
        || ev == VulkanDiagnosticEventIds.PipelineDestroy || ev == VulkanDiagnosticEventIds.SwapchainDestroy)
      if rm { resRecords.Remove(value.ResourceId) } else { resRecords.Add(value.ResourceId) }
    }
  }

  private func put(v FrameTraceRecord) {
    nextSeq++
    var r = v
    r.Seq = nextSeq
    records[(head + count) % records.Length] = r
    count++
  }

  private func putGap() {
    let m = lost
    lost = 0L
    dropped += m
    put(FrameTraceRecord{ Kind: FrameTraceKind.Gap, Ticks: rel(), Value0: uint64(m),
      Validity: "unknown-after-gap" })
  }

  private func flushGap() {
    if count >= records.Length - 2 || lost == 0L { return }
    baseVer++
    resRecords.Clear()
    putGap()
  }

  internal func Stop(isPartial bool) {
    lock typeof(FrameRecorder) {
      lock gate {
        if complete || stopping != 0 { return }
        if isCur {
          Instant(VulkanDiagnosticEventIds.None, VulkanDiagnosticCategories.Runtime,
            FrameTraceContext{}, source: "recording.stop")
          Volatile.Write(&current, nil)
        }
        partial = isPartial
        Volatile.Write(&stopping, 1)
        wake.Set()
      }
    }
  }

  internal func Read(afterSeq int64, maxRecords int32, out nextSeq int64,
    out more bool, out state string, out droppedCount int64) []FrameTraceRecord {
    lock gate {
      WinSubArg(afterSeq >= acked && afterSeq <= delivered, "afterSeq",
        "afterSeq must acknowledge a previously delivered sequence.")
      acked = afterSeq
      while count > 0 && records[head].Seq <= afterSeq {
        records[head] = FrameTraceRecord{}
        head = (head + 1) % records.Length
        count--
      }
      if !complete { flushGap() }
      let len = Math.Min(count, maxRecords)
      let res = [len]FrameTraceRecord
      for i in 0 ... len { res[i] = records[(head + i) % records.Length] }
      nextSeq = len > 0 ? res[len - 1].Seq : afterSeq
      delivered = Math.Max(delivered, nextSeq)
      more = count > maxRecords
      state = complete ? (partial ? "Partial" : "Complete") : (stopping != 0 ? "Stopping" : "Recording")
      droppedCount = dropped + (complete ? 0L : lost)
      return res
    }
  }

  private func sampleLoop() {
    try {
      var nextProc = 0L
      while true {
        sampleManaged()
        let (t, stop) = (now(), Volatile.Read(&stopping) != 0)
        if t >= nextProc || stop {
          sampleProcess()
          nextProc = t + Stopwatch.Frequency / 2L
        }
        if stop {
          let dl = now() + Stopwatch.Frequency / 2L
          while now() < dl {
            var hasGpu = false
            lock gate { hasGpu = pendingGpu.Count > 0 }
            if !hasGpu { break }
            wake.WaitOne(10)
          }
          break
        }
        wake.WaitOne(100)
      }
    } catch (_ Exception) { Stop(true) }
    finally {
      allocCapture?.Dispose()
      lock gate {
        if !complete {
          for p in pendingGpu.Values {
            var r = p
            r.Ticks = rel()
            Publish(r)
          }
          pendingGpu.Clear()
          complete = true
          if lost > 0L { putGap() }
          put(FrameTraceRecord{ Kind: FrameTraceKind.End, Ticks: rel(),
            Validity: partial ? "partial" : "complete" })
        }
      }
      wake.Dispose()
    }
  }

  private func sampleManaged() {
    let t = now()
    let emit = (n string, s string, v uint64) -> Counter(n, s, v, t)
    Counter("gc.pause.total", "GC.GetTotalPauseDuration", uint64(GC.GetTotalPauseDuration().Ticks), t,
      unit: "100ns")
    emit("managed.allocated.total", "GC.GetTotalAllocatedBytes(false)", uint64(GC.GetTotalAllocatedBytes(false)))
    emit("managed.heap.estimate", "GC.GetTotalMemory(false)", uint64(GC.GetTotalMemory(false)))
    let info = GC.GetGCMemoryInfo()
    let known = info.Index != 0L
    let (idx, val) = (known ? cast[int64?](info.Index) : nil, known ? "last-gc" : "unavailable")
    let gc = (n string, v int64) ->
      Counter("managed.$n.last_gc", "GC.GetGCMemoryInfo", known ? uint64(v) : nil, t, val, idx)
    gc("heap", info.HeapSizeBytes)
    gc("committed", info.TotalCommittedBytes)
    gc("fragmented", info.FragmentedBytes)
    for g in 0 ... 3 {
      Counter(gcCountNames[g], "GC.CollectionCount", uint64(GC.CollectionCount(g)), t,
        "observed-total", idx, "count")
    }
    let gens = info.GenerationInfo
    for g in 0 ... 5 {
      Counter(gcSizeNames[g], "GC.GetGCMemoryInfo.GenerationInfo",
        known && g < gens.Length ? uint64(gens[g].SizeAfterBytes) : nil, t, val, idx)
    }
    emit("profiler.buffer.budget", "recorder", uint64(BufferBytes))
    emit("profiler.record.storage", "Unsafe.SizeOf(FrameTraceRecord)",
      uint64(Unsafe.SizeOf[FrameTraceRecord]()) * uint64(records.Length))
    let meta = (n string, v int32) -> Counter("profiler.metadata.$n", "recorder", uint64(v), t, unit: "count")
    lock gate {
      meta("managed.registered", managedCount)
      meta("native.entries", nativeRes.Count)
      meta("resource.entries", resRecords.Count)
      meta("gpu.entries", pendingGpu.Count)
      meta("gpu.capacity", pendingGpu.EnsureCapacity(0))
    }
  }

  private func sampleProcess() {
    let t = now()
    let avail = (n string, s string, v uint64?) -> Counter(n, s, v, t, v != nil ? "available" : "unavailable")
    if OperatingSystem.IsLinux() {
      var (rss, pss) = (cast[uint64?](nil), cast[uint64?](nil))
      try {
        for line in File.ReadAllLines("/proc/self/smaps_rollup") {
          if line.StartsWith("Rss:", StringComparison.Ordinal) { rss = rollupBytes(line) }
          else if line.StartsWith("Pss:", StringComparison.Ordinal) { pss = rollupBytes(line) }
        }
      } catch (e Exception) when (e is IOException || e is UnauthorizedAccessException) {
        rss = nil
        pss = nil
      }
      avail("process.rss", "/proc/self/smaps_rollup:Rss", rss)
      avail("process.pss", "/proc/self/smaps_rollup:Pss", pss)
      return
    }
    if OperatingSystem.IsMacOS() {
      let rss = Environment.WorkingSet
      avail("process.rss", "Environment.WorkingSet", rss > 0L ? uint64(rss) : nil)
    } else {
      using let p = Process.GetCurrentProcess()
      Counter("process.working_set", "Process.WorkingSet64", uint64(p.WorkingSet64), t)
    }
    Counter("process.pss", "unsupported", nil, t, "unavailable")
  }

  private func rollupBytes(line string) uint64? {
    let f = line.Split(' ', StringSplitOptions.RemoveEmptyEntries)
    return f.Length == 3 && f[2] == "kB"
      && UInt64.TryParse(f[1], NumberStyles.None, CultureInfo.InvariantCulture, out var kib)
      && kib <= uint64.MaxValue / 1024uL ? kib * 1024uL : nil
  }

  internal func AddGpuStage(context FrameTraceContext, eventId uint64) {
    lock gate {
      if complete { return }
      if pendingGpu.Count >= MaxIds {
        lost++
        return
      }
      let key = WinSubGpuKey(context.DeviceId, context.DeviceGeneration, context.SubmissionId, eventId)
      pendingGpu[key] = FrameTraceRecord{ Kind: FrameTraceKind.Counter, Context: context, EventId: eventId,
        Category: VulkanDiagnosticCategories.Timing, Source: "vulkan.timestamp.elapsed",
        Validity: "unavailable", Unit: "ns" }
      Publish(FrameTraceRecord{ Kind: FrameTraceKind.Instant, Ticks: rel(), ThreadId: tid(), Context: context,
        EventId: eventId, Category: VulkanDiagnosticCategories.Timing, Source: "vulkan.timestamp.submitted" })
    }
  }

  internal func CompleteGpuStage(value FrameTraceRecord) {
    lock gate {
      if complete { return }
      let c = value.Context
      pendingGpu.Remove(WinSubGpuKey(c.DeviceId, c.DeviceGeneration, c.SubmissionId, value.EventId))
      Publish(value)
    }
  }

  internal func ManagedResource(value IProfiledManagedResource) uint64 -> ManagedResource(value, out var _)
  internal func ManagedResource(value IProfiledManagedResource, out created bool) uint64 ->
    ManagedIdentity(value, out created)?.Value ?? 0uL

  internal func ManagedIdentity(value IProfiledManagedResource, out created bool) FrameResourceIdentity? {
    created = false
    if !isCur { return nil }
    lock gate {
      if let found = value.ProfileIdentity && found.TraceId == TraceId { return found }
      if managedCount >= MaxIds {
        lost++
        return nil
      }
      let id = FrameResourceIdentity(TraceId, ResourceIdentity())
      value.ProfileIdentity = id
      managedCount++
      created = true
      return id
    }
  }

  internal func ReleaseManagedResource(value IProfiledManagedResource) {
    lock gate {
      if let found = value.ProfileIdentity && found.TraceId == TraceId {
        value.ProfileIdentity = nil
        managedCount--
      }
    }
  }

  internal func NativeResource(kind FrameResourceKind, device uint64,
    handle uint64, remove bool = false) uint64 {
    if handle == 0uL || !isCur { return 0uL }
    lock gate {
      let key = WinSubNativeKey(device, kind, handle)
      if nativeRes.TryGetValue(key, out var id) {
        if remove { nativeRes.Remove(key) }
        return id
      }
      if nativeRes.Count >= MaxIds {
        lost++
        return 0uL
      }
      let created = ResourceIdentity()
      if !remove { nativeRes.Add(key, created) }
      return created
    }
  }

  internal func Resource(kind FrameResourceKind, id uint64, eventId uint64, source string,
    name string? = nil, bytes uint64? = nil, width int32? = nil, height int32? = nil,
    device uint64 = 0uL, parent uint64 = 0uL, baseline bool = false, result int32 = 0,
    deviceGeneration uint64 = 0uL, submission uint64 = 0uL) {
    if !isCur || id == 0uL || (baseline && !NeedsResourceBaseline(id)) { return }
    let ticks = rel()
    if let label = name {
      let b = Path.GetFileName(label)
      Publish(FrameTraceRecord{ Kind: FrameTraceKind.Metadata, Ticks: ticks, ResourceId: id,
        ResourceGeneration: 1uL, ResourceKind: int32(kind), Name: WinSubCapStr(b, 128),
        Source: "resource.name", Validity: "available" })
    }
    Publish(FrameTraceRecord{
      Kind: baseline ? FrameTraceKind.ResourceBaseline : FrameTraceKind.ResourceLifecycle,
      Ticks: ticks, ThreadId: tid(), EventId: eventId,
      Context: FrameTraceContext{
        DeviceId: device, DeviceGeneration: deviceGeneration, SubmissionId: submission },
      Category: VulkanDiagnosticCategories.Resource, ResourceId: id, ParentId: parent,
      ResourceGeneration: 1uL, ResourceKind: int32(kind), PayloadBytes: bytes, Width: width, Height: height,
      Source: source, Validity: baseline ? "already-live" : "available", Result: result })
  }

  internal func ResourceDuration(kind FrameResourceKind, id uint64, source string, start int64,
    eventId uint64 = 0uL, bytes uint64? = nil, device uint64 = 0uL, result int32 = 0, end int64 = 0L) {
    if !isCur || start < Origin { return }
    Publish(FrameTraceRecord{ Kind: FrameTraceKind.Duration, Ticks: start - Origin,
      EndTicks: (end == 0L ? now() : end) - Origin, ThreadId: tid(),
      Context: FrameTraceContext{ DeviceId: device }, Category: VulkanDiagnosticCategories.Resource,
      EventId: eventId == 0uL ? VulkanDiagnosticEventIds.ResourceCreate : eventId,
      ResourceId: id, ResourceGeneration: id != 0uL ? 1uL : 0uL, ResourceKind: int32(kind),
      Source: source, PayloadBytes: bytes, Result: result, Validity: result == 0 ? "available" : "failed" })
  }

  internal func CaptureAllocations(seconds int32) {
    if AppContext.TryGetSwitch("System.Diagnostics.Tracing.EventSource.IsSupported", out var ok) && !ok {
      Counter("allocation.samples", "unavailable: EventSourceSupport is off", nil, now(), "unavailable",
        unit: "samples")
      return
    }
    allocCapture = WinSubAllocCapture(this, Math.Clamp(seconds, 2, 60))
  }
}

private sealed class WinSubAllocCapture : EventListener {
  private let gate object = Object()
  private let samples Dictionary[string, (uint64, uint64)] = Dictionary[string, (uint64, uint64)]()
  private var runtimeSource EventSource?
  private var ready int32
  private var recorder FrameRecorder?
  private var timer Timer?
  private var untracked uint64
  private var totalSamples uint64
  private var totalBytes uint64
  private let deadline int64

  internal init(owner FrameRecorder, seconds int32) {
    deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * int64(seconds)
    recorder = owner
    Volatile.Write(&ready, 1)
    if let src = runtimeSource { EnableEvents(src, EventLevel.Verbose, EventKeywords(1)) }
    timer = Timer(_ -> Dispose(), nil, seconds * 1000, Timeout.Infinite)
  }

  internal func HasSampledType(typeName string) bool {
    if Volatile.Read(&ready) == 0 { return false }
    lock gate { return totalSamples > 0uL && samples.ContainsKey(typeName) }
  }

  protected override func OnEventSourceCreated(source EventSource) {
    if source.Name != "Microsoft-Windows-DotNETRuntime" { return }
    runtimeSource = source
    if Volatile.Read(&ready) != 0 { EnableEvents(source, EventLevel.Verbose, EventKeywords(1)) }
  }

  protected override func OnEventWritten(e EventWrittenEventArgs) {
    if Volatile.Read(&ready) == 0 || recorder == nil || Stopwatch.GetTimestamp() > deadline
      || e.EventName != "GCAllocationTick_V4" { return }
    guard let payload = e.Payload, let names = e.PayloadNames else { return }
    var (name, bytes) = (cast[string?](nil), 0uL)
    for i in 0 ... names.Count {
      if names[i] == "TypeName" { name = payload[i] as string }
      else if names[i] == "AllocationAmount64" { bytes = Convert.ToUInt64(payload[i]) }
    }
    lock gate {
      if recorder == nil { return }
      totalSamples++
      totalBytes += bytes
      if String.IsNullOrWhiteSpace(name) || name == "NULL" { untracked++ }
      else if samples.TryGetValue(name, out var v) { samples[name] = (v.Item1 + bytes, v.Item2 + 1uL) }
      else if samples.Count < 500 { samples.Add(name, (bytes, 1uL)) }
      else { untracked++ }
    }
  }

  public override func Dispose() {
    lock gate {
      if let owner = recorder {
        recorder = nil
        let t = Stopwatch.GetTimestamp()
        let emit = (n string, s string, v0 uint64, v1 uint64) -> owner.Publish(FrameTraceRecord{
          Kind: FrameTraceKind.Counter, Ticks: t - owner.Origin, Name: n, Source: s,
          Unit: "samples", Validity: "sampled-not-exact", Value0: v0, Value1: v1 })
        emit("allocation.samples", "GCAllocationTick_V4 aggregate samples", totalSamples, totalBytes)
        if totalSamples > 0uL && samples.Count == 0 {
          owner.Counter("allocation.types", "unavailable: runtime allocation events contain no type names",
            nil, t, "unavailable", unit: "samples")
        }
        for p in samples { emit(p.Key, "GCAllocationTick_V4 samples", p.Value.Item2, p.Value.Item1) }
        owner.Counter("allocation.untracked.samples", "unavailable type name or 500-type bound",
          untracked, t, unit: "samples")
        samples.Clear()
      }
    }
    timer?.Dispose()
    base.Dispose()
  }
}

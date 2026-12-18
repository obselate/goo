package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Runtime.InteropServices
import System.Text
import System.Text.Json
import System.Threading

private sealed class DiagnosticRing[T] {
  private let items []T
  private var writes int64
  private var dropped int64

  internal init(capacity int32) { items = [capacity]T }
  internal prop WriteCount int64 { get -> Interlocked.Read(in writes) }
  internal prop Dropped int64 { get -> Interlocked.Read(in dropped) }

  internal func Claim(out idx int64) int32 {
    idx = Interlocked.Increment(ref writes) - 1L
    if idx < 0L { return -1 }
    if idx >= int64(items.Length) { Interlocked.Increment(ref dropped) }
    return int32(idx % int64(items.Length))
  }

  internal func Write(value T) {
    let slot = Claim(out _)
    if slot >= 0 { items[slot] = value }
  }

  internal func Set(slot int32, value T) { items[slot] = value }

  internal func ForEach(visit Action[T]) {
    let total = WriteCount
    var i = Math.Max(0L, total - int64(items.Length))
    while i < total { visit(items[int32(i++ % int64(items.Length))]) }
  }
}

private data struct TraceRec(
  run uint64, workload uint64, process uint64, window uint64, frame uint64, sample uint64,
  queue uint64, submission uint64, fence uint64, query uint64, eventId uint64, category uint64,
  severity uint64, result int32, value0 uint64, value1 uint64, reqW uint32, reqH uint32) { }

private data struct ResultRec(
  ordinal uint64, eventId uint64, cls uint32, frame uint64, queue uint64,
  submission uint64, fence uint64, result int32) { }

private data struct ValRec(
  severity uint32, types uint32, messageId int32, hash uint32, len uint32, off uint32, trunc uint32) { }

private data struct AtlasContrib(Id uint64, Count uint64, Bytes uint64, Live uint64) { }

internal unsafe sealed class VulkanDiagnostics {
  private const ValTextCap int32 = 512
  private const FatalNameCap int32 = 256
  private const WriterOpen int32 = 0
  private const WriterFreezing int32 = 1
  private const WriterFrozen int32 = 2
  private const WriterSealing int32 = 3
  private const WriterSealed int32 = 4

  private let trace DiagnosticRing[TraceRec] = DiagnosticRing[TraceRec](4096)
  private let results DiagnosticRing[ResultRec] = DiagnosticRing[ResultRec](128)
  private let validation DiagnosticRing[ValRec] = DiagnosticRing[ValRec](64)
  private let valText []uint8 = [64 * ValTextCap]uint8
  private let fatalDeviceName []uint8 = [FatalNameCap]uint8
  private let counterVals []uint64 = [int32(VulkanCounterId.Count)]uint64
  private let atlasGate object = Object()
  private let atlasContribs List[AtlasContrib] = List[AtlasContrib]()
  private var nextAtlasId uint64 = 1uL
  private var atlasTotals AtlasContrib
  private var validationErrors int64
  private var fatalCode int32
  private var fatalValue uint64
  private var fatalCaptured int32
  private var fatalTraceWrite int64
  private var fatalValWrite int64
  private var fatalResWrite int64
  private var devInstApi uint32
  private var devDebugUtils uint32
  private var devInstExts uint32
  private var devPhysJson string = "\"physicalApiVersion\":0,\"driverVersion\":0,\"vendorId\":0,"
    + "\"deviceId\":0,\"deviceType\":0,\"timelineSemaphore\":0,\"synchronization2\":0,\"dynamicRendering\":0"
  private var devExts uint32
  private var wsiJson string = "\"window\":0,\"surface\":0,\"swapchain\":0,\"frame\":0,\"generation\":0"
  private var resJson string = "\"heapBudgetAvailable\":0,\"heapBudgetSampleCurrent\":0,"
    + "\"heapBudget\":null,\"driverHeapUsage\":null,\"heapAllocated\":0,\"retiredBytes\":0,\"liveObjects\":0"
  private var subJson string = "\"lastSubmission\":0,\"lastQueue\":0,\"lastFence\":0"
  private var fatalLastResEvt uint64
  private var fatalLastRes int32
  private var fatalCounters VulkanDiagnosticCounterSnapshot
  private var writerState int32 = WriterOpen
  private var activeWriters int32
  private var originTicks uint64
  private var originFreq uint64
  private var liveFirstJson string?
  private var liveTeardownJson string?
  private var liveFirstClaimed int32
  private var liveTeardownClaimed int32

  shared {
    private var openOriginTicks uint64
    private var openOriginFreq uint64
    internal var Enabled bool
    internal var StartupReportPath string?
    internal var StartupReportEnabled bool

    internal func ConfigureStartupReport(path string?) {
      StartupReportPath = path
      Volatile.Write(ref StartupReportEnabled, path != nil)
    }

    func Create(enabled bool) VulkanDiagnostics? {
      if !enabled { return nil }
      let c = VulkanDiagnostics()
      if c.originTicks != 0uL {
        c.RecordSimple(VulkanDiagnosticEventIds.StartupOrigin, VulkanDiagnosticCategories.Runtime,
          v0: c.originFreq, v1: c.originTicks)
      }
      return c
    }

    internal func BindOpenOrigin(ticks uint64) {
      if ticks == 0uL { return }
      if openOriginFreq == 0uL { openOriginFreq = uint64(Stopwatch.Frequency) }
      Interlocked.Exchange(ref openOriginTicks, ticks)
    }
  }

  internal prop ValidationErrorCount int64 { get -> Interlocked.Read(in validationErrors) }
  internal prop IsSealed bool { get -> Volatile.Read(in writerState) == WriterSealed }
  internal prop FatalCaptured bool { get -> Volatile.Read(in fatalCaptured) != 0 }
  internal prop OriginTicks uint64 { get -> originTicks }
  internal prop Counters VulkanDiagnosticCounterSnapshot { get -> SnapshotCounters() }

  internal init() {
    originTicks = Interlocked.Exchange(ref openOriginTicks, 0uL)
    originFreq = openOriginFreq
  }

  private func SnapshotCounters() VulkanDiagnosticCounterSnapshot {
    let copy = [counterVals.Length]uint64
    for i in 0 ... counterVals.Length { copy[i] = Interlocked.Read(in counterVals[i]) }
    return VulkanDiagnosticCounterSnapshot(copy)
  }

  private func AddRaw(id VulkanCounterId, delta uint64) { Interlocked.Add(ref counterVals[int32(id)], delta) }
  private func SetRaw(id VulkanCounterId, v uint64) { Interlocked.Exchange(ref counterVals[int32(id)], v) }
  private func U64(v int32) uint64 -> v < 0 ? 0uL : uint64(v)
  private func U64(v int64) uint64 -> v < 0L ? 0uL : uint64(v)

  private func EnterWriter() bool {
    if Volatile.Read(in writerState) != WriterOpen { return false }
    Interlocked.Increment(ref activeWriters)
    if Volatile.Read(in writerState) == WriterOpen { return true }
    Interlocked.Decrement(ref activeWriters)
    return false
  }

  private func WithWriter(body Action) {
    if !EnterWriter() { return }
    try { body() } finally { Interlocked.Decrement(ref activeWriters) }
  }

  private func WaitForWriters() {
    var spinner = SpinWait()
    while Volatile.Read(in activeWriters) != 0 { spinner.SpinOnce() }
  }

  private func WriteTrace(
    evt uint64, cat uint64, sev uint64 = 0uL, res int32 = 0, v0 uint64 = 0uL, v1 uint64 = 0uL,
    win uint64 = 0uL, frame uint64 = 0uL, q uint64 = 0uL, sub uint64 = 0uL,
    fence uint64 = 0uL, query uint64 = 0uL, reqW uint32 = 0u, reqH uint32 = 0u) ->
    trace.Write(TraceRec(0uL, 0uL, 0uL, win, frame, 0uL, q, sub, fence, query,
      evt, cat, sev, res, v0, v1, reqW, reqH))

  internal func Seal() bool {
    var spinner = SpinWait()
    while true {
      let s = Volatile.Read(in writerState)
      if s == WriterSealed { return true }
      if s == WriterFrozen && Interlocked.CompareExchange(ref writerState, WriterSealed, s) == s { return true }
      if s == WriterOpen && Interlocked.CompareExchange(ref writerState, WriterSealing, s) == s {
        WaitForWriters()
        if Interlocked.CompareExchange(ref writerState, WriterSealed, WriterSealing) == WriterSealing {
          return true
        }
      } else { spinner.SpinOnce() }
    }
  }

  internal func RecordSimple(
    evt uint64, cat uint64, sev uint64 = 0uL, res int32 = 0, v0 uint64 = 0uL, v1 uint64 = 0uL,
    win uint64 = 0uL, frame uint64 = 0uL, q uint64 = 0uL, sub uint64 = 0uL,
    query uint64 = 0uL, reqW uint32 = 0u, reqH uint32 = 0u) ->
    WithWriter(() -> WriteTrace(evt, cat, sev, res, v0, v1, win, frame, q, sub, 0uL, query, reqW, reqH))

  internal func Record(
    run uint64, workload uint64, process uint64, window uint64, frame uint64, sample uint64,
    queue uint64, submission uint64, fence uint64, query uint64, eventId uint64, category uint64,
    severity uint64, result int32, value0 uint64, value1 uint64,
    requestedWidth uint32 = 0u, requestedHeight uint32 = 0u) ->
    WithWriter(() -> trace.Write(TraceRec(
      run, workload, process, window, frame, sample, queue, submission, fence, query,
      eventId, category, severity, result, value0, value1, requestedWidth, requestedHeight)))

  internal func RecordStage(
    run uint64, workload uint64, process uint64, window uint64, frame uint64, sample uint64,
    queue uint64, submission uint64, fence uint64, eventId uint64, category uint64,
    startTicks uint64, endTicks uint64) ->
    Record(run, workload, process, window, frame, sample, queue, submission, fence,
      0uL, eventId, category, 0uL, 0, startTicks, endTicks)

  internal func CaptureLiveMemory(eventId uint64, ticks uint64) {
    let first = eventId == VulkanDiagnosticEventIds.FirstSuccessfulPresent
    if first {
      if Interlocked.CompareExchange(ref liveFirstClaimed, 1, 0) != 0 { return }
    } else if Interlocked.CompareExchange(ref liveTeardownClaimed, 1, 0) != 0 { return }
    var managed = 0uL
    var priv = 0uL
    var ws = 0uL
    vkIgnore(() -> {
      let total = GC.GetTotalMemory(false)
      if total > 0L { managed = uint64(total) }
    })
    vkIgnore(() -> {
      using let p = Process.GetCurrentProcess()
      p.Refresh()
      if p.PrivateMemorySize64 > 0L { priv = uint64(p.PrivateMemorySize64) }
      if p.WorkingSet64 > 0L { ws = uint64(p.WorkingSet64) }
    })
    WithWriter(() -> {
      if managed != 0uL { SetRaw(VulkanCounterId.ManagedAllocatedBytes, managed) }
      let s = SnapshotCounters()
      let t = ticks != 0uL ? ticks : uint64(Stopwatch.GetTimestamp())
      let devMem = s[VulkanCounterId.VulkanDeviceMemoryBytes]
      let line = "{\"kind\":\"live\",\"event\":$eventId,\"ticks\":$t,"
        + "\"originKind\":\"window_open\",\"originTicks\":$originTicks,\"frequency\":$originFreq,"
        + "\"managedAllocatedBytes\":$managed,\"privateBytes\":$priv,\"workingSetBytes\":$ws,"
        + "\"vulkanObjectCount\":${s[VulkanCounterId.VulkanObjectCount]},"
        + "\"vulkanDeviceMemoryBytes\":$devMem,\"heapAllocated\":$devMem,"
        + "\"driverHeapUsage\":${s[VulkanCounterId.DriverHeapUsage]},"
        + "\"heapBudget\":${s[VulkanCounterId.HeapBudget]},"
        + "\"allocatorBytes\":${s[VulkanCounterId.AllocatorBytes]},"
        + "\"cacheBytes\":${s[VulkanCounterId.CacheBytes]}}"
      if first { liveFirstJson = line } else { liveTeardownJson = line }
      WriteTrace(VulkanDiagnosticEventIds.LiveMemory, VulkanDiagnosticCategories.Timing, v0: managed, v1: ws)
    })
  }

  internal func RecordResult(eventId uint64, result int32) -> RecordResult(eventId, result, 0uL, 0uL, 0uL, 0uL)

  internal func RecordResult(
    eventId uint64, result int32, frame uint64, queue uint64, submission uint64, fence uint64) ->
    WithWriter(() -> {
      let cls = result == int32(VkConstants.VK_SUCCESS) ? 0u
        : (result == int32(VkConstants.VK_SUBOPTIMAL_KHR) ? 1u : 2u)
      let slot = results.Claim(out var writeIdx)
      if slot >= 0 {
        results.Set(slot, ResultRec(uint64(writeIdx), eventId, cls, frame, queue, submission, fence, result))
      }
      fatalLastResEvt = eventId
      fatalLastRes = result
      AddRaw(VulkanCounterId.ResultCount, 1uL)
      if cls == 2u { AddRaw(VulkanCounterId.ResultFailureCount, 1uL) }
      WriteTrace(eventId, VulkanDiagnosticCategories.Result, cls == 2u ? 1uL : 0uL, result,
        frame: frame, q: queue, sub: submission, fence: fence)
    })

  internal func CaptureInstanceFacts(apiVersion uint32, extensionCount uint32, debugUtilsAvailable uint32) ->
    WithWriter(() -> {
      devInstApi = apiVersion
      devInstExts = extensionCount
      devDebugUtils = debugUtilsAvailable
    })

  internal func CaptureDeviceFacts(
    apiVersion uint32, driverVersion uint32, vendorId uint32, deviceId uint32, deviceType int32,
    deviceName *int8, timelineSemaphore uint32, synchronization2 uint32, dynamicRendering uint32) {
    if !EnterWriter() { return }
    try {
      devPhysJson = "\"physicalApiVersion\":$apiVersion,\"driverVersion\":$driverVersion,"
        + "\"vendorId\":$vendorId,\"deviceId\":$deviceId,\"deviceType\":$deviceType,"
        + "\"timelineSemaphore\":$timelineSemaphore,\"synchronization2\":$synchronization2,"
        + "\"dynamicRendering\":$dynamicRendering"
      var i = 0
      while deviceName != nil && i < FatalNameCap && deviceName[i] != int8(0) {
        fatalDeviceName[i] = uint8(deviceName[i++])
      }
    } finally { Interlocked.Decrement(ref activeWriters) }
  }

  internal func CaptureWsiFacts(
    window uint64, surface uint64, swapchain uint64, frame uint64, generation uint64) ->
    WithWriter(() -> {
      wsiJson = "\"window\":$window,\"surface\":$surface,\"swapchain\":$swapchain,"
        + "\"frame\":$frame,\"generation\":$generation"
    })

  internal func CaptureResourceFacts(
    budgetAvail uint32, budgetCurr uint32, heapBudget uint64, driverUsage uint64,
    heapAllocated uint64, retiredBytes uint64, liveObjects uint64) ->
    WithWriter(() -> {
      resJson = "\"heapBudgetAvailable\":$budgetAvail,\"heapBudgetSampleCurrent\":$budgetCurr,"
        + "\"heapBudget\":${OptBudget(budgetAvail, heapBudget)},"
        + "\"driverHeapUsage\":${OptBudget(budgetAvail, driverUsage)},"
        + "\"heapAllocated\":$heapAllocated,\"retiredBytes\":$retiredBytes,\"liveObjects\":$liveObjects"
      SetRange(VulkanCounterId.HeapBudgetAvailable,
        []uint64{ uint64(budgetAvail), uint64(budgetCurr), heapBudget, driverUsage })
    })

  internal func CaptureSubmission(submission uint64, queue uint64, fence uint64) ->
    WithWriter(() -> { subJson = "\"lastSubmission\":$submission,\"lastQueue\":$queue,\"lastFence\":$fence" })

  internal func CaptureValidation(severity uint32, types uint32, messageId int32, message *int8) {
    if !EnterWriter() { return }
    try {
      let slot = validation.Claim(out _)
      if slot < 0 { return }
      var len = 0u
      var hash = 2166136261u
      while message != nil && len < uint32(ValTextCap) && message[len] != int8(0) {
        let v = uint8(message[len])
        valText[slot * ValTextCap + int32(len++)] = v
        hash = (hash ^ uint32(v)) * 16777619u
      }
      validation.Set(slot, ValRec(severity, types, messageId, hash, len,
        uint32(slot * ValTextCap), len == uint32(ValTextCap) ? 1u : 0u))
      let isErr = (severity & uint32(VkConstants.VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT)) != 0u
      if isErr {
        Interlocked.Increment(ref validationErrors)
        AddRaw(VulkanCounterId.ValidationErrorCount, 1uL)
      }
      WriteTrace(VulkanDiagnosticEventIds.ValidationMessage, VulkanDiagnosticCategories.Validation,
        isErr ? 1uL : 0uL, messageId, uint64(hash), uint64(len))
    } finally { Interlocked.Decrement(ref activeWriters) }
  }

  internal func CaptureFatal(code int32, value uint64) {
    while true {
      let s = Volatile.Read(in writerState)
      if s != WriterOpen && s != WriterSealing { return }
      if Interlocked.CompareExchange(ref writerState, WriterFreezing, s) == s { break }
    }
    WaitForWriters()
    WriteTrace(VulkanDiagnosticEventIds.FatalSnapshot, VulkanDiagnosticCategories.Fatal, 1uL, code, value)
    fatalCode = code
    fatalValue = value
    fatalTraceWrite = trace.WriteCount
    fatalValWrite = validation.WriteCount
    fatalResWrite = results.WriteCount
    fatalCounters = SnapshotCounters()
    Volatile.Write(ref fatalCaptured, 1)
    Volatile.Write(ref writerState, WriterFrozen)
  }

  internal func AddCounter(id VulkanCounterId, delta uint64 = 1uL) -> WithWriter(() -> AddRaw(id, delta))
  internal func SetCounter(id VulkanCounterId, value uint64) -> WithWriter(() -> SetRaw(id, value))

  internal func SetPeakCounter(id VulkanCounterId, value uint64) ->
    WithWriter(() -> {
      let slot = int32(id)
      while true {
        let cur = Interlocked.Read(in counterVals[slot])
        if value <= cur || Interlocked.CompareExchange(ref counterVals[slot], value, cur) == cur { return }
      }
    })

  private func SetRange(first VulkanCounterId, items []uint64) {
    let b = int32(first)
    for i in 0 ... items.Length { SetRaw(VulkanCounterId(b + i), items[i]) }
  }

  internal func SetMemoryPolicy(headroom uint64, evictions uint64, retries uint64, pressure uint64) ->
    WithWriter(() -> SetRange(VulkanCounterId.HeapHeadroom, []uint64{ headroom, evictions, retries, pressure }))

  internal func SetClipMaskFrameStats(s VulkanScissorTableStats, t VulkanScissorTableTotals) ->
    WithWriter(() -> SetRange(VulkanCounterId.ClipFrameWrittenBytes, []uint64{
      t.WrittenBytes, t.SkippedBytes, t.MappedWrites, t.Flushes, t.RetainedReuse,
      U64(s.SlotIndex), U64(s.DrawCount), U64(s.MaskCount), U64(s.ClipChainCount), U64(s.RecordCount),
      uint64(s.ByteCount), uint64(s.Capacity), s.BufferGeneration, s.LastUseSerial,
      s.RetentionEligible ? 1uL : 0uL, s.Retained ? 1uL : 0uL, s.RetentionValid ? 1uL : 0uL,
    }))

  internal func SetTextFrameStats(s VulkanTextFrameStats) ->
    WithWriter(() -> SetRange(VulkanCounterId.TextFrameWrittenBytes, []uint64{
      uint64(s.TotalWrittenBytes), uint64(s.TotalSkippedBytes), s.TotalDirtySegmentCount,
      s.TotalUploadRangeCount, s.TotalFullUploads, s.TotalMappedWrites, s.TotalFlushes, s.TotalRetainedReuse,
      U64(s.SlotIndex), U64(s.SegmentCount), U64(s.RunCount), U64(s.RecordCount),
      uint64(s.ByteCount), uint64(s.Capacity), s.BufferGeneration, s.TopologyKey, s.LastUseSerial,
      s.Prepared ? 1uL : 0uL,
    }))

  internal func SetTextCacheStats(layout TextCacheStats, run TextCacheStats) ->
    WithWriter(() -> {
      SetRange(VulkanCounterId.TextLayoutCacheBytes, []uint64{
        U64(layout.Bytes), U64(layout.Entries), U64(layout.Hits), U64(layout.Misses), U64(layout.Evictions),
      })
      SetRange(VulkanCounterId.TextRunShapeCacheBytes, []uint64{
        U64(run.Bytes), U64(run.Entries), U64(run.Hits), U64(run.Misses), U64(run.Evictions),
      })
    })

  internal func AddDamage(count uint64, area uint64) ->
    WithWriter(() -> {
      AddRaw(VulkanCounterId.DamageCount, count)
      AddRaw(VulkanCounterId.DamageArea, area)
    })

  internal func SetLayerPoolStats(residentBytes uint64, targetCount uint64, leasedCount uint64, shift uint64) ->
    WithWriter(() -> SetRange(VulkanCounterId.LayerPoolResidentBytes,
      []uint64{ residentBytes, targetCount, leasedCount, shift }))

  internal func RegisterTextAtlasContribution() uint64 {
    if !EnterWriter() { return 0uL }
    try {
      lock (atlasGate) {
        if nextAtlasId == uint64.MaxValue { throw OverflowException("Text atlas contribution id overflow") }
        let id = nextAtlasId++
        atlasContribs.Add(AtlasContrib(id, 0uL, 0uL, 0uL))
        return id
      }
    } finally { Interlocked.Decrement(ref activeWriters) }
  }

  internal func SetTextAtlasContribution(id uint64, count uint64, bytes uint64, live uint64) {
    if id != 0uL { WithWriter(() -> UpdateAtlas(id, count, bytes, live, false)) }
  }

  internal func RemoveTextAtlasContribution(id uint64) {
    if id != 0uL { WithWriter(() -> UpdateAtlas(id, 0uL, 0uL, 0uL, true)) }
  }

  private func UpdateAtlas(id uint64, count uint64, bytes uint64, live uint64, remove bool) {
    lock (atlasGate) {
      for i in 0 ... atlasContribs.Count {
        let cur = atlasContribs[i]
        if cur.Id != id { continue }
        atlasTotals = AtlasContrib(0uL,
          ReplaceContrib(atlasTotals.Count, cur.Count, count),
          ReplaceContrib(atlasTotals.Bytes, cur.Bytes, bytes),
          ReplaceContrib(atlasTotals.Live, cur.Live, live))
        if remove { atlasContribs.RemoveAt(i) } else { atlasContribs[i] = AtlasContrib(id, count, bytes, live) }
        SetRange(VulkanCounterId.TextAtlasCount,
          []uint64{ atlasTotals.Count, atlasTotals.Bytes, atlasTotals.Live })
        return
      }
    }
  }

  private func ReplaceContrib(total uint64, prev uint64, next uint64) uint64 {
    if next >= prev {
      let d = next - prev
      if total > uint64.MaxValue - d { throw OverflowException("Text atlas diagnostic counter overflow") }
      return total + d
    }
    vkCheck(prev - next <= total, "Text atlas diagnostic counter underflow")
    return total - (prev - next)
  }

  private func DeviceFieldsJson(deviceName string) string ->
    "\"instanceApiVersion\":$devInstApi,$devPhysJson,"
      + "\"debugUtilsAvailable\":$devDebugUtils,\"instanceExtensionCount\":$devInstExts,"
      + "\"deviceExtensionCount\":$devExts,\"deviceNameHex\":\"$deviceName\""

  internal func WriteDevice(
    writer TextWriter, name string = "", order string = "", rejected string = "", fallback string = "") string {
    let sel = name == "" ? ""
      : ",\"name\":\"${JsonEncodedText.Encode(name)}\",\"order\":\"${JsonEncodedText.Encode(order)}\""
        + ",\"rejected\":\"${JsonEncodedText.Encode(rejected)}\""
        + ",\"fallback\":\"${JsonEncodedText.Encode(fallback)}\""
    let hex = Hex(fatalDeviceName, 0, uint32(FatalNameCap))
    writer.WriteLine("{\"kind\":\"device\",${DeviceFieldsJson(hex)}$sel}")
    return hex
  }

  private func OptBudget(avail uint32, v uint64) string -> avail == 0u ? "null" : v.ToString()
  private func Hex(bytes []uint8, off int32, len uint32) string ->
    int32(len) <= 0 ? "" : Convert.ToHexStringLower(bytes, off, int32(len))

  private func AppendRange(
    b StringBuilder, s VulkanDiagnosticCounterSnapshot,
    first VulkanCounterId, last VulkanCounterId, nullableBudget bool) {
    let avail = uint32(s[VulkanCounterId.HeapBudgetAvailable])
    for ord in int32(first) ... int32(last) + 1 {
      let id = VulkanCounterId(ord)
      let name = id.ToString()
      b.Append(",\"").Append(Char.ToLowerInvariant(name[0])).Append(name, 1, name.Length - 1).Append("\":")
      if nullableBudget && (id == VulkanCounterId.HeapBudget || id == VulkanCounterId.DriverHeapUsage) {
        b.Append(OptBudget(avail, s[id]))
      } else { b.Append(s[id]) }
    }
  }

  private func AppendTail(b StringBuilder, s VulkanDiagnosticCounterSnapshot, nullable bool) {
    AppendRange(b, s, VulkanCounterId.LayerPoolCreateCount, VulkanCounterId.LayerPoolCompositeCount, nullable)
    AppendRange(b, s, VulkanCounterId.ImageEvictionCount, VulkanCounterId.ResultFailureCount, nullable)
  }

  internal func FlushNdjson(writer TextWriter) {
    if !IsSealed { return }
    trace.ForEach((r TraceRec) -> writer.WriteLine(
      "{\"kind\":\"trace\",\"run\":${r.run},\"workload\":${r.workload},\"process\":${r.process},"
      + "\"window\":${r.window},\"frame\":${r.frame},\"sample\":${r.sample},\"queue\":${r.queue},"
      + "\"submission\":${r.submission},\"fence\":${r.fence},\"query\":${r.query},\"event\":${r.eventId},"
      + "\"category\":${r.category},\"severity\":${r.severity},\"result\":${r.result},"
      + "\"value0\":${r.value0},\"value1\":${r.value1},\"requestedWidth\":${r.reqW},"
      + "\"requestedHeight\":${r.reqH}}"))
    results.ForEach((r ResultRec) -> writer.WriteLine(
      "{\"kind\":\"result\",\"ordinal\":${r.ordinal},\"event\":${r.eventId},"
      + "\"classification\":${r.cls},\"frame\":${r.frame},\"queue\":${r.queue},"
      + "\"submission\":${r.submission},\"fence\":${r.fence},\"result\":${r.result}}"))
    validation.ForEach((r ValRec) -> {
      let text = Hex(valText, int32(r.off), uint32(Math.Clamp(int32(r.len), 0, ValTextCap)))
      writer.WriteLine(
        "{\"kind\":\"validation\",\"severity\":${r.severity},\"types\":${r.types},"
        + "\"messageId\":${r.messageId},\"messageHash\":${r.hash},"
        + "\"messageLength\":${r.len},\"messageTruncated\":${r.trunc},\"messageHex\":\"$text\"}")
    })
    let devHex = WriteDevice(writer)
    if FatalCaptured {
      let fb = StringBuilder(2048)
      fb.Append("{\"kind\":\"fatal\",\"code\":$fatalCode,\"value\":$fatalValue,")
        .Append("\"traceAtCapture\":$fatalTraceWrite,\"validationAtCapture\":$fatalValWrite,")
        .Append("\"resultAtCapture\":$fatalResWrite,${DeviceFieldsJson(devHex)},")
        .Append("$wsiJson,$resJson,$subJson,")
        .Append("\"lastResultEvent\":$fatalLastResEvt,\"lastResult\":$fatalLastRes")
      AppendRange(fb, fatalCounters, VulkanCounterId.RebuildCount,
        VulkanCounterId.ManagedAllocatedBytes, false)
      AppendRange(fb, fatalCounters, VulkanCounterId.VulkanObjectCount,
        VulkanCounterId.ImagePeakLiveObjectCount, false)
      AppendRange(fb, fatalCounters, VulkanCounterId.TextAtlasCount,
        VulkanCounterId.TextAtlasResidentBytes, false)
      AppendRange(fb, fatalCounters, VulkanCounterId.TextAtlasPeakCount,
        VulkanCounterId.ClipFrameRetentionValid, false)
      AppendRange(fb, fatalCounters, VulkanCounterId.LayerPoolResidentBytes,
        VulkanCounterId.LayerPoolResolutionShift, false)
      AppendTail(fb, fatalCounters, false)
      writer.WriteLine(fb.Append('}').ToString())
    }
    if let live = liveFirstJson { writer.WriteLine(live) }
    if let live = liveTeardownJson { writer.WriteLine(live) }
    let snap = SnapshotCounters()
    let ub = StringBuilder(256).Append("{\"kind\":\"image_upload\"")
    AppendRange(ub, snap, VulkanCounterId.ImageUploadChunkCount,
      VulkanCounterId.TextAtlasPressureFailureCount, false)
    writer.WriteLine(ub.Append('}').ToString())
    let cb = StringBuilder(3072).Append("{\"kind\":\"counters\"")
    AppendRange(cb, snap, VulkanCounterId.RebuildCount, VulkanCounterId.ImagePeakLiveObjectCount, true)
    AppendRange(cb, snap, VulkanCounterId.TextAtlasCount, VulkanCounterId.TextRunShapeCacheEvictions, true)
    AppendRange(cb, snap, VulkanCounterId.LayerPoolResidentBytes, VulkanCounterId.LayerPoolLeasedCount, true)
    AppendTail(cb, snap, true)
    cb.Append(",\"traceDropped\":${trace.Dropped},\"resultDropped\":${results.Dropped},")
      .Append("\"validationDropped\":${validation.Dropped},\"validationErrors\":$validationErrors,")
      .Append("\"fatalCode\":$fatalCode,\"fatalValue\":$fatalValue}")
    writer.WriteLine(cb.ToString())
  }
}

@UnmanagedFunctionPointer(CallingConvention.Cdecl)
internal delegate VulkanDiagnosticsValidationCallback(
  severity VkDebugUtilsMessageSeverityFlagBitsEXT, types VkDebugUtilsMessageTypeFlagsEXT,
  callbackData nint, userData nint) VkBool32;

internal unsafe class VulkanDiagnosticsValidation {
  private let callback VulkanDiagnosticsValidationCallback
  private let diagnostics VulkanDiagnostics

  shared {
    func Create(diagnostics VulkanDiagnostics?, enabled bool) VulkanDiagnosticsValidation? ->
      enabled && diagnostics != nil ? VulkanDiagnosticsValidation(diagnostics) : nil
  }

  private init(diagnostics VulkanDiagnostics) {
    this.diagnostics = diagnostics
    callback = (sev, types, data, _) -> {
      if data != nint(0) {
        let cb = *VkDebugUtilsMessengerCallbackDataEXT(data)
        this.diagnostics.CaptureValidation(
          uint32(sev), uint32(types), cb -> messageIdNumber, cb -> pMessage)
      }
      return VkConstants.VK_FALSE
    }
  }

  internal func CreateInfo() VkDebugUtilsMessengerCreateInfoEXT {
    let native = Marshal.GetFunctionPointerForDelegate(callback) as (unmanaged[Cdecl](
      VkDebugUtilsMessageSeverityFlagBitsEXT, VkDebugUtilsMessageTypeFlagsEXT, nint, nint) -> VkBool32)?
    if native == nil { throw InvalidOperationException("Validation callback address is unavailable") }
    return VkDebugUtilsMessengerCreateInfoEXT{
      sType: VkConstants.VK_STRUCTURE_TYPE_DEBUG_UTILS_MESSENGER_CREATE_INFO_EXT,
      messageSeverity: uint32(VkConstants.VK_DEBUG_UTILS_MESSAGE_SEVERITY_ERROR_BIT_EXT)
        | uint32(VkConstants.VK_DEBUG_UTILS_MESSAGE_SEVERITY_WARNING_BIT_EXT),
      messageType: uint32(VkConstants.VK_DEBUG_UTILS_MESSAGE_TYPE_GENERAL_BIT_EXT)
        | uint32(VkConstants.VK_DEBUG_UTILS_MESSAGE_TYPE_VALIDATION_BIT_EXT)
        | uint32(VkConstants.VK_DEBUG_UTILS_MESSAGE_TYPE_PERFORMANCE_BIT_EXT),
      pfnUserCallback: native,
    }
  }

  internal func KeepAlive() -> GC.KeepAlive(callback)
}

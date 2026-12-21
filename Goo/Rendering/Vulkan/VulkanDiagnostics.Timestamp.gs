package Goo

import System

internal enum VulkanDiagnosticTimestampStage {
  Upload;
  Main;
  Effects;
  Offscreen;
  Frame;
  Clip;
  PrimitiveUpload;
}

internal struct VulkanDiagnosticTimestampContext {
  var window uint64
  var frame uint64
  var queue uint64
  var submission uint64
  var completionSerial uint64
}

private struct TimestampStageState {
  internal const FlagReset uint8 = 1u
  internal const FlagSubmitted uint8 = 2u
  internal const FlagResolved uint8 = 4u
  internal const FlagUnavailable uint8 = 8u

  var flags uint8
  var scopeCount int32
  var dropped int32
  var beginMask uint64
  var endMask uint64
  var result VkResult
  var context VulkanDiagnosticTimestampContext
  var elapsedTicks uint64
  var elapsedNs uint64

  internal prop Reset bool { get -> (flags & FlagReset) != 0u }
  internal prop Pending bool { get -> (flags & (FlagSubmitted | FlagResolved | FlagUnavailable)) == FlagSubmitted }
  internal prop Unavailable bool { get -> (flags & FlagUnavailable) != 0u }
}

internal unsafe sealed class VulkanDiagnosticTimestampState {
  private const SlotCount int32 = 2
  private const StageCount int32 = 7
  private const ScopesPerStage int32 = 64
  private const QueriesPerStage int32 = 128
  private const QueriesPerSlot int32 = 896

  shared {
    private let StageEventIds []uint64 = []uint64{
      VulkanDiagnosticEventIds.UploadStage, VulkanDiagnosticEventIds.MainPass,
      VulkanDiagnosticEventIds.EffectsPass, VulkanDiagnosticEventIds.OffscreenPass,
      VulkanDiagnosticEventIds.GpuFrame, VulkanDiagnosticEventIds.ClipPass,
      VulkanDiagnosticEventIds.PrimitiveUploadStage,
    }
    private let StageTraceNames []string = []string{
      "gpu.upload", "gpu.main", "gpu.effects", "gpu.offscreen",
      "gpu.frame", "gpu.clip", "gpu.primitive-upload",
    }
  }

  private let stages []TimestampStageState = [SlotCount * StageCount]TimestampStageState
  private var device VkDevice = VkDevice.Null
  private var dispatch VkDeviceDispatch
  private var pool VkQueryPool = VkQueryPool.Null
  private var poolCreated bool
  private var supported bool
  private var validBits uint32
  private var mask uint64
  private var period float32
  private var lease VulkanSharedLease? = nil
  private var traceRecorders ([]FrameRecorder?)?
  private var traceContexts ([]FrameTraceContext)?
  private let frameProfileEnabled bool = FrameProfiler.ConsoleEnabled
  private let diagnostics VulkanDiagnostics?
  private let accounting VulkanObjectAccounting?
  private var lastFrameDurationNanos int64

  internal init(nativeDiagnostics VulkanDiagnostics?, nativeObjectAccounting VulkanObjectAccounting?) {
    diagnostics = nativeDiagnostics
    accounting = nativeObjectAccounting
  }

  internal prop TimestampQueriesSupported bool { get -> supported }
  internal prop TimestampValidBits uint32 { get -> validBits }
  internal prop TimestampPeriod float32 { get -> period }
  internal prop HasLivePool bool { get -> poolCreated }
  internal prop LastFrameDurationNanos int64 { get -> lastFrameDurationNanos }

  internal prop HasTraceRecorder bool {
    get {
      if let recs = traceRecorders {
        for r in recs { if let rec = r && rec.AcceptsGpu { return true } }
      }
      return false
    }
  }

  private func ValidSlot(slot int32) bool -> slot >= 0 && slot < SlotCount
  private func ValidStage(slot int32, sIdx int32) bool -> ValidSlot(slot) && sIdx >= 0 && sIdx < StageCount
  private func FirstQuery(slot int32, sIdx int32, sc int32) uint32 ->
    uint32(slot * QueriesPerSlot + sIdx * QueriesPerStage + sc * 2)

  internal func TraceSlot(slot int32, recorder FrameRecorder?, context FrameTraceContext) {
    if !ValidSlot(slot) { return }
    if recorder != nil && traceRecorders == nil {
      traceRecorders = [SlotCount]FrameRecorder?
      traceContexts = [SlotCount]FrameTraceContext
    }
    if let recs = traceRecorders {
      recs[slot] = recorder
      if let ctxs = traceContexts { ctxs[slot] = context }
    }
  }

  internal func CreateTimestampQueryPool(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    bits uint32, timestampPeriod float32, sharedLease VulkanSharedLease) VkResult {
    if poolCreated {
      return nativeDevice == device ? VkConstants.VK_SUCCESS : VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    if sharedLease == nil || sharedLease.Runtime.Device != nativeDevice {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    device = nativeDevice
    dispatch = nativeDispatch
    lease = sharedLease
    validBits = bits
    period = timestampPeriod
    mask = VulkanTimestamp.BuildMask(bits)
    supported = nativeDevice != VkDevice.Null && bits != 0u && bits <= 64u && timestampPeriod > 0.0F
      && dispatch.vkCreateQueryPool != nil && dispatch.vkDestroyQueryPool != nil
      && dispatch.vkGetQueryPoolResults != nil && dispatch.vkCmdResetQueryPool != nil
      && dispatch.vkCmdWriteTimestamp2 != nil
    for s in 0 ... SlotCount { ClearSlot(s) }
    if !supported {
      for s in 0 ... SlotCount { MarkSlotUnavailable(s) }
      return VkConstants.VK_NOT_READY
    }
    var info = VkQueryPoolCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
      queryType: VkConstants.VK_QUERY_TYPE_TIMESTAMP, queryCount: uint32(SlotCount * QueriesPerSlot),
    }
    var created VkQueryPool
    let r = dispatch.vkCreateQueryPool(device, &info, nil, &created)
    pool = created
    if r != VkConstants.VK_SUCCESS || pool == VkQueryPool.Null {
      pool = VkQueryPool.Null
      poolCreated = false
      supported = false
      let failed = r == VkConstants.VK_SUCCESS ? VkConstants.VK_ERROR_INITIALIZATION_FAILED : r
      for s in 0 ... SlotCount { MarkSlotUnavailable(s) }
      diagnostics?.RecordResult(VulkanDiagnosticEventIds.GpuTimestamp, int32(failed))
      return failed
    }
    try { accounting?.Allocate() } catch (_ Exception) {
      dispatch.vkDestroyQueryPool(device, pool, nil)
      pool = VkQueryPool.Null
      rethrow
    }
    poolCreated = true
    diagnostics?.RecordResult(VulkanDiagnosticEventIds.GpuTimestamp, int32(r))
    return r
  }

  private func DestroyPoolCore(force bool) bool {
    if !poolCreated {
      lease = nil
      return true
    }
    if !force && (!PoolComplete() || pool == VkQueryPool.Null || dispatch.vkDestroyQueryPool == nil) {
      return false
    }
    if pool != VkQueryPool.Null {
      if device == VkDevice.Null || dispatch.vkDestroyQueryPool == nil { return false }
      dispatch.vkDestroyQueryPool(device, pool, nil)
      accounting?.Release()
    }
    ResetPoolState(force)
    return true
  }

  internal func DestroyTimestampQueryPool() { let _ = DestroyPoolCore(false) }
  internal func ForceDestroyTimestampQueryPool() bool -> DestroyPoolCore(true)
  internal func AbandonTimestampQueryPool() -> ResetPoolState(true)

  private func ResetPoolState(clearMeta bool) {
    pool = VkQueryPool.Null
    poolCreated = false
    supported = false
    if clearMeta {
      validBits = 0u
      mask = 0uL
      period = 0.0F
    }
    device = VkDevice.Null
    dispatch = VkDeviceDispatch{}
    lease = nil
    for s in 0 ... SlotCount { ClearSlot(s) }
  }

  private func PoolComplete() bool {
    guard let cur = lease else { return false }
    var req = 0uL
    for s in stages {
      if s.Pending {
        if s.context.completionSerial == 0uL { return false }
        req = Math.Max(req, s.context.completionSerial)
      }
    }
    return req == 0uL || cur.Runtime.PollGraphicsSubmission(req) == VkConstants.VK_SUCCESS
  }

  internal func ResetTimestampQueries(
    cmd VkCommandBuffer, slot int32, ctx VulkanDiagnosticTimestampContext) bool {
    if !ValidSlot(slot) || cmd == VkCommandBuffer.Null {
      MarkSlotUnavailable(slot)
      return false
    }
    if !poolCreated || !supported || dispatch.vkCmdResetQueryPool == nil {
      MarkSlotUnavailable(slot)
      RecordControl(ctx, VkConstants.VK_NOT_READY, 0uL, 0uL)
      return false
    }
    for s in 0 ... StageCount { if stages[slot * StageCount + s].Pending { return false } }
    ClearSlot(slot, reset: true)
    let first = FirstQuery(slot, 0, 0)
    dispatch.vkCmdResetQueryPool(cmd, pool, first, uint32(QueriesPerSlot))
    RecordControl(ctx, VkConstants.VK_SUCCESS, uint64(first), uint64(QueriesPerSlot))
    return true
  }

  internal func BeginTimestampStage(
    cmd VkCommandBuffer, slot int32, stage VulkanDiagnosticTimestampStage,
    ctx VulkanDiagnosticTimestampContext) bool ->
    BeginTimestampScope(cmd, slot, stage, VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, ctx) >= 0

  internal func EndTimestampStage(
    cmd VkCommandBuffer, slot int32, stage VulkanDiagnosticTimestampStage,
    ctx VulkanDiagnosticTimestampContext) bool {
    let sIdx = int32(stage)
    if !ValidStage(slot, sIdx) { return false }
    let idx = slot * StageCount + sIdx
    let count = stages[idx].scopeCount
    return count > 0 && EndTimestampScope(
      cmd, 1 + idx * ScopesPerStage + (count - 1), VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, ctx)
  }

  internal func BeginTimestampScope(
    cmd VkCommandBuffer, slot int32, stage VulkanDiagnosticTimestampStage,
    pipelineStage VkPipelineStageFlags2, ctx VulkanDiagnosticTimestampContext) int32 {
    let sIdx = int32(stage)
    if !ValidStage(slot, sIdx) || cmd == VkCommandBuffer.Null
      || !poolCreated || !supported || dispatch.vkCmdWriteTimestamp2 == nil {
      MarkStageUnavailable(slot, sIdx)
      return -1
    }
    let idx = slot * StageCount + sIdx
    var st = stages[idx]
    if !st.Reset || st.Unavailable {
      MarkStageUnavailable(slot, sIdx)
      return -1
    }
    if st.scopeCount >= ScopesPerStage {
      st.dropped++
      stages[idx] = st
      RecordControl(ctx, VkConstants.VK_NOT_READY, uint64(sIdx), uint64(st.dropped))
      return -1
    }
    let sc = st.scopeCount
    dispatch.vkCmdWriteTimestamp2(cmd, pipelineStage, pool, FirstQuery(slot, sIdx, sc))
    st.beginMask |= 1uL << sc
    st.scopeCount = sc + 1
    st.context = ctx
    st.result = VkConstants.VK_SUCCESS
    stages[idx] = st
    return 1 + idx * ScopesPerStage + sc
  }

  internal func EndTimestampScope(
    cmd VkCommandBuffer, handle int32, pipelineStage VkPipelineStageFlags2,
    ctx VulkanDiagnosticTimestampContext) bool {
    if handle <= 0 || handle > SlotCount * StageCount * ScopesPerStage
      || cmd == VkCommandBuffer.Null || !poolCreated || !supported || dispatch.vkCmdWriteTimestamp2 == nil {
      return false
    }
    let enc = handle - 1
    let sc = enc % ScopesPerStage
    let idx = enc / ScopesPerStage
    var st = stages[idx]
    let bit = 1uL << sc
    if !st.Reset || (st.beginMask & bit) == 0uL || (st.endMask & bit) != 0uL {
      MarkStageUnavailable(idx / StageCount, idx % StageCount)
      return false
    }
    dispatch.vkCmdWriteTimestamp2(
      cmd, pipelineStage, pool, FirstQuery(idx / StageCount, idx % StageCount, sc) + 1u)
    st.endMask |= bit
    st.context = ctx
    st.result = VkConstants.VK_SUCCESS
    stages[idx] = st
    return true
  }

  internal func SubmitTimestampSlot(slot int32, ctx VulkanDiagnosticTimestampContext) {
    if !ValidSlot(slot) { return }
    let rec = traceRecorders?[slot]
    var tCtx = if let ctxs = traceContexts { ctxs[slot] } else { FrameTraceContext{} }
    tCtx.FrameId = ctx.frame
    tCtx.SubmissionId = ctx.completionSerial
    for sIdx in 0 ... StageCount {
      let idx = slot * StageCount + sIdx
      var st = stages[idx]
      if !st.Reset || st.scopeCount == 0 { continue }
      let expected = st.scopeCount >= 64 ? uint64.MaxValue : (1uL << st.scopeCount) - 1uL
      st.context = ctx
      if !poolCreated || !supported || st.Unavailable
        || (st.beginMask & expected) != expected || (st.endMask & expected) != expected {
        FailStage(idx, st, VkConstants.VK_NOT_READY)
        RecordStage(stages[idx], sIdx, slot)
        continue
      }
      st.flags |= TimestampStageState.FlagSubmitted
      st.result = VkConstants.VK_SUCCESS
      stages[idx] = st
      if let r = rec && r.AcceptsGpu { r.AddGpuStage(tCtx, StageEventIds[sIdx]) }
    }
  }

  internal func ResolveTimestampSlot(slot int32, ctx VulkanDiagnosticTimestampContext) VkResult {
    if !ValidSlot(slot) || !poolCreated || !supported || dispatch.vkGetQueryPoolResults == nil {
      return VkConstants.VK_NOT_READY
    }
    guard let cur = lease else { return VkConstants.VK_NOT_READY }
    var hasPending = false
    var serial = 0uL
    for sIdx in 0 ... StageCount {
      let st = stages[slot * StageCount + sIdx]
      if st.Pending {
        hasPending = true
        serial = Math.Max(serial, st.context.completionSerial)
      }
    }
    if !hasPending { return VkConstants.VK_SUCCESS }
    if serial == 0uL { return VkConstants.VK_NOT_READY }
    let comp = cur.Runtime.PollGraphicsSubmission(serial)
    if comp != VkConstants.VK_SUCCESS {
      if comp != VkConstants.VK_NOT_READY {
        diagnostics?.RecordResult(
          VulkanDiagnosticEventIds.GpuTimestamp, int32(comp), ctx.frame, ctx.queue, ctx.submission, 0uL)
      }
      return comp
    }
    let vals *uint64 = stackalloc[QueriesPerStage]uint64
    var overall = VkConstants.VK_SUCCESS
    for sIdx in 0 ... StageCount {
      let idx = slot * StageCount + sIdx
      var st = stages[idx]
      if !st.Pending { continue }
      let qCount = st.scopeCount * 2
      let r = dispatch.vkGetQueryPoolResults(
        device, pool, FirstQuery(slot, sIdx, 0), uint32(qCount), nuint(qCount * 8), *void(vals),
        VkDeviceSize(8), VkQueryResultFlags(uint32(VkConstants.VK_QUERY_RESULT_64_BIT)))
      if r == VkConstants.VK_NOT_READY { overall = r }
      else if r != VkConstants.VK_SUCCESS {
        FailStage(idx, st, r)
        overall = r
        RecordStage(stages[idx], sIdx, slot)
        diagnostics?.RecordResult(
          VulkanDiagnosticEventIds.GpuTimestamp, int32(r), ctx.frame, ctx.queue, ctx.submission, 0uL)
      } else {
        var ticks = 0uL
        var ns = 0uL
        for i in 0 ... st.scopeCount {
          let t = VulkanTimestamp.ElapsedTicks(vals[i * 2], vals[i * 2 + 1], mask)
          ticks = vkSatAdd(ticks, t)
          ns = vkSatAdd(ns, VulkanTimestamp.Nanoseconds(t, period))
        }
        st.elapsedTicks = ticks
        st.elapsedNs = ns
        st.flags |= TimestampStageState.FlagResolved
        st.result = r
        stages[idx] = st
        if sIdx == int32(VulkanDiagnosticTimestampStage.Frame) && ns > 0uL {
          lastFrameDurationNanos = int64(Math.Min(ns, uint64(Int64.MaxValue)))
        }
        RecordStage(st, sIdx, slot)
      }
    }
    if overall == VkConstants.VK_SUCCESS {
      diagnostics?.RecordResult(
        VulkanDiagnosticEventIds.GpuTimestamp, int32(overall), ctx.frame, ctx.queue, ctx.submission, 0uL)
    }
    return overall
  }

  private func FailStage(idx int32, st TimestampStageState, r VkResult) {
    var s = st
    s.flags |= TimestampStageState.FlagUnavailable | TimestampStageState.FlagResolved
    s.result = r
    stages[idx] = s
  }

  private func ClearSlot(slot int32, reset bool = false) {
    if let recs = traceRecorders {
      recs[slot] = nil
      if let ctxs = traceContexts { ctxs[slot] = FrameTraceContext{} }
      if FrameRecorder.Current == nil && recs[0] == nil && recs[1] == nil {
        traceRecorders = nil
        traceContexts = nil
      }
    }
    let f = reset ? TimestampStageState.FlagReset : uint8(0u)
    for s in 0 ... StageCount {
      stages[slot * StageCount + s] = TimestampStageState{ flags: f, result: VkConstants.VK_SUCCESS }
    }
  }

  private func MarkSlotUnavailable(slot int32) {
    if ValidSlot(slot) { for s in 0 ... StageCount { MarkStageUnavailable(slot, s) } }
  }

  private func MarkStageUnavailable(slot int32, sIdx int32) {
    if !ValidStage(slot, sIdx) { return }
    let idx = slot * StageCount + sIdx
    let st = stages[idx]
    if (st.flags & (TimestampStageState.FlagSubmitted | TimestampStageState.FlagResolved))
      != TimestampStageState.FlagSubmitted { FailStage(idx, st, VkConstants.VK_NOT_READY) }
  }

  private func RecordControl(ctx VulkanDiagnosticTimestampContext, res VkResult, v0 uint64, v1 uint64) {
    diagnostics?.RecordSimple(VulkanDiagnosticEventIds.GpuTimestamp, VulkanDiagnosticCategories.Timing,
      res: int32(res), v0: v0, v1: v1, win: ctx.window, frame: ctx.frame, q: ctx.queue, sub: ctx.submission)
  }

  private func RecordStage(st TimestampStageState, sIdx int32, slot int32) {
    let evtId = StageEventIds[sIdx]
    let ctx = st.context
    diagnostics?.RecordSimple(evtId, VulkanDiagnosticCategories.Timing, res: int32(st.result),
      v0: st.elapsedTicks, v1: st.elapsedNs, win: ctx.window, frame: ctx.frame, q: ctx.queue,
      sub: ctx.submission, query: uint64(FirstQuery(slot, sIdx, 0)))
    let avail = st.result == VkConstants.VK_SUCCESS && st.dropped == 0
    if frameProfileEnabled {
      let elapsed = avail ? st.elapsedNs.ToString() : "unavailable"
      let stage = VulkanDiagnosticTimestampStage(sIdx)
      Console.WriteLine(
        "[goo.profile.gpu] window=${ctx.window} frame=${ctx.frame} submission=${ctx.completionSerial}"
        + " elapsed_ns=$elapsed available=$avail stage=$stage scopes=${st.scopeCount} dropped=${st.dropped}")
    }
    guard let recs = traceRecorders, let ctxs = traceContexts else { return }
    guard let rec = recs[slot] else { return }
    if !rec.AcceptsGpu { return }
    var tCtx = ctxs[slot]
    tCtx.FrameId = ctx.frame
    tCtx.SubmissionId = ctx.completionSerial
    rec.CompleteGpuStage(FrameTraceRecord{
      Kind: FrameTraceKind.Counter, Ticks: System.Diagnostics.Stopwatch.GetTimestamp() - rec.Origin,
      Context: tCtx, EventId: evtId, Category: VulkanDiagnosticCategories.Timing,
      GpuElapsedNs: if avail { st.elapsedNs } else { nil },
      Value0: uint64(st.scopeCount), Value1: uint64(st.dropped),
      Name: StageTraceNames[sIdx], Source: "vulkan.timestamp.elapsed",
      Validity: avail ? "available" : "unavailable", Unit: "ns", Result: int32(st.result),
    })
  }
}

internal class VulkanTimestamp {
  shared {
    func BuildMask(validBits uint32) uint64 ->
      validBits >= 64u ? uint64.MaxValue : (validBits == 0u ? 0uL : (1uL << int32(validBits)) - 1uL)

    func ElapsedTicks(begin uint64, end uint64, mask uint64) uint64 {
      let b = begin & mask
      let e = end & mask
      return e >= b ? e - b : (mask - b + 1uL) + e
    }

    func Nanoseconds(ticks uint64, period float32) uint64 {
      if !Single.IsFinite(period) || period <= 0.0F { return 0uL }
      let scaled = float64(ticks) * float64(period)
      return scaled >= float64(uint64.MaxValue) ? uint64.MaxValue : uint64(scaled)
    }
  }
}

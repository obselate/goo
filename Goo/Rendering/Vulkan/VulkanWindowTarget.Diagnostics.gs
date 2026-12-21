package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks
import GS = Goo.Embedding.GpuSurfaceStatus

internal unsafe partial class VulkanWindowTarget {
  private const ReadbackBudgetBytes VkDeviceSize = 134217728uL

  private var pendingTraceContext FrameTraceContext
  private var activeTraceContext FrameTraceContext
  private var pendingTraceId string?
  private var activeTraceId string?
  private var profileGpuTraceId string?
  private var retainedMemTraceId string?
  private var profileCapsLogged bool

  private var readbackRequest VulkanAsyncReadback?
  private var readbackReqs uint64
  private var readbackDones uint64
  private var readbackAbandons uint64
  private var readbackBudgetHits uint64
  private var readbackGpuTiming bool
  private var readbackFailure Exception?
  private var readbackPrerequisiteFrame SceneFrame?
  private var readbackPrerequisiteGeneration uint64
  private var readbackPrerequisiteSceneVersion uint64
  private var readbackPrerequisiteTextScaleX float32 = 1.0F
  private var readbackPrerequisiteTextScaleY float32 = 1.0F

  private var gpuSurfaceSessions List[GpuSurfaceSession]?
  private var externalCloseError Exception?

  public prop CaptureFailure Exception? { get -> readbackFailure }
  internal prop ReadbackSubmissionReadyForReconcile bool {
    get -> readbackRequest?.SubmissionReadyForReconcile == true
  }
  internal prop ReadbackResidentResourceBytes VkDeviceSize {
    get -> readbackRequest?.TargetResourceByteSize ?? 0uL
  }
  internal prop ReadbackRequestCount uint64 { get -> readbackReqs }
  internal prop ReadbackCompletionCount uint64 { get -> readbackDones }
  internal prop ReadbackGpuTimingAvailable bool { get -> readbackGpuTiming }

  private prop TraceRecorder FrameRecorder? {
    get -> if let r = FrameRecorder.Current && r.TraceId == activeTraceId { r } else { nil }
  }

  private func TracePlan(rec FrameRecorder, ctx FrameTraceContext, v0 uint64, v1 uint64, src string) ->
    rec.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan, ctx, value0: v0, value1: v1, source: src)

  private func TraceDur(id uint64, t0 uint64, src string) ->
    TraceRecorder?.Duration(id, VulkanDiagnosticCategories.Timing, TraceContext(), int64(t0), Stopwatch.GetTimestamp(),
      source: src)

  public func BeginPump(rec FrameRecorder, ctx FrameTraceContext) {
    pendingTraceContext = ctx
    pendingTraceId = rec.TraceId
    Sample(rec, false, true)
    if retainedMemTraceId != rec.TraceId {
      retainedMemTraceId = rec.TraceId
      var mc = ctx
      mc.SceneVersion = sceneCompiler.LastResult.FrameVersion
      TracePlan(rec, mc, uint64(sceneCompiler.RetainedOwnerCount),
        uint64(sceneCompiler.Frame.Transforms.Length), "scene.retained.metadata")
      TracePlan(rec, mc, uint64(sceneCompiler.RangeRetainedBytes),
        uint64(sceneCompiler.RangePeakBytes), "scene.retained.bytes")
      TracePlan(rec, mc, uint64(sceneCompiler.Frame.LayerCoverage.Length),
        uint64(Unsafe.SizeOf[VulkanSceneLayerCoverage]()), "scene.retained.layers")
      TracePlan(rec, mc, uint64(sceneCompiler.Frame.Layers.Length),
        uint64(Unsafe.SizeOf[LayerRecord]()), "scene.retained.layer-records")
    }
    EnsureDiagTimestamp()
    if profileGpuTraceId != rec.TraceId {
      profileGpuTraceId = rec.TraceId
      var gc = ctx
      gc.DeviceId = uint64(device)
      gc.DeviceGeneration = runtime?.Runtime.Generation ?? 0uL
      rec.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Metadata, Ticks: Stopwatch.GetTimestamp() - rec.Origin,
        Context: gc, Name: "gpu.timestamp", Source: "vulkan.timestamp",
        Validity: timestampState?.TimestampQueriesSupported == true ? "available" : "unavailable",
        Value0: uint64(timestampValidBits), Value1: uint64(deviceFacts.TimestampPeriod * 1000.0F),
      })
    }
  }

  private func EnsureDiagTimestamp() {
    if timestampState == nil {
      if dispatch.vkCreateQueryPool == nil {
        vkLoadTimestampDispatch(instanceDispatch, device, ref dispatch)
      }
      guard let active = runtime else { return }
      let st = VulkanDiagnosticTimestampState(diagnostics, windowObjectAccounting)
      timestampState = st
      st.CreateTimestampQueryPool(
        device, dispatch, timestampValidBits, deviceFacts.TimestampPeriod, active)
    }
    if frameProfileOn && !profileCapsLogged {
      profileCapsLogged = true
      let ok = timestampState?.TimestampQueriesSupported == true
      Console.WriteLine(
        "[goo.profile.gpu] supported=$ok valid_bits=$timestampValidBits period_ns=${deviceFacts.TimestampPeriod}")
    }
  }

  public func Sample(rec FrameRecorder, force bool, includeShared bool) {
    if includeShared {
      runtime?.Runtime.MemoryAllocator.ProfileSnapshot(rec, force)
      TextShaping.ProfileResources(rec)
      runtime?.Runtime.PrimitiveState.ProfileResources(rec)
      runtime?.Runtime.PipelineCache.ProfileResources(rec)
      runtime?.Runtime.ImageIdentityRegistry.ProfileResources(rec)
    }
    generation?.Profile(rec)
    for i in 0 ... retiredSwapchains.Count {
      retiredSwapchains.Generation(i).Profile(rec, retired: true)
    }
  }

  public func Describe() FrameTraceRecord {
    var p = VkPhysicalDeviceProperties{}
    instanceDispatch.vkGetPhysicalDeviceProperties(physicalDevice, &p)
    return FrameTraceRecord{
      Kind: FrameTraceKind.Metadata,
      Context: FrameTraceContext{
        DeviceId: uint64(device), DeviceGeneration: runtime?.Runtime.Generation ?? 0uL,
      },
      Name: Marshal.PtrToStringUTF8(nint(&p.deviceName[0])), Source: "vulkan.device",
      Validity: "available", Value0: uint64(p.vendorID), Value1: uint64(p.deviceID),
    }
  }

  private func TraceContext() FrameTraceContext {
    var ctx = activeTraceContext
    ctx.FrameId = af.FrameId
    ctx.DeviceId = uint64(device)
    ctx.DeviceGeneration = runtime?.Runtime.Generation ?? 0uL
    if let cur = generation { ctx.Generation = cur.Generation }
    return ctx
  }

  public func Record(
    stage FrameProfileStage, start FrameProfilePoint, end FrameProfilePoint, result int32) ->
    RecordDerived(stage, end.Ticks - start.Ticks, end.Bytes - start.Bytes)

  public func RecordDerived(stage FrameProfileStage, ticks int64, bytes int64) {
    if diagnostics == nil { return }
    let id = switch stage {
      case FrameProfileStage.Events: VulkanDiagnosticEventIds.EventWait
      case FrameProfileStage.Input, FrameProfileStage.Motion,
        FrameProfileStage.Transitions, FrameProfileStage.InputTree: VulkanDiagnosticEventIds.StatePropagation
      case FrameProfileStage.Reconcile, FrameProfileStage.Build,
        FrameProfileStage.Diff, FrameProfileStage.StyleResolve: VulkanDiagnosticEventIds.Reconciliation
      case FrameProfileStage.Layout: VulkanDiagnosticEventIds.Layout
      default: VulkanDiagnosticEventIds.None
    }
    if id == VulkanDiagnosticEventIds.None { return }
    EmitDiag(id, VulkanDiagnosticCategories.Timing, 0uL, int32(stage), ticks < 0L ? 0uL : uint64(ticks),
      bytes < 0L ? 0uL : uint64(bytes), sample: uint64(int32(stage)))
  }

  private func DiagnosticTimestamp() uint64 ->
    diagnostics == nil && TraceRecorder == nil ? 0uL : uint64(Stopwatch.GetTimestamp())
  private func DiagWinValue() uint64 -> diagnostics == nil && !frameProfileOn ? 0uL : diagWindowHandle
  private func DiagSwapchainValue() uint64 ->
    diagnostics != nil && generation != nil ? uint64(generation!!.Handle) : 0uL

  private func EmitDiag(
    id uint64, cat uint64, sev uint64, res int32, v0 uint64, v1 uint64,
    sample uint64 = 0uL, submission uint64? = nil) {
    guard let d = diagnostics else { return }
    try {
      d.Record(0uL, 0uL, 0uL, DiagWinValue(), af.FrameId, sample, uint64(boot.Queue),
        submission ?? (activeFrameSlot?.SubmissionSerial ?? 0uL), 0uL, 0uL, id, cat, sev, res, v0, v1)
    } catch (_ Exception) { }
  }

  private func EmitStage(
    id uint64, cat uint64, t0 uint64, t1 uint64,
    frame uint64? = nil, queueVal uint64? = nil, submission uint64? = nil) {
    guard let d = diagnostics else { return }
    try {
      d.RecordStage(0uL, 0uL, 0uL, DiagWinValue(), frame ?? af.FrameId, 0uL,
        queueVal ?? uint64(boot.Queue), submission ?? (activeFrameSlot?.SubmissionSerial ?? 0uL),
        0uL, id, cat, t0, t1)
    } catch (_ Exception) { }
  }

  private func TimestampCtx(sub uint64, done uint64 = 0uL) VulkanDiagnosticTimestampContext ->
    VulkanDiagnosticTimestampContext{
      window: DiagWinValue(), frame: af.FrameId,
      queue: diagnostics == nil ? 0uL : uint64(boot.Queue),
      submission: sub, completionSerial: done,
    }

  private func ResetDiagnosticTimestamp(slot VulkanFrameSlot) {
    let adpfGpu = OperatingSystem.IsAndroid() && timestampValidBits != 0u
    if diagnostics == nil && FrameRecorder.Current == nil && !frameProfileOn && !adpfGpu {
      RetireDetachedTimestampPool()
      return
    }
    try {
      if frameProfileOn || adpfGpu { EnsureDiagTimestamp() }
      if let st = timestampState && st.ResetTimestampQueries(
        slot.CommandBuffer, int32(activeFrameSlotIndex), TimestampCtx(slot.NextSubmissionSerial)) {
        st.TraceSlot(int32(activeFrameSlotIndex), TraceRecorder, TraceContext())
        BeginDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Frame)
      }
    } catch (_ Exception) { }
  }

  private func TimestampStage(slot VulkanFrameSlot, stage VulkanDiagnosticTimestampStage, begin bool) bool {
    let fullTs = diagnostics != nil || FrameRecorder.Current != nil || frameProfileOn
    if !fullTs && !(OperatingSystem.IsAndroid() && stage == VulkanDiagnosticTimestampStage.Frame) { return false }
    var ok = false
    try {
      let (ctx, idx) = (TimestampCtx(slot.NextSubmissionSerial), int32(activeFrameSlotIndex))
      ok = begin
        ? (timestampState?.BeginTimestampStage(slot.CommandBuffer, idx, stage, ctx) ?? false)
        : (timestampState?.EndTimestampStage(slot.CommandBuffer, idx, stage, ctx) ?? false)
    } catch (_ Exception) { }
    return ok
  }

  private func BeginDiagnosticTimestamp(slot VulkanFrameSlot, s VulkanDiagnosticTimestampStage) bool -> TimestampStage(slot, s, true)
  private func EndDiagnosticTimestamp(slot VulkanFrameSlot, s VulkanDiagnosticTimestampStage) bool -> TimestampStage(slot, s, false)

  private func ResolveDiagnosticTimestamp(slot VulkanFrameSlot, idx uint32) {
    if let st = timestampState {
      try {
        st.ResolveTimestampSlot(int32(idx),
          TimestampCtx(slot.LastCompletedSerial, slot.LastCompletedGlobalSubmissionSerial))
      } catch (_ Exception) { }
    }
  }

  private func SubmitDiagnosticTimestamp(slot VulkanFrameSlot) {
    if let st = timestampState {
      try {
        st.SubmitTimestampSlot(int32(activeFrameSlotIndex),
          TimestampCtx(slot.SubmissionSerial, slot.GlobalSubmissionSerial))
      } catch (_ Exception) { }
    }
  }

  private func RetireDetachedTimestampPool() {
    guard let st = timestampState else { return }
    if diagnostics != nil && !frameProfileOn && !st.HasTraceRecorder { return }
    for i in 0 ... 2 {
      if let slot = frameSlots.Slot(uint32(i)) { ResolveDiagnosticTimestamp(slot, uint32(i)) }
    }
    if diagnostics == nil && !frameProfileOn {
      try { st.DestroyTimestampQueryPool() } catch (_ Exception) { }
      if !st.HasLivePool { timestampState = nil }
    }
  }

  private func CaptureDiagnosticValidationBoundary() {
    guard let d = diagnostics else { return }
    try {
      if d.ValidationErrorCount != 0 && !d.FatalCaptured {
        CaptureDiagnosticFatal(int32(VkConstants.VK_ERROR_UNKNOWN), VulkanDiagnosticEventIds.ValidationMessage)
      }
    } catch (_ Exception) { }
  }

  private func CloseDiagnosticFrame(accepted bool) {
    if af.FrameId == 0uL { return }
    RecordDiagnosticEvent(VulkanDiagnosticEventIds.FrameEnd, VulkanDiagnosticCategories.Timing, 0uL, accepted ? 0 : 1, accepted ? 1uL : 0uL, 0uL)
    af.FrameId = 0uL
  }

  private func RecordDiagnosticEvent(
    id uint64, cat uint64, sev uint64, res int32, v0 uint64, v1 uint64) {
    TraceRecorder?.Instant(id, cat, TraceContext(), res, v0, v1)
    EmitDiag(id, cat, sev, res, v0, v1)
  }

  private func RecordDiagnosticResult(id uint64, r VkResult) {
    if IsPending(r) { return }
    TraceRecorder?.Instant(id, VulkanDiagnosticCategories.Timing, TraceContext(), int32(r), source: "result")
    guard let d = diagnostics else { return }
    try {
      d.RecordResult(id, int32(r), af.FrameId, uint64(boot.Queue),
        activeFrameSlot?.SubmissionSerial ?? 0uL, 0uL)
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticTiming(id uint64, cat uint64, t0 uint64, trace bool = true) {
    if t0 == 0uL { return }
    let rec = trace ? TraceRecorder : nil
    if diagnostics == nil && rec == nil { return }
    let t1 = uint64(Stopwatch.GetTimestamp())
    rec?.Duration(id, cat, TraceContext(), int64(t0), int64(t1), source: "cpu.instrumented")
    EmitStage(id, cat, t0, t1)
  }

  internal func RecordSdlWindowCreate(t0 uint64, t1 uint64) {
    if t0 != 0uL && t1 != 0uL {
      EmitStage(VulkanDiagnosticEventIds.SdlWindowCreate, VulkanDiagnosticCategories.Window, t0, t1, frame: 0uL, queueVal: 0uL, submission: 0uL)
    }
  }

  private func CaptureDiagnosticLiveMemory(id uint64) {
    guard let d = diagnostics else { return }
    try {
      d.CaptureLiveMemory(id, id == VulkanDiagnosticEventIds.FirstSuccessfulPresent ? firstPresTicks : 0uL)
    } catch (_ Exception) { }
  }

  private func AddBarriers(n int32) {
    if n <= 0 { return }
    guard let d = diagnostics else { return }
    try { d.AddCounter(VulkanCounterId.BarrierCount, uint64(n)) } catch (_ Exception) { }
  }

  private func CaptureDiagnosticWsi() {
    guard let d = diagnostics else { return }
    try {
      d.CaptureWsiFacts(DiagWinValue(), uint64(surface), DiagSwapchainValue(),
        af.FrameId, generation?.Generation ?? 0uL)
    } catch (_ Exception) { }
  }

  private func RemoveTextAtlasDiag() {
    let tok = textAtlasDiagToken
    if tok == 0uL { return }
    textAtlasDiagToken = 0uL
    diagnostics?.RemoveTextAtlasContribution(tok)
  }

  private func RecordDiagnosticPlan(
    t0 uint64, res VulkanSceneCompileResult, ops uint64, frame SceneFrame) {
    if diagnostics == nil && TraceRecorder == nil { return }
    RecordDiagnosticTiming(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.Timing, t0)
    if let rec = TraceRecorder {
      var ctx = TraceContext()
      ctx.SceneVersion = res.FrameVersion
      TracePlan(rec, ctx, uint64(res.DrawCount), ops, "scene.counters")
      TracePlan(rec, ctx, uint64(frame.LayerCount), uint64(frame.BackdropBlurCount), "scene.layers")
      TracePlan(rec, ctx, uint64(sceneCompiler.CacheHitCount),
        uint64(sceneCompiler.CacheCompileCount), "scene.retained.ranges")
      TracePlan(rec, ctx, uint64(sceneCompiler.RangeRetainedBytes),
        uint64(sceneCompiler.RangePeakBytes), "scene.retained.bytes")
    }
    guard let d = diagnostics else { return }
    try {
      var dirty = 0uL
      var reused = 0uL
      for i in 0 ... frame.ChunkCount { if frame.Chunks[i].Dirty { dirty++ } else { reused++ } }
      d.AddCounter(VulkanCounterId.PlanCompileCount)
      d.SetCounter(VulkanCounterId.DirtyChunkCount, dirty)
      d.SetCounter(VulkanCounterId.ReusedChunkCount, reused)
      EmitDiag(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan, 0uL, 0, uint64(res.DrawCount), ops)
      for i in 0 ... res.UnsupportedDetailCount {
        let u = res.UnsupportedDetails[i]
        EmitDiag(VulkanDiagnosticEventIds.SceneUnsupported, VulkanDiagnosticCategories.FramePlan, 0uL, int32(u.Primitive),
          uint64(int32(u.Blob)), uint64(int32(u.Field)), sample: u.OwnerId)
      }
      if res.UnsupportedDetailDropped != 0 {
        EmitDiag(VulkanDiagnosticEventIds.SceneUnsupportedDropped, VulkanDiagnosticCategories.FramePlan, 0uL, res.UnsupportedDetailDropped,
          uint64(res.UnsupportedDetailDropped), uint64(res.UnsupportedDetailCount))
      }
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticDamage(r VulkanDamageRegion, hasDmg bool) {
    var totalArea = 0uL
    var rectCnt = 0uL
    if hasDmg {
      if af.Partial && af.DamageRectCount > 1 {
        rectCnt = uint64(af.DamageRectCount)
        for i in 0 ... af.DamageRectCount {
          let dr = activeDamageRects[i]
          if !dr.IsEmpty { totalArea += uint64(dr.Width) * uint64(dr.Height) }
        }
      } else if !r.IsEmpty {
        rectCnt = 1uL
        totalArea = uint64(r.Width) * uint64(r.Height)
      }
    }
    if let rec = TraceRecorder {
      rec.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Instant, Ticks: Stopwatch.GetTimestamp() - rec.Origin,
        ThreadId: Environment.CurrentManagedThreadId, Context: TraceContext(),
        EventId: VulkanDiagnosticEventIds.DamageBuild, Category: VulkanDiagnosticCategories.FramePlan,
        X: r.X, Y: r.Y, Width: r.Width, Height: r.Height, Result: af.Partial ? 1 : 0,
        Value0: rectCnt, Value1: totalArea, Source: "frame.damage",
      })
    }
    if !hasDmg || totalArea == 0uL { return }
    guard let d = diagnostics else { return }
    try {
      d.AddDamage(rectCnt, totalArea)
      EmitDiag(VulkanDiagnosticEventIds.DamageBuild, VulkanDiagnosticCategories.FramePlan, 0uL, af.Partial ? 1 : 0,
        totalArea, uint64(r.Width) << 32 | uint64(r.Height))
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticUpload(t0 uint64, bytes uint64) {
    TraceDur(VulkanDiagnosticEventIds.UploadStage, t0, "upload.prepare")
    if bytes == 0uL { return }
    guard let d = diagnostics else { return }
    try {
      d.AddCounter(VulkanCounterId.UploadCount)
      d.AddCounter(VulkanCounterId.UploadBytes, bytes)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.UploadStage, VulkanDiagnosticCategories.Timing, t0, false)
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticRecord(
    t0 uint64, frame SceneFrame, res VulkanPrimitiveRecordResult) {
    if let rec = TraceRecorder {
      let ctx = TraceContext()
      rec.Duration(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.Timing, ctx,
        int64(t0), Stopwatch.GetTimestamp(), source: "command.record")
      rec.Instant(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.FramePlan, ctx,
        value0: res.drawCallCount, value1: res.pipelineChangeCount, source: "command.counters")
    }
    guard let d = diagnostics else { return }
    try {
      d.AddCounter(VulkanCounterId.RecordCount)
      d.AddCounter(VulkanCounterId.DrawCount, res.drawCallCount)
      d.AddCounter(VulkanCounterId.PipelineChangeCount, res.pipelineChangeCount)
      d.AddCounter(VulkanCounterId.DescriptorChangeCount, res.descriptorChangeCount)
      EmitDiag(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.FramePlan, 0uL, 0, res.drawCallCount, uint64(frame.DrawRefCount))
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.Timing, t0, false)
      CaptureDiagnosticResources()
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticSubmit(t0 uint64) {
    TraceDur(VulkanDiagnosticEventIds.Submit, t0, "submit.prepare-to-observed")
    guard let d = diagnostics else { return }
    try {
      if MarkOnce(8u) { RecordDiagnosticTiming(VulkanDiagnosticEventIds.FirstSubmit, VulkanDiagnosticCategories.Timing, t0, false) }
      d.AddCounter(VulkanCounterId.SubmitCount)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing, t0, false)
      if let slot = activeFrameSlot { d.CaptureSubmission(slot.SubmissionSerial, uint64(boot.Queue), 0uL) }
      CaptureDiagnosticResources()
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticPresent(t0 uint64) {
    TraceDur(VulkanDiagnosticEventIds.SwapchainPresent, t0, "present.prepare-to-observed")
    guard let d = diagnostics else { return }
    try {
      d.AddCounter(VulkanCounterId.PresentCount)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing, t0, false)
      CaptureDiagnosticWsi()
    } catch (_ Exception) { }
  }

  private func CaptureDiagnosticSwapchains() {
    if diagnostics == nil { return }
    try {
      var retImgs = 0uL
      for i in 0 ... retiredSwapchains.Count {
        retImgs += uint64(retiredSwapchains.Generation(i).ImageCount)
      }
      let live = generation != nil ? 1uL : 0uL
      let liveImgs = generation?.ImageCount ?? 0u
      let pay = if let b = generation?.EstimatedPayloadBytes { b.ToString() }
        else if live == 0uL { "0" } else { "null" }
      Console.Error.WriteLine("{\"kind\":\"swapchain\",\"window\":${DiagWinValue()}"
        + ",\"generation\":${generation?.Generation ?? 0uL},\"ticks\":${Stopwatch.GetTimestamp()}"
        + ",\"swapchainLiveCount\":$live,\"swapchainLiveImageCount\":$liveImgs"
        + ",\"swapchainRetiredCount\":${retiredSwapchains.Count}"
        + ",\"swapchainRetiredImageCount\":$retImgs,\"swapchainEstimatedPayloadBytes\":$pay}")
    } catch (_ Exception) { }
  }

  private func CaptureDiagnosticResources() {
    guard let d = diagnostics else { return }
    try {
    var allocBytes = 0uL
    var bgtAvail = 0u
    var bgtCur = 0u
    var bgt = 0uL
    var drvUse = 0uL
    var retBytes = 0uL
    if let a = memoryAllocator {
      let v = a.Counters
      let h = a.DeviceLocalHeap
      if a.BudgetSampleAvailable {
        bgtAvail = 1u
        bgt = uint64(a.HeapBudget(h))
        drvUse = uint64(a.HeapUsage(h))
      }
      d.SetMemoryPolicy(uint64(a.Headroom(h)), v.evictionCount, v.allocationRetryCount, v.pressureCount)
      if a.BudgetSampleCurrent { bgtCur = 1u }
      allocBytes = uint64(v.residentBytes)
      retBytes = uint64(v.retiredBytes)
      d.SetCounter(VulkanCounterId.AllocatorBytes, uint64(v.liveBytes) + retBytes)
      d.SetCounter(VulkanCounterId.VulkanDeviceMemoryAllocationCount, v.allocationEvents)
      d.SetCounter(VulkanCounterId.VulkanDeviceMemoryBytes, allocBytes)
    }
    var liveObj = 0uL
    if let acc = objectAccounting {
      liveObj = acc.LiveCount
      d.SetCounter(VulkanCounterId.VulkanObjectCount, liveObj)
      d.SetCounter(VulkanCounterId.VulkanObjectAllocationCount, acc.AllocationCount)
    }
    var cacheBytes = 0uL
    if let imgs = imageResources {
      let s = imgs.Stats
      cacheBytes += uint64(s.ResidentBytes)
      d.SetCounter(VulkanCounterId.ImageResidentBytes, uint64(s.ResidentBytes))
      d.SetCounter(VulkanCounterId.ImageLiveObjectCount, s.LiveObjectCount)
      d.SetPeakCounter(VulkanCounterId.ImagePeakResidentBytes, uint64(s.ResidentBytes))
      d.SetPeakCounter(VulkanCounterId.ImagePeakLiveObjectCount, s.LiveObjectCount)
    }
    if let atlas = textAtlas {
      let cnt = uint64(atlas.AtlasCount)
      let bytes = uint64(atlas.ResidentByteSize)
      let objs = atlas.LiveObjectCount()
      cacheBytes += bytes
      if textAtlasDiagToken == 0uL { textAtlasDiagToken = d.RegisterTextAtlasContribution() }
      if textAtlasDiagToken != 0uL { d.SetTextAtlasContribution(textAtlasDiagToken, cnt, bytes, objs) }
      d.SetPeakCounter(VulkanCounterId.TextAtlasPeakCount, cnt)
      d.SetPeakCounter(VulkanCounterId.TextAtlasPeakResidentBytes, bytes)
      d.SetPeakCounter(VulkanCounterId.TextAtlasPeakLiveObjectCount, objs)
    }
    if let r = primitiveRenderer {
      d.SetClipMaskFrameStats(r.ClipMaskFrameStats, r.ClipMaskFrameTotals)
      d.SetTextFrameStats(r.TextFrameStats)
    }
    d.SetTextCacheStats(TextLayouts.CacheStats(), TextShaping.RunShapeCacheStats())
    d.SetCounter(VulkanCounterId.CacheBytes, cacheBytes)
    d.CaptureResourceFacts(bgtAvail, bgtCur, bgt, drvUse, allocBytes, retBytes, liveObj)
    } catch (_ Exception) { }
  }

  private func CaptureDiagnosticFatal(code int32, value uint64) {
    guard let d = diagnostics else { return }
    try {
    if d.FatalCaptured { return }
    CaptureDiagnosticWsi()
    CaptureDiagnosticResources()
    if let slot = activeFrameSlot { d.CaptureSubmission(slot.SubmissionSerial, uint64(boot.Queue), 0uL) }
    d.CaptureFatal(code, value)
    } catch (_ Exception) { }
  }

  private func DeferForPendingReadbackSubmission() bool {
    if readbackRequest?.SubmissionPendingReconcile != true { return false }
    PollReadback()
    if readbackRequest?.SubmissionPendingReconcile != true { return false }
    frameFailureRetryable = true
    host.Wake()
    return true
  }

  private func RunReadbackPrerequisite(
    root Node?, portalRoot Node?, bg Color, dpi Vector2) WindowReadbackRequestStatus {
    BeginFrame()
    if !preAcquireReady && !frameBegun { return WindowReadbackRequestStatus.NotReady }
    forceRenderDemand = true
    Render(root, portalRoot, bg, dpi, nil)
    if !af.FrameRendered {
      return frameRenderDeferred || frameFailureRetryable || recreatePending ? WindowReadbackRequestStatus.NotReady : WindowReadbackRequestStatus.Failed
    }
    Present()
    if runtime?.Runtime.DeviceLost == true { return WindowReadbackRequestStatus.DeviceLost }
    if frameFailed { return WindowReadbackRequestStatus.Failed }
    if frameRenderDeferred || textRedrawPending { return WindowReadbackRequestStatus.NotReady }
    guard let curGen = generation else { return WindowReadbackRequestStatus.NotReady }
    readbackPrerequisiteFrame = sceneCompiler.Frame
    readbackPrerequisiteGeneration = curGen.Generation
    readbackPrerequisiteSceneVersion = af.SceneVer
    readbackPrerequisiteTextScaleX = ResolveScale(dpi.X)
    readbackPrerequisiteTextScaleY = ResolveScale(dpi.Y)
    return WindowReadbackRequestStatus.NotReady
  }

  internal func RequestReadback(
    root Node?, portalRoot Node?, background Color, dpi Vector2,
    region VulkanReadbackRegion, reusable ([]uint8)? = nil) WindowReadbackRequestStatus {
    PollQueueCompletion()
    if readbackPrerequisiteFrame == nil {
      readbackFailure = nil
      readbackGpuTiming = false
    }
    if disposed || frameFailed {
      ClearReadbackPrerequisite()
      return WindowReadbackRequestStatus.NotReady
    }
    if let cur = readbackRequest {
      if cur.State == VulkanReadbackState.Pending || cur.State == VulkanReadbackState.Complete
        || (cur.State != VulkanReadbackState.Idle && !ClearReadbackStorage()) { return WindowReadbackRequestStatus.Busy }
    }
    if frameBegun || offscreenRenderer?.HasActiveWork == true { return WindowReadbackRequestStatus.Busy }
    var capFrame SceneFrame?
    var (sx, sy) = (ResolveScale(dpi.X), ResolveScale(dpi.Y))
    if let pre = readbackPrerequisiteFrame {
      if queueStage != QueueStageIdle { return WindowReadbackRequestStatus.NotReady }
      guard let gen = generation else {
        ClearReadbackPrerequisite()
        return WindowReadbackRequestStatus.NotReady
      }
      if gen.Generation != readbackPrerequisiteGeneration
        || !Object.ReferenceEquals(sceneCompiler.Frame, pre)
        || sceneCompiler.LastResult.FrameVersion != readbackPrerequisiteSceneVersion {
        ClearReadbackPrerequisite()
      } else {
        capFrame = pre
        sx = readbackPrerequisiteTextScaleX
        sy = readbackPrerequisiteTextScaleY
      }
    }
    if capFrame == nil && queueStage != QueueStageIdle { return WindowReadbackRequestStatus.Busy }
    guard let active = runtime else { return WindowReadbackRequestStatus.NotReady }
    if active.Runtime.GetCompletedGraphicsSubmissionSerial(out var done) == VkConstants.VK_SUCCESS {
      completedSerial = done
      layerPool?.Collect(done)
    }
    if active.Runtime.DeviceLost || active.Runtime.Terminal { return WindowReadbackRequestStatus.DeviceLost }
    guard let gen = generation else { return WindowReadbackRequestStatus.NotReady }
    let ext = gen.Extent
    var plan VulkanReadbackPlan
    try { plan = VulkanReadbackPlan.Create(region, ext) } catch (_ Exception) { return WindowReadbackRequestStatus.Failed }
    if plan.ResourceByteSize > ReadbackBudgetBytes {
      readbackBudgetHits++
      return WindowReadbackRequestStatus.BudgetExceeded
    }
    if !ReadbackFormatSupported(VkConstants.VK_FORMAT_R8G8B8A8_UNORM) { return WindowReadbackRequestStatus.Failed }
    var req VulkanAsyncReadback?
    var reused = false
    var ownedLease VulkanSharedLease?
    var ownedTarget VulkanOffscreenTarget?
    try {
      if capFrame == nil { return RunReadbackPrerequisite(root, portalRoot, background, dpi) }
      if !capFrame.Scaled { ScaleSceneFrame(capFrame, sx, sy) }
      req = TryReuseReadback(ext, plan.ByteSize)
      reused = req != nil
      if req == nil && readbackRequest != nil { return WindowReadbackRequestStatus.Busy }
      if req == nil {
        guard let lease = VulkanSharedRuntime.TryAcquire() else { return WindowReadbackRequestStatus.NotReady }
        ownedLease = lease
        if memoryAllocator == nil || imageResources == nil {
          lease.Release()
          ownedLease = nil
          return WindowReadbackRequestStatus.NotReady
        }
        let target = VulkanOffscreenTarget(
          ext, plan.ByteSize, VkConstants.VK_FORMAT_R8G8B8A8_UNORM, textAtlas, objectAccounting,
          diagnostics, diagnostics != nil ? timestampState : nil,
          active.Runtime.QueueWorker.CreateMailbox(host.HasPresentationSurface ? host : nil),
          lease, colorGlyphAtlas)
        ownedTarget = target
        let created = VulkanAsyncReadback(target, lease, active.Runtime.Generation)
        ownedLease = nil
        ownedTarget = nil
        readbackRequest = created
        req = created
      }
      let r = req.Request(capFrame, VkClearColorValue{}, region, sx, sy, reusable)
      if r != VkConstants.VK_SUCCESS {
        let lost = r == VkConstants.VK_ERROR_DEVICE_LOST
        readbackFailure = InvalidOperationException(
          lost ? "Window capture failed: Vulkan device lost"
            : "Vulkan readback submission failed: $r")
        if lost {
          vkIgnore(() -> { req?.AbandonAfterDeviceLoss() })
          readbackAbandons++
        }
        ClearReadbackStorage()
        return lost ? WindowReadbackRequestStatus.DeviceLost : WindowReadbackRequestStatus.Failed
      }
      readbackRequest = req
      ClearReadbackPrerequisite()
      readbackReqs++
      return WindowReadbackRequestStatus.Accepted
    } catch (err Exception) {
      readbackFailure = err
      ClearReadbackPrerequisite()
      var handled = false
      if let a = req && Object.ReferenceEquals(readbackRequest, a)
        && (!reused || a.TargetPending || a.DeviceLossDetected) {
        if a.DeviceLossDetected || (!ClearReadbackStorage() && a.DeviceLossDetected) {
          AbandonReadbackAfterDeviceLoss()
        }
        handled = true
      }
      if !handled {
        if reused { vkIgnore(() -> { req?.Reset() }) }
        else { VulkanSharedRuntime.TryDispose(ownedTarget) }
      }
      if let l = ownedLease { vkIgnore(() -> { l.Release() }) }
      return WindowReadbackRequestStatus.Failed
    }
  }

  internal func RequestReadback(root Node?, bg Color, dpi Vector2) WindowReadbackRequestStatus ->
    RequestReadback(root, nil, bg, dpi)
  internal func RequestReadback(root Node?, portal Node?, bg Color, dpi Vector2) WindowReadbackRequestStatus ->
    generation != nil
      ? RequestReadback(root, portal, bg, dpi, VulkanReadbackPlan.Full(generation!!.Extent).Region)
      : WindowReadbackRequestStatus.NotReady
  internal func RequestReadback(
    root Node?, bg Color, dpi Vector2, region VulkanReadbackRegion) WindowReadbackRequestStatus ->
    RequestReadback(root, nil, bg, dpi, region)
  public func RequestCapture(
    root Node?, portal Node?, bg Color, dpi Vector2, reusable ([]uint8)? = nil) WindowReadbackRequestStatus ->
    generation != nil
      ? RequestReadback(root, portal, bg, dpi,
        VulkanReadbackPlan.Full(generation!!.Extent).Region, reusable)
      : WindowReadbackRequestStatus.NotReady

  public func PollCapture() WindowReadbackPollStatus {
    let r = PollReadback()
    if r == VkConstants.VK_SUCCESS { return WindowReadbackPollStatus.Complete }
    if r == VkConstants.VK_NOT_READY { return WindowReadbackPollStatus.NotReady }
    let lost = r == VkConstants.VK_ERROR_DEVICE_LOST
    readbackFailure = InvalidOperationException(
      lost ? "Window capture failed: Vulkan device lost" : "Vulkan readback completion failed: $r")
    return lost ? WindowReadbackPollStatus.DeviceLost : WindowReadbackPollStatus.Failed
  }

  public func TakeCaptureResult() WindowReadbackResult? -> TakeReadbackResult()

  internal func PollReadback() VkResult {
    guard let req = readbackRequest else { return VkConstants.VK_NOT_READY }
    let wasPend = req.State == VulkanReadbackState.Pending
    let r = req.PollCompletion()
    if r == VkConstants.VK_ERROR_DEVICE_LOST {
      readbackAbandons++
      ClearReadbackStorage()
    } else if wasPend && r == VkConstants.VK_SUCCESS && req.State == VulkanReadbackState.Complete {
      readbackDones++
      readbackGpuTiming = req.GpuTimingAvailable
    }
    return r
  }

  internal func TakeReadbackResult() VulkanReadbackResult? {
    guard let req = readbackRequest else { return nil }
    if req.State != VulkanReadbackState.Complete { return nil }
    let res = req.Result
    try { req.Reset() } catch (_ Exception) { return nil }
    return res
  }

  private func TryReuseReadback(ext VkExtent2D, bytes VkDeviceSize) VulkanAsyncReadback? {
    guard let req = readbackRequest else { return nil }
    if req.State != VulkanReadbackState.Idle { return nil }
    if req.Extent.width != ext.width || req.Extent.height != ext.height
      || bytes > req.StagingByteSize {
      try { req.Dispose() } catch (_ Exception) { return nil }
      readbackRequest = nil
      return nil
    }
    return req
  }

  private func ReadbackFormatSupported(fmt VkFormat) bool {
    var p = VkFormatProperties{}
    instanceDispatch.vkGetPhysicalDeviceFormatProperties(physicalDevice, fmt, &p)
    let req = uint32(VkConstants.VK_FORMAT_FEATURE_COLOR_ATTACHMENT_BIT)
      | uint32(VkConstants.VK_FORMAT_FEATURE_COLOR_ATTACHMENT_BLEND_BIT)
      | uint32(VkConstants.VK_FORMAT_FEATURE_TRANSFER_SRC_BIT)
    return (p.optimalTilingFeatures & req) == req
  }

  private func TryReadbackOp(req VulkanAsyncReadback, op Action, abandonOnLoss bool) bool {
    try {
      op()
      return true
    } catch (_ Exception) {
      if !abandonOnLoss || !req.DeviceLossDetected { return false }
      try {
        req.AbandonAfterDeviceLoss()
        return true
      } catch (_ Exception) { return false }
    }
  }

  private func DisposeReadback(mode int32) bool {
    ClearReadbackPrerequisite()
    guard let req = readbackRequest else { return true }
    let ok = if mode == 1 {
      readbackAbandons++
      TryReadbackOp(req, () -> { req.AbandonAfterDeviceLoss() }, false)
    } else if mode == 0 {
      TryReadbackOp(req, () -> { if req.TargetPending { req.DrainAndDispose() } else { req.Dispose() } }, false)
    } else {
      (mode != 3 || TryReadbackOp(req, () -> { req.ConfirmDeviceIdleForTeardown() }, true))
        && TryReadbackOp(req, () -> { req.DrainAndDispose() }, true)
    }
    if !ok { return false }
    readbackRequest = nil
    return true
  }

  private func ClearReadbackStorage() bool -> DisposeReadback(0)
  private func AbandonReadbackAfterDeviceLoss() { let _ = DisposeReadback(1) }
  private func DrainReadbackForClose(idleDone bool) bool -> DisposeReadback(idleDone ? 3 : 2)

  private func ClearReadbackPrerequisite() {
    readbackPrerequisiteFrame = nil
    readbackPrerequisiteGeneration = 0uL
    readbackPrerequisiteSceneVersion = 0uL
    readbackPrerequisiteTextScaleX = 1.0F
    readbackPrerequisiteTextScaleY = 1.0F
  }

  internal func CreateOffscreenSession(closed CancellationToken) OffscreenRenderSessionResult {
    guard let active = runtime else { return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady, Error: "" } }
    if active.Runtime.DeviceLost || active.Runtime.Terminal {
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.DeviceLost, Error: "" }
    }
    var shared VulkanSharedLease?
    try {
      shared = VulkanSharedRuntime.TryAcquire()
      guard let lease = shared else { return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady, Error: "" } }
      let r = VulkanOffscreenRenderer(lease, () -> host.Wake(), true, true)
      return OffscreenRenderSessionResult{
        Status: OffscreenRenderStatus.Success, Session: OffscreenRenderSession(r, closed), Error: "",
      }
    } catch (err Exception) {
      shared?.Release()
      return OffscreenRenderSessionResult{
        Status: active.Runtime.DeviceLost ? OffscreenRenderStatus.DeviceLost : OffscreenRenderStatus.Failed, Error: err.Message,
      }
    }
  }

  internal func RenderOffscreenAsync(
    root Cell, opts OffscreenRenderOptions, cancel CancellationToken,
    ownerClosed CancellationToken, reusable WindowCapture?,
    renderWindow Window? = nil) Task[OffscreenRenderResult] {
    VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(this)
    guard let active = runtime else {
      vkCheck(root.contextWindow == nil,
        "The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
      let st = cancel.IsCancellationRequested || ownerClosed.IsCancellationRequested
        ? OffscreenRenderStatus.Cancelled : OffscreenRenderStatus.NotReady
      return Task.FromResult(OffscreenRenderResult{ Status: st, Error: "" })
    }
    var r = offscreenRenderer
    if r == nil || r.RuntimeLease == nil {
      r?.Dispose()
      guard let lease = VulkanSharedRuntime.TryAcquire() else {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady, Error: "" })
      }
      r = VulkanOffscreenRenderer(lease, () -> host.Wake(), true, false)
      offscreenRenderer = r
    }
    let busy = readbackRequest?.IsPending == true || readbackRequest?.State == VulkanReadbackState.Complete
      || readbackPrerequisiteFrame != nil
    let canStart = !frameBegun && queueStage == QueueStageIdle
      && !active.Runtime.QueueWorker.HasOutstandingWork
    return r.RenderOffscreenAsync(root, opts, cancel, ownerClosed, reusable, renderWindow,
      canStart, busy, () -> { CancelDeferredInitialFrame() })
  }

  internal func OpenGpuSurfaceSession(window Window) GpuSurfaceSessionResult {
    if disposed { return GpuSurfaceSessionResult(GS.Closed) }
    guard let active = runtime else { return GpuSurfaceSessionResult(GS.Busy) }
    if active.Runtime.DeviceLost { return GpuSurfaceSessionResult(GS.DeviceLost) }
    if active.Runtime.Dispatch.ExternalMemoryKinds == 0u && !active.Runtime.Dispatch.MetalObjects {
      return GpuSurfaceSessionResult(GS.Unsupported,
        detail: "GPU surface external memory extension is unavailable")
    }
    if let list = gpuSurfaceSessions {
      var i = list.Count - 1
      while i >= 0 {
        if list[i].NativeDisposed { list.RemoveAt(i) }
        i--
      }
    }
    guard let lease = VulkanSharedRuntime.TryAcquire() else { return GpuSurfaceSessionResult(GS.Closed) }
    try {
      let s = GpuSurfaceSession(window, lease)
      gpuSurfaceSessions ??= List[GpuSurfaceSession]()
      gpuSurfaceSessions?.Add(s)
      return GpuSurfaceSessionResult(GS.Success, s)
    } catch (err InvalidOperationException) {
      lease.Release()
      return GpuSurfaceSessionResult(GS.Failed, detail: err.Message)
    }
  }

  private func CloseExternalSessions(status GpuSurfaceStatus) {
    guard let list = gpuSurfaceSessions else { return }
    for s in list { externalCloseError ??= s.Close(status) }
    gpuSurfaceSessions = nil
  }

  public func ServiceExternalImageCompletion() {
    ServiceRecoveryQueueCompletion()
    readbackRequest?.PollCompletion()
  }
}

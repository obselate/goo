package Goo

import System.Diagnostics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices

internal unsafe partial class VulkanWindowTarget {
  private var pendingTraceContext FrameTraceContext
  private var activeTraceContext FrameTraceContext
  private var pendingTraceId string?
  private var activeTraceId string?
  private var profileGpuTraceId string?
  private var retainedMemoryTraceId string?
  private let frameProfileEnabled bool = System.Environment.GetEnvironmentVariable("GOO_FRAME_PROFILE") == "1"
  private var frameProfileCapabilitiesReported bool

  public func BeginPump(recorder FrameRecorder, context FrameTraceContext) {
    pendingTraceContext = context
    pendingTraceId = recorder.TraceId
    Sample(recorder, false, true)
    if retainedMemoryTraceId != recorder.TraceId {
      retainedMemoryTraceId = recorder.TraceId
      var memoryContext = context
      memoryContext.SceneVersion = sceneCompiler.LastResult.FrameVersion
      recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
        memoryContext, value0: uint64(sceneCompiler.RetainedOwnerCount), value1: uint64(sceneCompiler.Frame.Transforms.Length),
        source: "scene.retained.metadata")
      recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
        memoryContext, value0: uint64(sceneCompiler.RangeRetainedBytes), value1: uint64(sceneCompiler.RangePeakBytes),
        source: "scene.retained.bytes")
      recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
        memoryContext, value0: uint64(sceneCompiler.Frame.LayerCoverage.Length),
        value1: uint64(Unsafe.SizeOf[VulkanSceneLayerCoverage]()), source: "scene.retained.layers")
      recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
        memoryContext, value0: uint64(sceneCompiler.Frame.Layers.Length),
        value1: uint64(Unsafe.SizeOf[LayerRecord]()), source: "scene.retained.layer-records")
    }
    EnsureDiagnosticTimestamp()
    if profileGpuTraceId != recorder.TraceId {
      profileGpuTraceId = recorder.TraceId
      var gpuContext = context
      gpuContext.DeviceId = uint64(device)
      gpuContext.DeviceGeneration = runtime?.Runtime.Generation ?? 0uL
      recorder.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Metadata, Ticks: Stopwatch.GetTimestamp() - recorder.Origin,
        Context: gpuContext, Name: "gpu.timestamp", Source: "vulkan.timestamp",
        Validity: if timestampState?.TimestampQueriesSupported ?? false { "available" } else { "unavailable" },
        Value0: uint64(timestampValidBits), Value1: uint64(timestampPeriod * 1000.0F),
      })
    }
  }

  internal func LayerPromotionReasons(node Node) VulkanLayerPromotionReasons ->
    sceneCompiler.LayerPromotionReasons(node)

  internal func FormatLayerPromotionProfile() string ->
    sceneCompiler.FormatLayerPromotionProfile()

  private func EnsureDiagnosticTimestamp() {
    if timestampState == nil {
      if dispatch.vkCreateQueryPool == nil { LoadTimestampDispatch() }
      guard let activeRuntime = runtime else { return }
      let state = VulkanDiagnosticTimestampState(diagnostics, windowObjectAccounting)
      timestampState = state
      state.CreateTimestampQueryPool(device, dispatch, timestampValidBits,
        timestampPeriod, timestampComputeAndGraphics, activeRuntime)
    }
    if frameProfileEnabled && !frameProfileCapabilitiesReported {
      frameProfileCapabilitiesReported = true
      System.Console.WriteLine("[goo.profile.gpu] supported=${timestampState?.TimestampQueriesSupported == true} valid_bits=$timestampValidBits period_ns=$timestampPeriod")
    }
  }

  public func Sample(recorder FrameRecorder, force bool, includeShared bool) {
    if includeShared {
      runtime?.Runtime.MemoryAllocator.ProfileSnapshot(recorder, force)
      TextShaping.ProfileResources(recorder)
      runtime?.Runtime.PrimitiveState.ProfileResources(recorder)
      runtime?.Runtime.PipelineCache.ProfileResources(recorder)
      runtime?.Runtime.ImageIdentityRegistry.ProfileResources(recorder)
    }
    ProfileSwapchains(recorder)
  }

  private func ProfileSwapchains(recorder FrameRecorder) {
    generation?.Profile(recorder)
    for i in 0 ... retiredSwapchains.Count {
      retiredSwapchains.Generation(i).Profile(recorder, retired: true)
    }
  }

  public func Describe() FrameTraceRecord {
    var properties = VkPhysicalDeviceProperties{}
    instanceDispatch.vkGetPhysicalDeviceProperties(physicalDevice, &properties)
    return FrameTraceRecord{
      Kind: FrameTraceKind.Metadata,
      Context: FrameTraceContext{ DeviceId: uint64(device), DeviceGeneration: runtime?.Runtime.Generation ?? 0uL },
      Name: Marshal.PtrToStringUTF8(nint(&properties.deviceName[0])),
      Source: "vulkan.device", Validity: "available",
      Value0: uint64(properties.vendorID), Value1: uint64(properties.deviceID),
    }
  }

  private prop TraceRecorder FrameRecorder? {
    get {
      let current = FrameRecorder.Current
      return if current != nil && current.TraceId == activeTraceId { current } else { nil }
    }
  }

  private func TraceContext() FrameTraceContext {
    var context = activeTraceContext
    context.FrameId = activeFrameId
    context.DeviceId = uint64(device)
    context.DeviceGeneration = runtime?.Runtime.Generation ?? 0uL
    if let current = generation { context.Generation = current.Generation }
    return context
  }

  internal prop ClipMaskFrameTotals VulkanScissorTableTotals {
    get -> primitiveRenderer?.ClipMaskFrameTotals ?? VulkanScissorTableTotals{}
  }

  public prop Active bool { get -> diagnostics != nil }

  public func Record(stage FrameProfileStage, start FrameProfilePoint, end FrameProfilePoint, result int32) ->
    RecordDerived(stage, end.Ticks - start.Ticks, end.Bytes - start.Bytes)

  public func RecordDerived(stage FrameProfileStage, ticks int64, bytes int64) {
    if diagnostics == nil { return }
    let eventId = DiagnosticCpuStageEvent(stage)
    if eventId == VulkanDiagnosticEventIds.None { return }
    EmitDiag(eventId, VulkanDiagnosticCategories.Timing, 0uL, int32(stage),
      ticks < 0L ? 0uL : uint64(ticks), bytes < 0L ? 0uL : uint64(bytes), sample: uint64(int32(stage)))
  }

  private func DiagnosticCpuStageEvent(stage FrameProfileStage) uint64 {
    if stage == FrameProfileStage.Events { return VulkanDiagnosticEventIds.EventWait }
    if stage == FrameProfileStage.Input || stage == FrameProfileStage.Motion
      || stage == FrameProfileStage.Transitions || stage == FrameProfileStage.InputTree {
      return VulkanDiagnosticEventIds.StatePropagation
    }
    if stage == FrameProfileStage.Reconcile || stage == FrameProfileStage.Build
      || stage == FrameProfileStage.Diff || stage == FrameProfileStage.StyleResolve {
      return VulkanDiagnosticEventIds.Reconciliation
    }
    return stage == FrameProfileStage.Layout ? VulkanDiagnosticEventIds.Layout : VulkanDiagnosticEventIds.None
  }

  private func DiagnosticTimestamp() uint64 ->
    if diagnostics == nil && TraceRecorder == nil { 0uL } else { uint64(Stopwatch.GetTimestamp()) }

  private func DiagnosticWindowValue() uint64 ->
    if diagnostics == nil && !frameProfileEnabled { 0uL } else { diagnosticWindowHandle }

  private func DiagnosticQueueValue() uint64 -> if diagnostics == nil { 0uL } else { uint64(queue) }

  private func DiagnosticSubmissionValue() uint64 ->
    if diagnostics == nil { 0uL } else { activeFrameSlot?.SubmissionSerial ?? 0uL }

  private func DiagnosticSwapchainValue() uint64 ->
    if diagnostics == nil { 0uL } else { if let current = generation { uint64(current.Handle) } else { 0uL } }

  private func DiagnosticGenerationValue() uint64 ->
    if diagnostics == nil { 0uL } else { generation?.Generation ?? 0uL }

  private func EmitDiag(eventId uint64, category uint64, severity uint64, result int32,
    value0 uint64, value1 uint64, sample uint64 = 0uL, submission uint64? = nil) {
      guard let current = diagnostics else { return }
      try {
        current.Record(0uL, 0uL, 0uL, DiagnosticWindowValue(), activeFrameId, sample,
          DiagnosticQueueValue(), submission ?? DiagnosticSubmissionValue(), 0uL, 0uL,
          eventId, category, severity, result, value0, value1)
      } catch (_ Exception) { }
    }

  private func EmitStage(eventId uint64, category uint64, start uint64, end uint64,
    frame uint64? = nil, queueVal uint64? = nil, submission uint64? = nil) {
      guard let current = diagnostics else { return }
      try {
        current.RecordStage(0uL, 0uL, 0uL, DiagnosticWindowValue(), frame ?? activeFrameId, 0uL,
          queueVal ?? DiagnosticQueueValue(), submission ?? DiagnosticSubmissionValue(), 0uL,
          eventId, category, start, end)
      } catch (_ Exception) { }
    }

  private func CaptureDiagnosticTimestampCapabilities() {
    if diagnostics == nil { return }
    EmitDiag(VulkanDiagnosticEventIds.GpuTimestamp, VulkanDiagnosticCategories.Timing, 0uL, 0,
      uint64(timestampValidBits), uint64(timestampPeriod * 1000.0F), submission: 0uL)
    EmitDiag(VulkanDiagnosticEventIds.GpuTimestamp, VulkanDiagnosticCategories.Timing, 0uL, 0,
      timestampComputeAndGraphics == VkConstants.VK_TRUE ? 1uL : 0uL, 0uL, submission: 0uL)
  }

  private func TimestampCtx(submission uint64, completionSerial uint64 = 0uL) VulkanDiagnosticTimestampContext ->
    VulkanDiagnosticTimestampContext{
      window: DiagnosticWindowValue(), frame: activeFrameId,
      queue: DiagnosticQueueValue(), submission: submission, completionSerial: completionSerial,
    }

  private func DiagnosticTimestampRecordingContext(slot VulkanFrameSlot) VulkanDiagnosticTimestampContext ->
    TimestampCtx(slot.NextSubmissionSerial)

  private func DiagnosticTimestampSubmittedContext(slot VulkanFrameSlot) VulkanDiagnosticTimestampContext ->
    TimestampCtx(slot.SubmissionSerial, slot.GlobalSubmissionSerial)

  private func DiagnosticTimestampCompletedContext(slot VulkanFrameSlot) VulkanDiagnosticTimestampContext ->
    TimestampCtx(slot.LastCompletedSerial, slot.LastCompletedGlobalSubmissionSerial)

  private func ResetDiagnosticTimestamp(slot VulkanFrameSlot) {
    if diagnostics == nil && FrameRecorder.Current == nil && !frameProfileEnabled {
      RetireDetachedTimestampPool()
      return
    }
    try {
      if frameProfileEnabled { EnsureDiagnosticTimestamp() }
      if let current = timestampState {
        if current.ResetTimestampQueries(
          slot.CommandBuffer, int32(activeFrameSlotIndex), DiagnosticTimestampRecordingContext(slot)) {
          current.TraceSlot(int32(activeFrameSlotIndex), TraceRecorder, TraceContext())
          BeginDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Frame)
        }
      }
    } catch (_ Exception) { }
  }

  private func BeginDiagnosticTimestamp(slot VulkanFrameSlot, stage VulkanDiagnosticTimestampStage) bool {
    if diagnostics == nil && FrameRecorder.Current == nil && !frameProfileEnabled { return false }
    try {
      return timestampState?.BeginTimestampStage(slot.CommandBuffer, int32(activeFrameSlotIndex),
        stage, DiagnosticTimestampRecordingContext(slot)) ?? false
    } catch (_ Exception) { return false }
  }

  private func EndDiagnosticTimestamp(slot VulkanFrameSlot, stage VulkanDiagnosticTimestampStage) bool {
    if diagnostics == nil && FrameRecorder.Current == nil && !frameProfileEnabled { return false }
    try {
      return timestampState?.EndTimestampStage(slot.CommandBuffer, int32(activeFrameSlotIndex),
        stage, DiagnosticTimestampRecordingContext(slot)) ?? false
    } catch (_ Exception) { return false }
  }

  private func ResolveDiagnosticTimestamp(slot VulkanFrameSlot, slotIndex uint32) {
    if timestampState == nil { return }
    try {
      timestampState!!.ResolveTimestampSlot(int32(slotIndex), DiagnosticTimestampCompletedContext(slot))
    } catch (_ Exception) { }
  }

  private func SubmitDiagnosticTimestamp(slot VulkanFrameSlot) {
    if timestampState == nil { return }
    try {
      timestampState!!.SubmitTimestampSlot(int32(activeFrameSlotIndex), DiagnosticTimestampSubmittedContext(slot))
    } catch (_ Exception) { }
  }

  private func RetireDetachedTimestampPool() {
    guard let state = timestampState else { return }
    if diagnostics != nil && !frameProfileEnabled && !state.HasTraceRecorder { return }
    for i in 0 ... 2 {
      if let slot = frameSlots.Slot(uint32(i)) { ResolveDiagnosticTimestamp(slot, uint32(i)) }
    }
    if diagnostics == nil && !frameProfileEnabled {
      DestroyDiagnosticTimestampPool()
      if !state.HasLivePool { timestampState = nil }
    }
  }

  private func DestroyDiagnosticTimestampPool() {
    try { timestampState?.DestroyTimestampQueryPool() } catch (_ Exception) { }
  }

  private func ForceDestroyDiagnosticTimestampPool() bool {
    try { return timestampState?.ForceDestroyTimestampQueryPool() ?? false } catch (_ Exception) { return false }
  }

  private func AbandonDiagnosticTimestampPool() {
    try { timestampState?.AbandonTimestampQueryPool() } catch (_ Exception) { }
  }

  private func CaptureDiagnosticValidationBoundary() {
    guard let current = diagnostics else { return }
    try {
      if current.ValidationErrorCount != 0 && !current.FatalCaptured {
        CaptureDiagnosticFatal(int32(VkConstants.VK_ERROR_UNKNOWN), VulkanDiagnosticEventIds.ValidationMessage)
      }
    } catch (_ Exception) { }
  }

  private func CloseDiagnosticFrame(submissionAccepted bool) {
    if activeFrameId == 0uL { return }
    try {
      RecordDiagnosticEvent(VulkanDiagnosticEventIds.FrameEnd, VulkanDiagnosticCategories.Timing, 0uL,
        submissionAccepted ? 0 : 1, submissionAccepted ? 1uL : 0uL, 0uL)
    } catch (_ Exception) { }
    activeFrameId = 0uL
  }

  private func CaptureDiagnosticDeviceFacts(properties VkPhysicalDeviceProperties) {
    guard let current = diagnostics else { return }
    try {
      current.CaptureDeviceFacts(properties.apiVersion, properties.driverVersion, properties.vendorID,
        properties.deviceID, properties.deviceType, &properties.deviceName[0], 1u, 1u, 1u)
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticEvent(eventId uint64, category uint64, severity uint64,
    result int32, value0 uint64, value1 uint64) {
      if let recorder = TraceRecorder {
        recorder.Instant(eventId, category, TraceContext(), result, value0, value1)
      }
      EmitDiag(eventId, category, severity, result, value0, value1)
    }

  private func RecordDiagnosticResult(eventId uint64, result VkResult) {
    if result == VkConstants.VK_NOT_READY || result == VkConstants.VK_TIMEOUT { return }
    if let recorder = TraceRecorder {
      recorder.Instant(eventId, VulkanDiagnosticCategories.Timing, TraceContext(), int32(result), source: "result")
    }
    guard let current = diagnostics else { return }
    try {
      current.RecordResult(eventId, int32(result), activeFrameId,
        DiagnosticQueueValue(), DiagnosticSubmissionValue(), 0uL)
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticTiming(eventId uint64, category uint64, start uint64, recordTrace bool = true) {
    if start == 0uL { return }
    let recorder = recordTrace ? TraceRecorder : nil
    if diagnostics == nil && recorder == nil { return }
    let end = uint64(Stopwatch.GetTimestamp())
    if let active = recorder {
      active.Duration(eventId, category, TraceContext(), int64(start), int64(end), source: "cpu.instrumented")
    }
    EmitStage(eventId, category, start, end)
  }

  internal func RecordSdlWindowCreate(startTicks uint64, endTicks uint64) {
    if startTicks == 0uL || endTicks == 0uL || diagnostics == nil { return }
    EmitStage(VulkanDiagnosticEventIds.SdlWindowCreate, VulkanDiagnosticCategories.Window,
      startTicks, endTicks, frame: 0uL, queueVal: 0uL, submission: 0uL)
  }

  private func RecordFirstSuccessfulPresent() {
    if startupFirstPresentRecorded || diagnostics == nil { return }
    startupFirstPresentRecorded = true
    let end = uint64(Stopwatch.GetTimestamp())
    startupFirstPresentTicks = end
    let current = diagnostics!!
    let start = current.OriginTicks == 0uL ? end : current.OriginTicks
    EmitStage(VulkanDiagnosticEventIds.FirstSuccessfulPresent, VulkanDiagnosticCategories.Timing, start, end)
  }

  private func CaptureDiagnosticLiveMemory(eventId uint64) {
    guard let current = diagnostics else { return }
    try {
      current.CaptureLiveMemory(eventId,
        eventId == VulkanDiagnosticEventIds.FirstSuccessfulPresent ? startupFirstPresentTicks : 0uL)
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticPlan(start uint64, result VulkanSceneCompileResult,
    planCounters ScenePlanCounters, frame SceneFrame) {
      if diagnostics == nil && TraceRecorder == nil { return }
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.Timing, start)
      if let recorder = TraceRecorder {
        var context = TraceContext()
        context.SceneVersion = result.FrameVersion
        recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
          context, value0: uint64(result.DrawCount), value1: uint64(planCounters.RecordOperations),
          source: "scene.counters")
        recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
          context, value0: uint64(frame.LayerCount), value1: uint64(frame.BackdropBlurCount),
          source: "scene.layers")
        recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
          context, value0: uint64(sceneCompiler.CacheHitCount), value1: uint64(sceneCompiler.CacheCompileCount),
          source: "scene.retained.ranges")
        recorder.Instant(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan,
          context, value0: uint64(sceneCompiler.RangeRetainedBytes), value1: uint64(sceneCompiler.RangePeakBytes),
          source: "scene.retained.bytes")
      }
      guard let current = diagnostics else { return }
      try {
        var dirtyChunkCount uint64 = 0uL
        var reusedChunkCount uint64 = 0uL
        for i in 0 ... frame.ChunkCount {
          if frame.Chunks[i].Dirty { dirtyChunkCount++ } else { reusedChunkCount++ }
        }
        current.AddCounter(VulkanCounterId.PlanCompileCount)
        current.SetCounter(VulkanCounterId.DirtyChunkCount, dirtyChunkCount)
        current.SetCounter(VulkanCounterId.ReusedChunkCount, reusedChunkCount)
        EmitDiag(VulkanDiagnosticEventIds.PlanCompile, VulkanDiagnosticCategories.FramePlan, 0uL, 0,
          uint64(result.DrawCount), uint64(planCounters.RecordOperations))
        for i in 0 ... result.UnsupportedDetailCount {
          let detail = result.UnsupportedDetails[i]
          EmitDiag(VulkanDiagnosticEventIds.SceneUnsupported, VulkanDiagnosticCategories.FramePlan, 0uL,
            int32(detail.Primitive), uint64(int32(detail.Blob)), uint64(int32(detail.Field)), sample: detail.OwnerId)
        }
        if result.UnsupportedDetailDropped != 0 {
          EmitDiag(VulkanDiagnosticEventIds.SceneUnsupportedDropped, VulkanDiagnosticCategories.FramePlan, 0uL,
            result.UnsupportedDetailDropped, uint64(result.UnsupportedDetailDropped), uint64(result.UnsupportedDetailCount))
        }
      } catch (_ Exception) { }
    }

  private func RecordDiagnosticDamage(region VulkanDamageRegion, hasDamage bool) {
    if let recorder = TraceRecorder {
      recorder.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Instant,
        Ticks: Stopwatch.GetTimestamp() - recorder.Origin, ThreadId: System.Environment.CurrentManagedThreadId,
        Context: TraceContext(), EventId: VulkanDiagnosticEventIds.DamageBuild,
        Category: VulkanDiagnosticCategories.FramePlan, X: region.X, Y: region.Y,
        Width: region.Width, Height: region.Height, Result: activePartialRedraw ? 1 : 0,
        Value0: hasDamage ? 1uL : 0uL, Source: "frame.damage",
      })
    }
    if !hasDamage || region.IsEmpty { return }
    guard let current = diagnostics else { return }
    try {
      let area = uint64(region.Width) * uint64(region.Height)
      current.AddDamage(1uL, area)
      EmitDiag(VulkanDiagnosticEventIds.DamageBuild, VulkanDiagnosticCategories.FramePlan, 0uL,
        activePartialRedraw ? 1 : 0, area, uint64(region.Width) << 32 | uint64(region.Height))
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticUpload(start uint64, bytes uint64) {
    if let recorder = TraceRecorder {
      recorder.Duration(VulkanDiagnosticEventIds.UploadStage, VulkanDiagnosticCategories.Timing,
        TraceContext(), int64(start), Stopwatch.GetTimestamp(), source: "upload.prepare")
    }
    if bytes == 0uL { return }
    guard let current = diagnostics else { return }
    try {
      current.AddCounter(VulkanCounterId.UploadCount)
      current.AddCounter(VulkanCounterId.UploadBytes, bytes)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.UploadStage, VulkanDiagnosticCategories.Timing, start, recordTrace: false)
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticRecord(start uint64, frame SceneFrame, recordResult VulkanPrimitiveRecordResult) {
    if let recorder = TraceRecorder {
      let context = TraceContext()
      recorder.Duration(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.Timing,
        context, int64(start), Stopwatch.GetTimestamp(), source: "command.record")
      recorder.Instant(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.FramePlan,
        context, value0: recordResult.drawCallCount, value1: recordResult.pipelineChangeCount,
        source: "command.counters")
    }
    guard let current = diagnostics else { return }
    try {
      current.AddCounter(VulkanCounterId.RecordCount)
      current.AddCounter(VulkanCounterId.DrawCount, recordResult.drawCallCount)
      current.AddCounter(VulkanCounterId.PipelineChangeCount, recordResult.pipelineChangeCount)
      current.AddCounter(VulkanCounterId.DescriptorChangeCount, recordResult.descriptorChangeCount)
      EmitDiag(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.FramePlan, 0uL, 0,
        recordResult.drawCallCount, uint64(frame.DrawRefCount))
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.CommandRecord, VulkanDiagnosticCategories.Timing, start, recordTrace: false)
      CaptureDiagnosticResources()
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticSubmit(start uint64) {
    if let recorder = TraceRecorder {
      recorder.Duration(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing,
        TraceContext(), int64(start), Stopwatch.GetTimestamp(), source: "submit.prepare-to-observed")
    }
    guard let current = diagnostics else { return }
    try {
      if !startupFirstSubmitRecorded {
        startupFirstSubmitRecorded = true
        RecordDiagnosticTiming(VulkanDiagnosticEventIds.FirstSubmit, VulkanDiagnosticCategories.Timing, start, recordTrace: false)
      }
      current.AddCounter(VulkanCounterId.SubmitCount)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.Submit, VulkanDiagnosticCategories.Timing, start, recordTrace: false)
      if let slot = activeFrameSlot {
        current.CaptureSubmission(slot.SubmissionSerial, DiagnosticQueueValue(), 0uL)
      }
      CaptureDiagnosticResources()
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticPresent(start uint64) {
    if let recorder = TraceRecorder {
      recorder.Duration(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing,
        TraceContext(), int64(start), Stopwatch.GetTimestamp(), source: "present.prepare-to-observed")
    }
    guard let current = diagnostics else { return }
    try {
      current.AddCounter(VulkanCounterId.PresentCount)
      RecordDiagnosticTiming(VulkanDiagnosticEventIds.SwapchainPresent, VulkanDiagnosticCategories.Timing, start, recordTrace: false)
      CaptureDiagnosticWsi()
    } catch (_ Exception) { }
  }

  private func RecordDiagnosticBarrier() -> RecordDiagnosticBarrierCount(1)

  private func RecordDiagnosticBarrierCount(count int32) {
    if count <= 0 || diagnostics == nil { return }
    try { diagnostics!!.AddCounter(VulkanCounterId.BarrierCount, uint64(count)) } catch (_ Exception) { }
  }

  private func RecordDiagnosticPass() {
    if diagnostics == nil { return }
    try { diagnostics!!.AddCounter(VulkanCounterId.PassCount) } catch (_ Exception) { }
  }

  private func CaptureDiagnosticWsi() {
    guard let current = diagnostics else { return }
    try {
      current.CaptureWsiFacts(DiagnosticWindowValue(), uint64(surface),
        DiagnosticSwapchainValue(), activeFrameId, DiagnosticGenerationValue())
    } catch (_ Exception) { }
  }

  private func RemoveTextAtlasDiagnosticContribution() {
    let token = textAtlasDiagnosticsToken
    if token == 0uL { return }
    textAtlasDiagnosticsToken = 0uL
    diagnostics?.RemoveTextAtlasContribution(token)
  }

  private func PublishTextAtlasDiagnosticContribution(current VulkanDiagnostics, stats VulkanTextAtlasSetStats) {
    if textAtlasDiagnosticsToken == 0uL {
      textAtlasDiagnosticsToken = current.RegisterTextAtlasContribution()
    }
    if textAtlasDiagnosticsToken != 0uL {
      current.SetTextAtlasContribution(textAtlasDiagnosticsToken,
        uint64(stats.AtlasCount), uint64(stats.ResidentByteSize), stats.LiveObjectCount)
    }
  }

  private func CaptureDiagnosticSwapchains() {
    if diagnostics == nil { return }
    try {
      var retiredImageCount uint64 = 0uL
      for index in 0 ... retiredSwapchains.Count {
        retiredImageCount += uint64(retiredSwapchains.Generation(index).ImageCount)
      }
      let liveCount = generation != nil ? 1uL : 0uL
      let liveImageCount = generation?.ImageCount ?? 0u
      let payload = if let bytes = generation?.EstimatedPayloadBytes { bytes.ToString() }
        else { liveCount == 0uL ? "0" : "null" }
      Console.Error.WriteLine("{\"kind\":\"swapchain\",\"window\":${DiagnosticWindowValue()},\"generation\":${DiagnosticGenerationValue()},\"ticks\":${Stopwatch.GetTimestamp()},\"swapchainLiveCount\":${liveCount},\"swapchainLiveImageCount\":${liveImageCount},\"swapchainRetiredCount\":${retiredSwapchains.Count},\"swapchainRetiredImageCount\":${retiredImageCount},\"swapchainEstimatedPayloadBytes\":${payload}}")
    } catch (_ Exception) { }
  }

  private func CaptureDiagnosticResources() {
    guard let current = diagnostics else { return }
    try {
      var heapAllocated uint64 = 0uL
      var heapBudgetAvailable uint32 = 0u
      var heapBudgetSampleCurrent uint32 = 0u
      var heapBudget uint64 = 0uL
      var driverHeapUsage uint64 = 0uL
      var retiredBytes uint64 = 0uL
      if let allocator = memoryAllocator {
        let values = allocator.Counters
        let heap = allocator.DeviceLocalHeap
        if allocator.BudgetSampleAvailable {
          heapBudgetAvailable = 1u
          heapBudget = uint64(allocator.HeapBudget(heap))
          driverHeapUsage = uint64(allocator.HeapUsage(heap))
        }
        current.SetMemoryPolicy(uint64(allocator.Headroom(heap)), values.evictionCount,
          values.allocationRetryCount, values.pressureCount)
        if allocator.BudgetSampleCurrent { heapBudgetSampleCurrent = 1u }
        heapAllocated = uint64(values.residentBytes)
        retiredBytes = uint64(values.retiredBytes)
        current.SetCounter(VulkanCounterId.AllocatorBytes, uint64(values.liveBytes) + uint64(values.retiredBytes))
        current.SetCounter(VulkanCounterId.VulkanDeviceMemoryAllocationCount, values.allocationEvents)
        current.SetCounter(VulkanCounterId.VulkanDeviceMemoryBytes, uint64(values.residentBytes))
      }
      var liveObjects uint64 = 0uL
      if let accounting = objectAccounting {
        liveObjects = accounting.LiveCount
        current.SetCounter(VulkanCounterId.VulkanObjectCount, liveObjects)
        current.SetCounter(VulkanCounterId.VulkanObjectAllocationCount, accounting.AllocationCount)
      }
      var cacheBytes uint64 = 0uL
      if let resources = imageResources {
        let stats = resources.Stats
        cacheBytes += uint64(stats.ResidentBytes)
        current.SetCounter(VulkanCounterId.ImageResidentBytes, uint64(stats.ResidentBytes))
        current.SetCounter(VulkanCounterId.ImageLiveObjectCount, stats.LiveObjectCount)
        current.SetPeakCounter(VulkanCounterId.ImagePeakResidentBytes, uint64(stats.ResidentBytes))
        current.SetPeakCounter(VulkanCounterId.ImagePeakLiveObjectCount, stats.LiveObjectCount)
      }
      if let atlas = textAtlas {
        let stats = atlas.Stats
        cacheBytes += uint64(stats.ResidentByteSize)
        PublishTextAtlasDiagnosticContribution(current, stats)
        current.SetPeakCounter(VulkanCounterId.TextAtlasPeakCount, uint64(stats.AtlasCount))
        current.SetPeakCounter(VulkanCounterId.TextAtlasPeakResidentBytes, uint64(stats.ResidentByteSize))
        current.SetPeakCounter(VulkanCounterId.TextAtlasPeakLiveObjectCount, stats.LiveObjectCount)
      }
      if let renderer = primitiveRenderer {
        current.SetClipMaskFrameStats(renderer.ClipMaskFrameStats, renderer.ClipMaskFrameTotals)
        current.SetTextFrameStats(renderer.TextFrameStats)
      }
      current.SetTextCacheStats(TextLayouts.CacheStats(), TextShaping.RunShapeCacheStats())
      current.SetCounter(VulkanCounterId.CacheBytes, cacheBytes)
      current.CaptureResourceFacts(heapBudgetAvailable, heapBudgetSampleCurrent, heapBudget,
        driverHeapUsage, heapAllocated, retiredBytes, liveObjects)
    } catch (_ Exception) { }
  }

  private func CaptureDiagnosticFatal(code int32, value uint64) {
    guard let current = diagnostics else { return }
    try {
      if current.FatalCaptured { return }
      CaptureDiagnosticWsi()
      CaptureDiagnosticResources()
      if let slot = activeFrameSlot {
        current.CaptureSubmission(slot.SubmissionSerial, DiagnosticQueueValue(), 0uL)
      }
      current.CaptureFatal(code, value)
    } catch (_ Exception) { }
  }
}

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
  var run uint64
  var workload uint64
  var process uint64
  var window uint64
  var frame uint64
  var sample uint64
  var queue uint64
  var submission uint64
  var fence uint64
  var completionSerial uint64
}

internal struct VulkanDiagnosticTimestampStageState {
  var reset bool
  var scopeCount int32
  var droppedScopeCount int32
  var beginMask uint64
  var endMask uint64
  var submitted bool
  var resolved bool
  var unavailable bool
  var result VkResult
  var context VulkanDiagnosticTimestampContext
  var elapsedTicks uint64
  var elapsedNanoseconds uint64
}

internal unsafe sealed class VulkanDiagnosticTimestampState {
  private const TimestampFrameSlotCount int32 = 2
  private const TimestampStageCount int32 = 7
  private const TimestampScopesPerStage int32 = 64
  private const TimestampQueriesPerScope int32 = 2
  private const TimestampQueriesPerStage int32 = TimestampScopesPerStage * TimestampQueriesPerScope
  private const TimestampQueriesPerSlot int32 = TimestampStageCount * TimestampQueriesPerStage
  private const TimestampQueryCount int32 = TimestampFrameSlotCount * TimestampQueriesPerSlot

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

  private let timestampStages []VulkanDiagnosticTimestampStageState =
    [TimestampFrameSlotCount * TimestampStageCount]VulkanDiagnosticTimestampStageState
  private var timestampDevice VkDevice = VkDevice.Null
  private var timestampDispatch VkDeviceDispatch = VkDeviceDispatch{}
  private var timestampPool VkQueryPool = VkQueryPool.Null
  private var timestampPoolCreated bool
  private var timestampSupported bool
  private var timestampComputeAndGraphics bool
  private var timestampValidBits uint32
  private var timestampMask uint64
  private var timestampPeriod float32
  private var timestampLastResult VkResult = VkConstants.VK_SUCCESS
  private var timestampLease VulkanSharedLease? = nil
  private var traceRecorders ([]FrameRecorder?)?
  private var traceContexts ([]FrameTraceContext)?
  private let frameProfileEnabled bool = FrameProfiler.ConsoleEnabled
  private let diagnostics VulkanDiagnostics?
  private let objectAccounting VulkanObjectAccounting?

  internal init(nativeDiagnostics VulkanDiagnostics?, nativeObjectAccounting VulkanObjectAccounting?) {
    diagnostics = nativeDiagnostics
    objectAccounting = nativeObjectAccounting
  }

  internal prop TimestampQueriesSupported bool { get -> timestampSupported }
  internal prop TimestampValidBits uint32 { get -> timestampValidBits }
  internal prop TimestampPeriod float32 { get -> timestampPeriod }
  internal prop HasLivePool bool { get -> timestampPoolCreated }

  internal prop HasTraceRecorder bool {
    get {
      if let recorders = traceRecorders {
        for i in 0 ... TimestampFrameSlotCount {
          if let recorder = recorders[i] && recorder.AcceptsGpu { return true }
        }
      }
      return false
    }
  }

  internal func TraceSlot(slot int32, recorder FrameRecorder?, context FrameTraceContext) {
    if !ValidTimestampSlot(slot) { return }
    if recorder != nil && traceRecorders == nil {
      traceRecorders = [TimestampFrameSlotCount]FrameRecorder?
      traceContexts = [TimestampFrameSlotCount]FrameTraceContext
    }
    if let recorders = traceRecorders, let contexts = traceContexts {
      recorders[slot] = recorder
      contexts[slot] = context
    }
  }

  internal func CreateTimestampQueryPool(nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    validBits uint32, period float32, computeAndGraphics VkBool32,
    sharedLease VulkanSharedLease) VkResult {
      if timestampPoolCreated {
        return nativeDevice == timestampDevice ? VkConstants.VK_SUCCESS : VkConstants.VK_ERROR_INITIALIZATION_FAILED
      }
      if sharedLease == nil || sharedLease.Runtime.Device != nativeDevice { return VkConstants.VK_ERROR_INITIALIZATION_FAILED }
      timestampDevice = nativeDevice
      timestampDispatch = nativeDispatch
      timestampLease = sharedLease
      timestampValidBits = validBits
      timestampPeriod = period
      timestampComputeAndGraphics = computeAndGraphics != VkConstants.VK_FALSE
      timestampMask = VulkanTimestamp.BuildMask(validBits)
      timestampSupported = nativeDevice != VkDevice.Null && validBits != 0u && validBits <= 64u && period > 0.0F
      timestampLastResult = VkConstants.VK_SUCCESS
      ResetTimestampRangeState()
      if !timestampSupported || timestampDispatch.vkCreateQueryPool == nil
        || timestampDispatch.vkDestroyQueryPool == nil || timestampDispatch.vkGetQueryPoolResults == nil
        || timestampDispatch.vkCmdResetQueryPool == nil || timestampDispatch.vkCmdWriteTimestamp2 == nil {
          timestampSupported = false
          timestampComputeAndGraphics = false
          MarkAllTimestampRangesUnavailable()
          timestampLastResult = VkConstants.VK_ERROR_FEATURE_NOT_PRESENT
          return VkConstants.VK_NOT_READY
        }
      var createInfo = VkQueryPoolCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_QUERY_POOL_CREATE_INFO,
        queryType: VkConstants.VK_QUERY_TYPE_TIMESTAMP, queryCount: uint32(TimestampQueryCount),
      }
      var createdPool VkQueryPool
      let result = timestampDispatch.vkCreateQueryPool(timestampDevice, &createInfo, nil, &createdPool)
      timestampPool = createdPool
      timestampLastResult = result
      if result != VkConstants.VK_SUCCESS || timestampPool == VkQueryPool.Null {
        timestampPool = VkQueryPool.Null
        timestampPoolCreated = false
        timestampSupported = false
        timestampComputeAndGraphics = false
        if result == VkConstants.VK_SUCCESS { timestampLastResult = VkConstants.VK_ERROR_INITIALIZATION_FAILED }
        MarkAllTimestampRangesUnavailable()
        diagnostics?.RecordResult(VulkanDiagnosticEventIds.GpuTimestamp, int32(timestampLastResult))
        return timestampLastResult
      }
      try { objectAccounting?.Allocate() } catch (_ Exception) {
        timestampDispatch.vkDestroyQueryPool(timestampDevice, timestampPool, nil)
        timestampPool = VkQueryPool.Null
        timestampPoolCreated = false
        rethrow
      }
      timestampPoolCreated = true
      diagnostics?.RecordResult(VulkanDiagnosticEventIds.GpuTimestamp, int32(result))
      return result
    }

  internal func DestroyTimestampQueryPool() {
    if !timestampPoolCreated {
      timestampLease = nil
      return
    }
    if !TimestampPoolComplete() || timestampPool == VkQueryPool.Null || timestampDispatch.vkDestroyQueryPool == nil { return }
    timestampDispatch.vkDestroyQueryPool(timestampDevice, timestampPool, nil)
    objectAccounting?.Release()
    ResetPoolState(VkConstants.VK_SUCCESS, clearMeta: false)
  }

  internal func ForceDestroyTimestampQueryPool() bool {
    if !timestampPoolCreated {
      timestampLease = nil
      return true
    }
    if timestampPool == VkQueryPool.Null {
      ResetPoolState(VkConstants.VK_ERROR_DEVICE_LOST, clearMeta: true)
      return true
    }
    if timestampDevice == VkDevice.Null || timestampDispatch.vkDestroyQueryPool == nil { return false }
    timestampDispatch.vkDestroyQueryPool(timestampDevice, timestampPool, nil)
    objectAccounting?.Release()
    ResetPoolState(VkConstants.VK_ERROR_DEVICE_LOST, clearMeta: true)
    return true
  }

  internal func AbandonTimestampQueryPool() -> ResetPoolState(VkConstants.VK_ERROR_DEVICE_LOST, clearMeta: true)

  private func ResetPoolState(lastResult VkResult, clearMeta bool) {
    timestampPool = VkQueryPool.Null
    timestampPoolCreated = false
    timestampSupported = false
    timestampComputeAndGraphics = false
    if clearMeta {
      timestampValidBits = 0u
      timestampMask = 0uL
      timestampPeriod = 0.0F
    }
    timestampDevice = VkDevice.Null
    timestampDispatch = VkDeviceDispatch{}
    timestampLease = nil
    timestampLastResult = lastResult
    for slot in 0 ... TimestampFrameSlotCount { ClearTimestampSlot(slot) }
  }

  private func TimestampPoolComplete() bool {
    guard let lease = timestampLease else { return false }
    var required uint64 = 0uL
    for i in 0 ... timestampStages.Length {
      let state = timestampStages[i]
      if state.submitted && !state.resolved && !state.unavailable {
        if state.context.completionSerial == 0uL { return false }
        if state.context.completionSerial > required { required = state.context.completionSerial }
      }
    }
    return required == 0uL || lease.Runtime.PollGraphicsSubmission(required) == VkConstants.VK_SUCCESS
  }

  internal func ResetTimestampQueries(commandBuffer VkCommandBuffer, slot int32,
    context VulkanDiagnosticTimestampContext) bool {
      if !ValidTimestampSlot(slot) || commandBuffer == VkCommandBuffer.Null {
        MarkTimestampSlotUnavailable(slot)
        return false
      }
      if !timestampPoolCreated || !timestampSupported || timestampDispatch.vkCmdResetQueryPool == nil {
        MarkTimestampSlotUnavailable(slot)
        RecordTimestampControl(context, VkConstants.VK_NOT_READY, 0uL, 0uL)
        return false
      }
      if TimestampSlotPending(slot) { return false }
      ClearTimestampSlot(slot, reset: true)
      let firstQuery = FirstTimestampQuery(slot, 0, 0)
      timestampDispatch.vkCmdResetQueryPool(commandBuffer, timestampPool, firstQuery, uint32(TimestampQueriesPerSlot))
      RecordTimestampControl(context, VkConstants.VK_SUCCESS, uint64(firstQuery), uint64(TimestampQueriesPerSlot))
      return true
    }

  internal func BeginTimestampStage(commandBuffer VkCommandBuffer, slot int32,
    stage VulkanDiagnosticTimestampStage, context VulkanDiagnosticTimestampContext) bool ->
      BeginTimestampScope(commandBuffer, slot, stage, context) >= 0

  internal func EndTimestampStage(commandBuffer VkCommandBuffer, slot int32,
    stage VulkanDiagnosticTimestampStage, context VulkanDiagnosticTimestampContext) bool {
      if !ValidTimestampSlot(slot) || !ValidTimestampStage(stage) { return false }
      let count = timestampStages[slot * TimestampStageCount + int32(stage)].scopeCount
      if count <= 0 { return false }
      return EndTimestampScope(commandBuffer, TimestampScopeHandle(slot, stage, count - 1), context)
    }

  internal func BeginTimestampScope(commandBuffer VkCommandBuffer, slot int32,
    stage VulkanDiagnosticTimestampStage, context VulkanDiagnosticTimestampContext) int32 ->
      BeginTimestampScope(commandBuffer, slot, stage, VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, context)

  internal func BeginTimestampScope(commandBuffer VkCommandBuffer, slot int32,
    stage VulkanDiagnosticTimestampStage, pipelineStage VkPipelineStageFlags2,
    context VulkanDiagnosticTimestampContext) int32 {
      if !ValidTimestampSlot(slot) || !ValidTimestampStage(stage) || commandBuffer == VkCommandBuffer.Null
        || !timestampPoolCreated || !timestampSupported || timestampDispatch.vkCmdWriteTimestamp2 == nil {
          MarkTimestampStageUnavailable(slot, stage)
          return -1
        }
      let stageIndex = slot * TimestampStageCount + int32(stage)
      var stageState = timestampStages[stageIndex]
      if !stageState.reset || stageState.unavailable {
        MarkTimestampStageUnavailable(slot, stage)
        return -1
      }
      if stageState.scopeCount >= TimestampScopesPerStage {
        stageState.droppedScopeCount++
        timestampStages[stageIndex] = stageState
        RecordTimestampControl(context, VkConstants.VK_NOT_READY, uint64(int32(stage)), uint64(stageState.droppedScopeCount))
        return -1
      }
      let scopeIndex = stageState.scopeCount
      timestampDispatch.vkCmdWriteTimestamp2(commandBuffer, pipelineStage, timestampPool, FirstTimestampQuery(slot, int32(stage), scopeIndex))
      stageState.beginMask |= 1uL << scopeIndex
      stageState.scopeCount = scopeIndex + 1
      stageState.context = context
      stageState.result = VkConstants.VK_SUCCESS
      timestampStages[stageIndex] = stageState
      return TimestampScopeHandle(slot, stage, scopeIndex)
    }

  internal func EndTimestampScope(commandBuffer VkCommandBuffer,
    handle int32, context VulkanDiagnosticTimestampContext) bool ->
      EndTimestampScope(commandBuffer, handle, VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, context)

  internal func EndTimestampScope(commandBuffer VkCommandBuffer,
    handle int32, pipelineStage VkPipelineStageFlags2,
    context VulkanDiagnosticTimestampContext) bool {
      if !ValidTimestampHandle(handle) || commandBuffer == VkCommandBuffer.Null
        || !timestampPoolCreated || !timestampSupported || timestampDispatch.vkCmdWriteTimestamp2 == nil { return false }
      let encoded = handle - 1
      let scopeIndex = encoded % TimestampScopesPerStage
      let stageOrdinal = encoded / TimestampScopesPerStage
      let slot = stageOrdinal / TimestampStageCount
      let stageIdx = stageOrdinal % TimestampStageCount
      let stageIndex = slot * TimestampStageCount + stageIdx
      var stageState = timestampStages[stageIndex]
      let bit = 1uL << scopeIndex
      if !stageState.reset || (stageState.beginMask & bit) == 0uL || (stageState.endMask & bit) != 0uL {
        MarkTimestampStageUnavailable(slot, VulkanDiagnosticTimestampStage(stageIdx))
        return false
      }
      timestampDispatch.vkCmdWriteTimestamp2(commandBuffer, pipelineStage, timestampPool, FirstTimestampQuery(slot, stageIdx, scopeIndex) + 1u)
      stageState.endMask |= bit
      stageState.context = context
      stageState.result = VkConstants.VK_SUCCESS
      timestampStages[stageIndex] = stageState
      return true
    }

  internal func EndTimestampScope(commandBuffer VkCommandBuffer,
    stage VulkanDiagnosticTimestampStage, handle int32,
    pipelineStage VkPipelineStageFlags2, context VulkanDiagnosticTimestampContext) bool {
      if !ValidTimestampHandle(handle) || TimestampHandleStage(handle) != stage { return false }
      return EndTimestampScope(commandBuffer, handle, pipelineStage, context)
    }

  internal func SubmitTimestampSlot(slot int32, context VulkanDiagnosticTimestampContext) {
    if !ValidTimestampSlot(slot) { return }
    let traceRecorder = if let recorders = traceRecorders { recorders[slot] } else { nil }
    var traceContext = if let contexts = traceContexts { contexts[slot] } else { FrameTraceContext{} }
    traceContext.FrameId = context.frame
    traceContext.SubmissionId = context.completionSerial
    for stageIdx in 0 ... TimestampStageCount {
      let stageRangeIndex = slot * TimestampStageCount + stageIdx
      var stageState = timestampStages[stageRangeIndex]
      if !stageState.reset || stageState.scopeCount == 0 { continue }
      let expectedMask = stageState.scopeCount >= 64 ? uint64.MaxValue : (1uL << stageState.scopeCount) - 1uL
      if !timestampPoolCreated || !timestampSupported || stageState.unavailable
        || (stageState.beginMask & expectedMask) != expectedMask
        || (stageState.endMask & expectedMask) != expectedMask {
          stageState.unavailable = true
          stageState.resolved = true
          stageState.result = VkConstants.VK_NOT_READY
          stageState.context = context
          timestampStages[stageRangeIndex] = stageState
          RecordTimestampStage(stageState, VulkanDiagnosticTimestampStage(stageIdx), slot)
          continue
        }
      stageState.submitted = true
      stageState.context = context
      stageState.result = VkConstants.VK_SUCCESS
      timestampStages[stageRangeIndex] = stageState
      if let recorder = traceRecorder && recorder.AcceptsGpu {
        recorder.AddGpuStage(traceContext, StageEventIds[stageIdx])
      }
    }
  }

  internal func ResolveTimestampSlot(slot int32, context VulkanDiagnosticTimestampContext) VkResult {
    if !ValidTimestampSlot(slot) { return VkConstants.VK_NOT_READY }
    if !timestampPoolCreated || !timestampSupported || timestampDispatch.vkGetQueryPoolResults == nil {
      return VkConstants.VK_NOT_READY
    }
    guard let lease = timestampLease else { return VkConstants.VK_NOT_READY }
    var hasPendingStage = false
    var completionSerial uint64 = 0uL
    for stageIdx in 0 ... TimestampStageCount {
      let state = timestampStages[slot * TimestampStageCount + stageIdx]
      if state.submitted && !state.resolved && !state.unavailable {
        hasPendingStage = true
        if state.context.completionSerial > completionSerial { completionSerial = state.context.completionSerial }
      }
    }
    if !hasPendingStage { return VkConstants.VK_SUCCESS }
    if completionSerial == 0uL { return VkConstants.VK_NOT_READY }
    let completionResult = lease.Runtime.PollGraphicsSubmission(completionSerial)
    if completionResult != VkConstants.VK_SUCCESS {
      if completionResult != VkConstants.VK_NOT_READY {
        timestampLastResult = completionResult
        diagnostics?.RecordResult(VulkanDiagnosticEventIds.GpuTimestamp, int32(completionResult),
          context.frame, context.queue, context.submission, context.fence)
      }
      return completionResult
    }
    let values * uint64 = stackalloc[TimestampQueriesPerStage]uint64
    var overallResult VkResult = VkConstants.VK_SUCCESS
    for stageIdx in 0 ... TimestampStageCount {
      let stageRangeIndex = slot * TimestampStageCount + stageIdx
      var stageState = timestampStages[stageRangeIndex]
      if !stageState.submitted || stageState.resolved || stageState.unavailable { continue }
      let queryCount = stageState.scopeCount * TimestampQueriesPerScope
      let result = timestampDispatch.vkGetQueryPoolResults(
        timestampDevice, timestampPool, FirstTimestampQuery(slot, stageIdx, 0),
        uint32(queryCount), nuint(queryCount * 8), *void(values), VkDeviceSize(8),
        VkQueryResultFlags(uint32(VkConstants.VK_QUERY_RESULT_64_BIT)))
      timestampLastResult = result
      if result == VkConstants.VK_NOT_READY {
        overallResult = result
      } else if result != VkConstants.VK_SUCCESS {
        stageState.unavailable = true
        stageState.resolved = true
        stageState.result = result
        timestampStages[stageRangeIndex] = stageState
        overallResult = result
        RecordTimestampStage(stageState, VulkanDiagnosticTimestampStage(stageIdx), slot)
        diagnostics?.RecordResult(VulkanDiagnosticEventIds.GpuTimestamp, int32(result),
          context.frame, context.queue, context.submission, context.fence)
      } else {
        var totalTicks uint64 = 0uL
        var totalNanoseconds uint64 = 0uL
        for scopeIndex in 0 ... stageState.scopeCount {
          let elapsedTicks = VulkanTimestamp.ElapsedTicks(
            values[scopeIndex * TimestampQueriesPerScope],
            values[scopeIndex * TimestampQueriesPerScope + 1],
            timestampMask)
          let elapsedNs = VulkanTimestamp.Nanoseconds(elapsedTicks, timestampPeriod)
          totalTicks = SaturatingAddTimestamp(totalTicks, elapsedTicks)
          totalNanoseconds = SaturatingAddTimestamp(totalNanoseconds, elapsedNs)
        }
        stageState.elapsedTicks = totalTicks
        stageState.elapsedNanoseconds = totalNanoseconds
        stageState.resolved = true
        stageState.result = result
        timestampStages[stageRangeIndex] = stageState
        RecordTimestampStage(stageState, VulkanDiagnosticTimestampStage(stageIdx), slot)
      }
    }
    if overallResult == VkConstants.VK_SUCCESS {
      diagnostics?.RecordResult(VulkanDiagnosticEventIds.GpuTimestamp, int32(overallResult),
        context.frame, context.queue, context.submission, context.fence)
    }
    return overallResult
  }

  private func ValidTimestampSlot(slot int32) bool -> slot >= 0 && slot < TimestampFrameSlotCount
  private func ValidTimestampStage(stage VulkanDiagnosticTimestampStage) bool -> int32(stage) >= 0 && int32(stage) < TimestampStageCount
  private func FirstTimestampQuery(slot int32, stageIndex int32, scopeIndex int32) uint32 ->
    uint32(slot * TimestampQueriesPerSlot + stageIndex * TimestampQueriesPerStage + scopeIndex * TimestampQueriesPerScope)
  private func TimestampScopeHandle(slot int32, stage VulkanDiagnosticTimestampStage, scopeIndex int32) int32 ->
    1 + ((slot * TimestampStageCount + int32(stage)) * TimestampScopesPerStage) + scopeIndex
  private func ValidTimestampHandle(handle int32) bool ->
    handle > 0 && handle <= TimestampFrameSlotCount * TimestampStageCount * TimestampScopesPerStage
  private func TimestampHandleStage(handle int32) VulkanDiagnosticTimestampStage ->
    VulkanDiagnosticTimestampStage(((handle - 1) / TimestampScopesPerStage) % TimestampStageCount)
  private func SaturatingAddTimestamp(left uint64, right uint64) uint64 ->
    uint64.MaxValue - left < right ? uint64.MaxValue : left + right
  private func ResetTimestampRangeState() { for slot in 0 ... TimestampFrameSlotCount { ClearTimestampSlot(slot) } }
  private func MarkAllTimestampRangesUnavailable() { for slot in 0 ... TimestampFrameSlotCount { MarkTimestampSlotUnavailable(slot) } }

  private func TimestampSlotPending(slot int32) bool {
    if !ValidTimestampSlot(slot) { return false }
    for stageIdx in 0 ... TimestampStageCount {
      let state = timestampStages[slot * TimestampStageCount + stageIdx]
      if state.submitted && !state.resolved && !state.unavailable { return true }
    }
    return false
  }

  private func ClearTimestampSlot(slot int32, reset bool = false) {
    if let recorders = traceRecorders, let contexts = traceContexts {
      recorders[slot] = nil
      contexts[slot] = FrameTraceContext{}
      if FrameRecorder.Current == nil && recorders[0] == nil && recorders[1] == nil {
        traceRecorders = nil
        traceContexts = nil
      }
    }
    for stageIdx in 0 ... TimestampStageCount {
      timestampStages[slot * TimestampStageCount + stageIdx] = VulkanDiagnosticTimestampStageState{
        reset: reset, result: VkConstants.VK_SUCCESS,
      }
    }
  }

  private func MarkTimestampSlotUnavailable(slot int32) {
    if !ValidTimestampSlot(slot) { return }
    for stageIdx in 0 ... TimestampStageCount { MarkTimestampStageUnavailable(slot, VulkanDiagnosticTimestampStage(stageIdx)) }
  }

  private func MarkTimestampStageUnavailable(slot int32, stage VulkanDiagnosticTimestampStage) {
    if !ValidTimestampSlot(slot) || !ValidTimestampStage(stage) { return }
    let idx = slot * TimestampStageCount + int32(stage)
    var state = timestampStages[idx]
    if state.submitted && !state.resolved { return }
    state.unavailable = true
    state.resolved = true
    state.result = VkConstants.VK_NOT_READY
    timestampStages[idx] = state
  }

  private func RecordTimestampControl(context VulkanDiagnosticTimestampContext,
    result VkResult, value0 uint64, value1 uint64) {
      diagnostics?.Record(context.run, context.workload, context.process, context.window,
        context.frame, context.sample, context.queue, context.submission, context.fence,
        0uL, VulkanDiagnosticEventIds.GpuTimestamp, VulkanDiagnosticCategories.Timing,
        0uL, result, value0, value1)
    }

  private func RecordTimestampStage(state VulkanDiagnosticTimestampStageState,
    stage VulkanDiagnosticTimestampStage, slot int32) {
      let stageIdx = int32(stage)
      let eventId = StageEventIds[stageIdx]
      let ctx = state.context
      diagnostics?.Record(ctx.run, ctx.workload, ctx.process, ctx.window, ctx.frame, ctx.sample,
        ctx.queue, ctx.submission, ctx.fence,
        uint64(FirstTimestampQuery(slot, stageIdx, 0)), eventId,
        VulkanDiagnosticCategories.Timing, 0uL, state.result,
        state.elapsedTicks, state.elapsedNanoseconds)
      let available = state.result == VkConstants.VK_SUCCESS && state.droppedScopeCount == 0
      if frameProfileEnabled {
        let elapsed = available ? state.elapsedNanoseconds.ToString() : "unavailable"
        Console.WriteLine("[goo.profile.gpu] window=${ctx.window} frame=${ctx.frame} submission=${ctx.completionSerial} elapsed_ns=$elapsed available=$available stage=$stage scopes=${state.scopeCount} dropped=${state.droppedScopeCount}")
      }
      guard let recorders = traceRecorders, let contexts = traceContexts else { return }
      guard let recorder = recorders[slot] else { return }
      if !recorder.AcceptsGpu { return }
      var traceContext = contexts[slot]
      traceContext.FrameId = ctx.frame
      traceContext.SubmissionId = ctx.completionSerial
      recorder.CompleteGpuStage(FrameTraceRecord{
        Kind: FrameTraceKind.Counter,
        Ticks: System.Diagnostics.Stopwatch.GetTimestamp() - recorder.Origin,
        Context: traceContext,
        EventId: eventId, Category: VulkanDiagnosticCategories.Timing,
        GpuElapsedNs: if available { state.elapsedNanoseconds } else { nil },
        Value0: uint64(state.scopeCount), Value1: uint64(state.droppedScopeCount),
        Name: StageTraceNames[stageIdx],
        Source: "vulkan.timestamp.elapsed",
        Validity: available ? "available" : "unavailable",
        Unit: "ns", Result: int32(state.result),
      })
    }
}

internal class VulkanTimestamp {
  shared {
    func BuildMask(validBits uint32) uint64 {
      if validBits >= 64u { return uint64.MaxValue }
      return validBits == 0u ? 0uL : (1uL << int32(validBits)) - 1uL
    }

    func ElapsedTicks(begin uint64, end uint64, timestampMask uint64) uint64 {
      let maskedBegin = begin & timestampMask
      let maskedEnd = end & timestampMask
      return maskedEnd >= maskedBegin ? maskedEnd - maskedBegin : (timestampMask - maskedBegin + 1uL) + maskedEnd
    }

    func Nanoseconds(ticks uint64, timestampPeriod float32) uint64 {
      if timestampPeriod <= 0.0F { return 0uL }
      let scaled = float64(ticks) * float64(timestampPeriod)
      if !Double.IsFinite(scaled) || scaled <= 0.0 { return 0uL }
      return scaled >= float64(uint64.MaxValue) ? uint64.MaxValue : uint64(scaled)
    }
  }
}

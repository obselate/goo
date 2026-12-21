package Goo

import System
import System.Runtime.CompilerServices

internal data struct VulkanPrimitiveFrameStats {
  var SlotIndex int32
  var RecordCount int32
  var ByteCount VkDeviceSize
  var Capacity VkDeviceSize
  var BufferGeneration uint64
  var PlannedTransferBytes VkDeviceSize
  var TransformTransferBytes VkDeviceSize
  var OrderTransferBytes VkDeviceSize
  var DirtyRecordCount int32
  var RetainedReuse uint64
  var LastUseSerial uint64
  var Prepared bool
  var CpuWrittenBytes uint64
  var FlushRequests uint64
  var TotalUploadRangeCount uint64
  var TotalFullUploads uint64
  var TotalRetainedReuse uint64
}

private struct PrimitivePreparedState {
  internal var Slot int32
  internal var DirectMode bool
  internal var Bytes VkDeviceSize
  internal var Records int32
  internal var DirtyRecords int32
  internal var EffectBytes VkDeviceSize
  internal var EffectVersion uint64
  internal var EffectNeedsWrite bool
  internal var EffectWritten bool
  internal var TransformBytes VkDeviceSize
  internal var OrderBytes VkDeviceSize
  internal var FlushDone bool
  internal var Recorded bool
  internal var RecordedCmd VkCommandBuffer
}

internal unsafe sealed class VulkanPrimitiveFrameData : IDisposable {
  private const RecordBytes VkDeviceSize = 128uL
  private const TransformBytes VkDeviceSize = 32uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let accounting VulkanObjectAccounting?
  private let ownerId uint64
  private let maxRange VkDeviceSize
  private let slotCount int32
  private let primBuf VulkanResidentGpuBuffer
  private let transBuf VulkanResidentGpuBuffer
  private let effectBuf VulkanResidentGpuBuffer
  private let allBufs []VulkanResidentGpuBuffer
  private let orderBufs []VkBuffer
  private let orderAllocs []VulkanMemoryAllocation?
  private let orderCaps []VkDeviceSize
  private let orderGens []uint64
  private var orderNextGen uint64
  private var orderCursor int32
  private var descriptors VulkanFrameDescriptorOwner
  private var boundGens []uint64 = [10]uint64
  private let chunkCache VulkanPrimitiveChunkCache = VulkanPrimitiveChunkCache()
  private let transformCache VulkanTransformSlotTable = VulkanTransformSlotTable()
  private var orderWords []uint32 = [256]uint32
  private var orderWordCount int32
  private var committedPrimGen uint64
  private var committedEffectBytes VkDeviceSize
  private var committedEffectVersion uint64
  private var frameStamp uint64
  private var prep PrimitivePreparedState = PrimitivePreparedState{ Slot: -1 }
  private var lastStats VulkanPrimitiveFrameStats
  private var disposed bool

  internal prop PreparedSlot int32 { get -> prep.Slot }
  internal prop PreparedBytes VkDeviceSize { get -> prep.Bytes }
  internal prop PreparedRecordCount int32 { get -> prep.Records }
  internal prop EffectDataWordOffset uint32 { get -> 0u }
  internal prop FrameStamp uint64 { get -> frameStamp }
  internal prop OrderWordCount int32 { get -> orderWordCount }
  internal prop Totals VulkanPrimitiveFrameStats { get -> lastStats }
  internal prop LastStats VulkanPrimitiveFrameStats { get -> lastStats }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativePrimitiveDescriptorSetLayout VkDescriptorSetLayout,
    nativeRecordBufferDescriptorSetLayout VkDescriptorSetLayout,
    nativeEffectDataDescriptorSetLayout VkDescriptorSetLayout,
    nativeMaxStorageBufferRange VkDeviceSize, nativeSlotCount int32,
    nativeObjectAccounting VulkanObjectAccounting?, ownerId uint64 = 0uL) {
    vkArg(nativeDevice != VkDevice.Null, "Vulkan device is null")
    ArgumentNullException.ThrowIfNull(nativeAllocator, "nativeAllocator")
    vkArg(nativePrimitiveDescriptorSetLayout != VkDescriptorSetLayout.Null
      && nativeRecordBufferDescriptorSetLayout != VkDescriptorSetLayout.Null
      && nativeEffectDataDescriptorSetLayout != VkDescriptorSetLayout.Null, "Descriptor layout is null")
    vkRange(nativeMaxStorageBufferRange >= RecordBytes && nativeSlotCount >= 1 && nativeSlotCount <= 2,
      "nativeMaxStorageBufferRange")
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = nativeAllocator
    accounting = nativeObjectAccounting
    this.ownerId = ownerId
    maxRange = nativeMaxStorageBufferRange
    slotCount = nativeSlotCount
    let mk = (initBytes VkDeviceSize) -> VulkanResidentGpuBuffer(nativeDevice, nativeDispatch,
      nativeAllocator, maxRange, slotCount, nativeObjectAccounting, initBytes, ownerId)
    primBuf = mk(16384uL)
    transBuf = mk(4096uL)
    effectBuf = mk(256uL)
    allBufs = []VulkanResidentGpuBuffer{ primBuf, transBuf, effectBuf }
    orderBufs = [slotCount]VkBuffer
    orderAllocs = [slotCount]VulkanMemoryAllocation?
    orderCaps = [slotCount]VkDeviceSize
    orderGens = [slotCount]uint64
    descriptors = VulkanFrameDescriptorOwner{
      Device: nativeDevice, Dispatch: nativeDispatch,
      ObjectAccounting: nativeObjectAccounting, Sets: [slotCount * 3]VkDescriptorSet,
    }
    try {
      descriptors.InitStorageLayouts([]VkDescriptorSetLayout{
        nativePrimitiveDescriptorSetLayout, nativeRecordBufferDescriptorSetLayout,
        nativeEffectDataDescriptorSetLayout,
      }, 5 * slotCount)
    } catch (_ Exception) {
      DestroyResources()
      rethrow
    }
  }

  internal func BeginPrepare(
    slotIndex int32, maximumRecordCount uint64, effectDataByteCount int32,
    effectDataVersion uint64, completedSubmissionSerial uint64) ->
    BeginPrepareCore(
      slotIndex, maximumRecordCount, effectDataByteCount, effectDataVersion, completedSubmissionSerial, true)

  internal func BeginRetainedPrepare(
    slotIndex int32, maximumRecordCount uint64, effectDataByteCount int32,
    effectDataVersion uint64, completedSubmissionSerial uint64) ->
    BeginPrepareCore(
      slotIndex, maximumRecordCount, effectDataByteCount, effectDataVersion, completedSubmissionSerial, false)

  private func BeginPrepareCore(
    slotIndex int32, maxRecords uint64, effectBytes int32,
    effectVersion uint64, completedSerial uint64, directMode bool) {
    EnsureOpen()
    vkCheck(prep.Slot < 0, "Primitive frame data already prepared")
    vkRange(slotIndex >= 0 && slotIndex < slotCount, "slotIndex")
    vkRange(effectBytes >= 0 && (effectBytes & 3) == 0, "effectDataByteCount")
    let limit = maxRecords == 0uL ? 1uL : maxRecords
    let dataBytes = uint64(effectBytes)
    vkRange(limit < uint64(Int32.MaxValue) && limit <= maxRange / RecordBytes && dataBytes <= maxRange,
      "maximumRecordCount")
    Collect(completedSerial)
    let _ = primBuf.BeginPrepare(
      slotIndex, Math.Max(limit, uint64(Math.Max(chunkCache.HighWater, 1))) * RecordBytes,
      completedSerial, VkDeviceSize(chunkCache.CommittedHighWater) * RecordBytes)
    let _ = transBuf.BeginPrepare(
      slotIndex, VkDeviceSize(Math.Max(transformCache.HighWater, 1u)) * TransformBytes,
      completedSerial, VkDeviceSize(transformCache.CommittedHighWater) * TransformBytes)
    let _ = effectBuf.BeginPrepare(slotIndex, Math.Max(dataBytes, 16uL), completedSerial, committedEffectBytes)
    orderWordCount = 0
    orderCursor = 0
    prep = PrimitivePreparedState{
      Slot: slotIndex, DirectMode: directMode, EffectBytes: dataBytes, EffectVersion: effectVersion,
      EffectNeedsWrite: dataBytes > 0uL
        && (directMode || committedEffectBytes != dataBytes || committedEffectVersion != effectVersion),
      EffectWritten: dataBytes == 0uL,
    }
    if !directMode {
      frameStamp++
      if !transformCache.IdentityCommitted {
        let dst = *VulkanTransformGpuRecord(transBuf.Stage(slotIndex, 0uL, TransformBytes))
        dst[0] = VulkanTransformGpuRecord{ row0_x: 1.0F, row1_y: 1.0F }
        prep.TransformBytes += TransformBytes
      }
    }
    lastStats = VulkanPrimitiveFrameStats{
      SlotIndex: slotIndex, Prepared: true,
      TotalUploadRangeCount: lastStats.TotalUploadRangeCount,
      TotalFullUploads: lastStats.TotalFullUploads, TotalRetainedReuse: lastStats.TotalRetainedReuse,
    }
  }

  internal func WriteEffectData(source []uint8, byteCount int32) {
    EnsureOpen()
    vkCheck(prep.Slot >= 0, "Primitive frame data not prepared")
    vkRange(byteCount >= 0 && uint64(byteCount) == prep.EffectBytes && byteCount <= source.Length, "byteCount")
    if byteCount > 0 && prep.EffectNeedsWrite {
      let dst = effectBuf.Stage(prep.Slot, 0uL, VkDeviceSize(byteCount))
      ReadOnlySpan[uint8](source, 0, byteCount).CopyTo(Span[uint8](dst, byteCount))
      lastStats.CpuWrittenBytes += VkDeviceSize(byteCount)
    }
    prep.EffectWritten = true
  }

  internal func ResolveTransformSlot(scrollOwnerKey uint64, scrollX float32, scrollY float32) uint32 {
    let slot = transformCache.Resolve(scrollOwnerKey, scrollX, scrollY, frameStamp, out var needsUpload)
    if needsUpload {
      let dstOffset = VkDeviceSize(slot) * TransformBytes
      let _ = transBuf.EnsureCapacity(
        dstOffset + TransformBytes, VkDeviceSize(transformCache.CommittedHighWater) * TransformBytes)
      let dst = *VulkanTransformGpuRecord(transBuf.Stage(prep.Slot, dstOffset, TransformBytes))
      dst[0] = VulkanTransformGpuRecord{
        row0_x: 1.0F, row0_z: -scrollX, row0_w: scrollX,
        row1_y: 1.0F, row1_z: -scrollY, row1_w: scrollY,
      }
      prep.TransformBytes += TransformBytes
    }
    return slot
  }

  internal func TryReuseChunk(key RetainedChunkKey, digest uint64, out entry RetainedChunkEntry?) bool {
    if committedPrimGen != 0uL && digest != 0uL && chunkCache.TryGet(key, out var existing)
      && existing != nil && existing.FastEligible && existing.CommittedDigest == digest {
      existing.FrameStamp = frameStamp
      entry = existing
      return true
    }
    entry = nil
    return false
  }

  internal func RemoveChunk(key RetainedChunkKey) -> chunkCache.RemoveChunk(key)

  internal func CommitChunkRecords(
    key RetainedChunkKey, records []VulkanPrimitiveGpuRecord, stagingKinds []uint8,
    count int32, digest uint64, fastEligible bool, forceStage bool,
    out firstSlot int32) RetainedChunkEntry {
    let entry = chunkCache.AcquireChunk(key, count, maxRange / RecordBytes, frameStamp)
    firstSlot = entry.FirstSlot
    let _ = primBuf.EnsureCapacity(
      VkDeviceSize(entry.FirstSlot + count) * RecordBytes,
      VkDeviceSize(chunkCache.CommittedHighWater) * RecordBytes)
    for i in 0 ... count {
      let slotIdx = entry.FirstSlot + i
      var record = records[i]
      if stagingKinds[i] == 3u {
        record.packedColorsExtra_w = uint32(slotIdx + 1)
        records[i].packedColorsExtra_w = record.packedColorsExtra_w
      }
      if forceStage || committedPrimGen == 0uL || !chunkCache.MatchesCommittedSlot(slotIdx, ref record) {
        Unsafe.Copy(primBuf.Stage(prep.Slot, VkDeviceSize(slotIdx) * RecordBytes, RecordBytes), in record)
        chunkCache.RecordStagedSlot(slotIdx, ref record)
        lastStats.CpuWrittenBytes += RecordBytes
        prep.DirtyRecords++
      }
    }
    let validFast = digest != 0uL && fastEligible
    chunkCache.MarkChunkStaged(entry, validFast ? digest : 0uL, validFast)
    return entry
  }

  internal func RecordRetainedChunkCount(recordCount int32) { prep.Records += recordCount }

  internal func AppendOrderSlot(primitiveSlot uint32) {
    if orderWordCount >= orderWords.Length {
      orderWords = GrowArray(orderWords, orderWords.Length, orderWordCount + 1, 256)
    }
    orderWords[orderWordCount++] = primitiveSlot
  }

  internal func AppendOrderRange(firstSlot int32, count int32) {
    if count <= 0 { return }
    let needed = orderWordCount + count
    if needed > orderWords.Length { orderWords = GrowArray(orderWords, orderWords.Length, needed, 256) }
    for i in 0 ... count { orderWords[orderWordCount + i] = uint32(firstSlot + i) }
    orderWordCount = needed
  }

  internal func AppendDrawOrder(firstOrdinal uint32, count uint32) uint32 {
    EnsureOpen()
    vkCheck(prep.Slot >= 0, "Primitive frame data not prepared")
    let slot = prep.Slot
    let start = uint32(orderCursor)
    let cnt = int32(count)
    let srcBase = int32(firstOrdinal)
    vkCheck(srcBase >= 0 && cnt >= 0 && srcBase + cnt <= orderWordCount, "Primitive order range out of bounds")
    let capWords = orderCaps[slot] / 4uL
    vkCheck(uint64(start) + uint64(count) <= capWords, "Primitive order buffer capacity exceeded")
    let dst = *uint32(orderAllocs[slot]!!.mapped)
    let baseIdx = int32(start)
    for k in 0 ... cnt { dst[baseIdx + k] = orderWords[srcBase + k] }
    orderCursor = baseIdx + cnt
    return start
  }

  internal func FinishPrepare() {
    EnsureOpen()
    vkCheck(prep.Slot >= 0 && prep.EffectWritten && !prep.FlushDone, "Primitive frame prepare state invalid")
    if !prep.DirectMode {
      chunkCache.ReclaimUnused(frameStamp)
      transformCache.ReclaimUnused(frameStamp)
      let words = Math.Max(orderWordCount, 1)
      let reqOrderBytes = Math.Min(maxRange,
        Math.Max(4096uL, VkDeviceSize(words) * uint64(Math.Max(VulkanSceneDamageJournal.MaxDamageRects, 8)) * 4uL))
      EnsureOrderBuffer(prep.Slot, reqOrderBytes)
      orderCursor = 0
      prep.OrderBytes = 0uL
    } else {
      let words = Math.Max(prep.Records, 1)
      let reqOrderBytes = Math.Min(maxRange, Math.Max(4096uL, VkDeviceSize(words) * 4uL))
      EnsureOrderBuffer(prep.Slot, reqOrderBytes)
      let dst = *uint32(orderAllocs[prep.Slot]!!.mapped)
      for i in 0 ... words { dst[i] = uint32(i) }
      orderCursor = words
      prep.OrderBytes = VkDeviceSize(words) * 4uL
    }
    if prep.Records <= 0 && prep.DirectMode {
      prep.Records = 1
      Span[uint32](primBuf.Stage(prep.Slot, 0uL, RecordBytes), 32).Clear()
      lastStats.CpuWrittenBytes += RecordBytes
      prep.DirtyRecords = 1
    }
    prep.Bytes = VkDeviceSize(prep.Records) * RecordBytes + prep.EffectBytes
    let planned = primBuf.SlotUsedBytes(prep.Slot) + effectBuf.SlotUsedBytes(prep.Slot)
    let full = (prep.DirectMode && prep.DirtyRecords == prep.Records)
      || (!prep.DirectMode && committedPrimGen == 0uL && prep.Records > 0)
    let reuse = full || prep.DirtyRecords >= prep.Records ? 0uL : uint64(prep.Records - prep.DirtyRecords)
    for b in allBufs { b.FlushOrThrow(prep.Slot, "primitive frame data") }
    prep.FlushDone = true
    UpdateDescriptorsIfNeeded()
    let ranges = primBuf.SlotCopyCount(prep.Slot) + effectBuf.SlotCopyCount(prep.Slot)
    lastStats = VulkanPrimitiveFrameStats{
      SlotIndex: prep.Slot, RecordCount: prep.Records, ByteCount: prep.Bytes, Capacity: primBuf.Capacity,
      BufferGeneration: primBuf.Generation, PlannedTransferBytes: planned,
      TransformTransferBytes: prep.TransformBytes, OrderTransferBytes: prep.OrderBytes,
      DirtyRecordCount: prep.DirtyRecords, RetainedReuse: reuse,
      LastUseSerial: primBuf.SlotLifecycle(prep.Slot).LastUseSerial, Prepared: true,
      CpuWrittenBytes: lastStats.CpuWrittenBytes,
      FlushRequests: lastStats.FlushRequests + (planned > 0uL ? 1uL : 0uL),
      TotalUploadRangeCount: vkSatAdd(lastStats.TotalUploadRangeCount, uint64(ranges)),
      TotalFullUploads: full ? vkSatAdd(lastStats.TotalFullUploads, 1uL) : lastStats.TotalFullUploads,
      TotalRetainedReuse: vkSatAdd(lastStats.TotalRetainedReuse, reuse),
    }
  }

  internal func RecordUpload(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    vkArg(commandBuffer != VkCommandBuffer.Null, "Command buffer is null")
    vkCheck(prep.Slot >= 0, "Primitive frame data not prepared")
    if prep.Recorded {
      vkCheck(prep.RecordedCmd == commandBuffer, "Primitive upload belongs to another command buffer")
      return
    }
    let vert = VkConstants.VK_PIPELINE_STAGE_2_VERTEX_SHADER_BIT
    let frag = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
    let _ = primBuf.RecordUpload(commandBuffer, prep.Slot, vert | frag)
    let _ = transBuf.RecordUpload(commandBuffer, prep.Slot, vert)
    let _ = effectBuf.RecordUpload(commandBuffer, prep.Slot, frag)
    prep.Recorded = true
    prep.RecordedCmd = commandBuffer
  }

  internal func FlushBeforeSubmit() VkResult {
    EnsureOpen()
    vkCheck(prep.Slot < 0 || (prep.Recorded && prep.FlushDone), "Primitive upload not ready for submit")
    if prep.Slot >= 0 && orderCursor > 0 && orderAllocs[prep.Slot] != nil {
      let r = allocator.FlushBeforeSubmit(orderAllocs[prep.Slot]!!, 0uL, VkDeviceSize(orderCursor) * 4uL, out _)
      if r != VkConstants.VK_SUCCESS { return r }
    }
    return VkConstants.VK_SUCCESS
  }

  internal func BindBatched(cmd VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) ->
    BindSlot(0, cmd, layout, setIndex)
  internal func BindRecordBuffer(cmd VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) ->
    BindSlot(1, cmd, layout, setIndex)
  internal func BindEffectData(cmd VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) {
    vkCheck(prep.EffectBytes != 0uL, "Shader effect data not prepared")
    BindSlot(2, cmd, layout, setIndex)
  }

  private func BindSlot(offset int32, cmd VkCommandBuffer, layout VkPipelineLayout, setIndex uint32) {
    EnsureOpen()
    vkCheck(prep.Slot >= 0, "Primitive frame data not prepared")
    descriptors.CheckedBind(prep.Slot * 3 + offset, cmd, layout, setIndex, "primitive")
  }

  internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    vkRange(slotIndex >= 0 && slotIndex < slotCount && submissionSerial != 0uL, "submissionSerial")
    vkCheck(prep.Slot == slotIndex && prep.Recorded && prep.FlushDone, "Primitive slot has no submitted work")
    for b in allBufs { b.ValidateSubmission(slotIndex, submissionSerial) }
  }

  internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
    ValidateSubmission(slotIndex, submissionSerial)
    CommitSubmission(slotIndex, submissionSerial, false)
  }

  internal func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    vkRange(slotIndex >= 0 && slotIndex < slotCount && submissionSerial != 0uL, "submissionSerial")
    if prep.Slot == slotIndex {
      CommitSubmission(slotIndex, submissionSerial, true)
      return
    }
    vkCheck(prep.Slot < 0 && primBuf.SlotLifecycle(slotIndex).LastUseSerial == submissionSerial,
      "Primitive submission state not recoverable")
  }

  internal func Collect(completedSubmissionSerial uint64) {
    EnsureOpen()
    for b in allBufs { b.Collect(completedSubmissionSerial) }
    if lastStats.SlotIndex >= 0 && lastStats.SlotIndex < slotCount
      && primBuf.SlotLifecycle(lastStats.SlotIndex).LastUseSerial == 0uL { lastStats.LastUseSerial = 0uL }
  }

  internal func Abort(slotIndex int32) {
    EnsureOpen()
    vkRange(slotIndex >= 0 && slotIndex < slotCount, "slotIndex")
    if prep.Slot != slotIndex { return }
    if !prep.DirectMode {
      chunkCache.Abort()
      transformCache.Abort()
    }
    for b in allBufs { b.Abort(slotIndex) }
    ResetPreparedState()
    lastStats.Prepared = false
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed { return }
    disposed = true
    ResetPreparedState()
    chunkCache.Reset()
    transformCache.Reset()
    DestroyOrderBuffers()
    committedPrimGen = 0uL
    committedEffectBytes = 0uL
    committedEffectVersion = 0uL
    Array.Clear(boundGens)
    for b in allBufs { b.ResetAfterDeviceLoss() }
    descriptors.Destroy()
  }

  public func Dispose() {
    if disposed { return }
    vkCheck(prep.Slot < 0, "Primitive frame data has prepared work")
    primBuf.EnsureIdleForDispose("primitive frame data")
    disposed = true
    DestroyResources()
  }

  private func CommitSubmission(slotIndex int32, submissionSerial uint64, reconcile bool) {
    if !prep.DirectMode {
      chunkCache.Commit()
      transformCache.Commit()
      committedPrimGen = primBuf.Generation
    }
    committedEffectBytes = prep.EffectBytes
    committedEffectVersion = prep.EffectBytes > 0uL ? prep.EffectVersion : 0uL
    for b in allBufs {
      if reconcile { b.ReconcileSubmitted(slotIndex, submissionSerial) }
      else { b.MarkSubmitted(slotIndex, submissionSerial) }
    }
    ResetPreparedState()
    lastStats.Prepared = false
    lastStats.LastUseSerial = submissionSerial
  }

  private func UpdateDescriptorsIfNeeded() {
    let slot = prep.Slot
    let baseSet = slot * 3
    let g = slot * 5
    let pGen = primBuf.GenerationForSlot(slot)
    let tGen = transBuf.GenerationForSlot(slot)
    let oGen = orderGens[slot]
    let eGen = effectBuf.GenerationForSlot(slot)
    if boundGens[g] != pGen || boundGens[g + 1] != tGen || boundGens[g + 2] != oGen {
      descriptors.WriteStorage(baseSet, 0u, primBuf.BufferForSlot(slot))
      descriptors.WriteStorage(baseSet, 1u, transBuf.BufferForSlot(slot))
      descriptors.WriteStorage(baseSet, 2u, orderBufs[slot])
      boundGens[g] = pGen
      boundGens[g + 1] = tGen
      boundGens[g + 2] = oGen
    }
    if boundGens[g + 3] != pGen {
      descriptors.WriteStorage(baseSet + 1, 0u, primBuf.BufferForSlot(slot))
      boundGens[g + 3] = pGen
    }
    if boundGens[g + 4] != eGen {
      descriptors.WriteStorage(baseSet + 2, 0u, effectBuf.BufferForSlot(slot))
      boundGens[g + 4] = eGen
    }
  }

  private func EnsureOrderBuffer(slot int32, reqBytes VkDeviceSize) {
    if orderBufs[slot] != VkBuffer.Null && orderCaps[slot] >= reqBytes { return }
    var next = orderCaps[slot] == 0uL ? 4096uL : orderCaps[slot]
    while next < reqBytes {
      next = next > maxRange / 2uL ? maxRange : next * 2uL
    }
    next = Math.Min(next, maxRange)
    if orderBufs[slot] != VkBuffer.Null {
      var oldBuf = orderBufs[slot]
      var oldAlloc = orderAllocs[slot]
      orderBufs[slot] = VkBuffer.Null
      orderAllocs[slot] = nil
      orderCaps[slot] = 0uL
      VulkanBufferFactory.Destroy(device, dispatch, allocator, accounting, ref oldBuf, ref oldAlloc, accounting != nil)
    }
    let c = VulkanBufferFactory.CreateMapped(
      device, dispatch, allocator, accounting, next, uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT),
      VulkanMemoryPolicy.DeviceLocalHostVisiblePreferred, VulkanMemoryOwnerKind.Buffer, ownerId)
    orderBufs[slot] = c.Buffer
    orderAllocs[slot] = c.Allocation
    orderCaps[slot] = next
    orderNextGen++
    orderGens[slot] = orderNextGen
  }

  private func DestroyOrderBuffers() {
    for i in 0 ... orderBufs.Length {
      if orderBufs[i] != VkBuffer.Null || orderAllocs[i] != nil {
        var b = orderBufs[i]
        var a = orderAllocs[i]
        orderBufs[i] = VkBuffer.Null
        orderAllocs[i] = nil
        VulkanBufferFactory.Destroy(device, dispatch, allocator, accounting, ref b, ref a, accounting != nil)
      }
      orderCaps[i] = 0uL
      orderGens[i] = 0uL
    }
    orderCursor = 0
  }

  private func ResetPreparedState() {
    prep = PrimitivePreparedState{ Slot: -1 }
    orderWordCount = 0
    orderCursor = 0
  }

  private func DestroyResources() {
    DestroyOrderBuffers()
    for b in allBufs { b.Dispose() }
    descriptors.Destroy()
  }

  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanPrimitiveFrameData")
}

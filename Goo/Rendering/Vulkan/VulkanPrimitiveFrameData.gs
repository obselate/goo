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
  var SkippedTransferBytes VkDeviceSize
  var TransformTransferBytes VkDeviceSize
  var OrderTransferBytes VkDeviceSize
  var DirtyRecordCount int32
  var UploadRangeCount int32
  var FullUpload bool
  var CpuWriteOperations uint64
  var NativeFlushCalls uint64
  var RetainedReuse uint64
  var LastUseSerial uint64
  var Prepared bool

  var CpuWrittenBytes uint64
  var CpuComparedBytes uint64
  var HistoryCopiedBytes uint64
  var FlushRequests uint64
  var SubmittedTransferBytes uint64
  var RecordedCopyCommands uint64
  var RecordedBarriers uint64

  var TotalCpuWrittenBytes uint64
  var TotalCpuComparedBytes uint64
  var TotalHistoryCopiedBytes uint64
  var TotalFlushRequests uint64
  var TotalSubmittedTransferBytes uint64
  var TotalRecordedCopyCommands uint64
  var TotalRecordedBarriers uint64
  var TotalPlannedTransferBytes VkDeviceSize
  var TotalSkippedTransferBytes VkDeviceSize
  var TotalDirtyRecordCount uint64
  var TotalUploadRangeCount uint64
  var TotalFullUploads uint64
  var TotalCpuWriteOperations uint64
  var TotalNativeFlushCalls uint64
  var TotalRetainedReuse uint64
}

internal unsafe sealed class VulkanPrimitiveFrameData : IDisposable {
  private const RecordBytes VkDeviceSize = 128uL
  private const TransformBytes VkDeviceSize = 32uL
  private const InitialPrimitiveBytes VkDeviceSize = 16384uL
  private const InitialTransformBytes VkDeviceSize = 4096uL
  private const InitialOrderBytes VkDeviceSize = 4096uL
  private const InitialEffectDataBytes VkDeviceSize = 256uL

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
  private let primitiveDescriptorSetLayout VkDescriptorSetLayout
  private let recordBufferDescriptorSetLayout VkDescriptorSetLayout
  private let effectDataDescriptorSetLayout VkDescriptorSetLayout
  private let maxStorageBufferRange VkDeviceSize
  private let slotCount int32

  private let primitiveBuffer VulkanResidentGpuBuffer
  private let transformBuffer VulkanResidentGpuBuffer
  private let orderBuffer VulkanResidentGpuBuffer
  private let effectDataBuffer VulkanResidentGpuBuffer
  private var descriptors VulkanFrameDescriptorOwner

  private var boundBatchedPrimGens []uint64 = [2]uint64
  private var boundBatchedTransGens []uint64 = [2]uint64
  private var boundBatchedOrderGens []uint64 = [2]uint64
  private var boundRecordBufferGens []uint64 = [2]uint64
  private var boundEffectDataGens []uint64 = [2]uint64

  private let chunkCache VulkanPrimitiveChunkCache = VulkanPrimitiveChunkCache()
  private let transformCache VulkanTransformSlotTable = VulkanTransformSlotTable()
  private var orderWords []uint32 = [256]uint32
  private var orderWordCount int32
  private var orderHistoryWords []uint32 = Array.Empty[uint32]()
  private var orderHistoryWordCount int32
  private var orderHistoryGeneration uint64
  private var committedPrimitiveGeneration uint64
  private var committedEffectDataBytes VkDeviceSize
  private var committedEffectDataVersion uint64
  private var frameStamp uint64

  private var preparedSlot int32 = -1
  private var preparedDirectMode bool
  private var preparedBytes VkDeviceSize
  private var preparedRecords int32
  private var preparedDirtyRecords int32
  private var preparedEffectDataBytes VkDeviceSize
  private var preparedEffectDataVersion uint64
  private var preparedEffectDataNeedsWrite bool
  private var preparedEffectDataWritten bool
  private var preparedTransformBytes VkDeviceSize
  private var preparedOrderBytes VkDeviceSize
  private var preparedFlushDone bool
  private var preparedRecorded bool
  private var preparedRecordedCmd VkCommandBuffer = VkCommandBuffer.Null

  private var lastStats VulkanPrimitiveFrameStats
  private var totalCpuWrittenBytes uint64
  private var totalCpuComparedBytes uint64
  private var totalHistoryCopiedBytes uint64
  private var totalFlushRequests uint64
  private var totalSubmittedTransferBytes uint64
  private var totalRecordedCopyCommands uint64
  private var totalRecordedBarriers uint64
  private var totalPlannedTransferBytes VkDeviceSize
  private var totalSkippedTransferBytes VkDeviceSize
  private var totalDirtyRecordCount uint64
  private var totalUploadRangeCount uint64
  private var totalFullUploads uint64
  private var totalCpuWriteOperations uint64
  private var totalNativeFlushCalls uint64
  private var totalRetainedReuse uint64
  private var disposed bool

  internal prop PreparedSlot int32 { get -> preparedSlot }
  internal prop PreparedBytes VkDeviceSize { get -> preparedBytes }
  internal prop PreparedRecordCount int32 { get -> preparedRecords }
  internal prop EffectDataWordOffset uint32 { get -> 0u }
  internal prop FrameStamp uint64 { get -> frameStamp }
  internal prop OrderWordCount int32 { get -> orderWordCount }
  internal prop HasCommittedResidentState bool { get -> committedPrimitiveGeneration != 0uL }

  internal prop LastStats VulkanPrimitiveFrameStats {
    get {
      var snapshot = lastStats
      snapshot.TotalPlannedTransferBytes = totalPlannedTransferBytes
      snapshot.TotalSkippedTransferBytes = totalSkippedTransferBytes
      snapshot.TotalDirtyRecordCount = totalDirtyRecordCount
      snapshot.TotalUploadRangeCount = totalUploadRangeCount
      snapshot.TotalFullUploads = totalFullUploads
      snapshot.TotalCpuWriteOperations = totalCpuWriteOperations
      snapshot.TotalNativeFlushCalls = totalNativeFlushCalls
      snapshot.TotalRetainedReuse = totalRetainedReuse
      snapshot.TotalCpuWrittenBytes = totalCpuWrittenBytes
      snapshot.TotalCpuComparedBytes = totalCpuComparedBytes
      snapshot.TotalHistoryCopiedBytes = totalHistoryCopiedBytes
      snapshot.TotalFlushRequests = totalFlushRequests
      snapshot.TotalSubmittedTransferBytes = totalSubmittedTransferBytes
      snapshot.TotalRecordedCopyCommands = totalRecordedCopyCommands
      snapshot.TotalRecordedBarriers = totalRecordedBarriers
      return snapshot
    }
  }

  internal prop Totals VulkanPrimitiveFrameStats {
    get {
      return VulkanPrimitiveFrameStats{
        TotalCpuWrittenBytes: totalCpuWrittenBytes,
        TotalCpuComparedBytes: totalCpuComparedBytes,
        TotalHistoryCopiedBytes: totalHistoryCopiedBytes,
        TotalFlushRequests: totalFlushRequests,
        TotalSubmittedTransferBytes: totalSubmittedTransferBytes,
        TotalRecordedCopyCommands: totalRecordedCopyCommands,
        TotalRecordedBarriers: totalRecordedBarriers,
        TotalPlannedTransferBytes: totalPlannedTransferBytes,
        TotalSkippedTransferBytes: totalSkippedTransferBytes,
        TotalDirtyRecordCount: totalDirtyRecordCount,
        TotalUploadRangeCount: totalUploadRangeCount,
        TotalFullUploads: totalFullUploads,
        TotalCpuWriteOperations: totalCpuWriteOperations,
        TotalNativeFlushCalls: totalNativeFlushCalls,
        TotalRetainedReuse: totalRetainedReuse,
      }
    }
  }

  internal init(nativeDevice VkDevice, nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator,
    nativePrimitiveDescriptorSetLayout VkDescriptorSetLayout,
    nativeRecordBufferDescriptorSetLayout VkDescriptorSetLayout,
    nativeEffectDataDescriptorSetLayout VkDescriptorSetLayout,
    nativeMaxStorageBufferRange VkDeviceSize, nativeSlotCount int32,
    nativeObjectAccounting VulkanObjectAccounting?, ownerId uint64 = 0uL) {
      if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan device is null", "nativeDevice") }
      if nativeAllocator == nil { throw ArgumentNullException("nativeAllocator") }
      if nativePrimitiveDescriptorSetLayout == VkDescriptorSetLayout.Null {
        throw ArgumentException("Vulkan primitive descriptor set layout is null", "nativePrimitiveDescriptorSetLayout")
      }
      if nativeRecordBufferDescriptorSetLayout == VkDescriptorSetLayout.Null {
        throw ArgumentException("Vulkan record buffer descriptor set layout is null", "nativeRecordBufferDescriptorSetLayout")
      }
      if nativeEffectDataDescriptorSetLayout == VkDescriptorSetLayout.Null {
        throw ArgumentException("Vulkan effect data descriptor set layout is null", "nativeEffectDataDescriptorSetLayout")
      }
      if nativeMaxStorageBufferRange < RecordBytes { throw ArgumentOutOfRangeException("nativeMaxStorageBufferRange") }
      if nativeSlotCount < 1 || nativeSlotCount > 2 { throw ArgumentOutOfRangeException("nativeSlotCount") }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      primitiveDescriptorSetLayout = nativePrimitiveDescriptorSetLayout
      recordBufferDescriptorSetLayout = nativeRecordBufferDescriptorSetLayout
      effectDataDescriptorSetLayout = nativeEffectDataDescriptorSetLayout
      maxStorageBufferRange = nativeMaxStorageBufferRange
      slotCount = nativeSlotCount
      objectAccounting = nativeObjectAccounting
      primitiveBuffer = VulkanResidentGpuBuffer(device, dispatch, allocator,
        maxStorageBufferRange, slotCount, objectAccounting, InitialPrimitiveBytes, ownerId)
      transformBuffer = VulkanResidentGpuBuffer(device, dispatch, allocator,
        maxStorageBufferRange, slotCount, objectAccounting, InitialTransformBytes, ownerId)
      orderBuffer = VulkanResidentGpuBuffer(device, dispatch, allocator,
        maxStorageBufferRange, slotCount, objectAccounting, InitialOrderBytes, ownerId)
      effectDataBuffer = VulkanResidentGpuBuffer(device, dispatch, allocator,
        maxStorageBufferRange, slotCount, objectAccounting, InitialEffectDataBytes, ownerId)
      descriptors = VulkanFrameDescriptorOwner{
        Device: device,
        Dispatch: dispatch,
        ObjectAccounting: objectAccounting,
        Sets: [slotCount * 3]VkDescriptorSet,
      }
      try {
        CreateDescriptorResources()
      } catch (_ Exception) {
        DestroyResources()
        rethrow
      }
    }

  internal func BeginPrepare(slotIndex int32, maximumRecordCount uint64,
    effectDataByteCount int32, effectDataVersion uint64,
    completedSubmissionSerial uint64) ->
    BeginPrepareCore(slotIndex, maximumRecordCount, effectDataByteCount, effectDataVersion, completedSubmissionSerial, true)

  internal func BeginRetainedPrepare(slotIndex int32, maximumRecordCount uint64,
    effectDataByteCount int32, effectDataVersion uint64,
    completedSubmissionSerial uint64) ->
    BeginPrepareCore(slotIndex, maximumRecordCount, effectDataByteCount, effectDataVersion, completedSubmissionSerial, false)

  private func BeginPrepareCore(slotIndex int32, maximumRecordCount uint64,
    effectDataByteCount int32, effectDataVersion uint64,
    completedSubmissionSerial uint64, directMode bool) {
      EnsureOpen()
      if preparedSlot >= 0 { throw InvalidOperationException("Vulkan primitive frame data already has prepared work") }
      if slotIndex < 0 || slotIndex >= slotCount { throw ArgumentOutOfRangeException("slotIndex") }
      if effectDataByteCount < 0 || (effectDataByteCount & 3) != 0 {
        throw ArgumentOutOfRangeException("effectDataByteCount")
      }
      var recordLimit = maximumRecordCount
      if recordLimit == 0uL { recordLimit = 1uL }
      if recordLimit >= uint64(Int32.MaxValue) || recordLimit > maxStorageBufferRange / RecordBytes {
        throw ArgumentOutOfRangeException("maximumRecordCount")
      }
      let dataBytes = uint64(effectDataByteCount)
      if dataBytes > maxStorageBufferRange { throw ArgumentOutOfRangeException("effectDataByteCount") }
      Collect(completedSubmissionSerial)

      let minPrimRecords = Math.Max(recordLimit, uint64(Math.Max(chunkCache.HighWater, 1)))
      let requiredPrimBytes = minPrimRecords * RecordBytes
      let preservePrimBytes = VkDeviceSize(chunkCache.CommittedHighWater) * RecordBytes
      let _ = primitiveBuffer.BeginPrepare(slotIndex, requiredPrimBytes, completedSubmissionSerial, preservePrimBytes)

      let requiredTransBytes = VkDeviceSize(Math.Max(transformCache.HighWater, 1u)) * TransformBytes
      let preserveTransBytes = VkDeviceSize(transformCache.CommittedHighWater) * TransformBytes
      let _ = transformBuffer.BeginPrepare(slotIndex, requiredTransBytes, completedSubmissionSerial, preserveTransBytes)

      let requiredOrderBytes = Math.Max(VkDeviceSize(recordLimit) * 4uL, 16uL)
      let _ = orderBuffer.BeginPrepare(slotIndex, requiredOrderBytes, completedSubmissionSerial, 0uL)

      let requiredEffectBytes = Math.Max(dataBytes, 16uL)
      let _ = effectDataBuffer.BeginPrepare(slotIndex, requiredEffectBytes, completedSubmissionSerial, committedEffectDataBytes)

      preparedDirectMode = directMode
      preparedSlot = slotIndex
      preparedBytes = 0uL
      preparedRecords = 0
      preparedDirtyRecords = 0
      preparedEffectDataBytes = dataBytes
      preparedEffectDataVersion = effectDataVersion
      preparedEffectDataNeedsWrite = dataBytes > 0uL
        && (directMode
          || committedEffectDataBytes != dataBytes
          || committedEffectDataVersion != effectDataVersion)
      preparedEffectDataWritten = dataBytes == 0uL
      preparedTransformBytes = 0uL
      preparedOrderBytes = 0uL
      preparedFlushDone = false
      preparedRecorded = false
      preparedRecordedCmd = VkCommandBuffer.Null
      orderWordCount = 0
      if !directMode {
        frameStamp++
        if !transformCache.IdentityCommitted {
          StageIdentityTransform(slotIndex)
        }
      }
      lastStats = VulkanPrimitiveFrameStats{ SlotIndex: slotIndex, Prepared: true }
    }

  internal func WriteRecord(recordIndex int32, ref source VulkanPrimitiveGpuRecord) {
    EnsureOpen()
    if preparedSlot < 0 { throw InvalidOperationException("Vulkan primitive frame data is not prepared") }
    if recordIndex != preparedRecords { throw InvalidOperationException("Vulkan primitive record ordinal is not sequential") }
    if recordIndex < 0 || uint64(recordIndex) >= maxStorageBufferRange / RecordBytes {
      throw ArgumentOutOfRangeException("recordIndex")
    }
    let dstOffset = VkDeviceSize(recordIndex) * RecordBytes
    let _ = primitiveBuffer.EnsureCapacity(dstOffset + RecordBytes, VkDeviceSize(chunkCache.CommittedHighWater) * RecordBytes)
    let dst = primitiveBuffer.Stage(preparedSlot, dstOffset, RecordBytes)
    Unsafe.Copy(dst, in source)
    CountCpuWrite(RecordBytes)
    preparedRecords++
    preparedDirtyRecords++
  }

  internal func WriteEffectData(source []uint8, byteCount int32) {
    EnsureOpen()
    if preparedSlot < 0 { throw InvalidOperationException("Vulkan primitive frame data is not prepared") }
    if byteCount < 0 || uint64(byteCount) != preparedEffectDataBytes || byteCount > source.Length {
      throw ArgumentOutOfRangeException("byteCount")
    }
    if byteCount > 0 && preparedEffectDataNeedsWrite {
      let dst = effectDataBuffer.Stage(preparedSlot, 0uL, VkDeviceSize(byteCount))
      ReadOnlySpan[uint8](source, 0, byteCount).CopyTo(Span[uint8](dst, byteCount))
      CountCpuWrite(VkDeviceSize(byteCount))
    }
    preparedEffectDataWritten = true
  }

  internal func ResolveTransformSlot(scrollOwnerKey uint64, scrollX float32, scrollY float32) uint32 {
    let slot = transformCache.Resolve(scrollOwnerKey, scrollX, scrollY, frameStamp, out var needsUpload)
    if needsUpload {
      let dstOffset = VkDeviceSize(slot) * TransformBytes
      let _ = transformBuffer.EnsureCapacity(dstOffset + TransformBytes, VkDeviceSize(transformCache.CommittedHighWater) * TransformBytes)
      let dst = *VulkanTransformGpuRecord(transformBuffer.Stage(preparedSlot, dstOffset, TransformBytes))
      dst[0] = VulkanTransformGpuRecord{
        row0_x: 1.0F, row0_y: 0.0F, row0_z: -scrollX, row0_w: scrollX,
        row1_x: 0.0F, row1_y: 1.0F, row1_z: -scrollY, row1_w: scrollY,
      }
      preparedTransformBytes += TransformBytes
    }
    return slot
  }

  internal func TryReuseChunk(key RetainedChunkKey, digest uint64, out entry RetainedChunkEntry?) bool {
    if committedPrimitiveGeneration == 0uL || digest == 0uL {
      entry = nil
      return false
    }
    if chunkCache.TryGet(key, out var existing) && existing != nil {
      if existing.FastEligible && existing.CommittedDigest == digest {
        existing.FrameStamp = frameStamp
        entry = existing
        return true
      }
    }
    entry = nil
    return false
  }

  internal func RemoveChunk(key RetainedChunkKey) -> chunkCache.RemoveChunk(key)

  internal func CommitChunkRecords(
    key RetainedChunkKey,
    records []VulkanPrimitiveGpuRecord,
    stagingKinds []uint8,
    count int32,
    digest uint64,
    fastEligible bool,
    forceStage bool,
    out firstSlot int32) RetainedChunkEntry {
      let maxSlots = maxStorageBufferRange / RecordBytes
      let entry = chunkCache.AcquireChunk(key, count, maxSlots, frameStamp)
      firstSlot = entry.FirstSlot
      let neededBytes = VkDeviceSize(entry.FirstSlot + count) * RecordBytes
      let _ = primitiveBuffer.EnsureCapacity(neededBytes, VkDeviceSize(chunkCache.CommittedHighWater) * RecordBytes)
      for i in 0 ... count {
        let slotIdx = entry.FirstSlot + i
        var record = records[i]
        if stagingKinds[i] == 3u {
          record.packedColorsExtra_w = uint32(slotIdx + 1)
          records[i].packedColorsExtra_w = record.packedColorsExtra_w
        }
        let same = !forceStage && committedPrimitiveGeneration != 0uL
          && chunkCache.MatchesCommittedSlot(slotIdx, ref record)
        if !same {
          let dst = primitiveBuffer.Stage(preparedSlot, VkDeviceSize(slotIdx) * RecordBytes, RecordBytes)
          Unsafe.Copy(dst, in record)
          chunkCache.RecordStagedSlot(slotIdx, ref record)
          CountCpuWrite(RecordBytes)
          preparedDirtyRecords++
        }
      }
      if digest != 0uL && fastEligible {
        chunkCache.MarkChunkStaged(entry, digest, true)
      } else {
        chunkCache.MarkChunkStaged(entry, 0uL, false)
      }
      return entry
    }

  internal func RecordRetainedChunkCount(recordCount int32) {
    preparedRecords += recordCount
  }

  internal func AppendOrderSlot(primitiveSlot uint32) {
    if orderWordCount >= orderWords.Length {
      orderWords = GrowArray(orderWords, orderWords.Length, orderWordCount + 1, 256)
    }
    orderWords[orderWordCount] = primitiveSlot
    orderWordCount++
  }

  internal func AppendOrderRange(firstSlot int32, count int32) {
    if count <= 0 { return }
    let needed = orderWordCount + count
    if needed > orderWords.Length {
      orderWords = GrowArray(orderWords, orderWords.Length, needed, 256)
    }
    for i in 0 ... count {
      orderWords[orderWordCount + i] = uint32(firstSlot + i)
    }
    orderWordCount = needed
  }

  internal func FinishPrepare() {
    EnsureOpen()
    if preparedSlot < 0 { throw InvalidOperationException("Vulkan primitive frame data has no prepared work") }
    if !preparedEffectDataWritten { throw InvalidOperationException("Vulkan shader effect data was not written") }
    if preparedFlushDone { throw InvalidOperationException("Vulkan primitive frame data is already prepared") }

    if !preparedDirectMode {
      chunkCache.ReclaimUnused(frameStamp)
      transformCache.ReclaimUnused(frameStamp)
      if orderWordCount > 0 {
        let neededOrderBytes = VkDeviceSize(orderWordCount) * 4uL
        let _ = orderBuffer.EnsureCapacity(neededOrderBytes, 0uL)
        fixed srcPtr *uint32 = orderWords {
          preparedOrderBytes = orderBuffer.StageChangedBlocks(
            preparedSlot, srcPtr, orderWordCount,
            ref orderHistoryWords, ref orderHistoryWordCount, ref orderHistoryGeneration
          )
        }
      } else if orderHistoryGeneration != orderBuffer.Generation {
        let zeroPtr = *uint32(orderBuffer.Stage(preparedSlot, 0uL, 16uL))
        zeroPtr[0] = 0u
        zeroPtr[1] = 0u
        zeroPtr[2] = 0u
        zeroPtr[3] = 0u
        orderHistoryGeneration = orderBuffer.Generation
        orderHistoryWordCount = 0
        preparedOrderBytes = 16uL
      }
    }

    if preparedRecords <= 0 && preparedDirectMode {
      preparedRecords = 1
      let dst = primitiveBuffer.Stage(preparedSlot, 0uL, RecordBytes)
      Span[uint32](dst, 32).Clear()
      CountCpuWrite(RecordBytes)
      preparedDirtyRecords = 1
    }

    let primitiveRecordBytes = VkDeviceSize(preparedRecords) * RecordBytes
    preparedBytes = primitiveRecordBytes + preparedEffectDataBytes

    let primTransfer = primitiveBuffer.SlotUsedBytes(preparedSlot)
    let effectTransfer = effectDataBuffer.SlotUsedBytes(preparedSlot)
    let plannedTransferBytes = primTransfer + effectTransfer
    let skippedTransferBytes = if preparedBytes > plannedTransferBytes { preparedBytes - plannedTransferBytes } else { 0uL }
    let fullUpload = (preparedDirectMode && preparedDirtyRecords == preparedRecords)
      || (!preparedDirectMode && committedPrimitiveGeneration == 0uL && preparedRecords > 0)
    let retainedReuse = if fullUpload || preparedDirtyRecords >= preparedRecords {
      0uL
    } else {
      uint64(preparedRecords - preparedDirtyRecords)
    }

    FlushAllBuffers(preparedSlot)
    UpdateDescriptorsIfNeeded()

    let rangeCount = primitiveBuffer.SlotCopyCount(preparedSlot) + effectDataBuffer.SlotCopyCount(preparedSlot)
    lastStats.SlotIndex = preparedSlot
    lastStats.RecordCount = preparedRecords
    lastStats.ByteCount = preparedBytes
    lastStats.Capacity = primitiveBuffer.Capacity
    lastStats.BufferGeneration = primitiveBuffer.Generation
    lastStats.PlannedTransferBytes = plannedTransferBytes
    lastStats.SkippedTransferBytes = skippedTransferBytes
    lastStats.TransformTransferBytes = preparedTransformBytes
    lastStats.OrderTransferBytes = preparedOrderBytes
    lastStats.DirtyRecordCount = preparedDirtyRecords
    lastStats.UploadRangeCount = rangeCount
    lastStats.FullUpload = fullUpload
    lastStats.RetainedReuse = retainedReuse
    lastStats.LastUseSerial = primitiveBuffer.SlotLifecycle(preparedSlot).LastUseSerial
    lastStats.Prepared = true
    totalPlannedTransferBytes = SaturatingAdd(totalPlannedTransferBytes, plannedTransferBytes)
    totalSkippedTransferBytes = SaturatingAdd(totalSkippedTransferBytes, skippedTransferBytes)
    totalDirtyRecordCount = SaturatingAdd(totalDirtyRecordCount, uint64(preparedDirtyRecords))
    totalUploadRangeCount = SaturatingAdd(totalUploadRangeCount, uint64(rangeCount))
    if fullUpload { totalFullUploads = SaturatingAdd(totalFullUploads, 1uL) }
    totalRetainedReuse = SaturatingAdd(totalRetainedReuse, retainedReuse)
  }

  internal func RecordUpload(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null { throw ArgumentException("Command buffer is null", "commandBuffer") }
    if preparedSlot < 0 { throw InvalidOperationException("Vulkan primitive frame data is not prepared") }
    if preparedRecorded {
      if preparedRecordedCmd != commandBuffer {
        throw InvalidOperationException("Vulkan primitive frame upload belongs to another command buffer")
      }
      return
    }
    let vertFrag = VkConstants.VK_PIPELINE_STAGE_2_VERTEX_SHADER_BIT | VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
    let vert = VkConstants.VK_PIPELINE_STAGE_2_VERTEX_SHADER_BIT
    let frag = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT

    let primCopied = primitiveBuffer.RecordUpload(commandBuffer, preparedSlot, vertFrag)
    let _ = transformBuffer.RecordUpload(commandBuffer, preparedSlot, vert)
    let _ = orderBuffer.RecordUpload(commandBuffer, preparedSlot, vert)
    let effectCopied = effectDataBuffer.RecordUpload(commandBuffer, preparedSlot, frag)
    if primCopied > 0uL || effectCopied > 0uL {
      lastStats.RecordedCopyCommands++
      totalRecordedCopyCommands = SaturatingAdd(totalRecordedCopyCommands, 1uL)
      lastStats.RecordedBarriers++
      totalRecordedBarriers = SaturatingAdd(totalRecordedBarriers, 1uL)
    }
    preparedRecorded = true
    preparedRecordedCmd = commandBuffer
  }

  internal func FlushBeforeSubmit() VkResult {
    EnsureOpen()
    if preparedSlot < 0 { return VkConstants.VK_SUCCESS }
    if !preparedRecorded || !preparedFlushDone {
      throw InvalidOperationException("Vulkan primitive frame upload is not ready for submit")
    }
    return VkConstants.VK_SUCCESS
  }

  internal func BindBatched(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout, setIndex uint32) {
    ValidateBindArgs(commandBuffer, pipelineLayout)
    descriptors.Bind(preparedSlot * 3 + 0, commandBuffer, pipelineLayout, setIndex)
  }

  internal func BindRecordBuffer(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout, setIndex uint32) {
    ValidateBindArgs(commandBuffer, pipelineLayout)
    descriptors.Bind(preparedSlot * 3 + 1, commandBuffer, pipelineLayout, setIndex)
  }

  internal func BindEffectData(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout, setIndex uint32) {
    ValidateBindArgs(commandBuffer, pipelineLayout)
    if preparedEffectDataBytes == 0uL { throw InvalidOperationException("Vulkan shader effect data is not prepared") }
    descriptors.Bind(preparedSlot * 3 + 2, commandBuffer, pipelineLayout, setIndex)
  }

  internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    if preparedSlot != slotIndex || !preparedRecorded || !preparedFlushDone {
      throw InvalidOperationException("Vulkan primitive frame slot has no submitted work")
    }
    primitiveBuffer.ValidateSubmission(slotIndex, submissionSerial)
    transformBuffer.ValidateSubmission(slotIndex, submissionSerial)
    orderBuffer.ValidateSubmission(slotIndex, submissionSerial)
    effectDataBuffer.ValidateSubmission(slotIndex, submissionSerial)
  }

  internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
    ValidateSubmission(slotIndex, submissionSerial)
    CommitSubmission(slotIndex, submissionSerial, false)
  }

  internal func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount || submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    if preparedSlot == slotIndex {
      CommitSubmission(slotIndex, submissionSerial, true)
      return
    }
    if preparedSlot >= 0 {
      throw InvalidOperationException("Vulkan primitive frame data belongs to another slot")
    }
    if primitiveBuffer.SlotLifecycle(slotIndex).LastUseSerial != submissionSerial {
      throw InvalidOperationException("Vulkan primitive frame submission state is not recoverable")
    }
  }

  internal func Collect(completedSubmissionSerial uint64) {
    EnsureOpen()
    primitiveBuffer.Collect(completedSubmissionSerial)
    transformBuffer.Collect(completedSubmissionSerial)
    orderBuffer.Collect(completedSubmissionSerial)
    effectDataBuffer.Collect(completedSubmissionSerial)
    if lastStats.SlotIndex >= 0 && lastStats.SlotIndex < slotCount
      && primitiveBuffer.SlotLifecycle(lastStats.SlotIndex).LastUseSerial == 0uL {
      lastStats.LastUseSerial = 0uL
    }
  }

  internal func Abort(slotIndex int32) {
    EnsureOpen()
    if slotIndex < 0 || slotIndex >= slotCount { throw ArgumentOutOfRangeException("slotIndex") }
    if preparedSlot != slotIndex { return }
    if !preparedDirectMode {
      chunkCache.Abort()
      transformCache.Abort()
      if orderBuffer.SlotUsedBytes(slotIndex) > 0uL {
        orderHistoryGeneration = 0uL
      }
    }
    primitiveBuffer.Abort(slotIndex)
    transformBuffer.Abort(slotIndex)
    orderBuffer.Abort(slotIndex)
    effectDataBuffer.Abort(slotIndex)
    ResetPreparedState()
    lastStats.Prepared = false
  }

  internal func DisposeAfterDeviceLoss() {
    if disposed { return }
    disposed = true
    ResetPreparedState()
    chunkCache.Reset()
    transformCache.Reset()
    orderHistoryWordCount = 0
    orderHistoryGeneration = 0uL
    committedPrimitiveGeneration = 0uL
    committedEffectDataBytes = 0uL
    committedEffectDataVersion = 0uL
    Array.Clear(boundBatchedPrimGens)
    Array.Clear(boundBatchedTransGens)
    Array.Clear(boundBatchedOrderGens)
    Array.Clear(boundRecordBufferGens)
    Array.Clear(boundEffectDataGens)
    primitiveBuffer.ResetAfterDeviceLoss()
    transformBuffer.ResetAfterDeviceLoss()
    orderBuffer.ResetAfterDeviceLoss()
    effectDataBuffer.ResetAfterDeviceLoss()
    descriptors.Destroy()
  }

  public func Dispose() {
    if disposed { return }
    if preparedSlot >= 0 { throw InvalidOperationException("Vulkan primitive frame data has prepared work") }
    for i in 0 ... slotCount {
      let lifecycle = primitiveBuffer.SlotLifecycle(i)
      if lifecycle.Submitted || lifecycle.LastUseSerial != 0uL {
        throw InvalidOperationException("Vulkan primitive frame data is still in flight")
      }
    }
    disposed = true
    DestroyResources()
  }

  deinit {
    try { Dispose() } catch (_ Exception) { }
  }

  private func CommitSubmission(slotIndex int32, submissionSerial uint64, reconcile bool) {
    lastStats.SubmittedTransferBytes = lastStats.PlannedTransferBytes
    totalSubmittedTransferBytes = SaturatingAdd(totalSubmittedTransferBytes, lastStats.SubmittedTransferBytes)
    if !preparedDirectMode {
      chunkCache.Commit()
      transformCache.Commit()
      committedPrimitiveGeneration = primitiveBuffer.Generation
    }
    if preparedEffectDataBytes > 0uL {
      committedEffectDataBytes = preparedEffectDataBytes
      committedEffectDataVersion = preparedEffectDataVersion
    } else {
      committedEffectDataBytes = 0uL
      committedEffectDataVersion = 0uL
    }
    if reconcile {
      primitiveBuffer.ReconcileSubmitted(slotIndex, submissionSerial)
      transformBuffer.ReconcileSubmitted(slotIndex, submissionSerial)
      orderBuffer.ReconcileSubmitted(slotIndex, submissionSerial)
      effectDataBuffer.ReconcileSubmitted(slotIndex, submissionSerial)
    } else {
      primitiveBuffer.MarkSubmitted(slotIndex, submissionSerial)
      transformBuffer.MarkSubmitted(slotIndex, submissionSerial)
      orderBuffer.MarkSubmitted(slotIndex, submissionSerial)
      effectDataBuffer.MarkSubmitted(slotIndex, submissionSerial)
    }
    ResetPreparedState()
    lastStats.Prepared = false
    lastStats.LastUseSerial = submissionSerial
  }

  private func StageIdentityTransform(slotIndex int32) {
    let dst = *VulkanTransformGpuRecord(transformBuffer.Stage(slotIndex, 0uL, TransformBytes))
    dst[0] = VulkanTransformGpuRecord{
      row0_x: 1.0F, row0_y: 0.0F, row0_z: 0.0F, row0_w: 0.0F,
      row1_x: 0.0F, row1_y: 1.0F, row1_z: 0.0F, row1_w: 0.0F,
    }
    preparedTransformBytes += TransformBytes
  }

  private func FlushAllBuffers(slotIndex int32) {
    let primUsed = primitiveBuffer.SlotUsedBytes(slotIndex)
    let effectUsed = effectDataBuffer.SlotUsedBytes(slotIndex)
    let r0 = primitiveBuffer.FlushBeforeSubmit(slotIndex, out var native0)
    let r1 = transformBuffer.FlushBeforeSubmit(slotIndex, out var native1)
    let r2 = orderBuffer.FlushBeforeSubmit(slotIndex, out var native2)
    let r3 = effectDataBuffer.FlushBeforeSubmit(slotIndex, out var native3)
    if r0 != VkConstants.VK_SUCCESS || r1 != VkConstants.VK_SUCCESS
      || r2 != VkConstants.VK_SUCCESS || r3 != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("vkFlushMappedMemoryRanges failed for Vulkan primitive frame data")
    }
    if primUsed > 0uL || effectUsed > 0uL {
      lastStats.FlushRequests++
      totalFlushRequests = SaturatingAdd(totalFlushRequests, 1uL)
      if native0 || native3 {
        lastStats.NativeFlushCalls++
        totalNativeFlushCalls = SaturatingAdd(totalNativeFlushCalls, 1uL)
      }
    }
    let _ = native1
    let _ = native2
    preparedFlushDone = true
  }

  private func CreateDescriptorResources() {
    var poolSize = VkDescriptorPoolSize{
      _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_BUFFER,
      descriptorCount: uint32(5 * slotCount),
    }
    let totalSets = slotCount * 3
    let layouts *VkDescriptorSetLayout = stackalloc[6]VkDescriptorSetLayout
    for slot in 0 ... slotCount {
      layouts[slot * 3 + 0] = primitiveDescriptorSetLayout
      layouts[slot * 3 + 1] = recordBufferDescriptorSetLayout
      layouts[slot * 3 + 2] = effectDataDescriptorSetLayout
    }
    fixed setPointer *VkDescriptorSet = descriptors.Sets {
      descriptors.Adopt(VulkanDescriptorFactory.CreatePoolAndAllocate(
        device, dispatch, objectAccounting, &poolSize, 1u, layouts, uint32(totalSets), setPointer
      ))
    }
  }

  private func UpdateDescriptorsIfNeeded() {
    let slot = preparedSlot
    let baseIndex = slot * 3
    let primGen = primitiveBuffer.Generation
    let transGen = transformBuffer.Generation
    let orderGen = orderBuffer.Generation
    let effectGen = effectDataBuffer.Generation
    if boundBatchedPrimGens[slot] != primGen || boundBatchedTransGens[slot] != transGen || boundBatchedOrderGens[slot] != orderGen {
      let set = descriptors.Sets[baseIndex + 0]
      VulkanDescriptorFactory.WriteStorageBuffer(device, dispatch, set, 0u, primitiveBuffer.Buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))
      VulkanDescriptorFactory.WriteStorageBuffer(device, dispatch, set, 1u, transformBuffer.Buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))
      VulkanDescriptorFactory.WriteStorageBuffer(device, dispatch, set, 2u, orderBuffer.Buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))
      boundBatchedPrimGens[slot] = primGen
      boundBatchedTransGens[slot] = transGen
      boundBatchedOrderGens[slot] = orderGen
    }
    if boundRecordBufferGens[slot] != primGen {
      VulkanDescriptorFactory.WriteStorageBuffer(device, dispatch, descriptors.Sets[baseIndex + 1], 0u, primitiveBuffer.Buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))
      boundRecordBufferGens[slot] = primGen
    }
    if boundEffectDataGens[slot] != effectGen {
      VulkanDescriptorFactory.WriteStorageBuffer(device, dispatch, descriptors.Sets[baseIndex + 2], 0u, effectDataBuffer.Buffer, 0uL, VkDeviceSize(VkConstants.VK_WHOLE_SIZE))
      boundEffectDataGens[slot] = effectGen
    }
  }

  private func ValidateBindArgs(commandBuffer VkCommandBuffer, pipelineLayout VkPipelineLayout) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null || pipelineLayout == VkPipelineLayout.Null {
      throw ArgumentException("Vulkan primitive descriptor binding arguments are invalid")
    }
    if preparedSlot < 0 { throw InvalidOperationException("Vulkan primitive frame data is not prepared") }
  }

  private func CountCpuWrite(bytes uint64) {
    lastStats.CpuWrittenBytes += bytes
    lastStats.CpuWriteOperations++
    totalCpuWrittenBytes = SaturatingAdd(totalCpuWrittenBytes, bytes)
    totalCpuWriteOperations = SaturatingAdd(totalCpuWriteOperations, 1uL)
  }

  private func ResetPreparedState() {
    preparedSlot = -1
    preparedDirectMode = false
    preparedBytes = 0uL
    preparedRecords = 0
    preparedDirtyRecords = 0
    preparedEffectDataBytes = 0uL
    preparedEffectDataVersion = 0uL
    preparedEffectDataNeedsWrite = false
    preparedEffectDataWritten = false
    preparedTransformBytes = 0uL
    preparedOrderBytes = 0uL
    preparedFlushDone = false
    preparedRecorded = false
    preparedRecordedCmd = VkCommandBuffer.Null
    orderWordCount = 0
  }

  private func DestroyResources() {
    primitiveBuffer.Dispose()
    transformBuffer.Dispose()
    orderBuffer.Dispose()
    effectDataBuffer.Dispose()
    descriptors.Destroy()
  }

  private func EnsureOpen() {
    if disposed { throw ObjectDisposedException("VulkanPrimitiveFrameData") }
  }

  private func SaturatingAdd(current uint64, value uint64) uint64 ->
    if value > uint64.MaxValue - current { uint64.MaxValue } else { current + value }
}

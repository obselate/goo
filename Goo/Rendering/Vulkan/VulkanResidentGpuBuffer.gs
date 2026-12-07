package Goo

import System

internal unsafe struct VulkanRetiredDeviceBuffer {
  internal var Buffer VkBuffer
  internal var Allocation VulkanMemoryAllocation?
  internal var Accounted bool
  internal var RetireSerial uint64
}

internal unsafe struct VulkanDeltaStagingSlot {
  internal var Buffer VkBuffer
  internal var Allocation VulkanMemoryAllocation?
  internal var Accounted bool
  internal var Capacity VkDeviceSize
  internal var UsedBytes VkDeviceSize
  internal var Copies []VkBufferCopy
  internal var CopyCount int32
  internal var MinDstOffset VkDeviceSize
  internal var MaxDstEnd VkDeviceSize
  internal var Lifecycle VulkanFrameSlotLifecycle
  internal var IdleBurstFrames int32
}

internal unsafe sealed class VulkanResidentGpuBuffer : IDisposable {
  internal const InitialStagingBytes VkDeviceSize = 16384uL
  internal const SteadyStagingCapBytes VkDeviceSize = 131072uL
  private const StagingTrimIdleFrames int32 = 16

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
  private let maxBufferRange VkDeviceSize
  private let initialDeviceBytes VkDeviceSize
  private let ownerId uint64
  private let slots []VulkanDeltaStagingSlot
  private var retiredBuffers []VulkanRetiredDeviceBuffer = [0]VulkanRetiredDeviceBuffer
  private var retiredCount int32
  private var deviceBuffer VkBuffer
  private var deviceAllocation VulkanMemoryAllocation?
  private var deviceAccounted bool
  private var deviceCapacity VkDeviceSize
  private var deviceGeneration uint64
  private var pendingGrowthSourceBuffer VkBuffer
  private var pendingGrowthSourceAllocation VulkanMemoryAllocation?
  private var pendingGrowthSourceAccounted bool
  private var pendingGrowthCopyBytes VkDeviceSize
  private var lastSubmittedSerial uint64
  private var lastCompletedSerial uint64
  private var preparedSlot int32 = -1
  private var disposed bool

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator,
    nativeMaxBufferRange VkDeviceSize,
    nativeSlotCount int32,
    nativeObjectAccounting VulkanObjectAccounting?,
    initialBytes VkDeviceSize = 4096uL,
    memoryOwnerId uint64 = 0uL) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan device is null", "nativeDevice")
      }
      if nativeAllocator == nil {
        throw ArgumentNullException("nativeAllocator")
      }
      if nativeSlotCount < 1 || nativeSlotCount > 2 {
        throw ArgumentOutOfRangeException("nativeSlotCount")
      }
      if nativeMaxBufferRange == 0uL {
        throw ArgumentOutOfRangeException("nativeMaxBufferRange")
      }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      objectAccounting = nativeObjectAccounting
      maxBufferRange = nativeMaxBufferRange
      initialDeviceBytes = if initialBytes == 0uL { 4096uL } else { initialBytes }
      ownerId = memoryOwnerId
      slots = [nativeSlotCount]VulkanDeltaStagingSlot
      for i in 0 ... nativeSlotCount {
        slots[i].Copies = [8]VkBufferCopy
        slots[i].MinDstOffset = uint64.MaxValue
      }
    }

  internal prop Buffer VkBuffer { get -> deviceBuffer }
  internal prop Capacity VkDeviceSize { get -> deviceCapacity }
  internal prop Generation uint64 { get -> deviceGeneration }
  internal prop PreparedSlot int32 { get -> preparedSlot }
  internal prop SlotCount int32 { get -> slots.Length }

  internal func SlotLifecycle(slotIndex int32) VulkanFrameSlotLifecycle -> slots[ValidateSlot(slotIndex)].Lifecycle
  internal func SlotCopyCount(slotIndex int32) int32 -> slots[ValidateSlot(slotIndex)].CopyCount
  internal func SlotUsedBytes(slotIndex int32) VkDeviceSize -> slots[ValidateSlot(slotIndex)].UsedBytes

  internal func BeginPrepare(
    slotIndex int32,
    requiredDeviceBytes VkDeviceSize,
    completedSubmissionSerial uint64,
    preserveBytes VkDeviceSize = 0uL) bool {
      EnsureOpen()
      let index = ValidateSlot(slotIndex)
      Collect(completedSubmissionSerial)
      if slots[index].Lifecycle.LastUseSerial > completedSubmissionSerial {
        throw InvalidOperationException("Vulkan resident buffer staging slot is still in flight")
      }
      if slots[index].Lifecycle.Prepared || slots[index].Lifecycle.Recorded {
        throw InvalidOperationException("Vulkan resident buffer staging slot has prepared work")
      }
      let targetBytes = if requiredDeviceBytes == 0uL { initialDeviceBytes } else { requiredDeviceBytes }
      if targetBytes > maxBufferRange {
        throw ArgumentOutOfRangeException("requiredDeviceBytes")
      }
      let grew = EnsureDeviceCapacity(targetBytes, preserveBytes)
      slots[index].UsedBytes = 0uL
      slots[index].CopyCount = 0
      slots[index].MinDstOffset = uint64.MaxValue
      slots[index].MaxDstEnd = 0uL
      slots[index].Lifecycle.Begin()
      preparedSlot = index
      return grew
    }

  internal func EnsureCapacity(requiredDeviceBytes VkDeviceSize, preserveBytes VkDeviceSize) bool {
    EnsureOpen()
    let targetBytes = if requiredDeviceBytes == 0uL { initialDeviceBytes } else { requiredDeviceBytes }
    if targetBytes > maxBufferRange {
      throw ArgumentOutOfRangeException("requiredDeviceBytes")
    }
    return EnsureDeviceCapacity(targetBytes, preserveBytes)
  }

  internal func Stage(slotIndex int32, dstOffset VkDeviceSize, byteCount VkDeviceSize) *void {
    EnsureOpen()
    let index = ValidateSlot(slotIndex)
    if byteCount == 0uL {
      throw ArgumentOutOfRangeException("byteCount")
    }
    if dstOffset > deviceCapacity || byteCount > deviceCapacity - dstOffset {
      throw ArgumentOutOfRangeException("dstOffset")
    }
    let srcOffset = slots[index].UsedBytes
    if srcOffset > uint64.MaxValue - byteCount {
      throw OverflowException("Vulkan delta staging byte offset overflow")
    }
    let requiredStaging = srcOffset + byteCount
    EnsureStagingCapacity(index, requiredStaging)
    let basePtr = slots[index].Allocation!!.mapped
    let dstPtr = PointerAt(basePtr, srcOffset)
    slots[index].UsedBytes = requiredStaging
    let copyCount = slots[index].CopyCount
    if copyCount > 0 {
      let prev = slots[index].Copies[copyCount - 1]
      if prev.srcOffset + prev.size == srcOffset && prev.dstOffset + prev.size == dstOffset {
        slots[index].Copies[copyCount - 1].size = prev.size + byteCount
      } else {
        AppendCopy(index, srcOffset, dstOffset, byteCount)
      }
    } else {
      AppendCopy(index, srcOffset, dstOffset, byteCount)
    }
    if dstOffset < slots[index].MinDstOffset {
      slots[index].MinDstOffset = dstOffset
    }
    let dstEnd = dstOffset + byteCount
    if dstEnd > slots[index].MaxDstEnd {
      slots[index].MaxDstEnd = dstEnd
    }
    return dstPtr
  }

  internal func StageChangedBlocks(
    slotIndex int32,
    source *uint32,
    wordCount int32,
    ref historyWords []uint32,
    ref historyWordCount int32,
    ref historyGeneration uint64,
    blockWords int32 = 16) VkDeviceSize {
      if wordCount <= 0 {
        historyWordCount = 0
        historyGeneration = deviceGeneration
        return 0uL
      }
      if historyWords.Length < wordCount {
        historyWords = GrowArray(historyWords, historyWords.Length, wordCount, 256)
      }
      let totalBytes = VkDeviceSize(wordCount) * 4uL
      if historyGeneration != deviceGeneration || historyWordCount == 0 {
        let dst = Stage(slotIndex, 0uL, totalBytes)
        Buffer.MemoryCopy(*void(source), dst, int64(totalBytes), int64(totalBytes))
        fixed histPtr *uint32 = historyWords {
          Buffer.MemoryCopy(*void(source), *void(histPtr), int64(totalBytes), int64(totalBytes))
        }
        historyWordCount = wordCount
        historyGeneration = deviceGeneration
        return totalBytes
      }
      var stagedBytes VkDeviceSize = 0uL
      fixed histPtr *uint32 = historyWords {
        var word int32 = 0
        while word < wordCount {
          let blockEnd = Math.Min(word + blockWords, wordCount)
          var dirty = blockEnd > historyWordCount
          if !dirty {
            var i = word
            while i < blockEnd {
              if source[i] != histPtr[i] {
                dirty = true
                break
              }
              i++
            }
          }
          if !dirty {
            word = blockEnd
            continue
          }
          let runStart = word
          var runEnd = blockEnd
          while runEnd < wordCount {
            let nextEnd = Math.Min(runEnd + blockWords, wordCount)
            var nextDirty = nextEnd > historyWordCount
            if !nextDirty {
              var i = runEnd
              while i < nextEnd {
                if source[i] != histPtr[i] {
                  nextDirty = true
                  break
                }
                i++
              }
            }
            if !nextDirty { break }
            runEnd = nextEnd
          }
          let byteOffset = VkDeviceSize(runStart) * 4uL
          let runBytes = VkDeviceSize(runEnd - runStart) * 4uL
          let dst = Stage(slotIndex, byteOffset, runBytes)
          Buffer.MemoryCopy(*void(source + runStart), dst, int64(runBytes), int64(runBytes))
          Buffer.MemoryCopy(*void(source + runStart), *void(histPtr + runStart), int64(runBytes), int64(runBytes))
          stagedBytes += runBytes
          word = runEnd
        }
      }
      historyWordCount = wordCount
      historyGeneration = deviceGeneration
      return stagedBytes
    }

  internal func RecordUpload(
    commandBuffer VkCommandBuffer,
    slotIndex int32,
    destinationStages VkPipelineStageFlags2) VkDeviceSize {
      EnsureOpen()
      if commandBuffer == VkCommandBuffer.Null {
        throw ArgumentException("Command buffer is null", "commandBuffer")
      }
      let index = ValidateSlot(slotIndex)
      if !slots[index].Lifecycle.Prepared {
        throw InvalidOperationException("Vulkan resident buffer slot is not prepared")
      }
      let copyBuffer = dispatch.vkCmdCopyBuffer
      var transferred VkDeviceSize = 0uL
      var barrierStart VkDeviceSize = uint64.MaxValue
      var barrierEnd VkDeviceSize = 0uL
      let hasGrowthCopy = pendingGrowthSourceBuffer != VkBuffer.Null && pendingGrowthCopyBytes > 0uL
      if hasGrowthCopy {
        var growthCopy = VkBufferCopy{
          srcOffset: 0uL,
          dstOffset: 0uL,
          size: pendingGrowthCopyBytes,
        }
        copyBuffer(commandBuffer, pendingGrowthSourceBuffer, deviceBuffer, 1u, &growthCopy)
        transferred += pendingGrowthCopyBytes
        barrierStart = 0uL
        barrierEnd = pendingGrowthCopyBytes
        if slots[index].CopyCount > 0 {
          VulkanTransitions.RecordBuffer(
            commandBuffer,
            dispatch.vkCmdPipelineBarrier2,
            deviceBuffer,
            0uL,
            pendingGrowthCopyBytes,
            VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT,
            VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
            VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT,
            VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
        }
      }
      let copyCount = slots[index].CopyCount
      if copyCount > 0 {
        let minDst = slots[index].MinDstOffset
        let maxEnd = slots[index].MaxDstEnd
        if !hasGrowthCopy && lastSubmittedSerial > 0uL {
          VulkanTransitions.RecordBuffer(
            commandBuffer,
            dispatch.vkCmdPipelineBarrier2,
            deviceBuffer,
            minDst,
            maxEnd - minDst,
            destinationStages,
            VkConstants.VK_ACCESS_2_NONE,
            VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT,
            VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
        }
        fixed copyPtr *VkBufferCopy = slots[index].Copies {
          copyBuffer(commandBuffer, slots[index].Buffer, deviceBuffer, uint32(copyCount), copyPtr)
        }
        transferred += slots[index].UsedBytes
        if minDst < barrierStart { barrierStart = minDst }
        if maxEnd > barrierEnd { barrierEnd = maxEnd }
      }
      if barrierEnd > barrierStart {
        VulkanTransitions.RecordBuffer(
          commandBuffer,
          dispatch.vkCmdPipelineBarrier2,
          deviceBuffer,
          barrierStart,
          barrierEnd - barrierStart,
          VkConstants.VK_PIPELINE_STAGE_2_COPY_BIT,
          VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
          destinationStages,
          VkConstants.VK_ACCESS_2_SHADER_STORAGE_READ_BIT)
      }
      slots[index].Lifecycle.Record(commandBuffer)
      return transferred
    }

  internal func FlushBeforeSubmit(slotIndex int32, out nativeCall bool) VkResult {
    EnsureOpen()
    let index = ValidateSlot(slotIndex)
    nativeCall = false
    if !slots[index].Lifecycle.Prepared {
      throw InvalidOperationException("Vulkan resident buffer slot is not prepared")
    }
    if slots[index].UsedBytes > 0uL {
      guard let stagingAllocation = slots[index].Allocation else {
        throw InvalidOperationException("Vulkan delta staging allocation is unavailable")
      }
      let flushResult = allocator.FlushBeforeSubmit(stagingAllocation, 0uL, slots[index].UsedBytes, out nativeCall)
      if flushResult != VkConstants.VK_SUCCESS {
        return flushResult
      }
    }
    slots[index].Lifecycle.FlushPrepared = true
    return VkConstants.VK_SUCCESS
  }

  internal func ValidateSubmission(slotIndex int32, submissionSerial uint64) {
    let index = ValidateSlot(slotIndex)
    let lifecycle = slots[index].Lifecycle
    if !lifecycle.Prepared || !lifecycle.FlushPrepared || !lifecycle.Recorded {
      throw InvalidOperationException("Vulkan resident buffer submission is incomplete")
    }
    if submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
  }

  internal func MarkSubmitted(slotIndex int32, submissionSerial uint64) {
    ValidateSubmission(slotIndex, submissionSerial)
    CommitSubmission(ValidateSlot(slotIndex), submissionSerial)
  }

  internal func ReconcileSubmitted(slotIndex int32, submissionSerial uint64) {
    if submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    CommitSubmission(ValidateSlot(slotIndex), submissionSerial)
  }

  internal func Collect(completedSubmissionSerial uint64) {
    if completedSubmissionSerial > lastCompletedSerial {
      lastCompletedSerial = completedSubmissionSerial
    }
    for i in 0 ... slots.Length {
      let lastUse = slots[i].Lifecycle.LastUseSerial
      let collected = slots[i].Lifecycle.Collect(lastCompletedSerial)
      if collected {
        if slots[i].Capacity > SteadyStagingCapBytes && slots[i].UsedBytes <= InitialStagingBytes {
          slots[i].IdleBurstFrames++
          if slots[i].IdleBurstFrames >= StagingTrimIdleFrames {
            DestroyStagingSlot(i, lastUse)
            slots[i].IdleBurstFrames = 0
          }
        } else {
          slots[i].IdleBurstFrames = 0
        }
      }
    }
    var writeIndex int32 = 0
    for i in 0 ... retiredCount {
      let item = retiredBuffers[i]
      if item.RetireSerial <= lastCompletedSerial {
        RetireAndDestroyBufferHandle(item.Buffer, item.Allocation, item.Accounted, item.RetireSerial)
      } else {
        retiredBuffers[writeIndex] = item
        writeIndex++
      }
    }
    for i in writeIndex ... retiredCount {
      retiredBuffers[i] = VulkanRetiredDeviceBuffer{}
    }
    retiredCount = writeIndex
  }

  internal func Abort(slotIndex int32) {
    if slotIndex < 0 || slotIndex >= slots.Length {
      return
    }
    slots[slotIndex].UsedBytes = 0uL
    slots[slotIndex].CopyCount = 0
    slots[slotIndex].MinDstOffset = uint64.MaxValue
    slots[slotIndex].MaxDstEnd = 0uL
    slots[slotIndex].Lifecycle.Abort()
    if preparedSlot == slotIndex {
      preparedSlot = -1
    }
  }

  internal func ResetAfterDeviceLoss() {
    for i in 0 ... slots.Length {
      slots[i].Lifecycle.Reset()
      DestroyStagingSlot(i)
      slots[i].UsedBytes = 0uL
      slots[i].CopyCount = 0
      slots[i].MinDstOffset = uint64.MaxValue
      slots[i].MaxDstEnd = 0uL
      slots[i].IdleBurstFrames = 0
    }
    DestroyPendingGrowthSource()
    DestroyAllRetired()
    DestroyDeviceBuffer()
    lastSubmittedSerial = 0uL
    lastCompletedSerial = 0uL
    preparedSlot = -1
  }

  public func Dispose() {
    if disposed {
      return
    }
    disposed = true
    for i in 0 ... slots.Length {
      let lastUse = slots[i].Lifecycle.LastUseSerial
      slots[i].Lifecycle.Reset()
      DestroyStagingSlot(i, Math.Max(lastUse, lastSubmittedSerial))
    }
    DestroyPendingGrowthSource(lastSubmittedSerial)
    DestroyAllRetired(true)
    DestroyDeviceBuffer(lastSubmittedSerial)
    preparedSlot = -1
  }

  private func CommitSubmission(index int32, submissionSerial uint64) {
    if pendingGrowthSourceBuffer != VkBuffer.Null {
      RetireDeviceBuffer(pendingGrowthSourceBuffer, pendingGrowthSourceAllocation,
        pendingGrowthSourceAccounted, submissionSerial)
      pendingGrowthSourceBuffer = VkBuffer.Null
      pendingGrowthSourceAllocation = nil
      pendingGrowthSourceAccounted = false
      pendingGrowthCopyBytes = 0uL
    }
    if submissionSerial > lastSubmittedSerial {
      lastSubmittedSerial = submissionSerial
    }
    slots[index].Lifecycle.AcceptSubmission(submissionSerial)
    if preparedSlot == index {
      preparedSlot = -1
    }
  }

  private func EnsureDeviceCapacity(requiredBytes VkDeviceSize, preserveBytes VkDeviceSize) bool {
    if requiredBytes <= deviceCapacity && deviceBuffer != VkBuffer.Null && deviceAllocation != nil {
      return false
    }
    if deviceGeneration == uint64.MaxValue {
      throw OverflowException("Vulkan resident buffer generation overflow")
    }
    let next = GrowthCapacity(deviceCapacity, requiredBytes, initialDeviceBytes)
    let usage = uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT)
      | uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_DST_BIT)
      | uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT)
    let created = VulkanBufferFactory.Create(device, dispatch, allocator, objectAccounting,
      next, usage, VulkanMemoryPolicy.DeviceLocalRequired, VulkanMemoryOwnerKind.Buffer, ownerId)
    let oldBuffer = deviceBuffer
    let oldAllocation = deviceAllocation
    let oldAccounted = deviceAccounted
    let oldCapacity = deviceCapacity
    deviceBuffer = created.Buffer
    deviceAllocation = created.Allocation
    deviceAccounted = objectAccounting != nil
    deviceCapacity = next
    deviceGeneration++
    if oldBuffer != VkBuffer.Null {
      if pendingGrowthSourceBuffer != VkBuffer.Null {
        RetireAndDestroyBufferHandle(oldBuffer, oldAllocation, oldAccounted, lastSubmittedSerial)
      } else if preserveBytes > 0uL && lastSubmittedSerial > 0uL {
        pendingGrowthSourceBuffer = oldBuffer
        pendingGrowthSourceAllocation = oldAllocation
        pendingGrowthSourceAccounted = oldAccounted
        pendingGrowthCopyBytes = Math.Min(preserveBytes, oldCapacity)
      } else if lastSubmittedSerial > lastCompletedSerial {
        RetireDeviceBuffer(oldBuffer, oldAllocation, oldAccounted, lastSubmittedSerial)
      } else {
        RetireAndDestroyBufferHandle(oldBuffer, oldAllocation, oldAccounted, lastSubmittedSerial)
      }
    }
    return true
  }

  private func EnsureStagingCapacity(index int32, requiredBytes VkDeviceSize) {
    if requiredBytes <= slots[index].Capacity && slots[index].Buffer != VkBuffer.Null && slots[index].Allocation != nil {
      return
    }
    let wasEmpty = slots[index].Buffer == VkBuffer.Null
    AllocateStagingSlot(index, requiredBytes)
    if wasEmpty {
      let siblingBytes = Math.Min(initialDeviceBytes, InitialStagingBytes)
      for other in 0 ... slots.Length {
        if other != index && slots[other].Buffer == VkBuffer.Null {
          AllocateStagingSlot(other, siblingBytes)
        }
      }
    }
  }

  private func AllocateStagingSlot(index int32, requiredBytes VkDeviceSize) {
    let baseBytes = Math.Min(initialDeviceBytes, InitialStagingBytes)
    var next = if slots[index].Capacity == 0uL { Math.Max(baseBytes, 256uL) } else { slots[index].Capacity }
    while next < requiredBytes {
      if next > uint64.MaxValue / 2uL {
        next = requiredBytes
        break
      }
      next *= 2uL
    }
    let created = VulkanBufferFactory.CreateMapped(device, dispatch, allocator, objectAccounting,
      next, uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT),
      VulkanMemoryPolicy.HostVisibleCoherentCached, VulkanMemoryOwnerKind.Staging, ownerId)
    let used = slots[index].UsedBytes
    if used > 0uL && slots[index].Allocation != nil {
      Buffer.MemoryCopy(slots[index].Allocation!!.mapped, created.Allocation.mapped, int64(next), int64(used))
    }
    DestroyStagingSlot(index, slots[index].Lifecycle.LastUseSerial)
    slots[index].Buffer = created.Buffer
    slots[index].Allocation = created.Allocation
    slots[index].Accounted = objectAccounting != nil
    slots[index].Capacity = next
  }

  private func AppendCopy(index int32, srcOffset VkDeviceSize, dstOffset VkDeviceSize, byteCount VkDeviceSize) {
    let count = slots[index].CopyCount
    if count >= slots[index].Copies.Length {
      slots[index].Copies = GrowArray(slots[index].Copies, slots[index].Copies.Length, count + 1, 8)
    }
    slots[index].Copies[count] = VkBufferCopy{
      srcOffset: srcOffset,
      dstOffset: dstOffset,
      size: byteCount,
    }
    slots[index].CopyCount = count + 1
  }

  private func RetireDeviceBuffer(
    buffer VkBuffer,
    allocation VulkanMemoryAllocation?,
    accounted bool,
    retireSerial uint64) {
      if retireSerial <= lastCompletedSerial {
        RetireAndDestroyBufferHandle(buffer, allocation, accounted, retireSerial)
        return
      }
      if retiredCount >= retiredBuffers.Length {
        retiredBuffers = GrowArray(retiredBuffers, retiredBuffers.Length, retiredCount + 1, 4)
      }
      retiredBuffers[retiredCount] = VulkanRetiredDeviceBuffer{
        Buffer: buffer,
        Allocation: allocation,
        Accounted: accounted,
        RetireSerial: retireSerial,
      }
      retiredCount++
    }

  private func DestroyDeviceBuffer(retireSerial uint64 = 0uL) {
    let staleBuffer = deviceBuffer
    let staleAllocation = deviceAllocation
    let staleAccounted = deviceAccounted
    deviceBuffer = VkBuffer.Null
    deviceAllocation = nil
    deviceAccounted = false
    deviceCapacity = 0uL
    RetireAndDestroyBufferHandle(staleBuffer, staleAllocation, staleAccounted, retireSerial)
  }

  private func DestroyPendingGrowthSource(retireSerial uint64 = 0uL) {
    let staleBuffer = pendingGrowthSourceBuffer
    let staleAllocation = pendingGrowthSourceAllocation
    let staleAccounted = pendingGrowthSourceAccounted
    pendingGrowthSourceBuffer = VkBuffer.Null
    pendingGrowthSourceAllocation = nil
    pendingGrowthSourceAccounted = false
    pendingGrowthCopyBytes = 0uL
    RetireAndDestroyBufferHandle(staleBuffer, staleAllocation, staleAccounted, retireSerial)
  }

  private func DestroyStagingSlot(index int32, retireSerial uint64 = 0uL) {
    let staleBuffer = slots[index].Buffer
    let staleAllocation = slots[index].Allocation
    let staleAccounted = slots[index].Accounted
    slots[index].Buffer = VkBuffer.Null
    slots[index].Allocation = nil
    slots[index].Accounted = false
    slots[index].Capacity = 0uL
    RetireAndDestroyBufferHandle(staleBuffer, staleAllocation, staleAccounted, retireSerial)
  }

  private func DestroyAllRetired(retireOnMac bool = false) {
    for i in 0 ... retiredCount {
      let item = retiredBuffers[i]
      RetireAndDestroyBufferHandle(item.Buffer, item.Allocation, item.Accounted, if retireOnMac { item.RetireSerial } else { 0uL })
      retiredBuffers[i] = VulkanRetiredDeviceBuffer{}
    }
    retiredCount = 0
  }

  private func RetireAndDestroyBufferHandle(
    buffer VkBuffer,
    allocation VulkanMemoryAllocation?,
    accounted bool,
    retireSerial uint64) {
      if buffer != VkBuffer.Null && retireSerial > 0uL {
        VulkanSharedRuntime.EnsureMacCommandBuffersRetired(device, retireSerial)
      }
      DestroyBufferHandle(buffer, allocation, accounted)
    }

  private func DestroyBufferHandle(
    buffer VkBuffer,
    allocation VulkanMemoryAllocation?,
    accounted bool) {
      if buffer != VkBuffer.Null {
        let destroyBuffer = dispatch.vkDestroyBuffer
        try { destroyBuffer(device, buffer, nil) } catch (_ Exception) { }
        if accounted {
          if let accounting = objectAccounting {
            try { accounting.Release() } catch (_ Exception) { }
          }
        }
      }
      if let owned = allocation {
        try { allocator.Release(owned) } catch (_ Exception) { }
      }
    }

  private func GrowthCapacity(current VkDeviceSize, required VkDeviceSize, initial VkDeviceSize) VkDeviceSize {
    var next = if current == 0uL { initial } else { current }
    while next < required {
      if next > maxBufferRange / 2uL {
        return Math.Min(required, maxBufferRange)
      }
      next *= 2uL
    }
    return Math.Min(next, maxBufferRange)
  }

  private func ValidateSlot(slotIndex int32) int32 {
    if slotIndex < 0 || slotIndex >= slots.Length {
      throw ArgumentOutOfRangeException("slotIndex")
    }
    return slotIndex
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanResidentGpuBuffer")
    }
  }

  private func PointerAt(basePointer *void, offset VkDeviceSize) *void ->
    *void(nint(basePointer) + nint(offset))
}

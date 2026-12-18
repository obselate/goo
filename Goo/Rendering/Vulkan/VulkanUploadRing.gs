package Goo

import System

internal enum VulkanUploadRangeState {
  Free;
  Reserved;
  Submitted;
  Completed;
}

internal data struct VulkanUploadSegment {
  var State VulkanUploadRangeState
  var Resource ResourceId
  var Version uint64
  var Generation uint64
  var StartOffset VkDeviceSize
  var DataOffset VkDeviceSize
  var Size VkDeviceSize
  var SpanSize VkDeviceSize
  var Fence uint64
  var Sequence uint64
}

internal data struct VulkanUploadReservation {
  var Succeeded bool
  var Slot int32
  var Resource ResourceId
  var Version uint64
  var Generation uint64
  var Offset VkDeviceSize
  var Size VkDeviceSize
  var SpanSize VkDeviceSize
  var Sequence uint64
}

internal data struct VulkanUploadRingStats {
  var Capacity VkDeviceSize
  var UsedBytes VkDeviceSize
  var FreeBytes VkDeviceSize
  var ActiveRanges int32
  var SubmittedRanges int32
}

internal unsafe class VulkanUploadRing {
  private var capacity VkDeviceSize
  private var segments []VulkanUploadSegment
  private var generation uint64
  private var head VkDeviceSize
  private var tail VkDeviceSize
  private var usedBytes VkDeviceSize
  private var activeRanges int32
  private var submittedRanges int32
  private var nextSequence uint64 = 1uL
  private var disposed bool

  internal prop Generation uint64 { get -> generation }
  internal prop Stats VulkanUploadRingStats {
    get -> VulkanUploadRingStats{
      Capacity: capacity, UsedBytes: usedBytes, FreeBytes: capacity - usedBytes,
      ActiveRanges: activeRanges, SubmittedRanges: submittedRanges,
    }
  }

  internal init(byteCapacity VkDeviceSize, rangeCapacity int32, initialGeneration uint64) {
    vkRange(byteCapacity != 0uL && rangeCapacity > 0 && initialGeneration != 0uL, "byteCapacity")
    capacity = byteCapacity
    segments = [rangeCapacity]VulkanUploadSegment
    generation = initialGeneration
  }

  internal func Reserve(
    resource ResourceId, version uint64, size VkDeviceSize, alignment VkDeviceSize) VulkanUploadReservation {
    EnsureOpen()
    vkArg(resource.IsValid && version != 0uL && version == resource.Version
      && size != 0uL && size <= capacity && alignment != 0uL, "Upload reservation args invalid")
    if activeRanges == segments.Length {
      segments = GrowArray(segments, segments.Length, activeRanges + 1, segments.Length)
    }
    let failed = VulkanUploadReservation{ Succeeded: false, Slot: -1 }
    var start = 0uL
    var dataOffset = 0uL
    var span = 0uL
    if size > capacity - usedBytes || !FindOffset(size, alignment, ref start, ref dataOffset, ref span)
      || span == 0uL || span > capacity - usedBytes { return failed }
    var slotIndex = -1
    for i in 0 ... segments.Length {
      if segments[i].State == VulkanUploadRangeState.Free {
        slotIndex = i
        break
      }
    }
    if slotIndex < 0 { return failed }
    let serial = nextSequence
    nextSequence = nextSequence == uint64.MaxValue ? 1uL : nextSequence + 1uL
    segments[slotIndex] = VulkanUploadSegment{
      State: VulkanUploadRangeState.Reserved, Resource: resource, Version: version, Generation: generation,
      StartOffset: start, DataOffset: dataOffset, Size: size, SpanSize: span, Sequence: serial,
    }
    activeRanges++
    usedBytes += span
    head = (start + span) % capacity
    return VulkanUploadReservation{
      Succeeded: true, Slot: slotIndex, Resource: resource, Version: version, Generation: generation,
      Offset: dataOffset, Size: size, SpanSize: span, Sequence: serial,
    }
  }

  internal func GrowCapacity(nextCapacity VkDeviceSize) {
    EnsureOpen()
    if nextCapacity <= capacity { return }
    vkCheck(activeRanges == 0 && submittedRanges == 0 && usedBytes == 0uL, "Ring busy")
    capacity = nextCapacity
    head = 0uL
    tail = 0uL
  }

  internal func CanMarkSubmitted(r VulkanUploadReservation, fence uint64) bool {
    EnsureOpen()
    if fence == 0uL || !Matches(r) { return false }
    let s = segments[r.Slot]
    return s.State == VulkanUploadRangeState.Reserved
      || (s.State == VulkanUploadRangeState.Submitted && s.Fence == fence)
  }

  internal func IsSubmitted(r VulkanUploadReservation, fence uint64) bool {
    EnsureOpen()
    return fence != 0uL && Matches(r)
      && segments[r.Slot].State == VulkanUploadRangeState.Submitted && segments[r.Slot].Fence == fence
  }

  internal func MarkSubmitted(r VulkanUploadReservation, fence uint64) bool {
    EnsureOpen()
    if fence == 0uL || !Matches(r) { return false }
    let s = segments[r.Slot]
    if s.State == VulkanUploadRangeState.Submitted && s.Fence == fence { return true }
    if s.State != VulkanUploadRangeState.Reserved { return false }
    segments[r.Slot].State = VulkanUploadRangeState.Submitted
    segments[r.Slot].Fence = fence
    submittedRanges++
    return true
  }

  internal func Cancel(r VulkanUploadReservation) bool {
    EnsureOpen()
    if !Matches(r) || segments[r.Slot].State != VulkanUploadRangeState.Reserved { return false }
    segments[r.Slot].State = VulkanUploadRangeState.Completed
    segments[r.Slot].Fence = 0uL
    return true
  }

  internal func Collect(completedFence uint64) int32 {
    EnsureOpen()
    for i in 0 ... segments.Length {
      if segments[i].State == VulkanUploadRangeState.Submitted && segments[i].Fence <= completedFence {
        segments[i].State = VulkanUploadRangeState.Completed
        submittedRanges--
      }
    }
    var collected = 0
    while true {
      var oldest = -1
      var oldestSeq = uint64.MaxValue
      for i in 0 ... segments.Length {
        let s = segments[i]
        if s.State != VulkanUploadRangeState.Free && s.Sequence < oldestSeq {
          oldest = i
          oldestSeq = s.Sequence
        }
      }
      if oldest < 0 || segments[oldest].State != VulkanUploadRangeState.Completed { break }
      let s = segments[oldest]
      tail = (s.StartOffset + s.SpanSize) % capacity
      usedBytes -= s.SpanSize
      activeRanges--
      segments[oldest] = VulkanUploadSegment{}
      collected++
    }
    if activeRanges == 0 { ResetPointers() }
    return collected
  }

  internal func SetGeneration(nextGeneration uint64) int32 {
    EnsureOpen()
    vkRange(nextGeneration != 0uL, "nextGeneration")
    if nextGeneration == generation { return 0 }
    vkCheck(nextGeneration > generation, "Upload generation must increase")
    var invalidated = 0
    for s in segments { if s.State != VulkanUploadRangeState.Free { invalidated++ } }
    Array.Clear(segments)
    generation = nextGeneration
    ResetPointers()
    return invalidated
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    Array.Clear(segments)
    ResetPointers()
  }

  private func ResetPointers() {
    head = 0uL
    tail = 0uL
    usedBytes = 0uL
    activeRanges = 0
    submittedRanges = 0
  }

  private func Matches(r VulkanUploadReservation) bool {
    if !r.Succeeded || r.Slot < 0 || r.Slot >= segments.Length { return false }
    let s = segments[r.Slot]
    return r.Generation == generation && s.Generation == generation
      && s.Resource.Equals(r.Resource) && s.Version == r.Version
      && s.DataOffset == r.Offset && s.Size == r.Size && s.SpanSize == r.SpanSize && s.Sequence == r.Sequence
  }

  private func FindOffset(
    size VkDeviceSize, alignment VkDeviceSize,
    ref start VkDeviceSize, ref dataOffset VkDeviceSize, ref span VkDeviceSize) bool {
    if activeRanges == 0 {
      if size > capacity { return false }
      start = 0uL
      dataOffset = 0uL
      span = size
      return true
    }
    if head == tail { return false }
    let rem = head % alignment
    let pad = rem == 0uL ? 0uL : alignment - rem
    let aligned = vkSatAdd(head, pad)
    let limit = head >= tail ? capacity : tail
    if aligned <= limit && size <= limit - aligned && (head >= tail || aligned < tail) {
      start = head
      dataOffset = aligned
      span = (aligned - head) + size
      return true
    }
    if head >= tail && size <= tail && capacity - head <= uint64.MaxValue - size {
      start = head
      dataOffset = 0uL
      span = (capacity - head) + size
      return true
    }
    return false
  }

  private func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, "VulkanUploadRing")
}

internal enum VulkanUploadBatchState {
  Idle;
  Staged;
  Recorded;
  Flushed;
}

internal data struct VulkanUploadBatchItem {
  var ImageId ResourceId
  var PhysicalIndex int32
  var Reservation VulkanUploadReservation
}

internal unsafe sealed class VulkanUploadBatch {
  private let resources VulkanImageResources
  private var items []VulkanUploadBatchItem = [8]VulkanUploadBatchItem
  private var count int32
  private var demotions []int32 = [4]int32
  private var demotionCount int32
  private var state VulkanUploadBatchState = VulkanUploadBatchState.Idle
  private var commandBuffer VkCommandBuffer = VkCommandBuffer.Null
  private var lastCmd VkCommandBuffer = VkCommandBuffer.Null
  private var lastFence uint64

  internal init(nativeResources VulkanImageResources) {
    ArgumentNullException.ThrowIfNull(nativeResources, "nativeResources")
    resources = nativeResources
  }

  internal func Stage(
    id ResourceId, src *uint8, byteCount VkDeviceSize,
    expectedGeneration uint64, decoded DecodedImage? = nil) bool {
    vkCheck(state == VulkanUploadBatchState.Idle || state == VulkanUploadBatchState.Staged,
      "Upload batch already recorded")
    if !resources.TryStageChunk(id, src, byteCount, expectedGeneration, decoded, out var item) { return false }
    if count == items.Length { items = GrowArray(items, count, count + 1, 8) }
    items[count++] = item
    state = VulkanUploadBatchState.Staged
    return true
  }

  internal func Record(
    cmd VkCommandBuffer, expectedGeneration uint64,
    out recordedBytes VkDeviceSize, out recordedBarriers int32) int32 {
    ValidateTarget(cmd, expectedGeneration)
    recordedBytes = 0uL
    recordedBarriers = 0
    if state == VulkanUploadBatchState.Recorded {
      vkCheck(commandBuffer == cmd, "Upload must be aborted before recording again")
      return 0
    }
    vkCheck(state != VulkanUploadBatchState.Flushed, "Upload batch already flushed")
    var bytes = 0uL
    var barriers = 0
    try {
      barriers = resources.RecordDemotionsForBatch(cmd, ref demotions, out demotionCount)
      if count == 0 && demotionCount == 0 {
        recordedBarriers = barriers
        return 0
      }
      for i in 0 ... count {
        barriers += resources.RecordStagedUploadItem(cmd, items[i])
        bytes += items[i].Reservation.Size
      }
    } catch (_ Exception) {
      Abort()
      rethrow
    }
    commandBuffer = cmd
    state = VulkanUploadBatchState.Recorded
    recordedBytes = bytes
    recordedBarriers = barriers
    return count
  }

  internal func FlushBeforeSubmit() VkResult {
    resources.EnsureOpenForBatch()
    if state == VulkanUploadBatchState.Idle || state == VulkanUploadBatchState.Flushed {
      return VkConstants.VK_SUCCESS
    }
    vkCheck(state == VulkanUploadBatchState.Recorded, "Image upload not recorded")
    let r = resources.FlushBatchItems(items, count)
    if r == VkConstants.VK_SUCCESS { state = VulkanUploadBatchState.Flushed }
    return r
  }

  internal func ValidateSubmission(cmd VkCommandBuffer, fence uint64, expectedGeneration uint64) int32 {
    ValidateTarget(cmd, expectedGeneration)
    vkRange(fence != 0uL, "fence")
    if state == VulkanUploadBatchState.Idle {
      return lastCmd == cmd && lastFence == fence
        ? resources.ValidateSubmittedBatchForCommandBuffer(cmd, fence) : 0
    }
    vkCheck(state != VulkanUploadBatchState.Staged && commandBuffer == cmd, "Upload submission mismatch")
    return resources.ValidateBatchItemsForSubmit(items, count, cmd, fence)
  }

  internal func MarkSubmitted(cmd VkCommandBuffer, fence uint64, expectedGeneration uint64) int32 {
    let tracked = ValidateSubmission(cmd, fence, expectedGeneration)
    if state == VulkanUploadBatchState.Idle { return tracked }
    vkCheck(state == VulkanUploadBatchState.Flushed, "Image uploads must be flushed before submit")
    let committed = resources.CommitBatchSubmitted(items, count, demotions, demotionCount, cmd, fence)
    lastCmd = cmd
    lastFence = fence
    ResetState()
    return committed
  }

  internal func Abort() int32 {
    if state == VulkanUploadBatchState.Idle && count == 0 && demotionCount == 0 { return 0 }
    let aborted = resources.AbortBatchItems(items, count, demotions, demotionCount, commandBuffer)
    ResetState()
    return aborted
  }

  internal func AbandonAfterDeviceLoss() {
    lastCmd = VkCommandBuffer.Null
    lastFence = 0uL
    ResetState()
  }

  private func ValidateTarget(cmd VkCommandBuffer, expectedGeneration uint64) {
    resources.EnsureOpenForBatch()
    resources.ValidateBatchGeneration(expectedGeneration)
    vkArg(cmd != VkCommandBuffer.Null, "Command buffer is null")
  }

  private func ResetState() {
    commandBuffer = VkCommandBuffer.Null
    count = 0
    demotionCount = 0
    state = VulkanUploadBatchState.Idle
  }
}

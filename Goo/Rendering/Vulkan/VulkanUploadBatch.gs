package Goo

import System

internal enum VulkanUploadBatchState {
  Idle;
  Staged;
  Recorded;
  Flushed;
}

internal data struct VulkanUploadBatchItem {
  var ImageId ResourceId
  var PhysicalIndex int32
  var RowOffset uint32
  var RowCount uint32
  var Reservation VulkanUploadReservation
}

internal unsafe sealed class VulkanUploadBatch {
  private let resources VulkanImageResources
  private var items []VulkanUploadBatchItem = [8]VulkanUploadBatchItem
  private var count int32
  private var demotionTargets []int32 = [4]int32
  private var demotionCount int32
  private var state VulkanUploadBatchState = VulkanUploadBatchState.Idle
  private var commandBuffer VkCommandBuffer = VkCommandBuffer.Null
  private var lastCommandBuffer VkCommandBuffer = VkCommandBuffer.Null
  private var lastFence uint64

  internal prop HasPendingWork bool{ get -> state != VulkanUploadBatchState.Idle || count > 0 || demotionCount > 0 }

  internal init(nativeResources VulkanImageResources) {
    if nativeResources == nil {
      throw ArgumentNullException("nativeResources")
    }
    resources = nativeResources
  }

  internal func Stage(
    id ResourceId,
    premultipliedSourceBytes * uint8,
    byteCount VkDeviceSize,
    expectedGeneration uint64,
    decoded DecodedImage? = nil) bool {
      if state != VulkanUploadBatchState.Idle && state != VulkanUploadBatchState.Staged {
        throw InvalidOperationException("Vulkan image upload batch is already recorded")
      }
      if !resources.TryStageChunk(id, premultipliedSourceBytes, byteCount, expectedGeneration, decoded, out var item) {
        return false
      }
      if count == items.Length {
        let expanded = [items.Length * 2]VulkanUploadBatchItem
        Array.Copy(items, expanded, items.Length)
        items = expanded
      }
      items[count] = item
      count++
      state = VulkanUploadBatchState.Staged
      return true
    }

  internal func Record(
    targetCommandBuffer VkCommandBuffer,
    expectedGeneration uint64,
    out recordedBytes VkDeviceSize,
    out recordedBarriers int32) int32 {
      resources.EnsureOpenForBatch()
      resources.ValidateBatchGeneration(expectedGeneration)
      if targetCommandBuffer == VkCommandBuffer.Null {
        throw ArgumentException("Command buffer is null", "commandBuffer")
      }
      recordedBytes = 0uL
      recordedBarriers = 0
      if state == VulkanUploadBatchState.Recorded {
        if commandBuffer == targetCommandBuffer {
          return 0
        }
        throw InvalidOperationException("Vulkan image upload must be aborted before recording again")
      }
      if state == VulkanUploadBatchState.Flushed {
        throw InvalidOperationException("Vulkan image upload batch is already flushed")
      }
      var bytes VkDeviceSize = 0uL
      var barriers int32 = 0
      try {
        barriers = resources.RecordDemotionsForBatch(targetCommandBuffer, ref demotionTargets, out demotionCount)
        if count == 0 && demotionCount == 0 {
          recordedBarriers = barriers
          return 0
        }
        var index int32 = 0
        while index < count {
          let item = items[index]
          barriers += resources.RecordStagedUploadItem(targetCommandBuffer, item)
          bytes += item.Reservation.Size
          index++
        }
      } catch (error Exception) {
        Abort()
        rethrow
      }
      commandBuffer = targetCommandBuffer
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
    if state != VulkanUploadBatchState.Recorded {
      throw InvalidOperationException("Vulkan image upload is not recorded")
    }
    let result = resources.FlushBatchItems(items, count)
    if result == VkConstants.VK_SUCCESS {
      state = VulkanUploadBatchState.Flushed
    }
    return result
  }

  internal func ValidateSubmission(
    targetCommandBuffer VkCommandBuffer,
    fence uint64,
    expectedGeneration uint64) int32 {
      resources.EnsureOpenForBatch()
      resources.ValidateBatchGeneration(expectedGeneration)
      if targetCommandBuffer == VkCommandBuffer.Null {
        throw ArgumentException("Command buffer is null", "commandBuffer")
      }
      if fence == 0uL {
        throw ArgumentOutOfRangeException("fence")
      }
      if state == VulkanUploadBatchState.Idle {
        if lastCommandBuffer == targetCommandBuffer && lastFence == fence {
          return resources.ValidateSubmittedBatchForCommandBuffer(targetCommandBuffer, fence)
        }
        return 0
      }
      if state == VulkanUploadBatchState.Staged {
        throw InvalidOperationException("Vulkan image upload is not recorded")
      }
      if commandBuffer != targetCommandBuffer {
        throw InvalidOperationException("Vulkan image upload belongs to another command buffer")
      }
      return resources.ValidateBatchItemsForSubmit(items, count, targetCommandBuffer, fence)
    }

  internal func MarkSubmitted(
    targetCommandBuffer VkCommandBuffer,
    fence uint64,
    expectedGeneration uint64) int32 {
      let tracked = ValidateSubmission(targetCommandBuffer, fence, expectedGeneration)
      if state == VulkanUploadBatchState.Idle {
        return tracked
      }
      if state != VulkanUploadBatchState.Flushed {
        throw InvalidOperationException("Vulkan image uploads must be flushed before submit")
      }
      let committed = resources.CommitBatchSubmitted(
        items, count, demotionTargets, demotionCount, targetCommandBuffer, fence)
      lastCommandBuffer = targetCommandBuffer
      lastFence = fence
      commandBuffer = VkCommandBuffer.Null
      count = 0
      demotionCount = 0
      state = VulkanUploadBatchState.Idle
      return committed
    }

  internal func Abort() int32 {
    if state == VulkanUploadBatchState.Idle && count == 0 && demotionCount == 0 {
      return 0
    }
    let aborted = resources.AbortBatchItems(items, count, demotionTargets, demotionCount, commandBuffer)
    commandBuffer = VkCommandBuffer.Null
    count = 0
    demotionCount = 0
    state = VulkanUploadBatchState.Idle
    return aborted
  }

  internal func AbandonAfterDeviceLoss() {
    commandBuffer = VkCommandBuffer.Null
    lastCommandBuffer = VkCommandBuffer.Null
    lastFence = 0uL
    count = 0
    demotionCount = 0
    state = VulkanUploadBatchState.Idle
  }
}

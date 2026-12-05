package Goo

import System
import System.Numerics

internal unsafe partial class VulkanMemoryAllocator : IDisposable {
  private func RemoveActive(allocation VulkanMemoryAllocation) {
    let activeIndex = allocation.activeIndex
    if activeIndex < 0 || activeIndex >= activeCount {
      return
    }
    let lastIndex = activeCount - 1
    if activeIndex != lastIndex {
      let moved = activeAllocations[lastIndex]!!
      activeAllocations[activeIndex] = moved
      moved.activeIndex = activeIndex
    }
    activeAllocations[lastIndex] = nil
    activeCount = lastIndex
    allocation.activeIndex = -1
  }

  private func RemoveBlock(block VulkanMemoryBlock) {
    var blockIndex int32 = 0
    while blockIndex < blockCount {
      if let candidate = blocks[blockIndex] {
        if candidate == block {
          if block.mapped != nil {
            let unmapMemory = deviceDispatch.vkUnmapMemory
            unmapMemory(device, block.memory)
            block.mapped = nil
          }
          if block.memory != VkDeviceMemory.Null {
            let freeMemory = deviceDispatch.vkFreeMemory
            freeMemory(device, block.memory, nil)
            if let recorder = FrameRecorder.Current {
              ProfileBlock(recorder, block, FrameTraceKind.ResourceLifecycle, VulkanDiagnosticEventIds.ResourceEvict)
            }
            if let accounting = objectAccounting {
              accounting.Release()
            }
            block.memory = VkDeviceMemory.Null
          }
          block.allocationCount = 0u
          heapResidentBytes[int32(block.heapIndex)] -= block.size
          residentBytes -= block.size
          residentAllocations--
          let lastIndex = blockCount - 1
          if blockIndex != lastIndex {
            blocks[blockIndex] = blocks[lastIndex]
          }
          blocks[lastIndex] = nil
          blockCount = lastIndex
          return
        }
      }
      blockIndex = blockIndex + 1
    }
  }

  private func TrimEmptyPooledBlocks(block VulkanMemoryBlock) {
    var blockIndex int32 = 0
    while blockIndex < blockCount {
      if let candidate = blocks[blockIndex] {
        if candidate != block
          && !candidate.dedicated
          && candidate.memoryTypeIndex == block.memoryTypeIndex
          && candidate.resourceClass == block.resourceClass
          && candidate.allocationCount == 0u {
            RemoveBlock(candidate)
            continue
          }
      }
      blockIndex = blockIndex + 1
    }
  }

  private func EnsureLiveCapacity(size VkDeviceSize) {
    if size > uint64.MaxValue - liveBytes
      || size > uint64.MaxValue - retiredBytes{
        throw OverflowException("Vulkan memory counter overflow")
      }
  }

  private func EnsureBlockCapacity(heapIndex uint32, blockSize VkDeviceSize) {
    if operationLimitActive && blockSize > operationBytesRemaining {
      throw VulkanOperationBudgetException()
    }
    if residentAllocations >= maxAllocationCount {
      throw InvalidOperationException("Vulkan memory allocation count limit reached")
    }
    if heapIndex >= memoryProperties.memoryHeapCount {
      throw InvalidOperationException("Vulkan memory allocation references an invalid heap")
    }
    if residentBytes > uint64.MaxValue - blockSize {
      throw OverflowException("Vulkan resident memory counter overflow")
    }
    EnsureBlockMetadataCapacity()
  }

  private func EnsureUsable(allocation VulkanMemoryAllocation) {
    if allocation.state != VulkanMemoryAllocationState.Live || allocation.memory == VkDeviceMemory.Null {
      throw InvalidOperationException("Vulkan memory allocation is not live")
    }
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanMemoryAllocator")
    }
  }

  private func ResetAllocation(allocation VulkanMemoryAllocation) {
    allocation.memory = VkDeviceMemory.Null
    allocation.size = 0uL
    allocation.placementSpan = 0uL
    allocation.offset = 0uL
    allocation.memoryTypeIndex = 0u
    allocation.heapIndex = 0u
    allocation.propertyFlags = 0u
    allocation.hostVisible = false
    allocation.hostCoherent = false
    allocation.dedicated = false
    allocation.mapped = nil
    allocation.block = nil
    allocation.activeIndex = -1
    allocation.blockFresh = false
    allocation.pendingBind = false
    allocation.state = VulkanMemoryAllocationState.Empty
    allocation.ownerId = 0uL
    allocation.cache = nil
  }

  private func PointerAt(basePointer * void, offset VkDeviceSize) * void -> *void(nint(basePointer) + nint(offset))

  private func BitCount(value uint32) int32 -> BitOperations.PopCount(value)

  private func MemoryType(properties VkPhysicalDeviceMemoryProperties, index uint32) VkMemoryType {
    if index >= VkConstants.VK_MAX_MEMORY_TYPES {
      throw ArgumentOutOfRangeException("index")
    }
    var local = properties
    let types = *VkMemoryType(&local.memoryTypes_0)
    return types[index]
  }

  private func MemoryHeap(properties VkPhysicalDeviceMemoryProperties, index uint32) VkMemoryHeap {
    if index >= VkConstants.VK_MAX_MEMORY_HEAPS {
      throw ArgumentOutOfRangeException("index")
    }
    var local = properties
    let heaps = *VkMemoryHeap(&local.memoryHeaps_0)
    return heaps[index]
  }
}

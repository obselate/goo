package Goo

import System

internal enum VulkanMemoryResourceClass {
  Buffer;
  Image;
}

internal enum VulkanMemoryAllocationState {
  Empty;
  Live;
  Retired;
}

internal unsafe class VulkanMemoryBlock : IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  var memory VkDeviceMemory
  var size VkDeviceSize
  var memoryTypeIndex uint32
  var heapIndex uint32
  var propertyFlags VkMemoryPropertyFlags
  var hostVisible bool
  var hostCoherent bool
  var resourceClass VulkanMemoryResourceClass
  var dedicated bool
  var mapped * void
  var allocationCount uint32
}

internal unsafe class VulkanMemoryAllocation : IProfiledManagedResource {
  public prop ProfileIdentity FrameResourceIdentity? { get; set }
  var memory VkDeviceMemory
  var size VkDeviceSize
  var placementSpan VkDeviceSize
  var offset VkDeviceSize
  var memoryTypeIndex uint32
  var heapIndex uint32
  var propertyFlags VkMemoryPropertyFlags
  var hostVisible bool
  var hostCoherent bool
  var dedicated bool
  var mapped * void
  var block VulkanMemoryBlock?
  var activeIndex int32
  var blockFresh bool
  var pendingBind bool
  var state VulkanMemoryAllocationState
  var ownerKind VulkanMemoryOwnerKind
  var ownerId uint64
  var cache VulkanGpuCache?
  var cacheHandle int32
}

internal interface VulkanGpuCache {
  func EvictionSerial(handle int32) uint64?;
  func Evict(handle int32);
}

internal sealed class VulkanMemoryPressureException : InvalidOperationException {
  internal let HeapIndex uint32

  internal init(heapIndex uint32, bytes VkDeviceSize)
    : base("Vulkan memory heap " + heapIndex.ToString() + " cannot hold " + bytes.ToString() + " bytes") {
      HeapIndex = heapIndex
    }
}

internal data struct VulkanMemoryPlacement {
  var block VulkanMemoryBlock?
  var offset VkDeviceSize
  var span VkDeviceSize
  var newBlock bool
}

internal data struct VulkanMemoryTypeSelection {
  var memoryTypeIndex uint32
  var heapIndex uint32
  var propertyFlags VkMemoryPropertyFlags
}

internal data struct VulkanMemoryCounters {
  var allocationEvents uint64
  var liveBytes VkDeviceSize
  var liveAllocations uint64
  var retiredBytes VkDeviceSize
  var retiredAllocations uint64
  var residentBytes VkDeviceSize
  var residentAllocations uint64
  var evictionCount uint64
  var allocationRetryCount uint64
  var pressureCount uint64
}

internal data struct VulkanOwnerMemorySnapshot {
  var OwnerId uint64
  var DeviceLocalRequestedBytes VkDeviceSize
  var DeviceLocalAttributedBytes VkDeviceSize
  var HostStagingRequestedBytes VkDeviceSize
  var HostStagingAttributedBytes VkDeviceSize
  var AllocationCount uint64
}

package Goo

import System

internal enum VulkanImageSamplerMode {
  Nearest;
  Linear;
}

internal enum VulkanImageResourceState {
  Empty;
  Resident;
  UploadPending;
  Retiring;
}

internal struct VulkanImageDescriptorKey : IEquatable[VulkanImageDescriptorKey] {
  internal let LogicalId uint64
  internal let Version uint64
  internal let SamplerMode VulkanImageSamplerMode

  internal init(logicalId uint64, version uint64, samplerMode VulkanImageSamplerMode) {
    LogicalId = logicalId
    Version = version
    SamplerMode = samplerMode
  }

  public func Equals(other VulkanImageDescriptorKey) bool ->
  LogicalId == other.LogicalId && Version == other.Version && SamplerMode == other.SamplerMode

  public override func Equals(value object?) bool -> switch value {
    case other is VulkanImageDescriptorKey: Equals(other)
    case _: false
  }

  public override func GetHashCode() int32 ->
  HashCode.Combine(LogicalId, Version, int32(SamplerMode))
}

internal data struct VulkanImageDescriptorBinding {
  var SamplerId ResourceId
  var Generation uint64
  var Slot int32
  var DescriptorToken uint64
}

internal data struct VulkanImageDescriptorRetirement {
  var ImageId ResourceId
  var Slot int32
  var RetireFence uint64
}

internal data struct VulkanImageResourceEntry {
  var Id ResourceId
  var ProviderId uint64
  var SourceId uint64
  var Width uint32
  var Height uint32
  var Bytes VkDeviceSize
  var ResidentBytes VkDeviceSize
  var MipLevels uint32
  var DemotionSource int32
  var DemotionTarget int32
  var SamplerId ResourceId
  var SamplerMode VulkanImageSamplerMode
  var Cacheable bool
  var State VulkanImageResourceState
  var GpuPublished bool
  var AtlasOwned bool
  var Image VkImage
  var ImageView VkImageView
  var Allocation VulkanMemoryAllocation?
  var External GpuSurfaceFrameLease?
  var ImageLayout VkImageLayout
  var UploadedVersion uint64
  var UploadCompletedRows uint32
  var UploadRowOffset uint32
  var UploadRowCount uint32
  var Upload VulkanUploadReservation
  var UploadRecorded bool
  var UploadSubmitted bool
  var UploadCommandBuffer VkCommandBuffer
  var UploadFence uint64
  var PendingRetire bool
  var DropLogicalOnRetire bool
  var RecordingUseCount int32
  var LastUseFence uint64
  var RetireFence uint64
  var LastTouch uint64
}

internal data struct VulkanImageSourceRelease {
  var Retired bool
  var Remaining bool
  var AwaitsFence bool
}

internal data struct VulkanImageResourceStats {
  var Generation uint64
  var Capacity int32
  var LiveCount int32
  var ResidentBytes VkDeviceSize
  var DemotionCount uint64
  var LiveObjectCount uint64
  var DescriptorCapacity int32
  var BoundDescriptorCount int32
  var RetiringDescriptorCount int32
  var HighestCompletedFence uint64
  var Upload VulkanUploadRingStats
  var Registry VulkanResourceRegistryStats
}

internal data struct VulkanImageResourceLookup {
  var Found bool
  var Renderable bool
  var Id ResourceId
  var Image VkImage
  var ImageView VkImageView
  var DescriptorSet VkDescriptorSet
  var Width uint32
  var Height uint32
  var SamplerId ResourceId
  var SamplerMode VulkanImageSamplerMode
  var UploadedVersion uint64
  var External GpuSurfaceFrameLease?
}

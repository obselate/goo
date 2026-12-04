package Goo

import System
import System.Numerics

internal unsafe partial class VulkanImageResources : IDisposable {
  private func PushFreeDescriptorSlot(slot int32) {
    if freeDescriptorCount >= freeDescriptorSlots.Length {
      throw InvalidOperationException("Vulkan image descriptor free list overflow")
    }
    freeDescriptorSlots[freeDescriptorCount] = slot
    freeDescriptorCount++
  }

  private func PopFreeDescriptorSlot() int32 {
    if freeDescriptorCount <= 0 {
      throw InvalidOperationException("Vulkan image descriptor capacity reached")
    }
    freeDescriptorCount--
    let slot = freeDescriptorSlots[freeDescriptorCount]
    freeDescriptorSlots[freeDescriptorCount] = -1
    return slot
  }

  private func EnsureFreeDescriptorSlots(required int32) {
    if freeDescriptorCount < required {
      CollectRetiringDescriptors(highestCompletedFence)
    }
    if freeDescriptorCount >= required {
      return
    }
    let missing = required - freeDescriptorCount
    let maxDescriptorCapacity = MaxCapacity * 2
    if descriptorCapacity >= maxDescriptorCapacity || missing > maxDescriptorCapacity - descriptorCapacity {
      throw InvalidOperationException("Vulkan image descriptor capacity reached")
    }
    var nextCapacity = descriptorCapacity
    while nextCapacity - descriptorCapacity < missing {
      if nextCapacity > maxDescriptorCapacity / 2 {
        nextCapacity = maxDescriptorCapacity
      } else {
        nextCapacity = nextCapacity * 2
      }
    }
    let previousCapacity = descriptorCapacity
    let previousDescriptorSets = descriptorSets
    let previousFreeSlots = freeDescriptorSlots
    descriptorCapacity = nextCapacity
    descriptorSets = [nextCapacity]VkDescriptorSet
    freeDescriptorSlots = [nextCapacity]int32
    Array.Copy(previousDescriptorSets, descriptorSets, previousDescriptorSets.Length)
    Array.Copy(previousFreeSlots, freeDescriptorSlots, freeDescriptorCount)
    try {
      CreateDescriptorBlock(nextCapacity - previousCapacity, previousCapacity)
    } catch (error Exception) {
      descriptorCapacity = previousCapacity
      descriptorSets = previousDescriptorSets
      freeDescriptorSlots = previousFreeSlots
      rethrow
    }
    var slot = nextCapacity - 1
    while slot >= previousCapacity {
      PushFreeDescriptorSlot(slot)
      slot--
    }
  }

  private func DescriptorFor(
    entry VulkanImageResourceEntry,
    samplerId ResourceId,
    samplerMode VulkanImageSamplerMode) VulkanImageDescriptorBinding{
      if !entry.GpuPublished {
        return VulkanImageDescriptorBinding{}
      }
      let key = VulkanImageDescriptorKey(entry.Id.LogicalId, entry.Id.Version, samplerMode)
      if !boundDescriptors.TryGetValue(key, out var binding) {
        return VulkanImageDescriptorBinding{}
      }
      if binding.Generation != generation
        || !SameSource(binding.SamplerId, samplerId)
        || binding.DescriptorToken != uint64(entry.ImageView)
        || binding.Slot < 0 || binding.Slot >= descriptorCapacity
        || descriptorSets[binding.Slot] == VkDescriptorSet.Null {
          return VulkanImageDescriptorBinding{}
        }
      return binding
    }

  private func ReserveDescriptorPair(
    samplerId ResourceId,
    view VkImageView,
    out nearestBinding VulkanImageDescriptorBinding,
    out linearBinding VulkanImageDescriptorBinding) {
      EnsureFreeDescriptorSlots(2)
      let nearestSlot = PopFreeDescriptorSlot()
      let linearSlot = PopFreeDescriptorSlot()
      if nearestSlot < 0 || nearestSlot >= descriptorCapacity
        || linearSlot < 0 || linearSlot >= descriptorCapacity
        || descriptorSets[nearestSlot] == VkDescriptorSet.Null
        || descriptorSets[linearSlot] == VkDescriptorSet.Null {
          PushFreeDescriptorSlot(linearSlot)
          PushFreeDescriptorSlot(nearestSlot)
          throw InvalidOperationException("Vulkan image descriptor capacity reached")
        }
      let token = uint64(view)
      VulkanDescriptorFactory.WriteCombinedImageSampler(
        device,
        dispatch,
        descriptorSets[nearestSlot],
        0u,
        nearestSampler,
        view,
        VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
      VulkanDescriptorFactory.WriteCombinedImageSampler(
        device,
        dispatch,
        descriptorSets[linearSlot],
        0u,
        linearSampler,
        view,
        VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
      nearestBinding = VulkanImageDescriptorBinding{
        SamplerId: samplerId,
        Generation: generation,
        Slot: nearestSlot,
        DescriptorToken: token,
      }
      linearBinding = VulkanImageDescriptorBinding{
        SamplerId: samplerId,
        Generation: generation,
        Slot: linearSlot,
        DescriptorToken: token,
      }
    }

  private func BindImageDescriptors(
    id ResourceId,
    samplerId ResourceId,
    view VkImageView) {
      boundDescriptors.EnsureCapacity(boundDescriptors.Count + 2)
      ReserveDescriptorPair(samplerId, view, out var nearestBinding, out var linearBinding)
      boundDescriptors[VulkanImageDescriptorKey(id.LogicalId, id.Version, VulkanImageSamplerMode.Nearest)] = nearestBinding
      boundDescriptors[VulkanImageDescriptorKey(id.LogicalId, id.Version, VulkanImageSamplerMode.Linear)] = linearBinding
    }

  private func RetireDescriptors(
    entry VulkanImageResourceEntry,
    fence uint64,
    immediateFree bool = false) {
      let nearestKey = VulkanImageDescriptorKey(entry.Id.LogicalId, entry.Id.Version, VulkanImageSamplerMode.Nearest)
      let linearKey = VulkanImageDescriptorKey(entry.Id.LogicalId, entry.Id.Version, VulkanImageSamplerMode.Linear)
      if immediateFree {
        if boundDescriptors.TryGetValue(nearestKey, out var nearest) {
          boundDescriptors.Remove(nearestKey)
          PushFreeDescriptorSlot(nearest.Slot)
        }
        if boundDescriptors.TryGetValue(linearKey, out var linear) {
          boundDescriptors.Remove(linearKey)
          PushFreeDescriptorSlot(linear.Slot)
        }
        var index = retiringDescriptors.Count - 1
        while index >= 0 {
          let retired = retiringDescriptors[index]
          if SameSource(retired.ImageId, entry.Id) {
            PushFreeDescriptorSlot(retired.Slot)
            let last = retiringDescriptors.Count - 1
            if index != last { retiringDescriptors[index] = retiringDescriptors[last] }
            retiringDescriptors.RemoveAt(last)
          }
          index--
        }
        if let allocation = entry.Allocation { allocator.Retire(allocation) }
        return
      }
      RetireDescriptorMode(nearestKey, entry, fence)
      RetireDescriptorMode(linearKey, entry, fence)
      if let allocation = entry.Allocation { allocator.Retire(allocation) }
    }

  private func RetireDescriptorMode(
    key VulkanImageDescriptorKey,
    entry VulkanImageResourceEntry,
    fence uint64) {
      if boundDescriptors.TryGetValue(key, out var binding) {
        if binding.Generation != generation
          || !SameSource(binding.SamplerId, entry.SamplerId)
          || binding.DescriptorToken != uint64(entry.ImageView)
          || binding.Slot < 0 || binding.Slot >= descriptorCapacity
          || descriptorSets[binding.Slot] == VkDescriptorSet.Null {
            throw InvalidOperationException("Vulkan image descriptor is stale")
          }
        boundDescriptors.Remove(key)
        retiringDescriptors.Add(VulkanImageDescriptorRetirement{
          ImageId: entry.Id,
          Slot: binding.Slot,
          RetireFence: fence,
        })
        return
      }
      var updated = false
      for index in 0 ... retiringDescriptors.Count {
        var retired = retiringDescriptors[index]
        if SameSource(retired.ImageId, entry.Id) {
          if fence > retired.RetireFence {
            retired.RetireFence = fence
            retiringDescriptors[index] = retired
          }
          updated = true
        }
      }
      if !updated {
        throw InvalidOperationException("Vulkan image descriptor is stale")
      }
    }

  private func CollectRetiringDescriptors(completedFence uint64) {
    var index = retiringDescriptors.Count - 1
    while index >= 0 {
      let retired = retiringDescriptors[index]
      if retired.RetireFence <= completedFence {
        PushFreeDescriptorSlot(retired.Slot)
        let last = retiringDescriptors.Count - 1
        if index != last { retiringDescriptors[index] = retiringDescriptors[last] }
        retiringDescriptors.RemoveAt(last)
      }
      index--
    }
  }

  private func CurrentBoundDescriptorCount() int32 -> boundDescriptors.Count

  private func CurrentRetiringDescriptorCount() int32 -> retiringDescriptors.Count

  private func SameSource(left ResourceId, right ResourceId) bool -> left.Kind == right.Kind
    && left.LogicalId == right.LogicalId
    && left.Version == right.Version

  private func SameSource(entry VulkanImageResourceEntry, source VulkanResourceSource) bool -> entry.ProviderId == source.ProviderId
    && entry.SourceId == source.SourceId
    && entry.Id.Version == source.Version
    && entry.Bytes == source.Bytes

  private func RetireFence(entry VulkanImageResourceEntry, fence uint64) uint64 {
    var safeFence = fence
    if entry.LastUseFence > safeFence {
      safeFence = entry.LastUseFence
    }
    if entry.UploadSubmitted && entry.UploadFence > safeFence {
      safeFence = entry.UploadFence
    }
    if entry.RetireFence > safeFence {
      safeFence = entry.RetireFence
    }
    return safeFence
  }

  private func TouchValue() uint64 {
    let value = nextTouch
    if nextTouch == uint64.MaxValue {
      nextTouch = 1uL
    } else {
      nextTouch++
    }
    return value
  }

  private func CurrentLiveObjectHandleCount() uint64 {
    var count uint64 = uint64(liveCount) * 2uL
    if stagingBuffer != VkBuffer.Null {
      count++
    }
    if descriptorPools.Count > 0 {
      count += uint64(descriptorPools.Count) + uint64(trackedDescriptorSetCount)
    }
    if descriptorSetLayout != VkDescriptorSetLayout.Null {
      count++
    }
    if nearestSampler != VkSampler.Null {
      count++
    }
    if linearSampler != VkSampler.Null {
      count++
    }
    return count
  }

  private func IndexExactSlot(id ResourceId, index int32) {
    if id.IsValid { exactIndex[id.LogicalId] = index }
  }

  private func RemoveExactSlot(id ResourceId, index int32) {
    if id.IsValid && exactIndex.TryGetValue(id.LogicalId, out var current) && current == index {
      exactIndex.Remove(id.LogicalId)
    }
  }

  private func FindExactIndex(id ResourceId) int32 {
    if !id.IsValid { return -1 }
    if exactIndex.TryGetValue(id.LogicalId, out var slot) && slot >= 0 && slot < entryLimit {
      let existing = entries[slot]
      if existing.State != VulkanImageResourceState.Empty
        && existing.Id.Kind == id.Kind && existing.Id.LogicalId == id.LogicalId
        && existing.Id.Version == id.Version {
        return slot
      }
    }
    var index int32 = 0
    while index < entryLimit {
      let entry = entries[index]
      if entry.State != VulkanImageResourceState.Empty
        && entry.Id.Kind == id.Kind && entry.Id.LogicalId == id.LogicalId
        && entry.Id.Version == id.Version {
        return index
      }
      index++
    }
    return -1
  }

  private func ImageBytes(width uint32, height uint32) VkDeviceSize {
    if width == 0u || height == 0u {
      throw ArgumentOutOfRangeException("width")
    }
    let widthBytes = uint64(width) * 4uL
    if uint64(height) > uint64.MaxValue / widthBytes {
      throw OverflowException("Vulkan image byte size overflow")
    }
    let bytes = widthBytes * uint64(height)
    if bytes > MaxStagingBytes {
      throw ArgumentOutOfRangeException("height")
    }
    return VkDeviceSize(bytes)
  }

  private func MipLevelCount(width uint32, height uint32) uint32 ->
    uint32(BitOperations.Log2(Math.Max(width, height))) + 1u

  private func ResidentImageBytes(width uint32, height uint32, mipLevels uint32) VkDeviceSize {
    var bytes VkDeviceSize = 0uL
    var level int32 = 0
    while level < int32(mipLevels) {
      bytes += VkDeviceSize(Math.Max(width >> level, 1u)) * VkDeviceSize(Math.Max(height >> level, 1u)) * 4uL
      level++
    }
    return bytes
  }

  private func ValidateImageId(id ResourceId) {
    if !id.IsValid || id.Kind != SceneResourceKind.Image {
      throw ArgumentException("ResourceId is not an image", "id")
    }
  }

  private func ValidateSamplerId(id ResourceId) {
    if !id.IsValid || id.Kind != SceneResourceKind.Sampler {
      throw ArgumentException("ResourceId is not a sampler", "samplerId")
    }
  }

  private func ValidateGeneration(expectedGeneration uint64) {
    if expectedGeneration == 0uL || expectedGeneration != generation {
      throw InvalidOperationException("Vulkan image generation is stale")
    }
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanImageResources")
    }
  }
}

package Goo

import System

internal func vkCheck(ok bool, msg string) { if !ok { throw InvalidOperationException(msg) } }
internal func vkArg(ok bool, msg string) { if !ok { throw ArgumentException(msg) } }
internal func vkRange(ok bool, name string) { if !ok { throw ArgumentOutOfRangeException(name) } }
internal func vkSatAdd(a uint64, b uint64) uint64 -> b > uint64.MaxValue - a ? uint64.MaxValue : a + b
internal func vkTry(ignore bool, fn Action) { if ignore { try { fn() } catch (_ Exception) { } } else { fn() } }
internal func vkIgnore(fn Action) { try { fn() } catch (_ Exception) { } }

internal unsafe func vkWaitSem(
  device VkDevice, dispatch VkDeviceDispatch, sem VkSemaphore, val uint64, timeout uint64) VkResult {
  var s = sem
  var v = val
  var info = VkSemaphoreWaitInfo{
    sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
    semaphoreCount: 1u, pSemaphores: &s, pValues: &v,
  }
  return dispatch.vkWaitSemaphores(device, &info, timeout)
}

internal data struct VulkanBufferCreation(Buffer VkBuffer, Allocation VulkanMemoryAllocation) { }

internal unsafe class VulkanBufferFactory {
  shared {
    internal func Destroy(
      device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
      accounting VulkanObjectAccounting?, ref buffer VkBuffer,
      ref allocation VulkanMemoryAllocation?, accounted bool = true) {
      if buffer != VkBuffer.Null {
        let stale = buffer
        buffer = VkBuffer.Null
        vkIgnore(() -> dispatch.vkDestroyBuffer(device, stale, nil))
        if accounted { vkIgnore(() -> accounting?.Release()) }
      }
      if let alloc = allocation {
        allocation = nil
        vkIgnore(() -> allocator.Release(alloc))
      }
    }

    internal func Create(
      device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
      objectAccounting VulkanObjectAccounting?, size VkDeviceSize, usage VkBufferUsageFlags,
      memoryPolicy VulkanMemoryPolicy, ownerKind VulkanMemoryOwnerKind = VulkanMemoryOwnerKind.Buffer,
      ownerId uint64 = 0uL) VulkanBufferCreation {
      vkRange(size != 0uL && usage != 0u, "size")
      var buffer = VkBuffer.Null
      var info = VkBufferCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_BUFFER_CREATE_INFO,
        size: size, usage: usage, sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE,
      }
      var allocation VulkanMemoryAllocation? = nil
      var accounted = false
      try {
        vkCheck(dispatch.vkCreateBuffer(device, &info, nil, &buffer) == VkConstants.VK_SUCCESS
          && buffer != VkBuffer.Null, "vkCreateBuffer failed")
        if let accounting = objectAccounting {
          accounting.Allocate()
          accounted = true
        }
        let created = allocator.AllocateBuffer(buffer, memoryPolicy, ownerId)
        allocation = created
        let isStaging = (usage & uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT)) != 0u
          && (usage & uint32(VkConstants.VK_BUFFER_USAGE_STORAGE_BUFFER_BIT)) == 0u
        created.ownerKind = isStaging ? VulkanMemoryOwnerKind.Staging : ownerKind
        if let rec = FrameRecorder.Current {
          allocator.ProfileAllocation(rec, created, FrameTraceKind.ResourceLifecycle,
            VulkanDiagnosticEventIds.ResourceCreate, payloadBytes: size)
        }
        return VulkanBufferCreation(buffer, created)
      } catch (_ Exception) {
        Destroy(device, dispatch, allocator, objectAccounting, ref buffer, ref allocation, accounted)
        rethrow
      }
    }

    internal func CreateMapped(
      device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
      objectAccounting VulkanObjectAccounting?, size VkDeviceSize, usage VkBufferUsageFlags,
      memoryPolicy VulkanMemoryPolicy, ownerKind VulkanMemoryOwnerKind = VulkanMemoryOwnerKind.Buffer,
      ownerId uint64 = 0uL) VulkanBufferCreation {
      let c = Create(
        device, dispatch, allocator, objectAccounting, size, usage, memoryPolicy, ownerKind, ownerId)
      try {
        vkCheck(allocator.Map(c.Allocation) == VkConstants.VK_SUCCESS, "vkMapMemory failed")
        return c
      } catch (_ Exception) {
        var buf = c.Buffer
        var alloc VulkanMemoryAllocation? = c.Allocation
        Destroy(device, dispatch, allocator, objectAccounting, ref buf, ref alloc)
        rethrow
      }
    }
  }
}

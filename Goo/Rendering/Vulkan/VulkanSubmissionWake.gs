package Goo

import System.Threading

// Wakes a window's host once a graphics submission completes, so a frame waiting for its
// frame slot starts as soon as the GPU releases the slot rather than on a later poll.
internal unsafe sealed class VulkanSubmissionWake {
  private let host VulkanSurfaceHost
  private var device VkDevice
  private var serial uint64
  private var running int32

  internal init(nativeHost VulkanSurfaceHost) {
    host = nativeHost
  }

  // Claims this wake for one wait; false while an earlier wait still runs, which wakes the host when it ends.
  internal func TryBegin(nativeDevice VkDevice, value uint64) bool {
    if Interlocked.CompareExchange(ref running, 1, 0) != 0 {
      return false
    }
    device = nativeDevice
    serial = value
    return true
  }

  internal func Wait(dispatch VkDeviceDispatch, timeline VkSemaphore, timeoutNs uint64) VkResult {
    var semaphore = timeline
    var value = serial
    var info = VkSemaphoreWaitInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
      semaphoreCount: 1u,
      pSemaphores: &semaphore,
      pValues: &value,
    }
    let wait = dispatch.vkWaitSemaphores
    return wait(device, &info, timeoutNs)
  }

  internal func Finish() {
    Interlocked.Exchange(ref running, 0)
    host.Wake()
  }
}

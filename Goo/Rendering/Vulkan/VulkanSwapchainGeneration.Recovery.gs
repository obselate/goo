package Goo

import System

internal unsafe partial class VulkanSwapchainGeneration {
  internal func DisposeAfterDeviceLoss() string? {
    if disposed {
      return if swapchain == VkSwapchainKHR.Null { nil } else { "Vulkan swapchain destruction was incomplete" }
    }
    if let recorder = FrameRecorder.Current { Profile(recorder, VulkanDiagnosticEventIds.SwapchainDestroy) }
    disposed = true
    let staleImageSet = imageSet
    imageSet = nil
    if let storage = staleImageSet {
      try { storage.DisposeAfterDeviceLoss() } catch (cleanup Exception) { }
    }
    var failure string?
    if let composition = Composition {
      try { failure = composition.DisposeAfterDeviceLoss() } catch (cleanup Exception) { failure = cleanup.Message }
    }
    persistentTarget?.DisposeAfterDeviceLoss()
    persistentTarget = nil
    if swapchain != VkSwapchainKHR.Null {
      let staleSwapchain = swapchain
      let destroySwapchain = dispatch.vkDestroySwapchainKHR
      try {
        destroySwapchain(device, staleSwapchain, nil)
        swapchain = VkSwapchainKHR.Null
      } catch (cleanup Exception) { return cleanup.Message }
      if let accounting = objectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    return failure
  }
}

package Goo

import System

internal unsafe sealed class VulkanOffscreenLayerTarget : IDisposable {
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
  private let ownerId uint64
  private let targetFormat VkFormat
  private let extent VkExtent2D
  internal var ContentExtent VkExtent2D
  private let descriptorSet VkDescriptorSet
  private let sampler VkSampler
  private var image VkImage
  private var imageView VkImageView
  private var allocation VulkanMemoryAllocation? = nil
  private var bytes VkDeviceSize
  private var imageLayout VkImageLayout
  private var leaseInitialLayout VkImageLayout
  private var leaseActive bool
  private var lastUseSerial uint64
  private var imageAccounted bool
  private var imageViewAccounted bool
  private var disposed bool

  internal prop Image VkImage { get -> image }
  internal prop ImageView VkImageView { get -> imageView }
  internal prop DescriptorSet VkDescriptorSet { get -> descriptorSet }
  internal prop Extent VkExtent2D { get -> extent }
  internal prop Bytes VkDeviceSize { get -> bytes }
  internal prop LastUseSerial uint64 { get -> lastUseSerial }
  internal prop Allocation VulkanMemoryAllocation? { get -> allocation }
  internal prop ImageLayout VkImageLayout { get -> imageLayout }
  internal var RetainedBackdrop LayerRecord
  internal var RetainedBackdropSource bool

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator,
    targetExtent VkExtent2D,
    colorFormat VkFormat,
    nativeDescriptorSet VkDescriptorSet,
    nativeSampler VkSampler,
    nativeObjectAccounting VulkanObjectAccounting?,
    memoryOwnerId uint64 = 0uL) {
      if nativeDevice == VkDevice.Null { throw ArgumentException("Vulkan layer target device is invalid") }
      if targetExtent.width == 0u || targetExtent.height == 0u { throw ArgumentOutOfRangeException("targetExtent") }
      if colorFormat != VkConstants.VK_FORMAT_R8G8B8A8_UNORM && colorFormat != VkConstants.VK_FORMAT_B8G8R8A8_UNORM {
        throw ArgumentException("Vulkan layer target requires a UNORM RGBA format", "colorFormat")
      }
      if nativeDescriptorSet == VkDescriptorSet.Null || nativeSampler == VkSampler.Null {
        throw ArgumentException("Vulkan layer target descriptor is invalid")
      }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      objectAccounting = nativeObjectAccounting
      ownerId = memoryOwnerId
      targetFormat = colorFormat
      extent = targetExtent
      ContentExtent = targetExtent
      descriptorSet = nativeDescriptorSet
      sampler = nativeSampler
      imageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      leaseInitialLayout = imageLayout
      Create()
    }

  internal func BeginLease() {
    EnsureOpen()
    if leaseActive { return }
    leaseInitialLayout = imageLayout
    leaseActive = true
  }

  internal func RestoreLeaseLayout() {
    if leaseActive {
      imageLayout = leaseInitialLayout
      leaseActive = false
    }
  }

  internal func CompleteLease(submissionSerial uint64) {
    EnsureOpen()
    if submissionSerial == 0uL { throw ArgumentOutOfRangeException("submissionSerial") }
    lastUseSerial = submissionSerial
    leaseActive = false
  }

  internal func TryBuildBarrier(
    targetLayout VkImageLayout,
    out barrier VkImageMemoryBarrier2,
    discardContents bool = false) bool {
      EnsureOpen()
      barrier = VkImageMemoryBarrier2{}
      if imageLayout == targetLayout { return false }
      var srcStage VkPipelineStageFlags2
      var srcAccess VkAccessFlags2
      var dstStage VkPipelineStageFlags2
      var dstAccess VkAccessFlags2
      if targetLayout == VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL {
        if imageLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT
          srcAccess = VkConstants.VK_ACCESS_2_NONE
        } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
          srcAccess = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
        } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
          srcAccess = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
        } else {
          throw InvalidOperationException("Vulkan layer target layout is invalid")
        }
        dstStage = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
        dstAccess = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT | VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
      } else if targetLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
        if imageLayout == VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
          srcAccess = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
        } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
          srcAccess = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
        } else {
          throw InvalidOperationException("Vulkan layer target cannot become a transfer source")
        }
        dstStage = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
        dstAccess = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
      } else if targetLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL {
        if imageLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT
          srcAccess = VkConstants.VK_ACCESS_2_NONE
        } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
          srcAccess = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
        } else {
          throw InvalidOperationException("Vulkan layer target cannot become a transfer destination")
        }
        dstStage = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
        dstAccess = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
      } else if targetLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
        if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
          srcAccess = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
        } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
          srcAccess = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
        } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL {
          srcStage = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
          srcAccess = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
        } else {
          throw InvalidOperationException("Vulkan layer target is not a color attachment")
        }
        dstStage = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
        dstAccess = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
      } else {
        throw InvalidOperationException("Vulkan layer target layout is invalid")
      }
      barrier = VkImageMemoryBarrier2{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
        srcStageMask: srcStage,
        srcAccessMask: srcAccess,
        dstStageMask: dstStage,
        dstAccessMask: dstAccess,
        oldLayout: discardContents ? VkConstants.VK_IMAGE_LAYOUT_UNDEFINED : imageLayout,
        newLayout: targetLayout,
        srcQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
        dstQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
        image: image,
        subresourceRange: VulkanTransitions.ColorSubresourceRange(),
      }
      imageLayout = targetLayout
      return true
    }

  private func Transition(commandBuffer VkCommandBuffer, targetLayout VkImageLayout, discardContents bool = false) {
    if commandBuffer == VkCommandBuffer.Null { throw ArgumentException("commandBuffer") }
    if !TryBuildBarrier(targetLayout, out var barrier, discardContents) { return }
    var dependency = VkDependencyInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
      imageMemoryBarrierCount: 1u,
      pImageMemoryBarriers: &barrier,
    }
    let pipelineBarrier = dispatch.vkCmdPipelineBarrier2
    pipelineBarrier(commandBuffer, &dependency)
  }

  internal func TransitionToColorAttachment(commandBuffer VkCommandBuffer, discardContents bool = false) ->
    Transition(commandBuffer, VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, discardContents)

  internal func TransitionToTransferSource(commandBuffer VkCommandBuffer) ->
    Transition(commandBuffer, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL)

  internal func TransitionToTransferDestination(commandBuffer VkCommandBuffer) ->
    Transition(commandBuffer, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL)

  internal func TransitionToShaderRead(commandBuffer VkCommandBuffer) ->
    Transition(commandBuffer, VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)

  internal func AbandonAfterDeviceLoss() -> DisposeCore(ignoreErrors: true)

  public func Dispose() -> DisposeCore(ignoreErrors: false)

  private func DisposeCore(ignoreErrors bool) {
    if disposed { return }
    if imageView != VkImageView.Null {
      let stale = imageView
      imageView = VkImageView.Null
      let destroy = dispatch.vkDestroyImageView
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
      if imageViewAccounted {
        if let accounting = objectAccounting {
          if ignoreErrors { try { accounting.Release() } catch (_ Exception) { } } else { accounting.Release() }
        }
        imageViewAccounted = false
      }
    }
    if image != VkImage.Null {
      let stale = image
      image = VkImage.Null
      let destroy = dispatch.vkDestroyImage
      if ignoreErrors { try { destroy(device, stale, nil) } catch (_ Exception) { } } else { destroy(device, stale, nil) }
      if imageAccounted {
        if let accounting = objectAccounting {
          if ignoreErrors { try { accounting.Release() } catch (_ Exception) { } } else { accounting.Release() }
        }
        imageAccounted = false
      }
    }
    if let alloc = allocation {
      allocation = nil
      if ignoreErrors { try { allocator.Release(alloc) } catch (_ Exception) { } } else { allocator.Release(alloc) }
    }
    bytes = 0uL
    leaseActive = false
    disposed = true
  }

  private func Create() {
    using let profile = FrameProfileScope(FrameProfileStage.LayerCreate)
    try {
      let creation = VulkanImageFactory.Create2D(
        device, dispatch, allocator, objectAccounting, extent, targetFormat,
        uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
          | uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
          | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)
          | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT),
        uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequiredPreferred, ownerId: ownerId)
      image = creation.Image
      imageView = creation.ImageView
      allocation = creation.Allocation
      bytes = creation.Allocation.size
      imageAccounted = objectAccounting != nil
      imageViewAccounted = objectAccounting != nil
      VulkanDescriptorFactory.WriteCombinedImageSampler(
        device, dispatch, descriptorSet, 0u, sampler, imageView,
        VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
    } catch (_ Exception) {
      Dispose()
      rethrow
    }
  }

  private func EnsureOpen() {
    if disposed { throw ObjectDisposedException("VulkanOffscreenLayerTarget") }
  }

  deinit { Dispose() }
}

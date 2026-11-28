package Goo

import System

internal unsafe sealed class VulkanBackdropMipPyramid : IDisposable {
  internal const MaxMipLevels uint32 = 5u
  internal const PyramidFormat VkFormat = VkConstants.VK_FORMAT_R8G8B8A8_UNORM

  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let sampledLayout VkDescriptorSetLayout
  private let mipSampledLayout VkDescriptorSetLayout
  private let mipStorageLayout VkDescriptorSetLayout
  private let sampler VkSampler
  private let extent VkExtent2D
  private let mipLevels uint32
  private let objectAccounting VulkanObjectAccounting?

  private var image VkImage
  private var fullImageView VkImageView
  private var mipViews []VkImageView
  private var mipLayouts []VkImageLayout
  private var allocation VulkanMemoryAllocation?
  private var descriptorPool VkDescriptorPool
  private var fragmentDescriptorSet VkDescriptorSet
  private var computeSourceSets []VkDescriptorSet
  private var computeDestSets []VkDescriptorSet
  private var bytes VkDeviceSize
  private var lastUseSerial uint64
  private var leaseActive bool
  private var activeMipLevels uint32 = 1u
  private var contentExtent VkExtent2D
  private var grabOriginX float32
  private var grabOriginY float32
  private var grabLogicalWidth uint32
  private var grabLogicalHeight uint32
  private var retainedBlurs []BackdropBlurRecord
  private var retainedBlurCount int32
  private var imageAccounted bool
  private var fullViewAccounted bool
  private var mipViewAccountedCount int32
  private var poolAccounted bool
  private var descriptorSetsAccounted int32
  private var disposed bool

  internal prop Extent VkExtent2D { get -> extent }
  internal prop MipLevels uint32 { get -> mipLevels }
  internal prop Image VkImage { get -> image }
  internal prop FragmentDescriptorSet VkDescriptorSet { get -> fragmentDescriptorSet }
  internal prop Bytes VkDeviceSize { get -> bytes }
  internal prop LastUseSerial uint64 { get -> lastUseSerial }
  internal prop Allocation VulkanMemoryAllocation? { get -> allocation }
  internal prop ActiveMipLevels uint32 {
    get -> activeMipLevels
    set -> activeMipLevels = value
  }
  internal prop ContentExtent VkExtent2D {
    get -> contentExtent
    set -> contentExtent = value
  }
  internal prop GrabOriginX float32 {
    get -> grabOriginX
    set -> grabOriginX = value
  }
  internal prop GrabOriginY float32 {
    get -> grabOriginY
    set -> grabOriginY = value
  }
  internal prop GrabLogicalWidth uint32 {
    get -> grabLogicalWidth
    set -> grabLogicalWidth = value
  }
  internal prop GrabLogicalHeight uint32 {
    get -> grabLogicalHeight
    set -> grabLogicalHeight = value
  }
  internal prop RetainedBlurCount int32 { get -> retainedBlurCount }

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator,
    nativeSampledLayout VkDescriptorSetLayout,
    nativeMipSampledLayout VkDescriptorSetLayout,
    nativeMipStorageLayout VkDescriptorSetLayout,
    nativeSampler VkSampler,
    backingExtent VkExtent2D,
    nativeObjectAccounting VulkanObjectAccounting?) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan mip pyramid device is null")
      }
      if nativeAllocator == nil {
        throw ArgumentNullException("nativeAllocator")
      }
      if nativeSampledLayout == VkDescriptorSetLayout.Null
        || nativeMipSampledLayout == VkDescriptorSetLayout.Null
        || nativeMipStorageLayout == VkDescriptorSetLayout.Null
        || nativeSampler == VkSampler.Null {
          throw ArgumentException("Vulkan mip pyramid descriptor layout or sampler is null")
        }
      if backingExtent.width == 0u || backingExtent.height == 0u {
        throw ArgumentOutOfRangeException("backingExtent")
      }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      sampledLayout = nativeSampledLayout
      mipSampledLayout = nativeMipSampledLayout
      mipStorageLayout = nativeMipStorageLayout
      sampler = nativeSampler
      extent = backingExtent
      objectAccounting = nativeObjectAccounting
      var levels uint32 = 1u
      var w = backingExtent.width
      var h = backingExtent.height
      while levels < MaxMipLevels && (w > 1u || h > 1u) {
        w = Math.Max(1u, w >> 1)
        h = Math.Max(1u, h >> 1)
        levels++
      }
      mipLevels = levels
      mipViews = [int32(levels)]VkImageView
      mipLayouts = [int32(levels)]VkImageLayout
      let computeCount = int32(levels > 1u ? levels - 1u : 0u)
      computeSourceSets = [computeCount]VkDescriptorSet
      computeDestSets = [computeCount]VkDescriptorSet
      retainedBlurs = [4]BackdropBlurRecord
      Create()
    }

  internal func ClearRetainedBlurs() {
    retainedBlurCount = 0
  }

  internal func RecordRetainedBlur(blur BackdropBlurRecord) {
    if retainedBlurCount >= retainedBlurs.Length {
      retainedBlurs = GrowArray(retainedBlurs, retainedBlurs.Length, retainedBlurCount + 1, 4)
    }
    retainedBlurs[retainedBlurCount] = blur
    retainedBlurCount++
  }

  internal func MatchesRetainedBlur(blur BackdropBlurRecord) bool {
    for index in 0 ... retainedBlurCount {
      let cached = retainedBlurs[index]
      if cached.BackdropVersion == blur.BackdropVersion
        && cached.BackdropVersion != 0uL
        && cached.OffscreenTargetId.LogicalId == blur.OffscreenTargetId.LogicalId
        && cached.OriginX == blur.OriginX
        && cached.OriginY == blur.OriginY
        && cached.ExtentWidth == blur.ExtentWidth
        && cached.ExtentHeight == blur.ExtentHeight {
          return true
        }
    }
    return false
  }

  internal func BeginLease() {
    EnsureOpen()
    if leaseActive {
      throw InvalidOperationException("Vulkan mip pyramid lease is already active")
    }
    leaseActive = true
  }

  internal func CompleteLease(submissionSerial uint64) {
    EnsureOpen()
    if !leaseActive {
      throw InvalidOperationException("Vulkan mip pyramid lease is not active")
    }
    if submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    lastUseSerial = submissionSerial
    leaseActive = false
  }

  internal func RestoreLeaseLayout() {
    leaseActive = false
    retainedBlurCount = 0
  }

  internal func MipExtent(level uint32) VkExtent2D -> VkExtent2D{
    width: Math.Max(1u, extent.width >> int32(level)),
    height: Math.Max(1u, extent.height >> int32(level)),
  }

  internal func ComputeSourceSet(sourceMip int32) VkDescriptorSet -> computeSourceSets[sourceMip]
  internal func ComputeDestSet(destMipMinusOne int32) VkDescriptorSet -> computeDestSets[destMipMinusOne]

  internal func TransitionMip(
    commandBuffer VkCommandBuffer,
    mipLevel uint32,
    newLayout VkImageLayout,
    dstStage VkPipelineStageFlags2,
    dstAccess VkAccessFlags2) {
      let oldLayout = mipLayouts[int32(mipLevel)]
      if oldLayout == newLayout && newLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
        return
      }
      var srcStage = VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT
      var srcAccess = VkConstants.VK_ACCESS_2_NONE
      if oldLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL {
        srcStage = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
        srcAccess = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
      } else if oldLayout == VkConstants.VK_IMAGE_LAYOUT_GENERAL {
        srcStage = VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT
        srcAccess = VkConstants.VK_ACCESS_2_SHADER_STORAGE_WRITE_BIT
      } else if oldLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
        srcStage = VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT
          | VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
        srcAccess = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
      }
      let mipRange = VkImageSubresourceRange{
        aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        baseMipLevel: mipLevel,
        levelCount: 1u,
        baseArrayLayer: 0u,
        layerCount: 1u,
      }
      VulkanTransitions.RecordImage(
        commandBuffer,
        dispatch.vkCmdPipelineBarrier2,
        image,
        mipRange,
        oldLayout,
        newLayout,
        srcStage,
        srcAccess,
        dstStage,
        dstAccess)
      mipLayouts[int32(mipLevel)] = newLayout
    }

  internal func MarkAllReadable() {
    for i in 0 ... int32(mipLevels) {
      mipLayouts[i] = VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
    }
  }

  internal func AbandonAfterDeviceLoss() {
    if disposed { return }
    for i in 0 ... mipViews.Length {
      let view = mipViews[i]
      mipViews[i] = VkImageView.Null
      if view != VkImageView.Null {
        try { dispatch.vkDestroyImageView(device, view, nil) } catch (cleanup Exception) { }
      }
    }
    if fullImageView != VkImageView.Null {
      let stale = fullImageView
      fullImageView = VkImageView.Null
      try { dispatch.vkDestroyImageView(device, stale, nil) } catch (cleanup Exception) { }
    }
    if descriptorPool != VkDescriptorPool.Null {
      let stale = descriptorPool
      descriptorPool = VkDescriptorPool.Null
      try { dispatch.vkDestroyDescriptorPool(device, stale, nil) } catch (cleanup Exception) { }
    }
    if image != VkImage.Null {
      let stale = image
      image = VkImage.Null
      try { dispatch.vkDestroyImage(device, stale, nil) } catch (cleanup Exception) { }
    }
    if let alloc = allocation {
      try { allocator.Release(alloc) } catch (cleanup Exception) { }
      allocation = nil
    }
    ReleaseAccounting(ignoreErrors: true)
    bytes = 0uL
    leaseActive = false
    disposed = true
  }

  public func Dispose() {
    if disposed { return }
    for i in 0 ... mipViews.Length {
      let view = mipViews[i]
      mipViews[i] = VkImageView.Null
      if view != VkImageView.Null {
        dispatch.vkDestroyImageView(device, view, nil)
      }
    }
    if fullImageView != VkImageView.Null {
      dispatch.vkDestroyImageView(device, fullImageView, nil)
      fullImageView = VkImageView.Null
    }
    if descriptorPool != VkDescriptorPool.Null {
      dispatch.vkDestroyDescriptorPool(device, descriptorPool, nil)
      descriptorPool = VkDescriptorPool.Null
    }
    if image != VkImage.Null {
      dispatch.vkDestroyImage(device, image, nil)
      image = VkImage.Null
    }
    if let alloc = allocation {
      allocator.Release(alloc)
      allocation = nil
    }
    ReleaseAccounting(ignoreErrors: false)
    bytes = 0uL
    disposed = true
  }

  private func ReleaseAccounting(ignoreErrors bool) {
    guard let accounting = objectAccounting else { return }
    while mipViewAccountedCount > 0 {
      if ignoreErrors { try { accounting.Release() } catch (e Exception) { } } else { accounting.Release() }
      mipViewAccountedCount--
    }
    if fullViewAccounted {
      if ignoreErrors { try { accounting.Release() } catch (e Exception) { } } else { accounting.Release() }
      fullViewAccounted = false
    }
    while descriptorSetsAccounted > 0 {
      if ignoreErrors { try { accounting.Release() } catch (e Exception) { } } else { accounting.Release() }
      descriptorSetsAccounted--
    }
    if poolAccounted {
      if ignoreErrors { try { accounting.Release() } catch (e Exception) { } } else { accounting.Release() }
      poolAccounted = false
    }
    if imageAccounted {
      if ignoreErrors { try { accounting.Release() } catch (e Exception) { } } else { accounting.Release() }
      imageAccounted = false
    }
  }

  private func Create() {
    using let profile = FrameProfileScope(FrameProfileStage.LayerCreate)
    try {
      let usage = uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_STORAGE_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)
      let creation = VulkanImageFactory.Create2D(
        device,
        dispatch,
        allocator,
        objectAccounting,
        extent,
        PyramidFormat,
        usage,
        uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequiredPreferred,
        VulkanMemoryOwnerKind.LayerTarget,
        mipLevels)
      image = creation.Image
      fullImageView = creation.ImageView
      allocation = creation.Allocation
      bytes = creation.Allocation.size
      imageAccounted = objectAccounting != nil
      fullViewAccounted = objectAccounting != nil

      for m in 0 ... int32(mipLevels) {
        mipViews[m] = VulkanImageFactory.CreateView(
          device,
          dispatch,
          objectAccounting,
          image,
          VkConstants.VK_IMAGE_VIEW_TYPE_2D,
          PyramidFormat,
          uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
          0u,
          1u,
          1u,
          uint32(m))
        if objectAccounting != nil { mipViewAccountedCount++ }
      }

      let computeCount = computeSourceSets.Length
      let totalSets = 1 + computeCount * 2
      let layouts = [totalSets]VkDescriptorSetLayout
      let sets = [totalSets]VkDescriptorSet
      layouts[0] = sampledLayout
      for i in 0 ... computeCount {
        layouts[1 + i] = mipSampledLayout
        layouts[1 + computeCount + i] = mipStorageLayout
      }
      let poolSizes * VkDescriptorPoolSize = stackalloc[2]VkDescriptorPoolSize
      poolSizes[0] = VkDescriptorPoolSize{
        _type: VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER,
        descriptorCount: uint32(1 + computeCount),
      }
      poolSizes[1] = VkDescriptorPoolSize{
        _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_IMAGE,
        descriptorCount: uint32(Math.Max(1, computeCount)),
      }
      var alloc VulkanDescriptorAllocation
      fixed layoutPtr * VkDescriptorSetLayout = layouts {
        fixed setPtr * VkDescriptorSet = sets {
          alloc = VulkanDescriptorFactory.CreatePoolAndAllocate(
            device,
            dispatch,
            objectAccounting,
            poolSizes,
            computeCount > 0 ? 2u : 1u,
            layoutPtr,
            uint32(totalSets),
            setPtr)
        }
      }
      descriptorPool = alloc.Pool
      poolAccounted = objectAccounting != nil
      if objectAccounting != nil { descriptorSetsAccounted = int32(alloc.SetCount) }
      fragmentDescriptorSet = sets[0]
      VulkanDescriptorFactory.WriteCombinedImageSampler(
        device,
        dispatch,
        fragmentDescriptorSet,
        0u,
        sampler,
        fullImageView,
        VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
      for i in 0 ... computeCount {
        computeSourceSets[i] = sets[1 + i]
        computeDestSets[i] = sets[1 + computeCount + i]
        VulkanDescriptorFactory.WriteCombinedImageSampler(
          device,
          dispatch,
          computeSourceSets[i],
          0u,
          sampler,
          mipViews[i],
          VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
        VulkanDescriptorFactory.WriteStorageImage(
          device,
          dispatch,
          computeDestSets[i],
          0u,
          mipViews[i + 1],
          VkConstants.VK_IMAGE_LAYOUT_GENERAL)
      }
    } catch (error Exception) {
      Dispose()
      rethrow
    }
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanBackdropMipPyramid")
    }
  }

  deinit {
    Dispose()
  }
}

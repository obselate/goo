package Goo

import System

internal unsafe func vkDestroyImageBundle(
  device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
  accounting VulkanObjectAccounting?, ref view VkImageView, ref image VkImage,
  ref allocation VulkanMemoryAllocation?, ignoreErrors bool) {
  VulkanImageFactory.DestroyImageView(device, dispatch, ref view, accounting, ignoreErrors)
  VulkanImageFactory.DestroyImage(device, dispatch, ref image, accounting, ignoreErrors)
  if let alloc = allocation {
    allocation = nil
    VulkanImageFactory.ReleaseAllocation(allocator, alloc, ignoreErrors)
  }
}

internal unsafe func vkMakeColorBarrier(
  image VkImage, oldLayout VkImageLayout, newLayout VkImageLayout,
  srcStage VkPipelineStageFlags2, srcAccess VkAccessFlags2,
  dstStage VkPipelineStageFlags2, dstAccess VkAccessFlags2) VkImageMemoryBarrier2 -> VkImageMemoryBarrier2{
  sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
  srcStageMask: srcStage, srcAccessMask: srcAccess, dstStageMask: dstStage, dstAccessMask: dstAccess,
  oldLayout: oldLayout, newLayout: newLayout,
  srcQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
  dstQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_IGNORED,
  image: image, subresourceRange: VulkanTransitions.ColorSubresourceRange(),
}

internal unsafe func vkSubmitImageBarriers(
  cmd VkCommandBuffer, dispatch VkDeviceDispatch, barriers *VkImageMemoryBarrier2, count uint32) {
  var dep = VkDependencyInfo{
    sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
    imageMemoryBarrierCount: count, pImageMemoryBarriers: barriers,
  }
  dispatch.vkCmdPipelineBarrier2(cmd, &dep)
}

internal abstract unsafe class VulkanPoolableImageBase : IDisposable {
  protected let device VkDevice
  protected let dispatch VkDeviceDispatch
  protected let allocator VulkanMemoryAllocator
  protected let accounting VulkanObjectAccounting?
  protected let ownerId uint64
  protected let sampler VkSampler
  protected var image VkImage
  protected var primaryView VkImageView
  protected var allocation VulkanMemoryAllocation? = nil
  protected var leaseActive bool
  protected var disposed bool
  private let typeName string

  internal prop Image VkImage { get -> image }
  internal var ContentExtent VkExtent2D
  public prop Extent VkExtent2D { get; protected set }
  public prop Bytes VkDeviceSize { get; protected set }
  public prop LastUseSerial uint64 { get; protected set }
  public prop Allocation VulkanMemoryAllocation? { get -> allocation }
  internal open prop HasRetained bool { get -> false }

  protected init(
    device VkDevice, dispatch VkDeviceDispatch, allocator VulkanMemoryAllocator,
    sampler VkSampler, extent VkExtent2D, accounting VulkanObjectAccounting?,
    ownerId uint64, typeName string) {
    vkArg(device != VkDevice.Null, "Vulkan target device is invalid")
    vkRange(extent.width != 0u && extent.height != 0u, "extent")
    this.device = device
    this.dispatch = dispatch
    this.allocator = allocator
    this.sampler = sampler
    Extent = extent
    ContentExtent = extent
    this.accounting = accounting
    this.ownerId = ownerId
    this.typeName = typeName
  }

  protected func CreateColorImage(
    format VkFormat, usage uint32, mipLevels uint32 = 1u) {
    let c = VulkanImageFactory.Create2D(device, dispatch, allocator, accounting, Extent, format,
      usage, uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), VulkanMemoryPolicy.DeviceLocalRequired,
      VulkanMemoryOwnerKind.LayerTarget, mipLevels, ownerId: ownerId)
    image = c.Image
    primaryView = c.ImageView
    allocation = c.Allocation
    Bytes = c.Allocation.size
  }

  protected func EnsureOpen() -> ObjectDisposedException.ThrowIf(disposed, typeName)
  internal open func ClearRetained() { }
  public open func BeginLease() {
    EnsureOpen()
    leaseActive = true
  }
  public open func CompleteLease(submissionSerial uint64) {
    EnsureOpen()
    vkRange(submissionSerial != 0uL, "submissionSerial")
    LastUseSerial = submissionSerial
    leaseActive = false
  }
  public open func RestoreLeaseLayout() { leaseActive = false }
  public func AbandonAfterDeviceLoss() -> DisposeCore(true)
  public func Dispose() -> DisposeCore(false)
  protected open func OnDisposeExtra(ignoreErrors bool) { }

  private func DisposeCore(ignoreErrors bool) {
    if disposed { return }
    OnDisposeExtra(ignoreErrors)
    vkDestroyImageBundle(
      device, dispatch, allocator, accounting, ref primaryView, ref image, ref allocation, ignoreErrors)
    Bytes = 0uL
    leaseActive = false
    disposed = true
  }
}

internal unsafe sealed class VulkanOffscreenLayerTarget : VulkanPoolableImageBase {
  private var leaseInitialLayout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED

  internal prop ImageView VkImageView { get -> primaryView }
  internal prop DescriptorSet VkDescriptorSet { get; private set }
  internal prop ImageLayout VkImageLayout { get; private set }
  internal var RetainedBackdrop LayerRecord
  internal var RetainedBackdropSource bool
  internal var RetainedContentId uint64
  internal var RetainedContentKey uint64
  internal override prop HasRetained bool {
    get -> RetainedBackdrop.BackdropVersion != 0uL || RetainedContentKey != 0uL
  }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    targetExtent VkExtent2D, colorFormat VkFormat, nativeDescriptorSet VkDescriptorSet,
    nativeSampler VkSampler, nativeObjectAccounting VulkanObjectAccounting?, memoryOwnerId uint64 = 0uL)
    : base(nativeDevice, nativeDispatch, nativeAllocator, nativeSampler, targetExtent,
      nativeObjectAccounting, memoryOwnerId, "VulkanOffscreenLayerTarget") {
    vkArg(colorFormat == VkConstants.VK_FORMAT_R8G8B8A8_UNORM
      || colorFormat == VkConstants.VK_FORMAT_B8G8R8A8_UNORM, "UNORM RGBA format required")
    vkArg(nativeDescriptorSet != VkDescriptorSet.Null && nativeSampler != VkSampler.Null,
      "Invalid layer target descriptor")
    DescriptorSet = nativeDescriptorSet
    ImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
    using let profile = FrameProfileScope(FrameProfileStage.LayerCreate)
    try {
      let usage = uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)
      CreateColorImage(colorFormat, usage)
      VulkanDescriptorFactory.WriteCombinedImageSampler(device, dispatch, DescriptorSet, 0u,
        sampler, primaryView, VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
    } catch (_ Exception) {
      Dispose()
      rethrow
    }
  }

  internal override func ClearRetained() {
    RetainedBackdrop = LayerRecord{}
    RetainedContentId = 0uL
    RetainedContentKey = 0uL
  }

  public override func BeginLease() {
    EnsureOpen()
    if leaseActive { return }
    leaseInitialLayout = ImageLayout
    leaseActive = true
  }

  public override func RestoreLeaseLayout() {
    if !leaseActive { return }
    ImageLayout = leaseInitialLayout
    leaseActive = false
  }

  internal func TryBuildBarrier(
    targetLayout VkImageLayout, out barrier VkImageMemoryBarrier2, discardContents bool = false) bool {
    EnsureOpen()
    barrier = VkImageMemoryBarrier2{}
    if ImageLayout == targetLayout { return false }
    let und = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
    let col = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
    let src = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
    let dst = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
    let shd = VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
    let stCol = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
    let stXfer = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
    let stFrag = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
    let acColW = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
    let acColRW = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT | acColW
    let acXR = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
    let acXW = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
    let acShd = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
    let (dstStage, dstAccess, valid) = switch targetLayout {
      case col: (stCol, acColRW, ImageLayout == und || ImageLayout == shd || ImageLayout == src)
      case src: (stXfer, acXR, ImageLayout == col || ImageLayout == shd)
      case dst: (stXfer, acXW, ImageLayout == und || ImageLayout == shd)
      case shd: (stFrag, acShd, ImageLayout == dst || ImageLayout == src || ImageLayout == col)
      default: (0uL, 0uL, false)
    }
    vkCheck(valid, "Invalid Vulkan layer target layout transition")
    let (srcStage, srcAccess) = switch ImageLayout {
      case und: (VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE)
      case shd: (stFrag, acShd)
      case src: (stXfer, acXR)
      case dst: (stXfer, acXW)
      default: (stCol, acColW)
    }
    barrier = vkMakeColorBarrier(
      image, discardContents ? und : ImageLayout, targetLayout, srcStage, srcAccess, dstStage, dstAccess)
    ImageLayout = targetLayout
    return true
  }

  private func Transition(cmd VkCommandBuffer, targetLayout VkImageLayout, discard bool = false) {
    vkArg(cmd != VkCommandBuffer.Null, "commandBuffer")
    if TryBuildBarrier(targetLayout, out var b, discard) { vkSubmitImageBarriers(cmd, dispatch, &b, 1u) }
  }

  internal func TransitionToColorAttachment(cmd VkCommandBuffer, discardContents bool = false) ->
    Transition(cmd, VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, discardContents)
  internal func TransitionToTransferSource(cmd VkCommandBuffer) ->
    Transition(cmd, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL)
  internal func TransitionToTransferDestination(cmd VkCommandBuffer) ->
    Transition(cmd, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL)
  internal func TransitionToShaderRead(cmd VkCommandBuffer) ->
    Transition(cmd, VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
}

internal unsafe sealed class VulkanPersistentColorTarget {
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let accounting VulkanObjectAccounting?
  private let extent VkExtent2D
  private var allocation VulkanMemoryAllocation? = nil
  private var recordedVersion uint64
  private var copyRecorded bool
  private var disposed bool
  internal var Image VkImage
  internal var ImageView VkImageView
  internal var Layout VkImageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
  internal var SceneVersion uint64

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, memoryAllocator VulkanMemoryAllocator,
    accounting VulkanObjectAccounting?, targetExtent VkExtent2D, format VkFormat, memoryOwnerId uint64 = 0uL) {
    device = nativeDevice
    dispatch = nativeDispatch
    allocator = memoryAllocator
    this.accounting = accounting
    extent = targetExtent
    let usage = uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
      | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)
    let c = VulkanImageFactory.Create2D(device, dispatch, allocator, accounting, extent, format, usage,
      uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), VulkanMemoryPolicy.DeviceLocalRequired,
      ownerKind: VulkanMemoryOwnerKind.LayerTarget, forceDedicated: true, ownerId: memoryOwnerId)
    Image = c.Image
    ImageView = c.ImageView
    allocation = c.Allocation
  }

  internal func RecordBeginRendering(cmd VkCommandBuffer) {
    let srcStage = Layout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      ? VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT : VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT
    let colRW = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT
      | VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
    VulkanTransitions.RecordImage(cmd, dispatch.vkCmdPipelineBarrier2, Image,
      VulkanTransitions.ColorSubresourceRange(), Layout, VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      srcStage, VkConstants.VK_ACCESS_2_NONE, VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT, colRW)
  }

  internal func RecordPresentCopy(
    cmd VkCommandBuffer, swapchainImage VkImage, rendered bool, sceneVersion uint64) {
    let xfer = VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT
    let xDst = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
    let xSrc = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
    let dstBar = vkMakeColorBarrier(swapchainImage, VkConstants.VK_IMAGE_LAYOUT_UNDEFINED, xDst,
      VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE,
      xfer, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
    if rendered {
      let bars *VkImageMemoryBarrier2 = stackalloc[2]VkImageMemoryBarrier2{
        vkMakeColorBarrier(Image, VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL, xSrc,
          VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
          VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT,
          xfer, VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT),
        dstBar,
      }
      vkSubmitImageBarriers(cmd, dispatch, bars, 2u)
    } else {
      vkCheck(Layout == xSrc, "Persistent color target has no rendered contents")
      var single = dstBar
      vkSubmitImageBarriers(cmd, dispatch, &single, 1u)
    }
    let sub = VkImageSubresourceLayers{
      aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), layerCount: 1u,
    }
    let o0 = VkOffset3D{ x: int32(extent.width) }
    let o1 = VkOffset3D{ y: int32(extent.height), z: 1 }
    var region = VkImageBlit{
      srcSubresource: sub, dstSubresource: sub, srcOffset0: o0, srcOffset1: o1, dstOffset0: o0, dstOffset1: o1,
    }
    dispatch.vkCmdBlitImage(
      cmd, Image, xSrc, swapchainImage, xDst, 1u, &region, VkConstants.VK_FILTER_NEAREST)
    VulkanTransitions.RecordImage(cmd, dispatch.vkCmdPipelineBarrier2, swapchainImage,
      VulkanTransitions.ColorSubresourceRange(), xDst, VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR,
      xfer, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      VkConstants.VK_PIPELINE_STAGE_2_BOTTOM_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE)
    recordedVersion = sceneVersion
    copyRecorded = true
  }

  internal func AbandonRecorded() -> copyRecorded = false

  internal func CommitSubmitted() {
    if !copyRecorded { return }
    copyRecorded = false
    Layout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
    SceneVersion = recordedVersion
  }

  internal func Dispose() {
    if disposed { return }
    disposed = true
    vkDestroyImageBundle(device, dispatch, allocator, accounting, ref ImageView, ref Image, ref allocation, false)
  }

  internal func DisposeAfterDeviceLoss() { try { Dispose() } catch (_ Exception) { } }
}

internal unsafe sealed class VulkanBackdropMipPyramid : VulkanPoolableImageBase {
  internal const MaxMipLevels uint32 = 5u
  internal const PyramidFormat VkFormat = VkConstants.VK_FORMAT_R8G8B8A8_UNORM

  private var mipViews []VkImageView
  private var mipLayouts []VkImageLayout
  private var descriptorPool VkDescriptorPool
  private var computeSourceSets []VkDescriptorSet
  private var computeDestSets []VkDescriptorSet
  private var retainedBlurs []BackdropBlurRecord = [4]BackdropBlurRecord
  private var descriptorSetsAccounted int32

  internal prop MipLevels uint32 { get; private set }
  internal prop FragmentDescriptorSet VkDescriptorSet { get; private set }
  internal prop ActiveMipLevels uint32 { get; set }
  internal prop GrabOriginX float32 { get; set }
  internal prop GrabOriginY float32 { get; set }
  internal prop GrabLogicalWidth uint32 { get; set }
  internal prop GrabLogicalHeight uint32 { get; set }
  internal prop RetainedBlurCount int32 { get; private set }
  internal override prop HasRetained bool { get -> RetainedBlurCount > 0 }

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeAllocator VulkanMemoryAllocator,
    nativeSampledLayout VkDescriptorSetLayout, nativeMipSampledLayout VkDescriptorSetLayout,
    nativeMipStorageLayout VkDescriptorSetLayout, nativeSampler VkSampler,
    backingExtent VkExtent2D, nativeObjectAccounting VulkanObjectAccounting?, memoryOwnerId uint64 = 0uL)
    : base(nativeDevice, nativeDispatch, nativeAllocator, nativeSampler, backingExtent,
      nativeObjectAccounting, memoryOwnerId, "VulkanBackdropMipPyramid") {
    ArgumentNullException.ThrowIfNull(nativeAllocator, "nativeAllocator")
    vkArg(nativeSampledLayout != VkDescriptorSetLayout.Null
      && nativeMipSampledLayout != VkDescriptorSetLayout.Null
      && nativeMipStorageLayout != VkDescriptorSetLayout.Null && nativeSampler != VkSampler.Null,
      "Invalid mip pyramid descriptor layout or sampler")
    ActiveMipLevels = 1u
    var levels = 1u
    var w = backingExtent.width
    var h = backingExtent.height
    while levels < MaxMipLevels && (w > 1u || h > 1u) {
      w = Math.Max(1u, w >> 1)
      h = Math.Max(1u, h >> 1)
      levels++
    }
    MipLevels = levels
    mipViews = [int32(levels)]VkImageView
    mipLayouts = [int32(levels)]VkImageLayout
    let cc = int32(levels > 1u ? levels - 1u : 0u)
    computeSourceSets = [cc]VkDescriptorSet
    computeDestSets = [cc]VkDescriptorSet
    using let profile = FrameProfileScope(FrameProfileStage.LayerCreate)
    try {
      let usage = uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_STORAGE_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)
      CreateColorImage(PyramidFormat, usage, MipLevels)
      for m in 0 ... int32(MipLevels) {
        mipViews[m] = VulkanImageFactory.CreateView(device, dispatch, accounting, image,
          VkConstants.VK_IMAGE_VIEW_TYPE_2D, PyramidFormat,
          uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), 0u, 1u, 1u, uint32(m))
      }
      let layouts *VkDescriptorSetLayout = stackalloc[16]VkDescriptorSetLayout
      let sets *VkDescriptorSet = stackalloc[16]VkDescriptorSet
      layouts[0] = nativeSampledLayout
      for i in 0 ... cc {
        layouts[1 + i] = nativeMipSampledLayout
        layouts[1 + cc + i] = nativeMipStorageLayout
      }
      let sizes *VkDescriptorPoolSize = stackalloc[2]VkDescriptorPoolSize{
        VkDescriptorPoolSize{
          _type: VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER, descriptorCount: uint32(1 + cc),
        },
        VkDescriptorPoolSize{
          _type: VkConstants.VK_DESCRIPTOR_TYPE_STORAGE_IMAGE, descriptorCount: uint32(Math.Max(1, cc)),
        },
      }
      let alloc = VulkanDescriptorFactory.CreatePoolAndAllocate(device, dispatch, accounting,
        sizes, cc > 0 ? 2u : 1u, layouts, uint32(1 + cc * 2), sets)
      descriptorPool = alloc.Pool
      if accounting != nil { descriptorSetsAccounted = int32(alloc.SetCount) }
      let shd = VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
      FragmentDescriptorSet = sets[0]
      VulkanDescriptorFactory.WriteCombinedImageSampler(
        device, dispatch, FragmentDescriptorSet, 0u, sampler, primaryView, shd)
      for i in 0 ... cc {
        computeSourceSets[i] = sets[1 + i]
        computeDestSets[i] = sets[1 + cc + i]
        VulkanDescriptorFactory.WriteCombinedImageSampler(
          device, dispatch, computeSourceSets[i], 0u, sampler, mipViews[i], shd)
        VulkanDescriptorFactory.WriteStorageImage(
          device, dispatch, computeDestSets[i], 0u, mipViews[i + 1], VkConstants.VK_IMAGE_LAYOUT_GENERAL)
      }
    } catch (_ Exception) {
      Dispose()
      rethrow
    }
  }

  internal override func ClearRetained() -> RetainedBlurCount = 0
  internal func ClearRetainedBlurs() -> RetainedBlurCount = 0

  internal func RecordRetainedBlur(blur BackdropBlurRecord) {
    if RetainedBlurCount >= retainedBlurs.Length {
      retainedBlurs = GrowArray(retainedBlurs, retainedBlurs.Length, RetainedBlurCount + 1, 4)
    }
    retainedBlurs[RetainedBlurCount++] = blur
  }

  internal func MatchesRetainedBlur(blur BackdropBlurRecord) bool {
    for i in 0 ... RetainedBlurCount {
      let c = retainedBlurs[i]
      if c.BackdropVersion == blur.BackdropVersion && c.BackdropVersion != 0uL
        && c.OffscreenTargetId.LogicalId == blur.OffscreenTargetId.LogicalId
        && c.OriginX == blur.OriginX && c.OriginY == blur.OriginY
        && c.ExtentWidth == blur.ExtentWidth && c.ExtentHeight == blur.ExtentHeight { return true }
    }
    return false
  }

  public override func BeginLease() {
    EnsureOpen()
    vkCheck(!leaseActive, "Vulkan mip pyramid lease is already active")
    leaseActive = true
  }

  public override func CompleteLease(submissionSerial uint64) {
    EnsureOpen()
    vkCheck(leaseActive, "Vulkan mip pyramid lease is not active")
    base.CompleteLease(submissionSerial)
  }

  public override func RestoreLeaseLayout() {
    leaseActive = false
    RetainedBlurCount = 0
  }

  internal func MipExtent(level uint32) VkExtent2D -> VkExtent2D{
    width: Math.Max(1u, Extent.width >> int32(level)), height: Math.Max(1u, Extent.height >> int32(level)),
  }
  internal func ComputeSourceSet(sourceMip int32) VkDescriptorSet -> computeSourceSets[sourceMip]
  internal func ComputeDestSet(destMipMinusOne int32) VkDescriptorSet -> computeDestSets[destMipMinusOne]

  internal func TransitionMip(
    cmd VkCommandBuffer, mipLevel uint32, newLayout VkImageLayout,
    dstStage VkPipelineStageFlags2, dstAccess VkAccessFlags2) ->
    TransitionMipRange(cmd, mipLevel, 1u, newLayout, dstStage, dstAccess)

  internal func TransitionMipRange(
    cmd VkCommandBuffer, baseMip uint32, levelCount uint32, newLayout VkImageLayout,
    dstStage VkPipelineStageFlags2, dstAccess VkAccessFlags2) {
    var mip = baseMip
    let endMip = baseMip + levelCount
    let shd = VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
    let stComp = VkConstants.VK_PIPELINE_STAGE_2_COMPUTE_SHADER_BIT
    while mip < endMip {
      let old = mipLayouts[int32(mip)]
      var run = 1u
      while mip + run < endMip && mipLayouts[int32(mip + run)] == old { run++ }
      if !(old == newLayout && newLayout == shd) {
        let (srcStage, srcAccess) = switch old {
          case VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL:
            (VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT, VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
          case VkConstants.VK_IMAGE_LAYOUT_GENERAL:
            (stComp, VkConstants.VK_ACCESS_2_SHADER_STORAGE_WRITE_BIT)
          case shd:
            (stComp | VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
              VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
          default: (VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT, VkConstants.VK_ACCESS_2_NONE)
        }
        VulkanTransitions.RecordImage(cmd, dispatch.vkCmdPipelineBarrier2, image,
          VulkanTransitions.ColorSubresourceRange(baseMipLevel: mip, levelCount: run),
          old, newLayout, srcStage, srcAccess, dstStage, dstAccess)
        for off in 0 ... int32(run) { mipLayouts[int32(mip) + off] = newLayout }
      }
      mip += run
    }
  }

  protected override func OnDisposeExtra(ignoreErrors bool) {
    for i in 0 ... mipViews.Length {
      var view = mipViews[i]
      mipViews[i] = VkImageView.Null
      VulkanImageFactory.DestroyImageView(device, dispatch, ref view, accounting, ignoreErrors)
    }
    VulkanImageFactory.DestroyDescriptorPool(device, dispatch, ref descriptorPool, accounting, ignoreErrors)
    VulkanImageFactory.ReleaseAccounting(accounting, descriptorSetsAccounted, ignoreErrors)
    descriptorSetsAccounted = 0
  }
}

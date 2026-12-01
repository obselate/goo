package Goo

import System
import System.Collections.Generic
import System.Diagnostics

internal unsafe sealed class VulkanOffscreenLayerTarget : IDisposable {
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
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

  internal prop Image VkImage{ get -> image }
  internal prop ImageView VkImageView{ get -> imageView }
  internal prop DescriptorSet VkDescriptorSet{ get -> descriptorSet }
  internal prop Extent VkExtent2D{ get -> extent }
  internal prop Bytes VkDeviceSize{ get -> bytes }
  internal prop LastUseSerial uint64{ get -> lastUseSerial }
  internal prop Allocation VulkanMemoryAllocation?{ get -> allocation }
  internal prop ImageLayout VkImageLayout{ get -> imageLayout }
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
    nativeObjectAccounting VulkanObjectAccounting?) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan layer target device is invalid")
      }
      if targetExtent.width == 0u || targetExtent.height == 0u {
        throw ArgumentOutOfRangeException("targetExtent")
      }
      if colorFormat != VkConstants.VK_FORMAT_R8G8B8A8_UNORM
        && colorFormat != VkConstants.VK_FORMAT_B8G8R8A8_UNORM{
          throw ArgumentException("Vulkan layer target requires a UNORM RGBA format", "colorFormat")
        }
      if nativeDescriptorSet == VkDescriptorSet.Null || nativeSampler == VkSampler.Null {
        throw ArgumentException("Vulkan layer target descriptor is invalid")
      }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      objectAccounting = nativeObjectAccounting
      targetFormat = colorFormat
      extent = targetExtent
      ContentExtent = targetExtent
      descriptorSet = nativeDescriptorSet
      sampler = nativeSampler
      imageLayout = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      leaseInitialLayout = imageLayout
      bytes = 0uL
      Create()
    }

  internal func BeginLease() {
    EnsureOpen()
    if leaseActive {
      return
    }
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
    if submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    lastUseSerial = submissionSerial
    leaseActive = false
  }

  internal func TransitionToColorAttachment(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null {
      throw ArgumentException("commandBuffer")
    }
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL {
      return
    }
    var srcStageMask VkPipelineStageFlags2
    var srcAccessMask VkAccessFlags2
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_NONE
    } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
    } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
    } else {
      throw InvalidOperationException("Vulkan layer target layout is invalid")
    }
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      image,
      VulkanTransitions.ColorSubresourceRange(),
      imageLayout,
      VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL,
      srcStageMask,
      srcAccessMask,
      VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT,
      VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_READ_BIT | VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT)
    imageLayout = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
  }

  internal func TransitionToTransferSource(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null {
      throw ArgumentException("commandBuffer")
    }
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
      return
    }
    var srcStageMask VkPipelineStageFlags2
    var srcAccessMask VkAccessFlags2
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
    } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
    } else {
      throw InvalidOperationException("Vulkan layer target cannot become a transfer source")
    }
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      image,
      VulkanTransitions.ColorSubresourceRange(),
      imageLayout,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL,
      srcStageMask,
      srcAccessMask,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT)
    imageLayout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
  }

  internal func TransitionToTransferDestination(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null {
      throw ArgumentException("commandBuffer")
    }
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL {
      return
    }
    var srcStageMask VkPipelineStageFlags2
    var srcAccessMask VkAccessFlags2
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_UNDEFINED {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_TOP_OF_PIPE_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_NONE
    } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT
    } else {
      throw InvalidOperationException("Vulkan layer target cannot become a transfer destination")
    }
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      image,
      VulkanTransitions.ColorSubresourceRange(),
      imageLayout,
      VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
      srcStageMask,
      srcAccessMask,
      VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT,
      VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT)
    imageLayout = VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL
  }

  internal func TransitionToShaderRead(commandBuffer VkCommandBuffer) {
    EnsureOpen()
    if commandBuffer == VkCommandBuffer.Null {
      throw ArgumentException("commandBuffer")
    }
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL {
      return
    }
    if imageLayout != VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
      && imageLayout != VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL
      && imageLayout != VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL{
        throw InvalidOperationException("Vulkan layer target is not a color attachment")
      }
    var srcStageMask VkPipelineStageFlags2
    var srcAccessMask VkAccessFlags2
    if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT
    } else if imageLayout == VkConstants.VK_IMAGE_LAYOUT_TRANSFER_SRC_OPTIMAL {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_TRANSFER_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_TRANSFER_READ_BIT
    } else {
      srcStageMask = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
      srcAccessMask = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
    }
    VulkanTransitions.RecordImage(
      commandBuffer,
      dispatch.vkCmdPipelineBarrier2,
      image,
      VulkanTransitions.ColorSubresourceRange(),
      imageLayout,
      VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL,
      srcStageMask,
      srcAccessMask,
      VkConstants.VK_PIPELINE_STAGE_2_FRAGMENT_SHADER_BIT,
      VkConstants.VK_ACCESS_2_SHADER_SAMPLED_READ_BIT)
    imageLayout = VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL
  }

  internal func AbandonAfterDeviceLoss() {
    if disposed {
      return
    }
    if imageView != VkImageView.Null {
      let staleImageView = imageView
      imageView = VkImageView.Null
      let destroyImageView = dispatch.vkDestroyImageView
      try { destroyImageView(device, staleImageView, nil) } catch (cleanup Exception) { }
    }
    if image != VkImage.Null {
      let staleImage = image
      image = VkImage.Null
      let destroyImage = dispatch.vkDestroyImage
      try { destroyImage(device, staleImage, nil) } catch (cleanup Exception) { }
    }
    if allocation != nil {
      try { allocator.Release(allocation!!) } catch (cleanup Exception) { }
      allocation = nil
    }
    bytes = 0uL
    if imageAccounted {
      if let accounting = objectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    if imageViewAccounted {
      if let accounting = objectAccounting {
        try { accounting.Release() } catch (cleanup Exception) { }
      }
    }
    imageAccounted = false
    imageViewAccounted = false
    leaseActive = false
    disposed = true
  }

  public func Dispose() {
    if disposed {
      return
    }
    if imageView != VkImageView.Null {
      let destroyImageView = dispatch.vkDestroyImageView
      destroyImageView(device, imageView, nil)
      imageView = VkImageView.Null
      if imageViewAccounted {
        if let accounting = objectAccounting { accounting.Release() }
        imageViewAccounted = false
      }
    }
    if image != VkImage.Null {
      let destroyImage = dispatch.vkDestroyImage
      destroyImage(device, image, nil)
      image = VkImage.Null
      if imageAccounted {
        if let accounting = objectAccounting { accounting.Release() }
        imageAccounted = false
      }
    }
    if allocation != nil {
      allocator.Release(allocation!!)
      allocation = nil
    }
    bytes = 0uL
    disposed = true
  }

  private func Create() {
    using let profile = FrameProfileScope(FrameProfileStage.LayerCreate)
    try {
      let creation = VulkanImageFactory.Create2D(
        device,
        dispatch,
        allocator,
        objectAccounting,
        extent,
        targetFormat,
        uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_SAMPLED_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT),
        uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        VulkanMemoryPolicy.DeviceLocalRequiredPreferred)
      image = creation.Image
      imageView = creation.ImageView
      allocation = creation.Allocation
      bytes = creation.Allocation.size
      imageAccounted = objectAccounting != nil
      imageViewAccounted = objectAccounting != nil
      UpdateDescriptor()
    } catch (error Exception) {
      Dispose()
      rethrow
    }
  }

  private func UpdateDescriptor() {
    VulkanDescriptorFactory.WriteCombinedImageSampler(
      device,
      dispatch,
      descriptorSet,
      0u,
      sampler,
      imageView,
      VkConstants.VK_IMAGE_LAYOUT_SHADER_READ_ONLY_OPTIMAL)
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanOffscreenLayerTarget")
    }
  }

  deinit{
    Dispose()
  }
}

internal unsafe sealed class VulkanOffscreenLayerPool : IVulkanFrameResource, VulkanGpuCache {
  private const IdleRetirementSerials uint64 = 2uL
  private const PyramidHandleOffset int32 = 0x100000
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let allocator VulkanMemoryAllocator
  private let objectAccounting VulkanObjectAccounting?
  private let diagnostics VulkanDiagnostics?
  private let targetFormat VkFormat
  private let descriptorLayout VkDescriptorSetLayout
  private let mipSampledLayout VkDescriptorSetLayout
  private let mipStorageLayout VkDescriptorSetLayout
  private var targets []VulkanOffscreenLayerTarget?
  private var leased []bool
  private var inFrame []bool
  private var reserved []bool
  private var pyramids []VulkanBackdropMipPyramid?
  private var pyramidLeased []bool
  private var pyramidInFrame []bool
  private var pyramidReserved []bool
  private var descriptorSets []VkDescriptorSet
  private let descriptorPools List[VkDescriptorPool]
  private var sampler VkSampler = VkSampler.Null
  private let maximumDimension uint32
  private var requestedWidth uint32
  private var requestedHeight uint32
  private var profileResidentBytes uint64 = uint64.MaxValue
  private var lastResizeTicks int64
  private var bucketAllocationActive bool
  private var layerResolutionShift int32
  private var layerExtents []VkExtent2D = [0]VkExtent2D
  private var layerReservations []int32 = [0]int32
  private var effectScratchReservations []int32 = [0]int32
  private var lastFailedRequestBytes VkDeviceSize
  private var fullResolutionRequiredBytes VkDeviceSize
  private var pressureLayerOperations (List[ValueTuple[uint32, uint32, bool, bool]])? = nil
  private var pressureBackdropBlurCount int32
  private var residentBytes VkDeviceSize
  private var descriptorPoolCount int32
  private var samplerAccounted bool
  private var descriptorSetsAccounted int32
  private var lastCollectedSerial uint64
  private var disposed bool

  internal prop ResidentBytes VkDeviceSize{ get -> residentBytes }
  internal prop LayerResolutionShift int32{ get -> layerResolutionShift }
  internal prop LiveTargetCount int32{
    get {
      var result int32 = 0
      var index int32 = 0
      while index < targets.Length {
        if targets[index] != nil { result++ }
        index++
      }
      var pIndex int32 = 0
      while pIndex < pyramids.Length {
        if pyramids[pIndex] != nil { result++ }
        pIndex++
      }
      return result
    }
  }
  internal prop LeasedTargetCount int32{
    get {
      var result int32 = 0
      var index int32 = 0
      while index < leased.Length {
        if leased[index] { result++ }
        index++
      }
      var pIndex int32 = 0
      while pIndex < pyramidLeased.Length {
        if pyramidLeased[pIndex] { result++ }
        pIndex++
      }
      return result
    }
  }

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    nativeAllocator VulkanMemoryAllocator,
    nativeDescriptorLayout VkDescriptorSetLayout,
    nativeMipSampledLayout VkDescriptorSetLayout,
    nativeMipStorageLayout VkDescriptorSetLayout,
    colorFormat VkFormat,
    nativeObjectAccounting VulkanObjectAccounting?,
    initialTargetCapacity int32,
    maximumImageDimension uint32,
    nativeDiagnostics VulkanDiagnostics?) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan layer pool device is invalid")
      }
      if nativeDescriptorLayout == VkDescriptorSetLayout.Null
        || nativeMipSampledLayout == VkDescriptorSetLayout.Null
        || nativeMipStorageLayout == VkDescriptorSetLayout.Null {
        throw ArgumentException("Vulkan layer pool descriptor layout is invalid")
      }
      if initialTargetCapacity <= 0 {
        throw ArgumentOutOfRangeException("initialTargetCapacity")
      }
      device = nativeDevice
      dispatch = nativeDispatch
      allocator = nativeAllocator
      descriptorLayout = nativeDescriptorLayout
      mipSampledLayout = nativeMipSampledLayout
      mipStorageLayout = nativeMipStorageLayout
      targetFormat = colorFormat
      objectAccounting = nativeObjectAccounting
      diagnostics = nativeDiagnostics
      maximumDimension = maximumImageDimension
      residentBytes = 0uL
      targets = [initialTargetCapacity]VulkanOffscreenLayerTarget?
      leased = [initialTargetCapacity]bool
      inFrame = [initialTargetCapacity]bool
      reserved = [initialTargetCapacity]bool
      pyramids = [4]VulkanBackdropMipPyramid?
      pyramidLeased = [4]bool
      pyramidInFrame = [4]bool
      pyramidReserved = [4]bool
      descriptorSets = [initialTargetCapacity]VkDescriptorSet
      descriptorPools = List[VkDescriptorPool]()
      var descriptorIndex int32 = 0
      while descriptorIndex < descriptorSets.Length {
        descriptorSets[descriptorIndex] = VkDescriptorSet.Null
        descriptorIndex++
      }
      PublishStats()
      try {
        CreateDescriptorResources(initialTargetCapacity, 0)
        sampler = CreateSampler()
      } catch (error Exception) {
        try { Dispose() } catch (cleanup Exception) { }
        rethrow
      }
    }

  internal func PrepareLayerBudget(frame SceneFrame, completedSerial uint64) {
    bucketAllocationActive = lastResizeTicks > 0L
      && Stopwatch.GetTimestamp() - lastResizeTicks < Stopwatch.Frequency / 5L
    if layerExtents.Length < frame.LayerCount {
      layerExtents = [frame.LayerCount]VkExtent2D
      layerReservations = [frame.LayerCount * 2]int32
      effectScratchReservations = [frame.LayerCount * 2]int32
    }
    for i in 0 ... frame.LayerCount * 2 { effectScratchReservations[i] = -1 }
    let reservations * int32 = stackalloc[64]int32
    let beginIndices * int32 = stackalloc[32]int32
    let sameShape = layerResolutionShift > 0 && LayerShapeMatches(frame)
    if !sameShape { fullResolutionRequiredBytes = 0uL }
    if layerResolutionShift > 0 {
      let fullPeak = fullResolutionRequiredBytes
      let capacity = residentBytes + allocator.Headroom(allocator.DeviceLocalHeap)
      var recoveryShift int32 = 0
      while recoveryShift < layerResolutionShift
        && (fullPeak >> (recoveryShift * 2)) > capacity { recoveryShift++ }
      layerResolutionShift = recoveryShift
    }
    let exactRequiredBytes = fullResolutionRequiredBytes
    while true {
      var depth int32 = 0
      var rectClipDepth int32 = 0
      var available = true
      for drawIndex in 0 ... frame.DrawRefCount {
        let reference = frame.DrawRefs[drawIndex]
        if reference.Kind == SceneDrawKind.RectClipBegin {
          rectClipDepth++
        } else if reference.Kind == SceneDrawKind.RectClipEnd {
          if rectClipDepth > 0 { rectClipDepth-- }
        } else if reference.Kind == SceneDrawKind.LayerBegin {
          if depth >= 32 { throw InvalidOperationException("Vulkan layer depth exceeded") }
          let layer = frame.Layer(reference.Index)
          let capacityEligible = layer.EffectIndex < 0 && layer.BlendMode == 0u
          let divisor = 1u << layerResolutionShift
          let width = Math.Max(1u, (layer.ExtentWidth + divisor - 1u) / divisor)
          let height = Math.Max(1u, (layer.ExtentHeight + divisor - 1u) / divisor)
          layerExtents[reference.Index] = VkExtent2D{ width: width, height: height }
          var targetIndex int32 = -1
          if Acquire(width, height, completedSerial, &targetIndex, width == 1u && height == 1u,
            capacityEligible) == nil {
            available = false
            break
          }
          layerReservations[reference.Index * 2] = targetIndex
          layerReservations[reference.Index * 2 + 1] = -1
          reservations[depth * 2] = targetIndex
          reservations[depth * 2 + 1] = -1
          if NeedsBackdrop(layer) {
            if Acquire(width, height, completedSerial, &targetIndex, width == 1u && height == 1u,
              capacityEligible) == nil {
              available = false
              break
            }
            layerReservations[reference.Index * 2 + 1] = targetIndex
            reservations[depth * 2 + 1] = targetIndex
          }
          beginIndices[depth] = reference.Index
          depth++
        } else if reference.Kind == SceneDrawKind.LayerEnd {
          if depth <= 0 { throw InvalidOperationException("Vulkan layer stack underflow") }
          let layer = frame.Layer(reference.Index)
          let extent = layerExtents[beginIndices[depth - 1]]
          layerExtents[reference.Index] = extent
          effectScratchReservations[reference.Index * 2] = -1
          effectScratchReservations[reference.Index * 2 + 1] = -1
          if layer.EffectIndex >= 0 && (reference.ClipChainId > 0 || rectClipDepth > 0) {
            var scratchIndex int32 = -1
            if Acquire(extent.width, extent.height, completedSerial, &scratchIndex,
              extent.width == 1u && extent.height == 1u, false) == nil {
              available = false
              break
            }
            effectScratchReservations[reference.Index * 2] = scratchIndex
            let effectProgram = frame.ShaderEffects[layer.EffectIndex].Program
            let replaces = effectProgram != nil && effectProgram.Program.ReplacesBackdrop
            var scratchBackdropIndex int32 = -1
            if replaces {
              if Acquire(extent.width, extent.height, completedSerial, &scratchBackdropIndex,
                extent.width == 1u && extent.height == 1u, false) == nil {
                leased[scratchIndex] = false
                available = false
                break
              }
              effectScratchReservations[reference.Index * 2 + 1] = scratchBackdropIndex
            }
            leased[scratchIndex] = false
            if scratchBackdropIndex >= 0 { leased[scratchBackdropIndex] = false }
          }
          depth--
          leased[reservations[depth * 2]] = false
          let backdropIndex = reservations[depth * 2 + 1]
          if backdropIndex >= 0 { leased[backdropIndex] = false }
        } else if reference.Kind == SceneDrawKind.GeneratorEffect {
          let layer = frame.Layer(reference.Index)
          effectScratchReservations[reference.Index * 2] = -1
          effectScratchReservations[reference.Index * 2 + 1] = -1
          let divisor = 1u << layerResolutionShift
          let width = Math.Max(1u, (layer.ExtentWidth + divisor - 1u) / divisor)
          let height = Math.Max(1u, (layer.ExtentHeight + divisor - 1u) / divisor)
          layerExtents[reference.Index] = VkExtent2D{ width: width, height: height }
          if reference.ClipChainId > 0 || rectClipDepth > 0 {
            var scratchIndex int32 = -1
            if Acquire(width, height, completedSerial, &scratchIndex, width == 1u && height == 1u, false) == nil {
              available = false
              break
            }
            effectScratchReservations[reference.Index * 2] = scratchIndex
            let effectProgram = if layer.EffectIndex >= 0 { frame.ShaderEffects[layer.EffectIndex].Program } else { nil }
            let replaces = effectProgram != nil && effectProgram.Program.ReplacesBackdrop
            var scratchBackdropIndex int32 = -1
            if replaces {
              if Acquire(width, height, completedSerial, &scratchBackdropIndex,
                width == 1u && height == 1u, false) == nil {
                leased[scratchIndex] = false
                available = false
                break
              }
              effectScratchReservations[reference.Index * 2 + 1] = scratchBackdropIndex
            }
            leased[scratchIndex] = false
            if scratchBackdropIndex >= 0 { leased[scratchBackdropIndex] = false }
          }
        }
      }
      if available && frame.BackdropBlurCount > 0 {
        let vpW = Math.Max(1.0F, MathF.Ceiling(frame.ViewportBounds.Width))
        let vpH = Math.Max(1.0F, MathF.Ceiling(frame.ViewportBounds.Height))
        var unionLeft = vpW
        var unionTop = vpH
        var unionRight = 0.0F
        var unionBottom = 0.0F
        var maxCardW = 1u
        var maxCardH = 1u
        var sumArea = 0uL
        for blurIndex in 0 ... frame.BackdropBlurCount {
          let blur = frame.BackdropBlurs[blurIndex]
          let bLeft = Math.Clamp(MathF.Floor(blur.OriginX), 0.0F, vpW)
          let bTop = Math.Clamp(MathF.Floor(blur.OriginY), 0.0F, vpH)
          let bRight = Math.Clamp(MathF.Ceiling(blur.OriginX + float32(blur.ExtentWidth)), bLeft + 1.0F, vpW)
          let bBottom = Math.Clamp(MathF.Ceiling(blur.OriginY + float32(blur.ExtentHeight)), bTop + 1.0F, vpH)
          let cw = Math.Max(1u, uint32(bRight - bLeft))
          let ch = Math.Max(1u, uint32(bBottom - bTop))
          if cw > maxCardW { maxCardW = cw }
          if ch > maxCardH { maxCardH = ch }
          sumArea += uint64(cw) * uint64(ch)
          if bLeft < unionLeft { unionLeft = bLeft }
          if bTop < unionTop { unionTop = bTop }
          if bRight > unionRight { unionRight = bRight }
          if bBottom > unionBottom { unionBottom = bBottom }
        }
        let unionW = Math.Max(1u, uint32(Math.Max(1.0F, unionRight - unionLeft)))
        let unionH = Math.Max(1u, uint32(Math.Max(1.0F, unionBottom - unionTop)))
        let useCardMax = layerResolutionShift > 0
          || uint64(unionW) * uint64(unionH) > sumArea * 2uL + 4096uL
        let maxBlurW = useCardMax ? maxCardW : unionW
        let maxBlurH = useCardMax ? maxCardH : unionH
        let divisor = 1u << layerResolutionShift
        let reqW = Math.Max(1u, (maxBlurW + divisor - 1u) / divisor)
        let reqH = Math.Max(1u, (maxBlurH + divisor - 1u) / divisor)
        if AcquirePyramid(reqW, reqH, completedSerial, reserveOnly: true,
          mandatory: reqW == 1u && reqH == 1u) == nil {
          available = false
        }
      }
      if !available {
        var required = lastFailedRequestBytes
        for index in 0 ... targets.Length {
          if inFrame[index] {
            if let target = targets[index] { required += target.Bytes }
          }
        }
        for pIndex in 0 ... pyramids.Length {
          if pyramidInFrame[pIndex] {
            if let pyramid = pyramids[pIndex] { required += pyramid.Bytes }
          }
        }
        if required > residentBytes + allocator.Headroom(allocator.DeviceLocalHeap) {
          let shift = layerResolutionShift * 2
          let fullBytes = if required > (uint64.MaxValue >> shift) {
            uint64.MaxValue
          } else { required << shift }
          fullResolutionRequiredBytes = Math.Max(fullResolutionRequiredBytes, fullBytes)
        }
      }
      for index in 0 ... targets.Length {
        if inFrame[index] {
          leased[index] = false
          if !available {
            targets[index]?.RestoreLeaseLayout()
            inFrame[index] = false
          }
        }
        reserved[index] = available && inFrame[index]
      }
      for pIndex in 0 ... pyramids.Length {
        if pyramidInFrame[pIndex] {
          pyramidLeased[pIndex] = false
          if !available {
            pyramids[pIndex]?.RestoreLeaseLayout()
            pyramidInFrame[pIndex] = false
          }
        }
        pyramidReserved[pIndex] = available && pyramidInFrame[pIndex]
      }
      if available { break }
      if bucketAllocationActive {
        bucketAllocationActive = false
        fullResolutionRequiredBytes = exactRequiredBytes
        continue
      }
      layerResolutionShift++
    }
    if layerResolutionShift > 0 && !sameShape { RememberLayerShape(frame) }
    PublishStats()
  }

  private func NeedsBackdrop(layer LayerRecord) bool ->
    (layer.Flags & uint32(LayerRecordFlags.BorrowsParentBackdrop)) == 0u
      && (layer.BlendMode != 0u
          || (layer.Flags & (uint32(LayerRecordFlags.PreservesBackdrop)
              | uint32(LayerRecordFlags.SamplesBackdrop))) != 0u)

  private func LayerShapeMatches(frame SceneFrame) bool {
    if pressureBackdropBlurCount != frame.BackdropBlurCount { return false }
    guard let operations = pressureLayerOperations else { return frame.LayerCount == 0 && frame.BackdropBlurCount > 0 }
    var index int32 = 0
    for drawIndex in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[drawIndex]
      if reference.Kind != SceneDrawKind.LayerBegin && reference.Kind != SceneDrawKind.LayerEnd { continue }
      if index >= operations.Count { return false }
      var shape = ValueTuple[uint32, uint32, bool, bool](0u, 0u, false, false)
      if reference.Kind == SceneDrawKind.LayerBegin {
        let layer = frame.Layer(reference.Index)
        shape = ValueTuple[uint32, uint32, bool, bool](
          layer.ExtentWidth, layer.ExtentHeight, NeedsBackdrop(layer), true)
      }
      if !shape.Equals(operations[index]) { return false }
      index++
    }
    return index == operations.Count
  }

  private func RememberLayerShape(frame SceneFrame) {
    pressureBackdropBlurCount = frame.BackdropBlurCount
    let operations = pressureLayerOperations ?? List[ValueTuple[uint32, uint32, bool, bool]]()
    pressureLayerOperations = operations
    operations.Clear()
    for drawIndex in 0 ... frame.DrawRefCount {
      let reference = frame.DrawRefs[drawIndex]
      if reference.Kind == SceneDrawKind.LayerBegin {
        let layer = frame.Layer(reference.Index)
        operations.Add(ValueTuple[uint32, uint32, bool, bool](
          layer.ExtentWidth, layer.ExtentHeight, NeedsBackdrop(layer), true))
      } else if reference.Kind == SceneDrawKind.LayerEnd {
        operations.Add(ValueTuple[uint32, uint32, bool, bool](0u, 0u, false, false))
      }
    }
  }

  internal func LayerExtent(layerIndex int32) VkExtent2D -> layerExtents[layerIndex]

  internal func PreparedLayer(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget? {
    let index = layerReservations[layerIndex * 2 + (backdrop ? 1 : 0)]
    if index < 0 { return nil }
    let target = targets[index]
    if let prepared = target { prepared.ContentExtent = layerExtents[layerIndex] }
    return target
  }

  internal func AcquireLayer(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget {
    let index = layerReservations[layerIndex * 2 + (backdrop ? 1 : 0)]
    if index < 0 || index >= targets.Length || !inFrame[index] {
      throw InvalidOperationException("Vulkan layer reservation is unavailable")
    }
    guard let target = targets[index] else {
      throw InvalidOperationException("Vulkan layer target is unavailable")
    }
    if leased[index] { throw InvalidOperationException("Vulkan layer reservation is already leased") }
    target.RetainedBackdrop = LayerRecord{}
    target.ContentExtent = layerExtents[layerIndex]
    leased[index] = true
    return target
  }

  internal func PreparedEffectScratch(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget? {
    let index = effectScratchReservations[layerIndex * 2 + (backdrop ? 1 : 0)]
    if index < 0 { return nil }
    let target = targets[index]
    if let prepared = target { prepared.ContentExtent = layerExtents[layerIndex] }
    return target
  }

  internal func AcquireEffectScratch(layerIndex int32, backdrop bool = false) VulkanOffscreenLayerTarget {
    let index = effectScratchReservations[layerIndex * 2 + (backdrop ? 1 : 0)]
    if index < 0 || index >= targets.Length || !inFrame[index] {
      throw InvalidOperationException("Vulkan effect scratch reservation is unavailable")
    }
    guard let target = targets[index] else {
      throw InvalidOperationException("Vulkan effect scratch target is unavailable")
    }
    if leased[index] { throw InvalidOperationException("Vulkan effect scratch reservation is already leased") }
    target.RetainedBackdrop = LayerRecord{}
    target.ContentExtent = layerExtents[layerIndex]
    leased[index] = true
    return target
  }

  internal func Acquire(contentWidth uint32, contentHeight uint32, completedSerial uint64,
    reservationIndex * int32 = nil, mandatory bool = false, allowBucketAllocation bool = false) VulkanOffscreenLayerTarget? {
    EnsureOpen()
    var width = contentWidth
    var height = contentHeight
    if width == 0u || height == 0u {
      throw ArgumentOutOfRangeException("extent")
    }
    let contentExtent = VkExtent2D{ width: width, height: height }
    if bucketAllocationActive && allowBucketAllocation && !mandatory
      && width <= maximumDimension && height <= maximumDimension
      && width <= uint32.MaxValue - 127u && height <= uint32.MaxValue - 127u {
      width = Math.Min(maximumDimension, (width + 127u) / 128u * 128u)
      height = Math.Min(maximumDimension, (height + 127u) / 128u * 128u)
    }
    requestedWidth = width
    requestedHeight = height
    Collect(completedSerial)
    var reusableIndex int32 = -1
    var reusableArea uint64 = uint64.MaxValue
    var reusableLastUse uint64 = uint64.MaxValue
    var reusableSameCommand bool
    let allowOversizeReuse = allowBucketAllocation && !mandatory && !bucketAllocationActive
    var index int32 = 0
    while index < targets.Length {
      if !leased[index] && !(reservationIndex == nil && reserved[index] && inFrame[index]) {
        if let target = targets[index] {
          if target.RetainedBackdrop.BackdropVersion != 0uL {
            index++
            continue
          }
          let extent = target.Extent
          let sameCommand = inFrame[index]
          let sizeMatches = if allowOversizeReuse {
            extent.width >= width && extent.height >= height
              && extent.width <= width + 128u && extent.height <= height + 128u
          } else {
            extent.width == width && extent.height == height
          }
          if sizeMatches && (sameCommand || target.LastUseSerial <= completedSerial) {
            let area = uint64(extent.width) * uint64(extent.height)
            if reusableIndex < 0 || sameCommand && !reusableSameCommand
              || sameCommand == reusableSameCommand && (area < reusableArea
                || area == reusableArea && target.LastUseSerial < reusableLastUse) {
              reusableIndex = index
              reusableArea = area
              reusableLastUse = target.LastUseSerial
              reusableSameCommand = sameCommand
            }
          }
        }
      }
      index++
    }
    if reusableIndex >= 0 {
      guard let target = targets[reusableIndex] else {
        throw InvalidOperationException("Vulkan layer pool reusable target is unavailable")
      }
      let sameCommand = inFrame[reusableIndex]
      target.ContentExtent = contentExtent
      leased[reusableIndex] = true
      if reservationIndex != nil { reservationIndex[0] = reusableIndex }
      if !sameCommand {
        inFrame[reusableIndex] = true
        target.BeginLease()
      }
      RecordReuse(target, sameCommand)
      PublishStats()
      return target
    }
    if uint64(width) > uint64.MaxValue / 4uL {
      RecordFailure(uint64(width), uint64(height))
      throw OverflowException("Vulkan layer target byte size overflow")
    }
    let rowBytes = uint64(width) * 4uL
    if uint64(height) > uint64.MaxValue / rowBytes {
      RecordFailure(uint64(width), uint64(height))
      throw OverflowException("Vulkan layer target byte size overflow")
    }
    let estimatedBytes = rowBytes * uint64(height)
    index = FindEmptySlot()
    if index < 0 {
      EnsureTargetCapacity(targets.Length + 1)
      index = FindEmptySlot()
    }
    if index < 0 {
      throw InvalidOperationException("Vulkan layer pool metadata growth failed")
    }
    var target VulkanOffscreenLayerTarget? = nil
    if !mandatory {
      allocator.BeginCacheGrowth()
    }
    try {
      target = VulkanOffscreenLayerTarget(device, dispatch, allocator,
        VkExtent2D{ width: width, height: height }, targetFormat, descriptorSets[index],
        sampler, objectAccounting)
    } catch (pressure VulkanMemoryPressureException) {
      RecordPressure(estimatedBytes, completedSerial)
      if mandatory {
        rethrow
      }
      if width != contentWidth || height != contentHeight {
        return Acquire(contentWidth, contentHeight, completedSerial, reservationIndex, mandatory)
      }
      RecordPressureFailure(estimatedBytes, allocator.Headroom(allocator.DeviceLocalHeap))
      RecordFailure(estimatedBytes, residentBytes)
      return nil
    } catch (error Exception) {
      RecordFailure(estimatedBytes, uint64(index))
      rethrow
    } finally {
      if !mandatory {
        allocator.EndCacheGrowth()
      }
    }
    let created = target
    allocator.Track(created.Allocation!!, this, index)
    targets[index] = created
    leased[index] = true
    if reservationIndex != nil { reservationIndex[0] = index }
    inFrame[index] = true
    residentBytes = residentBytes + created.Bytes
    created.BeginLease()
    created.ContentExtent = contentExtent
    RecordCreate(created)
    PublishStats()
    return created
  }

  internal func FindBackdrop(record LayerRecord, source bool = false, acquire bool = false) VulkanOffscreenLayerTarget? {
    for index in 0 ... targets.Length {
      guard let target = targets[index] else { continue }
      let cached = target.RetainedBackdrop
      if target.RetainedBackdropSource != source { continue }
      if cached.BackdropVersion == 0uL || cached.BackdropVersion != record.BackdropVersion
        || cached.OffscreenTargetId.LogicalId != record.OffscreenTargetId.LogicalId
        || cached.OriginX != record.OriginX || cached.OriginY != record.OriginY
        || cached.ExtentWidth != record.ExtentWidth || cached.ExtentHeight != record.ExtentHeight { continue }
      if acquire {
        leased[index] = true
        inFrame[index] = true
        target.BeginLease()
      }
      return target
    }
    return nil
  }

  internal func AcquirePyramid(
    contentWidth uint32,
    contentHeight uint32,
    completedSerial uint64,
    reserveOnly bool = false,
    mandatory bool = false) VulkanBackdropMipPyramid? {
      EnsureOpen()
      if contentWidth == 0u || contentHeight == 0u {
        throw ArgumentOutOfRangeException("extent")
      }
      let alignW = if contentWidth >= 16u {
        Math.Min(maximumDimension, ((contentWidth + 15u) / 16u) * 16u)
      } else { contentWidth }
      let alignH = if contentHeight >= 16u {
        Math.Min(maximumDimension, ((contentHeight + 15u) / 16u) * 16u)
      } else { contentHeight }
      let contentExtent = VkExtent2D{ width: contentWidth, height: contentHeight }
      requestedWidth = alignW
      requestedHeight = alignH
      Collect(completedSerial)
      var reusableIndex int32 = -1
      var reusableArea uint64 = uint64.MaxValue
      var reusableLastUse uint64 = uint64.MaxValue
      var reusableSameCommand bool
      for i in 0 ... pyramids.Length {
        if pyramidLeased[i] || (reserveOnly && pyramidReserved[i] && pyramidInFrame[i]) { continue }
        guard let target = pyramids[i] else { continue }
        let sameCommand = pyramidInFrame[i]
        if target.RetainedBlurCount > 0 && !sameCommand { continue }
        if target.Extent.width >= alignW && target.Extent.height >= alignH
          && (sameCommand || target.LastUseSerial <= completedSerial) {
          let area = uint64(target.Extent.width) * uint64(target.Extent.height)
          if reusableIndex < 0 || sameCommand && !reusableSameCommand
            || sameCommand == reusableSameCommand && (area < reusableArea
              || area == reusableArea && target.LastUseSerial < reusableLastUse) {
            reusableIndex = i
            reusableArea = area
            reusableLastUse = target.LastUseSerial
            reusableSameCommand = sameCommand
          }
        }
      }
      if reusableIndex >= 0 {
        let target = pyramids[reusableIndex]!!
        let sameCommand = pyramidInFrame[reusableIndex]
        target.ClearRetainedBlurs()
        target.ContentExtent = contentExtent
        pyramidLeased[reusableIndex] = true
        if !sameCommand {
          pyramidInFrame[reusableIndex] = true
          target.BeginLease()
        }
        RecordReuse(target.Extent, sameCommand)
        PublishStats()
        return target
      }
      let estimatedBytes = uint64(alignW) * uint64(alignH) * 6uL
      var emptyIndex = -1
      for i in 0 ... pyramids.Length {
        if pyramids[i] == nil {
          emptyIndex = i
          break
        }
      }
      if emptyIndex < 0 {
        let oldLen = pyramids.Length
        let newLen = oldLen * 2
        let nextP = [newLen]VulkanBackdropMipPyramid?
        let nextL = [newLen]bool
        let nextF = [newLen]bool
        let nextR = [newLen]bool
        Array.Copy(pyramids, nextP, oldLen)
        Array.Copy(pyramidLeased, nextL, oldLen)
        Array.Copy(pyramidInFrame, nextF, oldLen)
        Array.Copy(pyramidReserved, nextR, oldLen)
        pyramids = nextP
        pyramidLeased = nextL
        pyramidInFrame = nextF
        pyramidReserved = nextR
        emptyIndex = oldLen
      }
      var created VulkanBackdropMipPyramid? = nil
      if !mandatory { allocator.BeginCacheGrowth() }
      try {
        created = VulkanBackdropMipPyramid(
          device,
          dispatch,
          allocator,
          descriptorLayout,
          mipSampledLayout,
          mipStorageLayout,
          sampler,
          VkExtent2D{ width: alignW, height: alignH },
          objectAccounting)
      } catch (pressure VulkanMemoryPressureException) {
        RecordPressure(estimatedBytes, completedSerial)
        if mandatory { rethrow }
        RecordPressureFailure(estimatedBytes, allocator.Headroom(allocator.DeviceLocalHeap))
        if !reserveOnly { RecordFailure(estimatedBytes, residentBytes) }
        return nil
      } catch (error Exception) {
        RecordFailure(estimatedBytes, uint64(emptyIndex))
        rethrow
      } finally {
        if !mandatory { allocator.EndCacheGrowth() }
      }
      let target = created
      allocator.Track(target.Allocation!!, this, PyramidHandleOffset + emptyIndex)
      pyramids[emptyIndex] = target
      pyramidLeased[emptyIndex] = true
      pyramidInFrame[emptyIndex] = true
      residentBytes = residentBytes + target.Bytes
      target.BeginLease()
      target.ContentExtent = contentExtent
      RecordCreate(target.Extent)
      PublishStats()
      return target
    }

  internal func ReleasePyramidForReuse(pyramid VulkanBackdropMipPyramid?) {
    if pyramid == nil { return }
    EnsureOpen()
    for i in 0 ... pyramids.Length {
      if pyramids[i] == pyramid {
        if !pyramidInFrame[i] || !pyramidLeased[i] {
          return
        }
        pyramidLeased[i] = false
        PublishStats()
        return
      }
    }
  }

  internal func FindRetainedBackdropPyramid(blur BackdropBlurRecord, acquire bool = false) VulkanBackdropMipPyramid? {
    for i in 0 ... pyramids.Length {
      guard let pyramid = pyramids[i] else { continue }
      if !pyramid.MatchesRetainedBlur(blur) { continue }
      if acquire {
        if !pyramidInFrame[i] {
          pyramidInFrame[i] = true
          pyramid.BeginLease()
        }
        pyramidLeased[i] = true
      }
      return pyramid
    }
    return nil
  }

  internal func DiscardBackdrops(frame SceneFrame, discardAll bool) {
    for target in targets {
      if target == nil || target.RetainedBackdrop.BackdropVersion == 0uL { continue }
      var retained = false
      for index in 0 ... (discardAll ? 0 : frame.LayerCount) {
        let layer = frame.Layer(index)
        if layer.BackdropVersion != 0uL
          && layer.OffscreenTargetId.LogicalId == target.RetainedBackdrop.OffscreenTargetId.LogicalId
          && layer.BackdropVersion == target.RetainedBackdrop.BackdropVersion
          && layer.OriginX == target.RetainedBackdrop.OriginX
          && layer.OriginY == target.RetainedBackdrop.OriginY
          && layer.ExtentWidth == target.RetainedBackdrop.ExtentWidth
          && layer.ExtentHeight == target.RetainedBackdrop.ExtentHeight {
          retained = true
          break
        }
      }
      if !retained { target.RetainedBackdrop = LayerRecord{} }
    }
    for pyramid in pyramids {
      if pyramid == nil || pyramid.RetainedBlurCount == 0 { continue }
      if discardAll || frame.BackdropBlurCount == 0 || layerResolutionShift > 0 {
        pyramid.ClearRetainedBlurs()
        continue
      }
      var anyRetained = false
      for index in 0 ... frame.BackdropBlurCount {
        if pyramid.MatchesRetainedBlur(frame.BackdropBlurs[index]) {
          anyRetained = true
          break
        }
      }
      if !anyRetained { pyramid.ClearRetainedBlurs() }
    }
  }

  internal func ReleaseForReuse(target VulkanOffscreenLayerTarget) {
    EnsureOpen()
    if target == nil {
      throw ArgumentNullException("target")
    }
    var index int32 = 0
    while index < targets.Length {
      if targets[index] == target {
        if !inFrame[index] || !leased[index] {
          throw InvalidOperationException("Vulkan layer target is not actively leased")
        }
        leased[index] = false
        PublishStats()
        return
      }
      index++
    }
    throw ArgumentException("target", "target")
  }

  internal func Collect(completedSerial uint64, resizing bool = false) {
    using let profile = FrameProfileScope(FrameProfileStage.LayerCollect, resizing)
    EnsureOpen()
    if resizing { lastResizeTicks = Stopwatch.GetTimestamp() }
    let selectedSerial = completedSerial < lastCollectedSerial
    ? lastCollectedSerial : completedSerial
    lastCollectedSerial = selectedSerial
    var index int32 = 0
    while index < targets.Length {
      if !leased[index] && !inFrame[index] {
        if let target = targets[index] {
          if resizing || !bucketAllocationActive && (target.Extent.width != target.ContentExtent.width
            || target.Extent.height != target.ContentExtent.height) {
            target.RetainedBackdrop = LayerRecord{}
          }
          if target.RetainedBackdrop.BackdropVersion != 0uL {
            index++
            continue
          }
          let lastUse = target.LastUseSerial
          let retire = lastUse == 0uL
            || (selectedSerial >= lastUse && selectedSerial - lastUse >= IdleRetirementSerials)
          if retire {
            RetireTarget(index, target)
          }
        }
      }
      index++
    }
    for pIndex in 0 ... pyramids.Length {
      if !pyramidLeased[pIndex] && !pyramidInFrame[pIndex] {
        if let pyramid = pyramids[pIndex] {
          if resizing {
            pyramid.ClearRetainedBlurs()
          }
          if pyramid.RetainedBlurCount > 0 { continue }
          let lastUse = pyramid.LastUseSerial
          let retire = lastUse == 0uL
            || (selectedSerial >= lastUse && selectedSerial - lastUse >= IdleRetirementSerials)
          if retire {
            RetirePyramid(pIndex, pyramid)
          }
        }
      }
    }
    PublishStats()
  }

  internal func MarkSubmitted(submissionSerial uint64) {
    EnsureOpen()
    if submissionSerial == 0uL {
      throw ArgumentOutOfRangeException("submissionSerial")
    }
    var index int32 = 0
    while index < targets.Length {
      if inFrame[index] {
        if let target = targets[index] {
          target.CompleteLease(submissionSerial)
        }
        leased[index] = false
        inFrame[index] = false
      }
      index++
    }
    for pIndex in 0 ... pyramids.Length {
      if pyramidInFrame[pIndex] {
        if let pyramid = pyramids[pIndex] {
          pyramid.CompleteLease(submissionSerial)
        }
        pyramidLeased[pIndex] = false
        pyramidInFrame[pIndex] = false
      }
    }
    PublishStats()
  }

  internal func Abort() {
    if disposed {
      return
    }
    var index int32 = 0
    while index < targets.Length {
      if inFrame[index] {
        if let target = targets[index] {
          target.RestoreLeaseLayout()
          target.RetainedBackdrop = LayerRecord{}
        }
        leased[index] = false
        inFrame[index] = false
      }
      index++
    }
    for pIndex in 0 ... pyramids.Length {
      if pyramidInFrame[pIndex] {
        pyramids[pIndex]?.RestoreLeaseLayout()
        pyramidLeased[pIndex] = false
        pyramidInFrame[pIndex] = false
      }
    }
    PublishStats()
  }

  public func CollectFrameResource(completedSerial uint64) {
    Collect(completedSerial)
  }

  public func DisposeAfterDeviceLoss() {
    AbandonAfterDeviceLoss()
  }

  internal func AbandonAfterDeviceLoss() {
    if disposed {
      return
    }
    var index int32 = 0
    while index < targets.Length {
      if let target = targets[index] {
        target.AbandonAfterDeviceLoss()
        targets[index] = nil
      }
      leased[index] = false
      inFrame[index] = false
      index++
    }
    for pIndex in 0 ... pyramids.Length {
      if let pyramid = pyramids[pIndex] {
        pyramid.AbandonAfterDeviceLoss()
        pyramids[pIndex] = nil
      }
      pyramidLeased[pIndex] = false
      pyramidInFrame[pIndex] = false
    }
    residentBytes = 0uL
    PublishStats()
    if sampler != VkSampler.Null {
      let destroySampler = dispatch.vkDestroySampler
      destroySampler(device, sampler, nil)
      sampler = VkSampler.Null
      if samplerAccounted {
        if let accounting = objectAccounting {
          try { accounting.Release() } catch (cleanup Exception) { }
        }
        samplerAccounted = false
      }
    }
    if descriptorPools.Count > 0 {
      let destroyPool = dispatch.vkDestroyDescriptorPool
      for pool in descriptorPools {
        try { destroyPool(device, pool, nil) } catch (cleanup Exception) { }
      }
      descriptorPools.Clear()
      if let accounting = objectAccounting {
        var poolIndex int32 = 0
        while poolIndex < descriptorPoolCount {
          try { accounting.Release() } catch (cleanup Exception) { }
          poolIndex++
        }
      }
      descriptorPoolCount = 0
    }
    if descriptorSetsAccounted > 0 {
      if let accounting = objectAccounting {
        var descriptorIndex int32 = 0
        while descriptorIndex < descriptorSetsAccounted {
          try { accounting.Release() } catch (cleanup Exception) { }
          descriptorIndex++
        }
      }
      descriptorSetsAccounted = 0
    }
    var abandonedDescriptorIndex int32 = 0
    while abandonedDescriptorIndex < descriptorSets.Length {
      descriptorSets[abandonedDescriptorIndex] = VkDescriptorSet.Null
      abandonedDescriptorIndex++
    }
    disposed = true
  }

  public func Dispose() {
    if disposed {
      return
    }
    Abort()
    var index int32 = 0
    while index < targets.Length {
      if let target = targets[index] {
        target.Dispose()
        targets[index] = nil
      }
      index++
    }
    for pIndex in 0 ... pyramids.Length {
      if let pyramid = pyramids[pIndex] {
        pyramid.Dispose()
        pyramids[pIndex] = nil
      }
    }
    residentBytes = 0uL
    if sampler != VkSampler.Null {
      let destroySampler = dispatch.vkDestroySampler
      destroySampler(device, sampler, nil)
      sampler = VkSampler.Null
      if samplerAccounted {
        if let accounting = objectAccounting { accounting.Release() }
        samplerAccounted = false
      }
    }
    if descriptorPools.Count > 0 {
      let destroyPool = dispatch.vkDestroyDescriptorPool
      for pool in descriptorPools {
        destroyPool(device, pool, nil)
      }
      descriptorPools.Clear()
      if let accounting = objectAccounting {
        var poolIndex int32 = 0
        while poolIndex < descriptorPoolCount {
          accounting.Release()
          poolIndex++
        }
      }
      descriptorPoolCount = 0
    }
    if descriptorSetsAccounted > 0 {
      if let accounting = objectAccounting {
        var descriptorIndex int32 = 0
        while descriptorIndex < descriptorSetsAccounted {
          accounting.Release()
          descriptorIndex++
        }
      }
    }
    descriptorSetsAccounted = 0
    var disposedDescriptorIndex int32 = 0
    while disposedDescriptorIndex < descriptorSets.Length {
      descriptorSets[disposedDescriptorIndex] = VkDescriptorSet.Null
      disposedDescriptorIndex++
    }
    PublishStats()
    disposed = true
  }

  private func EnsureTargetCapacity(required int32) {
    if required <= targets.Length {
      return
    }
    var nextCapacity = targets.Length
    while nextCapacity < required {
      if nextCapacity > Int32.MaxValue / 2 {
        nextCapacity = required
      } else {
        nextCapacity = nextCapacity * 2
      }
    }
    let previousTargets = targets
    let previousLeased = leased
    let previousInFrame = inFrame
    let previousReserved = reserved
    let previousDescriptorSets = descriptorSets
    targets = [nextCapacity]VulkanOffscreenLayerTarget?
    leased = [nextCapacity]bool
    inFrame = [nextCapacity]bool
    reserved = [nextCapacity]bool
    descriptorSets = [nextCapacity]VkDescriptorSet
    Array.Copy(previousTargets, targets, previousTargets.Length)
    Array.Copy(previousLeased, leased, previousLeased.Length)
    Array.Copy(previousInFrame, inFrame, previousInFrame.Length)
    Array.Copy(previousReserved, reserved, previousReserved.Length)
    Array.Copy(previousDescriptorSets, descriptorSets, previousDescriptorSets.Length)
    try {
      CreateDescriptorResources(nextCapacity - previousTargets.Length, previousTargets.Length)
    } catch (error Exception) {
      targets = previousTargets
      leased = previousLeased
      inFrame = previousInFrame
      reserved = previousReserved
      descriptorSets = previousDescriptorSets
      rethrow
    }
  }

  private func CreateDescriptorResources(count int32, destinationOffset int32) {
    if count <= 0 || destinationOffset < 0
      || destinationOffset > descriptorSets.Length - count{
        throw ArgumentOutOfRangeException("count")
      }
    var poolSize = VkDescriptorPoolSize{}
    poolSize._type = VkConstants.VK_DESCRIPTOR_TYPE_COMBINED_IMAGE_SAMPLER
    poolSize.descriptorCount = uint32(count)
    let layouts = [count]VkDescriptorSetLayout
    let createdSets = [count]VkDescriptorSet
    var index int32 = 0
    while index < count {
      layouts[index] = descriptorLayout
      index++
    }
    var creation VulkanDescriptorAllocation
    fixed layoutPointer * VkDescriptorSetLayout = layouts {
      fixed setPointer * VkDescriptorSet = createdSets {
        creation = VulkanDescriptorFactory.CreatePoolAndAllocate(
          device,
          dispatch,
          objectAccounting,
          &poolSize,
          1u,
          layoutPointer,
          uint32(count),
          setPointer)
      }
    }
    descriptorPools.Add(creation.Pool)
    descriptorPoolCount++
    Array.Copy(createdSets, 0, descriptorSets, destinationOffset, count)
    if objectAccounting != nil {
      descriptorSetsAccounted += int32(creation.SetCount)
    }
  }

  private func CreateSampler() VkSampler {
    var samplerInfo = VkSamplerCreateInfo{}
    samplerInfo.sType = VkConstants.VK_STRUCTURE_TYPE_SAMPLER_CREATE_INFO
    samplerInfo.magFilter = VkConstants.VK_FILTER_LINEAR
    samplerInfo.minFilter = VkConstants.VK_FILTER_LINEAR
    samplerInfo.mipmapMode = VkConstants.VK_SAMPLER_MIPMAP_MODE_NEAREST
    samplerInfo.addressModeU = VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE
    samplerInfo.addressModeV = VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE
    samplerInfo.addressModeW = VkConstants.VK_SAMPLER_ADDRESS_MODE_CLAMP_TO_EDGE
    samplerInfo.maxLod = float32(VulkanBackdropMipPyramid.MaxMipLevels)
    samplerInfo.borderColor = VkConstants.VK_BORDER_COLOR_FLOAT_TRANSPARENT_BLACK
    var result VkSampler = VkSampler.Null
    let createSampler = dispatch.vkCreateSampler
    let createResult = createSampler(device, &samplerInfo, nil, &result)
    if createResult != VkConstants.VK_SUCCESS || result == VkSampler.Null {
      throw InvalidOperationException("vkCreateSampler failed for Vulkan layer pool")
    }
    if let accounting = objectAccounting {
      try {
        accounting.Allocate()
        samplerAccounted = true
      } catch (error Exception) {
        let destroySampler = dispatch.vkDestroySampler
        destroySampler(device, result, nil)
        rethrow
      }
    }
    return result
  }

  private func FindEmptySlot() int32 {
    var index int32 = 0
    while index < targets.Length {
      if targets[index] == nil { return index }
      index++
    }
    return -1
  }

  public func EvictionSerial(handle int32) uint64? {
    if handle >= PyramidHandleOffset {
      let idx = handle - PyramidHandleOffset
      guard let pyramid = pyramids[idx] else { return nil }
      return if !pyramidLeased[idx] && !pyramidInFrame[idx] && !pyramidReserved[idx]
        && pyramid.LastUseSerial <= lastCollectedSerial { pyramid.LastUseSerial } else { nil }
    }
    guard let target = targets[handle] else { return nil }
    return if !leased[handle] && !inFrame[handle] && !reserved[handle]
      && target.LastUseSerial <= lastCollectedSerial { target.LastUseSerial } else { nil }
  }

  public func Evict(handle int32) {
    if handle >= PyramidHandleOffset {
      let idx = handle - PyramidHandleOffset
      RetirePyramid(idx, pyramids[idx]!!)
      PublishStats()
      return
    }
    RetireTarget(handle, targets[handle]!!)
    PublishStats()
  }

  internal func RecordLayerPass(value0 uint64, value1 uint64) {
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolPassCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerPass,
        VulkanDiagnosticCategories.FramePlan, value0, value1)
    }
  }

  internal func RecordLayerComposite(value0 uint64, value1 uint64) {
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolCompositeCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerComposite,
        VulkanDiagnosticCategories.FramePlan, value0, value1)
    }
  }

  private func RecordCreate(target VulkanOffscreenLayerTarget) -> RecordCreate(target.Extent)

  private func RecordCreate(extent VkExtent2D) {
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolCreateCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerCreate,
        VulkanDiagnosticCategories.Resource, uint64(extent.width), uint64(extent.height))
    }
  }

  private func RecordReuse(target VulkanOffscreenLayerTarget, sameCommand bool) ->
    RecordReuse(target.Extent, sameCommand)

  private func RecordReuse(extent VkExtent2D, sameCommand bool) {
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolReuseCount)
      let eventId = if sameCommand {
        VulkanDiagnosticEventIds.LayerCommandReuse
      } else {
        VulkanDiagnosticEventIds.LayerReuse
      }
      RecordLayerEvent(current, eventId, VulkanDiagnosticCategories.Resource,
        uint64(extent.width), uint64(extent.height))
    }
  }

  private func RecordPressure(required VkDeviceSize, completedSerial uint64) {
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolPressureEventCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerPressure,
        VulkanDiagnosticCategories.Resource, uint64(required), uint64(residentBytes),
        completionSerial: completedSerial)
    }
  }

  private func RecordPressureFailure(required VkDeviceSize, available VkDeviceSize) {
    lastFailedRequestBytes = required
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolPressureFailureCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerPressure,
        VulkanDiagnosticCategories.Resource, uint64(required), uint64(available), severity: 1uL)
    }
  }

  private func RecordFailure(value0 uint64, value1 uint64) {
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolFailureCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerFailure,
        VulkanDiagnosticCategories.Resource, value0, value1, severity: 1uL)
    }
  }

  private func RetirePyramid(index int32, pyramid VulkanBackdropMipPyramid) {
    let bytes = pyramid.Bytes
    if residentBytes >= bytes {
      residentBytes = residentBytes - bytes
    } else {
      residentBytes = 0uL
    }
    pyramid.Dispose()
    pyramids[index] = nil
    pyramidLeased[index] = false
    pyramidInFrame[index] = false
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolEvictionCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerEvict,
        VulkanDiagnosticCategories.Resource, uint64(PyramidHandleOffset + index), uint64(bytes))
    }
  }

  private func RetireTarget(index int32, target VulkanOffscreenLayerTarget) {
    let bytes = target.Bytes
    if residentBytes >= target.Bytes {
      residentBytes = residentBytes - target.Bytes
    } else {
      residentBytes = 0uL
    }
    target.Dispose()
    targets[index] = nil
    leased[index] = false
    inFrame[index] = false
    if let current = diagnostics {
      current.AddCounter(VulkanCounterId.LayerPoolEvictionCount)
      RecordLayerEvent(current, VulkanDiagnosticEventIds.LayerEvict,
        VulkanDiagnosticCategories.Resource, uint64(index), uint64(bytes))
    }
  }

  private func RecordLayerEvent(current VulkanDiagnostics, eventId uint64, category uint64,
    value0 uint64, value1 uint64, severity uint64 = 0uL, completionSerial uint64 = 0uL) {
      try {
        current.Record(0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, completionSerial, 0uL, 0uL,
          eventId, category, severity, 0, value0, value1, requestedWidth, requestedHeight)
      } catch (cleanup Exception) { }
    }

  private func PublishStats() {
    if let current = diagnostics {
      current.SetLayerPoolStats(uint64(residentBytes), uint64(LiveTargetCount), uint64(LeasedTargetCount),
        uint64(layerResolutionShift))
    }
    if let recorder = FrameRecorder.Current {
      if profileResidentBytes == residentBytes { return }
      profileResidentBytes = residentBytes
      recorder.Publish(FrameTraceRecord{
        Kind: FrameTraceKind.Counter, Ticks: Stopwatch.GetTimestamp() - recorder.Origin,
        Context: FrameProfiler.Current?.Context ?? FrameTraceContext{}, ResourceId: sampler.Raw,
        EventId: VulkanDiagnosticEventIds.LiveMemory, Category: VulkanDiagnosticCategories.Resource,
        Value0: residentBytes, Source: "layer.pool", Name: "resident", Unit: "bytes",
      })
    }
  }

  private func EnsureOpen() {
    if disposed {
      throw ObjectDisposedException("VulkanOffscreenLayerPool")
    }
  }

  deinit{
    Dispose()
  }
}

package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

internal data struct WaylandDmaFormat(FourCC uint32, Modifier uint64) { }
internal data struct WaylandDmaPlane(Offset uint32, Stride uint32) { }

internal unsafe sealed class VulkanStillImage : IDisposable {
  private const TransferDestination uint32 = uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)
  private let gate object = Object()
  private let runtime VulkanSharedLease
  private let buffer VulkanStillBuffer
  private var image VkImage
  private var memory VkDeviceMemory
  private var staging VulkanBufferCreation
  private var initialized bool
  private var uploadStarted bool
  private var uploadInFlight bool
  private var disposed bool
  internal let Width int32
  internal let Height int32
  internal let Format WaylandDmaFormat
  internal prop Planes []WaylandDmaPlane { get -> buffer.Planes }

  private init(runtime VulkanSharedLease, width int32, height int32, format WaylandDmaFormat, buffer VulkanStillBuffer) {
    this.runtime = runtime
    Width = width
    Height = height
    Format = format
    this.buffer = buffer
  }

  shared {
    private var activeUploads int32
    internal prop UploadPending bool { get -> Interlocked.CompareExchange(ref activeUploads, 0, 0) != 0 }

    internal func Supports(runtime VulkanSharedLease) bool ->
      (runtime.Runtime.Dispatch.ExternalMemoryKinds & VkExternalConstants.DmaBuf) != 0u && runtime.Runtime.Dispatch.ForeignQueueFamily

    internal func TryImport(source ImageSource, renderNode string, offered List[WaylandDmaFormat],
      ref nextCandidate int32) VulkanStillImage? {
      guard let runtime = VulkanSharedRuntime.TryAcquire() else { return nil }
      var keepLease = false
      try {
        if !Supports(runtime) || uint32(source.Width) > runtime.Runtime.Facts.MaxImageDimension2D
          || uint32(source.Height) > runtime.Runtime.Facts.MaxImageDimension2D { return nil }
        while nextCandidate < offered.Count {
          let candidate = offered[nextCandidate]
          nextCandidate++
          let format = if candidate.FourCC == VkExternalConstants.DrmFormatAbgr8888 { VkConstants.VK_FORMAT_R8G8B8A8_UNORM }
            else { VkConstants.VK_FORMAT_B8G8R8A8_UNORM }
          if !CanImport(runtime, format, candidate.Modifier, source.Width, source.Height) { continue }
          guard let buffer = VulkanStillBuffer.TryCreate(renderNode, uint32(source.Width), uint32(source.Height), candidate) else {
            continue
          }
          let result = VulkanStillImage(runtime, source.Width, source.Height, candidate, buffer)
          try {
            result.Import(format)
            keepLease = true
            return result
          } catch (_ ExternalException) {
          } finally {
            if !keepLease { result.Destroy() }
          }
        }
        return nil
      } finally {
        if !keepLease { runtime.Release() }
      }
    }

    private func CanImport(runtime VulkanSharedLease, format VkFormat, modifier uint64,
      width int32, height int32) bool {
      let getFormat = runtime.Runtime.InstanceDispatch.vkGetPhysicalDeviceImageFormatProperties2
      if getFormat == nil { return false }
      var tiling = VkPhysicalDeviceImageDrmFormatModifierInfoEXT{
        sType: VkExternalConstants.PhysicalDeviceImageDrmFormatModifierInfo,
        drmFormatModifier: modifier,
        sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE,
      }
      var external = VkPhysicalDeviceExternalImageFormatInfo{
        sType: VkExternalConstants.ExternalImageFormatInfo,
        pNext: *void(&tiling),
        handleType: VkExternalConstants.DmaBuf,
      }
      var properties = VkExternalImageFormatProperties{
        sType: VkExternalConstants.ExternalImageFormatProperties,
      }
      var query = VkPhysicalDeviceImageFormatInfo2{
        sType: VkExternalConstants.PhysicalDeviceImageFormatInfo2,
        pNext: *void(&external),
        format: format,
        imageType: VkConstants.VK_IMAGE_TYPE_2D,
        tiling: VkExternalConstants.DrmFormatModifierTiling,
        usage: TransferDestination,
      }
      var result = VkImageFormatProperties2{
        sType: VkExternalConstants.ImageFormatProperties2,
        pNext: *void(&properties),
      }
      return getFormat(runtime.Runtime.PhysicalDevice, &query, &result) == VkConstants.VK_SUCCESS
        && (properties.externalMemoryProperties.externalMemoryFeatures & VkExternalConstants.ExternalMemoryFeatureImportable) != 0u
        && uint32(width) <= result.maxExtent.width && uint32(height) <= result.maxExtent.height
    }

    private func Check(result VkResult, operation string) {
      if result != VkConstants.VK_SUCCESS { throw ExternalException(operation, int32(result)) }
    }
  }

  private func Import(format VkFormat) {
    let native = runtime.Runtime.Dispatch
    let device = runtime.Runtime.Device
    let planeLayouts = [Planes.Length]VkSubresourceLayout
    for index in 0 ... Planes.Length {
      planeLayouts[index] = VkSubresourceLayout{
        offset: uint64(Planes[index].Offset),
        rowPitch: uint64(Planes[index].Stride),
      }
    }
    var created VkImage
    fixed planePointer *VkSubresourceLayout = planeLayouts {
      var external = VkExternalMemoryImageCreateInfo{
        sType: VkExternalConstants.ExternalMemoryImageCreateInfo,
        handleTypes: VkExternalConstants.DmaBuf,
      }
      var tiling = VkImageDrmFormatModifierExplicitCreateInfoEXT{
        sType: VkExternalConstants.ImageDrmFormatModifierExplicitCreateInfo,
        pNext: *void(&external),
        drmFormatModifier: Format.Modifier,
        drmFormatModifierPlaneCount: uint32(Planes.Length),
        pPlaneLayouts: planePointer,
      }
      let extent = VkExtent3D{width: uint32(Width), height: uint32(Height), depth: 1u}
      var info = VkImageCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
        pNext: *void(&tiling),
        imageType: VkConstants.VK_IMAGE_TYPE_2D,
        format: format,
        extent: extent,
        mipLevels: 1u,
        arrayLayers: 1u,
        samples: VkConstants.VK_SAMPLE_COUNT_1_BIT,
        tiling: VkExternalConstants.DrmFormatModifierTiling,
        usage: TransferDestination,
        sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE,
        initialLayout: VkConstants.VK_IMAGE_LAYOUT_UNDEFINED,
      }
      let createImage = native.vkCreateImage
      Check(createImage(device, &info, nil, &created), "Cannot create the still-image import")
    }
    image = created
    var needs = VkMemoryRequirements2{sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_REQUIREMENTS_2}
    var request = VkImageMemoryRequirementsInfo2{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_REQUIREMENTS_INFO_2,
      image: image,
    }
    let getRequirements = native.vkGetImageMemoryRequirements2
    getRequirements(device, &request, &needs)
    guard let exported = buffer.Export() else { throw ExternalException("Cannot obtain a GBM DMA-BUF") }
    using let fd = exported
    let size = VulkanStillBuffer.ByteSize(fd)
    if size <= 0L || uint64(size) < needs.memoryRequirements.size { throw ExternalException("GBM DMA-BUF is too small") }
    let handle = int32(fd.DangerousGetHandle())
    var properties = VkMemoryFdPropertiesKHR{sType: VkExternalConstants.MemoryFdProperties}
    let getProperties = native.vkGetMemoryFdPropertiesKHR
    Check(getProperties(device, VkExternalConstants.DmaBuf, handle, &properties), "Cannot query the GBM DMA-BUF")
    let available = needs.memoryRequirements.memoryTypeBits & properties.memoryTypeBits
    if available == 0u { throw ExternalException("The GBM DMA-BUF has no compatible memory type") }
    let selection = runtime.Runtime.MemoryAllocator.SelectMemoryType(available, VulkanMemoryPolicy.DeviceLocalRequired)
    var dedicated = VkMemoryDedicatedAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO,
      image: image,
    }
    var imported = VkImportMemoryFdInfoKHR{
      sType: VkExternalConstants.ImportMemoryFdInfo,
      pNext: *void(&dedicated),
      handleType: VkExternalConstants.DmaBuf,
      fd: handle,
    }
    var allocation = VkMemoryAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
      pNext: *void(&imported),
      allocationSize: uint64(size),
      memoryTypeIndex: selection.memoryTypeIndex,
    }
    var allocated VkDeviceMemory
    let allocateMemory = native.vkAllocateMemory
    Check(allocateMemory(device, &allocation, nil, &allocated), "Cannot import the still-image DMA-BUF")
    fd.SetHandleAsInvalid()
    memory = allocated
    var binding = VkBindImageMemoryInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_BIND_IMAGE_MEMORY_INFO,
      image: image,
      memory: memory,
    }
    let bindImage = native.vkBindImageMemory2
    staging = VulkanBufferFactory.CreateMapped(device, native, runtime.Runtime.MemoryAllocator, nil, uint64(Width) * uint64(Height) * 4uL,
      uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT), VulkanMemoryPolicy(
        uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_VISIBLE_BIT) | uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_COHERENT_BIT),
        uint32(VkConstants.VK_MEMORY_PROPERTY_HOST_CACHED_BIT)))
    Check(bindImage(device, 1u, &binding), "Cannot bind the still-image DMA-BUF")
  }

  internal func Export() ExternalNativeHandle? {
    lock (gate) {
      if disposed || !initialized { return nil }
      return buffer.Export()
    }
  }

  internal func StartUpload(source ImageSource) Task[bool] {
    lock (gate) {
      if disposed || uploadStarted || runtime.Disposed || runtime.Runtime.DeviceLost || runtime.Runtime.Terminal {
        return Task.FromResult[bool](false)
      }
      uploadStarted = true
      uploadInFlight = true
      Interlocked.Increment(ref activeUploads)
    }
    return Task.Run[bool](() -> {
      try { return Upload(source) }
      finally {
        lock (gate) {
          uploadInFlight = false
          Monitor.PulseAll(gate)
        }
        Interlocked.Decrement(ref activeUploads)
      }
    })
  }

  private func Upload(source ImageSource) bool {
    try {
      let format = if Format.FourCC == VkExternalConstants.DrmFormatAbgr8888 { VkConstants.VK_FORMAT_R8G8B8A8_UNORM }
        else { VkConstants.VK_FORMAT_B8G8R8A8_UNORM }
      UploadPixels(source, format, VkExtent3D{width: uint32(Width), height: uint32(Height), depth: 1u})
      lock (gate) {
        if !disposed { initialized = true }
      }
      return true
    } catch (_ ExternalException) { return false }
      catch (_ InvalidOperationException) { return false }
  }

  private func UploadPixels(source ImageSource, format VkFormat, extent VkExtent3D) {
    guard let decoded = source.retainImage() else { throw ExternalException("Still image is disposed") }
    try {
      guard let pixels = decoded.Pixels() else { throw ExternalException("Still image has no pixels") }
      let dispatch = runtime.Runtime.Dispatch
      let device = runtime.Runtime.Device
      if pixels.Length != Width * Height * 4 { throw ExternalException("Still image has an invalid pixel length") }
      let target = Span[uint8](staging.Allocation.mapped, pixels.Length)
      if format == VkConstants.VK_FORMAT_R8G8B8A8_UNORM {
        ReadOnlySpan[uint8](pixels).CopyTo(target)
      } else {
        var index = 0
        while index < pixels.Length {
          target[index] = pixels[index + 2]
          target[index + 1] = pixels[index + 1]
          target[index + 2] = pixels[index]
          target[index + 3] = pixels[index + 3]
          index += 4
        }
      }
      var command = VkCommandBuffer.Null
      let commands = VulkanCommandFactory.CreatePoolAndAllocate(device, dispatch, nil, runtime.Runtime.GraphicsFamilyIndex,
        uint32(VkConstants.VK_COMMAND_POOL_CREATE_TRANSIENT_BIT), VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY, 1u, &command)
      try { SubmitUpload(command, staging.Buffer, extent) }
      finally {
        let destroyPool = dispatch.vkDestroyCommandPool
        destroyPool(device, commands.Pool, nil)
      }
    } finally { decoded.Release() }
  }

  private func SubmitUpload(command VkCommandBuffer, stagingBuffer VkBuffer, extent VkExtent3D) {
    let dispatch = runtime.Runtime.Dispatch
    let begin = dispatch.vkBeginCommandBuffer
    var beginInfo = VkCommandBufferBeginInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
      flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
    }
    Check(begin(command, &beginInfo), "Cannot begin still image upload")
    let subresource = VulkanTransitions.ColorSubresourceRange()
    let pipelineBarrier = dispatch.vkCmdPipelineBarrier2
    var acquire = VkImageMemoryBarrier2{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
      dstStageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT,
      dstAccessMask: VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      oldLayout: VkConstants.VK_IMAGE_LAYOUT_UNDEFINED,
      newLayout: VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
      srcQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_FOREIGN_EXT,
      dstQueueFamilyIndex: runtime.Runtime.GraphicsFamilyIndex,
      image: image,
      subresourceRange: subresource,
    }
    var dependency = VkDependencyInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
      imageMemoryBarrierCount: 1u,
      pImageMemoryBarriers: &acquire,
    }
    pipelineBarrier(command, &dependency)
    var region = VkBufferImageCopy{
      imageSubresource: VkImageSubresourceLayers{
        aspectMask: uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT),
        layerCount: 1u,
      },
      imageExtent: extent,
    }
    let copy = dispatch.vkCmdCopyBufferToImage
    copy(command, stagingBuffer, image, VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL, 1u, &region)
    var release = VkImageMemoryBarrier2{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
      srcStageMask: VkConstants.VK_PIPELINE_STAGE_2_ALL_TRANSFER_BIT,
      srcAccessMask: VkConstants.VK_ACCESS_2_TRANSFER_WRITE_BIT,
      oldLayout: VkConstants.VK_IMAGE_LAYOUT_TRANSFER_DST_OPTIMAL,
      newLayout: VkConstants.VK_IMAGE_LAYOUT_GENERAL,
      srcQueueFamilyIndex: runtime.Runtime.GraphicsFamilyIndex,
      dstQueueFamilyIndex: VkConstants.VK_QUEUE_FAMILY_FOREIGN_EXT,
      image: image,
      subresourceRange: subresource,
    }
    dependency.pImageMemoryBarriers = &release
    pipelineBarrier(command, &dependency)
    let end = dispatch.vkEndCommandBuffer
    Check(end(command), "Cannot end still image upload")
    let mailbox = VulkanQueueMailbox(nil)
    mailbox.PrepareSubmit(command, VkSemaphore.Null, VkSemaphore.Null)
    if !mailbox.BeginSubmit() { throw InvalidOperationException("Still-image upload mailbox was not idle") }
    var enqueued = false
    try {
      while !enqueued {
        if Volatile.Read(in disposed) || runtime.Disposed || runtime.Runtime.DeviceLost || runtime.Runtime.Terminal {
          return
        }
        enqueued = runtime.Runtime.EnqueueGraphicsSubmission(mailbox, (serial uint64) -> {})
        if !enqueued { Thread.Sleep(1) }
      }
    } finally {
      if !enqueued { mailbox.CancelSubmit() }
    }
    var submitted VkResult
    while !mailbox.TakeSubmitCompletion(out submitted) { Thread.Sleep(1) }
    mailbox.ResetSubmitCompletion()
    if submitted == VkConstants.VK_ERROR_DEVICE_LOST { runtime.Runtime.MarkDeviceLost() }
    Check(submitted, "Cannot submit still image upload")
    Check(runtime.Runtime.WaitGraphicsSubmission(mailbox.SubmitSerial, uint64.MaxValue), "Still image upload did not complete")
  }

  internal func ReleaseStaging() {
    lock (gate) {
      while uploadInFlight { Monitor.Wait(gate) }
      ReleaseStagingLocked()
    }
  }

  private func ReleaseStagingLocked() {
    if staging.Buffer == VkBuffer.Null { return }
    if !runtime.Disposed && !runtime.Runtime.DeviceLost && !runtime.Runtime.Terminal {
      let destroyBuffer = runtime.Runtime.Dispatch.vkDestroyBuffer
      destroyBuffer(runtime.Runtime.Device, staging.Buffer, nil)
      runtime.Runtime.MemoryAllocator.Release(staging.Allocation)
    }
    staging = VulkanBufferCreation{}
  }

  private func Destroy() {
    ReleaseStagingLocked()
    if !runtime.Disposed && !runtime.Runtime.DeviceLost && !runtime.Runtime.Terminal {
      let dispatch = runtime.Runtime.Dispatch
      let device = runtime.Runtime.Device
      if image != VkImage.Null {
        let destroyImage = dispatch.vkDestroyImage
        destroyImage(device, image, nil)
      }
      if memory != VkDeviceMemory.Null {
        let freeMemory = dispatch.vkFreeMemory
        freeMemory(device, memory, nil)
      }
    }
    image = VkImage.Null
    memory = VkDeviceMemory.Null
    buffer.Dispose()
  }

  public func Dispose() {
    lock (gate) {
      while uploadInFlight { Monitor.Wait(gate) }
      if disposed { return }
      disposed = true
      Destroy()
    }
    if runtime.Runtime.DeviceLost || runtime.Runtime.Terminal {
      runtime.AbandonAfterDeviceLoss()
    } else {
      runtime.Release()
    }
  }
}

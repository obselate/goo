package Goo

import System
import System.Runtime.InteropServices

internal unsafe sealed class VulkanCompositionPresentation : IDisposable {
  internal let Root WindowsCompositionDevice
  internal var Image VkImage
  internal var Semaphore VkSemaphore
  internal let CapacityWidth uint32
  internal let CapacityHeight uint32
  internal var ActiveWidth uint32
  internal var ActiveHeight uint32
  private let runtime VulkanSharedRuntime
  private var memory VkDeviceMemory
  private var texture nint
  private var fence nint
  private var readyValue uint64
  private var nextValue uint64 = 1uL
  private let vsync bool
  private var disposed bool
  private let accounting VulkanObjectAccounting?
  private var accountedObjects int32
  private var verifyDetach bool
  private var detachFailure string?

  private init(active VulkanSharedRuntime, root WindowsCompositionDevice,
    activeWidth uint32, activeHeight uint32, capacityWidth uint32, capacityHeight uint32,
    sync bool, objectAccounting VulkanObjectAccounting?) {
    runtime = active
    Root = root
    ActiveWidth = activeWidth
    ActiveHeight = activeHeight
    CapacityWidth = capacityWidth
    CapacityHeight = capacityHeight
    vsync = sync
    accounting = objectAccounting
    try {
      Create(capacityWidth, capacityHeight)
      if let objects = accounting {
        for index in 0 ... 3 {
          objects.Allocate()
          accountedObjects++
        }
      }
    } catch {
      Dispose()
      rethrow
    }
  }

  shared {
    internal func TryGetDeviceLuid(instanceDispatch VkInstanceDispatch, physicalDevice VkPhysicalDevice) uint64 {
      if physicalDevice == VkPhysicalDevice.Null || instanceDispatch.vkGetPhysicalDeviceProperties2 == nil {
        return 0uL
      }
      var identity = VkPhysicalDeviceIDProperties{ sType: VkExternalConstants.PhysicalDeviceIdProperties }
      var properties = VkPhysicalDeviceProperties2{ sType: VkExternalConstants.PhysicalDeviceProperties2, pNext: *void(&identity) }
      let getProperties = instanceDispatch.vkGetPhysicalDeviceProperties2
      getProperties(physicalDevice, &properties)
      if identity.deviceLUIDValid == 0u { return 0uL }
      var luid uint64
      for index in 0 ... 8 { luid |= uint64(identity.deviceLUID[index]) << (index * 8) }
      return luid
    }

    internal func CanPresent(instanceDispatch VkInstanceDispatch, physicalDevice VkPhysicalDevice) bool {
      if !OperatingSystem.IsWindows() || physicalDevice == VkPhysicalDevice.Null { return false }
      if TryGetDeviceLuid(instanceDispatch, physicalDevice) == 0uL { return false }
      var externalInfo = VkPhysicalDeviceExternalImageFormatInfo{
        sType: VkExternalConstants.ExternalImageFormatInfo,
        handleType: VkExternalConstants.D3D11Texture,
      }
      var queryInfo = VkPhysicalDeviceImageFormatInfo2{
        sType: VkExternalConstants.PhysicalDeviceImageFormatInfo2,
        pNext: *void(&externalInfo),
        format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
        imageType: VkConstants.VK_IMAGE_TYPE_2D,
        tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL,
        usage: uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
          | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT),
      }
      var externalProperties = VkExternalImageFormatProperties{ sType: VkExternalConstants.ExternalImageFormatProperties }
      var imageProperties = VkImageFormatProperties2{
        sType: VkExternalConstants.ImageFormatProperties2,
        pNext: *void(&externalProperties),
      }
      let query = instanceDispatch.vkGetPhysicalDeviceImageFormatProperties2
      if query(physicalDevice, &queryInfo, &imageProperties) != VkConstants.VK_SUCCESS
        || (externalProperties.externalMemoryProperties.externalMemoryFeatures & 4u) == 0u {
        return false
      }
      var semaphoreType = VkSemaphoreTypeCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
        semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
      }
      var semaphoreInfo = VkPhysicalDeviceExternalSemaphoreInfo{
        sType: VkExternalConstants.PhysicalDeviceExternalSemaphoreInfo,
        pNext: *void(&semaphoreType),
        handleType: VkExternalConstants.SemaphoreD3D12Fence,
      }
      var semaphoreProperties = VkExternalSemaphoreProperties{ sType: VkExternalConstants.ExternalSemaphoreProperties }
      let querySemaphore = instanceDispatch.vkGetPhysicalDeviceExternalSemaphoreProperties
      querySemaphore(physicalDevice, &semaphoreInfo, &semaphoreProperties)
      return (semaphoreProperties.externalSemaphoreFeatures & 2u) != 0u
    }

    internal func TryCreate(runtime VulkanSharedRuntime, hwnd nint, extent VkExtent2D,
      vsync bool, previous VulkanCompositionPresentation?,
      accounting VulkanObjectAccounting?) VulkanCompositionPresentation? {
      if !OperatingSystem.IsWindows() || hwnd == nint(0) { return nil }
      let dispatch = runtime.Dispatch
      if (dispatch.ExternalMemoryKinds & VkExternalConstants.D3D11Texture) == 0u
        || (dispatch.ExternalSemaphoreKinds & VkExternalConstants.SemaphoreD3D12Fence) == 0u { return nil }
      let luid = TryGetDeviceLuid(runtime.InstanceDispatch, runtime.PhysicalDevice)
      if luid == 0uL { return nil }
      var externalInfo = VkPhysicalDeviceExternalImageFormatInfo{
        sType: VkExternalConstants.ExternalImageFormatInfo,
        handleType: VkExternalConstants.D3D11Texture,
      }
      var queryInfo = VkPhysicalDeviceImageFormatInfo2{
        sType: VkExternalConstants.PhysicalDeviceImageFormatInfo2,
        pNext: *void(&externalInfo),
        format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
        imageType: VkConstants.VK_IMAGE_TYPE_2D,
        tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL,
        usage: uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
          | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT),
      }
      var externalProperties = VkExternalImageFormatProperties{ sType: VkExternalConstants.ExternalImageFormatProperties }
      var imageProperties = VkImageFormatProperties2{
        sType: VkExternalConstants.ImageFormatProperties2,
        pNext: *void(&externalProperties),
      }
      let query = runtime.InstanceDispatch.vkGetPhysicalDeviceImageFormatProperties2
      if query(runtime.PhysicalDevice, &queryInfo, &imageProperties) != VkConstants.VK_SUCCESS
        || (externalProperties.externalMemoryProperties.externalMemoryFeatures & 4u) == 0u
        || extent.width > imageProperties.maxExtent.width
        || extent.height > imageProperties.maxExtent.height { return nil }
      var semaphoreType = VkSemaphoreTypeCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
        semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
      }
      var semaphoreInfo = VkPhysicalDeviceExternalSemaphoreInfo{
        sType: VkExternalConstants.PhysicalDeviceExternalSemaphoreInfo,
        pNext: *void(&semaphoreType),
        handleType: VkExternalConstants.SemaphoreD3D12Fence,
      }
      var semaphoreProperties = VkExternalSemaphoreProperties{ sType: VkExternalConstants.ExternalSemaphoreProperties }
      let querySemaphore = runtime.InstanceDispatch.vkGetPhysicalDeviceExternalSemaphoreProperties
      querySemaphore(runtime.PhysicalDevice, &semaphoreInfo, &semaphoreProperties)
      if (semaphoreProperties.externalSemaphoreFeatures & 2u) == 0u { return nil }
      try {
        let previousCapacity = if let old = previous {
          VkExtent2D{ width: old.CapacityWidth, height: old.CapacityHeight }
        } else { VkExtent2D{} }
        let resizable = (GetWindowLongPtr(hwnd, -16) & nint(0x00040000)) != nint(0)
        let capacity = ComputeBucketedCapacity(extent, QueryMonitorExtent(hwnd), imageProperties.maxExtent, previousCapacity, resizable)
        var reusable WindowsCompositionDevice? = nil
        if let old = previous {
          if old.Root.Luid == luid && old.Root.Hwnd == hwnd && old.Root.IsHealthy() {
            reusable = old.Root.Retain()
          }
        }
        let root = reusable ?? WindowsCompositionDevice(hwnd, luid)
        return VulkanCompositionPresentation(runtime, root, extent.width, extent.height,
          capacity.width, capacity.height, vsync, accounting)
      } catch (error ExternalException) {
        if error.ErrorCode == int32(VkConstants.VK_ERROR_DEVICE_LOST) {
          runtime.MarkDeviceLost()
          rethrow
        }
        if runtime.Diagnostics != nil || VulkanDiagnostics.Enabled {
          Console.Error.WriteLine("Goo Windows presentation: Vulkan fallback, " + error.Message)
        }
        return nil
      } catch (error InvalidOperationException) {
        if runtime.Diagnostics != nil || VulkanDiagnostics.Enabled {
          Console.Error.WriteLine("Goo Windows presentation: Vulkan fallback, " + error.Message)
        }
        return nil
      } catch (error DllNotFoundException) { return nil }
      catch (error EntryPointNotFoundException) { return nil }
    }

    internal func ComputeBucketedCapacity(requested VkExtent2D, monitor VkExtent2D,
      maxExtent VkExtent2D, previous VkExtent2D, resizable bool = true) VkExtent2D {
      let maxWidth = if maxExtent.width == 0u { requested.width } else { maxExtent.width }
      let maxHeight = if maxExtent.height == 0u { requested.height } else { maxExtent.height }
      if !resizable {
        return VkExtent2D{
          width: Math.Min(maxWidth, requested.width),
          height: Math.Min(maxHeight, requested.height),
        }
      }
      let monitorFloorW = Math.Min(4096u, monitor.width)
      let monitorFloorH = Math.Min(4096u, monitor.height)
      let hasMonitor = monitor.width > 0u && monitor.height > 0u
      let retainedW = if hasMonitor { 0u } else { previous.width }
      let retainedH = if hasMonitor { 0u } else { previous.height }
      let baseW = Math.Max(requested.width, Math.Max(monitorFloorW, retainedW))
      let baseH = Math.Max(requested.height, Math.Max(monitorFloorH, retainedH))
      let bucketW = RoundUpBucket(baseW, maxWidth)
      let bucketH = RoundUpBucket(baseH, maxHeight)
      return VkExtent2D{
        width: Math.Min(maxWidth, Math.Max(requested.width, bucketW)),
        height: Math.Min(maxHeight, Math.Max(requested.height, bucketH)),
      }
    }

    private func RoundUpBucket(value uint32, limit uint32) uint32 {
      if value == 0u { return 0u }
      let rounded = (uint64(value) + 511uL) & ~511uL
      return uint32(Math.Min(uint64(limit), rounded))
    }

    private func QueryMonitorExtent(hwnd nint) VkExtent2D {
      if hwnd == nint(0) { return VkExtent2D{} }
      let monitor = MonitorFromWindow(hwnd, 2u)
      if monitor == nint(0) { return VkExtent2D{} }
      var info = WindowsMonitorInfo{ Size: uint32(Marshal.SizeOf[WindowsMonitorInfo]()) }
      if GetMonitorInfo(monitor, ref info) == 0 { return VkExtent2D{} }
      let width = info.Monitor.Right - info.Monitor.Left
      let height = info.Monitor.Bottom - info.Monitor.Top
      if width <= 0 || height <= 0 { return VkExtent2D{} }
      return VkExtent2D{ width: uint32(width), height: uint32(height) }
    }

    @DllImport("user32.dll", EntryPoint: "GetWindowLongPtrW") private func GetWindowLongPtr(window nint, index int32) nint;
    @DllImport("user32.dll") private func MonitorFromWindow(window nint, flags uint32) nint;
    @DllImport("user32.dll", EntryPoint: "GetMonitorInfoW") private func GetMonitorInfo(monitor nint, ref info WindowsMonitorInfo) int32;

    private func Check(result VkResult, operation string) {
      if result != VkConstants.VK_SUCCESS { throw ExternalException(operation + ": " + result.ToString(), int32(result)) }
    }
  }

  private func Create(width uint32, height uint32) {
    var textureDescription = WindowsCompositionTextureDescription{
      Width: width, Height: height, MipLevels: 1u, ArraySize: 1u, Format: 87,
      SampleCount: 1u, BindFlags: 0x20u, MiscFlags: 0x802u }
    let createTexture = cast[unmanaged[Stdcall](nint, *WindowsCompositionTextureDescription, nint, *nint) -> int32](
      WindowsCompositionDevice.Method(Root.Device, 5))
    WindowsCompositionDevice.Check(createTexture(Root.Device, &textureDescription, nint(0), &texture), "CreateTexture2D")
    let resource = WindowsCompositionDevice.Query(texture, "30961379-4609-4a41-998e-54fe567ee0c1")
    var sharedTexture nint
    try {
      let share = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *nint) -> int32](WindowsCompositionDevice.Method(resource, 13))
      WindowsCompositionDevice.Check(share(resource, nint(0), 0x80000001u, nint(0), &sharedTexture), "CreateSharedHandle(texture)")
      ImportImage(sharedTexture, width, height)
    } finally {
      if sharedTexture != nint(0) { using let handle = ExternalNativeHandle(sharedTexture, true) }
      WindowsCompositionDevice.Release(resource)
    }
    var identifier = Guid("affde9d1-1df7-4bb7-8a34-0f46251dab80")
    let createFence = cast[unmanaged[Stdcall](nint, uint64, uint32, *Guid, *nint) -> int32](WindowsCompositionDevice.Method(Root.Device, 68))
    WindowsCompositionDevice.Check(createFence(Root.Device, 0uL, 2u, &identifier, &fence), "CreateFence")
    var sharedFence nint
    try {
      let share = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *nint) -> int32](WindowsCompositionDevice.Method(fence, 7))
      WindowsCompositionDevice.Check(share(fence, nint(0), 0x10000000u, nint(0), &sharedFence), "CreateSharedHandle(fence)")
      var typeInfo = VkSemaphoreTypeCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
        semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
      }
      var info = VkSemaphoreCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO,
        pNext: *void(&typeInfo),
      }
      let create = runtime.Dispatch.vkCreateSemaphore
      Check(create(runtime.Device, &info, nil, &Semaphore), "Composition semaphore creation failed")
      var importInfo = VkImportSemaphoreWin32HandleInfoKHR{
        sType: VkExternalConstants.ImportSemaphoreWin32HandleInfo,
        semaphore: Semaphore,
        handleType: VkExternalConstants.SemaphoreD3D12Fence,
        handle: sharedFence,
      }
      let importSemaphore = runtime.Dispatch.vkImportSemaphoreWin32HandleKHR
      Check(importSemaphore(runtime.Device, &importInfo), "Composition fence import failed")
    } finally {
      if sharedFence != nint(0) { using let handle = ExternalNativeHandle(sharedFence, true) }
    }
  }

  private func ImportImage(handle nint, width uint32, height uint32) {
    let dispatch = runtime.Dispatch
    var externalInfo = VkExternalMemoryImageCreateInfo{
      sType: VkExternalConstants.ExternalMemoryImageCreateInfo,
      handleTypes: VkExternalConstants.D3D11Texture,
    }
    var imageInfo = VkImageCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO,
      pNext: *void(&externalInfo),
      imageType: VkConstants.VK_IMAGE_TYPE_2D,
      format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
      extent: VkExtent3D{ width: width, height: height, depth: 1u },
      mipLevels: 1u,
      arrayLayers: 1u,
      samples: VkConstants.VK_SAMPLE_COUNT_1_BIT,
      tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL,
      usage: uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT),
      sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE,
    }
    let create = dispatch.vkCreateImage
    Check(create(runtime.Device, &imageInfo, nil, &Image), "Composition image creation failed")
    var requirements = VkMemoryRequirements2{ sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_REQUIREMENTS_2 }
    var requirementsInfo = VkImageMemoryRequirementsInfo2{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_REQUIREMENTS_INFO_2,
      image: Image,
    }
    let getRequirements = dispatch.vkGetImageMemoryRequirements2
    getRequirements(runtime.Device, &requirementsInfo, &requirements)
    var properties = VkMemoryWin32HandlePropertiesKHR{ sType: VkExternalConstants.MemoryWin32HandleProperties }
    let getProperties = dispatch.vkGetMemoryWin32HandlePropertiesKHR
    Check(getProperties(runtime.Device, VkExternalConstants.D3D11Texture, handle, &properties), "Composition memory handle query failed")
    let bits = properties.memoryTypeBits & requirements.memoryRequirements.memoryTypeBits
    if bits == 0u { throw InvalidOperationException("Composition image has no compatible memory type") }
    var memoryType uint32
    while (bits & (1u << int32(memoryType))) == 0u { memoryType++ }
    var dedicated = VkMemoryDedicatedAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO,
      image: Image,
    }
    var importInfo = VkImportMemoryWin32HandleInfoKHR{
      sType: VkExternalConstants.ImportMemoryWin32HandleInfo,
      pNext: *void(&dedicated),
      handleType: VkExternalConstants.D3D11Texture,
      handle: handle,
    }
    var allocation = VkMemoryAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO,
      pNext: *void(&importInfo),
      allocationSize: requirements.memoryRequirements.size,
      memoryTypeIndex: memoryType,
    }
    let allocate = dispatch.vkAllocateMemory
    Check(allocate(runtime.Device, &allocation, nil, &memory), "Composition memory import failed")
    var bindInfo = VkBindImageMemoryInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_BIND_IMAGE_MEMORY_INFO,
      image: Image,
      memory: memory,
    }
    let bind = dispatch.vkBindImageMemory2
    Check(bind(runtime.Device, 1u, &bindInfo), "Composition image binding failed")
  }

  internal func PrepareSubmit(mailbox VulkanQueueMailbox) {
    if nextValue > uint64.MaxValue - 2uL { throw OverflowException("Composition fence value overflow") }
    mailbox.SubmitWaitSemaphore = Semaphore
    mailbox.SubmitWaitValue = readyValue
    mailbox.SubmitHasWait = true
    mailbox.SubmitSignalSemaphore = Semaphore
    mailbox.SubmitHasSignal = true
    mailbox.SubmitSignalValue = nextValue
    nextValue += 2uL
  }

  internal func TryResize(width uint32, height uint32, sync bool) bool {
    if disposed || sync != vsync || width == 0u || height == 0u
      || width > CapacityWidth || height > CapacityHeight {
      return false
    }
    ActiveWidth = width
    ActiveHeight = height
    return true
  }

  internal func Present(value uint64, width uint32, height uint32,
    damage VulkanDamageRegion, partial bool) VkResult ->
    Root.Present(texture, width, height, CapacityWidth, CapacityHeight, damage, partial, vsync, fence, value, out readyValue)

  internal func RecordOwnership(command VkCommandBuffer, family uint32, acquire bool, undefined bool = false) {
    var barrier = VkImageMemoryBarrier2{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
      srcStageMask: if acquire { 0uL } else { VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT },
      srcAccessMask: if acquire { 0uL } else { VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT },
      dstStageMask: if acquire { VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT } else { 0uL },
      dstAccessMask: if acquire { VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT } else { 0uL },
      oldLayout: if acquire { if undefined { VkConstants.VK_IMAGE_LAYOUT_UNDEFINED } else { VkConstants.VK_IMAGE_LAYOUT_GENERAL } }
        else { VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL },
      newLayout: if acquire { VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL } else { VkConstants.VK_IMAGE_LAYOUT_GENERAL },
      srcQueueFamilyIndex: if acquire { VkExternalConstants.QueueFamilyExternal } else { family },
      dstQueueFamilyIndex: if acquire { family } else { VkExternalConstants.QueueFamilyExternal },
      image: Image,
      subresourceRange: VulkanTransitions.ColorSubresourceRange(),
    }
    var dependency = VkDependencyInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_DEPENDENCY_INFO,
      imageMemoryBarrierCount: 1u,
      pImageMemoryBarriers: &barrier,
    }
    let record = runtime.Dispatch.vkCmdPipelineBarrier2
    record(command, &dependency)
  }

  internal func DisposeAfterDeviceLoss() string? {
    verifyDetach = true
    Dispose()
    return detachFailure
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    if readyValue != 0uL && !runtime.DeviceLost {
      var semaphore = Semaphore
      var value = readyValue
      var waitInfo = VkSemaphoreWaitInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_WAIT_INFO,
        semaphoreCount: 1u,
        pSemaphores: &semaphore,
        pValues: &value,
      }
      let wait = runtime.Dispatch.vkWaitSemaphores
      let result = wait(runtime.Device, &waitInfo, uint64.MaxValue)
      if result == VkConstants.VK_ERROR_DEVICE_LOST { runtime.MarkDeviceLost() }
      else { Check(result, "Composition copy retirement failed") }
    }
    if Semaphore != VkSemaphore.Null {
      let destroy = runtime.Dispatch.vkDestroySemaphore
      destroy(runtime.Device, Semaphore, nil)
    }
    if Image != VkImage.Null {
      let destroy = runtime.Dispatch.vkDestroyImage
      destroy(runtime.Device, Image, nil)
    }
    if memory != VkDeviceMemory.Null {
      let free = runtime.Dispatch.vkFreeMemory
      free(runtime.Device, memory, nil)
    }
    WindowsCompositionDevice.Release(fence)
    WindowsCompositionDevice.Release(texture)
    if let objects = accounting {
      for index in 0 ... accountedObjects { objects.Release() }
    }
    if verifyDetach { detachFailure = Root.ReleaseReferenceAfterDeviceLoss() }
    else { Root.ReleaseReference() }
  }
}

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

  private init(
    active VulkanSharedRuntime, root WindowsCompositionDevice,
    activeW uint32, activeH uint32, capW uint32, capH uint32,
    sync bool, objectAccounting VulkanObjectAccounting?) {
    runtime = active
    Root = root
    ActiveWidth = activeW
    ActiveHeight = activeH
    CapacityWidth = capW
    CapacityHeight = capH
    vsync = sync
    accounting = objectAccounting
    try {
      Create(capW, capH)
      if let objects = accounting {
        for _ in 0 ... 3 {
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
    internal func TryGetDeviceLuid(inst VkInstanceDispatch, pd VkPhysicalDevice) uint64 {
      if pd == VkPhysicalDevice.Null || inst.vkGetPhysicalDeviceProperties2 == nil { return 0uL }
      var identity = VkPhysicalDeviceIDProperties{ sType: VkExternalConstants.PhysicalDeviceIdProperties }
      var props = VkPhysicalDeviceProperties2{
        sType: VkExternalConstants.PhysicalDeviceProperties2, pNext: *void(&identity),
      }
      inst.vkGetPhysicalDeviceProperties2(pd, &props)
      if identity.deviceLUIDValid == 0u { return 0uL }
      var luid = 0uL
      for i in 0 ... 8 { luid |= uint64(identity.deviceLUID[i]) << (i * 8) }
      return luid
    }

    private func SupportsExternalPresentation(
      inst VkInstanceDispatch, pd VkPhysicalDevice, out maxExtent VkExtent3D) bool {
      maxExtent = VkExtent3D{}
      var extInfo = VkPhysicalDeviceExternalImageFormatInfo{
        sType: VkExternalConstants.ExternalImageFormatInfo, handleType: VkExternalConstants.D3D11Texture,
      }
      var queryInfo = VkPhysicalDeviceImageFormatInfo2{
        sType: VkExternalConstants.PhysicalDeviceImageFormatInfo2, pNext: *void(&extInfo),
        format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM, imageType: VkConstants.VK_IMAGE_TYPE_2D,
        tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL,
        usage: uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
          | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT),
      }
      var extProps = VkExternalImageFormatProperties{ sType: VkExternalConstants.ExternalImageFormatProperties }
      var imgProps = VkImageFormatProperties2{
        sType: VkExternalConstants.ImageFormatProperties2, pNext: *void(&extProps),
      }
      if inst.vkGetPhysicalDeviceImageFormatProperties2(pd, &queryInfo, &imgProps) != VkConstants.VK_SUCCESS
        || (extProps.externalMemoryProperties.externalMemoryFeatures & 4u) == 0u { return false }
      maxExtent = imgProps.maxExtent
      var semType = VkSemaphoreTypeCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
        semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
      }
      var semInfo = VkPhysicalDeviceExternalSemaphoreInfo{
        sType: VkExternalConstants.PhysicalDeviceExternalSemaphoreInfo,
        pNext: *void(&semType), handleType: VkExternalConstants.SemaphoreD3D12Fence,
      }
      var semProps = VkExternalSemaphoreProperties{ sType: VkExternalConstants.ExternalSemaphoreProperties }
      inst.vkGetPhysicalDeviceExternalSemaphoreProperties(pd, &semInfo, &semProps)
      return (semProps.externalSemaphoreFeatures & 2u) != 0u
    }

    internal func CanPresent(inst VkInstanceDispatch, pd VkPhysicalDevice) bool ->
      OperatingSystem.IsWindows() && pd != VkPhysicalDevice.Null
        && TryGetDeviceLuid(inst, pd) != 0uL && SupportsExternalPresentation(inst, pd, out _)

    internal func TryCreate(
      runtime VulkanSharedRuntime, hwnd nint, extent VkExtent2D, vsync bool, opaque bool,
      previous VulkanCompositionPresentation?,
      accounting VulkanObjectAccounting?) VulkanCompositionPresentation? {
      if !OperatingSystem.IsWindows() || hwnd == nint(0) { return nil }
      let d = runtime.Dispatch
      if (d.ExternalMemoryKinds & VkExternalConstants.D3D11Texture) == 0u
        || (d.ExternalSemaphoreKinds & VkExternalConstants.SemaphoreD3D12Fence) == 0u { return nil }
      let luid = TryGetDeviceLuid(runtime.InstanceDispatch, runtime.PhysicalDevice)
      if luid == 0uL
        || !SupportsExternalPresentation(runtime.InstanceDispatch, runtime.PhysicalDevice, out var maxExt)
        || extent.width > maxExt.width || extent.height > maxExt.height { return nil }
      try {
        let prevCap = previous != nil
          ? VkExtent2D{ width: previous.CapacityWidth, height: previous.CapacityHeight } : VkExtent2D{}
        let resizable = (GetWindowLongPtr(hwnd, -16) & nint(0x00040000)) != nint(0)
        let cap = ComputeBucketedCapacity(extent, QueryMonitorExtent(hwnd), maxExt, prevCap, resizable)
        let reusable = previous != nil && previous.Root.Luid == luid
          && previous.Root.Hwnd == hwnd && previous.Root.Opaque == opaque
          && previous.Root.IsHealthy() ? previous.Root.Retain() : nil
        return VulkanCompositionPresentation(
          runtime, reusable ?? WindowsCompositionDevice(hwnd, luid, opaque),
          extent.width, extent.height, cap.width, cap.height, vsync, accounting)
      } catch (e ExternalException) {
        if e.ErrorCode == int32(VkConstants.VK_ERROR_DEVICE_LOST) {
          runtime.MarkDeviceLost()
          rethrow
        }
        return nil
      } catch (_ InvalidOperationException) { return nil }
      catch (_ DllNotFoundException) { return nil }
      catch (_ EntryPointNotFoundException) { return nil }
    }

    internal func ComputeBucketedCapacity(
      requested VkExtent2D, monitor VkExtent2D, maxExtent VkExtent2D,
      previous VkExtent2D, resizable bool = true) VkExtent2D {
      let maxW = maxExtent.width == 0u ? requested.width : maxExtent.width
      let maxH = maxExtent.height == 0u ? requested.height : maxExtent.height
      if !resizable {
        return VkExtent2D{ width: Math.Min(maxW, requested.width), height: Math.Min(maxH, requested.height) }
      }
      let hasMon = monitor.width > 0u && monitor.height > 0u
      let baseW = Math.Max(requested.width, Math.Max(Math.Min(4096u, monitor.width), hasMon ? 0u : previous.width))
      let baseH = Math.Max(
        requested.height, Math.Max(Math.Min(4096u, monitor.height), hasMon ? 0u : previous.height))
      return VkExtent2D{
        width: Math.Min(maxW, Math.Max(requested.width, RoundUp(baseW, maxW))),
        height: Math.Min(maxH, Math.Max(requested.height, RoundUp(baseH, maxH))),
      }
    }

    private func RoundUp(v uint32, limit uint32) uint32 ->
      v == 0u ? 0u : uint32(Math.Min(uint64(limit), (uint64(v) + 511uL) & ~511uL))

    private func QueryMonitorExtent(hwnd nint) VkExtent2D {
      if hwnd == nint(0) { return VkExtent2D{} }
      let mon = MonitorFromWindow(hwnd, 2u)
      if mon == nint(0) { return VkExtent2D{} }
      var info = WindowsMonitorInfo{ Size: uint32(Marshal.SizeOf[WindowsMonitorInfo]()) }
      if GetMonitorInfo(mon, ref info) == 0 { return VkExtent2D{} }
      let w = info.Monitor.Right - info.Monitor.Left
      let h = info.Monitor.Bottom - info.Monitor.Top
      return w <= 0 || h <= 0 ? VkExtent2D{} : VkExtent2D{ width: uint32(w), height: uint32(h) }
    }

    @DllImport("user32.dll", EntryPoint: "GetWindowLongPtrW")
    private func GetWindowLongPtr(window nint, index int32) nint;
    @DllImport("user32.dll") private func MonitorFromWindow(window nint, flags uint32) nint;
    @DllImport("user32.dll", EntryPoint: "GetMonitorInfoW")
    private func GetMonitorInfo(monitor nint, ref info WindowsMonitorInfo) int32;

    private func Check(r VkResult, op string) {
      if r != VkConstants.VK_SUCCESS { throw ExternalException("$op: $r", int32(r)) }
    }
  }

  // Native code writes to locals here because the garbage collector can move this object.
  private func Create(width uint32, height uint32) {
    var desc = WindowsCompositionTextureDescription{
      Width: width, Height: height, MipLevels: 1u, ArraySize: 1u, Format: 87,
      SampleCount: 1u, BindFlags: 0x20u, MiscFlags: 0x802u,
    }
    let createTex = cast[unmanaged[Stdcall](nint, *WindowsCompositionTextureDescription, nint, *nint) -> int32](
      WindowsCompositionDevice.Method(Root.Device, 5))
    var madeTexture nint
    WindowsCompositionDevice.Check(createTex(Root.Device, &desc, nint(0), &madeTexture), "CreateTexture2D")
    texture = madeTexture
    let res = WindowsCompositionDevice.Query(texture, "30961379-4609-4a41-998e-54fe567ee0c1")
    var sharedTex nint
    try {
      let share = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *nint) -> int32](
        WindowsCompositionDevice.Method(res, 13))
      WindowsCompositionDevice.Check(
        share(res, nint(0), 0x80000001u, nint(0), &sharedTex), "CreateSharedHandle(texture)")
      ImportImage(sharedTex, width, height)
    } finally {
      if sharedTex != nint(0) { using let h = ExternalNativeHandle(sharedTex, true) }
      WindowsCompositionDevice.Release(res)
    }
    var iid = Guid("affde9d1-1df7-4bb7-8a34-0f46251dab80")
    let createFence = cast[unmanaged[Stdcall](nint, uint64, uint32, *Guid, *nint) -> int32](
      WindowsCompositionDevice.Method(Root.Device, 68))
    var madeFence nint
    WindowsCompositionDevice.Check(createFence(Root.Device, 0uL, 2u, &iid, &madeFence), "CreateFence")
    fence = madeFence
    var sharedFence nint
    try {
      let share = cast[unmanaged[Stdcall](nint, nint, uint32, nint, *nint) -> int32](
        WindowsCompositionDevice.Method(fence, 7))
      WindowsCompositionDevice.Check(
        share(fence, nint(0), 0x10000000u, nint(0), &sharedFence), "CreateSharedHandle(fence)")
      var typeInfo = VkSemaphoreTypeCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
        semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
      }
      var info = VkSemaphoreCreateInfo{
        sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO, pNext: *void(&typeInfo),
      }
      var madeSemaphore VkSemaphore
      Check(runtime.Dispatch.vkCreateSemaphore(runtime.Device, &info, nil, &madeSemaphore),
        "Composition semaphore creation failed")
      Semaphore = madeSemaphore
      var importInfo = VkImportSemaphoreWin32HandleInfoKHR{
        sType: VkExternalConstants.ImportSemaphoreWin32HandleInfo, semaphore: Semaphore,
        handleType: VkExternalConstants.SemaphoreD3D12Fence, handle: sharedFence,
      }
      Check(runtime.Dispatch.vkImportSemaphoreWin32HandleKHR(runtime.Device, &importInfo),
        "Composition fence import failed")
    } finally { if sharedFence != nint(0) { using let h = ExternalNativeHandle(sharedFence, true) } }
  }

  private func ImportImage(handle nint, width uint32, height uint32) {
    let d = runtime.Dispatch
    var extInfo = VkExternalMemoryImageCreateInfo{
      sType: VkExternalConstants.ExternalMemoryImageCreateInfo, handleTypes: VkExternalConstants.D3D11Texture,
    }
    var imgInfo = VkImageCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_CREATE_INFO, pNext: *void(&extInfo),
      imageType: VkConstants.VK_IMAGE_TYPE_2D, format: VkConstants.VK_FORMAT_B8G8R8A8_UNORM,
      extent: VkExtent3D{ width: width, height: height, depth: 1u }, mipLevels: 1u, arrayLayers: 1u,
      samples: VkConstants.VK_SAMPLE_COUNT_1_BIT, tiling: VkConstants.VK_IMAGE_TILING_OPTIMAL,
      usage: uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
        | uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT),
      sharingMode: VkConstants.VK_SHARING_MODE_EXCLUSIVE,
    }
    var madeImage VkImage
    Check(d.vkCreateImage(runtime.Device, &imgInfo, nil, &madeImage), "Composition image creation failed")
    Image = madeImage
    var reqs = VkMemoryRequirements2{ sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_REQUIREMENTS_2 }
    var reqsInfo = VkImageMemoryRequirementsInfo2{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_REQUIREMENTS_INFO_2, image: Image,
    }
    d.vkGetImageMemoryRequirements2(runtime.Device, &reqsInfo, &reqs)
    var props = VkMemoryWin32HandlePropertiesKHR{ sType: VkExternalConstants.MemoryWin32HandleProperties }
    Check(d.vkGetMemoryWin32HandlePropertiesKHR(runtime.Device, VkExternalConstants.D3D11Texture, handle, &props),
      "Composition memory handle query failed")
    let bits = props.memoryTypeBits & reqs.memoryRequirements.memoryTypeBits
    vkCheck(bits != 0u, "Composition image has no compatible memory type")
    var memType = 0u
    while (bits & (1u << int32(memType))) == 0u { memType++ }
    var dedicated = VkMemoryDedicatedAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_DEDICATED_ALLOCATE_INFO, image: Image,
    }
    var importInfo = VkImportMemoryWin32HandleInfoKHR{
      sType: VkExternalConstants.ImportMemoryWin32HandleInfo, pNext: *void(&dedicated),
      handleType: VkExternalConstants.D3D11Texture, handle: handle,
    }
    var alloc = VkMemoryAllocateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_MEMORY_ALLOCATE_INFO, pNext: *void(&importInfo),
      allocationSize: reqs.memoryRequirements.size, memoryTypeIndex: memType,
    }
    var madeMemory VkDeviceMemory
    Check(d.vkAllocateMemory(runtime.Device, &alloc, nil, &madeMemory), "Composition memory import failed")
    memory = madeMemory
    var bindInfo = VkBindImageMemoryInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_BIND_IMAGE_MEMORY_INFO, image: Image, memory: memory,
    }
    Check(d.vkBindImageMemory2(runtime.Device, 1u, &bindInfo), "Composition image binding failed")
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
      || width > CapacityWidth || height > CapacityHeight { return false }
    ActiveWidth = width
    ActiveHeight = height
    return true
  }

  internal func Present(
    value uint64, width uint32, height uint32, damage VulkanDamageRegion, partial bool) VkResult ->
    Root.Present(
      texture, width, height, CapacityWidth, CapacityHeight, damage, partial, vsync, fence, value, out readyValue)

  internal func RecordOwnership(command VkCommandBuffer, family uint32, acquire bool, undefined bool = false) {
    let stage = VkConstants.VK_PIPELINE_STAGE_2_COLOR_ATTACHMENT_OUTPUT_BIT
    let acc = VkConstants.VK_ACCESS_2_COLOR_ATTACHMENT_WRITE_BIT
    let col = VkConstants.VK_IMAGE_LAYOUT_COLOR_ATTACHMENT_OPTIMAL
    let gen = VkConstants.VK_IMAGE_LAYOUT_GENERAL
    var b = VkImageMemoryBarrier2{
      sType: VkConstants.VK_STRUCTURE_TYPE_IMAGE_MEMORY_BARRIER_2,
      srcStageMask: acquire ? 0uL : stage, srcAccessMask: acquire ? 0uL : acc,
      dstStageMask: acquire ? stage : 0uL, dstAccessMask: acquire ? acc : 0uL,
      oldLayout: acquire ? (undefined ? VkConstants.VK_IMAGE_LAYOUT_UNDEFINED : gen) : col,
      newLayout: acquire ? col : gen,
      srcQueueFamilyIndex: acquire ? VkExternalConstants.QueueFamilyExternal : family,
      dstQueueFamilyIndex: acquire ? family : VkExternalConstants.QueueFamilyExternal,
      image: Image, subresourceRange: VulkanTransitions.ColorSubresourceRange(),
    }
    vkSubmitImageBarriers(command, runtime.Dispatch, &b, 1u)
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
      let r = vkWaitSem(runtime.Device, runtime.Dispatch, Semaphore, readyValue, uint64.MaxValue)
      if r == VkConstants.VK_ERROR_DEVICE_LOST { runtime.MarkDeviceLost() }
      else { Check(r, "Composition copy retirement failed") }
    }
    if Semaphore != VkSemaphore.Null { runtime.Dispatch.vkDestroySemaphore(runtime.Device, Semaphore, nil) }
    if Image != VkImage.Null { runtime.Dispatch.vkDestroyImage(runtime.Device, Image, nil) }
    if memory != VkDeviceMemory.Null { runtime.Dispatch.vkFreeMemory(runtime.Device, memory, nil) }
    WindowsCompositionDevice.Release(fence)
    WindowsCompositionDevice.Release(texture)
    VulkanImageFactory.ReleaseAccounting(accounting, accountedObjects, false)
    if verifyDetach { detachFailure = Root.ReleaseReferenceAfterDeviceLoss() }
    else { Root.ReleaseReference() }
  }
}

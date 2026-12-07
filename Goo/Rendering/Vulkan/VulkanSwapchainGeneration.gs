package Goo

import System

internal unsafe partial class VulkanSwapchainGeneration : IDisposable {
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let surface VkSurfaceKHR
  private let surfaceFormat VkSurfaceFormatKHR
  private let presentMode VkPresentModeKHR
  private let preTransform VkSurfaceTransformFlagBitsKHR
  private let suboptimalExpected bool
  private var extent VkExtent2D
  private let generation uint64
  private let swapchainMaintenanceEnabled bool
  private let objectAccounting VulkanObjectAccounting?
  private let requestedImageCount uint32
  private let graphicsFamilyIndex uint32
  private let presentFamilyIndex uint32
  private var swapchain VkSwapchainKHR
  private var imageSet VulkanSwapchainImageSet? = nil
  private var disposed bool
  private let imageUsage uint32
  private var profileTraceId string?
  private var profileBaseline int64 = -1L
  private var profileRetired bool
  internal let OpaqueClear bool
  internal let IsTransparent bool
  internal let Composition VulkanCompositionPresentation?
  // Set when acquired images do not retain contents (macOS) so Goo renders into PersistentTarget.
  internal let UsesPersistentTarget bool
  private var persistentTarget VulkanPersistentColorTarget? = nil

  internal func Profile(recorder FrameRecorder, eventId uint64 = 0uL, retired bool = false) {
    if swapchain == VkSwapchainKHR.Null { return }
    let baseline = eventId == 0uL
    if retired { profileRetired = true }
    if baseline && profileTraceId == recorder.TraceId && profileBaseline == recorder.BaselineVersion { return }
    if !baseline && profileTraceId != recorder.TraceId && eventId != VulkanDiagnosticEventIds.SwapchainCreate {
      Profile(recorder)
    }
    profileTraceId = recorder.TraceId
    profileBaseline = recorder.BaselineVersion
    let count = imageSet?.Count ?? 0u
    recorder.Publish(FrameTraceRecord{
      Kind: if baseline { FrameTraceKind.ResourceBaseline } else { FrameTraceKind.ResourceLifecycle },
      Ticks: System.Diagnostics.Stopwatch.GetTimestamp() - recorder.Origin,
      ThreadId: Environment.CurrentManagedThreadId,
      Context: FrameTraceContext{DeviceId: uint64(device), Generation: generation},
      ResourceId: recorder.NativeResource(FrameResourceKind.Swapchain, uint64(device), swapchain.Raw,
        remove: eventId == VulkanDiagnosticEventIds.SwapchainDestroy),
      ResourceKind: int32(FrameResourceKind.Swapchain), ResourceGeneration: generation,
      EventId: if baseline { VulkanDiagnosticEventIds.SwapchainCreate } else { eventId },
      Category: VulkanDiagnosticCategories.Resource, Width: int32(extent.width), Height: int32(extent.height),
      Value0: if count != 0u { uint64(count) } else { nil }, Value1: uint64(surfaceFormat.format),
      PayloadBytes: EstimatedPayloadBytes,
      Source: "swapchain.estimated-payload",
      Validity: if baseline { if profileRetired { "already-retired" } else { "already-live" } } else { "estimated" },
    })
  }

  internal func ProfileRetire() {
    if let recorder = FrameRecorder.Current {
      Profile(recorder, VulkanDiagnosticEventIds.ResourceRetire)
      profileRetired = true
    }
  }

  internal prop Handle VkSwapchainKHR{
    get {
      EnsureUsable()
      return swapchain
    }
  }

  internal prop Generation uint64{
    get {
      EnsureUsable()
      return generation
    }
  }

  internal prop SuboptimalExpected bool{ get -> suboptimalExpected }

  internal prop Extent VkExtent2D{
    get {
      EnsureUsable()
      return extent
    }
  }

  internal prop SurfaceFormat VkSurfaceFormatKHR{
    get {
      EnsureUsable()
      return surfaceFormat
    }
  }

  internal prop PresentMode VkPresentModeKHR{
    get {
      EnsureUsable()
      return presentMode
    }
  }

  internal prop Format VkFormat{
    get {
      EnsureUsable()
      return switch surfaceFormat.format {
        case VkConstants.VK_FORMAT_R8G8B8A8_SRGB: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
        case VkConstants.VK_FORMAT_B8G8R8A8_SRGB: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
        default: surfaceFormat.format
      }
    }
  }

  internal prop SupportsTransferSource bool{
    get -> UsesPersistentTarget || (imageUsage & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)) != 0u
  }

  internal prop ImageCount uint32{
    get -> RequireImageSet().Count
  }

  internal prop EstimatedPayloadBytes uint64? {
    get {
      if let comp = Composition {
        return uint64(comp.CapacityWidth) * uint64(comp.CapacityHeight) * 4uL * 4uL
      }
      let count = imageSet?.Count ?? 0u
      if count == 0u { return nil }
      if surfaceFormat.format != VkConstants.VK_FORMAT_R8G8B8A8_SRGB
        && surfaceFormat.format != VkConstants.VK_FORMAT_B8G8R8A8_SRGB
        && surfaceFormat.format != VkConstants.VK_FORMAT_R8G8B8A8_UNORM
        && surfaceFormat.format != VkConstants.VK_FORMAT_B8G8R8A8_UNORM { return nil }
      return uint64(extent.width) * uint64(extent.height) * 4uL * uint64(count)
    }
  }

  internal prop PresentFenceEnabled bool{
    get -> RequireImageSet().PresentFenceEnabled
  }

  internal func AppliedSceneVersion(index uint32) uint64
  -> RequireImageSet().AppliedSceneVersion(index)

  internal func PendingSceneVersion(index uint32) uint64
  -> RequireImageSet().PendingSceneVersion(index)

  internal func PromoteAcquiredSceneVersion(index uint32) bool
  -> RequireImageSet().PromoteAcquiredSceneVersion(index)

  internal func SetPendingSceneVersion(index uint32, version uint64) {
    RequireImageSet().SetPendingSceneVersion(index, version)
  }

  internal func ResetSceneVersions() {
    RequireImageSet().ResetSceneVersions()
    if let target = persistentTarget { target.SceneVersion = 0uL }
  }

  internal prop PersistentTarget VulkanPersistentColorTarget? { get -> persistentTarget }

  internal func EnsurePersistentTarget(
    allocator VulkanMemoryAllocator,
    memoryOwnerId uint64 = 0uL
  ) VulkanPersistentColorTarget {
    EnsureUsable()
    if let target = persistentTarget { return target }
    let created = VulkanPersistentColorTarget(
      device, dispatch, allocator, objectAccounting, extent, Format, memoryOwnerId
    )
    persistentTarget = created
    return created
  }

  internal func RenderImage(index uint32) VkImage -> persistentTarget?.Image ?? Image(index)

  internal func RenderImageView(index uint32) VkImageView -> persistentTarget?.ImageView ?? ImageView(index)

  internal func TryResizeComposition(width int32, height int32, requestedVsync bool) bool {
    EnsureUsable()
    guard let presenter = Composition else { return false }
    if width <= 0 || height <= 0 || !presenter.TryResize(uint32(width), uint32(height), requestedVsync) {
      return false
    }
    extent = VkExtent2D{ width: uint32(width), height: uint32(height) }
    ResetSceneVersions()
    return true
  }

  internal init(
    nativeDevice VkDevice,
    nativeDispatch VkDeviceDispatch,
    nativeSurface VkSurfaceKHR,
    capabilities VkSurfaceCapabilitiesKHR,
    chosenSurfaceFormat VkSurfaceFormatKHR,
    chosenPresentMode VkPresentModeKHR,
    resolvedExtent VkExtent2D,
    chosenCompositeAlpha VkCompositeAlphaFlagBitsKHR,
    oldSwapchain VkSwapchainKHR,
    generationId uint64,
    enablePresentFence bool,
    nativeObjectAccounting VulkanObjectAccounting?,
    nativeDiagnostics VulkanDiagnostics? = nil,
    opaqueClear bool = false, transparent bool = false, minimumImageCount bool = false,
    nativeGraphicsFamilyIndex uint32 = 0u, nativePresentFamilyIndex uint32 = 0u,
    composition VulkanCompositionPresentation? = nil, persistentPresentation bool = false) {
      if nativeDevice == VkDevice.Null {
        throw ArgumentException("Vulkan device is null", "nativeDevice")
      }
      if nativeSurface == VkSurfaceKHR.Null {
        throw ArgumentException("Vulkan surface is null", "nativeSurface")
      }
      if resolvedExtent.width == 0u || resolvedExtent.height == 0u {
        throw ArgumentOutOfRangeException("resolvedExtent")
      }
      if (capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)) == 0u {
        throw InvalidOperationException("Vulkan surface does not support color attachment swapchain images")
      }
      if (capabilities.supportedCompositeAlpha & uint32(chosenCompositeAlpha)) == 0u {
        throw ArgumentException("Chosen composite alpha is not supported by the Vulkan surface", "chosenCompositeAlpha")
      }
      if capabilities.maxImageCount != 0u && capabilities.maxImageCount < capabilities.minImageCount {
        throw InvalidOperationException("Vulkan surface image count limits are invalid")
      }
      if capabilities.minImageCount == uint32.MaxValue {
        throw InvalidOperationException("Vulkan surface minimum image count cannot be incremented")
      }

      var requestedImageCount = capabilities.minImageCount + (minimumImageCount ? 0u : 1u)
      if capabilities.maxImageCount != 0u && requestedImageCount > capabilities.maxImageCount {
        requestedImageCount = capabilities.maxImageCount
      }
      if requestedImageCount == 0u || requestedImageCount > 2147483647u {
        throw InvalidOperationException("Vulkan surface image count cannot be represented by a managed array")
      }
      if (capabilities.supportedTransforms & uint32(VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR)) == 0u {
        throw InvalidOperationException("Vulkan surface does not support unrotated presentation")
      }

      this.device = nativeDevice
      this.dispatch = nativeDispatch
      this.surface = nativeSurface
      this.surfaceFormat = chosenSurfaceFormat
      this.presentMode = chosenPresentMode
      this.preTransform = VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR
      this.suboptimalExpected = capabilities.currentTransform != VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR
        || (capabilities.currentExtent.width != uint32.MaxValue
          && (resolvedExtent.width != capabilities.currentExtent.width
            || resolvedExtent.height != capabilities.currentExtent.height))
      this.extent = resolvedExtent
      this.generation = generationId
      this.swapchainMaintenanceEnabled = enablePresentFence
      objectAccounting = nativeObjectAccounting
      UsesPersistentTarget = persistentPresentation && composition == nil
        && (capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)) != 0u
      imageUsage = uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
      | if composition != nil { uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT) }
        else { capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT) }
      | if UsesPersistentTarget { uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT) } else { 0u }
      this.requestedImageCount = requestedImageCount
      this.graphicsFamilyIndex = nativeGraphicsFamilyIndex
      this.presentFamilyIndex = nativePresentFamilyIndex
      OpaqueClear = opaqueClear
      IsTransparent = transparent
      Composition = composition
      if let presenter = composition {
        imageSet = VulkanSwapchainImageSet(device, dispatch, VkSwapchainKHR.Null, 1,
          VkConstants.VK_FORMAT_B8G8R8A8_UNORM, false, objectAccounting, presenter.Image)
        return
      }
      Create(chosenPresentMode, chosenCompositeAlpha, oldSwapchain, nativeDiagnostics)
    }

  internal func Image(index uint32) VkImage -> RequireImageSet().Image(index)

  internal func ImageView(index uint32) VkImageView -> RequireImageSet().ImageView(index)

  internal func RenderSemaphore(index uint32) VkSemaphore
  -> RequireImageSet().RenderSemaphore(index)

  internal func PendingPresentFence(index uint32) VkFence
  -> RequireImageSet().PendingPresentFence(index)

  internal func TryPreparePresent(index uint32, out fence VkFence,
    out completedPresentId uint64) VkResult
  -> RequireImageSet().TryPreparePresent(index, out fence, out completedPresentId)

  internal func TryCompletePendingPresent(index uint32, out completedPresentId uint64) VkResult
  -> RequireImageSet().TryCompletePendingPresent(index, out completedPresentId)

  internal func ReconcilePreparedPresent(index uint32, presentAttempted bool) {
    RequireImageSet().ReconcilePreparedPresent(index, presentAttempted)
  }

  internal func MarkPresented(index uint32, result VkResult, presentId uint64) VkResult
  -> RequireImageSet().MarkPresented(index, result, presentId)

  internal func WaitForPresentCompletion(retirement VulkanPresentationRetirement) VkResult
  -> RequireImageSet().WaitForPresentCompletion(retirement)

  internal func PollForPresentCompletion(retirement VulkanPresentationRetirement) VkResult
  -> RequireImageSet().PollForPresentCompletion(retirement)

  internal func CurrentLayout(index uint32) VkImageLayout
  -> RequireImageSet().CurrentLayout(index)

  internal func CommitLayout(index uint32, layout VkImageLayout) {
    RequireImageSet().CommitLayout(index, layout)
  }

  public func Dispose() {
    if disposed {
      return
    }
    if let recorder = FrameRecorder.Current { Profile(recorder, VulkanDiagnosticEventIds.SwapchainDestroy) }
    if let storage = imageSet {
      storage.Dispose()
    }
    disposed = true
    imageSet = nil
    Composition?.Dispose()
    persistentTarget?.Dispose()
    persistentTarget = nil
    if swapchain != VkSwapchainKHR.Null {
      let destroySwapchain = dispatch.vkDestroySwapchainKHR
      destroySwapchain(device, swapchain, nil)
      if let accounting = objectAccounting {
        accounting.Release()
      }
      swapchain = VkSwapchainKHR.Null
    }
  }

  private func EnsureUsable() {
    if disposed {
      throw ObjectDisposedException("VulkanSwapchainGeneration")
    }
  }

  private func RequireImageSet() VulkanSwapchainImageSet {
    EnsureUsable()
    guard let storage = imageSet else {
      throw InvalidOperationException("Vulkan swapchain images are unavailable")
    }
    return storage
  }

  shared {
    internal func ResolveExtent(capabilities VkSurfaceCapabilitiesKHR, desired VkExtent2D,
      preferRequestedExtent bool) VkExtent2D {
      if !preferRequestedExtent && capabilities.currentExtent.width != uint32.MaxValue {
        return capabilities.currentExtent
      }
      var resolved = desired
      if resolved.width < capabilities.minImageExtent.width {
        resolved.width = capabilities.minImageExtent.width
      } else if resolved.width > capabilities.maxImageExtent.width {
        resolved.width = capabilities.maxImageExtent.width
      }
      if resolved.height < capabilities.minImageExtent.height {
        resolved.height = capabilities.minImageExtent.height
      } else if resolved.height > capabilities.maxImageExtent.height {
        resolved.height = capabilities.maxImageExtent.height
      }
      return resolved
    }
  }

  private func Create(
    chosenPresentMode VkPresentModeKHR,
    chosenCompositeAlpha VkCompositeAlphaFlagBitsKHR,
    oldSwapchain VkSwapchainKHR, diagnostics VulkanDiagnostics?) {
      try {
        var createInfo = VkSwapchainCreateInfoKHR{}
        createInfo.sType = VkConstants.VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR
        let viewFormats * VkFormat = stackalloc[2]VkFormat{surfaceFormat.format, Format}
        var formatList = VkImageFormatListCreateInfo{
          sType: 1000147000, viewFormatCount: 2u, pViewFormats: viewFormats }
        if surfaceFormat.format != Format {
          createInfo.flags = 4u
          createInfo.pNext = *void(&formatList)
        }
        createInfo.surface = surface
        createInfo.minImageCount = requestedImageCount
        createInfo.imageFormat = surfaceFormat.format
        createInfo.imageColorSpace = surfaceFormat.colorSpace
        createInfo.imageExtent = extent
        createInfo.imageArrayLayers = 1u
        createInfo.imageUsage = imageUsage
        let queueFamilies * uint32 = stackalloc[2]uint32{graphicsFamilyIndex, presentFamilyIndex}
        if graphicsFamilyIndex != presentFamilyIndex {
          createInfo.imageSharingMode = VkConstants.VK_SHARING_MODE_CONCURRENT
          createInfo.queueFamilyIndexCount = 2u
          createInfo.pQueueFamilyIndices = queueFamilies
        } else {
          createInfo.imageSharingMode = VkConstants.VK_SHARING_MODE_EXCLUSIVE
        }
        createInfo.preTransform = preTransform
        createInfo.compositeAlpha = chosenCompositeAlpha
        createInfo.presentMode = chosenPresentMode
        createInfo.clipped = VkConstants.VK_TRUE
        createInfo.oldSwapchain = oldSwapchain
        let createSwapchain = dispatch.vkCreateSwapchainKHR
        var createdSwapchain VkSwapchainKHR
        let createResult = createSwapchain(device, &createInfo, nil, &createdSwapchain)
        if createResult != VkConstants.VK_SUCCESS || createdSwapchain == VkSwapchainKHR.Null {
          diagnostics?.Record(0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL, 0uL,
            VulkanDiagnosticEventIds.SwapchainCreate, VulkanDiagnosticCategories.Window, 1uL,
            int32(createResult), createdSwapchain.Raw, oldSwapchain.Raw, extent.width, extent.height)
          if let recorder = FrameRecorder.Current {
            recorder.Publish(FrameTraceRecord{Kind: FrameTraceKind.Instant,
              Ticks: System.Diagnostics.Stopwatch.GetTimestamp() - recorder.Origin,
              Context: FrameTraceContext{DeviceId: uint64(device), Generation: generation},
              EventId: VulkanDiagnosticEventIds.SwapchainCreate, Category: VulkanDiagnosticCategories.Window,
              Result: int32(createResult), Value0: createdSwapchain.Raw, Value1: oldSwapchain.Raw,
              Width: int32(extent.width), Height: int32(extent.height), Source: "vkCreateSwapchainKHR"})
          }
          throw System.Runtime.InteropServices.ExternalException(
            "vkCreateSwapchainKHR failed: result=${createResult}, handle=${createdSwapchain}, extent=${extent.width}x${extent.height}, oldSwapchain=${oldSwapchain}",
            int32(createResult))
        }
        swapchain = createdSwapchain
        try {
          if let accounting = objectAccounting {
            accounting.Allocate()
          }
        } catch (error Exception) {
          let destroySwapchain = dispatch.vkDestroySwapchainKHR
          destroySwapchain(device, swapchain, nil)
          swapchain = VkSwapchainKHR.Null
          rethrow
        }

        var queriedImageCount uint32 = 0u
        let getSwapchainImages = dispatch.vkGetSwapchainImagesKHR
        let queryResult = getSwapchainImages(device, swapchain, &queriedImageCount, nil)
        if queryResult != VkConstants.VK_SUCCESS || queriedImageCount == 0u {
          throw InvalidOperationException("Swapchain images are unavailable")
        }
        if queriedImageCount > 2147483647u {
          throw InvalidOperationException("Vulkan swapchain image count changed during enumeration")
        }
        let capacity = int32(queriedImageCount)
        imageSet = VulkanSwapchainImageSet(
          device,
          dispatch,
          swapchain,
          capacity,
          Format,
          swapchainMaintenanceEnabled,
          objectAccounting)
        if let recorder = FrameRecorder.Current { Profile(recorder, VulkanDiagnosticEventIds.SwapchainCreate) }
      } catch (error Exception) {
        Dispose()
        rethrow
      }
    }

}

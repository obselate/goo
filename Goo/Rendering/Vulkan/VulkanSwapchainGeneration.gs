package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices

private struct SwapchainPresentState {
  internal let Fences []VkFence
  internal let Prepared []bool
  internal let Pending []bool
  internal let PresentIds []uint64

  internal init(imageCount int32) {
    Fences = [imageCount]VkFence
    Prepared = [imageCount]bool
    Pending = [imageCount]bool
    PresentIds = [imageCount]uint64
  }
}

internal shared class VulkanPreTransform {
  internal func Select(caps VkSurfaceCapabilitiesKHR) VkSurfaceTransformFlagBitsKHR {
    if !OperatingSystem.IsAndroid() { return VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR }
    let cur = caps.currentTransform
    let supported = (cur == VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR
      || cur == VkConstants.VK_SURFACE_TRANSFORM_ROTATE_90_BIT_KHR
      || cur == VkConstants.VK_SURFACE_TRANSFORM_ROTATE_180_BIT_KHR
      || cur == VkConstants.VK_SURFACE_TRANSFORM_ROTATE_270_BIT_KHR)
      && (caps.supportedTransforms & uint32(cur)) != 0u
    return supported ? cur : VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR
  }

  internal func Code(t VkSurfaceTransformFlagBitsKHR) uint32 -> switch t {
    // Vulkan ROTATE_90 rotates scanout 90 deg CCW from buffer space on Android; pre-rotate CW (code 3).
    case VkConstants.VK_SURFACE_TRANSFORM_ROTATE_90_BIT_KHR: 3u
    case VkConstants.VK_SURFACE_TRANSFORM_ROTATE_180_BIT_KHR: 2u
    case VkConstants.VK_SURFACE_TRANSFORM_ROTATE_270_BIT_KHR: 1u
    default: 0u
  }

  internal func IsQuarterTurn(code uint32) bool -> code == 1u || code == 3u

  internal func SwapExtent(e VkExtent2D, code uint32) VkExtent2D ->
    IsQuarterTurn(code) ? VkExtent2D{ width: e.height, height: e.width } : e

  internal func TransformRect(r VkRect2D, logical VkExtent2D, code uint32) VkRect2D {
    if code == 0u { return r }
    let (lx, ly, lw, lh) = (r.offset.x, r.offset.y, int32(r.extent.width), int32(r.extent.height))
    let (W, H) = (int32(logical.width), int32(logical.height))
    let (px, py, pw, ph) = switch code {
      case 1u: (ly, W - (lx + lw), lh, lw)
      case 2u: (W - (lx + lw), H - (ly + lh), lw, lh)
      default: (H - (ly + lh), lx, lh, lw)
    }
    let phys = SwapExtent(logical, code)
    let cx = Math.Clamp(px, 0, int32(phys.width))
    let cy = Math.Clamp(py, 0, int32(phys.height))
    let cw = Math.Clamp(pw, 0, int32(phys.width) - cx)
    let ch = Math.Clamp(ph, 0, int32(phys.height) - cy)
    return VkRect2D{ offset: VkOffset2D{ x: cx, y: cy }, extent: VkExtent2D{ width: uint32(cw), height: uint32(ch) } }
  }

  internal func TransformDamage(dmg VulkanDamageRegion, logical VkExtent2D, code uint32) VkRect2D ->
    TransformRect(VkRect2D{
      offset: VkOffset2D{ x: dmg.X, y: dmg.Y },
      extent: VkExtent2D{ width: uint32(dmg.Width), height: uint32(dmg.Height) },
    }, logical, code)
}

internal unsafe sealed class VulkanSwapchainGeneration : IDisposable {
  private let device VkDevice
  private let dispatch VkDeviceDispatch
  private let surface VkSurfaceKHR
  private let surfaceFormat VkSurfaceFormatKHR
  private let presentMode VkPresentModeKHR
  private let preTransform VkSurfaceTransformFlagBitsKHR
  private let preTransformCode uint32
  private let suboptimalExpected bool
  private var extent VkExtent2D
  private var swapchainExtent VkExtent2D
  private let generation uint64
  private let accounting VulkanObjectAccounting?
  private let requestedImageCount uint32
  private let graphicsFamily uint32
  private let presentFamily uint32
  private var swapchain VkSwapchainKHR
  private var images []VkImage = Array.Empty[VkImage]()
  private var imageViews []VkImageView = Array.Empty[VkImageView]()
  private var renderSemaphores []VkSemaphore = Array.Empty[VkSemaphore]()
  private var presentState SwapchainPresentState?
  private var imageLayouts []VkImageLayout = Array.Empty[VkImageLayout]()
  private var appliedVersions []uint64 = Array.Empty[uint64]()
  private var pendingVersions []uint64 = Array.Empty[uint64]()
  private var trackedImages int32
  private var disposed bool
  private let imageUsage uint32
  private var profileTraceId string?
  private var profileBaseline int64 = -1L
  private var profileRetired bool
  internal let OpaqueClear bool
  internal let IsTransparent bool
  internal let Composition VulkanCompositionPresentation?
  // The native swapchain a live-resize composition covers. The next native swapchain replaces it.
  internal var Covered VulkanSwapchainGeneration?
  internal let UsesPersistentTarget bool
  private var persistentTarget VulkanPersistentColorTarget? = nil
  private var scrollCache VulkanScrollCache? = nil

  internal init(
    nativeDevice VkDevice, nativeDispatch VkDeviceDispatch, nativeSurface VkSurfaceKHR,
    capabilities VkSurfaceCapabilitiesKHR, chosenSurfaceFormat VkSurfaceFormatKHR,
    chosenPresentMode VkPresentModeKHR, resolvedExtent VkExtent2D,
    chosenCompositeAlpha VkCompositeAlphaFlagBitsKHR, oldSwapchain VkSwapchainKHR,
    generationId uint64, enablePresentFence bool, nativeObjectAccounting VulkanObjectAccounting?,
    nativeDiagnostics VulkanDiagnostics? = nil, opaqueClear bool = false, transparent bool = false,
    minimumImageCount bool = false, nativeGraphicsFamilyIndex uint32 = 0u,
    nativePresentFamilyIndex uint32 = 0u, composition VulkanCompositionPresentation? = nil,
    persistentPresentation bool = false) {
    vkArg(nativeDevice != VkDevice.Null && nativeSurface != VkSurfaceKHR.Null, "Invalid device/surface")
    vkRange(resolvedExtent.width != 0u && resolvedExtent.height != 0u, "resolvedExtent")
    vkCheck((capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)) != 0u
      && (capabilities.supportedTransforms & uint32(VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR)) != 0u
      && (capabilities.maxImageCount == 0u || capabilities.maxImageCount >= capabilities.minImageCount)
      && capabilities.minImageCount != uint32.MaxValue, "Unsupported surface capabilities")
    vkArg((capabilities.supportedCompositeAlpha & uint32(chosenCompositeAlpha)) != 0u, "Unsupported alpha")
    var reqCount = capabilities.minImageCount + (minimumImageCount ? 0u : 1u)
    if capabilities.maxImageCount != 0u && reqCount > capabilities.maxImageCount {
      reqCount = capabilities.maxImageCount
    }
    vkCheck(reqCount != 0u && reqCount <= 2147483647u, "Invalid swapchain image count")
    device = nativeDevice
    dispatch = nativeDispatch
    surface = nativeSurface
    surfaceFormat = chosenSurfaceFormat
    presentMode = chosenPresentMode
    preTransform = composition != nil
      ? VkConstants.VK_SURFACE_TRANSFORM_IDENTITY_BIT_KHR
      : VulkanPreTransform.Select(capabilities)
    preTransformCode = VulkanPreTransform.Code(preTransform)
    extent = resolvedExtent
    swapchainExtent = VulkanPreTransform.SwapExtent(resolvedExtent, preTransformCode)
    suboptimalExpected = capabilities.currentTransform != preTransform
      || (capabilities.currentExtent.width != uint32.MaxValue
        && (swapchainExtent.width != capabilities.currentExtent.width
          || swapchainExtent.height != capabilities.currentExtent.height))
    generation = generationId
    accounting = nativeObjectAccounting
    UsesPersistentTarget = persistentPresentation && composition == nil
      && (capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)) != 0u
    imageUsage = uint32(VkConstants.VK_IMAGE_USAGE_COLOR_ATTACHMENT_BIT)
      | (composition != nil ? uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)
         : (capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)))
      | (composition == nil
         ? (capabilities.supportedUsageFlags & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT))
         : 0u)
    requestedImageCount = reqCount
    graphicsFamily = nativeGraphicsFamilyIndex
    presentFamily = nativePresentFamilyIndex
    OpaqueClear = opaqueClear
    IsTransparent = transparent
    Composition = composition
    try {
      if let presenter = composition {
        InitImageArrays(1, false)
        images[0] = presenter.Image
        CreateImageViews(VkConstants.VK_FORMAT_B8G8R8A8_UNORM, false)
        return
      }
      CreateSwapchain(
        chosenPresentMode, chosenCompositeAlpha, oldSwapchain, enablePresentFence, nativeDiagnostics)
    } catch (_ Exception) {
      vkIgnore(() -> { let _ = DisposeAfterDeviceLoss() })
      rethrow
    }
  }

  private func Usable[T](v T) T {
    EnsureUsable()
    return v
  }

  internal prop Handle VkSwapchainKHR { get -> Usable(swapchain) }
  internal prop Generation uint64 { get -> Usable(generation) }
  internal prop SuboptimalExpected bool { get -> suboptimalExpected }
  internal prop PreTransform VkSurfaceTransformFlagBitsKHR { get -> preTransform }
  internal prop PreTransformCode uint32 { get -> preTransformCode }
  internal prop Extent VkExtent2D { get -> Usable(extent) }
  internal prop SwapchainExtent VkExtent2D { get -> Usable(swapchainExtent) }
  internal prop SurfaceFormat VkSurfaceFormatKHR { get -> Usable(surfaceFormat) }
  internal prop PresentMode VkPresentModeKHR { get -> Usable(presentMode) }
  internal prop PersistentTarget VulkanPersistentColorTarget? { get -> persistentTarget }
  internal prop ScrollCache VulkanScrollCache? { get -> scrollCache }
  internal prop ImageCount uint32 { get -> Usable(uint32(images.Length)) }
  internal prop PresentFenceEnabled bool { get -> Usable(presentState != nil) }

  internal prop Format VkFormat {
    get {
      EnsureUsable()
      return switch surfaceFormat.format {
        case VkConstants.VK_FORMAT_R8G8B8A8_SRGB: VkConstants.VK_FORMAT_R8G8B8A8_UNORM
        case VkConstants.VK_FORMAT_B8G8R8A8_SRGB: VkConstants.VK_FORMAT_B8G8R8A8_UNORM
        default: surfaceFormat.format
      }
    }
  }

  internal prop SupportsTransferSource bool {
    get -> UsesPersistentTarget || (imageUsage & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_SRC_BIT)) != 0u
  }

  internal prop SupportsTransferDestination bool {
    get -> (imageUsage & uint32(VkConstants.VK_IMAGE_USAGE_TRANSFER_DST_BIT)) != 0u
  }

  internal prop EstimatedPayloadBytes uint64? {
    get {
      if let comp = Composition { return uint64(comp.CapacityWidth) * uint64(comp.CapacityHeight) * 16uL }
      let count = uint32(images.Length)
      let f = surfaceFormat.format
      if count == 0u || (f != VkConstants.VK_FORMAT_R8G8B8A8_SRGB && f != VkConstants.VK_FORMAT_B8G8R8A8_SRGB
        && f != VkConstants.VK_FORMAT_R8G8B8A8_UNORM && f != VkConstants.VK_FORMAT_B8G8R8A8_UNORM) {
        return nil
      }
      return uint64(extent.width) * uint64(extent.height) * 4uL * uint64(count)
    }
  }

  internal func Image(index uint32) VkImage -> images[CheckIndex(index)]
  internal func ImageView(index uint32) VkImageView -> imageViews[CheckIndex(index)]
  internal func RenderImage(index uint32) VkImage -> persistentTarget?.Image ?? Image(index)
  internal func RenderImageView(index uint32) VkImageView -> persistentTarget?.ImageView ?? ImageView(index)
  internal func RenderSemaphore(index uint32) VkSemaphore -> renderSemaphores[CheckIndex(index)]
  internal func AppliedSceneVersion(index uint32) uint64 -> appliedVersions[CheckIndex(index)]
  internal func CurrentLayout(index uint32) VkImageLayout -> imageLayouts[CheckIndex(index)]
  internal func CommitLayout(index uint32, layout VkImageLayout) { imageLayouts[CheckIndex(index)] = layout }

  internal func PendingPresentFence(index uint32) VkFence {
    let off = CheckIndex(index)
    return if let present = presentState { present.Fences[off] } else { VkFence.Null }
  }

  internal func PromoteAcquiredSceneVersion(index uint32) bool {
    let off = CheckIndex(index)
    if imageLayouts[off] != VkConstants.VK_IMAGE_LAYOUT_PRESENT_SRC_KHR || pendingVersions[off] == 0uL {
      return false
    }
    appliedVersions[off] = pendingVersions[off]
    pendingVersions[off] = 0uL
    return true
  }

  internal func SetPendingSceneVersion(index uint32, version uint64) {
    let off = CheckIndex(index)
    vkRange(version != 0uL, "version")
    vkCheck(pendingVersions[off] == 0uL, "Swapchain image already has pending scene version")
    pendingVersions[off] = version
  }

  internal func ResetSceneVersions() {
    EnsureUsable()
    Array.Clear(appliedVersions)
    Array.Clear(pendingVersions)
    if let target = persistentTarget { target.SceneVersion = 0uL }
    scrollCache?.Reset()
  }

  internal func EnsureScrollCache(
    allocator VulkanMemoryAllocator, memoryOwnerId uint64 = 0uL) VulkanScrollCache {
    EnsureUsable()
    if let cache = scrollCache { return cache }
    let created = VulkanScrollCache(
      device, dispatch, allocator, accounting, extent, Format, memoryOwnerId, preTransformCode)
    scrollCache = created
    return created
  }

  internal func DisposeScrollCache() {
    scrollCache?.Dispose()
    scrollCache = nil
  }

  internal func EnsurePersistentTarget(
    allocator VulkanMemoryAllocator, memoryOwnerId uint64 = 0uL) VulkanPersistentColorTarget {
    EnsureUsable()
    if let target = persistentTarget { return target }
    let created = VulkanPersistentColorTarget(
      device, dispatch, allocator, accounting, extent, Format, memoryOwnerId)
    persistentTarget = created
    return created
  }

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

  internal func TryCompletePendingPresent(index uint32, out completedPresentId uint64) VkResult {
    let off = CheckIndex(index)
    completedPresentId = 0uL
    guard let present = presentState else { return VkConstants.VK_SUCCESS }
    vkCheck(!present.Prepared[off], "Present fence is still prepared")
    if present.Pending[off] {
      let status = dispatch.vkGetFenceStatus(device, present.Fences[off])
      if status != VkConstants.VK_SUCCESS { return status }
      completedPresentId = present.PresentIds[off]
      present.Pending[off] = false
      present.PresentIds[off] = 0uL
    }
    return VkConstants.VK_SUCCESS
  }

  internal func TryPreparePresent(index uint32, out fence VkFence, out completedPresentId uint64) VkResult {
    fence = VkFence.Null
    let comp = TryCompletePendingPresent(index, out completedPresentId)
    if comp != VkConstants.VK_SUCCESS { return comp }
    guard let present = presentState else { return VkConstants.VK_SUCCESS }
    let off = int32(index)
    fence = present.Fences[off]
    let r = dispatch.vkResetFences(device, 1u, &fence)
    if r == VkConstants.VK_SUCCESS { present.Prepared[off] = true }
    return r
  }

  internal func ReconcilePreparedPresent(index uint32, presentAttempted bool) {
    let off = CheckIndex(index)
    guard let present = presentState else { return }
    if !present.Prepared[off] { return }
    var fence = present.Fences[off]
    let r = presentAttempted
      ? dispatch.vkWaitForFences(device, 1u, &fence, VkConstants.VK_TRUE, VkConstants.VK_WHOLE_SIZE)
      : dispatch.vkResetFences(device, 1u, &fence)
    vkCheck(r == VkConstants.VK_SUCCESS, "Failed reconciling Vulkan present fence: $r")
    present.Prepared[off] = false
    present.Pending[off] = false
    present.PresentIds[off] = 0uL
  }

  internal func MarkPresented(index uint32, result VkResult, presentId uint64) VkResult {
    let off = CheckIndex(index)
    let ok = result == VkConstants.VK_SUCCESS || result == VkConstants.VK_SUBOPTIMAL_KHR
    vkCheck(ok == (presentId != 0uL), "Invalid present id for presentation result")
    guard let present = presentState else { return result }
    vkCheck(present.Prepared[off], "Present fence was not prepared")
    present.Pending[off] = ok
      || result == VkConstants.VK_ERROR_OUT_OF_DATE_KHR || result == VkConstants.VK_ERROR_SURFACE_LOST_KHR
    present.PresentIds[off] = ok ? presentId : 0uL
    present.Prepared[off] = false
    return result
  }

  private func CompletePresentFences(retirement VulkanPresentationRetirement, wait bool) VkResult {
    EnsureUsable()
    guard let present = presentState else { return VkConstants.VK_SUCCESS }
    for i in 0 ... images.Length {
      vkCheck(!present.Prepared[i], "Present fence is prepared but not submitted")
      if !present.Pending[i] { continue }
      var fence = present.Fences[i]
      let r = wait
        ? dispatch.vkWaitForFences(device, 1u, &fence, VkConstants.VK_TRUE, VkConstants.VK_WHOLE_SIZE)
        : dispatch.vkGetFenceStatus(device, fence)
      if r != VkConstants.VK_SUCCESS { return r }
      if present.PresentIds[i] != 0uL { retirement.CompletePresent(present.PresentIds[i]) }
      present.Pending[i] = false
      present.PresentIds[i] = 0uL
    }
    return VkConstants.VK_SUCCESS
  }

  internal func WaitForPresentCompletion(retirement VulkanPresentationRetirement) VkResult ->
    CompletePresentFences(retirement, true)
  internal func PollForPresentCompletion(retirement VulkanPresentationRetirement) VkResult ->
    CompletePresentFences(retirement, false)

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
    let count = uint32(images.Length)
    recorder.Publish(FrameTraceRecord{
      Kind: baseline ? FrameTraceKind.ResourceBaseline : FrameTraceKind.ResourceLifecycle,
      Ticks: System.Diagnostics.Stopwatch.GetTimestamp() - recorder.Origin,
      ThreadId: Environment.CurrentManagedThreadId,
      Context: FrameTraceContext{ DeviceId: uint64(device), Generation: generation },
      ResourceId: recorder.NativeResource(FrameResourceKind.Swapchain, uint64(device), swapchain.Raw,
        remove: eventId == VulkanDiagnosticEventIds.SwapchainDestroy),
      ResourceKind: int32(FrameResourceKind.Swapchain), ResourceGeneration: generation,
      EventId: baseline ? VulkanDiagnosticEventIds.SwapchainCreate : eventId,
      Category: VulkanDiagnosticCategories.Resource,
      Width: int32(extent.width), Height: int32(extent.height),
      Value0: count != 0u ? uint64(count) : nil, Value1: uint64(surfaceFormat.format),
      PayloadBytes: EstimatedPayloadBytes, Source: "swapchain.estimated-payload",
      Validity: baseline ? (profileRetired ? "already-retired" : "already-live") : "estimated",
    })
  }

  internal func ProfileRetire() {
    if let recorder = FrameRecorder.Current {
      Profile(recorder, VulkanDiagnosticEventIds.ResourceRetire)
      profileRetired = true
    }
  }

  private func DisposeCore(afterDeviceLoss bool) string? {
    if disposed {
      return afterDeviceLoss && swapchain != VkSwapchainKHR.Null ? "Swapchain destruction incomplete" : nil
    }
    if !afterDeviceLoss {
      if let present = presentState {
        for i in 0 ... images.Length {
          vkCheck(!present.Prepared[i] && !present.Pending[i], "Present fence is still in use")
        }
      }
    }
    if let recorder = FrameRecorder.Current { Profile(recorder, VulkanDiagnosticEventIds.SwapchainDestroy) }
    disposed = true
    DestroyImageResources(afterDeviceLoss)
    var failure string?
    if let below = Covered {
      Covered = nil
      failure = below.DisposeCore(afterDeviceLoss)
    }
    if let comp = Composition {
      if afterDeviceLoss {
        try { failure = comp.DisposeAfterDeviceLoss() ?? failure } catch (e Exception) { failure = e.Message }
      } else { comp.Dispose() }
    }
    if afterDeviceLoss { persistentTarget?.DisposeAfterDeviceLoss() } else { persistentTarget?.Dispose() }
    persistentTarget = nil
    if afterDeviceLoss { scrollCache?.DisposeAfterDeviceLoss() } else { scrollCache?.Dispose() }
    scrollCache = nil
    if swapchain != VkSwapchainKHR.Null {
      let stale = swapchain
      if afterDeviceLoss {
        try {
          dispatch.vkDestroySwapchainKHR(device, stale, nil)
          swapchain = VkSwapchainKHR.Null
        } catch (e Exception) { return e.Message }
        vkIgnore(() -> accounting?.Release())
      } else {
        dispatch.vkDestroySwapchainKHR(device, stale, nil)
        accounting?.Release()
        swapchain = VkSwapchainKHR.Null
      }
    }
    return failure
  }

  public func Dispose() { let _ = DisposeCore(false) }
  internal func DisposeAfterDeviceLoss() string? -> DisposeCore(true)

  private func InitImageArrays(count int32, enablePresentFence bool) {
    images = [count]VkImage
    imageViews = [count]VkImageView
    renderSemaphores = [count]VkSemaphore
    presentState = enablePresentFence ? SwapchainPresentState(count) : nil
    imageLayouts = [count]VkImageLayout
    appliedVersions = [count]uint64
    pendingVersions = [count]uint64
  }

  private func CreateImageViews(format VkFormat, createSemaphores bool) {
    for i in 0 ... images.Length {
      imageViews[i] = VulkanImageFactory.CreateView(device, dispatch, accounting, images[i],
        VkConstants.VK_IMAGE_VIEW_TYPE_2D, format, uint32(VkConstants.VK_IMAGE_ASPECT_COLOR_BIT), 0u, 1u)
      imageLayouts[i] = VkConstants.VK_IMAGE_LAYOUT_UNDEFINED
      if createSemaphores {
        renderSemaphores[i] = VulkanSynchronizationFactory.CreateSemaphore(device, dispatch, accounting)
      }
      if let present = presentState {
        present.Fences[i] = VulkanSynchronizationFactory.CreateFence(device, dispatch, accounting, 0u)
      }
    }
  }

  private func DestroyImageResources(bestEffort bool) {
    for i in 0 ... renderSemaphores.Length {
      let s = renderSemaphores[i]
      if s == VkSemaphore.Null { continue }
      renderSemaphores[i] = VkSemaphore.Null
      vkTry(bestEffort, () -> dispatch.vkDestroySemaphore(device, s, nil))
      VulkanImageFactory.ReleaseAccounting(accounting, 1, bestEffort)
    }
    if let present = presentState {
      for i in 0 ... present.Fences.Length {
        let f = present.Fences[i]
        if f == VkFence.Null { continue }
        present.Fences[i] = VkFence.Null
        vkTry(bestEffort, () -> dispatch.vkDestroyFence(device, f, nil))
        VulkanImageFactory.ReleaseAccounting(accounting, 1, bestEffort)
      }
    }
    for i in 0 ... imageViews.Length {
      var v = imageViews[i]
      imageViews[i] = VkImageView.Null
      VulkanImageFactory.DestroyImageView(device, dispatch, ref v, accounting, bestEffort)
    }
    let count = trackedImages
    trackedImages = 0
    VulkanImageFactory.ReleaseAccounting(accounting, count, bestEffort)
  }

  private func CreateSwapchain(
    chosenPresentMode VkPresentModeKHR, chosenCompositeAlpha VkCompositeAlphaFlagBitsKHR,
    oldSwapchain VkSwapchainKHR, enablePresentFence bool, diagnostics VulkanDiagnostics?) {
    let viewFormats *VkFormat = stackalloc[2]VkFormat{ surfaceFormat.format, Format }
    var formatList = VkImageFormatListCreateInfo{
      sType: 1000147000, viewFormatCount: 2u, pViewFormats: viewFormats,
    }
    let families *uint32 = stackalloc[2]uint32{ graphicsFamily, presentFamily }
    let concurrent = graphicsFamily != presentFamily
      let shMode = concurrent
        ? VkConstants.VK_SHARING_MODE_CONCURRENT : VkConstants.VK_SHARING_MODE_EXCLUSIVE
      var createInfo = VkSwapchainCreateInfoKHR{
      sType: VkConstants.VK_STRUCTURE_TYPE_SWAPCHAIN_CREATE_INFO_KHR,
      pNext: surfaceFormat.format != Format ? *void(&formatList) : nil,
      flags: surfaceFormat.format != Format ? 4u : 0u,
      surface: surface, minImageCount: requestedImageCount,
      imageFormat: surfaceFormat.format, imageColorSpace: surfaceFormat.colorSpace,
      imageExtent: swapchainExtent, imageArrayLayers: 1u, imageUsage: imageUsage,
      imageSharingMode: shMode,
      queueFamilyIndexCount: concurrent ? 2u : 0u, pQueueFamilyIndices: concurrent ? families : nil,
      preTransform: preTransform,
      compositeAlpha: chosenCompositeAlpha, presentMode: chosenPresentMode,
      clipped: VkConstants.VK_TRUE, oldSwapchain: oldSwapchain,
    }
    var created VkSwapchainKHR
    let r = dispatch.vkCreateSwapchainKHR(device, &createInfo, nil, &created)
    if r != VkConstants.VK_SUCCESS || created == VkSwapchainKHR.Null {
      diagnostics?.RecordSimple(VulkanDiagnosticEventIds.SwapchainCreate, VulkanDiagnosticCategories.Window,
        1uL, int32(r), created.Raw, oldSwapchain.Raw, reqW: extent.width, reqH: extent.height)
      if let rec = FrameRecorder.Current {
        rec.Publish(FrameTraceRecord{
          Kind: FrameTraceKind.Instant, Ticks: System.Diagnostics.Stopwatch.GetTimestamp() - rec.Origin,
          Context: FrameTraceContext{ DeviceId: uint64(device), Generation: generation },
          EventId: VulkanDiagnosticEventIds.SwapchainCreate, Category: VulkanDiagnosticCategories.Window,
          Result: int32(r), Value0: created.Raw, Value1: oldSwapchain.Raw,
          Width: int32(extent.width), Height: int32(extent.height), Source: "vkCreateSwapchainKHR",
        })
      }
      throw ExternalException(
        "vkCreateSwapchainKHR failed: $r, extent=${extent.width}x${extent.height}", int32(r))
    }
    swapchain = created
    try { accounting?.Allocate() } catch (_ Exception) {
      dispatch.vkDestroySwapchainKHR(device, swapchain, nil)
      swapchain = VkSwapchainKHR.Null
      rethrow
    }
    var queried = 0u
    vkCheck(dispatch.vkGetSwapchainImagesKHR(device, swapchain, &queried, nil) == VkConstants.VK_SUCCESS
      && queried != 0u && queried <= 2147483647u, "Swapchain images unavailable")
    InitImageArrays(int32(queried), enablePresentFence)
    var count = uint32(images.Length)
    fixed ptr *VkImage = images {
      vkCheck(dispatch.vkGetSwapchainImagesKHR(device, swapchain, &count, ptr) == VkConstants.VK_SUCCESS
        && count == uint32(images.Length), "Swapchain image enumeration failed")
    }
    while trackedImages < images.Length {
      accounting?.Allocate()
      trackedImages++
    }
    CreateImageViews(Format, true)
    if let rec = FrameRecorder.Current { Profile(rec, VulkanDiagnosticEventIds.SwapchainCreate) }
  }

  private func EnsureUsable() -> ObjectDisposedException.ThrowIf(disposed, "VulkanSwapchainGeneration")

  private func CheckIndex(index uint32) int32 {
    EnsureUsable()
    vkRange(index < uint32(images.Length), "index")
    return int32(index)
  }

  shared {
    internal func ResolveExtent(
      caps VkSurfaceCapabilitiesKHR, desired VkExtent2D, preferRequested bool,
      preTransformCode uint32 = 0u) VkExtent2D {
      if !preferRequested && caps.currentExtent.width != uint32.MaxValue {
        return VulkanPreTransform.SwapExtent(caps.currentExtent, preTransformCode)
      }
      let physDesired = VulkanPreTransform.SwapExtent(desired, preTransformCode)
      let clamped = VkExtent2D{
        width: Math.Clamp(physDesired.width, caps.minImageExtent.width, caps.maxImageExtent.width),
        height: Math.Clamp(physDesired.height, caps.minImageExtent.height, caps.maxImageExtent.height),
      }
      return VulkanPreTransform.SwapExtent(clamped, preTransformCode)
    }
  }
}

internal sealed class VulkanRetiredSwapchainSet {
  private let capacity int32
  private let generations List[VulkanSwapchainGeneration]
  private var releaseFailure string?

  internal init(capacity int32) {
    vkRange(capacity > 0, "capacity")
    this.capacity = capacity
    generations = List[VulkanSwapchainGeneration](capacity)
  }

  internal prop Count int32 { get -> generations.Count }

  internal func Generation(index int32) VulkanSwapchainGeneration {
    vkRange(index >= 0 && index < generations.Count, "index")
    return generations[index]
  }

  internal func Enqueue(generation VulkanSwapchainGeneration, retirement VulkanPresentationRetirement) {
    ArgumentNullException.ThrowIfNull(generation, "generation")
    if generations.Count >= capacity { throw OverflowException("Retired swapchain capacity exceeded") }
    retirement.QueueRetiredGeneration(generation.Generation)
    generations.Add(generation)
    generation.ProfileRetire()
  }

  internal func CollectReady(retirement VulkanPresentationRetirement) {
    while retirement.TryPopRetiredGeneration(out var id) {
      let found = generations.FindIndex((g VulkanSwapchainGeneration) -> g.Generation == id)
      vkCheck(found >= 0, "Retired swapchain generation is missing")
      generations[found].Dispose()
      generations.RemoveAt(found)
    }
  }

  internal func CollectCompleted(index int32, retirement VulkanPresentationRetirement) {
    let gen = Generation(index)
    let id = gen.Generation
    gen.Dispose()
    retirement.RetireGenerationNow(id)
    generations.RemoveAt(index)
  }

  internal func TryWaitAndDisposeNext(retirement VulkanPresentationRetirement, out result VkResult) bool {
    result = VkConstants.VK_SUCCESS
    if generations.Count == 0 { return false }
    let gen = generations[0]
    let id = gen.Generation
    try { result = gen.WaitForPresentCompletion(retirement) } catch (_ Exception) { }
    try { gen.Dispose() } catch (e Exception) { releaseFailure ??= e.Message }
    retirement.RetireGenerationNow(id)
    generations.RemoveAt(0)
    return true
  }

  internal func DisposeAfterDeviceLoss() string? {
    for gen in generations {
      try { releaseFailure ??= gen.DisposeAfterDeviceLoss() }
      catch (e Exception) { releaseFailure ??= e.Message }
    }
    generations.Clear()
    return releaseFailure
  }
}

private struct PresentationRec {
  var Gen uint64
  var PresentId uint64
  var ImageIndex uint32
  var Slot uint32
  var Serial uint64
  var HasCompletion bool
}

private struct RetiredGenRec {
  var Gen uint64
  var AnchorId uint64
  var HasAnchor bool
  var AnchorDone bool
}

internal sealed class VulkanPresentationRetirement {
  private let presentCap int32
  private let retiredCap int32
  private let presentations List[PresentationRec]
  private let completed List[(uint64, uint64)]
  private let retired List[RetiredGenRec]
  private var nextPresentId uint64 = 1uL
  private var newestGen uint64

  internal init(presentationCapacity uint32, retiredGenerationCapacity uint32) {
    vkRange(presentationCapacity != 0u && presentationCapacity <= uint32(Int32.MaxValue)
      && retiredGenerationCapacity != 0u && retiredGenerationCapacity <= uint32(Int32.MaxValue), "capacity")
    presentCap = int32(presentationCapacity)
    retiredCap = int32(retiredGenerationCapacity)
    presentations = List[PresentationRec](presentCap)
    completed = List[(uint64, uint64)](presentCap)
    retired = List[RetiredGenRec](retiredCap)
  }

  internal func RecordPresent(generation uint64, imageIndex uint32) uint64 {
    vkCheck(generation != 0uL && generation >= newestGen, "Invalid presentation generation")
    if nextPresentId == uint64.MaxValue || presentations.Count >= presentCap {
      throw OverflowException("Presentation history capacity exceeded")
    }
    if generation > newestGen {
      newestGen = generation
      var k = completed.Count - 1
      while k >= 0 {
        if completed[k].Item1 < generation { completed.RemoveAt(k) }
        k--
      }
    }
    let id = nextPresentId++
    presentations.Add(PresentationRec{ Gen: generation, PresentId: id, ImageIndex: imageIndex })
    return id
  }

  internal func TryBindPriorSameImageToCompletion(
    generation uint64, imageIndex uint32, completionSlot uint32, completionSerial uint64) bool {
    vkCheck(generation != 0uL && completionSerial != 0uL, "Invalid completion binding")
    for i in 0 ... presentations.Count {
      var r = presentations[i]
      if r.Gen == generation && r.ImageIndex == imageIndex && !r.HasCompletion {
        r.Slot = completionSlot
        r.Serial = completionSerial
        r.HasCompletion = true
        presentations[i] = r
        return true
      }
    }
    return false
  }

  private func HasCompletedPresent(presentId uint64) bool {
    for i in 0 ... completed.Count {
      if completed[i].Item2 == presentId { return true }
    }
    return false
  }

  private func FinishPresent(index int32) {
    let r = presentations[index]
    var isFirst = true
    for p in presentations { if p.Gen == r.Gen && p.PresentId < r.PresentId { isFirst = false } }
    for (g, pid) in completed { if g == r.Gen && pid < r.PresentId { isFirst = false } }
    if isFirst && !HasCompletedPresent(r.PresentId) {
      if completed.Count >= presentCap { throw OverflowException("Completed presentation capacity exceeded") }
      completed.Add((r.Gen, r.PresentId))
    }
    for i in 0 ... retired.Count {
      var e = retired[i]
      if e.HasAnchor && e.AnchorId == r.PresentId {
        e.AnchorDone = true
        retired[i] = e
      }
    }
    presentations.RemoveAt(index)
  }

  internal func CompletePresent(presentId uint64) {
    vkCheck(presentId != 0uL, "Presentation id must be nonzero")
    var idx = -1
    for j in 0 ... presentations.Count {
      if presentations[j].PresentId == presentId {
        idx = j
        break
      }
    }
    vkCheck(idx >= 0, "Unknown Vulkan presentation id")
    FinishPresent(idx)
  }

  internal func CollectCompleted(completionSlot uint32, lastCompletedSerial uint64) int32 {
    var n = 0
    var i = 0
    while i < presentations.Count {
      let r = presentations[i]
      if r.HasCompletion && r.Slot == completionSlot && r.Serial <= lastCompletedSerial {
        FinishPresent(i)
        n++
      } else { i++ }
    }
    return n
  }

  internal func QueueRetiredGeneration(generation uint64) {
    var exists = false
    for j in 0 ... retired.Count {
      if retired[j].Gen == generation {
        exists = true
        break
      }
    }
    vkCheck(generation != 0uL && !exists, "Invalid retired generation")
    if retired.Count >= retiredCap { throw OverflowException("Retired generation capacity exceeded") }
    retired.Add(RetiredGenRec{ Gen: generation })
  }

  internal func AnchorRetiredGenerations(newestGeneration uint64) {
    vkCheck(newestGeneration != 0uL, "Newest generation must be nonzero")
    var first = 0uL
    for r in presentations {
      if r.Gen == newestGeneration && (first == 0uL || r.PresentId < first) { first = r.PresentId }
    }
    for (g, pid) in completed {
      if g == newestGeneration && (first == 0uL || pid < first) { first = pid }
    }
    vkCheck(first != 0uL, "Newest generation has no successful presentation")
    let done = HasCompletedPresent(first)
    for i in 0 ... retired.Count {
      var e = retired[i]
      if !e.HasAnchor {
        vkCheck(e.Gen < newestGeneration, "Retired generation not older than anchor")
        e.AnchorId = first
        e.HasAnchor = true
        e.AnchorDone = done
        retired[i] = e
      }
    }
  }

  internal func DropGen(gen uint64) {
    var i = presentations.Count - 1
    while i >= 0 {
      if presentations[i].Gen == gen { presentations.RemoveAt(i) }
      i--
    }
    var j = completed.Count - 1
    while j >= 0 {
      if completed[j].Item1 == gen { completed.RemoveAt(j) }
      j--
    }
  }

  internal func RetireGenerationNow(generation uint64) {
    var i = -1
    for j in 0 ... retired.Count {
      if retired[j].Gen == generation {
        i = j
        break
      }
    }
    vkCheck(i >= 0, "Retired generation is missing")
    retired.RemoveAt(i)
    DropGen(generation)
  }

  internal func HasReadyRetiredGeneration() bool {
    for j in 0 ... retired.Count {
      if retired[j].HasAnchor && retired[j].AnchorDone { return true }
    }
    return false
  }

  internal func TryPopRetiredGeneration(out generation uint64) bool {
    var i = -1
    for j in 0 ... retired.Count {
      if retired[j].HasAnchor && retired[j].AnchorDone {
        i = j
        break
      }
    }
    if i < 0 {
      generation = 0uL
      return false
    }
    generation = retired[i].Gen
    DropGen(generation)
    retired.RemoveAt(i)
    return true
  }

  internal func ResetAfterDeviceLoss() {
    presentations.Clear()
    completed.Clear()
    retired.Clear()
    nextPresentId = 1uL
    newestGen = 0uL
  }
}

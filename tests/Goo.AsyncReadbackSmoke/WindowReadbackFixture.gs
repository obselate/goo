package Goo

import Hexa.NET.SDL3
import System
import System.Diagnostics
import System.IO
import System.Numerics
import System.Reflection
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks
import System.Text.Json

internal data struct VulkanFrameSubmissionTestSnapshot {
  internal var Slot0Serial uint64
  internal var Slot1Serial uint64
}
internal data struct VulkanGraphicsTimelineTestSnapshot {
  internal var Available bool
  internal var Timeline uint64
  internal var RuntimeGeneration uint64
  internal var LastEnqueuedSerial uint64
  internal var CompletedSerial uint64
  internal var CompletedResult VkResult
  internal var PendingWindowSerial uint64
  internal var ReadbackSerial uint64
  internal var ReadbackPendingReconcile bool
}
internal data struct VulkanWindowFramebufferExtentTestSnapshot {
  internal var Width int32
  internal var Height int32
}
internal data struct WindowNativeDisplayStateForTest {
  internal var DisplayId uint32
  internal var Fullscreen bool
}
internal data struct VulkanPathCompileProbeTestSnapshot {
  internal var PathResourceDeferred bool
  internal var PathClipCount int32
  internal var ClipMaskCount int32
}

@StructLayout(LayoutKind.Sequential)
internal unsafe struct VkQueueWakeSemaphoreSignalInfo {
  var sType int32
  var pNext *void
  var semaphore VkSemaphore
  var value uint64
}

internal partial class VulkanWindowTarget {
  internal prop PresentPrepareForTest bool { get -> queueStage == QueueStagePresentPrepare
    && startupState == VulkanWindowStartupState.None }

  private var initialReplayGateForTest VkSemaphore
  internal prop InitialReplayPendingForTest bool{
    get -> initialImageUploadFrame && queueStage == QueueStagePresentPrepare
  }

  internal func AcquireForTest() {
    BeginFrame()
    if preAcquireReady && !frameBegun {
      if let current = generation { AcquireSwapchainForRender(current) }
    }
  }

  internal func BeginInitialReplaySubmissionForTest() bool {
    BeginFrame()
    if preAcquireReady && !frameBegun {
      if let current = generation { AcquireSwapchainForRender(current) }
    }
    guard let slot = activeFrameSlot, let mailbox = queueMailbox, let active = runtime else { return false }
    var typeInfo = VkSemaphoreTypeCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_TYPE_CREATE_INFO,
      semaphoreType: VkConstants.VK_SEMAPHORE_TYPE_TIMELINE,
    }
    var info = VkSemaphoreCreateInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_SEMAPHORE_CREATE_INFO,
      pNext: *void(&typeInfo),
    }
    let create = dispatch.vkCreateSemaphore
    if create(device, &info, nil, &initialReplayGateForTest) != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Initial replay gate creation failed")
    }
    EndDiagnosticTimestamp(slot, VulkanDiagnosticTimestampStage.Frame)
    let end = dispatch.vkEndCommandBuffer
    if end(slot.CommandBuffer) != VkConstants.VK_SUCCESS
      || slot.PrepareSubmit() != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Initial replay submission preparation failed")
    }
    mailbox.PrepareSubmit(slot.CommandBuffer, slot.SubmitWaitSemaphore, VkSemaphore.Null)
    mailbox.AddExternalWait(initialReplayGateForTest, 1uL, this)
    if !mailbox.BeginSubmit()
      || !active.Runtime.EnqueueGraphicsSubmission(mailbox, validateGraphicsSubmission) {
      throw InvalidOperationException("Initial replay submission was not queued")
    }
    initialImageUploadFrame = true
    frameRenderDeferred = true
    queueStage = QueueStageSubmit
    return true
  }

  internal func ReleaseInitialReplaySubmissionForTest() {
    if initialReplayGateForTest == VkSemaphore.Null { return }
    let signal = ResolveDeviceProc("vkSignalSemaphore") as
      (unmanaged[Cdecl](VkDevice, *VkQueueWakeSemaphoreSignalInfo) -> VkResult)?
    if signal == nil { throw InvalidOperationException("Initial replay gate signal is unavailable") }
    var info = VkQueueWakeSemaphoreSignalInfo{
      sType: 1000207005, semaphore: initialReplayGateForTest, value: 1uL,
    }
    if signal(device, &info) != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Initial replay gate signal failed")
    }
    if let mailbox = queueMailbox {
      if mailbox.SubmitSerial != 0uL {
        runtime?.Runtime.WaitGraphicsSubmission(mailbox.SubmitSerial, VkConstants.VK_WHOLE_SIZE)
      }
    }
    let destroy = dispatch.vkDestroySemaphore
    destroy(device, initialReplayGateForTest, nil)
    initialReplayGateForTest = VkSemaphore.Null
  }

  shared {
    private var nativeSwapchainCreateForTest unmanaged[Cdecl](VkDevice, *VkSwapchainCreateInfoKHR, *VkAllocationCallbacks, *VkSwapchainKHR) -> VkResult
    private var nativeSwapchainDestroyForTest unmanaged[Cdecl](VkDevice, VkSwapchainKHR, *VkAllocationCallbacks) -> void
    private var swapchainCreateAttemptsForTest int32
    private var swapchainOldHandleValidForTest bool
    private var encodedSurfaceFormatForTest VkSurfaceFormatKHR
    private var nativeSurfaceCapabilitiesForTest unmanaged[Cdecl](VkPhysicalDevice, VkSurfaceKHR, *VkSurfaceCapabilitiesKHR) -> VkResult
    private var zeroExtentSurfaceForTest VkSurfaceKHR

    @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
    private func GetZeroSurfaceExtentForTest(physicalDevice VkPhysicalDevice, surface VkSurfaceKHR,
      capabilities *VkSurfaceCapabilitiesKHR) VkResult {
      let query = nativeSurfaceCapabilitiesForTest
      let result = query(physicalDevice, surface, capabilities)
      if result == VkConstants.VK_SUCCESS && surface == zeroExtentSurfaceForTest {
        capabilities[0].currentExtent = VkExtent2D{}
      }
      return result
    }

    @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
    private func GetEncodedSurfaceFormatForTest(physicalDevice VkPhysicalDevice, surface VkSurfaceKHR,
      count *uint32, formats *VkSurfaceFormatKHR) VkResult {
      if formats != nil { formats[0] = encodedSurfaceFormatForTest }
      *count = 1u
      return VkConstants.VK_SUCCESS
    }

    @UnmanagedCallersOnly(CallConvs = []Type{typeof(CallConvCdecl)})
    private func CreateSwapchainForTest(device VkDevice, info *VkSwapchainCreateInfoKHR,
      callbacks *VkAllocationCallbacks, output *VkSwapchainKHR) VkResult {
      swapchainCreateAttemptsForTest++
      let create = nativeSwapchainCreateForTest
      if swapchainCreateAttemptsForTest == 2 || swapchainCreateAttemptsForTest == 3 {
        let oldSwapchain = info[0].oldSwapchain
        swapchainOldHandleValidForTest &= (oldSwapchain != VkSwapchainKHR.Null) == (swapchainCreateAttemptsForTest == 2)
        if swapchainCreateAttemptsForTest == 2 {
          var created VkSwapchainKHR
          let result = create(device, info, callbacks, &created)
          if result != VkConstants.VK_SUCCESS { return result }
          let destroy = nativeSwapchainDestroyForTest
          destroy(device, created, callbacks)
        }
        *output = VkSwapchainKHR.Null
        return if swapchainCreateAttemptsForTest == 2 {
          VkConstants.VK_ERROR_OUT_OF_DATE_KHR
        } else { VkConstants.VK_SUCCESS }
      }
      GC.Collect(GC.MaxGeneration, GCCollectionMode.Forced, true, true)
      return create(device, info, callbacks, output)
    }
  }

  internal func SetZeroSurfaceExtentForTest(value bool) {
    if value {
      nativeSurfaceCapabilitiesForTest = instanceDispatch.vkGetPhysicalDeviceSurfaceCapabilitiesKHR
      zeroExtentSurfaceForTest = surface
      instanceDispatch.vkGetPhysicalDeviceSurfaceCapabilitiesKHR =
        cast[unmanaged[Cdecl](VkPhysicalDevice, VkSurfaceKHR, *VkSurfaceCapabilitiesKHR) -> VkResult](nint(&GetZeroSurfaceExtentForTest))
    } else {
      instanceDispatch.vkGetPhysicalDeviceSurfaceCapabilitiesKHR = nativeSurfaceCapabilitiesForTest
      zeroExtentSurfaceForTest = VkSurfaceKHR.Null
    }
  }

  internal func VerifyZeroExtentRecreateForTest() {
    try {
      if !RecreateSwapchain(framebufferWidth, framebufferHeight) || !recreatePending {
        throw InvalidOperationException("Zero surface extent did not defer swapchain recreation")
      }
    } catch (error ArgumentOutOfRangeException) {
      Console.WriteLine("zero-extent-recreate: current_extent=0x0 exception=" + error.GetType().Name
        + " parameter=" + error.ParamName)
      throw error
    }
  }

  internal func VerifySwapchainCreationRecoveryForTest() {
    let original = dispatch.vkCreateSwapchainKHR
    nativeSwapchainCreateForTest = original
    nativeSwapchainDestroyForTest = dispatch.vkDestroySwapchainKHR
    swapchainCreateAttemptsForTest = 0
    swapchainOldHandleValidForTest = true
    dispatch.vkCreateSwapchainKHR = cast[unmanaged[Cdecl](VkDevice, *VkSwapchainCreateInfoKHR, *VkAllocationCallbacks, *VkSwapchainKHR) -> VkResult](nint(&CreateSwapchainForTest))
    recreatePending = true
    try {
      for attempt in 1 ... 5 {
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5L
        while swapchainCreateAttemptsForTest < attempt && Stopwatch.GetTimestamp() < deadline {
          BeginFrame()
          if preAcquireReady && !frameBegun {
            if let current = generation { AcquireSwapchainForRender(current) }
          }
          if swapchainCreateAttemptsForTest < attempt { Thread.Sleep(1) }
        }
        if swapchainCreateAttemptsForTest != attempt {
          throw InvalidOperationException("Swapchain recreation did not make one attempt per frame")
        }
        if attempt == 2 || attempt == 3 {
          if frameBegun || generation != nil || !recreatePending || !frameFailureRetryable {
            throw InvalidOperationException("Failed swapchain creation did not preserve a retryable window")
          }
        } else {
          if !frameBegun || generation == nil || generation!!.Handle.IsNull || recreatePending {
            throw InvalidOperationException("Swapchain recreation did not recover after compacting GC")
          }
          if AbandonAcquiredFrameForTest() != VkConstants.VK_SUCCESS {
            throw InvalidOperationException("Swapchain recovery fixture could not release its acquired frame")
          }
        }
      }
      if !swapchainOldHandleValidForTest {
        throw InvalidOperationException("Swapchain retry reused a retired old handle")
      }
    } finally {
      dispatch.vkCreateSwapchainKHR = original
      nativeSwapchainCreateForTest = nil
      nativeSwapchainDestroyForTest = nil
    }
    Console.WriteLine("swapchain-recovery: compacting_gc=2 failures=2 attempts=4 retry=ok")
  }

  internal func VerifyEncodedSurfaceForTest() {
    let mutableSupported = deviceFacts.SwapchainMutableFormat
    let formats * VkSurfaceFormatKHR = stackalloc[2]VkSurfaceFormatKHR{
      VkSurfaceFormatKHR{ format: VkConstants.VK_FORMAT_B8G8R8A8_SRGB,
        colorSpace: VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR },
      VkSurfaceFormatKHR{ format: VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
        colorSpace: VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR },
    }
    var selected VkSurfaceFormatKHR
    try {
      deviceFacts.SwapchainMutableFormat = false
      if SelectEncodedFormat(formats, 1u, out selected)
        || !SelectEncodedFormat(formats, 2u, out selected)
        || selected.format != VkConstants.VK_FORMAT_R8G8B8A8_UNORM {
          throw InvalidOperationException("Encoded surface selection did not require an UNORM view")
        }
      deviceFacts.SwapchainMutableFormat = true
      if !SelectEncodedFormat(formats, 1u, out selected)
        || selected.format != VkConstants.VK_FORMAT_B8G8R8A8_SRGB {
          throw InvalidOperationException("Encoded surface selection refused a mutable sRGB surface")
        }
    } finally { deviceFacts.SwapchainMutableFormat = mutableSupported }
    if !mutableSupported {
      Console.WriteLine("encoded-surface: selection=passed native=unavailable-extension")
      return
    }
    let getFormats = instanceDispatch.vkGetPhysicalDeviceSurfaceFormatsKHR
    var count uint32
    if getFormats(physicalDevice, surface, &count, nil) != VkConstants.VK_SUCCESS || count == 0u {
      throw InvalidOperationException("Encoded surface fixture could not query formats")
    }
    let available * VkSurfaceFormatKHR = stackalloc[int32(count)]VkSurfaceFormatKHR
    if getFormats(physicalDevice, surface, &count, available) != VkConstants.VK_SUCCESS {
      throw InvalidOperationException("Encoded surface fixture could not read formats")
    }
    encodedSurfaceFormatForTest = VkSurfaceFormatKHR{}
    for index in 0 ... int32(count) {
      if (available[index].format == VkConstants.VK_FORMAT_B8G8R8A8_SRGB
        || available[index].format == VkConstants.VK_FORMAT_R8G8B8A8_SRGB)
        && available[index].colorSpace == VkConstants.VK_COLOR_SPACE_SRGB_NONLINEAR_KHR {
          encodedSurfaceFormatForTest = available[index]
          break
        }
    }
    if encodedSurfaceFormatForTest.format == VkConstants.VK_FORMAT_UNDEFINED {
      Console.WriteLine("encoded-surface: selection=passed native=unavailable-format")
      return
    }
    instanceDispatch.vkGetPhysicalDeviceSurfaceFormatsKHR =
      cast[unmanaged[Cdecl](VkPhysicalDevice, VkSurfaceKHR, *uint32, *VkSurfaceFormatKHR) -> VkResult](nint(&GetEncodedSurfaceFormatForTest))
    try {
      if !RecreateSwapchain(framebufferWidth, framebufferHeight)
        || generation?.SurfaceFormat.format != encodedSurfaceFormatForTest.format
        || (generation?.Format != VkConstants.VK_FORMAT_B8G8R8A8_UNORM
          && generation?.Format != VkConstants.VK_FORMAT_R8G8B8A8_UNORM) {
          throw InvalidOperationException("Encoded sRGB-only surface did not create an UNORM view")
        }
    } finally { instanceDispatch.vkGetPhysicalDeviceSurfaceFormatsKHR = getFormats }
    Console.WriteLine("encoded-surface: selection=passed native=srgb-only-unorm-view")
  }

  internal func LiveStartupObjectsForTest() uint64 {
    guard let accounting = objectAccounting else {
      throw InvalidOperationException("startup object accounting is unavailable")
    }
    return accounting.LiveCount
  }

  internal func DiagnosticFrameIdForTest() uint64 -> nextFrameId
  internal func LayerResolutionShiftForTest() int32 -> layerPool?.LayerResolutionShift ?? 0
  internal func LastPreRootHoistedLayerCountForTest() int32 -> primitiveRenderer?.LastPreRootHoistedLayerCount ?? 0
  internal func ScissorTableStatsForTest() VulkanScissorTableStats ->
    primitiveRenderer?.ClipMaskFrameStats ?? VulkanScissorTableStats{}
  internal prop HasPrimitiveRendererForTest bool { get -> primitiveRenderer != nil }
  internal func ResetRenderResourcesForTest(headroom int64?) {
    guard let activeRuntime = runtime, let allocator = memoryAllocator,
      let resources = imageResources, let current = generation else {
      throw InvalidOperationException("Render reset fixture resources are unavailable")
    }
    if WaitDeviceIdleResult() != VkConstants.VK_SUCCESS || !ClearReadbackStorage() {
      throw InvalidOperationException("Render reset fixture could not retire prior frame resources")
    }
    let completed = CompletedGlobalSubmissionSerial()
    primitiveRenderer?.Collect(completed)
    layerPool?.Collect(completed)
    primitiveRenderer?.Dispose()
    primitiveRenderer = nil
    layerPool?.Dispose()
    layerPool = nil
    allocator.SetHeadroomForTest(nil)
    RecreateSwapchain(framebufferWidth, framebufferHeight)
    layerPool?.Dispose()
    layerPool = VulkanOffscreenLayerPool(device, dispatch, allocator,
      resources.DescriptorSetLayout,
      activeRuntime.Runtime.PrimitiveState.BackdropMipSampledDescriptorSetLayout,
      activeRuntime.Runtime.PrimitiveState.BackdropMipStorageDescriptorSetLayout,
      current.Format, windowObjectAccounting,
      8, activeRuntime.Runtime.Facts.MaxImageDimension2D, diagnostics)
    primitiveRenderer!!.SetLayerPool(layerPool)
    RebuildFrameResources()
    allocator.SetHeadroomForTest(headroom)
  }
  internal func SetMemoryHeadroomForTest(bytes int64?) {
    memoryAllocator!!.SetHeadroomForTest(bytes)
  }
  internal func FailMemoryAllocationsForTest(count int32) {
    memoryAllocator!!.FailAllocationsForTest(count)
  }

  internal func DiagnosticCountersSnapshotForTest() VulkanDiagnosticCounterSnapshot {
    if let current = diagnostics {
      return current.Counters
    }
    return VulkanDiagnosticCounterSnapshot{}
  }
  internal func ImageResourceStatsForTest() VulkanImageResourceStats ->
  imageResources?.Stats ?? VulkanImageResourceStats{}
  internal func SceneImageCountForTest() int32 -> sceneCompiler.Frame.CachedImageCount

  internal func CompilePathProbeForTest(root Node?, viewportWidth float32,
    viewportHeight float32) VulkanPathCompileProbeTestSnapshot{
      let compiler = VulkanSceneCompiler()
      let result = compiler.Compile(root, Color.Rgb(12, 20, 32),
        viewportWidth, viewportHeight)
      return VulkanPathCompileProbeTestSnapshot{
        PathResourceDeferred: result.PathResourceDeferred,
        PathClipCount: result.PathClipCount,
        ClipMaskCount: result.ClipMaskCount,
      }
    }

  internal func FramebufferExtentForTest()
  VulkanWindowFramebufferExtentTestSnapshot{
    if let current = generation {
      return VulkanWindowFramebufferExtentTestSnapshot{
        Width: int32(current.Extent.width),
        Height: int32(current.Extent.height),
      }
    }
    return VulkanWindowFramebufferExtentTestSnapshot{
      Width: framebufferWidth,
      Height: framebufferHeight,
    }
  }
  internal func FrameSubmissionSerialsForTest() VulkanFrameSubmissionTestSnapshot -> VulkanFrameSubmissionTestSnapshot {
    Slot0Serial: frameSlots.Slot(0u)?.SubmissionSerial ?? 0uL,
    Slot1Serial: frameSlots.Slot(1u)?.SubmissionSerial ?? 0uL,
  }

  internal func GpuFrameSlotsPendingForTest() bool {
    guard let activeRuntime = runtime else {
      return false
    }
    if let slot0 = frameSlots.Slot(0u) {
      if slot0.InFlight
        && activeRuntime.Runtime.PollGraphicsSubmission(slot0.GlobalSubmissionSerial) == VkConstants.VK_NOT_READY {
        return true
      }
    }
    if let slot1 = frameSlots.Slot(1u) {
      if slot1.InFlight
        && activeRuntime.Runtime.PollGraphicsSubmission(slot1.GlobalSubmissionSerial) == VkConstants.VK_NOT_READY {
        return true
      }
    }
    return false
  }

  internal func GraphicsTimelineForTest() VulkanGraphicsTimelineTestSnapshot {
    guard let activeRuntime = runtime else {
      return VulkanGraphicsTimelineTestSnapshot{}
    }
    var completed uint64
    let completedResult = activeRuntime.Runtime.GetCompletedGraphicsSubmissionSerial(out completed)
    return VulkanGraphicsTimelineTestSnapshot{
      Available: activeRuntime.Runtime.GraphicsTimeline != VkSemaphore.Null,
      Timeline: uint64(activeRuntime.Runtime.GraphicsTimeline),
      RuntimeGeneration: activeRuntime.Runtime.Generation,
      LastEnqueuedSerial: activeRuntime.Runtime.QueueWorker.LastEnqueuedGraphicsSubmissionSerial,
      CompletedSerial: completed,
      CompletedResult: completedResult,
      PendingWindowSerial: pendingGlobalSubmissionSerial,
      ReadbackSerial: readbackRequest?.SubmissionSerial ?? 0uL,
      ReadbackPendingReconcile: readbackRequest?.SubmissionPendingReconcile == true,
    }
  }

  internal func PollGraphicsSubmissionForTest(serial uint64) VkResult {
    guard let activeRuntime = runtime else {
      return VkConstants.VK_NOT_READY
    }
    return activeRuntime.Runtime.PollGraphicsSubmission(serial)
  }

  internal func WaitGraphicsSubmissionForTest(serial uint64, timeout uint64) VkResult {
    guard let activeRuntime = runtime else {
      return VkConstants.VK_NOT_READY
    }
    return activeRuntime.Runtime.WaitGraphicsSubmission(serial, timeout)
  }

  internal func AbandonAcquiredFrameForTest() VkResult {
    if !frameBegun || activeFrameSlot == nil {
      return if frameFailureRetryable {
        VkConstants.VK_NOT_READY
      } else {
        VkConstants.VK_ERROR_INITIALIZATION_FAILED
      }
    }
    let result = TryAbandonRecordedFrameForRetry()
    RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
    if result == VkConstants.VK_SUCCESS {
      CloseDiagnosticFrame(false)
      ClearActiveFrame()
    } else {
      if result != VkConstants.VK_ERROR_DEVICE_LOST {
        runtime?.Runtime.MarkTeardownFailed(result)
      }
      HandleFrameFailure(result, VulkanDiagnosticEventIds.PresentWait)
    }
    return result
  }

  internal func SetForceFullRedrawForTest(value bool) {
    forceFullRedraw = value
  }

  internal func SetReadbackPartialRepeatForTest(damage VulkanDamageRegion, retainPrevious bool = false) {
    readbackRequest?.SetPartialRepeat(damage, retainPrevious)
  }

  internal func UsePresentedSceneForTest(scaleX float32, scaleY float32) {
    guard let current = generation else {
      throw InvalidOperationException("Presented scene generation is unavailable")
    }
    readbackPrerequisiteFrame = sceneCompiler.Frame
    readbackPrerequisiteGeneration = current.Generation
    readbackPrerequisiteSceneVersion = sceneCompiler.LastResult.FrameVersion
    readbackPrerequisiteTextScaleX = scaleX
    readbackPrerequisiteTextScaleY = scaleY
  }

  internal prop SceneVersionForTest uint64{ get -> sceneCompiler.LatestSceneVersionForTest }

  internal func GrowDamageForTest(region VulkanDamageRegion) VulkanDamageRegion {
    guard let current = generation else { return region }
    return sceneCompiler.GrowDamageForTest(region,
      int32(current.Extent.width), int32(current.Extent.height))
  }

  internal func ScenePartialDamageSinceForTest(applied uint64, dpi Vector2,
    out region VulkanDamageRegion) bool{
      region = VulkanDamageRegion{}
      guard let current = generation else { return false }
      var fullRedraw bool
      let hasDamage = sceneCompiler.BuildDamage(applied, SceneVersionForTest,
        ResolveScale(dpi.X), ResolveScale(dpi.Y), current.Extent.width, current.Extent.height,
        out region, out fullRedraw)
      return hasDamage && !fullRedraw
    }
}

public partial class Window {
  private func VulkanTargetForTest() VulkanWindowTarget ? ->
  windowTarget as VulkanWindowTarget?

  private var lastSoftwareCoverageForTest string?

  internal func IsSoftwareForTest() bool -> windowTarget is SoftwareWindowTarget

  internal func SoftwareImageCacheForTest() SoftwareImageScene? -> (windowTarget as SoftwareWindowTarget?)?.ImageCache

  internal func ReportSoftwareCoverageForTest() {
    guard let target = windowTarget as SoftwareWindowTarget? else { return }
    if !WindowReadbackTestFixture.ReportSoftwareCoverage { return }
    let field = typeof(SoftwareWindowTarget).GetField("rasterizer", BindingFlags.Instance | BindingFlags.NonPublic)!!
    let rasterizer = (field.GetValue(target) as SoftwareSceneRasterizer?)!!
    let kinds = System.Collections.Generic.List[string]()
    for kind in Enum.GetValues[SceneDrawKind]() {
      let count = rasterizer.SkippedCount(kind)
      if count != 0 { kinds.Add("$kind:$count") }
    }
    let detail = String.Join(",", kinds)
    let line = "[goo.software] skipped=${rasterizer.SkippedDraws} kinds=$detail"
    if line != lastSoftwareCoverageForTest {
      Console.WriteLine(line)
      lastSoftwareCoverageForTest = line
    }
  }

  internal func SdlHostForTest() SdlHost ? -> host as SdlHost?
  internal prop ObservedNativeFocusForTest bool { get -> nativeFocused }
  internal func NativeHitTestForTest(x int32, y int32) SDLHitTestResult {
    guard let host = SdlHostForTest() else {
      throw InvalidOperationException("Native hit test requires an SDL host")
    }
    return host.HitTestForTest(x, y)
  }

  internal func PushNativeMouseMotionForTest(x float32, y float32, buttons PointerButtons) {
    guard let host = SdlHostForTest() else {
      throw InvalidOperationException("Native mouse motion requires an SDL host")
    }
    host.PushNativeMouseMotionForTest(x, y, buttons)
  }

  internal func PushNativeMouseButtonForTest(x float32, y float32, button PointerButton,
    down bool) {
    guard let host = SdlHostForTest() else {
      throw InvalidOperationException("Native mouse button requires an SDL host")
    }
    host.PushNativeMouseButtonForTest(x, y, button, down)
  }

  internal func ImageResourceStatsForTest() VulkanImageResourceStats ->
  VulkanTargetForTest()?.ImageResourceStatsForTest() ?? VulkanImageResourceStats{}

  internal func PathProbeNodeForTest() Node ? -> node

  internal func RuntimeHoldNextQueueSubmitForTest() {
    VulkanTargetForTest()?.HoldNextQueueSubmitForTest()
  }

  internal func RuntimeHoldNextQueuePresentForTest() {
    VulkanTargetForTest()?.HoldNextQueuePresentForTest()
  }

  internal func RuntimeDeferNextQueueEnqueueForTest() {
    VulkanSharedRuntime.DeferNextQueueEnqueueForTest()
  }

  internal func RuntimeAcquireAndAbandonFrameForTest() VkResult {
    guard let target = VulkanTargetForTest() else {
      return VkConstants.VK_ERROR_INITIALIZATION_FAILED
    }
    target.AcquireForTest()
    return target.AbandonAcquiredFrameForTest()
  }

  internal func RuntimeWaitForHeldQueueCallForTest(timeoutMs int32) bool -> VulkanSharedRuntime.WaitForHeldQueueCallForTest(timeoutMs)

  internal func RuntimeQueueWorkPendingForTest() bool -> VulkanTargetForTest()?.QueueWorkPending ?? false

  internal func GpuFrameSlotsPendingForTest() bool -> VulkanTargetForTest()?.GpuFrameSlotsPendingForTest() ?? false

  internal func SchedulerWaitMsForTest(nowTicks float64) int32 -> SchedulerWaitMs(nowTicks)

  internal func SchedulerFrameDueForTest(nowTicks float64) bool -> SchedulerFrameDue(nowTicks)

  internal func DeferSchedulerFrameForTest(seconds float64) {
    host?.DeferFrame(float64(Stopwatch.GetTimestamp()) + seconds * float64(Stopwatch.Frequency))
  }

  internal func PollQueueCompletionForTest() bool {
    let completed = VulkanTargetForTest()?.PollQueueCompletion() == true
    if completed {
      SdlHostForTest()?.FramePacing.MarkFrame(float64(Stopwatch.GetTimestamp()))
    }
    return completed
  }

  internal func DiagnosticCountersSnapshotForTest() VulkanDiagnosticCounterSnapshot {
    guard let target = VulkanTargetForTest() else {
      return VulkanDiagnosticCounterSnapshot{}
    }
    return target.DiagnosticCountersSnapshotForTest()
  }
  internal func CaptureTargetForTest() VulkanWindowTarget ? -> VulkanTargetForTest()
  internal func DiagnosticFrameIdForTest() uint64 -> VulkanTargetForTest()?.DiagnosticFrameIdForTest() ?? 0uL

  internal func ForceRenderForTest(dt float64) {
    forceRenderSubmission = true
    requestRender()
    PumpScheduled(dt)
  }

  internal func StabilizeNativeMetricsForTest() {
    let quietTicks = int64(float64(Stopwatch.Frequency) * 0.05)
    let timeoutTicks = int64(float64(Stopwatch.Frequency) * 1.0)
    let start = Stopwatch.GetTimestamp()
    var quietStart = start
    var prior = CurrentWindowMetrics()
    while Stopwatch.GetTimestamp() - start < timeoutTicks {
      SdlRuntime.PumpEvents(Int32.MaxValue)
      consumeNativeMetrics()
      let current = CurrentWindowMetrics()
      let changed = current.NativeWidth != prior.NativeWidth
        || current.NativeHeight != prior.NativeHeight
        || current.FramebufferWidth != prior.FramebufferWidth
        || current.FramebufferHeight != prior.FramebufferHeight
      let now = Stopwatch.GetTimestamp()
      if changed {
        prior = current
        quietStart = now
      } else if now - quietStart >= quietTicks {
        return
      }
      Thread.Yield()
    }
    throw InvalidOperationException("Window metrics did not stabilize")
  }

  internal func PumpForTest(dt float64) {
    PumpScheduled(dt)
  }

  internal func UpdateTreeOnlyForTest(dt float64) {
    UpdateTree(dt)
  }

  internal func RequestReadbackForTest(width uint32, height uint32)
  WindowReadbackRequestStatus{
    if let software = windowTarget as SoftwareWindowTarget? {
      if width != uint32(framebufferWidth) || height != uint32(framebufferHeight) {
        return WindowReadbackRequestStatus.NotReady
      }
      return software.RequestCapture(node, portalRoot, background, RenderScale)
    }
    guard let target = VulkanTargetForTest() else {
      return WindowReadbackRequestStatus.NotReady
    }
    let region = VulkanReadbackRegion{
      X: 0u,
      Y: 0u,
      Width: width,
      Height: height,
    }
    return target.RequestReadback(node, portalRoot, background, RenderScale, region)
  }

  internal func CurrentWindowMetricsForTest() WindowMetrics -> CurrentWindowMetrics()

  internal func ApplyNativeResizeForTest(logicalWidth int32, logicalHeight int32,
    framebufferWidth int32, framebufferHeight int32) bool{
      guard let target = VulkanTargetForTest() else {
        return false
      }
      let previousGeneration = target.CurrentPresentGeneration
      let previousExtent = target.FramebufferExtentForTest()
      let resizeRequired = previousExtent.Width != framebufferWidth
        || previousExtent.Height != framebufferHeight
      let native = SdlHostForTest()
      let directWayland = (native?.WaylandVulkanGeometryVersion() ?? 0uL) != 0uL
      if let host = native {
        if directWayland {
          if !host.RealizeFramebufferExtentForTest(framebufferWidth, framebufferHeight) { return false }
        } else {
          host.PreferRequestedExtentForTest = true
        }
      }
      if !applyNativeResize(logicalWidth, logicalHeight, framebufferWidth,
        framebufferHeight) {
          return false
        }
      let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 2L
      var actual = target.FramebufferExtentForTest()
      var currentGeneration = target.CurrentPresentGeneration
      while ((resizeRequired && currentGeneration == previousGeneration)
          || actual.Width != framebufferWidth
          || actual.Height != framebufferHeight)
        && Stopwatch.GetTimestamp() < deadline{
          Thread.Yield()
          if directWayland { SdlRuntime.PumpEvents(Int32.MaxValue) }
          target.PollQueueCompletion()
          if !target.Resize(framebufferWidth, framebufferHeight) {
            return false
          }
          actual = target.FramebufferExtentForTest()
          currentGeneration = target.CurrentPresentGeneration
        }
      if directWayland { pendingMetrics = false }
      native?.SetMetricsForTest(logicalWidth, logicalHeight, actual.Width, actual.Height)
      this.framebufferWidth = actual.Width
      this.framebufferHeight = actual.Height
      return currentGeneration != 0uL
        && (!resizeRequired || currentGeneration != previousGeneration)
        && actual.Width == framebufferWidth
        && actual.Height == framebufferHeight
    }

  internal func FrameSubmissionSerialsForTest() VulkanFrameSubmissionTestSnapshot {
    guard let target = VulkanTargetForTest() else {
      return VulkanFrameSubmissionTestSnapshot{}
    }
    return target.FrameSubmissionSerialsForTest()
  }

  internal func GraphicsTimelineForTest() VulkanGraphicsTimelineTestSnapshot {
    guard let target = VulkanTargetForTest() else {
      return VulkanGraphicsTimelineTestSnapshot{}
    }
    return target.GraphicsTimelineForTest()
  }

  internal func PollGraphicsSubmissionForTest(serial uint64) VkResult ->
  VulkanTargetForTest()?.PollGraphicsSubmissionForTest(serial) ?? VkConstants.VK_NOT_READY

  internal func WaitGraphicsSubmissionForTest(serial uint64, timeout uint64) VkResult ->
  VulkanTargetForTest()?.WaitGraphicsSubmissionForTest(serial, timeout) ?? VkConstants.VK_NOT_READY

  internal func PollReadbackForTest() VkResult {
    if let software = windowTarget as SoftwareWindowTarget? {
      return software.PollCapture() == WindowReadbackPollStatus.Complete
        ? VkConstants.VK_SUCCESS : VkConstants.VK_NOT_READY
    }
    guard let target = VulkanTargetForTest() else {
      return VkConstants.VK_NOT_READY
    }
    return target.PollReadback()
  }

  internal func TakeReadbackForTest() WindowReadbackResult? {
    if let software = windowTarget as SoftwareWindowTarget? {
      ReportSoftwareCoverageForTest()
      return software.TakeCaptureResult()
    }
    guard let target = VulkanTargetForTest() else {
      return nil
    }
    return target.TakeReadbackResult()
  }

  internal func ReadbackRequestCountForTest() uint64 {
    guard let target = VulkanTargetForTest() else {
      return 0uL
    }
    return target.ReadbackRequestCount
  }

  internal func ReadbackCompletionCountForTest() uint64 {
    guard let target = VulkanTargetForTest() else {
      return 0uL
    }
    return target.ReadbackCompletionCount
  }

  internal func ReadbackSubmissionReadyForReconcileForTest() bool -> VulkanTargetForTest()?.ReadbackSubmissionReadyForReconcile == true

  internal func ReadbackResidentResourceBytesForTest() uint64 {
    guard let target = VulkanTargetForTest() else {
      return 0uL
    }
    return uint64(target.ReadbackResidentResourceBytes)
  }

  internal prop PresentationAcceptedIndexForTest uint64 { get -> acceptedFrameIndex }

  internal func SetForceFullRedrawForTest(value bool) {
    VulkanTargetForTest()?.SetForceFullRedrawForTest(value)
  }

  internal func SetReadbackPartialRepeatForTest(damage VulkanDamageRegion, retainPrevious bool = false) {
    VulkanTargetForTest()?.SetReadbackPartialRepeatForTest(damage, retainPrevious)
  }

  internal func SceneVersionForTest() uint64 {
    guard let target = VulkanTargetForTest() else { return 0uL }
    return target.SceneVersionForTest
  }

  internal func GrowDamageForTest(region VulkanDamageRegion) VulkanDamageRegion {
    guard let target = VulkanTargetForTest() else { return region }
    return target.GrowDamageForTest(region)
  }

  internal func ScenePartialDamageSinceForTest(applied uint64,
    out region VulkanDamageRegion) bool{
      region = VulkanDamageRegion{}
      guard let target = VulkanTargetForTest() else { return false }
      return target.ScenePartialDamageSinceForTest(applied, RenderScale, out region)
    }

  internal func InputQueuePointerMoveForTest(x float64, y float64) {
    input.QueuePointerMove(float32(x), float32(y))
  }

  internal func InputQueuePointerPressForTest(x float64, y float64) {
    input.QueuePointerPress(float32(x), float32(y), PointerButton.Primary, KeyModifiers{})
  }

  internal func InputQueuePointerReleaseForTest(x float64, y float64) {
    input.QueuePointerRelease(float32(x), float32(y), PointerButton.Primary, KeyModifiers{})
  }

  internal func InputQueueKeyPressForTest(key Key) {
    input.QueueKeyPress(key, KeyModifiers{})
  }

  internal func InputQueueKeyReleaseForTest(key Key) {
    input.QueueKeyRelease(key)
  }
}
internal unsafe partial class SdlRuntime {
  shared {
    internal func PendingWakeEventsForTest() int32 ->
    SDL.PeepEvents(SDLEventPtr{}, 0, SDLEventAction.Peekevent, wakeEventType, wakeEventType)

    internal func WaitForWakeForTest(deadline int64) bool {
      RequireMainThread("queue completion wake test")
      var nativeEvent SDLEvent
      while true {
        let remaining = deadline - Environment.TickCount64
        if remaining <= 0L || !SDL.WaitEventTimeout(&nativeEvent, int32(remaining)) {
          return false
        }
        DispatchOne(nativeEvent)
        if nativeEvent.Type == wakeEventType { return true }
      }
    }
  }
}

internal unsafe partial class SdlHost {
  internal prop LayerPresentedForTest bool { get -> layerWindow?.Presented == true }

  internal func SetMetricsForTest(logicalWidth int32, logicalHeight int32,
    framebufferWidth int32, framebufferHeight int32) {
      LogicalWidth = logicalWidth
      LogicalHeight = logicalHeight
      if WaylandVulkanGeometryVersion() == 0uL {
        FramebufferWidth = framebufferWidth
        FramebufferHeight = framebufferHeight
      }
    }

  internal func RealizeFramebufferExtentForTest(width int32, height int32) bool {
    RefreshLogical()
    RefreshFramebuffer()
    if FramebufferWidth == width && FramebufferHeight == height { return true }
    if FramebufferWidth <= 0 || FramebufferHeight <= 0 { return false }
    SetSize(int32(Math.Round(float64(width) * float64(LogicalWidth) / float64(FramebufferWidth))),
      int32(Math.Round(float64(height) * float64(LogicalHeight) / float64(FramebufferHeight))))
    if !SDL.SyncWindow(window) { return false }
    SdlRuntime.PumpEvents(Int32.MaxValue)
    RefreshFramebuffer()
    return FramebufferWidth == width && FramebufferHeight == height
  }

  internal func HitTestForTest(x int32, y int32) SDLHitTestResult {
    var point = SdlHostPoint(x, y)
    return HitTest(windowHandle, nint(&point), nint(0))
  }

  internal func PushNativeMouseMotionForTest(x float32, y float32, buttons PointerButtons) {
    var nativeEvent = SDLEvent{
      Type: uint32(SDLEventType.MouseMotion),
      Motion: SDLMouseMotionEvent{
        Type: SDLEventType.MouseMotion,
        WindowID: windowId,
        Which: 0u,
        State: NativeMouseStateForTest(buttons),
        X: x,
        Y: y,
      },
    }
    PushNativeEventForTest(&nativeEvent)
  }

  internal func VerifyOrderedPointerModifiersForTest() {
    var releases int32
    var firstCtrl bool
    var secondCtrl bool
    var nativeCtrlOnFirstRelease bool
    PointerReleased += (pointerId int64, device PointerDevice, x float32, y float32,
      button PointerButton, buttons PointerButtons, pressure float32,
      modifiers KeyModifiers) -> {
        if releases == 0 {
          firstCtrl = modifiers.HasCtrl
          nativeCtrlOnFirstRelease =
            (SDL.GetModState() & uint16(SDL.SDL_KMOD_LCTRL)) != uint16(0)
        }
        if releases == 1 { secondCtrl = modifiers.HasCtrl }
        releases++
      }
    var ctrlDown = SDLEvent{
      Type: uint32(SDLEventType.KeyDown),
      Key: SDLKeyboardEvent{
        Type: SDLEventType.KeyDown, WindowID: windowId,
        Scancode: SDLScancode.Lctrl, Mod: uint16(SDL.SDL_KMOD_LCTRL),
      },
    }
    var ctrlUp = SDLEvent{
      Type: uint32(SDLEventType.KeyUp),
      Key: SDLKeyboardEvent{
        Type: SDLEventType.KeyUp, WindowID: windowId,
        Scancode: SDLScancode.Lctrl, Mod: uint16(0),
      },
    }
    PushNativeEventForTest(&ctrlDown)
    PushNativeMouseButtonForTest(1.0F, 1.0F, PointerButton.Primary, false)
    PushNativeEventForTest(&ctrlUp)
    PushNativeMouseButtonForTest(1.0F, 1.0F, PointerButton.Primary, false)
    SdlRuntime.PumpEvents(Int32.MaxValue)
    if releases != 2 || !firstCtrl || secondCtrl || nativeCtrlOnFirstRelease {
      throw InvalidOperationException("SDL pointer release lost ordered Ctrl modifiers")
    }
  }

  internal func PushNativeMouseButtonForTest(x float32, y float32, button PointerButton,
    down bool) {
    let eventType = down ? SDLEventType.MouseButtonDown : SDLEventType.MouseButtonUp
    var nativeEvent = SDLEvent{
      Type: uint32(eventType),
      Button: SDLMouseButtonEvent{
        Type: eventType,
        WindowID: windowId,
        Which: 0u,
        Button: NativeSdlButtonForTest(button),
        Down: down ? uint8(1) : uint8(0),
        Clicks: uint8(1),
        X: x,
        Y: y,
      },
    }
    PushNativeEventForTest(&nativeEvent)
  }

  private func NativeMouseStateForTest(buttons PointerButtons) uint32 {
    var state uint32
    if (int32(buttons) & int32(PointerButtons.Primary)) != 0 {
      state = state | NativePointerMask(SDL.SDL_BUTTON_LEFT)
    }
    if (int32(buttons) & int32(PointerButtons.Secondary)) != 0 {
      state = state | NativePointerMask(SDL.SDL_BUTTON_RIGHT)
    }
    return state
  }

  private func NativeSdlButtonForTest(button PointerButton) uint8 -> switch button {
    case PointerButton.Primary: uint8(SDL.SDL_BUTTON_LEFT)
    case PointerButton.Secondary: uint8(SDL.SDL_BUTTON_RIGHT)
    case PointerButton.Middle: uint8(SDL.SDL_BUTTON_MIDDLE)
    case PointerButton.Back: uint8(SDL.SDL_BUTTON_X1)
    case PointerButton.Forward: uint8(SDL.SDL_BUTTON_X2)
    case _: uint8(0)
  }

  private func PushNativeEventForTest(nativeEvent *SDLEvent) {
    if !SDL.PushEvent(nativeEvent) {
      throw InvalidOperationException("SDL_PushEvent failed: " + SDL.GetErrorS())
    }
  }
}
internal partial class VulkanSceneCompiler {
  internal prop LatestSceneVersionForTest uint64{
    get {
      guard let journal = damageJournal else { return 0uL }
      return journal.LatestVersion
    }
  }

  internal func GrowDamageForTest(region VulkanDamageRegion, extentWidth int32,
    extentHeight int32) VulkanDamageRegion {
    let bounds = GrowDamageToEffectLayers(ConservativeBounds{
      X: float32(region.X), Y: float32(region.Y),
      Width: float32(region.Width), Height: float32(region.Height),
    }, frame.DrawRefCount)
    let left = Math.Max(0, int32(MathF.Floor(bounds.X)))
    let top = Math.Max(0, int32(MathF.Floor(bounds.Y)))
    return VulkanDamageRegion{X: left, Y: top,
      Width: Math.Min(extentWidth, int32(MathF.Ceiling(bounds.Right))) - left,
      Height: Math.Min(extentHeight, int32(MathF.Ceiling(bounds.Bottom))) - top}
  }
}

internal class WindowReadbackTestFixture {
  shared {
    internal func VerticalScrollThumb(node Node, out geometry ScrollThumbGeometry) bool ->
      verticalScrollThumb(node, out geometry)

    internal func VerifyCandidateStartup(root Cell) {
      var attempts int32 = 0
      var candidateTarget VulkanWindowTarget? = nil
      let capturedError = StringWriter()
      let originalError = Console.Error
      Console.SetError(capturedError)
      VulkanWindowTarget.CandidateStartupForTest = (target VulkanWindowTarget) -> {
        candidateTarget = target
        if let published = VulkanSharedRuntime.TryAcquire() {
          published.Dispose()
          throw InvalidOperationException("candidate was published before startup completed")
        }
        attempts = attempts + 1
        if attempts == 1 { throw InvalidOperationException("injected candidate startup failure") }
      }
      let window = Window{Title: "Vulkan startup rollback", Size: LayoutSize(64, 64),  VSync: false, Root: root}
      try {
        try {
          window.Open()
          if attempts < 2 { throw InvalidOperationException("candidate fallback was not exercised") }
        } catch (error GraphicsUnavailableException) {
          if attempts != 1 || error.InnerException is not InvalidOperationException || !error.Message.Contains("injected candidate startup failure") { throw error }
        }
      } finally {
        VulkanWindowTarget.CandidateStartupForTest = nil
        try { window.Close() } finally { Console.SetError(originalError) }
      }
      if attempts == 0 { throw InvalidOperationException("candidate startup probe was not reached") }
      guard let target = candidateTarget else {
        throw InvalidOperationException("startup object accounting probe was not reached")
      }
      let liveObjects = target.LiveStartupObjectsForTest()
      if liveObjects != 0uL {
        throw InvalidOperationException("candidate rollback leaked Vulkan objects: " + liveObjects.ToString())
      }
      for line in capturedError.ToString().Split('\n') {
        if !line.StartsWith("{\"kind\":\"validation\",") { continue }
        using let message = JsonDocument.Parse(line)
        let types = message.RootElement.GetProperty("types").GetInt32()
        let severity = message.RootElement.GetProperty("severity").GetInt32()
        if (types & 2) != 0 || severity == 4096 {
          throw InvalidOperationException("candidate rollback emitted Vulkan validation: " + line)
        }
      }
      Console.WriteLine("vulkan-startup-rollback: attempts=" + attempts.ToString()
        + " unpublished=ok validation=0 live_objects=0 cleanup=ok")
    }

    internal func VerifyOpaqueWindowFallback() {
      let opaque = uint32(VkConstants.VK_COMPOSITE_ALPHA_OPAQUE_BIT_KHR)
      let window = Window{Title: "Opaque window fallback", Size: LayoutSize(64, 64),
        InitiallyVisible: false, Transparent: true, Backdrop: WindowBackdrop.Blur}
      var queries = 0
      var queriesAtStartup = 0
      try {
        VulkanWindowTarget.CompositeAlphaForTest = supported -> {
          queries++
          return supported & opaque
        }
        VulkanWindowTarget.CandidateStartupForTest = _ -> { queriesAtStartup = queries }
        window.Open()
        if queriesAtStartup < 2 || !window.Transparent || window.IsTransparent
          || window.BackdropAvailable || !window.IsOpen {
          throw InvalidOperationException("An opaque-only device was not selected as a fallback")
        }
      } finally {
        VulkanWindowTarget.CompositeAlphaForTest = nil
        VulkanWindowTarget.CandidateStartupForTest = nil
        window.Close()
      }
      let failed = Window{Title: "Failed Vulkan startup", InitiallyVisible: false, Transparent: true}
      try {
        VulkanWindowTarget.CompositeAlphaForTest = _ -> 0u
        try {
          failed.Open()
          throw InvalidOperationException("A surface with no usable composite alpha opened")
        } catch (error GraphicsUnavailableException) {
          if !error.Message.Contains("no supported composite alpha mode") { throw error }
        }
      } finally {
        VulkanWindowTarget.CompositeAlphaForTest = nil
      }
      failed.Transparent = false
      try {
        failed.Open()
        throw InvalidOperationException("A failed window opened on retry")
      } catch (error InvalidOperationException) {
        if !error.Message.Contains("A closed Window cannot be reopened") { throw error }
      }
      Console.WriteLine("transparent-window-fallback: opaque=1 retry-rejected=1")
    }

    internal func ResolveShaderEffectPipeline(window Window, effect ShaderEffect) uint64 ->
    window.ResolveShaderEffectPipelineForTest(effect)

    internal func ShaderEffectPipelineEntryCount(window Window) int32 ->
    window.ShaderEffectPipelineEntryCountForTest()

    internal func WaitForPipelinePreparation(window Window) {
      window.WaitForPipelinePreparationForTest()
    }

    internal func PinnedShaderEffectCount(window Window) int32 ->
    window.PinnedShaderEffectPipelineCountForTest()

    internal func RetiredShaderEffectPipelineCount(window Window) int32 ->
    window.RetiredShaderEffectPipelineCountForTest()

    internal func DiagnosticCounters(window Window) VulkanDiagnosticCounterSnapshot -> window.DiagnosticCountersSnapshotForTest()
    internal func ImageResourceStats(window Window) VulkanImageResourceStats ->
    window.ImageResourceStatsForTest()
    internal func CaptureTarget(window Window) VulkanWindowTarget ? -> window.CaptureTargetForTest()

    internal func CompleteRenderWork(window Window, timeoutMs int32) {
      SdlRuntime.PumpEvents(Int32.MaxValue)
      window.DrainLiveResizeQueue(timeoutMs, true)
      SdlRuntime.PumpEvents(Int32.MaxValue)
      window.PollQueueCompletionForTest()
    }

    internal var ReportSoftwareCoverage bool

    internal func ForceRender(window Window, dt float64,
      timeoutSeconds float64 = 15.0, waitForPresentation bool = false) {
        let software = window.IsSoftwareForTest()
        let baseline = window.FrameSubmissionSerialsForTest()
        let presented = window.PresentationAcceptedIndexForTest
        window.ForceRenderForTest(dt)
        let deadline = Stopwatch.GetTimestamp()
        +int64(float64(Stopwatch.Frequency) * timeoutSeconds)
        var accepted = false
        while Stopwatch.GetTimestamp() < deadline {
          if software && !window.IsOpen { return }
          SdlRuntime.PumpEvents(Int32.MaxValue)
          window.PollQueueCompletionForTest()
          let current = window.FrameSubmissionSerialsForTest()
          accepted = if software { window.PresentationAcceptedIndexForTest != presented }
            else {
              (current.Slot0Serial != baseline.Slot0Serial
                || current.Slot1Serial != baseline.Slot1Serial)
                && (!waitForPresentation || window.PresentationAcceptedIndexForTest != presented)
            }
          let pending = window.RuntimeQueueWorkPendingForTest()
          if accepted && !pending {
            if software { window.ReportSoftwareCoverageForTest() }
            return
          }
          if !accepted && !pending {
            window.ForceRenderForTest(0.0)
          }
          Thread.Yield()
        }
        throw InvalidOperationException("WindowReadbackTestFixture.ForceRender did not accept and drain queue work")
      }

    internal func StabilizeNativeMetrics(window Window) {
      window.StabilizeNativeMetricsForTest()
    }

    internal func ForceRenderNonblocking(window Window, dt float64) {
      window.ForceRenderForTest(dt)
    }

    internal func Pump(window Window, dt float64) {
      window.PumpForTest(dt)
    }

    internal func UpdateTreeOnly(window Window, dt float64) {
      window.UpdateTreeOnlyForTest(dt)
    }

    internal func PumpNativeEvents() {
      SdlRuntime.PumpEvents(Int32.MaxValue)
    }

    internal func SetReducedMotionOverride(value bool?) {
      SdlHost.ReducedMotionOverrideForTest = value
    }
    internal func VerifyOrderedPointerModifiers() {
      using let host = SdlHost("Goo ordered input", 64, 64, 0, 0, false,
        WindowState.Normal, true, false, false, false,
        (x int32, y int32) -> WindowHitResult.Normal)
      PumpNativeEvents()
      host.VerifyOrderedPointerModifiersForTest()
    }
    internal func SetForceFullRedraw(window Window, value bool) {
      window.SetForceFullRedrawForTest(value)
    }

    internal func SetPartialRepeat(window Window, damage VulkanDamageRegion, retainPrevious bool = false) {
      window.SetReadbackPartialRepeatForTest(damage, retainPrevious)
    }

    internal func SceneVersion(window Window) uint64 -> window.SceneVersionForTest()

    internal func GrowDamage(window Window,
      region VulkanDamageRegion) VulkanDamageRegion -> window.GrowDamageForTest(region)

    internal func ScenePartialDamageSince(window Window, applied uint64,
      out region VulkanDamageRegion) bool -> window.ScenePartialDamageSinceForTest(applied, out region)

    internal func Request(window Window, width uint32, height uint32)
    WindowReadbackRequestStatus -> window.RequestReadbackForTest(width, height)

    internal func Metrics(window Window) WindowMetrics -> window.CurrentWindowMetricsForTest()
    internal func Resize(window Window, logicalWidth int32, logicalHeight int32,
      framebufferWidth int32, framebufferHeight int32) bool{
        if logicalWidth <= 0 || logicalHeight <= 0
          || framebufferWidth <= 0 || framebufferHeight <= 0 {
            throw InvalidOperationException(
              "WindowReadbackTestFixture.Resize dimensions must be positive")
          }
        return window.ApplyNativeResizeForTest(logicalWidth, logicalHeight,
          framebufferWidth, framebufferHeight)
      }

    internal func FrameSubmissions(window Window) VulkanFrameSubmissionTestSnapshot -> window.FrameSubmissionSerialsForTest()

    internal func GraphicsTimeline(window Window)
    VulkanGraphicsTimelineTestSnapshot -> window.GraphicsTimelineForTest()

    internal func PollGraphicsSubmission(window Window, serial uint64) VkResult ->
    window.PollGraphicsSubmissionForTest(serial)

    internal func WaitGraphicsSubmission(window Window, serial uint64,
      timeout uint64) VkResult -> window.WaitGraphicsSubmissionForTest(serial, timeout)

    internal func RuntimeAcquireAndAbandonFrame(window Window) VkResult ->
    window.RuntimeAcquireAndAbandonFrameForTest()

    internal func InputQueuePointerMove(window Window, x float64, y float64) {
      window.InputQueuePointerMoveForTest(x, y)
    }

    internal func InputQueuePointerPress(window Window, x float64, y float64) {
      window.InputQueuePointerPressForTest(x, y)
    }

    internal func InputQueuePointerRelease(window Window, x float64, y float64) {
      window.InputQueuePointerReleaseForTest(x, y)
    }

    internal func NativeHitTest(window Window, x int32, y int32) SDLHitTestResult ->
    window.NativeHitTestForTest(x, y)

    internal func SetResizeConstraints(window Window, constraints WindowResizeConstraints) bool ->
    SDL.SetNumberProperty(SDL.GetWindowProperties(window.SdlHostForTest()!!.NativeWindow),
      "Goo.Window.ResizeConstraints.1", int64(constraints))

    internal func NativeMouseMove(window Window, x float64, y float64, buttons PointerButtons) {
      window.PushNativeMouseMotionForTest(float32(x), float32(y), buttons)
      PumpNativeEvents()
    }

    internal func NativeMousePress(window Window, x float64, y float64,
      button PointerButton = PointerButton.Primary) {
      window.PushNativeMouseButtonForTest(float32(x), float32(y), button, true)
      PumpNativeEvents()
    }

    internal func NativeMouseRelease(window Window, x float64, y float64,
      button PointerButton = PointerButton.Primary) {
      window.PushNativeMouseButtonForTest(float32(x), float32(y), button, false)
      PumpNativeEvents()
    }

    internal func Poll(window Window) VkResult -> window.PollReadbackForTest()

    internal func Take(window Window) WindowReadbackResult? -> window.TakeReadbackForTest()

    internal func RequestCount(window Window) uint64 -> window.ReadbackRequestCountForTest()

    internal func CompletionCount(window Window) uint64 -> window.ReadbackCompletionCountForTest()

    internal func CompilePathProbe(resourcesWindow Window, treeWindow Window)
    VulkanPathCompileProbeTestSnapshot{
      guard let target = resourcesWindow.CaptureTargetForTest() else {
        return VulkanPathCompileProbeTestSnapshot{}
      }
      let metrics = treeWindow.CurrentWindowMetricsForTest()
      return target.CompilePathProbeForTest(treeWindow.PathProbeNodeForTest(),
        float32(metrics.NativeWidth), float32(metrics.NativeHeight))
    }

    internal func SubmissionReadyForReconcile(window Window) bool -> window.ReadbackSubmissionReadyForReconcileForTest()

    internal func ResidentResourceBytes(window Window) uint64 -> window.ReadbackResidentResourceBytesForTest()
    internal func RuntimeHoldNextQueueSubmit(window Window) {
      window.RuntimeHoldNextQueueSubmitForTest()
    }

    internal func RuntimeHoldNextQueuePresent(window Window) {
      window.RuntimeHoldNextQueuePresentForTest()
    }

    internal func RuntimeWaitForHeldQueueCall(window Window, timeoutMs int32) bool -> window.RuntimeWaitForHeldQueueCallForTest(timeoutMs)

    internal func RuntimeReleaseHeldQueueCall() {
      VulkanSharedRuntime.ReleaseHeldQueueCallForTest()
    }

    internal func RuntimeDeferNextQueueEnqueue(window Window) {
      window.RuntimeDeferNextQueueEnqueueForTest()
    }

    internal func RuntimeQueueWorkPending(window Window) bool -> window.RuntimeQueueWorkPendingForTest()

    internal func PollQueueCompletion(window Window) bool ->
    window.PollQueueCompletionForTest()

    internal func SchedulerWaitMs(window Window, nowTicks float64) int32 ->
    window.SchedulerWaitMsForTest(nowTicks)

    internal func SchedulerFrameDue(window Window, nowTicks float64) bool ->
    window.SchedulerFrameDueForTest(nowTicks)

    internal func DeferSchedulerFrame(window Window, seconds float64) {
      window.DeferSchedulerFrameForTest(seconds)
    }

    internal func PendingWakeEvents() int32 -> SdlRuntime.PendingWakeEventsForTest()

    internal func AwaitQueueCompletionWake(window Window, timeoutMs int32) bool {
      let deadline = Environment.TickCount64 + int64(timeoutMs)
      var woke = false
      while window.RuntimeQueueWorkPendingForTest() {
        if !SdlRuntime.WaitForWakeForTest(deadline) { return false }
        woke = true
        window.SchedulerPump(float64(Stopwatch.GetTimestamp()), false)
      }
      return woke
    }

    internal func DrainWindowQueue(window Window, timeoutMs int32, waitForGpu bool = false) {
      let timeoutTicks = int64(float64(Stopwatch.Frequency) * float64(timeoutMs) / 1000.0)
      let start = Stopwatch.GetTimestamp()
      while RuntimeQueueWorkPending(window) || (waitForGpu && window.GpuFrameSlotsPendingForTest()) {
        SdlRuntime.PumpEvents(Int32.MaxValue)
        window.PollQueueCompletionForTest()
        if Stopwatch.GetTimestamp() - start >= timeoutTicks {
          throw InvalidOperationException("window queue did not drain within the timeout")
        }
        Thread.Yield()
      }
    }

    internal func RuntimeDeferredQueueEnqueueCount() int64 -> VulkanSharedRuntime.QueueEnqueueDeferralCountForTest

  }
}

internal unsafe partial class VulkanSharedPrimitiveFormatState {
  internal prop ShaderEffectPipelineEntryCountForTest int32{
    get {
      lock (pipelineGate) {
        return shaderEffectPipelines.Count
      }
    }
  }

  internal prop PinnedShaderEffectPipelineCountForTest int32{
    get {
      lock (pipelineGate) {
        var count int32
        for entry in shaderEffectPipelines {
          if entry.Pinned { count++ }
        }
        return count
      }
    }
  }

  internal prop RetiredShaderEffectPipelineCountForTest int32{
    get -> RetiredPipelineCount
  }
}

internal unsafe partial class VulkanPrimitiveRenderer {
  internal func ResolveShaderEffectPipelineForTest(effect ShaderEffect) uint64 ->
  primitivePipelines.ResolveShaderEffectPipeline(effect).Raw

  internal prop ShaderEffectPipelineEntryCountForTest int32{
    get -> primitivePipelines.ShaderEffectPipelineEntryCountForTest
  }

  internal prop PinnedShaderEffectPipelineCountForTest int32{
    get -> primitivePipelines.PinnedShaderEffectPipelineCountForTest
  }

  internal prop RetiredShaderEffectPipelineCountForTest int32{
    get -> primitivePipelines.RetiredShaderEffectPipelineCountForTest
  }
}

internal unsafe partial class VulkanSharedPrimitiveState {
  internal func WaitForPipelinePreparationForTest() {
    preparationThread?.Join()
  }
}

internal unsafe partial class VulkanWindowTarget {
  internal func ResolveShaderEffectPipelineForTest(effect ShaderEffect) uint64 {
    guard let renderer = primitiveRenderer else {
      throw InvalidOperationException("Pipeline identity fixture requires a renderer")
    }
    return renderer.ResolveShaderEffectPipelineForTest(effect)
  }

  internal func WaitForPipelinePreparationForTest() {
    runtime?.Runtime.PrimitiveState.WaitForPipelinePreparationForTest()
  }

  internal prop ShaderEffectPipelineEntryCountForTest int32{
    get {
      WaitForPipelinePreparationForTest()
      return primitiveRenderer?.ShaderEffectPipelineEntryCountForTest ?? 0
    }
  }

  internal prop PinnedShaderEffectPipelineCountForTest int32{
    get {
      WaitForPipelinePreparationForTest()
      return primitiveRenderer?.PinnedShaderEffectPipelineCountForTest ?? 0
    }
  }

  internal prop RetiredShaderEffectPipelineCountForTest int32{
    get {
      WaitForPipelinePreparationForTest()
      return primitiveRenderer?.RetiredShaderEffectPipelineCountForTest ?? 0
    }
  }
}

public partial class Window {
  internal func NativeDisplayStateForTest() WindowNativeDisplayStateForTest {
    guard let native = host as SdlHost? else { return WindowNativeDisplayStateForTest{} }
    let nativeWindow = native.NativeWindow
    let flags = SDL.GetWindowFlags(nativeWindow)
    return WindowNativeDisplayStateForTest{
      DisplayId: SDL.GetDisplayForWindow(nativeWindow),
      Fullscreen: (flags & uint64(SDLWindowFlags.Fullscreen)) != 0uL,
    }
  }

  internal func ResolveShaderEffectPipelineForTest(effect ShaderEffect) uint64 ->
  VulkanTargetForTest()!!.ResolveShaderEffectPipelineForTest(effect)
  internal func ShaderEffectPipelineEntryCountForTest() int32 ->
  VulkanTargetForTest()!!.ShaderEffectPipelineEntryCountForTest
  internal func PinnedShaderEffectPipelineCountForTest() int32 ->
  VulkanTargetForTest()!!.PinnedShaderEffectPipelineCountForTest
  internal func RetiredShaderEffectPipelineCountForTest() int32 ->
  VulkanTargetForTest()!!.RetiredShaderEffectPipelineCountForTest
  internal func WaitForPipelinePreparationForTest() {
    VulkanTargetForTest()!!.WaitForPipelinePreparationForTest()
  }
}

package Goo

import Hexa.NET.SDL3
import System
import System.Diagnostics
import System.IO
import System.Numerics
import System.Runtime.CompilerServices
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks
import System.Text.Json

internal data struct VulkanPrimitiveFrameRetentionTestSnapshot {
  internal var SlotIndex int32
  internal var RecordCount int32
  internal var ByteCount VkDeviceSize
  internal var Capacity VkDeviceSize
  internal var BufferGeneration uint64
  internal var PlannedTransferBytes VkDeviceSize
  internal var SkippedTransferBytes VkDeviceSize
  internal var DirtyRecordCount int32
  internal var UploadRangeCount int32
  internal var FullUpload bool
  internal var CpuWriteOperations uint64
  internal var NativeFlushCalls uint64
  internal var RetainedReuse uint64
  internal var LastUseSerial uint64
  internal var Prepared bool
  internal var CpuWrittenBytes uint64
  internal var TotalCpuWrittenBytes uint64
  internal var CpuComparedBytes uint64
  internal var TotalCpuComparedBytes uint64
  internal var HistoryCopiedBytes uint64
  internal var TotalHistoryCopiedBytes uint64
  internal var FlushRequests uint64
  internal var TotalFlushRequests uint64
  internal var SubmittedTransferBytes uint64
  internal var TotalSubmittedTransferBytes uint64
  internal var RecordedCopyCommands uint64
  internal var TotalRecordedCopyCommands uint64
  internal var RecordedBarriers uint64
  internal var TotalRecordedBarriers uint64
  internal var TotalPlannedTransferBytes VkDeviceSize
  internal var TotalSkippedTransferBytes VkDeviceSize
  internal var TotalDirtyRecordCount uint64
  internal var TotalUploadRangeCount uint64
  internal var TotalFullUploads uint64
  internal var TotalCpuWriteOperations uint64
  internal var TotalNativeFlushCalls uint64
  internal var TotalRetainedReuse uint64
}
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
internal data struct VulkanGraphicsTimelineValidationTestSnapshot {
  internal var Threw bool
  internal var MailboxIdle bool
  internal var SerialBefore uint64
  internal var SerialAfter uint64
  internal var MailboxSerial uint64
}
internal data struct VulkanShaderEffectPipelineIdentityTestSnapshot {
  internal var EntryCount int32
  internal var UniquePipelineCount int32
  internal var FirstPipeline uint64
  internal var AllHandlesEqual bool
  internal var SameObjectStable bool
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
internal data struct VulkanScissorTableRetentionTestSnapshot {
  internal var ChainCount uint32
  internal var EntryCount uint32
  internal var CapacityBytes uint64
  internal var RetainedUnchanged bool
  internal var InvalidatedOnChange bool
  internal var HighCardinalitySupported bool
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

  internal func VerifyBusySlotSkipsPlanCompileForTest(root Node?, background Color, dpi Vector2) bool {
    guard let slot = frameSlots.Current else { return false }
    if !slot.InFlight || queueStage != QueueStagePresentPrepare || !initialImageUploadFrame {
      return false
    }
    let savedQueueStage = queueStage
    let savedFrameBegun = frameBegun
    let savedInitialUpload = initialImageUploadFrame
    let savedDeferred = frameRenderDeferred
    let savedRetryable = frameFailureRetryable
    let savedDamage = lastDamageResult
    let savedPreAcquire = preAcquireReady
    let planBefore = DiagnosticCountersSnapshotForTest()[VulkanCounterId.PlanCompileCount]
    var ok = false
    try {
      queueStage = QueueStageIdle
      frameBegun = false
      initialImageUploadFrame = false
      frameRenderDeferred = false
      BeginFrame()
      let beginSkipped = !preAcquireReady && !frameBegun && frameFailureRetryable
        && lastDamageResult == DamageResult.Rendered
      Render(root, nil, background, dpi, nil)
      let planAfter = DiagnosticCountersSnapshotForTest()[VulkanCounterId.PlanCompileCount]
      ok = beginSkipped && planAfter == planBefore && !frameBegun && !frameRendered
    } finally {
      queueStage = savedQueueStage
      frameBegun = savedFrameBegun
      initialImageUploadFrame = savedInitialUpload
      frameRenderDeferred = savedDeferred
      frameFailureRetryable = savedRetryable
      lastDamageResult = savedDamage
      preAcquireReady = savedPreAcquire
    }
    return ok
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
  internal prop SceneCompilerForTest VulkanSceneCompiler { get -> sceneCompiler }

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
  internal func PrimitiveFrameRetentionSnapshotForTest()
  VulkanPrimitiveFrameRetentionTestSnapshot{
    guard let renderer = primitiveRenderer else {
      return VulkanPrimitiveFrameRetentionTestSnapshot{}
    }
    let stats = renderer.PrimitiveFrameStats
    return VulkanPrimitiveFrameRetentionTestSnapshot{
      SlotIndex: stats.SlotIndex,
      RecordCount: stats.RecordCount,
      ByteCount: stats.ByteCount,
      Capacity: stats.Capacity,
      BufferGeneration: stats.BufferGeneration,
      PlannedTransferBytes: stats.PlannedTransferBytes,
      SkippedTransferBytes: stats.SkippedTransferBytes,
      DirtyRecordCount: stats.DirtyRecordCount,
      UploadRangeCount: stats.UploadRangeCount,
      FullUpload: stats.FullUpload,
      CpuWriteOperations: stats.CpuWriteOperations,
      NativeFlushCalls: stats.NativeFlushCalls,
      RetainedReuse: stats.RetainedReuse,
      LastUseSerial: stats.LastUseSerial,
      Prepared: stats.Prepared,
      CpuWrittenBytes: stats.CpuWrittenBytes,
      TotalCpuWrittenBytes: stats.TotalCpuWrittenBytes,
      CpuComparedBytes: stats.CpuComparedBytes,
      TotalCpuComparedBytes: stats.TotalCpuComparedBytes,
      HistoryCopiedBytes: stats.HistoryCopiedBytes,
      TotalHistoryCopiedBytes: stats.TotalHistoryCopiedBytes,
      FlushRequests: stats.FlushRequests,
      TotalFlushRequests: stats.TotalFlushRequests,
      SubmittedTransferBytes: stats.SubmittedTransferBytes,
      TotalSubmittedTransferBytes: stats.TotalSubmittedTransferBytes,
      RecordedCopyCommands: stats.RecordedCopyCommands,
      TotalRecordedCopyCommands: stats.TotalRecordedCopyCommands,
      RecordedBarriers: stats.RecordedBarriers,
      TotalRecordedBarriers: stats.TotalRecordedBarriers,
      TotalPlannedTransferBytes: stats.TotalPlannedTransferBytes,
      TotalSkippedTransferBytes: stats.TotalSkippedTransferBytes,
      TotalDirtyRecordCount: stats.TotalDirtyRecordCount,
      TotalUploadRangeCount: stats.TotalUploadRangeCount,
      TotalFullUploads: stats.TotalFullUploads,
      TotalCpuWriteOperations: stats.TotalCpuWriteOperations,
      TotalNativeFlushCalls: stats.TotalNativeFlushCalls,
      TotalRetainedReuse: stats.TotalRetainedReuse,
    }
  }
  internal func FrameSubmissionSerialsForTest() VulkanFrameSubmissionTestSnapshot -> VulkanFrameSubmissionTestSnapshot {
    Slot0Serial: frameSlots.Slot(0u)?.SubmissionSerial ?? 0uL,
    Slot1Serial: frameSlots.Slot(1u)?.SubmissionSerial ?? 0uL,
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

  internal func GraphicsTimelineValidationRollbackForTest()
  VulkanGraphicsTimelineValidationTestSnapshot{
    guard let activeRuntime = runtime else {
      return VulkanGraphicsTimelineValidationTestSnapshot{}
    }
    let worker = activeRuntime.Runtime.QueueWorker
    let mailbox = worker.CreateMailbox(nil)
    let serialBefore = worker.LastEnqueuedGraphicsSubmissionSerial
    var threw = false
    mailbox.PrepareSubmit(VkCommandBuffer.Null, VkSemaphore.Null, VkSemaphore.Null)
    if !mailbox.BeginSubmit() {
      throw InvalidOperationException("Timeline validation mailbox was not idle")
    }
    try {
      activeRuntime.Runtime.EnqueueGraphicsSubmission(mailbox, serial -> {
        throw InvalidOperationException("timeline validation probe")
      })
    } catch (error InvalidOperationException) {
      threw = true
    }
    return VulkanGraphicsTimelineValidationTestSnapshot{
      Threw: threw,
      MailboxIdle: mailbox.Phase == VulkanQueueMailboxPhase.Idle,
      SerialBefore: serialBefore,
      SerialAfter: worker.LastEnqueuedGraphicsSubmissionSerial,
      MailboxSerial: mailbox.SubmitSerial,
    }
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

  private func BuildScissorTestFrame(radius float32) SceneFrame {
    let frame = SceneFrame(64)
    frame.Reset()
    frame.BeginChunk(1uL, 1uL, ConservativeBounds{ X: 0.0F, Y: 0.0F, Width: 256.0F, Height: 256.0F }, true)
    for i in 0 ... 40 {
      let maskIdx = frame.AddClipMask(ClipMaskRecord{
        StableId: uint64(i + 1),
        Bounds: ConservativeBounds{ X: float32(i * 4), Y: 8.0F, Width: 32.0F, Height: 32.0F },
        ScaleX: 1.0F,
        ScaleY: 1.0F,
        TransformIndex: -1,
        ContentKey: uint64(i + 1),
        AnalyticBox: true,
        RadiusTopLeft: radius,
        RadiusTopRight: radius,
        RadiusBottomRight: radius,
        RadiusBottomLeft: radius,
      })
      let _ = frame.AddClipChain(ClipChainRecord{
        StableId: uint64(i + 100),
        ParentIndex: 0,
        MaskIndex: maskIdx,
        Depth: 1,
        Flags: 0u,
        ContentKey: uint64(i + 100),
      })
    }
    frame.EndChunk()
    return frame
  }

  internal func VerifyScissorTableRetentionForTest() VulkanScissorTableRetentionTestSnapshot {
    guard let activeRuntime = runtime, let activeAllocator = memoryAllocator else {
      return VulkanScissorTableRetentionTestSnapshot{}
    }
    let table = VulkanScissorTable(
      device,
      dispatch,
      activeAllocator,
      activeRuntime.Runtime.PrimitiveState.ClipDescriptorSetLayout,
      activeRuntime.Runtime.MaxStorageBufferRange,
      2,
      nil
    )
    var cmd = VkCommandBuffer.Null
    let commandAlloc = VulkanCommandFactory.CreatePoolAndAllocate(
      device,
      dispatch,
      nil,
      activeRuntime.Runtime.GraphicsFamilyIndex,
      uint32(VkConstants.VK_COMMAND_POOL_CREATE_RESET_COMMAND_BUFFER_BIT),
      VkConstants.VK_COMMAND_BUFFER_LEVEL_PRIMARY,
      1u,
      &cmd
    )
    var beginInfo = VkCommandBufferBeginInfo{
      sType: VkConstants.VK_STRUCTURE_TYPE_COMMAND_BUFFER_BEGIN_INFO,
      flags: uint32(VkConstants.VK_COMMAND_BUFFER_USAGE_ONE_TIME_SUBMIT_BIT),
    }
    try {
      let frameA = BuildScissorTestFrame(1.0F)
      table.BeginBuild(frameA, VkBuffer.Null, 0uL, 0, 0uL)
      for chainId in 1 ... frameA.ClipChainCount {
        let _ = table.ResolveChainId(-1, chainId, 0.0F, 0.0F,
          VkExtent2D{ width: 256u, height: 256u }, VkExtent2D{ width: 256u, height: 256u })
      }
      let first = table.FinishPrepare(nil, 1.0F, 1.0F)
      let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
      table.Record(cmd)
      let _ = dispatch.vkEndCommandBuffer(cmd)
      table.MarkSubmitted(0, 1uL)
      let _ = dispatch.vkResetCommandBuffer(cmd, 0u)

      table.BeginBuild(frameA, VkBuffer.Null, 0uL, 0, 1uL)
      let second = table.FinishPrepare(nil, 1.0F, 1.0F)
      let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
      table.Record(cmd)
      let _ = dispatch.vkEndCommandBuffer(cmd)
      table.MarkSubmitted(0, 2uL)
      let _ = dispatch.vkResetCommandBuffer(cmd, 0u)

      let frameB = BuildScissorTestFrame(6.0F)
      table.BeginBuild(frameB, VkBuffer.Null, 0uL, 0, 2uL)
      let third = table.FinishPrepare(nil, 1.0F, 1.0F)
      let _ = dispatch.vkBeginCommandBuffer(cmd, &beginInfo)
      table.Record(cmd)
      let _ = dispatch.vkEndCommandBuffer(cmd)
      table.MarkSubmitted(0, 3uL)
      table.Collect(3uL)

      return VulkanScissorTableRetentionTestSnapshot{
        ChainCount: uint32(second.ClipChainCount),
        EntryCount: uint32(second.RecordCount),
        CapacityBytes: second.Capacity,
        RetainedUnchanged: !first.Retained && second.Retained,
        InvalidatedOnChange: !third.Retained,
        HighCardinalitySupported: second.MaskCount == 40 && second.RecordCount >= 40,
      }
    } finally {
      table.Dispose()
      dispatch.vkDestroyCommandPool(device, commandAlloc.Pool, nil)
    }
  }
}

public partial class Window {
  private func VulkanTargetForTest() VulkanWindowTarget ? ->
  windowTarget as VulkanWindowTarget?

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

  internal func RequestReadbackForTest() WindowReadbackRequestStatus -> RequestReadbackForTest(64u, 64u)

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
      if let host = native && directWayland {
        if !host.RealizeFramebufferExtentForTest(framebufferWidth, framebufferHeight) { return false }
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

  internal func GraphicsTimelineValidationRollbackForTest()
  VulkanGraphicsTimelineValidationTestSnapshot{
    guard let target = VulkanTargetForTest() else {
      return VulkanGraphicsTimelineValidationTestSnapshot{}
    }
    return target.GraphicsTimelineValidationRollbackForTest()
  }

  internal func PollReadbackForTest() VkResult {
    guard let target = VulkanTargetForTest() else {
      return VkConstants.VK_NOT_READY
    }
    return target.PollReadback()
  }

  internal func TakeReadbackForTest() VulkanReadbackResult? {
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

  internal func InputQueueWheelForTest(x float64, y float64, dx float64, dy float64) {
    input.QueuePointerWheel(float32(x), float32(y), float32(dx), float32(dy), KeyModifiers{})
  }

  internal func InputQueueKeyPressForTest(key Key) {
    input.QueueKeyPress(key, KeyModifiers{})
  }

  internal func InputQueueKeyReleaseForTest(key Key) {
    input.QueueKeyRelease(key)
  }

  internal func PrimitiveFrameRetentionSnapshotForTest()
  VulkanPrimitiveFrameRetentionTestSnapshot{
    guard let target = VulkanTargetForTest() else {
      return VulkanPrimitiveFrameRetentionTestSnapshot{}
    }
    return target.PrimitiveFrameRetentionSnapshotForTest()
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
          firstCtrl = modifiers.Ctrl
          nativeCtrlOnFirstRelease =
            (SDL.GetModState() & uint16(SDL.SDL_KMOD_LCTRL)) != uint16(0)
        }
        if releases == 1 { secondCtrl = modifiers.Ctrl }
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

    internal func AbortPrimitiveMetrics(window Window, finish bool) VulkanPrimitiveFrameStats ->
    window.AbortPrimitiveMetricsForTest(finish)

    internal func VerifyFlushMetrics(window Window) {
      window.VerifyFlushMetricsForTest()
    }

    internal func ShaderEffectProgramId(effect ShaderEffect) uint64 -> effect.ProgramId

    internal func ResolvePipelineIdentity(window Window, effects []ShaderEffect,
      warmEffect ShaderEffect) VulkanShaderEffectPipelineIdentityTestSnapshot ->
    window.ResolvePipelineIdentityForTest(effects, warmEffect)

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

    internal func VerifyShaderEffectDigestCollision(window Window,
      first ShaderEffectProgram, second ShaderEffectProgram) bool ->
    window.VerifyShaderEffectDigestCollisionForTest(first, second)

    internal func RejectShaderEffectWithoutVulkanArtifact(
      window Window, effect ShaderEffect) bool ->
    window.RejectShaderEffectWithoutVulkanArtifactForTest(effect)

    internal func ShaderEffectVerifyPresentationRetirement() {
      let retirement = VulkanPresentationRetirement(4u, 2u)
      let completed = retirement.RecordPresent(1uL, 0u)
      retirement.CompletePresent(completed)
      if retirement.TryBindPriorSameImageToCompletion(1uL, 0u, 0u, 1uL) {
        throw InvalidOperationException("completed presentation required a retirement bind")
      }
      retirement.RecordPresent(1uL, 0u)
      if !retirement.TryBindPriorSameImageToCompletion(1uL, 0u, 1u, 2uL) {
        throw InvalidOperationException("unresolved presentation did not bind")
      }
      if retirement.TryBindPriorSameImageToCompletion(1uL, 0u, 1u, 2uL) {
        throw InvalidOperationException("presentation retirement accepted a duplicate bind")
      }
      if retirement.CollectCompleted(1u, 2uL) != 1 {
        throw InvalidOperationException("bound presentation did not retire")
      }
    }

    internal func DiagnosticCounters(window Window) VulkanDiagnosticCounterSnapshot -> window.DiagnosticCountersSnapshotForTest()
    internal func ImageResourceStats(window Window) VulkanImageResourceStats ->
    window.ImageResourceStatsForTest()
    internal func VerifyScissorTableRetention(window Window)
    VulkanScissorTableRetentionTestSnapshot{
      guard let target = window.CaptureTargetForTest() else {
        return VulkanScissorTableRetentionTestSnapshot{}
      }
      return target.VerifyScissorTableRetentionForTest()
    }
    internal func ScissorTableStats(window Window) VulkanScissorTableStats ->
      window.CaptureTargetForTest()?.ScissorTableStatsForTest() ?? VulkanScissorTableStats{}
    internal func CaptureTarget(window Window) VulkanWindowTarget ? -> window.CaptureTargetForTest()

    internal func CompleteRenderWork(window Window, timeoutMs int32) {
      SdlRuntime.PumpEvents(Int32.MaxValue)
      window.DrainLiveResizeQueue(timeoutMs, true)
      SdlRuntime.PumpEvents(Int32.MaxValue)
      window.PollQueueCompletionForTest()
    }

    internal func ForceRender(window Window, dt float64,
      timeoutSeconds float64 = 15.0, waitForPresentation bool = false) {
        let baseline = window.FrameSubmissionSerialsForTest()
        let presented = window.PresentationAcceptedIndexForTest
        window.ForceRenderForTest(dt)
        let deadline = Stopwatch.GetTimestamp()
        +int64(float64(Stopwatch.Frequency) * timeoutSeconds)
        var accepted = false
        while Stopwatch.GetTimestamp() < deadline {
          SdlRuntime.PumpEvents(Int32.MaxValue)
          window.PollQueueCompletionForTest()
          let current = window.FrameSubmissionSerialsForTest()
          accepted = (current.Slot0Serial != baseline.Slot0Serial
            || current.Slot1Serial != baseline.Slot1Serial)
            && (!waitForPresentation || window.PresentationAcceptedIndexForTest != presented)
          let pending = window.RuntimeQueueWorkPendingForTest()
          if accepted && !pending {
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
    internal func VerifyOrderedPointerModifiers() {
      using let host = SdlHost("Goo ordered input", 64, 64, 0, 0, false,
        WindowState.Normal, true, false, false, false,
        (x int32, y int32) -> WindowHitResult.Normal)
      PumpNativeEvents()
      host.VerifyOrderedPointerModifiersForTest()
    }
    internal func VerifyPreventedKeyRepeat() {
      let cell = PreventedKeyRepeatCell{}
      let window = Window{
        Title: "Goo prevented key repeat", Size: LayoutSize(200, 100),  Root: cell,
      }.Open()
      try {
        let ready = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10
        while (!window.IsVisible || !cell.Handle.IsMounted) && Stopwatch.GetTimestamp() < ready {
          PumpNativeEvents()
          window.PumpScheduled(0.0)
          Thread.Sleep(1)
        }
        if !window.IsVisible || !cell.Handle.Focus() {
          throw InvalidOperationException("Prevented repeat window did not become ready")
        }
        window.InputForTest.QueueKeyPress(Key.Down, KeyModifiers{})
        let end = Stopwatch.GetTimestamp() + Stopwatch.Frequency
        while Stopwatch.GetTimestamp() < end {
          PumpNativeEvents()
          window.PumpScheduled(0.0)
          Thread.Sleep(1)
        }
        window.InputForTest.QueueKeyRelease(Key.Down)
        window.PumpScheduled(0.0)
        Console.WriteLine("native prevented Down hold: presses=${cell.Presses} repeats=${cell.Repeats}")
        if cell.Repeats < 10 { throw InvalidOperationException("Prevented Down did not repeat") }
      } finally {
        window.RequestClose()
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5
        while window.IsOpen && Stopwatch.GetTimestamp() < deadline {
          PumpNativeEvents()
          window.PumpScheduled(0.0)
          Thread.Sleep(1)
        }
      }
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

    internal func Request(window Window) WindowReadbackRequestStatus -> window.RequestReadbackForTest()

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

    internal func GraphicsTimelineValidationRollback(window Window)
    VulkanGraphicsTimelineValidationTestSnapshot ->
    window.GraphicsTimelineValidationRollbackForTest()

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

    internal func Take(window Window) VulkanReadbackResult ? -> window.TakeReadbackForTest()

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
    internal func PrimitiveFrameRetention(window Window)
    VulkanPrimitiveFrameRetentionTestSnapshot -> window.PrimitiveFrameRetentionSnapshotForTest()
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

    internal func DrainWindowQueue(window Window, timeoutMs int32) {
      let timeoutTicks = int64(float64(Stopwatch.Frequency) * float64(timeoutMs) / 1000.0)
      let start = Stopwatch.GetTimestamp()
      while RuntimeQueueWorkPending(window) {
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
  internal func PipelineIdentityForTest(effects []ShaderEffect,
    warmEffect ShaderEffect) VulkanShaderEffectPipelineIdentityTestSnapshot{
      var firstPipeline VkPipeline
      var allHandlesEqual = true
      var uniquePipelineCount int32
      for effect in effects {
        let pipeline = ResolveShaderEffectPipeline(effect)
        if firstPipeline == VkPipeline.Null {
          firstPipeline = pipeline
          uniquePipelineCount = 1
        } else if pipeline != firstPipeline {
          allHandlesEqual = false
          uniquePipelineCount++
        }
      }
      let beforeWarm = ShaderEffectPipelineEntryCountForTest
      let warmPipeline = ResolveShaderEffectPipeline(warmEffect)
      var warmIndex int32
      var sameObjectStable = warmPipeline == firstPipeline
      while warmIndex < 4096 {
        sameObjectStable = sameObjectStable
          && ResolveShaderEffectPipeline(warmEffect) == warmPipeline
        warmIndex++
      }
      sameObjectStable = sameObjectStable
        && ShaderEffectPipelineEntryCountForTest == beforeWarm
      return VulkanShaderEffectPipelineIdentityTestSnapshot{
        EntryCount: ShaderEffectPipelineEntryCountForTest,
        UniquePipelineCount: uniquePipelineCount,
        FirstPipeline: firstPipeline.Raw,
        AllHandlesEqual: allHandlesEqual,
        SameObjectStable: sameObjectStable,
      }
    }

  internal func VerifyDigestCollisionForTest(
    first ShaderEffectProgram, second ShaderEffectProgram) bool{
      let firstDigest = first.VulkanSpirvDigest
      let secondDigest = second.VulkanSpirvDigest
      if firstDigest.Length != secondDigest.Length {
        return false
      }
      Array.Copy(firstDigest, secondDigest, firstDigest.Length)
      let before = ShaderEffectPipelineEntryCountForTest
      let firstPipeline = ResolveShaderEffectPipeline(ShaderEffect(first))
      let secondPipeline = ResolveShaderEffectPipeline(ShaderEffect(second))
      return firstPipeline != VkPipeline.Null && secondPipeline != VkPipeline.Null
        && firstPipeline != secondPipeline
        && ShaderEffectPipelineEntryCountForTest == before + 1
    }

  internal func RejectMissingArtifactForTest(effect ShaderEffect) bool {
    try {
      ResolveShaderEffectPipeline(effect)
      return false
    } catch (error NotSupportedException) {
      return true
    }
  }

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
  internal func PipelineIdentityForTest(effects []ShaderEffect,
    warmEffect ShaderEffect) VulkanShaderEffectPipelineIdentityTestSnapshot ->
  primitivePipelines.PipelineIdentityForTest(effects, warmEffect)

  internal func ResolveShaderEffectPipelineForTest(effect ShaderEffect) uint64 ->
  primitivePipelines.ResolveShaderEffectPipeline(effect).Raw

  internal func VerifyShaderEffectDigestCollisionForTest(
    first ShaderEffectProgram, second ShaderEffectProgram) bool ->
  primitivePipelines.VerifyDigestCollisionForTest(first, second)

  internal func RejectShaderEffectWithoutVulkanArtifactForTest(effect ShaderEffect) bool ->
  primitivePipelines.RejectMissingArtifactForTest(effect)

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
  internal func PipelineIdentityForTest(effects []ShaderEffect,
    warmEffect ShaderEffect) VulkanShaderEffectPipelineIdentityTestSnapshot{
      guard let renderer = primitiveRenderer else {
        throw InvalidOperationException("Pipeline identity fixture requires a renderer")
      }
      return renderer.PipelineIdentityForTest(effects, warmEffect)
    }

  internal func ResolveShaderEffectPipelineForTest(effect ShaderEffect) uint64 {
    guard let renderer = primitiveRenderer else {
      throw InvalidOperationException("Pipeline identity fixture requires a renderer")
    }
    return renderer.ResolveShaderEffectPipelineForTest(effect)
  }

  internal func VerifyShaderEffectDigestCollisionForTest(
    first ShaderEffectProgram, second ShaderEffectProgram) bool{
      guard let renderer = primitiveRenderer else {
        throw InvalidOperationException("Pipeline identity fixture requires a renderer")
      }
      return renderer.VerifyShaderEffectDigestCollisionForTest(first, second)
    }

  internal func RejectShaderEffectWithoutVulkanArtifactForTest(effect ShaderEffect) bool {
    guard let renderer = primitiveRenderer else {
      throw InvalidOperationException("Pipeline identity fixture requires a renderer")
    }
    return renderer.RejectShaderEffectWithoutVulkanArtifactForTest(effect)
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

internal unsafe partial class VulkanPrimitiveRenderer {
  internal func AbortPrimitiveMetricsForTest(finish bool) VulkanPrimitiveFrameStats {
    let data = primitiveFrameData
    data.BeginPrepare(0, 1000uL, 8, 123uL, uint64.MaxValue)
    var record = VulkanPrimitiveGpuRecord{}
    let count = finish ? 1000 : 1
    for index in 0 ... count {
      data.WriteRecord(index, ref record)
    }
    data.WriteEffectData([]uint8{ 1, 2, 3, 4, 5, 6, 7, 8 }, 8)
    if finish { data.FinishPrepare() }
    data.Abort(0)
    return data.LastStats
  }
}

internal unsafe partial class VulkanWindowTarget {
  internal func AbortPrimitiveMetricsForTest(finish bool) VulkanPrimitiveFrameStats {
    var attempts = 0
    while !WaitForGpu() {
      if attempts >= 1000 { throw InvalidOperationException("Metrics fixture requires completed queue work") }
      Thread.Sleep(1)
      attempts++
    }
    guard let renderer = primitiveRenderer else { throw InvalidOperationException("Renderer missing") }
    return renderer.AbortPrimitiveMetricsForTest(finish)
  }

  internal func VerifyFlushMetricsForTest() {
    guard let allocator = memoryAllocator else { throw InvalidOperationException("Allocator missing") }
    let creation = VulkanBufferFactory.CreateMapped(device, dispatch, allocator, nil,
      128uL, uint32(VkConstants.VK_BUFFER_USAGE_TRANSFER_SRC_BIT), VulkanMemoryPolicy.HostVisibleCoherentCached)
    let allocation = creation.Allocation
    let coherent = allocation.hostCoherent
    try {
      allocation.hostCoherent = true
      let skipped = allocator.FlushBeforeSubmit(allocation, 0uL, 128uL, out var skippedCall)
      allocation.hostCoherent = false
      let flushed = allocator.FlushBeforeSubmit(allocation, 0uL, 128uL, out var nativeCall)
      if skipped != VkConstants.VK_SUCCESS || skippedCall
        || flushed != VkConstants.VK_SUCCESS || !nativeCall{
          throw InvalidOperationException("Native flush call accounting is incorrect")
        }
    } finally {
      allocation.hostCoherent = coherent
      let destroyBuffer = dispatch.vkDestroyBuffer
      destroyBuffer(device, creation.Buffer, nil)
      allocator.Release(allocation)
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

  internal func AbortPrimitiveMetricsForTest(finish bool) VulkanPrimitiveFrameStats ->
  VulkanTargetForTest()!!.AbortPrimitiveMetricsForTest(finish)
  internal func VerifyFlushMetricsForTest() {
    VulkanTargetForTest()!!.VerifyFlushMetricsForTest()
  }
  internal func ResolvePipelineIdentityForTest(effects []ShaderEffect,
    warmEffect ShaderEffect) VulkanShaderEffectPipelineIdentityTestSnapshot ->
  VulkanTargetForTest()!!.PipelineIdentityForTest(effects, warmEffect)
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
  internal func VerifyShaderEffectDigestCollisionForTest(
    first ShaderEffectProgram, second ShaderEffectProgram) bool ->
  VulkanTargetForTest()!!.VerifyShaderEffectDigestCollisionForTest(first, second)
  internal func RejectShaderEffectWithoutVulkanArtifactForTest(effect ShaderEffect) bool ->
  VulkanTargetForTest()!!.RejectShaderEffectWithoutVulkanArtifactForTest(effect)
}

internal class PreventedKeyRepeatCell : Cell {
  internal let Handle ElementHandle = ElementHandle()
  internal var Presses int32
  internal var Repeats int32

  override func Build() Blob -> Container{
    Handle: Handle, Focusable: true, Width: Percent(100), Height: Percent(100),
    OnKeyDown: (event KeyEvent) -> {
      Presses++
      if event.Repeat { Repeats++ }
      event.PreventDefault()
    },
  }
}

internal class LayerGeometryCell : Cell {
  internal let Handle ElementHandle = ElementHandle()
  internal let Content ElementHandle = ElementHandle()
  internal let ContentWidth State[int32] = State[int32](0)

  internal var Clicks int32

  override func Build() Blob -> Button{
    Handle: Handle, Width: Percent(100), Height: Percent(100),
    OnClick: () -> { Clicks++ },
    Container{Handle: Content, Width: float64(ContentWidth.Value), Height: 1, FlexShrink: 0},
  }
}

public class LayerWindowCloseSmoke {
  shared {
    public func RunFailure(protocolError bool) {
      let window = Window{ Title: "Layer window failure", Root: LayerGeometryCell(),
        LayerShell: LayerWindowOptions{ Width: 160, Height: 100 } }.Open()
      let native = window.SdlHostForTest()!!
      if !window.IsVisible { throw InvalidOperationException("The layer window did not configure") }
      if protocolError {
        unsafe {
          let properties = SDL.GetWindowProperties(native.NativeWindow)
          let surface = nint(SDL.GetPointerProperty(properties, "SDL.window.wayland.surface", nil))
          let setBufferScale = 8u
          var invalidScale = BackdropWaylandArgument{}
          WaylandBackdrop.wl_proxy_marshal_array(surface, setBufferScale, &invalidScale)
        }
        native.Hide()
      } else {
        if native.Hide() != WindowOperationResult.Accepted {
          throw InvalidOperationException("The layer window did not hide")
        }
        Console.WriteLine("layer-window-disconnect: ready")
        Console.ReadLine()
        native.RequestActivation()
      }
      Application.Run(window)
    }

    public func RunResize() {
      let root = LayerGeometryCell()
      let window = Window{ Title: "Layer window resize", Root: root, UiScale: 1.0F,
        LayerShell: LayerWindowOptions{ Width: 412, Height: 64 } }.Open()
      try {
        let native = window.SdlHostForTest()!!
        let target = window.CaptureTargetForTest()!!
        WindowReadbackTestFixture.ForceRender(window, 0.0, 5.0, true)
        WaitForLayerFrame(native)
        window.RuntimeHoldNextQueueSubmitForTest()
        try {
          window.ForceRenderForTest(0.0)
          if !window.RuntimeWaitForHeldQueueCallForTest(5000) {
            throw InvalidOperationException("The old-size layer frame did not reach its held submission")
          }
          native.SetLayerGeometry(LayerWindowOptions{ Width: 476, Height: 128 })
          let deadline = Environment.TickCount64 + 5000L
          while window.NativeWidth != 476 || window.NativeHeight != 128 {
            if Environment.TickCount64 >= deadline { throw InvalidOperationException("The layer resize did not configure") }
            SdlRuntime.WaitEventsBounded(20, 64)
            native.RefreshMetricsIfChanged()
          }
        } finally { VulkanSharedRuntime.ReleaseHeldQueueCallForTest() }
        let deadline = Environment.TickCount64 + 5000L
        while target.QueueWorkPending {
          if Environment.TickCount64 >= deadline { throw InvalidOperationException("The old-size layer frame did not retire") }
          target.PollQueueCompletion()
          SdlRuntime.WaitEventsBounded(20, 64)
        }
        WindowReadbackTestFixture.ForceRender(window, 0.0, 5.0, true)
        WaitForLayerFrame(native)
        let bounds = root.Handle.RawBorderBox
        if bounds.Width != 476.0 || bounds.Height != 128.0 {
          throw InvalidOperationException("The first resized layer frame did not lay out at the configured size")
        }
        CheckContentGrowth(window, root)
      } finally { window.CloseAfterRun() }
      Console.WriteLine("layer-window-resize-layout: passed")
    }

    public func RunInputRegion() {
      let background = Window{Title: "Input region background", Root: Cell{},
        State: WindowState.Fullscreen, Decorated: false, UiScale: 1.0F}.Open()
      try {
        let initial = LayerWindowOptions{Layer: WindowLayer.Overlay, Width: 160, Height: 100,
          Anchors: LayerWindowAnchor.Top | LayerWindowAnchor.Left}
        let window = Window{Title: "Input region layer", Root: Cell{}, UiScale: 1.0F,
          LayerShell: initial}.Open()
        let backgroundHost = background.SdlHostForTest()!!
        let layerHost = window.SdlHostForTest()!!
        try {
          var xdg bool
          backgroundHost.PointerPressed += (id, device, x, y, button, buttons, pressure, mods) -> {
            Console.WriteLine(xdg && y < 64.0F ? "click outside xdg region" : "click background")
          }
          window.InputActivity += kind -> {
            if kind == WindowInputKind.PointerDown { Console.WriteLine("click layer") }
          }
          let pumpUntil Action[Func[bool]] = ready -> {
            let deadline = Environment.TickCount64 + 10000L
            while !ready() {
              if Environment.TickCount64 >= deadline { throw InvalidOperationException("Input region fixture timed out") }
              background.Pump(0.0)
              window.Pump(0.0)
              Thread.Sleep(1)
            }
          }
          pumpUntil(() -> background.PresentationAcceptedIndexForTest > 0uL
            && window.PresentationAcceptedIndexForTest > 0uL)
          let rectangles = []ElementRect{ElementRect{Y: 64, Width: 260, Height: 40}}
          var command = "set"
          while command != "quit" {
            let active = command == "xdg" ? background : window
            let activeHost = command == "xdg" ? backgroundHost : layerHost
            pumpUntil(() -> !active.QueueWorkPending && activeHost.WaylandVulkanFrameReady())
            let before = active.PresentationAcceptedIndexForTest
            let result = switch command {
              case "set": window.SetInputRegion(rectangles)
              case "resize": window.SetLayerGeometry(LayerWindowOptions{Layer: initial.Layer, Anchors: initial.Anchors,
                Width: 200, Height: 120})
              case "scale": {
                Console.WriteLine("scale pending")
                WindowOperationResult.Accepted
              }
              case "empty": window.SetInputRegion(Array.Empty[ElementRect]())
              case "reset": window.SetInputRegion(nil)
              case "xdg": {
                xdg = true
                if window.Hide() != WindowOperationResult.Accepted {
                  throw InvalidOperationException("Could not hide the layer window")
                }
                background.SetInputRegion(rectangles)
              }
              case _: throw InvalidOperationException("Unexpected region test command: $command")
            }
            if result != WindowOperationResult.Accepted { throw InvalidOperationException("Input region command failed: $command") }
            pumpUntil(() -> active.PresentationAcceptedIndexForTest > before
              && !active.QueueWorkPending && activeHost.WaylandVulkanFrameReady() && (!xdg || !window.IsVisible)
              && (command != "resize" || window.NativeWidth == 200 && window.NativeHeight == 120)
              && (command != "scale" || window.PixelScale == 2.0))
            Console.WriteLine("ready $command")
            let read = Task.Run[string?](() -> Console.ReadLine())
            pumpUntil(() -> read.IsCompleted)
            command = read.Result ?? "quit"
          }
        } finally { window.CloseAfterRun() }
      } finally { background.CloseAfterRun() }
    }

    private func CheckContentGrowth(window Window, root LayerGeometryCell) {
      var started int64
      var accepted bool
      root.Content.MetricsChanged += metrics -> {
        if started != 0 || metrics.BorderBox.Width != 540.0 { return }
        if window.NativeWidth != 476 { throw InvalidOperationException("Expected growth in the old layout") }
        Console.Error.WriteLine("layer-window-content-growth: requested")
        started = Stopwatch.GetTimestamp()
        if window.SetLayerGeometry(LayerWindowOptions{Width: 500, Height: 128}) != WindowOperationResult.Accepted
          || window.SetLayerGeometry(LayerWindowOptions{
            Width: 580, Height: 128, Anchors: LayerWindowAnchor.Left | LayerWindowAnchor.Right,
            MarginLeft: 20, MarginRight: 20,
          }) != WindowOperationResult.Accepted {
          throw InvalidOperationException("The layer content size request was not accepted")
        }
      }
      window.PresentationAccepted += receipt -> {
        if started == 0 || receipt.AcceptedTicks < started { return }
        if root.Content.RawBorderBox.Width > float64(window.NativeWidth) {
          throw InvalidOperationException("The grown layer content was submitted at the old size")
        }
        accepted = window.NativeWidth == 540
        window.RequestClose()
      }
      root.ContentWidth.Value = 540
      window.After(1500.0, () -> window.RequestClose())
      Window.RunLiveWindowScheduler()
      if !accepted { throw InvalidOperationException("The superseding, clamped layer size did not present") }
    }

    public func Run() {
      CheckLiveGeometry()
      for hide in []bool{false, true} {
        let root = LayerGeometryCell()
        let window = Window{ Title: "Layer window close", Root: root, UiScale: 1.0F,
          LayerShell: LayerWindowOptions{ Width: 160, Height: 100,
            KeyboardInteractivity: LayerWindowKeyboardInteractivity.Exclusive } }.Open()
        if window.Hide() != WindowOperationResult.Accepted || window.IsVisible
          || window.SetLayerGeometry(LayerWindowOptions{ Width: 160, Height: 100 }) != WindowOperationResult.Accepted
          || window.Show(false) != WindowOperationResult.Accepted {
          throw InvalidOperationException("Layer surface did not hide, change keyboard mode and show before its first present")
        }
        let remapDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5
        while !window.IsVisible && Stopwatch.GetTimestamp() < remapDeadline {
          window.Pump(0.0)
          Thread.Sleep(1)
        }
        if !window.IsVisible {
          throw InvalidOperationException("Layer surface did not remap before its first present")
        }
        WindowReadbackTestFixture.ForceRender(window, 0.0, 15.0, true)
        if !hide {
          WindowReadbackTestFixture.InputQueuePointerPress(window, 10.0, 10.0)
          WindowReadbackTestFixture.InputQueuePointerRelease(window, 10.0, 10.0)
          window.InputForTest.Drain(window.Tree, window.ResolverForTest, 0.0, nil)
          if root.Clicks != 1 || window.IsFocused || window.InputForTest.FocusedNode() != nil {
            throw InvalidOperationException("The remapped pointer-only layer did not click without focus")
          }
        }
        let target = window.CaptureTargetForTest()!!
        let native = window.SdlHostForTest()!!
        WaitForLayerFrame(native)
        if !hide { CheckFramePacing(window, target, native) }
        window.RuntimeHoldNextQueueSubmitForTest()
        window.ForceRenderForTest(0.0)
        if !window.RuntimeWaitForHeldQueueCallForTest(5000) {
          throw InvalidOperationException("Layer frame did not reach held submission")
        }
        if native.Hide() != WindowOperationResult.Accepted {
          throw InvalidOperationException("Layer surface did not hide")
        }
        VulkanSharedRuntime.ReleaseHeldQueueCallForTest()
        for _ in 0 ... 2000 {
          target.PollQueueCompletion()
          if target.PresentPrepareForTest { break }
          Thread.Sleep(1)
        }
        if !target.PresentPrepareForTest || native.PrepareFirstPresent() {
          throw InvalidOperationException("Hidden layer frame did not stop at present preparation")
        }
        if hide {
          using let watchdog = Timer(_ -> {
            Environment.FailFast("Layer hide did not finish within five seconds")
          }, nil, 5000, Timeout.Infinite)
          if window.Hide() != WindowOperationResult.Accepted
            || target.QueueWorkPending || target.RetirementWorkPending {
            throw InvalidOperationException("Layer hide did not retire its pending frame")
          }
        }
        window.RequestClose()
        for _ in 0 ... 2000 {
          SdlRuntime.PumpEvents(64)
          window.PumpScheduled(0.0)
          if !window.IsOpen { break }
          Thread.Sleep(1)
        }
        if window.IsOpen { throw InvalidOperationException("Layer close did not finish within 2000 passes") }
      }
      Console.WriteLine("layer-window-close: close=passed hide=passed")
    }

    private func WaitForLayerFrame(native SdlHost) {
      let deadline = Environment.TickCount64 + 5000L
      while !native.WaylandVulkanFrameReady() && Environment.TickCount64 < deadline {
        SdlRuntime.WaitEventsBounded(100, 64)
      }
      if !native.WaylandVulkanFrameReady() {
        throw InvalidOperationException("Visible layer frame callback did not arrive")
      }
    }

    private func CheckFramePacing(window Window, target VulkanWindowTarget, native SdlHost) {
      let presented = window.PresentationAcceptedIndexForTest
      window.ForceRenderForTest(0.0)
      let deadline = Environment.TickCount64 + 5000L
      while window.PresentationAcceptedIndexForTest == presented && Environment.TickCount64 < deadline {
        target.PollQueueCompletion()
        Thread.Sleep(1)
      }
      if window.PresentationAcceptedIndexForTest == presented || native.WaylandVulkanFrameReady() {
        throw InvalidOperationException("Layer present did not leave a Wayland frame callback pending")
      }
      window.ForceRenderForTest(0.0)
      if target.QueueWorkPending {
        throw InvalidOperationException("Layer frame queued work before the previous callback was dispatched")
      }
      WaitForLayerFrame(native)
      Console.WriteLine("layer-window-pacing: pending callback prevented another submission and then woke rendering")
    }

    private func CheckLiveGeometry() {
      let root = LayerGeometryCell()
      let window = Window{ Title: "Layer window geometry", UiScale: 1.0F,
        Root: root,
        LayerShell: LayerWindowOptions{
          Anchors: LayerWindowAnchor.Bottom | LayerWindowAnchor.Left | LayerWindowAnchor.Right,
          Width: 0, Height: 40, ExclusiveZone: 40,
        } }.Open()
      try {
        let display = window.GetDisplays()[0].Bounds
        if window.SetLayerGeometry(LayerWindowOptions{ Namespace: "other" }) != WindowOperationResult.Unsupported {
          throw InvalidOperationException("The layer window accepted a namespace change")
        }
        let sizes = [](int32, int32){ (300, 48), (48, int32(display.Height) - 16) }
        let options = []LayerWindowOptions{
          LayerWindowOptions{ Anchors: LayerWindowAnchor.Bottom, Width: 300, Height: 48,
            ExclusiveZone: 48, MarginBottom: 6 },
          LayerWindowOptions{ Anchors: LayerWindowAnchor.Left | LayerWindowAnchor.Top | LayerWindowAnchor.Bottom,
            Width: 48, Height: 0, ExclusiveZone: 54, MarginTop: 7, MarginBottom: 9, MarginLeft: 6 },
        }
        let target = window.CaptureTargetForTest()!!
        var index = -1
        var started int64
        var generation uint64
        var worstMs float64
        let change Action = () -> {
          if window.QueueWorkPending {
            throw InvalidOperationException("The layer window was not idle before the geometry request")
          }
          generation = target.CurrentPresentGeneration
          started = Stopwatch.GetTimestamp()
          if window.SetLayerGeometry(options[index]) != WindowOperationResult.Accepted {
            throw InvalidOperationException("The layer geometry request was not accepted")
          }
        }
        window.PresentationAccepted += receipt -> {
          if index < 0 {
            let bounds = root.Handle.RawBorderBox
            if window.NativeWidth != int32(display.Width) || window.NativeHeight != 40
              || bounds.Width != display.Width || bounds.Height != 40.0 {
              throw InvalidOperationException("The first layer presentation did not use the configured size")
            }
            index = 0
            window.After(400.0, change)
            return
          }
          if started == 0 || receipt.AcceptedTicks < started || target.CurrentPresentGeneration == generation { return }
          let (width, height) = sizes[index]
          let bounds = root.Handle.RawBorderBox
          if window.NativeWidth != width || window.NativeHeight != height
            || bounds.Width != float64(width) || bounds.Height != float64(height) { return }
          let elapsedMs = Stopwatch.GetElapsedTime(started, receipt.AcceptedTicks).TotalMilliseconds
          Console.WriteLine("layer-window-geometry: ${width}x$height present accepted in ${elapsedMs.ToString("F1")} ms")
          worstMs = Math.Max(worstMs, elapsedMs)
          started = 0
          index++
          if index == sizes.Length { window.RequestClose() }
          else { window.After(400.0, change) }
        }
        window.After(15000.0, () -> window.RequestClose())
        Window.RunLiveWindowScheduler()
        if index != sizes.Length || worstMs >= 100.0 {
          throw InvalidOperationException("Expected both layer resizes to present in under 100 ms, got $index presents and worst ${worstMs.ToString("F1")} ms")
        }
      } finally { window.CloseAfterRun() }
      Console.WriteLine("layer-window-geometry: native resize and content relayout passed")
    }
  }
}

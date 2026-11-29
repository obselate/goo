package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Numerics
import System.Threading

internal unsafe partial class VulkanWindowTarget : IDisposable, FrameProfileSink, WindowRenderTarget, IVulkanRecoveryParticipant {
  public event PresentationAccepted Action[int64]
  shared {
    private var terminalTargets List[VulkanWindowTarget]? = nil
    internal func RetainTerminalTarget(target VulkanWindowTarget) {
      if terminalTargets == nil {
        terminalTargets = List[VulkanWindowTarget]()
      }
      terminalTargets!!.Add(target)
    }

  }

  private let host VulkanSurfaceHost
  private let diagnosticWindowHandle uint64
  private var diagnostics VulkanDiagnostics? = nil
  private var timestampState VulkanDiagnosticTimestampState? = nil
  private var validation VulkanDiagnosticsValidation? = nil
  private let sceneCompiler VulkanSceneCompiler
  private let presentationRetirement VulkanPresentationRetirement
  private var runtime VulkanSharedLease? = nil
  private var queueMailbox VulkanQueueMailbox? = nil
  private let validateGraphicsSubmission Action[uint64]
  private var completedGraphicsSubmissionSerial uint64
  private var objectAccounting VulkanObjectAccounting? = nil
  private var sharedObjectAccounting VulkanObjectAccounting? = nil
  private var windowObjectAccounting VulkanObjectAccounting? = nil
  private var memoryAllocator VulkanMemoryAllocator? = nil
  private var imageResources VulkanImageResources? = nil
  private var imageScene VulkanImageScene? = nil
  private var textAtlas VulkanTextAtlasSet? = nil
  private var colorGlyphAtlas VulkanColorGlyphAtlas? = nil
  private var textScene VulkanTextScene? = nil
  private var textAtlasDiagnosticsToken uint64
  private var clipMaskFrameStarted bool
  private var clipMaskFramePrepared bool
  private var clipMaskFrameStats VulkanScissorTableStats
  private var clipMaskFrameTotals VulkanScissorTableTotals
  private var instance VkInstance = VkInstance.Null
  private var instanceDispatch VkInstanceDispatch = VkInstanceDispatch{}
  private var getProcAddress nint = nint(0)
  private var instanceMaintenanceVariant VulkanSwapchainMaintenanceVariant
  private var swapchainMaintenanceVariant VulkanSwapchainMaintenanceVariant
  private var portabilitySubsetSupported bool
  private var memoryBudgetSupported bool
  private var formatModifierQueryAvailable bool
  private var physicalDevice VkPhysicalDevice = VkPhysicalDevice.Null
  private var device VkDevice = VkDevice.Null
  private var dispatch VkDeviceDispatch = VkDeviceDispatch{}
  private var instanceDestroyAvailable bool
  private var deviceDestroyAvailable bool
  private var debugUtilsEnabled bool
  private var validationMessenger VkDebugUtilsMessengerEXT = VkDebugUtilsMessengerEXT.Null
  private var validationMessengerCreated bool
  private var timestampValidBits uint32
  private var timestampPeriod float32
  private var timestampComputeAndGraphics VkBool32 = VkConstants.VK_FALSE
  private var deviceFacts VulkanSharedDeviceFacts
  private var queue VkQueue = VkQueue.Null
  private var presentQueue VkQueue = VkQueue.Null
  private var queueFamilyIndex uint32 = 0u
  private var presentFamilyIndex uint32 = 0u
  private var graphicsFamilyQueueCount uint32 = 1u
  private var deviceCapabilities VulkanDeviceCapabilities
  private var surface VkSurfaceKHR = VkSurfaceKHR.Null
  private var surfaceCreated bool
  private var vulkanLoaded bool
  private var deviceWaitIdleAddress nint = nint(0)
  private var commandPool VkCommandPool = VkCommandPool.Null
  private var commandBufferObjectCount int32
  private var preAcquireReady bool
  private var presentRequiredDemand bool
  private var forceRenderDemand bool
  private var unpresentedCompilePending bool
  private var lastDamageResult DamageResult = DamageResult.Unchanged
  private var frameSlots VulkanFrameSlotRing
  private var generation VulkanSwapchainGeneration? = nil
  private let retiredSwapchains VulkanRetiredSwapchainSet
  private var primitiveRenderer VulkanPrimitiveRenderer? = nil
  private var layerPool VulkanOffscreenLayerPool? = nil
  private var offscreenRenderer VulkanOffscreenRenderer? = nil
  private var frameResources []IVulkanFrameResource = Array.Empty[IVulkanFrameResource]()

  private func RebuildFrameResources() {
    var count = 0
    if primitiveRenderer != nil { count++ }
    if layerPool != nil { count++ }
    if colorGlyphAtlas != nil { count++ }
    if textAtlas != nil { count++ }
    if count == 0 {
      frameResources = Array.Empty[IVulkanFrameResource]()
      return
    }
    let next = [count]IVulkanFrameResource
    var index = 0
    if let renderer = primitiveRenderer {
      next[index] = renderer
      index++
    }
    if let pool = layerPool {
      next[index] = pool
      index++
    }
    if let colorAtlas = colorGlyphAtlas {
      next[index] = colorAtlas
      index++
    }
    if let atlas = textAtlas {
      next[index] = atlas
      index++
    }
    frameResources = next
  }
  private var framebufferWidth int32
  private var framebufferHeight int32
  private var requestedWidth int32
  private var requestedHeight int32
  private var nextFrameId uint64
  private var activeFrameId uint64
  private var activeWaylandGeometryVersion uint64
  private var activeFrameSlot VulkanFrameSlot? = nil
  private var activeFrameSlotIndex uint32
  private var activeImageIndex uint32
  private var activeImageLayout VkImageLayout
  private var frameBegun bool
  private var renderingBegun bool
  private var frameRendered bool
  private var frameRenderDeferred bool
  private const InitialImageWaitMilliseconds int32 = 500
  private var firstPresentationPending bool = true
  private var initialImageWaitStarted int64
  private var initialImageUploadFrame bool
  private var activeDamageRegion VulkanDamageRegion
  private var activePartialRedraw bool
  private var activeSceneVersion uint64
  private var activeAppliedSceneVersion uint64
  private var lastFrameSubmitted bool
  private var activeImagePromoted bool
  private var lastPresentedImageStateValid bool
  private var lastPresentedImageIndex uint32
  private var lastPresentedAppliedSceneVersion uint64
  private var lastPresentedPendingSceneVersion uint64
  private var lastPresentedImagePromoted bool
  private var frameFailed bool
  private var frameFailureRetryable bool
  private var pressureHeapIndex int32 = -1
  private var pressureWaiting bool
  private var pressureHeadroom VkDeviceSize
  private var attemptHeadroom VkDeviceSize
  private var textRedrawPending bool
  private var imageRedrawPending bool
  private var recreatePending bool = true
  private var vsync bool
  private var surfaceLost bool
  private var disposed bool
  private var closing bool
  private const QueueStageIdle int32 = 0
  private const QueueStageSubmit int32 = 1
  private const QueueStagePresentPrepare int32 = 2
  private const QueueStagePresent int32 = 3
  private const QueueStageSubmitRetry int32 = 4
  private var queueStage int32
  private var pendingGlobalSubmissionSerial uint64
  private var pendingSubmitStart uint64
  private var pendingPresentStart uint64
  private var pendingPresentFence VkFence
  private var startupRendererStart uint64
  private var startupFirstSwapchainRecorded bool
  private var startupFirstRendererRecorded bool
  private var startupFirstSceneRecorded bool
  private var startupFirstSubmitRecorded bool
  private var startupFirstPresentRecorded bool
  private var startupFirstPresentTicks uint64

  public prop ProfileSink FrameProfileSink{ get -> this }

  internal prop IsTransparent bool { get; private set }

  internal prop RenderingDevice RenderingDeviceInfo{
    get {
      if disposed || runtime == nil || runtime?.Runtime.DeviceLost == true { return default(RenderingDeviceInfo) }
      let kind = switch deviceFacts.DeviceType {
        case VkConstants.VK_PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU: RenderingDeviceKind.IntegratedGpu
        case VkConstants.VK_PHYSICAL_DEVICE_TYPE_DISCRETE_GPU: RenderingDeviceKind.DiscreteGpu
        case VkConstants.VK_PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU: RenderingDeviceKind.VirtualGpu
        case VkConstants.VK_PHYSICAL_DEVICE_TYPE_CPU: RenderingDeviceKind.Cpu
        default: RenderingDeviceKind.Other
      }
      return RenderingDeviceInfo{Kind: kind, Name: deviceFacts.DeviceName ?? ""}
    }
  }

  public prop NeedsRender bool{
    get {
      if let activeRuntime = runtime {
        if activeRuntime.Runtime.DeviceLost {
          return true
        }
      }
      return frameRenderDeferred || offscreenRenderer?.HasActiveWork == true || textRedrawPending || imageRedrawPending
        || forceFullRedraw
        || unpresentedCompilePending
        || sceneCompiler.Frame.ShaderPlaybackActive
        || (recreatePending && framebufferWidth > 0 && framebufferHeight > 0)
    }
  }

  public prop LastFrameSubmitted bool{ get -> lastFrameSubmitted }
  public prop LastFrameDamageResult DamageResult{ get -> lastDamageResult }
  public prop MemoryPressureWaiting bool{ get -> pressureWaiting }
  public prop QueueWorkPending bool{ get -> queueStage != QueueStageIdle || offscreenRenderer?.HasActiveWork == true }
  internal func CanMinimizeNativeWindow() bool -> !frameBegun && !QueueWorkPending
  public prop RetirementWorkPending bool{
    get -> !disposed && runtime?.Runtime.DeviceLost != true
      && (hideReleasePending || retiredSwapchains.Count != 0)
  }

  public func SetFrameDemand(presentRequired bool, forceRender bool) {
    presentRequiredDemand = presentRequired
    forceRenderDemand = forceRender
  }

  public func PrepareClose() bool {
    closing = true
    let offscreenClosed = offscreenRenderer?.PrepareClose() ?? true
    CancelDeferredInitialFrame()
    if startupState != VulkanWindowStartupState.None {
      startupState = VulkanWindowStartupState.Closing
      if !DrainStartup() { return false }
    }
    PollQueueCompletion()
    if queueStage != QueueStageIdle || frameBegun || !offscreenClosed {
      return false
    }
    if let activeRuntime = runtime {
      if activeRuntime.Runtime.DeviceLost || activeRuntime.Runtime.Terminal {
        return true
      }
      if let mailbox = queueMailbox {
        if activeRuntime.Runtime.QueueWorker.NotifyWhenIdle(mailbox) { return false }
      } else if activeRuntime.Runtime.QueueWorker.HasOutstandingWork {
        return false
      }
    }
    var ready = true
    if let slot = frameSlots.Slot(0u) {
      let result = slot.PollForCompletion()
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result == VkConstants.VK_ERROR_DEVICE_LOST {
        runtime?.Runtime.MarkDeviceLost()
      } else if result != VkConstants.VK_SUCCESS {
        ready = false
      } else {
        presentationRetirement.CollectCompleted(0u, slot.LastCompletedSerial)
      }
    }
    if let slot = frameSlots.Slot(1u) {
      let result = slot.PollForCompletion()
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result == VkConstants.VK_ERROR_DEVICE_LOST {
        runtime?.Runtime.MarkDeviceLost()
      } else if result != VkConstants.VK_SUCCESS {
        ready = false
      } else {
        presentationRetirement.CollectCompleted(1u, slot.LastCompletedSerial)
      }
    }
    if let current = generation {
      let result = current.PollForPresentCompletion(presentationRetirement)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result == VkConstants.VK_ERROR_DEVICE_LOST {
        runtime?.Runtime.MarkDeviceLost()
      } else if result != VkConstants.VK_SUCCESS {
        ready = false
      }
    }
    var retiredIndex int32 = 0
    while retiredIndex < retiredSwapchains.Count {
      let result = retiredSwapchains.Generation(retiredIndex).PollForPresentCompletion(presentationRetirement)
      RecordDiagnosticResult(VulkanDiagnosticEventIds.PresentWait, result)
      if result == VkConstants.VK_ERROR_DEVICE_LOST {
        runtime?.Runtime.MarkDeviceLost()
      } else if result != VkConstants.VK_SUCCESS {
        ready = false
      }
      retiredIndex = retiredIndex + 1
    }
    CollectRetiredSwapchains()
    if let request = readbackRequest {
      let result = request.PollTargetCompletionForClose()
      if result == VkConstants.VK_ERROR_DEVICE_LOST {
        runtime?.Runtime.MarkDeviceLost()
      } else if result == VkConstants.VK_NOT_READY || result == VkConstants.VK_TIMEOUT {
        ready = false
      } else if result != VkConstants.VK_SUCCESS {
        throw InvalidOperationException("Vulkan readback close poll failed: " + result.ToString())
      }
    }
    return if ready { true } else { VulkanDeviceRecoveryCoordinator.Count <= 1 }
  }

  internal func HoldNextQueueSubmitForTest() {
    guard let mailbox = queueMailbox else { return }
    VulkanSharedRuntime.HoldQueueSubmitForMailboxForTest(mailbox)
  }

  internal func HoldNextQueuePresentForTest() {
    guard let mailbox = queueMailbox else { return }
    VulkanSharedRuntime.HoldQueuePresentForMailboxForTest(mailbox)
  }

  internal prop PresentFenceSupported bool{
    get {
      if let current = generation {
        return current.PresentFenceEnabled
      }
      return false
    }
  }

  internal prop CurrentPresentMode VkPresentModeKHR{
    get {
      if let current = generation {
        return current.PresentMode
      }
      return VkPresentModeKHR(-1)
    }
  }

  internal prop CurrentPresentGeneration uint64{
    get {
      if let current = generation {
        return current.Generation
      }
      return 0uL
    }
  }

  public func SetVSync(value bool) {
    if disposed || vsync == value {
      return
    }
    vsync = value
    recreatePending = true
    forceFullRedraw = true
    host.RefreshDisplayPacing(true)
    host.Wake()
  }

  internal init(nativeHost VulkanSurfaceHost) {
    if nativeHost == nil {
      throw ArgumentNullException("nativeHost")
    }
    host = nativeHost
    validateGraphicsSubmission = (serial uint64) -> { ValidateGraphicsSubmission(serial) }
    diagnosticWindowHandle = uint64(nativeHost.WindowHandle)
    vsync = host.VSync
    sceneCompiler = VulkanSceneCompiler()
    presentationRetirement = VulkanPresentationRetirement(64u, 8u)
    retiredSwapchains = VulkanRetiredSwapchainSet(8)
    let ownsStartupReport = if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Begin() } else { false }
    try {
      Bootstrap()
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.Device(deviceFacts) }
      if let resources = textScene {
        sceneCompiler.SetTextScene(resources)
      }
      sceneCompiler.SetImageScene(imageScene)
      RecordDiagnosticEvent(
        VulkanDiagnosticEventIds.WindowCreate,
        VulkanDiagnosticCategories.Window,
        0uL,
        0,
        uint64(framebufferWidth),
        uint64(framebufferHeight))
      CaptureDiagnosticWsi()
      VulkanDeviceRecoveryCoordinator.Register(this)
      if ownsStartupReport { VulkanStartupReport.Finish() }
    } catch (error Exception) {
      CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.RuntimeStart)
      try { Dispose() } catch (cleanup Exception) { }
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Finish(error) }
      rethrow
    }
  }

}

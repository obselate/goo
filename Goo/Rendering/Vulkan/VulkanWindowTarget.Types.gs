package Goo

import System
import System.Collections.Generic

internal enum VulkanWindowStartupState { None; Pending; Ready; Closing }
internal unsafe struct VulkanWindowTargetExtensionPointer { var Value *int8 }
internal enum VulkanSwapchainMaintenanceVariant { None = 0; Ext = 1; Khr = 2 }

internal data struct VulkanWindowTargetSelection {
  var Capabilities VkSurfaceCapabilitiesKHR
  var Format VkSurfaceFormatKHR
  var PresentMode VkPresentModeKHR
  var CompositeAlpha VkCompositeAlphaFlagBitsKHR
}

internal data struct VulkanSwapchainCreationResult {
  var Generation VulkanSwapchainGeneration?
  var SurfaceLost bool
  var Failure Exception?
}

internal struct WindowActiveFrameMeta {
  var RenderingBegun bool
  var FrameRendered bool
  var ClipMaskStarted bool
  var ClipMaskPrepared bool
  var ImageIndex uint32
  var ImageLayout VkImageLayout
  var FrameId uint64
  var WaylandVer uint64
  var Damage VulkanDamageRegion
  var DamageRectCount int32
  var Partial bool
  var SceneVer uint64
  var AppliedVer uint64
  var ImgPromoted bool
  var SubmitStart uint64
  var PresentStart uint64
  var PresentFence VkFence
  var ChainedPresent bool
  var ScrollBlitted bool
  var ScrollCaptureArmed bool
  var ScrollUpdateRect VulkanDamageRegion
}

internal struct WindowBootstrapFlags {
  var InstMaint VulkanSwapchainMaintenanceVariant
  var SwapMaint VulkanSwapchainMaintenanceVariant
  var SurfDispReady bool
  var InstDestroyOk bool
  var DevDestroyOk bool
  var DebugUtilsOn bool
  var Messenger VkDebugUtilsMessengerEXT
  var MessengerMade bool
  var SurfaceCreated bool
  var WaitIdleAddr nint
  var Queue VkQueue
  var PresentQueue VkQueue
}

private func scaleB(ref v ConservativeBounds, sx float32, sy float32) {
  v = ConservativeBounds{ X: v.X * sx, Y: v.Y * sy, Width: v.Width * sx, Height: v.Height * sy }
}

private func scale2(ref a float32, ref b float32, sa float32, sb float32) {
  a *= sa
  b *= sb
}

private func scale4(
  ref a float32, ref b float32, ref c float32, ref d float32, sa float32, sb float32) {
  a *= sa
  b *= sb
  c *= sa
  d *= sb
}

private func scaleBR(
  ref v ConservativeBounds, ref r0 float32, ref r1 float32, ref r2 float32, ref r3 float32,
  sx float32, sy float32, ra float32, rb float32) {
  scaleB(ref v, sx, sy)
  scale4(ref r0, ref r1, ref r2, ref r3, ra, rb)
}

private func scaleOE(
  ref ox float32, ref oy float32, ref w uint32, ref h uint32, sx float32, sy float32) {
  let (x, y) = (ox * sx, oy * sy)
  let (r, b) = (MathF.Ceiling(x + float32(w) * sx), MathF.Ceiling(y + float32(h) * sy))
  ox = MathF.Floor(x)
  oy = MathF.Floor(y)
  w = uint32(r - ox)
  h = uint32(b - oy)
}

internal unsafe partial class VulkanWindowTarget
  : IDisposable, FrameProfileSink, WindowRenderTarget, IVulkanRecoveryParticipant {
  public event PresentationAccepted Action[int64]

  private const InitialImageWaitMs int32 = 500
  private const QueueStageIdle int32 = 0
  private const QueueStageSubmit int32 = 1
  private const QueueStagePresentPrepare int32 = 2
  private const QueueStagePresent int32 = 3
  private const QueueStageSubmitRetry int32 = 4

  shared {
    private var terminalTargets List[VulkanWindowTarget]?
    internal var CandidateStartupForTest Action[VulkanWindowTarget]?
    internal var SecondaryStartupForTest Action?
    internal var RecoveryStartupForTest Action[VulkanWindowTarget]?
    internal var CompositeAlphaForTest Func[VkCompositeAlphaFlagsKHR, VkCompositeAlphaFlagsKHR]?

    internal func RetainTerminalTarget(target VulkanWindowTarget) {
      terminalTargets ??= List[VulkanWindowTarget]()
      terminalTargets!!.Add(target)
    }

    internal func SelectCompositeAlpha(
      supported VkCompositeAlphaFlagsKHR, transparent bool,
      allowInherited bool = false) VkCompositeAlphaFlagBitsKHR ->
      VulkanSwapchainPresenter.SelectCompositeAlpha(supported, transparent, allowInherited)

    internal func NoUsableDriverMessage() string {
      var msg = "No usable Vulkan driver was found."
      for name in []string{"VK_DRIVER_FILES", "VK_ICD_FILENAMES"} {
        if let v = Environment.GetEnvironmentVariable(name) { msg += " $name='$v'." }
      }
      return msg + " See https://github.com/obselate/goo/blob/main/docs/platform-preflight.md."
    }

    internal func ScaleSceneFrame(frame SceneFrame, sx float32, sy float32) {
      if frame.Scaled { return }
      frame.Scaled = true
      if sx == 1.0F && sy == 1.0F { return }
      let sr = sx < sy ? sx : sy
      scaleB(ref frame.ViewportBounds, sx, sy)
      for i in 0 ... frame.ChunkCount { scaleB(ref frame.Chunks[i].Bounds, sx, sy) }
      for i in 0 ... frame.SolidBoxCount { scaleB(ref frame.SolidBoxes[i].Bounds, sx, sy) }
      let rb = frame.RoundedBoxes
      for i in 0 ... frame.RoundedBoxCount {
        scaleBR(ref rb[i].Bounds, ref rb[i].RadiusTopLeft, ref rb[i].RadiusTopRight,
          ref rb[i].RadiusBottomRight, ref rb[i].RadiusBottomLeft, sx, sy, sr, sr)
        scale2(ref rb[i].OpaqueBorderWidth, ref rb[i].OpaqueBorderHeight, sx, sy)
      }
      let pe = frame.PerEdgeBorders
      for i in 0 ... frame.PerEdgeBorderCount {
        scaleBR(ref pe[i].Bounds, ref pe[i].RadiusTopLeft, ref pe[i].RadiusTopRight,
          ref pe[i].RadiusBottomRight, ref pe[i].RadiusBottomLeft, sx, sy, sr, sr)
        scale4(ref pe[i].TopWidth, ref pe[i].RightWidth, ref pe[i].BottomWidth, ref pe[i].LeftWidth, sy, sx)
      }
      let lg = frame.LinearGradients
      for i in 0 ... frame.LinearGradientCount {
        scaleBR(ref lg[i].Bounds, ref lg[i].RadiusTopLeft, ref lg[i].RadiusTopRight,
          ref lg[i].RadiusBottomRight, ref lg[i].RadiusBottomLeft, sx, sy, sr, sr)
        scale4(ref lg[i].StartX, ref lg[i].StartY, ref lg[i].EndX, ref lg[i].EndY, sx, sy)
      }
      let rg = frame.RadialGradients
      for i in 0 ... frame.RadialGradientCount {
        scaleBR(ref rg[i].Bounds, ref rg[i].RadiusTopLeft, ref rg[i].RadiusTopRight,
          ref rg[i].RadiusBottomRight, ref rg[i].RadiusBottomLeft, sx, sy, sr, sr)
        scale4(ref rg[i].CenterX, ref rg[i].CenterY, ref rg[i].RadiusX, ref rg[i].RadiusY, sx, sy)
      }
      for i in 0 ... frame.CachedImageCount { scaleB(ref frame.CachedImages[i].Bounds, sx, sy) }
      let pb = frame.AnalyticPathBands
      for i in 0 ... frame.AnalyticPathBandCount {
        scaleB(ref pb[i].Bounds, sx, sy)
        scale4(ref pb[i].ScaleX, ref pb[i].ScaleY, ref pb[i].TranslateX, ref pb[i].TranslateY, sx, sy)
      }
      let tr = frame.Transforms
      for i in 0 ... frame.TransformCount {
        if tr[i].IsScrollPlacement {
          tr[i].TX = tr[i].ScrollPixelX
          tr[i].TY = MathF.Round(tr[i].TY * sy)
          tr[i].ScrollPixelY = tr[i].TY
        } else { scale2(ref tr[i].TX, ref tr[i].TY, sx, sy) }
      }
      for i in 0 ... frame.RectClipCount { scaleB(ref frame.RectClips[i].Bounds, sx, sy) }
      let cm = frame.ClipMasks
      for i in 0 ... frame.ClipMaskCount {
        let (rx, ry) = cm[i].LinearMask ? (sy, sx) : (sr, sr)
        scaleBR(ref cm[i].Bounds, ref cm[i].RadiusTopLeft, ref cm[i].RadiusTopRight,
          ref cm[i].RadiusBottomRight, ref cm[i].RadiusBottomLeft, sx, sy, rx, ry)
        scaleB(ref cm[i].PathBounds, sx, sy)
        scale4(ref cm[i].ScaleX, ref cm[i].ScaleY, ref cm[i].TranslateX, ref cm[i].TranslateY, sx, sy)
        let h = (cm[i].ContentKey ^ uint64(uint32(BitConverter.SingleToInt32Bits(sx)))) * 1099511628211uL
        cm[i].ContentKey = (h ^ uint64(uint32(BitConverter.SingleToInt32Bits(sy)))) * 1099511628211uL
      }
      let sh = frame.Shadows
      for i in 0 ... frame.ShadowCount {
        scaleBR(ref sh[i].Bounds, ref sh[i].RadiusTopLeft, ref sh[i].RadiusTopRight,
          ref sh[i].RadiusBottomRight, ref sh[i].RadiusBottomLeft, sx, sy, sr, sr)
        scale2(ref sh[i].OffsetX, ref sh[i].OffsetY, sx, sy)
        scale2(ref sh[i].Spread, ref sh[i].Blur, sr, sr)
      }
      for i in 0 ... frame.UnderlineCount {
        scaleB(ref frame.Underlines[i].Bounds, sx, sy)
        frame.Underlines[i].Thickness *= sr
      }
      let ly = frame.Layers
      for i in 0 ... frame.LayerCount {
        scaleB(ref ly[i].Bounds, sx, sy)
        scaleOE(ref ly[i].OriginX, ref ly[i].OriginY, ref ly[i].ExtentWidth, ref ly[i].ExtentHeight, sx, sy)
      }
      let lc = frame.LayerCoverage
      for i in 0 ... frame.LayerCoverageCount {
        scaleB(ref lc[i].Bounds, sx, sy)
        scaleB(ref lc[i].PaintBounds, sx, sy)
        lc[i].CaptureOriginX = MathF.Floor(lc[i].CaptureOriginX * sx)
        lc[i].CaptureOriginY = MathF.Floor(lc[i].CaptureOriginY * sy)
      }
      let bb = frame.BackdropBlurs
      for i in 0 ... frame.BackdropBlurCount {
        scaleB(ref bb[i].Bounds, sx, sy)
        scaleB(ref bb[i].PaintBounds, sx, sy)
        scaleOE(ref bb[i].OriginX, ref bb[i].OriginY, ref bb[i].ExtentWidth, ref bb[i].ExtentHeight, sx, sy)
      }
    }
  }

  private let host VulkanSurfaceHost
  private let diagWindowHandle uint64
  private let memoryOwnerId uint64
  private let sceneCompiler VulkanSceneCompiler = VulkanSceneCompiler()
  private let presentationRetirement VulkanPresentationRetirement = VulkanPresentationRetirement(64u, 8u)
  private var resizeCover WindowsCompositionDevice?
  private var resizeCoverFrames int32
  private var restoreFrames int32
  private let retiredSwapchains VulkanRetiredSwapchainSet = VulkanRetiredSwapchainSet(8)
  private let swapchainPresenter VulkanSwapchainPresenter = VulkanSwapchainPresenter()
  private let validateGraphicsSubmission Action[uint64]
  private let frameProfileOn bool = FrameProfiler.ConsoleEnabled

  private var diagnostics VulkanDiagnostics?
  private var timestampState VulkanDiagnosticTimestampState?
  private var validation VulkanDiagnosticsValidation?
  private var runtime VulkanSharedLease?
  private var queueMailbox VulkanQueueMailbox?
  private var objectAccounting VulkanObjectAccounting?
  private var sharedObjectAccounting VulkanObjectAccounting?
  private var windowObjectAccounting VulkanObjectAccounting?
  private var memoryAllocator VulkanMemoryAllocator?
  private var imageResources VulkanImageResources?
  private var imageScene VulkanImageScene?
  private var textAtlas VulkanTextAtlasSet?
  private var colorGlyphAtlas VulkanColorGlyphAtlas?
  private var textScene VulkanTextScene?
  private var primitiveRenderer VulkanPrimitiveRenderer?
  private var layerPool VulkanOffscreenLayerPool?
  private var offscreenRenderer VulkanOffscreenRenderer?
  private var frameResources []IVulkanFrameResource = Array.Empty[IVulkanFrameResource]()
  private var frameSlots VulkanFrameSlotRing
  private var generation VulkanSwapchainGeneration?
  private var submissionWake VulkanSubmissionWake?

  private var instance VkInstance
  private var instanceDispatch VkInstanceDispatch
  private var getProcAddress nint
  private var instExts []string = Array.Empty[string]()
  private var physicalDevice VkPhysicalDevice
  private var device VkDevice
  private var dispatch VkDeviceDispatch
  private var timestampValidBits uint32
  private var deviceFacts VulkanSharedDeviceFacts
  private var queueFamilyIndex uint32
  private var presentFamilyIndex uint32
  private var graphicsFamilyQueueCount uint32 = 1u
  private var deviceCapabilities VulkanDeviceCapabilities
  private var surface VkSurfaceKHR
  private var boot WindowBootstrapFlags
  private var vulkanLoaded bool
  private var cmdPool VkCommandPool
  private var cmdBufCount int32

  private var completedSerial uint64
  private var textAtlasDiagToken uint64
  private var preAcquireReady bool
  private var presentDemand bool
  private var forceRenderDemand bool
  private var unpresentedCompile bool
  private var lastDamageResult DamageResult = DamageResult.Unchanged
  private var framebufferWidth int32
  private var framebufferHeight int32
  private var requestedWidth int32
  private var requestedHeight int32
  private var nextFrameId uint64
  private var activeFrameSlot VulkanFrameSlot?
  private var activeFrameSlotIndex uint32
  private var af WindowActiveFrameMeta
  private let activeDamageRects []VulkanDamageRegion = [VulkanSceneDamageJournal.MaxDamageRects]VulkanDamageRegion
  private var frameBegun bool
  private var frameRenderDeferred bool
  private var firstPresentPending bool = true
  private var initImgWaitStart int64
  private var initialImageUploadFrame bool
  private var lastFrameSubmitted bool
  private var frameFailed bool
  private var frameFailureRetryable bool
  private var pressHeap int32 = -1
  private var pressWaiting bool
  private var pressHeadroom VkDeviceSize
  private var attemptHeadroom VkDeviceSize
  private var textRedrawPending bool
  private var imageRedrawPending bool
  private var recreatePending bool = true
  private var vsync bool
  private var surfaceLost bool
  private var disposed bool
  private var closing bool
  private var hidden bool
  private var hideReleasePending bool
  private var startupState VulkanWindowStartupState
  private var nextGenId uint64 = 1uL
  private var forceFullRedraw bool
  private var recoveryPending bool
  private var recoveryFailure VulkanTerminalFailure?
  private var nativePresReleased bool
  private var nativePresFailure string?
  private var queueStage int32
  private var pendingGlobalSubmissionSerial uint64
  private var startupRendStart uint64
  private var diagFlags uint32
  private var hasScrollOffsetHash bool
  private var lastScrollOffsetHash uint64
  private var scrollCacheActiveFrames int32
  private var firstPresTicks uint64

  private func MarkOnce(bit uint32) bool {
    if (diagFlags & bit) != 0u { return false }
    diagFlags |= bit
    return true
  }

  internal init(nativeHost VulkanSurfaceHost) {
    vkNotNull(nativeHost != nil, "nativeHost")
    host = nativeHost
    validateGraphicsSubmission = (serial uint64) -> { ValidateGraphicsSubmission(serial) }
    diagWindowHandle = uint64(nativeHost.WindowHandle)
    memoryOwnerId = VulkanMemoryAllocator.NextOwnerId()
    vsync = host.VSync
    let ownsReport = VulkanDiagnostics.StartupReportEnabled && VulkanStartupReport.Begin()
    try {
      Bootstrap()
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Current?.Device(deviceFacts) }
      if let ts = textScene { sceneCompiler.SetTextScene(ts) }
      sceneCompiler.SetImageScene(imageScene)
      RecordDiagnosticEvent(VulkanDiagnosticEventIds.WindowCreate, VulkanDiagnosticCategories.Window,
        0uL, 0, uint64(framebufferWidth), uint64(framebufferHeight))
      CaptureDiagnosticWsi()
      VulkanDeviceRecoveryCoordinator.Register(this)
      if ownsReport { VulkanStartupReport.Finish() }
    } catch (err Exception) {
      CaptureDiagnosticFatal(-1, VulkanDiagnosticEventIds.RuntimeStart)
      vkIgnore(() -> { Dispose() })
      if VulkanDiagnostics.StartupReportEnabled { VulkanStartupReport.Finish(err) }
      rethrow
    }
  }

  private func RebuildFrameResources() {
    let list = List[IVulkanFrameResource](4)
    if let r = primitiveRenderer { list.Add(r) }
    if let p = layerPool { list.Add(p) }
    if let c = colorGlyphAtlas { list.Add(c) }
    if let t = textAtlas { list.Add(t) }
    frameResources = list.Count == 0 ? Array.Empty[IVulkanFrameResource]() : list.ToArray()
  }

  private func RuntimeBad() bool ->
    runtime?.Runtime.DeviceLost == true || runtime?.Runtime.Terminal == true
  private func IsPending(r VkResult) bool -> r == VkConstants.VK_NOT_READY || r == VkConstants.VK_TIMEOUT
  private func IsPresentOk(r VkResult) bool -> r == VkConstants.VK_SUCCESS || r == VkConstants.VK_SUBOPTIMAL_KHR

  public prop ProfileSink FrameProfileSink { get -> this }
  public prop IsTransparent bool { get; private set }
  internal prop FrameFailureRetryable bool { get -> frameFailureRetryable }
  internal prop MemoryOwnerId uint64 { get -> memoryOwnerId }
  internal prop TerminalFailure VulkanTerminalFailure? {
    get -> recoveryFailure ?? swapchainPresenter.StartupFailure
  }
  internal prop HasSoftwareSurface bool { get -> softwareSurfaceOf(host) != nil }
  internal prop StartupPending bool {
    get -> startupState == VulkanWindowStartupState.Pending
      || startupState == VulkanWindowStartupState.Ready
      || (startupState == VulkanWindowStartupState.Closing && swapchainPresenter.HasStartupTask)
  }
  internal func SnapshotMemory() VulkanOwnerMemorySnapshot ->
    memoryAllocator?.SnapshotOwnerMemory(memoryOwnerId)
      ?? VulkanOwnerMemorySnapshot{ OwnerId: memoryOwnerId }
  public prop RenderingDevice RenderingDeviceInfo {
    get -> disposed || runtime == nil || runtime?.Runtime.DeviceLost == true
      ? default(RenderingDeviceInfo) : deviceFacts.ToRenderingDeviceInfo()
  }
  public prop NeedsRender bool {
    get -> runtime?.Runtime.DeviceLost == true || frameRenderDeferred
      || offscreenRenderer?.HasActiveWork == true || textRedrawPending || imageRedrawPending
      || forceFullRedraw || unpresentedCompile || sceneCompiler.Frame.ShaderPlaybackActive
      || ((recreatePending || liveResizeSwitching) && framebufferWidth > 0 && framebufferHeight > 0)
  }
  public prop LastFrameSubmitted bool { get -> lastFrameSubmitted }
  public prop LastFrameDamageResult DamageResult { get -> lastDamageResult }
  public prop MemoryPressureWaiting bool { get -> pressWaiting }
  public prop QueueWorkPending bool {
    get -> queueStage != QueueStageIdle || offscreenRenderer?.HasActiveWork == true
  }
  internal func CanMinimizeNativeWindow() bool -> !frameBegun && !QueueWorkPending
  public prop RetirementWorkPending bool {
    get -> !disposed && runtime?.Runtime.DeviceLost != true
      && (hideReleasePending || retiredSwapchains.Count != 0)
  }
  public prop SupportsShaders bool { get -> true }
  internal prop CurrentPresentMode VkPresentModeKHR {
    get -> generation?.PresentMode ?? VkPresentModeKHR(-1)
  }
  internal prop CurrentPresentGeneration uint64 { get -> generation?.Generation ?? 0uL }
  internal prop ClipMaskFrameTotals VulkanScissorTableTotals {
    get -> primitiveRenderer?.ClipMaskFrameTotals ?? VulkanScissorTableTotals{}
  }
  public prop Active bool { get -> diagnostics != nil }
  internal func LayerPromotionReasons(node Node) VulkanLayerPromotionReasons ->
    sceneCompiler.LayerPromotionReasons(node)
  internal func FormatLayerPromotionProfile() string -> sceneCompiler.FormatLayerPromotionProfile()

  public func SetFrameDemand(presentRequired bool, forceRender bool) {
    presentDemand = presentRequired
    forceRenderDemand = forceRender
  }

  public func SetVSync(value bool) {
    if disposed || vsync == value { return }
    vsync = value
    recreatePending = true
    forceFullRedraw = true
    host.RefreshDisplayPacing(true)
    host.Wake()
  }

  public func SetHidden(value bool) {
    if disposed || hidden == value { return }
    hidden = value
    hideReleasePending = value
    if value { CancelDeferredInitialFrame() }
    recreatePending = true
    forceFullRedraw = true
    PollQueueCompletion()
    host.Wake()
  }

  // Windows can drop the frame presented while it restores a minimized window. The window would then
  // stay black until its content changes, so two more frames follow.
  internal func RepeatFrameAfterShow() {
    if OperatingSystem.IsWindows() { restoreFrames = 2 }
  }

  internal func HoldNextQueueSubmitForTest() {
    if let mb = queueMailbox { VulkanSharedRuntime.HoldQueueSubmitForMailboxForTest(mb) }
  }

  internal func HoldNextQueuePresentForTest() {
    if let mb = queueMailbox { VulkanSharedRuntime.HoldQueuePresentForMailboxForTest(mb) }
  }

  public func Resize(width int32, height int32) bool {
    if disposed || width < 0 || height < 0 { return false }
    if startupState == VulkanWindowStartupState.Closing { return true }
    guard let active = runtime else { return false }
    if active.Runtime.Terminal { return false }
    if active.Runtime.DeviceLost {
      if VulkanDeviceRecoveryCoordinator.Recover(VkConstants.VK_ERROR_DEVICE_LOST) != nil { return false }
      if runtime?.Runtime.DeviceLost == true { return true }
    }
    framebufferWidth = width
    framebufferHeight = height
    if !recreatePending && !surfaceLost && width == requestedWidth && height == requestedHeight {
      return true
    }
    requestedWidth = width
    requestedHeight = height
    CancelDeferredInitialFrame()
    if startupState == VulkanWindowStartupState.Pending || !host.IsPresentationFrameReady()
      || hidden || hideReleasePending || QueueWorkPending || DeferForPendingReadbackSubmission()
      || width == 0 || height == 0 {
      recreatePending = true
      return true
    }
    if frameBegun { return false }
    if !recreatePending && TryFastResizeComposition(width, height) { return true }
    frameFailureRetryable = false
    let ok = RecreateSwapchain(width, height)
    if !ok && frameFailureRetryable { recreatePending = true }
    return ok || frameFailureRetryable || recoveryPending
  }

  public func PrepareClose() bool {
    closing = true
    let offClosed = offscreenRenderer?.PrepareClose() ?? true
    CancelDeferredInitialFrame()
    if startupState != VulkanWindowStartupState.None {
      startupState = VulkanWindowStartupState.Closing
      if !DrainStartup() { return false }
    }
    PollQueueCompletion()
    if queueStage != QueueStageIdle || frameBegun || !offClosed { return false }
    if let active = runtime {
      if active.Runtime.DeviceLost || active.Runtime.Terminal { return true }
      if let mb = queueMailbox {
        if active.Runtime.QueueWorker.NotifyWhenIdle(mb) { return false }
      } else if active.Runtime.QueueWorker.HasOutstandingWork { return false }
    }
    var ready = PollAllPendingForClose()
    CollectRetiredSwapchains()
    if let req = readbackRequest {
      let r = req.PollTargetCompletionForClose()
      if r == VkConstants.VK_ERROR_DEVICE_LOST { runtime?.Runtime.MarkDeviceLost() }
      else if IsPending(r) { ready = false }
      else { vkCheck(r == VkConstants.VK_SUCCESS, "Vulkan readback close poll failed: $r") }
    }
    return ready || VulkanDeviceRecoveryCoordinator.Count <= 1
  }

  public func WaitForClose() {
    while !PrepareClose() {
      if swapchainPresenter.HasStartupTask {
        swapchainPresenter.WaitForStartup(16)
      } else if let active = runtime, let mb = queueMailbox
        && (queueStage != QueueStageIdle || active.Runtime.QueueWorker.NotifyWhenIdle(mb)) {
        mb.WaitForSignal(16)
      } else if offscreenRenderer?.HasActiveWork == true {
        offscreenRenderer?.WaitForClose()
      } else { System.Threading.Thread.Sleep(1) }
    }
  }
}

package Goo

import System
import System.Threading
import System.Threading.Tasks

internal sealed class VulkanOperationBudgetException : Exception {
  internal init() : base("The offscreen operation memory limit was exceeded") { }
}

internal unsafe sealed class VulkanOffscreenRenderer : IOffscreenBackend, IVulkanRecoveryParticipant, IDisposable {
  private let host VulkanSurfaceHost
  private let wakeCallback Action?
  private let poolResources bool
  private let registeredForRecovery bool
  private var ownsVulkanLoader bool
  private var runtime VulkanSharedLease?
  private var disposed bool

  private var pooledCompiler VulkanSceneCompiler?
  private var pooledText VulkanTextScene?
  private var pooledAtlases VulkanTextAtlasSet?
  private var pooledColorAtlas VulkanColorGlyphAtlas?
  private var pooledImages VulkanImageScene?
  private var pooledReadback VulkanAsyncReadback?
  private var pooledMailbox VulkanQueueMailbox?
  private var poolGeneration uint64

  private var pageCompletion TaskCompletionSource[OffscreenRenderResult]?
  private var pageWindow Window?
  private var pageOptions OffscreenRenderOptions
  private var pageCancellation CancellationTokenRegistration
  private var pageOwnerClose CancellationTokenRegistration
  private var pageCancelled int32
  private var pageRepeat bool
  private var pageBytesRemaining VkDeviceSize
  private var pagePixels ([]uint8)?
  private var queuedPage Action?
  private var queuedPageResult TaskCompletionSource[OffscreenRenderResult]?

  internal init() {
    let createdHost = VulkanHeadlessHost()
    host = createdHost
    poolResources = true
    registeredForRecovery = true
    runtime = VulkanDeviceBootstrap.BootstrapHeadlessSharedRuntime(createdHost, out var loaded)
    ownsVulkanLoader = loaded
    VulkanDeviceRecoveryCoordinator.Register(this)
  }

  internal init(
    shared VulkanSharedLease, wake Action?, poolResources bool,
    registerForRecovery bool, nativeHost VulkanSurfaceHost? = nil) {
    ArgumentNullException.ThrowIfNull(shared, "shared")
    host = nativeHost ?? VulkanHeadlessHost()
    wakeCallback = wake
    this.poolResources = poolResources
    registeredForRecovery = registerForRecovery
    runtime = shared
    if registeredForRecovery { VulkanDeviceRecoveryCoordinator.Register(this) }
  }

  public prop HasActiveWork bool { get -> pageCompletion != nil || queuedPage != nil }
  public prop QueueWorkPending bool { get -> HasActiveWork }
  internal prop RuntimeLease VulkanSharedLease? { get -> runtime }
  public prop RenderingDevice RenderingDeviceInfo {
    get -> disposed || runtime == nil || runtime!!.Runtime.DeviceLost || runtime!!.Runtime.Terminal
      ? default(RenderingDeviceInfo) : runtime!!.Runtime.Facts.ToRenderingDeviceInfo()
  }

  private func StatusResult(status OffscreenRenderStatus, error string = "") OffscreenRenderResult ->
    OffscreenRenderResult{ Status: status, Error: error }
  private func IsCancelled() bool -> Interlocked.CompareExchange(ref pageCancelled, 0, 0) != 0
  private func ErrorStatus(r VkResult) OffscreenRenderStatus ->
    r == VkConstants.VK_ERROR_DEVICE_LOST ? OffscreenRenderStatus.DeviceLost : OffscreenRenderStatus.Failed

  private func CheckReady(
    cancel CancellationToken, ownerClosed CancellationToken,
    checkBusy bool, windowBusy bool) OffscreenRenderStatus {
    if cancel.IsCancellationRequested || ownerClosed.IsCancellationRequested {
      return OffscreenRenderStatus.Cancelled
    }
    if checkBusy && (HasActiveWork || windowBusy) { return OffscreenRenderStatus.Busy }
    if checkBusy && registeredForRecovery { VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(this) }
    guard let active = runtime else { return OffscreenRenderStatus.NotReady }
    return active.Runtime.DeviceLost || active.Runtime.Terminal
      ? OffscreenRenderStatus.DeviceLost : OffscreenRenderStatus.Success
  }

  public func RenderOffscreenAsync(
    root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
    ownerClosed CancellationToken, reusable WindowCapture?, renderWindow Window? = nil) Task[OffscreenRenderResult] ->
    RenderOffscreenAsync(root, options, cancellation, ownerClosed, reusable, renderWindow, true, false, nil)

  internal func RenderOffscreenAsync(
    root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
    ownerClosed CancellationToken, reusable WindowCapture?, renderWindow Window?,
    canStartNow bool, windowBusy bool = false, beforeStart Action? = nil) Task[OffscreenRenderResult] {
    vkCheck(root.contextWindow == nil,
      "The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
    let ready = CheckReady(cancellation, ownerClosed, true, windowBusy)
    if ready != OffscreenRenderStatus.Success { return Task.FromResult(StatusResult(ready)) }
    let completion = TaskCompletionSource[OffscreenRenderResult](
      TaskCreationOptions.RunContinuationsAsynchronously)
    let launch = () -> {
      beforeStart?.Invoke()
      BeginPage(root, options, cancellation, ownerClosed, reusable, renderWindow, completion)
    }
    if !canStartNow {
      queuedPageResult = completion
      queuedPage = launch
      wakeCallback?.Invoke()
    } else { launch() }
    return completion.Task
  }

  internal func Poll(canStartQueued bool = true) {
    if queuedPage != nil && canStartQueued && runtime?.Runtime.QueueWorker.HasOutstandingWork != true {
      let start = queuedPage
      queuedPage = nil
      queuedPageResult = nil
      start?.Invoke()
    }
    if pageCompletion != nil { PollPage() }
  }

  public func PollQueueCompletion() -> Poll(true)

  public func PrepareClose() bool {
    CancelQueuedPage()
    if pageCompletion != nil { Interlocked.Exchange(ref pageCancelled, 1) }
    Poll(false)
    return pageCompletion == nil
  }

  public func WaitForActivity(timeoutMs int32) {
    if let active = runtime {
      if let mailbox = pooledMailbox
        && (mailbox.CompletionWaitPending || active.Runtime.QueueWorker.NotifyWhenIdle(mailbox)) {
        mailbox.WaitForSignal(timeoutMs)
        return
      }
      if let req = pooledReadback && req.IsPending && req.PendingSubmissionSerial != 0uL {
        let _ = active.Runtime.WaitGraphicsSubmission(
          req.PendingSubmissionSerial, uint64(timeoutMs) * 1_000_000uL)
        return
      }
    }
    Thread.Sleep(Math.Min(timeoutMs, 1))
  }

  public func WaitForClose() { while !PrepareClose() { WaitForActivity(16) } }
  internal func CancelQueuedPage() -> CompleteQueuedPage(OffscreenRenderStatus.Cancelled)

  private func CompleteQueuedPage(status OffscreenRenderStatus) {
    queuedPage = nil
    queuedPageResult?.TrySetResult(StatusResult(status))
    queuedPageResult = nil
  }

  private func RunWithinBudget(active VulkanSharedLease, action Action) {
    try { action() }
    catch (_ VulkanOperationBudgetException) { FinishPage(OffscreenRenderStatus.BudgetExceeded) }
    catch (e InvalidOperationException) {
      FinishPage(active.Runtime.DeviceLost
        ? OffscreenRenderStatus.DeviceLost : OffscreenRenderStatus.Failed, e.Message)
    } catch (e Exception) { FinishPage(OffscreenRenderStatus.Failed, e.Message) }
    finally { pageBytesRemaining = active.Runtime.MemoryAllocator.EndOperationLimit() }
    wakeCallback?.Invoke()
  }

  private func BeginPage(
    root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
    ownerClosed CancellationToken, reusable WindowCapture?, renderWindow Window?,
    completion TaskCompletionSource[OffscreenRenderResult]) {
    let ready = CheckReady(cancellation, ownerClosed, false, false)
    if ready != OffscreenRenderStatus.Success {
      completion.TrySetResult(StatusResult(ready))
      return
    }
    let active = runtime!!
    let pixels = uint64(options.PixelWidth) * uint64(options.PixelHeight)
    if pixels > uint64(Int32.MaxValue) / 4uL || pixels > uint64(options.MaxBytes) / 8uL {
      completion.TrySetResult(StatusResult(OffscreenRenderStatus.BudgetExceeded))
      return
    }
    var props VkPhysicalDeviceProperties
    active.Runtime.InstanceDispatch.vkGetPhysicalDeviceProperties(active.Runtime.PhysicalDevice, &props)
    if uint32(options.PixelWidth) > props.limits.maxImageDimension2D
      || uint32(options.PixelHeight) > props.limits.maxImageDimension2D {
      completion.TrySetResult(StatusResult(OffscreenRenderStatus.Unsupported))
      return
    }
    let remaining = uint64(options.MaxBytes) - pixels * 4uL
    if !active.Runtime.MemoryAllocator.TryBeginOperationLimit(remaining) {
      completion.TrySetResult(StatusResult(OffscreenRenderStatus.Busy))
      return
    }
    pageCompletion = completion
    pagePixels = reusable?.Pixels
    pageOptions = options
    pageBytesRemaining = remaining
    pageCancelled = 0
    let maxTexels = props.limits.maxTexelBufferElements
    RunWithinBudget(active, () -> {
      pageCancellation = cancellation.Register(() -> Interlocked.Exchange(ref pageCancelled, 1))
      pageOwnerClose = ownerClosed.Register(() -> Interlocked.Exchange(ref pageCancelled, 1))
      let page = renderWindow ?? Window{ Root: root, Size: options.Size, Background: options.Background }
      pageWindow = page
      page.PrepareOffscreenPage(options)
      EnsurePool(active, maxTexels,
        VkExtent2D{ width: uint32(options.PixelWidth), height: uint32(options.PixelHeight) }, pixels * 4uL)
      SubmitPage()
    })
  }

  private func EnsurePool(
    active VulkanSharedLease, maxTexels uint32, extent VkExtent2D, stagingBytes VkDeviceSize) {
    let owner = active.Runtime
    if poolGeneration != owner.Generation {
      ReleasePool(owner.DeviceLost)
      poolGeneration = owner.Generation
    }
    if pooledAtlases == nil {
      let maxAtlasBytes = uint64(maxTexels) * 8uL
      let atlasBytes = VulkanDeviceBootstrap.ResolveTextAtlasByteSize(maxAtlasBytes)
      let atlasMax = VulkanDeviceBootstrap.ResolveTextAtlasMaxByteSize(maxAtlasBytes, atlasBytes)
      let atlases = VulkanTextAtlasSet(owner.Device, owner.Dispatch, owner.MemoryAllocator, atlasBytes,
        maxTexels, owner.PrimitiveState.TextDescriptorSetLayout,
        owner.ObjectAccounting, nil, owner.Generation, atlasMax)
      let colorAtlas = VulkanColorGlyphAtlas(owner.Device, owner.Dispatch, owner.MemoryAllocator,
        owner.ImageResources, owner.ImageIdentityRegistry, owner.Generation, owner.ObjectAccounting, nil)
      pooledAtlases = atlases
      pooledColorAtlas = colorAtlas
      pooledText = VulkanTextScene(atlases, colorAtlas)
    }
    pooledImages ??= VulkanImageScene(owner.ImageIdentityRegistry, owner.ImageResources, owner.Generation)
    pooledCompiler ??= VulkanSceneCompiler()
    pooledCompiler!!.SetTextScene(pooledText)
    pooledCompiler!!.SetImageScene(pooledImages)
    if let existing = pooledReadback {
      if existing.Generation == owner.Generation && !existing.DeviceLossDetected
        && (existing.State == VulkanReadbackState.Idle || existing.State == VulkanReadbackState.Complete) {
        if existing.Extent.width == extent.width && existing.Extent.height == extent.height
          && existing.StagingByteSize >= stagingBytes { existing.Reset() }
        else { existing.EnsureExtent(extent, stagingBytes) }
        return
      }
      ReleaseTargetPair(owner.DeviceLost)
    }
    pooledMailbox ??= owner.QueueWorker.CreateMailbox(nil)
    guard let lease = VulkanSharedRuntime.TryAcquire() else {
      throw InvalidOperationException("Vulkan shared runtime is unavailable")
    }
    var target VulkanOffscreenTarget?
    var transferred = false
    try {
      target = VulkanOffscreenTarget(extent, stagingBytes, VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
        pooledAtlases, owner.ObjectAccounting, nil, nil, pooledMailbox!!, lease, pooledColorAtlas)
      target.EnableResourceUploads(pooledImages)
      pooledReadback = VulkanAsyncReadback(target, lease, owner.Generation)
      transferred = true
    } finally {
      if !transferred {
        target?.Dispose()
        lease.Release()
      }
    }
  }

  private func SubmitPage() {
    guard let page = pageWindow, let compiler = pooledCompiler, let text = pooledText,
      let images = pooledImages, let req = pooledReadback, let active = runtime else { return }
    if IsCancelled() {
      FinishPage(OffscreenRenderStatus.Cancelled)
      return
    }
    if active.Runtime.GetCompletedGraphicsSubmissionSerial(out var completed) != VkConstants.VK_SUCCESS {
      FinishPage(OffscreenRenderStatus.DeviceLost)
      return
    }
    let scaleX = float32(float64(pageOptions.PixelWidth) / pageOptions.Size.Width)
    let scaleY = float32(float64(pageOptions.PixelHeight) / pageOptions.Size.Height)
    pooledColorAtlas?.Collect(completed)
    text.PublishCompletedUploads()
    text.BeginCompile(completed, scaleY)
    let res = compiler.Compile(
      page.Tree, page.PortalRoot, pageOptions.Background, float32(pageOptions.Size.Width), float32(pageOptions.Size.Height))
    if res.UnsupportedNodeCount != 0 || res.UnsupportedPrimitiveCount != 0 {
      FinishPage(OffscreenRenderStatus.Unsupported)
      return
    }
    pageRepeat = text.RedrawRequired || text.ResourceDeferred || images.RedrawRequired
    text.PrepareUpload()
    VulkanWindowTarget.ScaleSceneFrame(compiler.Frame, scaleX, scaleY)
    let sub = req.Request(compiler.Frame, VkClearColorValue{},
      VulkanReadbackRegion{ Width: uint32(pageOptions.PixelWidth), Height: uint32(pageOptions.PixelHeight) },
      scaleX, scaleY, req.Result?.OwnedPixels ?? pagePixels)
    if sub != VkConstants.VK_SUCCESS {
      FinishPage(ErrorStatus(sub), "Offscreen readback submission failed with Vulkan result $sub")
    }
  }

  private func PollPage() {
    guard let req = pooledReadback, let active = runtime else { return }
    let r = req.PollCompletion()
    if r == VkConstants.VK_NOT_READY { return }
    if r != VkConstants.VK_SUCCESS {
      FinishPage(ErrorStatus(r), "Offscreen readback completion failed with Vulkan result $r")
      return
    }
    if IsCancelled() {
      FinishPage(OffscreenRenderStatus.Cancelled)
      return
    }
    if !pageRepeat {
      FinishPage(OffscreenRenderStatus.Success)
      return
    }
    if active.Runtime.MemoryAllocator.TryBeginOperationLimit(pageBytesRemaining) {
      RunWithinBudget(active, () -> SubmitPage())
    }
  }

  private func FinishPage(status OffscreenRenderStatus, errorMessage string = "") {
    let completion = pageCompletion
    let capture = status == OffscreenRenderStatus.Success && pooledReadback?.Result != nil
      ? WindowCapture(pooledReadback!!.Result!!) : nil
    pageCompletion = nil
    pageCancellation.Dispose()
    pageOwnerClose.Dispose()
    pagePixels = nil
    if status == OffscreenRenderStatus.DeviceLost || !poolResources || status == OffscreenRenderStatus.Failed {
      ReleasePool(status == OffscreenRenderStatus.DeviceLost)
    } else {
      pooledImages?.ResetReferences()
      if let existing = pooledReadback {
        if existing.State == VulkanReadbackState.Idle || existing.State == VulkanReadbackState.Complete {
          try { existing.Reset() } catch (_ Exception) { ReleaseTargetPair(false) }
        } else { ReleaseTargetPair(false) }
      }
    }
    try { pageWindow?.Close() } catch (e Exception) { completion?.TrySetException(e) }
    pageWindow = nil
    completion?.TrySetResult(OffscreenRenderResult{ Status: status, Capture: capture, Error: errorMessage })
  }

  private func ReleaseTargetPair(deviceLost bool) {
    let req = pooledReadback
    pooledReadback = nil
    if let ex = req {
      vkIgnore(() -> {
        if deviceLost { ex.AbandonAfterDeviceLoss() }
        else if ex.TargetPending { ex.DrainAndDispose() }
        else { ex.Dispose() }
      })
    }
  }

  private func ReleasePool(deviceLost bool) {
    ReleaseTargetPair(deviceLost)
    pooledMailbox = nil
    let staleImg = pooledImages
    pooledImages = nil
    pooledText = nil
    pooledCompiler = nil
    let ca = pooledColorAtlas
    pooledColorAtlas = nil
    let ta = pooledAtlases
    pooledAtlases = nil
    if let x = staleImg { vkIgnore(() -> x.Dispose()) }
    if let x = ca { vkIgnore(() -> { if deviceLost { x.DisposeAfterDeviceLoss() } else { x.Dispose() } }) }
    if let x = ta { vkIgnore(() -> { if deviceLost { x.DisposeAfterDeviceLoss() } else { x.Dispose() } }) }
    poolGeneration = 0uL
  }

  private func AbandonRuntime(deviceLost bool) {
    let stale = runtime
    runtime = nil
    if let lease = stale {
      vkTry(deviceLost, () -> { if deviceLost { lease.AbandonAfterDeviceLoss() } else { lease.Release() } })
    }
    if ownsVulkanLoader {
      vkIgnore(() -> host.UnloadVulkanLibrary())
      ownsVulkanLoader = false
    }
  }

  public func DrainStartupForRecovery() bool -> true
  public func RecoveryRuntime() VulkanSharedLease? -> runtime
  public func ServiceRecoveryQueueCompletion() -> Poll(true)
  public func ServiceExternalImageCompletion() -> Poll(true)
  public func AbandonForDeviceRecovery() -> AbandonForDeviceRecovery(true)

  internal func AbandonForDeviceRecovery(releaseRuntime bool) {
    CompleteQueuedPage(OffscreenRenderStatus.DeviceLost)
    if pageCompletion != nil { FinishPage(OffscreenRenderStatus.DeviceLost) }
    else { ReleasePool(true) }
    if releaseRuntime { AbandonRuntime(true) }
  }

  public func RebuildAfterDeviceRecovery() {
    if runtime != nil { return }
    if let shared = VulkanSharedRuntime.TryAcquire() {
      runtime = shared
      return
    }
    runtime = VulkanDeviceBootstrap.BootstrapHeadlessSharedRuntime(host, out var loaded)
    ownsVulkanLoader = loaded
  }

  public func FinishDeviceRecovery() { }
  public func RecordDeviceRecovery(result VkResult, oldGeneration uint64, targetCount int32) { }
  public func RecordDeviceRecoveryFailure(result VkResult) { }
  public func CleanupFailedDeviceRecovery() -> AbandonForDeviceRecovery(true)

  public func MarkRecoveryTerminal(failure VulkanTerminalFailure) {
    AbandonForDeviceRecovery(false)
    runtime = nil
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    if registeredForRecovery { VulkanDeviceRecoveryCoordinator.Unregister(this) }
    CancelQueuedPage()
    if pageCompletion != nil { Interlocked.Exchange(ref pageCancelled, 1) }
    let lost = runtime?.Runtime.DeviceLost == true
    ReleasePool(lost)
    AbandonRuntime(lost)
  }
}

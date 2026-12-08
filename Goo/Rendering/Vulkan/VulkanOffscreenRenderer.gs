package Goo

import System
import System.Numerics
import System.Threading
import System.Threading.Tasks

internal sealed class VulkanOperationBudgetException : Exception {
  internal init() : base("The offscreen operation memory limit was exceeded") { }
}

internal unsafe sealed class VulkanOffscreenRenderer : IVulkanRecoveryParticipant, IDisposable {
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
  private var pooledTarget VulkanOffscreenTarget?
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
  private var pagePixels([]uint8)?
  private var queuedPage Action?
  private var queuedPageResult TaskCompletionSource[OffscreenRenderResult]?

  internal init() {
    let createdHost = VulkanHeadlessHost()
    host = createdHost
    wakeCallback = nil
    poolResources = true
    registeredForRecovery = true
    var loaded = false
    runtime = VulkanDeviceBootstrap.BootstrapHeadlessSharedRuntime(createdHost, out loaded)
    ownsVulkanLoader = loaded
    VulkanDeviceRecoveryCoordinator.Register(this)
  }

  internal init(
    shared VulkanSharedLease,
    wake Action?,
    poolResources bool,
    registerForRecovery bool,
    nativeHost VulkanSurfaceHost? = nil) {
      if shared == nil {
        throw ArgumentNullException("shared")
      }
      host = nativeHost ?? VulkanHeadlessHost()
      wakeCallback = wake
      this.poolResources = poolResources
      registeredForRecovery = registerForRecovery
      runtime = shared
      if registeredForRecovery {
        VulkanDeviceRecoveryCoordinator.Register(this)
      }
    }

  internal prop HasActiveWork bool{
    get -> pageCompletion != nil || queuedPage != nil
  }

  internal prop QueueWorkPending bool{
    get -> pageCompletion != nil || queuedPage != nil
  }

  internal prop RuntimeLease VulkanSharedLease? {
    get -> runtime
  }

  internal prop RenderingDevice RenderingDeviceInfo {
    get {
      if disposed { return default(RenderingDeviceInfo) }
      guard let active = runtime else { return default(RenderingDeviceInfo) }
      if active.Runtime.DeviceLost || active.Runtime.Terminal { return default(RenderingDeviceInfo) }
      return active.Runtime.Facts.ToRenderingDeviceInfo()
    }
  }

  internal func RenderOffscreenAsync(
    root Cell,
    options OffscreenRenderOptions,
    cancellation CancellationToken,
    ownerClosed CancellationToken,
    reusable WindowCapture?,
    renderWindow Window? = nil,
    canStartNow bool = true,
    windowBusy bool = false,
    beforeStart Action? = nil) Task[OffscreenRenderResult] {
      if root.contextWindow != nil {
        throw InvalidOperationException("The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
      }
      if cancellation.IsCancellationRequested || ownerClosed.IsCancellationRequested {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
      }
      if pageCompletion != nil || queuedPage != nil || windowBusy {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Busy, Error: "" })
      }
      if registeredForRecovery {
        VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(this)
      }
      guard let active = runtime else {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady, Error: "" })
      }
      if active.Runtime.DeviceLost || active.Runtime.Terminal {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.DeviceLost, Error: "" })
      }
      let completion = TaskCompletionSource[OffscreenRenderResult](TaskCreationOptions.RunContinuationsAsynchronously)
      if !canStartNow {
        queuedPageResult = completion
        queuedPage = () -> {
          beforeStart?.Invoke()
          BeginPage(root, options, cancellation, ownerClosed, reusable, renderWindow, completion)
        }
        WakeOwner()
      } else {
        beforeStart?.Invoke()
        BeginPage(root, options, cancellation, ownerClosed, reusable, renderWindow, completion)
      }
      return completion.Task
    }

  internal func Poll(canStartQueued bool = true) {
    if queuedPage != nil && canStartQueued {
      if runtime?.Runtime.QueueWorker.HasOutstandingWork != true {
        let start = queuedPage
        queuedPage = nil
        queuedPageResult = nil
        start?.Invoke()
      }
    }
    if pageCompletion != nil {
      PollPage()
    }
  }

  internal func PollQueueCompletion() {
    Poll(true)
  }

  internal func PrepareClose() bool {
    CancelQueuedPage()
    if pageCompletion != nil {
      Interlocked.Exchange(ref pageCancelled, 1)
    }
    Poll(false)
    return pageCompletion == nil
  }

  internal func WaitForActivity(timeoutMs int32) {
    if let active = runtime {
      if let mailbox = pooledMailbox {
        if mailbox.CompletionWaitPending || active.Runtime.QueueWorker.NotifyWhenIdle(mailbox) {
          mailbox.WaitForSignal(timeoutMs)
          return
        }
      }
      if let request = pooledReadback && request.IsPending && request.PendingSubmissionSerial != 0uL {
        let _ = active.Runtime.WaitGraphicsSubmission(request.PendingSubmissionSerial, uint64(timeoutMs) * 1_000_000uL)
        return
      }
    }
    Thread.Sleep(Math.Min(timeoutMs, 1))
  }

  internal func WaitForClose() {
    while !PrepareClose() {
      WaitForActivity(16)
    }
  }

  internal func CancelQueuedPage() {
    queuedPage = nil
    queuedPageResult?.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
    queuedPageResult = nil
  }

  private func BeginPage(
    root Cell,
    options OffscreenRenderOptions,
    cancellation CancellationToken,
    ownerClosed CancellationToken,
    reusable WindowCapture?,
    renderWindow Window?,
    completion TaskCompletionSource[OffscreenRenderResult]) {
      if cancellation.IsCancellationRequested || ownerClosed.IsCancellationRequested {
        completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
        return
      }
      guard let active = runtime else {
        completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady, Error: "" })
        return
      }
      if active.Runtime.DeviceLost || active.Runtime.Terminal {
        completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.DeviceLost, Error: "" })
        return
      }
      let allocator = active.Runtime.MemoryAllocator
      let pixels = uint64(options.PixelWidth) * uint64(options.PixelHeight)
      if pixels > uint64(Int32.MaxValue) / 4uL || pixels > uint64(options.MaxBytes) / 8uL {
        completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.BudgetExceeded, Error: "" })
        return
      }
      var properties VkPhysicalDeviceProperties
      let query = active.Runtime.InstanceDispatch.vkGetPhysicalDeviceProperties
      query(active.Runtime.PhysicalDevice, &properties)
      if uint32(options.PixelWidth) > properties.limits.maxImageDimension2D
        || uint32(options.PixelHeight) > properties.limits.maxImageDimension2D {
          completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Unsupported, Error: "" })
          return
        }
      let remaining = uint64(options.MaxBytes) - pixels * 4uL
      if !allocator.TryBeginOperationLimit(remaining) {
        completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Busy, Error: "" })
        return
      }
      pageCompletion = completion
      pagePixels = reusable?.Pixels
      pageOptions = options
      pageBytesRemaining = remaining
      pageCancelled = 0
      try {
        pageCancellation = cancellation.Register(() -> { Interlocked.Exchange(ref pageCancelled, 1) })
        pageOwnerClose = ownerClosed.Register(() -> { Interlocked.Exchange(ref pageCancelled, 1) })
        let page = renderWindow ?? Window{ Root: root,
          Size: options.Size, Background: options.Background }
        pageWindow = page
        page.PrepareOffscreenPage(options)
        EnsurePoolForRuntime(active, properties.limits.maxTexelBufferElements,
          VkExtent2D{ width: uint32(options.PixelWidth), height: uint32(options.PixelHeight) }, pixels * 4uL)
        SubmitPage()
      } catch (_ VulkanOperationBudgetException) {
        FinishPage(OffscreenRenderStatus.BudgetExceeded)
      } catch (error InvalidOperationException) {
        FinishPage(if active.Runtime.DeviceLost { OffscreenRenderStatus.DeviceLost } else { OffscreenRenderStatus.Failed },
          error.Message)
      } catch (error Exception) {
        FinishPage(OffscreenRenderStatus.Failed, error.Message)
      } finally {
        pageBytesRemaining = allocator.EndOperationLimit()
      }
      WakeOwner()
    }

  private func EnsurePoolForRuntime(
    active VulkanSharedLease,
    maxTexelBufferElements uint32,
    extent VkExtent2D,
    stagingByteSize VkDeviceSize) {
      let owner = active.Runtime
      if poolGeneration != owner.Generation {
        ReleasePool(deviceLost: owner.DeviceLost)
        poolGeneration = owner.Generation
      }
      if pooledAtlases == nil {
        let maxAtlasBytes = uint64(maxTexelBufferElements) * 8uL
        let atlasBytes = VulkanDeviceBootstrap.ResolveTextAtlasByteSize(maxAtlasBytes)
        let atlasMaxBytes = VulkanDeviceBootstrap.ResolveTextAtlasMaxByteSize(maxAtlasBytes, atlasBytes)
        let atlases = VulkanTextAtlasSet(owner.Device, owner.Dispatch, owner.MemoryAllocator, atlasBytes,
          maxTexelBufferElements, owner.PrimitiveState.TextDescriptorSetLayout,
          owner.ObjectAccounting, nil, owner.Generation, atlasMaxBytes)
        pooledAtlases = atlases
        let colorAtlas = VulkanColorGlyphAtlas(owner.Device, owner.Dispatch, owner.MemoryAllocator,
          owner.ImageResources, owner.ImageIdentityRegistry, owner.Generation,
          owner.ObjectAccounting, nil)
        pooledColorAtlas = colorAtlas
        pooledText = VulkanTextScene(atlases, colorAtlas)
      }
      if pooledImages == nil {
        pooledImages = VulkanImageScene(owner.ImageIdentityRegistry, owner.ImageResources, owner.Generation)
      }
      if pooledCompiler == nil {
        pooledCompiler = VulkanSceneCompiler()
      }
      pooledCompiler!!.SetTextScene(pooledText)
      pooledCompiler!!.SetImageScene(pooledImages)
      if let existing = pooledReadback {
        if existing.Generation == owner.Generation
          && !existing.DeviceLossDetected
          && (existing.State == VulkanReadbackState.Idle || existing.State == VulkanReadbackState.Complete) {
            if existing.Extent.width == extent.width
              && existing.Extent.height == extent.height
              && existing.StagingByteSize >= stagingByteSize {
                existing.Reset()
                return
              }
            existing.EnsureExtent(extent, stagingByteSize)
            return
          }
        ReleaseTargetPair(deviceLost: owner.DeviceLost)
      }
      if pooledMailbox == nil {
        pooledMailbox = owner.QueueWorker.CreateMailbox(nil)
      }
      guard let lease = VulkanSharedRuntime.TryAcquire() else {
        throw InvalidOperationException("Vulkan shared runtime is unavailable")
      }
      var target VulkanOffscreenTarget?
      var leaseTransferred = false
      try {
        target = VulkanOffscreenTarget(
          extent,
          stagingByteSize,
          VkConstants.VK_FORMAT_R8G8B8A8_UNORM,
          pooledAtlases,
          owner.ObjectAccounting,
          nil,
          nil,
          pooledMailbox!!,
          lease,
          pooledColorAtlas)
        target.EnableResourceUploads(pooledImages)
        let readback = VulkanAsyncReadback(target, lease, owner.Generation)
        leaseTransferred = true
        pooledTarget = target
        pooledReadback = readback
      } finally {
        if !leaseTransferred {
          target?.Dispose()
          lease.Release()
        }
      }
    }

  private func SubmitPage() {
    guard let page = pageWindow, let compiler = pooledCompiler, let text = pooledText,
      let images = pooledImages, let request = pooledReadback,
      let active = runtime else { return }
    if Interlocked.CompareExchange(ref pageCancelled, 0, 0) != 0 {
      FinishPage(OffscreenRenderStatus.Cancelled)
      return
    }
    var completed uint64
    let queried = active.Runtime.GetCompletedGraphicsSubmissionSerial(out completed)
    if queried != VkConstants.VK_SUCCESS {
      FinishPage(OffscreenRenderStatus.DeviceLost)
      return
    }
    let scaleX = float32(float64(pageOptions.PixelWidth) / pageOptions.Size.Width)
    let scaleY = float32(float64(pageOptions.PixelHeight) / pageOptions.Size.Height)
    pooledColorAtlas?.Collect(completed)
    text.PublishCompletedUploads()
    text.BeginCompile(completed, scaleY)
    let result = compiler.Compile(page.Tree, pageOptions.Background,
      float32(pageOptions.Size.Width), float32(pageOptions.Size.Height))
    if result.UnsupportedNodeCount != 0 || result.UnsupportedPrimitiveCount != 0 {
      FinishPage(OffscreenRenderStatus.Unsupported)
      return
    }
    pageRepeat = text.RedrawRequired || text.ResourceDeferred || images.RedrawRequired
    text.PrepareUpload()
    VulkanWindowTarget.ScaleSceneFrame(compiler.Frame, scaleX, scaleY)
    let pixels = request.Result?.OwnedPixels ?? pagePixels
    let submitted = request.Request(compiler.Frame, VkClearColorValue{},
      VulkanReadbackRegion{ Width: uint32(pageOptions.PixelWidth), Height: uint32(pageOptions.PixelHeight) },
      scaleX, scaleY, pixels)
    if submitted != VkConstants.VK_SUCCESS {
      FinishPage(if submitted == VkConstants.VK_ERROR_DEVICE_LOST {
        OffscreenRenderStatus.DeviceLost
      } else { OffscreenRenderStatus.Failed }, "Offscreen readback submission failed with Vulkan result $submitted")
    }
  }

  private func PollPage() {
    guard let request = pooledReadback, let active = runtime else { return }
    let allocator = active.Runtime.MemoryAllocator
    let result = request.PollCompletion()
    if result == VkConstants.VK_NOT_READY { return }
    if result != VkConstants.VK_SUCCESS {
      FinishPage(if result == VkConstants.VK_ERROR_DEVICE_LOST {
        OffscreenRenderStatus.DeviceLost
      } else { OffscreenRenderStatus.Failed }, "Offscreen readback completion failed with Vulkan result $result")
      return
    }
    if Interlocked.CompareExchange(ref pageCancelled, 0, 0) != 0 {
      FinishPage(OffscreenRenderStatus.Cancelled)
      return
    }
    if !pageRepeat {
      FinishPage(OffscreenRenderStatus.Success)
      return
    }
    if !allocator.TryBeginOperationLimit(pageBytesRemaining) { return }
    try {
      SubmitPage()
    } catch (_ VulkanOperationBudgetException) {
      FinishPage(OffscreenRenderStatus.BudgetExceeded)
    } catch (error InvalidOperationException) {
      FinishPage(if active.Runtime.DeviceLost {
        OffscreenRenderStatus.DeviceLost
      } else { OffscreenRenderStatus.Failed }, error.Message)
    } catch (error Exception) {
      FinishPage(OffscreenRenderStatus.Failed, error.Message)
    } finally {
      pageBytesRemaining = allocator.EndOperationLimit()
    }
    WakeOwner()
  }

  private func FinishPage(status OffscreenRenderStatus, errorMessage string = "") {
    let completion = pageCompletion
    var capture WindowCapture?
    if status == OffscreenRenderStatus.Success {
      if let result = pooledReadback?.Result { capture = WindowCapture(result) }
    }
    pageCompletion = nil
    pageCancellation.Dispose()
    pageOwnerClose.Dispose()
    pagePixels = nil
    if status == OffscreenRenderStatus.DeviceLost {
      ReleasePool(deviceLost: true)
    } else if !poolResources || status == OffscreenRenderStatus.Failed {
      ReleasePool(deviceLost: false)
    } else {
      pooledImages?.ResetReferences()
      if let existing = pooledReadback {
        if existing.State == VulkanReadbackState.Idle || existing.State == VulkanReadbackState.Complete {
          try { existing.Reset() } catch (cleanup Exception) { ReleaseTargetPair(deviceLost: false) }
        } else {
          ReleaseTargetPair(deviceLost: false)
        }
      }
    }
    try { pageWindow?.Close() }
    catch (error Exception) { completion?.TrySetException(error) }
    pageWindow = nil
    completion?.TrySetResult(OffscreenRenderResult{ Status: status, Capture: capture, Error: errorMessage })
  }

  private func ReleaseTargetPair(deviceLost bool) {
    let request = pooledReadback
    pooledReadback = nil
    pooledTarget = nil
    if let existing = request {
      if deviceLost {
        try { existing.AbandonAfterDeviceLoss() } catch (cleanup Exception) { }
      } else if existing.TargetPending {
        try { existing.DrainAndDispose() } catch (cleanup Exception) { }
      } else {
        try { existing.Dispose() } catch (cleanup Exception) { }
      }
    }
  }

  private func ReleasePool(deviceLost bool) {
    ReleaseTargetPair(deviceLost)
    pooledMailbox = nil
    if let images = pooledImages {
      pooledImages = nil
      try { images.Dispose() } catch (cleanup Exception) { }
    }
    pooledText = nil
    pooledCompiler = nil
    if let colorAtlas = pooledColorAtlas {
      pooledColorAtlas = nil
      if deviceLost {
        try { colorAtlas.DisposeAfterDeviceLoss() } catch (cleanup Exception) { }
      } else {
        try { colorAtlas.Dispose() } catch (cleanup Exception) { }
      }
    }
    if let atlases = pooledAtlases {
      pooledAtlases = nil
      if deviceLost {
        try { atlases.DisposeAfterDeviceLoss() } catch (cleanup Exception) { }
      } else {
        try { atlases.Dispose() } catch (cleanup Exception) { }
      }
    }
    poolGeneration = 0uL
  }

  private func WakeOwner() {
    wakeCallback?.Invoke()
  }

  public func DrainStartupForRecovery() bool -> true

  public func RecoveryRuntime() VulkanSharedLease? -> runtime

  public func ServiceRecoveryQueueCompletion() {
    Poll(true)
  }

  public func ServiceExternalImageCompletion() {
    Poll(true)
  }

  public func AbandonForDeviceRecovery() {
    AbandonForDeviceRecovery(releaseRuntime: true)
  }

  internal func AbandonForDeviceRecovery(releaseRuntime bool) {
    queuedPage = nil
    queuedPageResult?.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.DeviceLost, Error: "" })
    queuedPageResult = nil
    if pageCompletion != nil {
      FinishPage(OffscreenRenderStatus.DeviceLost)
    } else {
      ReleasePool(deviceLost: true)
    }
    if releaseRuntime {
      let stale = runtime
      runtime = nil
      if let lease = stale {
        try { lease.AbandonAfterDeviceLoss() } catch (cleanup Exception) { }
      }
      if ownsVulkanLoader {
        try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
        ownsVulkanLoader = false
      }
    }
  }

  public func RebuildAfterDeviceRecovery() {
    if runtime != nil { return }
    if let shared = VulkanSharedRuntime.TryAcquire() {
      runtime = shared
      return
    }
    var loaded = false
    runtime = VulkanDeviceBootstrap.BootstrapHeadlessSharedRuntime(host, out loaded)
    ownsVulkanLoader = loaded
  }

  public func FinishDeviceRecovery() { }

  public func RecordDeviceRecovery(result VkResult, oldGeneration uint64, targetCount int32) { }

  public func RecordDeviceRecoveryFailure(result VkResult) { }

  public func CleanupFailedDeviceRecovery() {
    AbandonForDeviceRecovery(releaseRuntime: true)
  }

  public func MarkRecoveryTerminal(failure VulkanTerminalFailure) {
    queuedPage = nil
    queuedPageResult?.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.DeviceLost, Error: "" })
    queuedPageResult = nil
    if pageCompletion != nil {
      FinishPage(OffscreenRenderStatus.DeviceLost)
    } else {
      ReleasePool(deviceLost: true)
    }
    runtime = nil
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    if registeredForRecovery {
      VulkanDeviceRecoveryCoordinator.Unregister(this)
    }
    CancelQueuedPage()
    if pageCompletion != nil {
      Interlocked.Exchange(ref pageCancelled, 1)
    }
    let lost = runtime?.Runtime.DeviceLost == true
    ReleasePool(deviceLost: lost)
    let activeRuntime = runtime
    runtime = nil
    if let lease = activeRuntime {
      if lost {
        try { lease.AbandonAfterDeviceLoss() } catch (cleanup Exception) { }
      } else {
        lease.Release()
      }
    }
    if ownsVulkanLoader {
      try { host.UnloadVulkanLibrary() } catch (cleanup Exception) { }
      ownsVulkanLoader = false
    }
  }
}

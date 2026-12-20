package Goo

import Goo.Embedding
import System
import System.Diagnostics
import System.Numerics
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

private sealed class MetalCaptureState : IDisposable {
  internal var Active bool
  internal var Width int32
  internal var Height int32
  internal var BytesPerRow int32
  internal var SignalValue uint64
  internal var StagingBuffer nint
  internal var ReusablePixels ([]uint8)?
  internal var Result WindowReadbackResult?

  public func Dispose() {
    if StagingBuffer != nint(0) {
      MetalAbi.Release(StagingBuffer)
      StagingBuffer = nint(0)
    }
    Active = false
    SignalValue = 0uL
    ReusablePixels = nil
    Result = nil
  }
}

/// Direct native macOS Metal WindowRenderTarget over SDL3 + CAMetalLayer (osx-arm64 & osx-x64).
internal unsafe sealed class MetalWindowTarget : WindowRenderTarget, IDisposable {
  private const MaxFramesInFlight int32 = 3

  private let host SdlHost
  private let ctx MetalDeviceContext
  private let layerBridge CametalLayerBridge
  private let sharedEvent nint
  private let frameSemaphore nint
  private var slots []MetalFrameSlot = []MetalFrameSlot{}
  private let sceneRenderer MetalSceneRenderer
  private let capture MetalCaptureState = MetalCaptureState()
  private let isTransparent bool

  private var width int32
  private var height int32
  private var hidden bool
  private var needsRender bool = true
  private var presentDemand bool
  private var forceRenderDemand bool
  private var lastFrameSubmitted bool
  private var lastDamage DamageResult = DamageResult.Unchanged
  private var activeSlotIndex int32
  private var nextSignalValue uint64
  private var completedSignalValue uint64
  private var activePool nint
  private var activeDrawable nint
  private var activeCommandBuffer nint
  private var captureFailure Exception?
  private var disposed bool

  public event PresentationAccepted Action[int64]

  internal init(host SdlHost) {
    this.host = host
    isTransparent = host.Transparent
    ctx = MetalDeviceContext()
    try {
      sharedEvent = MetalAbi.SendPtr(ctx.Device, MetalSelectors.NewSharedEvent)
      frameSemaphore = MetalAbi.CreateSemaphore(nint(MaxFramesInFlight))
      if sharedEvent == nint(0) || frameSemaphore == nint(0) {
        throw GraphicsUnavailableException("Failed to create Metal synchronization objects.")
      }
      layerBridge = CametalLayerBridge(host.WindowHandle, ctx.Device, isTransparent, host.VSync)
      let created = [MaxFramesInFlight]MetalFrameSlot
      var built = 0
      try {
        for i in 0 ... MaxFramesInFlight {
          created[i] = MetalFrameSlot(ctx.Device, ctx.Capabilities.HasUnifiedMemory)
          built = i + 1
        }
      } catch {
        for i in 0 ... built { created[i].Dispose() }
        rethrow
      }
      slots = created
      sceneRenderer = MetalSceneRenderer(ctx, MtlPixelFormat.BGRA8Unorm)
    } catch {
      Dispose()
      rethrow
    }
  }

  public prop RenderingDevice RenderingDeviceInfo { get -> disposed ? default(RenderingDeviceInfo) : ctx.RenderingDevice }
  public prop IsTransparent bool { get -> isTransparent }
  public prop ProfileSink FrameProfileSink? { get -> nil }
  public prop NeedsRender bool {
    get -> !disposed && !hidden && width > 0 && height > 0
      && (needsRender || presentDemand || forceRenderDemand || sceneRenderer.NeedsRedraw)
  }
  public prop MemoryPressureWaiting bool { get -> false }
  public prop LastFrameSubmitted bool { get -> lastFrameSubmitted }
  public prop LastFrameDamageResult DamageResult { get -> lastDamage }
  public prop QueueWorkPending bool { get -> !disposed && PollSharedEvent() < nextSignalValue }
  public prop RetirementWorkPending bool { get -> false }
  public prop SupportsShaders bool { get -> true }
  public prop CaptureFailure Exception? { get -> captureFailure }

  public func PrepareClose() bool -> !QueueWorkPending

  public func WaitForClose() {
    if disposed || sharedEvent == nint(0) { return }
    while PollSharedEvent() < nextSignalValue { Thread.Sleep(1) }
  }

  // The scheduler services every window during a drag. Check the window that owns this layer.
  private func isLiveResize() bool {
    let window = host.GetNativeWindowHandle()
    return window.Kind == NativeWindowKind.Cocoa && window.Handle != nint(0)
      && MetalAbi.SendBool(window.Handle, MetalSelectors.InLiveResize) != uint8(0)
  }

  internal func DrainLiveResizeQueue(timeoutMs int32) {
    if timeoutMs <= 0 || !QueueWorkPending || !isLiveResize() { return }
    // The scheduler cannot submit the new size until the previous frame signals.
    let _ = MetalAbi.SendBoolUInt64UInt64(sharedEvent, MetalSelectors.WaitUntilSignaledValue,
      nextSignalValue, uint64(timeoutMs))
  }

  public func SetVSync(value bool) {
    if !disposed { layerBridge.SetVSync(value) }
  }

  public func SetHidden(value bool) {
    if hidden && !value { needsRender = true }
    hidden = value
  }

  public func SetFrameDemand(presentRequired bool, forceRender bool) {
    presentDemand = presentRequired
    forceRenderDemand = forceRender
    if presentRequired || forceRender { needsRender = true }
  }

  public func Resize(width int32, height int32) bool {
    if width < 0 || height < 0 { return false }
    this.width = width
    this.height = height
    if width > 0 && height > 0 {
      let scale = host.PixelDensity > 0.0F ? float64(host.PixelDensity) : 1.0
      layerBridge.ConfigureSize(width, height, scale)
      needsRender = true
    }
    return true
  }

  public func BeginFrame() {
    lastFrameSubmitted = false
    lastDamage = DamageResult.Unchanged
    if disposed || hidden || width <= 0 || height <= 0 { return }
    let slot = slots[activeSlotIndex]
    while slot.PendingSignalValue != 0uL && PollSharedEvent() < slot.PendingSignalValue {
      let _ = MetalAbi.WaitSemaphore(frameSemaphore, 1_000_000uL)
    }
    let liveResize = isLiveResize()
    activePool = MetalAbi.PushAutoreleasePool()
    layerBridge.SetFramebufferOnly(!capture.Active)
    activeDrawable = layerBridge.NextDrawable(liveResize)
    if activeDrawable == nint(0) {
      MetalAbi.PopAutoreleasePool(activePool)
      activePool = nint(0)
      return
    }
    activeCommandBuffer = MetalAbi.SendPtr(ctx.CommandQueue, MetalSelectors.CommandBuffer)
    if activeCommandBuffer == nint(0) {
      activeDrawable = nint(0)
      MetalAbi.PopAutoreleasePool(activePool)
      activePool = nint(0)
    }
  }

  public func Render(root Node?, portalRoot Node?, background Color, dpi Vector2, overlay DiagnosticOverlay?) {
    if disposed || activeCommandBuffer == nint(0) || activeDrawable == nint(0) { return }
    let drawableTex = MetalAbi.SendPtr(activeDrawable, MetalSelectors.Texture)
    let ok = sceneRenderer.CompileAndEncode(
      activeCommandBuffer, drawableTex, slots[activeSlotIndex],
      root, portalRoot, background, width, height, dpi, overlay)
    if !ok {
      needsRender = true
      AbortActiveFrame()
      return
    }
    lastDamage = DamageResult.Rendered
    if capture.Active && capture.SignalValue == 0uL && capture.StagingBuffer != nint(0)
      && capture.Width == width && capture.Height == height {
      let blit = MetalAbi.SendPtr(activeCommandBuffer, MetalSelectors.BlitCommandEncoder)
      if blit != nint(0) {
        MetalAbi.SendCopyTextureToBuffer(blit, MetalSelectors.CopyFromTextureToBuffer,
          drawableTex, 0uL, 0uL,
          MtlOrigin{ X: 0uL, Y: 0uL, Z: 0uL },
          MtlSize{ Width: uint64(width), Height: uint64(height), Depth: 1uL },
          capture.StagingBuffer, 0uL, uint64(capture.BytesPerRow),
          uint64(capture.BytesPerRow) * uint64(height))
        if !ctx.Capabilities.HasUnifiedMemory {
          MetalAbi.SendVoidPtr(blit, MetalSelectors.SynchronizeResource, capture.StagingBuffer)
        }
        MetalAbi.SendVoid(blit, MetalSelectors.EndEncoding)
      }
    }
  }

  public func Present() {
    if activeCommandBuffer == nint(0) || activeDrawable == nint(0) { return }
    try {
      nextSignalValue++
      slots[activeSlotIndex].PendingSignalValue = nextSignalValue
      if capture.Active && capture.SignalValue == 0uL { capture.SignalValue = nextSignalValue }
      let transactional = layerBridge.PresentsWithTransaction
      if !transactional {
        MetalAbi.SendVoidPtr(activeCommandBuffer, MetalSelectors.PresentDrawable, activeDrawable)
      }
      MetalAbi.SendVoidPtrUInt64(activeCommandBuffer, MetalSelectors.EncodeSignalEventValue, sharedEvent, nextSignalValue)
      MetalAbi.SendVoid(activeCommandBuffer, MetalSelectors.Commit)
      if transactional {
        // Only a direct drawable present joins AppKit's current resize transaction.
        MetalAbi.SendVoid(activeCommandBuffer, MetalSelectors.WaitUntilScheduled)
        MetalAbi.SendVoid(activeDrawable, MetalSelectors.Present)
      }
      activeSlotIndex = (activeSlotIndex + 1) % MaxFramesInFlight
      needsRender = false
      presentDemand = false
      forceRenderDemand = false
      lastFrameSubmitted = true
      PresentationAccepted?.Invoke(Stopwatch.GetTimestamp())
    } finally {
      activeCommandBuffer = nint(0)
      activeDrawable = nint(0)
      MetalAbi.PopAutoreleasePool(activePool)
      activePool = nint(0)
    }
  }

  public func ServicePendingSubmission() bool -> false

  public func PollQueueCompletion() bool {
    if disposed || sharedEvent == nint(0) { return false }
    let observed = PollSharedEvent()
    if observed > completedSignalValue {
      completedSignalValue = observed
      let _ = MetalAbi.SignalSemaphore(frameSemaphore)
      return true
    }
    return false
  }

  public func RequestCapture(
    root Node?, portalRoot Node?, background Color, dpi Vector2, reusablePixels([]uint8)? = nil
  ) WindowReadbackRequestStatus {
    if disposed || width <= 0 || height <= 0 { return WindowReadbackRequestStatus.NotReady }
    if capture.Active { return WindowReadbackRequestStatus.Busy }
    let bytesPerRow = (width * 4 + 255) & ~255
    let totalBytes = uint64(bytesPerRow) * uint64(height)
    let opts = ctx.Capabilities.HasUnifiedMemory
      ? uint64(MtlResourceOptions.StorageModeShared)
      : uint64(MtlResourceOptions.StorageModeManaged)
    let staging = MetalAbi.SendPtrUInt64UInt64(ctx.Device, MetalSelectors.NewBufferWithLengthOptions, totalBytes, opts)
    if staging == nint(0) {
      captureFailure = InvalidOperationException("Failed to allocate Metal capture staging buffer.")
      return WindowReadbackRequestStatus.Failed
    }
    capture.StagingBuffer = staging
    capture.Width = width
    capture.Height = height
    capture.BytesPerRow = bytesPerRow
    capture.SignalValue = 0uL
    capture.ReusablePixels = reusablePixels
    capture.Result = nil
    capture.Active = true
    needsRender = true
    return WindowReadbackRequestStatus.Accepted
  }

  public func PollCapture() WindowReadbackPollStatus {
    if !capture.Active { return WindowReadbackPollStatus.NotReady }
    if capture.Result != nil { return WindowReadbackPollStatus.Complete }
    if capture.SignalValue == 0uL || PollSharedEvent() < capture.SignalValue {
      return WindowReadbackPollStatus.NotReady
    }
    let tightRow = capture.Width * 4
    let byteCount = tightRow * capture.Height
    let dst = capture.ReusablePixels != nil && capture.ReusablePixels!!.Length == byteCount
      ? capture.ReusablePixels!! : [byteCount]uint8
    let basePtr = MetalAbi.SendPtr(capture.StagingBuffer, MetalSelectors.Contents)
    for row in 0 ... capture.Height {
      Marshal.Copy(basePtr + nint(row * capture.BytesPerRow), dst, row * tightRow, tightRow)
    }
    SoftwarePixelOps.SwizzleBgraToRgbaInPlace(dst.AsSpan())
    capture.Result = SoftwareReadbackResult(uint32(capture.Width), uint32(capture.Height), dst)
    return WindowReadbackPollStatus.Complete
  }

  public func TakeCaptureResult() WindowReadbackResult? {
    let res = capture.Result
    capture.Dispose()
    return res
  }

  internal func CreateOffscreenSession(ownerClosed CancellationToken) OffscreenRenderSessionResult {
    if disposed { return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady, Error: "" } }
    let backend = MetalOffscreenRenderer(ctx.Retain())
    return OffscreenRenderSessionResult(OffscreenRenderStatus.Success, OffscreenRenderSession(backend, ownerClosed))
  }

  internal func RenderOffscreenAsync(
    root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
    ownerClosed CancellationToken, reusable WindowCapture?
  ) Task[OffscreenRenderResult] {
    if disposed { return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady, Error: "" }) }
    using let backend = MetalOffscreenRenderer(ctx.Retain())
    return backend.RenderOffscreenAsync(root, options, cancellation, ownerClosed, reusable)
  }

  private func AbortActiveFrame() {
    activeCommandBuffer = nint(0)
    activeDrawable = nint(0)
    if activePool != nint(0) {
      MetalAbi.PopAutoreleasePool(activePool)
      activePool = nint(0)
    }
  }

  private func PollSharedEvent() uint64 ->
    sharedEvent != nint(0) ? MetalAbi.SendUInt64(sharedEvent, MetalSelectors.SignaledValue) : 0uL

  public func Dispose() {
    if disposed { return }
    WaitForClose()
    disposed = true
    AbortActiveFrame()
    capture.Dispose()
    sceneRenderer?.Dispose()
    for i in 0 ... slots.Length { slots[i].Dispose() }
    layerBridge?.Dispose()
    if frameSemaphore != nint(0) { MetalAbi.ReleaseDispatchObject(frameSemaphore) }
    if sharedEvent != nint(0) { MetalAbi.Release(sharedEvent) }
    ctx?.Dispose()
  }
}

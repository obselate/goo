package Goo

import System
import System.Numerics
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

/// Headless / shared-device offscreen Metal renderer implementing IOffscreenBackend for macOS (osx-arm64 & osx-x64).
internal unsafe sealed class MetalOffscreenRenderer : IOffscreenBackend {
  private let ctx MetalDeviceContext
  private let slot MetalFrameSlot
  private let sceneRenderer MetalSceneRenderer
  private var targetTexture nint
  private var targetWidth int32
  private var targetHeight int32
  private var stagingBuffer nint
  private var stagingCapacity uint64
  private var busy bool
  private var disposed bool

  internal init() {
    ctx = MetalDeviceContext()
    try {
      slot = MetalFrameSlot(ctx.Device, ctx.Capabilities.HasUnifiedMemory)
      sceneRenderer = MetalSceneRenderer(ctx, MtlPixelFormat.RGBA8Unorm, cacheTextAtNode: false)
    } catch {
      Dispose()
      rethrow
    }
  }

  internal init(sharedContext MetalDeviceContext) {
    ctx = sharedContext
    try {
      slot = MetalFrameSlot(ctx.Device, ctx.Capabilities.HasUnifiedMemory)
      sceneRenderer = MetalSceneRenderer(ctx, MtlPixelFormat.RGBA8Unorm, cacheTextAtNode: false)
    } catch {
      Dispose()
      rethrow
    }
  }

  public prop HasActiveWork bool { get -> busy }
  public prop QueueWorkPending bool { get -> busy }
  public prop RenderingDevice RenderingDeviceInfo {
    get -> disposed ? default(RenderingDeviceInfo) : ctx.RenderingDevice
  }

  public func PollQueueCompletion() { }
  public func WaitForActivity(timeoutMs int32) { Thread.Sleep(Math.Min(Math.Max(timeoutMs, 1), 4)) }
  public func PrepareClose() bool -> !busy
  public func WaitForClose() { }

  public func RenderOffscreenAsync(
    root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
    ownerClosed CancellationToken, reusable WindowCapture?, renderWindow Window? = nil
  ) Task[OffscreenRenderResult] {
    if disposed { return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.NotReady, nil)) }
    if root.contextWindow != nil {
      throw InvalidOperationException(
        "The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
    }
    if cancellation.IsCancellationRequested || ownerClosed.IsCancellationRequested {
      return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Cancelled, nil))
    }
    if busy { return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Busy, nil)) }
    let w = options.PixelWidth
    let h = options.PixelHeight
    let pixels = uint64(w) * uint64(h)
    if pixels > uint64(Int32.MaxValue) / 4uL || pixels * 4uL > uint64(options.MaxBytes) {
      return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.BudgetExceeded, nil))
    }
    if w > 16384 || h > 16384 {
      return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Unsupported, nil))
    }

    busy = true
    let page = renderWindow ?? Window{ Root: root, Size: options.Size, Background: options.Background }
    try {
      page.PrepareOffscreenPage(options)
      if cancellation.IsCancellationRequested || ownerClosed.IsCancellationRequested {
        return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Cancelled, nil))
      }
      EnsureTargetAndStaging(w, h, out var bytesPerRow)
      let scale = Vector2(float32(float64(w) / options.Size.Width), float32(float64(h) / options.Size.Height))
      let pool = MetalAbi.PushAutoreleasePool()
      try {
        // Up to 2 passes if text atlas or image upload requested a redraw on the first pass.
        var rendered = false
        for _ in 0 ... 2 {
          let cmdBuf = MetalAbi.SendPtr(ctx.CommandQueue, MetalSelectors.CommandBuffer)
          if cmdBuf == nint(0) {
            return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Failed, nil,
              InvalidOperationException("MTLCommandQueue.commandBuffer returned null")))
          }
          rendered = sceneRenderer.CompileAndEncode(
            cmdBuf, targetTexture, slot, page.Tree, page.PortalRoot, options.Background, w, h, scale)
          if rendered {
            let blit = MetalAbi.SendPtr(cmdBuf, MetalSelectors.BlitCommandEncoder)
            if blit != nint(0) {
              MetalAbi.SendCopyTextureToBuffer(blit, MetalSelectors.CopyFromTextureToBuffer,
                targetTexture, 0uL, 0uL,
                MtlOrigin{ X: 0uL, Y: 0uL, Z: 0uL },
                MtlSize{ Width: uint64(w), Height: uint64(h), Depth: 1uL },
                stagingBuffer, 0uL, uint64(bytesPerRow), uint64(bytesPerRow) * uint64(h))
              if !ctx.Capabilities.HasUnifiedMemory {
                MetalAbi.SendVoidPtr(blit, MetalSelectors.SynchronizeResource, stagingBuffer)
              }
              MetalAbi.SendVoid(blit, MetalSelectors.EndEncoding)
            }
          }
          MetalAbi.SendVoid(cmdBuf, MetalSelectors.Commit)
          MetalAbi.SendVoid(cmdBuf, MetalSelectors.WaitUntilCompleted)
          if rendered && !sceneRenderer.NeedsRedraw { break }
        }
        if !rendered {
          return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Failed, nil,
            InvalidOperationException("Metal offscreen render deferred")))
        }
        let tightRow = w * 4
        let totalBytes = tightRow * h
        let dst = if let prev = reusable && prev.Pixels.Length == totalBytes { prev.Pixels } else { [totalBytes]uint8 }
        let basePtr = MetalAbi.SendPtr(stagingBuffer, MetalSelectors.Contents)
        for row in 0 ... h {
          Marshal.Copy(basePtr + nint(row * bytesPerRow), dst, row * tightRow, tightRow)
        }
        let result = SoftwareReadbackResult(uint32(w), uint32(h), dst)
        return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Success, WindowCapture(result, reusable)))
      } finally { MetalAbi.PopAutoreleasePool(pool) }
    } catch (e Exception) {
      return Task.FromResult(OffscreenRenderResult(OffscreenRenderStatus.Failed, nil, e))
    } finally {
      busy = false
      try { page.Close() } catch (_ Exception) { }
    }
  }

  private func EnsureTargetAndStaging(width int32, height int32, out bytesPerRow int32) {
    bytesPerRow = (width * 4 + 255) & ~255
    let required = uint64(bytesPerRow) * uint64(height)
    if targetTexture == nint(0) || targetWidth != width || targetHeight != height {
      if targetTexture != nint(0) {
        MetalAbi.Release(targetTexture)
        targetTexture = nint(0)
      }
      let pool = MetalAbi.PushAutoreleasePool()
      try {
        let cls = MetalAbi.GetClass("MTLTextureDescriptor")
        let desc = MetalAbi.SendPtr(MetalAbi.SendPtr(cls, MetalSelectors.Alloc), MetalSelectors.Init)
        try {
          MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetTextureType, uint64(MtlTextureType.Type2D))
          MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetPixelFormat, uint64(MtlPixelFormat.RGBA8Unorm))
          MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetWidth, uint64(width))
          MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetHeight, uint64(height))
          MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetUsage,
            uint64(MtlTextureUsage.RenderTarget | MtlTextureUsage.ShaderRead))
          MetalAbi.SendVoidUInt64(desc, MetalSelectors.SetStorageMode, uint64(MtlStorageMode.Private))
          targetTexture = MetalAbi.SendPtrPtr(ctx.Device, MetalSelectors.NewTextureWithDescriptor, desc)
          if targetTexture == nint(0) {
            throw InvalidOperationException("Failed to allocate Metal offscreen render texture.")
          }
          targetWidth = width
          targetHeight = height
        } finally { MetalAbi.Release(desc) }
      } finally { MetalAbi.PopAutoreleasePool(pool) }
    }
    if stagingBuffer == nint(0) || stagingCapacity < required {
      if stagingBuffer != nint(0) {
        MetalAbi.Release(stagingBuffer)
        stagingBuffer = nint(0)
      }
      let opts = ctx.Capabilities.HasUnifiedMemory
        ? uint64(MtlResourceOptions.StorageModeShared)
        : uint64(MtlResourceOptions.StorageModeManaged)
      stagingBuffer = MetalAbi.SendPtrUInt64UInt64(ctx.Device, MetalSelectors.NewBufferWithLengthOptions, required, opts)
      if stagingBuffer == nint(0) {
        throw InvalidOperationException("Failed to allocate Metal offscreen readback buffer.")
      }
      stagingCapacity = required
    }
  }

  public func Dispose() {
    if disposed { return }
    disposed = true
    if stagingBuffer != nint(0) {
      MetalAbi.Release(stagingBuffer)
      stagingBuffer = nint(0)
    }
    if targetTexture != nint(0) {
      MetalAbi.Release(targetTexture)
      targetTexture = nint(0)
    }
    sceneRenderer?.Dispose()
    slot?.Dispose()
    ctx?.Dispose()
  }
}

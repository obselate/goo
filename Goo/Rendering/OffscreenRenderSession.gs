package Goo

import System
import System.Collections.Generic
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

private data struct RenderSubSelState(Pref RendererPreference, Resolved bool, Sw bool, Reason string)

internal class RendererSelection {
  shared {
    private let gate object = Object()
    private var st RenderSubSelState = RenderSubSelState(RendererPreference.Automatic, false, false, "")

    internal prop Preference RendererPreference {
      get { lock gate { return st.Pref } }
      set {
        lock gate {
          if st.Resolved {
            throw InvalidOperationException(
              "The renderer must be selected before the first window or offscreen session.")
          }
          st = st with { Pref = value }
        }
      }
    }

    internal prop Software bool { get -> resolveState().Sw }
    internal prop SoftwareReason string { get { lock gate { return st.Reason } } }
    internal func Resolve() RendererPreference -> resolveState().Pref
    internal prop AllowsFallback bool {
      get -> Resolve() == RendererPreference.Automatic && !VulkanDrivers.ExplicitlyConfigured
    }
    internal func SelectSoftware(r string) { lock gate { st = st with { Sw = true, Reason = r } } }
    internal func ResetForTest() {
      lock gate { st = RenderSubSelState(RendererPreference.Automatic, false, false, "") }
    }

    private func resolveState() RenderSubSelState {
      lock gate {
        if !st.Resolved {
          let isSw = st.Pref == RendererPreference.Software
          st = RenderSubSelState(st.Pref, true, st.Sw || isSw,
            isSw ? "software renderer selected" : st.Reason)
        }
        return st
      }
    }
  }
}

internal enum OffscreenRenderStatus {
  Success;
  Busy;
  NotReady;
  Unsupported;
  BudgetExceeded;
  DeviceLost;
  Cancelled;
  Failed;
}

private func validDim(v float64) bool -> Double.IsFinite(v) && v > 0.0 && v < float64(Int32.MaxValue)
private func checkRange(ok bool, name string) { if !ok { throw ArgumentOutOfRangeException(name) } }
private func checkScaleBudget(scale float64, maxBytes int64) {
  checkRange(Double.IsFinite(scale) && scale > 0.0, "scale")
  checkRange(maxBytes > 0L, "maxBytes")
}
private func requireUnattached(root Cell) {
  if root.contextWindow != nil {
    throw InvalidOperationException(
      "The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
  }
}
private func offErr(s OffscreenRenderStatus, e Exception? = nil) OffscreenRenderResult ->
  OffscreenRenderResult(s, nil, e)

/// Specifies Size in layout units, PixelWidth, PixelHeight, Background, MaxBytes, and Settle convergence.
public struct OffscreenRenderOptions : IEquatable[OffscreenRenderOptions] {
  private var maxBytes int64
  /// Default operation byte budget (128 MiB), sufficient for 4K UHD RGBA8 readback.
  public const DefaultMaxBytes int64 = 134_217_728L
  /// Gets the logical layout viewport size.
  public prop Size LayoutSize { get; init; }
  /// Gets the output pixel width.
  public prop PixelWidth int32 { get; init; }
  /// Gets the output pixel height.
  public prop PixelHeight int32 { get; init; }
  /// Gets the clear background color.
  public prop Background Color { get; init; }
  /// Gets the maximum operation byte budget. 0 means DefaultMaxBytes.
  public prop MaxBytes int64 { get -> maxBytes == 0L ? DefaultMaxBytes : maxBytes init -> maxBytes = value }
  /// Gets whether offscreen preparation settles multi-pass layout, virtualization, and immediate Post work before capturing.
  public prop Settle bool { get; init; }

  shared {
    /// Creates render options from explicit output pixel dimensions and a display scale.
    public func FromPixels(pixelWidth int32, pixelHeight int32, scale float64 = 1.0,
      background Color = default(Color), maxBytes int64 = DefaultMaxBytes,
      settle bool = false) OffscreenRenderOptions {
      checkRange(pixelWidth > 0, "pixelWidth")
      checkRange(pixelHeight > 0, "pixelHeight")
      checkScaleBudget(scale, maxBytes)
      let (lw, lh) = (float64(pixelWidth) / scale, float64(pixelHeight) / scale)
      checkRange(validDim(lw) && validDim(lh), "scale")
      return OffscreenRenderOptions{ Size: LayoutSize(lw, lh), PixelWidth: pixelWidth,
        PixelHeight: pixelHeight, Background: background, MaxBytes: maxBytes, Settle: settle }
    }
  }

  /// Creates render options from a logical size and pixel scale.
  public init(size LayoutSize, scale float64 = 1.0, background Color = default(Color),
    maxBytes int64 = DefaultMaxBytes, settle bool = false) {
    checkRange(validDim(size.Width) && validDim(size.Height), "size")
    checkScaleBudget(scale, maxBytes)
    let pw = Math.Round(size.Width * scale, MidpointRounding.AwayFromZero)
    let ph = Math.Round(size.Height * scale, MidpointRounding.AwayFromZero)
    let ok = (v float64) -> v >= 1.0 && v <= float64(Int32.MaxValue)
    checkRange(ok(pw) && ok(ph), "scale")
    Size = size
    PixelWidth = int32(pw)
    PixelHeight = int32(ph)
    Background = background
    MaxBytes = maxBytes
    Settle = settle
  }

  /// Reports whether another options value matches this one.
  public func Equals(other OffscreenRenderOptions) bool ->
    Size == other.Size && PixelWidth == other.PixelWidth && PixelHeight == other.PixelHeight
      && Background.ContentEquals(other.Background) && MaxBytes == other.MaxBytes && Settle == other.Settle

  /// Reports whether an object is an equal options value.
  public override func Equals(obj object?) bool ->
    if obj is OffscreenRenderOptions o { Equals(o) } else { false }

  /// Returns a hash code for this options value.
  public override func GetHashCode() int32 ->
    HashCode.Combine(Size, PixelWidth, PixelHeight, Background, MaxBytes, Settle)
}

/// Reports whether two offscreen render options are equal.
public func (left OffscreenRenderOptions) operator == (right OffscreenRenderOptions) bool -> left.Equals(right)
/// Reports whether two offscreen render options differ.
public func (left OffscreenRenderOptions) operator != (right OffscreenRenderOptions) bool -> !left.Equals(right)

internal data struct OffscreenRenderResult(Status OffscreenRenderStatus,
  Capture WindowCapture?, Error Exception? = nil) {
  internal prop IsSuccess bool { get -> Status == OffscreenRenderStatus.Success }
}

internal data struct OffscreenRenderSessionResult(Status OffscreenRenderStatus,
  Session OffscreenRenderSession?, Error string = "") {
  internal prop IsSuccess bool { get -> Status == OffscreenRenderStatus.Success }
}

private data struct HeadlessOffscreenRequest(Root Cell, Options OffscreenRenderOptions,
  Cancellation CancellationToken, Reusable WindowCapture?,
  Completion TaskCompletionSource[OffscreenRenderResult])

internal func renderSoftwareOffscreen(root Cell, options OffscreenRenderOptions,
  cancellation CancellationToken, closed CancellationToken, reusable WindowCapture?,
  out skipped int32, renderWindow Window? = nil,
  context SoftwareOffscreenContext? = nil) OffscreenRenderResult {
  skipped = 0
  requireUnattached(root)
  let cancel = () -> cancellation.IsCancellationRequested || closed.IsCancellationRequested
  if cancel() { return offErr(OffscreenRenderStatus.Cancelled) }
  if uint64(options.PixelWidth) * uint64(options.PixelHeight)
    > Math.Min(uint64(Array.MaxLength), uint64(options.MaxBytes)) / 4uL {
    return offErr(OffscreenRenderStatus.BudgetExceeded)
  }
  let page = renderWindow ?? Window{ Root: root, Size: options.Size, Background: options.Background }
  try {
    page.PrepareOffscreenPage(options)
    if cancel() { return offErr(OffscreenRenderStatus.Cancelled) }
    let data = if let w = context { w.Render(page.Tree, page.PortalRoot, options, out skipped) }
      else { SoftwareOffscreenRenderer.Render(page.Tree, page.PortalRoot, options, out skipped) }
    if cancel() { return offErr(OffscreenRenderStatus.Cancelled) }
    if let tgt = reusable?.Pixels && tgt.Length == data.Length { data.AsSpan().CopyTo(tgt.AsSpan()) }
    return OffscreenRenderResult(OffscreenRenderStatus.Success,
      WindowCapture(SoftwareReadbackResult(uint32(options.PixelWidth), uint32(options.PixelHeight), data),
        reusable))
  } catch (e Exception) { return offErr(OffscreenRenderStatus.Failed, e) }
  finally { page.Close() }
}

internal interface IOffscreenBackend : IDisposable {
  prop HasActiveWork bool { get; }
  prop QueueWorkPending bool { get; }
  prop RenderingDevice RenderingDeviceInfo { get; }
  func RenderOffscreenAsync(root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
    ownerClosed CancellationToken, reusable WindowCapture?, renderWindow Window? = nil) Task[OffscreenRenderResult];
  func PollQueueCompletion();
  func WaitForActivity(timeoutMs int32);
  func PrepareClose() bool;
  func WaitForClose();
}

/// Holds a shared renderer alive without owning a native presentation surface.
/// Create, render and dispose it on the creating thread.
/// Both window-created sessions and standalone headless sessions complete RenderAsync automatically.
/// Software sessions complete synchronously.
public class OffscreenRenderSession : IDisposable {
  private let renderer IOffscreenBackend?
  private let closed CancellationToken
  private let threadId int32
  private let syncCtx SynchronizationContext?
  private let gate object = Object()
  private var queue Queue[HeadlessOffscreenRequest]?
  private var pumpActive bool
  private var swCtx SoftwareOffscreenContext?
  private var swBusy bool
  private var closing bool
  private var disposed bool
  internal prop SkippedDraws int32 { get; private set; }
  internal var SourceWindow Window?
  internal var RenderWindow Window?

  shared {
    /// Creates a renderer without a native window or presentation surface, or returns nil when creation fails.
    /// @returns A caller-owned offscreen render session, or nil on failure.
    public func Create() OffscreenRenderSession? -> CreateResult().Session
    /// Opens an offscreen render session sharing an open window's graphics device, or returns nil when closed or unsupported.
    /// @param window An open Goo window on its UI thread.
    /// @returns A caller-owned offscreen render session, or nil when unavailable.
    public func Open(window Window) OffscreenRenderSession? ->
      (window ?? throw ArgumentNullException("window")).CreateOffscreenSession()
    /// Renders a fresh, unattached cell using an open window's renderer without resizing or presenting that window.
    /// @returns The image, or nil when the render is cancelled or unavailable. An error that no OnError takes fails the task.
    public func RenderAsync(window Window, root Cell, options OffscreenRenderOptions,
      cancellation CancellationToken = default(CancellationToken),
      reusable WindowCapture? = nil) Task[WindowCapture?] ->
      (window ?? throw ArgumentNullException("window")).RenderOffscreenAsync(
        root, options, cancellation, reusable)

    internal func CreateResult() OffscreenRenderSessionResult {
      let pref = RendererSelection.Resolve()
      if RendererSelection.Software { return CreateSoftware(CancellationToken.None) }
      try {
        let backend IOffscreenBackend = if OperatingSystem.IsMacOS() { MetalOffscreenRenderer() }
          else { VulkanOffscreenRenderer() }
        return OffscreenRenderSessionResult(OffscreenRenderStatus.Success,
          OffscreenRenderSession(backend, CancellationToken.None))
      } catch (e Exception) when (pref == RendererPreference.Automatic
        && !VulkanDrivers.ExplicitlyConfigured && !VulkanSharedRuntime.HasPublishedRuntime
        && (e is GraphicsUnavailableException || e is InvalidOperationException
          || e is PlatformNotSupportedException || e is ExternalException
          || e is DllNotFoundException || e is EntryPointNotFoundException)) {
        RendererSelection.SelectSoftware(e.Message)
        return CreateSoftware(CancellationToken.None)
      } catch (e Exception) {
        return OffscreenRenderSessionResult(OffscreenRenderStatus.Failed, nil, e.Message)
      }
    }

    internal func CreateSoftware(closed CancellationToken) OffscreenRenderSessionResult ->
      OffscreenRenderSessionResult(OffscreenRenderStatus.Success, OffscreenRenderSession(nil, closed))

    internal async func UnwrapCapture(task Task[OffscreenRenderResult]) Task[WindowCapture?] {
      let result = await task.ConfigureAwait(false)
      if let error = result.Error && result.Status == OffscreenRenderStatus.Failed {
        ExceptionDispatchInfo.Capture(error).Throw()
      }
      return result.Capture
    }
  }

  internal init(renderer IOffscreenBackend?, closed CancellationToken) {
    this.renderer = renderer
    this.closed = closed
    threadId = Environment.CurrentManagedThreadId
    syncCtx = SynchronizationContext.Current
  }

  /// Gets the active graphics device for this session, or an empty value after disposal or device loss.
  public prop RenderingDevice RenderingDeviceInfo {
    get -> if disposed { default(RenderingDeviceInfo) }
      else if let active = renderer { active.RenderingDevice }
      else { RenderingDeviceInfo{ Kind: RenderingDeviceKind.Cpu, Name: "Goo software rasterizer" } }
  }

  /// Renders a fresh page at the logical-to-pixel render scale, including fractional scales.
  /// @returns The image, or nil when the render is cancelled or unavailable. An error that no OnError takes fails the task.
  public func RenderAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[WindowCapture?] ->
    UnwrapCapture(RenderResultAsync(root, options, cancellation, reusable))

  private func pollQueue(active IOffscreenBackend) {
    if let vk = active as VulkanOffscreenRenderer? {
      VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(vk)
    }
    active.PollQueueCompletion()
  }

  private func startRender(active IOffscreenBackend, root Cell, opt OffscreenRenderOptions,
    ct CancellationToken, reuse WindowCapture?) Task[OffscreenRenderResult] ->
    active.RenderOffscreenAsync(root, opt, ct, closed, reuse, RenderWindow)

  private func errTask(s OffscreenRenderStatus) Task[OffscreenRenderResult] -> Task.FromResult(offErr(s))

  internal func RenderResultAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[OffscreenRenderResult] {
    requireThread()
    ArgumentNullException.ThrowIfNull(root)
    requireUnattached(root)
    validateOffscreenOptions(options)
    guard let active = renderer else {
      if swBusy { return errTask(OffscreenRenderStatus.Busy) }
      swBusy = true
      try {
        let r = renderSoftwareOffscreen(root, options, cancellation, closed, reusable,
          out var skipped, RenderWindow, swCtx ??= SoftwareOffscreenContext())
        SkippedDraws = skipped
        return Task.FromResult(r)
      } finally { swBusy = false }
    }
    if SourceWindow != nil {
      let r = startRender(active, root, options, cancellation, reusable)
      if !r.IsCompleted { SourceWindow?.RequestOffscreenService() }
      return r
    }
    if cancellation.IsCancellationRequested || closed.IsCancellationRequested {
      return errTask(OffscreenRenderStatus.Cancelled)
    }
    lock gate {
      if closing { return errTask(OffscreenRenderStatus.Cancelled) }
      if !active.HasActiveWork && (queue?.Count ?? 0) == 0 {
        let r = startRender(active, root, options, cancellation, reusable)
        if !r.IsCompleted { ensurePumpLocked() }
        return r
      }
      let tcs = TaskCompletionSource[OffscreenRenderResult](TaskCreationOptions.RunContinuationsAsynchronously)
      (queue ??= Queue[HeadlessOffscreenRequest]()).Enqueue(
        HeadlessOffscreenRequest(root, options, cancellation, reusable, tcs))
      ensurePumpLocked()
      return tcs.Task
    }
  }

  /// Services pending Vulkan work without presenting a native window. Has no work to do for software sessions.
  public func Service() {
    requireThread()
    guard let active = renderer else { return }
    if SourceWindow != nil {
      pollQueue(active)
      return
    }
    lock gate {
      pollQueue(active)
      startNextLocked(active)
      if active.HasActiveWork { ensurePumpLocked() }
    }
  }

  private func ensurePumpLocked() {
    if pumpActive || closing || renderer == nil { return }
    pumpActive = true
    let _ = Task.Run(() -> { pumpLoop() })
  }

  private func isPumpActive() bool { lock gate { return pumpActive } }

  private func pumpLoop() {
    guard let active = renderer else { return }
    try {
      while true {
        lock gate {
          if !closing { pollQueue(active) }
          if closing || !active.HasActiveWork {
            pumpActive = false
            if !closing && (queue?.Count ?? 0) > 0 {
              syncCtx?.Post(_ -> { if !disposed && !closing { try { Service() } catch (_ Exception) { } } }, nil)
            }
            return
          }
        }
        active.WaitForActivity(2)
      }
    } catch (e Exception) {
      lock gate {
        pumpActive = false
        if let q = queue { while q.Count > 0 { q.Dequeue().Completion.TrySetException(e) } }
      }
    }
  }

  private func forwardTask(t TaskCompletionSource[OffscreenRenderResult], task Task[OffscreenRenderResult]) {
    if task.IsFaulted { t.TrySetException(task.Exception!!.InnerExceptions) }
    else if task.IsCanceled { t.TrySetResult(offErr(OffscreenRenderStatus.Cancelled)) }
    else { t.TrySetResult(task.GetAwaiter().GetResult()) }
  }

  private func startNextLocked(active IOffscreenBackend) {
    guard let q = queue else { return }
    while !active.HasActiveWork && q.Count > 0 {
      let next = q.Dequeue()
      if closing || next.Cancellation.IsCancellationRequested || closed.IsCancellationRequested {
        next.Completion.TrySetResult(offErr(OffscreenRenderStatus.Cancelled))
        continue
      }
      try {
        let task = startRender(active, next.Root, next.Options, next.Cancellation, next.Reusable)
        if task.IsCompleted { forwardTask(next.Completion, task) }
        else {
          let t = next.Completion
          task.GetAwaiter().OnCompleted(() -> { forwardTask(t, task) })
          break
        }
      } catch (e Exception) { next.Completion.TrySetException(e) }
    }
  }

  internal prop WorkPending bool { get -> renderer?.QueueWorkPending == true }
  internal func PrepareClose() bool -> renderer?.PrepareClose() != false

  /// Cancels pending pages, waits for safe GPU cleanup and releases this session's runtime lease.
  public func Dispose() {
    if disposed { return }
    requireThread()
    swCtx?.Dispose()
    swCtx = nil
    if let active = renderer {
      if SourceWindow == nil {
        lock gate {
          closing = true
          let c = offErr(OffscreenRenderStatus.Cancelled)
          while (queue?.Count ?? 0) > 0 { queue!!.Dequeue().Completion.TrySetResult(c) }
          let _ = active.PrepareClose()
        }
        while isPumpActive() { Thread.Yield() }
      }
      lock gate {
        active.WaitForClose()
        active.Dispose()
        disposed = true
      }
    } else { disposed = true }
    SourceWindow?.UnregisterOffscreenSession(this)
  }

  private func requireThread() {
    ObjectDisposedException.ThrowIf(disposed, "OffscreenRenderSession")
    if Environment.CurrentManagedThreadId != threadId {
      throw InvalidOperationException("Use the offscreen render session on its creating thread")
    }
  }
}

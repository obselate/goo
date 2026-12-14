package Goo

import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks

private sealed class HeadlessOffscreenRequest {
  internal let Root Cell
  internal let Options OffscreenRenderOptions
  internal let Cancellation CancellationToken
  internal let Reusable WindowCapture?
  internal let Completion TaskCompletionSource[OffscreenRenderResult]

  internal init(root Cell, options OffscreenRenderOptions, cancellation CancellationToken,
    reusable WindowCapture?, completion TaskCompletionSource[OffscreenRenderResult]) {
      Root = root
      Options = options
      Cancellation = cancellation
      Reusable = reusable
      Completion = completion
    }
}

/// Holds a shared renderer alive without owning a native presentation surface.
/// Create, render and dispose it on the creating thread.
/// Both window-created sessions and standalone headless sessions complete RenderAsync automatically.
/// Software sessions complete synchronously.
public class OffscreenRenderSession : IDisposable {
  private let renderer VulkanOffscreenRenderer?
  private let closed CancellationToken
  private let threadId int32
  private let ownerSyncContext SynchronizationContext?
  private let sessionGate object = Object()
  private var headlessQueue Queue[HeadlessOffscreenRequest]?
  private var headlessPumpActive bool
  private var softwareContext SoftwareOffscreenContext?
  private var renderingSoftware bool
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
    public func Open(window Window) OffscreenRenderSession? {
      if window == nil { throw ArgumentNullException("window") }
      return window.CreateOffscreenSession()
    }

    /// Renders a fresh, unattached cell using an open window's renderer without resizing or presenting that window.
    /// @param window An open Goo window on its UI thread.
    /// @param root The independent page content.
    /// @param options The logical viewport, pixel size, background and memory limit.
    /// @param cancellation Cancels the operation after in-flight GPU work is safe to release.
    /// @param reusable Previous pixels to reuse when the output size matches.
    /// @returns Owned pixels on success, or nil on cancellation, budget limit, device loss, or render failure.
    public func RenderAsync(window Window, root Cell, options OffscreenRenderOptions,
      cancellation CancellationToken = default(CancellationToken), reusable WindowCapture? = nil) Task[WindowCapture?] {
      if window == nil { throw ArgumentNullException("window") }
      return window.RenderOffscreenAsync(root, options, cancellation, reusable)
    }

    internal func CreateResult() OffscreenRenderSessionResult {
      try {
        let preference = RendererSelection.Resolve()
        if RendererSelection.Software { return CreateSoftware(CancellationToken.None) }
        try {
          return OffscreenRenderSessionResult{
            Status: OffscreenRenderStatus.Success,
            Session: OffscreenRenderSession(VulkanOffscreenRenderer(), CancellationToken.None),
            Error: "",
          }
        } catch (error Exception) when (preference == RendererPreference.Automatic
          && !VulkanDrivers.ExplicitlyConfigured && !VulkanSharedRuntime.HasPublishedRuntime
          && (error is GraphicsUnavailableException || error is InvalidOperationException
            || error is PlatformNotSupportedException || error is ExternalException
            || error is DllNotFoundException || error is EntryPointNotFoundException)) {
          RendererSelection.SelectSoftware(error.Message)
          return CreateSoftware(CancellationToken.None)
        }
      } catch (error Exception) {
        return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.Failed, Error: error.Message }
      }
    }

    internal func CreateSoftware(closed CancellationToken) OffscreenRenderSessionResult ->
      OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.Success, Session: OffscreenRenderSession(nil, closed), Error: "" }

    internal func UnwrapCapture(task Task[OffscreenRenderResult]) Task[WindowCapture?] {
      if task.IsCompletedSuccessfully {
        return Task.FromResult[WindowCapture?](task.Result.Capture)
      }
      return UnwrapCaptureAsync(task)
    }

    private async func UnwrapCaptureAsync(task Task[OffscreenRenderResult]) Task[WindowCapture?] {
      let result = await task.ConfigureAwait(false)
      return result.Capture
    }
  }

  internal init(renderer VulkanOffscreenRenderer?, closed CancellationToken) {
    this.renderer = renderer
    this.closed = closed
    threadId = Environment.CurrentManagedThreadId
    ownerSyncContext = SynchronizationContext.Current
  }

  /// Gets the active graphics device for this session, or an empty value after disposal or device loss.
  public prop RenderingDevice RenderingDeviceInfo {
    get -> if disposed { default(RenderingDeviceInfo) }
      else if let active = renderer { active.RenderingDevice }
      else { RenderingDeviceInfo{Kind: RenderingDeviceKind.Cpu, Name: "Goo software rasterizer"} }
  }

  /// Renders a fresh page at the logical-to-pixel render scale, including fractional scales.
  /// The session remains usable without its source window's presentation surface.
  /// @param root Independent, unattached page content.
  /// @param options Logical viewport, output pixels, background and allocation limit.
  /// @param cancellation Cancels after in-flight GPU work is safe to release.
  /// @param reusable Previous pixels to reuse when the output size matches.
  /// @returns Owned pixels on success, or nil on cancellation, budget limit, device loss, or render failure.
  /// @exception InvalidOperationException when root is attached to a window.
  public func RenderAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[WindowCapture?] ->
    UnwrapCapture(RenderResultAsync(root, options, cancellation, reusable))

  internal func RenderResultAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[OffscreenRenderResult] {
      requireThread()
      if root == nil { throw ArgumentNullException("root") }
      if root.contextWindow != nil {
        throw InvalidOperationException("The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
      }
      validateOffscreenOptions(options)
      guard let active = renderer else {
        if renderingSoftware {
          return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Busy, Error: "" })
        }
        renderingSoftware = true
        try {
          let context = softwareContext ??= SoftwareOffscreenContext()
          let result = renderSoftwareOffscreen(root, options, cancellation, closed, reusable, out var skipped, RenderWindow, context)
          SkippedDraws = skipped
          return Task.FromResult(result)
        } finally { renderingSoftware = false }
      }
      if SourceWindow != nil {
        let result = active.RenderOffscreenAsync(root, options, cancellation, closed, reusable, RenderWindow)
        if !result.IsCompleted { SourceWindow?.RequestOffscreenService() }
        return result
      }
      if cancellation.IsCancellationRequested || closed.IsCancellationRequested {
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
      }
      lock sessionGate {
        if closing {
          return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
        }
        let hasQueued = headlessQueue != nil && headlessQueue!!.Count > 0
        if !active.HasActiveWork && !hasQueued {
          let result = active.RenderOffscreenAsync(root, options, cancellation, closed, reusable, RenderWindow)
          if !result.IsCompleted { EnsureHeadlessPumpLocked() }
          return result
        }
        let completion = TaskCompletionSource[OffscreenRenderResult](TaskCreationOptions.RunContinuationsAsynchronously)
        let queue = headlessQueue ?? Queue[HeadlessOffscreenRequest]()
        headlessQueue = queue
        queue.Enqueue(HeadlessOffscreenRequest(root, options, cancellation, reusable, completion))
        EnsureHeadlessPumpLocked()
        return completion.Task
      }
    }

  /// Services pending Vulkan work without presenting a native window. Has no work to do for software sessions.
  public func Service() {
    requireThread()
    guard let active = renderer else { return }
    if SourceWindow != nil {
      VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(active)
      active.PollQueueCompletion()
      return
    }
    lock sessionGate { ServiceHeadlessLocked(active) }
  }

  private func EnsureHeadlessPumpLocked() {
    if headlessPumpActive || closing || renderer == nil { return }
    headlessPumpActive = true
    let _ = Task.Run(() -> { PumpHeadlessLoop() })
  }

  private func PumpHeadlessLoop() {
    guard let active = renderer else { return }
    try {
      while true {
        var keepRunning = false
        var notifyOwner = false
        lock sessionGate {
          if !closing {
            VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(active)
            active.PollQueueCompletion()
            keepRunning = active.HasActiveWork
            notifyOwner = !keepRunning && headlessQueue != nil && headlessQueue!!.Count > 0
          }
          if !keepRunning {
            headlessPumpActive = false
            if notifyOwner {
              ownerSyncContext?.Post(_ -> {
                if !disposed && !closing {
                  try { Service() } catch (_ Exception) { }
                }
              }, nil)
            }
            return
          }
        }
        active.WaitForActivity(2)
      }
    } catch (error Exception) {
      lock sessionGate {
        headlessPumpActive = false
        if let queue = headlessQueue {
          while queue.Count > 0 {
            queue.Dequeue().Completion.TrySetException(error)
          }
        }
      }
    }
  }

  private func ServiceHeadlessLocked(active VulkanOffscreenRenderer) {
    VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(active)
    active.PollQueueCompletion()
    StartNextQueuedHeadlessLocked(active)
    if active.HasActiveWork { EnsureHeadlessPumpLocked() }
  }

  private func StartNextQueuedHeadlessLocked(active VulkanOffscreenRenderer) {
    guard let queue = headlessQueue else { return }
    while !active.HasActiveWork && queue.Count > 0 {
      let next = queue.Dequeue()
      if closing || next.Cancellation.IsCancellationRequested || closed.IsCancellationRequested {
        next.Completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
        continue
      }
      try {
        let task = active.RenderOffscreenAsync(
          next.Root, next.Options, next.Cancellation, closed, next.Reusable, RenderWindow)
        if task.IsCompleted {
          next.Completion.TrySetResult(task.GetAwaiter().GetResult())
        } else {
          let target = next.Completion
          task.GetAwaiter().OnCompleted(() -> {
            if task.IsFaulted { target.TrySetException(task.Exception!!.InnerExceptions) }
            else if task.IsCanceled { target.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" }) }
            else { target.TrySetResult(task.GetAwaiter().GetResult()) }
          })
          break
        }
      } catch (error Exception) {
        next.Completion.TrySetException(error)
      }
    }
  }

  internal prop WorkPending bool { get -> renderer?.QueueWorkPending == true }

  internal func PrepareClose() bool -> renderer?.PrepareClose() != false

  /// Cancels pending pages, waits for safe GPU cleanup and releases this session's runtime lease.
  public func Dispose() {
    if disposed { return }
    requireThread()
    if let context = softwareContext {
      softwareContext = nil
      context.Dispose()
    }
    guard let active = renderer else {
      SourceWindow?.UnregisterOffscreenSession(this)
      disposed = true
      return
    }
    if SourceWindow == nil {
      lock sessionGate {
        closing = true
        if let queue = headlessQueue {
          while queue.Count > 0 {
            queue.Dequeue().Completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
          }
        }
        let _ = active.PrepareClose()
      }
      while true {
        var activePump = false
        lock sessionGate { activePump = headlessPumpActive }
        if !activePump { break }
        Thread.Yield()
      }
      lock sessionGate {
        active.WaitForClose()
        active.Dispose()
        disposed = true
      }
      return
    }
    active.WaitForClose()
    active.Dispose()
    SourceWindow?.UnregisterOffscreenSession(this)
    disposed = true
  }

  private func requireThread() {
    if disposed { throw ObjectDisposedException("OffscreenRenderSession") }
    if Environment.CurrentManagedThreadId != threadId {
      throw InvalidOperationException("Use the offscreen render session on its creating thread")
    }
  }
}

/// Contains Status, a Session on Success and Error detail on failure.
internal data struct OffscreenRenderSessionResult(Status OffscreenRenderStatus,
  Session OffscreenRenderSession?, Error string = "") {
  /// Gets whether the session was created successfully.
  internal prop IsSuccess bool { get -> Status == OffscreenRenderStatus.Success }
}

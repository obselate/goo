package Goo

import System
import System.Collections.Generic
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
public class OffscreenRenderSession : IDisposable {
  private let renderer VulkanOffscreenRenderer
  private let closed CancellationToken
  private let threadId int32
  private let sessionGate object = Object()
  private var headlessQueue Queue[HeadlessOffscreenRequest]?
  private var headlessPumpActive bool
  private var closing bool
  private var disposed bool
  internal var SourceWindow Window?
  internal var RenderWindow Window?

  shared {
    /// Creates a renderer without a native window or presentation surface.
    /// @returns A session on Success, or an explicit renderer status and error.
    public func Create() OffscreenRenderSessionResult {
      try {
        return OffscreenRenderSessionResult{
          Status: OffscreenRenderStatus.Success,
          Session: OffscreenRenderSession(VulkanOffscreenRenderer(), CancellationToken.None),
          Error: "",
        }
      } catch (error Exception) {
        return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.Failed, Error: error.Message }
      }
    }
  }

  internal init(renderer VulkanOffscreenRenderer, closed CancellationToken) {
    this.renderer = renderer
    this.closed = closed
    threadId = Environment.CurrentManagedThreadId
  }

  /// Gets the active graphics device for this session, or an empty value after disposal or device loss.
  public prop RenderingDevice RenderingDeviceInfo {
    get -> if disposed { default(RenderingDeviceInfo) } else { renderer.RenderingDevice }
  }

  /// Renders a fresh page at the logical-to-pixel render scale, including fractional scales.
  /// The session remains usable without its source window's presentation surface. Failed results retain the error detail.
  /// @param root Independent, unattached page content.
  /// @param options Logical viewport, output pixels, background and allocation limit.
  /// @param cancellation Cancels after in-flight GPU work is safe to release.
  /// @param reusable Previous pixels to reuse when the output size matches.
  /// @returns Owned pixels or an explicit render status.
  /// @exception InvalidOperationException when root is attached to a window.
  public func RenderAsync(root Cell, options OffscreenRenderOptions,
    cancellation CancellationToken = default(CancellationToken),
    reusable WindowCapture? = nil) Task[OffscreenRenderResult] {
      requireThread()
      if root == nil { throw ArgumentNullException("root") }
      if root.contextWindow != nil {
        throw InvalidOperationException("The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
      }
      validateOffscreenOptions(options)
      if SourceWindow != nil {
        let result = renderer.RenderOffscreenAsync(root, options, cancellation, closed, reusable, RenderWindow)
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
        if !renderer.HasActiveWork && !hasQueued {
          let result = renderer.RenderOffscreenAsync(root, options, cancellation, closed, reusable, RenderWindow)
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

  /// Consumes completed GPU work and starts a queued page without presenting a native window.
  public func Service() {
    requireThread()
    if SourceWindow != nil {
      VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(renderer)
      renderer.PollQueueCompletion()
      return
    }
    lock sessionGate { ServiceHeadlessLocked() }
  }

  private func EnsureHeadlessPumpLocked() {
    if headlessPumpActive || closing { return }
    headlessPumpActive = true
    let _ = Task.Run(() -> { PumpHeadlessLoop() })
  }

  private func PumpHeadlessLoop() {
    try {
      while true {
        var keepRunning = false
        lock sessionGate {
          if !closing {
            ServiceHeadlessLocked()
            keepRunning = renderer.HasActiveWork || (headlessQueue != nil && headlessQueue!!.Count > 0)
          }
          if !keepRunning {
            headlessPumpActive = false
            return
          }
        }
        renderer.WaitForActivity(2)
      }
    } catch (_ Exception) {
      lock sessionGate { headlessPumpActive = false }
    }
  }

  private func ServiceHeadlessLocked() {
    VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(renderer)
    renderer.PollQueueCompletion()
    StartNextQueuedHeadlessLocked()
  }

  private func StartNextQueuedHeadlessLocked() {
    guard let queue = headlessQueue else { return }
    while !renderer.HasActiveWork && queue.Count > 0 {
      let next = queue.Dequeue()
      if closing || next.Cancellation.IsCancellationRequested || closed.IsCancellationRequested {
        next.Completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
        continue
      }
      try {
        let task = renderer.RenderOffscreenAsync(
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

  internal prop WorkPending bool { get -> renderer.QueueWorkPending }

  internal func PrepareClose() bool -> renderer.PrepareClose()

  /// Cancels pending pages, waits for safe GPU cleanup and releases this session's runtime lease.
  public func Dispose() {
    if disposed { return }
    requireThread()
    if SourceWindow == nil {
      lock sessionGate {
        closing = true
        if let queue = headlessQueue {
          while queue.Count > 0 {
            queue.Dequeue().Completion.TrySetResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
          }
        }
        let _ = renderer.PrepareClose()
      }
      while true {
        var active = false
        lock sessionGate { active = headlessPumpActive }
        if !active { break }
        Thread.Yield()
      }
      lock sessionGate {
        renderer.WaitForClose()
        renderer.Dispose()
        disposed = true
      }
      return
    }
    renderer.WaitForClose()
    renderer.Dispose()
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
public data struct OffscreenRenderSessionResult(Status OffscreenRenderStatus,
  Session OffscreenRenderSession?, Error string) { }

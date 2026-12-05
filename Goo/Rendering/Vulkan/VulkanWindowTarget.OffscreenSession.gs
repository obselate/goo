package Goo

import System
import System.Threading
import System.Threading.Tasks

internal unsafe partial class VulkanWindowTarget {
  internal func CreateOffscreenSession(closed CancellationToken) OffscreenRenderSessionResult {
    guard let active = runtime else {
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady, Error: "" }
    }
    if active.Runtime.DeviceLost || active.Runtime.Terminal {
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.DeviceLost, Error: "" }
    }
    var shared VulkanSharedLease?
    try {
      shared = VulkanSharedRuntime.TryAcquire()
      guard let lease = shared else {
        return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady, Error: "" }
      }
      let renderer = VulkanOffscreenRenderer(lease, () -> host.Wake(), true, true)
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.Success,
        Session: OffscreenRenderSession(renderer, closed), Error: "" }
    } catch (error Exception) {
      shared?.Release()
      return OffscreenRenderSessionResult{
        Status: active.Runtime.DeviceLost ? OffscreenRenderStatus.DeviceLost : OffscreenRenderStatus.Failed,
        Error: error.Message }
    }
  }

  internal func RenderOffscreenAsync(
    root Cell,
    options OffscreenRenderOptions,
    cancellation CancellationToken,
    ownerClosed CancellationToken,
    reusable WindowCapture?,
    renderWindow Window? = nil) Task[OffscreenRenderResult] {
      VulkanDeviceRecoveryCoordinator.ServiceQueueCompletions(this)
      guard let active = runtime else {
        if root.contextWindow != nil {
          throw InvalidOperationException("The Cell is attached to a window. Offscreen rendering requires an unattached Cell.")
        }
        if cancellation.IsCancellationRequested || ownerClosed.IsCancellationRequested {
          return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled, Error: "" })
        }
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady, Error: "" })
      }
      var renderer = offscreenRenderer
      if renderer == nil || renderer.RuntimeLease == nil {
        renderer?.Dispose()
        guard let lease = VulkanSharedRuntime.TryAcquire() else {
          return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady, Error: "" })
        }
        renderer = VulkanOffscreenRenderer(lease, () -> host.Wake(), true, false)
        offscreenRenderer = renderer
      }
      let windowBusy = readbackRequest?.IsPending == true
        || readbackRequest?.State == VulkanReadbackState.Complete
        || readbackPrerequisiteFrame != nil
      let canStartNow = !frameBegun && queueStage == QueueStageIdle
        && !active.Runtime.QueueWorker.HasOutstandingWork
      return renderer.RenderOffscreenAsync(
        root,
        options,
        cancellation,
        ownerClosed,
        reusable,
        renderWindow,
        canStartNow,
        windowBusy,
        () -> { CancelDeferredInitialFrame() })
    }
}

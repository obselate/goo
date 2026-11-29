package Goo

import System
import System.Threading
import System.Threading.Tasks

internal unsafe partial class VulkanWindowTarget {
  internal func CreateOffscreenSession(closed CancellationToken) OffscreenRenderSessionResult {
    guard let active = runtime else {
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady }
    }
    if active.Runtime.DeviceLost || active.Runtime.Terminal {
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.DeviceLost }
    }
    var shared VulkanSharedLease?
    try {
      shared = VulkanSharedRuntime.TryAcquire()
      guard let lease = shared else {
        return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.NotReady }
      }
      let renderer = VulkanOffscreenRenderer(lease, () -> host.Wake(), true, true)
      return OffscreenRenderSessionResult{ Status: OffscreenRenderStatus.Success,
        Session: OffscreenRenderSession(renderer, closed) }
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
          return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.Cancelled })
        }
        return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady })
      }
      var renderer = offscreenRenderer
      if renderer == nil || renderer.RuntimeLease == nil {
        renderer?.Dispose()
        guard let lease = VulkanSharedRuntime.TryAcquire() else {
          return Task.FromResult(OffscreenRenderResult{ Status: OffscreenRenderStatus.NotReady })
        }
        renderer = VulkanOffscreenRenderer(lease, () -> host.Wake(), false, false)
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

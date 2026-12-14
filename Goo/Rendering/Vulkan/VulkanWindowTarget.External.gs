package Goo

import Goo.Embedding
import System
import System.Collections.Generic

internal unsafe partial class VulkanWindowTarget {
  private var gpuSurfaceSessions List[GpuSurfaceSession]?
  private var externalCloseError Exception?

  internal func OpenGpuSurfaceSession(window Window) GpuSurfaceSessionResult {
    if disposed { return GpuSurfaceSessionResult(GpuSurfaceStatus.Closed) }
    guard let active = runtime else { return GpuSurfaceSessionResult(GpuSurfaceStatus.Busy) }
    if active.Runtime.DeviceLost { return GpuSurfaceSessionResult(GpuSurfaceStatus.DeviceLost) }
    if active.Runtime.Dispatch.ExternalMemoryKinds == 0u && !active.Runtime.Dispatch.MetalObjects {
      return GpuSurfaceSessionResult(GpuSurfaceStatus.Unsupported, detail: "GPU surface external memory extension is unavailable")
    }
    if let sessions = gpuSurfaceSessions {
      var index = sessions.Count - 1
      while index >= 0 {
        if sessions[index].NativeDisposed { sessions.RemoveAt(index) }
        index--
      }
    }
    guard let lease = VulkanSharedRuntime.TryAcquire() else {
      return GpuSurfaceSessionResult(GpuSurfaceStatus.Closed)
    }
    try {
      let session = GpuSurfaceSession(window, lease)
      gpuSurfaceSessions ??= List[GpuSurfaceSession]()
      gpuSurfaceSessions?.Add(session)
      return GpuSurfaceSessionResult(GpuSurfaceStatus.Success, session)
    } catch (error InvalidOperationException) {
      lease.Release()
      return GpuSurfaceSessionResult(GpuSurfaceStatus.Failed, detail: error.Message)
    }
  }

  private func CloseExternalSessions(status GpuSurfaceStatus) {
    guard let sessions = gpuSurfaceSessions else { return }
    for session in sessions {
      let error = session.Close(status)
      externalCloseError ??= error
    }
    gpuSurfaceSessions = nil
  }

  public func ServiceExternalImageCompletion() {
    ServiceRecoveryQueueCompletion()
    if let request = readbackRequest { request.PollCompletion() }
  }
}

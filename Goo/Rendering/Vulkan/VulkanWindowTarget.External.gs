package Goo

import System
import System.Collections.Generic

internal unsafe partial class VulkanWindowTarget {
    private var externalSessions List[ExternalImageSession]?
    private var externalCloseError Exception?

    internal func OpenExternalSession(window Window) ExternalImageSessionResult {
        if disposed { return ExternalImageSessionResult(ExternalImageStatus.Closed) }
        guard let active = runtime else { return ExternalImageSessionResult(ExternalImageStatus.Busy) }
        if active.Runtime.DeviceLost { return ExternalImageSessionResult(ExternalImageStatus.DeviceLost) }
        if active.Runtime.Dispatch.ExternalMemoryKinds == 0u && !active.Runtime.Dispatch.MetalObjects {
            return ExternalImageSessionResult(ExternalImageStatus.Unsupported, detail: "External image extension is unavailable")
        }
        if let sessions = externalSessions {
            var index = sessions.Count - 1
            while index >= 0 {
                if sessions[index].NativeDisposed { sessions.RemoveAt(index) }
                index--
            }
        }
        guard let lease = VulkanSharedRuntime.TryAcquire() else {
            return ExternalImageSessionResult(ExternalImageStatus.Closed)
        }
        try {
            let session = ExternalImageSession(window, lease)
            externalSessions ??= List[ExternalImageSession]()
            externalSessions?.Add(session)
            return ExternalImageSessionResult(ExternalImageStatus.Success, session)
        } catch (error InvalidOperationException) {
            lease.Release()
            return ExternalImageSessionResult(ExternalImageStatus.Failed, detail: error.Message)
        }
    }

    private func CloseExternalSessions(status ExternalImageStatus) {
        guard let sessions = externalSessions else { return }
        for session in sessions {
            let error = session.Close(status)
            externalCloseError ??= error
        }
        externalSessions = nil
    }

    public func ServiceExternalImageCompletion() {
        ServiceRecoveryQueueCompletion()
        if let request = readbackRequest { request.PollCompletion() }
    }
}

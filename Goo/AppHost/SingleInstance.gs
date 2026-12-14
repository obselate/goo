package Goo

import System

/// Reports primary ownership or the outcome of forwarding to the existing instance.
internal enum SingleInstanceStatus {
    Primary;
    Forwarded;
    TimedOut;
    Unsupported;
    Rejected;
    Failed;
}

/// Owns the primary lifetime or reports why a request was not forwarded.
internal data struct SingleInstanceResult : IDisposable {
    private let status SingleInstanceStatus
    private let lease IDisposable?
    private let error string?

    internal prop Status SingleInstanceStatus { get -> status }
    internal prop IsSuccess bool { get -> status == SingleInstanceStatus.Primary || status == SingleInstanceStatus.Forwarded }
    internal prop Lease IDisposable? { get -> lease }
    internal prop Error string { get -> error ?? "" }

    internal init(status SingleInstanceStatus, lease IDisposable? = nil, error string = "") {
        this.status = status
        this.lease = lease
        this.error = if error.Length > 512 { error.Substring(0, 512) } else { error }
    }

    public func Dispose() {
        lease?.Dispose()
    }
}

/// Owns the primary single-instance lock and activation pipe until disposed.
public sealed class SingleInstanceGuard : IDisposable {
    internal let Lease IDisposable

    internal init(lease IDisposable) {
        Lease = lease
    }

    /// Releases primary single-instance ownership.
    public func Dispose() {
        Lease.Dispose()
    }
}

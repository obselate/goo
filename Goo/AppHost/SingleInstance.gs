package Goo

import System

/// Reports primary ownership or the outcome of forwarding to the existing instance.
public enum SingleInstanceStatus {
    Primary;
    Forwarded;
    TimedOut;
    Unsupported;
    Rejected;
    Failed;
}

/// Owns the primary lifetime or reports why a request was not forwarded.
public data struct SingleInstanceResult : IDisposable {
    private let status SingleInstanceStatus
    private let lease IDisposable?
    private let error string?

    /// Gets the election or forwarding outcome.
    public prop Status SingleInstanceStatus { get -> status }
    /// Gets whether this process acquired primary ownership or forwarded successfully.
    public prop IsSuccess bool { get -> status == SingleInstanceStatus.Primary || status == SingleInstanceStatus.Forwarded }
    /// Gets the primary's disposable lease, or nil for every other status.
    public prop Lease IDisposable? { get -> lease }
    /// Gets bounded failure detail without argument or document contents.
    public prop Error string { get -> error ?? "" }

    internal init(status SingleInstanceStatus, lease IDisposable? = nil, error string = "") {
        this.status = status
        this.lease = lease
        this.error = if error.Length > 512 { error.Substring(0, 512) } else { error }
    }

    /// Disposes the owned primary lease, if present.
    public func Dispose() {
        lease?.Dispose()
    }
}

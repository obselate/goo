package Goo

import System
import System.Collections.Generic

/// Identifies whether samples are direct contacts or a scale-only trackpad gesture.
public enum GestureSource {
    /// Provides real contact samples through PointerAt.
    Touch;
    /// Provides cumulative scale and a pointer anchor without contact samples.
    Trackpad
}

/// Identifies the input transition evaluated by a gesture session.
internal enum GestureInputKind {
    /// A contact was pressed, or a trackpad pinch began.
    Down;
    /// A contact moved, or a trackpad pinch scale changed.
    Move;
    /// A contact was released, or a trackpad pinch ended.
    Up;
    /// The session's monotonic deadline was reached.
    Deadline
}

/// Selects the next arbitration operation without invoking application callbacks.
internal enum GestureDecision {
    /// Keeps the session eligible without changing ownership.
    Pending;
    /// Claims the interaction or updates its current winner.
    Accept;
    /// Claims and completes a discrete gesture.
    Recognize;
    /// Completes an accepted gesture.
    Complete;
    /// Withdraws this session.
    Reject
}

/// Identifies a gesture callback's lifecycle transition.
public enum GesturePhase {
    /// The session acquired the interaction.
    Started;
    /// The accepted session changed.
    Changed;
    /// The gesture completed normally.
    Completed;
    /// The session was canceled or rejected.
    Canceled
}

/// Explains why a gesture session did not complete normally.
public enum GestureCancelReason {
    /// The transition is not a cancellation.
    None;
    /// Another interaction acquired the contacts.
    LostArbitration;
    /// The platform canceled a contact.
    PointerCanceled;
    /// The window lost input focus.
    FocusLost;
    /// The owner was removed, hidden, disabled or blocked.
    OwnerUnavailable;
    /// The owner's recognizer declarations changed.
    Replaced;
    /// The consumer explicitly canceled the gesture.
    Explicit;
    /// A gesture callback failed.
    CallbackFailed
}

/// Describes one contact with stable PointerId, Device, owner-local Position,
/// logical WindowPosition and IsDown state. Up retains its contact through evaluation.
internal data struct GesturePointer(PointerId int64, Device PointerDevice,
    Position Point, WindowPosition Point, IsDown bool) { }

/// Provides callback-lifetime access to an owner's settled contact samples.
/// Do not retain this object beyond GestureSession.Evaluate.
internal class GestureInput {
    internal var KindValue GestureInputKind
    internal var TimeValue float64
    internal var ChangedId int64
    internal var SourceValue GestureSource
    internal var AnchorValue Point
    internal var WindowAnchorValue Point
    internal var ScaleValue float64 = 1.0
    internal let Pointers List[GesturePointer] = List[GesturePointer]()

    internal init() { }

    internal prop Kind GestureInputKind { get -> KindValue }

    internal prop Source GestureSource { get -> SourceValue }

    internal prop Anchor Point { get -> AnchorValue }

    internal prop WindowAnchor Point { get -> WindowAnchorValue }

    internal prop Scale float64 { get -> ScaleValue }

    internal prop TimeSeconds float64 { get -> TimeValue }

    internal prop ChangedPointerId int64 { get -> ChangedId }

    internal prop PointerCount int32 { get -> Pointers.Count }

    internal func PointerAt(index int32) GesturePointer -> Pointers[index]
}

/// Declares a reusable recognizer whose mutable state belongs to created sessions.
public open class GestureRecognizer {
    internal init() { }

    internal open func CreateSession() GestureSession;
}

/// Evaluates input before core resolves ownership, then receives settled lifecycle notifications.
internal open class GestureSession {
    internal init() { }

    internal open func Evaluate(input GestureInput) GestureDecision;

    internal open func NextDeadlineSeconds() float64;

    internal open func Notify(phase GesturePhase, reason GestureCancelReason, owner Cell?);
}

internal class GestureBinding {
    internal let Values IReadOnlyList[GestureRecognizer]

    internal init(values IReadOnlyList[GestureRecognizer]) {
        let copied = [values.Count]GestureRecognizer
        for i in 0 ... values.Count {
            let value = values[i]
            if value == nil { throw ArgumentException("Gesture recognizers cannot contain nil", "values") }
            copied[i] = value
        }
        Values = Array.AsReadOnly[GestureRecognizer](copied)
    }

    internal func Matches(other GestureBinding?) bool {
        if other == nil || Values.Count != other.Values.Count { return false }
        for i in 0 ... Values.Count {
            if !Object.ReferenceEquals(Values[i], other.Values[i]) { return false }
        }
        return true
    }
}

internal class GestureMetadata {
    shared {
        internal func Remove(node Node) {
            guard let state = node.InputCallbacksState else { return }
            state.Gestures = nil
            InputCallbacks.PruneNodeCallbacks(node, state)
        }

        internal func Get(blob Blob) IReadOnlyList[GestureRecognizer]? -> blob.Rare?.Gestures?.Values

        internal func Get(node Node) GestureBinding? -> node.InputCallbacksState?.Gestures

        internal func Set(blob Blob, values IReadOnlyList[GestureRecognizer]?) {
            if let values = values && values.Count > 0 {
                blob.EnsureRare().Gestures = GestureBinding(values)
            } else if let rare = blob.Rare {
                rare.Gestures = nil
            }
        }

        internal func Sync(node Node, blob Blob) bool {
            let before = Get(node)
            let after = blob.Rare?.Gestures
            if before == nil && after == nil { return false }
            if before?.Matches(after) == true { return false }
            if let after = after {
                InputCallbacks.EnsureNodeCallbacks(node).Gestures = after
            } else if let state = node.InputCallbacksState {
                state.Gestures = nil
                InputCallbacks.PruneNodeCallbacks(node, state)
            }
            return true
        }
    }
}

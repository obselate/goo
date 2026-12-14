package Goo

import System
import System.Collections.Generic

/// Restricts pan recognition to both axes or one axis.
public enum PanAxis {
    /// Recognizes movement in either direction.
    Both;
    /// Rejects predominantly vertical movement before activation.
    Horizontal;
    /// Rejects predominantly horizontal movement before activation.
    Vertical
}

/// Reports Phase, owner-local Position, WindowPosition, cumulative Translation,
/// per-update Delta and cancellation Reason for a pan.
public struct PanGestureEvent : IEquatable[PanGestureEvent] {
    /// Gets or initializes the gesture lifecycle phase.
    public prop Phase GesturePhase { get; init; }
    /// Gets or initializes the owner-local pointer position.
    public prop Position Point { get; init; }
    /// Gets or initializes the logical window pointer position.
    public prop WindowPosition Point { get; init; }
    /// Gets or initializes the cumulative translation.
    public prop Translation Point { get; init; }
    /// Gets or initializes the per-update delta.
    public prop Delta Point { get; init; }
    /// Gets or initializes the cancellation reason.
    public prop Reason GestureCancelReason { get; init; }

    /// Initializes a pan gesture event.
    public init(phase GesturePhase, position Point, windowPosition Point,
        translation Point, delta Point, reason GestureCancelReason) {
        Phase = phase
        Position = position
        WindowPosition = windowPosition
        Translation = translation
        Delta = delta
        Reason = reason
    }

    /// Reports whether this event equals another.
    public func Equals(other PanGestureEvent) bool ->
        Phase == other.Phase && Position == other.Position && WindowPosition == other.WindowPosition
            && Translation == other.Translation && Delta == other.Delta && Reason == other.Reason

    /// Reports whether this event equals another object.
    public override func Equals(obj object?) bool -> if obj is PanGestureEvent other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(int32(Phase), Position, WindowPosition, Translation, Delta, int32(Reason))
}

/// Reports whether two pan gesture events are equal.
public func (left PanGestureEvent) operator == (right PanGestureEvent) bool -> left.Equals(right)

/// Reports whether two pan gesture events differ.
public func (left PanGestureEvent) operator != (right PanGestureEvent) bool -> !left.Equals(right)

/// Reports Phase, Source, owner-local Center, WindowCenter, cumulative Translation,
/// cumulative Scale, clockwise RotationRadians (or nil when unsupported), and cancellation Reason.
public struct TransformGestureEvent : IEquatable[TransformGestureEvent] {
    /// Gets or initializes the gesture lifecycle phase.
    public prop Phase GesturePhase { get; init; }
    /// Gets or initializes the gesture input source.
    public prop Source GestureSource { get; init; }
    /// Gets or initializes the owner-local centroid.
    public prop Center Point { get; init; }
    /// Gets or initializes the logical window centroid.
    public prop WindowCenter Point { get; init; }
    /// Gets or initializes the cumulative translation.
    public prop Translation Point { get; init; }
    /// Gets or initializes the cumulative scale factor.
    public prop Scale float64 { get; init; }
    /// Gets or initializes clockwise rotation in radians, or nil when unsupported.
    public prop RotationRadians float64? { get; init; }
    /// Gets or initializes the cancellation reason.
    public prop Reason GestureCancelReason { get; init; }

    /// Initializes a transform gesture event.
    public init(phase GesturePhase, source GestureSource, center Point, windowCenter Point,
        translation Point, scale float64, rotationRadians float64?, reason GestureCancelReason) {
        Phase = phase
        Source = source
        Center = center
        WindowCenter = windowCenter
        Translation = translation
        Scale = scale
        RotationRadians = rotationRadians
        Reason = reason
    }

    /// Reports whether this event equals another.
    public func Equals(other TransformGestureEvent) bool ->
        Phase == other.Phase && Source == other.Source && Center == other.Center && WindowCenter == other.WindowCenter
            && Translation == other.Translation && Scale.Equals(other.Scale)
            && EqualityComparer[float64?].Default.Equals(RotationRadians, other.RotationRadians) && Reason == other.Reason

    /// Reports whether this event equals another object.
    public override func Equals(obj object?) bool -> if obj is TransformGestureEvent other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 ->
        HashCode.Combine(int32(Phase), int32(Source), Center, WindowCenter, Translation, Scale, RotationRadians, int32(Reason))
}

/// Reports whether two transform gesture events are equal.
public func (left TransformGestureEvent) operator == (right TransformGestureEvent) bool -> left.Equals(right)

/// Reports whether two transform gesture events differ.
public func (left TransformGestureEvent) operator != (right TransformGestureEvent) bool -> !left.Equals(right)

/// Reports Phase, owner-local Position, WindowPosition and cancellation Reason for a held press.
public struct PressGestureEvent : IEquatable[PressGestureEvent] {
    /// Gets or initializes the gesture lifecycle phase.
    public prop Phase GesturePhase { get; init; }
    /// Gets or initializes the owner-local pointer position.
    public prop Position Point { get; init; }
    /// Gets or initializes the logical window pointer position.
    public prop WindowPosition Point { get; init; }
    /// Gets or initializes the cancellation reason.
    public prop Reason GestureCancelReason { get; init; }

    /// Initializes a press gesture event.
    public init(phase GesturePhase, position Point, windowPosition Point, reason GestureCancelReason) {
        Phase = phase
        Position = position
        WindowPosition = windowPosition
        Reason = reason
    }

    /// Reports whether this event equals another.
    public func Equals(other PressGestureEvent) bool ->
        Phase == other.Phase && Position == other.Position && WindowPosition == other.WindowPosition && Reason == other.Reason

    /// Reports whether this event equals another object.
    public override func Equals(obj object?) bool -> if obj is PressGestureEvent other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(int32(Phase), Position, WindowPosition, int32(Reason))
}

/// Reports whether two press gesture events are equal.
public func (left PressGestureEvent) operator == (right PressGestureEvent) bool -> left.Equals(right)

/// Reports whether two press gesture events differ.
public func (left PressGestureEvent) operator != (right PressGestureEvent) bool -> !left.Equals(right)

/// Reports a recognized double tap's owner-local Position and WindowPosition.
public struct TapGestureEvent : IEquatable[TapGestureEvent] {
    /// Gets or initializes the owner-local pointer position.
    public prop Position Point { get; init; }
    /// Gets or initializes the logical window pointer position.
    public prop WindowPosition Point { get; init; }

    /// Initializes a tap gesture event.
    public init(position Point, windowPosition Point) {
        Position = position
        WindowPosition = windowPosition
    }

    /// Reports whether this event equals another.
    public func Equals(other TapGestureEvent) bool -> Position == other.Position && WindowPosition == other.WindowPosition

    /// Reports whether this event equals another object.
    public override func Equals(obj object?) bool -> if obj is TapGestureEvent other { Equals(other) } else { false }

    /// Returns a hash code consistent with value equality.
    public override func GetHashCode() int32 -> HashCode.Combine(Position, WindowPosition)
}

/// Reports whether two tap gesture events are equal.
public func (left TapGestureEvent) operator == (right TapGestureEvent) bool -> left.Equals(right)

/// Reports whether two tap gesture events differ.
public func (left TapGestureEvent) operator != (right TapGestureEvent) bool -> !left.Equals(right)

/// Recognizes direct touch movement without adding scrolling or inertia policy.
public class PanGesture : GestureRecognizer {
    internal let Changed Action[PanGestureEvent]
    internal let Axis PanAxis

    /// Creates a pan recognizer with an eight-logical-window-unit activation distance.
    public init(changed Action[PanGestureEvent], axis PanAxis = PanAxis.Both) {
        if changed == nil { throw ArgumentNullException("changed") }
        if !Enum.IsDefined(axis) { throw ArgumentOutOfRangeException("axis") }
        Changed = changed
        Axis = axis
    }

    internal override func CreateSession() GestureSession -> PanSession(this)
}

/// Recognizes centroid pan, two-contact pinch and rotation as one exclusive interaction.
public class TransformGesture : GestureRecognizer {
    internal let Changed Action[TransformGestureEvent]

    /// Creates a recognizer which accepts one-contact pan or two separated contacts.
    public init(changed Action[TransformGestureEvent]) {
        if changed == nil { throw ArgumentNullException("changed") }
        Changed = changed
    }

    internal override func CreateSession() GestureSession -> TransformSession(this)
}

/// Recognizes a stationary direct-touch hold, then retains ownership until release or cancellation.
public class LongPressGesture : GestureRecognizer {
    internal let Changed Action[PressGestureEvent]
    internal let DurationSeconds float64

    /// Gets the hold duration required to recognize the long press.
    public prop Duration TimeSpan { get -> TimeSpan.FromSeconds(DurationSeconds) }

    /// Creates a hold recognizer with eight logical units of movement slop and a 500ms default duration.
    /// @param changed Callback invoked as the press transitions phases.
    public convenience init(changed Action[PressGestureEvent]) {
        init(changed, TimeSpan.FromMilliseconds(500.0))
    }

    /// Creates a hold recognizer with eight logical units of movement slop and an explicit duration.
    /// @param changed Callback invoked as the press transitions phases.
    /// @param duration The positive hold duration.
    public init(changed Action[PressGestureEvent], duration TimeSpan) {
        if changed == nil { throw ArgumentNullException("changed") }
        let seconds = duration.TotalSeconds
        if !Double.IsFinite(seconds) || seconds <= 0.0 {
            throw ArgumentOutOfRangeException("duration")
        }
        Changed = changed
        DurationSeconds = seconds
    }

    internal override func CreateSession() GestureSession -> LongPressSession(this)
}

/// Recognizes two completed direct-touch taps within 400 milliseconds and four logical units.
/// Core defers the first ordinary click only where this recognizer is installed.
public class DoubleTapGesture : GestureRecognizer {
    internal let Recognized Action[TapGestureEvent]

    /// Creates a double-tap recognizer with the shared click-count bounds.
    public init(recognized Action[TapGestureEvent]) {
        if recognized == nil { throw ArgumentNullException("recognized") }
        Recognized = recognized
    }

    internal override func CreateSession() GestureSession -> DoubleTapSession(this)
}

internal class PanSession : GestureSession {
    private let owner PanGesture
    private var pointer GesturePointer
    private var origin Point
    private var windowOrigin Point
    private var previous Point
    private var translation Point
    private var delta Point
    private var active bool

    internal init(owner PanGesture) { this.owner = owner }

    internal override func Evaluate(input GestureInput) GestureDecision {
        if input.PointerCount != 1 { return GestureDecision.Reject }
        pointer = input.PointerAt(0)
        if input.Kind == GestureInputKind.Down {
            origin = pointer.Position
            windowOrigin = pointer.WindowPosition
            previous = pointer.Position
        }
        if input.Kind != GestureInputKind.Move && input.Kind != GestureInputKind.Up { return GestureDecision.Pending }
        translation = Point{X: pointer.Position.X - origin.X, Y: pointer.Position.Y - origin.Y}
        delta = Point{X: pointer.Position.X - previous.X, Y: pointer.Position.Y - previous.Y}
        previous = pointer.Position
        if input.Kind == GestureInputKind.Up { return active ? GestureDecision.Complete : GestureDecision.Reject }
        if active { return GestureDecision.Accept }
        let dx = Math.Abs(pointer.WindowPosition.X - windowOrigin.X)
        let dy = Math.Abs(pointer.WindowPosition.Y - windowOrigin.Y)
        if owner.Axis == PanAxis.Horizontal {
            if dy >= 8.0 && dy > dx { return GestureDecision.Reject }
            return dx >= 8.0 ? GestureDecision.Accept : GestureDecision.Pending
        }
        if owner.Axis == PanAxis.Vertical {
            if dx >= 8.0 && dx > dy { return GestureDecision.Reject }
            return dy >= 8.0 ? GestureDecision.Accept : GestureDecision.Pending
        }
        return dx * dx + dy * dy >= 64.0 ? GestureDecision.Accept : GestureDecision.Pending
    }

    internal override func NextDeadlineSeconds() float64 -> Double.PositiveInfinity

    internal override func Notify(phase GesturePhase, reason GestureCancelReason, callbackOwner Cell?) {
        if phase == GesturePhase.Started { active = true }
        if !active { return }
        CallbackDispatch.Invoke(owner.Changed, PanGestureEvent{Phase: phase, Position: pointer.Position,
            WindowPosition: pointer.WindowPosition, Translation: translation, Delta: delta, Reason: reason}, callbackOwner)
    }
}

internal class TransformSession : GestureSession {
    private let owner TransformGesture
    private var center Point
    private var windowCenter Point
    private var origin Point
    private var windowOrigin Point
    private var translation Point
    private var distance float64
    private var angle float64
    private var rotation float64
    private var scale float64 = 1.0
    private var paired bool
    private var active bool
    private var source GestureSource

    internal init(owner TransformGesture) { this.owner = owner }

    internal override func Evaluate(input GestureInput) GestureDecision {
        source = input.Source
        if source == GestureSource.Trackpad {
            center = input.Anchor
            windowCenter = input.WindowAnchor
            scale = input.Scale
            return input.Kind == GestureInputKind.Up
                ? active ? GestureDecision.Complete : GestureDecision.Reject : GestureDecision.Accept
        }
        if input.PointerCount == 0 { return GestureDecision.Reject }
        let first = input.PointerAt(0)
        if paired && input.PointerCount < 2 { return GestureDecision.Complete }
        let two = input.PointerCount >= 2
        let second = two ? input.PointerAt(1) : first
        center = Point{X: (first.Position.X + second.Position.X) * 0.5,
            Y: (first.Position.Y + second.Position.Y) * 0.5}
        windowCenter = Point{X: (first.WindowPosition.X + second.WindowPosition.X) * 0.5,
            Y: (first.WindowPosition.Y + second.WindowPosition.Y) * 0.5}
        if input.Kind == GestureInputKind.Down && !active && input.PointerCount == 1 {
            origin = center
            windowOrigin = windowCenter
        }
        if two {
            let dx = second.WindowPosition.X - first.WindowPosition.X
            let dy = second.WindowPosition.Y - first.WindowPosition.Y
            let currentDistance = Math.Sqrt(dx * dx + dy * dy)
            let currentAngle = Math.Atan2(dy, dx)
            if currentDistance <= 0.000001 {
                translation = Point{X: center.X - origin.X, Y: center.Y - origin.Y}
                if input.Kind == GestureInputKind.Up && (!first.IsDown || !second.IsDown) {
                    return active ? GestureDecision.Complete : GestureDecision.Reject
                }
                return active ? GestureDecision.Accept : GestureDecision.Pending
            }
            if !paired {
                paired = true
                distance = currentDistance
                angle = currentAngle
                origin = Point{X: center.X - translation.X, Y: center.Y - translation.Y}
            }
            scale = currentDistance / distance
            var change = currentAngle - angle
            if change > Math.PI { change -= 2.0 * Math.PI }
            if change < -Math.PI { change += 2.0 * Math.PI }
            rotation += change
            angle = currentAngle
        }
        translation = Point{X: center.X - origin.X, Y: center.Y - origin.Y}
        if input.Kind == GestureInputKind.Up {
            if !first.IsDown || (paired && !input.PointerAt(1).IsDown) {
                return active ? GestureDecision.Complete : GestureDecision.Reject
            }
            return GestureDecision.Pending
        }
        if active || paired { return GestureDecision.Accept }
        let dx = windowCenter.X - windowOrigin.X
        let dy = windowCenter.Y - windowOrigin.Y
        return dx * dx + dy * dy >= 64.0 ? GestureDecision.Accept : GestureDecision.Pending
    }

    internal override func NextDeadlineSeconds() float64 -> Double.PositiveInfinity

    internal override func Notify(phase GesturePhase, reason GestureCancelReason, callbackOwner Cell?) {
        if phase == GesturePhase.Started { active = true }
        if !active { return }
        CallbackDispatch.Invoke(owner.Changed, TransformGestureEvent{Phase: phase, Source: source, Center: center, WindowCenter: windowCenter,
            Translation: translation, Scale: scale,
            RotationRadians: source == GestureSource.Trackpad ? nil : rotation, Reason: reason}, callbackOwner)
    }
}

internal class LongPressSession : GestureSession {
    private let owner LongPressGesture
    private var pointer GesturePointer
    private var origin Point
    private var deadline float64 = Double.PositiveInfinity
    private var active bool

    internal init(owner LongPressGesture) { this.owner = owner }

    internal override func Evaluate(input GestureInput) GestureDecision {
        if input.PointerCount != 1 { return GestureDecision.Reject }
        pointer = input.PointerAt(0)
        if input.Kind == GestureInputKind.Up { return active ? GestureDecision.Complete : GestureDecision.Reject }
        if active { return GestureDecision.Accept }
        if input.Kind == GestureInputKind.Down {
            origin = pointer.WindowPosition
            deadline = input.TimeSeconds + owner.DurationSeconds
        }
        let dx = pointer.WindowPosition.X - origin.X
        let dy = pointer.WindowPosition.Y - origin.Y
        if dx * dx + dy * dy >= 64.0 { return GestureDecision.Reject }
        if input.Kind == GestureInputKind.Deadline && input.TimeSeconds >= deadline {
            deadline = Double.PositiveInfinity
            return GestureDecision.Accept
        }
        return GestureDecision.Pending
    }

    internal override func NextDeadlineSeconds() float64 -> deadline

    internal override func Notify(phase GesturePhase, reason GestureCancelReason, callbackOwner Cell?) {
        if phase == GesturePhase.Started { active = true }
        if phase == GesturePhase.Canceled || phase == GesturePhase.Completed { deadline = Double.PositiveInfinity }
        if !active { return }
        CallbackDispatch.Invoke(owner.Changed, PressGestureEvent{Phase: phase, Position: pointer.Position,
            WindowPosition: pointer.WindowPosition, Reason: reason}, callbackOwner)
    }
}

internal class DoubleTapSession : GestureSession {
    private const IntervalSeconds float64 = 0.4
    private const Distance float64 = 4.0
    private let owner DoubleTapGesture
    private var pointer GesturePointer
    private var origin Point
    private var deadline float64 = Double.PositiveInfinity
    private var taps int32
    private var second bool

    internal init(owner DoubleTapGesture) { this.owner = owner }

    internal override func Evaluate(input GestureInput) GestureDecision {
        if input.Kind == GestureInputKind.Deadline || input.PointerCount != 1 { return GestureDecision.Reject }
        pointer = input.PointerAt(0)
        if input.Kind == GestureInputKind.Down {
            if taps == 0 {
                origin = pointer.WindowPosition
                deadline = input.TimeSeconds + IntervalSeconds
            } else {
                second = true
            }
        }
        if input.TimeSeconds >= deadline || Math.Abs(pointer.WindowPosition.X - origin.X) >= Distance
            || Math.Abs(pointer.WindowPosition.Y - origin.Y) >= Distance { return GestureDecision.Reject }
        if input.Kind == GestureInputKind.Up {
            if second { return GestureDecision.Recognize }
            taps = 1
        }
        return GestureDecision.Pending
    }

    internal override func NextDeadlineSeconds() float64 -> deadline

    internal override func Notify(phase GesturePhase, reason GestureCancelReason, callbackOwner Cell?) {
        if phase == GesturePhase.Completed { CallbackDispatch.Invoke(owner.Recognized, TapGestureEvent{
            Position: pointer.Position, WindowPosition: pointer.WindowPosition,
        }, callbackOwner) }
        if phase == GesturePhase.Canceled || phase == GesturePhase.Completed { deadline = Double.PositiveInfinity }
    }
}

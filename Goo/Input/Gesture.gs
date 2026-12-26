package Goo

import System
import System.Collections.Generic

/// Identifies whether samples are direct contacts or a scale-only trackpad gesture.
public enum GestureSource {
  /// Provides real contact samples through PointerAt.
  Touch;
  /// Provides cumulative scale and a pointer anchor without contact samples.
  Trackpad;
}

internal enum GestureInputKind { Down; Move; Up; Deadline }
internal enum GestureDecision { Pending; Accept; Recognize; Complete; Reject }

/// Identifies a gesture callback's lifecycle transition.
public enum GesturePhase {
  /// The session acquired the interaction.
  Started;
  /// The accepted session changed.
  Changed;
  /// The gesture completed normally.
  Completed;
  /// The session was canceled or rejected.
  Canceled;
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
  CallbackFailed;
}

/// Restricts pan recognition to both axes or one axis.
public enum PanAxis {
  /// Recognizes movement in either direction.
  Both;
  /// Rejects predominantly vertical movement before activation.
  Horizontal;
  /// Rejects predominantly horizontal movement before activation.
  Vertical;
}

internal data struct GesturePointer(PointerId int64, Device PointerDevice,
  Position Point, WindowPosition Point, IsDown bool)

internal class GestureInput {
  internal var Kind GestureInputKind
  internal var TimeSeconds float64
  internal var Source GestureSource
  internal var Anchor Point
  internal var WindowAnchor Point
  internal var Scale float64 = 1.0
  internal let Pointers List[GesturePointer] = List[GesturePointer]()
  internal prop PointerCount int32 { get -> Pointers.Count }
  internal func PointerAt(i int32) GesturePointer -> Pointers[i]
}

/// Declares a reusable recognizer whose mutable state belongs to created sessions.
public open class GestureRecognizer {
  internal init() { }
  internal open func CreateSession() GestureSession;
  /// Reports whether a running session can go on with the other recognizer.
  internal open func Matches(other GestureRecognizer) bool -> GetType() == other.GetType()
}

internal open class GestureSession {
  internal init() { }
  internal open func Evaluate(input GestureInput) GestureDecision;
  internal open func NextDeadlineSeconds() float64 -> Double.PositiveInfinity
  internal open func Notify(by GestureRecognizer, phase GesturePhase, reason GestureCancelReason, owner Cell?);
}

/// The recognizers of one node. A rebuild that only brings new callbacks keeps the running sessions.
internal class GestureBinding(values IReadOnlyList[GestureRecognizer]) {
  internal var Values IReadOnlyList[GestureRecognizer] = values

  internal func TryUpdate(next IReadOnlyList[GestureRecognizer]?) bool {
    if next == nil || Values.Count != next.Count { return false }
    for i in 0 ... next.Count { if !Values[i].Matches(next[i]) { return false } }
    Values = next
    return true
  }
}

internal shared class GestureMetadata {
  internal func Remove(n Node) {
    guard let st = n.InputCallbacksState else { return }
    st.Gestures = nil
    InputCallbacks.PruneNodeCallbacks(n, st)
  }

  internal func Get(b Blob) IReadOnlyList[GestureRecognizer]? -> b.Rare?.Gestures
  internal func Get(n Node) GestureBinding? -> n.InputCallbacksState?.Gestures

  internal func Set(b Blob, values IReadOnlyList[GestureRecognizer]?) {
    if values == nil || values.Count == 0 {
      if let rare = b.Rare { rare.Gestures = nil }
      return
    }
    let copied = [values.Count]GestureRecognizer
    for i in 0 ... values.Count {
      copied[i] = values[i] ?? throw ArgumentException("Gesture recognizers cannot contain nil", "values")
    }
    b.EnsureRare().Gestures = Array.AsReadOnly[GestureRecognizer](copied)
  }

  internal func Sync(n Node, b Blob) bool {
    let (before, after) = (Get(n), b.Rare?.Gestures)
    if (before == nil && after == nil) || before?.TryUpdate(after) == true { return false }
    if let next = after { InputCallbacks.EnsureNodeCallbacks(n).Gestures = GestureBinding(next) } else { Remove(n) }
    return true
  }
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
  public override func Equals(obj object?) bool -> obj is PanGestureEvent o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(int32(Phase), Position, WindowPosition, Translation, Delta, int32(Reason))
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
    Phase == other.Phase && Source == other.Source && Center == other.Center
      && WindowCenter == other.WindowCenter && Translation == other.Translation
      && Scale.Equals(other.Scale) && Reason == other.Reason
      && EqualityComparer[float64?].Default.Equals(RotationRadians, other.RotationRadians)
  /// Reports whether this event equals another object.
  public override func Equals(obj object?) bool -> obj is TransformGestureEvent o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(int32(Phase), int32(Source), Center, WindowCenter,
      Translation, Scale, RotationRadians, int32(Reason))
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
    Phase == other.Phase && Position == other.Position
      && WindowPosition == other.WindowPosition && Reason == other.Reason
  /// Reports whether this event equals another object.
  public override func Equals(obj object?) bool -> obj is PressGestureEvent o && Equals(o)
  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 ->
    HashCode.Combine(int32(Phase), Position, WindowPosition, int32(Reason))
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
  public func Equals(other TapGestureEvent) bool ->
    Position == other.Position && WindowPosition == other.WindowPosition
  /// Reports whether this event equals another object.
  public override func Equals(obj object?) bool -> obj is TapGestureEvent o && Equals(o)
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
    ArgumentNullException.ThrowIfNull(changed)
    if !Enum.IsDefined(axis) { throw ArgumentOutOfRangeException("axis") }
    Changed = changed
    Axis = axis
  }

  internal override func CreateSession() GestureSession -> InputSubPanSession(Axis)
  internal override func Matches(other GestureRecognizer) bool -> other is PanGesture pan && pan.Axis == Axis
}

/// Recognizes centroid pan, two-contact pinch and rotation as one exclusive interaction.
public class TransformGesture : GestureRecognizer {
  internal let Changed Action[TransformGestureEvent]

  /// Creates a recognizer which accepts one-contact pan or two separated contacts.
  public init(changed Action[TransformGestureEvent]) {
    ArgumentNullException.ThrowIfNull(changed)
    Changed = changed
  }

  internal override func CreateSession() GestureSession -> InputSubTransformSession()
}

/// Recognizes a stationary direct-touch hold, then retains ownership until release or cancellation.
public class LongPressGesture : GestureRecognizer {
  internal let Changed Action[PressGestureEvent]
  internal let DurationSeconds float64
  /// Gets the hold duration required to recognize the long press.
  public prop Duration TimeSpan { get -> TimeSpan.FromSeconds(DurationSeconds) }

  /// Creates a hold recognizer with eight logical units of movement slop and a 500ms default duration.
  public convenience init(changed Action[PressGestureEvent]) {
    init(changed, TimeSpan.FromMilliseconds(500.0))
  }

  /// Creates a hold recognizer with eight logical units of movement slop and an explicit duration.
  /// @param changed Callback invoked as the press transitions phases.
  /// @param duration The positive hold duration.
  public init(changed Action[PressGestureEvent], duration TimeSpan) {
    ArgumentNullException.ThrowIfNull(changed)
    let seconds = duration.TotalSeconds
    if !Double.IsFinite(seconds) || seconds <= 0.0 { throw ArgumentOutOfRangeException("duration") }
    Changed = changed
    DurationSeconds = seconds
  }

  internal override func CreateSession() GestureSession -> InputSubLongPressSession(DurationSeconds)
  internal override func Matches(other GestureRecognizer) bool ->
    other is LongPressGesture press && press.DurationSeconds == DurationSeconds
}

/// Recognizes two completed direct-touch taps within 400 milliseconds and four logical units.
/// Core defers the first ordinary click only where this recognizer is installed.
public class DoubleTapGesture : GestureRecognizer {
  internal let Recognized Action[TapGestureEvent]

  /// Creates a double-tap recognizer with the shared click-count bounds.
  public init(recognized Action[TapGestureEvent]) {
    ArgumentNullException.ThrowIfNull(recognized)
    Recognized = recognized
  }

  internal override func CreateSession() GestureSession -> InputSubDoubleTapSession()
}

private open class InputSubTouchSession : GestureSession {
  internal var pointer GesturePointer
  internal var origin Point
  internal var deadline float64 = Double.PositiveInfinity
  internal var active bool
  internal override func NextDeadlineSeconds() float64 -> deadline
  internal func distSq(a Point, b Point) float64 -> inputSubDistSq(a.X - b.X, a.Y - b.Y)
  internal func upDecision() GestureDecision -> active ? GestureDecision.Complete : GestureDecision.Reject

  internal func beginNotify(phase GesturePhase) bool {
    if phase == GesturePhase.Started { active = true }
    if phase == GesturePhase.Canceled || phase == GesturePhase.Completed { deadline = Double.PositiveInfinity }
    return active
  }
}

private class InputSubPanSession(axis PanAxis) : InputSubTouchSession {
  private var winOrigin Point
  private var prev Point
  private var translation Point
  private var delta Point

  internal override func Evaluate(input GestureInput) GestureDecision {
    if input.PointerCount != 1 { return GestureDecision.Reject }
    pointer = input.PointerAt(0)
    if input.Kind == GestureInputKind.Down {
      origin = pointer.Position
      winOrigin = pointer.WindowPosition
      prev = pointer.Position
    }
    if input.Kind != GestureInputKind.Move && input.Kind != GestureInputKind.Up {
      return GestureDecision.Pending
    }
    translation = Point{ X: pointer.Position.X - origin.X, Y: pointer.Position.Y - origin.Y }
    delta = Point{ X: pointer.Position.X - prev.X, Y: pointer.Position.Y - prev.Y }
    prev = pointer.Position
    if input.Kind == GestureInputKind.Up { return upDecision() }
    if active { return GestureDecision.Accept }
    let (dx, dy) = (Math.Abs(pointer.WindowPosition.X - winOrigin.X),
      Math.Abs(pointer.WindowPosition.Y - winOrigin.Y))
    if axis == PanAxis.Both {
      return dx * dx + dy * dy >= 64.0 ? GestureDecision.Accept : GestureDecision.Pending
    }
    let (primary, cross) = axis == PanAxis.Horizontal ? (dx, dy) : (dy, dx)
    return cross >= 8.0 && cross > primary ? GestureDecision.Reject
      : primary >= 8.0 ? GestureDecision.Accept : GestureDecision.Pending
  }

  internal override func Notify(by GestureRecognizer, phase GesturePhase, reason GestureCancelReason, cbOwner Cell?) {
    if beginNotify(phase) {
      CallbackDispatch.Invoke(cast[PanGesture](by).Changed, PanGestureEvent(phase, pointer.Position,
        pointer.WindowPosition, translation, delta, reason), cbOwner)
    }
  }
}

private class InputSubTransformSession() : InputSubTouchSession {
  private var center Point
  private var winCenter Point
  private var winOrigin Point
  private var translation Point
  private var distance float64
  private var angle float64
  private var rotation float64
  private var scale float64 = 1.0
  private var paired bool
  private var source GestureSource

  internal override func Evaluate(input GestureInput) GestureDecision {
    source = input.Source
    if source == GestureSource.Trackpad {
      center = input.Anchor
      winCenter = input.WindowAnchor
      scale = input.Scale
      return input.Kind == GestureInputKind.Up ? upDecision() : GestureDecision.Accept
    }
    if input.PointerCount == 0 { return GestureDecision.Reject }
    let a = input.PointerAt(0)
    if paired && input.PointerCount < 2 { return GestureDecision.Complete }
    let b = input.PointerCount >= 2 ? input.PointerAt(1) : a
    center = Point{ X: (a.Position.X + b.Position.X) * 0.5, Y: (a.Position.Y + b.Position.Y) * 0.5 }
    winCenter = Point{ X: (a.WindowPosition.X + b.WindowPosition.X) * 0.5,
      Y: (a.WindowPosition.Y + b.WindowPosition.Y) * 0.5 }
    if input.Kind == GestureInputKind.Down && !active && input.PointerCount == 1 {
      origin = center
      winOrigin = winCenter
    }
    if input.PointerCount >= 2 {
      let (dx, dy) = (b.WindowPosition.X - a.WindowPosition.X, b.WindowPosition.Y - a.WindowPosition.Y)
      let (curDist, curAngle) = (Math.Sqrt(dx * dx + dy * dy), Math.Atan2(dy, dx))
      if curDist <= 0.000001 {
        translation = Point{ X: center.X - origin.X, Y: center.Y - origin.Y }
        return input.Kind == GestureInputKind.Up && (!a.IsDown || !b.IsDown) ? upDecision()
          : active ? GestureDecision.Accept : GestureDecision.Pending
      }
      if !paired {
        paired = true
        distance = curDist
        angle = curAngle
        origin = Point{ X: center.X - translation.X, Y: center.Y - translation.Y }
      }
      scale = curDist / distance
      var d = curAngle - angle
      if d > Math.PI { d -= 2.0 * Math.PI }
      if d < -Math.PI { d += 2.0 * Math.PI }
      rotation += d
      angle = curAngle
    }
    translation = Point{ X: center.X - origin.X, Y: center.Y - origin.Y }
    if input.Kind == GestureInputKind.Up {
      return !a.IsDown || (paired && !b.IsDown) ? upDecision() : GestureDecision.Pending
    }
    return active || paired || distSq(winCenter, winOrigin) >= 64.0
      ? GestureDecision.Accept : GestureDecision.Pending
  }

  internal override func Notify(by GestureRecognizer, phase GesturePhase, reason GestureCancelReason, cbOwner Cell?) {
    if beginNotify(phase) {
      CallbackDispatch.Invoke(cast[TransformGesture](by).Changed, TransformGestureEvent(phase, source, center, winCenter,
        translation, scale, source == GestureSource.Trackpad ? nil : rotation, reason), cbOwner)
    }
  }
}

private class InputSubLongPressSession(duration float64) : InputSubTouchSession {
  internal override func Evaluate(input GestureInput) GestureDecision {
    if input.PointerCount != 1 { return GestureDecision.Reject }
    pointer = input.PointerAt(0)
    if input.Kind == GestureInputKind.Up { return upDecision() }
    if active { return GestureDecision.Accept }
    if input.Kind == GestureInputKind.Down {
      origin = pointer.WindowPosition
      deadline = input.TimeSeconds + duration
    }
    if distSq(pointer.WindowPosition, origin) >= 64.0 { return GestureDecision.Reject }
    if input.Kind == GestureInputKind.Deadline && input.TimeSeconds >= deadline {
      deadline = Double.PositiveInfinity
      return GestureDecision.Accept
    }
    return GestureDecision.Pending
  }

  internal override func Notify(by GestureRecognizer, phase GesturePhase, reason GestureCancelReason, cbOwner Cell?) {
    if beginNotify(phase) {
      CallbackDispatch.Invoke(cast[LongPressGesture](by).Changed,
        PressGestureEvent(phase, pointer.Position, pointer.WindowPosition, reason), cbOwner)
    }
  }
}

private class InputSubDoubleTapSession() : InputSubTouchSession {
  private var taps int32
  private var second bool

  internal override func Evaluate(input GestureInput) GestureDecision {
    if input.Kind == GestureInputKind.Deadline || input.PointerCount != 1 { return GestureDecision.Reject }
    pointer = input.PointerAt(0)
    if input.Kind == GestureInputKind.Down {
      if taps == 0 {
        origin = pointer.WindowPosition
        deadline = input.TimeSeconds + 0.4
      } else { second = true }
    }
    if input.TimeSeconds >= deadline || Math.Abs(pointer.WindowPosition.X - origin.X) >= 4.0
      || Math.Abs(pointer.WindowPosition.Y - origin.Y) >= 4.0 { return GestureDecision.Reject }
    if input.Kind == GestureInputKind.Up {
      if second { return GestureDecision.Recognize }
      taps = 1
    }
    return GestureDecision.Pending
  }

  internal override func Notify(by GestureRecognizer, phase GesturePhase, reason GestureCancelReason, cbOwner Cell?) {
    if phase == GesturePhase.Completed {
      CallbackDispatch.Invoke(cast[DoubleTapGesture](by).Recognized,
        TapGestureEvent(pointer.Position, pointer.WindowPosition), cbOwner)
    }
    let _ = beginNotify(phase)
  }
}

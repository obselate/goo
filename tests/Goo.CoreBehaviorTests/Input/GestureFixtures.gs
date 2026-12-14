package Goo

import Goo.Embedding
import Goo.Gestures
import System
import System.Collections.Generic
import System.Diagnostics
import System.Linq
import System.Runtime.InteropServices
import Xunit

public class GestureFixtures {
    @Fact
    public func RoutedWinnerSuppressesClickScrollAndLosingRecognizer() -> UiTestThread.Check(
        check_RoutedWinnerSuppressesClickScrollAndLosingRecognizer
    )

    private func check_RoutedWinnerSuppressesClickScrollAndLosingRecognizer() bool {
        let resolver = Resolver{}
        let focus = FocusManager()
        let pointer = PointerInput(focus, InputEventQueue())
        let text = TextInput(focus)
        let first = TestGestureRecognizer()
        let second = TestGestureRecognizer()
        var clicks = 0
        var canceled = 0
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Width: 200,
                Height: 100,
                OverflowY: Overflow.Scroll,
                Container{
                    Width: 200,
                    Height: 400,
                    Gestures: []GestureRecognizer{first, second},
                    OnClick: () -> {
                        clicks++
                    },
                    OnPointerCancel: (e PointerEvent) -> {
                        canceled++
                    },
                },
            }
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        Send(pointer, text, resolver, root, PointerEventKind.Press, 1, 20.0F, 20.0F, 10.0)
        Send(pointer, text, resolver, root, PointerEventKind.Move, 1, 20.0F, 40.0F, 10.1)
        Send(pointer, text, resolver, root, PointerEventKind.Move, 1, 20.0F, 50.0F, 10.2)
        Send(pointer, text, resolver, root, PointerEventKind.Release, 1, 20.0F, 50.0F, 10.3)
        return clicks == 0 && canceled == 1 && root.ScrollY == 0.0F
        && first.Phases.Count == 3 && first.Phases[0] == GesturePhase.Started
        && first.Phases[1] == GesturePhase.Changed && first.Phases[2] == GesturePhase.Completed
        && second.Phases.Count == 1 && second.Phases[0] == GesturePhase.Canceled
    }

    @Fact
    public func DeadlineAndExplicitCancelHaveOneTerminalNotification() -> UiTestThread.Check(
        check_DeadlineAndExplicitCancelHaveOneTerminalNotification
    )

    private func check_DeadlineAndExplicitCancelHaveOneTerminalNotification() bool {
        let resolver = Resolver{}
        let focus = FocusManager()
        let pointer = PointerInput(focus, InputEventQueue())
        let text = TextInput(focus)
        let recognizer = TestGestureRecognizer{Timed: true}
        var clicks = 0
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Width: 200,
                Height: 100,
                Gestures: []GestureRecognizer{recognizer},
                OnClick: () -> {
                    clicks++
                },
            }
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        Send(pointer, text, resolver, root, PointerEventKind.Press, 1, 20.0F, 20.0F, 10.0)
        if pointer.GestureDeadlineSeconds() != 10.5 {
            return false
        }
        if pointer.StepGestures(root, resolver, 10.4) || recognizer.Phases.Count != 0 {
            return false
        }
        if !pointer.StepGestures(root, resolver, 10.5) {
            return false
        }
        if !pointer.CancelGestures(root, root) || pointer.CancelGestures(root, root) {
            return false
        }
        Send(pointer, text, resolver, root, PointerEventKind.Release, 1, 20.0F, 20.0F, 10.6)
        return clicks == 0 && recognizer.Phases.Count == 2 && recognizer.Phases[0] == GesturePhase.Started
        && recognizer.Phases[1] == GesturePhase.Canceled
        && Double.IsPositiveInfinity(pointer.GestureDeadlineSeconds())
    }

    @Fact
    public func GestureHitRoutesIgnoreUnmountedOwners() -> UiTestThread.Check(
        check_GestureHitRoutesIgnoreUnmountedOwners
    )

    private func check_GestureHitRoutesIgnoreUnmountedOwners() bool {
        let resolver = Resolver{}
        let focus = FocusManager()
        let pointer = PointerInput(focus, InputEventQueue())
        let text = TextInput(focus)
        let reconciler = Reconciler{Res: resolver}
        let layout = Layout()
        var root = reconciler.Mount(Container{})
        var completedHolds = 0
        let hold = LongPressGesture(
            event -> {
                if event.Phase == GesturePhase.Completed {
                    completedHolds++
                }
            }
        )

        for index in 0 ... 2 {
            root = reconciler.Diff(
                root,
                Container{
                    Width: 200,
                    Height: 100,
                    Container{Key: index.ToString(), Width: 200, Height: 100, Gestures: []GestureRecognizer{hold}},
                }
            )
            layout.MarkStructureDirty()
            layout.Calculate(root, 200.0F, 100.0F)
            let time = 10.0 + float64(index)
            Send(pointer, text, resolver, root, PointerEventKind.Press, int64(index + 1), 20.0F, 20.0F, time)
            if !pointer.StepGestures(root, resolver, time + 0.5) {
                return false
            }
            Send(pointer, text, resolver, root, PointerEventKind.Release, int64(index + 1), 20.0F, 20.0F, time + 0.6)
        }

        let pinch = TestGestureRecognizer()
        root = reconciler.Diff(
            root,
            Container{
                Width: 200,
                Height: 100,
                Container{Key: "pinch", Width: 200, Height: 100, Gestures: []GestureRecognizer{pinch}},
            }
        )
        layout.MarkStructureDirty()
        layout.Calculate(root, 200.0F, 100.0F)
        Send(pointer, text, resolver, root, PointerEventKind.PinchBegin, 0, 20.0F, 20.0F, 12.0)
        Send(pointer, text, resolver, root, PointerEventKind.PinchEnd, 0, 20.0F, 20.0F, 12.1)

        return completedHolds == 2 && pinch.Phases.Count == 2
        && pinch.Phases[0] == GesturePhase.Started && pinch.Phases[1] == GesturePhase.Completed
    }

    @Fact
    public func CaptureAndNativeCancelDoNotLeakRecognition() -> UiTestThread.Check(
        check_CaptureAndNativeCancelDoNotLeakRecognition
    )

    private func check_CaptureAndNativeCancelDoNotLeakRecognition() bool {
        let resolver = Resolver{}
        let focus = FocusManager()
        let pointer = PointerInput(focus, InputEventQueue())
        let text = TextInput(focus)
        let captured = TestGestureRecognizer()
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Width: 200,
                Height: 100,
                Gestures: []GestureRecognizer{captured},
                OnPointerDown: (e PointerEvent) -> {
                    e.Capture()
                },
            }
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        Send(pointer, text, resolver, root, PointerEventKind.Press, 1, 20.0F, 20.0F, 10.0)
        Send(pointer, text, resolver, root, PointerEventKind.Move, 1, 20.0F, 40.0F, 10.1)
        Send(pointer, text, resolver, root, PointerEventKind.Cancel, 1, 20.0F, 40.0F, 10.2)
        return captured.Phases.Count == 0 && Double.IsPositiveInfinity(pointer.GestureDeadlineSeconds())
    }

    @Fact
    public func CallbackFailureSuppressesReleaseAndKeepsOriginalError() -> UiTestThread.Check(
        check_CallbackFailureSuppressesReleaseAndKeepsOriginalError
    )

    private func check_CallbackFailureSuppressesReleaseAndKeepsOriginalError() bool {
        let resolver = Resolver{}
        let focus = FocusManager()
        let pointer = PointerInput(focus, InputEventQueue())
        let text = TextInput(focus)
        let failure = InvalidOperationException("gesture callback")
        let recognizer = TestGestureRecognizer{
            Started: () -> {
                throw failure
            }
        }
        var clicks = 0
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Width: 200,
                Height: 100,
                Gestures: []GestureRecognizer{recognizer},
                OnClick: () -> {
                    clicks++
                },
            }
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        Send(pointer, text, resolver, root, PointerEventKind.Press, 1, 20.0F, 20.0F, 10.0)
        var caught = false
        try {
            Send(pointer, text, resolver, root, PointerEventKind.Move, 1, 20.0F, 40.0F, 10.1)
        } catch (error InvalidOperationException) {
            caught = Object.ReferenceEquals(error, failure)
        }
        Send(pointer, text, resolver, root, PointerEventKind.Release, 1, 20.0F, 40.0F, 10.2)
        return caught && clicks == 0 && recognizer.Phases.Count == 2
        && recognizer.Phases[0] == GesturePhase.Started && recognizer.Phases[1] == GesturePhase.Canceled
    }

    @Fact
    public func TrackpadScaleKeepsContactSamplesEmpty() -> UiTestThread.Check(
        check_TrackpadScaleKeepsContactSamplesEmpty
    )

    private func check_TrackpadScaleKeepsContactSamplesEmpty() bool {
        let begin = NativePinch(SdlPinchEventNative.BeginType, 7u, 1.0F)
        let update = NativePinch(SdlPinchEventNative.UpdateType, 0u, 2.0F)
        let end = NativePinch(SdlPinchEventNative.EndType, 0u, 1.0F)
        if SdlPinchEventNative.Read(update).Scale != 2.0F
        || SdlPinchEventNative.WindowIdFor(begin) != 7u || SdlPinchEventNative.WindowIdFor(update) != 7u
        || SdlPinchEventNative.WindowIdFor(end) != 7u || SdlPinchEventNative.WindowIdFor(update) != 0u {
            return false
        }
        let resolver = Resolver{}
        let focus = FocusManager()
        let pointer = PointerInput(focus, InputEventQueue())
        let text = TextInput(focus)
        let recognizer = TestGestureRecognizer()
        let root = Reconciler{Res: resolver}.Mount(
            Container{Width: 200, Height: 100, Gestures: []GestureRecognizer{recognizer},}
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        Send(pointer, text, resolver, root, PointerEventKind.PinchBegin, 0, 20.0F, 20.0F, 10.0)
        Send(pointer, text, resolver, root, PointerEventKind.PinchUpdate, 0, 20.0F, 20.0F, 10.1, 2.0F)
        Send(pointer, text, resolver, root, PointerEventKind.PinchEnd, 0, 20.0F, 20.0F, 10.2)
        return recognizer.Phases.Count == 3 && recognizer.Phases[0] == GesturePhase.Started
        && recognizer.Phases[1] == GesturePhase.Changed && recognizer.Phases[2] == GesturePhase.Completed
        && recognizer.Source == GestureSource.Trackpad && recognizer.Samples == 0 && recognizer.Scale == 2.0
    }

    @Fact
    public func ContactFrameUsesOneCoherentSampleSetAndStopsAfterReset() -> UiTestThread.Check(
        check_ContactFrameUsesOneCoherentSampleSetAndStopsAfterReset
    )

    private func check_ContactFrameUsesOneCoherentSampleSetAndStopsAfterReset() bool {
        let resolver = Resolver{}
        let input = InputCoordinator()
        let observed = List[Point]()
        let recognizer = TestGestureRecognizer{
            Evaluate: (sample GestureInput) -> {
                if sample.Kind == GestureInputKind.Move {
                    observed.Add(
                        Point{X: sample.PointerAt(0).WindowPosition.X, Y: sample.PointerAt(1).WindowPosition.X}
                    )
                }
            }
        }
        var clicks = 0
        var reset = false
        let root = Reconciler{Res: resolver}.Mount(
            Container{
                Width: 200,
                Height: 100,
                Gestures: []GestureRecognizer{recognizer},
                OnClick: () -> {
                    clicks++
                },
            }
        )
        Layout().Calculate(root, 200.0F, 100.0F)
        input.QueuePointerPress(1, PointerDevice.Touch, 20.0F, 20.0F, PointerButton.Primary, KeyModifiers{})
        input.QueuePointerPress(2, PointerDevice.Touch, 40.0F, 20.0F, PointerButton.Primary, KeyModifiers{})
        input.Drain(root, resolver, 10.0, nil)
        let frame = []QueuedPointerEvent{
            QueuedPointerEvent{PointerId: 1, Device: PointerDevice.Touch, X: 80.0F, Y: 40.0F},
            QueuedPointerEvent{PointerId: 2, Device: PointerDevice.Touch, X: 120.0F, Y: 40.0F},
        }
        input.QueuePointerFrame(frame, 2.0F)
        input.Drain(root, resolver, 10.1, nil)
        if observed.Count != 1 || observed[0].X != 40.0 || observed[0].Y != 60.0 {
            return false
        }
        recognizer.Changed = () -> {
            reset = true
            input.Reset(root, resolver)
        }
        input.QueuePointerFrame(frame, 2.0F)
        input.Drain(root, resolver, 10.2, nil)
        input.QueuePointerRelease(1, PointerDevice.Touch, 40.0F, 20.0F, PointerButton.Primary, KeyModifiers{})
        input.QueuePointerRelease(2, PointerDevice.Touch, 60.0F, 20.0F, PointerButton.Primary, KeyModifiers{})
        input.Drain(root, resolver, 10.3, nil)
        return reset && clicks == 0 && observed.Count == 2 && recognizer.Phases.Count == 3
        && recognizer.Phases[2] == GesturePhase.Canceled
    }

    private func NativePinch(kind uint32, windowId uint32, scale float32) SDLEvent {
        var value = SDLEvent{}
        let pinch = SdlPinchEventNative{Type: kind, WindowId: windowId, Scale: scale}
        MemoryMarshal.Write[SdlPinchEventNative](
            MemoryMarshal.AsBytes[SDLEvent](MemoryMarshal.CreateSpan[SDLEvent](ref value, 1)),
            in pinch
        )
        return value
    }

    private func Send(
        pointer PointerInput,
        text TextInput,
        resolver Resolver,
        root Node,
        kind PointerEventKind,
        id int64,
        x float32,
        y float32,
        time float64,
        scale float32 = 1.0F
    ) {
        pointer.Dispatch(
            QueuedPointerEvent{
                Kind: kind,
                PointerId: id,
                Device: PointerDevice.Touch,
                X: x,
                Y: y,
                Button: PointerButton.Primary,
                ReceivedTime: time,
                PinchScale: scale,
            },
            root,
            resolver,
            time,
            text
        )
        resolver.Flush()
    }

    @Fact
    public func TransformCombinesPinchRotationAndPanAndSuppressesClicks() -> UiTestThread.Run(
        () -> {
            let events = List[TransformGestureEvent]()
            var clicks = 0
            let surface = Container{
                Width: 200,
                Height: 200,
                Gestures: []GestureRecognizer{TransformGesture(events.Add)},
                OnClick: () -> {
                    clicks++
                }
            }
            let window = MountTouch(surface)
            try {
                TouchDown(window, 1, 30.0F, 50.0F)
                TouchDown(window, 2, 70.0F, 50.0F)
                TouchMove(window, 2, 30.0F, 130.0F)
                TouchUp(window, 1, 30.0F, 50.0F)
                TouchMove(window, 2, 50.0F, 150.0F)
                TouchUp(window, 2, 50.0F, 150.0F)
                Assert.Equal(0, clicks)
                Assert.Equal(GesturePhase.Started, events[0].Phase)
                Assert.Equal(GesturePhase.Completed, events[^1].Phase)
                Assert.Equal(3, events.Count)
                Assert.Equal(2.0, events[1].Scale, 6)
                Assert.Equal(Math.PI / float64(2.0), events[1].RotationRadians!!, 6)
                Assert.Equal(30.0, events[1].WindowCenter.X, 6)
                Assert.Equal(90.0, events[1].WindowCenter.Y, 6)
                events.Clear()
                TouchDown(window, 3, 30.0F, 50.0F)
                TouchDown(window, 4, 70.0F, 50.0F)
                TouchMove(window, 4, 30.0F, 50.0F)
                TouchUp(window, 4, 30.0F, 50.0F)
                Assert.Equal(GesturePhase.Completed, events[^1].Phase)
                TouchUp(window, 3, 30.0F, 50.0F)
                Assert.Equal(3, events.Count)
            } finally {
                window.Close()
            }
        }
    )

    @Fact
    public func PanWinsBeforeAncestorScrollAndNativeCancelEndsOnce() -> UiTestThread.Run(
        () -> {
            let events = List[PanGestureEvent]()
            let surface = Container{Width: 200, Height: 400, Gestures: []GestureRecognizer{PanGesture(events.Add)}}
            let viewport = Container{Width: 200, Height: 200, OverflowY: Overflow.Scroll}
            viewport.Children.Add(surface)
            let window = MountTouch(viewport)
            try {
                TouchDown(window, 1, 30.0F, 100.0F)
                TouchMove(window, 1, 30.0F, 70.0F)
                PlatformInput.For(window).PointerCancel(1, PointerDevice.Touch)
                TouchUp(window, 1, 30.0F, 70.0F)
                Assert.Equal(
                    []GesturePhase{GesturePhase.Started, GesturePhase.Canceled},
                    events.Select((value PanGestureEvent) -> value.Phase)
                )
                Assert.Equal(GestureCancelReason.PointerCanceled, events[^1].Reason)
                Assert.Equal(-30, events[0].Translation.Y, 6)
            } finally {
                window.Close()
            }
        }
    )

    @Fact
    public func LongPressUsesCoreDeadlineAndKeepsDraggingUntilRelease() -> UiTestThread.Run(
        () -> {
            let events = List[PressGestureEvent]()
            let surface = Container{
                Width: 200,
                Height: 200,
                Gestures: []GestureRecognizer{LongPressGesture(events.Add)}
            }
            let window = MountTouch(surface)
            try {
                TouchDown(window, 1, 30.0F, 50.0F)
                PlatformInput.For(window).StepAt(1.0, Stopwatch.GetTimestamp() + Stopwatch.Frequency)
                TouchMove(window, 1, 70.0F, 90.0F)
                TouchUp(window, 1, 70.0F, 90.0F)
                Assert.Equal(
                    []GesturePhase{GesturePhase.Started, GesturePhase.Changed, GesturePhase.Completed},
                    events.Select((value PressGestureEvent) -> value.Phase)
                )
                Assert.Equal(70.0, events[1].WindowPosition.X, 6)
            } finally {
                window.Close()
            }
        }
    )

    @Fact
    public func DoubleTapUsesFreshContactIdsAndReplaysOnlyAnUnclaimedSingleClick() -> UiTestThread.Run(
        () -> {
            var taps = 0
            var clicks = 0
            let surface = Container{
                Width: 200,
                Height: 200,
                Gestures: []GestureRecognizer{DoubleTapGesture((_ TapGestureEvent) -> taps++)},
                OnClick: () -> {
                    clicks++
                }
            }
            let window = MountTouch(surface)
            try {
                TouchDown(window, 10, 30.0F, 50.0F)
                TouchUp(window, 10, 30.0F, 50.0F)
                Assert.Equal(0, clicks)
                TouchDown(window, 11, 30.0F, 50.0F)
                TouchUp(window, 11, 30.0F, 50.0F)
                Assert.Equal(1, taps)
                Assert.Equal(0, clicks)
                TouchDown(window, 12, 30.0F, 50.0F)
                TouchUp(window, 12, 30.0F, 50.0F)
                PlatformInput.For(window).StepAt(1.0, Stopwatch.GetTimestamp() + Stopwatch.Frequency)
                Assert.Equal(1, taps)
                Assert.Equal(1, clicks)
            } finally {
                window.Close()
            }
        }
    )

    private func MountTouch(content Blob) Window {
        let window = Window{Root: SizedRootFixture(() -> content), Size: LayoutSize(200, 200)}
        window.UpdateTree()
        return window
    }

    private func TouchDown(window Window, id int64, x float64, y float64) -> PlatformInput.For(window).PointerPress(
        id,
        PointerDevice.Touch,
        x,
        y,
        PointerButton.Primary,
        default(KeyModifiers),
        1.0F
    )

    private func TouchMove(window Window, id int64, x float64, y float64) -> PlatformInput.For(window).PointerMove(
        id,
        PointerDevice.Touch,
        x,
        y,
        default(KeyModifiers),
        1.0F
    )

    private func TouchUp(window Window, id int64, x float64, y float64) -> PlatformInput.For(window).PointerRelease(
        id,
        PointerDevice.Touch,
        x,
        y,
        PointerButton.Primary,
        default(KeyModifiers),
        0.0F
    )
}

internal class TestGestureRecognizer : GestureRecognizer {
    internal var Timed bool
    internal var Started Action?
    internal var Changed Action?
    internal var Evaluate Action[GestureInput]?
    internal var Source GestureSource
    internal var Samples int32
    internal var Scale float64
    internal let Phases List[GesturePhase] = List[GesturePhase]()

    internal override func CreateSession() GestureSession -> TestGestureSession(this)
}

internal class TestGestureSession : GestureSession {
    private let recognizer TestGestureRecognizer
    private var deadline float64 = Double.PositiveInfinity
    private var start Point

    internal init(recognizer TestGestureRecognizer) {
        this.recognizer = recognizer
    }

    internal override func Evaluate(input GestureInput) GestureDecision {
        recognizer.Source = input.Source
        recognizer.Evaluate?.Invoke(input)
        recognizer.Samples = input.PointerCount
        recognizer.Scale = input.Scale
        if input.Source == GestureSource.Trackpad {
            return input.Kind == GestureInputKind.Up ? GestureDecision.Complete : GestureDecision.Accept
        }
        if input.Kind == GestureInputKind.Down {
            start = input.PointerAt(0).WindowPosition
            if recognizer.Timed {
                deadline = input.TimeSeconds + 0.5
            }
        }
        if input.Kind == GestureInputKind.Up {
            return GestureDecision.Complete
        }
        if input.Kind == GestureInputKind.Deadline {
            deadline = Double.PositiveInfinity
            return GestureDecision.Accept
        }
        if recognizer.Timed {
            return GestureDecision.Pending
        }
        let position = input.PointerAt(0).WindowPosition
        return if Math.Abs(position.X - start.X) >= 8.0 || Math.Abs(position.Y - start.Y) >= 8.0 {
            GestureDecision.Accept
        } else {
            GestureDecision.Pending
        }
    }

    internal override func NextDeadlineSeconds() float64 -> deadline

    internal override func Notify(phase GesturePhase, reason GestureCancelReason, owner Cell?) {
        recognizer.Phases.Add(phase)
        if phase == GesturePhase.Canceled || phase == GesturePhase.Completed {
            deadline = Double.PositiveInfinity
        }
        if phase == GesturePhase.Started {
            CallbackDispatch.Invoke(recognizer.Started, owner)
        }
        if phase == GesturePhase.Changed {
            CallbackDispatch.Invoke(recognizer.Changed, owner)
        }
    }
}

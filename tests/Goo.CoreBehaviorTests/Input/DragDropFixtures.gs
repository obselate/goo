package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices
import Xunit

public class DragDropFixtures {
    @Fact
    public func StationaryDragHoverDoesNotRedispatchChanged() -> UiTestThread.Run(
        () -> {
            let cell = DragHoverCell()
            let window = Window{Root: cell, Size: LayoutSize(160, 50)}.Open()
            try {
                window.UpdateTree()
                let input = window.InputForTest
                input.QueuePointerPress(10.0F, 10.0F)
                input.QueuePointerMove(90.0F, 10.0F)
                window.PumpScheduled(0.01)
                window.PumpScheduled(0.01)
                let queries = cell.Queries
                for _ in 0 ... 16 {
                    window.PumpScheduled(0.01)
                }
                Assert.Equal(1, cell.Events.Count)
                Assert.Equal(DragEventKind.Enter, cell.Events[0].Kind)
                Assert.Equal(queries, cell.Queries)

                input.QueuePointerMove(95.0F, 10.0F)
                input.QueuePointerMove(95.0F, 10.0F)
                window.PumpScheduled(0.01)
                Assert.Equal(2, cell.Events.Count)
                Assert.Equal(DragEventKind.Move, cell.Events[1].Kind)
                Assert.Equal(15.0, cell.Events[1].Position.X)

                cell.TargetLeft = 85
                cell.RequestRebuild()
                window.PumpScheduled(0.01)
                Assert.Equal(3, cell.Events.Count)
                Assert.Equal(DragEventKind.Move, cell.Events[2].Kind)
                Assert.Equal(10.0, cell.Events[2].Position.X)

                cell.Effect = DragEffect.Copy
                cell.RequestRebuild()
                window.PumpScheduled(0.01)
                Assert.Equal(4, cell.Events.Count)
                Assert.Equal(DragEventKind.Move, cell.Events[3].Kind)
                Assert.Equal(DragEffect.Copy, cell.Events[3].Effect)

                input.QueuePointerMove(140.0F, 10.0F)
                window.PumpScheduled(0.01)
                Assert.Equal(5, cell.Events.Count)
                Assert.Equal(DragEventKind.Leave, cell.Events[4].Kind)
                input.QueuePointerRelease(140.0F, 10.0F)
                window.PumpScheduled(0.01)
                Assert.Equal(5, cell.Events.Count)
            } finally {
                window.Close()
            }
        }
    )

    @Fact
    public func ThresholdNegotiationTargetingAndClickContract() -> UiTestThread.Check(
        check_ThresholdNegotiationTargetingAndClickContract
    )

    private func check_ThresholdNegotiationTargetingAndClickContract() bool {
        let events = List[string]()
        var clicks int32
        var preventDrop bool
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container(){
                .Width: 240,
                .Height: 80,
                Container{
                    Key: "source",
                    Position: PositionType.Absolute,
                    Width: 40,
                    Height: 40,
                    OnClick: () -> {
                        clicks++
                    },
                    OnPointerUp: (e PointerEvent) -> {
                        if preventDrop {
                            e.PreventDefault()
                        }
                    },
                    DragSource: DragSource(
                        (e DragStartEvent) -> {
                            events.Add("create:" + int32(e.Position.X).ToString())
                            return DragData("payload", DragEffect.Copy | DragEffect.Move)
                        },
                        (e DragEndEvent) -> events.Add(
                            "end:" + e.Kind.ToString()
                            + ":" + e.Effect.ToString()
                        )
                    ),
                },
                Container(){
                    .Key: "target",
                    .Position: PositionType.Absolute,
                    .Width: 40,
                    .Height: 40,
                    .OverflowX: Overflow.Hidden,
                    .Transform: Transform{TranslateX: 100, Scale: 2},
                    .TransformOriginX: Length.Percent(0),
                    .TransformOriginY: Length.Percent(0),
                    .DropTarget: DropTarget(
                        (e DragEvent) -> {
                            events.Add("query:" + int32(e.Position.X).ToString())
                            return e.Modifiers.HasCtrl ? DragEffect.Copy : DragEffect.Move
                        },
                        (e DragEvent) -> events.Add(e.Kind.ToString() + ":" + e.Effect.ToString())
                    ),
                    Container{Width: 40, Height: 40, DropTarget: DropTarget((e DragEvent) -> DragEffect.None),},
                },
            }
        )
        Layout().Calculate(root, 240.0F, 80.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)

        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(17.0F, 10.0F)
        input.QueuePointerRelease(17.0F, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
        if clicks != 1 || events.Count != 0 {
            return false
        }

        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(18.0F, 10.0F)
        input.QueuePointerMove(120.0F, 10.0F)
        input.Drain(root, resolver, 1.0, nil)
        input.QueueKeyPress(Key.ControlLeft, KeyModifiers.Ctrl)
        input.Drain(root, resolver, 1.0, nil)
        input.QueuePointerRelease(120.0F, 10.0F, PointerButton.Primary, KeyModifiers.Ctrl)
        input.Drain(root, resolver, 1.0, nil)

        let expected = []string{
            "create:18",
            "query:10",
            "Enter:Move",
            "query:10",
            "Move:Copy",
            "query:10",
            "Drop:Copy",
            "end:Dropped:Copy",
        }
        if clicks != 1 || events.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if events[i] != expected[i] {
                return false
            }
        }
        events.Clear()
        preventDrop = true
        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(120.0F, 10.0F)
        input.QueuePointerRelease(120.0F, 10.0F)
        input.Drain(root, resolver, 2.0, nil)
        if events.Count != 5 || events[3] != "Leave:None" || events[4] != "end:Canceled:None" {
            return false
        }
        events.Clear()
        preventDrop = false
        root.Children[1].Children[0].FocusScopeBoundary = true
        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(120.0F, 10.0F)
        input.QueuePointerRelease(120.0F, 10.0F)
        input.Drain(root, resolver, 3.0, nil)
        return events.Count == 2 && events[1] == "end:Canceled:None" && clicks == 1
    }

    @Fact
    public func DragStartDistanceSettingAndTouchContract() -> UiTestThread.Check(
        check_DragStartDistanceSettingAndTouchContract
    )

    private func check_DragStartDistanceSettingAndTouchContract() bool {
        var started int32
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container(){
                .Width: 240,
                .Height: 80,
                Container{
                    Width: 100,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> {
                            started++
                            return DragData("payload", DragEffect.Copy)
                        }
                    ),
                },
            }
        )
        Layout().Calculate(root, 240.0F, 80.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)

        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(17.0F, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
        if started != 0 {
            return false
        }
        input.QueuePointerMove(16.0F, 16.0F)
        input.Drain(root, resolver, 0.0, nil)
        if started != 1 {
            return false
        }
        input.QueuePointerRelease(16.0F, 16.0F)
        input.Drain(root, resolver, 0.0, nil)

        input.SetDragStartDistance(20.0F)
        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(24.0F, 24.0F)
        input.Drain(root, resolver, 1.0, nil)
        if started != 1 {
            return false
        }
        input.QueuePointerMove(25.0F, 25.0F)
        input.Drain(root, resolver, 1.0, nil)
        if started != 2 {
            return false
        }
        input.QueuePointerRelease(25.0F, 25.0F)
        input.Drain(root, resolver, 1.0, nil)

        input.QueuePointerPress(7, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
        input.QueuePointerMove(7, PointerDevice.Touch, 12.0F, 12.0F, KeyModifiers{})
        input.Drain(root, resolver, 2.0, nil)
        if started != 2 {
            return false
        }
        input.QueuePointerMove(7, PointerDevice.Touch, 13.0F, 13.0F, KeyModifiers{})
        input.Drain(root, resolver, 2.0, nil)
        return started == 3
    }

    @Fact
    public func SlippedDoubleClickStillClicksContract() -> UiTestThread.Check(
        check_SlippedDoubleClickStillClicksContract
    )

    private func check_SlippedDoubleClickStillClicksContract() bool {
        var clicks int32
        var started int32
        var count int32
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container(){
                .Width: 240,
                .Height: 80,
                Container{
                    Width: 100,
                    Height: 40,
                    OnClick: () -> {
                        clicks++
                    },
                    OnPointerDown: (e PointerEvent) -> {
                        count = e.ClickCount
                    },
                    DragSource: DragSource(
                        (e DragStartEvent) -> {
                            started++
                            return DragData("payload", DragEffect.Copy)
                        }
                    ),
                },
            }
        )
        Layout().Calculate(root, 240.0F, 80.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)

        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerRelease(10.0F, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
        input.QueuePointerPress(10.0F, 10.0F)
        input.QueuePointerMove(16.0F, 12.0F)
        input.QueuePointerRelease(16.0F, 12.0F)
        input.Drain(root, resolver, 0.1, nil)
        return clicks == 2 && started == 0 && count == 2
    }

    @Fact
    public func CancellationContactAndCleanupContract() -> UiTestThread.Check(
        check_CancellationContactAndCleanupContract
    )

    private func check_CancellationContactAndCleanupContract() bool {
        let events = List[string]()
        let reconciler = Reconciler{Res: Resolver{}}
        let root = reconciler.Mount(
            Container(){
                .Width: 200,
                .Height: 60,
                .DropTarget: DropTarget(
                    (e DragEvent) -> DragEffect.Move,
                    (e DragEvent) -> events.Add(e.Kind.ToString())
                ),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> {
                            events.Add("create:" + e.PointerId.ToString())
                            return DragData(events, DragEffect.Move)
                        },
                        (e DragEndEvent) -> events.Add("end:" + e.Kind.ToString())
                    ),
                },
            }
        )
        Layout().Calculate(root, 200.0F, 60.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)

        input.QueuePointerPress(41, PointerDevice.Touch, 10.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
        input.QueuePointerMove(41, PointerDevice.Touch, 15.0F, 10.0F, KeyModifiers{})
        input.QueuePointerPress(52, PointerDevice.Touch, 80.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
        input.QueuePointerCancel(52, PointerDevice.Touch)
        input.Drain(root, resolver, 0.0, nil)
        if events.Count != 2 || events[0] != "create:41" || events[1] != "Enter" {
            return false
        }

        input.QueueKeyPress(Key.Escape, KeyModifiers{})
        input.Drain(root, resolver, 0.0, nil)
        if events.Count != 2 {
            return false
        }
        input.CancelDrag(root, resolver)
        if events.Count != 4 || events[2] != "Leave" || events[3] != "end:Canceled" {
            return false
        }
        input.QueuePointerRelease(41, PointerDevice.Touch, 15.0F, 10.0F, PointerButton.Primary, KeyModifiers{})
        input.Drain(root, resolver, 1.0, nil)
        return events.Count == 4
    }

    @Fact
    public func RemovalDisableAndResetContract() -> UiTestThread.Check(check_RemovalDisableAndResetContract)

    private func check_RemovalDisableAndResetContract() bool {
        var endCount int32
        var leaveCount int32
        let source = Container{
            Key: "source",
            Position: PositionType.Absolute,
            Width: 40,
            Height: 40,
            DragSource: DragSource(
                (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                (e DragEndEvent) -> endCount++
            ),
        }
        let target = Container{
            Key: "target",
            Position: PositionType.Absolute,
            Left: 80,
            Width: 40,
            Height: 40,
            DropTarget: DropTarget(
                (e DragEvent) -> DragEffect.Move,
                (e DragEvent) -> {
                    if e.Kind == DragEventKind.Leave {
                        leaveCount++
                    }
                }
            ),
        }
        let root = Reconciler{Res: Resolver{}}.Mount(Container(){.Width: 160, .Height: 50, source, target,})
        Layout().Calculate(root, 160.0F, 50.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)

        beginDrag(input, root, resolver, 10.0F, 90.0F)
        root.Children[1].Parent = nil
        root.Children.RemoveAt(1)
        input.AfterTreeUpdated(root, resolver, true)
        input.QueuePointerRelease(90.0F, 10.0F)
        input.Drain(root, resolver, 1.0, nil)
        if endCount != 1 || leaveCount != 0 {
            return false
        }

        let disableRoot = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget(
                    (e DragEvent) -> DragEffect.Move,
                    (e DragEvent) -> {
                        if e.Kind == DragEventKind.Leave {
                            leaveCount++
                        }
                    }
                ),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                        (e DragEndEvent) -> endCount++
                    ),
                },
            }
        )
        Layout().Calculate(disableRoot, 160.0F, 50.0F)
        let disableInput = InputCoordinator()
        disableInput.AfterTreeUpdated(disableRoot, resolver, true)
        beginDrag(disableInput, disableRoot, resolver, 10.0F, 90.0F)
        disableRoot.Children[0].Disabled = true
        disableInput.AfterTreeUpdated(disableRoot, resolver, true)
        if endCount != 2 || leaveCount != 1 {
            return false
        }

        let resetRoot = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget(
                    (e DragEvent) -> DragEffect.Move,
                    (e DragEvent) -> {
                        if e.Kind == DragEventKind.Leave {
                            leaveCount++
                        }
                    }
                ),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                        (e DragEndEvent) -> endCount++
                    ),
                },
            }
        )
        Layout().Calculate(resetRoot, 160.0F, 50.0F)
        let resetInput = InputCoordinator()
        resetInput.AfterTreeUpdated(resetRoot, resolver, true)
        beginDrag(resetInput, resetRoot, resolver, 10.0F, 90.0F)
        resetInput.Reset(resetRoot, resolver)
        if endCount != 3 || leaveCount != 2 {
            return false
        }

        var detachedEndCount int32
        let detachedRoot = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget((e DragEvent) -> DragEffect.Move),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                        (e DragEndEvent) -> detachedEndCount++
                    ),
                },
            }
        )
        Layout().Calculate(detachedRoot, 160.0F, 50.0F)
        let detachedInput = InputCoordinator()
        detachedInput.AfterTreeUpdated(detachedRoot, resolver, true)
        beginDrag(detachedInput, detachedRoot, resolver, 10.0F, 90.0F)
        detachedRoot.Children[0].Parent = nil
        detachedRoot.Children.RemoveAt(0)
        detachedInput.AfterTreeUpdated(detachedRoot, resolver, true)
        detachedInput.QueuePointerRelease(90.0F, 10.0F)
        detachedInput.Drain(detachedRoot, resolver, 1.0, nil)
        return detachedEndCount == 0
    }

    @Fact
    public func CallbackFailureTerminatesAndDoesNotRetry() -> UiTestThread.Check(
        check_CallbackFailureTerminatesAndDoesNotRetry
    )

    private func check_CallbackFailureTerminatesAndDoesNotRetry() bool {
        var queryCount int32
        var endCount int32
        var throwQuery bool
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget(
                    (e DragEvent) -> {
                        queryCount++
                        if throwQuery {
                            throw InvalidOperationException("drag query")
                        }
                        return DragEffect.Move
                    }
                ),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                        (e DragEndEvent) -> {
                            endCount++
                            throw InvalidOperationException("drag end")
                        }
                    ),
                },
            }
        )
        Layout().Calculate(root, 160.0F, 50.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)
        beginDrag(input, root, resolver, 10.0F, 60.0F)
        throwQuery = true
        var threw = false
        try {
            input.QueueKeyPress(Key.ControlLeft, KeyModifiers.Ctrl)
            input.Drain(root, resolver, 0.0, nil)
        } catch (error InvalidOperationException) {
            threw = error.Message == "drag query"
        }
        let afterFailure = queryCount
        input.QueueKeyPress(Key.ShiftLeft, KeyModifiers.Shift)
        input.QueuePointerRelease(60.0F, 10.0F)
        input.Drain(root, resolver, 1.0, nil)
        if !threw || endCount != 1 || queryCount != afterFailure {
            return false
        }

        var throwMove bool
        var moveEndCount int32
        var callbackInput InputCoordinator?
        var callbackRoot Node?
        let callbackResolver = Resolver{}
        let mountedCallbackRoot = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget((e DragEvent) -> DragEffect.Move),
                .OnPointerMove: (e PointerEvent) -> {
                    if throwMove {
                        if let coordinator = callbackInput {
                            if let tree = callbackRoot {
                                coordinator.Reset(tree, callbackResolver)
                            }
                        }
                        throwAfterDragReset()
                    }
                },
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                        (e DragEndEvent) -> moveEndCount++
                    ),
                },
            }
        )
        callbackRoot = mountedCallbackRoot
        Layout().Calculate(mountedCallbackRoot, 160.0F, 50.0F)
        let mountedCallbackInput = InputCoordinator()
        callbackInput = mountedCallbackInput
        mountedCallbackInput.AfterTreeUpdated(mountedCallbackRoot, callbackResolver, true)
        beginDrag(mountedCallbackInput, mountedCallbackRoot, callbackResolver, 10.0F, 60.0F)
        throwMove = true
        mountedCallbackInput.QueuePointerMove(70.0F, 10.0F)
        var stackPreserved bool
        try {
            mountedCallbackInput.Drain(mountedCallbackRoot, callbackResolver, 2.0, nil)
        } catch (error InvalidOperationException) {
            if let stack = error.StackTrace {
                stackPreserved = error.Message == "drag move" && stack.Contains("throwAfterDragReset")
            }
        }
        mountedCallbackInput.QueuePointerRelease(70.0F, 10.0F)
        mountedCallbackInput.Drain(mountedCallbackRoot, callbackResolver, 3.0, nil)
        return stackPreserved && moveEndCount == 1
    }

    @Fact
    public func DropMutationAndPayloadOwnershipContract() -> UiTestThread.Check(
        check_DropMutationAndPayloadOwnershipContract
    )

    private func check_DropMutationAndPayloadOwnershipContract() bool {
        DragDropDisposable.DisposeCount = 0
        var dropCount int32
        var droppedEndCount int32
        var rootValue Node?
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                        (e DragEndEvent) -> {
                            if e.Kind == DragEndKind.Dropped {
                                droppedEndCount++
                            }
                        }
                    ),
                },
                Container{
                    Position: PositionType.Absolute,
                    Left: 80,
                    Width: 40,
                    Height: 40,
                    DropTarget: DropTarget(
                        (e DragEvent) -> DragEffect.Move,
                        (e DragEvent) -> {
                            if e.Kind == DragEventKind.Drop {
                                dropCount++
                                if let value = rootValue {
                                    value.Children.RemoveAt(1)
                                }
                            }
                        }
                    ),
                },
            }
        )
        rootValue = root
        Layout().Calculate(root, 160.0F, 50.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)
        beginDrag(input, root, resolver, 10.0F, 90.0F)
        input.QueuePointerRelease(90.0F, 10.0F)
        input.Drain(root, resolver, 1.0, nil)
        if dropCount != 1 || droppedEndCount != 1 {
            return false
        }

        return payloadReleases(false) && payloadReleases(true)
        && DragDropDisposable.DisposeCount == 0
    }

    @Fact
    public func ArbitrationReentrantResetAndCaptureCleanupContract() -> UiTestThread.Check(
        check_ArbitrationReentrantResetAndCaptureCleanupContract
    )

    private func check_ArbitrationReentrantResetAndCaptureCleanupContract() bool {
        var preventedCreates int32
        let preventedRoot = Reconciler{Res: Resolver{}}.Mount(
            Container{
                Width: 100,
                Height: 50,
                OnPointerDown: (e PointerEvent) -> e.PreventDefault(),
                DragSource: DragSource(
                    (e DragStartEvent) -> {
                        preventedCreates++
                        return DragData("prevented", DragEffect.Move)
                    }
                ),
            }
        )
        Layout().Calculate(preventedRoot, 100.0F, 50.0F)
        let resolver = Resolver{}
        let preventedInput = InputCoordinator()
        preventedInput.AfterTreeUpdated(preventedRoot, resolver, true)
        preventedInput.QueuePointerPress(10.0F, 10.0F)
        preventedInput.QueuePointerMove(20.0F, 10.0F)
        preventedInput.QueuePointerRelease(20.0F, 10.0F)
        preventedInput.Drain(preventedRoot, resolver, 0.0, nil)
        if preventedCreates != 0 {
            return false
        }

        for automatic in[]bool{false, true} {
            var capturedCreates int32
            var samples int32
            let source = DragSource(
                (e DragStartEvent) -> {
                    capturedCreates++
                    return DragData("captured", DragEffect.Move)
                }
            )
            let captured = automatic
            ? Container{
                Width: 100,
                Height: 50,
                DragSource: source,
                OnPointerDrag: (_ PointerDragEvent) -> {
                    samples++
                }
            }
            : Container{Width: 100, Height: 50, DragSource: source, OnPointerDown: (e PointerEvent) -> e.Capture()}
            let capturedRoot = Reconciler{Res: Resolver{}}.Mount(captured)
            Layout().Calculate(capturedRoot, 100.0F, 50.0F)
            let capturedInput = InputCoordinator()
            capturedInput.AfterTreeUpdated(capturedRoot, resolver, true)
            capturedInput.QueuePointerPress(10.0F, 10.0F)
            capturedInput.QueuePointerMove(20.0F, 10.0F)
            capturedInput.QueuePointerRelease(20.0F, 10.0F)
            capturedInput.Drain(capturedRoot, resolver, 0.0, nil)
            if capturedCreates != 0 || automatic && samples != 2 {
                return false
            }
        }

        var captureAfterStart bool
        var capturedMoves int32
        var normalMoves int32
        var captureEnds int32
        let cleanupRoot = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 200,
                .Height: 50,
                .DropTarget: DropTarget((e DragEvent) -> DragEffect.Move),
                .OnPointerMove: (e PointerEvent) -> {
                    if captureAfterStart {
                        capturedMoves++
                        e.Capture()
                    }
                },
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> {
                            captureAfterStart = true
                            return DragData("cleanup", DragEffect.Move)
                        },
                        (e DragEndEvent) -> captureEnds++
                    ),
                },
                Container{
                    Position: PositionType.Absolute,
                    Left: 100,
                    Width: 40,
                    Height: 40,
                    OnPointerMove: (e PointerEvent) -> normalMoves++,
                },
            }
        )
        Layout().Calculate(cleanupRoot, 200.0F, 50.0F)
        let cleanupInput = InputCoordinator()
        cleanupInput.AfterTreeUpdated(cleanupRoot, resolver, true)
        cleanupInput.QueuePointerPress(10.0F, 10.0F)
        cleanupInput.QueuePointerMove(18.0F, 10.0F)
        cleanupInput.Drain(cleanupRoot, resolver, 0.0, nil)
        cleanupInput.QueuePointerMove(80.0F, 10.0F)
        cleanupInput.Drain(cleanupRoot, resolver, 1.0, nil)
        cleanupInput.CancelDrag(cleanupRoot, resolver)
        captureAfterStart = false
        cleanupInput.QueuePointerMove(110.0F, 10.0F)
        cleanupInput.Drain(cleanupRoot, resolver, 2.0, nil)
        if capturedMoves != 1 || captureEnds != 1 || normalMoves != 1 {
            return false
        }

        var queryCount int32
        var resetEnds int32
        var reentrantRoot Node?
        var reentrantInput InputCoordinator?
        let mountedReentrant = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget(
                    (e DragEvent) -> {
                        queryCount++
                        if let coordinator = reentrantInput {
                            coordinator.Reset(reentrantRoot, resolver)
                        }
                        return DragEffect.Move
                    }
                ),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("reset", DragEffect.Move),
                        (e DragEndEvent) -> resetEnds++
                    ),
                },
            }
        )
        reentrantRoot = mountedReentrant
        reentrantInput = InputCoordinator()
        Layout().Calculate(mountedReentrant, 160.0F, 50.0F)
        let coordinator = reentrantInput
        coordinator.AfterTreeUpdated(mountedReentrant, resolver, true)
        beginDrag(coordinator, mountedReentrant, resolver, 10.0F, 80.0F)
        coordinator.QueuePointerRelease(80.0F, 10.0F)
        coordinator.Drain(mountedReentrant, resolver, 1.0, nil)
        return queryCount == 1 && resetEnds == 1
    }

    @Fact
    public func DescriptorReplacementRequeriesStationarySession() -> UiTestThread.Check(
        check_DescriptorReplacementRequeriesStationarySession
    )

    private func check_DescriptorReplacementRequeriesStationarySession() bool {
        var firstQueries int32
        var secondQueries int32
        var firstEnds int32
        var secondEnds int32
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        var root = reconciler.Mount(
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget(
                    (e DragEvent) -> {
                        firstQueries++
                        return DragEffect.Move
                    }
                ),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("payload", DragEffect.Move),
                        (e DragEndEvent) -> firstEnds++
                    ),
                },
            }
        )
        Layout().Calculate(root, 160.0F, 50.0F)
        let input = InputCoordinator()
        input.AfterTreeUpdated(root, resolver, true)
        beginDrag(input, root, resolver, 10.0F, 90.0F)
        let firstBeforeDiff = firstQueries

        let diff = Reconciler{Res: resolver}
        root = diff.Diff(
            root,
            Container(){
                .Width: 160,
                .Height: 50,
                .DropTarget: DropTarget(
                    (e DragEvent) -> {
                        secondQueries++
                        return DragEffect.Move
                    }
                ),
                Container{
                    Width: 40,
                    Height: 40,
                    DragSource: DragSource(
                        (e DragStartEvent) -> DragData("replacement", DragEffect.Move),
                        (e DragEndEvent) -> secondEnds++
                    ),
                },
            }
        )
        if (int32(diff.Effects) & int32(ReconcileEffects.Input)) == 0 {
            return false
        }
        input.AfterTreeUpdated(root, resolver, true)
        if firstQueries != firstBeforeDiff || secondQueries != 1 {
            return false
        }
        input.QueuePointerRelease(90.0F, 10.0F)
        input.Drain(root, resolver, 1.0, nil)
        return firstEnds == 0 && secondEnds == 1 && secondQueries == 2
    }

    private func beginDrag(input InputCoordinator, root Node, resolver Resolver, sourceX float32, targetX float32) {
        input.QueuePointerPress(sourceX, 10.0F)
        input.QueuePointerMove(sourceX + 8.0F, 10.0F)
        input.QueuePointerMove(targetX, 10.0F)
        input.Drain(root, resolver, 0.0, nil)
    }

    @MethodImpl(MethodImplOptions.NoInlining)
    private func throwAfterDragReset() {
        throw InvalidOperationException("drag move")
    }

    private func createPayloadCase() DragDropPayloadCase {
        let payload = DragDropDisposable()
        let factory = DragDropPayloadFactory{Value: payload}
        let weak = WeakReference(payload)
        let root = Reconciler{Res: Resolver{}}.Mount(
            Container(){
                .Width: 120,
                .Height: 50,
                .DropTarget: DropTarget((e DragEvent) -> DragEffect.Move),
                Container{Width: 40, Height: 40, DragSource: DragSource((e DragStartEvent) -> factory.Create()),},
            }
        )
        Layout().Calculate(root, 120.0F, 50.0F)
        let input = InputCoordinator()
        let resolver = Resolver{}
        input.AfterTreeUpdated(root, resolver, true)
        beginDrag(input, root, resolver, 10.0F, 80.0F)
        factory.Value = nil
        return DragDropPayloadCase(root, input, resolver, weak)
    }

    private func payloadReleases(drop bool) bool {
        let value = createPayloadCase()
        GC.Collect()
        GC.WaitForPendingFinalizers()
        GC.Collect()
        if !value.Weak.IsAlive {
            return false
        }
        if drop {
            value.Input.QueuePointerRelease(80.0F, 10.0F)
            value.Input.Drain(value.Root, value.Resolver, 1.0, nil)
        } else {
            value.Input.CancelDrag(value.Root, value.Resolver)
        }
        GC.Collect()
        GC.WaitForPendingFinalizers()
        GC.Collect()
        let released = !value.Weak.IsAlive && DragDropDisposable.DisposeCount == 0
        GC.KeepAlive(value.Input)
        GC.KeepAlive(value.Root)
        return released
    }
}

internal class DragHoverCell : Cell {
    internal let Events List[DragEvent] = List[DragEvent]()
    internal var Queries int32
    internal var TargetLeft Length = 80
    internal var Effect DragEffect = DragEffect.Move

    protected override func Build() Blob ->
    Container(){
        Container{
            Width: 40,
            Height: 40,
            DragSource: DragSource(_ -> DragData("payload", DragEffect.Copy | DragEffect.Move)),
        },
        Container{
            Position: PositionType.Absolute,
            Left: TargetLeft,
            Width: 40,
            Height: 40,
            DropTarget: DropTarget(
                (_ DragEvent) -> {
                    Queries++
                    return Effect
                },
                (event DragEvent) -> Events.Add(event)
            ),
        },
    }
}

internal class DragDropPayloadFactory {
    internal var Value DragDropDisposable?

    internal func Create() DragData? {
        guard let value = Value else {
            return nil
        }
        return DragData(value, DragEffect.Move)
    }
}

internal class DragDropPayloadCase {
    internal let Root Node
    internal let Input InputCoordinator
    internal let Resolver Resolver
    internal let Weak WeakReference

    internal init(root Node, input InputCoordinator, resolver Resolver, weak WeakReference) {
        Root = root
        Input = input
        Resolver = resolver
        Weak = weak
    }
}

internal sealed class DragDropDisposable : IDisposable {
    shared {
        internal var DisposeCount int32
    }
    func Dispose() {
        DisposeCount++
    }
}

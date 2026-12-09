package Goo

import System
import System.Collections.Generic
import Xunit

public class ClickSequenceFixtures {
    @Fact
    public func DragRegionIgnoresFocusableAncestorsButPreservesControls() -> UiTestThread.Check(
        check_DragRegionIgnoresFocusableAncestorsButPreservesControls
    )

    private func check_DragRegionIgnoresFocusableAncestorsButPreservesControls() bool {
        let window = Window{Root: DragRegionHitCell{}, Size: LayoutSize(300, 90), Decorated: false, Resizable: false}
        window.UpdateTree()
        return window.hitTest(10, 30) == WindowHitResult.Draggable
        && window.hitTest(110, 30) == WindowHitResult.Normal
        && window.hitTest(210, 30) == WindowHitResult.Normal
        && window.hitTest(10, 75) == WindowHitResult.Normal
    }

    @Fact
    public func EdgeScrollbarTakesUndecoratedResizeBand() -> UiTestThread.Check(
        check_EdgeScrollbarTakesUndecoratedResizeBand
    )

    private func check_EdgeScrollbarTakesUndecoratedResizeBand() bool {
        let window = Window{Root: EdgeScrollbarCell{}, Size: LayoutSize(200, 100), Decorated: false, Resizable: true}
        window.UpdateTree()
        return window.hitTest(196, 50) == WindowHitResult.Normal
        && window.hitTest(4, 50) == WindowHitResult.Left
        && window.hitTest(100, 92) == WindowHitResult.Bottom
        && window.hitTest(196, 96) == WindowHitResult.BottomRight
        && window.hitTest(186, 96) == WindowHitResult.BottomRight
        && window.hitTest(4, 30) == WindowHitResult.Normal
        && window.hitTest(20, 4) == WindowHitResult.Normal
        && window.hitTest(12, 4) == WindowHitResult.TopLeft
        && window.hitTest(4, 12) == WindowHitResult.TopLeft
    }

    @Fact
    public func RoutedInteractiveChildIsRelativeToEachHandler() -> UiTestThread.Check(
        check_RoutedInteractiveChildIsRelativeToEachHandler
    )

    private func check_RoutedInteractiveChildIsRelativeToEachHandler() bool {
        let parent = List[bool]()
        let child = List[bool]()
        let resolver = Resolver{}
        let input = InputCoordinator()
        let root = Reconciler{Res: resolver}.Mount(
            Container(){
                .Width: 300,
                .Height: 60,
                .FlexDirection: FlexDirection.Row,
                .OnPointerDown: (e PointerEvent) -> {
                    parent.Add(e.IsFromInteractiveChild)
                },
                Container(){.Width: 100, .Height: 60, Text{Content: "Title"},},
                Button(){
                    .Width: 100,
                    .Height: 60,
                    .OnClick: () -> { },
                    .OnPointerDown: (e PointerEvent) -> {
                        child.Add(e.IsFromInteractiveChild)
                    },
                    Text{Content: "Control"},
                },
                Container{
                    Width: 100,
                    Height: 60,
                    Focusable: true,
                    OnPointerDown: (e PointerEvent) -> {
                        child.Add(e.IsFromInteractiveChild)
                    }
                },
            }
        )
        Layout().Calculate(root, 300.0F, 60.0F)
        for i in 0 ... 3 {
            let x = 10.0F + float32(i) * 100.0F
            input.QueuePointerPress(x, 10.0F)
            input.QueuePointerRelease(x, 10.0F)
            input.Drain(root, resolver, float64(i), nil)
            if input.HitInfo(root, x, 10.0F).HasContent != (i > 0) {
                return false
            }
        }
        return parent.Count == 3 && !parent[0] && parent[1] && parent[2]
        && child.Count == 2 && !child[0] && !child[1]
    }

    @Fact
    public func GenericCountsRespectBoundariesTargetsButtonsAndCancellation() -> UiTestThread.Check(
        check_GenericCountsRespectBoundariesTargetsButtonsAndCancellation
    )

    private func check_GenericCountsRespectBoundariesTargetsButtonsAndCancellation() bool {
        let downs = List[int32]()
        let ups = List[int32]()
        var moveCount int32 = -1
        var cancelCount int32 = -1
        let resolver = Resolver{}
        let input = InputCoordinator()
        let root = Reconciler{Res: resolver}.Mount(
            Container(){
                .Width: 200,
                .Height: 60,
                .FlexDirection: FlexDirection.Row,
                Button(){
                    .Width: 100,
                    .Height: 60,
                    .OnPointerDown: (e PointerEvent) -> {
                        downs.Add(e.ClickCount)
                    },
                    .OnPointerUp: (e PointerEvent) -> {
                        ups.Add(e.ClickCount)
                    },
                    .OnPointerMove: (e PointerEvent) -> {
                        moveCount = e.ClickCount
                    },
                    .OnPointerCancel: (e PointerEvent) -> {
                        cancelCount = e.ClickCount
                    },
                    Text{Content: "First"},
                },
                Button{
                    Width: 100,
                    Height: 60,
                    OnPointerDown: (e PointerEvent) -> {
                        downs.Add(e.ClickCount)
                    },
                    OnPointerUp: (e PointerEvent) -> {
                        ups.Add(e.ClickCount)
                    },
                },
            }
        )
        Layout().Calculate(root, 200.0F, 60.0F)
        let click = (time float64, x float32, button PointerButton) -> {
            input.QueuePointerPress(x, 30.0F, button, KeyModifiers{})
            input.QueuePointerRelease(x, 30.0F, button, KeyModifiers{})
            input.Drain(root, resolver, time, nil)
        }
        for i in 0 ... 4 {
            click(float64(i) * 0.05, 10.0F, PointerButton.Primary)
        }
        if downs[0] != 1 || downs[1] != 2 || downs[2] != 3 || downs[3] != 3 {
            return false
        }
        for i in 0 ... 4 {
            if ups[i] != downs[i] {
                return false
            }
        }
        click(1.0, 10.0F, PointerButton.Primary)
        click(1.05, 14.0F, PointerButton.Primary)
        click(1.10, 14.0F, PointerButton.Secondary)
        if downs[4] != 1 || downs[5] != 1 || downs[6] != 1 {
            return false
        }
        click(2.0, 99.0F, PointerButton.Primary)
        click(2.05, 101.0F, PointerButton.Primary)
        if downs[7] != 1 || downs[8] != 1 {
            return false
        }
        click(3.0, 10.0F, PointerButton.Primary)
        input.QueuePointerMove(30.0F, 30.0F)
        input.QueuePointerMove(10.0F, 30.0F)
        input.Drain(root, resolver, 3.01, nil)
        click(3.05, 10.0F, PointerButton.Primary)
        if downs[10] != 1 || moveCount != 0 {
            return false
        }
        input.QueuePointerCancel(0, PointerDevice.Mouse)
        input.Drain(root, resolver, 3.06, nil)
        click(3.10, 10.0F, PointerButton.Primary)
        if downs[11] != 1 {
            return false
        }
        input.QueuePointerPress(10.0F, 30.0F, PointerButton.Primary, KeyModifiers{})
        input.QueuePointerCancel(0, PointerDevice.Mouse)
        input.Drain(root, resolver, 3.15, nil)
        click(3.20, 10.0F, PointerButton.Primary)
        if cancelCount != 0 || downs[13] != 1 {
            return false
        }
        input.Reset(root, resolver)
        click(0.0, 10.0F, PointerButton.Primary)
        click(0.4, 10.0F, PointerButton.Primary)
        return downs[14] == 1 && downs[15] == 1
    }

    @Fact
    public func TextSelectionUsesTheRoutedCountAndCaptureDoesNotCreateFalseClicks() -> UiTestThread.Check(
        check_TextSelectionUsesTheRoutedCountAndCaptureDoesNotCreateFalseClicks
    )

    private func check_TextSelectionUsesTheRoutedCountAndCaptureDoesNotCreateFalseClicks() bool {
        var count int32
        var up int32
        var capture bool
        let resolver = Resolver{}
        let input = InputCoordinator()
        let root = Reconciler{Res: resolver}.Mount(
            TextEntry{
                Width: 200,
                Height: 40,
                Value: "hello world",
                OnPointerDown: (e PointerEvent) -> {
                    count = e.ClickCount
                    if capture {
                        e.Capture()
                    }
                },
                OnPointerUp: (e PointerEvent) -> {
                    up = e.ClickCount
                },
            }
        )
        Layout().Calculate(root, 200.0F, 40.0F)
        for i in 0 ... 3 {
            input.QueuePointerPress(2.0F, 10.0F)
            input.QueuePointerRelease(2.0F, 10.0F)
            input.Drain(root, resolver, float64(i) * 0.05, nil)
            if count != i + 1 || up != count {
                return false
            }
            if i > 0 && (root.Anchor != 0 || root.Caret != (i == 2 ? 11 : 5)) {
                return false
            }
        }
        capture = true
        input.QueuePointerPress(2.0F, 10.0F)
        input.QueuePointerMove(250.0F, 10.0F)
        input.QueuePointerMove(2.0F, 10.0F)
        input.QueuePointerRelease(2.0F, 10.0F)
        input.Drain(root, resolver, 0.15, nil)
        input.QueuePointerPress(2.0F, 10.0F)
        input.Drain(root, resolver, 0.20, nil)
        if count != 1 {
            return false
        }
        input.QueuePointerCancel(0, PointerDevice.Mouse)
        input.Drain(root, resolver, 0.21, nil)
        input.QueuePointerPress(2.0F, 10.0F)
        input.Drain(root, resolver, 0.22, nil)
        return count == 1
    }

    @Fact
    public func TouchCountsArePerContactAndPenSequencesAreIndependent() -> UiTestThread.Check(
        check_TouchCountsArePerContactAndPenSequencesAreIndependent
    )

    private func check_TouchCountsArePerContactAndPenSequencesAreIndependent() bool {
        let counts = List[int32]()
        let resolver = Resolver{}
        let input = InputCoordinator()
        let root = Reconciler{Res: resolver}.Mount(
            Button{
                Width: 200,
                Height: 60,
                OnPointerDown: (e PointerEvent) -> {
                    counts.Add(e.ClickCount)
                },
            }
        )
        Layout().Calculate(root, 200.0F, 60.0F)
        for device in[]PointerDevice{PointerDevice.Touch, PointerDevice.Pen} {
            for i in 0 ... 2 {
                input.QueuePointerPress(42L, device, 10.0F, 10.0F, PointerButton.Primary, KeyModifiers{}, 1.0F)
                input.QueuePointerRelease(42L, device, 10.0F, 10.0F, PointerButton.Primary, KeyModifiers{}, 0.0F)
                input.Drain(root, resolver, float64(i) * 0.05, nil)
            }
        }
        return counts.Count == 4 && counts[0] == 1 && counts[1] == 1 && counts[2] == 1 && counts[3] == 2
    }

    @Fact
    public func PointerDragThresholdAndSuppressedClickContract() -> UiTestThread.Check(
        check_PointerDragThresholdAndSuppressedClickContract
    )

    private func check_PointerDragThresholdAndSuppressedClickContract() bool {
        var clicks int32
        let phases = List[GesturePhase]()
        let resolver = Resolver{}
        let reconciler = Reconciler{Res: resolver}
        let root = reconciler.Mount(
            Button{
                Width: 100,
                Height: 80,
                PointerDragThreshold: 8,
                PointerDragAxis: LayoutAxis.Horizontal,
                OnClick: () -> {
                    clicks++
                },
                OnPointerDrag: (e PointerDragEvent) -> {
                    phases.Add(e.Phase)
                },
            }
        )
        Layout().Calculate(root, 100.0F, 80.0F)
        let input = InputCoordinator()
        input.QueuePointerPress(20.0F, 20.0F)
        input.QueuePointerMove(20.0F, 30.0F)
        input.QueuePointerRelease(20.0F, 30.0F)
        input.Drain(root, resolver, 0.0, nil)
        if clicks != 1 || phases.Count != 0 {
            return false
        }
        input.QueuePointerPress(20.0F, 20.0F)
        input.QueuePointerMove(30.0F, 20.0F)
        input.QueuePointerRelease(30.0F, 20.0F)
        input.Drain(root, resolver, 1.0, nil)
        return clicks == 1 && phases.Count == 2
        && phases[0] == GesturePhase.Started && phases[1] == GesturePhase.Completed
    }

    @Fact
    public func PointerDragArbitratesChildClicksAndMovementContract() -> UiTestThread.Check(
        check_PointerDragArbitratesChildClicksAndMovementContract
    )

    private func check_PointerDragArbitratesChildClicksAndMovementContract() bool {
        for device in[]PointerDevice{PointerDevice.Mouse, PointerDevice.Pen, PointerDevice.Touch} {
            for threshold in[]float64{0, 8} {
                var clicks int32
                let events = List[PointerDragEvent]()
                let resolver = Resolver{}
                let root = Reconciler{Res: resolver}.Mount(
                    Container{
                        Width: 200,
                        Height: 80,
                        PointerDragThreshold: threshold,
                        OnPointerDrag: (e PointerDragEvent) -> events.Add(e),
                        Button{
                            Width: 100,
                            Height: 40,
                            OnClick: () -> {
                                clicks++
                            }
                        },
                    }
                )
                Layout().Calculate(root, 200.0F, 80.0F)
                let input = InputCoordinator()
                input.QueuePointerPress(42, device, 150, 20, PointerButton.Primary, KeyModifiers{})
                input.QueuePointerRelease(42, device, 150, 20, PointerButton.Primary, KeyModifiers{})
                input.Drain(root, resolver, 0, nil)
                if clicks != 0 || events.Count != 0 {
                    return false
                }
                for x in[]float32{20, 150} {
                    input.QueuePointerPress(42, device, x, 20, PointerButton.Primary, KeyModifiers{})
                    input.QueuePointerMove(42, device, x, 20, KeyModifiers{})
                    input.QueuePointerRelease(42, device, x, 20, PointerButton.Primary, KeyModifiers{})
                    input.Drain(root, resolver, 0, nil)
                    if clicks != 1 || events.Count != 0 {
                        return false
                    }
                }
                for x in[]float32{20, 150} {
                    input.QueuePointerPress(42, device, x, 20, PointerButton.Primary, KeyModifiers{})
                    let movement = float32(threshold == 0 ? 1 : threshold)
                    input.QueuePointerMove(42, device, x + movement, 20, KeyModifiers{})
                    input.QueuePointerRelease(42, device, x + movement, 20, PointerButton.Primary, KeyModifiers{})
                    input.Drain(root, resolver, 1, nil)
                    if clicks != 1 || events.Count != 2
                    || events[0].Phase != GesturePhase.Started || events[1].Phase != GesturePhase.Completed
                    || events[0].WindowPosition.X != float64(x + movement)
                    || events[0].Position.X != float64(x + movement)
                    || events[0].Translation.X != float64(movement)
                    || events[0].Delta.X != float64(movement) {
                        return false
                    }
                    events.Clear()
                }
            }
        }
        return true
    }
}

internal class DragRegionHitCell : Cell {
    protected override func Build() Blob -> Container{
        Width: 300,
        Height: 90,
        Focusable: true,
        Container{
            Height: 60,
            DragsWindow: true,
            FlexDirection: FlexDirection.Row,
            Container{Width: 100, Height: 60},
            Button{Width: 100, Height: 60, OnClick: () -> { }},
            Container{Width: 100, Height: 60, Focusable: true},
        },
    }
}

internal class EdgeScrollbarCell : Cell {
    protected override func Build() Blob -> Container{
        Width: 200,
        Height: 100,
        OverflowY: Overflow.Scroll,
        ScrollbarY: Scrollbar{Visibility: ScrollbarVisibility.Always, Thickness: 8, Inset: 0},
        Container{Width: 200, Height: 300, FlexShrink: 0, Button{Width: 40, Height: 40, OnClick: () -> { }}},
    }
}

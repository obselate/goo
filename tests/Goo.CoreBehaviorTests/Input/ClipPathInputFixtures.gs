package Goo

import System
import System.Collections.Generic
import Xunit

public class ClipPathInputFixtures {
    @Fact
    public func RoundedOverflowClipsDescendantHitsAtRest() -> UiTestThread.Check(
        check_RoundedOverflowClipsDescendantHitsAtRest
    )

    private func check_RoundedOverflowClipsDescendantHitsAtRest() bool {
        for overflow in[]Overflow{Overflow.Hidden, Overflow.Scroll, Overflow.Visible} {
            let root = Reconciler{Res: Resolver{}}.Mount(
                Container{
                    Width: 100,
                    Height: 100,
                    BorderRadius: 20,
                    Overflow: overflow,
                    Container{Width: 100, Height: 100, HitTestSelf: true}
                }
            )
            try {
                Layout().Calculate(root, 100.0F, 100.0F)
                let child = root.Children[0]
                let index = DiagnosticHitIndex(root)
                let chain = List[NodeMount](2)
                let expected = overflow == Overflow.Visible ? child : nil
                for x in[]float32{1.0F, 99.0F} {
                    for y in[]float32{1.0F, 99.0F} {
                        chain.Clear()
                        GooTestInternals.hitChainInto(root, x, y, chain)
                        if GooTestInternals.hitTopmost(root, x, y) != expected || index.Hit(x, y) != expected
                        || chain.Count != (expected == nil ? 0 : 2) {
                            throw InvalidOperationException(
                                "Rounded overflow $overflow accepts a clipped corner at $x,$y"
                            )
                        }
                    }
                }
                if GooTestInternals.hitTopmost(root, 50.0F, 50.0F) != child || index.Hit(50.0F, 50.0F) != child {
                    throw InvalidOperationException("Rounded overflow $overflow rejected the visible center")
                }
                let allocated = GC.GetAllocatedBytesForCurrentThread()
                for sample in 0 ... 50 {
                    GooTestInternals.hitTopmost(root, 1.0F, 1.0F)
                    index.Hit(1.0F, 1.0F)
                    chain.Clear()
                    GooTestInternals.hitChainInto(root, 1.0F, 1.0F, chain)
                }
                let bytes = GC.GetAllocatedBytesForCurrentThread() - allocated
                if bytes != 0L {
                    throw InvalidOperationException("Rounded overflow hit tests allocated $bytes bytes")
                }
            } finally {
                NodeLifecycle.DisposeTree(root)
            }
        }
        return true
    }

    @Fact
    public func NormalPointerAcquisitionRespectsClipPath() -> UiTestThread.Check(
        check_NormalPointerAcquisitionRespectsClipPath
    )

    private func check_NormalPointerAcquisitionRespectsClipPath() bool {
        let events = List[string]()
        let driver = InputFixtureDriver(ClipPathHitCell{Events: events}, 200, 100)
        guard let tree = driver.Window.Tree else {
            return false
        }
        guard let fallback = find(tree, "fallback") else {
            return false
        }
        guard let clipped = find(tree, "clipped") else {
            return false
        }
        if GooTestInternals.hitTopmost(tree, 90.0F, 25.0F) != fallback
        || GooTestInternals.hitTopmost(tree, 20.0F, 25.0F) != clipped {
            return false
        }

        driver.Move(90.0F, 25.0F)
        if !fallback.Hovered || clipped.Hovered {
            return false
        }
        driver.Input.QueuePointerPress(90.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueuePointerRelease(90.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueuePointerWheel(90.0F, 25.0F, 0.0F, 1.0F)
        driver.Drain()
        if !equal(events, []string{"move:fallback", "down:fallback", "click:fallback", "wheel:fallback"}) {
            return false
        }

        guard let current = driver.Window.Tree else {
            return false
        }
        guard let currentFallback = find(current, "fallback") else {
            return false
        }
        guard let currentClipped = find(current, "clipped") else {
            return false
        }
        events.Clear()
        driver.Move(20.0F, 25.0F)
        if !currentClipped.Hovered || currentFallback.Hovered {
            return false
        }
        driver.Input.QueuePointerPress(20.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueuePointerRelease(20.0F, 25.0F, PointerButton.Primary, KeyModifiers{})
        driver.Input.QueuePointerWheel(20.0F, 25.0F, 0.0F, 1.0F)
        driver.Drain()
        return equal(events, []string{"move:clipped", "down:clipped", "click:clipped", "wheel:clipped"})
    }

    @Fact
    public func NestedClipPathsIntersect() -> UiTestThread.Check(check_NestedClipPathsIntersect)

    private func check_NestedClipPathsIntersect() bool {
        let driver = InputFixtureDriver(ClipPathNestedCell{}, 200, 100)
        guard let tree = driver.Window.Tree else {
            return false
        }
        guard let fallback = find(tree, "fallback") else {
            return false
        }
        guard let clipped = find(tree, "clipped") else {
            return false
        }
        return GooTestInternals.hitTopmost(tree, 20.0F, 50.0F) == clipped
        && GooTestInternals.hitTopmost(tree, 60.0F, 50.0F) == fallback
        && GooTestInternals.hitTopmost(tree, 90.0F, 50.0F) == fallback
    }

    @Fact
    public func TransformedClipPathUsesMappedCoordinates() -> UiTestThread.Check(
        check_TransformedClipPathUsesMappedCoordinates
    )

    private func check_TransformedClipPathUsesMappedCoordinates() bool {
        let driver = InputFixtureDriver(ClipPathTransformCell{}, 200, 100)
        guard let tree = driver.Window.Tree else {
            return false
        }
        guard let fallback = find(tree, "fallback") else {
            return false
        }
        guard let clipped = find(tree, "clipped") else {
            return false
        }
        return GooTestInternals.hitTopmost(tree, 120.0F, 50.0F) == clipped
        && GooTestInternals.hitTopmost(tree, 170.0F, 50.0F) == fallback
    }

    @Fact
    public func CaptureContinuesOutsideClipUntilRelease() -> UiTestThread.Check(
        check_CaptureContinuesOutsideClipUntilRelease
    )

    private func check_CaptureContinuesOutsideClipUntilRelease() bool {
        let events = List[string]()
        let driver = InputFixtureDriver(ClipPathCaptureCell{Events: events}, 200, 100)
        driver.Input.QueuePointerPress(20.0F, 50.0F, PointerButton.Middle, KeyModifiers{})
        driver.Input.QueuePointerMove(90.0F, 50.0F)
        driver.Input.QueuePointerRelease(90.0F, 50.0F, PointerButton.Middle, KeyModifiers{})
        driver.Input.QueuePointerMove(90.0F, 50.0F)
        driver.Drain()
        return equal(events, []string{"down:clipped", "move:clipped", "up:clipped", "move:fallback"})
    }

    private func find(n Node, key string) Node? {
        if n.Key == key {
            return n
        }
        for child in n.Children {
            if let found = find(child, key) {
                return found
            }
        }
        return nil
    }

    private func equal(actual List[string], expected[]string) bool {
        if actual.Count != expected.Length {
            return false
        }
        for i in 0 ... expected.Length {
            if actual[i] != expected[i] {
                return false
            }
        }
        return true
    }
}

internal class ClipPathHitCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        clipPathFallback(Events),
        Container(){
            .Key: "clip",
            .Position: PositionType.Absolute,
            .Width: 100.0,
            .Height: 50.0,
            .ClipPath: leftHalf(),
            clipPathTarget(Events, 50.0),
        },
    }
}

internal class ClipPathNestedCell : Cell {
    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        Container{Key: "fallback", Position: PositionType.Absolute, Width: 200.0, Height: 100.0, HitTestSelf: true,},
        Container(){
            .Key: "outer",
            .Position: PositionType.Absolute,
            .Width: 100.0,
            .Height: 100.0,
            .ClipPath: leftThreeQuarters(),
            .HitTestSelf: false,
            Container(){
                .Key: "inner",
                .Position: PositionType.Absolute,
                .Width: 100.0,
                .Height: 100.0,
                .ClipPath: leftHalf(),
                .HitTestSelf: false,
                Container{
                    Key: "clipped",
                    Position: PositionType.Absolute,
                    Width: 100.0,
                    Height: 100.0,
                    HitTestSelf: true,
                },
            },
        },
    }
}

internal class ClipPathTransformCell : Cell {
    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        Container{Key: "fallback", Position: PositionType.Absolute, Width: 200.0, Height: 100.0, HitTestSelf: true,},
        Container(){
            .Key: "clip",
            .Position: PositionType.Absolute,
            .Width: 100.0,
            .Height: 100.0,
            .Transform: Transform{TranslateX: 100},
            .TransformOriginX: Length.Percent(0),
            .TransformOriginY: Length.Percent(0),
            .ClipPath: leftHalf(),
            .HitTestSelf: false,
            Container{Key: "clipped", Position: PositionType.Absolute, Width: 100.0, Height: 100.0, HitTestSelf: true,},
        },
    }
}

internal class ClipPathCaptureCell : Cell {
    internal prop Events List[string] {
        get;
        init;
    }

    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        clipPathFallback(Events),
        Container(){
            .Key: "clip",
            .Position: PositionType.Absolute,
            .Width: 100.0,
            .Height: 100.0,
            .ClipPath: leftHalf(),
            .HitTestSelf: false,
            Container{
                Key: "clipped",
                Position: PositionType.Absolute,
                Width: 100.0,
                Height: 100.0,
                OnPointerDown: (e PointerEvent) -> {
                    Events.Add("down:clipped")
                    e.Capture()
                },
                OnPointerMove: (e PointerEvent) -> {
                    Events.Add("move:clipped")
                },
                OnPointerUp: (e PointerEvent) -> {
                    Events.Add("up:clipped")
                },
            },
        },
    }
}

internal func clipPathFallback(events List[string]) Container -> Container{
    Key: "fallback",
    Position: PositionType.Absolute,
    Width: 200.0,
    Height: 100.0,
    OnClick: () -> {
        events.Add("click:fallback")
    },
    OnPointerDown: (e PointerEvent) -> {
        events.Add("down:fallback")
    },
    OnPointerMove: (e PointerEvent) -> {
        events.Add("move:fallback")
    },
    OnWheel: (e WheelEvent) -> {
        events.Add("wheel:fallback")
    },
}

internal func clipPathTarget(events List[string], height float64) Container -> Container{
    Key: "clipped",
    Position: PositionType.Absolute,
    Width: 100.0,
    Height: height,
    OnClick: () -> {
        events.Add("click:clipped")
    },
    OnPointerDown: (e PointerEvent) -> {
        events.Add("down:clipped")
    },
    OnPointerMove: (e PointerEvent) -> {
        events.Add("move:clipped")
    },
    OnWheel: (e WheelEvent) -> {
        events.Add("wheel:clipped")
    },
}

internal func leftHalf() VectorPath -> VectorPath.Parse("M 0 0 L 50 0 L 50 100 L 0 100 Z", 100.0, 100.0)

internal func leftThreeQuarters() VectorPath -> VectorPath.Parse("M 0 0 L 75 0 L 75 100 L 0 100 Z", 100.0, 100.0)

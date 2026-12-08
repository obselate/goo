import Goo
import Hexa.NET.SDL3
import System
import System.Diagnostics
import System.Threading
import Xunit

class WindowDisplayTests {
    @Fact
    func DisplayInventoryFullscreenRetargetAndClosedReopenRejection() -> UiTestThread.Run(() -> {
        let missingDisplay = WindowDisplayId{ NativeValue: uint32.MaxValue }
        let window = Window{
            Title: "Goo display test",
            Root: DisplayTestCell{},
            Size: LayoutSize(320, 200),
            InitiallyVisible: false,
        }
        Assert.Equal(WindowOperationResult.Closed, window.SetFullscreenDisplay(missingDisplay))
        var earlyChanges = 0
        var removedChanges = 0
        var lateChanges = 0
        let early Action = () -> { earlyChanges++ }
        let removed Action = () -> { removedChanges++ }
        window.DisplayChanged += early
        window.DisplayChanged += removed
        Assert.Equal(WindowOperationResult.Accepted, window.ApplyPlacement(WindowPlacement{
            Fields: WindowPlacementFields.NormalSize,
            NormalBounds: ElementRect{ Width: 420.0, Height: 260.0 },
        }).Status)
        window.Open()
        window.DisplayChanged -= removed
        window.DisplayChanged += () -> { lateChanges++ }
        try {
            Assert.Equal(420, window.NativeWidth)
            Assert.Equal(260, window.NativeHeight)
            let displays = window.GetDisplays()
            Assert.True(displays.Count > 0)
            let display = displays[0]
            Assert.NotEqual(0u, display.Id.NativeValue)
            Assert.True(display.Bounds.Width > 0.0 && display.Bounds.Height > 0.0 && display.ContentScale >= 0.0F)
            Assert.Equal(WindowOperationResult.Failed, window.SetFullscreenDisplay(missingDisplay))
            Assert.Equal(WindowState.Normal, window.State)
            Assert.Equal(WindowOperationResult.Accepted, window.Show())
            window.State = WindowState.Maximized
            let maxDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5L
            while Stopwatch.GetTimestamp() < maxDeadline {
                window.Pump(0.0)
                if window.CapturePlacement().Placement?.State == WindowState.Maximized { break }
                Thread.Sleep(1)
            }
            Assert.Equal(WindowState.Maximized, window.CapturePlacement().Placement?.State)

            var observedFullscreen = false
            window.StateChanged += (value WindowState) -> {
                if value == WindowState.Fullscreen { observedFullscreen = true }
            }
            let target = displays.Count > 1 ? displays[1] : display
            Assert.Equal(WindowOperationResult.Accepted, window.SetFullscreenDisplay(target.Id))
            Assert.Equal(WindowState.Fullscreen, window.State)
            Assert.Equal(WindowOperationResult.Accepted, window.Show())
            let targetId = target.Id.NativeValue
            let fsDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5L
            var nativeState WindowNativeDisplayStateForTest
            while Stopwatch.GetTimestamp() < fsDeadline {
                window.Pump(0.0)
                nativeState = window.NativeDisplayStateForTest()
                if observedFullscreen && nativeState.Fullscreen && nativeState.DisplayId == targetId { break }
                Thread.Sleep(1)
            }
            Assert.True(observedFullscreen && nativeState.Fullscreen)
            Assert.Equal(targetId, nativeState.DisplayId)
            if displays.Count > 1 {
                Assert.True(earlyChanges > 0 && lateChanges > 0 && removedChanges == 0)
            }
            let retarget = displays.Count > 1 ? display : target
            let retargetDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency
            while Stopwatch.GetTimestamp() < retargetDeadline {
                Assert.Equal(WindowOperationResult.Accepted, window.SetFullscreenDisplay(retarget.Id))
                window.Pump(0.0)
                nativeState = window.NativeDisplayStateForTest()
                Thread.Sleep(1)
            }
            Assert.True(nativeState.Fullscreen)
            Assert.Equal(WindowState.Fullscreen, window.State)
            Assert.Equal(WindowState.Fullscreen, window.CapturePlacement().Placement?.State)
        } finally {
            CloseWindow(window)
        }
        let ex = Assert.Throws[InvalidOperationException](() -> { let _ = window.Open() })
        Assert.Equal("A closed Window cannot be reopened. Create a new Window.", ex.Message)
        Assert.False(window.IsOpen)
    })

    @Fact
    func UndecoratedResizeHitTestConstraintsAndOutsideDragSuppression() -> UiTestThread.Run(() -> {
        let cell = UndecoratedHitTestCell{}
        let opened = Window{
            Title: "Goo undecorated hit-test",
            Size: LayoutSize(180, 140),
            VSync: false,
            Decorated: false,
            Resizable: true,
            Root: cell,
        }
        try {
            opened.Open()
            WindowReadbackTestFixture.ForceRender(opened, 0.0)
            WindowReadbackTestFixture.ForceRender(opened, 0.0166666666666667)
            Assert.Equal(SDLHitTestResult.ResizeRight,
                WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth + 2, opened.NativeHeight / 2))
            Assert.Equal(SDLHitTestResult.ResizeBottom,
                WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth / 2, opened.NativeHeight + 2))
            Assert.Equal(SDLHitTestResult.ResizeBottomright,
                WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth + 2, opened.NativeHeight + 2))
            Assert.Equal(SDLHitTestResult.ResizeTopleft, WindowReadbackTestFixture.NativeHitTest(opened, 2, 2))
            Assert.Equal(SDLHitTestResult.ResizeTopright, WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth - 2, 2))
            Assert.Equal(SDLHitTestResult.ResizeBottomleft, WindowReadbackTestFixture.NativeHitTest(opened, 2, opened.NativeHeight - 2))
            Assert.Equal(SDLHitTestResult.ResizeBottomright, WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth - 2, opened.NativeHeight - 2))

            if OperatingSystem.IsLinux() {
                Assert.True(WindowReadbackTestFixture.SetResizeConstraints(opened, WindowResizeConstraints.Left))
                Assert.Equal(SDLHitTestResult.ResizeTop, WindowReadbackTestFixture.NativeHitTest(opened, 2, 2))
                Assert.True(WindowReadbackTestFixture.SetResizeConstraints(opened, WindowResizeConstraints.Left | WindowResizeConstraints.Top))
                Assert.Equal(SDLHitTestResult.Normal, WindowReadbackTestFixture.NativeHitTest(opened, 2, 2))
                Assert.True(WindowReadbackTestFixture.SetResizeConstraints(opened, WindowResizeConstraints.None))
                Assert.Equal(SDLHitTestResult.ResizeTopleft, WindowReadbackTestFixture.NativeHitTest(opened, 2, 2))
            }
            Assert.Equal(SDLHitTestResult.Normal,
                WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth - 2, opened.NativeHeight / 2))

            // Held native pointer drag suppresses resize edges until primary release.
            let scrollerNode = cell.Scroller.AttachedNode()!!
            Assert.True(WindowReadbackTestFixture.VerticalScrollThumb(scrollerNode, out var initialThumb))
            let track = initialThumb.TrackBounds
            let thumb = initialThumb.Bounds
            let dragY = float64(track.Y + track.H - thumb.H * 0.5F)
            let cx = float64(thumb.X + thumb.W * 0.5F)
            let cy = float64(thumb.Y + thumb.H * 0.5F)
            let edgeY = opened.NativeHeight / 2
            WindowReadbackTestFixture.NativeMousePress(opened, cx, cy)
            Assert.Equal(SDLHitTestResult.Normal, WindowReadbackTestFixture.NativeHitTest(opened, -2, edgeY))
            WindowReadbackTestFixture.NativeMouseMove(opened, -20.0, dragY, PointerButtons.Primary)
            WindowReadbackTestFixture.ForceRender(opened, 0.0)
            Assert.True(WindowReadbackTestFixture.VerticalScrollThumb(scrollerNode, out var draggedThumb))
            let draggedY = draggedThumb.Bounds.Y
            Assert.True(draggedY > thumb.Y + 8.0F)
            WindowReadbackTestFixture.NativeMousePress(opened, -20.0, dragY, PointerButton.Secondary)
            WindowReadbackTestFixture.NativeMouseRelease(opened, -20.0, dragY, PointerButton.Secondary)
            WindowReadbackTestFixture.NativeMouseMove(opened, -20.0, cy, PointerButtons.Primary)
            WindowReadbackTestFixture.ForceRender(opened, 0.0)
            Assert.True(WindowReadbackTestFixture.VerticalScrollThumb(scrollerNode, out var returnedThumb))
            Assert.True(returnedThumb.Bounds.Y < draggedY - 4.0F)
            let releasedY = returnedThumb.Bounds.Y
            WindowReadbackTestFixture.NativeMouseRelease(opened, -20.0, cy)
            Assert.Equal(SDLHitTestResult.ResizeLeft, WindowReadbackTestFixture.NativeHitTest(opened, -2, edgeY))
            WindowReadbackTestFixture.NativeMouseMove(opened, cx, dragY, PointerButtons.None)
            WindowReadbackTestFixture.ForceRender(opened, 0.0)
            Assert.True(WindowReadbackTestFixture.VerticalScrollThumb(scrollerNode, out var afterReleaseThumb))
            Assert.Equal(releasedY, afterReleaseThumb.Bounds.Y)

            opened.Resizable = false
            Assert.Equal(SDLHitTestResult.Normal,
                WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth + 2, opened.NativeHeight / 2))
            opened.Resizable = true
            opened.State = WindowState.Maximized
            Assert.Equal(SDLHitTestResult.Normal,
                WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth + 2, opened.NativeHeight / 2))
            opened.State = WindowState.Fullscreen
            Assert.Equal(SDLHitTestResult.Normal,
                WindowReadbackTestFixture.NativeHitTest(opened, opened.NativeWidth + 2, opened.NativeHeight / 2))
            opened.State = WindowState.Normal
        } finally {
            CloseWindow(opened)
        }
    })

    private func CloseWindow(window Window) {
        window.RequestClose()
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5L
        while window.IsOpen && Stopwatch.GetTimestamp() < deadline {
            window.PumpScheduled(0.0)
            Thread.Sleep(1)
        }
        Assert.False(window.IsOpen)
    }
}

private class DisplayTestCell : Cell {
    protected override func Build() Blob -> Container{ Width: 100, Height: 100 }
}

private class UndecoratedHitTestCell : Cell {
    internal let Scroller ElementHandle = ElementHandle{}

    protected override func Build() Blob -> Container(){
        .Handle: Scroller,
        .Width: Length.Percent(100), .Height: Length.Percent(100), .Focusable: true,
        .BackgroundColor: Color.Rgb(12, 20, 32), .OverflowY: Overflow.Scroll,
        .ScrollbarY: Scrollbar{
            Visibility: ScrollbarVisibility.Always,
            Thickness: 12, HitThickness: 18, Inset: 8, MinThumbLength: 32, ReserveSpace: true,
            Radius: 6,
            TrackColor: Color.Rgb(176, 42, 74),
            ThumbColor: Color.Rgb(38, 224, 112),
        },
        Container{ Width: Length.Percent(100), Height: 420, FlexShrink: 0, BackgroundColor: Color.Rgb(28, 84, 180) },
    }
}

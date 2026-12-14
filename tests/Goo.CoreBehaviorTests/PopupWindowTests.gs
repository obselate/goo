import Goo
import System
import System.Diagnostics
import System.Threading
import Xunit

class PopupWindowTests {
    @Fact
    func NativePopupLifecycleScaleRepositionDismissAndModalOrdering() -> UiTestThread.Run(() -> {
        let ownerRoot = PopupTestCell{}
        let owner = Window{
            Title: "Goo native popup test",
            Root: ownerRoot,
            Size: LayoutSize(float64(320) / 1.5, float64(200) / 1.5),
            UiScale: 1.5F,
        }.Open()
        let root = PopupTestCell{ Percentage: 50 }
        using let popup = PopupWindow(owner, root, PopupKind.Tooltip)
        var dismissed = 0
        var dismissReason = PopupDismissReason.Programmatic
        popup.Dismissed += reason -> {
            dismissed++
            dismissReason = reason
        }
        try {
            PumpUntil(owner, nil, () -> owner.IsVisible)
            using let noInput = PopupWindow(owner, PopupTestCell{})
            if SdlRuntime.IsWayland {
                let denied = noInput.Open(ElementRect{ X: 20.0, Y: 20.0, Width: 20.0, Height: 20.0 }, LayoutSize(100, 80))
                Assert.Equal(PopupStatus.RequiresUserAction, denied.Status)
                Assert.False(noInput.IsOpen)
            }
            let result = popup.Open(ElementRect{ X: 190.0, Y: 110.0, Width: 20.0, Height: 20.0 }, maximum: LayoutSize(200, 160))
            Assert.Equal(PopupStatus.Opened, result.Status)
            if SdlRuntime.IsWayland {
                Assert.False(popup.HostedWindowForTest.SdlHostForTest()!!.PrepareFirstPresent())
            }
            WindowReadbackTestFixture.ForceRender(owner, 0.0, 15.0)
            PumpUntil(owner, popup, () -> root.AttachedWindow?.IsVisible == true)
            WindowReadbackTestFixture.ForceRender(root.AttachedWindow!!, 0.0, 15.0)
            Assert.Equal(150, popup.Metrics.NativeWidth)
            Assert.Equal(120, popup.Metrics.NativeHeight)
            Assert.True(popup.Metrics.FramebufferWidth > 0)
            Assert.False(popup.IsFocused)
            if !SdlRuntime.IsWayland {
                Assert.True(popup.HostedWindowForTest.X + popup.HostedWindowForTest.NativeWidth > owner.NativeWidth
                    || popup.HostedWindowForTest.Y + popup.HostedWindowForTest.NativeHeight > owner.NativeHeight)
            }
            root.AttachedWindow!!.UpdateTree()
            Assert.Equal(100.0, root.Handle.BorderBox.Width)
            Assert.Equal(80.0, root.Handle.BorderBox.Height)

            Assert.Equal(WindowOperationResult.Accepted,
                popup.UpdatePlacement(ElementRect{ X: 10.0, Y: 10.0, Width: 20.0, Height: 20.0 }, maximum: LayoutSize(240, 180)))
            WindowReadbackTestFixture.ForceRender(root.AttachedWindow!!, 0.0, 15.0)
            Assert.Equal(120.0, root.Handle.BorderBox.Width)
            Assert.Equal(90.0, root.Handle.BorderBox.Height)

            let childRoot = PopupTestCell{}
            using let child = PopupWindow(popup, childRoot, PopupKind.Tooltip)
            Assert.Equal(PopupStatus.Opened,
                child.Open(ElementRect{ X: 20.0, Y: 20.0, Width: 10.0, Height: 10.0 }, LayoutSize(60, 40),
                    placement: PortalPlacement.RightStart).Status)
            PumpUntil(owner, popup, () -> childRoot.AttachedWindow?.IsVisible == true, child)
            WindowReadbackTestFixture.ForceRender(childRoot.AttachedWindow!!, 0.0, 15.0)

            Assert.Equal(WindowOperationResult.Accepted, owner.Hide())
            PumpUntil(owner, popup, () -> !popup.IsOpen && !child.IsOpen, child)
            Assert.Equal(1, dismissed)
            Assert.Equal(PopupDismissReason.OwnerHidden, dismissReason)

            Assert.Equal(WindowOperationResult.Accepted, owner.Show())
            WindowReadbackTestFixture.ForceRender(owner, 0.0, 15.0)
            let modalRoot = PopupTestCell{}
            using let modalPopup = PopupWindow(owner, modalRoot, PopupKind.Tooltip)
            Assert.Equal(PopupStatus.Opened,
                modalPopup.Open(ElementRect{ X: 10.0, Y: 10.0, Width: 20.0, Height: 20.0 }, LayoutSize(80, 60)).Status)
            PumpUntil(owner, modalPopup, () -> modalRoot.AttachedWindow?.IsVisible == true)
            WindowReadbackTestFixture.ForceRender(modalRoot.AttachedWindow!!, 0.0, 15.0)
            var modalStatus NativeModalStatus
            Assert.Null(owner.BeginNativeModal(&modalStatus))
            Assert.Equal(NativeModalStatus.Busy, modalStatus)
            PumpUntil(owner, modalPopup, () -> !modalPopup.IsOpen)
            using let accepted = owner.BeginNativeModal(&modalStatus)
            Assert.NotNull(accepted)
            Assert.Equal(NativeModalStatus.Accepted, modalStatus)
        } finally {
            popup.Close()
            owner.RequestClose()
            PumpUntil(owner, popup, () -> !owner.IsOpen && !popup.IsOpen)
        }
    })

    private func PumpUntil(owner Window, popup PopupWindow?, condition Func[bool], child PopupWindow? = nil) {
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 15
        while !condition() && Stopwatch.GetTimestamp() < deadline {
            SdlRuntime.PumpEvents(64)
            owner.PumpScheduled(0.0)
            popup?.HostedWindowForTest.PumpScheduled(0.0)
            child?.HostedWindowForTest.PumpScheduled(0.0)
            Thread.Sleep(1)
        }
        Assert.True(condition())
    }
}

private class PopupTestCell : Cell {
    internal var AttachedWindow Window?
    internal var Percentage float64 = 100
    internal let Handle ElementHandle = ElementHandle()

    protected override func Build() Blob {
        AttachedWindow = ContextEnvironment.OwnedWindow()
        return Container{ Handle: Handle, Width: Length.Percent(Percentage), Height: Length.Percent(Percentage), BackgroundColor: Color.Rgb(40, 160, 80) }
    }
}

import Goo
import Xunit

class WindowsBackdropTaskbarTests {
    @Fact
    func ComputeMaximizedWorkRectLeavesNormalDockedTaskbarUnchanged() {
        let monitor = WindowsRect(0, 0, 1920, 1080)
        let work = WindowsRect(0, 0, 1920, 1032)

        let actual = WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 0u)

        Assert.Equal(work, actual)
    }

    @Fact
    func ComputeMaximizedWorkRectInsetsMatchingAutoHideBottomEdge() {
        let monitor = WindowsRect(0, 0, 1920, 1080)
        let work = WindowsRect(0, 0, 1920, 1080)

        let actual = WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 8u)

        Assert.Equal(WindowsRect(0, 0, 1920, 1079), actual)
    }

    @Fact
    func ComputeMaximizedWorkRectInsetsMatchingAutoHideTopEdge() {
        let monitor = WindowsRect(0, 0, 1920, 1080)
        let work = WindowsRect(0, 0, 1920, 1080)

        let actual = WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 2u)

        Assert.Equal(WindowsRect(0, 1, 1920, 1080), actual)
    }

    @Fact
    func ComputeMaximizedWorkRectInsetsMatchingAutoHideLeftEdge() {
        let monitor = WindowsRect(0, 0, 1920, 1080)
        let work = WindowsRect(0, 0, 1920, 1080)

        let actual = WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 1u)

        Assert.Equal(WindowsRect(1, 0, 1920, 1080), actual)
    }

    @Fact
    func ComputeMaximizedWorkRectInsetsMatchingAutoHideRightEdge() {
        let monitor = WindowsRect(0, 0, 1920, 1080)
        let work = WindowsRect(0, 0, 1920, 1080)

        let actual = WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 4u)

        Assert.Equal(WindowsRect(0, 0, 1919, 1080), actual)
    }

    @Fact
    func ComputeMaximizedWorkRectSkipsNonMatchingEdgesAndInsetsMatchingEdges() {
        let monitor = WindowsRect(0, 0, 1920, 1080)
        let work = WindowsRect(0, 0, 1920, 1032)

        let bottomOnly = WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 8u)
        let leftAndBottom = WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 1u | 8u)

        Assert.Equal(work, bottomOnly)
        Assert.Equal(WindowsRect(1, 0, 1920, 1032), leftAndBottom)
    }

    @Fact
    func ComputeMaximizedWorkRectHandlesMultiMonitorNegativeCoordinates() {
        let monitor = WindowsRect(-2560, -360, 0, 1080)
        let work = WindowsRect(-2560, -360, 0, 1080)

        Assert.Equal(WindowsRect(-2559, -360, 0, 1080), WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 1u))
        Assert.Equal(WindowsRect(-2560, -359, 0, 1080), WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 2u))
        Assert.Equal(WindowsRect(-2560, -360, -1, 1080), WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 4u))
        Assert.Equal(WindowsRect(-2560, -360, 0, 1079), WindowsBackdrop.ComputeMaximizedWorkRect(monitor, work, 8u))

        let dockedLeft = WindowsRect(-2512, -360, 0, 1080)
        Assert.Equal(
            WindowsRect(-2512, -360, 0, 1079),
            WindowsBackdrop.ComputeMaximizedWorkRect(monitor, dockedLeft, 1u | 8u)
        )
    }

    @Fact
    func ComputeNormalTopResizeHitDetectsTopEdgeAndCornersWithinVisibleBounds() {
        let winRect = WindowsRect(100, 200, 2494, 1780)
        let sideInset = 17
        let topBand = 10
        let cornerWidth = 32

        Assert.Equal(nint(13), WindowsBackdrop.ComputeNormalTopResizeHit(winRect, sideInset, topBand, cornerWidth, 120, 200))
        Assert.Equal(nint(12), WindowsBackdrop.ComputeNormalTopResizeHit(winRect, sideInset, topBand, cornerWidth, 500, 205))
        Assert.Equal(nint(14), WindowsBackdrop.ComputeNormalTopResizeHit(winRect, sideInset, topBand, cornerWidth, 2460, 209))
        Assert.Equal(nint(0), WindowsBackdrop.ComputeNormalTopResizeHit(winRect, sideInset, topBand, cornerWidth, 500, 210))
        Assert.Equal(nint(0), WindowsBackdrop.ComputeNormalTopResizeHit(winRect, sideInset, topBand, cornerWidth, 105, 202))
        Assert.Equal(nint(0), WindowsBackdrop.ComputeNormalTopResizeHit(winRect, sideInset, topBand, cornerWidth, 2490, 202))
    }

    @Fact
    func ResolveWindowStylePreservesCaptionOnResizableUndecoratedWindows() {
        let baseStyle = nint(0x16040000)

        let decoratedStyle = WindowsBackdrop.ResolveWindowStyle(baseStyle, true)
        let resizableUndecoratedStyle = WindowsBackdrop.ResolveWindowStyle(decoratedStyle, false)
        let fixedUndecoratedStyle = WindowsBackdrop.ResolveWindowStyle(decoratedStyle & ~nint(0x00040000), false)

        Assert.Equal(nint(0x16CC0000), decoratedStyle)
        Assert.Equal(nint(0x16C40000), resizableUndecoratedStyle)
        Assert.Equal(nint(0x16000000), fixedUndecoratedStyle)
    }

    @Fact
    func ComputeClientCompensatedOuterRectPreservesTargetClientBoundsAcrossFrameInsets() {
        let currentOuter = WindowsRect(100, 200, 916, 839)
        let rect = WindowsBackdrop.ComputeClientCompensatedOuterRect(
            300, 400, 1024, 768,
            currentOuter, 108, 231, 800, 600)

        Assert.Equal(WindowsRect(292, 369, 1332, 1176), rect)
    }

    @Fact
    func ApplyResizeNoCopyBitsFlagsSetsNoCopyBitsOnResizeAndFrameChangeOnly() {
        Assert.Equal(0x0100u, WindowsBackdrop.ApplyResizeNoCopyBitsFlags(0u))
        Assert.Equal(0x0121u, WindowsBackdrop.ApplyResizeNoCopyBitsFlags(0x0021u))
        Assert.Equal(0x0001u, WindowsBackdrop.ApplyResizeNoCopyBitsFlags(0x0001u))
    }

    @Fact
    func ComputeBucketedCapacityRoundsToBucketsUsesMonitorFloorAndRetainsCapacity() {
        let maxExtent = VkExtent2D{ width: 8192u, height: 8192u }
        let surfaceMonitor = VkExtent2D{ width: 2880u, height: 1920u }
        let initial = VulkanCompositionPresentation.ComputeBucketedCapacity(
            VkExtent2D{ width: 1400u, height: 960u }, surfaceMonitor, maxExtent, VkExtent2D{})
        Assert.Equal(3072u, initial.width)
        Assert.Equal(2048u, initial.height)

        let hugeMonitor = VkExtent2D{ width: 7680u, height: 4320u }
        let cappedFloor = VulkanCompositionPresentation.ComputeBucketedCapacity(
            VkExtent2D{ width: 1200u, height: 800u }, hugeMonitor, maxExtent, VkExtent2D{})
        Assert.Equal(4096u, cappedFloor.width)
        Assert.Equal(4096u, cappedFloor.height)

        let retained = VulkanCompositionPresentation.ComputeBucketedCapacity(
            VkExtent2D{ width: 1000u, height: 700u }, VkExtent2D{}, maxExtent,
            VkExtent2D{ width: 3584u, height: 2560u })
        Assert.Equal(3584u, retained.width)
        Assert.Equal(2560u, retained.height)

        let clamped = VulkanCompositionPresentation.ComputeBucketedCapacity(
            VkExtent2D{ width: 3000u, height: 2000u }, surfaceMonitor,
            VkExtent2D{ width: 3000u, height: 2000u }, VkExtent2D{})
        Assert.Equal(3000u, clamped.width)
        Assert.Equal(2000u, clamped.height)
    }

    @Fact
    func ShouldPreRenderClientResizeOnlyWhenGrowing() {
        Assert.True(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1460, 960))
        Assert.True(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1400, 1000))
        Assert.True(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1500, 1020))
        Assert.False(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1400, 960))
        Assert.False(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1340, 960))
        Assert.False(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1400, 900))
        Assert.False(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1200, 800))
        Assert.False(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1460, 920))
        Assert.False(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 1340, 1000))
        Assert.False(WindowsBackdrop.ShouldPreRenderClientResize(1400, 960, 0, 960))
    }

    @Fact
    func VulkanQueueMailboxWaitForSignalSinceSkipsWaitWhenAlreadyNotified() {
        let mailbox = VulkanQueueMailbox(nil)
        let before = mailbox.SignalEpoch
        mailbox.NotifyCompletion()
        let after = mailbox.SignalEpoch

        Assert.True(after > before)
        mailbox.WaitForSignalSince(before, 500)
    }

    @Fact
    func ServiceLiveResizeDefersPendingCloseWhileNativeTrackingServicesClose() {
        let previousOpened = Application.HasOpenedWindow
        try {
            let resizeWindow = Window{Title: "Live resize close deferral", Size: LayoutSize(160, 100), VSync: false, Root: Cell{}}
            resizeWindow.Open()
            try {
                resizeWindow.RequestClose()
                Window.ServiceLiveResize()
                Assert.True(resizeWindow.IsOpen)

                Window.RunLiveWindowScheduler()
                Assert.False(resizeWindow.IsOpen)
            } finally {
                if resizeWindow.IsOpen { resizeWindow.Close() }
            }

            let trackingWindow = Window{Title: "Native tracking close", Size: LayoutSize(160, 100), VSync: false, Root: Cell{}}
            trackingWindow.Open()
            try {
                trackingWindow.RequestClose()
                Window.ServiceNativeTracking()
                Assert.False(trackingWindow.IsOpen)
            } finally {
                if trackingWindow.IsOpen { trackingWindow.Close() }
            }
        } finally {
            Application.HasOpenedWindow = previousOpened
        }
    }
}

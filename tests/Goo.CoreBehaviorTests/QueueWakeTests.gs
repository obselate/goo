import Goo
import System
import System.Diagnostics
import System.Threading
import Xunit

class QueueWakeTests {
    @Fact
    func QueueCompletionAndInitialReplayWakeSchedulerAndDrainDeferredClose() -> UiTestThread.Run(() -> {
        // Initial replay must not self-wake while waiting on GPU gate, and must wake on release.
        {
            let window = Window{ Title: "Goo initial replay wake", Size: LayoutSize(180, 96), Root: QueueWakeTestCell{} }
            try {
                window.Open()
                WindowReadbackTestFixture.StabilizeNativeMetrics(window)
                WindowReadbackTestFixture.ForceRender(window, 0.0)
                WindowReadbackTestFixture.DrainWindowQueue(window, 5000)
                let warm = WindowReadbackTestFixture.GraphicsTimeline(window)
                if warm.LastEnqueuedSerial != 0uL {
                    Assert.Equal(VkConstants.VK_SUCCESS, WindowReadbackTestFixture.WaitGraphicsSubmission(window, warm.LastEnqueuedSerial, VkConstants.VK_WHOLE_SIZE))
                }
                let target = WindowReadbackTestFixture.CaptureTarget(window)!!
                var queued = false
                let queueDeadline = Environment.TickCount64 + 5000L
                while !queued && Environment.TickCount64 < queueDeadline {
                    WindowReadbackTestFixture.PumpNativeEvents()
                    WindowReadbackTestFixture.PollQueueCompletion(window)
                    if target.BeginInitialReplaySubmissionForTest() {
                        queued = true
                        break
                    }
                    Thread.Yield()
                }
                Assert.True(queued)
                let deadline = Environment.TickCount64 + 5000L
                while !target.InitialReplayPendingForTest && Environment.TickCount64 < deadline {
                    WindowReadbackTestFixture.PollQueueCompletion(window)
                    Thread.Yield()
                }
                Assert.True(target.InitialReplayPendingForTest)
                WindowReadbackTestFixture.Pump(window, 0.0)
                WindowReadbackTestFixture.DeferSchedulerFrame(window, 30.0)
                WindowReadbackTestFixture.PumpNativeEvents()
                var wakes = 0
                for _ in 0 ... 64 {
                    WindowReadbackTestFixture.PollQueueCompletion(window)
                    wakes += WindowReadbackTestFixture.PendingWakeEvents()
                    WindowReadbackTestFixture.PumpNativeEvents()
                }
                Assert.True(wakes <= 1)
                Assert.True(WindowReadbackTestFixture.SchedulerWaitMs(window, 0.0) > 0)
                target.ReleaseInitialReplaySubmissionForTest()
                Assert.True(WindowReadbackTestFixture.AwaitQueueCompletionWake(window, 5000))
                WindowReadbackTestFixture.ForceRender(window, 0.0)
            } finally {
                WindowReadbackTestFixture.CaptureTarget(window)?.ReleaseInitialReplaySubmissionForTest()
                if window.IsOpen {
                    window.RequestClose()
                    Application.Run(window)
                }
            }
        }

        // Held submit (phase 0) and held present + deferred close (phase 1).
        for phase in 0 ... 2 {
            let root = QueueWakeTestCell{}
            let window = Window{ Title: "Goo queue completion wake", Size: LayoutSize(180, 96), VSync: true, Root: root }
            var worker Thread? = nil
            try {
                window.Open()
                WindowReadbackTestFixture.StabilizeNativeMetrics(window)
                WindowReadbackTestFixture.ForceRender(window, 0.0)
                WindowReadbackTestFixture.DrainWindowQueue(window, 5000)
                let phaseWarm = WindowReadbackTestFixture.GraphicsTimeline(window)
                if phaseWarm.LastEnqueuedSerial != 0uL {
                    Assert.Equal(VkConstants.VK_SUCCESS, WindowReadbackTestFixture.WaitGraphicsSubmission(window, phaseWarm.LastEnqueuedSerial, VkConstants.VK_WHOLE_SIZE))
                }
                window.Background = Color.Rgb(20, 30, 40)
                if phase == 0 {
                    WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(window)
                } else {
                    WindowReadbackTestFixture.RuntimeHoldNextQueuePresent(window)
                }
                WindowReadbackTestFixture.ForceRenderNonblocking(window, 0.0)
                var held = false
                for _ in 0 ... 100 {
                    WindowReadbackTestFixture.Pump(window, 0.0)
                    if WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 10) {
                        held = true
                        break
                    }
                }
                Assert.True(held)
                WindowReadbackTestFixture.Pump(window, 0.0)
                WindowReadbackTestFixture.DeferSchedulerFrame(window, 30.0)
                Assert.True(WindowReadbackTestFixture.SchedulerWaitMs(window, 0.0) > 0)
                if phase == 1 {
                    let builds = root.Builds
                    window.RequestClose()
                    root.RequestRebuild()
                    WindowReadbackTestFixture.Pump(window, 0.0)
                    for _ in 0 ... 8 { window.Pump(0.0) }
                    Assert.True(window.IsOpen)
                    Assert.Equal(builds, root.Builds)
                    let wakes = WindowReadbackTestFixture.PendingWakeEvents()
                    Assert.InRange(wakes, 0, 1)
                }
                let release = Thread(() -> WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall())
                worker = release
                release.IsBackground = true
                release.Start()
                let captured = WindowReadbackTestFixture.AwaitQueueCompletionWake(window, 5000)
                let pending = WindowReadbackTestFixture.RuntimeQueueWorkPending(window)
                release.Join()
                Assert.True(captured && !pending)
                if phase == 1 {
                    let deadline = Environment.TickCount64 + 10000L
                    while window.IsOpen && Environment.TickCount64 < deadline {
                        window.Pump(0.0)
                        Thread.Yield()
                    }
                    Assert.False(window.IsOpen)
                }
            } finally {
                WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
                worker?.Join()
                if window.IsOpen {
                    window.RequestClose()
                    Application.Run(window)
                }
            }
        }
    })

    @Fact
    func GraphicsTimelineFifoDeferredEnqueueAcquireDrainAndMailboxReconcile() -> UiTestThread.Run(() -> {
        let first = Window{ Title: "Goo timeline window", Size: LayoutSize(96, 64), VSync: false, Root: QueueWakeTestCell{} }
        let second = Window{ Title: "Goo timeline offscreen", Size: LayoutSize(64, 64), VSync: false, Root: QueueWakeTestCell{} }
        try {
            first.Open()
            second.Open()
            WindowReadbackTestFixture.StabilizeNativeMetrics(first)
            WindowReadbackTestFixture.StabilizeNativeMetrics(second)
            WindowReadbackTestFixture.ForceRender(first, 0.0)
            WindowReadbackTestFixture.ForceRender(second, 0.0)
            DrainBoth(first, second)

            let warm = WindowReadbackTestFixture.GraphicsTimeline(first)
            Assert.True(warm.Available && warm.Timeline != 0uL && warm.RuntimeGeneration > 0uL && warm.LastEnqueuedSerial > 0uL)
            Assert.Equal(VkConstants.VK_SUCCESS, WindowReadbackTestFixture.WaitGraphicsSubmission(first, warm.LastEnqueuedSerial, VkConstants.VK_WHOLE_SIZE))
            let settled = WindowReadbackTestFixture.GraphicsTimeline(first)
            Assert.True(settled.CompletedSerial >= settled.LastEnqueuedSerial)

            // Deferred enqueue must not consume a FIFO serial, and retry gets the next serial.
            let deferredBefore = WindowReadbackTestFixture.RuntimeDeferredQueueEnqueueCount()
            WindowReadbackTestFixture.RuntimeDeferNextQueueEnqueue(first)
            WindowReadbackTestFixture.SetForceFullRedraw(first, true)
            WindowReadbackTestFixture.ForceRenderNonblocking(first, 0.0)
            let deferred = WindowReadbackTestFixture.GraphicsTimeline(first)
            Assert.Equal(deferredBefore + 1L, WindowReadbackTestFixture.RuntimeDeferredQueueEnqueueCount())
            Assert.Equal(settled.LastEnqueuedSerial, deferred.LastEnqueuedSerial)
            Assert.Equal(0uL, deferred.PendingWindowSerial)

            WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(first)
            WindowReadbackTestFixture.ForceRenderNonblocking(first, 0.0)
            Assert.True(WaitForHold(first))
            let retried = WindowReadbackTestFixture.GraphicsTimeline(first)
            Assert.Equal(settled.LastEnqueuedSerial + 1uL, retried.PendingWindowSerial)
            Assert.Equal(retried.PendingWindowSerial, retried.LastEnqueuedSerial)
            let retrySerial = retried.PendingWindowSerial
            WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
            DrainBoth(first, second)
            Assert.Equal(VkConstants.VK_SUCCESS, WindowReadbackTestFixture.WaitGraphicsSubmission(first, retrySerial, VkConstants.VK_WHOLE_SIZE))

            // Acquire-and-abandon wait-only FIFO drain increments timeline without changing frame-slot serials.
            let drainBefore = WindowReadbackTestFixture.GraphicsTimeline(first)
            let localBeforeDrain = SerialSum(WindowReadbackTestFixture.FrameSubmissions(first))
            var drainResult = WindowReadbackTestFixture.RuntimeAcquireAndAbandonFrame(first)
            let drainDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 2L
            while drainResult == VkConstants.VK_NOT_READY && Stopwatch.GetTimestamp() < drainDeadline {
                WindowReadbackTestFixture.PumpNativeEvents()
                Thread.Yield()
                drainResult = WindowReadbackTestFixture.RuntimeAcquireAndAbandonFrame(first)
            }
            let drainAfter = WindowReadbackTestFixture.GraphicsTimeline(first)
            Assert.Equal(VkConstants.VK_SUCCESS, drainResult)
            Assert.Equal(drainBefore.LastEnqueuedSerial + 1uL, drainAfter.LastEnqueuedSerial)
            Assert.True(drainAfter.CompletedSerial >= drainAfter.LastEnqueuedSerial)
            Assert.Equal(localBeforeDrain, SerialSum(WindowReadbackTestFixture.FrameSubmissions(first)))

            // Consecutive FIFO serials across window + offscreen, no premature completion, and CPU mailbox reconciliation.
            Assert.Equal(WindowReadbackRequestStatus.NotReady, WindowReadbackTestFixture.Request(second, 64u, 64u))
            DrainBoth(first, second)
            let secondWarm = WindowReadbackTestFixture.GraphicsTimeline(second)
            Assert.Equal(VkConstants.VK_SUCCESS, WindowReadbackTestFixture.WaitGraphicsSubmission(second, secondWarm.LastEnqueuedSerial, VkConstants.VK_WHOLE_SIZE))

            let beforeHold = WindowReadbackTestFixture.GraphicsTimeline(first)
            let localBeforeHold = SerialSum(WindowReadbackTestFixture.FrameSubmissions(first))
            WindowReadbackTestFixture.RuntimeHoldNextQueueSubmit(first)
            WindowReadbackTestFixture.SetForceFullRedraw(first, true)
            WindowReadbackTestFixture.ForceRenderNonblocking(first, 0.0)
            Assert.True(WaitForHold(first))
            let windowSerial = WindowReadbackTestFixture.GraphicsTimeline(first).PendingWindowSerial
            Assert.Equal(beforeHold.LastEnqueuedSerial + 1uL, windowSerial)

            Assert.Equal(WindowReadbackRequestStatus.Accepted, WindowReadbackTestFixture.Request(second, 64u, 64u))
            let heldOffscreen = WindowReadbackTestFixture.GraphicsTimeline(second)
            let offscreenSerial = heldOffscreen.ReadbackSerial
            Assert.Equal(windowSerial + 1uL, offscreenSerial)
            Assert.True(heldOffscreen.CompletedSerial < windowSerial)
            Assert.Equal(VkConstants.VK_NOT_READY, WindowReadbackTestFixture.PollGraphicsSubmission(first, windowSerial))
            Assert.Equal(VkConstants.VK_TIMEOUT, WindowReadbackTestFixture.WaitGraphicsSubmission(second, offscreenSerial, 0uL))

            WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
            Assert.Equal(VkConstants.VK_SUCCESS, WindowReadbackTestFixture.WaitGraphicsSubmission(second, offscreenSerial, VkConstants.VK_WHOLE_SIZE))
            Assert.Equal(localBeforeHold, SerialSum(WindowReadbackTestFixture.FrameSubmissions(first)))
            Assert.True(WindowReadbackTestFixture.GraphicsTimeline(second).ReadbackPendingReconcile)

            DrainBoth(first, second)
            Assert.Equal(localBeforeHold + 1uL, SerialSum(WindowReadbackTestFixture.FrameSubmissions(first)))
            let takeDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
            while WindowReadbackTestFixture.Poll(second) == VkConstants.VK_NOT_READY && Stopwatch.GetTimestamp() < takeDeadline {
                WindowReadbackTestFixture.Pump(second, 0.0)
                Thread.Yield()
            }
            Assert.NotNull(WindowReadbackTestFixture.Take(second))
        } finally {
            WindowReadbackTestFixture.RuntimeReleaseHeldQueueCall()
            if first.IsOpen {
                first.RequestClose()
                WindowReadbackTestFixture.ForceRender(first, 0.0)
            }
            if second.IsOpen {
                second.RequestClose()
                WindowReadbackTestFixture.ForceRender(second, 0.0)
            }
        }
    })

    private func SerialSum(s VulkanFrameSubmissionTestSnapshot) uint64 -> s.Slot0Serial + s.Slot1Serial

    private func WaitForHold(window Window) bool {
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 2L
        while Stopwatch.GetTimestamp() < deadline {
            if WindowReadbackTestFixture.RuntimeWaitForHeldQueueCall(window, 10) { return true }
            Thread.Yield()
        }
        return false
    }

    private func DrainBoth(first Window, second Window) {
        let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 2L
        while Stopwatch.GetTimestamp() < deadline {
            WindowReadbackTestFixture.Pump(first, 0.0)
            WindowReadbackTestFixture.Pump(second, 0.0)
            if !WindowReadbackTestFixture.RuntimeQueueWorkPending(first)
                && !WindowReadbackTestFixture.RuntimeQueueWorkPending(second) {
                return
            }
            Thread.Yield()
        }
        Assert.Fail("Timeline window queues did not drain")
    }
}

private class QueueWakeTestCell : Cell {
    internal var Builds int32
    protected override func Build() Blob {
        Builds++
        return Container{ Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.Rgb(32, 40, 56) }
    }
}

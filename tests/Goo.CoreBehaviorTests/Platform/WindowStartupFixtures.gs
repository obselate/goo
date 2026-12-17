package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Diagnostics
import System.Reflection
import System.Runtime.InteropServices
import System.Threading
import System.Threading.Tasks
import Xunit

public class WindowStartupFixtures {
    @Fact
    public func CloseCancelsDragBeforeUnmountContract() -> UiTestThread.Check(
        check_CloseCancelsDragBeforeUnmountContract
    )

    private func check_CloseCancelsDragBeforeUnmountContract() bool {
        let owner = WindowDragCloseCell()
        let window = Window{Root: owner, Size: LayoutSize(100, 100)}
        try {
            window.UpdateTree()
            guard let tree = window.Tree else {
                return false
            }
            if !window.InputForTest.BeginDrag(tree, window.ResolverForTest, tree, default(KeyModifiers)) {
                return false
            }
            window.Close()
            return owner.EndCount == 1 && owner.EndedMounted && owner.EndedCancelled
            && !owner.Handle.IsMounted && owner.Cancelled
        } finally {
            window.Close()
        }
    }

    @Fact
    public func HostedContextOperationCountingContract() -> UiTestThread.Check(
        check_HostedContextOperationCountingContract
    )

    private func check_HostedContextOperationCountingContract() bool {
        let previous = SynchronizationContext.Current
        let host = WindowCountingContext()
        SynchronizationContext.SetSynchronizationContext(host)
        let owner = WindowAsyncCell()
        let window = Window{Root: owner, Size: LayoutSize(100, 100)}
        try {
            window.UpdateTree()
            var captured SynchronizationContext?
            owner.RunOwnedAction(
                () -> {
                    captured = SynchronizationContext.Current
                    owner.RunHandler()
                }
            )
            if host.Started != 1 || host.Completed != 0 {
                return false
            }
            let copy = captured!!.CreateCopy()
            guard let copyHost = host.LastCopy else {
                return false
            }
            if copy is not WindowCallbackContext {
                return false
            }
            if copy.Owner != owner || copy.Window != window || copy.HostContext != copyHost {
                return false
            }
            copy.OperationStarted()
            copy.OperationCompleted()
            var posted int32
            copy.Post(
                _ -> {
                    posted++
                },
                nil
            )
            copyHost.Drain()
            if host.Copies != 1 || copyHost.Started != 1 || copyHost.Completed != 1
            || copyHost.Posts != 1 || posted != 1 {
                return false
            }
            owner.ClearDirty()
            owner.Pending.SetResult(true)
            host.Drain()
            return host.Started == 1 && host.Completed == 1 && host.Posts == 1
            && owner.Resumed == 1 && owner.IsDirty() && window.callbackOperations == 0
        } finally {
            window.Close()
            SynchronizationContext.SetSynchronizationContext(previous)
        }
    }

    @Fact
    public func AsyncTaskDispatcherContract() -> UiTestThread.Check(check_AsyncTaskDispatcherContract)

    private func check_AsyncTaskDispatcherContract() bool {
        let previous = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(nil)
        let window = Window{}
        try {
            let pending = TaskCompletionSource[bool]()
            let pendingTask Task = pending.Task
            var calls int32
            let action = window.InvokeAsync(
                async () -> {
                    await pending.Task
                    calls++
                }
            )
            let forwarded = window.InvokeAsync(() -> pendingTask)
            window.drainPostedActions()
            if action.IsCompleted || forwarded.IsCompleted || calls != 0 {
                return false
            }
            pending.SetResult(true)
            window.drainPostedActions()
            if !Task.WaitAll([]Task{action, forwarded}, 5000) || calls != 1 {
                return false
            }
            let never Task = TaskCompletionSource[bool]().Task
            let cancelled = window.InvokeAsync(() -> never)
            window.drainPostedActions()
            window.Close()
            Task.WhenAny(cancelled, Task.Delay(5000)).GetAwaiter().GetResult()
            return cancelled.IsCanceled
        } finally {
            window.Close()
            SynchronizationContext.SetSynchronizationContext(previous)
        }
    }

    @Fact
    public func ForeignHostContextRebuildsOwner() {
        Assert.True(check_HostedOwnerContextContract().GetAwaiter().GetResult())
        if System.Threading.SynchronizationContext.Current is Xunit.Sdk.AsyncTestSyncContext context {
            System.Threading.SynchronizationContext.SetSynchronizationContext(nil)
            try {
                Assert.Null(context.WaitForCompletionAsync().GetAwaiter().GetResult())
            } finally {
                System.Threading.SynchronizationContext.SetSynchronizationContext(context)
            }
        }
    }

    private async func check_HostedOwnerContextContract() Task[bool] {
        let hostContext = SynchronizationContext.Current
        if hostContext == nil || hostContext is WindowCallbackContext {
            return false
        }
        let owner = WindowAsyncCell()
        let window = Window{Root: owner, Size: LayoutSize(100, 100)}
        try {
            window.UpdateTree()
            owner.RunOwnedAction(owner.RunHandler)
            owner.ClearDirty()
            if SynchronizationContext.Current != hostContext {
                return false
            }
            owner.Pending.SetResult(true)
            let clock = Stopwatch.StartNew()
            while !owner.IsDirty() && clock.ElapsedMilliseconds < 5000 {
                await Task.Delay(1)
            }
            if !owner.IsDirty() || owner.Resumed != 1 {
                return false
            }
            window.UpdateTree()
            return window.Tree?.Content == "1"
        } finally {
            window.Close()
        }
    }

    @Fact
    public func EmbeddedCloseRejectsReentrantDisposalContract() -> UiTestThread.Check(
        check_EmbeddedCloseRejectsReentrantDisposalContract
    )

    private func check_EmbeddedCloseRejectsReentrantDisposalContract() bool {
        let previous = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(nil)
        try {
            let owner = WindowAsyncCell()
            let host = EmbeddedTestHost()
            host.Resize(100, 100, 100, 100)
            let window = Window{Root: owner, CloseDrainMs: 10000.0}.Attach(host)
            host.RenderFrame(TimeSpan.Zero)
            owner.RunOwnedAction(() -> owner.RunDisposing(host, window))
            owner.Pending.SetResult(true)
            let clock = Stopwatch.StartNew()
            host.Dispose()
            return owner.FinallyCount == 1 && !owner.ClosedDuringReentry
            && window.Closed.IsCancellationRequested && host.Window == nil
            && clock.ElapsedMilliseconds < 5000
        } finally {
            SynchronizationContext.SetSynchronizationContext(previous)
        }
    }

    @Fact
    public func EmbeddedCloseDrainsContinuationsContract() -> UiTestThread.Check(
        check_EmbeddedCloseDrainsContinuationsContract
    )

    private func check_EmbeddedCloseDrainsContinuationsContract() bool {
        let previous = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(nil)
        try {
            let owner = WindowAsyncCell()
            let host = EmbeddedTestHost()
            host.Resize(100, 100, 100, 100)
            let window = Window{Root: owner}.Attach(host)
            host.RenderFrame(TimeSpan.Zero)
            owner.RunOwnedAction(owner.RunHandler)
            go {
                if owner.Closing.Wait(5000) {
                    owner.Pending.TrySetResult(true)
                }
            }
            host.Dispose()
            return owner.FinallyCount == 1 && owner.ResumeThread == Environment.CurrentManagedThreadId
            && window.Closed.IsCancellationRequested && host.Window == nil
        } finally {
            SynchronizationContext.SetSynchronizationContext(previous)
        }
    }

    @Fact
    public func AsyncDispatcherContract() -> UiTestThread.Check(check_AsyncDispatcherContract)

    private func check_AsyncDispatcherContract() bool {
        let window = Window{}
        var calls int32
        let result = window.InvokeAsync[int32](
            () -> {
                calls++
                return 42
            }
        )
        if result.IsCompleted {
            return false
        }
        window.drainPostedActions()
        if !result.Wait(5000) || result.Result != 42 || calls != 1 {
            return false
        }
        let failure = window.InvokeAsync(
            () -> {
                throw InvalidOperationException("dispatch")
            }
        )
        window.drainPostedActions()
        try {
            failure.GetAwaiter().GetResult()
            return false
        } catch (error InvalidOperationException) {
            if error.Message != "dispatch" {
                return false
            }
        }
        var continuations int32
        let context = window.CallbackContext()
        context.Post(
            _ -> {
                continuations++
                window.drainPostedActions()
            },
            nil
        )
        context.Post(
            _ -> {
                continuations++
            },
            nil
        )
        window.drainPostedActions()
        if continuations != 2 {
            return false
        }
        var order = ""
        window.Post(
            () -> {
                order += "A"
            }
        )
        context.Post(
            _ -> {
                order += "B"
            },
            nil
        )
        window.Post(
            () -> {
                order += "C"
            }
        )
        context.Post(
            _ -> {
                order += "D"
            },
            nil
        )
        window.drainPostedActions()
        if order != "ABCD" {
            return false
        }
        let pending = window.InvokeAsync(
            () -> {
                calls++
            }
        )
        let presentation = window.NextPresentationAsync()
        window.Close()
        try {
            pending.GetAwaiter().GetResult()
            return false
        } catch (_ OperationCanceledException) { }
        try {
            presentation.GetAwaiter().GetResult()
            return false
        } catch (_ OperationCanceledException) { }
        return calls == 1 && !window.Post(
            () -> {
                calls++
            }
        )
    }

    @Fact
    public func AsyncOwnerContextContract() -> UiTestThread.Check(check_AsyncOwnerContextContract)

    private func check_AsyncOwnerContextContract() bool {
        let priorContext = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(nil)
        try {
            let owner = WindowAsyncCell()
            let window = Window{Root: owner, Size: LayoutSize(100, 100)}
            window.UpdateTree()
            owner.RunOwnedAction(owner.RunHandler)
            owner.ClearDirty()
            if SynchronizationContext.Current != nil {
                return false
            }
            owner.Pending.SetResult(true)
            window.drainPostedActions()
            if owner.Resumed != 1 || owner.ResumeThread != Environment.CurrentManagedThreadId
            || !owner.IsDirty() {
                return false
            }
            let host = SynchronizationContext()
            SynchronizationContext.SetSynchronizationContext(host)
            try {
                let previous = owner.BeginCallback()
                let current = SynchronizationContext.Current
                if current is not WindowCallbackContext {
                    return false
                }
                if current.HostContext != host {
                    return false
                }
                owner.EndCallback(previous)
                if SynchronizationContext.Current != host {
                    return false
                }
            } finally {
                SynchronizationContext.SetSynchronizationContext(nil)
            }
            window.Close()
            return true
        } finally {
            SynchronizationContext.SetSynchronizationContext(priorContext)
        }
    }

    @Fact
    public func AsyncCloseDrainContract() -> UiTestThread.Check(check_AsyncCloseDrainContract)

    private func check_AsyncCloseDrainContract() bool {
        let priorContext = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(nil)
        try {
            let owner = WindowAsyncCell()
            let window = Window{Root: owner, Size: LayoutSize(100, 100)}
            window.UpdateTree()
            owner.RunOwnedAction(owner.RunCancelled)
            let deadline = Stopwatch.StartNew()
            while !window.Closed.IsCancellationRequested && deadline.ElapsedMilliseconds < 5000 {
                window.Close()
                if !window.Closed.IsCancellationRequested {
                    Thread.Sleep(1)
                }
            }
            if owner.FinallyCount != 1 || owner.ResumeThread != Environment.CurrentManagedThreadId
            || !window.Closed.IsCancellationRequested {
                return false
            }
            let late = WindowAsyncCell()
            let closing = Window{Root: late, Size: LayoutSize(100, 100), CloseDrainMs: 0.0}
            closing.UpdateTree()
            late.RunOwnedAction(late.RunHandler)
            closing.Close()
            late.Pending.SetResult(true)
            if !late.Finished.Wait(5000) {
                return false
            }
            return late.FinallyCount == 1 && late.ResumeThread != Environment.CurrentManagedThreadId
            && !closing.Post(() -> { }) && closing.Closed.IsCancellationRequested
        } finally {
            SynchronizationContext.SetSynchronizationContext(priorContext)
        }
    }

    @Fact
    public func AsyncStateContinuationContract() -> UiTestThread.Check(check_AsyncStateContinuationContract)

    private func check_AsyncStateContinuationContract() bool {
        let priorContext = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(nil)
        try {
            let owner = WindowAsyncStateCell()
            let window = Window{Root: owner, Size: LayoutSize(100, 100)}
            window.UpdateTree()
            let unchanged = TaskCompletionSource[bool]()
            owner.RunOwnedAction(() -> owner.Resume(unchanged.Task, false))
            owner.ClearDirty()
            unchanged.SetResult(true)
            window.drainPostedActions()
            if owner.IsDirty() {
                return false
            }
            let changed = TaskCompletionSource[bool]()
            owner.RunOwnedAction(() -> owner.Resume(changed.Task, true))
            changed.SetResult(true)
            window.drainPostedActions()
            let dirty = owner.IsDirty()
            window.Close()
            return dirty
        } finally {
            SynchronizationContext.SetSynchronizationContext(priorContext)
        }
    }

    @Fact
    public func LateFileDialogCompletionContract() -> UiTestThread.Check(check_LateFileDialogCompletionContract)

    private func check_LateFileDialogCompletionContract() bool {
        let window = Window{}
        let dialog = NativeFileDialog(window, nint(0), FileDialogKind.Folder, FileDialogOptions())
        let pending = dialog.Task.WaitAsync(window.PendingTaskToken())
        window.Close()
        let paths = Marshal.AllocHGlobal(nint.Size)
        try {
            Marshal.WriteIntPtr(paths, nint(0))
            typeof(NativeFileDialog).GetMethod("Receive", BindingFlags.Instance | BindingFlags.NonPublic)!!.Invoke(
                dialog,
                []object?{paths, -1}
            )
        } finally {
            Marshal.FreeHGlobal(paths)
        }
        window.drainPostedActions()
        return pending.IsCanceled && dialog.NativeCompleted
        && window.Closed.IsCancellationRequested && !window.Post(() -> { })
    }

    @Fact
    public func SingleInstanceRejectsAttachedWindowContract() -> UiTestThread.Check(
        check_SingleInstanceRejectsAttachedWindowContract
    )

    private func check_SingleInstanceRejectsAttachedWindowContract() bool {
        using let host = ElementHandleEmbeddedHost()
        let window = Window{}
        let previous = Application.HasOpenedWindow
        Application.HasOpenedWindow = false
        try {
            window.Attach(host)
            try {
                let election = Application.AcquireSingleInstance([]string{})
                election?.Dispose()
                return false
            } catch (error InvalidOperationException) {
                return error.Message == "Acquire a single instance before opening the first window"
            }
        } finally {
            window.Close()
            Application.HasOpenedWindow = previous
        }
    }

    @Fact
    public func InitialBoundsContract() -> UiTestThread.Check(check_InitialBoundsContract)

    private func check_InitialBoundsContract() bool {
        let usable = ElementRect{X: -1366, Y: 24, Width: 1366, Height: 720}
        let oversized = SdlHost.ConstrainInitialBounds(ElementRect{Width: 1824, Height: 1026}, 0, 0, false, usable)
        let centered = SdlHost.ConstrainInitialBounds(ElementRect{Width: 800, Height: 600}, 0, 0, false, usable)
        let positioned = SdlHost.ConstrainInitialBounds(
            ElementRect{X: 100, Y: -100, Width: 800, Height: 600},
            0,
            0,
            true,
            usable
        )
        let contained = SdlHost.ConstrainInitialBounds(
            ElementRect{X: -1200, Y: 50, Width: 800, Height: 600},
            0,
            0,
            true,
            usable
        )
        let minimum = SdlHost.ConstrainInitialBounds(ElementRect{Width: 800, Height: 600}, 1824, 1026, false, usable)
        return oversized.X == -1366 && oversized.Y == 24 && oversized.Width == 1366 && oversized.Height == 720
        && centered.X == -1083 && centered.Y == 84 && centered.Width == 800 && centered.Height == 600
        && positioned.X == -800 && positioned.Y == 24 && positioned.Width == 800 && positioned.Height == 600
        && contained.X == -1200 && contained.Y == 50 && contained.Width == 800 && contained.Height == 600
        && minimum.X == -1366 && minimum.Y == 24 && minimum.Width == 1824 && minimum.Height == 1026
    }

    @Fact
    public func PresentModesContract() -> UiTestThread.Check(check_PresentModesContract)

    private func check_PresentModesContract() bool {
        var selected int32
        return VulkanPresentModeSelector.TrySelect(true, true, true, true, out selected)
        && selected == VkConstants.VK_PRESENT_MODE_FIFO_KHR
        && !VulkanPresentModeSelector.TrySelect(true, true, true, false, out selected)
        && VulkanPresentModeSelector.TrySelect(false, true, true, true, out selected)
        && selected == VkConstants.VK_PRESENT_MODE_IMMEDIATE_KHR
        && VulkanPresentModeSelector.TrySelect(false, false, true, true, out selected)
        && selected == VkConstants.VK_PRESENT_MODE_MAILBOX_KHR
        && VulkanPresentModeSelector.TrySelect(false, false, false, true, out selected)
        && selected == VkConstants.VK_PRESENT_MODE_FIFO_KHR
        && !VulkanPresentModeSelector.TrySelect(false, false, false, false, out selected)
    }

    @Fact
    public func WindowLayoutSizeContract() -> UiTestThread.Check(check_WindowLayoutSizeContract)

    private func check_WindowLayoutSizeContract() bool {
        let window = Window{
            Size: LayoutSize(101.25, 80.5),
            UiScale: 1.5F,
            MinSize: LayoutSize(10.25, 20.5),
            MaxSize: LayoutSize(400.5, 300.25)
        }
        try {
            window.UpdateTree()
            if window.Metrics.NativeWidth != 152 || window.Metrics.NativeHeight != 121 {
                return false
            }
            if window.Size != LayoutSize(152.0 / 1.5, 121.0 / 1.5) {
                return false
            }
            window.MinSize = LayoutSize(15, 400)
            return false
        } catch (error System.ArgumentOutOfRangeException) {
            return window.MinSize == LayoutSize(10.25, 20.5)
            && window.MaxSize == LayoutSize(400.5, 300.25)
        } finally {
            window.Close()
        }
    }

    @Fact
    public func SizeToContentContract() -> UiTestThread.Check(check_SizeToContentContract)

    private func check_SizeToContentContract() bool {
        for index in 0 ... 5 {
            let root = WindowSizeCell{
                Percentage: index == 1,
                Margin: if index == 4 {
                    10.0
                } else {
                    0.0
                },
                ContentWidth: if index == 2 {
                    900.0
                } else {
                    120.0
                },
                ContentHeight: if index == 2 {
                    800.0
                } else {
                    80.0
                }
            }
            let window = Window{
                Root: root,
                InitiallyVisible: false,
                UiScale: 1.5F,
                Size: LayoutSize(400, 300),
                SizeToContent: SizeToContent.Both,
                MinSize: if index == 3 {
                    LayoutSize(150, 120)
                } else {
                    LayoutSize(0, 0)
                },
                MaxSize: if index == 2 {
                    LayoutSize(240, 160)
                } else {
                    LayoutSize(0, 0)
                }
            }
            window.Open()
            try {
                let expected = if index == 1 {
                    LayoutSize(400, 80)
                } else if index == 2 {
                    LayoutSize(240, 160)
                } else if index == 3 {
                    LayoutSize(150, 120)
                } else if index == 4 {
                    LayoutSize(140, 100)
                } else {
                    LayoutSize(120, 80)
                }
                if window.IsVisible || window.Size != expected {
                    return false
                }
                root.ContentWidth = 200
                root.ContentHeight = 200
                root.RequestRebuild()
                window.UpdateTree()
                if window.Size != expected {
                    return false
                }
            } finally {
                window.Close()
            }
        }
        return true
    }

    @Fact
    public func RelativeSizeToContentContract() -> UiTestThread.Check(check_RelativeSizeToContentContract)

    private func check_RelativeSizeToContentContract() bool {
        let widths = []Length{Length.Vw(50), Length.Auto, Length.Percent(100), Length.Em(2), Length.Auto}
        let heights = []Length{Length.Auto, Length.Vh(50), Length.Vh(50), Length.Rem(3), Length.Auto}
        let expected = []LayoutSize{
            LayoutSize(400, 80),
            LayoutSize(120, 300),
            LayoutSize(400, 300),
            LayoutSize(32, 48),
            LayoutSize(200, 150)
        }
        for index in 0 ... widths.Length {
            let window = Window{
                Root: RelativeWindowSizeCell(widths[index], heights[index], index == 4),
                InitiallyVisible: false,
                Size: LayoutSize(400, 300),
                SizeToContent: SizeToContent.Both
            }
            try {
                window.Open()
                if window.Size != expected[index] {
                    return false
                }
            } finally {
                window.Close()
            }
        }
        return true
    }

    @Fact
    public func RestoreAfterMinimizeFocusesAndDispatchesClickContract() -> UiTestThread.Check(
        check_RestoreAfterMinimizeFocusesAndDispatchesClickContract
    )

    private func check_RestoreAfterMinimizeFocusesAndDispatchesClickContract() bool {
        var clicks = 0
        let cell = WindowRestoreClickCell(
            () -> {
                clicks++
            }
        )
        let window = Window{Root: cell, Size: LayoutSize(200, 120)}
        let stub = MinimizeRestoreStubHost()
        try {
            window.AttachHostForTest(stub)
            window.UpdateTree()
            stub.Visible = true
            stub.EmitVisibility()
            stub.EmitFocus(true)
            window.InputForTest.Drain(window.Tree, window.ResolverForTest, 0.0, nil)
            if !window.IsVisible || !window.IsFocused {
                return false
            }

            stub.EmitClick(50.0F, 30.0F)
            window.InputForTest.Drain(window.Tree, window.ResolverForTest, 0.01, nil)
            if clicks != 1 {
                return false
            }

            stub.Visible = false
            stub.EmitFocus(false)
            stub.EmitVisibility()
            stub.EmitState(WindowState.Minimized)
            window.InputForTest.Drain(window.Tree, window.ResolverForTest, 0.02, nil)
            if window.IsVisible || window.IsFocused {
                return false
            }

            // Win32 sends WM_SETFOCUS before WM_SIZE(SIZE_RESTORED) clears Minimized.
            stub.EmitFocus(true)
            window.InputForTest.Drain(window.Tree, window.ResolverForTest, 0.03, nil)
            if window.IsFocused {
                return false
            }

            stub.Visible = true
            stub.EmitVisibility()
            stub.EmitState(WindowState.Normal)
            window.InputForTest.Drain(window.Tree, window.ResolverForTest, 0.04, nil)
            if !window.IsVisible || !window.IsFocused {
                return false
            }

            stub.EmitClick(50.0F, 30.0F)
            window.InputForTest.Drain(window.Tree, window.ResolverForTest, 0.05, nil)
            return clicks == 2
        } finally {
            window.DetachHostForTest()
            window.Close()
        }
    }

    @Fact
    public func CloseBypassesOnClosingWhileRequestCloseHonorsIt() -> UiTestThread.Check(
        check_CloseBypassesOnClosingWhileRequestCloseHonorsIt
    )

    private func check_CloseBypassesOnClosingWhileRequestCloseHonorsIt() bool {
        var closingCalls = 0
        let window = Window{
            Size: LayoutSize(100, 100),
            OnClosing: () -> {
                closingCalls++
                return false
            },
        }
        try {
            window.UpdateTree()
            window.RequestClose()
            if window.drainCloseRequest() || closingCalls != 1 || window.Closed.IsCancellationRequested {
                return false
            }
            window.Close()
            return closingCalls == 1 && window.Closed.IsCancellationRequested
        } finally {
            window.Close()
        }
    }

    @Fact
    public func FramePacing144HzContract() -> UiTestThread.Check(check_FramePacing144HzContract)

    private func check_FramePacing144HzContract() bool {
        let freq = float64(Stopwatch.Frequency)
        let msTicks = freq / 1000.0
        let intervalTicks = freq / 144.0
        let pacing = SdlFramePacing()
        let startTicks = 100.0 * msTicks
        pacing.Refresh(1u, 144.0, startTicks, true)

        var nowTicks = startTicks
        let endTicks = startTicks + freq
        var frames int32
        var lastVblank int32 = -1
        var missed int32
        while nowTicks < endTicks {
            if pacing.IsDue(nowTicks) {
                let vblank = int32(Math.Floor((nowTicks - startTicks) / intervalTicks))
                if lastVblank >= 0 && vblank > lastVblank + 1 {
                    missed += vblank - lastVblank - 1
                }
                if vblank != lastVblank {
                    frames++
                    lastVblank = vblank
                }
                let frameStart = nowTicks
                nowTicks += 1.4 * msTicks
                pacing.MarkFrame(frameStart)
                if pacing.WaitMilliseconds(nowTicks, 1000) > 6 {
                    return false
                }
            } else {
                let waitMs = pacing.WaitMilliseconds(nowTicks, 1000)
                if waitMs < 1 || waitMs > 6 {
                    return false
                }
                nowTicks += float64(waitMs) * msTicks
            }
        }
        if frames != 144 || missed != 0 {
            return false
        }

        // Monotonic MarkFrame inside the lead window
        let leadTest = SdlFramePacing()
        let t0 = 500.0 * msTicks
        leadTest.Refresh(1u, 144.0, t0, true)
        leadTest.MarkFrame(t0)
        let earlyTick = t0 + intervalTicks - 0.5 * msTicks
        if !leadTest.IsDue(earlyTick) {
            return false
        }
        leadTest.MarkFrame(earlyTick)
        if leadTest.IsDue(earlyTick) {
            return false
        }

        // Defer blocks for the full interval while Retry blocks for 1 ms
        leadTest.Defer(earlyTick)
        if leadTest.IsDue(earlyTick + 3.0 * msTicks) {
            return false
        }
        leadTest.MarkFrame(earlyTick + intervalTicks)
        leadTest.Retry(earlyTick + intervalTicks)
        if leadTest.IsDue(earlyTick + intervalTicks + 0.5 * msTicks) {
            return false
        }
        return leadTest.IsDue(earlyTick + intervalTicks + intervalTicks)
    }

    @Fact
    public func EmbeddedHostPreferencesAndLayoutTransitionsContract() -> UiTestThread.Check(
        check_EmbeddedHostPreferencesAndLayoutTransitionsContract
    )

    private func check_EmbeddedHostPreferencesAndLayoutTransitionsContract() bool {
        {
            using let preFrame = EmbeddedTestHost()
            let preWindow = Window{Root: EmbeddedFixturePreferenceCell()}
            preWindow.Attach(preFrame)
            preFrame.Dispose()
            preFrame.Dispose()
        }
        {
            using let host = EmbeddedTestHost()
            let root = EmbeddedFixtureLayoutTransitionCell()
            let window = Window{Root: root}
            host.Resize(400, 200, 400, 200)
            window.Attach(host)
            host.RenderFrame(TimeSpan.Zero)
            for step in[]int32{0, 1, 2} {
                let width = 400 + step * 40
                let scale = step == 2 ? 2 : 1
                host.Resize(width, 200, width * scale, 200 * scale)
                host.RenderFrame(TimeSpan.FromSeconds(0.016))
                let actual = root.Target.BorderBox
                let expected = root.Control.BorderBox
                if actual.X != expected.X || actual.Width != expected.Width
                || actual.Height != expected.Height || root.Factories != 0 {
                    return false
                }
            }
        }
        using let host = EmbeddedTestHost()
        let root = EmbeddedFixturePreferenceCell()
        let window = Window{Root: root}
        host.Resize(640, 200, 1280, 400)
        window.Attach(host)
        host.RenderFrame(TimeSpan.Zero)
        let initial = root.TextHandle.BorderBox
        let density = window.CurrentWindowMetrics().DisplayScaleX
        var notifications = 0
        window.PreferencesChanged += (_ PlatformPreferences) -> {
            notifications++
        }
        let muted = PlatformPreferences{EventSoundsEnabled: false}
        host.UpdatePreferences(muted)
        host.UpdatePreferences(muted)
        if notifications != 1 || window.Preferences.EventSoundsEnabled != false
        || host.NextFrameDelay != nil {
            return false
        }
        host.UpdatePreferences(PlatformPreferences{EventSoundsEnabled: true})
        if notifications != 2 || window.Preferences.EventSoundsEnabled != true
        || host.NextFrameDelay != nil {
            return false
        }
        host.UpdatePreferences(PlatformPreferences{})
        if notifications != 3 || window.Preferences.EventSoundsEnabled != nil {
            return false
        }
        host.UpdatePreferences(
            PlatformPreferences{
                Theme: SystemTheme.Dark,
                HighContrast: true,
                TextScaleFactor: 1.0F,
                ReducedMotion: false
            }
        )
        if notifications != 4 || window.Preferences.Theme != SystemTheme.Dark
        || window.Preferences.HighContrast != true
        || host.NextFrameDelay != nil {
            return false
        }
        let preferences = PlatformPreferences{TextScaleFactor: 2.0F, ReducedMotion: true}
        host.UpdatePreferences(preferences)
        host.UpdatePreferences(preferences)
        host.RenderFrame(TimeSpan.Zero)
        let scaled = root.TextHandle.BorderBox
        if initial.Width <= 0.0 || initial.Height <= 0.0
        || scaled.Width <= initial.Width * 1.7 || scaled.Height <= initial.Height * 1.7 {
            return false
        }
        if notifications != 5 || window.Preferences.ReducedMotion != true
        || window.CurrentWindowMetrics().DisplayScaleX != density {
            return false
        }
        host.UpdatePreferences(PlatformPreferences{})
        host.RenderFrame(TimeSpan.Zero)
        if Math.Abs(root.TextHandle.BorderBox.Width - initial.Width) >= 0.1 {
            return false
        }
        let accented = PlatformPreferences{AccentColor: Color.Rgb(17, 101, 191)}
        host.UpdatePreferences(accented)
        host.UpdatePreferences(accented)
        if notifications != 7 || window.Preferences.AccentColor != accented.AccentColor
        || host.NextFrameDelay != nil {
            return false
        }
        host.UpdatePreferences(PlatformPreferences{})
        if notifications != 8 || window.Preferences.AccentColor != nil {
            return false
        }
        let source = List[string]()
        source.Add("fr-CA")
        source.Add("en")
        let localized = PlatformPreferences{PreferredLocales: source}
        source[0] = "ja"
        host.UpdatePreferences(localized)
        host.UpdatePreferences(PlatformPreferences{PreferredLocales: List[string](localized.PreferredLocales!!)})
        if notifications != 9 || window.Preferences.PreferredLocales!![0] != "fr-CA"
        || window.Preferences.PreferredLocales!![1] != "en"
        || host.NextFrameDelay != nil {
            return false
        }
        source[0] = "en"
        source[1] = "fr-CA"
        host.UpdatePreferences(PlatformPreferences{PreferredLocales: source})
        if notifications != 10 || window.Preferences.PreferredLocales!![0] != "en" {
            return false
        }
        host.UpdatePreferences(PlatformPreferences{})
        if notifications != 11 || window.Preferences.PreferredLocales != nil {
            return false
        }
        return !window.Show()
        && !window.Hide()
        && window.CapturePlacement() == nil
        && window.ApplyPlacement(WindowPlacement{Fields: WindowPlacementFields.State, State: WindowState.Normal,})
            == WindowPlacementFields.None
    }

    @Fact
    public func AsyncCloseSiblingDrainContract() -> UiTestThread.Check(check_AsyncCloseSiblingDrainContract)

    private func check_AsyncCloseSiblingDrainContract() bool {
        let ui = Environment.CurrentManagedThreadId
        let cancelled = AsyncCloseFixtureCell{Cancellable: true}
        Application.Run(Window{Title: "Async close cancellation", Size: LayoutSize(240, 120), Root: cancelled})
        if cancelled.FinallyCount != 1 || cancelled.FinallyThread != ui {
            return false
        }

        let primary = AsyncCloseFixtureCell()
        let other = Window{
            Title: "Async close other window",
            Size: LayoutSize(240, 120),
            Root: WindowEmptyCell()
        }.Open()
        var progress int32
        primary.Closing = () -> {
            other.Post(
                () -> {
                    progress++
                    primary.Pending.TrySetResult(true)
                    other.RequestClose()
                }
            )
        }
        Application.Run(Window{Title: "Async close primary", Size: LayoutSize(240, 120), Root: primary})
        if progress != 1 || primary.FinallyCount != 1 || primary.FinallyThread != ui {
            return false
        }

        let late = AsyncCloseFixtureCell()
        Application.Run(Window{Title: "Async close bound", Size: LayoutSize(240, 120), Root: late, CloseDrainMs: 0.0})
        if late.FinallyCount != 0 || late.Pending.Task.IsCompleted {
            return false
        }
        late.Pending.SetResult(true)
        return late.Finished.Wait(5000) && late.FinallyCount == 1 && late.FinallyThread != ui
    }
}

internal class AsyncCloseFixtureCell : Cell {
    internal var Cancellable bool
    internal var Closing Action?
    internal let Pending TaskCompletionSource[bool] = TaskCompletionSource[bool]()
    internal let Finished ManualResetEventSlim = ManualResetEventSlim()
    internal var FinallyCount int32
    internal var FinallyThread int32

    protected override func Mounted() {
        RunHandler()
        Host.Post(Host.RequestClose)
    }

    protected override func Unmounting() {
        Closing?.Invoke()
    }

    private async func RunHandler() void {
        try {
            if Cancellable {
                await Task.Delay(Timeout.Infinite, Lifetime)
            } else {
                await Pending.Task
            }
        } finally {
            FinallyThread = Environment.CurrentManagedThreadId
            FinallyCount++
            Finished.Set()
        }
    }
}

internal class WindowEmptyCell : Cell { }

internal class EmbeddedFixturePreferenceCell : Cell {
    internal let TextHandle ElementHandle = ElementHandle()
    protected override func Build() Blob -> Container{
        AlignItems: AlignItems.Start,
        Text{Handle: TextHandle, Content: "Scaled text", FontSize: 16},
    }
}

internal class EmbeddedFixtureLayoutTransitionCell : Cell {
    internal let Target ElementHandle = ElementHandle()
    internal let Control ElementHandle = ElementHandle()
    internal var Factories int32

    protected override func Build() Blob -> Container{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        AlignItems: AlignItems.Start,
        Container{
            Handle: Target,
            Width: Length.Percent(50),
            Height: 40,
            LayoutTransition: LayoutTransition{
                SimulationFactory: (from float64, to float64, velocity float64) -> {
                    Factories++
                    return LinearTimed(1.0, from, to, Easing.Linear)
                }
            }
        },
        Container{Handle: Control, Width: Length.Percent(50), Height: 40},
    }
}

internal class WindowRestoreClickCell(onClick Action) : Cell {
    protected override func Build() Blob -> Container{
        Width: 200,
        Height: 120,
        Button{Width: 120, Height: 60, OnClick: onClick, Text("Click")},
    }
}

internal class MinimizeRestoreStubHost : WindowHost {
    internal var Visible bool = true

    public event MetricsChanged Action[int32, int32, int32, int32]
    public event Moved Action[int32, int32]
    public event DisplayChanged Action
    public event StateChanged Action[WindowState]
    public event FocusChanged Action[bool]
    public event VisibilityChanged Action
    public event OcclusionChanged Action[WindowOcclusion]
    public event PreferencesChanged Action[PlatformPreferences]
    public event CloseRequested Action[WindowCloseReason]
    public event Closed Action?
    public event Exposed Action
    public event PointerMoved Action[int64, PointerDevice, float32, float32, PointerButtons, float32, KeyModifiers]
    public event PointerPressed Action[
        int64,
        PointerDevice,
        float32,
        float32,
        PointerButton,
        PointerButtons,
        float32,
        KeyModifiers
    ]
    public event PointerReleased Action[
        int64,
        PointerDevice,
        float32,
        float32,
        PointerButton,
        PointerButtons,
        float32,
        KeyModifiers
    ]
    public event PointerCanceled Action[int64, PointerDevice]
    public event PointerHoverInvalidated Action
    public event Wheel Action[float32, float32, float32, float32, KeyModifiers, WheelPrecision]
    public event KeyPressed Action[Key, KeyModifiers]
    public event KeyReleased Action[Key, KeyModifiers]
    public event TextEntered Action[string]
    public event TextEditing Action[string, int32, int32]
    public event TextEditingCandidates Action[IReadOnlyList[string], int32, bool]
    public event TextCompositionCanceled Action

    internal func EmitFocus(value bool) {
        FocusChanged?.Invoke(value)
    }

    internal func EmitVisibility() {
        VisibilityChanged?.Invoke()
    }

    internal func EmitState(value WindowState) {
        StateChanged?.Invoke(value)
    }

    internal func EmitClick(x float32, y float32) {
        PointerPressed?.Invoke(
            1L,
            PointerDevice.Mouse,
            x,
            y,
            PointerButton.Primary,
            PointerButtons.Primary,
            1.0F,
            KeyModifiers.None
        )
        PointerReleased?.Invoke(
            1L,
            PointerDevice.Mouse,
            x,
            y,
            PointerButton.Primary,
            PointerButtons.None,
            0.0F,
            KeyModifiers.None
        )
    }

    public prop LogicalWidth int32 {
        get -> 200
    }
    public prop LogicalHeight int32 {
        get -> 120
    }
    public prop FramebufferWidth int32 {
        get -> 200
    }
    public prop FramebufferHeight int32 {
        get -> 120
    }
    public prop DisplayScale float32 {
        get -> 1.0F
    }
    public prop PixelDensity float32 {
        get -> 1.0F
    }
    public prop X int32 {
        get -> 0
    }
    public prop Y int32 {
        get -> 0
    }
    public prop IsClosing bool {
        get -> false
    }
    public prop IsTextInputActive bool {
        get -> false
    }
    public prop HasPendingEvents bool {
        get -> false
    }
    public prop SchedulerPacingAvailable bool {
        get -> false
    }
    public prop NativeResizable bool {
        get -> true
    }
    public prop OutsideResizeBorder bool {
        get -> false
    }
    public prop CanMove bool {
        get -> true
    }
    public prop IsVisible bool {
        get -> Visible
    }
    public prop Capabilities WindowCapabilities {
        get -> WindowCapabilities.Visibility | WindowCapabilities.Focusability
    }
    public prop Preferences PlatformPreferences {
        get -> PlatformPreferences{}
    }

    public func PollEvents() { }

    public func WaitEvents(timeoutMs int32) { }

    public func ClearPendingEvents() { }

    public func MarkFrame(nowTicks float64) { }

    public func DeferFrame(nowTicks float64) { }

    public func RetryFrame(nowTicks float64) { }

    public func IsFrameDue(nowTicks float64) bool -> false

    public func FrameWaitMilliseconds(nowTicks float64, fallbackMs int32) int32 -> fallbackMs

    public func RefreshMetricsIfChanged() { }

    public func Wake() { }

    public func SetTitle(value string) { }

    public func SetSize(width int32, height int32) { }

    public func SetMinimumSize(width int32, height int32) { }

    public func SetMaximumSize(width int32, height int32) { }

    public func SetPosition(x int32, y int32) { }

    public func SetState(value WindowState) { }

    public func GetDisplays() IReadOnlyList[WindowDisplay] -> Array.Empty[WindowDisplay]()

    public func GetCurrentDisplay() WindowDisplay? -> nil

    public func SetFullscreenDisplay(display WindowDisplayId) WindowOperationResult -> WindowOperationResult.Unsupported

    public func CapturePlacement() WindowPlacementResult -> WindowPlacementResult(WindowOperationResult.Unsupported)

    public func ApplyPlacement(value WindowPlacement) WindowPlacementResult -> WindowPlacementResult(
        WindowOperationResult.Unsupported
    )

    public func RequestActivation() WindowOperationResult -> WindowOperationResult.Accepted

    public func SetBorder(decorated bool, resizable bool) { }

    public func SetVSync(value bool) { }

    public func SetCursor(value Cursor) { }

    public func SetFocusable(value bool) { }

    public func SetTopmost(value bool) { }

    public func ShowWithoutActivation() WindowOperationResult -> WindowOperationResult.Accepted

    public func Hide() WindowOperationResult -> WindowOperationResult.Accepted

    public func StartTextInput() bool -> false

    public func StopTextInput() { }

    public func SetImeArea(x int32, y int32, width int32, height int32, cursor int32) bool -> false

    public func GetClipboardText() ClipboardTextResult -> ClipboardTextResult{}

    public func SetClipboardText(value string) ClipboardWriteResult -> ClipboardWriteResult{}

    public func BeginClose() { }

    public func Dispose() { }
}

internal class WindowDragCloseCell : Cell {
    internal let Handle ElementHandle = ElementHandle()
    internal var EndCount int32
    internal var EndedMounted bool
    internal var EndedCancelled bool
    internal prop Cancelled bool {
        get -> Lifetime.IsCancellationRequested
    }

    protected override func Build() Blob -> Container{
        Handle: Handle,
        Width: 100,
        Height: 100,
        DragSource: DragSource(
            _ -> DragData("payload", DragEffect.Copy),
            e -> {
                EndCount++
                EndedMounted = Handle.IsMounted && !Lifetime.IsCancellationRequested
                EndedCancelled = e.Kind == DragEndKind.Canceled
            }
        )
    }
}

internal class WindowSizeCell : Cell {
    internal var Percentage bool
    internal var ContentWidth float64
    internal var ContentHeight float64
    internal var Margin float64

    protected override func Build() Blob -> Container{
        Width: if Percentage {
            Length.Percent(100)
        } else {
            ContentWidth
        },
        Height: ContentHeight,
        Margin: Margin
    }
}

internal class RelativeWindowSizeCell(width Length, height Length, descendant bool) : Cell {
    protected override func Build() Blob -> Container{
        Width: width,
        Height: height,
        Container{Width: descendant ? Length.Vw(50) : 120, Height: descendant ? Length.Vh(50) : 80}
    }
}

internal class WindowAsyncCell : Cell {
    internal let Pending TaskCompletionSource[bool] = TaskCompletionSource[bool]()
    internal let Finished ManualResetEventSlim = ManualResetEventSlim()
    internal let Closing ManualResetEventSlim = ManualResetEventSlim()
    internal var Resumed int32
    internal var ResumeThread int32
    internal var FinallyCount int32
    internal var ClosedDuringReentry bool

    protected override func Build() Blob -> Text(Resumed.ToString())

    protected override func Unmounting() {
        Closing.Set()
    }

    internal async func RunHandler() void {
        try {
            await Pending.Task
            Resumed++
            Rebuild()
        } finally {
            ResumeThread = Environment.CurrentManagedThreadId
            FinallyCount++
            Finished.Set()
        }
    }

    internal async func RunCancelled() void {
        try {
            await Task.Delay(Timeout.Infinite, Lifetime)
        } finally {
            ResumeThread = Environment.CurrentManagedThreadId
            FinallyCount++
        }
    }

    internal async func RunDisposing(host EmbeddedWindowHost, window Window) void {
        try {
            await Pending.Task
        } finally {
            host.Dispose()
            ClosedDuringReentry = window.Closed.IsCancellationRequested
            FinallyCount++
        }
    }
}

internal class WindowAsyncStateCell : Cell {
    private var value int32

    protected override func Build() Blob -> Text(value.ToString())

    internal async func Resume(pending Task, changed bool) void {
        await pending
        if changed {
            value++
        } else {
            SkipRebuild()
        }
    }
}

internal class WindowCountingContext : SynchronizationContext {
    internal var Started int32
    internal var Completed int32
    internal var Copies int32
    internal var Posts int32
    internal var LastCopy WindowCountingContext?
    private let callbacks Queue[Action] = Queue[Action]()

    public override func OperationStarted() {
        Started++
    }

    public override func OperationCompleted() {
        Completed++
    }

    public override func CreateCopy() SynchronizationContext {
        Copies++
        LastCopy = WindowCountingContext()
        return LastCopy!!
    }

    public override func Post(callback SendOrPostCallback, state object?) {
        Posts++
        callbacks.Enqueue(() -> callback(state))
    }

    internal func Drain() {
        let previous = SynchronizationContext.Current
        SynchronizationContext.SetSynchronizationContext(this)
        try {
            while callbacks.TryDequeue(out var callback) {
                callback()
            }
        } finally {
            SynchronizationContext.SetSynchronizationContext(previous)
        }
    }
}

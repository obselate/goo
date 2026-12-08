import Goo
import System
import System.Diagnostics
import System.Threading
import Xunit

class WindowActivationTests {
    @Fact
    func OrderedPointerModifiersPreserveKeyOrderAcrossSdlQueue() ->
        UiTestThread.Run(() -> WindowReadbackTestFixture.VerifyOrderedPointerModifiers())

    @Fact
    func WindowActivationTopmostVisibilityPendingStartupAndModalBlocking() -> UiTestThread.Run(() -> {
        let root = ActivationTestCell{}
        let window = Window{
            Title: "Goo activation test",
            Root: root,
            Size: LayoutSize(320, 100),
            InitiallyVisible: false,
            Topmost: true,
        }
        Assert.Equal(WindowOperationResult.Closed, window.SetTopmost(false))
        Assert.True(window.Topmost)
        window.Open()
        try {
            Assert.False(window.IsVisible)
            Assert.False(window.IsFocused)
            let topmostSupported = (window.Capabilities & WindowCapabilities.Topmost) != WindowCapabilities.None
            Assert.Equal(topmostSupported ? WindowOperationResult.Accepted : WindowOperationResult.Unsupported, window.SetTopmost(false))
            Assert.False(window.Topmost)
            let _ = window.SetTopmost(true)
            Assert.True(window.Topmost)
            let _ = window.SetTopmost(false)
            window.Pump(0.0)
            let mounted = window.Tree
            var visibility = 0
            window.VisibilityChanged += (_ bool) -> { visibility++ }
            let passive = window.Show(false)
            if (window.Capabilities & WindowCapabilities.ShowWithoutActivation) != WindowCapabilities.None {
                Assert.Equal(WindowOperationResult.Accepted, passive)
                Assert.True(window.IsVisible)
                Assert.False(window.IsFocused)
            } else {
                Assert.Equal(WindowOperationResult.Unsupported, passive)
                Assert.False(window.IsVisible)
                Assert.Equal(WindowOperationResult.Accepted, window.Show())
            }
            WindowReadbackTestFixture.ForceRender(window, 0.0)
            Assert.True(root.Entry.Focus())
            let editor = window.Focus.Editor!!
            var notifications = 0
            window.FocusChanged += (_ bool) -> { notifications++ }
            for _ in 0 ... 3 {
                let focused = window.IsFocused
                let events = notifications
                Assert.Equal(WindowOperationResult.Accepted, window.RequestActivation())
                Assert.Equal(focused, window.IsFocused)
                Assert.Equal(events, notifications)
                let current = window.Focus.Editor!!
                Assert.Equal(editor.FocusId, current.FocusId)
                Assert.Equal(editor.Text, current.Text)
                Assert.Equal(editor.SelectionStart, current.SelectionStart)
                Assert.Equal(editor.SelectionEnd, current.SelectionEnd)
            }
            window.State = WindowState.Minimized
            PumpFor(window, Stopwatch.Frequency / 4L)
            Assert.Equal(WindowOperationResult.Accepted, window.Show())
            PumpFor(window, Stopwatch.Frequency / 2L)
            Assert.Equal(WindowOperationResult.Accepted, window.Hide())
            Assert.False(window.IsVisible)
            Assert.Same(mounted, window.Tree)
            Assert.True(window.IsOpen)
            Assert.False(window.IsFocused)
            if (window.Capabilities & WindowCapabilities.Focusability) != WindowCapabilities.None {
                window.Focusable = false
                Assert.Equal(WindowOperationResult.Unsupported, window.RequestActivation())
                Assert.Equal(WindowOperationResult.Accepted, window.Show())
                Assert.False(window.IsFocused)
                window.Focusable = true
            } else {
                Assert.Equal(WindowOperationResult.Accepted, window.Show())
            }
            Assert.True(visibility >= 3)
            VerifyPendingStartup(window)

            let child = Window{
                Title: "Goo modal activation test",
                Root: ActivationTestCell{},
                Size: LayoutSize(320, 100),
                Owner: window,
                Modal: true,
            }.Open()
            try {
                WindowReadbackTestFixture.ForceRender(child, 0.0, 10.0, true)
                Assert.True(window.IsInputBlocked)
                let focused = window.IsFocused
                let events = notifications
                Assert.Equal(WindowOperationResult.Accepted, window.Show())
                Assert.True(window.IsInputBlocked && child.IsVisible)
                Assert.Equal(focused, window.IsFocused)
                Assert.Equal(events, notifications)
            } finally {
                CloseWindow(child)
            }
            Assert.False(window.IsInputBlocked)
        } finally {
            CloseWindow(window)
            Assert.Equal(WindowOperationResult.Closed, window.RequestActivation())
        }
    })

    private func VerifyPendingStartup(owner Window) {
        if !SdlRuntime.IsWayland { return }
        let ownerTarget = WindowReadbackTestFixture.CaptureTarget(owner)!!
        let ownerDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
        while ownerTarget.CurrentPresentMode == -1 && Stopwatch.GetTimestamp() < ownerDeadline {
            SdlRuntime.PumpEvents(Int32.MaxValue)
            owner.PumpScheduled(0.0)
            Thread.Sleep(1)
        }
        let expectedMode = ownerTarget.CurrentPresentMode
        Assert.NotEqual(-1, expectedMode)
        for closeEarly in []bool{true, false} {
            using let entered = ManualResetEventSlim(false)
            using let release = ManualResetEventSlim(false)
            let child = Window{ Title: "Goo pending startup", Root: ActivationTestCell{}, Size: LayoutSize(320, 100), Owner: owner }
            VulkanWindowTarget.SecondaryStartupForTest = () -> {
                entered.Set()
                release.Wait()
            }
            try {
                child.Open()
                Assert.False(child.IsVisible)
                let startDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
                while !entered.IsSet && Stopwatch.GetTimestamp() < startDeadline {
                    owner.PumpScheduled(0.0)
                    child.PumpScheduled(0.0)
                    Thread.Sleep(1)
                }
                Assert.True(entered.IsSet)
                child.Size = LayoutSize(360, 180)
                child.VSync = false
                if closeEarly {
                    child.RequestClose()
                    child.PumpScheduled(0.0)
                    owner.PumpScheduled(0.0)
                    Assert.True(child.IsOpen && !child.IsVisible)
                } else {
                    WindowReadbackTestFixture.CaptureTarget(child)!!.HoldNextQueueSubmitForTest()
                }
                release.Set()
                if closeEarly {
                    let closeDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5L
                    while child.IsOpen && Stopwatch.GetTimestamp() < closeDeadline {
                        SdlRuntime.PumpEvents(Int32.MaxValue)
                        owner.PumpScheduled(0.0)
                        child.PumpScheduled(0.0)
                        Thread.Sleep(1)
                    }
                    Assert.False(child.IsOpen)
                } else {
                    let target = WindowReadbackTestFixture.CaptureTarget(child)!!
                    let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
                    while !VulkanSharedRuntime.WaitForHeldQueueCallForTest(0) && Stopwatch.GetTimestamp() < deadline {
                        owner.PumpScheduled(0.0)
                        child.PumpScheduled(0.0)
                        Thread.Sleep(1)
                    }
                    Assert.True(VulkanSharedRuntime.WaitForHeldQueueCallForTest(0))
                    child.VSync = true
                    VulkanSharedRuntime.ReleaseHeldQueueCallForTest()
                    let readyDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
                    while target.StartupPending && Stopwatch.GetTimestamp() < readyDeadline {
                        SdlRuntime.PumpEvents(Int32.MaxValue)
                        owner.PumpScheduled(0.0)
                        child.PumpScheduled(0.0)
                        Thread.Sleep(1)
                    }
                    Assert.False(target.StartupPending)
                    WindowReadbackTestFixture.ForceRender(child, 0.0, 10.0)
                    Assert.True(child.IsVisible)
                    Assert.Equal(expectedMode, target.CurrentPresentMode)
                }
            } finally {
                release.Set()
                VulkanSharedRuntime.ReleaseHeldQueueCallForTest()
                VulkanWindowTarget.SecondaryStartupForTest = nil
                CloseWindow(child)
            }
        }
        let failed = Window{ Title: "Goo failed startup", Root: ActivationTestCell{}, Size: LayoutSize(320, 100), Owner: owner }
        VulkanWindowTarget.SecondaryStartupForTest = () -> { throw InvalidOperationException("secondary-startup-failure") }
        var observed = false
        let notify Action[GraphicsUnavailableEventArgs] = args -> {
            if args.Reason == "secondary-startup-failure"
                && args.AffectedWindows.Count == 1
                && args.AffectedWindows[0] == failed
                && !args.AffectedWindowsUseSoftwareRenderer
                && !args.NewWindowsUseSoftwareRenderer {
                observed = true
            }
        }
        Application.GraphicsUnavailable += notify
        try {
            failed.Open()
            let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
            while (!observed || failed.IsOpen) && Stopwatch.GetTimestamp() < deadline {
                failed.Pump(0.0)
                Thread.Sleep(1)
            }
            Assert.True(observed && !failed.IsOpen && !failed.IsVisible && owner.IsOpen)
        } finally {
            Application.GraphicsUnavailable -= notify
            VulkanWindowTarget.SecondaryStartupForTest = nil
            CloseWindow(failed)
        }
    }

    @Fact
    func NativeMenuShortcutItemAndMessageBoxButtonHelpersPopulateFields() {
        let plainShortcut = NativeMenuShortcut("k")
        Assert.Equal("k", plainShortcut.Key)
        Assert.Equal(default(KeyModifiers), plainShortcut.Modifiers)

        let primaryShortcut = NativeMenuShortcut.Primary("s", shift: true, alt: true)
        Assert.Equal("s", primaryShortcut.Key)
        Assert.True(primaryShortcut.Modifiers.HasShift)
        Assert.True(primaryShortcut.Modifiers.HasAlt)
        Assert.True(primaryShortcut.Modifiers.HasPrimary)

        let leaf = NativeMenuItem("save", "Save", primaryShortcut, enabled: false, isChecked: true)
        Assert.Equal("save", leaf.Id)
        Assert.Equal("Save", leaf.Text)
        Assert.Equal(primaryShortcut, leaf.Shortcut)
        Assert.False(leaf.Enabled)
        Assert.True(leaf.Checked)
        Assert.False(leaf.Separator)
        Assert.Empty(leaf.Items)

        let separator = NativeMenuItem.CreateSeparator()
        Assert.True(separator.Separator)
        Assert.Equal("", separator.Id)
        Assert.Empty(separator.Items)

        let submenu = NativeMenuItem.Submenu("file", "File", leaf, separator)
        Assert.Equal("file", submenu.Id)
        Assert.Equal("File", submenu.Text)
        Assert.Equal(2, submenu.Items.Count)
        Assert.Same(leaf, submenu.Items[0])
        Assert.Same(separator, submenu.Items[1])

        let button = MessageBoxButton(42, "Confirm", isDefault: true, isCancel: false)
        Assert.Equal(42, button.Id)
        Assert.Equal("Confirm", button.Text)
        Assert.True(button.Default)
        Assert.False(button.Cancel)

        Assert.Throws[ArgumentOutOfRangeException](() -> Application.AcquireSingleInstance(0.0))
    }

    private func PumpFor(window Window, ticks int64) {
        let deadline = Stopwatch.GetTimestamp() + ticks
        while Stopwatch.GetTimestamp() < deadline {
            window.Pump(0.0)
            Thread.Sleep(1)
        }
    }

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

private class ActivationTestCell : Cell {
    internal let Entry ElementHandle = ElementHandle()
    protected override func Build() Blob -> TextEntry{ Handle: Entry, Value: "Activation preserves this editor", Width: 280, Height: 40 }
}

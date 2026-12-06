package Goo.CoreBehaviorTests

import Default
import Goo
import Goo.Gestures
import System
import System.Collections.Generic
import System.IO
import System.Threading
import System.Threading.Tasks
import Xunit

class ExplicitKeyBindingTests {
    @Theory
    @InlineData(false)
    @InlineData(true)
    func PrimaryBindingsUseExactPlatformModifiers(mac bool) {
        let saved = InputPolicy.Mac
        InputPolicy.Mac = mac
        let handle = ElementHandle()
        var presses = 0
        let window = Window{Root: ExplicitKeyBindingTests.BuildCell(() -> Container{
            Handle: handle, Focusable: true,
            KeyBindings: []KeyBinding{
                KeyBinding(Key.S, KeyModifiers.Primary, () -> presses++),
                KeyBinding(Key.Z, KeyModifiers.PrimaryShift, () -> presses += 10)
            }
        })}
        try {
            Assert.Equal(KeyModifiers{}, KeyModifiers.None)
            Assert.Equal(KeyModifiers{Ctrl: !mac, Super: mac}, KeyModifiers.Primary)
            Assert.Equal(KeyModifiers{Ctrl: !mac, Super: mac, Shift: true}, KeyModifiers.PrimaryShift)
            Assert.False(KeyModifiers.None.HasPrimary)
            Assert.True(KeyModifiers.Primary.HasPrimary)
            Assert.True(KeyModifiers.PrimaryShift.HasPrimary)
            Assert.True(KeyModifiers{Ctrl: true, Super: true, Alt: true, Shift: true}.HasPrimary)
            Assert.False(KeyModifiers{Ctrl: mac, Super: !mac, Shift: true}.HasPrimary)
            window.UpdateTree()
            Assert.True(handle.Focus())
            ExplicitKeyBindingTests.Press(window.PlatformInput, Key.S, KeyModifiers.Primary)
            ExplicitKeyBindingTests.Press(window.PlatformInput, Key.S, KeyModifiers.PrimaryShift)
            ExplicitKeyBindingTests.Press(window.PlatformInput, Key.Z, KeyModifiers.PrimaryShift)
            Assert.Equal(11, presses)
            InputPolicy.Mac = !mac
            Assert.Equal(KeyModifiers{Ctrl: mac, Super: !mac}, KeyModifiers.Primary)
            Assert.Equal(mac, KeyModifiers{Ctrl: true}.HasPrimary)
            Assert.Equal(!mac, KeyModifiers{Super: true}.HasPrimary)
        } finally {
            window.Close()
            InputPolicy.Mac = saved
        }
    }

    @Theory
    @InlineData(0, true)
    @InlineData(1, true)
    @InlineData(2, false)
    @InlineData(3, true)
    @InlineData(4, false)
    @InlineData(5, false)
    func FocusAndKeyEventsReportTextEditing(kind int32, editsText bool) {
        using let controller = TextEditorController(TextDocument("text"))
        let handle = ElementHandle()
        var observed = false
        var calls = 0
        var window Window?
        window = Window{Root: ExplicitKeyBindingTests.BuildCell(() -> Container{
            OnKeyDown: (e KeyEvent) -> {
                observed = e.TargetEditsText
                Assert.Equal(e.TargetEditsText, window!!.Focus.EditsText)
                calls++
            },
            Children: []Blob{
                if kind == 0 || kind == 5 { cast[Blob](TextEntry{Handle: handle, Value: "text", ReadOnly: kind == 5}) }
                else if kind == 1 || kind == 2 {
                    cast[Blob](TextEditor(){Controller = controller, Handle = handle, ReadOnly = kind == 2})
                } else if kind == 3 {
                    cast[Blob](Container{Handle: handle, Focusable: true, OnTextInput: (_ string) -> {}})
                } else { cast[Blob](Button{Handle: handle}) }
            }
        })}
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            Assert.Equal(editsText, window.Focus.EditsText)
            ExplicitKeyBindingTests.Press(window.PlatformInput, Key.F1)
            Assert.Equal(1, calls)
            Assert.Equal(editsText, observed)
            window.Focus.Clear()
            Assert.False(window.Focus.EditsText)
            Assert.Null(window.Focus.Editor)
            Assert.Null(window.Focus.Selection)
        } finally { window.Close() }
    }

    @Fact
    func PointerDragDeclarationsRejectInvalidValues() {
        let blob = Container{}
        for threshold in []float64{-1, Double.NaN, Double.PositiveInfinity, Double.NegativeInfinity} {
            let error = Assert.Throws[ArgumentOutOfRangeException](() -> { blob.PointerDragThreshold = threshold })
            Assert.Equal("PointerDragThreshold", error.ParamName)
        }
        for axis in []LayoutAxis{LayoutAxis(-1), LayoutAxis(2)} {
            let error = Assert.Throws[ArgumentOutOfRangeException](() -> { blob.PointerDragAxis = axis })
            Assert.Equal("PointerDragAxis", error.ParamName)
        }
        for threshold in []float64{0, 8, Double.MaxValue} {
            blob.PointerDragThreshold = threshold
            Assert.Equal(threshold, blob.PointerDragThreshold)
        }
        for axis in []LayoutAxis?{nil, LayoutAxis.Horizontal, LayoutAxis.Vertical} {
            blob.PointerDragAxis = axis
            Assert.Equal(axis, blob.PointerDragAxis)
        }
    }

    @Fact
    func InputDeclarationsStayFixedAfterHandOff() {
        let handle = ElementHandle()
        var presses = 0
        let bindings = []KeyBinding{KeyBinding(Key.F1, KeyModifiers.None, () -> { presses++ })}
        let pan = PanGesture((_ PanGestureEvent) -> {})
        let gestures = List[GestureRecognizer](){pan}
        let source = DragSource((_ DragStartEvent) -> DragData("payload", DragEffect.Copy))
        let target = DropTarget((_ DragEvent) -> DragEffect.Copy)
        let blob = Container{Handle: handle, Focusable: true, KeyBindings: bindings,
            LayoutTransition: LayoutTransition(100, Easing.Linear),
            DragSource: source, DropTarget: target, Gestures: gestures}
        let window = Window{Root: ExplicitKeyBindingTests.BuildCell(() -> blob)}
        try {
            window.UpdateTree()
            bindings[0] = KeyBinding(Key.F1, KeyModifiers.None, () -> { presses += 10 })
            blob.KeyBindings!![0] = bindings[0]
            gestures.Clear()
            Assert.Same(pan, Assert.Single(blob.Gestures!!))
            Assert.Throws[NotSupportedException](() -> (blob.Gestures as IList[GestureRecognizer])!!.Clear())
            for change in []Action{
                () -> { blob.KeyBindings = bindings },
                () -> { blob.LayoutTransition = LayoutTransition(200, Easing.Linear) },
                () -> { blob.DragSource = nil }, () -> { blob.DropTarget = nil },
                () -> { blob.Gestures = nil },
            } {
                Assert.Contains("modified after it was returned to Goo", Assert.Throws[InvalidOperationException](change).Message)
            }
            Assert.True(handle.Focus())
            ExplicitKeyBindingTests.Press(window.PlatformInput, Key.F1)
            Assert.Equal(1, presses)
            Assert.Equal(100.0, blob.LayoutTransition!!.DurationMs)
            Assert.Same(source, blob.DragSource)
            Assert.Same(target, blob.DropTarget)
        } finally { window.Close() }
    }

    @Fact
    func CloseDrainBoundRequiresOwnerThread() {
        using let host = TestClipboardHost()
        let window = Window()
        host.Resize(100, 40, 100, 40)
        window.Attach(host)
        try {
            window.CloseDrainMs = 25
            var failure Exception?
            let worker = Thread(() -> {
                try { window.CloseDrainMs = 0 } catch (error Exception) { failure = error }
            })
            worker.Start()
            Assert.True(worker.Join(TimeSpan.FromSeconds(5)))
            Assert.Contains("Window.CloseDrainMs", Assert.IsType[InvalidOperationException](failure).Message)
            Assert.Equal(25.0, window.CloseDrainMs)
        } finally { window.Close() }
    }

    @Fact
    func WindowModifiersFollowDispatchAndRetainLastStateForActivation() {
        let handle = ElementHandle()
        let seen = List[KeyModifiers]()
        var window Window?
        window = Window{Size: LayoutSize(100, 40), Root: ExplicitKeyBindingTests.BuildCell(() -> Button{
            Handle: handle, Width: 100, Height: 40,
            OnClick: () -> seen.Add(window!!.Modifiers),
            OnKeyDown: (e KeyEvent) -> Assert.Equal(e.Modifiers, window!!.Modifiers),
            OnPointerMove: (e PointerEvent) -> Assert.Equal(e.Modifiers, window!!.Modifiers),
            KeyBindings: []KeyBinding{KeyBinding(Key.Enter, KeyModifiers.Primary, () -> { handle.Activate() })}
        })}
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            let input = window.PlatformInput
            input.KeyPress(Key.Enter, KeyModifiers.Primary)
            input.KeyRelease(Key.Enter, KeyModifiers{Shift: true})
            Assert.Equal(KeyModifiers{Shift: true}, window.Modifiers)
            Assert.True(handle.Activate())
            input.PointerPress(0, PointerDevice.Mouse, 5, 5, PointerButton.Primary, KeyModifiers{Alt: true}, 1)
            input.PointerRelease(0, PointerDevice.Mouse, 5, 5, PointerButton.Primary, KeyModifiers{Alt: true}, 0)
            input.PointerMotionFrame([]QueuedPointerEvent{
                QueuedPointerEvent{PointerId: 0, Device: PointerDevice.Mouse, X: 5, Y: 5, Modifiers: KeyModifiers.Primary},
                QueuedPointerEvent{PointerId: 0, Device: PointerDevice.Mouse, X: 6, Y: 5, Modifiers: KeyModifiers.PrimaryShift}
            })
            Assert.Equal(KeyModifiers.PrimaryShift, window.Modifiers)
            Assert.Equal([]KeyModifiers{KeyModifiers.Primary, KeyModifiers{Shift: true}, KeyModifiers{Alt: true}}, seen)
            input.FocusLost()
            Assert.Equal(KeyModifiers.None, window.Modifiers)
        } finally { window.Close() }
    }

    @Fact
    func PlatformOpenReportsHandlerLaunchAndFailure() {
        if !OperatingSystem.IsLinux() { return }
        let directory = Path.Combine(AppContext.BaseDirectory, "platform-open-" + Guid.NewGuid().ToString("N"))
        let path = Environment.GetEnvironmentVariable("PATH")
        Directory.CreateDirectory(directory)
        try {
            let handler = Path.Combine(directory, "xdg-open")
            File.CreateSymbolicLink(handler, "/usr/bin/true")
            Environment.SetEnvironmentVariable("PATH", directory)
            let started = Platform.OpenAsync("https://example.invalid/").GetAwaiter().GetResult()
            Assert.Equal(PlatformOpenStatus.Success, started.Status)
            File.Delete(handler)
            let failed = Platform.OpenAsync("/absolute/missing/path").GetAwaiter().GetResult()
            Assert.Equal(PlatformOpenStatus.Failed, failed.Status)
            Assert.NotEmpty(failed.Error)
        } finally {
            Environment.SetEnvironmentVariable("PATH", path)
            Directory.Delete(directory, true)
        }
    }

    @Fact
    func WindowScalarsKeepDoublePrecisionAndResizeInLayoutUnits() {
        let value = 1.234567890123
        let preferences = PlatformPreferences{TextScaleFactor: value}
        Assert.Equal(value, preferences.TextScaleFactor!!)
        let display = WindowDisplay(WindowDisplayId{}, "display", ElementRect{}, nil, value)
        Assert.Equal(value, display.ContentScale)
        var position = Point{}
        let window = Window{Size: LayoutSize(100, 40), Decorated: false, UiScale: value,
            Root: ExplicitKeyBindingTests.BuildCell(() -> Container{OnPointerDown: (e PointerEvent) -> { position = e.WindowPosition }})}
        try {
            window.WheelScrollScale = value
            window.DragStartDistance = value
            window.ResizeBand = 8.123456789012
            window.UpdateTree()
            Assert.Equal(value, window.UiScale)
            Assert.Equal(value, window.PixelScale)
            Assert.Equal(value, window.WheelScrollScale)
            Assert.Equal(value, window.DragStartDistance)
            Assert.Equal(8.123456789012, window.ResizeBand)
            Assert.Equal(WindowHitResult.Left, window.hitTest(9, 24))
            Assert.Equal(WindowHitResult.Normal, window.hitTest(11, 24))
            window.UiScale = 1.25
            window.UpdateTree()
            window.PlatformInput.PointerPress(0, PointerDevice.Mouse, 1.25000007, 6.25,
                PointerButton.Primary, KeyModifiers.None, 1.0F)
            Assert.Equal(1.0, position.X)
            window.PlatformInput.PointerRelease(0, PointerDevice.Mouse, 1.25000007, 6.25,
                PointerButton.Primary, KeyModifiers.None, 0.0F)
        } finally { window.Close() }
    }

    @Theory
    @InlineData(0, GestureCancelReason.PointerCanceled)
    @InlineData(1, GestureCancelReason.FocusLost)
    @InlineData(2, GestureCancelReason.OwnerUnavailable)
    @InlineData(3, GestureCancelReason.OwnerUnavailable)
    @InlineData(4, GestureCancelReason.Explicit)
    func PointerDragReportsCancellationReason(mode int32, reason GestureCancelReason) {
        let events = List[PointerDragEvent]()
        var available = true
        let window = Window{Size: LayoutSize(100, 40), Root: ExplicitKeyBindingTests.BuildCell(() ->
            if mode == 2 && !available { cast[Blob](Text{Content: "removed"}) }
            else { cast[Blob](Container{
                Width: 100, Height: 40, Disabled: mode == 3 && !available,
                OnPointerMove: (e PointerEvent) -> { if mode == 4 && e.WindowPosition.X >= 10 { e.ReleaseCapture() } },
                OnPointerDrag: (e PointerDragEvent) -> events.Add(e)
            }) }
        )}
        try {
            window.UpdateTree()
            let input = window.PlatformInput
            input.PointerPress(0, PointerDevice.Mouse, 5, 5, PointerButton.Primary, KeyModifiers.None, 1)
            input.PointerMove(0, PointerDevice.Mouse, 6, 5, KeyModifiers.None, 1)
            Assert.Single(events)
            Assert.Equal(GesturePhase.Started, events[0].Phase)
            Assert.Equal(GestureCancelReason.None, events[0].Reason)
            if mode == 0 { input.PointerCancel(0, PointerDevice.Mouse) }
            else if mode == 1 { input.FocusLost() }
            else if mode == 4 { input.PointerMove(0, PointerDevice.Mouse, 10, 5, KeyModifiers.None, 1) }
            else {
                available = false
                window.Root!!.Rebuild()
                window.UpdateTree()
            }
            Assert.Equal(GesturePhase.Canceled, events[events.Count - 1].Phase)
            Assert.Equal(reason, events[events.Count - 1].Reason)
        } finally { window.Close() }
    }

    @Theory
    @InlineData(false)
    @InlineData(true)
    func ClipboardCancellationDropsLateNativeResults(preCanceled bool) {
        using let host = TestClipboardHost()
        using let cancellation = CancellationTokenSource()
        let window = Window()
        host.Resize(100, 40, 100, 40)
        window.Attach(host)
        try {
            if preCanceled { cancellation.Cancel() }
            let read = window.Clipboard.ReadDataAsync([]string{"text/plain"}, cancellation.Token)
            let write = window.Clipboard.WriteAsync(TransferData([]TransferRepresentation{}, []Uri{Uri("file:///clipboard")}), cancellationToken: cancellation.Token)
            cancellation.Cancel()
            Assert.ThrowsAny[OperationCanceledException](() -> { read.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() })
            Assert.ThrowsAny[OperationCanceledException](() -> { write.WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult() })
            Assert.True(read.IsCanceled)
            Assert.True(write.IsCanceled)
            host.PendingRead.SetResult(ClipboardDataResult(ClipboardReadStatus.Success, TransferData.Empty))
            host.PendingWrite.SetResult(ClipboardWriteResult(DataTransferStatus.Success))
            Assert.True(read.IsCanceled)
            Assert.True(write.IsCanceled)
            Assert.Equal(preCanceled ? 0 : 1, host.DataReads)
            Assert.Equal(preCanceled ? 0 : 1, host.DataWrites)
        } finally { window.Close() }
    }

    @Fact
    func ClipboardTextDistinguishesEmptySuccessAndLimits() {
        using let host = TestClipboardHost{Text: ""}
        let window = Window()
        host.Resize(100, 40, 100, 40)
        window.Attach(host)
        Assert.Equal(ClipboardReadStatus.Empty, window.Clipboard.ReadText().Status)
        Assert.Equal(DataTransferStatus.Success, window.Clipboard.WriteText("copied text").Status)
        let read = window.Clipboard.ReadText()
        Assert.Equal(ClipboardReadStatus.Success, read.Status)
        Assert.Equal("copied text", read.Text)
        host.Text = String(char(0x0800), ClipboardTransfer.MaxTextBytes / 3 + 1)
        Assert.Equal(ClipboardReadStatus.TooLarge, window.Clipboard.ReadText().Status)
        window.RequestClose()
    }

    @Fact
    func ClipboardTextReportsUnsupportedEmbeddedServices() {
        using let host = ElementHandleEmbeddedHost()
        let window = Window()
        host.Resize(100, 40, 100, 40)
        window.Attach(host)
        Assert.Equal(ClipboardReadStatus.Unsupported, window.Clipboard.ReadText().Status)
        Assert.Equal(DataTransferStatus.Unsupported, window.Clipboard.WriteText("value").Status)
        window.RequestClose()
    }

    @Fact
    func ClipboardTextReportsNativeFailureAndRequiresOpenOwner() {
        using let host = TestClipboardHost()
        let window = Window()
        let clipboard = window.Clipboard
        Assert.Same(clipboard, window.Clipboard)
        Assert.Throws[InvalidOperationException](() -> clipboard.ReadText())
        host.Resize(100, 40, 100, 40)
        window.Attach(host)
        let read = clipboard.ReadText()
        Assert.Equal(ClipboardReadStatus.Failed, read.Status)
        Assert.Equal("", read.Text)
        Assert.Equal("Clipboard read unavailable", read.Error)
        let written = clipboard.WriteText("value")
        Assert.Equal(DataTransferStatus.Failed, written.Status)
        Assert.Equal("Clipboard write unavailable", written.Error)
        Assert.Throws[ArgumentNullException](() -> clipboard.WriteText(nil))
        Assert.Equal(1, host.Reads)
        Assert.Equal(1, host.Writes)
        host.Dispose()
        Assert.Throws[InvalidOperationException](() -> clipboard.ReadText())
    }

    @Fact
    func LayoutOnlyEmbeddedHostKeepsKeyboardFocusVisible() {
        using let host = ElementHandleEmbeddedHost()
        let handle = ElementHandle()
        let window = Window{Root: ExplicitKeyBindingTests.BuildCell(() -> Button{Handle: handle})}
        host.Resize(100, 40, 100, 40)
        window.Attach(host)
        host.RenderFrame(0.0)
        host.SetFocused(true)
        ExplicitKeyBindingTests.Press(window.PlatformInput, Key.Tab)
        Assert.False(host.IsPresentationAttached)
        Assert.True(window.IsFocused)
        Assert.True(handle.AttachedNode()!!.FocusVisible)
        host.Suspend()
        Assert.False(window.IsFocused)
        Assert.False(handle.AttachedNode()!!.FocusVisible)
    }

    @Theory
    @InlineData(false, false)
    @InlineData(true, false)
    @InlineData(false, true)
    @InlineData(true, true)
    func ClipboardFailuresPreserveSelectionAndInput(editor bool, native bool) -> UiTestThread.Run(() -> {
        using let controller = TextEditorController(TextDocument("keep"))
        using let host = TestClipboardHost()
        let handle = ElementHandle()
        let primary = KeyModifiers{Ctrl: !InputPolicy.Mac, Super: InputPolicy.Mac}
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(() -> if editor {
                cast[Blob](TextEditor(){Controller = controller, Handle = handle})
            } else {
                cast[Blob](TextEntry{Value: "keep", Handle: handle})
            })
        }
        try {
            if native { window.Open() }
            else {
                host.Resize(320, 120, 320, 120)
                window.Attach(host)
            }
            window.UpdateTree()
            Assert.True(handle.Focus())
            let input = window.PlatformInput
            Assert.True(window.Focus.SetSelection(4, 0))
            var writable = false
            if native {
                let written = window.Clipboard.WriteText("keep")
                writable = written.Status == DataTransferStatus.Success
                Assert.DoesNotContain("zwp_text_input_v3", written.Error)
            }
            let commands = List[TextCommandKind]()
            controller.OnCommand = (e TextCommandEvent) -> commands.Add(e.Command.Kind)
            for key in []Key{Key.C, Key.X, Key.V} {
                ExplicitKeyBindingTests.Press(input, key, primary)
                Assert.True(window.IsOpen)
                if key == Key.C || !writable {
                    Assert.Equal("keep", window.Focus.Editor!!.Text)
                    Assert.Equal(4, window.Focus.Editor!!.SelectionStart)
                    Assert.Equal(0, window.Focus.Editor!!.SelectionEnd)
                } else {
                    Assert.Equal(if key == Key.X { "" } else { "keep" }, window.Focus.Editor!!.Text)
                }
            }
            if editor {
                Assert.Equal([]TextCommandKind{TextCommandKind.Copy, TextCommandKind.Cut, TextCommandKind.Paste}, commands)
            }
            if !native {
                Assert.Equal(2, host.Writes)
                Assert.Equal(1, host.Reads)
                Assert.False(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Undo}))
            }
            input.CommitText("active")
            Assert.Equal(if writable { "keepactive" } else { "active" }, window.Focus.Editor!!.Text)
            if native { Console.WriteLine("Native clipboard copy, cut and paste passed, writable=" + writable.ToString()) }
        } finally {
            window.Close()
        }
    })

    @Fact
    func PublicPastePreservesInterceptionCompositionAndUndo() {
        using let controller = TextEditorController(TextDocument(""))
        let handle = ElementHandle()
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(() -> TextEditor(){Controller = controller, Handle = handle})
        }
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            let input = window.PlatformInput
            input.CommitText("a")
            Assert.Equal("a", controller.Document.GetText())
            let seen = List[TextCommandKind]()
            controller.OnCommand = (e TextCommandEvent) -> seen.Add(e.Command.Kind)
            window.InputForTest.SetClipboardFallback("b")
            Assert.True(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Paste}))
            Assert.Equal([]TextCommandKind{TextCommandKind.Paste}, seen)
            Assert.Equal("ab", controller.Document.GetText())
            window.Focus.Execute(TextCommand{Kind: TextCommandKind.Undo})
            Assert.Equal("a", controller.Document.GetText())
            input.SetComposition("preedit", 0, 0)
            controller.OnCommand = (e TextCommandEvent) -> {
                if e.Command.Kind == TextCommandKind.Paste {
                    e.Cancel = true
                }
            }
            Assert.False(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Paste, Text: "rejected"}))
            Assert.Equal("a", controller.Document.GetText())
            Assert.NotNull(controller.Composition)
            Assert.Equal("preedit", controller.Composition!!.Text)
        } finally {
            window.Close()
        }
    }

    @Theory
    @InlineData(false)
    @InlineData(true)
    func OversizedPasteDoesNotReplaceSelection(editor bool) {
        using let controller = TextEditorController(TextDocument("keep"))
        let handle = ElementHandle()
        var value = "keep"
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> if editor {
                    cast[Blob](TextEditor(){Controller = controller, Handle = handle})
                } else {
                    cast[Blob](
                        TextEntry{
                            Handle: handle,
                            Value: value,
                            OnChange: (next string) -> {
                                value = next
                            }
                        }
                    )
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            let input = window.PlatformInput
            window.Focus.Execute(TextCommand{Kind: TextCommandKind.SelectAll})
            var intercepted = 0
            if editor {
                controller.OnCommand = (e TextCommandEvent) -> {
                    intercepted++
                    e.Cancel = true
                }
            }
            for text in[]string{String('\t', 16777217), String('é', 8388609)} {
                window.InputForTest.SetClipboardFallback(text)
                let before = intercepted
                Assert.False(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Paste}))
                Assert.False(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Paste, Text: text}))
                Assert.Equal(before + (if editor { 1 } else { 0 }), intercepted)
                Assert.Equal(
                    "keep",
                    if editor {
                        controller.Document.GetText()
                    } else {
                        value
                    }
                )
            }
            window.InputForTest.SetClipboardFallback("ok")
            controller.OnCommand = nil
            Assert.True(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Paste}))
            Assert.Equal(
                "ok",
                if editor {
                    controller.Document.GetText()
                } else {
                    value
                }
            )
        } finally {
            window.Close()
        }
    }

    @Theory
    @InlineData(false, "a😀b", int32(2), int32(3))
    @InlineData(true, "a😀b", int32(2), int32(3))
    @InlineData(false, "aéb", int32(2), int32(3))
    @InlineData(true, "aéb", int32(2), int32(3))
    func AccessibilitySelectionSnapsToGraphemesBeforeCopyAndPaste(
        editor bool,
        content string,
        interior int32,
        end int32
    ) {
        using let controller = TextEditorController(TextDocument(content))
        let handle = ElementHandle()
        var value = content
        let adapter = AccessibilityTestAdapter()
        let window = Window{
            Size: LayoutSize(320, 120),
            AccessibilityAdapter: adapter,
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> if editor {
                    cast[Blob](TextEditor(){Controller = controller, Handle = handle})
                } else {
                    cast[Blob](
                        TextEntry{
                            Handle: handle,
                            Value: value,
                            OnChange: (next string) -> {
                                value = next
                            }
                        }
                    )
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            let id = adapter.Tree!!.Root!!.Id
            Assert.True(window.PerformAccessibilityAction(id, AccessibilityActionRequest.SetSelection(interior, 0)))
            var snapshot = window.InputForTest.EditorSnapshot()!!
            Assert.Equal(1, snapshot.SelectionStart)
            Assert.Equal(1, snapshot.SelectionEnd)
            for (start, stop) in[](int32, int32){(1, interior), (interior, end)} {
                for caret in[]int32{start, stop} {
                    Assert.True(
                        window.PerformAccessibilityAction(
                            id,
                            AccessibilityActionRequest.SetSelection(start, stop - start, caret)
                        )
                    )
                    snapshot = window.InputForTest.EditorSnapshot()!!
                    Assert.Equal(
                        if caret == start {
                            end
                        } else {
                            1
                        },
                        snapshot.SelectionStart
                    )
                    Assert.Equal(
                        if caret == start {
                            1
                        } else {
                            end
                        },
                        snapshot.SelectionEnd
                    )
                }
            }
            let input = window.PlatformInput
            Assert.True(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Copy}))
            Assert.True(window.Focus.Execute(TextCommand{Kind: TextCommandKind.SelectAll}))
            Assert.True(window.Focus.Execute(TextCommand{Kind: TextCommandKind.Paste}))
            Assert.Equal(
                content.Substring(1, end - 1),
                if editor {
                    controller.Document.GetText()
                } else {
                    value
                }
            )
        } finally {
            window.Close()
        }
    }

    @Fact
    func TextEditingIsBuiltInAndButtonActivationRequiresBindings() {
        let entry = ElementHandle()
        let button = ElementHandle()
        var value = "original"
        var submissions = 0
        var clicks = 0
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> Container{
                    Children: []Blob{
                        TextEntry{
                            Handle: entry,
                            Value: value,
                            Height: 30,
                            OnChange: (next string) -> {
                                value = next
                            },
                            OnSubmit: (_ string) -> submissions++
                        },
                        Button{Handle: button, Height: 30, OnClick: () -> clicks++}
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(entry.Focus())
            let input = window.PlatformInput
            window.Focus.Execute(TextCommand{Kind: TextCommandKind.MoveDocumentEnd})
            input.CommitText("X")
            for key in[]Key{Key.Backspace, Key.Enter, Key.Tab, Key.Escape} {
                input.KeyPress(key, default(KeyModifiers))
                input.KeyRelease(key)
            }
            Assert.Equal("original", value)
            Assert.Equal(1, submissions)
            Assert.Null(window.Focus.Editor)
            Assert.True(entry.Focus())
            input.CommitText("X")
            input.KeyPress(Key.Escape, default(KeyModifiers))
            input.KeyRelease(Key.Escape)
            Assert.Equal("original", value)
            Assert.Null(window.Focus.Editor)
            Assert.True(button.Focus())
            for key in[]Key{Key.Enter, Key.Space} {
                input.KeyPress(key, default(KeyModifiers))
                input.KeyRelease(key)
            }
            Assert.Equal(0, clicks)
            Assert.True(button.Activate())
            Assert.Equal(1, clicks)
        } finally {
            window.Close()
        }
    }

    @Fact
    func ExplicitBindingsRepeatOnAnyPrimitiveAndCleanUpPresses() {
        let handle = ElementHandle()
        let other = ElementHandle()
        var presses = 0
        var releases = 0
        var clicks = 0
        var block = false
        var failRelease = false
        let events = List[string]()
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> Container{
                    OnKeyDown: (e KeyEvent) -> {
                        var e = e
                        events.Add("parent")
                        if block {
                            e.PreventDefault()
                        }
                    },
                    Children: []Blob{
                        Button{
                            Handle: handle,
                            Height: 30,
                            OnClick: () -> clicks++,
                            OnKeyDown: (_ KeyEvent) -> events.Add("button"),
                            OnKeyUp: (_ KeyEvent) -> {
                                if failRelease {
                                    throw InvalidOperationException("release")
                                }
                            },
                            KeyBindings: []KeyBinding{
                                KeyBinding{
                                    Key: Key.H,
                                    Repeat: true,
                                    OnPress: () -> {
                                        presses++
                                        events.Add("action")
                                    }
                                },
                                KeyBinding{
                                    Key: Key.J,
                                    Modifiers: KeyModifiers{Ctrl: true},
                                    OnPress: () -> handle.BeginPress(),
                                    OnRelease: () -> {
                                        releases++
                                        handle.EndPress(true)
                                    }
                                }
                            }
                        },
                        Container{Handle: other, Focusable: true, Height: 30}
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            let input = window.PlatformInput
            input.KeyPress(Key.H, default(KeyModifiers))
            Assert.Equal([]string{"button", "parent", "action"}, events)
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal(2, presses)
            input.KeyRelease(Key.H)
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal(2, presses)
            block = true
            input.KeyPress(Key.H, default(KeyModifiers))
            Assert.Equal(2, presses)
            block = false
            input.KeyPress(Key.J, KeyModifiers{Ctrl: true})
            Assert.True(handle.AttachedNode()!!.Pressed)
            input.KeyRelease(Key.J)
            Assert.Equal(1, releases)
            Assert.Equal(1, clicks)
            Assert.False(handle.AttachedNode()!!.Pressed)
            input.KeyPress(Key.J, KeyModifiers{Ctrl: true})
            failRelease = true
            Assert.Throws[InvalidOperationException](() -> input.KeyRelease(Key.J))
            Assert.False(handle.AttachedNode()!!.Pressed)
            failRelease = false
            input.KeyPress(Key.J, KeyModifiers{Ctrl: true})
            Assert.True(other.Focus())
            input.KeyRelease(Key.J)
            Assert.Equal(1, clicks)
            Assert.False(handle.AttachedNode()!!.Pressed)
            Assert.True(handle.Focus())
            input.KeyPress(Key.J, KeyModifiers{Ctrl: true})
            Assert.True(other.Focus())
            Assert.True(handle.Focus())
            input.KeyRelease(Key.J)
            Assert.Equal(1, clicks)
            Assert.False(handle.AttachedNode()!!.Pressed)
            input.KeyPress(Key.H, default(KeyModifiers))
            Assert.True(other.Focus())
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal(3, presses)
            Assert.True(handle.Focus())
            input.KeyPress(Key.J, KeyModifiers{Ctrl: true})
            Assert.True(handle.AttachedNode()!!.Pressed)
            let bounds = other.BorderBox
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                bounds.X + 5.0,
                bounds.Y + 5.0,
                PointerButton.Primary,
                default(KeyModifiers),
                0.0F
            )
            Assert.True(other.AttachedNode()!!.Focused)
            Assert.False(handle.AttachedNode()!!.KeyboardPressed)
            Assert.False(handle.AttachedNode()!!.Pressed)
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                bounds.X + 5.0,
                bounds.Y + 5.0,
                PointerButton.Primary,
                default(KeyModifiers),
                0.0F
            )
            input.KeyRelease(Key.J)
            Assert.Equal(1, releases)
        } finally {
            window.Close()
        }
    }

    @Fact
    func MixedIngressKeepsTextAndPointerOrderAndRejectsStaleFocus() {
        let first = ElementHandle()
        let second = ElementHandle()
        var firstValue = ""
        var secondValue = ""
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> Container{
                    Children: []Blob{
                        TextEntry{
                            Handle: first,
                            Value: firstValue,
                            Width: 120,
                            Height: 30,
                            OnChange: (value string) -> {
                                firstValue = value
                            }
                        },
                        TextEntry{
                            Handle: second,
                            Value: secondValue,
                            Width: 120,
                            Height: 30,
                            OnChange: (value string) -> {
                                secondValue = value
                            }
                        }
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(first.Focus())
            let bounds = second.BorderBox
            let queued = window.InputForTest
            queued.QueueText("before")
            queued.QueuePointerPress(float32(bounds.X) + float32(5.0), float32(bounds.Y) + float32(5.0))
            queued.QueuePointerRelease(float32(bounds.X) + float32(5.0), float32(bounds.Y) + float32(5.0))
            queued.QueueText("after")
            window.PlatformInput.KeyRelease(Key.Unknown)
            Assert.Equal("before", firstValue)
            Assert.Equal("after", secondValue)
            queued.QueueText("stale")
            Assert.True(first.Focus())
            window.PlatformInput.KeyRelease(Key.Unknown)
            Assert.Equal("before", firstValue)
            Assert.Equal("after", secondValue)
        } finally {
            window.Close()
        }
    }

    @Fact
    func NestedInjectedInputRunsOnceAndKeepsOuterCancellation() {
        let handle = ElementHandle()
        let events = List[string]()
        var actions = 0
        var downs = 0
        var cancels = 0
        var releaseModifiers = default(KeyModifiers)
        var window Window? = nil
        window = Window{
            Size: LayoutSize(160, 80),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> Button{
                    Handle: handle,
                    Width: 100,
                    Height: 40,
                    OnKeyDown: (e KeyEvent) -> {
                        var e = e
                        events.Add(e.Key.ToString())
                        if e.Key == Key.A {
                            window!!.PlatformInput.KeyPress(Key.B, default(KeyModifiers))
                            e.PreventDefault()
                        }
                        if e.Key == Key.C && e.Repeat {
                            events.Add("repeat-start")
                            window!!.PlatformInput.KeyPress(Key.B, default(KeyModifiers))
                            window!!.PlatformInput.KeyRelease(Key.C)
                            events.Add("repeat-end")
                        }
                    },
                    OnKeyUp: (e KeyEvent) -> {
                        var e = e
                        releaseModifiers = e.Modifiers
                        if e.Key == Key.C {
                            events.Add("up:C")
                        }
                    },
                    KeyBindings: []KeyBinding{
                        KeyBinding{Key: Key.A, OnPress: () -> actions++},
                        KeyBinding{Key: Key.C, Repeat: true, OnPress: () -> { }}
                    },
                    OnPointerDown: (e PointerEvent) -> {
                        var e = e
                        downs++
                        e.Capture()
                        window!!.PlatformInput.PointerCancel(0, PointerDevice.Mouse)
                    },
                    OnPointerCancel: (_ PointerEvent) -> cancels++,
                    OnClick: () -> actions++
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(handle.Focus())
            let input = window.PlatformInput
            input.KeyPress(Key.A, default(KeyModifiers))
            Assert.Equal([]string{"A", "B"}, events)
            Assert.Equal(0, actions)
            input.KeyRelease(Key.A, KeyModifiers{Shift: true})
            Assert.True(releaseModifiers.Shift)
            input.KeyPress(Key.C, default(KeyModifiers))
            events.Clear()
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal([]string{"C", "repeat-start", "repeat-end", "B", "up:C"}, events)
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal(5, events.Count)
            events.Clear()
            window.InputForTest.QueueKeyPress(Key.C, default(KeyModifiers))
            window.InputForTest.FocusLost(window.Tree, Resolver())
            window.InputForTest.FocusGained()
            window.InputForTest.QueueKeyPress(Key.D, default(KeyModifiers))
            input.KeyRelease(Key.Unknown)
            Assert.Equal([]string{"C", "D"}, events)
            input.PointerPress(0, PointerDevice.Mouse, 10.0F, 10.0F, PointerButton.Primary, default(KeyModifiers), 0.0F)
            Assert.Equal(1, downs)
            Assert.Equal(1, cancels)
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                10.0F,
                10.0F,
                PointerButton.Primary,
                default(KeyModifiers),
                0.0F
            )
            Assert.Equal(0, actions)
            Assert.False(handle.AttachedNode()!!.Pressed)
        } finally {
            window.Close()
        }
    }

    @Fact
    func NestedFocusKeepsOuterControlAndBlurFailureStillReleasesPointer() {
        let first = ElementHandle()
        let second = ElementHandle()
        var outer = default(FocusEvent)
        var parents = 0
        var failBlur = false
        var cancels = 0
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> Container{
                    OnFocus: (_ FocusEvent) -> parents++,
                    Children: []Blob{
                        Button{
                            Handle: first,
                            Width: 100,
                            Height: 30,
                            OnFocus: (e FocusEvent) -> {
                                outer = e
                                second.Focus()
                            }
                        },
                        Button{
                            Handle: second,
                            Width: 100,
                            Height: 30,
                            OnFocus: (_ FocusEvent) -> outer.StopPropagation(),
                            OnBlur: (_ FocusEvent) -> {
                                if failBlur {
                                    throw InvalidOperationException("blur")
                                }
                            },
                            OnPointerDown: (e PointerEvent) -> e.Capture(),
                            OnPointerCancel: (_ PointerEvent) -> cancels++
                        }
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.False(first.Focus())
            Assert.True(second.AttachedNode()!!.Focused)
            Assert.Equal(1, parents)
            let bounds = second.BorderBox
            let input = window.PlatformInput
            input.PointerPress(
                0,
                PointerDevice.Mouse,
                bounds.X + 5.0,
                bounds.Y + 5.0,
                PointerButton.Primary,
                default(KeyModifiers),
                0.0F
            )
            failBlur = true
            Assert.Throws[InvalidOperationException](() -> input.FocusLost())
            Assert.Equal(1, cancels)
            Assert.False(second.AttachedNode()!!.Pressed)
            Assert.False(second.AttachedNode()!!.Focused)
            failBlur = false
            input.PointerRelease(
                0,
                PointerDevice.Mouse,
                bounds.X + 5.0,
                bounds.Y + 5.0,
                PointerButton.Primary,
                default(KeyModifiers),
                0.0F
            )
        } finally {
            window.Close()
        }
    }

    @Theory
    @InlineData(false, false, false)
    @InlineData(false, true, false)
    @InlineData(true, false, false)
    @InlineData(true, true, false)
    @InlineData(false, false, true)
    @InlineData(false, true, true)
    @InlineData(true, false, true)
    @InlineData(true, true, true)
    func DefaultEditingKeysPrecedeRootBindings(editor bool, legacyBindings bool, mac bool) {
        let saved = InputPolicy.Mac
        InputPolicy.Mac = mac
        using let controller = TextEditorController(TextDocument("abcd"))
        let field = ElementHandle()
        let button = ElementHandle()
        var value = "abcd"
        var submissions = 0
        var rootActions = 0
        var window Window?
        let primary = KeyModifiers{Ctrl: !mac, Super: mac}
        let primaryShift = KeyModifiers{Ctrl: !mac, Super: mac, Shift: true}
        window = Window{
            Size: LayoutSize(320, 160),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> Container{
                    KeyBindings: if legacyBindings {
                        ExplicitKeyBindingTests.EditingBindings(window!!, () -> rootActions++)
                    } else {
                        []KeyBinding{KeyBinding{Key: Key.A, Modifiers: primary, OnPress: () -> rootActions++}}
                    },
                    Children: []Blob{
                        if editor {
                            cast[Blob](TextEditor(){Controller = controller, Handle = field, Height = 60})
                        } else {
                            cast[Blob](TextEntry{
                                Handle: field,
                                Value: value,
                                Height: 30,
                                OnChange: (next string) -> { value = next },
                                OnSubmit: (_ string) -> submissions++
                            })
                        },
                        Button{Handle: button, Height: 30}
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(field.Focus())
            let input = window.PlatformInput
            window.Focus.SetSelection(4, 4)
            ExplicitKeyBindingTests.Press(input, Key.Backspace)
            Assert.Equal("abc", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.Home)
            ExplicitKeyBindingTests.Press(input, Key.Delete)
            Assert.Equal("bc", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.Right)
            Assert.Equal(1, window.Focus.Editor!!.SelectionEnd)
            ExplicitKeyBindingTests.Press(input, Key.Right, KeyModifiers{Shift: true})
            Assert.Equal(1, window.Focus.Editor!!.SelectionStart)
            Assert.Equal(2, window.Focus.Editor!!.SelectionEnd)
            ExplicitKeyBindingTests.Press(input, Key.Left)
            Assert.Equal(1, window.Focus.Editor!!.SelectionEnd)
            ExplicitKeyBindingTests.Press(input, Key.A, primary)
            Assert.Equal(0, window.Focus.Editor!!.SelectionStart)
            Assert.Equal(2, window.Focus.Editor!!.SelectionEnd)
            ExplicitKeyBindingTests.Press(input, Key.C, primary)
            ExplicitKeyBindingTests.Press(input, Key.End)
            ExplicitKeyBindingTests.Press(input, Key.V, primary)
            Assert.Equal("bcbc", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.Z, primary)
            Assert.Equal("bc", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.Z, primaryShift)
            Assert.Equal("bcbc", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.A, primary)
            ExplicitKeyBindingTests.Press(input, Key.X, primary)
            Assert.Equal("", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.Z, primary)
            Assert.Equal("bcbc", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.Y, KeyModifiers{Ctrl: true})
            Assert.Equal("", window.Focus.Editor!!.Text)
            ExplicitKeyBindingTests.Press(input, Key.V, primary)
            ExplicitKeyBindingTests.Press(input, Key.Enter)
            Assert.Equal(editor ? "bcbc\n" : "bcbc", window.Focus.Editor!!.Text)
            Assert.Equal(editor ? 0 : 1, submissions)
            ExplicitKeyBindingTests.Press(input, Key.KeypadEnter, KeyModifiers{Shift: true})
            Assert.Equal(editor ? "bcbc\n\n" : "bcbc", window.Focus.Editor!!.Text)
            Assert.Equal(editor ? 0 : 2, submissions)
            ExplicitKeyBindingTests.Press(input, Key.Tab)
            if editor {
                Assert.Equal("bcbc\n\n\t", window.Focus.Editor!!.Text)
                ExplicitKeyBindingTests.Press(input, Key.Tab, KeyModifiers{Shift: true})
                Assert.Equal("bcbc\n\n", window.Focus.Editor!!.Text)
            } else {
                Assert.Null(window.Focus.Editor)
                Assert.True(button.AttachedNode()!!.Focused)
                ExplicitKeyBindingTests.Press(input, Key.Tab, KeyModifiers{Shift: true})
                Assert.NotNull(window.Focus.Editor)
            }
            let before = window.Focus.Editor!!.Text
            window.InputForTest.QueueComposition("preedit", 0, 0)
            input.KeyRelease(Key.Unknown)
            Assert.True(window.Focus.Editor!!.CompositionStart >= 0)
            ExplicitKeyBindingTests.Press(input, Key.Escape)
            Assert.Equal(before, window.Focus.Editor!!.Text)
            Assert.Equal(-1, window.Focus.Editor!!.CompositionStart)
            ExplicitKeyBindingTests.Press(input, Key.Escape)
            if editor {
                Assert.Equal(before, window.Focus.Editor!!.Text)
            } else {
                Assert.Equal(before, value)
                Assert.Null(window.Focus.Editor)
            }
            Assert.Equal(legacyBindings && !editor ? 1 : 0, rootActions)
            rootActions = 0
            Assert.True(button.Focus())
            ExplicitKeyBindingTests.Press(input, Key.A, primary)
            Assert.Equal(1, rootActions)
            window.Focus.Clear()
            ExplicitKeyBindingTests.Press(input, Key.Tab)
            Assert.True(field.AttachedNode()!!.Focused)
        } finally {
            window.Close()
            InputPolicy.Mac = saved
        }
    }

    @Fact
    func FieldBindingsAndPreventDefaultOverrideEditingAndOnlyEditingMotionRepeats() {
        let field = ElementHandle()
        var value = "abcd"
        var overrideCalls = 0
        var prevent = true
        let primary = KeyModifiers{Ctrl: !InputPolicy.Mac, Super: InputPolicy.Mac}
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(
                () -> TextEntry{
                    Handle: field,
                    Value: value,
                    OnChange: (next string) -> { value = next },
                    OnKeyDown: (e KeyEvent) -> {
                        if prevent { e.PreventDefault() }
                    },
                    KeyBindings: []KeyBinding{
                        KeyBinding{Key: Key.A, Modifiers: primary, OnPress: () -> overrideCalls++}
                    }
                }
            )
        }
        try {
            window.UpdateTree()
            Assert.True(field.Focus())
            let input = window.PlatformInput
            window.Focus.SetSelection(4, 4)
            ExplicitKeyBindingTests.Press(input, Key.Backspace)
            ExplicitKeyBindingTests.Press(input, Key.A, primary)
            Assert.Equal("abcd", value)
            Assert.Equal(0, overrideCalls)
            prevent = false
            ExplicitKeyBindingTests.Press(input, Key.A, primary)
            Assert.Equal(1, overrideCalls)
            Assert.Equal(4, window.Focus.Editor!!.SelectionStart)
            input.KeyPress(Key.Backspace, default(KeyModifiers))
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal("ab", value)
            input.KeyRelease(Key.Backspace)
            input.KeyPress(Key.Left, default(KeyModifiers))
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal(0, window.Focus.Editor!!.SelectionEnd)
            input.KeyRelease(Key.Left)
            input.KeyPress(Key.Delete, default(KeyModifiers))
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal("", value)
            input.KeyRelease(Key.Delete)
            window.InputForTest.SetClipboardFallback("x")
            input.KeyPress(Key.V, primary)
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal("x", value)
            input.KeyRelease(Key.V)
            input.KeyPress(Key.Z, primary)
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal("", value)
            input.KeyRelease(Key.Z)
            input.KeyPress(Key.Z, KeyModifiers{Ctrl: primary.Ctrl, Super: primary.Super, Shift: true})
            window.InputForTest.Step(window.Tree, Resolver(), 0.5)
            Assert.Equal("x", value)
            input.KeyRelease(Key.Z)
        } finally {
            window.Close()
        }
    }

    @Theory
    @InlineData(false)
    @InlineData(true)
    func DefaultNavigationAndDeletionUsePlatformModifiersAndRepeat(mac bool) {
        let saved = InputPolicy.Mac
        InputPolicy.Mac = mac
        using let controller = TextEditorController(TextDocument("one two\nthree four"))
        let field = ElementHandle()
        let commands = List[TextCommand]()
        controller.OnCommand = (e TextCommandEvent) -> {
            commands.Add(e.Command)
            e.Cancel = true
        }
        let window = Window{
            Size: LayoutSize(320, 120),
            Root: ExplicitKeyBindingTests.BuildCell(() -> TextEditor(){Controller = controller, Handle = field})
        }
        try {
            window.UpdateTree()
            Assert.True(field.Focus())
            let input = window.PlatformInput
            for shift in []bool{false, true} {
                let plain = KeyModifiers{Shift: shift}
                let primary = KeyModifiers{Shift: shift, Ctrl: !mac, Super: mac}
                let word = KeyModifiers{Shift: shift, Ctrl: !mac, Alt: mac}
                for (key, kind, modifiers) in [](Key, TextCommandKind, KeyModifiers){
                    (Key.Left, TextCommandKind.MoveLeft, plain),
                    (Key.Right, TextCommandKind.MoveRight, plain),
                    (Key.Up, TextCommandKind.MoveUp, plain),
                    (Key.Down, TextCommandKind.MoveDown, plain),
                    (Key.PageUp, TextCommandKind.PageUp, plain),
                    (Key.PageDown, TextCommandKind.PageDown, plain),
                    (Key.Home, TextCommandKind.MoveLineStart, plain),
                    (Key.End, TextCommandKind.MoveLineEnd, plain),
                    (Key.Home, TextCommandKind.MoveDocumentStart, primary),
                    (Key.End, TextCommandKind.MoveDocumentEnd, primary),
                    (Key.Backspace, TextCommandKind.DeleteBackward, plain),
                    (Key.Delete, TextCommandKind.DeleteForward, plain),
                    (Key.Left, TextCommandKind.MoveWordLeft, word),
                    (Key.Right, TextCommandKind.MoveWordRight, word),
                    (Key.Backspace, TextCommandKind.DeleteWordBackward, word),
                    (Key.Delete, TextCommandKind.DeleteWordForward, word)
                } {
                    commands.Clear()
                    input.KeyPress(key, modifiers)
                    window.InputForTest.Step(window.Tree, Resolver(), 0.5)
                    input.KeyRelease(key)
                    Assert.Equal(2, commands.Count)
                    for command in commands {
                        Assert.Equal(kind, command.Kind)
                        Assert.Equal(shift, command.ExtendSelection)
                    }
                }
            }
            commands.Clear()
            ExplicitKeyBindingTests.Press(input, Key.Left, KeyModifiers{Ctrl: true, Alt: true})
            ExplicitKeyBindingTests.Press(input, Key.Left, KeyModifiers{Ctrl: mac, Alt: !mac})
            Assert.Empty(commands)
        } finally {
            window.Close()
            InputPolicy.Mac = saved
        }
    }

    shared {
    private func Press(input PlatformInput, key Key, modifiers KeyModifiers = default(KeyModifiers)) {
        input.KeyPress(key, modifiers)
        input.KeyRelease(key, modifiers)
    }

    private func EditingBindings(window Window, action() -> void) []KeyBinding {
        let result = List[KeyBinding]()
        for shift in []bool{false, true} {
            let plain = KeyModifiers{Shift: shift}
            let primary = KeyModifiers{Shift: shift, Ctrl: !InputPolicy.Mac, Super: InputPolicy.Mac}
            let word = KeyModifiers{Shift: shift, Ctrl: !InputPolicy.Mac, Alt: InputPolicy.Mac}
            for (key, kind, modifiers, repeat) in [](Key, TextCommandKind, KeyModifiers, bool){
                (Key.Left, TextCommandKind.MoveLeft, plain, true),
                (Key.Right, TextCommandKind.MoveRight, plain, true),
                (Key.Up, TextCommandKind.MoveUp, plain, true),
                (Key.Down, TextCommandKind.MoveDown, plain, true),
                (Key.PageUp, TextCommandKind.PageUp, plain, true),
                (Key.PageDown, TextCommandKind.PageDown, plain, true),
                (Key.Home, TextCommandKind.MoveLineStart, plain, true),
                (Key.End, TextCommandKind.MoveLineEnd, plain, true),
                (Key.Home, TextCommandKind.MoveDocumentStart, primary, true),
                (Key.End, TextCommandKind.MoveDocumentEnd, primary, true),
                (Key.Backspace, TextCommandKind.DeleteBackward, plain, true),
                (Key.Delete, TextCommandKind.DeleteForward, plain, true),
                (Key.Left, TextCommandKind.MoveWordLeft, word, true),
                (Key.Right, TextCommandKind.MoveWordRight, word, true),
                (Key.Backspace, TextCommandKind.DeleteWordBackward, word, true),
                (Key.Delete, TextCommandKind.DeleteWordForward, word, true),
                (Key.A, TextCommandKind.SelectAll, primary, false),
                (Key.C, TextCommandKind.Copy, primary, false),
                (Key.X, TextCommandKind.Cut, primary, false),
                (Key.V, TextCommandKind.Paste, primary, false),
                (Key.Z, shift ? TextCommandKind.Redo : TextCommandKind.Undo, primary, false)
            } {
                result.Add(KeyBinding{Key: key, Modifiers: modifiers, Repeat: repeat, OnPress: () -> {
                    action()
                    window.Focus.Execute(TextCommand{Kind: kind, ExtendSelection: modifiers.Shift})
                }})
            }
            result.Add(KeyBinding{Key: Key.Tab, Modifiers: plain, OnPress: () -> {
                action()
                if window.Focus.Editor?.IsMultiline == true && window.Focus.Editor?.IsReadOnly == false {
                    window.Focus.Execute(TextCommand{Kind: shift ? TextCommandKind.Outdent : TextCommandKind.InsertTab})
                } else { window.Focus.Move(!shift) }
            }})
            for key in []Key{Key.Enter, Key.KeypadEnter} {
                result.Add(KeyBinding{Key: key, Modifiers: plain, OnPress: () -> {
                    action()
                    window.Focus.Execute(TextCommand{
                        Kind: window.Focus.Editor?.IsMultiline == true && window.Focus.Editor?.IsReadOnly == false
                            ? TextCommandKind.Insert : TextCommandKind.Submit,
                        Text: "\n"
                    })
                }})
            }
        }
        result.Add(KeyBinding{Key: Key.Y, Modifiers: KeyModifiers{Ctrl: true}, OnPress: () -> {
            action()
            window.Focus.Execute(TextCommand{Kind: TextCommandKind.Redo})
        }})
        result.Add(KeyBinding{Key: Key.Escape, OnPress: () -> {
            action()
            if !window.PlatformInput.CancelDrag() && !window.PlatformInput.CancelComposition() {
                window.Focus.Execute(TextCommand{Kind: TextCommandKind.CancelEdit})
            }
        }})
        return result.ToArray()
    }
    }

    private class TestClipboardHost : EmbeddedWindowHost {
        internal var Writes int32
        internal var Reads int32
        internal var Text string?
        internal var DataReads int32
        internal var DataWrites int32
        internal let PendingRead TaskCompletionSource[ClipboardDataResult] = TaskCompletionSource[ClipboardDataResult](TaskCreationOptions.RunContinuationsAsynchronously)
        internal let PendingWrite TaskCompletionSource[ClipboardWriteResult] = TaskCompletionSource[ClipboardWriteResult](TaskCreationOptions.RunContinuationsAsynchronously)
        internal override func ReadClipboardDataAsync(contentTypes IReadOnlyList[string]) Task[ClipboardDataResult] {
            DataReads++
            return PendingRead.Task
        }
        internal override func WriteClipboardAsync(data TransferData, intent ClipboardIntent) Task[ClipboardWriteResult] {
            DataWrites++
            return PendingWrite.Task
        }
        protected override func ReadClipboardText() ClipboardTextResult {
            Reads++
            if let text = Text { return ClipboardTextResult(text.Length == 0 ? ClipboardReadStatus.Empty : ClipboardReadStatus.Success, text) }
            throw InvalidOperationException("Clipboard read unavailable")
        }
        protected override func WriteClipboardText(value string) ClipboardWriteResult {
            Writes++
            if Text != nil {
                Text = value
                return ClipboardWriteResult(DataTransferStatus.Success)
            }
            throw InvalidOperationException("Clipboard write unavailable")
        }
        protected override func RequestFrame() { }
        protected override func LoadVulkanLibrary() bool -> throw NotSupportedException()
        protected override func GetVulkanGetInstanceProcAddr() nint -> throw NotSupportedException()
        protected override func UnloadVulkanLibrary() -> throw NotSupportedException()
        protected override func GetVulkanInstanceExtensions() []string -> throw NotSupportedException()
        protected override func CreateVulkanSurface(instance nint, out surface uint64) bool {
            throw NotSupportedException()
        }
        protected override func DestroyVulkanSurface(instance nint, surface uint64) -> throw NotSupportedException()
    }

    private class BuildCell(build() -> Blob) : Cell {
        override func Build() Blob -> build()
    }
}

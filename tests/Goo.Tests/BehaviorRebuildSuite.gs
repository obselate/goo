package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Reflection
import System.Threading
import System.Threading.Tasks

/// Counts its builds. The callbacks that `mounted` and `content` add belong to this Cell.
internal sealed class RebuildProbe(content Func[RebuildProbe, Blob]? = nil) : Cell {
    internal var Builds int32
    internal prop Win Window { get -> Host }
    internal func Skip() -> SkipRebuild()
    internal func Background(work Action) -> RunBackground((_ CancellationToken) -> work())
    internal func Call(callback Action) -> Dispatch(callback)
    internal func Value() Anim[float64] -> Animate(0.0)
    internal func Watched(onChange Action[float64]) Anim[float64] -> Animate(0.0, onChange)

    protected override func Build() Blob {
        Builds++
        return content?.Invoke(this) ?? Container{ }
    }
}

internal sealed class MountedProbe(mounted Action[MountedProbe]) : Cell {
    internal var Builds int32
    internal func Skip() -> SkipRebuild()
    protected override func Mounted() -> mounted(this)
    protected override func Build() Blob {
        Builds++
        return Container{ }
    }
}

internal sealed class PopupHostProbe : EmbeddedPopupSurface {
    internal let Host TestHost = TestHost()
    public func Open(anchor ElementRect, width int32, height int32, placement PortalPlacement) bool -> true
    public func UpdatePlacement(anchor ElementRect, width int32, height int32,
        placement PortalPlacement) WindowOperationResult -> WindowOperationResult.Accepted
    public func RequestClose() { }
    public func Dispose() -> Host.Dispose()
}

/// Shows one probe next to another, so that a rebuild of the wrong Cell is seen.
internal sealed class RebuildStage : IDisposable {
    internal let Host HeadlessWindowHost
    internal let Probe RebuildProbe
    private let other RebuildProbe = RebuildProbe()
    private var rootBuilds int32

    internal init(content Func[RebuildProbe, Blob]? = nil) {
        Probe = RebuildProbe(content)
        Host = HeadlessWindowHost(LambdaCell(() -> {
            rootBuilds++
            return Column{ Children: []Blob{
                Cell.Mount[RebuildProbe](() -> Probe),
                Cell.Mount[RebuildProbe](() -> other),
            } }
        }), 200, 200)
        Settle()
    }

    internal prop Win Window { get -> Probe.Win }

    internal func Settle() { for _ in 0 ... 4 { Host.RenderFrame() } }

    /// Runs `add` as a callback of the probe, so that the probe owns the handlers that it adds.
    internal func Own(add Action) {
        CallbackDispatch.Invoke(add, Probe)
        Settle()
    }

    /// Returns how often the probe builds after `raise`, or -1 when another Cell builds.
    internal func Rebuilds(raise Action) int32 {
        let (mine, others) = (Probe.Builds, other.Builds + rootBuilds)
        raise()
        Settle()
        return other.Builds + rootBuilds == others ? Probe.Builds - mine : -1
    }

    public func Dispose() -> Host.Dispose()
}

internal shared class BehaviorRebuildSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Rebuild", "EventsRebuildTheCellThatAddedThem", () -> TestEvents(), false)
        runner.Add("Rebuild", "HandlersAddAndRemoveLikeDelegates", () -> TestHandlerParts(), false)
        runner.Add("Rebuild", "HandlersCanBeAddedOnAnyThread", () -> TestHandlerThreads(), false)
        runner.Add("Rebuild", "EditorCommandsRebuildTheCellOfTheEditor", () -> TestEditorCommand(), false)
        runner.Add("Rebuild", "TimersAndPostsRebuildTheCellThatWroteThem", () -> TestTimersAndPosts(), false)
        runner.Add("Rebuild", "PostedWorkStaysOnTheUiThreadAfterClose", () -> TestPostAfterClose(), false)
        runner.Add("Rebuild", "EveryFrameEventsDoNotRebuild", () -> TestFrameEvents(), false)
        runner.Add("Rebuild", "HandlersRebuildForEveryAnswer", () -> TestAnswers(), false)
        runner.Add("Rebuild", "DropQueryDoesNotRebuild", () -> TestDropQuery(), false)
        runner.Add("Rebuild", "MountedRebuildsOnce", () -> TestMounted(), false)
        runner.Add("Rebuild", "CallbacksFindTheOuterCell", () -> TestOuterCell(), false)
        runner.Add("Rebuild", "SkipRebuildCoversItsCallbackOnly", () -> TestSkip(), false)
        runner.Add("Rebuild", "SkipRebuildCoversTheAsyncCallback", () -> TestSkipAsync(), false)
        runner.Add("Rebuild", "SizedPostsToItsWindow", () -> TestSizedPost(), false)
        runner.Add("Rebuild", "BuildFollowsElementHandles", () -> TestHandleReads(), false)
        runner.Add("Rebuild", "BuildFollowsWindowValues", () -> TestWindowReads(), false)
        runner.Add("Rebuild", "MetricsChangedReportsChangesOnly", () -> TestMetricsChanged(), false)
        runner.Add("Rebuild", "AnimIgnoresEqualSetAndTo", () -> TestEqualAnim(), false)
    }

    private func expect(expected int32, cases [](string, Action[RebuildStage], Action[RebuildStage])) {
        let wrong = List[string]()
        for (name, add, raise) in cases {
            using let stage = RebuildStage()
            stage.Own(() -> add(stage))
            let count = stage.Rebuilds(() -> raise(stage))
            if count != expected { wrong.Add("$name: $count") }
        }
        Check.Empty(wrong, "Expected $expected")
    }

    private func TestEvents() {
        var calls = 0
        let doc = TextDocument("a")
        var anim Anim[float64]?
        var popup PopupWindow?
        let surface = PopupHostProbe()
        expect(1, [](string, Action[RebuildStage], Action[RebuildStage]){
            ("FocusChanged", s -> { s.Win.FocusChanged += (_ bool) -> { calls++ } }, s -> s.Host.SetFocused(false)),
            ("PreferencesChanged", s -> { s.Win.PreferencesChanged += (_ PlatformPreferences) -> { calls++ } },
                s -> s.Host.UpdatePreferences(PlatformPreferences{ ReducedMotion: true })),
            ("VisibilityChanged", s -> { s.Win.VisibilityChanged += (_ bool) -> { calls++ } }, s -> {
                s.Host.Suspend()
                s.Host.Resume()
            }),
            ("KeyPressed", s -> { s.Win.Input.KeyPressed += (_ Key, _ KeyModifiers) -> { calls++ } },
                s -> s.Host.Input.KeyPress(Key.F5, KeyModifiers.None)),
            ("PreviewKeyPressed", s -> { s.Win.Input.PreviewKeyPressed += (_ Key, _ KeyModifiers) -> {
                calls++
                return false
            } }, s -> s.Host.Input.KeyPress(Key.F5, KeyModifiers.None)),
            ("MenuActivated", s -> {
                s.Win.MenuBar = []MenuItem{ MenuItem{ Id: "go", Text: "Go", Shortcut: MenuShortcut("g", KeyModifiers.Ctrl) } }
                s.Win.MenuActivated += (_ string) -> { calls++ }
            }, s -> Check.True(s.Win.TryActivateMenuBarShortcut(Key.G, KeyModifiers.Ctrl))),
            ("OnClosing", s -> { s.Win.OnClosing = () -> {
                calls++
                return false
            } }, s -> s.Win.RequestClose()),
            ("Anim.Completed", s -> {
                anim = s.Probe.Value()
                anim.Completed += (_ MotionCompletionReason) -> { calls++ }
            }, s -> anim!!.To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(5.0), Easing.Linear))),
            ("TextDocument.Changed", s -> { doc.Changed += (_ TextDocumentChange) -> { calls++ } },
                _ -> { let _ = doc.Apply(TextChange(TextRange(0, 0), "b")) }),
            ("GraphicsUnavailable", s -> { Application.GraphicsUnavailable += (_ GraphicsUnavailableEventArgs) -> { calls++ } },
                s -> Application.NotifyGraphicsUnavailable(GraphicsUnavailableEventArgs("", []Window{ s.Win }, true, true))),
            ("PopupWindow.Dismissed", s -> {
                s.Win.EmbeddedPopupFactory = (window Window, _ PopupKind, _ Action[PopupDismissReason]) -> {
                    let _ = window.Attach(surface.Host)
                    return surface
                }
                popup = PopupWindow(s.Win, CounterCell())
                popup.Dismissed += (_ PopupDismissReason) -> { calls++ }
                Check.True(popup!!.Open(ElementRect(0.0, 0.0, 10.0, 10.0), LayoutSize(50.0, 50.0)))
            }, _ -> {
                popup!!.Close()
                surface.Host.Pump(1)
            }),
            ("RegisterNavigation", s -> {
                let _ = s.Win.RegisterNavigation(NavigationHandler(nil, () -> { calls++ }))
            }, s -> Check.True(s.Win.TryNavigateBack())),
        })
    }

    private func edit(doc TextDocument) { let _ = doc.Apply(TextChange(TextRange(0, 0), "b")) }

    private func TestHandlerParts() {
        let doc = TextDocument("a")
        var calls = ""
        let handler = (name string) -> cast[Action[TextDocumentChange]]((_ TextDocumentChange) -> { calls += name })
        let (a, b, c) = (handler("a"), handler("b"), handler("c"))
        let combine = (x Action[TextDocumentChange], y Action[TextDocumentChange]) ->
            cast[Action[TextDocumentChange]](Delegate.Combine(x, y)!!)
        doc.Changed += combine(a, b)
        doc.Changed += c
        doc.Changed -= combine(a, c)
        edit(doc)
        Check.Equal("abc", calls, "a and c are not next to each other")
        doc.Changed -= a
        doc.Changed -= combine(b, c)
        edit(doc)
        Check.Equal("abc", calls, "All parts are removed")
    }

    private func TestHandlerThreads() {
        let doc = TextDocument("a")
        var calls = 0
        let kept = (_ TextDocumentChange) -> { calls++ }
        let _ = Parallel.For(0, 4, (_ int32) -> {
            for _ in 0 ... 500 {
                doc.Changed += kept
                let removed Action[TextDocumentChange] = (_ TextDocumentChange) -> { calls += 10000 }
                doc.Changed += removed
                doc.Changed -= removed
            }
        })
        edit(doc)
        Check.Equal(2000, calls)
    }

    private func TestEditorCommand() {
        let selectAll = TextCommand(TextCommandKind.SelectAll)
        for rich in []bool{ false, true } {
            let document = TextDocument("text")
            let editor = TextEditorController(document)
            let layer = rich ? TextPresentationLayer(document) : nil
            var handled = true
            var builds = 0
            var heard = 0
            using let stage = RebuildStage(_ -> {
                let build = ++builds
                return TextEditor(editor){ RichTextLayer = layer, OnCommand = (_ TextCommand) -> {
                    heard = build
                    return handled
                } }
            })
            let last = builds
            Check.Equal(1, stage.Rebuilds(() -> Check.False(editor.Execute(selectAll))), "Handled, rich text $rich")
            Check.Equal(last, heard)
            handled = false
            Check.Equal(1, stage.Rebuilds(() -> Check.True(editor.Execute(selectAll))), "Not handled, rich text $rich")
            Check.Equal(last + 1, heard, "The handler of the last build, rich text $rich")
            Check.Equal(rich ? "" : "text", editor.Copy(), "The rich text clipboard copies by itself")
        }
    }

    private func TestTimersAndPosts() {
        var calls = 0
        let state = State[int32](0)
        var work Action = () -> { }
        let done = ManualResetEventSlim()
        expect(1, [](string, Action[RebuildStage], Action[RebuildStage]){
            ("Window.After", s -> { work = () -> { let _ = s.Win.After(TimeSpan.Zero, () -> { calls++ }) } },
                s -> CallbackDispatch.Invoke(skipping(s, work), s.Probe)),
            ("Window.Every", s -> { work = () -> {
                var timer WindowTimer?
                timer = s.Win.Every(TimeSpan.FromMilliseconds(0.01), () -> {
                    calls++
                    timer!!.Dispose()
                })
            } }, s -> CallbackDispatch.Invoke(skipping(s, work), s.Probe)),
            ("Application.Post", s -> { work = () -> { let _ = Application.Post(() -> { calls++ }) } },
                s -> CallbackDispatch.Invoke(skipping(s, work), s.Probe)),
            ("Application.InvokeAsync", s -> { work = () -> { let _ = Application.InvokeAsync(() -> { calls++ }) } },
                s -> CallbackDispatch.Invoke(skipping(s, work), s.Probe)),
            ("Application.InvokeAsync[T]", s -> { work = () -> { let _ = Application.InvokeAsync(() -> ++calls) } },
                s -> CallbackDispatch.Invoke(skipping(s, work), s.Probe)),
            ("State.Post", s -> { work = () -> state.Post(() -> { calls++ }) },
                s -> CallbackDispatch.Invoke(skipping(s, work), s.Probe)),
            ("RunBackground", _ -> { }, s -> CallbackDispatch.Invoke(skipping(s, () -> {
                s.Probe.Background(() -> { calls++ })
                Thread.Sleep(50)
            }), s.Probe)),
        })
        Check.Equal(6 + 1, calls, "Each action runs once")
    }

    private func TestPostAfterClose() {
        let gate = TaskCompletionSource()
        var thread = 0
        using let other = RebuildStage()
        let stage = RebuildStage()
        CallbackDispatch.Invoke(() -> { let _ = Application.InvokeAsync(async () -> {
            await gate.Task
            thread = Environment.CurrentManagedThreadId
        }) }, stage.Probe)
        Application.DrainPostedActions()
        stage.Dispose()
        gate.SetResult()
        Thread.Sleep(20)
        Application.DrainPostedActions()
        Check.Equal(Environment.CurrentManagedThreadId, thread)
    }

    // The callback that starts the work must not rebuild, so that only the work is counted.
    private func skipping(s RebuildStage, work Action) Action -> () -> {
        work()
        s.Probe.Skip()
    }

    private func TestFrameEvents() {
        var calls = 0
        var anim Anim[float64]?
        expect(0, [](string, Action[RebuildStage], Action[RebuildStage]){
            ("Window.MetricsChanged", s -> { s.Win.MetricsChanged += (_ WindowMetrics) -> { calls++ } },
                s -> s.Host.Resize(220, 200, 220, 200)),
            ("FramePresented", s -> { s.Win.FramePresented += () -> { calls++ } }, s -> s.Host.RenderFrame()),
            ("onChange", s -> { anim = s.Probe.Watched(_ -> { calls++ }) },
                _ -> anim!!.To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(30.0), Easing.Linear))),
        })
        Check.True(calls >= 3, "The handlers ran")
    }

    private func TestAnswers() {
        let handle = ElementHandle()
        using let stage = RebuildStage(_ -> Container{
            Handle: handle, Focusable: true, Width: Length.Px(50), Height: Length.Px(50),
            OnKeyDown: (_ KeyEvent) -> false,
            OnKeyUp: (_ KeyEvent) -> false,
            DragSource: DragSource((_ DragStartEvent) -> nil),
            Accessibility: Accessibility{ Role: AccessibilityRole.Group, Name: "box",
                Actions: []AccessibilityAction{ AccessibilityAction.Increment },
                OnAction: (_ AccessibilityActionRequest) -> false },
        })
        Check.True(handle.Focus())
        stage.Settle()
        let input = stage.Host.Input
        Check.Equal(1, stage.Rebuilds(() -> input.KeyPress(Key.F5, KeyModifiers.None)), "OnKeyDown")
        Check.Equal(1, stage.Rebuilds(() -> input.KeyRelease(Key.F5)), "OnKeyUp")
        Check.Equal(1, stage.Rebuilds(() -> { let _ = input.BeginDrag(handle) }), "DragSource.Create")
        let node = Check.NotNull(stage.Host.Find(AccessibilityRole.Group, "box"))
        Check.Equal(1, stage.Rebuilds(() -> {
            let _ = stage.Host.PerformAccessibilityAction(node.Id, AccessibilityActionRequest(AccessibilityAction.Increment))
        }), "OnAction")
    }

    private func TestDropQuery() {
        let (source, target) = (ElementHandle(), ElementHandle())
        var asked = 0
        using let stage = RebuildStage(_ -> Row{ Children: []Blob{
            Container{ Handle: source, Width: Length.Px(50), Height: Length.Px(50),
                DragSource: DragSource((_ DragStartEvent) -> DragData("x", DragEffect.Copy)) },
            Container{ Handle: target, Width: Length.Px(50), Height: Length.Px(50),
                DropTarget: DropTarget((_ DragEvent) -> {
                    asked++
                    return DragEffect.Copy
                }) },
        } })
        Check.True(stage.Host.Input.BeginDrag(source))
        stage.Settle()
        Check.Equal(0, stage.Rebuilds(() -> { let _ = stage.Host.Input.UpdateDrag(target) }), "A held drag stays idle")
        Check.True(asked > 0)
    }

    private func TestMounted() {
        for (skip, builds) in [](bool, int32){ (false, 2), (true, 1) } {
            let cell = MountedProbe((c MountedProbe) -> { if skip { c.Skip() } })
            using let host = HeadlessWindowHost(cell, 100, 100)
            for _ in 0 ... 4 { host.RenderFrame() }
            Check.Equal(builds, cell.Builds, "SkipRebuild: $skip")
        }
    }

    private func TestOuterCell() {
        var pressed = 0
        // The child gets the callback through its factory and sits inside an element.
        var child RebuildProbe?
        using let factory = RebuildStage(_ -> Column{ Children: []Blob{
            Cell.Mount[RebuildProbe](() -> {
                child = RebuildProbe()
                return child
            })
        } })
        Check.Equal(1, factory.Rebuilds(() -> child!!.Call(() -> { pressed++ })), "Dispatch from a factory child")

        let scoped = ScopeOwner()
        using let host = HeadlessWindowHost(scoped, 200, 200)
        let before = scoped.Builds
        host.Click(AccessibilityRole.Button, "add")
        host.RenderFrame()
        Check.Equal(before + 1, scoped.Builds, "A handler inside Cell.Scope")
    }

    private func TestSkip() {
        let doc = TextDocument("a")
        var skipInner = true
        using let stage = RebuildStage()
        stage.Own(() -> { doc.Changed += (_ TextDocumentChange) -> { if skipInner { stage.Probe.Skip() } } })
        let edit = () -> { let _ = doc.Apply(TextChange(TextRange(0, 0), "b")) }
        Check.Equal(1, stage.Rebuilds(() -> CallbackDispatch.Invoke(edit, stage.Probe)), "The event skips, the click does not")
        skipInner = false
        Check.Equal(1, stage.Rebuilds(() -> CallbackDispatch.Invoke(() -> {
            stage.Probe.Skip()
            edit()
        }, stage.Probe)), "The click skips, the event does not")
        skipInner = true
        Check.Equal(0, stage.Rebuilds(edit), "The event alone skips")
    }

    private func TestSkipAsync() {
        for (skip, queued) in [](bool, bool){ (false, false), (true, false), (false, true), (true, true) } {
            using let stage = RebuildStage()
            let gate = TaskCompletionSource()
            var after = false
            let work Func[Task] = async () -> {
                if skip { stage.Probe.Skip() }
                await gate.Task
                after = true
                await Task.Yield()
            }
            let start = () -> CallbackDispatch.InvokeAsync(work, stage.Probe)
            let queue = () -> CallbackDispatch.Invoke(skipping(stage, () -> { let _ = Application.InvokeAsync(work) }), stage.Probe)
            let before = stage.Rebuilds(queued ? queue : start)
            let count = stage.Rebuilds(() -> gate.SetResult())
            Check.True(after)
            Check.Equal((!skip, !skip), (before > 0, count > 0), "SkipRebuild before the await: $skip, InvokeAsync: $queued")
        }
    }

    private func TestSizedPost() {
        let state = State[int32](0)
        var calls = 0
        using let other = RebuildStage()
        using let stage = RebuildStage(_ -> Sized((_ LayoutSize) -> Text(state.Value.ToString())))
        state.Post(() -> { calls++ })
        other.Settle()
        Check.Equal(0, calls, "Another window does not run it")
        stage.Settle()
        Check.Equal(1, calls)
    }

    private func TestHandleReads() {
        let handle = ElementHandle()
        var (seen, focused, end, builds) = (0.0, false, true, 0)
        using let host = HeadlessWindowHost(LambdaCell(() -> Column{ Children: []Blob{
            Cell.Mount[RebuildProbe](() -> RebuildProbe((_ RebuildProbe) -> {
                builds++
                seen = handle.BorderBox.Height
                return Container{ }
            })),
            Cell.Mount[RebuildProbe](() -> RebuildProbe((_ RebuildProbe) -> {
                focused = handle.IsFocused
                return Container{ }
            })),
            Cell.Mount[RebuildProbe](() -> RebuildProbe((_ RebuildProbe) -> {
                end = handle.IsAtEndY
                return Container{ }
            })),
            Column{ Handle: handle, Focusable: true, Height: Length.Px(50), OverflowY: Overflow.Scroll,
                Children: []Blob{ Container{ Height: Length.Px(200), FlexShrink: 0.0 } } },
        } }), 200, 300)
        for _ in 0 ... 3 { host.RenderFrame() }
        Check.Equal(50.0, seen, "BorderBox after the first layout")
        Check.False(end, "IsAtEndY after the first layout")
        Check.True(handle.Focus())
        for _ in 0 ... 3 { host.RenderFrame() }
        Check.True(focused, "IsFocused")
        Check.True(handle.JumpTo(0.0, 150.0))
        for _ in 0 ... 3 { host.RenderFrame() }
        Check.True(end, "IsAtEndY after a scroll")
        Check.Equal(2, builds, "Focus and scroll do not change BorderBox")
    }

    private func TestWindowReads() {
        var (title, visible, back, theme, handled) = ("", false, false, cast[Theme?](nil), cast[IDisposable?](nil))
        using let stage = RebuildStage(p -> {
            title = p.Win.Title
            visible = p.Win.IsVisible
            back = p.Win.CanNavigateBack
            theme = p.Win.EffectiveTheme
            return Container{ }
        })
        Check.Equal(1, stage.Rebuilds(() -> { stage.Win.Title = "new" }), "Title")
        Check.Equal("new", title)
        Check.Equal(1, stage.Rebuilds(() -> {
            handled = stage.Win.RegisterNavigation(NavigationHandler(nil, () -> { }))
        }), "CanNavigateBack")
        Check.True(back)
        let next = Theme{ }
        Check.Equal(1, stage.Rebuilds(() -> { stage.Win.Theme = next }), "EffectiveTheme")
        Check.True(Object.ReferenceEquals(next, theme))
        Check.True(visible)

        var position = (0, 0)
        using let moving = RebuildStage(p -> {
            position = (p.Win.X, p.Win.Y)
            return Container{ }
        })
        Check.Equal(1, moving.Rebuilds(() -> { moving.Win.X = 5 }), "X")
        let bridge = moving.Host.Bridge!!
        let moved = typeof(EmbeddedWindowBridge).GetField("Moved", BindingFlags.Instance | BindingFlags.NonPublic)!!
            .GetValue(bridge) as Action[int32, int32]
        Check.Equal(1, moving.Rebuilds(() -> moved!!(7, 9)), "The user moves the window")
        Check.Equal((7, 9), position)
    }

    private func TestMetricsChanged() {
        let (first, second) = (ElementHandle(), ElementHandle())
        var (early, late) = (0, 0)
        var height = 20.0
        first.MetricsChanged += (_ ElementMetrics) -> { early++ }
        let root = NavTestCell(() -> Row{ Children: []Blob{
            Container{ Handle: first, Width: Length.Px(20), Height: Length.Px(height) },
            Container{ Handle: second, Width: Length.Px(20), Height: Length.Px(height) },
        } })
        using let host = HeadlessWindowHost(root, 100, 100)
        host.RenderFrame()
        Check.Equal(1, early, "The first layout is a change")

        second.MetricsChanged += (_ ElementMetrics) -> { late++ }
        var window = 0
        host.Window!!.MetricsChanged += (_ WindowMetrics) -> { window++ }
        for _ in 0 ... 3 { host.RenderFrame() }
        Check.Equal((1, 0, 0), (early, late, window), "Nothing changed after a late subscription")

        height = 30.0
        root.Refresh()
        host.Resize(120, 100, 120, 100)
        for _ in 0 ... 3 { host.RenderFrame() }
        Check.Equal((2, 1, 1), (early, late, window), "One change")
    }

    private func TestEqualAnim() {
        var (changes, completed) = (0, 0)
        using let stage = RebuildStage()
        let anim = stage.Probe.Watched(_ -> { changes++ })
        anim.Completed += (_ MotionCompletionReason) -> { completed++ }
        anim.Set(0.0)
        anim.To(0.0)
        Check.False(anim.IsRunning, "The target is reached already")
        stage.Settle()
        Check.Equal((0, 0), (changes, completed))
        let start = GC.GetAllocatedBytesForCurrentThread()
        for _ in 0 ... 100 {
            anim.Set(0.0)
            anim.To(0.0)
        }
        Check.Equal(0L, GC.GetAllocatedBytesForCurrentThread() - start, "Bytes for calls that change nothing")

        let spec = Motion.Tween(TimeSpan.FromMilliseconds(200.0), Easing.Linear)
        anim.To(1.0, spec)
        for _ in 0 ... 3 { stage.Host.RenderFrame() }
        let reached = anim.Value
        anim.To(1.0)
        stage.Host.RenderFrame()
        Check.True(anim.Value > reached, "The run goes on")
        anim.Set(1.0)
        Check.False(anim.IsRunning, "Set stops a run")
        Check.Approx(1.0, anim.Value)
    }
}

internal sealed class ScopeOwner : Cell {
    internal var Builds int32
    private var count int32

    protected override func Build() Blob {
        Builds++
        let step = 1
        return Column{ Children: []Blob{ Cell.Scope(() -> Button(() -> { count += step }, Text("add"))) } }
    }
}

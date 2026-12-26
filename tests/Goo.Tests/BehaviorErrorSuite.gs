package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.IO
import System.Threading
import System.Threading.Tasks

/// Records what its OnError gets. It takes the error or passes it to the Cell above.
internal sealed class CatchProbe(takes bool, content Func[Blob], fallback Func[Blob]? = nil) : Cell {
    internal let Errors List[string] = List[string]()
    internal func Again() -> Retry()

    protected override func Build() Blob -> content()
    protected override func OnError(error Exception, source Cell) Blob? {
        Errors.Add(error.Message)
        return takes ? fallback?.Invoke() ?? Text("fallback") : nil
    }
}

internal sealed class UnmountingProbe : Cell {
    protected override func Unmounting() { throw InvalidOperationException("x") }
}

internal sealed class FailingLayout(fail Func[bool], arrange bool) : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        if !arrange && fail() { throw InvalidOperationException("x") }
        return LayoutSize(20.0, 20.0)
    }
    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        if arrange && fail() { throw InvalidOperationException("x") }
        for i in 0 ... context.ChildCount { context.ArrangeChild(i, ElementRect(0.0, 0.0, 10.0, 10.0)) }
    }
}

/// A probe inside two Cells with an OnError. The code under test belongs to the probe.
internal sealed class ErrorStage : IDisposable {
    internal let Host HeadlessWindowHost
    internal let Probe RebuildProbe
    internal let Inner CatchProbe
    internal let Outer CatchProbe
    internal let Handle ElementHandle = ElementHandle()
    /// Code that tests this fails while it is true.
    internal var Failing bool

    internal init(takes bool, content Func[ErrorStage, Blob]) {
        Probe = RebuildProbe((_ RebuildProbe) -> content(this))
        Inner = CatchProbe(takes, () -> Column{ Children: []Blob{ Cell.Mount[RebuildProbe](() -> Probe) } })
        Outer = CatchProbe(true, () -> Column{ Children: []Blob{ Cell.Mount[CatchProbe](() -> Inner) } })
        Host = HeadlessWindowHost(Outer, 200, 200)
        Settle()
    }

    internal func Settle() { for _ in 0 ... 5 { Host.RenderFrame() } }
    internal func Fail() { if Failing { throw InvalidOperationException("x") } }
    internal func Answer[T](value T) T {
        Fail()
        return value
    }
    internal func Refresh() -> Probe.RequestRebuild()
    public func Dispose() -> Host.Dispose()
}

internal data struct ErrorCase(Name string, Raise Action[ErrorStage],
    Add Action[ErrorStage]? = nil, Content Func[ErrorStage, Blob]? = nil)

internal shared class BehaviorErrorSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Error", "CallbackErrorsReachOnErrorOnce", () -> reach(callbacks()), false)
        runner.Add("Error", "ContentErrorsReachOnErrorOnce", () -> reach(contents()), false)
        runner.Add("Error", "UnhandledErrorsLeaveTheCall", () -> TestUnhandled(), false)
        runner.Add("Error", "OnErrorOfADirectChildIsAskedFirst", () -> TestDirectChild(), false)
        runner.Add("Error", "FallbackErrorsGoToTheCellAbove", () -> TestFallbackErrors(), false)
        runner.Add("Error", "HandlersOfARemovedCellReachOnError", () -> TestRemovedCell(), false)
        runner.Add("Error", "FallbackFollowsStateAndRetryBuildsAgain", () -> TestFallbackState(), false)
        runner.Add("Error", "OnErrorCanKeepTheContent", () -> TestAppGoesOn(), false)
        runner.Add("Error", "AnErrorOfOnErrorGoesToTheCellAbove", () -> TestFailingOnError(), false)
        runner.Add("Error", "InvokeAsyncKeepsItsError", () -> TestInvokeAsync(), false)
        runner.Add("Error", "RenderAsyncFailsWithTheErrorOfTheApp", () -> TestRenderAsync(), false)
        runner.Add("Error", "SvgLoadThrowsFileErrors", () -> TestSvgLoad())
        runner.Add("Error", "ImageReportsAFailedLoad", () -> TestImageLoad(), false)
    }

    private func box(s ErrorStage) Container -> Container{
        Handle: s.Handle, Focusable: true, Width: Length.Px(50), Height: Length.Px(50) }

    private func callbacks() []ErrorCase {
        let state = State[int32](0)
        let doc = TextDocument("a")
        var anim Anim[float64]?
        let own = (s ErrorStage, work Action) -> CallbackDispatch.Invoke(work, s.Probe)
        return []ErrorCase{
            ErrorCase("OnClick", (s ErrorStage) -> s.Host.Click(AccessibilityRole.Button, "go"),
                Content: (s ErrorStage) -> Button(() -> s.Fail(), Text("go"))),
            ErrorCase("OnClickAsync", (s ErrorStage) -> s.Host.Click(AccessibilityRole.Button, "go"),
                Content: (s ErrorStage) -> Button{ OnClickAsync: async () -> {
                    await Task.Yield()
                    s.Fail()
                }, Children: []Blob{ Text("go") } }),
            ErrorCase("OnKeyDown", (s ErrorStage) -> s.Host.Input.KeyPress(Key.F5, KeyModifiers.None),
                (s ErrorStage) -> { let _ = s.Handle.Focus() }, (s ErrorStage) -> {
                    let blob = box(s)
                    blob.OnKeyDown = (_ KeyEvent) -> s.Answer(true)
                    return blob
                }),
            ErrorCase("DragSource.Create", (s ErrorStage) -> Check.False(s.Host.Input.BeginDrag(s.Handle)), Content: (s ErrorStage) -> {
                let blob = box(s)
                blob.DragSource = DragSource((_ DragStartEvent) -> s.Answer(DragData("x", DragEffect.Copy)))
                return blob
            }),
            ErrorCase("DropTarget.Query", (s ErrorStage) -> {
                Check.True(s.Host.Input.BeginDrag(s.Handle))
                let _ = s.Host.Input.UpdateDrag(s.Handle)
            }, Content: (s ErrorStage) -> {
                let blob = box(s)
                blob.DragSource = DragSource((_ DragStartEvent) -> DragData("x", DragEffect.Copy))
                blob.DropTarget = DropTarget((_ DragEvent) -> s.Answer(DragEffect.Copy))
                return blob
            }),
            ErrorCase("Mounted", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> s.Failing
                ? Cell.Mount[MountedProbe](() -> MountedProbe((_ MountedProbe) -> s.Fail())) : Container{ }),
            ErrorCase("Unmounting", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> Column{ Children: s.Failing
                ? []Blob{ } : []Blob{ Cell.Mount[UnmountingProbe](() -> UnmountingProbe()) } }),
            ErrorCase("FocusChanged", (s ErrorStage) -> s.Host.SetFocused(false),
                (s ErrorStage) -> { s.Probe.Win.FocusChanged += (_ bool) -> s.Fail() }),
            ErrorCase("MetricsChanged", (s ErrorStage) -> s.Host.Resize(220, 200, 220, 200),
                (s ErrorStage) -> { s.Probe.Win.MetricsChanged += (_ WindowMetrics) -> s.Fail() }),
            ErrorCase("ElementHandle.MetricsChanged", (s ErrorStage) -> s.Refresh(),
                (s ErrorStage) -> { s.Handle.MetricsChanged += (m ElementMetrics) -> { if m.IsMounted { s.Fail() } } },
                (s ErrorStage) -> Container{ Handle: s.Handle, Width: Length.Px(s.Failing ? 60 : 50), Height: Length.Px(50) }),
            ErrorCase("FramePresented", (s ErrorStage) -> s.Host.Resize(220, 200, 220, 200), (s ErrorStage) -> {
                var done = false
                s.Probe.Win.FramePresented += () -> {
                    if done || !s.Failing { return }
                    done = true
                    s.Fail()
                }
            }),
            ErrorCase("onChange", (_ ErrorStage) -> anim!!.To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(30.0), Easing.Linear)),
                (s ErrorStage) -> { anim = s.Probe.Watched((_ float64) -> s.Fail()) }),
            ErrorCase("Anim.Completed", (_ ErrorStage) -> anim!!.To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(5.0), Easing.Linear)),
                (s ErrorStage) -> {
                    anim = s.Probe.Value()
                    anim.Completed += (_ MotionCompletionReason) -> s.Fail()
                }),
            ErrorCase("CanGoBack", (s ErrorStage) -> Check.False(s.Probe.Win.TryNavigateBack()), (s ErrorStage) -> {
                var done = false
                let _ = s.Probe.Win.RegisterNavigation(NavigationHandler(() -> {
                    if done || !s.Failing { return false }
                    done = true
                    return s.Answer(true)
                }, () -> { }))
            }),
            ErrorCase("OnClosing", (s ErrorStage) -> s.Probe.Win.RequestClose(), (s ErrorStage) -> {
                var done = false
                s.Probe.Win.OnClosing = () -> {
                    if done || !s.Failing { return false }
                    done = true
                    return s.Answer(true)
                }
            }),
            ErrorCase("Window.After", (s ErrorStage) -> own(s, () -> {
                let _ = s.Probe.Win.After(TimeSpan.Zero, () -> s.Fail())
            })),
            ErrorCase("Application.Post", (s ErrorStage) -> own(s, () -> { let _ = Application.Post(() -> s.Fail()) })),
            ErrorCase("State.Post", (s ErrorStage) -> own(s, () -> state.Post(() -> s.Fail()))),
            ErrorCase("RunBackground", (s ErrorStage) -> own(s, () -> s.Probe.Background(() -> s.Fail()))),
            ErrorCase("An event on another thread", (_ ErrorStage) -> {
                Task.Run(() -> { let _ = doc.Apply(TextChange(TextRange(0, 0), "b")) }).GetAwaiter().GetResult()
            }, (s ErrorStage) -> {
                var done = false
                doc.Changed += (_ TextDocumentChange) -> {
                    if done || !s.Failing { return }
                    done = true
                    s.Fail()
                }
            }),
        }
    }

    private func contents() []ErrorCase -> []ErrorCase{
        ErrorCase("Build", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> s.Answer(Container{ })),
        ErrorCase("Build of a new child", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> s.Failing
            ? Cell.Mount[LambdaCell](() -> LambdaCell(() -> s.Answer(Container{ }))) : Container{ }),
        ErrorCase("Virtual row", (s ErrorStage) -> { let _ = s.Handle.ScrollTo(y: 600.0) }, Content: (s ErrorStage) -> {
            let list = Virtual.List(100, 20.0, (i int32) -> i < 20 ? Container{ } : s.Answer(Container{ }))
            list.Handle = s.Handle
            list.Width = Length.Px(100)
            list.Height = Length.Px(100)
            return list
        }),
        ErrorCase("Sized", (s ErrorStage) -> s.Host.Resize(150, 200, 150, 200), Content: (s ErrorStage) -> {
            let sized = Sized((_ LayoutSize) -> s.Answer(Container{ }))
            sized.Width = Length.Vw(100)
            sized.Height = Length.Px(50)
            return sized
        }),
        ErrorCase("Build of a new child in Sized", (s ErrorStage) -> s.Host.Resize(150, 200, 150, 200), Content: (s ErrorStage) -> {
            let sized = Sized((_ LayoutSize) -> s.Failing
                ? Cell.Mount[LambdaCell](() -> LambdaCell(() -> s.Answer(Container{ }))) : Container{ })
            sized.Width = Length.Vw(100)
            sized.Height = Length.Px(50)
            return sized
        }),
        ErrorCase("Image.Fallback", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> failedImage(s, broken)),
        ErrorCase("Image.Fallback at mount", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> failedImage(s, disposed())),
        ErrorCase("Draw", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> Shape{ Width: Length.Px(20), Height: Length.Px(20),
            Draw: (_ Painter, _ LayoutSize) -> s.Fail() }),
        ErrorCase("Measure", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> Container{ Layout: FailingLayout(() -> s.Failing, false),
            Children: []Blob{ Container{ } } }),
        ErrorCase("Arrange", (s ErrorStage) -> s.Refresh(), Content: (s ErrorStage) -> Container{ Layout: FailingLayout(() -> s.Failing, true),
            Children: []Blob{ Container{ } } }),
    }

    private func failedImage(s ErrorStage, source ImageSource) Blob -> s.Failing
        ? cast[Blob](Image{ Source: source, Fallback: Cell.Mount[LambdaCell](() -> LambdaCell(() -> s.Answer(Container{ }))) })
        : Container{ }

    /// Fails before the image mounts.
    private func disposed() ImageSource {
        let source = ImageSource(1, 1, [4]uint8)
        source.Dispose()
        return source
    }

    private let broken ImageSource = ImageSource.FromAsync(async (_ CancellationToken) -> {
        await Task.Yield()
        throw FormatException("loader")
    })

    /// Some errors come from another thread.
    private func renderUntil(host HeadlessWindowHost, errors List[string]) {
        let _ = SpinWait.SpinUntil(() -> {
            host.RenderFrame()
            return errors.Count != 0
        }, 5000)
    }

    private func reach(cases []ErrorCase) {
        let wrong = List[string]()
        for item in cases {
            for takes in []bool{ true, false } {
                using let stage = ErrorStage(takes, item.Content ?? (_ ErrorStage) -> Container{ })
                if let add = item.Add { CallbackDispatch.Invoke(() -> add(stage), stage.Probe) }
                stage.Settle()
                stage.Failing = true
                var result = ""
                try {
                    item.Raise(stage)
                    renderUntil(stage.Host, takes ? stage.Inner.Errors : stage.Outer.Errors)
                    stage.Settle()
                    result = "${stage.Inner.Errors.Count} ${stage.Outer.Errors.Count} "
                        + (stage.Host.Find(AccessibilityRole.Text, "fallback") == nil ? "no fallback" : "fallback")
                } catch (err Exception) { result = "threw ${err.GetType().Name} ${err.Message}" }
                stage.Failing = false
                let expected = takes ? "1 0 fallback" : "1 1 fallback"
                if result != expected { wrong.Add("${item.Name}, takes $takes: $result") }
            }
        }
        Check.Equal("", String.Join("\n", wrong))
    }

    private func TestUnhandled() {
        let probe = CatchProbe(false, () -> Button(() -> { throw FormatException("x") }, Text("go")))
        using let host = HeadlessWindowHost(probe, 200, 200)
        let _ = Check.Throws[FormatException](() -> host.Click(AccessibilityRole.Button, "go"))
        Check.Equal(1, probe.Errors.Count, "A callback")

        let broken = CatchProbe(false, () -> throw FormatException("x"))
        let _ = Check.Throws[FormatException](() -> { let _ = HeadlessWindowHost(broken, 200, 200) })
        Check.Equal(1, broken.Errors.Count, "Build")

        // The child calls the callback of its parent, and the error passes through both callbacks.
        let child = RebuildProbe()
        let parent = CatchProbe(false, () -> Column{ Children: []Blob{ Cell.Mount[RebuildProbe](() -> child) } })
        using let nested = HeadlessWindowHost(parent, 200, 200)
        let _ = Check.Throws[FormatException](() -> CallbackDispatch.Invoke(
            () -> child.Call(() -> { throw FormatException("x") }), child))
        Check.Equal(1, parent.Errors.Count, "Dispatch")

        let closing = HeadlessWindowHost(CatchProbe(true, () -> Column{ Children: []Blob{
            Cell.Mount[UnmountingProbe](() -> UnmountingProbe()) } }), 200, 200)
        let _ = Check.Throws[InvalidOperationException](() -> closing.Dispose())
    }

    private func TestDirectChild() {
        // Both Cells share one element.
        let inner = CatchProbe(true, () -> Button(() -> { throw FormatException("x") }, Text("go")))
        let outer = CatchProbe(true, () -> Cell.Mount[CatchProbe](() -> inner))
        using let host = HeadlessWindowHost(outer, 200, 200)
        host.Click(AccessibilityRole.Button, "go")
        host.RenderFrame()
        Check.Equal((1, 0), (inner.Errors.Count, outer.Errors.Count))

        let child = RebuildProbe((_ RebuildProbe) -> Button(() -> { throw FormatException("x") }, Text("go")))
        let middle = CatchProbe(true, () -> Column{ Children: []Blob{ Cell.Mount[RebuildProbe](() -> child) } })
        let top = CatchProbe(true, () -> Cell.Mount[CatchProbe](() -> middle))
        using let nested = HeadlessWindowHost(top, 200, 200)
        nested.Click(AccessibilityRole.Button, "go")
        nested.RenderFrame()
        Check.Equal((1, 0), (middle.Errors.Count, top.Errors.Count))
    }

    private func TestFallbackErrors() {
        for broken in []bool{ false, true } {
            let inner = CatchProbe(true, () -> Button(() -> { throw FormatException("first") }, Text("go")),
                () -> Column{ Children: []Blob{
                    Button(() -> { throw FormatException("own") }, Text("own")),
                    Cell.Mount[LambdaCell](() -> LambdaCell(() -> broken ? throw FormatException("build")
                        : Button(() -> { throw FormatException("child") }, Text("child")))),
                } })
            let outer = CatchProbe(true, () -> Column{ Children: []Blob{ Cell.Mount[CatchProbe](() -> inner) } })
            using let host = HeadlessWindowHost(outer, 200, 200)
            for name in broken ? []string{ "go" } : []string{ "go", "own", "child" } {
                host.Click(AccessibilityRole.Button, name)
                for _ in 0 ... 3 { host.RenderFrame() }
            }
            Check.Equal(broken ? "first" : "first own", String.Join(" ", inner.Errors))
            Check.Equal(broken ? "build" : "child", String.Join(" ", outer.Errors))
        }
    }

    private func TestRemovedCell() {
        let stage = ErrorStage(true, _ -> Container{ })
        using let _ = stage
        CallbackDispatch.Invoke(() -> { stage.Probe.Win.FocusChanged += (_ bool) -> stage.Fail() }, stage.Probe)
        stage.Failing = true
        for focused in []bool{ false, true } {
            stage.Host.SetFocused(focused)
            stage.Settle()
        }
        Check.Equal((2, 0), (stage.Inner.Errors.Count, stage.Outer.Errors.Count))
    }

    private func TestFallbackState() {
        for run in 0 ... 4 {
            let (building, stateFirst) = (run < 2, run % 2 == 0)
            let detail = State[string]("short")
            let name = Context[string]("none")
            let title = State[string]("a")
            var failing = building
            let content = () -> {
                let label = name.Read() == "" ? "" : "go"
                return failing ? throw FormatException("x") : cast[Blob](Button(() -> { throw FormatException("x") }, Text(label)))
            }
            let probe = CatchProbe(true, content, () -> Text("${name.Read()} ${detail.Value}"))
            using let host = HeadlessWindowHost(LambdaCell(() -> name.Scope(title.Value, () -> Column{
                Children: []Blob{ Cell.Mount[CatchProbe](() -> probe) } })), 200, 200)
            let expect = (text string) -> {
                host.RenderFrame()
                let _ = Check.NotNull(host.Find(AccessibilityRole.Text, text), "$text, run $run")
            }
            if !building { host.Click(AccessibilityRole.Button, "go") }
            expect("a short")
            Check.Equal(1, probe.Errors.Count)
            if stateFirst { detail.Value = "long" } else { title.Value = "b" }
            expect(stateFirst ? "a long" : "b short")
            detail.Value = "long"
            title.Value = "b"
            expect("b long")
            failing = false
            probe.Again()
            host.RenderFrame()
            let _ = Check.NotNull(host.Find(AccessibilityRole.Button, "go"))
        }
    }

    private func TestAppGoesOn() {
        // OnError shows a message and keeps the content.
        let child = RebuildProbe((_ RebuildProbe) -> Button(() -> { throw FormatException("x") }, Text("go")))
        let page = (message string) -> Column{ Children: []Blob{ Cell.Mount[RebuildProbe](() -> child), Text(message) } }
        let probe = CatchProbe(true, () -> page("fine"), () -> page("failed"))
        using let host = HeadlessWindowHost(probe, 200, 200)
        let builds = child.Builds
        host.Click(AccessibilityRole.Button, "go")
        host.RenderFrame()
        let _ = Check.NotNull(host.Find(AccessibilityRole.Text, "failed"))
        Check.Equal(builds + 1, child.Builds, "A callback that fails still rebuilds its Cell")

        // An error that nobody takes leaves the Cell as it was.
        let count = State[int32](0)
        let passing = CatchProbe(false, () -> Button(() -> { throw FormatException("x") }, Text("count ${count.Value}")))
        using let other = HeadlessWindowHost(passing, 200, 200)
        let _ = Check.Throws[FormatException](() -> other.Click(AccessibilityRole.Button, "count 0"))
        count.Value = 1
        other.RenderFrame()
        let _ = Check.NotNull(other.Find(AccessibilityRole.Button, "count 1"))
    }

    private func TestFailingOnError() {
        for building in []bool{ true, false } {
            let inner = CatchProbe(true, () -> building ? throw FormatException("first")
                : cast[Blob](Button(() -> { throw FormatException("first") }, Text("go"))), () -> throw FormatException("second"))
            let outer = CatchProbe(true, () -> Column{ Children: []Blob{ Cell.Mount[CatchProbe](() -> inner) } })
            using let host = HeadlessWindowHost(outer, 200, 200)
            if !building { host.Click(AccessibilityRole.Button, "go") }
            Check.Equal("first", String.Join(" ", inner.Errors))
            Check.Equal("second", String.Join(" ", outer.Errors))
        }
    }

    private func TestInvokeAsync() {
        using let stage = ErrorStage(true, _ -> Container{ })
        var task Task?
        CallbackDispatch.Invoke(() -> {
            task = Application.InvokeAsync(() -> { throw FormatException("x") })
        }, stage.Probe)
        stage.Settle()
        let _ = Check.Throws[FormatException](() -> task!!.GetAwaiter().GetResult())
        Check.Empty(stage.Inner.Errors)
    }

    private func TestRenderAsync() {
        using let session = OffscreenRenderSession.CreateSoftware(CancellationToken.None).Session!!
        let options = OffscreenRenderOptions(LayoutSize(20.0, 20.0))
        let render = (root Cell, token CancellationToken) -> session.RenderAsync(root, options, token).GetAwaiter().GetResult()
        let _ = Check.Throws[FormatException](() -> {
            let _ = render(LambdaCell(() -> throw FormatException("x")), CancellationToken.None)
        })
        let _ = Check.NotNull(render(CatchProbe(true, () -> throw FormatException("x")), CancellationToken.None))
        Check.Null(render(LambdaCell(() -> Container{ }), CancellationToken(true)))
    }

    private func TestSvgLoad() {
        let _ = Check.Throws[FileNotFoundException](() -> {
            let _ = SvgSource.Load(Path.Combine(AppContext.BaseDirectory, "missing.svg"))
        })
    }

    private func TestImageLoad() {
        let source = ImageSource.FromAsync(async (_ CancellationToken) -> {
            await Task.Yield()
            throw FormatException("x")
        })
        let errors = List[string]()
        let probe = CatchProbe(true, () -> Image{ Source: source, Width: Length.Px(20), Height: Length.Px(20),
            Fallback: Text("broken"), OnLoadFailed: (error Exception) -> errors.Add(error.Message) })
        using let host = HeadlessWindowHost(probe, 200, 200)
        renderUntil(host, errors)
        Check.Equal("x", String.Join(" ", errors))
        Check.Empty(probe.Errors)
        let _ = Check.NotNull(host.Find(AccessibilityRole.Text, "broken"))
    }
}

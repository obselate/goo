package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.Threading
import System.Threading.Tasks

/// Starts work in its constructor, before it has a window.
internal sealed class EagerCell : Cell {
    internal let Log List[string] = List[string]()
    internal let Token CancellationToken
    internal let Stopped WindowTimer
    internal var HostError string = ""

    internal init() {
        Token = Lifetime
        try { let _ = Host } catch (error InvalidOperationException) { HostError = error.Message }
        Check.True(Post(() -> Log.Add("Post")))
        Run((_ CancellationToken) -> {
            Log.Add("Run")
            return Task.CompletedTask
        })
        RunBackground((_ CancellationToken) -> Post(() -> Log.Add("RunBackground")))
        Check.True(After(TimeSpan.FromMilliseconds(1.0), () -> Log.Add("After")).IsActive)
        let _ = Every(TimeSpan.FromMilliseconds(1.0), () -> Log.Add("Every"))
        Stopped = After(TimeSpan.FromMilliseconds(1.0), () -> Log.Add("Stopped"))
        Stopped.Dispose()
    }

    protected override func Mounted() -> Log.Add("Mounted")
    protected override func Build() Blob -> Text(String.Join(" ", Log))
}

/// Rebuilds on request, also while another Cell builds.
internal sealed class RequestCell(build Func[Blob]) : Cell {
    internal func Request() -> Rebuild()
    internal func Move(value float64) { Animate(value).To(1.0) }
    protected override func Build() Blob -> build()
}

/// Owns an animation and shows its value.
internal sealed class AnimCell : Cell {
    internal let Motion Anim[float64]
    internal var Builds int32
    internal var Shown float64
    internal var SnapInBuild float64?
    internal init(changed Action[float64]?) { Motion = Animate(0.0, changed) }
    internal func Request() -> Rebuild()

    protected override func Build() Blob {
        Builds++
        if let value = SnapInBuild { Motion.Snap(value) }
        Shown = Motion.Value
        return Text("$Shown")
    }
}

internal sealed class PropsCell : Cell[int32] {
    protected override func Build() Blob -> Text("$Props")
}

/// Reads a trait of its child while it measures.
internal sealed class TraitLayout(size LayoutKey[float64]) : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize -> LayoutSize(1, 1)
    public func Arrange(context LayoutContext, finalSize LayoutSize) ->
        context.ArrangeChild(0, ElementRect(0, 0, context.GetChildTrait(0, size), 1))
}

/// Checks that a call works, or that it throws an error that names the fix.
internal shared class BehaviorMistakeSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Mistakes", "WorkFromAConstructorStartsAtTheMount", () -> TestConstructor(), false)
        runner.Add("Mistakes", "BuildOnlyReads", () -> TestBuild(), false)
        runner.Add("Mistakes", "ScrollCallsWaitForTheMount", () -> TestScrollBeforeMount(), false)
        runner.Add("Mistakes", "NegativePositionsAreTheStart", () -> TestNegativePositions(), false)
        runner.Add("Mistakes", "PathsStartWhereTheyAre", () -> TestPaths(), false)
        runner.Add("Mistakes", "GradientCentersMayBeOutside", () -> TestGradientCenter(), false)
        runner.Add("Mistakes", "EditorsNeedNoController", () -> TestEditorController(), false)
        runner.Add("Mistakes", "FocusScopesNeedNoFocusableRoot", () -> TestFocusScopes(), false)
        runner.Add("Mistakes", "StateStylesTakeTransitions", () -> TestStateTransitions(), false)
        runner.Add("Mistakes", "SnapReachesEveryReader", () -> TestSnap(), false)
        runner.Add("Mistakes", "EventsEndWithTheirHandler", () -> TestEndedEvents(), false)
        runner.Add("Mistakes", "ValuesNobodySetThrow", () -> TestUnsetValues(), false)
        runner.Add("Mistakes", "NullBlobsThrow", () -> TestNullBlobs(), false)
        runner.Add("Mistakes", "DeclarationsNameTheFix", () -> TestDeclarations(), false)
        runner.Add("Mistakes", "OtherThreadsThrow", () -> TestThreads(), false)
        runner.Add("Mistakes", "LateCallsReturnFalse", () -> TestLateCalls(), false)
        runner.Add("Mistakes", "ModalWindowsBlockInput", () -> TestModalInput(), false)
    }

    private func fails(call Action, name string, fix string = "") {
        let error = Check.Throws[InvalidOperationException](call, name)
        Check.Contains(fix, error.Message, name)
    }

    private func TestConstructor() {
        let cell = EagerCell()
        Check.Contains("Mounted", cell.HostError)
        Check.Equal(0, cell.Log.Count, "Nothing runs before the mount")
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> Column(Cell.Mount[EagerCell](() -> cell))))
        Check.Equal("Post Run Mounted", String.Join(" ", cell.Log))
        let until = Environment.TickCount64 + 5000L
        while !(cell.Log.Contains("After") && cell.Log.Contains("Every") && cell.Log.Contains("RunBackground"))
            && Environment.TickCount64 < until {
            Thread.Sleep(2)
            host.Pump()
        }
        for name in []string{ "After", "Every", "RunBackground" } { Check.True(cell.Log.Contains(name), name) }
        Check.False(cell.Log.Contains("Stopped"), "A timer that was stopped before the mount")
        Check.False(cell.Token.IsCancellationRequested)
        host.Dispose()
        Check.True(cell.Token.IsCancellationRequested, "The token of the constructor ends with the Cell")
    }

    private func TestBuild() {
        let (number, items, setting) = (State[int32](0), ObservableCollection[int32](), Context[int32](0))
        let other = RequestCell(() -> Text("${items.Count}"))
        var window Window?
        var call Action?
        var error Exception?
        using let host = TestHost()
        let first = RequestCell(() -> {
            if let run = call {
                call = nil
                try { run() } catch (problem Exception) { error = problem }
            }
            return Column(Cell.Mount[RequestCell](() -> other), Text("${Cell.Observe(items).Count}"))
        })
        window = host.Mount(first)
        host.Pump()
        for (name, run) in [](string, Action){
            ("Application.Post", () -> { let _ = Application.Post(() -> {}) }),
            ("Application.InvokeAsync", () -> { let _ = Application.InvokeAsync(() -> Task.CompletedTask) }),
            ("Application.InvokeAsync", () -> { let _ = Application.InvokeAsync[int32](() -> Task.FromResult(1)) }),
            ("State.Post", () -> { let _ = number.Post(() -> {}) }),
            ("Window.After", () -> { let _ = window!!.After(TimeSpan.Zero, () -> {}) }),
            ("Window.Every", () -> { let _ = window!!.Every(TimeSpan.FromSeconds(1.0), () -> {}) }),
            ("Context.Set", () -> setting.Set(window!!, 1)),
            ("Context.Clear", () -> { let _ = setting.Clear(window!!) }),
            ("Cell.Rebuild", () -> other.Request()),
            ("Cell.Rebuild", () -> first.Request()),
            ("observed", () -> items.Add(1)),
        } {
            call = run
            error = nil
            first.Request()
            host.Pump()
            Check.True(error is InvalidOperationException, "$name: ${error?.Message}")
            Check.Contains(name, error!!.Message)
            Check.Contains("not allowed during Build: call it in an event", error!!.Message)
        }
        Check.Equal(1, items.Count, "A collection changes before it reports the change")

        let _ = Check.Throws[ArgumentNullException](() -> { let _ = window!!.After(TimeSpan.FromSeconds(-1.0), nil) })
        let _ = Check.Throws[ArgumentOutOfRangeException](() -> { let _ = window!!.After(TimeSpan.FromSeconds(-1.0), () -> {}) })
    }

    private func tall(handle ElementHandle) Blob ->
        Column{ Handle: handle, Width: 100, Height: 100, OverflowY: Overflow.Scroll,
            Children: { Container{ Width: 50, Height: 1000, FlexShrink: 0 } } }

    private func render(host HeadlessWindowHost) { for _ in 0 ... 90 { host.RenderFrame() } }

    private func TestScrollBeforeMount() {
        for (name, expected, call) in [](string, float64, Func[ElementHandle, bool]){
            ("ScrollTo", 300.0, h -> h.ScrollTo(y: 300.0)),
            ("JumpTo", 300.0, h -> h.JumpTo(y: 300.0)),
            ("ScrollBy", 300.0, h -> h.ScrollBy(dy: 300.0)),
            ("ScrollToEnd", 900.0, h -> h.ScrollToEnd()),
            ("The last call", 200.0, h -> h.ScrollToEnd() && h.ScrollTo(y: 200.0)),
        } {
            let (handle, shown) = (ElementHandle(), State[bool](false))
            using let host = HeadlessWindowHost(LambdaCell(() -> shown.Value ? Column(tall(handle)) : Column()), 200, 200)
            Check.True(call(handle), "$name is stored")
            shown.Value = true
            render(host)
            Check.Approx(expected, handle.ScrollOffset.Y, 0.5, name)
        }

        let row = (index int32) -> Container{ Key: "row$index" }
        for (name, call) in [](string, Func[ElementHandle, bool]){
            ("ScrollToItem", h -> h.ScrollToItem("row50")),
            ("RestoreAnchor", h -> h.RestoreAnchor(VirtualScrollAnchor("row50", Point{}))),
        } {
            let handle = ElementHandle()
            Check.True(call(handle), "$name is stored")
            using let host = TestHost()
            let _ = host.Mount(LambdaCell(() -> {
                let list = Virtual.List(100, 20, row)
                list.Handle = handle
                list.Height = 100
                return Column(list)
            }))
            host.Pump(5)
            Check.Approx(1000.0, handle.ScrollOffset.Y, 0.5, name)
        }

        let (child, list) = (ElementHandle(), ElementHandle())
        Check.True(child.ScrollIntoView())
        using let host = HeadlessWindowHost(LambdaCell(() -> Column(Column{ Handle: list, Height: 100,
            OverflowY: Overflow.Scroll, Children: { Container{ Height: 500, FlexShrink: 0 },
                Container{ Handle: child, Height: 50, FlexShrink: 0 } } })), 200, 200)
        render(host)
        Check.Approx(450.0, list.ScrollOffset.Y, 0.5, "ScrollIntoView")
    }

    private func TestNegativePositions() {
        let (scroller, entry) = (ElementHandle(), ElementHandle())
        let controller = TextEditorController("text")
        using let host = HeadlessWindowHost(LambdaCell(() -> Column(tall(scroller),
            TextEntry{ Handle: entry, Value: "text" }, TextEditor{ Controller: controller, Height: 40 })), 200, 200)
        render(host)
        let window = host.Window!!
        for call in []Func[bool]{
            () -> scroller.JumpTo(y: -20.0), () -> scroller.ScrollTo(y: -20.0), () -> scroller.JumpTo(-1.0, -1.0),
        } {
            Check.True(scroller.JumpTo(y: 50.0))
            Check.True(call())
            render(host)
            Check.Approx(0.0, scroller.ScrollOffset.Y, 0.5)
        }
        controller.ScrollTo(-5.0, -5.0)
        Check.Equal((0.0, 0.0), (controller.ScrollTargetX, controller.ScrollTargetY))

        controller.Selection = TextSelection(TextPosition(-4), TextPosition(2))
        Check.Equal(TextSelection(TextPosition(0), TextPosition(2)), controller.Selection)

        Check.True(entry.SelectText(-3, 2))
        Check.Equal("te", window.Input.SelectedText)
        Check.True(window.Input.SetSelection(-4, 3))
        Check.Equal("tex", window.Input.SelectedText)
    }

    private func pixels(draw Action[Painter]) string {
        let shape = Shape((p Painter, _ LayoutSize) -> {
            p.Stroke = Stroke(Paint(Color.Rgb(200, 0, 0)), 4.0)
            draw(p)
        })
        shape.Width = 60
        shape.Height = 60
        return Convert.ToHexString(BehaviorHeadlessSuite.Render(LambdaCell(() -> shape)).Pixels)
    }

    private func TestPaths() {
        Check.Equal(pixels(p -> {
            p.MoveTo(10, 10)
            p.LineTo(50, 10)
            p.LineTo(50, 50)
        }), pixels(p -> {
            p.LineTo(10, 10)
            p.LineTo(50, 10)
            p.LineTo(50, 50)
        }), "A first LineTo starts the path")
        Check.Equal(pixels(p -> {
            p.MoveTo(10, 10)
            p.LineTo(50, 10)
            p.LineTo(50, 50)
            p.ClosePath()
            p.MoveTo(10, 10)
            p.LineTo(10, 50)
        }), pixels(p -> {
            p.MoveTo(10, 10)
            p.LineTo(50, 10)
            p.LineTo(50, 50)
            p.ClosePath()
            p.LineTo(10, 50)
        }), "A line after ClosePath starts where the closed path started")
    }

    private func TestGradientCenter() {
        let gradient = RadialGradient(-0.5, 1.5, 1.0, Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255))
        Check.Equal((-0.5, 1.5), (gradient.CenterX, gradient.CenterY))
        let image = BehaviorHeadlessSuite.Render(LambdaCell(() -> Container{ Width: 40, Height: 40, BackgroundGradient: gradient }))
        let red = (x int32, y int32) -> int32(BehaviorHeadlessSuite.Pixel(image, x, y).R)
        Check.True(red(0, 39) > red(20, 20) && red(20, 20) >= red(39, 0), "The color changes away from the bottom left corner")
        let _ = Check.Throws[ArgumentOutOfRangeException](() -> RadialGradient(Double.NaN, 0.5, 0.5, Color.Black, Color.White))
    }

    private func TestEditorController() {
        let (rebuild, handle) = (State[int32](0), ElementHandle())
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> Column(TextEditor{ Handle: handle, Height: 60 + rebuild.Value })))
        Check.True(handle.Focus())
        host.Input.CommitText("kept")
        rebuild.Value = 1
        host.Pump(2)
        Check.Equal("kept", host.Input.Editor?.Text)
    }

    private func TestFocusScopes() {
        let (panel, first, second) = (ElementHandle(), ElementHandle(), ElementHandle())
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Column(Button(Text("Outside")), Container{ Handle: panel, Children: {
            Text("Title"), Button{ Handle: first }, Button{ Handle: second } } })))
        using let opened = panel.FocusScope(FocusScopeOptions(modal: true))
        host.Pump(2)
        Check.True(first.IsFocused, "A scope on a Container focuses its first element")
        Check.True(window.Input.MoveFocus() && second.IsFocused && window.Input.MoveFocus() && first.IsFocused)

        for (name, target) in [](string, ElementHandle){ ("Not mounted", ElementHandle()), ("Not focusable", panel) } {
            let inner = ElementHandle()
            using let next = TestHost()
            let _ = next.Mount(LambdaCell(() -> Column(Portal{ FocusScope: FocusScopeOptions{ InitialFocus: target },
                Children: { Button{ Handle: inner } } })))
            next.Pump(2)
            Check.True(inner.IsFocused, name)
        }
    }

    private func TestStateTransitions() {
        let second = TimeSpan.FromSeconds(1.0)
        for theme in []Theme?{ nil, Theme{ Button: Style{ Opacity: 1.0, HoverStyle: Style{ Opacity: 0.0, TransitionDuration: second } } } } {
            let handle = ElementHandle()
            let button = Button{ Handle: handle, Width: 100, Height: 100 }
            if theme == nil {
                button.HoverStyle = Style{ Opacity: 0.0, TransitionDuration: second }
            }
            using let host = TestHost()
            let window = host.Mount(LambdaCell(() -> Column(Theme.Scope(theme, () -> button))))
            let opacity = () -> float64(handle.AttachedNode()!!.Opacity)
            host.Input.PointerMove(1, PointerDevice.Mouse, 10, 10, KeyModifiers{}, 0)
            host.Pump(1, 0.0)
            let _ = window.UpdateTree(0.5)
            Check.Approx(0.5, opacity(), 0.01, "The transition of the hover style runs, theme ${theme != nil}")
            host.Input.PointerMove(1, PointerDevice.Mouse, 300, 250, KeyModifiers{}, 0)
            host.Pump(1, 0.0)
            Check.Approx(1.0, opacity(), 0.001, "The base style has no transition, theme ${theme != nil}")
        }
    }

    private func TestSnap() {
        let seen = List[float64]()
        let owner = AnimCell((v float64) -> seen.Add(v))
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> Column(Cell.Mount[AnimCell](() -> owner),
            Cell.Scope(() -> Text("${owner.Motion.Value}")))))
        let builds = owner.Builds
        owner.Motion.Snap(2.0)
        host.Pump()
        Check.Equal((builds + 1, 2.0), (owner.Builds, owner.Shown), "Snap rebuilds the reader")
        Check.Equal("2", String.Join(" ", seen))
        owner.Motion.Snap(2.0)
        host.Pump()
        Check.Equal(builds + 1, owner.Builds, "An equal value changes nothing")
        owner.SnapInBuild = 5.0
        owner.Request()
        host.Pump(3)
        Check.Equal((builds + 2, 5.0), (owner.Builds, owner.Shown), "Snap during Build")
    }

    private func TestEndedEvents() {
        var (pointer, wheel) = (default(PointerEvent), default(WheelEvent))
        var (key, focus) = (default(KeyEvent), default(FocusEvent))
        let handle = ElementHandle()
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> Column(Container{ Handle: handle, Width: 50, Height: 50, Focusable: true,
            OnPointerDown: e -> {
                e.StopPropagation()
                pointer = e
            },
            OnWheel: e -> { wheel = e }, OnFocus: e -> { focus = e },
            OnKeyDown: e -> {
                key = e
                return false
            } })))
        Check.True(handle.Focus())
        host.Input.PointerPress(1, PointerDevice.Mouse, 10, 10, PointerButton.Primary, KeyModifiers{}, 1)
        host.Input.PointerWheel(10, 10, 0, -1, KeyModifiers{})
        host.Input.KeyPress(Key.A, KeyModifiers{})
        for (name, call) in [](string, Action){
            ("PointerEvent.StopPropagation", () -> pointer.StopPropagation()),
            ("PointerEvent.PreventDefault", () -> pointer.PreventDefault()),
            ("PointerEvent.Capture", () -> pointer.Capture()),
            ("PointerEvent.ReleaseCapture", () -> pointer.ReleaseCapture()),
            ("WheelEvent.StopPropagation", () -> wheel.StopPropagation()),
            ("WheelEvent.PreventDefault", () -> wheel.PreventDefault()),
            ("KeyEvent.StopPropagation", () -> key.StopPropagation()),
            ("KeyEvent.PreventDefault", () -> key.PreventDefault()),
            ("FocusEvent.StopPropagation", () -> focus.StopPropagation()),
        } { fails(call, name, "before the first await") }
    }

    private func TestUnsetValues() {
        fails(() -> { let _ = Theme.Read() }, "Theme.Read", "Window.EffectiveTheme")
        let (theme, key) = (Theme{}, ThemeKey[int32]())
        fails(() -> { let _ = theme.Get(key) }, "ThemeKey", "default value")
        fails(() -> { let _ = key.Default }, "ThemeKey.Default", "default value")
        let named = ThemeKey[string]{ Name: "app.font" }
        fails(() -> { let _ = theme.Get(named) }, "Named ThemeKey", "app.font")
        Check.Equal((2, 3, 4), (theme.Get(key, 2), theme.With(key, 3).Get(key), theme.Get(ThemeKey[int32](4))))

        let size = LayoutKey[float64]()
        fails(() -> { let _ = size.Get(Container{}) }, "LayoutKey", "default value")
        fails(() -> { let _ = size.Default }, "LayoutKey.Default", "default value")
        Check.Equal((1.0, 2.0), (size.Get(size.Set(Container{}, 1.0)), LayoutKey[float64](2.0).Get(Container{})))
        fails(() -> { let _ = BehaviorHeadlessSuite.Render(LambdaCell(() -> Container{ Layout: TraitLayout(size), Children: { Text("a") } })) },
            "LayoutContext.GetChildTrait", "default value")
    }

    private func TestNullBlobs() {
        let missing = ([1]Blob)[0]
        for (name, add) in [](string, Action){
            ("Constructor", () -> { let _ = Column(Text("a"), missing) }),
            ("Children", () -> { let _ = Container{ Children: []Blob{ Text("a"), missing } } }),
            ("Add", () -> Column(Text("a")).Children.Add(missing)),
            ("Insert", () -> Column(Text("a")).Children.Insert(1, missing)),
            ("Portal", () -> { let _ = Portal(Text("a"), missing) }),
            ("Button", () -> { let _ = Button(Text("a"), missing) }),
        } {
            let error = Check.Throws[ArgumentNullException](add, name)
            Check.Contains("Child 1 is null", error.Message, name)
        }
        fails(() -> {
            using let host = TestHost()
            let _ = host.Mount(LambdaCell(() -> missing))
        }, "Build", "LambdaCell.Build returned null")
    }

    private func TestDeclarations() {
        for portal in []Portal{
            Portal{ Placement: PortalPlacement.TopStart }, Portal{ AnchorRect: ElementRect(0, 0, 1, 1) },
            Portal{ CollisionBounds: ElementRect(0, 0, 1, 1) }, Portal{ HideWhenAnchorClipped: true },
        } {
            fails(() -> {
                using let host = TestHost()
                let _ = host.Mount(LambdaCell(() -> Column(portal)))
            }, "Portal", "Anchor")
        }
        fails(() -> { let _ = BehaviorHeadlessSuite.Render(LambdaCell(() -> Cell.Mount[PropsCell]())) }, "Cell.Mount", "first argument")

        let same = LambdaCell(() -> Column(Container{ Key: "a" }, Container{ Key: "a" }))
        fails(() -> {
            using let host = TestHost()
            let _ = host.Mount(same)
        }, "Duplicate key", "unique key")

        for (name, bind) in [](string, Action[AnimatedStyle, Anim[Length]]){
            ("OutlineWidth", (style, length) -> { style.OutlineWidth = length }),
            ("OutlineOffset", (style, length) -> { style.OutlineOffset = length }),
            ("TextStrokeWidth", (style, length) -> { style.TextStrokeWidth = length }),
        } {
            let _ = Check.Throws[ArgumentOutOfRangeException](
                () -> { let _ = BehaviorHeadlessSuite.Render(AnimatedLengthCell(Length.Percent(10), bind)) }, "$name in percent")
        }
    }

    private func TestThreads() {
        let owner = AnimCell(nil)
        using let host = TestHost()
        let window = host.Mount(owner)
        let motion = owner.Motion
        for (name, call) in [](string, Action){
            ("Anim.To", () -> motion.To(1.0)), ("Anim.Play", () -> motion.Play(0.0, 1.0)),
            ("Anim.Snap", () -> motion.Snap(1.0)), ("Anim.Pause", () -> motion.Pause()),
            ("Anim.Resume", () -> motion.Resume()), ("Anim.Seek", () -> motion.Seek(TimeSpan.Zero)),
            ("Anim.Value", () -> { let _ = motion.Value }), ("Anim.Target", () -> { let _ = motion.Target }),
            ("Anim.Velocity", () -> { let _ = motion.Velocity }), ("Anim.IsRunning", () -> { let _ = motion.IsRunning }),
            ("Window property", () -> { let _ = window.Title }), ("Window property", () -> { let _ = window.Size }),
            ("Window property", () -> { let _ = window.IsFocused }), ("Window property", () -> { let _ = window.IsOpen }),
            ("Window property", () -> { let _ = window.Metrics }), ("Window.Title", () -> { window.Title = "a" }),
        } {
            let error = Task.Run(() -> Check.Throws[InvalidOperationException](call, name)).GetAwaiter().GetResult()
            Check.Contains(name, error.Message)
            Check.Contains("Application.Post", error.Message)
        }
        Check.Equal(0.0, motion.Value)
    }

    private func TestLateCalls() {
        let image = DynamicImageSource()
        image.Dispose()
        Check.False(image.Publish(1, 1, [4]uint8), "DynamicImageSource.Publish")
        Check.False(image.Publish(ImageSource(1, 1, [4]uint8)), "DynamicImageSource.Publish of a source")
        var released = 0
        Check.False(image.PublishTransfer(1, 1, [4]uint8, () -> { released++ }), "DynamicImageSource.PublishTransfer")
        let data = ShaderData([4]uint8)
        Check.True(data.Publish([4]uint8))
        data.Dispose()
        Check.False(data.Publish([4]uint8), "ShaderData.Publish")
        Check.False(data.PublishTransferred([4]uint8, () -> { released++ }), "ShaderData.PublishTransferred")
        Check.Equal(2, released, "Goo gives the arrays back")

        let layer = TextPresentationLayer(TextDocument("text"))
        layer.Dispose()
        let (start, style) = (TextRange(0, 1), Style{ Color: Color.White })
        for (name, call) in [](string, Action){
            ("SetStyle", () -> layer.SetStyle("a", start, style)), ("ReplaceStyles", () -> layer.ReplaceStyles([]TextStyleRange{})),
            ("RemoveStyle", () -> { let _ = layer.RemoveStyle("a") }), ("SetReplacement", () -> layer.SetReplacement("a", start, "b")),
            ("SetHiddenRange", () -> layer.SetHiddenRange("a", start)), ("RemoveProjection", () -> { let _ = layer.RemoveProjection("a") }),
            ("Remove", () -> { let _ = layer.Remove("a") }), ("Clear", () -> layer.Clear()),
        } { let _ = Check.Throws[ObjectDisposedException](call, "TextPresentationLayer." + name) }

        let number = State[int32](0)
        Application.EndDispatcherSession()
        Check.False(Application.Post(() -> {}), "Application.Post after the application ended")
        Check.False(number.Post(() -> {}), "State.Post after the application ended")
        Check.True(Application.InvokeAsync(() -> {}).IsCanceled, "Application.InvokeAsync after the application ended")
        using let host = TestHost()
        let _ = host.Mount(LambdaCell(() -> Container{}))
        var ran = false
        Check.True(Application.Post(() -> { ran = true }), "A new window starts the application again")
        host.Pump()
        Check.True(ran)
    }

    private func TestModalInput() {
        let (entry, clicks) = (ElementHandle(), List[int32]())
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Column(Button{ Width: 50, Height: 50, OnClick: () -> clicks.Add(1) },
            TextEntry{ Handle: entry, Value: "text" })))
        Check.True(entry.Focus())
        using let modal = window.BeginNativeModal(out var _)!!
        for (name, call) in [](string, Func[bool]){
            ("CommitText", () -> host.Input.CommitText("x")), ("SetComposition", () -> host.Input.SetComposition("x", 0, 1)),
            ("FinishComposition", () -> host.Input.FinishComposition()),
            ("DeleteSurroundingText", () -> host.Input.DeleteSurroundingText(1, 0)),
            ("SetSelection", () -> window.Input.SetSelection(0, 1)), ("MoveFocus", () -> window.Input.MoveFocus()),
            ("Execute", () -> window.Input.Execute(TextCommand(TextCommandKind.SelectAll))), ("ElementHandle.Focus", () -> entry.Focus()),
        } { Check.False(call(), name) }
        host.Input.PointerMove(1, PointerDevice.Mouse, 10, 10, KeyModifiers{}, 0)
        host.Input.PointerPress(1, PointerDevice.Mouse, 10, 10, PointerButton.Primary, KeyModifiers{}, 1)
        host.Input.PointerRelease(1, PointerDevice.Mouse, 10, 10, PointerButton.Primary, KeyModifiers{}, 0)
        host.Input.PointerWheel(10, 10, 0, -1, KeyModifiers{})
        host.Input.KeyPress(Key.A, KeyModifiers{})
        Check.Equal(0, clicks.Count, "A click on a blocked window")
    }
}

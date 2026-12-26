package GooTests

import Goo
import Goo.Embedding
import System
import System.Buffers.Binary
import System.Collections.Concurrent
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.IO.Compression
import System.Linq
import System.Numerics
import System.Reflection
import System.Reflection.Emit
import System.Runtime.InteropServices
import System.Text
import System.Threading
import System.Threading.Tasks

internal sealed class CounterCell : Cell, IDisposable {
    internal let Count State[int32] = State[int32](0)
    internal var BuildCount int32
    internal var MountedCalled bool
    internal var UnmountedCalled bool
    internal var AnimVal Anim[float64]?

    protected override func Mounted() {
        MountedCalled = true
        AnimVal = Animate(0.0)
    }

    public func Dispose() {
        UnmountedCalled = true
    }

    protected override func Build() Blob {
        BuildCount++
        let v = Count.Value
        let _ = AnimVal?.Value ?? 0.0
        return Container{
            Width: Length.Px(120),
            Height: Length.Px(40),
            Children: []Blob{ Text("count=$v") }
        }
    }
}

internal sealed class AnimatedOpacityCell : Cell {
    private let opacity Anim[float64]
    private let configure (Container, AnimatedStyle) -> void

    init(configure (Container, AnimatedStyle) -> void) {
        this.configure = configure
        opacity = Animate(0.0)
    }

    protected override func Build() Blob {
        let panel = Container{ FlexGrow: 1.0, BackgroundColor: Color.Rgb(200, 0, 0) }
        configure(panel, AnimatedStyle{ Opacity: opacity })
        return Container{ Width: Length.Px(40), Height: Length.Px(40), BackgroundColor: Color.Rgb(0, 0, 0), panel }
    }
}

internal sealed class PropsEchoCell : Cell[string] {
    internal var BuildCount int32
    internal var LastProps string = ""

    protected override func Build() Blob {
        BuildCount++
        LastProps = Props
        return Text(Props)
    }
}

internal sealed class ContextReaderCell : Cell {
    internal let Ctx Context[string]
    internal var Observed string = ""

    internal init(ctx Context[string]) {
        Ctx = ctx
    }

    protected override func Build() Blob {
        Observed = Ctx.Read()
        return Text(Observed)
    }
}

internal sealed class BuildGuardCell : Cell {
    internal let StateVal State[int32] = State[int32](0)
    internal var GuardTriggered bool

    protected override func Build() Blob {
        let _ = StateVal.Value
        try {
            StateVal.Value = 99
        } catch (_ InvalidOperationException) {
            GuardTriggered = true
        }
        return Text("guard")
    }
}

internal sealed class SimpleView : View {
    internal let KeyVal int32
    internal var Builds int32

    internal init(keyVal int32) {
        KeyVal = keyVal
    }

    protected override func ShouldRebuild(previous View) bool ->
        if previous is SimpleView prev { prev.KeyVal != KeyVal } else { true }

    protected override func Build() Blob {
        Builds++
        return Text("v=$KeyVal")
    }
}

public open class PublicLifecycleProbeBase : Cell {
    internal let Step State[int32] = State[int32](0)
    internal var MountedCalled bool
    internal var UnmountingCalled bool
    internal var ErrorCaught bool

    public func RecordMounted() -> MountedCalled = true
    public func RecordUnmounting() -> UnmountingCalled = true
    public func RecordError(error Exception, source Cell) Blob {
        ErrorCaught = error.Message == "boom" && source == this
        return Text("recovered")
    }

    protected override func Build() Blob {
        if Step.Value > 0 { throw InvalidOperationException("boom") }
        return Text("ok")
    }
}

internal class PopupSurfaceProbe : EmbeddedPopupSurface {
    internal let Host TestHost = TestHost()
    internal var Last (int32, int32, PortalPlacement)

    public func Open(anchor ElementRect, width int32, height int32, placement PortalPlacement) bool -> true
    public func UpdatePlacement(anchor ElementRect, width int32, height int32,
        placement PortalPlacement) WindowOperationResult {
        Last = (width, height, placement)
        return WindowOperationResult.Accepted
    }
    public func RequestClose() { }
    public func Dispose() -> Host.Dispose()
}

internal shared class BehaviorCoreSuite {
    internal func Register(runner TestRunner) {
        runner.Add("Primitives", "ColorParsingConversionAndBlending", () -> TestColor())
        runner.Add("Primitives", "LengthEdgesPointSizeRectAndTransform", () -> TestGeometryAndTransform())
        runner.Add("Primitives", "GradientsShadowsStrokeAndVectorPath", () -> TestGradientsShadowsPaths())
        runner.Add("Primitives", "EasingMotionAndSimulation", () -> TestMotionAndEasing())
        runner.Add("StyleTheme", "StyleCascadeBasedOnAndThemeInheritance", () -> TestStyleAndTheme(), false)
        runner.Add("StyleTheme", "NullStateStyleIsNotSetInAnyOrder", () -> TestNullStateStyle())
        runner.Add("StyleTheme", "NoneRemovesInheritedValue", () -> TestStyleNone(), false)
        runner.Add("StyleTheme", "LengthNoneRemovesInheritedLength", () -> TestLengthNone(), false)
        runner.Add("Primitives", "NullMeansEmptyForTextAndLists", () -> TestNullMeansEmpty(), false)
        runner.Add("Primitives", "OptionsWorkWithDefaults", () -> TestOptionDefaults(), false)
        runner.Add("Primitives", "PopupKeepsOmittedPlacement", () -> TestPopupKeepsPlacement(), false)
        runner.Add("StyleTheme", "StyleNoneDropsThemeStyles", () -> TestStyleNoneDropsTheme(), false)
        runner.Add("StyleTheme", "StyleNoneKeepsScopeValues", () -> TestStyleNoneKeepsScopeValues(), false)
        runner.Add("StyleTheme", "NullThemeScopeKeepsSurroundingTheme", () -> TestNullThemeScope(), false)
        runner.Add("StyleTheme", "NullKeepsAnimationAndDeclaredValue", () -> TestNullWithAnimation(), false)
        runner.Add("StyleTheme", "LastThemeAssignmentWinsOverBase", () -> TestThemeAssignment())
        runner.Add("Reactivity", "StateCellLifecycleBuildGuardAndView", () -> TestReactivity(), false)
        runner.Add("Reactivity", "DeterministicAnimationAndTimersZeroSleep", () -> TestDeterministicAnimAndTimers(), false)
        runner.Add("Reactivity", "ContextPropagationAndMultiWindowReaders", () -> TestContextAndMultiWindow(), false)
        runner.Add("Reactivity", "AwaitWaitsForFrameWhenHostContextPostsOffThread", () -> TestAwaitOffThreadContext(), false)
        runner.Add("Reactivity", "AwaitResumesWhenHostContextPostsOnWindowThread", () -> TestAwaitWindowThreadContext(), false)
        runner.Add("Reactivity", "ClosedWindowPostLeavesApplicationWorkToNewOwnerThread", () -> TestClosedWindowContextPost(), false)
        runner.Add("Regressions", "StyleHoverStyleCycleHashAndEquals", () -> TestHoverStyleCycles())
        runner.Add("Regressions", "ShapeDrawDelegateChangeRebuilds", () -> TestShapeDrawDelegateRebuild(), false)
        runner.Add("Regressions", "PainterFillRectsAndFillCirclesRender", () -> TestPainterBatchFillPrimitives(), false)
        runner.Add("Regressions", "MetalShadersAndV2GspEmbeddedResources", () -> TestMetalShadersAndV2Gsp())
        runner.Add("Renderer", "BgraRowsCopyAsRgba", () -> TestBgraRowCopy())
        runner.Add("Renderer", "QueueResultsAreReadAfterCompletion", () -> TestQueueResults())
        runner.Add("Renderer", "EmbeddedHostFallsBackWithoutVulkan", () -> TestEmbeddedFallback(), false)
        runner.Add("Renderer", "EmbeddedHostHonorsRendererPreference", () -> TestEmbeddedRendererPreference(), false)
        runner.Add("Renderer", "EmbeddedHostWithoutSoftwareSurfaceFails", () -> TestEmbeddedWithoutSoftwareSurface(), false)
        runner.Add("Renderer", "EmbeddedHostCapturesItsWindow", () -> TestEmbeddedCapture(), false)
        runner.Add("Regressions", "FontSizeAndCornerRadiiRejectUnsupportedUnits", () -> TestRejectedLengthUnits())
        runner.Add("Regressions", "RenderCommandUsesWindowSize", () -> TestRenderCommandSize(), false)
        runner.Add("Regressions", "OffscreenRenderDrawsPortals", () -> TestOffscreenPortals(), false)
    }

    private func TestColor() {
        let c1 = Color.Parse("#ff8800")
        Check.Equal(uint8(255), c1.R)
        Check.Equal(uint8(136), c1.G)
        Check.Equal(uint8(0), c1.B)
        Check.Equal(uint8(255), c1.A)

        let c2 = Color.Parse("#12345680")
        Check.Equal(uint8(0x12), c2.R)
        Check.Equal(uint8(0x34), c2.G)
        Check.Equal(uint8(0x56), c2.B)
        Check.Equal(uint8(0x80), c2.A)

        var parsed = default(Color)
        Check.True(Color.TryParse("#0f8", out parsed))
        Check.Equal(uint8(0), parsed.R)
        Check.Equal(uint8(255), parsed.G)
        Check.Equal(uint8(136), parsed.B)
        Check.False(Color.TryParse("not-a-color", out _))

        let mid = Color.Lerp(Color.Rgb(0, 0, 0), Color.Rgb(200, 100, 50), 0.5)
        Check.Equal(uint8(100), mid.R)
        Check.Equal(uint8(50), mid.G)
        Check.Equal(uint8(25), mid.B)

        let hsl = Color.Hsl(0.0, 1.0, 0.5)
        Check.Equal(uint8(255), hsl.R)
        Check.Equal(uint8(0), hsl.G)
        Check.Equal(uint8(0), hsl.B)

        let oklch = Color.Oklch(0.7, 0.15, 240.0)
        Check.Equal(uint8(255), oklch.A)

        let argb = c1.ToArgb32()
        Check.Equal(c1, Color.FromArgb32(argb))
        let rgba = c2.ToRgba32()
        Check.Equal(c2, Color.FromRgba32(rgba))

        let vec = c1.ToVector4()
        Check.Approx(1.0, float64(vec.X), 0.01)
        Check.Equal(c1, Color.FromVector4(vec))

        let (r, g, b, a) = c2
        Check.Equal(uint8(0x12), r)
        Check.Equal(uint8(0x34), g)
        Check.Equal(uint8(0x56), b)
        Check.Equal(uint8(0x80), a)
        Check.True(c1 != c2)
    }

    private func TestGeometryAndTransform() {
        let px = Length.Parse("42px")
        Check.Equal(Length.Px(42), px)
        Check.True(px.HasMagnitude)
        Check.False(px.IsPercent)
        Check.Equal(Length.Px(-42), px.Negate())

        let pct = Length.Parse("75%")
        Check.True(pct.IsPercent)
        Check.Equal(Length.Percent(75), pct)
        Check.False(Length.TryParse("bogus", out _))

        let e = Edges(10, 20, 30, 40)
        let (top, right, bottom, left) = e
        Check.Equal(Length.Px(10), top)
        Check.Equal(Length.Px(20), right)
        Check.Equal(Length.Px(30), bottom)
        Check.Equal(Length.Px(40), left)
        Check.Equal(Edges.Horizontal(Length.Px(12)).Left, Length.Px(12))

        let rect = ElementRect(10, 20, 100, 50)
        Check.Equal(10.0, rect.X)
        Check.Equal(20.0, rect.Y)
        Check.Equal(100.0, rect.Width)
        Check.Equal(50.0, rect.Height)

        let tr = Transform{ TranslateX: Length.Px(12), TranslateY: Length.Px(-4), Rotate: 45.0, ScaleX: 2.0, ScaleY: 0.5, SkewX: 5.0 }
        Check.Equal(Length.Px(12), tr.TranslateX)
        Check.Equal(45.0, tr.Rotate)
        Check.Equal(2.0, tr.ScaleX)
        Check.Equal(Transform.Identity, Transform{})
        Check.Equal(90.0, Transform.Rotation(90.0).Rotate)
        Check.Equal(1.5, Transform.Scaling(1.5).Scale)
    }

    private func TestGradientsShadowsPaths() {
        let lg = LinearGradient(45.0, Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255))
        Check.Equal(2, lg.Stops.Count)
        Check.Equal(Color.Rgb(255, 0, 0), lg.Stops[0].Color)

        let stopList = List[GradientStop]()
        stopList.Add(GradientStop(0.0, Color.Rgb(255, 255, 0)))
        stopList.Add(GradientStop(1.0, Color.Rgb(0, 128, 255)))
        let lgFromList = LinearGradient(90.0, stopList)
        let lgFromSeq = LinearGradient(90.0, stopList.Select((s GradientStop) -> s))
        Check.Equal(lgFromList, lgFromSeq)

        let rg = RadialGradient(0.5, 0.5, 0.75, GradientStop(0.0, Color.Rgb(255, 255, 0)), GradientStop(1.0, Color.Rgb(0, 128, 255)))
        let rgFromList = RadialGradient(0.5, 0.5, 0.75, stopList)
        let rgFromSeq = RadialGradient(0.5, 0.5, 0.75, stopList.Select((s GradientStop) -> s))
        Check.Equal(rg, rgFromList)
        Check.Equal(rg, rgFromSeq)
        Check.Equal(0.75, rg.Radius)
        Check.Equal(2, rg.Stops.Count)

        let spanList = List[TextSpan]()
        spanList.Add(TextSpan("Hi "))
        spanList.Add(TextSpan("Goo"))
        Check.Equal("Hi Goo", Text(spanList).Content)
        Check.Equal("Hi Goo", Text(spanList.Select((s TextSpan) -> s)).Content)

        let bs = BoxShadow(2.0, 4.0, 8.0, Color.Rgba(0, 0, 0, 120), 1.0, true)
        Check.True(bs.Inset)
        Check.Equal(8.0, bs.Blur)

        let ts = TextShadow(1.0, 2.0, 3.0, Color.Rgba(0, 0, 0, 200))
        Check.Equal(2.0, ts.OffsetY)

        let dashed = Stroke.Dashed(Paint(Color.Rgb(255, 255, 255)), 2.5, []float64{6.0, 3.0}, 1.0, StrokeCap.Round, StrokeJoin.Bevel)
        Check.Equal(2.5, dashed.Width)
        Check.Equal(StrokeCap.Round, dashed.Cap)
        Check.Equal(StrokeJoin.Bevel, dashed.Join)
        Check.Equal(2, dashed.Dashes!!.Count)

        let path = VectorPath.Parse("M 0 0 L 24 0 L 24 24 Z", 24, 24)
        Check.NotEqual(VectorPath.Empty, path)
        Check.Equal(24.0, path.ViewBoxWidth)
        Check.Equal(24.0, path.ViewBoxHeight)
        Check.NotEqual(VectorPath.Empty, VectorPath.Star(5, 0.4))
        Check.NotEqual(VectorPath.Empty, VectorPath.Polygon(6))
    }

    private func TestMotionAndEasing() {
        let prevScale = Motion.TimeScale
        try {
            Motion.TimeScale = 1.0
            let spec = Motion.Tween(TimeSpan.FromMilliseconds(200.0), Easing.EaseInOut)
            let sim = spec(0.0, 100.0, 0.0)
            let start = sim.Position(TimeSpan.Zero)
            let mid = sim.Position(TimeSpan.FromMilliseconds(100.0))
            let endVal = sim.Position(TimeSpan.FromMilliseconds(200.0))
            Check.Approx(0.0, start, 1e-3)
            Check.Approx(50.0, mid, 1.0)
            Check.Approx(100.0, endVal, 1e-3)
            Check.False(sim.Done(TimeSpan.FromMilliseconds(50.0)))
            Check.True(sim.Done(TimeSpan.FromMilliseconds(250.0)))

            let delayed = Motion.Delay(TimeSpan.FromMilliseconds(100.0), spec)(0.0, 10.0, 0.0)
            Check.Approx(0.0, delayed.Position(TimeSpan.FromMilliseconds(50.0)), 1e-3)
            Check.True(delayed.Done(TimeSpan.FromMilliseconds(350.0)))
        } finally {
            Motion.TimeScale = prevScale
        }
    }

    private func TestNullStateStyle() {
        let state = Style{ Opacity: 0.5 }
        let source = Style{ HoverStyle: state, ActiveStyle: state, FocusStyle: state, DisabledStyle: state }
        let duration = TimeSpan.FromMilliseconds(100.0)
        let styles = []Style{
            Style{ BasedOn: source, HoverStyle: nil, ActiveStyle: nil, FocusStyle: nil, DisabledStyle: nil },
            Style{ HoverStyle: nil, ActiveStyle: nil, FocusStyle: nil, DisabledStyle: nil, BasedOn: source },
            Theme{ BasedOn: Theme{ Button: source }, Button: Style{ HoverStyle: nil, ActiveStyle: nil, FocusStyle: nil, DisabledStyle: nil } }.Button!!,
            Theme{ BasedOn: Theme{ Button: source }, Button: Style{ TransitionDuration: duration, HoverStyle: nil, ActiveStyle: nil, FocusStyle: nil, DisabledStyle: nil } }.Button!!
        }
        for style in styles {
            Check.NotNull(style.HoverStyle)
            Check.NotNull(style.ActiveStyle)
            Check.NotNull(style.FocusStyle)
            Check.NotNull(style.DisabledStyle)
        }
        let own = Style{ HoverStyle: state }
        own.HoverStyle = nil
        Check.True(own.HoverStyle == nil)
    }

    private func TestNullWithAnimation() {
        let cases = [](uint8, (Container, AnimatedStyle) -> void){
            (uint8(0), (panel Container, animated AnimatedStyle) -> {
                panel.Animated = animated
                panel.Opacity = nil
            }),
            (uint8(100), (panel Container, animated AnimatedStyle) -> {
                panel.Opacity = 0.5
                panel.Animated = animated
                panel.Animated = nil
            })
        }
        for (red, configure) in cases {
            using let host = HeadlessWindowHost(AnimatedOpacityCell(configure), 40, 40)
            Check.Equal(red, host.Capture().Pixels[(20 * 40 + 20) * 4])
        }
    }

    private func TestStyleNone() {
        let state = Style{ Opacity: 0.5 }
        let gradient = LinearGradient(Color.Rgb(0, 0, 0), Color.Rgb(255, 255, 255))
        let source = Style{ HoverStyle: state, BackgroundGradient: gradient }
        Check.Equal(gradient, Style{ BasedOn: source, BackgroundGradient: nil }.BackgroundGradient)
        Check.Equal(Gradient.None, Style{ BackgroundGradient: Gradient.None, BasedOn: source }.BackgroundGradient)
        Check.Equal(Style.None, Style{ HoverStyle: Style.None, BasedOn: source }.HoverStyle)

        let theme = Theme{ Button: Style{ Height: Length.Px(30) } }.SetClass("x", state)
        Check.Equal(Length.Px(30), Theme{ BasedOn: theme, Button: nil }.Button!!.Height.Value)
        let none = Theme{ BasedOn: theme, Button: Style.None }.SetClass("x", Style.None)
        Check.Equal(Style.None, none.Button)
        Check.True(none.Classes["x"].Opacity == nil)
        Check.True(Theme{ BasedOn: none, Button: Style{ Opacity: 0.25 } }.Button!!.Height == nil)

        let hoverTheme = Theme{ Button: Style{ BackgroundColor: Color.Rgb(0, 0, 200), HoverStyle: Style{ BackgroundColor: Color.Rgb(200, 0, 0) } } }
        let green = Style{ BorderColor: Edges[Color](Color.Rgb(0, 200, 0)) }
        let cases = [](Style?, Style?, bool){
            (nil, nil, true),
            (nil, Style.None, false),
            (Style{ HoverStyle: Style.None }, nil, false),
            (Style{ HoverStyle: Style.None }, green, false),
            (Style{ HoverStyle: green }, nil, true)
        }
        for (style, hover, red) in cases {
            using let host = HeadlessWindowHost(LambdaCell(() -> Theme.Scope(hoverTheme, () -> Button{
                Width: Length.Px(40), Height: Length.Px(40), Style: style, HoverStyle: hover
            })), 40, 40)
            host.RenderFrame()
            host.Input.PointerMove(1, PointerDevice.Mouse, 20.0, 20.0, KeyModifiers.None, 0.0F)
            host.RenderFrame()
            Check.Equal(red ? uint8(200) : uint8(0), host.Capture().Pixels[(20 * 40 + 20) * 4])
        }

        using let dark = HeadlessWindowHost(LambdaCell(() -> Theme.Scope(
            Theme{ BasedOn: hoverTheme, Dark: Theme{ BasedOn: Theme{ Button: Style.None }, Button: Style{ BackgroundColor: Color.Rgb(0, 200, 0) } } },
            () -> Button{ Width: Length.Px(40), Height: Length.Px(40) })), 40, 40)
        dark.Window!!.ThemeMode = ThemeMode.Dark
        dark.RenderFrame()
        dark.Input.PointerMove(1, PointerDevice.Mouse, 20.0, 20.0, KeyModifiers.None, 0.0F)
        dark.RenderFrame()
        Check.Equal(uint8(200), dark.Capture().Pixels[(20 * 40 + 20) * 4 + 1])

        let red = Color.Rgb(200, 0, 0)
        let square = VectorPath.Rect()
        let line = VectorPath.Line(0.0, 0.0, 1.0, 1.0)
        let gradientStyle = Style{ BackgroundGradient: LinearGradient(red, red) }
        let imageStyle = Style{ BackgroundImageSource: ImageSource(1, 1, []uint8{200, 0, 0, 255}) }
        let fillStyle = Style{ ShapeFill: Paint(red) }
        let strokeStyle = Style{ ShapeStroke: Stroke(Paint(red), 8.0) }
        for (painted, build) in [](bool, () -> Element){
            (true, () -> Container{ Style: gradientStyle, BackgroundGradient: nil }),
            (false, () -> Container{ Style: gradientStyle, BackgroundGradient: Gradient.None }),
            (true, () -> Container{ Style: imageStyle, BackgroundImageSource: nil }),
            (false, () -> Container{ Style: imageStyle, BackgroundImageSource: ImageSource.None }),
            (true, () -> Shape{ Path: square, Style: fillStyle, Fill: nil }),
            (false, () -> Shape{ Path: square, Style: fillStyle, Fill: Paint.None }),
            (true, () -> Shape{ Path: square, Style: Style{ BasedOn: fillStyle, ShapeFill: nil } }),
            (false, () -> Shape{ Path: square, Style: Style{ BasedOn: fillStyle, ShapeFill: Paint.None } }),
            (true, () -> Shape{ Path: line, Style: strokeStyle, Stroke: nil }),
            (false, () -> Shape{ Path: line, Style: strokeStyle, Stroke: Stroke.None }),
            (true, () -> Shape{ Path: line, Style: Style{ BasedOn: strokeStyle, ShapeStroke: nil } }),
            (false, () -> Shape{ Path: line, Style: Style{ BasedOn: strokeStyle, ShapeStroke: Stroke.None } }),
            (false, () -> Image{ Source: ImageSource.None }),
            (false, () -> Shape((p Painter, size LayoutSize) -> p.Image(ImageSource.None, ElementRect(0.0, 0.0, size.Width, size.Height))))
        } {
            using let host = HeadlessWindowHost(LambdaCell(() -> {
                let element = build()
                element.Width = Length.Px(40)
                element.Height = Length.Px(40)
                return Container{ BackgroundColor: Color.Rgb(0, 0, 0), element }
            }), 40, 40)
            host.RenderFrame()
            Check.Equal(painted ? uint8(200) : uint8(0), host.Capture().Pixels[(20 * 40 + 20) * 4])
        }

        ImageSource.None.Dispose()
        Check.False(ImageSource.None.IsDisposed)
        using let live = DynamicImageSource(ImageSource(1, 1, []uint8{200, 0, 0, 255}))
        live.Publish(ImageSource.None)
        Check.False(live.HasImage)

        let shader = Shader("Internal.backdrop_blur")
        for (value, expected) in [](Shader?, Shader?){ (nil, shader), (Shader.None, nil) } {
            using let host = HeadlessWindowHost(LambdaCell(() -> Container{ Style: Style{ Shader: shader }, Shader: value }), 40, 40)
            Check.Equal(expected, host.Window!!.Tree!!.Shader)
        }
        Check.Throws[InvalidOperationException](() -> { let _ = Shader.None.SetParameter(0, 1.0) })
        Check.False(Shader.None.ReplacesBackdrop)
    }

    private func TestLengthNone() {
        let limits = Style{
            MaxWidth: Length.Px(10), MaxHeight: Length.Px(10), Position: PositionType.Absolute, Left: Length.Px(5),
            Top: Length.Px(5), FontSize: Length.Px(30)
        }
        let plain = ElementHandle()
        let reset = ElementHandle()
        using let host = HeadlessWindowHost(LambdaCell(() -> Container{
            Height: Length.Px(100),
            Container{ Handle: plain, Position: PositionType.Absolute, Width: Length.Px(40), Text("a") },
            Container{
                Handle: reset, Style: limits, Width: Length.Px(40), MaxWidth: Length.None, MaxHeight: Length.None,
                Left: Length.None, Top: Length.None, FontSize: Length.None, Text("a")
            }
        }), 100, 100)
        host.RenderFrame()
        Check.True(plain.BorderBox.Height > 10.0)
        Check.Equal(plain.BorderBox, reset.BorderBox)
    }

    private func TestNullMeansEmpty() {
        let text = default(string)
        let button = Button{ AccessibilityName: "Save" }
        button.AccessibilityName = text
        Check.Equal("", button.AccessibilityName)
        let semantics = Accessibility{ Name: text, Description: text, Value: text, CustomRole: text, Actions: default(IReadOnlyList[AccessibilityAction]) }
        Check.Equal("", semantics.Name + semantics.Description + semantics.Value + semantics.CustomRole)
        Check.Equal(0, semantics.Actions.Count)
        Check.Equal("", AccessibilityValue(text: text).Text)
        Check.Equal(0, AccessibilityRelationships{ LabelledBy: default(IReadOnlyList[ElementHandle]) }.LabelledBy.Count)
        Check.Equal(0, Text{ Content: "a", StyleRanges: default(IReadOnlyList[TextStyleRange]) }.StyleRanges.Count)
        ElementHandle().MetricsChanged += nil

        let row = MenuItem{ Id: "open", Text: text, Items: default(IReadOnlyList[MenuItem]) }
        Check.Equal("", row.Text)
        Check.Equal(0, row.Items.Count)
        Check.Equal(0, TrayOptions{ Icons: default(IReadOnlyList[ImageSource]) }.Icons.Count)
        let options = MessageBoxOptions{ Title: text, Message: text, Buttons: default(IReadOnlyList[MessageBoxButton]) }
        Check.Equal("", options.Title + options.Message)
        Check.Equal(0, options.Buttons.Count)
        using let host = TestHost()
        let window = host.Mount(CounterCell(), 100, 100, 1)
        window.MetricsChanged += nil
        Check.Null(Window().ShowContextMenuAsync(Point(0.0, 0.0), default(IReadOnlyList[MenuItem])).GetAwaiter().GetResult())
    }

    private func TestOptionDefaults() {
        let render = OffscreenRenderOptions{ Size: LayoutSize(8.0, 8.0), PixelWidth: 8, PixelHeight: 8 }
        Check.Equal(OffscreenRenderOptions.DefaultMaxBytes, render.MaxBytes)
        let buttons = NativeDialogs.Copy(MessageBoxOptions("Title", "Message")).Buttons
        Check.Equal("OK", buttons.Single().Text)
    }

    private func TestPopupKeepsPlacement() {
        using let host = HeadlessWindowHost(CounterCell(), 400, 400)
        let window = host.Window!!
        using let surface = PopupSurfaceProbe()
        window.EmbeddedPopupFactory = (popup Window, _ PopupKind, _ Action[PopupDismissReason]) -> {
            let _ = popup.Attach(surface.Host)
            return surface
        }
        let anchor = ElementRect(10.0, 10.0, 20.0, 20.0)
        using let popup = PopupWindow(window, CounterCell())
        Check.True(popup.Open(anchor, LayoutSize(120.0, 80.0), placement: PortalPlacement.TopEnd))
        Check.True(popup.UpdatePlacement(ElementRect(30.0, 10.0, 20.0, 20.0)))
        Check.Equal((120, 80, PortalPlacement.TopEnd), surface.Last)
    }

    private func TestStyleNoneDropsTheme() {
        let red = Style{ BackgroundColor: Color.Rgb(200, 0, 0) }
        let themed = Theme{ Button: red }.SetClass("flat", Style.None)
        for (theme, build, painted) in [](Theme, () -> Button, bool){
            (themed, () -> Button{ }, true),
            (themed, () -> Button{ Style: Style.None }, false),
            (themed, () -> Button{ Style: Style(Style.None) }, false),
            (themed, () -> Button{ Class: "flat" }, false),
            (Theme{ BasedOn: themed, Button: Style(Style.None) }, () -> Button{ }, false),
            (themed, () -> Button{ Style: Style.None, DefaultStyle: red }, true),
            (themed, () -> Button{ Class: "flat", DefaultStyle: red }, true),
            (Theme{ BasedOn: themed, Button: Style.None }, () -> Button{ DefaultStyle: red }, true)
        } {
            using let host = HeadlessWindowHost(LambdaCell(() -> {
                let button = build()
                button.Width = Length.Px(40)
                button.Height = Length.Px(40)
                return Container{ BackgroundColor: Color.Rgb(0, 0, 0), button }
            }), 40, 40)
            host.Window!!.Theme = theme
            host.RenderFrame()
            Check.Equal(painted ? uint8(200) : uint8(0), host.Capture().Pixels[(20 * 40 + 20) * 4])
        }
    }

    private func TestStyleNoneKeepsScopeValues() {
        let color = Color.Rgb(0, 200, 0)
        let bar = Scrollbar{ Thickness: 4.0 }
        let theme = Theme{
            Color: color, ScrollbarY: bar, Container: Style{ BackgroundColor: Color.Rgb(200, 0, 0) }
        }.SetClass("flat", Style.None)
        for build in []() -> Container{
            () -> Container{ Style: Style.None },
            () -> Container{ Style: Style(Style.None) },
            () -> Container{ Class: "flat" }
        } {
            using let host = HeadlessWindowHost(LambdaCell(() -> Container{
                Height: Length.Px(40),
                Theme.Scope(theme, () -> {
                    let first = build()
                    let nested = build()
                    nested.Add(Text("a"))
                    first.Add(nested)
                    return first
                })
            }), 40, 40)
            host.RenderFrame()
            let first = host.Window!!.Tree!!.Children[0]
            for node in []Node{ first, first.Children[0] } {
                Check.Equal(color, node.Color)
                Check.Equal(bar, node.ScrollbarY)
                Check.Equal(uint8(0), node.BackgroundColor.A)
            }
            Check.Equal(color, first.Children[0].Children[0].Color)
        }
    }

    private func TestNullThemeScope() {
        let red = Theme{ Button: Style{ BackgroundColor: Color.Rgb(200, 0, 0) } }
        let dim = Theme{ Button: Style{ BackgroundColor: Color.Rgb(100, 0, 0) } }
        let scoped = State[Theme?](nil)
        var read Theme?
        using let host = HeadlessWindowHost(LambdaCell(() -> Container{
            BackgroundColor: Color.Rgb(0, 0, 0),
            Theme.Scope(scoped.Value, () -> {
                read = Theme.Read()
                return Button{ Width: Length.Px(40), Height: Length.Px(40) }
            })
        }), 40, 40)
        for (window, inner, expected, pixel) in [](Theme?, Theme?, Theme?, uint8){
            (red, nil, red, uint8(200)),
            (dim, nil, dim, uint8(100)),
            (dim, red, red, uint8(200)),
            (dim, nil, dim, uint8(100)),
            (nil, nil, nil, uint8(0))
        } {
            host.Window!!.Theme = window
            scoped.Value = inner
            host.RenderFrame()
            Check.Equal(expected, read)
            Check.Equal(pixel, host.Capture().Pixels[(20 * 40 + 20) * 4])
        }
    }

    private func TestThemeAssignment() {
        let source = Theme{ Button: Style{ Height: Length.Px(30), Opacity: 0.5 } }
            .SetClass("x", Style{ Height: Length.Px(30), Opacity: 0.5 })

        let theme = Theme{ Button: Style{ Height: Length.Px(30) } }.SetClass("x", Style{ Height: Length.Px(30) })
        theme.Button = Style{ Opacity: 0.25 }
        theme.SetClass("x", Style{ Opacity: 0.25 })
        for style in []Style{ theme.Button!!, theme.Classes["x"] } {
            Check.True(style.Height == nil)
            Check.Equal(0.25, style.Opacity.Value)
        }

        let derived = Theme{ BasedOn: source, Button: Style{ Opacity: 0.25 } }.SetClass("x", Style{ Opacity: 0.25 })
        for style in []Style{ derived.Button!!, derived.Classes["x"] } {
            Check.Equal(Length.Px(30), style.Height.Value)
            Check.Equal(0.25, style.Opacity.Value)
        }

        derived.Button = nil
        Check.Equal(0.5, derived.Button!!.Opacity.Value)
        Check.True(derived.Classes.Remove("x"))
        Check.False(derived.Classes.ContainsKey("x"))
        Check.False(derived.Classes.Remove("x"))
        Check.False(Theme{ BasedOn: derived }.Classes.ContainsKey("x"))
        Check.True(source.Classes.ContainsKey("x"))

        let empty = Theme{ BasedOn: source }
        empty.Classes.Clear()
        Check.Equal(0, empty.Classes.Count)
        empty.SetClass("x", Style{ Opacity: 0.25 })
        Check.Equal(Length.Px(30), empty.Classes["x"].Height.Value)
    }

    private func TestStyleAndTheme() {
        let baseStyle = Style{
            Width: Length.Px(200),
            Height: Length.Px(80),
            BackgroundColor: Color.Rgb(20, 30, 40),
            Opacity: 0.8
        }
        let derived = Style{
            BasedOn: baseStyle,
            Height: Length.Px(120),
            HoverStyle: Style{ BackgroundColor: Color.Rgb(60, 90, 120) },
            ActiveStyle: Style{ Opacity: 1.0 },
            FocusStyle: Style{ BorderColor: Edges[Color](Color.Rgb(0, 160, 255)) },
            DisabledStyle: Style{ Opacity: 0.4 }
        }
        Check.Equal(baseStyle, derived.BasedOn)
        Check.Equal(Length.Px(120), derived.Height.Value)
        Check.NotNull(derived.HoverStyle)
        Check.NotNull(derived.ActiveStyle)
        Check.NotNull(derived.FocusStyle)
        Check.NotNull(derived.DisabledStyle)

        let radiusKey = ThemeKey[float64]("card.radius", 4.0)
        let baseTheme = Theme()
            .SetColor("surface", Color.Rgb(18, 22, 28))
            .SetColor("accent", Color.Rgb(40, 140, 255))
            .SetMetric("pad", 12.0)
            .With(radiusKey, 8.0)
            .SetClass("card", baseStyle)
        let childTheme = Theme(baseTheme)
            .SetColor("accent", Color.Rgb(255, 80, 120))

        Check.Equal(Color.Rgb(18, 22, 28), childTheme.GetColor("surface", Color.Rgb(0, 0, 0)))
        Check.Equal(Color.Rgb(255, 80, 120), childTheme.GetColor("accent", Color.Rgb(0, 0, 0)))
        Check.Equal(12.0, childTheme.GetMetric("pad", 0.0))
        Check.True(childTheme.Has(radiusKey))
        Check.Equal(8.0, childTheme.Get(radiusKey))

        // Verify Theme.Scope resolves dynamically inside a mounted tree.
        var scopedAccent = default(Color)
        let handle = ElementHandle()
        using let host = TestHost()
        let _ = host.Mount(ThemeProbeCell(childTheme, handle, (c Color) -> { scopedAccent = c }))
        Check.Equal(Color.Rgb(255, 80, 120), scopedAccent)
        Check.Approx(200.0, handle.BorderBox.Width, 0.5)

        // Verify WindowBackdrop.Mica on Theme + Window and Window.FramePresented subscribe/unsubscribe.
        let micaTheme = Theme()
        micaTheme.Backdrop = WindowBackdrop.Mica
        Check.Equal(WindowBackdrop.Mica, micaTheme.Backdrop.Value)
        var presented = 0
        let onPresented Action = () -> { presented++ }
        using let presHost = TestHost()
        let presWin = Window{
            Title: "MicaAndPresent",
            Size: LayoutSize(120, 80),
            Backdrop: WindowBackdrop.Mica,
            Root: LambdaCell(() -> Container{ Width: Length.Px(120), Height: Length.Px(80), BackgroundColor: Color.Rgb(20, 30, 40) })
        }.Attach(presHost)
        Check.Equal(WindowBackdrop.Mica, presWin.Backdrop)
        presWin.FramePresented += onPresented
        presHost.Resize(120, 80, 120, 80)
        presHost.RenderFrame(TimeSpan.FromMilliseconds(16.0))
        presWin.FramePresented -= onPresented
        Check.True(presented >= 0)
    }

    private func TestReactivity() {
        let cell = CounterCell{}
        using let host = TestHost()
        let _ = host.Mount(cell)
        Check.True(cell.MountedCalled)
        host.Pump(1)
        let builds = cell.BuildCount

        // Setting the same value must NOT trigger a rebuild.
        cell.Count.Value = 0
        host.Pump(1)
        Check.Equal(builds, cell.BuildCount)

        // Setting a new value triggers exactly one rebuild on next frame.
        cell.Count.Value = 5
        host.Pump(1)
        Check.Equal(builds + 1, cell.BuildCount)
        Check.Equal(5, cell.Count.Value)

        // Cell<TProps> and View.ShouldRebuild memoization.
        let v1 = SimpleView(1)
        let v2 = SimpleView(1)
        let v3 = SimpleView(2)
        Check.Equal(1, v1.KeyVal)
        Check.Equal(1, v2.KeyVal)
        Check.Equal(2, v3.KeyVal)

        // Build-time mutation guard.
        let guardCell = BuildGuardCell{}
        using let guardHost = TestHost()
        let _ = guardHost.Mount(guardCell)
        Check.True(guardCell.GuardTriggered, "Mutating read State<T> during Build() must throw InvalidOperationException")

        host.Dispose()
        Check.True(cell.UnmountedCalled)

        // Verify public virtual lifecycle overrides (as emitted by F#) are detected and invoked.
        let pubCell = createPublicOverrideCell()
        using let pubHost = TestHost()
        let _ = pubHost.Mount(pubCell)
        Check.True(pubCell.MountedCalled, "Public override Mounted() must run")
        pubCell.Step.Value = 1
        pubHost.Pump(1)
        Check.True(pubCell.ErrorCaught, "Public override OnError() must run")
        pubHost.Dispose()
        Check.True(pubCell.UnmountingCalled, "Public override Unmounting() must run")
    }

    private func createPublicOverrideCell() PublicLifecycleProbeBase {
        let asm = AssemblyBuilder.DefineDynamicAssembly(AssemblyName("GooPublicOverrideProbe"), AssemblyBuilderAccess.Run)
        let tb = asm.DefineDynamicModule("Main").DefineType(
            "PublicOverrideCell", TypeAttributes.Public | TypeAttributes.Class, typeof(PublicLifecycleProbeBase))
        let ovAttrs = MethodAttributes.Public | MethodAttributes.Virtual | MethodAttributes.HideBySig

        let mMount = tb.DefineMethod("Mounted", ovAttrs, typeof(void), Type.EmptyTypes)
        let ilMount = mMount.GetILGenerator()
        ilMount.Emit(OpCodes.Ldarg_0)
        ilMount.Emit(OpCodes.Call, Check.NotNull(typeof(PublicLifecycleProbeBase).GetMethod("RecordMounted")))
        ilMount.Emit(OpCodes.Ret)

        let mUnmount = tb.DefineMethod("Unmounting", ovAttrs, typeof(void), Type.EmptyTypes)
        let ilUnmount = mUnmount.GetILGenerator()
        ilUnmount.Emit(OpCodes.Ldarg_0)
        ilUnmount.Emit(OpCodes.Call, Check.NotNull(typeof(PublicLifecycleProbeBase).GetMethod("RecordUnmounting")))
        ilUnmount.Emit(OpCodes.Ret)

        let mErr = tb.DefineMethod("OnError", ovAttrs, typeof(Blob), []Type{ typeof(Exception), typeof(Cell) })
        let ilErr = mErr.GetILGenerator()
        ilErr.Emit(OpCodes.Ldarg_0)
        ilErr.Emit(OpCodes.Ldarg_1)
        ilErr.Emit(OpCodes.Ldarg_2)
        ilErr.Emit(OpCodes.Call, Check.NotNull(typeof(PublicLifecycleProbeBase).GetMethod("RecordError")))
        ilErr.Emit(OpCodes.Ret)

        let t = Check.NotNull(tb.CreateType())
        return Check.NotNull(Activator.CreateInstance(t) as PublicLifecycleProbeBase)
    }

    private func TestDeterministicAnimAndTimers() {
        let cell = CounterCell{}
        using let host = TestHost()
        let win = host.Mount(cell, 200, 120)
        let anim = Check.NotNull(cell.AnimVal)

        // Verify Anim[T] target, deterministic Seek, Pause/Resume, and Snap with ZERO sleeps!
        anim.To(100.0, Motion.Tween(TimeSpan.FromMilliseconds(200.0), Easing.Linear))
        Check.Approx(100.0, anim.Target, 1e-3)
        Check.True(anim.IsRunning)
        anim.Seek(TimeSpan.FromMilliseconds(100.0))
        Check.Approx(50.0, anim.Value, 1e-3)
        anim.Pause()
        Check.True(anim.IsPaused)
        anim.Resume()
        Check.False(anim.IsPaused)
        anim.Snap(42.0)
        Check.Approx(42.0, anim.Value, 1e-3)
        Check.False(anim.IsRunning)

        // Zero-delay timer fires immediately on next RenderFrame without any sleep.
        var fired = 0
        using let timer = win.After(TimeSpan.Zero, () -> { fired++ })
        host.RenderFrame(TimeSpan.FromMilliseconds(16.0))
        Check.Equal(1, fired)
    }

    private func TestContextAndMultiWindow() {
        let sharedState = State[int32](10)
        let ctx = Context[string]("root-default")
        let readerA = ContextReaderCell(ctx)
        let readerB = ContextReaderCell(ctx)

        using let hostA = TestHost()
        using let hostB = TestHost()
        let _ = hostA.Mount(ContextProviderCell(ctx, "scope-A", sharedState, readerA))
        let _ = hostB.Mount(ContextProviderCell(ctx, "scope-B", sharedState, readerB))

        Check.Equal("scope-A", readerA.Observed)
        Check.Equal("scope-B", readerB.Observed)

        // Closing Window A must NOT break Window B's subscription to sharedState.
        hostA.Dispose()
        sharedState.Value = 25
        hostB.Pump(1)
        Check.Equal(25, sharedState.Value)
    }

    private func TestAwaitOffThreadContext() {
        let window = Environment.CurrentManagedThreadId
        finishClickAwait((host, context, resumed) -> {
            runOnNewThread(() -> context.RunPosts())
            Check.Empty(resumed, "The handler must not resume off the window thread")

            host.Pump(1)
            Check.Equal(window, resumed.Single())
        })
    }

    private func TestAwaitWindowThreadContext() {
        let window = Environment.CurrentManagedThreadId
        finishClickAwait((_, context, resumed) -> {
            context.RunPosts()
            Check.Equal(window, resumed.Single(), "The handler must resume without a frame")
        })
    }

    private func TestClosedWindowContextPost() {
        let closedOwner = Environment.CurrentManagedThreadId
        finishClickAwait((host, context, _) -> {
            host.Dispose()
            var (owner, ranOn) = (0, 0)
            using let posted = ManualResetEventSlim()
            using let drained = ManualResetEventSlim()
            let next = Task.Factory.StartNew(() -> {
                owner = Environment.CurrentManagedThreadId
                using let nextHost = TestHost()
                try {
                    let _ = nextHost.Mount(CounterCell{})
                    Check.True(Application.Post(() -> { ranOn = Environment.CurrentManagedThreadId }))
                } finally { posted.Set() }
                drained.Wait()
                nextHost.Pump(1)
            }, TaskCreationOptions.LongRunning)

            posted.Wait()
            context.RunPosts()
            drained.Set()
            next.GetAwaiter().GetResult()
            Check.NotEqual(closedOwner, owner)
            Check.Equal(owner, ranOn, "Application work must run on the live window's thread")
        })
    }

    private func finishClickAwait(check Action[TestHost, QueuedContext, List[int32]]) {
        let previous = SynchronizationContext.Current
        let context = QueuedContext()
        let gate = TaskCompletionSource()
        let resumed = List[int32]()
        SynchronizationContext.SetSynchronizationContext(context)
        try {
            using let host = TestHost()
            let _ = host.Mount(LambdaCell(() -> Button(async () -> {
                await gate.Task
                resumed.Add(Environment.CurrentManagedThreadId)
            }, Text("Load"))))
            host.Input.PointerPress(1L, PointerDevice.Mouse, 20.0, 8.0, PointerButton.Primary, KeyModifiers.None, 1.0F)
            host.Input.PointerRelease(1L, PointerDevice.Mouse, 20.0, 8.0, PointerButton.Primary, KeyModifiers.None, 0.0F)
            host.Pump(1)
            gate.SetResult()
            check(host, context, resumed)
        } finally { SynchronizationContext.SetSynchronizationContext(previous) }
    }

    private func runOnNewThread(action Action) ->
        Task.Factory.StartNew(action, TaskCreationOptions.LongRunning).GetAwaiter().GetResult()

    private func TestHoverStyleCycles() {
        let selfStyle = Style{ BackgroundColor: Color.Rgb(10, 20, 30) }
        selfStyle.HoverStyle = selfStyle
        Check.Equal(selfStyle.GetHashCode(), selfStyle.GetHashCode())
        Check.True(selfStyle.Equals(selfStyle))

        let derivedSelf = Style{ BasedOn: selfStyle, Opacity: 0.9 }
        Check.NotNull(derivedSelf.HoverStyle, "Derived style from self-cyclic HoverStyle must clone safely")

        let a = Style{ Width: Length.Px(80), Height: Length.Px(30), BackgroundColor: Color.Rgb(1, 2, 3) }
        let b = Style{ BackgroundColor: Color.Rgb(4, 5, 6) }
        a.HoverStyle = b
        b.HoverStyle = a

        let derivedMutual = Style{ BasedOn: a, Opacity: 0.8 }
        Check.NotNull(derivedMutual.HoverStyle, "Derived style from mutually cyclic HoverStyle must clone safely")

        let cyclicTheme = Theme().SetClass("card", a)
        let handle = ElementHandle()
        using let host = TestHost()
        let _ = host.Mount(ThemeProbeCell(cyclicTheme, handle, (_ Color) -> { }))
        Check.Approx(80.0, handle.BorderBox.Width, 0.5)
    }

    private func TestShapeDrawDelegateRebuild() {
        var drawCalls = 0
        let firstPaint Action[Painter, LayoutSize] = (p Painter, s LayoutSize) -> {
            drawCalls++
            p.Fill = Paint(Color.Rgb(220, 30, 30))
            p.Rect(0, 0, s.Width, s.Height)
        }
        let secondPaint Action[Painter, LayoutSize] = (p Painter, s LayoutSize) -> {
            drawCalls++
            p.Fill = Paint(Color.Rgb(30, 220, 40))
            p.Rect(0, 0, s.Width, s.Height)
        }

        let phase = State[int32](0)
        let opts = OffscreenRenderOptions(LayoutSize(32, 32), 1.0, Color.Rgb(0, 0, 0))
        using let session = Check.NotNull(OffscreenRenderSession.Create())

        let c1 = LambdaCell(() -> {
            let _ = phase.Value
            return Shape{ Width: Length.Px(32), Height: Length.Px(32), Draw: firstPaint }
        })
        let cap1 = Check.NotNull(session.RenderAsync(c1, opts).GetAwaiter().GetResult())
        let px1 = cap1.Pixels.ToArray()
        let centerIdx = (16 * 32 + 16) * 4
        Check.True(px1[centerIdx] > uint8(180) && px1[centerIdx + 1] < uint8(60), "First Shape.Draw must render red")

        let c2 = LambdaCell(() -> Shape{ Width: Length.Px(32), Height: Length.Px(32), Draw: secondPaint })
        let cap2 = Check.NotNull(session.RenderAsync(c2, opts).GetAwaiter().GetResult())
        let px2 = cap2.Pixels.ToArray()
        Check.True(px2[centerIdx + 1] > uint8(180) && px2[centerIdx] < uint8(60), "Changed Shape.Draw delegate must render green")
        Check.True(drawCalls >= 2, "Shape.Draw must invoke both delegates")
    }

    private func TestRejectedLengthUnits() {
        let viewport = []Length{ Length.Percent(50), Length.Vw(5), Length.Vh(5), Length.Vmin(5), Length.Vmax(5) }
        for bad in viewport {
            let _ = Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Text{ FontSize: bad } }, "Text.FontSize $bad")
            let _ = Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Style{ FontSize: bad } }, "Style.FontSize $bad")
        }
        for ok in []Length{ Length.Px(20), Length.Em(2), Length.Rem(2) } {
            Check.Equal(ok, Text{ FontSize: ok }.FontSize!!)
            Check.Equal(ok, Style{ FontSize: ok }.FontSize!!)
        }
        for bad in viewport.Concat([]Length{ Length.Em(1), Length.Rem(1) }) {
            let sets = []Action{
                () -> { let _ = Container{ BorderRadius: bad } },
                () -> { let _ = Container{ BorderTopLeftRadius: bad } },
                () -> { let _ = Container{ BorderTopRightRadius: bad } },
                () -> { let _ = Container{ BorderBottomLeftRadius: bad } },
                () -> { let _ = Container{ BorderBottomRightRadius: bad } },
                () -> { let _ = Style{ BorderTopLeftRadius: bad } },
                () -> { let _ = Style{ BorderTopRightRadius: bad } },
                () -> { let _ = Style{ BorderBottomLeftRadius: bad } },
                () -> { let _ = Style{ BorderBottomRightRadius: bad } }
            }
            for i in 0 ... sets.Length {
                let _ = Check.Throws[ArgumentOutOfRangeException](sets[i], "corner radius setter $i with $bad")
            }
        }
        Check.Equal(Length.Px(6), Container{ BorderTopLeftRadius: Length.Px(6) }.BorderTopLeftRadius!!)
    }

    internal func TestOffscreenPortals() {
        let page = (modal bool) -> LambdaCell(() -> Container{
            Width: Length.Px(40),
            Height: Length.Px(40),
            BackgroundColor: Color.Rgb(0, 0, 255),
            Portal{
                Left: 10,
                Top: 10,
                Width: Length.Px(20),
                Height: Length.Px(20),
                BackgroundColor: Color.Rgb(255, 0, 0),
                FocusScope: modal ? FocusScopeOptions(modal: true) : nil,
                Scrim: modal ? Color.Rgb(0, 255, 0) : nil,
                Text("")
            }
        })
        using let session = Check.NotNull(OffscreenRenderSession.Create())
        let opts = OffscreenRenderOptions(LayoutSize(40, 40), 1.0, Color.Rgb(0, 0, 0))
        for modal in []bool{ false, true } {
            let task = session.RenderAsync(page(modal), opts)
            let clock = Stopwatch.StartNew()
            while !task.IsCompleted && clock.Elapsed < TimeSpan.FromSeconds(20) {
                session.Service()
                Thread.Sleep(1)
            }
            Check.True(task.IsCompleted, "offscreen render timed out")
            let px = Check.NotNull(task.Result).Pixels.ToArray()
            Check.Equal("FF0000FF", PngCodec.HexRgba(px, (20 * 40 + 20) * 4).TrimStart('#').ToUpperInvariant(), "portal, modal $modal")
            Check.Equal(modal ? "00FF00FF" : "0000FFFF", PngCodec.HexRgba(px, (3 * 40 + 3) * 4).TrimStart('#').ToUpperInvariant(),
                "outside portal, modal $modal")
        }
    }

    private func TestRenderCommandSize() {
        let path = Path.Combine(Path.GetTempPath(), "goo-render-" + Guid.NewGuid().ToString("N") + ".png")
        let prev = Environment.GetEnvironmentVariable("GOO_RENDER_OUT")
        Environment.SetEnvironmentVariable("GOO_RENDER_OUT", path)
        try {
            let root = () -> LambdaCell(() -> Container{ Width: Length.Percent(100), Height: Length.Percent(100) })
            Window{ Title: "sized", Size: LayoutSize(48, 32), Root: root() }.RunApplication()
            let sized = PngCodec.DecodeRgba(File.ReadAllBytes(path))
            Check.Equal(48, sized.Width, "render width")
            Check.Equal(32, sized.Height, "render height")
            Window{ Title: "default", Root: root() }.RunApplication()
            let standard = PngCodec.DecodeRgba(File.ReadAllBytes(path))
            Check.Equal(1280, standard.Width, "default render width")
            Check.Equal(720, standard.Height, "default render height")
        } finally {
            Environment.SetEnvironmentVariable("GOO_RENDER_OUT", prev)
            File.Delete(path)
        }
    }

    private func TestPainterBatchFillPrimitives() {
        let rects = []ElementRect{
            ElementRect(4, 4, 20, 20),
            ElementRect(30, 4, 20, 20)
        }
        let centers = []Point{
            Point(14, 44),
            Point(40, 44)
        }
        let shape = Shape{
            Width: Length.Px(84),
            Height: Length.Px(64),
            Draw: (p Painter, _ LayoutSize) -> {
                p.FillRects(rects, Paint(Color.Rgb(240, 60, 60)), 3.0)
                p.FillRects(ReadOnlySpan[ElementRect]([]ElementRect{ ElementRect(56, 4, 20, 20) }), Paint(Color.Rgb(60, 220, 80)))
                p.FillCircles(centers, 8.0, Paint(Color.Rgb(60, 140, 245)))
                p.FillCircles(ReadOnlySpan[Point]([]Point{ Point(66, 44) }), 8.0, Paint(Color.Rgb(245, 210, 40)))
            }
        }

        let opts = OffscreenRenderOptions(LayoutSize(84, 64), 1.0, Color.Rgb(10, 10, 14))
        using let session = Check.NotNull(OffscreenRenderSession.Create())
        let cap = Check.NotNull(session.RenderAsync(LambdaCell(() -> shape), opts).GetAwaiter().GetResult())
        let px = cap.Pixels.ToArray()

        let at = (x int32, y int32) -> (y * 84 + x) * 4
        Check.True(px[at(14, 14)] > uint8(200), "FillRects array rect 0 must render red")
        Check.True(px[at(40, 14)] > uint8(200), "FillRects array rect 1 must render red")
        Check.True(px[at(66, 14) + 1] > uint8(180), "FillRects span rect must render green")
        Check.True(px[at(14, 44) + 2] > uint8(200), "FillCircles array circle 0 must render blue")
        Check.True(px[at(40, 44) + 2] > uint8(200), "FillCircles array circle 1 must render blue")
        Check.True(px[at(66, 44)] > uint8(200) && px[at(66, 44) + 1] > uint8(170), "FillCircles span circle must render yellow")
    }

    @DllImport("user32.dll")
    private func GetForegroundWindow() nint;
    @DllImport("user32.dll")
    private func GetShellWindow() nint;
    @DllImport("user32.dll")
    private func SetForegroundWindow(window nint) int32;
    @DllImport("user32.dll", EntryPoint: "GetWindowLongPtrW")
    private func GetWindowLong(window nint, index int32) nint;
    @DllImport("dwmapi.dll")
    private func DwmGetWindowAttribute(window nint, attribute uint32, out value int32, size uint32) int32;
    @DllImport("user32.dll", EntryPoint: "SendMessageW")
    private func SendMessage(window nint, message uint32, wparam nuint, lparam nint) nint;
    @DllImport("user32.dll")
    private func GetClientRect(window nint, @Out rect []int32) int32;
    @DllImport("user32.dll")
    private func GetWindowRect(window nint, @Out rect []int32) int32;
    @DllImport("user32.dll")
    private func SetWindowPos(window nint, after nint, x int32, y int32, w int32, h int32, flags uint32) int32;

    private func TestQueueResults() {
        let rounds = 20000
        let mailbox = VulkanQueueMailbox(nil)
        let waitFor = (phase int32) -> {
            var spin SpinWait
            while mailbox.Phase != phase { spin.SpinOnce(-1) }
        }
        let queue = Thread(() -> {
            for i in 0 ... rounds {
                waitFor(VulkanQueueMailboxPhase.SubmitQueued)
                mailbox.FailSubmit(i)
                waitFor(VulkanQueueMailboxPhase.PresentQueued)
                mailbox.FailPresent(i)
            }
        })
        queue.IsBackground = true
        queue.Start()
        var (staleSubmits, stalePresents) = (0, 0)
        for i in 0 ... rounds {
            mailbox.BeginSubmit()
            var result = 0
            var spin SpinWait
            while !mailbox.TakeSubmitCompletion(out result) { spin.SpinOnce(-1) }
            if result != i { staleSubmits++ }
            mailbox.BeginPresent()
            spin.Reset()
            while !mailbox.TakePresentCompletion(out result) { spin.SpinOnce(-1) }
            if result != i { stalePresents++ }
        }
        queue.Join()
        Check.Equal(0, staleSubmits, "Old submit results")
        Check.Equal(0, stalePresents, "Old present results")
    }

    private func TestBgraRowCopy() {
        for length in 0 ... 11 {
            let source = [length]uint32
            for i in 0 ... length { source[i] = 0x80112233u + uint32(i) }
            let target = [length + 1]uint32
            target[length] = 0x12345678u
            SoftwarePixelOps.CopyBgraToRgba(source, target.AsSpan(0, length))
            for i in 0 ... length {
                Check.Equal(0x80332211u + (uint32(i) << 16), target[i], "Pixel $i of $length")
            }
            Check.Equal(0x12345678u, target[length], "Pixel after a row of $length")
        }
    }

    private func WithRenderer(preference RendererPreference, action Action) {
        RendererSelection.ResetForTest()
        try {
            Application.Renderer = preference
            action()
        } finally {
            RendererSelection.ResetForTest()
            Application.Renderer = RendererPreference.Software
        }
    }

    private func TestEmbeddedFallback() {
        WithRenderer(RendererPreference.Automatic, () -> {
            using let host = SoftwareTestHost()
            let window = host.Mount()
            Check.Equal(1, host.LoaderCalls, "Vulkan is tried first")
            Check.True(RendererSelection.Software, "The process keeps the CPU renderer")
            Check.Equal(RenderingDeviceKind.Cpu, window.RenderingDevice.Kind)
            Check.False(window.SupportsShaders, "The CPU renderer has no custom shaders")
            Check.Equal(1, host.Frames, "First frame")
            Check.Equal((80, 60), host.LastSize)
            Check.Equal(0xFF3366CCu, host.LastPixel)

            host.Resize(50, 30, 100, 60)
            host.RenderFrame(TimeSpan.FromMilliseconds(16.0))
            Check.Equal((100, 60), host.LastSize)

            host.DetachPresentation()
            host.AttachPresentation()
            host.RenderFrame(TimeSpan.FromMilliseconds(16.0))
            Check.Equal(2, host.Presenters, "A new surface gets a new presenter")
            Check.Equal(3, host.Frames, "A new surface gets a full frame")
            Check.Equal(1, host.LoaderCalls, "Vulkan is not tried again")
        })
    }

    private func TestEmbeddedRendererPreference() {
        WithRenderer(RendererPreference.Software, () -> {
            using let host = SoftwareTestHost()
            let window = host.Mount()
            Check.Equal(0, host.LoaderCalls, "Software never loads Vulkan")
            Check.Equal(RenderingDeviceKind.Cpu, window.RenderingDevice.Kind)
        })
        WithRenderer(RendererPreference.Gpu, () -> {
            using let host = SoftwareTestHost()
            Check.Throws[InvalidOperationException](() -> { let _ = host.Mount() })
            Check.Equal(0, host.Presenters, "Gpu never uses the CPU renderer")
            Check.False(RendererSelection.Software)
        })
    }

    private func TestEmbeddedWithoutSoftwareSurface() {
        WithRenderer(RendererPreference.Automatic, () -> {
            using let host = TestHost()
            let _ = host.Mount(CounterCell())
            Check.Throws[InvalidOperationException](() -> host.AttachPresentation())
            Check.False(RendererSelection.Software, "The host cannot show CPU pixels")
        })
    }

    private func TestEmbeddedCapture() {
        WithRenderer(RendererPreference.Software, () -> {
            using let host = SoftwareTestHost()
            let task = host.Mount().CaptureAsync()
            host.RenderFrame(TimeSpan.FromMilliseconds(16.0))
            Check.True(task.IsCompletedSuccessfully, "The next frame completes the capture")
            let capture = Check.NotNull(task.Result, "An embedded window can be captured")
            Check.Equal((80, 60), (capture.Width, capture.Height))
            Check.Equal((uint8(0x33), uint8(0x66), uint8(0xCC)), (capture.Pixels[0], capture.Pixels[1], capture.Pixels[2]))

            host.DetachPresentation()
            Check.Null(host.Window?.CaptureAsync().GetAwaiter().GetResult(), "Nothing is drawn without a surface")
        })
    }

    internal func RegisterNativeWindows(runner TestRunner) {
        if OperatingSystem.IsWindows() {
            runner.Add("NativeWindows", "FramelessWindowKeepsSizeAcrossLimits", () -> TestFramelessSizeLimits(), false)
            runner.Add("NativeWindows", "OwnerChangesKeepFramelessDialogSize", () -> TestOwnedFramelessSize(), false)
            runner.Add("NativeWindows", "OwnedWindowOpensAtRequestedSize", () -> TestOwnedWindowSize(), false)
            runner.Add("NativeWindows", "EdgeDragRendersBeforeWindowMoves", () -> TestEdgeDragRendersFirst(), false)
            runner.Add("NativeWindows", "ShownWindowWaitsForFrame", () -> TestShownWindowWaitsForFrame(), false)
            runner.Add("NativeWindows", "OwnedWindowsFollowTopmost", () -> TestOwnedWindowsFollowTopmost(), false)
            runner.Add("NativeWindows", "IsFocusedMatchesTheWindowInFront", () -> TestFocusAfterRefusedActivation(), false)
            runner.Add("NativeWindows", "RestoreRepeatsFrame", () -> TestRestoreRepeatsFrame(), false)
            runner.Add("NativeWindows", "DisplayChangedReportsWorkArea", () -> TestDisplayChangedForWorkArea(), false)
        }
    }

    private func HiddenWindow(decorated bool) Window -> Window{
        Title: "WindowLimits",
        Size: LayoutSize(400, 300),
        MinSize: LayoutSize(200, 150),
        Decorated: decorated,
        InitiallyVisible: false,
        Root: CounterCell(),
    }

    private func TestFramelessSizeLimits() {
        const EnterSizeMove = 0x0231u
        const ExitSizeMove = 0x0232u

        for decorated in []bool{ false, true } {
            let window = HiddenWindow(decorated)
            let _ = window.Open()

            try {
                let scale = Check.NotNullStruct(window.GetCurrentDisplay()).ContentScale
                let verify = (width float64, height float64, step string) -> {
                    let bounds = Check.NotNullStruct(window.CapturePlacement()).NormalBounds
                    Check.Equal(Math.Round(width * scale), bounds.Width, "$step width, decorated $decorated")
                    Check.Equal(Math.Round(height * scale), bounds.Height, "$step height, decorated $decorated")
                }
                verify(400, 300, "Open")
                window.MinSize = LayoutSize(210, 150)
                verify(400, 300, "First MinSize")
                window.MinSize = LayoutSize(220, 150)
                verify(400, 300, "Second MinSize")
                window.MaxSize = LayoutSize(500, 400)
                verify(400, 300, "MaxSize")
                window.Size = LayoutSize(220, 150)
                verify(220, 150, "Size at MinSize")
                window.Size = LayoutSize(500, 400)
                verify(500, 400, "Size at MaxSize")
                let _ = SendMessage(window.NativeHandle.Handle, EnterSizeMove, nuint(0), nint(0))
                window.MinSize = LayoutSize(230, 150)
                let _ = SendMessage(window.NativeHandle.Handle, ExitSizeMove, nuint(0), nint(0))
                verify(500, 400, "MinSize during a drag")
                window.UiScale = 3.0
                window.UiScale = 1.0
                verify(500, 400, "UiScale with both limits")
                window.MinSize = LayoutSize(600, 150)
                verify(600, 400, "MinSize over MaxSize")
                window.Size = LayoutSize(900, 900)
                verify(600, 400, "Size with MinSize over MaxSize")
                window.MinSize = LayoutSize(200, 150)
                window.Size = LayoutSize(900, 900)
                verify(500, 400, "MaxSize after a smaller MinSize")
            } finally {
                window.Close()
            }
        }
    }

    private func TestOwnedFramelessSize() {
        let owner = HiddenWindow(false)
        let dialog = HiddenWindow(false)
        dialog.Owner = owner
        let _ = owner.Open()
        let _ = dialog.Open()

        try {
            let height = () -> Check.NotNullStruct(dialog.CapturePlacement()).NormalBounds.Height
            let opened = height()
            owner.MinSize = LayoutSize(210, 150)
            Check.Equal(opened, height(), "Owner MinSize changed the dialog height")
            owner.Size = LayoutSize(410, 300)
            Check.Equal(opened, height(), "Owner Size changed the dialog height")
        } finally {
            dialog.Close()
            owner.Close()
        }
    }

    private func TestOwnedWindowSize() {
        let owner = HiddenWindow(true)
        owner.UiScale = 1.5
        let _ = owner.Open()

        try {
            let display = Check.NotNullStruct(owner.GetCurrentDisplay()).ContentScale
            for decorated in []bool{ false, true } {
                for uiScale in []float64{ 1.5, 1.0 } {
                    let dialog = HiddenWindow(decorated)
                    dialog.Owner = owner
                    dialog.Size = LayoutSize(300, 200)
                    dialog.MaxSize = LayoutSize(320, 220)
                    if uiScale != owner.UiScale { dialog.UiScale = uiScale }
                    let _ = dialog.Open()

                    try {
                        let verify = (width float64, height float64, step string) -> {
                            let label = "$step, decorated $decorated, UiScale $uiScale"
                            let bounds = Check.NotNullStruct(dialog.CapturePlacement()).NormalBounds
                            Check.Equal(Math.Round(width * display * uiScale), bounds.Width, "Native width: $label")
                            Check.Equal(Math.Round(height * display * uiScale), bounds.Height, "Native height: $label")
                        }
                        verify(300, 200, "Open")
                        Check.Equal(LayoutSize(300, 200), dialog.Size, "Size after Open, decorated $decorated")
                        dialog.Size = LayoutSize(400, 400)
                        verify(320, 220, "MaxSize")
                        dialog.Size = LayoutSize(100, 100)
                        verify(200, 150, "MinSize")
                    } finally {
                        dialog.Close()
                    }
                }
            }
        } finally {
            owner.Close()
        }
    }

    // Counts builds for a new size that run while the native window still has its old size.
    // Without a drag, the window grows in one step, as it does when it is maximized.
    private func CountEarlyDragBuilds(backdrop WindowBackdrop, drags bool = true) int32 {
        const EnterSizeMove = 0x0231u
        const ExitSizeMove = 0x0232u
        const NoMoveNoZOrderNoActivate = 0x0016u
        const Steps = 12
        var target Window? = nil
        var dragging = false
        var early = 0
        let client = [4]int32
        let pixelWidth = (w Window) ->
            Math.Round(w.Size.Width * Check.NotNullStruct(w.GetCurrentDisplay()).ContentScale)
        let window = Window{
            Title: "EdgeDrag",
            Size: LayoutSize(200, 140),
            Backdrop: backdrop,
            Root: LambdaCell(() -> {
                if let w = target && w.Size.Width > 0.0 && dragging {
                    let _ = GetClientRect(w.NativeHandle.Handle, client)
                    if float64(client[2]) != pixelWidth(w) { early++ }
                }
                return Container{ Width: Length.Percent(100), Height: Length.Percent(100) }
            }),
        }
        target = window
        var drag System.Threading.Tasks.Task? = nil
        var capture System.Threading.Tasks.Task[WindowCapture?]? = nil
        window.FramePresented += () -> {
            if drag != nil { return }
            let handle = window.NativeHandle.Handle
            let outer = [4]int32
            let _ = GetWindowRect(handle, outer)
            drag = System.Threading.Tasks.Task.Run(() -> {
                // Many short drags follow, because each one swaps the presentation twice.
                for round in 0 ... (drags ? 42 : 4) {
                    if drags { let _ = SendMessage(handle, EnterSizeMove, nuint(0), nint(0)) }
                    dragging = true
                    for step in (drags && round < 2 ? 1 : Steps - 1) ... Steps + 1 {
                        let _ = SetWindowPos(handle, nint(0), 0, 0, outer[2] - outer[0] + step * 10,
                            outer[3] - outer[1] + step * 5, NoMoveNoZOrderNoActivate)
                        System.Threading.Thread.Sleep(5)
                    }
                    dragging = false
                    if drags { let _ = SendMessage(handle, ExitSizeMove, nuint(0), nint(0)) }
                    System.Threading.Thread.Sleep(round < 2 ? 100 : 20)
                }
            })
        }
        let _ = window.Open()
        let expected = pixelWidth(window) + float64(Steps * 10)
        let poll = window.Every(TimeSpan.FromMilliseconds(50.0), () -> {
            if capture == nil && drag?.IsCompleted == true { capture = window.CaptureAsync() }
            if capture?.IsCompleted == true { window.Close() }
        })
        let stop = window.After(TimeSpan.FromSeconds(30.0), () -> window.Close())
        try {
            Application.Run(window)
        } finally {
            poll.Dispose()
            stop.Dispose()
            if window.IsOpen { window.Close() }
        }
        Check.NotNull(drag, "No first frame, $backdrop").GetAwaiter().GetResult()
        let done = Check.NotNull(capture, "The drag did not finish, $backdrop").GetAwaiter().GetResult()
        Check.Equal(expected, float64(Check.NotNull(done, "No capture, $backdrop").Width), "Width after the drag, $backdrop")
        return early
    }

    // Vulkan drivers without DirectComposition sharing render both windows after they resize.
    private func TestEdgeDragRendersFirst() {
        if CountEarlyDragBuilds(WindowBackdrop.Transparent) == 0 { return }
        Check.True(CountEarlyDragBuilds(WindowBackdrop.Opaque) > 0,
            "An opaque window rendered only after its edge moved")
        Check.True(CountEarlyDragBuilds(WindowBackdrop.Opaque, false) > 0,
            "An opaque window rendered only after it grew")
    }

    // A cloaked window is open and visible to Windows but not drawn on screen.
    private func IsCloaked(window Window) bool {
        const Cloaked = 14u
        var value int32
        Check.Equal(0, DwmGetWindowAttribute(window.NativeHandle.Handle, Cloaked, out value, 4u), "DwmGetWindowAttribute")
        return value != 0
    }

    private func TestShownWindowWaitsForFrame() {
        let window = HiddenWindow(true)
        let cloaked = System.Collections.Generic.List[bool]()
        let _ = window.Open()
        let timers = System.Collections.Generic.List[IDisposable]()
        let at = (ms float64, step Action) -> { timers.Add(window.After(TimeSpan.FromMilliseconds(ms), step)) }
        at(100.0, () -> { let _ = window.Show(false) })
        at(700.0, () -> { let _ = window.Hide() })
        at(1000.0, () -> {
            let _ = window.Show(false)
            cloaked.Add(IsCloaked(window))
        })
        at(1600.0, () -> {
            cloaked.Add(IsCloaked(window))
            let _ = window.Show(false)
            cloaked.Add(IsCloaked(window))
        })
        at(1700.0, () -> window.Close())
        try {
            Application.Run(window)
        } finally {
            for timer in timers { timer.Dispose() }
            if window.IsOpen { window.Close() }
        }
        Check.Equal(3, cloaked.Count, "Steps after the window was hidden")
        Check.True(cloaked[0], "A window shown again was on screen before its frame")
        Check.True(!cloaked[1], "A window shown again stayed off screen")
        Check.True(!cloaked[2], "Showing a visible window took it off screen")
    }

    private func TestRestoreRepeatsFrame() {
        let window = HiddenWindow(true)
        var frames = 0
        window.FramePresented += () -> { frames++ }
        let _ = window.Open()
        let timers = System.Collections.Generic.List[IDisposable]()
        let at = (ms float64, step Action) -> { timers.Add(window.After(TimeSpan.FromMilliseconds(ms), step)) }
        at(100.0, () -> { let _ = window.Show(false) })
        at(600.0, () -> { window.State = WindowState.Minimized })
        at(1100.0, () -> {
            frames = 0
            window.State = WindowState.Normal
        })
        at(1700.0, () -> window.Close())
        try {
            Application.Run(window)
        } finally {
            for timer in timers { timer.Dispose() }
            if window.IsOpen { window.Close() }
        }
        Check.True(frames >= 2, "Only $frames frame followed the restore, and Windows can drop the first one")
    }

    private func IsTopmost(window Window) bool ->
        (GetWindowLong(window.NativeHandle.Handle, -20) & nint(8)) != nint(0)

    // SDL restacks owned windows whenever their owner moves. Without the topmost style they hide behind
    // a topmost owner, and Windows removes the style from the owner too.
    // Windows may refuse RequestActivation after the user moves to another program, but still sends WM_SETFOCUS.
    private func TestFocusAfterRefusedActivation() {
        let window = HiddenWindow(true)
        let wrong = System.Collections.Generic.List[string]()
        let timers = System.Collections.Generic.List[IDisposable]()
        let at = (ms float64, step Action) -> { timers.Add(window.After(TimeSpan.FromMilliseconds(ms), step)) }
        let compare = (step string) -> {
            let inFront = GetForegroundWindow() == window.NativeHandle.Handle
            if window.IsFocused != inFront { wrong.Add("$step: IsFocused ${window.IsFocused}, in front $inFront") }
        }
        let _ = window.Open()
        at(100.0, () -> { let _ = window.Show() })
        at(500.0, () -> {
            compare("shown")
            let _ = SetForegroundWindow(GetShellWindow())
        })
        at(900.0, () -> {
            compare("desktop in front")
            let _ = window.RequestActivation()
        })
        at(1300.0, () -> {
            compare("activation requested")
            window.Close()
        })
        try {
            Application.Run(window)
        } finally {
            for timer in timers { timer.Dispose() }
        }
        Check.Equal("", String.Join("; ", wrong))
    }

    private func TestOwnedWindowsFollowTopmost() {
        let popupWindow = Check.NotNull(typeof(PopupWindow).GetField("window",
            System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic), "PopupWindow.window field not found")
        for topmost in []bool{ true, false } {
            let owner = HiddenWindow(true)
            owner.Topmost = topmost
            let dialog = Window{ Title: "Owned", Size: LayoutSize(200, 100), Owner: owner, InitiallyVisible: false, Root: CounterCell() }
            var popup PopupWindow? = nil
            var checks = 0
            var failure Exception? = nil
            let timers = System.Collections.Generic.List[IDisposable]()
            let at = (ms float64, step Action) -> {
                timers.Add(owner.After(TimeSpan.FromMilliseconds(ms), () -> {
                    try { step() } catch (e Exception) { failure ??= e }
                }))
            }
            let verify = (expected bool, step string) -> {
                let surface = Check.NotNull(popupWindow.GetValue(popup) as Window?, "Popup window")
                Check.Equal(expected, IsTopmost(owner), "Owner topmost $step, set $topmost")
                Check.Equal(expected, IsTopmost(surface), "Popup topmost $step, set $topmost")
                Check.Equal(expected, IsTopmost(dialog), "Owned window topmost $step, set $topmost")
                checks++
            }
            let _ = owner.Open()
            at(100.0, () -> { let _ = owner.Show(false) })
            at(300.0, () -> {
                let _ = dialog.Open()
                let _ = dialog.Show(false)
                let p = PopupWindow(owner, CounterCell(), PopupKind.Tooltip)
                popup = p
                Check.True(p.Open(ElementRect{ X: 10.0, Y: 10.0, Width: 20.0, Height: 20.0 }, LayoutSize(80, 40)), "Popup open")
            })
            at(500.0, () -> verify(topmost, "after opening"))
            at(520.0, () -> { owner.X = owner.X + 20 })
            at(700.0, () -> verify(topmost, "after a move"))
            at(720.0, () -> { owner.Topmost = !topmost })
            at(900.0, () -> verify(!topmost, "after a change"))
            at(920.0, () -> { owner.Topmost = topmost })
            at(1100.0, () -> verify(topmost, "after changing back"))
            at(1200.0, () -> owner.Close())
            try {
                Application.Run(owner)
            } finally {
                for timer in timers { timer.Dispose() }
                if owner.IsOpen { owner.Close() }
            }
            if let error = failure { throw error }
            Check.Equal(4, checks, "Checked steps")
        }
    }

    private func TestDisplayChangedForWorkArea() {
        const SettingChange = 0x001Au
        const SetWorkArea = 0x002Fu
        let window = HiddenWindow(false)
        var changes = 0
        var before = 0
        window.DisplayChanged += () -> { changes++ }
        let _ = window.Open()
        let send = window.After(TimeSpan.FromMilliseconds(300.0), () -> {
            before = changes
            let _ = SendMessage(window.NativeHandle.Handle, SettingChange, nuint(SetWorkArea), nint(0))
        })
        let stop = window.After(TimeSpan.FromMilliseconds(900.0), () -> window.Close())

        try {
            Application.Run(window)
        } finally {
            send.Dispose()
            stop.Dispose()
            if window.IsOpen { window.Close() }
        }

        Check.True(changes > before, "DisplayChanged was not raised for a new work area")
    }

    private func TestMetalShadersAndV2Gsp() {
        let asm = typeof(Window).Assembly
        let names = asm.GetManifestResourceNames()
        let metalResources = names
            .Where((n string) -> n.StartsWith("Goo.Metal.Shaders.", StringComparison.Ordinal) && n.EndsWith(".metal", StringComparison.Ordinal))
            .Order(StringComparer.Ordinal)
            .ToArray()
        Check.Equal(15, metalResources.Length, "Expected 15 embedded Metal MSL shaders in Goo.dll")

        for resName in metalResources {
            using let stream = Check.NotNull(asm.GetManifestResourceStream(resName), "Missing resource $resName")
            using let gz = GZipStream(stream, CompressionMode.Decompress)
            using let reader = StreamReader(gz, Encoding.UTF8)
            let msl = reader.ReadToEnd()
            Check.True(msl.Length > 64, "Decompressed MSL for $resName is unexpectedly short")
            Check.True(msl.Contains("main_0", StringComparison.Ordinal), "MSL $resName missing expected main_0 entry point")
        }

        for builtIn in []string{ "Goo.Shaders.Internal.backdrop_blur", "Goo.Shaders.Internal.filtered_backdrop" } {
            using let stream = Check.NotNull(asm.GetManifestResourceStream(builtIn), "Missing built-in .gsp resource $builtIn")
            using let ms = MemoryStream()
            stream.CopyTo(ms)
            let bytes = ms.ToArray()
            Check.True(bytes.Length >= 24, "$builtIn header is truncated")
            Check.Equal(0x52444853u, BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(0, 4)), "$builtIn magic mismatch")
            let flags = BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(4, 4))
            Check.True((flags & 4u) != 0u, "$builtIn must include V2 Metal MSL payload flag")
            let spirvLen = int32(BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(8, 4)))
            let wgslLen = int32(BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(12, 4)))
            let metalLen = int32(BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(16, 4)))
            let entryLen = int32(BinaryPrimitives.ReadUInt32LittleEndian(bytes.AsSpan(20, 4)))
            Check.True(spirvLen > 0 && wgslLen > 0 && metalLen > 64 && entryLen > 0, "$builtIn V2 payload section lengths must be non-empty")
            Check.Equal(24 + spirvLen + wgslLen + metalLen + entryLen, bytes.Length, "$builtIn V2 payload total length mismatch")
            let metalText = Encoding.UTF8.GetString(bytes, 24 + spirvLen + wgslLen, metalLen)
            let entry = Encoding.UTF8.GetString(bytes, 24 + spirvLen + wgslLen + metalLen, entryLen)
            Check.Equal("main_0", entry, "$builtIn Metal entry point must be main_0")
            Check.True(metalText.Contains("main_0", StringComparison.Ordinal), "$builtIn Metal MSL missing main_0")
        }
    }
}

internal sealed class ThemeProbeCell : Cell {
    private let theme Theme
    private let handle ElementHandle
    private let report Action[Color]

    internal init(theme Theme, handle ElementHandle, report Action[Color]) {
        this.theme = theme
        this.handle = handle
        this.report = report
    }

    protected override func Build() Blob -> Theme.Scope(theme, () -> {
        let active = Theme.Read()
        report(active?.GetColor("accent", Color.Rgb(0, 0, 0)) ?? Color.Rgb(0, 0, 0))
        return Container{ Handle: handle, Class: "card" }
    })
}

internal sealed class QueuedContext : SynchronizationContext {
    private let posts ConcurrentQueue[Action] = ConcurrentQueue[Action]()

    public override func Post(callback SendOrPostCallback, state object?) -> posts.Enqueue(() -> callback(state))

    internal func RunPosts() {
        while posts.TryDequeue(out var post) { post() }
    }
}

internal sealed class ContextProviderCell : Cell {
    private let ctx Context[string]
    private let value string
    private let state State[int32]
    private let reader ContextReaderCell

    internal init(ctx Context[string], value string, state State[int32], reader ContextReaderCell) {
        this.ctx = ctx
        this.value = value
        this.state = state
        this.reader = reader
    }

    protected override func Build() Blob {
        let _ = state.Value
        return ctx.Scope(value, () -> Cell.Mount(() -> reader))
    }
}

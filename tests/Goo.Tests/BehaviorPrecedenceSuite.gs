package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Linq
import System.Text.Json

internal shared class BehaviorPrecedenceSuite {
    private let red Color = Color.Rgb(200, 0, 0)
    private let blue Color = Color.Rgb(0, 0, 200)
    private let gradient Gradient = LinearGradient(90.0, red, blue)
    private let barA Scrollbar = Scrollbar{ Thickness: 3.0 }
    private let barB Scrollbar = Scrollbar{ Thickness: 9.0 }

    internal func Register(runner TestRunner) {
        runner.Add("Precedence", "PartBeatsItsShorthandInAnyOrder", () -> TestParts(), false)
        runner.Add("Precedence", "NullRemovesOnlyItsOwnValue", () -> TestNullParts(), false)
        runner.Add("Precedence", "HigherShorthandBeatsLowerPart", () -> TestLayers(), false)
        runner.Add("Precedence", "HigherBackgroundColorHidesLowerGradient", () -> TestBackground(), false)
        runner.Add("Precedence", "ImageWithoutFitUsesTheStyle", () -> TestImageFit(), false)
        runner.Add("Precedence", "StyleWithPutsTheOtherStyleOnTop", () -> TestStyleWith(), false)
        runner.Add("Precedence", "AccessibilityShortcutWinsInAnyOrder", () -> TestAccessibility(), false)
        runner.Add("Precedence", "AccessibilityShortcutFollowsRebuilds", () -> TestAccessibilityRebuild(), false)
        runner.Add("Precedence", "PlacementChangesOnlyWhatIsPassed", () -> TestPlacement(), false)
        runner.Add("Precedence", "ContextFallbackBeatsTheKeyDefault", () -> TestContextFallback(), false)
        runner.Add("Precedence", "CloseArgumentBeatsTheScopeOption", () -> TestFocusRestore(), false)
        runner.Add("Precedence", "WindowColorsBeatTheTheme", () -> TestWindowColors(), false)
        runner.Add("Precedence", "ThemeVariantKeepsRemovedClasses", () -> TestRemovedClasses(), false)
        runner.Add("Precedence", "DevToolsResetReturnsToTheStyle", () -> TestDevToolsReset(), false)
        runner.Add("Precedence", "PopupUsesTheThemeOfItsOwner", () -> TestPopupTheme(), false)
        runner.Add("Precedence", "SizeLimitsHaveNoOrder", () -> TestSizeLimits(), false)
    }

    private func mount(blob Blob, check Action[Node]) {
        using let host = HeadlessWindowHost(LambdaCell(() -> blob), 100, 100)
        check(host.Window!!.Tree!!)
    }

    private func expect(cases [](string, Element, Func[Node, object], object)) {
        let wrong = List[string]()
        for (name, element, read, expected) in cases {
            mount(element, node -> {
                let actual = read(node)
                if !actual.Equals(expected) { wrong.Add("$name: $actual, not $expected") }
            })
        }
        Check.Empty(wrong)
    }

    private func edges(l NodeLength, t NodeLength, r NodeLength, b NodeLength) object ->
        "${l.Value} ${t.Value} ${r.Value} ${b.Value}"
    private func padding(n Node) object -> edges(n.PaddingLeft, n.PaddingTop, n.PaddingRight, n.PaddingBottom)
    private func margin(n Node) object -> edges(n.MarginLeft, n.MarginTop, n.MarginRight, n.MarginBottom)
    private func inset(n Node) object -> edges(n.Left, n.Top, n.Right, n.Bottom)
    private func border(n Node) object -> edges(n.BorderLeftWidth, n.BorderTopWidth, n.BorderRightWidth, n.BorderBottomWidth)
    private func borderColor(n Node) object -> (n.BorderLeftColor, n.BorderRightColor)
    private func corners(n Node) object ->
        edges(n.BorderTopLeftRadius, n.BorderTopRightRadius, n.BorderBottomRightRadius, n.BorderBottomLeftRadius)
    private func flex(n Node) object -> "${n.FlexGrow} ${n.FlexShrink} ${n.FlexBasis.Value}"
    private func gaps(n Node) object -> "${n.RowGap.Value} ${n.ColumnGap.Value}"
    private func overflow(n Node) object -> (n.OverflowX, n.OverflowY)
    private func bars(n Node) object -> (n.ScrollbarX?.Thickness, n.ScrollbarY?.Thickness)

    private func TestParts() {
        expect([](string, Element, Func[Node, object], object){
            ("PaddingStart", Container{ PaddingStart: 5, Padding: 1 }, padding, "5 1 1 1"),
            ("PaddingStart after", Container{ Padding: 1, PaddingStart: 5 }, padding, "5 1 1 1"),
            ("PaddingEnd", Container{ PaddingEnd: 5, Padding: Edges.Horizontal(1) }, padding, "1 0 5 0"),
            ("MarginStart", Container{ MarginStart: 5, Margin: 1 }, margin, "5 1 1 1"),
            ("Top", Container{ Top: 5, Inset: 1 }, inset, "1 5 1 1"),
            ("Top after", Container{ Inset: 1, Top: 5 }, inset, "1 5 1 1"),
            ("Start", Container{ Start: 5, Inset: 1 }, inset, "5 1 1 1"),
            ("Start and Left", Container{ Start: 5, Left: 1 }, inset, "5 0 0 0"),
            ("BorderStartWidth", Container{ BorderStartWidth: 5, BorderWidth: 1 }, border, "5 1 1 1"),
            ("BorderStartColor", Container{ BorderStartColor: red, BorderColor: blue }, borderColor, (red, blue)),
            ("Corner", Container{ BorderTopLeftRadius: 5, BorderRadius: 1 }, corners, "5 1 1 1"),
            ("Corner after", Container{ BorderRadius: 1, BorderTopLeftRadius: 5 }, corners, "5 1 1 1"),
            ("FlexGrow", Container{ FlexGrow: 5, Flex: 1 }, flex, "5 1 0"),
            ("FlexShrink", Container{ FlexShrink: 0, Flex: 1 }, flex, "1 0 0"),
            ("FlexBasis", Container{ FlexBasis: 7, Flex: 1 }, flex, "1 1 7"),
            ("RowGap", Container{ RowGap: 5, Gap: 1 }, gaps, "5 1"),
            ("ColumnGap after", Container{ Gap: 1, ColumnGap: 5 }, gaps, "1 5"),
            ("OverflowX", Container{ OverflowX: Overflow.Scroll, Overflow: Overflow.Hidden }, overflow,
                (Overflow.Scroll, Overflow.Hidden)),
            ("ScrollbarY", Container{ ScrollbarY: barB, Scrollbar: barA }, bars, (float64?(3.0), float64?(9.0))),
            ("Style", Container{ Style: Style{ PaddingStart: 5, Padding: 1 } }, padding, "5 1 1 1"),
            ("Two shorthands", Container{ PaddingStart: 5, Padding: 1, MarginStart: 6, Margin: 2 }, margin, "6 2 2 2"),
        })
    }

    private func TestNullParts() {
        expect([](string, Element, Func[Node, object], object){
            ("Inset", Container{ Top: 5, Inset: nil }, inset, "0 5 0 0"),
            ("Top", Container{ Inset: 1, Top: nil }, inset, "1 1 1 1"),
            ("Flex", Container{ FlexGrow: 5, Flex: nil }, flex, "5 1 0"),
            ("FlexGrow", Container{ Flex: 2, FlexGrow: nil }, flex, "2 1 0"),
            ("Gap", Container{ RowGap: 5, Gap: nil }, gaps, "5 0"),
            ("RowGap", Container{ Gap: 1, RowGap: nil }, gaps, "1 1"),
            ("Overflow", Container{ OverflowX: Overflow.Scroll, Overflow: nil }, overflow,
                (Overflow.Scroll, Overflow.Visible)),
            ("ScrollbarX", Container{ Scrollbar: barA, ScrollbarX: nil }, bars, (float64?(3.0), float64?(3.0))),
        })
        let reused = Style{ PaddingStart: 5, Padding: 1 }
        reused.PaddingStart = nil
        expect([](string, Element, Func[Node, object], object){
            ("Part removed later", Container{ Style: reused }, padding, "1 1 1 1"),
        })
    }

    private func TestLayers() {
        let parts = Style{ PaddingStart: 5, Top: 5, BorderTopLeftRadius: 5, FlexGrow: 5, RowGap: 5 }
        let shorthands = Style{ BasedOn: parts, Padding: 1, Inset: 1, BorderRadius: 1, Flex: 1, Gap: 1 }
        let read = (n Node) -> cast[object]("${padding(n)}, ${inset(n)}, ${corners(n)}, ${flex(n)}, ${gaps(n)}")
        const Expected = "1 1 1 1, 1 1 1 1, 1 1 1 1, 1 1 0, 1 1"
        expect([](string, Element, Func[Node, object], object){
            ("BasedOn", Container{ Style: shorthands }, read, Expected),
            ("Style", Container{ Style: parts, Padding: 1, Inset: 1, BorderRadius: 1, Flex: 1, Gap: 1 }, read, Expected),
            ("DefaultStyle", Container{ DefaultStyle: parts, Padding: 1, Inset: 1, BorderRadius: 1, Flex: 1, Gap: 1 }, read, Expected),
        })
    }

    private func TestBackground() {
        let below = Style{ BackgroundGradient: gradient }
        let read = (n Node) -> cast[object]("${n.BackgroundColor} ${n.BackgroundGradient != nil}")
        let (shown, hidden) = ("$red False", "$red True")
        expect([](string, Element, Func[Node, object], object){
            ("Same element", Container{ BackgroundColor: red, BackgroundGradient: gradient }, read, hidden),
            ("Same element, other order", Container{ BackgroundGradient: gradient, BackgroundColor: red }, read, hidden),
            ("BasedOn", Container{ Style: Style{ BasedOn: below, BackgroundColor: red } }, read, shown),
            ("Style", Container{ Style: below, BackgroundColor: red }, read, shown),
            ("DefaultStyle", Container{ DefaultStyle: below, BackgroundColor: red }, read, shown),
        })
        for element in []Element{
            Button{ Style: below, HoverStyle: Style{ BackgroundColor: red } },
            Button{ DefaultStyle: below, HoverStyle: Style{ BackgroundColor: red } },
        } {
            using let host = HeadlessWindowHost(LambdaCell(() -> element), 100, 100)
            let node = host.Window!!.Tree!!
            for (x, gradientShown) in [](float64, bool){ (-1.0, true), (5.0, false), (-1.0, true) } {
                host.Input.PointerMove(1L, PointerDevice.Mouse, x, x, KeyModifiers.None, 0.0F)
                host.RenderFrame()
                Check.Equal(gradientShown, node.BackgroundGradient != nil, "Pointer at $x")
            }
        }
        using let animated = HeadlessWindowHost(AnimatedBackgroundCell(below), 100, 100)
        animated.RenderFrame()
        for node in animated.Window!!.Tree!!.Children { Check.Null(node.BackgroundGradient) }
    }

    private func TestStyleWith() {
        let below = Style{ PaddingStart: 5, Margin: 2, Opacity: 0.5, HoverStyle: Style{ BackgroundColor: red, Opacity: 0.25 } }
        let over = Style{ Padding: 1, Opacity: nil, HoverStyle: Style{ BackgroundColor: blue } }
        mount(Container{ Style: below }, _ -> { })
        let later = below.With(over)
        later.PaddingStart = 7
        let read = (n Node) -> cast[object]("${padding(n)}, ${margin(n)}, ${n.Opacity}")
        expect([](string, Element, Func[Node, object], object){
            ("With", Container{ Style: below.With(over) }, read, "1 1 1 1, 2 2 2 2, 0.5"),
            ("With null", Container{ Style: below.With(nil) }, read, "5 0 0 0, 2 2 2 2, 0.5"),
            ("With None", Container{ Style: below.With(Style.None) }, read, "0 0 0 0, 0 0 0 0, 1"),
            ("Set later", Container{ Style: later }, read, "7 1 1 1, 2 2 2 2, 0.5"),
            ("Not changed", Container{ Style: below }, read, "5 0 0 0, 2 2 2 2, 0.5"),
        })
        let hover = Check.NotNull(below.With(over).HoverStyle)
        Check.Equal((Color?(blue), float64?(0.25)), (hover.BackgroundColor, hover.Opacity))
    }

    private func TestImageFit() {
        let source = ImageSource.None
        let cover = Style{ ImageFit: ContentFit.Cover }
        let read = (n Node) -> cast[object](n.ImageFit)
        expect([](string, Element, Func[Node, object], object){
            ("No fit", Image(source){ Style = cover }, read, ContentFit.Cover),
            ("Fit", Image(source, ContentFit.Contain){ Style = cover }, read, ContentFit.Contain),
            ("Default", Image(source), read, ContentFit.Contain),
        })
    }

    private func TestAccessibility() {
        let full = () -> Accessibility{ Name: "full", Description: "text", Role: AccessibilityRole.Group }
        for element in []Element{
            Container{ AccessibilityName: "a", AccessibilityRole: AccessibilityRole.List, Accessibility: full() },
            Container{ Accessibility: full(), AccessibilityName: "a", AccessibilityRole: AccessibilityRole.List },
            Container{ AccessibilityName: "a", Accessibility: full(), AccessibilityRole: AccessibilityRole.List },
        } {
            mount(element, node -> {
                let value = node.AccessibilityDeclaration!!
                Check.Equal(("a", AccessibilityRole.List, "text"), (value.Name, value.Role, value.Description))
            })
        }
        mount(Container{ AccessibilityName: "a", Accessibility: nil },
            node -> Check.Equal("a", node.AccessibilityDeclaration?.Name))
        let shared = full()
        let _ = Container{ Accessibility: shared, AccessibilityName: "a" }
        Check.Equal("full", shared.Name)
    }

    private func TestAccessibilityRebuild() {
        let builds = []Func[Element]{
            () -> Container{ AccessibilityName: "a" },
            () -> Container{ AccessibilityName: "b" },
            () -> Container{ AccessibilityName: "b", AccessibilityRole: AccessibilityRole.List },
            () -> Container{ AccessibilityName: "b", Accessibility: Accessibility{ Name: "full", Description: "text" } },
            () -> Container{ AccessibilityName: "b", Accessibility: Accessibility{ Name: "full", Hidden: true } },
            () -> Container{ Accessibility: Accessibility{ Name: "full" } },
            () -> Container{ },
        }
        let step = State[int32](0)
        using let host = HeadlessWindowHost(LambdaCell(() -> builds[step.Value]()), 100, 100)
        let seen = List[string]()
        for i in 0 ... builds.Length {
            step.Set(i)
            host.RenderFrame()
            let value = host.Window!!.Tree!!.AccessibilityDeclaration
            seen.Add("${value?.Name} ${value?.Role} ${value?.Description} ${value?.Hidden}")
        }
        Check.Equal("a Auto  False|b Auto  False|b List  False|b Auto text False|b Auto  True|full Auto  False|   ", String.Join("|", seen))
    }

    private func TestPlacement() {
        let cell = Grid.Span(Grid.Place(Container{ }, column: 1, rowSpan: 3), columns: 2)
        Check.Equal(GridPlacement{ Column: 1, ColumnSpan: 2, RowSpan: 3 }, Grid.Placement.Get(cell))
        let layer = Overlay.Place(Overlay.Place(Container{ }, horizontal: LayoutAlign.End, ignoreSize: true), vertical: LayoutAlign.Start)
        Check.Equal(OverlayPlacement(LayoutAlign.End, LayoutAlign.Start, true), Overlay.Placement.Get(layer))
        Check.False(Overlay.Placement.Get(Overlay.Place(layer, ignoreSize: false)).IgnoreSize)
    }

    private func TestContextFallback() {
        let key = Context[string]("default")
        var (read, inWindow, scoped) = ("", "", "")
        using let host = HeadlessWindowHost(LambdaCell(() -> {
            read = key.ReadOrDefault("fallback")
            return key.Scope("value", () -> {
                scoped = key.ReadOrDefault("fallback")
                return Container{ }
            })
        }), 40, 40)
        inWindow = key.ReadOrDefault(host.Window!!, "fallback")
        Check.Equal(("fallback", "fallback", "value"), (read, inWindow, scoped))
    }

    private func TestFocusRestore() {
        for (option, argument, restored) in [](bool, bool?, bool){
            (false, true, true), (true, false, false), (false, nil, false), (true, nil, true)
        } {
            let (first, panel) = (ElementHandle(), ElementHandle())
            using let host = HeadlessWindowHost(LambdaCell(() -> Column{ Children: []Blob{
                Button{ Handle: first },
                Container{ Handle: panel, Focusable: true, Children: []Blob{ Button{ } } },
            } }), 100, 100)
            Check.True(first.Focus())
            host.RenderFrame()
            let opened = panel.FocusScope(FocusScopeOptions(modal: true, restoreFocus: option))
            host.RenderFrame()
            Check.False(first.IsFocused, "The scope takes the focus")
            if let value = argument { opened.Close(value) } else { opened.Close() }
            host.RenderFrame()
            Check.Equal(restored, first.IsFocused, "Option $option, argument $argument")
        }
    }

    private func TestWindowColors() {
        let light = Theme{
            BackgroundColor: red, Color: red, Backdrop: WindowBackdrop.Transparent,
            BackdropFallbackColor: red, ContentUnderTitlebar: true,
            Dark: Theme{ BackgroundColor: blue, Color: blue }
        }
        let own = Color.Rgb(1, 2, 3)
        for setBefore in []bool{ true, false } {
            using let host = HeadlessWindowHost(CounterCell(), 40, 40)
            let window = host.Window!!
            let setColors = () -> {
                window.Background = own
                window.Backdrop = WindowBackdrop.Opaque
                window.BackdropFallbackColor = own
                window.ContentUnderTitlebar = false
            }
            if setBefore { setColors() }
            window.Theme = light
            if !setBefore { setColors() }
            for (system, foreground) in [](SystemTheme, Color){ (SystemTheme.Light, red), (SystemTheme.Dark, blue) } {
                host.UpdatePreferences(PlatformPreferences{ Theme: system })
                host.RenderFrame()
                Check.Equal((own, foreground), (window.Background, window.Foreground), "$system, set before the theme $setBefore")
                Check.Equal((WindowBackdrop.Opaque, own, false),
                    (window.Backdrop, window.BackdropFallbackColor, window.ContentUnderTitlebar), "$system, set before the theme $setBefore")
            }
        }
        using let plain = HeadlessWindowHost(CounterCell(), 40, 40)
        plain.Window!!.Theme = light
        Check.Equal((red, WindowBackdrop.Transparent), (plain.Window!!.Background, plain.Window!!.Backdrop))
        plain.Window!!.SetColors(own, own)
        plain.UpdatePreferences(PlatformPreferences{ Theme: SystemTheme.Dark })
        Check.Equal((own, own), (plain.Window!!.Background, plain.Window!!.Foreground))
    }

    private func TestRemovedClasses() {
        let first = Theme{ }
        first.Classes["badge"] = Style{ Color: red }
        let second = Theme{ BasedOn: first }
        Check.True(second.Classes.Remove("badge"))
        for dark in []Theme{ second, Theme{ BasedOn: second } } {
            using let host = HeadlessWindowHost(CounterCell(), 40, 40)
            host.Window!!.Theme = Theme{ BasedOn: first, Dark: dark }
            host.UpdatePreferences(PlatformPreferences{ Theme: SystemTheme.Dark })
            Check.False(host.Window!!.EffectiveTheme!!.Classes.ContainsKey("badge"))
        }
    }

    private func TestDevToolsReset() {
        var (color, width) = (red, 10.0)
        let root = NavTestCell(() -> Column{ Color: color, Children: []Blob{
            Container{ Key: "child", Width: Length.Px(width) },
        } })
        using let host = HeadlessWindowHost(root, 100, 100)
        using let session = host.Window!!.AttachDiagnostics()
        host.RenderFrame()
        let child = host.Window!!.Tree!!.Children[0]
        let send = (command Func[JsonElement, string], property string, value string) -> {
            let id = session.CaptureSnapshot(true).Added.Single(n -> n.Key == "child").Id
            let _ = command(JsonSerializer.SerializeToElement(Dictionary[string, object]{
                "nodeId": id, "property": property, "value": value }))
            host.RenderFrame()
        }
        send(session.OverridePayload, "Color", "#0000FF")
        send(session.OverridePayload, "Width", "50")
        color = blue
        width = 20.0
        root.Refresh()
        host.RenderFrame()
        send(session.ResetPayload, "Color", "")
        send(session.ResetPayload, "Width", "")
        Check.Equal((blue, 20.0F), (child.Color, child.Width.Value))
    }

    private func TestPopupTheme() {
        let theme = (color Color) -> Theme{
            Color: color, BackgroundColor: color, FontSize: 30, Button: Style{ BackgroundColor: color }, Dark: Theme{ Color: blue }
        }
        let green = Color.Rgb(0, 200, 0)
        using let host = HeadlessWindowHost(CounterCell(), 100, 100)
        using let surface = PopupHostProbe()
        let owner = host.Window!!
        owner.Theme = theme(red)
        var read Theme?
        var inner Window?
        owner.EmbeddedPopupFactory = (popup Window, _ PopupKind, _ Action[PopupDismissReason]) -> {
            inner = popup
            let _ = popup.Attach(surface.Host)
            return surface
        }
        using let popup = PopupWindow(owner, LambdaCell(() -> {
            read = Theme.Read()
            return Container{ Children: []Blob{ Button{ } } }
        }))
        Check.True(popup.Open(ElementRect(0.0, 0.0, 10.0, 10.0), LayoutSize(50.0, 50.0)))
        let verify = (expected Theme?, text Color, button Color, step string) -> {
            surface.Host.Pump(2)
            let root = inner!!.Tree!!
            Check.Equal(expected, read, step)
            Check.Equal((text, uint8(0)), (root.Color, root.BackgroundColor.A), step)
            Check.Equal(step == "Own theme", root.FontSize.Value != 30.0F, step)
            Check.Equal(button, root.Children[0].BackgroundColor, step)
        }
        verify(owner.EffectiveTheme, red, red, "Opened")
        owner.Theme = theme(green)
        verify(owner.EffectiveTheme, green, green, "Owner theme changed")
        owner.ThemeMode = ThemeMode.Dark
        verify(owner.EffectiveTheme, blue, green, "Owner mode changed")
        inner!!.ThemeMode = ThemeMode.Light
        verify(owner.Theme, green, green, "Own mode")
        let own = Theme{ Button: Style{ BackgroundColor: red } }
        inner!!.Theme = own
        verify(own, Color.Black, red, "Own theme")
        inner!!.Theme = nil
        verify(owner.Theme, green, green, "Own theme removed")

        let owned = Window{ Owner: owner, Root: CounterCell() }
        owned.UpdateTree(0.0)
        Check.Equal((owner.EffectiveTheme, ThemeMode.Dark), (owned.EffectiveTheme, owned.ThemeMode))
        Check.Equal(green, owned.Background)
    }

    private func TestSizeLimits() {
        let (small, large) = (LayoutSize(300, 200), LayoutSize(900, 600))
        let window = Window{ Root: CounterCell(), MaxSize: small }
        window.MinSize = large
        window.MaxSize = LayoutSize(400, 300)
        Check.Equal((large, LayoutSize(400, 300)), (window.MinSize, window.MaxSize))
        for bad in []LayoutSize{ LayoutSize(-1, 0), LayoutSize(0, Double.NaN) } {
            let _ = Check.Throws[ArgumentOutOfRangeException](() -> { window.MinSize = bad })
            let _ = Check.Throws[ArgumentOutOfRangeException](() -> { window.MaxSize = bad })
        }
    }
}

internal sealed class AnimatedBackgroundCell(below Style) : Cell {
    private var color Anim[Color]?

    protected override func Mounted() { color = Animate(Color.White) }

    protected override func Build() Blob {
        let animated = AnimatedStyle{ BackgroundColor: color }
        return Container{ Children: []Blob{
            Container{ Style: below, Animated: animated },
            Container{ DefaultStyle: below, Animated: animated },
        } }
    }
}

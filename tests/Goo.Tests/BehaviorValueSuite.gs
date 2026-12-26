package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Linq

/// Animates one length of a box.
internal sealed class AnimatedLengthCell : Cell {
    private let length Anim[Length]
    private let bind Action[AnimatedStyle, Anim[Length]]

    init(value Length, bind Action[AnimatedStyle, Anim[Length]]) {
        length = Animate(value)
        this.bind = bind
    }

    protected override func Build() Blob {
        let animated = AnimatedStyle()
        bind(animated, length)
        let box = BehaviorValueSuite.Box()
        box.Animated = animated
        return box
    }
}

/// Checks that a value works on each member that takes its type.
internal shared class BehaviorValueSuite {
    private let red Color = Color.Rgb(200, 0, 0)
    private let blue Color = Color.Rgb(0, 0, 200)

    internal func Register(runner TestRunner) {
        runner.Add("Values", "FractionsClamp", () -> TestFractions(), false)
        runner.Add("Values", "SizesOutsideTheirRangeThrow", () -> TestRanges(), false)
        runner.Add("Values", "NegativeDelayStartsPartOfTheWay", () -> TestDelay(), false)
        runner.Add("Values", "LengthsTakeEveryUnit", () -> TestUnits(), false)
        runner.Add("Values", "RelativeLengthsFollowEachRebuild", () -> TestRelativeRebuild(), false)
        runner.Add("Values", "AnimatedLengthsTakeEveryUnit", () -> TestAnimatedUnits(), false)
        runner.Add("Values", "InlineTextTakesEmAndRem", () -> TestInlineUnits(), false)
        runner.Add("Values", "AutoMarginTakesTheFreeSpace", () -> TestAutoMargin(), false)
        runner.Add("Values", "DefaultsAreTheSameEverywhere", () -> TestDefaults(), false)
        runner.Add("Values", "ListRowsMayHaveNoSize", () -> TestEmptyRows(), false)
        runner.Add("Values", "UnscaledPicturesAreCentered", () -> TestUnscaled(), false)
        runner.Add("Values", "EntryShowsLineBreaksAsSpaces", () -> TestLineBreaks(), false)
        runner.Add("Values", "SelectionsFitTheText", () -> TestSelections(), false)
        runner.Add("Values", "StyleRangesEndWithTheText", () -> TestLongRanges(), false)
        runner.Add("Values", "StyleRangesTransformText", () -> TestRangeTransforms(), false)
    }

    private func TestFractions() {
        Check.Equal(1.0, GradientStop(1.2, red).Offset)
        Check.Equal(0.0, GradientStop{ Offset: -0.2, Color: red }.Offset)
        Check.Equal(Color.Oklch(0.5, 0, 90), Color.Oklch(0.5, -0.1, 90))
        for (given, kept) in [](float64, float64){ (1.2, 1.0), (-0.2, 0.0) } {
            let style = Style{ StrokeStart: given, StrokeEnd: given }
            Check.Equal((kept, kept), (style.StrokeStart!!, style.StrokeEnd!!), "Style, $given")
            let shape = Shape{ StrokeStart: given, StrokeEnd: given }
            Check.Equal((kept, kept), (shape.StrokeStart!!, shape.StrokeEnd!!), "Shape, $given")
            var painted = -1.0
            let _ = BehaviorHeadlessSuite.Render(LambdaCell(() -> Shape{ Width: 10, Height: 10, Draw: (painter, size) -> {
                painter.Opacity = given
                painted = painter.Opacity
            } }))
            Check.Equal(kept, painted, "Painter, $given")
        }
        let _ = Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Shape{ StrokeEnd: Double.NaN } })
    }

    private func TestRanges() {
        let second = TimeSpan.FromSeconds(1)
        let cases = [](string, Action){
            ("TransitionDuration", () -> { let _ = Style{ TransitionDuration: -second } }),
            ("TransitionDuration of an element", () -> { let _ = Container{ TransitionDuration: -second } }),
            ("BoxShadow", () -> { let _ = BoxShadow(0, 0, -1, red) }),
            ("TextShadow", () -> { let _ = TextShadow(0, 0, -1, red) }),
            ("BackdropBlur below 0", () -> { let _ = Style{ BackdropBlur: -1 } }),
            ("BackdropBlur above 64", () -> { let _ = Container{ BackdropBlur: 65 } }),
        }
        for (name, set) in cases { let _ = Check.Throws[ArgumentOutOfRangeException](set, name) }
    }

    private func TestDelay() {
        let wide = State[bool](false)
        let handle = ElementHandle()
        using let host = TestHost()
        host.Mount(LambdaCell(() -> Container{
            Handle: handle, Width: wide.Value ? 100 : 0, Height: 10,
            TransitionDuration: TimeSpan.FromSeconds(1), TransitionDelay: TimeSpan.FromMilliseconds(-500)
        }))
        wide.Value = true
        host.Pump(1, 0.0)
        Check.Approx(50, handle.BorderBox.Width, 0.01)
    }

    /// A box where each border, outline and radius shows.
    internal func Box() Container -> Container{
        Width: 60, Height: 40, Margin: 20, FontSize: 20, BackgroundColor: blue,
        BorderWidth: 1, BorderColor: red, OutlineWidth: 1, OutlineColor: red,
        TextStrokeColor: red, Children: []Blob{ Text("ab") }
    }

    private func pixels(cell Cell) []uint8 -> BehaviorHeadlessSuite.Render(cell).Pixels.ToArray()

    private func TestUnits() {
        let members = [](string, Action[Container, Length]){
            ("BorderRadius", (box, v) -> { box.BorderRadius = v }),
            ("BorderTopLeftRadius", (box, v) -> { box.BorderTopLeftRadius = v }),
            ("BorderTopRightRadius", (box, v) -> { box.BorderTopRightRadius = v }),
            ("BorderBottomLeftRadius", (box, v) -> { box.BorderBottomLeftRadius = v }),
            ("BorderBottomRightRadius", (box, v) -> { box.BorderBottomRightRadius = v }),
            ("BorderWidth", (box, v) -> { box.BorderWidth = v }),
            ("BorderStartWidth", (box, v) -> { box.BorderStartWidth = v }),
            ("BorderEndWidth", (box, v) -> { box.BorderEndWidth = v }),
            ("OutlineWidth", (box, v) -> { box.OutlineWidth = v }),
            ("OutlineOffset", (box, v) -> { box.OutlineOffset = v }),
            ("TextStrokeWidth", (box, v) -> { box.TextStrokeWidth = v }),
            ("LetterSpacing", (box, v) -> { box.LetterSpacing = v }),
            ("Style.BorderRadius", (box, v) -> { box.Style = Style{ BorderRadius: v } }),
            ("Style.OutlineOffset", (box, v) -> { box.Style = Style{ OutlineOffset: v } }),
        }
        // The window is 100 by 100, the box has a font size of 20 and the root one of 16.
        let units = []Length{ Length.Em(0.2), Length.Rem(0.25), Length.Vw(4), Length.Vh(4), Length.Vmin(4), Length.Vmax(4) }
        let show = (set Action[Container, Length], value Length) -> pixels(LambdaCell(() -> {
            let box = Box()
            set(box, value)
            return Container{ Children: []Blob{ box } }
        }))
        let plain = pixels(LambdaCell(() -> Container{ Children: []Blob{ Box() } }))
        for (name, set) in members {
            let expected = show(set, 4)
            Check.False(plain.SequenceEqual(expected), "$name shows")
            for unit in units { Check.True(expected.SequenceEqual(show(set, unit)), "$name: $unit") }
            if name.Contains("Radius") {
                Check.True(expected.SequenceEqual(show(set, Length.Percent(10))), "$name: percent")
            } else {
                let _ = Check.Throws[ArgumentOutOfRangeException](() -> set(Box(), Length.Percent(10)), "$name: percent")
            }
            if !(name.Contains("Offset") || name.Contains("Spacing")) {
                let _ = Check.Throws[ArgumentOutOfRangeException](() -> set(Box(), Length.Em(-1)), "$name: negative")
            }
        }
    }

    private func TestRelativeRebuild() {
        let step = State[int32](0)
        let (corner, wide, inner) = (ElementHandle(), ElementHandle(), ElementHandle())
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Container{ Children: []Blob{
            Container{ Handle: corner, Width: 60 + step.Value, Height: 60, BorderRadius: 4, BorderTopLeftRadius: Length.Em(1) },
            Container{
                Handle: wide, Width: Length.Em(step.Value == 0 ? 1 : 3), Height: 10, BorderRadius: Length.Em(step.Value == 0 ? 1 : 3),
                TransitionDuration: TimeSpan.FromSeconds(1)
            },
            Container{ FontSize: step.Value == 0 ? 10 : 20, LetterSpacing: Length.Em(0.5), Children: []Blob{ Text("ab"){ .Handle: inner, .FontSize: 10 } } },
        } }), 100, 100)
        let radius = (over ElementHandle) -> over.AttachedNode()!!.BorderTopLeftRadius.Px
        Check.Equal(16.0F, radius(corner), "A corner")
        Check.Equal(5.0F, inner.AttachedNode()!!.LetterSpacing.Px, "The child inherits pixels")
        step.Value = 1
        host.Pump(1, 0.0)
        Check.Equal(16.0F, radius(corner), "A corner after a rebuild")
        Check.Equal(10.0F, inner.AttachedNode()!!.LetterSpacing.Px, "The child follows its parent")
        let _ = window.UpdateTree(0.5)
        Check.Approx(32, wide.BorderBox.Width, 0.01, "Width moves")
        Check.Approx(32, float64(radius(wide)), 0.01, "BorderRadius moves")
    }

    private func TestAnimatedUnits() {
        let members = [](string, Action[AnimatedStyle, Anim[Length]]){
            ("BorderRadius", (style, v) -> { style.BorderRadius = v }),
            ("OutlineWidth", (style, v) -> { style.OutlineWidth = v }),
            ("OutlineOffset", (style, v) -> { style.OutlineOffset = v }),
            ("TextStrokeWidth", (style, v) -> { style.TextStrokeWidth = v }),
        }
        for (name, bind) in members {
            let expected = pixels(AnimatedLengthCell(4, bind))
            for unit in []Length{ Length.Em(0.2), Length.Vw(4) } {
                Check.True(expected.SequenceEqual(pixels(AnimatedLengthCell(unit, bind))), "$name: $unit")
            }
        }
        Check.True(pixels(AnimatedLengthCell(4, members[0].Item2)).SequenceEqual(
            pixels(AnimatedLengthCell(Length.Percent(10), members[0].Item2))), "BorderRadius: percent")
    }

    private func TestInlineUnits() {
        let show = (spacing Length, stroke Length) -> pixels(LambdaCell(() -> Container{ Children: []Blob{ Text("abcd"){
            .FontSize: 10, .TextStrokeColor: red,
            .StyleRanges: []TextStyleRange{ TextStyleRange(1, 2, Style{ LetterSpacing: spacing, TextStrokeWidth: stroke, FontSize: 20 }) }
        } } }))
        let expected = show(4, 2)
        Check.True(expected.SequenceEqual(show(Length.Em(0.2), Length.Em(0.1))), "em")
        Check.True(expected.SequenceEqual(show(Length.Rem(0.25), Length.Rem(0.125))), "rem")
        Check.Equal(Text.Measure("abcd", Style{ LetterSpacing: 4, FontSize: 20 }),
            Text.Measure("abcd", Style{ LetterSpacing: Length.Em(0.2), FontSize: 20 }))
        let _ = Check.Throws[ArgumentException](() -> { let _ = Text.Measure("abcd", Style{ LetterSpacing: Length.Vw(1) }) }, "No window")
        let _ = Check.Throws[ArgumentException](() -> { let _ = show(Length.Vw(4), 2) }, "A range")
    }

    private func TestAutoMargin() {
        let fr = []GridTrack{ GridTrack.Fr() }
        let layouts = [](string, LayoutAlgorithm?){
            ("flex", nil), ("Grid", Grid(fr, fr)), ("Dock", Dock()), ("Overlay", Overlay()), ("custom", FillLayout()),
            ("custom at an exact width", StackLayout()),
        }
        let margins = [](string, Edges, float64, float64){
            ("all sides", Length.Auto, 40, 40),
            ("left", Edges{ Left: Length.Auto }, 80, 0),
            ("right", Edges{ Right: Length.Auto }, 0, 0),
            ("left and right", Edges{ Left: Length.Auto, Right: Length.Auto }, 40, 0),
            ("top", Edges{ Top: Length.Auto }, 0, 80),
            ("left with a right margin", Edges{ Left: Length.Auto, Right: 10 }, 70, 0),
        }
        for (name, layout) in layouts {
            for (side, margin, x, y) in margins {
                for direction in []Direction{ Direction.LeftToRight, Direction.RightToLeft } {
                    if direction == Direction.RightToLeft && !side.Contains("left") && side != "right" { continue }
                    let box = BehaviorElementSuite.box(handle -> Row{
                        Width: 100, Height: 100, Layout: layout, Direction: direction,
                        Children: []Blob{ Container{ Handle: handle, Width: 20, Height: 20, Margin: margin } }
                    })
                    let top = layout is StackLayout ? 0.0 : y
                    Check.Equal((x, top), (box.X, box.Y), "$name, $side, $direction")
                }
            }
            let shrunk = BehaviorElementSuite.box(handle -> Row{
                Width: 100, Height: 100, Layout: layout,
                Children: []Blob{ Container{ Handle: handle, Margin: Length.Auto, Children: []Blob{ Container{ Width: 30, Height: 30 } } } }
            })
            Check.Equal(35.0, shrunk.X, "$name, no width of its own")
            Check.Equal(30.0, shrunk.Width, "$name, no width of its own")
        }
        let absolute = BehaviorElementSuite.box(handle -> Container{ Width: 100, Height: 100, Children: []Blob{ Container{
            Handle: handle, Position: PositionType.Absolute, Inset: 0, Width: 20, Height: 20, Margin: Length.Auto
        } } })
        Check.Equal((40.0, 40.0), (absolute.X, absolute.Y), "absolute")
        let start = BehaviorElementSuite.box(handle -> Row{ Width: 100, Height: 100, Children: []Blob{
            Container{ Handle: handle, Width: 20, Height: 20, MarginStart: Length.Auto }
        } })
        Check.Equal(80.0, start.X, "MarginStart")
        for bad in []Action{ () -> { let _ = Container{ Padding: Length.Auto } }, () -> { let _ = Container{ MinWidth: Length.Auto } } } {
            let _ = Check.Throws[ArgumentOutOfRangeException](bad)
        }
    }

    private func TestDefaults() {
        Check.Equal(Scrollbar{ Visibility: ScrollbarVisibility.Always }, Scrollbar.Always)
        Check.Equal(LayoutTransition{ Duration: TimeSpan.FromSeconds(1) }, LayoutTransition(TimeSpan.FromSeconds(1)))
    }

    private func TestEmptyRows() {
        for gap in []float64{ 0, 10 } {
            let built = HashSet[int32]()
            let list = ElementHandle()
            using let host = HeadlessWindowHost(LambdaCell(() -> Virtual.List(100000, 0.0, i -> {
                let _ = built.Add(i)
                return Container()
            }){ .Handle: list, .Height: 100, .Gap: gap }), 100, 100)
            host.RenderFrame()
            Check.True(built.Count > 0 && built.Count < 100, "A gap of $gap builds ${built.Count} rows")
            Check.True(list.ScrollToEnd() && built.Count < 100)
            host.RenderFrame()
        }
    }

    private func TestUnscaled() {
        let picture = ImageSource(2, 2, []uint8{ 200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255, 200, 0, 0, 255 })
        let cases = [](string, Element){
            ("Image", Image(picture){ .Fit: ContentFit.None }),
            ("Background", Container{ BackgroundImageSource: picture, BackgroundImageFit: ContentFit.None }),
            ("Painter", Shape{ Draw: (painter, size) -> {
                painter.Image(picture, ElementRect(0, 0, size.Width, size.Height), nil, ContentFit.None)
            } }),
        }
        for (name, element) in cases {
            element.Width = 100
            element.Height = 100
            let capture = BehaviorHeadlessSuite.Render(LambdaCell(() -> element))
            Check.Equal(red, BehaviorHeadlessSuite.Pixel(capture, 50, 50), "$name: center")
            Check.Equal(Color.White, BehaviorHeadlessSuite.Pixel(capture, 0, 0), "$name: corner")
        }
        // A picture that is bigger than its box shows its middle.
        let stripes = ImageSource(3, 1, []uint8{ 0, 0, 200, 255, 200, 0, 0, 255, 0, 0, 200, 255 })
        let capture = BehaviorHeadlessSuite.Render(LambdaCell(() -> Container{ Children: []Blob{
            Image(stripes){ .Fit: ContentFit.None, .Width: 1, .Height: 1 }
        } }))
        Check.Equal(red, BehaviorHeadlessSuite.Pixel(capture, 0, 0), "A bigger picture")
    }

    private func TestLineBreaks() {
        let value = State[string?]("a\r\nb")
        let (given, first) = (ElementHandle(), ElementHandle())
        using let host = TestHost()
        let window = host.Mount(LambdaCell(() -> Column(
            TextEntry{ Handle: given, Value: value.Value },
            TextEntry{ Handle: first, DefaultValue: "a\nb" }
        )))
        let shown = (entry ElementHandle) -> entry.AttachedNode()!!.Buffer
        Check.Equal("a b", shown(given), "Value")
        Check.Equal("a b", shown(first), "DefaultValue")
        given.Focus()
        value.Value = "c\nd"
        host.Pump()
        Check.Equal("c d", shown(given), "Value of a focused entry")
    }

    private func TestSelections() {
        // The hand takes the offsets 1 to 3.
        let cases = [](int32, int32, int32, int32){
            (0, 2, 0, 3), (2, 0, 3, 0), (2, 5, 1, 5), (2, 2, 1, 1), (1, 99, 1, 5), (99, 99, 5, 5), (99, 4, 5, 4),
        }
        for (start, end, anchor, active) in cases {
            using let controller = TextEditorController(TextDocument("a\uD83D\uDC4Dbc"))
            controller.Selection = TextSelection(TextPosition(start), TextPosition(end))
            Check.Equal((anchor, active), (controller.Selection.Anchor.Offset, controller.Selection.Active.Offset), "Controller $start $end")

            let (entry, editor) = (ElementHandle(), ElementHandle())
            using let host = TestHost()
            let window = host.Mount(LambdaCell(() -> Column(
                TextEntry{ Handle: entry, DefaultValue: "a\uD83D\uDC4Dbc" },
                TextEditor{ Handle: editor, Controller: controller }
            )))
            let picked = () -> (entry.AttachedNode()!!.Anchor, entry.AttachedNode()!!.Caret)
            Check.True(entry.SelectText(start, end), "SelectText $start $end")
            Check.Equal((anchor, active), picked(), "SelectText $start $end")
            Check.True(window.Input.SetSelection(0, 0) && window.Input.SetSelection(start, end), "SetSelection $start $end")
            Check.Equal((anchor, active), picked(), "SetSelection $start $end")
            Check.True(editor.SelectText(start, end), "Editor $start $end")
            Check.Equal((anchor, active), (controller.Selection.Anchor.Offset, controller.Selection.Active.Offset), "Editor $start $end")
        }
    }

    private func TestLongRanges() {
        let show = (start int32, length int32) -> pixels(LambdaCell(() -> Container{ Children: []Blob{ Text("Hello"){
            .StyleRanges: []TextStyleRange{ TextStyleRange(start, length, Style{ Color: red, FontSize: 30 }) }
        } } }))
        let plain = show(0, 0)
        let tail = show(3, 2)
        Check.False(tail.SequenceEqual(plain))
        Check.True(show(3, 99).SequenceEqual(tail), "A range past the end")
        Check.True(show(3, Int32.MaxValue).SequenceEqual(tail), "The longest range")
        Check.True(show(9, 2).SequenceEqual(plain), "A range after the end")
        let _ = Check.Throws[ArgumentOutOfRangeException](() -> { let _ = show(-1, 2) })
    }

    private func TestRangeTransforms() {
        let draw = (text Text) -> pixels(LambdaCell(() -> Container{ Children: []Blob{ text } }))
        let part = (start int32, length int32, transform TextTransform) ->
            TextStyleRange(start, length, Style{ TextTransform: transform })
        let (none, upper, lower) = (TextTransform.None, TextTransform.Uppercase, TextTransform.Lowercase)
        let expected = draw(Text("AB cd"){ .StyleRanges: []TextStyleRange{ part(0, 2, none) } })
        Check.True(draw(Text("ab cd"){ .StyleRanges: []TextStyleRange{ part(0, 2, upper) } }).SequenceEqual(expected), "StyleRanges")
        Check.True(draw(Text(TextSpan("ab", Style{ TextTransform: upper }), TextSpan(" cd"))).SequenceEqual(expected), "TextSpan")
        Check.True(draw(Text("Ab Cd"){ .TextTransform: upper, .StyleRanges: []TextStyleRange{ part(2, 9, lower), part(3, 1, none) } })
            .SequenceEqual(draw(Text("AB Cd"){ .StyleRanges: []TextStyleRange{ part(2, 9, none), part(3, 1, none) } })), "The last range wins")

        let step = State[int32](0)
        let steps = []Text{ Text("ab cd"), Text("AB cd"), Text("AB CD"), Text("ab cd") }
        let text = ElementHandle()
        using let host = HeadlessWindowHost(LambdaCell(() -> Container{
            TextTransform: step.Value == 2 ? upper : none,
            Children: []Blob{ Text("ab cd"){ .Handle: text, .StyleRanges: []TextStyleRange{
                part(0, 2, step.Value is 1 or 2 ? upper : none)
            } } }
        }), 100, 100)
        for i in 0 ... steps.Length {
            step.Value = i
            host.RenderFrame()
            Check.Equal(steps[i].Content, TextAnalyses.For(text.AttachedNode()!!).Display, "Rebuild $i")
        }
    }
}

package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Threading.Tasks

/// Checks that each member works on each element that accepts it.
internal shared class BehaviorElementSuite {
    private let red Color = Color.Rgb(200, 0, 0)
    private let blue Color = Color.Rgb(0, 0, 200)
    private let gradient Gradient = LinearGradient(90.0, red, blue)
    private var picture ImageSource?

    internal func Register(runner TestRunner) {
        RegisterPainting(runner)
        runner.Add("Elements", "DrawShapeRejectsPathMembers", () -> TestPathMembers(), false)
        runner.Add("Elements", "ShapeRejectsBorderRadiusInStyle", () -> TestShapeRadius(), false)
        runner.Add("Elements", "StrokeRejectsAGradient", () -> TestGradientStroke(), false)
        runner.Add("Elements", "DrawShapeIsHitWhereItPaints", () -> TestShapeHits(), false)
        runner.Add("Elements", "VirtualListHasAGapAndOneAxis", () -> TestVirtualGap(), false)
        runner.Add("Elements", "ScrollRangeIncludesTheEndMargin", () -> TestScrollMargin(), false)
        runner.Add("Elements", "ChildrenCanBeAnArrayOfTexts", () -> TestTextArray())
        runner.Add("Elements", "AbsoluteChildLeavesEveryLayout", () -> TestAbsolute(), false)
        runner.Add("Elements", "StretchedChildKeepsItsSize", () -> TestStretch(), false)
        runner.Add("Elements", "ExplicitShrinkBeatsTheAutomaticMinimum", () -> TestShrink(), false)
        runner.Add("Elements", "ChildShrinksToItsMinimumSize", () -> TestMinimumSize(), false)
        runner.Add("Elements", "NewContentClearsTheSpans", () -> TestSpans(), false)
        runner.Add("Elements", "BackdropFallsBackToTheBackground", () -> TestBackdrop(), false)
    }

    /// Adds the tests that must pass on both renderers.
    internal func RegisterPainting(runner TestRunner) {
        runner.Add("Elements", "RadiusRoundsThePicture", () -> TestRoundedPicture(), false)
        runner.Add("Elements", "PaddingInsetsThePicture", () -> TestPicturePadding(), false)
        runner.Add("Elements", "ShapeHasAnOutline", () -> TestShapeOutline(), false)
        runner.Add("Elements", "DrawShapeStartsWithItsMembers", () -> TestDrawMembers(), false)
    }

    private func image() ImageSource {
        if let made = picture { return made }
        let pixels = [64]uint8
        for i in 0 ... 16 {
            pixels[i * 4] = red.R
            pixels[i * 4 + 3] = uint8(255)
        }
        let made = ImageSource(4, 4, pixels)
        picture = made
        return made
    }

    // Paints the element at (20, 20) with a size of 60 by 60.
    private func paint(element Element) (int32, int32) -> Color {
        element.Width = 60
        element.Height = 60
        let capture = BehaviorHeadlessSuite.Render(LambdaCell(() ->
            Container(element){ .Width: 100, .Height: 100, .Padding: 20, .BackgroundColor: Color.White, .AlignItems: AlignItems.Start }))
        return (x int32, y int32) -> BehaviorHeadlessSuite.Pixel(capture, x, y)
    }

    internal func box(build Func[ElementHandle, Blob]) ElementRect {
        let handle = ElementHandle()
        using let host = HeadlessWindowHost(LambdaCell(() -> build(handle)), 100, 100)
        host.RenderFrame()
        return handle.BorderBox
    }

    internal func rect(x float64, y float64, w float64, h float64) ElementRect ->
        ElementRect{ X: x, Y: y, Width: w, Height: h }

    private func TestRoundedPicture() {
        let cases = [](string, Element){
            ("Image", Image(image()){ .BorderRadius: 30 }),
            ("One corner", Image(image()){ .BorderTopLeftRadius: 30 }),
            ("Clipped Image", Image(image()){ .BorderRadius: 30, .Overflow: Overflow.Hidden }),
            ("Background image", Container{ BorderRadius: 30, BackgroundImageSource: image() }),
            ("Background image with a border",
                Container{ BorderRadius: 30, BorderWidth: 2, BorderColor: red, BackgroundImageSource: image() }),
        }
        for (name, element) in cases {
            let at = paint(element)
            Check.Equal(Color.White, at(22, 22), "$name: corner")
            Check.Equal(red, at(50, 50), "$name: middle")
            Check.Equal(red, at(50, 24), "$name: top edge")
        }
        Check.Equal(red, paint(Image(image()){ .BorderTopLeftRadius: 30 })(78, 78), "A corner without a radius")
    }

    private func TestPicturePadding() {
        let at = paint(Image(image()){ .Padding: 15, .BackgroundColor: blue })
        Check.Equal(blue, at(30, 50), "Padding")
        Check.Equal(red, at(38, 38), "Picture")
        let rounded = paint(Image(image()){ .Padding: 10, .BorderRadius: 30, .BackgroundColor: blue })
        Check.Equal(Color.White, rounded(22, 22), "Corner of the box")
        Check.Equal(blue, rounded(32, 32), "Corner of the picture")
        Check.Equal(red, rounded(50, 32), "Top edge of the picture")

        let never = TaskCompletionSource[ImageSource]()
        using let host = HeadlessWindowHost(LambdaCell(() -> Image(ImageSource.FromAsync(token -> never.Task)){
            .Width: 100, .Height: 100, .Padding: 20, .BorderRadius: 40, .BackgroundColor: blue,
            .Placeholder: Container(Container{ Width: 60, Height: 60, BackgroundColor: red }){ .BackgroundColor: red }
        }), 100, 100)
        host.RenderFrame()
        let pending = host.Capture()
        Check.Equal(blue, BehaviorHeadlessSuite.Pixel(pending, 10, 50), "Background beside the placeholder")
        Check.Equal(blue, BehaviorHeadlessSuite.Pixel(pending, 22, 22), "Corner of the placeholder")
        Check.Equal(red, BehaviorHeadlessSuite.Pixel(pending, 50, 50), "Placeholder")
    }

    private func TestShapeOutline() {
        for (name, shape) in [](string, Shape){
            ("Path", Shape(VectorPath.Rect(1, 1), red)),
            ("Draw", Shape((p Painter, size LayoutSize) -> {
                p.Fill = red
                p.Rect(0, 0, size.Width, size.Height)
            })),
        } {
            shape.OutlineWidth = 4
            shape.OutlineColor = blue
            let at = paint(shape)
            Check.Equal(blue, at(17, 50), "$name: outline")
            Check.Equal(red, at(22, 50), "$name: shape")
            Check.Equal(Color.White, at(10, 50), "$name: outside")
        }
    }

    private func TestDrawMembers() {
        let at = paint(Shape((p Painter, size LayoutSize) -> p.Rect(10, 10, 40, 40)){
            .Fill: red, .Stroke: Stroke.Solid(blue, 4), .BoxShadow: BoxShadow(0, 12, 0, Color.Black)
        })
        Check.Equal(red, at(50, 50), "Fill")
        Check.Equal(blue, at(30, 50), "Stroke")
        Check.Equal(Color.Black, at(50, 86), "Shadow")
        let ring = paint(Shape((p Painter, size LayoutSize) -> {
            p.Path(VectorPath.Parse("M0 0 H60 V60 H0 Z M20 20 H40 V40 H20 Z", 60, 60))
        }){ .Fill: red, .FillRule: FillRule.EvenOdd })
        Check.Equal(Color.White, ring(50, 50), "FillRule")

        let draw Action[Painter, LayoutSize] = (p Painter, size LayoutSize) -> p.Rect(0, 0, 100, 100)
        let fill = State[Color](red)
        using let host = HeadlessWindowHost(LambdaCell(() -> Shape(draw){ .Fill: fill.Value, .Width: 100, .Height: 100 }), 100, 100)
        Check.Equal(red, BehaviorHeadlessSuite.Pixel(host.Capture(), 50, 50), "First fill")
        fill.Value = blue
        host.RenderFrame()
        Check.Equal(blue, BehaviorHeadlessSuite.Pixel(host.Capture(), 50, 50), "Second fill")
    }

    private func mounts(element Element) {
        using let host = HeadlessWindowHost(LambdaCell(() -> element), 100, 100)
        host.RenderFrame()
    }

    private func TestPathMembers() {
        let draw Action[Painter, LayoutSize] = (p Painter, size LayoutSize) -> p.Rect(0, 0, 10, 10)
        for (name, shape) in [](string, Shape){
            ("Fit", Shape(draw){ .Fit: ContentFit.Cover }),
            ("CornerRadius", Shape(draw){ .CornerRadius: 4 }),
            ("StrokeStart", Shape(draw){ .StrokeStart: 0.5 }),
            ("StrokeEnd", Shape(draw){ .StrokeEnd: 0.5 }),
        } {
            let error = Check.Throws[InvalidOperationException](() -> mounts(shape), name)
            Check.Contains(name, error.Message)
        }
        mounts(Shape(draw))
    }

    private func TestShapeRadius() {
        let square = VectorPath.Rect(1, 1)
        for style in []Style{
            Style{ BorderRadius: 8 }, Style{ BorderTopLeftRadius: 8 },
            Style{ BorderStyle: BorderStyle.Dashed }, Style{ BackgroundImageFit: ContentFit.Cover },
        } {
            Check.Throws[InvalidOperationException](() -> mounts(Shape(square, red){ .Style: style }))
        }
        let theme = Theme{ Shape: Style{ BorderRadius: 30 } }
        let at = paint(Container(Theme.Scope(theme, () -> Shape(square, gradient){ .Width: 60, .Height: 60 })))
        Check.NotEqual(Color.White, at(21, 21), "A theme cannot round a shape")
    }

    private func TestGradientStroke() {
        Check.Throws[ArgumentException](() -> { let _ = Stroke.Solid(gradient, 2) })
        Check.Throws[ArgumentException](() -> { let _ = Stroke(gradient, 2) })
    }

    private func hits(x float64, y float64, draw Action[Painter]) bool {
        var clicks = 0
        using let host = HeadlessWindowHost(LambdaCell(() -> Shape((p Painter, size LayoutSize) -> {
            p.Fill = red
            draw(p)
        }){ .Width: 100, .Height: 100, .OnClick: () -> { clicks++ } }), 100, 100)
        host.RenderFrame()
        host.Input.PointerPress(1L, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 1.0F)
        host.Input.PointerRelease(1L, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 0.0F)
        return clicks == 1
    }

    private func TestShapeHits() {
        let moved = (p Painter) -> {
            using let place = p.Transform(Transform{ TranslateX: 50 })
            p.Rect(0, 0, 20, 20)
        }
        Check.False(hits(10, 10, moved), "Where the box is without the transform")
        Check.True(hits(60, 10, moved), "Where the transform puts the box")

        let scaled = (p Painter) -> {
            using let outer = p.Transform(Transform{ TranslateX: 20 })
            using let inner = p.Transform(Transform{ Scale: 2 }, Point(10, 10))
            p.Path(VectorPath.Rect(20, 20))
        }
        Check.True(hits(45, 25, scaled), "Nested transforms")
        Check.False(hits(55, 25, scaled), "Outside nested transforms")

        let clipped = (p Painter) -> {
            var clip = p.Clip(rect(0, 0, 10, 10))
            p.Rect(0, 0, 60, 60)
            clip.Dispose()
            clip = p.Clip(VectorPath.Parse("M80 80 H100 V100 Z", 100, 100))
            p.Rect(60, 60, 40, 40)
            clip.Dispose()
            p.Rect(0, 90, 10, 10)
        }
        Check.True(hits(5, 5, clipped), "Inside the clip")
        Check.False(hits(30, 30, clipped), "Outside the clip")
        Check.True(hits(95, 85, clipped), "Inside the clip path")
        Check.False(hits(85, 95, clipped), "Outside the clip path")
        Check.True(hits(5, 95, clipped), "After the clips")

        let content = (p Painter) -> {
            p.Image(image(), rect(0, 0, 20, 20))
            p.Text("Hello", rect(50, 50, 50, 20))
        }
        Check.True(hits(10, 10, content), "Image")
        Check.True(hits(55, 58, content), "Text")
        Check.False(hits(30, 30, content), "Beside the image and the text")
    }

    private func TestVirtualGap() {
        let row = (axis LayoutAxis, index int32, set Action[Virtual]) -> box(handle -> {
            let list = Virtual.List(100, 10, i -> Container{ Handle: i == index ? handle : nil }, axis)
            list.Width = 100
            list.Height = 100
            set(list)
            return list
        })
        Check.Equal(15.0, row(LayoutAxis.Vertical, 1, l -> { l.Gap = 5 }).Y, "Gap")
        Check.Equal(30.0, row(LayoutAxis.Vertical, 2, l -> { l.RowGap = 5 }).Y, "RowGap")
        Check.Equal(20.0, row(LayoutAxis.Vertical, 2, l -> { l.ColumnGap = 5 }).Y, "ColumnGap is not on this axis")
        Check.Equal(30.0, row(LayoutAxis.Horizontal, 2, l -> { l.ColumnGap = 5 }).X, "ColumnGap")

        let last = ElementHandle()
        let handle = ElementHandle()
        using let host = HeadlessWindowHost(LambdaCell(() -> {
            let list = Virtual.List(100, 10, i -> Container{ Handle: i == 99 ? last : nil })
            list.Height = 100
            list.Gap = 5
            list.Handle = handle
            return list
        }), 100, 100)
        host.RenderFrame()
        Check.Equal(100.0 * 10 + 99 * 5 - 100, handle.ScrollRange.Y, "Scroll range")
        handle.JumpTo(0, handle.ScrollRange.Y)
        host.RenderFrame()
        Check.Equal(90.0, last.BorderBox.Y, "Last row")

        for set in []Action[Virtual]{
            l -> { l.FlexDirection = FlexDirection.Row }, l -> { l.FlexWrap = FlexWrap.Wrap },
            l -> { l.Style = Style{ FlexDirection: FlexDirection.Row } },
        } { Check.Throws[InvalidOperationException](() -> { row(LayoutAxis.Vertical, 0, set) }) }
    }

    private func TestScrollMargin() {
        for padding in []float64{ 0, 20 } {
            let handle = ElementHandle()
            using let host = HeadlessWindowHost(LambdaCell(() -> Container(
                Container{ Width: 300, Height: 300, FlexShrink: 0, Margin: 10 }){
                .Handle: handle, .Width: 100, .Height: 100, .Padding: padding, .Overflow: Overflow.Scroll }), 100, 100)
            host.RenderFrame()
            Check.Equal(Point{ X: 220 + 2 * padding, Y: 220 + 2 * padding }, handle.ScrollRange, "Padding $padding")
        }

        let handle = ElementHandle()
        let child = Container{ Width: 87.25, Height: 78.25, FlexShrink: 0, Margin: Edges(10, 3.25, 2.5, 14) }
        using let host = HeadlessWindowHost(LambdaCell(() ->
            Container(Container(child){ .Handle: handle, .Overflow: Overflow.Scroll }){
                .Padding: 8.25, .AlignItems: AlignItems.Start }), 400, 400, 1.25)
        host.RenderFrame()
        Check.Equal(Point{}, handle.ScrollRange, "A child that fits")
    }

    private func TestTextArray() {
        let texts = cast[[]Blob]([]Text{ Text("a"), Text("b") })
        let onClick Action? = nil
        let onClickAsync Func[Task]? = nil
        for children in []IList[Blob]{
            Column(texts).Children, Row(texts).Children, Container(texts).Children, Portal(texts).Children,
            Button(texts).Children, Button(onClick, texts).Children, Button(onClickAsync, texts).Children
        } {
            Check.Equal(2, children.Count)
        }
    }

    private let layouts [](string, LayoutAlgorithm?) = [](string, LayoutAlgorithm?){
        ("Flex", nil), ("Grid", Grid([]GridTrack{ GridTrack.Fr() }, []GridTrack{ GridTrack.Fr() })),
        ("Dock", Dock()), ("Overlay", Overlay()),
    }

    private func TestAbsolute() {
        for (name, layout) in layouts {
            let place = (set Action[Container]) -> box(handle -> {
                let child = Container{ Handle: handle, Position: PositionType.Absolute, Width: 20, Height: 20 }
                set(child)
                return Container{
                    Width: 100, Height: 100, Padding: 10, Layout: layout,
                    Children: []Blob{ child, Container{ FlexGrow: 1 } }
                }
            })
            Check.Equal(rect(80, 80, 20, 20), place(c -> {
                c.Right = 0
                c.Bottom = 0
            }), "$name: right and bottom")
            Check.Equal(rect(10, 10, 20, 20), place(c -> { }), "$name: no insets")
            Check.Equal(rect(5, 5, 90, 90), place(c -> {
                c.Inset = 5
                c.Width = nil
                c.Height = nil
            }), "$name: all insets")
            Check.Equal(rect(0, 0, 100, 100), box(handle -> Container{
                Width: 100, Height: 100, Layout: layout, FlexDirection: FlexDirection.Row, Gap: 10,
                Children: []Blob{
                    Container{ Position: PositionType.Absolute, Width: 20, Height: 20 }, Container{ Handle: handle, FlexGrow: 1 }
                }
            }), "$name: the other child gets all the space")
            Check.Equal(30.0, box(handle -> Row{
                AlignItems: AlignItems.Start,
                Children: []Blob{ Container{
                    Handle: handle, Layout: layout, Children: []Blob{
                        Container{ Position: PositionType.Absolute, Width: 90, Height: 90 }, Container{ Width: 30, Height: 30 }
                    }
                } }
            }).Height, "$name: the parent ignores the size")
            Check.Equal(rect(80, 80, 20, 20), box(handle -> Container{
                Width: 100, Height: 100, Padding: 10, Position: PositionType.Relative, Children: []Blob{ Container{
                    Width: 50, Height: 50, Position: PositionType.Static, Layout: layout, Children: []Blob{
                        Container{ Handle: handle, Position: PositionType.Absolute, Right: 0, Bottom: 0, Width: 20, Height: 20 }
                    }
                } }
            }), "$name: the insets count from the positioned ancestor")

            let position = State[PositionType](PositionType.Static)
            let handle = ElementHandle()
            using let host = HeadlessWindowHost(LambdaCell(() -> Container{
                Width: 100, Height: 100, Layout: layout, Children: []Blob{
                    Container{ Position: position.Value, Width: 20, Height: 20 },
                    Container{ Handle: handle, FlexGrow: 1 }
                }
            }), 100, 100)
            host.RenderFrame()
            position.Value = PositionType.Absolute
            host.RenderFrame()
            Check.Equal(rect(0, 0, 100, 100), handle.BorderBox, "$name: Position changes later")
        }
    }

    private func TestStretch() {
        for (name, layout) in layouts {
            let place = (set Action[Container]) -> box(handle -> {
                let child = Container{ Handle: handle }
                set(child)
                return Container{ Width: 100, Height: 100, Layout: layout, Children: []Blob{ child } }
            })
            Check.Equal(40.0, place(c -> { c.Width = 40 }).Width, "$name: Width")
            Check.Equal(40.0, place(c -> { c.Height = 40 }).Height, "$name: Height")
            Check.Equal(50.0, place(c -> { c.Width = Length.Percent(50) }).Width, "$name: percent")
            Check.Equal(20.0, place(c -> { c.MaxWidth = 20 }).Width, "$name: MaxWidth")
            Check.Equal(100.0, place(c -> { c.MinWidth = 20 }).Width, "$name: MinWidth")
            Check.Equal(0.0, place(c -> { c.Width = 40 }).X, "$name: at the start")
            Check.Equal(60.0, box(handle -> Container{
                Width: 100, Height: 100, Layout: layout, Direction: Direction.RightToLeft,
                Children: []Blob{ Container{ Handle: handle, Width: 40, Height: 20 } }
            }).X, "$name: at the start from right to left")
        }
        let row = box(handle -> Container{
            Width: 100, Layout: Grid([]GridTrack{ GridTrack.Fr() }),
            Children: []Blob{ Container(Container{ Height: 10, Width: 25 }, Container{ Height: 10, Width: 25 }){
                .Width: 30, .FlexDirection: FlexDirection.Row, .FlexWrap: FlexWrap.Wrap, .Handle: handle
            } }
        })
        Check.Equal(20.0, row.Height, "The row is as high as the child at its own width")
    }

    private func first(set Action[Container]) float64 -> box(handle -> {
        let child = Container{ Handle: handle }
        set(child)
        return Row{ Width: 100, Height: 20, Children: []Blob{ child, Container{ Width: 60, FlexShrink: 0 } } }
    }).Width

    private func TestShrink() {
        Check.Equal(80.0, first(c -> { c.Width = 80 }), "Without FlexShrink")
        Check.Equal(40.0, first(c -> {
            c.Width = 80
            c.FlexShrink = 1
        }), "FlexShrink")
        Check.Equal(40.0, first(c -> {
            c.Width = 80
            c.Style = Style{ FlexShrink: 1 }
        }), "FlexShrink in a Style")
        Check.Equal(80.0, first(c -> {
            c.Width = 80
            c.FlexShrink = 0
        }), "FlexShrink 0")
        Check.Equal(80.0, first(c -> {
            c.Width = 80
            c.Flex = 1
            c.FlexBasis = 80
        }), "Flex does not set FlexShrink")
        Check.Equal(70.0, first(c -> {
            c.Width = 80
            c.FlexShrink = 1
            c.MinWidth = 70
        }), "MinWidth wins")
        Check.Equal(60.0, first(c -> {
            c.Width = 80
            c.FlexShrink = 1
            c.Children = []Blob{ Container{ Width: 60 } }
        }), "The content stays the minimum")
    }

    private func TestMinimumSize() {
        let content = (set Action[Container]) -> first(c -> {
            c.Children = []Blob{ Container{ Width: 80, Height: 10 } }
            set(c)
        })
        Check.Equal(80.0, content(c -> { }), "Content")
        Check.Equal(40.0, content(c -> { c.MinWidth = 0 }), "MinWidth 0")
        Check.Equal(50.0, content(c -> { c.MinWidth = 50 }), "MinWidth 50")
        Check.Equal(40.0, content(c -> { c.Overflow = Overflow.Hidden }), "Hidden")
        Check.Equal(40.0, content(c -> { c.OverflowX = Overflow.Scroll }), "Scroll")
        Check.Equal(80.0, content(c -> { c.FlexShrink = 1 }), "FlexShrink does not go below the content")
    }

    private func TestSpans() {
        var clicks = 0
        let text = Text(TextSpan("Hello", Style{ Color: red }, () -> { clicks++ }), TextSpan(" you"))
        text.Content = "Hello again"
        Check.Equal(0, text.StyleRanges.Count, "Styles of the spans")
        using let host = HeadlessWindowHost(LambdaCell(() -> text), 100, 100)
        host.RenderFrame()
        Check.Null(host.Find(AccessibilityRole.Link), "Links of the spans")

        let own = TextStyleRange(TextRange(0, 2), Style{ Color: blue })
        Check.Equal(1, Text{ StyleRanges: []TextStyleRange{ own }, Content: "Hello" }.StyleRanges.Count, "Own ranges, in any order")
    }

    private func TestBackdrop() {
        let color = (set Action[Window]) -> {
            using let host = HeadlessWindowHost(LambdaCell(() -> Container()), 20, 20)
            let window = Check.NotNull(host.Window)
            window.Background = red
            set(window)
            host.RenderFrame()
            return BehaviorHeadlessSuite.Pixel(host.Capture(), 10, 10)
        }
        for backdrop in []WindowBackdrop{ WindowBackdrop.Blurred, WindowBackdrop.Mica } {
            Check.Equal(red, color(w -> { w.Backdrop = backdrop }), "$backdrop without a fallback color")
            Check.Equal(blue, color(w -> {
                w.Backdrop = backdrop
                w.BackdropFallbackColor = blue
            }), "$backdrop with a fallback color")
            Check.Equal(blue, color(w -> {
                w.Theme = Theme{ BackdropFallbackColor: blue }
                w.Backdrop = backdrop
            }), "$backdrop with the fallback color of the theme")
        }
    }
}

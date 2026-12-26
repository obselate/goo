package GooTests

import Goo
import Goo.Embedding
import System
import System.Collections.Generic

/// Gives each child the whole content box, as an app can write it.
internal sealed class FillLayout : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize {
        var (width, height) = (0.0, 0.0)
        for i in 0 ... context.ChildCount {
            let size = context.MeasureChild(i, available)
            width = Math.Max(width, size.Width)
            height = Math.Max(height, size.Height)
        }
        return LayoutSize(width, height)
    }

    public func Arrange(context LayoutContext, finalSize LayoutSize) {
        for i in 0 ... context.ChildCount {
            context.ArrangeChild(i, ElementRect(0, 0, finalSize.Width, finalSize.Height))
        }
    }
}

/// Places each child at its measured size, and starts a new line where the next one does not fit.
internal sealed class WrapLayout : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize -> run(context, available.Width, false)
    public func Arrange(context LayoutContext, finalSize LayoutSize) { let _ = run(context, finalSize.Width, true) }

    private func run(context LayoutContext, width float64, arrange bool) LayoutSize {
        var (x, y, line, widest) = (0.0, 0.0, 0.0, 0.0)
        for i in 0 ... context.ChildCount {
            let size = context.MeasureChild(i, LayoutSize(width, Double.PositiveInfinity))
            if x > 0.0 && x + size.Width > width {
                x = 0.0
                y += line
                line = 0.0
            }
            if arrange { context.ArrangeChild(i, ElementRect(x, y, size.Width, size.Height)) }
            x += size.Width
            line = Math.Max(line, size.Height)
            widest = Math.Max(widest, x)
        }
        return LayoutSize(widest, y + line)
    }
}

/// Stacks its children, each as wide as the container. The layout guide shows the same layout.
internal sealed class StackLayout : LayoutAlgorithm {
    public func Measure(context LayoutContext, available LayoutSize) LayoutSize -> run(context, available.Width, false)
    public func Arrange(context LayoutContext, finalSize LayoutSize) { let _ = run(context, finalSize.Width, true) }

    private func run(context LayoutContext, width float64, arrange bool) LayoutSize {
        var (widest, y) = (0.0, 0.0)
        for i in 0 ... context.ChildCount {
            let size = context.MeasureChild(i, LayoutConstraint.Exactly(width), LayoutConstraint.Unbounded)
            if arrange { context.ArrangeChild(i, ElementRect(0, y, width, size.Height)) }
            widest = Math.Max(widest, size.Width)
            y += size.Height
        }
        return LayoutSize(widest, y)
    }
}

/// Checks that children and containers follow the same rules in Grid, Dock, Overlay and custom layouts as in flex.
internal shared class BehaviorCustomLayoutSuite {
    private let fr []GridTrack = []GridTrack{ GridTrack.Fr() }
    private let slots [](string, LayoutAlgorithm) = [](string, LayoutAlgorithm){
        ("Grid", Grid(fr, fr)), ("Dock", Dock()), ("Overlay", Overlay()),
    }
    private let all [](string, LayoutAlgorithm) = [](string, LayoutAlgorithm){
        ("Grid", Grid(fr, fr)), ("Dock", Dock()), ("Overlay", Overlay()), ("Custom", FillLayout()),
    }

    internal func Register(runner TestRunner) {
        runner.Add("CustomLayout", "ChildSizeBeatsTheSlot", () -> TestSizes(), false)
        runner.Add("CustomLayout", "ChildKeepsItsAspectRatio", () -> TestRatio(), false)
        runner.Add("CustomLayout", "NeighborsShareTheirPixelEdge", () -> TestSnapping(), false)
        runner.Add("CustomLayout", "MeasuredSizeKeepsTheChildSize", () -> TestMeasuredSize(), false)
        runner.Add("CustomLayout", "ExactlyKeepsTheChildSize", () -> TestExactly(), false)
        runner.Add("CustomLayout", "HiddenContainerShowsWholeText", () -> TestClip(), false)
        runner.Add("CustomLayout", "PercentagesUseTheSlot", () -> TestPercent(), false)
        runner.Add("CustomLayout", "StaticChildIsNoPositionedAncestor", () -> TestStatic(), false)
        runner.Add("CustomLayout", "FractionTracksFitTheContent", () -> TestFraction(), false)
        runner.Add("CustomLayout", "ContentIsTheMinimumSize", () -> TestMinimum(), false)
        runner.Add("CustomLayout", "ContentScrolls", () -> TestScroll(), false)
        runner.Add("CustomLayout", "FirstTextIsTheBaseline", () -> TestBaseline(), false)
    }

    private func box(build Func[ElementHandle, Blob]) ElementRect -> BehaviorElementSuite.box(build)
    private func rect(x float64, y float64, w float64, h float64) ElementRect -> ElementRect(x, y, w, h)

    // Places the element in a layout with a content box of 100 by 100.
    private func place(layout LayoutAlgorithm, set Action[Container], direction Direction = Direction.Auto) ElementRect ->
        box(handle -> {
            let child = Container{ Handle: handle }
            set(child)
            return Container{ Width: 100, Height: 100, Layout: layout, Direction: direction, Children: []Blob{ child } }
        })

    private func size(set Container, width float64, height float64) Container {
        set.Width = width
        set.Height = height
        return set
    }

    private func TestSizes() {
        for (name, layout) in all {
            Check.Equal(rect(0, 0, 150, 100), place(layout, c -> { c.Width = 150 }), "$name: Width")
            Check.Equal(rect(0, 0, 100, 150), place(layout, c -> { c.Height = 150 }), "$name: Height")
            Check.Equal(rect(0, 0, 150, 100), place(layout, c -> { c.MinWidth = 150 }), "$name: MinWidth")
            Check.Equal(rect(0, 0, 100, 150), place(layout, c -> { c.MinHeight = 150 }), "$name: MinHeight")
            Check.Equal(rect(-50, 0, 150, 100), place(layout, c -> { c.Width = 150 }, Direction.RightToLeft), "$name: right to left")
        }
        for (align, offset) in [](LayoutAlign, float64){ (LayoutAlign.Center, -25.0), (LayoutAlign.End, -50.0) } {
            for layout in []LayoutAlgorithm{ Overlay(align, align), Grid(fr, fr){ .HorizontalAlign: align, .VerticalAlign: align } } {
                Check.Equal(rect(offset, offset, 150, 150), place(layout, c -> { size(c, 150, 150) }), "$align: a bigger child")
                Check.Equal(rect(-2 * offset, -2 * offset, 0, 0), place(layout, c -> { }), "$align: an empty child")
            }
        }
        Check.Equal(rect(0, 0, 90, 90), box(handle -> Row{ AlignItems: AlignItems.Start, Children: []Blob{ Container{
            Layout: Overlay(), Children: []Blob{
                size(Container(), 20, 20), Overlay.Place(size(Container{ Handle: handle }, 90, 90), ignoreSize: true)
            }
        } } }), "A child that the Overlay does not count")
        Check.Equal(rect(0, 100, 100, 0), box(handle -> Container{ Width: 100, Height: 100, Layout: Dock(), Children: []Blob{
            Dock.Top(Container{ Height: 150 }), Container{ Handle: handle }
        } }), "No space is left below a docked child")
    }

    private func TestRatio() {
        for (name, layout) in all {
            Check.Equal(rect(0, 0, 100, 50), place(layout, c -> { c.AspectRatio = 2 }), "$name: AspectRatio")
            Check.Equal(rect(0, 0, 40, 20), place(layout, c -> {
                c.AspectRatio = 2
                c.Width = 40
            }), "$name: AspectRatio and Width")
            Check.Equal(rect(0, 0, 100, 200), place(layout, c -> { c.AspectRatio = 0.5 }), "$name: AspectRatio in a low slot")
        }
        for (name, layout) in slots {
            Check.Equal(100.0, box(handle -> Container{ Children: []Blob{ Container{
                Handle: handle, Width: 100, Layout: name == "Grid" ? Grid(fr) : layout, Children: []Blob{ Container{ AspectRatio: 1 } }
            } } }).Height, "$name: the container is as high as the child")
        }
    }

    private func TestSnapping() {
        let picture = ImageSource(1, 1, []uint8{ 0, 0, 0, 255 })
        let children = [](string, Func[ElementHandle, Element]){
            ("Container", handle -> Container{ Handle: handle, FlexGrow: 1 }),
            ("Image", handle -> Image(picture){ .Handle: handle, .FlexGrow: 1, .FlexBasis: 0, .Height: 20 }),
        }
        let layouts = [](string, LayoutAlgorithm?){ ("Flex", nil), ("Grid", Grid(GridTrack.Fr(), GridTrack.Fr(), GridTrack.Fr())) }
        for density in []float64{ 1.0, 1.25, 1.5 } {
            for (name, layout) in layouts {
                for (kind, child) in children {
                    let handles = List[ElementHandle]()
                    for i in 0 ... 4 { handles.Add(ElementHandle()) }
                    using let host = HeadlessWindowHost(LambdaCell(() -> Row{ Width: 200, Children: []Blob{
                        Container{ Width: 10.3 },
                        Row{ Handle: handles[3], Width: 101.3, Height: 20, Layout: layout, Children: []Blob{
                            child(handles[0]), child(handles[1]), child(handles[2])
                        } }
                    } }), 200, 100, density)
                    host.RenderFrame()
                    let box = (i int32) -> handles[i].BorderBox
                    let label = "$name, $kind, $density"
                    Check.Approx(box(3).X, box(0).X, 0.001, "$label: first column")
                    Check.Approx(box(0).Right, box(1).X, 0.001, "$label: second column")
                    Check.Approx(box(1).Right, box(2).X, 0.001, "$label: third column")
                    Check.Approx(box(3).Right, box(2).Right, 0.001, "$label: end")
                }
            }
        }
    }

    private func TestMeasuredSize() {
        let wide = (set Action[Container]) -> place(WrapLayout(), set)
        Check.Equal(rect(0, 0, 150, 20), wide(c -> { size(c, 150, 20) }), "Width")
        Check.Equal(rect(0, 0, 150, 0), wide(c -> { c.MinWidth = 150 }), "MinWidth")
        Check.Equal(rect(0, 0, 40, 20), wide(c -> {
            c.Width = 40
            c.AspectRatio = 2
        }), "AspectRatio")
        Check.Equal(rect(0, 0, 200, 40), wide(c -> {
            c.Height = 40
            c.AspectRatio = 5
        }), "AspectRatio and Height")
        Check.Equal(rect(0, 0, 50, 20), wide(c -> {
            c.Width = Length.Percent(50)
            c.Height = 20
        }), "Percent")
        let items = []Blob{ size(Container(), 50, 10), size(Container(), 50, 10), size(Container(), 50, 10) }
        Check.Equal(rect(0, 0, 100, 20), box(handle -> Row{ Width: 100, AlignItems: AlignItems.Start, Children: []Blob{
            Container{ Handle: handle, Layout: WrapLayout(), Children: items }
        } }), "A wrap layout can shrink to its widest child")
    }

    private func TestExactly() {
        // Returns the box of an element below the child in a stack, so its Y is the height of the child.
        let below = (set Action[Container]) -> box(handle -> {
            let child = Container()
            set(child)
            return Column{ Width: 100, Children: []Blob{
                Container{ Layout: StackLayout(), Children: []Blob{ child, Container{ Height: 10 } } }, Container{ Handle: handle, Height: 10 }
            } }
        }).Y
        Check.Equal(110.0, below(c -> { c.AspectRatio = 1 }), "AspectRatio")
        Check.Equal(30.0, below(c -> {
            c.AspectRatio = 2
            c.Width = 40
        }), "AspectRatio and Width")
        Check.Equal(60.0, below(c -> {
            c.AspectRatio = 1
            c.MaxWidth = 50
        }), "AspectRatio and MaxWidth")
        let text = Text{ Content: "one two three four five six", FontSize: 10 }
        let lines = below(c -> { c.Children = []Blob{ Container{ Width: 40, Children: []Blob{ text } } } })
        Check.Equal(lines, below(c -> {
            c.Width = 40
            c.Children = []Blob{ text }
        }), "Text wraps at the Width of the child")
        Check.Equal(rect(0, 0, 80, 10), box(handle -> Row{ Width: 100, Height: 10, Children: []Blob{
            Container{ Handle: handle, Layout: StackLayout(), Children: []Blob{ Container{ Children: []Blob{ size(Container(), 80, 10) } } } },
            Container{ Width: 60, FlexShrink: 0 }
        } }), "The content is the minimum")
        Check.Equal(LayoutConstraint.Unbounded, LayoutConstraint.Exactly(Double.PositiveInfinity), "Infinity")
    }

    private func TestClip() {
        for (name, layout) in all {
            for nested in []bool{ false, true } {
                let (outer, text) = (ElementHandle(), ElementHandle())
                using let host = HeadlessWindowHost(LambdaCell(() -> {
                    var content = Container{ Layout: layout, Children: []Blob{ Text{ Handle: text, FontSize: 11, Content: "Hello" } } }
                    if nested { content = Container{ Children: []Blob{ content } } }
                    content.Handle = outer
                    content.Overflow = Overflow.Hidden
                    return Row{ AlignItems: AlignItems.Start, Children: []Blob{ Container{ Width: 10.3 }, content } }
                }), 200, 100)
                host.RenderFrame()
                Check.Equal(text.BorderBox, outer.BorderBox, "$name, nested $nested")
            }
        }
    }

    private func TestPercent() {
        for (name, layout) in all {
            Check.Equal(rect(10, 10, 50, 20), place(layout, c -> {
                c.Width = Length.Percent(50)
                c.Height = 20
                c.Margin = Edges(Length.Percent(10))
            }), "$name: Margin")
            Check.Equal(rect(10, 10, 30, 10), box(handle -> Container{ Width: 100, Height: 100, Layout: layout, Children: []Blob{
                Container{ Width: Length.Percent(50), Height: 30, Padding: Edges(Length.Percent(10)), Children: []Blob{
                    Container{ Handle: handle, FlexGrow: 1 }
                } }
            } }), "$name: Padding")
        }
        Check.Equal(5.0, box(handle -> Container{ Width: 100, Height: 100, Layout: Grid([]GridTrack{ GridTrack.Auto() }, fr), Children: []Blob{
            Container{ Padding: Edges(Length.Percent(10)), Children: []Blob{ size(Container{ Handle: handle }, 50, 10) } }
        } }).X, "Grid: Padding of a child in an Auto column")
    }

    private func TestStatic() {
        for (name, layout) in all {
            Check.Equal(rect(90, 90, 10, 10), box(handle -> Container{ Width: 100, Height: 100, Layout: layout, Children: []Blob{
                Container{ Width: 40, Height: 40, Position: PositionType.Static, Children: []Blob{
                    Container{ Handle: handle, Position: PositionType.Absolute, Right: 0, Bottom: 0, Width: 10, Height: 10 }
                } }
            } }), name)
        }
    }

    private func TestFraction() {
        let grid = (handle ElementHandle) -> Container{
            Handle: handle, Layout: Grid(fr, fr), Children: []Blob{ Container{ Children: []Blob{ size(Container(), 30, 20) } } }
        }
        Check.Equal(rect(85, 90, 30, 20), box(handle -> Container{
            Width: 200, Height: 200, Layout: Overlay.Center, Children: []Blob{ grid(handle) }
        }), "Centered in an Overlay")
        for (edge, want) in [](DockEdge, ElementRect){ (DockEdge.Left, rect(30, 0, 170, 200)), (DockEdge.Top, rect(0, 20, 200, 180)) } {
            Check.Equal(want, box(handle -> Container{ Width: 200, Height: 200, Layout: Dock(), Children: []Blob{
                Dock.Place(grid(ElementHandle()), edge), Container{ Handle: handle }
            } }), "$edge: the rest of the Dock")
        }
        Check.Equal(rect(0, 0, 30, 20), box(handle -> Column{
            Width: 200, AlignItems: AlignItems.Start, Children: []Blob{ grid(handle) }
        }), "At the start of a Column")
        Check.Equal(rect(0, 0, 200, 20), box(handle -> Column{ Width: 200, Children: []Blob{ grid(handle) } }), "Stretched in a Column")
        Check.Equal(rect(10, 0, 30, 20), box(handle -> {
            let child = grid(handle)
            child.Position = PositionType.Absolute
            child.Left = 10
            return Container{ Width: 200, Height: 200, Children: []Blob{ child } }
        }), "Absolute")
        // 3 * 33.4 is a little less than 100.2 after rounding to 32 bits.
        Check.Equal(0.0, box(handle -> Column{ Width: 110, AlignItems: AlignItems.Start, Children: []Blob{ Container{
            Layout: Grid.AutoFill(33.4),
            Children: []Blob{ Container{ Height: 10 }, Container{ Height: 10 }, Container{ Handle: handle, Height: 10 } }
        } } }).Y, "AutoFill keeps its three columns")
    }

    private func TestMinimum() {
        for (name, layout) in all {
            let width = (set Action[Container], content float64) -> box(handle -> {
                let first = Container{ Handle: handle, Layout: layout, Children: []Blob{ Container{ Children: []Blob{ size(Container(), content, 10) } } } }
                set(first)
                return Row{ Width: 100, Height: 20, Children: []Blob{ first, Container{ Width: 60, FlexShrink: 0 } } }
            }).Width
            Check.Equal(80.0, width(c -> { }, 80), "$name: content")
            Check.Equal(40.0, width(c -> { c.MinWidth = 0 }, 80), "$name: MinWidth 0")
            Check.Equal(40.0, width(c -> { c.Overflow = Overflow.Hidden }, 80), "$name: Hidden")
            Check.Equal(40.0, width(c -> {
                c.Width = 80
                c.FlexShrink = 1
            }, 20), "$name: FlexShrink")
            Check.Equal(60.0, width(c -> {
                c.Width = 80
                c.FlexShrink = 1
            }, 60), "$name: FlexShrink stops at the content")
        }
        Check.Equal(80.0, box(handle -> Row{ Width: 100, Height: 20, Children: []Blob{
            Container{ Handle: handle, Layout: Dock(), Children: []Blob{ Dock.Left(Container{ Width: 30 }), Container{ Width: 50 } } },
            Container{ Width: 60, FlexShrink: 0 }
        } }).Width, "Dock adds its children")
    }

    private func TestScroll() {
        for (name, layout) in all {
            let (outer, inner) = (ElementHandle(), ElementHandle())
            using let host = HeadlessWindowHost(LambdaCell(() -> Column{ AlignItems: AlignItems.Start, Children: []Blob{ Container{
                Handle: outer, Width: 100, Height: 100, OverflowY: Overflow.Scroll, Layout: layout,
                Children: []Blob{ Container{ Handle: inner, Children: []Blob{ size(Container(), 50, 200) } } }
            } } }), 200, 200)
            host.RenderFrame()
            Check.Equal(rect(0, 0, 100, 200), inner.BorderBox, "$name: the child is as high as its content")
            Check.Equal(100.0, outer.ScrollRange.Y, "$name: scroll range")

            Check.Equal(rect(0, 0, 100, 100), box(handle -> Column{ AlignItems: AlignItems.Start, Children: []Blob{ Container{
                Width: 100, Height: 100, Overflow: Overflow.Scroll, Layout: layout,
                Children: []Blob{ Container{ Handle: handle, Overflow: Overflow.Scroll, Children: []Blob{ size(Container(), 50, 200) } } }
            } } }), "$name: a child that scrolls by itself fits the container")
        }
    }

    private func TestBaseline() {
        let small = (layout LayoutAlgorithm?) -> box(handle -> Row{ AlignItems: AlignItems.Baseline, Children: []Blob{
            Container{ Layout: layout, Padding: 5, Children: []Blob{ Text{ Content: "x", FontSize: 30 } } },
            Text{ Handle: handle, Content: "x", FontSize: 10 }
        } }).Y
        let want = small(nil)
        for (name, layout) in all { Check.Equal(want, small(layout), name) }
    }
}

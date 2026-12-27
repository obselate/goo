package GooTests

import Goo
import Goo.Embedding
import System
import System.Threading

internal sealed class HeadlessCell : Cell {
    internal var Clicks int32
    private var name string = ""

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100), Height: Length.Percent(100),
        BackgroundColor: if Clicks == 0 { Color.Rgb(200, 0, 0) } else { Color.Rgb(0, 0, 200) },
        FontFamily: "HeadlessFont",
        Children: []Blob{
            TextEntry{ Value: name, OnChange: (value string) -> { name = value }, Accessibility: Accessibility{ Name: "Name" } },
            Button(() -> { Clicks++ }, Text("Greet")),
            Text("Hello, $name"),
            Button(() -> { }, Text("Same")),
            Button(() -> { }, Text("Same")),
            Container{
                Height: Length.Px(0), Overflow: Overflow.Hidden,
                Children: []Blob{ Button(() -> { Clicks += 100 }, Text("Clipped")) }
            }
        }
    }
}

internal sealed class BrokenCell : Cell {
    protected override func Build() Blob -> throw NotSupportedException("broken")
}

// Draws a path with a 4 pixel stroke through Shape and through Painter, and a clickable stroked line both ways.
internal sealed class StrokedPathCell(path VectorPath, line VectorPath) : Cell {
    shared {
        internal let Fill Color = Color.Rgb(255, 200, 60)
        internal let Line Color = Color.Rgb(255, 90, 90)
    }
    internal var Clicks int32

    private func Place(shape Shape, left float64, top float64) Shape {
        shape.Position = PositionType.Absolute
        shape.Left = Length.Px(left)
        shape.Top = Length.Px(top)
        shape.Width = Length.Px(60)
        shape.Height = Length.Px(40)
        if shape.Draw == nil { shape.Fit = ContentFit.Fill }
        return shape
    }

    protected override func Build() Blob {
        let stroke = Stroke.Solid(Paint(Line), 4)
        return Container{
            Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.White,
            Children: []Blob{
                Place(Shape(path, Paint(Fill), stroke), 10, 10),
                Place(Shape((p Painter, _ LayoutSize) -> {
                    p.Fill = Paint(Fill)
                    p.Stroke = stroke
                    p.Path(path, ElementRect(2, 2, 56, 36), ContentFit.Fill)
                }), 100, 10),
                Place(Shape{ Path: line, Stroke: stroke, OnClick: () -> { Clicks++ } }, 10, 90),
                Place(Shape{
                    Draw: (p Painter, _ LayoutSize) -> {
                        p.Stroke = stroke
                        p.Path(line, ElementRect(0, 0, 60, 40), ContentFit.Fill)
                    },
                    OnClick: () -> { Clicks++ }
                }, 100, 90)
            }
        }
    }
}

// Draws one shape on white, 60x60 at (20, 20).
internal sealed class ShapeCell(shape Shape) : Cell {
    protected override func Build() Blob {
        shape.Position = PositionType.Absolute
        shape.Left = Length.Px(20)
        shape.Top = Length.Px(20)
        shape.Width = Length.Px(60)
        shape.Height = Length.Px(60)
        return Container{
            Width: Length.Percent(100), Height: Length.Percent(100), BackgroundColor: Color.White,
            Children: []Blob{ shape }
        }
    }
}

internal shared class BehaviorHeadlessSuite {
    private var fontRegistered bool

    internal func Register(runner TestRunner) {
        runner.Add("Headless", "FindClickTypeAndCapture", () -> TestUse(), false)
        runner.Add("Headless", "ClicksAndPicturesFollowScale", () -> TestScale(), false)
        runner.Add("Headless", "FailedStartReleasesTheWindow", () -> TestFailedStart(), false)
        runner.Add("Headless", "StrokeWidthIsInPixelsForEveryPath", () -> TestStrokeWidth(), false)
        runner.Add("Headless", "EveryCaptureShowsTheCurrentPicture", () -> TestSecondCapture(), false)
        RegisterShapes(runner)
    }

    /// Adds the shape tests that must pass on both renderers.
    internal func RegisterShapes(runner TestRunner) {
        runner.Add("Headless", "RoundedCornerLeavesNoStrayPixel", () -> TestRoundedCorner(), false)
        runner.Add("Headless", "InsetShapeShadowStaysInsideTheShape", () -> TestInsetShadow(), false)
        runner.Add("Headless", "RoundedShapesMatchAContainer", () -> TestRoundedShapes(), false)
    }

    private func Open(cell Cell, width int32 = 200, height int32 = 160, scale float64 = 1.0) HeadlessWindowHost {
        if !fontRegistered {
            FontSource.FromPath("HeadlessFont", TestPaths.Asset("VendSans-VariableFont_wght.ttf")).Register()
            fontRegistered = true
        }
        return HeadlessWindowHost(cell, width, height, scale)
    }

    private func Corner(capture WindowCapture) (uint8, uint8, uint8) {
        let last = capture.Pixels.Length - 4
        return (capture.Pixels[last], capture.Pixels[last + 1], capture.Pixels[last + 2])
    }

    private func TestUse() {
        let cell = HeadlessCell{}
        using let host = Open(cell)
        Check.Equal((uint8(200), uint8(0), uint8(0)), Corner(host.Capture()), "Before the click")

        host.Click(AccessibilityRole.TextInput, "Name")
        host.TypeText("Ada")
        host.Click(AccessibilityRole.Button, "Greet")
        Check.Equal(1, cell.Clicks)
        Check.NotNull(host.Find(AccessibilityRole.Text, "Hello, Ada"), "Text is found by its content")
        Check.Equal("Ada", Check.NotNull(host.Find(AccessibilityRole.TextInput)).Value)
        Check.Equal((uint8(0), uint8(0), uint8(200)), Corner(host.Capture()), "After the click")

        Check.Null(host.Find(AccessibilityRole.Button, "Missing"))
        let missing = Check.Throws[InvalidOperationException](() -> host.Click(AccessibilityRole.Button, "Missing"))
        Check.Contains("Button 'Greet'", missing.Message)
        Check.Throws[InvalidOperationException](() -> { let _ = host.Find(AccessibilityRole.Button, "Same") })
        Check.Throws[InvalidOperationException](() -> host.Click(AccessibilityRole.Button, "Clipped"))
        Check.Throws[InvalidOperationException](() -> host.TypeText("no field has focus"))
        Check.Equal(1, cell.Clicks)
    }

    private func TestSecondCapture() {
        var color = Color.Rgb(200, 0, 0)
        let cell = NavTestCell(() -> Container(Container(
            Container{ Width: 10, Height: 10 }, Container{ Width: 10, Height: 10 }){
            .Width: 100, .Height: 100, .BackgroundColor: color }))
        using let host = Open(cell, 100, 100)
        Check.Equal(color, Pixel(host.Capture(), 50, 50), "First picture")
        color = Color.Rgb(0, 0, 200)
        cell.Refresh()
        host.RenderFrame()
        Check.Equal(color, Pixel(host.Capture(), 50, 50), "Picture after a change")
    }

    private func TestScale() {
        let cell = HeadlessCell{}
        using let host = Open(cell, 300, 300, 1.5)
        Check.NotNull(host.Window).UiScale = 2.0
        host.RenderFrame()
        host.Click(AccessibilityRole.Button, "Greet")
        Check.Equal(1, cell.Clicks, "The click lands on the button under UiScale")

        let capture = host.Capture()
        Check.Equal((450, 450), (capture.Width, capture.Height))
        Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Open(HeadlessCell{}, 0) })
        Check.Throws[ArgumentOutOfRangeException](() -> { let _ = Open(HeadlessCell{}, 10, 10, Double.NaN) })
    }

    internal func Pixel(capture WindowCapture, x int32, y int32) Color {
        let i = (y * capture.Width + x) * 4
        return Color.Rgb(capture.Pixels[i], capture.Pixels[i + 1], capture.Pixels[i + 2])
    }

    private func TestStrokeWidth() {
        for size in []float64{ 1, 100 } {
            let middle = size / 2
            let cell = StrokedPathCell(VectorPath.Rect(size, size),
                VectorPath.Parse("M 0 $middle H $size", size, size))
            using let host = Open(cell)
            let capture = host.Capture()
            for left in []int32{ 10, 100 } {
                for i in 0 ... 4 {
                    Check.Equal(StrokedPathCell.Line, Pixel(capture, left + i, 30), "Left stroke")
                    Check.Equal(StrokedPathCell.Line, Pixel(capture, left + 59 - i, 30), "Right stroke")
                    Check.Equal(StrokedPathCell.Line, Pixel(capture, left + 30, 10 + i), "Top stroke")
                    Check.Equal(StrokedPathCell.Line, Pixel(capture, left + 30, 49 - i), "Bottom stroke")
                }
                Check.Equal(StrokedPathCell.Fill, Pixel(capture, left + 5, 30), "Fill beside the stroke")
                Check.Equal(StrokedPathCell.Fill, Pixel(capture, left + 30, 15), "Fill under the stroke")
                Check.Equal(Color.White, Pixel(capture, left - 2, 30), "Nothing outside the box")
            }

            for x in []float64{ 40, 130 } {
                cell.Clicks = 0
                for y in []float64{ 111, 116 } {
                    host.Input.PointerPress(1L, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 1.0F)
                    host.Input.PointerRelease(1L, PointerDevice.Mouse, x, y, PointerButton.Primary, KeyModifiers.None, 0.0F)
                    host.RenderFrame()
                }
                Check.Equal(1, cell.Clicks, "Only the click on the stroke counts")
            }
        }
    }

    // Renders 100x100 on the renderer the test run selected. HeadlessWindowHost always draws on the CPU.
    internal func Render(cell Cell) WindowCapture {
        using let session = Check.NotNull(OffscreenRenderSession.Create())
        Check.Equal(Application.Renderer == RendererPreference.Software, RendererSelection.Software)
        let task = session.RenderAsync(cell, OffscreenRenderOptions(LayoutSize(100, 100), 1.0, Color.White))
        while !task.IsCompleted {
            session.Service()
            Thread.Yield()
        }
        return Check.NotNull(task.GetAwaiter().GetResult())
    }

    private func TestRoundedCorner() {
        // The path's edges run through pixel centers, where a stray pixel used to appear.
        let path = VectorPath.Parse("M 10.5 0.5 H 40.5 Q 50.5 0.5 50.5 10.5 V 40.5 Q 50.5 50.5 40.5 50.5 H 10.5 Q 0.5 50.5 0.5 40.5 V 10.5 Q 0.5 0.5 10.5 0.5 Z")
        for clip in []bool{ false, true } {
            let capture = Render(ShapeCell(Shape((p Painter, size LayoutSize) -> {
                p.Fill = Paint(Color.Black)
                if clip {
                    using let clipped = p.Clip(path)
                    p.Rect(0, 0, size.Width, size.Height)
                } else { p.Path(path) }
            })))
            for x in []int32{ 20, 70 } {
                for y in []int32{ 20, 70 } { Check.Equal(Color.White, Pixel(capture, x, y), "Corner ($x, $y), clip $clip") }
            }
            Check.Equal(Color.Black, Pixel(capture, 45, 45), "Middle")
            Check.NotEqual(Color.White, Pixel(capture, 45, 70), "Bottom edge")
            Check.NotEqual(Color.White, Pixel(capture, 70, 45), "Right edge")
        }
    }

    private func TestInsetShadow() {
        for stroke in []int32{ 0, 4 } {
            let shape = Shape(VectorPath.Rect(60, 60), Paint(StrokedPathCell.Fill))
            if stroke > 0 { shape.Stroke = Stroke.Solid(Paint(StrokedPathCell.Line), float64(stroke)) }
            shape.BoxShadows = []BoxShadow{ BoxShadow(10, 0, 0, Color.Black, 0, true) }
            let capture = Render(ShapeCell(shape))
            Check.Equal(Color.White, Pixel(capture, 18, 50), "Left of the shape")
            if stroke > 0 { Check.Equal(StrokedPathCell.Line, Pixel(capture, 22, 50), "Stroke over the shadow") }
            Check.Equal(Color.Black, Pixel(capture, 20 + stroke + 1, 50), "Shadow starts at the inner edge")
            Check.Equal(Color.Black, Pixel(capture, 20 + stroke + 8, 50), "Shadow is as wide as its offset")
            Check.Equal(StrokedPathCell.Fill, Pixel(capture, 20 + stroke + 11, 50), "Fill beside the shadow")
            Check.Equal(StrokedPathCell.Fill, Pixel(capture, 74, 50), "Fill at the other edge")
            Check.Equal(Color.White, Pixel(capture, 82, 50), "Right of the shape")
        }
    }

    private func TestRoundedShapes() {
        let repeated = Shape.FromPath("M 0 0 H 80 H 80 V 40 H 0 Z", 80, 40)
        repeated.CornerRadius = 12
        let cases = [](Shape, float64, float64){
            (Shape.Capsule(), 40, 20), (Shape.Rect(24), 60, 24), (Shape.Rect(50), 40, 20), (repeated, 40, 12),
        }
        for (shape, height, radius) in cases {
            shape.Fill = Paint(Color.Black)
            let blobs = []Element{ shape, Container{ BorderRadius: radius, BackgroundColor: Color.Black } }
            let captures = [2]WindowCapture
            for i in 0 ... 2 {
                blobs[i].Width = Length.Px(80)
                blobs[i].Height = Length.Px(height)
                let blob = blobs[i]
                captures[i] = Render(LambdaCell(() -> Row{ Padding: 10, BackgroundColor: Color.White, Children: []Blob{ blob } }))
            }
            var worst = 0
            for i in 0 ... captures[0].Pixels.Length {
                worst = Math.Max(worst, Math.Abs(int32(captures[0].Pixels[i]) - int32(captures[1].Pixels[i])))
            }
            Check.True(worst <= 40, "Radius $radius on 80x$height differs from a Container by $worst")
        }
    }

    private func TestFailedStart() {
        Check.Throws[NotSupportedException](() -> { let _ = Open(BrokenCell{}) })

        // Live windows must share a thread, so a window that stayed open would fail this one.
        var error Exception? = nil
        let thread = Thread(() -> {
            try { using let _ = Open(HeadlessCell{}) } catch (e Exception) { error = e }
        })
        thread.Start()
        thread.Join()
        Check.Null(error)
    }
}

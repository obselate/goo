Imports System.Threading

Module Painting
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Green As Color = Color.Rgb(0, 255, 0), Blue As Color = Color.Rgb(0, 0, 255)

    ' The colors at points of a drawing of 100 by 100 units.
    Private Function Drawn(draw As Action(Of Painter), ParamArray points As Integer()) As String
        Return Colors(Function() New Shape(Sub(painter, size) draw(painter)) With {.Width = 100, .Height = 100}, points)
    End Function

    ' The colors at points of a shape of 100 by 100 units.
    Private Function Shaped(make As Func(Of Shape), ParamArray points As Integer()) As String
        Return Colors(
            Function()
                Dim figure = make()
                figure.Width = 100
                figure.Height = 100
                Return figure
            End Function, points)
    End Function

    ' The colors at points of a box of 60 units at 20, 20.
    Private Function Boxed(make As Func(Of Container), ParamArray points As Integer()) As String
        Return Colors(
            Function()
                Dim child = make()
                child.Position = PositionType.Absolute
                child.Left = 20
                child.Top = 20
                child.Width = 60
                child.Height = 60
                Return child
            End Function, points)
    End Function

    ' Writes red as x and white as a point.
    Private Function Marks(colors As String) As String
        Return colors.Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("shape-fill-and-stroke", Function() Shaped(Function() New Shape With {.Path = VectorPath.Rect(10, 10), .Fill = Red, .Stroke = New Stroke(Blue, 10), .Fit = ContentFit.Fill}, 50, 50, 5, 50, 50, 95, 15, 50)),
        ("shape-without-paint", Function() Shaped(Function() New Shape With {.Path = VectorPath.Circle()}, 50, 50)),
        ("shape-fit", Function() String.Join(" | ", {ContentFit.Fill, ContentFit.Contain, ContentFit.Cover}.Select(Function(fit) Shaped(Function() New Shape With {.Path = VectorPath.Rect(40, 20), .Fill = Red, .Fit = fit}, 50, 50, 50, 5, 5, 50)))),
        ("shape-corners", Function() Shaped(Function() New Shape With {.Path = VectorPath.Rect(), .Fill = Red, .Fit = ContentFit.Fill, .CornerRadius = 40}, 3, 3, 50, 50)),
        ("shape-fill-rule", Function()
            Dim hole = Function(rule As FillRule) Shaped(Function() New Shape With {.Path = VectorPath.Parse("M0 0 H100 V100 H0 Z M30 30 H70 V70 H30 Z"), .Fill = Red, .FillRule = rule}, 50, 50, 10, 10)
            Return Join(hole(FillRule.EvenOdd), hole(FillRule.NonZero))
        End Function),
        ("shape-part-of-the-stroke", Function() Shaped(Function() New Shape With {.Path = VectorPath.Parse("M0 50 H100", 100, 100), .Stroke = New Stroke(Red, 10), .StrokeStart = 0.25, .StrokeEnd = 0.75}, 10, 50, 50, 50, 90, 50)),
        ("shape-stroke-under-a-transform", Function()
            Dim line = Function(effect As VectorEffect) Shaped(Function() New Shape With {.Path = VectorPath.Parse("M20 50 H80", 100, 100), .Stroke = New Stroke(Red, 10, vectorEffect:=effect), .Transform = Transform.Scaling(2)}, 50, 50, 50, 42, 50, 58)
            Return Join(line(VectorEffect.None), line(VectorEffect.NonScalingStroke))
        End Function),
        ("ready-made-shapes", Function() String.Join(" ", New Func(Of Shape)() {
            AddressOf Shape.Circle, Function() Shape.Rect(), AddressOf Shape.Capsule, Function() Shape.Ring(), Function() Shape.Pie(0, 90), Function() Shape.Polygon(6), Function() Shape.Star(5),
            AddressOf Shape.Triangle, Function() Shape.Arrow(), Function() Shape.FromPath("M0 0 H10 V10 H0 Z"), Function() Shape.FromPath("M0 0 H10 V10 H0 Z", 20, 20)
        }.Select(Function(make) Marks(Shaped(
            Function()
                Dim figure = make()
                figure.Fill = Red
                Return figure
            End Function, 50, 50, 5, 5, 72, 58))))),
        ("ready-made-lines", Function() String.Join(" ", New Func(Of Shape)() {
            Function() Shape.Line(New Point(0, 0), New Point(10, 10)), Function() Shape.Line(New Point(0, 5), New Point(10, 5)), Function() Shape.Arc(0, 180)
        }.Select(Function(make) Marks(Shaped(
            Function()
                Dim figure = make()
                figure.Stroke = New Stroke(Red, 10)
                Return figure
            End Function, 50, 47, 20, 20, 50, 95))))),
        ("draw-members", Function() Colors(Function() New Shape(Sub(painter, size) painter.Rect(0, 0, size.Width / 2, size.Height)) With {.Width = 100, .Height = 100, .Fill = Red}, 25, 50, 75, 50)),
        ("draw-in-the-padding", Function()
            Dim draw = Sub(painter As Painter, size As LayoutSize)
                painter.Fill = Red
                painter.Rect(0, 0, size.Width, size.Height)
            End Sub
            Return Colors(Function() New Shape(draw) With {.Width = 100, .Height = 100, .Padding = 20}, 10, 10, 25, 25, 90, 50)
        End Function),
        ("draw-shapes", Function() String.Join(" ", New Action(Of Painter)() {
            Sub(p) p.Rect(10, 10, 80, 80), Sub(p) p.Rect(New ElementRect(10, 10, 80, 80), 40), Sub(p) p.Circle(50, 50, 40), Sub(p) p.Circle(New Point(50, 50), 40), Sub(p) p.Ellipse(New Point(50, 50), 45, 10), Sub(p) p.Capsule(0, 40, 100, 20),
            Sub(p) p.Ring(New Point(50, 50), 45, 20), Sub(p) p.Pie(New Point(50, 50), 45, 0, 90), Sub(p) p.Polygon(New Point(50, 50), 45, 4), Sub(p) p.Star(New Point(50, 50), 45, 10, 4), Sub(p) p.Triangle(New Point(0, 0), New Point(100, 0), New Point(0, 100)),
            Sub(p) p.Path(VectorPath.Rect(50, 50)), Sub(p) p.Path(VectorPath.Rect(), New ElementRect(40, 40, 60, 60)), Sub(p) p.FillRects({New ElementRect(0, 0, 20, 20), New ElementRect(80, 80, 20, 20)}, Red), Sub(p) p.FillCircles({New Point(50, 50)}, 10, Red)
        }.Select(Function(draw) Marks(Drawn(
            Sub(p)
                p.Fill = Red
                draw(p)
            End Sub, 50, 50, 15, 15, 50, 85, 85, 85))))),
        ("draw-lines", Function() String.Join(" ", New Action(Of Painter)() {
            Sub(p) p.Line(0, 50, 100, 50), Sub(p) p.Line(New Point(0, 0), New Point(100, 100)), Sub(p) p.Polyline({New Point(0, 50), New Point(100, 50), New Point(100, 85)}),
            Sub(p) p.Polyline({New Point(0, 0), New Point(100, 0), New Point(100, 100)}, closed:=True), Sub(p) p.LineSmooth({New Point(0, 50), New Point(50, 50), New Point(100, 50)}),
            Sub(p) p.Bezier(New Point(0, 50), New Point(30, 50), New Point(60, 50), New Point(100, 50)), Sub(p) p.Quadratic(New Point(0, 50), New Point(50, 50), New Point(100, 50)), Sub(p) p.Arc(New Point(50, 50), 35, 0, 180), Sub(p) p.Arrow(New Point(0, 50), New Point(100, 50)),
            Sub(p)
                p.MoveTo(0, 50)
                p.LineTo(100, 50)
                p.LineTo(100, 85)
                p.LineTo(0, 85)
                p.ClosePath()
            End Sub,
            Sub(p)
                p.MoveTo(New Point(0, 50))
                p.CubicTo(30, 50, 60, 50, 100, 50)
            End Sub,
            Sub(p)
                p.MoveTo(0, 50)
                p.QuadraticTo(50, 50, 100, 50)
            End Sub,
            Sub(p)
                p.MoveTo(15, 50)
                p.ArcTo(35, 35, 0, False, False, 85, 50)
            End Sub
        }.Select(Function(draw) Marks(Drawn(
            Sub(p)
                p.Stroke = New Stroke(Red, 10)
                draw(p)
            End Sub, 50, 50, 15, 15, 50, 85, 85, 85))))),
        ("draw-marks", Function() String.Join(" ", New Action(Of Painter)() {Sub(p) p.Cross(New ElementRect(0, 0, 100, 100)), Sub(p) p.Tick(New ElementRect(0, 0, 100, 100))}.Select(Function(draw) Marks(Drawn(
            Sub(p)
                p.Stroke = New Stroke(Red, 10)
                draw(p)
            End Sub, 50, 50, 25, 25, 75, 25, 42, 74))))),
        ("draw-without-paint", Function() Drawn(Sub(p) p.Rect(0, 0, 100, 100), 50, 50)),
        ("draw-clip", Function() Drawn(
            Sub(p)
                p.Fill = Red
                Using p.Clip(New ElementRect(0, 0, 50, 50))
                    p.Rect(0, 0, 100, 100)
                End Using
                p.Fill = Blue
                Using p.Clip(VectorPath.Rect(50, 50))
                    p.Rect(0, 0, 20, 20)
                End Using
                p.Rect(90, 90, 10, 10)
            End Sub, 10, 10, 40, 40, 60, 60, 95, 95)),
        ("draw-transform", Function() Drawn(
            Sub(p)
                p.Fill = Red
                Using p.Transform(Transform.Translation(50, 0))
                    p.Rect(0, 0, 20, 20)
                End Using
                Using p.Transform(Transform.Scaling(2), New Point(50, 50))
                    p.Rect(40, 40, 20, 20)
                End Using
                Using p.Transform(Transform.Rotation(90), New Point(50, 50))
                    p.Rect(0, 0, 10, 10)
                End Using
                p.Rect(0, 90, 10, 10)
            End Sub, 60, 10, 32, 32, 95, 5, 5, 95, 5, 5)),
        ("draw-opacity", Function()
            Dim gray = Drawn(
                Sub(p)
                    p.Fill = Color.Black
                    p.Opacity = 0.5
                    p.Rect(0, 0, 100, 100)
                End Sub, 50, 50)
            Return If(gray = "808080" OrElse gray = "7f7f7f", "half", "wrong")
        End Function),
        ("draw-text-and-pictures", Function()
            Dim size As LayoutSize
            Dim points = Drawn(
                Sub(p)
                    size = p.MeasureText("wide", New Style With {.FontFamily = "Test", .FontSize = 20})
                    p.Image(Fill(Red), New ElementRect(50, 50, 50, 50))
                    p.Text("█", New Point(0, 0), New Style With {.FontFamily = "Test", .FontSize = 20})
                End Sub, 75, 75, 25, 75)
            Return Join(size.Width > 30, size.Height > 15, points)
        End Function),
        ("draw-bad-numbers", Function()
            Dim errors = ""
            Dim color = Drawn(
                Sub(p)
                    p.Fill = Red
                    errors = Join(ErrorOf(Sub() p.Circle(50, 50, -50)), ErrorOf(Sub() p.Rect(0, 0, 0, 5)), ErrorOf(Sub() p.Rect(50, 50, -50, -50)), ErrorOf(Sub() p.Rect(0, 0, Double.NaN, 1)), ErrorOf(Sub() p.Rect(0, 0, 9, 9, -1)))
                End Sub, 25, 25)
            Return Join(errors, color)
        End Function),
        ("draw-only-when-needed", Function()
            Dim draws = 0
            Dim draw = Sub(painter As Painter, size As LayoutSize) draws += 1
            Dim shade = New State(Of Color)(Red)
            Dim host = Show(Function() New Container(New Shape(draw) With {.Width = 10, .Height = 10}, Cell.Scope(Function() New Container With {.Width = 10, .Height = 10, .BackgroundColor = shade.Value})))
            host.Capture()
            Dim first = draws
            shade.Value = Blue
            host.RenderFrame()
            host.Capture()
            Return Join(first, draws)
        End Function),
        ("border-sides", Function() Boxed(Function() New Container With {.BorderWidth = 10, .BorderColor = New Edges(Of Color)(Red, Green, Blue, Color.Black)}, 50, 25, 75, 50, 50, 75, 25, 50, 50, 50)),
        ("border-start-and-end", Function() Boxed(Function() New Container With {.BorderStartWidth = 10, .BorderStartColor = Red, .BorderEndWidth = 10, .BorderEndColor = Blue, .Direction = Direction.RightToLeft}, 25, 50, 75, 50, 50, 25)),
        ("border-dashes", Function()
            Dim make = Function() New Container With {.BorderWidth = 10, .BorderColor = Red, .BorderStyle = BorderStyle.Dashed}
            Dim topEdge = Enumerable.Range(20, 60).SelectMany(Function(x) {x, 25}).ToArray()
            Return If(Boxed(make, 50, 50).Length = 6 AndAlso Boxed(make, topEdge).Contains("ffffff"), "gaps", "solid")
        End Function),
        ("border-hides-the-content-below", Function() Boxed(Function() New Container With {.BackgroundColor = Red, .BorderWidth = 10, .BorderColor = Blue, .BorderRadius = 30}, 22, 22, 25, 50, 50, 50)),
        ("outline", Function() Boxed(Function() New Container With {.OutlineWidth = 4, .OutlineColor = Red, .OutlineOffset = 5}, 13, 50, 18, 50, 25, 50)),
        ("shadow", Function() Boxed(Function() New Container With {.BackgroundColor = Red, .BoxShadow = New BoxShadow(10, 0, 0, Blue, 2)}, 50, 50, 85, 50, 95, 50, 85, 19)),
        ("shadow-inside", Function() Boxed(Function() New Container With {.BackgroundColor = Red, .BoxShadow = New BoxShadow(10, 0, 0, Blue, inset:=True)}, 25, 50, 50, 50, 15, 50)),
        ("shadows-in-order", Function() Boxed(Function() New Container With {.BoxShadows = {New BoxShadow(60, 0, 0, Red), New BoxShadow(70, 0, 0, Blue)}}, 85, 50, 145, 50)),
        ("gradient-direction", Function() String.Join(" ", {0, 90, 180, 270}.Select(Function(angle) Boxed(Function() New Container With {.BackgroundGradient = New LinearGradient(angle, New GradientStop(0.5, Red), New GradientStop(0.5, Blue))}, 22, 50, 50, 22)))),
        ("gradient-stops", Function() Boxed(Function() New Container With {.BackgroundGradient = New LinearGradient(180, New GradientStop(0.5, Red), New GradientStop(0.5, Blue))}, 50, 45, 50, 55)),
        ("gradient-with-a-large-angle", Function() Boxed(Function() New Container With {.BackgroundGradient = New LinearGradient(2.0E+38, Red, Red)}, 50, 50)),
        ("gradient-from-the-center", Function() Boxed(Function() New Container With {.BackgroundGradient = New RadialGradient(0.5, 0.5, 0.5, New GradientStop(0.5, Red), New GradientStop(0.5, Blue))}, 50, 50, 50, 25, 21, 21)),
        ("opacity-of-a-group", Function()
            Dim both = Boxed(Function() New Container With {.Opacity = 0.5, .BackgroundColor = Color.Black, .Children = {New Container With {.Width = 30, .Height = 30, .BackgroundColor = Color.Black}}}, 25, 25, 70, 70).Split(" "c)
            Return Join(both(0) = both(1), both(0) <> "000000")
        End Function),
        ("blend-modes", Function() String.Join(" ", [Enum].GetValues(Of BlendMode)().Select(
            Function(mode) $"{mode}:{Colors(Function() New Container(
                New Container With {.Position = PositionType.Absolute, .Inset = 0, .BackgroundColor = Color.Rgb(200, 100, 50)},
                New Container With {.Position = PositionType.Absolute, .Inset = 0, .BackgroundColor = Color.Rgb(50, 100, 200), .BlendMode = mode}) With {.Width = 50, .Height = 50}, 25, 25)}"))),
        ("clip-path", Function() Boxed(Function() New Container With {.BackgroundColor = Red, .ClipPath = VectorPath.Parse("M0 0 H10 V10 Z", 10, 10), .ClipPathFit = ContentFit.Fill}, 70, 30, 30, 70)),
        ("clip-of-rounded-corners", Function() Boxed(Function() New Container With {.BorderRadius = 30, .Overflow = Overflow.Hidden, .Children = {New Container With {.Width = 60, .Height = 60, .BackgroundColor = Red}}}, 22, 22, 50, 50)),
        ("clip-of-a-rotated-box", Function() Boxed(Function() New Container With {.Overflow = Overflow.Hidden, .Transform = Transform.Rotation(45), .Children = {New Container With {.Width = 200, .Height = 200, .FlexShrink = 0, .BackgroundColor = Red}}}, 50, 50, 22, 22, 50, 12)),
        ("transform-order", Function() Boxed(Function() New Container With {.BackgroundColor = Red, .Transform = New Transform(100, 0, 90, 1, 2, 1)}, 150, 50, 150, 2, 50, 50, 190, 50)),
        ("transform-origin", Function() Boxed(Function() New Container With {.BackgroundColor = Red, .Transform = Transform.Scaling(0.5), .TransformOriginX = 0, .TransformOriginY = 0}, 25, 25, 55, 55)),
        ("fade-at-the-edges", Function()
            Dim points = Boxed(Function() New Container With {.Overflow = Overflow.Hidden, .OverflowFade = Edges.Vertical(20), .Children = {New Container With {.Width = 60, .Height = 200, .FlexShrink = 0, .BackgroundColor = Color.Black}}}, 50, 50, 50, 78).Split(" "c)
            Return Join(points(0), points(1) <> "000000")
        End Function),
        ("backdrop-blur", Function()
            Dim edge = Colors(Function() New Container(
                New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 100, .BackgroundColor = Color.Black},
                New Container With {.Position = PositionType.Absolute, .Width = 100, .Height = 100, .BackdropBlur = 10}) With {.Width = 100, .Height = 100}, 47, 50, 53, 50).Split(" "c)
            Return Join(edge(0) <> "000000", edge(1) <> "ffffff")
        End Function),
        ("pixel-edges-are-sharp", Function()
            Dim host = Show(New Page(Function() New Container(New Container With {.Position = PositionType.Absolute, .Left = 10.3, .Top = 10.3, .Width = 20, .Height = 20, .BorderWidth = 1, .BorderColor = Color.Black}) With {
                .Width = 100, .Height = 100, .BackgroundColor = Color.White}), 100, 100, 1.5)
            Dim picture = host.Capture()
            Return String.Join(" ", Enumerable.Range(0, 60).Select(Function(y) Pixel(picture, 30, y)).Distinct().Order())
        End Function),
        ("capture-formats", Function()
            Dim picture = Show(New Page(Function() New Container With {.Flex = 1, .BackgroundColor = Red}), 20, 10, 2).Capture()
            Dim copy = ImageSource.FromBytes(picture.EncodePng())
            Return Join(picture.Width, picture.Height, picture.RowBytes, picture.Pixels.Length, copy.Width, copy.Height, picture.ToImageSource().Width, picture.IsDegraded)
        End Function),
        ("offscreen-render", Function()
            Using session = OffscreenRenderSession.Create()
                Dim render = Function(options As OffscreenRenderOptions, build As Func(Of Blob))
                    Dim work = session.RenderAsync(New Page(build), options)
                    SpinWait.SpinUntil(
                        Function()
                            session.Service()
                            Return work.IsCompleted
                        End Function, 5000)
                    Return work.Result
                End Function
                Dim small = render(New OffscreenRenderOptions(New LayoutSize(20, 10), 2), Function() New Container With {.Width = 10, .Height = 10, .BackgroundColor = Red})
                Dim filled = render(OffscreenRenderOptions.FromPixels(30, 30, background:=Blue), Function() New Container())
                Return Join(small.Width, small.Height, Pixel(small, 5, 5), small.Pixels.Last(), filled.Width, Pixel(filled, 15, 15), session.RenderingDevice.Kind)
            End Using
        End Function),
        ("offscreen-error", Function()
            Using session = OffscreenRenderSession.Create()
                Dim build = Function() As Blob
                    Throw New FormatException()
                End Function
                Dim work = session.RenderAsync(New Page(build), New OffscreenRenderOptions(New LayoutSize(20, 10)))
                SpinWait.SpinUntil(
                    Function()
                        session.Service()
                        Return work.IsCompleted
                    End Function, 5000)
                Return If(work.Exception?.InnerException?.GetType().Name, "None")
            End Using
        End Function)
    }
End Module

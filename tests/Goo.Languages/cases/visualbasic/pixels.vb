' Colors of single points in drawings that need more than a plain box.
Module Pixels
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Blue As Color = Color.Rgb(0, 0, 255)

    Private Function Boxed(change As Action(Of Container), ParamArray points As Integer()) As String
        Return Colors(
            Function()
                Dim box = New Container With {.Position = PositionType.Absolute, .Left = 20, .Top = 20, .Width = 60, .Height = 60}
                change(box)
                Return box
            End Function, points)
    End Function

    Private Function Drawn(draw As Action(Of Painter), ParamArray points As Integer()) As String
        Return Colors(Function() New Shape(Sub(painter, size) draw(painter)) With {.Width = 100, .Height = 100}, points)
    End Function

    Private Sub Line(p As Painter, x1 As Double, y1 As Double, x2 As Double, y2 As Double, stroke As Stroke)
        p.Stroke = stroke
        p.Line(x1, y1, x2, y2)
        p.Stroke = Nothing
    End Sub

    ' The number of dark points on a line of the picture.
    Private Function Dark(build As Func(Of Blob), width As Integer, y As Integer) As Integer
        Dim picture = Show(Function() New Container(build()) With {.BackgroundColor = Color.White, .AlignItems = AlignItems.Start}, 200, 200).Capture()
        Return Enumerable.Range(0, width).Count(Function(x) Convert.ToInt32(Pixel(picture, x, y).Substring(0, 2), 16) < 128)
    End Function

    ' The buttons that a click at each point reaches.
    Private Function Hits(build As Func(Of Action, Blob), ParamArray points As Integer()) As String
        Dim count = 0
        Dim host = Show(Function() New Container(build(Sub() count += 1)) With {.Width = 400, .Height = 300, .AlignItems = AlignItems.Start})
        Return String.Join(" ", points.Chunk(2).Select(
            Function(p)
                Dim before = count
                Click(host, p(0), p(1))
                Return If(count > before, "hit", "miss")
            End Function))
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("dashed-line", Function() Drawn(
            Sub(p)
                Line(p, 10, 20, 90, 20, New Stroke(Red, 10, dashes:={20, 10}))
                Line(p, 10, 50, 90, 50, New Stroke(Red, 10, StrokeCap.Round, dashes:={10, 20}))
                Line(p, 10, 80, 90, 80, New Stroke(Red, 10, StrokeCap.Square, dashes:={10, 20}, dashOffset:=10))
            End Sub, 20, 20, 35, 20, 50, 20, 15, 50, 23, 50, 30, 50, 6, 50, 15, 80, 30, 80, 50, 80, 65, 80)),
        ("dashed-line-with-odd-and-empty-parts", Function()
            Dim points = Drawn(
                Sub(p)
                    Line(p, 0, 20, 100, 20, New Stroke(Red, 10, dashes:={10}))
                    Line(p, 0, 50, 100, 50, New Stroke(Red, 10, dashes:={10, 20, 30}))
                    Line(p, 0, 80, 100, 80, New Stroke(Red, 10, StrokeCap.Round, dashes:={0, 20}))
                End Sub, 5, 20, 15, 20, 25, 20, 5, 50, 20, 50, 45, 50, 65, 50, 80, 50, 1, 80, 10, 80, 20, 80)
            Return Join(points, ErrorOf(Function() New Stroke(Red, 1, dashes:={-1})), ErrorOf(Function() New Stroke(Red, 1, dashes:={Double.NaN})))
        End Function),
        ("dashed-curve", Function()
            Dim count = Function(dashes As Double()) Dark(Function() New Shape(
                Sub(p, size)
                    p.Stroke = New Stroke(Color.Black, 10, dashes:=dashes)
                    p.Circle(100, 100, 80)
                End Sub) With {.Width = 200, .Height = 200}, 200, 22)
            Return Join(count({1000}) > count({5, 5}), count({5, 5}) > 0)
        End Function),
        ("corners-of-a-line", Function()
            Dim corner = Function(join As StrokeJoin, limit As Double) Drawn(
                Sub(p)
                    p.Stroke = New Stroke(Red, 16, StrokeCap.Butt, join, limit)
                    p.Path(VectorPath.Parse("M20 80L50 20L80 80"))
                End Sub, 50, 8, 50, 13, 50, 20)
            Return Join(corner(StrokeJoin.Miter, 4), corner(StrokeJoin.Miter, 1), corner(StrokeJoin.Round, 4), corner(StrokeJoin.Bevel, 4))
        End Function),
        ("line-with-a-fixed-width", Function() Drawn(
            Sub(p)
                Using p.Transform(Transform.Scaling(4, 4))
                    Line(p, 2, 5, 20, 5, New Stroke(Red, 4, vectorEffect:=VectorEffect.NonScalingStroke))
                    Line(p, 2, 15, 20, 15, New Stroke(Red, 4))
                End Using
            End Sub, 40, 20, 40, 25, 40, 60, 40, 66)),
        ("closed-and-open-curves", Function() Drawn(
            Sub(p)
                p.Fill = Red
                p.Stroke = New Stroke(Blue, 6)
                p.Path(VectorPath.Parse("M20 20C20 60 80 60 80 20Z M20 80Q50 40 80 80"))
            End Sub, 50, 40, 50, 20, 50, 60, 50, 75, 50, 90)),
        ("click-on-a-drawing", Function() Hits(Function(click) New Shape(
            Sub(p, size)
                p.Fill = Red
                p.Circle(50, 50, 40)
            End Sub) With {.Width = 100, .Height = 100, .OnClick = click}, 50, 50, 2, 2, 98, 50, 85, 50)),
        ("click-on-a-moved-and-cut-drawing", Function() Hits(Function(click) New Shape(
            Sub(p, size)
                p.Fill = Red
                Using p.Transform(Transform.Translation(50, 0))
                    p.Rect(0, 0, 20, 20)
                End Using
                Using p.Clip(New ElementRect(0, 50, 20, 20))
                    p.Rect(0, 40, 100, 60)
                End Using
                Line(p, 50, 90, 90, 90, New Stroke(Red, 8))
                p.Ellipse(New Point(80, 60), 15, 10)
            End Sub) With {.Width = 100, .Height = 100, .OnClick = click}, 60, 10, 10, 10, 10, 60, 10, 45, 50, 60, 70, 92, 70, 80, 80, 60, 66, 51)),
        ("click-on-a-ready-made-shape", Function() Hits(Function(click) New Container(New Container With {.Width = 40, .Height = 40}, New Container With {.Height = 10}, New Shape(VectorPath.Parse("M0 0L100 0L0 100Z")) With {.Width = 60, .Height = 60, .Fill = Red, .OnClick = click, .Stroke = New Stroke(Blue, 4)}) With {.AlignItems = AlignItems.Start}, 10, 60, 55, 105, 32, 82)),
        ("click-in-a-cut-out", Function() Hits(Function(click) New Container With {.Width = 100, .Height = 100, .OnClick = click, .ClipPath = VectorPath.Parse("M50 0L100 100L0 100Z"), .BackgroundColor = Red}, 50, 60, 5, 5, 95, 5, 95, 98)),
        ("click-in-round-corners", Function() Hits(Function(click) New Container(New Container With {.Width = 100, .Height = 100, .OnClick = click, .BackgroundColor = Red}) With {.Width = 100, .Height = 100, .BorderRadius = 50, .Overflow = Overflow.Hidden}, 50, 50, 3, 3, 97, 97, 50, 2)),
        ("click-under-many-boxes", Function()
            Dim log = ""
            Dim host = Show(Function() New Container(Enumerable.Range(0, 60).Select(Of Blob)(Function(i) New Container With {.Position = PositionType.Absolute, .Left = i * 5, .Top = i * 3, .Width = 40, .Height = 40, .Transform = Transform.Rotation(i * 6), .OnClick = Sub() log &= $"{i} "}).ToArray()))
            Click(host, 20, 20)
            Click(host, 200, 130)
            Click(host, 390, 10)
            Click(host, 315, 197)
            Return log
        End Function),
        ("dotted-border-with-round-corners", Function()
            Dim count = Function(style As BorderStyle, radius As Double) Dark(Function() New Container With {.Width = 150, .Height = 100, .BorderWidth = 8, .BorderColor = Color.Black, .BorderStyle = style, .BorderRadius = radius}, 150, 4)
            Dim between = Function(value As Integer, low As Integer, high As Integer) value > low AndAlso value < high
            Return Join(count(BorderStyle.Solid, 0), between(count(BorderStyle.Dotted, 0), 50, 110), between(count(BorderStyle.Dashed, 0), 70, 130), between(count(BorderStyle.Solid, 40), 95, 115), between(count(BorderStyle.Dotted, 40), 20, 70), between(count(BorderStyle.Dashed, 40), 30, 80))
        End Function),
        ("different-corners", Function() Boxed(
            Sub(box)
                box.BackgroundColor = Red
                box.BorderTopLeftRadius = 30
                box.BorderBottomRightRadius = 30
                box.BorderWidth = 4
                box.BorderColor = Blue
            End Sub, 22, 22, 78, 22, 22, 78, 78, 78, 50, 50, 50, 21, 30, 30)),
        ("shadow-with-different-corners", Function()
            Dim outside = Boxed(
                Sub(box)
                    box.BackgroundColor = Color.White
                    box.BorderTopLeftRadius = 30
                    box.BoxShadows = {New BoxShadow(0, 0, 0, Red, 10)}
                End Sub, 12, 12, 88, 12, 50, 12, 50, 50, 5, 50)
            Dim inside = Boxed(
                Sub(box)
                    box.BorderRadius = 30
                    box.BoxShadows = {New BoxShadow(0, 0, 0, Red, 10, True)}
                End Sub, 25, 50, 50, 50, 21, 21)
            Return Join(outside, inside)
        End Function),
        ("shadow-of-a-drawing", Function() Colors(Function() New Shape(VectorPath.Parse("M0 0L100 0L0 100Z")) With {.Margin = 30, .Width = 40, .Height = 40, .Fill = Red, .BoxShadows = {New BoxShadow(20, 20, 0, Blue)}}, 35, 35, 65, 65, 55, 55, 85, 85)),
        ("shadow-of-a-turned-box", Function() Boxed(
            Sub(box)
                box.BackgroundColor = Red
                box.Transform = Transform.Rotation(45)
                box.BoxShadows = {New BoxShadow(20, 0, 0, Blue)}
            End Sub, 50, 50, 50, 10, 60, 94, 22, 22)),
        ("outline-with-a-gap", Function()
            Dim outside = Boxed(
                Sub(box)
                    box.BackgroundColor = Red
                    box.OutlineWidth = 4
                    box.OutlineOffset = 6
                    box.OutlineColor = Blue
                    box.BorderRadius = 10
                End Sub, 50, 12, 50, 17, 50, 22, 11, 11)
            Dim inside = Boxed(
                Sub(box)
                    box.BackgroundColor = Red
                    box.OutlineWidth = 4
                    box.OutlineOffset = -10
                    box.OutlineColor = Blue
                End Sub, 50, 21, 50, 28, 50, 40)
            Return Join(outside, inside)
        End Function),
        ("group-that-is-half-seen", Function() Colors(Function() New Container(New Container With {.Width = 60, .Height = 60, .BackgroundColor = Red}, New Container With {.Position = PositionType.Absolute, .Left = 30, .Top = 30, .Width = 60, .Height = 60, .BackgroundColor = Blue}) With {.Width = 100, .Height = 100, .Opacity = 0.5, .BorderRadius = 20, .Overflow = Overflow.Hidden}, 20, 20, 45, 45, 80, 80, 95, 95, 1, 1)),
        ("group-in-a-group", Function() Colors(Function() New Container(New Container(New Container With {.Width = 50, .Height = 50, .BackgroundColor = Red}, New Container With {.Width = 50, .Height = 50, .MarginStart = -25, .BackgroundColor = Blue}) With {.FlexDirection = FlexDirection.Row, .Opacity = 0.5}, New Container With {.Height = 50, .BackgroundColor = Red}) With {.Width = 100, .Opacity = 0.5}, 10, 10, 40, 10, 10, 60)),
        ("scrolled-picture", Function()
            Dim area = New ElementHandle()
            Dim host = Show(Function() New Container(Enumerable.Range(0, 20).Select(Of Blob)(Function(i) New Container With {.Height = 50, .FlexShrink = 0, .BackgroundColor = If(i Mod 2 = 0, Red, Blue)}).ToArray()) With {.Handle = area, .Width = 100, .Height = 100, .Overflow = Overflow.Scroll, .Scrollbar = Scrollbar.Hidden}, 100, 100)
            Dim log = Pixel(host.Capture(), 50, 25)
            For Each y In {50, 75, 110, 0}
                area.JumpTo(y:=y)
                host.RenderFrame()
                Dim picture = host.Capture()
                log &= $" {Pixel(picture, 50, 5)}{Pixel(picture, 50, 95)}"
            Next
            Return log
        End Function),
        ("scrollbars-on-both-sides", Function()
            Dim picture = Show(Function() New Container(New Container With {.Width = 500, .Height = 500, .FlexShrink = 0, .BackgroundColor = Color.White}) With {.Width = 100, .Height = 100, .Overflow = Overflow.Scroll, .Scrollbar = New Scrollbar(Scrollbar.Always) With {.Thickness = 10, .ThumbColor = Red, .TrackColor = Blue}}, 100, 100).Capture()
            Return Join(Pixel(picture, 95, 10), Pixel(picture, 95, 80), Pixel(picture, 10, 95), Pixel(picture, 80, 95), Pixel(picture, 50, 50))
        End Function),
        ("picture-made-small-and-large", Function()
            Dim halves(64 * 64 * 4 - 1) As Byte
            For i = 0 To halves.Length - 1 Step 4
                halves(If(i \ 4 Mod 64 < 32, i, i + 2)) = 255
                halves(i + 3) = 255
            Next
            Using source = New ImageSource(64, 64, halves)
                Return Colors(Function() New Row(New Image(source) With {.Width = 8, .Height = 8}, New Image(source) With {.Width = 200, .Height = 200, .Fit = ContentFit.Fill}, New Image(source) With {.Width = 50, .Height = 50, .Transform = Transform.Rotation(180)}) With {.AlignItems = AlignItems.Start}, 1, 4, 6, 4, 30, 100, 180, 100, 215, 25, 250, 25)
            End Using
        End Function),
        ("picture-with-round-corners", Function() Colors(Function() New Image(Fill(Red)) With {.Width = 100, .Height = 100, .BorderRadius = 50, .Fit = ContentFit.Fill}, 50, 50, 3, 3, 97, 97)),
        ("many-parts-that-overlap", Function()
            Dim picture = Show(Function() New Container(Enumerable.Range(0, 100).Select(Of Blob)(Function(i) New Container With {.Position = PositionType.Absolute, .Left = i, .Top = i, .Width = 100, .Height = 100, .BackgroundColor = Color.Rgb(i * 2, 0, 255 - i * 2), .Opacity = If(i Mod 3 = 0, 0.5, 1)}).ToArray()) With {.BackgroundColor = Color.White}).Capture()
            Return Join(Pixel(picture, 5, 5), Pixel(picture, 150, 150), Pixel(picture, 198, 198), Pixel(picture, 100, 50))
        End Function),
        ("picture-after-small-changes", Function()
            Dim place = New State(Of Integer)(0)
            Dim host = Show(Function() New Container(New Container With {.Position = PositionType.Absolute, .Left = 10 + place.Value * 20, .Top = 10, .Width = 10, .Height = 10, .BackgroundColor = Red}) With {.BackgroundColor = Color.White}, 100, 100)
            Dim log = ""
            For i = 0 To 3
                place.Value = i
                host.RenderFrame()
                Dim picture = host.Capture()
                log &= String.Concat(Enumerable.Range(0, 4).Select(Function(at) If(Pixel(picture, 15 + at * 20, 15) = "ff0000", "x", "-"))) & " "
            Next
            Return log
        End Function),
        ("text-shadow-and-outline", Function()
            Dim count = Function(change As Action(Of Text), shade As String)
                Dim letter = New Text("M") With {.FontFamily = "Test", .FontSize = 80, .FontWeight = 900, .Color = Color.Black}
                change(letter)
                Dim picture = Show(Function() New Container(letter) With {.BackgroundColor = Color.White, .AlignItems = AlignItems.Start}, 150, 120).Capture()
                Return Enumerable.Range(0, 150 * 120).Count(Function(i) Pixel(picture, i Mod 150, i \ 150) = shade)
            End Function
            Dim outline = Sub(t As Text)
                t.TextStrokeWidth = 4
                t.TextStrokeColor = Blue
            End Sub
            Return Join(count(Sub(t) t.TextShadows = {New TextShadow(20, 0, 0, Red)}, "ff0000") > 200, count(outline, "0000ff") > 200, count(Sub(t) t.Color = Color.Transparent, "ffffff"))
        End Function),
        ("shader-options", Function()
            Dim shader = New Shader("Internal.backdrop_blur", GetType(Container).Assembly) With {.BackdropBlur = 4, .BackdropOutset = 2, .Playing = True}
            Dim first = Join(shader.SamplesBackdrop, shader.BackdropBlur, shader.BackdropOutset, shader.Playing)
            shader.Elapsed = TimeSpan.FromSeconds(3)
            shader.Playing = False
            Dim locked = ErrorOf(Sub() shader.SamplesBackdrop = False)
            shader.BackdropBlur = 0
            shader.BackdropOutset = 0
            shader.SamplesBackdrop = False
            Return Join(first, locked, shader.Elapsed >= TimeSpan.FromSeconds(3), shader.Playing, shader.SamplesBackdrop, shader.BackdropBlur, ErrorOf(Sub() shader.BackdropBlur = -1), ErrorOf(Sub() shader.BackdropOutset = Double.NaN), ErrorOf(Sub() shader.Elapsed = TimeSpan.FromSeconds(-1)), ErrorOf(Function() New Shader("none", GetType(Container).Assembly)), ErrorOf(Function() Shader.FromBytes({})))
        End Function)
    }
End Module

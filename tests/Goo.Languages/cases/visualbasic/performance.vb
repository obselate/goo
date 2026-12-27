' Each case opens its page and returns the work to measure.
Module Performance
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Blue As Color = Color.Rgb(0, 0, 255)

    Private Function List(count As Integer, build As Func(Of Integer, Blob)) As Column
        Return New Column(Enumerable.Range(0, count).Select(build).ToArray())
    End Function

    ' Boxes that a page builds again for each step.
    Private Function Rows(count As Integer, row As Func(Of Integer, Integer, Blob)) As Action
        Dim round = 0
        Dim page = New Page(Function() List(count, Function(i) row(i, round)))
        Dim host = Show(page)
        Return Sub()
            round += 1
            page.Redraw()
            host.RenderFrame()
        End Sub
    End Function

    ' An editor that gets one character for each step.
    Private Function Editor(lines As Integer) As Action
        Dim controller = New TextEditorController(String.Concat(Enumerable.Repeat($"a line of text{vbLf}", lines)))
        Dim host = Show(Function() New TextEditor(controller) With {.AutoFocus = True, .Width = 400, .Height = 300, .FontFamily = "Test"})
        host.RenderFrame()
        Return Sub() host.TypeText("a")
    End Function

    ' A page of 200 by 200 units that is drawn again for each step.
    Private Function Draw(build As Func(Of Integer, Blob)) As Action
        Dim round = 0
        Dim page = New Page(Function() New Container(build(round)) With {.Width = 200, .Height = 200, .BackgroundColor = Color.White})
        Dim host = Show(page, 200, 200)
        Return Sub()
            round += 1
            page.Redraw()
            host.Capture()
        End Sub
    End Function

    ' A page that gets another width for each step.
    Private Function Resize(build As Func(Of Blob)) As Action
        Dim host = Show(build)
        Dim wide = False
        Return Sub()
            wide = Not wide
            host.Resize(If(wide, 500, 400), 300, If(wide, 500, 400), 300)
            host.RenderFrame()
        End Sub
    End Function

    Private Function Wrap(words As Integer) As Action
        Dim content = String.Concat(Enumerable.Repeat("some words ", words \ 2))
        Return Resize(Function() New Text(content) With {.FontFamily = "Test"})
    End Function

    Public ReadOnly Cases As (Id As String, Open As Func(Of Action))() = {
        ("idle-frame", Function()
            Dim host = Show(Function() List(100, Function(i) New Text($"{i}")))
            Return AddressOf host.RenderFrame
        End Function),
        ("click", Function()
            Dim count = 0
            Dim host = Show(Function() New Column(New Text($"{count}"), New Button(Sub() count += 1) With {.Width = 50, .Height = 50}))
            Return Sub() host.Click(AccessibilityRole.Button)
        End Function),
        ("open-and-close", Function() Sub()
            Show(Function() List(100, Function(i) New Button(New Text($"{i}"))))
            CloseAll()
        End Sub),
        ("rebuild-the-same-rows", Function() Rows(500, Function(i, round) New Container With {.Height = 10, .BackgroundColor = Red})),
        ("rebuild-rows-with-a-hover-style", Function()
            Dim hover = New Style With {.BackgroundColor = Blue}
            Return Rows(500, Function(i, round) New Container With {.Height = 10, .BackgroundColor = Red, .HoverStyle = hover})
        End Function),
        ("change-a-color", Function() Rows(500, Function(i, round) New Container With {.Height = 10, .BackgroundColor = If(round Mod 2 = 0, Red, Blue)})),
        ("change-a-color-beside-a-font-size", Function() Rows(500, Function(i, round) New Container With {.Height = 10, .FontSize = 14, .BackgroundColor = If(round Mod 2 = 0, Red, Blue)})),
        ("change-a-text", Function() Rows(100, Function(i, round) New Text($"{i} {round Mod 10}") With {.FontFamily = "Test"})),
        ("change-a-size", Function() Rows(500, Function(i, round) New Container With {.Height = If(round Mod 2 = 0, 10, 11)})),
        ("move-rows", Function() Rows(500, Function(i, round) New Container With {.Key = $"{(i + round) Mod 500}", .Height = 10})),
        ("add-and-remove-rows", Function() Rows(500, Function(i, round) New Container With {.Key = If(i < 10, $"{round}-{i}", $"{i}"), .Height = 10})),
        ("change-one-of-500-cells", Function()
            Dim states = Enumerable.Range(0, 500).Select(Function(i) New State(Of Integer)(0)).ToArray()
            Dim host = Show(Function() List(500, Function(i) Cell.Scope(Function() New Container With {.Height = 10, .BackgroundColor = If(states(i).Value Mod 2 = 0, Red, Blue)})))
            Return Sub()
                states(250).Value += 1
                host.RenderFrame()
            End Sub
        End Function),
        ("scroll-a-list", Function()
            Dim box = New ElementHandle()
            Dim host = Show(Function() New Virtual(100_000, 20, Function(i) New Text($"{i}") With {.FontFamily = "Test"}) With {.Handle = box, .Flex = 1})
            Dim top = 0
            Return Sub()
                top = (top + 60) Mod 1_000_000
                box.JumpTo(y:=top)
                host.RenderFrame()
            End Sub
        End Function),
        ("resize-a-grid", Function() Resize(Function() New Container(Enumerable.Range(0, 500).Select(Of Blob)(Function(i) New Container With {.Height = 10}).ToArray()) With {.Flex = 1, .Layout = Grid.AutoFill(50)})),
        ("resize-a-flex-page", Function() Resize(Function() List(100, Function(i) New Row(New Container With {.Width = 50}, New Container With {.Flex = 1}, New Container With {.Flex = 2}) With {.Height = 10}))),
        ("wrap-a-paragraph", Function() Wrap(500)),
        ("wrap-a-long-paragraph", Function() Wrap(10_000)),
        ("type-in-a-field", Function()
            Dim host = Show(Function() New TextEntry With {.AutoFocus = True, .FontFamily = "Test"})
            host.RenderFrame()
            Return Sub()
                host.TypeText("a")
                Press(host, Key.Backspace)
            End Sub
        End Function),
        ("type-in-an-editor", Function() Editor(100)),
        ("type-in-a-long-editor", Function() Editor(50_000)),
        ("wrap-an-editor-with-colors", Function()
            Dim controller = New TextEditorController(String.Concat(Enumerable.Repeat("some words ", 200)))
            Dim layer = New TextPresentationLayer(controller.Document)
            For i = 0 To 49
                layer.SetStyle($"{i}", New TextRange(i * 40, 4), New Style With {.Color = Red})
            Next
            Return Resize(Function() New TextEditor(controller) With {.Layers = {layer}, .TextWrap = TextWrap.Wrap, .Flex = 1, .FontFamily = "Test"})
        End Function),
        ("move-the-pointer", Function()
            Dim hover = New Style With {.BackgroundColor = Red}
            Dim host = Show(Function() List(30, Function(i) New Button With {.Height = 10, .HoverStyle = hover}))
            Dim y = 0
            Return Sub()
                y = (y + 10) Mod 300
                Move(host, 10, y)
            End Sub
        End Function),
        ("animate-a-box", Function()
            Dim turn As Anim(Of Double) = Nothing
            Dim page = New Page(Function() New Container With {.Width = 50, .Height = 50, .Animated = New AnimatedStyle With {.Rotate = turn}})
            turn = page.Move(0.0)
            Dim host = Show(page)
            Dim angle = 0
            Return Sub()
                turn.Snap(angle Mod 360)
                angle += 1
                host.RenderFrame()
            End Sub
        End Function),
        ("change-the-theme", Function()
            Dim light = New Theme With {.Button = New Style With {.BackgroundColor = Red}}
            Dim dark = New Theme With {.Button = New Style With {.BackgroundColor = Blue}}
            Dim host = Show(Function() List(200, Function(i) New Button With {.Height = 10}))
            Dim round = 0
            Return Sub()
                host.Window.Theme = If(round Mod 2 = 0, light, dark)
                round += 1
                host.RenderFrame()
            End Sub
        End Function),
        ("read-the-page-aloud", Function()
            Dim round = 0
            Dim page = New Page(Function() List(100, Function(i) New Button(New Text($"{i} {round}"))))
            Dim host = Show(page)
            Return Sub()
                round += 1
                page.Redraw()
                host.RenderFrame()
                host.Find(AccessibilityRole.Button, $"99 {round}")
            End Sub
        End Function),
        ("draw-boxes", Function() Draw(Function(round) New Container(Enumerable.Range(0, 50).Select(Of Blob)(Function(i) New Container With {.Width = 100, .Height = 4, .BorderRadius = 2, .BackgroundColor = If(round Mod 2 = 0, Red, Blue)}).ToArray()))),
        ("draw-text", Function() Draw(Function(round) New Text($"{round Mod 10} some words on a few lines of text that wraps") With {.FontFamily = "Test", .FontSize = 20})),
        ("draw-circles", Function() Draw(Function(round) New Shape(
            Sub(p, size)
                p.Stroke = New Stroke(Red, 6)
                p.Circle(100, 100, 80 + round Mod 2)
            End Sub) With {.Width = 200, .Height = 200})),
        ("draw-arcs", Function() Draw(Function(round) New Shape(
            Sub(p, size)
                p.Stroke = New Stroke(Red, 6)
                p.Arc(New Point(100, 100), 80 + round Mod 2, 0, 270)
            End Sub) With {.Width = 200, .Height = 200})),
        ("draw-shadows-that-change-color", Function() Draw(Function(round) New Container(Enumerable.Range(0, 20).Select(Of Blob)(Function(i) New Container With {.Position = PositionType.Absolute, .Left = i * 8, .Top = i * 8, .Width = 20, .Height = 20, .BoxShadow = New BoxShadow(0, 0, 8, Color.Rgb(round Mod 255, 0, 0))}).ToArray()))),
        ("draw-pictures", Function()
            Dim picture = Fill(Red, 64, 64)
            Return Draw(Function(round) New Image(picture) With {.Width = 150 + round Mod 2, .Height = 150})
        End Function),
        ("parse-colors-and-lengths", Function() Sub()
            Color.Parse("#336699")
            Color.TryParse("hsl(120, 50%, 50%)", Nothing)
            Length.Parse("1.5rem")
            Length.TryParse("wide", Nothing)
        End Sub),
        ("parse-a-path", Function()
            Dim source = "M0 0" & String.Concat(Enumerable.Range(0, 100).Select(Function(i) $" C{i} 1 2 {i} 5 6"))
            Return Sub() VectorPath.Parse(source)
        End Function),
        ("parse-an-svg", Function()
            Dim source = "<svg viewBox=""0 0 100 100"">" & String.Concat(Enumerable.Range(0, 100).Select(Function(i) $"<rect x=""{i}"" width=""5"" height=""5"" fill=""red""/>")) & "</svg>"
            Return Sub() SvgSource.Parse(source)
        End Function),
        ("decode-a-picture", Function()
            Dim bytes = Fill(Red, 128, 128).EncodePng()
            Return Sub() ImageSource.FromBytes(bytes).Dispose()
        End Function),
        ("edit-a-document", Function()
            Dim document = New TextDocument(String.Concat(Enumerable.Repeat($"line{vbLf}", 1000)))
            Return Sub()
                document.Apply(New TextChange(New TextRange(2500, 0), "a"))
                document.Undo()
            End Sub
        End Function),
        ("many-layouts-of-one-text", Function()
            Dim width = 0
            Return Sub()
                Text.Measure("some words that wrap over a few lines", Nothing, 100 + width Mod 50)
                width += 1
            End Sub
        End Function)
    }
End Module

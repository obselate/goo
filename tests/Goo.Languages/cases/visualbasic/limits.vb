Module Limits
    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("tree-of-200-levels", Function()
            Dim box = New ElementHandle()
            Return Boxes(
                Function()
                    Dim inner = New Container With {.Handle = box, .Width = 5, .Height = 5}
                    For i = 1 To 200
                        inner = New Container(inner)
                    Next
                    Return inner
                End Function, box)
        End Function),
        ("cells-of-200-levels", Function()
            Dim box = New ElementHandle()
            Dim build As Func(Of Blob) = Function() New Container With {.Handle = box, .Width = 5, .Height = 5}
            For i = 1 To 200
                Dim inner = build
                build = Function() Cell.Mount(Function() New Page(inner))
            Next
            Return Boxes(build, box)
        End Function),
        ("line-of-2-million-characters", Function()
            Dim box = New ElementHandle()
            Show(Function() New Container(New Text(New String("a"c, 2_000_000)) With {.Handle = box, .FontFamily = "Test", .TextWrap = TextWrap.NoWrap}) With {.Width = 100, .Overflow = Overflow.Hidden})
            Return $"{box.BorderBox.Height > 0}"
        End Function),
        ("grid-of-70000-children", Function()
            Dim box = New ElementHandle()
            Return Boxes(Function() New Container(Enumerable.Range(0, 70_000).Select(Of Blob)(Function(i) New Container With {.Handle = If(i = 69_999, box, Nothing), .Height = 1}).ToArray()) With {.Width = 400, .Layout = New Grid(GridTrack.Repeat(100, GridTrack.Fixed(4)))}, box)
        End Function),
        ("grid-with-a-far-row", Function()
            Dim box = New ElementHandle()
            Return Boxes(Function() New Container(Grid.Place(New Container With {.Handle = box, .Width = 5, .Height = 5}, column:=3, row:=90_000)) With {.Width = 400, .Layout = New Grid(GridTrack.Repeat(200, GridTrack.Fixed(2))) With {.AutoRows = GridTrack.Fixed(1)}}, box)
        End Function),
        ("svg-of-1000-paths", Function()
            Dim curves = Function(i As Integer) String.Concat(Enumerable.Range(0, 8).Select(Function(j) $"c{(i + j * 17) Mod 90 - 30} {(i * 3 + j) Mod 90 - 30} {(i * 7 + j) Mod 90 - 30} {(i + j * 5) Mod 90 - 30} {(i * 11 + j) Mod 90 - 40} {(i * 13 + j) Mod 90 - 40}"))
            Dim paths = Enumerable.Range(0, 1000).Select(Function(i) $"<path d='M{i Mod 900} {i * 7 Mod 900}{curves(i)}z'/>")
            Return N(SvgSource.Parse($"<svg viewBox='0 0 1000 1000'>{String.Concat(paths)}</svg>").ViewBoxWidth)
        End Function),
        ("twenty-rounded-clips", Function() Colors(
            Function()
                Dim inner = New Container With {.Width = 100, .Height = 100, .BackgroundColor = Color.Black}
                For i = 1 To 20
                    inner = New Container(inner) With {.Width = 100, .Height = 100, .BorderRadius = 20, .Overflow = Overflow.Hidden}
                Next
                Return inner
            End Function, 50, 50, 1, 1)),
        ("row-of-20000-children", Function()
            Dim box = New ElementHandle()
            Return Boxes(Function() New Row(Enumerable.Range(0, 20_000).Select(Of Blob)(Function(i) New Container With {.Handle = If(i = 19_999, box, Nothing), .Width = 1, .Height = 1, .FlexShrink = 0}).ToArray()), box)
        End Function),
        ("list-of-a-million-rows", Function()
            Dim list = New ElementHandle()
            Dim host = Show(Function() New Virtual(1_000_000, 20, Function(i) New Container With {.Height = 20}) With {.Handle = list, .Flex = 1})
            list.ScrollToEnd()
            Frames(host, 60)
            Return Join(list.IsAtEndY, N(list.ScrollRange.Y))
        End Function),
        ("editor-of-200000-lines", Function()
            Dim editor = New TextEditorController(String.Concat(Enumerable.Repeat($"line{vbLf}", 200_000)))
            Show(Function() New TextEditor(editor) With {.Width = 200, .Height = 100})
            editor.Execute(New TextCommand(TextCommandKind.MoveDocumentEnd))
            editor.Execute(TextCommand.Insert("end"))
            Return Join(editor.Document.LineCount, editor.Document.GetLineText(200_000))
        End Function),
        ("gradient-of-200-stops", Function() Colors(Function() New Container With {.Width = 200, .Height = 10, .BackgroundGradient = New LinearGradient(90, Enumerable.Range(0, 200).Select(Function(i) If(i < 100, Color.Black, Color.White)).ToArray())}, 10, 5, 190, 5)),
        ("shadows-of-one-box", Function() Colors(Function() New Container With {.Width = 10, .Height = 10, .BoxShadows = Enumerable.Range(1, 100).Select(Function(i) New BoxShadow(i, 0, 0, Color.Black)).ToArray()}, 105, 5, 115, 5)),
        ("path-of-20000-lines", Function() Colors(Function() New Shape(VectorPath.Parse("M0 0" & String.Concat(Enumerable.Range(0, 20_000).Select(Function(i) $" L{i Mod 100} {i / 200:0.##}")) & " L0 100 Z", 100, 100), Color.Black) With {.Width = 100, .Height = 100}, 10, 50, 150, 50)),
        ("text-of-5000-spans", Function()
            Dim words = New ElementHandle()
            Show(Function() New Text(Enumerable.Range(0, 5000).Select(Function(i) New TextSpan("a ", New Style With {.FontWeight = If(i Mod 2 = 0, 400, 700)})).ToArray()) With {.Handle = words, .FontFamily = "Test"})
            Return $"{words.BorderBox.Height > 100}"
        End Function),
        ("fifty-windows", Function()
            For Each i In Enumerable.Range(0, 50)
                Show(Function() New Text($"{i}"))
            Next
            Return "open"
        End Function),
        ("clicks-that-rebuild-10000-times", Function()
            Dim page = New Page()
            Dim host = Show(page)
            For i = 1 To 10_000
                page.Redraw()
                host.RenderFrame()
            Next
            Return $"{page.Builds}"
        End Function)
    }
End Module

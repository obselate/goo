Imports System.Text
Imports System.Threading

' Text selection, composition, commands and drags in more depth.
Module Editing
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0)

    Private Function Edit(editor As TextEditorController, Optional readOnlyText As Boolean = False) As HeadlessWindowHost
        Dim host = Show(Function() New TextEditor(editor) With {.AutoFocus = True, .Width = 300, .Height = 200, .FontFamily = "Test", .FontSize = 20, .ReadOnly = readOnlyText})
        host.RenderFrame()
        Return host
    End Function

    Private Function Content(editor As TextEditorController) As String
        Return $"{editor.Document.GetText().Replace(vbLf, "|")}[{editor.Selection.Anchor.Offset}-{editor.Selection.Active.Offset}]"
    End Function

    Private Function Content(host As HeadlessWindowHost) As String
        Dim field = host.Input.Editor
        Return If(field.HasValue, $"{field.Value.Text}[{field.Value.SelectionStart}-{field.Value.SelectionEnd}]", "none")
    End Function

    Private Function Composed(host As HeadlessWindowHost) As String
        Dim field = host.Input.Editor
        If Not field.HasValue OrElse field.Value.CompositionStart < 0 Then Return "none"
        Return field.Value.Text.Substring(field.Value.CompositionStart, field.Value.CompositionEnd - field.Value.CompositionStart)
    End Function

    ' The text that a mouse selects between two places, copied to the clipboard of the test window.
    Private Function Copied(build As Func(Of Blob), choose As Action(Of HeadlessWindowHost)) As String
        Dim host = Show(Function() New Container(build()) With {.AlignItems = AlignItems.Start})
        host.RenderFrame()
        choose(host)
        Dim selected = host.Window.Input.SelectedText
        Return If(String.IsNullOrEmpty(selected), "nothing", selected.Replace(vbLf, "|"))
    End Function

    Private Function Words(Optional content As String = "one two three") As Text
        Return New Text(content) With {.Selectable = True, .FontFamily = "Test", .FontSize = 20}
    End Function

    Private Sub Clicks(host As HeadlessWindowHost, x As Double, y As Double, count As Integer)
        For i = 1 To count
            Down(host, x, y)
            Up(host, x, y)
        Next
    End Sub

    Private Sub Pump(host As Platform, milliseconds As Integer, done As Func(Of Boolean))
        SpinWait.SpinUntil(
            Function()
                host.Pump()
                Return done()
            End Function, milliseconds)
    End Sub

    Private Function Drag(finish As Action(Of HeadlessWindowHost)) As String
        Dim log = New List(Of String)
        Dim changed = Sub(e As DragEvent)
            If e.Kind <> DragEventKind.Move Then log.Add($"{e.Kind}")
        End Sub
        Dim host = Show(Function() New Row(
            New Container With {.Width = 100, .Height = 100, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Copy), Sub(e) log.Add($"end:{e.Kind}:{e.Effect}"))},
            New Container With {.Width = 100, .Height = 100, .DropTarget = New DropTarget(Function(e) DragEffect.Copy, changed)}))
        Down(host, 50, 50)
        Move(host, 80, 50)
        Move(host, 150, 50)
        finish(host)
        Up(host, 150, 50)
        Return String.Join(" ", log)
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("composition-in-an-editor", Function()
            Dim editor = New TextEditorController("abcdef")
            Dim host = Edit(editor)
            editor.Selection = New TextSelection(1, 3)
            host.Input.SetComposition("xyz", 1, 1)
            host.RenderFrame()
            Dim first = Join(Content(editor), editor.Composition?.Text, Composed(host))
            host.Input.SetComposition("w", 1, 0)
            host.Input.FinishComposition()
            host.RenderFrame()
            Dim done = Join(Content(editor), editor.Composition Is Nothing)
            Press(host, Key.Z, KeyModifiers.Primary)
            Return Join(first, done, Content(editor))
        End Function),
        ("composition-is-canceled", Function()
            Dim editor = New TextEditorController("abc")
            Dim host = Edit(editor)
            host.Input.SetComposition("x", 1, 0)
            Dim asked = host.Input.CancelComposition()
            host.RenderFrame()
            Return Join(asked, Content(editor), host.Input.CancelComposition(), host.Input.FinishComposition(), editor.Document.CanUndo)
        End Function),
        ("composition-of-existing-text", Function()
            Dim editor = New TextEditorController("hello world")
            Dim host = Edit(editor)
            Dim started = host.Input.SetCompositionRange(6, 11)
            Dim composing = editor.Composition?.Text
            host.Input.SetComposition("there", 5, 0)
            host.Input.CommitText("there!")
            host.RenderFrame()
            Return Join(started, composing, Content(editor), host.Input.SetCompositionRange(5, 99), host.Input.SetCompositionRange(3, 1))
        End Function),
        ("composition-and-nearby-text", Function()
            Dim editor = New TextEditorController("abcdef")
            Dim host = Edit(editor)
            editor.Selection = New TextSelection(3, 3)
            host.Input.SetComposition("xy", 2, 0)
            Dim asked = host.Input.DeleteSurroundingText(1, 2)
            host.RenderFrame()
            Dim during = Join(asked, Content(editor), editor.Composition?.Text)
            host.Input.CommitText("z")
            host.RenderFrame()
            Return Join(during, Content(editor))
        End Function),
        ("composition-in-a-field", Function()
            Dim log = ""
            Dim host = Show(Function() New TextEntry With {.AutoFocus = True, .DefaultValue = "abcdef", .OnChange = Sub(value) log &= $"{value},"})
            host.RenderFrame()
            Dim started = host.Input.SetCompositionRange(1, 3)
            Dim during = Composed(host)
            host.Input.SetComposition("X", 1, 0)
            host.Input.DeleteSurroundingText(1, 1)
            host.Input.FinishComposition()
            host.RenderFrame()
            Dim done = Content(host)
            host.Input.SetComposition("q", 1, 0)
            host.Input.CancelComposition()
            host.RenderFrame()
            Return Join(started, during, done, Content(host), log)
        End Function),
        ("composition-in-a-field-with-a-fixed-value", Function()
            Dim host = Show(Function() New TextEntry("abc", Sub(value) Return) With {.AutoFocus = True})
            host.RenderFrame()
            host.Input.SetComposition("x", 1, 0)
            host.RenderFrame()
            Dim during = Content(host)
            host.Input.CommitText("x")
            Frames(host, 2)
            Return Join(during, Content(host))
        End Function),
        ("composition-in-read-only-text", Function()
            Dim editor = New TextEditorController("abc")
            Dim host = Edit(editor, readOnlyText:=True)
            host.Input.CommitText("y")
            Return Join(host.Input.SetComposition("x", 1, 0), host.Input.DeleteSurroundingText(1, 1), Content(editor))
        End Function),
        ("keys-while-composing", Function()
            Dim log = ""
            Dim pressed = Function(e As KeyEvent)
                log &= $"{e.IsComposing}:{e.Is(Key.F5)} "
                Return False
            End Function
            Dim host = Show(Function() New Container(New TextEntry With {.AutoFocus = True}) With {.OnKeyDown = pressed})
            host.RenderFrame()
            Press(host, Key.F5)
            host.Input.SetComposition("x", 1, 0)
            host.RenderFrame()
            Press(host, Key.F5)
            Return log
        End Function),
        ("focus-lost-while-composing", Function()
            Dim other = New ElementHandle()
            Dim last = ""
            Dim host = Show(Function() New Column(New TextEntry With {.AutoFocus = True, .OnChange = Sub(value) last = value}, New Button With {.Handle = other}))
            host.RenderFrame()
            host.Input.SetComposition("ab", 2, 0)
            host.RenderFrame()
            other.Focus()
            Frames(host, 2)
            Return Join($"[{last}]", host.Input.Editor Is Nothing, other.IsFocused)
        End Function),
        ("password-with-emoji", Function()
            Dim picture = Function(value As String) Convert.ToHexString(Show(Function() New TextEntry With {.Password = True, .DefaultValue = value, .Width = 300, .FontFamily = "Test"}).Capture().Pixels)
            Dim caret = Function(value As String)
                Dim host = Show(Function() New TextEntry With {.AutoFocus = True, .Password = True, .DefaultValue = value, .Width = 300, .FontFamily = "Test"})
                Press(host, Key.End)
                Return host.Input.Editor.Value.CaretArea.X
            End Function
            Return Join(picture("a👍🏽b") = picture("abc"), picture("abcd") = picture("abc"), caret("a👍🏽b") = caret("abc"))
        End Function),
        ("select-with-the-mouse", Function() Copied(Function() Words(),
            Sub(host)
                Down(host, 1, 10)
                Move(host, 200, 10)
                Up(host, 200, 10)
            End Sub)),
        ("select-a-word-and-a-line", Function()
            Dim build = Function() Words($"one twotwo three{vbLf}next")
            Dim drag = Sub(host As HeadlessWindowHost)
                Clicks(host, 50, 10, 1)
                Down(host, 50, 10)
                Move(host, 100, 10)
                Up(host, 100, 10)
            End Sub
            Return Join(Copied(build, Sub(host) Clicks(host, 50, 10, 2)), Copied(build, Sub(host) Clicks(host, 50, 10, 3)), Copied(build, drag))
        End Function),
        ("select-with-keys", Function() Copied(Function() Words(),
            Sub(host)
                Down(host, 1, 10)
                Move(host, 20, 10)
                Up(host, 20, 10)
                Press(host, Key.Right, KeyModifiers.Shift)
                Press(host, Key.End, KeyModifiers.Shift)
            End Sub)),
        ("select-with-shift-and-a-click", Function() Copied(Function() Words(),
            Sub(host)
                Clicks(host, 1, 10, 1)
                host.Input.PointerPress(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 1)
                host.Input.PointerRelease(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 0)
                host.RenderFrame()
            End Sub)),
        ("select-over-several-texts", Function() Copied(Function() New Column(Words("first"), New Container(Words("second")), Words("third")),
            Sub(host)
                Down(host, 15, 5)
                Move(host, 25, 60)
                Up(host, 25, 60)
            End Sub)),
        ("select-and-scroll", Function()
            Dim area = New ElementHandle()
            Dim host = Show(Function() New Container(Enumerable.Range(0, 40).Select(Of Blob)(Function(i) Words($"line {i}")).ToArray()) With {.Handle = area, .Height = 100, .Overflow = Overflow.Scroll})
            Down(host, 5, 10)
            Move(host, 30, 140)
            Frames(host, 60)
            Up(host, 30, 140)
            Return Join(area.ScrollOffset.Y > 50, host.Window.Input.SelectedText.Contains("line 5"))
        End Function),
        ("select-in-a-turned-text", Function()
            Dim selected = Copied(Function() New Container(Words()) With {.Margin = 100, .Transform = Transform.Rotation(90)},
                Sub(host)
                    Down(host, 160, 60)
                    For y = 80 To 240 Step 20
                        Move(host, 160, y)
                    Next
                    Up(host, 160, 240)
                End Sub)
            Return If(selected = "nothing", "nothing", "some text")
        End Function),
        ("words-in-an-editor-by-mouse", Function()
            Dim editor = New TextEditorController($"one twotwo three{vbLf}next line")
            Dim host = Edit(editor)
            Clicks(host, 60, 10, 1)
            Down(host, 60, 10)
            Dim word = Content(editor)
            Move(host, 130, 10)
            Up(host, 130, 10)
            Dim more = Content(editor)
            Clicks(host, 20, 40, 3)
            Return Join(word, more, Content(editor))
        End Function),
        ("position-in-a-field-and-an-editor", Function()
            Dim field, editor As New ElementHandle()
            Show(Function() New Column(New TextEntry With {.Handle = field, .DefaultValue = "one two", .Width = 200, .FontFamily = "Test", .FontSize = 20}, New TextEditor(New TextEditorController($"one{vbLf}two")) With {.Handle = editor, .Width = 200, .Height = 100, .FontFamily = "Test", .FontSize = 20})).RenderFrame()
            Dim rects = Function(box As ElementHandle, length As Integer) box.GetTextRangeRects(New TextRange(0, length)).Count
            Dim caret = editor.GetTextCaretRect(5).Value
            Return Join(field.GetTextPositionAt(New Point(2, 10), TextCoordinateSpace.Element)?.Offset, field.GetTextPositionAt(New Point(190, 10), TextCoordinateSpace.Element)?.Offset, rects(field, 3), editor.GetTextPositionAt(New Point(caret.X, caret.Y + 2))?.Offset, rects(editor, 6), rects(editor, 0),
                editor.GetTextCaretRect(99) Is Nothing, rects(field, 99))
        End Function),
        ("text-of-both-directions", Function()
            Dim box = New ElementHandle()
            Dim host = Show(Function() New TextEntry With {.Handle = box, .AutoFocus = True, .DefaultValue = "ab אבג cd", .Width = 300, .FontSize = 20})
            Press(host, Key.Home)
            Dim visited = New SortedSet(Of Integer)
            For i = 1 To 15
                Press(host, Key.Right)
                visited.Add(host.Input.Editor.Value.SelectionStart)
            Next
            Return Join(String.Join(",", visited), host.Input.Editor.Value.SelectionStart, box.GetTextRangeRects(New TextRange(1, 4)).Count)
        End Function),
        ("lines-that-break-at-numbers", Function()
            Dim least = Function(words As String)
                Dim box = New ElementHandle()
                Show(Function() New Container(New Text(words) With {.Handle = box, .Width = Length.MinContent, .FontFamily = "Test", .FontSize = 20}) With {.AlignItems = AlignItems.Start})
                Return box.BorderBox.Width
            End Function
            ' Visual Basic reads a curly quote in the source as the end of the string.
            Dim quoted = $"{ChrW(&H201C)}MM{ChrW(&H201D)}"
            Dim joined = $"M{ChrW(&HA0)}M"
            ' The longest part that stays on one line.
            Dim pairs = {("a 12.5% b", "12.5%"), ("$1,000.50 x", "$1,000.50"), ("i (MM) i", "(MM)"), ("MM-ii c", "MM-"), ($"i {quoted} i", quoted), ($"i {joined} i", joined), ("i 2024-12-26 i", "2024-12-26"), ("日本語", "日")}
            Return String.Join(" ", pairs.Select(Function(pair) Math.Abs(least(pair.Item1) - least(pair.Item2)) <= 1))
        End Function),
        ("rich-text-that-is-cut", Function()
            Dim cut = Function(words As String, direction As Direction)
                Dim box = New ElementHandle()
                Show(Function() New Text(New TextSpan(words), New TextSpan(" more words here")) With {.Handle = box, .Width = 80, .Direction = direction, .TextWrap = TextWrap.NoWrap, .TextTrimming = TextTrimming.Ellipsis, .FontSize = 20})
                Return N(box.BorderBox.Width)
            End Function
            Return Join(cut("some", Direction.LeftToRight), cut("אבג", Direction.RightToLeft))
        End Function),
        ("text-that-fades-out", Function()
            Dim at = Function(trimming As TextTrimming)
                Dim picture = Show(Function() New Container(New Text("MMMMMMMMMMMMMMMM") With {.Width = 100, .TextWrap = TextWrap.NoWrap, .TextTrimming = trimming, .FontFamily = "Test", .FontSize = 40, .FontWeight = 900, .Color = Color.Black}) With {.BackgroundColor = Color.White, .AlignItems = AlignItems.Start}, 200, 60).Capture()
                Dim dark = Function(first As Integer, last As Integer) Enumerable.Range(0, (last - first) * 60).Count(Function(i) String.CompareOrdinal(Pixel(picture, first + i \ 60, i Mod 60), "303030") < 0)
                Return Join(dark(0, 60) > 100, dark(92, 100) > 10, dark(101, 200))
            End Function
            Return Join(at(TextTrimming.Fade), at(TextTrimming.None))
        End Function),
        ("placeholder-that-changes", Function()
            Dim hint = New State(Of String)("first")
            Dim host = Show(Function() New Column(New TextEntry With {.Placeholder = hint.Value}, New TextEditor(New TextEditorController()) With {.Placeholder = hint.Value, .Height = 50}))
            host.RenderFrame()
            Dim before = host.Capture().Pixels
            hint.Value = "second"
            Frames(host, 2)
            Return Join(Not before.SequenceEqual(host.Capture().Pixels))
        End Function),
        ("editor-up-and-down", Function()
            Dim editor = New TextEditorController($"a long first line{vbLf}ab{vbLf}{vbLf}another long line")
            Dim host = Edit(editor)
            editor.Selection = New TextSelection(9, 9)
            Dim log = ""
            For Each pressed In {Key.Down, Key.Down, Key.Down, Key.Down, Key.Up, Key.Up, Key.Up, Key.Up}
                Press(host, pressed)
                log &= $"{editor.Selection.Active.Offset} "
            Next
            Return log
        End Function),
        ("editor-over-replaced-text", Function()
            Dim editor = New TextEditorController("one two three")
            Dim layer = New TextPresentationLayer(editor.Document)
            Dim host = Show(Function() New TextEditor(editor) With {.Layers = {layer}, .AutoFocus = True, .Width = 300, .Height = 100, .FontFamily = "Test", .FontSize = 20})
            layer.SetReplacement("r", New TextRange(4, 3), "2")
            Frames(host, 2)
            Dim log = ""
            Press(host, Key.Home, KeyModifiers.Primary)
            For i = 1 To 7
                Press(host, Key.Right)
                log &= $"{editor.Selection.Active.Offset} "
            Next
            Press(host, Key.Left)
            Press(host, Key.Left)
            Press(host, Key.Left, KeyModifiers.Shift)
            Return Join(log, Content(editor))
        End Function),
        ("layers-follow-the-edits", Function()
            Dim document = New TextDocument("one two three four")
            Dim layer = New TextPresentationLayer(document)
            layer.SetStyle("one", New TextRange(0, 3), New Style With {.FontWeight = 700})
            layer.SetStyle("three", New TextRange(8, 5), New Style With {.FontWeight = 700})
            layer.SetStyle("four", New TextRange(14, 4), New Style With {.FontWeight = 700})
            layer.SetHiddenRange("hidden", New TextRange(4, 3))
            Dim ranges = Function() String.Join(",", layer.GetStyles().Select(Function(s) $"{s.Key}:{s.Range.Start}+{s.Range.Length}"))
            document.Apply(New TextChange(New TextRange(10, 1), "XY"))
            Dim cut = ranges()
            document.Apply(New TextChange(New TextRange(0, 8), ""))
            Dim gone = ranges()
            Dim hidden = layer.RemoveProjection("hidden")
            document.Undo()
            Return Join(cut, gone, hidden, layer.GetStyles()(0).Range.Length, layer.GetStyles()(2).Range.Start, document.GetText())
        End Function),
        ("undo-gives-a-style-its-range-back", Function()
            Dim document = New TextDocument("one two three four")
            Dim layer = New TextPresentationLayer(document)
            layer.SetStyle("three", New TextRange(8, 5), New Style With {.FontWeight = 700})
            document.Apply(New TextChange(New TextRange(10, 6), "XY"))
            document.Undo()
            Dim range = layer.GetStyles()(0).Range
            Return Join(document.GetText(), range.Start, range.Length)
        End Function),
        ("layers-that-overlap", Function()
            Dim editor = New TextEditorController("one two three")
            Dim a, b As New TextPresentationLayer(editor.Document)
            a.SetReplacement("a", New TextRange(0, 5), "x")
            b.SetHiddenRange("b", New TextRange(4, 3))
            Return Join(ErrorOf(Sub() a.SetHiddenRange("c", New TextRange(3, 4))), ErrorOf(Sub() Show(Function() New TextEditor(editor) With {.Layers = {a, b}})), ErrorOf(Sub() a.SetStyle("s", New TextRange(10, 9), New Style())), ErrorOf(Function() New TextEditor(editor) With {.Layers = {New TextPresentationLayer(New TextDocument())}}))
        End Function),
        ("editor-in-rich-text", Function()
            Dim editor = New TextEditorController("plain")
            Dim layer = New TextPresentationLayer(editor.Document)
            Dim host = Platform.Open(Function() New TextEditor(editor) With {.RichTextLayer = layer, .Layers = {layer}, .AutoFocus = True, .Width = 300, .Height = 100})
            host.Clip = RichTextCodec.Write(New RichTextFragment("bold", {New TextStyleRange("k", New TextRange(1, 2), New Style With {.FontWeight = 700})}))
            editor.Selection = New TextSelection(5, 5)
            host.Window.Input.Execute(TextCommand.PasteFromClipboard())
            Pump(host, 3000, Function() editor.Document.Length > 5)
            Dim bold = layer.GetStyles().Single(Function(s) If(s.Style.FontWeight, 0) = 700)
            editor.Selection = New TextSelection(4, 8)
            editor.Execute(New TextCommand(TextCommandKind.Copy))
            Pump(host, 1000, Function() host.Clip.Representations.Any(Function(r) Encoding.UTF8.GetString(r.Bytes.Span).Contains("nbol")))
            Dim read = host.Clip.Representations.Select(Function(r) RichTextCodec.TryRead(r.ContentType, r.Bytes)).First(Function(r) r IsNot Nothing AndAlso r.Styles.Count > 0)
            editor.Execute(New TextCommand(TextCommandKind.Cut))
            Pump(host, 3000, Function() editor.Document.Length < 9)
            Return Join(bold.Range.Start, bold.Range.Length, read.Text, read.Styles.Count, Content(editor))
        End Function),
        ("drag-goes-on-after-escape", Function() Drag(Sub(host) Press(host, Key.Escape))),
        ("drag-is-canceled-by-code", Function() Drag(
            Sub(host)
                host.Input.CancelDrag()
                host.RenderFrame()
            End Sub)),
        ("drag-over-nothing", Function() Drag(
            Sub(host)
                Move(host, 350, 250)
                Up(host, 350, 250)
            End Sub)),
        ("drag-with-keys-held", Function()
            Dim log = New List(Of String)
            Dim host = Show(Function() New Row(
                New Container With {.Width = 100, .Height = 100, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Copy Or DragEffect.Move), Sub(e) log.Add($"end:{e.Effect}"))},
                New Container With {.Width = 100, .Height = 100, .DropTarget = New DropTarget(Function(e) If(e.Modifiers.HasFlag(KeyModifiers.Shift), DragEffect.Move, DragEffect.Copy))}))
            Down(host, 50, 50)
            Move(host, 80, 50)
            Move(host, 150, 50)
            host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift)
            host.RenderFrame()
            host.Input.PointerRelease(1, PointerDevice.Mouse, 150, 50, PointerButton.Primary, KeyModifiers.Shift, 0)
            host.RenderFrame()
            Return String.Join(" ", log)
        End Function),
        ("drag-target-that-goes-away", Function()
            Dim there = New State(Of Boolean)(True)
            Dim log = New List(Of String)
            Dim changed = Sub(e As DragEvent)
                If e.Kind <> DragEventKind.Move Then log.Add($"{e.Kind}")
            End Sub
            Dim host = Show(Function() New Row(
                New Container With {.Width = 100, .Height = 100, .DragSource = New DragSource(Function(e) New DragData("item", DragEffect.Copy), Sub(e) log.Add($"end:{e.Kind}"))},
                If(there.Value, New Container With {.Width = 100, .Height = 100, .DropTarget = New DropTarget(Function(e) DragEffect.Copy, changed)}, New Container())))
            Down(host, 50, 50)
            Move(host, 80, 50)
            Move(host, 150, 50)
            there.Value = False
            Frames(host, 2)
            Up(host, 150, 50)
            Return String.Join(" ", log)
        End Function),
        ("fast-touch-keeps-scrolling", Function()
            Dim area = New ElementHandle()
            Dim host = Show(Function() New Container(New Container With {.Height = 5000, .FlexShrink = 0}) With {.Handle = area, .Height = 200, .Overflow = Overflow.Scroll})
            Down(host, 50, 180, PointerDevice.Touch)
            For y = 160 To 40 Step -20
                Move(host, 50, y, PointerDevice.Touch)
            Next
            Dim held = area.ScrollOffset.Y
            Up(host, 50, 40, PointerDevice.Touch)
            Frames(host, 10)
            Dim moving = area.ScrollOffset.Y
            Down(host, 50, 100, PointerDevice.Touch)
            Dim stopped = area.ScrollOffset.Y
            Frames(host, 10)
            Return Join(held > 50, moving >= held, area.ScrollOffset.Y = stopped)
        End Function),
        ("touch-past-the-start", Function()
            Dim area = New ElementHandle()
            Dim host = Show(Function() New Container(New Container With {.Height = 500, .FlexShrink = 0}) With {.Handle = area, .Height = 200, .Overflow = Overflow.Scroll})
            Down(host, 50, 20, PointerDevice.Touch)
            For y = 40 To 180 Step 20
                Move(host, 50, y, PointerDevice.Touch)
            Next
            Dim pulled = area.ScrollOffset.Y
            host.Capture()
            Up(host, 50, 180, PointerDevice.Touch)
            Frames(host, 120)
            Return Join(N(pulled), N(area.ScrollOffset.Y), host.NextFrameDelay Is Nothing)
        End Function),
        ("scrollbar-that-hides", Function()
            Dim bar = New Scrollbar With {.ThumbColor = Red, .Thickness = 20, .HideDelay = TimeSpan.FromMilliseconds(100), .FadeDuration = TimeSpan.FromMilliseconds(100)}
            Dim host = Show(Function() New Container(New Container With {.Height = 500, .FlexShrink = 0, .BackgroundColor = Color.White}) With {.Width = 100, .Height = 100, .Overflow = Overflow.Scroll, .Scrollbar = bar}, 100, 100)
            Dim visible = Function()
                Dim picture = host.Capture()
                Return If(Enumerable.Range(0, 100).Any(Function(y) Pixel(picture, 92, y) <> "ffffff"), "shown", "hidden")
            End Function
            host.Input.PointerWheel(50, 50, 0, -1, KeyModifiers.None)
            host.RenderFrame()
            Dim log = visible()
            Wait(host, Function() host.NextFrameDelay Is Nothing)
            Return Join(log, visible())
        End Function)
    }
End Module

Imports System.IO

Module Texts
    Private ReadOnly Test As New Style With {.FontFamily = "Test", .FontSize = 20}

    Private Function Make(content As String, Optional change As Action(Of Text) = Nothing) As Text
        Dim words = New Text(content) With {.FontFamily = "Test", .FontSize = 20}
        change?.Invoke(words)
        Return words
    End Function

    Private Function SizeOf(build As Func(Of Text), Optional width As Double = 400) As String
        Dim box = New ElementHandle()
        Show(
            Function()
                Dim words = build()
                words.Handle = box
                Return New Container(words) With {.Width = width, .AlignItems = AlignItems.Start}
            End Function)
        Return $"{N(box.BorderBox.Width)}x{N(box.BorderBox.Height)}"
    End Function

    ' A focused text field and what it reports.
    Private Function Field(make As Func(Of TextEntry), act As Action(Of HeadlessWindowHost)) As String
        Dim log = ""
        Dim host = Show(
            Function()
                Dim entry = make()
                entry.AutoFocus = True
                entry.Width = 200
                entry.FontFamily = "Test"
                entry.OnChange = Sub(value) log &= $"{value} "
                Return entry
            End Function)
        host.RenderFrame()
        act(host)
        host.RenderFrame()
        Dim state = host.Input.Editor.Value
        Return Join(log.TrimEnd(), "=", state.Text, state.SelectionStart, state.SelectionEnd)
    End Function

    ' An editor after some commands: its text and selection.
    Private Function Edit(text As String, act As Action(Of TextEditorController), Optional change As Action(Of TextEditor) = Nothing) As String
        Dim editor = New TextEditorController(text)
        Dim host = Show(
            Function()
                Dim view = New TextEditor(editor) With {.AutoFocus = True, .Width = 300, .Height = 200, .FontFamily = "Test", .FontSize = 20}
                change?.Invoke(view)
                Return view
            End Function)
        host.RenderFrame()
        act(editor)
        host.RenderFrame()
        Return Join(editor.Document.GetText().Replace(vbLf, "/").Replace(vbTab, ">"), editor.Selection.Anchor.Offset, editor.Selection.Active.Offset)
    End Function

    Private Sub Perform(editor As TextEditorController, ParamArray commands As TextCommandKind())
        For Each kind In commands
            editor.Execute(New TextCommand(kind))
        Next
    End Sub

    ' An editor with the caret at an offset after one command.
    Private Function EditAt(text As String, offset As Integer, command As TextCommandKind) As String
        Return Edit(text,
            Sub(editor)
                editor.Selection = New TextSelection(offset, offset)
                Perform(editor, command)
            End Sub)
    End Function

    ' How many points of a picture match.
    Private Function Count(picture As WindowCapture, matches As Func(Of Integer, Boolean)) As Integer
        Return Enumerable.Range(0, picture.Pixels.Length \ 4).Count(Function(i) matches(i * 4))
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("text-size", Function() Join(SizeOf(Function() Make("word")), SizeOf(Function() Make("")), SizeOf(Function() Make($"one{vbLf}two")), SizeOf(Function() Make("word", Sub(t) t.FontSize = 40)))),
        ("text-line-height", Function() Join(SizeOf(Function() Make("a", Sub(t) t.LineHeight = 2)), SizeOf(Function() Make($"a{vbLf}b", Sub(t) t.LineHeight = 1)))),
        ("text-spacing", Function() Join(SizeOf(Function() Make("abcd", Sub(t) t.LetterSpacing = 5)), SizeOf(Function() Make("abcd")))),
        ("text-wraps", Function() Join(SizeOf(Function() Make("one two three four")), SizeOf(Function() Make("one two three four"), 80), SizeOf(Function() Make("one two three four", Sub(t) t.TextWrap = TextWrap.NoWrap), 80).Split("x"c)(1))),
        ("text-long-word", Function() SizeOf(Function() Make("abcdefghijklmnopqrstuvwxyz"), 80)),
        ("text-line-limit", Function()
            Dim ellipsis = Sub(t As Text)
                t.TextMaxLines = 1
                t.TextTrimming = TextTrimming.Ellipsis
            End Sub
            Return Join(SizeOf(Function() Make("one two three four", Sub(t) t.TextMaxLines = 2), 80), SizeOf(Function() Make("one two three four", ellipsis), 80))
        End Function),
        ("text-same-width-as-measured", Function()
            Dim box = New ElementHandle()
            Show(Function() New Container(Make("Measured text", Sub(t) t.Handle = box)) With {.AlignItems = AlignItems.Start})
            Return Join(Text.Measure("Measured text", Test).Width = box.BorderBox.Width, N(Text.Measure("one two three", Test, 60).Height / Text.Measure("one", Test).Height))
        End Function),
        ("text-align", Function() String.Join(" ", {TextAlign.Left, TextAlign.Center, TextAlign.Right, TextAlign.Start, TextAlign.End}.Select(
            Function(align)
                Dim box = New ElementHandle()
                Show(Function() New Text("ab") With {.FontFamily = "Test", .FontSize = 20, .Handle = box, .Width = 200, .TextAlign = align})
                Return N(Math.Round(box.GetTextRangeRects(New TextRange(0, 2))(0).X))
            End Function))),
        ("text-transform", Function()
            Dim width = Function(content As String, change As TextTransform) SizeOf(Function() Make(content, Sub(t) t.TextTransform = change))
            Return Join(width("abc", TextTransform.Uppercase) = width("ABC", TextTransform.None), width("ABC", TextTransform.Lowercase) = width("abc", TextTransform.None), width("abc", TextTransform.None) = width("ABC", TextTransform.None))
        End Function),
        ("text-weight-and-spans", Function()
            Dim plain = SizeOf(Function() Make("wide"))
            Return Join(SizeOf(Function() Make("wide", Sub(t) t.FontWeight = 900)) <> plain,
                SizeOf(Function() New Text("wi", New TextSpan("de", New Style With {.FontWeight = 900})) With {.FontFamily = "Test", .FontSize = 20}) <> plain,
                SizeOf(Function() New Text("wi", New TextSpan("de")) With {.FontFamily = "Test", .FontSize = 20}) = plain)
        End Function),
        ("text-positions", Function()
            Dim box = New ElementHandle()
            Show(Function() New Container(Make("one two", Sub(t) t.Handle = box)) With {.Padding = 10, .AlignItems = AlignItems.Start})
            Dim first = box.GetTextCaretRect(0).Value
            Dim last = box.GetTextCaretRect(7).Value
            Return Join(N(first.X), N(box.GetTextCaretRect(0, TextCoordinateSpace.Element).Value.X), Math.Abs(last.X - box.RawBorderBox.Right) < 1, box.GetTextPositionAt(New Point(first.X, 15)).Value.Offset, box.GetTextPositionAt(New Point(390, 15)).Value.Offset, box.GetTextRangeRects(New TextRange(0, 7)).Count)
        End Function),
        ("text-rects-over-lines", Function()
            Dim box = New ElementHandle()
            Show(Function() New Container(Make("one two three four", Sub(t) t.Handle = box)) With {.Width = 80})
            Return $"{box.GetTextRangeRects(New TextRange(0, 18)).Count}"
        End Function),
        ("text-color-and-decoration", Function()
            Dim dark = Function(change As Action(Of Text))
                Dim picture = Show(Function() New Container(Make("lllll", change)) With {.Width = 100, .Height = 40, .BackgroundColor = Color.White}).Capture()
                Return Count(picture, Function(i) picture.Pixels(i) < 128)
            End Function
            Dim underline = Sub(t As Text)
                t.Color = Color.Black
                t.TextDecoration = TextDecoration.Underline
            End Sub
            Dim shadow = Sub(t As Text)
                t.Color = Color.White
                t.TextShadow = New TextShadow(2, 2, 0, Color.Black)
            End Sub
            Dim outline = Sub(t As Text)
                t.Color = Color.White
                t.TextStrokeColor = Color.Black
                t.TextStrokeWidth = 2
            End Sub
            Dim plain = dark(Sub(t) t.Color = Color.Black)
            Return Join(plain > 0, dark(underline) > plain, dark(Sub(t) t.Color = Color.White), dark(shadow) > 0, dark(outline) > 0)
        End Function),
        ("text-span-background", Function()
            Dim picture = Show(Function() New Container(New Text(New TextSpan("  ", New Style With {.BackgroundColor = Color.Rgb(255, 0, 0)}), "  ") With {.FontFamily = "Test", .FontSize = 40}) With {.Width = 200, .Height = 60, .BackgroundColor = Color.White}).Capture()
            Return Join(Pixel(picture, 4, 20), Pixel(picture, 150, 20))
        End Function),
        ("text-link", Function()
            Dim clicks = 0
            Dim host = Show(Function() New Text("go ", New TextSpan("here", Nothing, Sub() clicks += 1)) With {.FontFamily = "Test", .FontSize = 40})
            Click(host, 5, 20)
            Dim outside = clicks
            Click(host, 90, 20)
            Press(host, Key.Tab)
            Press(host, Key.Enter)
            Return Join(outside, clicks, host.Find(AccessibilityRole.Link).Name)
        End Function),
        ("text-from-right-to-left", Function()
            Dim box = New ElementHandle()
            Show(Function() New Text("אבג") With {.FontFamily = "Test", .FontSize = 20, .Handle = box, .Width = 200, .Direction = Direction.RightToLeft})
            Return Join(box.GetTextCaretRect(0).Value.X > box.GetTextCaretRect(3).Value.X)
        End Function),
        ("text-with-emoji", Function() Edit("a👨‍👩‍👧b", Sub(editor) Perform(editor, TextCommandKind.MoveDocumentEnd, TextCommandKind.MoveLeft, TextCommandKind.DeleteBackward))),
        ("font-sources", Function()
            Dim font = FontSource.FromMemory("Other", File.ReadAllBytes("../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf"), 700, True)
            Dim before = font.IsRegistered
            font.Register()
            Dim after = font.IsRegistered
            Dim info = Join(font.Family, font.Weight, font.Italic)
            font.Dispose()
            Return Join(before, after, info, font.IsDisposed, ErrorOf(Sub() FontSource.FromPath("None", "nothing.ttf")) <> "None", ErrorOf(Sub() FontSource.FromMemory("Bad", New Byte() {1, 2, 3}).Register()) <> "None")
        End Function),
        ("field-types", Function() Field(Function() New TextEntry(), Sub(host) host.TypeText("ab"))),
        ("field-controlled-value", Function() Field(Function() New TextEntry With {.Value = "fixed"}, Sub(host) host.TypeText("x"))),
        ("field-default-value", Function() Field(Function() New TextEntry With {.DefaultValue = "start"},
            Sub(host)
                Press(host, Key.End)
                host.TypeText("!")
            End Sub)),
        ("field-keys", Function() Field(Function() New TextEntry With {.DefaultValue = "one two"},
            Sub(host)
                Press(host, Key.End)
                Press(host, Key.Backspace)
                Press(host, Key.Left, KeyModifiers.Shift)
                Press(host, Key.Home)
                Press(host, Key.Delete)
                Press(host, Key.Right, KeyModifiers.Shift)
            End Sub)),
        ("field-undo", Function() Field(Function() New TextEntry With {.DefaultValue = "a"},
            Sub(host)
                Press(host, Key.End)
                host.TypeText("b")
                Press(host, Key.Z, KeyModifiers.Primary)
                Press(host, Key.Z, KeyModifiers.Primary Or KeyModifiers.Shift)
            End Sub)),
        ("field-select-all", Function() Field(Function() New TextEntry With {.DefaultValue = "abc"},
            Sub(host)
                Press(host, Key.A, KeyModifiers.Primary)
                host.TypeText("z")
            End Sub)),
        ("field-read-only", Function() Field(Function() New TextEntry With {.DefaultValue = "abc", .ReadOnly = True},
            Sub(host)
                host.TypeText("z")
                Press(host, Key.Backspace)
            End Sub)),
        ("field-submit", Function()
            Dim sent = ""
            Return Join(Field(Function() New TextEntry With {.DefaultValue = "abc", .OnSubmit = Sub(value) sent &= value}, Sub(host) Press(host, Key.Enter)), sent)
        End Function),
        ("field-line-breaks", Function() Field(Function() New TextEntry(), Sub(host) host.Window.Input.Execute(New TextCommand(TextCommandKind.Paste, $"a{vbLf}b{vbCrLf}c")))),
        ("field-password", Function()
            Dim host = Show(Function() New TextEntry With {.AutoFocus = True, .DefaultValue = "secret", .Password = True, .Width = 200})
            host.RenderFrame()
            Dim node = host.Find(AccessibilityRole.TextInput)
            Return Join(node.Value, node.IsPassword, host.Input.Editor.Value.IsPassword, host.Window.Input.Execute(New TextCommand(TextCommandKind.Copy)))
        End Function),
        ("field-escape", Function()
            Dim keys = ""
            Dim write = Function(e As KeyEvent)
                keys &= $"{e.Key}"
                Return True
            End Function
            Dim host = Show(Function() New Container(New TextEntry With {.AutoFocus = True, .DefaultValue = "a"}) With {.OnKeyDown = write})
            host.RenderFrame()
            host.TypeText("b")
            Press(host, Key.Escape)
            Return Join(keys, host.Input.Editor.Value.Text)
        End Function),
        ("field-cancel-edit", Function()
            Dim last = ""
            Dim host = Show(Function() New TextEntry With {.AutoFocus = True, .DefaultValue = "a", .OnChange = Sub(value) last = value})
            host.RenderFrame()
            host.TypeText("b")
            Dim typed = last
            host.Window.Input.Execute(New TextCommand(TextCommandKind.CancelEdit))
            host.RenderFrame()
            Return Join(typed, last, host.Input.Editor Is Nothing)
        End Function),
        ("field-composition", Function() Field(Function() New TextEntry With {.DefaultValue = "x"},
            Sub(host)
                Press(host, Key.End)
                host.Input.SetComposition("ka", 2, 0)
                host.RenderFrame()
                host.Input.CommitText("か")
            End Sub)),
        ("field-double-click", Function() Field(Function() New TextEntry With {.DefaultValue = "one two"},
            Sub(host)
                Click(host, 5, 8)
                Click(host, 5, 8)
            End Sub)),
        ("field-placeholder", Function()
            Dim reds = Function(value As String)
                Dim entry = Function() New TextEntry With {.DefaultValue = value, .Placeholder = "████", .PlaceholderColor = Color.Rgb(255, 0, 0), .Color = Color.Rgb(0, 0, 255), .FontFamily = "Test", .FontSize = 40, .Width = 200}
                Dim picture = Show(Function() New Container(New Container(entry())) With {.Width = 300, .Height = 100, .BackgroundColor = Color.White}).Capture()
                Return Count(picture, Function(i) picture.Pixels(i) > 200 AndAlso picture.Pixels(i + 1) < 50)
            End Function
            Return Join(reds("") > 0, reds("x") > 0)
        End Function),
        ("field-options", Function()
            Dim host = Show(Function() New TextEntry With {.AutoFocus = True, .InputOptions = New TextInputOptions(InputPurpose.Email, EnterAction.Send, {"email"})})
            host.RenderFrame()
            Dim options = host.Input.Editor.Value.InputOptions.Value
            Return Join(options.Purpose, options.EnterAction, options.AutofillHints(0))
        End Function),
        ("editor-moves", Function() String.Join(" | ", {
            TextCommandKind.MoveLeft, TextCommandKind.MoveRight, TextCommandKind.MoveUp, TextCommandKind.MoveDown, TextCommandKind.MoveWordLeft, TextCommandKind.MoveWordRight,
            TextCommandKind.MoveLineStart, TextCommandKind.MoveLineEnd, TextCommandKind.MoveDocumentStart, TextCommandKind.MoveDocumentEnd
        }.Select(Function(kind) EditAt($"one two{vbLf}abc def{vbLf}xyz uvw", 12, kind).Split(" "c).Last()))),
        ("editor-extends-the-selection", Function() Edit("one two", Sub(editor) editor.Execute(New TextCommand(TextCommandKind.MoveWordRight, extendSelection:=True)))),
        ("editor-deletes", Function() String.Join(" | ", {TextCommandKind.DeleteBackward, TextCommandKind.DeleteForward, TextCommandKind.DeleteWordBackward, TextCommandKind.DeleteWordForward}.Select(Function(kind) EditAt("one two six", 5, kind)))),
        ("editor-selects", Function() String.Join(" | ", {TextCommandKind.SelectAll, TextCommandKind.SelectWord, TextCommandKind.SelectLine}.Select(Function(kind) EditAt($"one two{vbLf}abc", 5, kind)))),
        ("editor-undo-and-redo", Function() Edit("a",
            Sub(editor)
                Perform(editor, TextCommandKind.MoveDocumentEnd)
                editor.Execute(TextCommand.Insert("b"))
                editor.BreakUndoGroup()
                editor.Execute(TextCommand.Insert("c"))
                Perform(editor, TextCommandKind.Undo, TextCommandKind.Undo, TextCommandKind.Redo)
            End Sub)),
        ("editor-indents", Function() Join(
            Edit($"a{vbLf}b",
                Sub(editor)
                    editor.Selection = New TextSelection(0, 3)
                    Perform(editor, TextCommandKind.Indent)
                End Sub),
            Edit("a",
                Sub(editor)
                    editor.UseTabs = False
                    editor.IndentWidth = 2
                    Perform(editor, TextCommandKind.InsertTab)
                End Sub),
            EditAt($"{vbTab}{vbTab}a", 3, TextCommandKind.Outdent))),
        ("editor-overwrites", Function() Edit("abc",
            Sub(editor)
                Perform(editor, TextCommandKind.ToggleOverwrite)
                editor.Execute(TextCommand.Insert("x"))
            End Sub)),
        ("editor-read-only", Function() Edit("abc",
            Sub(editor)
                editor.Execute(TextCommand.Insert("x"))
                Perform(editor, TextCommandKind.Undo, TextCommandKind.Cut)
            End Sub, Sub(view) view.ReadOnly = True)),
        ("editor-command-is-taken", Function()
            Dim taken = False
            Dim result = Edit("abc", Sub(editor) taken = editor.Execute(TextCommand.Insert("x")), Sub(view) view.OnCommand = Function(command) command.Kind = TextCommandKind.Insert)
            Return Join(result, taken)
        End Function),
        ("editor-without-a-window", Function()
            Dim editor = New TextEditorController("abc")
            Return Join(editor.IsFocused, editor.Execute(TextCommand.Insert("x")), editor.Document.GetText(), editor.Execute(New TextCommand(TextCommandKind.Copy)), editor.Execute(New TextCommand(TextCommandKind.Cut)), editor.Document.GetText())
        End Function),
        ("editor-reports-changes", Function()
            Dim log = ""
            Dim report = Sub(change As TextDocumentChange) log = Join(change.Changes(0).Range.Start, change.Changes(0).Range.Length, change.Changes(0).InsertedText, change.AfterVersion - change.BeforeVersion)
            Edit("abc", Sub(editor) editor.Execute(TextCommand.Insert("xy")), Sub(view) view.OnChange = report)
            Return log
        End Function),
        ("editor-types-and-splits-lines", Function()
            Dim editor = New TextEditorController()
            Dim host = Show(Function() New TextEditor(editor) With {.AutoFocus = True, .Width = 200, .Height = 100})
            host.RenderFrame()
            host.TypeText("ab")
            Press(host, Key.Enter)
            host.TypeText("c")
            Press(host, Key.Tab)
            Return editor.Document.GetText().Replace(vbLf, "/").Replace(vbTab, ">")
        End Function),
        ("editor-tab-leaves-a-form", Function()
            Dim button = New ElementHandle()
            Dim host = Show(Function() New Column(New TextEditor(New TextEditorController()) With {.AutoFocus = True, .AcceptsTab = False, .Height = 50}, New Button With {.Handle = button}))
            host.RenderFrame()
            Press(host, Key.Tab)
            Return $"{button.IsFocused}"
        End Function),
        ("editor-scrolls-to-the-caret", Function()
            Dim editor = New TextEditorController(String.Join(vbLf, Enumerable.Range(0, 200)))
            Dim box = New ElementHandle()
            Dim host = Show(Function() New TextEditor(editor) With {.Handle = box, .AutoFocus = True, .Width = 200, .Height = 100, .FontFamily = "Test", .FontSize = 20})
            host.RenderFrame()
            editor.Execute(New TextCommand(TextCommandKind.MoveDocumentEnd))
            Frames(host, 60)
            Return Join(box.IsAtEndY, box.ScrollOffset.Y > 1000)
        End Function),
        ("editor-line-heights", Function()
            Dim a, b As New ElementHandle()
            Show(Function() New Container(New Text($"one{vbLf}two") With {.FontFamily = "Test", .FontSize = 20, .Handle = a, .LineHeight = 1.5}) With {.Width = 300, .AlignItems = AlignItems.Start})
            Show(Function() New TextEditor(New TextEditorController($"one{vbLf}two{vbLf}six")) With {.Handle = b, .Width = 300, .Height = 300, .FontFamily = "Test", .FontSize = 20, .LineHeight = 1.5})
            Return Join(N(a.BorderBox.Height), N(b.GetTextCaretRect(4).Value.Y - b.GetTextCaretRect(0).Value.Y))
        End Function),
        ("editor-layers", Function()
            Dim editor = New TextEditorController("one two three")
            Dim layer = New TextPresentationLayer(editor.Document)
            layer.SetStyle("bold", New TextRange(4, 3), New Style With {.FontWeight = 900})
            Dim host = Show(Function() New TextEditor(editor) With {.Layers = {layer}, .AutoFocus = True, .Width = 300, .Height = 100})
            host.RenderFrame()
            editor.Execute(TextCommand.Insert("new "))
            Dim moved = layer.GetStyles()(0).Range.Start
            Return Join(moved, layer.RemoveStyle("bold"), layer.RemoveStyle("bold"), layer.GetStyles().Count)
        End Function),
        ("editor-hides-and-replaces", Function()
            Dim editor = New TextEditorController("one two three")
            Dim layer = New TextPresentationLayer(editor.Document)
            Dim box = New ElementHandle()
            Dim host = Show(Function() New TextEditor(editor) With {.Handle = box, .Layers = {layer}, .Width = 300, .Height = 100, .FontFamily = "Test", .FontSize = 20})
            Dim right = Function()
                Frames(host, 2)
                Return box.GetTextCaretRect(13).Value.X
            End Function
            Dim plain = right()
            layer.SetHiddenRange("hide", New TextRange(3, 4))
            Dim hidden = right()
            layer.Remove("hide")
            layer.SetReplacement("replace", New TextRange(0, 3), "a much longer text")
            Dim replaced = right()
            layer.Clear()
            Return Join(hidden < plain, replaced > plain, right() = plain, editor.Document.GetText())
        End Function),
        ("editor-shows-elements", Function()
            Dim editor = New TextEditorController($"one two{vbLf}three")
            Dim layer = New TextPresentationLayer(editor.Document)
            Dim inline, block As New ElementHandle()
            layer.SetInlineSlot("inline", New TextRange(3, 1), New Container With {.Handle = inline, .Width = 40, .Height = 10})
            layer.SetBlockSlot("block", New TextRange(8, 5), New Container With {.Handle = block, .Height = 50})
            Show(Function() New TextEditor(editor) With {.Layers = {layer}, .Width = 300, .Height = 200, .FontFamily = "Test", .FontSize = 20}).RenderFrame()
            Return Join(N(inline.BorderBox.Width), N(inline.BorderBox.Height), N(block.BorderBox.Height), block.BorderBox.Y > inline.BorderBox.Y)
        End Function),
        ("editor-password-purpose", Function() ErrorOf(Sub() Show(Function() New TextEditor(New TextEditorController()) With {.InputOptions = New TextInputOptions(InputPurpose.Password)}))),
        ("field-text-input-client", Function() ErrorOf(Sub() Show(Function() New TextEntry With {.Ime = New TextIme(Sub(text) Return)}))),
        ("document-edits", Function()
            Dim document = New TextDocument($"one{vbLf}two")
            Dim versions = ""
            AddHandler document.Changed, Sub(change) versions &= $"{change.AfterVersion}"
            document.Apply(New TextChange(New TextRange(3, 1), " "))
            document.ApplyTransaction({New TextChange(New TextRange(0, 3), "1"), New TextChange(New TextRange(4, 3), "2")})
            Dim changed = document.GetText()
            document.Undo()
            Return Join(changed, "|", document.GetText(), document.CanUndo, document.CanRedo, versions.Length, document.Length, ErrorOf(Sub() document.Apply(New TextChange(New TextRange(50, 1), ""))))
        End Function),
        ("document-lines", Function()
            Dim document = New TextDocument($"one{vbCrLf}two{vbLf}{vbLf}four")
            Return Join(document.LineCount, document.GetLineText(1), document.GetLineRange(1).Start, document.GetLineIndex(6), document.GetLineText(2).Length, document.GetText(New TextRange(0, 3)))
        End Function),
        ("document-snapshot", Function()
            Dim document = New TextDocument("abc")
            Dim old = document.Snapshot()
            document.Apply(New TextChange(New TextRange(0, 1), "x"))
            Return Join(old.GetText(), document.Snapshot().GetText(), old.Version < document.Version, old.LineCount, old.Length)
        End Function),
        ("document-undo-group", Function()
            Dim document = New TextDocument()
            Using document.UndoGroup()
                For i = 0 To 2
                    document.Apply(New TextChange(New TextRange(i, 0), $"{i}"))
                Next
            End Using
            document.BreakUndoGroup()
            document.Apply(New TextChange(New TextRange(3, 0), "z"))
            document.Undo()
            Dim one = document.GetText()
            document.Undo()
            Return Join(one, "|", document.GetText(), document.Redo(), document.GetText())
        End Function),
        ("rich-text-copy", Function()
            Dim fragment = New RichTextFragment("one two", {New TextStyleRange(4, 3, New Style With {.FontWeight = 700}, "bold")})
            Dim data = RichTextCodec.Write(fragment)
            Dim read = data.Representations.Select(Function(r) RichTextCodec.TryRead(r.ContentType, r.Bytes)).First(Function(r) r IsNot Nothing AndAlso r.Styles.Count > 0)
            Dim bold = read.Styles.Single(Function(s) If(s.Style.FontWeight, 0) = 700).Range
            Return Join(read.Text, bold.Start, bold.Length, If(RichTextCodec.TryRead("text/html", New Byte() {255})?.Styles.Count, -1), RichTextFragment.Empty.Text.Length)
        End Function),
        ("rich-text-paste", Function()
            Dim editor = New TextEditorController("one ")
            Dim layer = New TextPresentationLayer(editor.Document)
            Show(Function() New TextEditor(editor) With {.RichTextLayer = layer, .Layers = {layer}, .Width = 200, .Height = 100})
            editor.Selection = New TextSelection(4, 4)
            Dim done = editor.ReplaceSelection(layer, "two", {New TextStyleRange(0, 3, New Style With {.FontWeight = 700})})
            Return Join(done, editor.Document.GetText(), layer.GetStyles()(0).Range.Start, editor.Selection.Active.Offset)
        End Function)
    }
End Module

module Texts

open System
open System.Collections.Generic
open System.IO
open Goo
open Goo.Embedding
open type Kit

let test = Style(FontFamily = "Test", FontSize = 20)

let make (content: string) (change: Text -> unit) =
    let text = Text(content, FontFamily = "Test", FontSize = 20)
    change text
    text

let sizeIn (width: float) (build: unit -> Text) =
    let box = ElementHandle()
    Show(fun () ->
        let text = build ()
        text.Handle <- box
        Container(text, Width = width, AlignItems = AlignItems.Start)) |> ignore
    $"{N box.BorderBox.Width}x{N box.BorderBox.Height}"

let size content change = sizeIn 400 (fun () -> make content change)

// A focused text field and what it reports.
let field (change: TextEntry -> unit) (act: HeadlessWindowHost -> unit) =
    let log = List<string>()
    let host = Show(fun () ->
        let field = TextEntry(AutoFocus = true, Width = 200, FontFamily = "Test", OnChange = (fun value -> log.Add value))
        change field
        field)
    host.RenderFrame()
    act host
    host.RenderFrame()
    let editor = host.Input.Editor.Value
    Join(String.Join(" ", log), "=", editor.Text, editor.SelectionStart, editor.SelectionEnd)

// An editor after some commands: its text and selection.
let editIn (change: TextEditor -> unit) (text: string) (act: TextEditorController -> unit) =
    let editor = new TextEditorController(text)
    let host = Show(fun () ->
        let view = TextEditor(editor, AutoFocus = true, Width = 300, Height = 200, FontFamily = "Test", FontSize = 20)
        change view
        view)
    host.RenderFrame()
    act editor
    host.RenderFrame()
    Join(editor.Document.GetText().Replace("\n", "/").Replace("\t", ">"), editor.Selection.Anchor.Offset, editor.Selection.Active.Offset)

let edit text act = editIn ignore text act

let execute (editor: TextEditorController) (commands: TextCommandKind list) =
    for command in commands do editor.Execute(TextCommand command) |> ignore

let insert (editor: TextEditorController) text = editor.Execute(TextCommand.Insert text) |> ignore

let count (picture: WindowCapture) test = Seq.length (seq { for i in 0..4 .. picture.Pixels.Length - 1 do if test picture.Pixels[i] picture.Pixels[i + 1] then i })

let cases : (string * (unit -> string)) list = [
    "text-size", fun () -> Join(size "word" ignore, size "" ignore, size "one\ntwo" ignore, size "word" (fun t -> t.FontSize <- 40))
    "text-line-height", fun () -> Join(size "a" (fun t -> t.LineHeight <- 2), size "a\nb" (fun t -> t.LineHeight <- 1))
    "text-spacing", fun () -> Join(size "abcd" (fun t -> t.LetterSpacing <- 5), size "abcd" ignore)
    "text-wraps", fun () ->
        let text = "one two three four"
        let single = sizeIn 80 (fun () -> make text (fun t -> t.TextWrap <- TextWrap.NoWrap))
        Join(size text ignore, sizeIn 80 (fun () -> make text ignore), single.Split('x')[1])
    "text-long-word", fun () -> sizeIn 80 (fun () -> make "abcdefghijklmnopqrstuvwxyz" ignore)
    "text-line-limit", fun () ->
        let cut (t: Text) =
            t.TextMaxLines <- 1
            t.TextTrimming <- TextTrimming.Ellipsis
        Join(sizeIn 80 (fun () -> make "one two three four" (fun t -> t.TextMaxLines <- 2)), sizeIn 80 (fun () -> make "one two three four" cut))
    "text-same-width-as-measured", fun () ->
        let box = ElementHandle()
        Show(fun () -> Container(make "Measured text" (fun t -> t.Handle <- box), AlignItems = AlignItems.Start)) |> ignore
        Join((Text.Measure("Measured text", test).Width = box.BorderBox.Width), N(Text.Measure("one two three", test, 60).Height / Text.Measure("one", test).Height))
    "text-align", fun () ->
        [ TextAlign.Left; TextAlign.Center; TextAlign.Right; TextAlign.Start; TextAlign.End ]
        |> List.map (fun align ->
            let box = ElementHandle()
            Show(fun () ->
                make "ab" (fun t ->
                    t.Handle <- box
                    t.Width <- 200
                    t.TextAlign <- align)) |> ignore
            N(Math.Round(box.GetTextRangeRects(TextRange(0, 2)).[0].X)))
        |> String.concat " "
    "text-transform", fun () ->
        let width text (change: TextTransform) = size text (fun t -> t.TextTransform <- change)
        Join((width "abc" TextTransform.Uppercase = width "ABC" TextTransform.None), (width "ABC" TextTransform.Lowercase = width "abc" TextTransform.None),
            (width "abc" TextTransform.None = width "ABC" TextTransform.None))
    "text-weight-and-spans", fun () ->
        let plain = size "wide" ignore
        let spans (span: TextSpan) = sizeIn 400 (fun () -> Text(TextSpan "wi", span, FontFamily = "Test", FontSize = 20))
        Join(size "wide" (fun t -> t.FontWeight <- 900) <> plain, spans (TextSpan("de", Style(FontWeight = 900))) <> plain, (spans (TextSpan "de") = plain))
    "text-positions", fun () ->
        let box = ElementHandle()
        Show(fun () -> Container(make "one two" (fun t -> t.Handle <- box), Padding = 10, AlignItems = AlignItems.Start)) |> ignore
        let first = box.GetTextCaretRect(0).Value
        let last = box.GetTextCaretRect(7).Value
        Join(N first.X, N(box.GetTextCaretRect(0, TextCoordinateSpace.Element).Value.X), abs (last.X - box.RawBorderBox.Right) < 1.0, box.GetTextPositionAt(Point(first.X, 15)).Value.Offset,
            box.GetTextPositionAt(Point(390, 15)).Value.Offset, box.GetTextRangeRects(TextRange(0, 7)).Count)
    "text-rects-over-lines", fun () ->
        let box = ElementHandle()
        Show(fun () -> Container(make "one two three four" (fun t -> t.Handle <- box), Width = 80)) |> ignore
        $"{box.GetTextRangeRects(TextRange(0, 18)).Count}"
    "text-color-and-decoration", fun () ->
        let dark change =
            let picture = Show(fun () -> Container(make "lllll" change, Width = 100, Height = 40, BackgroundColor = Color.White)).Capture()
            count picture (fun red _ -> red < 128uy)
        let underline (t: Text) =
            t.Color <- Color.Black
            t.TextDecoration <- TextDecoration.Underline
        let shadow (t: Text) =
            t.Color <- Color.White
            t.TextShadow <- TextShadow(2, 2, 0, Color.Black)
        let outline (t: Text) =
            t.Color <- Color.White
            t.TextStrokeColor <- Color.Black
            t.TextStrokeWidth <- 2
        let plain = dark (fun t -> t.Color <- Color.Black)
        Join(plain > 0, dark underline > plain, dark (fun t -> t.Color <- Color.White), dark shadow > 0, dark outline > 0)
    "text-span-background", fun () ->
        let span = TextSpan("  ", Style(BackgroundColor = Color.Rgb(255, 0, 0)))
        let picture = Show(fun () -> Container(Text(span, TextSpan "  ", FontFamily = "Test", FontSize = 40), Width = 200, Height = 60, BackgroundColor = Color.White)).Capture()
        Join(Pixel(picture, 4, 20), Pixel(picture, 150, 20))
    "text-link", fun () ->
        let clicks = ref 0
        let click () = clicks.Value <- clicks.Value + 1
        let host = Show(fun () -> Text(TextSpan "go ", TextSpan("here", null, click), FontFamily = "Test", FontSize = 40))
        Click(host, 5, 20)
        let outside = clicks.Value
        Click(host, 90, 20)
        Press(host, Key.Tab)
        Press(host, Key.Enter)
        Join(outside, clicks.Value, host.Find(AccessibilityRole.Link).Name)
    "text-from-right-to-left", fun () ->
        let box = ElementHandle()
        Show(fun () ->
            make "אבג" (fun t ->
                t.Handle <- box
                t.Width <- 200
                t.Direction <- Direction.RightToLeft)) |> ignore
        Join(box.GetTextCaretRect(0).Value.X > box.GetTextCaretRect(3).Value.X)
    "text-with-emoji", fun () -> edit "a👨‍👩‍👧b" (fun editor -> execute editor [ TextCommandKind.MoveDocumentEnd; TextCommandKind.MoveLeft; TextCommandKind.DeleteBackward ])
    "font-sources", fun () ->
        let path = "../../../Goo.Tests/Assets/VendSans-VariableFont_wght.ttf"
        let font = FontSource.FromMemory("Other", File.ReadAllBytes path, 700, true)
        let before = font.IsRegistered
        font.Register()
        let after = font.IsRegistered
        let info = Join(font.Family, font.Weight, font.Italic)
        font.Dispose()
        Join(before, after, info, font.IsDisposed, Error(fun () -> FontSource.FromPath("None", "nothing.ttf")) <> "None", Error(fun () -> FontSource.FromMemory("Bad", [| 1uy; 2uy; 3uy |]).Register()) <> "None")
    "field-types", fun () -> field ignore _.TypeText("ab")
    "field-controlled-value", fun () -> field (fun field -> field.Value <- "fixed") _.TypeText("x")
    "field-default-value", fun () ->
        field (fun field -> field.DefaultValue <- "start") (fun host ->
            Press(host, Key.End)
            host.TypeText "!")
    "field-keys", fun () ->
        field (fun field -> field.DefaultValue <- "one two") (fun host ->
            Press(host, Key.End)
            Press(host, Key.Backspace)
            Press(host, Key.Left, KeyModifiers.Shift)
            Press(host, Key.Home)
            Press(host, Key.Delete)
            Press(host, Key.Right, KeyModifiers.Shift))
    "field-undo", fun () ->
        field (fun field -> field.DefaultValue <- "a") (fun host ->
            Press(host, Key.End)
            host.TypeText "b"
            Press(host, Key.Z, KeyModifiers.Primary)
            Press(host, Key.Z, KeyModifiers.Primary ||| KeyModifiers.Shift))
    "field-select-all", fun () ->
        field (fun field -> field.DefaultValue <- "abc") (fun host ->
            Press(host, Key.A, KeyModifiers.Primary)
            host.TypeText "z")
    "field-read-only", fun () ->
        let change (field: TextEntry) =
            field.DefaultValue <- "abc"
            field.ReadOnly <- true
        field change (fun host ->
            host.TypeText "z"
            Press(host, Key.Backspace))
    "field-submit", fun () ->
        let sent = ref ""
        let change (field: TextEntry) =
            field.DefaultValue <- "abc"
            field.OnSubmit <- fun value -> sent.Value <- sent.Value + value
        let result = field change (fun host -> Press(host, Key.Enter))
        Join(result, sent.Value)
    "field-line-breaks", fun () -> field ignore (fun host -> host.Window.Input.Execute(TextCommand(TextCommandKind.Paste, "a\nb\r\nc")) |> ignore)
    "field-password", fun () ->
        let host = Show(fun () -> TextEntry(AutoFocus = true, DefaultValue = "secret", Password = true, Width = 200))
        host.RenderFrame()
        let node = host.Find AccessibilityRole.TextInput
        Join(node.Value, node.IsPassword, host.Input.Editor.Value.IsPassword, host.Window.Input.Execute(TextCommand TextCommandKind.Copy))
    "field-escape", fun () ->
        let keys = List<Key>()
        let down (e: KeyEvent) =
            keys.Add e.Key
            true
        let host = Show(fun () -> Container(TextEntry(AutoFocus = true, DefaultValue = "a"), OnKeyDown = down))
        host.RenderFrame()
        host.TypeText "b"
        Press(host, Key.Escape)
        Join(String.Join("", keys), host.Input.Editor.Value.Text)
    "field-cancel-edit", fun () ->
        let last = ref ""
        let host = Show(fun () -> TextEntry(AutoFocus = true, DefaultValue = "a", OnChange = (fun value -> last.Value <- value)))
        host.RenderFrame()
        host.TypeText "b"
        let typed = last.Value
        host.Window.Input.Execute(TextCommand TextCommandKind.CancelEdit) |> ignore
        host.RenderFrame()
        Join(typed, last.Value, not host.Input.Editor.HasValue)
    "field-composition", fun () ->
        field (fun field -> field.DefaultValue <- "x") (fun host ->
            Press(host, Key.End)
            host.Input.SetComposition("ka", 2, 0) |> ignore
            host.RenderFrame()
            host.Input.CommitText "か" |> ignore)
    "field-double-click", fun () ->
        field (fun field -> field.DefaultValue <- "one two") (fun host ->
            Click(host, 5, 8)
            Click(host, 5, 8))
    "field-placeholder", fun () ->
        let reds value =
            let entry () = TextEntry(DefaultValue = value, Placeholder = "████", PlaceholderColor = Color.Rgb(255, 0, 0), Color = Color.Rgb(0, 0, 255), FontFamily = "Test", FontSize = 40, Width = 200)
            let picture = Show(fun () -> Container(Container(entry ()), Width = 300, Height = 100, BackgroundColor = Color.White)).Capture()
            count picture (fun red green -> red > 200uy && green < 50uy)
        Join(reds "" > 0, reds "x" > 0)
    "field-options", fun () ->
        let host = Show(fun () -> TextEntry(AutoFocus = true, InputOptions = TextInputOptions(InputPurpose.Email, EnterAction.Send, [| "email" |])))
        host.RenderFrame()
        let options = host.Input.Editor.Value.InputOptions.Value
        Join(options.Purpose, options.EnterAction, options.AutofillHints[0])
    "editor-moves", fun () ->
        [ TextCommandKind.MoveLeft; TextCommandKind.MoveRight; TextCommandKind.MoveUp; TextCommandKind.MoveDown; TextCommandKind.MoveWordLeft; TextCommandKind.MoveWordRight
          TextCommandKind.MoveLineStart; TextCommandKind.MoveLineEnd; TextCommandKind.MoveDocumentStart; TextCommandKind.MoveDocumentEnd ]
        |> List.map (fun move ->
            let result =
                edit "one two\nabc def\nxyz uvw" (fun editor ->
                    editor.Selection <- TextSelection(12, 12)
                    execute editor [ move ])
            Array.last (result.Split ' '))
        |> String.concat " | "
    "editor-extends-the-selection", fun () -> edit "one two" (fun editor -> editor.Execute(TextCommand(TextCommandKind.MoveWordRight, extendSelection = true)) |> ignore)
    "editor-deletes", fun () ->
        [ TextCommandKind.DeleteBackward; TextCommandKind.DeleteForward; TextCommandKind.DeleteWordBackward; TextCommandKind.DeleteWordForward ]
        |> List.map (fun delete ->
            edit "one two six" (fun editor ->
                editor.Selection <- TextSelection(5, 5)
                execute editor [ delete ]))
        |> String.concat " | "
    "editor-selects", fun () ->
        [ TextCommandKind.SelectAll; TextCommandKind.SelectWord; TextCommandKind.SelectLine ]
        |> List.map (fun select ->
            edit "one two\nabc" (fun editor ->
                editor.Selection <- TextSelection(5, 5)
                execute editor [ select ]))
        |> String.concat " | "
    "editor-undo-and-redo", fun () ->
        edit "a" (fun editor ->
            execute editor [ TextCommandKind.MoveDocumentEnd ]
            insert editor "b"
            editor.BreakUndoGroup()
            insert editor "c"
            execute editor [ TextCommandKind.Undo; TextCommandKind.Undo; TextCommandKind.Redo ])
    "editor-indents", fun () ->
        let lines =
            edit "a\nb" (fun editor ->
                editor.Selection <- TextSelection(0, 3)
                execute editor [ TextCommandKind.Indent ])
        let spaces =
            edit "a" (fun editor ->
                editor.UseTabs <- false
                editor.IndentWidth <- 2
                execute editor [ TextCommandKind.InsertTab ])
        let back =
            edit "\t\ta" (fun editor ->
                editor.Selection <- TextSelection(3, 3)
                execute editor [ TextCommandKind.Outdent ])
        Join(lines, spaces, back)
    "editor-overwrites", fun () ->
        edit "abc" (fun editor ->
            execute editor [ TextCommandKind.ToggleOverwrite ]
            insert editor "x")
    "editor-read-only", fun () ->
        editIn (fun view -> view.ReadOnly <- true) "abc" (fun editor ->
            insert editor "x"
            execute editor [ TextCommandKind.Undo; TextCommandKind.Cut ])
    "editor-command-is-taken", fun () ->
        let taken = ref false
        let result = editIn (fun view -> view.OnCommand <- fun command -> command.Kind = TextCommandKind.Insert) "abc" (fun editor -> taken.Value <- editor.Execute(TextCommand.Insert "x"))
        Join(result, taken.Value)
    "editor-without-a-window", fun () ->
        let editor = new TextEditorController("abc")
        Join(editor.IsFocused, editor.Execute(TextCommand.Insert "x"), editor.Document.GetText(), editor.Execute(TextCommand TextCommandKind.Copy), editor.Execute(TextCommand TextCommandKind.Cut), editor.Document.GetText())
    "editor-reports-changes", fun () ->
        let log = ref ""
        let report (change: TextDocumentChange) =
            let first = change.Changes[0]
            log.Value <- Join(first.Range.Start, first.Range.Length, first.InsertedText, change.AfterVersion - change.BeforeVersion)
        editIn (fun view -> view.OnChange <- report) "abc" (fun editor -> insert editor "xy") |> ignore
        log.Value
    "editor-types-and-splits-lines", fun () ->
        let editor = new TextEditorController()
        let host = Show(fun () -> TextEditor(editor, AutoFocus = true, Width = 200, Height = 100))
        host.RenderFrame()
        host.TypeText "ab"
        Press(host, Key.Enter)
        host.TypeText "c"
        Press(host, Key.Tab)
        editor.Document.GetText().Replace("\n", "/").Replace("\t", ">")
    "editor-tab-leaves-a-form", fun () ->
        let button = ElementHandle()
        let host = Show(fun () -> Column(TextEditor(new TextEditorController(), AutoFocus = true, AcceptsTab = false, Height = 50), Button(Handle = button)))
        host.RenderFrame()
        Press(host, Key.Tab)
        $"{button.IsFocused}"
    "editor-scrolls-to-the-caret", fun () ->
        let editor = new TextEditorController(String.Join("\n", [ 0..199 ]))
        let box = ElementHandle()
        let host = Show(fun () -> TextEditor(editor, Handle = box, AutoFocus = true, Width = 200, Height = 100, FontFamily = "Test", FontSize = 20))
        host.RenderFrame()
        execute editor [ TextCommandKind.MoveDocumentEnd ]
        Frames(host, 60)
        Join(box.IsAtEndY, box.ScrollOffset.Y > 1000.0)
    "editor-line-heights", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        let change (t: Text) =
            t.Handle <- a
            t.LineHeight <- 1.5
        Show(fun () -> Container(make "one\ntwo" change, Width = 300, AlignItems = AlignItems.Start)) |> ignore
        let text = a.BorderBox.Height
        Show(fun () -> TextEditor(new TextEditorController("one\ntwo\nsix"), Handle = b, Width = 300, Height = 300, FontFamily = "Test", FontSize = 20, LineHeight = 1.5)) |> ignore
        Join(N text, N(b.GetTextCaretRect(4).Value.Y - b.GetTextCaretRect(0).Value.Y))
    "editor-layers", fun () ->
        let editor = new TextEditorController("one two three")
        let layer = new TextPresentationLayer(editor.Document)
        layer.SetStyle("bold", TextRange(4, 3), Style(FontWeight = 900))
        let host = Show(fun () -> TextEditor(editor, Layers = [| layer |], AutoFocus = true, Width = 300, Height = 100))
        host.RenderFrame()
        insert editor "new "
        let moved = layer.GetStyles().[0].Range.Start
        Join(moved, layer.RemoveStyle "bold", layer.RemoveStyle "bold", layer.GetStyles().Count)
    "editor-hides-and-replaces", fun () ->
        let editor = new TextEditorController("one two three")
        let layer = new TextPresentationLayer(editor.Document)
        let box = ElementHandle()
        let host = Show(fun () -> TextEditor(editor, Handle = box, Layers = [| layer |], Width = 300, Height = 100, FontFamily = "Test", FontSize = 20))
        let last () =
            Frames(host, 2)
            box.GetTextCaretRect(13).Value.X
        let plain = last ()
        layer.SetHiddenRange("hide", TextRange(3, 4))
        let hidden = last ()
        layer.Remove "hide" |> ignore
        layer.SetReplacement("replace", TextRange(0, 3), "a much longer text")
        let replaced = last ()
        layer.Clear()
        Join(hidden < plain, replaced > plain, (last () = plain), editor.Document.GetText())
    "editor-shows-elements", fun () ->
        let editor = new TextEditorController("one two\nthree")
        let layer = new TextPresentationLayer(editor.Document)
        let ``inline``, block = ElementHandle(), ElementHandle()
        layer.SetInlineSlot("inline", TextRange(3, 1), Container(Handle = ``inline``, Width = 40, Height = 10))
        layer.SetBlockSlot("block", TextRange(8, 5), Container(Handle = block, Height = 50))
        Show(fun () -> TextEditor(editor, Layers = [| layer |], Width = 300, Height = 200, FontFamily = "Test", FontSize = 20)).RenderFrame()
        Join(N ``inline``.BorderBox.Width, N ``inline``.BorderBox.Height, N block.BorderBox.Height, block.BorderBox.Y > ``inline``.BorderBox.Y)
    "editor-password-purpose", fun () -> Error(fun () -> Show(fun () -> TextEditor(new TextEditorController(), InputOptions = TextInputOptions InputPurpose.Password)))
    "field-text-input-client", fun () -> Error(fun () -> Show(fun () -> TextEntry(Ime = TextIme ignore)))
    "document-edits", fun () ->
        let document = TextDocument "one\ntwo"
        let versions = List<int64>()
        document.add_Changed(fun change -> versions.Add change.AfterVersion)
        document.Apply(TextChange(TextRange(3, 1), " ")) |> ignore
        document.ApplyTransaction [| TextChange(TextRange(0, 3), "1"); TextChange(TextRange(4, 3), "2") |] |> ignore
        let text = document.GetText()
        document.Undo() |> ignore
        Join(text, "|", document.GetText(), document.CanUndo, document.CanRedo, String.Join("", versions).Length, document.Length, Error(fun () -> document.Apply(TextChange(TextRange(50, 1), ""))))
    "document-lines", fun () ->
        let document = TextDocument "one\r\ntwo\n\nfour"
        Join(document.LineCount, document.GetLineText 1, document.GetLineRange(1).Start, document.GetLineIndex 6, document.GetLineText(2).Length, document.GetText(TextRange(0, 3)))
    "document-snapshot", fun () ->
        let document = TextDocument "abc"
        let old = document.Snapshot()
        document.Apply(TextChange(TextRange(0, 1), "x")) |> ignore
        Join(old.GetText(), document.Snapshot().GetText(), old.Version < document.Version, old.LineCount, old.Length)
    "document-undo-group", fun () ->
        let document = TextDocument()
        using (document.UndoGroup()) (fun _ -> for i in 0..2 do document.Apply(TextChange(TextRange(i, 0), $"{i}")) |> ignore)
        document.BreakUndoGroup()
        document.Apply(TextChange(TextRange(3, 0), "z")) |> ignore
        document.Undo() |> ignore
        let one = document.GetText()
        document.Undo() |> ignore
        Join(one, "|", document.GetText(), document.Redo(), document.GetText())
    "rich-text-copy", fun () ->
        let fragment = RichTextFragment("one two", [| TextStyleRange(4, 3, Style(FontWeight = 700), "bold") |])
        let data = RichTextCodec.Write fragment
        let read = data.Representations |> Seq.map (fun r -> RichTextCodec.TryRead(r.ContentType, r.Bytes)) |> Seq.find (fun r -> not (isNull r) && r.Styles.Count > 0)
        let bold = (read.Styles |> Seq.filter (fun s -> s.Style.FontWeight = Nullable 700.0) |> Seq.exactlyOne).Range
        let broken =
            match RichTextCodec.TryRead("text/html", [| 255uy |]) with
            | null -> -1
            | fragment -> fragment.Styles.Count
        Join(read.Text, bold.Start, bold.Length, broken, RichTextFragment.Empty.Text.Length)
    "rich-text-paste", fun () ->
        let editor = new TextEditorController("one ")
        let layer = new TextPresentationLayer(editor.Document)
        Show(fun () -> TextEditor(editor, RichTextLayer = layer, Layers = [| layer |], Width = 200, Height = 100)) |> ignore
        editor.Selection <- TextSelection(4, 4)
        let replaced = editor.ReplaceSelection(layer, "two", [| TextStyleRange(0, 3, Style(FontWeight = 700)) |])
        Join(replaced, editor.Document.GetText(), layer.GetStyles().[0].Range.Start, editor.Selection.Active.Offset)
]

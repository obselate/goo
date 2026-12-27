// Text selection, composition, commands and drags in more depth.
module Editing

open System
open System.Collections.Generic
open System.Text
open System.Threading
open Goo
open Goo.Embedding
open type Kit

let red = Color.Rgb(255, 0, 0)
let bold = Style(FontWeight = 700)

let editWith (change: TextEditor -> unit) (text: string) =
    let editor = new TextEditorController(text)
    let host = Show(fun () ->
        let view = TextEditor(editor, AutoFocus = true, Width = 300, Height = 200, FontFamily = "Test", FontSize = 20)
        change view
        view)
    host.RenderFrame()
    host, editor

let edit text = editWith ignore text

let state (editor: TextEditorController) =
    let text = editor.Document.GetText().Replace("\n", "|")
    $"{text}[{editor.Selection.Anchor.Offset}-{editor.Selection.Active.Offset}]"

let fieldState (host: HeadlessWindowHost) =
    let now = host.Input.Editor.Value
    $"{now.Text}[{now.SelectionStart}-{now.SelectionEnd}]"

let composed (host: HeadlessWindowHost) =
    let now = host.Input.Editor.Value
    if now.CompositionStart >= 0 then now.Text[now.CompositionStart .. now.CompositionEnd - 1] else "none"

let composing (editor: TextEditorController) = if editor.Composition.HasValue then editor.Composition.Value.Text else null

// The text that a mouse selects between two places.
let copied (build: unit -> Blob) (select: HeadlessWindowHost -> unit) =
    let host = Show(fun () -> Container(build (), AlignItems = AlignItems.Start))
    host.RenderFrame()
    select host
    let text = host.Window.Input.SelectedText
    if String.IsNullOrEmpty text then "nothing" else text.Replace("\n", "|")

let words (text: string) : Blob = Text(text, Selectable = true, FontFamily = "Test", FontSize = 20)

// Drags an item over a target and then does something else.
let drag (finish: HeadlessWindowHost -> unit) =
    let log = List<string>()
    let source = DragSource((fun _ -> DragData("item", DragEffect.Copy)), fun e -> log.Add $"end:{e.Kind}:{e.Effect}")
    let target = DropTarget((fun _ -> DragEffect.Copy), fun e -> if e.Kind <> DragEventKind.Move then log.Add $"{e.Kind}")
    let host = Show(fun () -> Row(Container(Width = 100, Height = 100, DragSource = source), Container(Width = 100, Height = 100, DropTarget = target)))
    Down(host, 50, 50)
    Move(host, 80, 50)
    Move(host, 150, 50)
    finish host
    Up(host, 150, 50)
    String.Join(" ", log)

let cases : (string * (unit -> string)) list = [
    "composition-in-an-editor", fun () ->
        let host, editor = edit "abcdef"
        editor.Selection <- TextSelection(1, 3)
        host.Input.SetComposition("xyz", 1, 1) |> ignore
        host.RenderFrame()
        let first = Join(state editor, composing editor, composed host)
        host.Input.SetComposition("w", 1, 0) |> ignore
        host.Input.FinishComposition() |> ignore
        host.RenderFrame()
        let finished = Join(state editor, not editor.Composition.HasValue)
        Press(host, Key.Z, KeyModifiers.Primary)
        Join(first, finished, state editor)
    "composition-is-canceled", fun () ->
        let host, editor = edit "abc"
        host.Input.SetComposition("x", 1, 0) |> ignore
        let asked = host.Input.CancelComposition()
        host.RenderFrame()
        Join(asked, state editor, host.Input.CancelComposition(), host.Input.FinishComposition(), editor.Document.CanUndo)
    "composition-of-existing-text", fun () ->
        let host, editor = edit "hello world"
        let set = host.Input.SetCompositionRange(6, 11)
        let text = composing editor
        host.Input.SetComposition("there", 5, 0) |> ignore
        host.Input.CommitText "there!" |> ignore
        host.RenderFrame()
        Join(set, text, state editor, host.Input.SetCompositionRange(5, 99), host.Input.SetCompositionRange(3, 1))
    "composition-and-nearby-text", fun () ->
        let host, editor = edit "abcdef"
        editor.Selection <- TextSelection(3, 3)
        host.Input.SetComposition("xy", 2, 0) |> ignore
        let asked = host.Input.DeleteSurroundingText(1, 2)
        host.RenderFrame()
        let during = Join(asked, state editor, composing editor)
        host.Input.CommitText "z" |> ignore
        host.RenderFrame()
        Join(during, state editor)
    "composition-in-a-field", fun () ->
        let log = List<string>()
        let host = Show(fun () -> TextEntry(AutoFocus = true, DefaultValue = "abcdef", OnChange = (fun value -> log.Add $"{value},")))
        host.RenderFrame()
        let set = host.Input.SetCompositionRange(1, 3)
        let during = composed host
        host.Input.SetComposition("X", 1, 0) |> ignore
        host.Input.DeleteSurroundingText(1, 1) |> ignore
        host.Input.FinishComposition() |> ignore
        host.RenderFrame()
        let finished = fieldState host
        host.Input.SetComposition("q", 1, 0) |> ignore
        host.Input.CancelComposition() |> ignore
        host.RenderFrame()
        Join(set, during, finished, fieldState host, String.Join("", log))
    "composition-in-a-field-with-a-fixed-value", fun () ->
        let host = Show(fun () -> TextEntry("abc", ignore, AutoFocus = true))
        host.RenderFrame()
        host.Input.SetComposition("x", 1, 0) |> ignore
        host.RenderFrame()
        let during = fieldState host
        host.Input.CommitText "x" |> ignore
        Frames(host, 2)
        Join(during, fieldState host)
    "composition-in-read-only-text", fun () ->
        let host, editor = editWith (fun view -> view.ReadOnly <- true) "abc"
        host.Input.CommitText "y" |> ignore
        Join(host.Input.SetComposition("x", 1, 0), host.Input.DeleteSurroundingText(1, 1), state editor)
    "keys-while-composing", fun () ->
        let log = List<string>()
        let down (e: KeyEvent) =
            log.Add $"{e.IsComposing}:{e.Is Key.F5} "
            false
        let host = Show(fun () -> Container(TextEntry(AutoFocus = true), OnKeyDown = down))
        host.RenderFrame()
        Press(host, Key.F5)
        host.Input.SetComposition("x", 1, 0) |> ignore
        host.RenderFrame()
        Press(host, Key.F5)
        String.Join("", log)
    "focus-lost-while-composing", fun () ->
        let other = ElementHandle()
        let text = ref ""
        let host = Show(fun () -> Column(TextEntry(AutoFocus = true, OnChange = (fun value -> text.Value <- value)), Button(Handle = other)))
        host.RenderFrame()
        host.Input.SetComposition("ab", 2, 0) |> ignore
        host.RenderFrame()
        other.Focus() |> ignore
        Frames(host, 2)
        Join($"[{text.Value}]", not host.Input.Editor.HasValue, other.IsFocused)
    "password-with-emoji", fun () ->
        let picture value = Show(fun () -> TextEntry(Password = true, DefaultValue = value, Width = 300, FontFamily = "Test")).Capture().Pixels
        let last value =
            let host = Show(fun () -> TextEntry(AutoFocus = true, Password = true, DefaultValue = value, Width = 300, FontFamily = "Test"))
            Press(host, Key.End)
            host.Input.Editor.Value.CaretArea.X
        Join((picture "a👍🏽b" = picture "abc"), (picture "abcd" = picture "abc"), (last "a👍🏽b" = last "abc"))
    "select-with-the-mouse", fun () ->
        copied (fun () -> words "one two three") (fun host ->
            Down(host, 1, 10)
            Move(host, 200, 10)
            Up(host, 200, 10))
    "select-a-word-and-a-line", fun () ->
        let select = copied (fun () -> words "one twotwo three\nnext")
        let clicks count (host: HeadlessWindowHost) =
            for _ in 1..count do
                Down(host, 50, 10)
                Up(host, 50, 10)
        let dragged host =
            clicks 1 host
            Down(host, 50, 10)
            Move(host, 100, 10)
            Up(host, 100, 10)
        Join(select (clicks 2), select (clicks 3), select dragged)
    "select-with-keys", fun () ->
        copied (fun () -> words "one two three") (fun host ->
            Down(host, 1, 10)
            Move(host, 20, 10)
            Up(host, 20, 10)
            Press(host, Key.Right, KeyModifiers.Shift)
            Press(host, Key.End, KeyModifiers.Shift))
    "select-with-shift-and-a-click", fun () ->
        copied (fun () -> words "one two three") (fun host ->
            Down(host, 1, 10)
            Up(host, 1, 10)
            host.Input.PointerPress(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 1f)
            host.Input.PointerRelease(1, PointerDevice.Mouse, 100, 10, PointerButton.Primary, KeyModifiers.Shift, 0f)
            host.RenderFrame())
    "select-over-several-texts", fun () ->
        copied (fun () -> Column(words "first", Container(words "second"), words "third")) (fun host ->
            Down(host, 15, 5)
            Move(host, 25, 60)
            Up(host, 25, 60))
    "select-and-scroll", fun () ->
        let area = ElementHandle()
        let host = Show(fun () -> Container(Children = [| for i in 0..39 -> words $"line {i}" |], Handle = area, Height = 100, Overflow = Overflow.Scroll))
        Down(host, 5, 10)
        Move(host, 30, 140)
        Frames(host, 60)
        Up(host, 30, 140)
        Join(area.ScrollOffset.Y > 50.0, host.Window.Input.SelectedText.Contains "line 5")
    "select-in-a-turned-text", fun () ->
        let selected =
            copied (fun () -> Container(words "one two three", Margin = 100.0, Transform = Transform.Rotation 90)) (fun host ->
                Down(host, 160, 60)
                for y in 80..20..240 do Move(host, 160, y)
                Up(host, 160, 240))
        if selected = "nothing" then "nothing" else "some text"
    "words-in-an-editor-by-mouse", fun () ->
        let host, editor = edit "one twotwo three\nnext line"
        Down(host, 60, 10)
        Up(host, 60, 10)
        Down(host, 60, 10)
        let word = state editor
        Move(host, 130, 10)
        Up(host, 130, 10)
        let more = state editor
        for _ in 1..3 do
            Down(host, 20, 40)
            Up(host, 20, 40)
        Join(word, more, state editor)
    "position-in-a-field-and-an-editor", fun () ->
        let field, editor = ElementHandle(), ElementHandle()
        let controller = new TextEditorController("one\ntwo")
        let host = Show(fun () ->
            Column(
                TextEntry(Handle = field, DefaultValue = "one two", Width = 200, FontFamily = "Test", FontSize = 20),
                TextEditor(controller, Handle = editor, Width = 200, Height = 100, FontFamily = "Test", FontSize = 20)))
        host.RenderFrame()
        let rects (box: ElementHandle) length = box.GetTextRangeRects(TextRange(0, length)).Count
        let caret = editor.GetTextCaretRect(5).Value
        Join(field.GetTextPositionAt(Point(2, 10), TextCoordinateSpace.Element).Value.Offset, field.GetTextPositionAt(Point(190, 10), TextCoordinateSpace.Element).Value.Offset, rects field 3,
            editor.GetTextPositionAt(Point(caret.X, caret.Y + 2.0)).Value.Offset, rects editor 6, rects editor 0, not (editor.GetTextCaretRect(99).HasValue), rects field 99)
    "text-of-both-directions", fun () ->
        let box = ElementHandle()
        let host = Show(fun () -> TextEntry(Handle = box, AutoFocus = true, DefaultValue = "ab אבג cd", Width = 300, FontSize = 20))
        Press(host, Key.Home)
        let visited = [ for _ in 1..15 do
                            Press(host, Key.Right)
                            host.Input.Editor.Value.SelectionStart ]
        Join(String.Join(",", visited |> List.distinct |> List.sort), List.last visited, box.GetTextRangeRects(TextRange(1, 4)).Count)
    "lines-that-break-at-numbers", fun () ->
        let least (text: string) =
            let box = ElementHandle()
            Show(fun () -> Container(Text(text, Handle = box, Width = Length.MinContent, FontFamily = "Test", FontSize = 20), AlignItems = AlignItems.Start)) |> ignore
            box.BorderBox.Width
        let longestPart =
            [ "a 12.5% b", "12.5%"
              "$1,000.50 x", "$1,000.50"
              "i (MM) i", "(MM)"
              "MM-ii c", "MM-"
              "i “MM” i", "“MM”"
              "i M\u00a0M i", "M\u00a0M"
              "i 2024-12-26 i", "2024-12-26"
              "日本語", "日" ]
        String.Join(" ", [ for text, part in longestPart -> abs (least text - least part) <= 1.0 ])
    "rich-text-that-is-cut", fun () ->
        let cut (text: string) (direction: Direction) =
            let box = ElementHandle()
            Show(fun () ->
                Text(TextSpan text, TextSpan " more words here", Handle = box, Width = 80, Direction = direction, TextWrap = TextWrap.NoWrap, TextTrimming = TextTrimming.Ellipsis, FontSize = 20)) |> ignore
            N box.BorderBox.Width
        Join(cut "some" Direction.LeftToRight, cut "אבג" Direction.RightToLeft)
    "text-that-fades-out", fun () ->
        let at (trimming: TextTrimming) =
            let build () : Blob =
                let text = Text("MMMMMMMMMMMMMMMM", Width = 100, TextWrap = TextWrap.NoWrap, TextTrimming = trimming, FontFamily = "Test", FontSize = 40, FontWeight = 900, Color = Color.Black)
                Container(text, BackgroundColor = Color.White, AlignItems = AlignItems.Start)
            let picture = Show(build, 200, 60).Capture()
            let dark first last = Seq.length (seq { for x in first .. last - 1 do for y in 0..59 do if String.CompareOrdinal(Pixel(picture, x, y), "303030") < 0 then x })
            Join(dark 0 60 > 100, dark 92 100 > 10, dark 101 200)
        Join(at TextTrimming.Fade, at TextTrimming.None)
    "placeholder-that-changes", fun () ->
        let words = State<string> "first"
        let editor = new TextEditorController()
        let host = Show(fun () -> Column(TextEntry(Placeholder = words.Value), TextEditor(editor, Placeholder = words.Value, Height = 50)))
        host.RenderFrame()
        let before = host.Capture().Pixels
        words.Value <- "second"
        Frames(host, 2)
        Join(before <> host.Capture().Pixels)
    "editor-up-and-down", fun () ->
        let host, editor = edit "a long first line\nab\n\nanother long line"
        editor.Selection <- TextSelection(9, 9)
        let after key =
            Press(host, key)
            $"{editor.Selection.Active.Offset} "
        String.Join("", List.map after [ Key.Down; Key.Down; Key.Down; Key.Down; Key.Up; Key.Up; Key.Up; Key.Up ])
    "editor-over-replaced-text", fun () ->
        let editor = new TextEditorController("one two three")
        let layer = new TextPresentationLayer(editor.Document)
        let host = Show(fun () -> TextEditor(editor, Layers = [| layer |], AutoFocus = true, Width = 300, Height = 100, FontFamily = "Test", FontSize = 20))
        layer.SetReplacement("r", TextRange(4, 3), "2")
        Frames(host, 2)
        Press(host, Key.Home, KeyModifiers.Primary)
        let log = [ for _ in 1..7 do
                        Press(host, Key.Right)
                        $"{editor.Selection.Active.Offset} " ]
        Press(host, Key.Left)
        Press(host, Key.Left)
        Press(host, Key.Left, KeyModifiers.Shift)
        Join(String.Join("", log), state editor)
    "layers-follow-the-edits", fun () ->
        let document = TextDocument "one two three four"
        let layer = new TextPresentationLayer(document)
        layer.SetStyle("one", TextRange(0, 3), bold)
        layer.SetStyle("three", TextRange(8, 5), bold)
        layer.SetStyle("four", TextRange(14, 4), bold)
        layer.SetHiddenRange("hidden", TextRange(4, 3))
        let now () = String.Join(",", [ for style in layer.GetStyles() -> $"{style.Key}:{style.Range.Start}+{style.Range.Length}" ])
        document.Apply(TextChange(TextRange(10, 1), "XY")) |> ignore
        let cut = now ()
        document.Apply(TextChange(TextRange(0, 8), "")) |> ignore
        let gone = now ()
        let hidden = layer.RemoveProjection "hidden"
        document.Undo() |> ignore
        let styles = layer.GetStyles()
        Join(cut, gone, hidden, styles[0].Range.Length, styles[2].Range.Start, document.GetText())
    "undo-gives-a-style-its-range-back", fun () ->
        let document = TextDocument "one two three four"
        let layer = new TextPresentationLayer(document)
        layer.SetStyle("three", TextRange(8, 5), bold)
        document.Apply(TextChange(TextRange(10, 6), "XY")) |> ignore
        document.Undo() |> ignore
        let range = (Seq.exactlyOne (layer.GetStyles())).Range
        Join(document.GetText(), range.Start, range.Length)
    "layers-that-overlap", fun () ->
        let editor = new TextEditorController("one two three")
        let a, b, other = new TextPresentationLayer(editor.Document), new TextPresentationLayer(editor.Document), new TextPresentationLayer(TextDocument())
        a.SetReplacement("a", TextRange(0, 5), "x")
        b.SetHiddenRange("b", TextRange(4, 3))
        Join(Error(fun () -> a.SetHiddenRange("c", TextRange(3, 4))), Error(fun () -> Show(fun () -> TextEditor(editor, Layers = [| a; b |]))), Error(fun () -> a.SetStyle("s", TextRange(10, 9), Style())),
            Error(fun () -> TextEditor(editor, Layers = [| other |])))
    "editor-in-rich-text", fun () ->
        let editor = new TextEditorController("plain")
        let layer = new TextPresentationLayer(editor.Document)
        let host = Windows.openWindow (fun () -> TextEditor(editor, RichTextLayer = layer, Layers = [| layer |], AutoFocus = true, Width = 300, Height = 100))
        let wait milliseconds (ready: unit -> bool) =
            SpinWait.SpinUntil((fun () ->
                host.Pump()
                ready ()), TimeSpan.FromMilliseconds(milliseconds: float)) |> ignore
        host.Clip <- RichTextCodec.Write(RichTextFragment("bold", [| TextStyleRange("k", TextRange(1, 2), bold) |]))
        editor.Selection <- TextSelection(5, 5)
        host.Window.Input.Execute(TextCommand.PasteFromClipboard()) |> ignore
        wait 3000 (fun () -> editor.Document.Length > 5)
        let style = layer.GetStyles() |> Seq.filter (fun style -> style.Style.FontWeight = Nullable 700) |> Seq.exactlyOne
        editor.Selection <- TextSelection(4, 8)
        editor.Execute(TextCommand TextCommandKind.Copy) |> ignore
        wait 1000 (fun () -> host.Clip.Representations |> Seq.exists (fun part -> (Encoding.UTF8.GetString part.Bytes.Span).Contains "nbol"))
        let copied = host.Clip.Representations |> Seq.map (fun part -> RichTextCodec.TryRead(part.ContentType, part.Bytes)) |> Seq.find (fun read -> not (isNull read) && read.Styles.Count > 0)
        editor.Execute(TextCommand TextCommandKind.Cut) |> ignore
        wait 3000 (fun () -> editor.Document.Length < 9)
        Join(style.Range.Start, style.Range.Length, copied.Text, copied.Styles.Count, state editor)
    "drag-goes-on-after-escape", fun () -> drag (fun host -> Press(host, Key.Escape))
    "drag-is-canceled-by-code", fun () ->
        drag (fun host ->
            host.Input.CancelDrag() |> ignore
            host.RenderFrame())
    "drag-over-nothing", fun () ->
        drag (fun host ->
            Move(host, 350, 250)
            Up(host, 350, 250))
    "drag-with-keys-held", fun () ->
        let log = List<string>()
        let source = DragSource((fun _ -> DragData("item", DragEffect.Copy ||| DragEffect.Move)), fun e -> log.Add $"end:{e.Effect}")
        let target = DropTarget(fun e -> if e.Modifiers.HasFlag KeyModifiers.Shift then DragEffect.Move else DragEffect.Copy)
        let host = Show(fun () -> Row(Container(Width = 100, Height = 100, DragSource = source), Container(Width = 100, Height = 100, DropTarget = target)))
        Down(host, 50, 50)
        Move(host, 80, 50)
        Move(host, 150, 50)
        host.Input.KeyPress(Key.ShiftLeft, KeyModifiers.Shift)
        host.RenderFrame()
        host.Input.PointerRelease(1, PointerDevice.Mouse, 150, 50, PointerButton.Primary, KeyModifiers.Shift, 0f)
        host.RenderFrame()
        String.Join(" ", log)
    "drag-target-that-goes-away", fun () ->
        let there = State<bool> true
        let log = List<string>()
        let source = DragSource((fun _ -> DragData("item", DragEffect.Copy)), fun e -> log.Add $"end:{e.Kind}")
        let target = DropTarget((fun _ -> DragEffect.Copy), fun e -> if e.Kind <> DragEventKind.Move then log.Add $"{e.Kind}")
        let host = Show(fun () ->
            Row(Container(Width = 100, Height = 100, DragSource = source), (if there.Value then Container(Width = 100, Height = 100, DropTarget = target) else Container())))
        Down(host, 50, 50)
        Move(host, 80, 50)
        Move(host, 150, 50)
        there.Value <- false
        Frames(host, 2)
        Up(host, 150, 50)
        String.Join(" ", log)
    "fast-touch-keeps-scrolling", fun () ->
        let area = ElementHandle()
        let host = Show(fun () -> Container(Container(Height = 5000, FlexShrink = 0), Handle = area, Height = 200, Overflow = Overflow.Scroll))
        Down(host, 50, 180, PointerDevice.Touch)
        for y in 160..-20..40 do Move(host, 50, y, PointerDevice.Touch)
        let held = area.ScrollOffset.Y
        Up(host, 50, 40, PointerDevice.Touch)
        Frames(host, 10)
        let moving = area.ScrollOffset.Y
        Down(host, 50, 100, PointerDevice.Touch)
        let stopped = area.ScrollOffset.Y
        Frames(host, 10)
        Join(held > 50.0, moving >= held, (area.ScrollOffset.Y = stopped))
    "touch-past-the-start", fun () ->
        let area = ElementHandle()
        let host = Show(fun () -> Container(Container(Height = 500, FlexShrink = 0), Handle = area, Height = 200, Overflow = Overflow.Scroll))
        Down(host, 50, 20, PointerDevice.Touch)
        for y in 40..20..180 do Move(host, 50, y, PointerDevice.Touch)
        let pulled = area.ScrollOffset.Y
        host.Capture() |> ignore
        Up(host, 50, 180, PointerDevice.Touch)
        Frames(host, 120)
        Join(N pulled, N area.ScrollOffset.Y, not host.NextFrameDelay.HasValue)
    "scrollbar-that-hides", fun () ->
        let bar = Scrollbar(ThumbColor = red, Thickness = 20, HideDelay = TimeSpan.FromMilliseconds 100L, FadeDuration = TimeSpan.FromMilliseconds 100L)
        let area () : Blob = Container(Container(Height = 500, FlexShrink = 0, BackgroundColor = Color.White), Width = 100, Height = 100, Overflow = Overflow.Scroll, Scrollbar = bar)
        let host = Show(area, 100, 100)
        let shown () =
            let picture = host.Capture()
            if Seq.exists (fun y -> Pixel(picture, 92, y) <> "ffffff") (seq { 0..99 }) then "shown" else "hidden"
        host.Input.PointerWheel(50, 50, 0, -1, KeyModifiers.None)
        host.RenderFrame()
        let before = shown ()
        Wait(host, fun () -> not host.NextFrameDelay.HasValue) |> ignore
        Join(before, shown ())
]

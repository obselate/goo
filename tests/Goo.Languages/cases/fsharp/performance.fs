// Each case opens its page and returns the work to measure.
module Performance

// A page and the animation that it reads are recursive values.
#nowarn "40"

open System
open Goo
open Goo.Embedding
open type Kit

let red, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)

let striped i = if i % 2 = 0 then red else blue

let column count (row: int -> Blob) = Column(Children = Array.init count row)

// Boxes that a page builds again for each step.
let rows count (row: int -> int -> Blob) =
    let step = ref 0
    let page = Page(fun () -> column count (fun i -> row i step.Value))
    let host = ShowCell page
    fun () ->
        step.Value <- step.Value + 1
        page.Redraw()
        host.RenderFrame()

// Makes the window wider or narrower for each step.
let resize (host: HeadlessWindowHost) =
    let wide = ref false
    fun () ->
        wide.Value <- not wide.Value
        let width = if wide.Value then 500 else 400
        host.Resize(width, 300, width, 300)
        host.RenderFrame()

// An editor that gets one character for each step.
let editor lines =
    let editor = new TextEditorController(String.replicate lines "a line of text\n")
    let host = Show(fun () -> TextEditor(editor, AutoFocus = true, Width = 400, Height = 300, FontFamily = "Test"))
    host.RenderFrame()
    fun () -> host.TypeText "a"

// A page of 200 by 200 units that is drawn again for each step.
let draw (build: int -> Blob) =
    let step = ref 0
    let page = Page(fun () -> Container(build step.Value, Width = 200, Height = 200, BackgroundColor = Color.White))
    let host = ShowCell(page, 200, 200)
    fun () ->
        step.Value <- step.Value + 1
        page.Redraw()
        host.Capture() |> ignore

let wrap words =
    let text = String.replicate (words / 2) "some words "
    resize (Show(fun () -> Text(text, FontFamily = "Test")))

let cases : (string * (unit -> unit -> unit)) list = [
    "idle-frame", fun () ->
        let host = Show(fun () -> column 100 (fun i -> Text $"{i}"))
        host.RenderFrame
    "click", fun () ->
        let count = ref 0
        let host = Show(fun () -> Column(Text $"{count.Value}", Button((fun () -> count.Value <- count.Value + 1), Width = 50, Height = 50)))
        fun () -> host.Click AccessibilityRole.Button
    "open-and-close", fun () ->
        fun () ->
            Show(fun () -> column 100 (fun i -> Button(Text $"{i}"))) |> ignore
            CloseAll()
    "rebuild-the-same-rows", fun () -> rows 500 (fun _ _ -> Container(Height = 10, BackgroundColor = red))
    "rebuild-rows-with-a-hover-style", fun () ->
        let hover = Style(BackgroundColor = blue)
        rows 500 (fun _ _ -> Container(Height = 10, BackgroundColor = red, HoverStyle = hover))
    "change-a-color", fun () -> rows 500 (fun _ step -> Container(Height = 10, BackgroundColor = striped step))
    "change-a-color-beside-a-font-size", fun () -> rows 500 (fun _ step -> Container(Height = 10, FontSize = 14, BackgroundColor = striped step))
    "change-a-text", fun () -> rows 100 (fun i step -> Text($"{i} {step % 10}", FontFamily = "Test"))
    "change-a-size", fun () -> rows 500 (fun _ step -> Container(Height = if step % 2 = 0 then 10 else 11))
    "move-rows", fun () -> rows 500 (fun i step -> Container(Key = $"{(i + step) % 500}", Height = 10))
    "add-and-remove-rows", fun () -> rows 500 (fun i step -> Container(Key = (if i < 10 then $"{step}-{i}" else $"{i}"), Height = 10))
    "change-one-of-500-cells", fun () ->
        let states = Array.init 500 (fun _ -> State<int> 0)
        let row i : Blob = Cell.Scope(fun () -> Container(Height = 10, BackgroundColor = striped states[i].Value))
        let host = Show(fun () -> column 500 row)
        fun () ->
            states[250].Value <- states[250].Value + 1
            host.RenderFrame()
    "scroll-a-list", fun () ->
        let list = ElementHandle()
        let host = Show(fun () -> Virtual(100_000, 20.0, (fun i -> Text($"{i}", FontFamily = "Test") :> Blob), Handle = list, Flex = 1))
        let top = ref 0
        fun () ->
            top.Value <- (top.Value + 60) % 1_000_000
            list.JumpTo(y = top.Value) |> ignore
            host.RenderFrame()
    "resize-a-grid", fun () ->
        resize (Show(fun () -> Container(Children = Array.init 500 (fun _ -> Container(Height = 10) :> Blob), Flex = 1, Layout = Grid.AutoFill 50)))
    "resize-a-flex-page", fun () ->
        resize (Show(fun () -> column 100 (fun _ -> Row(Container(Width = 50), Container(Flex = 1), Container(Flex = 2), Height = 10))))
    "wrap-a-paragraph", fun () -> wrap 500
    "wrap-a-long-paragraph", fun () -> wrap 10_000
    "type-in-a-field", fun () ->
        let host = Show(fun () -> TextEntry(AutoFocus = true, FontFamily = "Test"))
        host.RenderFrame()
        fun () ->
            host.TypeText "a"
            Press(host, Key.Backspace)
    "type-in-an-editor", fun () -> editor 100
    "type-in-a-long-editor", fun () -> editor 50_000
    "wrap-an-editor-with-colors", fun () ->
        let editor = new TextEditorController(String.replicate 200 "some words ")
        let layer = new TextPresentationLayer(editor.Document)
        for i in 0..49 do layer.SetStyle($"{i}", TextRange(i * 40, 4), Style(Color = red))
        resize (Show(fun () -> TextEditor(editor, Layers = [| layer |], TextWrap = TextWrap.Wrap, Flex = 1, FontFamily = "Test")))
    "move-the-pointer", fun () ->
        let hover = Style(BackgroundColor = red)
        let host = Show(fun () -> column 30 (fun _ -> Button(Height = 10, HoverStyle = hover)))
        let y = ref 0
        fun () ->
            y.Value <- (y.Value + 10) % 300
            Move(host, 10, y.Value)
    "animate-a-box", fun () ->
        let rec page: Page = Page(fun () -> Container(Width = 50, Height = 50, Animated = AnimatedStyle(Rotate = turn)))
        and turn: Anim<float> = page.Move 0.0
        let host = ShowCell page
        let angle = ref 0
        fun () ->
            turn.Snap(float (angle.Value % 360))
            angle.Value <- angle.Value + 1
            host.RenderFrame()
    "change-the-theme", fun () ->
        let light, dark = Theme(Button = Style(BackgroundColor = red)), Theme(Button = Style(BackgroundColor = blue))
        let host = Show(fun () -> column 200 (fun _ -> Button(Height = 10)))
        let step = ref 0
        fun () ->
            host.Window.Theme <- if step.Value % 2 = 0 then light else dark
            step.Value <- step.Value + 1
            host.RenderFrame()
    "read-the-page-aloud", fun () ->
        let step = ref 0
        let page = Page(fun () -> column 100 (fun i -> Button(Text $"{i} {step.Value}")))
        let host = ShowCell page
        fun () ->
            step.Value <- step.Value + 1
            page.Redraw()
            host.RenderFrame()
            host.Find(AccessibilityRole.Button, $"99 {step.Value}") |> ignore
    "draw-boxes", fun () ->
        draw (fun step -> Container(Array.init 50 (fun _ -> Container(Width = 100, Height = 4, BorderRadius = 2, BackgroundColor = striped step) :> Blob)))
    "draw-text", fun () -> draw (fun step -> Text($"{step % 10} some words on a few lines of text that wraps", FontFamily = "Test", FontSize = 20))
    "draw-circles", fun () ->
        draw (fun step ->
            Shape((fun p _ ->
                p.Stroke <- Stroke(red, 6)
                p.Circle(100, 100, float (80 + step % 2))), Width = 200, Height = 200))
    "draw-arcs", fun () ->
        draw (fun step ->
            Shape((fun p _ ->
                p.Stroke <- Stroke(red, 6)
                p.Arc(Point(100, 100), float (80 + step % 2), 0, 270)), Width = 200, Height = 200))
    "draw-shadows-that-change-color", fun () ->
        draw (fun step ->
            let shadow = BoxShadow(0, 0, 8, Color.Rgb(step % 255, 0, 0))
            Container(Array.init 20 (fun i -> Container(Position = PositionType.Absolute, Left = i * 8, Top = i * 8, Width = 20, Height = 20, BoxShadow = shadow) :> Blob)))
    "draw-pictures", fun () ->
        let picture = Fill(red, 64, 64)
        draw (fun step -> Image(picture, Width = 150 + step % 2, Height = 150))
    "parse-colors-and-lengths", fun () ->
        fun () ->
            Color.Parse "#336699" |> ignore
            Color.TryParse "hsl(120, 50%, 50%)" |> ignore
            Length.Parse "1.5rem" |> ignore
            Length.TryParse "wide" |> ignore
    "parse-a-path", fun () ->
        let text = "M0 0" + String.concat "" [ for i in 0..99 -> $" C{i} 1 2 {i} 5 6" ]
        fun () -> VectorPath.Parse text |> ignore
    "parse-an-svg", fun () ->
        let rects = String.concat "" [ for i in 0..99 -> $"<rect x='{i}' width='5' height='5' fill='red'/>" ]
        let text = $"<svg viewBox='0 0 100 100'>{rects}</svg>"
        fun () -> SvgSource.Parse text |> ignore
    "decode-a-picture", fun () ->
        let bytes = Fill(red, 128, 128).EncodePng()
        fun () -> ImageSource.FromBytes(bytes).Dispose()
    "edit-a-document", fun () ->
        let document = TextDocument(String.replicate 1000 "line\n")
        fun () ->
            document.Apply(TextChange(TextRange(2500, 0), "a")) |> ignore
            document.Undo() |> ignore
    "many-layouts-of-one-text", fun () ->
        let width = ref 0
        fun () ->
            Text.Measure("some words that wrap over a few lines", null, 100 + width.Value % 50) |> ignore
            width.Value <- width.Value + 1
]

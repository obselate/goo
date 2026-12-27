// Colors of single points in drawings that need more than a plain box.
module Pixels

open System
open System.Collections.Generic
open Goo
open type Kit

let red, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)

let line (p: Painter) (x1: float) (y1: float) (x2: float) (y2: float) (stroke: Stroke) =
    p.Stroke <- stroke
    p.Line(x1, y1, x2, y2)
    p.Stroke <- Nullable()

// The number of dark points on a line of the picture.
let dark (build: unit -> Blob) firstX lastX y =
    let picture = Show((fun () -> Container(build (), BackgroundColor = Color.White, AlignItems = AlignItems.Start)), 200, 200).Capture()
    Seq.length (seq { for x in firstX .. lastX - 1 do if Convert.ToInt32(Pixel(picture, x, y).Substring(0, 2), 16) < 128 then x })

// The points where a click reaches the button.
let hits (points: (int * int) list) (build: (unit -> unit) -> Blob) =
    let hits = ref 0
    let click () = hits.Value <- hits.Value + 1
    let host = Show(fun () -> Container(build click, Width = 400, Height = 300, AlignItems = AlignItems.Start))
    String.Join(" ", [ for x, y in points do
                           let before = hits.Value
                           Click(host, x, y)
                           if hits.Value > before then "hit" else "miss" ])

let cases : (string * (unit -> string)) list = [
    "dashed-line", fun () ->
        Painting.drawn [ 20, 20; 35, 20; 50, 20; 15, 50; 23, 50; 30, 50; 6, 50; 15, 80; 30, 80; 50, 80; 65, 80 ] (fun p ->
            line p 10 20 90 20 (Stroke(red, 10, dashes = [| 20.0; 10.0 |]))
            line p 10 50 90 50 (Stroke(red, 10, StrokeCap.Round, dashes = [| 10.0; 20.0 |]))
            line p 10 80 90 80 (Stroke(red, 10, StrokeCap.Square, dashes = [| 10.0; 20.0 |], dashOffset = 10)))
    "dashed-line-with-odd-and-empty-parts", fun () ->
        let colors =
            Painting.drawn [ 5, 20; 15, 20; 25, 20; 5, 50; 20, 50; 45, 50; 65, 50; 80, 50; 1, 80; 10, 80; 20, 80 ] (fun p ->
                line p 0 20 100 20 (Stroke(red, 10, dashes = [| 10.0 |]))
                line p 0 50 100 50 (Stroke(red, 10, dashes = [| 10.0; 20.0; 30.0 |]))
                line p 0 80 100 80 (Stroke(red, 10, StrokeCap.Round, dashes = [| 0.0; 20.0 |])))
        Join(colors, Error(fun () -> Stroke(red, 1, dashes = [| -1.0 |])), Error(fun () -> Stroke(red, 1, dashes = [| nan |])))
    "dashed-curve", fun () ->
        let count (dashes: float[]) =
            let draw (p: Painter) _ =
                p.Stroke <- Stroke(Color.Black, 10, dashes = dashes)
                p.Circle(100, 100, 80)
            dark (fun () -> Shape(draw, Width = 200, Height = 200)) 0 200 22
        Join(count [| 1000.0 |] > count [| 5.0; 5.0 |], count [| 5.0; 5.0 |] > 0)
    "corners-of-a-line", fun () ->
        let corner join (limit: float) =
            Painting.drawn [ 50, 8; 50, 13; 50, 20 ] (fun p ->
                p.Stroke <- Stroke(red, 16, StrokeCap.Butt, join, limit)
                p.Path(VectorPath.Parse "M20 80L50 20L80 80"))
        Join(corner StrokeJoin.Miter 4, corner StrokeJoin.Miter 1, corner StrokeJoin.Round 4, corner StrokeJoin.Bevel 4)
    "line-with-a-fixed-width", fun () ->
        Painting.drawn [ 40, 20; 40, 25; 40, 60; 40, 66 ] (fun p ->
            using (p.Transform(Transform.Scaling(4, 4))) (fun _ ->
                line p 2 5 20 5 (Stroke(red, 4, vectorEffect = VectorEffect.NonScalingStroke))
                line p 2 15 20 15 (Stroke(red, 4))))
    "closed-and-open-curves", fun () ->
        Painting.drawn [ 50, 40; 50, 20; 50, 60; 50, 75; 50, 90 ] (fun p ->
            p.Fill <- red
            p.Stroke <- Stroke(blue, 6)
            p.Path(VectorPath.Parse "M20 20C20 60 80 60 80 20Z M20 80Q50 40 80 80"))
    "click-on-a-drawing", fun () ->
        let draw (p: Painter) _ =
            p.Fill <- red
            p.Circle(50, 50, 40)
        hits [ 50, 50; 2, 2; 98, 50; 85, 50 ] (fun click -> Shape(draw, Width = 100, Height = 100, OnClick = click))
    "click-on-a-moved-and-cut-drawing", fun () ->
        let draw (p: Painter) _ =
            p.Fill <- red
            using (p.Transform(Transform.Translation(50, 0))) (fun _ -> p.Rect(0, 0, 20, 20))
            using (p.Clip(ElementRect(0, 50, 20, 20))) (fun _ -> p.Rect(0, 40, 100, 60))
            line p 50 90 90 90 (Stroke(red, 8))
            p.Ellipse(Point(80, 60), 15, 10)
        hits [ 60, 10; 10, 10; 10, 60; 10, 45; 50, 60; 70, 92; 70, 80; 80, 60; 66, 51 ] (fun click -> Shape(draw, Width = 100, Height = 100, OnClick = click))
    "click-on-a-ready-made-shape", fun () ->
        hits [ 10, 60; 55, 105; 32, 82 ] (fun click ->
            Container(
                Container(Width = 40, Height = 40),
                Container(Height = 10),
                Shape(VectorPath.Parse "M0 0L100 0L0 100Z", Width = 60, Height = 60, Fill = red, OnClick = click, Stroke = Stroke(blue, 4)),
                AlignItems = AlignItems.Start))
    "click-in-a-cut-out", fun () ->
        hits [ 50, 60; 5, 5; 95, 5; 95, 98 ] (fun click -> Container(Width = 100, Height = 100, OnClick = click, ClipPath = VectorPath.Parse "M50 0L100 100L0 100Z", BackgroundColor = red))
    "click-in-round-corners", fun () ->
        hits [ 50, 50; 3, 3; 97, 97; 50, 2 ] (fun click ->
            Container(Container(Width = 100, Height = 100, OnClick = click, BackgroundColor = red), Width = 100, Height = 100, BorderRadius = 50, Overflow = Overflow.Hidden))
    "click-under-many-boxes", fun () ->
        let hits = List<string>()
        let box (i: int) : Blob =
            Container(Position = PositionType.Absolute, Left = i * 5, Top = i * 3, Width = 40, Height = 40, Transform = Transform.Rotation(float (i * 6)), OnClick = (fun () -> hits.Add $"{i} "))
        let host = Show(fun () -> Container(Array.init 60 box))
        Click(host, 20, 20)
        Click(host, 200, 130)
        Click(host, 390, 10)
        Click(host, 315, 197)
        String.Join("", hits)
    "dotted-border-with-round-corners", fun () ->
        let count (style: BorderStyle) (radius: int) =
            dark (fun () -> Container(Width = 150, Height = 100, BorderWidth = 8.0, BorderColor = Color.Black, BorderStyle = style, BorderRadius = radius)) 0 150 4
        let between low high value = value > low && value < high
        Join(count BorderStyle.Solid 0, between 50 110 (count BorderStyle.Dotted 0), between 70 130 (count BorderStyle.Dashed 0), between 95 115 (count BorderStyle.Solid 40), between 20 70 (count BorderStyle.Dotted 40),
            between 30 80 (count BorderStyle.Dashed 40))
    "different-corners", fun () ->
        Painting.boxed [ 22, 22; 78, 22; 22, 78; 78, 78; 50, 50; 50, 21; 30, 30 ] (fun box ->
            box.BackgroundColor <- red
            box.BorderTopLeftRadius <- 30
            box.BorderBottomRightRadius <- 30
            box.BorderWidth <- 4.0
            box.BorderColor <- blue)
    "shadow-with-different-corners", fun () ->
        let outside =
            Painting.boxed [ 12, 12; 88, 12; 50, 12; 50, 50; 5, 50 ] (fun box ->
                box.BackgroundColor <- Color.White
                box.BorderTopLeftRadius <- 30
                box.BoxShadows <- [| BoxShadow(0, 0, 0, red, 10) |])
        let inside =
            Painting.boxed [ 25, 50; 50, 50; 21, 21 ] (fun box ->
                box.BorderRadius <- 30
                box.BoxShadows <- [| BoxShadow(0, 0, 0, red, 10, true) |])
        Join(outside, inside)
    "shadow-of-a-drawing", fun () ->
        Colors [ 35, 35; 65, 65; 55, 55; 85, 85 ] (fun () ->
            Shape(VectorPath.Parse "M0 0L100 0L0 100Z", Margin = 30.0, Width = 40, Height = 40, Fill = red, BoxShadows = [| BoxShadow(20, 20, 0, blue) |]))
    "shadow-of-a-turned-box", fun () ->
        Painting.boxed [ 50, 50; 50, 10; 60, 94; 22, 22 ] (fun box ->
            box.BackgroundColor <- red
            box.Transform <- Transform.Rotation 45
            box.BoxShadows <- [| BoxShadow(20, 0, 0, blue) |])
    "outline-with-a-gap", fun () ->
        let outline (offset: int) points change =
            Painting.boxed points (fun box ->
                box.BackgroundColor <- red
                box.OutlineWidth <- 4
                box.OutlineOffset <- offset
                box.OutlineColor <- blue
                change box)
        Join(outline 6 [ 50, 12; 50, 17; 50, 22; 11, 11 ] (fun box -> box.BorderRadius <- 10), outline -10 [ 50, 21; 50, 28; 50, 40 ] ignore)
    "group-that-is-half-seen", fun () ->
        Colors [ 20, 20; 45, 45; 80, 80; 95, 95; 1, 1 ] (fun () ->
            Container(
                Container(Width = 60, Height = 60, BackgroundColor = red),
                Container(Position = PositionType.Absolute, Left = 30, Top = 30, Width = 60, Height = 60, BackgroundColor = blue),
                Width = 100,
                Height = 100,
                Opacity = 0.5,
                BorderRadius = 20,
                Overflow = Overflow.Hidden))
    "group-in-a-group", fun () ->
        Colors [ 10, 10; 40, 10; 10, 60 ] (fun () ->
            let inner =
                Container(
                    Container(Width = 50, Height = 50, BackgroundColor = red),
                    Container(Width = 50, Height = 50, MarginStart = -25, BackgroundColor = blue),
                    FlexDirection = FlexDirection.Row,
                    Opacity = 0.5)
            Container(inner, Container(Height = 50, BackgroundColor = red), Width = 100, Opacity = 0.5))
    "scrolled-picture", fun () ->
        let area = ElementHandle()
        let row i : Blob = Container(Height = 50, FlexShrink = 0, BackgroundColor = if i % 2 = 0 then red else blue)
        let build () : Blob = Container(Children = Array.init 20 row, Handle = area, Width = 100, Height = 100, Overflow = Overflow.Scroll, Scrollbar = Scrollbar.Hidden)
        let host = Show(build, 100, 100)
        let first = Pixel(host.Capture(), 50, 25)
        let after (y: int) =
            area.JumpTo(y = y) |> ignore
            host.RenderFrame()
            let picture = host.Capture()
            Pixel(picture, 50, 5) + Pixel(picture, 50, 95)
        String.Join(" ", first :: List.map after [ 50; 75; 110; 0 ])
    "scrollbars-on-both-sides", fun () ->
        let bar = Scrollbar(Scrollbar.Always, Thickness = 10, ThumbColor = red, TrackColor = blue)
        let build () : Blob = Container(Container(Width = 500, Height = 500, FlexShrink = 0, BackgroundColor = Color.White), Width = 100, Height = 100, Overflow = Overflow.Scroll, Scrollbar = bar)
        let picture = Show(build, 100, 100).Capture()
        Join(Pixel(picture, 95, 10), Pixel(picture, 95, 80), Pixel(picture, 10, 95), Pixel(picture, 80, 95), Pixel(picture, 50, 50))
    "picture-made-small-and-large", fun () ->
        let halves = Array.init (64 * 64) (fun i -> if i % 64 < 32 then [| 255uy; 0uy; 0uy; 255uy |] else [| 0uy; 0uy; 255uy; 255uy |])
        use source = new ImageSource(64, 64, Array.concat halves)
        Colors [ 1, 4; 6, 4; 30, 100; 180, 100; 215, 25; 250, 25 ] (fun () ->
            Row(
                Image(source, Width = 8, Height = 8),
                Image(source, Width = 200, Height = 200, Fit = ContentFit.Fill),
                Image(source, Width = 50, Height = 50, Transform = Transform.Rotation 180),
                AlignItems = AlignItems.Start))
    "picture-with-round-corners", fun () -> Colors [ 50, 50; 3, 3; 97, 97 ] (fun () -> Image(Fill red, Width = 100, Height = 100, BorderRadius = 50, Fit = ContentFit.Fill))
    "many-parts-that-overlap", fun () ->
        let part (i: int) : Blob =
            Container(Position = PositionType.Absolute, Left = i, Top = i, Width = 100, Height = 100, BackgroundColor = Color.Rgb(i * 2, 0, 255 - i * 2), Opacity = if i % 3 = 0 then 0.5 else 1.0)
        let picture = Show(fun () -> Container(Children = Array.init 100 part, BackgroundColor = Color.White)).Capture()
        Join(Pixel(picture, 5, 5), Pixel(picture, 150, 150), Pixel(picture, 198, 198), Pixel(picture, 100, 50))
    "picture-after-small-changes", fun () ->
        let step = State<int> 0
        let build () : Blob = Container(Container(Position = PositionType.Absolute, Left = 10 + step.Value * 20, Top = 10, Width = 10, Height = 10, BackgroundColor = red), BackgroundColor = Color.White)
        let host = Show(build, 100, 100)
        let after i =
            step.Value <- i
            host.RenderFrame()
            let picture = host.Capture()
            String.Join("", [ for x in 0..3 -> if Pixel(picture, 15 + x * 20, 15) = "ff0000" then "x" else "-" ]) + " "
        String.Join("", List.map after [ 0..3 ])
    "text-shadow-and-outline", fun () ->
        let count color (change: Text -> unit) =
            let build () : Blob =
                let text = Text("M", FontFamily = "Test", FontSize = 80, FontWeight = 900, Color = Color.Black)
                change text
                Container(text, BackgroundColor = Color.White, AlignItems = AlignItems.Start)
            let picture = Show(build, 150, 120).Capture()
            Seq.length (seq { for x in 0..149 do for y in 0..119 do if Pixel(picture, x, y) = color then x })
        let outline (text: Text) =
            text.TextStrokeWidth <- 4
            text.TextStrokeColor <- blue
        Join(count "ff0000" (fun text -> text.TextShadows <- [| TextShadow(20, 0, 0, red) |]) > 200, count "0000ff" outline > 200, count "ffffff" (fun text -> text.Color <- Color.Transparent))
    "shader-options", fun () ->
        let shader = Shader("Internal.backdrop_blur", typeof<Container>.Assembly, BackdropBlur = 4, BackdropOutset = 2, Playing = true)
        let on = Join(shader.SamplesBackdrop, shader.BackdropBlur, shader.BackdropOutset, shader.Playing)
        shader.Elapsed <- TimeSpan.FromSeconds 3L
        shader.Playing <- false
        let locked = Error(fun () -> shader.SamplesBackdrop <- false)
        shader.BackdropBlur <- 0
        shader.BackdropOutset <- 0
        shader.SamplesBackdrop <- false
        Join(on, locked, shader.Elapsed >= TimeSpan.FromSeconds 3L, shader.Playing, shader.SamplesBackdrop, shader.BackdropBlur, Error(fun () -> shader.BackdropBlur <- -1), Error(fun () -> shader.BackdropOutset <- nan),
            Error(fun () -> shader.Elapsed <- TimeSpan.FromSeconds -1L), Error(fun () -> Shader("none", typeof<Container>.Assembly)), Error(fun () -> Shader.FromBytes [||]))
]

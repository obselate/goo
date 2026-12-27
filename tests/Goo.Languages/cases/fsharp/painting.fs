module Painting

open System
open System.Threading
open Goo
open type Kit

let red, green, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 255, 0), Color.Rgb(0, 0, 255)

// The colors at points of a shape of 100 by 100 units.
let shaped points (change: Shape -> unit) =
    Colors points (fun () ->
        let shape = Shape(Width = 100, Height = 100)
        change shape
        shape)

// The colors at points of a drawing of 100 by 100 units.
let drawn points (draw: Painter -> unit) = Colors points (fun () -> Shape((fun painter _ -> draw painter), Width = 100, Height = 100))

// The colors at points of a box of 60 units at 20, 20.
let boxed points (change: Container -> unit) =
    Colors points (fun () ->
        let box = Container(Position = PositionType.Absolute, Left = 20, Top = 20, Width = 60, Height = 60)
        change box
        box)

let marks (colors: string) = colors.Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")

let cases : (string * (unit -> string)) list = [
    "shape-fill-and-stroke", fun () ->
        shaped [ 50, 50; 5, 50; 50, 95; 15, 50 ] (fun shape ->
            shape.Path <- VectorPath.Rect(10, 10)
            shape.Fill <- red
            shape.Stroke <- Stroke(blue, 10)
            shape.Fit <- ContentFit.Fill)
    "shape-without-paint", fun () -> shaped [ 50, 50 ] (fun shape -> shape.Path <- VectorPath.Circle())
    "shape-fit", fun () ->
        [ ContentFit.Fill; ContentFit.Contain; ContentFit.Cover ]
        |> List.map (fun fit ->
            shaped [ 50, 50; 50, 5; 5, 50 ] (fun shape ->
                shape.Path <- VectorPath.Rect(40, 20)
                shape.Fill <- red
                shape.Fit <- fit))
        |> String.concat " | "
    "shape-corners", fun () ->
        shaped [ 3, 3; 50, 50 ] (fun shape ->
            shape.Path <- VectorPath.Rect()
            shape.Fill <- red
            shape.Fit <- ContentFit.Fill
            shape.CornerRadius <- 40)
    "shape-fill-rule", fun () ->
        let hole rule =
            shaped [ 50, 50; 10, 10 ] (fun shape ->
                shape.Path <- VectorPath.Parse "M0 0 H100 V100 H0 Z M30 30 H70 V70 H30 Z"
                shape.Fill <- red
                shape.FillRule <- rule)
        Join(hole FillRule.EvenOdd, hole FillRule.NonZero)
    "shape-part-of-the-stroke", fun () ->
        shaped [ 10, 50; 50, 50; 90, 50 ] (fun shape ->
            shape.Path <- VectorPath.Parse("M0 50 H100", 100, 100)
            shape.Stroke <- Stroke(red, 10)
            shape.StrokeStart <- 0.25
            shape.StrokeEnd <- 0.75)
    "shape-stroke-under-a-transform", fun () ->
        let line effect =
            shaped [ 50, 50; 50, 42; 50, 58 ] (fun shape ->
                shape.Path <- VectorPath.Parse("M20 50 H80", 100, 100)
                shape.Stroke <- Stroke(red, 10, vectorEffect = effect)
                shape.Transform <- Transform.Scaling 2)
        Join(line VectorEffect.None, line VectorEffect.NonScalingStroke)
    "ready-made-shapes", fun () ->
        [ Shape.Circle
          fun () -> Shape.Rect()
          Shape.Capsule
          fun () -> Shape.Ring()
          fun () -> Shape.Pie(0, 90)
          fun () -> Shape.Polygon 6
          fun () -> Shape.Star 5
          Shape.Triangle
          fun () -> Shape.Arrow()
          fun () -> Shape.FromPath "M0 0 H10 V10 H0 Z"
          fun () -> Shape.FromPath("M0 0 H10 V10 H0 Z", 20, 20) ]
        |> List.map (fun make ->
            Colors [ 50, 50; 5, 5; 72, 58 ] (fun () ->
                let shape = make ()
                shape.Width <- 100
                shape.Height <- 100
                shape.Fill <- red
                shape)
            |> marks)
        |> String.concat " "
    "ready-made-lines", fun () ->
        [ fun () -> Shape.Line(Point(0, 0), Point(10, 10))
          fun () -> Shape.Line(Point(0, 5), Point(10, 5))
          fun () -> Shape.Arc(0, 180) ]
        |> List.map (fun make ->
            Colors [ 50, 47; 20, 20; 50, 95 ] (fun () ->
                let shape = make ()
                shape.Width <- 100
                shape.Height <- 100
                shape.Stroke <- Stroke(red, 10)
                shape)
            |> marks)
        |> String.concat " "
    "draw-members", fun () ->
        Colors [ 25, 50; 75, 50 ] (fun () -> Shape((fun painter size -> painter.Rect(0, 0, size.Width / 2.0, size.Height)), Width = 100, Height = 100, Fill = red))
    "draw-in-the-padding", fun () ->
        let draw (painter: Painter) (size: LayoutSize) =
            painter.Fill <- red
            painter.Rect(0, 0, size.Width, size.Height)
        Colors [ 10, 10; 25, 25; 90, 50 ] (fun () -> Shape(draw, Width = 100, Height = 100, Padding = 20))
    "draw-shapes", fun () ->
        let center = Point(50, 50)
        let draws: (Painter -> unit) list =
            [ fun p -> p.Rect(10, 10, 80, 80)
              fun p -> p.Rect(ElementRect(10, 10, 80, 80), 40)
              fun p -> p.Circle(50, 50, 40)
              fun p -> p.Circle(center, 40)
              fun p -> p.Ellipse(center, 45, 10)
              fun p -> p.Capsule(0, 40, 100, 20)
              fun p -> p.Ring(center, 45, 20)
              fun p -> p.Pie(center, 45, 0, 90)
              fun p -> p.Polygon(center, 45, 4)
              fun p -> p.Star(center, 45, 10, 4)
              fun p -> p.Triangle(Point(0, 0), Point(100, 0), Point(0, 100))
              fun p -> p.Path(VectorPath.Rect(50, 50))
              fun p -> p.Path(VectorPath.Rect(), ElementRect(40, 40, 60, 60))
              fun p -> p.FillRects([| ElementRect(0, 0, 20, 20); ElementRect(80, 80, 20, 20) |], Paint red)
              fun p -> p.FillCircles([| center |], 10.0, Paint red) ]
        draws
        |> List.map (fun draw ->
            drawn [ 50, 50; 15, 15; 50, 85; 85, 85 ] (fun p ->
                p.Fill <- red
                draw p)
            |> marks)
        |> String.concat " "
    "draw-lines", fun () ->
        let left, center, right = Point(0, 50), Point(50, 50), Point(100, 50)
        let draws: (Painter -> unit) list =
            [ fun p -> p.Line(0, 50, 100, 50)
              fun p -> p.Line(Point(0, 0), Point(100, 100))
              fun p -> p.Polyline [| left; right; Point(100, 85) |]
              fun p -> p.Polyline([| Point(0, 0); Point(100, 0); Point(100, 100) |], closed = true)
              fun p -> p.LineSmooth [| left; center; right |]
              fun p -> p.Bezier(left, Point(30, 50), Point(60, 50), right)
              fun p -> p.Quadratic(left, center, right)
              fun p -> p.Arc(center, 35, 0, 180)
              fun p -> p.Arrow(left, right)
              fun p ->
                  p.MoveTo(0, 50)
                  p.LineTo(100, 50)
                  p.LineTo(100, 85)
                  p.LineTo(0, 85)
                  p.ClosePath()
              fun p ->
                  p.MoveTo left
                  p.CubicTo(30, 50, 60, 50, 100, 50)
              fun p ->
                  p.MoveTo(0, 50)
                  p.QuadraticTo(50, 50, 100, 50)
              fun p ->
                  p.MoveTo(15, 50)
                  p.ArcTo(35, 35, 0, false, false, 85, 50) ]
        draws
        |> List.map (fun draw ->
            drawn [ 50, 50; 15, 15; 50, 85; 85, 85 ] (fun p ->
                p.Stroke <- Stroke(red, 10)
                draw p)
            |> marks)
        |> String.concat " "
    "draw-marks", fun () ->
        let draws: (Painter -> unit) list = [ _.Cross(ElementRect(0, 0, 100, 100)); _.Tick(ElementRect(0, 0, 100, 100)) ]
        draws
        |> List.map (fun draw ->
            drawn [ 50, 50; 25, 25; 75, 25; 42, 74 ] (fun p ->
                p.Stroke <- Stroke(red, 10)
                draw p)
            |> marks)
        |> String.concat " "
    "draw-without-paint", fun () -> drawn [ 50, 50 ] (fun p -> p.Rect(0, 0, 100, 100))
    "draw-clip", fun () ->
        drawn [ 10, 10; 40, 40; 60, 60; 95, 95 ] (fun p ->
            p.Fill <- red
            using (p.Clip(ElementRect(0, 0, 50, 50))) (fun _ -> p.Rect(0, 0, 100, 100))
            p.Fill <- blue
            using (p.Clip(VectorPath.Rect(50, 50))) (fun _ -> p.Rect(0, 0, 20, 20))
            p.Rect(90, 90, 10, 10))
    "draw-transform", fun () ->
        drawn [ 60, 10; 32, 32; 95, 5; 5, 95; 5, 5 ] (fun p ->
            p.Fill <- red
            using (p.Transform(Transform.Translation(50, 0))) (fun _ -> p.Rect(0, 0, 20, 20))
            using (p.Transform(Transform.Scaling 2, Point(50, 50))) (fun _ -> p.Rect(40, 40, 20, 20))
            using (p.Transform(Transform.Rotation 90, Point(50, 50))) (fun _ -> p.Rect(0, 0, 10, 10))
            p.Rect(0, 90, 10, 10))
    "draw-opacity", fun () ->
        let color =
            drawn [ 50, 50 ] (fun p ->
                p.Fill <- Color.Black
                p.Opacity <- 0.5
                p.Rect(0, 0, 100, 100))
        if color = "808080" || color = "7f7f7f" then "half" else "wrong"
    "draw-text-and-pictures", fun () ->
        let size = ref (LayoutSize())
        let style = Style(FontFamily = "Test", FontSize = 20)
        let colors =
            drawn [ 75, 75; 25, 75 ] (fun p ->
                size.Value <- p.MeasureText("wide", style)
                p.Image(Fill red, ElementRect(50, 50, 50, 50))
                p.Text("█", Point(0, 0), style))
        Join(size.Value.Width > 30.0, size.Value.Height > 15.0, colors)
    "draw-bad-numbers", fun () ->
        let errors = ref ""
        let color =
            drawn [ 25, 25 ] (fun p ->
                p.Fill <- red
                errors.Value <-
                    Join(Error(fun () -> p.Circle(50, 50, -50)), Error(fun () -> p.Rect(0, 0, 0, 5)), Error(fun () -> p.Rect(50, 50, -50, -50)),
                        Error(fun () -> p.Rect(0, 0, nan, 1)), Error(fun () -> p.Rect(0, 0, 9, 9, -1))))
        Join(errors.Value, color)
    "draw-only-when-needed", fun () ->
        let draws = ref 0
        let draw = Action<Painter, LayoutSize>(fun _ _ -> draws.Value <- draws.Value + 1)
        let color = State<Color> red
        let host = Show(fun () -> Container(Shape(draw, Width = 10, Height = 10), Cell.Scope(fun () -> Container(Width = 10, Height = 10, BackgroundColor = color.Value))))
        host.Capture() |> ignore
        let first = draws.Value
        color.Value <- blue
        host.RenderFrame()
        host.Capture() |> ignore
        Join(first, draws.Value)
    "border-sides", fun () ->
        boxed [ 50, 25; 75, 50; 50, 75; 25, 50; 50, 50 ] (fun box ->
            box.BorderWidth <- 10
            box.BorderColor <- Edges<Color>(red, green, blue, Color.Black))
    "border-start-and-end", fun () ->
        boxed [ 25, 50; 75, 50; 50, 25 ] (fun box ->
            box.BorderStartWidth <- 10
            box.BorderStartColor <- red
            box.BorderEndWidth <- 10
            box.BorderEndColor <- blue
            box.Direction <- Direction.RightToLeft)
    "border-dashes", fun () ->
        let dashed points =
            boxed points (fun box ->
                box.BorderWidth <- 10
                box.BorderColor <- red
                box.BorderStyle <- BorderStyle.Dashed)
        if (dashed [ 50, 50 ]).Length = 6 && (dashed [ for x in 20..79 -> x, 25 ]).Contains "ffffff" then "gaps" else "solid"
    "border-hides-the-content-below", fun () ->
        boxed [ 22, 22; 25, 50; 50, 50 ] (fun box ->
            box.BackgroundColor <- red
            box.BorderWidth <- 10
            box.BorderColor <- blue
            box.BorderRadius <- 30)
    "outline", fun () ->
        boxed [ 13, 50; 18, 50; 25, 50 ] (fun box ->
            box.OutlineWidth <- 4
            box.OutlineColor <- red
            box.OutlineOffset <- 5)
    "shadow", fun () ->
        boxed [ 50, 50; 85, 50; 95, 50; 85, 19 ] (fun box ->
            box.BackgroundColor <- red
            box.BoxShadow <- BoxShadow(10, 0, 0, blue, 2))
    "shadow-inside", fun () ->
        boxed [ 25, 50; 50, 50; 15, 50 ] (fun box ->
            box.BackgroundColor <- red
            box.BoxShadow <- BoxShadow(10, 0, 0, blue, inset = true))
    "shadows-in-order", fun () -> boxed [ 85, 50; 145, 50 ] (fun box -> box.BoxShadows <- [| BoxShadow(60, 0, 0, red); BoxShadow(70, 0, 0, blue) |])
    "gradient-direction", fun () ->
        [ 0; 90; 180; 270 ]
        |> List.map (fun angle -> boxed [ 22, 50; 50, 22 ] (fun box -> box.BackgroundGradient <- LinearGradient(angle, GradientStop(0.5, red), GradientStop(0.5, blue))))
        |> String.concat " "
    "gradient-stops", fun () -> boxed [ 50, 45; 50, 55 ] (fun box -> box.BackgroundGradient <- LinearGradient(180, GradientStop(0.5, red), GradientStop(0.5, blue)))
    "gradient-with-a-large-angle", fun () -> boxed [ 50, 50 ] (fun box -> box.BackgroundGradient <- LinearGradient(2e38, red, red))
    "gradient-from-the-center", fun () ->
        boxed [ 50, 50; 50, 25; 21, 21 ] (fun box -> box.BackgroundGradient <- RadialGradient(0.5, 0.5, 0.5, GradientStop(0.5, red), GradientStop(0.5, blue)))
    "opacity-of-a-group", fun () ->
        let colors =
            boxed [ 25, 25; 70, 70 ] (fun box ->
                box.Opacity <- 0.5
                box.BackgroundColor <- Color.Black
                box.Children.Add(Container(Width = 30, Height = 30, BackgroundColor = Color.Black)))
        let both = colors.Split ' '
        Join((both[0] = both[1]), both[0] <> "000000")
    "blend-modes", fun () ->
        let blend (mode: BlendMode) =
            let color =
                Colors [ 25, 25 ] (fun () ->
                    Container(
                        Container(Position = PositionType.Absolute, Inset = 0, BackgroundColor = Color.Rgb(200, 100, 50)),
                        Container(Position = PositionType.Absolute, Inset = 0, BackgroundColor = Color.Rgb(50, 100, 200), BlendMode = mode),
                        Width = 50,
                        Height = 50))
            $"{mode}:{color}"
        Enum.GetValues<BlendMode>() |> Array.map blend |> String.concat " "
    "clip-path", fun () ->
        boxed [ 70, 30; 30, 70 ] (fun box ->
            box.BackgroundColor <- red
            box.ClipPath <- VectorPath.Parse("M0 0 H10 V10 Z", 10, 10)
            box.ClipPathFit <- ContentFit.Fill)
    "clip-of-rounded-corners", fun () ->
        boxed [ 22, 22; 50, 50 ] (fun box ->
            box.BorderRadius <- 30
            box.Overflow <- Overflow.Hidden
            box.Children.Add(Container(Width = 60, Height = 60, BackgroundColor = red)))
    "clip-of-a-rotated-box", fun () ->
        boxed [ 50, 50; 22, 22; 50, 12 ] (fun box ->
            box.Overflow <- Overflow.Hidden
            box.Transform <- Transform.Rotation 45
            box.Children.Add(Container(Width = 200, Height = 200, FlexShrink = 0, BackgroundColor = red)))
    "transform-order", fun () ->
        boxed [ 150, 50; 150, 2; 50, 50; 190, 50 ] (fun box ->
            box.BackgroundColor <- red
            box.Transform <- Transform(100, 0, 90, 1, 2, 1))
    "transform-origin", fun () ->
        boxed [ 25, 25; 55, 55 ] (fun box ->
            box.BackgroundColor <- red
            box.Transform <- Transform.Scaling 0.5
            box.TransformOriginX <- 0
            box.TransformOriginY <- 0)
    "fade-at-the-edges", fun () ->
        let colors =
            boxed [ 50, 50; 50, 78 ] (fun box ->
                box.Overflow <- Overflow.Hidden
                box.OverflowFade <- Edges.Vertical 20.0
                box.Children.Add(Container(Width = 60, Height = 200, FlexShrink = 0, BackgroundColor = Color.Black)))
        let both = colors.Split ' '
        Join(both[0], both[1] <> "000000")
    "backdrop-blur", fun () ->
        let colors =
            Colors [ 47, 50; 53, 50 ] (fun () ->
                Container(
                    Container(Position = PositionType.Absolute, Width = 50, Height = 100, BackgroundColor = Color.Black),
                    Container(Position = PositionType.Absolute, Width = 100, Height = 100, BackdropBlur = 10),
                    Width = 100,
                    Height = 100))
        let edge = colors.Split ' '
        Join(edge[0] <> "000000", edge[1] <> "ffffff")
    "pixel-edges-are-sharp", fun () ->
        let page = Page(fun () ->
            Container(
                Container(Position = PositionType.Absolute, Left = 10.3, Top = 10.3, Width = 20, Height = 20, BorderWidth = 1, BorderColor = Color.Black),
                Width = 100,
                Height = 100,
                BackgroundColor = Color.White))
        let picture = ShowCell(page, 100, 100, 1.5).Capture()
        [ for y in 0..59 -> Pixel(picture, 30, y) ] |> List.distinct |> List.sort |> String.concat " "
    "capture-formats", fun () ->
        let picture = ShowCell(Page(fun () -> Container(Flex = 1, BackgroundColor = red)), 20, 10, 2).Capture()
        let copy = ImageSource.FromBytes(picture.EncodePng())
        Join(picture.Width, picture.Height, picture.RowBytes, picture.Pixels.Length, copy.Width, copy.Height, picture.ToImageSource().Width, picture.IsDegraded)
    "offscreen-render", fun () ->
        use session = OffscreenRenderSession.Create()
        let render options build =
            let task = session.RenderAsync(Page build, options)
            SpinWait.SpinUntil((fun () -> session.Service(); task.IsCompleted), 5000) |> ignore
            task.Result
        let small = render (OffscreenRenderOptions(LayoutSize(20, 10), 2)) (fun () -> Container(Width = 10, Height = 10, BackgroundColor = red))
        let filled = render (OffscreenRenderOptions.FromPixels(30, 30, background = blue)) (fun () -> Container())
        Join(small.Width, small.Height, Pixel(small, 5, 5), Array.last small.Pixels, filled.Width, Pixel(filled, 15, 15), session.RenderingDevice.Kind)
    "offscreen-error", fun () ->
        use session = OffscreenRenderSession.Create()
        let task = session.RenderAsync(Page(fun () -> raise (FormatException())), OffscreenRenderOptions(LayoutSize(20, 10)))
        SpinWait.SpinUntil((fun () -> session.Service(); task.IsCompleted), 5000) |> ignore
        if isNull task.Exception then "None" else task.Exception.InnerException.GetType().Name
]

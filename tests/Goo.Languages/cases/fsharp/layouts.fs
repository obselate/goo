module Layouts

open System
open System.Collections.Generic
open Goo
open type Kit

// Puts each child below and right of the one before it.
type Stairs() =
    static member val Step = LayoutKey<float> 10.0

    interface LayoutAlgorithm with
        member _.Measure(context, available) =
            let sizes = [ for i in 0 .. context.ChildCount - 1 -> context.MeasureChild(i, available) ]
            LayoutSize(sizes |> List.sumBy _.Width, sizes |> List.sumBy _.Height)

        member _.Arrange(context, finalSize) =
            let mutable at = 0.0
            for i in 0 .. context.ChildCount - 1 do
                let size = context.MeasureChild(i, finalSize)
                context.ArrangeChild(i, ElementRect(at, at, size.Width, size.Height))
                at <- at + context.GetChildTrait(i, Stairs.Step)

// Reports what a layout can read.
type Probe(report: string -> unit) =
    interface LayoutAlgorithm with
        member _.Measure(_, available) = available

        member _.Arrange(context, _) =
            report (
                if context.ChildCount = 0 then ""
                else
                    Join(context.ChildCount, context.ChildDisplay 0, N context.ColumnGap, N context.RowGap, context.Direction, N context.PixelDensity,
                        N(context.ResolveLength(Length.Percent 10, LayoutAxis.Horizontal).Value), N(context.ResolveLength(Length.Percent 10, LayoutAxis.Vertical).Value),
                        not (context.ResolveLength(Length.Auto, LayoutAxis.Vertical).HasValue),
                        context.MeasureChildBaseline(1, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded).Value > 0.0,
                        context.HasChildTrait(0, Stairs.Step), context.Scratch<List<int>>() = context.Scratch<List<int>>()))
            for i in 0 .. context.ChildCount - 1 do context.ArrangeChild(i, ElementRect())

let handles count = Array.init count (fun _ -> ElementHandle())

let block handle (width: float) (height: float) : Blob = Container(Handle = handle, Width = width, Height = height, FlexShrink = 0)

// Three boxes of 20, 30 and 40 units in a row of 200 units.
let row (change: Row -> unit) =
    let boxes = handles 3
    let build () : Blob =
        let row = Row(block boxes[0] 20 10, block boxes[1] 30 20, block boxes[2] 40 30, Width = 200, Height = 60)
        change row
        row
    Boxes boxes build

// The size of a box with a width that is not in layout units, in a parent of 200 units.
let width (width: Length) =
    let box = ElementHandle()
    let build () : Blob =
        let child: Blob =
            Container(Container(Width = 50, Height = 10), Container(Width = 30, Height = 10), Handle = box, Width = width, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, AlignSelf = AlignSelf.Start)
        Container(Container(Width = 200, FontSize = 20, Children = [| child |]))
    Show build |> ignore
    N box.BorderBox.Width

let laidWith (child: ElementHandle -> Blob) (layout: LayoutAlgorithm) count place =
    let boxes = handles count
    Boxes boxes (fun () -> Container(Children = Array.mapi (fun i box -> place (child box) i) boxes, Width = 200, Height = 100, Layout = layout))

let laid layout = laidWith (fun box -> Container(Handle = box, MinWidth = 10, MinHeight = 10)) layout
let laidBlocks layout = laidWith (fun box -> block box 20 10) layout
let alone (child: Blob) (_: int) = child

let cases : (string * (unit -> string)) list = [
    "row-and-column", fun () ->
        let boxes = handles 4
        Boxes boxes (fun () -> Column(Row(block boxes[0] 20 10, block boxes[1] 20 10), block boxes[2] 20 10, block boxes[3] 20 10))
    "container-is-a-column", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () -> Container(block boxes[0] 20 10, block boxes[1] 20 10))
    "justify-start", fun () -> row (fun row -> row.JustifyContent <- JustifyContent.Start)
    "justify-center", fun () -> row (fun row -> row.JustifyContent <- JustifyContent.Center)
    "justify-end", fun () -> row (fun row -> row.JustifyContent <- JustifyContent.End)
    "justify-between", fun () -> row (fun row -> row.JustifyContent <- JustifyContent.SpaceBetween)
    "justify-around", fun () -> row (fun row -> row.JustifyContent <- JustifyContent.SpaceAround)
    "justify-evenly", fun () -> row (fun row -> row.JustifyContent <- JustifyContent.SpaceEvenly)
    "align-start", fun () -> row (fun row -> row.AlignItems <- AlignItems.Start)
    "align-center", fun () -> row (fun row -> row.AlignItems <- AlignItems.Center)
    "align-end", fun () -> row (fun row -> row.AlignItems <- AlignItems.End)
    "align-stretch", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Row(Container(Handle = box, Width = 10), Height = 50))
    "align-self", fun () ->
        let boxes = handles 4
        Boxes boxes (fun () ->
            Row(
                Container(Handle = boxes[0], Width = 10, Height = 10, AlignSelf = AlignSelf.Start),
                Container(Handle = boxes[1], Width = 10, Height = 10, AlignSelf = AlignSelf.Center),
                Container(Handle = boxes[2], Width = 10, Height = 10, AlignSelf = AlignSelf.End),
                Container(Handle = boxes[3], Width = 10, AlignSelf = AlignSelf.Stretch),
                Height = 50,
                AlignItems = AlignItems.End))
    "align-baseline", fun () ->
        let boxes = handles 2
        Show(fun () ->
            Row(Text("a", Handle = boxes[0], FontFamily = "Test", FontSize = 10), Text("a", Handle = boxes[1], FontFamily = "Test", FontSize = 40), AlignItems = AlignItems.Baseline)) |> ignore
        Join(boxes[0].BorderBox.Y > 5.0, N boxes[1].BorderBox.Y)
    "grow", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () -> Row(Container(Handle = boxes[0], FlexGrow = 1), Container(Handle = boxes[1], FlexGrow = 3), Container(Handle = boxes[2], Width = 40), Width = 200, Height = 10))
    "shrink", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () ->
            Row(Container(Handle = boxes[0], Width = 200), Container(Handle = boxes[1], Width = 200, FlexShrink = 3), Container(Handle = boxes[2], Width = 50, FlexShrink = 0), Width = 250, Height = 10))
    "basis", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () -> Row(Container(Handle = boxes[0], FlexBasis = 50, Width = 10), Container(Handle = boxes[1], FlexBasis = Length.Percent 25), Width = 200, Height = 10))
    "flex", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () -> Row(Container(Handle = boxes[0], Flex = 1, Width = 100), Container(Handle = boxes[1], Flex = 2), Width = 300, Height = 10))
    "limits-while-flexing", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () ->
            Row(Container(Handle = boxes[0], Flex = 1, MaxWidth = 30), Container(Handle = boxes[1], Flex = 1, MinWidth = 150), Container(Handle = boxes[2], Flex = 1), Width = 300, Height = 10))
    "content-does-not-shrink", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Row(Container(Container(Width = 80, FlexShrink = 0), Handle = box, Flex = 1), Width = 50, Height = 10))
    "wrap", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () -> Row(Children = [| for box in boxes -> block box 80 10 |], Width = 200, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 10))
    "wrap-reverse", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () -> Row(Children = [| for box in boxes -> block box 80 10 |], Width = 200, Height = 20, FlexWrap = FlexWrap.WrapReverse))
    "align-the-lines", fun () ->
        let lines (align: AlignContent) =
            let boxes = handles 2
            Show(fun () -> Row(Children = [| for box in boxes -> block box 80 10 |], Width = 100, Height = 100, FlexWrap = FlexWrap.Wrap, AlignContent = align)) |> ignore
            $"{N boxes[0].BorderBox.Y},{N boxes[1].BorderBox.Y}"
        [ AlignContent.Start; AlignContent.Center; AlignContent.End; AlignContent.SpaceBetween; AlignContent.SpaceAround; AlignContent.Stretch ] |> List.map lines |> String.concat " "
    "reverse-directions", fun () ->
        let boxes = handles 4
        Boxes boxes (fun () ->
            Column(
                Container(block boxes[0] 20 10, block boxes[1] 30 10, FlexDirection = FlexDirection.RowReverse, Width = 100, Height = 10),
                Container(block boxes[2] 20 10, block boxes[3] 30 10, FlexDirection = FlexDirection.ColumnReverse, Width = 100, Height = 50)))
    "gap-before-row-and-column-gap", fun () ->
        row (fun row ->
            row.Gap <- 5
            row.ColumnGap <- 9
            row.AlignItems <- AlignItems.Start)
    "gap-in-percent", fun () ->
        row (fun row ->
            row.Gap <- Length.Percent 10
            row.AlignItems <- AlignItems.Start)
    "right-to-left", fun () ->
        row (fun row ->
            row.Direction <- Direction.RightToLeft
            row.AlignItems <- AlignItems.Start)
    "start-and-end-spacing", fun () ->
        let boxes = handles 2
        let make box (direction: Direction) = Container(Container(Handle = box, Height = 10, MarginStart = 5, MarginEnd = 7), Width = 100, PaddingStart = 10, PaddingEnd = 20, Direction = direction)
        Boxes boxes (fun () -> Column(make boxes[0] Direction.LeftToRight, make boxes[1] Direction.RightToLeft))
    "padding-border-and-content", fun () ->
        let box = ElementHandle()
        Show(fun () -> Container(Handle = box, Width = 100, Height = 50, Padding = Edges(1.0, 2.0, 3.0, 4.0), BorderWidth = Edges(5.0, 6.0, 7.0, 8.0), AlignSelf = AlignSelf.Start)) |> ignore
        let content = box.ContentBox
        Join(Box box, $"{N content.X},{N content.Y},{N content.Width},{N content.Height}")
    "margin", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Container(Container(Handle = box, Margin = Edges(1.0, 2.0, 3.0, 4.0), Height = 10), Container(Height = 1), Width = 100))
    "negative-margin", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () -> Column(Container(Handle = boxes[0], Height = 20), Container(Handle = boxes[1], Height = 20, Margin = Edges(-5.0, 0.0, 0.0, -3.0)), Width = 100))
    "percent-of-the-parent", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Container(Container(Handle = box, Width = Length.Percent 50, Height = Length.Percent 25, Padding = Length.Percent 10), Width = 200, Height = 100))
    "percent-of-an-open-parent", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Container(Container(Container(Handle = box, Height = Length.Percent 50, MinHeight = 7), FlexShrink = 0), Width = 100, Height = 80))
    "units-of-the-window", fun () -> Join(width (Length.Vw 10), width (Length.Vh 10), width (Length.Vmin 10), width (Length.Vmax 10))
    "units-of-the-font", fun () -> Join(width (Length.Em 2), width (Length.Rem 2))
    "widths-from-the-content", fun () -> Join(width Length.MinContent, width Length.MaxContent, width (Length.FitContent 60), width (Length.FitContent 500), width Length.Auto)
    "least-beats-most", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Container(Handle = box, Width = 50, MinWidth = 80, MaxWidth = 60, Height = 100, MaxHeight = 40, AlignSelf = AlignSelf.Start))
    "ratio", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () ->
            Column(
                Container(Handle = boxes[0], Width = 100, AspectRatio = 2),
                Container(Handle = boxes[1], Height = 30, AspectRatio = 2),
                Container(Handle = boxes[2], Width = 100, AspectRatio = 2, MaxHeight = 20),
                AlignItems = AlignItems.Start))
    "absolute-edges", fun () ->
        let boxes = handles 4
        let at i (change: Container -> unit) =
            let box = Container(Handle = boxes[i], Position = PositionType.Absolute)
            change box
            box
        Boxes boxes (fun () ->
            Container(
                at 0 (fun b -> b.Left <- 10; b.Top <- 5; b.Width <- 20; b.Height <- 10),
                at 1 (fun b -> b.Right <- 10; b.Bottom <- 5; b.Width <- 20; b.Height <- 10),
                at 2 (fun b -> b.Inset <- 8),
                at 3 (fun b -> b.Inset <- Length.Percent 10; b.Right <- 0),
                Width = 200,
                Height = 100,
                Padding = 3))
    "absolute-without-edges", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () ->
            Container(Container(Height = 10), Container(Handle = box, Position = PositionType.Absolute, Width = 5, Height = 5), Width = 50, Height = 50, Padding = 3, JustifyContent = JustifyContent.Center))
    "absolute-skips-static-parents", fun () ->
        let boxes = handles 2
        let make box (position: PositionType) =
            let child = Container(Handle = box, Position = PositionType.Absolute, Left = 0, Top = 0, Width = 5, Height = 5)
            Container(Container(child, Width = 50, Height = 20, Margin = 10, Position = position), Position = PositionType.Relative, Height = 40)
        Boxes boxes (fun () -> Column(make boxes[0] PositionType.Relative, make boxes[1] PositionType.Static))
    "relative-offset", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () -> Column(Container(Handle = boxes[0], Position = PositionType.Relative, Left = 5, Top = 6, Width = 10, Height = 10), block boxes[1] 10 10))
    "display-none", fun () ->
        let boxes = handles 3
        Show(fun () -> Row(block boxes[0] 10 10, Container(Handle = boxes[1], Width = 10, Height = 10, Display = Display.None), block boxes[2] 10 10, Gap = 5)) |> ignore
        Join(Box boxes[2], boxes[1].IsMounted, Box boxes[1])
    "visibility-hidden", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () -> Row(Container(Handle = boxes[0], Width = 10, Height = 10, Visibility = Visibility.Hidden), block boxes[1] 10 10))
    "transform-keeps-the-layout", fun () ->
        let boxes = handles 2
        Show(fun () -> Column(Container(Handle = boxes[0], Width = 20, Height = 20, Transform = Transform(Length.Percent 50, 5, 0, 2)), block boxes[1] 10 10, AlignItems = AlignItems.Start)) |> ignore
        let raw = boxes[0].RawBorderBox
        Join(Box boxes[0], $"{N raw.X},{N raw.Y},{N raw.Width},{N raw.Height}", Box boxes[1])
    "size-changes-with-the-window", fun () ->
        let box = ElementHandle()
        let host = Show(fun () -> Container(Handle = box, Flex = 1))
        let before = Box box
        host.Resize(200, 100, 200, 100)
        host.RenderFrame()
        Join(before, Box box)
    "scale-of-the-window", fun () ->
        let box = ElementHandle()
        let host = ShowCell(Page(fun () -> Container(Handle = box, Width = Length.Percent 50, Height = 10.3)), 200, 100, 2)
        let picture = host.Capture()
        let before = Box box
        host.Window.UiScale <- 2
        host.RenderFrame()
        Join(before, picture.Width, picture.Height, Box box)
    "grid-fixed-and-shared", fun () -> laid (Grid(GridTrack.Fixed 50, GridTrack.Fr(), GridTrack.Fr 2)) 4 alone
    "grid-content-tracks", fun () -> laid (Grid(GridTrack.Auto(), GridTrack.MinContent(), GridTrack.MaxContent 30, GridTrack.Fr())) 4 alone
    "grid-rows-and-gap", fun () ->
        let boxes = handles 4
        let grid = Grid([| GridTrack.Fr(); GridTrack.Fr() |], [| GridTrack.Fixed 20; GridTrack.Fr() |])
        Boxes boxes (fun () -> Container(Children = [| for box in boxes -> Container(Handle = box) :> Blob |], Width = 210, Height = 100, ColumnGap = 10, RowGap = 4, Layout = grid))
    "grid-places", fun () ->
        laid (Grid(GridTrack.Repeat(3, GridTrack.Fixed 30), AutoRows = GridTrack.Fixed 20)) 4 (fun child i ->
            match i with
            | 0 -> Grid.Place(child, column = 2, row = 1)
            | 1 -> Grid.Span(child, columns = 2)
            | 2 -> Grid.Span(child, rows = 2)
            | _ -> child)
    "grid-aligns", fun () ->
        laidBlocks (Grid(GridTrack.Fixed 60, AutoRows = GridTrack.Fixed 30, HorizontalAlign = LayoutAlign.Center, VerticalAlign = LayoutAlign.End)) 2 (fun child i ->
            if i = 0 then child else Grid.Align(child, LayoutAlign.End, LayoutAlign.Start))
    "grid-by-columns", fun () -> laid (Grid(Rows = [| GridTrack.Fixed 20; GridTrack.Fixed 20 |], AutoColumns = GridTrack.Fixed 30, Flow = GridFlow.Column)) 3 alone
    "grid-dense", fun () ->
        let place child i = if i = 1 then Grid.Span(child, columns = 2) else child
        let make dense = Grid(GridTrack.Repeat(2, GridTrack.Fixed 20), AutoRows = GridTrack.Fixed 10, Dense = dense)
        Join(laid (make false) 3 place, "|", laid (make true) 3 place)
    "grid-as-many-as-fit", fun () -> Join(laid (Grid.AutoFill 60) 2 alone, "|", laid (Grid.AutoFit 60) 2 alone)
    "grid-hidden-child", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () ->
            Container(Container(Display = Display.None), Container(Handle = boxes[0], Height = 5), Container(Handle = boxes[1], Height = 5), Width = 100, Layout = Grid(GridTrack.Fr(), GridTrack.Fr())))
    "grid-right-to-left", fun () ->
        let boxes = handles 2
        let grid = Grid(GridTrack.Fixed 20, GridTrack.Fixed 30)
        Boxes boxes (fun () -> Container(Children = [| for box in boxes -> Container(Handle = box, Height = 5) :> Blob |], Width = 100, Direction = Direction.RightToLeft, Layout = grid))
    "dock-edges", fun () ->
        laid Dock.Default 5 (fun child i ->
            match i with
            | 0 -> Dock.Top child
            | 1 -> Dock.Left child
            | 2 -> Dock.Right child
            | 3 -> Dock.Bottom child
            | _ -> child)
    "dock-keeps-the-last-size", fun () -> laid (Dock(lastChildFill = false)) 2 (fun child i -> if i = 0 then Dock.Start child else Dock.Place(child, DockEdge.End))
    "dock-right-to-left", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () ->
            Container(Dock.Start(Container(Handle = boxes[0], Width = 20)), Dock.Fill(Container(Handle = boxes[1])), Width = 100, Height = 10, Direction = Direction.RightToLeft, Layout = Dock.Default))
    "overlay-places", fun () ->
        laidBlocks Overlay.Center 3 (fun child i ->
            match i with
            | 1 -> Overlay.Place(child, LayoutAlign.End, LayoutAlign.Start)
            | 2 -> Overlay.Place(child, LayoutAlign.Start)
            | _ -> child)
    "overlay-size", fun () ->
        let boxes = handles 2
        Show(fun () ->
            Container(
                Container(
                    Container(Handle = boxes[0], Width = 50, Height = 20),
                    Overlay.Place(Container(Width = 200, Height = 90), ignoreSize = true),
                    Handle = boxes[1],
                    Layout = Overlay.Default,
                    AlignSelf = AlignSelf.Start))) |> ignore
        Box boxes[1]
    "sized-gets-the-space", fun () ->
        let seen = List<string>()
        let width = State<int> 100
        let build (size: LayoutSize) : Blob =
            seen.Add $"{N size.Width}x{N size.Height}"
            Container()
        let host = Show(fun () -> Container(Sized(build, Flex = 1), Width = width.Value, Height = 50))
        width.Value <- 80
        Frames(host, 2)
        String.Join(" ", seen)
    "sized-with-a-key", fun () ->
        let builds = ref 0
        let build (wide: int) : Blob =
            builds.Value <- builds.Value + 1
            Text $"{wide}"
        let host = Show(fun () -> Sized((fun size -> if size.Width < 90 then 1 else 0), build, Flex = 1))
        host.Resize(95, 50, 95, 50)
        Frames(host, 2)
        let same = builds.Value
        host.Resize(80, 50, 80, 50)
        Frames(host, 2)
        Join(same, builds.Value, Shown host)
    "custom-layout", fun () -> laidBlocks (Stairs()) 3 alone
    "custom-layout-measures", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () -> Container(Container(Container(Width = 20, Height = 10), Container(Width = 20, Height = 10), Handle = box, Layout = Stairs(), AlignSelf = AlignSelf.Start, Padding = 3)))
    "custom-layout-values", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () ->
            Container(Stairs.Step.Set(Container(Handle = boxes[0], Width = 5, Height = 5), 50), Container(Handle = boxes[1], Width = 5, Height = 5), Layout = Stairs(), Width = 200, Height = 100))
    "layout-key", fun () ->
        let key = LayoutKey<int> 7
        let box = Container()
        let before = Join(key.Has box, key.Get box, key.Default)
        key.Set(box, 9) |> ignore
        Join(before, key.Has box, key.Get box, key.Clear box, key.Clear box, key.Get box)
    "custom-layout-context", fun () ->
        let seen = ref ""
        Show(fun () ->
            Container(
                Container(Width = 30, Height = 10, Display = Display.None),
                Text("a", FontFamily = "Test", FontSize = 20),
                Width = 200,
                Height = 100,
                ColumnGap = 3,
                RowGap = 4,
                Direction = Direction.RightToLeft,
                Layout = Probe(fun text -> seen.Value <- text))) |> ignore
        seen.Value
    "custom-layout-error", fun () ->
        let page = Page((fun () -> Container(Width = 10, Height = 10, Layout = Probe(fun _ -> raise (FormatException "layout")))), OnFailed = (fun error -> Text error.Message))
        let host = ShowCell page
        host.RenderFrame()
        Shown host
    "z-order-in-the-picture", fun () ->
        let at (color: Color) z = Container(Position = PositionType.Absolute, Width = 50, Height = 50, BackgroundColor = color, ZIndex = z)
        let red, blue, auto = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255), Nullable()
        Join((Colors [ 5, 5 ] (fun () -> Container(at red auto, at blue auto))), (Colors [ 5, 5 ] (fun () -> Container(at red (Nullable 1), at blue auto))), (Colors [ 5, 5 ] (fun () -> Container(at red auto, at blue (Nullable -1)))))
    "overflow-cuts", fun () ->
        let make (overflow: Overflow) () : Blob = Container(Container(Width = 100, Height = 100, FlexShrink = 0, BackgroundColor = Color.Black), Width = 50, Height = 50, Overflow = overflow)
        Join((Colors [ 70, 20; 20, 20 ] (make Overflow.Visible)), (Colors [ 70, 20; 20, 20 ] (make Overflow.Hidden)), (Colors [ 70, 20; 20, 20 ] (make Overflow.Scroll)))
    "fractions-meet", fun () ->
        let boxes = handles 3
        Show(fun () -> Row(Children = [| for box in boxes -> Container(Handle = box, Flex = 1) :> Blob |], Width = 100, Height = 10)) |> ignore
        Join(boxes[0].BorderBox.Right = boxes[1].BorderBox.X, boxes[1].BorderBox.Right = boxes[2].BorderBox.X, N boxes[2].BorderBox.Right)
]

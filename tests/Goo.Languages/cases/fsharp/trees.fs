module Trees

// A page and the animation that it reads are recursive values.
#nowarn "40"

open System
open System.Collections.Generic
open Goo
open type Kit

type Named(name: char, box: ElementHandle, starts: List<string>) =
    inherit Cell()
    override _.Mounted() = starts.Add $"{name}"
    override _.Build() = Container(Handle = box, Height = 10)

type Reader(name: Context<string>) =
    inherit Cell()
    override _.Build() = Text(name.Read())

let red, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 0, 255)

let handles count = Array.init count (fun _ -> ElementHandle())

// Shows the rows of each step in one window and lists the place of every row.
let steps (rows: string list) =
    let shown = ref rows.Head
    let boxes = dict [ for name in "abcdef" -> name, ElementHandle() ]
    let starts = List<string>()
    let page = Page(fun () -> Column [| for name in shown.Value -> Cell.Mount<Named>((fun () -> Named(name, boxes[name], starts)), $"{name}") |])
    let host = ShowCell page
    let order () =
        let mounted = boxes |> Seq.filter _.Value.IsMounted |> Seq.sortBy _.Value.BorderBox.Y
        String.Join("", mounted |> Seq.map _.Key)
    let first = order ()
    let rest = [ for row in rows.Tail do
                     shown.Value <- row
                     page.Redraw()
                     host.RenderFrame()
                     order () ]
    Join(String.Join(" ", first :: rest), String.Join("", starts))

let scrollRange (build: ElementHandle -> Blob) =
    let box = ElementHandle()
    Show(fun () -> build box) |> ignore
    Join(N box.ScrollRange.X, N box.ScrollRange.Y)

let cases : (string * (unit -> string)) list = [
    "children-can-be-edited", fun () ->
        let a, b, c, d = Text "a", Text "b", Text "c", Text "d"
        let children = Column(a, b).Children
        let content (child: Blob) =
            match child with
            | :? Text as text -> text.Content
            | _ -> "-"
        children.Insert(1, c)
        children.Add d
        let order = String.Join("", Seq.map content children)
        let removed = Join(children.Remove a, children.Remove a, children.IndexOf d, children.Contains b)
        children.RemoveAt 0
        children[0] <- a
        let copy = Array.zeroCreate<Blob> 3
        children.CopyTo(copy, 1)
        let errors = Join(Error(fun () -> children.Insert(9, a)), Error(fun () -> children.RemoveAt -1), Error(fun () -> children[5] <- a), Error(fun () -> children.Add null))
        let kept = String.Join("", Seq.map content copy)
        children.Clear()
        Join(order, removed, kept, children.Count, children.IsReadOnly, errors)
    "children-without-a-list", fun () ->
        let none: Blob[] = null
        Join(Container(none).Children.Count, Button(none).Children.Count, Row(none).Children.Count, Text(null: TextSpan[]).Content)
    "rows-that-move", fun () -> steps [ "abcd"; "dcba"; "bdac"; "ab"; "fab"; "faeb"; "" ]
    "rows-that-move-to-the-end", fun () -> steps [ "abcdef"; "bcdefa"; "fabcde"; "abcdef" ]
    "rows-replaced-in-the-middle", fun () -> steps [ "abc"; "adc"; "aec"; "a"; "abc" ]
    "fixed-list-gap", fun () ->
        let list, third, sideways, second = ElementHandle(), ElementHandle(), ElementHandle(), ElementHandle()
        let marked index handle i : Blob = Container(Handle = if i = index then handle else null)
        let host = Show(fun () ->
            Column(
                Virtual(100, 20.0, marked 3 third, Handle = list, Height = 100, RowGap = 5),
                Virtual(100, (fun _ -> 20.0), marked 2 second, LayoutAxis.Horizontal, Handle = sideways, Height = 50, ColumnGap = 7)))
        let places = Join(N third.BorderBox.Y, N list.ScrollRange.Y, N second.BorderBox.X, N sideways.ScrollRange.X)
        list.JumpTo(y = 1000) |> ignore
        host.RenderFrame()
        Join(places, third.IsMounted, list.ScrollToItem("50", ScrollAlignment.Start, false), N list.ScrollOffset.Y)
    "fixed-list-that-shrinks", fun () ->
        let count = State<int> 100
        let list = ElementHandle()
        let host = Show(fun () -> Virtual(count.Value, (fun i -> float (10 + i % 3)), (fun i -> Text $"{i}" :> Blob), Handle = list, Height = 100))
        list.JumpTo(y = 900) |> ignore
        host.RenderFrame()
        let before = N list.ScrollOffset.Y
        count.Value <- 5
        Frames(host, 2)
        let few = N list.ScrollOffset.Y
        count.Value <- 0
        Frames(host, 2)
        Join(before, few, N list.ScrollRange.Y, isNull (host.Find AccessibilityRole.Text))
    "list-inside-a-scope", fun () ->
        let name = Context<string> "none"
        let value = State<string> "a"
        let read _ : Blob = Cell.Mount<Reader>(fun () -> Reader name)
        let host = Show(fun () -> name.Scope(value.Value, fun () -> Virtual(1, 20.0, read, Flex = 1)))
        let before = Shown host
        value.Value <- "b"
        Frames(host, 2)
        Join(before, Shown host)
    "same-blob-in-a-new-scope", fun () ->
        let name = Context<string> "none"
        let value = State<string> "a"
        let still = Column(Container(Cell.Mount<Reader>(fun () -> Reader name)))
        let host = Show(fun () -> name.Scope(value.Value, fun () -> still))
        let before = Shown host
        value.Value <- "b"
        Frames(host, 2)
        Join(before, Shown host)
    "sized-in-a-new-scope", fun () ->
        let name = Context<string> "none"
        let value = State<string> "a"
        let builds = ref 0
        let build (_: LayoutSize) : Blob =
            builds.Value <- builds.Value + 1
            Cell.Mount<Reader>(fun () -> Reader name)
        let host = Show(fun () -> name.Scope(value.Value, fun () -> Sized(build, Flex = 1)))
        let before = Shown host
        value.Value <- "b"
        Frames(host, 2)
        host.Resize(300, 200, 300, 200)
        Frames(host, 2)
        let noKey: Func<LayoutSize, string> = null
        Join(before, Shown host, builds.Value > 1, Error(fun () -> Sized.Create(noKey, fun _ -> Container() :> Blob)), Error(fun () -> Sized.Create((fun _ -> 1), null)))
    "gpu-surface-values", fun () ->
        let surface = GpuSurface(Fit = ContentFit.Cover, PixelsPerUnit = 2, Sampling = GpuSurfaceSampling.Nearest, Fallback = Text "no picture")
        Join(surface.Fit, surface.PixelsPerUnit, surface.Sampling, isNull surface.Session, Shown(Show(fun () -> surface)), Error(fun () -> GpuSurface(PixelsPerUnit = 0)), Error(fun () -> GpuSurface(PixelsPerUnit = nan)),
            Error(fun () -> GpuSurface(Fit = enum<ContentFit> 99)), Error(fun () -> GpuSurface(Sampling = enum<GpuSurfaceSampling> 99)), Error(fun () -> GpuSurface(null, enum<ContentFit> 99)))
    "enum-out-of-range", fun () ->
        let fit = enum<ContentFit> 99
        Join(Error(fun () -> Svg(Fit = fit)), Error(fun () -> Image(Fit = fit)), Error(fun () -> Shape(Fit = fit)), Error(fun () -> Container(Direction = enum<Direction> 99)))
    "dock-on-each-side", fun () ->
        let boxes = handles 6
        Boxes boxes (fun () ->
            Container(
                Dock.Top(Container(Handle = boxes[0], Height = 10)),
                Dock.Bottom(Container(Handle = boxes[1], Height = 20)),
                Dock.Left(Container(Handle = boxes[2], Width = 30)),
                Dock.Right(Container(Handle = boxes[3], Width = 40)),
                Dock.Top(Container(Handle = boxes[4], Height = 99, Display = Display.None)),
                Container(Handle = boxes[5]),
                Width = 200,
                Height = 100,
                Padding = 5.0,
                Layout = Dock true))
    "dock-with-its-own-size", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () ->
            let left, top = Dock.Left(Container(Handle = boxes[0], Width = 30, Height = 20)), Dock.Top(Container(Handle = boxes[1], Width = 50, Height = 15))
            Container(Container(left, top, Handle = boxes[2], Layout = Dock false), AlignItems = AlignItems.Start))
    "baseline-of-fields", fun () ->
        let boxes = handles 3
        let editor = new TextEditorController("Ag")
        Show(fun () ->
            Row(
                Text("Ag", Handle = boxes[0], FontFamily = "Test", FontSize = 40),
                TextEntry(Handle = boxes[1], DefaultValue = "Ag", FontFamily = "Test", FontSize = 20, Width = 50),
                TextEditor(editor, Handle = boxes[2], FontFamily = "Test", FontSize = 20, Width = 50, Height = 60),
                AlignItems = AlignItems.Baseline)) |> ignore
        Join(boxes[1].BorderBox.Y > boxes[0].BorderBox.Y, N(boxes[1].BorderBox.Y - boxes[2].BorderBox.Y))
    "wrap-with-a-placed-child", fun () ->
        let boxes = handles 4
        Boxes boxes (fun () ->
            Row(
                Container(Handle = boxes[0], Width = 40, Height = 10),
                Container(Handle = boxes[1], Position = PositionType.Absolute, Right = 0, Bottom = 0, Width = 5, Height = 5),
                Container(Handle = boxes[2], Width = 40, Height = 20),
                Container(Handle = boxes[3], Width = 40, Height = 10),
                Width = 100,
                Height = 60,
                FlexWrap = FlexWrap.Wrap,
                AlignContent = AlignContent.Start))
    "scroll-area-of-placed-children", fun () ->
        scrollRange (fun box ->
            Container(
                Container(Position = PositionType.Absolute, Left = 300, Top = 200, Width = 50, Height = 50),
                Container(Position = PositionType.Absolute, Left = -50, Top = 10, Width = 10, Height = 10),
                Handle = box,
                Width = 100,
                Height = 100,
                Overflow = Overflow.Scroll))
    "scroll-area-with-end-padding", fun () ->
        scrollRange (fun box -> Container(Container(Width = 300, Height = 300, FlexShrink = 0), Handle = box, Width = 100, Height = 100, Padding = 20.0, Overflow = Overflow.Scroll))
    "scroll-area-with-end-margin", fun () ->
        scrollRange (fun box -> Container(Container(Width = 300, Height = 300, FlexShrink = 0, Margin = 10.0), Handle = box, Width = 100, Height = 100, Overflow = Overflow.Scroll))
    "scroll-into-view-of-two-areas", fun () ->
        let outer, inner, row = ElementHandle(), ElementHandle(), ElementHandle()
        let space (height: int) = Container(Height = height, FlexShrink = 0)
        let host = Show(fun () ->
            Container(
                space 200,
                Container(space 150, Container(Handle = row, Height = 20, FlexShrink = 0), space 150, Handle = inner, Height = 80, FlexShrink = 0, Overflow = Overflow.Scroll),
                space 300,
                Handle = outer,
                Height = 100,
                Overflow = Overflow.Scroll))
        let asked = row.ScrollIntoView()
        Frames(host, 60)
        Join(asked, N outer.ScrollOffset.Y, N inner.ScrollOffset.Y, row.ScrollIntoView())
    "grid-too-narrow", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () ->
            let children: Blob[] = boxes |> Array.mapi (fun i box -> Container(Container(Width = 40 + i * 30, Height = 5), Handle = box))
            Container(Children = children, Width = 120, Layout = Grid [| GridTrack.Auto(); GridTrack.Auto(); GridTrack.Fr() |]))
    "grid-child-over-open-tracks", fun () ->
        let boxes = handles 3
        Boxes boxes (fun () ->
            let grid =
                Container(
                    Grid.Place(Container(Handle = boxes[0], Width = 100, Height = 5), columnSpan = 2),
                    Container(Handle = boxes[1], Width = 10, Height = 5),
                    Container(Handle = boxes[2], Height = 5),
                    Layout = Grid [| GridTrack.Auto(); GridTrack.Fr() |])
            Container(grid, AlignItems = AlignItems.Start))
    "placement-that-is-removed", fun () ->
        let placed = State<bool> true
        let box = ElementHandle()
        let child () : Blob =
            let child = Container(Handle = box, Width = 10, Height = 10)
            if placed.Value then Grid.Place(child, column = 1, row = 1) else child
        let host = Show(fun () -> Container(child (), Width = 100, Layout = Grid([| GridTrack.Fixed 50; GridTrack.Fixed 50 |], AutoRows = GridTrack.Fixed 20)))
        let before = Box box
        placed.Value <- false
        Frames(host, 2)
        Join(before, Box box)
    "overlay-right-to-left", fun () ->
        let boxes = handles 2
        Boxes boxes (fun () ->
            Container(
                Overlay.Place(Container(Handle = boxes[0], Width = 20, Height = 10), LayoutAlign.Start),
                Overlay.Place(Container(Handle = boxes[1], Width = 20, Height = 10), LayoutAlign.End),
                Width = 100,
                Height = 50,
                Direction = Direction.RightToLeft,
                Layout = Overlay.Default))
    "overlay-while-it-grows", fun () ->
        let wide = State<bool> false
        let left, right = ElementHandle(), ElementHandle()
        let side box (direction: Direction) =
            Container(
                Overlay.Place(Container(Handle = box, Width = 20, Height = 10), LayoutAlign.End, LayoutAlign.End),
                Width = (if wide.Value then 200 else 100),
                Height = 50,
                Direction = direction,
                Layout = Overlay.Default,
                LayoutTransition = LayoutTransition(TimeSpan.FromMilliseconds 500L, Easing.Linear))
        let host = Show(fun () -> Column(side left Direction.LeftToRight, side right Direction.RightToLeft))
        wide.Value <- true
        Frames(host, 15)
        let half = Join(left.BorderBox.X > 90.0 && left.BorderBox.X < 170.0, N right.BorderBox.X)
        Frames(host, 60)
        Join(half, Box left, Box right)
    "modal-menu", fun () ->
        let log = List<string>()
        let below, first, second = ElementHandle(), ElementHandle(), ElementHandle()
        let isOpen = State<bool> true
        let menu () : Blob =
            Portal(
                Button(Handle = first, Width = 20, Height = 20),
                Button(Handle = second, Width = 20, Height = 20),
                Placement = PortalPlacement.Bottom,
                FocusScope = FocusScopeOptions true,
                OnDismiss = (fun reason -> log.Add $"{reason}"))
        let host = Show(fun () -> Container(Button((fun () -> log.Add "below"), Handle = below, Width = 50, Height = 50), (if isOpen.Value then menu () else Container())))
        Frames(host, 2)
        let start = Join(first.IsFocused, below.Focus())
        for _ in 1..3 do Press(host, Key.Tab)
        let held = second.IsFocused
        Click(host, 10, 10)
        Press(host, Key.Escape)
        isOpen.Value <- false
        Frames(host, 2)
        Join(start, held, String.Join(",", log), first.IsMounted)
    "focus-comes-back-after-a-menu", fun () ->
        let field, inside = ElementHandle(), ElementHandle()
        let isOpen = State<bool> false
        let menu () : Blob = if isOpen.Value then Portal(Button(Handle = inside), FocusScope = FocusScopeOptions(true, true, inside)) else Container()
        let host = Show(fun () -> Column(TextEntry(Handle = field), Button(), menu ()))
        field.Focus() |> ignore
        host.RenderFrame()
        isOpen.Value <- true
        Frames(host, 2)
        let moved = inside.IsFocused
        isOpen.Value <- false
        Frames(host, 2)
        Join(moved, field.IsFocused)
    "three-buttons-in-order", fun () ->
        let boxes = handles 3
        let host = Show(fun () -> Column [| for box in boxes -> Button(Handle = box, Height = 20) :> Blob |])
        let after act =
            act ()
            host.RenderFrame()
            Array.FindIndex(boxes, fun box -> box.IsFocused)
        let next () = Press(host, Key.Tab)
        let back () = Press(host, Key.Tab, KeyModifiers.Shift)
        String.Join("", after next, after back, after back, after (fun () -> host.Window.Input.MoveFocus false |> ignore))
    "animated-value-after-a-rebuild", fun () ->
        let text = State<int> 0
        let rec page: Page =
            Page(fun () -> Container(Container(Width = 50, Height = 50, BackgroundColor = red, Animated = AnimatedStyle(Opacity = fade)), Text $"{text.Value}", BackgroundColor = Color.White))
        and fade: Anim<float> = page.Move 1.0
        let host = ShowCell(page, 100, 100)
        fade.To(0, Motion.Tween(TimeSpan.FromMilliseconds 100L, Easing.Linear))
        Frames(host, 3)
        text.Value <- 1
        Frames(host, 20)
        Join(N fade.Value, Pixel(host.Capture(), 25, 25))
    "style-that-is-shared", fun () ->
        let shared = Style(BackgroundColor = red, HoverStyle = Style(BackgroundColor = blue))
        let based = Style(BasedOn = shared, Width = 20)
        let b = ElementHandle()
        let host = Show(fun () -> Row(Container(Style = shared, Width = 50, Height = 50), Container(Handle = b, Style = based, Height = 50)))
        Move(host, 10, 10)
        let picture = host.Capture()
        Join(Pixel(picture, 10, 10), Pixel(picture, 60, 10), Box b, shared.With(Style(Width = 9)).Width)
    "edges-as-a-key", fun () ->
        let a, b = Edges<Color>(red, Top = blue), Edges<Color>(red, Top = blue)
        Join((a = b), (a.GetHashCode() = b.GetHashCode()), a.Equals(Edges<Color> red), (Edges<Color>(Left = red).GetHashCode() = Edges<Color>(Right = red).GetHashCode()))
]

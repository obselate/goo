module Elements

open System
open System.Collections.Generic
open System.IO
open System.Threading.Tasks
open Goo
open type Kit

type Rows(log: List<string>) =
    inherit VirtualState()
    static member val Last: VirtualOutput = null with get, set
    override _.NeedsRealize _ = isNull Rows.Last || log.Count = 0

    override _.Realize(_, output) =
        Rows.Last <- output
        output.ContentSize <- LayoutSize(100, 500)
        output.ItemCount <- 10
        output.Add(VirtualItem("row", 3, 0, 150, Text "row", 100, 50))

    override _.Commit() = log.Add "commit"
    override _.Cancel() = log.Add "cancel"
    override _.OffsetOf(_, _) = Nullable()
    override _.BoundsOf(_, _) = Nullable()
    override _.Dispose() = log.Add "dispose"

// A list source with one row per 50 units.
type Ladder(log: List<string>) =
    interface VirtualSource with
        member _.State current = if isNull current then new Rows(log) else current

// A list of 1000 rows of 20 units in a window of 100 units.
let list (row: int -> Blob) (change: Virtual -> unit) =
    let list = ElementHandle()
    let build () : Blob =
        let rows = Virtual.List(1000, 20.0, row)
        rows.Handle <- list
        rows.Flex <- 1
        change rows
        rows
    Show(build, 200, 100), list

// A box of 100 units that scrolls 1000 units of content.
let scroller (change: Container -> unit) =
    let box = ElementHandle()
    let build () : Blob =
        let rows: Blob[] = [| for i in 0..9 -> Container(Key = $"{i}", Width = 100, Height = 100, FlexShrink = 0) |]
        let scroller = Container(Children = rows, Handle = box, Width = 100, Height = 100, Overflow = Overflow.Scroll)
        change scroller
        scroller
    Show build, box

// A menu under a button of 50 by 20 units.
let menuAt (left: int) (top: int) placement (change: Portal -> unit) =
    let button, menu = ElementHandle(), ElementHandle()
    Show(fun () ->
        let portal = Portal(Container(Width = 80, Height = 40), Handle = menu, Anchor = button, Placement = placement)
        change portal
        Container(Container(Handle = button, Position = PositionType.Absolute, Left = left, Top = top, Width = 50, Height = 20), portal, Flex = 1)) |> ignore
    Box menu

let cases : (string * (unit -> string)) list = [
    "list-builds-what-is-visible", fun () ->
        let built = HashSet<int>()
        let _, list = list (fun i -> built.Add i |> ignore; Text $"{i}") ignore
        Join(built.Count < 30, built.Contains 4, built.Contains 500, N list.ScrollRange.Y)
    "list-scrolls-to-an-item", fun () ->
        let row = ElementHandle()
        let host, list = list (fun i -> Container(Handle = (if i = 500 then row else null), Height = 20)) ignore
        let found = list.ScrollToItem "500"
        Frames(host, 5)
        let start = Join(found, N list.ScrollOffset.Y, Box row)
        list.ScrollToItem("500", ScrollAlignment.End) |> ignore
        Frames(host, 5)
        let ``end`` = N list.ScrollOffset.Y
        list.ScrollToItem("500", ScrollAlignment.Center) |> ignore
        Frames(host, 5)
        let center = N list.ScrollOffset.Y
        list.ScrollToItem("503", ScrollAlignment.Nearest) |> ignore
        Frames(host, 5)
        Join(start, ``end``, center, N list.ScrollOffset.Y)
    "list-offset-of-an-item", fun () ->
        let _, list = list (fun _ -> Container()) ignore
        Join(N(list.ScrollOffsetOf("700").Value.Y), N(list.ScrollOffsetOf("700", ScrollAlignment.End).Value.Y), not (list.ScrollOffsetOf "nothing").HasValue, list.VisibleAnchor.Value.Key)
    "list-with-many-heights", fun () ->
        let list, third = ElementHandle(), ElementHandle()
        let row i : Blob = Container(Handle = (if i = 3 then third else null), Height = 10 + i)
        Show(fun () -> Virtual(100, (fun i -> float (10 + i)), row, Handle = list, Flex = 1)) |> ignore
        Join(Box third, N(list.ScrollOffsetOf("10").Value.Y))
    "list-sideways", fun () ->
        let list, third = ElementHandle(), ElementHandle()
        let row i : Blob = Container(Handle = if i = 3 then third else null)
        Show(fun () -> Virtual(100, 50.0, row, LayoutAxis.Horizontal, Handle = list, Flex = 1)) |> ignore
        Join(N third.BorderBox.X, N third.BorderBox.Width, N list.ScrollRange.X, N list.ScrollRange.Y)
    "list-gap", fun () ->
        let third = ElementHandle()
        let _, list = list (fun i -> Container(Handle = (if i = 3 then third else null), Height = 20)) (fun rows -> rows.Gap <- 5)
        Join(N third.BorderBox.Y, N list.ScrollRange.Y)
    "list-follows-state", fun () ->
        let state = State<string> "a"
        let page = Page(fun () -> Virtual(1, 20.0, (fun i -> Text $"{state.Value}{i}" :> Blob), Flex = 1))
        let host = ShowCell page
        state.Value <- "b"
        host.RenderFrame()
        Join(Shown host, page.Builds)
    "list-keeps-its-place", fun () ->
        let count = State<int> 1000
        let list = ElementHandle()
        let host = Show((fun () -> Virtual(count.Value, 20.0, (fun _ -> Container(Height = 20) :> Blob), Handle = list, Flex = 1)), 200, 100)
        list.JumpTo(y = 5000) |> ignore
        host.RenderFrame()
        count.Value <- 1100
        Frames(host, 3)
        let kept = N list.ScrollOffset.Y
        count.Value <- 10
        Frames(host, 3)
        Join(kept, N list.ScrollOffset.Y)
    "list-anchor", fun () ->
        let host, list = list (fun _ -> Container(Height = 20)) ignore
        let found = list.RestoreAnchor(VirtualScrollAnchor("40", Point(0, 5)))
        Frames(host, 3)
        Join(found, N list.ScrollOffset.Y, list.RestoreAnchor(VirtualScrollAnchor("nothing", Point())))
    "list-without-a-source", fun () -> Error(fun () -> Show(fun () -> Virtual()))
    "own-list-source", fun () ->
        let log = List<string>()
        let host = Show(fun () -> Virtual(Ladder log, Flex = 1))
        Join(Shown host, log.Contains "commit", Error(fun () -> Rows.Last.ItemCount), Error(fun () -> Rows.Last.Add(VirtualItem())))
    "scroll-by-code", fun () ->
        let host, box = scroller ignore
        let jumped = box.JumpTo(y = 250)
        host.RenderFrame()
        let jump = N box.ScrollOffset.Y
        box.ScrollBy(dy = 100) |> ignore
        Frames(host, 120)
        let by = N box.ScrollOffset.Y
        box.ScrollTo(y = 50) |> ignore
        Frames(host, 120)
        let ``to`` = N box.ScrollOffset.Y
        box.ScrollToEnd() |> ignore
        Frames(host, 120)
        Join(jumped, jump, by, ``to``, N box.ScrollOffset.Y, box.IsAtEndY, N box.ScrollRange.Y)
    "scroll-past-the-end", fun () ->
        let host, box = scroller ignore
        box.JumpTo(y = 5000) |> ignore
        host.RenderFrame()
        let ``end`` = N box.ScrollOffset.Y
        box.JumpTo(y = 0) |> ignore
        host.RenderFrame()
        Join(``end``, N box.ScrollOffset.Y, Error(fun () -> box.JumpTo(y = -5)))
    "scroll-into-view", fun () ->
        let outer, inner, target = ElementHandle(), ElementHandle(), ElementHandle()
        let host = Show(fun () ->
            Container(
                Container(Height = 300, FlexShrink = 0),
                Container(Container(Height = 200, FlexShrink = 0), Container(Handle = target, Height = 20, FlexShrink = 0), Handle = inner, Height = 100, FlexShrink = 0, OverflowY = Overflow.Scroll),
                Handle = outer,
                Height = 100,
                Width = 100,
                OverflowY = Overflow.Scroll))
        target.ScrollIntoView() |> ignore
        Frames(host, 120)
        Join(N inner.ScrollOffset.Y, N outer.ScrollOffset.Y, target.BorderBox.Y >= 0.0 && target.BorderBox.Bottom <= 100.0)
    "scroll-with-the-wheel", fun () ->
        let host, box = scroller ignore
        Wheel(host, 50, 50, 0, -1)
        let one = box.ScrollOffset.Y
        Wheel(host, 50, 50, 0, 1)
        Join(one > 0.0, N box.ScrollOffset.Y)
    "scroll-inside-a-scroll", fun () ->
        let outer, inner, box = ElementHandle(), ElementHandle(), ElementHandle()
        let host = Show(fun () ->
            Container(
                Container(
                    Container(Handle = box, Width = 400, Height = 50, FlexShrink = 0, BackgroundColor = Color.Black),
                    Handle = inner,
                    Width = 100,
                    Height = 50,
                    FlexShrink = 0,
                    OverflowX = Overflow.Scroll,
                    Margin = Edges(150.0, 0.0, 0.0, 0.0)),
                Container(Height = 300, FlexShrink = 0),
                Handle = outer,
                Width = 100,
                Height = 100,
                OverflowY = Overflow.Scroll,
                BackgroundColor = Color.White))
        outer.JumpTo(y = 100) |> ignore
        host.RenderFrame()
        Join(Pixel(host.Capture(), 50, 70), N inner.ScrollRange.X, N inner.ScrollRange.Y)
    "scrollbar-takes-space", fun () ->
        let width bar =
            let row = ElementHandle()
            Show(fun () -> Container(Container(Handle = row, Height = 500, FlexShrink = 0), Width = 100, Height = 100, OverflowY = Overflow.Scroll, Scrollbar = bar)) |> ignore
            N row.BorderBox.Width
        Join(width (Scrollbar()), width Scrollbar.Hidden, width (Scrollbar(ReserveSpace = true, Thickness = 20)))
    "scrollbar-is-visible", fun () ->
        let make visibility () : Blob =
            let bar = Scrollbar(Visibility = visibility, Thickness = 20, Inset = 0, ThumbColor = Color.Rgb(255, 0, 0), TrackColor = Color.Rgb(0, 0, 255))
            Container(Container(Height = 500, FlexShrink = 0), Width = 100, Height = 100, OverflowY = Overflow.Scroll, Scrollbar = bar)
        Join(Colors [ 90, 10; 90, 90 ] (make ScrollbarVisibility.Always), Colors [ 90, 10 ] (make ScrollbarVisibility.Hidden))
    "scrollbar-drag", fun () ->
        let host, box = scroller (fun scroller ->
            scroller.OverflowX <- Overflow.Hidden
            scroller.Scrollbar <- Scrollbar(Visibility = ScrollbarVisibility.Always, Thickness = 20, Inset = 0))
        Move(host, 90, 5)
        Down(host, 90, 5)
        Move(host, 90, 50)
        Move(host, 90, 200)
        let ``end`` = box.IsAtEndY
        Up(host, 90, 200)
        Join(``end``, N box.ScrollOffset.Y)
    "menu-places", fun () ->
        [ PortalPlacement.Bottom; PortalPlacement.BottomStart; PortalPlacement.BottomEnd; PortalPlacement.Top; PortalPlacement.TopStart; PortalPlacement.TopEnd
          PortalPlacement.Left; PortalPlacement.LeftStart; PortalPlacement.LeftEnd; PortalPlacement.Right; PortalPlacement.RightStart; PortalPlacement.RightEnd ]
        |> List.map (fun place -> menuAt 100 100 place ignore)
        |> String.concat " "
    "menu-flips-and-stays-inside", fun () ->
        Join(menuAt 100 270 PortalPlacement.BottomStart ignore, menuAt 100 10 PortalPlacement.TopStart ignore, menuAt 380 100 PortalPlacement.BottomStart ignore, menuAt 330 100 PortalPlacement.RightStart ignore)
    "menu-limits", fun () ->
        Join(menuAt 100 100 PortalPlacement.BottomStart (fun portal -> portal.AnchorRect <- ElementRect(10, 5, 5, 5)),
            menuAt 100 100 PortalPlacement.BottomStart (fun portal -> portal.CollisionBounds <- ElementRect(0, 0, 150, 200)))
    "menu-without-an-anchor", fun () ->
        let free, lost = ElementHandle(), ElementHandle()
        Show(fun () ->
            Container(
                Portal(Container(Width = 10, Height = 10), Handle = free),
                Portal(Container(Width = 10, Height = 10), Handle = lost, Anchor = ElementHandle()),
                Padding = 30,
                Overflow = Overflow.Hidden,
                Width = 50,
                Height = 50)) |> ignore
        Join($"{N free.BorderBox.X},{N free.BorderBox.Y}", lost.IsMounted)
    "menu-above-the-page", fun () ->
        Colors [ 25, 25; 25, 70; 25, 90 ] (fun () ->
            Container(
                Portal(Container(Width = 50, Height = 50, BackgroundColor = Color.Rgb(255, 0, 0)), ZIndex = 2),
                Portal(Container(Width = 50, Height = 80, BackgroundColor = Color.Rgb(0, 255, 0)), ZIndex = 1),
                Container(Width = 50, Height = 100, BackgroundColor = Color.Rgb(0, 0, 255))))
    "menu-dismiss", fun () ->
        let log = List<string>()
        let shown = State<bool> true
        let dismiss (reason: PopupDismissReason) =
            log.Add $"{reason}"
            shown.Value <- false
        let menu () : Blob =
            if shown.Value then Portal(Container(Width = 50, Height = 50), OnDismiss = dismiss, Position = PositionType.Absolute, Left = 0, Top = 0) else Container()
        let host = Show(fun () -> Container(Button((fun () -> log.Add "button"), Width = 400, Height = 300), menu ()))
        Click(host, 25, 25)
        log.Add "|"
        Click(host, 200, 200)
        shown.Value <- true
        host.RenderFrame()
        Press(host, Key.Escape)
        String.Join(" ", log)
    "menu-scrim", fun () ->
        let host = Show(fun () ->
            Container(
                Portal(Container(Width = 50, Height = 50), Scrim = Color.Rgba(0, 0, 0, 128), Position = PositionType.Absolute, Left = 100, Top = 100),
                Width = 400,
                Height = 300,
                BackgroundColor = Color.White))
        match Pixel(host.Capture(), 5, 5) with
        | "ffffff" | "000000" as color -> color
        | _ -> "dark"
    "menu-hides-with-its-anchor", fun () ->
        let box, button, menu = ElementHandle(), ElementHandle(), ElementHandle()
        let host = Show(fun () ->
            Container(
                Container(Container(Handle = button, Height = 20, FlexShrink = 0), Container(Height = 500, FlexShrink = 0), Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll),
                Portal(Container(Width = 80, Height = 40, BackgroundColor = Color.Rgb(255, 0, 0)), Handle = menu, Anchor = button, HideWhenAnchorClipped = true),
                Width = 400,
                Height = 300,
                BackgroundColor = Color.White))
        let before = Pixel(host.Capture(), 10, 40)
        box.JumpTo(y = 100) |> ignore
        host.RenderFrame()
        host.RenderFrame()
        Join(before, Pixel(host.Capture(), 10, 40), Pixel(host.Capture(), 10, 10), menu.IsMounted)
    "handle-without-an-element", fun () ->
        let handle = ElementHandle()
        Join(handle.IsMounted, handle.Activate(), handle.ScrollTo(y = 5), handle.ScrollIntoView(), handle.CancelGestures(), handle.IsFocused, Box handle)
    "handle-focus-before-the-mount", fun () ->
        let handle = ElementHandle()
        let stored = handle.Focus()
        Show(fun () -> Row(Button(), Button(Handle = handle))).RenderFrame()
        Join(stored, handle.IsFocused)
    "handle-on-two-elements", fun () ->
        let handle = ElementHandle()
        Error(fun () -> Show(fun () -> Row(Container(Handle = handle), Container(Handle = handle))))
    "handle-changes", fun () ->
        let handle = ElementHandle()
        let width = State<int> 50
        let log = List<string>()
        handle.add_MetricsChanged(fun metrics -> log.Add $"{metrics.IsMounted}:{N metrics.BorderBox.Width}")
        let host = Show(fun () -> if width.Value = 0 then Text "a" else Container(Handle = handle, Width = width.Value, Height = 5))
        host.RenderFrame()
        width.Value <- 70
        Frames(host, 2)
        Frames(host, 2)
        width.Value <- 0
        Frames(host, 2)
        String.Join(" ", log)
    "picture-size", fun () ->
        let a, b, c = ElementHandle(), ElementHandle(), ElementHandle()
        let picture = Fill(Color.White, 40, 20)
        Boxes [ a; b; c ] (fun () -> Column(Image(picture, Handle = a), Image(picture, Handle = b, Width = 100), Image(picture, Handle = c, PixelsPerUnit = 2), AlignItems = AlignItems.Start))
    "picture-fit", fun () ->
        [ ContentFit.Fill; ContentFit.Contain; ContentFit.Cover; ContentFit.None ]
        |> List.map (fun fit -> Colors [ 50, 50; 50, 5; 5, 50; 5, 5 ] (fun () -> Image(Fill(Color.Rgb(255, 0, 0), 40, 20), fit, Width = 100, Height = 100)))
        |> String.concat " | "
    "picture-while-loading", fun () ->
        let gate = TaskCompletionSource<ImageSource>()
        let source = ImageSource.FromAsync(fun _ -> gate.Task)
        let host = Show(fun () -> Image(source, Width = 50, Height = 50, Placeholder = Text "loading", Fallback = Text "failed"))
        host.RenderFrame()
        let loading = Shown host
        gate.SetResult(Fill(Color.Rgb(255, 0, 0)))
        Wait(host, fun () -> isNull (host.Find AccessibilityRole.Text)) |> ignore
        Join(loading, Shown host, Pixel(host.Capture(), 25, 25))
    "picture-that-fails", fun () ->
        let errors = ref 0
        let source = ImageSource.FromAsync(fun _ -> Task.FromException<ImageSource>(IOException "gone"))
        let host = Show(fun () -> Image(source, Width = 50, Height = 50, Fallback = Text "failed", OnLoadFailed = (fun _ -> errors.Value <- errors.Value + 1)))
        Wait(host, fun () -> errors.Value > 0 && not (isNull (host.Find AccessibilityRole.Text))) |> ignore
        Join(Shown host, errors.Value)
    "picture-reads-and-writes", fun () ->
        let picture = Fill(Color.Rgba(200, 100, 50, 255), 8, 4)
        let copy = ImageSource.FromBytes(picture.EncodePng())
        let pixels = Array.zeroCreate<byte> (8 * 4 * 4)
        copy.CopyPixels pixels
        let crop = copy.Crop(1, 1, 3, 2)
        let small = copy.Resize(4, 2)
        Join(copy.Width, copy.Height, pixels[0], pixels[1], pixels[2], pixels[3], crop.Width, crop.Height, small.Width, small.Height, Error(fun () -> copy.Crop(5, 0, 5, 1)))
    "picture-from-bad-bytes", fun () ->
        let bytes = [| 1uy; 2uy; 3uy |]
        Join(isNull (ImageSource.TryDecode bytes), Error(fun () -> ImageSource.FromBytes bytes) <> "None", Error(fun () -> new ImageSource(2, 2, bytes)))
    "picture-limits", fun () -> Error(fun () -> ImageSource.FromBytes(Fill(Color.White, 64, 64).EncodePng(), ImageDecodeOptions(MaxPixelsPerSide = 32)))
    "picture-thumbnail", fun () ->
        let small = ImageSource.FromBytes(Fill(Color.White, 64, 32).EncodePng(), ImageDecodeOptions.Thumbnail(16, 16))
        Join(small.Width, small.Height)
    "picture-dispose", fun () ->
        let picture = Fill Color.White
        picture.Dispose()
        picture.Dispose()
        Join(picture.IsDisposed, Error picture.EncodePng)
    "picture-that-changes", fun () ->
        let source = new DynamicImageSource()
        let host = Show(fun () -> Image(source, Width = 50, Height = 50))
        let empty = source.HasImage
        source.Publish(1, 1, [| 255uy; 0uy; 0uy; 255uy |]) |> ignore
        host.RenderFrame()
        let red = Pixel(host.Capture(), 25, 25)
        source.Publish(1, 1, [| 0uy; 255uy; 0uy; 255uy |]) |> ignore
        host.RenderFrame()
        let green = Pixel(host.Capture(), 25, 25)
        source.Clear()
        Join(empty, red, green, source.HasImage)
    "picture-as-a-background", fun () ->
        Colors [ 25, 25; 25, 2 ] (fun () ->
            Container(Width = 50, Height = 50, BackgroundColor = Color.Rgb(0, 0, 255), BackgroundImageSource = Fill(Color.Rgb(255, 0, 0), 40, 20), BackgroundImageFit = ContentFit.Contain))
    "svg-size-and-colors", fun () ->
        let svg = SvgSource.Parse """<svg viewBox="0 0 40 20"><rect width="20" height="20" fill="#ff0000"/><circle cx="30" cy="10" r="9" fill="currentColor"/></svg>"""
        let box = ElementHandle()
        let picture = Colors [ 10, 10; 60, 20; 41, 1 ] (fun () -> Container(Svg(svg, Handle = box, Width = 80, Color = Color.Rgb(0, 255, 0)), AlignItems = AlignItems.Start))
        Join(N svg.ViewBoxWidth, N svg.ViewBoxHeight, Box box, picture)
    "svg-transform-of-the-root", fun () ->
        let svg = SvgSource.Parse """<svg viewBox="0 0 100 100" transform="translate(30 0)"><rect x="10" y="10" width="20" height="20" fill="black"/></svg>"""
        Colors [ 20, 20; 50, 20 ] (fun () -> Svg(svg, Width = 100, Height = 100))
    "svg-bad-text", fun () -> Join(Error(fun () -> SvgSource.Parse "<svg"), Error(fun () -> SvgSource.Parse ""))
    "text-spans-and-content", fun () ->
        let text = Text(TextSpan("a", Style(FontWeight = 700)), "b")
        let before = Join(text.Content, text.StyleRanges.Count)
        text.Content <- "new"
        Join(before, text.Content, text.StyleRanges.Count)
    "disabled-reaches-the-children", fun () ->
        let clicks = ref 0
        let host = Show(fun () -> Container(Button((fun () -> clicks.Value <- clicks.Value + 1), Width = 50, Height = 50), Disabled = true))
        Click(host, 20, 20)
        Join(clicks.Value, host.Find(AccessibilityRole.Button).Disabled)
    "hidden-elements-take-no-input", fun () ->
        let clicks = ref 0
        let host = Show(fun () -> Button((fun () -> clicks.Value <- clicks.Value + 1), Width = 50, Height = 50, Visibility = Visibility.Hidden))
        Click(host, 20, 20)
        Join(clicks.Value, isNull (host.Find AccessibilityRole.Button))
    "button-without-a-handler", fun () ->
        let host = Show(fun () -> Button(Text "a"))
        host.Click AccessibilityRole.Button
        host.Find(AccessibilityRole.Button).Name
    "deep-tree", fun () ->
        let box = ElementHandle()
        Boxes [ box ] (fun () ->
            let mutable inner: Blob = Container(Handle = box, Width = 5, Height = 5)
            for _ in 1..50 do inner <- Container inner
            inner)
]

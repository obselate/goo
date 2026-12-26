Imports System.IO

Module Elements
    ' A list of 1000 rows of 20 units in a window of 100 units.
    Private Function ShowList(list As ElementHandle, row As Func(Of Integer, Blob), Optional gap As Length? = Nothing) As HeadlessWindowHost
        Return Show(
            Function()
                Dim rows = Virtual.List(1000, 20, row)
                rows.Handle = list
                rows.Flex = 1
                rows.Gap = gap
                Return rows
            End Function, 200, 100)
    End Function

    ' A box of 100 units that scrolls 1000 units of content.
    Private Function ShowScroller(box As ElementHandle, Optional change As Action(Of Container) = Nothing) As HeadlessWindowHost
        Return Show(
            Function()
                Dim rows = Enumerable.Range(0, 10).Select(Of Blob)(Function(i) New Container With {.Key = $"{i}", .Width = 100, .Height = 100, .FlexShrink = 0})
                Dim scroller = New Container(rows.ToArray()) With {.Handle = box, .Width = 100, .Height = 100, .Overflow = Overflow.Scroll}
                change?.Invoke(scroller)
                Return scroller
            End Function)
    End Function

    ' A menu under a button of 50 by 20 units at 100, 100.
    Private Function MenuBox(placement As PortalPlacement, Optional change As Action(Of Portal) = Nothing, Optional left As Double = 100, Optional top As Double = 100) As String
        Dim button, menu As New ElementHandle()
        Show(
            Function()
                Dim popup = New Portal(New Container With {.Width = 80, .Height = 40}) With {.Handle = menu, .Anchor = button, .Placement = placement}
                change?.Invoke(popup)
                Return New Container(New Container With {.Handle = button, .Position = PositionType.Absolute, .Left = left, .Top = top, .Width = 50, .Height = 20}, popup) With {.Flex = 1}
            End Function)
        Return Box(menu)
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("list-builds-what-is-visible", Function()
            Dim built = New HashSet(Of Integer)
            Dim list = New ElementHandle()
            ShowList(list,
                Function(i)
                    built.Add(i)
                    Return New Text($"{i}")
                End Function)
            Return Join(built.Count < 30, built.Contains(4), built.Contains(500), N(list.ScrollRange.Y))
        End Function),
        ("list-scrolls-to-an-item", Function()
            Dim row, list As New ElementHandle()
            Dim host = ShowList(list, Function(i) New Container With {.Handle = If(i = 500, row, Nothing), .Height = 20})
            Dim found = list.ScrollToItem("500")
            Frames(host, 5)
            Dim start = Join(found, N(list.ScrollOffset.Y), Box(row))
            list.ScrollToItem("500", ScrollAlignment.End)
            Frames(host, 5)
            Dim bottom = N(list.ScrollOffset.Y)
            list.ScrollToItem("500", ScrollAlignment.Center)
            Frames(host, 5)
            Dim center = N(list.ScrollOffset.Y)
            list.ScrollToItem("503", ScrollAlignment.Nearest)
            Frames(host, 5)
            Return Join(start, bottom, center, N(list.ScrollOffset.Y))
        End Function),
        ("list-offset-of-an-item", Function()
            Dim list = New ElementHandle()
            ShowList(list, Function(i) New Container())
            Return Join(N(list.ScrollOffsetOf("700").Value.Y), N(list.ScrollOffsetOf("700", ScrollAlignment.End).Value.Y), list.ScrollOffsetOf("nothing") Is Nothing, list.VisibleAnchor.Value.Key)
        End Function),
        ("list-with-many-heights", Function()
            Dim list, third As New ElementHandle()
            Show(Function() New Virtual(100, Function(i) 10 + i, Function(i) New Container With {.Handle = If(i = 3, third, Nothing), .Height = 10 + i}) With {.Handle = list, .Flex = 1})
            Return Join(Box(third), N(list.ScrollOffsetOf("10").Value.Y))
        End Function),
        ("list-sideways", Function()
            Dim list, third As New ElementHandle()
            Show(Function() New Virtual(100, 50, Function(i) New Container With {.Handle = If(i = 3, third, Nothing)}, LayoutAxis.Horizontal) With {.Handle = list, .Flex = 1})
            Return Join(N(third.BorderBox.X), N(third.BorderBox.Width), N(list.ScrollRange.X), N(list.ScrollRange.Y))
        End Function),
        ("list-gap", Function()
            Dim list, third As New ElementHandle()
            ShowList(list, Function(i) New Container With {.Handle = If(i = 3, third, Nothing), .Height = 20}, gap:=5)
            Return Join(N(third.BorderBox.Y), N(list.ScrollRange.Y))
        End Function),
        ("list-follows-state", Function()
            Dim state = New State(Of String)("a")
            Dim page = New Page(Function() New Virtual(1, 20, Function(i) New Text($"{state.Value}{i}")) With {.Flex = 1})
            Dim host = Show(page)
            state.Value = "b"
            host.RenderFrame()
            Return Join(Shown(host), page.Builds)
        End Function),
        ("list-keeps-its-place", Function()
            Dim count = New State(Of Integer)(1000)
            Dim list = New ElementHandle()
            Dim host = Show(Function() New Virtual(count.Value, 20, Function(i) New Container With {.Height = 20}) With {.Handle = list, .Flex = 1}, 200, 100)
            list.JumpTo(y:=5000)
            host.RenderFrame()
            count.Value = 1100
            Frames(host, 3)
            Dim kept = N(list.ScrollOffset.Y)
            count.Value = 10
            Frames(host, 3)
            Return Join(kept, N(list.ScrollOffset.Y))
        End Function),
        ("list-anchor", Function()
            Dim list = New ElementHandle()
            Dim host = ShowList(list, Function(i) New Container With {.Height = 20})
            Dim found = list.RestoreAnchor(New VirtualScrollAnchor("40", New Point(0, 5)))
            Frames(host, 3)
            Return Join(found, N(list.ScrollOffset.Y), list.RestoreAnchor(New VirtualScrollAnchor("nothing", Nothing)))
        End Function),
        ("list-without-a-source", Function() ErrorOf(Sub() Show(Function() New Virtual()))),
        ("own-list-source", Function()
            Dim log = New List(Of String)
            Dim host = Show(Function() New Virtual(New Ladder(log)) With {.Flex = 1})
            Return Join(Shown(host), log.Contains("commit"), ErrorOf(Function() Ladder.Last.ItemCount), ErrorOf(Sub() Ladder.Last.Add(Nothing)))
        End Function),
        ("scroll-by-code", Function()
            Dim box = New ElementHandle()
            Dim host = ShowScroller(box)
            Dim jumped = box.JumpTo(y:=250)
            host.RenderFrame()
            Dim jump = N(box.ScrollOffset.Y)
            box.ScrollBy(dy:=100)
            Frames(host, 120)
            Dim moved = N(box.ScrollOffset.Y)
            box.ScrollTo(y:=50)
            Frames(host, 120)
            Dim target = N(box.ScrollOffset.Y)
            box.ScrollToEnd()
            Frames(host, 120)
            Return Join(jumped, jump, moved, target, N(box.ScrollOffset.Y), box.IsAtEndY, N(box.ScrollRange.Y))
        End Function),
        ("scroll-past-the-end", Function()
            Dim box = New ElementHandle()
            Dim host = ShowScroller(box)
            box.JumpTo(y:=5000)
            host.RenderFrame()
            Dim bottom = N(box.ScrollOffset.Y)
            box.JumpTo(y:=0)
            host.RenderFrame()
            Return Join(bottom, N(box.ScrollOffset.Y), ErrorOf(Sub() box.JumpTo(y:=-5)))
        End Function),
        ("scroll-into-view", Function()
            Dim outer, inner, target As New ElementHandle()
            Dim host = Show(Function() New Container(
                New Container With {.Height = 300, .FlexShrink = 0},
                New Container(New Container With {.Height = 200, .FlexShrink = 0}, New Container With {.Handle = target, .Height = 20, .FlexShrink = 0}) With {.Handle = inner, .Height = 100, .FlexShrink = 0, .OverflowY = Overflow.Scroll}) With {
                    .Handle = outer, .Height = 100, .Width = 100, .OverflowY = Overflow.Scroll})
            target.ScrollIntoView()
            Frames(host, 120)
            Return Join(N(inner.ScrollOffset.Y), N(outer.ScrollOffset.Y), target.BorderBox.Y >= 0 AndAlso target.BorderBox.Bottom <= 100)
        End Function),
        ("scroll-with-the-wheel", Function()
            Dim box = New ElementHandle()
            Dim host = ShowScroller(box)
            Wheel(host, 50, 50, 0, -1)
            Dim one = box.ScrollOffset.Y
            Wheel(host, 50, 50, 0, 1)
            Return Join(one > 0, N(box.ScrollOffset.Y))
        End Function),
        ("scroll-inside-a-scroll", Function()
            Dim outer, inner, box As New ElementHandle()
            Dim host = Show(Function() New Container(
                New Container(New Container With {.Handle = box, .Width = 400, .Height = 50, .FlexShrink = 0, .BackgroundColor = Color.Black}) With {.Handle = inner, .Width = 100, .Height = 50, .FlexShrink = 0, .OverflowX = Overflow.Scroll, .Margin = New Edges(150, 0, 0, 0)},
                New Container With {.Height = 300, .FlexShrink = 0}) With {.Handle = outer, .Width = 100, .Height = 100, .OverflowY = Overflow.Scroll, .BackgroundColor = Color.White})
            outer.JumpTo(y:=100)
            host.RenderFrame()
            Return Join(Pixel(host.Capture(), 50, 70), N(inner.ScrollRange.X), N(inner.ScrollRange.Y))
        End Function),
        ("scrollbar-takes-space", Function()
            Dim rowWidth = Function(bar As Scrollbar)
                Dim row = New ElementHandle()
                Show(Function() New Container(New Container With {.Handle = row, .Height = 500, .FlexShrink = 0}) With {.Width = 100, .Height = 100, .OverflowY = Overflow.Scroll, .Scrollbar = bar})
                Return N(row.BorderBox.Width)
            End Function
            Return Join(rowWidth(Scrollbar.Default), rowWidth(Scrollbar.Hidden), rowWidth(New Scrollbar With {.ReserveSpace = True, .Thickness = 20}))
        End Function),
        ("scrollbar-is-visible", Function()
            Dim make = Function(visibility As ScrollbarVisibility) New Container(New Container With {.Height = 500, .FlexShrink = 0}) With {
                .Width = 100, .Height = 100, .OverflowY = Overflow.Scroll,
                .Scrollbar = New Scrollbar With {.Visibility = visibility, .Thickness = 20, .Inset = 0, .ThumbColor = Color.Rgb(255, 0, 0), .TrackColor = Color.Rgb(0, 0, 255)}}
            Return Join(Colors(Function() make(ScrollbarVisibility.Always), 90, 10, 90, 90), Colors(Function() make(ScrollbarVisibility.Hidden), 90, 10))
        End Function),
        ("scrollbar-drag", Function()
            Dim box = New ElementHandle()
            Dim host = ShowScroller(box,
                Sub(scroller)
                    scroller.OverflowX = Overflow.Hidden
                    scroller.Scrollbar = New Scrollbar With {.Visibility = ScrollbarVisibility.Always, .Thickness = 20, .Inset = 0}
                End Sub)
            Move(host, 90, 5)
            Down(host, 90, 5)
            Move(host, 90, 50)
            Move(host, 90, 200)
            Dim atEnd = box.IsAtEndY
            Up(host, 90, 200)
            Return Join(atEnd, N(box.ScrollOffset.Y))
        End Function),
        ("menu-places", Function() String.Join(" ", {
            PortalPlacement.Bottom, PortalPlacement.BottomStart, PortalPlacement.BottomEnd, PortalPlacement.Top, PortalPlacement.TopStart, PortalPlacement.TopEnd,
            PortalPlacement.Left, PortalPlacement.LeftStart, PortalPlacement.LeftEnd, PortalPlacement.Right, PortalPlacement.RightStart, PortalPlacement.RightEnd
        }.Select(Function(place) MenuBox(place)))),
        ("menu-flips-and-stays-inside", Function() Join(MenuBox(PortalPlacement.BottomStart, top:=270), MenuBox(PortalPlacement.TopStart, top:=10), MenuBox(PortalPlacement.BottomStart, left:=380), MenuBox(PortalPlacement.RightStart, left:=330))),
        ("menu-limits", Function() Join(MenuBox(PortalPlacement.BottomStart, Sub(popup) popup.AnchorRect = New ElementRect(10, 5, 5, 5)), MenuBox(PortalPlacement.BottomStart, Sub(popup) popup.CollisionBounds = New ElementRect(0, 0, 150, 200)))),
        ("menu-without-an-anchor", Function()
            Dim free, lost As New ElementHandle()
            Show(Function() New Container(New Portal(New Container With {.Width = 10, .Height = 10}) With {.Handle = free}, New Portal(New Container With {.Width = 10, .Height = 10}) With {.Handle = lost, .Anchor = New ElementHandle()}) With {
                .Padding = 30, .Overflow = Overflow.Hidden, .Width = 50, .Height = 50})
            Return Join($"{N(free.BorderBox.X)},{N(free.BorderBox.Y)}", lost.IsMounted)
        End Function),
        ("menu-above-the-page", Function() Colors(Function() New Container(
            New Portal(New Container With {.Width = 50, .Height = 50, .BackgroundColor = Color.Rgb(255, 0, 0)}) With {.ZIndex = 2}, New Portal(New Container With {.Width = 50, .Height = 80, .BackgroundColor = Color.Rgb(0, 255, 0)}) With {.ZIndex = 1},
            New Container With {.Width = 50, .Height = 100, .BackgroundColor = Color.Rgb(0, 0, 255)}), 25, 25, 25, 70, 25, 90)),
        ("menu-dismiss", Function()
            Dim log = ""
            Dim open = New State(Of Boolean)(True)
            Dim dismiss = Sub(reason As PopupDismissReason)
                log &= $"{reason} "
                open.Value = False
            End Sub
            Dim host = Show(Function() New Container(New Button(Sub() log &= "button ") With {.Width = 400, .Height = 300},
                If(open.Value, New Portal(New Container With {.Width = 50, .Height = 50}) With {.OnDismiss = dismiss, .Position = PositionType.Absolute, .Left = 0, .Top = 0}, CType(New Container(), Blob))))
            Click(host, 25, 25)
            log &= "| "
            Click(host, 200, 200)
            open.Value = True
            host.RenderFrame()
            Press(host, Key.Escape)
            Return log.TrimEnd()
        End Function),
        ("menu-scrim", Function()
            Dim host = Show(Function() New Container(New Portal(New Container With {.Width = 50, .Height = 50}) With {.Scrim = Color.Rgba(0, 0, 0, 128), .Position = PositionType.Absolute, .Left = 100, .Top = 100}) With {
                .Width = 400, .Height = 300, .BackgroundColor = Color.White})
            Dim gray = Pixel(host.Capture(), 5, 5)
            Return If(gray <> "ffffff" AndAlso gray <> "000000", "dark", gray)
        End Function),
        ("menu-hides-with-its-anchor", Function()
            Dim box, button, menu As New ElementHandle()
            Dim host = Show(Function() New Container(
                New Container(New Container With {.Handle = button, .Height = 20, .FlexShrink = 0}, New Container With {.Height = 500, .FlexShrink = 0}) With {.Handle = box, .Width = 100, .Height = 100, .OverflowY = Overflow.Scroll},
                New Portal(New Container With {.Width = 80, .Height = 40, .BackgroundColor = Color.Rgb(255, 0, 0)}) With {.Handle = menu, .Anchor = button, .HideWhenAnchorClipped = True}) With {.Width = 400, .Height = 300, .BackgroundColor = Color.White})
            Dim before = Pixel(host.Capture(), 10, 40)
            box.JumpTo(y:=100)
            host.RenderFrame()
            host.RenderFrame()
            Return Join(before, Pixel(host.Capture(), 10, 40), Pixel(host.Capture(), 10, 10), menu.IsMounted)
        End Function),
        ("handle-without-an-element", Function()
            Dim handle = New ElementHandle()
            Return Join(handle.IsMounted, handle.Activate(), handle.ScrollTo(y:=5), handle.ScrollIntoView(), handle.CancelGestures(), handle.IsFocused, Box(handle))
        End Function),
        ("handle-focus-before-the-mount", Function()
            Dim handle = New ElementHandle()
            Dim stored = handle.Focus()
            Show(Function() New Row(New Button(), New Button With {.Handle = handle})).RenderFrame()
            Return Join(stored, handle.IsFocused)
        End Function),
        ("handle-on-two-elements", Function()
            Dim handle = New ElementHandle()
            Return ErrorOf(Sub() Show(Function() New Row(New Container With {.Handle = handle}, New Container With {.Handle = handle})))
        End Function),
        ("handle-changes", Function()
            Dim handle = New ElementHandle()
            Dim width = New State(Of Integer)(50)
            Dim log = New List(Of String)
            AddHandler handle.MetricsChanged, Sub(metrics) log.Add($"{metrics.IsMounted}:{N(metrics.BorderBox.Width)}")
            Dim host = Show(Function() If(width.Value = 0, New Text("a"), CType(New Container With {.Handle = handle, .Width = width.Value, .Height = 5}, Blob)))
            host.RenderFrame()
            width.Value = 70
            Frames(host, 2)
            Frames(host, 2)
            width.Value = 0
            Frames(host, 2)
            Return String.Join(" ", log)
        End Function),
        ("picture-size", Function()
            Dim a, b, c As New ElementHandle()
            Dim picture = Fill(Color.White, 40, 20)
            Return Boxes(Function() New Column(New Image(picture) With {.Handle = a}, New Image(picture) With {.Handle = b, .Width = 100}, New Image(picture) With {.Handle = c, .PixelsPerUnit = 2}) With {.AlignItems = AlignItems.Start}, a, b, c)
        End Function),
        ("picture-fit", Function() String.Join(" | ", {ContentFit.Fill, ContentFit.Contain, ContentFit.Cover, ContentFit.None}.Select(
            Function(fit) Colors(Function() New Image(Fill(Color.Rgb(255, 0, 0), 40, 20), fit) With {.Width = 100, .Height = 100}, 50, 50, 50, 5, 5, 50, 5, 5)))),
        ("picture-while-loading", Function()
            Dim gate = New TaskCompletionSource(Of ImageSource)
            Dim source = ImageSource.FromAsync(Function(cancel) gate.Task)
            Dim host = Show(Function() New Image(source) With {.Width = 50, .Height = 50, .Placeholder = New Text("loading"), .Fallback = New Text("failed")})
            host.RenderFrame()
            Dim loading = Shown(host)
            gate.SetResult(Fill(Color.Rgb(255, 0, 0)))
            Wait(host, Function() host.Find(AccessibilityRole.Text) Is Nothing)
            Return Join(loading, Shown(host), Pixel(host.Capture(), 25, 25))
        End Function),
        ("picture-that-fails", Function()
            Dim errors = 0
            Dim source = ImageSource.FromAsync(Function(cancel) Task.FromException(Of ImageSource)(New IOException("gone")))
            Dim host = Show(Function() New Image(source) With {.Width = 50, .Height = 50, .Fallback = New Text("failed"), .OnLoadFailed = Sub(problem) errors += 1})
            Wait(host, Function() errors > 0 AndAlso host.Find(AccessibilityRole.Text) IsNot Nothing)
            Return Join(Shown(host), errors)
        End Function),
        ("picture-reads-and-writes", Function()
            Dim picture = Fill(Color.Rgba(200, 100, 50, 255), 8, 4)
            Dim copy = ImageSource.FromBytes(picture.EncodePng())
            Dim pixels(8 * 4 * 4 - 1) As Byte
            copy.CopyPixels(pixels)
            Dim crop = copy.Crop(1, 1, 3, 2)
            Dim small = copy.Resize(4, 2)
            Return Join(copy.Width, copy.Height, pixels(0), pixels(1), pixels(2), pixels(3), crop.Width, crop.Height, small.Width, small.Height, ErrorOf(Sub() copy.Crop(5, 0, 5, 1)))
        End Function),
        ("picture-from-bad-bytes", Function() Join(ImageSource.TryDecode(New Byte() {1, 2, 3}) Is Nothing, ErrorOf(Sub() ImageSource.FromBytes(New Byte() {1, 2, 3})) <> "None", ErrorOf(Function() New ImageSource(2, 2, New Byte() {0, 0, 0})))),
        ("picture-limits", Function() ErrorOf(Sub() ImageSource.FromBytes(Fill(Color.White, 64, 64).EncodePng(), New ImageDecodeOptions With {.MaxPixelsPerSide = 32}))),
        ("picture-thumbnail", Function()
            Dim small = ImageSource.FromBytes(Fill(Color.White, 64, 32).EncodePng(), ImageDecodeOptions.Thumbnail(16, 16))
            Return Join(small.Width, small.Height)
        End Function),
        ("picture-dispose", Function()
            Dim picture = Fill(Color.White)
            picture.Dispose()
            picture.Dispose()
            Return Join(picture.IsDisposed, ErrorOf(Sub() picture.EncodePng()))
        End Function),
        ("picture-that-changes", Function()
            Dim source = New DynamicImageSource()
            Dim host = Show(Function() New Image(source) With {.Width = 50, .Height = 50})
            Dim empty = source.HasImage
            source.Publish(1, 1, New Byte() {255, 0, 0, 255})
            host.RenderFrame()
            Dim red = Pixel(host.Capture(), 25, 25)
            source.Publish(1, 1, New Byte() {0, 255, 0, 255})
            host.RenderFrame()
            Dim green = Pixel(host.Capture(), 25, 25)
            source.Clear()
            Return Join(empty, red, green, source.HasImage)
        End Function),
        ("picture-as-a-background", Function() Colors(Function() New Container With {.Width = 50, .Height = 50, .BackgroundColor = Color.Rgb(0, 0, 255), .BackgroundImageSource = Fill(Color.Rgb(255, 0, 0), 40, 20), .BackgroundImageFit = ContentFit.Contain}, 25, 25, 25, 2)),
        ("svg-size-and-colors", Function()
            Dim drawing = <svg viewBox="0 0 40 20"><rect width="20" height="20" fill="#ff0000"/><circle cx="30" cy="10" r="9" fill="currentColor"/></svg>
            Dim source = SvgSource.Parse(drawing.ToString())
            Dim place = New ElementHandle()
            Dim picture = Colors(Function() New Container(New Svg(source) With {.Handle = place, .Width = 80, .Color = Color.Rgb(0, 255, 0)}) With {.AlignItems = AlignItems.Start}, 10, 10, 60, 20, 41, 1)
            Return Join(N(source.ViewBoxWidth), N(source.ViewBoxHeight), Box(place), picture)
        End Function),
        ("svg-transform-of-the-root", Function()
            Dim drawing = <svg viewBox="0 0 100 100" transform="translate(30 0)"><rect x="10" y="10" width="20" height="20" fill="black"/></svg>
            Return Colors(Function() New Svg(SvgSource.Parse(drawing.ToString())) With {.Width = 100, .Height = 100}, 20, 20, 50, 20)
        End Function),
        ("svg-bad-text", Function() Join(ErrorOf(Sub() SvgSource.Parse("<svg")), ErrorOf(Sub() SvgSource.Parse("")))),
        ("text-spans-and-content", Function()
            Dim words = New Text(New TextSpan("a", New Style With {.FontWeight = 700}), "b")
            Dim before = Join(words.Content, words.StyleRanges.Count)
            words.Content = "new"
            Return Join(before, words.Content, words.StyleRanges.Count)
        End Function),
        ("disabled-reaches-the-children", Function()
            Dim clicks = 0
            Dim host = Show(Function() New Container(New Button(Sub() clicks += 1) With {.Width = 50, .Height = 50}) With {.Disabled = True})
            Click(host, 20, 20)
            Return Join(clicks, host.Find(AccessibilityRole.Button).Disabled)
        End Function),
        ("hidden-elements-take-no-input", Function()
            Dim clicks = 0
            Dim host = Show(Function() New Button(Sub() clicks += 1) With {.Width = 50, .Height = 50, .Visibility = Visibility.Hidden})
            Click(host, 20, 20)
            Return Join(clicks, host.Find(AccessibilityRole.Button) Is Nothing)
        End Function),
        ("button-without-a-handler", Function()
            Dim host = Show(Function() New Button(New Text("a")))
            host.Click(AccessibilityRole.Button)
            Return host.Find(AccessibilityRole.Button).Name
        End Function),
        ("deep-tree", Function()
            Dim place = New ElementHandle()
            Return Boxes(
                Function()
                    Dim inner = New Container With {.Handle = place, .Width = 5, .Height = 5}
                    For i = 1 To 50
                        inner = New Container(inner)
                    Next
                    Return inner
                End Function, place)
        End Function)
    }
End Module

' A list source with one row per 50 units.
NotInheritable Class Ladder
    Implements VirtualSource

    Public Shared Last As VirtualOutput
    Private ReadOnly log As List(Of String)

    Sub New(log As List(Of String))
        Me.log = log
    End Sub

    Public Function State(current As VirtualState) As VirtualState Implements VirtualSource.State
        Return If(current, New Rows(log))
    End Function

    Private NotInheritable Class Rows
        Inherits VirtualState

        Private ReadOnly log As List(Of String)

        Sub New(log As List(Of String))
            Me.log = log
        End Sub

        Public Overrides Function NeedsRealize(viewport As VirtualViewport) As Boolean
            Return Last Is Nothing OrElse log.Count = 0
        End Function

        Public Overrides Sub Realize(viewport As VirtualViewport, output As VirtualOutput)
            Last = output
            output.ContentSize = New LayoutSize(100, 500)
            output.ItemCount = 10
            output.Add(New VirtualItem("row", 3, 0, 150, New Text("row"), 100, 50))
        End Sub

        Public Overrides Sub Commit()
            log.Add("commit")
        End Sub

        Public Overrides Sub Cancel()
            log.Add("cancel")
        End Sub

        Public Overrides Function OffsetOf(viewport As VirtualViewport, key As String) As Point?
            Return Nothing
        End Function

        Public Overrides Function BoundsOf(viewport As VirtualViewport, key As String) As ElementRect?
            Return Nothing
        End Function

        Public Overrides Sub Dispose()
            log.Add("dispose")
        End Sub
    End Class
End Class

Module Layouts
    Private Function Block(handle As ElementHandle, width As Double, height As Double) As Container
        Return New Container With {.Handle = handle, .Width = width, .Height = height, .FlexShrink = 0}
    End Function

    ' Three boxes of 20, 30 and 40 units in a row of 200 units.
    Private Function InRow(change As Action(Of Row)) As String
        Dim places = MakeHandles(3)
        Return Boxes(
            Function()
                Dim line = New Row(Block(places(0), 20, 10), Block(places(1), 30, 20), Block(places(2), 40, 30)) With {.Width = 200, .Height = 60}
                change(line)
                Return line
            End Function, places)
    End Function

    ' The size of a box with a width that is not in layout units, in a parent of 200 units.
    Private Function WidthOf(width As Length) As String
        Dim place = New ElementHandle()
        Show(Function() New Container(New Container With {.Width = 200, .FontSize = 20, .Children = {
            New Container(New Container With {.Width = 50, .Height = 10}, New Container With {.Width = 30, .Height = 10}) With {
                .Handle = place, .Width = width, .FlexDirection = FlexDirection.Row, .FlexWrap = FlexWrap.Wrap, .AlignSelf = AlignSelf.Start}}}))
        Return N(place.BorderBox.Width)
    End Function

    Private Function Laid(layout As LayoutAlgorithm, count As Integer, Optional place As Func(Of Blob, Integer, Blob) = Nothing, Optional sized As Boolean = False) As String
        Dim places = MakeHandles(count)
        Dim make = Function(handle As ElementHandle, i As Integer) As Blob
            Dim child = If(sized, New Container With {.Handle = handle, .MinWidth = 10, .MinHeight = 10}, Block(handle, 20, 10))
            Return If(place Is Nothing, child, place(child, i))
        End Function
        Return Boxes(Function() New Container(places.Select(make).ToArray()) With {.Width = 200, .Height = 100, .Layout = layout}, places)
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("row-and-column", Function()
            Dim places = MakeHandles(4)
            Return Boxes(Function() New Column(New Row(Block(places(0), 20, 10), Block(places(1), 20, 10)), Block(places(2), 20, 10), Block(places(3), 20, 10)), places)
        End Function),
        ("container-is-a-column", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Container(Block(places(0), 20, 10), Block(places(1), 20, 10)), places)
        End Function),
        ("justify-start", Function() InRow(Sub(line) line.JustifyContent = JustifyContent.Start)),
        ("justify-center", Function() InRow(Sub(line) line.JustifyContent = JustifyContent.Center)),
        ("justify-end", Function() InRow(Sub(line) line.JustifyContent = JustifyContent.End)),
        ("justify-between", Function() InRow(Sub(line) line.JustifyContent = JustifyContent.SpaceBetween)),
        ("justify-around", Function() InRow(Sub(line) line.JustifyContent = JustifyContent.SpaceAround)),
        ("justify-evenly", Function() InRow(Sub(line) line.JustifyContent = JustifyContent.SpaceEvenly)),
        ("align-start", Function() InRow(Sub(line) line.AlignItems = AlignItems.Start)),
        ("align-center", Function() InRow(Sub(line) line.AlignItems = AlignItems.Center)),
        ("align-end", Function() InRow(Sub(line) line.AlignItems = AlignItems.End)),
        ("align-stretch", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Row(New Container With {.Handle = place, .Width = 10}) With {.Height = 50}, place)
        End Function),
        ("align-self", Function()
            Dim places = MakeHandles(4)
            Return Boxes(Function() New Row(
                New Container With {.Handle = places(0), .Width = 10, .Height = 10, .AlignSelf = AlignSelf.Start}, New Container With {.Handle = places(1), .Width = 10, .Height = 10, .AlignSelf = AlignSelf.Center},
                New Container With {.Handle = places(2), .Width = 10, .Height = 10, .AlignSelf = AlignSelf.End}, New Container With {.Handle = places(3), .Width = 10, .AlignSelf = AlignSelf.Stretch}) With {.Height = 50, .AlignItems = AlignItems.End}, places)
        End Function),
        ("align-baseline", Function()
            Dim places = MakeHandles(2)
            Show(Function() New Row(New Text("a") With {.Handle = places(0), .FontFamily = "Test", .FontSize = 10}, New Text("a") With {.Handle = places(1), .FontFamily = "Test", .FontSize = 40}) With {.AlignItems = AlignItems.Baseline})
            Return Join(places(0).BorderBox.Y > 5, N(places(1).BorderBox.Y))
        End Function),
        ("grow", Function()
            Dim places = MakeHandles(3)
            Return Boxes(Function() New Row(New Container With {.Handle = places(0), .FlexGrow = 1}, New Container With {.Handle = places(1), .FlexGrow = 3}, New Container With {.Handle = places(2), .Width = 40}) With {.Width = 200, .Height = 10}, places)
        End Function),
        ("shrink", Function()
            Dim places = MakeHandles(3)
            Return Boxes(Function() New Row(New Container With {.Handle = places(0), .Width = 200}, New Container With {.Handle = places(1), .Width = 200, .FlexShrink = 3}, New Container With {.Handle = places(2), .Width = 50, .FlexShrink = 0}) With {.Width = 250, .Height = 10}, places)
        End Function),
        ("basis", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Row(New Container With {.Handle = places(0), .FlexBasis = 50, .Width = 10}, New Container With {.Handle = places(1), .FlexBasis = Length.Percent(25)}) With {.Width = 200, .Height = 10}, places)
        End Function),
        ("flex", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Row(New Container With {.Handle = places(0), .Flex = 1, .Width = 100}, New Container With {.Handle = places(1), .Flex = 2}) With {.Width = 300, .Height = 10}, places)
        End Function),
        ("limits-while-flexing", Function()
            Dim places = MakeHandles(3)
            Return Boxes(Function() New Row(New Container With {.Handle = places(0), .Flex = 1, .MaxWidth = 30}, New Container With {.Handle = places(1), .Flex = 1, .MinWidth = 150}, New Container With {.Handle = places(2), .Flex = 1}) With {.Width = 300, .Height = 10}, places)
        End Function),
        ("content-does-not-shrink", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Row(New Container(New Container With {.Width = 80, .FlexShrink = 0}) With {.Handle = place, .Flex = 1}) With {.Width = 50, .Height = 10}, place)
        End Function),
        ("wrap", Function()
            Dim places = MakeHandles(3)
            Return Boxes(Function() New Row(places.Select(Of Blob)(Function(place) Block(place, 80, 10)).ToArray()) With {.Width = 200, .FlexWrap = FlexWrap.Wrap, .RowGap = 5, .ColumnGap = 10}, places)
        End Function),
        ("wrap-reverse", Function()
            Dim places = MakeHandles(3)
            Return Boxes(Function() New Row(places.Select(Of Blob)(Function(place) Block(place, 80, 10)).ToArray()) With {.Width = 200, .Height = 20, .FlexWrap = FlexWrap.WrapReverse}, places)
        End Function),
        ("align-the-lines", Function() String.Join(" ", {AlignContent.Start, AlignContent.Center, AlignContent.End, AlignContent.SpaceBetween, AlignContent.SpaceAround, AlignContent.Stretch}.Select(
            Function(align)
                Dim places = MakeHandles(2)
                Show(Function() New Row(places.Select(Of Blob)(Function(place) Block(place, 80, 10)).ToArray()) With {.Width = 100, .Height = 100, .FlexWrap = FlexWrap.Wrap, .AlignContent = align})
                Return $"{N(places(0).BorderBox.Y)},{N(places(1).BorderBox.Y)}"
            End Function))),
        ("reverse-directions", Function()
            Dim places = MakeHandles(4)
            Return Boxes(Function() New Column(
                New Container(Block(places(0), 20, 10), Block(places(1), 30, 10)) With {.FlexDirection = FlexDirection.RowReverse, .Width = 100, .Height = 10},
                New Container(Block(places(2), 20, 10), Block(places(3), 30, 10)) With {.FlexDirection = FlexDirection.ColumnReverse, .Width = 100, .Height = 50}), places)
        End Function),
        ("gap-before-row-and-column-gap", Function() InRow(
            Sub(line)
                line.Gap = 5
                line.ColumnGap = 9
                line.AlignItems = AlignItems.Start
            End Sub)),
        ("gap-in-percent", Function() InRow(
            Sub(line)
                line.Gap = Length.Percent(10)
                line.AlignItems = AlignItems.Start
            End Sub)),
        ("right-to-left", Function() InRow(
            Sub(line)
                line.Direction = Direction.RightToLeft
                line.AlignItems = AlignItems.Start
            End Sub)),
        ("start-and-end-spacing", Function()
            Dim places = MakeHandles(2)
            Dim make = Function(place As ElementHandle, direction As Direction) New Container(New Container With {.Handle = place, .Height = 10, .MarginStart = 5, .MarginEnd = 7}) With {.Width = 100, .PaddingStart = 10, .PaddingEnd = 20, .Direction = direction}
            Return Boxes(Function() New Column(make(places(0), Direction.LeftToRight), make(places(1), Direction.RightToLeft)), places)
        End Function),
        ("padding-border-and-content", Function()
            Dim place = New ElementHandle()
            Show(Function() New Container With {.Handle = place, .Width = 100, .Height = 50, .Padding = New Edges(1, 2, 3, 4), .BorderWidth = New Edges(5, 6, 7, 8), .AlignSelf = AlignSelf.Start})
            Dim content = place.ContentBox
            Return Join(Box(place), $"{N(content.X)},{N(content.Y)},{N(content.Width)},{N(content.Height)}")
        End Function),
        ("margin", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Container(New Container With {.Handle = place, .Margin = New Edges(1, 2, 3, 4), .Height = 10}, New Container With {.Height = 1}) With {.Width = 100}, place)
        End Function),
        ("negative-margin", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Column(New Container With {.Handle = places(0), .Height = 20}, New Container With {.Handle = places(1), .Height = 20, .Margin = New Edges(-5, 0, 0, -3)}) With {.Width = 100}, places)
        End Function),
        ("percent-of-the-parent", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Container(New Container With {.Handle = place, .Width = Length.Percent(50), .Height = Length.Percent(25), .Padding = Length.Percent(10)}) With {.Width = 200, .Height = 100}, place)
        End Function),
        ("percent-of-an-open-parent", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Container(New Container(New Container With {.Handle = place, .Height = Length.Percent(50), .MinHeight = 7}) With {.FlexShrink = 0}) With {.Width = 100, .Height = 80}, place)
        End Function),
        ("units-of-the-window", Function() Join(WidthOf(Length.Vw(10)), WidthOf(Length.Vh(10)), WidthOf(Length.Vmin(10)), WidthOf(Length.Vmax(10)))),
        ("units-of-the-font", Function() Join(WidthOf(Length.Em(2)), WidthOf(Length.[Rem](2)))),
        ("widths-from-the-content", Function() Join(WidthOf(Length.MinContent), WidthOf(Length.MaxContent), WidthOf(Length.FitContent(60)), WidthOf(Length.FitContent(500)), WidthOf(Length.Auto))),
        ("least-beats-most", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Container With {.Handle = place, .Width = 50, .MinWidth = 80, .MaxWidth = 60, .Height = 100, .MaxHeight = 40, .AlignSelf = AlignSelf.Start}, place)
        End Function),
        ("ratio", Function()
            Dim places = MakeHandles(3)
            Return Boxes(Function() New Column(New Container With {.Handle = places(0), .Width = 100, .AspectRatio = 2}, New Container With {.Handle = places(1), .Height = 30, .AspectRatio = 2}, New Container With {.Handle = places(2), .Width = 100, .AspectRatio = 2, .MaxHeight = 20}) With {.AlignItems = AlignItems.Start}, places)
        End Function),
        ("absolute-edges", Function()
            Dim places = MakeHandles(4)
            Return Boxes(Function() New Container(
                New Container With {.Handle = places(0), .Position = PositionType.Absolute, .Left = 10, .Top = 5, .Width = 20, .Height = 10},
                New Container With {.Handle = places(1), .Position = PositionType.Absolute, .Right = 10, .Bottom = 5, .Width = 20, .Height = 10},
                New Container With {.Handle = places(2), .Position = PositionType.Absolute, .Inset = 8},
                New Container With {.Handle = places(3), .Position = PositionType.Absolute, .Inset = Length.Percent(10), .Right = 0}) With {.Width = 200, .Height = 100, .Padding = 3}, places)
        End Function),
        ("absolute-without-edges", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Container(New Container With {.Height = 10}, New Container With {.Handle = place, .Position = PositionType.Absolute, .Width = 5, .Height = 5}) With {.Width = 50, .Height = 50, .Padding = 3, .JustifyContent = JustifyContent.Center}, place)
        End Function),
        ("absolute-skips-static-parents", Function()
            Dim places = MakeHandles(2)
            Dim make = Function(place As ElementHandle, position As PositionType) New Container(
                New Container(New Container With {.Handle = place, .Position = PositionType.Absolute, .Left = 0, .Top = 0, .Width = 5, .Height = 5}) With {.Width = 50, .Height = 20, .Margin = 10, .Position = position}) With {.Position = PositionType.Relative, .Height = 40}
            Return Boxes(Function() New Column(make(places(0), PositionType.Relative), make(places(1), PositionType.Static)), places)
        End Function),
        ("relative-offset", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Column(New Container With {.Handle = places(0), .Position = PositionType.Relative, .Left = 5, .Top = 6, .Width = 10, .Height = 10}, Block(places(1), 10, 10)), places)
        End Function),
        ("display-none", Function()
            Dim places = MakeHandles(3)
            Show(Function() New Row(Block(places(0), 10, 10), New Container With {.Handle = places(1), .Width = 10, .Height = 10, .Display = Display.None}, Block(places(2), 10, 10)) With {.Gap = 5})
            Return Join(Box(places(2)), places(1).IsMounted, Box(places(1)))
        End Function),
        ("visibility-hidden", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Row(New Container With {.Handle = places(0), .Width = 10, .Height = 10, .Visibility = Visibility.Hidden}, Block(places(1), 10, 10)), places)
        End Function),
        ("transform-keeps-the-layout", Function()
            Dim places = MakeHandles(2)
            Show(Function() New Column(New Container With {.Handle = places(0), .Width = 20, .Height = 20, .Transform = New Transform(Length.Percent(50), 5, 0, 2)}, Block(places(1), 10, 10)) With {.AlignItems = AlignItems.Start})
            Dim raw = places(0).RawBorderBox
            Return Join(Box(places(0)), $"{N(raw.X)},{N(raw.Y)},{N(raw.Width)},{N(raw.Height)}", Box(places(1)))
        End Function),
        ("size-changes-with-the-window", Function()
            Dim place = New ElementHandle()
            Dim host = Show(Function() New Container With {.Handle = place, .Flex = 1})
            Dim before = Box(place)
            host.Resize(200, 100, 200, 100)
            host.RenderFrame()
            Return Join(before, Box(place))
        End Function),
        ("scale-of-the-window", Function()
            Dim place = New ElementHandle()
            Dim host = Show(New Page(Function() New Container With {.Handle = place, .Width = Length.Percent(50), .Height = 10.3}), 200, 100, 2)
            Dim picture = host.Capture()
            Dim before = Box(place)
            host.Window.UiScale = 2
            host.RenderFrame()
            Return Join(before, picture.Width, picture.Height, Box(place))
        End Function),
        ("grid-fixed-and-shared", Function() Laid(New Grid(GridTrack.Fixed(50), GridTrack.Fr(), GridTrack.Fr(2)), 4, sized:=True)),
        ("grid-content-tracks", Function() Laid(New Grid(GridTrack.Auto(), GridTrack.MinContent(), GridTrack.MaxContent(30), GridTrack.Fr()), 4, sized:=True)),
        ("grid-rows-and-gap", Function()
            Dim places = MakeHandles(4)
            Return Boxes(Function() New Container(places.Select(Of Blob)(Function(place) New Container With {.Handle = place}).ToArray()) With {
                .Width = 210, .Height = 100, .ColumnGap = 10, .RowGap = 4, .Layout = New Grid({GridTrack.Fr(), GridTrack.Fr()}, {GridTrack.Fixed(20), GridTrack.Fr()})}, places)
        End Function),
        ("grid-places", Function() Laid(New Grid(GridTrack.Repeat(3, GridTrack.Fixed(30))) With {.AutoRows = GridTrack.Fixed(20)}, 4,
            Function(child, i)
                Select Case i
                    Case 0 : Return Grid.Place(child, column:=2, row:=1)
                    Case 1 : Return Grid.Span(child, columns:=2)
                    Case 2 : Return Grid.Span(child, rows:=2)
                    Case Else : Return child
                End Select
            End Function, sized:=True)),
        ("grid-aligns", Function() Laid(New Grid(GridTrack.Fixed(60)) With {.AutoRows = GridTrack.Fixed(30), .HorizontalAlign = LayoutAlign.Center, .VerticalAlign = LayoutAlign.End}, 2, Function(child, i) If(i = 0, child, Grid.Align(child, LayoutAlign.End, LayoutAlign.Start)))),
        ("grid-by-columns", Function() Laid(New Grid With {.Rows = {GridTrack.Fixed(20), GridTrack.Fixed(20)}, .AutoColumns = GridTrack.Fixed(30), .Flow = GridFlow.Column}, 3, sized:=True)),
        ("grid-dense", Function()
            Dim place = Function(child As Blob, i As Integer) If(i = 1, Grid.Span(child, columns:=2), child)
            Dim make = Function(dense As Boolean) New Grid(GridTrack.Repeat(2, GridTrack.Fixed(20))) With {.AutoRows = GridTrack.Fixed(10), .Dense = dense}
            Return Join(Laid(make(False), 3, place, sized:=True), "|", Laid(make(True), 3, place, sized:=True))
        End Function),
        ("grid-as-many-as-fit", Function() Join(Laid(Grid.AutoFill(60), 2, sized:=True), "|", Laid(Grid.AutoFit(60), 2, sized:=True))),
        ("grid-hidden-child", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Container(New Container With {.Display = Display.None}, New Container With {.Handle = places(0), .Height = 5}, New Container With {.Handle = places(1), .Height = 5}) With {.Width = 100, .Layout = New Grid(GridTrack.Fr(), GridTrack.Fr())}, places)
        End Function),
        ("grid-right-to-left", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Container(places.Select(Of Blob)(Function(place) New Container With {.Handle = place, .Height = 5}).ToArray()) With {
                .Width = 100, .Direction = Direction.RightToLeft, .Layout = New Grid(GridTrack.Fixed(20), GridTrack.Fixed(30))}, places)
        End Function),
        ("dock-edges", Function() Laid(Dock.Default, 5,
            Function(child, i)
                Select Case i
                    Case 0 : Return Dock.Top(child)
                    Case 1 : Return Dock.Left(child)
                    Case 2 : Return Dock.Right(child)
                    Case 3 : Return Dock.Bottom(child)
                    Case Else : Return child
                End Select
            End Function, sized:=True)),
        ("dock-keeps-the-last-size", Function() Laid(New Dock(lastChildFill:=False), 2, Function(child, i) If(i = 0, Dock.Start(child), Dock.Place(child, DockEdge.End)), sized:=True)),
        ("dock-right-to-left", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Container(Dock.Start(New Container With {.Handle = places(0), .Width = 20}), Dock.Fill(New Container With {.Handle = places(1)})) With {.Width = 100, .Height = 10, .Direction = Direction.RightToLeft, .Layout = Dock.Default}, places)
        End Function),
        ("overlay-places", Function() Laid(Overlay.Center, 3,
            Function(child, i)
                Select Case i
                    Case 1 : Return Overlay.Place(child, LayoutAlign.End, LayoutAlign.Start)
                    Case 2 : Return Overlay.Place(child, LayoutAlign.Start)
                    Case Else : Return child
                End Select
            End Function)),
        ("overlay-size", Function()
            Dim places = MakeHandles(2)
            Show(Function() New Container(New Container(New Container With {.Handle = places(0), .Width = 50, .Height = 20}, Overlay.Place(New Container With {.Width = 200, .Height = 90}, ignoreSize:=True)) With {.Handle = places(1), .Layout = Overlay.Default, .AlignSelf = AlignSelf.Start}))
            Return Box(places(1))
        End Function),
        ("sized-gets-the-space", Function()
            Dim seen = ""
            Dim width = New State(Of Integer)(100)
            Dim build = Function(size As LayoutSize)
                seen &= $"{N(size.Width)}x{N(size.Height)} "
                Return New Container()
            End Function
            Dim host = Show(Function() New Container(New Sized(build) With {.Flex = 1}) With {.Width = width.Value, .Height = 50})
            width.Value = 80
            Frames(host, 2)
            Return seen.TrimEnd()
        End Function),
        ("sized-with-a-key", Function()
            Dim builds = 0
            Dim build = Function(wide As Integer)
                builds += 1
                Return New Text($"{wide}")
            End Function
            Dim host = Show(Function() New Sized(Function(size) If(size.Width < 90, 1, 0), build) With {.Flex = 1})
            host.Resize(95, 50, 95, 50)
            Frames(host, 2)
            Dim same = builds
            host.Resize(80, 50, 80, 50)
            Frames(host, 2)
            Return Join(same, builds, Shown(host))
        End Function),
        ("custom-layout", Function() Laid(New Stairs(), 3)),
        ("custom-layout-measures", Function()
            Dim place = New ElementHandle()
            Return Boxes(Function() New Container(New Container(New Container With {.Width = 20, .Height = 10}, New Container With {.Width = 20, .Height = 10}) With {.Handle = place, .Layout = New Stairs(), .AlignSelf = AlignSelf.Start, .Padding = 3}), place)
        End Function),
        ("custom-layout-values", Function()
            Dim places = MakeHandles(2)
            Return Boxes(Function() New Container(Stairs.Distance.Set(New Container With {.Handle = places(0), .Width = 5, .Height = 5}, 50), New Container With {.Handle = places(1), .Width = 5, .Height = 5}) With {.Layout = New Stairs(), .Width = 200, .Height = 100}, places)
        End Function),
        ("layout-key", Function()
            Dim key = New LayoutKey(Of Integer)(7)
            Dim child = New Container()
            Dim before = Join(key.Has(child), key.Get(child), key.Default)
            key.Set(child, 9)
            Return Join(before, key.Has(child), key.Get(child), key.Clear(child), key.Clear(child), key.Get(child))
        End Function),
        ("custom-layout-context", Function()
            Dim seen = ""
            Show(Function() New Container(New Container With {.Width = 30, .Height = 10, .Display = Display.None}, New Text("a") With {.FontFamily = "Test", .FontSize = 20}) With {
                .Width = 200, .Height = 100, .ColumnGap = 3, .RowGap = 4, .Direction = Direction.RightToLeft, .Layout = New Probe(Sub(text) seen = text)})
            Return seen
        End Function),
        ("custom-layout-error", Function()
            Dim page = New Page(Function() New Container With {.Width = 10, .Height = 10, .Layout = New Probe(Sub(text) Throw New FormatException("layout"))}) With {.OnFailed = Function(problem) New Text(problem.Message)}
            Dim host = Show(page)
            host.RenderFrame()
            Return Shown(host)
        End Function),
        ("z-order-in-the-picture", Function()
            Dim at = Function(color As Color, z As Integer?) New Container With {.Position = PositionType.Absolute, .Width = 50, .Height = 50, .BackgroundColor = color, .ZIndex = z}
            Dim red = Color.Rgb(255, 0, 0), blue = Color.Rgb(0, 0, 255)
            Return Join(Colors(Function() New Container(at(red, Nothing), at(blue, Nothing)), 5, 5), Colors(Function() New Container(at(red, 1), at(blue, Nothing)), 5, 5), Colors(Function() New Container(at(red, Nothing), at(blue, -1)), 5, 5))
        End Function),
        ("overflow-cuts", Function()
            Dim make = Function(overflow As Overflow) New Container(New Container With {.Width = 100, .Height = 100, .FlexShrink = 0, .BackgroundColor = Color.Black}) With {.Width = 50, .Height = 50, .Overflow = overflow}
            Return Join(Colors(Function() make(Overflow.Visible), 70, 20, 20, 20), Colors(Function() make(Overflow.Hidden), 70, 20, 20, 20), Colors(Function() make(Overflow.Scroll), 70, 20, 20, 20))
        End Function),
        ("fractions-meet", Function()
            Dim places = MakeHandles(3)
            Show(Function() New Row(places.Select(Of Blob)(Function(place) New Container With {.Handle = place, .Flex = 1}).ToArray()) With {.Width = 100, .Height = 10})
            Return Join(places(0).BorderBox.Right = places(1).BorderBox.X, places(1).BorderBox.Right = places(2).BorderBox.X, N(places(2).BorderBox.Right))
        End Function)
    }
End Module

' Puts each child below and right of the one before it.
NotInheritable Class Stairs
    Implements LayoutAlgorithm

    Public Shared ReadOnly Distance As New LayoutKey(Of Double)(10)

    Public Function Measure(context As LayoutContext, available As LayoutSize) As LayoutSize Implements LayoutAlgorithm.Measure
        Dim width, height As Double
        For i = 0 To context.ChildCount - 1
            Dim size = context.MeasureChild(i, available)
            width += size.Width
            height += size.Height
        Next
        Return New LayoutSize(width, height)
    End Function

    Public Sub Arrange(context As LayoutContext, finalSize As LayoutSize) Implements LayoutAlgorithm.Arrange
        Dim at = 0.0
        For i = 0 To context.ChildCount - 1
            Dim size = context.MeasureChild(i, finalSize)
            context.ArrangeChild(i, New ElementRect(at, at, size.Width, size.Height))
            at += context.GetChildTrait(i, Distance)
        Next
    End Sub
End Class

' Reports what a layout can read.
NotInheritable Class Probe
    Implements LayoutAlgorithm

    Private ReadOnly report As Action(Of String)

    Sub New(report As Action(Of String))
        Me.report = report
    End Sub

    Public Function Measure(context As LayoutContext, available As LayoutSize) As LayoutSize Implements LayoutAlgorithm.Measure
        Return available
    End Function

    Public Sub Arrange(context As LayoutContext, finalSize As LayoutSize) Implements LayoutAlgorithm.Arrange
        report(If(context.ChildCount = 0, "", Join(context.ChildCount, context.ChildDisplay(0), N(context.ColumnGap), N(context.RowGap), context.Direction, N(context.PixelDensity),
            N(context.ResolveLength(Length.Percent(10), LayoutAxis.Horizontal).Value), N(context.ResolveLength(Length.Percent(10), LayoutAxis.Vertical).Value), context.ResolveLength(Length.Auto, LayoutAxis.Vertical) Is Nothing,
            context.MeasureChildBaseline(1, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded) > 0, context.HasChildTrait(0, Stairs.Distance), context.Scratch(Of List(Of Integer))() Is context.Scratch(Of List(Of Integer))())))
        For i = 0 To context.ChildCount - 1
            context.ArrangeChild(i, Nothing)
        Next
    End Sub
End Class

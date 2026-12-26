Module Trees
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Blue As Color = Color.Rgb(0, 0, 255)

    ' Shows the rows of each step in one window and lists the place of every row.
    Private Function Steps(ParamArray names As String()) As String
        Dim current = 0
        Dim boxes = "abcdef".ToDictionary(Function(c) c, Function(c) New ElementHandle())
        Dim starts = New List(Of String)
        Dim page = New Page(Function() New Column(names(current).Select(Of Blob)(Function(c) Cell.Mount(Function() New Named(c, boxes(c), starts), $"{c}")).ToArray()))
        Dim host = Show(page)
        Dim log = ""
        For i = 0 To names.Length - 1
            If i > 0 Then
                current = i
                page.Redraw()
                host.RenderFrame()
            End If
            log &= String.Concat(boxes.Where(Function(b) b.Value.IsMounted).OrderBy(Function(b) b.Value.BorderBox.Y).Select(Function(b) b.Key)) & " "
        Next
        Return log & String.Concat(starts)
    End Function

    Private NotInheritable Class Named
        Inherits Cell

        Private ReadOnly name As Char
        Private ReadOnly box As ElementHandle
        Private ReadOnly starts As List(Of String)

        Sub New(name As Char, box As ElementHandle, starts As List(Of String))
            Me.name = name
            Me.box = box
            Me.starts = starts
        End Sub

        Protected Overrides Sub Mounted()
            starts.Add($"{name}")
        End Sub

        Protected Overrides Function Build() As Blob
            Return New Container With {.Handle = box, .Height = 10}
        End Function
    End Class

    Private NotInheritable Class Reader
        Inherits Cell

        Private ReadOnly name As Context(Of String)

        Sub New(name As Context(Of String))
            Me.name = name
        End Sub

        Protected Overrides Function Build() As Blob
            Return New Text(name.Read())
        End Function
    End Class

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("children-can-be-edited", Function()
            Dim a As Blob = New Text("a"), b As Blob = New Text("b"), c As Blob = New Text("c"), d As Blob = New Text("d")
            Dim children = New Column(a, b).Children
            children.Insert(1, c)
            children.Add(d)
            Dim order = String.Concat(children.Cast(Of Text).Select(Function(child) child.Content))
            Dim removed = Join(children.Remove(a), children.Remove(a), children.IndexOf(d), children.Contains(b))
            children.RemoveAt(0)
            children(0) = a
            Dim copy(2) As Blob
            children.CopyTo(copy, 1)
            Dim errors = Join(ErrorOf(Sub() children.Insert(9, a)), ErrorOf(Sub() children.RemoveAt(-1)), ErrorOf(Sub() children(5) = a), ErrorOf(Sub() children.Add(Nothing)))
            Dim kept = String.Concat(copy.Select(Function(child) If(TryCast(child, Text)?.Content, "-")))
            children.Clear()
            Return Join(order, removed, kept, children.Count, children.IsReadOnly, errors)
        End Function),
        ("children-without-a-list", Function()
            Dim none As Blob() = Nothing
            Dim spans As TextSpan() = Nothing
            Return Join(New Container(none).Children.Count, New Button(none).Children.Count, New Row(none).Children.Count, New Text(spans).Content)
        End Function),
        ("rows-that-move", Function() Steps("abcd", "dcba", "bdac", "ab", "fab", "faeb", "")),
        ("rows-that-move-to-the-end", Function() Steps("abcdef", "bcdefa", "fabcde", "abcdef")),
        ("rows-replaced-in-the-middle", Function() Steps("abc", "adc", "aec", "a", "abc")),
        ("fixed-list-gap", Function()
            Dim list, third, sideways, second As New ElementHandle()
            Dim host = Show(Function() New Column(
                New Virtual(100, 20, Function(i) New Container With {.Handle = If(i = 3, third, Nothing)}) With {.Handle = list, .Height = 100, .RowGap = 5},
                New Virtual(100, Function(i) 20, Function(i) New Container With {.Handle = If(i = 2, second, Nothing)}, LayoutAxis.Horizontal) With {.Handle = sideways, .Height = 50, .ColumnGap = 7}))
            Dim places = Join(N(third.BorderBox.Y), N(list.ScrollRange.Y), N(second.BorderBox.X), N(sideways.ScrollRange.X))
            list.JumpTo(y:=1000)
            host.RenderFrame()
            Return Join(places, third.IsMounted, list.ScrollToItem("50", ScrollAlignment.Start, False), N(list.ScrollOffset.Y))
        End Function),
        ("fixed-list-that-shrinks", Function()
            Dim count = New State(Of Integer)(100)
            Dim list = New ElementHandle()
            Dim host = Show(Function() New Virtual(count.Value, Function(i) 10 + i Mod 3, Function(i) New Text($"{i}")) With {.Handle = list, .Height = 100})
            list.JumpTo(y:=900)
            host.RenderFrame()
            Dim before = N(list.ScrollOffset.Y)
            count.Value = 5
            Frames(host, 2)
            Dim few = N(list.ScrollOffset.Y)
            count.Value = 0
            Frames(host, 2)
            Return Join(before, few, N(list.ScrollRange.Y), host.Find(AccessibilityRole.Text) Is Nothing)
        End Function),
        ("list-inside-a-scope", Function()
            Dim name = New Context(Of String)("none")
            Dim value = New State(Of String)("a")
            Dim host = Show(Function() name.Scope(value.Value, Function() New Virtual(1, 20, Function(i) Cell.Mount(Function() New Reader(name))) With {.Flex = 1}))
            Dim before = Shown(host)
            value.Value = "b"
            Frames(host, 2)
            Return Join(before, Shown(host))
        End Function),
        ("same-blob-in-a-new-scope", Function()
            Dim name = New Context(Of String)("none")
            Dim value = New State(Of String)("a")
            Dim still = New Column(New Container(Cell.Mount(Function() New Reader(name))))
            Dim host = Show(Function() name.Scope(value.Value, Function() still))
            Dim before = Shown(host)
            value.Value = "b"
            Frames(host, 2)
            Return Join(before, Shown(host))
        End Function),
        ("sized-in-a-new-scope", Function()
            Dim name = New Context(Of String)("none")
            Dim value = New State(Of String)("a")
            Dim builds = 0
            Dim content = Function(size As LayoutSize)
                builds += 1
                Return Cell.Mount(Function() New Reader(name))
            End Function
            Dim host = Show(Function() name.Scope(value.Value, Function() New Sized(content) With {.Flex = 1}))
            Dim before = Shown(host)
            value.Value = "b"
            Frames(host, 2)
            host.Resize(300, 200, 300, 200)
            Frames(host, 2)
            Dim none As Func(Of LayoutSize, String) = Nothing
            Return Join(before, Shown(host), builds > 1, ErrorOf(Sub() Sized.Create(none, Function(part) New Container())), ErrorOf(Sub() Sized.Create(Function(size) 1, Nothing)))
        End Function),
        ("gpu-surface-values", Function()
            Dim surface = New GpuSurface With {.Fit = ContentFit.Cover, .PixelsPerUnit = 2, .Sampling = GpuSurfaceSampling.Nearest, .Fallback = New Text("no picture")}
            Dim unknown = CType(99, ContentFit)
            Return Join(surface.Fit, surface.PixelsPerUnit, surface.Sampling, surface.Session Is Nothing, Shown(Show(Function() surface)), ErrorOf(Function() New GpuSurface With {.PixelsPerUnit = 0}), ErrorOf(Function() New GpuSurface With {.PixelsPerUnit = Double.NaN}),
                ErrorOf(Function() New GpuSurface With {.Fit = unknown}), ErrorOf(Function() New GpuSurface With {.Sampling = CType(99, GpuSurfaceSampling)}), ErrorOf(Function() New GpuSurface(Nothing, unknown)))
        End Function),
        ("enum-out-of-range", Function()
            Dim unknown = CType(99, ContentFit)
            Return Join(ErrorOf(Function() New Svg With {.Fit = unknown}), ErrorOf(Function() New Image With {.Fit = unknown}), ErrorOf(Function() New Shape With {.Fit = unknown}), ErrorOf(Function() New Container With {.Direction = CType(99, Direction)}))
        End Function),
        ("dock-on-each-side", Function()
            Dim boxes = MakeHandles(6)
            Return Kit.Boxes(Function() New Container(
                Dock.Top(New Container With {.Handle = boxes(0), .Height = 10}), Dock.Bottom(New Container With {.Handle = boxes(1), .Height = 20}), Dock.Left(New Container With {.Handle = boxes(2), .Width = 30}), Dock.Right(New Container With {.Handle = boxes(3), .Width = 40}),
                Dock.Top(New Container With {.Handle = boxes(4), .Height = 99, .Display = Display.None}), New Container With {.Handle = boxes(5)}) With {.Width = 200, .Height = 100, .Padding = 5, .Layout = New Dock(True)}, boxes)
        End Function),
        ("dock-with-its-own-size", Function()
            Dim boxes = MakeHandles(3)
            Return Kit.Boxes(Function() New Container(New Container(Dock.Left(New Container With {.Handle = boxes(0), .Width = 30, .Height = 20}), Dock.Top(New Container With {.Handle = boxes(1), .Width = 50, .Height = 15})) With {.Handle = boxes(2), .Layout = New Dock(False)}) With {.AlignItems = AlignItems.Start}, boxes)
        End Function),
        ("baseline-of-fields", Function()
            Dim label, field, editor As New ElementHandle()
            Show(Function() New Row(New Text("Ag") With {.Handle = label, .FontFamily = "Test", .FontSize = 40}, New TextEntry With {.Handle = field, .DefaultValue = "Ag", .FontFamily = "Test", .FontSize = 20, .Width = 50}, New TextEditor(New TextEditorController("Ag")) With {.Handle = editor, .FontFamily = "Test", .FontSize = 20, .Width = 50, .Height = 60}) With {.AlignItems = AlignItems.Baseline})
            Return Join(field.BorderBox.Y > label.BorderBox.Y, N(field.BorderBox.Y - editor.BorderBox.Y))
        End Function),
        ("wrap-with-a-placed-child", Function()
            Dim boxes = MakeHandles(4)
            Return Kit.Boxes(Function() New Row(New Container With {.Handle = boxes(0), .Width = 40, .Height = 10}, New Container With {.Handle = boxes(1), .Position = PositionType.Absolute, .Right = 0, .Bottom = 0, .Width = 5, .Height = 5}, New Container With {.Handle = boxes(2), .Width = 40, .Height = 20}, New Container With {.Handle = boxes(3), .Width = 40, .Height = 10}) With {.Width = 100, .Height = 60, .FlexWrap = FlexWrap.Wrap, .AlignContent = AlignContent.Start}, boxes)
        End Function),
        ("scroll-area-of-placed-children", Function()
            Dim box = New ElementHandle()
            Show(Function() New Container(New Container With {.Position = PositionType.Absolute, .Left = 300, .Top = 200, .Width = 50, .Height = 50}, New Container With {.Position = PositionType.Absolute, .Left = -50, .Top = 10, .Width = 10, .Height = 10}) With {.Handle = box, .Width = 100, .Height = 100, .Overflow = Overflow.Scroll})
            Return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y))
        End Function),
        ("scroll-area-with-end-padding", Function()
            Dim box = New ElementHandle()
            Show(Function() New Container(New Container With {.Width = 300, .Height = 300, .FlexShrink = 0}) With {.Handle = box, .Width = 100, .Height = 100, .Padding = 20, .Overflow = Overflow.Scroll})
            Return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y))
        End Function),
        ("scroll-area-with-end-margin", Function()
            Dim box = New ElementHandle()
            Show(Function() New Container(New Container With {.Width = 300, .Height = 300, .FlexShrink = 0, .Margin = 10}) With {.Handle = box, .Width = 100, .Height = 100, .Overflow = Overflow.Scroll})
            Return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y))
        End Function),
        ("scroll-into-view-of-two-areas", Function()
            Dim outer, inner, row As New ElementHandle()
            Dim host = Show(Function() New Container(New Container With {.Height = 200, .FlexShrink = 0}, New Container(New Container With {.Height = 150, .FlexShrink = 0}, New Container With {.Handle = row, .Height = 20, .FlexShrink = 0}, New Container With {.Height = 150, .FlexShrink = 0}) With {.Handle = inner, .Height = 80, .FlexShrink = 0, .Overflow = Overflow.Scroll}, New Container With {.Height = 300, .FlexShrink = 0}) With {.Handle = outer, .Height = 100, .Overflow = Overflow.Scroll})
            Dim asked = row.ScrollIntoView()
            Frames(host, 60)
            Return Join(asked, N(outer.ScrollOffset.Y), N(inner.ScrollOffset.Y), row.ScrollIntoView())
        End Function),
        ("grid-too-narrow", Function()
            Dim boxes = MakeHandles(3)
            Return Kit.Boxes(Function() New Container(boxes.Select(Of Blob)(Function(box, i) New Container(New Container With {.Width = 40 + i * 30, .Height = 5}) With {.Handle = box}).ToArray()) With {.Width = 120, .Layout = New Grid({GridTrack.Auto(), GridTrack.Auto(), GridTrack.Fr()})}, boxes)
        End Function),
        ("grid-child-over-open-tracks", Function()
            Dim boxes = MakeHandles(3)
            Return Kit.Boxes(Function() New Container(New Container(Grid.Place(New Container With {.Handle = boxes(0), .Width = 100, .Height = 5}, columnSpan:=2), New Container With {.Handle = boxes(1), .Width = 10, .Height = 5}, New Container With {.Handle = boxes(2), .Height = 5}) With {.Layout = New Grid({GridTrack.Auto(), GridTrack.Fr()})}) With {.AlignItems = AlignItems.Start}, boxes)
        End Function),
        ("placement-that-is-removed", Function()
            Dim placed = New State(Of Boolean)(True)
            Dim box = New ElementHandle()
            Dim child = Function() As Blob
                Dim content = New Container With {.Handle = box, .Width = 10, .Height = 10}
                Return If(placed.Value, Grid.Place(content, column:=1, row:=1), content)
            End Function
            Dim host = Show(Function() New Container(child()) With {.Width = 100, .Layout = New Grid({GridTrack.Fixed(50), GridTrack.Fixed(50)}) With {.AutoRows = GridTrack.Fixed(20)}})
            Dim before = Kit.Box(box)
            placed.Value = False
            Frames(host, 2)
            Return Join(before, Kit.Box(box))
        End Function),
        ("overlay-right-to-left", Function()
            Dim boxes = MakeHandles(2)
            Return Kit.Boxes(Function() New Container(Overlay.Place(New Container With {.Handle = boxes(0), .Width = 20, .Height = 10}, LayoutAlign.Start), Overlay.Place(New Container With {.Handle = boxes(1), .Width = 20, .Height = 10}, LayoutAlign.End)) With {.Width = 100, .Height = 50, .Direction = Direction.RightToLeft, .Layout = Overlay.Default}, boxes)
        End Function),
        ("overlay-while-it-grows", Function()
            Dim wide = New State(Of Boolean)(False)
            Dim left, right As New ElementHandle()
            Dim side = Function(box As ElementHandle, direction As Direction) New Container(Overlay.Place(New Container With {.Handle = box, .Width = 20, .Height = 10}, LayoutAlign.End, LayoutAlign.End)) With {.Width = If(wide.Value, 200, 100), .Height = 50, .Direction = direction, .Layout = Overlay.Default, .LayoutTransition = New LayoutTransition(TimeSpan.FromMilliseconds(500), Easing.Linear)}
            Dim host = Show(Function() New Column(side(left, Direction.LeftToRight), side(right, Direction.RightToLeft)))
            wide.Value = True
            Frames(host, 15)
            Dim half = Join(left.BorderBox.X > 90 AndAlso left.BorderBox.X < 170, N(right.BorderBox.X))
            Frames(host, 60)
            Return Join(half, Box(left), Box(right))
        End Function),
        ("modal-menu", Function()
            Dim log = New List(Of String)
            Dim below, first, second As New ElementHandle()
            Dim open = New State(Of Boolean)(True)
            Dim menu = Function() New Portal(New Button With {.Handle = first, .Width = 20, .Height = 20}, New Button With {.Handle = second, .Width = 20, .Height = 20}) With {.Placement = PortalPlacement.Bottom, .FocusScope = New FocusScopeOptions(True), .OnDismiss = Sub(reason) log.Add($"{reason}")}
            Dim host = Show(Function() New Container(New Button With {.Handle = below, .Width = 50, .Height = 50, .OnClick = Sub() log.Add("below")}, If(open.Value, menu(), CType(New Container(), Blob))))
            Frames(host, 2)
            Dim start = Join(first.IsFocused, below.Focus())
            Press(host, Key.Tab)
            Press(host, Key.Tab)
            Press(host, Key.Tab)
            start = Join(start, second.IsFocused)
            Click(host, 10, 10)
            Press(host, Key.Escape)
            open.Value = False
            Frames(host, 2)
            Return Join(start, String.Join(",", log), first.IsMounted)
        End Function),
        ("focus-comes-back-after-a-menu", Function()
            Dim field, inside As New ElementHandle()
            Dim open = New State(Of Boolean)(False)
            Dim menu = Function() New Portal(New Button With {.Handle = inside}) With {.FocusScope = New FocusScopeOptions(True, True, inside)}
            Dim host = Show(Function() New Column(New TextEntry With {.Handle = field}, New Button(), If(open.Value, menu(), CType(New Container(), Blob))))
            field.Focus()
            host.RenderFrame()
            open.Value = True
            Frames(host, 2)
            Dim moved = inside.IsFocused
            open.Value = False
            Frames(host, 2)
            Return Join(moved, field.IsFocused)
        End Function),
        ("three-buttons-in-order", Function()
            Dim boxes = MakeHandles(3)
            Dim host = Show(Function() New Column(boxes.Select(Of Blob)(Function(box) New Button With {.Handle = box, .Height = 20}).ToArray()))
            Dim at = Function() Array.FindIndex(boxes, Function(box) box.IsFocused)
            Press(host, Key.Tab)
            Dim log = $"{at()}"
            Press(host, Key.Tab, KeyModifiers.Shift)
            log &= at()
            Press(host, Key.Tab, KeyModifiers.Shift)
            log &= at()
            host.Window.Input.MoveFocus(False)
            host.RenderFrame()
            Return log & at()
        End Function),
        ("animated-value-after-a-rebuild", Function()
            Dim words = New State(Of Integer)(0)
            Dim fade As Anim(Of Double) = Nothing
            Dim page = New Page(Function() New Container(New Container With {.Width = 50, .Height = 50, .BackgroundColor = Red, .Animated = New AnimatedStyle With {.Opacity = fade}}, New Text($"{words.Value}")) With {.BackgroundColor = Color.White})
            fade = page.Move(1.0)
            Dim host = Show(page, 100, 100)
            fade.To(0, Motion.Tween(TimeSpan.FromMilliseconds(100), Easing.Linear))
            Frames(host, 3)
            words.Value = 1
            Frames(host, 20)
            Return Join(N(fade.Value), Pixel(host.Capture(), 25, 25))
        End Function),
        ("style-that-is-shared", Function()
            Dim common = New Style With {.BackgroundColor = Red, .HoverStyle = New Style With {.BackgroundColor = Blue}}
            Dim based = New Style With {.BasedOn = common, .Width = 20}
            Dim a, b As New ElementHandle()
            Dim host = Show(Function() New Row(New Container With {.Handle = a, .Style = common, .Width = 50, .Height = 50}, New Container With {.Handle = b, .Style = based, .Height = 50}))
            Move(host, 10, 10)
            Dim picture = host.Capture()
            Return Join(Pixel(picture, 10, 10), Pixel(picture, 60, 10), Box(b), common.With(New Style With {.Width = 9}).Width)
        End Function),
        ("edges-as-a-key", Function()
            Dim a = New Edges(Of Color)(Red) With {.Top = Blue}
            Dim b = New Edges(Of Color)(Red) With {.Top = Blue}
            Return Join(a = b, a.GetHashCode() = b.GetHashCode(), a.Equals(New Edges(Of Color)(Red)), New Edges(Of Color) With {.Left = Red}.GetHashCode() = New Edges(Of Color) With {.Right = Red}.GetHashCode())
        End Function)
    }
End Module

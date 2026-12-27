Module Styles
    Private ReadOnly Red As Color = Color.Rgb(255, 0, 0), Green As Color = Color.Rgb(0, 255, 0), Blue As Color = Color.Rgb(0, 0, 255)

    ' A box that shows the text color that it inherits.
    Private Function Ink(Optional left As Integer = 0, Optional size As Integer = 20) As Shape
        Return New Shape(VectorPath.Rect(), Paint.CurrentColor) With {.Position = PositionType.Absolute, .Left = left, .Top = 0, .Width = size, .Height = size}
    End Function

    Private Function Filled(color As Color) As Style
        Return New Style With {.BackgroundColor = color}
    End Function

    ' Opens a window with a theme and returns the size of each element.
    Private Function Themed(theme As Theme, build As Func(Of Blob), ParamArray elements As ElementHandle()) As String
        Dim host = Show(build)
        host.Window.Theme = theme
        host.RenderFrame()
        Return String.Join(" ", elements.Select(AddressOf Box))
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("layers-from-weak-to-strong", Function()
            Dim boxes = MakeHandles(5)
            Dim theme = New Theme With {.Container = New Style With {.Width = 20}}.SetClass("wide", New Style With {.Width = 30})
            Dim weak = New Style With {.Width = 10, .Height = 1}, own = New Style With {.Width = 40}
            Return Themed(theme, Function() New Column(
                New Button With {.Handle = boxes(0), .DefaultStyle = weak},
                New Container With {.Handle = boxes(1), .DefaultStyle = weak},
                New Container With {.Handle = boxes(2), .DefaultStyle = weak, .Class = "wide"},
                New Container With {.Handle = boxes(3), .DefaultStyle = weak, .Class = "wide", .Style = own},
                New Container With {.Handle = boxes(4), .DefaultStyle = weak, .Class = "wide", .Style = own, .Width = 50}) With {.AlignItems = AlignItems.Start}, boxes)
        End Function),
        ("classes-from-left-to-right", Function()
            Dim a, b, c As New ElementHandle()
            Dim theme = New Theme().SetClass("a", New Style With {.Width = 10, .Height = 5}).SetClass("b", New Style With {.Width = 20})
            Return Themed(theme, Function() New Column(New Container With {.Handle = a, .Class = "a b"}, New Container With {.Handle = b, .Class = "b a"}, New Container With {.Handle = c, .Class = "a unknown"}) With {.AlignItems = AlignItems.Start}, a, b, c)
        End Function),
        ("theme-styles-each-kind", Function()
            Dim all = MakeHandles(9)
            Dim tall = Function(height As Integer) New Style With {.Height = height, .Width = 10, .FlexShrink = 0}
            Dim theme = New Theme With {
                .Container = tall(1), .Button = tall(2), .Text = tall(3), .TextEntry = tall(4), .TextEditor = tall(5), .Shape = tall(6), .Svg = tall(7), .Image = tall(8), .Virtual = tall(9)
            }
            Dim elements = New Element() {New Row(), New Button(), New Text("a"), New TextEntry(), New TextEditor(New TextEditorController()), New Shape(), New Svg(), New Image(), New Virtual(0, 1, Function(i) New Text(""))}
            For i = 0 To all.Length - 1
                elements(i).Handle = all(i)
            Next
            Return String.Join(" ", Themed(theme, Function() New Column(elements.Cast(Of Blob).ToArray()) With {.AlignItems = AlignItems.Start}, all).Split(" "c).Select(Function(box) box.Split(","c)(3)))
        End Function),
        ("part-beats-shorthand", Function()
            Dim a, b, inner, second As New ElementHandle()
            Show(Function() New Column(
                New Container(New Container With {.Handle = a}) With {.PaddingStart = 20, .Padding = 10},
                New Container(New Container With {.Handle = b}) With {.Padding = 10, .PaddingStart = 20},
                New Column(New Container With {.Height = 1}, New Container With {.Handle = inner, .Height = 1}) With {.RowGap = 7, .Gap = 3},
                New Container With {.Handle = second, .Position = PositionType.Absolute, .Left = 9, .Inset = 4}) With {.AlignItems = AlignItems.Start})
            Return Join(N(a.BorderBox.X), N(b.BorderBox.X), N(inner.BorderBox.Y - 40), Box(second))
        End Function),
        ("part-of-flex-and-overflow", Function()
            Dim a, b, list As New ElementHandle()
            Show(Function() New Column(
                New Row(New Container With {.Handle = a, .FlexGrow = 3, .Flex = 1}, New Container With {.Handle = b, .Flex = 1}) With {.Width = 400, .Height = 10},
                New Container(New Container With {.Width = 500, .Height = 500, .FlexShrink = 0}) With {.Handle = list, .OverflowX = Overflow.Hidden, .Overflow = Overflow.Scroll, .Width = 100, .Height = 100}))
            Return Join(N(a.BorderBox.Width), N(b.BorderBox.Width), N(list.ScrollRange.X), N(list.ScrollRange.Y))
        End Function),
        ("part-of-the-corners", Function() Colors(Function() New Container With {.Width = 100, .Height = 100, .BackgroundColor = Red, .BorderTopLeftRadius = 0, .BorderRadius = 50}, 2, 2, 97, 2, 97, 97)),
        ("shorthand-of-a-higher-layer", Function()
            Dim a, b As New ElementHandle()
            Dim style = New Style With {.PaddingStart = 20, .RowGap = 9}
            Show(Function() New Column(
                New Container(New Container With {.Handle = a}) With {.Style = style, .Padding = 10},
                New Column(New Container With {.Height = 1}, New Container With {.Handle = b, .Height = 1}) With {.Style = New Style With {.RowGap = 9}, .Gap = 2}))
            Return Join(N(a.BorderBox.X), N(b.BorderBox.Y - 20))
        End Function),
        ("start-beats-left", Function()
            Dim a, b As New ElementHandle()
            Dim pin = Function(handle As ElementHandle, direction As Direction) New Container(
                New Container With {.Handle = handle, .Position = PositionType.Absolute, .Start = 5, .Left = 50, .Width = 10, .Height = 10}) With {.Direction = direction, .Width = 200, .Height = 20}
            Return Boxes(Function() New Column(pin(a, Direction.LeftToRight), pin(b, Direction.RightToLeft)), a, b)
        End Function),
        ("null-keeps-the-lower-value", Function()
            Dim a, b As New ElementHandle()
            Dim style = New Style With {.Width = 30, .Height = 5, .Padding = 4}
            Return Boxes(Function() New Column(New Container With {.Handle = a, .Style = style, .Width = Nothing}, New Container(New Container With {.Handle = b}) With {.Style = style, .Padding = Nothing}) With {.AlignItems = AlignItems.Start}, a, b)
        End Function),
        ("none-removes-the-lower-value", Function()
            Dim a, b As New ElementHandle()
            Dim style = New Style With {.Width = 300, .Height = 5, .MaxWidth = 30, .BackgroundGradient = New LinearGradient(Red, Red), .BoxShadow = New BoxShadow(0, 20, 0, Green)}
            Dim sizes = Boxes(Function() New Column(New Container With {.Handle = a, .Style = style}, New Container With {.Handle = b, .Style = style, .MaxWidth = Length.None}), a, b)
            Return Join(sizes, Colors(Function() New Container With {.Style = style, .BackgroundGradient = Gradient.None, .BoxShadows = {}}, 5, 2, 5, 22))
        End Function),
        ("color-hides-a-lower-gradient", Function() Colors(Function() New Container With {.Style = New Style With {.BackgroundGradient = New LinearGradient(Red, Red)}, .BackgroundColor = Blue, .Width = 50, .Height = 50}, 5, 5)),
        ("based-on-in-any-order", Function()
            Dim source = New Style With {.Width = 10, .Height = 10}
            Dim before = New Style With {.BasedOn = source, .Width = 20}, after = New Style With {.Width = 20, .BasedOn = source}
            source.Height = 99
            Return Join(N(before.Width.Value.Magnitude), N(after.Width.Value.Magnitude), N(before.Height.Value.Magnitude))
        End Function),
        ("style-with-another", Function()
            Dim a = New Style With {.Width = 10, .Height = 10}
            Dim both = a.With(New Style With {.Width = 20}), same = a.With(Nothing)
            Return Join(N(both.Width.Value.Magnitude), N(both.Height.Value.Magnitude), N(a.Width.Value.Magnitude), N(same.Width.Value.Magnitude))
        End Function),
        ("style-none", Function()
            Dim a, b, c As New ElementHandle()
            Dim theme = New Theme With {.Button = New Style With {.Width = 50, .Height = 20, .Padding = 9}}
            Return Themed(theme, Function() New Column(
                New Button With {.Handle = a}, New Button With {.Handle = b, .Style = Style.None},
                New Button With {.Handle = c, .Style = New Style With {.BasedOn = Style.None, .Width = 30, .Height = 5}}) With {.AlignItems = AlignItems.Start}, a, b, c)
        End Function),
        ("text-color-passes-down", Function() Colors(Function() New Container(New Container(Ink())) With {.Color = Red}, 5, 5)),
        ("background-stays", Function() Colors(Function() New Container(New Container With {.Width = 20, .Height = 20, .Position = PositionType.Absolute, .Left = 200}) With {.BackgroundColor = Red, .Width = 100, .Height = 100}, 5, 5, 205, 5)),
        ("hover-press-and-focus", Function()
            Dim button = New ElementHandle()
            Dim host = Show(Function() New Button With {.Handle = button, .Width = 100, .Height = 50, .BackgroundColor = Color.Black, .HoverStyle = Filled(Red), .ActiveStyle = Filled(Green), .FocusStyle = Filled(Blue)})
            Dim at = Function() Pixel(host.Capture(), 50, 25)
            Dim idle = at()
            Move(host, 10, 10)
            Dim hover = at()
            Down(host, 10, 10)
            Dim held = at()
            Up(host, 10, 10)
            Dim clicked = at()
            Move(host, 300, 200)
            Dim left = at()
            Press(host, Key.Tab)
            Return Join(idle, hover, held, clicked, left, at())
        End Function),
        ("disabled-uses-only-its-style", Function()
            Dim host = Show(Function() New Button With {.Width = 100, .Height = 50, .Disabled = True, .BackgroundColor = Color.Black, .HoverStyle = Filled(Red), .DisabledStyle = Filled(Green)})
            Move(host, 10, 10)
            Return Pixel(host.Capture(), 50, 25)
        End Function),
        ("hover-reaches-the-parents", Function()
            Dim host = Show(Function() New Container(New Button With {.Width = 20, .Height = 20, .HoverStyle = Filled(Green)}) With {.Width = 100, .Height = 50, .HoverStyle = Filled(Red)})
            Move(host, 5, 5)
            Dim picture = host.Capture()
            Return Join(Pixel(picture, 5, 5), Pixel(picture, 50, 40))
        End Function),
        ("theme-scope", Function()
            Dim redInk = New Theme With {.Color = Red}, greenInk = New Theme With {.Color = Green}
            Return Colors(Function() New Container(
                Theme.Scope(redInk, Function() New Container(Ink(), Theme.Scope(greenInk, Function() New Container(Ink(30))), Theme.Scope(Nothing, Function() New Container(Ink(60)))))) With {.Color = Blue}, 5, 5, 35, 5, 65, 5)
        End Function),
        ("theme-follows-light-and-dark", Function()
            Dim host = Show(Function() New Container(Ink()))
            host.Window.Theme = New Theme With {.Color = Red, .Dark = New Theme With {.Color = Green}, .HighContrast = New Theme With {.Color = Blue}}
            Dim at = Function()
                host.RenderFrame()
                Return Pixel(host.Capture(), 5, 5)
            End Function
            Dim light = at()
            host.Window.ThemeMode = ThemeMode.Dark
            Dim dark = at()
            host.Window.ThemeMode = ThemeMode.System
            host.UpdatePreferences(New PlatformPreferences With {.Theme = SystemTheme.Dark})
            Dim followed = at()
            host.UpdatePreferences(New PlatformPreferences With {.HighContrast = True})
            Return Join(light, dark, followed, at(), host.Window.Theme Is host.Window.EffectiveTheme)
        End Function),
        ("theme-keys", Function()
            Dim size = New ThemeKey(Of Integer)("size", 4), empty = New ThemeKey(Of Integer)()
            Dim theme = New Theme()
            Dim changed = theme.With(size, 9)
            Return Join(theme.Get(size), changed.Get(size), theme.Has(size), changed.Has(size), theme.Get(size, 7), ErrorOf(Sub() theme.Get(empty)), size.Name, size.Default)
        End Function),
        ("theme-colors-and-metrics", Function()
            Dim theme = New Theme().SetColor("ink", Red).SetMetric("gap", 3)
            Dim child = New Theme With {.BasedOn = theme}
            Return Join(theme.GetColor("ink").Value = Red, theme.GetColor("none") Is Nothing, theme.GetColor("none", Green) = Green, theme.GetMetric("gap"), theme.GetMetric("none", 5), child.GetMetric("gap"))
        End Function),
        ("theme-read", Function()
            Dim gap = New ThemeKey(Of Integer)("gap", 1)
            Dim host = Show(Function() Theme.Scope(New Theme().With(gap, 5), Function() New Text($"{Theme.Read().Get(gap)}")))
            Return Join(Shown(host), ErrorOf(Sub() Theme.Read()))
        End Function),
        ("theme-based-on-another", Function()
            Dim a = New ElementHandle()
            Dim theme = New Theme With {.Button = New Style With {.Width = 40, .Height = 10}, .Color = Red}.SetClass("tall", New Style With {.Height = 30})
            Dim child = New Theme With {.Button = New Style With {.Width = 60}, .BasedOn = theme}
            Return Join(Themed(child, Function() New Row(New Button With {.Handle = a, .Class = "tall"}) With {.AlignItems = AlignItems.Start}, a), child.Color.Value = Red)
        End Function),
        ("theme-locks", Function()
            Dim host = Show(Function() New Container())
            Dim theme = New Theme()
            host.Window.Theme = theme
            Return Join(ErrorOf(Sub() theme.Color = Red), ErrorOf(Sub() theme.SetColor("a", Red)))
        End Function),
        ("window-colors", Function()
            Dim host = Show(Function() New Container(Ink()))
            Dim at = Function()
                host.RenderFrame()
                Dim picture = host.Capture()
                Return Join(Pixel(picture, 5, 5), Pixel(picture, 100, 100))
            End Function
            Dim start = at()
            host.Window.SetColors(Red, Green)
            Dim changed = at()
            host.Window.Background = Blue
            Return Join(start, changed, at())
        End Function),
        ("fixed-direction", Function() Join(ErrorOf(Sub() Show(Function() New Row With {.Style = New Style With {.FlexDirection = FlexDirection.Column}})), ErrorOf(Sub() Show(Function() New Column With {.HoverStyle = New Style With {.FlexDirection = FlexDirection.Row}})))),
        ("members-a-kind-cannot-use", Function() Join(ErrorOf(Sub() Show(Function() New Shape With {.Style = New Style With {.BackgroundColor = Red}})), ErrorOf(Sub() Show(Function() New Shape With {.Style = New Style With {.BorderRadius = 5}})), ErrorOf(Sub() Show(Function() New Text("a") With {.Style = New Style With {.ImageFit = ContentFit.Cover}})))),
        ("numbers-out-of-range", Function() Join(
            New Container With {.Opacity = 2}.Opacity, New Container With {.Opacity = -1}.Opacity, ErrorOf(Function() New Container With {.BackdropBlur = 900}),
            ErrorOf(Function() New Container With {.FlexGrow = -1}), ErrorOf(Function() New Container With {.Width = Double.NaN}), ErrorOf(Function() New Container With {.AspectRatio = 0}), ErrorOf(Function() New Container With {.FontWeight = 0}))),
        ("units-out-of-place", Function() Join(
            ErrorOf(Function() New Container With {.FontSize = Length.Percent(50)}), ErrorOf(Function() New Container With {.BorderWidth = Length.Em(1)}), ErrorOf(Function() New Container With {.OutlineOffset = Length.Vw(1)}),
            ErrorOf(Function() New Container With {.LetterSpacing = Length.[Rem](1)}), ErrorOf(Function() New Container With {.Padding = Length.Auto}), ErrorOf(Function() New Container With {.Margin = Length.Auto}), ErrorOf(Function() New Container With {.BorderRadius = Length.Percent(50)})))
    }
End Module

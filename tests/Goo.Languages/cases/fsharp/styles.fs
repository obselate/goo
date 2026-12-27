module Styles

open System
open Goo
open type Kit

let red, green, blue = Color.Rgb(255, 0, 0), Color.Rgb(0, 255, 0), Color.Rgb(0, 0, 255)

// A box that shows the text color that it inherits.
let ink (left: int) = Shape(VectorPath.Rect(), Paint.CurrentColor, Position = PositionType.Absolute, Left = left, Top = 0, Width = 20, Height = 20)

// Opens a window with a theme and returns the size of each element.
let themed theme (build: unit -> Blob) handles =
    let host = Show build
    host.Window.Theme <- theme
    host.RenderFrame()
    String.Join(" ", Seq.map Box handles)

let cases : (string * (unit -> string)) list = [
    "layers-from-weak-to-strong", fun () ->
        let boxes = Array.init 5 (fun _ -> ElementHandle())
        let theme = Theme(Container = Style(Width = 20)).SetClass("wide", Style(Width = 30))
        let weak, own = Style(Width = 10, Height = 1), Style(Width = 40)
        let build () : Blob =
            Column(
                Button(Handle = boxes[0], DefaultStyle = weak),
                Container(Handle = boxes[1], DefaultStyle = weak),
                Container(Handle = boxes[2], DefaultStyle = weak, Class = "wide"),
                Container(Handle = boxes[3], DefaultStyle = weak, Class = "wide", Style = own),
                Container(Handle = boxes[4], DefaultStyle = weak, Class = "wide", Style = own, Width = 50),
                AlignItems = AlignItems.Start)
        themed theme build boxes
    "classes-from-left-to-right", fun () ->
        let a, b, c = ElementHandle(), ElementHandle(), ElementHandle()
        let theme = Theme().SetClass("a", Style(Width = 10, Height = 5)).SetClass("b", Style(Width = 20))
        let build () : Blob = Column(Container(Handle = a, Class = "a b"), Container(Handle = b, Class = "b a"), Container(Handle = c, Class = "a unknown"), AlignItems = AlignItems.Start)
        themed theme build [ a; b; c ]
    "theme-styles-each-kind", fun () ->
        let tall (height: int) = Style(Height = height, Width = 10, FlexShrink = 0)
        let theme =
            Theme(Container = tall 1, Button = tall 2, Text = tall 3, TextEntry = tall 4, TextEditor = tall 5, Shape = tall 6, Svg = tall 7, Image = tall 8, Virtual = tall 9)
        let elements: Element list =
            [ Row(); Button(); Text "a"; TextEntry(); TextEditor(new TextEditorController()); Shape(); Svg(); Image(); Virtual(0, 1.0, (fun _ -> Text "" :> Blob)) ]
        let all = [ for element in elements do
                        element.Handle <- ElementHandle()
                        element.Handle ]
        let boxes = themed theme (fun () -> Column(Children = [| for element in elements -> element :> Blob |], AlignItems = AlignItems.Start)) all
        String.Join(" ", boxes.Split ' ' |> Array.map (fun box -> box.Split(',')[3]))
    "part-beats-shorthand", fun () ->
        let a, b, inner, second = ElementHandle(), ElementHandle(), ElementHandle(), ElementHandle()
        Show(fun () ->
            Column(
                Container(Container(Handle = a), PaddingStart = 20, Padding = 10),
                Container(Container(Handle = b), Padding = 10, PaddingStart = 20),
                Column(Container(Height = 1), Container(Handle = inner, Height = 1), RowGap = 7, Gap = 3),
                Container(Handle = second, Position = PositionType.Absolute, Left = 9, Inset = 4),
                AlignItems = AlignItems.Start)) |> ignore
        Join(N a.BorderBox.X, N b.BorderBox.X, N(inner.BorderBox.Y - 40.0), Box second)
    "part-of-flex-and-overflow", fun () ->
        let a, b, list = ElementHandle(), ElementHandle(), ElementHandle()
        Show(fun () ->
            Column(
                Row(Container(Handle = a, FlexGrow = 3, Flex = 1), Container(Handle = b, Flex = 1), Width = 400, Height = 10),
                Container(Container(Width = 500, Height = 500, FlexShrink = 0), Handle = list, OverflowX = Overflow.Hidden, Overflow = Overflow.Scroll, Width = 100, Height = 100))) |> ignore
        Join(N a.BorderBox.Width, N b.BorderBox.Width, N list.ScrollRange.X, N list.ScrollRange.Y)
    "part-of-the-corners", fun () ->
        Colors [ 2, 2; 97, 2; 97, 97 ] (fun () -> Container(Width = 100, Height = 100, BackgroundColor = red, BorderTopLeftRadius = 0, BorderRadius = 50))
    "shorthand-of-a-higher-layer", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        let style = Style(PaddingStart = 20, RowGap = 9)
        Show(fun () ->
            Column(
                Container(Container(Handle = a), Style = style, Padding = 10),
                Column(Container(Height = 1), Container(Handle = b, Height = 1), Style = Style(RowGap = 9), Gap = 2))) |> ignore
        Join(N a.BorderBox.X, N(b.BorderBox.Y - 20.0))
    "start-beats-left", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        let pin handle (direction: Direction) =
            Container(Container(Handle = handle, Position = PositionType.Absolute, Start = 5, Left = 50, Width = 10, Height = 10), Direction = direction, Width = 200, Height = 20)
        Boxes [ a; b ] (fun () -> Column(pin a Direction.LeftToRight, pin b Direction.RightToLeft))
    "null-keeps-the-lower-value", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        let style = Style(Width = 30, Height = 5, Padding = 4)
        Boxes [ a; b ] (fun () ->
            Column(
                Container(Handle = a, Style = style, Width = Nullable()),
                Container(Container(Handle = b), Style = style, Padding = Nullable()),
                AlignItems = AlignItems.Start))
    "none-removes-the-lower-value", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        let style = Style(Width = 300, Height = 5, MaxWidth = 30, BackgroundGradient = LinearGradient(red, red), BoxShadow = BoxShadow(0.0, 20.0, 0.0, green))
        let boxes = Boxes [ a; b ] (fun () -> Column(Container(Handle = a, Style = style), Container(Handle = b, Style = style, MaxWidth = Length.None)))
        Join(boxes, (Colors [ 5, 2; 5, 22 ] (fun () -> Container(Style = style, BackgroundGradient = Gradient.None, BoxShadows = [||]))))
    "color-hides-a-lower-gradient", fun () ->
        Colors [ 5, 5 ] (fun () -> Container(Style = Style(BackgroundGradient = LinearGradient(red, red)), BackgroundColor = blue, Width = 50, Height = 50))
    "based-on-in-any-order", fun () ->
        let source = Style(Width = 10, Height = 10)
        let before, after = Style(BasedOn = source, Width = 20), Style(Width = 20, BasedOn = source)
        source.Height <- 99
        Join(N before.Width.Value.Magnitude, N after.Width.Value.Magnitude, N before.Height.Value.Magnitude)
    "style-with-another", fun () ->
        let a = Style(Width = 10, Height = 10)
        let both, same = a.With(Style(Width = 20)), a.With null
        Join(N both.Width.Value.Magnitude, N both.Height.Value.Magnitude, N a.Width.Value.Magnitude, N same.Width.Value.Magnitude)
    "style-none", fun () ->
        let a, b, c = ElementHandle(), ElementHandle(), ElementHandle()
        let theme = Theme(Button = Style(Width = 50, Height = 20, Padding = 9))
        let build () : Blob = Column(Button(Handle = a), Button(Handle = b, Style = Style.None), Button(Handle = c, Style = Style(BasedOn = Style.None, Width = 30, Height = 5)), AlignItems = AlignItems.Start)
        themed theme build [ a; b; c ]
    "text-color-passes-down", fun () -> Colors [ 5, 5 ] (fun () -> Container(Container(ink 0), Color = red))
    "background-stays", fun () ->
        Colors [ 5, 5; 205, 5 ] (fun () -> Container(Container(Width = 20, Height = 20, Position = PositionType.Absolute, Left = 200), BackgroundColor = red, Width = 100, Height = 100))
    "hover-press-and-focus", fun () ->
        let fill (color: Color) = Style(BackgroundColor = color)
        let button = ElementHandle()
        let host = Show(fun () -> Button(Handle = button, Width = 100, Height = 50, BackgroundColor = Color.Black, HoverStyle = fill red, ActiveStyle = fill green, FocusStyle = fill blue))
        let at () = Pixel(host.Capture(), 50, 25)
        let idle = at ()
        Move(host, 10, 10)
        let hover = at ()
        Down(host, 10, 10)
        let press = at ()
        Up(host, 10, 10)
        let clicked = at ()
        Move(host, 300, 200)
        let left = at ()
        Press(host, Key.Tab)
        Join(idle, hover, press, clicked, left, at ())
    "disabled-uses-only-its-style", fun () ->
        let fill (color: Color) = Style(BackgroundColor = color)
        let host = Show(fun () -> Button(Width = 100, Height = 50, Disabled = true, BackgroundColor = Color.Black, HoverStyle = fill red, DisabledStyle = fill green))
        Move(host, 10, 10)
        Pixel(host.Capture(), 50, 25)
    "hover-reaches-the-parents", fun () ->
        let host = Show(fun () -> Container(Button(Width = 20, Height = 20, HoverStyle = Style(BackgroundColor = green)), Width = 100, Height = 50, HoverStyle = Style(BackgroundColor = red)))
        Move(host, 5, 5)
        let picture = host.Capture()
        Join(Pixel(picture, 5, 5), Pixel(picture, 50, 40))
    "theme-scope", fun () ->
        let red, green = Theme(Color = red), Theme(Color = green)
        Colors [ 5, 5; 35, 5; 65, 5 ] (fun () ->
            Container(
                Theme.Scope(red, fun () ->
                    Container(ink 0, Theme.Scope(green, fun () -> Container(ink 30)), Theme.Scope(null, fun () -> Container(ink 60)))),
                Color = blue))
    "theme-follows-light-and-dark", fun () ->
        let host = Show(fun () -> Container(ink 0))
        host.Window.Theme <- Theme(Color = red, Dark = Theme(Color = green), HighContrast = Theme(Color = blue))
        let at () =
            host.RenderFrame()
            Pixel(host.Capture(), 5, 5)
        let light = at ()
        host.Window.ThemeMode <- ThemeMode.Dark
        let dark = at ()
        host.Window.ThemeMode <- ThemeMode.System
        host.UpdatePreferences(PlatformPreferences(Theme = SystemTheme.Dark))
        let system = at ()
        host.UpdatePreferences(PlatformPreferences(HighContrast = true))
        Join(light, dark, system, at (), host.Window.Theme = host.Window.EffectiveTheme)
    "theme-keys", fun () ->
        let size, empty = ThemeKey<int>("size", 4), ThemeKey<int>()
        let theme = Theme()
        let changed = theme.With(size, 9)
        Join(theme.Get size, changed.Get size, theme.Has size, changed.Has size, theme.Get(size, 7), Error(fun () -> theme.Get empty), size.Name, size.Default)
    "theme-colors-and-metrics", fun () ->
        let theme = Theme().SetColor("ink", red).SetMetric("gap", 3)
        let child = Theme(BasedOn = theme)
        Join(theme.GetColor "ink" = Nullable red, not (theme.GetColor "none").HasValue, theme.GetColor("none", green) = green, theme.GetMetric "gap", theme.GetMetric("none", 5), child.GetMetric "gap")
    "theme-read", fun () ->
        let gap = ThemeKey<int>("gap", 1)
        let host = Show(fun () -> Theme.Scope(Theme().With(gap, 5), fun () -> Text $"{Theme.Read().Get gap}"))
        Join(Shown host, Error(fun () -> Theme.Read()))
    "theme-based-on-another", fun () ->
        let a = ElementHandle()
        let theme = Theme(Button = Style(Width = 40, Height = 10), Color = red).SetClass("tall", Style(Height = 30))
        let child = Theme(Button = Style(Width = 60), BasedOn = theme)
        Join(themed child (fun () -> Row(Button(Handle = a, Class = "tall"), AlignItems = AlignItems.Start)) [ a ], child.Color = Nullable red)
    "theme-locks", fun () ->
        let host = Show(fun () -> Container())
        let theme = Theme()
        host.Window.Theme <- theme
        Join(Error(fun () -> theme.Color <- red), Error(fun () -> theme.SetColor("a", red)))
    "window-colors", fun () ->
        let host = Show(fun () -> Container(ink 0))
        let at () =
            host.RenderFrame()
            let picture = host.Capture()
            Join(Pixel(picture, 5, 5), Pixel(picture, 100, 100))
        let start = at ()
        host.Window.SetColors(red, green)
        let set = at ()
        host.Window.Background <- blue
        Join(start, set, at ())
    "fixed-direction", fun () ->
        Join(Error(fun () -> Show(fun () -> Row(Style = Style(FlexDirection = FlexDirection.Column)))),
            Error(fun () -> Show(fun () -> Column(HoverStyle = Style(FlexDirection = FlexDirection.Row)))))
    "members-a-kind-cannot-use", fun () ->
        Join(Error(fun () -> Show(fun () -> Shape(Style = Style(BackgroundColor = red)))), Error(fun () -> Show(fun () -> Shape(Style = Style(BorderRadius = 5)))),
            Error(fun () -> Show(fun () -> Text("a", Style = Style(ImageFit = ContentFit.Cover)))))
    "numbers-out-of-range", fun () ->
        Join(Container(Opacity = 2).Opacity, Container(Opacity = -1).Opacity, Error(fun () -> Container(BackdropBlur = 900)),
            Error(fun () -> Container(FlexGrow = -1)), Error(fun () -> Container(Width = nan)), Error(fun () -> Container(AspectRatio = 0)), Error(fun () -> Container(FontWeight = 0)))
    "units-out-of-place", fun () ->
        Join(Error(fun () -> Container(FontSize = Length.Percent 50)), Error(fun () -> Container(BorderWidth = Length.Em 1)), Error(fun () -> Container(OutlineOffset = Length.Vw 1)),
            Error(fun () -> Container(LetterSpacing = Length.Rem 1)), Error(fun () -> Container(Padding = Length.Auto)), Error(fun () -> Container(Margin = Length.Auto)),
            Error(fun () -> Container(BorderRadius = Length.Percent 50)))
]

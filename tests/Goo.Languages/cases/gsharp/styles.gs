package GooCases

import Goo
import System
import System.Linq

shared class Styles {
    private let Red Color = Color.Rgb(255, 0, 0)
    private let Green Color = Color.Rgb(0, 255, 0)
    private let Blue Color = Color.Rgb(0, 0, 255)

    // A box that shows the text color that it inherits.
    private func Ink(left int32 = 0, size int32 = 20) Shape -> Shape(VectorPath.Rect(), Paint.CurrentColor){ Position = PositionType.Absolute, Left = left, Top = 0, Width = size, Height = size }

    // Opens a window with a theme and returns the size of each element.
    private func Themed(theme Theme, build Func[Blob], handles ...ElementHandle) string {
        let host = Show(build)
        host.Window!!.Theme = theme
        host.RenderFrame()
        return string.Join(" ", handles.Select(Box))
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("layers-from-weak-to-strong", () -> {
            let boxes = []ElementHandle{ ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{} }
            let theme = Theme{ Container: Style{ Width: 20 } }.SetClass("wide", Style{ Width: 30 })
            let weak = Style{ Width: 10, Height: 1 }
            let own = Style{ Width: 40 }
            return Themed(theme, () -> Column{
                AlignItems: AlignItems.Start,
                Button{ Handle: boxes[0], DefaultStyle: weak },
                Container{ Handle: boxes[1], DefaultStyle: weak },
                Container{ Handle: boxes[2], DefaultStyle: weak, Class: "wide" },
                Container{ Handle: boxes[3], DefaultStyle: weak, Class: "wide", Style: own },
                Container{ Handle: boxes[4], DefaultStyle: weak, Class: "wide", Style: own, Width: 50 },
            }, boxes)
        }),
        ("classes-from-left-to-right", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let c = ElementHandle{}
            let theme = Theme{}.SetClass("a", Style{ Width: 10, Height: 5 }).SetClass("b", Style{ Width: 20 })
            return Themed(theme, () -> Column{ AlignItems: AlignItems.Start, Container{ Handle: a, Class: "a b" }, Container{ Handle: b, Class: "b a" }, Container{ Handle: c, Class: "a unknown" } }, a, b, c)
        }),
        ("theme-styles-each-kind", () -> {
            let all = []ElementHandle{ ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{}, ElementHandle{} }
            let tall = (height int32) -> Style{ Height: height, Width: 10, FlexShrink: 0 }
            let theme = Theme{
                Container: tall(1), Button: tall(2), Text: tall(3), TextEntry: tall(4), TextEditor: tall(5), Shape: tall(6), Svg: tall(7), Image: tall(8), Virtual: tall(9)
            }
            let elements = []Element{ Row{}, Button{}, Text("a"), TextEntry{}, TextEditor(TextEditorController()), Shape{}, Svg{}, Image{}, Virtual(0, 1, _ -> Text("")) }
            for i in 0 ... all.Length { elements[i].Handle = all[i] }
            return string.Join(" ", Themed(theme, () -> Column{ AlignItems: AlignItems.Start, ...elements }, all).Split(' ').Select(box -> box.Split(',')[3]))
        }),
        ("part-beats-shorthand", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let inner = ElementHandle{}
            let second = ElementHandle{}
            Show(() -> Column{
                AlignItems: AlignItems.Start,
                Container{ PaddingStart: 20, Padding: 10, Container{ Handle: a } },
                Container{ Padding: 10, PaddingStart: 20, Container{ Handle: b } },
                Column{ RowGap: 7, Gap: 3, Container{ Height: 1 }, Container{ Handle: inner, Height: 1 } },
                Container{ Handle: second, Position: PositionType.Absolute, Left: 9, Inset: 4 },
            })
            return Join(N(a.BorderBox.X), N(b.BorderBox.X), N(inner.BorderBox.Y - 40), Box(second))
        }),
        ("part-of-flex-and-overflow", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let list = ElementHandle{}
            Show(() -> Column(
                Row{ Width: 400, Height: 10, Container{ Handle: a, FlexGrow: 3, Flex: 1 }, Container{ Handle: b, Flex: 1 } },
                Container{ Handle: list, OverflowX: Overflow.Hidden, Overflow: Overflow.Scroll, Width: 100, Height: 100, Container{ Width: 500, Height: 500, FlexShrink: 0 } }))
            return Join(N(a.BorderBox.Width), N(b.BorderBox.Width), N(list.ScrollRange.X), N(list.ScrollRange.Y))
        }),
        ("part-of-the-corners", () -> Colors(() -> Container{ Width: 100, Height: 100, BackgroundColor: Red, BorderTopLeftRadius: 0, BorderRadius: 50 }, 2, 2, 97, 2, 97, 97)),
        ("shorthand-of-a-higher-layer", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let style = Style{ PaddingStart: 20, RowGap: 9 }
            Show(() -> Column(
                Container{ Style: style, Padding: 10, Container{ Handle: a } },
                Column{ Style: Style{ RowGap: 9 }, Gap: 2, Container{ Height: 1 }, Container{ Handle: b, Height: 1 } }))
            return Join(N(a.BorderBox.X), N(b.BorderBox.Y - 20))
        }),
        ("start-beats-left", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let pin = (handle ElementHandle, direction Direction) -> Container{ Direction: direction, Width: 200, Height: 20, Container{ Handle: handle, Position: PositionType.Absolute, Start: 5, Left: 50, Width: 10, Height: 10 } }
            return Boxes(() -> Column(pin(a, Direction.LeftToRight), pin(b, Direction.RightToLeft)), a, b)
        }),
        ("null-keeps-the-lower-value", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let style = Style{ Width: 30, Height: 5, Padding: 4 }
            return Boxes(() -> Column{ AlignItems: AlignItems.Start, Container{ Handle: a, Style: style, Width: nil }, Container{ Style: style, Padding: nil, Container{ Handle: b } } }, a, b)
        }),
        ("none-removes-the-lower-value", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let style = Style{ Width: 300, Height: 5, MaxWidth: 30, BackgroundGradient: LinearGradient(Red, Red), BoxShadow: BoxShadow(0, 20, 0, Green) }
            let boxes = Boxes(() -> Column(Container{ Handle: a, Style: style }, Container{ Handle: b, Style: style, MaxWidth: Length.None }), a, b)
            return Join(boxes, Colors(() -> Container{ Style: style, BackgroundGradient: Gradient.None, BoxShadows: []BoxShadow{} }, 5, 2, 5, 22))
        }),
        ("color-hides-a-lower-gradient", () -> Colors(() -> Container{ Style: Style{ BackgroundGradient: LinearGradient(Red, Red) }, BackgroundColor: Blue, Width: 50, Height: 50 }, 5, 5)),
        ("based-on-in-any-order", () -> {
            let source = Style{ Width: 10, Height: 10 }
            let before = Style{ BasedOn: source, Width: 20 }
            let after = Style{ Width: 20, BasedOn: source }
            source.Height = 99
            return Join(N(before.Width!!.Magnitude), N(after.Width!!.Magnitude), N(before.Height!!.Magnitude))
        }),
        ("style-with-another", () -> {
            let a = Style{ Width: 10, Height: 10 }
            let both = a.With(Style{ Width: 20 })
            let same = a.With(nil)
            return Join(N(both.Width!!.Magnitude), N(both.Height!!.Magnitude), N(a.Width!!.Magnitude), N(same.Width!!.Magnitude))
        }),
        ("style-none", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let c = ElementHandle{}
            let theme = Theme{ Button: Style{ Width: 50, Height: 20, Padding: 9 } }
            return Themed(theme, () -> Column{ AlignItems: AlignItems.Start, Button{ Handle: a }, Button{ Handle: b, Style: Style.None }, Button{ Handle: c, Style: Style{ BasedOn: Style.None, Width: 30, Height: 5 } } }, a, b, c)
        }),
        ("text-color-passes-down", () -> Colors(() -> Container{ Color: Red, Container(Ink()) }, 5, 5)),
        ("background-stays", () -> Colors(() -> Container{ BackgroundColor: Red, Width: 100, Height: 100, Container{ Width: 20, Height: 20, Position: PositionType.Absolute, Left: 200 } }, 5, 5, 205, 5)),
        ("hover-press-and-focus", () -> {
            let fill = (color Color) -> Style{ BackgroundColor: color }
            let button = ElementHandle{}
            let host = Show(() -> Button{ Handle: button, Width: 100, Height: 50, BackgroundColor: Color.Black, HoverStyle: fill(Red), ActiveStyle: fill(Green), FocusStyle: fill(Blue) })
            let at = () -> Pixel(host.Capture(), 50, 25)
            let idle = at()
            Move(host, 10, 10)
            let hover = at()
            Down(host, 10, 10)
            let press = at()
            Up(host, 10, 10)
            let clicked = at()
            Move(host, 300, 200)
            let left = at()
            Press(host, Key.Tab)
            return Join(idle, hover, press, clicked, left, at())
        }),
        ("disabled-uses-only-its-style", () -> {
            let fill = (color Color) -> Style{ BackgroundColor: color }
            let host = Show(() -> Button{ Width: 100, Height: 50, Disabled: true, BackgroundColor: Color.Black, HoverStyle: fill(Red), DisabledStyle: fill(Green) })
            Move(host, 10, 10)
            return Pixel(host.Capture(), 50, 25)
        }),
        ("hover-reaches-the-parents", () -> {
            let host = Show(() -> Container{ Width: 100, Height: 50, HoverStyle: Style{ BackgroundColor: Red }, Button{ Width: 20, Height: 20, HoverStyle: Style{ BackgroundColor: Green } } })
            Move(host, 5, 5)
            let picture = host.Capture()
            return Join(Pixel(picture, 5, 5), Pixel(picture, 50, 40))
        }),
        ("theme-scope", () -> {
            let red = Theme{ Color: Red }
            let green = Theme{ Color: Green }
            return Colors(() -> Container{
                Color: Blue,
                Theme.Scope(red, () -> Container(Ink(), Theme.Scope(green, () -> Container(Ink(30))), Theme.Scope(nil, () -> Container(Ink(60))))),
            }, 5, 5, 35, 5, 65, 5)
        }),
        ("theme-follows-light-and-dark", () -> {
            let host = Show(() -> Container(Ink()))
            host.Window!!.Theme = Theme{ Color: Red, Dark: Theme{ Color: Green }, HighContrast: Theme{ Color: Blue } }
            let at = () -> {
                host.RenderFrame()
                return Pixel(host.Capture(), 5, 5)
            }
            let light = at()
            host.Window!!.ThemeMode = ThemeMode.Dark
            let dark = at()
            host.Window!!.ThemeMode = ThemeMode.System
            host.UpdatePreferences(PlatformPreferences{ Theme: SystemTheme.Dark })
            let system = at()
            host.UpdatePreferences(PlatformPreferences{ HighContrast: true })
            return Join(light, dark, system, at(), host.Window!!.Theme == host.Window!!.EffectiveTheme)
        }),
        ("theme-keys", () -> {
            let size = ThemeKey[int32]("size", 4)
            let empty = ThemeKey[int32]()
            let theme = Theme{}
            let changed = theme.With(size, 9)
            return Join(theme.Get(size), changed.Get(size), theme.Has(size), changed.Has(size), theme.Get(size, 7), Error(() -> { let _ = theme.Get(empty) }), size.Name, size.Default)
        }),
        ("theme-colors-and-metrics", () -> {
            let theme = Theme{}.SetColor("ink", Red).SetMetric("gap", 3)
            let child = Theme{ BasedOn: theme }
            return Join(theme.GetColor("ink") == Red, theme.GetColor("none") == nil, theme.GetColor("none", Green) == Green, theme.GetMetric("gap"), theme.GetMetric("none", 5), child.GetMetric("gap"))
        }),
        ("theme-read", () -> {
            let gap = ThemeKey[int32]("gap", 1)
            let host = Show(() -> Theme.Scope(Theme{}.With(gap, 5), () -> Text("${Theme.Read()!!.Get(gap)}")))
            return Join(Shown(host), Error(() -> { let _ = Theme.Read() }))
        }),
        ("theme-based-on-another", () -> {
            let a = ElementHandle{}
            let theme = Theme{ Button: Style{ Width: 40, Height: 10 }, Color: Red }.SetClass("tall", Style{ Height: 30 })
            let child = Theme{ Button: Style{ Width: 60 }, BasedOn: theme }
            return Join(Themed(child, () -> Row{ AlignItems: AlignItems.Start, Button{ Handle: a, Class: "tall" } }, a), child.Color == Red)
        }),
        ("theme-locks", () -> {
            let host = Show(() -> Container{})
            let theme = Theme{}
            host.Window!!.Theme = theme
            return Join(Error(() -> theme.Color = Red), Error(() -> theme.SetColor("a", Red)))
        }),
        ("window-colors", () -> {
            let host = Show(() -> Container(Ink()))
            let at = () -> {
                host.RenderFrame()
                let picture = host.Capture()
                return Join(Pixel(picture, 5, 5), Pixel(picture, 100, 100))
            }
            let start = at()
            host.Window!!.SetColors(Red, Green)
            let set = at()
            host.Window!!.Background = Blue
            return Join(start, set, at())
        }),
        ("fixed-direction", () -> Join(Error(() -> Show(() -> Row{ Style: Style{ FlexDirection: FlexDirection.Column } })), Error(() -> Show(() -> Column{ HoverStyle: Style{ FlexDirection: FlexDirection.Row } })))),
        ("members-a-kind-cannot-use", () -> Join(Error(() -> Show(() -> Shape{ Style: Style{ BackgroundColor: Red } })), Error(() -> Show(() -> Shape{ Style: Style{ BorderRadius: 5 } })), Error(() -> Show(() -> Text("a"){ Style = Style{ ImageFit: ContentFit.Cover } })))),
        ("numbers-out-of-range", () -> Join(
            Container{ Opacity: 2 }.Opacity, Container{ Opacity: -1 }.Opacity, Error(() -> Container{ BackdropBlur: 900 }),
            Error(() -> Container{ FlexGrow: -1 }), Error(() -> Container{ Width: float64.NaN }), Error(() -> Container{ AspectRatio: 0 }), Error(() -> Container{ FontWeight: 0 }))),
        ("units-out-of-place", () -> Join(
            Error(() -> Container{ FontSize: Length.Percent(50) }), Error(() -> Container{ BorderWidth: Length.Em(1) }), Error(() -> Container{ OutlineOffset: Length.Vw(1) }),
            Error(() -> Container{ LetterSpacing: Length.Rem(1) }), Error(() -> Container{ Padding: Length.Auto }), Error(() -> Container{ Margin: Length.Auto }), Error(() -> Container{ BorderRadius: Length.Percent(50) })))
    }
}

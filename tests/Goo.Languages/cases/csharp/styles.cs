using Goo;
using static Kit;

static class Styles
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Green = Color.Rgb(0, 255, 0), Blue = Color.Rgb(0, 0, 255);

    // A box that shows the text color that it inherits.
    private static Shape Ink(int left = 0, int size = 20) => new(VectorPath.Rect(), Paint.CurrentColor) { Position = PositionType.Absolute, Left = left, Top = 0, Width = size, Height = size };

    // Opens a window with a theme and returns the size of each element.
    private static string Themed(Theme theme, Func<Blob> build, params ElementHandle[] handles)
    {
        var host = Show(build);
        host.Window!.Theme = theme;
        host.RenderFrame();
        return Join([.. handles.Select(Box)]);
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("layers-from-weak-to-strong", () =>
        {
            ElementHandle[] boxes = [new(), new(), new(), new(), new()];
            var theme = new Theme { Container = new Style { Width = 20 } }.SetClass("wide", new Style { Width = 30 });
            Style weak = new() { Width = 10, Height = 1 }, own = new() { Width = 40 };
            return Themed(theme, () => new Column(
                new Button { Handle = boxes[0], DefaultStyle = weak },
                new Container { Handle = boxes[1], DefaultStyle = weak },
                new Container { Handle = boxes[2], DefaultStyle = weak, Class = "wide" },
                new Container { Handle = boxes[3], DefaultStyle = weak, Class = "wide", Style = own },
                new Container { Handle = boxes[4], DefaultStyle = weak, Class = "wide", Style = own, Width = 50 }) { AlignItems = AlignItems.Start }, boxes);
        }),
        ("classes-from-left-to-right", () =>
        {
            ElementHandle a = new(), b = new(), c = new();
            var theme = new Theme().SetClass("a", new Style { Width = 10, Height = 5 }).SetClass("b", new Style { Width = 20 });
            return Themed(theme, () => new Column(new Container { Handle = a, Class = "a b" }, new Container { Handle = b, Class = "b a" }, new Container { Handle = c, Class = "a unknown" }) { AlignItems = AlignItems.Start }, a, b, c);
        }),
        ("theme-styles-each-kind", () =>
        {
            ElementHandle[] all = [new(), new(), new(), new(), new(), new(), new(), new(), new()];
            Style Tall(int height) => new() { Height = height, Width = 10, FlexShrink = 0 };
            var theme = new Theme
            {
                Container = Tall(1), Button = Tall(2), Text = Tall(3), TextEntry = Tall(4), TextEditor = Tall(5), Shape = Tall(6), Svg = Tall(7), Image = Tall(8), Virtual = Tall(9)
            };
            Element[] elements = [new Row(), new Button(), new Text("a"), new TextEntry(), new TextEditor(new TextEditorController()), new Shape(), new Svg(), new Image(), new Virtual(0, 1, _ => new Text(""))];
            for (var i = 0; i < all.Length; i++) elements[i].Handle = all[i];
            return string.Join(" ", Themed(theme, () => new Column([.. elements]) { AlignItems = AlignItems.Start }, all).Split(' ').Select(box => box.Split(',')[3]));
        }),
        ("part-beats-shorthand", () =>
        {
            ElementHandle a = new(), b = new(), inner = new(), second = new();
            Show(() => new Column(
                new Container(new Container { Handle = a }) { PaddingStart = 20, Padding = 10 },
                new Container(new Container { Handle = b }) { Padding = 10, PaddingStart = 20 },
                new Column(new Container { Height = 1 }, new Container { Handle = inner, Height = 1 }) { RowGap = 7, Gap = 3 },
                new Container { Handle = second, Position = PositionType.Absolute, Left = 9, Inset = 4 }) { AlignItems = AlignItems.Start });
            return Join(N(a.BorderBox.X), N(b.BorderBox.X), N(inner.BorderBox.Y - 40), Box(second));
        }),
        ("part-of-flex-and-overflow", () =>
        {
            ElementHandle a = new(), b = new(), list = new();
            Show(() => new Column(
                new Row(new Container { Handle = a, FlexGrow = 3, Flex = 1 }, new Container { Handle = b, Flex = 1 }) { Width = 400, Height = 10 },
                new Container(new Container { Width = 500, Height = 500, FlexShrink = 0 }) { Handle = list, OverflowX = Overflow.Hidden, Overflow = Overflow.Scroll, Width = 100, Height = 100 }));
            return Join(N(a.BorderBox.Width), N(b.BorderBox.Width), N(list.ScrollRange.X), N(list.ScrollRange.Y));
        }),
        ("part-of-the-corners", () => Colors(() => new Container { Width = 100, Height = 100, BackgroundColor = Red, BorderTopLeftRadius = 0, BorderRadius = 50 }, 2, 2, 97, 2, 97, 97)),
        ("shorthand-of-a-higher-layer", () =>
        {
            ElementHandle a = new(), b = new();
            Style style = new() { PaddingStart = 20, RowGap = 9 };
            Show(() => new Column(
                new Container(new Container { Handle = a }) { Style = style, Padding = 10 },
                new Column(new Container { Height = 1 }, new Container { Handle = b, Height = 1 }) { Style = new Style { RowGap = 9 }, Gap = 2 }));
            return Join(N(a.BorderBox.X), N(b.BorderBox.Y - 20));
        }),
        ("start-beats-left", () =>
        {
            ElementHandle a = new(), b = new();
            Blob Pin(ElementHandle handle, Direction direction) => new Container(new Container { Handle = handle, Position = PositionType.Absolute, Start = 5, Left = 50, Width = 10, Height = 10 }) { Direction = direction, Width = 200, Height = 20 };
            return Boxes(() => new Column(Pin(a, Direction.LeftToRight), Pin(b, Direction.RightToLeft)), a, b);
        }),
        ("null-keeps-the-lower-value", () =>
        {
            ElementHandle a = new(), b = new();
            var style = new Style { Width = 30, Height = 5, Padding = 4 };
            return Boxes(() => new Column(new Container { Handle = a, Style = style, Width = null }, new Container(new Container { Handle = b }) { Style = style, Padding = null }) { AlignItems = AlignItems.Start }, a, b);
        }),
        ("none-removes-the-lower-value", () =>
        {
            ElementHandle a = new(), b = new();
            var style = new Style { Width = 300, Height = 5, MaxWidth = 30, BackgroundGradient = new LinearGradient(Red, Red), BoxShadow = new BoxShadow(0, 20, 0, Green) };
            var boxes = Boxes(() => new Column(new Container { Handle = a, Style = style }, new Container { Handle = b, Style = style, MaxWidth = Length.None }), a, b);
            return Join(boxes, Colors(() => new Container { Style = style, BackgroundGradient = Gradient.None, BoxShadows = [] }, 5, 2, 5, 22));
        }),
        ("color-hides-a-lower-gradient", () => Colors(() => new Container { Style = new Style { BackgroundGradient = new LinearGradient(Red, Red) }, BackgroundColor = Blue, Width = 50, Height = 50 }, 5, 5)),
        ("based-on-in-any-order", () =>
        {
            Style source = new() { Width = 10, Height = 10 };
            Style before = new() { BasedOn = source, Width = 20 }, after = new() { Width = 20, BasedOn = source };
            source.Height = 99;
            return Join(N(before.Width!.Value.Magnitude), N(after.Width!.Value.Magnitude), N(before.Height!.Value.Magnitude));
        }),
        ("style-with-another", () =>
        {
            Style a = new() { Width = 10, Height = 10 }, both = a.With(new Style { Width = 20 }), same = a.With(null);
            return Join(N(both.Width!.Value.Magnitude), N(both.Height!.Value.Magnitude), N(a.Width!.Value.Magnitude), N(same.Width!.Value.Magnitude));
        }),
        ("style-none", () =>
        {
            ElementHandle a = new(), b = new(), c = new();
            var theme = new Theme { Button = new Style { Width = 50, Height = 20, Padding = 9 } };
            return Themed(theme, () => new Column(new Button { Handle = a }, new Button { Handle = b, Style = Style.None }, new Button { Handle = c, Style = new Style { BasedOn = Style.None, Width = 30, Height = 5 } }) { AlignItems = AlignItems.Start }, a, b, c);
        }),
        ("text-color-passes-down", () => Colors(() => new Container(new Container(Ink())) { Color = Red }, 5, 5)),
        ("background-stays", () => Colors(() => new Container(new Container { Width = 20, Height = 20, Position = PositionType.Absolute, Left = 200 }) { BackgroundColor = Red, Width = 100, Height = 100 }, 5, 5, 205, 5)),
        ("hover-press-and-focus", () =>
        {
            Style Fill(Color color) => new() { BackgroundColor = color };
            var button = new ElementHandle();
            var host = Show(() => new Button { Handle = button, Width = 100, Height = 50, BackgroundColor = Color.Black, HoverStyle = Fill(Red), ActiveStyle = Fill(Green), FocusStyle = Fill(Blue) });
            string At() => Pixel(host.Capture(), 50, 25);
            var idle = At();
            Move(host, 10, 10);
            var hover = At();
            Down(host, 10, 10);
            var press = At();
            Up(host, 10, 10);
            var clicked = At();
            Move(host, 300, 200);
            var left = At();
            Press(host, Key.Tab);
            return Join(idle, hover, press, clicked, left, At());
        }),
        ("disabled-uses-only-its-style", () =>
        {
            Style Fill(Color color) => new() { BackgroundColor = color };
            var host = Show(() => new Button { Width = 100, Height = 50, Disabled = true, BackgroundColor = Color.Black, HoverStyle = Fill(Red), DisabledStyle = Fill(Green) });
            Move(host, 10, 10);
            return Pixel(host.Capture(), 50, 25);
        }),
        ("hover-reaches-the-parents", () =>
        {
            var host = Show(() => new Container(new Button { Width = 20, Height = 20, HoverStyle = new Style { BackgroundColor = Green } }) { Width = 100, Height = 50, HoverStyle = new Style { BackgroundColor = Red } });
            Move(host, 5, 5);
            var picture = host.Capture();
            return Join(Pixel(picture, 5, 5), Pixel(picture, 50, 40));
        }),
        ("theme-scope", () =>
        {
            Theme red = new() { Color = Red }, green = new() { Color = Green };
            return Colors(() => new Container(
                Theme.Scope(red, () => new Container(Ink(), Theme.Scope(green, () => new Container(Ink(30))), Theme.Scope(null, () => new Container(Ink(60)))))) { Color = Blue }, 5, 5, 35, 5, 65, 5);
        }),
        ("theme-follows-light-and-dark", () =>
        {
            var host = Show(() => new Container(Ink()));
            host.Window!.Theme = new Theme { Color = Red, Dark = new Theme { Color = Green }, HighContrast = new Theme { Color = Blue } };
            string At() { host.RenderFrame(); return Pixel(host.Capture(), 5, 5); }
            var light = At();
            host.Window.ThemeMode = ThemeMode.Dark;
            var dark = At();
            host.Window.ThemeMode = ThemeMode.System;
            host.UpdatePreferences(new PlatformPreferences { Theme = SystemTheme.Dark });
            var system = At();
            host.UpdatePreferences(new PlatformPreferences { HighContrast = true });
            return Join(light, dark, system, At(), host.Window.Theme == host.Window.EffectiveTheme);
        }),
        ("theme-keys", () =>
        {
            ThemeKey<int> size = new("size", 4), empty = new();
            var theme = new Theme();
            var changed = theme.With(size, 9);
            return Join(theme.Get(size), changed.Get(size), theme.Has(size), changed.Has(size), theme.Get(size, 7), Error(() => theme.Get(empty)), size.Name, size.Default);
        }),
        ("theme-colors-and-metrics", () =>
        {
            var theme = new Theme().SetColor("ink", Red).SetMetric("gap", 3);
            var child = new Theme { BasedOn = theme };
            return Join(theme.GetColor("ink") == Red, theme.GetColor("none") is null, theme.GetColor("none", Green) == Green, theme.GetMetric("gap"), theme.GetMetric("none", 5), child.GetMetric("gap"));
        }),
        ("theme-read", () =>
        {
            var gap = new ThemeKey<int>("gap", 1);
            var host = Show(() => Theme.Scope(new Theme().With(gap, 5), () => new Text($"{Theme.Read()!.Get(gap)}")));
            return Join(Shown(host), Error(() => Theme.Read()));
        }),
        ("theme-based-on-another", () =>
        {
            ElementHandle a = new();
            var theme = new Theme { Button = new Style { Width = 40, Height = 10 }, Color = Red }.SetClass("tall", new Style { Height = 30 });
            var child = new Theme { Button = new Style { Width = 60 }, BasedOn = theme };
            return Join(Themed(child, () => new Row(new Button { Handle = a, Class = "tall" }) { AlignItems = AlignItems.Start }, a), child.Color == Red);
        }),
        ("theme-locks", () =>
        {
            var host = Show(() => new Container());
            var theme = new Theme();
            host.Window!.Theme = theme;
            return Join(Error(() => theme.Color = Red), Error(() => theme.SetColor("a", Red)));
        }),
        ("window-colors", () =>
        {
            var host = Show(() => new Container(Ink()));
            string At() { host.RenderFrame(); var picture = host.Capture(); return Join(Pixel(picture, 5, 5), Pixel(picture, 100, 100)); }
            var start = At();
            host.Window!.SetColors(Red, Green);
            var set = At();
            host.Window.Background = Blue;
            return Join(start, set, At());
        }),
        ("fixed-direction", () => Join(Error(() => Show(() => new Row { Style = new Style { FlexDirection = FlexDirection.Column } })), Error(() => Show(() => new Column { HoverStyle = new Style { FlexDirection = FlexDirection.Row } })))),
        ("members-a-kind-cannot-use", () => Join(Error(() => Show(() => new Shape { Style = new Style { BackgroundColor = Red } })), Error(() => Show(() => new Shape { Style = new Style { BorderRadius = 5 } })), Error(() => Show(() => new Text("a") { Style = new Style { ImageFit = ContentFit.Cover } })))),
        ("numbers-out-of-range", () => Join(
            new Container { Opacity = 2 }.Opacity, new Container { Opacity = -1 }.Opacity, Error(() => new Container { BackdropBlur = 900 }),
            Error(() => new Container { FlexGrow = -1 }), Error(() => new Container { Width = double.NaN }), Error(() => new Container { AspectRatio = 0 }), Error(() => new Container { FontWeight = 0 }))),
        ("units-out-of-place", () => Join(
            Error(() => new Container { FontSize = Length.Percent(50) }), Error(() => new Container { BorderWidth = Length.Em(1) }), Error(() => new Container { OutlineOffset = Length.Vw(1) }),
            Error(() => new Container { LetterSpacing = Length.Rem(1) }), Error(() => new Container { Padding = Length.Auto }), Error(() => new Container { Margin = Length.Auto }), Error(() => new Container { BorderRadius = Length.Percent(50) }))),
    ];
}

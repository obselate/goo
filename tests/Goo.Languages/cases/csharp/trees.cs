using Goo;
using static Kit;

static class Trees
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Blue = Color.Rgb(0, 0, 255);

    private static ElementHandle[] Handles(int count) => [.. Enumerable.Range(0, count).Select(_ => new ElementHandle())];
    private static string Moved(ElementHandle[] boxes) => string.Join(" ", boxes.Select(box => box.IsMounted ? N(box.BorderBox.Y) : "-"));

    // Shows the rows of each step in one window and lists the place of every row.
    private static string Steps(params string[] steps)
    {
        var step = 0;
        var boxes = "abcdef".ToDictionary(c => c, _ => new ElementHandle());
        var starts = new List<string>();
        var page = new Page(() => new Column([.. steps[step].Select(c => Cell.Mount(() => new Named(c, boxes[c], starts), $"{c}"))]));
        var host = Show(page);
        var log = "";
        for (; step < steps.Length; page.Redraw(), host.RenderFrame())
        {
            log += string.Concat(boxes.Where(b => b.Value.IsMounted).OrderBy(b => b.Value.BorderBox.Y).Select(b => b.Key)) + " ";
            if (++step == steps.Length) break;
        }
        return log + string.Concat(starts);
    }

    private sealed class Named(char name, ElementHandle box, List<string> starts) : Cell
    {
        protected override void Mounted() => starts.Add($"{name}");
        protected override Blob Build() => new Container { Handle = box, Height = 10 };
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("children-can-be-edited", () =>
        {
            Blob a = new Text("a"), b = new Text("b"), c = new Text("c"), d = new Text("d");
            var children = new Column(a, b).Children;
            children.Insert(1, c);
            children.Add(d);
            var order = string.Concat(children.Select(child => ((Text)child).Content));
            var removed = Join(children.Remove(a), children.Remove(a), children.IndexOf(d), children.Contains(b));
            children.RemoveAt(0);
            children[0] = a;
            var copy = new Blob[3];
            children.CopyTo(copy, 1);
            var errors = Join(Error(() => children.Insert(9, a)), Error(() => children.RemoveAt(-1)), Error(() => children[5] = a), Error(() => children.Add(null!)));
            var kept = string.Concat(copy.Select(child => (child as Text)?.Content ?? "-"));
            children.Clear();
            return Join(order, removed, kept, children.Count, children.IsReadOnly, errors);
        }),
        ("children-without-a-list", () => Join(new Container((Blob[])null!).Children.Count, new Button((Blob[])null!).Children.Count, new Row((Blob[])null!).Children.Count, new Text((TextSpan[])null!).Content)),
        ("rows-that-move", () => Steps("abcd", "dcba", "bdac", "ab", "fab", "faeb", "")),
        ("rows-that-move-to-the-end", () => Steps("abcdef", "bcdefa", "fabcde", "abcdef")),
        ("rows-replaced-in-the-middle", () => Steps("abc", "adc", "aec", "a", "abc")),
        ("fixed-list-gap", () =>
        {
            ElementHandle list = new(), third = new(), sideways = new(), second = new();
            var host = Show(() => new Column(
                new Virtual(100, 20, i => new Container { Handle = i == 3 ? third : null }) { Handle = list, Height = 100, RowGap = 5 },
                new Virtual(100, _ => 20, i => new Container { Handle = i == 2 ? second : null }, LayoutAxis.Horizontal) { Handle = sideways, Height = 50, ColumnGap = 7 }));
            var places = Join(N(third.BorderBox.Y), N(list.ScrollRange.Y), N(second.BorderBox.X), N(sideways.ScrollRange.X));
            list.JumpTo(null, 1000);
            host.RenderFrame();
            return Join(places, third.IsMounted, list.ScrollToItem("50", ScrollAlignment.Start, false), N(list.ScrollOffset.Y));
        }),
        ("fixed-list-that-shrinks", () =>
        {
            var count = new State<int>(100);
            var list = new ElementHandle();
            var host = Show(() => new Virtual(count.Value, i => 10 + i % 3, i => new Text($"{i}")) { Handle = list, Height = 100 });
            list.JumpTo(null, 900);
            host.RenderFrame();
            var before = N(list.ScrollOffset.Y);
            count.Value = 5;
            Frames(host, 2);
            var few = N(list.ScrollOffset.Y);
            count.Value = 0;
            Frames(host, 2);
            return Join(before, few, N(list.ScrollRange.Y), host.Find(AccessibilityRole.Text) is null);
        }),
        ("list-inside-a-scope", () =>
        {
            var name = new Context<string>("none");
            var value = new State<string>("a");
            var host = Show(() => name.Scope(value.Value, () => new Virtual(1, 20, i => Cell.Mount(() => new Scope(name))) { Flex = 1 }));
            var before = Shown(host);
            value.Value = "b";
            Frames(host, 2);
            return Join(before, Shown(host));
        }),
        ("same-blob-in-a-new-scope", () =>
        {
            var name = new Context<string>("none");
            var value = new State<string>("a");
            var still = new Column(new Container(Cell.Mount(() => new Scope(name))));
            var host = Show(() => name.Scope(value.Value, () => still));
            var before = Shown(host);
            value.Value = "b";
            Frames(host, 2);
            return Join(before, Shown(host));
        }),
        ("sized-in-a-new-scope", () =>
        {
            var name = new Context<string>("none");
            var value = new State<string>("a");
            var builds = 0;
            var host = Show(() => name.Scope(value.Value, () => new Sized(size => { builds++; return Cell.Mount(() => new Scope(name)); }) { Flex = 1 }));
            var before = Shown(host);
            value.Value = "b";
            Frames(host, 2);
            host.Resize(300, 200, 300, 200);
            Frames(host, 2);
            return Join(before, Shown(host), builds > 1, Error(() => Sized.Create((Func<LayoutSize, string>)null!, _ => new Container())), Error(() => Sized.Create(_ => 1, null!)));
        }),
        ("gpu-surface-values", () =>
        {
            var surface = new GpuSurface { Fit = ContentFit.Cover, PixelsPerUnit = 2, Sampling = GpuSurfaceSampling.Nearest, Fallback = new Text("no picture") };
            return Join(surface.Fit, surface.PixelsPerUnit, surface.Sampling, surface.Session is null, Shown(Show(() => surface)), Error(() => new GpuSurface { PixelsPerUnit = 0 }), Error(() => new GpuSurface { PixelsPerUnit = double.NaN }),
                Error(() => new GpuSurface { Fit = (ContentFit)99 }), Error(() => new GpuSurface { Sampling = (GpuSurfaceSampling)99 }), Error(() => new GpuSurface(null, (ContentFit)99)));
        }),
        ("enum-out-of-range", () => Join(Error(() => new Svg { Fit = (ContentFit)99 }), Error(() => new Image { Fit = (ContentFit)99 }), Error(() => new Shape { Fit = (ContentFit)99 }), Error(() => new Container { Direction = (Direction)99 }))),
        ("dock-on-each-side", () => { var boxes = Handles(6); return Boxes(() => new Container(
            Dock.Top(new Container { Handle = boxes[0], Height = 10 }), Dock.Bottom(new Container { Handle = boxes[1], Height = 20 }), Dock.Left(new Container { Handle = boxes[2], Width = 30 }), Dock.Right(new Container { Handle = boxes[3], Width = 40 }),
            Dock.Top(new Container { Handle = boxes[4], Height = 99, Display = Display.None }), new Container { Handle = boxes[5] }) { Width = 200, Height = 100, Padding = 5, Layout = new Dock(true) }, boxes); }),
        ("dock-with-its-own-size", () => { var boxes = Handles(3); return Boxes(() => new Container(new Container(Dock.Left(new Container { Handle = boxes[0], Width = 30, Height = 20 }), Dock.Top(new Container { Handle = boxes[1], Width = 50, Height = 15 })) { Handle = boxes[2], Layout = new Dock(false) }) { AlignItems = AlignItems.Start }, boxes); }),
        ("baseline-of-fields", () => { var boxes = Handles(3); Show(() => new Row(new Text("Ag") { Handle = boxes[0], FontFamily = "Test", FontSize = 40 }, new TextEntry { Handle = boxes[1], DefaultValue = "Ag", FontFamily = "Test", FontSize = 20, Width = 50 }, new TextEditor(new TextEditorController("Ag")) { Handle = boxes[2], FontFamily = "Test", FontSize = 20, Width = 50, Height = 60 }) { AlignItems = AlignItems.Baseline }); return Join(boxes[1].BorderBox.Y > boxes[0].BorderBox.Y, N(boxes[1].BorderBox.Y - boxes[2].BorderBox.Y)); }),
        ("wrap-with-a-placed-child", () => { var boxes = Handles(4); return Boxes(() => new Row(new Container { Handle = boxes[0], Width = 40, Height = 10 }, new Container { Handle = boxes[1], Position = PositionType.Absolute, Right = 0, Bottom = 0, Width = 5, Height = 5 }, new Container { Handle = boxes[2], Width = 40, Height = 20 }, new Container { Handle = boxes[3], Width = 40, Height = 10 }) { Width = 100, Height = 60, FlexWrap = FlexWrap.Wrap, AlignContent = AlignContent.Start }, boxes); }),
        ("scroll-area-of-placed-children", () => { var box = new ElementHandle(); Show(() => new Container(new Container { Position = PositionType.Absolute, Left = 300, Top = 200, Width = 50, Height = 50 }, new Container { Position = PositionType.Absolute, Left = -50, Top = 10, Width = 10, Height = 10 }) { Handle = box, Width = 100, Height = 100, Overflow = Overflow.Scroll }); return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y)); }),
        ("scroll-area-with-end-padding", () => { var box = new ElementHandle(); Show(() => new Container(new Container { Width = 300, Height = 300, FlexShrink = 0 }) { Handle = box, Width = 100, Height = 100, Padding = 20, Overflow = Overflow.Scroll }); return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y)); }),
        ("scroll-area-with-end-margin", () => { var box = new ElementHandle(); Show(() => new Container(new Container { Width = 300, Height = 300, FlexShrink = 0, Margin = 10 }) { Handle = box, Width = 100, Height = 100, Overflow = Overflow.Scroll }); return Join(N(box.ScrollRange.X), N(box.ScrollRange.Y)); }),
        ("scroll-into-view-of-two-areas", () =>
        {
            ElementHandle outer = new(), inner = new(), row = new();
            var host = Show(() => new Container(new Container { Height = 200, FlexShrink = 0 }, new Container(new Container { Height = 150, FlexShrink = 0 }, new Container { Handle = row, Height = 20, FlexShrink = 0 }, new Container { Height = 150, FlexShrink = 0 }) { Handle = inner, Height = 80, FlexShrink = 0, Overflow = Overflow.Scroll }, new Container { Height = 300, FlexShrink = 0 }) { Handle = outer, Height = 100, Overflow = Overflow.Scroll });
            var asked = row.ScrollIntoView();
            Frames(host, 60);
            return Join(asked, N(outer.ScrollOffset.Y), N(inner.ScrollOffset.Y), row.ScrollIntoView());
        }),
        ("grid-too-narrow", () => { var boxes = Handles(3); return Boxes(() => new Container([.. boxes.Select((box, i) => new Container(new Container { Width = 40 + i * 30, Height = 5 }) { Handle = box })]) { Width = 120, Layout = new Grid([GridTrack.Auto(), GridTrack.Auto(), GridTrack.Fr()]) }, boxes); }),
        ("grid-child-over-open-tracks", () => { var boxes = Handles(3); return Boxes(() => new Container(new Container(Grid.Place(new Container { Handle = boxes[0], Width = 100, Height = 5 }, columnSpan: 2), new Container { Handle = boxes[1], Width = 10, Height = 5 }, new Container { Handle = boxes[2], Height = 5 }) { Layout = new Grid([GridTrack.Auto(), GridTrack.Fr()]) }) { AlignItems = AlignItems.Start }, boxes); }),
        ("placement-that-is-removed", () =>
        {
            var placed = new State<bool>(true);
            var box = new ElementHandle();
            Blob Child() { var child = new Container { Handle = box, Width = 10, Height = 10 }; return placed.Value ? Grid.Place(child, column: 1, row: 1) : child; }
            var host = Show(() => new Container(Child()) { Width = 100, Layout = new Grid([GridTrack.Fixed(50), GridTrack.Fixed(50)]) { AutoRows = GridTrack.Fixed(20) } });
            var before = Box(box);
            placed.Value = false;
            Frames(host, 2);
            return Join(before, Box(box));
        }),
        ("overlay-right-to-left", () => { var boxes = Handles(2); return Boxes(() => new Container(Overlay.Place(new Container { Handle = boxes[0], Width = 20, Height = 10 }, LayoutAlign.Start), Overlay.Place(new Container { Handle = boxes[1], Width = 20, Height = 10 }, LayoutAlign.End)) { Width = 100, Height = 50, Direction = Direction.RightToLeft, Layout = Overlay.Default }, boxes); }),
        ("overlay-while-it-grows", () =>
        {
            var wide = new State<bool>(false);
            ElementHandle left = new(), right = new();
            Blob Side(ElementHandle box, Direction direction) => new Container(Overlay.Place(new Container { Handle = box, Width = 20, Height = 10 }, LayoutAlign.End, LayoutAlign.End)) { Width = wide.Value ? 200 : 100, Height = 50, Direction = direction, Layout = Overlay.Default, LayoutTransition = new LayoutTransition(TimeSpan.FromMilliseconds(500), Easing.Linear) };
            var host = Show(() => new Column(Side(left, Direction.LeftToRight), Side(right, Direction.RightToLeft)));
            wide.Value = true;
            Frames(host, 15);
            var half = Join(left.BorderBox.X is > 90 and < 170, N(right.BorderBox.X));
            Frames(host, 60);
            return Join(half, Box(left), Box(right));
        }),
        ("modal-menu", () =>
        {
            var log = new List<string>();
            ElementHandle below = new(), first = new(), second = new();
            var open = new State<bool>(true);
            var host = Show(() => new Container(new Button { Handle = below, Width = 50, Height = 50, OnClick = () => log.Add("below") },
                open.Value ? new Portal(new Button { Handle = first, Width = 20, Height = 20 }, new Button { Handle = second, Width = 20, Height = 20 }) { Placement = PortalPlacement.Bottom, FocusScope = new FocusScopeOptions(true), OnDismiss = reason => log.Add($"{reason}") } : new Container()));
            Frames(host, 2);
            var start = Join(first.IsFocused, below.Focus());
            Press(host, Key.Tab);
            Press(host, Key.Tab);
            Press(host, Key.Tab);
            start = Join(start, second.IsFocused);
            Click(host, 10, 10);
            Press(host, Key.Escape);
            open.Value = false;
            Frames(host, 2);
            return Join(start, string.Join(",", log), first.IsMounted);
        }),
        ("focus-comes-back-after-a-menu", () =>
        {
            ElementHandle field = new(), inside = new();
            var open = new State<bool>(false);
            var host = Show(() => new Column(new TextEntry { Handle = field }, new Button(), open.Value ? new Portal(new Button { Handle = inside }) { FocusScope = new FocusScopeOptions(true, true, inside) } : new Container()));
            field.Focus();
            host.RenderFrame();
            open.Value = true;
            Frames(host, 2);
            var moved = inside.IsFocused;
            open.Value = false;
            Frames(host, 2);
            return Join(moved, field.IsFocused);
        }),
        ("three-buttons-in-order", () =>
        {
            var boxes = Handles(3);
            var host = Show(() => new Column([.. boxes.Select(box => new Button { Handle = box, Height = 20 })]));
            int At() => Array.FindIndex(boxes, box => box.IsFocused);
            Press(host, Key.Tab);
            var log = $"{At()}";
            Press(host, Key.Tab, KeyModifiers.Shift);
            log += At();
            Press(host, Key.Tab, KeyModifiers.Shift);
            log += At();
            host.Window!.Input.MoveFocus(false);
            host.RenderFrame();
            return log + At();
        }),
        ("animated-value-after-a-rebuild", () =>
        {
            var text = new State<int>(0);
            Anim<double>? fade = null;
            var box = new ElementHandle();
            var page = new Page(() => new Container(new Container { Width = 50, Height = 50, BackgroundColor = Red, Animated = new AnimatedStyle { Opacity = fade } }, new Text($"{text.Value}")) { BackgroundColor = Color.White });
            fade = page.Move(1.0);
            var host = Show(page, 100, 100);
            fade.To(0, Motion.Tween(TimeSpan.FromMilliseconds(100), Easing.Linear));
            Frames(host, 3);
            text.Value = 1;
            Frames(host, 20);
            return Join(N(fade.Value), Pixel(host.Capture(), 25, 25));
        }),
        ("style-that-is-shared", () =>
        {
            var shared = new Style { BackgroundColor = Red, HoverStyle = new Style { BackgroundColor = Blue } };
            var based = new Style { BasedOn = shared, Width = 20 };
            ElementHandle a = new(), b = new();
            var host = Show(() => new Row(new Container { Handle = a, Style = shared, Width = 50, Height = 50 }, new Container { Handle = b, Style = based, Height = 50 }));
            Move(host, 10, 10);
            var picture = host.Capture();
            return Join(Pixel(picture, 10, 10), Pixel(picture, 60, 10), Box(b), shared.With(new Style { Width = 9 }).Width);
        }),
        ("edges-as-a-key", () => { Edges<Color> a = new(Red) { Top = Blue }, b = new(Red) { Top = Blue }; return Join(a == b, a.GetHashCode() == b.GetHashCode(), a.Equals(new Edges<Color>(Red)), new Edges<Color> { Left = Red }.GetHashCode() == new Edges<Color> { Right = Red }.GetHashCode()); }),
    ];

    private sealed class Scope(Context<string> name) : Cell
    {
        protected override Blob Build() => new Text(name.Read());
    }
}

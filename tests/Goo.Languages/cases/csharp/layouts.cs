using Goo;
using static Kit;

static class Layouts
{
    private static ElementHandle[] Handles(int count) => [.. Enumerable.Range(0, count).Select(_ => new ElementHandle())];

    private static Container Block(ElementHandle handle, double width, double height) => new() { Handle = handle, Width = width, Height = height, FlexShrink = 0 };

    // Three boxes of 20, 30 and 40 units in a row of 200 units.
    private static string Row(Action<Row> change)
    {
        var boxes = Handles(3);
        return Boxes(() =>
        {
            var row = new Row(Block(boxes[0], 20, 10), Block(boxes[1], 30, 20), Block(boxes[2], 40, 30)) { Width = 200, Height = 60 };
            change(row);
            return row;
        }, boxes);
    }

    // The size of a box with a width that is not in layout units, in a parent of 200 units.
    private static string Width(Length width)
    {
        var box = new ElementHandle();
        Show(() => new Container(new Container { Width = 200, FontSize = 20, Children = [new Container(new Container { Width = 50, Height = 10 }, new Container { Width = 30, Height = 10 }) { Handle = box, Width = width, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, AlignSelf = AlignSelf.Start }] }));
        return N(box.BorderBox.Width);
    }

    private static string Laid(LayoutAlgorithm layout, int count, Func<Blob, int, Blob>? place = null, double width = 200, double height = 100, bool sized = false)
    {
        var boxes = Handles(count);
        return Boxes(() => new Container([.. boxes.Select((box, i) =>
        {
            var child = sized ? new Container { Handle = box, MinWidth = 10, MinHeight = 10 } : Block(box, 20, 10);
            return place is null ? child : place(child, i);
        })]) { Width = width, Height = height, Layout = layout }, boxes);
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("row-and-column", () =>
        {
            var boxes = Handles(4);
            return Boxes(() => new Column(new Row(Block(boxes[0], 20, 10), Block(boxes[1], 20, 10)), Block(boxes[2], 20, 10), Block(boxes[3], 20, 10)), boxes);
        }),
        ("container-is-a-column", () => { var boxes = Handles(2); return Boxes(() => new Container(Block(boxes[0], 20, 10), Block(boxes[1], 20, 10)), boxes); }),
        ("justify-start", () => Row(row => row.JustifyContent = JustifyContent.Start)),
        ("justify-center", () => Row(row => row.JustifyContent = JustifyContent.Center)),
        ("justify-end", () => Row(row => row.JustifyContent = JustifyContent.End)),
        ("justify-between", () => Row(row => row.JustifyContent = JustifyContent.SpaceBetween)),
        ("justify-around", () => Row(row => row.JustifyContent = JustifyContent.SpaceAround)),
        ("justify-evenly", () => Row(row => row.JustifyContent = JustifyContent.SpaceEvenly)),
        ("align-start", () => Row(row => row.AlignItems = AlignItems.Start)),
        ("align-center", () => Row(row => row.AlignItems = AlignItems.Center)),
        ("align-end", () => Row(row => row.AlignItems = AlignItems.End)),
        ("align-stretch", () => { var box = new ElementHandle(); return Boxes(() => new Row(new Container { Handle = box, Width = 10 }) { Height = 50 }, box); }),
        ("align-self", () =>
        {
            var boxes = Handles(4);
            return Boxes(() => new Row(
                new Container { Handle = boxes[0], Width = 10, Height = 10, AlignSelf = AlignSelf.Start }, new Container { Handle = boxes[1], Width = 10, Height = 10, AlignSelf = AlignSelf.Center },
                new Container { Handle = boxes[2], Width = 10, Height = 10, AlignSelf = AlignSelf.End }, new Container { Handle = boxes[3], Width = 10, AlignSelf = AlignSelf.Stretch }) { Height = 50, AlignItems = AlignItems.End }, boxes);
        }),
        ("align-baseline", () =>
        {
            var boxes = Handles(2);
            Show(() => new Row(new Text("a") { Handle = boxes[0], FontFamily = "Test", FontSize = 10 }, new Text("a") { Handle = boxes[1], FontFamily = "Test", FontSize = 40 }) { AlignItems = AlignItems.Baseline });
            return Join(boxes[0].BorderBox.Y > 5, N(boxes[1].BorderBox.Y));
        }),
        ("grow", () =>
        {
            var boxes = Handles(3);
            return Boxes(() => new Row(new Container { Handle = boxes[0], FlexGrow = 1 }, new Container { Handle = boxes[1], FlexGrow = 3 }, new Container { Handle = boxes[2], Width = 40 }) { Width = 200, Height = 10 }, boxes);
        }),
        ("shrink", () =>
        {
            var boxes = Handles(3);
            return Boxes(() => new Row(new Container { Handle = boxes[0], Width = 200 }, new Container { Handle = boxes[1], Width = 200, FlexShrink = 3 }, new Container { Handle = boxes[2], Width = 50, FlexShrink = 0 }) { Width = 250, Height = 10 }, boxes);
        }),
        ("basis", () => { var boxes = Handles(2); return Boxes(() => new Row(new Container { Handle = boxes[0], FlexBasis = 50, Width = 10 }, new Container { Handle = boxes[1], FlexBasis = Length.Percent(25) }) { Width = 200, Height = 10 }, boxes); }),
        ("flex", () => { var boxes = Handles(2); return Boxes(() => new Row(new Container { Handle = boxes[0], Flex = 1, Width = 100 }, new Container { Handle = boxes[1], Flex = 2 }) { Width = 300, Height = 10 }, boxes); }),
        ("limits-while-flexing", () =>
        {
            var boxes = Handles(3);
            return Boxes(() => new Row(new Container { Handle = boxes[0], Flex = 1, MaxWidth = 30 }, new Container { Handle = boxes[1], Flex = 1, MinWidth = 150 }, new Container { Handle = boxes[2], Flex = 1 }) { Width = 300, Height = 10 }, boxes);
        }),
        ("content-does-not-shrink", () => { var box = new ElementHandle(); return Boxes(() => new Row(new Container(new Container { Width = 80, FlexShrink = 0 }) { Handle = box, Flex = 1 }) { Width = 50, Height = 10 }, box); }),
        ("wrap", () =>
        {
            var boxes = Handles(3);
            return Boxes(() => new Row([.. boxes.Select(box => Block(box, 80, 10))]) { Width = 200, FlexWrap = FlexWrap.Wrap, RowGap = 5, ColumnGap = 10 }, boxes);
        }),
        ("wrap-reverse", () => { var boxes = Handles(3); return Boxes(() => new Row([.. boxes.Select(box => Block(box, 80, 10))]) { Width = 200, Height = 20, FlexWrap = FlexWrap.WrapReverse }, boxes); }),
        ("align-the-lines", () => string.Join(" ", new[] { AlignContent.Start, AlignContent.Center, AlignContent.End, AlignContent.SpaceBetween, AlignContent.SpaceAround, AlignContent.Stretch }.Select(align =>
        {
            var boxes = Handles(2);
            Show(() => new Row([.. boxes.Select(box => Block(box, 80, 10))]) { Width = 100, Height = 100, FlexWrap = FlexWrap.Wrap, AlignContent = align });
            return $"{N(boxes[0].BorderBox.Y)},{N(boxes[1].BorderBox.Y)}";
        }))),
        ("reverse-directions", () =>
        {
            var boxes = Handles(4);
            return Boxes(() => new Column(
                new Container(Block(boxes[0], 20, 10), Block(boxes[1], 30, 10)) { FlexDirection = FlexDirection.RowReverse, Width = 100, Height = 10 },
                new Container(Block(boxes[2], 20, 10), Block(boxes[3], 30, 10)) { FlexDirection = FlexDirection.ColumnReverse, Width = 100, Height = 50 }), boxes);
        }),
        ("gap-before-row-and-column-gap", () => Row(row => { row.Gap = 5; row.ColumnGap = 9; row.AlignItems = AlignItems.Start; })),
        ("gap-in-percent", () => Row(row => { row.Gap = Length.Percent(10); row.AlignItems = AlignItems.Start; })),
        ("right-to-left", () => Row(row => { row.Direction = Direction.RightToLeft; row.AlignItems = AlignItems.Start; })),
        ("start-and-end-spacing", () =>
        {
            var boxes = Handles(2);
            Blob Make(ElementHandle box, Direction direction) => new Container(new Container { Handle = box, Height = 10, MarginStart = 5, MarginEnd = 7 }) { Width = 100, PaddingStart = 10, PaddingEnd = 20, Direction = direction };
            return Boxes(() => new Column(Make(boxes[0], Direction.LeftToRight), Make(boxes[1], Direction.RightToLeft)), boxes);
        }),
        ("padding-border-and-content", () =>
        {
            var box = new ElementHandle();
            Show(() => new Container { Handle = box, Width = 100, Height = 50, Padding = new Edges(1, 2, 3, 4), BorderWidth = new Edges(5, 6, 7, 8), AlignSelf = AlignSelf.Start });
            var content = box.ContentBox;
            return Join(Box(box), $"{N(content.X)},{N(content.Y)},{N(content.Width)},{N(content.Height)}");
        }),
        ("margin", () => { var box = new ElementHandle(); return Boxes(() => new Container(new Container { Handle = box, Margin = new Edges(1, 2, 3, 4), Height = 10 }, new Container { Height = 1 }) { Width = 100 }, box); }),
        ("negative-margin", () => { var boxes = Handles(2); return Boxes(() => new Column(new Container { Handle = boxes[0], Height = 20 }, new Container { Handle = boxes[1], Height = 20, Margin = new Edges(-5, 0, 0, -3) }) { Width = 100 }, boxes); }),
        ("percent-of-the-parent", () => { var box = new ElementHandle(); return Boxes(() => new Container(new Container { Handle = box, Width = Length.Percent(50), Height = Length.Percent(25), Padding = Length.Percent(10) }) { Width = 200, Height = 100 }, box); }),
        ("percent-of-an-open-parent", () => { var box = new ElementHandle(); return Boxes(() => new Container(new Container(new Container { Handle = box, Height = Length.Percent(50), MinHeight = 7 }) { FlexShrink = 0 }) { Width = 100, Height = 80 }, box); }),
        ("units-of-the-window", () => Join(Width(Length.Vw(10)), Width(Length.Vh(10)), Width(Length.Vmin(10)), Width(Length.Vmax(10)))),
        ("units-of-the-font", () => Join(Width(Length.Em(2)), Width(Length.Rem(2)))),
        ("widths-from-the-content", () => Join(Width(Length.MinContent), Width(Length.MaxContent), Width(Length.FitContent(60)), Width(Length.FitContent(500)), Width(Length.Auto))),
        ("least-beats-most", () => { var box = new ElementHandle(); return Boxes(() => new Container { Handle = box, Width = 50, MinWidth = 80, MaxWidth = 60, Height = 100, MaxHeight = 40, AlignSelf = AlignSelf.Start }, box); }),
        ("ratio", () =>
        {
            var boxes = Handles(3);
            return Boxes(() => new Column(new Container { Handle = boxes[0], Width = 100, AspectRatio = 2 }, new Container { Handle = boxes[1], Height = 30, AspectRatio = 2 }, new Container { Handle = boxes[2], Width = 100, AspectRatio = 2, MaxHeight = 20 }) { AlignItems = AlignItems.Start }, boxes);
        }),
        ("absolute-edges", () =>
        {
            var boxes = Handles(4);
            Container At(int i, Action<Container> change)
            {
                var box = new Container { Handle = boxes[i], Position = PositionType.Absolute };
                change(box);
                return box;
            }
            return Boxes(() => new Container(
                At(0, b => { b.Left = 10; b.Top = 5; b.Width = 20; b.Height = 10; }), At(1, b => { b.Right = 10; b.Bottom = 5; b.Width = 20; b.Height = 10; }),
                At(2, b => b.Inset = 8), At(3, b => { b.Inset = Length.Percent(10); b.Right = 0; })) { Width = 200, Height = 100, Padding = 3 }, boxes);
        }),
        ("absolute-without-edges", () => { var box = new ElementHandle(); return Boxes(() => new Container(new Container { Height = 10 }, new Container { Handle = box, Position = PositionType.Absolute, Width = 5, Height = 5 }) { Width = 50, Height = 50, Padding = 3, JustifyContent = JustifyContent.Center }, box); }),
        ("absolute-skips-static-parents", () =>
        {
            var boxes = Handles(2);
            Blob Make(ElementHandle box, PositionType position) => new Container(new Container(new Container { Handle = box, Position = PositionType.Absolute, Left = 0, Top = 0, Width = 5, Height = 5 }) { Width = 50, Height = 20, Margin = 10, Position = position }) { Position = PositionType.Relative, Height = 40 };
            return Boxes(() => new Column(Make(boxes[0], PositionType.Relative), Make(boxes[1], PositionType.Static)), boxes);
        }),
        ("relative-offset", () => { var boxes = Handles(2); return Boxes(() => new Column(new Container { Handle = boxes[0], Position = PositionType.Relative, Left = 5, Top = 6, Width = 10, Height = 10 }, Block(boxes[1], 10, 10)), boxes); }),
        ("display-none", () =>
        {
            var boxes = Handles(3);
            Show(() => new Row(Block(boxes[0], 10, 10), new Container { Handle = boxes[1], Width = 10, Height = 10, Display = Display.None }, Block(boxes[2], 10, 10)) { Gap = 5 });
            return Join(Box(boxes[2]), boxes[1].IsMounted, Box(boxes[1]));
        }),
        ("visibility-hidden", () => { var boxes = Handles(2); return Boxes(() => new Row(new Container { Handle = boxes[0], Width = 10, Height = 10, Visibility = Visibility.Hidden }, Block(boxes[1], 10, 10)), boxes); }),
        ("transform-keeps-the-layout", () =>
        {
            var boxes = Handles(2);
            Show(() => new Column(new Container { Handle = boxes[0], Width = 20, Height = 20, Transform = new Transform(Length.Percent(50), 5, 0, 2) }, Block(boxes[1], 10, 10)) { AlignItems = AlignItems.Start });
            var raw = boxes[0].RawBorderBox;
            return Join(Box(boxes[0]), $"{N(raw.X)},{N(raw.Y)},{N(raw.Width)},{N(raw.Height)}", Box(boxes[1]));
        }),
        ("size-changes-with-the-window", () =>
        {
            var box = new ElementHandle();
            var host = Show(() => new Container { Handle = box, Flex = 1 });
            var before = Box(box);
            host.Resize(200, 100, 200, 100);
            host.RenderFrame();
            return Join(before, Box(box));
        }),
        ("scale-of-the-window", () =>
        {
            var box = new ElementHandle();
            var host = Show(new Page(() => new Container { Handle = box, Width = Length.Percent(50), Height = 10.3 }), 200, 100, 2);
            var picture = host.Capture();
            var before = Box(box);
            host.Window!.UiScale = 2;
            host.RenderFrame();
            return Join(before, picture.Width, picture.Height, Box(box));
        }),
        ("grid-fixed-and-shared", () => Laid(new Grid(GridTrack.Fixed(50), GridTrack.Fr(), GridTrack.Fr(2)), 4, sized: true)),
        ("grid-content-tracks", () => Laid(new Grid(GridTrack.Auto(), GridTrack.MinContent(), GridTrack.MaxContent(30), GridTrack.Fr()), 4, sized: true)),
        ("grid-rows-and-gap", () =>
        {
            var boxes = Handles(4);
            return Boxes(() => new Container([.. boxes.Select(box => new Container { Handle = box })]) { Width = 210, Height = 100, ColumnGap = 10, RowGap = 4, Layout = new Grid([GridTrack.Fr(), GridTrack.Fr()], [GridTrack.Fixed(20), GridTrack.Fr()]) }, boxes);
        }),
        ("grid-places", () => Laid(new Grid(GridTrack.Repeat(3, GridTrack.Fixed(30))) { AutoRows = GridTrack.Fixed(20) }, 4, (child, i) => i switch { 0 => Grid.Place(child, column: 2, row: 1), 1 => Grid.Span(child, columns: 2), 2 => Grid.Span(child, rows: 2), _ => child }, sized: true)),
        ("grid-aligns", () => Laid(new Grid(GridTrack.Fixed(60)) { AutoRows = GridTrack.Fixed(30), HorizontalAlign = LayoutAlign.Center, VerticalAlign = LayoutAlign.End }, 2, (child, i) => i == 0 ? child : Grid.Align(child, LayoutAlign.End, LayoutAlign.Start))),
        ("grid-by-columns", () => Laid(new Grid { Rows = [GridTrack.Fixed(20), GridTrack.Fixed(20)], AutoColumns = GridTrack.Fixed(30), Flow = GridFlow.Column }, 3, sized: true)),
        ("grid-dense", () =>
        {
            Blob Place(Blob child, int i) => i == 1 ? Grid.Span(child, columns: 2) : child;
            Grid Make(bool dense) => new(GridTrack.Repeat(2, GridTrack.Fixed(20))) { AutoRows = GridTrack.Fixed(10), Dense = dense };
            return Join(Laid(Make(false), 3, Place, sized: true), "|", Laid(Make(true), 3, Place, sized: true));
        }),
        ("grid-as-many-as-fit", () => Join(Laid(Grid.AutoFill(60), 2, sized: true), "|", Laid(Grid.AutoFit(60), 2, sized: true))),
        ("grid-hidden-child", () =>
        {
            var boxes = Handles(2);
            return Boxes(() => new Container(new Container { Display = Display.None }, new Container { Handle = boxes[0], Height = 5 }, new Container { Handle = boxes[1], Height = 5 }) { Width = 100, Layout = new Grid(GridTrack.Fr(), GridTrack.Fr()) }, boxes);
        }),
        ("grid-right-to-left", () => { var boxes = Handles(2); return Boxes(() => new Container([.. boxes.Select(box => new Container { Handle = box, Height = 5 })]) { Width = 100, Direction = Direction.RightToLeft, Layout = new Grid(GridTrack.Fixed(20), GridTrack.Fixed(30)) }, boxes); }),
        ("dock-edges", () => Laid(Dock.Default, 5, (child, i) => i switch { 0 => Dock.Top(child), 1 => Dock.Left(child), 2 => Dock.Right(child), 3 => Dock.Bottom(child), _ => child }, sized: true)),
        ("dock-keeps-the-last-size", () => Laid(new Dock(lastChildFill: false), 2, (child, i) => i == 0 ? Dock.Start(child) : Dock.Place(child, DockEdge.End), sized: true)),
        ("dock-right-to-left", () =>
        {
            var boxes = Handles(2);
            return Boxes(() => new Container(Dock.Start(new Container { Handle = boxes[0], Width = 20 }), Dock.Fill(new Container { Handle = boxes[1] })) { Width = 100, Height = 10, Direction = Direction.RightToLeft, Layout = Dock.Default }, boxes);
        }),
        ("overlay-places", () => Laid(Overlay.Center, 3, (child, i) => i switch { 1 => Overlay.Place(child, LayoutAlign.End, LayoutAlign.Start), 2 => Overlay.Place(child, LayoutAlign.Start), _ => child })),
        ("overlay-size", () =>
        {
            var boxes = Handles(2);
            Show(() => new Container(new Container(new Container { Handle = boxes[0], Width = 50, Height = 20 }, Overlay.Place(new Container { Width = 200, Height = 90 }, ignoreSize: true)) { Handle = boxes[1], Layout = Overlay.Default, AlignSelf = AlignSelf.Start }));
            return Box(boxes[1]);
        }),
        ("sized-gets-the-space", () =>
        {
            var seen = "";
            var width = new State<int>(100);
            var host = Show(() => new Container(new Sized(size => { seen += $"{N(size.Width)}x{N(size.Height)} "; return new Container(); }) { Flex = 1 }) { Width = width.Value, Height = 50 });
            width.Value = 80;
            Frames(host, 2);
            return seen.TrimEnd();
        }),
        ("sized-with-a-key", () =>
        {
            var builds = 0;
            var host = Show(() => new Sized(size => size.Width < 90 ? 1 : 0, wide => { builds++; return new Text($"{wide}"); }) { Flex = 1 });
            host.Resize(95, 50, 95, 50);
            Frames(host, 2);
            var same = builds;
            host.Resize(80, 50, 80, 50);
            Frames(host, 2);
            return Join(same, builds, Shown(host));
        }),
        ("custom-layout", () => Laid(new Stairs(), 3)),
        ("custom-layout-measures", () =>
        {
            var box = new ElementHandle();
            return Boxes(() => new Container(new Container(new Container { Width = 20, Height = 10 }, new Container { Width = 20, Height = 10 }) { Handle = box, Layout = new Stairs(), AlignSelf = AlignSelf.Start, Padding = 3 }), box);
        }),
        ("custom-layout-values", () =>
        {
            var boxes = Handles(2);
            return Boxes(() => new Container(Stairs.Step.Set(new Container { Handle = boxes[0], Width = 5, Height = 5 }, 50), new Container { Handle = boxes[1], Width = 5, Height = 5 }) { Layout = new Stairs(), Width = 200, Height = 100 }, boxes);
        }),
        ("layout-key", () =>
        {
            var key = new LayoutKey<int>(7);
            var box = new Container();
            var before = Join(key.Has(box), key.Get(box), key.Default);
            key.Set(box, 9);
            return Join(before, key.Has(box), key.Get(box), key.Clear(box), key.Clear(box), key.Get(box));
        }),
        ("custom-layout-context", () =>
        {
            var seen = "";
            Show(() => new Container(new Container { Width = 30, Height = 10, Display = Display.None }, new Text("a") { FontFamily = "Test", FontSize = 20 }) { Width = 200, Height = 100, ColumnGap = 3, RowGap = 4, Direction = Direction.RightToLeft, Layout = new Probe(text => seen = text) });
            return seen;
        }),
        ("custom-layout-error", () =>
        {
            var page = new Page(() => new Container { Width = 10, Height = 10, Layout = new Probe(_ => throw new FormatException("layout")) }) { OnFailed = error => new Text(error.Message) };
            var host = Show(page);
            host.RenderFrame();
            return Shown(host);
        }),
        ("z-order-in-the-picture", () =>
        {
            Container At(Color color, int? z) => new() { Position = PositionType.Absolute, Width = 50, Height = 50, BackgroundColor = color, ZIndex = z };
            Color red = Color.Rgb(255, 0, 0), blue = Color.Rgb(0, 0, 255);
            return Join(Colors(() => new Container(At(red, null), At(blue, null)), 5, 5), Colors(() => new Container(At(red, 1), At(blue, null)), 5, 5), Colors(() => new Container(At(red, null), At(blue, -1)), 5, 5));
        }),
        ("overflow-cuts", () =>
        {
            Blob Make(Overflow overflow) => new Container(new Container { Width = 100, Height = 100, FlexShrink = 0, BackgroundColor = Color.Black }) { Width = 50, Height = 50, Overflow = overflow };
            return Join(Colors(() => Make(Overflow.Visible), 70, 20, 20, 20), Colors(() => Make(Overflow.Hidden), 70, 20, 20, 20), Colors(() => Make(Overflow.Scroll), 70, 20, 20, 20));
        }),
        ("fractions-meet", () =>
        {
            var boxes = Handles(3);
            Show(() => new Row([.. boxes.Select(box => new Container { Handle = box, Flex = 1 })]) { Width = 100, Height = 10 });
            return Join(boxes[0].BorderBox.Right == boxes[1].BorderBox.X, boxes[1].BorderBox.Right == boxes[2].BorderBox.X, N(boxes[2].BorderBox.Right));
        }),
    ];
}

// Puts each child below and right of the one before it.
sealed class Stairs : LayoutAlgorithm
{
    public static readonly LayoutKey<double> Step = new(10);

    public LayoutSize Measure(LayoutContext context, LayoutSize available)
    {
        double width = 0, height = 0;
        for (var i = 0; i < context.ChildCount; i++)
        {
            var size = context.MeasureChild(i, available);
            width += size.Width;
            height += size.Height;
        }
        return new LayoutSize(width, height);
    }

    public void Arrange(LayoutContext context, LayoutSize finalSize)
    {
        double at = 0;
        for (var i = 0; i < context.ChildCount; i++)
        {
            var size = context.MeasureChild(i, finalSize);
            context.ArrangeChild(i, new ElementRect(at, at, size.Width, size.Height));
            at += context.GetChildTrait(i, Step);
        }
    }
}

// Reports what a layout can read.
sealed class Probe(Action<string> report) : LayoutAlgorithm
{
    public LayoutSize Measure(LayoutContext context, LayoutSize available) => available;

    public void Arrange(LayoutContext context, LayoutSize finalSize)
    {
        report(context.ChildCount == 0 ? "" : Kit.Join(context.ChildCount, context.ChildDisplay(0), Kit.N(context.ColumnGap), Kit.N(context.RowGap), context.Direction, Kit.N(context.PixelDensity),
            Kit.N(context.ResolveLength(Length.Percent(10), LayoutAxis.Horizontal)!.Value), Kit.N(context.ResolveLength(Length.Percent(10), LayoutAxis.Vertical)!.Value), context.ResolveLength(Length.Auto, LayoutAxis.Vertical) is null,
            context.MeasureChildBaseline(1, LayoutConstraint.Unbounded, LayoutConstraint.Unbounded) > 0, context.HasChildTrait(0, Stairs.Step), context.Scratch<List<int>>() == context.Scratch<List<int>>()));
        for (var i = 0; i < context.ChildCount; i++) context.ArrangeChild(i, default);
    }
}

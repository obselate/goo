using Goo;
using Goo.Embedding;
using static Kit;

static class Elements
{
    // A list of 1000 rows of 20 units in a window of 100 units.
    private static (HeadlessWindowHost, ElementHandle) List(Func<int, Blob> row, Action<Virtual>? change = null)
    {
        var list = new ElementHandle();
        return (Show(() =>
        {
            var rows = Virtual.List(1000, 20, row);
            rows.Handle = list;
            rows.Flex = 1;
            change?.Invoke(rows);
            return rows;
        }, 200, 100), list);
    }

    // A box of 100 units that scrolls 1000 units of content.
    private static (HeadlessWindowHost, ElementHandle) Scroller(Action<Container>? change = null)
    {
        var box = new ElementHandle();
        return (Show(() =>
        {
            var scroller = new Container([.. Enumerable.Range(0, 10).Select(i => new Container { Key = $"{i}", Width = 100, Height = 100, FlexShrink = 0 })]) { Handle = box, Width = 100, Height = 100, Overflow = Overflow.Scroll };
            change?.Invoke(scroller);
            return scroller;
        }), box);
    }

    // A menu under a button of 50 by 20 units at 100, 100.
    private static string Menu(PortalPlacement placement, Action<Portal>? change = null, double left = 100, double top = 100)
    {
        ElementHandle button = new(), menu = new();
        Show(() =>
        {
            var portal = new Portal(new Container { Width = 80, Height = 40 }) { Handle = menu, Anchor = button, Placement = placement };
            change?.Invoke(portal);
            return new Container(new Container { Handle = button, Position = PositionType.Absolute, Left = left, Top = top, Width = 50, Height = 20 }, portal) { Flex = 1 };
        });
        return Box(menu);
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("list-builds-what-is-visible", () =>
        {
            var built = new HashSet<int>();
            var (_, list) = List(i => { built.Add(i); return new Text($"{i}"); });
            return Join(built.Count < 30, built.Contains(4), built.Contains(500), N(list.ScrollRange.Y));
        }),
        ("list-scrolls-to-an-item", () =>
        {
            var row = new ElementHandle();
            var (host, list) = List(i => new Container { Handle = i == 500 ? row : null, Height = 20 });
            var found = list.ScrollToItem("500");
            Frames(host, 5);
            var start = Join(found, N(list.ScrollOffset.Y), Box(row));
            list.ScrollToItem("500", ScrollAlignment.End);
            Frames(host, 5);
            var end = N(list.ScrollOffset.Y);
            list.ScrollToItem("500", ScrollAlignment.Center);
            Frames(host, 5);
            var center = N(list.ScrollOffset.Y);
            list.ScrollToItem("503", ScrollAlignment.Nearest);
            Frames(host, 5);
            return Join(start, end, center, N(list.ScrollOffset.Y));
        }),
        ("list-offset-of-an-item", () =>
        {
            var (_, list) = List(i => new Container());
            return Join(N(list.ScrollOffsetOf("700")!.Value.Y), N(list.ScrollOffsetOf("700", ScrollAlignment.End)!.Value.Y), list.ScrollOffsetOf("nothing") is null, list.VisibleAnchor!.Value.Key);
        }),
        ("list-with-many-heights", () =>
        {
            ElementHandle list = new(), third = new();
            Show(() => new Virtual(100, i => 10 + i, i => new Container { Handle = i == 3 ? third : null, Height = 10 + i }) { Handle = list, Flex = 1 });
            return Join(Box(third), N(list.ScrollOffsetOf("10")!.Value.Y));
        }),
        ("list-sideways", () =>
        {
            ElementHandle list = new(), third = new();
            Show(() => new Virtual(100, 50, i => new Container { Handle = i == 3 ? third : null }, LayoutAxis.Horizontal) { Handle = list, Flex = 1 });
            return Join(N(third.BorderBox.X), N(third.BorderBox.Width), N(list.ScrollRange.X), N(list.ScrollRange.Y));
        }),
        ("list-gap", () =>
        {
            var third = new ElementHandle();
            var (_, list) = List(i => new Container { Handle = i == 3 ? third : null, Height = 20 }, rows => rows.Gap = 5);
            return Join(N(third.BorderBox.Y), N(list.ScrollRange.Y));
        }),
        ("list-follows-state", () =>
        {
            var state = new State<string>("a");
            var page = new Page(() => new Virtual(1, 20, i => new Text($"{state.Value}{i}")) { Flex = 1 });
            var host = Show(page);
            state.Value = "b";
            host.RenderFrame();
            return Join(Shown(host), page.Builds);
        }),
        ("list-keeps-its-place", () =>
        {
            var count = new State<int>(1000);
            var list = new ElementHandle();
            var host = Show(() => new Virtual(count.Value, 20, i => new Container { Height = 20 }) { Handle = list, Flex = 1 }, 200, 100);
            list.JumpTo(y: 5000);
            host.RenderFrame();
            count.Value = 1100;
            Frames(host, 3);
            var kept = N(list.ScrollOffset.Y);
            count.Value = 10;
            Frames(host, 3);
            return Join(kept, N(list.ScrollOffset.Y));
        }),
        ("list-anchor", () =>
        {
            var (host, list) = List(i => new Container { Height = 20 });
            var found = list.RestoreAnchor(new VirtualScrollAnchor("40", new Point(0, 5)));
            Frames(host, 3);
            return Join(found, N(list.ScrollOffset.Y), list.RestoreAnchor(new VirtualScrollAnchor("nothing", default)));
        }),
        ("list-without-a-source", () => Error(() => Show(() => new Virtual()))),
        ("own-list-source", () =>
        {
            var log = new List<string>();
            var host = Show(() => new Virtual(new Ladder(log)) { Flex = 1 });
            return Join(Shown(host), log.Contains("commit"), Error(() => _ = Ladder.Last!.ItemCount), Error(() => Ladder.Last!.Add(default)));
        }),
        ("scroll-by-code", () =>
        {
            var (host, box) = Scroller();
            var jumped = box.JumpTo(y: 250);
            host.RenderFrame();
            var jump = N(box.ScrollOffset.Y);
            box.ScrollBy(dy: 100);
            Frames(host, 120);
            var by = N(box.ScrollOffset.Y);
            box.ScrollTo(y: 50);
            Frames(host, 120);
            var to = N(box.ScrollOffset.Y);
            box.ScrollToEnd();
            Frames(host, 120);
            return Join(jumped, jump, by, to, N(box.ScrollOffset.Y), box.IsAtEndY, N(box.ScrollRange.Y));
        }),
        ("scroll-past-the-end", () =>
        {
            var (host, box) = Scroller();
            box.JumpTo(y: 5000);
            host.RenderFrame();
            var end = N(box.ScrollOffset.Y);
            box.JumpTo(y: 0);
            host.RenderFrame();
            return Join(end, N(box.ScrollOffset.Y), Error(() => box.JumpTo(y: -5)));
        }),
        ("scroll-into-view", () =>
        {
            ElementHandle outer = new(), inner = new(), target = new();
            var host = Show(() => new Container(
                new Container { Height = 300, FlexShrink = 0 },
                new Container(new Container { Height = 200, FlexShrink = 0 }, new Container { Handle = target, Height = 20, FlexShrink = 0 }) { Handle = inner, Height = 100, FlexShrink = 0, OverflowY = Overflow.Scroll }) { Handle = outer, Height = 100, Width = 100, OverflowY = Overflow.Scroll });
            target.ScrollIntoView();
            Frames(host, 120);
            return Join(N(inner.ScrollOffset.Y), N(outer.ScrollOffset.Y), target.BorderBox.Y >= 0 && target.BorderBox.Bottom <= 100);
        }),
        ("scroll-with-the-wheel", () =>
        {
            var (host, box) = Scroller();
            Wheel(host, 50, 50, 0, -1);
            var one = box.ScrollOffset.Y;
            Wheel(host, 50, 50, 0, 1);
            return Join(one > 0, N(box.ScrollOffset.Y));
        }),
        ("scroll-inside-a-scroll", () =>
        {
            ElementHandle outer = new(), inner = new(), box = new();
            var host = Show(() => new Container(
                new Container(new Container { Handle = box, Width = 400, Height = 50, FlexShrink = 0, BackgroundColor = Color.Black }) { Handle = inner, Width = 100, Height = 50, FlexShrink = 0, OverflowX = Overflow.Scroll, Margin = new Edges(150, 0, 0, 0) },
                new Container { Height = 300, FlexShrink = 0 }) { Handle = outer, Width = 100, Height = 100, OverflowY = Overflow.Scroll, BackgroundColor = Color.White });
            outer.JumpTo(y: 100);
            host.RenderFrame();
            return Join(Pixel(host.Capture(), 50, 70), N(inner.ScrollRange.X), N(inner.ScrollRange.Y));
        }),
        ("scrollbar-takes-space", () =>
        {
            string Width(Scrollbar bar) { var row = new ElementHandle(); Show(() => new Container(new Container { Handle = row, Height = 500, FlexShrink = 0 }) { Width = 100, Height = 100, OverflowY = Overflow.Scroll, Scrollbar = bar }); return N(row.BorderBox.Width); }
            return Join(Width(Scrollbar.Default), Width(Scrollbar.Hidden), Width(new Scrollbar { ReserveSpace = true, Thickness = 20 }));
        }),
        ("scrollbar-is-visible", () =>
        {
            Blob Make(ScrollbarVisibility visibility) => new Container(new Container { Height = 500, FlexShrink = 0 }) { Width = 100, Height = 100, OverflowY = Overflow.Scroll, Scrollbar = new Scrollbar { Visibility = visibility, Thickness = 20, Inset = 0, ThumbColor = Color.Rgb(255, 0, 0), TrackColor = Color.Rgb(0, 0, 255) } };
            return Join(Colors(() => Make(ScrollbarVisibility.Always), 90, 10, 90, 90), Colors(() => Make(ScrollbarVisibility.Hidden), 90, 10));
        }),
        ("scrollbar-drag", () =>
        {
            var (host, box) = Scroller(scroller => { scroller.OverflowX = Overflow.Hidden; scroller.Scrollbar = new Scrollbar { Visibility = ScrollbarVisibility.Always, Thickness = 20, Inset = 0 }; });
            Move(host, 90, 5);
            Down(host, 90, 5);
            Move(host, 90, 50);
            Move(host, 90, 200);
            var end = box.IsAtEndY;
            Up(host, 90, 200);
            return Join(end, N(box.ScrollOffset.Y));
        }),
        ("menu-places", () => string.Join(" ", new[]
        {
            PortalPlacement.Bottom, PortalPlacement.BottomStart, PortalPlacement.BottomEnd, PortalPlacement.Top, PortalPlacement.TopStart, PortalPlacement.TopEnd,
            PortalPlacement.Left, PortalPlacement.LeftStart, PortalPlacement.LeftEnd, PortalPlacement.Right, PortalPlacement.RightStart, PortalPlacement.RightEnd
        }.Select(place => Menu(place)))),
        ("menu-flips-and-stays-inside", () => Join(Menu(PortalPlacement.BottomStart, top: 270), Menu(PortalPlacement.TopStart, top: 10), Menu(PortalPlacement.BottomStart, left: 380), Menu(PortalPlacement.RightStart, left: 330))),
        ("menu-limits", () => Join(Menu(PortalPlacement.BottomStart, portal => portal.AnchorRect = new ElementRect(10, 5, 5, 5)), Menu(PortalPlacement.BottomStart, portal => portal.CollisionBounds = new ElementRect(0, 0, 150, 200)))),
        ("menu-without-an-anchor", () =>
        {
            ElementHandle free = new(), lost = new();
            Show(() => new Container(new Portal(new Container { Width = 10, Height = 10 }) { Handle = free }, new Portal(new Container { Width = 10, Height = 10 }) { Handle = lost, Anchor = new ElementHandle() }) { Padding = 30, Overflow = Overflow.Hidden, Width = 50, Height = 50 });
            return Join($"{N(free.BorderBox.X)},{N(free.BorderBox.Y)}", lost.IsMounted);
        }),
        ("menu-above-the-page", () => Colors(() => new Container(
            new Portal(new Container { Width = 50, Height = 50, BackgroundColor = Color.Rgb(255, 0, 0) }) { ZIndex = 2 }, new Portal(new Container { Width = 50, Height = 80, BackgroundColor = Color.Rgb(0, 255, 0) }) { ZIndex = 1 },
            new Container { Width = 50, Height = 100, BackgroundColor = Color.Rgb(0, 0, 255) }), 25, 25, 25, 70, 25, 90)),
        ("menu-dismiss", () =>
        {
            var log = "";
            var open = new State<bool>(true);
            var host = Show(() => new Container(new Button(() => log += "button ") { Width = 400, Height = 300 },
                open.Value ? new Portal(new Container { Width = 50, Height = 50 }) { OnDismiss = reason => { log += $"{reason} "; open.Value = false; }, Position = PositionType.Absolute, Left = 0, Top = 0 } : new Container()));
            Click(host, 25, 25);
            log += "| ";
            Click(host, 200, 200);
            open.Value = true;
            host.RenderFrame();
            Press(host, Key.Escape);
            return log.TrimEnd();
        }),
        ("menu-scrim", () =>
        {
            var host = Show(() => new Container(new Portal(new Container { Width = 50, Height = 50 }) { Scrim = Color.Rgba(0, 0, 0, 128), Position = PositionType.Absolute, Left = 100, Top = 100 }) { Width = 400, Height = 300, BackgroundColor = Color.White });
            return Pixel(host.Capture(), 5, 5) is var gray && gray != "ffffff" && gray != "000000" ? "dark" : gray;
        }),
        ("menu-hides-with-its-anchor", () =>
        {
            ElementHandle box = new(), button = new(), menu = new();
            var host = Show(() => new Container(new Container(new Container { Handle = button, Height = 20, FlexShrink = 0 }, new Container { Height = 500, FlexShrink = 0 }) { Handle = box, Width = 100, Height = 100, OverflowY = Overflow.Scroll },
                new Portal(new Container { Width = 80, Height = 40, BackgroundColor = Color.Rgb(255, 0, 0) }) { Handle = menu, Anchor = button, HideWhenAnchorClipped = true }) { Width = 400, Height = 300, BackgroundColor = Color.White });
            var before = Pixel(host.Capture(), 10, 40);
            box.JumpTo(y: 100);
            host.RenderFrame();
            host.RenderFrame();
            return Join(before, Pixel(host.Capture(), 10, 40), Pixel(host.Capture(), 10, 10), menu.IsMounted);
        }),
        ("handle-without-an-element", () =>
        {
            var handle = new ElementHandle();
            return Join(handle.IsMounted, handle.Activate(), handle.ScrollTo(y: 5), handle.ScrollIntoView(), handle.CancelGestures(), handle.IsFocused, Box(handle));
        }),
        ("handle-focus-before-the-mount", () =>
        {
            var handle = new ElementHandle();
            var stored = handle.Focus();
            Show(() => new Row(new Button(), new Button { Handle = handle })).RenderFrame();
            return Join(stored, handle.IsFocused);
        }),
        ("handle-on-two-elements", () => { var handle = new ElementHandle(); return Error(() => Show(() => new Row(new Container { Handle = handle }, new Container { Handle = handle }))); }),
        ("handle-changes", () =>
        {
            var handle = new ElementHandle();
            var width = new State<int>(50);
            var log = new List<string>();
            handle.MetricsChanged += metrics => log.Add($"{metrics.IsMounted}:{N(metrics.BorderBox.Width)}");
            var host = Show(() => width.Value == 0 ? new Text("a") : new Container { Handle = handle, Width = width.Value, Height = 5 });
            host.RenderFrame();
            width.Value = 70;
            Frames(host, 2);
            Frames(host, 2);
            width.Value = 0;
            Frames(host, 2);
            return string.Join(" ", log);
        }),
        ("picture-size", () =>
        {
            ElementHandle a = new(), b = new(), c = new();
            var picture = Fill(Color.White, 40, 20);
            return Boxes(() => new Column(new Image(picture) { Handle = a }, new Image(picture) { Handle = b, Width = 100 }, new Image(picture) { Handle = c, PixelsPerUnit = 2 }) { AlignItems = AlignItems.Start }, a, b, c);
        }),
        ("picture-fit", () => string.Join(" | ", new[] { ContentFit.Fill, ContentFit.Contain, ContentFit.Cover, ContentFit.None }.Select(fit => Colors(() => new Image(Fill(Color.Rgb(255, 0, 0), 40, 20), fit) { Width = 100, Height = 100 }, 50, 50, 50, 5, 5, 50, 5, 5)))),
        ("picture-while-loading", () =>
        {
            var gate = new TaskCompletionSource<ImageSource>();
            var source = ImageSource.FromAsync(_ => gate.Task);
            var host = Show(() => new Image(source) { Width = 50, Height = 50, Placeholder = new Text("loading"), Fallback = new Text("failed") });
            host.RenderFrame();
            var loading = Shown(host);
            gate.SetResult(Fill(Color.Rgb(255, 0, 0)));
            Wait(host, () => host.Find(AccessibilityRole.Text) is null);
            return Join(loading, Shown(host), Pixel(host.Capture(), 25, 25));
        }),
        ("picture-that-fails", () =>
        {
            var errors = 0;
            var source = ImageSource.FromAsync(_ => Task.FromException<ImageSource>(new IOException("gone")));
            var host = Show(() => new Image(source) { Width = 50, Height = 50, Fallback = new Text("failed"), OnLoadFailed = _ => errors++ });
            Wait(host, () => errors > 0 && host.Find(AccessibilityRole.Text) != null);
            return Join(Shown(host), errors);
        }),
        ("picture-reads-and-writes", () =>
        {
            var picture = Fill(Color.Rgba(200, 100, 50, 255), 8, 4);
            var copy = ImageSource.FromBytes(picture.EncodePng());
            var pixels = new byte[8 * 4 * 4];
            copy.CopyPixels(pixels);
            var crop = copy.Crop(1, 1, 3, 2);
            var small = copy.Resize(4, 2);
            return Join(copy.Width, copy.Height, pixels[0], pixels[1], pixels[2], pixels[3], crop.Width, crop.Height, small.Width, small.Height, Error(() => copy.Crop(5, 0, 5, 1)));
        }),
        ("picture-from-bad-bytes", () => Join(ImageSource.TryDecode(new byte[] { 1, 2, 3 }) is null, Error(() => ImageSource.FromBytes(new byte[] { 1, 2, 3 })) != "None", Error(() => new ImageSource(2, 2, new byte[3])))),
        ("picture-limits", () => Error(() => ImageSource.FromBytes(Fill(Color.White, 64, 64).EncodePng(), new ImageDecodeOptions { MaxPixelsPerSide = 32 }))),
        ("picture-thumbnail", () => { var small = ImageSource.FromBytes(Fill(Color.White, 64, 32).EncodePng(), ImageDecodeOptions.Thumbnail(16, 16)); return Join(small.Width, small.Height); }),
        ("picture-dispose", () => { var picture = Fill(Color.White); picture.Dispose(); picture.Dispose(); return Join(picture.IsDisposed, Error(() => picture.EncodePng())); }),
        ("picture-that-changes", () =>
        {
            var source = new DynamicImageSource();
            var host = Show(() => new Image(source) { Width = 50, Height = 50 });
            var empty = source.HasImage;
            source.Publish(1, 1, [255, 0, 0, 255]);
            host.RenderFrame();
            var red = Pixel(host.Capture(), 25, 25);
            source.Publish(1, 1, [0, 255, 0, 255]);
            host.RenderFrame();
            var green = Pixel(host.Capture(), 25, 25);
            source.Clear();
            return Join(empty, red, green, source.HasImage);
        }),
        ("picture-as-a-background", () => Colors(() => new Container { Width = 50, Height = 50, BackgroundColor = Color.Rgb(0, 0, 255), BackgroundImageSource = Fill(Color.Rgb(255, 0, 0), 40, 20), BackgroundImageFit = ContentFit.Contain }, 25, 25, 25, 2)),
        ("svg-size-and-colors", () =>
        {
            var svg = SvgSource.Parse("""<svg viewBox="0 0 40 20"><rect width="20" height="20" fill="#ff0000"/><circle cx="30" cy="10" r="9" fill="currentColor"/></svg>""");
            var box = new ElementHandle();
            var picture = Colors(() => new Container(new Svg(svg) { Handle = box, Width = 80, Color = Color.Rgb(0, 255, 0) }) { AlignItems = AlignItems.Start }, 10, 10, 60, 20, 41, 1);
            return Join(N(svg.ViewBoxWidth), N(svg.ViewBoxHeight), Box(box), picture);
        }),
        ("svg-transform-of-the-root", () => Colors(() => new Svg(SvgSource.Parse("""<svg viewBox="0 0 100 100" transform="translate(30 0)"><rect x="10" y="10" width="20" height="20" fill="black"/></svg>""")) { Width = 100, Height = 100 }, 20, 20, 50, 20)),
        ("svg-bad-text", () => Join(Error(() => SvgSource.Parse("<svg")), Error(() => SvgSource.Parse("")))),
        ("text-spans-and-content", () =>
        {
            var text = new Text(new TextSpan("a", new Style { FontWeight = 700 }), "b");
            var before = Join(text.Content, text.StyleRanges.Count);
            text.Content = "new";
            return Join(before, text.Content, text.StyleRanges.Count);
        }),
        ("disabled-reaches-the-children", () =>
        {
            var clicks = 0;
            var host = Show(() => new Container(new Button(() => clicks++) { Width = 50, Height = 50 }) { Disabled = true });
            Click(host, 20, 20);
            return Join(clicks, host.Find(AccessibilityRole.Button)!.Disabled);
        }),
        ("hidden-elements-take-no-input", () =>
        {
            var clicks = 0;
            var host = Show(() => new Button(() => clicks++) { Width = 50, Height = 50, Visibility = Visibility.Hidden });
            Click(host, 20, 20);
            return Join(clicks, host.Find(AccessibilityRole.Button) is null);
        }),
        ("button-without-a-handler", () => { var host = Show(() => new Button(new Text("a"))); host.Click(AccessibilityRole.Button); return host.Find(AccessibilityRole.Button)!.Name; }),
        ("deep-tree", () => { var box = new ElementHandle(); return Boxes(() => { Blob inner = new Container { Handle = box, Width = 5, Height = 5 }; for (var i = 0; i < 50; i++) inner = new Container(inner); return inner; }, box); }),
    ];
}

// A list source with one row per 50 units.
sealed class Ladder(List<string> log) : VirtualSource
{
    public static VirtualOutput? Last;

    public VirtualState State(VirtualState? current) => current ?? new Rows(log);

    private sealed class Rows(List<string> log) : VirtualState
    {
        public override bool NeedsRealize(VirtualViewport viewport) => Last is null || log.Count == 0;

        public override void Realize(VirtualViewport viewport, VirtualOutput output)
        {
            Last = output;
            output.ContentSize = new LayoutSize(100, 500);
            output.ItemCount = 10;
            output.Add(new VirtualItem("row", 3, 0, 150, new Text("row"), 100, 50));
        }

        public override void Commit() => log.Add("commit");
        public override void Cancel() => log.Add("cancel");
        public override Point? OffsetOf(VirtualViewport viewport, string key) => null;
        public override ElementRect? BoundsOf(VirtualViewport viewport, string key) => null;
        public override void Dispose() => log.Add("dispose");
    }
}

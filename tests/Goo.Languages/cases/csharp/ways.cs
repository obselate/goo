using System.Numerics;
using System.Text;
using Goo;
using Goo.Embedding;
using static Kit;

// The other ways to write a value: each constructor, setter, conversion and list.
static class Ways
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Blue = Color.Rgb(0, 0, 255);

    private static string Look(Color c) => $"{c.R},{c.G},{c.B},{c.A}";
    private static string Look(Gradient gradient) => gradient switch
    {
        LinearGradient g => $"{g.Angle}:" + string.Join(";", g.Stops.Select(s => $"{N(s.Offset)}={s.Color.R}")),
        RadialGradient g => $"{g.CenterX}:{g.CenterY}:{g.Radius}:" + string.Join(";", g.Stops.Select(s => $"{N(s.Offset)}={s.Color.R}")),
        _ => ""
    };

    // The two children sit side by side with a gap, and every value reads back until it is removed.
    private static string Box<T>(T box, Action<T> remove, Func<T, object?[]> read) where T : Element
    {
        var set = Join(read(box));
        remove(box);
        return Join(set, read(box).All(value => value is null or false));
    }

    // Whether the picture is between the first and the last one half a second after the property changes.
    private static string Moves(TransitionProperty name, Func<bool, Element> build)
    {
        byte[] After(int frames)
        {
            var changed = false;
            var page = new Page(() =>
            {
                var element = build(changed);
                (element.TransitionDuration, element.TransitionEasing, element.TransitionProperties) = (TimeSpan.FromSeconds(1), Easing.Linear, [name]);
                return new Container(element) { BackgroundColor = Color.White, AlignItems = AlignItems.Start };
            });
            var host = Show(page, 80, 80);
            if (frames > 0)
            {
                changed = true;
                page.Redraw();
                Frames(host, frames);
            }
            return host.Capture().Pixels;
        }
        byte[] first = After(0), half = After(30), last = After(70);
        return first.SequenceEqual(last) ? "same" : half.SequenceEqual(first) ? "late" : half.SequenceEqual(last) ? "at-once" : "moves";
    }

    // The names of the properties grouped by what they do.
    private static string Groups(params (TransitionProperty Name, Func<bool, Element> Build)[] properties) =>
        string.Join(" ", properties.GroupBy(p => Moves(p.Name, p.Build)).Select(group => $"{group.Key}: {string.Join(",", group.Select(p => p.Name))}"));

    private static Container Square(Action<Container> set)
    {
        var box = new Container(new Container { Width = 10, Height = 10, BackgroundColor = Blue }, new Container { Width = 10, Height = 10, BackgroundColor = Blue }) { Width = 40, Height = 40, BackgroundColor = Red };
        set(box);
        return box;
    }

    private static Text Letters(Action<Text> set)
    {
        var text = new Text("abc") { FontFamily = "Test", FontSize = 20, Color = Red };
        set(text);
        return text;
    }

    private static Shape Drawn(Action<Shape> set)
    {
        var shape = new Shape(VectorPath.Rect()) { Width = 60, Height = 60, Stroke = new Stroke(Blue, 5) };
        set(shape);
        return shape;
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("sizes-and-spaces-change-over-time", () => Groups(
            (TransitionProperty.Width, on => Square(b => b.Width = on ? 60 : 30)), (TransitionProperty.Height, on => Square(b => b.Height = on ? 60 : 30)),
            (TransitionProperty.MinWidth, on => Square(b => b.MinWidth = on ? 70 : 50)), (TransitionProperty.MinHeight, on => Square(b => b.MinHeight = on ? 70 : 50)),
            (TransitionProperty.MaxWidth, on => Square(b => b.MaxWidth = on ? 10 : 30)), (TransitionProperty.MaxHeight, on => Square(b => b.MaxHeight = on ? 10 : 30)),
            (TransitionProperty.AspectRatio, on => Square(b => { b.Height = null; b.AspectRatio = on ? 1 : 2; })),
            (TransitionProperty.Padding, on => Square(b => b.Padding = on ? 10 : 0)), (TransitionProperty.PaddingLeft, on => Square(b => b.Padding = new Edges { Left = on ? 10 : 0 })), (TransitionProperty.PaddingTop, on => Square(b => b.Padding = new Edges { Top = on ? 10 : 0 })),
            (TransitionProperty.PaddingRight, on => Square(b => { b.AlignItems = AlignItems.End; b.Padding = new Edges { Right = on ? 10 : 0 }; })), (TransitionProperty.PaddingBottom, on => Square(b => { b.JustifyContent = JustifyContent.End; b.Padding = new Edges { Bottom = on ? 10 : 0 }; })),
            (TransitionProperty.Margin, on => Square(b => b.Margin = on ? 10 : 0)), (TransitionProperty.MarginLeft, on => Square(b => b.Margin = new Edges { Left = on ? 10 : 0 })), (TransitionProperty.MarginTop, on => Square(b => b.Margin = new Edges { Top = on ? 10 : 0 })),
            (TransitionProperty.MarginRight, on => Square(b => { b.AlignSelf = AlignSelf.End; b.Margin = new Edges { Right = on ? 10 : 0 }; })), (TransitionProperty.MarginBottom, on => Square(b => { b.Position = PositionType.Absolute; b.Bottom = 0; b.Margin = new Edges { Bottom = on ? 10 : 0 }; })),
            (TransitionProperty.Gap, on => Square(b => b.Gap = on ? 20 : 0)), (TransitionProperty.RowGap, on => Square(b => b.RowGap = on ? 20 : 0)), (TransitionProperty.ColumnGap, on => Square(b => { b.FlexDirection = FlexDirection.Row; b.ColumnGap = on ? 20 : 0; })),
            (TransitionProperty.FlexBasis, on => Square(b => { b.FlexShrink = 0; b.FlexBasis = on ? 60 : 30; })),
            (TransitionProperty.Left, on => Square(b => { b.Position = PositionType.Absolute; b.Left = on ? 20 : 0; })), (TransitionProperty.Top, on => Square(b => { b.Position = PositionType.Absolute; b.Top = on ? 20 : 0; })),
            (TransitionProperty.Right, on => Square(b => { b.Position = PositionType.Absolute; b.Right = on ? 20 : 0; })), (TransitionProperty.Bottom, on => Square(b => { b.Position = PositionType.Absolute; b.Bottom = on ? 20 : 0; })))),
        ("paint-changes-over-time", () => Groups(
            (TransitionProperty.BackgroundColor, on => Square(b => b.BackgroundColor = on ? Blue : Red)), (TransitionProperty.BackgroundGradient, on => Square(b => b.BackgroundGradient = new LinearGradient(on ? Blue : Red, Red))),
            (TransitionProperty.BorderRadius, on => Square(b => b.BorderRadius = on ? 20 : 0)), (TransitionProperty.BorderTopLeftRadius, on => Square(b => { b.Padding = 20; b.BorderTopLeftRadius = on ? 20 : 0; })), (TransitionProperty.BorderTopRightRadius, on => Square(b => b.BorderTopRightRadius = on ? 20 : 0)),
            (TransitionProperty.BorderBottomLeftRadius, on => Square(b => b.BorderBottomLeftRadius = on ? 20 : 0)), (TransitionProperty.BorderBottomRightRadius, on => Square(b => b.BorderBottomRightRadius = on ? 20 : 0)),
            (TransitionProperty.BorderWidth, on => Square(b => { b.BorderColor = Blue; b.BorderWidth = on ? 10 : 0; })), (TransitionProperty.BorderLeftWidth, on => Square(b => { b.BorderColor = Blue; b.BorderWidth = new Edges { Left = on ? 10 : 0 }; })), (TransitionProperty.BorderTopWidth, on => Square(b => { b.BorderColor = Blue; b.BorderWidth = new Edges { Top = on ? 10 : 0 }; })),
            (TransitionProperty.BorderRightWidth, on => Square(b => { b.BorderColor = Blue; b.BorderWidth = new Edges { Right = on ? 10 : 0 }; })), (TransitionProperty.BorderBottomWidth, on => Square(b => { b.BorderColor = Blue; b.BorderWidth = new Edges { Bottom = on ? 10 : 0 }; })),
            (TransitionProperty.BorderColor, on => Square(b => { b.BorderWidth = 5; b.BorderColor = on ? Blue : Red; })), (TransitionProperty.BorderLeftColor, on => Square(b => { b.BorderWidth = 5; b.BorderColor = new Edges<Color> { Left = on ? Blue : Red }; })), (TransitionProperty.BorderTopColor, on => Square(b => { b.BorderWidth = 5; b.BorderColor = new Edges<Color> { Top = on ? Blue : Red }; })),
            (TransitionProperty.BorderRightColor, on => Square(b => { b.BorderWidth = 5; b.BorderColor = new Edges<Color> { Right = on ? Blue : Red }; })), (TransitionProperty.BorderBottomColor, on => Square(b => { b.BorderWidth = 5; b.BorderColor = new Edges<Color> { Bottom = on ? Blue : Red }; })),
            (TransitionProperty.Opacity, on => Square(b => b.Opacity = on ? 0 : 1)), (TransitionProperty.BoxShadow, on => Square(b => b.BoxShadows = [new BoxShadow(on ? 20 : 0, 0, 2, Blue)])), (TransitionProperty.Transform, on => Square(b => b.Transform = Transform.Rotation(on ? 90 : 0))),
            (TransitionProperty.OutlineWidth, on => Square(b => { b.OutlineColor = Blue; b.OutlineWidth = on ? 10 : 0; })), (TransitionProperty.OutlineColor, on => Square(b => { b.OutlineWidth = 5; b.OutlineColor = on ? Blue : Red; })), (TransitionProperty.OutlineOffset, on => Square(b => { b.OutlineWidth = 5; b.OutlineColor = Blue; b.OutlineOffset = on ? 10 : 0; })))),
        ("text-changes-over-time", () => Groups(
            (TransitionProperty.Color, on => Letters(t => t.Color = on ? Blue : Red)), (TransitionProperty.FontSize, on => Letters(t => t.FontSize = on ? 40 : 20)), (TransitionProperty.LetterSpacing, on => Letters(t => t.LetterSpacing = on ? 10 : 0)), (TransitionProperty.LineHeight, on => Letters(t => t.LineHeight = on ? 3 : 1)),
            (TransitionProperty.TextStrokeWidth, on => Letters(t => { t.TextStrokeColor = Blue; t.TextStrokeWidth = on ? 4 : 0; })), (TransitionProperty.TextStrokeColor, on => Letters(t => { t.TextStrokeWidth = 4; t.TextStrokeColor = on ? Blue : Red; })), (TransitionProperty.TextShadow, on => Letters(t => t.TextShadows = [new TextShadow(on ? 20 : 0, 0, 0, Blue)])))),
        ("strokes-of-shapes-change-over-time", () => Groups(
            (TransitionProperty.StrokeStart, on => Drawn(s => s.StrokeStart = on ? 1 : 0)), (TransitionProperty.StrokeEnd, on => Drawn(s => s.StrokeEnd = on ? 0 : 1)), (TransitionProperty.ShapeCornerRadius, on => Drawn(s => { s.Fill = Red; s.CornerRadius = on ? 20 : 0; })),
            (TransitionProperty.DashOffset, on => Drawn(s => s.Stroke = new Stroke(Blue, 5, dashes: [8, 8], dashOffset: on ? 8 : 0))), (TransitionProperty.DashIntervals, on => Drawn(s => s.Stroke = new Stroke(Blue, 5, dashes: on ? [20, 20] : [8, 8]))),
            (TransitionProperty.BorderColor, on => Drawn(s => s.Stroke = new Stroke(on ? Blue : Red, 5))), (TransitionProperty.BorderWidth, on => Drawn(s => s.Stroke = new Stroke(Blue, on ? 15 : 5))))),
        ("shape-has-no-background-or-border", () => Join(Error(() => new Shape { BackgroundColor = Red }), Error(() => new Shape { BackgroundGradient = new LinearGradient(Red, Blue) }), Error(() => new Shape { BackgroundImageSource = Fill(Red) }), Error(() => new Shape { BorderWidth = 1 }), Error(() => new Shape { BorderColor = Red }), Error(() => new Shape { BorderStyle = BorderStyle.Dashed }), Error(() => new Shape { BorderRadius = 5 }))),
        ("color-conversions", () =>
        {
            System.Drawing.Color system = Color.Rgba(1, 2, 3, 4);
            Color back = system;
            var (r, g, b, a) = back;
            var changed = back with { R = 9, G = 8, B = 7, A = 6 };
            return Join(system.A, Look(back), r + g + b + a, Look(changed), Look(new Color(1, 2, 3)), Look(new Color(1, 2, 3, 4)), Look((Color)new Vector4(1, 0, 0.5f, 1)), ((Vector4)Red).X, Look(Color.Hex(0x102030u, 0.5)), Look(Color.Hex(0x102030)), Look(Color.FromRgba32(0x01020304u)), Look(Color.FromArgb32(0x01020304u)), Look(Color.FromRgba32(0x01020304)), Look(Color.FromArgb32(0x01020304)));
        }),
        ("text-in-parts", () => { var text = "x #102030 12px"; return Join(Look(Color.Parse(text.AsSpan(2, 7))), Color.TryParse(text.AsSpan(0, 1), out _), Length.Parse(text.AsSpan(10)), Length.TryParse(text.AsSpan(0, 3), out _)); }),
        ("edges-from-lengths", () =>
        {
            string All(Edges e) => $"{e.Top}/{e.Right}/{e.Bottom}/{e.Left}";
            Length one = Length.Px(1), two = Length.Percent(2), three = Length.Em(3), four = Length.Px(4);
            Edges number = 2.5, whole = 3, length = two;
            var set = new Edges { Top = one, Right = two, Bottom = three, Left = four };
            var (top, right, bottom, left) = set;
            return Join(All(new Edges(two)), All(new Edges(one, two)), All(new Edges(one, two, three)), All(new Edges(one, two, three, four)), All(Edges.Horizontal(two)), All(Edges.Vertical(two)), All(Edges.Horizontal(5)), All(number), All(whole), All(length), All(set), Join(top, right, bottom, left));
        }),
        ("edges-of-colors-from-parts", () =>
        {
            string All(Edges<Color> e) => string.Join("/", new[] { e.Top, e.Right, e.Bottom, e.Left }.Select(c => c.R > 0 ? "red" : c.B > 0 ? "blue" : "none"));
            var set = new Edges<Color> { Top = Red, Right = Blue, Bottom = Red, Left = Blue };
            var (top, right, bottom, left) = set;
            return Join(All(new Edges<Color>(Red, Blue)), All(new Edges<Color>(Red, Blue, Red)), All(new Edges<Color>(Red, Red, Blue, Blue)), All(Edges<Color>.Horizontal(Red)), All(Edges<Color>.Vertical(Blue)), All(set), top == bottom, right == left);
        }),
        ("gradients-from-lists", () =>
        {
            GradientStop[] stops = [new(0, Red), new(0.25, Blue), new GradientStop { Offset = 1, Color = Red }];
            Color[] colors = [Red, Blue, Red];
            return Join(Look(new LinearGradient(Red, Blue)), Look(new LinearGradient(colors)), Look(new LinearGradient(45, colors)), Look(new LinearGradient(stops)), Look(new LinearGradient(45, stops)), Look(new LinearGradient(45, stops.Take(2))),
                Look(new RadialGradient(colors)), Look(new RadialGradient(stops)), Look(new RadialGradient(0.1, 0.2, 0.3, colors)), Look(new RadialGradient(0.1, 0.2, 0.3, stops)), Look(new RadialGradient(0.1, 0.2, 0.3, stops.Take(2))), new Paint(new LinearGradient(Red, Blue)) == new Paint(Red));
        }),
        ("buttons-from-parts", () =>
        {
            var clicks = "";
            Blob[] children = [new Text("a"), new Text("b")];
            var host = Show(() => new Column(new Button(() => clicks += "1") { Height = 20 }, new Button(() => clicks += "2", new Text("a")) { Height = 20 }, new Button(() => { clicks += "3"; return Task.CompletedTask; }) { Height = 20 }, new Button(() => { clicks += "4"; return Task.CompletedTask; }, new Text("a"), new Text("b")) { Height = 20 }, new Button(new Text("c")) { Height = 20, OnClick = () => clicks += "5" }));
            for (var y = 10; y < 100; y += 20) Click(host, 50, y);
            return Join(clicks, new Button(() => { }, children).Children.Count, new Button(children).Children.Count, new Button((Action?)null).Children.Count, new Button(() => Task.CompletedTask, children).Children.Count);
        }),
        ("button-is-a-box", () =>
        {
            ElementHandle[] boxes = [new(), new(), new(), new()];
            var places = Boxes(() => new Column(
                new Button(new Container { Handle = boxes[0], Width = 10, Height = 10 }, new Container { Handle = boxes[1], Width = 10, Height = 10 }) { Width = 100, Height = 20, ColumnGap = 7, JustifyContent = JustifyContent.Start, AlignItems = AlignItems.Start },
                new Button(new Container { Handle = boxes[2], Height = 10 }, new Container { Handle = boxes[3], Height = 10 }) { Width = 100, Height = 20, Layout = new Grid(GridTrack.Fixed(30), GridTrack.Fixed(40)) }), boxes);
            Scrollbar bar = new();
            return Join(places, Box(new Button { Gap = 1, RowGap = 2, ColumnGap = 3, MaximizesWindow = true, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Overlay.Default },
                b => { b.Gap = b.RowGap = b.ColumnGap = null; b.MaximizesWindow = false; b.Scrollbar = b.ScrollbarX = b.ScrollbarY = null; b.Layout = null; },
                b => [b.Gap, b.RowGap, b.ColumnGap, b.MaximizesWindow ? true : null, b.Scrollbar == bar ? true : null, b.ScrollbarX == bar ? true : null, b.ScrollbarY == bar ? true : null, b.Layout is Overlay ? true : null]));
        }),
        ("column-and-row-are-boxes", () =>
        {
            Scrollbar bar = new();
            var scope = new FocusScopeOptions(true);
            return Join(Box(new Column { Gap = 1, RowGap = 2, ColumnGap = 3, DragsWindow = true, HitTestSelf = true, FocusScope = scope, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.End, AlignItems = AlignItems.End, AlignContent = AlignContent.End, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default },
                    c => { c.Gap = c.RowGap = c.ColumnGap = null; c.DragsWindow = c.HitTestSelf = false; c.FocusScope = null; c.FlexWrap = null; c.JustifyContent = null; c.AlignItems = null; c.AlignContent = null; c.Scrollbar = c.ScrollbarX = c.ScrollbarY = null; c.Layout = null; },
                    c => [c.Gap, c.RowGap, c.ColumnGap, c.DragsWindow, c.HitTestSelf, c.FocusScope == scope, c.FlexWrap, c.JustifyContent, c.AlignItems, c.AlignContent, c.Scrollbar == bar, c.ScrollbarX == bar, c.ScrollbarY == bar, c.Layout is Dock]),
                Box(new Row { Gap = 1, RowGap = 2, ColumnGap = 3, DragsWindow = true, HitTestSelf = true, FocusScope = scope, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.End, AlignItems = AlignItems.End, AlignContent = AlignContent.End, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default },
                    r => { r.Gap = r.RowGap = r.ColumnGap = null; r.DragsWindow = r.HitTestSelf = false; r.FocusScope = null; r.FlexWrap = null; r.JustifyContent = null; r.AlignItems = null; r.AlignContent = null; r.Scrollbar = r.ScrollbarX = r.ScrollbarY = null; r.Layout = null; },
                    r => [r.Gap, r.RowGap, r.ColumnGap, r.DragsWindow, r.HitTestSelf, r.FocusScope == scope, r.FlexWrap, r.JustifyContent, r.AlignItems, r.AlignContent, r.Scrollbar == bar, r.ScrollbarX == bar, r.ScrollbarY == bar, r.Layout is Dock]));
        }),
        ("container-and-portal-are-boxes", () =>
        {
            Scrollbar bar = new();
            var scope = new FocusScopeOptions(true);
            var anchor = new ElementHandle();
            return Join(Box(new Container { DragsWindow = true, HitTestSelf = true, FocusScope = scope, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default },
                    c => { c.DragsWindow = c.HitTestSelf = false; c.FocusScope = null; c.Scrollbar = c.ScrollbarX = c.ScrollbarY = null; c.Layout = null; },
                    c => [c.DragsWindow, c.HitTestSelf, c.FocusScope == scope, c.Scrollbar == bar, c.ScrollbarX == bar, c.ScrollbarY == bar, c.Layout is Dock]),
                Box(new Portal { Gap = 1, RowGap = 2, ColumnGap = 3, HitTestSelf = true, FlexDirection = FlexDirection.Row, FlexWrap = FlexWrap.Wrap, JustifyContent = JustifyContent.End, AlignItems = AlignItems.End, AlignContent = AlignContent.End, Scrollbar = bar, ScrollbarX = bar, ScrollbarY = bar, Layout = Dock.Default, Scrim = Red, Anchor = anchor, AnchorRect = new ElementRect(1, 2, 3, 4), CollisionBounds = new ElementRect(1, 2, 3, 4), HideWhenAnchorClipped = true, FocusScope = scope },
                    p => { p.Gap = p.RowGap = p.ColumnGap = null; p.HitTestSelf = p.HideWhenAnchorClipped = false; p.FlexDirection = null; p.FlexWrap = null; p.JustifyContent = null; p.AlignItems = null; p.AlignContent = null; p.Scrollbar = p.ScrollbarX = p.ScrollbarY = null; p.Layout = null; p.Scrim = null; p.Anchor = null; p.AnchorRect = p.CollisionBounds = null; p.FocusScope = null; },
                    p => [p.Gap, p.RowGap, p.ColumnGap, p.HitTestSelf, p.HideWhenAnchorClipped, p.FlexDirection, p.FlexWrap, p.JustifyContent, p.AlignItems, p.AlignContent, p.Scrollbar == bar, p.ScrollbarX == bar, p.ScrollbarY == bar, p.Layout is Dock, p.Scrim == Red, p.Anchor == anchor, p.AnchorRect?.Width, p.CollisionBounds?.Height, p.FocusScope == scope]));
        }),
        ("children-from-a-list", () =>
        {
            Blob[] list = [new Text("a"), new Text("b")];
            string Names(IList<Blob> children) => string.Concat(children.Select(child => ((Text)child).Content));
            var column = new Column { Children = list };
            column.Children = [new Text("c")];
            return Join(Names(column.Children), Names(new Row { Children = list }.Children), Names(new Container { Children = list }.Children), Names(new Button { Children = list }.Children), Names(new Portal { Children = list }.Children), Names(new Column { new Text("d"), new Text("e") }.Children));
        }),
        ("children-from-an-array-of-texts", () =>
        {
            Blob[] texts = new Text[] { new("a"), new("b") };
            return Join(new Column(texts).Children.Count, new Row(texts).Children.Count, new Container(texts).Children.Count, new Button(texts).Children.Count, new Portal(texts).Children.Count);
        }),
        ("text-from-spans", () =>
        {
            var clicked = "";
            TextSpan plain = "a";
            var span = new TextSpan { Text = "b", Style = new Style { FontWeight = 700 }, OnClick = () => clicked += "b" };
            var later = new TextSpan("c", null, () => { clicked += "c"; return Task.CompletedTask; });
            span.OnClick!();
            later.OnClickAsync!();
            var set = new Text { Content = "abc", Selectable = true, StyleRanges = [new TextStyleRange(1, 1, new Style { Color = Red })] };
            return Join(new Text(plain, span, later).Content, new Text(new List<TextSpan> { plain, span }).Content, new Text(plain, span).StyleRanges.Count, clicked, set.Content, set.Selectable, set.StyleRanges[0].Range.Start, new TextSpan(null).Text.Length, new Text { Content = "x" }.Content);
        }),
        ("text-models-by-setter", () =>
        {
            var range = new TextRange { Start = 1, Length = 2 };
            var (start, length) = range;
            var position = new TextPosition { Offset = 3, Affinity = TextAffinity.Upstream };
            var selection = new TextSelection { Anchor = position, Active = 5 };
            var change = new TextChange { Range = range, InsertedText = "x" };
            var command = new TextCommand { Kind = TextCommandKind.Insert, Text = "y", ExtendSelection = true, Position = position };
            var composition = new TextComposition { Range = range, Text = "z", SelectionStart = 1, SelectionLength = 0 };
            var style = new TextStyleRange { Key = "k", Range = range, Style = new Style { Width = 1 } };
            var shadow = new TextShadow { OffsetX = 1, OffsetY = 2, Blur = 3, Color = Red };
            return Join(start, length, selection.Anchor.Offset, selection.Anchor.Affinity, selection.Active.Offset, selection.Active.Affinity, change.InsertedText, change.Range.End, command.Kind, command.Text, command.ExtendSelection, command.Position?.Offset, composition.Text, composition.SelectionStart, composition.SelectionLength,
                style.Key, style.Range.Length, style.Style.Width, new TextStyleRange("q", 1, 2, new Style()).Key, new TextStyleRange(range, new Style(), "r").Key, shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Color == Red, TextCommand.PastePlainText().Kind);
        }),
        ("values-by-setter", () =>
        {
            var rect = new ElementRect { X = 1, Y = 2, Width = 3, Height = 4 };
            var (x, y, width, height) = rect;
            var (w, h) = new LayoutSize(5, 6) with { Width = 7 };
            var point = new Point { X = 8, Y = 9 };
            var shadow = new BoxShadow { OffsetX = 1, OffsetY = 2, Blur = 3, Spread = 4, Color = Red, Inset = true };
            var transform = new Transform { TranslateX = 1, TranslateY = Length.Percent(2), Rotate = 3, Scale = 4, ScaleX = 5, ScaleY = 6, SkewX = 7, SkewY = 8 };
            var transition = new LayoutTransition { Duration = TimeSpan.FromSeconds(1), Easing = Easing.EaseIn };
            var axis = new FontVariation { Tag = "wght", Value = 5 };
            return Join(x + y + width + height, w, h, point.X, point.Y, shadow.OffsetX, shadow.OffsetY, shadow.Blur, shadow.Spread, shadow.Color == Red, shadow.Inset, transform.TranslateX, transform.TranslateY, transform.Rotate, transform.Scale, transform.ScaleX, transform.ScaleY, transform.SkewX, transform.SkewY, transition.Duration.TotalSeconds, transition.Easing, axis.Tag, axis.Value);
        }),
        ("grid-by-setter", () =>
        {
            var grid = new Grid { Columns = [GridTrack.Fixed(10), GridTrack.Fr(2, 3, 4)], Rows = [GridTrack.MinContent()], AutoColumns = GridTrack.MaxContent(), AutoRows = GridTrack.Auto(), Flow = GridFlow.Column, Dense = true, HorizontalAlign = LayoutAlign.Center, VerticalAlign = LayoutAlign.End };
            var place = new GridPlacement { Column = 1, Row = 2, ColumnSpan = 3, RowSpan = 4, HorizontalAlign = LayoutAlign.Start, VerticalAlign = LayoutAlign.End };
            var child = Grid.Placement.Set(new Container(), place);
            var read = Grid.Placement.Get(child);
            return Join(grid.Columns.Count, grid.Columns[1].Unit, grid.Columns[1].Value, grid.Columns[1].Minimum, grid.Columns[1].Maximum, grid.Rows[0].Unit, grid.AutoColumns.Unit, grid.AutoRows.Unit, grid.Columns[0].Unit, grid.Flow, grid.Dense, grid.HorizontalAlign, grid.VerticalAlign, read.Column, read.Row, read.ColumnSpan, read.RowSpan, read.HorizontalAlign, read.VerticalAlign,
                Grid.Placement.Clear(child), Grid.Placement.Has(child), new GridPlacement(5).Column, string.Join(",", GridTrack.Repeat(2, GridTrack.Fixed(1), GridTrack.Fixed(2)).Select(t => t.Value)), new Grid(new List<GridTrack> { GridTrack.Fixed(1) }, [GridTrack.Fixed(2)]).Rows[0].Value);
        }),
        ("overlay-and-dock-by-setter", () =>
        {
            var overlay = new Overlay { HorizontalAlign = LayoutAlign.End, VerticalAlign = LayoutAlign.Center };
            var placed = Overlay.Placement.Get(Overlay.Placement.Set(new Container(), new OverlayPlacement { HorizontalAlign = LayoutAlign.Start, VerticalAlign = LayoutAlign.End, IgnoreSize = true }));
            var dock = new Dock { LastChildFill = true };
            return Join(overlay.HorizontalAlign, overlay.VerticalAlign, placed.HorizontalAlign, placed.VerticalAlign, placed.IgnoreSize, dock.LastChildFill, Dock.Edge.Get(Dock.End(new Container())), Dock.Edge.Get(Dock.Place(new Container(), DockEdge.Bottom)), Dock.Edge.Get(new Container()));
        }),
        ("focus-by-setter", () =>
        {
            ElementHandle a = new(), b = new();
            var navigation = new FocusNavigation { Directional = true, Up = a, Down = b, Left = a, Right = b };
            var options = new FocusScopeOptions { Modal = true, RestoreFocus = false, InitialFocus = b };
            var host = Show(() => new Column(new Button { Handle = a }, new Button { Handle = b, FocusNavigation = navigation }));
            FocusScope scope;
            using (scope = b.FocusScope(options)) { host.RenderFrame(); if (!scope.IsActive) return "not active"; }
            return Join(navigation.Directional, navigation.Up == a, navigation.Down == b, navigation.Left == a, navigation.Right == b, options.Modal, options.RestoreFocus, options.InitialFocus == b, scope.IsActive);
        }),
        ("menus-and-messages-by-setter", () =>
        {
            var menu = new MenuItem { Id = "a", Text = "b", Enabled = false, Checked = true, Shortcut = new MenuShortcut { Key = "K", Modifiers = KeyModifiers.Ctrl }, Items = [MenuItem.CreateSeparator(), new MenuItem { Separator = true }] };
            var button = new MessageBoxButton { Id = 1, Text = "Yes", Default = true, Cancel = true };
            return Join(menu.Id, menu.Text, menu.Enabled, menu.Checked, menu.Shortcut?.Key, menu.Shortcut?.Modifiers.HasCtrl, menu.Items.Count, menu.Items[1].Separator, button.Id, button.Text, button.Default, button.Cancel, new MenuShortcut("Q", KeyModifiers.Alt).Modifiers.HasAlt, MenuItem.Submenu("s", "t", menu).Items[0].Id);
        }),
        ("drawing-from-lists", () => Colors(() => new Shape((p, _) =>
        {
            p.FillRects(new[] { new ElementRect(0, 0, 10, 10), new ElementRect(20, 0, 10, 10) }, Red);
            p.FillCircles(new[] { new Point(5, 30), new Point(25, 30) }, 5, Blue);
            p.Stroke = new Stroke(Red, 4);
            p.Polyline(new List<Point> { new(0, 50), new(40, 50), new(40, 90) });
            p.Stroke = new Stroke(Blue, 4);
            p.LineSmooth(new List<Point> { new(60, 10), new(60, 50), new(60, 90) });
            p.Stroke = null;
            p.Fill = Blue;
            p.MoveTo(new Point(70, 70));
            p.LineTo(new Point(100, 70));
            p.LineTo(new Point(70, 100));
            p.ClosePath();
        }) { Width = 100, Height = 100 }, 5, 5, 15, 5, 25, 5, 5, 30, 15, 30, 20, 50, 40, 80, 60, 30, 75, 75, 98, 98)),
        ("painter-values", () =>
        {
            var log = "";
            Show(() => new Shape((p, _) =>
            {
                (p.Fill, p.Stroke, p.Opacity, p.FillRule) = (Red, new Stroke(Blue, 3), 0.5, FillRule.EvenOdd);
                log = Join(p.Fill == new Paint(Red), p.Stroke?.Width, p.Stroke?.Paint == new Paint(Blue), p.Opacity, p.FillRule, N(p.MeasureText("text", new Style { FontFamily = "Test", FontSize = 20 }).Height));
                var scope = p.Transform(Transform.Rotation(5));
                scope.Dispose();
                p.Text("t", new ElementRect(0, 0, 50, 50));
            }) { Width = 50, Height = 50 }).Capture();
            return log;
        }),
        ("shader-data-from-bytes", () =>
        {
            var shader = new Shader("Internal.backdrop_blur", typeof(Container).Assembly);
            return Join(shader.SetData(0, new byte[] { 1, 2, 3, 4 }), shader.GetData(0)?.ByteLength, shader.SetData(0, (ShaderData?)null), shader.GetData(0) is null, Error(() => Shader.FromFile("missing.shader")));
        }),
        ("changing-picture-values", () =>
        {
            var picture = new DynamicImageSource(Fill(Red, 3, 2), true);
            var before = Join(picture.Width, picture.Height, picture.HasImage, picture.IsDisposed);
            picture.Dispose();
            return Join(before, picture.IsDisposed, picture.Publish(1, 1, new byte[4]));
        }),
        ("editor-by-setter", () =>
        {
            var document = new TextDocument("abc");
            var editor = new TextEditorController(document);
            var sent = 0;
            var view = new TextEditor { Controller = editor, OnSubmit = () => sent++, InputOptions = new TextInputOptions { Purpose = InputPurpose.Search, EnterAction = EnterAction.Go, AutofillHints = ["name"] } };
            var values = Join(view.Controller == editor, view.InputOptions?.Purpose, view.InputOptions?.EnterAction, view.InputOptions?.AutofillHints[0]);
            var host = Show(() => { view = new TextEditor { Controller = editor, OnSubmit = () => sent++, AutoFocus = true, Width = 100, Height = 50 }; return view; });
            host.RenderFrame();
            editor.Execute(new TextCommand(TextCommandKind.Submit));
            var log = "";
            foreach (var command in new[] { new TextCommand(TextCommandKind.BeginComposition), new TextCommand(TextCommandKind.UpdateComposition, "xy"), new TextCommand(TextCommandKind.CommitComposition, "z"), new TextCommand(TextCommandKind.BeginComposition), new TextCommand(TextCommandKind.UpdateComposition, "q"), new TextCommand(TextCommandKind.CancelComposition) }) log += $"{editor.Execute(command)}:{document.GetText()}:{editor.Composition?.Text} ";
            return Join(values, sent, log + editor.ScrollTargetX);
        }),
        ("drag-with-transfer-data", () =>
        {
            var transfer = new TransferData([new TransferRepresentation("text/plain", Encoding.UTF8.GetBytes("hi"))], []);
            var data = new DragData("x", DragEffect.Copy) { Transfer = transfer };
            Func<DragEvent, DragEffect> query = _ => DragEffect.Copy;
            Action<DragEvent> changed = _ => { };
            var target = new DropTarget(query, changed, true) { AcceptFiles = true, Formats = ["text/plain", "image/png"] };
            Func<DragStartEvent, DragData?> create = _ => data;
            Action<DragEndEvent> end = _ => { };
            var source = new DragSource(create, end);
            return Join(data.Transfer == transfer, data.OfferedFormats.Count, target.Query == query, target.Changed == changed, target.StopAncestorRouting, target.AcceptFiles, target.Formats.Count, source.Create == create, source.End == end);
        }),
        ("navigation-values", () =>
        {
            Func<bool> can = () => true;
            Action go = () => { };
            Action<BackGestureProgress> move = _ => { };
            var handler = new NavigationHandler(can, go, can, go) { OnBackProgress = move, OnBackCancelled = go };
            return Join(handler.CanGoBack == can, handler.OnBack == go, handler.CanGoForward == can, handler.OnForward == go, handler.OnBackProgress == move, handler.OnBackCancelled == go);
        }),
        ("composition-callbacks-by-setter", () =>
        {
            Action<string> input = _ => { };
            Action<TextCompositionEvent> composition = _ => { };
            Action cancel = () => { };
            Action<TextCandidateEvent> candidates = _ => { };
            var ime = new TextIme { OnInput = input, OnComposition = composition, OnCompositionCancel = cancel, OnCandidates = candidates };
            var box = new Container { Ime = ime };
            return Join(ime.OnInput == input, ime.OnComposition == composition, ime.OnCompositionCancel == cancel, ime.OnCandidates == candidates, box.Ime == ime);
        }),
        ("system-colors-and-contrast", () =>
        {
            var host = Show(() => new Container());
            host.UpdatePreferences(new PlatformPreferences { Theme = SystemTheme.Light, HighContrast = true, EventSoundsEnabled = false, AccentColor = Red, AccentLight1 = Blue, AccentLight2 = Blue, AccentLight3 = Blue, AccentDark1 = Red, AccentDark2 = Red, AccentDark3 = Red });
            host.RenderFrame();
            var now = host.Preferences;
            return Join(now.Theme, now.HighContrast, now.EventSoundsEnabled, now.AccentColor == Red, now.AccentLight1 == now.AccentLight3, now.AccentLight2 == Blue, now.AccentDark1 == now.AccentDark3, now.AccentDark2 == Red);
        }),
        ("click-a-node", () =>
        {
            var log = "";
            var host = Show(() => new Row(new Button(() => log += "a") { AccessibilityName = "a", Width = 50, Height = 50 }, new Button(() => log += "b") { AccessibilityName = "b", Width = 50, Height = 50 }));
            var node = host.Find(AccessibilityRole.Button, "b")!;
            host.Click(node);
            var hit = AccessibilityHost.HitTest(host.Window!, 25, 25)!.Value;
            host.RenderFrame();
            return Join(log, AccessibilityHost.PerformAction(host.Window!, hit, new AccessibilityActionRequest(AccessibilityAction.Activate)), log, node.Id.Value > 0, new AccessibilityId(5).Value);
        }),
        ("text-area-of-an-own-editor", () =>
        {
            var box = new ElementHandle();
            var host = Show(() => new Container { Handle = box, Focusable = true, AutoFocus = true, Width = 100, Height = 50, Ime = new TextIme(_ => { }) });
            host.RenderFrame();
            return Join(box.SetTextInputArea(new ElementRect(10, 5, 2, 20)), new ElementHandle().SetTextInputArea(new ElementRect(1, 1, 1, 1)), Error(() => box.SetTextInputArea(new ElementRect(double.NaN, 0, 1, 1))));
        }),
        ("speeds-can-be-added", () => { var sum = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4); return Join(sum.Count, sum[0], sum[1], MotionVelocity.Uniform(1).Add(MotionVelocity.Uniform(2)).Value); }),
        ("keys-of-a-theme-and-a-layout", () =>
        {
            var plain = new ThemeKey<int>();
            var given = new ThemeKey<int>(4);
            var named = new ThemeKey<int>("size", 5);
            var theme = new Theme { BasedOn = new Theme().With(given, 7) };
            var key = new LayoutKey<string>();
            var child = key.Set(new Container(), "x");
            return Join(Error(() => _ = plain.Default), given.Default, named.Name, named.Default, theme.Get(given), theme.Get(plain, 9), theme.Has(plain), theme.BasedOn is not null, Error(() => _ = key.Default), key.Get(child), key.Has(child));
        }),
        ("errors-carry-their-cause", () => { var cause = new Exception("a"); return Join(new SvgParseException("b", cause).InnerException == cause, new SvgParseException("b").Message, new GraphicsUnavailableException("c", cause).InnerException == cause, new GraphicsUnavailableException("c").Message); }),
    ];
}

using Goo;
using static Kit;

// Colors of single points in drawings that need more than a plain box.
static class Pixels
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Green = Color.Rgb(0, 255, 0), Blue = Color.Rgb(0, 0, 255);

    private static string Boxed(Action<Container> change, params int[] points) => Colors(() =>
    {
        var box = new Container { Position = PositionType.Absolute, Left = 20, Top = 20, Width = 60, Height = 60 };
        change(box);
        return box;
    }, points);

    private static string Drawn(Action<Painter> draw, params int[] points) => Colors(() => new Shape((painter, _) => draw(painter)) { Width = 100, Height = 100 }, points);

    private static void Line(Painter p, double x1, double y1, double x2, double y2, Stroke stroke)
    {
        p.Stroke = stroke;
        p.Line(x1, y1, x2, y2);
        p.Stroke = null;
    }

    // The number of dark points on a line of the picture.
    private static int Dark(Func<Blob> build, int fromX, int toX, int y)
    {
        var picture = Show(() => new Container(build()) { BackgroundColor = Color.White, AlignItems = AlignItems.Start }, 200, 200).Capture();
        return Enumerable.Range(fromX, toX - fromX).Count(x => Convert.ToInt32(Pixel(picture, x, y)[..2], 16) < 128);
    }

    // The buttons that a click at each point reaches.
    private static string Hits(Func<Action, Blob> build, params int[] points)
    {
        var hits = 0;
        var host = Show(() => new Container(build(() => hits++)) { Width = 400, Height = 300, AlignItems = AlignItems.Start });
        return Join([.. points.Chunk(2).Select(p => { var before = hits; Click(host, p[0], p[1]); return hits > before ? "hit" : "miss"; })]);
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("dashed-line", () => Drawn(p => { Line(p, 10, 20, 90, 20, new Stroke(Red, 10, dashes: [20, 10])); Line(p, 10, 50, 90, 50, new Stroke(Red, 10, StrokeCap.Round, dashes: [10, 20])); Line(p, 10, 80, 90, 80, new Stroke(Red, 10, StrokeCap.Square, dashes: [10, 20], dashOffset: 10)); },
            20, 20, 35, 20, 50, 20, 15, 50, 23, 50, 30, 50, 6, 50, 15, 80, 30, 80, 50, 80, 65, 80)),
        ("dashed-line-with-odd-and-empty-parts", () => Join(Drawn(p => { Line(p, 0, 20, 100, 20, new Stroke(Red, 10, dashes: [10])); Line(p, 0, 50, 100, 50, new Stroke(Red, 10, dashes: [10, 20, 30])); Line(p, 0, 80, 100, 80, new Stroke(Red, 10, StrokeCap.Round, dashes: [0, 20])); }, 5, 20, 15, 20, 25, 20, 5, 50, 20, 50, 45, 50, 65, 50, 80, 50, 1, 80, 10, 80, 20, 80), Error(() => new Stroke(Red, 1, dashes: [-1])), Error(() => new Stroke(Red, 1, dashes: [double.NaN])))),
        ("dashed-curve", () => { int Count(params double[] dashes) => Dark(() => new Shape((p, _) => { p.Stroke = new Stroke(Color.Black, 10, dashes: dashes); p.Circle(100, 100, 80); }) { Width = 200, Height = 200 }, 0, 200, 22); return Join(Count(1000) > Count(5, 5), Count(5, 5) > 0); }),
        ("corners-of-a-line", () =>
        {
            string Corner(StrokeJoin join, double limit = 4) => Drawn(p => { p.Stroke = new Stroke(Red, 16, StrokeCap.Butt, join, limit); p.Path(VectorPath.Parse("M20 80L50 20L80 80")); }, 50, 8, 50, 13, 50, 20);
            return Join(Corner(StrokeJoin.Miter), Corner(StrokeJoin.Miter, 1), Corner(StrokeJoin.Round), Corner(StrokeJoin.Bevel));
        }),
        ("line-with-a-fixed-width", () => Drawn(p => { using (p.Transform(Transform.Scaling(4, 4))) { Line(p, 2, 5, 20, 5, new Stroke(Red, 4, vectorEffect: VectorEffect.NonScalingStroke)); Line(p, 2, 15, 20, 15, new Stroke(Red, 4)); } }, 40, 20, 40, 25, 40, 60, 40, 66)),
        ("closed-and-open-curves", () => Drawn(p => { p.Fill = Red; p.Stroke = new Stroke(Blue, 6); p.Path(VectorPath.Parse("M20 20C20 60 80 60 80 20Z M20 80Q50 40 80 80")); }, 50, 40, 50, 20, 50, 60, 50, 75, 50, 90)),
        ("click-on-a-drawing", () => Hits(click => new Shape((p, _) => { p.Fill = Red; p.Circle(50, 50, 40); }) { Width = 100, Height = 100, OnClick = click }, 50, 50, 2, 2, 98, 50, 85, 50)),
        ("click-on-a-moved-and-cut-drawing", () => Hits(click => new Shape((p, _) =>
        {
            p.Fill = Red;
            using (p.Transform(Transform.Translation(50, 0))) p.Rect(0, 0, 20, 20);
            using (p.Clip(new ElementRect(0, 50, 20, 20))) p.Rect(0, 40, 100, 60);
            Line(p, 50, 90, 90, 90, new Stroke(Red, 8));
            p.Ellipse(new Point(80, 60), 15, 10);
        }) { Width = 100, Height = 100, OnClick = click }, 60, 10, 10, 10, 10, 60, 10, 45, 50, 60, 70, 92, 70, 80, 80, 60, 66, 51)),
        ("click-on-a-ready-made-shape", () => Hits(click => new Container(new Container { Width = 40, Height = 40 }, new Container { Height = 10 }, new Shape(VectorPath.Parse("M0 0L100 0L0 100Z")) { Width = 60, Height = 60, Fill = Red, OnClick = click, Stroke = new Stroke(Blue, 4) }) { AlignItems = AlignItems.Start }, 10, 60, 55, 105, 32, 82)),
        ("click-in-a-cut-out", () => Hits(click => new Container { Width = 100, Height = 100, OnClick = click, ClipPath = VectorPath.Parse("M50 0L100 100L0 100Z"), BackgroundColor = Red }, 50, 60, 5, 5, 95, 5, 95, 98)),
        ("click-in-round-corners", () => Hits(click => new Container(new Container { Width = 100, Height = 100, OnClick = click, BackgroundColor = Red }) { Width = 100, Height = 100, BorderRadius = 50, Overflow = Overflow.Hidden }, 50, 50, 3, 3, 97, 97, 50, 2)),
        ("click-under-many-boxes", () => { var hits = ""; var host = Show(() => new Container([.. Enumerable.Range(0, 60).Select(i => new Container { Position = PositionType.Absolute, Left = i * 5, Top = i * 3, Width = 40, Height = 40, Transform = Transform.Rotation(i * 6), OnClick = () => hits += i + " " })])); Click(host, 20, 20); Click(host, 200, 130); Click(host, 390, 10); Click(host, 315, 197); return hits; }),
        ("dotted-border-with-round-corners", () =>
        {
            int Count(BorderStyle style, double radius) => Dark(() => new Container { Width = 150, Height = 100, BorderWidth = 8, BorderColor = Color.Black, BorderStyle = style, BorderRadius = radius }, 0, 150, 4);
            return Join(Count(BorderStyle.Solid, 0), Count(BorderStyle.Dotted, 0) is > 50 and < 110, Count(BorderStyle.Dashed, 0) is > 70 and < 130, Count(BorderStyle.Solid, 40) is > 95 and < 115, Count(BorderStyle.Dotted, 40) is > 20 and < 70, Count(BorderStyle.Dashed, 40) is > 30 and < 80);
        }),
        ("different-corners", () => Boxed(box => { box.BackgroundColor = Red; box.BorderTopLeftRadius = 30; box.BorderBottomRightRadius = 30; box.BorderWidth = 4; box.BorderColor = Blue; }, 22, 22, 78, 22, 22, 78, 78, 78, 50, 50, 50, 21, 30, 30)),
        ("shadow-with-different-corners", () => Join(Boxed(box => { box.BackgroundColor = Color.White; box.BorderTopLeftRadius = 30; box.BoxShadows = [new BoxShadow(0, 0, 0, Red, 10)]; }, 12, 12, 88, 12, 50, 12, 50, 50, 5, 50), Boxed(box => { box.BorderRadius = 30; box.BoxShadows = [new BoxShadow(0, 0, 0, Red, 10, true)]; }, 25, 50, 50, 50, 21, 21))),
        ("shadow-of-a-drawing", () => Colors(() => new Shape(VectorPath.Parse("M0 0L100 0L0 100Z")) { Margin = 30, Width = 40, Height = 40, Fill = Red, BoxShadows = [new BoxShadow(20, 20, 0, Blue)] }, 35, 35, 65, 65, 55, 55, 85, 85)),
        ("shadow-of-a-turned-box", () => Boxed(box => { box.BackgroundColor = Red; box.Transform = Transform.Rotation(45); box.BoxShadows = [new BoxShadow(20, 0, 0, Blue)]; }, 50, 50, 50, 10, 60, 94, 22, 22)),
        ("outline-with-a-gap", () => Join(Boxed(box => { box.BackgroundColor = Red; box.OutlineWidth = 4; box.OutlineOffset = 6; box.OutlineColor = Blue; box.BorderRadius = 10; }, 50, 12, 50, 17, 50, 22, 11, 11), Boxed(box => { box.BackgroundColor = Red; box.OutlineWidth = 4; box.OutlineOffset = -10; box.OutlineColor = Blue; }, 50, 21, 50, 28, 50, 40))),
        ("group-that-is-half-seen", () => Colors(() => new Container(new Container { Width = 60, Height = 60, BackgroundColor = Red }, new Container { Position = PositionType.Absolute, Left = 30, Top = 30, Width = 60, Height = 60, BackgroundColor = Blue }) { Width = 100, Height = 100, Opacity = 0.5, BorderRadius = 20, Overflow = Overflow.Hidden }, 20, 20, 45, 45, 80, 80, 95, 95, 1, 1)),
        ("group-in-a-group", () => Colors(() => new Container(new Container(new Container { Width = 50, Height = 50, BackgroundColor = Red }, new Container { Width = 50, Height = 50, MarginStart = -25, BackgroundColor = Blue }) { FlexDirection = FlexDirection.Row, Opacity = 0.5 }, new Container { Height = 50, BackgroundColor = Red }) { Width = 100, Opacity = 0.5 }, 10, 10, 40, 10, 10, 60)),
        ("scrolled-picture", () =>
        {
            var area = new ElementHandle();
            var host = Show(() => new Container([.. Enumerable.Range(0, 20).Select(i => new Container { Height = 50, FlexShrink = 0, BackgroundColor = i % 2 == 0 ? Red : Blue })]) { Handle = area, Width = 100, Height = 100, Overflow = Overflow.Scroll, Scrollbar = Scrollbar.Hidden }, 100, 100);
            var log = Pixel(host.Capture(), 50, 25);
            foreach (var y in new[] { 50, 75, 110, 0 }) { area.JumpTo(null, y); host.RenderFrame(); var picture = host.Capture(); log += " " + Pixel(picture, 50, 5) + Pixel(picture, 50, 95); }
            return log;
        }),
        ("scrollbars-on-both-sides", () => { var host = Show(() => new Container(new Container { Width = 500, Height = 500, FlexShrink = 0, BackgroundColor = Color.White }) { Width = 100, Height = 100, Overflow = Overflow.Scroll, Scrollbar = new Scrollbar(Scrollbar.Always) { Thickness = 10, ThumbColor = Red, TrackColor = Blue } }, 100, 100); var picture = host.Capture(); return Join(Pixel(picture, 95, 10), Pixel(picture, 95, 80), Pixel(picture, 10, 95), Pixel(picture, 80, 95), Pixel(picture, 50, 50)); }),
        ("picture-made-small-and-large", () =>
        {
            var halves = new byte[64 * 64 * 4];
            for (var i = 0; i < halves.Length; i += 4) (halves[i], halves[i + 2], halves[i + 3]) = i / 4 % 64 < 32 ? ((byte)255, (byte)0, (byte)255) : ((byte)0, (byte)255, (byte)255);
            using var source = new ImageSource(64, 64, halves);
            return Colors(() => new Row(new Image(source) { Width = 8, Height = 8 }, new Image(source) { Width = 200, Height = 200, Fit = ContentFit.Fill }, new Image(source) { Width = 50, Height = 50, Transform = Transform.Rotation(180) }) { AlignItems = AlignItems.Start }, 1, 4, 6, 4, 30, 100, 180, 100, 215, 25, 250, 25);
        }),
        ("picture-with-round-corners", () => Colors(() => new Image(Fill(Red)) { Width = 100, Height = 100, BorderRadius = 50, Fit = ContentFit.Fill }, 50, 50, 3, 3, 97, 97)),
        ("many-parts-that-overlap", () => { var host = Show(() => new Container([.. Enumerable.Range(0, 100).Select(i => new Container { Position = PositionType.Absolute, Left = i, Top = i, Width = 100, Height = 100, BackgroundColor = Color.Rgb(i * 2, 0, 255 - i * 2), Opacity = i % 3 == 0 ? 0.5 : 1 })]) { BackgroundColor = Color.White }); var picture = host.Capture(); return Join(Pixel(picture, 5, 5), Pixel(picture, 150, 150), Pixel(picture, 198, 198), Pixel(picture, 100, 50)); }),
        ("picture-after-small-changes", () =>
        {
            var step = new State<int>(0);
            var host = Show(() => new Container(new Container { Position = PositionType.Absolute, Left = 10 + step.Value * 20, Top = 10, Width = 10, Height = 10, BackgroundColor = Red }) { BackgroundColor = Color.White }, 100, 100);
            var log = "";
            for (var i = 0; i < 4; i++) { step.Value = i; host.RenderFrame(); var picture = host.Capture(); log += string.Concat(Enumerable.Range(0, 4).Select(at => Pixel(picture, 15 + at * 20, 15) == "ff0000" ? "x" : "-")) + " "; }
            return log;
        }),
        ("text-shadow-and-outline", () =>
        {
            int Count(Action<Text> change, string color) { var picture = Show(() => { var text = new Text("M") { FontFamily = "Test", FontSize = 80, FontWeight = 900, Color = Color.Black }; change(text); return new Container(text) { BackgroundColor = Color.White, AlignItems = AlignItems.Start }; }, 150, 120).Capture(); var count = 0; for (var i = 0; i < 150 * 120; i++) if (Pixel(picture, i % 150, i / 150) == color) count++; return count; }
            return Join(Count(t => t.TextShadows = [new TextShadow(20, 0, 0, Red)], "ff0000") > 200, Count(t => { t.TextStrokeWidth = 4; t.TextStrokeColor = Blue; }, "0000ff") > 200, Count(t => t.Color = Color.Transparent, "ffffff"));
        }),
        ("shader-options", () =>
        {
            var shader = new Shader("Internal.backdrop_blur", typeof(Container).Assembly) { BackdropBlur = 4, BackdropOutset = 2, Playing = true };
            var on = Join(shader.SamplesBackdrop, shader.BackdropBlur, shader.BackdropOutset, shader.Playing);
            shader.Elapsed = TimeSpan.FromSeconds(3);
            shader.Playing = false;
            var locked = Error(() => shader.SamplesBackdrop = false);
            (shader.BackdropBlur, shader.BackdropOutset) = (0, 0);
            shader.SamplesBackdrop = false;
            return Join(on, locked, shader.Elapsed >= TimeSpan.FromSeconds(3), shader.Playing, shader.SamplesBackdrop, shader.BackdropBlur, Error(() => shader.BackdropBlur = -1), Error(() => shader.BackdropOutset = double.NaN), Error(() => shader.Elapsed = TimeSpan.FromSeconds(-1)), Error(() => new Shader("none", typeof(Container).Assembly)), Error(() => Shader.FromBytes([])));
        }),
    ];
}

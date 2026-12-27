using System.Numerics;
using Goo;
using static Kit;

static class Painting
{
    private static readonly Color Red = Color.Rgb(255, 0, 0), Green = Color.Rgb(0, 255, 0), Blue = Color.Rgb(0, 0, 255);

    // The colors at points of a drawing of 100 by 100 units.
    private static string Drawn(Action<Painter> draw, params int[] points) => Colors(() => new Shape((painter, _) => draw(painter)) { Width = 100, Height = 100 }, points);

    private static string Drawn(Action<Shape> change, params int[] points) => Colors(() =>
    {
        var shape = new Shape { Width = 100, Height = 100 };
        change(shape);
        return shape;
    }, points);

    // The colors at points of a box of 60 units at 20, 20.
    private static string Boxed(Action<Container> change, params int[] points) => Colors(() =>
    {
        var box = new Container { Position = PositionType.Absolute, Left = 20, Top = 20, Width = 60, Height = 60 };
        change(box);
        return box;
    }, points);

    public static readonly (string, Func<string>)[] Cases =
    [
        ("shape-fill-and-stroke", () => Drawn((Shape shape) => { shape.Path = VectorPath.Rect(10, 10); shape.Fill = Red; shape.Stroke = new Stroke(Blue, 10); shape.Fit = ContentFit.Fill; }, 50, 50, 5, 50, 50, 95, 15, 50)),
        ("shape-without-paint", () => Drawn((Shape shape) => shape.Path = VectorPath.Circle(), 50, 50)),
        ("shape-fit", () => string.Join(" | ", new[] { ContentFit.Fill, ContentFit.Contain, ContentFit.Cover }.Select(fit => Drawn((Shape shape) => { shape.Path = VectorPath.Rect(40, 20); shape.Fill = Red; shape.Fit = fit; }, 50, 50, 50, 5, 5, 50)))),
        ("shape-corners", () => Drawn((Shape shape) => { shape.Path = VectorPath.Rect(); shape.Fill = Red; shape.Fit = ContentFit.Fill; shape.CornerRadius = 40; }, 3, 3, 50, 50)),
        ("shape-fill-rule", () =>
        {
            string Hole(FillRule rule) => Drawn((Shape shape) => { shape.Path = VectorPath.Parse("M0 0 H100 V100 H0 Z M30 30 H70 V70 H30 Z"); shape.Fill = Red; shape.FillRule = rule; }, 50, 50, 10, 10);
            return Join(Hole(FillRule.EvenOdd), Hole(FillRule.NonZero));
        }),
        ("shape-part-of-the-stroke", () => Drawn((Shape shape) => { shape.Path = VectorPath.Parse("M0 50 H100", 100, 100); shape.Stroke = new Stroke(Red, 10); shape.StrokeStart = 0.25; shape.StrokeEnd = 0.75; }, 10, 50, 50, 50, 90, 50)),
        ("shape-stroke-under-a-transform", () =>
        {
            string Line(VectorEffect effect) => Drawn((Shape shape) => { shape.Path = VectorPath.Parse("M20 50 H80", 100, 100); shape.Stroke = new Stroke(Red, 10, vectorEffect: effect); shape.Transform = Transform.Scaling(2); }, 50, 50, 50, 42, 50, 58);
            return Join(Line(VectorEffect.None), Line(VectorEffect.NonScalingStroke));
        }),
        ("ready-made-shapes", () => string.Join(" ", new Func<Shape>[]
        {
            Shape.Circle, () => Shape.Rect(), Shape.Capsule, () => Shape.Ring(), () => Shape.Pie(0, 90), () => Shape.Polygon(6), () => Shape.Star(5), Shape.Triangle, () => Shape.Arrow(), () => Shape.FromPath("M0 0 H10 V10 H0 Z"), () => Shape.FromPath("M0 0 H10 V10 H0 Z", 20, 20)
        }.Select(make => Colors(() => { var shape = make(); shape.Width = 100; shape.Height = 100; shape.Fill = Red; return shape; }, 50, 50, 5, 5, 72, 58).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("ready-made-lines", () => string.Join(" ", new Func<Shape>[] { () => Shape.Line(new Point(0, 0), new Point(10, 10)), () => Shape.Line(new Point(0, 5), new Point(10, 5)), () => Shape.Arc(0, 180) }.Select(make => Colors(() => { var shape = make(); shape.Width = 100; shape.Height = 100; shape.Stroke = new Stroke(Red, 10); return shape; }, 50, 47, 20, 20, 50, 95).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-members", () => Colors(() => new Shape((painter, size) => painter.Rect(0, 0, size.Width / 2, size.Height)) { Width = 100, Height = 100, Fill = Red }, 25, 50, 75, 50)),
        ("draw-in-the-padding", () => Colors(() => new Shape((painter, size) => { painter.Fill = Red; painter.Rect(0, 0, size.Width, size.Height); }) { Width = 100, Height = 100, Padding = 20 }, 10, 10, 25, 25, 90, 50)),
        ("draw-shapes", () => string.Join(" ", new Action<Painter>[]
        {
            p => p.Rect(10, 10, 80, 80), p => p.Rect(new ElementRect(10, 10, 80, 80), 40), p => p.Circle(50, 50, 40), p => p.Circle(new Point(50, 50), 40), p => p.Ellipse(new Point(50, 50), 45, 10), p => p.Capsule(0, 40, 100, 20),
            p => p.Ring(new Point(50, 50), 45, 20), p => p.Pie(new Point(50, 50), 45, 0, 90), p => p.Polygon(new Point(50, 50), 45, 4), p => p.Star(new Point(50, 50), 45, 10, 4), p => p.Triangle(new Point(0, 0), new Point(100, 0), new Point(0, 100)),
            p => p.Path(VectorPath.Rect(50, 50)), p => p.Path(VectorPath.Rect(), new ElementRect(40, 40, 60, 60)), p => p.FillRects([new ElementRect(0, 0, 20, 20), new ElementRect(80, 80, 20, 20)], Red), p => p.FillCircles([new Point(50, 50)], 10, Red)
        }.Select(draw => Drawn((Painter p) => { p.Fill = Red; draw(p); }, 50, 50, 15, 15, 50, 85, 85, 85).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-lines", () => string.Join(" ", new Action<Painter>[]
        {
            p => p.Line(0, 50, 100, 50), p => p.Line(new Point(0, 0), new Point(100, 100)), p => p.Polyline([new Point(0, 50), new Point(100, 50), new Point(100, 85)]), p => p.Polyline([new Point(0, 0), new Point(100, 0), new Point(100, 100)], closed: true), p => p.LineSmooth([new Point(0, 50), new Point(50, 50), new Point(100, 50)]),
            p => p.Bezier(new Point(0, 50), new Point(30, 50), new Point(60, 50), new Point(100, 50)), p => p.Quadratic(new Point(0, 50), new Point(50, 50), new Point(100, 50)), p => p.Arc(new Point(50, 50), 35, 0, 180), p => p.Arrow(new Point(0, 50), new Point(100, 50)),
            p => { p.MoveTo(0, 50); p.LineTo(100, 50); p.LineTo(100, 85); p.LineTo(0, 85); p.ClosePath(); }, p => { p.MoveTo(new Point(0, 50)); p.CubicTo(30, 50, 60, 50, 100, 50); }, p => { p.MoveTo(0, 50); p.QuadraticTo(50, 50, 100, 50); }, p => { p.MoveTo(15, 50); p.ArcTo(35, 35, 0, false, false, 85, 50); }
        }.Select(draw => Drawn((Painter p) => { p.Stroke = new Stroke(Red, 10); draw(p); }, 50, 50, 15, 15, 50, 85, 85, 85).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-marks", () => string.Join(" ", new Action<Painter>[] { p => p.Cross(new ElementRect(0, 0, 100, 100)), p => p.Tick(new ElementRect(0, 0, 100, 100)) }.Select(draw => Drawn((Painter p) => { p.Stroke = new Stroke(Red, 10); draw(p); }, 50, 50, 25, 25, 75, 25, 42, 74).Replace("ff0000", "x").Replace("ffffff", ".").Replace(" ", "")))),
        ("draw-without-paint", () => Drawn((Painter p) => p.Rect(0, 0, 100, 100), 50, 50)),
        ("draw-clip", () => Drawn((Painter p) =>
        {
            p.Fill = Red;
            using (p.Clip(new ElementRect(0, 0, 50, 50))) p.Rect(0, 0, 100, 100);
            p.Fill = Blue;
            using (p.Clip(VectorPath.Rect(50, 50))) p.Rect(0, 0, 20, 20);
            p.Rect(90, 90, 10, 10);
        }, 10, 10, 40, 40, 60, 60, 95, 95)),
        ("draw-transform", () => Drawn((Painter p) =>
        {
            p.Fill = Red;
            using (p.Transform(Transform.Translation(50, 0))) p.Rect(0, 0, 20, 20);
            using (p.Transform(Transform.Scaling(2), new Point(50, 50))) p.Rect(40, 40, 20, 20);
            using (p.Transform(Transform.Rotation(90), new Point(50, 50))) p.Rect(0, 0, 10, 10);
            p.Rect(0, 90, 10, 10);
        }, 60, 10, 32, 32, 95, 5, 5, 95, 5, 5)),
        ("draw-opacity", () => Drawn((Painter p) => { p.Fill = Color.Black; p.Opacity = 0.5; p.Rect(0, 0, 100, 100); }, 50, 50) is "808080" or "7f7f7f" ? "half" : "wrong"),
        ("draw-text-and-pictures", () =>
        {
            var size = default(LayoutSize);
            var colors = Drawn((Painter p) =>
            {
                size = p.MeasureText("wide", new Style { FontFamily = "Test", FontSize = 20 });
                p.Image(Fill(Red), new ElementRect(50, 50, 50, 50));
                p.Text("█", new Point(0, 0), new Style { FontFamily = "Test", FontSize = 20 });
            }, 75, 75, 25, 75);
            return Join(size.Width > 30, size.Height > 15, colors);
        }),
        ("draw-bad-numbers", () =>
        {
            var errors = "";
            return Drawn((Painter p) => { p.Fill = Red; errors = Join(Error(() => p.Circle(50, 50, -50)), Error(() => p.Rect(0, 0, 0, 5)), Error(() => p.Rect(50, 50, -50, -50)), Error(() => p.Rect(0, 0, double.NaN, 1)), Error(() => p.Rect(0, 0, 9, 9, -1))); }, 25, 25) is var color ? Join(errors, color) : errors;
        }),
        ("draw-only-when-needed", () =>
        {
            var draws = 0;
            Action<Painter, LayoutSize> draw = (_, _) => draws++;
            var color = new State<Color>(Red);
            var host = Show(() => new Container(new Shape(draw) { Width = 10, Height = 10 }, Cell.Scope(() => new Container { Width = 10, Height = 10, BackgroundColor = color.Value })));
            host.Capture();
            var first = draws;
            color.Value = Blue;
            host.RenderFrame();
            host.Capture();
            return Join(first, draws);
        }),
        ("border-sides", () => Boxed(box => { box.BorderWidth = 10; box.BorderColor = new Edges<Color>(Red, Green, Blue, Color.Black); }, 50, 25, 75, 50, 50, 75, 25, 50, 50, 50)),
        ("border-start-and-end", () => Boxed(box => { box.BorderStartWidth = 10; box.BorderStartColor = Red; box.BorderEndWidth = 10; box.BorderEndColor = Blue; box.Direction = Direction.RightToLeft; }, 25, 50, 75, 50, 50, 25)),
        ("border-dashes", () => Boxed(box => { box.BorderWidth = 10; box.BorderColor = Red; box.BorderStyle = BorderStyle.Dashed; }, 50, 50).Length == 6 && Boxed(box => { box.BorderWidth = 10; box.BorderColor = Red; box.BorderStyle = BorderStyle.Dashed; }, [.. Enumerable.Range(20, 60).SelectMany(x => new[] { x, 25 })]).Contains("ffffff") ? "gaps" : "solid"),
        ("border-hides-the-content-below", () => Boxed(box => { box.BackgroundColor = Red; box.BorderWidth = 10; box.BorderColor = Blue; box.BorderRadius = 30; }, 22, 22, 25, 50, 50, 50)),
        ("outline", () => Boxed(box => { box.OutlineWidth = 4; box.OutlineColor = Red; box.OutlineOffset = 5; }, 13, 50, 18, 50, 25, 50)),
        ("shadow", () => Boxed(box => { box.BackgroundColor = Red; box.BoxShadow = new BoxShadow(10, 0, 0, Blue, 2); }, 50, 50, 85, 50, 95, 50, 85, 19)),
        ("shadow-inside", () => Boxed(box => { box.BackgroundColor = Red; box.BoxShadow = new BoxShadow(10, 0, 0, Blue, inset: true); }, 25, 50, 50, 50, 15, 50)),
        ("shadows-in-order", () => Boxed(box => box.BoxShadows = [new BoxShadow(60, 0, 0, Red), new BoxShadow(70, 0, 0, Blue)], 85, 50, 145, 50)),
        ("gradient-direction", () => string.Join(" ", new[] { 0, 90, 180, 270 }.Select(angle => Boxed(box => box.BackgroundGradient = new LinearGradient(angle, new GradientStop(0.5, Red), new GradientStop(0.5, Blue)), 22, 50, 50, 22)))),
        ("gradient-stops", () => Boxed(box => box.BackgroundGradient = new LinearGradient(180, new GradientStop(0.5, Red), new GradientStop(0.5, Blue)), 50, 45, 50, 55)),
        ("gradient-with-a-large-angle", () => Boxed(box => box.BackgroundGradient = new LinearGradient(2e38, Red, Red), 50, 50)),
        ("gradient-from-the-center", () => Boxed(box => box.BackgroundGradient = new RadialGradient(0.5, 0.5, 0.5, new GradientStop(0.5, Red), new GradientStop(0.5, Blue)), 50, 50, 50, 25, 21, 21)),
        ("opacity-of-a-group", () =>
        {
            var both = Boxed(box => { box.Opacity = 0.5; box.BackgroundColor = Color.Black; box.Children = [new Container { Width = 30, Height = 30, BackgroundColor = Color.Black }]; }, 25, 25, 70, 70).Split(' ');
            return Join(both[0] == both[1], both[0] != "000000");
        }),
        ("blend-modes", () => string.Join(" ", Enum.GetValues<BlendMode>().Select(mode => $"{mode}:{Colors(() => new Container(new Container { Position = PositionType.Absolute, Inset = 0, BackgroundColor = Color.Rgb(200, 100, 50) }, new Container { Position = PositionType.Absolute, Inset = 0, BackgroundColor = Color.Rgb(50, 100, 200), BlendMode = mode }) { Width = 50, Height = 50 }, 25, 25)}"))),
        ("clip-path", () => Boxed(box => { box.BackgroundColor = Red; box.ClipPath = VectorPath.Parse("M0 0 H10 V10 Z", 10, 10); box.ClipPathFit = ContentFit.Fill; }, 70, 30, 30, 70)),
        ("clip-of-rounded-corners", () => Boxed(box => { box.BorderRadius = 30; box.Overflow = Overflow.Hidden; box.Children = [new Container { Width = 60, Height = 60, BackgroundColor = Red }]; }, 22, 22, 50, 50)),
        ("clip-of-a-rotated-box", () => Boxed(box => { box.Overflow = Overflow.Hidden; box.Transform = Transform.Rotation(45); box.Children = [new Container { Width = 200, Height = 200, FlexShrink = 0, BackgroundColor = Red }]; }, 50, 50, 22, 22, 50, 12)),
        ("transform-order", () => Boxed(box => { box.BackgroundColor = Red; box.Transform = new Transform(100, 0, 90, 1, 2, 1); }, 150, 50, 150, 2, 50, 50, 190, 50)),
        ("transform-origin", () => Boxed(box => { box.BackgroundColor = Red; box.Transform = Transform.Scaling(0.5); box.TransformOriginX = 0; box.TransformOriginY = 0; }, 25, 25, 55, 55)),
        ("fade-at-the-edges", () =>
        {
            var colors = Boxed(box => { box.Overflow = Overflow.Hidden; box.OverflowFade = Edges.Vertical(20); box.Children = [new Container { Width = 60, Height = 200, FlexShrink = 0, BackgroundColor = Color.Black }]; }, 50, 50, 50, 78).Split(' ');
            return Join(colors[0], colors[1] != "000000");
        }),
        ("backdrop-blur", () =>
        {
            var edge = Colors(() => new Container(new Container { Position = PositionType.Absolute, Width = 50, Height = 100, BackgroundColor = Color.Black }, new Container { Position = PositionType.Absolute, Width = 100, Height = 100, BackdropBlur = 10 }) { Width = 100, Height = 100 }, 47, 50, 53, 50).Split(' ');
            return Join(edge[0] != "000000", edge[1] != "ffffff");
        }),
        ("pixel-edges-are-sharp", () =>
        {
            var host = Show(new Page(() => new Container(new Container { Position = PositionType.Absolute, Left = 10.3, Top = 10.3, Width = 20, Height = 20, BorderWidth = 1, BorderColor = Color.Black }) { Width = 100, Height = 100, BackgroundColor = Color.White }), 100, 100, 1.5);
            var picture = host.Capture();
            var colors = new HashSet<string>();
            for (var y = 0; y < 60; y++) colors.Add(Pixel(picture, 30, y));
            return string.Join(" ", colors.Order());
        }),
        ("capture-formats", () =>
        {
            var picture = Show(new Page(() => new Container { Flex = 1, BackgroundColor = Red }), 20, 10, 2).Capture();
            var copy = ImageSource.FromBytes(picture.EncodePng());
            return Join(picture.Width, picture.Height, picture.RowBytes, picture.Pixels.Length, copy.Width, copy.Height, picture.ToImageSource().Width, picture.IsDegraded);
        }),
        ("offscreen-render", () =>
        {
            using var session = OffscreenRenderSession.Create()!;
            WindowCapture Render(OffscreenRenderOptions options, Func<Blob> build)
            {
                var task = session.RenderAsync(new Page(build), options);
                SpinWait.SpinUntil(() => { session.Service(); return task.IsCompleted; }, 5000);
                return task.Result!;
            }
            var small = Render(new OffscreenRenderOptions(new LayoutSize(20, 10), 2), () => new Container { Width = 10, Height = 10, BackgroundColor = Red });
            var filled = Render(OffscreenRenderOptions.FromPixels(30, 30, background: Blue), () => new Container());
            return Join(small.Width, small.Height, Pixel(small, 5, 5), small.Pixels[^1], filled.Width, Pixel(filled, 15, 15), session.RenderingDevice.Kind);
        }),
        ("offscreen-error", () =>
        {
            using var session = OffscreenRenderSession.Create()!;
            var task = session.RenderAsync(new Page(() => throw new FormatException()), new OffscreenRenderOptions(new LayoutSize(20, 10)));
            SpinWait.SpinUntil(() => { session.Service(); return task.IsCompleted; }, 5000);
            return task.Exception?.InnerException?.GetType().Name ?? "None";
        }),
    ];
}

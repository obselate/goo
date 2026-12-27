using Goo;
using static Kit;

static class Motions
{
    private static readonly TimeSpan Second = TimeSpan.FromSeconds(1);

    // Runs an animation from 0 to 100 and reads its value after some frames of 1/60 second.
    private static string Play(Func<double, double, double, Simulation> how, params int[] frames)
    {
        var page = new Page();
        var host = Show(page);
        var anim = page.Move(0.0, _ => { });
        anim.To(100, how);
        var values = new List<string>();
        var at = 0;
        foreach (var frame in frames)
        {
            Frames(host, frame - at);
            at = frame;
            values.Add(N(anim.Value));
        }
        return Join([.. values, anim.IsRunning]);
    }

    // The width or another number of a box while a change of 1 second runs.
    private static string Change(Action<Container, bool> set, Func<ElementHandle, double> read)
    {
        var box = new ElementHandle();
        var on = new State<bool>(false);
        var host = Show(() =>
        {
            var element = new Container { Handle = box, Width = 100, Height = 100, TransitionDuration = Second, TransitionEasing = Easing.Linear };
            set(element, on.Value);
            return new Container(element) { AlignItems = AlignItems.Start };
        });
        var before = N(read(box));
        on.Value = true;
        host.RenderFrame();
        Frames(host, 30);
        var half = read(box);
        Frames(host, 40);
        return Join(before, N(Math.Round(half / 5) * 5), N(read(box)));
    }

    public static readonly (string, Func<string>)[] Cases =
    [
        ("anim-easings", () => Join(Play(Motion.Tween(Second), 30, 60, 90), "|", Play(Motion.Tween(Second, Easing.EaseIn), 30, 90), "|", Play(Motion.Tween(Second, Easing.EaseOut), 30, 90), "|", Play(Motion.Tween(Second, Easing.EaseInOut), 30, 90))),
        ("anim-delay", () => Play(Motion.Delay(TimeSpan.FromMilliseconds(500), Motion.Tween(Second)), 30, 60, 120)),
        ("anim-of-each-axis", () =>
        {
            var page = new Page();
            var host = Show(page);
            var anim = page.Move(new Point(), _ => { });
            anim.Play(new Point(), new Point(10, 10), Motion.Tween(Second), Motion.Tween(Second * 3));
            Frames(host, 90);
            return Join(N(anim.Value.X), anim.Value.Y < 6, anim.IsRunning, N(anim.Target.Y));
        }),
        ("anim-set-and-snap", () =>
        {
            var page = new Page();
            var host = Show(page);
            var anim = page.Move(1.0, _ => { });
            anim.To(100, Motion.Tween(Second));
            Frames(host, 30);
            anim.Snap(7);
            host.RenderFrame();
            return Join(N(anim.Value), N(anim.Target), anim.IsRunning, N(anim.Velocity.Value));
        }),
        ("anim-pause-and-seek", () =>
        {
            var page = new Page();
            var host = Show(page);
            var anim = page.Move(0.0, _ => { });
            var idle = Error(() => anim.Seek(Second));
            anim.To(100, Motion.Tween(Second));
            Frames(host, 30);
            anim.Pause();
            var paused = anim.Value;
            Frames(host, 30);
            var same = anim.Value == paused && anim.IsPaused;
            anim.Seek(TimeSpan.FromMilliseconds(250));
            var seek = N(anim.Value);
            anim.Resume();
            Frames(host, 60);
            return Join(idle, same, seek, N(anim.Value));
        }),
        ("anim-completed", () =>
        {
            var log = "";
            var page = new Page();
            var host = Show(page);
            var anim = page.Move(0.0);
            anim.Completed += reason => log += $"{reason} ";
            anim.To(1, Motion.Tween(TimeSpan.FromMilliseconds(100)));
            Frames(host, 30);
            host.UpdatePreferences(new PlatformPreferences { ReducedMotion = true });
            anim.To(2, Motion.Tween(Second));
            Frames(host, 2);
            return Join(log.TrimEnd(), N(anim.Value));
        }),
        ("anim-of-colors-and-points", () =>
        {
            var page = new Page();
            var host = Show(page);
            var color = page.Move(Color.Black, _ => { });
            var point = page.Move(new Point(0, 10), _ => { });
            color.To(Color.White, Motion.Tween(Second));
            point.To(new Point(10, 0), Motion.Tween(Second));
            Frames(host, 70);
            return Join(color.Value == Color.White, N(point.Value.X), N(point.Value.Y));
        }),
        ("anim-rebuilds-its-reader", () =>
        {
            Anim<double> anim = null!;
            var page = new Page(() => new Text(N(anim.Value)));
            anim = page.Move(1.0);
            var host = Show(page);
            anim.Snap(5);
            host.RenderFrame();
            return Shown(host);
        }),
        ("anim-stops-with-its-cell", () =>
        {
            var child = new Page();
            var shown = new State<bool>(true);
            var host = Show(() => shown.Value ? Cell.Mount(() => child) : new Container());
            var anim = child.Move(0.0);
            shown.Value = false;
            host.RenderFrame();
            return Join(anim.IsDisposed, Error(() => anim.To(5)));
        }),
        ("anim-draws-without-a-build", () =>
        {
            Anim<Color> anim = null!;
            var page = new Page(() => new Container { Width = 50, Height = 50, BackgroundColor = Color.White, Animated = new AnimatedStyle { BackgroundColor = anim } });
            anim = page.Move(Color.White);
            var host = Show(page);
            anim.Snap(Color.Rgb(255, 0, 0));
            host.RenderFrame();
            return Join(Pixel(host.Capture(), 10, 10), page.Builds);
        }),
        ("anim-of-the-transform", () =>
        {
            Anim<Point> move = null!;
            Anim<double> scale = null!, turn = null!;
            var box = new ElementHandle();
            var page = new Page(() => new Container(new Container { Handle = box, Width = 40, Height = 20, Animated = new AnimatedStyle { Translate = move, Scale = scale, Rotate = turn } }) { AlignItems = AlignItems.Start });
            (move, scale, turn) = (page.Move(new Point()), page.Move(1.0), page.Move(0.0));
            var host = Show(page);
            string At() { host.RenderFrame(); return Box(box); }
            move.Snap(new Point(100, 50));
            var moved = At();
            scale.Snap(2);
            var scaled = At();
            scale.Snap(1);
            turn.Snap(90);
            return Join(moved, scaled, At());
        }),
        ("anim-of-other-paint", () =>
        {
            Anim<Color> border = null!, fill = null!;
            Anim<Length> radius = null!;
            Anim<double> opacity = null!;
            var page = new Page(() => new Container(
                new Container { Width = 100, Height = 100, BorderWidth = 10, BorderColor = Color.Black, Animated = new AnimatedStyle { BorderColor = border } },
                new Container { Width = 100, Height = 100, BackgroundColor = Color.Black, Animated = new AnimatedStyle { BorderRadius = radius, Opacity = opacity } },
                new Shape(VectorPath.Rect(), Color.Black) { Width = 50, Height = 50, Animated = new AnimatedStyle { Fill = fill } }) { Width = 400, Height = 300, BackgroundColor = Color.White });
            (border, fill, radius, opacity) = (page.Move(Color.Black), page.Move(Color.Black), page.Move(Length.Px(0)), page.Move(1.0));
            var host = Show(page);
            border.Snap(Color.Rgb(255, 0, 0));
            fill.Snap(Color.Rgb(0, 255, 0));
            radius.Snap(50);
            opacity.Snap(0);
            host.RenderFrame();
            var hidden = host.Capture();
            opacity.Snap(1);
            host.RenderFrame();
            var picture = host.Capture();
            return Join(Pixel(picture, 5, 50), Pixel(hidden, 50, 150), Pixel(picture, 50, 150), Pixel(picture, 3, 103), Pixel(picture, 25, 225));
        }),
        ("own-simulation", () => Play((from, to, velocity) => new Jump(from, to), 1, 30, 70)),
        ("motion-speed", () =>
        {
            Motion.TimeScale = 0.5;
            try { return Play(Motion.Tween(Second), 60); }
            finally { Motion.TimeScale = 1; }
        }),
        ("motion-between-extremes", () => N(Motion.Tween(Second)(double.MaxValue, -double.MaxValue, 0).Position(TimeSpan.FromMilliseconds(500)))),
        ("motion-parts", () =>
        {
            var velocity = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4);
            var converter = new MotionConverter<double>(1, (value, parts) => parts[0] = value * 2, parts => parts[0] / 2);
            return Join(velocity.Count, velocity[1], MotionVelocity.Uniform(5).Value, converter.Dimensions, converter.Write([10.0]));
        }),
        ("change-of-width", () => Change((box, on) => box.Width = on ? 200 : 100, box => box.BorderBox.Width)),
        ("change-of-one-property", () => Change((box, on) => { box.Width = on ? 200 : 100; box.TransitionProperties = [TransitionProperty.Height]; }, box => box.BorderBox.Width)),
        ("change-after-a-delay", () => Change((box, on) => { box.Width = on ? 200 : 100; box.TransitionDelay = TimeSpan.FromSeconds(10); }, box => box.BorderBox.Width)),
        ("change-of-the-transform", () => Change((box, on) => { box.FontSize = 10; box.Transform = Transform.Translation(on ? Length.Em(2) : Length.Em(0), 0); }, box => box.RawBorderBox.X)),
        ("change-without-motion", () =>
        {
            var box = new ElementHandle();
            var width = new State<int>(100);
            var host = Show(() => new Container { Handle = box, Width = width.Value, Height = 10, AlignSelf = AlignSelf.Start, TransitionDuration = Second });
            host.UpdatePreferences(new PlatformPreferences { ReducedMotion = true });
            width.Value = 200;
            Frames(host, 2);
            return N(box.BorderBox.Width);
        }),
        ("change-of-the-place", () =>
        {
            ElementHandle a = new(), b = new();
            var swap = new State<bool>(false);
            var transition = new LayoutTransition(Second, Easing.Linear);
            Blob Make(ElementHandle handle, string key) => new Container { Key = key, Handle = handle, Width = 100, Height = 10, LayoutTransition = transition };
            var host = Show(() => new Row(swap.Value ? [Make(b, "b"), Make(a, "a")] : [Make(a, "a"), Make(b, "b")]));
            host.RenderFrame();
            swap.Value = true;
            host.RenderFrame();
            Frames(host, 30);
            var half = Math.Round(a.BorderBox.X / 10) * 10;
            Frames(host, 40);
            return Join(N(half), N(a.BorderBox.X), N(b.BorderBox.X));
        }),
        ("window-size-does-not-animate", () =>
        {
            var box = new ElementHandle();
            var host = Show(() => new Container { Handle = box, Flex = 1, LayoutTransition = new LayoutTransition(Second) });
            host.RenderFrame();
            host.Resize(200, 100, 200, 100);
            host.RenderFrame();
            return Box(box);
        }),
        ("theme-change-over-time", () =>
        {
            var host = Show(() => new Container { Flex = 1 });
            var window = host.Window!;
            window.Theme = new Theme { Container = new Style { BackgroundColor = Color.Black } };
            host.RenderFrame();
            window.SetTheme(new Theme { Container = new Style { BackgroundColor = Color.White } }, Motion.Tween(Second));
            Frames(host, 30);
            var half = Pixel(host.Capture(), 5, 5);
            Frames(host, 40);
            return Join(half != "000000" && half != "ffffff", Pixel(host.Capture(), 5, 5));
        }),
        ("still-page-needs-no-frame", () =>
        {
            var state = new State<int>(0);
            var host = Show(() => new Container(new Container(new Text($"{state.Value}")) { Visibility = Visibility.Hidden }));
            Frames(host, 5);
            var idle = host.NextFrameDelay;
            state.Value = 1;
            var changed = host.NextFrameDelay;
            return Join(idle is null || idle > Second, changed == TimeSpan.Zero);
        }),
    ];
}

// Jumps to the end after half a second.
sealed class Jump(double from, double to) : Simulation
{
    private static readonly TimeSpan At = TimeSpan.FromMilliseconds(500);

    public override double Position(TimeSpan elapsed) => elapsed < At ? from : to;
    public override double Velocity(TimeSpan elapsed) => 0;
    public override bool Done(TimeSpan elapsed) => elapsed >= At;
}

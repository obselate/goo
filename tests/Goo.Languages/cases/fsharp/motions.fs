module Motions

// A page and the animations that it reads are recursive values.
#nowarn "40"

open System
open Goo
open type Kit

// Jumps to the end after half a second.
type Jump(start: float, target: float) =
    inherit Simulation()
    let at = TimeSpan.FromMilliseconds 500L
    override _.Position elapsed = if elapsed < at then start else target
    override _.Velocity _ = 0
    override _.Done elapsed = elapsed >= at

let second = TimeSpan.FromSeconds 1L

// Runs an animation from 0 to 100 and reads its value after some frames of 1/60 second.
let play (how: Func<float, float, float, Simulation>) frames =
    let page = Page()
    let host = ShowCell page
    let anim = page.Move(0.0, ignore)
    anim.To(100, how)
    let values = [ for before, frame in List.pairwise (0 :: frames) do
                       Frames(host, frame - before)
                       N anim.Value ]
    Join(String.concat " " values, anim.IsRunning)

// The width or another number of a box while a change of 1 second runs.
let change (set: Container -> bool -> unit) (read: ElementHandle -> float) =
    let box = ElementHandle()
    let on = State<bool> false
    let host = Show(fun () ->
        let element = Container(Handle = box, Width = 100, Height = 100, TransitionDuration = second, TransitionEasing = Easing.Linear)
        set element on.Value
        Container(element, AlignItems = AlignItems.Start))
    let before = N(read box)
    on.Value <- true
    host.RenderFrame()
    Frames(host, 30)
    let half = read box
    Frames(host, 40)
    Join(before, N(Math.Round(half / 5.0) * 5.0), N(read box))

let cases : (string * (unit -> string)) list = [
    "anim-easings", fun () ->
        Join(play (Motion.Tween second) [ 30; 60; 90 ], "|", play (Motion.Tween(second, Easing.EaseIn)) [ 30; 90 ], "|", play (Motion.Tween(second, Easing.EaseOut)) [ 30; 90 ], "|",
            play (Motion.Tween(second, Easing.EaseInOut)) [ 30; 90 ])
    "anim-delay", fun () -> play (Motion.Delay(TimeSpan.FromMilliseconds 500L, Motion.Tween second)) [ 30; 60; 120 ]
    "anim-of-each-axis", fun () ->
        let page = Page()
        let host = ShowCell page
        let anim = page.Move(Point(), ignore)
        anim.Play(Point(), Point(10, 10), Motion.Tween second, Motion.Tween(second * 3.0))
        Frames(host, 90)
        Join(N anim.Value.X, anim.Value.Y < 6.0, anim.IsRunning, N anim.Target.Y)
    "anim-set-and-snap", fun () ->
        let page = Page()
        let host = ShowCell page
        let anim = page.Move(1.0, ignore)
        anim.To(100, Motion.Tween second)
        Frames(host, 30)
        anim.Snap 7
        host.RenderFrame()
        Join(N anim.Value, N anim.Target, anim.IsRunning, N anim.Velocity.Value)
    "anim-pause-and-seek", fun () ->
        let page = Page()
        let host = ShowCell page
        let anim = page.Move(0.0, ignore)
        let idle = Error(fun () -> anim.Seek second)
        anim.To(100, Motion.Tween second)
        Frames(host, 30)
        anim.Pause()
        let paused = anim.Value
        Frames(host, 30)
        let same = anim.Value = paused && anim.IsPaused
        anim.Seek(TimeSpan.FromMilliseconds 250L)
        let seek = N anim.Value
        anim.Resume()
        Frames(host, 60)
        Join(idle, same, seek, N anim.Value)
    "anim-completed", fun () ->
        let log = Collections.Generic.List<string>()
        let page = Page()
        let host = ShowCell page
        let anim = page.Move 0.0
        anim.add_Completed(fun reason -> log.Add $"{reason}")
        anim.To(1, Motion.Tween(TimeSpan.FromMilliseconds 100L))
        Frames(host, 30)
        host.UpdatePreferences(PlatformPreferences(ReducedMotion = true))
        anim.To(2, Motion.Tween second)
        Frames(host, 2)
        Join(String.Join(" ", log), N anim.Value)
    "anim-of-colors-and-points", fun () ->
        let page = Page()
        let host = ShowCell page
        let color = page.Move(Color.Black, ignore)
        let point = page.Move(Point(0, 10), ignore)
        color.To(Color.White, Motion.Tween second)
        point.To(Point(10, 0), Motion.Tween second)
        Frames(host, 70)
        Join((color.Value = Color.White), N point.Value.X, N point.Value.Y)
    "anim-rebuilds-its-reader", fun () ->
        let rec page: Page = Page(fun () -> Text(N anim.Value))
        and anim: Anim<float> = page.Move 1.0
        let host = ShowCell page
        anim.Snap 5
        host.RenderFrame()
        Shown host
    "anim-stops-with-its-cell", fun () ->
        let child = Page()
        let shown = State<bool> true
        let host = Show(fun () -> if shown.Value then Cell.Mount<Page>(fun () -> child) else Container())
        let anim = child.Move 0.0
        shown.Value <- false
        host.RenderFrame()
        Join(anim.IsDisposed, Error(fun () -> anim.To 5))
    "anim-draws-without-a-build", fun () ->
        let rec page: Page = Page(fun () -> Container(Width = 50, Height = 50, BackgroundColor = Color.White, Animated = AnimatedStyle(BackgroundColor = anim)))
        and anim: Anim<Color> = page.Move Color.White
        let host = ShowCell page
        anim.Snap(Color.Rgb(255, 0, 0))
        host.RenderFrame()
        Join(Pixel(host.Capture(), 10, 10), page.Builds)
    "anim-of-the-transform", fun () ->
        let box = ElementHandle()
        let rec page: Page =
            Page(fun () -> Container(Container(Handle = box, Width = 40, Height = 20, Animated = AnimatedStyle(Translate = move, Scale = scale, Rotate = turn)), AlignItems = AlignItems.Start))
        and move: Anim<Point> = page.Move(Point())
        and scale: Anim<float> = page.Move 1.0
        and turn: Anim<float> = page.Move 0.0
        let host = ShowCell page
        let at () =
            host.RenderFrame()
            Box box
        move.Snap(Point(100, 50))
        let moved = at ()
        scale.Snap 2
        let scaled = at ()
        scale.Snap 1
        turn.Snap 90
        Join(moved, scaled, at ())
    "anim-of-other-paint", fun () ->
        let rec page: Page =
            Page(fun () ->
                Container(
                    Container(Width = 100, Height = 100, BorderWidth = 10, BorderColor = Color.Black, Animated = AnimatedStyle(BorderColor = border)),
                    Container(Width = 100, Height = 100, BackgroundColor = Color.Black, Animated = AnimatedStyle(BorderRadius = radius, Opacity = opacity)),
                    Shape(VectorPath.Rect(), Color.Black, Width = 50, Height = 50, Animated = AnimatedStyle(Fill = fill)),
                    Width = 400,
                    Height = 300,
                    BackgroundColor = Color.White))
        and border: Anim<Color> = page.Move Color.Black
        and fill: Anim<Color> = page.Move Color.Black
        and radius: Anim<Length> = page.Move(Length.Px 0)
        and opacity: Anim<float> = page.Move 1.0
        let host = ShowCell page
        border.Snap(Color.Rgb(255, 0, 0))
        fill.Snap(Color.Rgb(0, 255, 0))
        radius.Snap 50
        opacity.Snap 0
        host.RenderFrame()
        let hidden = host.Capture()
        opacity.Snap 1
        host.RenderFrame()
        let picture = host.Capture()
        Join(Pixel(picture, 5, 50), Pixel(hidden, 50, 150), Pixel(picture, 50, 150), Pixel(picture, 3, 103), Pixel(picture, 25, 225))
    "own-simulation", fun () -> play (Func<_, _, _, _>(fun start target _ -> Jump(start, target))) [ 1; 30; 70 ]
    "motion-speed", fun () ->
        Motion.TimeScale <- 0.5
        try play (Motion.Tween second) [ 60 ]
        finally Motion.TimeScale <- 1
    "motion-between-extremes", fun () -> N(Motion.Tween(second).Invoke(Double.MaxValue, -Double.MaxValue, 0).Position(TimeSpan.FromMilliseconds 500L))
    "motion-parts", fun () ->
        let velocity = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
        let converter = MotionConverter<float>(1, (fun value parts -> parts[0] <- value * 2.0), (fun parts -> parts[0] / 2.0))
        Join(velocity.Count, velocity[1], MotionVelocity.Uniform(5).Value, converter.Dimensions, converter.Write(ReadOnlySpan [| 10.0 |]))
    "change-of-width", fun () -> change (fun box on -> box.Width <- if on then 200 else 100) _.BorderBox.Width
    "change-of-one-property", fun () ->
        let set (box: Container) on =
            box.Width <- if on then 200 else 100
            box.TransitionProperties <- [| TransitionProperty.Height |]
        change set _.BorderBox.Width
    "change-after-a-delay", fun () ->
        let set (box: Container) on =
            box.Width <- if on then 200 else 100
            box.TransitionDelay <- TimeSpan.FromSeconds 10L
        change set _.BorderBox.Width
    "change-of-the-transform", fun () ->
        let set (box: Container) on =
            box.FontSize <- 10
            box.Transform <- Transform.Translation((if on then Length.Em 2 else Length.Em 0), 0)
        change set _.RawBorderBox.X
    "change-without-motion", fun () ->
        let box = ElementHandle()
        let width = State<int> 100
        let host = Show(fun () -> Container(Handle = box, Width = width.Value, Height = 10, AlignSelf = AlignSelf.Start, TransitionDuration = second))
        host.UpdatePreferences(PlatformPreferences(ReducedMotion = true))
        width.Value <- 200
        Frames(host, 2)
        N box.BorderBox.Width
    "change-of-the-place", fun () ->
        let a, b = ElementHandle(), ElementHandle()
        let swap = State<bool> false
        let transition = LayoutTransition(second, Easing.Linear)
        let make handle key : Blob = Container(Key = key, Handle = handle, Width = 100, Height = 10, LayoutTransition = transition)
        let host = Show(fun () -> Row(if swap.Value then [| make b "b"; make a "a" |] else [| make a "a"; make b "b" |]))
        host.RenderFrame()
        swap.Value <- true
        host.RenderFrame()
        Frames(host, 30)
        let half = Math.Round(a.BorderBox.X / 10.0) * 10.0
        Frames(host, 40)
        Join(N half, N a.BorderBox.X, N b.BorderBox.X)
    "window-size-does-not-animate", fun () ->
        let box = ElementHandle()
        let host = Show(fun () -> Container(Handle = box, Flex = 1, LayoutTransition = LayoutTransition second))
        host.RenderFrame()
        host.Resize(200, 100, 200, 100)
        host.RenderFrame()
        Box box
    "theme-change-over-time", fun () ->
        let host = Show(fun () -> Container(Flex = 1))
        let window = host.Window
        window.Theme <- Theme(Container = Style(BackgroundColor = Color.Black))
        host.RenderFrame()
        window.SetTheme(Theme(Container = Style(BackgroundColor = Color.White)), Motion.Tween second)
        Frames(host, 30)
        let half = Pixel(host.Capture(), 5, 5)
        Frames(host, 40)
        Join(half <> "000000" && half <> "ffffff", Pixel(host.Capture(), 5, 5))
    "still-page-needs-no-frame", fun () ->
        let state = State<int> 0
        let host = Show(fun () -> Container(Container(Text $"{state.Value}", Visibility = Visibility.Hidden)))
        Frames(host, 5)
        let idle = host.NextFrameDelay
        state.Value <- 1
        let changed = host.NextFrameDelay
        Join(not idle.HasValue || idle.Value > second, (changed = Nullable TimeSpan.Zero))
]

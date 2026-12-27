package GooCases

import Goo
import System
import System.Collections.Generic

shared class Motions {
    private let Second TimeSpan = TimeSpan.FromSeconds(1)

    // Runs an animation from 0 to 100 and reads its value after some frames of 1/60 second.
    private func Play(how Func[float64, float64, float64, Simulation], frames ...int32) string {
        let page = Page{}
        let host = Show(page)
        let anim = page.Move(0.0, _ -> { })
        anim.To(100, how)
        let values = List[string]{}
        var at = 0
        for frame in frames {
            Frames(host, frame - at)
            at = frame
            values.Add(N(anim.Value))
        }
        return Join(string.Join(" ", values), anim.IsRunning)
    }

    // The width or another number of a box while a change of 1 second runs.
    private func Change(set Action[Container, bool], read Func[ElementHandle, float64]) string {
        let box = ElementHandle{}
        let on = State[bool](false)
        let host = Show(() -> {
            let element = Container{ Handle: box, Width: 100, Height: 100, TransitionDuration: Second, TransitionEasing: Easing.Linear }
            set(element, on.Value)
            return Container{ AlignItems: AlignItems.Start, element }
        })
        let before = N(read(box))
        on.Value = true
        host.RenderFrame()
        Frames(host, 30)
        let half = read(box)
        Frames(host, 40)
        return Join(before, N(Math.Round(half / 5) * 5), N(read(box)))
    }

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("anim-easings", () -> Join(Play(Motion.Tween(Second), 30, 60, 90), "|", Play(Motion.Tween(Second, Easing.EaseIn), 30, 90), "|", Play(Motion.Tween(Second, Easing.EaseOut), 30, 90), "|", Play(Motion.Tween(Second, Easing.EaseInOut), 30, 90))),
        ("anim-delay", () -> Play(Motion.Delay(TimeSpan.FromMilliseconds(500), Motion.Tween(Second)), 30, 60, 120)),
        ("anim-of-each-axis", () -> {
            let page = Page{}
            let host = Show(page)
            let anim = page.Move(Point{}, _ -> { })
            anim.Play(Point{}, Point(10, 10), Motion.Tween(Second), Motion.Tween(Second * 3))
            Frames(host, 90)
            return Join(N(anim.Value.X), anim.Value.Y < 6, anim.IsRunning, N(anim.Target.Y))
        }),
        ("anim-set-and-snap", () -> {
            let page = Page{}
            let host = Show(page)
            let anim = page.Move(1.0, _ -> { })
            anim.To(100, Motion.Tween(Second))
            Frames(host, 30)
            anim.Snap(7)
            host.RenderFrame()
            return Join(N(anim.Value), N(anim.Target), anim.IsRunning, N(anim.Velocity.Value))
        }),
        ("anim-pause-and-seek", () -> {
            let page = Page{}
            let host = Show(page)
            let anim = page.Move(0.0, _ -> { })
            let idle = Error(() -> anim.Seek(Second))
            anim.To(100, Motion.Tween(Second))
            Frames(host, 30)
            anim.Pause()
            let paused = anim.Value
            Frames(host, 30)
            let same = anim.Value == paused && anim.IsPaused
            anim.Seek(TimeSpan.FromMilliseconds(250))
            let seek = N(anim.Value)
            anim.Resume()
            Frames(host, 60)
            return Join(idle, same, seek, N(anim.Value))
        }),
        ("anim-completed", () -> {
            var log = ""
            let page = Page{}
            let host = Show(page)
            let anim = page.Move(0.0)
            anim.Completed += reason -> log += "$reason "
            anim.To(1, Motion.Tween(TimeSpan.FromMilliseconds(100)))
            Frames(host, 30)
            host.UpdatePreferences(PlatformPreferences{ ReducedMotion: true })
            anim.To(2, Motion.Tween(Second))
            Frames(host, 2)
            return Join(log.TrimEnd(), N(anim.Value))
        }),
        ("anim-of-colors-and-points", () -> {
            let page = Page{}
            let host = Show(page)
            let color = page.Move(Color.Black, _ -> { })
            let point = page.Move(Point(0, 10), _ -> { })
            color.To(Color.White, Motion.Tween(Second))
            point.To(Point(10, 0), Motion.Tween(Second))
            Frames(host, 70)
            return Join(color.Value == Color.White, N(point.Value.X), N(point.Value.Y))
        }),
        ("anim-rebuilds-its-reader", () -> {
            var anim = default(Anim[float64])
            let page = Page(() -> Text(N(anim.Value)))
            anim = page.Move(1.0)
            let host = Show(page)
            anim.Snap(5)
            host.RenderFrame()
            return Shown(host)
        }),
        ("anim-stops-with-its-cell", () -> {
            let child = Page{}
            let shown = State[bool](true)
            let host = Show(() -> shown.Value ? Cell.Mount(() -> child) : Container{})
            let anim = child.Move(0.0)
            shown.Value = false
            host.RenderFrame()
            return Join(anim.IsDisposed, Error(() -> anim.To(5)))
        }),
        ("anim-draws-without-a-build", () -> {
            var anim = default(Anim[Color])
            let page = Page(() -> Container{ Width: 50, Height: 50, BackgroundColor: Color.White, Animated: AnimatedStyle{ BackgroundColor: anim } })
            anim = page.Move(Color.White)
            let host = Show(page)
            anim.Snap(Color.Rgb(255, 0, 0))
            host.RenderFrame()
            return Join(Pixel(host.Capture(), 10, 10), page.Builds)
        }),
        ("anim-of-the-transform", () -> {
            var move = default(Anim[Point])
            var scale = default(Anim[float64])
            var turn = default(Anim[float64])
            let box = ElementHandle{}
            let page = Page(() -> Container{ AlignItems: AlignItems.Start, Container{ Handle: box, Width: 40, Height: 20, Animated: AnimatedStyle{ Translate: move, Scale: scale, Rotate: turn } } })
            move, scale, turn = page.Move(Point{}), page.Move(1.0), page.Move(0.0)
            let host = Show(page)
            let at = () -> {
                host.RenderFrame()
                return Box(box)
            }
            move.Snap(Point(100, 50))
            let moved = at()
            scale.Snap(2)
            let scaled = at()
            scale.Snap(1)
            turn.Snap(90)
            return Join(moved, scaled, at())
        }),
        ("anim-of-other-paint", () -> {
            var border = default(Anim[Color])
            var fill = default(Anim[Color])
            var radius = default(Anim[Length])
            var opacity = default(Anim[float64])
            let page = Page(() -> Container{
                Width: 400, Height: 300, BackgroundColor: Color.White,
                Container{ Width: 100, Height: 100, BorderWidth: 10, BorderColor: Color.Black, Animated: AnimatedStyle{ BorderColor: border } },
                Container{ Width: 100, Height: 100, BackgroundColor: Color.Black, Animated: AnimatedStyle{ BorderRadius: radius, Opacity: opacity } },
                Shape(VectorPath.Rect(), Color.Black){ Width = 50, Height = 50, Animated = AnimatedStyle{ Fill: fill } },
            })
            border, fill, radius, opacity = page.Move(Color.Black), page.Move(Color.Black), page.Move(Length.Px(0)), page.Move(1.0)
            let host = Show(page)
            border.Snap(Color.Rgb(255, 0, 0))
            fill.Snap(Color.Rgb(0, 255, 0))
            radius.Snap(50)
            opacity.Snap(0)
            host.RenderFrame()
            let hidden = host.Capture()
            opacity.Snap(1)
            host.RenderFrame()
            let picture = host.Capture()
            return Join(Pixel(picture, 5, 50), Pixel(hidden, 50, 150), Pixel(picture, 50, 150), Pixel(picture, 3, 103), Pixel(picture, 25, 225))
        }),
        ("own-simulation", () -> Play((from, to, velocity) -> Jump(from, to), 1, 30, 70)),
        ("motion-speed", () -> {
            Motion.TimeScale = 0.5
            try {
                return Play(Motion.Tween(Second), 60)
            } finally {
                Motion.TimeScale = 1
            }
        }),
        ("motion-between-extremes", () -> N(Motion.Tween(Second)(float64.MaxValue, -float64.MaxValue, 0).Position(TimeSpan.FromMilliseconds(500)))),
        ("motion-parts", () -> {
            let velocity = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
            let converter = MotionConverter[float64](1, (value, parts) -> parts[0] = value * 2, parts -> parts[0] / 2)
            return Join(velocity.Count, velocity[1], MotionVelocity.Uniform(5).Value, converter.Dimensions, converter.Write([]float64{ 10.0 }))
        }),
        ("change-of-width", () -> Change((box, on) -> box.Width = on ? 200 : 100, box -> box.BorderBox.Width)),
        ("change-of-one-property", () -> Change((box, on) -> {
            box.Width = on ? 200 : 100
            box.TransitionProperties = []TransitionProperty{ TransitionProperty.Height }
        }, box -> box.BorderBox.Width)),
        ("change-after-a-delay", () -> Change((box, on) -> {
            box.Width = on ? 200 : 100
            box.TransitionDelay = TimeSpan.FromSeconds(10)
        }, box -> box.BorderBox.Width)),
        ("change-of-the-transform", () -> Change((box, on) -> {
            box.FontSize = 10
            box.Transform = Transform.Translation(on ? Length.Em(2) : Length.Em(0), 0)
        }, box -> box.RawBorderBox.X)),
        ("change-without-motion", () -> {
            let box = ElementHandle{}
            let width = State[int32](100)
            let host = Show(() -> Container{ Handle: box, Width: width.Value, Height: 10, AlignSelf: AlignSelf.Start, TransitionDuration: Second })
            host.UpdatePreferences(PlatformPreferences{ ReducedMotion: true })
            width.Value = 200
            Frames(host, 2)
            return N(box.BorderBox.Width)
        }),
        ("change-of-the-place", () -> {
            let a = ElementHandle{}
            let b = ElementHandle{}
            let swap = State[bool](false)
            let transition = LayoutTransition(Second, Easing.Linear)
            let make = (handle ElementHandle, key string) -> Container{ Key: key, Handle: handle, Width: 100, Height: 10, LayoutTransition: transition }
            let host = Show(() -> Row(swap.Value ? []Blob{ make(b, "b"), make(a, "a") } : []Blob{ make(a, "a"), make(b, "b") }))
            host.RenderFrame()
            swap.Value = true
            host.RenderFrame()
            Frames(host, 30)
            let half = Math.Round(a.BorderBox.X / 10) * 10
            Frames(host, 40)
            return Join(N(half), N(a.BorderBox.X), N(b.BorderBox.X))
        }),
        ("window-size-does-not-animate", () -> {
            let box = ElementHandle{}
            let host = Show(() -> Container{ Handle: box, Flex: 1, LayoutTransition: LayoutTransition(Second) })
            host.RenderFrame()
            host.Resize(200, 100, 200, 100)
            host.RenderFrame()
            return Box(box)
        }),
        ("theme-change-over-time", () -> {
            let host = Show(() -> Container{ Flex: 1 })
            let window = host.Window!!
            window.Theme = Theme{ Container: Style{ BackgroundColor: Color.Black } }
            host.RenderFrame()
            window.SetTheme(Theme{ Container: Style{ BackgroundColor: Color.White } }, Motion.Tween(Second))
            Frames(host, 30)
            let half = Pixel(host.Capture(), 5, 5)
            Frames(host, 40)
            return Join(half != "000000" && half != "ffffff", Pixel(host.Capture(), 5, 5))
        }),
        ("still-page-needs-no-frame", () -> {
            let state = State[int32](0)
            let host = Show(() -> Container(Container{ Visibility: Visibility.Hidden, Text("${state.Value}") }))
            Frames(host, 5)
            let idle = host.NextFrameDelay
            state.Value = 1
            let changed = host.NextFrameDelay
            return Join(idle == nil || idle > Second, changed == TimeSpan.Zero)
        })
    }
}

// Jumps to the end after half a second.
class Jump(from float64, to float64) : Simulation {
    shared {
        private let At TimeSpan = TimeSpan.FromMilliseconds(500)
    }

    override func Position(elapsed TimeSpan) float64 -> elapsed < At ? from : to
    override func Velocity(elapsed TimeSpan) float64 -> 0
    override func Done(elapsed TimeSpan) bool -> elapsed >= At
}

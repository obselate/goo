Module Motions
    Private ReadOnly Second As TimeSpan = TimeSpan.FromSeconds(1)

    ' Runs an animation from 0 to 100 and reads its value after some frames of 1/60 second.
    Private Function Play(how As Func(Of Double, Double, Double, Simulation), ParamArray stops As Integer()) As String
        Dim page = New Page()
        Dim host = Show(page)
        Dim anim = page.Move(0.0, Sub(value) Return)
        anim.To(100, how)
        Dim values = New List(Of String)
        Dim at = 0
        For Each frame In stops
            Frames(host, frame - at)
            at = frame
            values.Add(N(anim.Value))
        Next
        Return Join(String.Join(" ", values), anim.IsRunning)
    End Function

    ' The width or another number of a box while a change of 1 second runs.
    Private Function Change(assign As Action(Of Container, Boolean), read As Func(Of ElementHandle, Double)) As String
        Dim box = New ElementHandle()
        Dim active = New State(Of Boolean)(False)
        Dim host = Show(
            Function()
                Dim child = New Container With {.Handle = box, .Width = 100, .Height = 100, .TransitionDuration = Second, .TransitionEasing = Easing.Linear}
                assign(child, active.Value)
                Return New Container(child) With {.AlignItems = AlignItems.Start}
            End Function)
        Dim before = N(read(box))
        active.Value = True
        host.RenderFrame()
        Frames(host, 30)
        Dim half = read(box)
        Frames(host, 40)
        Return Join(before, N(Math.Round(half / 5) * 5), N(read(box)))
    End Function

    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("anim-easings", Function() Join(Play(Motion.Tween(Second), 30, 60, 90), "|", Play(Motion.Tween(Second, Easing.EaseIn), 30, 90), "|", Play(Motion.Tween(Second, Easing.EaseOut), 30, 90), "|", Play(Motion.Tween(Second, Easing.EaseInOut), 30, 90))),
        ("anim-delay", Function() Play(Motion.Delay(TimeSpan.FromMilliseconds(500), Motion.Tween(Second)), 30, 60, 120)),
        ("anim-of-each-axis", Function()
            Dim page = New Page()
            Dim host = Show(page)
            Dim anim = page.Move(New Point(), Sub(value) Return)
            anim.Play(New Point(), New Point(10, 10), Motion.Tween(Second), Motion.Tween(Second * 3))
            Frames(host, 90)
            Return Join(N(anim.Value.X), anim.Value.Y < 6, anim.IsRunning, N(anim.Target.Y))
        End Function),
        ("anim-set-and-snap", Function()
            Dim page = New Page()
            Dim host = Show(page)
            Dim anim = page.Move(1.0, Sub(value) Return)
            anim.To(100, Motion.Tween(Second))
            Frames(host, 30)
            anim.Snap(7)
            host.RenderFrame()
            Return Join(N(anim.Value), N(anim.Target), anim.IsRunning, N(anim.Velocity.Value))
        End Function),
        ("anim-pause-and-seek", Function()
            Dim page = New Page()
            Dim host = Show(page)
            Dim anim = page.Move(0.0, Sub(value) Return)
            Dim idle = ErrorOf(Sub() anim.Seek(Second))
            anim.To(100, Motion.Tween(Second))
            Frames(host, 30)
            anim.Pause()
            Dim paused = anim.Value
            Frames(host, 30)
            Dim same = anim.Value = paused AndAlso anim.IsPaused
            anim.Seek(TimeSpan.FromMilliseconds(250))
            Dim quarter = N(anim.Value)
            anim.Resume()
            Frames(host, 60)
            Return Join(idle, same, quarter, N(anim.Value))
        End Function),
        ("anim-completed", Function()
            Dim log = ""
            Dim page = New Page()
            Dim host = Show(page)
            Dim anim = page.Move(0.0)
            AddHandler anim.Completed, Sub(reason) log &= $"{reason} "
            anim.To(1, Motion.Tween(TimeSpan.FromMilliseconds(100)))
            Frames(host, 30)
            host.UpdatePreferences(New PlatformPreferences With {.ReducedMotion = True})
            anim.To(2, Motion.Tween(Second))
            Frames(host, 2)
            Return Join(log.TrimEnd(), N(anim.Value))
        End Function),
        ("anim-of-colors-and-points", Function()
            Dim page = New Page()
            Dim host = Show(page)
            Dim shade = page.Move(Color.Black, Sub(value) Return)
            Dim place = page.Move(New Point(0, 10), Sub(value) Return)
            shade.To(Color.White, Motion.Tween(Second))
            place.To(New Point(10, 0), Motion.Tween(Second))
            Frames(host, 70)
            Return Join(shade.Value = Color.White, N(place.Value.X), N(place.Value.Y))
        End Function),
        ("anim-rebuilds-its-reader", Function()
            Dim anim As Anim(Of Double) = Nothing
            Dim page = New Page(Function() New Text(N(anim.Value)))
            anim = page.Move(1.0)
            Dim host = Show(page)
            anim.Snap(5)
            host.RenderFrame()
            Return Shown(host)
        End Function),
        ("anim-stops-with-its-cell", Function()
            Dim child = New Page()
            Dim visible = New State(Of Boolean)(True)
            Dim host = Show(Function() If(visible.Value, Cell.Mount(Function() child), New Container()))
            Dim anim = child.Move(0.0)
            visible.Value = False
            host.RenderFrame()
            Return Join(anim.IsDisposed, ErrorOf(Sub() anim.To(5)))
        End Function),
        ("anim-draws-without-a-build", Function()
            Dim anim As Anim(Of Color) = Nothing
            Dim page = New Page(Function() New Container With {.Width = 50, .Height = 50, .BackgroundColor = Color.White, .Animated = New AnimatedStyle With {.BackgroundColor = anim}})
            anim = page.Move(Color.White)
            Dim host = Show(page)
            anim.Snap(Color.Rgb(255, 0, 0))
            host.RenderFrame()
            Return Join(Pixel(host.Capture(), 10, 10), page.Builds)
        End Function),
        ("anim-of-the-transform", Function()
            Dim place As Anim(Of Point) = Nothing
            Dim scale As Anim(Of Double) = Nothing
            Dim turn As Anim(Of Double) = Nothing
            Dim box = New ElementHandle()
            Dim page = New Page(Function() New Container(New Container With {.Handle = box, .Width = 40, .Height = 20, .Animated = New AnimatedStyle With {.Translate = place, .Scale = scale, .Rotate = turn}}) With {.AlignItems = AlignItems.Start})
            place = page.Move(New Point())
            scale = page.Move(1.0)
            turn = page.Move(0.0)
            Dim host = Show(page)
            Dim at = Function()
                host.RenderFrame()
                Return Kit.Box(box)
            End Function
            place.Snap(New Point(100, 50))
            Dim moved = at()
            scale.Snap(2)
            Dim scaled = at()
            scale.Snap(1)
            turn.Snap(90)
            Return Join(moved, scaled, at())
        End Function),
        ("anim-of-other-paint", Function()
            Dim border As Anim(Of Color) = Nothing
            Dim fill As Anim(Of Color) = Nothing
            Dim radius As Anim(Of Length) = Nothing
            Dim opacity As Anim(Of Double) = Nothing
            Dim page = New Page(Function() New Container(
                New Container With {.Width = 100, .Height = 100, .BorderWidth = 10, .BorderColor = Color.Black, .Animated = New AnimatedStyle With {.BorderColor = border}},
                New Container With {.Width = 100, .Height = 100, .BackgroundColor = Color.Black, .Animated = New AnimatedStyle With {.BorderRadius = radius, .Opacity = opacity}},
                New Shape(VectorPath.Rect(), Color.Black) With {.Width = 50, .Height = 50, .Animated = New AnimatedStyle With {.Fill = fill}}) With {.Width = 400, .Height = 300, .BackgroundColor = Color.White})
            border = page.Move(Color.Black)
            fill = page.Move(Color.Black)
            radius = page.Move(Length.Px(0))
            opacity = page.Move(1.0)
            Dim host = Show(page)
            border.Snap(Color.Rgb(255, 0, 0))
            fill.Snap(Color.Rgb(0, 255, 0))
            radius.Snap(50)
            opacity.Snap(0)
            host.RenderFrame()
            Dim hidden = host.Capture()
            opacity.Snap(1)
            host.RenderFrame()
            Dim picture = host.Capture()
            Return Join(Pixel(picture, 5, 50), Pixel(hidden, 50, 150), Pixel(picture, 50, 150), Pixel(picture, 3, 103), Pixel(picture, 25, 225))
        End Function),
        ("own-simulation", Function() Play(Function(start, target, velocity) New Jump(start, target), 1, 30, 70)),
        ("motion-speed", Function()
            Motion.TimeScale = 0.5
            Try
                Return Play(Motion.Tween(Second), 60)
            Finally
                Motion.TimeScale = 1
            End Try
        End Function),
        ("motion-between-extremes", Function() N(Motion.Tween(Second)(Double.MaxValue, -Double.MaxValue, 0).Position(TimeSpan.FromMilliseconds(500)))),
        ("motion-parts", Function()
            Dim velocity = MotionVelocity.Components(1, 2) + MotionVelocity.Components(3, 4)
            Dim converter = New MotionConverter(Of Double)(1, Sub(value, parts) parts(0) = value * 2, Function(parts) parts(0) / 2)
            Return Join(velocity.Count, velocity(1), MotionVelocity.Uniform(5).Value, converter.Dimensions, converter.Write({10.0}))
        End Function),
        ("change-of-width", Function() Change(Sub(child, active) child.Width = If(active, 200, 100), Function(box) box.BorderBox.Width)),
        ("change-of-one-property", Function() Change(
            Sub(child, active)
                child.Width = If(active, 200, 100)
                child.TransitionProperties = {TransitionProperty.Height}
            End Sub, Function(box) box.BorderBox.Width)),
        ("change-after-a-delay", Function() Change(
            Sub(child, active)
                child.Width = If(active, 200, 100)
                child.TransitionDelay = TimeSpan.FromSeconds(10)
            End Sub, Function(box) box.BorderBox.Width)),
        ("change-of-the-transform", Function() Change(
            Sub(child, active)
                child.FontSize = 10
                child.Transform = Transform.Translation(If(active, Length.Em(2), Length.Em(0)), 0)
            End Sub, Function(box) box.RawBorderBox.X)),
        ("change-without-motion", Function()
            Dim box = New ElementHandle()
            Dim width = New State(Of Integer)(100)
            Dim host = Show(Function() New Container With {.Handle = box, .Width = width.Value, .Height = 10, .AlignSelf = AlignSelf.Start, .TransitionDuration = Second})
            host.UpdatePreferences(New PlatformPreferences With {.ReducedMotion = True})
            width.Value = 200
            Frames(host, 2)
            Return N(box.BorderBox.Width)
        End Function),
        ("change-of-the-place", Function()
            Dim a, b As New ElementHandle()
            Dim swapped = New State(Of Boolean)(False)
            Dim transition = New LayoutTransition(Second, Easing.Linear)
            Dim make = Function(handle As ElementHandle, key As String) New Container With {.Key = key, .Handle = handle, .Width = 100, .Height = 10, .LayoutTransition = transition}
            Dim host = Show(Function() If(swapped.Value, New Row(make(b, "b"), make(a, "a")), New Row(make(a, "a"), make(b, "b"))))
            host.RenderFrame()
            swapped.Value = True
            host.RenderFrame()
            Frames(host, 30)
            Dim half = Math.Round(a.BorderBox.X / 10) * 10
            Frames(host, 40)
            Return Join(N(half), N(a.BorderBox.X), N(b.BorderBox.X))
        End Function),
        ("window-size-does-not-animate", Function()
            Dim place = New ElementHandle()
            Dim host = Show(Function() New Container With {.Handle = place, .Flex = 1, .LayoutTransition = New LayoutTransition(Second)})
            host.RenderFrame()
            host.Resize(200, 100, 200, 100)
            host.RenderFrame()
            Return Box(place)
        End Function),
        ("theme-change-over-time", Function()
            Dim host = Show(Function() New Container With {.Flex = 1})
            Dim window = host.Window
            window.Theme = New Theme With {.Container = New Style With {.BackgroundColor = Color.Black}}
            host.RenderFrame()
            window.SetTheme(New Theme With {.Container = New Style With {.BackgroundColor = Color.White}}, Motion.Tween(Second))
            Frames(host, 30)
            Dim half = Pixel(host.Capture(), 5, 5)
            Frames(host, 40)
            Return Join(half <> "000000" AndAlso half <> "ffffff", Pixel(host.Capture(), 5, 5))
        End Function),
        ("still-page-needs-no-frame", Function()
            Dim state = New State(Of Integer)(0)
            Dim host = Show(Function() New Container(New Container(New Text($"{state.Value}")) With {.Visibility = Visibility.Hidden}))
            Frames(host, 5)
            Dim idle = host.NextFrameDelay
            state.Value = 1
            Return Join(idle Is Nothing OrElse idle.Value > Second, host.NextFrameDelay.Value = TimeSpan.Zero)
        End Function)
    }
End Module

' Jumps to the end after half a second.
NotInheritable Class Jump
    Inherits Simulation

    Private Shared ReadOnly At As TimeSpan = TimeSpan.FromMilliseconds(500)
    Private ReadOnly start, target As Double

    Sub New(start As Double, target As Double)
        Me.start = start
        Me.target = target
    End Sub

    Public Overrides Function Position(elapsed As TimeSpan) As Double
        Return If(elapsed < At, start, target)
    End Function

    Public Overrides Function Velocity(elapsed As TimeSpan) As Double
        Return 0
    End Function

    Public Overrides Function Done(elapsed As TimeSpan) As Boolean
        Return elapsed >= At
    End Function
End Class

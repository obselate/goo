using namespace System
using namespace System.Collections.Generic
using namespace Goo

# Jumps to the end after half a second.
class Jump : Goo.Simulation {
    [double] $From
    [double] $To

    Jump([double] $from, [double] $to) { $this.From, $this.To = $from, $to }

    [double] Position([TimeSpan] $elapsed) { return $this.Done($elapsed) ? $this.To : $this.From }
    [double] Velocity([TimeSpan] $elapsed) { return 0 }
    [bool] Done([TimeSpan] $elapsed) { return $elapsed -ge [TimeSpan]::FromMilliseconds(500) }
}

$second = [TimeSpan]::FromSeconds(1)

# Runs an animation from 0 to 100 and reads its value after some frames of 1/60 second.
function Play($how) {
    $playedPage = [Page]::new()
    $playedWindow = Show $playedPage
    $played = $playedPage.Move(0.0, [Action[double]] { })
    $played.To(100, $how)
    $at = 0
    foreach ($frame in $args) {
        Frames $playedWindow ($frame - $at)
        $at = $frame
        N $played.Value
    }
    $played.IsRunning
}

# The width or another number of a box while a change of 1 second runs. The script blocks see $on and $box.
function Changing($changedValues, $read = { $box.BorderBox.Width }) {
    $box = [ElementHandle]::new()
    $state = [State[bool]]::new($false)
    $changedWindow = Show {
        $on = $state.Value
        Nest ([Container]@{ AlignItems = 'Start' }) ([Container](@{ Handle = $box; Height = 100; TransitionDuration = $second; TransitionEasing = 'Linear' } + (& $changedValues)))
    }
    N (& $read)
    $state.Value = $true
    $changedWindow.RenderFrame()
    Frames $changedWindow 30
    N ([Math]::Round((& $read) / 5) * 5)
    Frames $changedWindow 40
    N (& $read)
}

[ordered]@{
    'anim-easings' = {
        Play ([Motion]::Tween($second)) 30 60 90
        '|'
        Play ([Motion]::Tween($second, 'EaseIn')) 30 90
        '|'
        Play ([Motion]::Tween($second, 'EaseOut')) 30 90
        '|'
        Play ([Motion]::Tween($second, 'EaseInOut')) 30 90
    }
    'anim-delay' = { Play ([Motion]::Delay([TimeSpan]::FromMilliseconds(500), [Motion]::Tween($second))) 30 60 120 }
    'anim-of-each-axis' = {
        $page = [Page]::new()
        $window = Show $page
        $anim = $page.Move([Point]::new(), [Action[Point]] { })
        $anim.Play([Point]::new(), [Point]::new(10, 10), [Motion]::Tween($second), [Motion]::Tween($second * 3))
        Frames $window 90
        (N $anim.Value.X), ($anim.Value.Y -lt 6), $anim.IsRunning, (N $anim.Target.Y)
    }
    'anim-set-and-snap' = {
        $page = [Page]::new()
        $window = Show $page
        $anim = $page.Move(1.0, [Action[double]] { })
        $anim.To(100, [Motion]::Tween($second))
        Frames $window 30
        $anim.Snap(7)
        $window.RenderFrame()
        (N $anim.Value), (N $anim.Target), $anim.IsRunning, (N $anim.Velocity.Value)
    }
    'anim-pause-and-seek' = {
        $page = [Page]::new()
        $window = Show $page
        $anim = $page.Move(0.0, [Action[double]] { })
        Error { $anim.Seek($second) }
        $anim.To(100, [Motion]::Tween($second))
        Frames $window 30
        $anim.Pause()
        $paused = $anim.Value
        Frames $window 30
        $anim.Value -eq $paused -and $anim.IsPaused
        $anim.Seek([TimeSpan]::FromMilliseconds(250))
        N $anim.Value
        $anim.Resume()
        Frames $window 60
        N $anim.Value
    }
    'anim-completed' = {
        $log = [List[string]]::new()
        $page = [Page]::new()
        $window = Show $page
        $anim = $page.Move(0.0)
        $anim.add_Completed({ param($reason) $log.Add($reason) })
        $anim.To(1, [Motion]::Tween([TimeSpan]::FromMilliseconds(100)))
        Frames $window 30
        $window.UpdatePreferences([PlatformPreferences]@{ ReducedMotion = $true })
        $anim.To(2, [Motion]::Tween($second))
        Frames $window 2
        $log
        N $anim.Value
    }
    'anim-of-colors-and-points' = {
        $page = [Page]::new()
        $window = Show $page
        $color = $page.Move([Color]::Black, [Action[Color]] { })
        $point = $page.Move([Point]::new(0, 10), [Action[Point]] { })
        $color.To([Color]::White, [Motion]::Tween($second))
        $point.To([Point]::new(10, 0), [Motion]::Tween($second))
        Frames $window 70
        $color.Value -eq [Color]::White
        N $point.Value.X $point.Value.Y
    }
    'anim-rebuilds-its-reader' = {
        $page = [Page]::new({ [Text]::new((N $anim.Value)) })
        $anim = $page.Move(1.0)
        $window = Show $page
        $anim.Snap(5)
        $window.RenderFrame()
        Shown $window
    }
    'anim-stops-with-its-cell' = {
        $child = [Page]::new()
        $visible = [State[bool]]::new($true)
        $window = Show { $visible.Value ? [Cell]::Mount[Page]({ $child }) : (, [Container]::new()) }
        $anim = $child.Move(0.0)
        $visible.Value = $false
        $window.RenderFrame()
        $anim.IsDisposed, (Error { $anim.To(5) })
    }
    'anim-draws-without-a-build' = {
        $page = [Page]::new({ , [Container]@{ Width = 50; Height = 50; BackgroundColor = [Color]::White; Animated = [AnimatedStyle]@{ BackgroundColor = $anim } } })
        $anim = $page.Move([Color]::White)
        $window = Show $page
        $anim.Snap($red)
        $window.RenderFrame()
        Pixel $window.Capture() 10 10
        $page.Builds
    }
    'anim-of-the-transform' = {
        $box = [ElementHandle]::new()
        $page = [Page]::new({ Nest ([Container]@{ AlignItems = 'Start' }) ([Container]@{ Handle = $box; Width = 40; Height = 20; Animated = [AnimatedStyle]@{ Translate = $move; Scale = $scale; Rotate = $turn } }) })
        $move, $scale, $turn = $page.Move([Point]::new()), $page.Move(1.0), $page.Move(0.0)
        $window = Show $page
        $place = { $window.RenderFrame(); Box $box }
        $move.Snap([Point]::new(100, 50))
        & $place
        $scale.Snap(2)
        & $place
        $scale.Snap(1)
        $turn.Snap(90)
        & $place
    }
    'anim-of-other-paint' = {
        $page = [Page]::new({
            Nest ([Container]@{ Width = 400; Height = 300; BackgroundColor = [Color]::White }) `
                ([Container]@{ Width = 100; Height = 100; BorderWidth = 10; BorderColor = [Color]::Black; Animated = [AnimatedStyle]@{ BorderColor = $border } }) `
                ([Container]@{ Width = 100; Height = 100; BackgroundColor = [Color]::Black; Animated = [AnimatedStyle]@{ BorderRadius = $radius; Opacity = $opacity } }) `
                ([Shape]@{ Path = [VectorPath]::Rect(); Fill = [Color]::Black; Width = 50; Height = 50; Animated = [AnimatedStyle]@{ Fill = $fill } })
        })
        $border, $fill, $radius, $opacity = $page.Move([Color]::Black), $page.Move([Color]::Black), $page.Move([Length]::Px(0)), $page.Move(1.0)
        $window = Show $page
        $border.Snap($red)
        $fill.Snap($green)
        $radius.Snap(50)
        $opacity.Snap(0)
        $window.RenderFrame()
        $hidden = $window.Capture()
        $opacity.Snap(1)
        $window.RenderFrame()
        $picture = $window.Capture()
        Pixel $picture 5 50
        Pixel $hidden 50 150
        Pixel $picture 50 150
        Pixel $picture 3 103
        Pixel $picture 25 225
    }
    'own-simulation' = { Play { param($from, $to) [Jump]::new($from, $to) } 1 30 70 }
    'motion-speed' = {
        [Motion]::TimeScale = 0.5
        try { Play ([Motion]::Tween($second)) 60 }
        finally { [Motion]::TimeScale = 1 }
    }
    'motion-between-extremes' = { N ([Motion]::Tween($second).Invoke([double]::MaxValue, [double]::MinValue, 0).Position([TimeSpan]::FromMilliseconds(500))) }
    'motion-parts' = {
        $velocity = [MotionVelocity]::Components(1, 2) + [MotionVelocity]::Components(3, 4)
        $converter = [MotionConverter[double]]::new(1, { param($value, $parts) $parts[0] = $value * 2 }, { param($parts) $parts[0] / 2 })
        $velocity.Count, $velocity[1], [MotionVelocity]::Uniform(5).Value, $converter.Dimensions, $converter.Write([double[]] 10)
    }
    'change-of-width' = { Changing { @{ Width = $on ? 200 : 100 } } }
    'change-of-one-property' = { Changing { @{ Width = $on ? 200 : 100; TransitionProperties = [TransitionProperty[]] 'Height' } } }
    'change-after-a-delay' = { Changing { @{ Width = $on ? 200 : 100; TransitionDelay = [TimeSpan]::FromSeconds(10) } } }
    'change-of-the-transform' = { Changing { @{ Width = 100; FontSize = 10; Transform = [Transform]::Translation([Length]::Em($on ? 2 : 0), 0) } } { $box.RawBorderBox.X } }
    'change-without-motion' = {
        $box = [ElementHandle]::new()
        $width = [State[int]]::new(100)
        $window = Show { , [Container]@{ Handle = $box; Width = $width.Value; Height = 10; AlignSelf = 'Start'; TransitionDuration = $second } }
        $window.UpdatePreferences([PlatformPreferences]@{ ReducedMotion = $true })
        $width.Value = 200
        Frames $window 2
        N $box.BorderBox.Width
    }
    'change-of-the-place' = {
        $a, $b = Handles 2
        $swap = [State[bool]]::new($false)
        $make = { param($handle, $key) , [Container]@{ Key = $key; Handle = $handle; Width = 100; Height = 10; LayoutTransition = [LayoutTransition]::new($second, 'Linear') } }
        $window = Show {
            $first, $last = (& $make $a 'a'), (& $make $b 'b')
            , ($swap.Value ? [Row]::new($last, $first) : [Row]::new($first, $last))
        }
        $window.RenderFrame()
        $swap.Value = $true
        $window.RenderFrame()
        Frames $window 30
        N ([Math]::Round($a.BorderBox.X / 10) * 10)
        Frames $window 40
        N $a.BorderBox.X $b.BorderBox.X
    }
    'window-size-does-not-animate' = {
        $box = [ElementHandle]::new()
        $window = Show { , [Container]@{ Handle = $box; Flex = 1; LayoutTransition = [LayoutTransition]::new($second) } }
        $window.RenderFrame()
        $window.Resize(200, 100, 200, 100)
        $window.RenderFrame()
        Box $box
    }
    'theme-change-over-time' = {
        $window = Show { , [Container]@{ Flex = 1 } }
        $window.Window.Theme = [Theme]@{ Container = [Style]@{ BackgroundColor = [Color]::Black } }
        $window.RenderFrame()
        $window.Window.SetTheme([Theme]@{ Container = [Style]@{ BackgroundColor = [Color]::White } }, [Motion]::Tween($second))
        Frames $window 30
        (Pixel $window.Capture() 5 5) -notin '000000', 'ffffff'
        Frames $window 40
        Pixel $window.Capture() 5 5
    }
    'still-page-needs-no-frame' = {
        $state = [State[int]]::new(0)
        $window = Show { , [Container]::new((Nest ([Container]@{ Visibility = 'Hidden' }) ([Text]::new($state.Value)))) }
        Frames $window 5
        $null -eq $window.NextFrameDelay -or $window.NextFrameDelay -gt $second
        $state.Value = 1
        $window.NextFrameDelay -eq [TimeSpan]::Zero
    }
}

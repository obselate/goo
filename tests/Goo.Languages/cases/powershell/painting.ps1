using namespace System
using namespace System.Threading
using namespace Goo

# The colors at points of a drawing of 100 by 100 units. The drawing is a script block or the values of a shape.
function Drawn($drawing) {
    $drawnValues = $drawing -is [hashtable] ? $drawing : @{ Draw = $drawing }
    Colors { [Shape](@{ Width = 100; Height = 100 } + $drawnValues) } @args
}

# The colors at points of a box of 60 units at 20, 20.
function Boxed($boxedValues) { Colors { , [Container](@{ Position = 'Absolute'; Left = 20; Top = 20; Width = 60; Height = 60 } + $boxedValues) } @args }

# Writes red as x and white as a dot.
function Marks { -join ($args -replace 'ff0000', 'x' -replace 'ffffff', '.') }

function RenderOffscreen($offscreenSession, $offscreenPage, $offscreenOptions) {
    $offscreenTask = $offscreenSession.RenderAsync($offscreenPage, $offscreenOptions)
    $null = [SpinWait]::SpinUntil({ $offscreenSession.Service(); $offscreenTask.IsCompleted }, 5000)
    $offscreenTask
}

[ordered]@{
    'shape-fill-and-stroke' = { Drawn @{ Path = [VectorPath]::Rect(10, 10); Fill = $red; Stroke = [Stroke]::new($blue, 10); Fit = 'Fill' } 50 50 5 50 50 95 15 50 }
    'shape-without-paint' = { Drawn @{ Path = [VectorPath]::Circle() } 50 50 }
    'shape-fit' = {
        $fits = foreach ($fit in 'Fill', 'Contain', 'Cover') { (Drawn @{ Path = [VectorPath]::Rect(40, 20); Fill = $red; Fit = $fit } 50 50 50 5 5 50) -join ' ' }
        $fits -join ' | '
    }
    'shape-corners' = { Drawn @{ Path = [VectorPath]::Rect(); Fill = $red; Fit = 'Fill'; CornerRadius = 40 } 3 3 50 50 }
    'shape-fill-rule' = {
        foreach ($rule in 'EvenOdd', 'NonZero') { Drawn @{ Path = [VectorPath]::Parse('M0 0 H100 V100 H0 Z M30 30 H70 V70 H30 Z'); Fill = $red; FillRule = $rule } 50 50 10 10 }
    }
    'shape-part-of-the-stroke' = { Drawn @{ Path = [VectorPath]::Parse('M0 50 H100', 100, 100); Stroke = [Stroke]::new($red, 10); StrokeStart = 0.25; StrokeEnd = 0.75 } 10 50 50 50 90 50 }
    'shape-stroke-under-a-transform' = {
        foreach ($effect in 'None', 'NonScalingStroke') {
            Drawn @{ Path = [VectorPath]::Parse('M20 50 H80', 100, 100); Stroke = [Stroke]::new($red, 10, 'Butt', 'Miter', 4, $effect); Transform = [Transform]::Scaling(2) } 50 50 50 42 50 58
        }
    }
    'ready-made-shapes' = {
        $makers = { [Shape]::Circle() }, { [Shape]::Rect() }, { [Shape]::Capsule() }, { [Shape]::Ring() }, { [Shape]::Pie(0, 90) }, { [Shape]::Polygon(6) }, { [Shape]::Star(5) }, { [Shape]::Triangle() },
            { [Shape]::Arrow() }, { [Shape]::FromPath('M0 0 H10 V10 H0 Z') }, { [Shape]::FromPath('M0 0 H10 V10 H0 Z', 20, 20) }
        foreach ($make in $makers) {
            $colors = Colors {
                $shape = & $make
                $shape.Width, $shape.Height, $shape.Fill = 100, 100, $red
                $shape
            } 50 50 5 5 72 58
            Marks @colors
        }
    }
    'ready-made-lines' = {
        foreach ($make in { [Shape]::Line([Point]::new(0, 0), [Point]::new(10, 10)) }, { [Shape]::Line([Point]::new(0, 5), [Point]::new(10, 5)) }, { [Shape]::Arc(0, 180) }) {
            $colors = Colors {
                $shape = & $make
                $shape.Width, $shape.Height, $shape.Stroke = 100, 100, [Stroke]::new($red, 10)
                $shape
            } 50 47 20 20 50 95
            Marks @colors
        }
    }
    'draw-members' = { Drawn @{ Draw = { param($painter, $size) $painter.Rect(0, 0, $size.Width / 2, $size.Height) }; Fill = $red } 25 50 75 50 }
    'draw-in-the-padding' = { Drawn @{ Draw = { param($painter, $size) $painter.Fill = $red; $painter.Rect(0, 0, $size.Width, $size.Height) }; Padding = 20 } 10 10 25 25 90 50 }
    'draw-shapes' = {
        $center = [Point]::new(50, 50)
        $draws = { $p.Rect(10, 10, 80, 80) }, { $p.Rect([ElementRect]::new(10, 10, 80, 80), 40) }, { $p.Circle(50, 50, 40) }, { $p.Circle($center, 40) }, { $p.Ellipse($center, 45, 10) }, { $p.Capsule(0, 40, 100, 20) },
            { $p.Ring($center, 45, 20) }, { $p.Pie($center, 45, 0, 90) }, { $p.Polygon($center, 45, 4) }, { $p.Star($center, 45, 10, 4) }, { $p.Triangle([Point]::new(0, 0), [Point]::new(100, 0), [Point]::new(0, 100)) },
            { $p.Path([VectorPath]::Rect(50, 50)) }, { $p.Path([VectorPath]::Rect(), [ElementRect]::new(40, 40, 60, 60)) },
            { $p.FillRects([ElementRect[]]([ElementRect]::new(0, 0, 20, 20), [ElementRect]::new(80, 80, 20, 20)), $red) }, { $p.FillCircles([Point[]] $center, 10, $red) }
        foreach ($draw in $draws) {
            $colors = Drawn { param($p) $p.Fill = $red; & $draw } 50 50 15 15 50 85 85 85
            Marks @colors
        }
    }
    'draw-lines' = {
        $draws = { $p.Line(0, 50, 100, 50) }, { $p.Line([Point]::new(0, 0), [Point]::new(100, 100)) }, { $p.Polyline([Point[]]([Point]::new(0, 50), [Point]::new(100, 50), [Point]::new(100, 85))) },
            { $p.Polyline([Point[]]([Point]::new(0, 0), [Point]::new(100, 0), [Point]::new(100, 100)), $true) }, { $p.LineSmooth([Point[]]([Point]::new(0, 50), [Point]::new(50, 50), [Point]::new(100, 50))) },
            { $p.Bezier([Point]::new(0, 50), [Point]::new(30, 50), [Point]::new(60, 50), [Point]::new(100, 50)) }, { $p.Quadratic([Point]::new(0, 50), [Point]::new(50, 50), [Point]::new(100, 50)) },
            { $p.Arc([Point]::new(50, 50), 35, 0, 180) }, { $p.Arrow([Point]::new(0, 50), [Point]::new(100, 50)) }, { $p.MoveTo(0, 50); $p.LineTo(100, 50); $p.LineTo(100, 85); $p.LineTo(0, 85); $p.ClosePath() },
            { $p.MoveTo([Point]::new(0, 50)); $p.CubicTo(30, 50, 60, 50, 100, 50) }, { $p.MoveTo(0, 50); $p.QuadraticTo(50, 50, 100, 50) }, { $p.MoveTo(15, 50); $p.ArcTo(35, 35, 0, $false, $false, 85, 50) }
        foreach ($draw in $draws) {
            $colors = Drawn { param($p) $p.Stroke = [Stroke]::new($red, 10); & $draw } 50 50 15 15 50 85 85 85
            Marks @colors
        }
    }
    'draw-marks' = {
        foreach ($draw in { $p.Cross([ElementRect]::new(0, 0, 100, 100)) }, { $p.Tick([ElementRect]::new(0, 0, 100, 100)) }) {
            $colors = Drawn { param($p) $p.Stroke = [Stroke]::new($red, 10); & $draw } 50 50 25 25 75 25 42 74
            Marks @colors
        }
    }
    'draw-without-paint' = { Drawn { param($p) $p.Rect(0, 0, 100, 100) } 50 50 }
    'draw-clip' = {
        Drawn {
            param($p)
            $p.Fill = $red
            $clip = $p.Clip([ElementRect]::new(0, 0, 50, 50))
            $p.Rect(0, 0, 100, 100)
            $clip.Dispose()
            $p.Fill = $blue
            $clip = $p.Clip([VectorPath]::Rect(50, 50))
            $p.Rect(0, 0, 20, 20)
            $clip.Dispose()
            $p.Rect(90, 90, 10, 10)
        } 10 10 40 40 60 60 95 95
    }
    'draw-transform' = {
        Drawn {
            param($p)
            $p.Fill = $red
            $moved = $p.Transform([Transform]::Translation(50, 0))
            $p.Rect(0, 0, 20, 20)
            $moved.Dispose()
            $scaled = $p.Transform([Transform]::Scaling(2), [Point]::new(50, 50))
            $p.Rect(40, 40, 20, 20)
            $scaled.Dispose()
            $turned = $p.Transform([Transform]::Rotation(90), [Point]::new(50, 50))
            $p.Rect(0, 0, 10, 10)
            $turned.Dispose()
            $p.Rect(0, 90, 10, 10)
        } 60 10 32 32 95 5 5 95 5 5
    }
    'draw-opacity' = { (Drawn { param($p) $p.Fill = [Color]::Black; $p.Opacity = 0.5; $p.Rect(0, 0, 100, 100) } 50 50) -in '808080', '7f7f7f' ? 'half' : 'wrong' }
    'draw-text-and-pictures' = {
        $s = @{ Size = $null }
        $style = [Style]@{ FontFamily = 'Test'; FontSize = 20 }
        $colors = Drawn {
            param($p)
            $s.Size = $p.MeasureText('wide', $style)
            $p.Image((Fill $red), [ElementRect]::new(50, 50, 50, 50))
            $p.Text('█', [Point]::new(0, 0), $style)
        } 75 75 25 75
        ($s.Size.Width -gt 30), ($s.Size.Height -gt 15)
        $colors
    }
    'draw-bad-numbers' = {
        $s = @{ Errors = '' }
        $color = Drawn {
            param($p)
            $p.Fill = $red
            $s.Errors = (Error { $p.Circle(50, 50, -50) }), (Error { $p.Rect(0, 0, 0, 5) }), (Error { $p.Rect(50, 50, -50, -50) }), (Error { $p.Rect(0, 0, [double]::NaN, 1) }), (Error { $p.Rect(0, 0, 9, 9, -1) })
        } 25 25
        $s.Errors
        $color
    }
    'draw-only-when-needed' = {
        $s = @{ Draws = 0 }
        $draw = [Action[Painter, LayoutSize]] { $s.Draws++ }
        $color = [State[Color]]::new($red)
        $window = Show { , [Container]::new([Shape]@{ Draw = $draw; Width = 10; Height = 10 }, [Cell]::Scope({ , [Container]@{ Width = 10; Height = 10; BackgroundColor = $color.Value } })) }
        $null = $window.Capture()
        $s.Draws
        $color.Value = $blue
        $window.RenderFrame()
        $null = $window.Capture()
        $s.Draws
    }
    'border-sides' = { Boxed @{ BorderWidth = 10; BorderColor = [Edges[Color]]::new($red, $green, $blue, [Color]::Black) } 50 25 75 50 50 75 25 50 50 50 }
    'border-start-and-end' = { Boxed @{ BorderStartWidth = 10; BorderStartColor = $red; BorderEndWidth = 10; BorderEndColor = $blue; Direction = 'RightToLeft' } 25 50 75 50 50 25 }
    'border-dashes' = {
        $points = foreach ($x in 20..79) { $x, 25 }
        'ffffff' -in (Boxed @{ BorderWidth = 10; BorderColor = $red; BorderStyle = 'Dashed' } @points) ? 'gaps' : 'solid'
    }
    'border-hides-the-content-below' = { Boxed @{ BackgroundColor = $red; BorderWidth = 10; BorderColor = $blue; BorderRadius = 30 } 22 22 25 50 50 50 }
    'outline' = { Boxed @{ OutlineWidth = 4; OutlineColor = $red; OutlineOffset = 5 } 13 50 18 50 25 50 }
    'shadow' = { Boxed @{ BackgroundColor = $red; BoxShadow = [BoxShadow]::new(10, 0, 0, $blue, 2) } 50 50 85 50 95 50 85 19 }
    'shadow-inside' = { Boxed @{ BackgroundColor = $red; BoxShadow = [BoxShadow]::new(10, 0, 0, $blue, 0, $true) } 25 50 50 50 15 50 }
    'shadows-in-order' = { Boxed @{ BoxShadows = [BoxShadow[]]([BoxShadow]::new(60, 0, 0, $red), [BoxShadow]::new(70, 0, 0, $blue)) } 85 50 145 50 }
    'gradient-direction' = {
        foreach ($angle in 0, 90, 180, 270) { Boxed @{ BackgroundGradient = [LinearGradient]::new($angle, [GradientStop]::new(0.5, $red), [GradientStop]::new(0.5, $blue)) } 22 50 50 22 }
    }
    'gradient-stops' = { Boxed @{ BackgroundGradient = [LinearGradient]::new(180, [GradientStop]::new(0.5, $red), [GradientStop]::new(0.5, $blue)) } 50 45 50 55 }
    'gradient-with-a-large-angle' = { Boxed @{ BackgroundGradient = [LinearGradient]::new(2e38, $red, $red) } 50 50 }
    'gradient-from-the-center' = { Boxed @{ BackgroundGradient = [RadialGradient]::new(0.5, 0.5, 0.5, [GradientStop]::new(0.5, $red), [GradientStop]::new(0.5, $blue)) } 50 50 50 25 21 21 }
    'opacity-of-a-group' = {
        $both = Boxed @{ Opacity = 0.5; BackgroundColor = [Color]::Black; Children = [Blob[]] (, [Container]@{ Width = 30; Height = 30; BackgroundColor = [Color]::Black }) } 25 25 70 70
        ($both[0] -eq $both[1]), ($both[0] -ne '000000')
    }
    'blend-modes' = {
        foreach ($mode in [Enum]::GetValues[BlendMode]()) {
            $color = Colors {
                Nest ([Container]@{ Width = 50; Height = 50 }) `
                    ([Container]@{ Position = 'Absolute'; Inset = 0; BackgroundColor = [Color]::Rgb(200, 100, 50) }) `
                    ([Container]@{ Position = 'Absolute'; Inset = 0; BackgroundColor = [Color]::Rgb(50, 100, 200); BlendMode = $mode })
            } 25 25
            "${mode}:$color"
        }
    }
    'clip-path' = { Boxed @{ BackgroundColor = $red; ClipPath = [VectorPath]::Parse('M0 0 H10 V10 Z', 10, 10); ClipPathFit = 'Fill' } 70 30 30 70 }
    'clip-of-rounded-corners' = { Boxed @{ BorderRadius = 30; Overflow = 'Hidden'; Children = [Blob[]] (, [Container]@{ Width = 60; Height = 60; BackgroundColor = $red }) } 22 22 50 50 }
    'clip-of-a-rotated-box' = { Boxed @{ Overflow = 'Hidden'; Transform = [Transform]::Rotation(45); Children = [Blob[]] (, [Container]@{ Width = 200; Height = 200; FlexShrink = 0; BackgroundColor = $red }) } 50 50 22 22 50 12 }
    'transform-order' = { Boxed @{ BackgroundColor = $red; Transform = [Transform]::new(100, 0, 90, 1, 2, 1) } 150 50 150 2 50 50 190 50 }
    'transform-origin' = { Boxed @{ BackgroundColor = $red; Transform = [Transform]::Scaling(0.5); TransformOriginX = 0; TransformOriginY = 0 } 25 25 55 55 }
    'fade-at-the-edges' = {
        $colors = Boxed @{ Overflow = 'Hidden'; OverflowFade = [Edges]::Vertical(20); Children = [Blob[]] (, [Container]@{ Width = 60; Height = 200; FlexShrink = 0; BackgroundColor = [Color]::Black }) } 50 50 50 78
        $colors[0], ($colors[1] -ne '000000')
    }
    'backdrop-blur' = {
        $edge = Colors {
            Nest ([Container]@{ Width = 100; Height = 100 }) `
                ([Container]@{ Position = 'Absolute'; Width = 50; Height = 100; BackgroundColor = [Color]::Black }) `
                ([Container]@{ Position = 'Absolute'; Width = 100; Height = 100; BackdropBlur = 10 })
        } 47 50 53 50
        ($edge[0] -ne '000000'), ($edge[1] -ne 'ffffff')
    }
    'pixel-edges-are-sharp' = {
        $window = Show {
            Nest ([Container]@{ Width = 100; Height = 100; BackgroundColor = [Color]::White }) ([Container]@{ Position = 'Absolute'; Left = 10.3; Top = 10.3; Width = 20; Height = 20; BorderWidth = 1; BorderColor = [Color]::Black })
        } 100 100 1.5
        $picture = $window.Capture()
        0..59 | ForEach-Object { Pixel $picture 30 $_ } | Sort-Object -Unique
    }
    'capture-formats' = {
        $picture = (Show { , [Container]@{ Flex = 1; BackgroundColor = $red } } 20 10 2).Capture()
        $copy = [ImageSource]::FromBytes($picture.EncodePng())
        $picture.Width, $picture.Height, $picture.RowBytes, $picture.Pixels.Length, $copy.Width, $copy.Height, $picture.ToImageSource().Width, $picture.IsDegraded
    }
    'offscreen-render' = {
        $session = [OffscreenRenderSession]::Create()
        $small = (RenderOffscreen $session ([Page]::new({ , [Container]@{ Width = 10; Height = 10; BackgroundColor = $red } })) ([OffscreenRenderOptions]::new([LayoutSize]::new(20, 10), 2))).Result
        $filled = (RenderOffscreen $session ([Page]::new()) ([OffscreenRenderOptions]::FromPixels(30, 30, 1, $blue))).Result
        $small.Width, $small.Height, (Pixel $small 5 5), $small.Pixels[-1], $filled.Width, (Pixel $filled 15 15), $session.RenderingDevice.Kind
        $session.Dispose()
    }
    'offscreen-error' = {
        $session = [OffscreenRenderSession]::Create()
        $task = RenderOffscreen $session ([Page]::new({ throw [FormatException]::new() })) ([OffscreenRenderOptions]::new([LayoutSize]::new(20, 10)))
        $task.Exception ? (Unwrap $task.Exception.InnerException).GetType().Name : 'None'
        $session.Dispose()
    }
}

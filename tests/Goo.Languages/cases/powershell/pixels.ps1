using namespace System
using namespace System.Collections.Generic
using namespace Goo

# Colors of single points in drawings that need more than a plain box.

function StrokeLine($linePainter, $x1, $y1, $x2, $y2, $lineStroke) {
    $linePainter.Stroke = $lineStroke
    $linePainter.Line($x1, $y1, $x2, $y2)
    $linePainter.Stroke = $null
}

# The number of dark points on a line of the picture.
function Dark($darkContent, $fromX, $toX, $lineY) {
    $picture = (Show { Nest ([Container]@{ BackgroundColor = [Color]::White; AlignItems = 'Start' }) (& $darkContent) } 200 200).Capture()
    $count = 0
    for ($x = $fromX; $x -lt $toX; $x++) { if ([Convert]::ToInt32((Pixel $picture $x $lineY).Substring(0, 2), 16) -lt 128) { $count++ } }
    $count
}

# Whether a click at each point reaches the element with the handler $click.
function Hits($hitContent) {
    $s = @{ Hits = 0 }
    $click = { $s.Hits++ }
    $window = Show { Nest ([Container]@{ Width = 400; Height = 300; AlignItems = 'Start' }) (& $hitContent) }
    for ($i = 0; $i -lt $args.Count; $i += 2) {
        $before = $s.Hits
        Click $window $args[$i] $args[$i + 1]
        $s.Hits -gt $before ? 'hit' : 'miss'
    }
}

[ordered]@{
    'dashed-line' = {
        Drawn {
            param($p)
            StrokeLine $p 10 20 90 20 ([Stroke]::Dashed($red, 10, [double[]](20, 10)))
            StrokeLine $p 10 50 90 50 ([Stroke]::Dashed($red, 10, [double[]](10, 20), 0, 'Round'))
            StrokeLine $p 10 80 90 80 ([Stroke]::Dashed($red, 10, [double[]](10, 20), 10, 'Square'))
        } 20 20 35 20 50 20 15 50 23 50 30 50 6 50 15 80 30 80 50 80 65 80
    }
    'dashed-line-with-odd-and-empty-parts' = {
        Drawn {
            param($p)
            StrokeLine $p 0 20 100 20 ([Stroke]::Dashed($red, 10, [double[]] 10))
            StrokeLine $p 0 50 100 50 ([Stroke]::Dashed($red, 10, [double[]](10, 20, 30)))
            StrokeLine $p 0 80 100 80 ([Stroke]::Dashed($red, 10, [double[]](0, 20), 0, 'Round'))
        } 5 20 15 20 25 20 5 50 20 50 45 50 65 50 80 50 1 80 10 80 20 80
        foreach ($dash in -1, [double]::NaN) { Error { [Stroke]::new($red, 1, 'Butt', 'Miter', 4, 'None', [double[]] $dash) } }
    }
    'dashed-curve' = {
        $counts = foreach ($dashes in [double[]] 1000, [double[]](5, 5)) {
            Dark { [Shape]@{ Width = 200; Height = 200; Draw = { param($p) $p.Stroke = [Stroke]::Dashed([Color]::Black, 10, $dashes); $p.Circle(100, 100, 80) } } } 0 200 22
        }
        ($counts[0] -gt $counts[1]), ($counts[1] -gt 0)
    }
    'corners-of-a-line' = {
        foreach ($corner in ('Miter', 4), ('Miter', 1), ('Round', 4), ('Bevel', 4)) {
            Drawn { param($p) $p.Stroke = [Stroke]::new($red, 16, 'Butt', $corner[0], $corner[1]); $p.Path([VectorPath]::Parse('M20 80L50 20L80 80')) } 50 8 50 13 50 20
        }
    }
    'line-with-a-fixed-width' = {
        Drawn {
            param($p)
            $scope = $p.Transform([Transform]::Scaling(4, 4))
            StrokeLine $p 2 5 20 5 ([Stroke]::new($red, 4, 'Butt', 'Miter', 4, 'NonScalingStroke'))
            StrokeLine $p 2 15 20 15 ([Stroke]::new($red, 4))
            $scope.Dispose()
        } 40 20 40 25 40 60 40 66
    }
    'closed-and-open-curves' = {
        Drawn { param($p) $p.Fill = $red; $p.Stroke = [Stroke]::new($blue, 6); $p.Path([VectorPath]::Parse('M20 20C20 60 80 60 80 20Z M20 80Q50 40 80 80')) } 50 40 50 20 50 60 50 75 50 90
    }
    'click-on-a-drawing' = { Hits { [Shape]@{ Width = 100; Height = 100; OnClick = $click; Draw = { param($p) $p.Fill = $red; $p.Circle(50, 50, 40) } } } 50 50 2 2 98 50 85 50 }
    'click-on-a-moved-and-cut-drawing' = {
        Hits {
            [Shape]@{
                Width = 100; Height = 100; OnClick = $click
                Draw = {
                    param($p)
                    $p.Fill = $red
                    $moved = $p.Transform([Transform]::Translation(50, 0))
                    $p.Rect(0, 0, 20, 20)
                    $moved.Dispose()
                    $cut = $p.Clip([ElementRect]::new(0, 50, 20, 20))
                    $p.Rect(0, 40, 100, 60)
                    $cut.Dispose()
                    StrokeLine $p 50 90 90 90 ([Stroke]::new($red, 8))
                    $p.Ellipse([Point]::new(80, 60), 15, 10)
                }
            }
        } 60 10 10 10 10 60 10 45 50 60 70 92 70 80 80 60 66 51
    }
    'click-on-a-ready-made-shape' = {
        Hits {
            Nest ([Container]@{ AlignItems = 'Start' }) ([Container]@{ Width = 40; Height = 40 }) ([Container]@{ Height = 10 }) `
                ([Shape]@{ Path = [VectorPath]::Parse('M0 0L100 0L0 100Z'); Width = 60; Height = 60; Fill = $red; OnClick = $click; Stroke = [Stroke]::new($blue, 4) })
        } 10 60 55 105 32 82
    }
    'click-in-a-cut-out' = { Hits { , [Container]@{ Width = 100; Height = 100; OnClick = $click; ClipPath = [VectorPath]::Parse('M50 0L100 100L0 100Z'); BackgroundColor = $red } } 50 60 5 5 95 5 95 98 }
    'click-in-round-corners' = {
        Hits { Nest ([Container]@{ Width = 100; Height = 100; BorderRadius = 50; Overflow = 'Hidden' }) ([Container]@{ Width = 100; Height = 100; OnClick = $click; BackgroundColor = $red }) } 50 50 3 3 97 97 50 2
    }
    'click-under-many-boxes' = {
        $hits = [List[string]]::new()
        $make = {
            param($i, $hits)
            , [Container]@{ Position = 'Absolute'; Left = $i * 5; Top = $i * 3; Width = 40; Height = 40; Transform = [Transform]::Rotation($i * 6); OnClick = { $hits.Add("$i ") }.GetNewClosure() }
        }
        $window = Show {
            $container = [Container]::new()
            foreach ($i in 0..59) { $container.Children.Add((& $make $i $hits)) }
            , $container
        }
        Click $window 20 20
        Click $window 200 130
        Click $window 390 10
        Click $window 315 197
        $hits -join ''
    }
    'dotted-border-with-round-corners' = {
        $counts = foreach ($border in ('Solid', 0), ('Dotted', 0), ('Dashed', 0), ('Solid', 40), ('Dotted', 40), ('Dashed', 40)) {
            Dark { , [Container]@{ Width = 150; Height = 100; BorderWidth = 8; BorderColor = [Color]::Black; BorderStyle = $border[0]; BorderRadius = $border[1] } } 0 150 4
        }
        $between = { param($count, $from, $to) $count -gt $from -and $count -lt $to }
        $counts[0], (& $between $counts[1] 50 110), (& $between $counts[2] 70 130), (& $between $counts[3] 95 115), (& $between $counts[4] 20 70), (& $between $counts[5] 30 80)
    }
    'different-corners' = { Boxed @{ BackgroundColor = $red; BorderTopLeftRadius = 30; BorderBottomRightRadius = 30; BorderWidth = 4; BorderColor = $blue } 22 22 78 22 22 78 78 78 50 50 50 21 30 30 }
    'shadow-with-different-corners' = {
        Boxed @{ BackgroundColor = [Color]::White; BorderTopLeftRadius = 30; BoxShadows = [BoxShadow[]] [BoxShadow]::new(0, 0, 0, $red, 10) } 12 12 88 12 50 12 50 50 5 50
        Boxed @{ BorderRadius = 30; BoxShadows = [BoxShadow[]] [BoxShadow]::new(0, 0, 0, $red, 10, $true) } 25 50 50 50 21 21
    }
    'shadow-of-a-drawing' = {
        Colors { [Shape]@{ Path = [VectorPath]::Parse('M0 0L100 0L0 100Z'); Margin = 30; Width = 40; Height = 40; Fill = $red; BoxShadows = [BoxShadow[]] [BoxShadow]::new(20, 20, 0, $blue) } } 35 35 65 65 55 55 85 85
    }
    'shadow-of-a-turned-box' = { Boxed @{ BackgroundColor = $red; Transform = [Transform]::Rotation(45); BoxShadows = [BoxShadow[]] [BoxShadow]::new(20, 0, 0, $blue) } 50 50 50 10 60 94 22 22 }
    'outline-with-a-gap' = {
        Boxed @{ BackgroundColor = $red; OutlineWidth = 4; OutlineOffset = 6; OutlineColor = $blue; BorderRadius = 10 } 50 12 50 17 50 22 11 11
        Boxed @{ BackgroundColor = $red; OutlineWidth = 4; OutlineOffset = -10; OutlineColor = $blue } 50 21 50 28 50 40
    }
    'group-that-is-half-seen' = {
        Colors {
            Nest ([Container]@{ Width = 100; Height = 100; Opacity = 0.5; BorderRadius = 20; Overflow = 'Hidden' }) `
                ([Container]@{ Width = 60; Height = 60; BackgroundColor = $red }) `
                ([Container]@{ Position = 'Absolute'; Left = 30; Top = 30; Width = 60; Height = 60; BackgroundColor = $blue })
        } 20 20 45 45 80 80 95 95 1 1
    }
    'group-in-a-group' = {
        Colors {
            $inner = Nest ([Container]@{ FlexDirection = 'Row'; Opacity = 0.5 }) ([Container]@{ Width = 50; Height = 50; BackgroundColor = $red }) ([Container]@{ Width = 50; Height = 50; MarginStart = -25; BackgroundColor = $blue })
            Nest ([Container]@{ Width = 100; Opacity = 0.5 }) $inner ([Container]@{ Height = 50; BackgroundColor = $red })
        } 10 10 40 10 10 60
    }
    'scrolled-picture' = {
        $area = [ElementHandle]::new()
        $window = Show {
            $container = [Container]@{ Handle = $area; Width = 100; Height = 100; Overflow = 'Scroll'; Scrollbar = [Scrollbar]::Hidden }
            foreach ($i in 0..19) { $container.Children.Add([Container]@{ Height = 50; FlexShrink = 0; BackgroundColor = $i % 2 ? $blue : $red }) }
            , $container
        } 100 100
        Pixel $window.Capture() 50 25
        foreach ($y in 50, 75, 110, 0) {
            $null = $area.JumpTo($null, $y)
            $window.RenderFrame()
            $picture = $window.Capture()
            (Pixel $picture 50 5) + (Pixel $picture 50 95)
        }
    }
    'scrollbars-on-both-sides' = {
        $bar = [Scrollbar]::new([Scrollbar]::Always)
        $bar.Thickness, $bar.ThumbColor, $bar.TrackColor = 10, $red, $blue
        $picture = (Show { Nest ([Container]@{ Width = 100; Height = 100; Overflow = 'Scroll'; Scrollbar = $bar }) ([Container]@{ Width = 500; Height = 500; FlexShrink = 0; BackgroundColor = [Color]::White }) } 100 100).Capture()
        foreach ($point in (95, 10), (95, 80), (10, 95), (80, 95), (50, 50)) { Pixel $picture @point }
    }
    'picture-made-small-and-large' = {
        $line = [byte[]]((255, 0, 0, 255) * 32 + (0, 0, 255, 255) * 32)
        $source = [ImageSource]::new(64, 64, [byte[]]($line * 64))
        Colors {
            Nest ([Row]@{ AlignItems = 'Start' }) `
                ([Image]@{ Source = $source; Width = 8; Height = 8 }) `
                ([Image]@{ Source = $source; Width = 200; Height = 200; Fit = 'Fill' }) `
                ([Image]@{ Source = $source; Width = 50; Height = 50; Transform = [Transform]::Rotation(180) })
        } 1 4 6 4 30 100 180 100 215 25 250 25
        $source.Dispose()
    }
    'picture-with-round-corners' = { Colors { [Image]@{ Source = Fill $red; Width = 100; Height = 100; BorderRadius = 50; Fit = 'Fill' } } 50 50 3 3 97 97 }
    'many-parts-that-overlap' = {
        $window = Show {
            $container = [Container]@{ BackgroundColor = [Color]::White }
            foreach ($i in 0..99) {
                $container.Children.Add([Container]@{ Position = 'Absolute'; Left = $i; Top = $i; Width = 100; Height = 100; BackgroundColor = [Color]::Rgb($i * 2, 0, 255 - $i * 2); Opacity = $i % 3 ? 1 : 0.5 })
            }
            , $container
        }
        $picture = $window.Capture()
        foreach ($point in (5, 5), (150, 150), (198, 198), (100, 50)) { Pixel $picture @point }
    }
    'picture-after-small-changes' = {
        $step = [State[int]]::new(0)
        $window = Show { Nest ([Container]@{ BackgroundColor = [Color]::White }) ([Container]@{ Position = 'Absolute'; Left = 10 + $step.Value * 20; Top = 10; Width = 10; Height = 10; BackgroundColor = $red }) } 100 100
        $looks = foreach ($i in 0..3) {
            $step.Value = $i
            $window.RenderFrame()
            $picture = $window.Capture()
            foreach ($x in 15, 35, 55, 75) { (Pixel $picture $x 15) -eq 'ff0000' ? 'x' : '-' }
            ' '
        }
        $looks -join ''
    }
    'text-shadow-and-outline' = {
        $count = {
            param($values, $color)
            $text = [Text](@{ Content = 'M'; FontFamily = 'Test'; FontSize = 80; FontWeight = 900 } + $values)
            $picture = (Show { Nest ([Container]@{ BackgroundColor = [Color]::White; AlignItems = 'Start' }) $text } 150 120).Capture()
            $colors = foreach ($y in 0..119) { foreach ($x in 0..149) { Pixel $picture $x $y } }
            @($colors -eq $color).Count
        }
        (& $count @{ Color = [Color]::Black; TextShadows = [TextShadow[]] [TextShadow]::new(20, 0, 0, $red) } 'ff0000') -gt 200
        (& $count @{ Color = [Color]::Black; TextStrokeWidth = 4; TextStrokeColor = $blue } '0000ff') -gt 200
        & $count @{ Color = [Color]::Transparent } 'ffffff'
    }
    'shader-options' = {
        $shader = [Shader]::new('Internal.backdrop_blur', [Container].Assembly)
        $shader.BackdropBlur, $shader.BackdropOutset, $shader.Playing = 4, 2, $true
        $shader.SamplesBackdrop, $shader.BackdropBlur, $shader.BackdropOutset, $shader.Playing
        $shader.Elapsed = [TimeSpan]::FromSeconds(3)
        $shader.Playing = $false
        Error { $shader.SamplesBackdrop = $false }
        $shader.BackdropBlur = $shader.BackdropOutset = 0
        $shader.SamplesBackdrop = $false
        ($shader.Elapsed -ge [TimeSpan]::FromSeconds(3)), $shader.Playing, $shader.SamplesBackdrop, $shader.BackdropBlur
        Error { $shader.BackdropBlur = -1 }
        Error { $shader.BackdropOutset = [double]::NaN }
        Error { $shader.Elapsed = [TimeSpan]::FromSeconds(-1) }
        Error { [Shader]::new('none', [Container].Assembly) }
        Error { [Shader]::FromBytes([byte[]]@()) }
    }
}

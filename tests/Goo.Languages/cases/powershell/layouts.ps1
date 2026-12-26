using namespace System
using namespace System.Collections.Generic
using namespace Goo

# Puts each child below and right of the one before it.
class Stairs : Goo.LayoutAlgorithm {
    static [LayoutKey[double]] $Step = [LayoutKey[double]]::new(10)

    [LayoutSize] Measure([LayoutContext] $context, [LayoutSize] $available) {
        $width = $height = 0
        for ($i = 0; $i -lt $context.ChildCount; $i++) {
            $size = $context.MeasureChild($i, $available)
            $width += $size.Width
            $height += $size.Height
        }
        return [LayoutSize]::new($width, $height)
    }

    [void] Arrange([LayoutContext] $context, [LayoutSize] $finalSize) {
        $at = 0
        for ($i = 0; $i -lt $context.ChildCount; $i++) {
            $size = $context.MeasureChild($i, $finalSize)
            $context.ArrangeChild($i, [ElementRect]::new($at, $at, $size.Width, $size.Height))
            $at += $context.GetChildTrait($i, [Stairs]::Step)
        }
    }
}

# Reports what a layout can read.
class Probe : Goo.LayoutAlgorithm {
    [Action[string]] $Report

    Probe([Action[string]] $report) { $this.Report = $report }

    [LayoutSize] Measure([LayoutContext] $context, [LayoutSize] $available) { return $available }

    [void] Arrange([LayoutContext] $context, [LayoutSize] $finalSize) {
        $seen = if ($context.ChildCount) {
            $context.ChildCount, $context.ChildDisplay(0), (N $context.ColumnGap), (N $context.RowGap), $context.Direction, (N $context.PixelDensity)
            N $context.ResolveLength([Length]::Percent(10), 'Horizontal') $context.ResolveLength([Length]::Percent(10), 'Vertical')
            ($null -eq $context.ResolveLength([Length]::Auto, 'Vertical')), ($context.MeasureChildBaseline(1, [LayoutConstraint]::Unbounded, [LayoutConstraint]::Unbounded) -gt 0)
            $context.HasChildTrait(0, [Stairs]::Step), [object]::ReferenceEquals($context.Scratch[Collections.Generic.List[int]](), $context.Scratch[Collections.Generic.List[int]]())
        }
        $this.Report.Invoke((Join @seen))
        for ($i = 0; $i -lt $context.ChildCount; $i++) { $context.ArrangeChild($i, [ElementRect]::new()) }
    }
}

function Block($blockHandle, $wide, $high) { , [Container]@{ Handle = $blockHandle; Width = $wide; Height = $high; FlexShrink = 0 } }

# Three boxes of 20, 30 and 40 units in a row of 200 units.
function InRow($rowValues) {
    $rowBoxes = Handles 3
    Boxes { Nest ([Row](@{ Width = 200; Height = 60 } + $rowValues)) (Block $rowBoxes[0] 20 10) (Block $rowBoxes[1] 30 20) (Block $rowBoxes[2] 40 30) } @rowBoxes
}

# The size of a box with a width that is not in layout units, in a parent of 200 units.
function WidthOf($boxWidth) {
    $widthBox = [ElementHandle]::new()
    $null = Show {
        $wrapping = Nest ([Container]@{ Handle = $widthBox; Width = $boxWidth; FlexDirection = 'Row'; FlexWrap = 'Wrap'; AlignSelf = 'Start' }) ([Container]@{ Width = 50; Height = 10 }) ([Container]@{ Width = 30; Height = 10 })
        , [Container]::new((Nest ([Container]@{ Width = 200; FontSize = 20 }) $wrapping))
    }
    N $widthBox.BorderBox.Width
}

function Laid($layoutValue, $childCount, $placeChild = { param($child) , $child }, [switch] $Sized) {
    $laidBoxes = @(Handles $childCount)
    Boxes {
        $laidChildren = for ($i = 0; $i -lt $childCount; $i++) {
            $laidChild = $Sized ? [Container]@{ Handle = $laidBoxes[$i]; MinWidth = 10; MinHeight = 10 } : (Block $laidBoxes[$i] 20 10)
            & $placeChild $laidChild $i
        }
        Nest ([Container]@{ Width = 200; Height = 100; Layout = $layoutValue }) @laidChildren
    } @laidBoxes
}

[ordered]@{
    'row-and-column' = {
        $a, $b, $c, $d = Handles 4
        Boxes { , [Column]::new([Row]::new((Block $a 20 10), (Block $b 20 10)), (Block $c 20 10), (Block $d 20 10)) } $a $b $c $d
    }
    'container-is-a-column' = {
        $a, $b = Handles 2
        Boxes { , [Container]::new((Block $a 20 10), (Block $b 20 10)) } $a $b
    }
    'justify-start' = { InRow @{ JustifyContent = 'Start' } }
    'justify-center' = { InRow @{ JustifyContent = 'Center' } }
    'justify-end' = { InRow @{ JustifyContent = 'End' } }
    'justify-between' = { InRow @{ JustifyContent = 'SpaceBetween' } }
    'justify-around' = { InRow @{ JustifyContent = 'SpaceAround' } }
    'justify-evenly' = { InRow @{ JustifyContent = 'SpaceEvenly' } }
    'align-start' = { InRow @{ AlignItems = 'Start' } }
    'align-center' = { InRow @{ AlignItems = 'Center' } }
    'align-end' = { InRow @{ AlignItems = 'End' } }
    'align-stretch' = {
        $box = [ElementHandle]::new()
        Boxes { Nest ([Row]@{ Height = 50 }) ([Container]@{ Handle = $box; Width = 10 }) } $box
    }
    'align-self' = {
        $boxes = Handles 4
        Boxes {
            Nest ([Row]@{ Height = 50; AlignItems = 'End' }) `
                ([Container]@{ Handle = $boxes[0]; Width = 10; Height = 10; AlignSelf = 'Start' }) `
                ([Container]@{ Handle = $boxes[1]; Width = 10; Height = 10; AlignSelf = 'Center' }) `
                ([Container]@{ Handle = $boxes[2]; Width = 10; Height = 10; AlignSelf = 'End' }) `
                ([Container]@{ Handle = $boxes[3]; Width = 10; AlignSelf = 'Stretch' })
        } @boxes
    }
    'align-baseline' = {
        $a, $b = Handles 2
        $null = Show { Nest ([Row]@{ AlignItems = 'Baseline' }) ([Text]@{ Content = 'a'; Handle = $a; FontFamily = 'Test'; FontSize = 10 }) ([Text]@{ Content = 'a'; Handle = $b; FontFamily = 'Test'; FontSize = 40 }) }
        ($a.BorderBox.Y -gt 5), (N $b.BorderBox.Y)
    }
    'grow' = {
        $a, $b, $c = Handles 3
        Boxes { Nest ([Row]@{ Width = 200; Height = 10 }) ([Container]@{ Handle = $a; FlexGrow = 1 }) ([Container]@{ Handle = $b; FlexGrow = 3 }) ([Container]@{ Handle = $c; Width = 40 }) } $a $b $c
    }
    'shrink' = {
        $a, $b, $c = Handles 3
        Boxes { Nest ([Row]@{ Width = 250; Height = 10 }) ([Container]@{ Handle = $a; Width = 200 }) ([Container]@{ Handle = $b; Width = 200; FlexShrink = 3 }) ([Container]@{ Handle = $c; Width = 50; FlexShrink = 0 }) } $a $b $c
    }
    'basis' = {
        $a, $b = Handles 2
        Boxes { Nest ([Row]@{ Width = 200; Height = 10 }) ([Container]@{ Handle = $a; FlexBasis = 50; Width = 10 }) ([Container]@{ Handle = $b; FlexBasis = [Length]::Percent(25) }) } $a $b
    }
    'flex' = {
        $a, $b = Handles 2
        Boxes { Nest ([Row]@{ Width = 300; Height = 10 }) ([Container]@{ Handle = $a; Flex = 1; Width = 100 }) ([Container]@{ Handle = $b; Flex = 2 }) } $a $b
    }
    'limits-while-flexing' = {
        $a, $b, $c = Handles 3
        Boxes { Nest ([Row]@{ Width = 300; Height = 10 }) ([Container]@{ Handle = $a; Flex = 1; MaxWidth = 30 }) ([Container]@{ Handle = $b; Flex = 1; MinWidth = 150 }) ([Container]@{ Handle = $c; Flex = 1 }) } $a $b $c
    }
    'content-does-not-shrink' = {
        $box = [ElementHandle]::new()
        Boxes { Nest ([Row]@{ Width = 50; Height = 10 }) (Nest ([Container]@{ Handle = $box; Flex = 1 }) ([Container]@{ Width = 80; FlexShrink = 0 })) } $box
    }
    'wrap' = {
        $a, $b, $c = Handles 3
        Boxes { Nest ([Row]@{ Width = 200; FlexWrap = 'Wrap'; RowGap = 5; ColumnGap = 10 }) (Block $a 80 10) (Block $b 80 10) (Block $c 80 10) } $a $b $c
    }
    'wrap-reverse' = {
        $a, $b, $c = Handles 3
        Boxes { Nest ([Row]@{ Width = 200; Height = 20; FlexWrap = 'WrapReverse' }) (Block $a 80 10) (Block $b 80 10) (Block $c 80 10) } $a $b $c
    }
    'align-the-lines' = {
        foreach ($align in 'Start', 'Center', 'End', 'SpaceBetween', 'SpaceAround', 'Stretch') {
            $a, $b = Handles 2
            $null = Show { Nest ([Row]@{ Width = 100; Height = 100; FlexWrap = 'Wrap'; AlignContent = $align }) (Block $a 80 10) (Block $b 80 10) }
            (N $a.BorderBox.Y $b.BorderBox.Y) -join ','
        }
    }
    'reverse-directions' = {
        $a, $b, $c, $d = Handles 4
        Boxes {
            , [Column]::new(
                (Nest ([Container]@{ FlexDirection = 'RowReverse'; Width = 100; Height = 10 }) (Block $a 20 10) (Block $b 30 10)),
                (Nest ([Container]@{ FlexDirection = 'ColumnReverse'; Width = 100; Height = 50 }) (Block $c 20 10) (Block $d 30 10)))
        } $a $b $c $d
    }
    'gap-before-row-and-column-gap' = { InRow @{ Gap = 5; ColumnGap = 9; AlignItems = 'Start' } }
    'gap-in-percent' = { InRow @{ Gap = [Length]::Percent(10); AlignItems = 'Start' } }
    'right-to-left' = { InRow @{ Direction = 'RightToLeft'; AlignItems = 'Start' } }
    'start-and-end-spacing' = {
        $a, $b = Handles 2
        $make = { param($box, $direction) Nest ([Container]@{ Width = 100; PaddingStart = 10; PaddingEnd = 20; Direction = $direction }) ([Container]@{ Handle = $box; Height = 10; MarginStart = 5; MarginEnd = 7 }) }
        Boxes { , [Column]::new((& $make $a 'LeftToRight'), (& $make $b 'RightToLeft')) } $a $b
    }
    'padding-border-and-content' = {
        $box = [ElementHandle]::new()
        Boxes { , [Container]@{ Handle = $box; Width = 100; Height = 50; Padding = [Edges]::new(1, 2, 3, 4); BorderWidth = [Edges]::new(5, 6, 7, 8); AlignSelf = 'Start' } } $box
        $content = $box.ContentBox
        (N $content.X $content.Y $content.Width $content.Height) -join ','
    }
    'margin' = {
        $box = [ElementHandle]::new()
        Boxes { Nest ([Container]@{ Width = 100 }) ([Container]@{ Handle = $box; Margin = [Edges]::new(1, 2, 3, 4); Height = 10 }) ([Container]@{ Height = 1 }) } $box
    }
    'negative-margin' = {
        $a, $b = Handles 2
        Boxes { Nest ([Column]@{ Width = 100 }) ([Container]@{ Handle = $a; Height = 20 }) ([Container]@{ Handle = $b; Height = 20; Margin = [Edges]::new(-5, 0, 0, -3) }) } $a $b
    }
    'percent-of-the-parent' = {
        $box = [ElementHandle]::new()
        Boxes { Nest ([Container]@{ Width = 200; Height = 100 }) ([Container]@{ Handle = $box; Width = [Length]::Percent(50); Height = [Length]::Percent(25); Padding = [Length]::Percent(10) }) } $box
    }
    'percent-of-an-open-parent' = {
        $box = [ElementHandle]::new()
        Boxes { Nest ([Container]@{ Width = 100; Height = 80 }) (Nest ([Container]@{ FlexShrink = 0 }) ([Container]@{ Handle = $box; Height = [Length]::Percent(50); MinHeight = 7 })) } $box
    }
    'units-of-the-window' = { [Length]::Vw(10), [Length]::Vh(10), [Length]::Vmin(10), [Length]::Vmax(10) | ForEach-Object { WidthOf $_ } }
    'units-of-the-font' = { [Length]::Em(2), [Length]::Rem(2) | ForEach-Object { WidthOf $_ } }
    'widths-from-the-content' = { [Length]::MinContent, [Length]::MaxContent, [Length]::FitContent(60), [Length]::FitContent(500), [Length]::Auto | ForEach-Object { WidthOf $_ } }
    'least-beats-most' = {
        $box = [ElementHandle]::new()
        Boxes { , [Container]@{ Handle = $box; Width = 50; MinWidth = 80; MaxWidth = 60; Height = 100; MaxHeight = 40; AlignSelf = 'Start' } } $box
    }
    'ratio' = {
        $a, $b, $c = Handles 3
        Boxes { Nest ([Column]@{ AlignItems = 'Start' }) ([Container]@{ Handle = $a; Width = 100; AspectRatio = 2 }) ([Container]@{ Handle = $b; Height = 30; AspectRatio = 2 }) ([Container]@{ Handle = $c; Width = 100; AspectRatio = 2; MaxHeight = 20 }) } $a $b $c
    }
    'absolute-edges' = {
        $a, $b, $c, $d = Handles 4
        Boxes {
            Nest ([Container]@{ Width = 200; Height = 100; Padding = 3 }) `
                ([Container]@{ Handle = $a; Position = 'Absolute'; Left = 10; Top = 5; Width = 20; Height = 10 }) `
                ([Container]@{ Handle = $b; Position = 'Absolute'; Right = 10; Bottom = 5; Width = 20; Height = 10 }) `
                ([Container]@{ Handle = $c; Position = 'Absolute'; Inset = 8 }) `
                ([Container]@{ Handle = $d; Position = 'Absolute'; Inset = [Length]::Percent(10); Right = 0 })
        } $a $b $c $d
    }
    'absolute-without-edges' = {
        $box = [ElementHandle]::new()
        Boxes { Nest ([Container]@{ Width = 50; Height = 50; Padding = 3; JustifyContent = 'Center' }) ([Container]@{ Height = 10 }) ([Container]@{ Handle = $box; Position = 'Absolute'; Width = 5; Height = 5 }) } $box
    }
    'absolute-skips-static-parents' = {
        $a, $b = Handles 2
        $make = {
            param($box, $position)
            $middle = Nest ([Container]@{ Width = 50; Height = 20; Margin = 10; Position = $position }) ([Container]@{ Handle = $box; Position = 'Absolute'; Left = 0; Top = 0; Width = 5; Height = 5 })
            Nest ([Container]@{ Position = 'Relative'; Height = 40 }) $middle
        }
        Boxes { , [Column]::new((& $make $a 'Relative'), (& $make $b 'Static')) } $a $b
    }
    'relative-offset' = {
        $a, $b = Handles 2
        Boxes { , [Column]::new([Container]@{ Handle = $a; Position = 'Relative'; Left = 5; Top = 6; Width = 10; Height = 10 }, (Block $b 10 10)) } $a $b
    }
    'display-none' = {
        $a, $b, $c = Handles 3
        $null = Show { Nest ([Row]@{ Gap = 5 }) (Block $a 10 10) ([Container]@{ Handle = $b; Width = 10; Height = 10; Display = 'None' }) (Block $c 10 10) }
        Box $c
        $b.IsMounted
        Box $b
    }
    'visibility-hidden' = {
        $a, $b = Handles 2
        Boxes { , [Row]::new([Container]@{ Handle = $a; Width = 10; Height = 10; Visibility = 'Hidden' }, (Block $b 10 10)) } $a $b
    }
    'transform-keeps-the-layout' = {
        $a, $b = Handles 2
        $null = Show { Nest ([Column]@{ AlignItems = 'Start' }) ([Container]@{ Handle = $a; Width = 20; Height = 20; Transform = [Transform]::new([Length]::Percent(50), 5, 0, 2) }) (Block $b 10 10) }
        $raw = $a.RawBorderBox
        Box $a
        (N $raw.X $raw.Y $raw.Width $raw.Height) -join ','
        Box $b
    }
    'size-changes-with-the-window' = {
        $box = [ElementHandle]::new()
        $window = Show { , [Container]@{ Handle = $box; Flex = 1 } }
        Box $box
        $window.Resize(200, 100, 200, 100)
        $window.RenderFrame()
        Box $box
    }
    'scale-of-the-window' = {
        $box = [ElementHandle]::new()
        $window = Show { , [Container]@{ Handle = $box; Width = [Length]::Percent(50); Height = 10.3 } } 200 100 2
        $picture = $window.Capture()
        (Box $box), $picture.Width, $picture.Height
        $window.Window.UiScale = 2
        $window.RenderFrame()
        Box $box
    }
    'grid-fixed-and-shared' = { Laid ([Grid]::new([GridTrack]::Fixed(50), [GridTrack]::Fr(), [GridTrack]::Fr(2))) 4 -Sized }
    'grid-content-tracks' = { Laid ([Grid]::new([GridTrack]::Auto(), [GridTrack]::MinContent(), [GridTrack]::MaxContent(30), [GridTrack]::Fr())) 4 -Sized }
    'grid-rows-and-gap' = {
        $boxes = Handles 4
        $grid = [Grid]::new([GridTrack[]]([GridTrack]::Fr(), [GridTrack]::Fr()), [GridTrack[]]([GridTrack]::Fixed(20), [GridTrack]::Fr()))
        Boxes {
            $children = foreach ($box in $boxes) { , [Container]@{ Handle = $box } }
            Nest ([Container]@{ Width = 210; Height = 100; ColumnGap = 10; RowGap = 4; Layout = $grid }) @children
        } @boxes
    }
    'grid-places' = {
        Laid ([Grid]@{ Columns = [GridTrack]::Repeat(3, [GridTrack]::Fixed(30)); AutoRows = [GridTrack]::Fixed(20) }) 4 -Sized {
            param($child, $i)
            switch ($i) {
                0 { , [Grid]::Place[Container]($child, 2, 1) }
                1 { , [Grid]::Span[Container]($child, 2) }
                2 { , [Grid]::Span[Container]($child, $null, 2) }
                3 { , $child }
            }
        }
    }
    'grid-aligns' = {
        Laid ([Grid]@{ Columns = [GridTrack[]][GridTrack]::Fixed(60); AutoRows = [GridTrack]::Fixed(30); HorizontalAlign = 'Center'; VerticalAlign = 'End' }) 2 {
            param($child, $i)
            , ($i ? [Grid]::Align($child, 'End', 'Start') : $child)
        }
    }
    'grid-by-columns' = { Laid ([Grid]@{ Rows = [GridTrack]::Repeat(2, [GridTrack]::Fixed(20)); AutoColumns = [GridTrack]::Fixed(30); Flow = 'Column' }) 3 -Sized }
    'grid-dense' = {
        $place = { param($child, $i) , ($i -eq 1 ? [Grid]::Span[Container]($child, 2) : $child) }
        $columns, $rows = [GridTrack]::Repeat(2, [GridTrack]::Fixed(20)), [GridTrack]::Fixed(10)
        Laid ([Grid]@{ Columns = $columns; AutoRows = $rows; Dense = $false }) 3 $place -Sized
        '|'
        Laid ([Grid]@{ Columns = $columns; AutoRows = $rows; Dense = $true }) 3 $place -Sized
    }
    'grid-as-many-as-fit' = {
        Laid ([Grid]::AutoFill(60)) 2 -Sized
        '|'
        Laid ([Grid]::AutoFit(60)) 2 -Sized
    }
    'grid-hidden-child' = {
        $a, $b = Handles 2
        Boxes { Nest ([Container]@{ Width = 100; Layout = [Grid]::new([GridTrack]::Fr(), [GridTrack]::Fr()) }) ([Container]@{ Display = 'None' }) ([Container]@{ Handle = $a; Height = 5 }) ([Container]@{ Handle = $b; Height = 5 }) } $a $b
    }
    'grid-right-to-left' = {
        $a, $b = Handles 2
        Boxes { Nest ([Container]@{ Width = 100; Direction = 'RightToLeft'; Layout = [Grid]::new([GridTrack]::Fixed(20), [GridTrack]::Fixed(30)) }) ([Container]@{ Handle = $a; Height = 5 }) ([Container]@{ Handle = $b; Height = 5 }) } $a $b
    }
    'dock-edges' = {
        Laid ([Dock]::Default) 5 -Sized {
            param($child, $i)
            switch ($i) {
                0 { , [Dock]::Top($child) }
                1 { , [Dock]::Left($child) }
                2 { , [Dock]::Right($child) }
                3 { , [Dock]::Bottom($child) }
                4 { , $child }
            }
        }
    }
    'dock-keeps-the-last-size' = { Laid ([Dock]::new($false)) 2 { param($child, $i) , ($i ? [Dock]::Place($child, 'End') : [Dock]::Start($child)) } -Sized }
    'dock-right-to-left' = {
        $a, $b = Handles 2
        Boxes { Nest ([Container]@{ Width = 100; Height = 10; Direction = 'RightToLeft'; Layout = [Dock]::Default }) ([Dock]::Start([Container]@{ Handle = $a; Width = 20 })) ([Dock]::Fill([Container]@{ Handle = $b })) } $a $b
    }
    'overlay-places' = {
        Laid ([Overlay]::Center) 3 {
            param($child, $i)
            switch ($i) {
                0 { , $child }
                1 { , [Overlay]::Place[Container]($child, 'End', 'Start') }
                2 { , [Overlay]::Place[Container]($child, 'Start') }
            }
        }
    }
    'overlay-size' = {
        $a, $b = Handles 2
        Boxes { , [Container]::new((Nest ([Container]@{ Handle = $b; Layout = [Overlay]::Default; AlignSelf = 'Start' }) ([Container]@{ Handle = $a; Width = 50; Height = 20 }) ([Overlay]::Place[Container]([Container]@{ Width = 200; Height = 90 }, $null, $null, $true)))) } $b
    }
    'sized-gets-the-space' = {
        $seen = [List[string]]::new()
        $width = [State[int]]::new(100)
        $window = Show {
            $sized = [Sized]::new({ param($size) $seen.Add((N $size.Width $size.Height) -join 'x'); , [Container]::new() })
            $sized.Flex = 1
            Nest ([Container]@{ Width = $width.Value; Height = 50 }) $sized
        }
        $width.Value = 80
        Frames $window 2
        $seen
    }
    'sized-with-a-key' = {
        $s = @{ Builds = 0 }
        $window = Show {
            $sized = [Sized]::new({ param($size) $size.Width -lt 90 ? 1 : 0 }, { param($wide) $s.Builds++; [Text]::new($wide) })
            $sized.Flex = 1
            $sized
        }
        $window.Resize(95, 50, 95, 50)
        Frames $window 2
        $s.Builds
        $window.Resize(80, 50, 80, 50)
        Frames $window 2
        $s.Builds, (Shown $window)
    }
    'custom-layout' = { Laid ([Stairs]::new()) 3 }
    'custom-layout-measures' = {
        $box = [ElementHandle]::new()
        Boxes { , [Container]::new((Nest ([Container]@{ Handle = $box; Layout = [Stairs]::new(); AlignSelf = 'Start'; Padding = 3 }) ([Container]@{ Width = 20; Height = 10 }) ([Container]@{ Width = 20; Height = 10 }))) } $box
    }
    'custom-layout-values' = {
        $a, $b = Handles 2
        Boxes { Nest ([Container]@{ Layout = [Stairs]::new(); Width = 200; Height = 100 }) ([Stairs]::Step.Set([Container]@{ Handle = $a; Width = 5; Height = 5 }, 50)) ([Container]@{ Handle = $b; Width = 5; Height = 5 }) } $a $b
    }
    'layout-key' = {
        $key = [LayoutKey[int]]::new(7)
        $box = [Container]::new()
        $key.Has($box), $key.Get($box), $key.Default
        $null = $key.Set($box, 9)
        $key.Has($box), $key.Get($box), $key.Clear($box), $key.Clear($box), $key.Get($box)
    }
    'custom-layout-context' = {
        $s = @{ Seen = '' }
        $null = Show {
            Nest ([Container]@{ Width = 200; Height = 100; ColumnGap = 3; RowGap = 4; Direction = 'RightToLeft'; Layout = [Probe]::new({ param($text) $s.Seen = $text }) }) `
                ([Container]@{ Width = 30; Height = 10; Display = 'None' }) `
                ([Text]@{ Content = 'a'; FontFamily = 'Test'; FontSize = 20 })
        }
        $s.Seen
    }
    'custom-layout-error' = {
        $page = [Page]@{ Content = { , [Container]@{ Width = 10; Height = 10; Layout = [Probe]::new({ throw [FormatException]::new('layout') }) } }; OnFailed = { param($failure) [Text]::new($failure.Message) } }
        $window = Show $page
        $window.RenderFrame()
        Shown $window
    }
    'z-order-in-the-picture' = {
        $at = { param($color, $z) , [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; BackgroundColor = $color; ZIndex = $z } }
        Colors { , [Container]::new((& $at $red $null), (& $at $blue $null)) } 5 5
        Colors { , [Container]::new((& $at $red 1), (& $at $blue $null)) } 5 5
        Colors { , [Container]::new((& $at $red $null), (& $at $blue -1)) } 5 5
    }
    'overflow-cuts' = {
        foreach ($overflow in 'Visible', 'Hidden', 'Scroll') {
            Colors { Nest ([Container]@{ Width = 50; Height = 50; Overflow = $overflow }) ([Container]@{ Width = 100; Height = 100; FlexShrink = 0; BackgroundColor = [Color]::Black }) } 70 20 20 20
        }
    }
    'fractions-meet' = {
        $a, $b, $c = Handles 3
        $null = Show { Nest ([Row]@{ Width = 100; Height = 10 }) ([Container]@{ Handle = $a; Flex = 1 }) ([Container]@{ Handle = $b; Flex = 1 }) ([Container]@{ Handle = $c; Flex = 1 }) }
        ($a.BorderBox.Right -eq $b.BorderBox.X), ($b.BorderBox.Right -eq $c.BorderBox.X), (N $c.BorderBox.Right)
    }
}

using namespace System
using namespace System.Collections.Generic
using namespace System.Linq
using namespace System.Numerics
using namespace System.Text
using namespace System.Threading.Tasks
using namespace Goo
using namespace Goo.Embedding

# The other ways to write a value: each constructor, setter, conversion and list.

function Look($lookedColor) { $lookedColor.R, $lookedColor.G, $lookedColor.B, $lookedColor.A -join ',' }

function LookGradient($lookedGradient) {
    $head = $lookedGradient -is [LinearGradient] ? $lookedGradient.Angle : "$($lookedGradient.CenterX):$($lookedGradient.CenterY):$($lookedGradient.Radius)"
    "${head}:$(($lookedGradient.Stops | ForEach-Object { "$(N $_.Offset)=$($_.Color.R)" }) -join ';')"
}

# What a box gives back, and whether it is empty after every value is removed.
function GivenBack($givenBox, $givenValues, $readBox) {
    & $readBox $givenBox
    foreach ($name in $givenValues.Keys) { $givenBox.$name = $givenBox.$name -is [bool] ? $false : $null }
    @(& $readBox $givenBox | Where-Object { $_ }).Count -eq 0
}

# Whether the picture is between the first and the last one half a second after the property changes.
function Pace($pacedName, $pacedContent) {
    $first, $half, $last = foreach ($frames in 0, 30, 70) {
        $on = $false
        $pacedPage = [Page]::new({
            $element = & $pacedContent
            $element.TransitionDuration, $element.TransitionEasing, $element.TransitionProperties = [TimeSpan]::FromSeconds(1), 'Linear', [TransitionProperty[]] $pacedName
            Nest ([Container]@{ BackgroundColor = [Color]::White; AlignItems = 'Start' }) $element
        })
        $pacedWindow = Show $pacedPage 80 80
        if ($frames) {
            $on = $true
            $pacedPage.Redraw()
            Frames $pacedWindow $frames
        }
        , $pacedWindow.Capture().Pixels
    }
    if (SamePixels $first $last) { 'same' }
    elseif (SamePixels $half $first) { 'late' }
    elseif (SamePixels $half $last) { 'at-once' }
    else { 'moves' }
}

# The names of the properties grouped by what they do. The script blocks see $on.
function Groups($grouped) {
    $paces = foreach ($name in $grouped.Keys) { [pscustomobject]@{ Name = $name; Pace = Pace $name $grouped[$name] } }
    foreach ($group in $paces | Group-Object Pace) { "$($group.Name): $($group.Group.Name -join ',')" }
}

function Changed($defaults, $changes) {
    foreach ($name in $changes.Keys) { $defaults[$name] = $changes[$name] }
    $defaults
}

function Square($squareValues) {
    Nest ([Container](Changed @{ Width = 40; Height = 40; BackgroundColor = $red } $squareValues)) ([Container]@{ Width = 10; Height = 10; BackgroundColor = $blue }) ([Container]@{ Width = 10; Height = 10; BackgroundColor = $blue })
}

function Letters($lettersValues) { [Text](Changed @{ Content = 'abc'; FontFamily = 'Test'; FontSize = 20; Color = $red } $lettersValues) }

function Outlined($outlinedValues) { [Shape](Changed @{ Path = [VectorPath]::Rect(); Width = 60; Height = 60; Stroke = [Stroke]::new($blue, 5) } $outlinedValues) }

[ordered]@{
    'sizes-and-spaces-change-over-time' = {
        Groups ([ordered]@{
            Width = { Square @{ Width = $on ? 60 : 30 } }
            Height = { Square @{ Height = $on ? 60 : 30 } }
            MinWidth = { Square @{ MinWidth = $on ? 70 : 50 } }
            MinHeight = { Square @{ MinHeight = $on ? 70 : 50 } }
            MaxWidth = { Square @{ MaxWidth = $on ? 10 : 30 } }
            MaxHeight = { Square @{ MaxHeight = $on ? 10 : 30 } }
            AspectRatio = { Square @{ Height = $null; AspectRatio = $on ? 1 : 2 } }
            Padding = { Square @{ Padding = $on ? 10 : 0 } }
            PaddingLeft = { Square @{ Padding = [Edges]@{ Left = $on ? 10 : 0 } } }
            PaddingTop = { Square @{ Padding = [Edges]@{ Top = $on ? 10 : 0 } } }
            PaddingRight = { Square @{ AlignItems = 'End'; Padding = [Edges]@{ Right = $on ? 10 : 0 } } }
            PaddingBottom = { Square @{ JustifyContent = 'End'; Padding = [Edges]@{ Bottom = $on ? 10 : 0 } } }
            Margin = { Square @{ Margin = $on ? 10 : 0 } }
            MarginLeft = { Square @{ Margin = [Edges]@{ Left = $on ? 10 : 0 } } }
            MarginTop = { Square @{ Margin = [Edges]@{ Top = $on ? 10 : 0 } } }
            MarginRight = { Square @{ AlignSelf = 'End'; Margin = [Edges]@{ Right = $on ? 10 : 0 } } }
            MarginBottom = { Square @{ Position = 'Absolute'; Bottom = 0; Margin = [Edges]@{ Bottom = $on ? 10 : 0 } } }
            Gap = { Square @{ Gap = $on ? 20 : 0 } }
            RowGap = { Square @{ RowGap = $on ? 20 : 0 } }
            ColumnGap = { Square @{ FlexDirection = 'Row'; ColumnGap = $on ? 20 : 0 } }
            FlexBasis = { Square @{ FlexShrink = 0; FlexBasis = $on ? 60 : 30 } }
            Left = { Square @{ Position = 'Absolute'; Left = $on ? 20 : 0 } }
            Top = { Square @{ Position = 'Absolute'; Top = $on ? 20 : 0 } }
            Right = { Square @{ Position = 'Absolute'; Right = $on ? 20 : 0 } }
            Bottom = { Square @{ Position = 'Absolute'; Bottom = $on ? 20 : 0 } }
        })
    }
    'paint-changes-over-time' = {
        Groups ([ordered]@{
            BackgroundColor = { Square @{ BackgroundColor = $on ? $blue : $red } }
            BackgroundGradient = { Square @{ BackgroundGradient = [LinearGradient]::new(($on ? $blue : $red), $red) } }
            BorderRadius = { Square @{ BorderRadius = $on ? 20 : 0 } }
            BorderTopLeftRadius = { Square @{ Padding = 20; BorderTopLeftRadius = $on ? 20 : 0 } }
            BorderTopRightRadius = { Square @{ BorderTopRightRadius = $on ? 20 : 0 } }
            BorderBottomLeftRadius = { Square @{ BorderBottomLeftRadius = $on ? 20 : 0 } }
            BorderBottomRightRadius = { Square @{ BorderBottomRightRadius = $on ? 20 : 0 } }
            BorderWidth = { Square @{ BorderColor = $blue; BorderWidth = $on ? 10 : 0 } }
            BorderLeftWidth = { Square @{ BorderColor = $blue; BorderWidth = [Edges]@{ Left = $on ? 10 : 0 } } }
            BorderTopWidth = { Square @{ BorderColor = $blue; BorderWidth = [Edges]@{ Top = $on ? 10 : 0 } } }
            BorderRightWidth = { Square @{ BorderColor = $blue; BorderWidth = [Edges]@{ Right = $on ? 10 : 0 } } }
            BorderBottomWidth = { Square @{ BorderColor = $blue; BorderWidth = [Edges]@{ Bottom = $on ? 10 : 0 } } }
            BorderColor = { Square @{ BorderWidth = 5; BorderColor = $on ? $blue : $red } }
            BorderLeftColor = { Square @{ BorderWidth = 5; BorderColor = [Edges[Color]]@{ Left = $on ? $blue : $red } } }
            BorderTopColor = { Square @{ BorderWidth = 5; BorderColor = [Edges[Color]]@{ Top = $on ? $blue : $red } } }
            BorderRightColor = { Square @{ BorderWidth = 5; BorderColor = [Edges[Color]]@{ Right = $on ? $blue : $red } } }
            BorderBottomColor = { Square @{ BorderWidth = 5; BorderColor = [Edges[Color]]@{ Bottom = $on ? $blue : $red } } }
            Opacity = { Square @{ Opacity = $on ? 0 : 1 } }
            BoxShadow = { Square @{ BoxShadows = [BoxShadow[]] [BoxShadow]::new(($on ? 20 : 0), 0, 2, $blue) } }
            Transform = { Square @{ Transform = [Transform]::Rotation($on ? 90 : 0) } }
            OutlineWidth = { Square @{ OutlineColor = $blue; OutlineWidth = $on ? 10 : 0 } }
            OutlineColor = { Square @{ OutlineWidth = 5; OutlineColor = $on ? $blue : $red } }
            OutlineOffset = { Square @{ OutlineWidth = 5; OutlineColor = $blue; OutlineOffset = $on ? 10 : 0 } }
        })
    }
    'text-changes-over-time' = {
        Groups ([ordered]@{
            Color = { Letters @{ Color = $on ? $blue : $red } }
            FontSize = { Letters @{ FontSize = $on ? 40 : 20 } }
            LetterSpacing = { Letters @{ LetterSpacing = $on ? 10 : 0 } }
            LineHeight = { Letters @{ LineHeight = $on ? 3 : 1 } }
            TextStrokeWidth = { Letters @{ TextStrokeColor = $blue; TextStrokeWidth = $on ? 4 : 0 } }
            TextStrokeColor = { Letters @{ TextStrokeWidth = 4; TextStrokeColor = $on ? $blue : $red } }
            TextShadow = { Letters @{ TextShadows = [TextShadow[]] [TextShadow]::new(($on ? 20 : 0), 0, 0, $blue) } }
        })
    }
    'strokes-of-shapes-change-over-time' = {
        Groups ([ordered]@{
            StrokeStart = { Outlined @{ StrokeStart = $on ? 1 : 0 } }
            StrokeEnd = { Outlined @{ StrokeEnd = $on ? 0 : 1 } }
            ShapeCornerRadius = { Outlined @{ Fill = $red; CornerRadius = $on ? 20 : 0 } }
            DashOffset = { Outlined @{ Stroke = [Stroke]::Dashed($blue, 5, [double[]](8, 8), ($on ? 8 : 0)) } }
            DashIntervals = { Outlined @{ Stroke = [Stroke]::Dashed($blue, 5, [double[]]($on ? (20, 20) : (8, 8))) } }
            BorderColor = { Outlined @{ Stroke = [Stroke]::new(($on ? $blue : $red), 5) } }
            BorderWidth = { Outlined @{ Stroke = [Stroke]::new($blue, ($on ? 15 : 5)) } }
        })
    }
    'shape-has-no-background-or-border' = {
        Error { [Shape]@{ BackgroundColor = $red } }
        Error { [Shape]@{ BackgroundGradient = [LinearGradient]::new($red, $blue) } }
        Error { [Shape]@{ BackgroundImageSource = Fill $red } }
        Error { [Shape]@{ BorderWidth = 1 } }
        Error { [Shape]@{ BorderColor = $red } }
        Error { [Shape]@{ BorderStyle = 'Dashed' } }
        Error { [Shape]@{ BorderRadius = 5 } }
    }
    'color-conversions' = {
        $system = [Drawing.Color] [Color]::Rgba(1, 2, 3, 4)
        $back = [Color] $system
        [byte] $r = [byte] $g = [byte] $b = [byte] $a = 0
        $back.Deconstruct([ref] $r, [ref] $g, [ref] $b, [ref] $a)
        $changed = $back
        $changed.R, $changed.G, $changed.B, $changed.A = 9, 8, 7, 6
        $system.A, (Look $back), ($r + $g + $b + $a), (Look $changed), (Look ([Color]::new(1, 2, 3))), (Look ([Color]::new(1, 2, 3, 4)))
        (Look ([Color] [Vector4]::new(1, 0, 0.5, 1))), ([Vector4] $red).X, (Look ([Color]::Hex([uint] 0x102030, 0.5))), (Look ([Color]::Hex(0x102030)))
        (Look ([Color]::FromRgba32([uint] 0x01020304))), (Look ([Color]::FromArgb32([uint] 0x01020304))), (Look ([Color]::FromRgba32(0x01020304))), (Look ([Color]::FromArgb32(0x01020304)))
    }
    'text-in-parts' = {
        # PowerShell cannot hold a span, and an array of letters becomes one.
        $text = 'x #102030 12px'
        [Color] $color = [Color]::Black
        [Length] $length = 0
        (Look ([Color]::Parse($text.ToCharArray(2, 7)))), [Color]::TryParse($text.ToCharArray(0, 1), [ref] $color), [Length]::Parse($text.ToCharArray(10, 4)), [Length]::TryParse($text.ToCharArray(0, 3), [ref] $length)
    }
    'edges-from-lengths' = {
        $all = { param($e) $e.Top, $e.Right, $e.Bottom, $e.Left -join '/' }
        $one, $two, $three, $four = [Length]::Px(1), [Length]::Percent(2), [Length]::Em(3), [Length]::Px(4)
        $set = [Edges]@{ Top = $one; Right = $two; Bottom = $three; Left = $four }
        [Length] $top = [Length] $right = [Length] $bottom = [Length] $left = 0
        $set.Deconstruct([ref] $top, [ref] $right, [ref] $bottom, [ref] $left)
        $edges = [Edges]::new($two), [Edges]::new($one, $two), [Edges]::new($one, $two, $three), [Edges]::new($one, $two, $three, $four), [Edges]::Horizontal($two), [Edges]::Vertical($two), [Edges]::Horizontal(5),
            [Edges] 2.5, [Edges] 3, [Edges] $two, $set
        foreach ($edge in $edges) { & $all $edge }
        $top, $right, $bottom, $left
    }
    'edges-of-colors-from-parts' = {
        $all = { param($e) ($e.Top, $e.Right, $e.Bottom, $e.Left | ForEach-Object { $_.R ? 'red' : $_.B ? 'blue' : 'none' }) -join '/' }
        $set = [Edges[Color]]@{ Top = $red; Right = $blue; Bottom = $red; Left = $blue }
        [Color] $top = [Color] $right = [Color] $bottom = [Color] $left = [Color]::Black
        $set.Deconstruct([ref] $top, [ref] $right, [ref] $bottom, [ref] $left)
        $edges = [Edges[Color]]::new($red, $blue), [Edges[Color]]::new($red, $blue, $red), [Edges[Color]]::new($red, $red, $blue, $blue), [Edges[Color]]::Horizontal($red), [Edges[Color]]::Vertical($blue), $set
        foreach ($edge in $edges) { & $all $edge }
        ($top -eq $bottom), ($right -eq $left)
    }
    'gradients-from-lists' = {
        $stops = [GradientStop[]]([GradientStop]::new(0, $red), [GradientStop]::new(0.25, $blue), [GradientStop]@{ Offset = 1; Color = $red })
        $colors = [Color[]]($red, $blue, $red)
        $two = [Enumerable]::Take($stops, 2)
        $gradients = [LinearGradient]::new($red, $blue), [LinearGradient]::new($colors), [LinearGradient]::new(45, $colors), [LinearGradient]::new($stops), [LinearGradient]::new(45, $stops), [LinearGradient]::new(45, $two),
            [RadialGradient]::new($colors), [RadialGradient]::new($stops), [RadialGradient]::new(0.1, 0.2, 0.3, $colors), [RadialGradient]::new(0.1, 0.2, 0.3, $stops), [RadialGradient]::new(0.1, 0.2, 0.3, $two)
        foreach ($gradient in $gradients) { LookGradient $gradient }
        [Paint]::new([LinearGradient]::new($red, $blue)) -eq [Paint]::new($red)
    }
    'buttons-from-parts' = {
        $s = @{ Clicks = '' }
        $children = [Blob[]]([Text]::new('a'), [Text]::new('b'))
        $window = Show {
            $buttons = [Button]::new([Action] { $s.Clicks += '1' }),
                [Button]::new([Action] { $s.Clicks += '2' }, [Text]::new('a')),
                [Button]::new([Func[Task]] { $s.Clicks += '3'; [Task]::CompletedTask }),
                [Button]::new([Func[Task]] { $s.Clicks += '4'; [Task]::CompletedTask }, [Text]::new('a'), [Text]::new('b')),
                (Nest ([Button]@{ OnClick = { $s.Clicks += '5' } }) ([Text]::new('c')))
            foreach ($button in $buttons) { $button.Height = 20 }
            , [Column]::new([Blob[]] $buttons)
        }
        foreach ($y in 10, 30, 50, 70, 90) { Click $window 50 $y }
        $s.Clicks, [Button]::new([Action] { }, $children).Children.Count, [Button]::new($children).Children.Count, [Button]::new([Action] $null).Children.Count, [Button]::new([Func[Task]] { [Task]::CompletedTask }, $children).Children.Count
    }
    'button-is-a-box' = {
        $a = Handles 4
        Boxes {
            $first = Nest ([Button]@{ Width = 100; Height = 20; ColumnGap = 7; JustifyContent = 'Start'; AlignItems = 'Start' }) ([Container]@{ Handle = $a[0]; Width = 10; Height = 10 }) ([Container]@{ Handle = $a[1]; Width = 10; Height = 10 })
            $second = Nest ([Button]@{ Width = 100; Height = 20; Layout = [Grid]::new([GridTrack]::Fixed(30), [GridTrack]::Fixed(40)) }) ([Container]@{ Handle = $a[2]; Height = 10 }) ([Container]@{ Handle = $a[3]; Height = 10 })
            , [Column]::new($first, $second)
        } @a
        $bar = [Scrollbar]::new()
        $values = [ordered]@{ Gap = 1; RowGap = 2; ColumnGap = 3; MaximizesWindow = $true; Scrollbar = $bar; ScrollbarX = $bar; ScrollbarY = $bar; Layout = [Overlay]::Default }
        GivenBack ([Button] $values) $values { param($e) $e.Gap, $e.RowGap, $e.ColumnGap, $e.MaximizesWindow, ($e.Scrollbar -eq $bar), ($e.ScrollbarX -eq $bar), ($e.ScrollbarY -eq $bar), ($e.Layout -is [Overlay]) }
    }
    'column-and-row-are-boxes' = {
        $bar, $scope = [Scrollbar]::new(), [FocusScopeOptions]::new($true)
        $values = [ordered]@{
            Gap = 1; RowGap = 2; ColumnGap = 3; DragsWindow = $true; HitTestSelf = $true; FocusScope = $scope; FlexWrap = 'Wrap'; JustifyContent = 'End'; AlignItems = 'End'; AlignContent = 'End'
            Scrollbar = $bar; ScrollbarX = $bar; ScrollbarY = $bar; Layout = [Dock]::Default
        }
        $read = {
            param($e)
            $e.Gap, $e.RowGap, $e.ColumnGap, $e.DragsWindow, $e.HitTestSelf, ($e.FocusScope -eq $scope), $e.FlexWrap, $e.JustifyContent, $e.AlignItems, $e.AlignContent
            ($e.Scrollbar -eq $bar), ($e.ScrollbarX -eq $bar), ($e.ScrollbarY -eq $bar), ($e.Layout -is [Dock])
        }
        GivenBack ([Column] $values) $values $read
        GivenBack ([Row] $values) $values $read
    }
    'container-and-portal-are-boxes' = {
        $bar, $scope, $anchor = [Scrollbar]::new(), [FocusScopeOptions]::new($true), [ElementHandle]::new()
        $values = [ordered]@{ DragsWindow = $true; HitTestSelf = $true; FocusScope = $scope; Scrollbar = $bar; ScrollbarX = $bar; ScrollbarY = $bar; Layout = [Dock]::Default }
        GivenBack ([Container] $values) $values {
            param($e)
            $e.DragsWindow, $e.HitTestSelf, ($e.FocusScope -eq $scope), ($e.Scrollbar -eq $bar), ($e.ScrollbarX -eq $bar), ($e.ScrollbarY -eq $bar), ($e.Layout -is [Dock])
        }
        $values = [ordered]@{
            Gap = 1; RowGap = 2; ColumnGap = 3; HitTestSelf = $true; FlexDirection = 'Row'; FlexWrap = 'Wrap'; JustifyContent = 'End'; AlignItems = 'End'; AlignContent = 'End'
            Scrollbar = $bar; ScrollbarX = $bar; ScrollbarY = $bar; Layout = [Dock]::Default; Scrim = $red; Anchor = $anchor; AnchorRect = [ElementRect]::new(1, 2, 3, 4)
            CollisionBounds = [ElementRect]::new(1, 2, 3, 4); HideWhenAnchorClipped = $true; FocusScope = $scope
        }
        GivenBack ([Portal] $values) $values {
            param($e)
            $e.Gap, $e.RowGap, $e.ColumnGap, $e.HitTestSelf, $e.HideWhenAnchorClipped, $e.FlexDirection, $e.FlexWrap, $e.JustifyContent, $e.AlignItems, $e.AlignContent
            ($e.Scrollbar -eq $bar), ($e.ScrollbarX -eq $bar), ($e.ScrollbarY -eq $bar), ($e.Layout -is [Dock]), ($e.Scrim -eq $red), ($e.Anchor -eq $anchor), $e.AnchorRect.Width, $e.CollisionBounds.Height, ($e.FocusScope -eq $scope)
        }
    }
    'children-from-a-list' = {
        $list = [Blob[]]([Text]::new('a'), [Text]::new('b'))
        $column = [Column]@{ Children = $list }
        $column.Children = [Blob[]] [Text]::new('c')
        $added = [Column]::new()
        $added.Add([Text]::new('d'))
        $added.Add([Text]::new('e'))
        foreach ($parent in $column, [Row]@{ Children = $list }, [Container]@{ Children = $list }, [Button]@{ Children = $list }, [Portal]@{ Children = $list }, $added) { $parent.Children.Content -join '' }
    }
    'children-from-an-array-of-texts' = {
        $texts = [Text[]]([Text]::new('a'), [Text]::new('b'))
        foreach ($type in [Column], [Row], [Container], [Button], [Portal]) { $type::new($texts).Children.Count }
    }
    'text-from-spans' = {
        $s = @{ Clicked = '' }
        $plain = [TextSpan] 'a'
        $span = [TextSpan]@{ Text = 'b'; Style = [Style]@{ FontWeight = 700 }; OnClick = { $s.Clicked += 'b' } }
        $later = [TextSpan]::new('c', $null, [Func[Task]] { $s.Clicked += 'c'; [Task]::CompletedTask })
        $span.OnClick.Invoke()
        $null = $later.OnClickAsync.Invoke()
        $set = [Text]@{ Content = 'abc'; Selectable = $true; StyleRanges = [TextStyleRange[]] [TextStyleRange]::new(1, 1, [Style]@{ Color = $red }) }
        [Text]::new($plain, $span, $later).Content, [Text]::new([List[TextSpan]]($plain, $span)).Content, [Text]::new($plain, $span).StyleRanges.Count, $s.Clicked
        $set.Content, $set.Selectable, $set.StyleRanges[0].Range.Start, [TextSpan]::new($null).Text.Length, ([Text]@{ Content = 'x' }).Content
    }
    'text-models-by-setter' = {
        $range = [TextRange]@{ Start = 1; Length = 2 }
        [int] $start = [int] $length = 0
        $range.Deconstruct([ref] $start, [ref] $length)
        $position = [TextPosition]@{ Offset = 3; Affinity = 'Upstream' }
        $selection = [TextSelection]@{ Anchor = $position; Active = 5 }
        $change = [TextChange]@{ Range = $range; InsertedText = 'x' }
        $command = [TextCommand]@{ Kind = 'Insert'; Text = 'y'; ExtendSelection = $true; Position = $position }
        $composition = [TextComposition]@{ Range = $range; Text = 'z'; SelectionStart = 1; SelectionLength = 0 }
        $style = [TextStyleRange]@{ Key = 'k'; Range = $range; Style = [Style]@{ Width = 1 } }
        $shadow = [TextShadow]@{ OffsetX = 1; OffsetY = 2; Blur = 3; Color = $red }
        $start, $length, $selection.Anchor.Offset, $selection.Anchor.Affinity, $selection.Active.Offset, $selection.Active.Affinity, $change.InsertedText, $change.Range.End
        $command.Kind, $command.Text, $command.ExtendSelection, $command.Position.Offset, $composition.Text, $composition.SelectionStart, $composition.SelectionLength
        $style.Key, $style.Range.Length, $style.Style.Width, [TextStyleRange]::new('q', 1, 2, [Style]::new()).Key, [TextStyleRange]::new($range, [Style]::new(), 'r').Key
        $shadow.OffsetX, $shadow.OffsetY, $shadow.Blur, ($shadow.Color -eq $red), [TextCommand]::PastePlainText().Kind
    }
    'values-by-setter' = {
        $rect = [ElementRect]@{ X = 1; Y = 2; Width = 3; Height = 4 }
        [double] $x = [double] $y = [double] $width = [double] $height = 0
        $rect.Deconstruct([ref] $x, [ref] $y, [ref] $width, [ref] $height)
        $size = [LayoutSize]::new(5, 6)
        $size.Width = 7
        [double] $w = [double] $h = 0
        $size.Deconstruct([ref] $w, [ref] $h)
        $point = [Point]@{ X = 8; Y = 9 }
        $shadow = [BoxShadow]@{ OffsetX = 1; OffsetY = 2; Blur = 3; Spread = 4; Color = $red; Inset = $true }
        $transform = [Transform]@{ TranslateX = 1; TranslateY = [Length]::Percent(2); Rotate = 3; Scale = 4; ScaleX = 5; ScaleY = 6; SkewX = 7; SkewY = 8 }
        $transition = [LayoutTransition]@{ Duration = [TimeSpan]::FromSeconds(1); Easing = 'EaseIn' }
        $axis = [FontVariation]@{ Tag = 'wght'; Value = 5 }
        ($x + $y + $width + $height), $w, $h, $point.X, $point.Y, $shadow.OffsetX, $shadow.OffsetY, $shadow.Blur, $shadow.Spread, ($shadow.Color -eq $red), $shadow.Inset
        $transform.TranslateX, $transform.TranslateY, $transform.Rotate, $transform.Scale, $transform.ScaleX, $transform.ScaleY, $transform.SkewX, $transform.SkewY, $transition.Duration.TotalSeconds, $transition.Easing, $axis.Tag, $axis.Value
    }
    'grid-by-setter' = {
        $grid = [Grid]@{
            Columns = [GridTrack[]]([GridTrack]::Fixed(10), [GridTrack]::Fr(2, 3, 4)); Rows = [GridTrack[]] [GridTrack]::MinContent(); AutoColumns = [GridTrack]::MaxContent(); AutoRows = [GridTrack]::Auto()
            Flow = 'Column'; Dense = $true; HorizontalAlign = 'Center'; VerticalAlign = 'End'
        }
        $place = [GridPlacement]@{ Column = 1; Row = 2; ColumnSpan = 3; RowSpan = 4; HorizontalAlign = 'Start'; VerticalAlign = 'End' }
        $child = [Grid]::Placement.Set([Container]::new(), $place)
        $read = [Grid]::Placement.Get($child)
        $fraction = $grid.Columns[1]
        $grid.Columns.Count, $fraction.Unit, $fraction.Value, $fraction.Minimum, $fraction.Maximum, $grid.Rows[0].Unit, $grid.AutoColumns.Unit, $grid.AutoRows.Unit, $grid.Columns[0].Unit, $grid.Flow, $grid.Dense, $grid.HorizontalAlign, $grid.VerticalAlign
        $read.Column, $read.Row, $read.ColumnSpan, $read.RowSpan, $read.HorizontalAlign, $read.VerticalAlign, [Grid]::Placement.Clear($child), [Grid]::Placement.Has($child), [GridPlacement]::new(5).Column
        [GridTrack]::Repeat(2, [GridTrack]::Fixed(1), [GridTrack]::Fixed(2)).Value -join ','
        [Grid]::new([List[GridTrack]] [GridTrack]::Fixed(1), [GridTrack[]] [GridTrack]::Fixed(2)).Rows[0].Value
    }
    'overlay-and-dock-by-setter' = {
        $overlay = [Overlay]@{ HorizontalAlign = 'End'; VerticalAlign = 'Center' }
        $placed = [Overlay]::Placement.Get([Overlay]::Placement.Set([Container]::new(), [OverlayPlacement]@{ HorizontalAlign = 'Start'; VerticalAlign = 'End'; IgnoreSize = $true }))
        $dock = [Dock]@{ LastChildFill = $true }
        $overlay.HorizontalAlign, $overlay.VerticalAlign, $placed.HorizontalAlign, $placed.VerticalAlign, $placed.IgnoreSize, $dock.LastChildFill
        [Dock]::Edge.Get([Dock]::End([Container]::new())), [Dock]::Edge.Get([Dock]::Place([Container]::new(), 'Bottom')), [Dock]::Edge.Get([Container]::new())
    }
    'focus-by-setter' = {
        $a, $b = Handles 2
        $navigation = [FocusNavigation]@{ Directional = $true; Up = $a; Down = $b; Left = $a; Right = $b }
        $options = [FocusScopeOptions]@{ Modal = $true; RestoreFocus = $false; InitialFocus = $b }
        $window = Show { , [Column]::new([Button]@{ Handle = $a }, [Button]@{ Handle = $b; FocusNavigation = $navigation }) }
        $scope = $b.FocusScope($options)
        $window.RenderFrame()
        if (-not $scope.IsActive) { return 'not active' }
        $scope.Dispose()
        $navigation.Directional, ($navigation.Up -eq $a), ($navigation.Down -eq $b), ($navigation.Left -eq $a), ($navigation.Right -eq $b), $options.Modal, $options.RestoreFocus, ($options.InitialFocus -eq $b), $scope.IsActive
    }
    'menus-and-messages-by-setter' = {
        $menu = [MenuItem]@{
            Id = 'a'; Text = 'b'; Enabled = $false; Checked = $true; Shortcut = [MenuShortcut]@{ Key = 'K'; Modifiers = [KeyModifiers]::Ctrl }
            Items = [MenuItem[]]([MenuItem]::CreateSeparator(), [MenuItem]@{ Separator = $true })
        }
        $button = [MessageBoxButton]@{ Id = 1; Text = 'Yes'; Default = $true; Cancel = $true }
        $menu.Id, $menu.Text, $menu.Enabled, $menu.Checked, $menu.Shortcut.Key, $menu.Shortcut.Modifiers.HasCtrl, $menu.Items.Count, $menu.Items[1].Separator
        $button.Id, $button.Text, $button.Default, $button.Cancel, [MenuShortcut]::new('Q', [KeyModifiers]::Alt).Modifiers.HasAlt, [MenuItem]::Submenu('s', 't', $menu).Items[0].Id
    }
    'drawing-from-lists' = {
        Drawn {
            param($p)
            $p.FillRects([ElementRect[]]([ElementRect]::new(0, 0, 10, 10), [ElementRect]::new(20, 0, 10, 10)), $red)
            $p.FillCircles([Point[]]([Point]::new(5, 30), [Point]::new(25, 30)), 5, $blue)
            $p.Stroke = [Stroke]::new($red, 4)
            $p.Polyline([List[Point]]([Point]::new(0, 50), [Point]::new(40, 50), [Point]::new(40, 90)))
            $p.Stroke = [Stroke]::new($blue, 4)
            $p.LineSmooth([List[Point]]([Point]::new(60, 10), [Point]::new(60, 50), [Point]::new(60, 90)))
            $p.Stroke = $null
            $p.Fill = $blue
            $p.MoveTo([Point]::new(70, 70))
            $p.LineTo([Point]::new(100, 70))
            $p.LineTo([Point]::new(70, 100))
            $p.ClosePath()
        } 5 5 15 5 25 5 5 30 15 30 20 50 40 80 60 30 75 75 98 98
    }
    'painter-values' = {
        $s = @{ Log = '' }
        $window = Show {
            [Shape]@{ Width = 50; Height = 50; Draw = {
                param($p)
                $p.Fill, $p.Stroke, $p.Opacity, $p.FillRule = $red, [Stroke]::new($blue, 3), 0.5, 'EvenOdd'
                $height = $p.MeasureText('text', [Style]@{ FontFamily = 'Test'; FontSize = 20 }).Height
                $s.Log = Join ($p.Fill -eq [Paint]::new($red)) $p.Stroke.Width ($p.Stroke.Paint -eq [Paint]::new($blue)) $p.Opacity $p.FillRule (N $height)
                $scope = $p.Transform([Transform]::Rotation(5))
                $scope.Dispose()
                $p.Text('t', [ElementRect]::new(0, 0, 50, 50))
            } }
        }
        $null = $window.Capture()
        $s.Log
    }
    'shader-data-from-bytes' = {
        $shader = [Shader]::new('Internal.backdrop_blur', [Container].Assembly)
        $shader.SetData(0, [byte[]](1, 2, 3, 4)), $shader.GetData(0).ByteLength, $shader.SetData(0, [ShaderData] $null), ($null -eq $shader.GetData(0)), (Error { [Shader]::FromFile('missing.shader') })
    }
    'changing-picture-values' = {
        $picture = [DynamicImageSource]::new((Fill $red 3 2), $true)
        $picture.Width, $picture.Height, $picture.HasImage, $picture.IsDisposed
        $picture.Dispose()
        $picture.IsDisposed, $picture.Publish(1, 1, [byte[]]::new(4))
    }
    'editor-by-setter' = {
        $document = [TextDocument]::new('abc')
        $editor = [TextEditorController]::new($document)
        $s = @{ Sent = 0; Log = '' }
        $options = [TextInputOptions]@{ Purpose = 'Search'; EnterAction = 'Go'; AutofillHints = [string[]] 'name' }
        $view = [TextEditor]@{ Controller = $editor; OnSubmit = { $s.Sent++ }; InputOptions = $options }
        ($view.Controller -eq $editor), $view.InputOptions.Purpose, $view.InputOptions.EnterAction, $view.InputOptions.AutofillHints[0]
        $window = Show { [TextEditor]@{ Controller = $editor; OnSubmit = { $s.Sent++ }; AutoFocus = $true; Width = 100; Height = 50 } }
        $window.RenderFrame()
        $null = $editor.Execute([TextCommand]::new('Submit'))
        $commands = [TextCommand]::new('BeginComposition'), [TextCommand]::new('UpdateComposition', 'xy'), [TextCommand]::new('CommitComposition', 'z'),
            [TextCommand]::new('BeginComposition'), [TextCommand]::new('UpdateComposition', 'q'), [TextCommand]::new('CancelComposition')
        $s.Sent
        foreach ($command in $commands) { "$($editor.Execute($command)):$($document.GetText()):$($editor.Composition?.Text)" }
        $editor.ScrollTargetX
    }
    'drag-with-transfer-data' = {
        $transfer = [TransferData]::new([TransferRepresentation[]] [TransferRepresentation]::new('text/plain', [Encoding]::UTF8.GetBytes('hi')), [Uri[]]@())
        $data = [DragData]::new('x', 'Copy')
        $data.Transfer = $transfer
        [Func[DragEvent, DragEffect]] $query = { 'Copy' }
        [Action[DragEvent]] $changed = { }
        $target = [DropTarget]::new($query, $changed, $true)
        $target.AcceptFiles, $target.Formats = $true, [string[]]('text/plain', 'image/png')
        [Func[DragStartEvent, DragData]] $create = { $data }
        [Action[DragEndEvent]] $end = { }
        $source = [DragSource]::new($create, $end)
        ($data.Transfer -eq $transfer), $data.OfferedFormats.Count, ($target.Query -eq $query), ($target.Changed -eq $changed), $target.StopAncestorRouting, $target.AcceptFiles, $target.Formats.Count
        ($source.Create -eq $create), ($source.End -eq $end)
    }
    'navigation-values' = {
        [Func[bool]] $can = { $true }
        [Action] $go = { }
        [Action[BackGestureProgress]] $progress = { }
        $handler = [NavigationHandler]::new($can, $go, $can, $go)
        $handler.OnBackProgress, $handler.OnBackCancelled = $progress, $go
        ($handler.CanGoBack -eq $can), ($handler.OnBack -eq $go), ($handler.CanGoForward -eq $can), ($handler.OnForward -eq $go), ($handler.OnBackProgress -eq $progress), ($handler.OnBackCancelled -eq $go)
    }
    'composition-callbacks-by-setter' = {
        [Action[string]] $typed = { }
        [Action[TextCompositionEvent]] $composition = { }
        [Action] $cancel = { }
        [Action[TextCandidateEvent]] $candidates = { }
        $ime = [TextIme]@{ OnInput = $typed; OnComposition = $composition; OnCompositionCancel = $cancel; OnCandidates = $candidates }
        $box = [Container]@{ Ime = $ime }
        ($ime.OnInput -eq $typed), ($ime.OnComposition -eq $composition), ($ime.OnCompositionCancel -eq $cancel), ($ime.OnCandidates -eq $candidates), ($box.Ime -eq $ime)
    }
    'system-colors-and-contrast' = {
        $window = Show { , [Container]::new() }
        $window.UpdatePreferences([PlatformPreferences]@{
            Theme = 'Light'; HighContrast = $true; EventSoundsEnabled = $false; AccentColor = $red; AccentLight1 = $blue; AccentLight2 = $blue; AccentLight3 = $blue; AccentDark1 = $red; AccentDark2 = $red; AccentDark3 = $red
        })
        $window.RenderFrame()
        $now = $window.Preferences
        $now.Theme, $now.HighContrast, $now.EventSoundsEnabled, ($now.AccentColor -eq $red), ($now.AccentLight1 -eq $now.AccentLight3), ($now.AccentLight2 -eq $blue), ($now.AccentDark1 -eq $now.AccentDark3), ($now.AccentDark2 -eq $red)
    }
    'click-a-node' = {
        $s = @{ Log = '' }
        $window = Show { , [Row]::new([Button]@{ OnClick = { $s.Log += 'a' }; AccessibilityName = 'a'; Width = 50; Height = 50 }, [Button]@{ OnClick = { $s.Log += 'b' }; AccessibilityName = 'b'; Width = 50; Height = 50 }) }
        $node = $window.Find('Button', 'b')
        $window.Click($node)
        $hit = [AccessibilityHost]::HitTest($window.Window, 25, 25)
        $window.RenderFrame()
        $s.Log
        [AccessibilityHost]::PerformAction($window.Window, $hit, [AccessibilityActionRequest]::new('Activate'))
        $s.Log, ($node.Id.Value -gt 0), [AccessibilityId]::new(5).Value
    }
    'text-area-of-an-own-editor' = {
        $box = [ElementHandle]::new()
        $window = Show { , [Container]@{ Handle = $box; Focusable = $true; AutoFocus = $true; Width = 100; Height = 50; Ime = [TextIme]::new({ }) } }
        $window.RenderFrame()
        $box.SetTextInputArea([ElementRect]::new(10, 5, 2, 20)), [ElementHandle]::new().SetTextInputArea([ElementRect]::new(1, 1, 1, 1)), (Error { $box.SetTextInputArea([ElementRect]::new([double]::NaN, 0, 1, 1)) })
    }
    'speeds-can-be-added' = {
        $sum = [MotionVelocity]::Components(1, 2) + [MotionVelocity]::Components(3, 4)
        $sum.Count, $sum[0], $sum[1], [MotionVelocity]::Uniform(1).Add([MotionVelocity]::Uniform(2)).Value
    }
    'keys-of-a-theme-and-a-layout' = {
        $plain, $given, $named = [ThemeKey[int]]::new(), [ThemeKey[int]]::new(4), [ThemeKey[int]]::new('size', 5)
        $theme = [Theme]@{ BasedOn = [Theme]::new().With($given, 7) }
        $key = [LayoutKey[string]]::new()
        $child = $key.Set([Container]::new(), 'x')
        (Error { $plain.get_Default() }), $given.Default, $named.Name, $named.Default, $theme.Get($given), $theme.Get($plain, 9), $theme.Has($plain), ($null -ne $theme.BasedOn), (Error { $key.get_Default() }), $key.Get($child), $key.Has($child)
    }
    'errors-carry-their-cause' = {
        $cause = [Exception]::new('a')
        ([SvgParseException]::new('b', $cause).InnerException -eq $cause), [SvgParseException]::new('b').Message, ([GraphicsUnavailableException]::new('c', $cause).InnerException -eq $cause), [GraphicsUnavailableException]::new('c').Message
    }
}

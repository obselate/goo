using namespace System
using namespace System.Collections.Generic
using namespace System.IO
using namespace System.Linq
using namespace System.Numerics
using namespace System.Threading.Tasks
using namespace Goo

# Every value that a page can set, and every value of the lists that a page can receive.

# What a script block reads from the first object, and whether it reads the same from the others.
function Same($readValues) {
    $first, $others = foreach ($readTarget in $args) { [string]::Join(' ', @(& $readValues $readTarget)) }
    $first
    foreach ($other in $others) { $other -eq $first }
}

function AllNull($emptied) { @($args | Where-Object { $null -ne $emptied.$_ }).Count -eq 0 }

function SamePixels($onePicture, $otherPicture) { [Enumerable]::SequenceEqual[byte]($onePicture, $otherPicture) }

# Compares the page before a change, halfway through it and after it. Each picture is the first one of its window.
function Compare($comparedContent) {
    $pixels = foreach ($step in ($false, 1), ($true, 30), ($true, 90)) {
        $changed = $false
        $comparedPage = [Page]::new({ Nest ([Container]@{ Width = 200; Height = 200; BackgroundColor = [Color]::White; AlignItems = 'Start' }) (& $comparedContent) })
        $comparedWindow = Show $comparedPage 200 200
        $changed = $step[0]
        $comparedPage.Redraw()
        Frames $comparedWindow $step[1]
        , $comparedWindow.Capture().Pixels
    }
    $before, $middle, $after = $pixels
    if (SamePixels $before $after) { 'same' }
    elseif ((SamePixels $middle $before) -or (SamePixels $middle $after)) { 'jumps' }
    else { 'moves' }
}

# Values that change, each on a box with a text and a transition.
function Moves($movedValues) {
    foreach ($movedName in $movedValues.Keys) {
        $from, $to = $movedValues[$movedName]
        $result = Compare {
            $default = [Style]@{ Width = 100; Height = 100; BackgroundColor = [Color]::Rgb(220, 220, 220); BorderColor = [Color]::Black; TransitionDuration = [TimeSpan]::FromSeconds(1); TransitionEasing = 'Linear' }
            Nest ([Container]@{ DefaultStyle = $default; Style = [Style]($changed ? $to : $from) }) `
                ([Text]@{ Content = 'some text'; FontFamily = 'Test' }) `
                ([Container]@{ Width = 10; Height = 10; BackgroundColor = $red }) `
                ([Container]@{ Width = 10; Height = 10; BackgroundColor = $blue })
        }
        "${movedName}:$result"
    }
}

# Channels of an animated style, each before and after its value changes. The script block sees $animated.
function Channels($channelContent, $channelValues) {
    foreach ($channelName in $channelValues.Keys) {
        $from, $to = $channelValues[$channelName]
        $pixels = foreach ($value in $from, $to) {
            $channelPage = [Page]::new({
                $animated = [AnimatedStyle]@{ $channelName = $anim }
                Nest ([Container]@{ Width = 200; Height = 200; BackgroundColor = [Color]::White; AlignItems = 'Start' }) (& $channelContent)
            })
            $anim = $channelPage.Move($from)
            $channelWindow = Show $channelPage 200 200
            $anim.Snap($value)
            $channelWindow.RenderFrame()
            , $channelWindow.Capture().Pixels
        }
        "${channelName}:$((SamePixels $pixels[0] $pixels[1]) ? 'same' : 'changes')"
    }
}

[ordered]@{
    'sizes-are-kept' = {
        $values = @{ Width = 1; Height = 2; MinWidth = 3; MinHeight = 4; MaxWidth = 5; MaxHeight = 6; AspectRatio = 7; Flex = 8; FlexGrow = 9; FlexShrink = 10; FlexBasis = 11 }
        $element = [Container] $values
        Same { param($e) $e.Width, $e.Height, $e.MinWidth, $e.MinHeight, $e.MaxWidth, $e.MaxHeight, $e.AspectRatio, $e.Flex, $e.FlexGrow, $e.FlexShrink, $e.FlexBasis } $element ([Style] $values)
        $element.Width = $element.Height = $element.MinWidth = $element.MinHeight = $element.MaxWidth = $element.MaxHeight = $element.FlexBasis = $null
        $element.AspectRatio = $element.Flex = $element.FlexGrow = $element.FlexShrink = $null
        AllNull $element Width Height MinWidth MinHeight MaxWidth MaxHeight FlexBasis
        AllNull $element AspectRatio Flex FlexGrow FlexShrink
    }
    'spacing-is-kept' = {
        $values = @{ Padding = 1; PaddingStart = 2; PaddingEnd = 3; Margin = 4; MarginStart = 5; MarginEnd = 6; Gap = 7; RowGap = 8; ColumnGap = 9 }
        $element = [Container] $values
        Same { param($e) $e.Padding.Top, $e.PaddingStart, $e.PaddingEnd, $e.Margin.Left, $e.MarginStart, $e.MarginEnd, $e.Gap, $e.RowGap, $e.ColumnGap } $element ([Style] $values)
        $element.Padding = $element.Margin = $null
        $element.PaddingStart = $element.PaddingEnd = $element.MarginStart = $element.MarginEnd = $element.Gap = $element.RowGap = $element.ColumnGap = $null
        AllNull $element Padding Margin
        AllNull $element PaddingStart PaddingEnd MarginStart MarginEnd Gap RowGap ColumnGap
    }
    'places-are-kept' = {
        $values = @{
            Position = 'Absolute'; Inset = 1; Left = 2; Top = 3; Right = 4; Bottom = 5; Start = 6; End = 7; ZIndex = 8; Display = 'None'; Direction = 'RightToLeft'
            Visibility = 'Hidden'; AlignSelf = 'End'; Overflow = 'Hidden'; OverflowX = 'Scroll'; OverflowY = 'Visible'; OverflowFade = 9
        }
        $element = [Container] $values
        Same {
            param($e)
            $e.Position, $e.Inset.Top, $e.Left, $e.Top, $e.Right, $e.Bottom, $e.Start, $e.End, $e.ZIndex, $e.Display, $e.Direction
            $e.Visibility, $e.AlignSelf, $e.Overflow, $e.OverflowX, $e.OverflowY, $e.OverflowFade.Left
        } $element ([Style] $values)
        $element.Left = $element.Top = $element.Right = $element.Bottom = $element.Start = $element.End = $null
        AllNull $element Left Top Right Bottom Start End
    }
    'alignment-is-kept' = {
        $values = @{ FlexDirection = 'RowReverse'; FlexWrap = 'Wrap'; JustifyContent = 'Center'; AlignItems = 'End'; AlignContent = 'SpaceBetween' }
        Same { param($e) $e.FlexDirection, $e.FlexWrap, $e.JustifyContent, $e.AlignItems, $e.AlignContent } ([Container] $values) ([Style] $values) ([Button] $values)
    }
    'borders-are-kept' = {
        $values = @{
            BorderWidth = 1; BorderStartWidth = 2; BorderEndWidth = 3; BorderColor = $red; BorderStartColor = $blue; BorderEndColor = $blue; BorderStyle = 'Dashed'
            BorderRadius = 4; BorderTopLeftRadius = 5; BorderTopRightRadius = 6; BorderBottomLeftRadius = 7; BorderBottomRightRadius = 8; OutlineWidth = 9; OutlineColor = $red; OutlineOffset = 10
        }
        Same {
            param($e)
            $e.BorderWidth.Top, $e.BorderStartWidth, $e.BorderEndWidth, ($e.BorderColor.Top -eq $red), ($e.BorderStartColor -eq $blue), ($e.BorderEndColor -eq $blue), $e.BorderStyle
            $e.BorderRadius, $e.BorderTopLeftRadius, $e.BorderTopRightRadius, $e.BorderBottomLeftRadius, $e.BorderBottomRightRadius, $e.OutlineWidth, ($e.OutlineColor -eq $red), $e.OutlineOffset
        } ([Container] $values) ([Style] $values)
    }
    'paint-is-kept' = {
        $gradient, $picture, $path, $animated = [LinearGradient]::new(90, $red, $blue), (Fill $red), [VectorPath]::Circle(), [AnimatedStyle]::new()
        # BoxShadow and BoxShadows are one value and the last one wins, so the order counts here.
        $values = [ordered]@{
            BackgroundColor = $red; BackgroundGradient = $gradient; BackgroundImageSource = $picture; BackgroundImageFit = 'Cover'; ClipPath = $path; ClipPathFit = 'Contain'; ClipPathFillRule = 'EvenOdd'
            Opacity = 0.5; BlendMode = 'Screen'; BackdropBlur = 3; Shader = [Shader]::None; Transform = [Transform]::new(1, 2, 3); TransformOriginX = 4; TransformOriginY = 5
            BoxShadow = [BoxShadow]::new(1, 2, 3, $red); BoxShadows = [BoxShadow[]]([BoxShadow]::new(4, 5, 6, $red), [BoxShadow]::new(7, 8, 9, $red)); Cursor = 'Move'; Animated = $animated
        }
        Same {
            param($e)
            ($e.BackgroundColor -eq $red), ($e.BackgroundGradient -eq $gradient), ($e.BackgroundImageSource -eq $picture), $e.BackgroundImageFit, ($e.ClipPath -eq $path), $e.ClipPathFit, $e.ClipPathFillRule
            $e.Opacity, $e.BlendMode, $e.BackdropBlur, ($e.Shader -eq [Shader]::None), $e.Transform.TranslateX, $e.TransformOriginX, $e.TransformOriginY
            $e.BoxShadow.OffsetX, $e.BoxShadows.Count, $e.Cursor, ($e.Animated -eq $animated)
        } ([Container] $values) ([Style] $values)
    }
    'text-values-are-kept' = {
        $shadow = [TextShadow]::new(1, 2, 3, $red)
        $values = @{
            FontFamily = 'Test'; FontSize = 1; FontWeight = 2; FontStyle = 'Italic'; LetterSpacing = 3; LineHeight = 4; Color = $red; TextAlign = 'End'; TextDecoration = 'LineThrough'; TextWrap = 'NoWrap'
            TextTransform = 'Uppercase'; TextTrimming = 'Ellipsis'; TextMaxLines = 5; TextShadow = $shadow; TextShadows = [TextShadow[]] $shadow; TextStrokeWidth = 6; TextStrokeColor = $blue; Language = 'de'; SelectionColor = $red
        }
        Same {
            param($e)
            $e.FontFamily, $e.FontSize, $e.FontWeight, $e.FontStyle, $e.LetterSpacing, $e.LineHeight, ($e.Color -eq $red), $e.TextAlign, $e.TextDecoration, $e.TextWrap
            $e.TextTransform, $e.TextTrimming, $e.TextMaxLines, $e.TextShadow.Blur, $e.TextShadows.Count, $e.TextStrokeWidth, ($e.TextStrokeColor -eq $blue), $e.Language, ($e.SelectionColor -eq $red)
        } ([Text] $values) ([Style] $values)
    }
    'shape-values-are-kept' = {
        $stroke = [Stroke]::new($red, 2)
        $shape = [Shape]@{ Path = [VectorPath]::Circle(); Fill = $red; Stroke = $stroke; Fit = 'Cover'; FillRule = 'EvenOdd'; CornerRadius = 1; StrokeStart = 0.25; StrokeEnd = 0.75 }
        $style = [Style]@{ ShapeFill = $red; ShapeStroke = $stroke; ShapeFit = 'Cover'; ShapeFillRule = 'EvenOdd'; ShapeCornerRadius = 1; StrokeStart = 0.25; StrokeEnd = 0.75 }
        $set = Join ($shape.Fill.Color -eq $red) ($shape.Stroke -eq $stroke) $shape.Fit $shape.FillRule $shape.CornerRadius $shape.StrokeStart $shape.StrokeEnd
        $set
        $set -eq (Join ($style.ShapeFill.Color -eq $red) ($style.ShapeStroke -eq $stroke) $style.ShapeFit $style.ShapeFillRule $style.ShapeCornerRadius $style.StrokeStart $style.StrokeEnd)
        ($shape.Path -eq [VectorPath]::Circle()), ($null -eq $shape.Draw)
    }
    'changes-over-time-are-kept' = {
        $second = [TimeSpan]::FromSeconds(1)
        $layout = [LayoutTransition]::new($second, 'EaseIn')
        $values = @{ TransitionDuration = $second; TransitionDelay = $second; TransitionEasing = 'EaseIn'; TransitionProperties = [TransitionProperty[]]('Opacity', 'Width'); LayoutTransition = $layout }
        Same { param($e) $e.TransitionDuration, $e.TransitionDelay, $e.TransitionEasing, ($e.TransitionProperties -join ','), ($e.LayoutTransition -eq $layout) } ([Container] $values) ([Style] $values)
    }
    'state-styles-are-kept' = {
        $a, $b, $c, $d, $f = foreach ($i in 1..5) { [Style]::new() }
        $states = @{ HoverStyle = $a; ActiveStyle = $b; FocusStyle = $c; DisabledStyle = $d }
        $e, $s = [Container]($states + @{ DefaultStyle = $f; Style = $f; Class = 'x y' }), [Style] $states
        ($e.DefaultStyle -eq $f), ($e.Style -eq $f), ($e.HoverStyle -eq $a), ($e.ActiveStyle -eq $b), ($e.FocusStyle -eq $c), ($e.DisabledStyle -eq $d), $e.Class
        ($s.HoverStyle -eq $a), ($s.ActiveStyle -eq $b), ($s.FocusStyle -eq $c), ($s.DisabledStyle -eq $d), (([Style]@{ BasedOn = $a }).BasedOn -eq $a)
    }
    'editor-colors-and-scrollbars-are-kept' = {
        $bars = @{ Scrollbar = [Scrollbar]::new(); ScrollbarX = [Scrollbar]::new(); ScrollbarY = [Scrollbar]::new() }
        $colors = @{ SelectionColor = $red; CaretColor = $red; PlaceholderColor = $red; LineNumberColor = $red; CurrentLineColor = $red }
        $style = [Style]($bars + $colors + @{ Scrim = $red; ImageFit = 'Cover' })
        $editor = [TextEditor]($bars + $colors + @{ Controller = [TextEditorController]::new() })
        $list = [Virtual]::new(1, 1, { , [Container]::new() })
        $list.Scrollbar, $list.ScrollbarX, $list.ScrollbarY = $bars.Scrollbar, $bars.ScrollbarX, $bars.ScrollbarY
        $sameColors = { param($e) foreach ($name in 'SelectionColor', 'CaretColor', 'PlaceholderColor', 'LineNumberColor', 'CurrentLineColor') { $e.$name -eq $red } }
        $sameBars = { param($e) foreach ($name in 'Scrollbar', 'ScrollbarX', 'ScrollbarY') { $e.$name -eq $bars[$name] } }
        & $sameColors $style
        ($style.Scrim -eq $red), $style.ImageFit
        & $sameBars $style
        & $sameColors $editor
        & $sameBars $editor
        & $sameBars $list
    }
    'handlers-are-kept' = {
        $handle = [ElementHandle]::new()
        [Action] $click = { }
        [Func[Task]] $later = { [Task]::CompletedTask }
        [Action[PointerEvent]] $pointer = { }
        [Action[PointerDragEvent]] $drag = { }
        [Action[WheelEvent]] $wheel = { }
        [Func[KeyEvent, bool]] $key = { $true }
        [Action[FocusEvent]] $focus = { }
        $e = [Container]@{
            Handle = $handle; FocusTarget = $handle; Focusable = $true; TabStop = $false; AutoFocus = $true; Disabled = $true; OnClick = $click; OnClickAsync = $later
            OnPointerDown = $pointer; OnPointerMove = $pointer; OnPointerUp = $pointer; OnPointerCancel = $pointer; OnPointerEnter = $pointer; OnPointerLeave = $pointer
            OnPointerDrag = $drag; PointerDragThreshold = 5; PointerDragAxis = 'Horizontal'; OnWheel = $wheel; OnKeyDown = $key; OnKeyUp = $key; OnFocus = $focus; OnBlur = $focus
            AccessibilityName = 'name'; AccessibilityRole = 'Tab'
        }
        ($e.Handle -eq $handle), ($e.FocusTarget -eq $handle), $e.Focusable, $e.TabStop, $e.AutoFocus, $e.Disabled, ($e.OnClick -eq $click), ($e.OnClickAsync -eq $later)
        @($e.OnPointerDown, $e.OnPointerMove, $e.OnPointerUp, $e.OnPointerCancel, $e.OnPointerEnter, $e.OnPointerLeave -ne $pointer).Count -eq 0
        ($e.OnPointerDrag -eq $drag), $e.PointerDragThreshold, $e.PointerDragAxis, ($e.OnWheel -eq $wheel), ($e.OnKeyDown -eq $key), ($e.OnKeyUp -eq $key), ($e.OnFocus -eq $focus), ($e.OnBlur -eq $focus)
        $e.AccessibilityName, $e.AccessibilityRole
    }
    'accessibility-values-are-kept' = {
        $target = [ElementHandle]::new()
        $links = [AccessibilityRelationships]@{ ActiveDescendant = $target }
        $lists = 'LabelledBy', 'DescribedBy', 'Controls', 'Owns', 'FlowTo', 'ErrorMessage'
        foreach ($name in $lists) { $links.$name = [ElementHandle[]] $target }
        $e = [Accessibility]@{
            Role = 'Custom'; CustomRole = 'own'; Name = 'n'; Description = 'd'; Value = 'v'; ReadOnly = $true; Modal = $true; Multiline = $true; MultiSelectable = $true
            Relationships = $links; Range = [AccessibilityValue]::new(1, 0, 2, 'one')
        }
        $e.Role, $e.CustomRole, $e.Name, $e.Description, $e.Value, $e.ReadOnly, $e.Modal, $e.Multiline, $e.MultiSelectable, ($e.Relationships -eq $links)
        $e.Range.Now, $e.Range.Minimum, $e.Range.Maximum, $e.Range.Text
        @($lists | Where-Object { $links.$_.Count -ne 1 -or $links.$_[0] -ne $target }).Count -eq 0
        $links.ActiveDescendant -eq $target
    }
    'children-are-listed' = {
        $one, $two = [Text]::new('1'), [Text]::new('2')
        foreach ($type in [Container], [Row], [Column], [Button], [Portal]) { $type::new($one, $two).Children.Count }
        $container, $row = [Container]::new(), [Row]::new()
        foreach ($text in $one, $two) { $container.Add($text); $row.Add($text) }
        ($container.Children[1] -eq $two), ($row.Children.Content -join '')
    }
    'each-key-reaches-the-page' = {
        $keys = [List[Key]]::new()
        $s = @{ Ups = 0 }
        $window = Show { , [Container]@{ Focusable = $true; AutoFocus = $true; OnKeyDown = { param($e) $keys.Add($e.Key); $true }; OnKeyUp = { $s.Ups++; $true } } }
        $window.RenderFrame()
        $all = [Enum]::GetValues([Key]) | Select-Object -Unique | Where-Object { $_ -ne 'Unknown' }
        foreach ($key in $all) { Press $window $key }
        $all.Count, $s.Ups, (@($all | Where-Object { $_ -notin $keys }) -join ' '), '|'
        $all[0..11]
    }
    'each-modifier-reaches-the-page' = {
        $seen = [List[string]]::new()
        $window = Show {
            , [Container]@{ Focusable = $true; AutoFocus = $true; OnKeyDown = {
                param($e)
                $held = $e.Modifiers
                $seen.Add(($held.HasCtrl ? 'ctrl' : '') + ($held.HasShift ? 'shift' : '') + ($held.HasAlt ? 'alt' : '') + ($held.HasSuper ? 'super' : '') + '.')
                $true
            } }
        }
        $window.RenderFrame()
        foreach ($modifiers in [KeyModifiers]::None, [KeyModifiers]::Shift, [KeyModifiers]::Ctrl, [KeyModifiers]::Alt, [KeyModifiers]::Super, ([KeyModifiers]::Ctrl -bor [KeyModifiers]::Shift)) { Press $window A $modifiers }
        $seen
    }
    'each-button-reaches-the-page' = {
        $seen = [List[string]]::new()
        $window = Show { , [Container]@{ Width = 50; Height = 50; OnPointerDown = { param($e) $seen.Add("$($e.Button):$($e.Device):$($e.PointerId)") } } }
        foreach ($button in 'Primary', 'Secondary', 'Middle', 'Back', 'Forward') {
            Down $window 5 5 -button $button
            Up $window 5 5 -button $button
        }
        Down $window 5 5 'Pen'
        $seen
    }
    'each-role-reaches-the-reader' = {
        $roles = [Enum]::GetValues([AccessibilityRole]) | Where-Object { $_ -notin 'Auto', 'None', 'Custom' }
        $window = Show {
            $column = [Column]::new()
            foreach ($role in $roles) { $column.Children.Add([Container]@{ AccessibilityRole = $role; AccessibilityName = "$role" }) }
            , $column
        }
        $roles.Count, (@($roles | Where-Object { $null -eq $window.Find($_, "$_") }) -join ' ')
    }
    'own-role' = {
        (Show { , [Container]@{ Accessibility = [Accessibility]@{ Role = 'Custom'; CustomRole = 'own'; Name = 'a' } } }).Find('Custom').CustomRole
        Error { Show { , [Container]@{ AccessibilityRole = 'Custom' } } }
    }
    'each-blend-mode-differs' = {
        foreach ($blend in [Enum]::GetValues([BlendMode])) {
            $color = Colors {
                , [Container]::new(
                    [Container]@{ Width = 50; Height = 50; BackgroundColor = [Color]::Rgb(100, 150, 200) },
                    [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; BackgroundColor = [Color]::Rgb(200, 100, 50); BlendMode = $blend })
            } 10 10
            "${blend}:$color"
        }
    }
    'each-easing-differs' = {
        foreach ($easing in [Enum]::GetValues([Easing])) {
            $page = [Page]::new()
            $window = Show $page
            $anim = $page.Move(0.0)
            $anim.Play(0, 100, [Motion]::Tween([TimeSpan]::FromSeconds(1), $easing))
            Frames $window 16
            "${easing}:$(N ([Math]::Round($anim.Value)))"
        }
    }
    'each-size-changes-over-time' = {
        Moves ([ordered]@{
            Width = @{ Width = 50 }, @{ Width = 150 }
            Height = @{ Height = 50 }, @{ Height = 150 }
            MinWidth = @{ MinWidth = 100 }, @{ MinWidth = 150 }
            MinHeight = @{ MinHeight = 100 }, @{ MinHeight = 150 }
            MaxWidth = @{ MaxWidth = 100 }, @{ MaxWidth = 50 }
            MaxHeight = @{ MaxHeight = 100 }, @{ MaxHeight = 50 }
            Padding = @{ Padding = 0 }, @{ Padding = 30 }
            Margin = @{ Margin = 0 }, @{ Margin = 30 }
            RowGap = @{ RowGap = 0 }, @{ RowGap = 20 }
            Left = @{ Left = 0 }, @{ Left = 50 }
            Top = @{ Top = 0 }, @{ Top = 50 }
            Right = @{ Right = 0 }, @{ Right = -50 }
            Bottom = @{ Bottom = 0 }, @{ Bottom = -50 }
        })
    }
    'each-paint-changes-over-time' = {
        Moves ([ordered]@{
            BackgroundColor = @{ BackgroundColor = $red }, @{ BackgroundColor = $blue }
            BorderWidth = @{ BorderWidth = 0 }, @{ BorderWidth = 20 }
            BorderColor = @{ BorderWidth = 5; BorderColor = $red }, @{ BorderWidth = 5; BorderColor = $blue }
            BorderRadius = @{ BorderRadius = 0 }, @{ BorderRadius = 50 }
            Opacity = @{ Opacity = 1 }, @{ Opacity = 0 }
            BoxShadow = @{ BoxShadow = [BoxShadow]::new(0, 0, 0, $red) }, @{ BoxShadow = [BoxShadow]::new(20, 0, 0, $red) }
            Transform = @{ Transform = [Transform]::new() }, @{ Transform = [Transform]::Translation(50, 0) }
            OutlineWidth = @{ OutlineColor = $red; OutlineWidth = 0 }, @{ OutlineColor = $red; OutlineWidth = 20 }
            OutlineColor = @{ OutlineColor = $red; OutlineWidth = 5 }, @{ OutlineColor = $blue; OutlineWidth = 5 }
            BackgroundGradient = @{ BackgroundGradient = [LinearGradient]::new(90, $red, $red) }, @{ BackgroundGradient = [LinearGradient]::new(90, $blue, $blue) }
        })
    }
    'each-text-value-changes-over-time' = {
        Moves ([ordered]@{
            Color = @{ Color = $red }, @{ Color = $blue }
            FontSize = @{ FontSize = 10 }, @{ FontSize = 20 }
            FontWeight = @{ FontWeight = 200 }, @{ FontWeight = 900 }
            LetterSpacing = @{ LetterSpacing = 0 }, @{ LetterSpacing = 5 }
            LineHeight = @{ LineHeight = 1 }, @{ LineHeight = 3 }
            TextStrokeColor = @{ TextStrokeWidth = 1; TextStrokeColor = $red }, @{ TextStrokeWidth = 1; TextStrokeColor = $blue }
            TextShadow = @{ TextShadow = [TextShadow]::new(0, 0, 0, $red) }, @{ TextShadow = [TextShadow]::new(20, 0, 0, $red) }
        })
    }
    'each-part-of-an-animated-style' = {
        $px = { foreach ($pixels in $args) { [Length]::Px($pixels) } }
        Channels {
            $panel = [Container]@{ Width = 100; Height = 100; BackgroundColor = $red; BorderWidth = 10; BorderColor = [Color]::Black; OutlineWidth = 5; OutlineColor = [Color]::Black; TextStrokeWidth = 1; TextStrokeColor = [Color]::Black; Animated = $animated }
            Nest $panel ([Text]@{ Content = 'some text'; FontFamily = 'Test' })
        } ([ordered]@{
            Opacity = 1.0, 0.5
            Translate = [Point]::new(), [Point]::new(9, 9)
            Rotate = 0.0, 45.0
            Scale = 1.0, 0.5
            ScaleX = 1.0, 0.5
            ScaleY = 1.0, 0.5
            BackgroundColor = $red, $blue
            Color = $red, $blue
            BorderColor = $red, $blue
            BorderLeftColor = $red, $blue
            BorderTopColor = $red, $blue
            BorderRightColor = $red, $blue
            BorderBottomColor = $red, $blue
            BorderStartColor = $red, $blue
            BorderEndColor = $red, $blue
            BorderRadius = & $px 0 40
            OutlineColor = $red, $blue
            OutlineWidth = & $px 0 9
            OutlineOffset = & $px 0 9
            TextStrokeColor = $red, $blue
            TextStrokeWidth = & $px 0 3
        })
        Channels { [Shape]@{ Path = [VectorPath]::Rect(); Fill = $red; Width = 50; Height = 50; Animated = $animated } } @{ Fill = $red, $blue }
        Channels {
            [Shape]@{ Path = [VectorPath]::Parse('M0 5 L100 5', 100, 10); Stroke = [Stroke]::Dashed([Color]::Black, 6, [double[]](10, 10)); Width = 100; Height = 20; Animated = $animated }
        } ([ordered]@{
            Stroke = $red, $blue
            StrokeStart = 0.0, 0.5
            StrokeEnd = 1.0, 0.5
            DashOffset = 0.0, 5.0
        })
    }
    'shader-values' = {
        $shader = [Shader]::new('Internal.backdrop_blur', [Container].Assembly)
        $data = [ShaderData]::new([byte[]]::new(16))
        $shader.SetParameter(0, 1, 2, 3, 4), $shader.SetParameter(0, 1, 2, 3, 4), $shader.GetParameter(0), $shader.SetParameter(1, $red), $shader.GetParameter(1).X
        $shader.SetParameter(2, [Vector2]::new(1, 2), 3), $shader.GetParameter(2).Z, $shader.SetParameter(3, [Vector4]::new(4)), $shader.GetParameter(3).W
        $shader.SetData(0, $data), ($shader.GetData(0) -eq $data), $data.ByteLength, $data.IsDisposed
        $version = $data.ContentVersion
        $null = $data.Publish([byte[]]::new(32))
        $data.ByteLength, ($data.ContentVersion -gt $version), $shader.SamplesBackdrop, $shader.Playing
        Error { $shader.SetParameter(-1, 1) }
        Error { $shader.GetParameter(99) }
        [Shader]::None.ReplacesBackdrop
        $data.Dispose()
    }
    'shader-data-gives-its-bytes-back' = {
        $released = [List[string]]::new()
        $data = [ShaderData]::Transfer([byte[]]::new(16), { $released.Add('first') })
        $null = $data.PublishTransferred([byte[]]::new(16), { $released.Add('second') })
        "$released"
        '|'
        $data.Dispose()
        "$released"
        $data.IsDisposed
    }
    'shader-on-the-processor' = { Colors { , [Container]@{ Width = 50; Height = 50; BackgroundColor = $red; Shader = [Shader]::None } } 10 10 }
    'picture-that-moves-its-pixels' = {
        $s = @{ Released = 0 }
        $source = [DynamicImageSource]::new()
        $null = $source.PublishTransfer(2, 2, [byte[]]::new(16), { $s.Released++ })
        $source.HasImage, $source.Width, $source.Height
        $null = $source.Publish((Fill $red 8 8), $true)
        $s.Released, $source.Width
        $source.Dispose()
    }
    'files-to-transfer' = {
        $path = [Path]::Combine([Path]::GetTempPath(), 'a file.txt')
        $data = [TransferData]::FromFiles([string[]] $path)
        $data.Uris.Count, ($data.Uris[0].LocalPath -eq $path), $data.Representations.Count, (Error { [TransferData]::FromFiles([string[]] 'relative.txt') })
    }
    'window-members' = {
        $native = (Show ([Page]::new())).Window
        $native.IsVisible, $native.Capabilities, $native.Occlusion, $native.BackdropAvailable, $native.CanMove, $native.NativeHandle.Kind, $native.GetDisplays().Count, ($null -eq $native.GetCurrentDisplay())
        $native.BeginMove(), $native.BeginResize('Top'), $native.Hide(), $native.RequestActivation(), ($null -eq $native.CapturePlacement())
        $native.SupportsShaders, $native.CanPickFiles, ($null -eq $native.TitlebarControlsRect), $native.ShowSystemMenu([Point]::new())
    }
    'window-values-are-kept' = {
        $owner, $icon = [Window]::new(), (Fill $red)
        # A modal window cannot lose Focusable, so the order counts here.
        $native = [Window][ordered]@{
            Title = 'a'; X = 1; Y = 2; MinSize = [LayoutSize]::new(3, 4); MaxSize = [LayoutSize]::new(5, 6); Resizable = $false; Decorated = $false; ResizeBand = 7; State = 'Maximized'; Topmost = $true
            Focusable = $false; Modal = $true; Owner = $owner; Icon = $icon; VSync = $false; SizeToContent = 'Both'; InitiallyVisible = $false; ContentUnderTitlebar = $true; Backdrop = 'Blurred'
            BackdropFallbackColor = $red; ThemeMode = 'Dark'; Foreground = $red
        }
        $native.Title, $native.X, $native.Y, (N $native.MinSize.Height), (N $native.MaxSize.Width), $native.Resizable, $native.Decorated, $native.ResizeBand, $native.State, $native.Topmost
        $native.Focusable, $native.Modal, ($native.Owner -eq $owner), ($native.Icon -eq $icon), $native.VSync, $native.SizeToContent, $native.InitiallyVisible, $native.ContentUnderTitlebar, $native.Backdrop
        ($native.BackdropFallbackColor -eq $red), $native.ThemeMode, ($native.Foreground -eq $red)
    }
    'focus-by-code' = {
        $one, $two = Handles 2
        $window = Show { , [Column]::new([Button]@{ Handle = $one; Height = 20 }, [Button]@{ Handle = $two; Height = 20 }) }
        $where = { $window.RenderFrame(); $one.IsFocused ? 'one' : $two.IsFocused ? 'two' : 'none' }
        $null = $window.Window.Input.MoveFocus()
        & $where
        $null = $window.Window.Input.MoveFocus()
        & $where
        $null = $window.Window.Input.MoveFocus($false)
        & $where
        $null = $two.Focus()
        $null = & $where
        $null = $two.Blur()
        & $where
    }
    'editor-values-are-kept' = {
        $editor = [TextEditorController]::new('one two')
        $editor.TabWidth, $editor.IndentWidth, $editor.UseTabs, $editor.Overwrite = 3, 5, $true, $true
        $layer = [TextPresentationLayer]::new($editor.Document)
        $e = [TextEditor]@{ Controller = $editor; Layers = [TextPresentationLayer[]] $layer; RichTextLayer = $layer; ReadOnly = $true; AcceptsTab = $false; Placeholder = 'p'; ShowLineNumbers = $true; OverscanLines = 7 }
        $revision = $layer.Revision
        $layer.ReplaceStyles([TextStyleRange[]] [TextStyleRange]::new([TextRange]::new(0, 3), [Style]@{ Color = $red }, 'a'))
        $layer.SetHiddenRange('b', [TextRange]::new(3, 1))
        ($e.Controller -eq $editor), ($e.Layers[0] -eq $layer -and $e.Layers.Count -eq 1), ($e.RichTextLayer -eq $layer), $e.ReadOnly, $e.AcceptsTab, $e.Placeholder, $e.ShowLineNumbers, $e.OverscanLines
        $editor.TabWidth, $editor.IndentWidth, $editor.UseTabs, $editor.Overwrite
        ($layer.Revision -gt $revision), $layer.RemoveProjection('b'), $layer.RemoveProjection('b'), ($layer.Document -eq $editor.Document)
    }
    'editor-line-numbers' = {
        foreach ($numbers in $true, $false) {
            $picture = (Show { [TextEditor]@{ Controller = [TextEditorController]::new("a`nb"); ShowLineNumbers = $numbers; LineNumberColor = $red; BackgroundColor = [Color]::White; Width = 100; Height = 100; FontFamily = 'Test' } }).Capture()
            $colors = foreach ($y in 0..99) { foreach ($x in 0..29) { Pixel $picture $x $y } }
            @($colors -match '^ff(?!ffff)').Count -gt 0
        }
    }
    'picture-after-a-change' = {
        $s = @{ Color = $red }
        $page = [Page]::new({ , [Container]::new((Nest ([Container]@{ Width = 100; Height = 100; BackgroundColor = $s.Color }) ([Container]@{ Width = 10; Height = 10 }) ([Container]@{ Width = 10; Height = 10 }))) })
        $window = Show $page
        Pixel $window.Capture() 50 50
        $s.Color = $blue
        $page.Redraw()
        $window.RenderFrame()
        Pixel $window.Capture() 50 50
    }
    'page-scroll-from-an-editor' = {
        $editor = [TextEditorController]::new("line`n" * 100)
        $window = Show { [TextEditor]@{ Controller = $editor; Width = 100; Height = 100; FontFamily = 'Test' } }
        $editor.ScrollTo(0, 200)
        Frames $window 60
        N $editor.ScrollTargetY
        $null = $editor.Execute([TextCommand]::new('PageDown'))
        $editor.Document.GetLineIndex($editor.Selection.Active.Offset) -gt 2
        $null = $editor.Execute([TextCommand]::new('PageUp'))
        $editor.Selection.Active.Offset
    }
}

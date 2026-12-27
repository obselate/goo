using namespace System
using namespace System.Collections.Generic
using namespace Goo
using namespace Goo.Embedding

# Each case opens its page and returns the work to measure. The program and the cases call with a dot, which keeps the variables of the setup for the work.

# Boxes that a page builds again for each step. The script block sees $i and $step.
function Rows($rowCount, $row) {
    $step = 0
    $page = [Page]::new({
        $column = [Column]::new()
        for ($i = 0; $i -lt $rowCount; $i++) { $column.Children.Add((& $row)) }
        , $column
    })
    $window = Show $page
    { $step++; $page.Redraw(); $window.RenderFrame() }
}

# An editor that gets one character for each step.
function Editor($lineCount) {
    $editor = [TextEditorController]::new("a line of text`n" * $lineCount)
    $window = Show { [TextEditor]@{ Controller = $editor; AutoFocus = $true; Width = 400; Height = 300; FontFamily = 'Test' } }
    $window.RenderFrame()
    { $window.TypeText('a') }
}

# A page of 200 by 200 units that is drawn again for each step. The script block sees $step.
function Draw($drawn) {
    $step = 0
    $page = [Page]::new({ Nest ([Container]@{ Width = 200; Height = 200; BackgroundColor = [Color]::White }) (& $drawn) })
    $window = Show $page 200 200
    { $step++; $page.Redraw(); $window.Capture() }
}

# A window that changes its width for each step.
function Resize($resized) {
    $window = Show $resized
    $large = $false
    {
        $large = -not $large
        $newWidth = $large ? 500 : 400
        $window.Resize($newWidth, 300, $newWidth, 300)
        $window.RenderFrame()
    }
}

function Wrap($wordCount) {
    $words = 'some words ' * ($wordCount / 2)
    . Resize { [Text]@{ Content = $words; FontFamily = 'Test' } }
}

[ordered]@{
    'idle-frame' = {
        $texts = 0..99 | ForEach-Object { [Text]::new($_) }
        $window = Show { Nest ([Column]::new()) @texts }
        { $window.RenderFrame() }
    }
    'click' = {
        $s = @{ Count = 0 }
        $window = Show { , [Column]::new([Text]::new($s.Count), [Button]@{ OnClick = { $s.Count++ }; Width = 50; Height = 50 }) }
        { $window.Click('Button') }
    }
    'open-and-close' = {
        {
            Show {
                $column = [Column]::new()
                foreach ($i in 0..99) { $column.Children.Add([Button]::new([Text]::new($i))) }
                , $column
            }
            CloseAll
        }
    }
    'rebuild-the-same-rows' = { . Rows 500 { , [Container]@{ Height = 10; BackgroundColor = $red } } }
    'rebuild-rows-with-a-hover-style' = {
        $hover = [Style]@{ BackgroundColor = $blue }
        . Rows 500 { , [Container]@{ Height = 10; BackgroundColor = $red; HoverStyle = $hover } }
    }
    'change-a-color' = { . Rows 500 { , [Container]@{ Height = 10; BackgroundColor = $step % 2 ? $blue : $red } } }
    'change-a-color-beside-a-font-size' = { . Rows 500 { , [Container]@{ Height = 10; FontSize = 14; BackgroundColor = $step % 2 ? $blue : $red } } }
    'change-a-text' = { . Rows 100 { [Text]@{ Content = "$i $($step % 10)"; FontFamily = 'Test' } } }
    'change-a-size' = { . Rows 500 { , [Container]@{ Height = $step % 2 ? 11 : 10 } } }
    'move-rows' = { . Rows 500 { , [Container]@{ Key = "$(($i + $step) % 500)"; Height = 10 } } }
    'add-and-remove-rows' = { . Rows 500 { , [Container]@{ Key = $i -lt 10 ? "$step-$i" : "$i"; Height = 10 } } }
    'change-one-of-500-cells' = {
        $states = foreach ($i in 0..499) { [State[int]]::new(0) }
        $cell = { param($state, $even, $odd) [Cell]::Scope({ , [Container]@{ Height = 10; BackgroundColor = $state.Value % 2 ? $odd : $even } }.GetNewClosure()) }
        $window = Show {
            $column = [Column]::new()
            foreach ($state in $states) { $column.Children.Add((& $cell $state $red $blue)) }
            , $column
        }
        { $states[250].Value++; $window.RenderFrame() }
    }
    'scroll-a-list' = {
        $list = [ElementHandle]::new()
        $window = Show {
            $rows = [Virtual]::new(100000, 20, { param($i) [Text]@{ Content = $i; FontFamily = 'Test' } })
            $rows.Handle, $rows.Flex = $list, 1
            $rows
        }
        $top = 0
        { $top = ($top + 60) % 1000000; $list.JumpTo($null, $top); $window.RenderFrame() }
    }
    'resize-a-grid' = {
        . Resize {
            $grid = [Container]@{ Flex = 1; Layout = [Grid]::AutoFill(50) }
            foreach ($i in 1..500) { $grid.Children.Add([Container]@{ Height = 10 }) }
            , $grid
        }
    }
    'resize-a-flex-page' = {
        . Resize {
            $column = [Column]::new()
            foreach ($i in 1..100) { $column.Children.Add((Nest ([Row]@{ Height = 10 }) ([Container]@{ Width = 50 }) ([Container]@{ Flex = 1 }) ([Container]@{ Flex = 2 }))) }
            , $column
        }
    }
    'wrap-a-paragraph' = { . Wrap 500 }
    'wrap-a-long-paragraph' = { . Wrap 10000 }
    'type-in-a-field' = {
        $window = Show { [TextEntry]@{ AutoFocus = $true; FontFamily = 'Test' } }
        $window.RenderFrame()
        { $window.TypeText('a'); Press $window Backspace }
    }
    'type-in-an-editor' = { . Editor 100 }
    'type-in-a-long-editor' = { . Editor 50000 }
    'wrap-an-editor-with-colors' = {
        $editor = [TextEditorController]::new('some words ' * 200)
        $layer = [TextPresentationLayer]::new($editor.Document)
        foreach ($i in 0..49) { $layer.SetStyle($i, [TextRange]::new($i * 40, 4), [Style]@{ Color = $red }) }
        . Resize { [TextEditor]@{ Controller = $editor; Layers = [TextPresentationLayer[]] $layer; TextWrap = 'Wrap'; Flex = 1; FontFamily = 'Test' } }
    }
    'move-the-pointer' = {
        $hover = [Style]@{ BackgroundColor = $red }
        $window = Show {
            $column = [Column]::new()
            foreach ($i in 1..30) { $column.Children.Add([Button]@{ Height = 10; HoverStyle = $hover }) }
            , $column
        }
        $y = 0
        { $y = ($y + 10) % 300; MoveTo $window 10 $y }
    }
    'animate-a-box' = {
        $page = [Page]::new({ , [Container]@{ Width = 50; Height = 50; Animated = [AnimatedStyle]@{ Rotate = $turn } } })
        $turn = $page.Move(0.0)
        $window = Show $page
        $angle = 0
        { $turn.Snap($angle++ % 360); $window.RenderFrame() }
    }
    'change-the-theme' = {
        $light, $dark = [Theme]@{ Button = [Style]@{ BackgroundColor = $red } }, [Theme]@{ Button = [Style]@{ BackgroundColor = $blue } }
        $window = Show {
            $column = [Column]::new()
            foreach ($i in 1..200) { $column.Children.Add([Button]@{ Height = 10 }) }
            , $column
        }
        $step = 0
        { $window.Window.Theme = $step++ % 2 ? $dark : $light; $window.RenderFrame() }
    }
    'read-the-page-aloud' = {
        $step = 0
        $page = [Page]::new({
            $column = [Column]::new()
            foreach ($i in 0..99) { $column.Children.Add([Button]::new([Text]::new("$i $step"))) }
            , $column
        })
        $window = Show $page
        { $step++; $page.Redraw(); $window.RenderFrame(); $window.Find('Button', "99 $step") }
    }
    'draw-boxes' = {
        . Draw {
            $boxes = [Container]::new()
            foreach ($i in 1..50) { $boxes.Children.Add([Container]@{ Width = 100; Height = 4; BorderRadius = 2; BackgroundColor = $step % 2 ? $blue : $red }) }
            , $boxes
        }
    }
    'draw-text' = { . Draw { [Text]@{ Content = "$($step % 10) some words on a few lines of text that wraps"; FontFamily = 'Test'; FontSize = 20 } } }
    'draw-circles' = { . Draw { [Shape]@{ Width = 200; Height = 200; Draw = { param($p) $p.Stroke = [Stroke]::new($red, 6); $p.Circle(100, 100, 80 + $step % 2) } } } }
    'draw-arcs' = { . Draw { [Shape]@{ Width = 200; Height = 200; Draw = { param($p) $p.Stroke = [Stroke]::new($red, 6); $p.Arc([Point]::new(100, 100), 80 + $step % 2, 0, 270) } } } }
    'draw-shadows-that-change-color' = {
        . Draw {
            $boxes = [Container]::new()
            foreach ($i in 0..19) { $boxes.Children.Add([Container]@{ Position = 'Absolute'; Left = $i * 8; Top = $i * 8; Width = 20; Height = 20; BoxShadow = [BoxShadow]::new(0, 0, 8, [Color]::Rgb($step % 255, 0, 0)) }) }
            , $boxes
        }
    }
    'draw-pictures' = {
        $picture = Fill $red 64 64
        . Draw { [Image]@{ Source = $picture; Width = 150 + $step % 2; Height = 150 } }
    }
    'parse-colors-and-lengths' = {
        [Color] $color = [Color]::Black
        [Length] $length = 0
        { [Color]::Parse('#336699'); [Color]::TryParse('hsl(120, 50%, 50%)', [ref] $color); [Length]::Parse('1.5rem'); [Length]::TryParse('wide', [ref] $length) }
    }
    'parse-a-path' = {
        $curves = foreach ($i in 0..99) { " C$i 1 2 $i 5 6" }
        $pathText = "M0 0$(-join $curves)"
        { [VectorPath]::Parse($pathText) }
    }
    'parse-an-svg' = {
        $rects = foreach ($i in 0..99) { "<rect x=`"$i`" width=`"5`" height=`"5`" fill=`"red`"/>" }
        $svgText = "<svg viewBox=`"0 0 100 100`">$(-join $rects)</svg>"
        { [SvgSource]::Parse($svgText) }
    }
    'decode-a-picture' = {
        $encoded = (Fill $red 128 128).EncodePng()
        { [ImageSource]::FromBytes($encoded).Dispose() }
    }
    'edit-a-document' = {
        $document = [TextDocument]::new("line`n" * 1000)
        { $document.Apply([TextChange]::new([TextRange]::new(2500, 0), 'a')); $document.Undo() }
    }
    'many-layouts-of-one-text' = {
        $width = 0
        { [Text]::Measure('some words that wrap over a few lines', $null, 100 + $width++ % 50) }
    }
}

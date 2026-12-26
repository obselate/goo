using namespace System
using namespace System.Collections.Generic
using namespace Goo

# Each level needs its own block, because the Cell is made later.
function MountLevel($levelContent) { { [Cell]::Mount[Page]({ [Page]::new($levelContent) }) }.GetNewClosure() }

[ordered]@{
    'tree-of-200-levels' = {
        $box = [ElementHandle]::new()
        Boxes {
            $inner = [Container]@{ Handle = $box; Width = 5; Height = 5 }
            foreach ($i in 1..200) { $inner = [Container]::new($inner) }
            , $inner
        } $box
    }
    'cells-of-200-levels' = {
        $box = [ElementHandle]::new()
        $build = { , [Container]@{ Handle = $box; Width = 5; Height = 5 } }
        foreach ($i in 1..200) { $build = MountLevel $build }
        Boxes $build $box
    }
    'line-of-2-million-characters' = {
        $box = [ElementHandle]::new()
        $null = Show { Nest ([Container]@{ Width = 100; Overflow = 'Hidden' }) ([Text]@{ Content = 'a' * 2000000; Handle = $box; FontFamily = 'Test'; TextWrap = 'NoWrap' }) }
        $box.BorderBox.Height -gt 0
    }
    'grid-of-70000-children' = {
        $box = [ElementHandle]::new()
        Boxes {
            $grid = [Container]@{ Width = 400; Layout = [Grid]::new([GridTrack]::Repeat(100, [GridTrack]::Fixed(4))) }
            for ($i = 1; $i -le 70000; $i++) { $grid.Children.Add([Container]@{ Handle = $i -eq 70000 ? $box : $null; Height = 1 }) }
            , $grid
        } $box
    }
    'grid-with-a-far-row' = {
        $box = [ElementHandle]::new()
        Boxes {
            $grid = [Grid]@{ Columns = [GridTrack]::Repeat(200, [GridTrack]::Fixed(2)); AutoRows = [GridTrack]::Fixed(1) }
            Nest ([Container]@{ Width = 400; Layout = $grid }) ([Grid]::Place[Container]([Container]@{ Handle = $box; Width = 5; Height = 5 }, 3, 90000))
        } $box
    }
    'svg-of-1000-paths' = {
        $paths = foreach ($i in 0..999) {
            $curves = foreach ($j in 0..7) {
                "c$(($i + $j * 17) % 90 - 30) $(($i * 3 + $j) % 90 - 30) $(($i * 7 + $j) % 90 - 30) $(($i + $j * 5) % 90 - 30) $(($i * 11 + $j) % 90 - 40) $(($i * 13 + $j) % 90 - 40)"
            }
            "<path d='M$($i % 900) $($i * 7 % 900)$(-join $curves)z'/>"
        }
        N ([SvgSource]::Parse("<svg viewBox='0 0 1000 1000'>$paths</svg>").ViewBoxWidth)
    }
    'twenty-rounded-clips' = {
        Colors {
            $inner = [Container]@{ Width = 100; Height = 100; BackgroundColor = [Color]::Black }
            foreach ($i in 1..20) { $inner = Nest ([Container]@{ Width = 100; Height = 100; BorderRadius = 20; Overflow = 'Hidden' }) $inner }
            , $inner
        } 50 50 1 1
    }
    'row-of-20000-children' = {
        $box = [ElementHandle]::new()
        Boxes {
            $row = [Row]::new()
            for ($i = 1; $i -le 20000; $i++) { $row.Children.Add([Container]@{ Handle = $i -eq 20000 ? $box : $null; Width = 1; Height = 1; FlexShrink = 0 }) }
            , $row
        } $box
    }
    'list-of-a-million-rows' = {
        $list = [ElementHandle]::new()
        $window = Show {
            $rows = [Virtual]::new(1000000, 20, { , [Container]@{ Height = 20 } })
            $rows.Handle, $rows.Flex = $list, 1
            $rows
        }
        $null = $list.ScrollToEnd()
        Frames $window 60
        $list.IsAtEndY, (N $list.ScrollRange.Y)
    }
    'editor-of-200000-lines' = {
        $editor = [TextEditorController]::new("line`n" * 200000)
        $null = Show { [TextEditor]@{ Controller = $editor; Width = 200; Height = 100 } }
        $null = $editor.Execute([TextCommand]::new('MoveDocumentEnd'))
        $null = $editor.Execute([TextCommand]::Insert('end'))
        $editor.Document.LineCount, $editor.Document.GetLineText(200000)
    }
    'gradient-of-200-stops' = {
        Colors { , [Container]@{ Width = 200; Height = 10; BackgroundGradient = [LinearGradient]::new(90, [Color[]](@([Color]::Black) * 100 + @([Color]::White) * 100)) } } 10 5 190 5
    }
    'shadows-of-one-box' = { Colors { , [Container]@{ Width = 10; Height = 10; BoxShadows = [BoxShadow[]](1..100 | ForEach-Object { [BoxShadow]::new($_, 0, 0, [Color]::Black) }) } } 105 5 115 5 }
    'path-of-20000-lines' = {
        $lines = for ($i = 0; $i -lt 20000; $i++) { " L$($i % 100) $(($i / 200).ToString('0.##'))" }
        Colors { [Shape]@{ Path = [VectorPath]::Parse("M0 0$(-join $lines) L0 100 Z", 100, 100); Fill = [Color]::Black; Width = 100; Height = 100 } } 10 50 150 50
    }
    'text-of-5000-spans' = {
        $box = [ElementHandle]::new()
        $null = Show {
            $spans = foreach ($i in 0..4999) { [TextSpan]::new('a ', [Style]@{ FontWeight = $i % 2 ? 700 : 400 }) }
            $text = [Text]::new([TextSpan[]] $spans)
            $text.Handle, $text.FontFamily = $box, 'Test'
            $text
        }
        $box.BorderBox.Height -gt 100
    }
    'fifty-windows' = {
        foreach ($i in 1..50) { $null = Show { [Text]::new($i) } }
        'open'
    }
    'clicks-that-rebuild-10000-times' = {
        $page = [Page]::new()
        $window = Show $page
        for ($i = 0; $i -lt 10000; $i++) {
            $page.Redraw()
            $window.RenderFrame()
        }
        $page.Builds
    }
}

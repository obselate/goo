using namespace System
using namespace System.Collections.Generic
using namespace Goo

class NamedRow : Goo.Cell {
    [string] $Name
    [ElementHandle] $Box
    [List[string]] $Starts

    NamedRow([string] $name, [ElementHandle] $box, [List[string]] $starts) { $this.Name, $this.Box, $this.Starts = $name, $box, $starts }

    [void] Mounted() { $this.Starts.Add($this.Name) }
    [Blob] Build() { return [Container]@{ Handle = $this.Box; Height = 10 } }
}

class ScopeText : Goo.Cell {
    [Context[string]] $Context

    ScopeText([Context[string]] $context) { $this.Context = $context }

    [Blob] Build() { return [Text]::new($this.Context.Read()) }
}

# Goo makes the Cell after the loop has moved on, so each row keeps its own values.
function MountRow($rowName, $rowBox, $rowStarts) { [Cell]::Mount[NamedRow]({ [NamedRow]::new($rowName, $rowBox, $rowStarts) }.GetNewClosure(), $rowName) }

# Shows the rows of each step in one window and lists the place of every row.
function Steps {
    $steps = $args
    $current = @{ Rows = $steps[0] }
    $boxes = [ordered]@{}
    foreach ($letter in 'a', 'b', 'c', 'd', 'e', 'f') { $boxes[$letter] = [ElementHandle]::new() }
    $starts = [List[string]]::new()
    $stepPage = [Page]::new({
        $column = [Column]::new()
        foreach ($letter in $current.Rows.ToCharArray()) { $column.Children.Add((MountRow "$letter" $boxes["$letter"] $starts)) }
        , $column
    })
    $stepWindow = Show $stepPage
    foreach ($step in $steps) {
        $current.Rows = $step
        $stepPage.Redraw()
        $stepWindow.RenderFrame()
        ($boxes.Keys | Where-Object { $boxes[$_].IsMounted } | Sort-Object { $boxes[$_].BorderBox.Y } -Stable) -join ''
    }
    $starts -join ''
}

[ordered]@{
    'children-can-be-edited' = {
        $a, $b, $c, $d = 'a', 'b', 'c', 'd' | ForEach-Object { [Text]::new($_) }
        $children = [Column]::new($a, $b).Children
        $children.Insert(1, $c)
        $children.Add($d)
        $children.Content -join ''
        $children.Remove($a), $children.Remove($a), $children.IndexOf($d), $children.Contains($b)
        $children.RemoveAt(0)
        $children[0] = $a
        $copy = [Blob[]]::new(3)
        $children.CopyTo($copy, 1)
        $failures = foreach ($action in { $children.Insert(9, $a) }, { $children.RemoveAt(-1) }, { $children[5] = $a }, { $children.Add($null) }) { Error $action }
        ($copy | ForEach-Object { ${_}?.Content ?? '-' }) -join ''
        $children.Clear()
        $children.Count, $children.IsReadOnly
        $failures
    }
    'children-without-a-list' = {
        foreach ($type in [Container], [Button], [Row]) { $type::new([Blob[]] $null).Children.Count }
        [Text]::new([TextSpan[]] $null).Content
    }
    'rows-that-move' = { Steps 'abcd' 'dcba' 'bdac' 'ab' 'fab' 'faeb' '' }
    'rows-that-move-to-the-end' = { Steps 'abcdef' 'bcdefa' 'fabcde' 'abcdef' }
    'rows-replaced-in-the-middle' = { Steps 'abc' 'adc' 'aec' 'a' 'abc' }
    'fixed-list-gap' = {
        $list, $third, $sideways, $second = Handles 4
        $window = Show {
            $down = [Virtual]::new(100, 20, { param($i) , [Container]@{ Handle = $i -eq 3 ? $third : $null } })
            $down.Handle, $down.Height, $down.RowGap = $list, 100, 5
            $across = [Virtual]::new(100, [Func[int, double]] { 20 }, { param($i) , [Container]@{ Handle = $i -eq 2 ? $second : $null } }, 'Horizontal')
            $across.Handle, $across.Height, $across.ColumnGap = $sideways, 50, 7
            , [Column]::new($down, $across)
        }
        N $third.BorderBox.Y $list.ScrollRange.Y $second.BorderBox.X $sideways.ScrollRange.X
        $null = $list.JumpTo($null, 1000)
        $window.RenderFrame()
        $third.IsMounted, $list.ScrollToItem('50', 'Start', $false), (N $list.ScrollOffset.Y)
    }
    'fixed-list-that-shrinks' = {
        $count = [State[int]]::new(100)
        $list = [ElementHandle]::new()
        $window = Show {
            $rows = [Virtual]::new($count.Value, [Func[int, double]] { param($i) 10 + $i % 3 }, { param($i) [Text]::new($i) })
            $rows.Handle, $rows.Height = $list, 100
            $rows
        }
        $null = $list.JumpTo($null, 900)
        $window.RenderFrame()
        N $list.ScrollOffset.Y
        $count.Value = 5
        Frames $window 2
        N $list.ScrollOffset.Y
        $count.Value = 0
        Frames $window 2
        (N $list.ScrollRange.Y), ($null -eq $window.Find('Text'))
    }
    'list-inside-a-scope' = {
        $name, $value = [Context[string]]::new('none'), [State[string]]::new('a')
        $window = Show {
            $name.Scope($value.Value, {
                $rows = [Virtual]::new(1, 20, { [Cell]::Mount[ScopeText]({ [ScopeText]::new($name) }) })
                $rows.Flex = 1
                $rows
            })
        }
        Shown $window
        $value.Value = 'b'
        Frames $window 2
        Shown $window
    }
    'same-blob-in-a-new-scope' = {
        $name, $value = [Context[string]]::new('none'), [State[string]]::new('a')
        $still = [Column]::new([Container]::new([Cell]::Mount[ScopeText]({ [ScopeText]::new($name) })))
        $window = Show { $name.Scope($value.Value, { , $still }) }
        Shown $window
        $value.Value = 'b'
        Frames $window 2
        Shown $window
    }
    'sized-in-a-new-scope' = {
        $name, $value = [Context[string]]::new('none'), [State[string]]::new('a')
        $s = @{ Builds = 0 }
        $window = Show {
            $name.Scope($value.Value, {
                $sized = [Sized]::new({ $s.Builds++; [Cell]::Mount[ScopeText]({ [ScopeText]::new($name) }) })
                $sized.Flex = 1
                $sized
            })
        }
        Shown $window
        $value.Value = 'b'
        Frames $window 2
        $window.Resize(300, 200, 300, 200)
        Frames $window 2
        (Shown $window), ($s.Builds -gt 1), (Error { [Sized]::Create[string]($null, { , [Container]::new() }) }), (Error { [Sized]::Create[int]({ 1 }, $null) })
    }
    'gpu-surface-values' = {
        # PowerShell itself converts only the known names and numbers of an enum.
        $wrongFit, $wrongSampling = [Enum]::ToObject([ContentFit], 99), [Enum]::ToObject([GpuSurfaceSampling], 99)
        $surface = [GpuSurface]@{ Fit = 'Cover'; PixelsPerUnit = 2; Sampling = 'Nearest'; Fallback = [Text]::new('no picture') }
        $surface.Fit, $surface.PixelsPerUnit, $surface.Sampling, ($null -eq $surface.Session), (Shown (Show { $surface }))
        Error { [GpuSurface]@{ PixelsPerUnit = 0 } }
        Error { [GpuSurface]@{ PixelsPerUnit = [double]::NaN } }
        Error { [GpuSurface]@{ Fit = $wrongFit } }
        Error { [GpuSurface]@{ Sampling = $wrongSampling } }
        Error { [GpuSurface]::new($null, $wrongFit) }
    }
    'enum-out-of-range' = {
        $wrongFit, $wrongDirection = [Enum]::ToObject([ContentFit], 99), [Enum]::ToObject([Direction], 99)
        Error { [Svg]@{ Fit = $wrongFit } }
        Error { [Image]@{ Fit = $wrongFit } }
        Error { [Shape]@{ Fit = $wrongFit } }
        Error { [Container]@{ Direction = $wrongDirection } }
    }
    'dock-on-each-side' = {
        $a = Handles 6
        Boxes {
            Nest ([Container]@{ Width = 200; Height = 100; Padding = 5; Layout = [Dock]::new($true) }) `
                ([Dock]::Top([Container]@{ Handle = $a[0]; Height = 10 })) `
                ([Dock]::Bottom([Container]@{ Handle = $a[1]; Height = 20 })) `
                ([Dock]::Left([Container]@{ Handle = $a[2]; Width = 30 })) `
                ([Dock]::Right([Container]@{ Handle = $a[3]; Width = 40 })) `
                ([Dock]::Top([Container]@{ Handle = $a[4]; Height = 99; Display = 'None' })) `
                ([Container]@{ Handle = $a[5] })
        } @a
    }
    'dock-with-its-own-size' = {
        $a, $b, $c = Handles 3
        Boxes {
            $docked = Nest ([Container]@{ Handle = $c; Layout = [Dock]::new($false) }) ([Dock]::Left([Container]@{ Handle = $a; Width = 30; Height = 20 })) ([Dock]::Top([Container]@{ Handle = $b; Width = 50; Height = 15 }))
            Nest ([Container]@{ AlignItems = 'Start' }) $docked
        } $a $b $c
    }
    'baseline-of-fields' = {
        $a, $b, $c = Handles 3
        $null = Show {
            Nest ([Row]@{ AlignItems = 'Baseline' }) `
                ([Text]@{ Content = 'Ag'; Handle = $a; FontFamily = 'Test'; FontSize = 40 }) `
                ([TextEntry]@{ Handle = $b; DefaultValue = 'Ag'; FontFamily = 'Test'; FontSize = 20; Width = 50 }) `
                ([TextEditor]@{ Controller = [TextEditorController]::new('Ag'); Handle = $c; FontFamily = 'Test'; FontSize = 20; Width = 50; Height = 60 })
        }
        ($b.BorderBox.Y -gt $a.BorderBox.Y), (N ($b.BorderBox.Y - $c.BorderBox.Y))
    }
    'wrap-with-a-placed-child' = {
        $a = Handles 4
        Boxes {
            Nest ([Row]@{ Width = 100; Height = 60; FlexWrap = 'Wrap'; AlignContent = 'Start' }) `
                ([Container]@{ Handle = $a[0]; Width = 40; Height = 10 }) `
                ([Container]@{ Handle = $a[1]; Position = 'Absolute'; Right = 0; Bottom = 0; Width = 5; Height = 5 }) `
                ([Container]@{ Handle = $a[2]; Width = 40; Height = 20 }) `
                ([Container]@{ Handle = $a[3]; Width = 40; Height = 10 })
        } @a
    }
    'scroll-area-of-placed-children' = {
        $box = [ElementHandle]::new()
        $null = Show {
            Nest ([Container]@{ Handle = $box; Width = 100; Height = 100; Overflow = 'Scroll' }) `
                ([Container]@{ Position = 'Absolute'; Left = 300; Top = 200; Width = 50; Height = 50 }) `
                ([Container]@{ Position = 'Absolute'; Left = -50; Top = 10; Width = 10; Height = 10 })
        }
        N $box.ScrollRange.X $box.ScrollRange.Y
    }
    'scroll-area-with-end-padding' = {
        $box = [ElementHandle]::new()
        $null = Show { Nest ([Container]@{ Handle = $box; Width = 100; Height = 100; Padding = 20; Overflow = 'Scroll' }) ([Container]@{ Width = 300; Height = 300; FlexShrink = 0 }) }
        N $box.ScrollRange.X $box.ScrollRange.Y
    }
    'scroll-area-with-end-margin' = {
        $box = [ElementHandle]::new()
        $null = Show { Nest ([Container]@{ Handle = $box; Width = 100; Height = 100; Overflow = 'Scroll' }) ([Container]@{ Width = 300; Height = 300; FlexShrink = 0; Margin = 10 }) }
        N $box.ScrollRange.X $box.ScrollRange.Y
    }
    'scroll-into-view-of-two-areas' = {
        $outer, $inner, $row = Handles 3
        $window = Show {
            $space = { param($height) , [Container]@{ Height = $height; FlexShrink = 0 } }
            $area = Nest ([Container]@{ Handle = $inner; Height = 80; FlexShrink = 0; Overflow = 'Scroll' }) (& $space 150) ([Container]@{ Handle = $row; Height = 20; FlexShrink = 0 }) (& $space 150)
            Nest ([Container]@{ Handle = $outer; Height = 100; Overflow = 'Scroll' }) (& $space 200) $area (& $space 300)
        }
        $row.ScrollIntoView()
        Frames $window 60
        N $outer.ScrollOffset.Y $inner.ScrollOffset.Y
        $row.ScrollIntoView()
    }
    'grid-too-narrow' = {
        $a = Handles 3
        Boxes {
            $grid = [Container]@{ Width = 120; Layout = [Grid]::new([GridTrack]::Auto(), [GridTrack]::Auto(), [GridTrack]::Fr()) }
            foreach ($i in 0..2) { $grid.Children.Add((Nest ([Container]@{ Handle = $a[$i] }) ([Container]@{ Width = 40 + $i * 30; Height = 5 }))) }
            , $grid
        } @a
    }
    'grid-child-over-open-tracks' = {
        $a, $b, $c = Handles 3
        Boxes {
            $wide = [Grid]::Place[Container]([Container]@{ Handle = $a; Width = 100; Height = 5 }, $null, $null, 2)
            $grid = Nest ([Container]@{ Layout = [Grid]::new([GridTrack]::Auto(), [GridTrack]::Fr()) }) $wide ([Container]@{ Handle = $b; Width = 10; Height = 5 }) ([Container]@{ Handle = $c; Height = 5 })
            Nest ([Container]@{ AlignItems = 'Start' }) $grid
        } $a $b $c
    }
    'placement-that-is-removed' = {
        $placed = [State[bool]]::new($true)
        $box = [ElementHandle]::new()
        $window = Show {
            $child = [Container]@{ Handle = $box; Width = 10; Height = 10 }
            if ($placed.Value) { $child = [Grid]::Place[Container]($child, 1, 1) }
            Nest ([Container]@{ Width = 100; Layout = [Grid]@{ Columns = [GridTrack]::Repeat(2, [GridTrack]::Fixed(50)); AutoRows = [GridTrack]::Fixed(20) } }) $child
        }
        Box $box
        $placed.Value = $false
        Frames $window 2
        Box $box
    }
    'overlay-right-to-left' = {
        $a, $b = Handles 2
        Boxes {
            Nest ([Container]@{ Width = 100; Height = 50; Direction = 'RightToLeft'; Layout = [Overlay]::Default }) `
                ([Overlay]::Place[Container]([Container]@{ Handle = $a; Width = 20; Height = 10 }, 'Start')) `
                ([Overlay]::Place[Container]([Container]@{ Handle = $b; Width = 20; Height = 10 }, 'End'))
        } $a $b
    }
    'overlay-while-it-grows' = {
        $grown = [State[bool]]::new($false)
        $left, $right = Handles 2
        $side = {
            param($handle, $direction)
            $values = @{ Width = $grown.Value ? 200 : 100; Height = 50; Direction = $direction; Layout = [Overlay]::Default; LayoutTransition = [LayoutTransition]::new([TimeSpan]::FromMilliseconds(500), 'Linear') }
            Nest ([Container] $values) ([Overlay]::Place[Container]([Container]@{ Handle = $handle; Width = 20; Height = 10 }, 'End', 'End'))
        }
        $window = Show { , [Column]::new((& $side $left 'LeftToRight'), (& $side $right 'RightToLeft')) }
        $grown.Value = $true
        Frames $window 15
        ($left.BorderBox.X -gt 90 -and $left.BorderBox.X -lt 170), (N $right.BorderBox.X)
        Frames $window 60
        Box $left $right
    }
    'modal-menu' = {
        $log = [List[string]]::new()
        $below, $first, $second = Handles 3
        $open = [State[bool]]::new($true)
        $window = Show {
            $menu = $open.Value ? (Nest ([Portal]@{ Placement = 'Bottom'; FocusScope = [FocusScopeOptions]::new($true); OnDismiss = { param($reason) $log.Add($reason) } }) ([Button]@{ Handle = $first; Width = 20; Height = 20 }) ([Button]@{ Handle = $second; Width = 20; Height = 20 })) : [Container]::new()
            , [Container]::new([Button]@{ Handle = $below; Width = 50; Height = 50; OnClick = { $log.Add('below') } }, $menu)
        }
        Frames $window 2
        $first.IsFocused, $below.Focus()
        foreach ($i in 1..3) { Press $window Tab }
        $second.IsFocused
        Click $window 10 10
        Press $window Escape
        $open.Value = $false
        Frames $window 2
        ($log -join ','), $first.IsMounted
    }
    'focus-comes-back-after-a-menu' = {
        $field, $inside = Handles 2
        $open = [State[bool]]::new($false)
        $window = Show {
            $menu = $open.Value ? (Nest ([Portal]@{ FocusScope = [FocusScopeOptions]::new($true, $true, $inside) }) ([Button]@{ Handle = $inside })) : [Container]::new()
            , [Column]::new([TextEntry]@{ Handle = $field }, [Button]::new(), $menu)
        }
        $null = $field.Focus()
        $window.RenderFrame()
        $open.Value = $true
        Frames $window 2
        $inside.IsFocused
        $open.Value = $false
        Frames $window 2
        $field.IsFocused
    }
    'three-buttons-in-order' = {
        $a = Handles 3
        $window = Show { , [Column]::new([Button]@{ Handle = $a[0]; Height = 20 }, [Button]@{ Handle = $a[1]; Height = 20 }, [Button]@{ Handle = $a[2]; Height = 20 }) }
        $where = { $a.IsFocused.IndexOf($true) }
        $places = & {
            Press $window Tab
            & $where
            foreach ($i in 1..2) {
                Press $window Tab ([KeyModifiers]::Shift)
                & $where
            }
            $null = $window.Window.Input.MoveFocus($false)
            $window.RenderFrame()
            & $where
        }
        $places -join ''
    }
    'animated-value-after-a-rebuild' = {
        $text = [State[int]]::new(0)
        $page = [Page]::new({ Nest ([Container]@{ BackgroundColor = [Color]::White }) ([Container]@{ Width = 50; Height = 50; BackgroundColor = $red; Animated = [AnimatedStyle]@{ Opacity = $fade } }) ([Text]::new($text.Value)) })
        $fade = $page.Move(1.0)
        $window = Show $page 100 100
        $fade.To(0, [Motion]::Tween([TimeSpan]::FromMilliseconds(100), 'Linear'))
        Frames $window 3
        $text.Value = 1
        Frames $window 20
        (N $fade.Value), (Pixel $window.Capture() 25 25)
    }
    'style-that-is-shared' = {
        $shared = [Style]@{ BackgroundColor = $red; HoverStyle = [Style]@{ BackgroundColor = $blue } }
        $based = [Style]@{ BasedOn = $shared; Width = 20 }
        $a, $b = Handles 2
        $window = Show { , [Row]::new([Container]@{ Handle = $a; Style = $shared; Width = 50; Height = 50 }, [Container]@{ Handle = $b; Style = $based; Height = 50 }) }
        MoveTo $window 10 10
        $picture = $window.Capture()
        (Pixel $picture 10 10), (Pixel $picture 60 10), (Box $b), $shared.With([Style]@{ Width = 9 }).Width
    }
    'edges-as-a-key' = {
        $a, $b = [Edges[Color]]::new($red), [Edges[Color]]::new($red)
        $a.Top = $b.Top = $blue
        ($a -eq $b), ($a.GetHashCode() -eq $b.GetHashCode()), $a.Equals([Edges[Color]]::new($red)), (([Edges[Color]]@{ Left = $red }).GetHashCode() -eq ([Edges[Color]]@{ Right = $red }).GetHashCode())
    }
}

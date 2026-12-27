using namespace System
using namespace System.Collections.Generic
using namespace System.IO
using namespace System.Threading.Tasks
using namespace Goo

# A list source with one row per 50 units.
class Ladder : Goo.VirtualSource {
    static [VirtualOutput] $Last
    [List[string]] $Log

    Ladder([List[string]] $log) { $this.Log = $log }

    [VirtualState] State([VirtualState] $current) { return $current ?? [LadderRows]::new($this.Log) }
}

class LadderRows : Goo.VirtualState {
    [List[string]] $Log

    LadderRows([List[string]] $log) { $this.Log = $log }

    [bool] NeedsRealize([VirtualViewport] $viewport) { return $null -eq [Ladder]::Last -or $this.Log.Count -eq 0 }

    [void] Realize([VirtualViewport] $viewport, [VirtualOutput] $output) {
        [Ladder]::Last = $output
        $output.ContentSize = [LayoutSize]::new(100, 500)
        $output.ItemCount = 10
        $output.Add([VirtualItem]::new('row', 3, 0, 150, [Text]::new('row'), 100, 50))
    }

    [void] Commit() { $this.Log.Add('commit') }
    [void] Cancel() { $this.Log.Add('cancel') }
    [Nullable[Point]] OffsetOf([VirtualViewport] $viewport, [string] $key) { return $null }
    [Nullable[ElementRect]] BoundsOf([VirtualViewport] $viewport, [string] $key) { return $null }
    [void] Dispose() { $this.Log.Add('dispose') }
}

# A list of 1000 rows of 20 units in a window of 100 units.
function List($listRow, $listGap = $null) {
    $listHandle = [ElementHandle]::new()
    Show {
        $listRows = [Virtual]::List(1000, 20, $listRow)
        $listRows.Handle, $listRows.Flex, $listRows.Gap = $listHandle, 1, $listGap
        $listRows
    } 200 100
    $listHandle
}

# A box of 100 units that scrolls 1000 units of content.
function Scroller($scrollerValues = @{}) {
    $scrollerHandle = [ElementHandle]::new()
    Show {
        $scrollerRows = foreach ($i in 0..9) { , [Container]@{ Key = $i; Width = 100; Height = 100; FlexShrink = 0 } }
        Nest ([Container](@{ Handle = $scrollerHandle; Width = 100; Height = 100; Overflow = 'Scroll' } + $scrollerValues)) @scrollerRows
    }
    $scrollerHandle
}

# A menu under a button of 50 by 20 units at 100, 100.
function Menu($menuPlace, $menuValues = @{}, $buttonLeft = 100, $buttonTop = 100) {
    $menuButton, $menuHandle = Handles 2
    Boxes {
        Nest ([Container]@{ Flex = 1 }) `
            ([Container]@{ Handle = $menuButton; Position = 'Absolute'; Left = $buttonLeft; Top = $buttonTop; Width = 50; Height = 20 }) `
            (Nest ([Portal](@{ Handle = $menuHandle; Anchor = $menuButton; Placement = $menuPlace } + $menuValues)) ([Container]@{ Width = 80; Height = 40 }))
    } $menuHandle
}

[ordered]@{
    'list-builds-what-is-visible' = {
        $built = [HashSet[int]]::new()
        $window, $list = List { param($i) $null = $built.Add($i); [Text]::new($i) }
        ($built.Count -lt 30), $built.Contains(4), $built.Contains(500), (N $list.ScrollRange.Y)
    }
    'list-scrolls-to-an-item' = {
        $row = [ElementHandle]::new()
        $window, $list = List { param($i) , [Container]@{ Handle = $i -eq 500 ? $row : $null; Height = 20 } }
        $list.ScrollToItem('500')
        Frames $window 5
        (N $list.ScrollOffset.Y), (Box $row)
        foreach ($target in ('500', 'End'), ('500', 'Center'), ('503', 'Nearest')) {
            $null = $list.ScrollToItem($target[0], $target[1])
            Frames $window 5
            N $list.ScrollOffset.Y
        }
    }
    'list-offset-of-an-item' = {
        $window, $list = List { , [Container]::new() }
        N $list.ScrollOffsetOf('700').Y $list.ScrollOffsetOf('700', 'End').Y
        ($null -eq $list.ScrollOffsetOf('nothing')), $list.VisibleAnchor.Key
    }
    'list-with-many-heights' = {
        $list, $third = Handles 2
        $null = Show {
            $rows = [Virtual]::new(100, { param($i) 10 + $i }, { param($i) , [Container]@{ Handle = $i -eq 3 ? $third : $null; Height = 10 + $i } })
            $rows.Handle, $rows.Flex = $list, 1
            $rows
        }
        Box $third
        N $list.ScrollOffsetOf('10').Y
    }
    'list-sideways' = {
        $list, $third = Handles 2
        $null = Show {
            $rows = [Virtual]::new(100, 50, { param($i) , [Container]@{ Handle = $i -eq 3 ? $third : $null } }, 'Horizontal')
            $rows.Handle, $rows.Flex = $list, 1
            $rows
        }
        N $third.BorderBox.X $third.BorderBox.Width $list.ScrollRange.X $list.ScrollRange.Y
    }
    'list-gap' = {
        $third = [ElementHandle]::new()
        $window, $list = List { param($i) , [Container]@{ Handle = $i -eq 3 ? $third : $null; Height = 20 } } 5
        N $third.BorderBox.Y $list.ScrollRange.Y
    }
    'list-follows-state' = {
        $state = [State[string]]::new('a')
        $page = [Page]::new({
            $rows = [Virtual]::new(1, 20, { param($i) [Text]::new("$($state.Value)$i") })
            $rows.Flex = 1
            $rows
        })
        $window = Show $page
        $state.Value = 'b'
        $window.RenderFrame()
        (Shown $window), $page.Builds
    }
    'list-keeps-its-place' = {
        $count = [State[int]]::new(1000)
        $list = [ElementHandle]::new()
        $window = Show {
            $rows = [Virtual]::new($count.Value, 20, { , [Container]@{ Height = 20 } })
            $rows.Handle, $rows.Flex = $list, 1
            $rows
        } 200 100
        $null = $list.JumpTo($null, 5000)
        $window.RenderFrame()
        foreach ($value in 1100, 10) {
            $count.Value = $value
            Frames $window 3
            N $list.ScrollOffset.Y
        }
    }
    'list-anchor' = {
        $window, $list = List { , [Container]@{ Height = 20 } }
        $list.RestoreAnchor([VirtualScrollAnchor]::new('40', [Point]::new(0, 5)))
        Frames $window 3
        (N $list.ScrollOffset.Y), $list.RestoreAnchor([VirtualScrollAnchor]::new('nothing', [Point]::new()))
    }
    'list-without-a-source' = { Error { Show { [Virtual]::new() } } }
    'own-list-source' = {
        $log = [List[string]]::new()
        [Ladder]::Last = $null
        $window = Show { [Virtual]@{ Source = [Ladder]::new($log); Flex = 1 } }
        (Shown $window), $log.Contains('commit'), (Error { [Ladder]::Last.get_ItemCount() }), (Error { [Ladder]::Last.Add([VirtualItem]@{}) })
    }
    'scroll-by-code' = {
        $window, $box = Scroller
        $box.JumpTo($null, 250)
        $window.RenderFrame()
        N $box.ScrollOffset.Y
        foreach ($scroll in { $box.ScrollBy(0, 100) }, { $box.ScrollTo($null, 50) }, { $box.ScrollToEnd() }) {
            $null = & $scroll
            Frames $window 120
            N $box.ScrollOffset.Y
        }
        $box.IsAtEndY, (N $box.ScrollRange.Y)
    }
    'scroll-past-the-end' = {
        $window, $box = Scroller
        foreach ($y in 5000, 0) {
            $null = $box.JumpTo($null, $y)
            $window.RenderFrame()
            N $box.ScrollOffset.Y
        }
        Error { $box.JumpTo($null, -5) }
    }
    'scroll-into-view' = {
        $outer, $inner, $target = Handles 3
        $window = Show {
            Nest ([Container]@{ Handle = $outer; Height = 100; Width = 100; OverflowY = 'Scroll' }) `
                ([Container]@{ Height = 300; FlexShrink = 0 }) `
                (Nest ([Container]@{ Handle = $inner; Height = 100; FlexShrink = 0; OverflowY = 'Scroll' }) ([Container]@{ Height = 200; FlexShrink = 0 }) ([Container]@{ Handle = $target; Height = 20; FlexShrink = 0 }))
        }
        $null = $target.ScrollIntoView()
        Frames $window 120
        N $inner.ScrollOffset.Y $outer.ScrollOffset.Y
        $target.BorderBox.Y -ge 0 -and $target.BorderBox.Bottom -le 100
    }
    'scroll-with-the-wheel' = {
        $window, $box = Scroller
        Wheel $window 50 50 0 -1
        $box.ScrollOffset.Y -gt 0
        Wheel $window 50 50 0 1
        N $box.ScrollOffset.Y
    }
    'scroll-inside-a-scroll' = {
        $outer, $inner = Handles 2
        $window = Show {
            Nest ([Container]@{ Handle = $outer; Width = 100; Height = 100; OverflowY = 'Scroll'; BackgroundColor = [Color]::White }) `
                (Nest ([Container]@{ Handle = $inner; Width = 100; Height = 50; FlexShrink = 0; OverflowX = 'Scroll'; Margin = [Edges]::new(150, 0, 0, 0) }) ([Container]@{ Width = 400; Height = 50; FlexShrink = 0; BackgroundColor = [Color]::Black })) `
                ([Container]@{ Height = 300; FlexShrink = 0 })
        }
        $null = $outer.JumpTo($null, 100)
        $window.RenderFrame()
        Pixel $window.Capture() 50 70
        N $inner.ScrollRange.X $inner.ScrollRange.Y
    }
    'scrollbar-takes-space' = {
        foreach ($bar in [Scrollbar]::new(), [Scrollbar]::Hidden, [Scrollbar]@{ ReserveSpace = $true; Thickness = 20 }) {
            $row = [ElementHandle]::new()
            $null = Show { Nest ([Container]@{ Width = 100; Height = 100; OverflowY = 'Scroll'; Scrollbar = $bar }) ([Container]@{ Handle = $row; Height = 500; FlexShrink = 0 }) }
            N $row.BorderBox.Width
        }
    }
    'scrollbar-is-visible' = {
        $make = {
            param($visibility)
            $bar = [Scrollbar]@{ Visibility = $visibility; Thickness = 20; Inset = 0; ThumbColor = $red; TrackColor = $blue }
            Nest ([Container]@{ Width = 100; Height = 100; OverflowY = 'Scroll'; Scrollbar = $bar }) ([Container]@{ Height = 500; FlexShrink = 0 })
        }
        Colors { , (& $make 'Always') } 90 10 90 90
        Colors { , (& $make 'Hidden') } 90 10
    }
    'scrollbar-drag' = {
        $window, $box = Scroller @{ OverflowX = 'Hidden'; Scrollbar = [Scrollbar]@{ Visibility = 'Always'; Thickness = 20; Inset = 0 } }
        MoveTo $window 90 5
        Down $window 90 5
        MoveTo $window 90 50
        MoveTo $window 90 200
        $box.IsAtEndY
        Up $window 90 200
        N $box.ScrollOffset.Y
    }
    'menu-places' = {
        'Bottom', 'BottomStart', 'BottomEnd', 'Top', 'TopStart', 'TopEnd', 'Left', 'LeftStart', 'LeftEnd', 'Right', 'RightStart', 'RightEnd' | ForEach-Object { Menu $_ }
    }
    'menu-flips-and-stays-inside' = {
        Menu 'BottomStart' -buttonTop 270
        Menu 'TopStart' -buttonTop 10
        Menu 'BottomStart' -buttonLeft 380
        Menu 'RightStart' -buttonLeft 330
    }
    'menu-limits' = {
        Menu 'BottomStart' @{ AnchorRect = [ElementRect]::new(10, 5, 5, 5) }
        Menu 'BottomStart' @{ CollisionBounds = [ElementRect]::new(0, 0, 150, 200) }
    }
    'menu-without-an-anchor' = {
        $free, $lost = Handles 2
        $null = Show {
            Nest ([Container]@{ Padding = 30; Overflow = 'Hidden'; Width = 50; Height = 50 }) `
                (Nest ([Portal]@{ Handle = $free }) ([Container]@{ Width = 10; Height = 10 })) `
                (Nest ([Portal]@{ Handle = $lost; Anchor = [ElementHandle]::new() }) ([Container]@{ Width = 10; Height = 10 }))
        }
        (N $free.BorderBox.X $free.BorderBox.Y) -join ','
        $lost.IsMounted
    }
    'menu-above-the-page' = {
        Colors {
            , [Container]::new(
                (Nest ([Portal]@{ ZIndex = 2 }) ([Container]@{ Width = 50; Height = 50; BackgroundColor = $red })),
                (Nest ([Portal]@{ ZIndex = 1 }) ([Container]@{ Width = 50; Height = 80; BackgroundColor = $green })),
                [Container]@{ Width = 50; Height = 100; BackgroundColor = $blue })
        } 25 25 25 70 25 90
    }
    'menu-dismiss' = {
        $log = [List[string]]::new()
        $open = [State[bool]]::new($true)
        $dismiss = { param($reason) $log.Add($reason); $open.Value = $false }
        $window = Show {
            $menu = $open.Value ? (Nest ([Portal]@{ OnDismiss = $dismiss; Position = 'Absolute'; Left = 0; Top = 0 }) ([Container]@{ Width = 50; Height = 50 })) : [Container]::new()
            , [Container]::new([Button]@{ OnClick = { $log.Add('button') }; Width = 400; Height = 300 }, $menu)
        }
        Click $window 25 25
        $log.Add('|')
        Click $window 200 200
        $open.Value = $true
        $window.RenderFrame()
        Press $window Escape
        $log
    }
    'menu-scrim' = {
        $window = Show {
            $menu = Nest ([Portal]@{ Scrim = [Color]::Rgba(0, 0, 0, 128); Position = 'Absolute'; Left = 100; Top = 100 }) ([Container]@{ Width = 50; Height = 50 })
            Nest ([Container]@{ Width = 400; Height = 300; BackgroundColor = [Color]::White }) $menu
        }
        $gray = Pixel $window.Capture() 5 5
        $gray -notin 'ffffff', '000000' ? 'dark' : $gray
    }
    'menu-hides-with-its-anchor' = {
        $box, $button, $menu = Handles 3
        $window = Show {
            Nest ([Container]@{ Width = 400; Height = 300; BackgroundColor = [Color]::White }) `
                (Nest ([Container]@{ Handle = $box; Width = 100; Height = 100; OverflowY = 'Scroll' }) ([Container]@{ Handle = $button; Height = 20; FlexShrink = 0 }) ([Container]@{ Height = 500; FlexShrink = 0 })) `
                (Nest ([Portal]@{ Handle = $menu; Anchor = $button; HideWhenAnchorClipped = $true }) ([Container]@{ Width = 80; Height = 40; BackgroundColor = $red }))
        }
        Pixel $window.Capture() 10 40
        $null = $box.JumpTo($null, 100)
        Frames $window 2
        Pixel $window.Capture() 10 40
        Pixel $window.Capture() 10 10
        $menu.IsMounted
    }
    'handle-without-an-element' = {
        $handle = [ElementHandle]::new()
        $handle.IsMounted, $handle.Activate(), $handle.ScrollTo($null, 5), $handle.ScrollIntoView(), $handle.CancelGestures(), $handle.IsFocused, (Box $handle)
    }
    'handle-focus-before-the-mount' = {
        $handle = [ElementHandle]::new()
        $handle.Focus()
        (Show { , [Row]::new([Button]::new(), [Button]@{ Handle = $handle }) }).RenderFrame()
        $handle.IsFocused
    }
    'handle-on-two-elements' = {
        $handle = [ElementHandle]::new()
        Error { Show { , [Row]::new([Container]@{ Handle = $handle }, [Container]@{ Handle = $handle }) } }
    }
    'handle-changes' = {
        $handle = [ElementHandle]::new()
        $width = [State[int]]::new(50)
        $log = [List[string]]::new()
        $handle.add_MetricsChanged({ param($metrics) $log.Add("$($metrics.IsMounted):$(N $metrics.BorderBox.Width)") })
        $window = Show { , ($width.Value -eq 0 ? [Text]::new('a') : [Container]@{ Handle = $handle; Width = $width.Value; Height = 5 }) }
        $window.RenderFrame()
        $width.Value = 70
        Frames $window 4
        $width.Value = 0
        Frames $window 2
        $log
    }
    'picture-size' = {
        $a, $b, $c = Handles 3
        $picture = Fill ([Color]::White) 40 20
        Boxes { Nest ([Column]@{ AlignItems = 'Start' }) ([Image]@{ Source = $picture; Handle = $a }) ([Image]@{ Source = $picture; Handle = $b; Width = 100 }) ([Image]@{ Source = $picture; Handle = $c; PixelsPerUnit = 2 }) } $a $b $c
    }
    'picture-fit' = {
        $fits = foreach ($fit in 'Fill', 'Contain', 'Cover', 'None') { (Colors { [Image]@{ Source = Fill $red 40 20; Fit = $fit; Width = 100; Height = 100 } } 50 50 50 5 5 50 5 5) -join ' ' }
        $fits -join ' | '
    }
    'picture-while-loading' = {
        $gate = [TaskCompletionSource[ImageSource]]::new()
        # Goo loads on another thread, where no script block can run, so the loader is a method of .NET.
        $source = [ImageSource]::FromAsync($gate.Task.WaitAsync)
        $window = Show { [Image]@{ Source = $source; Width = 50; Height = 50; Placeholder = [Text]::new('loading'); Fallback = [Text]::new('failed') } }
        $window.RenderFrame()
        Shown $window
        $gate.SetResult((Fill $red))
        $null = Wait $window { $null -eq $window.Find('Text') }
        Shown $window
        Pixel $window.Capture() 25 25
    }
    'picture-that-fails' = {
        $s = @{ Errors = 0 }
        $source = [ImageSource]::FromAsync([Task]::FromException[ImageSource]([IOException]::new('gone')).WaitAsync)
        $window = Show { [Image]@{ Source = $source; Width = 50; Height = 50; Fallback = [Text]::new('failed'); OnLoadFailed = { $s.Errors++ } } }
        $null = Wait $window { $s.Errors -and $window.Find('Text') }
        (Shown $window), $s.Errors
    }
    'picture-reads-and-writes' = {
        $picture = Fill ([Color]::Rgba(200, 100, 50, 255)) 8 4
        $copy = [ImageSource]::FromBytes($picture.EncodePng())
        $pixels = [byte[]]::new(8 * 4 * 4)
        $copy.CopyPixels($pixels)
        $crop, $small = $copy.Crop(1, 1, 3, 2), $copy.Resize(4, 2)
        $copy.Width, $copy.Height
        $pixels[0..3]
        $crop.Width, $crop.Height, $small.Width, $small.Height, (Error { $copy.Crop(5, 0, 5, 1) })
    }
    'picture-from-bad-bytes' = {
        $bytes = [byte[]](1, 2, 3)
        ($null -eq [ImageSource]::TryDecode($bytes)), ((Error { [ImageSource]::FromBytes($bytes) }) -ne 'None'), (Error { [ImageSource]::new(2, 2, $bytes) })
    }
    'picture-limits' = { Error { [ImageSource]::FromBytes((Fill ([Color]::White) 64 64).EncodePng(), [ImageDecodeOptions]@{ MaxPixelsPerSide = 32 }) } }
    'picture-thumbnail' = {
        $small = [ImageSource]::FromBytes((Fill ([Color]::White) 64 32).EncodePng(), [ImageDecodeOptions]::Thumbnail(16, 16))
        $small.Width, $small.Height
    }
    'picture-dispose' = {
        $picture = Fill ([Color]::White)
        $picture.Dispose()
        $picture.Dispose()
        $picture.IsDisposed, (Error { $picture.EncodePng() })
    }
    'picture-that-changes' = {
        $source = [DynamicImageSource]::new()
        $window = Show { [Image]@{ Source = $source; Width = 50; Height = 50 } }
        $source.HasImage
        foreach ($pixel in [byte[]](255, 0, 0, 255), [byte[]](0, 255, 0, 255)) {
            $null = $source.Publish(1, 1, $pixel)
            $window.RenderFrame()
            Pixel $window.Capture() 25 25
        }
        $source.Clear()
        $source.HasImage
    }
    'picture-as-a-background' = { Colors { , [Container]@{ Width = 50; Height = 50; BackgroundColor = $blue; BackgroundImageSource = Fill $red 40 20; BackgroundImageFit = 'Contain' } } 25 25 25 2 }
    'svg-size-and-colors' = {
        $svg = [SvgSource]::Parse('<svg viewBox="0 0 40 20"><rect width="20" height="20" fill="#ff0000"/><circle cx="30" cy="10" r="9" fill="currentColor"/></svg>')
        $box = [ElementHandle]::new()
        $picture = Colors { Nest ([Container]@{ AlignItems = 'Start' }) ([Svg]@{ Source = $svg; Handle = $box; Width = 80; Color = $green }) } 10 10 60 20 41 1
        N $svg.ViewBoxWidth $svg.ViewBoxHeight
        Box $box
        $picture
    }
    'svg-transform-of-the-root' = {
        $svg = [SvgSource]::Parse('<svg viewBox="0 0 100 100" transform="translate(30 0)"><rect x="10" y="10" width="20" height="20" fill="black"/></svg>')
        Colors { [Svg]@{ Source = $svg; Width = 100; Height = 100 } } 20 20 50 20
    }
    'svg-bad-text' = {
        Error { [SvgSource]::Parse('<svg') }
        Error { [SvgSource]::Parse('') }
    }
    'text-spans-and-content' = {
        $text = [Text]::new([TextSpan]::new('a', [Style]@{ FontWeight = 700 }), 'b')
        $text.Content, $text.StyleRanges.Count
        $text.Content = 'new'
        $text.Content, $text.StyleRanges.Count
    }
    'disabled-reaches-the-children' = {
        $s = @{ Clicks = 0 }
        $window = Show { Nest ([Container]@{ Disabled = $true }) ([Button]@{ OnClick = { $s.Clicks++ }; Width = 50; Height = 50 }) }
        Click $window 20 20
        $s.Clicks, $window.Find('Button').Disabled
    }
    'hidden-elements-take-no-input' = {
        $s = @{ Clicks = 0 }
        $window = Show { , [Button]@{ OnClick = { $s.Clicks++ }; Width = 50; Height = 50; Visibility = 'Hidden' } }
        Click $window 20 20
        $s.Clicks, ($null -eq $window.Find('Button'))
    }
    'button-without-a-handler' = {
        $window = Show { , [Button]::new([Text]::new('a')) }
        $window.Click('Button')
        $window.Find('Button').Name
    }
    'deep-tree' = {
        $box = [ElementHandle]::new()
        Boxes {
            $inner = [Container]@{ Handle = $box; Width = 5; Height = 5 }
            foreach ($level in 1..50) { $inner = [Container]::new($inner) }
            , $inner
        } $box
    }
}

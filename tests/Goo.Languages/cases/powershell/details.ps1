using namespace System
using namespace System.Collections.Generic
using namespace System.IO
using namespace System.Text
using namespace System.Threading.Tasks
using namespace Goo
using namespace Goo.Embedding

# What events, models and options carry, and calls that no other file makes.

class Watcher : Goo.VirtualSource {
    [List[string]] $Log

    Watcher([List[string]] $log) { $this.Log = $log }

    [VirtualState] State([VirtualState] $current) { return $current ?? [WatcherRows]::new($this.Log) }
}

class WatcherRows : Goo.VirtualState {
    [List[string]] $Log

    WatcherRows([List[string]] $log) { $this.Log = $log }

    [bool] NeedsRealize([VirtualViewport] $viewport) { return $this.Log.Count -lt 3 }

    [void] Realize([VirtualViewport] $viewport, [VirtualOutput] $output) {
        $seen = $viewport.Size.Width, $viewport.Size.Height, $viewport.PixelScale, $viewport.ScrollOffset.Y, $viewport.RowGap, $viewport.ColumnGap,
            $viewport.Direction, $viewport.Wrap, $viewport.ChildCount, $viewport.FocusedChild, ($null -eq $viewport.VisibleAnchor)
        $this.Log.Add((Join @seen))
        $output.ContentSize = [LayoutSize]::new(100, 50)
        $output.ItemCount = 1
        $output.Add([VirtualItem]::new('row', 0, 0, 0, [Text]::new('row'), 100, 50))
    }

    [Nullable[Point]] OffsetOf([VirtualViewport] $viewport, [string] $key) { return $null }
    [Nullable[ElementRect]] BoundsOf([VirtualViewport] $viewport, [string] $key) { return $null }
}

class Caller : Goo.Cell {
    [Blob] Build() { return [Container]::new() }
    [void] One([Action[string]] $action, [string] $value) { $this.Dispatch($action, $value) }
    [void] Two([Action[string, int]] $action, [string] $first, [int] $second) { $this.Dispatch($action, $first, $second) }
    [void] Later([Func[Task]] $action) { $this.DispatchAsync($action) }
    [void] Later([Func[string, Task]] $action, [string] $value) { $this.DispatchAsync($action, $value) }
}

# Builds again only for an even number.
class Even : Goo.Cell[int] {
    [bool] ShouldRebuild([int] $previous, [int] $next) { return $next % 2 -eq 0 }
    [Blob] Build() { return [Text]::new($this.get_Props()) }
}

class Named : Goo.Cell {
    static [int] $Count

    [void] Mounted() { [Named]::Count++ }
    [Blob] Build() { return [Container]::new() }
}

$assets = "$PSScriptRoot/../../../Goo.Tests/Assets"

function At($pointToPrint) { (N $pointToPrint.X $pointToPrint.Y) -join ',' }

# What moves when a change of all properties names only one of them.
function Only($onlyName) {
    $box = [ElementHandle]::new()
    $s = @{ Big = $false }
    $onlyPage = [Page]::new({
        $values = $s.Big ? @{ Width = 200; Height = 200; Left = 100; Top = 100; Padding = 40 } : @{ Width = 100; Height = 100; Left = 0; Top = 0; Padding = 0 }
        Nest ([Container]@{ Width = 400; Height = 300 }) `
            ([Container]($values + @{ Handle = $box; Position = 'Absolute'; TransitionDuration = [TimeSpan]::FromSeconds(1); TransitionProperties = [TransitionProperty[]] $onlyName }))
    })
    $onlyWindow = Show $onlyPage
    $s.Big = $true
    $onlyPage.Redraw()
    Frames $onlyWindow 30
    $part = { param($value, $from, $to) $value -eq $to ? '' : $value -eq $from ? '?' : '~' }
    $outer = $box.BorderBox
    "${onlyName}:$(& $part $outer.X 0 100)x$(& $part $outer.Y 0 100)y$(& $part $outer.Width 100 200)w$(& $part $outer.Height 100 200)h$(& $part ($box.ContentBox.X - $outer.X) 0 40)p"
}

# The last report of a gesture after some moves, each with a finger and its place.
function LastReport($reported, $fingerMoves) {
    $log = [List[string]]::new()
    $window = Show { , [Container]::new([Container]@{ MarginStart = 50; Width = 200; Height = 200; Gestures = [GestureRecognizer[]] $reported }) }
    foreach ($finger in $fingerMoves | ForEach-Object { $_[0] } | Select-Object -Unique) {
        Touch $window $finger (100 * $finger) 100
        $window.RenderFrame()
    }
    foreach ($move in $fingerMoves) {
        TouchMove $window $move[0] $move[1] 100
        $window.RenderFrame()
    }
    $log[-1]
    # The gesture reports once more when its window closes, and then the list must still be there.
    CloseAll
}

[ordered]@{
    'each-cursor-reaches-the-window' = {
        foreach ($cursor in [Enum]::GetValues([Cursor])) {
            $window = OpenPlatform { , [Container]@{ Width = 50; Height = 50; Cursor = $cursor } }
            $window.Input.PointerMove(1, 'Mouse', 10, 10, [KeyModifiers]::None, 0)
            $window.Pump()
            if ($window.Pointer -eq $cursor) { $cursor }
        }
    }
    'only-the-named-property-changes-over-time' = { foreach ($name in 'All', 'Left', 'Top', 'Width', 'Height', 'Padding', 'PaddingLeft', 'Opacity') { Only $name } }
    'each-action-reaches-the-page' = {
        $seen = [List[AccessibilityAction]]::new()
        $all = [Enum]::GetValues([AccessibilityAction])
        $window = Show { , [Container]@{ AccessibilityRole = 'Slider'; Accessibility = [Accessibility]@{ Actions = $all; OnAction = { param($request) $seen.Add($request.Action); $true } } } }
        $node = $window.Find('Slider')
        foreach ($action in $all) {
            $request = switch ($action) {
                'SetValue' { [AccessibilityActionRequest]::SetValue('a') }
                'SetSelection' { [AccessibilityActionRequest]::SetSelection(0, 1) }
                'Scroll' { [AccessibilityActionRequest]::Scroll(1, 2) }
                default { [AccessibilityActionRequest]::new($action) }
            }
            $null = $window.PerformAccessibilityAction($node.Id, $request)
        }
        $node.Actions.Count
        $seen
    }
    'reader-links' = {
        $handle = [ElementHandle]::new()
        $one = [ElementHandle[]] $handle
        $relationships = [AccessibilityRelationships]@{ Controls = $one; Owns = $one; FlowTo = $one; ErrorMessage = $one; ActiveDescendant = $handle }
        $window = Show {
            , [Column]::new(
                [Text]@{ Content = 'a'; Handle = $handle },
                [Container]@{ AccessibilityRole = 'Dialog'; Accessibility = [Accessibility]@{ Modal = $false; MultiSelectable = $true; Relationships = $relationships } })
        }
        $id, $node = $window.Find('Text').Id, $window.Find('Dialog')
        foreach ($name in 'Controls', 'Owns', 'FlowTo', 'ErrorMessage') { $node.Relationships.$name.Count -eq 1 -and $node.Relationships.$name[0] -eq $id }
        ($node.Relationships.ActiveDescendant -eq $id), $node.Modal, $node.MultiSelectable
    }
    'accessibility-defaults' = {
        $a = [Accessibility]::new()
        $a.Role
        foreach ($name in 'Checked', 'Selected', 'Expanded', 'Required', 'Invalid', 'Busy', 'Level', 'PositionInSet', 'SizeOfSet', 'RowIndex', 'ColumnIndex', 'RowCount', 'ColumnCount', 'Orientation', 'HasPopup') { $null -eq $a.$name }
        $a.Live, ($null -eq $a.Atomic), $a.Hidden, $a.Actions.Count, ($null -eq $a.OnAction)
    }
    'drag-carries' = {
        $log = [List[string]]::new()
        $source = [DragSource]::new(
            { param($e) $log.Add("start:$(At $e.Position):$(At $e.WindowPosition):$($e.Device):$($e.IsPointer)"); [DragData]::new('item', 'Move') },
            { param($e) $log.Add("end:$($e.Kind):$($e.Effect):$($e.SourceRemovalRequired)") })
        $target = [DropTarget]::new({ param($e) $e.AllowedEffects }, {
            param($e)
            if ($e.Kind -in 'Enter', 'Drop') { $log.Add("$($e.Kind):$(At $e.Position):$(At $e.WindowPosition):$($e.AllowedEffects):$($e.Effect):$($e.IsPointer):$($e.Device):$($e.IsPreview):$($e.Data.AllowedEffects)") }
        }, $true)
        $target.Formats = [string[]] 'text/custom'
        $window = Show { , [Row]::new([Container]@{ Width = 100; Height = 100; DragSource = $source }, [Container]@{ Width = 100; Height = 100; DropTarget = $target }) }
        Down $window 10 10
        MoveTo $window 50 10
        MoveTo $window 150 20
        MoveTo $window 160 20
        Up $window 160 20
        $log
    }
    'pointer-drag-carries' = {
        $log = [List[string]]::new()
        $drag = {
            param($e)
            $log.Add("$($e.Phase):$(At $e.Position):$(At $e.WindowPosition):$($e.Device):$($e.PointerId):$($e.IsOverTarget)")
            $e.PreventDefault()
            $e.StopPropagation()
        }
        $window = Show { Nest ([Container]@{ OnPointerDrag = { $log.Add('parent') } }) ([Container]@{ MarginStart = 100; Width = 100; Height = 100; OnPointerDrag = $drag }) }
        Down $window 110 10
        MoveTo $window 150 10
        MoveTo $window 350 10
        Up $window 350 10
        $log
    }
    'pointer-carries' = {
        $log = [List[string]]::new()
        $window = Show {
            , [Container]@{
                Width = 100; Height = 100; OnPointerDown = { param($e) $e.Capture(); $e.ReleaseCapture() }
                OnPointerMove = { param($e) $log.Add("$(At $e.Delta):$($e.Buttons):$($e.IsPrimary):$($e.Pressure):$($e.Modifiers -eq [KeyModifiers]::Shift)") }
            }
        }
        $window.Input.PointerMove(1, 'Pen', 10, 10, [KeyModifiers]::Shift, 0.5)
        $window.Input.PointerMove(1, 'Pen', 15, 12, [KeyModifiers]::Shift, 0.5)
        $window.RenderFrame()
        Down $window 15 12
        MoveTo $window 300 12
        $log
    }
    'wheel-carries' = {
        $log = [List[string]]::new()
        $wheel = { param($e) $log.Add("$(At $e.Position) $(At $e.WindowPosition) $(At $e.Delta) $($e.Modifiers -eq [KeyModifiers]::Ctrl)"); $e.StopPropagation() }
        $window = Show { Nest ([Container]@{ OnWheel = { $log.Add('parent') } }) ([Container]@{ MarginStart = 50; Width = 100; Height = 100; OnWheel = $wheel }) }
        $window.Input.PointerWheel(60, 10, 0, -2, [KeyModifiers]::Ctrl)
        $window.RenderFrame()
        $log
    }
    'key-stops-before-the-parent' = {
        $log = [List[string]]::new()
        $key = {
            param($e)
            $log.Add('child')
            if ($e.Key -eq 'A') { $e.StopPropagation() }
            if ($e.Key -eq 'B') { $e.PreventDefault() }
            $false
        }
        $window = Show { Nest ([Container]@{ OnKeyDown = { $log.Add('parent'); $false } }) ([Container]@{ Focusable = $true; AutoFocus = $true; OnKeyDown = $key }) }
        $window.RenderFrame()
        Press $window A
        Press $window B
        Press $window C
        $log
    }
    'gestures-carry' = {
        LastReport ([PanGesture]::new({ param($e) $log.Add("$($e.Phase):$(At $e.Position):$(At $e.WindowPosition):$(At $e.Delta)") })) ((1, 150), (1, 160))
        LastReport ([TransformGesture]::new({ param($e) $log.Add("$($e.Phase):$(At $e.Center):$(At $e.WindowCenter):$(At $e.Translation)") })) ((1, 60), (2, 240))
    }
    'gesture-made-in-build' = {
        $log = [List[string]]::new()
        $window = Show { , [Container]@{ Width = 200; Height = 200; Gestures = [GestureRecognizer[]] [PanGesture]::new({ param($e) $log.Add("$($e.Phase):$($e.Reason)") }) } }
        Touch $window 1 10 10
        foreach ($x in 60, 100, 140) {
            TouchMove $window 1 $x 10
            $window.RenderFrame()
        }
        TouchEnd $window 1 140 10
        $log
    }
    'event-models' = {
        $back = [BackGestureProgress]::new(0.5, 'Left', 1, 2)
        $pan = [PanGestureEvent]::new('Changed', [Point]::new(1, 2), [Point]::new(3, 4), [Point]::new(5, 6), [Point]::new(7, 8), 'None')
        $press = [PressGestureEvent]::new('Started', [Point]::new(1, 2), [Point]::new(3, 4), 'FocusLost')
        $tap = [TapGestureEvent]::new([Point]::new(1, 2), [Point]::new(3, 4))
        $candidates = [TextCandidateEvent]::new([string[]]('a', 'b'), 1, $true)
        $composition = [TextCompositionEvent]::new('abc', 1, 2)
        $back.Progress, $back.Edge, $back.TouchX, $back.TouchY, (At $pan.Delta), (At $pan.Translation), $pan.Reason, $press.Reason, (At $press.WindowPosition), (At $tap.Position), (At $tap.WindowPosition)
        $candidates.Candidates.Count, $candidates.SelectedCandidate, $candidates.Horizontal, $composition.Text, $composition.SelectionStart, $composition.SelectionLength
    }
    'focus-order-by-hand' = {
        $one, $two, $three = Handles 3
        $window = Show {
            , [Column]::new(
                [Button]@{ Handle = $one; Height = 20; FocusNavigation = [FocusNavigation]@{ Directional = $true; Down = $three } },
                [Button]@{ Handle = $two; Height = 20 },
                [Button]@{ Handle = $three; Height = 20; FocusNavigation = [FocusNavigation]@{ Directional = $true; Up = $one; Left = $two; Right = $two } })
        }
        $null = $one.Focus()
        $window.RenderFrame()
        foreach ($key in 'Down', 'Left', 'Down', 'Up') {
            Press $window $key
            $one.IsFocused ? 'one' : $two.IsFocused ? 'two' : $three.IsFocused ? 'three' : 'none'
        }
    }
    'focus-scope-by-code' = {
        $outside, $box, $inside = Handles 3
        $window = Show { , [Column]::new([Button]@{ Handle = $outside; Height = 20 }, (Nest ([Container]@{ Handle = $box; Focusable = $true }) ([Button]@{ Height = 20 }) ([Button]@{ Handle = $inside; Height = 20 }))) }
        $null = $outside.Focus()
        $window.RenderFrame()
        $scope = $box.FocusScope([FocusScopeOptions]::new($true, $true, $inside))
        Frames $window 2
        $scope.IsActive, ($scope.Order -gt 0), $inside.IsFocused
        $scope.Close()
        Frames $window 2
        $scope.IsActive, $outside.IsFocused
    }
    'list-source-sees-the-list' = {
        $log = [List[string]]::new()
        $window = Show {
            $list = [Virtual]::new([Watcher]::new($log))
            $list.Width, $list.Height, $list.RowGap, $list.ColumnGap, $list.FlexDirection, $list.FlexWrap = 100, 100, 3, 4, 'Column', 'NoWrap'
            $list
        }
        Frames $window 2
        $log[-1]
    }
    'alignment-in-each-box' = {
        $values, $row = @{ Width = 100; Height = 50; JustifyContent = 'End'; AlignItems = 'Center' }, @{ FlexDirection = 'Row' }
        foreach ($make in { , [Row] $values }, { , [Column] $values }, { , [Button]($values + $row) }, { , [Portal]($values + $row + @{ Position = 'Absolute'; Left = 0; Top = 0 }) }) {
            $handle = [ElementHandle]::new()
            Boxes { Nest ([Container]@{ AlignItems = 'Start' }) (Nest (& $make) ([Container]@{ Handle = $handle; Width = 10; Height = 10 })) } $handle
        }
    }
    'layout-and-wrap-in-each-box' = {
        $wrap, $row, $absolute = @{ Width = 20; FlexWrap = 'Wrap'; RowGap = 5; ColumnGap = 1 }, @{ FlexDirection = 'Row' }, @{ Position = 'Absolute' }
        $overlay = @{ Width = 20; Layout = [Overlay]::new('End') }
        $boxes = { , [Row] $wrap }, { , [Button]($wrap + $row) }, { , [Portal]($wrap + $row + $absolute) }, { , [Row] $overlay }, { , [Column] $overlay }, { , [Button] $overlay }, { , [Portal]($overlay + $absolute) }
        foreach ($make in $boxes) {
            $handle = [ElementHandle]::new()
            Boxes { Nest ([Container]@{ AlignItems = 'Start' }) (Nest (& $make) ([Container]@{ Width = 15; Height = 10 }) ([Container]@{ Handle = $handle; Width = 15; Height = 10 })) } $handle
        }
    }
    'scrollbar-values' = {
        $bar = [Scrollbar]@{
            Visibility = 'Always'; Thickness = 1; ThumbThickness = 2; Radius = 3; Inset = 4; HitThickness = 5; MinThumbLength = 6; ThumbColor = $red; ThumbHoverColor = $blue; ThumbActiveColor = $blue
            TrackColor = $red; TrackHoverColor = $blue; HideDelay = [TimeSpan]::FromSeconds(7); FadeDuration = [TimeSpan]::FromSeconds(8); ReserveSpace = $true
        }
        $next = [Scrollbar]::new($bar)
        $next.Thickness = 9
        $next.Visibility, $next.Thickness, $next.ThumbThickness, $next.Radius, $next.Inset, $next.HitThickness, $next.MinThumbLength, ($next.ThumbColor -eq $red), ($next.ThumbHoverColor -eq $blue), ($next.ThumbActiveColor -eq $blue)
        ($next.TrackColor -eq $red), ($next.TrackHoverColor -eq $blue), $next.HideDelay, $next.FadeDuration, $next.ReserveSpace
    }
    'theme-values' = {
        $a, $b, $dark = [Style]::new(), [Style]::new(), [Theme]::new()
        $values = [ordered]@{
            Container = $a; Button = $b; Text = $a; TextEntry = $b; TextEditor = $a; Shape = $b; Svg = $a; Image = $b; Virtual = $a; Portal = $b; GpuSurface = $a; Dark = $dark; HighContrast = $dark
        }
        $theme = [Theme] $values
        $theme.Fonts, $theme.Backdrop, $theme.BackdropFallbackColor, $theme.ContentUnderTitlebar = [FontSource[]] [FontSource]::FromPath('Test', "$assets/VendSans-VariableFont_wght.ttf"), 'Mica', $red, $true
        $null = $theme.SetClass('x', $a)
        foreach ($name in $values.Keys) { $theme.$name -eq $values[$name] }
        $theme.Fonts[0].Family, $theme.Backdrop, ($theme.BackdropFallbackColor -eq $red), $theme.ContentUnderTitlebar, ($theme.Classes['x'] -eq $a), (([Theme]@{ BasedOn = $theme }).BasedOn -eq $theme)
    }
    'theme-change-with-an-overlay' = {
        $log = [List[string]]::new()
        $window = Show { , [Container]@{ Flex = 1 } }
        $window.Window.Theme = [Theme]@{ Container = [Style]@{ BackgroundColor = [Color]::Black } }
        $window.RenderFrame()
        $window.Window.SetTheme([Theme]@{ Container = [Style]@{ BackgroundColor = [Color]::White } }, [Motion]::Tween([TimeSpan]::FromSeconds(1)), {
            param($frame)
            $log.Add("$($frame.Progress -lt 1):$(N $frame.Size.Width):$($frame.Outgoing.Width)")
            [Image]@{ Source = $frame.Outgoing; Width = 200; Height = 300 }
        })
        Frames $window 90
        ($log.Count -gt 0), $log[0], (Pixel $window.Capture() 5 5)
    }
    'picture-files' = {
        $size = { param($source) "$($source.Width)x$($source.Height)" }
        $stream = [File]::OpenRead("$assets/local-rgba.png")
        $saved = [MemoryStream]::new()
        (Fill $red 3 2).SavePng($saved)
        $saved.Position = 0
        $pixels = [byte[]]::new(4)
        [ImageSource]::new(1, 1, [byte[]](128, 0, 0, 128)).CopyStraightPixels($pixels)
        foreach ($name in 'local-rgba.png', 'local-rgb.jpg', 'local-cmyk.jpg', 'local-lossy.webp', 'local-lossless-alpha.webp', 'local-transparent.gif', 'local-animated.gif', 'local-animated.webp') { & $size ([ImageSource]::FromFile("$assets/$name")) }
        & $size ([ImageSource]::FromStream($stream))
        & $size ([ImageSource]::TryDecode($saved))
        ($pixels -join ','), [ImageSource]::None.Width
        $stream.Dispose()
    }
    'picture-options' = {
        $options, $small, $full = [ImageDecodeOptions]::new(1, 2, 3, $false, $true), [ImageDecodeOptions]::Thumbnail(4, 5), [ImageDecodeOptions]::Default
        $options.MaxEncodedBytes, $options.MaxPixelsPerSide, $options.MaxDecodedBytes, $options.ColorManaged, $options.StrictColorProfile, $small.TargetWidth, $small.TargetHeight
        $full.MaxPixelsPerSide, $full.MaxDecodedBytes, $full.ColorManaged
        try { [ImageSource]::FromBytes((Fill $red 20 10).EncodePng(), [ImageDecodeOptions]@{ MaxPixelsPerSide = 5 }) }
        catch [ImageLimitException] { "$($_.Exception.Width)x$($_.Exception.Height)" }
    }
    'picture-element-values' = {
        $a, $b, $source = [Container]::new(), [Container]::new(), (Fill $red)
        [Action[Exception]] $failed = { }
        $e = [Image]@{ Source = $source; Fit = 'Cover'; Placeholder = $a; Fallback = $b; OnLoadFailed = $failed; KeepPreviousWhilePending = $true; PixelsPerUnit = 2 }
        $svg = [Svg]@{ Source = [SvgSource]::Parse('<svg viewBox="1 2 3 4"/>'); Fit = 'Fill'; Playing = $false }
        ($e.Source -eq $source), $e.Fit, [object]::ReferenceEquals($e.Placeholder, $a), [object]::ReferenceEquals($e.Fallback, $b), ($e.OnLoadFailed -eq $failed), $e.KeepPreviousWhilePending, $e.PixelsPerUnit
        $svg.Fit, $svg.Playing, $svg.Source.ViewBoxX, $svg.Source.ViewBoxY, $svg.Source.ViewBoxWidth, $svg.Source.ViewBoxHeight
    }
    'svg-from-a-stream' = { [SvgSource]::Load([MemoryStream]::new([Encoding]::UTF8.GetBytes('<svg viewBox="0 0 7 8"/>'))).ViewBoxHeight, (Error { [SvgSource]::Load('missing.svg') }) }
    'field-values' = {
        [Action[string]] $change = { }
        [Action[string]] $submit = { }
        $e = [TextEntry]::new('v', $change)
        $e.DefaultValue, $e.Placeholder, $e.ReadOnly, $e.Password, $e.InputOptions, $e.OnSubmit = [NullString]::Value, 'p', $true, $true, [TextInputOptions]::new('Email', 'Send'), $submit
        $e.SelectionColor = $e.CaretColor = $e.PlaceholderColor = $red
        $next = [TextEntry]@{ DefaultValue = 'd' }
        $e.Value, ($e.OnChange -eq $change), $e.Placeholder, $e.ReadOnly, $e.Password, $e.InputOptions.Purpose, $e.InputOptions.EnterAction, ($e.OnSubmit -eq $submit)
        ($e.SelectionColor -eq $red), ($e.CaretColor -eq $red), ($e.PlaceholderColor -eq $red), $next.DefaultValue, ($null -eq $next.Value)
    }
    'text-models' = {
        [Action] $click = { }
        $style = [Style]::new()
        $span = [TextSpan]::new('a', $style, $click)
        $range = [TextStyleRange]::new('k', 1, 2, $style)
        $command = [TextCommand]::new('MoveLeft', 't', $true, [TextPosition]::new(3, 'Upstream'))
        $composition = [TextComposition]::new([TextRange]::new(1, 2), 'ab', 1, 0)
        $ime = [TextIme]::new({ }, { }, { }, { })
        [TextSpan] $plain = 'b'
        $span.Text, ($span.Style -eq $style), ($span.OnClick -eq $click), ($null -eq $span.OnClickAsync), $plain.Text, $range.Key, $range.Range.Start, $range.Range.Length, ($range.Style -eq $style)
        $command.Kind, $command.Text, $command.ExtendSelection, $command.Position.Offset, $command.Position.Affinity
        $composition.Range.Length, $composition.Text, $composition.SelectionStart, $composition.SelectionLength
        $null -notin $ime.OnInput, $ime.OnComposition, $ime.OnCompositionCancel, $ime.OnCandidates
    }
    'snapshot-lines' = {
        $text = [TextDocument]::new("one`ntwo`r`nthree").Snapshot()
        $text.LineCount, $text.GetLineText(2), $text.GetLineRange(1).Start, $text.GetLineIndex(5), $text.GetText([TextRange]::new(4, 3)), $text.Length
    }
    'editor-command-from-the-system' = {
        $editor = [TextEditorController]::new('ab')
        $window = Show { [TextEditor]@{ Controller = $editor; AutoFocus = $true; Height = 50 } }
        $window.RenderFrame()
        $editor.Selection = [TextSelection]::new(1, 1)
        $platform = $window.Input
        $platform.add_EditorChanged({ })
        $null = $platform.SetComposition('xy', 1, 0)
        $window.RenderFrame()
        $editor.Composition.Text
        $null = $platform.FinishComposition()
        $window.RenderFrame()
        $editor.Document.GetText()
        $null = $platform.DeleteSurroundingText(1, 1)
        $window.RenderFrame()
        $editor.Document.GetText()
        $null = $platform.SetCompositionRange(0, 1)
        $window.RenderFrame()
        $editor.Composition.Range.Length
        $null = $platform.CancelComposition()
        $window.RenderFrame()
        $now = $platform.Editor
        $now.Text, $now.IsMultiline, $now.IsReadOnly, $now.IsPassword, ($now.CaretArea.Height -gt 0), ([PlatformInput]::For($window.Window) -eq $platform)
    }
    'layer-changes-text-and-styles' = {
        $document = [TextDocument]::new('one two')
        $layer = [TextPresentationLayer]::new($document)
        $change = $layer.ApplyTransaction([TextChange[]] [TextChange]::new([TextRange]::new(0, 3), 'three'), [TextStyleRange[]] [TextStyleRange]::new([TextRange]::new(0, 5), [Style]@{ Color = $red }, 'a'))
        $document.GetText(), $change.Changes.Count, ($change.AfterVersion -gt $change.BeforeVersion), $layer.GetStyles()[0].Range.Length
    }
    'own-value-to-animate' = {
        $both = [MotionVelocity]::Components(1, 2) + [MotionVelocity]::Components(3, 4)
        $converter = [MotionConverter[Point]]::new(2, { param($point, $to) $to[0], $to[1] = $point.X, $point.Y }, { param($from) [Point]::new($from[0], $from[1]) })
        $numbers = [double[]]::new(2)
        $converter.Read([Point]::new(5, 6), $numbers)
        $both.Count, $both[0], $both[1], [MotionVelocity]::Uniform(7).Value, $converter.Dimensions, $numbers[1], (At $converter.Write([double[]](8, 9)))
    }
    'motion-defaults' = {
        $page = [Page]::new()
        $window = Show $page
        $old = [Motion]::Default
        try {
            [Motion]::Default = [Motion]::Tween([TimeSpan]::FromSeconds(1))
            $anim = $page.Move(0.0)
            $anim.To(100)
            Frames $window 31
            [Motion]::TimeScale, ($anim.Value -gt 40 -and $anim.Value -lt 60)
            $anim.To(0, [MotionVelocity]::Uniform(0))
            $anim.Play(10, 20)
            Frames $window 90
            $anim.Value
        }
        finally { [Motion]::Default = $old }
    }
    'layout-change-values' = {
        $spring = [Motion]::Tween([TimeSpan]::FromSeconds(2))
        $one = [LayoutTransition]::new([TimeSpan]::FromSeconds(1), 'EaseIn')
        $one.Duration, $one.Easing, ($null -eq $one.SimulationFactory), ([LayoutTransition]::new($spring).SimulationFactory -eq $spring)
    }
    'message-box-and-notification-models' = {
        $box = [MessageBoxOptions]@{ Title = 't'; Message = 'm'; Icon = 'Warning'; Buttons = [MessageBoxButton[]] [MessageBoxButton]::new(3, 'Save', $true, $false) }
        $note = [Notification]::new('id', 'title', 'body', 'data', $true)
        $options = [NotificationOptions]::new('scheme', 'channel', 'name', 'icon')
        $tray = [TrayOptions]::new((Fill $red), 'tip', [MenuItem[]] [MenuItem]::new('a', 'A'))
        $file = [FileDialogOptions]::new('title', '/tmp', $true, [FileDialogFilter[]] [FileDialogFilter]::new('Text', 'txt'), 'name')
        $box.Title, $box.Message, $box.Icon, $box.Buttons[0].Id, $box.Buttons[0].Text, $box.Buttons[0].Default, $box.Buttons[0].Cancel
        $note.Id, $note.Title, $note.Body, $note.Payload, $note.Silent, $options.ActivationScheme, $options.ChannelId, $options.ChannelName, $options.SmallIconResource
        $tray.Icons.Count, $tray.Tooltip, $tray.Menu.Count, $file.Title, $file.InitialPath, $file.Multiple, $file.Filters[0].Name, $file.SuggestedName
    }
    'activation-model' = {
        $a = [ApplicationActivation]@{
            Kind = 'OpenUri'; IsInitial = $true; Target = 'app:page'; Arguments = [string[]] 'a'; Documents = [Uri[]] 'file:///a'; WorkingDirectory = '/'; NotificationId = 'n'; ActionId = 'x'; Payload = 'p'
        }
        $a.Kind, $a.IsInitial, $a.Target, $a.Arguments.Count, $a.Documents.Count, $a.WorkingDirectory, $a.NotificationId, $a.ActionId, $a.Payload
    }
    'window-numbers' = {
        $m = (Show ([Page]::new()) 200 100 2).Window.Metrics
        $m.NativeWidth, $m.NativeHeight, $m.FramebufferWidth, $m.FramebufferHeight, $m.DisplayScaleX, $m.DisplayScaleY, $m.UiScale
    }
    'window-place-model' = {
        $p = [WindowPlacement]@{
            Fields = 'Position', 'NormalSize'; NormalBounds = [ElementRect]::new(1, 2, 3, 4); State = 'Maximized'; DisplayName = 'd'; DisplayBounds = [ElementRect]::new(0, 0, 5, 6); DisplayScale = 2
        }
        $p.Fields, $p.NormalBounds.Width, $p.State, $p.DisplayName, $p.DisplayBounds.Height, $p.DisplayScale
    }
    'window-picture' = {
        $window = Show { , [Container]@{ Flex = 1; BackgroundColor = $red } } 20 10
        $task = $window.Window.CaptureAsync()
        $null = Wait $window { $task.IsCompleted }
        $saved = [MemoryStream]::new()
        $task.Result.SavePng($saved)
        $task.Result.Width, $task.Result.Height, (Pixel $task.Result 5 5), ($saved.Length -gt 50)
    }
    'offscreen-options' = {
        $o = [OffscreenRenderOptions]::new([LayoutSize]::new(20, 10), 2)
        $o.Background, $o.MaxBytes, $o.Settle = $red, 5000, $true
        $p = [OffscreenRenderOptions]::FromPixels(30, 40)
        (N $o.Size.Width), $o.PixelWidth, $o.PixelHeight, ($o.Background -eq $red), $o.MaxBytes, $o.Settle, $p.PixelWidth, $p.PixelHeight
    }
    'input-options-of-the-window' = {
        $window = Show { [TextEntry]@{ AutoFocus = $true; DefaultValue = 'one two' } }
        $window.RenderFrame()
        $controls = $window.Window.Input
        $controls.SmoothScrolling, $controls.WheelScrollScale, $controls.DragStartDistance = $false, 2, 9
        $null = $controls.SetSelection(4, 7)
        $text = $controls.SelectedText
        $null = $controls.SetSelection([TextSelection]::new(0, 3))
        $controls.SmoothScrolling, $controls.WheelScrollScale, $controls.DragStartDistance, $controls.DirectionalFocus, $text, $controls.SelectedText
    }
    'back-with-progress' = {
        $s = @{ Log = '' }
        $native = (Show ([Page]::new())).Window
        $handler = [NavigationHandler]@{ CanGoBack = { $true }; OnBack = { $s.Log += 'back ' }; CanGoForward = { $false }; OnForward = { $s.Log += 'forward ' }; OnBackProgress = { }; OnBackCancelled = { } }
        $registration = $native.RegisterNavigation($handler)
        $went = Join $native.CanNavigateBack $native.CanNavigateForward $native.TryNavigateBack() $native.TryNavigateForward()
        $registration.Dispose()
        "$($s.Log)$went", $native.CanNavigateBack
    }
    'callbacks-with-values' = {
        $s = @{ Log = '' }
        $page = [Caller]::new()
        $null = Show $page
        $page.One({ param($value) $s.Log += $value }, 'a')
        $page.Two({ param($x, $y) $s.Log += "$x$y" }, 'b', 1)
        $page.Later({ $s.Log += 'c'; [Task]::CompletedTask })
        $page.Later({ param($value) $s.Log += $value; [Task]::CompletedTask }, 'd')
        $s.Log
    }
    'own-rule-for-a-rebuild' = {
        $s = @{ Value = 1 }
        $page = [Page]::new({ [Cell]::Mount[int, Even]($s.Value) })
        $window = Show $page
        Shown $window
        foreach ($next in 3, 4) {
            $s.Value = $next
            $page.Redraw()
            $window.RenderFrame()
            Shown $window
        }
    }
    'context-of-a-given-window' = {
        $context = [Context[string]]::new('none')
        $window = Show { [Text]::new($context.ReadOrDefault()) }
        $native = $window.Window
        $context.ReadOrDefault($native), $context.HasValue($native)
        $context.Set($native, 'set')
        $window.RenderFrame()
        $context.Read($native), (Shown $window), $context.Clear($native), $context.HasValue($native)
    }
    'draw-many-at-once' = {
        Colors {
            $shape = [Shape]::new([Action[Painter, LayoutSize]] {
                param($p)
                $p.FillRects([ElementRect[]]([ElementRect]::new(0, 0, 10, 10), [ElementRect]::new(20, 0, 10, 10)), $red)
                $p.FillCircles([Point[]]([Point]::new(45, 5), [Point]::new(65, 5)), 5, $blue)
                $p.Fill = $red
                $p.Capsule([ElementRect]::new(80, 0, 20, 10))
                $p.FillRule = 'EvenOdd'
            })
            $shape.Width, $shape.Height = 100, 100
            $shape
        } 5 5 15 5 25 5 45 5 65 5 90 5 81 1
    }
    'mounts-with-a-key' = {
        [Named]::Count = 0
        $null = Show { , [Column]::new([Cell]::Mount[Named]('a'), [Cell]::Mount[Named]({ [Named]::new() }, 'b')) }
        [Named]::Count
    }
    'handle-to-the-end-sideways' = {
        $box = [ElementHandle]::new()
        $window = Show { Nest ([Container]@{ Handle = $box; Width = 100; Height = 50; OverflowX = 'Scroll'; AlignItems = 'Start' }) ([Container]@{ Width = 500; Height = 10; FlexShrink = 0 }) }
        $box.IsAtEndX
        $null = $box.JumpTo(400)
        $window.RenderFrame()
        $box.IsAtEndX, $box.IsScrollSettling, (N $box.ScrollOffset.X)
    }
}

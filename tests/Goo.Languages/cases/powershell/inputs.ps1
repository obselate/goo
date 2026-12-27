using namespace System
using namespace System.Collections.Generic
using namespace Goo

# Records what each element gets. The script blocks see $log and $window.
function Log($loggedContent, $actions) {
    $log = [List[string]]::new()
    $window = Show $loggedContent
    $null = & $actions
    $log
}

function Pad($padValues) { , [Container](@{ Width = 200; Height = 200 } + $padValues) }

function Touch($touchWindow, $touchId, $atX, $atY) { $touchWindow.Input.PointerPress($touchId, 'Touch', $atX, $atY, 'Primary', [KeyModifiers]::None, 1) }

function TouchMove($touchWindow, $touchId, $atX, $atY) { $touchWindow.Input.PointerMove($touchId, 'Touch', $atX, $atY, [KeyModifiers]::None, 1) }

function TouchEnd($touchWindow, $touchId, $atX, $atY) { $touchWindow.Input.PointerRelease($touchId, 'Touch', $atX, $atY, 'Primary', [KeyModifiers]::None, 0) }

# Runs touches over a box with one gesture. The script block sees $window.
function Gesture($recognizer, $touches) {
    $window = Show { Pad @{ Gestures = [GestureRecognizer[]] $recognizer } }
    $null = & $touches
    $window.RenderFrame()
}

[ordered]@{
    'click-order' = {
        Log {
            Nest ([Container]@{ OnPointerDown = { $log.Add('parent-down') }; OnPointerUp = { $log.Add('parent-up') }; OnClick = { $log.Add('parent-click') } }) `
                ([Button]@{ OnClick = { $log.Add('click') }; Width = 50; Height = 50; OnPointerDown = { $log.Add('down') }; OnPointerUp = { $log.Add('up') } })
        } { Click $window 10 10 }
    }
    'click-outside-the-press' = {
        Log { , [Button]@{ OnClick = { $log.Add('click') }; Width = 50; Height = 50 } } {
            Down $window 10 10
            MoveTo $window 100 100
            Up $window 100 100
            Down $window 10 10
            Up $window 12 12
        }
    }
    'click-with-other-buttons' = {
        Log { , [Button]@{ OnClick = { $log.Add('click') }; Width = 50; Height = 50; OnPointerDown = { param($e) $log.Add("$($e.Button)/$($e.Buttons)") } } } {
            foreach ($button in 'Secondary', 'Middle', 'Back') {
                Down $window 10 10 -button $button
                Up $window 10 10 -button $button
            }
        }
    }
    'click-inside-a-link' = {
        Log { Nest ([Button]@{ OnClick = { $log.Add('outer') }; Width = 50; Height = 50 }) ([Button]@{ OnClick = { $log.Add('inner') }; Width = 20; Height = 20 }) } { Click $window 25 25; Click $window 45 45 }
    }
    'click-under-a-disabled-child' = {
        Log {
            Nest ([Container]@{ Width = 100; Height = 100; OnClick = { $log.Add('click') }; OnPointerDown = { param($e) $log.Add("down:$($e.IsFromInteractiveChild)") }; OnPointerEnter = { $log.Add('enter') } }) `
                ([Button]@{ OnClick = { $log.Add('child') }; Disabled = $true; Width = 50; Height = 50 })
        } { Click $window 10 10 }
    }
    'click-count' = { Log { Pad @{ OnPointerDown = { param($e) $log.Add($e.ClickCount) } } } { Click $window 10 10; Click $window 10 10; Click $window 10 10; Click $window 100 100 } }
    'prevent-the-click' = {
        Log {
            , [Container]::new(
                [Button]@{ OnClick = { $log.Add('click') }; Width = 50; Height = 50; OnPointerUp = { param($e) $e.PreventDefault() } },
                [Button]@{ OnClick = { $log.Add('click') }; Width = 50; Height = 50; OnPointerDown = { param($e) $e.PreventDefault() } })
        } { Click $window 10 10; Click $window 10 60 }
    }
    'stop-the-press' = {
        Log {
            Nest ([Container]@{ Width = 100; Height = 100; OnPointerDown = { $log.Add('parent') }; OnPointerDrag = { param($e) $log.Add("drag:$($e.Phase)") }; OnClick = { $log.Add('click') } }) `
                ([Container]@{ Width = 50; Height = 50; OnPointerDown = { param($e) $log.Add('child'); $e.StopPropagation() } })
        } {
            Click $window 10 10
            Down $window 10 10
            MoveTo $window 30 10
            Up $window 30 10
        }
    }
    'pointer-positions' = {
        $report = { param($e) $log.Add("$((N $e.Position.X $e.Position.Y) -join ',') $((N $e.WindowPosition.X $e.WindowPosition.Y) -join ',') $($e.Device) $($e.IsPrimary) $(N $e.Pressure)") }
        Log { Nest ([Container]@{ Padding = 20 }) ([Container]@{ Width = 50; Height = 50; OnPointerDown = $report }) } { Down $window 25 30 }
    }
    'pointer-in-a-turned-box' = {
        Log { , [Container]@{ Width = 100; Height = 50; Margin = 50; Transform = [Transform]::Rotation(90); OnPointerDown = { param($e) $log.Add((N $e.Position.X $e.Position.Y) -join ',') } } } {
            Down $window 100 30
            Up $window 100 30
            Down $window 55 75
        }
    }
    'pointer-enter-and-leave' = {
        Log {
            Nest ([Container]@{ Width = 100; Height = 100; OnPointerEnter = { $log.Add('+parent') }; OnPointerLeave = { $log.Add('-parent') }; OnPointerMove = { $log.Add('move') } }) `
                ([Container]@{ Width = 50; Height = 50; OnPointerEnter = { $log.Add('+child') }; OnPointerLeave = { $log.Add('-child') } })
        } { MoveTo $window 80 80; MoveTo $window 10 10; MoveTo $window 300 200 }
    }
    'pointer-capture' = {
        Log {
            , [Row]::new(
                (Pad @{ OnPointerDown = { param($e) $e.Capture() }; OnPointerMove = { param($e) $log.Add((N $e.Position.X)) }; OnPointerUp = { $log.Add('up') } }),
                (Pad @{ OnPointerMove = { $log.Add('other') } }))
        } {
            Down $window 10 10
            MoveTo $window 300 10
            Up $window 300 10
            MoveTo $window 310 10
        }
    }
    'pointer-cancel' = {
        Log { Pad @{ OnPointerDown = { $log.Add('down') }; OnPointerCancel = { $log.Add('cancel') }; OnClick = { $log.Add('click') } } } {
            Down $window 10 10 'Touch'
            $window.Input.PointerCancel(1, 'Touch')
            $window.RenderFrame()
            Up $window 10 10 'Touch'
        }
    }
    'pointer-hits-the-round-shape' = {
        Log { , [Container]@{ Width = 100; Height = 100; BorderRadius = 50; OnPointerDown = { $log.Add('hit') } } } { Down $window 3 3; Up $window 3 3; Down $window 50 50 }
    }
    'pointer-hits-the-top-element' = {
        Log {
            , [Container]::new(
                [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; ZIndex = 1; OnPointerDown = { $log.Add('top') } },
                [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; OnPointerDown = { $log.Add('below') } })
        } { Down $window 10 10 }
    }
    'pointer-outside-the-clip' = {
        Log { Nest ([Container]@{ Width = 50; Height = 50; Overflow = 'Hidden' }) ([Container]@{ Width = 100; Height = 100; FlexShrink = 0; OnPointerDown = { $log.Add('hit') } }) } { Down $window 70 10; Up $window 70 10; Down $window 10 10 }
    }
    'pointer-passes-a-plain-box' = {
        Log {
            , [Container]::new(
                [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; OnPointerDown = { $log.Add('below') } },
                [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; BackgroundColor = [Color]::Black })
        } { Down $window 10 10 }
    }
    'hit-test-self' = {
        Log {
            , [Container]::new(
                [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; OnPointerDown = { $log.Add('below') } },
                [Container]@{ Position = 'Absolute'; Width = 50; Height = 50; HitTestSelf = $true })
        } { Down $window 10 10 }
    }
    'wheel' = {
        Log {
            Nest ([Container]@{ OnWheel = { $log.Add('parent') } }) (Pad @{ OnWheel = { param($e) $log.Add("$([Math]::Sign($e.Delta.X)),$([Math]::Sign($e.Delta.Y)) $(N $e.Position.X)") } })
        } { Wheel $window 10 10 0 -1 }
    }
    'wheel-prevented' = {
        $box = [ElementHandle]::new()
        $window = Show { Nest ([Container]@{ Handle = $box; Width = 100; Height = 100; OverflowY = 'Scroll' }) ([Container]@{ Width = 100; Height = 500; FlexShrink = 0; OnWheel = { param($e) $e.PreventDefault() } }) }
        Wheel $window 10 10 0 -1
        N $box.ScrollOffset.Y
    }
    'drag' = {
        Log { Pad @{ OnPointerDrag = { param($e) $log.Add("$($e.Phase):$(N $e.Translation.X):$(N $e.Delta.X)") } } } {
            Down $window 10 10
            foreach ($x in 11, 30, 40) { MoveTo $window $x 10 }
            Up $window 40 10
        }
    }
    'drag-along-one-axis' = {
        Log { Pad @{ PointerDragAxis = 'Horizontal'; PointerDragThreshold = 10; OnPointerDrag = { param($e) $log.Add($e.Phase) } } } {
            Down $window 10 10
            foreach ($x in 10, 15, 30) { MoveTo $window $x 100 }
            Up $window 30 100
        }
    }
    'drag-prevents-the-click' = {
        Log { Pad @{ OnPointerDrag = { }; OnClick = { $log.Add('click') } } } {
            Down $window 10 10
            MoveTo $window 50 10
            Up $window 50 10
            Click $window 10 10
        }
    }
    'drag-canceled' = {
        Log { Pad @{ OnPointerDrag = { param($e) $log.Add("$($e.Phase):$($e.Reason)") } } } {
            Down $window 10 10
            MoveTo $window 50 10
            $window.Input.FocusLost()
            $window.RenderFrame()
        }
    }
    'drop' = {
        $both = [DragEffect]::Copy -bor [DragEffect]::Move
        $source = [DragSource]::new({ [DragData]::new('item', $both) }, { param($e) $log.Add("end:$($e.Kind):$($e.Effect)") })
        $target = [DropTarget]::new({ param($e) $e.Data.Value -eq 'item' ? 'Copy' : 'None' }, { param($e) if ($e.Kind -ne 'Move') { $log.Add("$($e.Kind):$(N $e.Position.X)") } })
        Log { , [Row]::new((Pad @{ DragSource = $source }), (Pad @{ DropTarget = $target })) } {
            Down $window 10 10
            foreach ($x in 100, 250, 260) { MoveTo $window $x 10 }
            Up $window 260 10
        }
    }
    'drop-both-effects' = {
        $both = [DragEffect]::Copy -bor [DragEffect]::Move
        $source = [DragSource]::new({ [DragData]::new('item', $both) }, { param($e) $log.Add($e.Effect) })
        Log { , [Row]::new((Pad @{ DragSource = $source }), (Pad @{ DropTarget = [DropTarget]::new({ $both }) })) } {
            Down $window 10 10
            foreach ($x in 100, 250) { MoveTo $window $x 10 }
            Up $window 250 10
        }
    }
    'drop-refused' = {
        $source = [DragSource]::new({ [DragData]::new('item', 'Move') }, { param($e) $log.Add("end:$($e.Kind)") })
        Log { , [Row]::new((Pad @{ DragSource = $source }), (Pad @{ DropTarget = [DropTarget]::new({ 'Copy' }, { $log.Add('changed') }) })) } {
            Down $window 10 10
            foreach ($x in 100, 250) { MoveTo $window $x 10 }
            Up $window 250 10
        }
    }
    'drop-on-the-parent' = {
        $target = {
            param($stops, $changed)
            Nest ([Container]@{ Width = 100; Height = 200; DropTarget = [DropTarget]::new({ 'Copy' }, $changed) }) ([Container]@{ Width = 50; Height = 50; DropTarget = [DropTarget]::new({ 'None' }, $null, $stops) })
        }
        Log {
            , [Row]::new(
                (Pad @{ DragSource = [DragSource]::new({ [DragData]::new('item', 'Copy') }) }),
                (& $target $false { param($e) if ($e.Kind -eq 'Drop') { $log.Add('parent:False') } }),
                (& $target $true { param($e) if ($e.Kind -eq 'Drop') { $log.Add('parent:True') } }))
        } {
            foreach ($x in 210, 310) {
                Down $window 10 10
                MoveTo $window 100 10
                MoveTo $window $x 10
                Up $window $x 10
            }
        }
    }
    'drop-with-the-keyboard' = {
        $from, $to = Handles 2
        $log = [List[string]]::new()
        $source = [DragSource]::new({ param($e) $log.Add("start:$($e.IsPointer)"); [DragData]::new('item', 'Copy') }, { param($e) $log.Add("end:$($e.Kind)") })
        $target = [DropTarget]::new({ 'Copy' }, { param($e) $log.Add($e.Kind) })
        $window = Show { , [Row]::new([Container]@{ Handle = $from; Width = 50; Height = 50; DragSource = $source }, [Container]@{ Handle = $to; Width = 50; Height = 50; DropTarget = $target }) }
        $window.Input.BeginDrag($from), $window.Input.UpdateDrag($to), $window.Input.DropDrag(), $window.Input.CancelDrag()
        $log
    }
    'drop-after-the-source-is-gone' = {
        $log = [List[string]]::new()
        $visible = [State[bool]]::new($true)
        $source = [DragSource]::new({ [DragData]::new('item', 'Copy') }, { param($e) $log.Add($e.Kind) })
        $window = Show { , [Container]::new(($visible.Value ? (Pad @{ DragSource = $source }) : [Text]::new('a'))) }
        Down $window 10 10
        MoveTo $window 100 10
        $visible.Value = $false
        Frames $window 2
        $log
    }
    'focus-order' = {
        $all = Handles 4
        $focused = { [array]::IndexOf($all.IsFocused, $true) }
        $window = Show { , [Column]::new([Button]@{ Handle = $all[0] }, [Button]@{ Handle = $all[1]; TabStop = $false }, [Button]@{ Handle = $all[2]; Disabled = $true }, [Container]@{ Handle = $all[3]; Focusable = $true }) }
        -join (1..3 | ForEach-Object { Press $window Tab; & $focused })
        Press $window Tab ([KeyModifiers]::Shift)
        & $focused
        $all[1].Focus(), $all[2].Focus()
    }
    'focus-events' = {
        $a, $b = Handles 2
        Log {
            Nest ([Container]@{ OnFocus = { $log.Add('+parent') }; OnBlur = { $log.Add('-parent') } }) `
                ([Button]@{ Handle = $a; OnFocus = { $log.Add('+a') }; OnBlur = { $log.Add('-a') } }) `
                ([Button]@{ Handle = $b; OnFocus = { param($e) $log.Add('+b'); $e.StopPropagation() } })
        } {
            $a.Focus()
            $window.RenderFrame()
            $b.Focus()
            $window.RenderFrame()
            $window.Window.Input.ClearFocus()
            $window.RenderFrame()
        }
    }
    'focus-is-visible-after-keys' = {
        $button = [ElementHandle]::new()
        $window = Show { , [Button]@{ Handle = $button; Width = 50; Height = 50 } }
        Click $window 10 10
        $button.IsFocused, $button.IsFocusVisible
        $null = $window.Window.Input.ClearFocus()
        Press $window Tab
        $button.IsFocused, $button.IsFocusVisible
    }
    'autofocus-runs-once' = {
        $box = [ElementHandle]::new()
        $page = [Page]::new({ , [Column]::new([Button]::new(), [Container]@{ Handle = $box; AutoFocus = $true }) })
        $window = Show $page
        $window.RenderFrame()
        $box.IsFocused
        $null = $window.Window.Input.ClearFocus()
        $page.Redraw()
        Frames $window 2
        $box.IsFocused
    }
    'focus-returns-with-the-window' = {
        $button = [ElementHandle]::new()
        $window = Show { , [Row]::new([Button]::new(), [Button]@{ Handle = $button }) }
        $null = $button.Focus()
        $window.RenderFrame()
        $window.SetFocused($false)
        $window.RenderFrame()
        $button.IsFocused, $window.Window.IsFocused
        $window.SetFocused($true)
        Frames $window 2
        $button.IsFocused, $window.Window.IsFocused
    }
    'focus-by-direction' = {
        $all = Handles 4
        $make = { param($i) , [Button]@{ Handle = $all[$i]; Width = 50; Height = 50; FocusNavigation = $i -eq 0 ? [FocusNavigation]@{ Left = $all[3] } : $null } }
        $window = Show { , [Column]::new([Row]::new((& $make 0), (& $make 1)), [Row]::new((& $make 2), (& $make 3))) }
        $focused = { $window.RenderFrame(); [array]::IndexOf($all.IsFocused, $true) }
        $null = $all[0].Focus()
        $window.RenderFrame()
        Press $window Right
        & $focused
        $window.Window.Input.DirectionalFocus = $true
        -join ('Right', 'Down', 'Left', 'Up', 'Left' | ForEach-Object { Press $window $_; & $focused })
        $window.Window.Input.MoveFocus([FocusDirection]::Up)
        & $focused
    }
    'focus-scope' = {
        $outside, $first, $second = Handles 3
        $open = [State[bool]]::new($false)
        $window = Show {
            $menu = $open.Value ? (Nest ([Container]@{ FocusScope = [FocusScopeOptions]::new($true) }) ([Button]@{ Handle = $first }) ([Button]@{ Handle = $second })) : [Container]::new()
            , [Column]::new([Button]@{ Handle = $outside }, $menu)
        }
        $null = $outside.Focus()
        $window.RenderFrame()
        $open.Value = $true
        Frames $window 2
        $first.IsFocused
        Press $window Tab
        Press $window Tab
        $first.IsFocused, $outside.Focus()
        $open.Value = $false
        Frames $window 2
        $outside.IsFocused
    }
    'focus-target' = {
        $owner, $a, $b = Handles 3
        $window = Show {
            Nest ([Container]@{ Handle = $owner; Focusable = $true; FocusTarget = $a; BackgroundColor = [Color]::White }) `
                ([Container]@{ Handle = $a; Width = 50; Height = 50; FocusStyle = [Style]@{ BackgroundColor = $red } }) `
                ([Container]@{ Handle = $b; Width = 50; Height = 50; FocusStyle = [Style]@{ BackgroundColor = $blue } })
        }
        $colors = { $picture = $window.Capture(); Pixel $picture 10 10; Pixel $picture 10 60 }
        Press $window Tab
        & $colors
        $null = $owner.SetFocusTarget($b)
        $window.RenderFrame()
        & $colors
        $owner.IsFocused, $b.IsFocused, $b.IsFocusVisible
    }
    'keys-that-click' = {
        foreach ($key in 'Enter', 'KeypadEnter', 'Space', 'Select', 'GamepadA', 'A') {
            $s = @{ Clicks = 0 }
            $window = Show { , [Container]@{ AutoFocus = $true; Width = 50; Height = 50; OnClick = { $s.Clicks++ } } }
            $window.RenderFrame()
            Press $window $key
            "${key}:$($s.Clicks)"
        }
    }
    'escape-cancels-a-held-key' = {
        $s = @{ Clicks = 0 }
        $window = Show { , [Button]@{ OnClick = { $s.Clicks++ }; AutoFocus = $true } }
        $window.RenderFrame()
        $window.Input.KeyPress('Space', [KeyModifiers]::None)
        $window.Input.KeyPress('Escape', [KeyModifiers]::None)
        $window.Input.KeyRelease('Escape')
        $window.Input.KeyRelease('Space')
        $window.RenderFrame()
        $s.Clicks
    }
    'activate' = {
        $a, $b, $c = Handles 3
        $s = @{ Clicks = 0 }
        $null = Show { , [Row]::new([Container]@{ Handle = $a; OnClick = { $s.Clicks++ } }, [Button]@{ Handle = $b; OnClick = { $s.Clicks += 10 }; Disabled = $true }, [Container]@{ Handle = $c }) }
        $a.Activate(), $b.Activate(), $c.Activate(), $s.Clicks
    }
    'key-order' = {
        Log { Nest ([Container]@{ OnKeyDown = { $log.Add('parent'); $false } }) ([Container]@{ AutoFocus = $true; OnKeyDown = { $log.Add('child'); $false }; OnKeyUp = { $log.Add('up'); $false } }) } {
            $window.Window.Input.add_PreviewKeyPressed({ $log.Add('preview'); $false })
            $window.Window.Input.add_KeyPressed({ $log.Add('window') })
            $window.RenderFrame()
            Press $window A
        }
    }
    'key-is-handled' = {
        Log { Nest ([Container]@{ OnKeyDown = { param($e) $log.Add($e.Key); $false } }) ([Container]@{ AutoFocus = $true; OnKeyDown = { param($e) $e.Key -eq 'A' } }) } {
            $window.RenderFrame()
            Press $window A
            Press $window B
        }
    }
    'key-modifiers-and-repeat' = {
        $primary = [KeyModifiers]::Primary
        $log = Log { , [Container]@{ AutoFocus = $true; OnKeyDown = { param($e) $log.Add((Join $e.Is('S', $primary) $e.Is('S', $primary, $true) $e.Repeat)); $true } } } {
            $window.RenderFrame()
            $window.Input.KeyPress('S', $primary)
            Wait $window { $log.Count -gt 1 }
            $window.Input.KeyRelease('S')
            $window.RenderFrame()
        }
        $log[0], '|', $log[1]
    }
    'key-with-a-platform-code' = {
        Log { , [Container]@{ AutoFocus = $true; OnKeyDown = { param($e) $log.Add("$($e.Key):$($e.PlatformCode):$($e.IsComposing):$($e.TargetEditsText)"); $true } } } {
            $window.RenderFrame()
            $window.Input.KeyPress('Unknown', [KeyModifiers]::None, 77)
            $window.RenderFrame()
        }
    }
    'input-state' = {
        $window = Show { [TextEntry]@{ Width = 100; Height = 30 } }
        $state = $window.Window.Input
        $state.EditsText, ($null -eq $state.PointerPosition)
        MoveTo $window 10 10
        Down $window 10 10
        $held = $state.PointerButtons
        Up $window 10 10
        $window.Input.KeyPress('ShiftLeft', [KeyModifiers]::Shift)
        $window.RenderFrame()
        $state.EditsText, (N $state.PointerPosition.X), $held, $state.PointerButtons, ($state.Modifiers -eq [KeyModifiers]::Shift)
    }
    'text-input-client' = {
        Log { , [Container]@{ AutoFocus = $true; Width = 50; Height = 20; Ime = [TextIme]::new($log.Add, { param($e) $log.Add("compose:$($e.Text):$($e.SelectionStart)") }, { $log.Add('cancel') }) } } {
            $window.RenderFrame()
            $window.Input.SetComposition('ab', 1, 0)
            $window.RenderFrame()
            $window.Input.CancelComposition()
            $window.RenderFrame()
            $window.Input.CommitText('x')
            $window.RenderFrame()
        }
    }
    'gesture-pan' = {
        $log = [List[string]]::new()
        Gesture ([PanGesture]::new({ param($e) $log.Add("$($e.Phase):$(N $e.Translation.X)") })) {
            Touch $window 1 10 10
            TouchMove $window 1 30 10
            TouchMove $window 1 50 10
            TouchEnd $window 1 50 10
        }
        $log
    }
    'gesture-pinch' = {
        $log = [List[string]]::new()
        Gesture ([TransformGesture]::new({ param($e) $log.Add("$($e.Phase):$(N $e.Scale):$(N ($e.RotationRadians ?? 0)):$($e.Source)") })) {
            Touch $window 1 50 100
            Touch $window 2 100 100
            TouchMove $window 2 150 100
            TouchMove $window 2 50 200
            TouchEnd $window 2 50 200
            TouchEnd $window 1 50 100
        }
        $log[0], $log[-1], (($log -match ':2:0:').Count -gt 0), (($log -match ':2:1.57:').Count -gt 0)
    }
    'gesture-long-press' = {
        $log = [List[string]]::new()
        $gesture = [LongPressGesture]::new({ param($e) $log.Add($e.Phase) }, [TimeSpan]::FromMilliseconds(30))
        Gesture $gesture {
            Touch $window 1 10 10
            $window.RenderFrame()
            Wait $window { $log.Count }
            TouchEnd $window 1 10 10
        }
        $gesture.Duration.TotalMilliseconds
        $log
        [LongPressGesture]::new({ }).Duration.TotalMilliseconds
    }
    'gesture-double-tap' = {
        $s = @{ Taps = 0 }
        Gesture ([DoubleTapGesture]::new({ $s.Taps++ })) {
            foreach ($tap in 1..2) {
                Touch $window 1 10 10
                $window.RenderFrame()
                TouchEnd $window 1 10 10
                $window.RenderFrame()
            }
        }
        $s.Taps
    }
    'gesture-canceled-by-code' = {
        $log = [List[string]]::new()
        $box = [ElementHandle]::new()
        $gesture = [PanGesture]::new({ param($e) $log.Add("$($e.Phase):$($e.Reason)") })
        $window = Show { Pad @{ Handle = $box; Gestures = [GestureRecognizer[]] $gesture } }
        Touch $window 1 10 10
        TouchMove $window 1 50 10
        $window.RenderFrame()
        $box.CancelGestures()
        $window.RenderFrame()
        $log
    }
    'touch-scroll' = {
        $box = [ElementHandle]::new()
        $s = @{ Clicks = 0 }
        $window = Show { Nest ([Container]@{ Handle = $box; Width = 100; Height = 100; OverflowY = 'Scroll' }) ([Button]@{ OnClick = { $s.Clicks++ }; Width = 100; Height = 1000; FlexShrink = 0 }) }
        Touch $window 1 50 90
        $window.RenderFrame()
        foreach ($y in 80, 70, 60, 50, 40) {
            TouchMove $window 1 50 $y
            $window.RenderFrame()
        }
        $held = $box.ScrollOffset.Y
        TouchEnd $window 1 50 40
        $window.RenderFrame()
        ($held -gt 30 -and $held -le 50), $s.Clicks
    }
    'back-and-forward' = {
        $log = [List[string]]::new()
        $window = Show ([Page]::new())
        $native = $window.Window
        $first = $native.RegisterNavigation([NavigationHandler]@{ OnBack = { $log.Add('first') } })
        $second = $native.RegisterNavigation([NavigationHandler]::new({ $true }, { $log.Add('second') }, { $false }, { $log.Add('forward') }))
        $native.CanNavigateBack, $native.CanNavigateForward, $native.TryNavigateBack(), $native.TryNavigateForward()
        Press $window BrowserBack
        $second.Dispose()
        Down $window 10 10 -button 'Back'
        Up $window 10 10 -button 'Back'
        $log
        $first.Dispose()
    }
    'cursor-and-selection-by-code' = {
        $text = [ElementHandle]::new()
        $window = Show { [Text]@{ Content = 'one two three'; Handle = $text; Selectable = $true; FontFamily = 'Test' } }
        $null = $text.SelectText(4, 7)
        $window.RenderFrame()
        $window.Window.Input.SelectedText, '|'
        $null = $window.Window.Input.Execute([TextCommand]::new('SelectAll'))
        $window.Window.Input.SelectedText, '|', $window.Window.Input.Selection.Active.Offset
    }
    'selection-across-elements' = {
        $window = Show {
            , [Column]::new(
                [Row]::new([Text]@{ Content = 'ab'; Selectable = $true; FontFamily = 'Test'; Width = 100 }, [Text]@{ Content = 'cd'; Selectable = $true; FontFamily = 'Test' }),
                [Text]@{ Content = 'ef'; Selectable = $true; FontFamily = 'Test' })
        }
        MoveTo $window 1 5
        Down $window 1 5
        MoveTo $window 390 30
        Up $window 390 30
        $window.Window.Input.SelectedText.Replace("`t", '<tab>').Replace("`n", '<line>')
    }
}

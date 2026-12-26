using namespace System.Collections.Generic
using namespace Goo

# A box that shows the text color that it inherits.
function Ink($inkLeft = 0) { [Shape]@{ Path = [VectorPath]::Rect(); Fill = [Paint]::CurrentColor; Position = 'Absolute'; Left = $inkLeft; Top = 0; Width = 20; Height = 20 } }

# Opens a window with a theme and returns the size of each element.
function Themed($windowTheme, $themedContent) {
    $themedWindow = Show $themedContent
    $themedWindow.Window.Theme = $windowTheme
    $themedWindow.RenderFrame()
    Box @args
}

[ordered]@{
    'layers-from-weak-to-strong' = {
        $boxes = Handles 5
        $theme = [Theme]@{ Container = [Style]@{ Width = 20 } }
        $null = $theme.SetClass('wide', [Style]@{ Width = 30 })
        $weak, $own = [Style]@{ Width = 10; Height = 1 }, [Style]@{ Width = 40 }
        $content = {
            Nest ([Column]@{ AlignItems = 'Start' }) `
                ([Button]@{ Handle = $boxes[0]; DefaultStyle = $weak }) `
                ([Container]@{ Handle = $boxes[1]; DefaultStyle = $weak }) `
                ([Container]@{ Handle = $boxes[2]; DefaultStyle = $weak; Class = 'wide' }) `
                ([Container]@{ Handle = $boxes[3]; DefaultStyle = $weak; Class = 'wide'; Style = $own }) `
                ([Container]@{ Handle = $boxes[4]; DefaultStyle = $weak; Class = 'wide'; Style = $own; Width = 50 })
        }
        Themed $theme $content @boxes
    }
    'classes-from-left-to-right' = {
        $a, $b, $c = Handles 3
        $theme = [Theme]::new().SetClass('a', [Style]@{ Width = 10; Height = 5 }).SetClass('b', [Style]@{ Width = 20 })
        Themed $theme { Nest ([Column]@{ AlignItems = 'Start' }) ([Container]@{ Handle = $a; Class = 'a b' }) ([Container]@{ Handle = $b; Class = 'b a' }) ([Container]@{ Handle = $c; Class = 'a unknown' }) } $a $b $c
    }
    'theme-styles-each-kind' = {
        $all = Handles 9
        $tall = { param($height) [Style]@{ Height = $height; Width = 10; FlexShrink = 0 } }
        $theme = [Theme]@{
            Container = & $tall 1; Button = & $tall 2; Text = & $tall 3; TextEntry = & $tall 4; TextEditor = & $tall 5; Shape = & $tall 6; Svg = & $tall 7; Image = & $tall 8; Virtual = & $tall 9
        }
        $content = {
            $elements = [Row]::new(), [Button]::new(), [Text]::new('a'), [TextEntry]::new(), [TextEditor]::new([TextEditorController]::new()), [Shape]::new(), [Svg]::new(), [Image]::new(), [Virtual]::new(0, 1, { })
            for ($i = 0; $i -lt $all.Count; $i++) { $elements[$i].Handle = $all[$i] }
            Nest ([Column]@{ AlignItems = 'Start' }) @elements
        }
        Themed $theme $content @all | ForEach-Object { $_.Split(',')[3] }
    }
    'part-beats-shorthand' = {
        $a, $b, $inner, $second = Handles 4
        $null = Show {
            Nest ([Column]@{ AlignItems = 'Start' }) `
                (Nest ([Container]@{ PaddingStart = 20; Padding = 10 }) ([Container]@{ Handle = $a })) `
                (Nest ([Container]@{ Padding = 10; PaddingStart = 20 }) ([Container]@{ Handle = $b })) `
                (Nest ([Column]@{ RowGap = 7; Gap = 3 }) ([Container]@{ Height = 1 }) ([Container]@{ Handle = $inner; Height = 1 })) `
                ([Container]@{ Handle = $second; Position = 'Absolute'; Left = 9; Inset = 4 })
        }
        N $a.BorderBox.X $b.BorderBox.X ($inner.BorderBox.Y - 40)
        Box $second
    }
    'part-of-flex-and-overflow' = {
        $a, $b, $list = Handles 3
        $null = Show {
            , [Column]::new(
                (Nest ([Row]@{ Width = 400; Height = 10 }) ([Container]@{ Handle = $a; FlexGrow = 3; Flex = 1 }) ([Container]@{ Handle = $b; Flex = 1 })),
                (Nest ([Container]@{ Handle = $list; OverflowX = 'Hidden'; Overflow = 'Scroll'; Width = 100; Height = 100 }) ([Container]@{ Width = 500; Height = 500; FlexShrink = 0 })))
        }
        N $a.BorderBox.Width $b.BorderBox.Width $list.ScrollRange.X $list.ScrollRange.Y
    }
    'part-of-the-corners' = { Colors { , [Container]@{ Width = 100; Height = 100; BackgroundColor = $red; BorderTopLeftRadius = 0; BorderRadius = 50 } } 2 2 97 2 97 97 }
    'shorthand-of-a-higher-layer' = {
        $a, $b = Handles 2
        $style = [Style]@{ PaddingStart = 20; RowGap = 9 }
        $null = Show {
            , [Column]::new(
                (Nest ([Container]@{ Style = $style; Padding = 10 }) ([Container]@{ Handle = $a })),
                (Nest ([Column]@{ Style = [Style]@{ RowGap = 9 }; Gap = 2 }) ([Container]@{ Height = 1 }) ([Container]@{ Handle = $b; Height = 1 })))
        }
        N $a.BorderBox.X ($b.BorderBox.Y - 20)
    }
    'start-beats-left' = {
        $a, $b = Handles 2
        $pin = { param($handle, $direction) Nest ([Container]@{ Direction = $direction; Width = 200; Height = 20 }) ([Container]@{ Handle = $handle; Position = 'Absolute'; Start = 5; Left = 50; Width = 10; Height = 10 }) }
        Boxes { , [Column]::new((& $pin $a 'LeftToRight'), (& $pin $b 'RightToLeft')) } $a $b
    }
    'null-keeps-the-lower-value' = {
        $a, $b = Handles 2
        $style = [Style]@{ Width = 30; Height = 5; Padding = 4 }
        Boxes { Nest ([Column]@{ AlignItems = 'Start' }) ([Container]@{ Handle = $a; Style = $style; Width = $null }) (Nest ([Container]@{ Style = $style; Padding = $null }) ([Container]@{ Handle = $b })) } $a $b
    }
    'none-removes-the-lower-value' = {
        $a, $b = Handles 2
        $style = [Style]@{ Width = 300; Height = 5; MaxWidth = 30; BackgroundGradient = [LinearGradient]::new($red, $red); BoxShadow = [BoxShadow]::new(0, 20, 0, $green) }
        Boxes { , [Column]::new([Container]@{ Handle = $a; Style = $style }, [Container]@{ Handle = $b; Style = $style; MaxWidth = [Length]::None }) } $a $b
        Colors { , [Container]@{ Style = $style; BackgroundGradient = [Gradient]::None; BoxShadows = [BoxShadow[]]@() } } 5 2 5 22
    }
    'color-hides-a-lower-gradient' = { Colors { , [Container]@{ Style = [Style]@{ BackgroundGradient = [LinearGradient]::new($red, $red) }; BackgroundColor = $blue; Width = 50; Height = 50 } } 5 5 }
    'based-on-in-any-order' = {
        $source = [Style]@{ Width = 10; Height = 10 }
        $before, $after = [Style][ordered]@{ BasedOn = $source; Width = 20 }, [Style][ordered]@{ Width = 20; BasedOn = $source }
        $source.Height = 99
        N $before.Width.Magnitude $after.Width.Magnitude $before.Height.Magnitude
    }
    'style-with-another' = {
        $a = [Style]@{ Width = 10; Height = 10 }
        $both, $same = $a.With([Style]@{ Width = 20 }), $a.With($null)
        N $both.Width.Magnitude $both.Height.Magnitude $a.Width.Magnitude $same.Width.Magnitude
    }
    'style-none' = {
        $a, $b, $c = Handles 3
        $theme = [Theme]@{ Button = [Style]@{ Width = 50; Height = 20; Padding = 9 } }
        $style = [Style]::new([Style]::None)
        $style.Width, $style.Height = 30, 5
        Themed $theme { Nest ([Column]@{ AlignItems = 'Start' }) ([Button]@{ Handle = $a }) ([Button]@{ Handle = $b; Style = [Style]::None }) ([Button]@{ Handle = $c; Style = $style }) } $a $b $c
    }
    'text-color-passes-down' = { Colors { Nest ([Container]@{ Color = $red }) ([Container]::new((Ink))) } 5 5 }
    'background-stays' = { Colors { Nest ([Container]@{ BackgroundColor = $red; Width = 100; Height = 100 }) ([Container]@{ Width = 20; Height = 20; Position = 'Absolute'; Left = 200 }) } 5 5 205 5 }
    'hover-press-and-focus' = {
        $window = Show {
            , [Button]@{
                Width = 100; Height = 50; BackgroundColor = [Color]::Black
                HoverStyle = [Style]@{ BackgroundColor = $red }; ActiveStyle = [Style]@{ BackgroundColor = $green }; FocusStyle = [Style]@{ BackgroundColor = $blue }
            }
        }
        $color = { Pixel $window.Capture() 50 25 }
        & $color
        MoveTo $window 10 10
        & $color
        Down $window 10 10
        & $color
        Up $window 10 10
        & $color
        MoveTo $window 300 200
        & $color
        Press $window Tab
        & $color
    }
    'disabled-uses-only-its-style' = {
        $window = Show { , [Button]@{ Width = 100; Height = 50; Disabled = $true; BackgroundColor = [Color]::Black; HoverStyle = [Style]@{ BackgroundColor = $red }; DisabledStyle = [Style]@{ BackgroundColor = $green } } }
        MoveTo $window 10 10
        Pixel $window.Capture() 50 25
    }
    'hover-reaches-the-parents' = {
        $window = Show { Nest ([Container]@{ Width = 100; Height = 50; HoverStyle = [Style]@{ BackgroundColor = $red } }) ([Button]@{ Width = 20; Height = 20; HoverStyle = [Style]@{ BackgroundColor = $green } }) }
        MoveTo $window 5 5
        $picture = $window.Capture()
        Pixel $picture 5 5
        Pixel $picture 50 40
    }
    'theme-scope' = {
        $warm, $fresh = [Theme]@{ Color = $red }, [Theme]@{ Color = $green }
        Colors {
            Nest ([Container]@{ Color = $blue }) ([Theme]::Scope($warm, {
                , [Container]::new((Ink), [Theme]::Scope($fresh, { , [Container]::new((Ink 30)) }), [Theme]::Scope($null, { , [Container]::new((Ink 60)) }))
            }))
        } 5 5 35 5 65 5
    }
    'theme-follows-light-and-dark' = {
        $window = Show { , [Container]::new((Ink)) }
        $window.Window.Theme = [Theme]@{ Color = $red; Dark = [Theme]@{ Color = $green }; HighContrast = [Theme]@{ Color = $blue } }
        $color = { $window.RenderFrame(); Pixel $window.Capture() 5 5 }
        & $color
        $window.Window.ThemeMode = 'Dark'
        & $color
        $window.Window.ThemeMode = 'System'
        $window.UpdatePreferences([PlatformPreferences]@{ Theme = 'Dark' })
        & $color
        $window.UpdatePreferences([PlatformPreferences]@{ HighContrast = $true })
        & $color
        $window.Window.Theme -eq $window.Window.EffectiveTheme
    }
    'theme-keys' = {
        $size, $empty = [ThemeKey[int]]::new('size', 4), [ThemeKey[int]]::new('empty')
        $theme = [Theme]::new()
        $changed = $theme.With($size, 9)
        $theme.Get($size), $changed.Get($size), $theme.Has($size), $changed.Has($size), $theme.Get($size, 7), $theme.Get($empty), $size.Name, $size.Default
    }
    'theme-colors-and-metrics' = {
        $theme = [Theme]::new().SetColor('ink', $red).SetMetric('gap', 3)
        $child = [Theme]@{ BasedOn = $theme }
        ($theme.GetColor('ink') -eq $red), ($null -eq $theme.GetColor('none')), ($theme.GetColor('none', $green) -eq $green), $theme.GetMetric('gap'), $theme.GetMetric('none', 5), $child.GetMetric('gap')
    }
    'theme-read' = {
        $gap = [ThemeKey[int]]::new('gap', 1)
        $window = Show { [Theme]::Scope([Theme]::new().With($gap, 5), { [Text]::new([Theme]::Read().Get($gap)) }) }
        (Shown $window), ($null -eq [Theme]::Read())
    }
    'theme-based-on-another' = {
        $a = [ElementHandle]::new()
        $theme = [Theme]@{ Button = [Style]@{ Width = 40; Height = 10 }; Color = $red }
        $null = $theme.SetClass('tall', [Style]@{ Height = 30 })
        $child = [Theme][ordered]@{ Button = [Style]@{ Width = 60 }; BasedOn = $theme }
        Themed $child { Nest ([Row]@{ AlignItems = 'Start' }) ([Button]@{ Handle = $a; Class = 'tall' }) } $a
        $child.Color -eq $red
    }
    'theme-locks' = {
        $window = Show { , [Container]::new() }
        $theme = [Theme]::new()
        $window.Window.Theme = $theme
        Error { $theme.Color = $red }
        Error { $theme.SetColor('a', $red) }
    }
    'window-colors' = {
        $window = Show { , [Container]::new((Ink)) }
        $colors = { $window.RenderFrame(); $picture = $window.Capture(); Pixel $picture 5 5; Pixel $picture 100 100 }
        & $colors
        $window.Window.SetColors($red, $green)
        & $colors
        $window.Window.Background = $blue
        & $colors
    }
    'fixed-direction' = {
        Error { Show { , [Row]@{ Style = [Style]@{ FlexDirection = 'Column' } } } }
        Error { Show { , [Column]@{ HoverStyle = [Style]@{ FlexDirection = 'Row' } } } }
    }
    'members-a-kind-cannot-use' = {
        Error { Show { [Shape]@{ Style = [Style]@{ BackgroundColor = $red } } } }
        Error { Show { [Shape]@{ Style = [Style]@{ BorderRadius = 5 } } } }
        Error { Show { [Text]@{ Content = 'a'; Style = [Style]@{ ImageFit = 'Cover' } } } }
    }
    'numbers-out-of-range' = {
        ([Container]@{ Opacity = 2 }).Opacity, ([Container]@{ Opacity = -1 }).Opacity, ([Container]@{ BackdropBlur = 900 }).BackdropBlur
        Error { [Container]@{ FlexGrow = -1 } }
        Error { [Container]@{ Width = [double]::NaN } }
        Error { [Container]@{ AspectRatio = 0 } }
        Error { [Container]@{ FontWeight = 0 } }
    }
    'units-out-of-place' = {
        Error { [Container]@{ FontSize = [Length]::Percent(50) } }
        Error { [Container]@{ BorderWidth = [Length]::Em(1) } }
        Error { [Container]@{ OutlineOffset = [Length]::Vw(1) } }
        Error { [Container]@{ LetterSpacing = [Length]::Rem(1) } }
        Error { [Container]@{ Padding = [Length]::Auto } }
        Error { [Container]@{ Margin = [Length]::Auto } }
        Error { [Container]@{ BorderRadius = [Length]::Percent(50) } }
    }
}

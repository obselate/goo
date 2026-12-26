using namespace System.Collections.Generic
using namespace System.Numerics
using namespace Goo

[ordered]@{
    'color-formats' = {
        [Color]::Parse('#369'), [Color]::Parse('#336699'), [Color]::Parse('#33669980').A, [Color]::Parse('rgb(1, 2, 3)').B
        ([Color]::Parse('hsl(120, 100%, 50%)') -eq [Color]::Rgb(0, 255, 0)), ([Color]::Parse('red') -eq [Color]::Rgb(255, 0, 0))
    }
    'color-bad-text' = {
        $color = [Color]::Black
        Error { [Color]::Parse('nope') }
        [Color]::TryParse('#12', [ref] $color), [Color]::TryParse([NullString]::Value, [ref] $color)
        Error { [Color]::Parse([NullString]::Value) }
    }
    'color-packing' = {
        $color = [Color]::Rgba(0x11, 0x22, 0x33, 0x44)
        $color.ToRgba32().ToString('x8'), $color.ToArgb32().ToString('x8')
        ([Color]::FromRgba32($color.ToRgba32()) -eq $color), ([Color]::FromArgb32($color.ToArgb32()) -eq $color)
    }
    'color-range' = {
        [Color]::Rgb(300, -5, 10).R, [Color]::Rgb(300, -5, 10).G, [Color]::Hex(0x336699, 0.5).A
        Error { [Color]::Hex(0x1000000) }
        Error { [Color]::Oklch(0.5, -1, 0) }
    }
    'color-models' = {
        ([Color]::Hsl(240, 1, 0.5) -eq [Color]::Rgb(0, 0, 255)), ([Color]::Hsl(-120, 1, 0.5) -eq [Color]::Rgb(0, 0, 255))
        ([Color]::Oklch(1, 0, 0) -eq [Color]::White), ([Color]::Oklch(0, 0, 0) -eq [Color]::Black)
    }
    'color-mix' = {
        $black, $white = [Color]::Black, [Color]::White
        [Color]::Lerp($black, $white, 0.5).R, ([Color]::Lerp($black, $white, 2) -eq $white), ([Color]::Lerp($black, $white, -1) -eq $black)
        $white.WithOpacity(0.5).A, $white.WithAlphaByte(7).A
    }
    'color-vector' = {
        ([Color]::White.ToVector4() -eq [Vector4]::One), ([Color]::FromVector4([Vector4]::new(1, 0, 0, 1)) -eq [Color]::Rgb(255, 0, 0)), [Color]::Transparent.A
    }
    'length-formats' = {
        ([Length]::Parse('12px') -eq 12), ([Length]::Parse('12') -eq 12), ([Length]::Parse('50%') -eq [Length]::Percent(50)), ([Length]::Parse('2em') -eq [Length]::Em(2))
        ([Length]::Parse('1.5rem') -eq [Length]::Rem(1.5)), ([Length]::Parse('10vw') -eq [Length]::Vw(10)), [Length]::Parse('10vh').Unit, [Length]::Parse('10vmin').Unit
        [Length]::Parse('10vmax').Unit, ([Length]::Parse('auto') -eq [Length]::Auto)
    }
    'length-bad-text' = {
        $length = [Length]::None
        Error { [Length]::Parse('wide') }
        [Length]::TryParse('12 apples', [ref] $length), [Length]::TryParse([NullString]::Value, [ref] $length)
    }
    'length-math' = {
        N ([Length]::Px(10) + 5 - [Length]::Px(3)).Magnitude ([Length]::Em(2) * 3 / 2).Magnitude ([Length]::op_UnaryNegation([Length]::Percent(20)).Magnitude) ([Length]::Px(4).Negate().Magnitude)
        Error { [Length]::Percent(100) - [Length]::Px(10) }
        Error { [Length]::Auto + 1 }
    }
    'length-kinds' = {
        [Length]::Percent(5).IsPercent, [Length]::Auto.HasMagnitude, [Length]::MinContent.Unit, [Length]::MaxContent.Unit, [Length]::FitContent(200).Unit, [Length]::None.Unit
        [Length]::new() -eq [Length]::None
    }
    'length-fit-limit' = {
        Error { [Length]::FitContent([Length]::Percent(50)) }
        Error { [Length]::FitContent([double]::PositiveInfinity) }
        N ([Length]::FitContent(200).Magnitude)
    }
    'edges-order' = {
        $edges, $pair, $three = [Edges]::new(1, 2, 3, 4), [Edges]::new(1, 2), [Edges]::new(1, 2, 3)
        N $edges.Top.Magnitude $edges.Right.Magnitude $edges.Bottom.Magnitude $edges.Left.Magnitude
        '|'
        N $pair.Top.Magnitude $pair.Left.Magnitude
        '|'
        N $three.Bottom.Magnitude $three.Right.Magnitude
    }
    'edges-named' = {
        $horizontal, $vertical, $left = [Edges]::Horizontal(5), [Edges]::Vertical(6), [Edges]::Only($null, $null, $null, 7)
        (N $horizontal.Left.Magnitude), ($horizontal.Top -eq [Length]::None), (N $vertical.Bottom.Magnitude), (N $left.Left.Magnitude), ($left.Right -eq [Length]::None)
        ([Edges]::new(3) -eq 3), ([Edges]::new(1, 2) -eq [Edges]::new(1, 2, 1, 2))
    }
    'edges-of-colors' = {
        $edges = [Edges[Color]]::new([Color]::White, [Color]::Black)
        ($edges.Top -eq [Color]::White), ($edges.Left -eq [Color]::Black), ([Edges[Color]]::Vertical([Color]::White).Top -eq [Color]::White)
        [Edges[Color]]::new([Color]::White) -eq [Edges[Color]]::new([Color]::White, [Color]::White)
    }
    'point-and-rect' = {
        $rect, $point = [ElementRect]::new(10, 20, 30, 40), [Point]::new(1, 2)
        N $rect.Right $rect.Bottom
        $rect.Contains([Point]::new(10, 20)), $rect.Contains([Point]::new(40, 20)), (N ($point.X + $point.Y)), ($point -eq [Point]@{ X = 1; Y = 2 })
    }
    'transform-parts' = {
        [Transform]::Identity -eq [Transform]::new()
        N ([Transform]::new().Scale) ([Transform]::Rotation(30).Rotate) ([Transform]::Scaling(2, 3).ScaleY) ([Transform]::Skew(4, 5).SkewX) ([Transform]::Translation(6, [Length]::Percent(7)).TranslateY.Magnitude)
    }
    'gradient-rules' = {
        $black, $white = [Color]::Black, [Color]::White
        Error { [LinearGradient]::new($white) }
        Error { [LinearGradient]::new([GradientStop]::new(0.5, $white), [GradientStop]::new(0.2, $black)) }
        N ([LinearGradient]::new($white, $black).Angle)
        ([LinearGradient]::new(90, $white, $black) -eq [LinearGradient]::new(90, $white, $black)), [LinearGradient]::new($white, $black, $white).Stops[1].Offset
    }
    'radial-gradient-rules' = {
        $gradient = [RadialGradient]::new([Color]::White, [Color]::Black)
        N $gradient.CenterX $gradient.CenterY $gradient.Radius
        Error { [RadialGradient]::new(0.5, 0.5, 0, [Color]::White, [Color]::Black) }
        Error { [RadialGradient]::new(2, 0.5, 0.5, [Color]::White, [Color]::Black) }
    }
    'paint-kinds' = {
        ([Paint]::new([Color]::White).Color -eq [Color]::White), [Paint]::CurrentColor.IsCurrentColor, ([Paint]::None -eq [Paint]@{})
        ($null -ne ([Paint] [LinearGradient]::new([Color]::White, [Color]::Black)).Gradient), [Paint]::new([Color]::Rgba(0, 0, 0, 128)).WithOpacity(0.5).Color.A
    }
    'stroke-defaults' = {
        $stroke = [Stroke]::new([Color]::White)
        N $stroke.Width $stroke.MiterLimit
        $stroke.Cap, $stroke.Join, $stroke.VectorEffect
        N ([Stroke]::None.Width) ([Stroke]::Dashed([Color]::White, 2, [double[]](4, 2), 1).DashOffset)
        [Stroke]::Dashed([Color]::White, 2, [double[]](4, 2)).Dashes.Count
    }
    'shadow-values' = {
        $box = [BoxShadow]::new(1, 2, 3, [Color]::Black, 4, $true)
        $text = [TextShadow]::new(1, 2, 3, [Color]::Black)
        N $box.OffsetX $box.OffsetY $box.Blur $box.Spread
        $box.Inset, (N $text.Blur), ($text -eq [TextShadow]@{ OffsetX = 1; OffsetY = 2; Blur = 3; Color = [Color]::Black })
    }
    'path-view-box' = {
        $tight = [VectorPath]::Parse('M2 3 H12 V8 Z')
        $framed = [VectorPath]::Parse('M2 3 H12 V8 Z', 24, 24)
        N $tight.ViewBoxX $tight.ViewBoxY $tight.ViewBoxWidth $tight.ViewBoxHeight $framed.ViewBoxX $framed.ViewBoxWidth ([VectorPath]::Parse('M0 0 H1 V1', [ElementRect]::new(-5, 0, 10, 10)).ViewBoxX)
    }
    'path-bad-text' = {
        $path = [VectorPath]::Empty
        Error { [VectorPath]::Parse('M0 0 L') }
        [VectorPath]::TryParse('M0 0 X', [ref] $path), [VectorPath]::TryParse([NullString]::Value, [ref] $path), [VectorPath]::TryParse('M0 0 H5 V5 Z', [ref] $path)
    }
    'path-shapes' = {
        $circle = [VectorPath]::Circle()
        N ([VectorPath]::Rect(20, 10).ViewBoxWidth) ($circle.ViewBoxWidth / $circle.ViewBoxHeight)
        Error { [VectorPath]::Polygon(2) }
        Error { [VectorPath]::Star(1) }
        [VectorPath]::Empty -eq [VectorPath]::new()
    }
    'text-ranges' = {
        $range = [TextRange]::new(3, 4)
        [TextPosition] $position = 5
        $range.End, $position.Offset, $position.Affinity, ([TextSelection]::new(1, 2) -eq [TextSelection]::new([TextPosition]::new(1), [TextPosition]::new(2)))
        [TextStyleRange]::new(1, 2, [Style]::new(), 'a').Key, ([TextStyleRange]::new('b', 1, 2, [Style]::new()).Range -eq [TextRange]::new(1, 2))
    }
    'grid-tracks' = {
        [GridTrack]::Repeat(3, [GridTrack]::Fixed(10)).Length, [GridTrack]::Repeat(2, [GridTrack]::Fixed(1), [GridTrack]::Fr()).Length
        [GridTrack]::Fr(2, 5, 9).Unit, (N ([GridTrack]::Fr(2, 5, 9).Minimum)), [GridTrack]::Auto().Unit, [GridTrack]::MinContent().Unit, [GridTrack]::MaxContent().Unit
        Error { [GridTrack]::Fixed(-1) }
    }
    'layout-constraints' = {
        [LayoutConstraint]::AtMost(5).Mode, (N ([LayoutConstraint]::Exactly(6).Size)), [LayoutConstraint]::Unbounded.Mode, [LayoutConstraint]::MinContent.Mode
        [LayoutSize]::new(1, 2) -eq [LayoutSize]@{ Width = 1; Height = 2 }
    }
    'menu-models' = {
        $item = [MenuItem]::new('save', 'Save', [MenuShortcut]::Primary('S', $true))
        $menu = [MenuItem]::Submenu('file', 'File', $item, [MenuItem]::CreateSeparator())
        $menu.Items.Count, $menu.Items[1].Separator, $item.Enabled, $item.Checked, ($item.Shortcut.Modifiers -eq ([KeyModifiers]::Primary -bor [KeyModifiers]::Shift)), $item.Shortcut.Key
    }
    'dialog-models' = {
        $box = [MessageBoxOptions]::new('Title', 'Message')
        $files = [FileDialogOptions]@{ Filters = [FileDialogFilter[]] [FileDialogFilter]::new('Pictures', 'png.jpg') }
        $box.Icon, $box.Buttons.Count, [MessageBoxButton]::new(1, 'OK', $true).Default, $files.Filters[0].Pattern, $files.Multiple
        [FileDialogOptions]@{ Title = [NullString]::Value } | ForEach-Object { $_.Title -eq '' }
    }
    'scrollbar-presets' = {
        $bar = [Scrollbar]::new([Scrollbar]::Always)
        $bar.Thickness = 20
        [Scrollbar]::Always.Visibility, [Scrollbar]::Hidden.Visibility, [Scrollbar]::Gutter.ReserveSpace, $bar.Visibility, (N $bar.Thickness), ([Scrollbar]::Default -eq [Scrollbar]::new([Scrollbar]::Default))
        Error { [Scrollbar]::Default.Thickness = 5 }
    }
    'key-modifiers' = {
        $both = [KeyModifiers]::Ctrl -bor [KeyModifiers]::Shift
        $both.HasCtrl, $both.HasShift, $both.HasAlt, $both.HasFlag([KeyModifiers]::Shift), (($both -band [KeyModifiers]::Shift) -eq [KeyModifiers]::Shift)
        ([KeyModifiers]::None -eq [KeyModifiers]::new()), (-bnot [KeyModifiers]::Shift).HasShift
    }
}

Imports System.Numerics

Module Values
    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("color-formats", Function() Join(Color.Parse("#369").ToString(), Color.Parse("#336699").ToString(), Color.Parse("#33669980").A,
            Color.Parse("rgb(1, 2, 3)").B, Color.Parse("hsl(120, 100%, 50%)") = Color.Rgb(0, 255, 0), Color.Parse("red") = Color.Rgb(255, 0, 0))),
        ("color-bad-text", Function() Join(ErrorOf(Sub() Color.Parse("nope")), Color.TryParse("#12", Nothing), Color.TryParse(Nothing, Nothing), ErrorOf(Sub() Color.Parse(Nothing)))),
        ("color-packing", Function()
            Dim shade = Color.Rgba(&H11, &H22, &H33, &H44)
            Return Join($"{shade.ToRgba32():x8}", $"{shade.ToArgb32():x8}", Color.FromRgba32(shade.ToRgba32()) = shade, Color.FromArgb32(shade.ToArgb32()) = shade)
        End Function),
        ("color-range", Function() Join(Color.Rgb(300, -5, 10).R, Color.Rgb(300, -5, 10).G, Color.Hex(&H336699, 0.5).A, ErrorOf(Sub() Color.Hex(&H1000000)), ErrorOf(Sub() Color.Oklch(0.5, -1, 0)))),
        ("color-models", Function() Join(Color.Hsl(240, 1, 0.5) = Color.Rgb(0, 0, 255), Color.Hsl(-120, 1, 0.5) = Color.Rgb(0, 0, 255), Color.Oklch(1, 0, 0) = Color.White, Color.Oklch(0, 0, 0) = Color.Black)),
        ("color-mix", Function()
            Dim mix = Color.Lerp(Color.Black, Color.White, 0.5)
            Return Join(mix.R, Color.Lerp(Color.Black, Color.White, 2) = Color.White, Color.Lerp(Color.Black, Color.White, -1) = Color.Black, Color.White.WithOpacity(0.5).A, Color.White.WithAlphaByte(7).A)
        End Function),
        ("color-vector", Function() Join(Color.White.ToVector4() = Vector4.One, Color.FromVector4(New Vector4(1, 0, 0, 1)) = Color.Rgb(255, 0, 0), Color.Transparent.A)),
        ("length-formats", Function() Join(Length.Parse("12px") = 12, Length.Parse("12") = 12, Length.Parse("50%") = Length.Percent(50), Length.Parse("2em") = Length.Em(2),
            Length.Parse("1.5rem") = Length.[Rem](1.5), Length.Parse("10vw") = Length.Vw(10), Length.Parse("10vh").Unit, Length.Parse("10vmin").Unit, Length.Parse("10vmax").Unit, Length.Parse("auto") = Length.Auto)),
        ("length-bad-text", Function() Join(ErrorOf(Sub() Length.Parse("wide")), Length.TryParse("12 apples", Nothing), Length.TryParse(Nothing, Nothing))),
        ("length-math", Function() Join(N((Length.Px(10) + 5 - Length.Px(3)).Magnitude), N((Length.Em(2) * 3 / 2).Magnitude), N((-Length.Percent(20)).Magnitude), N(Length.Px(4).Negate().Magnitude),
            ErrorOf(Function() Length.Percent(100) - Length.Px(10)), ErrorOf(Function() Length.Auto + 1))),
        ("length-kinds", Function() Join(Length.Percent(5).IsPercent, Length.Auto.HasMagnitude, Length.MinContent.Unit, Length.MaxContent.Unit, Length.FitContent(200).Unit, Length.None.Unit, New Length() = Length.None)),
        ("length-fit-limit", Function() Join(ErrorOf(Sub() Length.FitContent(Length.Percent(50))), ErrorOf(Sub() Length.FitContent(Double.PositiveInfinity)), N(Length.FitContent(200).Magnitude))),
        ("edges-order", Function()
            Dim top, right, bottom, left As Length
            Call New Edges(1, 2, 3, 4).Deconstruct(top, right, bottom, left)
            Dim pair = New Edges(1, 2)
            Dim three = New Edges(1, 2, 3)
            Return Join(N(top.Magnitude), N(right.Magnitude), N(bottom.Magnitude), N(left.Magnitude), "|", N(pair.Top.Magnitude), N(pair.Left.Magnitude), "|", N(three.Bottom.Magnitude), N(three.Right.Magnitude))
        End Function),
        ("edges-named", Function() Join(N(Edges.Horizontal(5).Left.Magnitude), Edges.Horizontal(5).Top = Length.None, N(Edges.Vertical(6).Bottom.Magnitude), N(Edges.Only(left:=7).Left.Magnitude), Edges.Only(left:=7).Right = Length.None,
            New Edges(3) = 3, New Edges(1, 2) = New Edges(1, 2, 1, 2))),
        ("edges-of-colors", Function()
            Dim sides = New Edges(Of Color)(Color.White, Color.Black)
            Return Join(sides.Top = Color.White, sides.Left = Color.Black, Edges(Of Color).Vertical(Color.White).Top = Color.White, New Edges(Of Color)(Color.White) = New Edges(Of Color)(Color.White, Color.White))
        End Function),
        ("point-and-rect", Function()
            Dim rect = New ElementRect(10, 20, 30, 40)
            Dim x, y As Double
            Call New Point(1, 2).Deconstruct(x, y)
            Return Join(N(rect.Right), N(rect.Bottom), rect.Contains(New Point(10, 20)), rect.Contains(New Point(40, 20)), N(x + y), New Point(1, 2) = New Point With {.X = 1, .Y = 2})
        End Function),
        ("transform-parts", Function() Join(Transform.Identity = Nothing, N(CType(Nothing, Transform).Scale), N(Transform.Rotation(30).Rotate), N(Transform.Scaling(2, 3).ScaleY), N(Transform.Skew(4, 5).SkewX), N(Transform.Translation(6, Length.Percent(7)).TranslateY.Magnitude))),
        ("gradient-rules", Function() Join(ErrorOf(Function() New LinearGradient(Color.White)), ErrorOf(Function() New LinearGradient(New GradientStop(0.5, Color.White), New GradientStop(0.2, Color.Black))),
            N(New LinearGradient(Color.White, Color.Black).Angle), New LinearGradient(90, Color.White, Color.Black) = New LinearGradient(90, Color.White, Color.Black), New LinearGradient(Color.White, Color.Black, Color.White).Stops(1).Offset)),
        ("radial-gradient-rules", Function()
            Dim gradient = New RadialGradient(Color.White, Color.Black)
            Return Join(N(gradient.CenterX), N(gradient.CenterY), N(gradient.Radius), ErrorOf(Function() New RadialGradient(0.5, 0.5, 0, Color.White, Color.Black)), ErrorOf(Function() New RadialGradient(2, 0.5, 0.5, Color.White, Color.Black)))
        End Function),
        ("paint-kinds", Function() Join(New Paint(Color.White).Color = Color.White, Paint.CurrentColor.IsCurrentColor, Paint.None = Nothing, CType(New LinearGradient(Color.White, Color.Black), Paint).Gradient IsNot Nothing, New Paint(Color.Rgba(0, 0, 0, 128)).WithOpacity(0.5).Color.A)),
        ("stroke-defaults", Function()
            Dim line = New Stroke(Color.White)
            Return Join(N(line.Width), N(line.MiterLimit), line.Cap, line.Join, line.VectorEffect, N(Stroke.None.Width), N(Stroke.Dashed(Color.White, 2, {4, 2}, 1).DashOffset), Stroke.Dashed(Color.White, 2, {4, 2}).Dashes.Count)
        End Function),
        ("shadow-values", Function()
            Dim box = New BoxShadow(1, 2, 3, Color.Black, 4, True)
            Dim text = New TextShadow(1, 2, 3, Color.Black)
            Return Join(N(box.OffsetX), N(box.OffsetY), N(box.Blur), N(box.Spread), box.Inset, N(text.Blur), text = New TextShadow With {.OffsetX = 1, .OffsetY = 2, .Blur = 3, .Color = Color.Black})
        End Function),
        ("path-view-box", Function()
            Dim tight = VectorPath.Parse("M2 3 H12 V8 Z")
            Dim framed = VectorPath.Parse("M2 3 H12 V8 Z", 24, 24)
            Return Join(N(tight.ViewBoxX), N(tight.ViewBoxY), N(tight.ViewBoxWidth), N(tight.ViewBoxHeight), N(framed.ViewBoxX), N(framed.ViewBoxWidth), N(VectorPath.Parse("M0 0 H1 V1", New ElementRect(-5, 0, 10, 10)).ViewBoxX))
        End Function),
        ("path-bad-text", Function() Join(ErrorOf(Sub() VectorPath.Parse("M0 0 L")), VectorPath.TryParse("M0 0 X", Nothing), VectorPath.TryParse(Nothing, Nothing), VectorPath.TryParse("M0 0 H5 V5 Z", Nothing))),
        ("path-shapes", Function() Join(N(VectorPath.Rect(20, 10).ViewBoxWidth), N(VectorPath.Circle().ViewBoxWidth / VectorPath.Circle().ViewBoxHeight), ErrorOf(Sub() VectorPath.Polygon(2)), ErrorOf(Sub() VectorPath.Star(1)), VectorPath.Empty = Nothing)),
        ("text-ranges", Function()
            Dim range = New TextRange(3, 4)
            Dim position As TextPosition = 5
            Return Join(range.End, position.Offset, position.Affinity, New TextSelection(1, 2) = New TextSelection(New TextPosition(1), New TextPosition(2)), New TextStyleRange(1, 2, New Style(), "a").Key, New TextStyleRange("b", 1, 2, New Style()).Range = New TextRange(1, 2))
        End Function),
        ("grid-tracks", Function() Join(GridTrack.Repeat(3, GridTrack.Fixed(10)).Length, GridTrack.Repeat(2, GridTrack.Fixed(1), GridTrack.Fr()).Length, GridTrack.Fr(2, 5, 9).Unit, N(GridTrack.Fr(2, 5, 9).Minimum), GridTrack.Auto().Unit, GridTrack.MinContent().Unit, GridTrack.MaxContent().Unit, ErrorOf(Sub() GridTrack.Fixed(-1)))),
        ("layout-constraints", Function() Join(LayoutConstraint.AtMost(5).Mode, N(LayoutConstraint.Exactly(6).Size), LayoutConstraint.Unbounded.Mode, LayoutConstraint.MinContent.Mode, New LayoutSize(1, 2) = New LayoutSize With {.Width = 1, .Height = 2})),
        ("menu-models", Function()
            Dim item = New MenuItem("save", "Save", MenuShortcut.Primary("S", shift:=True))
            Dim menu = MenuItem.Submenu("file", "File", item, MenuItem.CreateSeparator())
            Return Join(menu.Items.Count, menu.Items(1).Separator, item.Enabled, item.Checked, item.Shortcut.Value.Modifiers = (KeyModifiers.Primary Or KeyModifiers.Shift), item.Shortcut.Value.Key)
        End Function),
        ("dialog-models", Function()
            Dim box = New MessageBoxOptions("Title", "Message")
            Dim files = New FileDialogOptions With {.Filters = {New FileDialogFilter("Pictures", "png.jpg")}}
            Return Join(box.Icon, box.Buttons.Count, New MessageBoxButton(1, "OK", isDefault:=True).Default, files.Filters(0).Pattern, files.Multiple, New FileDialogOptions With {.Title = Nothing}.Title = "")
        End Function),
        ("scrollbar-presets", Function()
            Dim bar = New Scrollbar(Scrollbar.Always) With {.Thickness = 20}
            Return Join(Scrollbar.Always.Visibility, Scrollbar.Hidden.Visibility, Scrollbar.Gutter.ReserveSpace, bar.Visibility, N(bar.Thickness), Scrollbar.Default = New Scrollbar(Scrollbar.Default), ErrorOf(Sub() Scrollbar.Default.Thickness = 5))
        End Function),
        ("key-modifiers", Function()
            Dim both = KeyModifiers.Ctrl Or KeyModifiers.Shift
            Return Join(both.HasCtrl, both.HasShift, both.HasAlt, both.HasFlag(KeyModifiers.Shift), (both And KeyModifiers.Shift) = KeyModifiers.Shift, KeyModifiers.None = Nothing, (Not KeyModifiers.Shift).HasShift)
        End Function)
    }
End Module

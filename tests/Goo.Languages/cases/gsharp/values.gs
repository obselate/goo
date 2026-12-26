package GooCases

import Goo
import System
import System.Numerics

shared class Values {
    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("color-formats", () -> Join(Color.Parse("#369").ToString(), Color.Parse("#336699").ToString(), Color.Parse("#33669980").A,
            Color.Parse("rgb(1, 2, 3)").B, Color.Parse("hsl(120, 100%, 50%)") == Color.Rgb(0, 255, 0), Color.Parse("red") == Color.Rgb(255, 0, 0))),
        ("color-bad-text", () -> Join(Error(() -> Color.Parse("nope")), Color.TryParse("#12", out _), Color.TryParse(nil, out _), Error(() -> Color.Parse(default(string))))),
        ("color-packing", () -> {
            let color = Color.Rgba(0x11, 0x22, 0x33, 0x44)
            return Join("${color.ToRgba32():x8}", "${color.ToArgb32():x8}", Color.FromRgba32(color.ToRgba32()) == color, Color.FromArgb32(color.ToArgb32()) == color)
        }),
        ("color-range", () -> Join(Color.Rgb(300, -5, 10).R, Color.Rgb(300, -5, 10).G, Color.Hex(0x336699, 0.5).A, Error(() -> Color.Hex(0x1000000)), Error(() -> Color.Oklch(0.5, -1, 0)))),
        ("color-models", () -> Join(Color.Hsl(240, 1, 0.5) == Color.Rgb(0, 0, 255), Color.Hsl(-120, 1, 0.5) == Color.Rgb(0, 0, 255), Color.Oklch(1, 0, 0) == Color.White, Color.Oklch(0, 0, 0) == Color.Black)),
        ("color-mix", () -> {
            let mix = Color.Lerp(Color.Black, Color.White, 0.5)
            return Join(mix.R, Color.Lerp(Color.Black, Color.White, 2) == Color.White, Color.Lerp(Color.Black, Color.White, -1) == Color.Black, Color.White.WithOpacity(0.5).A, Color.White.WithAlphaByte(7).A)
        }),
        ("color-vector", () -> Join(Color.White.ToVector4() == Vector4.One, Color.FromVector4(Vector4(1, 0, 0, 1)) == Color.Rgb(255, 0, 0), Color.Transparent.A)),
        ("length-formats", () -> Join(Length.Parse("12px") == 12, Length.Parse("12") == 12, Length.Parse("50%") == Length.Percent(50), Length.Parse("2em") == Length.Em(2),
            Length.Parse("1.5rem") == Length.Rem(1.5), Length.Parse("10vw") == Length.Vw(10), Length.Parse("10vh").Unit, Length.Parse("10vmin").Unit, Length.Parse("10vmax").Unit, Length.Parse("auto") == Length.Auto)),
        ("length-bad-text", () -> Join(Error(() -> Length.Parse("wide")), Length.TryParse("12 apples", out _), Length.TryParse(nil, out _))),
        ("length-math", () -> Join(N((Length.Px(10) + 5 - Length.Px(3)).Magnitude), N((Length.Em(2) * 3 / 2).Magnitude), N((-Length.Percent(20)).Magnitude), N(Length.Px(4).Negate().Magnitude),
            Error(() -> Length.Percent(100) - Length.Px(10)), Error(() -> Length.Auto + 1))),
        ("length-kinds", () -> Join(Length.Percent(5).IsPercent, Length.Auto.HasMagnitude, Length.MinContent.Unit, Length.MaxContent.Unit, Length.FitContent(200).Unit, Length.None.Unit, default(Length) == Length.None)),
        ("length-fit-limit", () -> Join(Error(() -> Length.FitContent(Length.Percent(50))), Error(() -> Length.FitContent(float64.PositiveInfinity)), N(Length.FitContent(200).Magnitude))),
        ("edges-order", EdgesOrder),
        ("edges-named", () -> Join(N(Edges.Horizontal(5).Left.Magnitude), Edges.Horizontal(5).Top == Length.None, N(Edges.Vertical(6).Bottom.Magnitude), N(Edges.Only(left: 7).Left.Magnitude), Edges.Only(left: 7).Right == Length.None,
            Edges(3) == 3, Edges(1, 2) == Edges(1, 2, 1, 2))),
        ("edges-of-colors", () -> {
            let edges = Edges[Color](Color.White, Color.Black)
            return Join(edges.Top == Color.White, edges.Left == Color.Black, Edges[Color].Vertical(Color.White).Top == Color.White, Edges[Color](Color.White) == Edges[Color](Color.White, Color.White))
        }),
        ("point-and-rect", PointAndRect),
        ("transform-parts", () -> Join(Transform.Identity == default, N(default(Transform).Scale), N(Transform.Rotation(30).Rotate), N(Transform.Scaling(2, 3).ScaleY), N(Transform.Skew(4, 5).SkewX), N(Transform.Translation(6, Length.Percent(7)).TranslateY.Magnitude))),
        ("gradient-rules", () -> Join(Error(() -> LinearGradient(Color.White)), Error(() -> LinearGradient(GradientStop(0.5, Color.White), GradientStop(0.2, Color.Black))),
            N(LinearGradient(Color.White, Color.Black).Angle), LinearGradient(90, Color.White, Color.Black) == LinearGradient(90, Color.White, Color.Black), LinearGradient(Color.White, Color.Black, Color.White).Stops[1].Offset)),
        ("radial-gradient-rules", () -> {
            let gradient = RadialGradient(Color.White, Color.Black)
            return Join(N(gradient.CenterX), N(gradient.CenterY), N(gradient.Radius), Error(() -> RadialGradient(0.5, 0.5, 0, Color.White, Color.Black)), Error(() -> RadialGradient(2, 0.5, 0.5, Color.White, Color.Black)))
        }),
        ("paint-kinds", () -> Join(Paint(Color.White).Color == Color.White, Paint.CurrentColor.IsCurrentColor, Paint.None == default, Paint(LinearGradient(Color.White, Color.Black)).Gradient != nil, Paint(Color.Rgba(0, 0, 0, 128)).WithOpacity(0.5).Color.A)),
        ("stroke-defaults", () -> {
            let stroke = Stroke(Color.White)
            return Join(N(stroke.Width), N(stroke.MiterLimit), stroke.Cap, stroke.Join, stroke.VectorEffect, N(Stroke.None.Width), N(Stroke.Dashed(Color.White, 2, []float64{4, 2}, 1).DashOffset), Stroke.Dashed(Color.White, 2, []float64{4, 2}).Dashes!!.Count)
        }),
        ("shadow-values", () -> {
            let box = BoxShadow(1, 2, 3, Color.Black, 4, true)
            let text = TextShadow(1, 2, 3, Color.Black)
            return Join(N(box.OffsetX), N(box.OffsetY), N(box.Blur), N(box.Spread), box.Inset, N(text.Blur), text == TextShadow{ OffsetX: 1, OffsetY: 2, Blur: 3, Color: Color.Black })
        }),
        ("path-view-box", () -> {
            let tight = VectorPath.Parse("M2 3 H12 V8 Z")
            let framed = VectorPath.Parse("M2 3 H12 V8 Z", 24, 24)
            return Join(N(tight.ViewBoxX), N(tight.ViewBoxY), N(tight.ViewBoxWidth), N(tight.ViewBoxHeight), N(framed.ViewBoxX), N(framed.ViewBoxWidth), N(VectorPath.Parse("M0 0 H1 V1", ElementRect(-5, 0, 10, 10)).ViewBoxX))
        }),
        ("path-bad-text", () -> Join(Error(() -> VectorPath.Parse("M0 0 L")), VectorPath.TryParse("M0 0 X", out _), VectorPath.TryParse(nil, out _), VectorPath.TryParse("M0 0 H5 V5 Z", out _))),
        ("path-shapes", () -> Join(N(VectorPath.Rect(20, 10).ViewBoxWidth), N(VectorPath.Circle().ViewBoxWidth / VectorPath.Circle().ViewBoxHeight), Error(() -> VectorPath.Polygon(2)), Error(() -> VectorPath.Star(1)), VectorPath.Empty == default)),
        ("text-ranges", () -> {
            let text = TextRange(3, 4)
            let position TextPosition = 5
            return Join(text.End, position.Offset, position.Affinity, TextSelection(1, 2) == TextSelection(TextPosition(1), TextPosition(2)), TextStyleRange(1, 2, Style{}, "a").Key, TextStyleRange("b", 1, 2, Style{}).Range == TextRange(1, 2))
        }),
        ("grid-tracks", () -> Join(GridTrack.Repeat(3, GridTrack.Fixed(10)).Length, GridTrack.Repeat(2, GridTrack.Fixed(1), GridTrack.Fr()).Length, GridTrack.Fr(2, 5, 9).Unit, N(GridTrack.Fr(2, 5, 9).Minimum), GridTrack.Auto().Unit, GridTrack.MinContent().Unit, GridTrack.MaxContent().Unit, Error(() -> GridTrack.Fixed(-1)))),
        ("layout-constraints", () -> Join(LayoutConstraint.AtMost(5).Mode, N(LayoutConstraint.Exactly(6).Size), LayoutConstraint.Unbounded.Mode, LayoutConstraint.MinContent.Mode, LayoutSize(1, 2) == LayoutSize{ Width: 1, Height: 2 })),
        ("menu-models", () -> {
            let item = MenuItem("save", "Save", MenuShortcut.Primary("S", shift: true))
            let menu = MenuItem.Submenu("file", "File", item, MenuItem.CreateSeparator())
            return Join(menu.Items.Count, menu.Items[1].Separator, item.Enabled, item.Checked, item.Shortcut!!.Modifiers == (KeyModifiers.Primary | KeyModifiers.Shift), item.Shortcut!!.Key)
        }),
        ("dialog-models", () -> {
            let box = MessageBoxOptions("Title", "Message")
            let files = FileDialogOptions{ Filters: []FileDialogFilter{ FileDialogFilter("Pictures", "png.jpg") } }
            return Join(box.Icon, box.Buttons.Count, MessageBoxButton(1, "OK", isDefault: true).Default, files.Filters[0].Pattern, files.Multiple, FileDialogOptions{ Title: default(string) }.Title == "")
        }),
        ("scrollbar-presets", () -> {
            let bar = Scrollbar(Scrollbar.Always){ Thickness = 20 }
            return Join(Scrollbar.Always.Visibility, Scrollbar.Hidden.Visibility, Scrollbar.Gutter.ReserveSpace, bar.Visibility, N(bar.Thickness), Scrollbar.Default == Scrollbar(Scrollbar.Default), Error(() -> { Scrollbar.Default.Thickness = 5 }))
        }),
        ("key-modifiers", () -> {
            let both = KeyModifiers.Ctrl | KeyModifiers.Shift
            return Join(both.HasCtrl, both.HasShift, both.HasAlt, both.HasFlag(KeyModifiers.Shift), (both & KeyModifiers.Shift) == KeyModifiers.Shift, KeyModifiers.None == default, (~KeyModifiers.Shift).HasShift)
        }),
    }
}

func EdgesOrder() string {
    let (top, right, bottom, left) = Edges(1, 2, 3, 4)
    let pair = Edges(1, 2)
    let three = Edges(1, 2, 3)
    return Join(N(top.Magnitude), N(right.Magnitude), N(bottom.Magnitude), N(left.Magnitude), "|", N(pair.Top.Magnitude), N(pair.Left.Magnitude), "|", N(three.Bottom.Magnitude), N(three.Right.Magnitude))
}

func PointAndRect() string {
    let rect = ElementRect(10, 20, 30, 40)
    let (x, y) = Point(1, 2)
    return Join(N(rect.Right), N(rect.Bottom), rect.Contains(Point(10, 20)), rect.Contains(Point(40, 20)), N(x + y), Point(1, 2) == Point{ X: 1, Y: 2 })
}

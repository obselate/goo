module Values

open System.Numerics
open Goo
open type Kit

let cases : (string * (unit -> string)) list = [
    "color-formats", fun () ->
        Join(Color.Parse "#369", Color.Parse "#336699", (Color.Parse "#33669980").A, (Color.Parse "rgb(1, 2, 3)").B,
            Color.Parse "hsl(120, 100%, 50%)" = Color.Rgb(0, 255, 0), Color.Parse "red" = Color.Rgb(255, 0, 0))
    "color-bad-text", fun () ->
        Join(Error(fun () -> Color.Parse "nope"), fst (Color.TryParse "#12"), fst (Color.TryParse(null: string)), Error(fun () -> Color.Parse(null: string)))
    "color-packing", fun () ->
        let color = Color.Rgba(0x11, 0x22, 0x33, 0x44)
        Join(color.ToRgba32().ToString "x8", color.ToArgb32().ToString "x8", Color.FromRgba32(color.ToRgba32()) = color, Color.FromArgb32(color.ToArgb32()) = color)
    "color-range", fun () ->
        Join(Color.Rgb(300, -5, 10).R, Color.Rgb(300, -5, 10).G, Color.Hex(0x336699, 0.5).A, Error(fun () -> Color.Hex 0x1000000), Error(fun () -> Color.Oklch(0.5, -1.0, 0.0)))
    "color-models", fun () ->
        Join(Color.Hsl(240.0, 1.0, 0.5) = Color.Rgb(0, 0, 255), Color.Hsl(-120.0, 1.0, 0.5) = Color.Rgb(0, 0, 255),
            Color.Oklch(1.0, 0.0, 0.0) = Color.White, Color.Oklch(0.0, 0.0, 0.0) = Color.Black)
    "color-mix", fun () ->
        let mix = Color.Lerp(Color.Black, Color.White, 0.5)
        Join(mix.R, Color.Lerp(Color.Black, Color.White, 2.0) = Color.White, Color.Lerp(Color.Black, Color.White, -1.0) = Color.Black,
            Color.White.WithOpacity(0.5).A, Color.White.WithAlphaByte(7uy).A)
    "color-vector", fun () ->
        Join(Color.White.ToVector4() = Vector4.One, Color.FromVector4(Vector4(1f, 0f, 0f, 1f)) = Color.Rgb(255, 0, 0), Color.Transparent.A)
    "length-formats", fun () ->
        Join(Length.Parse "12px" = Length.Px 12.0, Length.Parse "12" = Length.Px 12.0, Length.Parse "50%" = Length.Percent 50.0, Length.Parse "2em" = Length.Em 2.0,
            Length.Parse "1.5rem" = Length.Rem 1.5, Length.Parse "10vw" = Length.Vw 10.0, (Length.Parse "10vh").Unit, (Length.Parse "10vmin").Unit,
            (Length.Parse "10vmax").Unit, Length.Parse "auto" = Length.Auto)
    "length-bad-text", fun () ->
        Join(Error(fun () -> Length.Parse "wide"), fst (Length.TryParse "12 apples"), fst (Length.TryParse(null: string)))
    "length-math", fun () ->
        Join(N((Length.Px 10.0 + Length.Px 5.0 - Length.Px 3.0).Magnitude), N((Length.Em 2.0 * 3.0 / 2.0).Magnitude), N((-Length.Percent 20.0).Magnitude),
            N((Length.Px 4.0).Negate().Magnitude), Error(fun () -> Length.Percent 100.0 - Length.Px 10.0), Error(fun () -> Length.Auto + Length.Px 1.0))
    "length-kinds", fun () ->
        Join((Length.Percent 5.0).IsPercent, Length.Auto.HasMagnitude, Length.MinContent.Unit, Length.MaxContent.Unit, Length.FitContent(200.0).Unit, Length.None.Unit, Length() = Length.None)
    "length-fit-limit", fun () ->
        Join(Error(fun () -> Length.FitContent(Length.Percent 50.0)), Error(fun () -> Length.FitContent infinity), N(Length.FitContent(200.0).Magnitude))
    "edges-order", fun () ->
        let mutable top, right, bottom, left = Length(), Length(), Length(), Length()
        Edges(1.0, 2.0, 3.0, 4.0).Deconstruct(&top, &right, &bottom, &left)
        let pair = Edges(1.0, 2.0)
        let three = Edges(1.0, 2.0, 3.0)
        Join(N top.Magnitude, N right.Magnitude, N bottom.Magnitude, N left.Magnitude, "|", N pair.Top.Magnitude, N pair.Left.Magnitude, "|", N three.Bottom.Magnitude, N three.Right.Magnitude)
    "edges-named", fun () ->
        Join(N(Edges.Horizontal(5.0).Left.Magnitude), Edges.Horizontal(5.0).Top = Length.None, N(Edges.Vertical(6.0).Bottom.Magnitude), N(Edges.Only(left = 7.0).Left.Magnitude),
            Edges.Only(left = 7.0).Right = Length.None, Edges(3.0) = Edges.op_Implicit 3, Edges(1.0, 2.0) = Edges(1.0, 2.0, 1.0, 2.0))
    "edges-of-colors", fun () ->
        let edges = Edges<Color>(Color.White, Color.Black)
        Join(edges.Top = Color.White, edges.Left = Color.Black, Edges<Color>.Vertical(Color.White).Top = Color.White, Edges<Color>(Color.White) = Edges<Color>(Color.White, Color.White))
    "point-and-rect", fun () ->
        let rect = ElementRect(10.0, 20.0, 30.0, 40.0)
        let mutable x, y = 0.0, 0.0
        Point(1.0, 2.0).Deconstruct(&x, &y)
        Join(N rect.Right, N rect.Bottom, rect.Contains(Point(10.0, 20.0)), rect.Contains(Point(40.0, 20.0)), N(x + y), Point(1.0, 2.0) = Point(X = 1.0, Y = 2.0))
    "transform-parts", fun () ->
        Join(Transform.Identity = Unchecked.defaultof<Transform>, N Unchecked.defaultof<Transform>.Scale, N(Transform.Rotation(30.0).Rotate), N(Transform.Scaling(2.0, 3.0).ScaleY),
            N(Transform.Skew(4.0, 5.0).SkewX), N(Transform.Translation(6.0, Length.Percent 7.0).TranslateY.Magnitude))
    "gradient-rules", fun () ->
        Join(Error(fun () -> LinearGradient(Color.White)), Error(fun () -> LinearGradient(GradientStop(0.5, Color.White), GradientStop(0.2, Color.Black))),
            N(LinearGradient(Color.White, Color.Black).Angle), LinearGradient(90.0, Color.White, Color.Black) = LinearGradient(90.0, Color.White, Color.Black),
            LinearGradient(Color.White, Color.Black, Color.White).Stops[1].Offset)
    "radial-gradient-rules", fun () ->
        let gradient = RadialGradient(Color.White, Color.Black)
        Join(N gradient.CenterX, N gradient.CenterY, N gradient.Radius, Error(fun () -> RadialGradient(0.5, 0.5, 0.0, Color.White, Color.Black)),
            Error(fun () -> RadialGradient(2.0, 0.5, 0.5, Color.White, Color.Black)))
    "paint-kinds", fun () ->
        let paint = Paint(LinearGradient(Color.White, Color.Black))
        Join(Paint(Color.White).Color = Color.White, Paint.CurrentColor.IsCurrentColor, Paint.None = Paint(), not (isNull paint.Gradient), Paint(Color.Rgba(0, 0, 0, 128)).WithOpacity(0.5).Color.A)
    "stroke-defaults", fun () ->
        let stroke = Stroke(Color.White)
        Join(N stroke.Width, N stroke.MiterLimit, stroke.Cap, stroke.Join, stroke.VectorEffect, N Stroke.None.Width,
            N(Stroke.Dashed(Color.White, 2.0, [| 4.0; 2.0 |], 1.0).DashOffset), Stroke.Dashed(Color.White, 2.0, [| 4.0; 2.0 |]).Dashes.Count)
    "shadow-values", fun () ->
        let box = BoxShadow(1.0, 2.0, 3.0, Color.Black, 4.0, true)
        let text = TextShadow(1.0, 2.0, 3.0, Color.Black)
        Join(N box.OffsetX, N box.OffsetY, N box.Blur, N box.Spread, box.Inset, N text.Blur, (text = TextShadow(OffsetX = 1.0, OffsetY = 2.0, Blur = 3.0, Color = Color.Black)))
    "path-view-box", fun () ->
        let tight = VectorPath.Parse "M2 3 H12 V8 Z"
        let framed = VectorPath.Parse("M2 3 H12 V8 Z", 24.0, 24.0)
        Join(N tight.ViewBoxX, N tight.ViewBoxY, N tight.ViewBoxWidth, N tight.ViewBoxHeight, N framed.ViewBoxX, N framed.ViewBoxWidth,
            N(VectorPath.Parse("M0 0 H1 V1", ElementRect(-5.0, 0.0, 10.0, 10.0)).ViewBoxX))
    "path-bad-text", fun () ->
        Join(Error(fun () -> VectorPath.Parse "M0 0 L"), fst (VectorPath.TryParse "M0 0 X"), fst (VectorPath.TryParse(null: string)), fst (VectorPath.TryParse "M0 0 H5 V5 Z"))
    "path-shapes", fun () ->
        Join(N(VectorPath.Rect(20.0, 10.0).ViewBoxWidth), N(VectorPath.Circle().ViewBoxWidth / VectorPath.Circle().ViewBoxHeight), Error(fun () -> VectorPath.Polygon 2),
            Error(fun () -> VectorPath.Star 1), VectorPath.Empty = VectorPath())
    "text-ranges", fun () ->
        let range = TextRange(3, 4)
        let position = TextPosition.op_Implicit 5
        Join(range.End, position.Offset, position.Affinity, TextSelection(1, 2) = TextSelection(TextPosition 1, TextPosition 2),
            TextStyleRange(1, 2, Style(), "a").Key, TextStyleRange("b", 1, 2, Style()).Range = TextRange(1, 2))
    "grid-tracks", fun () ->
        Join(GridTrack.Repeat(3, GridTrack.Fixed 10.0).Length, GridTrack.Repeat(2, GridTrack.Fixed 1.0, GridTrack.Fr()).Length, GridTrack.Fr(2.0, 5.0, 9.0).Unit,
            N(GridTrack.Fr(2.0, 5.0, 9.0).Minimum), GridTrack.Auto().Unit, GridTrack.MinContent().Unit, GridTrack.MaxContent().Unit, Error(fun () -> GridTrack.Fixed -1.0))
    "layout-constraints", fun () ->
        Join(LayoutConstraint.AtMost(5.0).Mode, N(LayoutConstraint.Exactly(6.0).Size), LayoutConstraint.Unbounded.Mode, LayoutConstraint.MinContent.Mode,
            LayoutSize(1.0, 2.0) = LayoutSize(1.0, Height = 2.0))
    "menu-models", fun () ->
        let item = MenuItem("save", "Save", MenuShortcut.Primary("S", shift = true))
        let menu = MenuItem.Submenu("file", "File", item, MenuItem.CreateSeparator())
        Join(menu.Items.Count, menu.Items[1].Separator, item.Enabled, item.Checked, item.Shortcut.Value.Modifiers = (KeyModifiers.Primary ||| KeyModifiers.Shift), item.Shortcut.Value.Key)
    "dialog-models", fun () ->
        let box = MessageBoxOptions("Title", "Message")
        let files = FileDialogOptions(Filters = [| FileDialogFilter("Pictures", "png.jpg") |])
        Join(box.Icon, box.Buttons.Count, MessageBoxButton(1, "OK", isDefault = true).Default, files.Filters[0].Pattern, files.Multiple, FileDialogOptions(Title = null).Title = "")
    "scrollbar-presets", fun () ->
        let bar = Scrollbar(Scrollbar.Always, Thickness = 20.0)
        Join(Scrollbar.Always.Visibility, Scrollbar.Hidden.Visibility, Scrollbar.Gutter.ReserveSpace, bar.Visibility, N bar.Thickness,
            Scrollbar.Default = Scrollbar(Scrollbar.Default), Error(fun () -> Scrollbar.Default.Thickness <- 5.0))
    "key-modifiers", fun () ->
        let both = KeyModifiers.Ctrl ||| KeyModifiers.Shift
        Join(both.HasCtrl, both.HasShift, both.HasAlt, both.HasFlag KeyModifiers.Shift, (both &&& KeyModifiers.Shift) = KeyModifiers.Shift,
            KeyModifiers.None = KeyModifiers(), KeyModifiers.Shift.Complement().HasShift)
]

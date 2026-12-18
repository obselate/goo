package GooGallery

import Goo
import System
import System.Collections.Generic

internal func pct(v float64) Length -> Length.Percent(v)

internal func rgb(r uint8, g uint8, b uint8) Color -> Color.Rgb(r, g, b)

internal func rgba(r uint8, g uint8, b uint8, a uint8) Color -> Color.Rgba(r, g, b, a)

internal func hEdges(h float64, v float64 = 0) Edges -> Edges{Left: h, Right: h, Top: v, Bottom: v}

internal func absFill(
    bg Color,
    children List[Blob],
    key string? = nil,
    r float64 = 0,
    clip bool = false
) Container -> Container{
    Key: key,
    Position: PositionType.Absolute,
    Left: 0,
    Top: 0,
    Right: 0,
    Bottom: 0,
    BorderRadius: r,
    BackgroundColor: bg,
    Children: children,
    OverflowX: clip ? Overflow.Hidden : Overflow.Visible,
    OverflowY: clip ? Overflow.Hidden : Overflow.Visible,
}

internal func centerBox(
    w Length,
    h Length,
    bg Color,
    child Blob,
    r float64 = 0,
    border Color? = nil
) Container -> Container{
    Width: w,
    Height: h,
    BorderRadius: r,
    BackgroundColor: bg,
    BorderWidth: border != nil ? 1 : 0,
    BorderColor: border ?? Color.Transparent,
    AlignItems: AlignItems.Center,
    JustifyContent: JustifyContent.Center,
    child,
}

internal func betweenRow(left Blob, right Blob) Row -> Row{
    AlignItems: AlignItems.Center,
    JustifyContent: JustifyContent.SpaceBetween,
    left,
    right,
}

internal func iconRow(
    icon string,
    iconSize float64,
    iconColor Color,
    label string,
    fontSize float64,
    textColor Color,
    weight int32 = 600,
    gap float64 = 4
) Row -> Row{
    Gap: gap,
    AlignItems: AlignItems.Center,
    GalleryTheme.Icon(icon, iconSize, iconColor),
    GalleryTheme.Txt(label, fontSize, textColor, weight),
}

class GalleryTheme {
    shared {
        let Background Color = rgb(10, 10, 11)
        let Surface Color = rgb(15, 15, 17)
        let SurfaceRaised Color = rgb(24, 24, 27)
        let Border Color = rgb(39, 39, 42)
        let BorderStrong Color = rgb(63, 63, 70)
        let Ink Color = rgb(250, 250, 250)
        let InkMuted Color = rgb(161, 161, 170)
        let InkSubtle Color = rgb(113, 113, 122)
        let Accent Color = rgb(99, 102, 241)
        let AccentMuted Color = rgb(30, 27, 75)
        let AccentStrong Color = rgb(129, 140, 248)
        let SidebarBackground Color = rgb(13, 13, 15)
        let StageBackground Color = rgb(8, 8, 9)
        let White Color = rgb(255, 255, 255)
        let HoverSurface Color = rgb(36, 36, 42)
        let FastTransition TimeSpan = TimeSpan.FromMilliseconds(100.0)
        let AccentFocus Style = Style{OutlineWidth: 1, OutlineColor: AccentStrong}
        let Full Length = pct(100)

        const GalleryFontFamily string = "Space Grotesk"
        const ElementFontFamily string = "Vend Sans"
        const IconFamily string = "Material Symbols Rounded"
        const IconMinimize string = "\uE15B"
        const IconMaximize string = "\uE3C6"
        const IconCheck string = "\uE5CA"
        const IconClose string = "\uE5CD"
        const IconExpandLess string = "\uE5CE"
        const IconExpandMore string = "\uE5CF"
        const IconInfo string = "\uE88E"
        const IconViewList string = "\uE8EF"
        const IconVerticalSplit string = "\uE949"
        const IconGridView string = "\uE9B0"
        const IconBolt string = "\uEA0B"
        const IconRestart string = "\uF053"

        let Breakpoint float64 = 1180.0
        let RailWide float64 = 184.0
        let RailCompact float64 = 72.0
        let PadWide float64 = 56.0
        let PadCompact float64 = 32.0
        let MaxContent float64 = 1120.0

        func Smooth(t float64) float64 -> t * t * (3.0 - 2.0 * t)

        func Lerp(a float64, b float64, t float64) float64 -> a + (b - a) * t

        func LerpPt(a Point, b Point, t float64) Point -> Point{X: Lerp(a.X, b.X, t), Y: Lerp(a.Y, b.Y, t)}

        func PointerUv(handle ElementHandle, e PointerEvent) Point {
            let box = handle.BorderBox
            return Point{
                X: Math.Clamp(e.Position.X / Math.Max(box.Width, 1.0), 0.0, 1.0),
                Y: Math.Clamp(e.Position.Y / Math.Max(box.Height, 1.0), 0.0, 1.0),
            }
        }

        func Txt(content string, size float64, color Color, weight int32 = 400) Text ->
        Text{Content: content, FontSize: size, FontWeight: weight, Color: color}

        func Mono(content string, size float64, color Color, weight int32 = 400) Text ->
        Text{Content: content, FontFamily: "monospace", FontSize: size, FontWeight: weight, Color: color}

        func SpecimenName(content string) Text -> Text{
            Content: content,
            FontSize: 13,
            FontWeight: 600,
            LetterSpacing: 0.4,
            TextTransform: TextTransform.Uppercase,
            Color: InkMuted,
        }

        func Hint(content string) Text -> Text{
            Key: "spec-hint",
            Content: content,
            Width: Full,
            FontSize: 12,
            Color: InkMuted,
            FlexShrink: 0.0,
            TransitionDuration: FastTransition,
        }

        func Icon(content string, size float64, color Color) Text -> Text{
            Content: content,
            FontFamily: IconFamily,
            FontSize: size,
            FontWeight: 400,
            Color: color,
            TextAlign: TextAlign.Center,
        }

        func Frame(children List[Blob]) Container -> Container{
            Width: Full,
            Height: Full,
            MinWidth: 0,
            MinHeight: 0,
            FlexGrow: 1.0,
            FlexShrink: 1.0,
            BackgroundColor: Surface,
            BorderWidth: 1,
            BorderColor: Border,
            BorderRadius: 12,
            Padding: 20,
            FlexDirection: FlexDirection.Column,
            Gap: 12,
            Children: children,
        }

        func GhostButton(content string, onClick Action) Button -> ClickBtn(
            SurfaceRaised,
            Border,
            onClick,
            Txt(content, 13, Ink, 600),
            border: Border,
            hoverBorder: BorderStrong,
            focusColor: BorderStrong,
            radius: 8,
            pad: 10
        )

        func ChoiceBtn(
            label string,
            active bool,
            onClick Action,
            height float64 = 24,
            padX float64 = 8,
            radius float64 = 4,
            fontSize float64 = 11,
            mutedInactive bool = false,
            activeScale bool = false
        ) Button {
            let b = ClickBtn(
                active ? Accent : SurfaceRaised,
                active ? Accent : HoverSurface,
                onClick,
                Txt(label, fontSize, active ? White : (mutedInactive ? InkMuted : Ink), active ? 700 : 500),
                border: active ? AccentStrong : Border,
                hoverBorder: active ? AccentStrong : BorderStrong,
                radius: radius,
                height: height,
                padX: padX
            )
            if activeScale {
                b.ActiveStyle = Style{Transform: Transform{Scale: 0.96}}
            }
            return b
        }

        func ClickBtn(
            bg Color,
            hoverBg Color,
            onClick Action,
            child Blob,
            border Color? = nil,
            hoverBorder Color? = nil,
            focusColor Color? = nil,
            radius float64 = 4,
            width float64 = 0,
            height float64 = 0,
            padX float64 = 0,
            pad float64 = 0
        ) Button -> Button{
            Width: width > 0 ? width : Length.Auto,
            Height: height > 0 ? height : Length.Auto,
            Padding: pad > 0 ? hEdges(pad, pad) : padX > 0 ? hEdges(padX) : Edges{},
            BorderRadius: radius,
            BackgroundColor: bg,
            BorderWidth: border != nil ? 1 : 0,
            BorderColor: border ?? Color.Transparent,
            Cursor: Cursor.Pointer,
            Focusable: true,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            TransitionDuration: FastTransition,
            HoverStyle: Style{BackgroundColor: hoverBg, BorderColor: hoverBorder ?? (border ?? Color.Transparent)},
            FocusStyle: Style{OutlineWidth: 1, OutlineColor: focusColor ?? AccentStrong},
            OnClick: onClick,
            child,
        }
    }
}

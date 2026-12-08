# Style

## Gradient stops

Gradients accept two or more ordered stops. Repeated offsets create hard edges.
Interpolation uses premultiplied encoded sRGB, including stop alpha and element opacity.

## Compose reusable styles and themes

`Style.BasedOn` copies another style's ordered declarations at its exact declaration position. Declarations written afterward win, as in `Container{ BasedOn: CardStyle, BackgroundColor: selectedColor }`. The destination does not retain the source Style or share its declaration log.

`Theme` inherits `Style` and supplies a window-wide or subtree-scoped style cascade (`Window.Theme`, `Window.ThemeMode`, `Window.ThemeTransition`, `Theme.Dark`, `Theme.HighContrast`, `Theme.Read()`, `Theme.Scope(theme, build)`). Configure per-element default styles (`Theme.Button`, `Theme.Container`, `Theme.Text`, `Theme.TextEntry`, `Theme.TextEditor`, `Theme.Shape`, `Theme.Svg`, `Theme.Image`, `Theme.Portal`, `Theme.Virtual`), named classes (`Theme.SetClass("primary", style)` + `Element.Class`), custom tokens (`SetColor`/`GetColor`/`SetMetric`/`GetMetric`), and element-level `Element.DefaultStyle`.

`BackgroundGradient: nil` is an explicit clear declaration. It removes an earlier composed or lower-state gradient while preserving `BackgroundColor`. Omitting `BackgroundGradient` leaves the earlier declaration in effect.

Use `HoverStyle`, `ActiveStyle`, `FocusStyle`, and `DisabledStyle` for interaction states, `OverflowFade` for scroll-edge fades, and `TextTrimming.Fade` for overflowing `NoWrap` or `TextMaxLines` text. Parse color strings with `Color.Parse("#fff")` or `Color.TryParse(text, out var color)`.

`AccessibilityName` and `AccessibilityRole` change one field without replacing the other accessibility fields. A later `Accessibility` declaration replaces the whole declaration.

## Transition declared values

```gsharp
Container{
    OutlineWidth: 1, OutlineColor: Color.Black,
    TransitionMs: 180,
    TransitionProperties: []TransitionProperty{
        TransitionProperty.OutlineWidth, TransitionProperty.OutlineColor},
    HoverStyle: Style{OutlineWidth: 3, OutlineColor: Color.White},
}
```

`TransitionMs`, `TransitionDelayMs` and `TransitionEasing` apply to declared values. Omitted `TransitionProperties` selects `All`. `LayoutTransition` owns computed position and size instead.

| Values | Selectors and interpolation |
| --- | --- |
| Outline width, color and offset | `OutlineWidth`, `OutlineColor`, `OutlineOffset` |
| Glyph stroke width and color | `TextStrokeWidth`, `TextStrokeColor` |
| Text shadow stacks | `TextShadow`. Counts must match, including transparent shadows. Otherwise the stack changes at once. An empty stack clears it. |
| Background gradients | `BackgroundGradient`. Gradient type and stop count must match. Geometry, stop positions and colors interpolate. Other changes, including nil, are discrete. |
| Backdrop blur radius | `BackdropBlur` |
| Shape geometry and paint | `ShapeFill`, `ShapeStroke`, `ShapeCornerRadius`, `StrokeStart`, `StrokeEnd`, `MiterLimit`. These select `Shape`, `Paint`, and `Stroke` declarations. |
| Dash pattern | `DashOffset`, `DashIntervals`. Intervals interpolate pairwise when normalized counts match. Other interval changes are discrete. Offset is independent. |
| Control and overlay paint | `CaretColor`, `SelectionColor`, `PlaceholderColor`, `LineNumberColor`, `CurrentLineColor`, `Scrim`, `OverflowFade`. `SelectionColor` applies to `TextEditor`, `TextEntry`, and selectable `Text`. |

Shape, dash and editor declarations use the same style sampler when they change between builds. Retargets start from the displayed values. Reduced motion snaps. Working gradient, shadow and dash storage is allocated when a target changes, not on each tick. Declared input objects are not mutated.

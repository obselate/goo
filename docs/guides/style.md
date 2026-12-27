# Style

## Gradient stops

Gradients accept two or more ordered stops. Repeated offsets create hard edges.
Interpolation uses premultiplied encoded sRGB, including stop alpha and element opacity.

## Compose reusable styles and themes

Apply a reusable `Style` to an element through `Element.Style` (`Container{ Style: CardStyle, BackgroundColor: selectedColor }`). Declarations on the element override declarations from `Element.Style`.

To derive one `Style` or `Theme` from another, use `Style.BasedOn` or `Theme.BasedOn` (order-independent). The source is shared, not copied. `style.With(over)` returns a new style with the declarations of `over` on top. `nil` adds nothing.

The most specific value wins, in any order of lines:

- On one element or style, a part wins over its shorthand: `PaddingStart` over `Padding`, `RowGap` over `Gap`, `FlexGrow` over `Flex`, `OverflowX` over `Overflow`. `Start` and `End` win over `Left` and `Right`.
- Between layers, the higher layer wins, also with a shorthand over a part or `BackgroundColor` over `BackgroundGradient`: the element, its `Style`, the `BasedOn` of that style, the `Theme`.
- `nil` removes only the value of that property. The other declarations of the element stay.

An edit of a style shows in every element and style that uses it, until `Build` returns. After that, the edit throws.

`Theme` inherits `Style` and supplies a window-wide or subtree-scoped style cascade (`Window.Theme`, `Window.ThemeMode`, `Window.ThemeTransition`, `Theme.Dark`, `Theme.HighContrast`, `Theme.Read()`, `Theme.Scope(theme, build)`). Configure per-element default styles (`Theme.Button`, `Theme.Container`, `Theme.Text`, `Theme.TextEntry`, `Theme.TextEditor`, `Theme.Shape`, `Theme.Svg`, `Theme.Image`, `Theme.Portal`, `Theme.Virtual`, `Theme.GpuSurface`), named classes (`Theme.SetClass("primary", style)` + `Element.Class`), typed custom tokens (`ThemeKey[T]` with `With`, `Get`, `Has`; `With` returns a new theme and leaves the original unchanged, and `Get` throws for a value that is not set when the key has no default value) and untyped tokens (`SetColor`/`GetColor`/`SetMetric`/`GetMetric`), plus element-level `Element.DefaultStyle`.

Use `None` to remove an inherited value. `nil` means not set. Base a style on `Style.None` to replace the inherited style.

```gsharp
let plain = Theme{ BasedOn: appTheme, Button: Style.None }
let outlined = Theme{ BasedOn: appTheme, Button: Style{ BasedOn: Style.None, BorderWidth: Edges(1) } }

Button{ Style: Style.None }
Button{ HoverStyle: Style.None, BackgroundGradient: Gradient.None }
Container{ BackgroundImageSource: ImageSource.None, Shader: Shader.None }
Shape{ Path: icon, Fill: Paint.None, Stroke: Stroke.None }
```

Use `HoverStyle`, `ActiveStyle`, `FocusStyle`, and `DisabledStyle` for interaction states, `OverflowFade` for scroll-edge fades, and `TextTrimming.Fade` for overflowing `NoWrap` or `TextMaxLines` text. Parse color strings with `Color.Parse("#fff")` or `Color.TryParse(text, out var color)`.

`AccessibilityName` and `AccessibilityRole` change one field without replacing the other accessibility fields. They win over `Accessibility` in any order.

## Font lookup and fallback chains

`FontFamily` accepts either a single family name or a CSS-style comma-separated fallback list (for example `"Inter, Segoe UI, Noto Sans, sans-serif"`). Write names without quotes, also when they contain spaces.

Goo resolves each family in order across:

1. Registered application fonts (`FontSource.FromPath`, `FontSource.FromMemory`, registered via `font.Register()` or `Theme.Fonts`), matching family name, weight, and italic style.
2. Installed fonts. On desktop Goo matches the file names in the system and user font folders. On Android it uses the system font matcher. The generic names `sans-serif`, `system-ui`, and `monospace` work on both. `serif` works only on Android.
3. Per-cluster glyph fallback when the primary face lacks a character (for example CJK, symbols, or emoji).

Register bundled fonts once at startup or attach them to `Theme.Fonts` (and dispose caller-owned `FontSource` objects only when no window uses them). Use `Text.Measure(text, style, maxWidth)` to measure shaped text without mounting a window.

## Reusable scrollbar styles

`Scrollbar` is immutable once received by Goo. Reuse one configured `Scrollbar` instance across multiple elements, share it through `Style` or `Theme`, or derive a variant with the copy constructor `Scrollbar(basedOn)`:

```gsharp
let thinBar = Scrollbar{
    Visibility: ScrollbarVisibility.Auto,
    Thickness: 8,
    ThumbThickness: 6,
    Radius: 3,
    HideDelay: TimeSpan.FromMilliseconds(900),
    FadeDuration: TimeSpan.FromMilliseconds(180),
}
let alwaysBar = Scrollbar(thinBar){ .Visibility: ScrollbarVisibility.Always }
```

Assign `Scrollbar` (both axes), `ScrollbarX`, or `ScrollbarY` on `Container`, `Row`, `Column`, `Button`, `Portal`, `TextEditor`, `Virtual`, or a reusable `Style`.

## Transition declared values

```gsharp
Container{
    OutlineWidth: 1, OutlineColor: Color.Black,
    TransitionDuration: TimeSpan.FromMilliseconds(180),
    TransitionProperties: []TransitionProperty{
        TransitionProperty.OutlineWidth, TransitionProperty.OutlineColor},
    HoverStyle: Style{OutlineWidth: 3, OutlineColor: Color.White},
}
```

`TransitionDuration`, `TransitionDelay`, and `TransitionEasing` apply to declared values. Omitted `TransitionProperties` selects `All`. In `HoverStyle` and the other state styles they apply to the change into that state, as in CSS. `LayoutTransition` owns computed position and size instead.

| Values | Selectors and interpolation |
| --- | --- |
| Outline width, color and offset | `OutlineWidth`, `OutlineColor`, `OutlineOffset` |
| Glyph stroke width and color | `TextStrokeWidth`, `TextStrokeColor` |
| Text shadow stacks | `TextShadow`. Counts must match, including transparent shadows. Otherwise the stack changes at once. An empty stack clears it. |
| Background gradients | `BackgroundGradient`. Gradient type and stop count must match. Geometry, stop positions and colors interpolate. Other changes, including `Gradient.None`, are discrete. |
| Backdrop blur radius | `BackdropBlur` |
| Shape geometry and paint | `ShapeCornerRadius`, `StrokeStart`, `StrokeEnd`, `MiterLimit` (set it in `Stroke`). `BackgroundColor` and `BackgroundGradient` select `Fill`. `BorderColor` and `BorderWidth` select `Stroke`. |
| Dash pattern | `DashOffset`, `DashIntervals`. Intervals interpolate pairwise when normalized counts match. Other interval changes are discrete. Offset is independent. |
| Control and overlay paint | `CaretColor`, `SelectionColor`, `PlaceholderColor`, `LineNumberColor`, `CurrentLineColor`, `Scrim`. `OverflowFade` has no selector and transitions only with `All`. `SelectionColor` applies to `TextEditor`, `TextEntry`, and selectable `Text`. |

Shape, dash and editor declarations use the same style sampler when they change between builds. Retargets start from the displayed values. Reduced motion snaps. Working gradient, shadow and dash storage is allocated when a target changes, not on each tick. Declared input objects are not mutated.

## Added

- A `Shape` with a draw function starts its `Painter` with the `Fill`, `Stroke` and `FillRule` of the `Shape`, and shows its `BoxShadow`. Before, it ignored them.
- `Gap`, `RowGap` and `ColumnGap` work on `Virtual.List`.

## Changed

- Breaking: `BorderRadius` rounds the picture of an `Image` and of `BackgroundImageSource`. Before, the picture had square corners.
- Breaking: `Padding` on an `Image` or a `GpuSurface` keeps the picture inside the padding.
- Breaking: an explicit `FlexShrink` lets a child with a `Width` or `Height` shrink down to its content. Before, the child kept its size.
- Breaking: a child with `PositionType.Absolute` leaves the flow in `Grid`, `Dock`, `Overlay` and every custom layout. Before, it took a slot, and its insets only moved it.
- Breaking: a stretched child in `Grid`, `Dock` or `Overlay` that has a `Width`, a `Height` or a maximum keeps that size at the start of its slot. Before, it filled the slot.
- Breaking: `Fit`, `CornerRadius`, `StrokeStart` and `StrokeEnd` throw on a `Shape` with a draw function. Before, they did nothing.
- Breaking: `BorderRadius`, `BorderStyle` and `BackgroundImageFit` in the `Style` of a `Shape` throw. Use `CornerRadius`.
- Breaking: a `Stroke` with a gradient throws when you create it. Before, a `Shape` threw later and a `Painter` drew nothing.
- Breaking: `FlexDirection` and `FlexWrap` on a `Virtual.List` throw. Before, they did nothing. Use its `axis`.
- Breaking: new `Content` on a `Text` drops the styles and links of its spans. Before, they stayed on the wrong characters.
- `Window.BackdropFallbackColor` defaults to the `Background` without its transparency. Before, a window that could not blur turned black.

## Fixed

- `OutlineWidth`, `OutlineColor` and `OutlineOffset` show on a `Shape`, also in its `FocusStyle`.
- A click on a `Shape` with a draw function follows the `Transform` and `Clip` of its `Painter`, and hits its pictures and text.

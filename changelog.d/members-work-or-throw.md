## Added

- A `Shape` with a draw function starts its `Painter` with the `Fill`, `Stroke` and `FillRule` of the `Shape`, and shows its `BoxShadow`. Before, it ignored them.
- `Gap`, `RowGap` and `ColumnGap` work on `Virtual.List`.

## Changed

- Breaking: `BorderRadius` rounds the picture of an `Image` and of `BackgroundImageSource`. Before, the picture had square corners.
- Breaking: `Padding` on an `Image` or a `GpuSurface` keeps the picture inside the padding.
- Breaking: an explicit `FlexShrink` lets a child with a `Width` or `Height` shrink down to its content. Before, the child kept its size.
- Breaking: a child with `PositionType.Absolute` leaves the flow in `Grid`, `Dock`, `Overlay` and every custom layout. Before, it took a slot, and its insets only moved it.
- Breaking: a child in `Grid`, `Dock` or `Overlay` keeps its `Width`, `Height`, minimum, maximum and `AspectRatio`, also when it is bigger than its slot. Before, a stretched child filled the slot, and the slot cut a bigger child.
- Breaking: `LayoutContext.ArrangeChild` and `LayoutConstraint.Exactly` keep the size that the child sets, as `Grid`, `Dock` and `Overlay` do. Before, they forced the child to the given size. To force a size, remove it from the child or put the child in a `Container`.
- Breaking: `LayoutContext.MeasureChild` returns the size that the child sets, also when it is bigger than the limit. Before, it returned the limit.
- Breaking: a `Grid` with `Fr` tracks fits its content where the parent gives it no size. Before, it took all the space.
- Breaking: a container with a `Layout` does not shrink below its content in a flex parent, as other containers. Set `MinWidth` or `MinHeight` to 0 to let it shrink.
- Breaking: on an axis that scrolls, `Arrange` of a custom layout gets at least the size of the content. Before, `Dock`, `Overlay` and custom layouts did not scroll to a child without a size.
- Breaking: `Fit`, `CornerRadius`, `StrokeStart` and `StrokeEnd` throw on a `Shape` with a draw function. Before, they did nothing.
- Breaking: `BorderRadius`, `BorderStyle` and `BackgroundImageFit` in the `Style` of a `Shape` throw. Use `CornerRadius`.
- Breaking: a `Stroke` with a gradient throws when you create it. Before, a `Shape` threw later and a `Painter` drew nothing.
- Breaking: `FlexDirection` and `FlexWrap` on a `Virtual.List` throw. Before, they did nothing. Use its `axis`.
- Breaking: new `Content` on a `Text` drops the styles and links of its spans. Before, they stayed on the wrong characters.
- `Window.BackdropFallbackColor` defaults to the `Background` without its transparency. Before, a window that could not blur turned black.

## Fixed

- `OutlineWidth`, `OutlineColor` and `OutlineOffset` show on a `Shape`, also in its `FocusStyle`.
- A click on a `Shape` with a draw function follows the `Transform` and `Clip` of its `Painter`, and hits its pictures and text.
- Neighbors in a `Grid` or a custom layout share their pixel edge. Before, there could be a gap or an overlap of one pixel. Neighboring pictures no longer overlap by one pixel in any layout.
- A container with a `Layout` lines up on its first text with `AlignItems.Baseline`, and shows its whole text with `Overflow.Hidden`.
- Percentages in the `Margin`, `Padding` and offsets of a child in `Grid`, `Dock` or `Overlay` refer to its slot. Before, they referred to the size of the child.
- An absolute element in a `Static` child of a `Grid`, `Dock`, `Overlay` or custom layout uses the next positioned ancestor. Before, it used the static child.
- An element that fails while it mounts releases its image and its other resources. Before, an `Image` whose load and `Fallback` both failed could build the `Fallback` again and throw past `OnError`.

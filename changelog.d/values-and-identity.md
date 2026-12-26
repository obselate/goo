## Added

- Percentages in `BorderRadius` and its corners. They use the shorter side of the element.
- `Em`, `Rem`, `Vw`, `Vh`, `Vmin` and `Vmax` in border, outline and text stroke widths, `OutlineOffset`, `BorderRadius`, `LetterSpacing` and every length of `AnimatedStyle`. Lengths in these units also follow `TransitionDuration`.
- `Margin: Length.Auto`, on one side or on all, takes the free space in every layout.
- `Key` on a row of `Virtual.List` identifies the row, so its state follows it. `ScrollToItem` and the other methods with an item key find it. Before, it threw.
- `TextTransform` in `Text.StyleRanges` and `TextSpan.Style`.

## Changed

- Breaking: a style is shared, not copied, in `Style`, `BasedOn` and `Theme`, as it already was in `HoverStyle`. An edit shows in every element that uses the style until `Build` returns. After that, it throws.
- Breaking: an edit of a style after `TextPresentationLayer.SetStyle`, `ReplaceStyles`, `ApplyTransaction` or `new RichTextFragment` throws.
- Breaking: `new Style(basedOn)` and `new Theme(basedOn)` do not work. Use `new Style { BasedOn = style }` and `new Theme { BasedOn = theme }`.
- Breaking: `Scrollbar.Default` is removed. Use `new Scrollbar()`, which now has the same hover and drag colors.
- Breaking: `VectorPath.Empty` is now `VectorPath.None`.
- Breaking: `new Shader(name)` loads only embedded shaders. Use `Shader.FromFile(path)` for a file.
- Breaking: `Cell.Mount<Page>(() => new HomePage())` without a key throws. Before, it made a new Cell on every rebuild of the parent and lost the state. Use `Cell.Mount(() => new HomePage())`, or give each class its own key.
- Breaking: a negative `TransitionDuration`, `BackdropBlur` or shadow blur throws, and so does a `BackdropBlur` above 64. Before, Goo changed the value without an error.
- Breaking: `ContentFit.None` centers a picture. Before, it was at the top left.
- Breaking: `new LayoutTransition(duration)` is linear, as every other animation without an easing. Before, it used `Easing.EaseOut`.
- `Painter.Opacity`, `StrokeStart`, `StrokeEnd` and `GradientStop` clamp a value outside 0 to 1, as `Opacity` does. Before, they threw.
- A negative `TransitionDelay` starts the transition part of the way through.
- A negative chroma in `Color.Oklch` counts as 0. Before, it threw.
- An `itemExtent` of 0 works in `Virtual.List`.
- A selection past the end of the text ends with the text, in `ElementHandle.SelectText`, `WindowInput.SetSelection` and `TextEditorController.Selection`. `TextEditorController.Selection` also grows to whole characters.
- `Children = list` reads the list once. Before, `Add` on the element also changed the list.
- An empty `Key` works in virtual lists.

## Fixed

- `Cell.Mount` replaces a Cell that was mounted with the same key as a different class. Before, a mount that names a base class kept it.
- A gesture that is created in `Build` keeps running when its own callback rebuilds the Cell.
- A line break in `TextEntry.Value` shows as a space. Before, it stayed in the one-line field.
- A range in `Text.StyleRanges` that is longer than the text ends with the text. Before, the rebuild failed.

## Fixed

- `Shape` and `Painter.Path` strokes and dashes are now in logical pixels for every path. The width was multiplied by the scale of the path's view box, so preset shapes such as `Shape.Star` disappeared when given a stroke, and other paths got thicker or thinner with their size. `Svg` strokes still scale with the document.

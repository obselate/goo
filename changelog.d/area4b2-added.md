## Added

- Add first-class `Vector` element with `Source`, `Fit`, and `Playing` properties, intrinsic `ViewBoxWidth x ViewBoxHeight` sizing, zero-rebuild `Color` inheritance, and SMIL animation pause and resume.
- Add `VectorPaint.CurrentColor`, `VectorPaint.IsCurrentColor`, `VectorPaint.WithOpacity(opacity)`, and implicit `Color` and `Gradient` conversions to `VectorPaint`.
- Add `VectorPath.Parse(data)` tight-bounds overload, `VectorPath.Parse(data, width, height)`, `PathBuilder(viewBoxWidth, viewBoxHeight)`, `PathBuilder.Circle(centerX, centerY, radius)`, and default `offset = 0.0` on `DashPattern(intervals, offset)`.
- Add whitespace trimming, CSS3 and CSS4 `rgb()`, `rgba()`, `hsl()`, and `hsla()` parsing to `Color.TryParse` and `Color.Parse`.
- Add real-world SVG support for `currentColor` and `color` on fills, strokes, and gradient stops, CSS length units (`px`, `pt`, `pc`, `in`, `cm`, `mm`, `q`, `em`, `ex`, `%`), `<defs>`, `<symbol>`, `<use>` with cycle checks, nested `<svg>` with `preserveAspectRatio`, `clipPathUnits="objectBoundingBox"`, and `<text>` / `<tspan>` with alphabetic baseline and `TextScaleFactor` immunity.

## Changed

- Move `Svg` and `SvgParseException` into `package Goo` and remove `package Goo.Svg`.
- Fuse static vector leaf fill and stroke onto a single `Shape` node and elide pass-through root `<svg>` wrapper groups during vector rendering, reducing mounted nodes by 3x on typical icons.
- Collapse the SVG parser shadow AST into direct `ParsedSvgNode` emission, unify `ReadOnlySpan[char]` number scanning across paths, transforms, points, and dashes, deduplicate cubic subdivision and matrix transform math, and store `VectorAnimationData` entries in `internal struct` arrays.
- Ignore SVG `class` attributes when no `<style>` stylesheet is present while keeping `<style>` elements rejected, and treat zero-size shapes (`rect`, `circle`, `ellipse`, `polyline`, `polygon`) as no-ops.

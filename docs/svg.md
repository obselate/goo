# SVG loading

```gsharp
import Goo

let icon = SvgSource.Load("icon.svg")
Svg{ Source: icon, Width: 32, Height: 32, Fit: ContentFit.Contain }
```

Reference `Goo`. Load or parse once with `SvgSource.Load(path | stream)` or `SvgSource.Parse(xml)` and retain the `SvgSource` outside `Build`. `Svg.Playing` defaults to true and drives supported SVG animations. Set it to false to hold them.

For procedural vector graphics, draw directly with `Shape` and `Painter`:

```gsharp
Shape((p Painter, size LayoutSize) -> {
    p.Fill = Paint.CurrentColor
    p.Circle(size.Width * 0.5, size.Height * 0.5, Math.Min(size.Width, size.Height) * 0.4)
})
```

`Painter` also draws text (`Text`) and images (`Image`). `Clip` and `Transform` return a scope to dispose when the clipped or transformed drawing ends.

`Svg` fits the document within its layout bounds according to `ContentFit` (`Contain` by default). Strokes, clips, and nested transforms scale with the document (`Shape` and `Painter` strokes are in logical pixels instead), and `currentColor` inherits the element's `Color`.

Input is limited to 16 MiB, including forward-only streams. `SvgSource.Load(Stream)` reads from the current position and leaves the stream open. A file that cannot be read throws an `IOException`, and wrong content throws `SvgParseException`. XML depth limits are separate.

The supported subset includes paths, basic shapes, groups, `<defs>`, `<symbol>`, `<use>`, nested `<svg>`, inline CSS `style` attributes and length units (`px`, `em`, `pt`, `pc`, `mm`, `cm`, `in`, `%`), affine transforms, opacity, solid paints, `currentColor`, linear and radial gradients (including `objectBoundingBox`), strokes, dashes, user-space and `objectBoundingBox` `clipPath`, `<text>`, and `<tspan>`, and controlled transform, opacity, color, stroke, and compatible-topology path morph animation. Root SVG documents must provide a positive `viewBox`, or positive `width` and `height` when no viewBox exists. Put gradients and `clipPath` inside `<defs>`. SMIL animations need `fill="freeze"` and must begin at 0.

`<style>` elements, scripts, filters, masks, patterns, gradient strokes, `gradientTransform` with `objectBoundingBox`, external references, embedded raster images, event-driven SMIL, and incompatible morph topologies are rejected. XML DTDs and external entity resolution are disabled.

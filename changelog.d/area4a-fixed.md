## Fixed

- Grow `NativeBytes.Append` dynamically and pre-size concatenated PNG `IDAT` buffers so PNGs with three or more `IDAT` chunks decode reliably.
- Reject PNG `iCCP` chunks with empty compressed payloads and validate PNG side limits and `sRGB` chunks before decoding.
- Fix ICC v2 grayscale profiles with D65 white points so neutral gray pixels stay neutral, and clamp negative parametric curve bases.
- Fault pending `AsyncImageSource` leases when a loader returns a disposed `ImageSource`.
- Honor configured `ImageVariants` decoded byte budgets above 64 MiB, track disposal state, and avoid racing `CancellationTokenSource` disposal in `ImageSourceCache`.
- Use 64-bit coordinate math in `RasterImageDecoder.Resample` to prevent overflow on images wider or taller than 46,340 pixels.
- Preserve `SvgStyle.VectorEffect` when cloning SVG styles, verify multi-group rich-text wrap widths, and keep `RichTextCodec` error truncation surrogate-safe.

## Added

- Add `WindowCapture.IsDegraded`, `WindowCapture.ToImageSource()`, `WindowCapture.SavePng(stream)`, and `WindowCapture.SavePng(path)` for direct PNG saving and image conversion.
- Add `Window.CaptureAsync(cancellation, reusable)` for single-call async window capture on the UI thread.
- Add `OffscreenRenderOptions.FromPixels(pixelWidth, pixelHeight, scale, background, maxBytes)` to construct pixel-sized offscreen render options directly.

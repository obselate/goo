## Added

- Added `Painter` fluent vector path builder and `Shape.Fill`, `Shape.Stroke`, `Shape.StrokeStart`, `Shape.StrokeEnd`, `Shape.DashOffset`, and `Shape.FromPath` helpers.
- Added `Callback` and `Callback[T]` zero-boilerplate event callbacks with automatic owning-`Cell` rebuilds and zero-closure `Callback.Bind` helpers.
- Added `Cell.OnError(Exception, Cell)` and `Cell.Retry()` error boundaries for subtree recovery.
- Added `KeyEvent.Is(key, modifiers, repeat)` and built-in `Button` Enter and Space keyboard activation.
- Added `Window.Current`, multi-size `Window.Icons` and `TrayOptions.Icons`, and `TrayIcon.Create(owner, id, options)`.
- Added `AnimatedStyle` GPU paint bindings for `Fill`, `Stroke`, `StrokeStart`, `StrokeEnd`, and `DashOffset`.
- Added inline `BackgroundColor` support on `TextSpan`, `Text.StyleRanges`, `TextPresentationLayer`, `RichTextCodec`, `HtmlCodec`, `RtfCodec`, and both Vulkan and software renderers.
- Added `OffscreenRenderOptions.Settle` and `goo render --settle` bounded multi-pass layout settlement.

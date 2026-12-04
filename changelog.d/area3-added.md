## Added

- Add `ShaderEffect.SetParameter(slot, x, y, z, w)` scalar overload plus `GetParameter(slot)` and `GetData(slot)` readers.
- Add `GradientStop(offset, color)`, `LinearGradient(stops...)`, `RadialGradient(stops...)`, `RadialGradient(centerX, centerY, radius, colors...)`, and variadic stop overloads on angled and explicit-geometry gradients.
- Add `OffscreenRenderOptions(size, scale, background, maxBytes)` convenience constructor and default `cancellation` parameters on `Window.RenderOffscreenAsync` and `OffscreenRenderSession.RenderAsync`.

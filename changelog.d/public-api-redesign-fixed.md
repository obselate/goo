## Fixed

- Fixed `TextTrimming.Fade` behavior with `NoWrap` and `TextMaxLines` limits.
- Fixed `AnimatedStyle` paint bindings to preserve `DashOffset` across `ShapeStroke` and `DashIntervals` updates.
- Fixed `Shape` box-paint override properties with compile-time `@Obsolete(..., true)` diagnostics pointing to `Fill` and `Stroke`.
- Fixed `Goo.Android` to suppress exporting an Android `Resource` designer class from `Goo.Android.dll`.
- Fixed `BrowserWindowHost` inheritance and removed stray startup logging in `Goo.Wasm`.

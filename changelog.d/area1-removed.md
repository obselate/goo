## Removed

- Remove the ten hardcoded `Style.*Anim` properties (`BackgroundColorAnim`, `ColorAnim`, `BorderColorAnim`, `BorderStartColorAnim`, `BorderEndColorAnim`, `OutlineColorAnim`, `TextStrokeColorAnim`, `OpacityAnim`, `TranslateAnim`, and `ScaleAnim`) in favor of `Style.BindPaint` and `Blob.WithPaint` with `PaintSlot`.
- Remove `Application.VerifyState` and shadow verification double-builds now that `Cell` rebuilds are explicit.

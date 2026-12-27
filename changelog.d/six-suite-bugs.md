## Fixed

- `HeadlessWindowHost.Capture` and `Window.CaptureAsync` on the CPU renderer show the current picture. Before, a second capture could show the old one.
- The scroll range includes the right and bottom margins of the children. Before, it ended at their borders.
- An undo gives each style of a `TextPresentationLayer` its old range back. Before, a style could grow over the text that came back.
- `KeyEvent.IsComposing` is true while a host composes with `PlatformInput.SetComposition`, as on Android. Escape then cancels the composition before it closes a popup.
- `Row`, `Column`, `Container`, `Button` and `Portal` take a `Text[]` that is passed as a `Blob[]`. Before, they threw an `ArrayTypeMismatchException`.

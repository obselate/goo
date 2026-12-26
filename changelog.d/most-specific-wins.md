## Added

- Add `Style.With(over)`. It returns a new style with the declarations of `over` on top. Null adds nothing.
- Add `TextEditor.OnCommand`. It replaces `TextEditorController.OnCommand`.

## Changed

- Breaking: on one element or style, a part wins over its shorthand in any order of lines. The parts are single edges, `Start` and `End`, corners, `FlexGrow`, `FlexShrink`, `FlexBasis`, `RowGap`, `ColumnGap`, and the X and Y of `Overflow` and `Scrollbar`. Before, the last line won. To replace a part with a shorthand later, set the part to null.
- Breaking: `Start` and `End` win over `Left` and `Right` on the same element.
- Breaking: `Gap` wins over a `RowGap` or `ColumnGap` of a lower style, and `BackgroundColor` wins over a `BackgroundGradient` of a lower style. This includes `HoverStyle` and the other state styles.
- Breaking: `Window.Background`, `Foreground`, `Backdrop`, `BackdropFallbackColor` and `ContentUnderTitlebar` keep the value that you set. A `Theme` fills in only the others. Leave out your value to use the value of the `Theme`.
- Breaking: popups and owned windows use the `Theme` and `ThemeMode` of the owner when they set none. To show one without a theme, set its `Theme` to `new Theme()`.
- Breaking: `TextEditorController.OnCommand` is gone. Move the callback to `TextEditor.OnCommand`.
- Breaking: `Style.MiterLimit` is gone. Set `Stroke.MiterLimit`.
- Breaking: `new Image(source)` sets no fit, so `Style.ImageFit` applies. Before, it set `ContentFit.Contain`.
- Breaking: `Context.ReadOrDefault(fallback)` returns the fallback when no value is provided. Before, it returned the default of the key.
- `Window.MinSize` and `MaxSize` can be set in any order. `MinSize` wins over a smaller `MaxSize`. Before, this threw an exception.
- `Grid.Span` and `Overlay.Place` change only the values that you pass.

## Fixed

- Null on a property removes only the value of that property. Before, null on a shorthand also removed its parts.
- `AccessibilityName` and `AccessibilityRole` no longer get lost when `Accessibility` comes after them.
- `FocusScope.Close(restoreFocus: true)` restores the focus when the scope was opened without `restoreFocus`.
- A `TextEditor` with `RichTextLayer` keeps rich copy and paste when `OnCommand` changes.
- A `Dark` or `HighContrast` theme leaves out the classes that a theme below it removed.
- A reset in Goo DevTools shows the current style. Before, it showed the values from before the override.
- `State.Post` for a state that only `Sized` reads runs on the window of that `Sized`. Before, any window could run it.
- A held gamepad D-pad repeats on Android when it reports a hat axis.
- A broken font collection no longer stops the font search on Windows with an exception.

## Added

- Add `Length.None` to remove an inherited length: `panel.MaxWidth = Length.None`. On `FontSize` it gives the default size of 16.
- `MessageBoxOptions` without buttons shows one OK button with identifier 0. Before, it threw an exception.

## Changed

- Breaking: `AccessibilityChecked.Unspecified` and `AccessibilityOrientation.Unspecified` are gone, and `Checked` and `Orientation` on `Accessibility` and `AccessibilityNode` can be null. Replace `Unspecified` with `null`. The number of each remaining enum value is now one lower.
- Breaking: `SystemTheme.Unknown` is gone, and `PlatformPreferences.Theme` is null when the platform does not report a theme. Replace `SystemTheme.Unknown` with `null`. `SystemTheme.Light` is now 0 and `SystemTheme.Dark` is 1.
- Breaking: `TextInputOptions.EnterAction` can be null, and null is the default. Android then uses no action for multiline text, `Search` for `InputPurpose.Search` and `Done` for other text. Before, setting any other option also set `Done`. To keep that, set `EnterAction = EnterAction.Done`.
- Breaking: `PopupWindow.UpdatePlacement` keeps the size, maximum and placement you leave out. Before, it measured the content again and moved the popup to `BottomStart`. To move it there, pass `placement: PortalPlacement.BottomStart`. To measure the content on each update, open the popup without a size.
- Null means empty for text and lists in `Accessibility`, `AccessibilityValue`, `AccessibilityRelationships`, `MenuItem`, `TrayOptions`, `MessageBoxOptions` and `Text.StyleRanges`, and for `Element.AccessibilityName`. Before, most of these threw an exception.
- Adding a null handler to a `MetricsChanged` event does nothing. Before, it threw an exception.

## Fixed

- `new OffscreenRenderOptions { ... }` without `MaxBytes` uses `DefaultMaxBytes`. Before, rendering failed because the limit was 0.

## Added

- `Window.Closing`, an event that takes more than one handler. Set `Cancel` on its `WindowClosingEvent` to keep the window open.
- `Focusable: true` on a `Portal` with a focus scope makes it a Tab stop, as on a `Container`.

## Changed

- Breaking: `Window.OnClosing` is removed. Use `Window.Closing`, and set `Cancel` instead of returning `false`.
- Breaking: Enter, Space and `ElementHandle.Activate()` click every element with `OnClick`. Before, only a `Button` reacted.
- Breaking: `AutoFocus` works once, when the element mounts. Before, it took the focus again after each change while nothing had focus.
- Breaking: `AutoFocus` makes an element focusable, unless `Focusable` is `false`. Before, it did nothing on an element without `Focusable`.
- Breaking: `Focusable: false` takes selectable text and text with links out of the keyboard focus. Before, it did nothing there.
- Breaking: Escape in a `TextEntry` or `TextEditor` keeps the text and the focus, and the parents get the key. Before, a `TextEntry` went back to its old text and lost the focus. `TextCommandKind.CancelEdit` still does that.
- Breaking: a `Disabled` child blocks only the click of its parents. Before, it also blocked their hover, pointer events, drops and touch scroll.
- Breaking: `StopPropagation` in `OnPointerDown` stops only `OnPointerDown` of the parents. Before, it also turned off their `OnPointerDrag`. `PreventDefault` turns the drag off.
- Breaking: `TextEditorController.Execute` returns `true` when `OnCommand` handled the command, and `false` when the editor is `ReadOnly` and the command would edit. Before, it was the other way around for `OnCommand`, and it edited a `ReadOnly` editor.
- Breaking: `TextEditorController.Copy` and `Cut` are removed. Use `Execute(TextCommand(TextCommandKind.Copy))` and `Cut`, or read the text of the `Selection` from the `Document`.
- Breaking: `InputPurpose.Password` on a `TextEditor` throws, because it cannot hide its text. Use a `TextEntry`.
- Breaking: `TextIme.OnInput` on a `TextEntry` or `TextEditor` throws. Use `OnChange`.
- Escape closes an open tooltip or other `PopupWindow` first, as Back does.
- A focused element gets the focus back when its window becomes active, on every platform. Before, only macOS did this.

## Fixed

- Copy, Cut and Paste through `TextEditorController.Execute` use the clipboard. Before, Cut deleted the text without a copy, and Copy and Paste did nothing. Cut keeps the text when the clipboard fails.
- `DropTarget.Query` that returns `Copy | Move` accepts the drop with `Move`. Before, it refused the drop.
- `DragSource.End` runs also when the source is removed during the drag.
- The built-in accessibility action runs when `Accessibility.OnAction` returns `false`. Before, the action failed.

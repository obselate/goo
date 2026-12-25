## Changed

- Breaking: every callback rebuilds the Cell that wrote it. New are: events of `Window`, `Window.Input`, `PopupWindow`, `TrayIcon`, `TextDocument`, `Anim` and `Application`, `Window.After`, `Window.Every`, `Window.OnClosing`, `Application.Post`, `Application.InvokeAsync`, `State.Post`, `Mounted`, `RunBackground`, `DragSource.Create`, `TextEditorController.OnCommand`, and `OnKeyDown`, `OnKeyUp` and `Accessibility.OnAction` that return false. Remove `Rebuild()` calls from them. Call `SkipRebuild()` where a rebuild is not wanted.
- `MetricsChanged`, `FramePresented`, `onChange` of `Animate`, `DropTarget.Query`, `CanGoBack` and `CanGoForward` do not rebuild, because they can run on every frame.
- Breaking: `Build` follows every property of `ElementHandle` and `PopupWindow`, and every property of `Window` and `Window.Input` that can change while the window is open. `PointerPosition` and `PointerButtons` stay snapshots. To read a value without following it, read it in a callback and keep it in a field.
- Breaking: `Window.MetricsChanged` and `ElementHandle.MetricsChanged` report changes only. The first layout after a mount counts as a change. A handler added later no longer runs at once: read `Window.Metrics` or the properties of the handle when you add it.
- Breaking: `Anim.Set` with the current value and `Anim.To` with the current target do nothing, and `Completed` does not fire. To start again, pass a specification or a velocity to `To`, or call `Play`.
- Breaking: `SkipRebuild()` in an async callback covers the rest of that callback. Before, the callback still rebuilt when it ended. Remove the call from async callbacks that must rebuild.

## Fixed

- `Dispatch` from a Cell that a factory mounted without props, and handlers inside `Cell.Scope`, rebuild the Cell that wrote the callback.
- Navigation handlers rebuild the Cell that registered them.
- `SkipRebuild()` no longer cancels the rebuild of another callback that runs around it.
- `Window.MenuBar` no longer throws on Windows and macOS when the window has no native window and SDL is not installed.

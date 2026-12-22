## Fixed

- Keep a resizable window with `Decorated = false` at its size when its `MinSize`, `MaxSize` or display scale changes on Windows. It grew by one caption height each time. Its owned windows no longer grow when the owner changes.
- Apply `MinSize`, and `MaxSize` when both axes are set, to the client area of these windows when the user resizes them.
- Allow a scale change that raises `MinSize` above the previous `MaxSize`. It threw `SDL_SetWindowMinimumSize failed`.
- Raise `Window.DisplayChanged` when SDL reports a new position, mode or usable bounds for the window's display, not only a new scale.

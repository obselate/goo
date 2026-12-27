## Added

- `Run`, `RunBackground`, `After`, `Every` and `Post` work in the constructor of a Cell. They start when the Cell mounts. Before, they did nothing.
- Scroll calls on an `ElementHandle` before its element mounts wait for it. Before, they were lost.
- `Window.RestorePlacement` before `Open` waits for the window. Before, it returned false.
- `TextEditor` without a `Controller` makes its own. Before, it threw.
- `TransitionDuration`, the other transition members and `LayoutTransition` work in `HoverStyle`, `FocusStyle`, `ActiveStyle` and `DisabledStyle`. Before, Goo ignored them.
- `Painter.LineTo` and the curves draw without `MoveTo` and after `ClosePath`, as in a browser. Before, they drew nothing.
- The center of a `RadialGradient` can be outside 0 to 1.
- `ElementHandle.FocusScope` works on an element that cannot take focus.
- `ThemeKey.Name` can be set in an initializer.

## Changed

- Breaking: `Anim.Set` is removed. Use `Snap`, which now rebuilds every Cell that reads `Value` and calls `onChange`. It also works in `Build`.
- Breaking: `Build` of a `Cell` is abstract, so a Cell without it does not compile.
- Breaking: `Build` only reads. `Application.Post`, `Application.InvokeAsync`, `State.Post`, `Window.After`, `Window.Every`, `Context.Set`, `Context.Clear`, `Retry`, a rebuild of another Cell and a change of an observed object throw there. Call them in an event, in `Mounted` or in `PropsChanged`.
- Breaking: `StopPropagation`, `PreventDefault`, `Capture` and `ReleaseCapture` throw after the first `await` of a handler. Before, they did nothing.
- Breaking: `Theme.Read()` throws outside `Build`. Before, it returned null. Use `Window.EffectiveTheme`.
- Breaking: a `ThemeKey` or `LayoutKey` without a default value throws when nobody set the value. Before, it gave the default of the type, such as 0. Use `new ThemeKey<int>(0)`.
- Breaking: `new ThemeKey<T>(name)` is removed. Use `new ThemeKey<T> { Name = name }`, or pass a default value too.
- Breaking: a null child throws `ArgumentNullException` where you add it, and `Build` that returns null throws `InvalidOperationException`. Before, both threw `NullReferenceException`.
- Breaking: `Placement`, `AnchorRect`, `CollisionBounds` and `HideWhenAnchorClipped` of a `Portal` throw without an `Anchor`. Before, they did nothing.
- Breaking: `Anim` and the properties of `Window` throw on another thread. Before, some gave a value.
- Breaking: every member of a disposed `TextPresentationLayer` throws. Before, some worked.
- Breaking: a percentage in an animated `OutlineWidth`, `OutlineOffset` or `TextStrokeWidth` throws. Before, it drew nothing.
- Breaking: a duplicate `Key` throws `InvalidOperationException`. Before, it was `NotSupportedException`.
- Breaking: `Publish` of a `DynamicImageSource` or `ShaderData` returns false after `Dispose`. Before, it threw.
- Breaking: `State.Post` returns a bool. `Application.Post` and `State.Post` return false after the application ended, and `Application.InvokeAsync` is cancelled.
- `PlatformInput` ignores input to a window that a modal window blocks, and returns false. Before, it threw.
- A negative text or scroll position counts as 0. Before, the methods returned false, threw or clamped.
- `InitialFocus` on an element that cannot take focus gives the focus to the next one that can. Before, it threw.

## Fixed

- A Cell that changes its class without a key, as the only child, starts empty. Before, it kept the text and the focus of the old Cell.
- A lookup of an unknown row key in `Virtual.List` renders each row once per `Build`. Before, each lookup rendered every row.

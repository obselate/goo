## Changed

- Breaking: null means not set for every style and theme property. Before, null removed the inherited value for the properties below and did nothing for the others. Use `Style.None` or `Gradient.None` to remove an inherited value.
- Breaking: null on a `Theme` element style (`Container`, `Button`, `Text`, `TextEntry`, `TextEditor`, `Shape`, `Svg`, `Image`, `GpuSurface`, `Virtual`, `Portal`) keeps the style from `BasedOn`. Replace `theme.Button = null` with `theme.Button = Style.None`.
- Breaking: null on `HoverStyle`, `ActiveStyle`, `FocusStyle` or `DisabledStyle` keeps the inherited state style. Replace `style.HoverStyle = null` with `style.HoverStyle = Style.None`.
- Breaking: null on `BackgroundGradient` keeps the inherited gradient. Replace `style.BackgroundGradient = null` with `style.BackgroundGradient = Gradient.None`.
- Breaking: null on `BackgroundImageSource` or `Shader` keeps the inherited image or shader. There is no `None` for these two. Set the image or shader only on the styles that need it.
- Breaking: assigning a `Theme` element style again replaces the last one you assigned instead of merging with it. To keep both, replace `theme.Button = b` with `theme.Button = new Style(a) { ... }` and set the values of `b` there. The style from `BasedOn` still merges in.
- Breaking: assigning a theme class again with `Theme.SetClass` or `Theme.Classes[name]` replaces the last one you assigned instead of merging with it. To keep both, use `theme.SetClass("card", new Style(a) { ... })` and set the values of the second style there. The class from `BasedOn` still merges in.
- Breaking: `Theme.Classes.Remove` and `Theme.Classes.Clear` also remove classes that come from `BasedOn`, and `Remove` returns true for them. Before, they removed only classes assigned on the same theme. Leave out the call to keep a base class.

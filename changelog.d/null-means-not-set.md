## Changed

- Breaking: null means not set for every style, element and theme property. Before, null removed the inherited value for the properties below and did nothing for the others. To remove an inherited value, use `None`: `Style.None`, `Gradient.None`, `ImageSource.None`, `Shader.None`, `Paint.None` or `Stroke.None`.
- Breaking: null on a `Theme` element style (`Container`, `Button`, `Text`, `TextEntry`, `TextEditor`, `Shape`, `Svg`, `Image`, `GpuSurface`, `Virtual`, `Portal`) keeps the style from `BasedOn`. Replace `theme.Button = null` with `theme.Button = Style.None`.
- Breaking: null on `HoverStyle`, `ActiveStyle`, `FocusStyle` or `DisabledStyle` keeps the inherited state style. Replace `style.HoverStyle = null` with `style.HoverStyle = Style.None`.
- Breaking: null on `BackgroundGradient` keeps the inherited gradient. Replace `style.BackgroundGradient = null` with `style.BackgroundGradient = Gradient.None`.
- Breaking: null on `BackgroundImageSource` keeps the inherited image. Replace `style.BackgroundImageSource = null` with `style.BackgroundImageSource = ImageSource.None`.
- Breaking: null on `Shader` keeps the inherited shader. Replace `style.Shader = null` with `style.Shader = Shader.None`.
- Breaking: null on `Shape.Fill` or `Style.ShapeFill` keeps the inherited fill. Replace `shape.Fill = null` with `shape.Fill = Paint.None`. `Painter.Fill` does not change.
- Breaking: null on `Shape.Stroke` or `Style.ShapeStroke` keeps the inherited stroke. Replace `shape.Stroke = null` with `shape.Stroke = Stroke.None`. `Painter.Stroke` does not change.
- Breaking: assigning a `Theme` element style again replaces the last one you assigned instead of merging with it. To keep both, replace `theme.Button = b` with `theme.Button = new Style { BasedOn = a, ... }` and set the values of `b` there. The style from `BasedOn` still merges in.
- Breaking: assigning a theme class again with `Theme.SetClass` or `Theme.Classes[name]` replaces the last one you assigned instead of merging with it. To keep both, use `theme.SetClass("card", new Style { BasedOn = a, ... })` and set the values of the second style there. The class from `BasedOn` still merges in.
- Breaking: `Theme.Classes.Remove` and `Theme.Classes.Clear` also remove classes that come from `BasedOn`, and `Remove` returns true for them. Before, they removed only classes assigned on the same theme. Leave out the call to keep a base class.
- Breaking: null in `Theme.Scope` keeps the surrounding theme. Before, it removed all theming. Replace `Theme.Scope(null, build)` with `Theme.Scope(new Theme(), build)` to show content without a theme.

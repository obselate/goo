## Added

- Add `Style.None`, `Gradient.None`, `ImageSource.None`, `Shader.None`, `Paint.None` and `Stroke.None` to remove an inherited value in a theme, a theme class, a reusable style or on an element: `theme.Button = Style.None`, `panel.BackgroundImageSource = ImageSource.None`, `shape.Fill = Paint.None`.
- `ImageSource.None` also works where Goo takes an image to draw, such as `Image.Source` and `Painter.Image`, and draws nothing.
- `button.Style = Style.None` and a theme class set to `Style.None` remove the theme's style from an element. `Element.DefaultStyle` and the values set on the theme itself, such as `theme.Color`, still apply.
- Base a style on `Style.None` to replace the inherited style instead of merging with it: `theme.Button = new Style(Style.None) { ... }`.

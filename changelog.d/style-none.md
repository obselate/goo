## Added

- Add `Style.None`, `Gradient.None`, `ImageSource.None`, `Shader.None`, `Paint.None` and `Stroke.None` to remove an inherited value in a theme, a theme class, a reusable style or on an element: `theme.Button = Style.None`, `panel.BackgroundImageSource = ImageSource.None`, `shape.Fill = Paint.None`.
- `ImageSource.None` also works where Goo takes an image to draw, such as `Image.Source` and `Painter.Image`, and draws nothing.

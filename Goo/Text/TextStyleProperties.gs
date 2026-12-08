package Goo

internal data struct TextStyleProperties(
  FontFamily string?,
  FontSize float64?,
  FontWeight float64?,
  FontStyle FontStyle?,
  Color Color?,
  TextDecoration TextDecoration?,
  BackgroundColor Color? = nil) { }

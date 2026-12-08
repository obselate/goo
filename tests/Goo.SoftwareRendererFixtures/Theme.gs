package GooSoftwareRendererFixtures

import Goo
import System
import System.Collections.Generic

/// Colors, gradients and radii shared by the fixture scenes.
shared class Theme {
  internal let Background Color = Color.Rgb(16, 24, 39)
  internal let Panel Color = Color.Rgb(28, 40, 61)
  internal let PanelRaised Color = Color.Rgb(38, 54, 82)
  internal let Border Color = Color.Rgb(52, 74, 103)
  internal let EdgeTop Color = Color.Rgb(52, 74, 103)
  internal let EdgeRight Color = Color.Rgb(58, 78, 106)
  internal let EdgeBottom Color = Color.Rgb(54, 80, 98)
  internal let EdgeLeft Color = Color.Rgb(48, 70, 108)
  internal let Accent Color = Color.Rgb(71, 205, 181)
  internal let AccentTint Color = Color.Rgba(71, 205, 181, 60)
  internal let Warning Color = Color.Rgb(240, 170, 60)
  internal let Muted Color = Color.Rgba(123, 166, 217, 110)
  internal let Overlay Color = Color.Rgba(240, 90, 120, 140)
  internal let Light Color = Color.Rgb(246, 247, 250)
  internal let Dark Color = Color.Rgb(22, 26, 34)
  internal let InkOnLight Color = Color.Rgb(28, 32, 40)
  internal let InkOnDark Color = Color.Rgb(232, 236, 244)
  internal let TopBar Gradient = LinearGradient(90.0, Color.Rgb(41, 82, 131), Color.Rgb(42, 122, 143), Color.Rgb(71, 205, 181))
  internal let CardHeader Gradient = LinearGradient(
    135.0,
    GradientStop(0.0, Color.Rgb(82, 97, 158)), GradientStop(0.2, Color.Rgb(110, 80, 160)),
    GradientStop(0.4, Color.Rgb(160, 80, 140)), GradientStop(0.6, Color.Rgb(220, 110, 90)),
    GradientStop(0.8, Color.Rgb(240, 170, 60)), GradientStop(1.0, Color.Rgb(250, 220, 120))
  )
  internal let Progress Gradient = LinearGradient(Color.Rgb(42, 122, 143), Color.Rgb(71, 205, 181))
  internal let Glow Gradient = RadialGradient(
    0.35, 0.4, 0.72,
    Color.Rgb(120, 140, 220), Color.Rgba(82, 97, 158, 200), Color.Rgb(40, 60, 100), Color.Rgb(28, 40, 61)
  )
  internal const CardRadius float64 = 14
  internal const CardInset float64 = 6
  internal const InnerRadius float64 = CardRadius - CardInset
  internal const ControlHeight float64 = 22
  internal const PanelPadding float64 = 20
  internal const SpecimenGap float64 = 12
  internal const PillRadius float64 = 999
  internal let Translucent Color = Color.Rgba(240, 90, 120, 110)
  internal let Stripes Gradient = LinearGradient(
    45.0,
    GradientStop(0.0, Color.Rgb(41, 82, 131)), GradientStop(0.1, Color.Rgb(41, 82, 131)), GradientStop(0.1, Color.Rgb(240, 170, 60)),
    GradientStop(0.2, Color.Rgb(240, 170, 60)), GradientStop(0.2, Color.Rgb(246, 247, 250)), GradientStop(0.3, Color.Rgb(246, 247, 250)),
    GradientStop(0.3, Color.Rgb(160, 80, 140)), GradientStop(0.4, Color.Rgb(160, 80, 140)), GradientStop(0.4, Color.Rgb(22, 26, 34)),
    GradientStop(0.5, Color.Rgb(22, 26, 34)), GradientStop(0.5, Color.Rgb(71, 205, 181)), GradientStop(0.6, Color.Rgb(71, 205, 181)),
    GradientStop(0.6, Color.Rgb(240, 90, 120)), GradientStop(0.7, Color.Rgb(240, 90, 120)), GradientStop(0.7, Color.Rgb(246, 247, 250)),
    GradientStop(0.8, Color.Rgb(246, 247, 250)), GradientStop(0.8, Color.Rgb(41, 82, 131)), GradientStop(1.0, Color.Rgb(42, 122, 143))
  )

  /// Returns the foreground color for a light or a dark panel.
  internal func Ink(dark bool) Color -> dark ? InkOnDark : InkOnLight
}

/// Lays out the specimens that build returns for a light and a dark panel in rows of columns cells.
internal func SpecimenPanels(columns int32, build Func[bool, List[Blob]]) Container {
  let root = Container{ Width: Length.Percent(100), Height: Length.Percent(100), FlexDirection: FlexDirection.Row }
  for dark in []bool{ false, true } {
    let panel = Container{ FlexGrow: 1.0, FlexBasis: 0, MinWidth: 0, Padding: Theme.PanelPadding, Gap: Theme.SpecimenGap,
      BackgroundColor: dark ? Theme.Dark : Theme.Light }
    let specimens = build(dark)
    for row in 0 ... (specimens.Count + columns - 1) / columns {
      let line = Container{ FlexGrow: 1.0, FlexBasis: 0, MinHeight: 0, FlexDirection: FlexDirection.Row, Gap: Theme.SpecimenGap }
      for column in 0 ... columns {
        let cell = Container{ FlexGrow: 1.0, FlexBasis: 0, MinWidth: 0, MinHeight: 0, AlignItems: AlignItems.Center, JustifyContent: JustifyContent.Center }
        let index = row * columns + column
        if index < specimens.Count { cell.Add(specimens[index]) }
        line.Add(cell)
      }
      panel.Add(line)
    }
    root.Add(panel)
  }
  return root
}

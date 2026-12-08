package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Dashed and dotted border fixture with widths, radii, per-edge widths and colors and translucent edges.
class BordersScene : Cell {
  protected override func Build() Blob -> SpecimenPanels(7, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let ink = Theme.Ink(dark)
    let edgeColors = Edges[Color]{ Top: Theme.Accent, Right: Theme.Warning, Bottom: Theme.Overlay, Left: ink }
    let specimens = List[Blob]()
    for style in []BorderStyle{ BorderStyle.Dashed, BorderStyle.Dotted } {
      for radius in []float64{ 0, Theme.CardRadius } {
        for width in []float64{ 1, 1.5, 2, 4, 8 } { specimens.Add(Box(style, width, ink, radius)) }
      }
      specimens.Add(Box(style, Edges{ Top: 1, Right: 2, Bottom: 4, Left: 8 }, ink, Theme.CardRadius))
      specimens.Add(Box(style, 4, edgeColors, 0))
      specimens.Add(Box(style, 6, Theme.Translucent, Theme.CardRadius))
      specimens.Add(Box(style, 3, Theme.Accent, Theme.PillRadius))
    }
    return specimens
  }

  private func Box(style BorderStyle, width Edges, color Edges[Color], radius float64) Container -> Container{
    Width: Length.Percent(78), Height: Length.Percent(62), BorderStyle: style, BorderWidth: width, BorderColor: color, BorderRadius: radius,
  }
}

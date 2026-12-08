package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Box shadow fixture with offsets, blur radii, spread, inset, stacked and translucent shadows.
class ShadowsScene : Cell {
  protected override func Build() Blob -> SpecimenPanels(5, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let shade = dark ? Color.Rgba(0, 0, 0, 230) : Color.Rgba(20, 30, 50, 140)
    let specimens = List[Blob]()
    for blur in []float64{ 0, 4, 12, 24, 48 } { specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetY: 6, Blur: blur, Color: shade } }, 0)) }
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetX: -8, OffsetY: -8, Blur: 8, Color: shade } }, 0))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetX: 12, Blur: 8, Color: shade } }, 0))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetY: 16, Blur: 8, Color: shade } }, 0))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ Blur: 6, Spread: 8, Color: shade } }, Theme.CardRadius))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetY: 14, Blur: 10, Spread: -6, Color: shade } }, Theme.CardRadius))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ Blur: 12, Color: shade, Inset: true } }, Theme.CardRadius))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetX: 6, OffsetY: 6, Blur: 4, Spread: 4, Color: Theme.Overlay, Inset: true } }, 0))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetY: 2, Blur: 2, Color: shade }, BoxShadow{ OffsetY: 10, Blur: 16, Color: Theme.Translucent },
      BoxShadow{ Blur: 0, Spread: 3, Color: Theme.Accent } }, Theme.CardRadius))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ Blur: 10, Color: Theme.Warning, Inset: true }, BoxShadow{ OffsetX: 8, OffsetY: 8, Blur: 6, Color: shade } }, 0))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetY: 8, Blur: 14, Color: shade } }, Theme.PillRadius))
    let corners = Box([]BoxShadow{ BoxShadow{ OffsetX: 6, OffsetY: 8, Blur: 12, Spread: 2, Color: shade } }, 0)
    corners.BorderTopLeftRadius = 28
    corners.BorderBottomRightRadius = 8
    specimens.Add(corners)
    specimens.Add(Box([]BoxShadow{ BoxShadow{ OffsetY: 10, Blur: 18, Spread: 4, Color: Theme.Translucent } }, Theme.CardRadius))
    specimens.Add(Box([]BoxShadow{ BoxShadow{ Blur: 20, Spread: 6, Color: Theme.AccentTint } }, 0))
    for inset in []bool{ false, true } {
      specimens.Add(Container{ Width: Length.Percent(100), Height: Length.Percent(100), AlignItems: AlignItems.Center, JustifyContent: JustifyContent.Center,
        BorderRadius: Theme.CardRadius, BackgroundGradient: Theme.CardHeader,
        Box([]BoxShadow{ BoxShadow{ OffsetY: 8, Blur: 16, Spread: 2, Color: shade, Inset: inset } }, Theme.InnerRadius) })
    }
    return specimens
  }

  private func Box(shadows []BoxShadow, radius float64) Container -> Container{
    Width: Length.Percent(52), Height: Length.Percent(46), BorderRadius: radius, BackgroundColor: Theme.PanelRaised, BoxShadows: shadows,
  }
}

package GooSoftwareRendererFixtures

import Goo
import System
import System.Collections.Generic

/// Group opacity, blend mode, rounded clip and backdrop blur fixture.
class LayersScene : Cell {
  override func Build() Blob -> SpecimenPanels(7, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let specimens = List[Blob]()
    for opacity in []float64{ 0.25, 0.5, 0.9 } {
      let group = Overlapping()
      group.Opacity = opacity
      specimens.Add(group)
    }
    for inner in []float64{ 0.4, 0.8 } {
      let outer = Overlapping()
      outer.Opacity = 0.6
      let nested = Overlapping()
      nested.Opacity = inner
      nested.Position = PositionType.Absolute
      nested.Left = Percent(30)
      nested.Top = Percent(30)
      nested.Width = Percent(70)
      nested.Height = Percent(70)
      outer.Add(nested)
      specimens.Add(outer)
    }
    for mode in Enum.GetValues[BlendMode]() {
      specimens.Add(Container{ Width: Percent(90), Height: Percent(80), BackgroundGradient: Theme.CardHeader,
        Container{ Position: PositionType.Absolute, Left: Percent(25), Top: Percent(20), Width: Percent(60), Height: Percent(60),
          BorderRadius: Theme.InnerRadius, BackgroundGradient: Theme.Glow, BlendMode: mode } })
    }
    for radius in []float64{ 24, Theme.PillRadius } {
      let clip = Container{ Width: Percent(90), Height: Percent(70), FlexWrap: FlexWrap.Wrap, Overflow: Overflow.Hidden,
        BorderRadius: radius, BorderTopRightRadius: 4, BackgroundColor: Theme.Ink(dark) }
      for index in 0 ... 4 {
        clip.Add(Container{ Width: Percent(50), Height: Percent(50), BackgroundColor: index % 3 == 0 ? Theme.Accent : Theme.Overlay })
      }
      specimens.Add(clip)
    }
    for blur in []float64{ 4, 12, 32 } {
      specimens.Add(Container{ Width: Percent(100), Height: Percent(100), AlignItems: AlignItems.Center, JustifyContent: JustifyContent.Center,
        BackgroundGradient: Theme.Stripes,
        Container{ Width: Percent(80), Height: Percent(50), BorderRadius: Theme.CardRadius, BackgroundColor: Color.Rgba(255, 255, 255, 40), BackdropBlur: blur } })
    }
    return specimens
  }

  private func Overlapping() Container -> Container{
    Width: Percent(90), Height: Percent(80),
    Container{ Position: PositionType.Absolute, Left: 0, Top: 0, Width: Percent(60), Height: Percent(60), BackgroundColor: Theme.Accent },
    Container{ Position: PositionType.Absolute, Left: Percent(20), Top: Percent(20), Width: Percent(60), Height: Percent(60),
      BorderRadius: Theme.CardRadius, BackgroundColor: Theme.Warning },
    Container{ Position: PositionType.Absolute, Left: Percent(40), Top: Percent(40), Width: Percent(60), Height: Percent(60),
      BorderRadius: Theme.PillRadius, BackgroundGradient: Theme.TopBar },
  }
}

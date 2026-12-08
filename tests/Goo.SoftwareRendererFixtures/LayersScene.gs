package GooSoftwareRendererFixtures

import Goo
import System
import System.Collections.Generic

/// Group opacity, blend mode, rounded clip and backdrop blur fixture.
class LayersScene : Cell {
  protected override func Build() Blob -> SpecimenPanels(7, Specimens)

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
      nested.Left = Length.Percent(30)
      nested.Top = Length.Percent(30)
      nested.Width = Length.Percent(70)
      nested.Height = Length.Percent(70)
      outer.Add(nested)
      specimens.Add(outer)
    }
    for mode in Enum.GetValues[BlendMode]() {
      specimens.Add(Container{ Width: Length.Percent(90), Height: Length.Percent(80), BackgroundGradient: Theme.CardHeader,
        Container{ Position: PositionType.Absolute, Left: Length.Percent(25), Top: Length.Percent(20), Width: Length.Percent(60), Height: Length.Percent(60),
          BorderRadius: Theme.InnerRadius, BackgroundGradient: Theme.Glow, BlendMode: mode } })
    }
    for radius in []float64{ 24, Theme.PillRadius } {
      let clip = Container{ Width: Length.Percent(90), Height: Length.Percent(70), FlexWrap: FlexWrap.Wrap, Overflow: Overflow.Hidden,
        BorderRadius: radius, BorderTopRightRadius: 4, BackgroundColor: Theme.Ink(dark) }
      for index in 0 ... 4 {
        clip.Add(Container{ Width: Length.Percent(50), Height: Length.Percent(50), BackgroundColor: index % 3 == 0 ? Theme.Accent : Theme.Overlay })
      }
      specimens.Add(clip)
    }
    for blur in []float64{ 4, 12, 32 } {
      specimens.Add(Container{ Width: Length.Percent(100), Height: Length.Percent(100), AlignItems: AlignItems.Center, JustifyContent: JustifyContent.Center,
        BackgroundGradient: Theme.Stripes,
        Container{ Width: Length.Percent(80), Height: Length.Percent(50), BorderRadius: Theme.CardRadius, BackgroundColor: Color.Rgba(255, 255, 255, 40), BackdropBlur: blur } })
    }
    return specimens
  }

  private func Overlapping() Container -> Container{
    Width: Length.Percent(90), Height: Length.Percent(80),
    Container{ Position: PositionType.Absolute, Left: 0, Top: 0, Width: Length.Percent(60), Height: Length.Percent(60), BackgroundColor: Theme.Accent },
    Container{ Position: PositionType.Absolute, Left: Length.Percent(20), Top: Length.Percent(20), Width: Length.Percent(60), Height: Length.Percent(60),
      BorderRadius: Theme.CardRadius, BackgroundColor: Theme.Warning },
    Container{ Position: PositionType.Absolute, Left: Length.Percent(40), Top: Length.Percent(40), Width: Length.Percent(60), Height: Length.Percent(60),
      BorderRadius: Theme.PillRadius, BackgroundGradient: Theme.TopBar },
  }
}

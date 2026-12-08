package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Rotation, skew, scale and combined transform fixture over solid, rounded, bordered, gradient and nested boxes.
class TransformsScene : Cell {
  protected override func Build() Blob -> SpecimenPanels(9, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let transforms = []Transform{
      Transform{ Rotate: 5 }, Transform{ Rotate: 30 }, Transform{ Rotate: 45 }, Transform{ Rotate: 90 },
      Transform{ Rotate: 180 }, Transform{ SkewX: 20 }, Transform{ SkewY: -15 },
      Transform{ ScaleX: 1.3, ScaleY: 0.6 }, Transform{ Rotate: 30, SkewX: 12, ScaleX: 0.8, ScaleY: 1.15, TranslateX: 6 },
    }
    let specimens = List[Blob]()
    for kind in 0 ... 5 {
      for transform in transforms { specimens.Add(Target(kind, transform, dark)) }
    }
    for radius in []float64{ 0, Theme.CardRadius } {
      let clip = Container{ Width: Length.Percent(70), Height: Length.Percent(56), FlexDirection: FlexDirection.Row, Overflow: Overflow.Hidden,
        BorderRadius: radius, BackgroundColor: Theme.Muted, Transform: Transform{ Rotate: 20, SkewY: 8 } }
      for index in 0 ... 3 {
        clip.Add(Container{ Width: Length.Percent(45), FlexShrink: 0, BackgroundColor: index == 1 ? Theme.Warning : Theme.Accent, BackgroundGradient: index == 2 ? Theme.CardHeader : nil })
      }
      specimens.Add(clip)
    }
    return specimens
  }

  private func Target(kind int32, transform Transform, dark bool) Container {
    let box = Container{ Width: Length.Percent(64), Height: Length.Percent(44), Transform: transform }
    switch kind {
      case 0 { box.BackgroundColor = Theme.Accent }
      case 1 {
        box.BackgroundColor = Theme.Warning
        box.BorderRadius = Theme.CardRadius
      }
      case 2 {
        box.BorderWidth = 3
        box.BorderColor = Theme.Ink(dark)
        box.BorderRadius = 6
      }
      case 3 { box.BackgroundGradient = Theme.CardHeader }
      case _ {
        box.BackgroundColor = Theme.PanelRaised
        box.Padding = Theme.CardInset
        box.Gap = 4
        box.Add(Container{ FlexGrow: 1.0, BackgroundColor: Theme.Accent })
        box.Add(Container{ FlexGrow: 1.0, BorderRadius: Theme.InnerRadius, BackgroundColor: Theme.Overlay })
      }
    }
    return box
  }
}

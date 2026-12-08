package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Rotation, skew and scale fixture over text, images, paths, shadows, styled borders, groups, clips and nested transforms.
class TransformedContentScene : Cell {
  private let gauge ImageSource = loadImage("drawing-a-gauge.png")
  private let skew Transform = Transform{ SkewX: 20 }
  private let combined Transform = Transform{ Rotate: 30, SkewX: 12, ScaleX: 0.8, ScaleY: 1.15 }

  protected override func Build() Blob -> SpecimenPanels(6, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let ink = Theme.Ink(dark)
    let shade = dark ? Color.Rgba(0, 0, 0, 230) : Color.Rgba(20, 30, 50, 140)
    let body = Style{ FontSize: 11, Color: ink }
    let specimens = List[Blob]()
    for t in []Transform{ Rotation(5), Rotation(30), Rotation(90), Rotation(180), skew, Transform{ ScaleX: 1.5, ScaleY: 0.7 } } {
      specimens.Add(Text{ BasedOn: body, Content: "Rotated line", Transform: t })
      specimens.Add(Text{ BasedOn: body, Content: "Pack my box with five dozen liquor jugs", Width: Length.Percent(70), Transform: t })
      specimens.Add(Text{ BasedOn: body, Content: "Underlined", TextDecoration: TextDecoration.Underline, Transform: t })
      specimens.Add(Text{ BasedOn: body, Content: "Shadow", FontSize: 15, FontWeight: 700,
        TextShadow: TextShadow{ OffsetX: 1, OffsetY: 2, Blur: 2, Color: Theme.Overlay }, Transform: t })
    }
    for t in []Transform{ Rotation(5), Rotation(30), skew, combined } {
      specimens.Add(Image{ Source: gauge, Fit: ContentFit.Cover, Width: Length.Percent(70), Height: Length.Percent(60), BorderRadius: Theme.CardRadius, Transform: t })
      specimens.Add(Container{ Width: Length.Percent(70), Height: Length.Percent(60), BackgroundImageSource: gauge, BackgroundImageFit: ContentFit.Cover, Transform: t })
    }
    for t in []Transform{ Rotation(30), Rotation(45), skew, Transform{ ScaleX: 2, ScaleY: 0.5 } } {
      specimens.Add(Shape{ Width: Length.Percent(60), Height: Length.Percent(60), Path: PathsScene.Star, Fill: Paint(Theme.Accent), Transform: t })
      specimens.Add(Shape{ Width: Length.Percent(60), Height: Length.Percent(60), Path: PathsScene.Wave, Transform: t,
        Stroke: Stroke.Dashed(ink, 4, []float64{ 8, 6 }, 0, cap: StrokeCap.Round) })
      specimens.Add(Svg{ Source: PathsScene.Icons[1], Width: 24, Height: 24, Transform: t })
    }
    for t in []Transform{ Rotation(5), Rotation(30), skew } {
      for inset in []bool{ false, true } {
        specimens.Add(Container{ Width: Length.Percent(60), Height: Length.Percent(50), BorderRadius: Theme.InnerRadius, BackgroundColor: Theme.PanelRaised,
          BoxShadow: BoxShadow{ OffsetY: 6, Blur: 10, Color: inset ? Theme.Accent : shade, Inset: inset }, Transform: t })
      }
    }
    for t in []Transform{ Rotation(30), skew } {
      for style in []BorderStyle{ BorderStyle.Dashed, BorderStyle.Dotted } {
        specimens.Add(Container{ Width: Length.Percent(60), Height: Length.Percent(50), BorderStyle: style, BorderWidth: 3, BorderColor: Theme.Accent,
          BorderRadius: Theme.CardRadius, Transform: t })
      }
    }
    for t in []Transform{ Rotation(30), combined } {
      specimens.Add(Container{ Width: Length.Percent(70), Height: Length.Percent(60), Opacity: 0.5, Transform: t,
        Container{ Position: PositionType.Absolute, Left: 0, Top: 0, Width: Length.Percent(65), Height: Length.Percent(65), BackgroundColor: Theme.Accent },
        Container{ Position: PositionType.Absolute, Left: Length.Percent(35), Top: Length.Percent(35), Width: Length.Percent(65), Height: Length.Percent(65),
          BorderRadius: Theme.InnerRadius, BackgroundColor: Theme.Warning } })
      specimens.Add(Container{ Width: Length.Percent(70), Height: Length.Percent(60), Overflow: Overflow.Hidden, BorderRadius: Theme.CardRadius,
        BackgroundColor: Theme.Muted, Transform: t,
        Image{ Source: gauge, Fit: ContentFit.Cover, Width: Length.Percent(100), Height: Length.Percent(70) },
        Text{ BasedOn: body, Content: "Clipped caption text" } })
    }
    for child in []Transform{ Rotation(-30), Transform{ ScaleX: 0.6, ScaleY: 1.3 } } {
      specimens.Add(Container{ Width: Length.Percent(60), Height: Length.Percent(50), Padding: Theme.CardInset, BackgroundColor: Theme.Accent, Transform: Rotation(30),
        Container{ FlexGrow: 1.0, BorderRadius: Theme.InnerRadius, BackgroundColor: Theme.Overlay, Transform: child } })
    }
    return specimens
  }

  private func Rotation(degrees float64) Transform -> Transform{ Rotate: degrees }
}

package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Rotation, skew and scale fixture over text, images, paths, shadows, styled borders, groups, clips and nested transforms.
class TransformedContentScene : Cell {
  private let gauge ImageSource = loadImage("drawing-a-gauge.png")
  private let skew PanelTransform = PanelTransform{ SkewX: 20 }
  private let combined PanelTransform = PanelTransform{ Rotate: 30, SkewX: 12, ScaleX: 0.8, ScaleY: 1.15 }

  override func Build() Blob -> SpecimenPanels(6, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let ink = Theme.Ink(dark)
    let shade = dark ? Color.Rgba(0, 0, 0, 230) : Color.Rgba(20, 30, 50, 140)
    let body = Style{ FontSize: 11, Color: ink }
    let specimens = List[Blob]()
    for t in []PanelTransform{ Rotation(5), Rotation(30), Rotation(90), Rotation(180), skew, PanelTransform{ ScaleX: 1.5, ScaleY: 0.7 } } {
      specimens.Add(Text{ BasedOn: body, Content: "Rotated line", Transform: t })
      specimens.Add(Text{ BasedOn: body, Content: "Pack my box with five dozen liquor jugs", Width: Percent(70), Transform: t })
      specimens.Add(Text{ BasedOn: body, Content: "Underlined", TextDecoration: TextDecoration.Underline, Transform: t })
      specimens.Add(Text{ BasedOn: body, Content: "Shadow", FontSize: 15, FontWeight: 700,
        TextShadow: TextShadow{ OffsetX: 1, OffsetY: 2, Blur: 2, Color: Theme.Overlay }, Transform: t })
    }
    for t in []PanelTransform{ Rotation(5), Rotation(30), skew, combined } {
      specimens.Add(Image{ Source: gauge, Fit: ImageFit.Cover, Width: Percent(70), Height: Percent(60), BorderRadius: Theme.CardRadius, Transform: t })
      specimens.Add(Container{ Width: Percent(70), Height: Percent(60), BackgroundImageSource: gauge, BackgroundImageFit: ImageFit.Cover, Transform: t })
    }
    for t in []PanelTransform{ Rotation(30), Rotation(45), skew, PanelTransform{ ScaleX: 2, ScaleY: 0.5 } } {
      specimens.Add(Shape{ Width: Percent(60), Height: Percent(60), Path: PathsScene.Star, Fill: VectorPaint(Theme.Accent), Transform: t })
      specimens.Add(Shape{ Width: Percent(60), Height: Percent(60), Path: PathsScene.Wave, Transform: t,
        Stroke: VectorStroke(4, ink){ .Cap: StrokeCap.Round, .Dashes: DashPattern([]float64{ 8, 6 }, 0) } })
      specimens.Add(Vector{ Source: PathsScene.Icons[1], Width: 24, Height: 24, Transform: t })
    }
    for t in []PanelTransform{ Rotation(5), Rotation(30), skew } {
      for inset in []bool{ false, true } {
        specimens.Add(Container{ Width: Percent(60), Height: Percent(50), BorderRadius: Theme.InnerRadius, BackgroundColor: Theme.PanelRaised,
          BoxShadow: BoxShadow{ OffsetY: 6, Blur: 10, Color: inset ? Theme.Accent : shade, Inset: inset }, Transform: t })
      }
    }
    for t in []PanelTransform{ Rotation(30), skew } {
      for style in []BorderStyle{ BorderStyle.Dashed, BorderStyle.Dotted } {
        specimens.Add(Container{ Width: Percent(60), Height: Percent(50), BorderStyle: style, BorderWidth: 3, BorderColor: Theme.Accent,
          BorderRadius: Theme.CardRadius, Transform: t })
      }
    }
    for t in []PanelTransform{ Rotation(30), combined } {
      specimens.Add(Container{ Width: Percent(70), Height: Percent(60), Opacity: 0.5, Transform: t,
        Container{ Position: PositionType.Absolute, Left: 0, Top: 0, Width: Percent(65), Height: Percent(65), BackgroundColor: Theme.Accent },
        Container{ Position: PositionType.Absolute, Left: Percent(35), Top: Percent(35), Width: Percent(65), Height: Percent(65),
          BorderRadius: Theme.InnerRadius, BackgroundColor: Theme.Warning } })
      specimens.Add(Container{ Width: Percent(70), Height: Percent(60), Overflow: Overflow.Hidden, BorderRadius: Theme.CardRadius,
        BackgroundColor: Theme.Muted, Transform: t,
        Image{ Source: gauge, Fit: ImageFit.Cover, Width: Percent(100), Height: Percent(70) },
        Text{ BasedOn: body, Content: "Clipped caption text" } })
    }
    for child in []PanelTransform{ Rotation(-30), PanelTransform{ ScaleX: 0.6, ScaleY: 1.3 } } {
      specimens.Add(Container{ Width: Percent(60), Height: Percent(50), Padding: Theme.CardInset, BackgroundColor: Theme.Accent, Transform: Rotation(30),
        Container{ FlexGrow: 1.0, BorderRadius: Theme.InnerRadius, BackgroundColor: Theme.Overlay, Transform: child } })
    }
    return specimens
  }

  private func Rotation(degrees float64) PanelTransform -> PanelTransform{ Rotate: degrees }
}

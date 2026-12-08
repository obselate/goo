package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Vector path and SVG fixture with fill rules, caps, joins, dashes, stroke widths, icons and path clips.
class PathsScene : Cell {
  shared {
    internal let Star VectorPath = VectorPath.Parse("M 50 4 L 79 95 L 2 38 L 98 38 L 21 95 Z", 100.0, 100.0)
    internal let Wave VectorPath = VectorPath.Parse("M 8 60 C 30 0 50 110 92 30", 100.0, 100.0)
    internal let Icons []SvgSource = []SvgSource{
      SvgSource.Parse("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='#47CDB5' d='M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z'/></svg>"),
      SvgSource.Parse("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><circle cx='12' cy='12' r='9' fill='none' stroke='#F0AA3C' stroke-width='2'/><path d='M8 12.5l3 3 5-6' fill='none' stroke='#F05A78' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/></svg>"),
    }
  }

  private let rings VectorPath = VectorPath.Parse("M 4 4 H 96 V 96 H 4 Z M 24 50 A 26 26 0 1 1 76 50 A 26 26 0 1 1 24 50 Z", 100.0, 100.0)
  private let line VectorPath = VectorPath.Parse("M 18 50 L 82 50", 100.0, 100.0)
  private let wedge VectorPath = VectorPath.Parse("M 14 80 L 50 16 L 86 80", 100.0, 100.0)
  private let blob VectorPath = VectorPath.Parse("M 10 70 Q 10 10 50 14 A 36 36 0 0 1 90 60 L 70 92 L 40 70 Z", 100.0, 100.0)

  protected override func Build() Blob -> SpecimenPanels(8, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let ink = Theme.Ink(dark)
    let specimens = List[Blob]()
    for path in []VectorPath{ Star, rings } {
      for rule in []FillRule{ FillRule.NonZero, FillRule.EvenOdd } { specimens.Add(Figure(path, Paint(Theme.Accent), nil, rule)) }
    }
    for cap in []StrokeCap{ StrokeCap.Butt, StrokeCap.Round, StrokeCap.Square } {
      specimens.Add(Figure(line, nil, Stroke(ink, 14, cap: cap), FillRule.NonZero))
    }
    for join in []StrokeJoin{ StrokeJoin.Miter, StrokeJoin.Round, StrokeJoin.Bevel } {
      specimens.Add(Figure(wedge, nil, Stroke(Theme.Warning, 12, join: join), FillRule.NonZero))
    }
    specimens.Add(Figure(Wave, nil, Stroke.Dashed(ink, 4, []float64{ 10, 6 }, 0), FillRule.NonZero))
    specimens.Add(Figure(Wave, nil, Stroke.Dashed(ink, 4, []float64{ 0, 9 }, 0, cap: StrokeCap.Round), FillRule.NonZero))
    specimens.Add(Figure(blob, nil, Stroke.Dashed(Theme.Overlay, 3, []float64{ 12, 4, 2, 4 }, 3), FillRule.NonZero))
    for width in []float64{ 0.5, 1, 2, 4, 8, 12 } { specimens.Add(Figure(Wave, nil, Stroke(ink, width), FillRule.NonZero)) }
    specimens.Add(Figure(blob, Paint(Theme.CardHeader), Stroke(ink, 2, join: StrokeJoin.Round), FillRule.NonZero))
    specimens.Add(Figure(Star, Paint(Theme.Glow), Stroke(ink, 3, join: StrokeJoin.Miter), FillRule.NonZero))
    for icon in Icons {
      for size in []float64{ 16, 24, 48 } { specimens.Add(Svg{ Source: icon, Width: size, Height: size }) }
    }
    for alpha in []int32{ 90, 180 } {
      specimens.Add(Container{ Width: Length.Percent(80), Height: Length.Percent(60), BackgroundGradient: Theme.Stripes,
        Figure(rings, Paint(Color.Rgba(240, 90, 120, alpha)), nil, FillRule.NonZero) })
    }
    for fit in []ContentFit{ ContentFit.Fill, ContentFit.Contain } {
      specimens.Add(Container{ Width: Length.Percent(90), Height: Length.Percent(60), ClipPath: Star, ClipPathFit: fit, BackgroundGradient: Theme.Stripes,
        Container{ Width: Length.Percent(50), Height: Length.Percent(100), BackgroundColor: Theme.Accent } })
    }
    specimens.Add(Container{ Width: Length.Percent(80), Height: Length.Percent(60), ClipPath: rings, ClipPathFillRule: FillRule.EvenOdd, BackgroundGradient: Theme.CardHeader })
    return specimens
  }

  private func Figure(path VectorPath, fill Paint?, stroke Stroke?, rule FillRule) Shape -> Shape{
    Width: Length.Percent(80), Height: Length.Percent(60), Path: path, Fill: fill, Stroke: stroke, FillRule: rule,
  }
}

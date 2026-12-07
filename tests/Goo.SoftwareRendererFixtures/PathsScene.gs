package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Vector path and SVG fixture with fill rules, caps, joins, dashes, stroke widths, icons and path clips.
class PathsScene : Cell {
  shared {
    internal let Star VectorPath = PathBuilder(0, 0, 100, 100).MoveTo(50, 4).LineTo(79, 95).LineTo(2, 38).LineTo(98, 38).LineTo(21, 95).Close().Build()
    internal let Wave VectorPath = PathBuilder(0, 0, 100, 100).MoveTo(8, 60).CubicTo(30, 0, 50, 110, 92, 30).Build()
    internal let Icons []VectorAsset = []VectorAsset{
      Svg.Parse("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><path fill='#47CDB5' d='M12 2l3 7h7l-5.5 4.5 2 7.5L12 16.5 5.5 21l2-7.5L2 9h7z'/></svg>"),
      Svg.Parse("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><circle cx='12' cy='12' r='9' fill='none' stroke='#F0AA3C' stroke-width='2'/><path d='M8 12.5l3 3 5-6' fill='none' stroke='#F05A78' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'/></svg>"),
    }
  }

  private let rings VectorPath = PathBuilder(0, 0, 100, 100).Rectangle(4, 4, 92, 92).Ellipse(24, 24, 52, 52).Build()
  private let line VectorPath = PathBuilder(0, 0, 100, 100).MoveTo(18, 50).LineTo(82, 50).Build()
  private let wedge VectorPath = PathBuilder(0, 0, 100, 100).MoveTo(14, 80).LineTo(50, 16).LineTo(86, 80).Build()
  private let blob VectorPath = PathBuilder(0, 0, 100, 100).MoveTo(10, 70).QuadraticTo(10, 10, 50, 14)
    .ArcTo(36, 36, 0, false, true, 90, 60).LineTo(70, 92).LineTo(40, 70).Close().Build()

  override func Build() Blob -> SpecimenPanels(8, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let ink = Theme.Ink(dark)
    let specimens = List[Blob]()
    for path in []VectorPath{ Star, rings } {
      for rule in []FillRule{ FillRule.NonZero, FillRule.EvenOdd } { specimens.Add(Figure(path, VectorPaint(Theme.Accent), nil, rule)) }
    }
    for cap in []StrokeCap{ StrokeCap.Butt, StrokeCap.Round, StrokeCap.Square } {
      specimens.Add(Figure(line, nil, VectorStroke(14, ink){ .Cap: cap }, FillRule.NonZero))
    }
    for join in []StrokeJoin{ StrokeJoin.Miter, StrokeJoin.Round, StrokeJoin.Bevel } {
      specimens.Add(Figure(wedge, nil, VectorStroke(12, Theme.Warning){ .Join: join }, FillRule.NonZero))
    }
    specimens.Add(Figure(Wave, nil, VectorStroke(4, ink){ .Dashes: DashPattern([]float64{ 10, 6 }, 0) }, FillRule.NonZero))
    specimens.Add(Figure(Wave, nil, VectorStroke(4, ink){ .Cap: StrokeCap.Round, .Dashes: DashPattern([]float64{ 0, 9 }, 0) }, FillRule.NonZero))
    specimens.Add(Figure(blob, nil, VectorStroke(3, Theme.Overlay){ .Dashes: DashPattern([]float64{ 12, 4, 2, 4 }, 3) }, FillRule.NonZero))
    for width in []float64{ 0.5, 1, 2, 4, 8, 12 } { specimens.Add(Figure(Wave, nil, VectorStroke(width, ink), FillRule.NonZero)) }
    specimens.Add(Figure(blob, VectorPaint(Theme.CardHeader), VectorStroke(2, ink){ .Join: StrokeJoin.Round }, FillRule.NonZero))
    specimens.Add(Figure(Star, VectorPaint(Theme.Glow), VectorStroke(3, ink){ .Join: StrokeJoin.Miter }, FillRule.NonZero))
    for icon in Icons {
      for size in []float64{ 16, 24, 48 } { specimens.Add(Vector{ Source: icon, Width: size, Height: size }) }
    }
    for alpha in []int32{ 90, 180 } {
      specimens.Add(Container{ Width: Percent(80), Height: Percent(60), BackgroundGradient: Theme.Stripes,
        Figure(rings, VectorPaint(Color.Rgba(240, 90, 120, alpha)), nil, FillRule.NonZero) })
    }
    for fit in []ShapeFit{ ShapeFit.Fill, ShapeFit.Contain } {
      specimens.Add(Container{ Width: Percent(90), Height: Percent(60), ClipPath: Star, ClipPathFit: fit, BackgroundGradient: Theme.Stripes,
        Container{ Width: Percent(50), Height: Percent(100), BackgroundColor: Theme.Accent } })
    }
    specimens.Add(Container{ Width: Percent(80), Height: Percent(60), ClipPath: rings, ClipPathFillRule: FillRule.EvenOdd, BackgroundGradient: Theme.CardHeader })
    return specimens
  }

  private func Figure(path VectorPath, fill VectorPaint?, stroke VectorStroke?, rule FillRule) Shape -> Shape{
    Width: Percent(80), Height: Percent(60), Path: path, Fill: fill, Stroke: stroke, FillRule: rule,
  }
}

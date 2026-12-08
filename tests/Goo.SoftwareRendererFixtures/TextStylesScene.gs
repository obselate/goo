package GooSoftwareRendererFixtures

import Goo
import System.Collections.Generic

/// Text decoration, spacing, alignment, wrapping, truncation, shadow, stroke and bidirectional text fixture.
class TextStylesScene : Cell {
  private const Sample string = "Pack my box with five dozen liquor jugs"

  protected override func Build() Blob -> SpecimenPanels(4, Specimens)

  private func Specimens(dark bool) List[Blob] {
    let ink = Theme.Ink(dark)
    let body = Style{ Width: Length.Percent(100), FontSize: 15, Color: ink }
    let specimens = List[Blob]()
    for decoration in []TextDecoration{ TextDecoration.Underline, TextDecoration.LineThrough, TextDecoration.Underline | TextDecoration.LineThrough } {
      specimens.Add(Text{ BasedOn: body, Content: Sample, TextDecoration: decoration })
    }
    for spacing in []float64{ -0.5, 2, 6 } { specimens.Add(Text{ BasedOn: body, Content: Sample, LetterSpacing: spacing }) }
    for align in []TextAlign{ TextAlign.Left, TextAlign.Center, TextAlign.Right, TextAlign.Start, TextAlign.End } {
      specimens.Add(Text{ BasedOn: body, Content: Sample, TextAlign: align })
    }
    specimens.Add(Text{ BasedOn: body, Content: Sample, TextWrap: TextWrap.NoWrap, TextTrimming: TextTrimming.Ellipsis })
    specimens.Add(Text{ BasedOn: body, Content: "$Sample. $Sample.", TextWrap: TextWrap.NoWrap, TextTrimming: TextTrimming.Fade })
    specimens.Add(Container{ Width: Length.Percent(100), Height: 34, Overflow: Overflow.Hidden, OverflowFade: Edges{ Left: 18, Right: 24 },
      BackgroundColor: dark ? Theme.Panel : Theme.Light, Padding: Edges{ Left: 6, Right: 6 },
      Text{ BasedOn: body, Content: "$Sample. $Sample.", TextWrap: TextWrap.NoWrap } })
    specimens.Add(Text{ BasedOn: body, Content: "$Sample. $Sample. $Sample.", TextMaxLines: 2, TextTrimming: TextTrimming.Ellipsis })
    specimens.Add(Text{ BasedOn: body, Content: "$Sample. $Sample.", LineHeight: 1.8 })
    specimens.Add(Container{ Width: Length.Percent(100), Padding: 10, BorderRadius: Theme.CardRadius, BackgroundGradient: Theme.CardHeader,
      Text{ BasedOn: body, Content: Sample, Color: Theme.InkOnDark } })
    specimens.Add(Container{ Width: Length.Percent(100), Padding: 10, BackgroundColor: Theme.Translucent, Text{ BasedOn: body, Content: Sample } })
    specimens.Add(Container{ Width: Length.Percent(100), Height: 36, Padding: Edges{ Left: 10, Right: 10 }, Overflow: Overflow.Hidden,
      BorderRadius: Theme.PillRadius, BackgroundColor: Theme.Accent, Text{ Content: "$Sample. $Sample.", FontSize: 22, FontWeight: 700, Color: Theme.Dark } })
    specimens.Add(Text{ BasedOn: body, Content: Sample, FontSize: 22, TextShadow: TextShadow{ OffsetX: 2, OffsetY: 2, Color: Theme.Overlay } })
    specimens.Add(Text{ BasedOn: body, Content: Sample, FontSize: 22, TextShadow: TextShadow{ OffsetY: 3, Blur: 6, Color: Theme.Warning } })
    specimens.Add(Text{ BasedOn: body, Content: Sample, FontSize: 22, TextShadows: []TextShadow{ TextShadow{ OffsetX: -2, Color: Theme.Accent }, TextShadow{ OffsetX: 2, Blur: 3, Color: Theme.Overlay } } })
    specimens.Add(Text{ BasedOn: body, Content: Sample, Color: Theme.Warning, FontSize: 24, FontWeight: 800, TextStrokeWidth: 1.5, TextStrokeColor: ink })
    specimens.Add(Text{ BasedOn: body, Content: Sample, TextTransform: TextTransform.Uppercase })
    specimens.Add(Text{ BasedOn: body, Content: Sample, FontStyle: FontStyle.Italic, FontWeight: 300 })
    specimens.Add(Text(TextSpan("Mixed ", Style{ FontSize: 12 }), TextSpan("sizes ", Style{ FontSize: 22, FontWeight: 800 }),
      TextSpan("and ", Style{ FontSize: 15, FontStyle: FontStyle.Italic }), TextSpan("weights", Style{ FontSize: 28, FontWeight: 200, Color: Theme.Overlay })) {
      .Width: Length.Percent(100), .Color: ink })
    specimens.Add(Text{ BasedOn: body, Content: "שלום עולם 123", Direction: Direction.RightToLeft, Language: "he" })
    specimens.Add(Text{ BasedOn: body, Content: "مرحبا بالعالم", Direction: Direction.RightToLeft, Language: "ar" })
    specimens.Add(Text{ BasedOn: body, Content: "e\u0301 a\u0300 o\u0308 n\u0303 Tiếng Việt", FontSize: 20 })
    return specimens
  }
}

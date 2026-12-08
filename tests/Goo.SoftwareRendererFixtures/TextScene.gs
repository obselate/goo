package GooSoftwareRendererFixtures

import Goo

/// Text fixture with dark-on-light and light-on-dark panels at four sizes.
class TextScene : Cell {
  private const Paragraph string = "The quick brown fox jumps over the lazy dog while a software rasterizer compares every glyph edge, kerning pair and wrapped line against the Vulkan renderer, one pixel at a time."

  protected override func Build() Blob {
    let root = Container{ Width: Length.Percent(100), Height: Length.Percent(100), FlexDirection: FlexDirection.Row }
    root.Add(Panel(Theme.Light, Theme.InkOnLight))
    root.Add(Panel(Theme.Dark, Theme.InkOnDark))
    return root
  }

  private func Panel(background Color, ink Color) Container {
    let panel = Container{ FlexGrow: 1.0, FlexBasis: 0, Padding: 24, JustifyContent: JustifyContent.SpaceBetween, BackgroundColor: background }
    for size in []float64{ 11, 13, 16, 24 } {
      let row = Container{ FlexDirection: FlexDirection.Row, Gap: 16 }
      row.Add(Text{ Content: "Regular ${size} px", FontSize: size, FontWeight: 400, Color: ink })
      row.Add(Text{ Content: "Bold ${size} px", FontSize: size, FontWeight: 700, Color: ink })
      panel.Add(row)
      panel.Add(Text{ Content: Paragraph, FontSize: size, Color: ink })
    }
    panel.Add(Text{ Content: "0123456789 .,:;!?'\"()[]{}<>/\\|@#$%&*+-=_~^", FontSize: 16, Color: ink })
    return panel
  }
}

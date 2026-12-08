package GooSoftwareRendererFixtures

import Goo

/// Dashboard fixture that uses only solid, gradient, border, radius and clip paint.
class ShapesScene : Cell {
  protected override func Build() Blob {
    let topBar = Container{ Height: 56, FlexDirection: FlexDirection.Row, AlignItems: AlignItems.Center,
      Padding: Edges{ Left: 16.5, Right: 16.5 }, Gap: 10.25, BackgroundGradient: Theme.TopBar }
    for index in 0 ... 6 {
      topBar.Add(Container{ FlexGrow: 1.0, Height: 20.5, BorderRadius: 40, BackgroundColor: Theme.Muted })
    }
    let rail = Container{ FlexBasis: Length.Percent(5.3), Padding: Edges{ Top: 12.5 }, Gap: 13.5, AlignItems: AlignItems.Center,
      BackgroundColor: Theme.Panel, BorderWidth: Edges{ Right: 1 }, BorderColor: Theme.Border }
    for index in 0 ... 12 {
      rail.Add(Container{ Width: Length.Percent(52), AspectRatio: 1.0, BackgroundColor: index % 4 == 0 ? Theme.Accent : Theme.PanelRaised,
        BorderTopLeftRadius: 4 + index, BorderTopRightRadius: 12, BorderBottomRightRadius: index % 3 * 5, BorderBottomLeftRadius: 30 })
    }
    let grid = Container{ FlexGrow: 1.0, Gap: 12.5 }
    for row in 0 ... 3 {
      let cards = Container{ FlexGrow: 1.0, FlexDirection: FlexDirection.Row, Gap: 12.5 }
      for column in 0 ... 4 {
        cards.Add(Card(row * 4 + column))
      }
      grid.Add(cards)
    }
    let buttons = Container{ FlexDirection: FlexDirection.Row, Gap: 8.75 }
    for index in 0 ... 10 {
      buttons.Add(Button(index))
    }
    let status = Container{ Height: 26, FlexDirection: FlexDirection.Row, AlignItems: AlignItems.Center, Gap: 6.5,
      Padding: Edges{ Left: 10.5, Right: 10.5 }, BackgroundColor: Theme.Panel, BorderWidth: Edges{ Top: 1.5 }, BorderColor: Theme.Border }
    for index in 0 ... 8 {
      status.Add(Container{ FlexGrow: index % 3 + 1.0, Height: 10.5, BorderRadius: 3, BackgroundColor: index % 2 == 0 ? Theme.Muted : Theme.PanelRaised })
    }
    let main = Container{ FlexGrow: 1.0, Padding: 14.5, Gap: 12.5 }
    main.Add(grid)
    main.Add(buttons)
    let body = Container{ FlexGrow: 1.0, FlexDirection: FlexDirection.Row }
    body.Add(rail)
    body.Add(main)
    let root = Container{ Width: Length.Percent(100), Height: Length.Percent(100) }
    root.Add(topBar)
    root.Add(body)
    root.Add(status)
    return root
  }

  private func Card(index int32) Container {
    let cornerRadius = 4.0 + index % 4 * 6
    let card = Container{ FlexGrow: 1.0, FlexBasis: 0, Padding: Theme.CardInset, Gap: 5.5, Overflow: Overflow.Hidden,
      BackgroundColor: Theme.Panel, BorderRadius: Theme.CardRadius, BorderTopRightRadius: cornerRadius,
      BorderWidth: index % 2 == 0 ? Edges{ Top: 1.5, Right: 3, Bottom: 4, Left: 2 } : Edges(1),
      BorderColor: Edges[Color]{ Top: Theme.EdgeTop, Right: Theme.EdgeRight, Bottom: Theme.EdgeBottom, Left: Theme.EdgeLeft } }
    if index % 3 == 0 { card.BackgroundGradient = Theme.Glow }
    let header = Container{ Height: 18.5, BorderRadius: Theme.InnerRadius, BorderTopRightRadius: Math.Max(0.0, cornerRadius - Theme.CardInset),
      BackgroundGradient: Theme.CardHeader, FlexDirection: FlexDirection.Row, JustifyContent: JustifyContent.End, Padding: 3 }
    header.Add(Container{ Width: 12, Height: 12, BorderRadius: 40, BackgroundColor: Theme.Overlay })
    card.Add(header)
    let chart = Container{ FlexGrow: 1.0, FlexDirection: FlexDirection.Row, AlignItems: AlignItems.End, Gap: 2.5,
      Overflow: Overflow.Hidden, BackgroundColor: Theme.PanelRaised }
    for series in 0 ... 14 {
      chart.Add(Container{ FlexGrow: 1.0, Height: Length.Percent(20 + (series * 37 + index * 19) % 95),
        Margin: Edges{ Left: series % 4 == 1 ? -4.5 : 0 }, BorderRadius: series % 3 * 1.5,
        BackgroundColor: series % 4 == 1 ? Theme.Overlay : series % 6 == 0 ? Theme.Accent : Theme.Muted })
    }
    card.Add(chart)
    let track = Container{ Height: 7.5, BorderRadius: 10, Overflow: Overflow.Hidden, BackgroundColor: Theme.Background,
      BorderWidth: 1, BorderColor: Theme.Border }
    track.Add(Container{ Width: Length.Percent(12.5 + index * 7.1), Height: Length.Percent(100), BackgroundGradient: Theme.Progress })
    card.Add(track)
    let actions = Container{ FlexDirection: FlexDirection.Row, Gap: 4.5 }
    for action in 0 ... 3 {
      actions.Add(Container{ FlexGrow: 1.0, Height: Theme.ControlHeight - 4, BorderRadius: Theme.InnerRadius,
        BackgroundColor: action == 0 ? Theme.Accent : Theme.Muted })
    }
    card.Add(actions)
    return card
  }

  private func Button(index int32) Container -> Container{
    FlexGrow: 1.0, Height: Theme.ControlHeight, BorderRadius: index % 3 == 0 ? 40 : 6,
    BorderWidth: index % 2 == 0 ? 1 : 1.5, BorderColor: index % 2 == 0 ? Theme.Accent : Theme.Warning,
    BackgroundColor: index % 4 == 0 ? Theme.AccentTint : Color.Transparent,
  }
}

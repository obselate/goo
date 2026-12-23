# Drawing a gauge

![A curved gauge](images/drawing-a-gauge.png)

Start with the [tutorial setup](../README.md#tutorial-setup). Replace `Program.gs` with this program, then run `goo dev`.

## Trim a curved stroke

Parse one `VectorPath` outside `Build` and reuse it for the track and value arcs with `Stroke.Solid` and `StrokeEnd`.

```gsharp
package Tutorial

import Goo

class Example : Cell {
    private let arc VectorPath = VectorPath.Parse("M 20 100 A 80 80 0 0 1 180 100", 200, 120)
    private var value float64 = 0.72

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Padding: 24,
        Gap: 12,
        BackgroundColor: Color.Hex(0x11141B),
        Color: Color.Hex(0xE6EAF2),
        Container{
            FlexGrow: 1,
            GaugeArc(Color.Hex(0x2A303E), 1.0),
            GaugeArc(Color.Hex(0x478AD1), value),
        },
        Text{Content: "${int32(value * 100)}%", FontSize: 22},
        Button{
            OnClick: () -> { value = if value > 0.5 { 0.35 } else { 0.72 } },
            Height: 34,
            Padding: Edges.Horizontal(14),
            BorderRadius: 6,
            BackgroundColor: Color.Hex(0x3664E0),
            Text("Change value"),
        },
    }

    private func GaugeArc(color Color, end float64) Shape -> Shape{
        Path: arc,
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Position: PositionType.Absolute,
        Stroke: Stroke.Solid(color, 10, cap: StrokeCap.Round),
        StrokeEnd: end,
    }
}

func Main() {
    Application.Configure("Drawing a gauge", "1.0.0", "com.example.tutorial")
    Application.Run(Window{Title: "Drawing a gauge", Size: LayoutSize(480, 380), Root: Example{}})
}
```

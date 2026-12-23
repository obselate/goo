# A resizable panel

Start with the [tutorial setup](../README.md#tutorial-setup). Replace `Program.gs` with this program, then run `goo dev`.

- `firstWidth` retains the left pane width on the Cell.
- Drag the divider with the primary pointer button or focus it and press Left or Right arrow keys.

```gsharp
package Tutorial

import Goo
import System

data struct SplitProps {
    var Width float64
    var MinWidth float64
    var First Blob
    var Second Blob
    var OnChange Action[float64]
}

class SplitPane : Cell[SplitProps] {
    private var dragging bool
    private var pointerId int64
    private var startX float64
    private var startWidth float64

    protected override func Build() Blob {
        let current = Math.Max(Props.MinWidth, Props.Width)
        return Row{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Container{Width: current, MinWidth: Props.MinWidth, Height: Length.Percent(100), FlexShrink: 0, Props.First},
            Container{
                Width: 6,
                Height: Length.Percent(100),
                FlexShrink: 0,
                Focusable: true,
                Cursor: Cursor.ResizeHorizontal,
                BackgroundColor: dragging ? Color.Hex(0x478AD1) : Color.Hex(0x2A303E),
                HoverStyle: Style{BackgroundColor: Color.Hex(0x3C4457)},
                Accessibility: Accessibility{
                    Role: AccessibilityRole.Separator,
                    Name: "Resize panes",
                    Orientation: AccessibilityOrientation.Vertical,
                },
                OnPointerDown: e -> {
                    if e.Button != PointerButton.Primary || dragging { return }
                    e.Capture()
                    dragging = true
                    pointerId = e.PointerId
                    startX = e.WindowPosition.X
                    startWidth = current
                },
                OnPointerMove: e -> {
                    if dragging && e.PointerId == pointerId {
                        Dispatch(Props.OnChange, Math.Max(Props.MinWidth, startWidth + e.WindowPosition.X - startX))
                    } else {
                        SkipRebuild()
                    }
                },
                OnPointerUp: e -> {
                    if dragging && e.PointerId == pointerId {
                        e.ReleaseCapture()
                        dragging = false
                    }
                },
                OnKeyDown: e -> {
                    if e.Key == Key.Left || e.Key == Key.Right {
                        let delta = e.Key == Key.Left ? -16.0 : 16.0
                        Dispatch(Props.OnChange, Math.Max(Props.MinWidth, current + delta))
                        return true
                    }
                    return false
                },
            },
            Container{Width: 0, MinWidth: Props.MinWidth, FlexGrow: 1, Height: Length.Percent(100), Props.Second},
        }
    }
}

class Example : Cell {
    private var firstWidth float64 = 200.0

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Padding: 16,
        BackgroundColor: Color.Hex(0x11141B),
        Color: Color.Hex(0xE6EAF2),
        Cell.Mount[SplitProps, SplitPane](
            SplitProps{
                Width: firstWidth,
                MinWidth: 120.0,
                First: Container{
                    Width: Length.Percent(100),
                    Height: Length.Percent(100),
                    Padding: 12,
                    BackgroundColor: Color.Hex(0x181C25),
                    Text("Navigation"),
                },
                Second: Column{
                    Width: Length.Percent(100),
                    Height: Length.Percent(100),
                    Padding: 12,
                    Gap: 12,
                    Text("Workspace"),
                    Button{
                        OnClick: () -> { firstWidth = 200.0 },
                        Padding: Edges.Horizontal(12),
                        Height: 32,
                        BorderRadius: 6,
                        BackgroundColor: Color.Hex(0x3664E0),
                        Text("Reset split"),
                    },
                },
                OnChange: (value float64) -> { firstWidth = value },
            },
            "panes"
        ),
    }
}

func Main() {
    Application.Configure("A resizable panel", "1.0.0", "com.example.tutorial")
    Application.Run(Window{Title: "A resizable panel", Size: LayoutSize(600, 320), Root: Example{}})
}
```

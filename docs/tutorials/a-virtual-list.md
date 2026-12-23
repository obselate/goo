# A virtual list

Start with the [tutorial setup](../README.md#tutorial-setup). Replace `Program.gs` with this program, then run `goo dev`.

## Quick fixed or variable lists with `Virtual.List`

For standard 1D lists, use `Virtual.List(count, itemExtent, renderItem)` (or the variable-height `Func[int32, float64]` overload):

```gsharp
let list = Virtual.List(items.Count, 32.0, i -> Text(items[i]))
list.FlexGrow = 1
list.MinHeight = 0
list.ScrollbarY = Scrollbar.Always
```

## Build custom virtual policies

Implement `VirtualSource` and `VirtualState` when you need custom 2D layouts, dynamic measurement, or custom anchoring. Omit `Content.Key` (or make it match `VirtualItem.Key`).

```gsharp
package Tutorial

import Goo
import System
import System.Collections.Generic

class FixedRowSource : VirtualSource {
    private let items IReadOnlyList[string]
    private let rowHeight float64

    init(items IReadOnlyList[string], rowHeight float64) {
        this.items = items
        this.rowHeight = rowHeight
    }

    public func State(current VirtualState?) VirtualState {
        let state = (current as FixedRowState) ?? FixedRowState()
        state.Update(items, rowHeight)
        return state
    }
}

class FixedRowState : VirtualState {
    private var items IReadOnlyList[string] = []string{}
    private var rowHeight float64 = 32.0
    private var start int32 = -1
    private var end int32 = -1
    private var lastWidth float64

    internal func Update(items IReadOnlyList[string], rowHeight float64) {
        this.items = items
        this.rowHeight = rowHeight
    }

    private func VisibleStart(viewport VirtualViewport) int32 ->
        Math.Max(0, int32(Math.Floor(viewport.ScrollOffset.Y / rowHeight)) - 2)

    private func VisibleEnd(viewport VirtualViewport) int32 ->
        Math.Min(items.Count, int32(Math.Ceiling((viewport.ScrollOffset.Y + viewport.Size.Height) / rowHeight)) + 2)

    public override func NeedsRealize(viewport VirtualViewport) bool ->
        VisibleStart(viewport) != start ||
        VisibleEnd(viewport) != end ||
        Math.Abs(viewport.Size.Width - lastWidth) > 0.5

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        let lo = VisibleStart(viewport)
        let hi = VisibleEnd(viewport)
        output.ItemCount = items.Count
        output.ContentSize = LayoutSize(viewport.Size.Width, float64(items.Count) * rowHeight)
        for i in lo ... hi {
            let text = items[i]
            output.Add(VirtualItem(
                text,
                i,
                0.0,
                float64(i) * rowHeight,
                Container{
                    Height: rowHeight,
                    JustifyContent: JustifyContent.Center,
                    Padding: Edges{Left: 12},
                    BorderWidth: Edges{Bottom: 1},
                    BorderColor: Color.Hex(0x2A303E),
                    Text{Content: text, Color: Color.Hex(0xE6EAF2)},
                },
                viewport.Size.Width,
                rowHeight
            ))
        }
        start = lo
        end = hi
        lastWidth = viewport.Size.Width
    }
}

class Example : Cell {
    private let items []string

    init() {
        let rows = [100000]string
        for index in 0 ... rows.Length {
            rows[index] = "Record ${index + 1}"
        }
        items = rows
    }

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Padding: 24,
        Gap: 12,
        BackgroundColor: Color.Hex(0x11141B),
        Color: Color.Hex(0xE6EAF2),
        Text{Content: "100,000 rows", FontSize: 18},
        Virtual{
            Source: FixedRowSource(items, 32.0),
            FlexGrow: 1,
            MinHeight: 0,
            OverflowY: Overflow.Scroll,
            ScrollbarY: Scrollbar.Always,
        },
    }
}

func Main() {
    Application.Configure("A virtual list", "1.0.0", "com.example.tutorial")
    Application.Run(Window{Title: "A virtual list", Size: LayoutSize(480, 480), Root: Example{}})
}
```

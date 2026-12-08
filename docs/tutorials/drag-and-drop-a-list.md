# Drag and drop a list

Start with the [tutorial setup](../README.md#tutorial-setup). Replace `Program.gs` with this program, then run `goo dev`.

## Reorder rows

Drop a row onto another row to move it before that row.

```gsharp
package Tutorial

import Goo
import System.Collections.Generic

class Example : Cell {
    private var items []string = []string{"Plan", "Build", "Review", "Ship"}

    protected override func Build() Blob {
        let rows = List[Blob]()
        for item in items {
            rows.Add(BuildRow(item))
        }
        return Column{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Padding: 24,
            Gap: 12,
            BackgroundColor: Color.Hex(0x11141B),
            Color: Color.Hex(0xE6EAF2),
            Text{Content: "Drag a row onto another row", FontSize: 18},
            ...rows,
        }
    }

    private func BuildRow(item string) Blob -> Container{
        Key: item,
        Padding: 12,
        BorderRadius: 6,
        BackgroundColor: Color.Hex(0x181C25),
        BorderWidth: 1,
        BorderColor: Color.Hex(0x2A303E),
        DragSource: DragSource((_ DragStartEvent) -> DragData(item, DragEffect.Move)),
        DropTarget: DropTarget(
            (event DragEvent) -> if event.Data.Value is string { DragEffect.Move } else { DragEffect.None },
            (event DragEvent) -> {
                if event.Kind == DragEventKind.Drop && event.Data.Value is string source && source != item {
                    let next = List[string](items)
                    next.Remove(source)
                    next.Insert(next.IndexOf(item), source)
                    items = next.ToArray()
                    Rebuild()
                }
            }
        ),
        Text{Content: item},
    }
}

func Main() {
    Application.Configure("Drag and drop a list", "1.0.0", "com.example.tutorial")
    Application.Run(Window{Title: "Drag and drop a list", Size: LayoutSize(480, 320), Root: Example{}})
}
```

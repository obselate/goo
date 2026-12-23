# A text input form

Start with the [tutorial setup](../README.md#tutorial-setup). Replace `Program.gs` with this program, then run `goo dev`.

- `name` retains the field value. `OnChange` updates it and automatically rebuilds `Example`.
- `OnSubmit` and `Button` both update `greeting`.
- Core `TextEntry` provides editing keys, clipboard, undo, IME, and Tab focus, and `Button` activates on Enter and Space automatically.

```gsharp
package Tutorial

import Goo

class Example : Cell {
    private var name string = "Ada"
    private var greeting string = "Enter a name and select Save."

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Padding: 24,
        Gap: 12,
        BackgroundColor: Color.Hex(0x11141B),
        Color: Color.Hex(0xE6EAF2),
        Text{Content: "Name", FontSize: 13, Color: Color.Hex(0x9BA4B5)},
        TextEntry{
            Width: Length.Percent(100),
            Height: 34,
            Padding: Edges.Horizontal(10),
            BorderRadius: 6,
            BorderWidth: 1,
            BorderColor: Color.Hex(0x2A303E),
            BackgroundColor: Color.Hex(0x181C25),
            Color: Color.Hex(0xE6EAF2),
            Value: name,
            OnChange: (value string) -> { name = value },
            OnSubmit: (value string) -> { greeting = "Hello, $value" },
        },
        Button{
            OnClick: () -> { greeting = "Hello, $name" },
            Height: 34,
            Padding: Edges.Horizontal(14),
            BorderRadius: 6,
            BackgroundColor: Color.Hex(0x3664E0),
            Text("Save"),
        },
        Text{Content: greeting},
    }
}

func Main() {
    Application.Configure("A text input form", "1.0.0", "com.example.tutorial")
    Application.Run(Window{Title: "A text input form", Size: LayoutSize(400, 240), Root: Example{}})
}
```

# Styling and themes

Start with the [tutorial setup](../README.md#tutorial-setup). Replace `Program.gs` with this program, then run `goo dev`.

Configure a core `Goo.Theme` (`Theme : Style`) with `Light` defaults and a `Dark` variant on `Window.Theme`. Changing `Host.ThemeMode` updates subscribed controls automatically.

```gsharp
package Tutorial

import Goo

class Example : Cell {
    private var dark bool = true

    protected override func Build() Blob {
        let theme = Theme.Read()
        return Column{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            Padding: 24,
            Gap: 12,
            Container{
                Padding: 16,
                BorderRadius: 8,
                BackgroundColor: theme?.GetColor("surface", Color.Hex(0x181C25)),
                Text{Content: "Theme tokens", FontSize: 20},
            },
            Button{
                OnClick: () -> {
                    dark = !dark
                    this.Host.ThemeMode = if dark { ThemeMode.Dark } else { ThemeMode.Light }
                },
                Text("Switch theme"),
            },
        }
    }
}

func Main() {
    Application.Configure("Styling and themes", "1.0.0", "com.example.tutorial")
    let light = Theme{
        BackgroundColor: Color.Hex(0xF5F7FA),
        Color: Color.Hex(0x11141B),
        Button: Style{
            Height: 34,
            Padding: Edges.Horizontal(14),
            BorderRadius: 6,
            BackgroundColor: Color.Hex(0x2F62D8),
            Color: Color.White,
        },
    }
    light.SetColor("surface", Color.White)

    let dark = Theme{
        BackgroundColor: Color.Hex(0x11141B),
        Color: Color.Hex(0xE6EAF2),
        Button: Style{
            Height: 34,
            Padding: Edges.Horizontal(14),
            BorderRadius: 6,
            BackgroundColor: Color.Hex(0x478AD1),
            Color: Color.White,
        },
    }
    dark.SetColor("surface", Color.Hex(0x181C25))
    light.Dark = dark

    let window = Window{
        Title: "Styling and themes",
        Size: LayoutSize(400, 220),
        Theme: light,
        ThemeMode: ThemeMode.Dark,
        Root: Example{},
    }
    Application.Run(window)
}
```

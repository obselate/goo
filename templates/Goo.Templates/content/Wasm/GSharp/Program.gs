package GooStarter

import Goo
import Goo.Wasm
import System

class Counter : Cell {
    private var count int32

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        Padding: 24,
        Gap: 12,
        BackgroundColor: Color.Rgb(24, 31, 43),
        Text{Content: "Count: $count", FontSize: 24, Color: Color.White},
        Button{
            Padding: 10,
            BorderRadius: 10,
            BackgroundColor: Color.Rgb(54, 100, 224),
            OnClick: () -> {
                count += 1
            },
            Text{Content: "Add one", Color: Color.White},
        },
    }
}

func Main() {
    if OperatingSystem.IsBrowser() {
        BrowserWindowHost.Configure()
    }
    Application.Run(Window{Title: "Goo starter", Root: Counter{}})
}

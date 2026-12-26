# G#

Create a project file, such as `GooStarter.gsproj`:

```xml
<Project Sdk="Gsharp.NET.Sdk/0.6.85">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
  </PropertyGroup>
</Project>
```

Add the current Goo release:

```bash
dotnet add package Goo
```

Put the app in `Program.gs`:

```gsharp
package HelloGoo

import Goo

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
            OnClick: () -> { count += 1 },
            Text{Content: "Add one", Color: Color.White},
        },
    }
}

func Main() {
    Application.Configure("Goo starter", "1.0.0", "com.example.goostarter")
    Application.Run(Window{Title: "Goo starter", Size: LayoutSize(360, 220), Root: Counter{}})
}
```

## Components and mounting

```gsharp
data struct AccountProps {
    var Name string
    var Key string?
}

class AccountCell : Cell[AccountProps] {
    private var edits int32

    protected override func Build() Blob -> Button{
        OnClick: () -> { edits += 1 },
        Text{Content: "${Props.Name}: $edits"},
    }
}

func operator implicit(value AccountProps) Blob -> Cell.Mount[AccountProps, AccountCell](value, value.Key)
```

| Idiom | G# form |
| --- | --- |
| Children | `Column{ Gap: 8, a, b }`, variadic `Column(a, b)`, or `Column(){ a, b }`. Spread sequences with `...rows`. |
| Callbacks | Pass `() -> ...` directly to `Action` / `Action[T]` handlers and `async func` to `OnClickAsync` / `Button(Func[Task])`. Inside `Cell[TProps]`, invoke parent `Props` callbacks with `Dispatch` / `DispatchAsync`. |
| Stateless views | Subclass `View` and drop instances directly into `Children`. |
| Styles | Apply reusable styles via `Element.Style` (`Container{ Style: cardStyle }`). Derive styles via `Style{ BasedOn: baseStyle }`. Remove an inherited style via `HoverStyle: Style.None`. |
| Value components | Declare `data struct` props with `operator implicit` calling `Cell.Mount[TProps, TCell](value, value.Key)`. |
| Concurrency | Use `Cell.Run` and `Cell.RunBackground` on Cells. Never call a suspending `scope` function from a synchronous UI handler. |

[Tutorials](README.md#tutorials) · [G# language tour](https://davidobando.github.io/gsharp/docs/tour/) · [Docs](README.md)

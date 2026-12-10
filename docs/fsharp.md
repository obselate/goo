# F#

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="Program.fs" />
    <PackageReference Include="Goo" Version="0.33.1" />
  </ItemGroup>
</Project>
```

```fsharp
open System
open Goo

type Counter() =
    inherit Cell()
    let mutable count = 0

    override _.Build() : Blob =
        let col =
            Column(
                Width = Length.Percent 100.0,
                Height = Length.Percent 100.0,
                Padding = Edges(Length.Px 24.0),
                Gap = Length.Px 12.0,
                BackgroundColor = Color.Rgb(24, 31, 43)
            )
        col.Add(Text(Content = $"Count: {count}", FontSize = Length.Px 24.0, Color = Color.White))
        let btn =
            Button(
                Padding = Edges(Length.Px 10.0),
                BorderRadius = Length.Px 10.0,
                BackgroundColor = Color.Rgb(54, 100, 224),
                OnClick = Callback(Action(fun () -> count <- count + 1))
            )
        btn.Add(Text(Content = "Add one", Color = Color.White))
        col.Add(btn)
        col

[<EntryPoint>]
let main _ =
    Application.Configure("Goo starter", "1.0.0", "com.example.goostarter")
    Application.Run(Window(Title = "Goo starter", Size = LayoutSize(360.0, 220.0), Root = Counter()))
    0
```

## Typed props and mounting

```fsharp
[<Struct>]
type AccountProps = { Name: string }

type AccountCell() =
    inherit Cell<AccountProps>()
    let mutable edits = 0

    override this.Build() : Blob =
        let btn = Button(OnClick = Callback(Action(fun () -> edits <- edits + 1)))
        btn.Add(Text(Content = $"{this.Props.Name}: {edits}"))
        btn

// In a parent Build():
Cell.Mount<AccountProps, AccountCell>({ Name = "Ada" }, "account")
```

| Idiom | F# form |
| --- | --- |
| Children | Call `parent.Add(child)` to avoid `Blob array` allocations and `:> Blob` casts. |
| Object expressions | Mount `{ new Cell() with override _.Build() = ... }` via `Cell.Mount<Cell>(Func<Cell>(create), "key")`. |
| Callbacks | `Callback(Action(fun () -> ...))` and `Callback(Func<Task>(fun () -> task { ... }))`. |
| Units | Call `Length.Px`, `Length.Percent`, `Edges(Length.Px 16.0)`, and `Color.Rgb` explicitly. |
| Tuples and events | `Try*` methods return `(bool * 'T)`. Subscribe to `Action<_>` events with `window.add_FocusChanged` / `window.remove_FocusChanged`. |

[FunGoo](https://github.com/AngelMunoz/FunGoo) (community F# DSL) · [Docs](README.md)

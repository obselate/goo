# F#

Create a project file, such as `GooStarter.fsproj`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="Program.fs" />
  </ItemGroup>
</Project>
```

Add the current Goo release:

```bash
dotnet add package Goo
```

Put the app in `Program.fs`:

```fsharp
open System
open Goo

type Counter() =
    inherit Cell()
    let mutable count = 0

    override _.Build() : Blob =
        Column(
            Text($"Count: {count}", FontSize = Length.Px 24.0, Color = Color.White),
            Button(
                (fun () -> count <- count + 1),
                Text("Add one", Color = Color.White),
                Padding = Edges(10.0),
                BorderRadius = Length.Px 10.0,
                BackgroundColor = Color.Rgb(54, 100, 224)
            ),
            Width = Length.Percent 100.0,
            Height = Length.Percent 100.0,
            Padding = Edges(24.0),
            Gap = Length.Px 12.0,
            BackgroundColor = Color.Rgb(24, 31, 43)
        )

[<EntryPoint>]
let main _ =
    Application.Configure("Goo starter", "1.0.0", "com.example.goostarter")
    Application.Run(Window(Title = "Goo starter", Size = LayoutSize(360.0, 220.0), Root = Counter()))
    0
```

## Typed props, `View`, and `Cell.Dispatch`

```fsharp
[<Struct>]
type AccountProps = { Name: string; OnEdit: Action<int> }

type AccountCell() =
    inherit Cell<AccountProps>()
    let mutable edits = 0

    override this.Build() : Blob =
        Button(
            (fun () ->
                edits <- edits + 1
                this.Dispatch(this.Props.OnEdit, edits)),
            Text($"{this.Props.Name}: {edits}")
        )

type AccountsView() =
    inherit Cell()
    let mutable total = 0

    override _.Build() : Blob =
        Column(
            Cell.Mount<AccountProps, AccountCell>({ Name = "Ada"; OnEdit = Action<int>(fun n -> total <- n) }, "account"),
            Text($"Total edits: {total}")
        )
```

| Idiom | F# form |
| --- | --- |
| Children | Pass static children directly to variadic `Column(...)`, `Row(...)`, `Container(...)`, `Portal(...)`, and `Button(...)` without `:> Blob` casts. For dynamic sequences with named style properties, pass an explicit `Blob[]` (`Column([\| ... \|], Gap = Length.Px 8.0)`) or construct the container and call `parent.Add(child)`. |
| Stateless views | Subclass `View` and override `Build()`. |
| Object expressions | Mount `{ new Cell() with override _.Build() = ... }` via `Cell.Mount<Cell>(create, "key")`. |
| Callbacks and motion | Pass `fun` directly, also to `SimulationFactory`. Two cases still need a wrapper: async handlers (`Func<Task>(fun () -> task { ... })`) and delegate record fields (`OnEdit = Action<int>(fun n -> ...)`). Inside `Cell<'TProps>`, invoke parent `Props` callbacks with `this.Dispatch(...)` / `this.DispatchAsync(...)`. |
| Protected `Cell` helpers | F# rejects calling `protected` members like `this.Animate<T>`, `this.Every`, and `this.After` inside lambdas or comprehensions (`FS0491`). Initialize `Anim<T>` arrays with `Array.zeroCreate` and a `for` loop in the constructor, or wrap the call in a `member private` helper on the cell. |
| Units, edges, and hex colors | Call `Length.Px`, `Length.Percent`, `Edges(12.0, 16.0)`, `Edges.Horizontal(10.0)`, and `Color.Rgb`. For `Color.Hex`, pass a `0xRRGGBBu` literal or annotate helper parameters as `: uint32` to avoid `int`/`uint32` overload ambiguity (`FS0041`). |
| Styles | Apply reusable styles via `Style = myStyle` on elements. Derive styles via `Style(BasedOn = baseStyle)`. Remove an inherited style via `HoverStyle = Style.None`. |
| Tuples and events | `Color.TryParse`, `Length.TryParse`, and `VectorPath.TryParse` return `(bool * 'T)`. Subscribe to `Action<_>` events with `window.add_FocusChanged` / `window.remove_FocusChanged`. |

[Checked sample](../samples/interop/FSharp/Program.fs) · [FunGoo](https://github.com/AngelMunoz/FunGoo) (community F# DSL) · [Docs](README.md)

# C#

Create a project file, such as `GooStarter.csproj`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
</Project>
```

Add the current Goo release:

```bash
dotnet add package Goo
```

Put the app in `Program.cs`:

```csharp
using Goo;

// On Windows, mark an explicit Main method with [STAThread] when using OLE file drops
// (DropTarget { AcceptFiles = true }) or native file dialogs.
Application.Configure("Goo starter", "1.0.0", "com.example.goostarter");
Application.Run(new Window { Title = "Goo starter", Size = new LayoutSize(360, 220), Root = new Counter() });

sealed class Counter : Cell
{
    private int count;

    protected override Blob Build() => new Column(
        new Text($"Count: {count}") { FontSize = 24, Color = Color.White },
        new Button(() => count++, new Text("Add one") { Color = Color.White })
        {
            Padding = 10,
            BorderRadius = 10,
            BackgroundColor = Color.Rgb(54, 100, 224)
        }
    )
    {
        Width = Length.Percent(100),
        Height = Length.Percent(100),
        Padding = 24,
        Gap = 12,
        BackgroundColor = Color.Rgb(24, 31, 43)
    };
}
```

## Typed props, `View`, and `Cell.Dispatch`

```csharp
public readonly record struct AccountProps(string Name, Action<int>? OnEdited = null);

sealed class AccountCell : Cell<AccountProps>
{
    private int edits;

    protected override Blob Build() => new Button(
        () =>
        {
            edits++;
            Dispatch(Props.OnEdited, edits);
        },
        new Text($"{Props.Name}: {edits}")
    );
}

sealed class AccountsView : Cell
{
    private int totalEdits;

    protected override Blob Build() => new Column(
        Cell.Mount<AccountProps, AccountCell>(new("Ada", n => totalEdits = n), "account"),
        new Text($"Total edits: {totalEdits}")
    );
}
```

## Windows `[STAThread]` for file drops and native dialogs

C# top-level statements default to an MTA main thread. On Windows, OLE drag-and-drop (`DropTarget { AcceptFiles = true }`) and native shell file dialogs require an STA UI thread. Use an explicit `[STAThread] static void Main(string[] args)` entrypoint in desktop apps that enable file drops or dialogs on Windows.

| Idiom | C# form |
| --- | --- |
| Children | Positional zero-alloc `params ReadOnlySpan<Blob>` constructors (`new Column(a, b) { Gap = 8 }`) or collection expressions (`Children = [a, ..rows]`). |
| Callbacks | Pass lambdas, method groups, or `Func<Task>` directly (`OnClick = () => count++`, `OnClickAsync = SaveAsync`). Inside `Cell<TProps>`, invoke parent `Props` callbacks via `Dispatch` / `DispatchAsync`. |
| Stateless views | Subclass `View` (avoids `CS0104` collision with `System.ComponentModel.Component`). |
| Reactive state | Use `State<T>`, `Cell.Observe(vm)` (`INotifyPropertyChanged`), and `Cell.ObserveCollection(items)` (`INotifyCollectionChanged`). |
| Styles | Apply reusable styles via `Element.Style = myStyle`. Derive styles via `new Style { BasedOn = baseStyle }`. Remove an inherited style via `HoverStyle = Style.None`. |
| Record props | Use `readonly record struct` or `record`, and replace array properties rather than mutating elements in place. |
| Conversions | `int` and `double` convert implicitly to `Length` (`Px`) and uniform `Edges`. |
| Parsing | `Color.TryParse`, `Length.TryParse`, and `VectorPath.TryParse` use standard `bool TryParse(..., out var result)`. |

[Checked sample](../samples/interop/CSharp/Program.cs) · [Docs](README.md)

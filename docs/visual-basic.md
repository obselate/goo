# Visual Basic

Create a project file, such as `GooStarter.vbproj`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <OptionStrict>On</OptionStrict>
    <OptionExplicit>On</OptionExplicit>
    <OptionInfer>On</OptionInfer>
    <RootNamespace>GooVisualBasic</RootNamespace>
  </PropertyGroup>
</Project>
```

Add the current Goo release:

```bash
dotnet add package Goo
```

Put the app in `Program.vb`:

```vb
Imports Goo
Imports System
Imports System.Collections.Generic

Public NotInheritable Class Counter
    Inherits Cell

    Private count As Integer

    Private Sub Increment()
        count += 1
    End Sub

    Protected Overrides Function Build() As Blob
        Return New Column(
            New Text($"Count: {count}") With {.FontSize = 24, .Color = Color.White},
            New Button(AddressOf Increment, New Text("Add one") With {.Color = Color.White}) With {
                .Padding = 10,
                .BorderRadius = 10,
                .BackgroundColor = Color.Rgb(54, 100, 224)
            }
        ) With {
            .Width = Length.Percent(100),
            .Height = Length.Percent(100),
            .Padding = 24,
            .Gap = 12,
            .BackgroundColor = Color.Rgb(24, 31, 43)
        }
    End Function
End Class

Module Program
    Sub Main()
        Application.Configure("Goo starter", "1.0.0", "com.example.goostarter")
        Application.Run(New Window With {
            .Title = "Goo starter",
            .Size = New LayoutSize(360, 220),
            .Root = New Counter()
        })
    End Sub
End Module
```

| Idiom | Visual Basic form |
| --- | --- |
| Children | Pass children positionally to variadic `New Column(a, b)`, `New Row(a, b)`, `New Container(a, b)`, `New Button(onClick, label)`, `New Portal(a, b)`, or assign `New List(Of Blob) From {...}`. |
| Callbacks | Pass `AddressOf Increment`, `AddressOf RefreshAsync`, or a lambda directly to `Button`, `OnClick`, and `OnClickAsync`. Never use `Async Sub`. Inside `Cell(Of TProps)`, invoke parent `Props` callbacks with `Dispatch` / `DispatchAsync`. |
| Styles | Apply reusable styles via `.Style = SampleTheme.ButtonStyle`. Derive styles via `New Style With {.BasedOn = baseStyle}`. Remove an inherited style via `.HoverStyle = Style.None`. |
| Typed props | `NotInheritable Class` with `ReadOnly` constructor properties (implement `IEquatable(Of T)`) and `Cell.Mount(Of TProps, TCell)(props, "key")`. |
| Events and parsing | `AddHandler` / `RemoveHandler` for CLR events, and a declared local variable for `ByRef` `Color.TryParse` / `Length.TryParse` outputs. |
| Case sensitivity | Avoid local or field names like `build` that collide with `Build`. Mark concrete Cells `NotInheritable`. |
| Ref structs | VB cannot hold `Span(Of T)` locals. Use the variadic `ParamArray` or collection overloads. |

[Checked sample](../samples/interop/VisualBasic/Program.vb) · [Docs](README.md)

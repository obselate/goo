# Visual Basic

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
  <ItemGroup>
    <PackageReference Include="Goo" Version="0.33.0" />
  </ItemGroup>
</Project>
```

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
        Return New Column With {
            .Width = Length.Percent(100),
            .Height = Length.Percent(100),
            .Padding = 24,
            .Gap = 12,
            .BackgroundColor = Color.Rgb(24, 31, 43),
            .Children = New List(Of Blob) From {
                New Text With {.Content = $"Count: {count}", .FontSize = 24, .Color = Color.White},
                New Button With {
                    .Padding = 10,
                    .BorderRadius = 10,
                    .BackgroundColor = Color.Rgb(54, 100, 224),
                    .OnClick = New Callback(New Action(AddressOf Increment)),
                    .Children = New List(Of Blob) From {New Text With {.Content = "Add one", .Color = Color.White}}
                }
            }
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
| Children | `New List(Of Blob) From {...}` (`AddRange` for sequences) or `parent.Add(child)`. |
| Callbacks | `New Callback(New Action(AddressOf Increment))` and `New Callback(New Func(Of Task)(AddressOf RefreshAsync))`. Never use `Async Sub`. |
| Typed props | `NotInheritable Class` with `ReadOnly` constructor properties (implement `IEquatable(Of T)`) and `Cell.Mount(Of TProps, TCell)(props, "key")`. |
| Events and `Try*` | `AddHandler` / `RemoveHandler` for CLR events, and a declared local variable for `ByRef` `Try*` outputs. |
| Case sensitivity | Avoid local or field names like `build` that collide with `Build`. Mark concrete Cells `NotInheritable`. |
| Ref structs | VB cannot hold `Span(Of T)` locals. Use array or class overloads. |

[Checked sample](../samples/interop/VisualBasic/Program.vb) · [Docs](README.md)

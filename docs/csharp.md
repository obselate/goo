# C#

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>WinExe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo" Version="0.33.0" />
  </ItemGroup>
</Project>
```

```csharp
using Goo;

Application.Configure("Goo starter", "1.0.0", "com.example.goostarter");
Application.Run(new Window { Title = "Goo starter", Size = new LayoutSize(360, 220), Root = new Counter() });

sealed class Counter : Cell
{
    private int count;

    protected override Blob Build() => new Column
    {
        Width = Length.Percent(100),
        Gap = 12,
        Children =
        [
            new Text { Content = $"Count: {count}" },
            new Button
            {
                OnClick = (Action)(() => count++),
                Children = [new Text { Content = "Add one" }]
            }
        ]
    };
}
```

## Typed props and mounting

```csharp
public sealed record AccountProps(string Name);

sealed class AccountCell : Cell<AccountProps>
{
    private int edits;

    protected override Blob Build() => new Button
    {
        OnClick = (Action)(() => edits++),
        Children = [new Text { Content = $"{Props.Name}: {edits}" }]
    };
}

// In a parent Build():
Cell.Mount<AccountProps, AccountCell>(new("Ada"), "account");
```

| Idiom | C# form |
| --- | --- |
| Children | Collection expressions (`Children = [a, ..rows]`) or collection initializers (`new Column { a, b }`). |
| Callbacks | Cast lambdas to `(Action)`, `(Action<T>)`, or `(Func<Task>)`, or avoid closures with `Callback.Bind(this, id, static (self, id) => self.Select(id))`. |
| Record props | Replace array properties rather than mutating elements in place (`record` equality compares array references). |
| Conversions | `int` and `double` convert implicitly to `Length` (`Px`) and uniform `Edges`. |
| Out parameters | `Try*` methods use standard `out var`. |

[Checked sample](../samples/interop/CSharp/Program.cs) · [Docs](README.md)

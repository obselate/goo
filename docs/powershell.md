# PowerShell

PowerShell resolves `class Counter : Goo.Cell` at parse time before script statements execute, so Goo must load via a module manifest (`RequiredAssemblies`) and `using module`.

Build a dependency project with a runtime identifier (`linux-x64`, `linux-arm64`, `win-x64`, `win-arm64`, `osx-arm64`, or `osx-x64`) so native libraries stage next to `Goo.dll`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <CopyLocalLockFileAssemblies>true</CopyLocalLockFileAssemblies>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
    <OutDir>GooApp/lib/</OutDir>
  </PropertyGroup>
</Project>
```

Add the current Goo release:

```bash
dotnet add package Goo
```

Declare the module in `GooApp/GooApp.psd1`:

```powershell
@{
    RootModule = 'GooApp.psm1'
    ModuleVersion = '1.0.0'
    RequiredAssemblies = @('lib/Goo.dll')
    FunctionsToExport = @('Show-GooApp')
}
```

Put the app in `GooApp/GooApp.psm1`:

```powershell
using namespace System
using namespace Goo

class Counter : Goo.Cell {
    [int] $Count = 0
    [Action] $Increment

    Counter() {
        $self = $this
        $this.Increment = { $self.Count += 1 }.GetNewClosure()
    }

    [Goo.Blob] Build() {
        $col = [Column]@{
            Width = [Length]::Percent(100)
            Height = [Length]::Percent(100)
            Padding = 24
            Gap = 12
            BackgroundColor = [Color]::Rgb(24, 31, 43)
        }
        $col.Children.Add([Text]@{ Content = "Count: $($this.Count)"; FontSize = 24; Color = [Color]::White })
        $btn = [Button]@{
            Padding = 10
            BorderRadius = 10
            BackgroundColor = [Color]::Rgb(54, 100, 224)
            OnClick = $this.Increment
        }
        $btn.Children.Add([Text]@{ Content = 'Add one'; Color = [Color]::White })
        $col.Children.Add($btn)
        return $col
    }
}

function Show-GooApp {
    [Application]::Configure('Goo starter', '1.0.0', 'com.example.goostarter')
    [Application]::Run([Window]@{ Title = 'Goo starter'; Size = [LayoutSize]::new(360, 220); Root = [Counter]::new() })
}
```

Start it from `Start.ps1`:

```powershell
using module './GooApp/GooApp.psd1'

Show-GooApp
```

| Idiom | PowerShell form |
| --- | --- |
| Closures | Retain `$self = $this` with `.GetNewClosure()` once in the constructor and assign directly to `[Action]` / `[Action[string]]` properties (`OnClick`, `OnChange`). Inside `Cell[TProps]`, invoke upward `Props` callbacks with `$this.Dispatch(...)`. |
| Children and styles | Use variadic `[Row]::new($a, $b)` / `[Column]::new($a, $b)` or `.Children.Add(...)` (cast to `[Blob]` when overload resolution needs it), apply styles via `Style = $myStyle`, and suppress unused .NET return values with `$null =`. |
| Optional args and `params` | Omit trailing optional arguments and `params` arrays as in C#: `$this.Animate[double](0.0)`, `$anim.To($v, $sim)`, `[Color]::Hex(0x0B0E15)`, `[FocusScopeOptions]::new($true)`. Pass every earlier argument by position when you need a later one, for example `[FontSource]::FromPath('Inter', $path, 700)`. |
| Conversions and constructors | `@{}` bags run Goo's implicit conversions (`BorderColor = [Color]::White`, `Padding = 24`) but need a parameterless constructor. After a constructor with arguments, such as `$shape = [Shape]::new($path)`, assign properties one at a time (`$shape.Width = 24`). |
| Animations and `Simulation` | Subclass `Goo.Simulation` with `Position`, `Velocity`, and `Done`, each taking a `[TimeSpan]` (override read-only `IsInfinite` with `[bool] get_IsInfinite() { return $true }`), wrap factories in `[Func[double, double, double, Simulation]]` closures, and set explicit `Key` values on switched view roots when using `LayoutTransition` so nodes are not reused across views. |
| Arrays and reloads | Type array boundaries explicitly (`[string[]]`) so single items do not unwrap. Restart `pwsh` after class edits, and avoid locals matching property names case-insensitively. |
| Runspaces | `Task.Run` workers have no PowerShell runspace. Run background cmdlets via `Start-ThreadJob`, check state in `Every([TimeSpan]::FromMilliseconds(50), ...)` without `Wait-Job`, and post results via `Cell.Post`. |
| Distribution | PowerShell modules cannot be trimmed or AOT-compiled. Ship the RID module folder (`psd1`, `psm1`, `lib/`, and license notices). |

[Checked sample](../samples/interop/PowerShell/) · [Docs](README.md)

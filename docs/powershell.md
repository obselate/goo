# PowerShell

PowerShell resolves `class Counter : Goo.Cell` at parse time before script statements execute, so Goo must load via a module manifest (`RequiredAssemblies`) and `using module`.

Build a dependency project with a runtime identifier (`linux-x64`, `win-x64`, `win-arm64`, or `osx-arm64`) so native libraries stage next to `Goo.dll`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <CopyLocalLockFileAssemblies>true</CopyLocalLockFileAssemblies>
    <OutDir>GooApp/lib/</OutDir>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo" Version="0.33.0" />
  </ItemGroup>
</Project>
```

Declare `RequiredAssemblies = @('lib/HexaGen.Runtime.dll', 'lib/Goo.dll')` in `GooApp/GooApp.psd1`, then load it from `Start.ps1` with `using module './GooApp/GooApp.psd1'`.

```powershell
class Counter : Goo.Cell {
    [int] $Count = 0
    [Action] $Increment

    Counter() {
        $self = $this
        $this.Increment = { $self.Count += 1 }.GetNewClosure()
    }

    [Goo.Blob] Build() {
        $col = [Column]@{ Width = [Length]::Percent(100); Gap = 12 }
        $col.Children.Add([Text]@{ Content = "Count: $($this.Count)" })
        $btn = [Button]@{ OnClick = [Callback]::new($this.Increment) }
        $btn.Children.Add([Text]@{ Content = 'Add one' })
        $col.Children.Add($btn)
        return $col
    }
}
```

| Idiom | PowerShell form |
| --- | --- |
| Closures | Retain `$self = $this` with `.GetNewClosure()` once in the constructor and wrap in `[Callback]::new(...)` or `[Callback[string]]::new(...)`. |
| Pipeline output | Add children via `.Children.Add(...)` and suppress unused .NET return values with `$null =`. |
| Arrays and reloads | Type array boundaries explicitly (`[string[]]`) so single items do not unwrap. Restart `pwsh` after class edits, and avoid locals matching property names case-insensitively. |
| Runspaces | `Task.Run` workers have no PowerShell runspace. Run background cmdlets via `Start-ThreadJob`, check state in `Every(...)` without `Wait-Job`, and post results via `Cell.Post`. |
| Distribution | PowerShell modules cannot be trimmed or AOT-compiled. Ship the RID module folder (`psd1`, `psm1`, `lib/`, and license notices). |

[Checked sample](../samples/interop/PowerShell/) · [Docs](README.md)

#!/usr/bin/env bash
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
version="$(dotnet msbuild "$root/Directory.Build.props" -getProperty:GooReleaseVersion -nologo)"
gsharp_sdk="$(jq -er '."msbuild-sdks"."Gsharp.NET.Sdk"' "$root/global.json")"
font_path="$root/tests/Shared/Assets/Text/VendSans-VariableFont_wght.ttf"
pkg_dir="$root/artifacts/packages"
work="${1:-/tmp/goo-wasm-lang-verify}"

if [ ! -f "$pkg_dir/Goo.$version.nupkg" ] || [ ! -f "$pkg_dir/Goo.Wasm.$version.nupkg" ]; then
  echo "Missing packed Goo.$version.nupkg or Goo.Wasm.$version.nupkg in $pkg_dir" >&2
  exit 1
fi

rm -rf "$work"
mkdir -p "$work/nuget-cache"

cat > "$work/NuGet.Config" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <packageSources>
    <clear />
    <add key="local-goo" value="$pkg_dir" />
    <add key="nuget.org" value="https://api.nuget.org/v3/index.json" />
  </packageSources>
</configuration>
EOF

write_web_assets() {
  local dir="$1"
  local title="$2"
  mkdir -p "$dir/wwwroot"
  cat > "$dir/wwwroot/index.html" <<EOF
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>$title</title>
<style>
html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; }
canvas { display: block; width: 100%; height: 100%; touch-action: none; }
</style>
<script type="importmap"></script>
<canvas id="goo"></canvas>
<script type="module" src="main.js"></script>
</html>
EOF
  cat > "$dir/wwwroot/main.js" <<'EOF'
import { dotnet } from './_framework/dotnet.js';
import { startGooApp } from './goo-wasm.js';
await startGooApp(dotnet);
EOF
}

# 1. C# + Goo.Widgets 0.24.0
mkdir -p "$work/cs"
write_web_assets "$work/cs" "Goo Wasm C# Widgets"
cat > "$work/cs/CsWasm.csproj" <<EOF
<Project Sdk="Microsoft.NET.Sdk.WebAssembly">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo.Wasm" Version="$version" />
    <PackageReference Include="Goo.Widgets" Version="0.24.0" />
    <EmbeddedResource Include="$font_path" LogicalName="App.Font.ttf" />
  </ItemGroup>
</Project>
EOF
cat > "$work/cs/Program.cs" <<'EOF'
using System.Reflection;
using Goo;
using Goo.Wasm;
using Goo.Widgets;

using var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("App.Font.ttf")!;
var fontBytes = new byte[stream.Length];
stream.ReadExactly(fontBytes);
FontSource.FromMemory("sans-serif", fontBytes).Register();

if (OperatingSystem.IsBrowser())
{
    BrowserWindowHost.Configure();
}

Application.Run(new Window { Title = "Goo Wasm C# Widgets", Size = new LayoutSize(640, 400), Root = new App() });

sealed class App : Cell
{
    private int count;

    protected override Blob Build() => new Column
    {
        Width = Length.Percent(100),
        Height = Length.Percent(100),
        Padding = 24,
        Gap = 14,
        BackgroundColor = Color.Rgb(24, 31, 43),
        Children =
        [
            new Row
            {
                Gap = 12,
                Children =
                [
                    new Text { Content = $"C# Widgets Count: {count}", FontSize = 24, Color = Color.White },
                    new Badge(count, count % 2 == 0 ? Tone.Info : Tone.Success)
                ]
            },
            new ActionButton(
                "Increment C#",
                (Action)(() => count++),
                count % 2 == 0 ? ButtonVariant.Primary : ButtonVariant.Default),
            new Card("Goo.Widgets in WebAssembly", new Text
            {
                Content = count == 0 ? "Waiting for click" : $"Clicked {count} time(s)",
                FontSize = 15,
                Color = Color.Rgb(203, 213, 225)
            })
        ]
    };
}
EOF

# 2. F#
mkdir -p "$work/fs"
write_web_assets "$work/fs" "Goo Wasm F#"
cat > "$work/fs/FsWasm.fsproj" <<EOF
<Project Sdk="Microsoft.NET.Sdk.WebAssembly">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="Program.fs" />
    <PackageReference Include="Goo.Wasm" Version="$version" />
    <EmbeddedResource Include="$font_path" LogicalName="App.Font.ttf" />
  </ItemGroup>
</Project>
EOF
cat > "$work/fs/Program.fs" <<'EOF'
open System
open System.Reflection
open Goo
open Goo.Wasm

type Counter() =
    inherit Cell()
    let mutable count = 0

    override _.Build() : Blob =
        let col =
            Column(
                Width = Length.Percent 100.0,
                Height = Length.Percent 100.0,
                Padding = Edges(Length.Px 24.0),
                Gap = Length.Px 14.0,
                BackgroundColor = Color.Rgb(24, 31, 43)
            )
        col.Add(Text(Content = $"F# Count: {count}", FontSize = Length.Px 24.0, Color = Color.White))
        let btn =
            Button(
                Width = Length.Px 200.0,
                Height = Length.Px 48.0,
                Padding = Edges(Length.Px 12.0),
                BorderRadius = Length.Px 10.0,
                BackgroundColor = (if count % 2 = 0 then Color.Rgb(54, 100, 224) else Color.Rgb(45, 185, 125)),
                OnClick = Callback(Action(fun () -> count <- count + 1))
            )
        btn.Add(Text(Content = "Increment F#", Color = Color.White))
        col.Add(btn)
        col

[<EntryPoint>]
let main _ =
    use stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("App.Font.ttf")
    let fontBytes = Array.zeroCreate<byte> (int stream.Length)
    stream.ReadExactly(fontBytes, 0, fontBytes.Length)
    FontSource.FromMemory("sans-serif", fontBytes).Register()
    if OperatingSystem.IsBrowser() then
        BrowserWindowHost.Configure()
    Application.Run(Window(Title = "Goo Wasm F#", Size = LayoutSize(640.0, 400.0), Root = Counter()))
    0
EOF

# 3. G#
mkdir -p "$work/gs"
write_web_assets "$work/gs" "Goo Wasm G#"
cat > "$work/gs/GsWasm.gsproj" <<EOF
<Project Sdk="Gsharp.NET.Sdk/$gsharp_sdk;Microsoft.NET.Sdk.WebAssembly">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <GenerateDocumentationFile>false</GenerateDocumentationFile>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo.Wasm" Version="$version" />
    <EmbeddedResource Include="$font_path" LogicalName="App.Font.ttf" />
  </ItemGroup>
</Project>
EOF
cat > "$work/gs/Program.gs" <<'EOF'
package GsWasm

import Goo
import Goo.Wasm
import System
import System.Reflection

class Counter : Cell {
  private var count int32

  protected override func Build() Blob -> Column{
    Width: Length.Percent(100),
    Height: Length.Percent(100),
    Padding: 24,
    Gap: 14,
    BackgroundColor: Color.Rgb(24, 31, 43),
    Text{ Content: "G# Count: $count", FontSize: 24, Color: Color.White },
    Button{
      Width: 200,
      Height: 48,
      Padding: 12,
      BorderRadius: 10,
      BackgroundColor: if count % 2 == 0 { Color.Rgb(54, 100, 224) } else { Color.Rgb(45, 185, 125) },
      OnClick: () -> { count += 1 },
      Text{ Content: "Increment G#", Color: Color.White },
    },
  }
}

func Main() {
  using let stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("App.Font.ttf")!!
  let bytes = GC.AllocateUninitializedArray[uint8](Convert.ToInt32(stream.Length))
  stream.ReadExactly(bytes, 0, bytes.Length)
  FontSource.FromMemory("sans-serif", bytes).Register()
  if OperatingSystem.IsBrowser() { BrowserWindowHost.Configure() }
  Application.Run(Window{ Title: "Goo Wasm G#", Size: LayoutSize(640, 400), Root: Counter() })
}
EOF

# 4. Visual Basic
mkdir -p "$work/vb"
write_web_assets "$work/vb" "Goo Wasm VB"
cat > "$work/vb/VbWasm.vbproj" <<EOF
<Project Sdk="Microsoft.NET.Sdk.WebAssembly">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <OptionStrict>On</OptionStrict>
    <OptionExplicit>On</OptionExplicit>
    <OptionInfer>On</OptionInfer>
    <RootNamespace>VbWasm</RootNamespace>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo.Wasm" Version="$version" />
    <EmbeddedResource Include="$font_path" LogicalName="App.Font.ttf" />
  </ItemGroup>
</Project>
EOF
cat > "$work/vb/Program.vb" <<'EOF'
Imports Goo
Imports Goo.Wasm
Imports System
Imports System.Collections.Generic
Imports System.Reflection

Public NotInheritable Class Counter
    Inherits Cell

    Private count As Integer

    Private Sub Increment()
        count += 1
    End Sub

    Protected Overrides Function Build() As Blob
        Dim bg = If(count Mod 2 = 0, Color.Rgb(54, 100, 224), Color.Rgb(45, 185, 125))
        Return New Column With {
            .Width = Length.Percent(100),
            .Height = Length.Percent(100),
            .Padding = 24,
            .Gap = 14,
            .BackgroundColor = Color.Rgb(24, 31, 43),
            .Children = New List(Of Blob) From {
                New Text With {.Content = $"VB Count: {count}", .FontSize = 24, .Color = Color.White},
                New Button With {
                    .Width = 200,
                    .Height = 48,
                    .Padding = 12,
                    .BorderRadius = 10,
                    .BackgroundColor = bg,
                    .OnClick = New Callback(New Action(AddressOf Increment)),
                    .Children = New List(Of Blob) From {New Text With {.Content = "Increment VB", .Color = Color.White}}
                }
            }
        }
    End Function
End Class

Module Program
    Sub Main()
        Using stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("App.Font.ttf")
            Dim bytes(CInt(stream.Length) - 1) As Byte
            stream.ReadExactly(bytes, 0, bytes.Length)
            FontSource.FromMemory("sans-serif", bytes).Register()
        End Using
        If OperatingSystem.IsBrowser() Then
            BrowserWindowHost.Configure()
        End If
        Application.Run(New Window With {
            .Title = "Goo Wasm VB",
            .Size = New LayoutSize(640, 400),
            .Root = New Counter()
        })
    End Sub
End Module
EOF

for entry in "cs:CsWasm.csproj:90:84" "fs:FsWasm.fsproj:110:92" "gs:GsWasm.gsproj:110:92" "vb:VbWasm.vbproj:110:92"; do
  IFS=':' read -r lang proj cx cy <<< "$entry"
  echo "=== Publishing & verifying $lang ($proj) ==="
  dotnet publish "$work/$lang/$proj" -c Release \
    --configfile "$work/NuGet.Config" \
    -p:RestorePackagesPath="$work/nuget-cache" \
    -o "$work/$lang/pub"
  "$root/.github/scripts/with-headless-wayland.sh" \
    node "$root/tests/Goo.WasmSmoke/verify-consumer.mjs" \
    "$work/$lang/pub/wwwroot" "$work/$lang/run" "$work/$lang/out" "$cx" "$cy"
done

echo "ALL 4 LANGUAGES (C# + Goo.Widgets, F#, G#, VB) PASSED LIVE WEBGPU VERIFICATION!"

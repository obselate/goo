# Goo templates

```sh
dotnet new install Goo.Templates
dotnet tool install --global Goo.DevTools
dotnet new goo -n HelloGoo
cd HelloGoo
goo dev
```

`dotnet new goo` creates a C# app by default. Pass `-lang "F#"`, `-lang "G#"`, `-lang VB`, or `-lang PowerShell` for other .NET languages. For PowerShell, build with `-r <rid>` (`linux-x64`, `linux-arm64`, `win-x64`, `win-arm64`, `osx-arm64`, or `osx-x64`) and launch `pwsh -NoProfile -File Start.ps1`.

Templates reference the Goo version they were released with. Use `--goo-version` to select another compatible version.
See the [requirements](https://github.com/obselate/goo/blob/main/docs/requirements.md).

## Android

```sh
dotnet new goo-android --name HelloGoo --application-id com.example.hellogoo
dotnet build HelloGoo/HelloGoo.gsproj -c Release
```

- Install the .NET Android workload and its supported Android SDK and JDK.
- Includes an Activity, a Vulkan manifest, and a shared G# library.
- Requires API 33. Draws with Vulkan 1.3, or on the CPU when the device lacks it.
- Use `--goo-version` to select a release that contains `Goo.Android`.

## WebAssembly

```sh
dotnet new goo-wasm --name HelloGoo
dotnet publish HelloGoo/HelloGoo.csproj -c Release
```

- Creates a C# browser app by default. Pass `-lang "F#"`, `-lang "G#"`, or `-lang VB` for other .NET languages.
- Install the `wasm-tools` workload (and `wasm-tools-net10` for `net10.0` under a .NET 11 SDK).
- Serve `bin/Release/net10.0/browser-wasm/publish/wwwroot` over HTTP.

The package is MIT licensed.

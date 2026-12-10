# Goo templates

```sh
dotnet new install Goo.Templates
dotnet tool install --global Goo.DevTools
dotnet new goo -n HelloGoo
cd HelloGoo
goo dev
```

`dotnet new goo` creates a C# app by default. Pass `-lang "F#"`, `-lang "G#"`, `-lang VB`, or `-lang PowerShell` for other .NET languages. For PowerShell, build with `-r <rid>` (`linux-x64`, `win-x64`, `win-arm64`, or `osx-arm64`) and launch `pwsh -NoProfile -File Start.ps1`.

Templates reference Goo 0.33.0. Use `--goo-version` to select another compatible version.
See [platform requirements](https://github.com/obselate/goo/blob/main/docs/platform-preflight.md).

## Android

```sh
dotnet new goo-android --name HelloGoo --application-id com.example.hellogoo
dotnet build HelloGoo/HelloGoo.gsproj -c Release
```

- Install the .NET Android workload and its supported Android SDK and JDK.
- Includes an Activity, a Vulkan manifest, and a shared G# library.
- Requires API 33 and a compatible Vulkan 1.3 device.
- Use `--goo-version` to select a release that contains `Goo.Android`.

The package is MIT licensed.

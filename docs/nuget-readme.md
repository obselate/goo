# Goo

[![CI status](https://img.shields.io/github/actions/workflow/status/obselate/goo/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/obselate/goo/actions/workflows/ci.yml)
[![NuGet version](https://img.shields.io/nuget/v/Goo?style=flat-square)](https://www.nuget.org/packages/Goo/)
[![MIT license](https://img.shields.io/github/license/obselate/goo?style=flat-square)](https://github.com/obselate/goo/blob/main/LICENSE)

A declarative .NET GUI framework rendered with Vulkan, Metal, and WebGPU. Build apps in any .NET language without XAML.

## Quick start

Check the [requirements](https://github.com/obselate/goo/blob/main/docs/requirements.md), then install Goo in an existing C# or .NET project:

```sh
dotnet add package Goo
```

Or scaffold a starter app with hot reload (C# default, or pass `-lang "F#"`, `-lang "G#"`, `-lang VB`, `-lang PowerShell`):

```sh
dotnet new install Goo.Templates
dotnet tool install --global Goo.DevTools
dotnet new goo -n HelloGoo
cd HelloGoo
goo dev
```

The generated counter runs with hot reload. G# projects restore their compiler SDK from NuGet automatically. A separate SDL or HarfBuzz installation is not required.

Custom `.slang` shader files need the
[shader tools](https://github.com/obselate/goo/blob/main/docs/requirements.md#custom-shaders).


## Platforms

Runtime assets: `win-x64`, `win-arm64`, `linux-x64`, `linux-arm64`, `osx-arm64`, `osx-x64`, `android-arm64`, `android-arm` and `android-x64`.
See the [requirements](https://github.com/obselate/goo/blob/main/docs/requirements.md).

## Further reading

- [Documentation](https://github.com/obselate/goo/blob/main/docs/README.md)
- [C#](https://github.com/obselate/goo/blob/main/docs/csharp.md), [F#](https://github.com/obselate/goo/blob/main/docs/fsharp.md), [G#](https://github.com/obselate/goo/blob/main/docs/gsharp.md), [Visual Basic](https://github.com/obselate/goo/blob/main/docs/visual-basic.md), and [PowerShell](https://github.com/obselate/goo/blob/main/docs/powershell.md)
- [Migrating from 0.33.x to 0.34.0](https://github.com/obselate/goo/blob/main/docs/migration-0.34.md)
- [Migrating from 0.32.13 to 0.33.0](https://github.com/obselate/goo/blob/main/docs/migration-0.33.md)
- [Android integration](https://github.com/obselate/goo/blob/main/docs/android.md)
- [WebAssembly](https://github.com/obselate/goo/blob/main/docs/wasm.md)
- [DevTools](https://github.com/obselate/goo/blob/main/docs/devtools/README.md)
- [Shaders](https://github.com/obselate/goo/blob/main/docs/guides/rendering.md)
- [Release notes](https://github.com/obselate/goo/blob/main/CHANGELOG.md)

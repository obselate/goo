<p align="center">
  <img src="https://raw.githubusercontent.com/obselate/goo/main/docs/assets/goo-readme-banner.gif" alt="Goo" width="1200">
</p>

A declarative .NET GUI framework rendered with Vulkan, Metal, and WebGPU. Build apps in any .NET language without XAML.

[![CI](https://img.shields.io/github/actions/workflow/status/obselate/goo/ci.yml?branch=main)](https://github.com/obselate/goo/actions/workflows/ci.yml) [![NuGet](https://img.shields.io/nuget/v/Goo)](https://www.nuget.org/packages/Goo/) [![MIT](https://img.shields.io/github/license/obselate/goo)](LICENSE)

## Use

Requires [.NET 10 or .NET 11](https://dotnet.microsoft.com/download). [Requirements](docs/requirements.md).

```sh
dotnet add package Goo
```

Starter with hot reload (C# default, or pass `-lang "F#"`, `-lang "G#"`, `-lang VB`, `-lang PowerShell`):

```sh
dotnet new install Goo.Templates
dotnet tool install --global Goo.DevTools
dotnet new goo -n HelloGoo
cd HelloGoo
goo dev
```

## Languages

[C#](docs/csharp.md) · [F#](docs/fsharp.md) · [G#](docs/gsharp.md) · [Visual Basic](docs/visual-basic.md) · [PowerShell](docs/powershell.md)

## Built with Goo

[Awesome Goo](docs/awesome-goo.md) lists control, theme, and animation libraries, and apps that use Goo. Start with [Goo.Widgets](https://github.com/obselate/goo-widgets), which includes a free virtualized data grid.

## Core terms

| Goo term | Meaning |
| --- | --- |
| `Cell` | A component that owns state and builds a view. |
| `Blob` | Base immutable view node returned by a function or `Build`. Concrete `Element` types carry layout, style, and input properties. |
| `Build` | Describes the current view from state, like a render function. |
| `View` | A stateless declarative component that drops directly into `Children`. |
| `Rebuild` | Schedules another build on the UI thread. UI delegates, `State[T]`, `Cell.Observe`, `Context[T]`, `Theme`, and `Window` reads trigger it automatically when values change. |
| `Mount` | Creates or retains a child Cell and uses its view. |

## Road to 1.0

| Goal | Status |
| --- | --- |
| No breaking API changes for two months | Counting from 0.34.0 (December 18, 2026) |
| No trim or NativeAOT warnings from Goo | In progress |
| Accessibility added in one step | `Goo.Accessibility` attaches without code. Language guides to do |
| Every tutorial in C#, F#, G#, Visual Basic, and PowerShell | G# only today |
| Guide to testing apps without a display | [Done](docs/guides/testing.md) |
| Minimum version stated for every platform | [Done](docs/requirements.md) |
| Right-click menu in text fields | Not started |
| iOS | After 1.0 |

## AI plugin

- Agent skill (`skills.sh`): `npx skills add obselate/goo`
- Standalone MCP (.NET 10+): `dnx Goo.DevTools --yes -- mcp`
- Claude Code: `claude plugin marketplace add obselate/goo && claude plugin install goo@obselate-goo`
- Codex: `codex plugin marketplace add obselate/goo && codex plugin add goo@obselate-goo`
- OMP, from the source checkout: `omp plugin link ./plugins/goo`

[Docs](docs/README.md) · [Guides](docs/guides/cell.md) · [Contributing](CONTRIBUTING.md) · [License](LICENSE)

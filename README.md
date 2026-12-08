<p align="center">
  <img src="https://raw.githubusercontent.com/obselate/goo/main/docs/assets/goo-readme-banner.gif" alt="Goo" width="1200">
</p>

A retained .NET GUI framework in [G#](https://github.com/DavidObando/gsharp), rendered with Vulkan and a built-in CPU software fallback.

[![CI](https://img.shields.io/github/actions/workflow/status/obselate/goo/ci.yml?branch=main)](https://github.com/obselate/goo/actions/workflows/ci.yml) [![NuGet](https://img.shields.io/nuget/v/Goo)](https://www.nuget.org/packages/Goo/) [![MIT](https://img.shields.io/github/license/obselate/goo)](LICENSE)

## Use

Requires [.NET SDK 10.0.403+](https://dotnet.microsoft.com/download/dotnet/10.0) (supports .NET 10 and .NET 11), with Vulkan 1.3 or the built-in CPU software renderer, and native Wayland on Linux. [Platform requirements](docs/platform-preflight.md).

```sh
dotnet new install Goo.Templates
dotnet tool install --global Goo.DevTools
dotnet new goo -n HelloGoo
cd HelloGoo
goo dev
```

## Example

```gsharp
package GooStarter

import Goo

class Counter : Cell {
    private var count int32

    protected override func Build() Blob -> Column{
        Width: Length.Percent(100),
        Gap: 12,
        Text{Content: "Count: $count"},
        Button{
            OnClick: () -> { count += 1 },
            Text{Content: "Add one"},
        },
    }
}

func Main() {
    Application.Configure("Goo starter", "1.0.0", "com.example.goostarter")
    Application.Run(Window{Title: "Goo starter", Size: LayoutSize(360, 220), Root: Counter{}})
}
```

## Core terms

| Goo term | Meaning |
| --- | --- |
| `Cell` | A component that owns state and builds a view. |
| `Blob` | Base immutable view node returned by a function or `Build`. Concrete `Element` types carry layout, style, and input properties. |
| `Build` | Describes the current view from state, like a render function. |
| `Rebuild` | Schedules another build on the UI thread. `Callback`, `Observable`, `Context[T]`, `Theme`, and `Window` reads trigger it automatically when values change. |
| `Mount` | Creates or retains a child Cell and uses its view. |

Continue with [After the counter](docs/getting-started.md).

## Build from source

For source builds and checks, see [Contributing](CONTRIBUTING.md).

## AI plugin

- Codex: `codex plugin marketplace add obselate/goo && codex plugin add goo@obselate-goo`
- OMP, from the source checkout: `omp plugin link ./plugins/goo`

[Docs](docs/README.md) · [Guides](docs/guides/cell.md) · [License](LICENSE)

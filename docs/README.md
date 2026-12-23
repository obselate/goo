# App-author documentation

Install Goo in any .NET 10 or .NET 11 project or scaffold a starter with the [quickstart commands](../README.md#use). Check the [requirements](requirements.md) first.

## Languages

[C#](csharp.md) · [F#](fsharp.md) · [G#](gsharp.md) · [Visual Basic](visual-basic.md) · [PowerShell](powershell.md)

## Tutorials

| Task | Guide |
| --- | --- |
| Edit a running app | [Hot reload exercise](devtools/README.md#edit-a-running-app) |
| Build a form | [Text input](tutorials/a-text-input-form.md) |
| Resize panes | [Split pane](tutorials/a-resizable-panel.md) |
| Build a large list | [Virtual list](tutorials/a-virtual-list.md) |
| Reorder a small list | [Drag and drop](tutorials/drag-and-drop-a-list.md) |
| Draw a gauge | [Shapes](tutorials/drawing-a-gauge.md) |
| Switch themes | [Styling and themes](tutorials/styling-and-themes.md) |
| Animate a panel | [Motion](guides/motion.md) |

Learn G# with the [language tour](https://davidobando.github.io/gsharp/docs/tour/) and [editor support](https://github.com/DavidObando/gsharp#editor-support).

### Tutorial setup

Install the [templates and `goo` CLI](../README.md#use), then create a G# starter:

```sh
dotnet new goo -lang "G#" -n HelloGoo
cd HelloGoo
```

All tutorials above use core `Goo` primitives with no extra package dependencies. Each recipe replaces `Program.gs`. Restart `goo dev` after structural edits.

## Packages

| Package | Purpose |
| --- | --- |
| `Goo` | Core UI and native runtime assets. Included by the starter. |
| `Goo.Android` | Android host. |
| `Goo.Wasm` | WebAssembly and WebGPU browser host. |
| `Goo.Audio` | Audio playback. |
| `Goo.Accessibility` | Native accessibility adapters. |
| `Goo.DevTools` | CLI and inspector. |
| `Goo.Templates` | Starter projects. |
| [Goo.Widgets](https://github.com/obselate/goo-widgets) | Packaged controls. |
| [Goo.Themes](https://github.com/obselate/goo-themes) | Cascading themes and bundled fonts. |
| [Goo.Animations](https://github.com/obselate/goo-animations) | Animation composition. |

Add libraries with `dotnet add package PACKAGE`. `<PackageReference>` version pins in these guides match the latest published NuGet release and advance automatically when a new release publishes.

## Find a task or contract

| Task | Guide |
| --- | --- |
| Migrate from 0.33.x to 0.34.0 | [Migration guide](migration-0.34.md) |
| Migrate from 0.32.13 to 0.33.0 | [Migration guide](migration-0.33.md) |
| Migrate custom shaders to Shader | [Shader migration guide](migration-shaders.md) |
| Choose a .NET language | [C#](csharp.md), [F#](fsharp.md), [G#](gsharp.md), [Visual Basic](visual-basic.md), [PowerShell](powershell.md) |
| Compose primitives and Cells | [Cell](guides/cell.md), [tree](guides/tree.md) |
| Layout, styling and input | [Layout](guides/layout.md), [style](guides/style.md), [input](guides/input.md), [accessibility](guides/accessibility.md) |
| Load images and sound | [Images](images.md), [SVG](svg.md), [audio](audio.md) |
| Show textures from another GPU renderer | [GPU surfaces](guides/gpu-surface.md) |
| Use controls and themes | [Widgets usage](https://github.com/obselate/goo-widgets/blob/main/docs/usage.md), [themes](https://github.com/obselate/goo-themes) |
| Animate content | [Core motion](guides/motion.md), [animation library](https://github.com/obselate/goo-animations) |
| Inspect an app | [DevTools](devtools/README.md) |
| Use the authoring plugin | [Installation](../plugins/goo/README.md), [skill](../plugins/goo/skills/goo-authoring/SKILL.md) |
| Host Android | [Android](android.md) |
| Host WebAssembly | [WebAssembly](wasm.md) |
| Integrate with the desktop | [Instances, activation and placement](desktop-integration.md), [dialogs](desktop-integration.md#native-dialogs), [menus](desktop-integration.md#native-menus), [notifications](desktop-integration.md#notifications), [tray](desktop-integration.md#tray-icons) |
| Exchange rich text | [Rich text](richtext.md) |
| Find the core surface | [Window](guides/window.md), [rendering](guides/rendering.md) |
| Publish an app | [Shipping](shipping.md) |

For source builds and checks, use [Contributing](../CONTRIBUTING.md).

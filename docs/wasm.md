# Goo for WebAssembly

`Goo.Wasm` hosts a Goo `Window` on an HTML `<canvas>` using WebAssembly. Shared UI code references `Goo`. The browser host project references `Goo.Wasm` and targets `net10.0` or `net11.0` on `browser-wasm`.

## Prerequisites

Install the .NET WebAssembly build tools matching your target framework:

```bash
dotnet workload install wasm-tools
```

For `net10.0` under a .NET 11 SDK, also install `wasm-tools-net10`.

## Project setup

Scaffold a browser starter with `Goo.Templates` (C# default, or pass `-lang "F#"`, `-lang "G#"`, or `-lang VB`):

```bash
dotnet new install Goo.Templates
dotnet new goo-wasm -n HelloGoo
```

Or configure a browser host manually. C#, F#, and Visual Basic hosts use `Microsoft.NET.Sdk.WebAssembly`. G# hosts use `Gsharp.NET.Sdk;Microsoft.NET.Sdk.WebAssembly`.

```xml
<Project Sdk="Microsoft.NET.Sdk.WebAssembly">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
  </PropertyGroup>
</Project>
```

Add the current Goo.Wasm release:

```bash
dotnet add package Goo.Wasm
```

`Goo.Wasm` links the prebuilt `browser-wasm` HarfBuzz and image archives, bundles a fallback sans-serif font, and deploys `goo-wasm.js` into `wwwroot` automatically.

## Host bootstrap

Call `BrowserWindowHost.Configure()` before `Application.Run(window)`. Register custom fonts with `FontSource.FromMemory` when overriding the built-in sans-serif fallback:

```csharp
using Goo;
using Goo.Wasm;

if (OperatingSystem.IsBrowser())
{
    BrowserWindowHost.Configure();
}

Application.Run(new Window { Title = "Goo Browser App", Root = new App() });
```

Add `wwwroot/index.html` with `<canvas id="goo"></canvas>` and `wwwroot/main.js`:

```js
import { dotnet } from './_framework/dotnet.js';
import { startGooApp } from './goo-wasm.js';

await startGooApp(dotnet);
```

Publish with `dotnet publish -c Release` and serve the published `wwwroot` folder over HTTP.

## Rendering and parity

`Goo.Wasm` renders with WebGPU when `navigator.gpu` and a WebGPU adapter are available, covering rectangles, borders, gradients, shadows, vector paths, HarfBuzz text, COLRv1 color glyphs, images, offscreen blend layers, and custom `Shader` passes (including automatic `.slang` compilation, `ShaderData`, backdrop sampling, and backdrop pre-blur). When WebGPU is unavailable, `Goo.Wasm` falls back automatically to Goo's software renderer on a 2D `<canvas>` context.

WebGPU `BackdropBlur` is deferred.

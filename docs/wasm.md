# Goo for WebAssembly and WebGPU

`Goo.Wasm` hosts a Goo `Window` on an HTML `<canvas>` using WebAssembly and WebGPU. Shared UI code references only `Goo`. The browser host project references `Goo.Wasm` and targets `browser-wasm`.

## Prerequisites

Install the .NET WebAssembly build tools matching your target framework:

```bash
dotnet workload install wasm-tools
```

For `net10.0` under a .NET 11 SDK, also install `wasm-tools-net10`.

## Project setup

C#, F#, and VB browser hosts use `Microsoft.NET.Sdk.WebAssembly`. G# hosts use `Gsharp.NET.Sdk;Microsoft.NET.Sdk.WebAssembly`.

```xml
<Project Sdk="Microsoft.NET.Sdk.WebAssembly">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo.Wasm" Version="0.33.1" />
  </ItemGroup>
</Project>
```

`Goo.Wasm` links the prebuilt `browser-wasm` HarfBuzz and image archives and deploys `goo-wasm.js` into `wwwroot` automatically.

## Host bootstrap

Register a font resource and call `BrowserWindowHost.Configure()` before `Application.Run(window)`:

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

Publish with `dotnet publish -c Release` and serve the published `wwwroot` folder in a WebGPU-capable browser.

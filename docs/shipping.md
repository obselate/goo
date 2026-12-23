# Ship a desktop app

## Publish

From an app created by `dotnet new goo`:

```sh
dotnet publish -c Release -r linux-x64 --self-contained true -o publish
```

Distribute the whole `publish` directory, including native libraries and licenses.
Self-contained includes .NET, not GPU drivers, Wayland, fonts or OS libraries.
Check the [requirements](requirements.md) on the target machine.
Publish on the target OS. Use `-r linux-arm64` for Linux ARM64, `-r win-x64` for Windows x64, `-r win-arm64` for Windows ARM64,
`-r osx-arm64` for Apple silicon, or `-r osx-x64` for Intel Macs.

### Built-in software renderer

Goo includes a built-in CPU software renderer with x64 and Arm64 SIMD rasterization and native presenters for Wayland (`wl_shm`), Windows (`SetDIBitsToDevice` and `UpdateLayeredWindow`), macOS (`IOSurface` and `CALayer`), and Android (`ANativeWindow`). No extra NuGet package or Mesa Lavapipe deployment is needed.

Under the default `Application.Renderer = RendererPreference.Automatic`, Goo tries the platform GPU renderer first (Metal on macOS, Vulkan on Windows, Linux, and Android) and falls back automatically to the built-in software renderer if GPU startup or runtime device recovery fails. Observe fallback notifications through `Application.GraphicsUnavailable` (`GraphicsUnavailableEventArgs`), or force a backend with `RendererPreference.Gpu` or `RendererPreference.Software`. Check `window.SupportsShaders` before assuming GPU-only custom shaders.

## NativeAOT

```sh
dotnet publish -c Release -r linux-x64 -p:PublishAot=true -o publish/aot
```

NativeAOT is the default release format used by this project.
Pass `-r linux-x64`, `-r linux-arm64`, `-r win-x64`, `-r win-arm64`, or `-r osx-arm64` on that OS. Install the [NativeAOT build tools](https://learn.microsoft.com/dotnet/core/deploying/native-aot/).
Review trim and AOT warnings, then test the output. App-owned assets are not embedded.

Trimmed JIT is also supported. It keeps the runtime:

```sh
dotnet publish -c Release -r linux-x64 --self-contained true -p:PublishTrimmed=true -o publish/trimmed
```

## Optional assets

Use an existing SVG asset such as `Assets/icon.svg`.

Copy assets to build and publish output in the project's `ItemGroup`:

```xml
<Content Include="Assets/**/*" CopyToOutputDirectory="PreserveNewest" CopyToPublishDirectory="PreserveNewest" />
```

In a G# starter (`dotnet new goo -lang "G#"`), import `Goo`, `System`, and `System.IO`. Retain the asset in the
`Counter` Cell, not inside `Build`:

```gsharp
private let icon SvgSource = SvgSource.Load(Path.Combine(AppContext.BaseDirectory, "Assets", "icon.svg"))
```

Add `Svg{ Source: icon, Width: 32, Height: 32 }` to the built container.
The base-directory lookup works independently of the caller's working directory.
See [SVG support and limits](svg.md).

Publish again, then start `publish/HelloGoo` from another directory to check
asset lookup. Include `Assets` in the distributed output.
Single-file publishing is not validated for this sample.


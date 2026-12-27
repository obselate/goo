# Rendering and Shaders

## Color and compositing

Compositing, gradients, and image samples use premultiplied display-encoded sRGB channels in UNORM attachments. Alpha is linear coverage.

Goo renders with Metal on macOS and with Vulkan on Windows, Linux, and Android. In the browser `Goo.Wasm` uses WebGPU and falls back to a 2D canvas. Vulkan startup requires a compatible UNORM surface. Goo does not use linear-light blending. When the GPU renderer is unavailable under `Application.Renderer = RendererPreference.Automatic`, Goo falls back automatically to its built-in SIMD CPU software renderer. Check `window.SupportsShaders` for custom shader availability. Custom `Shader` passes degrade cleanly without throwing on the CPU renderer.

## Apply Slang fragment shaders to retained elements

Place `.slang` files anywhere inside your project folder. Goo auto-discovers `**/*.slang` outside `bin/` and `obj/`, compiles Vulkan SPIR-V, Metal MSL, and WebGPU WGSL at build time, and embeds the compiled shaders directly into your assembly. Projects with no `.slang` files never invoke the shader compiler and do not need `slangc`.

Create a retained `Shader` by project-relative path and assign it to `Element.Shader` or `Style.Shader` on any `Container`, `Button`, `Text`, `Image`, `Shape`, or other `Element`. Shaders composite without changing layout, hit testing, accessibility, transforms, or clipping.

```gsharp
import System
import System.Numerics
import Goo

let shader = Shader("Shaders/glass.slang"){ .BackdropOutset: 24.0 }
shader.SetParameter(0, Color.Rgb(46, 166, 230))
shader.SetData(0, BitConverter.GetBytes(1.0F))

let control = Button{
  Width: 180,
  Height: 52,
  BorderRadius: 18,
  Shader: shader,
}
```

Multiple `Shader("Shaders/glass.slang")` instances automatically share one cached compiled program and GPU pipeline per assembly while keeping independent parameter and data state. In class libraries, pass the library assembly explicitly: `Shader("Shaders/glass.slang", typeof(MyControl).Assembly)`. Use `Shader.FromFile(path)` or `Shader.FromBytes(bytes)` for dynamic compiled `.gsp` bundles.

`SetParameter` accepts slots 0 through 7 (`Vector4`, scalar `x, y, z, w`, `Vector2`, or a `Color`, which Goo premultiplies), marks mounted users paint-dirty only when a value changes, and stays allocation-free after construction.

Set `Playing = true` to opt into continuous renderer-driven playback. `Elapsed` (a `TimeSpan`) is supplied in seconds through `gooTime()`, so playback does not consume a parameter slot. Pausing preserves the elapsed position, and assigning `Elapsed` seeks while paused or playing. Goo schedules continuous frames only while a playing shader is mounted.

Author shaders in Slang 2026 by including `goo.slang` and implementing `float4 gooShader(float2 uv, float4 source, float4 backdrop)`:

```slang
#include "goo.slang"

float4 gooShader(float2 uv, float4 source, float4 backdrop)
{
    float gain = gooDataLength(0) >= 4 ? gooDataFloat(0, 0) : 1.0;
    float pulse = 0.5 + 0.5 * sin(gooTime());
    return lerp(source, backdrop, gooParam(0).x * pulse) * gain;
}
```

Available helpers in `goo.slang`:

- `gooSize()` returns element pixel size (`float2`).
- `gooTime()` returns elapsed playback seconds (`float`).
- `gooParam(slot)` reads parameter slots 0 through 7 (`float4`).
- `gooSampleSource(uv, pixelOffset = float2(0.0, 0.0))` and `gooSampleBackdrop(uv, pixelOffset = float2(0.0, 0.0))` map element UV and optional pixel offsets into the captured texture with half-texel clamping and WebGPU-safe `SampleLevel`.
- `gooDataLength(slot)`, `gooDataWord(slot, wordIndex)`, `gooDataFloat(slot, floatIndex)`, and `gooDataFloat4(slot, vec4Index)` read retained data slots 0 through 3. Invalid slots and out-of-range indices return zero.

For `.slang` files outside the project directory, add `<GooShader Include="../shared/glass.slang" Link="Shaders/glass.slang" />`. To exclude non-Goo `.slang` files (such as raw `GpuSurface` pipelines), add `<GooShaderExclude Include="Gpu/**/*.slang" />` or set `<EnableDefaultGooShaders>false</EnableDefaultGooShaders>`.

Install the Slang compiler listed in [requirements](../requirements.md#custom-shaders) on machines that build custom `.slang` files. Invalid shaders fail the build.

`uv` is normalized to visible element bounds. Inputs and output use premultiplied encoded sRGB. Goo applies clip coverage and opacity afterward. Setting `BackdropOutset` (`0` through `256`) or `BackdropBlur` (`0` through `256/3`) automatically enables `SamplesBackdrop`. Without backdrop sampling, `backdrop` aliases `source`.

Define `#define GOO_REPLACES_BACKDROP` before `#include "goo.slang"` when a shader replaces the backdrop instead of source-over compositing. The compiler records this flag automatically.

Shaders that never read `source`, `backdrop`, `gooSampleSource`, `gooSampleBackdrop`, `gooSourceTexture`, or `gooBackdropTexture` are detected automatically at compile time as source-independent generators. Goo draws generators directly into the current target without a source capture pass while keeping layout, input, accessibility, transforms, opacity, and clipping. Enabling backdrop sampling on a source-independent generator throws `ArgumentException`.

Each `ShaderData` publication is a complete replacement. The constructor and `Publish` copy bytes. `Transfer` and `PublishTransferred` take array ownership and invoke the supplied callback after Goo no longer reads that publication. After `Dispose`, a publication returns `false`. `Publish[T]` and `Shader.SetData[T]` accept `ReadOnlySpan[T]` for unmanaged elements using native memory layout. Each source is limited to 16 MiB and each compiled scene frame is limited to 64 MiB of shader data.

Compiler tools are never shipped or run at runtime. A target format permits 64 unpinned shader pipeline identities per device generation. A `BlendMode` on the same element blends the shader's output with the backdrop.

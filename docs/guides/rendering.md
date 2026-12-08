# Rendering and Shader Effects

## Color and compositing

Compositing, gradients and image samples use premultiplied display-encoded sRGB channels in UNORM attachments. Alpha is linear coverage.

Vulkan startup requires a compatible UNORM surface. Goo does not use linear-light blending. When Vulkan is unavailable on desktop under `Application.Renderer = RendererPreference.Automatic`, Goo falls back automatically to its built-in SIMD CPU software renderer (check `window.SupportsCustomShaderEffects` for custom shader availability; custom `ShaderEffect` passes degrade cleanly without throwing on the CPU renderer).

## Apply fragment shaders to retained elements

Effect programs use `goo-shader-effect-3`. Build effect sources with the current Goo build adapter before loading them.

Load one backend-neutral `ShaderEffectProgram`, create retained `ShaderEffect` state from it, and assign the effect through the ordinary `Style.ShaderEffect` property on a `Container`, `Button`, `Text`, `Image`, `Shape`, or another `Element`. Ordinary effects render that element and its subtree into a bounded offscreen layer, run the selected backend artifact, then composite the result without changing layout, hit testing, accessibility, transforms, or clipping.

```gsharp
import System
import System.IO
import System.Numerics
import Goo

let path = Path.Combine(AppContext.BaseDirectory, "Shaders", "glass.goo-effect")
let program = ShaderEffectProgram.Load(path)
let effect = ShaderEffect(program,
  samplesBackdrop: true,
  backdropOutset: 24.0)
effect.SetParameter(0, Vector4(0.18F, 0.65F, 0.9F, 1.0F))
let data = ShaderEffectData(BitConverter.GetBytes(1.0F))
effect.SetData(0, data)

let control = Button{
  Width: 180,
  Height: 52,
  BorderRadius: 18,
  ShaderEffect: effect,
}
```

Reuse the same effect instance for controls that share program and parameters. Create separate effect instances from the same program when controls need independent parameter state. Program sharing also shares the backend pipeline identity. `SetParameter` accepts slots 0 through 7, marks mounted users paint-dirty only when a value changes, and stays allocation-free after construction.

Set `Playing = true` to opt into continuous renderer-driven playback. `ElapsedSeconds` is supplied separately through `gooElapsedSeconds()`, so playback does not consume one of the eight parameter slots. Pausing preserves the current elapsed position, and assigning `ElapsedSeconds` seeks while paused or playing. Goo schedules continuous frames only while a playing effect is mounted.

Author ShaderEffects in native Slang by including Goo's fixed module and implementing `float4 gooEffect(float2 uv, float4 source, float4 backdrop)`. GLSL compatibility sources instead include `goo_effect.glsl` and implement the equivalent `vec4` function. `gooDataByteLength(slot)` and `gooDataWord(slot, wordIndex)` read retained data slots zero through three; invalid slots and out-of-range words return zero.

```slang
#include "goo_effect.slang"

float4 gooEffect(float2 uv, float4 source, float4 backdrop)
{
    float gain = gooDataByteLength(0) >= 4 ? asfloat(gooDataWord(0, 0)) : 1.0;
    float pulse = 0.5 + 0.5 * sin(gooElapsedSeconds());
    return lerp(source, backdrop, gooParameter(0).x * pulse) * gain;
}
```

Add the source to the G# project:

```xml
<ItemGroup>
  <GooShaderEffect Include="Shaders/glass.slang" />
</ItemGroup>
```

Use the shader toolchain in [platform preflight](../platform-preflight.md#custom-shaders). Build validates the source and copies the `.goo-effect` sidecar to build and publish output. `TargetPath` overrides its relative output path. Invalid sources fail the build.

`uv` is normalized to visible element bounds. Inputs and output use premultiplied encoded sRGB. Mix authored sRGB colors directly with samples. Goo applies clip coverage and opacity afterward. Set `backdropOutset` to the largest filter radius or displacement. Without backdrop sampling, `backdrop` aliases `source`.

Each `ShaderEffectData` publication is a complete replacement. The constructor and `Publish` copy bytes. `Transfer` and `PublishTransferred` take array ownership and invoke the supplied callback after Goo no longer reads that publication. Each source is limited to 16 MiB, each compiled scene frame is limited to 64 MiB of effect data, and unchanged retained versions reuse the existing upload. Goo recreates device-local data from the retained publication after device recovery.

The generic `Publish[T]` overload accepts `ReadOnlySpan[T]` for unmanaged elements and copies native memory layout directly into one owned publication. Match shader field layout, alignment and byte order explicitly. Data published during `Build` is available to the following scene compilation. Publish geometry-dependent data from `MetricsChanged`, which runs after layout and before paint. The renderer snapshots retained data during scene compilation. Concurrent later publications belong to a later frame.

Use `<GooShaderEffect Include="Shaders/field.slang" SourceIndependent="true" />` for a generator that replaces the element's visual subtree without sampling it. Its `source` and `backdrop` arguments are zero, and source/backdrop texture descriptors are unavailable. Goo draws it directly into the current target while retaining layout, input, accessibility, transforms, opacity and clipping. The artifact records this mode, and constructing a generator with backdrop sampling enabled throws. Group opacity and non-normal blending can still require an isolation layer. This removes the otherwise unused source capture pass, not every possible offscreen pass.

The compiled program remains a sidecar asset in JIT and NativeAOT output. Compiler tools are not shipped or run at runtime. A target format permits 32 effect program identities per device generation. A non-normal `BlendMode` cannot share an element with a source-sampling `ShaderEffect`.

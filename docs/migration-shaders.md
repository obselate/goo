# Migrating Goo Apps from ShaderEffect to Shader

Hand this guide directly to an AI coding agent to check whether a Goo project is affected by the `Shader` subsystem cut and perform the minimal steps to migrate it.

## Step 0: Determine Whether the Project Is Affected

Run this audit from the consumer repository root:

```sh
rg -n --glob '*.{gs,cs,fs,vb,ps1,psm1,gsproj,csproj,fsproj,vbproj,slang,glsl}' \
  'ShaderEffect|ShaderEffectProgram|ShaderEffectData|SupportsCustomShaderEffects|GooShaderEffect|\.goo-effect|goo_effect\.(slang|glsl)|\bgooEffect\s*\(|\.slang\b'
```

Use the match result to decide what to do:

| Audit result | Action |
| --- | --- |
| 0 matches | **Not affected.** Built-in `BackdropBlur` and all core UI rendering require zero changes and do not need `slangc`. Stop here. |
| Matches only non-Goo `.slang` files (for example custom `GpuSurface` pipelines) | **Exclude non-Goo shaders only.** Add `<GooShaderExclude Include="Path/**/*.slang" />` or `<EnableDefaultGooShaders>false</EnableDefaultGooShaders>` in the project file. Stop here. |
| Matches `ShaderEffect*`, `SupportsCustomShaderEffects`, `GooShaderEffect`, `goo_effect.*`, `gooEffect(`, or `.goo-effect` | **Affected.** Execute Steps 1 through 4 below. |

## Step 1: Clean Up Project Files

Update `.csproj`, `.gsproj`, `.fsproj`, and `.vbproj` files:

1. Delete all `<GooShaderEffect ... />` items (including `TargetPath`, `Embed`, and `SourceIndependent` attributes).
2. Delete any custom post-build scripts or packaging rules that copy `.goo-effect` sidecar files.
3. Keep Goo `.slang` shader files inside the project directory. MSBuild auto-discovers `**/*.slang` outside `bin/` and `obj/`, compiles SPIR-V and WGSL, and embeds them into the assembly automatically.
4. For `.slang` files located outside the project folder, add a `<GooShader>` item with a project-relative `Link`:
   ```xml
   <ItemGroup>
     <GooShader Include="../shared/glass.slang" Link="Shaders/glass.slang" />
   </ItemGroup>
   ```
5. Ensure build machines compiling custom `.slang` files have Slang `2026.16` or newer (`slangc`) on `PATH` or `SLANG_SDK`. No Vulkan SDK is required.

## Step 2: Migrate Shader Sources

Goo shaders are Slang-only (`*.slang`). If the project contains `.glsl` effects (`goo_effect.glsl`), convert them to Slang (`vec2`/`vec3`/`vec4` to `float2`/`float3`/`float4`, `mix` to `lerp`, `fract` to `frac`) and rename to `.slang`.

Apply these replacements in every Goo `.slang` file:

| Legacy (`goo_effect.slang`) | Current (`goo.slang`) |
| --- | --- |
| `#include "goo_effect.slang"` | `#include "goo.slang"` |
| `float4 gooEffect(float2 uv, float4 source, float4 backdrop)` | `float4 gooShader(float2 uv, float4 source, float4 backdrop)` |
| `gooParameter(slot)` | `gooParam(slot)` |
| `gooElapsedSeconds()` | `gooTime()` |
| `max(gooPrimitive().rect.zw, float2(1.0, 1.0))` | `gooSize()` |
| `gooDataByteLength(slot)` | `gooDataLength(slot)` |
| `asfloat(gooDataWord(slot, i))` | `gooDataFloat(slot, i)` (and `gooDataFloat4(slot, v)` for 4-float vectors) |
| Manual `primitive.params.xy + uv * primitive.params.zw` + `gooSourceTexture.Sample(...)` | `gooSampleSource(uv)` or `gooSampleSource(uv, pixelOffset)` |
| Manual `primitive.params.xy + uv * primitive.params.zw` + `gooBackdropTexture.Sample(...)` | `gooSampleBackdrop(uv)` or `gooSampleBackdrop(uv, pixelOffset)` |
| `SourceIndependent="true"` XML attribute | Automatic. Any shader that never reads `source`, `backdrop`, `gooSampleSource`, `gooSampleBackdrop`, `gooSourceTexture`, or `gooBackdropTexture` compiles as a source-independent generator. |
| `#define GOO_REPLACES_BACKDROP` + runtime `replacesBackdrop: true` flag | Keep `#define GOO_REPLACES_BACKDROP` before `#include "goo.slang"`. The flag is recorded in the compiled shader header automatically. |

Prefer `gooSampleSource(...)` and `gooSampleBackdrop(...)` (or `.SampleLevel(..., 0.0)`) so shaders validate on both Vulkan and WebGPU without non-uniform control-flow errors.

## Step 3: Migrate Application Code

Replace legacy types and properties across C#, G#, F#, Visual Basic, and PowerShell:

| Legacy API | Current API |
| --- | --- |
| `ShaderEffectProgram.Load(path)` + `new ShaderEffect(program)` | `new Shader("Shaders/name.slang")` (embedded by default, cached per assembly, accepts with or without `.slang`) |
| `ShaderEffectProgram.Load(assembly, name)` + `new ShaderEffect(program)` | `new Shader("Shaders/name.slang", assembly)` (pass `typeof(MyType).Assembly` in class libraries) |
| Loading a runtime compiled `.gsp` file from disk | `Shader.FromFile(path)` |
| `new ShaderEffectProgram(bytes, replacesBackdrop)` + `new ShaderEffect(program)` | `Shader.FromBytes(bytes)` or `Shader.FromBytes(bytes, replacesBackdrop)` |
| `new ShaderEffect(program, samplesBackdrop: true, backdropOutset: 24.0, backdropBlur: 4.0)` | `new Shader("Shaders/name.slang") { BackdropOutset = 24.0, BackdropBlur = 4.0 }` (`BackdropOutset > 0` or `BackdropBlur > 0` enables `SamplesBackdrop` automatically) |
| `ShaderEffect` type | `Shader` |
| `ShaderEffectData` type | `ShaderData` (plus convenience `shader.SetData(slot, bytes)` and `shader.SetData<T>(slot, span)`) |
| `shader.SetParameter(slot, new Vector4(...))` for colors or 2D vectors | Also supports `shader.SetParameter(slot, color)` (premultiplied sRGB) and `shader.SetParameter(slot, vec2, z, w)` |
| `element.ShaderEffect` / `style.ShaderEffect` | `element.Shader` / `style.Shader` |
| `window.SupportsCustomShaderEffects` | `window.SupportsShaders` |

C# before and after:

```csharp
// Before
var path = Path.Combine(AppContext.BaseDirectory, "Shaders", "glass.goo-effect");
var program = ShaderEffectProgram.Load(path);
var effect = new ShaderEffect(program, samplesBackdrop: true, backdropOutset: 24.0);
effect.SetData(0, new ShaderEffectData(BitConverter.GetBytes(1.0f)));
var panel = new Container { Width = 200, Height = 80, ShaderEffect = effect };

// After
var shader = new Shader("Shaders/glass.slang") { BackdropOutset = 24.0 };
shader.SetData(0, BitConverter.GetBytes(1.0f));
var panel = new Container { Width = 200, Height = 80, Shader = shader };
```

G# before and after:

```gsharp
// Before
let program = ShaderEffectProgram.Load(Path.Combine(AppContext.BaseDirectory, "Shaders", "glass.goo-effect"))
let effect = ShaderEffect(program, samplesBackdrop: true, backdropOutset: 24.0)
let panel = Container{ Width: 200, Height: 80, ShaderEffect: effect }

// After
let shader = Shader("Shaders/glass.slang"){ .BackdropOutset: 24.0 }
let panel = Container{ Width: 200, Height: 80, Shader: shader }
```

## Step 4: Verify Compliance

1. Confirm zero legacy shader symbols remain:
   ```sh
   rg -n --glob '*.{gs,cs,fs,vb,ps1,psm1,gsproj,csproj,fsproj,vbproj,slang,glsl}' \
     'ShaderEffect|ShaderEffectProgram|ShaderEffectData|SupportsCustomShaderEffects|GooShaderEffect|\.goo-effect|goo_effect\.(slang|glsl)|\bgooEffect\s*\('
   ```
2. Build in Release mode with warnings as errors:
   ```sh
   dotnet build -c Release -p:TreatWarningsAsErrors=true
   ```
3. Confirm zero `.goo-effect` sidecars exist in `bin/` and launch or test the migrated shader views.

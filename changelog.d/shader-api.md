## Changed

- Replace `ShaderEffectProgram`, `ShaderEffect`, `ShaderEffectData`, `Element.ShaderEffect`, `Style.ShaderEffect`, and `Window.SupportsCustomShaderEffects` with `Shader`, `ShaderData`, `Element.Shader`, `Style.Shader`, and `Window.SupportsShaders`.
- Replace `<GooShaderEffect>` items, `.goo-effect` sidecars, and `goo_effect.{slang,glsl}` headers with zero-config `**/*.slang` auto-discovery, automatic assembly embedding, Slang-only `goo.slang` (`gooShader`), automatic `SourceIndependent` and `GOO_REPLACES_BACKDROP` detection in `Goo.ShaderTool`, and an AI migration guide at `docs/migration-shaders.md`.

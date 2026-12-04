## Changed

- Replay prepared primitive record spans on Pass 2 in `VulkanPrimitiveRenderer` and cache resolved transform and scroll chains per frame.
- Vectorize `VulkanPrimitiveFrameData` record writes, dirty-range diffing, and history commits with `Unsafe.Copy`, `CommonPrefixLength`, and `Span.CopyTo`.
- Move `ShaderEffectStyles`, `BackgroundImageLayouts`, and `ImageLayouts` node bindings onto `NodeRareStyle`, removing three `ConditionalWeakTable` side tables.
- Compact non-shipped `shader-manifest.json` and simplify `Goo.ShaderGen` reflection and ABI generation without changing embedded SPIR-V or generated ABI bytes.

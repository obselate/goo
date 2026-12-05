## Changed

- Batch contiguous analytic path and stroke draws via a unified Vulkan `PipelineLayout` and instanced `VulkanPrimitiveGpuRecord` submission, removing per-path push-constant draws and redundant pipeline and descriptor binds.
- Auto-drive standalone headless `OffscreenRenderSession.Create()` requests in `RenderAsync` without requiring manual `Service()` polling, while keeping window-created sessions driven by the owner window loop.
- Raise the default `OffscreenRenderOptions` and window readback budget to 128 MiB (`134_217_728` bytes), reuse offscreen render targets and pools across page sizes via `EnsureExtent`, enable steady-state 64 px layer pooling and 2-target LRU retention, and avoid duplicate LOH pixel copies on unpooled window captures.
- Compact Vulkan pipeline state, offscreen targets, layer pooling, and diagnostics into table-driven helpers, replace `ConditionalWeakTable` caches on `ShaderEffectProgram` and `FrameRecorder` with direct resource fields, and remove per-frame diagnostic overhead when diagnostics are disabled.

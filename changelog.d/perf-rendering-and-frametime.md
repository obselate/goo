## Changed

- Optimized Vulkan UI, text, backdrop blur, and analytic path shaders (`batched_ui_fast.frag.slang`, `hb_gpu_draw_fast.frag.spv`, hollow rounded borders, reduced backdrop blur taps) and elided redundant offscreen layers and backdrop copies with pooled layer reuse.
- Optimized analytic path band encoding and geometry preparation by skipping fill-only stroke metrics and degenerate curves, deferring edge flattening, reusing scale-invariant linear path caches, and replacing per-band sorts with a global pre-sort and useful band cap.
- Extended `VulkanSceneCompiler` warm traversal and paint-cache reuse with direct `Node` cache slots, transform-independent self-cache keys, and in-place `VulkanTextScene` segment retransformation under animating ancestor transforms.
- Extended `Resolver` direct-write fast paths to style updates, inherited propagation, duplicate/logical style lists, and per-node relative lengths (`n.HasRelativeLengths`), eliminating global `LengthDeclarations.Active` deoptimization.
- Pruned clean `FlexLayout` and `readRect` subtrees per node, arranged non-stretched children on the first pass in auto-cross containers, added epoch-guarded invalidation, short-circuited frozen `Blob` diffs in `Reconciler`, and deferred native accessibility tree rebuilds until activated.

## Fixed

- Synced the frame profiler trace context before pre-acquire scene compilation so render-stage spans attribute accurately.
- Retried `SdlHost.RaiseMetrics` when a transient logical/framebuffer DPI mismatch skipped `MetricsChanged`, preventing newly opened or resized windows from staying at the previous layout size.

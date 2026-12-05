## Changed

- Eliminate all remaining `ConditionalWeakTable` caches across `Goo` by storing relative lengths, diagnostic identities, debug style overrides, dense text provider glyph tables, and lazy fallback paint-cache slots directly on owning instances.
- Simplify `Grid`, `VulkanColorGlyphAtlas`, `VulkanScissorTable`, and `VulkanDeviceBootstrap` below 1,000 lines each with unified track sizing, per-node `GridScratch` reuse, 8px height-bucketed color glyph shelves, O(1) scissor root chain resolution, zero-allocation ASCII Vulkan procedure lookup and extension matching, and single-pass instance extension enumeration.
- Remove five undocumented internal `GOO_*` environment variables (`GOO_TEXT_ATLAS_SMOKE`, `GOO_VK_TEXT_ATLAS_BYTES`, `GOO_VK_DISABLE_SWAPCHAIN_MAINTENANCE`, `GOO_VK_PIPELINE_CACHE`, `GOO_VK_PIPELINE_CACHE_DIR`) and compact `LayoutTraits` single-trait storage with cached `DockEdge` singletons.
- Add shader early-out for `chainId == 0u` in batched scissor and HarfBuzz text clip adapters, share `clip_chain_text_common.glsl`, and inline `clip_chain_blend.slang` into `analytic_blend.frag.slang`.

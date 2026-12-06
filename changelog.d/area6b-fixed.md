## Fixed

- Fix leaf hover ancestor dirty propagation in `Node` so unrelated ancestor paint caches and subtree slices remain retained during hover and scroll.
- Use per-slot Vulkan descriptor sets across resident frame-data tables to prevent `VUID-vkUpdateDescriptorSets-None-03047` on buffer growth, warm sibling staging slots on first active use, and pool evicted slot cache entries for zero steady-state managed allocations.
- Remove dead `TopologyKey` tracking and fix FNV-1a offset basis initialization in `VulkanSceneCompiler` and `VulkanImageScene`.

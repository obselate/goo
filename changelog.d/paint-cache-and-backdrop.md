## Changed

- Replaced the 4 legacy scene range/leaf/text retention caches and `Node.VulkanOwner`/`VulkanOwnerToken` with a unified `VulkanNodePaintCache` and subtree viewport culling, removing redundant per-frame walk/record overhead.
- Moved scene `Compile()` ahead of `vkAcquireNextImageKHR` with a 3-state `DamageResult` (`Unchanged`, `PresentOnly`, `Rendered`) so hidden or offscreen paint ticks emit zero swapchain presents and preserve dirty flags until revealed (#970).
- Scoped `LayerScope` offscreen allocation to group effects/transforms/blend/opacity only, removing `BackdropBlur` and backgroundless rounded `Overflow.Hidden` wrappers from `LayerScope` (#954).
- Added a shared framebuffer backdrop grab (`R8G8B8A8_UNORM`) and compute Gaussian mip pyramid (`backdrop_mip.comp.slang` + `backdrop_blur.frag.slang`) integrated with `VulkanOffscreenLayerPool` so disjoint sibling glass cards share a single pass break and mip chain (#448).

## Changed

- Maintain bottom-up invalidated `SubtreeBounds` and 32-child spatial blocks on `Node` during layout and clip-cull offscreen subtrees and invisible rounded-clip corners during Vulkan scene compilation.
- Add a pure layout-container traversal fast path and retained `!SceneSubtreeDirty` subtree scene slice replay in `VulkanSceneCompiler`.
- Propagate `HasAutoFocusSubtree` for `O(1)` idle `FocusManager` checks and accelerate reverse hit-testing over large flat containers with 32-child spatial blocks.
- Enable `VK_KHR_incremental_present` (`VkPresentRegionsKHR`) when supported by the Vulkan device to forward partial swapchain damage rects on present.

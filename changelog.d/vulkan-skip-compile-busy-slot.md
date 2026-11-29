## Fixed

- Skipped scene plan compilation in `VulkanWindowTarget.BeginFrame` while the active frame slot is still in flight on the GPU, eliminating redundant `Vk.PlanCompile` retry work under GPU-bound load.

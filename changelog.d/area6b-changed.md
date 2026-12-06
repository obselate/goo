## Changed

- Split `VulkanNodePaintCache` below 1,000 lines by extracting a safe managed `VulkanSceneRecordArena` and compacting `VulkanSubtreeSliceCache`.
- Move Vulkan primitive, transform, order, text, scissor, path, and stroke frame data onto persistent resident `DEVICE_LOCAL` storage buffers (`VulkanResidentGpuBuffer`) with per-slot delta staging and content-space scroll indirection.
- Add per-window `VkDeviceMemory` owner attribution and `SnapshotOwnerMemory` across `VulkanMemoryAllocator`, buffer and image factories, offscreen targets, and frame-data tables.

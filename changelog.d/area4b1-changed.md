## Changed

- Decode embedded ICC profiles by default across PNG, JPEG, and WebP `ICCP` chunks, falling back to raw sRGB on unsupported CMYK or LUT profiles unless `StrictColorProfile` is enabled.
- Replace the global single-slot `ImageSourceCache` decode semaphore with per-path parallel in-flight deduplication and an O(1) linked-list LRU.
- Remove `ConditionalWeakTable` from `VulkanImageIdentityRegistry`, key immutable `ImageSource` instances by `DecodedImage.RuntimeId`, and index `VulkanImageIdentityRegistry` and `VulkanImageResources` lookups in O(1).
- Separate zero-copy GPU texture presentation onto `GpuSurface` and `GpuSurfaceSession` while keeping `ImageSourceProvider` and `ImageSourceLease` bitmap-only.
- Replace delegate wrappers and heap scratch buffers in `VulkanStillImage` with direct Vulkan dispatch calls and named constants in `Vulkan.External.Abi` and `WaylandStillImage`.

## Fixed

- Share one Vulkan image identity and GPU texture upload across multiple `ImageSource` owners returned by `ImageSourceCache` for the same cached image.
- Avoid allocating `ContentChanged` subscriptions when mounting immutable `ImageSource` instances and avoid starting the 4 ms `GpuSurfaceSession` poll timer for already-ready frames.
- Avoid unbounded `Marshal.AllocHGlobal` scratch allocations in `VulkanStillImage` and reduce `ImageSource.EncodePng` allocations with pooled row buffers.

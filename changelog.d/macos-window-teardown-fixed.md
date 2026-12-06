## Fixed

- Wait for in-flight Metal command buffers to complete before destroying macOS persistent color targets, evicted images, offscreen layer resources, or window resources during teardown and resize.
- Fix `ObjectDisposedException` during macOS window disposal on non-backdrop windows and `ArgumentNullException` in `Window.Show(activate: false)` when `SDL_WINDOW_ACTIVATE_WHEN_SHOWN` is unset.
- Emit `process.rss` from `Environment.WorkingSet` in the macOS frame profiler, enable primitive restart on `VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP` pipelines to eliminate MoltenVK warnings, stop counting `VK_NOT_READY` GPU timestamp polls as render failures, fix `int64` nanosecond timeout overflow in `VulkanWindowTarget.CompletePendingQueueWork`, and guard `SdlRuntime` live-resize event pumping on an active `WindowScheduler`.
- Avoid nested loop early returns in Vulkan analytic stroke Slang shaders to prevent MoltenVK SPIRV-Cross control-flow miscompilation, and re-bind sampled and stroke descriptor sets after switching from pipelines whose reflection omits those sets.

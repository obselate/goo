## Fixed

- Add missing Vulkan Sync2 transfer-write to host-read staging buffer barrier in `VulkanOffscreenTarget.FinishRecord`, restrict device-loss propagation in `PollCompletion` to `VK_ERROR_DEVICE_LOST`, and make clip/primitive submission reconciliation atomic.
- Clear `Reserved` flags on `VulkanOffscreenLayerPool` targets and backdrop mip pyramids on submit, abort, and retirement so VRAM pressure eviction can reclaim idle targets.
- Fix `DashPattern` stroke-word caching to use immutable ownerless arrays, fixing retained memory and multi-window races.
- Fix `VulkanScissorTable` path-atlas generation tracking and fail-closed overflow clipping, `VulkanScenePlan` FNV-1a offset basis and frame-independent path hashing, and `VulkanSubtreeSliceCache` analytic path replay.
- Fix `VulkanDiagnostics` timestamp range ending (`EndTimestampStage`), detached timestamp pool retirement, duplicate `FrameRecorder` duration events, `TextAtlasContribution` synchronization, and non-null `Error` strings on `OffscreenRenderResult` and `OffscreenRenderSessionResult`.

## Fixed

- Fix `Grid` empty explicit track measurement, CSS Grid 12.7 indefinite `Fr` measurement scaling, `GridTrack.Validate` `Single.MaxValue` and parameter-name checks, inherited `Direction.RightToLeft` propagation into custom layouts, and `Dock` `Bottom`/`Right` `LayoutTransition` `SizeOffset` projection.
- Fix `VulkanColorGlyphAtlas` upload rollback on `AbortUploads`, bounded LRU page eviction without unbounded emergency pages, and idle staging chunk trimming.
- Collapse nested axis-aligned `RectClipRecord` chains into a single screen-space scissor record in `VulkanScissorTable` while failing closed past 10 rotated, rounded, or path clips, and include `ClipMaskRecord.FillRule` in `HashClipChain`.
- Fix headless `OffscreenRenderSession` followed by `Window.Open()` by opportunistically enabling available surface and swapchain extensions and dispatch procs on headless bootstrap, guarding `VulkanDrivers.Exclusive` with empty `Direct`, preserving loader GPU selection env vars in headless selection, and fixing `VulkanMemoryAllocator` `LAZILY_ALLOCATED` exclusion, discrete BAR heap avoidance, and exhausted `heapBudget == 0` detection.

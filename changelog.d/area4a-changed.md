## Changed

- Share one span-keyed shaping pipeline across `TextShaping` and `ShapedParagraph`, pool paragraph cluster scratch buffers, and bound fallback glyph and family split caches without clear cliffs.
- Emit `PathStroke` geometry directly to `PathContour` with incremental phasor arcs and bounded scratch retention.
- Move `VulkanTextScene`, `VectorPathData`, `DashPattern`, `VulkanSubtreeSliceCache`, and `SdlHost` side caches onto owned objects, removing eleven `ConditionalWeakTable` tables.
- Speed up PNG decode, ICC color conversion, premultiplication, resampling, PNG encoding, and warm `ImageSourceCache` hits while naming binary format and platform constants.
- Reduce `TextShaping.gs`, `ShapedParagraph.gs`, `PathStroke.gs`, `VulkanSceneCompiler.Traversal.gs`, and `SdlHost.gs` below 1,000 lines each.

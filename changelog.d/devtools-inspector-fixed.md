## Fixed

- Preserve previous DevTools overlay and background bounds before recording swapchain damage in `VulkanSceneCompiler` so moving or clearing live inspection highlights never leaves stale overlay pixels.
- Exclude non-stored shorthand `StyleField.Padding` and `StyleField.Margin` opcodes from `Padding` and `Margin` live DevTools style overrides.
- Include live window `title`, `dimensions`, and `scale` in diagnostic `snapshot` payloads and overhaul `Goo.DevTools` with `Cell`-aware tree rows, collapsed vector icon groups, tail-fitted breadcrumbs, hairline box-model diagram, always-visible style overrides, hit-test/semantics readout, and capture thumbnails.

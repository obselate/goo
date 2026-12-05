## Fixed

- Render macOS windows into a persistent color target and copy it into each acquired MoltenVK swapchain image, so damage-based partial redraws no longer draw over stale contents and flicker (CAMetalLayer does not keep swapchain image contents between acquires). The copy is a mirrored `vkCmdBlitImage` that MoltenVK performs as a draw instead of a separate Metal blit pass. `GOO_VK_PERSISTENT_TARGET=0` or `1` overrides the platform default.

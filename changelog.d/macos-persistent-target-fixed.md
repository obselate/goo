## Fixed

- Render macOS windows into a persistent device-local color target owned by each swapchain generation and copy it into each acquired MoltenVK swapchain image, eliminating partial-redraw flicker caused by CAMetalLayer drawables not preserving per-index contents.

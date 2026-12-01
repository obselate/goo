## Fixed

- Restore Windows DirectComposition premultiplied transparent presentation so Mica and Acrylic backdrops work on GPUs whose Win32 Vulkan surface only advertises OPAQUE composite alpha (including AMD Radeon drivers), and clear the Win32 GDI redirection surface during transparent window resizes.
- Eliminate white resize gutters and shrink ghosting on Windows DirectComposition windows by keeping bucketed monitor-floored backing capacity, clearing the backbuffer before subresource copy, pre-rendering grow frames in WM_NCCALCSIZE with GPU-retired immediate present, and syncing shrink frames to VBlank.
- Track transparent TextEditor content damage in VulkanSceneCompiler and offset scrolled editor chunk bounds into viewport space so typing, caret updates, and scrolling redraw reliably without flickering or stalling.
- Publish completed text atlas uploads after frame resource waits, invalidate the retained compile baseline on ResourceDeferred frames, and propagate RedrawRequired across all swapchain images.

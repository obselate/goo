## Fixed

- Restore Windows DirectComposition premultiplied transparent presentation so Mica and Acrylic backdrops work on GPUs whose Win32 Vulkan surface only advertises OPAQUE composite alpha (including AMD Radeon drivers), and clear the Win32 GDI redirection surface during transparent window resizes.
- Track transparent TextEditor content damage in VulkanSceneCompiler and offset scrolled editor chunk bounds into viewport space so typing, caret updates, and scrolling redraw reliably without flickering or stalling.
- Publish completed text atlas uploads after frame resource waits, invalidate the retained compile baseline on ResourceDeferred frames, and propagate RedrawRequired across all swapchain images.

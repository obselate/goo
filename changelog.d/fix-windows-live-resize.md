## Fixed

- Windows: Keep text and controls from stretching while a window edge is dragged, and repaint faster. Opaque Vulkan windows now use DirectComposition during the drag, when the driver supports it.
- Windows: Fix a rare crash when a transparent window opened during a garbage collection.

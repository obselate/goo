## Fixed

- Windows: Keep text and controls from stretching while a window edge is dragged, and repaint faster. Opaque Vulkan windows now use DirectComposition during the drag, when the driver supports it.
- Windows: Stop the new area of an opaque Vulkan window from flashing black when the window is maximized or grows at once. The new frame is rendered before the window grows, when the driver supports DirectComposition.
- Windows: Fix a rare crash when a transparent window opened during a garbage collection.

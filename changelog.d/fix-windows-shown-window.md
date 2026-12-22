## Fixed

- Windows: Keep a window that is shown again after `Hide` off screen until its frame is ready. It showed blank before, and could stay blank until its content changed.
- Windows: Fix opaque Vulkan windows staying black after they are restored from minimized, until their content changed.

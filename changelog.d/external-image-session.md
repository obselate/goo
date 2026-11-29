## Changed

- Relaxed `ExternalImageSession.ImportVulkan` for non-opaque external handles (`D3D11TextureNt`, `D3D12Resource`, `DmaBuf`) so non-Vulkan producers can omit `DeviceUuid`, `DriverUuid`, `AllocationSize`, and `MemoryTypeIndex` while auto-resolving Vulkan allocation size and memory type from image requirements and handle properties.
- Implemented `ExternalImageSession.ImportAndroidHardwareBuffer` via `VK_ANDROID_external_memory_android_hardware_buffer` and `VK_EXT_queue_family_foreign` with `AHardwareBuffer` retain/describe lifecycle, dedicated allocation, and foreign queue family ownership barriers.
- Fixed macOS `F_DUPFD_CLOEXEC` constant (`67` on macOS vs `1030` on Linux) in `ExternalNativeHandle.Duplicate` and replaced magic external-memory constants with `VkExternalConstants`.

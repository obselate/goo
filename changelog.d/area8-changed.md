## Changed

- Remove internal `GOO_VK_DIAGNOSTICS`, `GOO_VK_STARTUP_REPORT`, `GOO_FRAME_PROFILE`, and `GOO_PROFILE_START` environment variable reads from `Goo` in favor of `VulkanDrivers.StartupReportPath` and direct diagnostic and profiler APIs.

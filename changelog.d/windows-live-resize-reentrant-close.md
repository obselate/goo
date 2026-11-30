### Fixed

- Deferred native window close teardown while live-resize or drag-tracking callbacks are active on the native stack and restricted Windows `WM_SIZE` live-resize servicing to active SDL event pumping.

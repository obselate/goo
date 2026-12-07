## Fixed

- Honor `Theme.Scope` mode-change transitions when invalidating subtree theme variants and skip theme-variant walks on unthemed windows.
- Fix `NativeAccessibilityTree` scrollbar range property naming, pin managed arrays with `fixed` pointers in `NativeAccessibilityText`, and remove a duplicate `Select` action branch.
- Guard `objc_msgSend_stret` on x64 macOS in `MacMenuBridge`, fix `NOTIFYICONDATAW` `Guid` alignment and recycle tray icon IDs in `WindowsTrayBackend`, and dispose the `Process` handle in `Diagnostics.Endpoint`.
- Register the SDL import resolver for `Goo.Audio` and replace the C-variadic `ca_context_play` P/Invoke with `ca_proplist` APIs on Linux.
- Consolidate desktop behavior test suites into domain-named files and remove dead Vulkan, layout, input, diagnostics, printing, and test-harness scaffolding.

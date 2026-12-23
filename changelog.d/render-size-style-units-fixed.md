## Fixed

- Draw `Portal` content and scrims in `goo render` and `OffscreenRenderSession` images. They were missing.
- Render at the declared window size when `goo render` has no `--size`. It crashed with `ArgumentOutOfRangeException`.
- Reject percentages and viewport units in `FontSize`, and percentages, `Em`, `Rem`, and viewport units in the single-corner border radii. They were accepted since 0.33.0 and text could disappear.
- Exit `goo` with code 1 when an operation fails. Code 2 now means invalid arguments only. JSON errors name the failure, for example `target-not-found`, instead of `invalid-argument`.
- Answer `goo_context` for a repository checkout on Windows. The MCP server waited 25 seconds and then failed.

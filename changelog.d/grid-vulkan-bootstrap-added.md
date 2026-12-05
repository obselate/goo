## Added

- Add variadic `Grid(columns ...GridTrack)` constructor, `Grid.AutoFill(minColumnWidth, track)` and `Grid.AutoFit(minColumnWidth, track)` responsive repeat factories, `GridTrack.Repeat(count, tracks ...GridTrack)`, `Overlay.Center`, and `Dock.Place(child, edge)`.
- Implement `IEquatable[T]` with `==`, `!=`, and `GetHashCode()` on `Grid`, `Overlay`, and `Dock` so equal rebuilt layout algorithms retain `CustomLayout` state.
- Add `OffscreenRenderSession.RenderingDevice` to expose active graphics device info for offscreen sessions matching `Window.RenderingDevice`.

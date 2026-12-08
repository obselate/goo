## Changed

- Consolidated all shipped assemblies into five namespaces (`Goo`, `Goo.Embedding`, `Goo.Audio`, `Goo.Android`, `Goo.Wasm`) with zero exported `<Program>` types and closed `Blob`, `Element`, and `Gradient` hierarchies.
- Compacted `Color` to 4 bytes (`uint8` channels), `Length` to 8 bytes with `Length.Px`/`Percent`/`Em`/`Rem`/`Vw`/`Vh` factories, and `KeyModifiers` to a 1-byte bitmask with `HasAlt`/`HasShift`/`HasCtrl`/`HasSuper`/`HasPrimary`.
- Made `Cell.Build`, `Rebuild`, `Animate`, `After`, `Every`, and `Post` protected, unified `Cell[T]` around `Props` and `PropsChanged`, and standardized `Cell.Mount(props, key)` parameter order.
- Replaced shadow-DOM `Scrollbar` blobs with direct geometry, color, and visibility properties on `Scrollbar`.
- Unified `ContentFit` (replacing `ImageFit`), `Transform` (replacing `PanelTransform`), `PortalPlacement` (replacing `Placement`), `FontSource.FromPath`/`FromMemory`, `SoundSource.FromWav(ReadOnlySpan[uint8])`, and `Window.CaptureAsync`.
- Converted `TextEntry` to uncontrolled-by-default (`DefaultValue` when `Value == nil`), made dispatched input events read-only, and enforced pre-open init guards on `Window`.
- Migrated `Goo.DevTools` to internal `Goo`-core controls without `Goo.Widgets` dependencies.

## Added

- Add `PaintSlot[T]`, static `PaintSlot` descriptors, `Style.BindPaint[T]`, `Blob.WithPaint[T]`, and `MotionConverters.For[T]` for generic zero-rebuild paint animations.
- Add `IEquatable[T]` and `==`/`!=` operators on `Length`, `Edges`, and `Edges[T]`.
- Add `Edges.Horizontal`, `Edges.Vertical`, `Edges[T].Horizontal`, and `Edges[T].Vertical` axis helpers.
- Add keyless positional `Cell.Mount` overloads for factory, input, and input plus factory mounts, plus inline functional `Cell.Mount(input, build)` and `Cell.Mount(key, input, build)` overloads.
- Add `Cell.Set[T](ref field, value)` for zero-wrapper local component state updates with equality cutoff.
- Add `Observable` base class with lazy per-property `@CallerMemberName` tracking (`Track`, `TrackMember`, `Set`, `Notify`) for shared domain stores.
- Add `Context[T](defaultValue)` constructor and tracked reactive `Context[T].TryRead(out value)`.
- Add `State[T].Update((T) -> T)`, `Color.Hex(uint32)`, and `Color.Lerp(from, to, t)`.
- Make `Portal.Children` public with both getter and setter matching `Container.Children`.

## Changed

- Replace the concrete-typed `Cell.Animate` and `Cell.AnimateValue` overloads with three generic overloads (`Animate[T]`, `AnimateValue[T]`, and `AnimateValue[T]` with `onChange`) backed by `MotionConverters.For[T]`.
- Switch `Cell` to explicit rebuild triggers only (`State[T]`, `Observable`, `Context[T]`, unequal `Cell[TInput]` input, `Animate` ticks, `Rebuild()`, or `Cell.Set`), eliminating automatic post-callback rebuilds, field reflection heuristics, and untracked-read fallback traps.
- Store `State[T]`'s primary reader inline without allocating a subscriber list until a second reader attaches, and compact `StyleEntries` (inline-2 plus flat spill array), `Node` lazy children and style bitfields, `BlobInteractionData`, `AnimHandle[T]`, two-ended keyed diffing, and backwards-cascade pseudo-state delta resolution.

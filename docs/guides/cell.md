# Cell

## Build props cells

Derive props-driven components from `Cell[TProps]` (`open class X : Cell[Props]` across assemblies) and override `protected override func Build() Blob`. Read the current props snapshot through `protected Props`. Equality via `EqualityComparer[TProps].Default` decides whether a child rebuilds (customize with `protected override func ShouldRebuild(previous TProps, next TProps) bool`). Derive props-dependent state in `protected override func PropsChanged(previous TProps)`, which runs before `Build`.

## Rebuild a cell and handle callbacks

Keep local state in ordinary fields on the `Cell`. `Callback` and `Callback[T]` wrap `Action` and `Func[Task]` handlers, capture the declaring `Cell` owner, and automatically rebuild that owning `Cell` after synchronous completion or at `await` and completion of an async task.

- Call `SkipRebuild()` inside a callback when you intentionally did not mutate local UI state (for example when forwarding a parent `Props` `Callback`).
- A child rendering a parent's `Callback` automatically rebuilds the parent `Cell` that created it without any manual forwarding helper.
- Use `Callback.Bind(this, item.Id, (self, id) -> self.Select(id))` (and `Callback[T].Bind`) in loops and virtual rows to avoid per-item closure allocations.
- High-rate pointer and wheel delegates (`OnPointerMove`, `OnPointerDrag`, `OnPointerEnter`, `OnPointerLeave`, `OnWheel`) do not auto-rebuild. Call `Rebuild()` explicitly when they mutate plain Cell fields.
- For shared cross-cell reactive state, subclass `Observable` (`Track(ref field)`, `Track(list)`, `Track(dictionary)`, `Set(ref field, value)`, `Notify(collection)`, `Post(mutation)`). Goo automatically subscribes every `Cell` or `Cell.Scope` that reads a tracked member during `Build` and rebuilds only those readers when it changes.
- Call `Rebuild()` explicitly only when mutating plain Cell fields outside auto-rebuilding Goo callbacks, timers, or posts. Calling `Rebuild()` during `Build` throws.

## Mount cells and inline scopes

Mount a parameterless `Cell` with `Cell.Mount[Counter]()`, or pass an optional trailing `key` when siblings can be inserted, removed, or reordered:

```gsharp
Cell.Mount[Counter]("counter")
```

To mount a `Cell` with constructor dependencies, pass a factory and optional trailing `key`:

```gsharp
Cell.Mount[Counter](() -> Counter(store), "counter")
```

To mount a props-driven `Cell[TProps]`, pass `props` first and the optional `key` last:

```gsharp
Cell.Mount[PageProps, Page](props, "page")
Cell.Mount[PageProps, Page](props, () -> Page(service), "page")
```

For a small isolated reactive subtree without defining a full `Cell` class, use `Cell.Scope(() -> ...)` or `Cell.Scope(value, v -> ...)`.

A mounted `Cell` is retained by declared `TCell` and sibling key. Factories run only for a new mount. Rebuilding the parent, replacing the delegate, or changing captured values does not recreate the `Cell`. Change the key for a new instance. Goo owns and disposes the `Cell` on removal. Each factory invocation must return a fresh, unmounted, undisposed instance.

See the [C#](../csharp.md), [F#](../fsharp.md), [Visual Basic](../visual-basic.md), and [PowerShell](../powershell.md) guides for language-specific syntax.

## Own work, async tasks, and error boundaries

`Host` is the owning `Window` (and `Window.Current` returns the ambient window during `Build` and UI callbacks). `Host` is valid from window binding, before the first `PropsChanged` or `Build`, until `Unmounting` returns.

Override `Mounted()` for work that needs mounted handles and the first layout. It runs once before paint. Override `Unmounting()` for cleanup before elements are removed. `Lifetime` is cancelled after that hook returns, then Goo calls `IDisposable.Dispose` when implemented.

Use `Post(action)` from any thread to update the `Cell` on its UI thread. Use `After(delayMs, action)` or `Every(intervalMs, action)` (or their `TimeSpan` overloads) on the UI thread for owned timers. Pending actions and timers stop at unmount or close. Scheduling with `Post`, `After`, `Every`, `Run`, `RunBackground`, or `Animate` during `Build` throws.

Start Cell-bound cancellable async work with `Run(async token -> { ... }, latest: "load")` or off-thread CPU work with `RunBackground(token -> { ... }, latest: "parse")`. You can also pass `Lifetime` or `Latest("load")` to custom async operations.

Override `protected override func OnError(error Exception, source Cell) Blob?` to turn any `Cell` into an error boundary. Uncaught exceptions from `Build`, `Callback`, `Run`, and `RunBackground` bubble to the nearest ancestor `OnError`. Return a fallback `Blob` tree and call `Retry()` to clear the error and rebuild the subtree.

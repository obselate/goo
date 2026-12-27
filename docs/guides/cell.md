# Cell and View

## Stateless `View` and props-driven `Cell[TProps]`

Subclass `View` for stateless declarative components that drop directly into `Children`. Override `protected override func Build() Blob` and optional `ShouldRebuild(previous View) bool` (defaults to `!Equals(previous)`).

Derive stateful props-driven components from `Cell[TProps]` (`open class X : Cell[Props]` across assemblies) and override `protected override func Build() Blob`. Read the current props snapshot through `protected Props`. Equality via `EqualityComparer[TProps].Default` decides whether a child rebuilds (customize with `protected override func ShouldRebuild(previous TProps, next TProps) bool`). Derive props-dependent state in `protected override func PropsChanged(previous TProps)`, which runs before `Build`.

## Rebuild a cell and handle callbacks

Keep local state in ordinary fields on the `Cell`. UI element delegates use standard `Action`, `Action[T]`, `Func[Task]`, and `Func[KeyEvent, bool]` types and automatically rebuild the owning `Cell` after synchronous completion (or at first `await` and completion for `OnClickAsync` / `Button(Func[Task])` / `TextSpan.OnClickAsync`).

- Every callback rebuilds the `Cell` that wrote it: element callbacks, `Mounted`, timers, posts, `RunBackground`, `Window.Closing`, navigation handlers, and the events of windows, input, popups, tray icons, documents, animations and `Application`.
- Callbacks that can run on every frame do not rebuild: `MetricsChanged`, `FramePresented`, and `onChange` of `Animate`. Questions that Goo can ask at any time do not rebuild either: `DropTarget.Query`, `CanGoBack`, and `CanGoForward`.
- Call `SkipRebuild()` inside a callback when you intentionally did not mutate local UI state. In an async callback it covers the rest of the callback.
- `Build` follows what it reads: a `Cell` rebuilds when a property of a `Window`, `WindowInput`, `PopupWindow` or `ElementHandle` that it read changes. `PointerPosition` and `PointerButtons` are snapshots.
- Inside a `Cell[TProps]` child, invoke upward `Props` callbacks through `Dispatch(Props.OnChange, value)` (0, 1, or 2 arguments) or `DispatchAsync(Props.OnSaveAsync, value)` (0 or 1 argument). Goo invokes the callback under the mounting owner's callback scope so plain parent fields auto-rebuild and async faults route to the parent's `OnError` across all supported .NET languages and NativeAOT.
- For shared cross-cell reactive state, use `State[T]` (`Value`, `Set`, `Update`, `Notify`, `Post`) or bind existing models with `Cell.Observe(vm)` (`INotifyPropertyChanged`) and `Cell.ObserveCollection(items)` (`INotifyCollectionChanged`). Goo automatically subscribes every `Cell`, `View`, or `Cell.Scope` that reads them during `Build` and rebuilds only those readers when they change. Writing `State[T]` during `Build` throws `InvalidOperationException`. Goo ignores change notifications that an observed model raises during `Build`.
- Call `Rebuild()` explicitly only when mutating plain Cell fields in a callback that does not rebuild, or outside Goo callbacks. Calling `Rebuild()` during `Build` throws.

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

A mounted `Cell` is retained by declared `TCell` and sibling key. Factories run only for a new mount. Rebuilding the parent, replacing the delegate, or changing captured values does not recreate the `Cell`. Change the key for a new instance. A factory that creates a subclass of `TCell` throws without a key. Goo owns and disposes the `Cell` on removal. Each factory invocation must return a fresh, unmounted, undisposed instance.

See the [C#](../csharp.md), [F#](../fsharp.md), [Visual Basic](../visual-basic.md), and [PowerShell](../powershell.md) guides for language-specific syntax.

## Own work, async tasks, and error boundaries

`Host` is the owning `Window`. `Host` is valid on the UI thread from window binding, before the first `PropsChanged` or `Build`, until `Unmounting` returns.

Override `Mounted()` for work that needs mounted handles and the first layout. It runs once before paint. Override `Unmounting()` for cleanup before elements are removed. `Lifetime` is cancelled after that hook returns, then Goo calls `IDisposable.Dispose` when implemented.

Use `Post(action)` from any thread to update the `Cell` on its UI thread (or `Application.Post` / `Application.InvokeAsync` outside a `Cell`). Use `After(TimeSpan, action)` or `Every(TimeSpan, action)` on the UI thread for owned timers. Pending actions and timers stop at unmount or close. In the constructor of a `Cell`, `Post`, `After`, `Every`, `Run` and `RunBackground` wait for the mount.

`Build` only reads. A call there that starts or changes something throws: these methods, `Animate`, `Rebuild`, `Retry`, `Application.Post`, `Application.InvokeAsync`, `State` writes and posts, `Context.Set` and `Context.Clear`, window timers, and a change of an observed object. Call them in an event, in `Mounted` or in `PropsChanged`.

Start Cell-bound cancellable async work with `Run(async (token CancellationToken) -> { ... }, latest: "load")` or off-thread CPU work with `RunBackground((token CancellationToken) -> { ... }, latest: "parse")`. G# needs the parameter type here. You can also pass `Lifetime` or `Latest("load")` to custom async operations.

Override `protected override func OnError(error Exception, source Cell) Blob?` to turn any `Cell` into an error boundary. Every uncaught exception in the code of a `Cell` goes to its own `OnError`, then to the `Cell`s above it until one returns a `Blob`: exceptions of `Build`, of every callback, event and timer, and of builders such as `Virtual` rows and `Sized`. `OnError` runs once for each exception. Return a fallback `Blob` tree and call `Retry()` to clear the error and rebuild the subtree. Return `nil` to pass the exception on.

- An exception that no `Cell` takes leaves `Run`.
- A callback that fails gives the default answer. For example, a key is not handled, a drag does not start and the window stays open.
- An exception of a `Cell` inside the fallback goes to the next `Cell` above.
- `Application.InvokeAsync` keeps its exception in the `Task`. An image that fails to load goes to `Image.OnLoadFailed`. A cancelled task is not an error.

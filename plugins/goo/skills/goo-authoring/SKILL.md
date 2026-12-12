---
name: goo-authoring
description: "Author, inspect, and verify standalone Goo .NET GUI apps for desktop, Android, and WebAssembly. Mandatory: read references/best-practices.md before app work. Not for s&box Goo or SharpTUI."
---

# Goo authoring

Use `goo` MCP tools to look up APIs and inspect the app.

## Source and API

Call `goo_context` once. Check preflight before runtime work and follow its actions. Compiler diagnostics and the selected checkout take precedence over bundled guides.

Use a focused natural-language or symbol `goo_search`, then `goo_read` the result's `path` and `section_id`. Results are ranked, not exact matches. Reads return the smallest heading or XML member with parent context. If `complete=false`, follow `continuation` with the same path and source arguments. Use `count` only for an explicit line range.

Pass `project` to search and read extension APIs from that project's restored packages. Without a project, the tools use the newest cached package. Missing packages are reported as unavailable.

Docs use XML notation such as `Cell<T>` and `System.Action{T}`. Write `Cell<T>` and `Action<T>` in C#, or `Cell[T]` and `Action[T]` in G#.

For language-specific guides, see [C#](https://github.com/obselate/goo/blob/main/docs/csharp.md), [F#](https://github.com/obselate/goo/blob/main/docs/fsharp.md), [G#](https://github.com/obselate/goo/blob/main/docs/gsharp.md), [Visual Basic](https://github.com/obselate/goo/blob/main/docs/visual-basic.md), and [PowerShell](https://github.com/obselate/goo/blob/main/docs/powershell.md). For porting existing apps from 0.32.13 to 0.33.0, follow the [0.32.13 to 0.33.0 migration guide](https://github.com/obselate/goo/blob/main/docs/migration-0.33.md).

## Create and edit

For a new desktop or WebAssembly app, write the files returned by `goo_starter` (pass `target: "wasm"` for WebAssembly, or use `dotnet new goo-wasm` / `dotnet new goo-android`) and run its `build` command. Run available `lint`. If unavailable, state that lint is skipped. Keep existing apps' SDK and package choices.

Read [app best practices](references/best-practices.md) before writing or reviewing app code. Use repository conventions for framework and tooling work.

Goo is a retained UI framework:

- Build Blobs in `protected override func Build() Blob`. Blobs, `Style`, `Scrollbar`, `AnimatedStyle`, and `TextSpan.Style` freeze when Goo receives them. Later changes throw. Returning the same Blob does not refresh it.
- Write components as values (`Name{...}`) with an implicit conversion calling `Cell.Mount[Props, NameCell](props, props.Key)`, or mount directly with trailing optional `key`: `Cell.Mount[MyCell](key)`, `Cell.Mount[MyCell](() -> MyCell(dep), key)`, `Cell.Mount[Props, MyCell](props, key)`. Use `Cell.Scope(() -> ...)` for inline reactive subtrees. Write `Row{ Gap: 8, a, b }` for properties and children, or `Row(){ a, b }` for children only.
- Keep local Cell state in plain fields (`private var count int32`). `Callback` and `Callback[T]` handlers (`OnClick`, `OnChange`, `OnSubmit`, `OnDismiss`), `OnKeyDown` returning `true`, `Post`, `After`, `Every`, and `Run` automatically rebuild the owning `Cell` (call `SkipRebuild()` to suppress). Keep shared cross-cell state in `Observable` subclasses (`Track`, `Set`, `Notify`, `Post`). Call `Rebuild()` only for plain fields mutated outside auto-rebuilding Goo callbacks.
- Write async `Callback` handlers as `async func Name() Task` (`Func[Task]` or `Func[T, Task]`), or start cancellable work with `Run(token -> ..., latest: "name")` and `RunBackground(token -> ..., latest: "name")`. Continuations return to the UI thread, trigger rebuilds at `await` and completion, and route uncaught faults to `protected override func OnError(error Exception, source Cell) Blob?` (recover with `Retry()`).
- Use keys for siblings that can move. Keyed and unkeyed siblings can mix. Unkeyed identity uses the absolute sibling index and never matches a key. Inside `Virtual`, each `VirtualItem.Content.Key` must be `nil` or match `VirtualItem.Key`.
- For props-driven Cells, derive from `Cell[TProps]` (`open class X : Cell[Props]` across assemblies), read `Props` in `protected override func Build() Blob`, and derive state in `protected override func PropsChanged(previous Props)`.
- Put `BasedOn` before overrides. Later style declarations win. Configure app-wide theming through `Window.Theme` (`Theme : Style`), `Theme.Read()`, and `Theme.Scope`.
- Use `Length.Px`, `Length.Percent`, `Length.Em`, `Length.Rem`, `Length.Vw`, `Length.Vh`, and `Length.FitContent(Length.Px(...))`. Do not mix units with `+` or `-` (no `Length.Calc`, no package-level `Percent(...)`).
- `Button(onClick)` activates on Enter and Space out of the box. Handle shortcuts in `OnKeyDown` (`Func[KeyEvent, bool]?`) with `event.Is(Key.S, KeyModifiers.Primary)` and return `true`.
- In C# 14, derive from `Cell` or `Cell<TProps>`, assign child trees with collection expressions (`Children = [new Text { Content = "Hi" }]`), and assign callbacks with explicit delegate casts (`OnClick = (Action)(() => count++)`). Reference optional `Goo.Widgets` and `Goo.Themes` NuGet packages when an app needs prebuilt controls or themes.
- Avoid invented convenience APIs and s&box GooPanel patterns.
- Check [platform preflight](https://github.com/obselate/goo/blob/main/docs/platform-preflight.md) for runtime requirements.

## Run, inspect, iterate

For desktop apps, run `goo dev --project App.gsproj` (or `goo dev --project App.csproj` / `dotnet build`) in a managed terminal session. It enables diagnostics and hot reload. For Android, follow the [Android guide](https://github.com/obselate/goo/blob/main/docs/android.md). For WebAssembly, follow the [WebAssembly guide](https://github.com/obselate/goo/blob/main/docs/wasm.md).

Use `goo render App.gsproj --list` (or `App.csproj`) to find scenes, then `goo render App.gsproj --scene NAME --out frame.png` for a display-free image (add `--settle` when a scene needs multi-pass layout, virtualization, or posted work to converge). Repeat with `--theme dark` and `--scale 2`, then view each PNG.

Use `goo_list` for live processes and windows. Use bounded compact `goo_snapshot` queries and `goo_capture` for images. Keep the process alive while inspecting.

Call `goo_capabilities` before inspection or temporary style work.

For requested UI automation, launch with `goo dev --input --project App.gsproj`. Finish gestures with matching releases or `pointer.cancel`. Follow input with a snapshot and capture. Do not restart an existing app to enable input unless requested.

Test the visible interactions, resize, focus and state changes. A build or handshake alone does not verify UI. Close only task-owned app processes.

Read [watch modes and limits](references/watch.md) for supported edits.

If MCP is unavailable, read the [docs](https://github.com/obselate/goo/blob/main/docs/README.md) and run `goo --help`. Do not add a manual MCP command.

# Goo app best practices

These app rules override threading, structure and list code in older samples.

## Rules

| # | Rule |
| --- | --- |
| 1 | Never block the UI thread, including handlers, timers, posted actions and `Build`. No synchronous I/O, waits or sleeps. |
| 2 | Use `Cell.Run`, `Cell.RunBackground`, `go` and `scope`, not `Task.Run`, `Thread`, `ThreadPool` or `ContinueWith`. See Threads. |
| 3 | Separate models, views and controllers. See App structure. |
| 4 | Put I/O, parsing and heavy compute in services called from `RunBackground` or `go` children. |
| 5 | Reuse a component for every repeated visual pattern. Core apps compose `Button`, `TextEntry`, `TextEditor`, `Portal`, `Virtual`, `Shape`, and `Svg`. Apps that depend on a compatible `Goo.Widgets` release should reuse its controls. |
| 6 | Use `Theme : Style` (`Window.Theme`, `Theme.Read()`, `Theme.Scope`, `Theme.Classes`, `Dark` and `HighContrast` variants) for colors, fonts, radii and spacing. No literals in views. |
| 7 | Change Cell state only on the UI thread. Use `Cell.Post`, `State.Post`, or `Application.Post` for background results. |
| 8 | Pass `Lifetime` or `Latest(name)` (or use `Run(..., latest: "name")`) for cancellable work. Goo cancels it at unmount or window close. |
| 9 | After an `await`, return when the `Latest(name)` token is cancelled. Do not keep a request counter. |
| 10 | Virtualize large or unbounded data lists. Measure worst-case mounts and frame cost for small bounded lists. |
| 11 | Do not sort, filter, group, parse or format whole collections in `Build`. See Rebuild and Build cost. |
| 12 | Split views into Cells or `Cell.Scope` for independent regions. Coalesce high-rate data. |
| 13 | Avoid unnecessary idle frames. See Verify. |
| 14 | Measure the heaviest interaction. Frame `p99` must stay below budget. |
| 15 | Use standard text controls and built-in editing keys. See Keyboard and text input. |
| 16 | Center text or an icon alone in a control. Give buttons, pills, chips and tags equal left and right padding and equal top and bottom padding. Controls with extra elements may differ when it is deliberate. |
| 17 | Keep nested rounded corners concentric. A rounded child inset from a rounded parent has radius equal to the parent radius minus the inset, with equal insets on both sides of that corner. Derive both from theme values (`Outer = Inner + Inset`). Square the child when the result is 0 or less. |

## App structure

| Folder | Contents | Rules |
| --- | --- | --- |
| `Models/` | Domain data, `State[T]` or `INotifyPropertyChanged` stores, and logic. View props as `data struct` types. | Pure domain types keep no UI rendering code and no I/O. Models can be tested without a window. |
| `Views/` | One `Cell` or `View` for each screen or region. | `Build` reads `Props`, `State[T]`, `Cell.Observe(vm)`, and Cell fields and returns a Blob. Handlers call model or service methods. No domain logic and no I/O. |
| `Components/` | Reusable `View` and `Cell[TProps]` components, and the app `Theme`. | Data comes in through `Props` or constructor parameters. Route upward `Props` callbacks with `Dispatch` / `DispatchAsync`. Components hold no app state. |
| `Services/` | File, network, process, platform and persistence access, and heavy compute. | Called from `RunBackground` or `go` children. A service returns results and never touches a Cell. |
| `Program.gs` | Window setup, `Window.Theme` and the root Cell. | No view code. |

- When a screen has many state transitions, put them in a model class backed by `State[T]` or `INotifyPropertyChanged` with methods, for example `SearchModel.Apply(query)`. The Cell then only connects input to model calls.
- A form model owns one `CanSubmit` value. The submit button `Disabled` state and the Enter (`OnSubmit`) handler of every field read only that value. Do not write the submit condition twice.
- Pass a child view only the model values it shows, as a `data struct` `Props` value. Goo then rebuilds the child only when those values change.
- Before you write a component, check existing controls in `Components/` (and `Goo.Widgets` if referenced). Change an existing component when it is close. Do not copy it.

## Threads

| Runs on the UI thread | No UI-thread guarantee |
| --- | --- |
| `Build`, input handlers, layout, render | `go f()`, `go { ... }`, `RunBackground` |
| Cell, `State` and `Application.Post` actions, continuations awaited in `OnClickAsync` and `Run` | Work started outside Goo callbacks |
| Cell and window `After` and `Every` callbacks | G# `after(d)` and `tick(d)` |
| `Anim.Completed` callbacks | |

- Frame budget is `1000 / refresh rate` ms: 16.7 ms at 60 Hz, 6.9 ms at 144 Hz. All UI-thread work in a frame shares it.
- In `OnClickAsync` (`Func[Task]`) or `Run(token -> ..., latest: "name")`, code after `await` runs on the UI thread. A `go` child or `RunBackground` worker has no UI thread. Use `Cell.Post`, `State.Post`, `Application.Post`, or `Application.InvokeAsync` from there.
- Pass `Lifetime` or `Latest(name)` to cancellable work. At unmount or window close, Goo cancels the token. `finally` and `using` still run. Do not touch UI state after cancellation.
- Check the bool returned by `Application.Post` or `Cell.Post` when work must not be lost and handle rejection. Queue acceptance does not guarantee execution if teardown starts later. `Cell.Post` returns false when the Cell is not mounted.
- `Rebuild()` does not switch threads. It throws if called during `Build`.
- `scope` waits for its children at its end. Normal exit does not cancel them. Pass a token.
- A function that contains `scope` becomes suspending. A call from a synchronous boundary blocks and reports `GS0558`. Never join child work in a UI callback.
- An unhandled exception in a free `go` child stops the process. A child inside `scope` reports its failure through the scope. Uncaught exceptions in `Build`, `OnClickAsync`, `DispatchAsync`, `Run`, and `RunBackground` route to the nearest ancestor `Cell.OnError(error, source)`.

## Background work

```gsharp
class SearchView : Cell {
    private let catalog Catalog
    private var rows IReadOnlyList[Item] = []Item{}
    private var status string = ""

    init(catalog Catalog) {
        this.catalog = catalog
    }

    private func StartSearch(query string) {
        status = "Searching"
        Run(async token -> {
            let found = await catalog.SearchAsync(query, token)
            if token.IsCancellationRequested {
                return
            }
            rows = found
            status = ""
        }, latest: "search")
    }

    protected override func OnError(error Exception, source Cell) Blob? -> Column{
        Gap: 8,
        Text(error.Message),
        Button(() -> Retry()){ Text("Retry") },
    }

    protected override func Build() Blob -> Column{
        Height: Length.Percent(100),
        Button(() -> StartSearch("goo")){ Text("Search") },
        Text(status),
        Container{ Flex: 1, Virtual(SearchSource(rows)) },
    }
}
```

- `Catalog`, `Item`, and `SearchSource` are app types. `SearchAsync` returns sorted items and does its work off the UI thread. Import `Goo`, `System`, `System.Collections.Generic`, and `System.Threading.Tasks`.
- Start with `Application.Run(SearchView(catalog), "Search")` or `Application.Run(Window{ Title: "Search", Root: SearchView(catalog) })`.
- Goo cancels `Lifetime` and drops Cell timers and posts when the Cell leaves the tree. Implement `IDisposable` only for resources the Cell owns.
- All owned UI element delegates (`OnClick`, `OnClickAsync`, `OnPointer*`, `OnWheel`, `OnFocus`, `OnBlur`, `OnChange`, `OnSubmit`, `OnDismiss`, `OnKeyDown`/`OnKeyUp` returning `true`), `Cell.Post`, `Cell.After`, `Cell.Every`, and `Cell.Run` automatically rebuild the owning `Cell` (call `SkipRebuild()` when a handler does not mutate local UI state). Inside `Cell[TProps]`, invoke upward `Props` callbacks through `Dispatch` / `DispatchAsync` so the mounting owner auto-rebuilds. `State[T]` and `Cell.Observe` / `Cell.ObserveCollection` mutations rebuild subscribed readers. Call `Rebuild()` only for plain fields changed outside auto-rebuilding Goo callbacks.
- Start `scope` only inside a `go` child or `RunBackground`, never in a UI handler.
- Start one child per batch, about `Environment.ProcessorCount` batches for CPU work.

| Do not write | Write |
| --- | --- |
| `Thread.Sleep(ms)` in UI code | `After(TimeSpan.FromMilliseconds(ms), action)` or `window.After(TimeSpan.FromMilliseconds(ms), action)` |
| `System.Threading.Timer` or `tick(d)` that touches Cells | `Every(TimeSpan.FromMilliseconds(ms), action)` |

## Rebuild and Build cost

- `Build` runs on every rebuild. Treat it as the hot path.
- Keep local state in plain fields on the `Cell`. Rely on UI callback auto-rebuild, and call `SkipRebuild()` inside a handler that does not change local UI state.
- Keep shared cross-cell state in `State[T]` (`Value`, `Set`, `Update`, `Notify`, `Post`) or bind existing `INotifyPropertyChanged` / `INotifyCollectionChanged` models with `Cell.Observe(vm)` and `Cell.ObserveCollection(items)`. Only `Cell`s, `View`s, and `Cell.Scope` blocks that read a tracked source during `Build` rebuild when it changes.
- A `Cell[TProps]` child reads `Props` inside `protected override func Build() Blob` and rebuilds when `Props` differs by `EqualityComparer[TProps].Default` (or custom `ShouldRebuild(previous, next)`). Derive state in `protected override func PropsChanged(previous TProps)`.
- Read `Host.State`, `Host.IsFocused`, `Host.Size`, `Host.Metrics`, `Host.UiScale`, `Host.Preferences`, `Theme.Read()`, and `Context[T].Read()` / `ReadOrDefault(fallback)` in `Build`. Goo tracks those reads automatically. Do not add manual listeners for them.
- Writing `State[T]` or `Context` state, mutating observed models, or calling `Rebuild`, `Post`, `After`, `Every`, `Run`, or `Animate` during `Build` throws `InvalidOperationException`. Pass immutable collections in `Props`, or update `State[T]` / `ObservableCollection[T]` outside `Build`. Tracked reads inside `View`, `Cell.Scope`, and `Virtual` callbacks also subscribe their owner.
- A Blob, `Style`, `Scrollbar`, `AnimatedStyle`, and `TextSpan.Style` freeze when Goo receives them. Finish changes before returning the tree. Later changes throw. Returning the same Blob does not refresh it.
- Mount each independent region as its own `Cell`, `View`, or `Cell.Scope`. A change rebuilds only that scope.
- Compute sorted, filtered or grouped data when the source changes. Store it in a field or `State[T]`. Compute large results off the UI thread.
- Keep row builders small and avoid per-frame sorting or formatting inside virtual row callbacks.
- For high-rate sources (sockets, progress, logs), store the latest value and apply it at a measured interval that meets the latency and frame budgets. Start at 10 Hz when that is adequate. Dispose the timer when the source is idle.
- Animate paint and transforms without rebuilding `Cell`s: create `let anim = Animate(initial)` outside `Build` and bind `Animated: AnimatedStyle{ Opacity: anim, Translate: offset, ... }` (supports `Opacity`, `BackdropBlur`, `Translate`, `Rotate`, `Scale`, `ScaleX`, `ScaleY`, `BackgroundColor`, `Color`, `BorderColor`, `BorderTopColor`, `BorderRightColor`, `BorderBottomColor`, `BorderLeftColor`, `BorderRadius`, `OutlineColor`, `OutlineWidth`, `OutlineOffset`, `TextStrokeColor`, `TextStrokeWidth`, `Fill`, `Stroke`, `StrokeStart`, `StrokeEnd`, `DashOffset`). Reading `anim.Value` in `Build` rebuilds only the reading `Cell`.
- Stop intervals when their sources are idle and cap continuous shader redraw rates. Preserve useful keyboard focus, caret behavior and active animations. Measure their intentional activity separately from idle work.

## Layout, lengths, vectors and platform features

- `Length` is an 8-byte compact value (`Length.Px`, `Length.Percent`, `Length.Em`, `Length.Rem`, `Length.Vw`, `Length.Vh`, `Length.Vmin`, `Length.Vmax`, `Length.Auto`, `Length.MinContent`, `Length.MaxContent`, `Length.FitContent(Length.Px(n))`). `+` and `-` work only on matching scalar units. Never mix units (no `Em + Px` or `Percent - Rem`). Use flex (`Flex: 1`), padding, margin, or `Grid` tracks instead.
- Use `Edges` constructors and partial helpers (`Edges.Horizontal(v)`, `Edges.Vertical(v)`, `Edges.Only(top: ...)`), `PaddingStart`/`End`, `MarginStart`/`End`, and `BorderRadius` plus explicit per-corner overrides (`BorderTopLeftRadius`, `BorderTopRightRadius`, `BorderBottomLeftRadius`, `BorderBottomRightRadius`).
- Replace removed layout helpers with core elements: use `Container{ Flex: 1 }` instead of `Spacer`, flex/grid `Grid.AutoFit`/`AutoFill` or `ElementHandle.MetricsChanged` instead of `Sized`, and plain loops or collection spreads instead of `Each`.
- `Shape` draws vectors via `Fill: Paint?` (`Paint.CurrentColor`, colors, gradients), `Stroke: Stroke?` (`Stroke.Solid`, `Stroke.Dashed`), `CornerRadius`, `StrokeStart`/`StrokeEnd`, presets (`Shape.Circle()`, `Ring()`, `Arc()`, `Rect()`, `FromPath(...)`), or multi-shape `Shape((Painter p, LayoutSize size) -> ...)`. Setting box `Background*` or `Border*` properties on `Shape` is a compile-time error. Parse `VectorPath.Parse` and `SvgSource.Parse`/`Load` outside `Build` and render SVGs with `Svg(source, ContentFit.Contain)`.
- Use `TextSpan(text, Style{ BackgroundColor: ... })` for inline highlight backgrounds, `TextTrimming.Fade` for overflowing `NoWrap` or `TextMaxLines` text, and `OverflowFade: Edges...` for zero-layer scroll-edge fades.
- For frameless custom titlebars, set `DragsWindow: true` on the drag strip (`Row`, `Column`, or `Container`) and `MaximizesWindow: true` on the maximize `Button`.
- Use `window.NativeHandle` (`Goo.Embedding.NativeWindowHandle`) for borrowed platform window handles, `await window.CaptureAsync()` (`WindowCapture.SavePng` / `ToImageSource`) for live captures, and `OffscreenRenderSession.Create()` (`RenderAsync` auto-drives standalone sessions, `settle: true` converges multi-pass layout and virtualization) for headless captures.
- Desktop and Android apps automatically fall back to Goo's built-in SIMD CPU software renderer when Vulkan is unavailable (`Application.Renderer = RendererPreference.Automatic`). Observe `Application.GraphicsUnavailable` and check `window.SupportsShaders` before assuming GPU-only custom shaders. Never reference the retired `Goo.SoftwareRenderer` package.

## Keyboard and text input

Core provides editing keys, `Button` keyboard activation, and Tab traversal, including in dialogs. Movement and deletion repeat. Clipboard and history do not.

| Need | Use |
| --- | --- |
| Single-line text | `TextEntry()` (uncontrolled with `DefaultValue` when `Value == nil`) or `TextEntry(value, onChange)` (controlled) |
| Multiline text | `TextEditor(controller)` (set `AcceptsTab: false` when Tab should move focus in forms) |
| Clickable action | `Button(onClick)` (focusable by default with built-in Enter, KeypadEnter, Space, and Escape-cancel handling) |
| Editing, clipboard, undo, Tab traversal | Built into core, including inside dialogs |
| App shortcuts, for example Ctrl+S | `OnKeyDown` (`Func[KeyEvent, bool]?`) with `event.Is(Key.S, KeyModifiers.Primary)` returning `true` |
| Submit on Enter | `OnSubmit` of a single-line field. It reads the form `CanSubmit`. |

- Use `Portal{ FocusScope: FocusScopeOptions(modal: true), Scrim: ..., OnDismiss: ... }` for modal overlays and `PortalPlacement` for anchored popups. Remove the Portal to close it. Inline containers (`Container`, `Row`, `Column`) also accept `FocusScope`.
- Never build a text input from `Text` or a `Container` with `OnKeyDown` or `OnTextInput`. It loses selection, clipboard, undo, IME and screen reader support.
- Key press dispatch order:
  1. Unmodified `Escape` dismisses the topmost `Portal` (when not composing), then `window.Input.KeyPressed` runs (when no modal scope exists).
  2. Focused-leaf `OnKeyDown` runs. Returning `true` marks handled, suppresses text input, stops bubbling, enables key repeat, and rebuilds the owning `Cell`.
  3. Focused-leaf built-in `Button` (`Enter`/`Space`/`Escape`) and text editing (`TextEntry`, `TextEditor`, and `Selectable` `Text`) run unless `PreventDefault()` was called.
  4. Ancestor `OnKeyDown` bubbles up to the `FocusScope` boundary unless `StopPropagation()` was called.
  5. `Tab` / `Shift+Tab` focus traversal runs unless `PreventDefault()` was called.
- Override a field's editing key in the field's own `OnKeyDown` (step 2). Ancestor and root `OnKeyDown` handlers run after built-in editing (step 4) and must skip non-editing navigation keys while `event.TargetEditsText` is true. Use `event.Is(key, modifiers, repeat)` so active IME composition and unintended repeats are skipped.
- Tab and Shift+Tab insert indentation and outdent in an editable multiline `TextEditor` when `AcceptsTab` is true. Set `AcceptsTab: false` or use single-line `TextEntry` to move focus. Enter submits a single-line field and inserts a newline in an editable multiline editor. Escape cancels a drag, then composition, then a single-line edit.
- Keyboard focus moves in tree order through enabled nodes with `TabStop`. There is no `TabIndex`. Order the tree as the user reads it.
- See the [input guide](https://github.com/obselate/goo/blob/main/docs/guides/input.md) for control-specific limits.

## Virtualization

| Data | Use |
| --- | --- |
| Large or unbounded list or 2D surface | `Virtual.List(count, itemExtent, renderItem)` for standard lists, or `Virtual(source)` with a custom `VirtualSource` and `VirtualState` |
| Scrollbar styling | `ScrollbarX` / `ScrollbarY` with `Scrollbar.Default`, `Scrollbar.Always`, `Scrollbar.Gutter`, `Scrollbar.Hidden`, or `Scrollbar{ Thickness: ..., ThumbColor: ..., ReserveSpace: ... }` |
| Scroll-edge fade | `OverflowFade: Edges...` |

`Virtual.Source` and `TextEditor.Controller` must be set. `Virtual{}` and `TextEditor{}` compile but throw `InvalidOperationException` at mount.

- Use a plain `for` loop for small author-time fixed sets or measured small bounded data sets. Virtualize large or unbounded data lists.
- Every `VirtualItem.Key` must be nonempty and unique per `Realize`, `VirtualItem.Index` and `VirtualOutput.ItemCount` must be non-negative, and `VirtualItem.Content.Key` must be `nil` or match `VirtualItem.Key` (a different non-null `Content.Key` throws `InvalidOperationException`).
- The key is a stable domain ID. Never use the list index.
- Give the virtual element a bounded height: `FlexGrow` in a sized parent, or a fixed `Height`.
- Do not put a virtual element inside a container that scrolls as a whole.
- Off-screen rows unmount. Keep row state (expanded, selected, edits) in the owner, keyed by ID.
- Cap logs and history. Update virtual state incrementally rather than rebuilding every row from scratch.
- See the [layout guide](https://github.com/obselate/goo/blob/main/docs/guides/layout.md) and [tree guide](https://github.com/obselate/goo/blob/main/docs/guides/tree.md) for placement limits and scroll methods.

## Verify

```sh
goo dev --inspector --project App.gsproj
```

- Run GUI apps only in a private headless or nested compositor. In a Goo checkout, prefix the command with `.github/scripts/with-headless-wayland.sh`.
- Load real-size data, for example 100,000 rows. Scroll the largest list, type in search, start a load. Frame `p99` stays below budget. Virtual row mount counts stay flat while you scroll.
- Record a 10 s idle trace without input, caret, animation or changing content. Rebuild, layout, render and present stay at zero. Measure intentional activity separately.
- Open the Profiler tab in DevTools (`--inspector`), select Record, run the workload, select Stop (or use `profiler.start`/`profiler.read`/`profiler.stop` over the diagnostics protocol). Check `layerReasons` in `goo_snapshot` or Inspector for unexpected offscreen layer promotions.
- A high `build` phase means expensive Cell builds. A high `reconcile` phase can also come from style resolution or diff work. Check `build`, `style_resolve` and `diff` before you change the rebuild scope.
- Verify affected editing, submit and focus interactions. Carry unchanged host and control results forward. Rerun full editing checks when editing, focus or dialog routing changes: Type, Backspace, Delete, arrows, PageUp/PageDown, Home/End, Ctrl+Home/End, Ctrl+Left/Right, Ctrl+Backspace/Delete, Shift+movement, Ctrl+A/C/X/V/Z, Ctrl+Shift+Z, Ctrl+Y, Enter, KeypadEnter, Escape, Tab and Shift+Tab. Check IME, read-only, password and text direction. On macOS use Command for primary shortcuts and Option for word movement and deletion.

Search for possible violations or removed 0.33.x APIs before review:

```sh
rg -n --glob '*.gs' 'Task\.Run|Thread\(|ThreadPool|ContinueWith|GetAwaiter\(\)\.GetResult|\.Wait\(\)|Thread\.Sleep|System\.Threading\.Timer'
rg -n --glob '**/Views/**/*.gs' 'Color\.(Rgb|Parse)|"#[0-9a-fA-F]{6}|File\.|Directory\.|HttpClient|Process\.Start'
rg -n --glob '*.gs' '\bObservable\b|\bCallback\b|AnimateValue|Length\.Calc|InputChanged|InvokeInputCallback|KeyBindings?|ScrollbarParts|Goo\.SoftwareRenderer|Goo\.Svg|Goo\.Images|ImageFit|PanelTransform|PathBuilder|\bSpacer\b|\bSized\b|\bEach\b'
rg -n --glob '*.gs' 'ConfigureApplication|SetTimeout|SetInterval|Window\.Current|NativeFileDropEnabled|Virtual\{\s*\}|TextEditor\{\s*\}'
rg -n --glob '*.gs' 'Rebuild\(\)|CancellationTokenSource|\.Build\(\)|Cell\.Mount'
```

Matches are leads for semantic review, not automatic defects. Keep deliberate field overrides.

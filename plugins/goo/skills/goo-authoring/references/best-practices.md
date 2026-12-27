# Goo app best practices

These app rules override threading, structure, and list code in older samples. Code is G# unless marked. The rules apply to every .NET language, except `go` and `scope`, which only G# has.

[Rules](#rules) · [App structure](#app-structure) · [State and rebuilds](#state-and-rebuilds) · [Threads and async work](#threads-and-async-work) · [Layout and drawing](#layout-and-drawing) · [Animation](#animation) · [Windows and platforms](#windows-and-platforms) · [Keyboard, focus, and text input](#keyboard-focus-and-text-input) · [Virtualization](#virtualization) · [Verify](#verify) · [Search for violations](#search-for-violations)

## Rules

| # | Rule |
| --- | --- |
| 1 | Never block the UI thread, including handlers, timers, posted actions and `Build`. No synchronous I/O, waits or sleeps. |
| 2 | Use `Cell.Run`, `Cell.RunBackground`, `go`, and `scope`, not `Task.Run`, `Thread`, `ThreadPool`, or `ContinueWith`. See [Threads](#threads-and-async-work). |
| 3 | Separate models, views, and services. See [App structure](#app-structure). |
| 4 | Put I/O, parsing and heavy compute in services called from `RunBackground` or `go` children. |
| 5 | Reuse a component for every repeated visual pattern. Core apps compose `Button`, `TextEntry`, `TextEditor`, `Portal`, `Virtual`, `Shape`, and `Svg`. Apps that depend on a compatible `Goo.Widgets` release should reuse its controls. |
| 6 | Use a `Theme` for colors, fonts, radii, and spacing, with `Dark` and `HighContrast` variants. No literals in views. |
| 7 | Change Cell state only on the UI thread. Use `Cell.Post`, `State.Post`, or `Application.Post` for background results. |
| 8 | Give cancellable work a token that ends with the Cell. `Run` and `RunBackground` pass one. |
| 9 | After an `await`, return when the token is cancelled. Do not keep a request counter. |
| 10 | Virtualize large or unbounded data lists. Measure worst-case mounts and frame cost for small bounded lists. |
| 11 | Do not sort, filter, group, parse, or format whole collections in `Build`. |
| 12 | Split views into Cells or `Cell.Scope` for independent regions. Coalesce high-rate data. |
| 13 | Avoid unnecessary idle frames. See [Verify](#verify). |
| 14 | Measure the heaviest interaction. Frame `p99` must stay below budget. |
| 15 | Use standard text controls and built-in editing keys. See [Keyboard](#keyboard-focus-and-text-input). |
| 16 | Center text or an icon alone in a control. Give buttons, pills, chips and tags equal left and right padding and equal top and bottom padding. Controls with extra elements may differ when it is deliberate. |
| 17 | Keep nested rounded corners concentric. A rounded child inset from a rounded parent has radius equal to the parent radius minus the inset, with equal insets on both sides of that corner. Derive both from theme values (`Outer = Inner + Inset`). Square the child when the result is 0 or less. |

## App structure

| Folder | Contents | Rules |
| --- | --- | --- |
| `Models/` | Domain data, `State[T]` or `INotifyPropertyChanged` stores, and logic. View props as `data struct` types. | Pure domain types keep no UI rendering code and no I/O. Models can be tested without a window. |
| `Views/` | One `Cell` or `View` for each screen or region. | `Build` reads `Props`, `State[T]`, `Cell.Observe(vm)`, and Cell fields and returns a Blob. Handlers call model or service methods. No domain logic and no I/O. |
| `Components/` | Reusable `View` and `Cell[TProps]` components, and the app `Theme`. | Data comes in through `Props` or constructor parameters. Route upward `Props` callbacks with `Dispatch` or `DispatchAsync`. Components hold no app state. |
| `Services/` | File, network, process, platform and persistence access, and heavy compute. | Called from `RunBackground` or `go` children. A service returns results and never touches a Cell. |
| `Program.gs` | Window setup, `Window.Theme` and the root Cell. | No view code. |

- When a screen has many state transitions, put them in a model class backed by `State[T]` or `INotifyPropertyChanged` with methods, for example `SearchModel.Apply(query)`. The Cell then only connects input to model calls.
- A form model owns one `CanSubmit` value. The submit button `Disabled` state and the Enter (`OnSubmit`) handler of every field read only that value. Do not write the submit condition twice.
- Pass a child view only the model values it shows, as a `data struct` `Props` value. Goo then rebuilds the child only when those values change.
- Before you write a component, check existing controls in `Components/` (and `Goo.Widgets` if referenced). Change an existing component when it is close. Do not copy it.
- A Cell class that another assembly derives from must be `open`, for example `open class X : Cell[Props]`.

## State and rebuilds

`Build` runs on every rebuild. Treat it as the hot path.

| State | Where it lives | What rebuilds |
| --- | --- | --- |
| Local to one Cell | Plain fields on the `Cell` | The Cell, after every callback that it wrote |
| From a parent | `Props` of a `Cell[TProps]` | The child, when `Props` differs by `EqualityComparer[TProps].Default` or by its own `ShouldRebuild(previous, next)` |
| Shared by Cells | `State[T]` (`Value`, `Set`, `Update`, `Notify`, `Post`) | Each `Cell`, `View`, or `Cell.Scope` that read it in `Build` |
| An existing model | `Cell.Observe(vm)` (`INotifyPropertyChanged`), `Cell.ObserveCollection(items)` (`INotifyCollectionChanged`) | Each reader, as above |
| From the window, an element or an ancestor | Properties of `Host`, `Host.Input`, `PopupWindow` and `ElementHandle`, `Theme.Read()`, `Context[T].Read()`, `ReadOrDefault(fallback)` | Each reader. Do not add manual listeners. |

Automatic rebuilds:

- Every callback rebuilds the Cell that wrote it: element handlers, `Mounted`, timers, posts, `RunBackground`, and events of windows, input, popups, tray icons, documents, animations and `Application`.
- These do not rebuild: `MetricsChanged`, `FramePresented`, `onChange` of `Animate`, `DropTarget.Query`, `CanGoBack`, and `CanGoForward`.
- Call `SkipRebuild()` in a callback that does not change local UI state. In an async callback it covers the rest of the callback.
- Call `Rebuild()` only for plain fields that change in a callback that does not rebuild, or outside Goo callbacks. It does not switch threads.
- In a `Cell[TProps]`, call a parent callback with `Dispatch(Props.OnChange, next)` or `DispatchAsync(...)`. A direct call does not rebuild the parent.
- Derive values from props in `protected override func PropsChanged(previous TProps)`. It runs before `Build`.

In `Build`:

- Do not write `State[T]`, or call `Rebuild`, `Post`, `After`, `Every`, `Run`, `RunBackground`, or `Animate`. They throw `InvalidOperationException`. Do not change an observed model either. Goo ignores that notification.
- Reads in `View`, `Cell.Scope`, and `Virtual` callbacks subscribe their owner too.
- Do not sort, filter, or group. Compute the result when the source changes, store it in a field or `State[T]`, and compute large results off the UI thread.
- Parse assets such as `VectorPath.Parse` and `SvgSource.Load` once, outside `Build`.

What Goo owns after you return it:

- A Blob, its styles and what they are based on, `Theme`, `Scrollbar`, `AnimatedStyle`, and `TextSpan.Style` freeze when Goo receives them. Later changes throw.
- An assigned `Children` list is read once.
- Returning the same Blob does not refresh it. Return a new one.
- Pass immutable collections in `Props`. A list that changes in place still compares as equal, so the child does not rebuild.

Identity:

- Give siblings that can move, appear, or disappear a stable `Key`. Keyed and unkeyed siblings can mix. An unkeyed sibling is identified by its index.
- Change the key to get a new Cell instance. A factory runs only for a new mount.

Styles and themes:

- Apply a shared style with `Element.Style`. Derive styles with `Style.BasedOn` and themes with `Theme.BasedOn`. Put one style on top of another with `style.With(over)`.
- The most specific value wins, in any order of lines. A part wins over its shorthand on the same element (`PaddingStart` over `Padding`). A higher layer wins over a lower one: element, `Style`, `BasedOn`, `Theme`.
- Remove an inherited value with `Style.None`, `Length.None`, `Gradient.None`, `ImageSource.None`, `Shader.None`, `Paint.None` or `Stroke.None`. Null means not set. Replace an inherited style with a style based on `Style.None`.
- Set `Window.Theme` for the app and `Theme.Scope` for a region. Popups and owned windows use the theme of their owner. A window color that you set stays when the theme changes. Read values with `Theme.Read()`. Use `Theme.Classes` for named styles and `ThemeKey[T]` for your own typed values.
- `Theme.With` returns a new theme. If you ignore the result, the value stays unset, and `Get` throws when the key has no default value.

An app theme with typed values and all three variants. Pass `AppTheme.Create()` to `Window.Theme`, and read `AppTheme.Colors().Text` in `Build`:

```gsharp
data struct Palette(Background Color, Text Color, Accent Color)

class AppTheme {
    shared {
        private let PaletteKey ThemeKey[Palette] = ThemeKey[Palette]{ Name: "app.palette" }

        func Create() Theme {
            let theme = Of("#ffffff", "#1a1d23", "#1f5fd6")
            theme.Dark = Of("#14161a", "#eceef2", "#7aa7ff")
            theme.HighContrast = Of("#000000", "#ffffff", "#ffff00")
            return theme
        }

        func Colors() Palette -> Theme.Read()!!.Get(PaletteKey)

        private func Of(background string, text string, accent string) Theme ->
            Theme().With(PaletteKey, Palette(Color.Parse(background), Color.Parse(text), Color.Parse(accent)))
    }
}
```

## Threads and async work

| Runs on the UI thread | No UI-thread guarantee |
| --- | --- |
| `Build`, input handlers, layout, render | `go f()`, `go { ... }`, `RunBackground` |
| Cell, `State` and `Application.Post` actions, continuations awaited in `OnClickAsync` and `Run` | Work started outside Goo callbacks |
| Cell and window `After` and `Every` callbacks | G# `after(d)` and `tick(d)` |
| `Anim.Completed` callbacks | |

The frame budget is `1000 / refresh rate` ms: 16.7 ms at 60 Hz, 6.9 ms at 144 Hz. All UI-thread work in a frame shares it.

| Need | Use | Rebuilds |
| --- | --- | --- |
| Await something after a click | `OnClickAsync` with a `Func[Task]` | At the first `await` and at the end |
| Awaitable work that a new request or an unmount cancels | `Run((token CancellationToken) -> ..., latest: "name")` | At the first `await` and at the end |
| CPU or blocking work | `RunBackground((token CancellationToken) -> ..., latest: "name")` | When the work completes. Apply results with `Post`. |
| A delay or an interval | `After(TimeSpan.FromMilliseconds(ms), action)`, `Every(TimeSpan.FromMilliseconds(ms), action)` | After each call |
| A result from another thread | `Cell.Post`, `State.Post`, `Application.Post`, or `Application.InvokeAsync` | `Cell.Post`: the Cell. `State.Post`: each reader of the `State`. For plain fields from a background thread, use `Cell.Post`. |

- `latest: "name"` cancels the previous work with that name. Prefer it to `Latest(name)`. Call `Latest(name)` or `Lifetime` only when you need a token for work that `Run` does not start.
- Goo cancels the token at unmount and window close, and drops Cell timers and posts. `finally` and `using` still run. Do not touch UI state after cancellation. Implement `IDisposable` only for resources the Cell owns.
- In the constructor of a Cell, `Post`, `Run`, `RunBackground`, `After` and `Every` wait for the mount. `Cell.Post` returns `false` after the unmount. Check it, and the result of `Application.Post`, when work must not be lost. A `true` result does not guarantee that the action runs if teardown starts later.
- For sockets, progress and logs, store the latest value and apply it at a measured interval. Start at 10 Hz when that is adequate. Dispose the timer when the source is idle.

A search that cancels the previous one:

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
        Run(async (token CancellationToken) -> {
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
        Virtual(SearchSource(rows)){ .Flex: 1 },
    }
}
```

- `Catalog`, `Item`, and `SearchSource` are app types. `SearchAsync` returns sorted items and does its work off the UI thread. Import `Goo`, `System`, `System.Collections.Generic`, `System.Threading`, and `System.Threading.Tasks`.
- When the work is CPU-bound or blocking, use `RunBackground` and apply the result with `Post`:

```gsharp
RunBackground((token CancellationToken) -> {
    let found = catalog.Search(query, token)
    if token.IsCancellationRequested {
        return
    }
    let _ = Post(() -> { rows = found })
}, latest: "search")
```

- Start it with `Application.Run(SearchView(catalog), "Search")` or `Application.Run(Window{ Title: "Search", Root: SearchView(catalog) })`.

Errors:

- Every uncaught exception in the code of a Cell goes to `OnError(error, source)` on the Cell itself, then to the Cells above it. That covers `Build`, every callback, event and timer, `Virtual` rows and `Sized`. Return a fallback Blob, and call `Retry()` to clear the error. Return `nil` to pass the exception on. Do not wrap callbacks in `try` only to keep the app alive.
- `Application.InvokeAsync` and `RenderAsync` put the exception in their `Task`. A failed `ImageSource.FromAsync` loader goes to `Image.OnLoadFailed`.
- An unhandled exception in a free `go` child stops the process. A child inside `scope` reports its failure through the scope.

`go` and `scope` in G#:

- Start `scope` only inside a `go` child or `RunBackground`, never in a UI handler. A function that contains `scope` is suspending. A call from a synchronous boundary blocks and reports `GS0558`.
- `scope` waits for its children at its end. Normal exit does not cancel them. Pass a token.
- Start one child per batch, about `Environment.ProcessorCount` batches for CPU work.

| Do not write | Write |
| --- | --- |
| `Thread.Sleep(ms)` in UI code | `After(TimeSpan.FromMilliseconds(ms), action)` or `window.After(TimeSpan.FromMilliseconds(ms), action)` |
| `System.Threading.Timer` or `tick(d)` that touches Cells | `Every(TimeSpan.FromMilliseconds(ms), action)` |

## Layout and drawing

| Need | Use |
| --- | --- |
| Fill the remaining space, or push siblings apart | `Container{ Flex: 1 }`. There is no `Spacer`. |
| Repeat children | A plain loop or a collection spread. There is no `Each`. |
| Wrap cards to the width | `Grid.AutoFit` or `Grid.AutoFill` |
| Content that depends on its size | `Sized((size LayoutSize) -> Text("${size.Width}"))` |
| Content that changes at a breakpoint | `Sized((size LayoutSize) -> size.Width < 600 ? 0 : 1, (bucket int32) -> Text("$bucket"))`, which rebuilds only when the bucket changes |
| Padding and margin | `Edges(12, 16)`, `Edges.Horizontal(v)`, `Edges.Vertical(v)`, `Edges.Only(top: 8)`, and `PaddingStart`, `PaddingEnd`, `MarginStart`, `MarginEnd` for text direction |
| Rounded corners | `BorderRadius`, plus `BorderTopLeftRadius`, `BorderTopRightRadius`, `BorderBottomLeftRadius`, or `BorderBottomRightRadius` to override one |
| Highlight part of a text | `TextSpan` with a `Style` that sets `BackgroundColor` |
| Text that is too long | `TextTrimming: TextTrimming.Fade` with `TextWrap: TextWrap.NoWrap` or `TextMaxLines` |
| Fade at the edges of a scroller | `OverflowFade` with `Edges` |

- Create lengths with `Length.Px`, `Percent`, `Em`, `Rem`, `Vw`, `Vh`, `Vmin`, `Vmax`, `Auto`, `MinContent`, `MaxContent`, and `Length.FitContent(Length.Px(n))`. Numbers convert to pixels.
- Every length takes every unit, except: no percentages for border, outline and text stroke widths, `OutlineOffset`, `LetterSpacing` and `FontSize`, and no viewport units for `FontSize` and inline text.
- `Margin: Length.Auto` takes the free space in every layout.
- `+` and `-` work only on lengths of the same unit. Use flex, padding, margin, or `Grid` tracks to combine units.
- `Sized` has no intrinsic size. Size it directly, for example `Sized((size LayoutSize) -> Text("${size.Width}")){ .Flex: 1 }`. Prefer flex and `Grid` when they are enough.

`Shape` draws vectors:

- Presets are `Shape.Circle()`, `Shape.Ring()`, `Shape.Arc(0, 90)`, `Shape.Rect()`, and `Shape.FromPath(...)`. Draw several shapes with `Shape((p Painter, size LayoutSize) -> ...)`.
- Set `Fill` (a `Paint`: `Paint.CurrentColor`, a color, or a gradient), `Stroke` (`Stroke.Solid` or `Stroke.Dashed`), `CornerRadius`, `StrokeStart`, and `StrokeEnd`.
- `Background*` and `Border*` properties on a `Shape` do not compile. In its `Style`, they throw.
- The `Painter` of a draw function starts with the `Fill` and `Stroke` of the `Shape`. `Fit`, `CornerRadius`, `StrokeStart` and `StrokeEnd` need a path and throw there.
- A stroke has one color. A gradient in a `Stroke` throws.
- Render SVG files with `Svg(source, ContentFit.Contain)`.

`Button` centers its children. For a left-aligned row, put a `Column` with `Width: Length.Percent(100)` inside it.

## Animation

Animate paint and transforms without a rebuild. Declare a field `private let anim Anim[float64]`, assign `anim = Animate(0.0)` in `init()`, and bind it with `Animated: AnimatedStyle{ Opacity: anim }`. Start it from a handler or `Mounted()` with `anim.To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(150)))`.

| Group | `AnimatedStyle` properties |
| --- | --- |
| Transform | `Translate`, `Rotate`, `Scale`, `ScaleX`, `ScaleY` |
| Box | `Opacity`, `BackdropBlur`, `BackgroundColor`, `BorderRadius`, `BorderColor`, `BorderTopColor`, `BorderRightColor`, `BorderBottomColor`, `BorderLeftColor`, `BorderStartColor`, `BorderEndColor`, `OutlineColor`, `OutlineWidth`, `OutlineOffset` |
| Text | `Color`, `TextStrokeColor`, `TextStrokeWidth` |
| Shape | `Fill`, `Stroke`, `StrokeStart`, `StrokeEnd`, `DashOffset` |

- Reading `anim.Value` in `Build` rebuilds that Cell on each change. Bind the animation instead when you can.
- Stop intervals when their sources are idle, and cap the redraw rate of continuous shaders.
- Keep useful focus, caret, and animation behavior. Measure that activity separately from idle work.

## Windows and platforms

| Need | Use |
| --- | --- |
| A custom titlebar on a frameless window | `DragsWindow: true` on the drag strip (`Row`, `Column`, or `Container`) and `MaximizesWindow: true` on the maximize `Button` |
| A platform window handle | `window.NativeHandle` (`Goo.Embedding.NativeWindowHandle`). It is borrowed. |
| A picture of a live window | `await window.CaptureAsync()`, then `WindowCapture.SavePng` or `ToImageSource` |
| A picture without a window | `OffscreenRenderSession.Create()` and `RenderAsync`. `settle: true` finishes multi-pass layout and virtual lists. |
| Back and Forward | `window.RegisterNavigation` with a `NavigationHandler`. Dispose the registration in `Unmounting`. |

- Desktop and Android apps fall back to the built-in CPU renderer when the GPU renderer cannot start (`Application.Renderer = RendererPreference.Automatic`). Observe `Application.GraphicsUnavailable`, and check `window.SupportsShaders` before you use a custom shader. Do not reference the retired `Goo.SoftwareRenderer` package.
- Android draws edge to edge. Pad content with `Host.SafeAreaInsets` and `Host.KeyboardInsets` so that bars, cutouts, and the software keyboard do not cover it.
- An Android activity can be destroyed and created again. Keep data that must survive in app state, not in a Cell.

## Keyboard, focus, and text input

| Need | Use |
| --- | --- |
| Single-line text | `TextEntry(value, onChange)`, where the app holds the value, or `TextEntry()` with `DefaultValue`, where the field holds it |
| Multiline text | `TextEditor(controller)`, or `TextEditor{ Controller: controller, AcceptsTab: false }` when Tab should move focus in forms |
| Clickable action | `Button(onClick)`. It takes focus and handles Enter, KeypadEnter, Space, Select, and GamepadA. Escape cancels a held press. Any other element with `OnClick` does the same when it has `Focusable: true`. |
| Submit on Enter | `OnSubmit` of a single-line field. It reads the form `CanSubmit`. |
| App shortcuts, for example Ctrl+S | `OnKeyDown` (`Func[KeyEvent, bool]?`) on the root element, with `event.Is(Key.S, KeyModifiers.Primary)`, returning `true` |
| A modal dialog | `Portal` with `FocusScope: FocusScopeOptions(modal: true)`, a `Scrim` and `OnDismiss`. Remove the `Portal` to close it. |
| Focus an element from code | `Handle: box` on the element, where `box` is an `ElementHandle` field, then `box.Focus()` |
| An anchored popup | `Portal` with an `Anchor` and a `Placement` |
| Arrow keys, a remote, or a gamepad | `window.Input.DirectionalFocus`, or `Element.FocusNavigation` on a subtree |

- Editing, clipboard, undo, and Tab traversal are built in, including in dialogs. Movement and deletion repeat. Clipboard and history do not.
- Never build a text input from `Text` or a `Container` with `OnKeyDown` or `OnTextInput`. It loses selection, clipboard, undo, IME and screen reader support.
- Focus moves in tree order through enabled nodes with `TabStop`. There is no `TabIndex`. Order the tree as the user reads it. `Container`, `Row`, and `Column` also accept `FocusScope`.
- Use `event.Is(key, modifiers, repeat)`, not a comparison with `event.Key`. It skips IME composition and unintended repeats.
- Enter submits a single-line field and inserts a newline in an editable multiline editor. Tab and Shift+Tab indent and outdent there while `AcceptsTab` is true. Escape cancels a drag, then composition. After that the parents get the key, so a dialog around a field can close on Escape.

A key press runs in this order:

1. `Escape` closes an open `PopupWindow`, also a tooltip, or else dismisses the topmost `Portal`, unless text is composing.
2. `window.Input.PreviewKeyPressed` runs. Returning `true` consumes the key.
3. `window.Input.KeyPressed` runs when no modal scope exists.
4. `OnKeyDown` of the focused element runs, or of the root element when nothing has focus. Returning `true` marks the key as handled, suppresses text input, stops bubbling, and enables key repeat.
5. The activation keys of an element with `OnClick` and the text editing keys run, unless `PreventDefault()` was called.
6. `OnKeyDown` of each ancestor runs up to the `FocusScope` boundary, unless `StopPropagation()` was called.
7. Tab traversal, directional focus, and Back and Forward run, unless `PreventDefault()` was called.
8. A key that nothing handled can activate a `Window.MenuBar` shortcut when no modal scope exists.

Override a field's editing key in the field's own `OnKeyDown` (step 4). Ancestor handlers run after editing (step 6), so skip navigation keys there while `event.TargetEditsText` is true.

See the [input guide](https://github.com/obselate/goo/blob/main/docs/guides/input.md) for control-specific limits.

## Virtualization

| Data | Use |
| --- | --- |
| Small fixed set, or a small bounded list that you measured | A plain `for` loop |
| Large or unbounded list | `Virtual.List(count, itemExtent, renderItem)`. `itemExtent` is a number, or a function of the index. `Gap` adds space between the rows. A `Key` on a row identifies it, so its state follows it. |
| 2D surface or custom placement | `Virtual(source)` with a custom `VirtualSource` and `VirtualState` |
| Scrollbar styling | `ScrollbarX` and `ScrollbarY` with `Scrollbar.Always`, `Scrollbar.Gutter`, `Scrollbar.Hidden`, or a `Scrollbar` with `Thickness`, `ThumbColor`, and `ReserveSpace` |

- Give the virtual element itself a bounded height: `.Flex: 1` in a sized parent, or a fixed `Height`. A wrapper with `Flex: 1` is not enough: the list inside it gets height 0 and draws nothing. Do not put it inside a container that scrolls as a whole.
- A row of `Virtual.List` without a `Key` is identified by its index.
- Off-screen rows unmount. Keep row state (expanded, selected, edits) in the owner, keyed by ID.
- Keep row builders small. Do not sort or format in them.
- Cap logs and history. Update virtual state incrementally instead of rebuilding every row.
- `Virtual.Source` must be set. `Virtual{}` compiles but throws `InvalidOperationException` at mount.

In a custom source:

- Every `VirtualItem.Key` is unique per `Realize`. Use a stable domain ID, never the index.
- `VirtualItem.Content.Key` is `nil` or the same as `VirtualItem.Key`. A different key throws `InvalidOperationException`.
- `VirtualItem.Index` and `VirtualOutput.ItemCount` are not negative.

See the [layout guide](https://github.com/obselate/goo/blob/main/docs/guides/layout.md) and [tree guide](https://github.com/obselate/goo/blob/main/docs/guides/tree.md) for placement limits and scroll methods.

## Verify

```sh
goo dev --inspector --project App.gsproj
```

Do not open windows on the user's desktop unless the user agrees. On Linux, use a private headless or nested compositor. In a Goo checkout, prefix the command with `.github/scripts/with-headless-wayland.sh`. For a picture alone, use `goo render`, which needs no display.

| Check | How | Pass |
| --- | --- | --- |
| Heavy use | Load real-size data, for example 100,000 rows. Scroll the largest list, type in search, start a load. | Frame `p99` is below budget. Virtual row mounts stay flat while you scroll. |
| Idle | Record 10 s without input, caret, animation, or changing content. | Rebuild, layout, render, and present stay at zero. |
| Rebuild scope | Read the `build`, `reconcile`, `style_resolve`, and `diff` phases. | No phase dominates without a reason. High `build` means expensive Cell builds. High `reconcile` can also come from styles or diff work. |
| Layers | Read `layerReasons` in `goo_snapshot` or the Inspector. | No unexpected offscreen layers. |

Record in the Profiler tab of DevTools (`--inspector`): select Record, run the workload, select Stop. The diagnostics protocol has `profiler.start`, `profiler.read`, and `profiler.stop`.

Test the editing, submit, and focus interactions that your change affects. Run the full list when editing, focus, or dialog routing changes:

- Type, Backspace, Delete, Enter, KeypadEnter, Escape, Tab, and Shift+Tab.
- Arrows, PageUp, PageDown, Home, End, Ctrl+Home, Ctrl+End, Ctrl+Left, and Ctrl+Right, each also with Shift.
- Ctrl+Backspace, Ctrl+Delete, Ctrl+A, C, X, V, and Z, Ctrl+Shift+Z, and Ctrl+Y.
- IME, read-only, and password fields, and text direction.
- On macOS, use Command for primary shortcuts and Option for word movement and deletion.

## Search for violations

```sh
rg -n --glob '*.{gs,cs,fs,vb}' 'Task\.Run|Thread\(|ThreadPool|ContinueWith|GetAwaiter\(\)\.GetResult|\.Wait\(\)|Thread\.Sleep|System\.Threading\.Timer'
rg -n --glob '**/Views/**' 'Color\.(Rgb|Hex|Parse)|"#[0-9a-fA-F]{6}|File\.|Directory\.|HttpClient|Process\.Start'
rg -n --glob '*.{gs,cs,fs,vb}' 'Rebuild\(\)|CancellationTokenSource|\.Build\(\)|Virtual\{\s*\}|TextEditor\{\s*\}'
```

APIs that 0.33 and 0.34 removed or renamed:

```sh
rg -n --glob '*.{gs,cs,fs,vb}' '\bObservable\b|\bCallback\b|AnimateValue|Length\.Calc|InputChanged|InvokeInputCallback|KeyBindings?|ScrollbarParts|Goo\.SoftwareRenderer|Goo\.Svg|Goo\.Images|\bImageFit\.|PanelTransform|PathBuilder|\bSpacer\b|\bEach\b'
rg -n --glob '*.{gs,cs,fs,vb}' 'ConfigureApplication|SetTimeout|SetInterval|Window\.Current|NativeFileDropEnabled'
```

Matches are leads for review, not automatic defects. Keep deliberate field overrides.

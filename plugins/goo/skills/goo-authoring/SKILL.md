---
name: goo-authoring
description: "Build, change, review, and verify .NET GUI apps that use the Goo UI framework (the `Goo` NuGet package) on desktop, Android, and WebAssembly, in G#, C#, F#, Visual Basic, or PowerShell. Use it for new Goo apps, for code with a Goo `Cell`, `View`, `Blob`, `Window`, or `Theme`, for `goo dev` and `goo render`, and for upgrades from 0.33.x. Mandatory: read references/best-practices.md before app work. Not for s&box Goo or SharpTUI."
---

# Goo authoring

Goo is a retained, declarative UI framework for .NET. A `Cell` holds state. Its `Build` returns a tree of Blobs. When state changes, Goo runs `Build` again and updates only what differs.

| Read | When |
| --- | --- |
| [App best practices](references/best-practices.md) | Before you write or review app code. |
| [Watch modes and limits](references/watch.md) | When hot reload does not apply an edit. |

Use repository conventions, not these app rules, for work on the framework or its tooling.

## Workflow

1. Call `goo_context` once. Check preflight before runtime work and follow its actions.
2. Look up each API you are not sure of with `goo_search` and `goo_read`. Do not guess names.
3. For a new app, write the files that `goo_starter` returns and run its `build` command. In an existing app, keep its SDK, packages, and structure.
4. Edit and build. Run lint if the project has it. If it does not, say that lint was skipped.
5. Run the app, inspect it, and use the changed interactions. See [Run and inspect](#run-and-inspect).

Compiler diagnostics and the selected checkout take precedence over bundled guides. If MCP is unavailable, read the [docs](https://github.com/obselate/goo/blob/main/docs/README.md) and run `goo --help`. Do not add a manual MCP command.

## Look up the API

- `goo_search` takes a task or a symbol and returns ranked results, not exact matches. Pass a result's `path` and `section_id` to `goo_read`.
- If `complete=false`, follow `continuation` with the same path and source arguments. Use `count` only for an explicit line range.
- Pass `project` to include the packages that project restored, such as `Goo.Widgets`. Restore it first. Without `project`, the tools use the newest cached packages.
- Docs use XML notation such as `Cell<T>` and `System.Action{T}`. Write `Cell[T]` and `Action[T]` in G#, or `Cell<T>` and `Action<T>` in C#.

Language guides: [C#](https://github.com/obselate/goo/blob/main/docs/csharp.md), [F#](https://github.com/obselate/goo/blob/main/docs/fsharp.md), [G#](https://github.com/obselate/goo/blob/main/docs/gsharp.md), [Visual Basic](https://github.com/obselate/goo/blob/main/docs/visual-basic.md), [PowerShell](https://github.com/obselate/goo/blob/main/docs/powershell.md). To upgrade from 0.33.x, follow the [migration guide](https://github.com/obselate/goo/blob/main/docs/migration-0.34.md).

## A complete app

G#:

```gsharp
package HelloGoo

import Goo
import System
import System.Collections.Generic

data struct TaskRowProps(Name string, Done bool, OnToggle Action?)

class TaskRow : Cell[TaskRowProps] {
    protected override func Build() Blob -> Button{
        OnClick: () -> Dispatch(Props.OnToggle),
        Padding: 8,
        Text(Props.Done ? "Done: ${Props.Name}" : Props.Name),
    }
}

class TaskList : Cell {
    private let names List[string] = List[string]()
    private let done HashSet[string] = HashSet[string]()
    private var draft string = ""

    private func AddTask() {
        let name = draft.Trim()
        if name == "" || names.Contains(name) { return }
        names.Add(name)
        draft = ""
    }

    private func Toggle(name string) {
        if !done.Remove(name) { done.Add(name) }
    }

    protected override func Build() Blob {
        let rows = List[Blob]()
        for name in names {
            let props = TaskRowProps(name, done.Contains(name), () -> Toggle(name))
            rows.Add(Cell.Mount[TaskRowProps, TaskRow](props, name))
        }
        return Column{
            Padding: 24,
            Gap: 12,
            TextEntry{ Value: draft, Placeholder: "New task", OnChange: text -> { draft = text }, OnSubmit: _ -> AddTask() },
            Button{ OnClick: AddTask, Padding: 8, Text("Add") },
            ...rows,
        }
    }
}

func Main() {
    Application.Configure("Hello Goo", "1.0.0", "com.example.hellogoo")
    Application.Run(Window{ Title: "Tasks", Size: LayoutSize(420, 360), Root: TaskList{} })
}
```

The same parts in C#:

```csharp
using Goo;

Application.Configure("Hello Goo", "1.0.0", "com.example.hellogoo");
Application.Run(new Window { Title = "Tasks", Size = new LayoutSize(420, 360), Root = new TaskList() });

readonly record struct TaskRowProps(string Name, bool Done, Action? OnToggle);

sealed class TaskRow : Cell<TaskRowProps>
{
    protected override Blob Build() => new Button(
        () => Dispatch(Props.OnToggle),
        new Text(Props.Done ? $"Done: {Props.Name}" : Props.Name)) { Padding = 8 };
}

sealed class TaskList : Cell
{
    private readonly List<string> names = ["Write", "Review"];
    private readonly HashSet<string> done = [];

    private void Toggle(string name)
    {
        if (!done.Remove(name)) done.Add(name);
    }

    protected override Blob Build() => new Column
    {
        Padding = 24,
        Gap = 12,
        Children = [.. names.Select(name => Cell.Mount<TaskRowProps, TaskRow>(
            new(name, done.Contains(name), () => Toggle(name)), name))],
    };
}
```

- `TaskList` keeps its state in plain fields. `OnClick`, `OnChange`, and `OnSubmit` rebuild it automatically.
- `TaskRow` gets its data through `Props`. `Dispatch` runs the parent's callback so that the parent rebuilds.
- Each row has a stable key, the task name. Without keys, a row's state stays at its position when the list changes.

## Choose a component

| Need | Use |
| --- | --- |
| Reusable layout without state | `View` with `Build()` |
| State that one component owns | `Cell` with plain fields |
| State plus data from a parent | `Cell[TProps]`, and `PropsChanged(previous)` for values derived from props |
| State that several Cells share | `State[T]`, `Cell.Observe(vm)`, or `Cell.ObserveCollection(items)` |
| A small region that rebuilds alone | `Cell.Scope(() -> ...)` |
| A long list | `Virtual.List(count, itemExtent, renderItem)`. Give a row a `Key` from your data, so that its state follows it. See [Virtualization](references/best-practices.md#virtualization). |

Mount a Cell with `Cell.Mount[MyCell](key)`, or `Cell.Mount[MyCell](() -> MyCell(dep), key)` when it needs constructor arguments. With props, use `Cell.Mount[Props, MyCell](props, key)` or `Cell.Mount[Props, MyCell](props, () -> MyCell(dep), key)`. Drop a `View` directly into the children.

## Rules that catch most mistakes

- Do not change state, start timers, or start work in `Build`. It throws. Do it in handlers, `Mounted()`, `PropsChanged()`, or `init()`.
- A Blob is frozen after you return it. Return a new tree, never a changed old one.
- Give siblings that can move a stable `Key`. Do not use the list index.
- Do not mix length units with `+` or `-`. There is no `Length.Calc`. Use flex, padding, or `Grid` tracks.
- Put colors, fonts, radii, and spacing in a `Theme`, not in views.
- Never block the UI thread. Use `OnClickAsync`, `Run`, or `RunBackground`.
- `Button` already handles Enter and Space. For app shortcuts, set `OnKeyDown` on the root element and return `true` when `event.Is(Key.S, KeyModifiers.Primary)`.
- To focus an element from code, keep a field `private let box ElementHandle = ElementHandle()`, set `Handle: box` on the element, and call `box.Focus()`.
- Give `Virtual` and `Sized` their own size, for example `.Flex: 1`. They have no intrinsic height, so in a `Column` or `Container` they draw nothing without it.
- Do not invent convenience APIs or copy s&box GooPanel patterns.

## G# forms that often fail to compile

| Fails | Write |
| --- | --- |
| `Button(save){ Padding: 8, Text("Save") }` | `Button{ OnClick: save, Padding: 8, Text("Save") }`. After a constructor call, `Name: value` adds an item. |
| `Text("Hi"){ FontSize: 20 }` | `Text{ Content: "Hi", FontSize: 20 }` or, with a leading dot, `Text("Hi"){ .FontSize: 20 }` |
| `Column{ Text("A"), Text("B") }` | `Column(Text("A"), Text("B"))`, or set a property first: `Column{ Gap: 8, Text("A"), Text("B") }`. A body cannot start with a child. The errors often appear on later lines. |
| `private let count = State[int32](0)` | `private let count State[int32] = State[int32](0)`. Fields need a type. |
| `private let fade Anim[float64] = Animate(0.0)` | Declare `private let fade Anim[float64]` and assign `fade = Animate(0.0)` in `init()`. |
| `Run(async token -> { ... })` | `Run(async (token CancellationToken) -> { ... })`. `Run`, `RunBackground`, `Sized`, and `Shape` painters need typed lambda parameters. |
| A `RunBackground` lambda that has a bare `return` and ends with `Post(...)` | End with `let _ = Post(...)`. `Post` returns a `bool`. The error wrongly says that `RunBackground` does not exist. |
| `OnDismiss: () -> close()` | `OnDismiss: _ -> close()`. It gets a `PopupDismissReason`. |
| `Color.Hex("#f5f6f8")` | `Color.Parse("#f5f6f8")` or `Color.Hex(0xF5F6F8)` |
| `Theme.Read().Get(key)` | `Theme.Read()!!.Get(key)`. `Theme.Read()` is `nil` when no theme is set, and throws outside `Build`. |
| `Host.ThemeMode = ThemeMode.Dark` | `this.Host.ThemeMode = ThemeMode.Dark`. Reading `Host` needs no `this`. |

## C# forms

- Pass children to the constructor and set properties in the initializer: `new Column(a, b) { Gap = 8 }`. Or assign `Children = [a, b]`. C# does not allow children and properties in one initializer (`CS0747`).
- Pass lambdas or method groups directly to `OnClick` and `OnClickAsync`.
- On Windows, file drops and native file dialogs need an explicit `[STAThread]` `Main`.

## Platforms

| Target | Create | Remember |
| --- | --- | --- |
| Desktop | `goo_starter`, or `dotnet new goo` | Goo falls back to a CPU renderer without Vulkan. Check `window.SupportsShaders` before you depend on a custom shader. |
| Android | `dotnet new goo-android` | Pad content with `Host.SafeAreaInsets` and `Host.KeyboardInsets`. Handle Back with `RegisterNavigation`. For TV remotes, set `window.Input.DirectionalFocus`. See the [Android guide](https://github.com/obselate/goo/blob/main/docs/android.md). |
| WebAssembly | `goo_starter` with `target: "wasm"`, or `dotnet new goo-wasm` | In Goo 0.34.2 and earlier, `BackdropBlur` throws with WebGPU. See the [WebAssembly guide](https://github.com/obselate/goo/blob/main/docs/wasm.md). |

`dotnet new` creates C# projects unless you pass `-lang`. The Android template always uses G#. Check the [requirements](https://github.com/obselate/goo/blob/main/docs/requirements.md) for runtime requirements. The optional `Goo.Widgets` and `Goo.Themes` packages have prebuilt controls and themes.

## Run and inspect

Start a desktop app in a managed terminal session and keep it running while you inspect it. This enables diagnostics and hot reload:

```sh
goo dev --project App.gsproj
```

For an image without a display, list the scenes and render one. Repeat with `--theme dark` and `--scale 2`, and look at each PNG. Always pass `--size`: without it, Goo 0.34.2 and earlier crash with `ArgumentOutOfRangeException`. Add `--settle` when virtual lists, measured layout, or posted work need more than one pass. A render does not wait for `Run` or `RunBackground` and does not advance animations, so register `Scenes` on the `Window` that start with their data:

```sh
goo render App.gsproj --list
goo render App.gsproj --scene NAME --size 1280x720 --out frame.png
```

```gsharp
Application.Run(Window{
    Title: "Tasks",
    Root: TaskList{},
    Scenes: Dictionary[string, Func[Cell]]{
        ["default"] = () -> TaskList{},
    },
})
```

Goo 0.34.2 and earlier leave every `Portal` out of these images. Check dialogs and popups in a running app there.

With MCP and a running app:

1. `goo_list` finds processes and windows.
2. `goo_capabilities` lists what the app supports. Call it before inspection or temporary style work.
3. `goo_snapshot` with `compact` and a narrow query reads the tree. `goo_capture` returns an image.
4. `goo_input` needs an app started with `goo dev --input --project App.gsproj`. Finish each gesture with a matching release or `pointer.cancel`, then take a snapshot and a capture. Do not restart an existing app to enable input unless the user asks.

## Before you finish

- The build has no new warnings.
- You used the changed interactions and checked focus, resizing, and both themes. A build alone does not verify UI.
- You closed only the app processes that you started.
- You told the user what you did not check.

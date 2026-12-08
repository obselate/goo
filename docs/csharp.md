# Goo from C#

The [checked sample](../samples/interop/CSharp/Program.cs) uses .NET 10 and C# 14 (Goo also targets .NET 11).
The excerpts below come from that file. Names such as `AppTheme`, `items` and
`Save` refer to its fields and methods.

## 1. Setup and the first window

Install the .NET 10 SDK (or .NET 11 SDK). The sample is checked with SDK 10.0.403. A JIT build
needs the matching .NET runtime. A self-contained publish includes it.
Check [platform requirements](platform-preflight.md) before running.

The [project](../samples/interop/CSharp/CSharp.csproj) enables nullable analysis,
implicit usings and warnings as errors and depends only on `Goo`:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <LangVersion>14</LangVersion>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>enable</Nullable>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo" Version="$(GooReleaseVersion)" />
  </ItemGroup>
</Project>
```

The repository sets `GooReleaseVersion` to `0.32.13`. In a standalone project,
replace that property reference with `0.32.13` and use NuGet.org. The repository's
`NuGet.Config` instead resolves Goo from `artifacts/packages` after a source pack.

Use file-scoped namespaces and ordinary C# object initializers. `Program.Main`
creates the window and starts the event loop:

```csharp
var window = new Window
{
    Title = "C# interop",
    Size = new LayoutSize(640, 480),
    Root = new Examples(args.FirstOrDefault() ?? "counter")
};
Application.Run(window);
```

From the repository root, with the local Goo package available:

```sh
dotnet run --project samples/interop/CSharp/CSharp.csproj -c Release -- counter
dotnet run --project samples/interop/CSharp/CSharp.csproj -c Release -- --check
```

Other scene names are `list`, `input`, `variants`, `virtual`, `dialog`, `load` and `layout`.

## 2. Cells and state

Derive a sealed class from `Cell`. `protected override Blob Build()` returns a fresh `Blob` tree.
Keep local state in ordinary fields on the Cell. The counter declares:

```csharp
private int count;
private readonly ElementHandle addButton = new();
```

Its text reads `count`. Its button callback updates it:

```csharp
OnClick = (Action)(() => count++),
```

`Callback` and `Callback<T>` wrap `Action` and `Func<Task>` delegates and automatically rebuild the owning Cell after sync or async completion (call `SkipRebuild()` to suppress). Use `Observable` subclasses (`Track`, `Set`, `Notify`, `Post`) when multiple Cells share reactive state. Do not write shared state, schedule work, or perform I/O in `Build`. Trees freeze after Goo receives them. See [Cell props, state and lifetime](guides/cell.md).

## 3. Composition and identity

Collection expressions assign children. Spread a small sequence with `..rows`:

```csharp
var rows = data.Select(value => (Blob)new Text { Key = value, Content = value });
return new Container
{
    BasedOn = AppTheme.Panel,
    MaxWidth = Length.Percent(100),
    Children = [new Text { Content = "Account" }, ..rows,
        Cell.Mount<AccountInput, AccountCell>(new("Ada"), "account")]
};
```

`Children = [child]` assigns a collection. `Children = { child }` adds to the new
Blob's existing collection (`Container`, `Row`, `Column`, `Button`, and `Portal` also support collection initializers via `Add(Blob)`). Neither permits changing a tree after mount.

Use records for immutable typed props:

```csharp
public sealed record AccountInput(string Name);
```

`AccountCell : Cell<AccountInput>` overrides `protected override Blob Build()` and reads `Props`.
`Cell.Mount` retains the child and passes its props (with the optional key as the trailing argument). Record equality lets Goo compare props. Replace changed collections rather than mutating them in place. Use a stable domain key when siblings can move, not their current index.

The sample uses a primary constructor for `Examples(string sample)` because it
only selects the scene. Constructors do not start UI work. `Host` and handles
become useful when mounted. Use `Mounted()` for work that needs the first layout.

## 4. Input, handles and focus

Use core `TextEntry` for single-line editing. It provides selection,
clipboard, undo, IME and Tab traversal (`Value != null` makes it controlled, `Value == null` makes it uncontrolled with `DefaultValue`):

```csharp
new TextEntry
{
    BasedOn = AppTheme.Input,
    Value = name,
    Handle = field,
    OnChange = (Action<string>)(value => name = value),
    OnSubmit = (Action<string>)(_ => Save())
},
```

The `input` scene retains `field` as an `ElementHandle`. The Focus name callback
calls `field.Focus()`. Its container owns the save shortcut in `OnKeyDown`:

```csharp
OnKeyDown = e =>
{
    if (!e.Is(Key.S, KeyModifiers.Primary)) return false;
    Save();
    return true;
},
```

`Primary` is Command on macOS and Ctrl elsewhere. Return `true` from `OnKeyDown` to handle a command and suppress defaults. Focus follows tree order through enabled Tab stops.

Core `Goo.Button` activates on Enter, KeypadEnter, and Space (with Escape cancel while held) out of the box. Use `OnClick` for the command so pointer and keyboard activation share it.

Try methods use normal C# `out var`. `ElementHandle.TryGetTextPositionAt(point, out var pos)` takes `TextCoordinateSpace` as an optional trailing argument (defaulting to `Window`). See [input](guides/input.md).

## 5. Styling and layout

Keep colors and metrics in one theme. `Window.Theme` supports first-class `Goo.Theme` cascades (`Theme : Style`), and `AppTheme` retains reusable `Style` values. Put `BasedOn` before local overrides:

```csharp
new Button { BasedOn = AppTheme.Button, Padding = Length.Em(1), BackgroundColor = AppTheme.Background,
    Children = [new Text { Content = "Override" }] }
```

`BasedOn` copies style declarations, not children, keys, handles or callbacks.
Later declarations win.

| Value | C# form |
| --- | --- |
| Pixels | Numeric values convert to `Length` (`Length.Px(n)`). The sample uses `Padding = 24` and `Gap = 12`. |
| Relative lengths | `Length.Percent(100)` fills the parent axis. `Length.Em(1)` follows the element's font size. Do not mix units with `+` or `-`. |
| Padding | A single numeric value converts to uniform `Edges`, or use `Edges.Horizontal(v)` / `Edges.Vertical(v)` / `Edges.Only(...)`. |
| Colors | `Color.Rgb(24, 31, 43)` and `Color.Parse("#3664e0")` are used in `AppTheme`. |
| Flexible regions | Set `FlexGrow = 1` and `MinHeight = 0` for a list inside a sized parent. |

Prefer flex layout to fixed content sizes. See [layout](guides/layout.md) and
[style](guides/style.md).

## 6. Virtual collections

The `virtual` scene retains 10,000 items and a `VirtualSource` (`FixedRowsSource`).
Do not create or sort the collection in `Build`. Build only the visible rows:

```csharp
return new Container
{
    BasedOn = AppTheme.Panel,
    Children =
    [
        new Virtual(new FixedRowsSource(items, 24))
        {
            FlexGrow = 1,
            MinHeight = 0,
            ScrollbarY = Scrollbar.Always
        }
    ]
};
```

Each `VirtualItem` takes a stable domain key, index, position, content `Blob`, and optional size. If `Content.Key` is set, it must equal `VirtualItem.Key`. Give the list a bounded viewport and do not wrap it in another scrolling container. Off-screen rows unmount. Keep selection and edits in the owner, keyed by item ID.

## 7. Dialogs and portals

Build modal dialogs with core `Portal` (`FocusScope = new FocusScopeOptions(modal: true)`, `Scrim`, and `OnDismiss`):

```csharp
if (open)
{
    children.Add(new Portal
    {
        FocusScope = new FocusScopeOptions(modal: true),
        OnDismiss = (Action<PopupDismissReason>)(_ => Close()),
        Padding = 20,
        Gap = 12,
        BackgroundColor = AppTheme.Surface,
        BorderRadius = 8,
        Children =
        [
            new Text { Content = "Save account?" },
            new Button { BasedOn = AppTheme.Button, OnClick = (Action)Close, Children = [new Text { Content = "Confirm" }] }
        ]
    });
}
```

`Close` sets `open` to false. `Portal` traps modal focus and handles Escape dismissal through `OnDismiss`.

The sample also compiles `PickFile(Window window)`, which awaits
`ShowFileDialogAsync(FileDialogKind.OpenFile)`. Native file dialogs use the host
OS. See [native dialogs](desktop-integration.md#native-dialogs).

## 8. Threading and background work

`Build`, input callbacks and posted actions run on the UI thread. A continuation
awaited in a Goo `Callback` returns there. Keep callbacks nonblocking. Pass `Func<Task>` directly to `Callback` instead of `async void`:

```csharp
new Button { BasedOn = AppTheme.Button, OnClick = (Func<Task>)LoadAsync, Children = [new Text { Content = "Load" }] }
```

The `load` scene uses this handler:

```csharp
private async Task LoadAsync()
{
    var token = Latest("load");
    status = "Loading";
    Rebuild();
    try
    {
        var result = await Task.Run(() => ReadRuntime(token), token);
        if (!token.IsCancellationRequested)
        {
            status = result;
            Rebuild();
        }
    }
    catch (OperationCanceledException) when (token.IsCancellationRequested) { }
    catch (Exception error)
    {
        status = error.Message;
        Rebuild();
    }
}
```

For real I/O, await the service's asynchronous API directly or use `Run(token => ..., latest: "load")` / `RunBackground(...)`. Pass `Lifetime`, or `Latest(name)` for a replaceable request. Goo cancels these tokens when the Cell unmounts and routes uncaught faults to `Cell.OnError`.

`ReadRuntime` runs in the background. It posts a status update through Goo:

```csharp
Post(() =>
{
    status = "Reading runtime";
    Rebuild();
});
```

Do not write Cell state directly from background work. `Post` returns false when
the Cell cannot accept work, and queued work can be dropped during teardown.
Use `Window.InvokeAsync` when the caller needs to await a UI action. Never use `.Wait()` or `.Result` in UI code.

## 9. Shipping with NativeAOT

C# supports trimmed JIT and NativeAOT. Install the platform's
[NativeAOT build tools](https://learn.microsoft.com/dotnet/core/deploying/native-aot/),
then publish on the target OS. This is the sample's Linux NativeAOT check:

```sh
dotnet publish samples/interop/CSharp/CSharp.csproj -c Release -r linux-x64 \
  -p:PublishAot=true -p:TrimmerSingleWarn=false -p:ILLinkTreatWarningsAsErrors=true \
  -p:IlcTreatWarningsAsErrors=true -o artifacts/csharp-nativeaot
./artifacts/csharp-nativeaot/CSharp counter
```

The sample publishes with zero trim or AOT warnings. Do not suppress warnings to
make a publish pass. Check every scene and its input after publishing.
For trimmed JIT, replace `-p:PublishAot=true` with
`-p:PublishTrimmed=true --self-contained true`.

Distribute the entire publish directory, including native libraries and license
notices. Self-contained does not include GPU drivers or OS services. Under default `Application.Renderer = RendererPreference.Automatic`, Goo uses Vulkan and falls back automatically to its built-in CPU software renderer when Vulkan is unavailable.
See [shipping](shipping.md) for platform targets and packaging.

## 10. C# pitfalls

| Pitfall | Use instead |
| --- | --- |
| Calling a child `Build()` by hand | `Cell.Mount` retains identity, state and lifetime. |
| Mutating a Blob after return | Build a fresh declaration tree. Retain data and handles, not mounted Blobs. |
| Applying `BasedOn` last | Set it first, then override individual declarations. |
| Treating a record's array as immutable | Replace the array when its contents change. Record equality does not compare array elements. |
| Assuming callbacks use reflection | Pass ordinary typed delegates (`Action`, `Func<Task>`, or `Callback.Bind`). No `dynamic` or reflection bridge is needed. |
| Setting state from `Task.Run` | Use `Cell.Post`, `Observable.Post`, or apply the awaited result on the UI thread. |
| Blocking an event with `.Result` | Await its task and handle cancellation and exceptions. |
| Constructing `Virtual` without a source | Pass a `VirtualSource` to `new Virtual(source)`. |
| Mixing units in `Length` arithmetic | Use flex (`FlexGrow`), padding, margin, or `Grid` tracks instead of `Percent - Rem` or `Em + Px`. |

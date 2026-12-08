# Visual Basic

Use ordinary VB classes, object initializers and delegates. Goo owns rebuilds, layout, and renderer selection (with automatic CPU software fallback when Vulkan is unavailable).

The [sample](../samples/interop/VisualBasic/Program.vb) contains all VB excerpts below. Keep its imports, containing classes and `SampleTheme` when copying an excerpt. Run these scenes: `counter`, `list`, `input`, `virtual`, `variants`, `layout`, `dialog` and `async`.

## 1. Setup

Use the .NET 10 SDK (or .NET 11 SDK). The sample uses SDK 10.0.403, targets `net10.0`, and depends only on `Goo`. A framework-dependent build needs the matching .NET runtime and Goo's [native platform dependencies](platform-preflight.md). It does not need Windows Forms or WPF.

For a standalone project:

```xml
<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net10.0</TargetFramework>
    <OptionStrict>On</OptionStrict>
    <OptionExplicit>On</OptionExplicit>
    <OptionInfer>On</OptionInfer>
    <RootNamespace>GooVisualBasic</RootNamespace>
    <TreatWarningsAsErrors>true</TreatWarningsAsErrors>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Goo" Version="0.32.13" />
  </ItemGroup>
</Project>
```

Put the entry point in a `Module`. The sample's `Main(args As String())` creates the first window:

```vb
Dim sample = If(args.FirstOrDefault(), "counter")
Dim window = New Window With {
    .Title = $"Visual Basic: {sample}",
    .Size = New LayoutSize(640, 480),
    .Root = New Examples(sample)
}
```

Call `Application.Run(window)` from `Main`. Start with `Imports Goo`, `Imports System.Collections.Generic`, `Imports System.Linq`, and `Imports System.Threading.Tasks`.

From this repository, first pack Goo into `artifacts/packages`. The sample resolves Goo from that feed:

```sh
dotnet run --project samples/interop/VisualBasic -- counter
```

## 2. Cells and state

`Counter` is a `NotInheritable Class` that inherits `Cell`. Keep local state in ordinary fields on the Cell:

```vb
Private count As Integer

Private Sub Increment()
    count += 1
End Sub
```

Its `Protected Overrides Function Build() As Blob` returns a fresh tree:

```vb
Return New Container With {
    .Gap = SampleTheme.Spacing,
    .Children = New List(Of Blob) From {
        New Text With {.Content = $"Count: {count}"},
        New Button With {
            .BasedOn = SampleTheme.ButtonStyle,
            .Handle = buttonHandle,
            .OnClick = New Callback(New Action(AddressOf Increment)),
            .Children = New List(Of Blob) From {New Text With {.Content = "Add one"}}
        }
    }
}
```

Clicking the button runs `Increment` through `Callback`, and Goo rebuilds `Counter` automatically. For shared state read by multiple Cells, inherit `Observable` and use `Track`, `Set`, `Notify`, and `Post`. Do not write shared state during `Build`.

A returned Blob and its reachable declarations freeze. Do not change them later or cache a tree as a refresh mechanism.

## 3. Composition

Use `With` for member values and `From` for children. VB has no collection spread. The small `list` scene uses `AddRange` before returning its tree:

```vb
Dim rows = data.Select(Function(value) DirectCast(New Text With {.Key = value, .Content = value}, Blob))
Dim children = New List(Of Blob) From {New Text With {.Content = "Account"}}
children.AddRange(rows)
children.Add(New Button With {
    .BasedOn = SampleTheme.ButtonStyle,
    .OnClick = New Callback(New Action(Sub() Console.WriteLine("Save"))),
    .Children = New List(Of Blob) From {New Text With {.Content = "Save"}}
})
```

Keys identify items, not positions. Use stable domain IDs when siblings can move. Names are unique keys only in this small example.

Mount child Cells instead of calling their `Build` methods. The `input` scene retains an immutable props object and mounts a typed child with a trailing key:

```vb
Private Shared ReadOnly account As New AccountInput("Ada")
```

```vb
Return Cell.Mount(Of AccountInput, AccountCell)(account, "account")
```

`AccountCell` inherits `Cell(Of AccountInput)` and overrides `Protected Overrides Function Build() As Blob`, reading `Props.Name`. It keeps its own `edits` field. The mount key preserves that Cell. Goo compares props by equality. Retain unchanged reference inputs, or give value-like input classes suitable equality.

For a parameterless child, the counter scene uses `Cell.Mount(Of Counter)("counter")`.

## 4. Input and focus

Use `AddressOf` for a named handler. Wrap `Action` or `Func(Of Task)` in `New Callback(...)` (or `Callback.From(...)`). Core `Goo.Button` activates on Enter, KeypadEnter, and Space (with Escape cancel while held) automatically, so no manual key bindings are needed:

```vb
Private ReadOnly buttonHandle As New ElementHandle()

Protected Overrides Sub Mounted()
    buttonHandle.Focus()
End Sub
```

For keyboard shortcuts, set `OnKeyDown` (`Func(Of KeyEvent, Boolean)`) and match with `e.Is(Key.S, KeyModifiers.Primary)`, returning `True` when handled. Use standard text controls (`TextEntry`, `TextEditor`) for editing and Tab traversal. VB consumes CLR events with `AddHandler` and `RemoveHandler`, as shown for `Window.FocusChanged` in `Main`.

## 5. Styling and layout

Keep colors, fonts and spacing in one theme (or attach a `Goo.Theme` to `Window.Theme`). Use explicit conversions when a length is not plain layout units:

```vb
Public Shared ReadOnly Background As Color = Color.Rgb(24, 31, 43)
Public Shared ReadOnly Foreground As Color = Color.Rgb(236, 240, 248)
Public Shared ReadOnly Accent As Color = Color.Rgb(54, 100, 224)
Public Shared ReadOnly ButtonStyle As New Style With {
    .Padding = 12, .BorderRadius = 8, .BackgroundColor = Accent, .Color = Foreground
}
Public Shared ReadOnly PageStyle As New Style With {
    .Width = Length.Percent(100), .Height = Length.Percent(100),
    .Padding = 24, .Gap = 12, .FontSize = 18,
    .BackgroundColor = Background, .Color = Foreground
}
```

These are members of `SampleTheme`. Numeric lengths use Goo layout units. `Length.Px(320)` and `Length.Percent(100)` in `ListView` make its width and maximum width explicit. Do not mix units with `+` or `-`. Use `Color.Rgb` instead of relying on string conversions.

Put `BasedOn` first. Later declarations override it, as in the `variants` scene. Use `BasedOn` to reuse a Style, not object copying.

The `layout` scene gives each label a share of the row:

```vb
Return New Container With {
    .FlexDirection = FlexDirection.Row, .Gap = SampleTheme.Spacing,
    .Children = New List(Of Blob) From {
        New Text With {.Content = "One", .FlexGrow = 1, .MinWidth = 0},
        New Text With {.Content = "Two", .FlexGrow = 1, .MinWidth = 0}
    }
}
```

Use flex growth and zero minimum sizes for regions that must fit. Use fixed sizes for control metrics or real bounds, not whole-page positioning. See [layout](guides/layout.md) and [style](guides/style.md).

## 6. Virtual lists

The `virtual` scene creates 10,000 row values in its constructor, not in `Build`, and renders them with a core `VirtualSource` (`FixedRowsSource`):

```vb
Return New Virtual(New FixedRowsSource(items, SampleTheme.RowHeight)) With {
    .FlexGrow = 1,
    .MinHeight = 0,
    .ScrollbarY = SampleTheme.ScrollbarStyle
}
```

`SampleTheme.ScrollbarStyle` configures `Visibility = ScrollbarVisibility.Always`, `Thickness = 8`, `ReserveSpace = True`, `ThumbColor = Accent`, and `Radius = 4`. Do not wrap the virtual element in another scrolling container. Replace changed data instead of mutating it in place. Keep edits and selection in the owner, keyed by row ID, because off-screen rows unmount. Sort and filter when data changes, not in `Build`.

## 7. Dialogs and portals

Build modal overlays with core `Portal` and `FocusScopeOptions(True)`:

```vb
If isOpen Then
    children.Add(New Portal With {
        .FocusScope = New FocusScopeOptions(True),
        .OnDismiss = New Callback(Of PopupDismissReason)(New Action(Of PopupDismissReason)(Sub(reason) CloseDialog())),
        .Padding = SampleTheme.DialogPadding,
        .Gap = SampleTheme.Spacing,
        .BackgroundColor = SampleTheme.Surface,
        .BorderRadius = 8,
        .Children = New List(Of Blob) From {
            New Text With {.Content = "Save account?"},
            New Button With {
                .BasedOn = SampleTheme.ButtonStyle,
                .OnClick = New Callback(New Action(AddressOf CloseDialog)),
                .Children = New List(Of Blob) From {New Text With {.Content = "Confirm"}}
            }
        }
    })
End If
```

`OpenDialog` sets `isOpen = True` and `CloseDialog` sets `isOpen = False`. `Portal` owns modal focus trapping and Escape dismissal. Do not create a second window inside `Build`.

For native file picking, await `Window.ShowFileDialogAsync(FileDialogKind.OpenFile)` and handle cancellation. The sample's `PickFile` helper shows its `Task(Of FileDialogResult)` signature.

## 8. Threading

`Build`, Goo input callbacks and posted actions run on the UI thread. An ordinary `Await` in a Goo `Callback` resumes there. Keep async handlers as `Async Function ... As Task` wrapped in `New Callback(New Func(Of Task)(AddressOf RefreshAsync))` instead of `Async Sub`:

```vb
Private Async Function RefreshAsync() As Task
    Dim token = Latest("refresh")
    status = "Loading"
    Rebuild()
    Try
        Await Task.Delay(500, token).ConfigureAwait(False)
        Post(Sub()
                 If token.IsCancellationRequested Then Return
                 status = Microsoft.VisualBasic.Strings.StrReverse("ydaeR")
                 Rebuild()
             End Sub)
    Catch ex As OperationCanceledException When token.IsCancellationRequested
    End Try
End Function
```

`Latest` cancels the previous refresh and links work to the Cell lifetime. Check cancellation inside the posted action before writing state. `Post` returns `False` after unmount or when the window rejects posts. Handle rejection when delivery is required.

Do not use `ConfigureAwait(False)` when the continuation directly reads or writes UI state. Never block a callback with `.Wait()`, `.Result` or synchronous I/O. VB has no G# `go` or `scope`. Use asynchronous .NET services, and schedule CPU-bound service work off the UI thread. Use `Post` for callbacks from background producers.

## 9. Shipping

NativeAOT works for this VB app on Linux x64 with SDK 10.0.403 and Goo 0.32.13 on .NET 10. Publishing also trims the app. The checked native executable runs every scene, including `Microsoft.VisualBasic.Strings.StrReverse` in the refresh callback. It needs no installed .NET runtime. No trimming or AOT warnings were emitted for this sample.

```sh
dotnet publish samples/interop/VisualBasic -c Release -r linux-x64 \
  -p:PublishAot=true -o publish/vb
./publish/vb/VisualBasic --check
./publish/vb/VisualBasic async
```

Use the target platform's NativeAOT compiler and linker prerequisites. This result does not cover every VB runtime API or every runtime identifier. Avoid late binding and reflection-based discovery in trimmed code. Check warnings from your own dependencies. Keep Goo's native payload and platform libraries as described in [shipping](shipping.md).

For a dependency that needs the JIT, use a self-contained publish for its target RID instead of AOT. Single-file publishing and ReadyToRun are separate .NET publish choices, not requirements imposed by VB.

## 10. VB-specific pitfalls

VB can consume C# init-only properties in `With` initializers, but cannot declare init-only setters, records or `with` expressions, so define VB-owned immutable inputs with constructor-set read-only properties:

```vb
Public NotInheritable Class AccountInput
    Public ReadOnly Property Name As String

    Public Sub New(name As String)
        Me.Name = name
    End Sub
End Class
```

| Feature or boundary | VB approach |
| --- | --- |
| Strict typing | Keep `Option Strict On`, `Option Explicit On` and `Option Infer On`. Inferred locals remain statically typed. Avoid `Object` and late binding. |
| Names | Use PascalCase for types and members, camelCase for fields and parameters, and `NotInheritable` for concrete Cells. VB is case-insensitive, so `build` conflicts with `Build`. |
| Root namespace | VB prepends `RootNamespace` to declared namespaces. Keep it explicit. Use `Global.Goo` to disambiguate a conflicting namespace. |
| Collection spreads | Build a `List(Of Blob) From {...}`, then call `AddRange` before returning it. G# component syntax and C# collection expressions are not VB syntax. |
| Ref structs and pointers | VB cannot declare or use ref-struct locals such as `Span(Of T)`, or write unsafe pointer code. Use array or class-based API overloads. If an API exposes only ref structs or pointers, put that boundary in a C# or G# library. |
| Nullable values | `TextPosition?` is `Nullable(Of TextPosition)`. VB has no C# nullable-reference analysis. Observe reference argument contracts explicitly. |
| Try methods | Declare a local for a `ByRef` result. The sample's `HitTest` passes `position` to `TryGetTextPositionAt(point, position)` (coordinate space is an optional trailing argument). There is no inline C# `out var`. |
| Delegates and events | Use `New Callback(New Action(...))` or `New Callback(New Func(Of Task)(...))` for Goo callbacks, `Function` for `OnKeyDown`, and `AddHandler`/`RemoveHandler` for CLR events. |
| Async entry points | Use synchronous `Sub Main` for `Application.Run`. Pass `Async Function ... As Task` to `Callback` instead of `Async Sub`. |

See the [Cell guide](guides/cell.md) for lifecycle and state rules, and the [input guide](guides/input.md) for focus and keyboard routing.

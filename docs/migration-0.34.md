# Migrating Goo Apps from 0.33.x to 0.34.0

This guide is written so you can hand it directly to an AI coding agent to port a Goo `0.33.x` application (G#, C#, F#, Visual Basic, or PowerShell) to `0.34.0` and delete old `0.33.x` workarounds. All shared tables use standard CLR type notation (`<T>`, `int`, `double`, `byte`, `null`).

## Agent Porting Playbook

Execute these steps in order:

1. **Update package references**:
   - Bump `Goo`, `Goo.Audio`, `Goo.Android`, `Goo.Wasm`, `Goo.Accessibility`, and `Goo.DevTools` to the latest `0.34.x` release.
   - Desktop and Android packages multi-target `net10.0` and `net11.0` (`net10.0-android` and `net11.0-android`).
2. **Run a repository-wide symbol audit**:
   ```sh
   rg -n --glob '*.{gs,cs,fs,vb,ps1,psm1,gsproj,csproj,fsproj,vbproj}' \
     '\b(Observable|Callback|ImageSourceProvider|ImageSourceCache|ImageSourceLease|AsyncImageSource|ImageVariant|ImageVariantMatch|ImageColorProfile|ImageDecodeStatus|NativeMenus|NativeMenuBar|NativeMenuItem|NativeMenuShortcut|NativeMenuResult|NativeMenuStatus|NativeDialogs|FileDialogResult|FileDialogStatus|MessageBoxResult|MessageBoxStatus|Notifications|NotificationService|NotificationMessage|NotificationResult|NotificationStatus|NotificationPermission|PlatformOpenResult|PlatformOpenStatus|SingleInstanceResult|SingleInstanceStatus|TrayResult|PopupResult|PopupStatus|OffscreenRenderResult|OffscreenRenderSessionResult|OffscreenRenderStatus|WindowOperationResult|WindowPlacementResult|WindowFocus|WindowFramePacing|WindowInputKind|WindowLayer|LayerWindowOptions|LayerWindowImage|LayerWindowAnchor|SessionLock|ForeignParentHandle|VulkanDrivers|WindowsBackdropOptions|WindowsBackdropMaterial|MacOSBackdropOptions|MacOSBackdropMaterial|WaylandBackdropOptions|WindowBackdropMask|ClipboardTextResult|ClipboardDataResult|ClipboardWriteResult|ClipboardReadStatus|ClipboardFormats|ClipboardFiles|ClipboardImage|DataTransferStatus|NativeDataDrop|NativeFileDrop|NativeFileDrag|NativeTransferCapabilities|RichTextClipboard|RichTextResult|RichTextStatus|TextStyleSpan|SoundOpenResult|SoundOpenStatus|SoundPlayResult|SoundPlayStatus|SoundDeviceStatus|SystemSoundStatus|AndroidDocuments|AndroidNotifications|DocumentPickerOptions|DocumentPickerResult|DocumentStreamResult|DocumentOperationResult|GpuSurfaceSessionResult|GpuSurfaceImportResult|GpuSurfaceStatus|GpuSurfaceFrameStatus|GestureRotationResult)\b|\.(NativeWidth|NativeHeight|NativeData|BeginFocusScope|BeginUndoGroup|EndUndoGroup|DurationSeconds|DurationMs|TransitionMs|TransitionDelayMs|HideDelayMs|FadeMs|CloseDrainMs|FrameTheme|SmoothScrolling|WheelScrollScale|DragStartDistance|KeyPressed|PreviewKeyPressed|PlatformInput|AccessibilityAdapter|Icons|WithAlpha|TryRead|TryGet|ChildTrait|TryGetChildTrait|TryGetColor|TryGetMetric|TryGetTextPositionAt|TryGetTextCaretRect|TryCopyTextRangeRects|Rotation|FaceIndex)\b|Window\.Current|Platform\.Open|TrayIcon\.Create|Assets\.(Open|ReadAllBytes)|ImageSource\.(Load|LoadAsync|Decode|LoadThumbnail)|WindowBackdrop\.(None|Blur)|Color\.Parse\([^,]+,|TryParse\('
   ```
3. **Update imports and removed subsystems** (`Goo.Embedding` moves, removed Wayland layer-shell/session-lock/driver types, removed `AndroidDocuments`/`AndroidNotifications`).
4. **Replace `Callback` and `Observable`** with standard `Action` / `Func` / `Func<Task>` delegates, `State<T>`, `Cell.Observe(vm)`, `Cell.ObserveCollection(items)`, stateless `View`, and `Cell.Mount<TProps, TCell>(props, key)`.
5. **Replace `*Result` / `*Status` wrappers, `Try*` lookups, and millisecond `double` durations** with direct nullable returns, `bool`, `TimeSpan`, `IDisposable` scopes, and standard `bool TryParse(..., out T)`.
6. **Migrate `Application`, `Window`, menus, dialogs, clipboard, input, backdrops, icon, metrics, and `Assets`**.
7. **Migrate `Element`/`Style`, `Theme`, `TextDocument`/`TextPresentationLayer`, `ImageSource`, `DynamicImageSource`, `Svg`, `Painter`, and `Goo.Audio`**.
8. **Delete obsolete `0.33.x` workarounds** listed in the next section.
9. **Build and verify**:
   - Build with `-c Release -p:TreatWarningsAsErrors=true` (zero warnings, zero errors).
   - Run unit tests and verify live interactions under `goo dev --project App.gsproj` or render scenes with `goo render App.gsproj --scene NAME --size 1280x720 --settle --out frame.png`.

## Workarounds to Delete Immediately

Delete these `0.33.x` workarounds instead of porting them:

| Old 0.33.x workaround | 0.34.0 replacement |
| --- | --- |
| Wrapping lambdas in `Callback(...)`, `Callback.From(...)`, or `Callback.Bind(...)` | Pass plain `Action`, `Action<T>`, `Func<Task>`, or `Func<T, bool>` directly. |
| `async void` button click handlers or manual `Cell.Run` wrappers for simple click tasks | Pass `Func<Task>` directly to `Button(Func<Task>)`, `Element.OnClickAsync`, or `TextSpan.OnClickAsync`. |
| Subclassing `Observable` with manual `Track(ref x)` and `Set(ref x, v)` boilerplate | Use `State<T>` (`Value`, `Set`, `Update`, `Notify`, `Post`) or bind existing models with `Cell.Observe(vm)` / `Cell.ObserveCollection(items)`. |
| Two-flag `closing` + `closeApproved` state machines calling `window.RequestClose()` twice after async `OnClosing` confirmation | Return `false` from `OnClosing`, run async save or confirmation, then call unconditional `window.Close()` which bypasses `OnClosing`. |
| `if (!handle.IsMounted) window.Post(() => handle.Focus())` branches when focusing a newly revealed tab or modal input | Call `handle.Focus()` directly. An unmounted `ElementHandle` queues one pending focus request until its next mount and layout. |
| `ImageSourceCache`, `ImageSourceLease`, `ImageSourceProvider`, or `AsyncImageSource` plumbing | Use `ImageSource.FromFile`, `FromBytes`, `FromStream`, `FromAsync`, and `DynamicImageSource : ImageSource`. |
| `switch (result.Status)` boilerplate for file dialogs, message boxes, clipboard, notifications, tray icons, popups, offscreen renders, single instance, or audio | Handle direct `T?`, `bool`, `IReadOnlyList<PickedFile>`, or `IDisposable` scope returns. |
| Per-OS `WindowsBackdropOptions`, `MacOSBackdropOptions`, and `WaylandBackdropOptions` branching | Set `Window.Backdrop = WindowBackdrop.Opaque \| Transparent \| Blurred \| Mica` and `Window.BackdropFallbackColor`. |
| Manual `NativeMenuItem` / `NativeMenuBar` disposal and `NativeDialogs` static helpers | Set `Window.MenuBar` (`IReadOnlyList<MenuItem>`) and call `Window.ShowContextMenuAsync`, `Window.ShowFileDialogAsync`, and `Window.ShowMessageBoxAsync`. |

## 1. Namespaces, Sealing, and Removed Subsystems

| 0.33.x (Before) | 0.34.0 (After) |
| --- | --- |
| `GpuSurfaceSession`, `GpuSurfaceTexture`, `GpuSurfaceFrame`, `GpuSurfaceSync`, `GpuSurfaceFormatSupport`, `GpuSurfaceFrameRelease`, `GpuSurfaceAlphaMode`, `GpuSurfaceSyncKind`, `GpuTextureHandleKind`, `GpuTexturePlane`, `GpuVulkanTextureDescription`, `FocusedEditorSnapshot` in `Goo` | Moved to `Goo.Embedding` (keep `GpuSurface` element in `Goo`). |
| `Window.AccessibilityAdapter`, `Window.LastAccessibilityError`, `NativeAccessibilityAdapter` | Moved host integration to `Goo.Embedding.AccessibilityHost` (`SetAdapter`, `GetAdapter`, `HitTest`, `PerformAction`). `LastAccessibilityError` has no replacement. `Goo.Accessibility` attaches the native adapter automatically. |
| `Window.PlatformInput` | `Goo.Embedding.PlatformInput.For(window)`. |
| `LayerWindowOptions`, `LayerWindowImage`, `LayerWindowAnchor`, `LayerWindowKeyboardInteractivity`, `WindowLayer`, `SessionLock`, `Window.LayerShell`, `Window.LayerImage`, `Window.ForeignParentHandle`, `VulkanDrivers` | Removed. |
| `Goo.Android.AndroidDocuments`, `DocumentPickerOptions`, `DocumentPickerResult`, `DocumentStreamResult`, `DocumentOperationResult`, `DocumentAccess`, `DocumentStatus`, `GooActivity.Documents` | Removed. Use `window.ShowFileDialogAsync(...)` returning `IReadOnlyList<PickedFile>` (`Name`, `Uri`, `LocalPath`, `CanRead`, `CanWrite`, `OpenReadAsync(ct) -> Task<Stream>`, `OpenWriteAsync(ct) -> Task<Stream>`). |
| `Goo.Android.AndroidNotifications` | Removed. Use `Application.ConfigureNotifications`, `Application.ShowNotificationAsync`, `Application.RemoveNotificationAsync`, and `Application.RequestNotificationPermissionAsync`. |
| `Assets.Open(assembly, name)` and `Assets.ReadAllBytes(assembly, name)` | Parameter order flipped to `Assets.Open(name, assembly = null)` and `Assets.ReadAllBytes(name, assembly = null)`. |
| `RendererPreference.Vulkan` | Renamed to `RendererPreference.Gpu` (selects Metal on macOS and Vulkan on Windows, Linux, and Android). |
| `Painter.FillRects` and `Painter.FillCircles` | Added span and array batched fill primitives on `Painter` alongside zero-path direct `Rect`/`Capsule`/`Circle` rendering. |
| Leaf helper classes unintentionally unsealed in CLR metadata | Sealed (`DynamicImageSource`, `PickedFile`, `SingleInstanceGuard`, `State<T>`, `ThemeKey<T>`, `TextIme`, `TransferData`, `WindowClipboard`, `WindowInput`, `DragData`, `DragSource`, `DropTarget`, `PlatformInput`, `GpuSurfaceSession`, `GpuSurfaceTexture`, `GpuVulkanTextureDescription`, `ImageLimitException`, `MenuItem`). |
| Compiler-generated `Deconstruct` and synthesized `ToString` on non-`data` value structs (`ElementMetrics`, `SoundOutputDevice`, `KeyModifiers`, `TransferRepresentation`, `WindowDisplayId`, `TextInputOptions`, `BoxShadow`, `TextShadow`) | Removed. Read properties directly instead of tuple deconstruction or generated `ToString()`. |

## 2. `View`, `Cell`, `State<T>`, `Cell.Observe`, and Async Delegates

| 0.33.x (Before) | 0.34.0 (After) |
| --- | --- |
| `Callback`, `Callback<T>`, `Callback.From(...)`, `Callback.Bind(...)` | Removed. All UI, gesture, text, and menu callbacks use `Action`, `Action<T>`, `Func<Task>`, or `Func<T, bool>`. |
| `Observable` (`Track`, `Set`, `Notify`, `Post`) | Removed. Use `State<T>` for standalone reactive values, `Cell.Observe<T>(target)` where `T : class, INotifyPropertyChanged`, and `Cell.ObserveCollection<T>(target)` where `T : class, INotifyCollectionChanged`. Plain POCOs and `List<T>` fail to compile instead of silently no-oping. |
| Stateless `Cell` wrapper classes | Subclass `View` (`public abstract class View : Blob`), overriding `Build()` and optional `ShouldRebuild(View previous)`. Named `View` instead of `Component` to avoid `CS0104` collisions with `System.ComponentModel.Component`. |
| Props-driven `Cell<TProps>` mounts and upward `Props` callbacks | Use `Cell.Mount<TProps, TCell>(props, key)` and `Cell.Mount<TProps, TCell>(props, factory, key)`. Inside `Cell<TProps>`, invoke parent `Props` callbacks via `Dispatch(Props.OnChange, value)` or `DispatchAsync(Props.OnSaveAsync, value)` so the mounting owner auto-rebuilds (and async faults route to its `OnError`) across all 5 languages and NativeAOT. |
| `Button(Action)` only (no tracked `Func<Task>`) | Added `Button(params Blob[])`, `Button(params ReadOnlySpan<Blob>)`, `Button(Func<Task>?)`, `Button(Func<Task>?, params Blob[])`, `Button(Func<Task>?, params ReadOnlySpan<Blob>)`, `Element.OnClickAsync`, and `TextSpan.OnClickAsync`. `Container`, `Row`, `Column`, `Portal`, and `Button` all accept both `params Blob[]` (G#, F#, VB, PowerShell) and `params ReadOnlySpan<Blob>` (C# 13/14 zero-alloc). |
| `Edges` requiring explicit `Length.Px(...)` in F# | Added `double` pixel constructors `Edges(all)`, `Edges(vertical, horizontal)`, `Edges(top, horizontal, bottom)`, `Edges(top, right, bottom, left)` plus `Edges.Horizontal(double)` and `Edges.Vertical(double)`. |
| `Window.Current` | Removed. Read `Host` on `Cell` or pass `Window` explicitly. |
| `Cell.After(double delayMs, Action)` and `Cell.Every(double intervalMs, Action)` | `Cell.After(TimeSpan delay, Action)` and `Cell.Every(TimeSpan interval, Action)`. |

### Rebuild and Async Ownership Rules

- **Plain `Cell` fields auto-rebuild** when mutated inside an owned synchronous UI callback (`OnClick`, `OnPointer*`, `OnChange`, `Cell.After`, `Cell.Every`, `Cell.Post`) or inside a tracked async handler (`Button(Func<Task>)`, `Element.OnClickAsync`, `TextSpan.OnClickAsync`, `Cell.Run`). Tracked `Func<Task>` handlers run on the window callback `SynchronizationContext`, auto-rebuild at the first `await` and again on completion if the owning `Cell` is still mounted, track active operations during window close-draining, ignore `OperationCanceledException`, and route unhandled faults to `Cell.OnError`.
- **`State<T>` or `Cell.Observe` / `Cell.ObserveCollection` is required** when:
  - A stateless `View` reads reactive state (a `View` has no retained instance fields).
  - State is shared across multiple `Cell` instances or multiple windows.
  - Updates arrive from background threads, external services, or non-owned timers (`State<T>.Post(action)` marshals mutations onto active observing windows, and `INotifyPropertyChanged` / `INotifyCollectionChanged` notifications from background threads automatically marshal to all surviving open reader windows). When all readers unmount, `State<T>` releases thread and window affinity.

### C# 14 `CS0747` Initializer Guidance and Zero-Alloc `ReadOnlySpan<T>` Constructors

In C#, you cannot mix property assignments (`Gap = 12`) and collection-initializer `Add` items (`new Text("Hi")`) inside the same `{ ... }` block (`CS0747`). In `0.34.0`, `Container`, `Row`, `Column`, `Portal`, and `Button` provide `[ParamCollection] ReadOnlySpan<Blob>` constructors so C# 14 callers pass children positionally with zero array allocation and set style properties in the object initializer, or assign `Children = [a, b]`:

```csharp
// C# 14 (0.34.0): zero-alloc params ReadOnlySpan<Blob> constructors avoid CS0747
using System.Collections.ObjectModel;
using System.ComponentModel;
using Goo;

public readonly record struct CounterProps(int Step, Action OnStep);

public sealed class CounterCell : Cell<CounterProps>
{
    private bool _saving;

    private async Task SaveAsync()
    {
        _saving = true;
        await Task.Delay(50);
        Dispatch(Props.OnStep);
        _saving = false;
    }

    protected override Blob Build() =>
        new Column(
            new Text("Step: ", Props.Step.ToString()),
            new Button(SaveAsync, new Text(_saving ? "Saving..." : "Save")) { Padding = 10 }
        ) { Gap = 12 };
}

public sealed class SummaryView(State<int> total, ProfileVm vm, ObservableCollection<string> tags) : View
{
    protected override Blob Build()
    {
        var profile = Cell.Observe(vm);
        var list = Cell.ObserveCollection(tags);
        var accent = Color.TryParse("#2563eb", out var c) ? c : Color.White;
        var pad = Length.TryParse("12px", out var len) ? len : Length.Px(8);
        var icon = VectorPath.TryParse("M 0 0 L 12 12", out var path) ? path : VectorPath.Empty;
        return new Column(
            new Text($"{profile.Name}: {total.Value} ({list.Count})") { Color = accent },
            Cell.Mount<CounterProps, CounterCell>(new CounterProps(2, () => total.Value += 2), "counter")
        ) { Gap = 12, Padding = pad };
    }
}
```

Side-by-side G# equivalent:

```gsharp
// G# (0.34.0)
import Goo
import System
import System.Collections.ObjectModel
import System.ComponentModel
import System.Threading.Tasks

public data struct CounterProps(Step int32, OnStep Action)

public class CounterCell : Cell[CounterProps] {
    private var saving bool

    private async func saveAsync() Task {
        saving = true
        await Task.Delay(50)
        Dispatch(Props.OnStep)
        saving = false
    }

    protected override func Build() Blob -> Column{
        Gap: 12,
        Text("Step: ", Props.Step.ToString()),
        Button{ OnClickAsync: saveAsync, Padding: 10, Text(saving ? "Saving..." : "Save") },
    }
}

public class SummaryView(total State[int32], vm ProfileVm, tags ObservableCollection[string]) : View {
    protected override func Build() Blob {
        let profile = Cell.Observe(vm)
        let list = Cell.ObserveCollection(tags)
        let accent = if Color.TryParse("#2563eb", out var c) { c } else { Color.White }
        let pad = if Length.TryParse("12px", out var len) { len } else { Length.Px(8) }
        return Column{
            Gap: 12,
            Padding: pad,
            Text{ Content: "${profile.Name}: ${total.Value} (${list.Count})", Color: accent },
            Cell.Mount[CounterProps, CounterCell](CounterProps(2, () -> { total.Value += 2 }), "counter"),
        }
    }
}
```

`[ParamCollection] ReadOnlySpan<T>` overloads are also provided alongside array `params` on `Text`, `LinearGradient`, `RadialGradient`, `Grid`, `GridTrack.Repeat`, and `MenuItem.Submenu`.

## 3. Direct Returns, `TryParse`, `TimeSpan`, and `IDisposable` Scopes

| 0.33.x (Before) | 0.34.0 (After) |
| --- | --- |
| `SingleInstanceResult` / `SingleInstanceStatus` (`AcquireSingleInstance(..., timeoutMs)`) | `Application.AcquireSingleInstance(..., timeout: TimeSpan?) -> SingleInstanceGuard?` (`null` when another instance owns the lock, `Dispose()` releases). |
| `FileDialogResult` / `FileDialogStatus` | `await window.ShowFileDialogAsync(kind, options, ct) -> IReadOnlyList<PickedFile>` (empty when cancelled or unavailable). `PickedFile.OpenReadAsync(ct)` and `OpenWriteAsync(ct)` return non-null `Task<Stream>` and propagate `IOException`, `UnauthorizedAccessException`, and `InvalidOperationException` (when `!CanRead` / `!CanWrite`). |
| `MessageBoxResult` / `MessageBoxStatus` | `await window.ShowMessageBoxAsync(options, ct) -> int?` (clicked `MessageBoxButton.Id`, or `null` when dismissed/unavailable). |
| `NativeMenuResult` / `NativeMenuStatus` | `await window.ShowContextMenuAsync(point, items) -> string?` (activated `MenuItem.Id`, or `null`). |
| `ClipboardTextResult`, `ClipboardDataResult`, `ClipboardWriteResult`, `ClipboardReadStatus`, `ClipboardFormats`, `ClipboardFiles`, `ClipboardImage` | Async-only `Window.Clipboard`: `ReadTextAsync() -> Task<string?>`, `WriteTextAsync(value) -> Task<bool>`, `ReadAsync(types) -> Task<TransferData?>`, `WriteAsync(data, intent) -> Task<bool>`, `GetFormatsAsync() -> Task<IReadOnlyList<string>>`. |
| `NotificationResult`, `NotificationServiceResult`, `NotificationStatus`, `NotificationPermission`, `NotificationDelivery`, `NotificationActivationSupport` | `Application.ShowNotificationAsync(Notification) -> Task<bool>`, `RemoveNotificationAsync(id) -> Task<bool>`, `RequestNotificationPermissionAsync() -> Task<bool>`, `Application.CanShowNotifications`. |
| `Platform.OpenUriAsync` returning `PlatformOpenResult` / `PlatformOpenStatus` | `Application.OpenUriAsync(uri, ct) -> Task<bool>`. |
| `TrayIcon.Create(...) -> TrayResult` | `Application.TryOpenTrayIcon(id, options) -> TrayIcon?` (`Application.CanOpenTrayIcon`). |
| `PopupWindow.Open(...) -> PopupResult` and `UpdatePlacement(...) -> WindowOperationResult` | Both return `bool`. |
| `Window.Show`, `Window.Hide`, `Window.BeginMove`, `Window.BeginResize` returning `WindowOperationResult` | All four return `bool`. |
| `OffscreenRenderSession.Open(window) -> OffscreenRenderSessionResult` and `RenderAsync(...) -> Task<OffscreenRenderResult>` | `OffscreenRenderSession.Open(window) -> OffscreenRenderSession?` and `RenderAsync(...) -> Task<WindowCapture?>`. |
| `Window.ApplyPlacement` / `CapturePlacement` / `RestorePlacement` (`WindowPlacementResult`, `WindowOperationResult`) | `ApplyPlacement -> WindowPlacementFields`, `CapturePlacement -> WindowPlacement?`, `RestorePlacement -> bool`. |
| `GpuSurfaceSession` / `ImportTexture` (`GpuSurfaceSessionResult`, `GpuSurfaceImportResult`, `GpuSurfaceStatus`, `GpuSurfaceFrameStatus`) | Direct `GpuSurfaceSession?`, `GpuSurfaceTexture?`, and `bool` returns under `Goo.Embedding`. |
| `Color.TryParse(s) -> Color?`, `Length.TryParse(s) -> Length?`, `VectorPath.TryParse(d) -> VectorPath?` | Standard `bool TryParse(string?, out T)` and `bool TryParse(ReadOnlySpan<char>, out T)` (plus `bool VectorPath.TryParse(string?, double width, double height, out VectorPath)`), matching `IParsable<T>` and `ISpanParsable<T>`. |
| `Color.WithAlpha(...)`, `Color.ToArgb32()` / `ToRgba32()` returning `uint`, `Color.Parse(s, provider)` | `Color.WithAlphaByte(byte)` and `Color.WithOpacity(double)`. `ToArgb32()` and `ToRgba32()` return `int`. `Color.Parse(s, provider)` moved to explicit `IParsable<Color>.Parse`. |
| `Context<T>.TryRead(out T)` | `Context<T>.HasValue` (`bool`) and `Context<T>.ReadOrDefault(fallback)`. |
| `LayoutKey<T>.TryGet(blob, out T)`, `LayoutContext.ChildTrait` / `TryGetChildTrait` | `LayoutKey<T>.Has(blob)` / `Get(blob)` and `LayoutContext.HasChildTrait(index, key)` / `GetChildTrait(index, key)`. |
| `Theme.TryGetColor(key, out Color)` / `TryGetMetric(key, out double)` | `Theme.GetColor(key) -> Color?` and `Theme.GetMetric(key) -> double?`. |
| `ElementHandle.TryGetTextPositionAt` / `TryGetTextCaretRect` / `TryCopyTextRangeRects` | `GetTextPositionAt(point, space) -> TextPosition?`, `GetTextCaretRect(position, space) -> ElementRect?`, `GetTextRangeRects(range, space) -> IReadOnlyList<ElementRect>`. |
| `TextDocument.BeginUndoGroup()` / `EndUndoGroup()` | `using var _ = document.UndoGroup()` returning `UndoGroupScope : IDisposable`. |
| `Painter` save/restore pairs | Scoped `PainterScope : IDisposable` returned by `Painter.Clip(...)` and `Painter.Transform(...)`. |
| Raw `double` millisecond/second durations (`Style.TransitionMs`, `Style.TransitionDelayMs`, `LayoutTransition.DurationMs`, `Anim<T>.Seek(double)`, `EmbeddedWindowHost.RenderFrame(double)`, `Scrollbar.HideDelayMs`, `FadeMs`, `Motion.Tween(ms)`, `Motion.Delay(ms)`, `Window.After(ms)`, `Window.Every(ms)`, `LongPressGesture(ms)`) | `TimeSpan` (`Style.TransitionDuration`, `Style.TransitionDelay`, `LayoutTransition.Duration`, `Anim<T>.Seek(TimeSpan)`, `EmbeddedWindowHost.RenderFrame(TimeSpan)`, `Scrollbar.HideDelay`, `Scrollbar.FadeDuration`, `Motion.Tween(TimeSpan, Easing)`, `Motion.Delay(TimeSpan, spec)`, `Window.After(TimeSpan, Action)`, `Window.Every(TimeSpan, Action)`, `LongPressGesture(changed, TimeSpan)`). |

## 4. `Application`, `Window`, Menus, Input, Backdrops, Icon, and Metrics

| 0.33.x (Before) | 0.34.0 (After) |
| --- | --- |
| `Platform`, `Notifications`, `NotificationService`, `NativeDialogs`, `NativeMenus`, `NativeMenuBar` | Removed. Consolidated onto `Application.*` (`Configure`, `Run`, `Post`, `InvokeAsync`, `Quit`, `AcquireSingleInstance`, `ShowNotificationAsync`, `TryOpenTrayIcon`, `OpenUriAsync`, `IsAccessibilityAvailable`) and `Window` (`MenuBar`, `MenuActivated`, `ShowContextMenuAsync`, `ShowFileDialogAsync`, `ShowMessageBoxAsync`). |
| `NativeMenuItem` and `NativeMenuShortcut` | Renamed to `MenuItem` and `MenuShortcut` (used by `Window.MenuBar`, `Window.ShowContextMenuAsync`, and `TrayOptions.Menu`). |
| `NotificationMessage` | Renamed to `Notification`. |
| `Window.RequestClose()` only (no public unconditional close) | Added `public Window.Close()` which closes unconditionally on the UI thread and bypasses `OnClosing`. `RequestClose()` still invokes `OnClosing`. |
| `Window.Focus`, `Window.Modifiers`, `Window.DragStartDistance`, `Window.SmoothScrolling`, `Window.WheelScrollScale`, `Window.KeyPressed`, `Window.PreviewKeyPressed` | Consolidated onto `Window.Input` (`WindowInput`: `Modifiers`, `PointerPosition`, `PointerButtons`, `EditsText`, `Selection`, `SelectedText`, `DragStartDistance`, `SmoothScrolling`, `WheelScrollScale`, `KeyPressed`, `PreviewKeyPressed`, `MoveFocus`, `ClearFocus`, `SetSelection`, `Execute`). |
| `TransformGestureEvent.Rotation` (`GestureRotationResult`) | `TransformGestureEvent.RotationRadians` (`double?`). |
| `DragData.NativeData` (`TransferData?`), `NativeDataDrop`, `NativeFileDrop`, `NativeFileDrag`, `Window.NativeFileDropEnabled`, `Window.NativeTransferCapabilities`, `Window.LastNative*` | Unified OS drag/drop on `DropTarget` and `DragData.Transfer` (`TransferData?`) + `DragData.OfferedFormats`. |
| `Window.Icon` and `Window.Icons` | Keep only `Window.Icon` (`ImageSource?`). `Window.Icons` removed. |
| `Window.NativeWidth` and `Window.NativeHeight` | Replaced with reactive `Window.Metrics` (`WindowMetrics`: `NativeWidth`, `NativeHeight`, `FramebufferWidth`, `FramebufferHeight`, `DisplayScaleX`, `DisplayScaleY`, `UiScale`), matching `PopupWindow.Metrics` and `Window.MetricsChanged`. |
| `WindowBackdrop.None`, `WindowBackdrop.Blur`, `WindowsBackdropOptions`, `MacOSBackdropOptions`, `WaylandBackdropOptions`, `WindowBackdropMask`, `Window.Transparent`, `Window.IsTransparent` | 4-state `Window.Backdrop` (`WindowBackdrop.Opaque`, `WindowBackdrop.Transparent`, `WindowBackdrop.Blurred`, `WindowBackdrop.Mica`), `Window.BackdropAvailable`, and `Window.BackdropFallbackColor`. |
| `Window.FrameTheme`, `Window.FramePacing`, `Window.CloseDrainMs`, `Window.QueueWorkPending`, `Window.IsInputBlocked`, `Window.InputActivity`, `Window.PresentationAccepted` | Removed. `Window.Topmost` is now `{ get; set; }`. Reactive `Window.SafeAreaInsets` and `Window.KeyboardInsets` (`Edges`) added. |

Async `OnClosing` migration (C# 14 and G#):

```csharp
// C# 14 (0.34.0)
window.OnClosing = () =>
{
    if (!hasUnsavedChanges) return true;
    _ = ConfirmCloseAsync(window);
    return false;
};

static async Task ConfirmCloseAsync(Window window)
{
    var options = new MessageBoxOptions(
        "Unsaved changes",
        "Discard changes and close?",
        MessageBoxIcon.Warning,
        [new MessageBoxButton(1, "Discard", isDefault: true), new MessageBoxButton(2, "Cancel", isCancel: true)]);
    if (await window.ShowMessageBoxAsync(options) == 1)
    {
        window.Close();
    }
}
```

```gsharp
// G# (0.34.0)
window.OnClosing = () -> {
    if !hasUnsavedChanges { return true }
    let _ = ConfirmCloseAsync(window)
    return false
}

async func ConfirmCloseAsync(window Window) Task {
    let options = MessageBoxOptions("Unsaved changes", "Discard changes and close?",
        MessageBoxIcon.Warning, []MessageBoxButton{
            MessageBoxButton(1, "Discard", isDefault: true),
            MessageBoxButton(2, "Cancel", isCancel: true),
        })
    if await window.ShowMessageBoxAsync(options) == 1 {
        window.Close()
    }
}
```

## 5. `Element`, `Style`, `Theme`, `ElementHandle`, Text, and `Virtual`

| 0.33.x (Before) | 0.34.0 (After) |
| --- | --- |
| `Element : Style` inheritance and `Element.BasedOn` | Decoupled. `Element` no longer inherits from `Style`. Elements expose flat style properties directly and take a base style via `Element.Style` (and `Element.DefaultStyle`). `Style.BasedOn` and `Theme.BasedOn` remain `BasedOn`. |
| Order-sensitive `Style.BasedOn` | `Style.BasedOn` is now order-independent. |
| Untyped theme token lookups only | Added typed `ThemeKey<T>` with `theme.With(key, value)`, `theme.Get(key)`, `theme.Get(key, fallback)`, and `theme.Has(key)`. |
| `Theme.Fonts` (`FontSource[]?`) | `IReadOnlyList<FontSource>?`. |
| `FontSource.FaceIndex` (`uint`) | `int` (and `int faceIndex = 0` on `FontSource.FromPath` / `FromMemory`). |
| `ElementHandle.BeginFocusScope(options)` | Renamed to `ElementHandle.FocusScope(options)`. |
| `ElementHandle.Focus()` returning `false` and dropping the request when unmounted | Queues one pending focus request until the next mount and layout and returns `true` (matching `SelectText`). Calling `Blur()` before mount cancels the pending request. |
| Raw `TextInput` callbacks directly on elements | Grouped onto `TextIme` (`OnInput`, `OnComposition`, `OnCompositionCancel`, `OnCandidates`). |
| `TextStyleSpan`, `RichTextClipboard`, `RichTextResult`, `RichTextStatus` | `TextStyleSpan` renamed to `TextStyleRange`. `RichTextClipboard` / `RichTextResult` / `RichTextStatus` removed. Added `TextEditor.RichTextLayer`, `Text.Measure`, `TextSpan.OnClick`, and `TextSpan.OnClickAsync`. |
| `TextDocument.ApplyTransaction(TextChange[])` and `TextPresentationLayer.ApplyTransaction(TextChange[], IReadOnlyList<TextStyleRange>)` | Both accept `IReadOnlyList<TextChange>`. |
| Manual `VirtualSource` / `VirtualState` for standard lists | Added `Virtual.List(count, itemExtent, renderItem, axis = Vertical)` (fixed and `Func<int, double>` variable-extent overloads) plus matching `Virtual(...)` constructors. |

## 6. `ImageSource`, `DynamicImageSource`, `Svg`, and `Painter`

| 0.33.x (Before) | 0.34.0 (After) |
| --- | --- |
| `ImageSource.Load` / `LoadAsync` / `Decode` / `LoadThumbnail` | Replaced with `ImageSource.FromFile`, `FromBytes`, `FromStream`, and `FromAsync` plus `ImageDecodeOptions.TargetWidth` and `ImageDecodeOptions.TargetHeight`. |
| `ImageSourceProvider`, `ImageSourceCache`, `ImageSourceLease`, `AsyncImageSource`, `ImageVariant`, `ImageVariantMatch`, `ImageColorProfile`, `ImageDecodeStatus` | Removed. Unified under `ImageSource` (`FromBytes`, `FromFile`, `FromStream`, `FromAsync`, `TryDecode`, `Transfer`, `Crop`, `Resize`, `SavePng`, `EncodePng`). |
| `ImageLimitException : Exception` | `public sealed class ImageLimitException : IOException` (exposes `Width` and `Height`) thrown by `FromBytes`, `FromFile`, and `FromStream` when `ImageDecodeOptions` budgets are exceeded. |
| `DynamicImageSource : ImageSourceProvider` | `DynamicImageSource : ImageSource`. `DynamicImageSource(initial, takeOwnership = false)` and `Publish(source, takeOwnership = false)` now **borrow** `source` by default instead of disposing it. Pass `takeOwnership: true` only when transferring ownership of a temporary `ImageSource`. |
| `Svg` with child container plumbing | Leaf `Svg` element. |
| Custom vector drawing via `VectorPath` only | Immediate-mode 2D `Painter` on `Shape` (`Fill`, `Stroke`, `Text`, `Image`, `Clip`, `Transform`, `Opacity`). |

## 7. `Goo.Audio`, `Goo.Android`, and `Goo.Wasm`

| 0.33.x (Before) | 0.34.0 (After) |
| --- | --- |
| `SoundPlayer.TryOpen(...) -> SoundOpenResult` (`SoundOpenStatus`) | `SoundPlayer.TryOpen(...) -> SoundPlayer?`. |
| `SoundPlayer.TryPlay(...) -> SoundPlayResult` (`SoundPlayStatus`) | `SoundPlayer.TryPlay(...) -> SoundPlayback?`. |
| `SystemSounds.TryPlay(sound) -> SystemSoundStatus` | `SystemSounds.TryPlay(sound) -> bool`. |
| `SoundOutputDevices.Status` (`SoundDeviceStatus`) | Removed. Check `Devices.Count`. |
| `SoundSource.DurationSeconds` (`double`) | `SoundSource.Duration` (`TimeSpan`). |
| `Goo.Android.AndroidDocuments` / `AndroidNotifications` | Removed. Use cross-platform `Window.ShowFileDialogAsync` (`PickedFile`) and `Application.*` notification APIs. |
| `BrowserWindowHost` synchronous clipboard methods (`ReadClipboardText`, `WriteClipboardText`, `QueryClipboardFormats`, `ReadClipboardDataAsync`) | Async methods `ReadClipboardTextAsync`, `WriteClipboardTextAsync`, `ReadClipboardAsync`, `WriteClipboardAsync`, `GetClipboardFormatsAsync`, plus `ShowFileDialogAsync` and `CanPickFiles`. |

## Multi-Language CLR Interop Quick Reference (0.34.0)

- **C# 14**:
  - Pass lambdas, method groups, and `Func<Task>` directly (`new Button(SaveAsync, new Text("Save")) { Padding = 10 }`) with no `Callback` cast and no `CS0747` initializer errors.
  - Use `State<T>`, `Cell.Observe(vm)`, and `Cell.ObserveCollection(items)` for reactive state.
  - Subclass `View` for stateless views and `Cell` / `Cell<TProps>` with `Cell.Mount<TProps, TCell>(props, key)` and `readonly record struct` props for stateful views.
  - Pass `IReadOnlyList<T>` (`T[]`, `List<T>`, collection expressions `[...]`) to `Theme.Fonts`, `TextDocument.ApplyTransaction`, `Window.MenuBar`, and `TrayOptions`, and rely on zero-alloc `[ParamCollection] ReadOnlySpan<T>` constructors for `Column`, `Row`, `Container`, `Portal`, `Button`, `Text`, gradients, `Grid`, and `MenuItem.Submenu`.
- **F#**:
  - Pass `fun` directly instead of `Callback.From(...)`. Handlers written as `task { ... }` need `Func<Task>(...)`.
  - Pass children directly to variadic `Row(...)`, `Column(...)`, `Container(...)`, `Portal(...)`, and `Button(...)` without `:> Blob` upcasts, and pass pixel doubles directly to `Edges(12.0, 16.0)`.
  - Use `this.Dispatch(this.Props.OnChange, next)` / `this.DispatchAsync(...)` inside `Cell<'TProps>` so parent `Cell` fields auto-rebuild reliably.
  - Match nullable returns (`Option.ofObj` / `Option.ofNullable`) for `ShowMessageBoxAsync`, `ShowContextMenuAsync`, `TryOpenTrayIcon`, `SoundPlayer.TryOpen`, and `SoundPlayer.TryPlay`.
- **Visual Basic**:
  - Pass `Sub() count.Value += 1` directly to `Button` and `OnClick` handlers without `Callback.From`.
  - Use `TimeSpan.FromMilliseconds(200)` for `Cell.After`, `Window.Every`, `Motion.Tween`, and `Scrollbar.HideDelay`.
  - Use `New MenuItem("save", "Save", MenuShortcut.Primary("S"))` and `window.Metrics.NativeWidth`.
- **PowerShell**:
  - Pass scriptblocks directly to `[Action]` / `[Func[KeyEvent, bool]]` parameters without `[Callback]`.
  - Use `[TimeSpan]::FromMilliseconds(250)`, `[WindowBackdrop]::Blurred`, `[MenuItem]::new(...)`, and `$window.Close()` for unconditional shutdown.

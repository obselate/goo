# Migrating Goo Apps from 0.32.13 to 0.33.0

This guide is written so you can hand it directly to an AI coding agent to port a Goo `0.32.13` application (G#, C#, F#, Visual Basic, or PowerShell) to `0.33.0` and delete old `0.32.13` workarounds.

## Agent Porting Playbook

Execute these steps in order:

1. **Update package references and target frameworks**:
   - Bump `Goo`, `Goo.Audio`, `Goo.Android`, `Goo.Accessibility`, and `Goo.DevTools` to `0.33.0`.
   - Delete any `<PackageReference Include="Goo.SoftwareRenderer" />` entry and remove Mesa Lavapipe or `vk_icd.json` deployment scripts. `Goo 0.33.0` includes a built-in CPU software renderer with automatic Vulkan failover.
   - Check `Goo.Widgets`: pre-`0.33.0` `Goo.Widgets` packages (`0.2x` or `0.32.x`) are binary-incompatible with `Goo 0.33.0` and collide with the new core `Goo.Theme` type. Either upgrade to a `0.33`-compatible `Goo.Widgets` release when available or replace simple controls with core `0.33.0` `Button`, `TextEntry`, `TextEditor`, `Portal`, `Virtual`, and `Theme`.
   - Desktop and Android packages now multi-target `net10.0` and `net11.0` (`net10.0-android` and `net11.0-android`). Windows supports both `win-x64` and `win-arm64`.
2. **Run a repository-wide symbol audit**:
   ```sh
   rg -n --glob '*.{gs,cs,fs,vb,ps1,psm1,gsproj,csproj,fsproj,vbproj}' \
     'Goo\.SoftwareRenderer|Goo\.Svg|Goo\.RichText|Goo\.Gestures|Goo\.Images|Goo\.Printing|Goo\.SpellCheck|State\[|State<|State\(Of|InputChanged|InvokeInputCallback|KeyBindings?|BeginPress|EndPress|AnimateValue|OpacityAnim|TranslateAnim|ScaleAnim|BackgroundColorAnim|BorderColorAnim|ColorAnim|Length\.Pixels|Length\.Calc|\bPercent\(|PanelTransform|ImageFit|ShapeFit|VectorAsset|VectorNode|VectorPaint|VectorStroke|PathBuilder|DashPattern|\bSpacer\b|\bSized\b|\bEach\b|ScrollbarVisibility[XY]?|Window\.DragRegion|Window\.MaximizeButton|RequestCapture|PollCapture|Placement\.Restore|CancelFileDialog|AcquireNativeDialogOwner|FromNormalized|ImageDecodeLimits|DecodeColorManaged|LoadFileColorManaged|ImageVariants|AccessibilityAttachment|ExternalImage|TextCommandEvent|PrimaryShift|Key\.D0|Controlled\s*[:=]|GOO_VK_DIAGNOSTICS|GOO_VK_STARTUP_REPORT|GOO_FRAME_PROFILE|GOO_PROFILE_START'
   ```
3. **Update namespaces** (`Goo`, `Goo.Embedding`, `Goo.Audio`, `Goo.Android`, `Goo.Wasm`).
4. **Migrate `Cell`, state, `Callback`, `Observable`, and `Cell.Mount` argument order** (`key` moved last).
5. **Migrate `Style`, `Theme`, `Color`, `Length`, `Edges`, alignment enums, `Transform`, `ContentFit`, and `Scrollbar`**.
6. **Migrate `Shape`, `Painter`, `Paint`, `Stroke`, `SvgSource`, `Svg`, `Image`, and `AnimatedStyle`**.
7. **Migrate input, keyboard shortcuts, `TextEntry`, `TextEditor`, `VirtualItem` content keys, and `Window` APIs**.
8. **Delete obsolete `0.32.13` workarounds** listed in the next section.
9. **Build and verify**:
   - Build with `-c Release -p:TreatWarningsAsErrors=true` (zero warnings, zero errors).
   - Exercise real UI interactions, scrolling, focus, and resize under `goo dev --project App.gsproj` or verify scenes with `goo render App.gsproj --scene NAME --size 1280x720 --settle --out frame.png`.

## Workarounds to Delete Immediately

Delete these `0.32.13` workarounds instead of porting them:

| Old 0.32.13 workaround | 0.33.0 replacement |
| --- | --- |
| Manual `KeyBindings` + `ElementHandle.BeginPress()` / `EndPress(true)` to make core `Button` respond to Enter or Space | Delete. `Button` activates on Enter, KeypadEnter, and Space (with Escape cancel while held) out of the box. |
| `InvokeInputCallback(...)` in `Cell[T]` to force parent rebuilds | Delete. `Callback` and `Callback[T]` capture the declaring parent `Cell` and rebuild it automatically. |
| `State[T]` / `State<T>` field wrappers on local `Cell` fields | Replace with plain fields on the `Cell`. `Callback` auto-rebuilds the owning `Cell` (call `SkipRebuild()` to suppress). Use `Observable` for shared cross-cell stores. |
| Manual model events + `IDisposable` unsubscribe plumbing for cross-cell state | Subclass `Observable` and use `Track`, `Set`, `Notify`, and `Post`. Readers auto-subscribe during `Build` and auto-unsubscribe on unmount. |
| `Goo.SoftwareRenderer` NuGet package, bundled Mesa Lavapipe, and `vk_icd.json` hacks | Delete. `Goo` includes a built-in SIMD CPU software renderer with automatic Vulkan failover under `Application.Renderer = RendererPreference.Automatic`. |
| `Window.DragRegion(...)` and `Window.MaximizeButton(...)` wrappers | Set `DragsWindow: true` on `Container`/`Row`/`Column` and `MaximizesWindow: true` on `Button`. |
| `window.RequestCapture()` + `window.PollCapture()` frame-pump loops | Replace with `await window.CaptureAsync()` (`WindowCapture.SavePng`, `EncodePng`, `ToImageSource`). |
| `while (!task.IsCompleted) session.Service()` loops around standalone `OffscreenRenderSession.RenderAsync` | Delete. Standalone `RenderAsync` auto-services itself. Pass `settle: true` on `OffscreenRenderOptions` for multi-pass layout or virtualization. |
| Child container chips inside text just to paint inline backgrounds | Use `TextSpan(text, Style{ BackgroundColor: ... })`. |
| Offscreen gradient overlay layers for scroll-edge or truncated text fades | Use `OverflowFade: Edges...` on scroll containers and `TextTrimming.Fade` on `Text`. |
| `async void` event handlers in C# or `Async Sub` in Visual Basic | Use `async Task` / `Async Function ... As Task`. `Callback` wraps `Func<Task>`, resumes on the UI thread, rebuilds on `await` and completion, and routes faults to `Cell.OnError`. |

## 1. Namespaces, Packages, and Removed Subsystems

Shipped public namespaces are locked to exactly five namespaces: `Goo`, `Goo.Embedding`, `Goo.Audio`, `Goo.Android`, and `Goo.Wasm`.

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| `import Goo.Svg` (`Svg`, `SvgParseException`) | `import Goo` (`SvgSource`, `Svg`, `SvgParseException`) |
| `import Goo.RichText` (`RichText*`) | `import Goo` |
| `import Goo.Gestures` (`PanGesture`, `DoubleTapGesture`, `LongPressGesture`, `TransformGesture`, etc.) | `import Goo` |
| `import Goo.Images` (`ImageVariants`, `ImageVariant`, `ImageAssetResult`, `ImageAssetStatus`) | `import Goo` (`ImageVariant`, `ImageVariantMatch`, `ImageSourceCache.LoadVariantAsync`) |
| `Goo.Audio` types in namespace `Goo` (`SoundPlayer`, `SoundSource`, `SystemSound`, etc.) | `import Goo.Audio` (all audio types moved to namespace `Goo.Audio`) |
| `Goo.AndroidNotifications` in namespace `Goo` | `import Goo.Android` (`Goo.Android.AndroidNotifications`) |
| `EmbeddedWindowHost`, `PlatformInput`, `NativeWindowHandle`, `NativeWindowKind`, `AccessibilityAdapter`, `NativeAccessibilityAdapter`, `AccessibilityTree`, `AccessibilityNode`, `AccessibilityRelationshipIds` in `Goo` | `import Goo.Embedding` (authoring `Accessibility` types stay in `Goo`) |
| `Goo.SoftwareRenderer` package | Removed. Built-in CPU software renderer in `Goo` (`Application.Renderer`, `RendererPreference`, `Application.GraphicsUnavailable`, `Window.SupportsShaders`) |
| `Goo.Printing.*` and `Goo.SpellCheck.*` | Removed |
| `Goo.Accessibility` `osx-x64` runtime | Removed (`linux-x64`, `win-x64`, `osx-arm64` remain) |

## 2. Element Hierarchy, Tree, Layout, and Virtualization

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| `Blob : Style` (open hierarchy with style props on `Blob`) | `Blob : object` (closed) -> `abstract class Element : Blob` -> sealed concrete elements (`Container`, `Row`, `Column`, `Button`, `Text`, `TextEntry`, `TextEditor`, `Image`, `GpuSurface`, `Shape`, `Svg`, `Portal`, `Virtual`) |
| `Spacer()` | `Container{ Flex: 1 }` (or `FlexGrow: 1`) or parent `JustifyContent` |
| `Sized(build)` / `Blob.Sized(key, build)` | Flex/grid layout (`Flex`, `Grid.AutoFit`, `Grid.AutoFill`) or `ElementHandle.MetricsChanged` |
| `Each(...)` / `Blob.Each(...)` | Standard `for` loops or collection spreads with `Key` |
| `blob.SetLayoutTrait(key, val)` / `WithLayoutTrait` / `TryGetLayoutTrait` / `ClearLayoutTrait` | `key.Set(child, val)` / `key.Get(child)` / `key.TryGet(child, out val)` / `key.Clear(child)` on `LayoutKey[T]` (preserves concrete `TBlob`) |
| `Window.DragRegion(container)` / `Window.MaximizeButton(button)` | `Container{ DragsWindow: true }` (also on `Row`/`Column`) and `Button{ MaximizesWindow: true }` |
| `Portal` without `FocusScope` on regular containers | `Container`, `Row`, and `Column` accept `FocusScope`. `Portal.Children` is `{ get; set; }`, plus `Portal.HitTestSelf` and `Portal.Layout`. |
| `Virtual{ Source: src }` with mismatched `Content.Key` | `Virtual(src)` ctor added. **Critical runtime rule**: `VirtualItem.Content.Key` must be `nil` or strictly equal to `VirtualItem.Key`. Passing a different non-null `Content.Key` (such as `VirtualItem{ Key: id, Content: Row{ Key: "row-" + id } }`) throws `InvalidOperationException`. |

Example `VirtualItem` key fix:

```gsharp
// 0.32.13 (throws InvalidOperationException in 0.33.0)
output.Add(VirtualItem{
    Key: row.Id,
    Index: i,
    X: 0.0,
    Y: float64(i) * 24.0,
    Width: viewport.Size.Width,
    Height: 24.0,
    Content: Row{ Key: "tree-row-" + row.Id, Text(row.Label) },
})

// 0.33.0 (either omit Content.Key or make both keys identical)
let key = "tree-row-" + row.Id
output.Add(VirtualItem{
    Key: key,
    Index: i,
    X: 0.0,
    Y: float64(i) * 24.0,
    Width: viewport.Size.Width,
    Height: 24.0,
    Content: Row{ Key: key, Text(row.Label) },
})
```

## 3. Cells, State, `Observable`, `Callback`, Props, and Error Boundaries

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| `public override func Build() Blob` | `protected override func Build() Blob` (`Cell` and `Cell[T]` are `abstract`; `Build`, `Rebuild`, `Post`, `After`, `Every`, `Animate`, `Run`, `RunBackground` are `protected`) |
| `override func Build(input MyProps) Blob` and `InputChanged(input)` | `protected override func Build() Blob` reading `Props`, `protected override func PropsChanged(previous MyProps)`, and optional `protected override func ShouldRebuild(previous MyProps, next MyProps) bool` |
| `Cell.Mount[MyCell](key, factory)` / `Cell.Mount[TProps, MyCell](key, props)` / `Cell.Mount[TProps, MyCell](key, props, factory)` | Trailing optional `key`: `Cell.Mount[MyCell](key = nil)`, `Cell.Mount[MyCell](factory, key = nil)`, `Cell.Mount[TProps, MyCell](props, key = nil)`, `Cell.Mount[TProps, MyCell](props, factory, key = nil)` |
| `private let count State[int32] = State[int32](0)` + `count.Value = count.Value + 1` | `private var count int32` + `OnClick: () -> count += 1` (`State[T]` and `Application.VerifyState` removed) |
| `InvokeInputCallback(Props.OnSave)` | Call `Props.OnSave.Invoke()` or pass `Props.OnSave` directly (`Callback` rebuilds its declaring parent `Cell`; call `SkipRebuild()` in a local wrapper if you do not mutate local fields) |
| Manual `Action` / `Action[T]` event props | `Callback` / `Callback[T]` structs with implicit `Action`, `Func[Task]`, and `Callback.Bind(target, [arg,] handler)` for zero-closure handlers |
| Dedicated `Cell` class for tiny reactive subtrees | `Cell.Scope(() -> ...)` or `Cell.Scope(value, v -> ...)` |
| Manual `Latest("op")` + `try/catch` around background work | `Run(async (token CancellationToken) -> { ... }, latest: "op")` and `RunBackground((token CancellationToken) -> { ... }, latest: "op")` |
| Uncaught UI exceptions terminating the app | `protected override func OnError(error Exception, source Cell) Blob?` + `Retry()` |
| `Context[T]()` / `Context[T].Window` | `Context[T](defaultValue)` + `TryRead(out value)` + `Clear(window)` + `Scope(value, build, key = nil)`. Use `Window.Current` instead of `Context[T].Window`. |

Before and after `Cell[TProps]` + `Observable`:

```gsharp
// 0.32.13
class CounterCell : Cell[CounterProps] {
    private let clicks State[int32] = State[int32](0)

    protected override func Build(input CounterProps) Blob -> Column{
        Height: Percent(100),
        Text("${input.Title}: ${clicks.Value}"),
        Button{
            OnClick: () -> {
                clicks.Value = clicks.Value + 1
                InvokeInputCallback(input.OnIncrement)
            },
            Text("Add"),
        },
    }
}
// Mount in 0.32.13: Cell.Mount[CounterProps, CounterCell]("counter", props)
```

```gsharp
// 0.33.0
class CounterStore : Observable {
    private var total int32
    public prop Total int32 {
        get -> Track(ref total)
        set -> Set(ref total, value)
    }
}

class CounterCell : Cell[CounterProps] {
    private var clicks int32

    protected override func Build() Blob -> Column{
        Height: Length.Percent(100),
        Text("${Props.Title}: ${clicks}"),
        Button(() -> {
            clicks += 1
            Props.OnIncrement.Invoke()
        }){ Text("Add") },
    }
}
// Mount in 0.33.0: Cell.Mount[CounterProps, CounterCell](props, "counter")
```

## 4. Style, `Theme`, `Color`, `Length`, `Edges`, Alignment, `Transform`, `ContentFit`, Shadows, and `Scrollbar`

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| Package-level `Percent(v)`, `Em(v)`, `Rem(v)`, `Vw(v)`, `Vh(v)` and `Length.Pixels(v)` | `Length.Px(v)`, `Length.Percent(v)`, `Length.Em(v)`, `Length.Rem(v)`, `Length.Vw(v)`, `Length.Vh(v)`, `Length.Vmin(v)`, `Length.Vmax(v)`, `Length.Auto`, `Length.MinContent`, `Length.MaxContent`, `Length.FitContent(Length.Px(v))` |
| Mixed-unit calc expressions (`Percent(100) - Rem(2)`, `Length.Em(1) + 4`) | Removed. Mixing units with `+` or `-` throws `ArgumentException` (`Length` is now 8 bytes). Replace with flex (`Flex: 1`), `Padding`, `Margin`, or `Grid`. `Length.FitContent` requires a finite `Px` limit. |
| `Color.R/G/B/A` (`float32`), `Color.FromNormalized(r, g, b, a)`, `Color.TryParse(s) -> Color?` | 4-byte `Color` (`byte` `R/G/B/A`), `Color.FromVector4(Vector4(r, g, b, a))`, `Color.TryParse(s, out var c) -> bool`, `Color.Hex(0xRRGGBB, alpha)`, `Color.Hsl(...)`, `Color.Oklch(...)`, `Color.Lerp(a, b, t)`, `WithAlpha(byte \| double)` |
| `AlignItems.FlexStart`/`FlexEnd`, `AlignSelf.FlexStart`/`FlexEnd`, `AlignContent.FlexStart`/`FlexEnd`, `JustifyContent.FlexStart`/`FlexEnd` | `.Start` and `.End` on all four enums |
| `PanelTransform` | `Transform` |
| `ImageFit` and `ShapeFit` | Unified `ContentFit` (`Contain`, `Cover`, `Fill`, `None`) |
| `BoxShadow` / `TextShadow` with `Length` offsets and `[]BoxShadow` | `double` (`float64`) offsets/blur/spread (`BoxShadow(x, y, blur, color, spread = 0, inset = false)`) and `IReadOnlyList[BoxShadow]` |
| `Scrollbar{ Track: Container{...}, Thumb: Container{...} }` and `Style.ScrollbarVisibility` / `ScrollbarVisibilityX` / `ScrollbarVisibilityY` | Removed `Track`/`Thumb` slots and `ScrollbarVisibility*` on `Style`. Configure `Scrollbar` directly (`Visibility`, `ReserveSpace`, `Thickness`, `ThumbThickness`, `Radius`, `Inset`, `HitThickness`, `MinThumbLength`, `ThumbColor`, `ThumbHoverColor`, `ThumbActiveColor`, `TrackColor`, `TrackHoverColor`, `HideDelayMs`, `FadeMs`) or presets `Scrollbar.Default`, `Scrollbar.Always`, `Scrollbar.Gutter`, `Scrollbar.Hidden`. |
| `Goo.Widgets.Theme` required for app theming | Core `Goo.Theme : Style` (`Window.Theme`, `Window.ThemeMode`, `Theme.Dark`, `Theme.HighContrast`, `Theme.Read()`, `Theme.Scope`, `Theme.Classes`, `Element.Class`, `Element.DefaultStyle`, per-element style slots) |
| `Edges{ Left: 12, Right: 12 }` | Also supports `Edges.Horizontal(12)`, `Edges.Vertical(8)`, `Edges.Only(top: 4)` (and `Edges[T].Only(...)`) |

## 5. Motion and GPU Animated Paint

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| `AnimateValue(initial)` + `OpacityAnim`, `TranslateAnim`, `ScaleAnim`, `BackgroundColorAnim`, `BorderColorAnim`, `ColorAnim`, `OutlineColorAnim`, `TextStrokeColorAnim` | Unified `protected Animate(initial, onChange = nil, converter = nil)` + `Animated: AnimatedStyle{ Opacity: a, Translate: t, Rotate: r, Scale: s, BackgroundColor: bg, Fill: f, Stroke: st, StrokeStart: s0, StrokeEnd: s1, DashOffset: d, ... }` (28 GPU-animated channels with zero `Cell` rebuilds) |
| `anim.Running` | `anim.IsRunning` (`anim.Seek(TimeSpan)` and `TimeSpan` overloads on `Motion.Tween`/`Delay`/`LayoutTransition` added) |

## 6. Vectors, `Shape`, `Painter`, `Svg`, and `Gradient`

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| `import Goo.Svg`, `let icon = Svg.Load(path)`, `icon.Render(width: 24, height: 24)` (`VectorAsset`, `VectorNode`, `VectorNodeStyle`) | `import Goo`, `let icon = SvgSource.Load(path)` (or `SvgSource.Parse(xml)`), `Svg{ Source: icon, Width: 24, Height: 24, Fit: ContentFit.Contain }` |
| `PathBuilder`, `VectorPaint`, `VectorStroke`, `DashPattern` | `Painter` (`Shape((Painter p, LayoutSize size) -> ...)`), `Paint` (`Paint(color)`, `Paint(gradient)`, `Paint.CurrentColor`), `Stroke` (`Stroke.Solid(paint, width, ...)`, `Stroke.Dashed(paint, width, dashes, ...)`), `Shape.Circle()`/`Ring()`/`Arc()`/`Rect()`/`FromPath(...)`, `VectorPath.Parse`/`TryParse` |
| `BackgroundColor` / `BorderWidth` / `BorderColor` / `BorderRadius` on `Shape` | Compile-time error (`@Obsolete(..., true)`) and runtime throw if inherited via `BasedOn`. Use `Shape.Fill`, `Shape.Stroke`, `Shape.CornerRadius`, `Shape.StrokeStart`, `Shape.StrokeEnd` (or `Style.ShapeFill`, `ShapeStroke`, `ShapeCornerRadius`). |
| Custom `Gradient` implementations | Closed `abstract class Gradient` (`LinearGradient`, `RadialGradient`) with variadic `GradientStop` ctors |

## 7. Input, Shortcuts, Focus, Text, and Accessibility

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| `KeyBinding` and `Blob.KeyBindings` | Removed. Use `OnKeyDown` / `OnKeyUp` (`Func[KeyEvent, bool]?`) with `e.Is(Key.S, KeyModifiers.Primary)` and return `true` when handled. |
| `KeyModifiers{ Super: true }`, `KeyModifiers.PrimaryShift`, `modifiers.Shift`, `Key.D0` | 1-byte flags struct: `KeyModifiers.Super`, `KeyModifiers.Primary \| KeyModifiers.Shift`, `modifiers.HasShift`/`HasCtrl`/`HasAlt`/`HasSuper`/`HasPrimary`, `Key.Number0`..`Key.Number9`. |
| `TextEntry{ Value: text, Controlled: true }` | `Controlled` removed. `Value == nil` is uncontrolled (seeded by `DefaultValue`), `Value != nil` is controlled. `TextEntry(value, onChange)` ctor added. |
| `TextEditorController.OnCommand` (`Action[TextCommandEvent]?`), `controller.Focus()`/`Blur()`/`OnSubmit` | `TextEditor(controller)` and `TextEditorController(initialText)` ctors, `TextEditor.AcceptsTab` (default `true`), `OnCommand` is `Func[TextCommand, bool]?` (`TextCommandEvent` removed). Use `ElementHandle.Focus()` and `TextEditor.OnSubmit`. |
| `handle.TryGetTextPositionAt(pt, space, out pos)` / `TryGetTextCaretRect(pos, space, out rect)` / `TryCopyTextRangeRects(range, space, dest, out req)` | `space` moved to optional trailing parameter (`= TextCoordinateSpace.Window`), plus `GetTextRangeRects(range, space = Window)`. |
| `FocusScope.Dispose(restoreFocus)` | `FocusScope.Close(restoreFocus = true)` and `Dispose()`. `FocusScopeOptions` is now a `struct`. |
| `AccessibilityAttachment{ Target: ..., Content: ... }` | `Accessibility.Attach(content, target, relationships = nil, required = false, invalid = false)` |

## 8. Images, `GpuSurface`, Window, Desktop Integration, and Diagnostics

| 0.32.13 (Before) | 0.33.0 (After) |
| --- | --- |
| `ImageDecodeLimits`, `ImageDecodeResult`, `DecodeColorManaged`, `LoadFileColorManagedAsync` | `ImageDecodeOptions` (`ColorManaged = true` by default), `ImageSource.Load`/`LoadAsync`/`Decode`/`TryDecode`/`LoadThumbnail`/`Crop`/`Resize`/`SavePng`, `DynamicImageSource`, `ImageSourceCache.LoadVariantAsync` |
| `ExternalImage*` / `VulkanExternalImageDescription` | `GpuSurface` element + `window.CreateGpuSurfaceSession()` (`GpuSurfaceSession`) |
| `Window.IconPng` / `IconPngs` (`[]byte`) | `Window.Icon` (`ImageSource?`) and `Window.Icons` (`IReadOnlyList[ImageSource]?`) |
| `window.RequestCapture()` + `PollCapture()` + `CaptureCompleted` | `await window.CaptureAsync(cancellation, reusable)` (`WindowCapture.Width`/`Height`/`RowBytes` are `int32`, added `IsDegraded`, `SavePng`, `EncodePng`, `ToImageSource`) |
| 5-arg `OffscreenRenderOptions(size, pxW, pxH, bg, maxBytes)` + manual `session.Service()` | `OffscreenRenderOptions(size, scale = 1, background = Transparent, maxBytes = 128 MiB, settle = false)` or `OffscreenRenderOptions.FromPixels(...)`. Standalone `RenderAsync` auto-services itself. |
| `Placement.Restore(window, saved)` | `window.RestorePlacement(saved)` |
| `TrayIcon.Create(window, TrayOptions{ Id, Width, Height, Rgba, Tooltip, Menu })` | `TrayIcon.Create(window, id, TrayOptions(icon \| icons, tooltip, menu))` |
| `Window.TitlebarDoubleClicked` (`Action[WindowTitlebarEvent]?`) | `Func[Point, bool]?` (`WindowTitlebarEvent` removed) |
| `window.CancelFileDialog()`, `AcquireNativeDialogOwnerAsync` | Removed. Pass a `CancellationToken` to `window.ShowFileDialogAsync(...)`. |
| `GOO_VK_DIAGNOSTICS`, `GOO_VK_STARTUP_REPORT`, `GOO_FRAME_PROFILE`, `GOO_PROFILE_START` | Removed. Use `VulkanDrivers.StartupReportPath`, `Application.Renderer`, and DevTools (`goo dev --inspector`). |

## Multi-Language CLR Interop Quick Reference (0.33.0)

- **C#**:
  - Override `protected override Blob Build()` and read `Props` on `Cell<TProps>`.
  - Use collection initializers on `Container`, `Row`, `Column`, `Button`, and `Portal` (`new Column { Gap = 8, new Text("Hi"), new Button((Callback)(() => count++)) { new Text("Add") } }`).
  - Pass `async Task` methods directly to `Callback` (`new Button(Callback.From(LoadAsync))` or `OnClick = LoadAsync`).
  - Mount with trailing key: `Cell.Mount<MyProps, MyCell>(props, "my-key")`.
- **F#**:
  - Override `override this.Build()` (protected override in IL) and pass child arrays upcast to `Blob` (`[| Text("Hi") :> Blob; Button(Callback.From(fun () -> count <- count + 1)) :> Blob |]`).
  - Use `Length.Percent(100.0)`, `Edges.Horizontal(12.0)`, `Scrollbar.Always`, and `Callback.From(...)`.
- **Visual Basic**:
  - Override `Protected Overrides Function Build() As Blob` and read `Props` on `Cell(Of TProps)`.
  - Use `Callback.From(Sub() count += 1)` or `Callback.From(AddressOf RefreshAsync)` where `RefreshAsync` returns `Task`.
  - Use `Length.Px(320)`, `Scrollbar.Always`, `New FocusScopeOptions(modal:=True)`, and `Cell.Mount(Of TProps, TCell)(props, "key")`.
- **PowerShell**:
  - Override `[Blob] Build()` reading `$this.Props`, mount via `[Cell]::Mount[TProps, TCell]($props, 'key')`, and bind shortcuts with `$ev.Is([Key]::L, [KeyModifiers]::Primary, $false)`.
  - Use `[Length]::Px(16)`, `[Scrollbar]::Always`, `[Callback]`, and `[FocusScopeOptions]::new($true, $true, $null)`.

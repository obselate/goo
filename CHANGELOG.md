# Changelog


## 0.34.3 - 2026-12-25

### What may look different

Check these after you update.

- **Strokes on `Shape` and `Painter.Path`:** Widths and dashes are now always in logical pixels. A path drawn larger than its view box gets a thinner stroke than before, and a smaller one gets a thicker stroke. Set the width you want to see. `Svg` strokes did not change.
- **Rounded `Shape` corners:** Corners are now true circle arcs. `Shape.Capsule` is a pill instead of an ellipse, and sharp tips such as those on `Shape.Star` look rounder at the same `CornerRadius`.
- **Inset shadows on `Shape`:** They now stay inside the shape and under its stroke.
- **`FontSize` units:** Percentages and viewport units now throw `ArgumentOutOfRangeException`. Use `Px`, `Em`, or `Rem`.
- **Single-corner radius units:** `BorderTopLeftRadius` and the other three corners now accept only layout units (`Px`), like `BorderRadius`. Other units throw.
- **Fonts on Windows:** Semibold default text is now Segoe UI instead of Arial Bold, and default text from weight 800 is Segoe UI Black instead of Bold. Named fonts such as Georgia now show bold and italic. Text can take a different width and wrap in a new place.
- **Fonts on macOS:** Default text that is not normal weight is now the system font instead of Arial.
- **`BackdropBlur` in the browser:** It now draws. Before, it stopped the whole app from drawing.
- **Offscreen images:** `goo render` and `OffscreenRenderSession` now include `Portal` content and scrims, so saved reference images may need an update.

### Added

- `HeadlessWindowHost` in `Goo.Embedding` runs a window without a display, so tests can click, type, find elements, and picture the result.

### Changed

- The Goo plugin for coding agents runs the newest `Goo.DevTools` instead of a pinned version.

### Fixed

- The `Goo.Accessibility` NuGet description says what the package does instead of naming an internal class.
- Ship the AccessKit library for Intel Macs (`osx-x64`) in `Goo.Accessibility`. Native accessibility was unavailable there.
- Android apps start on devices and emulators without usable Vulkan 1.3. Goo draws them with its built-in CPU renderer, as on desktop. Existing apps should set `android:required="false"` on the Vulkan `uses-feature` entries in `AndroidManifest.xml`, or Google Play keeps hiding them from those devices.
- NativeAOT and trimmed publishes of Goo apps no longer print trim or AOT warnings that come from Goo.
- Async handlers in embedded windows resume on the window's thread when the host's `SynchronizationContext` runs posts on other threads. Tests that await a handler under xUnit or NUnit no longer resume off the window thread or throw `Cell.Rebuild ran on thread 5 instead of window owner thread 2`.
- `Window.CaptureAsync` returns a picture for windows attached to an `EmbeddedWindowHost`. It always returned nil.
- Stop the first frame of an offscreen render from sometimes hanging on the GPU.
- `Window.IsFocused` stays false when Windows refuses to bring the window to the front. `RequestActivation` made it true.
- Draw `Portal` content and scrims in `goo render` and `OffscreenRenderSession` images. They were missing.
- Render at the declared window size when `goo render` has no `--size`. It crashed with `ArgumentOutOfRangeException`.
- Reject percentages and viewport units in `FontSize`, and percentages, `Em`, `Rem`, and viewport units in the single-corner border radii. They were accepted since 0.33.0 and text could disappear.
- Exit `goo` with code 1 when an operation fails. Code 2 now means invalid arguments only. JSON errors name the failure, for example `target-not-found`, instead of `invalid-argument`.
- Answer `goo_context` for a repository checkout on Windows. The MCP server waited 25 seconds and then failed.
- Stop a stray pixel from showing outside the bottom-right corner of some rounded shapes and clips.
- Round `Shape` corners with circle arcs of the given `CornerRadius`, as `BorderRadius` does, and shrink the radius evenly when a side is too short. `Shape.Capsule` is now a pill at any size. It was an ellipse unless its box was square.
- Keep inset `BoxShadows` on a `Shape` inside the shape and under its stroke. They were drawn as a shifted ring that covered the stroke and stuck out of the shape.
- `Shape` and `Painter.Path` strokes and dashes are now in logical pixels for every path. The width was multiplied by the scale of the path's view box, so preset shapes such as `Shape.Star` disappeared when given a stroke, and other paths got thicker or thinner with their size. `Svg` strokes still scale with the document.
- Use Segoe UI for default text at every weight on Windows. Semibold text was Arial Bold, and looking up any named font turned later default text into Arial.
- Find Windows fonts by their real names and styles. Fonts such as Georgia and Verdana ignored bold and italic, others such as Times New Roman weren't found, and normal Japanese text was bold.
- Keep default text in the system font on macOS when it isn't normal weight. It switched to Arial.
- `BackdropBlur` works in the browser with WebGPU. Before, one element that used it stopped the whole app from drawing.
- In the browser, Goo no longer ignores the first click or tap after another part of the page had focus.
- Browser apps show their first frame much sooner. Goo now waits only for the shaders that frame uses and prepares the rest in the background.
- .NET 11 browser projects that import `Goo.Wasm.targets` from source link the .NET 11 text libraries. Before, they got the .NET 10 ones.
- `Application.OpenUriAsync` returns `true` in the browser when the page opens. Before, it always returned `false`.

## 0.34.2 - 2026-12-23

### Added

- Support 32-bit ARM Android (`android-arm`, `armeabi-v7a`) in `Goo.Android`, for Android TV devices that run a 32-bit system (#1132).
- Support direct portless Android DevTools discovery and tunneling (`adb://<serial>/goo-devtools-<pid>-<seq>`) over the local ADB server, loopback-only TCP endpoints (`--pipe tcp://127.0.0.1:PORT`), and `SO_PEERCRED` peer-UID verification on Android abstract sockets across `goo` CLI, `Goo.DevTools`, and the Goo MCP server (#1133).
- Add cross-platform navigation, media, remote Select, and gamepad `Key` values, `KeyEvent.PlatformCode`, and Android gamepad hat-axis and mouse side-button input support (#1130).
- Add `Window.RegisterNavigation`, `CanNavigateBack`, `CanNavigateForward`, `TryNavigateBack`, `TryNavigateForward`, `NavigationHandler`, `BackGestureProgress`, and Android API 34+ predictive back animation forwarding (#1131).
- Add `GooActivity.HandledConfigChanges` and enable predictive back in the Android starter template.
- Add opt-in directional focus navigation (`FocusDirection`, `FocusNavigation`, `Element.FocusNavigation`, `WindowInput.DirectionalFocus`, `WindowInput.MoveFocus(FocusDirection)`) with subtree opt-in/opt-out, explicit neighbor overrides, focus-scope containment, and scroll-into-view (#1129).
- Add sealed `Sized` element (`Sized(build)`, `Sized(selectKey, build)`, and `Sized.Create<TKey>(selectKey, build)`) to build size-dependent and breakpoint-keyed content from content-box layout size (#1128).

### Changed

- Keep a continuous wheel turn with the scroller that takes its first notch. The page no longer moves when an inner scroller reaches its edge during the turn, and a scroller that slides under the pointer no longer takes over. A pause of 400 ms or a pointer move of six logical window units starts a new turn, which scrolls the ancestors of a scroller at its edge.

### Fixed

- Fix Android `GooView` key-repeat double-firing, unhandled `OnKeyUp` swallowing, initial hardware-key focus on `GooActivity`, embedded `OnBackInvokedDispatcher` lookup, and stale logical resize on live density configuration changes.
- Fix Android integration guide snippets for `MainActivity`, state restoration, and key-repeat behavior.
- Android: Stop an app launched with a hardware keyboard from looking washed out. Android drew its own focus highlight over the whole `GooView`.
- `TextEntry` and painter text whose glyphs were not ready on the first frame no longer stay blank until something else changes them.
- `TextEditor` repaints when only its text color, decoration, stroke or shadows change, for example after a theme switch.
- Keep a resizable window with `Decorated = false` at its size when its `MinSize`, `MaxSize` or display scale changes on Windows. It grew by one caption height each time. Its owned windows no longer grow when the owner changes.
- Apply `MinSize`, and `MaxSize` when both axes are set, to the client area of these windows when the user resizes them.
- Allow a scale change that raises `MinSize` above the previous `MaxSize`. It threw `SDL_SetWindowMinimumSize failed`.
- Raise `Window.DisplayChanged` when SDL reports a new position, mode or usable bounds for the window's display, not only a new scale.
- Open a `Window` with `Owner` at its requested `Size` on a scaled display. It opened at twice the size at 200% scale.
- Windows: Keep text and controls from stretching while a window edge is dragged, and repaint faster. Opaque Vulkan windows now use DirectComposition during the drag, when the driver supports it.
- Windows: Stop the new area of an opaque Vulkan window from flashing black when the window is maximized or grows at once. The new frame is rendered before the window grows, when the driver supports DirectComposition.
- Windows: Fix a rare crash when a transparent window opened during a garbage collection.
- Windows: Keep a window that is shown again after `Hide` off screen until its frame is ready. It showed blank before, and could stay blank until its content changed.
- Windows: Fix opaque Vulkan windows staying black after they are restored from minimized, until their content changed.
- Windows: Show popups and owned windows of a `Topmost` window above it instead of behind it.
- Windows: Keep a `Topmost` window topmost when it moves while it has an open popup or owned window.

## 0.34.1 - 2026-12-20

### Added

- Add Android 120 Hz ARR frame pacing, ADPF v2 performance hint sessions, NDK system font resolution, trim-memory hooks, single-stream AAudio mixing with audio focus, IME auto-reveal, predictive back, touch fling physics, selection handles and toolbar, haptics, overscroll edge glow, Android DevTools abstract-socket transport, and a PR CI Android APK gate (`net11.0-android` default starter).

### Changed

- Add cross-platform Vulkan UMA direct-mapped SSBOs, multi-rect damage regions, dynamic per-slot text and primitive order buffers, chained submit-present, lazy scroll-cache arming, overlap-aware deferred text/path/flat batching, tight mid-frame `BackdropBlur` resume `renderArea`, and dedicated fast/unclipped/HSR shaders (`BatchedUiOpaque`, `BatchedUiOpaqueGrad`, `BatchedUiFlat`, `BatchedUiFlatUnclipped`, `BatchedUiShadow`, `TextUnclipped`, `PathFast`, `BackdropBlurFast`) with Android surface pre-rotation.
- Eliminate per-frame managed heap allocations, hoisted closure boxes, Vulkan handle boxing, and `FlexMeasureCache` LOH array thrash across layout, reconciliation, styling, and Vulkan recording hot paths.

### Fixed

- Detect public virtual `Cell` lifecycle overrides (such as F# `override` methods) and update F# and PowerShell interop docs (#1122, #1123).
- Prevent text from stretching during live resize on macOS. Keep the previous Metal frame at its original scale until the new frame is ready.

## 0.34.0 - 2026-12-18

### Added

- Add `Goo.Wasm` (`net10.0` and `net11.0`) for browser WebGPU rendering with automatic 2D `<canvas>` software fallback, custom WGSL `Shader` execution, built-in fallback font, HarfBuzz shaping, COLRv1 glyphs, vector paths, offscreen blend layers, `goo-wasm` templates for C#, F#, G#, and Visual Basic, and `Goo.PluginMcp` `target: "wasm"` support.
- Add direct native macOS Metal backend for Apple Silicon (`osx-arm64`) and Intel (`osx-x64`) with universal `.app` bundle staging and live Metal GPU parity verification.
- Add `WindowBackdrop.Mica` and `Window.FramePresented` event.
- Add `linux-arm64` native runtime packaging, glibc 2.27 validation, and CI coverage alongside `linux-x64`, `win-x64`, `win-arm64`, `osx-arm64`, and `osx-x64`.
- Add `State<T>`, `Cell.Observe<T>`, `Cell.ObserveCollection<T>`, stateless `View`, `Element.OnClickAsync`, `TextSpan.OnClickAsync`, `Cell.Dispatch`, and `Cell.DispatchAsync`.
- Add variadic `params Blob[]` and `[ParamCollection] ReadOnlySpan<Blob>` constructors on `Container`, `Row`, `Column`, `Portal`, and `Button`, plus `double` pixel constructors and `Horizontal`/`Vertical` helpers on `Edges`.
- Add `Virtual.List`, `Text.Measure`, `Painter.Text`/`Image`/`Clip`/`Transform` scopes, `TextEditor.RichTextLayer`, `DropTarget.AcceptFiles`/`Formats`, and `Window.SafeAreaInsets`.

### Changed

- Upgrade `Gsharp.NET.Sdk` to `0.6.85` and bundled SDL to `3.4.22` while replacing external `Hexa.NET.SDL3` and `Tmds.DBus.Protocol` dependencies with internal bindings.
- Replace `Callback` and `Observable` with standard CLR delegates (`Action`, `Action<T>`, `Func<Task>`, `Func<T, bool>`) and `State<T>`, and rename `Component` to `View`.
- Decouple `Element` from `Style`, rename `Element.BasedOn` to `Element.Style` (keeping `Style.BasedOn` and `Theme.BasedOn`), and move control-specific style properties onto their owning elements.
- Standardize public APIs on direct nullable, `bool`, `TimeSpan`, `IDisposable` scope, `PickedFile` stream, and `bool TryParse(..., out T)` signatures across `Application`, `Window`, `Window.Input`, `Window.Clipboard`, `Window.Metrics`, `ImageSource`, `Goo.Audio`, `Goo.Android`, and `Goo.Wasm`.
- Collapse OS backdrop types into 4-state `WindowBackdrop` (`Opaque`, `Transparent`, `Blurred`, `Mica`), rename `RendererPreference.Vulkan` to `RendererPreference.Gpu`, auto-attach AccessKit when `Goo.Accessibility` is referenced, move low-level GPU interop types into `Goo.Embedding`, and seal leaf public classes.
- Automate Official MCP Registry publishing via GitHub OIDC in the release workflow.
- Replace `ShaderEffectProgram`, `ShaderEffect`, `ShaderEffectData`, `Element.ShaderEffect`, `Style.ShaderEffect`, and `Window.SupportsCustomShaderEffects` with `Shader`, `ShaderData`, `Element.Shader`, `Style.Shader`, and `Window.SupportsShaders`.
- Replace `<GooShaderEffect>` items, `.goo-effect` sidecars, and `goo_effect.{slang,glsl}` headers with zero-config `**/*.slang` auto-discovery, automatic assembly embedding, Slang-only `goo.slang` (`gooShader`), automatic `SourceIndependent` and `GOO_REPLACES_BACKDROP` detection in `Goo.ShaderTool`, and an AI migration guide at `docs/migration-shaders.md`.

### Fixed

- Fix continuous Vulkan present frames during static Windows window moves (#1119).
- Fix Wayland frameless resize-border square shadow artifacts using transparent 1x1 `wp_viewport` strips (#1021).
- Update documentation for `FontFamily` comma-separated fallback lookup, immutable `Scrollbar` reuse, coordinate spaces and offsets, C# `[STAThread]` Windows requirements, and remove stale `Goo.Widgets` pins from Wasm verification scripts (#987).
- Harden `State<T>` and `Cell.Observe` multi-window reader lifetimes, build-time mutation guards, NativeAOT metadata preservation, and `Application.EndDispatcherSession` cancellation for pending `InvokeAsync` waiters.
- Fix FNV-1a 64-bit offset basis typos in internal hash caches and prune orphaned internal code.
- Fix Windows transparent popup rounded-border DWM background erase artifacts, desktop display-mode and tooltip hit-test regressions, and add a Vulkan GPU scroll-blit cache, content-retained hoisted offscreen layers, multi-occluder culling, and Windows `1 ms` active frame pacing for 120 Hz scrolling.

### Removed

- Remove `Callback`, `Callback<T>`, `Observable`, `Component`, `Component<TCell>`, and `Goo.Platform` / `Goo.Notifications` / `Goo.NativeDialogs` / `Goo.NativeMenus` / `Goo.RichTextClipboard` ceremony wrappers.
- Remove Wayland desktop-shell daemon APIs (`SessionLock`, `LayerWindowOptions`, `LayerWindowImage`, `Window.SetInputRegion`, `Window.ForeignParentHandle`), `Window.Icons`, and stale `samples/StarlingCeption`.
- Remove leaked internal test and decoder hooks from the public surface (`Window.Pump`, `VulkanDrivers`, `ImageColorProfile`, `ImageSourceCache`, `ImageVariant`, `Goo.Wasm.Interop.BrowserInterop`).
- Remove MoltenVK from macOS packages in favor of the direct native Metal backend.

## 0.33.1 - 2026-12-10

### Added

- Added `context7.json`, a root `skills/goo-authoring` skill for `npx skills add`, standalone `goo mcp` execution without `--plugin-root`, `Goo.Themes` MCP package indexing, NuGet `McpServer` metadata (`.mcp/server.json`) on `Goo.DevTools`, and peer per-language guides (`docs/csharp.md`, `docs/fsharp.md`, `docs/gsharp.md`, `docs/visual-basic.md`, `docs/powershell.md`).
- Add C#, F#, Visual Basic, and PowerShell templates to `Goo.Templates` (`dotnet new goo`, C# default) and `goo_starter` MCP tool (`language` parameter).
- Support `.fsproj` and `.vbproj` project auto-discovery in `Goo.DevTools` CLI.
- Add Official MCP Registry ownership verification metadata (`mcp-name` and compliant `.mcp/server.json`) to `Goo.DevTools`.

### Changed

- Moved `Goo.CoreBehaviorTests` fixtures out of `Goo.dll` into the test assembly as direct xUnit tests and removed duplicate, private-reflection, and dead test scaffolding.

### Fixed

- Fix `GooStarter.gsproj` watch configuration by removing `<Watch Include="**/*.gs" />` so `dotnet watch` no longer races `Gsharp.HotReload.Runtime` or logs spurious `No managed code changes to apply` messages.
- Fix `goo dev` rude-edit handling by auto-restarting watched processes on `GSHR1001` and `GSHR1002` when stdin is redirected (or with `--auto-restart`), adding `--framework` and `--no-launch-profile`, and reporting `GSHR1000`, `GSHR1003`, and `GSHR1005` failures.
- Fix `Goo` hot-reload rebuilds to clear `Cell.OnError` error boundaries, invalidate `CustomLayout` and `Virtual` retained state, keep `LayoutCause.Environment` consistent across root and descendants, and hold diagnostics captures until hot-reload tree reconciliation completes.

### Removed

- Remove legacy IDE integrations, unused Gallery shaders, and dead test projects and scripts, consolidating Android, Vulkan readback, and gesture tests.
- Remove `goo package`, `goo doctor`, `goo diff`, and `goo attach` from `Goo.DevTools`.

## 0.33.0 - 2026-12-08

### Added

- Add `PaintSlot[T]`, static `PaintSlot` descriptors, `Style.BindPaint[T]`, `Blob.WithPaint[T]`, and `MotionConverters.For[T]` for generic zero-rebuild paint animations.
- Add `IEquatable[T]` and `==`/`!=` operators on `Length`, `Edges`, and `Edges[T]`.
- Add `Edges.Horizontal`, `Edges.Vertical`, `Edges[T].Horizontal`, and `Edges[T].Vertical` axis helpers.
- Add keyless positional `Cell.Mount` overloads for factory, input, and input plus factory mounts, plus inline functional `Cell.Mount(input, build)` and `Cell.Mount(key, input, build)` overloads.
- Add `Cell.Set[T](ref field, value)` for zero-wrapper local component state updates with equality cutoff.
- Add `Observable` base class with lazy per-property `@CallerMemberName` tracking (`Track`, `TrackMember`, `Set`, `Notify`) for shared domain stores.
- Add `Context[T](defaultValue)` constructor and tracked reactive `Context[T].TryRead(out value)`.
- Add `State[T].Update((T) -> T)`, `Color.Hex(uint32)`, and `Color.Lerp(from, to, t)`.
- Make `Portal.Children` public with both getter and setter matching `Container.Children`.
- Add `TextCommand(kind, extendSelection)` constructor and `TextCommand.Insert(text)` factory.
- Add `KeyBinding(key, onPress)` unmodified key binding constructor.
- Add `ElementHandle.ScrollBy(dx, dy)` relative scroll helper.
- Add `ElementRect(x, y, width, height)` constructor, `Right`, `Bottom`, and `Contains(point)`.
- Add `ShaderEffect.SetParameter(slot, x, y, z, w)` scalar overload plus `GetParameter(slot)` and `GetData(slot)` readers.
- Add `GradientStop(offset, color)`, `LinearGradient(stops...)`, `RadialGradient(stops...)`, `RadialGradient(centerX, centerY, radius, colors...)`, and variadic stop overloads on angled and explicit-geometry gradients.
- Add `OffscreenRenderOptions(size, scale, background, maxBytes)` convenience constructor and default `cancellation` parameters on `Window.RenderOffscreenAsync` and `OffscreenRenderSession.RenderAsync`.
- Add convenience constructors and `FromPath` overloads on `FontSource` with default weight and italic values.
- Add `TextRange.End`, `TextStyleRange(start, length, style)`, `TextStyleSpan(key, start, length, style)`, implicit `int32` to `TextPosition` conversion, default `TextPosition.Affinity`, default `TextSpan.Style`, and `RichTextFragment.Empty`, `RichTextFragment(text)`, and `RichTextFragment.ToStyleRanges()`.
- Add `NativeMenuShortcut(key, modifiers)`, `NativeMenuShortcut.Primary(key, shift, alt)`, `NativeMenuItem(id, text, shortcut, enabled, isChecked)`, `NativeMenuItem.CreateSeparator()`, `NativeMenuItem.Submenu(id, text, items...)`, `MessageBoxButton(id, text, isDefault, isCancel)`, and `Application.AcquireSingleInstance(timeoutMs)`.
- Add `ImageDecodeOptions` with `ColorManaged = true` by default and `StrictColorProfile = false` fallback control, unifying `ImageSource.Load`, `LoadAsync`, `Decode`, `TryDecode`, and `LoadThumbnail`.
- Add `ImageSource(width, height, ReadOnlySpan[uint8])`, `ImageSource.Crop`, `ImageSource.Resize`, `ImageSource.CopyStraightPixels`, `ImageSource.SavePng`, and `TrayOptions.FromImage`.
- Add `DynamicImageSource` for mutable CPU bitmap frames that update mounted `Image` elements without rebuilding their owning `Cell`.
- Add `ImageVariant`, `ImageVariantMatch`, and `ImageSourceCache.LoadVariantAsync` in package `Goo`.
- Add `GpuSurface` element, `Window.CreateGpuSurfaceSession()`, `GpuSurfaceSession` with direct `Publish` and `Clear`, `GpuSurfaceTexture`, and clean `GpuSurface*` / `GpuTexture*` types for zero-copy GPU texture presentation.
- Add first-class `Vector` element with `Source`, `Fit`, and `Playing` properties, intrinsic `ViewBoxWidth x ViewBoxHeight` sizing, zero-rebuild `Color` inheritance, and SMIL animation pause and resume.
- Add `VectorPaint.CurrentColor`, `VectorPaint.IsCurrentColor`, `VectorPaint.WithOpacity(opacity)`, and implicit `Color` and `Gradient` conversions to `VectorPaint`.
- Add `VectorPath.Parse(data)` tight-bounds overload, `VectorPath.Parse(data, width, height)`, `PathBuilder(viewBoxWidth, viewBoxHeight)`, `PathBuilder.Circle(centerX, centerY, radius)`, and default `offset = 0.0` on `DashPattern(intervals, offset)`.
- Add whitespace trimming, CSS3 and CSS4 `rgb()`, `rgba()`, `hsl()`, and `hsla()` parsing to `Color.TryParse` and `Color.Parse`.
- Add real-world SVG support for `currentColor` and `color` on fills, strokes, and gradient stops, CSS length units (`px`, `pt`, `pc`, `in`, `cm`, `mm`, `q`, `em`, `ex`, `%`), `<defs>`, `<symbol>`, `<use>` with cycle checks, nested `<svg>` with `preserveAspectRatio`, `clipPathUnits="objectBoundingBox"`, and `<text>` / `<tspan>` with alphabetic baseline and `TextScaleFactor` immunity.
- Add `WindowCapture.IsDegraded`, `WindowCapture.ToImageSource()`, `WindowCapture.SavePng(stream)`, and `WindowCapture.SavePng(path)` for direct PNG saving and image conversion.
- Add `Window.CaptureAsync(cancellation, reusable)` for single-call async window capture on the UI thread.
- Add `OffscreenRenderOptions.FromPixels(pixelWidth, pixelHeight, scale, background, maxBytes)` to construct pixel-sized offscreen render options directly.
- Add a built-in CPU software renderer with portable x64 and Arm64 SIMD rasterization, incremental damage and scroll blitting, offscreen rendering, and native presenters for Wayland (`wl_shm`), Windows (`SetDIBitsToDevice` and `UpdateLayeredWindow`), and macOS (`IOSurface` and `CALayer`).
- Add `RendererPreference` (`Automatic`, `Vulkan`, `Software`), `Application.Renderer`, `Application.GraphicsUnavailable`, `GraphicsUnavailableEventArgs`, and `Window.SupportsCustomShaderEffects`.
- Support cross-element pointer drag, gap-start drag, `Shift+Click`, `Primary+A`, and `Primary+C` selection across `Selectable` `Text` elements within a scroll or focus region, formatting horizontal `Row` cells with tabs and stacked blocks with newlines while skipping non-selectable markers.
- Add `WindowFocus.SelectedText` to read the active unmasked selection from a focused `TextEntry`, `TextEditor`, or single/multi-node `Selectable` `Text` range.
- Clip cross-element `Selectable` `Text` hit-testing against scrollable ancestors, suppress ancestor `OnClick` activation after a selection drag, and retain active selection rows in `Virtual`.
- Add `Theme : Style` and `ThemeMode` for drop-in cascading themes with top-level root declarations, per-primitive slots, named `Classes`, `Dark` and `HighContrast` variants, `Fonts`, custom colors and metrics, `Theme.Read`, `Theme.Scope`, and optional `Window` chrome and backdrop properties.
- Add `Blob.Class` and `Blob.DefaultStyle`, plus `Window.Theme`, `Window.ThemeMode`, `Window.ThemeTransition`, `Window.ThemeTransitionOverlay`, `Window.SetTheme`, and `ThemeTransitionFrame` supporting default instant theme cuts, `Simulation`-driven style transitions, and user-defined outgoing-snapshot transition overlays.
- Unify interaction, transition, and primitive visual properties (`HoverStyle`, `ActiveStyle`, `FocusStyle`, `DisabledStyle`, `TransitionMs`, `TransitionDelayMs`, `TransitionEasing`, `TransitionProperties`, `LayoutTransition`, `SelectionColor`, `PlaceholderColor`, `CaretColor`, `LineNumberColor`, `CurrentLineColor`, `Scrim`, `ShapeFill`, `ShapeStroke`, `ShapeFit`, `ShapeFillRule`, `ShapeUseCurrentColor`, `ShapeCornerRadius`, `StrokeStart`, `StrokeEnd`, `MiterLimit`, and `ImageFit`) onto `Style` and add `Style(basedOn)` and `Style.TryGetBackgroundColor` / `Style.TryGetTextColor`.
- Add `GpuSurface.PixelsPerUnit` and `GpuSurface.Sampling` with `GpuSurfaceSampling.Linear` and `Nearest` for pixel-exact frames at fractional display scales.
- Accept `VK_FORMAT_R8G8B8A8_SRGB` and `VK_FORMAT_B8G8R8A8_SRGB` textures in `GpuSurfaceSession.ImportVulkan` without a copy: DMA-BUF imports need no change, and other handle kinds need `VK_IMAGE_CREATE_MUTABLE_FORMAT_BIT` with an SRGB and UNORM format list.
- Add `GpuSurfaceSession.QueryFormat` and `GpuSurfaceFormatSupport` to report importable formats and DRM format modifiers before a producer allocates.
- Add `GpuSurfaceSession.FrameSampled` so a producer can publish one frame for each frame that Goo draws.
- Add the GPU surfaces guide in `docs/guides/gpu-surface.md`.
- Add variadic `Grid(columns ...GridTrack)` constructor, `Grid.AutoFill(minColumnWidth, track)` and `Grid.AutoFit(minColumnWidth, track)` responsive repeat factories, `GridTrack.Repeat(count, tracks ...GridTrack)`, `Overlay.Center`, and `Dock.Place(child, edge)`.
- Implement `IEquatable[T]` with `==`, `!=`, and `GetHashCode()` on `Grid`, `Overlay`, and `Dock` so equal rebuilt layout algorithms retain `CustomLayout` state.
- Add `OffscreenRenderSession.RenderingDevice` to expose active graphics device info for offscreen sessions matching `Window.RenderingDevice`.
- Multi-target `Goo`, `Goo.Audio`, `Goo.Android`, and `Goo.DevTools` for `.NET 10` and `.NET 11`, and add `--framework net11.0` support to `Goo.Templates` and `goo_starter` while keeping `net10.0` as the default template target.
- Added `Painter` fluent vector path builder and `Shape.Fill`, `Shape.Stroke`, `Shape.StrokeStart`, `Shape.StrokeEnd`, `Shape.DashOffset`, and `Shape.FromPath` helpers.
- Added `Callback` and `Callback[T]` zero-boilerplate event callbacks with automatic owning-`Cell` rebuilds and zero-closure `Callback.Bind` helpers.
- Added `Cell.OnError(Exception, Cell)` and `Cell.Retry()` error boundaries for subtree recovery.
- Added `KeyEvent.Is(key, modifiers, repeat)` and built-in `Button` Enter and Space keyboard activation.
- Added `Window.Current`, multi-size `Window.Icons` and `TrayOptions.Icons`, and `TrayIcon.Create(owner, id, options)`.
- Added `AnimatedStyle` GPU paint bindings for `Fill`, `Stroke`, `StrokeStart`, `StrokeEnd`, and `DashOffset`.
- Added inline `BackgroundColor` support on `TextSpan`, `Text.StyleRanges`, `TextPresentationLayer`, `RichTextCodec`, `HtmlCodec`, `RtfCodec`, and both Vulkan and software renderers.
- Added `OffscreenRenderOptions.Settle` and `goo render --settle` bounded multi-pass layout settlement.
- Add `Style.OverflowFade` (`Edges`) and `TextTrimming.Fade` to fade scrolled containers and overflowing text inline via `GooScissorKindLinearMask` without creating offscreen layers.
- Expose per-node offscreen-layer promotion reasons in `FrameProfiler`, over the `goo.devtools/1` diagnostic protocol, in `Goo.DevTools`, and in `Goo.PluginMcp` snapshots.
- Add `TextEditor.AcceptsTab` (default `true`) so form editors can opt out of `Tab` and `Shift+Tab` indentation and delegate focus traversal to `Window.Focus`.
- Added native Windows ARM64 (`win-arm64`) runtime payloads (`SDL3.dll`, `goo-harfbuzz.dll`, `goo-harfbuzz-gpu.dll`), `goo package --target windows` ARM64 installer support, and native `windows-11-arm` CI verification.

### Changed

- Replace the concrete-typed `Cell.Animate` and `Cell.AnimateValue` overloads with three generic overloads (`Animate[T]`, `AnimateValue[T]`, and `AnimateValue[T]` with `onChange`) backed by `MotionConverters.For[T]`.
- Switch `Cell` to explicit rebuild triggers only (`State[T]`, `Observable`, `Context[T]`, unequal `Cell[TInput]` input, `Animate` ticks, `Rebuild()`, or `Cell.Set`), eliminating automatic post-callback rebuilds, field reflection heuristics, and untracked-read fallback traps.
- Store `State[T]`'s primary reader inline without allocating a subscriber list until a second reader attaches, and compact `StyleEntries` (inline-2 plus flat spill array), `Node` lazy children and style bitfields, `BlobInteractionData`, `AnimHandle[T]`, two-ended keyed diffing, and backwards-cascade pseudo-state delta resolution.
- Replace ten `ConditionalWeakTable` side tables across pointer scrollbars, drag-and-drop, scroll topology, accessibility button names, and window titlebar callbacks with direct node and input state fields.
- Switch `AccessibilityNodeData` to a value struct with unboxed equality, replace `AccessibilityManager` hash-set tracking with node epochs, and compute accessibility clip and window bounds top-down in `O(1)` per node.
- Add `O(1)` ASCII cursor stepping, scratch-buffer `UnicodeGraphemes` cluster helpers, and single-line `TextSelectionRanges.Word(TextDocument, offset)` scanning in `TextEditorController`.
- Share stateless `TextMetrics.Shared` across text input hit-testing and enforce `TextDocument.HistoryLimit` when committing grouped undo operations.
- Replay prepared primitive record spans on Pass 2 in `VulkanPrimitiveRenderer` and cache resolved transform and scroll chains per frame.
- Vectorize `VulkanPrimitiveFrameData` record writes, dirty-range diffing, and history commits with `Unsafe.Copy`, `CommonPrefixLength`, and `Span.CopyTo`.
- Move `ShaderEffectStyles`, `BackgroundImageLayouts`, and `ImageLayouts` node bindings onto `NodeRareStyle`, removing three `ConditionalWeakTable` side tables.
- Compact non-shipped `shader-manifest.json` and simplify `Goo.ShaderGen` reflection and ABI generation without changing embedded SPIR-V or generated ABI bytes.
- Share one span-keyed shaping pipeline across `TextShaping` and `ShapedParagraph`, pool paragraph cluster scratch buffers, and bound fallback glyph and family split caches without clear cliffs.
- Emit `PathStroke` geometry directly to `PathContour` with incremental phasor arcs and bounded scratch retention.
- Move `VulkanTextScene`, `VectorPathData`, `DashPattern`, `VulkanSubtreeSliceCache`, and `SdlHost` side caches onto owned objects, removing eleven `ConditionalWeakTable` tables.
- Speed up PNG decode, ICC color conversion, premultiplication, resampling, PNG encoding, and warm `ImageSourceCache` hits while naming binary format and platform constants.
- Reduce `TextShaping.gs`, `ShapedParagraph.gs`, `PathStroke.gs`, `VulkanSceneCompiler.Traversal.gs`, and `SdlHost.gs` below 1,000 lines each.
- Decode embedded ICC profiles by default across PNG, JPEG, and WebP `ICCP` chunks, falling back to raw sRGB on unsupported CMYK or LUT profiles unless `StrictColorProfile` is enabled.
- Replace the global single-slot `ImageSourceCache` decode semaphore with per-path parallel in-flight deduplication and an O(1) linked-list LRU.
- Remove `ConditionalWeakTable` from `VulkanImageIdentityRegistry`, key immutable `ImageSource` instances by `DecodedImage.RuntimeId`, and index `VulkanImageIdentityRegistry` and `VulkanImageResources` lookups in O(1).
- Separate zero-copy GPU texture presentation onto `GpuSurface` and `GpuSurfaceSession` while keeping `ImageSourceProvider` and `ImageSourceLease` bitmap-only.
- Replace delegate wrappers and heap scratch buffers in `VulkanStillImage` with direct Vulkan dispatch calls and named constants in `Vulkan.External.Abi` and `WaylandStillImage`.
- Move `Svg` and `SvgParseException` into `package Goo` and remove `package Goo.Svg`.
- Fuse static vector leaf fill and stroke onto a single `Shape` node and elide pass-through root `<svg>` wrapper groups during vector rendering, reducing mounted nodes by 3x on typical icons.
- Collapse the SVG parser shadow AST into direct `ParsedSvgNode` emission, unify `ReadOnlySpan[char]` number scanning across paths, transforms, points, and dashes, deduplicate cubic subdivision and matrix transform math, and store `VectorAnimationData` entries in `internal struct` arrays.
- Ignore SVG `class` attributes when no `<style>` stylesheet is present while keeping `<style>` elements rejected, and treat zero-size shapes (`rect`, `circle`, `ellipse`, `polyline`, `polygon`) as no-ops.
- Batch contiguous analytic path and stroke draws via a unified Vulkan `PipelineLayout` and instanced `VulkanPrimitiveGpuRecord` submission, removing per-path push-constant draws and redundant pipeline and descriptor binds.
- Auto-drive standalone headless `OffscreenRenderSession.Create()` requests in `RenderAsync` without requiring manual `Service()` polling, while keeping window-created sessions driven by the owner window loop.
- Raise the default `OffscreenRenderOptions` and window readback budget to 128 MiB (`134_217_728` bytes), reuse offscreen render targets and pools across page sizes via `EnsureExtent`, enable steady-state 64 px layer pooling and 2-target LRU retention, and avoid duplicate LOH pixel copies on unpooled window captures.
- Compact Vulkan pipeline state, offscreen targets, layer pooling, and diagnostics into table-driven helpers, replace `ConditionalWeakTable` caches on `ShaderEffectProgram` and `FrameRecorder` with direct resource fields, and remove per-frame diagnostic overhead when diagnostics are disabled.
- Split `VulkanNodePaintCache` below 1,000 lines by extracting a safe managed `VulkanSceneRecordArena` and compacting `VulkanSubtreeSliceCache`.
- Move Vulkan primitive, transform, order, text, scissor, path, and stroke frame data onto persistent resident `DEVICE_LOCAL` storage buffers (`VulkanResidentGpuBuffer`) with per-slot delta staging and content-space scroll indirection.
- Add per-window `VkDeviceMemory` owner attribution and `SnapshotOwnerMemory` across `VulkanMemoryAllocator`, buffer and image factories, offscreen targets, and frame-data tables.
- Remove internal `GOO_VK_DIAGNOSTICS`, `GOO_VK_STARTUP_REPORT`, `GOO_FRAME_PROFILE`, and `GOO_PROFILE_START` environment variable reads from `Goo` in favor of `VulkanDrivers.StartupReportPath` and direct diagnostic and profiler APIs.
- Fall back automatically to the built-in software renderer when Vulkan startup or runtime device recovery fails under `RendererPreference.Automatic`, keeping live desktop windows open on the CPU renderer.
- Eliminate all remaining `ConditionalWeakTable` caches across `Goo` by storing relative lengths, diagnostic identities, debug style overrides, dense text provider glyph tables, and lazy fallback paint-cache slots directly on owning instances.
- Simplify `Grid`, `VulkanColorGlyphAtlas`, `VulkanScissorTable`, and `VulkanDeviceBootstrap` below 1,000 lines each with unified track sizing, per-node `GridScratch` reuse, 8px height-bucketed color glyph shelves, O(1) scissor root chain resolution, zero-allocation ASCII Vulkan procedure lookup and extension matching, and single-pass instance extension enumeration.
- Remove five undocumented internal `GOO_*` environment variables (`GOO_TEXT_ATLAS_SMOKE`, `GOO_VK_TEXT_ATLAS_BYTES`, `GOO_VK_DISABLE_SWAPCHAIN_MAINTENANCE`, `GOO_VK_PIPELINE_CACHE`, `GOO_VK_PIPELINE_CACHE_DIR`) and compact `LayoutTraits` single-trait storage with cached `DockEdge` singletons.
- Add shader early-out for `chainId == 0u` in batched scissor and HarfBuzz text clip adapters, share `clip_chain_text_common.glsl`, and inline `clip_chain_blend.slang` into `analytic_blend.frag.slang`.
- Upgrade `Gsharp.NET.Sdk` to `0.6.23` and build with `.NET SDK 11.0.100` alongside `.NET 10.0.404`.
- Skip root-target Vulkan draws that a later opaque box or opaque full-resolution layer completely covers, draw large partly covered boxes and shadows only in scissor bands around the covering box, and cut out outer box shadow interiors using scissor bands with identical output.
- Consolidated all shipped assemblies into five namespaces (`Goo`, `Goo.Embedding`, `Goo.Audio`, `Goo.Android`, `Goo.Wasm`) with zero exported `<Program>` types and closed `Blob`, `Element`, and `Gradient` hierarchies.
- Compacted `Color` to 4 bytes (`uint8` channels), `Length` to 8 bytes with `Length.Px`/`Percent`/`Em`/`Rem`/`Vw`/`Vh` factories, and `KeyModifiers` to a 1-byte bitmask with `HasAlt`/`HasShift`/`HasCtrl`/`HasSuper`/`HasPrimary`.
- Made `Cell.Build`, `Rebuild`, `Animate`, `After`, `Every`, and `Post` protected, unified `Cell[T]` around `Props` and `PropsChanged`, and standardized `Cell.Mount(props, key)` parameter order.
- Replaced shadow-DOM `Scrollbar` blobs with direct geometry, color, and visibility properties on `Scrollbar`.
- Unified `ContentFit` (replacing `ImageFit`), `Transform` (replacing `PanelTransform`), `PortalPlacement` (replacing `Placement`), `FontSource.FromPath`/`FromMemory`, `SoundSource.FromWav(ReadOnlySpan[uint8])`, and `Window.CaptureAsync`.
- Converted `TextEntry` to uncontrolled-by-default (`DefaultValue` when `Value == nil`), made dispatched input events read-only, and enforced pre-open init guards on `Window`.
- Migrated `Goo.DevTools` to internal `Goo`-core controls without `Goo.Widgets` dependencies.
- Gate HarfBuzz Slug 4x supersampling to glyphs below 16 physical ppem and hoist glyph band header decoding out of multi-sample loops.
- Hoist independent top-level offscreen layer passes ahead of the root render pass within a 64 MiB VRAM headroom budget and keep `Main`, `Offscreen`, and `Effects` GPU timestamp scopes non-overlapping outside dynamic render passes.
- Elide offscreen layers for non-isolated rounded overflow containers and bordered rounded clips using analytic rounded-box scissor records while preserving corner clipping and border draw order.
- Enable `SDL_HINT_MAC_SCROLL_MOMENTUM` and detect macOS `NSEvent.hasPreciseScrollingDeltas` so trackpad and momentum wheel events apply immediate deltas while discrete notched wheels keep smoothed scrolling.
- Maintain bottom-up invalidated `SubtreeBounds` and 32-child spatial blocks on `Node` during layout and clip-cull offscreen subtrees and invisible rounded-clip corners during Vulkan scene compilation.
- Add a pure layout-container traversal fast path and retained `!SceneSubtreeDirty` subtree scene slice replay in `VulkanSceneCompiler`.
- Propagate `HasAutoFocusSubtree` for `O(1)` idle `FocusManager` checks and accelerate reverse hit-testing over large flat containers with 32-child spatial blocks.
- Enable `VK_KHR_incremental_present` (`VkPresentRegionsKHR`) when supported by the Vulkan device to forward partial swapchain damage rects on present.

### Fixed

- Validate enum bounds on `Style` enum setters and `Image.Fit`, reject negative `VirtualItem.Index` and `VirtualOutput.ItemCount`, guard null inputs on `Each`, `Color.Parse`, `Color.TryParse`, and `Gradient` constructors, and guard `NaN`, infinity, and division by zero on `Length` arithmetic.
- Fix `BoxShadow{}` equality with `BoxShadow{ OffsetX: 0 }` and normalize `-0.0` in `Length.GetHashCode()`.
- Fix Vulkan scene paint-cache culling of containers that mount empty before receiving children, and guard `PaintBinding` layers in pseudo-state delta resolution.
- Fix 144 Hz and 60 Hz live scroll, fling, and animation frame pacing when async Vulkan queue work is in flight by advancing deadlines on queued frames, polling scheduler queue completion, waking within a 1 ms lead window without `Math.Ceiling` sleep overshoot, and retrying transient swapchain timeouts after 1 ms.
- Grow `NativeBytes.Append` dynamically and pre-size concatenated PNG `IDAT` buffers so PNGs with three or more `IDAT` chunks decode reliably.
- Reject PNG `iCCP` chunks with empty compressed payloads and validate PNG side limits and `sRGB` chunks before decoding.
- Fix ICC v2 grayscale profiles with D65 white points so neutral gray pixels stay neutral, and clamp negative parametric curve bases.
- Fault pending `AsyncImageSource` leases when a loader returns a disposed `ImageSource`.
- Honor configured `ImageVariants` decoded byte budgets above 64 MiB, track disposal state, and avoid racing `CancellationTokenSource` disposal in `ImageSourceCache`.
- Use 64-bit coordinate math in `RasterImageDecoder.Resample` to prevent overflow on images wider or taller than 46,340 pixels.
- Preserve `SvgStyle.VectorEffect` when cloning SVG styles, verify multi-group rich-text wrap widths, and keep `RichTextCodec` error truncation surrogate-safe.
- Share one Vulkan image identity and GPU texture upload across multiple `ImageSource` owners returned by `ImageSourceCache` for the same cached image.
- Avoid allocating `ContentChanged` subscriptions when mounting immutable `ImageSource` instances and avoid starting the 4 ms `GpuSurfaceSession` poll timer for already-ready frames.
- Avoid unbounded `Marshal.AllocHGlobal` scratch allocations in `VulkanStillImage` and reduce `ImageSource.EncodePng` allocations with pooled row buffers.
- Fix `VulkanSceneCompiler` opacity isolation on `Shape` nodes with `UseCurrentColor` fills or strokes and on fused fill-plus-stroke leaf `Shape` nodes with `Opacity < 1`, preventing double-blending at stroke overlap edges.
- Validate `Enum.IsDefined` on `Shape.Fit`, `Shape.FillRule`, `Vector.Fit`, `VectorStroke` cap/join/effect, and `VectorNodeStyle` fill/clip rules, and validate null intervals in `DashPattern`.
- Add missing Vulkan Sync2 transfer-write to host-read staging buffer barrier in `VulkanOffscreenTarget.FinishRecord`, restrict device-loss propagation in `PollCompletion` to `VK_ERROR_DEVICE_LOST`, and make clip/primitive submission reconciliation atomic.
- Clear `Reserved` flags on `VulkanOffscreenLayerPool` targets and backdrop mip pyramids on submit, abort, and retirement so VRAM pressure eviction can reclaim idle targets.
- Fix `DashPattern` stroke-word caching to use immutable ownerless arrays, fixing retained memory and multi-window races.
- Fix `VulkanScissorTable` path-atlas generation tracking and fail-closed overflow clipping, `VulkanScenePlan` FNV-1a offset basis and frame-independent path hashing, and `VulkanSubtreeSliceCache` analytic path replay.
- Fix `VulkanDiagnostics` timestamp range ending (`EndTimestampStage`), detached timestamp pool retirement, duplicate `FrameRecorder` duration events, `TextAtlasContribution` synchronization, and non-null `Error` strings on `OffscreenRenderResult` and `OffscreenRenderSessionResult`.
- Fix leaf hover ancestor dirty propagation in `Node` so unrelated ancestor paint caches and subtree slices remain retained during hover and scroll.
- Use per-slot Vulkan descriptor sets across resident frame-data tables to prevent `VUID-vkUpdateDescriptorSets-None-03047` on buffer growth, warm sibling staging slots on first active use, and pool evicted slot cache entries for zero steady-state managed allocations.
- Remove dead `TopologyKey` tracking and fix FNV-1a offset basis initialization in `VulkanSceneCompiler` and `VulkanImageScene`.
- Keep explicit eligible outside focus targets across tree refreshes while a nonmodal `FocusScope` is active (#812).
- Add system CJK font fallback candidates for default text shaping across Linux, Windows, macOS, and Android (#813).
- Deliver DevTools diagnostics input to inactive windows and reject blocked windows instead of reporting unapplied input as applied (#831).
- Preserve previous DevTools overlay and background bounds before recording swapchain damage in `VulkanSceneCompiler` so moving or clearing live inspection highlights never leaves stale overlay pixels.
- Exclude non-stored shorthand `StyleField.Padding` and `StyleField.Margin` opcodes from `Padding` and `Margin` live DevTools style overrides.
- Include live window `title`, `dimensions`, and `scale` in diagnostic `snapshot` payloads and overhaul `Goo.DevTools` with `Cell`-aware tree rows, collapsed vector icon groups, tail-fitted breadcrumbs, hairline box-model diagram, always-visible style overrides, hit-test/semantics readout, and capture thumbnails.
- Fixed `Goo.DevTools` virtual tree item keys, DataGrid header/cell/body keys, default column sort direction, input key defaulting, and byte-channel color swatch parsing so the profiler UI smoke suite passes end-to-end.
- Fixed `Goo.PluginMcp` to emit public event declarations (`E:`), report non-public property setters as get-only, format `nint`/`nuint`, and bundle `docs/tutorials/*.md`.
- Updated repository documentation, tutorials, interop walkthroughs, and Goo authoring skills for `0.33.0`, and added `docs/migration-0.33.md`.
- Fix window capture failing with "Vulkan image is not available for recording" when a `GpuSurface` frame was replaced between the capture's presented frame and its replay.
- Fix a repaint being dropped when the window changed while a capture readback was pending, which could delay the release of a cleared `GpuSurface` frame.
- Fix `Grid` empty explicit track measurement, CSS Grid 12.7 indefinite `Fr` measurement scaling, `GridTrack.Validate` `Single.MaxValue` and parameter-name checks, inherited `Direction.RightToLeft` propagation into custom layouts, and `Dock` `Bottom`/`Right` `LayoutTransition` `SizeOffset` projection.
- Fix `VulkanColorGlyphAtlas` upload rollback on `AbortUploads`, bounded LRU page eviction without unbounded emergency pages, and idle staging chunk trimming.
- Collapse nested axis-aligned `RectClipRecord` chains into a single screen-space scissor record in `VulkanScissorTable` while failing closed past 10 rotated, rounded, or path clips, and include `ClipMaskRecord.FillRule` in `HashClipChain`.
- Fix headless `OffscreenRenderSession` followed by `Window.Open()` by opportunistically enabling available surface and swapchain extensions and dispatch procs on headless bootstrap, guarding `VulkanDrivers.Exclusive` with empty `Direct`, preserving loader GPU selection env vars in headless selection, and fixing `VulkanMemoryAllocator` `LAZILY_ALLOCATED` exclusion, discrete BAR heap avoidance, and exhausted `heapBudget == 0` detection.
- Fix Vulkan offscreen layer budget reservations for hoisted layers with clipped shader effects and preceding non-hoisted layers so effect scratch targets never collide with leased hoisted targets.
- On macOS, activating a window refocuses the text field that held focus when the window deactivated, preserving its caret, selection, and scroll within the active focus scope. Windows and Linux still refocus only `AutoFocus` nodes.
- Start the next frame on macOS as soon as the GPU frees its frame slot instead of retrying one display refresh interval later, removing up to a full refresh interval of idle time per frame while animating or scrolling under GPU load.
- Open windows at the requested `Window.Size` and `MinSize` on 2x macOS Retina and Wayland displays, apply scaled minimum bounds when constraining decorated frames, and handle null SDL string returns safely before video initialization.
- Render macOS windows into a persistent device-local color target owned by each swapchain generation and copy it into each acquired MoltenVK swapchain image, eliminating partial-redraw flicker caused by CAMetalLayer drawables not preserving per-index contents.
- Wait for in-flight Metal command buffers to complete before destroying macOS persistent color targets, evicted images, offscreen layer resources, or window resources during teardown and resize.
- Fix `ObjectDisposedException` during macOS window disposal on non-backdrop windows and `ArgumentNullException` in `Window.Show(activate: false)` when `SDL_WINDOW_ACTIVATE_WHEN_SHOWN` is unset.
- Emit `process.rss` from `Environment.WorkingSet` in the macOS frame profiler, enable primitive restart on `VK_PRIMITIVE_TOPOLOGY_TRIANGLE_STRIP` pipelines to eliminate MoltenVK warnings, stop counting `VK_NOT_READY` GPU timestamp polls as render failures, fix `int64` nanosecond timeout overflow in `VulkanWindowTarget.CompletePendingQueueWork`, and guard `SdlRuntime` live-resize event pumping on an active `WindowScheduler`.
- Retire in-flight macOS Metal command buffers before destroying resized or retired `VulkanResidentGpuBuffer` allocations, replace thread-local scratch arrays and `OpBitCount` in Vulkan analytic stroke shaders with register vectors and structured control flow, and re-bind sampled and stroke descriptor sets after switching from pipelines whose reflection omits those sets.
- Defer `AllocationCapture` EventPipe subscription until listener fields initialize, evaluate `strokeParameters` directly from curve-relative offsets, and compile Slang Vulkan shaders with `-fp-mode default` so MoltenVK does not emit `[[clang::optnone]]` `NoContraction` helper calls that clobber vector registers on macOS Metal GPUs.
- Treat Windows `TrackPopupMenuEx` zero return after `WM_ENTERMENULOOP` as `NativeMenuStatus.Cancelled` even when modal message dispatch leaves a non-zero Win32 thread error.
- Prevent 1-ULP float32 rounding in intrinsic flex-line sizing and flexible-length resolution from prematurely wrapping items inside nested `FlexWrap.Wrap` containers.
- Fixed `TextTrimming.Fade` behavior with `NoWrap` and `TextMaxLines` limits.
- Fixed `AnimatedStyle` paint bindings to preserve `DashOffset` across `ShapeStroke` and `DashIntervals` updates.
- Fixed `Shape` box-paint override properties with compile-time `@Obsolete(..., true)` diagnostics pointing to `Fill` and `Stroke`.
- Fixed `Goo.Android` to suppress exporting an Android `Resource` designer class from `Goo.Android.dll`.
- Fixed `BrowserWindowHost` inheritance and removed stray startup logging in `Goo.Wasm`.
- Honor `Theme.Scope` mode-change transitions when invalidating subtree theme variants and skip theme-variant walks on unthemed windows.
- Fix `NativeAccessibilityTree` scrollbar range property naming, pin managed arrays with `fixed` pointers in `NativeAccessibilityText`, and remove a duplicate `Select` action branch.
- Guard `objc_msgSend_stret` on x64 macOS in `MacMenuBridge`, fix `NOTIFYICONDATAW` `Guid` alignment and recycle tray icon IDs in `WindowsTrayBackend`, and dispose the `Process` handle in `Diagnostics.Endpoint`.
- Register the SDL import resolver for `Goo.Audio` and replace the C-variadic `ca_context_play` P/Invoke with `ca_proplist` APIs on Linux.
- Consolidate desktop behavior test suites into domain-named files and remove dead Vulkan, layout, input, diagnostics, printing, and test-harness scaffolding.
- Invalidate `SubtreeCullable`, `HitContained`, and `PaintContained` when visual transforms or outlines toggle so transformed or outlined subtrees are not culled or missed during hit testing.
- Clear stale `VulkanWindowTarget` readback prerequisites before compiling a new scene frame so deferred text glyph uploads cannot trigger invalid cached text segment references during `CaptureAsync`.
- Cancel and commit default target values for in-flight style transitions on previously removed properties when `TransitionMs` becomes `0`, reduced motion is active, or `TransitionProperties` deselects them, and cancel queued transitions on deferred-layout target matches.
- Stop stepping the caret blink and scheduling blink wakeups for a focused `Entry` or `TextEditor` whose caret color has zero alpha or whose node opacity is zero, so an app drawing its own caret no longer wakes the frame loop twice a second while idle. The blink resumes when the caret becomes visible.
- Centralized desktop native library resolution in `Goo` (`SDL3`, `goo-harfbuzz`, `goo-harfbuzz-gpu`, and `libMoltenVK.dylib`), fixing `dotnet run` and portable `dotnet publish` on clean `osx-arm64` hosts and `Goo.DevTools` (`goo diff` and `goo inspector`) across `linux-x64`, `win-x64`, `win-arm64`, and `osx-arm64`.
- Fixed `Goo.targets` to use `$(DOTNET_HOST_PATH)` when invoking `Goo.ShaderEffectTool` and to evaluate `<GooShaderEffect>` items inside a target.
- Rebuilt `Goo.Accessibility` Windows runtimes without `VCRUNTIME140.dll`, removed unused `osx-x64` AccessKit binaries, and stripped `lib/` and `ref/` stub assemblies from `Goo.Accessibility` and `Goo.Templates`.
- Fixed `Goo.Templates` `NativeAot.pubxml` and `Trimmed.pubxml` to default `RuntimeIdentifier` to `$(NETCoreSdkRuntimeIdentifier)` instead of hardcoding `linux-x64`.
- Default `Goo.Templates` desktop starters, `Goo.Gallery`, and the `Goo.DevTools` inspector UI to `WinExe` so Windows GUI executables do not open a console window on launch.

### Removed

- Remove the ten hardcoded `Style.*Anim` properties (`BackgroundColorAnim`, `ColorAnim`, `BorderColorAnim`, `BorderStartColorAnim`, `BorderEndColorAnim`, `OutlineColorAnim`, `TextStrokeColorAnim`, `OpacityAnim`, `TranslateAnim`, and `ScaleAnim`) in favor of `Style.BindPaint` and `Blob.WithPaint` with `PaintSlot`.
- Remove `Application.VerifyState` and shadow verification double-builds now that `Cell` rebuilds are explicit.
- Remove `ImageDecodeLimits`, `ImageDecodeResult`, `DecodeColorManaged`, `TryDecodeColorManaged`, `LoadColorManaged`, `TryLoadColorManaged`, and `package Goo.Images` (`ImageVariants`, `ImageAssetStatus`, `ImageAssetResult`).
- Remove `ExternalImageSession`, `ExternalImageSource`, `ExternalImage`, `ExternalImage*`, `ExternalFrame*`, `VulkanExternalImageDescription`, and `ExternalImageSyncKind.KeyedMutex` in favor of `GpuSurface`, `Window.CreateGpuSurfaceSession()`, and `GpuSurfaceSession`.
- Remove `VectorAsset.Render(fit, key)` and `package Goo.Svg` in favor of the `Vector` element and `Svg` / `SvgParseException` in `package Goo`.
- Remove the separate `Goo.SoftwareRenderer` Mesa Lavapipe package and bundled Lavapipe build/fetch scripts.
- Removed `Goo.Printing` and `Goo.SpellCheck` subsystems from `Goo` and `Goo.Android`.
- Removed `State[T]`, `Cell.Set(ref ...)`, `Spacer`, `Sized`, `Each`, `KeyBinding`, `KeyBindings`, `PathBuilder`, `Vector`, `ScrollbarParts`, `AccessibilityAttachment`, `NativeDialogOwner`, and package-level length helper functions.
- Removed `Goo.Widgets` references from `Goo`, `apps/Goo.DevTools`, and interop samples.

## 0.32.13 - 2026-12-01

### Changed

- Removed unused internal helpers, dead shader sources, retired smoke and investigation projects, native build provenance manifests, and redundant generated documentation artifacts.
- Switched Goo.DevTools to the published Goo.Widgets NuGet package, folded desktop smoke modes into Goo.PackageSmoke, and embedded guides and compiler XML docs directly in Goo.PluginMcp.
- Streamlined CI workflows, tightened the repository .gitignore allowlist, and updated Dependabot configuration.

### Fixed

- Apply rich text span LetterSpacing after each grapheme of the styled span instead of before the span.
- Resolve live FontSource registrations inside Window.MeasureText when fonts are registered during the current frame.
- Decouple compiled ShaderEffect modules from internal primitive and clip buffers, handle clipped ShaderEffect compositing in Goo, and remove schema and tool-hash versioning locks.
- Restore Windows DirectComposition premultiplied transparent presentation (`DCompositionCreateDevice2`, `topmost = FALSE` below child HWNDs such as WebView2, `DXGI_SWAP_EFFECT_FLIP_SEQUENTIAL`, `Present1` dirty rects, monitor-matched adapter LUID selection, device-health checks, and clean visual teardown) so Mica and Acrylic backdrops work across GPUs and clear the Win32 GDI redirection surface during transparent resizes.
- Eliminate white resize gutters and shrink ghosting on Windows DirectComposition windows via bucketed monitor-floored capacity, outer-margin `ClearView`, `WM_NCCALCSIZE` pre-rendered grow frames with GPU-retired immediate present, and VBlank-synced shrink and diagonal frames.
- Report unscaled native logical dimensions from `Window.NativeWidth`, `Window.NativeHeight`, and `WindowMetrics` on physical-pixel HiDPI hosts (Windows and X11), align Windows menu, tray, and placement coordinates with `NativeScale`, and reclaim or preserve keyboard focus across out-of-process child HWNDs (`GetGUIThreadInfo`) on Windows.
- Track transparent `TextEditor` content damage in `VulkanSceneCompiler`, offset scrolled editor chunk bounds into viewport space, publish completed text atlas uploads after frame resource waits, invalidate the retained compile baseline on `ResourceDeferred` frames, and propagate `RedrawRequired` across all swapchain images.

## 0.32.12 - 2026-11-30

### Changed

- Unified Vulkan UI primitive rendering (`SolidBox`, `RoundedBox`, `Shadow`, `PerEdgeBorder`, `LinearGradient`, `RadialGradient`, and `Image`) into a single batched `GooBatchedUi` pipeline (`PainterBatcher`) with inline screen-space gradient dithering, out-of-band `>4` gradient stop records, and deferred `set=0` image descriptor binding (#452).
- Replaced rasterized R8/RGBA8 `VulkanClipMaskAtlas` clip textures with an SSBO-backed analytic `VulkanScissorTable` and shared shader clip-chain evaluator, enabling rotated and non-axis-aligned overflow clips across live windows, scrollbars, text inputs, and `RenderOffscreenAsync` (#814).
- Introduced `VulkanGraphicsPipelineKey` and replaced the fixed 34-entry `ShaderEffect` pipeline array with pinned built-in backdrop effects and a bounded 64-entry fence-safe LRU pipeline cache.
- Switched `Goo.ShaderGen` HarfBuzz GLSL compilation to pinned `slangc 2026.16`, synced `goo_effect.glsl` with `goo_effect.slang`, and emitted a single checked `VulkanShaderAbi.Generated.gs` source of truth.
- Updated the pinned .NET SDK floor in `global.json` and application templates to 10.0.404 (.NET 10.0.15).
- Relaxed `ExternalImageSession.ImportVulkan` for non-opaque external handles (`D3D11TextureNt`, `D3D12Resource`, `DmaBuf`) so non-Vulkan producers can omit `DeviceUuid`, `DriverUuid`, `AllocationSize`, and `MemoryTypeIndex` while auto-resolving Vulkan allocation size and memory type from image requirements and handle properties.
- Implemented `ExternalImageSession.ImportAndroidHardwareBuffer` via `VK_ANDROID_external_memory_android_hardware_buffer` and `VK_EXT_queue_family_foreign` with `AHardwareBuffer` retain/describe lifecycle, dedicated allocation, and foreign queue family ownership barriers.
- Fixed macOS `F_DUPFD_CLOEXEC` constant (`67` on macOS vs `1030` on Linux) in `ExternalNativeHandle.Duplicate` and replaced magic external-memory constants with `VkExternalConstants`.
- **Hybrid text rendering & emoji crash safety**: Replaced the fixed 256 KiB paged `hb-gpu` atlas cap with progressively growing atlas pages (up to 16 MiB) and growable workspaces, made color glyph effect outlines lazy, raised `MaxFontBytes` to 512 MiB, added a shelf-packed 2D RGBA `VulkanColorGlyphAtlas` for bitmap (`CBDT`/`sbix` PNG) and oversized emojis, and replaced unhandled glyph-encoding throws with deterministic fallbacks.
- **Two-stage shaping, caching, & free `ElementHandle`s**: Pooled `hb_buffer_t` and per-thread `hb_font_t` sub-fonts, eliminated `Substring`/`GCHandle` shaping copies, added `hb_font_get_nominal_glyph` fallback caching and ASCII fast paths, coalesced shaping-equivalent rich spans into `ShapedParagraph`, added byte-bounded run-shape and shared layout LRU caches with interval-width matching, and moved line display ranges onto `TextLine` while keeping `TextGeometry` lazy so `ElementHandle`s no longer bypass caches or trigger eager geometry builds.
- **Flat/pooled Vulkan text emission & retention**: Replaced per-glyph string hashing and 3x `atlasSet.FindIndex` scans with per-provider integer glyph tables and O(1) atlas slot hints, pooled segment storage without per-glyph validation arrays or `ResourceRefs`, hoisted `EmitGlyphPass` transforms/colors, broadened text retention to wrapped and undecorated rich text, and preserved resident SSBO subranges across mounts.
- **Windows shell & Acrylic cleanup**: Reverted `#925` (DirectComposition) and `#1037`, tracked per-HWND fullscreen state in `WindowsBackdrop` so fullscreen windows bypass caption/sizing hooks cleanly, and added `WM_GETMINMAXINFO` + `SHAppBarMessage` auto-hide taskbar insets aligned with `WM_NCCALCSIZE`.
- Replaced the 4 legacy scene range/leaf/text retention caches and `Node.VulkanOwner`/`VulkanOwnerToken` with a unified `VulkanNodePaintCache` and subtree viewport culling, removing redundant per-frame walk/record overhead.
- Moved scene `Compile()` ahead of `vkAcquireNextImageKHR` with a 3-state `DamageResult` (`Unchanged`, `PresentOnly`, `Rendered`) so hidden or offscreen paint ticks emit zero swapchain presents and preserve dirty flags until revealed (#970).
- Scoped `LayerScope` offscreen allocation to group effects/transforms/blend/opacity only, removing `BackdropBlur` and backgroundless rounded `Overflow.Hidden` wrappers from `LayerScope` (#954).
- Added a shared framebuffer backdrop grab (`R8G8B8A8_UNORM`) and compute Gaussian mip pyramid (`backdrop_mip.comp.slang` + `backdrop_blur.frag.slang`) integrated with `VulkanOffscreenLayerPool` so disjoint sibling glass cards share a single pass break and mip chain (#448).
- Separated `Shape` fill and stroke resolution onto `NodeShapeState` (`ShapeFillColor`, `ShapeFillGradient`, `ShapeStrokeWidth`, `ShapeStrokeColor`) instead of aliasing `BorderLeft*`/`Background*`, fixing `Shape` painted and box-shadow bounds (#1016).
- Unified `Affine2D` with column-vector `TransformRecord`/`PrimitiveTransform`/`SvgMatrix`, deduplicated curve math into `PathCurves`, fixed `PathRounded` on collinear `QuadraticTo` / `VectorPath.Parse` segments, lifted the 4-stop SVG gradient limit, and bound `VectorAnimationPlayer` handles directly instead of parsing `Blob.Key`.
- Stored `PathBandEncoding` directly on `VectorPathData` without mirrored collection wrappers, deduplicated per-frame path buffers via `SceneFrame.GetOrAddPath` and `VulkanPathFrameData`, and moved non-isotropic stroke metric computation onto CPU in `VulkanPathStrokeFrameData` (removing `path_stroke.comp.slang` and the shared `VulkanPathAtlas`/`VulkanPathResources`/`VulkanPathIdentityRegistry`/`VulkanPathScene` pipeline).
- Optimized Vulkan UI, text, backdrop blur, and analytic path shaders (`batched_ui_fast.frag.slang`, `hb_gpu_draw_fast.frag.spv`, hollow rounded borders, reduced backdrop blur taps) and elided redundant offscreen layers and backdrop copies with pooled layer reuse.
- Optimized analytic path band encoding and geometry preparation by skipping fill-only stroke metrics and degenerate curves, deferring edge flattening, reusing scale-invariant linear path caches, and replacing per-band sorts with a global pre-sort and useful band cap.
- Extended `VulkanSceneCompiler` warm traversal and paint-cache reuse with direct `Node` cache slots, transform-independent self-cache keys, and in-place `VulkanTextScene` segment retransformation under animating ancestor transforms.
- Extended `Resolver` direct-write fast paths to style updates, inherited propagation, duplicate/logical style lists, and per-node relative lengths (`n.HasRelativeLengths`), eliminating global `LengthDeclarations.Active` deoptimization.
- Pruned clean `FlexLayout` and `readRect` subtrees per node, arranged non-stretched children on the first pass in auto-cross containers, added epoch-guarded invalidation, short-circuited frozen `Blob` diffs in `Reconciler`, and deferred native accessibility tree rebuilds until activated.
- Added per-submission `VulkanUploadBatch` owned 1-to-1 by `VulkanFrameSlot` and `VulkanOffscreenTarget`, deferred image upload staging out of `VulkanImageScene.EmitCurrent()` (`Compile()`), deleted `HasUnsubmittedRecordedSharedUpload` and `AbortUnrecordedUploads`, fixed `DiscardUnpublishedOlderSourceVersions` on active pending uploads, and tightened `VulkanTextAtlas` / `VulkanTextAtlasSet` `flushPrepared` and command buffer state transitions (#1010).
- Decoupled image descriptors from physical slots in `VulkanImageResources` using a zero-boxing `VulkanImageDescriptorKey` dictionary, a `[]int32` free-list stack, and fence-gated `retiringDescriptors` (protecting active external session retirements from premature reuse).
- Replaced `allocationCount != 1u` single-item pooled-block eviction restrictions in `VulkanMemory.Budget` with two-pass eviction covering both suballocation hole reuse (`CanWindowFit`) and full pooled-block release (`BlockEvictionSerial`), passing `blockReleaseOnly = dedicated` for dedicated allocations.
- Consolidated image codecs, sources, and caches under `Goo/Images/`, replaced redundant multi-pass PNG/JPEG scanning with single-pass managed PNG decode into `NativeImage` and single-pass `ScanJpeg`, and added RIFF `WEBP` `EXIF` chunk orientation support.
- Skipped background shader pipeline pre-warming on CPU Vulkan devices and bound offscreen readback queue mailboxes to the window host so software-renderer capture does not contend with background LLVM compilation or miss wakeups.
- **Windows Consolas font resolution (`#1036`)**: Extended `FileSystemFontResolver` to resolve `consola.ttf`, `consolab.ttf`, `consolai.ttf`, and `consolaz.ttf` stems for `"Consolas"` (weights `400`/`700`, regular/italic/bold-italic) and `"monospace"`, with unit tests in `SystemFontResolverTests`.
- **Vulkan runtime hygiene & teardown cleanup**: Removed multithread-unsafe `setenv`/`unsetenv` mutations from `VulkanDiagnostics.StartupReport`, deleted dead `PresentationLatency`, `fatalExtensions`, dead `LiveObjectCount`, and write-only retention counters (preserving live `RetainedText*Count` metrics), disposed retained path identities on `MarkTeardownFailed`, and removed `VulkanSharedLease` forwarding boilerplate.
- **Indexed Vulkan diagnostic counters**: Replaced 136 duplicated diagnostic counter fields, mutators, snapshot properties, and JSON interpolations with a `VulkanCounterId`-indexed table.
- **Pruned Vulkan ABI & typed `Vk*` handles**: Pruned 531 dead `VK_*` constants and 25 dead type aliases from `Vulkan.Abi`, and replaced all 27 live `Vk*` handle aliases with `@StructLayout(LayoutKind.Sequential)` strongly typed handle structs.
- Split `VulkanWindowTarget` by extracting `VulkanDeviceBootstrap` (with 3-tier queue selection), `VulkanSwapchainPresenter`, `VulkanOffscreenRenderer` (pooling offscreen targets and async readback resources across pages), `IVulkanRecoveryParticipant`, and `IVulkanFrameResource[]`, and removed `SdlHost` downcasts from `Goo/Rendering/Vulkan/` via explicit `VulkanSurfaceHost` WSI hooks.
- Decoupled blocking `vkQueuePresentKHR` from `vkQueueSubmit2` across dedicated submit, present, and fence-wait lanes in `VulkanQueueWorker`, and hardened `VulkanStillBuffer`/`VulkanStillImage` with disposal locks and abandoned-handle cleanup.
- Fixed Windows maximize/live-resize repaint scheduling (`WindowScheduler`, `Window.Host`, `SdlHost`, live `WindowExposed` routing) and Win32 `WS_CAPTION`/DWM margin/client-compensated placement and modal `WM_ERASEBKGND`/timer hooks in `WindowsBackdrop`.
- Deferred Wayland minimize while GPU presentation is pending (superseding #941), replaced `Thread.Yield()` spinning in `Window.DetachEmbeddedPresentation` and `OffscreenRenderSession.Dispose` with signal-based waits (#830), removed blocking frame waits in `WaylandLayerWindow.Hide` (#965), and preserved Wayland output pixel density on session lock surfaces (#966).

### Fixed

- Fixed native popup menu focus-loss dismissal racing queued SDL focus events during live expose/resize event watches on macOS and Windows by checking synchronous native keyboard focus in `popupChainFocused`, skipping popup-menu focus-loss dismissal inside `SdlRuntime.WatchLiveWindowEvent`, and excluding non-resizable popups from live-expose servicing.
- Synced the frame profiler trace context before pre-acquire scene compilation so render-stage spans attribute accurately.
- Retried `SdlHost.RaiseMetrics` when a transient logical/framebuffer DPI mismatch skipped `MetricsChanged`, preventing newly opened or resized windows from staying at the previous layout size.
- Skipped scene plan compilation in `VulkanWindowTarget.BeginFrame` while the active frame slot is still in flight on the GPU, eliminating redundant `Vk.PlanCompile` retry work under GPU-bound load.
- Synchronized Windows live-resize Vulkan queue and in-flight GPU slot completion inside `WM_SIZE` and modal resize servicing so swapchain recreation does not abort on busy frames, handled `WM_NCCALCSIZE` (`wparam == 0` and `wparam != 0`) with `WS_CAPTION` retained for flush top chrome without custom `WM_NCPAINT` overrides, enabled `SWP_NOCOPYBITS` on all resizes, and applied client-compensated sizing to undecorated Windows frames.
- Stopped `Window.Close` from self-waking while waiting on in-flight GPU queue work and let `SchedulerWaitMs` and `CloseAfterRun` block in `WaitEvents` until `QueueWorker` signals completion, eliminating close-drain CPU spinning.
- Deferred native window close teardown while live-resize callbacks are active on the native stack and restricted Windows `WM_SIZE` live-resize servicing to active SDL event pumping.

## 0.32.11 - 2026-11-26

### Added

- Add composable `Grid`, `Overlay`, and `Dock` built-in `LayoutAlgorithm`s, multi-solver dispatch, sparse typed `LayoutKey` traits, and an upgraded `LayoutContext` with `ColumnGap`, `RowGap`, `Direction`, `ContentSize`, and `MeasureChild` constraints.

### Changed

- Optimize Goo's managed flex layout engine with compact `Node` storage, a thread-static scratch arena, unified sub-layouts, lazy `MinContent` probing, `NoWrap` text fast paths, clean-subtree pruning, and direct `Virtual` item placement.
- Source builds accept .NET SDK 10.0.403 or newer with the .NET 10 runtime installed; CI and release builds continue to use exactly SDK 10.0.403.

### Fixed

- Zero the Win32 GDI redirection surface (`BLACK_BRUSH`) on resize and paint and disable conflicting legacy `DwmEnableBlurBehindWindow` so transparent Windows Acrylic windows do not retain stale resize-edge marks.

## 0.32.10 - 2026-11-26

### Changed

- Build Goo and generated projects with G# SDK 0.5.803. The .NET SDK remains 10.0.403.
- Replace the vendored layout engine with Goo’s internal flex engine, correct flex geometry to match CSS, and let trailing whitespace hang when wrapping text.
- Stop shipping the separate Goo symbol package; Goo.dll retains its embedded portable PDB.

### Fixed

- Keep content-sized overflow clips large enough for pixel-snapped in-flow descendants, including text inside visible-overflow wrappers. Visible overflow, definite sizes and scroll viewports keep their existing rounding.
- Keep Wayland still-image layer windows unmapped until their first image is ready, avoiding a flash of the canvas color on startup.

## 0.32.9 - 2026-11-25

### Added

- Set an input region on Wayland toplevel and layer-shell windows so pointer input can reach surfaces behind them.
- Add still-image Wayland layer windows. Outputs that share a `LayerWindowImage` use one DMA-BUF allocation when supported, with a Vulkan swapchain fallback.

### Changed

- Use the Vulkan minimum FIFO swapchain image count for Wayland background layers.

### Fixed

- Fix missing SVG paths under animated ancestors and clipped gradient fills in transformed SVG groups.

## 0.32.8 - 2026-11-25

### Fixed

- Stop repeated in-app drag-over callbacks when the pointer and drop target stay unchanged.
- Keep the last Wayland layer-window buffer visible while a size request waits for a configure, so new content is not clipped to the old size.

## 0.32.7 - 2026-11-25

### Fixed

- Close Wayland layer-shell applications cleanly when the compositor disconnects.
- Keep Vulkan frame submissions from failing when another window has image uploads that are queued but not recorded.
- Keep closing or hiding a window with a deferred frame from failing while another window has recorded image uploads in flight.
- Prevent Wayland layer windows from stretching the old frame during resize.
- Keep unchanged Vulkan scene ranges reusable when an animated stroke updates its path.

## 0.32.6 - 2026-11-25

### Fixed

- Keep other windows presenting when a Wayland layer window is covered.

## 0.32.5 - 2026-11-24

### Fixed

- Wayland layer windows with keyboard interactivity disabled still receive clicks after hiding and showing.

## 0.32.4 - 2026-11-24

### Added

- `ImageSource.CopyPixels` copies premultiplied RGBA pixels into a caller-owned buffer.
- Decode WebP images and thumbnails, including lossy and lossless images with alpha and the first frame of animated WebP.

### Fixed

- Keep layer-shell protocol descriptors alive after a layer window closes, so an event queued for it no longer crashes the Wayland event pump.

## 0.32.3 - 2026-11-24

### Added

- Add `Window.SetLayerGeometry` to update a Wayland layer window without closing it.
- Add `Window.CaptureCompleted`. It reports that a requested capture is ready to poll, even when the window is idle.
- Add `ImageSource.LoadThumbnail` overloads for encoded memory and streams.
- Add `Image.KeepPreviousWhilePending` to keep the previous frame and intrinsic size while a different image source loads.
- Native popup menus and tooltips have transparent corners where the platform supports alpha, and stay opaque otherwise.
- Add `NotificationMessage.Silent` to request a desktop notification without sound.
- Add `Window.IconPngs` for several icon sizes. Windows selects the closest size for each icon slot.
- Add an `Application.AcquireSingleInstance` overload with an election scope. The native application identity does not change.

### Fixed

- Resize and redraw idle Wayland layer windows without waiting for unrelated events.
- Open transparent windows as opaque when Vulkan cannot provide per-pixel alpha. Use `Window.IsTransparent` to check the result before rendering.
- Let Vulkan frames create pipelines without waiting for background preparation of other pipelines.
- Draw single-axis scroll containers when an ancestor scrolls them into view.
- Keep virtual rows from overlapping when their positions change during a window layout transition.

## 0.32.2 - 2026-11-23

### Added

- `Window.BeginMove()` and `Window.BeginResize(WindowEdge)` start a system move or resize. Call them from a pointer, touch or key press handler. Windows uses the pointer drag or its keyboard move and size mode. Wayland sends `xdg_toplevel.move` or `resize` with the serial of the latest input event.
- `Window.ShowSystemMenu(Point)` shows the platform window menu.
- `Window.MaximizeButton(Button)` marks a custom maximize button. On Windows 11, hovering it shows the Snap Layouts flyout.
- Add Wayland session locks with one Goo window per output and active keyboard layout notifications.

### Changed

- Undecorated resizable windows now resize from a border outside the window. On Windows and Wayland with the Goo SDL build, inside corner squares of `ResizeBand` size still resize. Edge controls and scrollbars keep the inside edge between the corners.
- Wayland: undecorated resizable windows get a 12 px outside resize border with a shadow. The xdg window geometry excludes it. Other Linux SDL builds keep the inside `ResizeBand`.
- Windows: undecorated resizable windows use the native sizing frame outside the client area.
- macOS: undecorated resizable windows use the AppKit resize area and no inside `ResizeBand`.
- Linux Goo apps can now connect over an inherited `WAYLAND_SOCKET` without `WAYLAND_DISPLAY`.

### Fixed

- Keep flex item sizes finite and distribute space correctly when layout hits both minimum and maximum size limits.
- Layer-shell windows close normally when the compositor disconnects, instead of throwing "Layer-shell event dispatch failed". Protocol errors still throw.
- Undecorated windows now use the full `ResizeBand` width on the right and bottom edges. These edges were one pixel narrower than the left and top edges.
- Undecorated windows: controls with `OnClick` at a window edge, such as WindowChrome Close, now get clicks inside the resize band. Focusable-only content still resizes there.
- Undecorated windows: each corner now resizes within `max(2 * ResizeBand, 16)` of the corner, not only `ResizeBand x ResizeBand`.
- Undecorated windows on Linux and Windows: the pointer now shows the resize cursor whenever a press would resize. Before, the content cursor could replace it. macOS keeps the content cursor, because SDL starts no resize from hit-test results there.
- Windows: `ResizeBand` now uses logical pixels and follows the display scale. Before, it used physical pixels.
- Touch and trackpad gestures still work after a previous gesture target is unmounted.
- Skip Vulkan presents for minimized SDL windows and bound the Vulkan queue worker join at process exit.
- Fix an intermittent crash at process exit with software Vulkan. At exit, Goo waits for all submitted rendering to finish. Only a present call blocked for more than 5 seconds is abandoned, and no new work starts after it.
- Keep undecorated Wayland window handles off constrained edges without blocking resize at shared dividers.
- Wayland: Match resize geometry to the Vulkan frame and pace swaps across resize generations on direct xdg-shell windows.
- On Windows, keep Goo from claiming keyboard focus while a native child window owns it.

## 0.32.1 - 2026-11-20

### Changed

- Generated desktop and Android projects include the G# SDK version from Goo's `global.json`. MCP starters use the selected checkout's version, or the version bundled with the plugin when no checkout is selected.

### Fixed

- Border radius transitions and removals now preserve declaration order between `BorderRadius` and individual corners.
- Keep text editor caret, hit testing, selection rectangles, and native accessibility text geometry available while the editor changes size through a layout transition.
- Let shader effects such as the touch magnifier sample backdrop pixels outside rounded overflow clips without changing the visible clip.
- Limit progressive JPEG decoding to 500 scans per image.
- Stop Vulkan startup reports from delaying window creation when a child process keeps stderr open.
- Fix rendering of rounded Shape corners and non-uniform premultiplied external images.

## 0.32.0 - 2026-11-20

### Added

- Add optional startup graphics reports through `VulkanDrivers.StartupReportPath` or `GOO_VK_STARTUP_REPORT`. Reports include local platform details, native payload hashes, loader messages, failed attempts and software fallback outcomes. Reporting is off by default.
- Add a PowerShell 7.6 guide and a script-module log viewer sample with verified Goo callbacks, virtual rows, dialogs and ThreadJob results.
- Optional `Goo.SoftwareRenderer` package with pinned Mesa lavapipe for Windows x64 and Linux x64, NativeAOT deployment and automatic hardware-first fallback without restarting the process. `VulkanDrivers.Direct` and `Exclusive` now also support Linux Wayland.
- Add a Visual Basic guide and checked .NET 10 samples for Goo state, composition, input, layout, widgets, async work and NativeAOT publishing.
- Add the experimental, non-packable Goo.Wasm host with demand-driven WebGPU rendering of scene-compiled boxes, rounded corners, borders and outline text. Text uses app font assets, the shared glyph atlas layout and Slang-generated WGSL. Pointer input updates Cell state without idle frames.
- Add browser build targets for the unchanged G# starter and documented C# and Visual Basic counters. Build the counters and validate five WGSL shaders in an advisory workflow. Hosted CI has no deterministic RADV browser runner, so browser checks do not gate desktop releases.
- Images, gradients, effects, retained text transforms, clipping, scrolling, keyboard input, IME and browser accessibility are not supported yet.
- Read a desktop window's native handle, platform kind and display through `Window.NativeHandle` without blocking Goo input.

### Changed

- Add the C# 14 guide and NativeAOT sample check, and direct F# users to community-maintained FunGoo.
- Build Goo, tools and generated applications with G# SDK 0.5.698. The .NET SDK remains 10.0.403.
- Rebuild G# dependencies with the same SDK. G# 0.5.698 requires the newer data-struct constructor metadata.
- Extend `TransitionProperties` with outline width, color and offset, text stroke width and color, text shadow stacks, background gradients, shape corner radius, stroke trim bounds, miter limit, dash phase and intervals, selection color and editor caret color. These use the existing duration, delay, easing and reduced-motion policy. Text shadow counts must match. Gradient types and stop counts must match. Dash interval counts must match after odd-count normalization. Incompatible values remain discrete. Transparent text shadows retain their declared slots for fades. `All` now includes these values. Use an explicit selector list or `TransitionMs: 0` to keep them discrete. Use the new `BackdropBlur` selector to opt in explicitly. Backdrop blur already animates under `All`.
- Preserve float64 precision for shape geometry, dash values and gradient geometry during transitions.
- Box shadow colors now interpolate with premultiplied alpha, like other style colors.

### Fixed

- Prevent deferred text glyphs from staying missing when a retained scene range is replayed.
- Document how outward outlines fit inside non-scrolling clipping ancestors.
- Clarified that an unreachable Linux session bus returns `NotificationStatus.Failed`, while a missing notification service returns `Unsupported`.
- Document RadialGradient as elliptical geometry normalized to the box dimensions.
- CustomRole descriptions no longer replace built-in native accessibility roles.
- Password entries now expose a protected native accessibility role while keeping their text masked.
- Read-only text controls no longer advertise editable accessibility state or the SetValue action when metadata declares them writable.
- Linux accessibility now exposes label, description, ownership, flow and error relations, expanded, invalid and popup states, and heading levels through AT-SPI.
- Apply BorderRadius to all four corners so later shorthand declarations override earlier corner values.
- The CRT rendering regression fixture uses the same RGB mask phase on lavapipe, RADV and NVIDIA.
- Clarify that custom layout child counts and indices exclude Portals.
- Honor DisplayChanged subscriptions added or removed after Window.Open.
- Describe drag start distance as Euclidean distance from the press point.
- Honor exclusive Vulkan driver selection when the direct driver list is empty.
- Preserve premultiplied RGB when sampling external images.
- Linux file dialogs now return `Unsupported` for portal capability errors, including an unknown FileChooser method, instead of `Failed`.
- Render large finite linear gradient angles without overflowing the radians conversion.
- Fit ellipses with resolved inline typography for unwrapped and line-limited rich text.
- Allow layer windows to show after hiding before their first presentation.
- Releasing native dialog ownership no longer claims focus from a native child. An unfocused release does not restore the previous Goo element.
- A pointer press recovers a focused window's input gate when no modal input or popup is active.
- Reject repeated scan components in sequential JPEG images before they can cause excessive decode time.
- Restore Goo input when a native-owner lease ends while its window is still focused, including when no Goo element had focus.
- Keep nested baseline alignment and following content stable when cached layouts have already been snapped to device pixels.
- Return a typed offscreen failure when a page build throws an exception.
- Linux open-file dialogs now use an existing initial file's parent folder without changing save-file name suggestions.
- Bound curve subdivision in device pixels. Keep small ellipses and rounded paths compact, and refine cached geometry for larger transforms and display scales.
- Bound PDF renderer and print dialog owner error detail in PrintResult.
- Interpolate matching relative transform units before resolving them to pixels.
- Restore the previous editor command handler when a rich text clipboard binding is disposed.
- Round scroll offsets half up like layout placement, so content at a whole-pixel distance from the viewport edge no longer paints 1 px off at half-pixel scroll offsets.
- Pixel snapping no longer moves whole-pixel positions above 8,388,608 px in very long scroll content.
- Keep backdrop replacement blend state in the Vulkan shader pipeline cache identity.
- Refresh layout transition positions inside retained `Sized` content until motion settles.
- Preserve small PanelTransform scale factors instead of rounding them to zero.
- Record recoverable Vulkan driver discovery errors as warnings during the hardware probe, so successful software fallback does not report a fatal validation failure. Preserve validation-layer and runtime errors.
- Apply staged normal window size after an earlier Size initializer.
- Darken the starter template and interop sample accent to `#3664E0` so button text meets the 4.5:1 WCAG AA contrast ratio.
- Apply SVG root transforms with the same parsing and view-box mapping as group transforms.
- Text hinting takes the x-height from the `x` glyph when the font declares a taller x-height, so lowercase tops line up in fonts such as Selawik.
- Keep tween positions finite between opposite extreme finite endpoints.
- Scale default vector stroke widths and dash lengths from view-box units when `Shape.Fit` resizes a path. Keep `NonScalingStroke` in window logical pixels.
- Keep retained virtual-row content at its viewport position when fractional measurements change pixel rounding.
- Reject reads from VirtualOutput outside its realization callback.
- Keep the last virtual row fully visible when follow-end or item alignment reaches a fractional scroll maximum.
- Document the single-use Window lifecycle and reject reopening with a clear InvalidOperationException. Create a new Window after closing.
- Restore mouse and keyboard input after Windows native menu popups close without an application switch.
- Distribute flex grow space before minimum-size clamping so constrained items do not take space from their siblings.
- Keep SVG goldens exact on CPU devices and allow bounded hardware color and edge-coverage differences.
- Accept unchanged framebuffer extents in the resize test fixture without requiring a new swapchain generation.
- Let the window loop sleep while initial image uploads and prior presentation fences are pending. Queue completion wakes the window without polling on the UI thread.
- Keep definite widths when measuring automatic flex minimum heights. This prevents gaps and overlapping rows in the DevTools selected-element details panel.
- Interpolate computed width and height with position in `LayoutTransition` for application commits. Single-line flex placement and absolute insets follow visible sizes without remeasuring or scaling children. Wrapped flex, custom layout and `Sized` keep their target local placement. Resize, scale and resource updates apply at once without restarting application motion. Paint, hit testing, metrics and accessibility use the same bounds. App retargets preserve velocity on all four axes.
- Arrange scrollbar parts inside anchored and unanchored portals so overflowing popup content shows its scrollbar.
- Exclude descendants outside rounded corners from hit testing when both overflow axes clip. Hidden and Scroll overflow now use the same rounded box for normal pointer hits, diagnostic hits and hit chains. Visible overflow is unchanged.
- Remove dark seams between selected text runs and adjacent selected lines.
- Report keyboard focus lost to app-owned Windows child windows and restore Goo keyboard input when the user clicks Goo content.
- Keep native child windows above transparent Windows content when DirectComposition and Vulkan D3D11 image and fence sharing are available.

## 0.31.0 - 2026-11-14

### Added

- Read process identity with `Application.Configure(assembly)`. Set the MSBuild `Product`, `InformationalVersion` and `GooPackageId` properties.
- Set `Application.VerifyState` to enable or disable tracked-state verification. Its default follows debugger and DevTools sessions.
- `Window.SizeToContent` measures selected root axes once before the first map. Set `SizeToContent.Width`, `Height` or `Both`, with optional `MinSize` and `MaxSize` bounds.
- `SizeToContent` keeps the declared `Size` on root axes with percentage, viewport-relative or mixed container-dependent sizes. Descendant `Vw` and `Vh` resolve against that declared size during measurement. Remove container-dependent root sizes to measure those axes from content.
- Add `NativeDialogs.ShowError(title, message)` for a synchronous ownerless error box before any window or after the last window closes. It returns `MessageBoxResult`. Check `Status` and native failure detail in `Error`.
- Add `Platform.OpenAsync(target, cancellationToken)` to start the system handler for an absolute path or URI. Check `PlatformOpenResult.Status` and `Error`.
- Use `Cell.Mount<TInput, TCell>(key, input, factory)` to combine typed input with constructor dependencies. Goo stores new input on each parent diff and calls the factory only for a new mount.
- Consume window-owned `WindowFocus` and `WindowClipboard` services. `ClipboardTextResult` has a public constructor for embedded host overrides. `Platform` is a static service.
- Use protected `Cell.Host`, `Mounted()` and `Unmounting()` instead of passing the window into each Cell or scheduling mount-time work with a timer. `Mounted()` runs after the first layout and before paint. Its overrides apply the normal callback rebuild rule unless they call `base.Mounted()`. The default hook does not request a rebuild. `Unmounting()` runs before handles detach and does not request a rebuild.
- Use protected `Cell.Post(action)`, `After(delayMs, action)` and `Every(intervalMs, action)` for Cell-owned callbacks. Goo drops pending work at unmount and applies its callback rebuild rule after each action.
- `Cell.Post`, `After` and `Every` throw during `Build`. Schedule from `InputChanged`, `Mounted`, callbacks or continuations instead.
- Pass `Cell.Lifetime` to cancellable work and use `Cell.Latest(name)` for replaceable requests. Read them after window binding, not in constructors, where they throw `InvalidOperationException`. Goo cancels these tokens after `Unmounting()` returns and before `IDisposable.Dispose`.
- Before window binding, `Cell.Post` returns false and `Cell.After` and `Cell.Every` return inactive timers. Start owned work after binding, from `InputChanged`, `Mounted`, callbacks or continuations.
- Use `ElementHandle.SelectText(start, end)` to focus and select UTF-16 offsets, including one request made before mount.
- Use `IsAtEndX` and `IsAtEndY` on handles or metrics snapshots instead of an application epsilon. Use `ScrollToEnd()` to animate to the range end.
- Add `AsyncImageSource` with a Task-returning loader. Keep the source in a field or model. Loads share their result. Releasing the last pending lease cancels its token. Failed loads retry on the next acquire. Goo updates the image on its UI thread without an app rebuild call.
- Add `Image.Placeholder` and `Image.Fallback`. Their content fills and clips to the image box without changing its measured size.
- Add `Assets.Open(assembly, name)` and `Assets.ReadAllBytes(assembly, name)`. Exact manifest resource names take priority over files beside the application.
- Add `GooAsset` build items. Files copy to output for normal builds and embed for single-file or NativeAOT builds. Add `Embed="true"` to `GooShaderEffect` to embed its compiled program. Load it with `ShaderEffectProgram.Load(assembly, name)` without the `.goo-effect` extension.
- `LayoutSize` has a positional constructor. Use `LayoutSize(width, height)` to create a layout size.
- Add `Each(items, itemKey, itemBuilder)` and `Blob.Each` to build keyed children from data. Explicit child keys take precedence. Spread the result into a container.
- `Length` supports `Em`, `Rem`, `Vw`, `Vh`, mixed arithmetic, intrinsic sizes, and `LayoutContext.ResolveLength`. Use `Length.MinContent`, `Length.MaxContent`, or `Length.FitContent(limit)` on size declarations, and keep animations in one unit.
- `LayoutContext.ResolveLength` returns `nil` when a nonzero percentage has no finite basis. `Em` uses the custom-layout container's font size.
- `Length.Em`, `Length.Rem`, `Length.Vw` and `Length.Vh` factories for other .NET languages.
- Use `Row` and `Column` for fixed-axis flex containers and `Spacer()` for free space. Set their axis through the Blob type, not `FlexDirection` in declarations or state styles.
- Use `Flex: n` for grow n, shrink 1 and basis 0. `Inset` accepts `Edges` in top, right, bottom, left order. Uniform lengths also work. Later declarations override individual parts.
- `AccessibilityName` and `AccessibilityRole` use non-null `string` and `AccessibilityRole` values. Use `""` or `AccessibilityRole.Auto` for defaults and coalesce optional inputs. A later `Accessibility` declaration replaces all fields.
- `Row.HitTestSelf` and `Column.HitTestSelf` override automatic pointer hit testing, like `Container.HitTestSelf`.
- Use `Anim.Play(from, to)` with `Motion.Default`, or `Anim.Play(from, to, spec, specs ...)`, instead of `Snap(from)` followed by `To(to, ...)`. Each call restarts the animation without invalidating the owner. Call from an event, `Mounted` or a callback, not unconditionally in `Build`.
- Use `Motion.Delay(delayMs, spec)` to hold an animation's start value before running its simulation, with the delay in milliseconds and no delay when motion is reduced or disabled.
- `OnPointerDrag` captures primary-pointer drags without hover callbacks. Events provide local position, translation, per-sample delta and lifecycle phases. Threshold and axis properties control when a drag starts.
- Replace drag-only press, move, release and cancel handlers with `OnPointerDrag`. Remove pointer-id and dragging fields, manual capture and manual rebuild calls.
- Use `GesturePhase.Started`, `Changed`, `Completed` and `Canceled` for drag phases. Read `Reason` for cancellation. `Delta` on `Started` excludes pre-threshold movement. Goo supplies drag events and their init accessors are internal.
- Set `PointerDragAxis` to `LayoutAxis.Horizontal` or `Vertical`. Use nil for both axes. Thresholds and coordinates use layout units. After a drag starts, the press does not produce `OnClick`.
- Drags wait for nonzero movement past `PointerDragThreshold` in `PointerDragAxis`. Child clicks remain available until the drag starts. An enclosing scroller claims touch movement along its scroll axis first. Keep horizontal drag handles inside vertical scrollers on `LayoutAxis.Horizontal`.
- Add `AccessibilityAttachment` to attach field relationships and validation state without changing supplied elements or layout.
- Add `Sized(build)` and `Blob.Sized(build)` for content that depends on its allotted size. Replace size listeners and whole-Cell rebuilds with a builder that reads `LayoutSize` in layout units. Give the element space through layout. Its content has no effect on its own size. State and context reads refresh only the retained content.
- `State[T]` tracks reads in Cell builds and retained builders. Changed values invalidate their readers. Equal writes do nothing.
- `Window.State`, `IsFocused`, `Size`, `NativeWidth`, `NativeHeight`, `UiScale`, `PixelScale`, `Preferences`, `Modifiers`, `Focus.EditsText`, `Focus.Editor` and `Focus.Selection` track their Cell and retained-builder readers. Changes rebuild only readers of the changed value.
- Compose inline text with `Text("plain", TextSpan("styled", style))`. Plain strings convert to unstyled spans. Use `Selectable: true` for text selection and copy without editing. Set `Text.SelectionColor` to change the highlight color.
- Parse SVG path data with `VectorPath.Parse(data, viewBox)` and append closed contours with `PathBuilder.Ellipse`, `Rectangle`, and `RoundedRectangle`.

### Changed

- Breaking: Move process startup and activation to static `Application`. Replace `Window.ConfigureApplication` with `Application.Configure`, `Window.ApplicationActivated` with `Application.Activated`, `Window.PostApplicationActivation` with `Application.PostActivation`, and `window.Run()` with `Application.Run(window)`.
- Breaking: Replace `Window.InitializeApplicationActivation` and `SingleInstance.AcquireAsync` with synchronous `Application.AcquireSingleInstance(arguments, timeoutMs)` before opening a window. Configure the identity first and retain the primary lease until shutdown.
- Breaking: `Window.Open()` throws `GraphicsUnavailableException` when no usable Vulkan device, surface or required feature exists. Catch this type for graphics startup failures. Other startup errors keep their exception types.
- Breaking: Replace `Window.Width` and `Height` with `Size`, `MinWidth` and `MinHeight` with `MinSize`, and `MaxWidth` and `MaxHeight` with `MaxSize`. Each pair uses `LayoutSize(width, height)` in layout units. Read `NativeWidth` or `NativeHeight` for native logical units.
- Breaking: `SetTopmost` and `SetFullscreenDisplay` replace `TrySetTopmost` and `TrySetFullscreenDisplay`. Rename calls and keep handling `WindowOperationResult`.
- Breaking: Initialize `Topmost` before `Open`. Replace runtime property assignments with `SetTopmost(value)` and handle the result.
- Breaking: Window scalar settings and `WindowMetrics.UiScale` now use `float64`. Remove casts to `float64` when reading `UiScale`, `PixelScale`, `DragStartDistance`, `WheelScrollScale`, or `ResizeBand`.
- Breaking: Replace `WindowMetrics.LogicalWidth` and `LogicalHeight` with `NativeWidth` and `NativeHeight`. Replace the first two `OffscreenRenderOptions` constructor arguments with `LayoutSize(width, height)` in layout units. Read `Size.Width` and `Size.Height` instead of `LogicalWidth` and `LogicalHeight`. Its deconstruction now returns one `Size` output instead of two scalar size outputs.
- Breaking: `DragStartDistance` now uses Euclidean distance in layout units, matching `PointerDragThreshold`. Diagonal movement can start a drag sooner than the old per-axis test. The defaults remain 8 for mouse and pen and 4 for touch.
- Breaking: Platform input coordinates and wheel deltas, `WindowDisplay.ContentScale`, and `PlatformPreferences.TextScaleFactor` now use `float64`. Remove `float32` coordinate casts before calling `PlatformInput`. Pointer pressure remains `float32`.
- Breaking: Move window clipboard calls to `window.Clipboard`: `GetClipboardText()` -> `ReadText()` (`string` -> `ClipboardTextResult`), `SetClipboardText(value)` -> `WriteText(value)` (`void` -> `ClipboardWriteResult`), `GetClipboardFormats()` -> `GetFormats()`, `ReadClipboardFiles()` -> `ReadFiles()`, `ReadClipboardImage()` -> `ReadImage()`, `ReadClipboardDataAsync(types)` -> `ReadDataAsync(types)`, and `WriteClipboardAsync(data, intent)` -> `WriteAsync(data, intent)`. Check result status before reading text or assuming a write succeeded.
- Breaking: Replace protected `EmbeddedWindowHost.GetClipboardText() string` and `SetClipboardText(value)` overrides with `ReadClipboardText() ClipboardTextResult` and `WriteClipboardText(value) ClipboardWriteResult`. Construct results with explicit status, text and optional error. The defaults return `Unsupported`.
- `WindowClipboard.ReadDataAsync` and `WriteAsync` accept a trailing optional `CancellationToken`. Pass a token to cancel the wait and discard a late native result.
- Breaking: Replace `Cell.Mount<TCell>(factory, key)` with `Cell.Mount<TCell>(key, factory)`. The parameterless mount now uses one optional key parameter.
- Breaking: Replace `Window.SetTimeout(action, delayMs)` with `Window.After(delayMs, action)` and `Window.SetInterval(action, intervalMs)` with `Window.Every(intervalMs, action)`. These window timers do not rebuild a Cell.
- Breaking: Replace `Cell.Mount<TCell>(key, configure)` with typed input through `Cell.Mount<TInput, TCell>(key, input, factory)`. Put one-time setup in the constructor or factory.
- The getting-started guide and tutorials use `Row`, `Column`, `Application.Run`, `Window.Size`, and `Cell.Host`. Use `Name(){children}` for a child-only container. Put changing child values in a typed input, not a mount configuration callback.
- Reduce text-paint shader compilation cost and skip clip pipeline creation when no clip region is dirty.
- Breaking: `Rebuild` on a mounted Cell throws when called off its window's UI thread. Use `Cell.Post` to apply background results. Goo handles callback rebuilds.
- Reduce pointer callback work when reconciling unchanged elements.
- Breaking: `ElementHandle.ScrollToItem(key, alignment = ScrollAlignment.Start, settle = true)` replaces both overloads and holds one unknown-key request for up to three frames. Remove delayed reveal timers and call it directly. Use `ScrollAlignment.Nearest` for minimal movement.
- Breaking: `ElementHandle.ScrollTo` and `JumpTo` accept optional axes. Use `ScrollTo(y: value)` or `JumpTo(y: value)` to keep the horizontal offset.
- Breaking: `ElementMetrics` positional deconstruction adds `IsAtEndX` and `IsAtEndY` after `RawBorderBox`. Add both outputs or read the named properties instead.
- Reduce scene compilation work for transparent leaf containers and buttons.
- Reuse exact plain-text width measurements after the wrap width changes.
- Breaking: Blob and Style declarations can be changed while you build them. Once Goo receives a Blob, property assignments, `Add`, and child-list mutations throw `InvalidOperationException`. State styles and retained declaration objects freeze with their Blob. Shared child lists are copied at hand-off.
- Breaking: Return a new Blob when its declaration changes. Returning the same Blob does not refresh it. Virtual items no longer write keys into authored content. `Each` rejects a previously handed-off Blob that has no key. Set its key before hand-off or return a new Blob.
- Breaking: `TextInputOptions.AutofillHints` remains `[]string`. Assignment and reads copy the values. Changing a returned array does not change the stored hints.
- Breaking: `WindowMetrics.Deconstruct` uses `width` and `height` out parameters instead of `logicalWidth` and `logicalHeight`. The `LongPressGesture` duration parameter is now `durationMs` instead of `durationMilliseconds`. Update named arguments.
- Breaking: These 56 public classes are now sealed in CLR metadata: `Goo.ClipboardDataResult`, `Goo.ClipboardWriteResult`, `Goo.DashPattern`, `Goo.DragData`, `Goo.DragSource`, `Goo.DropTarget`, `Goo.ExternalFrameResult`, `Goo.ExternalImageResult`, `Goo.ExternalImageSessionResult`, `Goo.ExternalImageSession`, `Goo.ExternalImageSource`, `Goo.ExternalImageSync`, `Goo.ExternalImageWindowsDevice`, `Goo.ExternalImage`, `Goo.FontSource`, `Goo.GestureInput`, `Goo.Gestures.DoubleTapGesture`, `Goo.Gestures.LongPressGesture`, `Goo.Gestures.PanGesture`, `Goo.Gestures.TransformGesture`, `Goo.ImageColorProfile`, `Goo.ImageDecodeResult`, `Goo.Images.ImageAssetResult`, `Goo.Images.ImageVariants`, `Goo.Images.ImageVariant`, `Goo.LayerWindowOptions`, `Goo.MessageBoxButton`, `Goo.MessageBoxOptions`, `Goo.MessageBoxResult`, `Goo.NativeAccessibilityAdapter`, `Goo.NativeDataDrop`, `Goo.NativeDialogOwnerLease`, `Goo.NativeDialogs`, `Goo.NativeFileDrag`, `Goo.NativeFileDrop`, `Goo.NativeMenuBar`, `Goo.NativeMenuItem`, `Goo.NativeMenuResult`, `Goo.NativeMenus`, `Goo.OffscreenRenderSession`, `Goo.PopupResult`, `Goo.PopupWindow`, `Goo.Scrollbar`, `Goo.ShaderEffectData`, `Goo.ShaderEffectProgram`, `Goo.ShaderEffect`, `Goo.TransferData`, `Goo.TransferRepresentation`, `Goo.VectorAsset`, `Goo.VectorNode`, `Goo.VectorPaint`, `Goo.VectorStroke`, `Goo.VulkanExternalImageDescription`, `Goo.WindowCapture`, `Goo.WindowDisplay`, `Goo.WindowTimer`. Compose these types instead of subclassing them. For custom gestures, derive from `GestureRecognizer` instead of `DoubleTapGesture`, `LongPressGesture`, `PanGesture` or `TransformGesture`.
- Breaking: `AccessibilityRelationships` changes these declaration properties from `init` to guarded `set`: `ActiveDescendant`, `Controls`, `DescribedBy`, `ErrorMessage`, `FlowTo`, `LabelledBy`, `Owns`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `AccessibilityValue` changes these declaration properties from `init` to guarded `set`: `Maximum`, `Minimum`, `Now`, `Text`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Accessibility` changes these declaration properties from `init` to guarded `set`: `Actions`, `Atomic`, `Busy`, `Checked`, `ColumnCount`, `ColumnIndex`, `CustomRole`, `Description`, `Expanded`, `HasPopup`, `Hidden`, `Invalid`, `Level`, `Live`, `Modal`, `MultiSelectable`, `Multiline`, `Name`, `OnAction`, `Orientation`, `PositionInSet`, `Range`, `ReadOnly`, `Relationships`, `Required`, `Role`, `RowCount`, `RowIndex`, `Selected`, `SizeOfSet`, `Value`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Blob` changes these declaration properties from `init` to guarded `set`: `Accessibility`, `AutoFocus`, `DisabledStyle`, `Disabled`, `DragSource`, `DropTarget`, `FocusTarget`, `Focusable`, `Gestures`, `Handle`, `KeyBindings`, `Key`, `LayoutTransition`, `OnBlur`, `OnClick`, `OnFocus`, `OnKeyDown`, `OnKeyUp`, `OnPointerCancel`, `OnPointerDown`, `OnPointerEnter`, `OnPointerLeave`, `OnPointerMove`, `OnPointerUp`, `OnTextCandidates`, `OnTextCompositionCancel`, `OnTextComposition`, `OnTextInput`, `OnWheel`, `TabStop`, `TransitionDelayMs`, `TransitionEasing`, `TransitionMs`, `TransitionProperties`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Button` changes these declaration properties from `init` to guarded `set`: `Children`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Container` changes these declaration properties from `init` to guarded `set`: `Children`, `HitTestSelf`, `Layout`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `FocusScopeOptions` changes these declaration properties from `init` to guarded `set`: `InitialFocus`, `Modal`, `RestoreFocus`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Image` changes these declaration properties from `init` to guarded `set`: `Fit`, `PixelsPerUnit`, `Source`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Portal` changes these declaration properties from `init` to guarded `set`: `AnchorRect`, `Anchor`, `CollisionBounds`, `HideWhenAnchorClipped`, `Placement`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Scrollbar` changes these declaration properties from `init` to guarded `set`: `FadeMs`, `HideDelayMs`, `HitThickness`, `Inset`, `MinThumbLength`, `ReserveSpace`, `Thickness`, `Thumb`, `Track`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Shape` changes these declaration properties from `init` to guarded `set`: `CornerRadius`, `FillRule`, `Fit`, `Path`, `StrokeEnd`, `StrokeStart`, `UseCurrentColor`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Style` changes these declaration properties from `init` to guarded `set`: `AlignContent`, `AlignItems`, `AlignSelf`, `AspectRatio`, `BackdropBlur`, `BackgroundColorAnim`, `BackgroundColor`, `BackgroundGradient`, `BackgroundImageFit`, `BackgroundImageSource`, `BasedOn`, `BlendMode`, `BorderBottomLeftRadius`, `BorderBottomRightRadius`, `BorderColorAnim`, `BorderColor`, `BorderEndColorAnim`, `BorderEndColor`, `BorderEndWidth`, `BorderRadius`, `BorderStartColorAnim`, `BorderStartColor`, `BorderStartWidth`, `BorderStyle`, `BorderTopLeftRadius`, `BorderTopRightRadius`, `BorderWidth`, `Bottom`, `BoxShadows`, `BoxShadow`, `ClipPathFillRule`, `ClipPathFit`, `ClipPath`, `ColorAnim`, `Color`, `ColumnGap`, `Cursor`, `Direction`, `Display`, `End`, `FlexBasis`, `FlexDirection`, `FlexGrow`, `FlexShrink`, `FlexWrap`, `FontFamily`, `FontSize`, `FontStyle`, `FontWeight`, `Gap`, `Height`, `JustifyContent`, `Language`, `Left`, `LetterSpacing`, `LineHeight`, `MarginEnd`, `MarginStart`, `Margin`, `MaxHeight`, `MaxWidth`, `MinHeight`, `MinWidth`, `OpacityAnim`, `Opacity`, `OutlineColorAnim`, `OutlineColor`, `OutlineOffset`, `OutlineWidth`, `OverflowX`, `OverflowY`, `Overflow`, `PaddingEnd`, `PaddingStart`, `Padding`, `Position`, `Right`, `RowGap`, `ScaleAnim`, `ScrollbarVisibilityX`, `ScrollbarVisibilityY`, `ScrollbarVisibility`, `ScrollbarX`, `ScrollbarY`, `Scrollbar`, `ShaderEffect`, `Start`, `TextAlign`, `TextDecoration`, `TextMaxLines`, `TextShadows`, `TextShadow`, `TextStrokeColorAnim`, `TextStrokeColor`, `TextStrokeWidth`, `TextTransform`, `TextTrimming`, `TextWrap`, `Top`, `TransformOriginX`, `TransformOriginY`, `Transform`, `TranslateAnim`, `Visibility`, `Width`, `ZIndex`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `TextEditor` changes these declaration properties from `init` to guarded `set`: `CaretColor`, `CurrentLineColor`, `InputOptions`, `Layers`, `LineNumberColor`, `OnChange`, `OnSubmit`, `OverscanLines`, `PlaceholderColor`, `Placeholder`, `ReadOnly`, `SelectionColor`, `ShowLineNumbers`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `TextEntry` changes these declaration properties from `init` to guarded `set`: `Controlled`, `InputOptions`, `OnChange`, `OnSubmit`, `Password`, `PlaceholderColor`, `Placeholder`, `ReadOnly`, `SelectionColor`, `Value`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `TextInputOptions` changes these declaration properties from `init` to guarded `set`: `AutofillHints`, `EnterAction`, `Purpose`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `Text` changes these declaration properties from `init` to guarded `set`: `Content`, `StyleRanges`. Rebuild binary consumers and finish declarations before handing them to Goo.
- Breaking: `VectorStroke` changes these declaration properties from `init` to guarded `set`: `VectorEffect`. Rebuild binary consumers and finish declarations before handing them to Goo.
- `VectorStroke` adds guarded setters for the formerly get-only `Cap`, `Join`, `MiterLimit` and `Dashes` properties.
- Breaking: Remove `Image.Path` and `Style.BackgroundImage`. Use `Image.Source` and `Style.BackgroundImageSource` with an `ImageSource` or provider.
- Breaking: Change `Image.PixelsPerUnit`, `ImageVariant.PixelsPerUnit`, its constructor density, and `ImageAssetResult.PixelsPerUnit` to `float64`.
- Breaking: Construct shortcuts with `KeyBinding(key, modifiers, onPress)` or rename literal `Action` to `OnPress`. Use `KeyModifiers.None`, `Primary`, and `PrimaryShift` for common exact modifier combinations.
- Read click and input modifiers from `Window.Modifiers`. Use `KeyEvent.TargetEditsText` or `Window.Focus.EditsText` to keep navigation shortcuts out of text editing.
- Breaking: Move `PlatformInput.Editor`, `Selection`, `SetSelection`, and `Execute` calls to `Window.Focus`. Replace `PlatformInput.MoveFocus` with `Window.Focus.Move` and `PlatformInput.ClearFocus` with `Window.Focus.Clear`. Keep host injection and composition on `PlatformInput`.
- Breaking: Move `PlatformInput.EditorChanged` subscriptions to `Window.Focus.EditorChanged`.
- Use `KeyModifiers.HasPrimary` when other modifiers may also be held. It tests Super on macOS and Ctrl elsewhere.
- Breaking: `LayoutSize.Deconstruct` names its out parameters `Width` and `Height` instead of `width` and `height`. Update named `Deconstruct` calls and named positional patterns to use the capitalized names.
- `HasMagnitude` is false for font-relative, viewport-relative and mixed lengths. Do not derive pixels from `Magnitude` for these values. Use `LayoutContext.ResolveLength` in custom layout callbacks.
- Breaking: Replace `Hover`, `Active` and `Focus` Blob declarations with `HoverStyle`, `ActiveStyle` and `FocusStyle`.
- Breaking: Replace implicit string-to-Color conversion with `Color.Parse(value)`.
- Breaking: `Portal.FocusScope` owns the overlay focus scope. Set `FocusScopeOptions{Modal: true}` for a modal dialog. `InitialFocus` selects the first target and `RestoreFocus` controls focus restoration. Remove matching manual `BeginFocusScope` registrations. `OnDismiss` receives `PopupDismissReason.Escape` or `OutsideInteraction`. Remove the Portal to close it. `OnDismiss` alone opens a nonmodal scope. `Scrim` paints behind the content, and modal scopes set the accessibility modal flag.
- Breaking: `PopupWindow.Open` and `UpdatePlacement` take `size: LayoutSize(width, height)` instead of integer width and height arguments. Pass `placement` by name when omitting `maximum`. Omit `size` to measure the root once within `maximum` and the display work area. `UpdatePlacement` measures the current root again when `size` is omitted.
- Reduce reconciliation cost for empty children and stable keyed order, and keep scroll, layout transition and virtual state on each node.
- Document the migration paths from 0.30.0, supported relative Style lengths, pointer-drag deltas and Cell-owned background callbacks.
- Cells with safe tracked State fields can skip unchanged callbacks, including inherited Cells. Virtual rows track State through their retained element and refresh all realized rows when a dependency changes.
- `Application.VerifyState` rebuilds eligible Cells and reports untracked tree changes. It defaults to enabled under a debugger or DevTools. Mutable instance or static fields and observed mutable ElementHandle values retain automatic callback rebuilding.
- Breaking: removed `Cell[TInput].ShouldRebuild`. Input equality now decides child rebuilds. Remove those overrides and derive input-dependent state in `InputChanged(input)` before `Build`.
- Breaking: Replace `TextEditor(controller)` and `TextEditor(controller, layers)` with `TextEditor{Controller: controller, Layers: layers}`. Omit `Layers` when unused. Replace `Virtual(source)` with `Virtual{Source: source}`. The controller and source are required at mount.
- Breaking: `Window.MeasureText` now returns `float64` layout units. Update variables and delegates that require `float32`.
- Ellipsis text now has automatic minimum width zero. Set `MinWidth` when a nonzero minimum is needed.
- Selectable text leaves unsupported keys to ancestor handlers and bindings. Selection clears on blur and content replacement. Appending content preserves selection.
- Goo callbacks now resume after `await` on their window's UI thread, including embedded host dispatchers, and rebuild their owning Cell through tracked-state rules. Use `async func Handler() void` and pass `Lifetime` to cancellable work.
- Window close now cancels Cell lifetimes and pending window tasks before a bounded continuation drain. Set `CloseDrainMs` to change the 2000 ms bound. Continuations after the bound run on a serialized background queue and must not access UI state.
- `EmbeddedWindowHost.Dispose` now pumps pending window continuations on the calling thread until the same close drain completes or expires.
- Use `Window.InvokeAsync` for awaitable dispatch of synchronous or Task-returning work and `Window.NextPresentationAsync` for the next accepted presentation receipt.
- Breaking: Shape path paint uses `Fill: VectorPaint(...)` and `Stroke: VectorStroke(...)` instead of background and border declarations. Legacy paint without either new member throws at mount.
- Breaking: `VectorAsset.Render` accepts `fit` and `key`, with `ShapeFit.Contain` as the default. Replace `asset.Render("key")` with `asset.Render(key: "key")`.
- Breaking: Shape state-style background and border paint, including `BackgroundColorAnim` and `BorderColorAnim`, no longer apply. For fill, use `UseCurrentColor: true` with state-style `Color` or `ColorAnim`.
- Out-of-range path numbers report their scanner position instead of the end of the string.
- Breaking: `VectorAsset.ViewBoxX`, `ViewBoxY`, `ViewBoxWidth`, `ViewBoxHeight`, and the `ShaderEffect` constructor's `backdropOutset` and `backdropBlur` use `float64`. Update `float32` variables and delegates to `float64`. Backdrop distances are in layout units.

### Fixed

- Linux NativeAOT apps without static SDL now load bundled SDL or report a missing library instead of silently loading system SDL.
- Ship a pinned AppImage runtime with exact dependency sources, license texts and libfuse relink material.
- Run the shader effect and XML docs build tools on newer .NET runtimes, so apps build on machines with only .NET 11 installed.
- Keep vector path coverage stable at contour joins across Vulkan drivers.
- Reject contained hit-test subtrees early and reuse the committed hover route for scrollbar hover.
- Check known input targets through their parent links instead of scanning the whole tree.
- Compute dirty fiber depths once and keep parent-first rebuild order with a stable tie order.
- Allow a nested posted-action drain to consume the remaining queue without a dequeue error.
- Preserve application stack frames when cleanup, native callbacks and deferred rendering errors are delivered.
- Coalesce pending SDL wake events and avoid faulting GPU completion when the event queue is full.
- Evict least-recently-used image cache entries that no returned source or mounted lease owns.
- Drain native modal completion during close and bound event-serviced cleanup when Window.Run fails.
- Report repeated alternating element metrics once per episode when window diagnostics are enabled.
- Skip source-child counts when an opaque scene node does not need opacity isolation.
- Reuse child reconciliation scratch for sibling lists up to 32,768 elements to avoid repeated collection allocation.
- Keep shape-shadow spread the same distance along axis and diagonal directions.
- Complete window-created offscreen render sessions in the window loop without polling `Service`, and cancel pending pages before the window closes.
- Restore small-path GPU performance while retaining lower first-draw path shader compile cost.
- `goo render` preserves the app window's theme, context values and registered font selection.
- Shader effect output names use forward slashes on every platform and cannot escape the application output directory.
- `TextEditorController` keeps the caret on a grapheme boundary after text changes and rich-text replacement.
- Fit clipped focus outlines inside controls and follow their visible rounded corner contours.

### Removed

- Breaking: Removed `Window.TryPost`. Use `Window.Post` and check its Boolean result.
- Breaking: Replace `Shape.StrokeCap`, `StrokeJoin`, `MiterLimit`, `Dashes`, and `VectorEffect` with the matching guarded `VectorStroke` properties. Replace the six-argument constructor with `VectorStroke(width, paint){.Cap: cap, .Join: join, .MiterLimit: limit, .Dashes: dashes}`. Keep trim bounds on `Shape.StrokeStart` and `StrokeEnd`.

## 0.30.0 - 2026-11-11

### Added

- Capture responses report `layerResolutionShift` and `degraded` when GPU memory pressure reduces layer resolution. Diagnostics report `layerPoolResolutionShift`. `goo capture` reports the shift on stderr and in JSON.
- Add a PowerShell 7 section and counter sample to the interop guide.
- Add `ElementHandle.RawBorderBox`, `ElementMetrics.RawBorderBox` and `Window.PixelScale` for pixel-aligned popup placement.
- The Goo plugin supports Claude Code. Run `claude plugin marketplace add obselate/goo`, then `claude plugin install goo@obselate-goo`.
- Add `Window.MeasureText(text, style)` to measure the laid-out width of single-line text without mounting it.

### Changed

- The F# interop guide and sample use modules, closure state and object-expression Cells with reusable callbacks.
- Breaking: `ElementMetrics` deconstruction now has six outputs, with `RawBorderBox` last. Update positional deconstruction.
- Breaking: `FlexShrink` now defaults to 1. Set `FlexShrink: 0` to keep the previous behavior.
- Automatic minimum sizes are 0 for `Scroll` or `Hidden` overflow. Otherwise, they follow the declared size or content size. Set `MinWidth: 0` or `MinHeight: 0` to allow further shrinking.
- GPU caches follow the driver memory budget. Without budget support, Goo uses half of each heap for cache growth.
- Goo evicts unused GPU resources and retries failed allocations once. Images that do not fit are skipped. Repeated frame allocation failures wait for new work instead of keeping the render loop busy.
- GPU diagnostics add `heapHeadroom`, `memoryEvictionCount`, `memoryAllocationRetryCount`, `memoryPressureCount` and `textAtlasPressureFailureCount`. They remove `imageByteBudget`, `textAtlasByteBudget`, `textAtlasPeakByteBudget` and `layerPoolByteBudget`.
- AI plugin search ranks task and symbol matches and returns bounded query-matched excerpts. Reads return the selected section or API member with a byte cap and continuation.
- Breaking: AI plugin `goo_search` returns its JSON in text content only, without `structuredContent`, `source` or `queryTerms`, and reports package versions instead of package paths.
- AI plugin search and reads include Widgets and Animations APIs from the project's restored packages, or the newest cached packages when no project is selected. Package reads include declaration types and XML documentation.
- AI plugin context and starter responses use one bundle hash instead of a full bundled-file hash map. Starter files keep their source and generated hashes.
- AI plugin checkout mode lists the same documents as the bundled reference.
- Path, stroke and clip-mask shaders share coverage code to reduce first-draw shader compilation work.
- Rounded shapes, gradients and borders have smoother, more accurate edge coverage. Rotated and skewed rectangles also smooth their square edges.
- Text edges have more even coverage. Light text on dark backgrounds has stronger edge contrast.
- On Windows, `PlatformPreferences.AccentColor` is the system accent palette base. `AccentLight1`, `AccentLight2`, `AccentLight3`, `AccentDark1`, `AccentDark2` and `AccentDark3` expose its shades and are nil on other platforms.
- Breaking: `PlatformPreferences` deconstruction now has 13 outputs, with the six accent shades inserted before `PreferredLocales`. Update positional deconstruction.

### Fixed

- Layout and paint use the same device-pixel widths for borders and outlines. Content and clips align with painted borders at fractional display scales.
- Positive layout sizes and border widths stay at least one device pixel wide.
- Window capture errors retain the failed allocation stage and Vulkan result, including through DevTools.
- `TextEditor` no longer sends `CancelComposition` to command interceptors when no composition is active.
- Custom layouts and anchored portals snap child and popup positions to device pixels. Custom layouts also update when display scale changes.
- Translation-only transforms snap their combined movement to device pixels. Drawing, hit testing and element bounds use the same position.
- Text, text-input and image boxes round their size up to the device pixel grid, regardless of their position.
- The DevTools profiler timeline scrolls separately from its summary table. Frame and scope tooltips stay visible.
- DevTools plots and the details pane fit the window when app zoom changes.
- Layout-only embedded windows retain keyboard focus and focus styles without a presentation surface, while hidden desktop windows reject focus gains.
- Rounded clips keep the correct coverage when a cached mask shrinks. Rounded clips and shape shadows stay stable when their mask moves in the atlas.
- Goo MCP input stays usable after a rejected key press and preserves ownership of active or uncertain gestures.
- The DevTools CLI and protocol client report the installed package version.
- Newly uploaded glyphs appear in the same frame. Text waits for pending glyph uploads instead of presenting with missing glyphs.
- Repaint keyed children in their new order when the first child is unkeyed. Accessibility order now follows the same order.
- Gallery captures render without opening its window. Offscreen rendering rejects attached Cells and includes the cause in failure results.
- Keep the source Vulkan loader alive until shared renderer teardown so window offscreen sessions can be disposed during or after window close.
- Backdrop blur updates when content behind it is removed.
- Apps can keep more than 4,096 image sources alive without an image-identity capacity failure.
- Custom-layout scroll ranges no longer count padding and borders twice.
- Scrollbars receive pointer input inside an undecorated window resize edge. Corners still resize the window.
- Scrollbar tracks and thumbs share hover state. A vertical thumb `Width` or horizontal thumb `Height` can make it thinner than its track, with hover and transition changes applied.
- `VirtualViewport.Child(i).Size` returns the layout size before device-pixel rounding, so measured virtual rows keep stable offsets.
- Growing the shared path atlas no longer invalidates another window's queued frame.
- Hidden layer-shell windows finish pending frames and close without waiting for an unavailable presentation.
- Device recovery preserves windows that are still starting. Windows with a zero-size surface resume presenting when the surface becomes available.
- New windows stay inside the display usable area when their minimum size fits. On Windows, this includes the title bar and borders.
- Windows report their native size when shown and keep the latest size when the display or display scale changes.
- Images drawn below their source size use mipmaps to reduce aliasing. Premultiplied sampling prevents dark transparent edges. Goo uses mipmaps only when GPU memory permits.
- Apply Linux color scheme preferences when the desktop portal starts after the app and when its settings change.
- Reduce single-line text measurement and layout cost for ASCII labels without changing shaping or measured widths.
- Hosts without an application dependency manifest load Goo's bundled patched SDL, so native behavior matches normal .NET applications.
- Managed single-file applications load bundled SDL from the host's native extraction directory.
- Hiding a Wayland window no longer blocks queued presentation or other windows from closing. Visibility, input and accessibility update immediately. Showing the window cancels a pending native hide.
- Allocation profiling keeps aggregate sample counts and sampled bytes when the runtime omits type names. DevTools marks the type breakdown as unavailable instead of showing a `NULL` type.
- Offscreen rendering and `goo render --scale` snap layout to the requested render scale, matching window layout.
- AI plugin search prefers matching API member names to sibling references and guide prose.
- Attach the NuGet packages and symbol package to each GitHub release.
- Scroll containers and `TextEditor` show the full end of their content. The maximum offset rounds up to a device pixel, adding less than one device pixel of space.
- Box shadows have more even corner blur and less banding. Sharp shadow edges stay stable while scrolling.
- Outer box shadows no longer darken the inside of transparent or translucent panels.
- Inherited style changes update descendants in the same pass, so theme colors do not stay stale.
- Text has more accurate spacing and sharper horizontal edges at fractional display scales. Fitted round glyphs keep their natural stroke thickness.
- Text uses unfitted outlines during repeated size changes to limit glyph-cache growth.
- `TextEditor` keeps its content height and visible text position when cached lines are released or measured.
- `TextEditorController.ScrollTo` and caret reveal reach their target after wrapped lines are measured.
- Caret reveal no longer hangs when the caret is larger than the editor viewport.
- `TextEditor` line height uses `FontSize * LineHeight`, matching `Text`. It reserves space for first and last line glyphs and for inline slots.
- Wrapping `Text` shrinks to its widest unbreakable segment. Set `MinWidth: 0` to let it shrink further and break inside words.
- Flex items share space correctly when siblings reach their minimum or maximum size. Overflowing rows no longer grow flex items.
- Virtual lists keep recycled row storage when their owning Cell rebuilds without changing the list state.
- On Wayland, clipboard and primary-selection text copied before the first key, button or touch event can reach other applications.

## 0.29.1 - 2026-11-08

### Changed

- Tutorials and interop samples use Goo 0.29.0 and Goo.Widgets 0.20.0 and drop redundant `Rebuild()` calls in input callbacks.

### Fixed

- Retry the frame when a growing path waits for atlas space during a pending upload. Do not present a frame without that path.
- Input callbacks created in deferred context Scope content and Cell mount factories or configuration rebuild the Cell that declared the content.

## 0.29.0 - 2026-11-08

### Breaking changes

- `Window.Post` now returns `bool` to report queue acceptance. Use `Post` for queued UI work and check its result when acceptance matters. An accepted action can still be discarded during teardown. `TryPost` remains available for now.
- Remove `Goo.Tokens`. Pass token values directly to component functions and Cell inputs.
- Remove `Cell.MountSeeded` and `CellElement.Seed`. Use `Cell.Mount` and put one-time initialization in the Cell constructor or `CellElement.Factory`. Keep per-diff updates in `Configure`.
- Remove `Goo.Command`, `Button.Command` and `KeyBinding.Command`. Use `Button.OnClick` and `KeyBinding.Action`. Keep shared actions and availability checks in application code.

### Added

- Add `goo render` for display-free app PNGs, named root Cell scenes and theme and scale selection.
- Add `goo diff` with channel tolerance, changed pixel bounds and an optional difference image.
- Save the current frame to `.goo/reload.png` after each successful `goo dev` hot reload.
- Add `OffscreenRenderSession.Create()` for rendering without a native window.
- Compare fixed-seed retained frames and partial damage against fresh renders in the offscreen CI lane. Check state changes, integer translation and axis swaps.

### Changed

- Build trace duration records now include the Cell type name in the `name` field.
- Name duplicate keys, parent Cells, child types and virtual callbacks in tree errors, with a fix in each message.
- Add type names and fixes to Cell mount, rebuild, Context, UI-thread, dispatcher and custom layout errors. Name the related Goo best practices rules.
- Teach a function returning Blob before child Cells in getting started. Add a core terms glossary to the README.
- Clarify contributor and Goo app-authoring rules from the approved rule review.
- Accept changelog-only fragment joins before tagging an already prepared release.

### Fixed

- Run deterministic preflight checks before platform jobs, report all CI gates through verify, and reuse pinned tool downloads.
- Avoid a redundant callback-owner rebuild while that Cell is already building, so controlled text editor values can synchronize during Build.
- Rebuild the Cell that authored an input callback when another Cell renders its Blob content.
- Add protected `Cell<TInput>.InvokeInputCallback` overloads for forwarding input-time callbacks to the Cell that supplied the input.
- Fit the whole profiler trace after Stop. The view showed the last 2 s, which was usually empty.
- Explain how to record in the empty profiler and Types views, and disable profiler view tools until a trace exists.
- Show element keys in the DevTools tree and highlight the inspected root on first open.
- Start the style override field empty with an example placeholder, and apply overrides to the inspected element.
- Disable Pick element and Capture while disconnected, and show an empty state for captures.
- Show scroll offset and content size as numbers instead of raw JSON.
- Remove the console entry for every received snapshot, and match the profiler toolbar to the Elements toolbar.
- Show the inspected element as a box diagram plus the values the app set, grouped into Layout, Style and Interaction, with defaults on request.
- Replace the profiler frame chart with a timing view: frame times against a 60 Hz budget line, nested scope tracks for the UI thread, GPU and present and DevTools, and per-frame work and allocation strips. Open the Timers table by default. Scope nesting runs off the UI thread. Build scopes show their Cell type in bar labels, tooltips and details.
- Update Goo.Widgets to 0.19.8 and use the default SplitPane pointer target, so the details divider is a 1 px line with an 8 px grab area.
- Keep native close requests for owned windows local instead of also requesting application exit.
- Keep hidden windows running after the last visible window closes only while a tray icon is active.
- Allocate extra text atlas pages when active glyphs exceed the cache budget. After cache pressure, release pages unused for two frames once their GPU work is complete. Text batches keep each page's resource identity.
- Check shader source and include hashes without a shader compiler in CI.
- Compare SVG corpus frames with committed pixel baselines in Linux CI.
- Upload new glyphs and rebuild the acquired frame before presenting a text edit. Do not present a frame with missing text while its glyphs are pending.
- Reset timestamp queries before use when profiling starts during a pending upload replay.

## 0.28.7 - 2026-11-07

### Added

- Add nine runnable Goo tutorials with captured application images.

### Changed

- Reduce the README to setup, a complete counter, source checks, AI plugin installation and documentation links.
- Keep package, platform and shader details in the docs and update links to the new sections.
- Show an application-style Widgets view in the README without a separate capture caption.
- Restore the original Goo README banner and remove the Widgets Gallery image.

### Fixed

- Fit focus outlines inside non-scrolling clipping ancestors, so rounded `Overflow.Hidden` parents no longer cut focus rings. A clipped outset ring moves onto its control and keeps the control's corner radius. A ring corner takes the parent's corner radius only where that parent corner clips more than the control's own corner rounding.
- Keep install commands current and place SDK, Vulkan and platform requirements beside them.
- Link G# learning and editor tools, fix widget composition, and add task-based API links.
- Use named theme values in starter templates, update interop widget packages, and collect GPU and SDK details in bug reports.
- Show the current Goo Widgets Gallery in the README.
- Report missing Vulkan drivers with driver override values and the platform preflight link.
- Name missing Vulkan device features and explain how to recover from an X11 session.
- Avoid repeated scrollbar ownership checks during style and scene invalidation.
- Keep thin horizontal strokes visible in small text, including 12 px caption text.
- Use the framework build command in the README source build instructions.

## 0.28.6 - 2026-11-07

### Fixed

- Realize deferred virtual rows before the next render when queue work completes during a window pump.

## 0.28.5 - 2026-11-07

### Fixed

- Size offscreen layer targets from their placed scroll bounds so rounded images remain visible after scrolling and image uploads.
- Apply vertical scroll placement with the framebuffer's vertical scale, including text placement.
- Use placed offscreen layer origins and scales for nested clip masks.
- Test placed layer bounds during partial redraw so late image content is not omitted.
- Report the clamped logical scroll state through element handles and metric subscriptions.

## 0.28.4 - 2026-11-07

### Added

- `VulkanDrivers.Exclusive` selects only the configured direct Vulkan drivers on Windows.

### Changed

- Scroll content moves in whole physical pixels without relayout or recompilation for offset-only updates.
- Retained scene ranges preserve nested clips, text, effects and interaction placement while dirty content is compiled separately.
- Reuse effect-closed damage bounds during scene classification.
- Update DevTools and all CLR interop samples to Goo.Widgets 0.19.3, which requires Goo 0.28.3.

### Fixed

- Keep initial desktop window bounds inside the display's usable area unless the declared minimum size exceeds it.
- Honor VSync on software Vulkan devices by selecting FIFO presentation.

## 0.28.3 - 2026-11-06

### Added

- Add opt-in internal Vulkan GPU experiments for matched rendering measurements with one Android APK.

### Changed

- Reject Android NativeAOT publishes that report a Goo method will always throw.
- Preserve runtime type forwarders required by G# helpers in Android NativeAOT publishes.
- Exclude the Android template's shared project sources from its host project.
- Include consumer resource designer metadata in Android NativeAOT compilation.
- Reject NativeAOT methods that will always throw in the Android adapter.
- Run Android accessibility checks against NativeAOT package consumers.
- Keep Vulkan and SDL pointer views as plain structs without generated equality or hashing.
- Retain full layer paint coverage separately from current capture bounds.
- Keep shader effect coordinates stable when a layer capture is cropped.
- Keep gradient dithering fixed to canonical capture coordinates when targets are cropped.
- Track subtree paint changes and keep Vulkan cache identity within each logical Node mount.
- Retain clean subtree drawing ranges in a bounded per-window cache and rebind their clip references.
- Reuse validated subtree content proofs during damage tracking.
- Report retained owner counts and transform capacity in profiling traces.
- Use the Widgets control icon trimming and composite focus fixes.
- Update DevTools and all interop samples to Goo.Widgets 0.19.2, which requires Goo 0.28.2.
- Read resolved nullable theme radii before converting them to Goo lengths.
- Adopt the Widgets density, property section and dialog open-state APIs.
- Reset profiler table state when switching tabs.
- Update every test project to xunit.runner.visualstudio 4.0.1.
- Reuse retired virtual row Node and Yoga storage without retaining item state.

### Fixed

- Fix NativeAOT selection of Vulkan GPU diagnostic experiments. Verify all experiment modes and file overrides in a published native executable.
- Share root direction and distance calculations between opposite NonZero coverage rays in Vulkan.
- Skip path coverage outside conservative curve band bounds.
- Reuse curve reads and root solutions for opposite nonzero path coverage rays in Vulkan.
- Fix RTF byte decoding after assembly trimming.
- Native CI fixtures wait for permission input focus and Activity replacement, and allow the first liquid-glass software frame to finish.
- Keep virtual viewports at scroll offset zero when retained descendants move during layout.

## 0.28.2 - 2026-11-05

### Changed

- Allow changelog-only corrections without a new fragment when they do not add an Unreleased section.
- Keep logical mount identities separate from reusable Node storage.

### Fixed

- Keep centered text and nested content stationary across repeated fractional-scale resizes by snapping unrounded Yoga positions and dimensions instead of previously snapped layout results.
- Keep input routes, focus restoration, accessibility IDs and DevTools targets bound to their original node mount when storage is reused.
- Ignore outgoing style queue and transition entries after node storage is rebound.

## 0.28.1 - 2026-11-05

0.28.0 was not published.

### Fixed

- Skip fully clipped infinite animations without losing their clock phase. Keep finite animation ticks and completion unchanged.
- Prevent false horizontal scrollbars at fractional display scales.
- Isolate the zero-allocation path equality fixture from background GC accounting and report each equality or allocation failure separately.

## 0.28.0 - 2026-11-05

### Added

- Add `Portal.HideWhenAnchorClipped` to hide clipped anchored overlays without unmounting their content or losing focus and text composition.
- Add `Blob.FocusTarget`, `ElementHandle.SetFocusTarget` and `IsFocusVisible` for composite focus visuals without moving keyboard or accessibility focus.

### Changed

- Allocate Vulkan scene-owner text and box cache storage only when used.
- Build all Goo packages, templates and generated consumers with G# SDK 0.5.212.
- Update the linter syntax node and remove redundant nullable operations for the new compiler.
- Update Microsoft.NET.Test.Sdk to 18.11.0, Unicode.Bidi to 0.4.0, Tmds.DBus.Protocol to 0.95.2 and ModelContextProtocol to 2.3.1.
- Reduce default node storage by allocating editing, shape, pointer and portal data only when used.
- Allocate Yoga grid track lists only when grid state is accessed.
- Allocate Yoga style value buffers only when an indexed value is stored.
- Avoid allocating a default child list when Container or Button receives a child list during initialization.
- Draw large opaque solid interiors without distance coverage or blending. Keep the existing antialiasing at the edges.
- Precompute embedded shader digests during the build so basic applications do not initialize cryptographic libraries just to name the pipeline cache or prepare built-in effects. Existing shader and cache identities are unchanged.
- Reuse bounded offscreen layers in extent buckets during window resize without changing settled image quality.
- Collect pending release notes in per-PR changelog fragments and join them during release preparation.

### Fixed

- Keep the application running when a clipboard read or write fails in built-in text editing. Report the failure to stderr and keep the selection. Window.SetClipboardText still throws.
- Keep the DevTools pipe listener alive while clients disconnect so queued input and snapshot connections are not reset. (#583)
- Size anchored Portals to the available space on their selected side instead of shifting them over the anchor. Keep cross-axis containment.
- Prevent false horizontal scrollbars at fractional display scales.
## 0.27.11 - 2026-11-05

- Map system and file-source fonts read-only. Share mappings by native file identity and reuse live leased typefaces. Keep defensive copies for public byte-array inputs. (#553, #562)
- Reduce initial Vulkan image memory blocks, image resource slots and descriptor capacity. Grow them on demand without changing byte limits or rendered pixels. (#555, #556)
- Create the color glyph workspace only when needed. (#557)
- Release obsolete text segment references and disposed scrollbar layout roots so retired content can be collected. (#554, #558)
- Return free glibc heap pages once after background Vulkan pipeline preparation and cache persistence on Linux. (#559)
- Add accessibility Separator, TabPanel, Toolbar and Tooltip roles, logical grid metadata and correct virtual set counts and heading levels. (#560, #568)
- Resolve GPU profiling stages with up to 64 scopes. Include virtual row realization in Build, Reconcile, StyleResolve and Diff totals while scrolling. (#561, #563)
- Route vertical-only Shift wheel input through the horizontal scroll chain. (#569)
- Add `TextEntry.ReadOnly`. Keep focus, selection, navigation and copy, and report read-only accessibility and platform input state. (#565)
- Limit retained child-diff, path-band and path-ownership scratch storage after exceptional peaks. (#570)
- Keep held key repeat active when keyboard callbacks prevent the default action. (#571)
- Add Portal `AnchorRect` in anchor-local coordinates and `CollisionBounds` in window logical coordinates. Preserve default placement. (#567)
- Drain embedded Android presentation work before surface detach. (#572)
- Skip the viewport background draw when a plain opaque root covers it exactly. (#573)
- Add `VirtualViewport.PixelScale` for device-pixel row rounding. Scale changes invalidate cached virtual content through `ContextVersion`. (#564)

## 0.27.10 - 2026-11-04

- Save the Vulkan pipeline cache after background preparation completes and on process exit, including `Environment.Exit`. Stop and join preparation before exit. A second SWARM NativeAOT launch with a fresh driver cache reaches first presentation in about 440 ms instead of 1.4 s. (#551)

## 0.27.9 - 2026-11-04

- Reuse text layouts during paint when the rounded width gives provably identical NoWrap or ellipsis output. SWARM By Rule median frame time improved from 18.9 ms to 10.8 ms and paint time from 8.8 ms to 2.3 ms. (#544)
- Limit resumed root rendering after offscreen layers to the damage area instead of the full attachment. This reduces GPU work on tile-based GPUs. (#543)
- Include attachment load and store operations in offscreen layer GPU timing. (#548)

## 0.27.8 - 2026-11-03

- Create only the Vulkan pipelines used by the first frame before presentation. Prepare the remaining standard pipelines on a background thread after the first presentation. NativeAOT cold starts with an empty driver cache improved from 2.6 s to 0.71 s for the starter and from 2.6 s to 1.44 s for SWARM, with no first-use pipeline creation during interaction. (#540)
- Use .NET SDK 10.0.403 with ILCompiler 10.0.14 in the repository and generated application templates. (#546)
- Add Vulkan GPU stage output for atlas uploads, primitive uploads and clip masks. Include scope counts in profiler traces and `GOO_FRAME_PROFILE` output. (#542)

## 0.27.7 - 2026-11-03

- Restart embedded animations after idle with a zero simulation delta for the first frame, instead of advancing by up to 33.3 ms. This includes Android `GooView`. (#535)
- Add complete-frame Vulkan GPU timing as `gpu.frame` in profiler traces and `elapsed_ns` in `[goo.profile.gpu]` output. Report timing as unavailable when timestamps are unsupported. (#536)

## 0.27.6 - 2026-11-03

- Reduce ellipsis layout shaping with glyph position prediction and exact prefix checks. Keep the same cut and glyph output. (#533)

## 0.27.5 - 2026-11-03

- Let the vector text cache grow to 32 pages on demand. The first page remains 256 KiB. This fixes atlas exhaustion that could throw and close a window with many mixed font sizes since 0.25. (#531)

## 0.27.4 - 2026-11-03

- Report only live DevTools endpoints when a snapshot target has no match. (#528)
- Add aligned `ScrollToItem` with measurement settlement, `ScrollOffsetOf`, `VisibleAnchor`, `RestoreAnchor` and `IsScrollSettling`. (#529)
- Add `VirtualState.BoundsOf` and `VirtualOutput.AnchorKey` so virtual policies can align measured items and retain descendant positions after layout. (#529)

## 0.27.3 - 2026-11-02

- Include the Android resource archive in Goo.Android packages so accessibility can resolve the mixed-state label. (#526)
- Encode non-finite diagnostic geometry as JSON null so snapshot requests complete. (#524)
- Resolve an absolute DevTools pipe path through its adjacent descriptor, including private runtime directories. (#525)

## 0.27.2 - 2026-11-02

- Register macOS URL schemes from `GooPackageUrlScheme` items and document types from `GooPackageDocumentType` items before ad-hoc signing. URL registrations use `GooPackageId` as the name and `Viewer` as the role. Projects without these items keep the same `Info.plist`. (#522)

## 0.27.1 - 2026-11-02

- Show nested CPU phases `NativeResize`, `Swapchain`, `DeviceIdle`, `ClipAtlas`, `LayerCollect` and `LayerCreate` in frame traces and the DevTools profiler. (#517)
- Set snapshot `hasPointerHandlers` for nodes with only `OnPointerEnter` or `OnPointerLeave` handlers. (#520)

## 0.27.0 - 2026-11-01

- Breaking: rename MCP `goo_targets` to `goo_list`. All runtime tools now use `project`, `pid`, `pipe`, `app`, `window`, `latest` and `wait` in seconds. Unknown arguments are rejected. (#516)
- Breaking: rename snapshot `wait` to `until` and `timeout_ms` to `timeout` in seconds. (#516)
- Breaking: rename CLI `--node` to `--node-id`. Remove `--watch` and `--focus`. (#514)
- Breaking: remove `Goo.DevTools.App`. The inspector is bundled in `Goo.DevTools` and opens with `goo inspector`. (#514)
- Breaking: replace `bootstrap.sh` and `bootstrap.bat` with `dotnet run --project tools/Goo.Repo -- doctor|build|check <lane>|docs|pack`. (#513)
- Breaking: replace Gslint `--reduce` with `--fix`. Add `--help`. (#516)
- Use `goo dev` as the single start path. Pin the template SDK in `global.json`, include the Watch item, and make `dotnet new goo` and `goo_starter` produce the same files. Add publish-first shipping and Linux runtime package examples. (#512)
- Use one G# SDK version in root `global.json` and serialize contributor builds with `GOO_BUILD_LOCK`. Desktop docs do not need Android tooling. Docs checks do not change tracked files. (#513)
- Add `goo snapshot`, per-command help, `goo help <command>`, `-h` and repeatable `--env`. Validate arguments before discovery. Ambiguous targets report their candidates. Generate `docs/devtools/cli.md`. (#514)
- Shorten DevTools endpoint names to fit Unix socket paths. Skip invalid endpoint paths in the CLI and report them in doctor. (#515)
- Update the Goo agent plugin to 0.3.0. (#516)

## 0.26.1 - 2026-11-01

- DevTools input no longer builds a full tree snapshot after each injected event. The input response returns a sequence marker, and the next snapshot captures the settled tree. With 639 nodes and 240 events, allocation dropped 94% and GC pause 98%. (#510)
- Frame recordings show posted DevTools work as a `diagnostics` phase, not as app work. (#510)

## 0.26.0 - 2026-11-01

### Added

- `Window.InputActivity` reports each pointer down, wheel and key down before routing, also for consumed and modal input. It does not rebuild any Cell. Use it for idle detection such as auto-lock. (#506)

## 0.25.2 - 2026-11-01

- DevTools endpoints use a per-process random token and the per-user runtime directory, so apps in separate PID namespaces no longer share an endpoint. (#504)
- Idle DevTools connections stay open until the client closes them or the app exits. Before, they closed after 30 s idle. (#504)

## 0.25.1 - 2026-10-31

- Square controls (radius 0) now get a square focus outline. (#499)
- Adding, removing, reordering or moving elements now redraws only the changed area instead of the whole window. (#500)
- Single-line text inputs now replace each run of line breaks and tabs inside pasted or typed text with one space, and drop them at the start and end. Before, the parts were joined (`1.5` newline `2` became `1.52`). (#501)
- goo agent plugin 0.2.0: the goo-authoring skill applies to review, audit, refactor and planning work, and requires references/best-practices.md. (#502)

## 0.25.0 - 2026-10-31

- Blend colors in encoded sRGB, as browsers and native toolkits do. This changes the colors of translucent content and the apparent weight of text.
- Shader effects use encoded sRGB colors. Rebuild effect sources with the current Goo build adapter.
- Use UNORM color views for sRGB-only surfaces when mutable swapchain formats are supported. Reject surfaces that cannot preserve encoded blending.
- Snap text stems and x-height to the device pixel grid vertically at display scale 1 for text up to 16 px. Text shapes change slightly.

## 0.24.2 - 2026-10-30

- Preserve logical child measurements in custom layouts before snapping the final geometry to physical pixels.
- Keep small virtual item sizes accurate when pixel snapping uses distant content coordinates.

## 0.24.1 - 2026-10-30

- Keep Wayland clipboard text valid when an empty set is followed by replacement text in the same handler.

## 0.24.0 - 2026-10-30

- Compress embedded Vulkan shader resources to reduce NativeAOT executable size.
- Keep backdrop layers rendering after live display-scale changes reduce layer resolution.
- Default NativeAOT apps to identical method-body folding. Explicit app settings take precedence.
- Add keyboard and text input rules to the Goo authoring skill: standard text controls, built-in editing, focus traversal and a keyboard test list.
- Snap window layout and border widths to physical pixels at fractional display scales.
- Handle text editing keys and Tab focus traversal in core without application bindings.

## 0.23.4 - 2026-10-30

- Rebuild DevTools on Goo.Widgets with one stacked phase bar per profiler frame.
- Keep Vulkan native handle outputs stable during garbage collection and retry failed swapchain recreation without closing the window.
- Avoid redundant path-upload repaints and retry deferred path frames without draining acquired images on the UI thread.
- Keep arc subdivision counts independent of path translation.
- Keep frames running under Vulkan clip-mask and layer budget pressure after display-scale changes. Evict idle resources and reduce clip and layer resolution when needed. Include request dimensions in pressure diagnostics.
- Stop Windows from drawing native minimize, maximize and close buttons under a replaced title bar on undecorated windows.
- Request rounded corners for undecorated windows on Windows 11. Windows still keeps them square in virtual machines and when maximized or snapped.
- Add Goo app best practices to the plugin authoring skill: UI-thread rules, `go` and `scope` background work, model, view and service structure, component reuse, theme tokens, rebuild scope, virtualization and frame-time checks.

## 0.23.3 - 2026-10-29

- Render a visible missing-glyph box for bitmap-only emoji such as Noto Color Emoji instead of failing the Vulkan frame. COLR color glyphs keep their color rendering.

## 0.23.2 - 2026-10-29

- Keep backdrop blur unchanged when only foreground children change, and limit their redraw damage to their bounds.
- Retry transient Windows CI downloads.

## 0.23.1 - 2026-10-28

- Skip fully overwritten backdrop clears and synchronize resumed color attachment loads.
- Include text decorations in partial-redraw damage bounds.

## 0.23.0 - 2026-10-28

- Expose the selected rendering device and observed window occlusion with UI-thread notifications.
- Recover the shared Vulkan device when opening a window while all existing windows are hidden.
- Keep damage clipping inside offscreen opacity and rounded-overflow layers.
- Reuse retained text geometry when vertical scrolling changes only its baseline.
- Avoid repainting platform wheel input when the scroll offset and visual state do not change.

## 0.22.3 - 2026-10-28

- Read configured fallback fonts in the background before their first layout.
- Avoid duplicate font reads when preloading a large primary family.
- Reduce GPU work for large rounded borders without changing their pixels.

## 0.22.2 - 2026-10-28

- Reduce large backdrop blur work with a two-axis downsample pyramid.
- Wait for pending images before the first presentation and after showing a layer window, with a 500 ms image-wait budget.
- Keep layer-shell roles across Hide/Show and restore their requested layer. Layer-shell windows now require protocol version 2 or newer.

## 0.22.1 - 2026-10-27

- Release cached GPU images before reclaiming dead image-provider identities.
- Cancel `Window.Closed` after native teardown finishes or fails, not when closing starts.

## 0.22.0 - 2026-10-27

- Add `Window.LayerShell` for Wayland panels and overlays with output anchors, reserved space and keyboard focus.

## 0.21.0 - 2026-10-27

- Add ImageSource.EncodePng for PNG export from premultiplied RGBA images.
- Prevent stale generated-doc pushes and retry hdiutil verification only for the exact EAGAIN error.
- Fix Weston 13 popup crashes with the initial SDL popup commit.
- Keep hover active in unfocused windows while keyboard and press input stay blocked.

## 0.20.0 - 2026-10-26

- Add Shape.UseCurrentColor to fill solid shapes with inherited Color.

## 0.19.1 - 2026-10-26

- Hover callbacks on retired virtual rows no longer rebuild the parent Cell

## 0.19.0 - 2026-10-26

- Window.FrameTheme, ContentUnderTitlebar and TitlebarControlsRect for native dark frames and macOS full-size content

## 0.18.1 - 2026-10-26

- Enable the SDL tray API on Linux.

## 0.18.0 - 2026-10-25

- Add `PlaceholderColor` to `TextEntry` and `TextEditor`.

## 0.17.0 - 2026-10-25

- Fix the native transfer check when its peer exits before the close request.
- Keep the original stack for failures in reconciler mount and factory-build paths.
- Fix documentation commands, navigation, sibling-key guidance and plugin reference links.
- Add Android API reference generation and public-type documentation checks.
- Trim readmes, authoring guidance and public summaries.
- Trim guides and consolidate shared checklists.
- Add declarative paint animation slots and non-rebuilding Cell.AnimateValue factories.

## 0.16.1 - 2026-10-24

- Apply requested font weights to system variable fonts, so variable system fonts no longer render at their default weight.
- Omitted print DPI settings default to 300 for consumers instead of 0.
- Keep the original Build stack trace when a cell build throws during a frame.
- Remove Python from notification, data-transfer and input-build host checks, and merge activation checks into one G# host-check tool.

## 0.16.0 - 2026-10-24

- BREAKING: Remove PinToBottom and Pinned from core and move log tail-following policy to consumer state and Widgets.
- BREAKING: Gestures, Images, NativeDialogs, NativeMenus, Printing, SpellCheck and Notifications are now part of Goo and Goo.Android. Remove those package references. Namespaces are unchanged.
- BREAKING: Desktop activation, placement and single-instance hosting are included in Goo. Remove the Goo.AppHost package reference.
- Add MIME clipboard data, native data drag and Android document streams.
- Add optional native notifications with explicit permission, delivery and activation results.
- Path encoding allocates about 18% less by passing encoder scratch lists directly instead of copying them to arrays.
- Reduce Yoga style allocation during virtual grid scrolling with inline style buffers and constant edge names (SWARM B/render down 4 to 6%, GC pause totals down).
- Unify bounded external input reads, including Android clipboard MIME and document streams.
- Add native tray icons and platform lifecycle checks to core Goo.
- Add Android notifications with explicit permission and warm and cold activation.
- Add managed ICC conversion for RGB matrix/TRC and gray image profiles.
- Share managed ICC conversion with consumer image decoders.
- Remove Python and uv from the Goo plugin runtime by shipping its MCP tools in Goo.DevTools.
- Move production shader authoring inputs into Goo and remove the unused solid-quad pipeline.
- Add HTML and RTF clipboard editing in Goo.
- Make repeated registration of identical font sources a no-op.
- Publish release packages to GitHub Packages as well as NuGet.org.
- Remove Python from managed-host repository tools, CI qualification and investigation runners.

## 0.15.0 - 2026-10-24

- Goo 0.14.0 was tagged but never published to NuGet. Its changes ship in this release.
- Fix NuGet publishing after GitHub release assets were removed.
- Add optional desktop instance hosting and supported window placement capture and restore.
- Fix the generated documentation sync for the optional package API pages.
- Remove unused qualification files and execute the Android detached-page proof.
- Remove the stale docs baseline and forthcoming-SVG claim.
- Fix Android accessibility smoke event synchronization.
- An ElementHandle can move to another element within one tree update (branch switch, nested keyed reorder, parent replacement) without throwing. Two live elements sharing a handle still throw.

## 0.14.0 - 2026-10-24

- Fall back to the primary macOS spelling dictionary when the full tag is unavailable.
- GitHub releases now contain notes only. Packages stay on NuGet.
- Add SVG-aligned non-scaling vector strokes with retained local geometry.
- Keep dashed and dotted border patterns evenly spaced through rounded corners.
- Remove the unused bundled G# compiler and formatter from the Goo package, cutting it from 16.1 MB to 12.8 MB.
- Remove unused internal helpers without changing the public API.
- Smooth large analytic gradients with static output-space dithering.
- Use ordinary style entries for Button centering defaults and remove the special reconciler path.
- Fix API documentation mapping for root G# package declarations.
- Cut backdrop blur GPU cost with an alpha-preserving Gaussian mip chain (3x faster at sigma 16, 6-7x at sigma 64-128 on an RTX 3080), shared by both blur paths.
- Add GC pause attribution, bounded tail summaries, cap-wait timing and opt-in allocation type samples to the profiler.
- Fix border antialiasing across fragment quad lanes and make coverage derivatives safe on RDNA2 and MoltenVK.
- Fix path-filtered CI jobs running repository commands without checkout.
- Reuse one test-enabled Goo assembly across Linux fixture lanes.
- Remove Gallery dependencies from shader and profiler UI qualification.
- Share one Vend Sans source font and license across demos and benchmarks.
- Match ordinary node hit regions to painted rounded corners.
- Port first-party Android code to G#.
- Reveal keyboard focus targets through nested scroll regions.
- A contour with only a MoveTo no longer makes the rest of the path's stroke disappear.
- Building unchanged decorated text no longer allocates per frame (160 B to 0 B), and changed text allocates less (2,768 B to 2,184 B).

## 0.13.0 - 2026-10-23

- Port the repository build tools, linter and package projects to G#.
- Stop queued application actions from running during deferred owner close.
- Port the goo CLI and its packaging commands to G#.
- Add a consumable window key preview for overlay dismissal.
- Port the core, API, image, gesture, Vulkan ABI and native menu test projects to G#.
- Port the optional printing and spelling packages and tests to G#, fixing macOS available spelling languages.
- Remove managed allocations from vector path comparison and hot color comparisons. Comparing two equal 128-rectangle paths drops from 179 us and 502 KB to 18 us and 0 B.

## 0.12.1 - 2026-10-23

- Publish Goo.Audio without an empty symbol package, so every package publishes. The DevTools packages, Goo.Templates, Goo.SpellCheck and Goo.Printing missed 0.12.0.

## 0.12.0 - 2026-10-23

- Fix an early Wayland popup presentation that could close the display connection.
- Breaking: sound moves into the optional Goo.Audio package. Add a Goo.Audio reference if your app plays sounds. It has explicit statuses, bounded streaming, live gain, pause/resume and extended WAV decoding.
- Add Android playback to Goo.Audio.
- Add optional platform click and alert sounds.
- Add output-device selection to Goo.Audio.
- Reduce paint cost for large paths 4x to 14x without changing encoded band output.
- Keep retained paths resident when fresh paths need cache space mid-frame, reclaiming only what is needed, least recently used first.
- Cut GPU paint cost for large retained paths with density-aware band counts (a 10,000-point path: 75 to 28 ms GPU per frame).

## 0.11.0 - 2026-10-23

- Drain Vulkan work before process exit, fixing intermittent crashes when an app returns from Main with a window open.
- Release unmounted window roots when their host closes.
- Add optional owned native message boxes for Windows, macOS and Android.
- Add native popup surfaces with platform grabs, dismissal and typed results.
- Android now supports native Goo popup surfaces with owner-bound rendering and dismissal.
- Bound Android accessibility harness teardown after its checks finish.
- Retain shared vector identities across transform-only draws and sweep dead identities once per frame.

## 0.10.0 - 2026-10-23

- Add external Vulkan image import and retained frame release ownership.
- Import DMA-BUF images with explicit modifiers and fence readiness.
- Add retained Metal texture and IOSurface import with shared-event readiness.
- Add geometry and focus operations for external accessibility hosts.
- Expose Goo controls as Android virtual accessibility nodes.
- Preserve Android accessibility identity and geometry across Surface recreation.
- Android accessibility now sends incremental updates and live-region events.
- Android accessibility now has native API 36 emulator checks in CI.
- Bound Android native menu harness startup and cleanup.
- Fix offscreen and embedded virtual scrolling that stopped realizing rows in Goo 0.8.1.
- Add bounded offscreen page rendering and retained renderer sessions for native OS services.
- Add optional spell checking, editor suggestions, raster PDF export and system printing.

## 0.9.0 - 2026-10-23

- Breaking: FontFamily no longer loads font files from paths. Load them explicitly with the size-bounded FontSource.FromPath factories.
- Keep scrollbar thumb drags active when virtual rows retire.
- Add shared edit hints and Android keyboard and focused-field autofill mapping.
- Add optional macOS native menu bars and context menus.
- Add Windows native menu bars, context menus and accelerators.
- Add Android native context menus to Goo.NativeMenus.
- Keep DevTools pipe cleanup from masking capture results after a peer disconnect.
- Add raster density metadata and scale-change snapshots for HiDPI image assets.
- Add optional scale-aware image asset families.

## 0.8.2 - 2026-10-23

- Shipped in 0.8.1 without a note: clip atlas samplers clamp to edges with transparent UV bounds, so Metal through MoltenVK can create them (#311).
- Update HarfBuzz to 15.0.0 to include COLR correctness fixes and bounded paint work.
- Build text and image natives with bounds, stack and branch protection, and fix a stb_image empty-IDAT pointer edge case.
- Check Windows native build reproducibility and disabled optional HarfBuzz components in CI.
- Expose the saved activity Bundle during Android window creation.
- Add consumer Linux AppImage packaging through goo package.
- Add unsigned Windows consumer installer packaging.
- Add macOS consumer app and DMG packaging.
- Add signed Android AAB packaging and upload-key guidance.
- Sync generated documentation on main after merge instead of requiring it in PRs.
- Add C#, F# and VB interop guides and package-backed samples.
- Apply EXIF orientation to PNG and JPEG images and thumbnails, ignoring malformed metadata.
- Detect nullable reference annotation changes in the public API gate.
- Deliver coherent Android contact frames to shared gesture recognizers.
- Publish Goo.Gestures with embedded symbols only, so the release job publishes every package (the DevTools packages and Goo.Templates missed 0.8.1).
- Expose OS UI and event sound preferences through PlatformPreferences.EventSoundsEnabled.
- Report system accent colors and available Linux and Android contrast preferences.
- Expose ordered preferred locale tags through platform preference snapshots and change events.
- Reduce grid scroll GC pauses by keeping scene owner IDs on nodes until a compiler handoff.

## 0.8.1 - 2026-10-23

- Coalesce scroll-only virtual row work while presentation is blocked, cutting grid thumb-drag p99 and max frame time.
- Remove revision-only conflicts from bundled docs manifests.
- Shipped in 0.8.0 without a note: core touch gesture arbitration and selection affinity access (#257), parallel Linux fixture CI jobs (#275).
- Add optional shared gesture recognizers in Goo.Gestures and SDL scale-only trackpad pinch.
- Add an Android starter template and shared launch, deep-link and document activation.
- Add nightly ten-minute generated-input quality checks for SVG, raster images, WAV audio, and fonts.
- Deliver cold and warm macOS links and document opens through Window.ApplicationActivated.
- Skip unrelated CI builds for narrow PR changes while keeping affected checks and status names.
- Correct sibling identity documentation for mixed keyed and unkeyed children.

## 0.8.0 - 2026-10-23

- Bound text entry undo history to 1,000 groups and 64 MiB of retained text while preserving undo and redo within those limits.
- Reduce DevTools snapshot costs for large interactive trees without changing snapshot output.
- Clamp accessibility text selections to complete graphemes before editing or clipboard operations.
- Do not dispatch pointer-cancel callbacks to retired nodes.
- Attribute virtualized Cell builds and report per-pump row mount, reuse, discard and uncached shaping counts.
- Bound all font file reads to 64 MiB before allocation and skip oversized system font candidates.
- Change Motion.Tween to take milliseconds instead of seconds (breaking: multiply existing second values by 1000). The default tween stays 180 ms.
- Start Linux validation in parallel with macOS native builds without removing checks.
- Correct the plugin verifier count for a Button without explicit keyboard bindings.
- Reject UI trees deeper than 64 nodes with a clear exception before recursive processing can exhaust the stack.
- Add process-wide application activation delivery with bounded owner-thread routing.
- Add per-animation Pause, Resume, IsPaused and millisecond Seek for active tween animations.
- Add named Length.Pixels and Length.Percent factories for C#, F# and VB callers.
- Start platform consumer checks as soon as packages are ready.
- Reuse apt package archives between Linux CI jobs without changing installed dependencies.

## 0.7.54 - 2026-10-22

- Pin CI actions and verify the pinned AccessKit Rust installer download.
- Reject deeply nested SVG before building the XML tree.
- Restrict DevTools named pipes to the current user.
- Bound SVG definitions, gradient references, normalized and inherited dash arrays, and animation value materialization.
- Store and discover DevTools descriptors in a per-user directory when XDG runtime storage is unavailable.
- Remove unused path-based capture responses from the DevTools CLI.
- Restrict VS Code executable settings to machine scope and keep project paths inside the workspace.
- Prevent gslint --fix and --reduce from rewriting symlink targets discovered inside linted directories.
- Restrict starter lint and local compiler suggestions to the bundled or user-configured Goo root.
- Fix the vendored stb_image multi-frame GIF history pointer without changing shipped native binaries.
- Fix VS Code Goo launch on PowerShell by starting the CLI directly with literal terminal arguments.
- Reject clipboard text above 16 MiB of UTF-8 before managed SDL conversion and runtime paste processing.
- Skip relative gslint inputs that traverse symlinks or reparse points and print a warning.

## 0.7.53 - 2026-10-22

- Avoid boxed collection enumerators in hot grid layout, portal, scrollbar, focus and shaped-text traversals.

## 0.7.52 - 2026-10-22

- Record virtual row realization separately from input-tree updates and add a reusable headless DataGrid CPU benchmark.
- Measure wrapped line widths without allocating discarded glyph layouts, reducing wrapped thumb-scroll allocation by 60 percent.

## 0.7.51 - 2026-10-22

- Keep secondary Wayland window startup responsive while Vulkan swapchains are prepared.
- Refresh scroll rectangles set by metrics listeners before painting the current frame, so synchronized scroll viewports have no one-frame visual delay.

## 0.7.50 - 2026-10-22

- Bound text document undo history to the newest 1,000 edit groups while preserving typing groups and redo.
- Add current-display queries and display-change events, and clamp scaled window minimum sizes to the current display usable bounds.
- Reduce DevTools capture and snapshot allocations while preserving decoded capture pixels and snapshot protocol output.

0.7.49 was tagged but never published. Its change ships in 0.7.50.

## 0.7.48 - 2026-10-22

- Preserve original stack traces for exceptions rethrown from frame, embedding and virtualization handlers.

## 0.7.47 - 2026-10-22

- Add Window.UiScale for whole-window layout, device-resolution rendering and consistent input coordinates.
- Snap text run origins in device space before projection so UI-scaled text matches text rendered at the final device size.

## 0.7.46 - 2026-10-22

- Improve text crispness by aligning run origins to device pixels without rounding glyph advances.

## 0.7.45 - 2026-10-22

- Fix custom title bar dragging when a drag region sits inside a focusable ancestor.

## 0.7.44 - 2026-10-21

- Keep DevTools clients alive while a response is being written so slow readers receive complete snapshots.
- Update the goo plugin's certifi to 2026.10.19 and mcp to 1.30.0 for security fixes.
- Fix requester windows remaining dimmed after closing a foreign-parent Wayland file chooser.
- Fix lost SDL idle wakeups on Linux so Window.Post, UI continuations and timers run without waiting for the next event.
- Add Window.RequestCapture(previousCapture) to reuse the caller-owned pixel buffer for repeated captures.

## 0.7.40 - 2026-10-20

- Reuse bounded plain-text layouts and right-size retained glyph storage, defer hidden custom arrangement, and preserve target bounds through nested scroll containers.
- Include the SDL error text when the SDL Vulkan loader fails to initialize.
- Add VulkanDrivers.Direct for app-local Windows Vulkan drivers, including elevated no-GPU startup without registry changes.
- Keep the DevTools pipe host running when a client write is canceled on Windows.
- Capture DevTools diagnostic trees only while a client observes them.

## 0.7.39 - 2026-10-19

- Build Goo with G# SDK 0.5.26 and refresh generated API metadata and SDK documentation.

## 0.7.38 - 2026-10-18

- Add the DevTools Profiler tab with live timelines, memory and resource lanes, and selected-range analysis.
- Release retired swapchain generations during idle once their present fences complete.
- Release swapchain, clip atlas and renderer layer-cache resources on explicit Window.Hide, and recreate them before rendering after Show.
- Release completed cached offscreen layer targets when recreating a window swapchain.
- Add Chrome trace import and export to the DevTools Profiler tab, with lossless Goo round trips and offline inspection.
- Expose per-window live and retired Vulkan swapchain/image counts and estimated current payload bytes with GOO_VK_DIAGNOSTICS=1.
- Restore 0.7.35 style spill allocation costs with linear traversal and recognize possible receiver mutation in GL0004.

## 0.7.37 - 2026-10-17

- Add memory, resource and GPU timing records to DevTools profiler captures.
- Handle changing Vulkan enumeration counts by re-querying after VK_INCOMPLETE.
- Remove stable Context read and commit-queue allocations from queued Cell rebuilds.
- Fix zero-size scrollbar thumbs after changing a mounted scrollbar descriptor.
- Preserve new Context dependencies when a later sibling causes a transaction to fail.

## 0.7.36 - 2026-10-17

- SVG is now part of Goo, and the Goo.Svg package is discontinued. Remove its PackageReference. `import Goo.Svg` is unchanged.
- The default window clear is now white, with a black default foreground that Text inherits. Add `Window.Foreground` and atomic `Window.SetColors`.
- Add retained typed `Context` values and scopes with dependency invalidation and virtual context generations.
- Prefer hardware Vulkan devices and fall back to the next compatible device when startup fails.
- Add opt-in bounded DevTools frame and queue tracing over the existing diagnostics pipe, with `GOO_PROFILE_START=1` to record from startup.
- Fix path morph animation for runtime-loaded SVG assets.
- Fix window resize while an offscreen capture has an unreconciled clip-mask submission.
- Add shipping, platform preflight, learning-path, edit-and-inspect and documentation index guides.
- Add root code conventions for Goo contributors.
- Define subsystem ownership and permitted references for Goo contributors.
- Keep style transitions progressing when a layer repeats or overrides a declaration.
- Layout transitions respect the motion time scale and settle when motion is disabled.
- Refresh held key modifiers so key repeat uses the current shortcut without restarting its delay.
- Stop IME selection and composition follow-up when commit callbacks change focus.
- Remove fully deleted text projections when the same transaction inserts text before them.
- Resolve font families in list order across registered and system fonts.
- Move PageUp and PageDown by the mounted text editor viewport height.
- Virtual state disposal failures preserve committed replacements and do not interrupt descendant cleanup.
- Synchronize backdrop clears before overlapping image copies.
- Preserve returning quadratic excursions when flattening stroke outlines and trim geometry.
- Retain SVG strokes with zero initial width when their animation produces a visible width.
- Preserve SVG matrix coefficient order when publishing static and animated transforms.
- Resolve long SVG gradient inheritance chains without overflowing the stack.
- Enforce the SVG file size limit while reading instead of loading the entire file first.
- Reserve aggregate SVG animation keyframe and morph budgets before parsing or expanding animation values.
- Let inline SVG opacity override presentation opacity before composing ancestor opacity.
- Approximate rounded SVG rectangle corners with the same ellipse conversion and tolerance as circles.
- Preserve clipPath, group and child transforms and inherited clip rules in runtime SVG clips.
- Disconnect DevTools and dispose its pipe when the target closes the connection.
- Clear DevTools target selection and hover when the runtime reports cleared IDs.
- Show runtime RGBA capture size, format, origin and stride in DevTools.
- Remove temporary fling log writes from Gallery pointer handlers.
- Keep locally handled Gallery keys from paging the showcase.
- Reconcile mixed keyed and positional siblings while retaining keyed moves and absolute-index positional identity.
- Allow PathBuilder to publish immutable snapshots and continue building without Reset.
- Animate logical edge state changes when direction mapping stays fixed and preserve snapping when direction reverses.
- Align word navigation and deletion with word selection for underscores and combining marks.
- Keep SVG clip paths on their owning root, group or shape node instead of inheriting them into child shapes.
- Preserve fill and stroke opacity when publishing SVG color animation keyframes.
- Reject stroke cache matches when normalized dash interval counts differ.
- Keep reused dash scratch capacity out of stroke interval traversal.
- Preserve allocated layer bytes in eviction and over-budget failure diagnostics.
- Clear stale DevTools rows when a full snapshot has no root and show an empty inspector.
- Keep four inline style entries and use indexable geometric-capacity storage for larger styles.
- Sort and deduplicate logical clusters once and use binary searches for geometry endpoints.
- Use binary search for grapheme boundary membership without changing letter spacing behavior.
- Validate presentation ranges against the document tree without materializing range text.

## 0.7.35 - 2026-10-16

- Allow `FocusScope.Dispose(false)` to close a scope without restoring prior focus, including when nested scopes close later.

## 0.7.34 - 2026-10-15

- Add undo and redo for single-line `TextEntry` edits, including selection restoration, grouped typing, and controlled-value history reset.
- Focus style follows focus-visible semantics. Keyboard navigation shows focus styles. Pointer presses hide them except on text entries and editors.
- Wait for text glyph uploads before retaining the frame used by window capture, so the first capture includes every label and line.

## 0.7.33 - 2026-10-14

- Add an optional `ShaderEffect.backdropBlur` that prefilters the backdrop with a quarter-resolution separable Gaussian blur. Support backdrop-only effects and preserve the exterior of replacement effects' clips.
- Add `ShaderEffectProgram.replacesBackdrop` for transparent backdrop replacement with clip coverage preserved.
- Compile ShaderEffect shaders when the compiler optimizes out the source or backdrop resource.
- Embed the precompiled filtered backdrop shader so source builds do not require Slang.
- Include native library licenses when packaging with an external `GooNativeRuntimeRoot`.

## 0.7.32 - 2026-10-12

- Size the Vulkan clip mask atlas from its byte budget and device array-layer limit, not the eight-mask clip-chain depth. Split panes and dialog changes could exhaust the false layer limit and close the application. The byte budget is unchanged.
- Reclaim completed clip mask cache regions under pressure without waiting for the cache age limit.

## 0.7.31 - 2026-10-12

- Return native image decode memory to the system when the decode frees it on Linux with glibc. This applies to encoded bytes, source pixels and decoder buffers of 128 KiB or more. Freed blocks stayed resident in the allocator arenas of the decode threads.

## 0.7.30 - 2026-10-12

- Release the GPU texture and the renderer identity of a disposed `ImageSource` when no element draws it. The release also occurs while the window is idle.
- Add `ImageDecodeLimits`. `ImageSource.Decode`, `ImageSource.LoadThumbnail` and `ImageSourceCache` accept it. `MaxDecodedBytes` applies to the pixels that the decode keeps. A thumbnail of a large image is limited by its reduced size and by `MaxPixelsPerSide`.
- Add `ImageLimitException` with `Width` and `Height`. An image that exceeds a limit now throws it. It threw `InvalidDataException`. `ImageLimitException` does not derive from `InvalidDataException`, so code that catches `InvalidDataException` for an oversize image must change.
- Decode images with `stb_image` in the `goo-harfbuzz-gpu` native library. Encoded bytes and source pixels are native memory that the decode frees before it returns. Only the returned pixels are managed memory.
- Remove the `StbImageSharp` package dependency.
- Accept `Window.TrySetFullscreenDisplay` on Wayland when the fullscreen window is already on the requested display. The call returned `Failed`.

## 0.7.29 - 2026-10-11

- Start drag and drop when a pressed mouse or pen pointer moves 8 logical pixels on either axis. The distance was 4. A double click with a small pointer slip no longer starts a drag. Touch contacts still start at 4.
- Add `Window.DragStartDistance`. It sets the drag start distance for mouse and pen pointers.

## 0.7.28 - 2026-10-11

- Add `Style.BackdropBlur`. It applies a Gaussian blur, from 0 through 64 pixels, to the window content behind the border box of an element. `BorderRadius`, clips and `Opacity` apply to the blur.
- Keep partial redraw active under rectangular clips, clip masks, path clips, transforms, layers and effects, and for all draw kinds. A small change in such a scene no longer redraws the full window.
- Stop damage for unchanged chunks of every draw kind. Text that draws outside its box is now included in the damage area.
- Validate cached text segment content once per segment version. A frame with unchanged text no longer validates each glyph again.

## 0.7.27 - 2026-10-11

- Advance the frame deadline when a due frame draws nothing. An animation that does not change the window no longer runs the event loop without a wait.
- Complete a window capture before the next frame changes the scene. `Window.RequestCapture` and `goo capture` now finish while an animation runs.
- Return `Accepted` from `Window.RequestCapture` when the renderer is busy. The window starts the capture when the renderer is free.
- Limit image table scans to the entries in use. A drawn image no longer scans the full image table on each frame.

## 0.7.26 - 2026-10-11

- Add `ElementMetrics.Pinned`. It reports whether `PinToBottom` is set and the reader has not scrolled away from the end, for `Container` and `Virtual`. `MetricsChanged` also fires when only this value changes.
- `ElementMetrics.Deconstruct` has a sixth `out` value for `Pinned`. Code that deconstructs `ElementMetrics` must add it.

## 0.7.24 - 2026-10-11

- Present straight sRGB color multiplied by alpha in transparent windows. Partly transparent pixels no longer show a bright fringe.
- Keep the previous image on screen until a new `Image.Source` or background image source can draw.
- Redraw `Text` when its style ranges change, and `TextEntry` when `Password` or `Placeholder` changes.
- Shape a lone surrogate as U+FFFD. Text layout no longer throws on invalid UTF-16.
- Place right-to-left glyphs in visual order.
- Scroll right for a positive horizontal wheel value, and pass wheel values through as the operating system delivers them. The `Flipped` direction no longer inverts the values.
- Keep the swapchain when a resize request has the same size, such as a window move.
- Accept suboptimal presents when the surface is rotated. A rotated Android surface no longer recreates the swapchain on each frame.
- Stop the posted action drain when an action closes the window.
- Clamp the `ImageFit.Cover` source rectangle to the image. Some size pairs no longer throw.
- Skip the clip chain read in blend and effect shaders when a frame has no clip masks. Compile shader effects again to get this change.
- Keep caret affinity when the custom layout state of a node changes.
- Compile a scene with portals without managed allocation.

## 0.7.23 - 2026-10-10

- Give virtual items the list item role only while the `Virtual` element has the list role. With another role, or with `Accessibility` set to nil, items have no role and the content of each item gets `PositionInSet`.

## 0.7.22 - 2026-10-10

- Add the `Virtual` element and its policy protocol: `VirtualSource`, `VirtualState`, `VirtualViewport`, `VirtualOutput`, `VirtualItem`, and `VirtualChild`.
- Remove the `Virtual(items, ...)` and `VirtualRows` functions. Goo.Widgets now supplies them as `VirtualItems` and `VirtualRows`.
- Place virtual items in content coordinates. Padding is no longer part of the scroll range of a virtual element.

## 0.7.21 - 2026-10-10

- Remove `VirtualLog`. `VirtualRows` now applies a change that only removes rows from the start and adds rows at the end in place.
- Add `pinToBottom` to `VirtualRows`: the end stays in view until the reader scrolls away.
- Show the oldest remaining row when such a change removes the row at the top of the view.
- Wrap long lines in time proportional to their length.
- Accept the Vulkan SDK `spirv-val` binary when compiling shader effects.

## 0.7.20 - 2026-10-09

- Add `VirtualLog` for streaming rows: updates take time proportional to the rows added and dropped.
- Update the scroll range and item count when virtual rows change out of view.
- Stop rounded borders from painting their color along sides without a border.

## 0.7.19 - 2026-10-09

- Build with G# SDK 0.4.1150 and update bitwise complement and native pointer syntax.

## 0.7.18 - 2026-10-09

- Exit on unrecoverable Wayland connection loss while retaining normal close and quit vetoes.

## 0.7.17 - 2026-10-08

- Fix text and border jitter when resizing windows at fractional display scale.

## 0.7.16 - 2026-10-07

- Add a per-window Wayland blur corner radius and keep blur regions bounded during resize.
- Align text inside inline editor slots with the surrounding prose baseline.
- Preserve path coverage at contour joins so small SVG icons do not lose edge pixels.

## 0.7.15 - 2026-10-06

- Add per-window `WindowsBackdrop`, `MacOSBackdrop`, and `WaylandBackdrop`
  options with live updates for native materials, AppKit state/emphasis/alpha
  masks, and Wayland blur regions. Defaults retain the existing appearance.
- Keep desktop-wide compositor settings outside the window API. Unsupported
  hosts retain the opaque fallback and ignore other platforms' options.

## 0.7.14 - 2026-10-06

- Add `Window.Backdrop = WindowBackdrop.Blur` for native desktop blur through
  Wayland's background-effect protocol, Windows 11 Desktop Acrylic, and macOS
  behind-window materials. Compositors control the final appearance.
- Expose `BackdropAvailable` and an opaque `BackdropFallbackColor`. Unsupported
  hosts use the fallback without changing foreground content or widget shaders.
- Add the Gallery's `--native-glass` sample and native lifecycle/fallback smoke
  checks for Linux, Windows, and macOS.

## 0.7.13 - 2026-10-01

- Pin descriptor layout and output arrays across Vulkan allocation calls,
  preventing collected or moved arrays from reaching the driver at startup.
- Keep validation messenger output, buffer copy ranges, and cached text records
  stable across native calls.
- Include Vulkan result codes in failed surface format and present mode queries.

## 0.7.12 - 2026-10-01

- Stream thumbnail area filtering through exact integer coverage weights and
  bounded row buffers, preserving premultiplied alpha and fractional coverage.
- Skip unchanged premultiplication for opaque raster pixels.
- Disable SDL dynamic API dispatch in the Linux static archive while retaining
  runtime dispatch in the shared payload.

## 0.7.11 - 2026-09-30

- Measure ordinary scroll content from the padded and bordered content origin,
  removing false scroll overflow when a child fits the content area.

## 0.7.10 - 2026-09-30

- Import portal Wayland parent handles before showing a window, with optional
  compositor modal hints and clean fallback for unavailable or expired parents.
- Keep the foreign-parent bridge in both shared and static Linux SDL payloads.

## 0.7.9 - 2026-09-29

- Reclaim detached Vulkan image records when the logical source budget fills,
  allowing repeated large images and evicted sources to render again.
- Offer local files to external Wayland targets as Copy drags while preserving
  in-window Move and Copy behavior. Native file offers can be skipped when path
  limits are exceeded without canceling an in-window drag.
- Let a rejecting drop target stop fallback to its ancestors when requested.
- Preserve each pointer event's keyboard modifiers so a fast Ctrl-drop keeps
  its Copy effect when Ctrl is released in the same event batch.

## 0.7.8 - 2026-09-29

- Add optional fixed line numbers to text editors, including wrapped text and
  independent line-number color.

## 0.7.7 - 2026-09-29

- Accept embedded PNG bytes for a native window icon before the first show.

## 0.7.6 - 2026-09-29

- Load aspect-preserved local image thumbnails with bounded retained pixels
  and alpha-safe area filtering.

## 0.7.5 - 2026-09-29

- Measure the destination editor layout before clamping a far caret jump so
  Ctrl+End reveals the final line after viewport changes.
- Clear stale pointer hover when window geometry changes and refresh it when
  the pointer enters the window.

## 0.7.4 - 2026-09-29

- Size text editor scroll extents from the rendered content and caret, preventing
  false cross-axis scrollbars while retaining end-caret visibility.

## 0.7.3 - 2026-09-29

- Replace a text presentation layer's keyed style spans in one validated batch,
  preserving projections and avoiding repeated index rebuilds for syntax highlighting.
- Reuse resolved editor style spans across viewport scrolling until the layer changes.

## 0.7.2 - 2026-09-29

- Let each window disable smooth scrolling while retaining its configured wheel
  scroll scale.
- Mark composing key events and prevent consumed shortcut keys from also
  dispatching committed text input.

## 0.7.1 - 2026-09-29

- Pack pinned Linux x64 static SDL3 and HarfBuzz archives and link them directly
  into NativeAOT consumers, allowing one-executable delivery without Goo native
  shared libraries.
- Use the bundled SDL3 library for audio-only NativeAOT source consumers that
  have no static SDL3 symbols in their executable.
- Wait briefly for a Vulkan swapchain image so live windows continue repainting
  when an image is not immediately available.
- Resolve generic monospace families and select the closest requested font
  weight, including light and black faces.
- Preserve percentage maximum width and height constraints in Yoga layout.

## 0.7.0 - 2026-09-28

### Added

- Added explicit display-paced and uncapped `Window.FramePacing`, native queue
  readiness, and UI-thread `PresentationAccepted` receipts. Receipts report
  queue handoff acceptance, not display scanout.
- Added asynchronous `Window.RequestCapture` and `PollCapture` with caller-owned
  RGBA pixels and exclusive request ownership shared with DevTools capture.
- Added `SourceIndependent` shader generators that draw without capturing the
  unused source subtree. Layout, input, clipping, opacity and required blend
  isolation remain intact.
- Added `ShaderEffectData.Publish<T unmanaged>(ReadOnlySpan<T>)` for one owned
  copy of typed shader data in native memory layout.
- Added `Shape.StrokeStart` and `StrokeEnd` to trim flattened path arc length
  before dashing, with matching stroke hit geometry.
- Added `PathBuilder.Reset` to reuse builder storage while preserving immutable
  paths already returned by `Build`.
- Added `LayoutTransition.SimulationFactory` for custom position simulations
  that preserve incoming velocity when interrupted.
- Added display inventory and explicit fullscreen display selection, including
  Wayland output targeting without enabling unsupported windowed movement.
- Added `Window.TrySetTopmost` with explicit operation results.

### Fixed

- Suppressed owner invalidation for unchanged running animation samples while
  preserving completion and reduced-motion behavior.
- Coalesced shader-data publication from layout metrics callbacks into the
  current paint instead of scheduling another paint.
- Reused flattened stroke contours across dash-phase and trim changes. CPU
  dashing and outline construction still run when their inputs change.
- Removed the intermediate list allocation from immutable `DashPattern` values.
- Kept unsupported topmost preferences from aborting window creation on Wayland.

## 0.6.7 - 2026-09-28

- Added `Anim<T>.Completed` with distinct natural, reduced-motion, and disabled-motion
  reasons. Completion runs after motion registry updates so libraries can safely
  chain animations without retaining a separate Window dispatcher.
- Cancelled stale completion when an animation is replaced, snapped, or disposed.
- Added `Anim<T>.IsDisposed` for library lifecycle checks and stopped frame work
  when a completion callback closes its owning window.
- Wheel input over a disabled child now reaches enabled scroll ancestors without
  invoking disabled handlers or crossing modal scope boundaries.
- Recorded production desktop and mobile extension priorities, ownership, and
  acceptance checks in [production readiness](https://github.com/obselate/goo/blob/v0.6.7/docs/production-readiness.md).

## 0.6.6 - 2026-09-27

### Added

- Added cancellable UI-thread callbacks through `Window.SetTimeout` and
  `Window.SetInterval`.
- Added reusable `Command` actions for buttons, key bindings, and menus, with
  availability checked on each execution.
- Added bounded synchronous `ImageSource.Decode` overloads for encoded memory
  and streams, with optional cancellation.
- Added window show, hide, initial visibility, topmost, focusability,
  capability, visibility event, and presentation preference APIs.
- Added virtual-collection accessibility metadata and visual text geometry.
- Added language-aware text shaping, package-level `Percent`, configurable
  wheel scaling, and platform key-release injection.

### Changed

- `ElementHandle.ScrollTo` and ordinary overflow scrolling now animate toward
  their targets. `JumpTo` remains immediate, and reduced-motion preferences
  disable scroll animation.
- `Padding`, `Margin`, `BorderWidth`, and `BorderColor` now use CSS-style
  `Edges` values. Uniform values remain supported.
- Window activation now returns the shared `WindowOperationResult` used by
  `Show`, `Hide`, and `RequestActivation`.
- Wheel scrolling now preserves fractional platform-scaled deltas, chains
  unused movement to eligible ancestors, and supports bounded touch momentum.
- Embedded runtime shaders ship only in `Goo.dll`. Release bundles retain
  runtime payloads and required licenses while omitting loose shaders,
  authoring tools, symbols, and native provenance.
- Vulkan diagnostics can record startup stages and live memory snapshots.
  Owned pipeline-cache files older than 30 days are removed when a cache is
  saved.
- Unchanged shader-tool and XML-merge builds are skipped unless an input or
  required output changes.

### Fixed

- Kept Vulkan present semaphore and fence pointers valid across garbage
  collection.
- Preserved input arrival order, cancellation, and callback settlement across
  queued keyboard, pointer, text, drag, and scrolling dispatch.
- Preserved a modal button press when its tree updates before release.
- Ignored inconsistent SDL resize metrics while a window is being maximized.
- Published asynchronous image replacements through the owning window and
  prevented retained tree, cell, scrollbar, and frame work from outliving its
  owner.

### Removed

- Removed `Length.Percent`, `WindowActivationResult`, and the individual
  padding, margin, border-width, and border-color side properties in favor of
  `Percent`, `WindowOperationResult`, and `Edges`.
- Moved Gituit to its own repository and removed the temporary bundled
  `apps/Goo.GitWorkbench` application.

## 0.6.5 - 2026-09-22

### Added

- Added native Codex marketplace installation and portable OMP support for the
  Goo agent plugin. `uv` manages its locked Python runtime, so installation no
  longer requires manual Python or MCP configuration, a working-directory
  change, or absolute paths.
- Added an internal package-consumer benchmark with isolated package inputs,
  provenance, separate runtime and symbol staging, and advisory size, startup,
  idle, and memory reports. CI reports measurements without numeric performance
  thresholds and uploads symbols separately.

### Changed

- Pinned source and CI builds to .NET SDK 10.0.401.
- Goo agent preflight now gives the published `Goo.DevTools` global update
  command as the normal CLI recovery path and reserves `GOO_CLI` for compatible
  source-build testing.

### Fixed

- Corrected the package-consumer benchmark to use the canonical
  `GooReleaseVersion` property.


## 0.6.4 - 2026-09-21

### Added

- Added configurable per-axis `Scrollbar` descriptors with optional ordinary
  `Track` and `Thumb` parts, `Auto`/`Always`/`Hidden` visibility, immediate
  dragging, one-viewport paging, and overlay or `ReserveSpace` gutters.
- Added explicit `KeyBinding` callbacks, primitive activation and press actions,
  focused text commands, and keyboard-operated drag-and-drop actions.
- Added configurable text-editor tab width, indentation width, tabs-or-spaces
  policy, and semantic word and line selection commands.

### Changed

- Primitives no longer install automatic editing, submit, button activation, or
  focus traversal key bindings. Applications must assign the desired bindings.
- Moved scrollbar visibility to ordered `Style` axis and shorthand entries.
  Removed the pre-1.0 `Blob.ScrollbarVisibility` authored-value getter.
  Applications that relied on the legacy built-in thumb appearance must author
  `Track` and `Thumb`.
- Double- and triple-click text selection now extends by whole words and logical
  lines while preserving grapheme clusters and the original selected unit.

### Fixed

- Preserved sharp text and offscreen layer placement at fractional display
  scales, and preserved premultiplied color when compositing offscreen layers.
- Fixed text-editor mouse selection, selection dragging, and explicit Tab and
  Shift+Tab indentation behavior.
- Preserved mouse-button release events during captured native window drags.


## 0.6.3 - 2026-09-19

### Added

- Added `Portal` overlays for popups, menus, tooltips, and other content that must render and receive input above the normal tree while preserving logical ownership, focus, accessibility, and lifecycle.
- Added optional `Portal.Anchor` and `Portal.Placement` APIs with automatic alignment, opposite-side flipping, viewport containment, and live geometry updates.

### Changed

- Container borders now render before descendants so child content can paint above them while retaining normal clipping behavior.
- Goo authoring tools now report source provenance and hashes, use focused coverage-aware API search, and return exact starter SDK, package, compiler, lint, and build metadata.

## 0.6.2 - 2026-09-18

### Fixed

- Padded multiline text editors now include content overflow in their scroll extent, keeping the caret fully visible at the first and last lines.

## 0.6.1 - 2026-09-18

### Fixed

- Multiline text editors now measure content before applying maximum height, so short prompts remain compact and grow as text is added. Explicit fixed heights remain unchanged.

## 0.6.0 - 2026-09-18

### Added

- Added stable DevTools target discovery, bounded snapshots and waits, opt-in input and gesture dispatch, runtime style inspection, and structured agent preflight diagnostics.
- Added parameterless `Cell.Mount[TCell]()` for unkeyed mounting of cells with parameterless constructors.
- Added cross-platform source bootstrap scripts for the pinned G# toolchain and released native runtime assets.

### Changed

- Removed the GCV1 binary vector format and the Goo.SvgCompiler tool. Goo.Svg now builds vector assets directly at runtime. Existing binary assets require migration to SVG sources.
- Consolidated Vulkan shader, readback, frame, motion, and diagnostic ownership while pruning disconnected generators, proof paths, harnesses, and duplicated test plumbing.
- Stored generated Unicode data as binary resources and reorganized text layout, Vulkan scene compilation, and SVG parsing by responsibility.

### Fixed

- Preserved diagnostic client isolation, complete snapshots, gesture ownership, plugin configuration, and safe agent launcher behavior.
- Preserved constructor resets in Gslint reductions, handled named-pipe connection resets in capture timeouts, and retried transient macOS artifact-download failures.

## 0.5.4 - 2026-09-15

- Added native G# mixed initializers: `Container` and `Button` accept direct children and ordered spreads through `Add`. Examples use dot-free, member-first syntax. The package automatically supplies the upstream compiler/formatter containing G# #3785 while the tagged SDK catches up.
- Preserved measured virtual-row heights while replacement content is remeasured, fixing scroll jumps when DataGrid selection rebuilds rows near the bottom.
- Added `EmbeddedWindowHost`, host-owned `PlatformInput`, and the `Goo.Android` adapter for shared retained applications.
- Added bounded local PNG loading and `ImageSourceCache`, plus shared desktop UI audio through `SoundSource` and `SoundPlayer`.
- Added `Window.RequestActivation` with platform-managed foreground activation.
- Consolidated focus, scroll, input metadata, text-editor binding, and Cell ownership under explicit core boundaries.
- Removed the internal Lava surface/shader and obsolete Workbench and WindowsDemo applications. Custom shader effects remain supported.
- Fixed native and in-window drag queries reaching targets outside modal focus scopes.
- Restored reproducible API guides and centralized native file-path validation across clipboard, choosers, and drops.
- Container and Button copy read-only child lists so factory output retains the documented mutable child collection.
- Added native titlebar double-click interception for custom chrome, with platform defaults preserved unless handled.
- Fixed inline slot positions after styled text changes its measured advance.
- Added custom layout algorithms, measured virtual rows and stable-key scrolling.
- Added native accessibility adapters, native file-drop ingress, file/image clipboard reads, and asynchronous native file dialogs.
- Added native window size constraints, window ownership/modal lifecycle, pointer click counts, and composite-widget Tab stops.
- Added mounted focus scopes with modal input/accessibility isolation, nested activation, and focus restoration. Interactive primitives now honor explicit `Focusable: false`.
- Added opt-in controlled TextEntry values with focused replacement, grapheme-safe selection, and IME cancellation.
- Included tall inline editor projections in line height and intrinsic measurement; slot-child size changes now invalidate cached paragraph geometry.
- Added bounded JPEG/static GIF decoding and opted-in DevTools input dispatch and inspection improvements.

## 0.5.3 - 2026-09-09

### Added

- Added a Cell factory overload for constructor dependencies and F# object expressions, with stable mounted identity and Goo-owned disposal.

### Fixed

- Recovered shared Vulkan device loss before resizing and stopped frame processing when recovery closes the window.
- Preserved accepted close requests during GPU teardown so `OnClosing` runs once while vetoed requests can still be retried.

## 0.5.2 - 2026-09-09

### Fixed

- Preserved rounded primitive edge coverage at fractional pixel positions.
- Removed bright fringes from opaque rounded fills beneath uniform opaque borders.

## 0.5.1 - 2026-09-09

### Changed

- Removed the four-stop limit for linear and radial gradients, preserving alpha, opacity, and hard color edges.
- Included the Goo authoring plugin with API lookup, runtime inspection, capture, and starter tools.
- Simplified the DevTools inspector and refreshed mounted cells after supported hot reload updates.
- Reused resident path identities across garbage collection and equivalent default button styles.
- Grew image staging buffers and clip atlas layers on demand, skipped empty image bookkeeping, and avoided unnecessary text layout scans for paint padding.
- Updated Gallery shader parameters without rebuilding the Gallery cell.

### Fixed

- Fixed custom titlebar double-click maximize/restore and live resizing of idle windows on Wayland in Goo's bundled SDL runtime.
- Fixed black resize frames by keeping submitted path uploads renderable and deferring frames whose path resources are incomplete.
- Fixed retained text record copy bounds, border clipping, and corner coverage.
- Fixed Gallery direction glyphs and removed redundant impulse scaling.

### Verification

- Replaced duplicated Vulkan proof implementations with checks against the production renderer.
- Added regression coverage for rounded content in the first resize frame and pending path upload visibility.
- Passed 325 core behavior tests, 12 API and documentation tests, 10 SVG tests, 9 CLI tests, strict source lint, Release builds, and local Vulkan regression checks. Rounded resize and image staging checks passed on NVIDIA and software Vulkan.

## 0.5.0 - 2026-09-05

### Added

- Added sparse in-app drag and drop through `Blob.DragSource` and `Blob.DropTarget`, with Copy/Move negotiation, transformed and clipped target discovery, cancellation, and deterministic payload cleanup.
- Added immutable `VectorAsset`, `VectorNode`, `VectorPaint`, and `VectorStroke` APIs shared by authored, runtime SVG, and compiled vector content.
- Added backend-neutral `ShaderEffectProgram` containers and `.goo-effect` build artifacts.
- Added generic `Cell.Animate` overloads and `Motion.Tween`.

### Changed

- Changed `ShaderEffect` construction from raw fragment SPIR-V bytes to a validated `ShaderEffectProgram`. Load build output with `ShaderEffectProgram.Load` and pass the program to `ShaderEffect`.
- Changed `TextEditor` construction to take only its `TextEditorController`; the controller now supplies the document. Consolidated editor operations under `TextEditorController.Execute(TextCommand)` and moved presentation-layer record types behind keyed layer methods.
- Sealed `Anim<T>` and reorganized platform hosting behind internal per-platform services without adding a public backend selector.
- Unified vector rendering around immutable document nodes while retaining `VectorPath` for individual paths.

### Fixed

- Fixed sampled-image premultiplied alpha, liquid-glass dispersed coverage, transformed and clipped input routing, queue wake and isolation, effect-only replacement, pending-readback close, and failure cleanup.
- Fixed clipped Lava blending, CRT coverage at transparent edges, undefined Gallery falloff math, and volumetric premultiplied output. Shader playback rejects values that overflow GPU time, and reentrant drag failures preserve the original callback stack.
- Fixed repeated shared-path identity lookup so the measured 1,000-Shape workload allocates 2,032 B/frame instead of 1,282,032 B/frame.
- Fixed deferred graphics submission so acquired frames retain their recorded work, and exceptional frame abandonment now consumes the acquire semaphore before reuse.

### Performance

- Shared identical shader programs by byte identity, centralized GPU timeline completion, and reused eligible offscreen layer targets. These changes reduce native-object pressure and preserve resource lifetime without a broad frame-time claim.
- Reduced the measured EvenOdd overflow fallback by 34.96% at 33 contours and 35.64% at 65 contours on the qualified RTX 3080 workload. The 65-contour case remains above a 16.67 ms frame budget.
- Reduced the measured 1,000-Container full-update host-frame P50 from 3.012 to 2.694 ms through retained style payload identity checks, with allocation unchanged.

### Verification

- Passed 317 core behavior tests, 12 public API and documentation tests, strict repository lint, generated shader consistency, Release builds, and focused native Vulkan lifecycle, input, image, vector, clip, effect, queue, and readback gates.
- Current evidence and hardware limits are recorded in [historical Linux qualification](https://github.com/obselate/goo/blob/1003f46a94a9087b289326c52c7a6ee600766b7a/docs/perf/linux-release-qualification.md).

## 0.4.2 - 2026-09-02

### Added

- Added an Apple Silicon Goo Gallery app bundle for macOS 15 or newer.
- Added a checksum-verified unsigned installer that installs Goo Gallery under the current user account, removes quarantine only from the installed app, and launches it.
- Added pinned macOS arm64 SDL, MoltenVK, and HarfBuzz native payload builds with NativeAOT runtime verification.

## 0.4.1 - 2026-09-01

### Added

- Added ordered reusable style composition through `Style.BasedOn`.
- Added multi-listener window state, focus, and key notification events.
- Added a repo-local strict G# linter and enforced it in CI.
- Added persistent Vulkan pipeline caching and compatible primitive draw batching.

### Changed

- Made typed cells build from their immutable input snapshot and exposed that snapshot to derived cells.
- Made virtualized collections use explicit fixed item extents for deterministic placement and scroll range.
- Centralized style field behavior and defaults in generated metadata.
- Reduced dirty-cell queue work, retained-scene allocations, Vulkan command recording, and primitive staging overhead.

### Fixed

- Fixed best-effort cleanup ownership across reconciliation and the complete window close sequence.
- Fixed routed keyboard and focus callback semantics and default-action cancellation.
- Fixed Vulkan pipeline cache validation and retirement behavior.
- Embedded Goo debug symbols in the assembly so NuGet no longer rejects the G# portable PDB checksum.

### Performance

- Reduced scheduling for 1,000 dirty sibling cells from 1,088.133 to 341.695 microseconds, a 68.6% reduction, with unchanged managed allocation and without the rejected HashSet candidate's approximately 22.2 KiB retained capacity.
- Reduced stable primitive scene compilation by approximately 20% while keeping the compiler at 0 B/op before and after.
- Reduced compatible analytic draw calls by 92.8% to 99.0% across the sparse-box, topology, and small-animation workloads. Main-pass GPU P50 improved by 25.0%, 6.5%, and 16.7% respectively. No stable allocation improvement was measured.
- Reduced 13-pipeline creation from 2.824 seconds uncached to 5.235 milliseconds warm with the NVIDIA implicit disk cache disabled, a 99.8% reduction and 539x speedup. The explicit cache used approximately 1.13 MiB.

## 0.4.0 - 2026-08-31

### Added

- Added Windows x64 package support, tested on Windows 11, with the pinned SDL 3
  runtime, shared Vulkan host, software-Vulkan regression coverage, and
  NativeAOT qualification tooling.
- Added the `Goo.Templates` application template, the `Goo.DevTools` CLI,
  graphical inspector, and VS Code and Rider integrations.
- Added renderer-driven ShaderEffect playback, computed layout transitions,
  non-throwing window dispatch, and window diagnostics.
- Added four bounded, retained `ShaderEffectData` inputs with copy or ownership-transfer publication and shader authoring helpers.
- Added ownership-transfer construction for immutable `ImageSource` pixels with final-retirement callbacks.

### Changed

- Migrated Goo-owned Vulkan shaders to the pinned Slang 2026.16 toolchain.
- Replaced the Showcase application with Goo Gallery.
- Added complete clean-machine setup, conditional tool, DevTools, publishing,
  NativeAOT, troubleshooting, contributor, and release documentation.

### Fixed

- Fixed transparent Vulkan swapchains, ShaderEffect playback demand,
  clip-mask atlas pressure, and Windows software-Vulkan presentation.

## 0.3.0 - 2026-08-28

Goo 0.3.0 moves production rendering to Vulkan, broadens the Linux native ABI
to glibc 2.27, and qualifies Linux 6.6 or newer.

### Changed

- Replaced the Skia renderer with a direct Vulkan 1.3 renderer for Linux Wayland.
- Moved production hosting, text, images, paths, effects, windowing, diagnostics, and recovery into Goo-owned G# code.
- Added retained scene compilation, bounded GPU resource caches, damage tracking, asynchronous readback, and multi-window scheduling.
- Added native HarfBuzz shaping and GPU text paint with registered fonts, fallback, color glyphs, text editing, and IME geometry.
- Added retained images, vector paths, rounded clipping, borders, gradients, shadows, blend modes, scrolling, and draggable scrollbars.
- Lowered the Linux native ABI floor to glibc 2.27 and qualified Linux 6.6 or newer.
- Made Vulkan surface and swapchain maintenance extensions optional with an idle-safe compatibility path.

### Added

- Build-time SVG compilation into retained GCV1 vector assets.
- Build-time Slang and GLSL ShaderEffect compilation with deterministic SPIR-V validation.
- Package and NativeAOT verification for the public API, native libraries, shaders, and clean consumers.

### Verification

- Linux x64 passes public API, framework behavior, package, Vulkan validation, lifecycle, and performance checks.
- Accepted Linux evidence is summarized in [historical Linux qualification](https://github.com/obselate/goo/blob/1003f46a94a9087b289326c52c7a6ee600766b7a/docs/perf/linux-release-qualification.md).

### Pending

- Windows x64 runtime qualification.
- Linux integrated-GPU qualification.
- A second real display-scale qualification.

## 0.2.0 - 2026-08-07

### Changed

- SkiaSharp and SkiaSharp.HarfBuzz upgraded from 3.116.0 to 4.151.1, moving
  Skia from m116 to m151.
- HarfBuzzSharp and HarfBuzzSharp.NativeAssets.Linux upgraded from 8.3.1.1 to
  14.2.1.2, moving HarfBuzz from 8.3.1 to 14.2.1.
- Removed the SkiaSharp 3.x duplicate Linux native alias cleanup from
  `Goo.targets`; SkiaSharp 4.x ships a single canonical `libSkiaSharp.so`.
- Internal path construction migrated from the deprecated mutable `SKPath`
  API to `SKPathBuilder`, ahead of SkiaSharp removing its compatibility
  shim. Uniform solid borders and inset box shadows now paint through
  `SKCanvas.DrawRoundRectDifference`, making rounded solid borders about
  3x faster and removing the shim's per-paint allocation overhead. Public
  API is unchanged.

## 0.1.0 - 2026-08-07

Goo 0.1.0 is the first public release of the retained, declarative UI framework
for G# and .NET 10.

### Included

- Declarative Blob trees with keyed Cell invalidation and retained reconciliation.
- Yoga layout, Skia rendering, shapes, images, text, and style transitions.
- Keyboard, pointer, focus, scroll, clipboard, and generic text or IME input.
- Stable element handles, accessibility semantics, and a UI-thread dispatcher.
- Passive styled text and a retained multiline text editor.
- XML documentation and generated per-area API reference pages.

### Release constraints

- The supported platform is `linux-x64` with glibc 2.35 or newer on a native
  Wayland session. X11 and XWayland are not supported.
- Windows, macOS, and Linux ARM64 are not supported by 0.1.0.
- Custom IME candidate presentation is application-owned in 0.1.0.

### Compatibility

- Target framework: .NET 10.
- G# SDK: 0.3.633.
- Package version: 0.1.0.
- License: MIT.

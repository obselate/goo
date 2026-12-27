## Open a window

```gsharp
Application.Run(AppCell{}, "My app")
```

For frameless custom titlebars (`Window{ Decorated: false }`), set `DragsWindow: true` on the drag strip (`Container`, `Row`, or `Column`), set `MaximizesWindow: true` on the maximize `Button`, and handle double-clicks with `Window.TitlebarDoubleClicked` (`Func[Point, bool]?`).

- `BeginMove()` and `BeginResize(edge)` start a system move or resize from a pointer, touch, or key press handler. They work on Windows and Wayland while the window is in the normal state, and return `false` otherwise.
- `ResizeBand` (8 by default) sets the resize area at the edges of an undecorated window. `Resizable: false` turns resizing off.
- `ShowSystemMenu(point)` shows the platform window menu. It returns `false` for undecorated Windows windows, which have none.
- On macOS, `ContentUnderTitlebar: true` draws content under a transparent titlebar that keeps its native controls. `TitlebarControlsRect` reports their bounds.

## Native library loading

Goo loads its bundled patched SDL and shares that handle with its SDL bindings.
It checks beside `Goo.dll`, then `runtimes/<rid>/native` in the output or NuGet
package. It also checks the host's native-library search directories, including
single-file extraction directories. Scripting hosts can load the managed assemblies
with `Assembly.LoadFrom`.
They do not need an application dependency manifest or a custom SDL search path.

## Native desktop backdrops

Set `Backdrop` to `WindowBackdrop.Opaque`, `WindowBackdrop.Transparent`, `WindowBackdrop.Blurred`, or `WindowBackdrop.Mica` with a translucent `Background` and `BackdropFallbackColor`:

```gs
let window = Window{
    Backdrop: WindowBackdrop.Blurred,
    Background: Color.Parse("#090b10").WithOpacity(0.78),
    BackdropFallbackColor: Color.Parse("#090b10"),
}
```

`Mica` uses the wallpaper-tinted Mica material on Windows and the window background material on macOS. Wayland treats it as `Blurred`. `BackdropAvailable` reports native acceptance, not a guarantee of visible blur. Unsupported hosts use `BackdropFallbackColor`, or `Background` without its transparency when you set none. Native appearance remains subject to system policy. For blur of Goo content within the window, use `Style.Shader` or `Style.BackdropBlur`.

## Process application activation

```gs
let window = Window{}
Application.Activated += activation -> {
    if activation.Kind == ApplicationActivationKind.OpenUri {
        window.Title = activation.Target!!.AbsoluteUri
    }
}
Application.Run(window)
```

Call `Application.Configure` before startup. Use `Application.AcquireSingleInstance(arguments)` before `Run` when the app needs one primary instance. Keep its primary lease until shutdown.

- One process event reaches the UI thread during an embedded frame or `Application.Run`.
- The app chooses the target window and validates notification data.
- Arguments keep their boundaries, empty values and sender directory.
- Documents remain URIs, including Android `content:` values.
- A document URI does not grant access to its data.
- An initial native request replaces a sole pending synthetic Launch.
- Other requests use FIFO order, with callback posts deferred to the next batch.
- Closing the last window clears pending requests.
- Requests wait until an activation handler is added.
- Hosts and optional packages own native associations, IPC and notifications.
- macOS cold and warm file or URL opens use this event.
- Native document batches stay separate from drag/drop into a window.
- Declare URL schemes and document types as shown in [desktop integration](../desktop-integration.md).

Activation queues hold up to 1024 pending requests, with limits of 4096 arguments or documents, 64 KiB per UTF-8 string, and 1 MiB total text. Null data, relative URIs, and native requests outside these limits are rejected or dropped.

## Visibility, activation and stacking

Set `Window.Icon` (`ImageSource?`) before `Open` to supply a native window icon. Load the icon from embedded assets (`Assets.Open(name)` / `ImageSource.FromStream`). On Wayland, the compositor normally uses the matching `.desktop` entry's icon. `SDL_SetWindowIcon` works only when the compositor supports `xdg-toplevel-icon-v1`.

`Open` shows the desktop window by default. Set `InitiallyVisible: false` before
`Open` to create and mount it while hidden, then call `Show()` or `Show(false)`.
`Show(false)` reveals the window without requesting activation. `Hide()` retains
the mounted tree, cancels transient input and suspends presentation. Callbacks and
timers still run while hidden. Hidden windows remain open until closed.

Initial presentation waits for pending images for up to 500 ms. Later frames keep asynchronous image updates. After that budget, presentation proceeds even if an image is not ready.

`Show`, `Hide`, and `RequestActivation` return `bool` (`true` when the native request was submitted).
Observe `IsVisible` and `VisibilityChanged` for visibility, and `IsFocused` and
`FocusChanged` for keyboard focus. `Show()` uses `RequestActivation()` for focusable
windows, restoring minimized windows and requesting focus without changing the
focused Goo element synchronously. Activation redirects to an active modal child
and returns `false` while a native chooser blocks the owner.

`Focusable` defaults to true and `Topmost` to false. Set `Topmost` before `Open` or on the owner UI thread afterward; desktop policy controls observed stacking. Set `Focusable` before `Open` or on the owner thread afterward. Nonfocusable windows never request activation when shown. Hosts that do not support them keep the value and ignore it. Clearing `Focusable` on a modal window or its blocked owner throws `InvalidOperationException`. On Windows, windows owned by a `Topmost` window are topmost too.
`Capabilities` reports operations supported by the current host, or `None` before
opening. Windows and macOS expose visibility, passive show, focusability and
topmost requests. Wayland exposes visibility but reports the other three as
unsupported for top-level windows. Embedded hosts own their viewport lifecycle and return `false` for `Show` and `Hide`.

Modal windows must open visible and focusable with a visible owner. `Hide` returns
`false` for a modal window or an owner blocked by a modal child or chooser.
Close the modal window to release its owner.

## Platform preferences

`Window.Preferences` is an immutable `PlatformPreferences` snapshot.
`Theme` is `Unknown`, `Light` or `Dark`. `AccentColor`, `ReducedMotion`, `HighContrast`,
`EventSoundsEnabled` and `TextScaleFactor` are nullable so unsupported values
remain distinct from an explicit value. Text scale must be finite and positive and is independent
of display density. It affects text measurement, shaping and geometry, including
explicit font sizes and styled spans, without changing declared sizes or DPI.

Subscribe to `PreferencesChanged` on the owner thread. Equal snapshots do not
notify. Goo updates its layout and motion policy before calling subscribers.
Applications choose theme colors and contrast styling from the snapshot.
Reduced motion settles animations and transitions and stops automatic vector
playback at its current frame. Completed animations require a new target. A later
rebuild or rebind can resume vector playback when the preference permits it.
Embedded adapters publish snapshots with `Goo.Embedding.EmbeddedWindowHost.UpdatePreferences`,
before or after attaching the window.

Desktop theme follows SDL notifications. On Linux, the portal `color-scheme` takes
precedence. Other Windows and macOS preferences refresh at most once per second.
Linux refreshes when a portal setting changes.

| Platform | Available preference sources |
| --- | --- |
| Windows | Client-area animation, high contrast, the shell accent palette (`AccentColor` is the base; `AccentLight1`-`AccentLight3` and `AccentDark1`-`AccentDark3` are the shades) and the selected sound scheme. |
| macOS | Reduced motion, increased contrast, `NSColor.controlAccentColor` in sRGB and `com.apple.sound.uiaudio.enabled`. |
| Linux | Portal appearance `color-scheme`, `accent-color`, and `contrast`, plus GNOME `event-sounds` when exposed. |
| Android | Theme, font scale, disabled animations, theme `colorAccent`, high text contrast and `SOUND_EFFECTS_ENABLED`. |

Android refreshes on attach, resume and configuration changes. It also observes
sound and high text contrast setting changes. Desktop text scale stays unknown
when the backend cannot report it.

Apps choose whether to play UI sounds from `EventSoundsEnabled`.
This preference does not control media playback or volume.

```gsharp
window.PreferencesChanged += (preferences PlatformPreferences) -> {
    if let locales = preferences.PreferredLocales {
        for tag in locales { Console.WriteLine(tag) }
    }
}
```

`PreferredLocales` contains ordered BCP-47 tags. Nil means unavailable.
Lists are copied and immutable. Equal lists do not notify.

| Platform | Source and updates |
| --- | --- |
| Windows | SDL reads `GetUserPreferredUILanguages`. SDL locale changes refresh the list. |
| macOS | SDL reads `NSLocale.preferredLanguages`. SDL locale changes refresh the list. |
| Linux | `LANGUAGE`, then `LC_ALL`, then `LANG`. POSIX names become language tags. SDL is the fallback. |
| Android | Configuration `LocaleList`, read on attach, resume and configuration changes. |

The settings portal has no preferred-locale key. Apps own translations and choose
how to apply locale tags to language and direction styles.

## Native popup surfaces

```gsharp
let popup = PopupWindow(window, TooltipCell{}, PopupKind.Tooltip)
let opened = popup.Open(anchor.BorderBox, maximum: LayoutSize(240, 120))
```

Keep the `PopupWindow` in a field while it is open. Disposing it dismisses the popup.

A popup hosts a new Cell root outside its owner's bounds. Portal and widgets
Menu keep their current in-window behavior.

A popup uses the `Theme` and `ThemeMode` of its owner when it sets none, and follows their changes.
The background, border and other box styles of the owner's `Theme` do not paint the root of the popup.

| Operation | Contract |
| --- | --- |
| `Open` | Call once per instance on the owner thread. Returns `bool`. Use parent-content layout units. `size: LayoutSize(width, height)` sets an explicit size. Nil measures the root once within `maximum` and the display work area. Size follows the owner's UiScale. |
| Percent root axes | Measured percentages use the smaller of `maximum` and the display work area as their basis. The popup takes the resolved size, so 50% uses half that basis and 100% fills it. |
| `PopupKind.Menu` | Receives input. Wayland needs the native button, key or touch event being handled, or a parent popup grab. |
| `PopupKind.Tooltip` | Receives no input. It needs no grab. Escape and Back in the owner close it first. |
| `Metrics` | Actual logical and framebuffer sizes. Native display bounds can change placement and size. |
| `UpdatePlacement` | Updates the parent-local anchor, size, maximum and placement and returns `bool`. An omitted value keeps its last value. A popup without a size measures its current root again. Wayland anchors must stay inside the parent. |
| `Dismissed` | Runs once after descendants and pending GPU work close. The owner hide/close, Escape, outside input or focus loss dismisses the chain. |
| `Close`, `Dispose` | Request dismissal. The host retires pending GPU work before disposal. |

Use another PopupWindow as the owner for a submenu. Each owner permits one popup.
Create a new root and popup for each opening. Close it when its anchor becomes
invalid. Android uses a native PopupWindow with a separate GooView surface.
It follows the owner view's lifecycle and the app's display bounds.
Other embedded hosts return `false`. Launch native dialogs after `Dismissed`.

## Native owned and modal windows

Set `Owner` and optional `Modal: true` before `Open`. The owner must already be
open on the same UI thread. Both windows must use desktop hosts; embedded
viewports explicitly reject these relationships. Self-ownership and cycles are
rejected before native creation. Existing independent windows remain the default.
An owned window uses the `Theme`, `ThemeMode` and `UiScale` of its owner when it sets none.

```gsharp
let owner = Window{Title: "Main", Size: LayoutSize(800, 600), Root: MainCell{}}.Open()
let dialog = Window{Title: "Settings", Size: LayoutSize(420, 280),
  Owner: owner, Modal: true, Root: SettingsCell{}}.Open()
Application.Run(owner)
```

`Owner` and `Modal` cannot change while open. One direct modal child may be open
per owner; use that modal window as the owner of another nested dialog. A modeless
child does not block its owner. While a modal child is open, native and `PlatformInput`
input for the owner is discarded, `ElementHandle.Focus`, the methods of `window.Input`
and accessibility actions return false, and activation requests forward to the active modal child.

SDL establishes the native parent and modal relationship before showing the
child. Closing a modal restores the previous owner element's focus when it remains
mounted and requests native owner activation.

Once the owner accepts close, descendants close first and cannot veto it.
Put save policy on the owner. A child `RequestClose` raises its own `Closing` event, and
`Close()` closes unconditionally without it.

## Native size constraints

`Window.Size`, `MinSize` and `MaxSize` use layout units.
Goo multiplies them by `UiScale` and rounds once at the native boundary.
`Window.Metrics` (`WindowMetrics`) reports `NativeWidth`, `NativeHeight`, `FramebufferWidth`, `FramebufferHeight`, `DisplayScaleX`, `DisplayScaleY`, and `UiScale`. Reactive `Window.SafeAreaInsets` and `Window.KeyboardInsets` report inset `Edges`.
Zero removes a limit. Values must be finite and nonnegative. An invalid assignment leaves the old value.
Set these properties in any order, before `Open` or on the window's owner UI thread afterward.
A minimum wins over a smaller maximum.

`Open` clamps the requested initial size. Later `Size` requests are also
clamped. Changing native limits asks SDL to resize an out-of-range client area.
`Size` and `MetricsChanged` reflect the compositor's resulting size when its
queued metrics settle. Limits constrain normal resizing. Fullscreen and
window-manager-controlled states remain subject to platform policy. Native
failures throw and leave the corresponding configured limit unchanged.

Embedded hosts own viewport geometry: `Attach` ignores preconfigured limits, and
changing a limit on an attached window throws `NotSupportedException`.

## Size to content

```gsharp
let window = Window{
    Root: AboutView(),
    SizeToContent: SizeToContent.Both,
    MinSize: LayoutSize(240, 120),
    MaxSize: LayoutSize(640, 800),
}
```

`SizeToContent` measures the root once before the first map. `Width` and `Height`
measure one axis. `Both` measures both axes. The result stays within `MaxSize`
and the display work area, unless `MinSize` requires more space.
A root axis with a percentage, `Vw`, `Vh`, or mixed container-dependent size keeps the corresponding `Size` value.
Descendant `Vw` and `Vh` use the declared `Size` during this measure.
Later content changes do not resize the window.

## Observe window metrics

Subscribe to `Window.MetricsChanged` on the UI thread. Goo delivers an immutable snapshot after queued native metrics and tree layout settle, first after the first layout, then after each change. Read `Window.Metrics` for the current value. A callback can queue UI work, but it must not expect recursive layout.

The snapshot reports the dimensions from the latest native metrics event. A zero framebuffer dimension is reported as zero and its corresponding display scale is zero. Goo keeps the prior render target while minimized or otherwise zero-sized.

Metrics callbacks run after layout and before scene compilation. Publish retained
shader data there when it depends on current `ElementHandle.BorderBox` values.
That publication joins the current paint. Reading a handle during `Build` still
returns the preceding completed layout. Native startup dimensions are snapshots,
not a promise that the compositor has finished changing scale. Continue applying
later metrics notifications, including display and fractional-scale changes.

Equal snapshots do not notify. A listener added after another listener has already received the current snapshot waits for a real change. Removing the final listener resets that listener stream, so a later first listener receives a new initial snapshot.

## Frame pacing and capture

`VSync` selects the preferred native presentation mode. `FramePresented` runs on the
UI thread after a rendered frame is accepted for presentation. A running animation
does not rebuild its owner when its sampled value is unchanged.

To capture a live window frame, await `window.CaptureAsync(cancellation, reusable)` on the UI thread. The returned `WindowCapture` owns top-left-origin RGBA8 pixels (`Width`, `Height`, and `RowBytes` are `int32`), sRGB encoding, and premultiplied alpha, and provides `SavePng(path | stream)`, `EncodePng()`, `ToImageSource()`, and `IsDegraded`. DevTools and public capture cannot steal each other's request.

Capture works on Vulkan, Metal, and the built-in CPU software renderer. On an embedded host, keep calling `RenderFrame` until the capture completes. `CaptureAsync` returns `nil` when the window is closed, the request is cancelled, another capture is active, the embedded host has no presentation surface, or a browser draws with WebGPU.

## Measure text

```gsharp
let width = Math.Max(
    Text.Measure("Save", labelStyle).Width,
    Text.Measure("Save a copy", labelStyle).Width)
Text{Style: labelStyle, Content: "Save", Width: width}
```

- `Text.Measure(text, style = nil, maxWidth = nil)` returns `LayoutSize` without requiring an open `Window` or mounted nodes.
- Pass the same explicit `Style` to `Text.Measure` and `Text`. Parent styles are not inherited.
- Use `maxWidth` to measure wrapped paragraphs.

## Render pages without presenting

A batch tool can await a standalone session directly without a manual `Service()` loop:

```gsharp
if let created = OffscreenRenderSession.Create() {
    using let session = created
    let options = OffscreenRenderOptions(LayoutSize(240.0, 180.0), scale: 2.0F, background: Color.White, settle: true)
    let capture = await session.RenderAsync(MyPage(), options, CancellationToken.None)
}
```

Use `OffscreenRenderOptions.FromPixels(pixelWidth, pixelHeight, scale, background, maxBytes, settle)` when specifying exact pixel dimensions.

An app with an open window uses a mounted Cell to own the session:

```gsharp
class RenderPageButton : Cell, IDisposable {
    private let window Window
    private var session OffscreenRenderSession?

    init(window Window) {
        this.window = window
    }

    protected override func Build() Blob ->
        Button(RenderPageAsync, Text("Render page"))

    private async func RenderPageAsync() Task {
        Dispose()
        guard let active = OffscreenRenderSession.Open(window) else { return }
        session = active
        let options = OffscreenRenderOptions(LayoutSize(240.0, 180.0), scale: 2.0F, background: Color.White, settle: true)
        try {
            let capture = await active.RenderAsync(MyPage(), options, window.Closed)
        } finally {
            Dispose()
        }
    }

    public func Dispose() {
        session?.Dispose()
        session = nil
    }
}
```

Mount `RenderPageButton(window)` in the window's tree. Goo disposes it on unmount
or window close, releasing the session on the UI thread.
Standalone `OffscreenRenderSession.Create()` sessions auto-service themselves inside `RenderAsync`, and window-created sessions (`OffscreenRenderSession.Open(window)`) complete in the window loop. Create, render and dispose on the same thread. `RenderAsync` returns `Task[WindowCapture?]` (`nil` when cancelled or unavailable). An exception of your code that no `OnError` takes fails the task.
Closing the owner cancels pending pages. `window.Closed` is a cancellation token for owner-bound services.

## Render an app without a display

Run `goo --help` or see [DevTools](../devtools/README.md) for render options.

`goo render` builds a project or runs an existing executable. `Application.Run` uses
`OffscreenRenderSession` without opening a window. No display or compositor is needed.
Size defaults to the declared window size, or 1280x720. Goo 0.34.2 and earlier crash without `--size`, so pass
`--size WIDTHxHEIGHT` there. Those versions also leave every `Portal` out of offscreen images. Scale sets pixels per layout unit and
the device-pixel grid used to round layout. Theme sets `Window.Preferences.Theme`.
It does not replace the app's colors. Apps that ignore theme render unchanged.
The renderer waits for GPU image, path and text uploads. Pass `--settle` (`OffscreenRenderOptions.Settle = true`) when a scene requires multi-pass layout, virtualization, or immediate posted work to converge. It does not wait for external app services or advance app animations.

Register named states in the window initializer:

```gsharp
Application.Run(Window{
  Root: Counter(),
  Scenes: Dictionary[string, Func[Cell]]{
    ["default"] = () -> Counter(),
    ["incremented"] = () -> Counter(5)
  }
})
```

`Scenes` is a read-only map of names to factories that return fresh, unattached
Cells. Registration is NativeAOT-safe and uses no reflection. `--list` prints
the registered names. Unknown scenes report the available names. Without
`--scene`, render uses the window's root. Without a scene map, `default` is the
only scene and renders `Window.Root`.
`OffscreenRenderSession.Create()` also creates a surface-free session directly.
Create, use and dispose it on the same thread.

For render and hot-reload capture options, run `goo --help` or see [DevTools](../devtools/README.md).


## Fullscreen displays

Call `window.GetDisplays()` on an open window's UI thread for an owned read-only
snapshot of connected desktop displays. Each `WindowDisplay` contains an opaque
`WindowDisplayId`, name, SDL screen-coordinate bounds, optional usable bounds and
expected content scale. Content scale is separate from the current window's
framebuffer scale. IDs can become stale after hotplug or SDL teardown. Embedded
hosts return an empty inventory. `window.GetCurrentDisplay()` returns the window's
display, or `nil` for embedded hosts.

`SetFullscreenDisplay(id)` requests borderless fullscreen on that display,
including output changes for an existing fullscreen window. It returns `true` when
SDL accepted the request, not when the compositor moved the window. A compositor may
keep the current output when an already-fullscreen window is retargeted. It returns
`false` for a closed window, an embedded host, a failed request, or a default or
disconnected display ID. Use a hidden initial window to inspect the inventory and select an output
before showing it.

KWin 6.7.5 can ignore an output change while fullscreen. To request another
output there, set `State` to `Normal`, wait for `StateChanged` to report
`Normal`, then call `SetFullscreenDisplay(id)` again. The app must wait for
the native state event before sending the next request.

Wayland supports fullscreen output selection while normal windowed placement
remains compositor-controlled. This API does not enable `CanMove` or switch the
monitor into an exclusive video mode. `State = WindowState.Fullscreen` remains
available when no explicit output selection is needed.

## Save and restore placement

```gsharp
let saved = WindowPlacement{
    Fields: WindowPlacementFields.NormalSize | WindowPlacementFields.State,
    NormalBounds: ElementRect{Width: 800, Height: 600},
    State: WindowState.Maximized,
}
let window = Window{Root: AppCell{}}
let applied = window.ApplyPlacement(saved)
if applied != WindowPlacementFields.None { Application.Run(window) }
```

Call `CapturePlacement() -> WindowPlacement?` on the open window's UI thread before teardown.
Normal bounds remain separate from maximized, fullscreen and minimized geometry.
Capturing a minimized window records its last non-minimized state.

`ApplyPlacement()` stages normal size, position and state before `Open`, or applies them to an open window, returning the applied `WindowPlacementFields`. Fullscreen output selection requires an open window and matching display hints.
Capture after native configure to observe the result.

| Host | Supported fields |
| --- | --- |
| Windows and macOS | Normal client size, position, state and fullscreen output selection. |
| Linux Wayland | Normal size, state and fullscreen output selection. No global position. |
| Android and embedded hosts | Unsupported. The host owns viewport geometry. |

Geometry uses SDL screen units, not framebuffer pixels. Display names, bounds and scale are matching hints.
Do not persist `WindowDisplayId`, native handles, macOS Spaces or Windows snap groups.
The app owns its serializer and settings file. NativeAOT serializers need generated metadata.
Use `window.RestorePlacement(saved) -> bool` to match current displays and clamp usable bounds and size limits. Before `Open` it waits for the window, and a `Size`, `X`, `Y`, `State` or `ApplyPlacement` that you set after it wins.
Wayland has no direct unminimize request. Restore into a new window or request activation through the app's normal activation route.

## Observe window notifications

Subscribe to `Closing`, `StateChanged`, `FocusChanged`, `MetricsChanged`, `VisibilityChanged`, `OcclusionChanged`, `DisplayChanged`, `PreferencesChanged`, and `window.Input.KeyPressed` with `+=` on the window UI thread. Each event supports independent listeners. Each listener rebuilds the `Cell` that added it, except on `MetricsChanged`. Remove listeners with `-=` when their ownership ends.

`DisplayChanged` runs when the window changes display, or when its display changes scale, position, mode, or usable bounds. `OcclusionChanged` reports `WindowOcclusion` on Wayland and macOS. `Occlusion` stays `Unknown` on other hosts.

`Closing` runs when the user or `RequestClose()` asks to close the window. Every handler runs. Set `Cancel` on its `WindowClosingEvent` to keep the window open. An error in a handler also keeps it open. After an async save or confirmation dialog, call `window.Close()` on the UI thread, which closes without the event.

`MetricsChanged` includes `UiScale` and runs when that scale changes.
Raster selection uses `max(DisplayScaleX, DisplayScaleY) * UiScale`.

## Post and await UI work

Call `Application.Post(action)` (or `Cell.Post(action)` inside a `Cell`, or `State[T].Post(mutation)`) from any thread to marshal work onto the UI thread in FIFO order. All three return `false` when the application has ended or the `Cell` is unmounted, and throw during `Build`.

Use `Application.InvokeAsync(action, token)` from any thread to await UI-thread dispatch and capture return values or exceptions. When the last window closes or `Application.Quit()` runs, pending and later `InvokeAsync` waiters are cancelled.

```gsharp
async func Load() Task {
    let result = await service.LoadAsync(Lifetime)
    Apply(result)
}
```

In `OnClickAsync`, `Button(Func[Task])`, `TextSpan.OnClickAsync`, `Cell.DispatchAsync`, or `Cell.Run`, an incomplete `await` resumes on the window's UI thread. A completed task continues inline. After `await` and completion, Goo auto-rebuilds the owning Cell (call `SkipRebuild()` to suppress). Unmounted Cells do not rebuild. Uncaught faults route to `Cell.OnError`.

## Schedule window timers

Call `After(TimeSpan, action)` for one callback or `Every(TimeSpan, action)` for repeated callbacks (on `Cell` or `Window`). Both return a `WindowTimer`. The window must be open, and scheduling and `Dispose` must run on its UI thread. In the constructor of a `Cell` they start at the mount. During `Build` they throw. A delay can be `TimeSpan.Zero`. An interval must be positive.

Timers use the window event loop, so callbacks can update UI state directly. The window wakes for the next deadline while idle. Each pump fires due timers once. An overdue interval skips missed periods instead of calling the callback in a burst.

Keep the returned timer and call `Dispose` when its owner no longer needs callbacks. `IsActive` reports whether it remains scheduled. Closing the window cancels its timers.

## Use the native clipboard

Use async `window.Clipboard` methods on the open window UI thread (`ReadTextAsync`, `WriteTextAsync`, `ReadAsync`, `WriteAsync`, `GetFormatsAsync`). Reads reject more than 16 MiB of UTF-8. `ReadTextAsync()` returns `Task[string?]` (`nil` when empty or unavailable); `WriteTextAsync(value)` returns `Task[bool]`.

## Borrow the native desktop window

```gsharp
import Goo
import Goo.Embedding

func AttachToWindow(window Window) {
  let native = window.NativeHandle
  if native.Kind == NativeWindowKind.Win32 {
    AttachChild(native.Handle)
  }
}
```

Read `NativeHandle` on the UI thread after `Open`. It does not block Goo input,
change focus, or acquire a dialog-owner lease. The app owns any native child.
Goo does not include a browser component.

| Kind | Handle | Display |
| --- | --- | --- |
| `Win32` | HWND | Zero |
| `Cocoa` | NSWindow | Zero |
| `Wayland` | wl_surface | wl_display |
| `X11` | Not returned. Goo does not support X11. | Not returned |
| `Unsupported` | Zero | Zero |

Before `Open`, during close, or when native identifiers are unavailable, the kind
is `Unsupported`. Embedded hosts, including Android, return `Unsupported`.
Their untyped host handle does not identify a native window kind or display.

These identifiers are borrowed. Do not destroy the window or display, replace
Goo's native event handling, or change its rendering surface. A Wayland surface
is not a general-purpose child-window parent. Follow the platform's embedding rules.
The app manages child bounds, DPI, focus, keyboard routing and cleanup before
the parent closes. The identifiers expire when close begins or the native window
is replaced. Read the property again after native changes. Goo currently keeps
the desktop native window for its open lifetime.

On Windows, Goo reports focus lost when a native child takes keyboard focus.
A click in Goo's client area restores keyboard focus to Goo. Other platforms
keep their existing native focus routing.

Native children are not Goo elements:

- Goo cannot draw content over them, including in-window overlays, portals and
  tooltips. `PopupWindow` uses a separate native surface, so this limit does not
  apply to it.
- Goo does not apply scroll-container clipping, transforms, opacity or animation
  to them.
- Position and resize them in app code. For example, use `ElementHandle.BorderBox`
  and `ElementHandle.MetricsChanged`, and reposition on `Window.MetricsChanged` for
  scale changes. Multiply logical bounds by `Window.PixelScale` for native APIs that
  take physical pixels.
- Tab traversal does not cross between Goo and a child.
- The child's accessibility is not merged into Goo's tree.

## Native file dialogs

`window.ShowFileDialogAsync(FileDialogKind.OpenFile, options, cancellationToken)` opens an owner-modal native chooser and returns `Task[IReadOnlyList[PickedFile]]` (empty when cancelled or unavailable). `SaveFile` uses `SuggestedName` (or a filename in `InitialPath`); `Folder` selects directories. `FileDialogOptions` accepts `Title`, `InitialPath`, `SuggestedName`, `Multiple` for open/folder selection, and `Filters` such as `FileDialogFilter("Images", "png;jpg")` or `FileDialogFilter("All files", "*")`. On Windows in C#, mark `Main` with `[STAThread]` for native file choosers.

Each `PickedFile` exposes `Name`, `Uri`, `LocalPath` (on desktop, `nil` on Android SAF and browser hosts), `CanRead`, `CanWrite`, `OpenReadAsync(ct) -> Task[Stream]`, and `OpenWriteAsync(ct) -> Task[Stream]`.

Call `ShowFileDialogAsync` on the open owner's UI thread. Completion releases modal ownership and restores the owner's previous focus on the UI thread.

## Ownerless platform services

```gsharp
let opened = await Application.OpenUriAsync(Uri("https://example.com"), token)
```

`Application.OpenUriAsync(uri, cancellationToken)` launches the platform handler and returns `Task[bool]`.

## File, image, and multi-format clipboard data

`window.Clipboard` provides async-only clipboard access on the open window UI thread:

- `GetFormatsAsync()` returns `Task[IReadOnlyList[string]]` of offered MIME formats without copying payloads.
- `ReadTextAsync()` returns `Task[string?]` and `WriteTextAsync(value)` returns `Task[bool]`.
- `ReadAsync(types, ct)` returns `Task[TransferData?]` with owned `Representations` and `Uris` snapshots.
- `WriteAsync(data, intent, ct)` returns `Task[bool]`.

```gsharp
let plain = System.Text.Encoding.UTF8.GetBytes("Hello")
let html = System.Text.Encoding.UTF8.GetBytes("<b>Hello</b>")
let data = TransferData([]TransferRepresentation{
  TransferRepresentation("text/plain", ReadOnlyMemory[uint8](plain)),
  TransferRepresentation("text/html", ReadOnlyMemory[uint8](html))
}, []Uri{})
let wrote = await window.Clipboard.WriteAsync(data)
```

| Contract | Behavior |
| --- | --- |
| Owned data | Byte snapshots and URI values stay unchanged after replacement or window close. |
| Text and images | Plain text and HTML use UTF-8 without a terminator. RTF and encoded images keep their bytes. |
| Files | Put references in `Uris`, not a second URI-list representation. Desktop references must be local file URIs. |
| Limits | At most 128 MIME names, 256 ASCII bytes per name, 64 MiB total bytes, 16 MiB UTF-8 text, and 4096 file URIs. |
| Platforms | Supported on Windows, macOS, Wayland, `Goo.Android`, and `Goo.Wasm` (`BrowserWindowHost`). |


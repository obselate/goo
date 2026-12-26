# Android integration

## Android starter

```sh
dotnet new install Goo.Templates
dotnet new goo-android --name HelloGoo --application-id com.example.hellogoo
dotnet build HelloGoo/HelloGoo.gsproj -c Release
```

- Requires the .NET Android workload, its supported Android SDK and JDK.
- Defaults to `net11.0-android` (`--framework net10.0` selects `.NET 10`). Includes an Activity, a shared G# library, Vulkan manifest rules and ARM64/x64 RIDs.
- Use `--goo-version` to select the matching Goo and Goo.Android release.
- Set `AndroidSdkDirectory` and `JavaSdkDirectory` if tool discovery fails.

[Documentation overview](README.md).

## Shared application

Put application Cells and a Window factory in a shared `net10.0` or `net11.0` G# library.
Desktop calls `Application.Run(window)`. Android returns the same Window from
`GooActivity.CreateWindow()`:

```csharp
using Android.App;
using Android.Content.PM;
using Goo.Android;

[Activity(MainLauncher = true, Exported = true,
    LaunchMode = LaunchMode.SingleTop,
    ConfigurationChanges = GooActivity.HandledConfigChanges)]
public sealed class MainActivity : GooActivity
{
    protected override Goo.Window CreateWindow() => MyApplication.CreateWindow();
}
```

Reference `Goo.Android` from a `net10.0-android` or `net11.0-android` app. Set
`SupportedOSPlatformVersion` to `33`. Both hosts share the same control tree,
editor, renderer and assets.

## Activation

```csharp
private static bool subscribed;

protected override Goo.Window CreateWindow()
{
    if (!subscribed)
    {
        Goo.Application.Activated += activation =>
            Android.Util.Log.Info("Goo", activation.Kind.ToString());
        subscribed = true;
    }
    return MyApplication.CreateWindow();
}
```

| Android input | Goo activation | Data |
| --- | --- | --- |
| `Goo.Android.Notification` action | `Notification` | `Goo.NotificationId`, `Goo.ActionId`, `Goo.Payload` extras |
| Launcher | `Launch` | None |
| Data URI other than `content:` or `file:` | `OpenUri` | `Target` |
| `content:`, `file:`, or ClipData URIs | `OpenDocuments` | `Documents`, in source order |

- Register once before `CreateWindow()` returns.
- Cold launch and `OnNewIntent` use the same UI-thread event.
- `IsInitial` marks the first process launch. Activity recreation does not replay the old Intent.
- Override `OnNewIntent` only if needed and call `base.OnNewIntent(intent)`.
- The starter uses SingleTop. Add your app's URI filters and MIME types to its manifest.
- Open document URIs with `ContentResolver`, not file paths.
- Android owns URI grants. Use `TakePersistableUriPermission` only when the sender offers it.
- Copy data before a temporary URI grant expires.

## Device requirements

- Android 13 / API 33 or newer.
- Goo draws with Vulkan 1.3 when the device has Goo's required Vulkan features and an identity presentation
  transform. Android API level alone does not establish GPU support.
- Other devices use the built-in CPU renderer, which draws everything except custom shaders. Check
  `window.SupportsShaders`. It is slowest on 32-bit ARM, where .NET has no SIMD.
- `Application.Renderer` picks a renderer. With `RendererPreference.Gpu`, Goo fails on a device without usable Vulkan.
- ARM64 phones and tablets use `android-arm64`. x64 emulators use `android-x64`.
- Many Android TV devices run a 32-bit system. Add `android-arm` to `RuntimeIdentifiers` to support them. The starter leaves it out because each ABI adds a full copy of the runtime to an APK. App bundles deliver only the matching ABI.
- An emulator without Vulkan 1.3 uses the CPU renderer. Query its actual device support with
  `adb shell cmd gpu vkjson`.
- Declare Vulkan as optional in the app manifest. With `android:required="true"`, Google Play hides the app from devices without Vulkan 1.3:

```xml
<uses-feature android:name="android.hardware.vulkan.version"
              android:version="0x00403000" android:required="false" />
<uses-feature android:name="android.hardware.vulkan.level"
              android:version="1" android:required="false" />
```

Set `android:enableOnBackInvokedCallback="true"` on `<application>` so predictive back works on Android 13 and 14 as well as Android 15+.

The API requirement follows the [Android Vulkan support table](https://developer.android.com/games/develop/vulkan/native-engine-support).
Native payloads support [16 KB page alignment](https://developer.android.com/guide/practices/page-sizes).

## View and lifecycle ownership

`GooActivity` owns a `GooView` and forwards pause, resume, and destruction.
`GooActivity` hosts the `SurfaceView` edge-to-edge and forwards system bar, display cutout,
and keyboard insets into `Window.SafeAreaInsets` and `Window.KeyboardInsets`. Apply those
insets inside your Goo layout so interactive content stays clear of system bars, cutouts,
and the software keyboard. If the keyboard still covers the focused text field, `GooView`
scrolls it into view, then pans itself by any remaining overlap. System bar icons turn
dark or light to contrast with the window background.

In a native activity, construct `new GooView(context, window)` on the Android
main thread. Add it to the native layout and call `Pause()`, `Resume()`, and
`Dispose()` from the matching activity callbacks. Size it inside safe and keyboard
insets. Do not call `Application.Run(window)` or attach the Window to another view.

Surface replacement keeps the Window and mounted Cells. Activity destruction
closes the Window. Store process-recreation data in app state.

### Activity state restoration

```csharp
private string draft = "";

private sealed class DraftCell(string initial, Action<string> onChanged) : Goo.Cell
{
    private string text = initial;

    protected override Goo.Blob Build() => new Goo.TextEntry
    {
        Value = text,
        OnChange = value =>
        {
            text = value;
            onChanged(value);
            Rebuild();
        },
    };
}

protected override Goo.Window CreateWindow()
{
    draft = SavedInstanceState?.GetString("draft") ?? "";
    return new Goo.Window
    {
        Root = new DraftCell(draft, value => draft = value),
    };
}

protected override void OnSaveInstanceState(Android.OS.Bundle outState)
{
    outState.PutString("draft", draft);
    base.OnSaveInstanceState(outState);
}
```

- `SavedInstanceState` holds Android's Bundle during `CreateWindow()`. It is null on a fresh launch.
- The app owns keys, serialization, versioning, and state restoration.
- Call base from `OnSaveInstanceState`. Goo does not serialize Cells or native resources.
- Store large or durable data outside the Bundle.
- Handled orientation and size changes keep the current tree.

### Frame scheduling

Choreographer schedules only on frame demand or the next animation/timer deadline.
Pause cancels frames and transient input. Resume resets the clock.
Use `HasFrameDemand` and `FrameDemandChanged` on the Android UI thread for host
frame-rate policy. The event reports demand changes, not each frame.

GooView requests the display's highest refresh rate while it animates and releases the
request after one idle second. It reports frame work to Android performance hints and
releases font and text caches when Android trims memory.

## Documents and URI streams

```csharp
var picked = await window.ShowFileDialogAsync(Goo.FileDialogKind.OpenFile);
if (picked.Count == 0) return;
await using var stream = await picked[0].OpenReadAsync();
```

Call `window.ShowFileDialogAsync` on the UI thread to launch the Android Storage Access Framework picker. Returned `PickedFile` items keep `content://` URIs in `PickedFile.Uri` rather than filesystem paths.

| Operation | Contract |
| --- | --- |
| Open | `FileDialogFilter` extension patterns such as `png;jpg`, mapped to MIME types, and optional `Multiple` selection through `FileDialogOptions`. Returns an empty list when cancelled or unavailable. |
| Save | Creates one new document using `SuggestedName` and the MIME type of its filter. It is not an overwrite dialog. |
| Folder | Returns one tree URI in `PickedFile.Uri`. Filters throw. |
| Streams | `PickedFile.OpenReadAsync` and `OpenWriteAsync` open off the UI thread and return a non-null `Stream`. The caller owns each stream. Writes replace and truncate contents, and I/O or permission failures propagate as .NET exceptions. |
| Lifetime | Pause and surface loss keep the picker open. Cancelling the token closes the picker and returns an empty list. Activity destruction ends the request. A replacement Activity does not restore an old task. |

## Input and keyboard policy

Touch IDs, mouse wheel, physical keys, focus, clipboard, UTF-16 selection,
composition, and semantic editor commands use shared Goo input. Stale IME
connections cannot edit a different focused field. Password fields suppress
surrounding and extracted text returned to the IME.

Each motion sample updates all contact positions before gesture recognition.
GooView replays the samples Android batches into one move event in order, so an
accepted gesture receives one coherent update per sample.

```gsharp
TextEntry{
    InputOptions: TextInputOptions{
        Purpose: InputPurpose.Email,
        EnterAction: EnterAction.Next,
        AutofillHints: []string{"emailAddress"},
    },
}
```

- Works with `TextEntry.InputOptions` and `TextEditor.InputOptions`.
- Android maps hints to `EditorInfo` and focused-field autofill.
- Autofill replaces the focused value. This is not a multi-field autofill form.
- Hints do not validate input.
- Without options, entries request Done and multiline editors request None.
- `InputPurpose.Password` masks TextEntry like `Password: true`. Use TextEntry for protected values. A TextEditor throws for it.
- Desktop ignores other keyboard and autofill hints.

`GooView.DismissKeyboardOnSubmit` defaults to `true`. IME Done sends Submit and
hides the keyboard. Set it to `false` to keep the keyboard open after Submit.
Focus changes and lifecycle handling still control text input. Next and Previous
move focus.

Long-pressing text in the focused editor selects a word and shows selection handles
with the system Cut, Copy, Paste, and Select all toolbar. Passwords offer only Paste
and Select all. Long presses, handle drags, and scroll edges give haptic feedback.

Android owns physical key repeat timing. GooView dispatches each native key-down
with `KeyEvent.Repeat` set from `RepeatCount > 0` and disables Goo's software repeat
timer so a missing key-up cannot leave repeat stuck. Unhandled keys (including system
and volume keys) pass through to Android on both key-down and key-up. Unmapped keys
still deliver `Key.Unknown` with `KeyEvent.PlatformCode` set to the native Android
`Keycode`. TV remote OK (`DpadCenter`) maps to `Key.Select`, gamepad buttons map to
`Key.GamepadA` through `Key.GamepadThumbRight`, gamepad D-pad hats
(`Axis.HatX`/`Axis.HatY`) map to arrow keys that repeat while held, and mouse side buttons map to
`PointerButton.Back` and `PointerButton.Forward`. Set
`window.Input.DirectionalFocus = true` (or `Element.FocusNavigation` on a subtree) to
move focus spatially with remote and gamepad D-pad arrows. Each key-down commits
printable characters unless Ctrl or Alt is pressed.

### Back and Forward navigation

Register app navigation handlers with `Window.RegisterNavigation(new NavigationHandler { ... })`.
Open popups and dismissible portals take precedence over registered Back handlers.
`GooView` registers its Android `OnBackInvokedCallback` (and API 34+ `OnBackAnimationCallback`
progress/cancel callbacks) only while `Window.CanNavigateBack` is true, preserving the
system predictive back-to-home animation at root pages. Legacy `Keycode.Back`, gamepad
`ButtonB`, and unhandled desktop `PointerButton.Back` / `Alt+Left` (macOS `Cmd+[`) use
the same navigation stack.

## Accessibility

```gsharp
TextEntry{ Accessibility: Accessibility{ Name: "Name" } }
```

- `GooView` exposes Goo semantics as Android virtual accessibility nodes.
- The bridge runs when an Android accessibility service is active.
- Give custom controls a role, name, state and supported actions through `Accessibility`.
- Text, password masks, selection and editing use the shared Goo action path.
- `GooView` owns the window's accessibility bridge via `Goo.Embedding.AccessibilityHost`. Do not attach a separate adapter before construction.
- Enable TalkBack in Android settings. No app permission or extra package is needed.
- Reading focus does not take keyboard focus or open the keyboard.
- Touch exploration uses Goo stacking, transforms and clipping.
- Surface replacement keeps virtual IDs and clears reading focus.
- The virtual subtree is available after the replacement presentation updates.
- Text, selection, scroll and state changes send events for the changed nodes.
- Root, native geometry and Surface changes refresh the host subtree.
- `Accessibility.Live` sets polite or assertive live-region behavior.
- Atomic regions send their full current text. Resume does not replay old announcements.

Before release, record the Android and TalkBack versions and check:

| Check | Expected result |
| --- | --- |
| Explore by touch and swipe | Correct control name, role, state and order. No canvas stop. |
| Double-tap controls | One action. Text entry opens the keyboard. |
| Read and select mixed-direction text | Whole characters and correct selection. |
| Edit a password | No document text in speech. |
| Change a live region | Correct polite or assertive speech. Atomic regions read the whole update. |
| Scroll, rotate, background and resume | Correct bounds. No stale focus or repeated live update. |
| Disable or remove controls, then replace the Surface | No stale nodes or focus. Navigation, editing, and activation still work. |

## Native popup surfaces

```gsharp
let popup = PopupWindow(window, TooltipCell{}, PopupKind.Tooltip)
let opened = popup.Open(anchor.BorderBox, maximum: LayoutSize(240, 120))
```

- Uses Android `PopupWindow` with a separate GooView and surface.
- Keep the `PopupWindow` in a field while it is open. Disposing it dismisses the popup.
- A menu receives focus and dismisses on Back or outside input. A tooltip receives no input.
- Coordinates use owner-content layout units. Size follows the owner's UiScale and display density.
- Omit `size` to measure the root once, within `maximum` and the visible display area. `UpdatePlacement` can measure it again.
- A measured root percentage uses the smaller of `maximum` and the visible display area as its basis. The popup takes the resolved size, so 50% uses half that basis and 100% fills it.
- The native window may extend beyond its owner view. Android clips it to the app's display bounds.
- Pause, surface loss, view detach and owner disposal dismiss the popup chain.
- `Open` returns `false` when the owner view is unavailable or native popup creation fails.
- Portal and widgets Menu keep their in-window behavior.

## Transparent surfaces

Set `Window.Backdrop = WindowBackdrop.Transparent` before constructing GooView. It places a translucent
SurfaceView above native views, which show through transparent pixels.

Vulkan prefers premultiplied composite alpha. Android also allows inherited alpha
when exposed, because GooView configures premultiplied transparency.
Other embedded hosts (`Goo.Embedding.EmbeddedWindowHost`) default `AllowInheritedCompositeAlpha()`
to false. Override it only for the same compositor contract. Swapchain creation
fails without premultiplied or explicitly permitted inherited alpha.

## Assets and native payloads

Use `FontSource` and premultiplied RGBA `ImageSource`. Shared libraries can embed
font bytes with `EmbeddedResource` and register them on either platform.
The Android system font matcher resolves `sans-serif`, `serif`, `monospace`, and
fallback glyphs. Other family names match installed system font files.
Goo.dll embeds Vulkan shaders, including in APKs. No extraction directory is needed.

`Goo.Android` ships 16 KB page-aligned HarfBuzz and hb-gpu native libraries for
`arm64-v8a`, `armeabi-v7a`, and `x86_64` (`Goo` omits Android native payloads to avoid duplicates).
The renderer adds no SDL, Skia, OpenGL, FreeType, or C++ runtime payload.

## Notifications

Configure notifications on the UI thread with `Application.ConfigureNotifications(NotificationOptions)` supplying `ChannelId`, `ChannelName`, and a drawable `SmallIconResource`, then call `Application.RequestNotificationPermissionAsync()`, `Application.ShowNotificationAsync(Notification)`, and `Application.RemoveNotificationAsync(id)`. `Goo.Android` supplies `POST_NOTIFICATIONS`.

- Request permission from an explicit user action. `ShowNotificationAsync` never requests it.
- Android controls channel importance and notification settings.
- Default clicks target the concrete `GooActivity` and use `Application.Activated`.
- See [notifications](https://github.com/obselate/goo/blob/main/docs/desktop-integration.md#notifications).

## DevTools and MCP

Attach diagnostics in Debug builds inside `CreateWindow()` before returning the window:

```csharp
protected override Goo.Window CreateWindow()
{
    var window = MyApplication.CreateWindow();
#if DEBUG
    Goo.DevTools.Attach(window, allowInput: true);
#endif
    return window;
}
```

- On Android, `DevTools.Attach(window)` enables read-only inspection and capture on an abstract Unix socket (`@goo-devtools-<pid>-<seq>`) and cleans up when the window closes. Pass `allowInput: true` only in Debug builds.
- The Android listener verifies peer credentials via `SO_PEERCRED` and accepts connections only from `adbd` (`shell` UID 2000), `root`, or the app's own UID.
- When the local `adb` server is running (`127.0.0.1:5037` or `ANDROID_ADB_SERVER_PORT`), `goo list`, `goo snapshot`, `goo capture`, `goo input`, `goo inspector`, and the Goo MCP tools (`goo_list`, `goo_snapshot`, `goo_capture`, `goo_input`, `goo_capabilities`, `goo_inspect`, `goo_style_override`, `goo_style_reset`) discover listening Android Goo apps automatically and tunnel over `adb://<serial>/goo-devtools-<pid>-<seq>` without opening host TCP ports or spawning `adb`.
- Set `GOO_NO_ADB=1` to disable automatic `adb` discovery.
- To connect through a manual `adb forward` instead, forward the socket and pass `--pipe` (or the MCP `pipe` argument):

```sh
adb forward tcp:9229 localabstract:goo-devtools-<pid>-1
goo snapshot --pipe tcp://127.0.0.1:9229
```

TCP endpoints are restricted to loopback hosts (`127.0.0.1`, `localhost`, `::1`).

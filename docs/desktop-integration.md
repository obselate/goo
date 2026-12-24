# Desktop integration

## Single instance and activation

```gsharp
import Goo
import System

func Main() {
    Application.Configure("Example", "1.0", "org.example.App")
    Application.Activated += request -> {
        Console.WriteLine(String.Join(" | ", request.Arguments))
    }
    let arguments = Environment.GetCommandLineArgs()
    guard let lease = Application.AcquireSingleInstance(arguments[1..]) else {
        // Another primary instance accepted the forwarded request (or acquisition was unavailable).
        return
    }
    using let guardLease = lease
    let window = Window{Size: LayoutSize(320, 200), Root: AppCell{}}
    Application.Run(window)
}
```

Reference `Goo`. Configure identity and acquire on the UI thread before opening a window. `Application.AcquireSingleInstance(arguments, timeout: TimeSpan?)` parses the startup arguments, starts activation delivery, and returns a `SingleInstanceGuard?`. Keep the guard until shutdown; a `nil` return means another instance received the forwarded arguments, or acquisition was unavailable. The default timeout is 3 seconds.

- Acquisition is scoped to the current user and session. Linux uses the private `XDG_RUNTIME_DIR`.
- Forwarding preserves argument boundaries, empty strings, Unicode and the sender's working directory. It does not change the receiver's current directory.
- A forwarded Launch becomes Arguments with `IsInitial == false`.
- Closing the last window and tray icons ends `Run`.
- See `Application` XML docs for single-instance request limits and outcomes. Android uses [Activity activation](android.md#activation), not desktop single-instance acquisition.

## File associations

Pass command-line arguments without the executable name to `Application.AcquireSingleInstance`. The installer owns the association commands:

| Arguments | Request |
| --- | --- |
| `--goo-open-uri URI` | URI activation. |
| `--goo-open-documents URI...` | Document batch. |
| `--goo-notification URI` | Notification activation. |

The OS can normalize URI text. Route with URI fields, not byte-for-byte input comparisons. The app owns document access and window selection.

### Windows

Quote the executable and each substituted argument. Do not use a command shell. Keep default-handler choices under OS control.

| Per-user registry key under `HKCU\Software\Classes` | Value |
| --- | --- |
| `example` | Default `URL:Example`, plus an empty `URL Protocol` string. |
| `example\shell\open\command` | `"C:\Program Files\Example\Example.exe" --goo-open-uri "%1"` |
| `.example` | Default `Example.Document`. |
| `Example.Document\shell\open\command` | `"C:\Program Files\Example\Example.exe" --goo-open-documents "%1"` |

### macOS

- Declare schemes in `CFBundleURLTypes`.
- Declare document types and UTIs in `CFBundleDocumentTypes` and `UTExportedTypeDeclarations`.
- Use the stable application ID as `CFBundleIdentifier`.
- LaunchServices delivers cold launches and document batches through `Application.Activated`. Do not parse a second copy from CLI arguments.

### Linux Wayland

Install `org.example.App.desktop`:

```ini
[Desktop Entry]
Type=Application
Name=Example
Exec=/opt/example/Example --goo-open-documents %U
Icon=org.example.App
MimeType=application/x-example-document;
Terminal=false
```

Install a separate hidden scheme handler, `org.example.App.Links.desktop`:

```ini
[Desktop Entry]
Type=Application
Name=Example links
Exec=/opt/example/Example --goo-open-uri %u
Icon=org.example.App
MimeType=x-scheme-handler/example;
NoDisplay=true
Terminal=false
```

Both commands use the same application ID for single-instance acquisition. Install MIME definitions and refresh the desktop and MIME databases. Use OS settings for the user's default handler.

Forwarding preserves the launcher's activation token. Call `RequestActivation` on the selected window from the activation handler. The compositor decides whether to grant focus.

## Native dialogs

```gsharp
let choice = await window.ShowMessageBoxAsync(MessageBoxOptions{
    Title: "Save changes?",
    Message: "Save this document before closing?",
    Buttons: []MessageBoxButton{
        MessageBoxButton(1, "Save", isDefault: true),
        MessageBoxButton(2, "Discard", isCancel: true),
    },
})
if let buttonId = choice {
    SaveOrDiscard(buttonId)
}
```

Call `window.ShowMessageBoxAsync` and `window.ShowFileDialogAsync` from the open owner's UI thread. Options are copied before launch. `ShowMessageBoxAsync` returns `int32?` (the clicked `MessageBoxButton.Id`, or `nil` when dismissed or unavailable). `ShowFileDialogAsync` returns `IReadOnlyList[PickedFile]` (empty when cancelled or unavailable). On Windows in C#, mark `Main` with `[STAThread]` for native file choosers.

| Platform | Behavior |
| --- | --- |
| Windows and macOS | Owned native dialog. |
| Wayland | File dialogs use the XDG FileChooser portal. Message boxes are unsupported and return `nil`. |
| Android | Owned `AlertDialog` and SAF document picker through `Goo.Android`. Message boxes return `nil` for more than three buttons or any `isDefault` or `isCancel` button. |

## Native menus

Assign `window.MenuBar` (`IReadOnlyList[MenuItem]`) and subscribe to `window.MenuActivated` (`Action[string]`) on the open window's UI thread. Republish the menu list whenever enabled or checked state changes:

```gsharp
private func PublishMenu() {
    window.MenuBar = []MenuItem{
        MenuItem.Submenu("file", "File",
            MenuItem("save", "Save", MenuShortcut.Primary("S"), enabled: model.CanSave)
        ),
    }
}

private func Save() {
    if !model.CanSave { return }
    let document = model.BeginSave()
    PublishMenu()
    go SaveDocument(document, Lifetime)
}

private func SaveDocument(document DocumentSnapshot, token CancellationToken) {
    try {
        await storage.SaveAsync(document, token)
        Post(() -> {
            model.CompleteSave(document)
            PublishMenu()
        })
    } catch (error OperationCanceledException) {
    } catch (error Exception) {
        let message = error.Message
        Post(() -> {
            model.FailSave(message)
            PublishMenu()
        })
    }
}
```

- Subscribe once with `window.MenuActivated += id -> { if id == "save" { Save() } }`.
- For context menus, await `window.ShowContextMenuAsync(point, items) -> Task[string?]` (returns the activated `MenuItem.Id`, or `nil`).
- `Lifetime` cancels at Cell unmount or window close. `Post` drops results after unmount and applies Goo's auto-rebuild rule.
- Call `PublishMenu()` after edits or any other change to `model.CanSave`. Goo has no `Command` type.
- Publish a complete snapshot with unique IDs and shortcuts (`MenuItem.CreateSeparator()` creates a separator).
- Context points use owner-content layout units.

| Platform | Bar | Context |
| --- | --- | --- |
| macOS | Global bar selected by the key Goo window | NSMenu |
| Windows | Per-window HMENU | TrackPopupMenuEx |
| Wayland | Not shown. Shortcuts still work. | Unsupported |
| Android | Unsupported | ContextMenu through GooActivity |

macOS preserves the application and system menus. `MenuShortcut.Primary(...)` maps to Command on macOS and Ctrl on Windows/Linux.

## Tray icons

```gsharp
let iconImage = ImageSource(1, 1, []uint8{255, 255, 255, 255})
if let icon = Application.TryOpenTrayIcon(
    "org.example.App",
    TrayOptions(
        iconImage,
        "Example",
        []MenuItem{MenuItem("open", "Open")}
    )
) {
    icon.CommandActivated += id -> { window.RequestActivation() }
}
```

Keep the icon alive and dispose it to unregister. `Application.CanOpenTrayIcon` reports whether the platform supports tray icons and `icon.Status` (`TrayStatus`: `Registered`, `NoHost`, `Unsupported`, `Closed`, `Failed`) reports live registration state.

| Platform or status | Meaning |
| --- | --- |
| Windows | `Shell_NotifyIcon`. |
| macOS | `NSStatusItem`. |
| Linux | StatusNotifierItem and DBusMenu on session D-Bus. GNOME needs an SNI extension. |
| `Registered` | The host accepted registration. Visibility is not guaranteed. |
| `NoHost` | A live icon may register when a host appears. |
| Android and browser | `TryOpenTrayIcon` returns `nil`. |

Keep an Open command in the menu. Some hosts consume primary activation. See `TrayIcon` XML docs for updates and events.

## Taskbar progress and attention

```gsharp
async func ExportAsync(window Window) Task {
    for i in 1 ... 101 {
        await Task.Delay(20)
        window.SetTaskbarProgress(float64(i) / 100.0)
    }
    window.SetTaskbarProgress(nil)
    window.RequestAttention()
}
```

Pass `nil` to remove the progress (`null` in C#, `Nothing` in Visual Basic, `Nullable()` in F#, and `$null` in PowerShell). Pass a `TaskbarProgressState` after the value to show it as `Paused`, `Error`, or `Indeterminate`.

`RequestAttention` lasts until the window gets focus. Both methods return `false` when the platform cannot do it, and an owned window uses its owner's taskbar button.

| Platform | Progress | Attention |
| --- | --- | --- |
| Windows | All states | Flashes the taskbar button |
| Linux | One look for all states, on desktops that support Unity launcher entries. Needs the installed `.desktop` file. | The desktop decides |
| macOS | Not supported | Bounces the Dock icon |
| Android and browser | Not supported | Not supported |

A window hidden to the tray has no taskbar button. Show progress in the tray tooltip with `icon.Update(TrayOptions(iconImage, "Exporting: 42%", menu))`, and [send a notification](#notifications) when the work is done. `Update` replaces the menu, so pass it each time.

## Notifications

```gsharp
Application.ConfigureNotifications(NotificationOptions{ActivationScheme: "example-notification"})
```

Configure the installed application ID and subscribe to `Application.Activated` first. Request permission from an explicit user action before showing notifications:

```gsharp
async func SendAsync() Task[bool] {
    if !await Application.RequestNotificationPermissionAsync() {
        return false
    }
    return await Application.ShowNotificationAsync(Notification{
        Id: "download-42",
        Title: "Download complete",
        Body: "The report is ready.",
        Payload: "report-42",
    })
}
```

Reusing an ID replaces that app notification. `Application.RemoveNotificationAsync(id)` removes it where the OS permits. `Application.CanShowNotifications` reports whether the platform supports notifications, not whether they are configured or permitted.

Clicks use `Application.Activated` with `Kind == ApplicationActivationKind.Notification`. Read `NotificationId`, `ActionId` and `Payload`. Default clicks have an empty `ActionId`. Validate payloads before use.

- Windows needs a Start-menu shortcut with the configured AUMID, a stub toast-activator CLSID and a private protocol registered with `--goo-notification`. No COM activator server is required.
- The private URI is `example-notification://goo-notification/activate?id=...&action=...&data=...`. Escape each field as URI data. All fields are required and may be empty. Use the [association route](#file-associations), not `--goo-open-uri`.
- macOS needs a signed app bundle with a matching `CFBundleIdentifier`. Goo owns `UNUserNotificationCenter.delegate` and does not replace an existing delegate.
- Linux needs a session D-Bus notification daemon. On Wayland, call `RequestActivation` in the activation handler to use its token.
- See [Android notifications](android.md#notifications) for Android setup.

## Saved window placement

```gsharp
func RunSaved(saved WindowPlacement) {
    let window = Window{InitiallyVisible: false, Root: AppCell{}}.Open()
    if !window.RestorePlacement(saved) {
        window.Close()
        return
    }
    window.Show()
    Application.Run(window)
}
```

Call `window.CapturePlacement() -> WindowPlacement?` on the open window's UI thread before closing. The app owns serialization and the settings file. Use generated serializer metadata for NativeAOT. `RestorePlacement` selects a current display, clamps normal geometry to its usable bounds, and returns `bool`. See the [window guide](guides/window.md) for Wayland position and activation limits.

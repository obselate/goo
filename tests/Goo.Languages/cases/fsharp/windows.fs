module Windows

// A Page that uses itself while it builds is a recursive value.
#nowarn "40"

open System
open System.Collections.Generic
open System.Threading
open System.Threading.Tasks
open Goo
open Goo.Embedding
open type Kit

// A window with its own clipboard, cursor and file dialog.
type Platform() =
    inherit EmbeddedWindowHost()
    member val Clip: TransferData = null with get, set
    member val ClipText: string = null with get, set
    member val Log = List<string>()
    member val Shown = Cursor.Default with get, set
    member val Broken = false with get, set

    member this.Pump() =
        for _ in 1..3 do this.RenderFrame(TimeSpan.FromSeconds(1.0 / 60.0))

    member this.Finish(task: Task<'T>) =
        SpinWait.SpinUntil((fun () -> this.Pump(); task.IsCompleted), 5000) |> ignore
        task.Result

    override _.RequestFrame() = ()
    override this.SetCursor value = this.Shown <- value
    override this.StartTextInput() = this.Log.Add "start"; true
    override this.StopTextInput() = this.Log.Add "stop"
    override _.CanPickFiles = true

    override this.ShowFileDialogAsync(kind, options, _) =
        this.Log.Add $"{kind}:{options.Title}"
        Task.FromResult<IReadOnlyList<PickedFile>> [||]

    override this.ReadClipboardTextAsync _ = Task.FromResult this.ClipText

    override this.WriteClipboardTextAsync(value, _) =
        if not this.Broken then this.ClipText <- value
        Task.FromResult(not this.Broken)

    override this.GetClipboardFormatsAsync _ =
        let formats = if isNull this.Clip then [||] else [| for part in this.Clip.Representations -> part.ContentType |]
        Task.FromResult<IReadOnlyList<string>> formats

    override this.ReadClipboardAsync(_, _) = Task.FromResult this.Clip

    override this.WriteClipboardAsync(data, _, _) =
        this.Clip <- data
        Task.FromResult true

let openWindow (build: unit -> Blob) =
    let window = Window(Size = LayoutSize(400, 300), Root = Page build)
    let host = new Platform()
    window.Attach host |> ignore
    host.Resize(400, 300, 400, 300)
    host.SetFocused true
    host.Pump()
    host

let cases : (string * (unit -> string)) list = [
    "window-size-and-scale", fun () ->
        let host = ShowCell(Page(), 200, 100, 2)
        let window = host.Window
        let before = Join(N window.Size.Width, N window.Size.Height, window.PixelScale, window.Metrics.FramebufferWidth)
        window.UiScale <- 2
        host.RenderFrame()
        let after = Join(N window.Size.Width, window.PixelScale, window.Metrics.UiScale)
        window.UiScale <- 99
        host.RenderFrame()
        Join(before, "|", after, "|", window.UiScale)
    "window-events", fun () ->
        let log = List<string>()
        let host = ShowCell(Page())
        let window = host.Window
        window.add_MetricsChanged(fun metrics -> log.Add $"metrics:{metrics.FramebufferWidth}")
        window.add_FocusChanged(fun focused -> log.Add $"focus:{focused}")
        window.add_PreferencesChanged(fun preferences -> log.Add $"dark:{preferences.Theme = Nullable SystemTheme.Dark}")
        host.Resize(100, 100, 100, 100)
        host.RenderFrame()
        host.SetFocused false
        host.RenderFrame()
        host.UpdatePreferences(PlatformPreferences(Theme = SystemTheme.Dark))
        host.RenderFrame()
        Join(String.Join(" ", log), window.Preferences.Theme)
    "window-event-rebuilds", fun () ->
        let page = Page()
        page.OnMounted <- fun () -> page.Window.add_FocusChanged(fun _ -> ())
        let host = ShowCell page
        host.RenderFrame()
        let before = page.Builds
        host.SetFocused false
        host.RenderFrame()
        $"{page.Builds - before}"
    "window-close", fun () ->
        let log = List<string>()
        let host = ShowCell(Page(OnUnmounting = (fun () -> log.Add "unmounting")))
        let window = host.Window
        let closed = window.Closed
        let stay = ref true
        window.add_Closing(fun e ->
            log.Add "asked"
            e.Cancel <- stay.Value)
        window.RequestClose()
        host.RenderFrame()
        let isOpen = window.IsOpen
        stay.Value <- false
        window.RequestClose()
        host.RenderFrame()
        Join(isOpen, window.IsOpen, closed.IsCancellationRequested, String.Join(" ", log))
    "window-insets", fun () ->
        let rec page: Page = Page(fun () -> Text(Join(N page.Window.SafeAreaInsets.Top.Magnitude, N page.Window.KeyboardInsets.Bottom.Magnitude)))
        let host = ShowCell page
        host.UpdateSafeAreaInsets(Edges(20.0, 0.0, 0.0, 0.0))
        host.UpdateKeyboardInsets(Edges(0.0, 0.0, 100.0, 0.0))
        host.RenderFrame()
        Shown host
    "window-text-size", fun () ->
        let host = Show(fun () -> Container())
        host.UpdatePreferences(PlatformPreferences(TextScaleFactor = 1.5, PreferredLocales = [| "en" |], AccentColor = Color.White))
        host.RenderFrame()
        let now = host.Window.Preferences
        Join(now.TextScaleFactor, now.PreferredLocales[0], (now.AccentColor = Nullable Color.White), not now.ReducedMotion.HasValue)
    "window-values", fun () ->
        let window = Window(Title = "Title", MinSize = LayoutSize(100, 50), Resizable = false, Size = LayoutSize(300, 200))
        Join(window.Title, N window.MinSize.Width, window.Resizable, window.IsOpen, N window.Size.Height, window.Decorated, window.State, window.ThemeMode,
            Error(fun () -> window.UiScale <- nan), Error(fun () -> window.Size <- LayoutSize(-1, 1)))
    "window-callbacks-from-a-thread", fun () ->
        let host = ShowCell(Page())
        let error = ref ""
        let thread = Thread(fun () -> error.Value <- Error(fun () -> host.Window.UiScale <- 2))
        thread.Start()
        thread.Join()
        error.Value
    "clipboard-text", fun () ->
        use host = openWindow (fun () -> Container())
        let clipboard = host.Window.Clipboard
        Join(host.Finish(clipboard.WriteTextAsync "copied"), host.ClipText, host.Finish(clipboard.ReadTextAsync()))
    "clipboard-data", fun () ->
        use host = openWindow (fun () -> Container())
        let clipboard = host.Window.Clipboard
        let data = TransferData([| TransferRepresentation("text/custom", [| 1uy; 2uy |]) |], [||])
        let written = host.Finish(clipboard.WriteAsync data)
        let read = host.Finish(clipboard.ReadAsync [| "text/custom" |])
        Join(written, host.Finish(clipboard.GetFormatsAsync())[0], read.Representations[0].Bytes.Length)
    "clipboard-and-a-field", fun () ->
        let last = ref ""
        use host = openWindow (fun () -> TextEntry(AutoFocus = true, DefaultValue = "one", OnChange = (fun value -> last.Value <- value)))
        let press key =
            host.Input.KeyPress(key, KeyModifiers.Primary)
            host.Input.KeyRelease key
            host.Pump()
        press Key.A
        press Key.C
        let copied = host.ClipText
        press Key.X
        let cut = last.Value
        press Key.V
        press Key.V
        Join(copied, $"[{cut}]", last.Value)
    "clipboard-that-fails", fun () ->
        let editor = new TextEditorController("one")
        use host = openWindow (fun () -> TextEditor(editor, AutoFocus = true, Height = 50))
        editor.Execute(TextCommand TextCommandKind.SelectAll) |> ignore
        host.Broken <- true
        editor.Execute(TextCommand TextCommandKind.Cut) |> ignore
        host.Pump()
        let kept = editor.Document.GetText()
        host.Broken <- false
        editor.Execute(TextCommand TextCommandKind.Cut) |> ignore
        host.Pump()
        Join(kept, $"[{editor.Document.GetText()}]", host.ClipText)
    "cursor", fun () ->
        use host = openWindow (fun () -> Column(Container(Width = 50, Height = 50, Cursor = Cursor.Wait), Container(Container(Width = 50, Height = 50), Cursor = Cursor.Text)))
        let at y =
            host.Input.PointerMove(1, PointerDevice.Mouse, 10, y, KeyModifiers.None, 0f)
            host.Pump()
            host.Shown
        Join(at 10, at 70, at 200)
    "text-input-of-the-system", fun () ->
        let field = ElementHandle()
        use host = openWindow (fun () -> TextEntry(Handle = field))
        field.Focus() |> ignore
        host.Pump()
        host.Window.Input.ClearFocus()
        host.Pump()
        String.Join(" ", host.Log)
    "file-dialog", fun () ->
        use host = openWindow (fun () -> Container())
        Join(host.Window.CanPickFiles, host.Finish(host.Window.ShowFileDialogAsync(FileDialogKind.SaveFile, FileDialogOptions(Title = "Save"))).Count, String.Join(" ", host.Log))
    "suspend-and-resume", fun () ->
        use host = openWindow (fun () -> Text "a")
        host.Suspend()
        let suspended = host.IsSuspended
        host.Resume()
        host.Pump()
        Join(suspended, host.IsSuspended, host.IsPresentationAttached)
    "next-frame", fun () ->
        let page = Page()
        let host = ShowCell page
        Frames(host, 5)
        page.Once(10000, fun () -> ()) |> ignore
        let timer = host.NextFrameDelay.Value.TotalSeconds
        page.Redraw()
        Join(timer > 5.0 && timer <= 10.0, (host.NextFrameDelay = Nullable TimeSpan.Zero))
    "popup-window", fun () ->
        let host = ShowCell(Page())
        let popup = new PopupWindow(host.Window, Page())
        Join(popup.IsOpen, popup.Open(ElementRect()), Error popup.Close)
    "host-is-disposed", fun () ->
        let host = ShowCell(Page())
        let window = host.Window
        host.Dispose()
        host.Dispose()
        Join(window.IsOpen, Error(fun () -> host.RenderFrame()))
    "click-by-role", fun () ->
        let clicks = ref 0
        let add count () = clicks.Value <- clicks.Value + count
        let host = Show(fun () -> Row(Button(add 1, Text "a"), Button(add 10, Text "b")))
        host.Click(AccessibilityRole.Button, "b")
        Join(clicks.Value, Error(fun () -> host.Click AccessibilityRole.Button), Error(fun () -> host.Click(AccessibilityRole.Button, "c")))
]

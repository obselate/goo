package GooCases

import Goo
import Goo.Embedding
import System
import System.Collections.Generic
import System.Linq
import System.Threading
import System.Threading.Tasks

shared class Windows {
    // A window with its own clipboard, cursor and file dialog.
    class Platform : EmbeddedWindowHost {
        shared {
            func Open(build Func[Blob], change Action[Window]? = nil) Platform {
                let window = Window{ Size: LayoutSize(400, 300), Root: Page(build) }
                change?.Invoke(window)
                let host = Platform{}
                window.Attach(host)
                host.Resize(400, 300, 400, 300)
                host.SetFocused(true)
                host.Pump()
                return host
            }
        }

        var Clip TransferData?
        var ClipText string?
        var Log string = ""
        var Shown Cursor
        var Broken bool

        func Pump() {
            for _ in 0 ... 3 { RenderFrame(TimeSpan.FromSeconds(1 / 60.0)) }
        }

        func Finish[T](task Task[T]) T {
            SpinWait.SpinUntil(() -> {
                Pump()
                return task.IsCompleted
            }, 5000)
            return task.Result
        }

        protected override func RequestFrame() { }
        protected override func SetCursor(value Cursor) { Shown = value }

        protected override func StartTextInput() bool {
            Log += "start "
            return true
        }

        protected override func StopTextInput() { Log += "stop " }
        protected override prop CanPickFiles bool -> true

        protected override func ShowFileDialogAsync(kind FileDialogKind, options FileDialogOptions, cancellationToken CancellationToken) Task[IReadOnlyList[PickedFile]] {
            Log += "$kind:${options.Title} "
            return Task.FromResult[IReadOnlyList[PickedFile]]([]PickedFile{})
        }

        protected override func ReadClipboardTextAsync(cancellationToken CancellationToken) Task[string?] -> Task.FromResult(ClipText)

        protected override func WriteClipboardTextAsync(value string, cancellationToken CancellationToken) Task[bool] {
            if !Broken { ClipText = value }
            return Task.FromResult(!Broken)
        }

        protected override func GetClipboardFormatsAsync(cancellationToken CancellationToken) Task[IReadOnlyList[string]] -> Task.FromResult[IReadOnlyList[string]](Clip?.Representations.Select(r -> r.ContentType).ToArray() ?? []string{})
        protected override func ReadClipboardAsync(contentTypes IReadOnlyList[string], cancellationToken CancellationToken) Task[TransferData?] -> Task.FromResult(Clip)

        protected override func WriteClipboardAsync(data TransferData, intent ClipboardIntent, cancellationToken CancellationToken) Task[bool] {
            Clip = data
            return Task.FromResult(true)
        }
    }

    func Open(build Func[Blob]) Platform -> Platform.Open(build)

    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("window-size-and-scale", () -> {
            let host = Show(Page{}, 200, 100, 2)
            let window = host.Window!!
            let before = Join(N(window.Size.Width), N(window.Size.Height), window.PixelScale, window.Metrics.FramebufferWidth)
            window.UiScale = 2
            host.RenderFrame()
            let after = Join(N(window.Size.Width), window.PixelScale, window.Metrics.UiScale)
            window.UiScale = 99
            host.RenderFrame()
            return Join(before, "|", after, "|", window.UiScale)
        }),
        ("window-events", () -> {
            var log = ""
            let page = Page{}
            let host = Show(page)
            let window = host.Window!!
            window.MetricsChanged += metrics -> log += "metrics:${metrics.FramebufferWidth} "
            window.FocusChanged += focused -> log += "focus:$focused "
            window.PreferencesChanged += preferences -> log += "dark:${preferences.Theme == SystemTheme.Dark} "
            host.Resize(100, 100, 100, 100)
            host.RenderFrame()
            host.SetFocused(false)
            host.RenderFrame()
            host.UpdatePreferences(PlatformPreferences{ Theme: SystemTheme.Dark })
            host.RenderFrame()
            return Join(log.TrimEnd(), window.Preferences.Theme)
        }),
        ("window-event-rebuilds", () -> {
            let page = Page{}
            page.OnMounted = () -> page.Window.FocusChanged += _ -> { }
            let host = Show(page)
            host.RenderFrame()
            let before = page.Builds
            host.SetFocused(false)
            host.RenderFrame()
            return "${page.Builds - before}"
        }),
        ("window-close", () -> {
            var log = ""
            let host = Show(Page{ OnUnmounting: () -> log += "unmounting" })
            let window = host.Window!!
            let closed = window.Closed
            var stay = true
            window.Closing += e -> {
                log += "asked "
                e.Cancel = stay
            }
            window.RequestClose()
            host.RenderFrame()
            let isOpen = window.IsOpen
            stay = false
            window.RequestClose()
            host.RenderFrame()
            return Join(isOpen, window.IsOpen, closed.IsCancellationRequested, log)
        }),
        ("window-insets", () -> {
            var page = default(Page)
            page = Page(() -> Text(Join(N(page.Window.SafeAreaInsets.Top.Magnitude), N(page.Window.KeyboardInsets.Bottom.Magnitude))))
            let host = Show(page)
            host.UpdateSafeAreaInsets(Edges(20, 0, 0, 0))
            host.UpdateKeyboardInsets(Edges(0, 0, 100, 0))
            host.RenderFrame()
            return Shown(host)
        }),
        ("window-text-size", () -> {
            let host = Show(() -> Container{})
            host.UpdatePreferences(PlatformPreferences{ TextScaleFactor: 1.5, PreferredLocales: []string{ "en" }, AccentColor: Color.White })
            host.RenderFrame()
            let now = host.Window!!.Preferences
            return Join(now.TextScaleFactor, now.PreferredLocales!![0], now.AccentColor == Color.White, now.ReducedMotion == nil)
        }),
        ("window-values", () -> {
            let window = Window{ Title: "Title", MinSize: LayoutSize(100, 50), Resizable: false, Size: LayoutSize(300, 200) }
            return Join(window.Title, N(window.MinSize.Width), window.Resizable, window.IsOpen, N(window.Size.Height), window.Decorated, window.State, window.ThemeMode, Error(() -> window.UiScale = float64.NaN), Error(() -> window.Size = LayoutSize(-1, 1)))
        }),
        ("window-callbacks-from-a-thread", () -> {
            let host = Show(Page{})
            var error = ""
            let thread = Thread(() -> error = Error(() -> host.Window!!.UiScale = 2))
            thread.Start()
            thread.Join()
            return error
        }),
        ("clipboard-text", () -> {
            using let host = Platform.Open(() -> Container{})
            let clipboard = host.Window!!.Clipboard
            return Join(host.Finish(clipboard.WriteTextAsync("copied")), host.ClipText, host.Finish(clipboard.ReadTextAsync()))
        }),
        ("clipboard-data", () -> {
            using let host = Platform.Open(() -> Container{})
            let clipboard = host.Window!!.Clipboard
            let data = TransferData([]TransferRepresentation{ TransferRepresentation("text/custom", []uint8{ 1, 2 }) }, []Uri{})
            let written = host.Finish(clipboard.WriteAsync(data))
            let read = host.Finish(clipboard.ReadAsync([]string{ "text/custom" }))!!
            return Join(written, host.Finish(clipboard.GetFormatsAsync())[0], read.Representations[0].Bytes.Length)
        }),
        ("clipboard-and-a-field", () -> {
            var last = ""
            using let host = Platform.Open(() -> TextEntry{ AutoFocus: true, DefaultValue: "one", OnChange: value -> last = value })
            let press = (key Key) -> {
                host.Input.KeyPress(key, KeyModifiers.Primary)
                host.Input.KeyRelease(key)
                host.Pump()
            }
            press(Key.A)
            press(Key.C)
            let copied = host.ClipText
            press(Key.X)
            let cut = last
            press(Key.V)
            press(Key.V)
            return Join(copied, "[$cut]", last)
        }),
        ("clipboard-that-fails", () -> {
            let editor = TextEditorController("one")
            using let host = Platform.Open(() -> TextEditor(editor){ AutoFocus = true, Height = 50 })
            editor.Execute(TextCommand(TextCommandKind.SelectAll))
            host.Broken = true
            editor.Execute(TextCommand(TextCommandKind.Cut))
            host.Pump()
            let kept = editor.Document.GetText()
            host.Broken = false
            editor.Execute(TextCommand(TextCommandKind.Cut))
            host.Pump()
            return Join(kept, "[${editor.Document.GetText()}]", host.ClipText)
        }),
        ("cursor", () -> {
            using let host = Platform.Open(() -> Column(Container{ Width: 50, Height: 50, Cursor: Cursor.Wait }, Container{ Cursor: Cursor.Text, Container{ Width: 50, Height: 50 } }))
            let at = (y float64) -> {
                host.Input.PointerMove(1, PointerDevice.Mouse, 10, y, KeyModifiers.None, 0)
                host.Pump()
                return "${host.Shown}"
            }
            return Join(at(10), at(70), at(200))
        }),
        ("text-input-of-the-system", () -> {
            let field = ElementHandle{}
            using let host = Platform.Open(() -> TextEntry{ Handle: field })
            field.Focus()
            host.Pump()
            host.Window!!.Input.ClearFocus()
            host.Pump()
            return host.Log.TrimEnd()
        }),
        ("file-dialog", () -> {
            using let host = Platform.Open(() -> Container{})
            return Join(host.Window!!.CanPickFiles, host.Finish(host.Window!!.ShowFileDialogAsync(FileDialogKind.SaveFile, FileDialogOptions{ Title: "Save" })).Count, host.Log.TrimEnd())
        }),
        ("suspend-and-resume", () -> {
            using let host = Platform.Open(() -> Text("a"))
            host.Suspend()
            let suspended = host.IsSuspended
            host.Resume()
            host.Pump()
            return Join(suspended, host.IsSuspended, host.IsPresentationAttached)
        }),
        ("next-frame", () -> {
            let page = Page{}
            let host = Show(page)
            Frames(host, 5)
            page.Once(10000, () -> { })
            let timer = host.NextFrameDelay!!.TotalSeconds
            page.Redraw()
            return Join(timer > 5 && timer <= 10, host.NextFrameDelay == TimeSpan.Zero)
        }),
        ("popup-window", () -> {
            let host = Show(Page{})
            let popup = PopupWindow(host.Window!!, Page{})
            return Join(popup.IsOpen, popup.Open(default(ElementRect)), Error(popup.Close))
        }),
        ("host-is-disposed", () -> {
            let host = Show(Page{})
            let window = host.Window!!
            host.Dispose()
            host.Dispose()
            return Join(window.IsOpen, Error(host.RenderFrame))
        }),
        ("click-by-role", () -> {
            var clicks = 0
            let host = Show(() -> Row(Button(() -> clicks++, Text("a")), Button(() -> clicks += 10, Text("b"))))
            host.Click(AccessibilityRole.Button, "b")
            return Join(clicks, Error(() -> host.Click(AccessibilityRole.Button)), Error(() -> host.Click(AccessibilityRole.Button, "c")))
        })
    }
}

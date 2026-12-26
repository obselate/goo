using Goo;
using Goo.Embedding;
using static Kit;

static class Windows
{
    // A window with its own clipboard, cursor and file dialog.
    public sealed class Platform : EmbeddedWindowHost
    {
        public TransferData? Clip;
        public string? ClipText;
        public string Log = "";
        public Cursor Shown;
        public bool Broken;

        public static Platform Open(Func<Blob> build, Action<Window>? change = null)
        {
            var window = new Window { Size = new LayoutSize(400, 300), Root = new Page(build) };
            change?.Invoke(window);
            var host = new Platform();
            window.Attach(host);
            host.Resize(400, 300, 400, 300);
            host.SetFocused(true);
            host.Pump();
            return host;
        }

        public void Pump()
        {
            for (var i = 0; i < 3; i++) RenderFrame(TimeSpan.FromSeconds(1 / 60.0));
        }

        public T Finish<T>(Task<T> task)
        {
            SpinWait.SpinUntil(() => { Pump(); return task.IsCompleted; }, 5000);
            return task.Result;
        }

        protected override void RequestFrame() { }
        protected override void SetCursor(Cursor value) => Shown = value;
        protected override bool StartTextInput() { Log += "start "; return true; }
        protected override void StopTextInput() => Log += "stop ";
        protected override bool CanPickFiles => true;
        protected override Task<IReadOnlyList<PickedFile>> ShowFileDialogAsync(FileDialogKind kind, FileDialogOptions options, CancellationToken cancellationToken) { Log += $"{kind}:{options.Title} "; return Task.FromResult<IReadOnlyList<PickedFile>>([]); }
        protected override Task<string?> ReadClipboardTextAsync(CancellationToken cancellationToken) => Task.FromResult(ClipText);
        protected override Task<bool> WriteClipboardTextAsync(string value, CancellationToken cancellationToken) { if (!Broken) ClipText = value; return Task.FromResult(!Broken); }
        protected override Task<IReadOnlyList<string>> GetClipboardFormatsAsync(CancellationToken cancellationToken) => Task.FromResult<IReadOnlyList<string>>([.. Clip?.Representations.Select(r => r.ContentType) ?? []]);
        protected override Task<TransferData?> ReadClipboardAsync(IReadOnlyList<string> contentTypes, CancellationToken cancellationToken) => Task.FromResult(Clip);
        protected override Task<bool> WriteClipboardAsync(TransferData data, ClipboardIntent intent, CancellationToken cancellationToken) { Clip = data; return Task.FromResult(true); }
    }

    public static Platform Open(Func<Blob> build) => Platform.Open(build);

    public static readonly (string, Func<string>)[] Cases =
    [
        ("window-size-and-scale", () =>
        {
            var host = Show(new Page(), 200, 100, 2);
            var window = host.Window!;
            var before = Join(N(window.Size.Width), N(window.Size.Height), window.PixelScale, window.Metrics.FramebufferWidth);
            window.UiScale = 2;
            host.RenderFrame();
            var after = Join(N(window.Size.Width), window.PixelScale, window.Metrics.UiScale);
            window.UiScale = 99;
            host.RenderFrame();
            return Join(before, "|", after, "|", window.UiScale);
        }),
        ("window-events", () =>
        {
            var log = "";
            var page = new Page();
            var host = Show(page);
            var window = host.Window!;
            window.MetricsChanged += metrics => log += $"metrics:{metrics.FramebufferWidth} ";
            window.FocusChanged += focused => log += $"focus:{focused} ";
            window.PreferencesChanged += preferences => log += $"dark:{preferences.Theme == SystemTheme.Dark} ";
            host.Resize(100, 100, 100, 100);
            host.RenderFrame();
            host.SetFocused(false);
            host.RenderFrame();
            host.UpdatePreferences(new PlatformPreferences { Theme = SystemTheme.Dark });
            host.RenderFrame();
            return Join(log.TrimEnd(), window.Preferences.Theme);
        }),
        ("window-event-rebuilds", () =>
        {
            var page = new Page();
            page.OnMounted = () => page.Window.FocusChanged += _ => { };
            var host = Show(page);
            host.RenderFrame();
            var before = page.Builds;
            host.SetFocused(false);
            host.RenderFrame();
            return $"{page.Builds - before}";
        }),
        ("window-close", () =>
        {
            var log = "";
            var host = Show(new Page() { OnUnmounting = () => log += "unmounting" });
            var window = host.Window!;
            var closed = window.Closed;
            var stay = true;
            window.Closing += e => { log += "asked "; e.Cancel = stay; };
            window.RequestClose();
            host.RenderFrame();
            var open = window.IsOpen;
            stay = false;
            window.RequestClose();
            host.RenderFrame();
            return Join(open, window.IsOpen, closed.IsCancellationRequested, log);
        }),
        ("window-insets", () =>
        {
            Page page = null!;
            page = new Page(() => new Text(Join(N(page.Window.SafeAreaInsets.Top.Magnitude), N(page.Window.KeyboardInsets.Bottom.Magnitude))));
            var host = Show(page);
            host.UpdateSafeAreaInsets(new Edges(20, 0, 0, 0));
            host.UpdateKeyboardInsets(new Edges(0, 0, 100, 0));
            host.RenderFrame();
            return Shown(host);
        }),
        ("window-text-size", () =>
        {
            var host = Show(() => new Container());
            host.UpdatePreferences(new PlatformPreferences { TextScaleFactor = 1.5, PreferredLocales = ["en"], AccentColor = Color.White });
            host.RenderFrame();
            var now = host.Window!.Preferences;
            return Join(now.TextScaleFactor, now.PreferredLocales![0], now.AccentColor == Color.White, now.ReducedMotion is null);
        }),
        ("window-values", () =>
        {
            var window = new Window { Title = "Title", MinSize = new LayoutSize(100, 50), Resizable = false, Size = new LayoutSize(300, 200) };
            return Join(window.Title, N(window.MinSize.Width), window.Resizable, window.IsOpen, N(window.Size.Height), window.Decorated, window.State, window.ThemeMode, Error(() => window.UiScale = double.NaN), Error(() => window.Size = new LayoutSize(-1, 1)));
        }),
        ("window-callbacks-from-a-thread", () =>
        {
            var host = Show(new Page());
            var error = "";
            var thread = new Thread(() => error = Error(() => host.Window!.UiScale = 2));
            thread.Start();
            thread.Join();
            return error;
        }),
        ("clipboard-text", () =>
        {
            using var host = Platform.Open(() => new Container());
            var clipboard = host.Window!.Clipboard;
            return Join(host.Finish(clipboard.WriteTextAsync("copied")), host.ClipText, host.Finish(clipboard.ReadTextAsync()));
        }),
        ("clipboard-data", () =>
        {
            using var host = Platform.Open(() => new Container());
            var clipboard = host.Window!.Clipboard;
            var data = new TransferData([new TransferRepresentation("text/custom", new byte[] { 1, 2 })], []);
            var written = host.Finish(clipboard.WriteAsync(data));
            var read = host.Finish(clipboard.ReadAsync(["text/custom"]))!;
            return Join(written, host.Finish(clipboard.GetFormatsAsync())[0], read.Representations[0].Bytes.Length);
        }),
        ("clipboard-and-a-field", () =>
        {
            var last = "";
            using var host = Platform.Open(() => new TextEntry { AutoFocus = true, DefaultValue = "one", OnChange = value => last = value });
            void Key(Key key) { host.Input.KeyPress(key, KeyModifiers.Primary); host.Input.KeyRelease(key); host.Pump(); }
            Key(Goo.Key.A);
            Key(Goo.Key.C);
            var copied = host.ClipText;
            Key(Goo.Key.X);
            var cut = last;
            Key(Goo.Key.V);
            Key(Goo.Key.V);
            return Join(copied, $"[{cut}]", last);
        }),
        ("clipboard-that-fails", () =>
        {
            var editor = new TextEditorController("one");
            using var host = Platform.Open(() => new TextEditor(editor) { AutoFocus = true, Height = 50 });
            editor.Execute(new TextCommand(TextCommandKind.SelectAll));
            host.Broken = true;
            editor.Execute(new TextCommand(TextCommandKind.Cut));
            host.Pump();
            var kept = editor.Document.GetText();
            host.Broken = false;
            editor.Execute(new TextCommand(TextCommandKind.Cut));
            host.Pump();
            return Join(kept, $"[{editor.Document.GetText()}]", host.ClipText);
        }),
        ("cursor", () =>
        {
            using var host = Platform.Open(() => new Column(new Container { Width = 50, Height = 50, Cursor = Cursor.Wait }, new Container(new Container { Width = 50, Height = 50 }) { Cursor = Cursor.Text }));
            string At(double y) { host.Input.PointerMove(1, PointerDevice.Mouse, 10, y, KeyModifiers.None, 0); host.Pump(); return $"{host.Shown}"; }
            return Join(At(10), At(70), At(200));
        }),
        ("text-input-of-the-system", () =>
        {
            var field = new ElementHandle();
            using var host = Platform.Open(() => new TextEntry { Handle = field });
            field.Focus();
            host.Pump();
            host.Window!.Input.ClearFocus();
            host.Pump();
            return host.Log.TrimEnd();
        }),
        ("file-dialog", () => { using var host = Platform.Open(() => new Container()); return Join(host.Window!.CanPickFiles, host.Finish(host.Window.ShowFileDialogAsync(FileDialogKind.SaveFile, new FileDialogOptions { Title = "Save" })).Count, host.Log.TrimEnd()); }),
        ("suspend-and-resume", () => { using var host = Platform.Open(() => new Text("a")); host.Suspend(); var suspended = host.IsSuspended; host.Resume(); host.Pump(); return Join(suspended, host.IsSuspended, host.IsPresentationAttached); }),
        ("next-frame", () =>
        {
            var page = new Page();
            var host = Show(page);
            Frames(host, 5);
            page.Once(10000, () => { });
            var timer = host.NextFrameDelay!.Value.TotalSeconds;
            page.Redraw();
            return Join(timer > 5 && timer <= 10, host.NextFrameDelay == TimeSpan.Zero);
        }),
        ("popup-window", () => { var host = Show(new Page()); var popup = new PopupWindow(host.Window!, new Page()); return Join(popup.IsOpen, popup.Open(default), Error(popup.Close)); }),
        ("host-is-disposed", () => { var host = Show(new Page()); var window = host.Window!; host.Dispose(); host.Dispose(); return Join(window.IsOpen, Error(host.RenderFrame)); }),
        ("click-by-role", () => { var clicks = 0; var host = Show(() => new Row(new Button(() => clicks++, new Text("a")), new Button(() => clicks += 10, new Text("b")))); host.Click(AccessibilityRole.Button, "b"); return Join(clicks, Error(() => host.Click(AccessibilityRole.Button)), Error(() => host.Click(AccessibilityRole.Button, "c"))); }),
    ];
}

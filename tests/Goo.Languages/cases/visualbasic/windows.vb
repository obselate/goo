Imports System.Threading

Module Windows
    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("window-size-and-scale", Function()
            Dim host = Show(New Page(), 200, 100, 2)
            Dim window = host.Window
            Dim before = Join(N(window.Size.Width), N(window.Size.Height), window.PixelScale, window.Metrics.FramebufferWidth)
            window.UiScale = 2
            host.RenderFrame()
            Dim after = Join(N(window.Size.Width), window.PixelScale, window.Metrics.UiScale)
            window.UiScale = 99
            host.RenderFrame()
            Return Join(before, "|", after, "|", window.UiScale)
        End Function),
        ("window-events", Function()
            Dim log = ""
            Dim page = New Page()
            Dim host = Show(page)
            Dim window = host.Window
            AddHandler window.MetricsChanged, Sub(metrics) log &= $"metrics:{metrics.FramebufferWidth} "
            AddHandler window.FocusChanged, Sub(focused) log &= $"focus:{focused} "
            AddHandler window.PreferencesChanged, Sub(preferences) log &= $"dark:{preferences.Theme = SystemTheme.Dark} "
            host.Resize(100, 100, 100, 100)
            host.RenderFrame()
            host.SetFocused(False)
            host.RenderFrame()
            host.UpdatePreferences(New PlatformPreferences With {.Theme = SystemTheme.Dark})
            host.RenderFrame()
            Return Join(log.TrimEnd(), window.Preferences.Theme)
        End Function),
        ("window-event-rebuilds", Function()
            Dim page = New Page()
            page.OnMounted = Sub() AddHandler page.Window.FocusChanged, Sub(focused) Return
            Dim host = Show(page)
            host.RenderFrame()
            Dim before = page.Builds
            host.SetFocused(False)
            host.RenderFrame()
            Return $"{page.Builds - before}"
        End Function),
        ("window-close", Function()
            Dim log = ""
            Dim host = Show(New Page() With {.OnUnmounting = Sub() log &= "unmounting"})
            Dim window = host.Window
            Dim closed = window.Closed
            Dim stay = True
            AddHandler window.Closing,
                Sub(e)
                    log &= "asked "
                    e.Cancel = stay
                End Sub
            window.RequestClose()
            host.RenderFrame()
            Dim open = window.IsOpen
            stay = False
            window.RequestClose()
            host.RenderFrame()
            Return Join(open, window.IsOpen, closed.IsCancellationRequested, log)
        End Function),
        ("window-insets", Function()
            Dim page As Page = Nothing
            page = New Page(Function() New Text(Join(N(page.Window.SafeAreaInsets.Top.Magnitude), N(page.Window.KeyboardInsets.Bottom.Magnitude))))
            Dim host = Show(page)
            host.UpdateSafeAreaInsets(New Edges(20, 0, 0, 0))
            host.UpdateKeyboardInsets(New Edges(0, 0, 100, 0))
            host.RenderFrame()
            Return Shown(host)
        End Function),
        ("window-text-size", Function()
            Dim host = Show(Function() New Container())
            host.UpdatePreferences(New PlatformPreferences With {.TextScaleFactor = 1.5, .PreferredLocales = {"en"}, .AccentColor = Color.White})
            host.RenderFrame()
            Dim current = host.Window.Preferences
            Return Join(current.TextScaleFactor, current.PreferredLocales(0), current.AccentColor.Value = Color.White, current.ReducedMotion Is Nothing)
        End Function),
        ("window-values", Function()
            Dim window = New Window With {.Title = "Title", .MinSize = New LayoutSize(100, 50), .Resizable = False, .Size = New LayoutSize(300, 200)}
            Return Join(window.Title, N(window.MinSize.Width), window.Resizable, window.IsOpen, N(window.Size.Height), window.Decorated, window.State, window.ThemeMode, ErrorOf(Sub() window.UiScale = Double.NaN), ErrorOf(Sub() window.Size = New LayoutSize(-1, 1)))
        End Function),
        ("window-callbacks-from-a-thread", Function()
            Dim host = Show(New Page())
            Dim problem = ""
            Dim worker = New Thread(Sub() problem = ErrorOf(Sub() host.Window.UiScale = 2))
            worker.Start()
            worker.Join()
            Return problem
        End Function),
        ("clipboard-text", Function()
            Using host = Platform.Open(Function() New Container())
                Dim clipboard = host.Window.Clipboard
                Return Join(host.Finish(clipboard.WriteTextAsync("copied")), host.ClipText, host.Finish(clipboard.ReadTextAsync()))
            End Using
        End Function),
        ("clipboard-data", Function()
            Using host = Platform.Open(Function() New Container())
                Dim clipboard = host.Window.Clipboard
                Dim data = New TransferData({New TransferRepresentation("text/custom", New Byte() {1, 2})}, {})
                Dim written = host.Finish(clipboard.WriteAsync(data))
                Dim read = host.Finish(clipboard.ReadAsync({"text/custom"}))
                Return Join(written, host.Finish(clipboard.GetFormatsAsync())(0), read.Representations(0).Bytes.Length)
            End Using
        End Function),
        ("clipboard-and-a-field", Function()
            Dim last = ""
            Using host = Platform.Open(Function() New TextEntry With {.AutoFocus = True, .DefaultValue = "one", .OnChange = Sub(value) last = value})
                Dim shortcut = Sub(pressed As Key)
                    host.Input.KeyPress(pressed, KeyModifiers.Primary)
                    host.Input.KeyRelease(pressed)
                    host.Pump()
                End Sub
                shortcut(Key.A)
                shortcut(Key.C)
                Dim copied = host.ClipText
                shortcut(Key.X)
                Dim cut = last
                shortcut(Key.V)
                shortcut(Key.V)
                Return Join(copied, $"[{cut}]", last)
            End Using
        End Function),
        ("clipboard-that-fails", Function()
            Dim editor = New TextEditorController("one")
            Using host = Platform.Open(Function() New TextEditor(editor) With {.AutoFocus = True, .Height = 50})
                editor.Execute(New TextCommand(TextCommandKind.SelectAll))
                host.Broken = True
                editor.Execute(New TextCommand(TextCommandKind.Cut))
                host.Pump()
                Dim kept = editor.Document.GetText()
                host.Broken = False
                editor.Execute(New TextCommand(TextCommandKind.Cut))
                host.Pump()
                Return Join(kept, $"[{editor.Document.GetText()}]", host.ClipText)
            End Using
        End Function),
        ("cursor", Function()
            Using host = Platform.Open(Function() New Column(New Container With {.Width = 50, .Height = 50, .Cursor = Cursor.Wait}, New Container(New Container With {.Width = 50, .Height = 50}) With {.Cursor = Cursor.Text}))
                Dim at = Function(y As Double)
                    host.Input.PointerMove(1, PointerDevice.Mouse, 10, y, KeyModifiers.None, 0)
                    host.Pump()
                    Return $"{host.Pointer}"
                End Function
                Return Join(at(10), at(70), at(200))
            End Using
        End Function),
        ("text-input-of-the-system", Function()
            Dim field = New ElementHandle()
            Using host = Platform.Open(Function() New TextEntry With {.Handle = field})
                field.Focus()
                host.Pump()
                host.Window.Input.ClearFocus()
                host.Pump()
                Return host.Log.TrimEnd()
            End Using
        End Function),
        ("file-dialog", Function()
            Using host = Platform.Open(Function() New Container())
                Return Join(host.Window.CanPickFiles, host.Finish(host.Window.ShowFileDialogAsync(FileDialogKind.SaveFile, New FileDialogOptions With {.Title = "Save"})).Count, host.Log.TrimEnd())
            End Using
        End Function),
        ("suspend-and-resume", Function()
            Using host = Platform.Open(Function() New Text("a"))
                host.Suspend()
                Dim suspended = host.IsSuspended
                host.Resume()
                host.Pump()
                Return Join(suspended, host.IsSuspended, host.IsPresentationAttached)
            End Using
        End Function),
        ("next-frame", Function()
            Dim page = New Page()
            Dim host = Show(page)
            Frames(host, 5)
            page.Once(10000, Sub() Return)
            Dim timer = host.NextFrameDelay.Value.TotalSeconds
            page.Redraw()
            Return Join(timer > 5 AndAlso timer <= 10, host.NextFrameDelay.Value = TimeSpan.Zero)
        End Function),
        ("popup-window", Function()
            Dim host = Show(New Page())
            Dim popup = New PopupWindow(host.Window, New Page())
            Return Join(popup.IsOpen, popup.Open(Nothing), ErrorOf(AddressOf popup.Close))
        End Function),
        ("host-is-disposed", Function()
            Dim host = Show(New Page())
            Dim window = host.Window
            host.Dispose()
            host.Dispose()
            Return Join(window.IsOpen, ErrorOf(AddressOf host.RenderFrame))
        End Function),
        ("click-by-role", Function()
            Dim clicks = 0
            Dim host = Show(Function() New Row(New Button(Sub() clicks += 1, New Text("a")), New Button(Sub() clicks += 10, New Text("b"))))
            host.Click(AccessibilityRole.Button, "b")
            Return Join(clicks, ErrorOf(Sub() host.Click(AccessibilityRole.Button)), ErrorOf(Sub() host.Click(AccessibilityRole.Button, "c")))
        End Function)
    }
End Module

' A window with its own clipboard, cursor and file dialog.
NotInheritable Class Platform
    Inherits EmbeddedWindowHost

    Public Clip As TransferData
    Public ClipText As String
    Public Log As String = ""
    Public Pointer As Cursor
    Public Broken As Boolean

    Public Shared Function Open(build As Func(Of Blob), Optional change As Action(Of Window) = Nothing) As Platform
        Dim window = New Window With {.Size = New LayoutSize(400, 300), .Root = New Page(build)}
        change?.Invoke(window)
        Dim host = New Platform()
        window.Attach(host)
        host.Resize(400, 300, 400, 300)
        host.SetFocused(True)
        host.Pump()
        Return host
    End Function

    Public Sub Pump()
        For i = 1 To 3
            RenderFrame(TimeSpan.FromSeconds(1 / 60))
        Next
    End Sub

    Public Function Finish(Of T)(work As Task(Of T)) As T
        SpinWait.SpinUntil(
            Function()
                Pump()
                Return work.IsCompleted
            End Function, 5000)
        Return work.Result
    End Function

    Protected Overrides Sub RequestFrame()
    End Sub

    Protected Overrides Sub SetCursor(value As Cursor)
        Pointer = value
    End Sub

    Protected Overrides Function StartTextInput() As Boolean
        Log &= "start "
        Return True
    End Function

    Protected Overrides Sub StopTextInput()
        Log &= "stop "
    End Sub

    Protected Overrides ReadOnly Property CanPickFiles As Boolean
        Get
            Return True
        End Get
    End Property

    Protected Overrides Function ShowFileDialogAsync(kind As FileDialogKind, options As FileDialogOptions, cancellationToken As CancellationToken) As Task(Of IReadOnlyList(Of PickedFile))
        Log &= $"{kind}:{options.Title} "
        Return Task.FromResult(Of IReadOnlyList(Of PickedFile))({})
    End Function

    Protected Overrides Function ReadClipboardTextAsync(cancellationToken As CancellationToken) As Task(Of String)
        Return Task.FromResult(ClipText)
    End Function

    Protected Overrides Function WriteClipboardTextAsync(value As String, cancellationToken As CancellationToken) As Task(Of Boolean)
        If Not Broken Then ClipText = value
        Return Task.FromResult(Not Broken)
    End Function

    Protected Overrides Function GetClipboardFormatsAsync(cancellationToken As CancellationToken) As Task(Of IReadOnlyList(Of String))
        Dim formats = If(Clip Is Nothing, {}, Clip.Representations.Select(Function(r) r.ContentType).ToArray())
        Return Task.FromResult(Of IReadOnlyList(Of String))(formats)
    End Function

    Protected Overrides Function ReadClipboardAsync(contentTypes As IReadOnlyList(Of String), cancellationToken As CancellationToken) As Task(Of TransferData)
        Return Task.FromResult(Clip)
    End Function

    Protected Overrides Function WriteClipboardAsync(data As TransferData, intent As ClipboardIntent, cancellationToken As CancellationToken) As Task(Of Boolean)
        Clip = data
        Return Task.FromResult(True)
    End Function
End Class

using namespace System
using namespace System.Collections.Generic
using namespace System.Threading
using namespace System.Threading.Tasks
using namespace Goo
using namespace Goo.Embedding

# A window with its own clipboard, cursor and file dialog.
class Platform : Goo.Embedding.EmbeddedWindowHost {
    [TransferData] $Clip
    [string] $ClipText
    [List[string]] $Log = [List[string]]::new()
    [Cursor] $Pointer
    [bool] $Broken

    [void] Pump() { foreach ($i in 1..3) { $this.RenderFrame([TimeSpan]::FromSeconds(1 / 60)) } }

    [object] Finish([Task] $task) {
        for ($i = 0; $i -lt 1000 -and -not $task.IsCompleted; $i++) {
            $this.Pump()
            [Thread]::Sleep(1)
        }
        return $task.Result
    }

    [void] RequestFrame() { }
    [void] SetCursor([Cursor] $value) { $this.Pointer = $value }
    [bool] StartTextInput() { $this.Log.Add('start'); return $true }
    [void] StopTextInput() { $this.Log.Add('stop') }
    [bool] get_CanPickFiles() { return $true }
    [Task[IReadOnlyList[PickedFile]]] ShowFileDialogAsync([FileDialogKind] $kind, [FileDialogOptions] $options, [CancellationToken] $cancellationToken) {
        $this.Log.Add("${kind}:$($options.Title)")
        return [Task]::FromResult[IReadOnlyList[PickedFile]]([PickedFile[]]@())
    }
    [Task[string]] ReadClipboardTextAsync([CancellationToken] $cancellationToken) { return [Task]::FromResult[string]($this.ClipText) }
    [Task[bool]] WriteClipboardTextAsync([string] $value, [CancellationToken] $cancellationToken) {
        if (-not $this.Broken) { $this.ClipText = $value }
        return [Task]::FromResult[bool](-not $this.Broken)
    }
    [Task[IReadOnlyList[string]]] GetClipboardFormatsAsync([CancellationToken] $cancellationToken) { return [Task]::FromResult[IReadOnlyList[string]]([string[]]@($this.Clip.Representations.ContentType)) }
    [Task[TransferData]] ReadClipboardAsync([IReadOnlyList[string]] $contentTypes, [CancellationToken] $cancellationToken) { return [Task]::FromResult[TransferData]($this.Clip) }
    [Task[bool]] WriteClipboardAsync([TransferData] $data, [ClipboardIntent] $intent, [CancellationToken] $cancellationToken) {
        $this.Clip = $data
        return [Task]::FromResult[bool]($true)
    }
}

function OpenPlatform($platformContent) {
    $platform = [Platform]::new()
    $null = ([Window]@{ Size = [LayoutSize]::new(400, 300); Root = [Page]::new($platformContent) }).Attach($platform)
    $shownWindows.Add($platform)
    $platform.Resize(400, 300, 400, 300)
    $platform.SetFocused($true)
    $platform.Pump()
    $platform
}

[ordered]@{
    'window-size-and-scale' = {
        $window = Show ([Page]::new()) 200 100 2
        $native = $window.Window
        (N $native.Size.Width), (N $native.Size.Height), $native.PixelScale, $native.Metrics.FramebufferWidth, '|'
        $native.UiScale = 2
        $window.RenderFrame()
        (N $native.Size.Width), $native.PixelScale, $native.Metrics.UiScale, '|'
        $native.UiScale = 99
        $window.RenderFrame()
        $native.UiScale
    }
    'window-events' = {
        $log = [List[string]]::new()
        $window = Show ([Page]::new())
        $native = $window.Window
        $native.add_MetricsChanged({ param($metrics) $log.Add("metrics:$($metrics.FramebufferWidth)") })
        $native.add_FocusChanged({ param($focused) $log.Add("focus:$focused") })
        $native.add_PreferencesChanged({ param($preferences) $log.Add("dark:$($preferences.Theme -eq 'Dark')") })
        $window.Resize(100, 100, 100, 100)
        $window.RenderFrame()
        $window.SetFocused($false)
        $window.RenderFrame()
        $window.UpdatePreferences([PlatformPreferences]@{ Theme = 'Dark' })
        $window.RenderFrame()
        $log
        $native.Preferences.Theme
    }
    'window-event-rebuilds' = {
        $page = [Page]@{ OnMounted = { $page.Window().add_FocusChanged({ }) } }
        $window = Show $page
        $window.RenderFrame()
        $before = $page.Builds
        $window.SetFocused($false)
        $window.RenderFrame()
        $page.Builds - $before
    }
    'window-close' = {
        $s = @{ Stay = $true }
        $log = [List[string]]::new()
        $window = Show ([Page]@{ OnUnmounting = { $log.Add('unmounting') } })
        $native = $window.Window
        $closed = $native.Closed
        $native.add_Closing({ param($e) $log.Add('asked'); $e.Cancel = $s.Stay })
        $native.RequestClose()
        $window.RenderFrame()
        $native.IsOpen
        $s.Stay = $false
        $native.RequestClose()
        $window.RenderFrame()
        $native.IsOpen, $closed.IsCancellationRequested
        $log
    }
    'window-insets' = {
        $page = [Page]::new({ [Text]::new((Join (N $page.Window().SafeAreaInsets.Top.Magnitude) (N $page.Window().KeyboardInsets.Bottom.Magnitude))) })
        $window = Show $page
        $window.UpdateSafeAreaInsets([Edges]::new(20, 0, 0, 0))
        $window.UpdateKeyboardInsets([Edges]::new(0, 0, 100, 0))
        $window.RenderFrame()
        Shown $window
    }
    'window-text-size' = {
        $window = Show { , [Container]::new() }
        $window.UpdatePreferences([PlatformPreferences]@{ TextScaleFactor = 1.5; PreferredLocales = [string[]] 'en'; AccentColor = [Color]::White })
        $window.RenderFrame()
        $now = $window.Window.Preferences
        $now.TextScaleFactor, $now.PreferredLocales[0], ($now.AccentColor -eq [Color]::White), ($null -eq $now.ReducedMotion)
    }
    'window-values' = {
        $native = [Window]@{ Title = 'Title'; MinSize = [LayoutSize]::new(100, 50); Resizable = $false; Size = [LayoutSize]::new(300, 200) }
        $native.Title, (N $native.MinSize.Width), $native.Resizable, $native.IsOpen, (N $native.Size.Height), $native.Decorated, $native.State, $native.ThemeMode
        Error { $native.UiScale = [double]::NaN }
        Error { $native.Size = [LayoutSize]::new(-1, 1) }
    }
    'window-callbacks-from-a-thread' = {
        $window = Show ([Page]::new())
        try { $null = [powershell]::Create().AddScript({ param($native) $ErrorActionPreference = 'Stop'; $native.UiScale = 2 }).AddArgument($window.Window).Invoke() }
        catch { (Unwrap $_.Exception).GetType().Name }
    }
    'clipboard-text' = {
        $window = OpenPlatform { , [Container]::new() }
        $clipboard = $window.Window.Clipboard
        $window.Finish($clipboard.WriteTextAsync('copied')), $window.ClipText, $window.Finish($clipboard.ReadTextAsync())
    }
    'clipboard-data' = {
        $window = OpenPlatform { , [Container]::new() }
        $clipboard = $window.Window.Clipboard
        $data = [TransferData]::new([TransferRepresentation[]] [TransferRepresentation]::new('text/custom', [byte[]](1, 2)), [Uri[]]@())
        $window.Finish($clipboard.WriteAsync($data)), $window.Finish($clipboard.GetFormatsAsync())[0], $window.Finish($clipboard.ReadAsync([string[]] 'text/custom')).Representations[0].Bytes.Length
    }
    'clipboard-and-a-field' = {
        $s = @{ Last = '' }
        $window = OpenPlatform { [TextEntry]@{ AutoFocus = $true; DefaultValue = 'one'; OnChange = { param($value) $s.Last = $value } } }
        $press = { param($key) $window.Input.KeyPress($key, [KeyModifiers]::Primary); $window.Input.KeyRelease($key); $window.Pump() }
        & $press 'A'
        & $press 'C'
        $window.ClipText
        & $press 'X'
        "[$($s.Last)]"
        & $press 'V'
        & $press 'V'
        $s.Last
    }
    'clipboard-that-fails' = {
        $editor = [TextEditorController]::new('one')
        $window = OpenPlatform { [TextEditor]@{ Controller = $editor; AutoFocus = $true; Height = 50 } }
        $null = $editor.Execute([TextCommand]::new('SelectAll'))
        $window.Broken = $true
        $null = $editor.Execute([TextCommand]::new('Cut'))
        $window.Pump()
        $editor.Document.GetText()
        $window.Broken = $false
        $null = $editor.Execute([TextCommand]::new('Cut'))
        $window.Pump()
        "[$($editor.Document.GetText())]", $window.ClipText
    }
    'cursor' = {
        $window = OpenPlatform { , [Column]::new([Container]@{ Width = 50; Height = 50; Cursor = 'Wait' }, (Nest ([Container]@{ Cursor = 'Text' }) ([Container]@{ Width = 50; Height = 50 }))) }
        foreach ($y in 10, 70, 200) {
            $window.Input.PointerMove(1, 'Mouse', 10, $y, [KeyModifiers]::None, 0)
            $window.Pump()
            $window.Pointer
        }
    }
    'text-input-of-the-system' = {
        $field = [ElementHandle]::new()
        $window = OpenPlatform { [TextEntry]@{ Handle = $field } }
        $null = $field.Focus()
        $window.Pump()
        $window.Window.Input.ClearFocus()
        $window.Pump()
        $window.Log
    }
    'file-dialog' = {
        $window = OpenPlatform { , [Container]::new() }
        $window.Window.CanPickFiles, $window.Finish($window.Window.ShowFileDialogAsync('SaveFile', [FileDialogOptions]@{ Title = 'Save' })).Count
        $window.Log
    }
    'suspend-and-resume' = {
        $window = OpenPlatform { [Text]::new('a') }
        $window.Suspend()
        $window.IsSuspended
        $window.Resume()
        $window.Pump()
        $window.IsSuspended, $window.IsPresentationAttached
    }
    'next-frame' = {
        $page = [Page]::new()
        $window = Show $page
        Frames $window 5
        $null = $page.Once(10000, { })
        $timer = $window.NextFrameDelay.TotalSeconds
        $page.Redraw()
        ($timer -gt 5 -and $timer -le 10), ($window.NextFrameDelay -eq [TimeSpan]::Zero)
    }
    'popup-window' = {
        $window = Show ([Page]::new())
        $popup = [PopupWindow]::new($window.Window, [Page]::new())
        $popup.IsOpen, $popup.Open([ElementRect]::new()), (Error { $popup.Close() })
    }
    'host-is-disposed' = {
        $window = Show ([Page]::new())
        $native = $window.Window
        $window.Dispose()
        $window.Dispose()
        $native.IsOpen, (Error { $window.RenderFrame() })
    }
    'click-by-role' = {
        $s = @{ Clicks = 0 }
        $window = Show { , [Row]::new([Button]::new([Action] { $s.Clicks++ }, [Text]::new('a')), [Button]::new([Action] { $s.Clicks += 10 }, [Text]::new('b'))) }
        $window.Click('Button', 'b')
        $s.Clicks, (Error { $window.Click('Button') }), (Error { $window.Click('Button', 'c') })
    }
}

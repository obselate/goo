using namespace System
using namespace System.Management.Automation
using namespace Goo

$ErrorActionPreference = 'Stop'

class LogPalette {
    static [Color] $Canvas = [Color]::Rgb(13, 17, 23)
    static [Color] $Surface = [Color]::Rgb(22, 27, 34)
    static [Color] $Text = [Color]::Rgb(230, 237, 243)
    static [Color] $MutedText = [Color]::Rgb(139, 148, 158)
    static [Color] $Accent = [Color]::Rgb(31, 111, 235)
    static [Style] $PanelStyle = [Style]@{
        Width = [Length]::Percent(100)
        Height = [Length]::Percent(100)
        MinWidth = 0
        MinHeight = 0
        Padding = 16
        Gap = 10
        BackgroundColor = [Color]::Rgb(13, 17, 23)
        Color = [Color]::Rgb(230, 237, 243)
    }
    static [Style] $InputStyle = [Style]@{
        Width = [Length]::Percent(100)
        Padding = 8
        BorderRadius = 6
        BackgroundColor = [Color]::Rgb(22, 27, 34)
        Color = [Color]::Rgb(230, 237, 243)
    }
    static [Style] $PrimaryButtonStyle = [Style]@{
        Padding = 8
        BorderRadius = 6
        BackgroundColor = [Color]::Rgb(31, 111, 235)
        Color = [Color]::Rgb(230, 237, 243)
    }
    static [Style] $ButtonStyle = [Style]@{
        Padding = 8
        BorderRadius = 6
        BackgroundColor = [Color]::Rgb(33, 38, 45)
        Color = [Color]::Rgb(230, 237, 243)
    }
    static [Scrollbar] $LogScrollbar = [Scrollbar]@{
        Visibility = [ScrollbarVisibility]::Always
        Thickness = 8
        ThumbColor = [Color]::Rgb(110, 118, 129)
    }
}

class LogRows : Goo.Cell[string[]] {
    [Goo.Blob] Build() {
        $list = [Container]@{
            FlexGrow = 1
            MinHeight = 0
            OverflowY = [Overflow]::Scroll
            ScrollbarY = [LogPalette]::LogScrollbar
            Gap = 4
        }
        foreach ($line in $this.Props) {
            $list.Children.Add([Text]@{ Key = $line; Content = $line; Padding = 4; Color = [LogPalette]::Text })
        }
        return $list
    }
}

class LogView : Goo.Cell {
    [string] $Message = 'Ready to collect log entries'
    [string[]] $Lines = @('0000  Ready')
    hidden [int] $NextId = 1
    [bool] $DialogOpen
    [string] $Status = 'Ready'
    hidden [ElementHandle] $InputHandle = [ElementHandle]::new()
    hidden [Job] $Job
    hidden [WindowTimer] $PollTimer
    hidden [Action[string]] $ChangeMessage
    hidden [Action[string]] $SubmitMessage
    hidden [Action] $AppendMessage
    hidden [Action] $CollectLogs
    hidden [Action] $OpenDialog
    hidden [Action] $CloseDialog
    hidden [Action] $ClearLogs
    hidden [Action[PopupDismissReason]] $DismissDialog
    hidden [Action] $PollJob
    hidden [Func[KeyEvent, bool]] $HandleKeyDown

    LogView() {
        $self = $this
        $this.ChangeMessage = { param($value) $self.Message = $value }.GetNewClosure()
        $this.AppendMessage = { $self.AddLine($self.Message) }.GetNewClosure()
        $this.SubmitMessage = { param($value) $self.AddLine($value) }.GetNewClosure()
        $this.CollectLogs = { $self.StartCollection() }.GetNewClosure()
        $this.OpenDialog = { $self.DialogOpen = $true }.GetNewClosure()
        $this.CloseDialog = { $self.DialogOpen = $false }.GetNewClosure()
        $this.ClearLogs = { $self.Lines = @(); $self.DialogOpen = $false }.GetNewClosure()
        $this.DismissDialog = { param($reason) $self.DialogOpen = $false }.GetNewClosure()
        $this.PollJob = { $self.ReceiveCollection() }.GetNewClosure()
        $this.HandleKeyDown = {
            param([KeyEvent] $ev)
            if (-not $ev.Is([Key]::L, [KeyModifiers]::Primary, $false)) { return $false }
            $null = $self.InputHandle.Focus()
            return $true
        }.GetNewClosure()
    }

    [void] AddLine([string] $message) {
        if ([string]::IsNullOrWhiteSpace($message)) { return }
        $this.Lines = @($this.Lines | Select-Object -Last 499) + ('{0:D4}  {1}' -f $this.NextId++, $message)
        $this.Message = ''
    }

    [void] StartCollection() {
        if ($null -ne $this.Job) { return }
        $this.Status = 'Collecting in a ThreadJob'
        $this.Job = Start-ThreadJob -ArgumentList $this.Lifetime -ScriptBlock {
            param($cancellation)
            $ErrorActionPreference = 'Stop'
            foreach ($number in 1..120) {
                if ($cancellation.IsCancellationRequested) { return }
                '{0:D4}  Background log entry {0}' -f $number
            }
        }
        $this.PollTimer = $this.Every([TimeSpan]::FromMilliseconds(100), $this.PollJob)
    }

    [void] ReceiveCollection() {
        if ($this.Job.State -notin @('Completed', 'Failed', 'Stopped')) { return }
        $completedJob = $this.Job
        $this.Job = $null
        $this.PollTimer.Dispose()
        $this.PollTimer = $null
        try {
            $receivedLines = [string[]]@(Receive-Job -Job $completedJob -ErrorAction Stop)
            $self = $this
            $apply = [Action]{
                $self.Lines = $receivedLines
                $self.NextId = $receivedLines.Count + 1
                $self.Status = "Received $($receivedLines.Count) background entries"
            }.GetNewClosure()
            if (-not $this.Post($apply)) { throw 'The log view is no longer mounted' }
        } catch {
            $this.Status = $_.Exception.Message
        } finally {
            Remove-Job -Job $completedJob -Force
        }
    }

    [void] Unmounting() {
        if ($null -ne $this.PollTimer) { $this.PollTimer.Dispose() }
    }

    [Goo.Blob] Build() {
        $root = [Container]@{
            Style = [LogPalette]::PanelStyle
            OnKeyDown = $this.HandleKeyDown
        }
        $root.Children.Add([Text]@{ Content = 'PowerShell log viewer'; FontSize = 20 })
        $root.Children.Add([Text]@{ Content = 'Log message'; Color = [LogPalette]::MutedText })
        $field = [TextEntry]@{
            Style = [LogPalette]::InputStyle
            Value = $this.Message
            Handle = $this.InputHandle
            OnChange = $this.ChangeMessage
            OnSubmit = $this.SubmitMessage
        }
        $root.Children.Add([Blob]$field)
        $actions = [Container]@{ FlexDirection = [FlexDirection]::Row; Gap = 8 }
        $append = [Button]@{
            Style = [LogPalette]::PrimaryButtonStyle
            OnClick = $this.AppendMessage
        }
        $append.Children.Add([Text]@{ Content = 'Append' })
        $actions.Children.Add([Blob]$append)
        $collect = [Button]@{
            Style = [LogPalette]::ButtonStyle
            OnClick = $this.CollectLogs
            Disabled = $null -ne $this.Job
        }
        $collect.Children.Add([Text]@{ Content = 'Collect logs' })
        $actions.Children.Add([Blob]$collect)
        $clear = [Button]@{
            Style = [LogPalette]::ButtonStyle
            OnClick = $this.OpenDialog
        }
        $clear.Children.Add([Text]@{ Content = 'Clear logs' })
        $actions.Children.Add([Blob]$clear)
        $root.Children.Add($actions)
        $root.Children.Add([Text]@{ Content = $this.Status; Color = [LogPalette]::MutedText })
        $root.Children.Add([Cell]::Mount[string[], LogRows]($this.Lines, 'log-rows'))
        if ($this.DialogOpen) {
            $dialog = [Portal]@{
                FocusScope = [FocusScopeOptions]::new($true, $true, $null)
                OnDismiss = $this.DismissDialog
                Padding = 16
                Gap = 12
                BackgroundColor = [LogPalette]::Surface
                BorderRadius = 8
            }
            $dialog.Children.Add([Text]@{ Content = 'Clear all log entries?'; Color = [LogPalette]::Text })
            $dialogButtons = [Container]@{ FlexDirection = [FlexDirection]::Row; Gap = 8 }
            $keep = [Button]@{ Style = [LogPalette]::ButtonStyle; OnClick = $this.CloseDialog }
            $keep.Children.Add([Text]@{ Content = 'Keep logs' })
            $confirm = [Button]@{ Style = [LogPalette]::PrimaryButtonStyle; OnClick = $this.ClearLogs }
            $confirm.Children.Add([Text]@{ Content = 'Clear logs' })
            $dialogButtons.Children.Add([Blob]$keep)
            $dialogButtons.Children.Add([Blob]$confirm)
            $dialog.Children.Add($dialogButtons)
            $root.Children.Add($dialog)
        }
        return $root
    }
}

function Show-GooLog {
    [CmdletBinding()]
    param()
    $view = [LogView]::new()
    $window = [Window]@{ Title = 'PowerShell log viewer'; Size = [LayoutSize]::new(780, 560); Root = $view }
    try {
        [Application]::Run($window)
    } finally {
        if ($null -ne $view.Job) { Remove-Job -Job $view.Job -Force }
    }
}

function Test-GooLog {
    [CmdletBinding()]
    param()
    $view = [LogView]::new()
    $view.ChangeMessage.Invoke('Checked callback')
    $view.AppendMessage.Invoke()
    if ($view.Lines[-1] -ne '0001  Checked callback' -or $view.Message -ne '') { throw 'Append failed' }
    $view.SubmitMessage.Invoke(' ')
    if ($view.Lines.Count -ne 2) { throw 'Blank input was not ignored' }
    $view.OpenDialog.Invoke()
    if (-not $view.DialogOpen) { throw 'Dialog did not open' }
    $view.ClearLogs.Invoke()
    if ($view.DialogOpen -or $view.Lines.Count -ne 0) { throw 'Clear failed' }
    foreach ($number in 1..501) { $view.AddLine("Entry $number") }
    if ($view.Lines.Count -ne 500 -or @($view.Lines | Select-Object -Unique).Count -ne 500) { throw 'Log bounds or keys differ' }
    $length = [Length]::Px(16)
    $color = [Color]::Rgb(13, 17, 23)
    $edges = [Edges]::new(12.0, 16.0)
    $variadicRow = [Row]::new([Text]::new('A'), [Text]::new('B'))
    if ($length.Magnitude -ne 16 -or $color.R -ne 13 -or $edges.Left.Magnitude -ne 16 -or $variadicRow.Children.Count -ne 2) { throw 'Style or variadic constructors differ' }
    $closed = [Window]::new()
    if ($closed.SetTaskbarProgress(0.5) -or $closed.SetTaskbarProgress(0.5, 'Paused') -or $closed.SetTaskbarProgress($null) -or $closed.RequestAttention()) { throw 'A closed window accepted a taskbar change' }
    $built = $view.Build()
    if ($null -eq $built) { throw 'Build returned null' }
    $delegate = [Func[int]]{ return [Environment]::CurrentManagedThreadId }
    $thread = [Environment]::CurrentManagedThreadId
    if ($delegate.Invoke() -ne $thread) { throw 'Delegate changed threads' }
    $task = [System.Threading.Tasks.Task]::Run($delegate)
    try {
        $null = $task.GetAwaiter().GetResult()
        throw 'A worker without a PowerShell runspace unexpectedly ran a scriptblock'
    } catch {
        if ($_.Exception.ToString() -notmatch 'runspace') { throw }
    }
    'PowerShell interop --check passed'
}

Export-ModuleMember -Function Show-GooLog, Test-GooLog

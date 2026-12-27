using namespace System
using namespace System.Collections.Generic
using namespace System.Collections.ObjectModel
using namespace System.ComponentModel
using namespace System.Threading
using namespace System.Threading.Tasks
using namespace Goo

class DisposableCell : Page, IDisposable {
    [bool] $Disposed

    [void] Dispose() { $this.Disposed = $true }
}

class LabelCell : Goo.Cell[string] {
    static [string] $Log = ''

    [void] PropsChanged([string] $previous) { [LabelCell]::Log += "$($previous ? $previous : 'nothing')>$($this.get_Props()) " }

    [Blob] Build() {
        [LabelCell]::Log += 'build '
        return [Text]::new($this.get_Props())
    }
}

class LabelView : Goo.View {
    static [int] $Builds
    hidden [string] $label

    LabelView([string] $label) { $this.label = $label }

    [bool] ShouldRebuild([Goo.View] $previous) { return $previous -isnot [LabelView] -or $previous.label -cne $this.label }

    [Blob] Build() {
        [LabelView]::Builds++
        return [Text]::new($this.label)
    }
}

class Person : INotifyPropertyChanged {
    hidden [PropertyChangedEventHandler] $changed
    hidden [string] $name = 'nobody'

    [void] add_PropertyChanged([PropertyChangedEventHandler] $handler) { $this.changed = [Delegate]::Combine($this.changed, $handler) }
    [void] remove_PropertyChanged([PropertyChangedEventHandler] $handler) { $this.changed = [Delegate]::Remove($this.changed, $handler) }

    [string] GetName() { return $this.name }
    [void] SetName([string] $value) {
        $this.name = $value
        if ($this.changed) { $this.changed.Invoke($this, [PropertyChangedEventArgs]::new('Name')) }
    }
}

[ordered]@{
    'state-rebuilds-readers' = {
        $state = [State[int]]::new(0)
        $reader, $other = [Page]::new({ [Text]::new($state.Value) }), [Page]::new()
        $window = Show { , [Column]::new([Cell]::Mount[Page]({ $reader }), [Cell]::Mount[Page]({ $other })) }
        $state.Value = 5
        $window.RenderFrame()
        $reader.Builds, $other.Builds, (Shown $window)
    }
    'state-equal-value' = {
        $state = [State[int]]::new(1)
        $page = [Page]::new({ [Text]::new($state.Value) })
        $window = Show $page
        $state.Set(1), $state.Version, $state.Set(2), $state.Version
        $window.RenderFrame()
        $page.Builds
    }
    'state-notify' = {
        $state = [State[List[int]]]::new([List[int]]::new())
        $page = [Page]::new({ [Text]::new($state.Value.Count) })
        $window = Show $page
        $state.Value.Add(1)
        $null = $state.Set($state.Value)
        $window.RenderFrame()
        $page.Builds
        $state.Notify()
        $window.RenderFrame()
        $page.Builds, (Shown $window)
    }
    'state-comparer' = {
        $state = [State[string]]::new('a', [StringComparer]::OrdinalIgnoreCase)
        $state.Set('A')
        $state.Update({ param($value) $value + 'b' })
        $state.Value
    }
    'state-set-while-building' = {
        $state = [State[int]]::new(0)
        $page = [Page]::new({ [Text]::new((Error { $state.Value = 1 })) })
        (Shown (Show $page)), $state.Value
    }
    'state-post' = {
        $state = [State[int]]::new(0)
        $window = Show { [Text]::new($state.Value) }
        $state.Post({ $state.Value = 7 })
        $window.RenderFrame()
        Shown $window
    }
    'click-rebuilds' = {
        $page = [Page]::new()
        $null = Show { , [Row]::new([Cell]::Mount[Page]({ $page })) }
        $clicked = [Page]::new({ , [Button]@{ OnClick = { }; Width = 50; Height = 50 } })
        Click (Show $clicked) 10 10
        $page.Builds, $clicked.Builds
    }
    'skip-rebuild' = {
        $page = [Page]::new({ , [Button]@{ OnClick = { $page.Skip() }; Width = 50; Height = 50 } })
        Click (Show $page) 10 10
        $page.Builds
    }
    'nested-callbacks' = {
        $page = [Page]::new({ , [Button]@{ OnClick = { $page.Call({ }); $page.Redraw(); $page.Call({ }) }; Width = 50; Height = 50 } })
        Click (Show $page) 10 10
        $page.Builds
    }
    'parent-callback' = {
        $s = @{ Count = 0 }
        $add = { $s.Count++ }
        $child = [Page]::new({ , [Button]@{ OnClick = { $child.Call($add) }; Width = 50; Height = 50 } })
        $parent = [Page]::new({ , [Column]::new([Text]::new($s.Count), [Cell]::Mount[Page]({ $child })) })
        $window = Show $parent
        $window.Click('Button')
        (Shown $window), $parent.Builds
    }
    'async-click' = {
        $gate = [TaskCompletionSource]::new()
        $page = [Page]::new({ , [Button]@{ OnClickAsync = { $gate.Task }; Width = 50; Height = 50 } })
        $window = Show $page
        Click $window 10 10
        $started = $page.Builds
        $gate.SetResult()
        $null = Wait $window { $page.Builds -gt $started }
        $started, $page.Builds
    }
    'async-click-error' = {
        $page = [Page]::new({ , [Button]@{ OnClickAsync = { [Task]::FromException([FormatException]::new()) }; Width = 50; Height = 50 } })
        $page.OnFailed = { param($failure) [Text]::new($failure.GetType().Name) }
        $window = Show $page
        Click $window 10 10
        $null = Wait $window { $window.Find('Text') }
        Shown $window
    }
    'post-order' = {
        $s = @{ Log = '' }
        $page = [Page]::new()
        $window = Show $page
        $page.Later({ $s.Log += 'a' })
        $null = $page.Later({ $s.Log += 'b' })
        $s.Log += '|'
        Frames $window 2
        $s.Log, $page.Builds
    }
    'application-post-order' = {
        $s = @{ Log = '' }
        $window = Show ([Page]::new())
        $null = [Application]::Post({ $s.Log += 'a'; [Application]::Post({ $s.Log += 'c' }) })
        $null = [Application]::Post({ $s.Log += 'b' })
        $null = Wait $window { $s.Log.Length -eq 3 }
        $s.Log
    }
    'post-from-a-thread' = {
        $ui = [Environment]::CurrentManagedThreadId
        $s = @{ Ran = 0 }
        $window = Show ([Page]::new())
        $null = [powershell]::Create().AddScript({ param($action) [Goo.Application]::Post($action) }).AddArgument([Action] { $s.Ran = [Environment]::CurrentManagedThreadId }).Invoke()
        $null = Wait $window { $s.Ran -ne 0 }
        $s.Ran -eq $ui
    }
    'invoke-async' = {
        $window = Show ([Page]::new())
        $value = [Application]::InvokeAsync[int]([Func[int]] { 42 })
        $failure = [Application]::InvokeAsync([Action] { throw [FormatException]::new() })
        $null = Wait $window { $value.IsCompleted -and $failure.IsCompleted }
        $value.Result, (Unwrap $failure.Exception.InnerException).GetType().Name
    }
    'timer-once' = {
        $s = @{ Runs = 0 }
        $page = [Page]::new()
        $window = Show $page
        $timer = $page.Once(1, { $s.Runs++ })
        $timer.IsActive
        $null = Wait $window { $s.Runs -gt 0 }
        Start-Sleep -Milliseconds 5
        Frames $window 2
        $s.Runs, $timer.IsActive, $page.Builds
    }
    'timer-repeat' = {
        $s = @{ Runs = 0 }
        $page = [Page]::new()
        $window = Show $page
        $timer = $page.Repeat(1, { $s.Runs++ })
        Wait $window { $s.Runs -ge 3 }
        $timer.Dispose()
        $stopped = $s.Runs
        Start-Sleep -Milliseconds 5
        Frames $window 2
        ($s.Runs -eq $stopped), $timer.IsActive, (Error { $page.Repeat(0, { }) }), (Error { $page.Once(-1, { }) })
    }
    'timer-stops-with-its-cell' = {
        $s = @{ Runs = 0 }
        $child = [Page]::new()
        $visible = [State[bool]]::new($true)
        $window = Show { $visible.Value ? [Cell]::Mount[Page]({ $child }) : (, [Container]::new()) }
        $timer = $child.Once(100, { $s.Runs++ })
        $visible.Value = $false
        $window.RenderFrame()
        Start-Sleep -Milliseconds 110
        Frames $window 2
        $s.Runs, $timer.IsActive, $child.Later({ $s.Runs++ })
    }
    'window-timers' = {
        $s = @{ Runs = 0 }
        $window = Show ([Page]::new())
        $null = $window.Window.After([TimeSpan]::Zero, { $s.Runs++ })
        $timer = $window.Window.Every([TimeSpan]::FromMilliseconds(1), { $s.Runs += 10 })
        $null = Wait $window { $s.Runs -gt 20 }
        $timer.Dispose()
        ($s.Runs % 10), $timer.IsActive
    }
    'run-cancels-with-its-cell' = {
        $s = @{ Token = [CancellationToken]::None }
        $gate = [TaskCompletionSource]::new()
        $child = [Page]::new()
        $visible = [State[bool]]::new($true)
        $window = Show { $visible.Value ? [Cell]::Mount[Page]({ $child }) : (, [Container]::new()) }
        $child.Work({ param($cancel) $s.Token = $cancel; $gate.Task })
        $s.Token.IsCancellationRequested
        $visible.Value = $false
        $window.RenderFrame()
        $s.Token.IsCancellationRequested, $child.Life().IsCancellationRequested
    }
    'run-latest' = {
        $tokens = [List[CancellationToken]]::new()
        $page = [Page]::new()
        $null = Show $page
        foreach ($name in 'search', 'search', 'other') { $page.Work({ param($cancel) $tokens.Add($cancel); [Task]::Delay(-1, $cancel) }, $name) }
        $first, $second = $page.Newest('list'), $page.Newest('list')
        $tokens.IsCancellationRequested
        $first.IsCancellationRequested, $second.IsCancellationRequested
    }
    'run-background' = {
        $done = [List[CancellationToken]]::new()
        $page = [Page]::new()
        $window = Show $page
        $page.Background($done.Add)
        $null = Wait $window { $page.Builds -eq 2 }
        $done.Count, $page.Builds
    }
    'run-error' = {
        $page = [Page]@{ OnFailed = { param($failure) [Text]::new($failure.Message) } }
        $window = Show $page
        $page.Work({ [Task]::FromException([FormatException]::new('late')) })
        $null = Wait $window { $window.Find('Text') }
        Shown $window
    }
    'mount-order' = {
        $log = [List[string]]::new()
        $visible = [State[bool]]::new($true)
        $child = [Page]@{ OnMounted = { $log.Add('+child') }; OnUnmounting = { $log.Add('-child') } }
        $parent = [Page]@{ Content = { [Cell]::Mount[Page]({ $child }) }; OnMounted = { $log.Add('+parent') }; OnUnmounting = { $log.Add('-parent') } }
        $window = Show { $visible.Value ? [Cell]::Mount[Page]({ $parent }) : (, [Container]::new()) }
        $visible.Value = $false
        $window.RenderFrame()
        $log
    }
    'mounted-sees-the-layout' = {
        $s = @{ Width = 0 }
        $box = [ElementHandle]::new()
        $page = [Page]@{ Content = { , [Container]@{ Handle = $box; Width = 120 } }; OnMounted = { $s.Width = $box.BorderBox.Width } }
        (Show $page).RenderFrame()
        (N $s.Width), $page.Builds
    }
    'dispose-on-unmount' = {
        $child = [DisposableCell]::new()
        $visible = [State[bool]]::new($true)
        $window = Show { $visible.Value ? [Cell]::Mount[DisposableCell]({ $child }) : (, [Container]::new()) }
        $child.Disposed
        $visible.Value = $false
        $window.RenderFrame()
        $child.Disposed
    }
    'props-decide-the-rebuild' = {
        [LabelCell]::Log = ''
        $props = 'a'
        $page = [Page]::new({ [Cell]::Mount[string, LabelCell]($props) })
        $window = Show $page
        $page.Redraw()
        $window.RenderFrame()
        $props = 'b'
        $page.Redraw()
        $window.RenderFrame()
        [LabelCell]::Log, (Shown $window)
    }
    'view-skips-equal-values' = {
        [LabelView]::Builds = 0
        $label = 'a'
        $page = [Page]::new({ [LabelView]::new($label) })
        $window = Show $page
        $page.Redraw()
        $window.RenderFrame()
        [LabelView]::Builds
        $label = 'b'
        $page.Redraw()
        $window.RenderFrame()
        [LabelView]::Builds, (Shown $window)
    }
    'factory-runs-once' = {
        $s = @{ Made = 0 }
        $page = [Page]::new({ [Cell]::Mount[Page]({ $s.Made++; [Page]::new() }) })
        $window = Show $page
        $page.Redraw()
        $window.RenderFrame()
        $s.Made
    }
    'key-moves-a-cell' = {
        $keys = [State[string]]::new('abc')
        $s = @{ Made = '' }
        $mount = { param($key, $s) [Cell]::Mount[Page]({ $s.Made += $key; [Page]::new() }.GetNewClosure(), $key) }
        $window = Show { , [Row]::new(@(foreach ($key in $keys.Value.ToCharArray()) { & $mount $key $s })) }
        foreach ($value in 'cab', 'ab', 'abc') {
            $keys.Value = $value
            $window.RenderFrame()
        }
        $s.Made
    }
    'position-without-a-key' = {
        $names = [State[string]]::new('ab')
        $s = @{ Made = '' }
        $mount = { param($name, $s) [Cell]::Mount[Page]({ $s.Made += $name; [Page]::new() }.GetNewClosure()) }
        $window = Show { , [Row]::new(@(foreach ($name in $names.Value.ToCharArray()) { & $mount $name $s })) }
        foreach ($value in 'ba', 'bac') {
            $names.Value = $value
            $window.RenderFrame()
        }
        $s.Made
    }
    'duplicate-key' = { Error { Show { , [Row]::new([Container]@{ Key = 'a' }, [Container]@{ Key = 'a' }) } } }
    'key-of-the-root' = {
        $s = @{ Made = 0 }
        $key = [State[string]]::new('a')
        $window = Show { Nest ([Container]@{ Key = $key.Value }) ([Cell]::Mount[Page]({ $s.Made++; [Page]::new() })) }
        $key.Value = 'b'
        $window.RenderFrame()
        $s.Made
    }
    'box-kinds-keep-their-children' = {
        $s = @{ Made = 0 }
        $kind = [State[int]]::new(0)
        $window = Show {
            $child = [Cell]::Mount[Page]({ $s.Made++; [Page]::new() })
            switch ($kind.Value) {
                0 { , [Container]::new($child) }
                1 { , [Row]::new($child) }
                2 { , [Column]::new($child) }
                3 { , [Button]::new($child) }
            }
        }
        foreach ($value in 1, 2, 3) {
            $kind.Value = $value
            $window.RenderFrame()
            if ($value -ge 2) { $s.Made }
        }
    }
    'scope-with-a-value' = {
        $s = @{ Builds = 0 }
        $value = 1
        $page = [Page]::new({ [Cell]::Scope[int]($value, { param($v) $s.Builds++; [Text]::new($v) }) })
        $window = Show $page
        $page.Redraw()
        $window.RenderFrame()
        $s.Builds
        $value = 2
        $page.Redraw()
        $window.RenderFrame()
        $s.Builds, (Shown $window)
    }
    'scope-rebuilds-alone' = {
        $state = [State[int]]::new(0)
        $page = [Page]::new({ [Cell]::Scope({ [Text]::new($state.Value) }) })
        $window = Show $page
        $state.Value = 3
        $window.RenderFrame()
        $page.Builds, (Shown $window)
    }
    'context-scope' = {
        $context = [Context[string]]::new('default')
        $window = Show {
            , [Column]::new(
                [Text]@{ Content = $context.Read(); Key = 'a'; AccessibilityName = 'outside' },
                $context.Scope('inside', { [Text]@{ Content = Join $context.Read() $context.HasValue(); AccessibilityName = 'inside' } }))
        }
        $window.Find('Text', 'outside').Value, $window.Find('Text', 'inside').Value
    }
    'context-of-the-window' = {
        $context = [Context[string]]::new()
        $page = [Page]::new({ [Text]::new($context.ReadOrDefault('none')) })
        $window = Show $page
        Shown $window
        $context.Set($window.Window, 'set')
        $window.RenderFrame()
        (Shown $window), $context.HasValue($window.Window)
        $null = $context.Clear($window.Window)
        $window.RenderFrame()
        $context.HasValue($window.Window), (Shown $window), $page.Builds
    }
    'context-without-a-value' = {
        $context = [Context[string]]::new()
        $window = Show { [Text]::new((Error { $context.Read() })) }
        (Shown $window), (Error { $context.Read() }), $context.ReadOrDefault($window.Window, 'given')
    }
    'observe-an-object' = {
        $person = [Person]::new()
        $page = [Page]::new({ [Text]::new([Cell]::Observe($person).GetName()) })
        $window = Show $page
        $person.SetName('Ada')
        $window.RenderFrame()
        (Shown $window), $page.Builds
    }
    'observe-a-list' = {
        $list = [ObservableCollection[string]]::new([string[]] 'a')
        $page = [Page]::new({ [Text]::new([Cell]::ObserveCollection($list).Count) })
        $window = Show $page
        $list.Add('b')
        $window.RenderFrame()
        (Shown $window), $page.Builds
    }
    'error-reaches-the-parent' = {
        $broken = [State[bool]]::new($false)
        $child = [Page]::new({ if ($broken.Value) { throw [FormatException]::new('child') }; [Text]::new('fine') })
        $window = Show ([Page]@{ Content = { [Cell]::Mount[Page]({ $child }) }; OnFailed = { param($failure) [Text]::new($failure.Message) } })
        Shown $window
        $broken.Value = $true
        $window.RenderFrame()
        Shown $window
    }
    'error-in-a-click' = {
        $s = @{ Asked = 0 }
        $page = [Page]::new({ , [Button]@{ OnClick = { throw [FormatException]::new() }; Width = 50; Height = 50 } })
        $page.OnFailed = { param($failure) $s.Asked++; [Text]::new($failure.GetType().Name) }
        $window = Show $page
        Click $window 10 10
        $s.Asked, (Shown $window)
    }
    'error-in-a-timer' = {
        $page = [Page]@{ OnFailed = { param($failure) [Text]::new($failure.Message) } }
        $window = Show $page
        $null = $page.Once(0, { throw [FormatException]::new('timer') })
        $null = Wait $window { $window.Find('Text') }
        Shown $window
    }
    'error-without-a-handler' = {
        $s = @{ Clicks = 0 }
        $window = Show { , [Button]@{ OnClick = { $s.Clicks++; if ($s.Clicks -eq 1) { throw [FormatException]::new() } }; Width = 50; Height = 50 } }
        (Error { Click $window 10 10 }), (Error { Click $window 10 10 }), $s.Clicks
    }
    'error-and-retry' = {
        $broken = $true
        $page = [Page]::new({ if ($broken) { throw [FormatException]::new() }; [Text]::new('works') })
        $page.OnFailed = { [Text]::new('failed') }
        $window = Show $page
        Shown $window
        $broken = $false
        $page.TryAgain()
        $window.RenderFrame()
        Shown $window
    }
    'calls-before-the-mount' = {
        $page = [Page]::new()
        $page.Later({ }), $page.Once(0, { }).IsActive
        Error { $page.Work({ [Task]::CompletedTask }) }
        Error { $page.Window() }
        Error { $page.Life() }
        Error { $page.Redraw() }
    }
    'calls-while-building' = {
        $page = [Page]::new({
            $parts = (Error { $page.Later({ }) }), (Error { $page.Once(0, { }) }), (Error { $page.Work({ [Task]::CompletedTask }) }), (Error { $page.Redraw() }), (Error { $page.Window() })
            [Text]::new((Join @parts))
        })
        Shown (Show $page)
    }
    'state-from-a-thread' = {
        $state = [State[int]]::new(0)
        $null = Show { [Text]::new($state.Value) }
        try { $null = [powershell]::Create().AddScript({ param($state) $ErrorActionPreference = 'Stop'; $state.Value = 1 }).AddArgument($state).Invoke() }
        catch { (Unwrap $_.Exception).GetType().Name }
    }
    'build-follows-an-element' = {
        $button = [ElementHandle]::new()
        $window = Show { , [Column]::new([Button]@{ Handle = $button; Width = 50; Height = 20 }, [Text]::new($button.IsFocused ? 'focused' : 'idle')) }
        $null = $button.Focus()
        $window.RenderFrame()
        Shown $window
    }
    'build-follows-the-window' = {
        $page = [Page]::new({ [Text]::new((N $page.Window().Size.Width)) })
        $window = Show $page
        $window.Resize(250, 100, 250, 100)
        $window.RenderFrame()
        (Shown $window), $page.Builds
    }
    'children-are-copied' = {
        $children = [List[Blob]]::new()
        $children.Add([Text]::new('a'))
        $window = Show { , [Column]@{ Children = $children } }
        $children.Add([Text]::new('b'))
        $window.RenderFrame()
        $null -eq $window.Find('Text', 'b')
    }
    'elements-lock-after-the-build' = {
        $box = [Container]::new()
        $null = Show { , $box }
        Error { $box.Width = 5 }
        Error { $box.Children.Add([Text]::new('a')) }
    }
    'null-from-the-build' = {
        (Error { Show { $null } }) -eq 'NullReferenceException'
        (Error { Show { , [Column]::new([Text]::new('a'), $null) } }) -eq 'NullReferenceException'
    }
}

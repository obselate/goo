Imports System.Collections.ObjectModel
Imports System.Threading

Module Cells
    Public ReadOnly Cases As (Id As String, Run As Func(Of String))() = {
        ("state-rebuilds-readers", Function()
            Dim state = New State(Of Integer)(0)
            Dim reader = New Page(Function() New Text($"{state.Value}")), other = New Page()
            Dim host = Show(Function() New Column(Cell.Mount(Function() reader), Cell.Mount(Function() other)))
            state.Value = 5
            host.RenderFrame()
            Return Join(reader.Builds, other.Builds, Shown(host))
        End Function),
        ("state-equal-value", Function()
            Dim state = New State(Of Integer)(1)
            Dim page = New Page(Function() New Text($"{state.Value}"))
            Dim host = Show(page)
            Dim results = Join(state.Set(1), state.Version, state.Set(2), state.Version)
            host.RenderFrame()
            Return Join(results, page.Builds)
        End Function),
        ("state-notify", Function()
            Dim state = New State(Of List(Of Integer))(New List(Of Integer))
            Dim page = New Page(Function() New Text($"{state.Value.Count}"))
            Dim host = Show(page)
            state.Value.Add(1)
            state.Set(state.Value)
            host.RenderFrame()
            Dim before = page.Builds
            state.Notify()
            host.RenderFrame()
            Return Join(before, page.Builds, Shown(host))
        End Function),
        ("state-comparer", Function()
            Dim state = New State(Of String)("a", StringComparer.OrdinalIgnoreCase)
            Dim same = state.Set("A")
            state.Update(Function(value) value & "b")
            Return Join(same, state.Value)
        End Function),
        ("state-set-while-building", Function()
            Dim state = New State(Of Integer)(0)
            Dim page = New Page(Function() New Text(ErrorOf(Sub() state.Value = 1)))
            Return Join(Shown(Show(page)), state.Value)
        End Function),
        ("state-post", Function()
            Dim state = New State(Of Integer)(0)
            Dim host = Show(Function() New Text($"{state.Value}"))
            state.Post(Sub() state.Value = 7)
            host.RenderFrame()
            Return Shown(host)
        End Function),
        ("click-rebuilds", Function()
            Dim page = New Page()
            Dim host = Show(Function() New Row(Cell.Mount(Function() page)))
            Dim clicked = New Page(Function() New Button(Sub() Return) With {.Width = 50, .Height = 50})
            Dim clicks = Show(clicked)
            Click(clicks, 10, 10)
            Return Join(page.Builds, clicked.Builds)
        End Function),
        ("skip-rebuild", Function()
            Dim page As Page = Nothing
            page = New Page(Function() New Button(Sub() page.Skip()) With {.Width = 50, .Height = 50})
            Click(Show(page), 10, 10)
            Return $"{page.Builds}"
        End Function),
        ("nested-callbacks", Function()
            Dim page As Page = Nothing
            Dim nested = Sub()
                page.Call(Sub() Return)
                page.Redraw()
                page.Call(Sub() Return)
            End Sub
            page = New Page(Function() New Button(nested) With {.Width = 50, .Height = 50})
            Click(Show(page), 10, 10)
            Return $"{page.Builds}"
        End Function),
        ("parent-callback", Function()
            Dim child As Page = Nothing
            Dim count = 0
            Dim add = Sub() count += 1
            Dim makeChild = Function()
                child = New Page(Function() New Button(Sub() child.Call(add)) With {.Width = 50, .Height = 50})
                Return child
            End Function
            Dim parent = New Page(Function() New Column(New Text($"{count}"), Cell.Mount(makeChild)))
            Dim host = Show(parent)
            host.Click(AccessibilityRole.Button)
            Return Join(Shown(host), parent.Builds)
        End Function),
        ("async-click", Function()
            Dim gate = New TaskCompletionSource()
            Dim page = New Page(Function() New Button(Function() gate.Task) With {.Width = 50, .Height = 50})
            Dim host = Show(page)
            Click(host, 10, 10)
            Dim started = page.Builds
            gate.SetResult()
            Wait(host, Function() page.Builds > started)
            Return Join(started, page.Builds)
        End Function),
        ("async-click-error", Function()
            Dim page = New Page(Function() New Button(Function() Task.FromException(New FormatException())) With {.Width = 50, .Height = 50}) With {
                .OnFailed = Function(problem) New Text(problem.GetType().Name)
            }
            Dim host = Show(page)
            Click(host, 10, 10)
            Wait(host, Function() host.Find(AccessibilityRole.Text) IsNot Nothing)
            Return Shown(host)
        End Function),
        ("post-order", Function()
            Dim log = ""
            Dim page = New Page()
            Dim host = Show(page)
            Dim accepted = page.Later(Sub() log &= "a")
            page.Later(Sub() log &= "b")
            log &= "|"
            Frames(host, 2)
            Return Join(accepted, log, page.Builds)
        End Function),
        ("application-post-order", Function()
            Dim log = ""
            Dim host = Show(New Page())
            Application.Post(
                Sub()
                    log &= "a"
                    Application.Post(Sub() log &= "c")
                End Sub)
            Application.Post(Sub() log &= "b")
            Wait(host, Function() log.Length = 3)
            Return log
        End Function),
        ("post-from-a-thread", Function()
            Dim ui = Environment.CurrentManagedThreadId
            Dim ran = 0
            Dim host = Show(New Page())
            Dim worker = New Thread(Sub() Application.Post(Sub() ran = Environment.CurrentManagedThreadId))
            worker.Start()
            worker.Join()
            Wait(host, Function() ran <> 0)
            Return $"{ran = ui}"
        End Function),
        ("invoke-async", Function()
            Dim host = Show(New Page())
            Dim value = Application.InvokeAsync(Function() 42)
            Dim failure = Application.InvokeAsync(Sub() Throw New FormatException())
            Wait(host, Function() value.IsCompleted AndAlso failure.IsCompleted)
            Return Join(value.Result, failure.Exception.InnerException.GetType().Name)
        End Function),
        ("timer-once", Function()
            Dim runs = 0
            Dim page = New Page()
            Dim host = Show(page)
            Dim timer = page.Once(1, Sub() runs += 1)
            Dim before = timer.IsActive
            Wait(host, Function() runs > 0)
            Thread.Sleep(5)
            Frames(host, 2)
            Return Join(before, runs, timer.IsActive, page.Builds)
        End Function),
        ("timer-repeat", Function()
            Dim runs = 0
            Dim page = New Page()
            Dim host = Show(page)
            Dim timer = page.Repeat(1, Sub() runs += 1)
            Dim three = Wait(host, Function() runs >= 3)
            timer.Dispose()
            Dim stopped = runs
            Thread.Sleep(5)
            Frames(host, 2)
            Return Join(three, runs = stopped, timer.IsActive, ErrorOf(Sub() page.Repeat(0, Sub() Return)), ErrorOf(Sub() page.Once(-1, Sub() Return)))
        End Function),
        ("timer-stops-with-its-cell", Function()
            Dim runs = 0
            Dim child = New Page()
            Dim visible = New State(Of Boolean)(True)
            Dim host = Show(Function() If(visible.Value, Cell.Mount(Function() child), New Container()))
            Dim timer = child.Once(1, Sub() runs += 1)
            visible.Value = False
            host.RenderFrame()
            Thread.Sleep(5)
            Frames(host, 2)
            Return Join(runs, timer.IsActive, child.Later(Sub() runs += 1))
        End Function),
        ("window-timers", Function()
            Dim runs = 0
            Dim host = Show(New Page())
            host.Window.After(TimeSpan.Zero, Sub() runs += 1)
            Dim timer = host.Window.Every(TimeSpan.FromMilliseconds(1), Sub() runs += 10)
            Wait(host, Function() runs > 20)
            timer.Dispose()
            Return Join(runs Mod 10, timer.IsActive)
        End Function),
        ("run-cancels-with-its-cell", Function()
            Dim token = CancellationToken.None
            Dim gate = New TaskCompletionSource()
            Dim child = New Page()
            Dim visible = New State(Of Boolean)(True)
            Dim host = Show(Function() If(visible.Value, Cell.Mount(Function() child), New Container()))
            child.Work(
                Function(cancel)
                    token = cancel
                    Return gate.Task
                End Function)
            Dim before = token.IsCancellationRequested
            visible.Value = False
            host.RenderFrame()
            Return Join(before, token.IsCancellationRequested, child.Life.IsCancellationRequested)
        End Function),
        ("run-latest", Function()
            Dim tokens = New List(Of CancellationToken)
            Dim page = New Page()
            Show(page)
            Dim work = Function(cancel As CancellationToken)
                tokens.Add(cancel)
                Return Task.Delay(-1, cancel)
            End Function
            page.Work(work, "search")
            page.Work(work, "search")
            page.Work(work, "other")
            Dim first = page.Newest("list")
            Dim second = page.Newest("list")
            Return Join(tokens(0).IsCancellationRequested, tokens(1).IsCancellationRequested, tokens(2).IsCancellationRequested, first.IsCancellationRequested, second.IsCancellationRequested)
        End Function),
        ("run-background", Function()
            Dim done = New List(Of CancellationToken)
            Dim page = New Page()
            Dim host = Show(page)
            page.Background(AddressOf done.Add)
            Wait(host, Function() page.Builds = 2)
            Return Join(done.Count, page.Builds)
        End Function),
        ("run-error", Function()
            Dim page = New Page() With {.OnFailed = Function(problem) New Text(problem.Message)}
            Dim host = Show(page)
            page.Work(Function(cancel) Task.FromException(New FormatException("late")))
            Wait(host, Function() host.Find(AccessibilityRole.Text) IsNot Nothing)
            Return Shown(host)
        End Function),
        ("mount-order", Function()
            Dim log = New List(Of String)
            Dim visible = New State(Of Boolean)(True)
            Dim make = Function(name As String, content As Func(Of Blob)) New Page(content) With {.OnMounted = Sub() log.Add($"+{name}"), .OnUnmounting = Sub() log.Add($"-{name}")}
            Dim host = Show(Function() If(visible.Value, Cell.Mount(Function() make("parent", Function() Cell.Mount(Function() make("child", Nothing)))), New Container()))
            visible.Value = False
            host.RenderFrame()
            Return Join(log.ToArray())
        End Function),
        ("mounted-sees-the-layout", Function()
            Dim box = New ElementHandle()
            Dim width = 0.0
            Dim page = New Page(Function() New Container With {.Handle = box, .Width = 120}) With {.OnMounted = Sub() width = box.BorderBox.Width}
            Show(page).RenderFrame()
            Return Join(N(width), page.Builds)
        End Function),
        ("dispose-on-unmount", Function()
            Dim child = New DisposableCell()
            Dim visible = New State(Of Boolean)(True)
            Dim host = Show(Function() If(visible.Value, Cell.Mount(Function() child), New Container()))
            Dim before = child.Disposed
            visible.Value = False
            host.RenderFrame()
            Return Join(before, child.Disposed)
        End Function),
        ("props-decide-the-rebuild", Function()
            LabelCell.Log = ""
            Dim props = "a"
            Dim page = New Page(Function() Cell.Mount(Of String, LabelCell)(props))
            Dim host = Show(page)
            page.Redraw()
            host.RenderFrame()
            props = "b"
            page.Redraw()
            host.RenderFrame()
            Return Join(LabelCell.Log, Shown(host))
        End Function),
        ("view-skips-equal-values", Function()
            LabelView.Builds = 0
            Dim label = "a"
            Dim page = New Page(Function() New LabelView(label))
            Dim host = Show(page)
            page.Redraw()
            host.RenderFrame()
            Dim same = LabelView.Builds
            label = "b"
            page.Redraw()
            host.RenderFrame()
            Return Join(same, LabelView.Builds, Shown(host))
        End Function),
        ("factory-runs-once", Function()
            Dim made = 0
            Dim make = Function()
                made += 1
                Return New Page()
            End Function
            Dim page = New Page(Function() Cell.Mount(make))
            Dim host = Show(page)
            page.Redraw()
            host.RenderFrame()
            Return $"{made}"
        End Function),
        ("key-moves-a-cell", Function()
            Dim keys = New State(Of String)("abc")
            Dim made = ""
            Dim mount = Function(key As Char) Cell.Mount(
                Function()
                    made &= key
                    Return New Page()
                End Function, key.ToString())
            Dim host = Show(Function() New Row(keys.Value.Select(mount).ToArray()))
            keys.Value = "cab"
            host.RenderFrame()
            keys.Value = "ab"
            host.RenderFrame()
            keys.Value = "abc"
            host.RenderFrame()
            Return made
        End Function),
        ("position-without-a-key", Function()
            Dim names = New State(Of String)("ab")
            Dim made = ""
            Dim mount = Function(name As Char) Cell.Mount(
                Function()
                    made &= name
                    Return New Page()
                End Function)
            Dim host = Show(Function() New Row(names.Value.Select(mount).ToArray()))
            names.Value = "ba"
            host.RenderFrame()
            names.Value = "bac"
            host.RenderFrame()
            Return made
        End Function),
        ("duplicate-key", Function() ErrorOf(Sub() Show(Function() New Row(New Container With {.Key = "a"}, New Container With {.Key = "a"})))),
        ("key-of-the-root", Function()
            Dim made = 0
            Dim key = New State(Of String)("a")
            Dim make = Function()
                made += 1
                Return New Page()
            End Function
            Dim host = Show(Function() New Container(Cell.Mount(make)) With {.Key = key.Value})
            key.Value = "b"
            host.RenderFrame()
            Return $"{made}"
        End Function),
        ("box-kinds-keep-their-children", Function()
            Dim made = 0
            Dim kind = New State(Of Integer)(0)
            Dim make = Function()
                made += 1
                Return New Page()
            End Function
            Dim host = Show(
                Function()
                    Dim child = Cell.Mount(make)
                    Select Case kind.Value
                        Case 0 : Return New Container(child)
                        Case 1 : Return New Row(child)
                        Case 2 : Return New Column(child)
                        Case Else : Return New Button(child)
                    End Select
                End Function)
            kind.Value = 1
            host.RenderFrame()
            kind.Value = 2
            host.RenderFrame()
            Dim boxes = made
            kind.Value = 3
            host.RenderFrame()
            Return Join(boxes, made)
        End Function),
        ("scope-with-a-value", Function()
            Dim builds = 0
            Dim value = 1
            Dim build = Function(v As Integer)
                builds += 1
                Return New Text($"{v}")
            End Function
            Dim page = New Page(Function() Cell.Scope(value, build))
            Dim host = Show(page)
            page.Redraw()
            host.RenderFrame()
            Dim same = builds
            value = 2
            page.Redraw()
            host.RenderFrame()
            Return Join(same, builds, Shown(host))
        End Function),
        ("scope-rebuilds-alone", Function()
            Dim state = New State(Of Integer)(0)
            Dim page = New Page(Function() Cell.Scope(Function() New Text($"{state.Value}")))
            Dim host = Show(page)
            state.Value = 3
            host.RenderFrame()
            Return Join(page.Builds, Shown(host))
        End Function),
        ("context-scope", Function()
            Dim context = New Context(Of String)("default")
            Dim host = Show(Function() New Column(
                New Text(context.Read()) With {.Key = "a", .AccessibilityName = "outside"},
                context.Scope("inside", Function() New Text(Join(context.Read(), context.HasValue())) With {.AccessibilityName = "inside"})))
            Return Join(host.Find(AccessibilityRole.Text, "outside").Value, host.Find(AccessibilityRole.Text, "inside").Value)
        End Function),
        ("context-of-the-window", Function()
            Dim context = New Context(Of String)
            Dim page = New Page(Function() New Text(context.ReadOrDefault("none")))
            Dim host = Show(page)
            Dim before = Shown(host)
            context.Set(host.Window, "set")
            host.RenderFrame()
            Dim after = Shown(host)
            Dim has = context.HasValue(host.Window)
            context.Clear(host.Window)
            host.RenderFrame()
            Return Join(before, after, has, context.HasValue(host.Window), Shown(host), page.Builds)
        End Function),
        ("context-without-a-value", Function()
            Dim context = New Context(Of String)
            Dim host = Show(Function() New Text(ErrorOf(Sub() context.Read())))
            Return Join(Shown(host), ErrorOf(Sub() context.Read()), context.ReadOrDefault(host.Window, "given"))
        End Function),
        ("observe-an-object", Function()
            Dim person = New Person()
            Dim page = New Page(Function() New Text(Cell.Observe(person).Name))
            Dim host = Show(page)
            person.Name = "Ada"
            host.RenderFrame()
            Return Join(Shown(host), page.Builds)
        End Function),
        ("observe-a-list", Function()
            Dim list = New ObservableCollection(Of String) From {"a"}
            Dim page = New Page(Function() New Text($"{Cell.ObserveCollection(list).Count}"))
            Dim host = Show(page)
            list.Add("b")
            host.RenderFrame()
            Return Join(Shown(host), page.Builds)
        End Function),
        ("error-reaches-the-parent", Function()
            Dim broken = New State(Of Boolean)(False)
            Dim child = Function()
                If broken.Value Then Throw New FormatException("child")
                Return New Text("fine")
            End Function
            Dim parent = New Page(Function() Cell.Mount(Function() New Page(child))) With {.OnFailed = Function(problem) New Text(problem.Message)}
            Dim host = Show(parent)
            Dim before = Shown(host)
            broken.Value = True
            host.RenderFrame()
            Return Join(before, Shown(host))
        End Function),
        ("error-in-a-click", Function()
            Dim asked = 0
            Dim page = New Page(Function() New Button(Sub() Throw New FormatException()) With {.Width = 50, .Height = 50}) With {
                .OnFailed = Function(problem)
                    asked += 1
                    Return New Text(problem.GetType().Name)
                End Function
            }
            Dim host = Show(page)
            Click(host, 10, 10)
            Return Join(asked, Shown(host))
        End Function),
        ("error-in-a-timer", Function()
            Dim page = New Page() With {.OnFailed = Function(problem) New Text(problem.Message)}
            Dim host = Show(page)
            page.Once(0, Sub() Throw New FormatException("timer"))
            Wait(host, Function() host.Find(AccessibilityRole.Text) IsNot Nothing)
            Return Shown(host)
        End Function),
        ("error-without-a-handler", Function()
            Dim clicks = 0
            Dim failFirst = Sub()
                clicks += 1
                If clicks = 1 Then Throw New FormatException()
            End Sub
            Dim host = Show(Function() New Button(failFirst) With {.Width = 50, .Height = 50})
            Return Join(ErrorOf(Sub() Click(host, 10, 10)), ErrorOf(Sub() Click(host, 10, 10)), clicks)
        End Function),
        ("error-and-retry", Function()
            Dim broken = True
            Dim build = Function()
                If broken Then Throw New FormatException()
                Return New Text("works")
            End Function
            Dim page = New Page(build) With {.OnFailed = Function(problem) New Text("failed")}
            Dim host = Show(page)
            Dim before = Shown(host)
            broken = False
            page.TryAgain()
            host.RenderFrame()
            Return Join(before, Shown(host))
        End Function),
        ("calls-before-the-mount", Function()
            Dim page = New Page()
            Return Join(page.Later(Sub() Return), page.Once(0, Sub() Return).IsActive, ErrorOf(Sub() page.Work(Function(cancel) Task.CompletedTask)), ErrorOf(Function() page.Window), ErrorOf(Function() page.Life), ErrorOf(AddressOf page.Redraw))
        End Function),
        ("calls-while-building", Function()
            Dim page As Page = Nothing
            page = New Page(Function() New Text(Join(ErrorOf(Sub() page.Later(Sub() Return)), ErrorOf(Sub() page.Once(0, Sub() Return)), ErrorOf(Sub() page.Work(Function(cancel) Task.CompletedTask)), ErrorOf(AddressOf page.Redraw), ErrorOf(Function() page.Window))))
            Return Shown(Show(page))
        End Function),
        ("state-from-a-thread", Function()
            Dim state = New State(Of Integer)(0)
            Show(Function() New Text($"{state.Value}"))
            Dim problem = ""
            Dim worker = New Thread(Sub() problem = ErrorOf(Sub() state.Value = 1))
            worker.Start()
            worker.Join()
            Return problem
        End Function),
        ("build-follows-an-element", Function()
            Dim button = New ElementHandle()
            Dim page = New Page(Function() New Column(New Button With {.Handle = button, .Width = 50, .Height = 20}, New Text(If(button.IsFocused, "focused", "idle"))))
            Dim host = Show(page)
            button.Focus()
            host.RenderFrame()
            Return Shown(host)
        End Function),
        ("build-follows-the-window", Function()
            Dim page As Page = Nothing
            page = New Page(Function() New Text(N(page.Window.Size.Width)))
            Dim host = Show(page)
            host.Resize(250, 100, 250, 100)
            host.RenderFrame()
            Return Join(Shown(host), page.Builds)
        End Function),
        ("children-are-copied", Function()
            Dim children = New List(Of Blob) From {New Text("a")}
            Dim page = New Page(Function() New Column With {.Children = children})
            Dim host = Show(page)
            children.Add(New Text("b"))
            host.RenderFrame()
            Return $"{host.Find(AccessibilityRole.Text, "b") Is Nothing}"
        End Function),
        ("elements-lock-after-the-build", Function()
            Dim box = New Container()
            Show(Function() box)
            Return Join(ErrorOf(Sub() box.Width = 5), ErrorOf(Sub() box.Children.Add(New Text("a"))))
        End Function),
        ("null-from-the-build", Function() Join(ErrorOf(Sub() Show(Function() Nothing)) = "NullReferenceException", ErrorOf(Sub() Show(Function() New Column(New Text("a"), Nothing))) = "NullReferenceException"))
    }
End Module

NotInheritable Class DisposableCell
    Inherits Page
    Implements IDisposable

    Public Disposed As Boolean

    Public Sub Dispose() Implements IDisposable.Dispose
        Disposed = True
    End Sub
End Class

NotInheritable Class LabelCell
    Inherits Cell(Of String)

    Public Shared Log As String = ""

    Protected Overrides Sub PropsChanged(previous As String)
        Log &= $"{If(previous, "nothing")}>{Props} "
    End Sub

    Protected Overrides Function Build() As Blob
        Log &= "build "
        Return New Text(Props)
    End Function
End Class

NotInheritable Class LabelView
    Inherits View

    Public Shared Builds As Integer
    Private ReadOnly label As String

    Sub New(label As String)
        Me.label = label
    End Sub

    Protected Overrides Function ShouldRebuild(previous As View) As Boolean
        Return TryCast(previous, LabelView)?.label <> label
    End Function

    Protected Overrides Function Build() As Blob
        Builds += 1
        Return New Text(label)
    End Function
End Class

NotInheritable Class Person
    Implements ComponentModel.INotifyPropertyChanged

    Private chosen As String = "nobody"

    Public Event PropertyChanged As ComponentModel.PropertyChangedEventHandler Implements ComponentModel.INotifyPropertyChanged.PropertyChanged

    Public Property Name As String
        Get
            Return chosen
        End Get
        Set
            chosen = Value
            RaiseEvent PropertyChanged(Me, New ComponentModel.PropertyChangedEventArgs(NameOf(Name)))
        End Set
    End Property
End Class

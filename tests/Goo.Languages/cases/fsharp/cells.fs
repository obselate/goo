module Cells

// A Page that uses itself while it builds is a recursive value.
#nowarn "40"

open System
open System.Collections.Generic
open System.Collections.ObjectModel
open System.ComponentModel
open System.Threading
open System.Threading.Tasks
open Goo
open type Kit

type DisposableCell() =
    inherit Page()
    member val Disposed = false with get, set
    interface IDisposable with
        member this.Dispose() = this.Disposed <- true

type LabelCell() =
    inherit Cell<string>()
    static member val Log = "" with get, set

    override this.PropsChanged previous =
        let previous = if isNull previous then "nothing" else previous
        LabelCell.Log <- LabelCell.Log + $"{previous}>{this.Props} "

    override this.Build() =
        LabelCell.Log <- LabelCell.Log + "build "
        Text this.Props

type LabelView(label: string) =
    inherit View()
    static member val Builds = 0 with get, set
    member _.Label = label

    override _.ShouldRebuild previous =
        match previous with
        | :? LabelView as view -> view.Label <> label
        | _ -> true

    override _.Build() =
        LabelView.Builds <- LabelView.Builds + 1
        Text label

type Person() =
    let mutable name = "nobody"
    let changed = Event<PropertyChangedEventHandler, PropertyChangedEventArgs>()

    interface INotifyPropertyChanged with
        [<CLIEvent>]
        member _.PropertyChanged = changed.Publish

    member this.Name
        with get () = name
        and set value =
            name <- value
            changed.Trigger(this, PropertyChangedEventArgs "Name")

let cases : (string * (unit -> string)) list = [
    "state-rebuilds-readers", fun () ->
        let state = State<int> 0
        let reader = Page(fun () -> Text $"{state.Value}")
        let other = Page()
        let host = Show(fun () -> Column(Cell.Mount<Page>(fun () -> reader), Cell.Mount<Page>(fun () -> other)))
        state.Value <- 5
        host.RenderFrame()
        Join(reader.Builds, other.Builds, Shown host)
    "state-equal-value", fun () ->
        let state = State<int> 1
        let page = Page(fun () -> Text $"{state.Value}")
        let host = ShowCell page
        let results = Join(state.Set 1, state.Version, state.Set 2, state.Version)
        host.RenderFrame()
        Join(results, page.Builds)
    "state-notify", fun () ->
        let state = State<List<int>>(List())
        let page = Page(fun () -> Text $"{state.Value.Count}")
        let host = ShowCell page
        state.Value.Add 1
        state.Set state.Value |> ignore
        host.RenderFrame()
        let before = page.Builds
        state.Notify()
        host.RenderFrame()
        Join(before, page.Builds, Shown host)
    "state-comparer", fun () ->
        let state = State<string>("a", StringComparer.OrdinalIgnoreCase)
        let same = state.Set "A"
        state.Update(fun value -> value + "b")
        Join(same, state.Value)
    "state-set-while-building", fun () ->
        let state = State<int> 0
        let page = Page(fun () -> Text(Error(fun () -> state.Value <- 1)))
        Join(Shown(ShowCell page), state.Value)
    "state-post", fun () ->
        let state = State<int> 0
        let host = Show(fun () -> Text $"{state.Value}")
        state.Post(fun () -> state.Value <- 7)
        host.RenderFrame()
        Shown host
    "click-rebuilds", fun () ->
        let page = Page()
        Show(fun () -> Row(Cell.Mount<Page>(fun () -> page))) |> ignore
        let clicked = Page(fun () -> Button((fun () -> ()), Width = 50, Height = 50))
        Click(ShowCell clicked, 10, 10)
        Join(page.Builds, clicked.Builds)
    "skip-rebuild", fun () ->
        let rec page: Page = Page(fun () -> Button((fun () -> page.Skip()), Width = 50, Height = 50))
        Click(ShowCell page, 10, 10)
        $"{page.Builds}"
    "nested-callbacks", fun () ->
        let nothing () = ()
        let rec page: Page = Page(fun () -> Button((fun () -> page.Call nothing; page.Redraw(); page.Call nothing), Width = 50, Height = 50))
        Click(ShowCell page, 10, 10)
        $"{page.Builds}"
    "parent-callback", fun () ->
        let count = ref 0
        let add () = count.Value <- count.Value + 1
        let rec child: Page = Page(fun () -> Button((fun () -> child.Call add), Width = 50, Height = 50))
        let parent = Page(fun () -> Column(Text $"{count.Value}", Cell.Mount<Page>(fun () -> child)))
        let host = ShowCell parent
        host.Click AccessibilityRole.Button
        Join(Shown host, parent.Builds)
    "async-click", fun () ->
        let gate = TaskCompletionSource()
        let page = Page(fun () -> Button((fun () -> gate.Task), Width = 50, Height = 50))
        let host = ShowCell page
        Click(host, 10, 10)
        let started = page.Builds
        gate.SetResult()
        Wait(host, fun () -> page.Builds > started) |> ignore
        Join(started, page.Builds)
    "async-click-error", fun () ->
        let page = Page((fun () -> Button((fun () -> Task.FromException(FormatException())), Width = 50, Height = 50)), OnFailed = (fun error -> Text(error.GetType().Name)))
        let host = ShowCell page
        Click(host, 10, 10)
        Wait(host, fun () -> not (isNull (host.Find AccessibilityRole.Text))) |> ignore
        Shown host
    "post-order", fun () ->
        let log = ref ""
        let page = Page()
        let host = ShowCell page
        let accepted = page.Later(fun () -> log.Value <- log.Value + "a")
        page.Later(fun () -> log.Value <- log.Value + "b") |> ignore
        log.Value <- log.Value + "|"
        Frames(host, 2)
        Join(accepted, log.Value, page.Builds)
    "application-post-order", fun () ->
        let log = ref ""
        let host = ShowCell(Page())
        Application.Post(fun () ->
            log.Value <- log.Value + "a"
            Application.Post(fun () -> log.Value <- log.Value + "c") |> ignore) |> ignore
        Application.Post(fun () -> log.Value <- log.Value + "b") |> ignore
        Wait(host, fun () -> log.Value.Length = 3) |> ignore
        log.Value
    "post-from-a-thread", fun () ->
        let ui = Environment.CurrentManagedThreadId
        let ran = ref 0
        let host = ShowCell(Page())
        let thread = Thread(fun () -> Application.Post(fun () -> ran.Value <- Environment.CurrentManagedThreadId) |> ignore)
        thread.Start()
        thread.Join()
        Wait(host, fun () -> ran.Value <> 0) |> ignore
        $"{ran.Value = ui}"
    "invoke-async", fun () ->
        let host = ShowCell(Page())
        let value = Application.InvokeAsync(fun () -> 42)
        let failure = Application.InvokeAsync(Action(fun () -> raise (FormatException())))
        Wait(host, fun () -> value.IsCompleted && failure.IsCompleted) |> ignore
        Join(value.Result, failure.Exception.InnerException.GetType().Name)
    "timer-once", fun () ->
        let runs = ref 0
        let page = Page()
        let host = ShowCell page
        let timer = page.Once(1, fun () -> runs.Value <- runs.Value + 1)
        let before = timer.IsActive
        Wait(host, fun () -> runs.Value > 0) |> ignore
        Thread.Sleep 5
        Frames(host, 2)
        Join(before, runs.Value, timer.IsActive, page.Builds)
    "timer-repeat", fun () ->
        let runs = ref 0
        let page = Page()
        let host = ShowCell page
        let timer = page.Repeat(1, fun () -> runs.Value <- runs.Value + 1)
        let three = Wait(host, fun () -> runs.Value >= 3)
        timer.Dispose()
        let stopped = runs.Value
        Thread.Sleep 5
        Frames(host, 2)
        Join(three, runs.Value = stopped, timer.IsActive, Error(fun () -> page.Repeat(0, fun () -> ())), Error(fun () -> page.Once(-1, fun () -> ())))
    "timer-stops-with-its-cell", fun () ->
        let runs = ref 0
        let run () = runs.Value <- runs.Value + 1
        let child = Page()
        let shown = State<bool> true
        let host = Show(fun () -> if shown.Value then Cell.Mount<Page>(fun () -> child) else Container())
        let timer = child.Once(1, run)
        shown.Value <- false
        host.RenderFrame()
        Thread.Sleep 5
        Frames(host, 2)
        Join(runs.Value, timer.IsActive, child.Later run)
    "window-timers", fun () ->
        let runs = ref 0
        let host = ShowCell(Page())
        host.Window.After(TimeSpan.Zero, fun () -> runs.Value <- runs.Value + 1) |> ignore
        let timer = host.Window.Every(TimeSpan.FromMilliseconds 1L, fun () -> runs.Value <- runs.Value + 10)
        Wait(host, fun () -> runs.Value > 20) |> ignore
        timer.Dispose()
        Join(runs.Value % 10, timer.IsActive)
    "run-cancels-with-its-cell", fun () ->
        let token = ref CancellationToken.None
        let gate = TaskCompletionSource()
        let child = Page()
        let shown = State<bool> true
        let host = Show(fun () -> if shown.Value then Cell.Mount<Page>(fun () -> child) else Container())
        child.Work(fun cancel -> token.Value <- cancel; gate.Task)
        let before = token.Value.IsCancellationRequested
        shown.Value <- false
        host.RenderFrame()
        Join(before, token.Value.IsCancellationRequested, child.Life.IsCancellationRequested)
    "run-latest", fun () ->
        let tokens = List<CancellationToken>()
        let work (cancel: CancellationToken) = tokens.Add cancel; Task.Delay(-1, cancel)
        let page = Page()
        ShowCell page |> ignore
        page.Work(work, "search")
        page.Work(work, "search")
        page.Work(work, "other")
        let first = page.Newest "list"
        let second = page.Newest "list"
        Join(tokens[0].IsCancellationRequested, tokens[1].IsCancellationRequested, tokens[2].IsCancellationRequested, first.IsCancellationRequested, second.IsCancellationRequested)
    "run-background", fun () ->
        let tokens = List<CancellationToken>()
        let page = Page()
        let host = ShowCell page
        page.Background(fun cancel -> tokens.Add cancel)
        Wait(host, fun () -> page.Builds = 2) |> ignore
        Join(tokens.Count, page.Builds)
    "run-error", fun () ->
        let page = Page(OnFailed = (fun error -> Text error.Message))
        let host = ShowCell page
        page.Work(fun _ -> Task.FromException(FormatException "late"))
        Wait(host, fun () -> not (isNull (host.Find AccessibilityRole.Text))) |> ignore
        Shown host
    "mount-order", fun () ->
        let log = List<string>()
        let shown = State<bool> true
        let make name build = Page(build, OnMounted = (fun () -> log.Add $"+{name}"), OnUnmounting = (fun () -> log.Add $"-{name}"))
        let child () = make "child" (fun () -> Container())
        let parent () = make "parent" (fun () -> Cell.Mount<Page> child)
        let host = Show(fun () -> if shown.Value then Cell.Mount<Page> parent else Container())
        shown.Value <- false
        host.RenderFrame()
        String.Join(" ", log)
    "mounted-sees-the-layout", fun () ->
        let box = ElementHandle()
        let width = ref 0.0
        let page = Page((fun () -> Container(Handle = box, Width = 120)), OnMounted = (fun () -> width.Value <- box.BorderBox.Width))
        ShowCell(page).RenderFrame()
        Join(N width.Value, page.Builds)
    "dispose-on-unmount", fun () ->
        let child = new DisposableCell()
        let shown = State<bool> true
        let host = Show(fun () -> if shown.Value then Cell.Mount<DisposableCell>(fun () -> child) else Container())
        let before = child.Disposed
        shown.Value <- false
        host.RenderFrame()
        Join(before, child.Disposed)
    "props-decide-the-rebuild", fun () ->
        LabelCell.Log <- ""
        let props = ref "a"
        let page = Page(fun () -> Cell.Mount<string, LabelCell> props.Value)
        let host = ShowCell page
        page.Redraw()
        host.RenderFrame()
        props.Value <- "b"
        page.Redraw()
        host.RenderFrame()
        Join(LabelCell.Log, Shown host)
    "view-skips-equal-values", fun () ->
        LabelView.Builds <- 0
        let label = ref "a"
        let page = Page(fun () -> LabelView label.Value)
        let host = ShowCell page
        page.Redraw()
        host.RenderFrame()
        let same = LabelView.Builds
        label.Value <- "b"
        page.Redraw()
        host.RenderFrame()
        Join(same, LabelView.Builds, Shown host)
    "factory-runs-once", fun () ->
        let made = ref 0
        let page = Page(fun () -> Cell.Mount<Page>(fun () -> made.Value <- made.Value + 1; Page()))
        let host = ShowCell page
        page.Redraw()
        host.RenderFrame()
        $"{made.Value}"
    "key-moves-a-cell", fun () ->
        let keys = State<string> "abc"
        let made = ref ""
        let host = Show(fun () -> Row [| for key in keys.Value -> Cell.Mount<Page>((fun () -> made.Value <- $"{made.Value}{key}"; Page()), string key) |])
        keys.Value <- "cab"
        host.RenderFrame()
        keys.Value <- "ab"
        host.RenderFrame()
        keys.Value <- "abc"
        host.RenderFrame()
        made.Value
    "position-without-a-key", fun () ->
        let names = State<string> "ab"
        let made = ref ""
        let host = Show(fun () -> Row [| for name in names.Value -> Cell.Mount<Page>(fun () -> made.Value <- $"{made.Value}{name}"; Page()) |])
        names.Value <- "ba"
        host.RenderFrame()
        names.Value <- "bac"
        host.RenderFrame()
        made.Value
    "duplicate-key", fun () -> Error(fun () -> Show(fun () -> Row(Container(Key = "a"), Container(Key = "a"))))
    "key-of-the-root", fun () ->
        let made = ref 0
        let key = State<string> "a"
        let host = Show(fun () -> Container(Cell.Mount<Page>(fun () -> made.Value <- made.Value + 1; Page()), Key = key.Value))
        key.Value <- "b"
        host.RenderFrame()
        $"{made.Value}"
    "box-kinds-keep-their-children", fun () ->
        let made = ref 0
        let kind = State<int> 0
        let host = Show(fun () ->
            let child = Cell.Mount<Page>(fun () -> made.Value <- made.Value + 1; Page())
            match kind.Value with
            | 0 -> Container child
            | 1 -> Row child
            | 2 -> Column child
            | _ -> Button child)
        kind.Value <- 1
        host.RenderFrame()
        kind.Value <- 2
        host.RenderFrame()
        let boxes = made.Value
        kind.Value <- 3
        host.RenderFrame()
        Join(boxes, made.Value)
    "scope-with-a-value", fun () ->
        let builds = ref 0
        let value = ref 1
        let page = Page(fun () -> Cell.Scope(value.Value, fun v -> builds.Value <- builds.Value + 1; Text $"{v}" :> Blob))
        let host = ShowCell page
        page.Redraw()
        host.RenderFrame()
        let same = builds.Value
        value.Value <- 2
        page.Redraw()
        host.RenderFrame()
        Join(same, builds.Value, Shown host)
    "scope-rebuilds-alone", fun () ->
        let state = State<int> 0
        let page = Page(fun () -> Cell.Scope(fun () -> Text $"{state.Value}"))
        let host = ShowCell page
        state.Value <- 3
        host.RenderFrame()
        Join(page.Builds, Shown host)
    "context-scope", fun () ->
        let context = Context<string> "default"
        let host = Show(fun () ->
            Column(
                Text(context.Read(), Key = "a", AccessibilityName = "outside"),
                context.Scope("inside", fun () -> Text(Join(context.Read(), context.HasValue()), AccessibilityName = "inside"))))
        Join(host.Find(AccessibilityRole.Text, "outside").Value, host.Find(AccessibilityRole.Text, "inside").Value)
    "context-of-the-window", fun () ->
        let context = Context<string>()
        let page = Page(fun () -> Text(context.ReadOrDefault "none"))
        let host = ShowCell page
        let before = Shown host
        context.Set(host.Window, "set")
        host.RenderFrame()
        let after = Shown host
        let has = context.HasValue host.Window
        context.Clear host.Window |> ignore
        host.RenderFrame()
        Join(before, after, has, context.HasValue host.Window, Shown host, page.Builds)
    "context-without-a-value", fun () ->
        let context = Context<string>()
        let host = Show(fun () -> Text(Error(fun () -> context.Read())))
        Join(Shown host, Error(fun () -> context.Read()), context.ReadOrDefault(host.Window, "given"))
    "observe-an-object", fun () ->
        let person = Person()
        let page = Page(fun () -> Text(Cell.Observe(person).Name))
        let host = ShowCell page
        person.Name <- "Ada"
        host.RenderFrame()
        Join(Shown host, page.Builds)
    "observe-a-list", fun () ->
        let list = ObservableCollection [ "a" ]
        let page = Page(fun () -> Text $"{Cell.ObserveCollection(list).Count}")
        let host = ShowCell page
        list.Add "b"
        host.RenderFrame()
        Join(Shown host, page.Builds)
    "error-reaches-the-parent", fun () ->
        let broken = State<bool> false
        let child () = Page(fun () -> if broken.Value then raise (FormatException "child") else Text "fine")
        let parent = Page((fun () -> Cell.Mount<Page> child), OnFailed = (fun error -> Text error.Message))
        let host = ShowCell parent
        let before = Shown host
        broken.Value <- true
        host.RenderFrame()
        Join(before, Shown host)
    "error-in-a-click", fun () ->
        let asked = ref 0
        let click () : unit = raise (FormatException())
        let page = Page((fun () -> Button(click, Width = 50, Height = 50)), OnFailed = (fun error -> asked.Value <- asked.Value + 1; Text(error.GetType().Name)))
        let host = ShowCell page
        Click(host, 10, 10)
        Join(asked.Value, Shown host)
    "error-in-a-timer", fun () ->
        let page = Page(OnFailed = (fun error -> Text error.Message))
        let host = ShowCell page
        page.Once(0, fun () -> raise (FormatException "timer")) |> ignore
        Wait(host, fun () -> not (isNull (host.Find AccessibilityRole.Text))) |> ignore
        Shown host
    "error-without-a-handler", fun () ->
        let clicks = ref 0
        let click () =
            clicks.Value <- clicks.Value + 1
            if clicks.Value = 1 then raise (FormatException())
        let host = Show(fun () -> Button(click, Width = 50, Height = 50))
        Join(Error(fun () -> Click(host, 10, 10)), Error(fun () -> Click(host, 10, 10)), clicks.Value)
    "error-and-retry", fun () ->
        let broken = ref true
        let page = Page((fun () -> if broken.Value then raise (FormatException()) else Text "works"), OnFailed = (fun _ -> Text "failed"))
        let host = ShowCell page
        let before = Shown host
        broken.Value <- false
        page.TryAgain()
        host.RenderFrame()
        Join(before, Shown host)
    "calls-before-the-mount", fun () ->
        let page = Page()
        Join(page.Later(fun () -> ()), page.Once(0, fun () -> ()).IsActive, Error(fun () -> page.Work(fun _ -> Task.CompletedTask)), Error(fun () -> page.Window), Error(fun () -> page.Life), Error page.Redraw)
    "calls-while-building", fun () ->
        let rec page: Page =
            Page(fun () -> Text(Join(Error(fun () -> page.Later(fun () -> ())), Error(fun () -> page.Once(0, fun () -> ())), Error(fun () -> page.Work(fun _ -> Task.CompletedTask)), Error page.Redraw, Error(fun () -> page.Window))))
        Shown(ShowCell page)
    "state-from-a-thread", fun () ->
        let state = State<int> 0
        Show(fun () -> Text $"{state.Value}") |> ignore
        let error = ref ""
        let thread = Thread(fun () -> error.Value <- Error(fun () -> state.Value <- 1))
        thread.Start()
        thread.Join()
        error.Value
    "build-follows-an-element", fun () ->
        let button = ElementHandle()
        let page = Page(fun () -> Column(Button(Handle = button, Width = 50, Height = 20), Text(if button.IsFocused then "focused" else "idle")))
        let host = ShowCell page
        button.Focus() |> ignore
        host.RenderFrame()
        Shown host
    "build-follows-the-window", fun () ->
        let rec page: Page = Page(fun () -> Text(N page.Window.Size.Width))
        let host = ShowCell page
        host.Resize(250, 100, 250, 100)
        host.RenderFrame()
        Join(Shown host, page.Builds)
    "children-are-copied", fun () ->
        let children = List<Blob> [ Text "a" :> Blob ]
        let page = Page(fun () -> Column(Children = children))
        let host = ShowCell page
        children.Add(Text "b")
        host.RenderFrame()
        Join(isNull (host.Find(AccessibilityRole.Text, "b")))
    "elements-lock-after-the-build", fun () ->
        let box = Container()
        Show(fun () -> box) |> ignore
        Join(Error(fun () -> box.Width <- 5), Error(fun () -> box.Children.Add(Text "a")))
    "null-from-the-build", fun () ->
        Join(Error(fun () -> Show(fun () -> null)) = "NullReferenceException", Error(fun () -> Show(fun () -> Column(Text "a", null))) = "NullReferenceException")
]

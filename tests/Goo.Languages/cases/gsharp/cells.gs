package GooCases

import Container = Goo.Container
import Goo
import System
import System.Collections.Generic
import System.Collections.ObjectModel
import System.ComponentModel
import System.Linq
import System.Threading
import System.Threading.Tasks

shared class Cells {
    let Cases [](string, Func[string]) = [](string, Func[string]){
        ("state-rebuilds-readers", () -> {
            let state = State[int32](0)
            let reader = Page(() -> Text("${state.Value}"))
            let other = Page{}
            let host = Show(() -> Column(Cell.Mount(() -> reader), Cell.Mount(() -> other)))
            state.Value = 5
            host.RenderFrame()
            return Join(reader.Builds, other.Builds, Shown(host))
        }),
        ("state-equal-value", () -> {
            let state = State[int32](1)
            let page = Page(() -> Text("${state.Value}"))
            let host = Show(page)
            let results = Join(state.Set(1), state.Version, state.Set(2), state.Version)
            host.RenderFrame()
            return Join(results, page.Builds)
        }),
        ("state-notify", () -> {
            let state = State[List[int32]](List[int32]{})
            let page = Page(() -> Text("${state.Value.Count}"))
            let host = Show(page)
            state.Value.Add(1)
            state.Set(state.Value)
            host.RenderFrame()
            let before = page.Builds
            state.Notify()
            host.RenderFrame()
            return Join(before, page.Builds, Shown(host))
        }),
        ("state-comparer", () -> {
            let state = State[string]("a", StringComparer.OrdinalIgnoreCase)
            let same = state.Set("A")
            state.Update(value -> value + "b")
            return Join(same, state.Value)
        }),
        ("state-set-while-building", () -> {
            let state = State[int32](0)
            let page = Page(() -> Text(Error(() -> state.Value = 1)))
            return Join(Shown(Show(page)), state.Value)
        }),
        ("state-post", () -> {
            let state = State[int32](0)
            let host = Show(() -> Text("${state.Value}"))
            state.Post(() -> state.Value = 7)
            host.RenderFrame()
            return Shown(host)
        }),
        ("click-rebuilds", () -> {
            let page = Page{}
            let host = Show(() -> Row(Cell.Mount(() -> page)))
            let clicked = Page(() -> Button(() -> { }){ Width = 50, Height = 50 })
            let clicks = Show(clicked)
            Click(clicks, 10, 10)
            return Join(page.Builds, clicked.Builds)
        }),
        ("skip-rebuild", () -> {
            var page = default(Page)
            page = Page(() -> Button(() -> page.Skip()){ Width = 50, Height = 50 })
            Click(Show(page), 10, 10)
            return "${page.Builds}"
        }),
        ("nested-callbacks", () -> {
            var page = default(Page)
            page = Page(() -> Button(() -> {
                page.Call(() -> { })
                page.Redraw()
                page.Call(() -> { })
            }){ Width = 50, Height = 50 })
            Click(Show(page), 10, 10)
            return "${page.Builds}"
        }),
        ("parent-callback", () -> {
            var parent = default(Page)
            var child = default(Page)
            var count = 0
            let add Action = () -> count++
            parent = Page(() -> Column(Text("$count"), Cell.Mount(() -> {
                child = Page(() -> Button(() -> child.Call(add)){ Width = 50, Height = 50 })
                return child
            })))
            let host = Show(parent)
            host.Click(AccessibilityRole.Button)
            return Join(Shown(host), parent.Builds)
        }),
        ("async-click", () -> {
            let gate = TaskCompletionSource{}
            let page = Page(() -> Button(() -> gate.Task){ Width = 50, Height = 50 })
            let host = Show(page)
            Click(host, 10, 10)
            let started = page.Builds
            gate.SetResult()
            Wait(host, () -> page.Builds > started)
            return Join(started, page.Builds)
        }),
        ("async-click-error", () -> {
            let page = Page(() -> Button(() -> Task.FromException(FormatException{})){ Width = 50, Height = 50 }){ OnFailed = error -> Text(error.GetType().Name) }
            let host = Show(page)
            Click(host, 10, 10)
            Wait(host, () -> host.Find(AccessibilityRole.Text) != nil)
            return Shown(host)
        }),
        ("post-order", () -> {
            var log = ""
            let page = Page{}
            let host = Show(page)
            let accepted = page.Later(() -> log += "a")
            page.Later(() -> log += "b")
            log += "|"
            Frames(host, 2)
            return Join(accepted, log, page.Builds)
        }),
        ("application-post-order", () -> {
            var log = ""
            let host = Show(Page{})
            Application.Post(() -> {
                log += "a"
                Application.Post(() -> log += "c")
            })
            Application.Post(() -> log += "b")
            Wait(host, () -> log.Length == 3)
            return log
        }),
        ("post-from-a-thread", () -> {
            let ui = Environment.CurrentManagedThreadId
            var ran = 0
            let host = Show(Page{})
            let thread = Thread(() -> Application.Post(() -> ran = Environment.CurrentManagedThreadId))
            thread.Start()
            thread.Join()
            Wait(host, () -> ran != 0)
            return "${ran == ui}"
        }),
        ("invoke-async", () -> {
            let host = Show(Page{})
            let value = Application.InvokeAsync(() -> 42)
            let failure = Application.InvokeAsync(() -> throw FormatException{})
            Wait(host, () -> value.IsCompleted && failure.IsCompleted)
            return Join(value.Result, failure.Exception!!.InnerException!!.GetType().Name)
        }),
        ("timer-once", () -> {
            var runs = 0
            let page = Page{}
            let host = Show(page)
            let timer = page.Once(1, () -> runs++)
            let before = timer.IsActive
            Wait(host, () -> runs > 0)
            Thread.Sleep(5)
            Frames(host, 2)
            return Join(before, runs, timer.IsActive, page.Builds)
        }),
        ("timer-repeat", () -> {
            var runs = 0
            let page = Page{}
            let host = Show(page)
            let timer = page.Repeat(1, () -> runs++)
            let three = Wait(host, () -> runs >= 3)
            timer.Dispose()
            let stopped = runs
            Thread.Sleep(5)
            Frames(host, 2)
            return Join(three, runs == stopped, timer.IsActive, Error(() -> page.Repeat(0, () -> { })), Error(() -> page.Once(-1, () -> { })))
        }),
        ("timer-stops-with-its-cell", () -> {
            var runs = 0
            let child = Page{}
            let shown = State[bool](true)
            let host = Show(() -> shown.Value ? Cell.Mount(() -> child) : Container{})
            let timer = child.Once(1, () -> runs++)
            shown.Value = false
            host.RenderFrame()
            Thread.Sleep(5)
            Frames(host, 2)
            return Join(runs, timer.IsActive, child.Later(() -> runs++))
        }),
        ("window-timers", () -> {
            var runs = 0
            let host = Show(Page{})
            host.Window!!.After(TimeSpan.Zero, () -> runs++)
            let timer = host.Window!!.Every(TimeSpan.FromMilliseconds(1), () -> runs += 10)
            Wait(host, () -> runs > 20)
            timer.Dispose()
            return Join(runs % 10, timer.IsActive)
        }),
        ("run-cancels-with-its-cell", () -> {
            var token = CancellationToken.None
            let gate = TaskCompletionSource{}
            let child = Page{}
            let shown = State[bool](true)
            let host = Show(() -> shown.Value ? Cell.Mount(() -> child) : Container{})
            child.Work(cancel -> {
                token = cancel
                return gate.Task
            })
            let before = token.IsCancellationRequested
            shown.Value = false
            host.RenderFrame()
            return Join(before, token.IsCancellationRequested, child.Life.IsCancellationRequested)
        }),
        ("run-latest", () -> {
            let tokens = List[CancellationToken]{}
            let page = Page{}
            Show(page)
            page.Work(cancel -> {
                tokens.Add(cancel)
                return Task.Delay(-1, cancel)
            }, "search")
            page.Work(cancel -> {
                tokens.Add(cancel)
                return Task.Delay(-1, cancel)
            }, "search")
            page.Work(cancel -> {
                tokens.Add(cancel)
                return Task.Delay(-1, cancel)
            }, "other")
            let first = page.Newest("list")
            let second = page.Newest("list")
            return Join(tokens[0].IsCancellationRequested, tokens[1].IsCancellationRequested, tokens[2].IsCancellationRequested, first.IsCancellationRequested, second.IsCancellationRequested)
        }),
        ("run-background", () -> {
            let done = List[CancellationToken]{}
            let page = Page{}
            let host = Show(page)
            page.Background(done.Add)
            Wait(host, () -> page.Builds == 2)
            return Join(done.Count, page.Builds)
        }),
        ("run-error", () -> {
            let page = Page{ OnFailed: error -> Text(error.Message) }
            let host = Show(page)
            page.Work(_ -> Task.FromException(FormatException("late")))
            Wait(host, () -> host.Find(AccessibilityRole.Text) != nil)
            return Shown(host)
        }),
        ("mount-order", () -> {
            let log = List[string]{}
            let shown = State[bool](true)
            let make = (name string, build Func[Blob]? = nil) -> Page(build){ OnMounted = () -> log.Add("+$name"), OnUnmounting = () -> log.Add("-$name") }
            let host = Show(() -> shown.Value ? Cell.Mount(() -> make("parent", () -> Cell.Mount(() -> make("child")))) : Container{})
            shown.Value = false
            host.RenderFrame()
            return string.Join(" ", log)
        }),
        ("mounted-sees-the-layout", () -> {
            let box = ElementHandle{}
            var width = 0.0
            let page = Page(() -> Container{ Handle: box, Width: 120 }){ OnMounted = () -> width = box.BorderBox.Width }
            Show(page).RenderFrame()
            return Join(N(width), page.Builds)
        }),
        ("dispose-on-unmount", () -> {
            let child = DisposableCell{}
            let shown = State[bool](true)
            let host = Show(() -> shown.Value ? Cell.Mount(() -> child) : Container{})
            let before = child.Disposed
            shown.Value = false
            host.RenderFrame()
            return Join(before, child.Disposed)
        }),
        ("props-decide-the-rebuild", () -> {
            LabelCell.Log = ""
            var props = "a"
            let page = Page(() -> Cell.Mount[string, LabelCell](props))
            let host = Show(page)
            page.Redraw()
            host.RenderFrame()
            props = "b"
            page.Redraw()
            host.RenderFrame()
            return Join(LabelCell.Log, Shown(host))
        }),
        ("view-skips-equal-values", () -> {
            LabelView.Builds = 0
            var label = "a"
            let page = Page(() -> LabelView(label))
            let host = Show(page)
            page.Redraw()
            host.RenderFrame()
            let same = LabelView.Builds
            label = "b"
            page.Redraw()
            host.RenderFrame()
            return Join(same, LabelView.Builds, Shown(host))
        }),
        ("factory-runs-once", () -> {
            var made = 0
            let page = Page(() -> Cell.Mount(() -> {
                made++
                return Page{}
            }))
            let host = Show(page)
            page.Redraw()
            host.RenderFrame()
            return "$made"
        }),
        ("key-moves-a-cell", () -> {
            let keys = State[string]("abc")
            var made = ""
            let host = Show(() -> Row(){ ...keys.Value.Select(key -> Cell.Mount(() -> {
                made += key
                return Page{}
            }, "$key")) })
            keys.Value = "cab"
            host.RenderFrame()
            keys.Value = "ab"
            host.RenderFrame()
            keys.Value = "abc"
            host.RenderFrame()
            return made
        }),
        ("position-without-a-key", () -> {
            let names = State[string]("ab")
            var made = ""
            let host = Show(() -> Row(){ ...names.Value.Select(name -> Cell.Mount(() -> {
                made += name
                return Page{}
            })) })
            names.Value = "ba"
            host.RenderFrame()
            names.Value = "bac"
            host.RenderFrame()
            return made
        }),
        ("duplicate-key", () -> Error(() -> Show(() -> Row(Container{ Key: "a" }, Container{ Key: "a" })))),
        ("key-of-the-root", () -> {
            var made = 0
            let key = State[string]("a")
            let host = Show(() -> Container{ Key: key.Value, Cell.Mount(() -> {
                made++
                return Page{}
            }) })
            key.Value = "b"
            host.RenderFrame()
            return "$made"
        }),
        ("box-kinds-keep-their-children", () -> {
            var made = 0
            let kind = State[int32](0)
            let host = Show(() -> {
                let child = Cell.Mount(() -> {
                    made++
                    return Page{}
                })
                return switch kind.Value {
                    case 0: Container(child)
                    case 1: Row(child)
                    case 2: Column(child)
                    default: Blob(Button(child))
                }
            })
            kind.Value = 1
            host.RenderFrame()
            kind.Value = 2
            host.RenderFrame()
            let boxes = made
            kind.Value = 3
            host.RenderFrame()
            return Join(boxes, made)
        }),
        ("scope-with-a-value", () -> {
            var builds = 0
            var value = 1
            let page = Page(() -> Cell.Scope(value, v -> {
                builds++
                return Text("$v")
            }))
            let host = Show(page)
            page.Redraw()
            host.RenderFrame()
            let same = builds
            value = 2
            page.Redraw()
            host.RenderFrame()
            return Join(same, builds, Shown(host))
        }),
        ("scope-rebuilds-alone", () -> {
            let state = State[int32](0)
            let page = Page(() -> Cell.Scope(() -> Text("${state.Value}")))
            let host = Show(page)
            state.Value = 3
            host.RenderFrame()
            return Join(page.Builds, Shown(host))
        }),
        ("context-scope", () -> {
            let context = Context[string]("default")
            let host = Show(() -> Column(
                Text(context.Read()){ Key = "a", AccessibilityName = "outside" },
                context.Scope("inside", () -> Text(Join(context.Read(), context.HasValue())){ AccessibilityName = "inside" })))
            return Join(host.Find(AccessibilityRole.Text, "outside")!!.Value, host.Find(AccessibilityRole.Text, "inside")!!.Value)
        }),
        ("context-of-the-window", () -> {
            let context = Context[string]{}
            let page = Page(() -> Text(context.ReadOrDefault("none")))
            let host = Show(page)
            let before = Shown(host)
            context.Set(host.Window!!, "set")
            host.RenderFrame()
            let after = Shown(host)
            let has = context.HasValue(host.Window!!)
            context.Clear(host.Window!!)
            host.RenderFrame()
            return Join(before, after, has, context.HasValue(host.Window!!), Shown(host), page.Builds)
        }),
        ("context-without-a-value", () -> {
            let context = Context[string]{}
            let host = Show(() -> Text(Error(() -> context.Read())))
            return Join(Shown(host), Error(() -> context.Read()), context.ReadOrDefault(host.Window!!, "given"))
        }),
        ("observe-an-object", () -> {
            let person = Person{}
            let page = Page(() -> Text(Cell.Observe(person).Name))
            let host = Show(page)
            person.Name = "Ada"
            host.RenderFrame()
            return Join(Shown(host), page.Builds)
        }),
        ("observe-a-list", () -> {
            let list = ObservableCollection[string]{ "a" }
            let page = Page(() -> Text("${Cell.ObserveCollection(list).Count}"))
            let host = Show(page)
            list.Add("b")
            host.RenderFrame()
            return Join(Shown(host), page.Builds)
        }),
        ("error-reaches-the-parent", () -> {
            let broken = State[bool](false)
            let parent = Page(() -> Cell.Mount(() -> Page(() -> broken.Value ? throw FormatException("child") : Text("fine")))){ OnFailed = error -> Text(error.Message) }
            let host = Show(parent)
            let before = Shown(host)
            broken.Value = true
            host.RenderFrame()
            return Join(before, Shown(host))
        }),
        ("error-in-a-click", () -> {
            var asked = 0
            let page = Page(() -> Button(() -> throw FormatException{}){ Width = 50, Height = 50 }){ OnFailed = error -> {
                asked++
                return Text(error.GetType().Name)
            } }
            let host = Show(page)
            Click(host, 10, 10)
            return Join(asked, Shown(host))
        }),
        ("error-in-a-timer", () -> {
            let page = Page{ OnFailed: error -> Text(error.Message) }
            let host = Show(page)
            page.Once(0, () -> throw FormatException("timer"))
            Wait(host, () -> host.Find(AccessibilityRole.Text) != nil)
            return Shown(host)
        }),
        ("error-without-a-handler", () -> {
            var clicks = 0
            let host = Show(() -> Button(() -> {
                if ++clicks == 1 { throw FormatException{} }
            }){ Width = 50, Height = 50 })
            return Join(Error(() -> Click(host, 10, 10)), Error(() -> Click(host, 10, 10)), clicks)
        }),
        ("error-and-retry", () -> {
            var broken = true
            let page = Page(() -> broken ? throw FormatException{} : Text("works")){ OnFailed = _ -> Text("failed") }
            let host = Show(page)
            let before = Shown(host)
            broken = false
            page.TryAgain()
            host.RenderFrame()
            return Join(before, Shown(host))
        }),
        ("calls-before-the-mount", () -> {
            let page = Page{}
            return Join(page.Later(() -> { }), page.Once(0, () -> { }).IsActive, Error(() -> page.Work(_ -> Task.CompletedTask)), Error(() -> page.Window), Error(() -> page.Life), Error(page.Redraw))
        }),
        ("calls-while-building", () -> {
            var page = default(Page)
            page = Page(() -> Text(Join(Error(() -> page.Later(() -> { })), Error(() -> page.Once(0, () -> { })), Error(() -> page.Work(_ -> Task.CompletedTask)), Error(page.Redraw), Error(() -> page.Window))))
            return Shown(Show(page))
        }),
        ("state-from-a-thread", () -> {
            let state = State[int32](0)
            Show(() -> Text("${state.Value}"))
            var error = ""
            let thread = Thread(() -> error = Error(() -> state.Value = 1))
            thread.Start()
            thread.Join()
            return error
        }),
        ("build-follows-an-element", () -> {
            let button = ElementHandle{}
            let page = Page(() -> Column(Button{ Handle: button, Width: 50, Height: 20 }, Text(button.IsFocused ? "focused" : "idle")))
            let host = Show(page)
            button.Focus()
            host.RenderFrame()
            return Shown(host)
        }),
        ("build-follows-the-window", () -> {
            var page = default(Page)
            page = Page(() -> Text(N(page.Window.Size.Width)))
            let host = Show(page)
            host.Resize(250, 100, 250, 100)
            host.RenderFrame()
            return Join(Shown(host), page.Builds)
        }),
        ("children-are-copied", () -> {
            let children = List[Blob]{ Text("a") }
            let page = Page(() -> Column{ Children: children })
            let host = Show(page)
            children.Add(Text("b"))
            host.RenderFrame()
            return "${host.Find(AccessibilityRole.Text, "b") == nil}"
        }),
        ("elements-lock-after-the-build", () -> {
            let box = Container{}
            Show(() -> box)
            return Join(Error(() -> box.Width = 5), Error(() -> box.Children.Add(Text("a"))))
        }),
        ("null-from-the-build", () -> Join(Error(() -> Show(() -> default(Blob))) == "NullReferenceException", Error(() -> Show(() -> Column(Text("a"), default(Blob)))) == "NullReferenceException"))
    }
}

class DisposableCell : Page, IDisposable {
    var Disposed bool

    func Dispose() { Disposed = true }
}

class LabelCell : Cell[string] {
    shared {
        var Log string = ""
    }

    protected override func PropsChanged(previous string?) { Log += "${previous ?? "nothing"}>$Props " }

    protected override func Build() Blob {
        Log += "build "
        return Text(Props)
    }
}

class LabelView(Label string) : View {
    shared {
        var Builds int32
    }

    protected override func ShouldRebuild(previous View) bool -> previous is not LabelView view || view.Label != Label

    protected override func Build() Blob {
        Builds++
        return Text(Label)
    }
}

class Person : INotifyPropertyChanged {
    event PropertyChanged PropertyChangedEventHandler?

    private var name string = "nobody"

    prop Name string {
        get -> name
        set {
            name = value
            PropertyChanged?.Invoke(this, PropertyChangedEventArgs(nameof(Name)))
        }
    }
}

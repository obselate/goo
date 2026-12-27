using System.Collections.ObjectModel;
using System.ComponentModel;
using Goo;
using static Kit;
using Container = Goo.Container;

static class Cells
{
    public static readonly (string, Func<string>)[] Cases =
    [
        ("state-rebuilds-readers", () =>
        {
            var state = new State<int>(0);
            Page reader = new(() => new Text($"{state.Value}")), other = new();
            var host = Show(() => new Column(Cell.Mount(() => reader), Cell.Mount(() => other)));
            state.Value = 5;
            host.RenderFrame();
            return Join(reader.Builds, other.Builds, Shown(host));
        }),
        ("state-equal-value", () =>
        {
            var state = new State<int>(1);
            var page = new Page(() => new Text($"{state.Value}"));
            var host = Show(page);
            var results = Join(state.Set(1), state.Version, state.Set(2), state.Version);
            host.RenderFrame();
            return Join(results, page.Builds);
        }),
        ("state-notify", () =>
        {
            var state = new State<List<int>>([]);
            var page = new Page(() => new Text($"{state.Value.Count}"));
            var host = Show(page);
            state.Value.Add(1);
            state.Set(state.Value);
            host.RenderFrame();
            var before = page.Builds;
            state.Notify();
            host.RenderFrame();
            return Join(before, page.Builds, Shown(host));
        }),
        ("state-comparer", () =>
        {
            var state = new State<string>("a", StringComparer.OrdinalIgnoreCase);
            var same = state.Set("A");
            state.Update(value => value + "b");
            return Join(same, state.Value);
        }),
        ("state-set-while-building", () =>
        {
            var state = new State<int>(0);
            var page = new Page(() => new Text(Error(() => state.Value = 1)));
            return Join(Shown(Show(page)), state.Value);
        }),
        ("state-post", () =>
        {
            var state = new State<int>(0);
            var host = Show(() => new Text($"{state.Value}"));
            state.Post(() => state.Value = 7);
            host.RenderFrame();
            return Shown(host);
        }),
        ("click-rebuilds", () =>
        {
            var page = new Page();
            var host = Show(() => new Row(Cell.Mount(() => page)));
            var clicked = new Page(() => new Button(() => { }) { Width = 50, Height = 50 });
            var clicks = Show(clicked);
            Click(clicks, 10, 10);
            return Join(page.Builds, clicked.Builds);
        }),
        ("skip-rebuild", () =>
        {
            Page page = null!;
            page = new Page(() => new Button(() => page.Skip()) { Width = 50, Height = 50 });
            Click(Show(page), 10, 10);
            return $"{page.Builds}";
        }),
        ("nested-callbacks", () =>
        {
            Page page = null!;
            page = new Page(() => new Button(() => { page.Call(() => { }); page.Redraw(); page.Call(() => { }); }) { Width = 50, Height = 50 });
            Click(Show(page), 10, 10);
            return $"{page.Builds}";
        }),
        ("parent-callback", () =>
        {
            Page parent = null!, child = null!;
            var count = 0;
            Action add = () => count++;
            parent = new Page(() => new Column(new Text($"{count}"), Cell.Mount(() => child = new Page(() => new Button(() => child.Call(add)) { Width = 50, Height = 50 }))));
            var host = Show(parent);
            host.Click(AccessibilityRole.Button);
            return Join(Shown(host), parent.Builds);
        }),
        ("async-click", () =>
        {
            var gate = new TaskCompletionSource();
            var page = new Page(() => new Button(() => gate.Task) { Width = 50, Height = 50 });
            var host = Show(page);
            Click(host, 10, 10);
            var started = page.Builds;
            gate.SetResult();
            Wait(host, () => page.Builds > started);
            return Join(started, page.Builds);
        }),
        ("async-click-error", () =>
        {
            var page = new Page(() => new Button(() => Task.FromException(new FormatException())) { Width = 50, Height = 50 }) { OnFailed = error => new Text(error.GetType().Name) };
            var host = Show(page);
            Click(host, 10, 10);
            Wait(host, () => host.Find(AccessibilityRole.Text) != null);
            return Shown(host);
        }),
        ("post-order", () =>
        {
            var log = "";
            var page = new Page();
            var host = Show(page);
            var accepted = page.Later(() => log += "a");
            page.Later(() => log += "b");
            log += "|";
            Frames(host, 2);
            return Join(accepted, log, page.Builds);
        }),
        ("application-post-order", () =>
        {
            var log = "";
            var host = Show(new Page());
            Application.Post(() => { log += "a"; Application.Post(() => log += "c"); });
            Application.Post(() => log += "b");
            Wait(host, () => log.Length == 3);
            return log;
        }),
        ("post-from-a-thread", () =>
        {
            var ui = Environment.CurrentManagedThreadId;
            var ran = 0;
            var host = Show(new Page());
            var thread = new Thread(() => Application.Post(() => ran = Environment.CurrentManagedThreadId));
            thread.Start();
            thread.Join();
            Wait(host, () => ran != 0);
            return $"{ran == ui}";
        }),
        ("invoke-async", () =>
        {
            var host = Show(new Page());
            var value = Application.InvokeAsync(() => 42);
            var failure = Application.InvokeAsync(new Action(() => throw new FormatException()));
            Wait(host, () => value.IsCompleted && failure.IsCompleted);
            return Join(value.Result, failure.Exception!.InnerException!.GetType().Name);
        }),
        ("timer-once", () =>
        {
            var runs = 0;
            var page = new Page();
            var host = Show(page);
            var timer = page.Once(1, () => runs++);
            var before = timer.IsActive;
            Wait(host, () => runs > 0);
            Thread.Sleep(5);
            Frames(host, 2);
            return Join(before, runs, timer.IsActive, page.Builds);
        }),
        ("timer-repeat", () =>
        {
            var runs = 0;
            var page = new Page();
            var host = Show(page);
            var timer = page.Repeat(1, () => runs++);
            var three = Wait(host, () => runs >= 3);
            timer.Dispose();
            var stopped = runs;
            Thread.Sleep(5);
            Frames(host, 2);
            return Join(three, runs == stopped, timer.IsActive, Error(() => page.Repeat(0, () => { })), Error(() => page.Once(-1, () => { })));
        }),
        ("timer-stops-with-its-cell", () =>
        {
            var runs = 0;
            var child = new Page();
            var shown = new State<bool>(true);
            var host = Show(() => shown.Value ? Cell.Mount(() => child) : new Container());
            var timer = child.Once(1, () => runs++);
            shown.Value = false;
            host.RenderFrame();
            Thread.Sleep(5);
            Frames(host, 2);
            return Join(runs, timer.IsActive, child.Later(() => runs++));
        }),
        ("window-timers", () =>
        {
            var runs = 0;
            var host = Show(new Page());
            host.Window!.After(TimeSpan.Zero, () => runs++);
            var timer = host.Window.Every(TimeSpan.FromMilliseconds(1), () => runs += 10);
            Wait(host, () => runs > 20);
            timer.Dispose();
            return Join(runs % 10, timer.IsActive);
        }),
        ("run-cancels-with-its-cell", () =>
        {
            var token = CancellationToken.None;
            var gate = new TaskCompletionSource();
            var child = new Page();
            var shown = new State<bool>(true);
            var host = Show(() => shown.Value ? Cell.Mount(() => child) : new Container());
            child.Work(cancel => { token = cancel; return gate.Task; });
            var before = token.IsCancellationRequested;
            shown.Value = false;
            host.RenderFrame();
            return Join(before, token.IsCancellationRequested, child.Life.IsCancellationRequested);
        }),
        ("run-latest", () =>
        {
            var tokens = new List<CancellationToken>();
            var page = new Page();
            Show(page);
            page.Work(cancel => { tokens.Add(cancel); return Task.Delay(-1, cancel); }, "search");
            page.Work(cancel => { tokens.Add(cancel); return Task.Delay(-1, cancel); }, "search");
            page.Work(cancel => { tokens.Add(cancel); return Task.Delay(-1, cancel); }, "other");
            var first = page.Newest("list");
            var second = page.Newest("list");
            return Join(tokens[0].IsCancellationRequested, tokens[1].IsCancellationRequested, tokens[2].IsCancellationRequested, first.IsCancellationRequested, second.IsCancellationRequested);
        }),
        ("run-background", () =>
        {
            var done = new List<CancellationToken>();
            var page = new Page();
            var host = Show(page);
            page.Background(done.Add);
            Wait(host, () => page.Builds == 2);
            return Join(done.Count, page.Builds);
        }),
        ("run-error", () =>
        {
            var page = new Page() { OnFailed = error => new Text(error.Message) };
            var host = Show(page);
            page.Work(_ => Task.FromException(new FormatException("late")));
            Wait(host, () => host.Find(AccessibilityRole.Text) != null);
            return Shown(host);
        }),
        ("mount-order", () =>
        {
            var log = new List<string>();
            var shown = new State<bool>(true);
            Page Make(string name, Func<Blob>? build = null) => new(build) { OnMounted = () => log.Add($"+{name}"), OnUnmounting = () => log.Add($"-{name}") };
            var host = Show(() => shown.Value ? Cell.Mount(() => Make("parent", () => Cell.Mount(() => Make("child")))) : new Container());
            shown.Value = false;
            host.RenderFrame();
            return Join([.. log]);
        }),
        ("mounted-sees-the-layout", () =>
        {
            var box = new ElementHandle();
            var width = 0.0;
            var page = new Page(() => new Container { Handle = box, Width = 120 }) { OnMounted = () => width = box.BorderBox.Width };
            Show(page).RenderFrame();
            return Join(N(width), page.Builds);
        }),
        ("dispose-on-unmount", () =>
        {
            var child = new DisposableCell();
            var shown = new State<bool>(true);
            var host = Show(() => shown.Value ? Cell.Mount(() => child) : new Container());
            var before = child.Disposed;
            shown.Value = false;
            host.RenderFrame();
            return Join(before, child.Disposed);
        }),
        ("props-decide-the-rebuild", () =>
        {
            LabelCell.Log = "";
            var props = "a";
            var page = new Page(() => Cell.Mount<string, LabelCell>(props));
            var host = Show(page);
            page.Redraw();
            host.RenderFrame();
            props = "b";
            page.Redraw();
            host.RenderFrame();
            return Join(LabelCell.Log, Shown(host));
        }),
        ("view-skips-equal-values", () =>
        {
            LabelView.Builds = 0;
            var label = "a";
            var page = new Page(() => new LabelView(label));
            var host = Show(page);
            page.Redraw();
            host.RenderFrame();
            var same = LabelView.Builds;
            label = "b";
            page.Redraw();
            host.RenderFrame();
            return Join(same, LabelView.Builds, Shown(host));
        }),
        ("factory-runs-once", () =>
        {
            var made = 0;
            var page = new Page(() => Cell.Mount(() => { made++; return new Page(); }));
            var host = Show(page);
            page.Redraw();
            host.RenderFrame();
            return $"{made}";
        }),
        ("key-moves-a-cell", () =>
        {
            var keys = new State<string>("abc");
            var made = "";
            var host = Show(() => new Row([.. keys.Value.Select(key => Cell.Mount(() => { made += key; return new Page(); }, $"{key}"))]));
            keys.Value = "cab";
            host.RenderFrame();
            keys.Value = "ab";
            host.RenderFrame();
            keys.Value = "abc";
            host.RenderFrame();
            return made;
        }),
        ("position-without-a-key", () =>
        {
            var names = new State<string>("ab");
            var made = "";
            var host = Show(() => new Row([.. names.Value.Select(name => Cell.Mount(() => { made += name; return new Page(); }))]));
            names.Value = "ba";
            host.RenderFrame();
            names.Value = "bac";
            host.RenderFrame();
            return made;
        }),
        ("duplicate-key", () => Error(() => Show(() => new Row(new Container { Key = "a" }, new Container { Key = "a" })))),
        ("key-of-the-root", () =>
        {
            var made = 0;
            var key = new State<string>("a");
            var host = Show(() => new Container(Cell.Mount(() => { made++; return new Page(); })) { Key = key.Value });
            key.Value = "b";
            host.RenderFrame();
            return $"{made}";
        }),
        ("box-kinds-keep-their-children", () =>
        {
            var made = 0;
            var kind = new State<int>(0);
            var host = Show(() =>
            {
                var child = Cell.Mount(() => { made++; return new Page(); });
                return kind.Value switch { 0 => new Container(child), 1 => new Row(child), 2 => new Column(child), _ => (Blob)new Button(child) };
            });
            kind.Value = 1;
            host.RenderFrame();
            kind.Value = 2;
            host.RenderFrame();
            var boxes = made;
            kind.Value = 3;
            host.RenderFrame();
            return Join(boxes, made);
        }),
        ("scope-with-a-value", () =>
        {
            var builds = 0;
            var value = 1;
            var page = new Page(() => Cell.Scope(value, v => { builds++; return new Text($"{v}"); }));
            var host = Show(page);
            page.Redraw();
            host.RenderFrame();
            var same = builds;
            value = 2;
            page.Redraw();
            host.RenderFrame();
            return Join(same, builds, Shown(host));
        }),
        ("scope-rebuilds-alone", () =>
        {
            var state = new State<int>(0);
            var page = new Page(() => Cell.Scope(() => new Text($"{state.Value}")));
            var host = Show(page);
            state.Value = 3;
            host.RenderFrame();
            return Join(page.Builds, Shown(host));
        }),
        ("context-scope", () =>
        {
            var context = new Context<string>("default");
            var host = Show(() => new Column(
                new Text(context.Read()) { Key = "a", AccessibilityName = "outside" },
                context.Scope("inside", () => new Text(Join(context.Read(), context.HasValue())) { AccessibilityName = "inside" })));
            return Join(host.Find(AccessibilityRole.Text, "outside")!.Value, host.Find(AccessibilityRole.Text, "inside")!.Value);
        }),
        ("context-of-the-window", () =>
        {
            var context = new Context<string>();
            var page = new Page(() => new Text(context.ReadOrDefault("none")));
            var host = Show(page);
            var before = Shown(host);
            context.Set(host.Window!, "set");
            host.RenderFrame();
            var after = Shown(host);
            var has = context.HasValue(host.Window!);
            context.Clear(host.Window!);
            host.RenderFrame();
            return Join(before, after, has, context.HasValue(host.Window!), Shown(host), page.Builds);
        }),
        ("context-without-a-value", () =>
        {
            var context = new Context<string>();
            var host = Show(() => new Text(Error(() => context.Read())));
            return Join(Shown(host), Error(() => context.Read()), context.ReadOrDefault(host.Window!, "given"));
        }),
        ("observe-an-object", () =>
        {
            var person = new Person();
            var page = new Page(() => new Text(Cell.Observe(person).Name));
            var host = Show(page);
            person.Name = "Ada";
            host.RenderFrame();
            return Join(Shown(host), page.Builds);
        }),
        ("observe-a-list", () =>
        {
            var list = new ObservableCollection<string> { "a" };
            var page = new Page(() => new Text($"{Cell.ObserveCollection(list).Count}"));
            var host = Show(page);
            list.Add("b");
            host.RenderFrame();
            return Join(Shown(host), page.Builds);
        }),
        ("error-reaches-the-parent", () =>
        {
            var broken = new State<bool>(false);
            var parent = new Page(() => Cell.Mount(() => new Page(() => broken.Value ? throw new FormatException("child") : new Text("fine")))) { OnFailed = error => new Text(error.Message) };
            var host = Show(parent);
            var before = Shown(host);
            broken.Value = true;
            host.RenderFrame();
            return Join(before, Shown(host));
        }),
        ("error-in-a-click", () =>
        {
            var asked = 0;
            var page = new Page(() => new Button(() => throw new FormatException()) { Width = 50, Height = 50 }) { OnFailed = error => { asked++; return new Text(error.GetType().Name); } };
            var host = Show(page);
            Click(host, 10, 10);
            return Join(asked, Shown(host));
        }),
        ("error-in-a-timer", () =>
        {
            var page = new Page() { OnFailed = error => new Text(error.Message) };
            var host = Show(page);
            page.Once(0, () => throw new FormatException("timer"));
            Wait(host, () => host.Find(AccessibilityRole.Text) != null);
            return Shown(host);
        }),
        ("error-without-a-handler", () =>
        {
            var clicks = 0;
            var host = Show(() => new Button(() => { if (++clicks == 1) throw new FormatException(); }) { Width = 50, Height = 50 });
            return Join(Error(() => Click(host, 10, 10)), Error(() => Click(host, 10, 10)), clicks);
        }),
        ("error-and-retry", () =>
        {
            var broken = true;
            var page = new Page(() => broken ? throw new FormatException() : new Text("works")) { OnFailed = _ => new Text("failed") };
            var host = Show(page);
            var before = Shown(host);
            broken = false;
            page.TryAgain();
            host.RenderFrame();
            return Join(before, Shown(host));
        }),
        ("calls-before-the-mount", () =>
        {
            var page = new Page();
            return Join(page.Later(() => { }), page.Once(0, () => { }).IsActive, Error(() => page.Work(_ => Task.CompletedTask)), Error(() => _ = page.Window), Error(() => _ = page.Life), Error(page.Redraw));
        }),
        ("calls-while-building", () =>
        {
            Page page = null!;
            page = new Page(() => new Text(Join(Error(() => page.Later(() => { })), Error(() => page.Once(0, () => { })), Error(() => page.Work(_ => Task.CompletedTask)), Error(page.Redraw), Error(() => _ = page.Window))));
            return Shown(Show(page));
        }),
        ("state-from-a-thread", () =>
        {
            var state = new State<int>(0);
            Show(() => new Text($"{state.Value}"));
            var error = "";
            var thread = new Thread(() => error = Error(() => state.Value = 1));
            thread.Start();
            thread.Join();
            return error;
        }),
        ("build-follows-an-element", () =>
        {
            var button = new ElementHandle();
            var page = new Page(() => new Column(new Button { Handle = button, Width = 50, Height = 20 }, new Text(button.IsFocused ? "focused" : "idle")));
            var host = Show(page);
            button.Focus();
            host.RenderFrame();
            return Shown(host);
        }),
        ("build-follows-the-window", () =>
        {
            Page page = null!;
            page = new Page(() => new Text(N(page.Window.Size.Width)));
            var host = Show(page);
            host.Resize(250, 100, 250, 100);
            host.RenderFrame();
            return Join(Shown(host), page.Builds);
        }),
        ("children-are-copied", () =>
        {
            var children = new List<Blob> { new Text("a") };
            var page = new Page(() => new Column { Children = children });
            var host = Show(page);
            children.Add(new Text("b"));
            host.RenderFrame();
            return $"{host.Find(AccessibilityRole.Text, "b") is null}";
        }),
        ("elements-lock-after-the-build", () =>
        {
            var box = new Container();
            Show(() => box);
            return Join(Error(() => box.Width = 5), Error(() => box.Children.Add(new Text("a"))));
        }),
        ("null-from-the-build", () => Join(Error(() => Show(() => null!)) == "NullReferenceException", Error(() => Show(() => new Column(new Text("a"), null!))) == "NullReferenceException")),
    ];
}

sealed class DisposableCell : Page, IDisposable
{
    public bool Disposed;

    public void Dispose() => Disposed = true;
}

sealed class LabelCell : Cell<string>
{
    public static string Log = "";

    protected override void PropsChanged(string? previous) => Log += $"{previous ?? "nothing"}>{Props} ";

    protected override Blob Build()
    {
        Log += "build ";
        return new Text(Props);
    }
}

sealed class LabelView(string label) : View
{
    public static int Builds;
    private readonly string label = label;

    protected override bool ShouldRebuild(View previous) => previous is not LabelView view || view.label != label;

    protected override Blob Build()
    {
        Builds++;
        return new Text(label);
    }
}

sealed class Person : INotifyPropertyChanged
{
    public event PropertyChangedEventHandler? PropertyChanged;

    public string Name
    {
        get;
        set
        {
            field = value;
            PropertyChanged?.Invoke(this, new(nameof(Name)));
        }
    } = "nobody";
}

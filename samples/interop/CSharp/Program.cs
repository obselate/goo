using Goo;
using Goo.Embedding;
using System.Reflection.Metadata;
using System.Reflection.PortableExecutable;
using Blob = Goo.Blob;

namespace Interop.CSharp;

internal static class Program
{
    private static void Main(string[] args)
    {
        if (args.Contains("--check"))
        {
            Check();
            return;
        }
        var window = new Window
        {
            Title = "C# interop",
            Size = new LayoutSize(640, 480),
            Root = new Examples(args.FirstOrDefault() ?? "counter")
        };
        Action<bool> focused = value => Console.WriteLine($"Focused: {value}");
        window.FocusChanged += focused;
        window.FocusChanged -= focused;
        Application.Run(window);
    }

    private static void Check()
    {
        var counter = new Counter();
        var percent = Length.Percent(25);
        var relative = Length.Em(2);
        var zero = relative * 3 - Length.Em(6);
        if (!percent.IsPercent || percent.Magnitude != 25 || !relative.HasMagnitude || relative.Magnitude != 2 || !zero.HasMagnitude || zero.Magnitude != 0)
            throw new InvalidOperationException("Length interop failed.");
        ((Button)((Container)counter.RenderForCheck()).Children[1]).OnClick.Invoke();
        if (((Text)((Container)counter.RenderForCheck()).Children[0]).Content != "Count: 1")
            throw new InvalidOperationException("Counter failed.");
        if (Examples.List(["Ada", "Grace"]).Children.Count != 4)
            throw new InvalidOperationException("Spread failed.");
        foreach (var path in Directory.GetFiles(AppContext.BaseDirectory, "Goo*.dll"))
        {
            using var stream = File.OpenRead(path);
            using var assembly = new PEReader(stream);
            var metadata = assembly.GetMetadataReader();
            if (metadata.AssemblyReferences.Any(reference =>
                    metadata.GetString(metadata.GetAssemblyReference(reference).Name) == "Gsharp.Runtime.Channels"))
                throw new InvalidOperationException($"{Path.GetFileName(path)} references an SDK-internal channel runtime.");
        }
        CheckAsyncDispatcher();
        Console.WriteLine("C# interop checks passed.");
    }

    private static void CheckAsyncDispatcher()
    {
        using var host = new DispatcherCheckHost();
        host.Resize(100, 100, 100, 100);
        var dispatcher = new Window().Attach(host);
        var pending = new TaskCompletionSource<bool>();
        var value = new TaskCompletionSource<int>();
        var requestCount = host.RequestCount;
        Task<int> result = dispatcher.InvokeAsync(async () =>
        {
            await pending.Task;
            return 42;
        });
        Task<int> forwarded = dispatcher.InvokeAsync(() => value.Task);
        host.RenderFrame(0);
        if (host.RequestCount <= requestCount)
            throw new InvalidOperationException("Async dispatch did not request frame service.");
        if (result.IsCompleted || forwarded.IsCompleted)
            throw new InvalidOperationException("Async dispatch completed before its work.");
        pending.SetResult(true);
        value.SetResult(43);
        host.RenderFrame(0);
        if (!Task.WaitAll([result, forwarded], TimeSpan.FromSeconds(5))
            || result.Result != 42 || forwarded.Result != 43)
            throw new InvalidOperationException("Async dispatch did not await its result.");
    }
}

file sealed class DispatcherCheckHost : EmbeddedWindowHost
{
    private int requests;
    internal int RequestCount => Volatile.Read(ref requests);
    protected override void RequestFrame() => Interlocked.Increment(ref requests);
}

internal static class AppTheme
{
    internal static readonly Color Background = Color.Rgb(24, 31, 43);
    internal static readonly Color Surface = Color.Rgb(34, 43, 59);
    internal static readonly Color Foreground = Color.Rgb(240, 244, 252);
    internal static readonly Color Accent = Color.Parse("#3664e0");
    internal static readonly Style Panel = new() { Width = Length.Percent(100), Height = Length.Percent(100), Padding = 24, Gap = 12, BackgroundColor = Background, Color = Foreground };
    internal static readonly Style Button = new() { Padding = 10, BorderRadius = 8, BackgroundColor = Accent, Color = Foreground };
    internal static readonly Style Input = new() { Padding = 10, BorderRadius = 6, BackgroundColor = Surface, Color = Foreground };
}

public sealed class Counter : Cell
{
    private int count;
    private readonly ElementHandle addButton = new();

    internal Blob RenderForCheck() => Build();

    protected override Blob Build() => new Container
    {
        BasedOn = AppTheme.Panel,
        Children =
        [
            new Text { Content = $"Count: {count}" },
            new Button
            {
                BasedOn = AppTheme.Button,
                Handle = addButton,
                OnClick = (Action)(() => count++),
                Children = [new Text { Content = "Add one" }]
            }
        ]
    };
}

public sealed record AccountInput(string Name);

public sealed class AccountCell : Cell<AccountInput>
{
    private int edits;
    protected override Blob Build() => new Button
    {
        BasedOn = AppTheme.Button,
        OnClick = (Action)(() => edits++),
        Children = [new Text { Content = $"{Props.Name}: {edits}" }]
    };
}

public sealed class InputCell : Cell
{
    private string name = "Ada";
    private string saved = "";
    private readonly ElementHandle field = new();

    protected override Blob Build() => new Container
    {
        BasedOn = AppTheme.Panel,
        OnKeyDown = e =>
        {
            if (!e.Is(Key.S, KeyModifiers.Primary)) return false;
            Save();
            return true;
        },
        Children =
        [
            new Text { Content = "Name" },
            new TextEntry
            {
                BasedOn = AppTheme.Input,
                Value = name,
                Handle = field,
                OnChange = (Action<string>)(value => name = value),
                OnSubmit = (Action<string>)(_ => Save())
            },
            new Button { BasedOn = AppTheme.Button, OnClick = (Action)(() => field.Focus()), Children = [new Text { Content = "Focus name" }] },
            new Text { Content = saved }
        ]
    };

    private void Save()
    {
        saved = $"Saved: {name}";
        Rebuild();
    }
}

public sealed class LoadCell : Cell
{
    private string status = "Ready";

    protected override Blob Build() => new Container
    {
        BasedOn = AppTheme.Panel,
        Children =
        [
            new Button { BasedOn = AppTheme.Button, OnClick = (Func<Task>)LoadAsync, Children = [new Text { Content = "Load" }] },
            new Text { Content = status }
        ]
    };

    private async Task LoadAsync()
    {
        var token = Latest("load");
        status = "Loading";
        Rebuild();
        try
        {
            var result = await Task.Run(() => ReadRuntime(token), token);
            if (!token.IsCancellationRequested)
            {
                status = result;
                Rebuild();
            }
        }
        catch (OperationCanceledException) when (token.IsCancellationRequested) { }
        catch (Exception error)
        {
            status = error.Message;
            Rebuild();
        }
    }

    private string ReadRuntime(CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        Post(() =>
        {
            status = "Reading runtime";
            Rebuild();
        });
        return $".NET {Environment.Version}";
    }
}

public sealed class FixedRowsSource(IReadOnlyList<string> items, double rowHeight) : VirtualSource
{
    public VirtualState State(VirtualState? current)
    {
        var state = current as FixedRowsState ?? new FixedRowsState();
        state.Update(items, rowHeight);
        return state;
    }

    private sealed class FixedRowsState : VirtualState
    {
        private IReadOnlyList<string> rows = [];
        private double height = 24;
        private int committedStart = -1;
        private int committedEnd = -1;
        private double committedWidth;

        public void Update(IReadOnlyList<string> nextRows, double nextHeight)
        {
            rows = nextRows;
            height = nextHeight;
        }

        private (int start, int end) VisibleRange(VirtualViewport viewport)
        {
            if (rows.Count == 0) return (0, 0);
            var start = Math.Max(0, (int)Math.Floor(viewport.ScrollOffset.Y / height) - 2);
            var end = Math.Min(rows.Count, (int)Math.Ceiling((viewport.ScrollOffset.Y + viewport.Size.Height) / height) + 2);
            return (start, end);
        }

        public override bool NeedsRealize(VirtualViewport viewport)
        {
            var (start, end) = VisibleRange(viewport);
            return start != committedStart || end != committedEnd || Math.Abs(viewport.Size.Width - committedWidth) > 0.5;
        }

        public override void Realize(VirtualViewport viewport, VirtualOutput output)
        {
            var (start, end) = VisibleRange(viewport);
            output.ItemCount = rows.Count;
            output.ContentSize = new LayoutSize(viewport.Size.Width, rows.Count * height);
            for (var i = start; i < end; i++)
            {
                var value = rows[i];
                output.Add(new VirtualItem(value, i, 0, i * height,
                    new Text { Content = value, Color = AppTheme.Foreground },
                    viewport.Size.Width, height));
            }
            committedStart = start;
            committedEnd = end;
            committedWidth = viewport.Size.Width;
        }

        public override Point? OffsetOf(VirtualViewport viewport, string key)
        {
            for (var i = 0; i < rows.Count; i++)
                if (rows[i] == key) return new Point(0, i * height);
            return null;
        }
    }
}

public sealed class Examples(string sample) : Cell
{
    private bool open;
    private readonly string[] items = sample == "virtual"
        ? Enumerable.Range(0, 10_000).Select(i => $"Item {i:D5}").ToArray()
        : [];

    public static Container List(IEnumerable<string> data)
    {
        var rows = data.Select(value => (Blob)new Text { Key = value, Content = value });
        return new Container
        {
            BasedOn = AppTheme.Panel,
            MaxWidth = Length.Percent(100),
            Children = [new Text { Content = "Account" }, ..rows,
                Cell.Mount<AccountInput, AccountCell>(new("Ada"), "account")]
        };
    }

    protected override Blob Build()
    {
        if (sample == "virtual")
        {
            return new Container
            {
                BasedOn = AppTheme.Panel,
                Children =
                [
                    new Virtual(new FixedRowsSource(items, 24))
                    {
                        FlexGrow = 1,
                        MinHeight = 0,
                        ScrollbarY = Scrollbar.Always
                    }
                ]
            };
        }
        return sample switch
        {
            "list" => List(["Ada", "Grace", "Linus"]),
            "input" => Cell.Mount<InputCell>("input"),
            "load" => Cell.Mount<LoadCell>("load"),
            "layout" => new Container
            {
                BasedOn = AppTheme.Panel,
                Children =
                [
                    new Container
                    {
                        Height = 200, Layout = new EqualColumn(),
                        Children = [new Text { Content = "One" }, new Text { Content = "Two" }]
                    }
                ]
            },
            "variants" => new Container
            {
                BasedOn = AppTheme.Panel,
                Children =
                {
                    new Button { BasedOn = AppTheme.Button, Children = [new Text { Content = "Base" }] },
                    new Button { BasedOn = AppTheme.Button, Padding = Length.Em(1), BackgroundColor = AppTheme.Background,
                        Children = [new Text { Content = "Override" }] }
                }
            },
            "dialog" => BuildDialog(),
            _ => Cell.Mount<Counter>("counter")
        };
    }

    private Container BuildDialog()
    {
        var children = new List<Blob>
        {
            new Button { BasedOn = AppTheme.Button, OnClick = (Action)(() => open = true), Children = [new Text { Content = "Open dialog" }] }
        };
        if (open)
        {
            children.Add(new Portal
            {
                FocusScope = new FocusScopeOptions(modal: true),
                OnDismiss = (Action<PopupDismissReason>)(_ => Close()),
                Padding = 20,
                Gap = 12,
                BackgroundColor = AppTheme.Surface,
                BorderRadius = 8,
                Children =
                [
                    new Text { Content = "Save account?", Color = AppTheme.Foreground },
                    new Button { BasedOn = AppTheme.Button, OnClick = (Action)Close, Children = [new Text { Content = "Confirm" }] }
                ]
            });
        }
        return new Container { BasedOn = AppTheme.Panel, Children = children };
    }

    private void Close() => open = false;

    public static TextPosition? HitTest(ElementHandle handle, Point point) =>
        handle.TryGetTextPositionAt(point, out var position, TextCoordinateSpace.Window) ? position : null;

    public static async Task<FileDialogResult> PickFile(Window window) =>
        await window.ShowFileDialogAsync(FileDialogKind.OpenFile);
}

public sealed class EqualColumn : LayoutAlgorithm
{
    public LayoutSize Measure(LayoutContext context, LayoutSize available)
    {
        double width = 0, height = 0;
        for (var i = 0; i < context.ChildCount; i++)
        {
            var child = context.MeasureChild(i, available);
            width = Math.Max(width, child.Width);
            height += child.Height;
        }
        return new LayoutSize { Width = Math.Min(width, available.Width), Height = Math.Min(height, available.Height) };
    }

    public void Arrange(LayoutContext context, LayoutSize finalSize)
    {
        var height = context.ChildCount == 0 ? 0 : finalSize.Height / context.ChildCount;
        for (var i = 0; i < context.ChildCount; i++)
            context.ArrangeChild(i, new ElementRect { Y = i * height, Width = finalSize.Width, Height = height });
    }
}

using System.Globalization;
using Goo;
using Goo.Embedding;

// A Cell that builds what a case passes and lets the case call the protected members.
class Page(Func<Blob>? build = null) : Cell
{
    public int Builds;
    public Action? OnMounted, OnUnmounting;
    public Func<Exception, Blob?>? OnFailed;

    protected override Blob Build()
    {
        Builds++;
        return build is null ? new Container() : build();
    }

    protected override void Mounted()
    {
        if (OnMounted is null) SkipRebuild();
        else OnMounted();
    }

    protected override void Unmounting() => OnUnmounting?.Invoke();
    protected override Blob? OnError(Exception error, Cell source) => OnFailed?.Invoke(error);

    public Window Window => Host;
    public CancellationToken Life => Lifetime;
    public void Redraw() => Rebuild();
    public void Skip() => SkipRebuild();
    public void TryAgain() => Retry();
    public bool Later(Action action) => Post(action);
    public WindowTimer Once(double milliseconds, Action action) => After(TimeSpan.FromMilliseconds(milliseconds), action);
    public WindowTimer Repeat(double milliseconds, Action action) => Every(TimeSpan.FromMilliseconds(milliseconds), action);
    public void Work(Func<CancellationToken, Task> work, string? latest = null) => Run(work, latest);
    public void Background(Action<CancellationToken> work) => RunBackground(work);
    public CancellationToken Newest(string name) => Latest(name);
    public void Call(Action? callback) => Dispatch(callback);
    public Anim<T> Move<T>(T initial, Action<T>? onChange = null) => Animate(initial, onChange);
}

static class Kit
{
    private static readonly List<HeadlessWindowHost> hosts = [];

    public static HeadlessWindowHost Show(Func<Blob> build, int width = 400, int height = 300) => Show(new Page(build), width, height);

    public static HeadlessWindowHost Show(Cell cell, int width = 400, int height = 300, double scale = 1)
    {
        var host = new HeadlessWindowHost(cell, width, height, scale);
        hosts.Add(host);
        return host;
    }

    public static void CloseAll()
    {
        foreach (var host in hosts) host.Dispose();
        hosts.Clear();
    }

    public static string N(double value) => (Math.Round(value, 2) + 0).ToString(CultureInfo.InvariantCulture);

    public static string Join(params object?[] parts) => string.Join(" ", parts);

    // The place and size of each element: "x,y,width,height".
    public static string Box(ElementHandle handle) =>
        $"{N(handle.BorderBox.X)},{N(handle.BorderBox.Y)},{N(handle.BorderBox.Width)},{N(handle.BorderBox.Height)}";

    public static string Boxes(Func<Blob> build, params ElementHandle[] handles)
    {
        Show(build);
        return Join([.. handles.Select(Box)]);
    }

    public static string Pixel(WindowCapture picture, int x, int y)
    {
        var at = y * picture.RowBytes + x * 4;
        return $"{picture.Pixels[at]:x2}{picture.Pixels[at + 1]:x2}{picture.Pixels[at + 2]:x2}";
    }

    // The colors at points of the picture that a case draws on white.
    public static string Colors(Func<Blob> build, params int[] points)
    {
        var picture = Show(() => new Container(build()) { Width = 400, Height = 300, BackgroundColor = Color.White }).Capture();
        return Join([.. points.Chunk(2).Select(p => Pixel(picture, p[0], p[1]))]);
    }

    public static string Shown(HeadlessWindowHost host) => host.Find(AccessibilityRole.Text)?.Value ?? "nothing";

    // A picture of one color.
    public static ImageSource Fill(Color color, int width = 4, int height = 4)
    {
        var pixels = new byte[width * height * 4];
        for (var i = 0; i < pixels.Length; i += 4) (pixels[i], pixels[i + 1], pixels[i + 2], pixels[i + 3]) = (color.R, color.G, color.B, color.A);
        return new ImageSource(width, height, pixels);
    }

    public static string Error(Action action)
    {
        try
        {
            action();
            return "None";
        }
        catch (Exception error)
        {
            return error.GetType().Name;
        }
    }

    public static void Press(HeadlessWindowHost host, Key key, KeyModifiers modifiers = default)
    {
        host.Input.KeyPress(key, modifiers);
        host.Input.KeyRelease(key, modifiers);
        host.RenderFrame();
    }

    public static void Move(HeadlessWindowHost host, double x, double y, PointerDevice device = PointerDevice.Mouse)
    {
        host.Input.PointerMove(1, device, x, y, KeyModifiers.None, 1);
        host.RenderFrame();
    }

    public static void Down(HeadlessWindowHost host, double x, double y, PointerDevice device = PointerDevice.Mouse, PointerButton button = PointerButton.Primary)
    {
        host.Input.PointerPress(1, device, x, y, button, KeyModifiers.None, 1);
        host.RenderFrame();
    }

    public static void Up(HeadlessWindowHost host, double x, double y, PointerDevice device = PointerDevice.Mouse, PointerButton button = PointerButton.Primary)
    {
        host.Input.PointerRelease(1, device, x, y, button, KeyModifiers.None, 0);
        host.RenderFrame();
    }

    public static void Click(HeadlessWindowHost host, double x, double y, PointerDevice device = PointerDevice.Mouse)
    {
        Move(host, x, y, device);
        Down(host, x, y, device);
        Up(host, x, y, device);
    }

    public static void Wheel(HeadlessWindowHost host, double x, double y, double deltaX, double deltaY)
    {
        host.Input.PointerWheel(x, y, deltaX, deltaY, KeyModifiers.None);
        Frames(host, 60);
    }

    public static void Frames(HeadlessWindowHost host, int count)
    {
        for (var i = 0; i < count; i++) host.RenderFrame();
    }

    // Runs frames until work on other threads or timers is done.
    public static bool Wait(HeadlessWindowHost host, Func<bool> done) => SpinWait.SpinUntil(() =>
    {
        host.RenderFrame();
        return done();
    }, TimeSpan.FromSeconds(5));
}

using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Goo;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using Starling.Engine;
using GooColor = Goo.Color;
using GooImage = Goo.Image;
using GooImageSource = Goo.ImageSource;

string? wwwroot = null;
string? verifyOut = null;
for (int i = 0; i < args.Length; i++)
{
    if (args[i] == "--wwwroot" && i + 1 < args.Length) wwwroot = Path.GetFullPath(args[++i]);
    else if (args[i] == "--verify" && i + 1 < args.Length) verifyOut = Path.GetFullPath(args[++i]);
}

wwwroot ??= Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../WasmApp/bin/Debug/net11.0/publish/wwwroot"));
if (!Directory.Exists(wwwroot))
{
    Console.Error.WriteLine($"Published WasmApp wwwroot not found at: {wwwroot}");
    return 1;
}

using var server = new StaticWasmServer(wwwroot);
Console.WriteLine($"Serving {wwwroot} at {server.BaseUrl}");

if (verifyOut is not null)
{
    return await VerifyHeadlessAsync(server.BaseUrl, verifyOut);
}

Application.Configure("Starling-ception", "1.0", "dev.goo.starlingception");
Application.Run(new Window
{
    Title = "Starling-ception (Goo -> Starling -> Goo.Wasm -> Starling)",
    Size = new LayoutSize(1120, 780),
    Root = new StarlingHostShell(server.BaseUrl)
});
return 0;

static async Task<int> VerifyHeadlessAsync(string baseUrl, string outputDir)
{
    Directory.CreateDirectory(outputDir);
    await using var session = new PageSession(new RenderOptions(new ViewportSize(1080, 720), 16) { DeviceScaleFactor = 1.0 });
    var nav = await session.NavigateAsync(baseUrl);
    if (nav.IsErr)
    {
        Console.Error.WriteLine($"Starling NavigateAsync failed: {nav.Error.Message}");
        return 2;
    }

    byte[]? initialRgba = null;
    int initialWidth = 0;
    int initialHeight = 0;
    int nonBgPixels = 0;
    for (int step = 0; step < 300; step++)
    {
        await session.AdvanceAsync();
        await Task.Delay(50);
        if (await session.NeedsRenderAsync() || step % 10 == 0)
        {
            using var bmp = await session.RenderAsync();
            nonBgPixels = CountNonBackground(bmp.Rgba);
            if (nonBgPixels > 5000)
            {
                initialRgba = bmp.Rgba.ToArray();
                initialWidth = bmp.Width;
                initialHeight = bmp.Height;
                break;
            }
        }
    }

    var console = await session.GetConsoleAsync();
    var network = await session.GetNetworkAsync();
    if (initialRgba is null)
    {
        using var fallbackBmp = await session.RenderAsync();
        SavePng(Path.Combine(outputDir, "starling-ception-timeout.png"), fallbackBmp.Width, fallbackBmp.Height, fallbackBmp.Rgba);
        var diag = new
        {
            status = "timeout",
            nonBgPixels,
            console = console.Select(c => new { level = c.Level.ToString(), c.Message }).ToArray(),
            network = network.Select(n => new { n.Url, n.StatusCode, n.Error }).ToArray()
        };
        var json = JsonSerializer.Serialize(diag, new JsonSerializerOptions { WriteIndented = true });
        File.WriteAllText(Path.Combine(outputDir, "verify.json"), json);
        Console.WriteLine(json);
        return 3;
    }

    SavePng(Path.Combine(outputDir, "starling-ception-initial.png"), initialWidth, initialHeight, initialRgba);

    // Click Preset 2 ("CSS Grid & Badges") in the inner Goo.Wasm app running inside Starling.
    await session.ClickAsync(180, 88);
    byte[]? clickedRgba = null;
    for (int step = 0; step < 80; step++)
    {
        await session.AdvanceAsync();
        await Task.Delay(50);
        using var bmp = await session.RenderAsync();
        if (!bmp.Rgba.AsSpan().SequenceEqual(initialRgba))
        {
            clickedRgba = bmp.Rgba.ToArray();
            SavePng(Path.Combine(outputDir, "starling-ception-clicked.png"), bmp.Width, bmp.Height, clickedRgba);
            break;
        }
    }

    var summary = new
    {
        status = clickedRgba is not null ? "ok" : "rendered-no-click-change",
        initialWidth,
        initialHeight,
        nonBgPixels,
        clickedChanged = clickedRgba is not null,
        console = console.Select(c => new { level = c.Level.ToString(), c.Message }).ToArray(),
        networkCount = network.Count
    };
    var summaryJson = JsonSerializer.Serialize(summary, new JsonSerializerOptions { WriteIndented = true });
    File.WriteAllText(Path.Combine(outputDir, "verify.json"), summaryJson);
    Console.WriteLine(summaryJson);
    return clickedRgba is not null ? 0 : 4;
}

static int CountNonBackground(byte[] rgba)
{
    int count = 0;
    for (int i = 0; i < rgba.Length; i += 4)
    {
        if (Math.Abs(rgba[i] - 13) > 4 || Math.Abs(rgba[i + 1] - 19) > 4 || Math.Abs(rgba[i + 2] - 31) > 4)
        {
            count++;
        }
    }
    return count;
}

static void SavePng(string path, int width, int height, byte[] rgba)
{
    using var image = SixLabors.ImageSharp.Image.LoadPixelData<Rgba32>(rgba, width, height);
    image.SaveAsPng(path);
}

internal sealed class StarlingHostShell(string url) : Cell
{
    private readonly DynamicImageSource _pageFrame = new();
    private readonly CancellationTokenSource _cts = new();
    private PageSession? _session;
    private string _status = "Booting Starling PageSession...";
    private int _frameCount;

    protected override void Mounted()
    {
        _ = RunSessionAsync();
    }

    protected override void Unmounting()
    {
        _cts.Cancel();
        if (_session is not null) _ = _session.DisposeAsync();
    }

    private async Task RunSessionAsync()
    {
        try
        {
            var session = new PageSession(new RenderOptions(new ViewportSize(1080, 720), 16) { DeviceScaleFactor = 1.0 });
            _session = session;
            var nav = await session.NavigateAsync(url, _cts.Token);
            if (nav.IsErr)
            {
                Host.Post(() => { _status = $"Error: {nav.Error.Message}"; });
                return;
            }
            Host.Post(() => { _status = "Running Goo.Wasm inside Starling 0.7.0"; });
            using var timer = new PeriodicTimer(TimeSpan.FromMilliseconds(33));
            while (await timer.WaitForNextTickAsync(_cts.Token))
            {
                await session.AdvanceAsync(ct: _cts.Token);
                if (!await session.NeedsRenderAsync(_cts.Token)) continue;
                using var bmp = await session.RenderAsync(_cts.Token);
                var premul = Premultiply(bmp.Rgba);
                int w = bmp.Width;
                int h = bmp.Height;
                Host.Post(() =>
                {
                    _frameCount++;
                    _pageFrame.Publish(new GooImageSource(w, h, premul), takeOwnership: true);
                });
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex)
        {
            Host.Post(() => { _status = $"Host error: {ex.Message}"; });
        }
    }

    private static byte[] Premultiply(byte[] src)
    {
        var dst = new byte[src.Length];
        for (int i = 0; i < src.Length; i += 4)
        {
            byte a = src[i + 3];
            if (a == 255)
            {
                dst[i] = src[i];
                dst[i + 1] = src[i + 1];
                dst[i + 2] = src[i + 2];
                dst[i + 3] = 255;
            }
            else if (a > 0)
            {
                dst[i] = (byte)((src[i] * a + 127) / 255);
                dst[i + 1] = (byte)((src[i + 1] * a + 127) / 255);
                dst[i + 2] = (byte)((src[i + 2] * a + 127) / 255);
                dst[i + 3] = a;
            }
        }
        return dst;
    }

    protected override Blob Build() => new Column
    {
        Width = Length.Percent(100),
        Height = Length.Percent(100),
        BackgroundColor = GooColor.Rgb(10, 14, 23),
        Children =
        [
            new Row
            {
                Width = Length.Percent(100),
                Height = 36,
                Padding = 8,
                Gap = 12,
                BackgroundColor = GooColor.Rgb(17, 24, 39),
                Children =
                [
                    new Text { Content = "Outer Host: Goo Vulkan -> Starling 0.7.0 PageSession", FontSize = 13, FontWeight = 600, Color = GooColor.Rgb(56, 189, 248) },
                    new Text { Content = $"{_status}  (frames: {_frameCount})", FontSize = 12, Color = GooColor.Rgb(148, 163, 184) }
                ]
            },
            new GooImage
            {
                Source = _pageFrame,
                Fit = ContentFit.Contain,
                Width = 1080,
                Height = 720,
                OnPointerMove = (Action<PointerEvent>)(e => { if (_session is not null) _ = _session.MoveAsync(e.Position.X, e.Position.Y); }),
                OnPointerDown = (Action<PointerEvent>)(e => { if (_session is not null) _ = _session.MouseDownAsync(e.Position.X, e.Position.Y, MouseButton.Primary); }),
                OnPointerUp = (Action<PointerEvent>)(e => { if (_session is not null) _ = _session.MouseUpAsync(e.Position.X, e.Position.Y, MouseButton.Primary); }),
                OnWheel = (Action<WheelEvent>)(e => { if (_session is not null) _ = _session.ScrollAsync(e.Position.X, e.Position.Y, -e.Delta.X * 100, -e.Delta.Y * 100); })
            }
        ]
    };
}

internal sealed class StaticWasmServer : IDisposable
{
    private static readonly Dictionary<string, string> MimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        [".html"] = "text/html; charset=utf-8",
        [".js"] = "text/javascript; charset=utf-8",
        [".mjs"] = "text/javascript; charset=utf-8",
        [".wasm"] = "application/wasm",
        [".json"] = "application/json; charset=utf-8",
        [".css"] = "text/css; charset=utf-8",
        [".png"] = "image/png",
        [".ttf"] = "font/ttf",
        [".txt"] = "text/plain; charset=utf-8"
    };

    private readonly string _root;
    private readonly HttpListener _listener = new();
    private readonly CancellationTokenSource _cts = new();

    public string BaseUrl { get; }

    public StaticWasmServer(string root)
    {
        _root = Path.GetFullPath(root);
        using var tcp = new TcpListener(IPAddress.Loopback, 0);
        tcp.Start();
        int port = ((IPEndPoint)tcp.LocalEndpoint).Port;
        tcp.Stop();
        BaseUrl = $"http://127.0.0.1:{port}/";
        _listener.Prefixes.Add(BaseUrl);
        _listener.Start();
        _ = Task.Run(ServeAsync);
    }

    private async Task ServeAsync()
    {
        while (!_cts.IsCancellationRequested)
        {
            HttpListenerContext ctx;
            try { ctx = await _listener.GetContextAsync().WaitAsync(_cts.Token); }
            catch { break; }
            _ = Task.Run(() => Handle(ctx));
        }
    }

    private void Handle(HttpListenerContext ctx)
    {
        try
        {
            var rel = (ctx.Request.Url?.AbsolutePath ?? "/").TrimStart('/');
            if (rel.Length == 0) rel = "index.html";
            var file = Path.GetFullPath(Path.Combine(_root, rel));
            if (!file.StartsWith(_root, StringComparison.Ordinal) || !File.Exists(file))
            {
                ctx.Response.StatusCode = 404;
                ctx.Response.Close();
                return;
            }
            ctx.Response.ContentType = MimeTypes.GetValueOrDefault(Path.GetExtension(file), "application/octet-stream");
            ctx.Response.Headers["Cache-Control"] = "no-store";
            var bytes = File.ReadAllBytes(file);
            ctx.Response.ContentLength64 = bytes.Length;
            ctx.Response.OutputStream.Write(bytes, 0, bytes.Length);
            ctx.Response.Close();
        }
        catch
        {
            try { ctx.Response.Close(); } catch { }
        }
    }

    public void Dispose()
    {
        _cts.Cancel();
        try { _listener.Stop(); } catch { }
        try { _listener.Close(); } catch { }
        _cts.Dispose();
    }
}

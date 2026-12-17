package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Linq
import System.Threading

/// Renders app command frames without native presentation.
public partial class Window {
    /// Gets named, unattached Cell factories registered for display-free rendering.
    public prop Scenes IReadOnlyDictionary[string, Func[Cell]]? {
        get;
        init;
    }

    private func RenderCommandFrame(output string) {
        if Environment.GetEnvironmentVariable("GOO_RENDER_LIST") == "1" {
            if let scenes = Scenes {
                for name in scenes.Keys.Order(StringComparer.Ordinal) {
                    Console.WriteLine(name)
                }
            } else { Console.WriteLine("default") }
            return
        }
        applyPreferences(PlatformPreferences{
            Theme: Environment.GetEnvironmentVariable("GOO_RENDER_THEME") == "dark" ? SystemTheme.Dark : SystemTheme.Light
        })
        var root = Root ?? throw InvalidOperationException("goo render requires a window Root")
        let scene = Environment.GetEnvironmentVariable("GOO_RENDER_SCENE") ?? ""
        if let scenes = Scenes {
            if scene != "" {
                if !scenes.TryGetValue(scene, out var factory) {
                    throw ArgumentException(
                        "Unknown scene '$scene'. Available scenes: " + string.Join(
                            ", ",
                            scenes.Keys.Order(StringComparer.Ordinal)
                        )
                    )
                }
                root = factory()
            }
        } else if scene != "" && scene != "default" {
            throw ArgumentException("Unknown scene '$scene'. Available scenes: default")
        }
        var renderWidth = NativeLogicalWidth
        var renderHeight = NativeLogicalHeight
        if let size = Environment.GetEnvironmentVariable("GOO_RENDER_SIZE") {
            let parts = size.Split('x')
            renderWidth = Int32.Parse(parts[0], CultureInfo.InvariantCulture)
            renderHeight = Int32.Parse(parts[1], CultureInfo.InvariantCulture)
        }
        let scale = Double.Parse(
            Environment.GetEnvironmentVariable("GOO_RENDER_SCALE") ?? "1",
            CultureInfo.InvariantCulture
        )
        let settle = Environment.GetEnvironmentVariable("GOO_RENDER_SETTLE") == "1"
        let options = OffscreenRenderOptions.FromPixels(
            checked(int32(Math.Ceiling(renderWidth * scale))),
            checked(int32(Math.Ceiling(renderHeight * scale))),
            scale,
            Background,
            536870912L,
            settle
        )
        this.root = root
        let creation = OffscreenRenderSession.CreateResult()
        using let session = creation.Session ?? throw InvalidOperationException("Offscreen renderer: " + creation.Error)
        session.RenderWindow = this
        using let cancellation = CancellationTokenSource(TimeSpan.FromSeconds(30))
        let pending = session.RenderResultAsync(root, options, cancellation.Token)
        while !pending.IsCompleted {
            session.Service()
            Thread.Sleep(1)
        }
        let result = pending.GetAwaiter().GetResult()
        let capture = result.Capture ?? throw InvalidOperationException(
            "Offscreen render: ${result.Status}" + (String.IsNullOrEmpty(result.Error) ? "" : ": " + result.Error)
        )
        if RendererSelection.Software { Console.WriteLine("[goo.software] skipped=${session.SkippedDraws}") }
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(output))!!)
        capture.SavePng(output)
        Console.WriteLine("[goo] frame: ${options.PixelWidth}x${options.PixelHeight}")
    }
}

package GooGallery

import Goo
import System
import System.Diagnostics
import System.IO
import System.Reflection
import System.Runtime.ExceptionServices
import System.Threading
import System.Threading.Tasks

func Main() {
    let version = typeof(GalleryCell)
        .Assembly
        .GetCustomAttribute[AssemblyInformationalVersionAttribute]()
        .InformationalVersion
        .Split('+')[0]
    Application.Configure("Goo Gallery", version, "io.github.obselate.goo.gallery")
    let loadFont = (family string, file string, weight int32, variable bool) -> {
        let path = Path.Combine(AppContext.BaseDirectory, file)
        let f = variable
        ? FontSource.FromPath(family, path, weight, false, 0, []FontVariation{FontVariation("wght", float32(weight))})
        : FontSource.FromPath(family, path, weight, false)
        f.Register()
        return f
    }
    using let fIcon = loadFont(GalleryTheme.IconFamily, "MaterialSymbolsRounded.ttf", 400, false)
    using let gReg = loadFont(GalleryTheme.GalleryFontFamily, "SpaceGrotesk-Variable.ttf", 400, true)
    using let gBold = loadFont(GalleryTheme.GalleryFontFamily, "SpaceGrotesk-Variable.ttf", 700, true)
    using let eReg = loadFont(GalleryTheme.ElementFontFamily, "VendSans-VariableFont_wght.ttf", 400, true)
    using let eBold = loadFont(GalleryTheme.ElementFontFamily, "VendSans-VariableFont_wght.ttf", 700, true)
    let args = Environment.GetCommandLineArgs()
    let arg1 = args.Length > 1 ? args[1] : ""
    let env = (k string) -> Environment.GetEnvironmentVariable(k)
    if arg1 == "--native-glass" {
        NativeGlassWindow.Run()
    } else if env("GOO_GALLERY_BENCH") == "1" {
        RunBench()
    } else if env("GOO_GLASS_LAB") == "1" || arg1 == "--glass-lab" {
        GlassMaterialWindow.Run()
    } else if env("GOO_GLASS_WINDOW") == "1" || arg1 == "--glass" {
        GlassTerminalWindow.Run()
    } else {
        let root = GalleryCell{}
        let window = Window{
            Title: "Goo UI gallery",
            Size: LayoutSize(1440, 900),
            Decorated: false,
            Backdrop: WindowBackdrop.Transparent,
            Resizable: true,
            ResizeBand: 8.0F,
            VSync: true,
            Background: Color.Transparent,
            Root: root,
        }
        root.AttachWindow(window)
        if env("GOO_RENDER_OUT") == nil && env("GOO_RENDER_LIST") != "1" {
            window.Open()
        }
        if let name = env("GOO_GALLERY_SECTION") {
            root.OpenSection(name)
        }
        if let indexText = env("GOO_GALLERY_SHOWCASE") {
            if !Int32.TryParse(indexText, out var index) || !root.OpenShowcase(index) {
                throw ArgumentOutOfRangeException("GOO_GALLERY_SHOWCASE")
            }
        }
        Application.Run(window)
    }
}

func NextFramesAsync(window Window, count int32) Task {
    let tcs = TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously)
    var rem = count
    var timer IDisposable?
    var closed CancellationTokenRegistration
    let finish = (ok bool) -> {
        timer?.Dispose()
        closed.Dispose()
        if ok {
            tcs.TrySetResult()
        } else {
            tcs.TrySetCanceled()
        }
    }
    closed = window.Closed.Register(() -> finish(false))
    timer = window.Every(
        TimeSpan.FromMilliseconds(16),
        () -> {
            rem--
            if rem <= 0 {
                finish(true)
            }
        }
    )
    return tcs.Task
}

func RunBench() {
    let root = GalleryCell{}
    let window = Window{
        Title: "Goo Gallery",
        Size: LayoutSize(1440, 900),
        Resizable: true,
        VSync: false,
        Background: GalleryTheme.Background,
        Root: root,
    }
    window.Open()
    let samples = [600]float64{}
    let spots = "shader-3d-world shader-radial-light shader-dither".Split(' ')
    var failures int32
    var failure Exception?
    Application.Post(
        () -> {
            (
                async () -> {
                    await NextFramesAsync(window, 8)
                    for i in 0 ... spots.Length {
                        root.OpenShowcase(6 + i)
                        await NextFramesAsync(window, 144)
                        let tcs = TaskCompletionSource[int32](TaskCreationOptions.RunContinuationsAsynchronously)
                        let clock = Stopwatch.StartNew()
                        var idx int32
                        var timer IDisposable?
                        let spot = spots[i]
                        timer = window.Every(
                            TimeSpan.FromMilliseconds(1),
                            () -> {
                                samples[idx] = float64(clock.ElapsedTicks) * 1000.0 / float64(Stopwatch.Frequency)
                                clock.Restart()
                                idx++
                                if idx >= samples.Length {
                                    timer?.Dispose()
                                    Array.Sort(samples)
                                    let med = samples[300]
                                    let p95 = samples[569]
                                    Console.WriteLine(
                                        "gallery-bench $spot: median=${med.ToString("F2")}ms p95=${p95.ToString("F2")}ms"
                                    )
                                    tcs.TrySetResult(med > 17.5 || p95 > 20.0 ? 1 : 0)
                                }
                            }
                        )
                        failures += await tcs.Task
                    }
                }
            )().ContinueWith(
                c -> {
                    if c.IsFaulted {
                        failure = c.Exception?.GetBaseException()
                    }
                    let _ = Application.Post(() -> window.RequestClose())
                }
            )
        }
    )
    Application.Run(window)
    if let err = failure {
        ExceptionDispatchInfo.Capture(err).Throw()
    }
    if window.IsOpen {
        window.RequestClose()
        Application.Run(window)
        if window.IsOpen {
            throw InvalidOperationException("Goo Gallery window did not close")
        }
    }
    if failures > 0 {
        Console.WriteLine("gallery-bench: failed=$failures")
        Environment.Exit(1)
    }
    Console.WriteLine("gallery-bench: passed=3")
}

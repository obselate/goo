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
    let iconPath = Path.Combine(AppContext.BaseDirectory, "MaterialSymbolsRounded.ttf")
    using let iconFont = FontSource.FromPath(GalleryTheme.IconFamily, iconPath, 400, false)
    iconFont.Register()
    let galleryFontPath = Path.Combine(AppContext.BaseDirectory, "SpaceGrotesk-Variable.ttf")
    using let galleryFontRegular = FontSource.FromPath(
        GalleryTheme.GalleryFontFamily,
        galleryFontPath,
        400,
        false,
        0,
        []FontVariation{FontVariation("wght", 400.0F)}
    )
    using let galleryFontBold = FontSource.FromPath(
        GalleryTheme.GalleryFontFamily,
        galleryFontPath,
        700,
        false,
        0,
        []FontVariation{FontVariation("wght", 700.0F)}
    )
    galleryFontRegular.Register()
    galleryFontBold.Register()
    let elementFontPath = Path.Combine(AppContext.BaseDirectory, "VendSans-VariableFont_wght.ttf")
    using let elementFontRegular = FontSource.FromPath(
        GalleryTheme.ElementFontFamily,
        elementFontPath,
        400,
        false,
        0,
        []FontVariation{FontVariation("wght", 400.0F)}
    )
    using let elementFontBold = FontSource.FromPath(
        GalleryTheme.ElementFontFamily,
        elementFontPath,
        700,
        false,
        0,
        []FontVariation{FontVariation("wght", 700.0F)}
    )
    elementFontRegular.Register()
    elementFontBold.Register()
    if Environment.GetCommandLineArgs().Length > 1 && Environment.GetCommandLineArgs()[1] == "--native-glass" {
        NativeGlassWindow.Run()
        return
    }
    let bench = Environment.GetEnvironmentVariable("GOO_GALLERY_BENCH") == "1"
    if bench {
        RunBench()
        return
    }
    if Environment.GetEnvironmentVariable("GOO_GLASS_LAB") == "1"
    || (Environment.GetCommandLineArgs().Length > 1 && Environment.GetCommandLineArgs()[1] == "--glass-lab") {
        GlassMaterialWindow.Run()
        return
    }
    let glassWindow = Environment.GetEnvironmentVariable("GOO_GLASS_WINDOW") == "1"
    || (Environment.GetCommandLineArgs().Length > 1 && Environment.GetCommandLineArgs()[1] == "--glass")
    if glassWindow {
        GlassTerminalWindow.Run()
        return
    }
    let section = Environment.GetEnvironmentVariable("GOO_GALLERY_SECTION")
    let showcase = Environment.GetEnvironmentVariable("GOO_GALLERY_SHOWCASE")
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
    if Environment.GetEnvironmentVariable("GOO_RENDER_OUT") == nil
    && Environment.GetEnvironmentVariable("GOO_RENDER_LIST") != "1" {
        window.Open()
    }
    if let name = section {
        root.OpenSection(name)
    }
    if let indexText = showcase {
        if !Int32.TryParse(indexText, out var index) || !root.OpenShowcase(index) {
            throw ArgumentOutOfRangeException("GOO_GALLERY_SHOWCASE")
        }
    }
    Application.Run(window)
}

func NextFramesAsync(window Window, count int32) Task {
    let completion = TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously)
    var remaining = count
    var timer IDisposable? = nil
    var closed CancellationTokenRegistration
    closed = window.Closed.Register(
        () -> {
            timer?.Dispose()
            closed.Dispose()
            completion.TrySetCanceled()
        }
    )
    timer = window.Every(
        TimeSpan.FromMilliseconds(16.0),
        () -> {
            remaining--
            if remaining <= 0 {
                timer?.Dispose()
                closed.Dispose()
                completion.TrySetResult()
            }
        }
    )
    return completion.Task
}

func RunGalleryScript(window Window, script Func[Task]) {
    var failure Exception? = nil
    Application.Post(
        () -> {
            script().ContinueWith(
                completed -> {
                    if completed.IsFaulted {
                        failure = completed.Exception?.GetBaseException()
                    }
                    let _ = Application.Post(() -> window.RequestClose())
                }
            )
        }
    )
    Application.Run(window)
    if let error = failure {
        ExceptionDispatchInfo.Capture(error).Throw()
    }
}

func CloseCleanly(window Window) {
    if !window.IsOpen {
        return
    }
    window.RequestClose()
    Application.Run(window)
    if window.IsOpen {
        throw InvalidOperationException("Goo Gallery window did not close")
    }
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
    var failures int32 = 0

    RunGalleryScript(
        window,
        async () -> {
            await NextFramesAsync(window, 8)

            root.OpenShowcase(6)
            await NextFramesAsync(window, 24)
            failures = failures + await MeasureRunAsync(window, samples, "shader-3d-world")

            root.OpenShowcase(7)
            await NextFramesAsync(window, 24)
            failures = failures + await MeasureRunAsync(window, samples, "shader-radial-light")

            root.OpenShowcase(8)
            await NextFramesAsync(window, 24)
            failures = failures + await MeasureRunAsync(window, samples, "shader-dither")
        }
    )

    CloseCleanly(window)
    if failures > 0 {
        Console.WriteLine("gallery-bench: failed=" + failures.ToString())
        Environment.Exit(1)
    }
    Console.WriteLine("gallery-bench: passed=3")
}

async func MeasureRunAsync(window Window, samples[]float64, spot string) Task[int32] {
    await NextFramesAsync(window, 120)
    let completion = TaskCompletionSource[int32](TaskCreationOptions.RunContinuationsAsynchronously)
    let clock = Stopwatch.StartNew()
    var index int32 = 0
    var timer IDisposable? = nil
    timer = window.Every(
        TimeSpan.FromMilliseconds(1.0),
        () -> {
            samples[index] = float64(clock.ElapsedTicks) * 1000.0 / float64(Stopwatch.Frequency)
            clock.Restart()
            index = index + 1
            if index >= samples.Length {
                timer?.Dispose()
                Array.Sort(samples)
                let median = samples[300]
                let p95 = samples[569]
                Console.WriteLine(
                    "gallery-bench " + spot + ": median="
                    + median.ToString("F2") + "ms p95=" + p95.ToString("F2") + "ms"
                )
                completion.TrySetResult(
                    if median > 17.5 || p95 > 20.0 {
                        1
                    } else {
                        0
                    }
                )
            }
        }
    )
    return await completion.Task
}

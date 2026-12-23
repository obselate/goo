package GooDevTools

import Goo
import Goo.DevTools.Cli
import System
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq
import System.Threading

func Main() int32 {
    try {
        let args = Environment.GetCommandLineArgs()[1 ..]
        let cli = CommandLine.Parse(
            args.Length > 0 && args[0] == "--version" ? args : []string{"inspector"}.Concat(args).ToArray()
        )
        if cli.Has("version") || cli.Has("help") {
            Console.WriteLine(cli.Has("version") ? DiagnosticWire.Version : CommandLine.Help("inspector"))
            return 0
        }
        let sample = Environment.GetEnvironmentVariable("GOO_DEVTOOLS_SAMPLE") == "1"
        var pid int32?
        if let pidText = cli.Get("pid") {
            if !int32.TryParse(pidText, out var p) || p <= 0 {
                throw CliException("--pid must be a positive integer.")
            }
            pid = p
        }
        var seconds = 15.0
        if let wait = cli.Get("wait") {
            if !float64.TryParse(wait, NumberStyles.Float, CultureInfo.InvariantCulture, out seconds)
            || !float64.IsFinite(seconds) || seconds <= 0 || seconds > 300 {
                throw CliException("--wait must be a positive number of seconds, up to 300.")
            }
        }
        let project = cli.Get("project") ?? Directory.GetCurrentDirectory()
        if !Directory.Exists(project) && !File.Exists(project) {
            throw CliException("Project path does not exist: $project")
        }
        let dir = Directory.Exists(project) ? project : Path.GetDirectoryName(Path.GetFullPath(project))!!
        var selected DiscoveryDescriptor?
        if !sample {
            let pipe = cli.Get("pipe")
            let scanAndroid = string.IsNullOrWhiteSpace(pipe) && AndroidDiscovery.ShouldScan(cli.Get("project"))
            let started = Stopwatch.GetTimestamp()
            var nextAndroidScan = 0L
            while selected == nil && Stopwatch.GetElapsedTime(started).TotalSeconds < seconds {
                let now = Stopwatch.GetTimestamp()
                let pollAndroid = scanAndroid && (nextAndroidScan == 0L || now >= nextAndroidScan)
                if pollAndroid {
                    nextAndroidScan = now + Stopwatch.Frequency / 2
                }
                selected = Discovery.Select(
                    Discovery.Scan(dir, includeAndroid: pollAndroid),
                    pid,
                    pipe,
                    cli.Get("app"),
                    cli.Get("window"),
                    cli.Has("latest")
                )
                if selected == nil {
                    Thread.Sleep(100)
                }
            }
        }
        return RunWindow(selected, sample)
    } catch (exception CliException) {
        Console.Error.WriteLine("goo inspector: ${exception.Message}")
        return 2
    }
}

private func RunWindow(descriptor DiscoveryDescriptor?, sample bool) int32 {
    Application.Configure("Goo DevTools", DiagnosticWire.Version, "io.github.obselate.goo.devtools")
    let regFont = (family string, file string, weight int32) -> {
        let f = FontSource.FromPath(
            family,
            Path.Combine(AppContext.BaseDirectory, "Fonts", file),
            weight,
            false,
            0u,
            []FontVariation{FontVariation("wght", float32(weight))}
        )
        f.Register()
        return f
    }
    using let f4 = regFont("Vend Sans", "VendSans-VariableFont_wght.ttf", 400)
    using let f5 = regFont("Vend Sans", "VendSans-VariableFont_wght.ttf", 500)
    using let f6 = regFont("Vend Sans", "VendSans-VariableFont_wght.ttf", 600)
    using let fm = regFont("JetBrains Mono", "JetBrainsMono-VariableFont_wght.ttf", 400)
    let transport DiagnosticTransport = if sample {
        SampleDiagnosticTransport{}
    } else if let ep = descriptor {
        DiagnosticPipeTransport(
            DiagnosticEndpoint{
                ProcessId: ep.ProcessId,
                ProcessName: ep.ProcessName,
                PipeName: ep.Pipe,
                Protocol: DiagnosticProtocolVersion{Major: 1, Minor: 0},
                Transport: ep.Transport,
                DescriptorPath: ep.DescriptorPath,
                ApplicationName: ep.ApplicationName ?? "",
                WindowTitle: ep.WindowTitle ?? "",
                StartedAt: ep.StartedAt?.ToString("O") ?? "",
            }
        )
    } else {
        DiagnosticDisconnectedTransport{}
    }
    let session = DiagnosticSession(transport, sample)
    let root = DevToolsCell(session)
    let window = Window{
        Title: "Goo DevTools",
        Size: LayoutSize(1540, 960),
        MinSize: LayoutSize(800, 560),
        Backdrop: WindowBackdrop.Transparent,
        ResizeBand: 8.0F,
        Resizable: true,
        VSync: true,
        Background: Color.Transparent,
        Foreground: DevToolsTheme.Ink.TextColor,
        Root: root,
    }
    window.Decorated = false
    root.AttachWindow(window)
    if sample || descriptor != nil {
        session.Connect()
        session.Pump()
    }
    Application.Run(window)
    return 0
}

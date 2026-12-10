package Goo.DevTools.Cli

import Goo
import System
import System.Collections.Generic
import System.ComponentModel
import System.Diagnostics
import System.Globalization
import System.IO
import System.Linq
import System.Net.Sockets
import System.Reflection
import System.Runtime.InteropServices
import System.Text.Json
import System.Text.Json.Nodes
import System.Threading
import System.Threading.Tasks
import SystemObject = System.Object

internal shared class CliApplication {
    private data class LaunchSpec(FileName string, Arguments IReadOnlyList[string]) : IEquatable[LaunchSpec] { }

    internal let Version string = typeof(CliApplication)
        .Assembly
        .GetCustomAttribute[AssemblyInformationalVersionAttribute]()
        .InformationalVersion
        .Split('+')[0]

    internal func SelectInspectorDescriptor(
        descriptors IReadOnlyList[DiscoveryDescriptor],
        processId int32,
        watch bool,
        runtimeDirectory string,
        existingDescriptorPaths IReadOnlySet[string]? = nil,
        launchStartedAt DateTimeOffset? = nil
    ) DiscoveryDescriptor? {
        let directory = Path.GetFullPath(runtimeDirectory)
        var scoped_ = descriptors.Where(
            (item DiscoveryDescriptor) -> string.Equals(
                Path.GetDirectoryName(item.DescriptorPath),
                directory,
                StringComparison.OrdinalIgnoreCase
            )
        )
            .ToArray()
        if watch && existingDescriptorPaths != nil && (launchStartedAt != nil) {
            scoped_ = scoped_.Where(
                (item DiscoveryDescriptor) -> !existingDescriptorPaths.Contains(item.DescriptorPath) ||
                    item.StartedAt >= launchStartedAt
            )
                .ToArray()
        }
        return Discovery.Select(
            scoped_,
            if watch {
                nil
            } else {
                processId
            },
            nil,
            nil,
            nil,
            watch
        )
    }

    async func RunAsync(args[]string) int32 {
        try {
            let commandLine = CommandLine.Parse(args)
            if commandLine.Has("help") {
                return PrintHelp(commandLine)
            }
            if commandLine.Has("version") {
                if commandLine.Has("json") {
                    Console.WriteLine(
                        JsonSerializer.Serialize(
                            AnonymousType2_DBAF339DC932974B(
                                CliApplication.Version,
                                []string{"list", "input", "dev.input", "errors.structured", "process-tree-cleanup"}
                            )
                        )
                    )
                } else {
                    Console.WriteLine(CliApplication.Version)
                }
                return 0
            }
            ValidateArguments(commandLine)
            return switch commandLine.Command {
                case "help": PrintHelp(commandLine)
                case "mcp": await RunMcpAsync(commandLine)
                case "dev": await RunDevAsync(commandLine)
                case "render": await RunRenderAsync(commandLine)
                case "snapshot": await RunSnapshotAsync(commandLine)
                case "inspector": await RunInspectorAsync(commandLine)
                case "list": await RunList(commandLine)
                case "capture": await RunCaptureAsync(commandLine)
                case "input": await RunInputAsync(commandLine)
                default: throw CliException("Unknown command '${commandLine.Command}'. Run `goo help` for usage.")
            }
        } catch (exception CliException) {
            WriteError(
                args,
                exception.Message,
                exception.Code,
                exception.Phase,
                exception.MayHaveApplied,
                exception.RuntimeHello
            )
            return 2
        } catch (OperationCanceledException) {
            WriteError(args, "Operation cancelled.", "cancelled", "operation", false)
            return 130
        } catch (exception Exception) when exception is IOException ||
            exception is UnauthorizedAccessException ||
            exception is SocketException ||
            exception is Win32Exception {
            WriteError(args, exception.Message, "io-error", "operation", false)
            return 1
        }
    }

    private async func RunMcpAsync(commandLine CommandLine) int32 {
        let pluginRoot = commandLine.Get("plugin-root") ?? ""
        if commandLine.Has("verify") && pluginRoot == "" {
            throw CliException("Select the plugin directory with --plugin-root.")
        }
        return await Goo.PluginMcp.McpHost.RunAsync(pluginRoot, commandLine.Has("verify"))
    }

    private func ValidateArguments(commandLine CommandLine) {
        ParseOptionalInt(commandLine.Get("pid"), "pid")
        ParseWait(commandLine.Get("wait"))
        for value in commandLine.Environment {
            let separator = value.IndexOf('=')
            if separator <= 0 || value.IndexOf('\0') >= 0 {
                throw CliException("--env expects NAME=VALUE.")
            }
        }
        if commandLine.Command == "dev" {
            if commandLine.Has("wait") && !commandLine.Has("inspector") {
                throw CliException("--wait requires --inspector on goo dev.")
            }
            if commandLine.Trailing.Count != 0 && (commandLine.Has("configuration") || commandLine.Has("framework")) {
                throw CliException("--configuration and --framework cannot be used with an explicit child command.")
            }
            if commandLine.Has("auto-restart") && commandLine.Has("no-auto-restart") {
                throw CliException("--auto-restart and --no-auto-restart cannot be used together.")
            }
            if commandLine.Has("auto-restart") && commandLine.Has("no-watch") {
                throw CliException("--auto-restart cannot be used with --no-watch.")
            }
        }
        if commandLine.Command == "capture" {
            let format = commandLine.Get("format") ?? "png"
            if format != "png" && format != "rgba8" {
                throw CliException("--format must be png or rgba8.")
            }
            if commandLine.Has("json") && (!commandLine.Has("output") || commandLine.Get("output") == "-") {
                throw CliException("--json requires --output PATH for capture. Binary output cannot be JSON.")
            }
        }
        if commandLine.Command != "input" {
            return
        }
        if commandLine.Positionals.Count != 1 ||
            !CommandLine.InputEvents.Split(", ").Contains(commandLine.Positionals[0]) {
            throw CliException("Choose one input event. Valid events: ${CommandLine.InputEvents}.")
        }
        let eventName = commandLine.Positionals[0]
        let pointer = eventName is "click" or "pointer.move" or "pointer.down" or "pointer.up" or "wheel"
        let targeted = commandLine.Has("target") || commandLine.Has("node-id")
        for name in[]string{"x", "y", "offset-x", "offset-y", "button", "delta-x", "delta-y"} {
            if commandLine.Has(name) && !pointer {
                throw CliException("--$name applies only to pointer and wheel events.")
            }
        }
        if targeted && (commandLine.Has("x") || commandLine.Has("y")) {
            throw CliException("Use a target or --x and --y, not both.")
        }
        if commandLine.Has("x") != commandLine.Has("y") {
            throw CliException("--x and --y must be used together.")
        }
        if (commandLine.Has("offset-x") || commandLine.Has("offset-y")) && !targeted {
            throw CliException("--offset-x and --offset-y require --target or --node-id.")
        }
        if pointer && !targeted && !commandLine.Has("x") {
            throw CliException("Pointer and wheel events require --target, --node-id, or --x and --y.")
        }
        if commandLine.Has("button") &&
            (
            !(eventName is "click" or "pointer.down" or "pointer.up") ||
                ![]string{"Primary", "Secondary", "Middle", "Back", "Forward"}.Contains(
                commandLine.Get("button"),
                StringComparer.OrdinalIgnoreCase
            )
        ) {
            throw CliException(
                "--button must be Primary, Secondary, Middle, Back or Forward for click, pointer.down or pointer.up."
            )
        }
        if (commandLine.Has("delta-x") || commandLine.Has("delta-y")) && eventName != "wheel" {
            throw CliException("--delta-x and --delta-y apply only to wheel.")
        }
        if commandLine.Has("key") != (eventName is "key.down" or "key.up") {
            throw CliException("--key is required only for key.down and key.up.")
        }
        if commandLine.Has("text") != (eventName == "text") {
            throw CliException("--text is required only for the text event.")
        }
        if eventName is "reset" or "pointer.cancel" or "text" {
            for modifier in[]string{"alt", "ctrl", "shift", "super"} {
                if commandLine.Has(modifier) {
                    throw CliException("--$modifier does not apply to $eventName.")
                }
            }
        }
        if commandLine.Has("key") {
            let name = commandLine.Get("key")!!
            var key Goo.Key
            if !Enum.TryParse[Goo.Key](name, true, out key) || key == Goo.Key.Unknown || !string.Equals(
                Enum.GetName(typeof(Goo.Key), key),
                name,
                StringComparison.OrdinalIgnoreCase
            ) {
                throw CliException("Unknown key name: $name.")
            }
        }
        if commandLine.Has("text") && commandLine.Get("text")!!.Length > 16384 {
            throw CliException("--text is limited to 16384 UTF-16 units per request.")
        }
    }

    private async func RunInspectorAsync(commandLine CommandLine) int32 {
        let project = ResolveProject(commandLine.Get("project"))
        let directory = ResolveProjectDirectory(commandLine.Get("project"), project)
        let descriptor = await WaitForDescriptorAsync(
            directory,
            ParseOptionalInt(commandLine.Get("pid"), "pid"),
            commandLine,
            ParseWait(commandLine.Get("wait"))
        )
        LaunchInspector(descriptor, directory)
        return 0
    }

    private async func RunList(commandLine CommandLine) int32 {
        let project = ResolveProject(commandLine.Get("project"))
        let directory = ResolveProjectDirectory(commandLine.Get("project"), project)
        let timeout = ParseWait(commandLine.Get("wait"))
        let started = Stopwatch.GetTimestamp()
        var matches = Discovery.Matching(
            Discovery.Scan(directory),
            ParseOptionalInt(commandLine.Get("pid"), "pid"),
            commandLine.Get("pipe"),
            commandLine.Get("app"),
            commandLine.Get("window")
        )
        while matches.Count == 0 && commandLine.Has("wait") && Stopwatch.GetElapsedTime(started) < timeout {
            await Task.Delay(100)
            matches = Discovery.Matching(
                Discovery.Scan(directory),
                ParseOptionalInt(commandLine.Get("pid"), "pid"),
                commandLine.Get("pipe"),
                commandLine.Get("app"),
                commandLine.Get("window")
            )
        }
        let targets = (
            if commandLine.Has("latest") {
                matches.Take(1)
            } else {
                matches
            }
        )
            .Select(
            (item DiscoveryDescriptor) -> AnonymousType7_F72729B4BAF7F0FB(
                item.ProcessId,
                item.DisplayName,
                item.WindowId,
                item.WindowTitle,
                item.Protocol,
                item.Transport,
                item.Pipe
            )
        )
            .ToArray()
        if commandLine.Has("json") {
            Console.WriteLine(JsonSerializer.Serialize(AnonymousType1_FB3AF7D67DFD6DD2(targets)))
        } else {
            if targets.Length == 0 {
                Console.WriteLine("No running Goo apps found.")
                Console.WriteLine("Start an app with `goo dev --project path/to/App.gsproj`.")
            }
            for target in targets {
                Console.WriteLine("${target.process} pid=${target.pid} window=${target.window} title=${target.title}")
            }
        }
        return 0
    }

    private async func RunRenderAsync(commandLine CommandLine) int32 {
        if commandLine.Positionals.Count > 1 || (commandLine.Positionals.Count != 0 && commandLine.Has("project")) {
            throw CliException("Select one project with a positional path or --project.")
        }
        let project = ResolveProject(commandLine.Get("project") ?? commandLine.Positionals.FirstOrDefault()) ??
            throw CliException("Select an app project.")
        let listing = commandLine.Has("list")
        let output string? = if listing {
            nil
        } else {
            Path.GetFullPath(commandLine.Get("out") ?? throw CliException("--out is required."))
        }
        let theme = commandLine.Get("theme") ?? "light"
        if theme != "light" && theme != "dark" {
            throw CliException("--theme must be light or dark.")
        }
        let scaleText = commandLine.Get("scale") ?? "1"
        if !Double.TryParse(scaleText, NumberStyles.Float, CultureInfo.InvariantCulture, out var scale)
        || !Double.IsFinite(scale) || scale <= 0 {
            throw CliException("--scale must be finite and positive.")
        }
        if let size = commandLine.Get("size") {
            let parts = size.Split('x')
            if parts.Length != 2 || !Int32.TryParse(parts[0], out var width) || !Int32.TryParse(
                parts[1],
                out var height
            ) ||
                width <= 0 ||
                height <= 0 ||
                width * scale > 16384 ||
                height * scale > 16384 {
                throw CliException("--size must be positive WxH with at most 16384 pixels per side after scaling.")
            }
        }
        var pendingOutput string? = nil
        if let path = output {
            let directory = Path.GetDirectoryName(path)!!
            Directory.CreateDirectory(directory)
            pendingOutput = Path.Combine(directory, ".goo-render-${Guid.NewGuid():N}.png")
        }
        let executable = !project.EndsWith("proj", StringComparison.OrdinalIgnoreCase)
        let start = ProcessStartInfo{
            FileName: if executable {
                project
            } else {
                "dotnet"
            },
            UseShellExecute: false,
            WorkingDirectory: Path.GetDirectoryName(project)!!
        }
        if !executable {
            for argument in[]string{"run", "--project", project, "--no-launch-profile"} {
                start.ArgumentList.Add(argument)
            }
        }
        start.Environment.Remove("WAYLAND_DISPLAY")
        start.Environment.Remove("DISPLAY")
        start.Environment["SDL_VIDEODRIVER"] = "dummy"
        if let path = pendingOutput {
            start.Environment["GOO_RENDER_OUT"] = path
        }
        if listing {
            start.Environment["GOO_RENDER_LIST"] = "1"
        }
        start.Environment["GOO_RENDER_SCALE"] = scaleText
        start.Environment["GOO_RENDER_THEME"] = theme
        if let size = commandLine.Get("size") {
            start.Environment["GOO_RENDER_SIZE"] = size
        }
        if let scene = commandLine.Get("scene") {
            start.Environment["GOO_RENDER_SCENE"] = scene
        }
        if commandLine.Has("settle") {
            start.Environment["GOO_RENDER_SETTLE"] = "1"
        }
        try {
            using let process = Process.Start(start) ?? throw CliException("Could not start the app.")
            await process.WaitForExitAsync()
            if process.ExitCode != 0 {
                return process.ExitCode
            }
            if listing {
                return 0
            }
            guard let path = pendingOutput, let destination = output else {
                return 1
            }
            if !File.Exists(path) {
                throw CliException(
                    "The app did not render a frame. Use a Goo version that supports goo render and call Application.Run."
                )
            }
            File.Move(path, destination, true)
            Console.WriteLine("[goo] rendered $destination")
            return 0
        } finally {
            if let path = pendingOutput {
                File.Delete(path)
            }
        }
    }

    private async func RunDevAsync(commandLine CommandLine) int32 {
        let inspectorWait = ParseWait(commandLine.Get("wait"))
        let project = ResolveProject(commandLine.Get("project"))
        let projectDirectory = ResolveProjectDirectory(commandLine.Get("project"), project)
        let watch = !commandLine.Has("no-watch")
        let autoRestart = watch && !commandLine.Has("no-auto-restart") &&
            (commandLine.Has("auto-restart") || Console.IsInputRedirected)
        let launch = BuildLaunch(commandLine, project, watch)
        let runtimeDirectory = ResolveRuntimeDirectory(projectDirectory)
        Directory.CreateDirectory(runtimeDirectory)
        let startInfo = ProcessStartInfo{
            FileName: launch.FileName,
            UseShellExecute: false,
            WorkingDirectory: projectDirectory,
            RedirectStandardOutput: true,
            RedirectStandardError: true,
            CreateNoWindow: true
        }
        for argument in launch.Arguments {
            startInfo.ArgumentList.Add(argument)
        }
        startInfo.Environment["GOO_DEVTOOLS"] = "1"
        startInfo.Environment["GOO_DEVTOOLS_DIR"] = runtimeDirectory
        if commandLine.Has("input") {
            startInfo.Environment["GOO_DEVTOOLS_INPUT"] = "1"
        }
        ApplyEnvironmentOverrides(startInfo, commandLine)
        using let shutdown = CancellationTokenSource()
        using let terminateRegistration = RegisterShutdownSignal(PosixSignal.SIGTERM, shutdown)
        using let interruptRegistration = RegisterShutdownSignal(PosixSignal.SIGINT, shutdown)
        let cancelHandler ConsoleCancelEventHandler = (_ object?, eventArgs ConsoleCancelEventArgs) -> {
            eventArgs.Cancel = true
            shutdown.Cancel()
        }
        Console.CancelKeyPress += cancelHandler
        var inspectorLaunched = false
        var restarted = false
        try {
            while true {
                let launchStartedAt = DateTimeOffset.UtcNow
                let existingDescriptorPaths = if watch {
                    Discovery
                        .Scan(projectDirectory, includeStale: true)
                        .Where(
                        (item DiscoveryDescriptor) -> string.Equals(
                            Path.GetDirectoryName(item.DescriptorPath),
                            runtimeDirectory,
                            StringComparison.OrdinalIgnoreCase
                        )
                    )
                        .Select((item DiscoveryDescriptor) -> item.DescriptorPath)
                        .ToHashSet(StringComparer.OrdinalIgnoreCase)
                } else {
                    HashSet[string](StringComparer.OrdinalIgnoreCase)
                }
                var process Process? = nil
                var restartRequested = false
                try {
                    process = Process.Start(startInfo) ??
                        throw CliException("Could not start '${startInfo.FileName}'.", "launch-failed", "launch")
                    Console.WriteLine("[goo] started ${startInfo.FileName} (pid ${process.Id})")
                    Console.WriteLine("[goo] descriptors: $runtimeDirectory")
                    using let monitorCancellation = CancellationTokenSource()
                    using let restartTrigger = CancellationTokenSource()
                    using let iterationStop = CancellationTokenSource.CreateLinkedTokenSource(
                        shutdown.Token,
                        restartTrigger.Token
                    )
                    let reloadPath = Path.Combine(projectDirectory, ".goo", "reload.png")
                    let childProcessId = process.Id
                    let captureReload Func[Task] = async () -> {
                        try {
                            let descriptor = await WaitForDescriptorAsync(
                                projectDirectory,
                                childProcessId,
                                nil,
                                TimeSpan.FromSeconds(30),
                                monitorCancellation.Token,
                                runtimeDirectory,
                                watch,
                                existingDescriptorPaths,
                                launchStartedAt
                            )
                            await RunCaptureAsync(
                                CommandLine.Parse(
                                    []string{
                                        "capture",
                                        "--project",
                                        projectDirectory,
                                        "--pipe",
                                        descriptor.Pipe,
                                        "--output",
                                        reloadPath
                                    }
                                )
                            )
                            Console.WriteLine("[goo] reload frame: $reloadPath")
                        } catch (exception CliException) {
                            Console.Error.WriteLine("[goo] reload capture failed: ${exception.Message}")
                        } catch (OperationCanceledException) { }
                    }
                    let restartLatch = []int32{0}
                    let onRestartRequired Action[string] = (line string) -> {
                        if Interlocked.CompareExchange(&restartLatch[0], 1, 0) != 0 {
                            return
                        }
                        Console.Error.WriteLine("[goo] hot reload requires restart: $line")
                        if autoRestart {
                            Console.Error.WriteLine("[goo] restarting watched process...")
                            restartTrigger.Cancel()
                        }
                    }
                    let outputTask = Task.WhenAll(
                        ForwardOutputAsync(
                            process.StandardOutput,
                            false,
                            monitorCancellation.Token,
                            captureReload,
                            onRestartRequired
                        ),
                        ForwardOutputAsync(
                            process.StandardError,
                            true,
                            monitorCancellation.Token,
                            captureReload,
                            onRestartRequired
                        )
                    )
                    let inspectorTask = if !inspectorLaunched && commandLine.Has("inspector") {
                        inspectorLaunched = true
                        LaunchInspectorWhenReadyAsync(
                            projectDirectory,
                            process.Id,
                            watch,
                            runtimeDirectory,
                            existingDescriptorPaths,
                            launchStartedAt,
                            inspectorWait,
                            monitorCancellation.Token
                        )
                    } else {
                        Task.CompletedTask
                    }
                    let postRestartCaptureTask = if restarted {
                        captureReload()
                    } else {
                        Task.CompletedTask
                    }
                    var cancelled = false
                    try {
                        await process.WaitForExitAsync(iterationStop.Token)
                    } catch (OperationCanceledException) when shutdown.IsCancellationRequested {
                        cancelled = true
                        await StopOwnedProcessTreeAsync(process)
                    } catch (OperationCanceledException) when restartTrigger.IsCancellationRequested {
                        restartRequested = true
                        await StopOwnedProcessTreeAsync(process)
                    }
                    monitorCancellation.Cancel()
                    try {
                        await Task.WhenAll(outputTask, inspectorTask, postRestartCaptureTask)
                    } catch (OperationCanceledException) { }
                    if cancelled {
                        Console.Error.WriteLine("[goo] stopped owned process tree after cancellation")
                        return 130
                    }
                    if restartRequested && !shutdown.IsCancellationRequested {
                        restarted = true
                        continue
                    }
                    Console.WriteLine("[goo] process exited with code ${process.ExitCode}")
                    return process.ExitCode
                } finally {
                    if process != nil {
                        if !process.HasExited {
                            await StopOwnedProcessTreeAsync(process)
                        }
                        process.Dispose()
                    }
                }
            }
        } finally {
            Console.CancelKeyPress -= cancelHandler
        }
    }

    private async func RunSnapshotAsync(commandLine CommandLine) int32 {
        let project = ResolveProject(commandLine.Get("project"))
        let projectDirectory = ResolveProjectDirectory(commandLine.Get("project"), project)
        let processId = ParseOptionalInt(commandLine.Get("pid"), "pid")
        let descriptors = Discovery.Scan(projectDirectory)
        var descriptor DiscoveryDescriptor? = Discovery.Select(
            descriptors,
            processId,
            commandLine.Get("pipe"),
            commandLine.Get("app"),
            commandLine.Get("window"),
            commandLine.Has("latest")
        )
        if descriptor == nil {
            descriptor = await WaitForDescriptorAsync(
                projectDirectory,
                processId,
                commandLine,
                ParseWait(commandLine.Get("wait"))
            )
        }
        Console.Error.WriteLine(
            "[goo] attaching to ${descriptor.DisplayName} (pid ${descriptor.ProcessId}, ${descriptor.Transport}:${descriptor.Pipe})"
        )
        using let cancellation = CancellationTokenSource()
        cancellation.CancelAfter(ParseWait(commandLine.Get("wait")))
        await using let connection = await ConnectAsync(descriptor, cancellation.Token)
        var handshake string?
        try {
            handshake = await connection.HandshakeAsync(cancellation.Token)
        } catch (OperationCanceledException) {
            throw CliException("Timed out waiting for the Goo endpoint handshake.", "timeout", "handshake")
        }
        ValidateHandshake(handshake, descriptor)
        WriteProtocolLine(handshake!!, commandLine.Has("json"))
        var request JsonObject?
        try {
            request = await connection.RequestAsync(
                "snapshot",
                JsonObject(){["full"] = !commandLine.Has("compact")},
                cancellation.Token
            )
        } catch (exception Exception) when exception is OperationCanceledException ||
            exception is IOException ||
            exception is SocketException ||
            exception is JsonException {
            throw CliException(
                "The endpoint did not acknowledge the snapshot request.",
                "request-unconfirmed",
                "snapshot",
                false,
                handshake
            )
        }
        if request == nil {
            throw CliException(
                "The endpoint closed without acknowledging the snapshot request.",
                "request-unconfirmed",
                "snapshot",
                false,
                handshake
            )
        }
        if IsError(request) {
            DecorateError(request, "snapshot", false, handshake)
        } else if BoolValue(request["ok"]) != true {
            throw CliException(
                "The endpoint returned an invalid acknowledgement for snapshot.",
                "request-unconfirmed",
                "snapshot",
                false,
                handshake
            )
        }
        WriteProtocolLine(request.ToJsonString(), commandLine.Has("json"))
        return if BoolValue(request["ok"]) == false ||
            StringValue(request["type"]) == "error" ||
            request["error"] != nil {
            1
        } else {
            0
        }
    }

    private async func RunInputAsync(commandLine CommandLine) int32 {
        if commandLine.Positionals.Count != 1 {
            throw CliException(
                "Usage: goo input <click|pointer.move|pointer.down|pointer.up|pointer.cancel|wheel|key.down|key.up|text|reset> [options]"
            )
        }
        let eventName = commandLine.Positionals[0]
        if !(
            (
                eventName == "click" ||
                    eventName == "pointer.move" ||
                    eventName == "pointer.down" ||
                    eventName == "pointer.up" ||
                    eventName == "wheel"
            )
        ) &&
            (commandLine.Has("target") || commandLine.Has("node-id")) {
            throw CliException("--target and --node-id apply only to pointer and wheel events.")
        }
        var gesture string? = commandLine.Get("gesture")
        if commandLine.Has("gesture") && string.IsNullOrWhiteSpace(gesture) {
            throw CliException("--gesture needs the token returned by pointer.down or key.down.")
        }
        if gesture != nil && gesture.Length > 128 {
            throw CliException("--gesture is limited to 128 characters.")
        }
        if gesture == nil && (eventName is "pointer.down" or "key.down") {
            gesture = Guid.NewGuid().ToString("N")
        }
        let payload = JsonObject(){["event"] = eventName}
        for name in[]string{"key", "text", "button"} {
            if commandLine.Has(name) {
                payload[name] = commandLine.Get(name) ?? throw CliException("--$name needs a value.")
            }
        }
        if commandLine.Has("node-id") && commandLine.Has("target") {
            throw CliException("Use --target or --node-id, not both.")
        }
        if commandLine.Has("target") {
            let targetHandle = commandLine.Get("target")
            if string.IsNullOrWhiteSpace(targetHandle) || targetHandle.Length > 128 {
                throw CliException("--target needs an opaque target handle from the selected window snapshot.")
            }
            payload["target"] = targetHandle
        }
        if commandLine.Has("node-id") {
            if !int64.TryParse(
                commandLine.Get("node-id"),
                NumberStyles.None,
                CultureInfo.InvariantCulture,
                out var node
            ) ||
                node <= int64(0) {
                throw CliException("--node-id needs a positive node ID from the selected window snapshot.")
            }
            payload["nodeId"] = node
        }
        for (option, property) in[](string, string){
            ("x", "x"),
            ("y", "y"),
            ("offset-x", "offsetX"),
            ("offset-y", "offsetY"),
            ("delta-x", "deltaX"),
            ("delta-y", "deltaY")
        } {
            if !commandLine.Has(option) {
                continue
            }
            if !float64.TryParse(
                commandLine.Get(option),
                NumberStyles.Float,
                CultureInfo.InvariantCulture,
                out var value
            ) ||
                !float64.IsFinite(value) {
                throw CliException("--$option needs a finite number.")
            }
            payload[property] = value
        }
        payload["modifiers"] = JsonObject(){
            ["alt"] = commandLine.Has("alt"),
            ["ctrl"] = commandLine.Has("ctrl"),
            ["shift"] = commandLine.Has("shift"),
            ["super"] = commandLine.Has("super")
        }
        if payload.ToJsonString().Length > 65536 {
            throw CliException("Input request exceeds the endpoint request limit.")
        }
        let project = ResolveProject(commandLine.Get("project"))
        let projectDirectory = ResolveProjectDirectory(commandLine.Get("project"), project)
        let processId = ParseOptionalInt(commandLine.Get("pid"), "pid")
        let descriptor = Discovery.Select(
            Discovery.Scan(projectDirectory),
            processId,
            commandLine.Get("pipe"),
            commandLine.Get("app"),
            commandLine.Get("window"),
            commandLine.Has("latest")
        ) ??
            await WaitForDescriptorAsync(projectDirectory, processId, commandLine, ParseWait(commandLine.Get("wait")))
        using let timeout = CancellationTokenSource(ParseWait(commandLine.Get("wait")))
        await using let connection = await ConnectAsync(descriptor, timeout.Token)
        var handshake string?
        try {
            handshake = await connection.HandshakeAsync(timeout.Token)
        } catch (OperationCanceledException) {
            throw CliException("Timed out waiting for the Goo endpoint handshake.", "timeout", "handshake")
        }
        ValidateHandshake(handshake, descriptor)
        var gestureLease = false
        var targetHandles = false
        {
            using let hello = JsonDocument.Parse(handshake!!)
            if !hello.RootElement.TryGetProperty("capabilities", out var capabilities) ||
                capabilities.ValueKind != JsonValueKind.Array ||
                !capabilities.EnumerateArray().Any(
                (value JsonElement) -> value.ValueKind == JsonValueKind.String && value.GetString() == "input"
            ) {
                throw CliException(
                    "This endpoint does not permit input. Enable GOO_DEVTOOLS=1 and GOO_DEVTOOLS_INPUT=1 in the target application.",
                    "input-disabled",
                    "handshake",
                    false,
                    handshake
                )
            }
            gestureLease = capabilities.EnumerateArray().Any(
                (value JsonElement) -> value.ValueKind == JsonValueKind.String &&
                    value.GetString() == "input.gesture-lease"
            )
            targetHandles = capabilities.EnumerateArray().Any(
                (value JsonElement) -> value.ValueKind == JsonValueKind.String && value.GetString() == "target.handles"
            )
        }
        if commandLine.Has("target") && !targetHandles {
            throw CliException(
                "This endpoint does not support opaque target handles. Update the target application's Goo runtime.",
                "unsupported-capability",
                "handshake",
                false,
                handshake
            )
        }
        if gestureLease && gesture != nil {
            payload["gestureId"] = gesture
            if (eventName is "pointer.down" or "key.down") {
                Console.Error.WriteLine("[goo] gesture $gesture")
            }
        } else if !gestureLease && gesture != nil {
            Console.Error.WriteLine(
                "[goo] endpoint does not advertise gesture leases; ownership and abandoned-input cleanup are unavailable."
            )
        }
        if payload.ToJsonString().Length > 65536 {
            throw CliException("Input request exceeds the endpoint request limit.")
        }
        var response JsonObject?
        try {
            response = await connection.RequestAsync("input", payload, timeout.Token)
        } catch (OperationCanceledException) {
            throw CliException(
                "Timed out waiting for the input acknowledgement. Inspect state before another action and do not automatically retry input.",
                "timeout",
                "input",
                true,
                handshake
            )
        } catch (exception Exception) when exception is IOException || exception is SocketException {
            throw CliException(
                "The input acknowledgement was lost: ${exception.Message} Inspect state before another action and do not automatically retry input.",
                "input-unconfirmed",
                "input",
                true,
                handshake
            )
        }
        if response == nil {
            throw CliException(
                "The window closed before acknowledging input. Inspect state before another action and do not automatically retry input.",
                "input-unconfirmed",
                "input",
                true,
                handshake
            )
        }
        if IsError(response) {
            DecorateError(response, "input", true, handshake)
        }
        response["runtime"] ??= RuntimeStatus(handshake)
        WriteProtocolLine(response.ToJsonString(), commandLine.Has("json"))
        return if response["ok"]?.GetValue[bool]() == true {
            0
        } else {
            1
        }
    }

    private async func RunCaptureAsync(commandLine CommandLine) int32 {
        let project = ResolveProject(commandLine.Get("project"))
        let projectDirectory = ResolveProjectDirectory(commandLine.Get("project"), project)
        let processId = ParseOptionalInt(commandLine.Get("pid"), "pid")
        let descriptors = Discovery.Scan(projectDirectory)
        var descriptor DiscoveryDescriptor? = Discovery.Select(
            descriptors,
            processId,
            commandLine.Get("pipe"),
            commandLine.Get("app"),
            commandLine.Get("window"),
            commandLine.Has("latest")
        )
        if descriptor == nil {
            descriptor = await WaitForDescriptorAsync(
                projectDirectory,
                processId,
                commandLine,
                ParseWait(commandLine.Get("wait"))
            )
        }
        using let captureTimeout = CancellationTokenSource(ParseWait(commandLine.Get("wait")))
        await using let connection = await ConnectAsync(descriptor, captureTimeout.Token)
        var handshake string?
        try {
            handshake = await connection.HandshakeAsync(captureTimeout.Token)
        } catch (OperationCanceledException) {
            throw CliException("Timed out waiting for the Goo endpoint handshake.", "timeout", "handshake")
        }
        if handshake == nil {
            throw CliException(
                "The Goo endpoint closed before completing its protocol handshake.",
                "handshake-closed",
                "handshake"
            )
        }
        ValidateHandshake(handshake, descriptor)
        let payload = JsonObject(){
            ["window"] = commandLine.Get("window"),
            ["format"] = commandLine.Get("format") ?? "png"
        }
        var response JsonObject
        try {
            response = await RequestCaptureAsync(connection, payload, captureTimeout.Token)
        } catch (exception CliException) {
            throw CliException(exception.Message, exception.Code, exception.Phase, exception.MayHaveApplied, handshake)
        }
        if IsError(response) {
            DecorateError(response, "capture", false, handshake)
            let error = response["error"] as JsonObject
            throw CliException(
                StringValue(error?["message"]) ?? "The endpoint rejected the capture request.",
                StringValue(error?["code"]) ?? "capture-rejected",
                "capture",
                false,
                handshake
            )
        }
        return WriteCapture(response, commandLine.Get("output"), commandLine.Has("json"))
    }

    private async func RequestCaptureAsync(
        connection ProtocolConnection,
        payload JsonObject,
        cancellationToken CancellationToken
    ) JsonObject {
        while true {
            var response JsonObject?
            try {
                response = await connection.RequestAsync("capture", payload, cancellationToken)
            } catch (OperationCanceledException) {
                throw CliException(
                    "The capture did not complete before the Goo endpoint wait expired.",
                    "timeout",
                    "capture"
                )
            }
            if response == nil {
                throw CliException(
                    "The Goo endpoint closed without returning a capture.",
                    "capture-unconfirmed",
                    "capture"
                )
            }
            if !IsCapturePending(response) {
                return response
            }
            try {
                await Task.Delay(TimeSpan.FromMilliseconds(50), cancellationToken)
            } catch (OperationCanceledException) {
                throw CliException(
                    "The capture did not complete before the Goo endpoint wait expired.",
                    "timeout",
                    "capture"
                )
            }
        }
    }

    private func IsCapturePending(response JsonObject) bool {
        let payload = CapturePayload(response)
        return payload["pending"] is JsonValue value && value.TryGetValue[bool](out var pending) && pending
    }

    private async func ForwardOutputAsync(
        reader StreamReader,
        error bool,
        cancellationToken CancellationToken,
        captureReload Func[Task],
        onRestartRequired Action[string]
    ) {
        try {
            while true {
                let line string? = await reader.ReadLineAsync(cancellationToken)
                if line == nil {
                    return
                }
                if HotReloadReporter.IsRestartRequired(line) {
                    onRestartRequired(line)
                } else if HotReloadReporter.IsHotReloadUnavailable(line) {
                    Console.Error.WriteLine("[goo] hot reload unavailable: $line")
                }
                if error {
                    Console.Error.WriteLine(line)
                } else {
                    Console.WriteLine(line)
                }
                if HotReloadReporter.IsHotReloadApplied(line) {
                    await captureReload()
                }
            }
        } catch (OperationCanceledException) { }
    }

    private func RegisterShutdownSignal(
        signal PosixSignal,
        cancellation CancellationTokenSource
    ) PosixSignalRegistration? {
        if OperatingSystem.IsWindows() {
            return nil
        }
        return PosixSignalRegistration.Create(
            signal,
            (context PosixSignalContext) -> {
                context.Cancel = true
                cancellation.Cancel()
            }
        )
    }

    private async func StopOwnedProcessTreeAsync(process Process) {
        if !process.HasExited {
            try {
                process.Kill(true)
            } catch (InvalidOperationException) { }
        }
        using let timeout = CancellationTokenSource(TimeSpan.FromSeconds(5))
        try {
            await process.WaitForExitAsync(timeout.Token)
        } catch (OperationCanceledException) {
            throw CliException(
                "The owned process tree did not stop within five seconds.",
                "cleanup-timeout",
                "shutdown"
            )
        }
    }

    private async func LaunchInspectorWhenReadyAsync(
        projectDirectory string,
        processId int32,
        watch bool,
        runtimeDirectory string,
        existingDescriptorPaths IReadOnlySet[string],
        launchStartedAt DateTimeOffset,
        timeout TimeSpan,
        cancellationToken CancellationToken
    ) {
        try {
            let descriptor = await WaitForDescriptorAsync(
                projectDirectory,
                if watch {
                    nil
                } else {
                    processId
                },
                nil,
                timeout,
                cancellationToken,
                runtimeDirectory,
                watch,
                existingDescriptorPaths,
                launchStartedAt
            )
            LaunchInspector(descriptor, projectDirectory)
        } catch (exception CliException) {
            Console.Error.WriteLine("[goo] ${exception.Message}")
        } catch (OperationCanceledException) { }
    }

    private async func WaitForDescriptorAsync(
        projectDirectory string,
        processId int32?,
        commandLine CommandLine?,
        timeout TimeSpan,
        cancellationToken CancellationToken = default(CancellationToken),
        runtimeDirectory string? = nil,
        latest bool = false,
        existingDescriptorPaths IReadOnlySet[string]? = nil,
        launchStartedAt DateTimeOffset? = nil
    ) DiscoveryDescriptor {
        let started = Stopwatch.GetTimestamp()
        while Stopwatch.GetElapsedTime(started) < timeout {
            let descriptors = Discovery
                .Scan(projectDirectory)
                .Where(
                (item DiscoveryDescriptor) -> runtimeDirectory == nil || string.Equals(
                    Path.GetDirectoryName(item.DescriptorPath),
                    Path.GetFullPath(runtimeDirectory),
                    StringComparison.OrdinalIgnoreCase
                )
            )
                .ToArray()
            let latestSelection = latest || commandLine?.Has("latest") == true
            let descriptor DiscoveryDescriptor? = if commandLine == nil && runtimeDirectory != nil {
                SelectInspectorDescriptor(
                    descriptors,
                    processId ?? 0,
                    latestSelection,
                    runtimeDirectory,
                    existingDescriptorPaths,
                    launchStartedAt
                )
            } else {
                Discovery.Select(
                    descriptors,
                    processId,
                    commandLine?.Get("pipe"),
                    commandLine?.Get("app"),
                    commandLine?.Get("window"),
                    latestSelection
                )
            }
            if descriptor != nil {
                return descriptor
            }
            await Task.Delay(TimeSpan.FromMilliseconds(100), cancellationToken)
        }
        let all = Discovery.Scan(projectDirectory)
        throw CliException(
            Discovery.DescribeNoMatch(
                all,
                projectDirectory,
                processId,
                commandLine?.Get("pipe"),
                commandLine?.Get("app"),
                commandLine?.Get("window")
            )
        )
    }

    private async func ConnectAsync(
        descriptor DiscoveryDescriptor,
        cancellationToken CancellationToken
    ) ProtocolConnection {
        try {
            return await ProtocolConnection.ConnectAsync(descriptor, TimeSpan.FromSeconds(5), cancellationToken)
        } catch (OperationCanceledException) {
            throw CliException("Timed out connecting to ${descriptor.DisplayName} at ${descriptor.Pipe}.")
        } catch (exception SocketException) {
            throw CliException(
                "Could not connect to ${descriptor.DisplayName} at ${descriptor.Pipe}: ${exception.Message}"
            )
        } catch (exception IOException) {
            throw CliException(
                "Could not connect to ${descriptor.DisplayName} at ${descriptor.Pipe}: ${exception.Message}"
            )
        }
    }

    private func ValidateHandshake(handshake string?, descriptor DiscoveryDescriptor) {
        if handshake == nil {
            throw CliException(
                "The Goo endpoint at ${descriptor.Pipe} closed before completing its protocol handshake."
            )
        }
        if !ProtocolConnection.TryParse(handshake, out var message) || !string.Equals(
            StringValue(message!!["protocol"]),
            Discovery.Protocol,
            StringComparison.OrdinalIgnoreCase
        ) {
            throw CliException("The Goo endpoint at ${descriptor.Pipe} did not confirm protocol ${Discovery.Protocol}.")
        }
        if IntegerValue(message!!["pid"]) != descriptor.ProcessId || !string.Equals(
            StringValue(message!!["windowId"]),
            descriptor.WindowId,
            StringComparison.Ordinal
        ) {
            throw CliException("The Goo endpoint at ${descriptor.Pipe} did not confirm descriptor PID/window identity.")
        }
    }

    private func WriteCapture(response JsonObject, outputPath string?, json bool) int32 {
        let payload = CapturePayload(response)
        let responseType = StringValue(payload["type"]) ?? StringValue(response["type"])
        let ok = BoolValue(response["ok"])
        if string.Equals(responseType, "error", StringComparison.OrdinalIgnoreCase) || ok == false {
            var error string? = StringValue(payload["message"]) ??
                StringValue(payload["error"]) ??
                StringValue(response["message"]) ??
                StringValue(response["error"])
            var code = "capture-rejected"
            if error == nil && payload["error"] is JsonObject errorObject {
                code = StringValue(errorObject["code"]) ?? code
                error = StringValue(errorObject["message"]) ?? StringValue(errorObject["code"])
            }
            if response["error"] is JsonObject responseError {
                code = StringValue(responseError["code"]) ?? code
                error ??= StringValue(responseError["message"])
            }
            error ??= "The endpoint rejected the capture request."
            throw CliException(error, code, "capture")
        }
        let format = StringValue(payload["format"])
        let rgbaData string? = StringValue(payload["rgbaBase64"])
        if rgbaData != nil || IsRgbaFormat(format) {
            let encoded = rgbaData ??
                StringValue(payload["data"]) ??
                StringValue(payload["contentBase64"]) ??
                throw CliException("The endpoint returned an RGBA capture without pixel data.")
            let rgba = DecodeCaptureData(encoded)
            let width = IntegerValue(payload["width"]) ??
                throw CliException("The endpoint returned an RGBA capture without a width.")
            let height = IntegerValue(payload["height"]) ??
                throw CliException("The endpoint returned an RGBA capture without a height.")
            let stride = IntegerValue(payload["stride"]) ?? checked(width * 4)
            let resolutionShift = IntegerValue(payload["layerResolutionShift"]) ?? 0
            if resolutionShift > 0 {
                Console.Error.WriteLine(
                    "capture: offscreen layers rendered at 1/${1 << resolutionShift} resolution under GPU memory pressure (layerResolutionShift=${resolutionShift})"
                )
            }
            if width <= 0 || height <= 0 {
                throw CliException("The endpoint returned an RGBA capture with invalid dimensions.")
            }
            let rowBytes = checked(width * 4)
            if stride < rowBytes || rgba.LongLength < int64(stride) * int64(height) {
                throw CliException("The endpoint returned an RGBA capture with an invalid stride or payload length.")
            }
            return WriteCaptureBytes(
                ImageSource.EncodePng(width, height, rgba, true, Int32.MaxValue, stride),
                outputPath,
                json,
                resolutionShift
            )
        }
        let data string? = StringValue(payload["contentBase64"]) ??
            StringValue(payload["base64"]) ??
            StringValue(payload["data"])
        if data == nil {
            Console.WriteLine(response.ToJsonString(JsonSerializerOptions{WriteIndented: true}))
            return 0
        }
        return WriteCaptureBytes(DecodeCaptureData(data), outputPath, json)
    }

    private func DecodeCaptureData(data string)[]uint8 {
        try {
            return Convert.FromBase64String(data)
        } catch (exception FormatException) {
            throw CliException("The endpoint returned invalid capture data: ${exception.Message}")
        }
    }

    private func WriteCaptureBytes(bytes[]uint8, outputPath string?, json bool, resolutionShift int32 = 0) int32 {
        if string.IsNullOrWhiteSpace(outputPath) || outputPath == "-" {
            Console.OpenStandardOutput().Write(bytes)
            return 0
        }
        if IsPngPath(outputPath) && !bytes.AsSpan().StartsWith([]uint8{137, 80, 78, 71, 13, 10, 26, 10}) {
            throw CliException(
                "The endpoint returned bytes that are not a PNG; refusing to write raw data to a .png path."
            )
        }
        let fullPath = Path.GetFullPath(outputPath)
        let parent = Path.GetDirectoryName(fullPath)
        if !string.IsNullOrWhiteSpace(parent) {
            Directory.CreateDirectory(parent)
        }
        File.WriteAllBytes(fullPath, bytes)
        if json {
            Console.WriteLine(
                JsonObject(){
                    ["output"] = fullPath,
                    ["bytes"] = bytes.Length,
                    ["layerResolutionShift"] = resolutionShift,
                }.ToJsonString()
            )
        } else {
            Console.WriteLine(fullPath)
        }
        return 0
    }

    private func CapturePayload(response JsonObject) JsonObject -> response["payload"] as JsonObject ?? response

    private func IsError(response JsonObject) bool -> BoolValue(response["ok"]) == false ||
        StringValue(response["type"]) == "error" ||
        response["error"] != nil

    private func DecorateError(response JsonObject, phase string, defaultMayHaveApplied bool, runtimeHello string?) {
        let error = response["error"] as JsonObject ??
            (response["payload"] as JsonObject)?["error"] as JsonObject ??
            JsonObject(){
            ["code"] = "request-rejected",
            ["message"] = StringValue((response["payload"] as JsonObject)?["message"]) ??
                StringValue(response["message"]) ??
                "The endpoint rejected the request."
        }
        let code = StringValue(error["code"])
        let rejectedBeforeDispatch = (
            code is "stale-target" or
                "input-disabled" or
                "gesture-owned" or
                "gesture-expired" or
                "target-not-actionable" or
                "permission-denied" or
                "unsupported" or
                "invalid-request"
        )
        error["phase"] ??= phase
        error["mayHaveApplied"] ??= defaultMayHaveApplied && !rejectedBeforeDispatch
        error["cliVersion"] ??= CliApplication.Version
        error["runtime"] ??= RuntimeStatus(runtimeHello)
        if response["error"] == nil {
            response["error"] = error.DeepClone()
        }
    }

    private func RuntimeStatus(handshake string?) JsonObject {
        let hello = if string.IsNullOrWhiteSpace(handshake) {
            default(JsonObject?)
        } else {
            JsonNode.Parse(handshake) as JsonObject
        }
        let rawCapabilities JsonArray? = hello?["capabilities"] as JsonArray
        let validCapabilities = rawCapabilities != nil && rawCapabilities.All(
            (item JsonNode?) -> StringValue(item) != nil
        )
        let capabilities = if validCapabilities {
            cast[JsonArray](rawCapabilities!!.DeepClone())
        } else {
            JsonArray()
        }
        let identity = JsonObject(){
            ["pid"] = hello?["pid"]?.DeepClone(),
            ["windowId"] = hello?["windowId"]?.DeepClone(),
            ["sessionId"] = hello?["sessionId"]?.DeepClone()
        }
        return JsonObject(){
            ["runtimeVersion"] = hello?["runtimeVersion"]?.DeepClone() ?? JsonValue.Create("unavailable"),
            ["protocol"] = hello?["protocol"]?.DeepClone() ?? JsonValue.Create("unavailable"),
            ["protocolVersion"] = hello?["version"]?.DeepClone() ?? JsonValue.Create("unavailable"),
            ["capabilities"] = capabilities,
            ["runtimeOverrideProperties"] = hello?["runtimeOverrideProperties"]?.DeepClone() ?? JsonValue.Create(
                "unavailable"
            ),
            ["identity"] = identity,
            ["inputPermission"] = if !validCapabilities {
                "unavailable"
            } else {
                (
                    if capabilities.Any((item JsonNode?) -> StringValue(item) == "input") {
                        "enabled"
                    } else {
                        "disabled"
                    }
                )
            },
            ["inspectMode"] = hello?["inspectMode"]?.DeepClone() ?? JsonValue.Create("unavailable")
        }
    }

    private func IsRgbaFormat(format string?) bool -> format != nil && format.StartsWith(
        "rgba8",
        StringComparison.OrdinalIgnoreCase
    )

    private func IsPngPath(path string) bool -> string.Equals(
        Path.GetExtension(path),
        ".png",
        StringComparison.OrdinalIgnoreCase
    )

    private func StringValue(node JsonNode?) string? -> if node is JsonValue value && value.TryGetValue[string](
        out var text
    ) {
        text
    } else {
        nil
    }

    private func BoolValue(node JsonNode?) bool? -> if node is JsonValue value && value.TryGetValue[bool](
        out var result
    ) {
        result
    } else {
        nil
    }

    private func IntegerValue(node JsonNode?) int32? {
        if node is not JsonValue value {
            return nil
        }
        if value.TryGetValue[int32](out var result) {
            return result
        }
        return if value.TryGetValue[int64](out var longResult) &&
            (longResult >= int64(int32.MinValue) && longResult <= int64(int32.MaxValue)) {
            int32(longResult)
        } else {
            nil
        }
    }

    private func LaunchInspector(descriptor DiscoveryDescriptor, projectDirectory string) {
        let executable string? = InspectorLauncher.Find(projectDirectory)
        if executable == nil {
            throw CliException(
                "The bundled inspector is missing. Run `dotnet tool update --global Goo.DevTools --version $Version`."
            )
        }
        try {
            let process Process? = InspectorLauncher.Launch(executable, descriptor)
            if process == nil {
                throw InvalidOperationException("Process.Start returned no process.")
            }
            process.Dispose()
            Console.Error.WriteLine("[goo] launched inspector $executable")
        } catch (exception Exception) when exception is Win32Exception ||
            exception is InvalidOperationException ||
            exception is IOException {
            throw CliException("Could not launch inspector '$executable': ${exception.Message}")
        }
    }

    private func BuildLaunch(commandLine CommandLine, project string?, watch bool) LaunchSpec {
        if commandLine.Trailing.Count != 0 {
            let fileName = commandLine.Trailing[0]
            let arguments = commandLine.Trailing.Skip(1).ToList()
            if watch && Path.GetFileNameWithoutExtension(fileName).Equals(
                "dotnet",
                StringComparison.OrdinalIgnoreCase
            ) &&
                arguments.Count != 0 &&
                arguments[0].Equals("run", StringComparison.OrdinalIgnoreCase) {
                arguments.Insert(0, "watch")
            }
            return LaunchSpec(fileName, arguments)
        }
        if project == nil {
            throw CliException("No Goo project was found. Pass --project path/to/App.gsproj or add a command after --.")
        }
        let projectArguments = List[string]()
        if watch {
            projectArguments.Add("watch")
        }
        projectArguments.Add("run")
        projectArguments.Add("--no-launch-profile")
        projectArguments.Add("--project")
        projectArguments.Add(project)
        let configuration = commandLine.Get("configuration")
        if !string.IsNullOrWhiteSpace(configuration) {
            if watch && string.Equals(configuration, "Release", StringComparison.OrdinalIgnoreCase) {
                Console.Error.WriteLine(
                    "[goo] warning: --configuration Release enables compiler optimizations that disable hot reload. Pass --no-watch or use Debug."
                )
            }
            projectArguments.Add("--configuration")
            projectArguments.Add(configuration)
        }
        let framework = commandLine.Get("framework")
        if !string.IsNullOrWhiteSpace(framework) {
            projectArguments.Add("--framework")
            projectArguments.Add(framework)
        }
        return LaunchSpec("dotnet", projectArguments)
    }

    private func ResolveProject(value string?) string? {
        if !string.IsNullOrWhiteSpace(value) {
            let path = Path.GetFullPath(value)
            if Directory.Exists(path) {
                return FindProjectInDirectory(path)
            }
            if !File.Exists(path) {
                throw CliException("Project path does not exist: $path")
            }
            return path
        }
        return FindProjectInDirectory(Environment.CurrentDirectory, false)
    }

    private func ResolveProjectDirectory(value string?, project string?) string {
        if project != nil {
            return Path.GetDirectoryName(project)!!
        }
        if !string.IsNullOrWhiteSpace(value) {
            let path = Path.GetFullPath(value)
            if Directory.Exists(path) {
                return path
            }
        }
        return Environment.CurrentDirectory
    }

    private func FindProjectInDirectory(directory string, failOnMultiple bool = true) string? {
        let projects = Directory
            .EnumerateFiles(directory, "*.*proj", SearchOption.TopDirectoryOnly)
            .Where(
            (path string) -> path.EndsWith(".gsproj", StringComparison.OrdinalIgnoreCase) || path.EndsWith(
                ".csproj",
                StringComparison.OrdinalIgnoreCase
            ) ||
                path.EndsWith(".fsproj", StringComparison.OrdinalIgnoreCase) || path.EndsWith(
                ".vbproj",
                StringComparison.OrdinalIgnoreCase
            )
        )
            .OrderBy(
            (path string) -> if path.EndsWith(".gsproj", StringComparison.OrdinalIgnoreCase) {
                0
            } else if path.EndsWith(".csproj", StringComparison.OrdinalIgnoreCase) {
                1
            } else if path.EndsWith(".fsproj", StringComparison.OrdinalIgnoreCase) {
                2
            } else {
                3
            }
        )
            .ThenBy((path string) -> path, StringComparer.OrdinalIgnoreCase)
            .ToArray()
        if projects.Length > 1 && failOnMultiple {
            throw CliException("More than one project exists in $directory. Pass --project explicitly.")
        }
        return projects.FirstOrDefault()
    }

    private func ResolveRuntimeDirectory(projectDirectory string) string {
        let configured = Environment.GetEnvironmentVariable("GOO_DEVTOOLS_DIR")
        if !string.IsNullOrWhiteSpace(configured) {
            return Path.GetFullPath(configured)
        }
        return Path.Combine(projectDirectory, ".goo", "devtools")
    }

    private func ApplyEnvironmentOverrides(startInfo ProcessStartInfo, commandLine CommandLine) {
        for value in commandLine.Environment {
            let separator = value.IndexOf('=')
            startInfo.Environment[value[.. separator]] = value[(separator + 1) ..]
        }
    }

    private func ParseOptionalInt(value string?, name string) int32? {
        if string.IsNullOrWhiteSpace(value) {
            return nil
        }
        if int32.TryParse(value, out var parsed) && parsed > 0 {
            return parsed
        }
        throw CliException("--$name must be a positive integer.")
    }

    private func ParseWait(value string?) TimeSpan {
        if string.IsNullOrWhiteSpace(value) {
            return TimeSpan.FromSeconds(15)
        }
        if float64.TryParse(value, NumberStyles.Float, CultureInfo.InvariantCulture, out var seconds) &&
            float64.IsFinite(seconds) && seconds > 0.0 && seconds <= 300.0 {
            return TimeSpan.FromSeconds(seconds)
        }
        throw CliException("--wait must be a positive number of seconds, up to 300.")
    }

    private func WriteError(
        args[]string,
        message string,
        code string,
        phase string,
        mayHaveApplied bool,
        runtimeHello string? = nil
    ) {
        if WantsJson(args) {
            Console.WriteLine(
                JsonSerializer.Serialize(
                    AnonymousType2_51AC67F57FE22AA3(
                        "error",
                        AnonymousType6_BBEA7366A338EF9D(
                            code,
                            message,
                            phase,
                            mayHaveApplied,
                            CliApplication.Version,
                            RuntimeStatus(runtimeHello)
                        )
                    )
                )
            )
            return
        }
        Console.Error.WriteLine("goo: $message")
    }

    private func WantsJson(args[]string) bool {
        for argument in args {
            if argument == "--" {
                return false
            }
            if argument == "--json" {
                return true
            }
        }
        return false
    }

    private func WriteProtocolLine(line string, json bool) {
        Console.WriteLine(ProtocolConnection.FormatLine(line, json))
    }

    private func PrintHelp(commandLine CommandLine) int32 {
        let help = CommandLine.Help(commandLine.Command)
        if commandLine.Has("json") {
            Console.WriteLine(JsonObject(){["help"] = help, ["reference"] = CommandLine.Reference()}.ToJsonString())
        } else {
            Console.WriteLine(help)
        }
        return 0
    }
}

internal shared class HotReloadReporter {
    private let RestartPhrases[]string = []string{
        "requires restart",
        "restart required",
        "restart is required",
        "cannot be applied",
        "could not apply",
        "hot reload was not applied",
        "rude edit"
    }

    func IsRestartRequired(line string) bool ->
    line.Contains("GSHR1001", StringComparison.Ordinal) || line.Contains("GSHR1002", StringComparison.Ordinal) ||
        RestartPhrases.Any((phrase string) -> line.Contains(phrase, StringComparison.OrdinalIgnoreCase))

    func IsHotReloadUnavailable(line string) bool ->
    line.Contains("GSHR1000", StringComparison.Ordinal) || line.Contains("GSHR1003", StringComparison.Ordinal) ||
        line.Contains("GSHR1005", StringComparison.Ordinal) || line.Contains(
        "Project does not support Hot Reload",
        StringComparison.OrdinalIgnoreCase
    )

    func IsHotReloadApplied(line string) bool ->
    line.StartsWith("G# hot reload: applied ", StringComparison.Ordinal) || line.Contains(
        "Hot reload of changes succeeded",
        StringComparison.OrdinalIgnoreCase
    ) ||
        line.Contains("Hot reload succeeded", StringComparison.OrdinalIgnoreCase)
}

internal data class AnonymousType2_DBAF339DC932974B(version string, features[]string?) { }

internal data class AnonymousType7_F72729B4BAF7F0FB(
    pid int32,
    process string,
    window string?,
    title string?,
    protocol string,
    transport string,
    pipe string
) { }

internal data class AnonymousType1_FB3AF7D67DFD6DD2(targets[]AnonymousType7_F72729B4BAF7F0FB?) { }

internal data class AnonymousType6_BBEA7366A338EF9D(
    code string,
    message string,
    phase string,
    mayHaveApplied bool,
    cliVersion string,
    runtime JsonObject
) { }

internal data class AnonymousType2_51AC67F57FE22AA3(type string, error AnonymousType6_BBEA7366A338EF9D) { }

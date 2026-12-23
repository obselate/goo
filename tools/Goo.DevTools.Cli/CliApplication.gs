package Goo.DevTools.Cli

import Goo
import Goo.DevTools.Cli.CommandLine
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
import System.Text
import System.Text.Json
import System.Text.Json.Nodes
import System.Threading
import System.Threading.Tasks

internal shared class CliApplication {
    let PngMagic[]uint8 = []uint8{137, 80, 78, 71, 13, 10, 26, 10}
    data class LaunchSpec(FileName string, Args IReadOnlyList[string]) : IEquatable[LaunchSpec] { }

    let Version string = typeof(CliApplication).Assembly
        .GetCustomAttribute[AssemblyInformationalVersionAttribute]().InformationalVersion.Split('+')[0]

    func Sp(s string)[]string -> s.Split(' ')
    func Out(s string) -> Console.WriteLine(s)
    func Err(s string) -> Console.Error.WriteLine(s)
    func Log(s string) -> Out("[goo] $s")
    func LogE(s string) -> Err("[goo] $s")
    func Full(p string) string -> Path.GetFullPath(p)
    func DirOf(p string) string? -> Path.GetDirectoryName(p)
    func Env(k string) string? -> Environment.GetEnvironmentVariable(k)
    func Cmb(a string, b string) string -> Path.Combine(a, b)
    func JO() JsonObject -> JsonObject()
    func JA() JsonArray -> JsonArray()
    func Js(o JsonNode) string -> o.ToJsonString()
    func Dc(n JsonNode?) JsonNode? -> n?.DeepClone()
    func J1(k string, v JsonNode?) JsonObject -> JsonObject(){[k] = v}
    func J2(k1 string, v1 JsonNode?, k2 string, v2 JsonNode?) JsonObject -> JsonObject(){[k1] = v1, [k2] = v2}
    func Ex(
        m string, c string = "invalid-argument", ph string = "validation",
        app bool = false, hs string? = nil
    ) CliException -> CliException(m, c, ph, app, hs)
    func F64(s string?, out v float64) bool ->
        float64.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out v) && float64.IsFinite(v)
    func Str(n JsonNode?) string? -> n is JsonValue v && v.TryGetValue[string](out var s) ? s : nil
    func Bool(n JsonNode?) bool? -> n is JsonValue v && v.TryGetValue[bool](out var b) ? b : nil
    func Int(n JsonNode?) int32? {
        if n is not JsonValue v { return nil }
        if v.TryGetValue[int32](out var i) { return i }
        return v.TryGetValue[int64](out var l) && l >= int32.MinValue && l <= int32.MaxValue ? int32(l) : nil
    }
    func JArr(xs IEnumerable[string]) JsonArray {
        let a = JA()
        for x in xs { a.Add(x) }
        return a
    }

    func SelectInspectorDescriptor(
        descriptors IReadOnlyList[DiscoveryDescriptor], processId int32, watch bool,
        runtimeDirectory string, existingDescriptorPaths IReadOnlySet[string]? = nil,
        launchStartedAt DateTimeOffset? = nil
    ) DiscoveryDescriptor? {
        let dir = Full(runtimeDirectory)
        var scoped = descriptors.Where(x -> EqI(DirOf(x.DescriptorPath), dir)).ToArray()
        if watch && existingDescriptorPaths != nil && launchStartedAt != nil {
            scoped = scoped.Where(x ->
                !existingDescriptorPaths.Contains(x.DescriptorPath) || x.StartedAt >= launchStartedAt).ToArray()
        }
        return Discovery.Select(scoped, watch ? nil : processId, nil, nil, nil, watch)
    }

    async func RunAsync(args[]string) int32 {
        try {
            let cli = CommandLine.Parse(args)
            if cli.Has("help") { return PrintHelp(cli) }
            if cli.Has("version") {
                Out(cli.Has("json") ? Js(J2("version", Version, "features",
                    JArr(Sp("list input dev.input errors.structured process-tree-cleanup")))) : Version)
                return 0
            }
            ParseOptInt(cli.Get("pid"), "pid")
            ParseWait(cli.Get("wait"))
            for v in cli.Environment { Req(v.IndexOf('=') > 0 && v.IndexOf('\0') < 0, "--env expects NAME=VALUE.") }
            return switch cli.Command {
                case "help": PrintHelp(cli)
                case "mcp": {
                    let root = cli.Get("plugin-root") ?? ""
                    Req(!cli.Has("verify") || root != "", "Select the plugin directory with --plugin-root.")
                    await Goo.PluginMcp.McpHost.RunAsync(root, cli.Has("verify"))
                }
                case "dev": await RunDevAsync(cli)
                case "render": await RunRenderAsync(cli)
                case "snapshot": await RunSnapshotAsync(cli)
                case "inspector": {
                    let (dir, d) = await ResolveTargetAsync(cli)
                    LaunchInspector(d, dir)
                    0
                }
                case "list": await RunList(cli)
                case "capture": await RunCaptureAsync(cli)
                case "input": await RunInputAsync(cli)
                default: throw Ex("Unknown command '${cli.Command}'. Run `goo help` for usage.")
            }
        } catch (ex CliException) {
            WriteError(args, ex.Message, ex.Code, ex.Phase, ex.MayHaveApplied, ex.RuntimeHello)
            return ex.Code == "invalid-argument" ? 2 : 1
        } catch (OperationCanceledException) {
            WriteError(args, "Operation cancelled.", "cancelled", "operation", false)
            return 130
        } catch (ex Exception) when ex is IOException or UnauthorizedAccessException or
            SocketException or Win32Exception {
            WriteError(args, ex.Message, "io-error", "operation", false)
            return 1
        }
    }

    func ShouldScanAndroid(cli CommandLine?) bool ->
        cli == nil ? AndroidDiscovery.ShouldScan() : Blank(cli.Get("pipe")) && AndroidDiscovery.ShouldScan(cli.Get("project"))

    async func ResolveTargetAsync(cli CommandLine) (string, DiscoveryDescriptor) {
        let (dir, pid) = (ResolveProjectDir(cli.Get("project"), ResolveProject(cli.Get("project"))),
            ParseOptInt(cli.Get("pid"), "pid"))
        let pipe = cli.Get("pipe")
        let scanAndroid = ShouldScanAndroid(cli)
        let d = Discovery.Select(Discovery.Scan(dir, includeAndroid: scanAndroid), pid, pipe, cli.Get("app"),
            cli.Get("window"), cli.Has("latest")) ??
            await WaitForDescriptorAsync(dir, pid, cli, ParseWait(cli.Get("wait")))
        return (dir, d)
    }

    async func OpenEndpointAsync(
        cli CommandLine, ct CancellationToken, log bool = false
    ) (DiscoveryDescriptor, ProtocolConnection, string) {
        let (_, d) = await ResolveTargetAsync(cli)
        if log { LogE("attaching to ${d.DisplayName} (pid ${d.ProcessId}, ${d.Transport}:${d.Pipe})") }
        let conn = await ConnectAsync(d, ct)
        try {
            var hs string?
            try { hs = await conn.HandshakeAsync(ct) }
            catch (OperationCanceledException) {
                throw Ex("Timed out waiting for the Goo endpoint handshake.", "timeout", "handshake")
            } catch (ex InvalidDataException) {
                throw Ex(ex.Message, "handshake-failed", "handshake")
            }
            let pfx = "The Goo endpoint at ${d.Pipe}"
            if hs == nil {
                throw Ex("$pfx closed before completing its protocol handshake.", "handshake-closed", "handshake")
            }
            if !(ProtocolConnection.TryParse(hs, out var msg) && EqI(Str(msg!!["protocol"]), Discovery.Protocol)) {
                throw Ex("$pfx did not confirm protocol ${Discovery.Protocol}.", "handshake-failed", "handshake")
            }
            if (d.ProcessId > 0 && Int(msg!!["pid"]) != d.ProcessId)
                || (!Blank(d.WindowId) && !Eq(Str(msg!!["windowId"]), d.WindowId)) {
                throw Ex("$pfx did not confirm descriptor PID/window identity.", "handshake-failed", "handshake")
            }
            await conn.SendClientHelloAsync(ct)
            return (d, conn, hs)
        } catch {
            await conn.DisposeAsync()
            rethrow
        }
    }

    async func RunList(cli CommandLine) int32 {
        let dir = ResolveProjectDir(cli.Get("project"), ResolveProject(cli.Get("project")))
        let (timeout, t0, pid) = (ParseWait(cli.Get("wait")), Stopwatch.GetTimestamp(),
            ParseOptInt(cli.Get("pid"), "pid"))
        let pipe = cli.Get("pipe")
        let scanAndroid = ShouldScanAndroid(cli)
        let scan = () -> Discovery.Matching(
            Discovery.Scan(dir, includeAndroid: scanAndroid), pid, pipe, cli.Get("app"), cli.Get("window"))
        var ms = scan()
        while ms.Count == 0 && cli.Has("wait") && Stopwatch.GetElapsedTime(t0) < timeout {
            await Task.Delay(100)
            ms = scan()
        }
        let items = (cli.Has("latest") ? ms.Take(1) : ms).ToArray()
        if cli.Has("json") {
            let arr = JA()
            for x in items {
                arr.Add(JsonObject(){
                    ["pid"] = x.ProcessId, ["process"] = x.DisplayName, ["window"] = x.WindowId,
                    ["title"] = x.WindowTitle, ["protocol"] = x.Protocol,
                    ["transport"] = x.Transport, ["pipe"] = x.Pipe
                })
            }
            Out(Js(J1("targets", arr)))
        } else if items.Length == 0 {
            Out("No running Goo apps found.\nStart an app with `goo dev --project path/to/App.gsproj`.")
        } else {
            for x in items {
                let ep = EqI(x.Transport, "tcp") || EqI(x.Transport, "adb") ? " pipe=${x.Pipe}" : ""
                Out("${x.DisplayName} pid=${x.ProcessId} window=${x.WindowId} title=${x.WindowTitle}$ep")
            }
        }
        return 0
    }

    async func RunRenderAsync(cli CommandLine) int32 {
        let (has, get) = ((k string) -> cli.Has(k), (k string) -> cli.Get(k))
        Req(cli.Positionals.Count <= 1 && (cli.Positionals.Count == 0 || !has("project")),
            "Select one project with a positional path or --project.")
        let proj = ResolveProject(get("project") ?? cli.Positionals.FirstOrDefault()) ??
            throw Ex("Select an app project.")
        let listing = has("list")
        let outP string? = listing ? nil : Full(get("out") ?? throw Ex("--out is required."))
        let (theme, scTxt) = (get("theme") ?? "light", get("scale") ?? "1")
        Req(theme is "light" or "dark", "--theme must be light or dark.")
        Req(F64(scTxt, out var sc) && sc > 0, "--scale must be finite and positive.")
        if let sz = get("size") {
            let ps = sz.Split('x')
            Req(ps.Length == 2 && Int32.TryParse(ps[0], out var w) && Int32.TryParse(ps[1], out var h) &&
                w > 0 && h > 0 && w * sc <= 16384 && h * sc <= 16384,
                "--size must be positive WxH with at most 16384 pixels per side after scaling.")
        }
        var tmp string? = nil
        if let p = outP {
            let d = DirOf(p)!!
            Directory.CreateDirectory(d)
            tmp = Cmb(d, ".goo-render-${Guid.NewGuid():N}.png")
        }
        let isExe = !proj.EndsWith("proj", OrdI)
        let psi = ProcessStartInfo(isExe ? proj : "dotnet"){
            UseShellExecute = false, WorkingDirectory = DirOf(proj)!!
        }
        if !isExe { for a in []string{"run", "--project", proj, "--no-launch-profile"} { psi.ArgumentList.Add(a) } }
        let env = psi.Environment
        for k in Sp("WAYLAND_DISPLAY DISPLAY") { env.Remove(k) }
        env["SDL_VIDEODRIVER"] = "dummy"
        for (k, v) in [](string, string?){
            ("SCALE", scTxt), ("THEME", theme), ("OUT", tmp), ("LIST", listing ? "1" : nil),
            ("SIZE", get("size")), ("SCENE", get("scene")), ("SETTLE", has("settle") ? "1" : nil)
        } { if v != nil { env["GOO_RENDER_$k"] = v } }
        try {
            using let p = Process.Start(psi) ?? throw Ex("Could not start the app.", "launch-failed", "launch")
            await p.WaitForExitAsync()
            if p.ExitCode != 0 || listing { return p.ExitCode }
            guard let t = tmp, let dest = outP else { return 1 }
            if !File.Exists(t) {
                throw Ex("The app did not render a frame. " +
                    "Use a Goo version that supports goo render and call Application.Run.", "render-failed", "render")
            }
            File.Move(t, dest, true)
            Log("rendered $dest")
            return 0
        } finally { if let t = tmp { File.Delete(t) } }
    }

    async func RunDevAsync(cli CommandLine) int32 {
        let (has, get) = ((k string) -> cli.Has(k), (k string) -> cli.Get(k))
        Req(!has("wait") || has("inspector"), "--wait requires --inspector on goo dev.")
        Req(cli.Trailing.Count == 0 || (!has("configuration") && !has("framework")),
            "--configuration and --framework cannot be used with an explicit child command.")
        Req(!(has("auto-restart") && has("no-auto-restart")),
            "--auto-restart and --no-auto-restart cannot be used together.")
        Req(!(has("auto-restart") && has("no-watch")), "--auto-restart cannot be used with --no-watch.")
        let (inspWait, proj) = (ParseWait(get("wait")), ResolveProject(get("project")))
        let (dir, watch) = (ResolveProjectDir(get("project"), proj), !has("no-watch"))
        let autoRe = watch && !has("no-auto-restart") && (has("auto-restart") || Console.IsInputRedirected)
        let launch = BuildLaunch(cli, proj, watch)
        let cfgDir = Env("GOO_DEVTOOLS_DIR")
        let rtDir = !Blank(cfgDir) ? Full(cfgDir!!) : Cmb(dir, ".goo/devtools")
        Directory.CreateDirectory(rtDir)
        let psi = ProcessStartInfo(launch.FileName){
            UseShellExecute = false, WorkingDirectory = dir,
            RedirectStandardOutput = true, RedirectStandardError = true, CreateNoWindow = true
        }
        for a in launch.Args { psi.ArgumentList.Add(a) }
        let env = psi.Environment
        env["GOO_DEVTOOLS"] = "1"
        env["GOO_DEVTOOLS_DIR"] = rtDir
        if has("input") { env["GOO_DEVTOOLS_INPUT"] = "1" }
        for v in cli.Environment {
            let sep = v.IndexOf('=')
            env[v[.. sep]] = v[(sep + 1) ..]
        }
        using let stop = CancellationTokenSource()
        let regSig = (sig PosixSignal) -> OperatingSystem.IsWindows() ? default(PosixSignalRegistration?)
            : PosixSignalRegistration.Create(sig, ctx -> {
                ctx.Cancel = true
                stop.Cancel()
            })
        using let sTerm = regSig(PosixSignal.SIGTERM)
        using let sInt = regSig(PosixSignal.SIGINT)
        let onCancel ConsoleCancelEventHandler = (_, e) -> {
            e.Cancel = true
            stop.Cancel()
        }
        Console.CancelKeyPress += onCancel
        var (inspDone, restarted) = (false, false)
        try {
            while true {
                let at = DateTimeOffset.UtcNow
                let existing = watch
                    ? Discovery.Scan(dir, includeStale: true, includeAndroid: false)
                        .Where(x -> EqI(DirOf(x.DescriptorPath), rtDir))
                        .Select(x -> x.DescriptorPath).ToHashSet(CmpI)
                    : HashSet[string](CmpI)
                var (proc, reReq) = (default(Process?), false)
                try {
                    proc = Process.Start(psi) ??
                        throw Ex("Could not start '${psi.FileName}'.", "launch-failed", "launch")
                    Log("started ${psi.FileName} (pid ${proc.Id})\n[goo] descriptors: $rtDir")
                    using let mon = CancellationTokenSource()
                    using let reTrig = CancellationTokenSource()
                    using let iter = CancellationTokenSource.CreateLinkedTokenSource(stop.Token, reTrig.Token)
                    let (relPng, pid) = (Cmb(dir, ".goo/reload.png"), proc.Id)
                    let capRel Func[Task] = async () -> {
                        try {
                            let d = await WaitForDescriptorAsync(dir, pid, nil, TimeSpan.FromSeconds(30),
                                mon.Token, rtDir, watch, existing, at)
                            await RunCaptureAsync(CommandLine.Parse([]string{
                                "capture", "--project", dir, "--pipe", d.Pipe, "--output", relPng
                            }))
                            Log("reload frame: $relPng")
                        } catch (ex CliException) { LogE("reload capture failed: ${ex.Message}") }
                        catch (OperationCanceledException) { }
                    }
                    let latch = []int32{0}
                    let onRe Action[string] = line -> {
                        if Interlocked.CompareExchange(&latch[0], 1, 0) != 0 { return }
                        LogE("hot reload requires restart: $line")
                        if autoRe {
                            LogE("restarting watched process...")
                            reTrig.Cancel()
                        }
                    }
                    let ioTask = Task.WhenAll(
                        ForwardAsync(proc.StandardOutput, false, mon.Token, capRel, onRe),
                        ForwardAsync(proc.StandardError, true, mon.Token, capRel, onRe))
                    let inspTask = !inspDone && has("inspector")
                        ? {
                            inspDone = true
                            let runInsp Func[Task] = async () -> {
                                try {
                                    let d = await WaitForDescriptorAsync(
                                        dir, watch ? nil : pid, nil, inspWait, mon.Token, rtDir, watch, existing, at)
                                    LaunchInspector(d, dir)
                                } catch (ex CliException) { LogE(ex.Message) }
                                catch (OperationCanceledException) { }
                            }
                            runInsp()
                        } : Task.CompletedTask
                    let postTask = restarted ? capRel() : Task.CompletedTask
                    var cancelled = false
                    try { await proc.WaitForExitAsync(iter.Token) }
                    catch (OperationCanceledException) when stop.IsCancellationRequested {
                        cancelled = true
                        await StopTreeAsync(proc)
                    } catch (OperationCanceledException) when reTrig.IsCancellationRequested {
                        reReq = true
                        await StopTreeAsync(proc)
                    }
                    mon.Cancel()
                    try { await Task.WhenAll(ioTask, inspTask, postTask) }
                    catch (OperationCanceledException) { }
                    if cancelled {
                        LogE("stopped owned process tree after cancellation")
                        return 130
                    }
                    if reReq && !stop.IsCancellationRequested {
                        restarted = true
                        continue
                    }
                    Log("process exited with code ${proc.ExitCode}")
                    return proc.ExitCode
                } finally {
                    if proc != nil {
                        if !proc.HasExited { await StopTreeAsync(proc) }
                        proc.Dispose()
                    }
                }
            }
        } finally { Console.CancelKeyPress -= onCancel }
    }

    async func RunSnapshotAsync(cli CommandLine) int32 {
        using let cts = CancellationTokenSource(ParseWait(cli.Get("wait")))
        let (_, conn, hs) = await OpenEndpointAsync(cli, cts.Token, true)
        await using let _ = conn
        WriteProto(hs, cli.Has("json"))
        let unconf = (m string) -> Ex("The endpoint $m", "request-unconfirmed", "snapshot", false, hs)
        var res JsonObject?
        try { res = await conn.RequestAsync("snapshot", J1("full", !cli.Has("compact")), cts.Token) }
        catch (ex Exception) when ex is OperationCanceledException or IOException or
            SocketException or JsonException {
            throw unconf("did not acknowledge the snapshot request.")
        }
        if res == nil { throw unconf("closed without acknowledging the snapshot request.") }
        if IsError(res) { DecorateError(res, "snapshot", false, hs) }
        else if Bool(res["ok"]) != true { throw unconf("returned an invalid acknowledgement for snapshot.") }
        WriteProto(Js(res), cli.Has("json"))
        return IsError(res) ? 1 : 0
    }

    async func RunInputAsync(cli CommandLine) int32 {
        let (has, get) = ((k string) -> cli.Has(k), (k string) -> cli.Get(k))
        Req(cli.Positionals.Count == 1 && CommandLine.InputEvents.Split(", ").Contains(cli.Positionals[0]),
            "Choose one input event. Valid events: ${CommandLine.InputEvents}.")
        let ev = cli.Positionals[0]
        let (ptr, tgt) = (ev is "click" or "pointer.move" or "pointer.down" or "pointer.up" or "wheel",
            has("target") || has("node-id"))
        const ptrTail = "only to pointer and wheel events."
        for n in Sp("x y offset-x offset-y button delta-x delta-y") { Req(!has(n) || ptr, "--$n applies $ptrTail") }
        for (ok, msg) in [](bool, string){
            (ptr || !tgt, "--target and --node-id apply $ptrTail"),
            (!tgt || (!has("x") && !has("y")), "Use a target or --x and --y, not both."),
            (has("x") == has("y"), "--x and --y must be used together."),
            (!(has("offset-x") || has("offset-y")) || tgt,
                "--offset-x and --offset-y require --target or --node-id."),
            (!ptr || tgt || has("x"),
                "Pointer and wheel events require --target, --node-id, or --x and --y."),
            (!has("button") || ((ev is "click" or "pointer.down" or "pointer.up") &&
                Sp("Primary Secondary Middle Back Forward").Contains(get("button"), CmpI)),
                "--button must be Primary, Secondary, Middle, Back or Forward for click, pointer.down or pointer.up."),
            (!(has("delta-x") || has("delta-y")) || ev == "wheel", "--delta-x and --delta-y apply only to wheel."),
            (has("key") == (ev is "key.down" or "key.up"), "--key is required only for key.down and key.up."),
            (has("text") == (ev == "text"), "--text is required only for the text event."),
            (!has("text") || get("text")!!.Length <= 16384,
                "--text is limited to 16384 UTF-16 units per request."),
            (!(has("node-id") && has("target")), "Use --target or --node-id, not both.")
        } { Req(ok, msg) }
        let mods = Sp("alt ctrl shift super")
        if ev is "reset" or "pointer.cancel" or "text" {
            for m in mods { Req(!has(m), "--$m does not apply to $ev.") }
        }
        if has("key") {
            let name = get("key")!!
            var k Goo.Key
            Req(Enum.TryParse[Goo.Key](name, true, out k) && k != Goo.Key.Unknown &&
                EqI(Enum.GetName(typeof(Goo.Key), k), name), "Unknown key name: $name.")
        }
        var gesture = get("gesture")
        Req(!has("gesture") || !Blank(gesture),
            "--gesture needs the token returned by pointer.down or key.down.")
        Req(gesture == nil || gesture.Length <= 128, "--gesture is limited to 128 characters.")
        if gesture == nil && (ev is "pointer.down" or "key.down") { gesture = Guid.NewGuid().ToString("N") }
        let p = J1("event", ev)
        for n in Sp("key text button") {
            if has(n) { p[n] = get(n) ?? throw Ex("--$n needs a value.") }
        }
        if has("target") {
            let h = get("target")
            Req(!Blank(h) && h!!.Length <= 128,
                "--target needs an opaque target handle from the selected window snapshot.")
            p["target"] = h
        }
        if has("node-id") {
            Req(int64.TryParse(get("node-id"), NumberStyles.None, CultureInfo.InvariantCulture, out var node) &&
                node > 0, "--node-id needs a positive node ID from the selected window snapshot.")
            p["nodeId"] = node
        }
        for spec in Sp("x:x y:y offset-x:offsetX offset-y:offsetY delta-x:deltaX delta-y:deltaY") {
            let sp = spec.Split(':')
            if !has(sp[0]) { continue }
            Req(F64(get(sp[0]), out var v), "--${sp[0]} needs a finite number.")
            p[sp[1]] = v
        }
        let modObj = JO()
        for m in mods { modObj[m] = has(m) }
        p["modifiers"] = modObj
        const limMsg = "Input request exceeds the endpoint request limit."
        Req(Js(p).Length <= 65536, limMsg)
        using let cts = CancellationTokenSource(ParseWait(get("wait")))
        let (_, conn, hs) = await OpenEndpointAsync(cli, cts.Token)
        await using let _ = conn
        let hsCaps = JsonNode.Parse(hs)?["capabilities"] as JsonArray
        let hasCap = (n string) -> hsCaps?.Any(v -> Str(v) == n) == true
        if !hasCap("input") {
            throw Ex("This endpoint does not permit input. " +
                "Enable GOO_DEVTOOLS=1 and GOO_DEVTOOLS_INPUT=1 in the target application.",
                "input-disabled", "handshake", false, hs)
        }
        if has("target") && !hasCap("target.handles") {
            throw Ex("This endpoint does not support opaque target handles. " +
                "Update the target application's Goo runtime.", "unsupported-capability", "handshake", false, hs)
        }
        if gesture != nil {
            if hasCap("input.gesture-lease") {
                p["gestureId"] = gesture
                if ev is "pointer.down" or "key.down" { LogE("gesture $gesture") }
            } else {
                LogE("endpoint does not advertise gesture leases; " +
                    "ownership and abandoned-input cleanup are unavailable.")
            }
        }
        Req(Js(p).Length <= 65536, limMsg)
        let inEx = (m string, c string) -> Ex(
            "$m Inspect state before another action and do not automatically retry input.", c, "input", true, hs)
        var res JsonObject?
        try { res = await conn.RequestAsync("input", p, cts.Token) }
        catch (OperationCanceledException) {
            throw inEx("Timed out waiting for the input acknowledgement.", "timeout")
        } catch (ex Exception) when ex is IOException or SocketException {
            throw inEx("The input acknowledgement was lost: ${ex.Message}", "input-unconfirmed")
        }
        if res == nil { throw inEx("The window closed before acknowledging input.", "input-unconfirmed") }
        if IsError(res) { DecorateError(res, "input", true, hs) }
        res["runtime"] ??= RuntimeStatus(hs)
        WriteProto(Js(res), has("json"))
        return Bool(res["ok"]) == true ? 0 : 1
    }

    async func RunCaptureAsync(cli CommandLine) int32 {
        let fmt = cli.Get("format") ?? "png"
        Req(fmt is "png" or "rgba8", "--format must be png or rgba8.")
        Req(!cli.Has("json") || (cli.Has("output") && cli.Get("output") != "-"),
            "--json requires --output PATH for capture. Binary output cannot be JSON.")
        using let cts = CancellationTokenSource(ParseWait(cli.Get("wait")))
        let (_, conn, hs) = await OpenEndpointAsync(cli, cts.Token)
        await using let _ = conn
        let p = J2("window", cli.Get("window"), "format", fmt)
        var res JsonObject
        try {
            while true {
                let r = await conn.RequestAsync("capture", p, cts.Token) ??
                    throw Ex("The Goo endpoint closed without returning a capture.",
                        "capture-unconfirmed", "capture", false, hs)
                if Bool(CapturePayload(r)["pending"]) != true {
                    res = r
                    break
                }
                await Task.Delay(50, cts.Token)
            }
        } catch (OperationCanceledException) {
            throw Ex("The capture did not complete before the Goo endpoint wait expired.",
                "timeout", "capture", false, hs)
        }
        if IsError(res) {
            DecorateError(res, "capture", false, hs)
            let err = res["error"] as JsonObject
            throw Ex(Str(err?["message"]) ?? "The endpoint rejected the capture request.",
                Str(err?["code"]) ?? "capture-rejected", "capture", false, hs)
        }
        return WriteCapture(res, cli.Get("output"), cli.Has("json"))
    }

    async func ForwardAsync(
        r StreamReader, isErr bool, ct CancellationToken, capRel Func[Task], onRe Action[string]
    ) {
        let reP = []string{
            "requires restart", "restart required", "restart is required", "cannot be applied",
            "could not apply", "hot reload was not applied", "rude edit"
        }
        try {
            while let line = await r.ReadLineAsync(ct) {
                if line.Contains("GSHR1001", Ord) || line.Contains("GSHR1002", Ord) ||
                    reP.Any(p -> line.Contains(p, OrdI)) { onRe(line) }
                else if line.Contains("GSHR1000", Ord) || line.Contains("GSHR1003", Ord) ||
                    line.Contains("GSHR1005", Ord) ||
                    line.Contains("Project does not support Hot Reload", OrdI) {
                    LogE("hot reload unavailable: $line")
                }
                if isErr { Err(line) } else { Out(line) }
                if line.StartsWith("G# hot reload: applied ", Ord) ||
                    line.Contains("Hot reload of changes succeeded", OrdI) ||
                    line.Contains("Hot reload succeeded", OrdI) { await capRel() }
            }
        } catch (OperationCanceledException) { }
    }

    async func StopTreeAsync(p Process) {
        if !p.HasExited { try { p.Kill(true) } catch (InvalidOperationException) { } }
        using let cts = CancellationTokenSource(TimeSpan.FromSeconds(5))
        try { await p.WaitForExitAsync(cts.Token) }
        catch (OperationCanceledException) {
            throw Ex("The owned process tree did not stop within five seconds.", "cleanup-timeout", "shutdown")
        }
    }

    async func WaitForDescriptorAsync(
        dir string, pid int32?, cli CommandLine?, timeout TimeSpan,
        ct CancellationToken = default(CancellationToken), rtDir string? = nil, latest bool = false,
        existing IReadOnlySet[string]? = nil, at DateTimeOffset? = nil
    ) DiscoveryDescriptor {
        let t0 = Stopwatch.GetTimestamp()
        let pipe = cli?.Get("pipe")
        let allowAndroid = rtDir == nil && ShouldScanAndroid(cli)
        var nextAndroidMs = 0L
        while Stopwatch.GetElapsedTime(t0) < timeout {
            let elapsedMs = int64(Stopwatch.GetElapsedTime(t0).TotalMilliseconds)
            let scanAndroid = allowAndroid && elapsedMs >= nextAndroidMs
            if scanAndroid { nextAndroidMs = elapsedMs + 500L }
            let list = Discovery.Scan(dir, includeAndroid: scanAndroid).Where(x -> rtDir == nil ||
                EqI(DirOf(x.DescriptorPath), Full(rtDir))).ToArray()
            let lat = latest || cli?.Has("latest") == true
            let d = cli == nil && rtDir != nil
                ? SelectInspectorDescriptor(list, pid ?? 0, lat, rtDir, existing, at)
                : Discovery.Select(list, pid, pipe, cli?.Get("app"), cli?.Get("window"), lat)
            if d != nil { return d }
            await Task.Delay(100, ct)
        }
        throw Ex(Discovery.DescribeNoMatch(
            Discovery.Scan(dir, includeAndroid: allowAndroid), dir, pid, pipe, cli?.Get("app"), cli?.Get("window")),
            "target-not-found", "discovery")
    }

    async func ConnectAsync(d DiscoveryDescriptor, ct CancellationToken) ProtocolConnection {
        try {
            return ProtocolConnection(
                await DiagnosticClientTransport.ConnectStreamAsync(d.Pipe, d.Transport, TimeSpan.FromSeconds(5), ct))
        } catch (err NotSupportedException) { throw Ex(err.Message, "connect-failed", "connect") }
        catch (OperationCanceledException) {
            throw Ex("Timed out connecting to ${d.DisplayName} at ${d.Pipe}.", "timeout", "connect")
        }
        catch (ex Exception) when ex is SocketException or IOException {
            throw Ex("Could not connect to ${d.DisplayName} at ${d.Pipe}: ${ex.Message}", "connect-failed", "connect")
        }
    }

    func badCapture(message string) CliException -> Ex(message, "invalid-capture", "capture")

    func WriteCapture(res JsonObject, outPath string?, json bool) int32 {
        let p = CapturePayload(res)
        if EqI(Str(p["type"]) ?? Str(res["type"]), "error") || Bool(res["ok"]) == false {
            let (eo, re) = (p["error"] as JsonObject, res["error"] as JsonObject)
            let code = Str(re?["code"]) ?? Str(eo?["code"]) ?? "capture-rejected"
            let err = Str(p["message"]) ?? Str(p["error"]) ?? Str(res["message"]) ?? Str(res["error"]) ??
                Str(eo?["message"]) ?? Str(eo?["code"]) ?? Str(re?["message"]) ??
                "The endpoint rejected the capture request."
            throw Ex(err, code, "capture")
        }
        let (fmt, rgbaData) = (Str(p["format"]), Str(p["rgbaBase64"]))
        if rgbaData != nil || (fmt != nil && fmt.StartsWith("rgba8", OrdI)) {
            const rp = "The endpoint returned an RGBA capture "
            let enc = rgbaData ?? Str(p["data"]) ?? Str(p["contentBase64"]) ??
                throw badCapture("${rp}without pixel data.")
            let rgba = DecodeBase64(enc)
            let w = Int(p["width"]) ?? throw badCapture("${rp}without a width.")
            let h = Int(p["height"]) ?? throw badCapture("${rp}without a height.")
            let (stride, shift) = (Int(p["stride"]) ?? checked(w * 4), Int(p["layerResolutionShift"]) ?? 0)
            if shift > 0 {
                Err("capture: offscreen layers rendered at 1/${1 << shift} " +
                    "resolution under GPU memory pressure (layerResolutionShift=$shift)")
            }
            if w <= 0 || h <= 0 { throw badCapture("${rp}with invalid dimensions.") }
            if stride < checked(w * 4) || rgba.LongLength < int64(stride) * int64(h) {
                throw badCapture("${rp}with an invalid stride or payload length.")
            }
            return WriteCaptureBytes(
                ImageSource.EncodePng(w, h, rgba, true, Int32.MaxValue, stride), outPath, json, shift)
        }
        let data = Str(p["contentBase64"]) ?? Str(p["base64"]) ?? Str(p["data"])
        if data == nil {
            Out(res.ToJsonString(JsonSerializerOptions{WriteIndented: true}))
            return 0
        }
        return WriteCaptureBytes(DecodeBase64(data), outPath, json)
    }

    func DecodeBase64(data string)[]uint8 {
        try { return Convert.FromBase64String(data) }
        catch (ex FormatException) { throw badCapture("The endpoint returned invalid capture data: ${ex.Message}") }
    }

    func WriteCaptureBytes(bytes[]uint8, outPath string?, json bool, shift int32 = 0) int32 {
        if Blank(outPath) || outPath == "-" {
            Console.OpenStandardOutput().Write(bytes)
            return 0
        }
        Req(!EqI(Path.GetExtension(outPath), ".png") || bytes.AsSpan().StartsWith(PngMagic),
            "The endpoint returned bytes that are not a PNG; refusing to write raw data to a .png path.")
        let full = Full(outPath!!)
        if let parent = DirOf(full) && !Blank(parent) { Directory.CreateDirectory(parent) }
        File.WriteAllBytes(full, bytes)
        Out(json ? Js(JsonObject(){
            ["output"] = full, ["bytes"] = bytes.Length, ["layerResolutionShift"] = shift
        }) : full)
        return 0
    }

    func CapturePayload(r JsonObject) JsonObject -> r["payload"] as JsonObject ?? r
    func IsError(r JsonObject) bool -> Bool(r["ok"]) == false || Str(r["type"]) == "error" || r["error"] != nil

    func DecorateError(res JsonObject, phase string, defApplied bool, hs string?) {
        let err = res["error"] as JsonObject ?? (res["payload"] as JsonObject)?["error"] as JsonObject ??
            J2("code", "request-rejected", "message",
                Str((res["payload"] as JsonObject)?["message"]) ?? Str(res["message"]) ??
                    "The endpoint rejected the request.")
        let pre = Sp("stale-target input-disabled gesture-owned gesture-expired " +
            "target-not-actionable permission-denied unsupported invalid-request").Contains(Str(err["code"]))
        err["phase"] ??= phase
        err["mayHaveApplied"] ??= defApplied && !pre
        err["cliVersion"] ??= Version
        err["runtime"] ??= RuntimeStatus(hs)
        if res["error"] == nil { res["error"] = Dc(err) }
    }

    func RuntimeStatus(hs string?) JsonObject {
        let h = Blank(hs) ? default(JsonObject?) : JsonNode.Parse(hs!!) as JsonObject
        let raw = h?["capabilities"] as JsonArray
        let valid = raw != nil && raw.All(x -> Str(x) != nil)
        let caps = valid ? cast[JsonArray](Dc(raw)!!) : JA()
        let get = (k string) -> Dc(h?[k]) ?? JsonValue.Create("unavailable")
        let id = JO()
        for k in Sp("pid windowId sessionId") { id[k] = Dc(h?[k]) }
        let st = JsonObject(){
            ["protocolVersion"] = get("version"), ["capabilities"] = caps, ["identity"] = id,
            ["inputPermission"] = !valid ? "unavailable"
                : caps.Any(x -> Str(x) == "input") ? "enabled" : "disabled"
        }
        for k in Sp("runtimeVersion protocol runtimeOverrideProperties inspectMode") { st[k] = get(k) }
        return st
    }

    func LaunchInspector(d DiscoveryDescriptor, dir string) {
        let exe = InspectorLauncher.Find(dir) ?? throw Ex("The bundled inspector is missing. " +
            "Run `dotnet tool update --global Goo.DevTools --version $Version`.", "inspector-missing", "launch")
        try {
            using let _ = InspectorLauncher.Launch(exe, d) ??
                throw InvalidOperationException("Process.Start returned no process.")
            LogE("launched inspector $exe")
        } catch (ex Exception) when ex is Win32Exception or InvalidOperationException or IOException {
            throw Ex("Could not launch inspector '$exe': ${ex.Message}", "launch-failed", "launch")
        }
    }

    func BuildLaunch(cli CommandLine, proj string?, watch bool) LaunchSpec {
        if cli.Trailing.Count != 0 {
            let (fn, args) = (cli.Trailing[0], cli.Trailing.Skip(1).ToList())
            if watch && EqI(Path.GetFileNameWithoutExtension(fn), "dotnet") &&
                args.Count != 0 && EqI(args[0], "run") { args.Insert(0, "watch") }
            return LaunchSpec(fn, args)
        }
        Req(proj != nil,
            "No Goo project was found. Pass --project path/to/App.gsproj or add a command after --.")
        let args = List[string]()
        if watch { args.Add("watch") }
        args.AddRange([]string{"run", "--no-launch-profile", "--project", proj!!})
        if let cfg = cli.Get("configuration") && !Blank(cfg) {
            if watch && EqI(cfg, "Release") {
                LogE("warning: --configuration Release enables compiler " +
                    "optimizations that disable hot reload. Pass --no-watch or use Debug.")
            }
            args.AddRange([]string{"--configuration", cfg})
        }
        if let tfm = cli.Get("framework") && !Blank(tfm) { args.AddRange([]string{"--framework", tfm}) }
        return LaunchSpec("dotnet", args)
    }

    func ResolveProject(val string?) string? {
        if Blank(val) { return FindProjectInDir(Environment.CurrentDirectory, false) }
        let p = Full(val!!)
        if Directory.Exists(p) { return FindProjectInDir(p) }
        Req(File.Exists(p), "Project path does not exist: $p")
        return p
    }

    func ResolveProjectDir(val string?, proj string?) string ->
        proj != nil ? DirOf(proj)!!
            : !Blank(val) && Directory.Exists(Full(val!!)) ? Full(val!!) : Environment.CurrentDirectory

    func FindProjectInDir(dir string, failOnMulti bool = true) string? {
        let exts = Sp(".gsproj .csproj .fsproj .vbproj")
        let rank = (p string) -> Array.FindIndex(exts, e -> p.EndsWith(e, OrdI))
        let projs = Directory.EnumerateFiles(dir, "*.*proj")
            .Where(p -> rank(p) >= 0).OrderBy(rank).ThenBy(p -> p, CmpI).ToArray()
        Req(projs.Length <= 1 || !failOnMulti,
            "More than one project exists in $dir. Pass --project explicitly.")
        return projs.FirstOrDefault()
    }

    func ParseOptInt(val string?, name string) int32? {
        if Blank(val) { return nil }
        Req(int32.TryParse(val, out var n) && n > 0, "--$name must be a positive integer.")
        return n
    }

    func ParseWait(val string?) TimeSpan {
        if Blank(val) { return TimeSpan.FromSeconds(15) }
        Req(F64(val, out var s) && s > 0.0 && s <= 300.0,
            "--wait must be a positive number of seconds, up to 300.")
        return TimeSpan.FromSeconds(s)
    }

    func WriteError(
        args[]string, msg string, code string, phase string, applied bool, hs string? = nil
    ) {
        if args.TakeWhile(a -> a != "--").Contains("--json") {
            Out(Js(J2("type", "error", "error", JsonObject(){
                ["code"] = code, ["message"] = msg, ["phase"] = phase,
                ["mayHaveApplied"] = applied, ["cliVersion"] = Version, ["runtime"] = RuntimeStatus(hs)
            })))
            return
        }
        Err("goo: $msg")
    }

    func WriteProto(line string, json bool) {
        if json || !ProtocolConnection.TryParse(line, out var msg) {
            Out(line)
            return
        }
        let kind = Str(msg!!["type"]) ?? Str(msg!!["event"])
        let text = Str(msg!!["message"]) ?? Str(msg!!["error"])
        let v = !Blank(text) ? text!! : Js(msg!!)
        Out(Blank(kind) ? v : "[$kind] $v")
    }

    func PrintHelp(cli CommandLine) int32 {
        let help = CommandLine.Help(cli.Command)
        Out(cli.Has("json") ? Js(J2("help", help, "reference", CommandLine.Reference())) : help)
        return 0
    }

    class ProtocolConnection : IAsyncDisposable {
        let st Stream
        let rd StreamReader
        let wr StreamWriter
        var dead bool

        init(s Stream) {
            st = s
            rd = StreamReader(s, UTF8Encoding(false), false, 16384, true)
            wr = StreamWriter(s, UTF8Encoding(false), 16384, true){AutoFlush = true, NewLine = "\n"}
        }

        async func HandshakeAsync(ct CancellationToken) string? {
            ObjectDisposedException.ThrowIf(dead, this)
            return await DiagnosticClientTransport.ReadBoundedLineAsync(
                st, DiagnosticClientTransport.MaxHandshakeBytes, ct)
        }

        async func SendClientHelloAsync(ct CancellationToken) {
            let caps = JArr(Sp(
                "tree properties layout events logs accessibility capture source-navigation hot-reload"))
            await SendAsync(JsonObject(){
                ["type"] = "hello", ["protocol"] = Discovery.Protocol, ["client"] = "goo-cli",
                ["version"] = Version, ["capabilities"] = caps
            }, ct)
        }

        async func SendAsync(msg JsonObject, ct CancellationToken) {
            ObjectDisposedException.ThrowIf(dead, this)
            await wr.WriteLineAsync(Js(msg)).WaitAsync(ct)
        }

        async func ReadLineAsync(ct CancellationToken) string? {
            ObjectDisposedException.ThrowIf(dead, this)
            return await rd.ReadLineAsync(ct)
        }

        async func RequestAsync(cmd string, payload JsonObject?, ct CancellationToken) JsonObject? {
            let id = Guid.NewGuid().ToString("N")
            await SendAsync(JsonObject(){
                ["type"] = "request", ["id"] = id, ["command"] = cmd, ["payload"] = Dc(payload) ?? JO()
            }, ct)
            while let line = await ReadLineAsync(ct) {
                if TryParse(line, out var msg) && Eq(Str(msg!!["id"]), id) { return msg!! }
            }
            return nil
        }

        async func DisposeAsync() ValueTask {
            if dead { return }
            dead = true
            try { await wr.DisposeAsync() } catch (IOException) { }
            finally {
                rd.Dispose()
                await st.DisposeAsync()
            }
        }

        shared {
            func TryParse(line string, out msg JsonObject?) bool {
                msg = nil
                try {
                    if JsonNode.Parse(line) is JsonObject obj {
                        msg = obj
                        return true
                    }
                    return false
                } catch (JsonException) { return false }
            }
        }
    }
}

internal shared class InspectorLauncher {
    func Find(projectDir string? = nil) string? ->
        Candidates(projectDir).Select(CliApplication.Full).FirstOrDefault(IsRunnable)

    func Launch(exe string, d DiscoveryDescriptor) Process? -> Process.Start(CreateStartInfo(exe, d))

    func Candidates(projectDir string? = nil) IReadOnlyList[string] {
        let list = List[string]()
        if let cfg = CliApplication.Env("GOO_DEVTOOLS_INSPECTOR") && !Blank(cfg) { list.Add(cfg) }
        list.Add(CliApplication.Cmb(AppContext.BaseDirectory, "inspector/Goo.DevTools.dll"))
        if projectDir != nil && FindRepositoryRoot(projectDir) is string root {
            for tfm in []string{"net${Environment.Version.Major}.0", "net10.0", "net11.0"}.Distinct() {
                for file in CliApplication.Sp("Goo.DevTools Goo.DevTools.dll") {
                    for mode in CliApplication.Sp("Debug Release") {
                        list.Add(CliApplication.Cmb(root, "apps/Goo.DevTools/bin/$mode/$tfm/$file"))
                    }
                }
            }
        }
        return list
    }

    func CreateStartInfo(exe string, d DiscoveryDescriptor) ProcessStartInfo {
        let dll = exe.EndsWith(".dll", OrdI)
        let psi = ProcessStartInfo(dll ? "dotnet" : exe){
            UseShellExecute = false,
            WorkingDirectory = CliApplication.DirOf(exe) ?? Environment.CurrentDirectory
        }
        if dll { psi.ArgumentList.Add(exe) }
        psi.ArgumentList.Add("--pipe")
        psi.ArgumentList.Add(d.Pipe)
        if d.ProcessId > 0 {
            psi.ArgumentList.Add("--pid")
            psi.ArgumentList.Add(d.ProcessId.ToString())
        }
        return psi
    }

    func FindRepositoryRoot(start string) string? {
        var dir DirectoryInfo? = DirectoryInfo(CliApplication.Full(start))
        while dir != nil {
            if File.Exists(CliApplication.Cmb(dir.FullName, "LICENSE")) &&
                Path.Exists(CliApplication.Cmb(dir.FullName, ".git")) { return dir.FullName }
            dir = dir.Parent
        }
        return nil
    }

    func IsRunnable(path string) bool {
        if !File.Exists(path) { return false }
        if OperatingSystem.IsWindows() || path.EndsWith(".dll", OrdI) { return true }
        try {
            return (File.GetUnixFileMode(path) & (UnixFileMode.UserExecute |
                UnixFileMode.GroupExecute | UnixFileMode.OtherExecute)) != 0
        } catch (ex Exception) when ex is IOException or UnauthorizedAccessException { return false }
    }
}

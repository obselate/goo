package Goo.DevTools.Cli

import Goo
import Goo.DevTools.Cli.CommandLine
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.IO.Pipes
import System.Linq
import System.Net.Sockets
import System.Text
import System.Text.Json
import System.Text.Json.Nodes
import System.Threading

internal data class DiscoveryDescriptor(
    DescriptorPath string, Protocol string, ProcessId int32, ProcessName string, Pipe string,
    Transport string, ApplicationName string?, WindowTitle string?, StartedAt DateTimeOffset?,
    Metadata JsonElement
) : IEquatable[DiscoveryDescriptor] {
    prop WindowId string? {
        get {
            if Metadata.TryGetProperty("windows", out var ws) && ws.ValueKind == Discovery.KArr {
                for w in ws.EnumerateArray() {
                    if w.ValueKind == Discovery.KObj && w.TryGetProperty("id", out var id) &&
                        id.ValueKind == Discovery.KStr { return id.GetString() }
                }
            }
            return nil
        }
    }

    prop IsProcessAlive bool {
        get {
            if DiagnosticClientTransport.IsTcpEndpoint(Pipe, Transport)
                || DiagnosticClientTransport.IsAdbEndpoint(Pipe, Transport) {
                return Discovery.TryProbeEndpoint(Pipe, out var _d, 500)
            }
            if EqI(Transport, "unix-abstract") {
                if OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() { return false }
                try {
                    using let s = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
                    s.Connect(UnixDomainSocketEndPoint("\0" + Pipe))
                    return true
                } catch (ex Exception) when ex is SocketException or IOException or
                    TimeoutException or UnauthorizedAccessException or ArgumentException { return false }
            }
            if Metadata.TryGetProperty("sessionId", out var sid) && sid.ValueKind == Discovery.KStr {
                let unix = !OperatingSystem.IsWindows() &&
                    (EqI(Transport, "unix") || EqI(Transport, "unix-domain") || Pipe.StartsWith("/", Ord))
                try {
                    if unix {
                        if !File.Exists(Pipe) { return false }
                        using let s = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
                        s.Connect(UnixDomainSocketEndPoint(Pipe))
                        return true
                    }
                    using let np = NamedPipeClientStream(".", Pipe, PipeDirection.InOut,
                        PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly)
                    np.Connect(100)
                    return true
                } catch (ex Exception) when ex is SocketException or IOException or
                    TimeoutException or UnauthorizedAccessException or ArgumentException { return false }
            }
            if ProcessId <= 0 { return true }
            try {
                using let p = Process.GetProcessById(ProcessId)
                return !p.HasExited
            } catch (ex Exception) when ex is ArgumentException or InvalidOperationException { return false }
        }
    }

    prop DisplayName string {
        get {
            let n = Blank(ApplicationName) ? ProcessName : ApplicationName
            return Blank(n) ? "process $ProcessId" : n!!
        }
    }
}

internal shared class Discovery {
    const Protocol string = "goo.devtools/1"
    const KStr JsonValueKind = JsonValueKind.String
    const KNum JsonValueKind = JsonValueKind.Number
    const KObj JsonValueKind = JsonValueKind.Object
    const KArr JsonValueKind = JsonValueKind.Array
    func Env(k string) string? -> Environment.GetEnvironmentVariable(k)
    func P(a string, b string) string -> Path.Combine(a, b)

    func RuntimeDirectories(projectDir string? = nil) IReadOnlyList[string] {
        let dirs = List[string]()
        let add = (p string?) -> {
            if !Blank(p) {
                let full = Path.GetFullPath(p!!)
                if !dirs.Contains(full, Cmp) { dirs.Add(full) }
            }
        }
        let cfg = Env("GOO_DEVTOOLS_DIR")
        add(cfg)
        if projectDir != nil { add(P(projectDir, ".goo/devtools")) }
        if !Blank(cfg) { return dirs }
        if let rt = Env("XDG_RUNTIME_DIR") && !Blank(rt) {
            for s in []string{"goo", "goo-devtools"} { add(P(rt, s)) }
        }
        let loc = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData)
        if !Blank(loc) { for s in []string{"Goo", "Goo/DevTools"} { add(P(loc, s)) } }
        return dirs
    }

    func Scan(
        projectDir string? = nil, includeStale bool = false, includeAndroid bool = true
    ) IReadOnlyList[DiscoveryDescriptor] {
        let list = List[DiscoveryDescriptor]()
        for dir in RuntimeDirectories(projectDir).Where(Directory.Exists) {
            var paths IEnumerable[string]
            try { paths = Directory.EnumerateFiles(dir, "*.json") }
            catch (ex Exception) when ex is UnauthorizedAccessException or IOException { continue }
            for p in paths.OrderBy(x -> x, Cmp) {
                if TryRead(p, out var d) && (includeStale || d!!.IsProcessAlive) &&
                    !list.Any(x -> Eq(x.DescriptorPath, d!!.DescriptorPath)) { list.Add(d!!) }
            }
        }
        if includeAndroid {
            for d in AndroidDiscovery.Scan() {
                if !list.Any(x -> Eq(x.Pipe, d.Pipe)) { list.Add(d) }
            }
        }
        return list.OrderByDescending(x -> x.StartedAt ?? DateTimeOffset.MinValue)
            .ThenBy(x -> x.DisplayName, CmpI).ToArray()
    }

    func Select(
        ds IReadOnlyList[DiscoveryDescriptor], pid int32?, pipe string?, app string?,
        win string?, latest bool
    ) DiscoveryDescriptor? {
        let ms = Matching(ds, pid, pipe, app, win)
        if ms.Count > 1 && !latest {
            let ls = ms.Select(x -> "  ${x.DisplayName} pid=${x.ProcessId} window=${x.WindowId} " +
                "title=${x.WindowTitle} pipe=${x.Pipe}")
            throw CliException("More than one running Goo app matches. " +
                "Use --window, --pipe, or --latest." + Environment.NewLine +
                string.Join(Environment.NewLine, ls), "ambiguous-target", "discovery")
        }
        return ms.Count == 0 ? nil : ms[0]
    }

    func Matching(
        ds IReadOnlyList[DiscoveryDescriptor], pid int32?, pipe string?, app string?, win string?
    ) IReadOnlyList[DiscoveryDescriptor] {
        var f = ds.AsEnumerable()
        var targetPipe = pipe
        if !Blank(pipe) && DiagnosticClientTransport.IsAdbEndpoint(pipe!!) {
            if !DiagnosticClientTransport.TryParseAdbEndpoint(
                pipe!!, out var normalized, out var _ser, out var _sock, out var _pid, out var err
            ) {
                throw CliException(err)
            }
            targetPipe = normalized
            if !ds.Any(x -> EqI(x.Pipe, normalized)) && TryProbeEndpoint(normalized, out var adbDesc) {
                f = f.Append(adbDesc!!)
            }
        } else if !Blank(pipe) && DiagnosticClientTransport.IsTcpEndpoint(pipe!!) {
            if !DiagnosticClientTransport.TryParseLoopbackTcp(
                pipe!!, out var normalized, out var _addr, out var _port, out var _nonLoopback, out var err
            ) {
                throw CliException(err)
            }
            targetPipe = normalized
            if !ds.Any(x -> EqI(x.Pipe, normalized)) && TryProbeEndpoint(normalized, out var tcpDesc) {
                f = f.Append(tcpDesc!!)
            }
        } else if !Blank(pipe) && Path.IsPathFullyQualified(pipe!!) && !ds.Any(x -> Eq(x.Pipe, pipe)) &&
            TryRead("$pipe.json", out var d) && d!!.IsProcessAlive {
            f = f.Append(d!!)
        }
        if pid != nil { f = f.Where(x -> x.ProcessId == pid) }
        if !Blank(targetPipe) { f = f.Where(x -> EqI(x.Pipe, targetPipe)) }
        if !Blank(app) { f = f.Where(x -> x.DisplayName.Contains(app!!, OrdI)) }
        if !Blank(win) {
            f = f.Where(x -> Eq(x.WindowId, win) || (x.WindowTitle ?? "").Contains(win!!, OrdI))
        }
        return f.ToArray()
    }

    func TryProbeEndpoint(
        pipe string, out d DiscoveryDescriptor?, timeoutMs int32 = 1000
    ) bool {
        d = nil
        var normalized = ""
        var tx = ""
        var expectedPid = 0
        if DiagnosticClientTransport.IsAdbEndpoint(pipe) {
            if !DiagnosticClientTransport.TryParseAdbEndpoint(
                pipe, out normalized, out var _ser, out var _sock, out expectedPid, out var _err
            ) { return false }
            tx = "adb"
        } else if DiagnosticClientTransport.IsTcpEndpoint(pipe) {
            if !DiagnosticClientTransport.TryParseLoopbackTcp(
                pipe, out normalized, out var _addr, out var _port, out var _nonLoopback, out var _err
            ) { return false }
            tx = "tcp"
        } else {
            return false
        }
        try {
            using let cts = CancellationTokenSource(TimeSpan.FromMilliseconds(timeoutMs))
            using let stream = DiagnosticClientTransport
                .ConnectStreamAsync(normalized, tx, TimeSpan.FromMilliseconds(timeoutMs), cts.Token)
                .GetAwaiter().GetResult()
            let line = DiagnosticClientTransport
                .ReadBoundedLineAsync(stream, DiagnosticClientTransport.MaxHandshakeBytes, cts.Token)
                .GetAwaiter().GetResult()
            if Blank(line) { return false }
            using let doc = JsonDocument.Parse(line!!)
            let r = doc.RootElement
            if r.ValueKind != KObj { return false }
            let proto = GetStr(r, "protocol")
            if !EqI(proto, Protocol) { return false }
            let pid = GetInt(r, "pid", "processId")
            if expectedPid > 0 && pid != expectedPid { return false }
            let proc = GetStr(r, "process", "processName", "app") ?? ""
            let winId = GetStr(r, "windowId", "window")
            let title = GetStr(r, "title", "windowTitle")
            let sid = GetStr(r, "sessionId")
            let metaObj = JsonObject()
            if !Blank(sid) { metaObj["sessionId"] = sid }
            if !Blank(winId) {
                let wObj = JsonObject(){["id"] = winId}
                if !Blank(title) { wObj["title"] = title }
                metaObj["windows"] = JsonArray(wObj)
            }
            using let metaDoc = JsonDocument.Parse(metaObj.ToJsonString())
            d = DiscoveryDescriptor(
                "", Protocol, pid, proc, normalized, tx,
                Blank(proc) ? nil : proc, title, DateTimeOffset.UtcNow, metaDoc.RootElement.Clone())
            return true
        } catch (ex Exception) when ex is SocketException or IOException or InvalidDataException or
            JsonException or OperationCanceledException or TimeoutException or
            NotSupportedException or ArgumentException {
            return false
        }
    }

    func DescribeNoMatch(
        all IReadOnlyList[DiscoveryDescriptor], dir string?, pid int32?,
        pipe string?, app string?, win string?
    ) string {
        let c = List[string]()
        if pid != nil { c.Add("pid $pid") }
        if !Blank(pipe) { c.Add("pipe '$pipe'") }
        if !Blank(app) { c.Add("app '$app'") }
        if !Blank(win) { c.Add("window '$win'") }
        let (desc, nl) = (c.Count == 0 ? "a Goo process" : string.Join(", ", c), Environment.NewLine)
        let body = all.Count != 0
            ? "Live endpoints:$nl" + string.Concat(all.Select(d ->
                "  ${d.DisplayName} (pid ${d.ProcessId}, pipe ${d.Pipe})$nl"))
            : "Checked:$nl" + string.Concat(RuntimeDirectories(dir).Select(d -> "  $d$nl")) +
                "Start the app with `goo dev --project path/to/App.gsproj`, pass `--pipe tcp://127.0.0.1:PORT`, " +
                "or set GOO_DEVTOOLS_DIR to the runtime descriptor directory.$nl"
        return "No live Goo DevTools endpoint matched $desc.$nl$body".TrimEnd()
    }

    func TryRead(path string, out d DiscoveryDescriptor?) bool {
        d = nil
        try {
            using let doc = JsonDocument.Parse(File.ReadAllText(path))
            let r = doc.RootElement
            if r.ValueKind != KObj { return false }
            var proto = GetStr(r, "protocol", "protocolVersion")
            if Blank(proto) { return false }
            if proto!!.All(char.IsDigit) { proto = "goo.devtools/$proto" }
            if !EqI(proto, Protocol) || (r.TryGetProperty("version", out var v) && v.ValueKind == KNum &&
                (!v.TryGetInt32(out var n) || n != 1)) { return false }
            let pipe = GetStr(r, "pipe", "pipeName", "endpoint", "socket", "address")
            if Blank(pipe) { return false }
            var win = GetStr(r, "window", "windowTitle", "title")
            if Blank(win) && r.TryGetProperty("windows", out var ws) && ws.ValueKind == KArr {
                win = ws.EnumerateArray().Where(c -> c.ValueKind == KObj)
                    .Select(c -> GetStr(c, "title", "windowTitle", "name")).FirstOrDefault(x -> !Blank(x))
            }
            let tx = GetStr(r, "transport", "pipeTransport") ??
                (pipe!!.StartsWith("/", Ord) ? "unix" : "named-pipe")
            if DiagnosticClientTransport.IsTcpEndpoint(pipe!!, tx)
                || DiagnosticClientTransport.IsAdbEndpoint(pipe!!, tx) { return false }
            let st DateTimeOffset? = DateTimeOffset.TryParse(
                GetStr(r, "startedAt", "startTime", "createdUtc"), out var dt) ? dt : nil
            d = DiscoveryDescriptor(
                Path.GetFullPath(path), proto!!, GetInt(r, "pid", "processId"),
                GetStr(r, "process", "processName", "name") ?? "", pipe!!, tx,
                GetStr(r, "app", "application", "applicationName"), win, st, r.Clone())
            return true
        } catch (ex Exception) when ex is JsonException or IOException or UnauthorizedAccessException {
            return false
        }
    }

    func GetStr(r JsonElement, names ...string) string? {
        for n in names {
            if !r.TryGetProperty(n, out var v) { continue }
            if v.ValueKind == KStr { return v.GetString() }
            if v.ValueKind == KNum { return v.ToString() }
        }
        return nil
    }

    func GetInt(r JsonElement, names ...string) int32 {
        for n in names {
            if !r.TryGetProperty(n, out var v) { continue }
            if v.ValueKind == KNum && v.TryGetInt32(out var n1) { return n1 }
            if v.ValueKind == KStr && int32.TryParse(v.GetString(), out n1) { return n1 }
        }
        return 0
    }
}

package Goo.DevTools.Cli

import Goo.DevTools.Cli.CommandLine
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.IO.Pipes
import System.Linq
import System.Net.Sockets
import System.Text.Json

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

    func Scan(projectDir string? = nil, includeStale bool = false) IReadOnlyList[DiscoveryDescriptor] {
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
                string.Join(Environment.NewLine, ls))
        }
        return ms.Count == 0 ? nil : ms[0]
    }

    func Matching(
        ds IReadOnlyList[DiscoveryDescriptor], pid int32?, pipe string?, app string?, win string?
    ) IReadOnlyList[DiscoveryDescriptor] {
        var f = ds.AsEnumerable()
        if !Blank(pipe) && Path.IsPathFullyQualified(pipe!!) && !ds.Any(x -> Eq(x.Pipe, pipe)) &&
            TryRead("$pipe.json", out var d) && d!!.IsProcessAlive { f = f.Append(d!!) }
        if pid != nil { f = f.Where(x -> x.ProcessId == pid) }
        if !Blank(pipe) { f = f.Where(x -> Eq(x.Pipe, pipe)) }
        if !Blank(app) { f = f.Where(x -> x.DisplayName.Contains(app!!, OrdI)) }
        if !Blank(win) {
            f = f.Where(x -> Eq(x.WindowId, win) || (x.WindowTitle ?? "").Contains(win!!, OrdI))
        }
        return f.ToArray()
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
                "Start the app with `goo dev --project path/to/App.gsproj` " +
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
            let tx = GetStr(r, "transport", "pipeTransport") ?? (pipe!!.StartsWith("/", Ord) ? "unix" : "named-pipe")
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

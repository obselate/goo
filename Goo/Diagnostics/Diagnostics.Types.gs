package Goo

import System
import System.Buffers
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.IO.Pipes
import System.Net
import System.Net.Sockets
import System.Reflection.Metadata
import System.Text
import System.Text.Json
import System.Threading
import System.Threading.Tasks

@assembly: MetadataUpdateHandler(typeof(GooMetadataUpdateHandler))
internal class GooMetadataUpdateHandler {
    shared {
        public func ClearCache(updatedTypes([]Type)?) { DevTools.MetadataUpdated() }
        public func UpdateApplication(updatedTypes([]Type)?) { Window.RequestHotReload() }
    }
}

internal data struct CoreSubDiagRaw(Json string)
internal data struct DiagnosticRect(X float64, Y float64, Width float64, Height float64)
internal data struct DiagnosticPoint(X float64, Y float64)
internal data struct CoreSubDiagOvVal(Original StyleEntry, Current StyleEntry)
internal data struct CoreSubDiagOvReq(NodeId int64, Property string, Value string)
internal data struct CoreSubDiagOvSpec(Name string, Kind int32, Fields []StyleField)

internal data struct DiagnosticEndpoint(
    ProcessId int32, ProcessName string, Protocol string, Version int32, Transport string,
    PipeName string, DescriptorPath string, CreatedUtc string, WindowId string, SessionId string)

internal class DiagnosticNodeSnapshot {
    internal var Id int64
    internal var Target string = ""
    internal var Kind string = ""
    internal var Key string = ""
    internal var Content string = ""
    internal var Bounds DiagnosticRect
    internal var BorderBox DiagnosticRect
    internal var ClipBox DiagnosticRect
    internal var Visible bool
    internal var Actionable bool
    internal var ActionStatus string = ""
    internal var ActionPoint DiagnosticPoint?
    internal var Pressed bool
    internal var AccessibilityId int64?
    internal var AccessibilityRole string = ""
    internal var AccessibilityName string = ""
    internal var AccessibilityDescription string = ""
    internal var AccessibilityValue string = ""
    internal var Text string = ""
    internal var TextLength int32
    internal var TextTruncated bool
    internal var SelectionStart int32?
    internal var SelectionLength int32?
    internal var Caret int32?
    internal var WireJson string = ""
}

internal class DiagnosticSnapshot {
    internal var Sequence int64
    internal var IsFull bool
    internal var HasChanges bool
    internal var WindowId string = ""
    internal var RootId int64?
    internal var HoveredId int64?
    internal var SelectedId int64?
    internal var Added IReadOnlyList[DiagnosticNodeSnapshot] = Array.Empty[DiagnosticNodeSnapshot]()
    internal var Updated IReadOnlyList[DiagnosticNodeSnapshot] = Array.Empty[DiagnosticNodeSnapshot]()
    internal var Removed IReadOnlyList[int64] = Array.Empty[int64]()
}

internal class DiagnosticOverlay {
    internal let Sequence int64
    internal let Hovered DiagnosticRect?
    internal let Selected DiagnosticRect?
    private let hoveredMount NodeMount
    private let selectedMount NodeMount
    internal prop HoveredNode Node? { get -> hoveredMount.Current }
    internal prop SelectedNode Node? { get -> selectedMount.Current }
    internal let TooltipText string

    internal init(rev int64, hovered DiagnosticRect?, selected DiagnosticRect?,
        hoveredNode Node?, selectedNode Node?, tooltipText string) {
        Sequence = rev
        Hovered = hovered
        Selected = selected
        hoveredMount = NodeMount(hoveredNode)
        selectedMount = NodeMount(selectedNode)
        TooltipText = tooltipText
    }
}

internal shared class DiagnosticJson {
    private let inv CultureInfo = CultureInfo.InvariantCulture

    internal func Escape(value string?) string ->
        value == nil ? "" : JsonEncodedText.Encode(value).ToString()

    internal func Quote(value string?) string ->
        value == nil ? "null" : "\"" + JsonEncodedText.Encode(value).ToString() + "\""

    internal func Write(write Action[Utf8JsonWriter]) string {
        let buf = ArrayBufferWriter[uint8](256)
        using let w = Utf8JsonWriter(buf)
        write(w)
        w.Flush()
        return Encoding.UTF8.GetString(buf.WrittenSpan)
    }

    internal func Obj(kv []object?) string -> Write((w Utf8JsonWriter) -> {
        w.WriteStartObject()
        WriteFields(w, kv)
        w.WriteEndObject()
    })

    internal func WriteFields(w Utf8JsonWriter, kv []object?) {
        var i int32
        while i < kv.Length {
            let k = cast[string](kv[i])
            let v = kv[i + 1]
            if v == nil { w.WriteNull(k) }
            else if v is string s { w.WriteString(k, s) }
            else if v is bool b { w.WriteBoolean(k, b) }
            else if v is int32 n { w.WriteNumber(k, n) }
            else if v is int64 n { w.WriteNumber(k, n) }
            else if v is uint32 n { w.WriteNumber(k, n) }
            else if v is uint64 n { w.WriteNumber(k, n) }
            else if v is float64 d {
                if Double.IsFinite(d) { w.WriteNumber(k, d) } else { w.WriteNull(k) }
            } else if v is DiagnosticRect r {
                w.WriteStartObject(k)
                WriteFields(w, []object?{ "x", r.X, "y", r.Y, "width", r.Width, "height", r.Height })
                w.WriteEndObject()
            } else if v is DiagnosticPoint p {
                w.WriteStartObject(k)
                WriteFields(w, []object?{ "x", p.X, "y", p.Y })
                w.WriteEndObject()
            } else if v is []string arr {
                w.WriteStartArray(k)
                for item in arr { w.WriteStringValue(item) }
                w.WriteEndArray()
            } else if v is []uint8 raw { w.WriteBase64String(k, raw) }
            else if v is []int64 ids {
                w.WriteStartArray(k)
                for id in ids { w.WriteNumberValue(id) }
                w.WriteEndArray()
            } else if v is CoreSubDiagRaw raw {
                w.WritePropertyName(k)
                w.WriteRawValue(raw.Json)
            }
            i += 2
        }
    }

    internal func Has(root JsonElement, name string) bool -> root.TryGetProperty(name, out var _)

    internal func Text(root JsonElement, name string) string ->
        root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String
            ? (v.GetString() ?? "") : ""

    internal func ParseTarget(v JsonElement) string {
        if v.ValueKind != JsonValueKind.String { throw ArgumentException("target must be text.") }
        let s = v.GetString() ?? ""
        if s.Length == 0 || s.Length > 128 { throw ArgumentException("target must be 1-128 chars.") }
        return s
    }

    internal func TryInt64(v JsonElement, out n int64, allowNeg bool = true) bool {
        n = 0L
        if v.ValueKind == JsonValueKind.Number { return v.TryGetInt64(out n) && (allowNeg || n >= 0L) }
        if v.ValueKind == JsonValueKind.String {
            let st = allowNeg ? NumberStyles.Integer : NumberStyles.None
            return Int64.TryParse((v.GetString() ?? "").Trim(), st, inv, out n)
        }
        return false
    }

    internal func WritePairs(w Utf8JsonWriter, names []string, vals []string) {
        for i in 0 ... names.Length { w.WriteString(names[i], vals[i]) }
    }
}

internal shared class DiagnosticClientTransport {
    internal func NormalizePipeName(pipe string) string {
        const prefix = "\\\\.\\pipe\\"
        return pipe.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) ? pipe[prefix.Length..] : pipe
    }

    internal const AdbDefaultPort int32 = 5037
    internal const MaxHandshakeBytes int32 = 65536
    internal const GooAbstractSocketPrefix string = "goo-devtools-"

    private func eq(t string, a string) bool -> t.Equals(a, StringComparison.OrdinalIgnoreCase)

    internal func AdbServerPort() int32 {
        let env = Environment.GetEnvironmentVariable("ANDROID_ADB_SERVER_PORT")
        if !String.IsNullOrWhiteSpace(env)
            && Int32.TryParse(env.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var port)
            && port > 0 && port <= 65535 {
            return port
        }
        return AdbDefaultPort
    }

    internal func IsTcpEndpoint(pipe string, transport string = "") bool ->
        eq(transport, "tcp") || pipe.StartsWith("tcp://", StringComparison.OrdinalIgnoreCase)

    internal func IsAdbEndpoint(pipe string, transport string = "") bool ->
        eq(transport, "adb") || pipe.StartsWith("adb://", StringComparison.OrdinalIgnoreCase)

    internal func TryParseGooAbstractSocket(socket string, out pid int32, out seq int32) bool {
        pid = 0
        seq = 0
        if !socket.StartsWith(GooAbstractSocketPrefix, StringComparison.Ordinal) { return false }
        let rest = socket[GooAbstractSocketPrefix.Length..]
        let dash = rest.IndexOf('-')
        if dash <= 0 || dash >= rest.Length - 1 || rest.IndexOf('-', dash + 1) >= 0 { return false }
        let pidPart = rest[..dash]
        let seqPart = rest[(dash + 1)..]
        for i in 0 ... pidPart.Length { if pidPart[i] < '0' || pidPart[i] > '9' { return false } }
        for i in 0 ... seqPart.Length { if seqPart[i] < '0' || seqPart[i] > '9' { return false } }
        if !Int32.TryParse(pidPart, NumberStyles.None, CultureInfo.InvariantCulture, out var p) || p <= 0 {
            return false
        }
        if !Int32.TryParse(seqPart, NumberStyles.None, CultureInfo.InvariantCulture, out var s) || s <= 0 {
            return false
        }
        pid = p
        seq = s
        return true
    }

    internal func TryParseAdbEndpoint(
        pipe string,
        out normalized string,
        out serial string,
        out socket string,
        out pid int32,
        out error string
    ) bool {
        normalized = ""
        serial = ""
        socket = ""
        pid = 0
        error = ""
        if !pipe.StartsWith("adb://", StringComparison.OrdinalIgnoreCase) {
            error = "Invalid ADB DevTools endpoint '$pipe'."
            return false
        }
        let body = pipe[6..]
        let sep = body.IndexOf('/')
        if sep <= 0 || sep >= body.Length - 1 || body.IndexOf('/', sep + 1) >= 0 {
            error = "Invalid ADB DevTools endpoint '$pipe'."
            return false
        }
        let ser = body[..sep]
        let sock = body[(sep + 1)..]
        if ser.Length > 128 || ser[0] == '-' {
            error = "Invalid ADB device serial in '$pipe'."
            return false
        }
        for i in 0 ... ser.Length {
            let ch = ser[i]
            if ch <= ' ' || ch > '~' {
                error = "Invalid ADB device serial in '$pipe'."
                return false
            }
        }
        if !TryParseGooAbstractSocket(sock, out var parsedPid, out var _seq) {
            error = "ADB DevTools endpoint '$pipe' must target a goo-devtools-<pid>-<seq> socket."
            return false
        }
        serial = ser
        socket = sock
        pid = parsedPid
        normalized = "adb://" + ser + "/" + sock
        return true
    }

    internal func TryParseLoopbackTcp(
        pipe string,
        out normalized string,
        out address IPAddress?,
        out port int32,
        out nonLoopback bool,
        out error string
    ) bool {
        normalized = ""
        address = nil
        port = 0
        nonLoopback = false
        error = ""
        let raw = pipe.StartsWith("tcp://", StringComparison.OrdinalIgnoreCase) ? pipe[6..] : pipe
        let colon = raw.LastIndexOf(':')
        if colon <= 0 || colon >= raw.Length - 1
            || !Int32.TryParse(raw[(colon + 1)..], NumberStyles.None, CultureInfo.InvariantCulture, out var parsed)
            || parsed <= 0 || parsed > 65535 {
            error = "Invalid loopback TCP DevTools endpoint '$pipe'."
            return false
        }
        let host = raw[..colon].Trim('[', ']')
        if host.Equals("127.0.0.1", StringComparison.Ordinal)
            || host.Equals("localhost", StringComparison.OrdinalIgnoreCase) {
            address = IPAddress.Loopback
            port = parsed
            normalized = "tcp://127.0.0.1:" + parsed.ToString(CultureInfo.InvariantCulture)
            return true
        }
        if host.Equals("::1", StringComparison.Ordinal) {
            address = IPAddress.IPv6Loopback
            port = parsed
            normalized = "tcp://[::1]:" + parsed.ToString(CultureInfo.InvariantCulture)
            return true
        }
        nonLoopback = true
        error = "TCP DevTools transport only permits loopback addresses."
        return false
    }

    internal async func ReadBoundedLineAsync(
        stream Stream, maxBytes int32, cancellationToken CancellationToken
    ) Task[string?] {
        let single = [1]uint8
        let buf = List[uint8](256)
        while true {
            let n = await stream.ReadAsync(single, 0, 1, cancellationToken)
            if n == 0 {
                if buf.Count == 0 { return nil }
                break
            }
            let b = single[0]
            if b == 10 { break }
            if b == 13 { continue }
            if buf.Count >= maxBytes {
                throw InvalidDataException("DevTools handshake exceeded $maxBytes bytes.")
            }
            buf.Add(b)
        }
        return Encoding.UTF8.GetString(buf.ToArray())
    }

    private async func readExactAsync(
        stream Stream, buffer[]uint8, count int32, cancellationToken CancellationToken
    ) Task[bool] {
        var offset = 0
        while offset < count {
            let read = await stream.ReadAsync(buffer, offset, count - offset, cancellationToken)
            if read <= 0 { return false }
            offset += read
        }
        return true
    }

    private async func writeAdbRequestAsync(
        stream Stream, payload string, cancellationToken CancellationToken
    ) Task[bool] {
        let body = Encoding.UTF8.GetBytes(payload)
        if body.Length > 0xFFFF { return false }
        let frame = [4 + body.Length]uint8
        let hex = body.Length.ToString("x4", CultureInfo.InvariantCulture)
        for i in 0 ... 4 { frame[i] = uint8(hex[i]) }
        Array.Copy(body, 0, frame, 4, body.Length)
        await stream.WriteAsync(frame, 0, frame.Length, cancellationToken)
        await stream.FlushAsync(cancellationToken)
        let status = [4]uint8
        if !(await readExactAsync(stream, status, 4, cancellationToken)) { return false }
        return status[0] == 79 && status[1] == 75 && status[2] == 65 && status[3] == 89
    }

    internal async func QueryAdbHostAsync(
        service string, timeout TimeSpan, cancellationToken CancellationToken,
        portOverride int32 = 0
    ) Task[string?] {
        using let cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken)
        cts.CancelAfter(timeout)
        let tok = cts.Token
        let port = portOverride > 0 ? portOverride : AdbServerPort()
        let s = Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)
        try {
            await s.ConnectAsync(IPEndPoint(IPAddress.Loopback, port), tok)
            using let stream = NetworkStream(s, ownsSocket: true)
            if !(await writeAdbRequestAsync(stream, service, tok)) { return nil }
            let lenBuf = [4]uint8
            if !(await readExactAsync(stream, lenBuf, 4, tok)) { return nil }
            let lenHex = Encoding.ASCII.GetString(lenBuf)
            if !Int32.TryParse(lenHex, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var len)
                || len < 0 || len > 2 * 1024 * 1024 { return nil }
            if len == 0 { return "" }
            let data = [len]uint8
            if !(await readExactAsync(stream, data, len, tok)) { return nil }
            return Encoding.UTF8.GetString(data)
        } catch {
            s.Dispose()
            rethrow
        }
    }

    internal async func OpenAdbServiceAsync(
        serial string, service string, timeout TimeSpan, cancellationToken CancellationToken,
        portOverride int32 = 0
    ) Task[Stream] {
        using let cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken)
        cts.CancelAfter(timeout)
        let tok = cts.Token
        let port = portOverride > 0 ? portOverride : AdbServerPort()
        let s = Socket(AddressFamily.InterNetwork, SocketType.Stream, ProtocolType.Tcp)
        try {
            await s.ConnectAsync(IPEndPoint(IPAddress.Loopback, port), tok)
            let stream = NetworkStream(s, ownsSocket: true)
            try {
                if !(await writeAdbRequestAsync(stream, "host:transport:" + serial, tok)) {
                    throw IOException("ADB device '$serial' is unavailable.")
                }
                if !(await writeAdbRequestAsync(stream, service, tok)) {
                    throw IOException("ADB service '$service' failed on '$serial'.")
                }
                return stream
            } catch {
                stream.Dispose()
                rethrow
            }
        } catch {
            s.Dispose()
            rethrow
        }
    }

    internal async func ConnectStreamAsync(pipe string, transport string, timeout TimeSpan,
        cancellationToken CancellationToken) Task[Stream] {
        using let cts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken)
        cts.CancelAfter(timeout)
        let tok = cts.Token
        if IsAdbEndpoint(pipe, transport) {
            if !TryParseAdbEndpoint(pipe, out var _norm, out var serial, out var socket, out var _pid, out var err) {
                throw ArgumentException(err)
            }
            return await OpenAdbServiceAsync(serial, "localabstract:" + socket, timeout, cancellationToken)
        }
        if IsTcpEndpoint(pipe, transport) {
            if !TryParseLoopbackTcp(pipe, out var _, out var addr, out var port, out var nonLoopback, out var err) {
                if nonLoopback { throw NotSupportedException(err) }
                throw ArgumentException(err)
            }
            let s = Socket(addr!!.AddressFamily, SocketType.Stream, ProtocolType.Tcp)
            try {
                await s.ConnectAsync(IPEndPoint(addr, port), tok)
                return NetworkStream(s, ownsSocket: true)
            } catch {
                s.Dispose()
                rethrow
            }
        }
        if eq(transport, "unix-abstract") {
            if OperatingSystem.IsWindows() || OperatingSystem.IsMacOS() {
                throw NotSupportedException("Abstract Unix socket '$pipe' not supported on this OS.")
            }
            let s = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
            try {
                await s.ConnectAsync(UnixDomainSocketEndPoint("\0" + pipe), tok)
                return NetworkStream(s, ownsSocket: true)
            } catch {
                s.Dispose()
                rethrow
            }
        }
        if eq(transport, "unix") || eq(transport, "unix-domain") || pipe.StartsWith("/", StringComparison.Ordinal) {
            if OperatingSystem.IsWindows() {
                throw NotSupportedException("Unix socket '$pipe' not supported on Windows.")
            }
            let s = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
            try {
                await s.ConnectAsync(UnixDomainSocketEndPoint(pipe), tok)
                return NetworkStream(s, ownsSocket: true)
            } catch {
                s.Dispose()
                rethrow
            }
        }
        if eq(transport, "named-pipe") || eq(transport, "namedPipe") || eq(transport, "pipe")
            || String.IsNullOrWhiteSpace(transport) {
            if !OperatingSystem.IsWindows() && pipe.StartsWith("\\\\", StringComparison.Ordinal) {
                throw NotSupportedException("Windows named pipe '$pipe' not supported here.")
            }
            let s = NamedPipeClientStream(".", NormalizePipeName(pipe), PipeDirection.InOut,
                PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly)
            try {
                await s.ConnectAsync(tok)
                return s
            } catch {
                s.Dispose()
                rethrow
            }
        }
        throw NotSupportedException("Unsupported transport '$transport' for '$pipe'.")
    }
}

internal shared class DiagnosticEndpointDiscovery {
    private let gate object = Object()
    private let processToken string = Guid.NewGuid().ToString("N").Substring(0, 16)
    private var nextWindowId int64

    internal func Create(window Window) DiagnosticEndpoint {
        let pid = Environment.ProcessId
        using let proc = Process.GetCurrentProcess()
        let procName = resolveProcessName(proc)
        let inv = CultureInfo.InvariantCulture
        let created = DateTime.UtcNow.ToString("O", inv)
        let seq = Interlocked.Increment(&nextWindowId).ToString(inv)
        if OperatingSystem.IsAndroid() {
            return DiagnosticEndpoint(pid, procName, "goo.devtools/1", 1, "unix-abstract",
                "goo-devtools-" + pid.ToString(inv) + "-" + seq, "", created, window.ProfileWindowId,
                Guid.NewGuid().ToString("N"))
        }
        let root = Path.GetFullPath(runtimeRoot())
        let name = "goo-" + pid.ToString(inv) + "-" + processToken + "-" + seq
        let pipe = OperatingSystem.IsWindows() ? name : Path.Combine(root, name)
        let ep = DiagnosticEndpoint(pid, procName, "goo.devtools/1", 1, "named-pipe",
            pipe, Path.Combine(root, name + ".json"), created, window.ProfileWindowId,
            Guid.NewGuid().ToString("N"))
        lock gate {
            Directory.CreateDirectory(root)
            setUnixMode(root, UnixFileMode(448))
            let winJson = "[" + DiagnosticJson.Obj([]object?{ "id", ep.WindowId, "title", window.Title }) + "]"
            let json = DiagnosticJson.Obj([]object?{
                "pid", ep.ProcessId, "process", ep.ProcessName, "protocol", ep.Protocol,
                "version", ep.Version, "transport", ep.Transport, "pipe", ep.PipeName,
                "sessionId", ep.SessionId, "createdUtc", ep.CreatedUtc, "startedAt", ep.CreatedUtc,
                "windows", CoreSubDiagRaw(winJson),
            })
            File.WriteAllText(ep.DescriptorPath, json, Encoding.UTF8)
            setUnixMode(ep.DescriptorPath, UnixFileMode(384))
        }
        return ep
    }

    internal func Release(endpoint DiagnosticEndpoint) {
        if String.IsNullOrEmpty(endpoint.DescriptorPath) { return }
        lock gate {
            try { if File.Exists(endpoint.DescriptorPath) { File.Delete(endpoint.DescriptorPath) } }
            catch (_ Exception) { }
        }
    }

    private func resolveProcessName(proc Process) string {
        if OperatingSystem.IsAndroid() {
            try {
                let raw = File.ReadAllText("/proc/self/cmdline")
                let sep = raw.IndexOf('\0')
                let cmd = (sep >= 0 ? raw.Substring(0, sep) : raw).Trim()
                if !String.IsNullOrEmpty(cmd) { return cmd }
            } catch (_ Exception) { }
        }
        return proc.ProcessName
    }

    private func runtimeRoot() string {
        let dir = Environment.GetEnvironmentVariable("GOO_DEVTOOLS_DIR")
        if !String.IsNullOrEmpty(dir) { return dir }
        if !OperatingSystem.IsWindows() {
            let rt = Environment.GetEnvironmentVariable("XDG_RUNTIME_DIR")
            if !String.IsNullOrEmpty(rt) { return Path.Combine(rt, "goo") }
        }
        return Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Goo", "DevTools")
    }

    private func setUnixMode(path string, mode UnixFileMode) {
        if !OperatingSystem.IsWindows() { try { File.SetUnixFileMode(path, mode) } catch (_ Exception) { } }
    }
}

internal class DiagnosticOverrideStore {
    private let values Dictionary[NodeMount, Dictionary[StyleField, CoreSubDiagOvVal]] =
        Dictionary[NodeMount, Dictionary[StyleField, CoreSubDiagOvVal]]()

    internal func State(n Node) Dictionary[StyleField, CoreSubDiagOvVal]? ->
        values.TryGetValue(NodeMount(n), out var s) ? s : nil

    internal func Set(n Node, entry StyleEntry) {
        let m = NodeMount(n)
        var s Dictionary[StyleField, CoreSubDiagOvVal]
        if !values.TryGetValue(m, out s) {
            s = Dictionary[StyleField, CoreSubDiagOvVal]()
            values[m] = s
        }
        let orig = s.TryGetValue(entry.Field, out var p) ? p.Original : readField(n, entry.Field)
        s[entry.Field] = CoreSubDiagOvVal(orig, entry)
    }

    internal func ClearFields(n Node, fields []StyleField) bool {
        guard let s = State(n) else { return false }
        var changed = false
        for f in fields {
            if !s.TryGetValue(f, out var v) { continue }
            writeDirect(n, v.Original)
            s.Remove(f)
            changed = true
        }
        if s.Count == 0 { values.Remove(NodeMount(n)) }
        return changed
    }

    internal func Clear(n Node) bool {
        guard let s = State(n) else { return false }
        for p in s { writeDirect(n, p.Value.Original) }
        s.Clear()
        values.Remove(NodeMount(n))
        return true
    }

    internal func Drop(mount NodeMount) bool -> values.Remove(mount)

    shared {
        private func sp(name string, kind int32, f StyleField) CoreSubDiagOvSpec ->
            CoreSubDiagOvSpec(name, kind, []StyleField{ f })

        internal let Specs []CoreSubDiagOvSpec = []CoreSubDiagOvSpec{
            sp("BackgroundColor", 1, StyleField.BackgroundColor),
            sp("Color", 1, StyleField.Color),
            sp("Opacity", 2, StyleField.Opacity),
            sp("Width", 0, StyleField.Width),
            sp("Height", 0, StyleField.Height),
            CoreSubDiagOvSpec("Padding", 0, []StyleField{
                StyleField.PaddingLeft, StyleField.PaddingTop,
                StyleField.PaddingRight, StyleField.PaddingBottom }),
            CoreSubDiagOvSpec("Margin", 0, []StyleField{
                StyleField.MarginLeft, StyleField.MarginTop,
                StyleField.MarginRight, StyleField.MarginBottom }),
            CoreSubDiagOvSpec("Gap", 0, []StyleField{ StyleField.RowGap, StyleField.ColumnGap }),
            sp("BorderRadius", 0, StyleField.BorderRadius),
            sp("FontSize", 0, StyleField.FontSize),
        }

        internal func ParseRequest(root JsonElement) CoreSubDiagOvReq {
            let nodeId = NodeId(root)
            if !root.TryGetProperty("value", out var raw) { throw FormatException("Override value required.") }
            let rawText = raw.ValueKind == JsonValueKind.String ? (raw.GetString() ?? "")
                : (raw.ValueKind == JsonValueKind.Number ? raw.GetRawText() : "")
            let propText = DiagnosticJson.Text(root, "property")
            if propText != "" { return CoreSubDiagOvReq(nodeId, propText.Trim(), rawText) }
            if raw.ValueKind != JsonValueKind.String { throw FormatException("Override property required.") }
            let assign = rawText.Trim()
            let sep = assign.IndexOf('=')
            if sep <= 0 || sep >= assign.Length - 1 {
                throw FormatException("Override value must use Property = value.")
            }
            let name = assign.Substring(0, sep).Trim()
            let val = assign.Substring(sep + 1).Trim()
            if name == "" || val == "" { throw FormatException("Override property and value required.") }
            return CoreSubDiagOvReq(nodeId, name, val)
        }

        internal func Spec(property string) CoreSubDiagOvSpec {
            let norm = property.Replace("-", "").Replace("_", "").Trim().ToLowerInvariant()
            for spec in Specs { if spec.Name.ToLowerInvariant() == norm { return spec } }
            throw NotSupportedException("Unsupported override property: " + property)
        }

        internal func PropertiesPayload() string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
            w.WriteStartArray()
            for spec in Specs { w.WriteStringValue(spec.Name) }
            w.WriteEndArray()
        })

        internal func Entries(spec CoreSubDiagOvSpec, value string) List[StyleEntry] {
            let f0 = spec.Fields[0]
            let first = switch spec.Kind {
                case 0: parseLen(f0, value, spec.Name)
                case 1: parseCol(f0, value, spec.Name)
                case 2: parseScl(f0, value, spec.Name)
                case _: throw NotSupportedException("Unsupported override value kind")
            }
            let res = List[StyleEntry](spec.Fields.Length)
            for f in spec.Fields {
                var e = first
                e.Field = f
                res.Add(e)
            }
            return res
        }

        internal func NodeId(root JsonElement) int64 {
            if !root.TryGetProperty("nodeId", out var v) {
                if DiagnosticJson.Text(root, "target") != "" { return 0 }
                throw FormatException("Override nodeId is required.")
            }
            if DiagnosticJson.TryInt64(v, out var n) { return n }
            throw FormatException("Override nodeId must be an integer.")
        }

        private func tryNum(s string, out v float64) bool {
            v = 0.0
            if s == "" || !Double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out v) {
                return false
            }
            return Double.IsFinite(v)
        }

        private func parseLen(f StyleField, raw string, name string) StyleEntry {
            let low = raw.Trim().ToLowerInvariant()
            if low == "" { throw FormatException(name + " must not be empty.") }
            if low == "auto" {
                if f != StyleField.Width && f != StyleField.Height {
                    throw FormatException(name + " does not support auto.")
                }
                return StyleEntry{ Field: f, A: 0.0F, B: float32(int32(LengthUnit.Auto)) }
            }
            let pct = low.EndsWith("%")
            let num = pct ? low.Substring(0, low.Length - 1).Trim()
                : (low.EndsWith("px") ? low.Substring(0, low.Length - 2).Trim() : low)
            if !tryNum(num, out var p) { throw FormatException("Invalid " + name + " value: " + raw) }
            let margin = f == StyleField.Margin || f == StyleField.MarginLeft || f == StyleField.MarginTop
                || f == StyleField.MarginRight || f == StyleField.MarginBottom
            if p < 0.0 && !margin { throw ArgumentOutOfRangeException(name) }
            let packed = float32(p)
            if !Single.IsFinite(packed) { throw FormatException("Invalid " + name + " value: " + raw) }
            if pct && p > 1000000.0 { throw ArgumentOutOfRangeException(name) }
            return StyleEntry{ Field: f, A: packed, B: float32(int32(pct ? LengthUnit.Percent : LengthUnit.Px)) }
        }

        private func parseCol(f StyleField, raw string, name string) StyleEntry {
            let v = raw.Trim()
            if Color.TryParse(v, out var c) {
                return StyleEntry{ Field: f, A: c.R01, B: c.G01, C: c.B01, D: c.A01 }
            }
            let parts = v.Split(',', StringSplitOptions.RemoveEmptyEntries)
            if parts.Length == 3 || parts.Length == 4 {
                let ch = [4]float32
                var ok = true
                for i in 0 ... parts.Length {
                    if !tryNum(parts[i].Trim(), out var d) || d < 0.0 || d > 1.0 {
                        ok = false
                        break
                    }
                    ch[i] = float32(d)
                }
                if ok {
                    let p = Color.FromNormalized(ch[0], ch[1], ch[2], parts.Length == 3 ? 1.0F : ch[3])
                    return StyleEntry{ Field: f, A: p.R01, B: p.G01, C: p.B01, D: p.A01 }
                }
            }
            throw FormatException("Invalid " + name + " value: " + raw)
        }

        private func parseScl(f StyleField, raw string, name string) StyleEntry {
            if !tryNum(raw.Trim(), out var v) || v < 0.0 || v > 1.0 {
                throw FormatException("Invalid " + name + " value: " + raw)
            }
            return StyleEntry{ Field: f, A: float32(v) }
        }
    }
}

internal func applyDebugOverrides(resolver Resolver, n Node) StyleMask {
    guard let store = resolver.DebugOverrides, let s = store.State(n) else { return StyleMask{} }
    var mask = StyleMask{}
    for p in s {
        let f = p.Key
        if !styleFieldApplies(n, f) { continue }
        mask = styleMaskWith(mask, f)
        resolver.FinishDebugTransition(n, f)
        if writeDirectWithInvalidation(n, p.Value.Current, nil) { resolver.RecordDebugResolvedChange(f) }
        if inheritable(f) { resolver.PropagateDebugInheritance(n, f) }
    }
    return mask
}

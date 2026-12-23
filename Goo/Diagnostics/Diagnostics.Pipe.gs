package Goo

import System
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.IO.Pipes
import System.Net.Sockets
import System.Runtime.InteropServices
import System.Text
import System.Text.Json
import System.Threading

internal class DiagnosticPipeCompletion {
    internal let Done ManualResetEventSlim = ManualResetEventSlim(false)
    internal var Result string = "{}"
    internal var Error string?
    internal var ErrorCode string = "command"
    private var state int32
    private var references int32 = 2

    internal func Begin() bool -> Interlocked.CompareExchange(&state, 1, 0) == 0
    internal func CancelQueued() { Interlocked.CompareExchange(&state, 3, 0) }
    internal func Release() { if Interlocked.Decrement(&references) == 0 { Done.Dispose() } }
}

internal class DiagnosticPipeClient {
    internal let Stream Stream
    internal let Capture DiagnosticCaptureTracker = DiagnosticCaptureTracker()
    internal var Worker Thread?
    internal let RecorderGate object = Object()
    internal var Recorder FrameRecorder?
    internal var TraceOwner Guid
    internal prop IsClosed bool { get -> Volatile.Read(&closed) != 0 }
    private var closed int32

    internal init(stream Stream) { Stream = stream }

    internal func Close() {
        if Interlocked.Exchange(&closed, 1) != 0 { return }
        lock RecorderGate {
            Recorder?.Stop(true)
            Recorder = nil
        }
        Stream.Dispose()
    }
}

@StructLayout(LayoutKind.Sequential)
internal data struct LinuxPeerCred(Pid int32 = 0, Uid uint32 = 0u, Gid uint32 = 0u) { }

internal class DiagnosticPipeHost : IDisposable {
    private const MaxClients int32 = 8
    private let inv CultureInfo = CultureInfo.InvariantCulture
    private let session DevToolsSession
    private let endpoint DiagnosticEndpoint
    private let stopped ManualResetEventSlim = ManualResetEventSlim(false)
    private let gate object = Object()
    private let clients List[DiagnosticPipeClient] = List[DiagnosticPipeClient]()
    private var listener NamedPipeServerStream?
    private var unixListener Socket?
    private var worker Thread?
    private var disposed bool
    private var queued int32

    shared {
        private const SolSocket int32 = 1
        private const SoPeerCred int32 = 17
        private const AndroidShellUid uint32 = 2000u

        @DllImport("libc.so", EntryPoint: "getsockopt", SetLastError: true)
        private func androidGetsockopt(
            fd int32, level int32, optname int32, out cred LinuxPeerCred, ref len int32
        ) int32;

        @DllImport("libc.so", EntryPoint: "geteuid")
        private func androidGeteuid() uint32;

        @DllImport("libc.so.6", EntryPoint: "getsockopt", SetLastError: true)
        private func linuxGetsockopt(
            fd int32, level int32, optname int32, out cred LinuxPeerCred, ref len int32
        ) int32;

        @DllImport("libc.so.6", EntryPoint: "geteuid")
        private func linuxGeteuid() uint32;

        internal func IsAllowedAbstractPeer(accepted Socket) bool {
            if !OperatingSystem.IsAndroid() && !OperatingSystem.IsLinux() { return false }
            let handle = accepted.SafeHandle
            var added = false
            try {
                handle.DangerousAddRef(ref added)
                if !added { return false }
                let fd = int32(handle.DangerousGetHandle())
                var cred LinuxPeerCred
                var len = 12
                let ok = OperatingSystem.IsAndroid()
                    ? androidGetsockopt(fd, SolSocket, SoPeerCred, out cred, ref len) == 0
                    : linuxGetsockopt(fd, SolSocket, SoPeerCred, out cred, ref len) == 0
                if !ok || len < 12 { return false }
                let selfUid = OperatingSystem.IsAndroid() ? androidGeteuid() : linuxGeteuid()
                if cred.Uid == selfUid || cred.Uid == 0u { return true }
                return OperatingSystem.IsAndroid() && cred.Uid == AndroidShellUid
            } catch (_ Exception) {
                return false
            } finally {
                if added { handle.DangerousRelease() }
            }
        }

        private let profilerStaticMeta string =
            "\"categories\":[\"frames\",\"cpu\",\"queue\",\"gpu\",\"memory\",\"resources\"],"
            + "\"samplingIntervals\":{\"managedMs\":100,\"processMs\":500,\"driverMs\":500},"
            + "\"gpuTiming\":\"per-submission-elapsed\",\"baseline\":[],"
            + "\"phaseSemantics\":{\"Paint\":\"entire target.Render\",\"Diff\":\"derived, not a duration\","
            + "\"Frame\":\"pump work excluding native wait\","
            + "\"allocatedBytes\":\"current-thread traffic, nested totals overlap\","
            + "\"gcPauseTicks\":\"process-wide pause delta in 100ns units, frames >= 2ms marked\","
            + "\"gcExclusive\":\"elapsed minus bounded process pause, nested scopes overlap\","
            + "\"CapWait\":\"native event wait while a capped window awaits its next frame\","
            + "\"allocationSamples\":\"opt-in 2-60s GCAllocationTick_V4 samples, at most 500 types\"},"
            + "\"frameResults\":{\"-1\":\"failed\",\"0\":\"skipped\",\"1\":\"rendered\",\"2\":\"deferred\"}"
    }

    internal init(owner DevToolsSession, value DiagnosticEndpoint) {
        session = owner
        endpoint = value
        let isAbstract = endpoint.Transport.Equals("unix-abstract", StringComparison.OrdinalIgnoreCase)
        if isAbstract {
            if Encoding.UTF8.GetByteCount(endpoint.PipeName) + 1 >= 108 { return }
        } else if !OperatingSystem.IsWindows()
            && Encoding.UTF8.GetByteCount(endpoint.PipeName) >= (OperatingSystem.IsMacOS() ? 104 : 108) {
            return
        }
        try {
            let t = Thread(() -> { if isAbstract { runUnixAbstract() } else { run() } })
            t.IsBackground = true
            worker = t
            t.Start()
        } catch (_ Exception) { worker = nil }
    }

    public func Dispose() {
        var pending []DiagnosticPipeClient
        var acceptor Thread?
        lock gate {
            if disposed { return }
            disposed = true
            acceptor = worker
            listener?.Dispose()
            listener = nil
            unixListener?.Dispose()
            unixListener = nil
            pending = clients.ToArray()
        }
        stopped.Set()
        for c in pending { c.Close() }
        var joined = acceptor != nil ? acceptor.Join(250) : true
        let dl = Environment.TickCount64 + 750
        for c in pending {
            if let t = c.Worker {
                let rem = dl - Environment.TickCount64
                joined = rem > 0 && t.Join(int32(rem)) && joined
            }
        }
        if joined { stopped.Dispose() }
    }

    private func newPipe() NamedPipeServerStream ->
        NamedPipeServerStream(endpoint.PipeName, PipeDirection.InOut, MaxClients + 2,
            PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly)

    private func run() {
        while !stopped.IsSet {
            var cur NamedPipeServerStream?
            try {
                var created NamedPipeServerStream
                lock gate {
                    if disposed { return }
                    created = listener ?? newPipe()
                    listener = created
                }
                cur = created
                created.WaitForConnection()
                lock gate { listener = !disposed ? newPipe() : nil }
                if !stopped.IsSet && admitClient(created) { cur = nil }
            } catch (_ Exception) { if !stopped.IsSet { stopped.Wait(100) } }
            finally {
                lock gate { if cur != nil && Object.ReferenceEquals(cur, listener) { listener = nil } }
                cur?.Dispose()
            }
        }
    }

    private func runUnixAbstract() {
        var sock Socket?
        try {
            let created = Socket(AddressFamily.Unix, SocketType.Stream, ProtocolType.Unspecified)
            created.Bind(UnixDomainSocketEndPoint("\0" + endpoint.PipeName))
            created.Listen(MaxClients)
            lock gate {
                if disposed {
                    created.Dispose()
                    return
                }
                unixListener = created
            }
            sock = created
            while !stopped.IsSet {
                let accepted = created.Accept()
                if stopped.IsSet || !IsAllowedAbstractPeer(accepted) {
                    accepted.Dispose()
                    continue
                }
                let stream = NetworkStream(accepted, ownsSocket: true)
                if stopped.IsSet || !admitClient(stream) { stream.Dispose() }
            }
        } catch (_ Exception) { }
        finally {
            lock gate { if sock != nil && Object.ReferenceEquals(sock, unixListener) { unixListener = nil } }
            sock?.Dispose()
        }
    }

    private func admitClient(stream Stream) bool {
        let client = DiagnosticPipeClient(stream)
        lock gate {
            if disposed || clients.Count >= MaxClients {
                client.Close()
                return false
            }
            clients.Add(client)
        }
        try {
            let t = Thread(() -> { serve(client) })
            t.IsBackground = true
            lock gate {
                if disposed { throw ObjectDisposedException("DiagnosticPipeHost") }
                t.Start()
                client.Worker = t
                return true
            }
        } catch (_ Exception) {
            lock gate { clients.Remove(client) }
            client.Close()
            return true
        }
    }

    private func serve(client DiagnosticPipeClient) {
        let utf8 = UTF8Encoding(false)
        try {
            using let r = StreamReader(client.Stream, utf8, false, 16 * 1024, true)
            using let w = StreamWriter(client.Stream, utf8, 16 * 1024, true)
            w.AutoFlush = true
            w.NewLine = "\n"
            w.WriteLine(hello())
            while !stopped.IsSet {
                guard let line = readRequest(r) else { return }
                let res = dispatch(client, line)
                if res != "" { w.WriteLine(res) }
            }
        } catch (e Exception) {
            if e is not InvalidDataException && e is not IOException
                && e is not ObjectDisposedException && e is not OperationCanceledException { rethrow }
        } finally {
            lock gate { clients.Remove(client) }
            client.Close()
        }
    }

    private func readRequest(reader StreamReader) string? {
        let sb = StringBuilder()
        while true {
            let next = reader.Read()
            if next < 0 { return sb.Length == 0 ? nil : sb.ToString() }
            if next == 10 { return sb.ToString() }
            if sb.Length >= 65536 { throw InvalidDataException("DevTools requests limited to 65536 chars.") }
            sb.Append(char(next))
        }
    }

    private func dispatch(client DiagnosticPipeClient, line string) string {
        try {
            using let doc = JsonDocument.Parse(line)
            let root = doc.RootElement
            let kind = DiagnosticJson.Text(root, "type")
            if kind == "hello" { return "" }
            if kind != "request" { return errorResp("", "protocol", "Expected a request message.") }
            let id = DiagnosticJson.Text(root, "id")
            if id == "" { return errorResp("", "protocol", "Request id is required.") }
            let c1 = DiagnosticJson.Text(root, "command")
            let cmd = c1 != "" ? c1 : DiagnosticJson.Text(root, "method")
            if cmd == "" { return errorResp(id, "protocol", "Request command is required.") }
            let payload = root.TryGetProperty("payload", out var body) ? body : root
            if cmd == "profiler.read" {
                if payload.ValueKind != JsonValueKind.Object {
                    return errorResp(id, "invalid-input", "Profiler read payload must be an object.")
                }
                try { return okResp(id, readProfile(client, payload)) }
                catch (e ArgumentException) { return errorResp(id, "invalid-input", e.Message) }
            }
            return dispatchOnUi(client, id, cmd, payload)
        } catch (e JsonException) { return errorResp("", "invalid-json", e.Message) }
        catch (e Exception) { return errorResp("", "protocol", e.Message) }
    }

    private func dispatchOnUi(client DiagnosticPipeClient, id string, cmd string, payload JsonElement) string {
        if Interlocked.Increment(&queued) > 32 {
            Interlocked.Decrement(&queued)
            return errorResp(id, "busy", "The Goo UI request queue is full.")
        }
        let comp = DiagnosticPipeCompletion()
        let owned = payload.Clone()
        try {
            session.Post(() -> {
                try {
                    if !comp.Begin() { return }
                    try { comp.Result = execute(client, cmd, owned) }
                    catch (e Exception) {
                        comp.Error = e.Message
                        comp.ErrorCode = errorCode(e)
                    }
                    comp.Done.Set()
                } finally {
                    Interlocked.Decrement(&queued)
                    comp.Release()
                }
            })
        } catch (e Exception) {
            Interlocked.Decrement(&queued)
            comp.Release()
            comp.Release()
            return errorResp(id, "closed", e.Message)
        }
        try {
            let dl = Environment.TickCount64 + 5000
            while !comp.Done.Wait(50) {
                if stopped.IsSet || Environment.TickCount64 >= dl {
                    comp.CancelQueued()
                    return errorResp(id, stopped.IsSet ? "closed" : "timeout",
                        "Request did not complete; queued work was cancelled.")
                }
            }
            return if let err = comp.Error { errorResp(id, comp.ErrorCode, err) } else { okResp(id, comp.Result) }
        } finally { comp.Release() }
    }

    private func errorCode(e Exception) string ->
        e is UnauthorizedAccessException ? "input-disabled"
        : (e is DiagnosticInputException de ? de.Code
        : (e is KeyNotFoundException ? "stale-target"
        : (e is ObjectDisposedException ? "closed"
        : (e is ArgumentException ? "invalid-input" : "command"))))

    private func execute(client DiagnosticPipeClient, cmd string, payload JsonElement) string {
        if client.IsClosed { throw ObjectDisposedException("DiagnosticPipeClient") }
        switch cmd {
            case "profiler.start" { return startProfile(client, payload) }
            case "profiler.stop" { return stopProfile(client, payload) }
            case "input" { return session.InputPayload(payload) }
            case "snapshot", "tree.snapshot" { return snapshotPayload(session.CaptureSnapshot(true)) }
            case "capture" {
                FrameRecorder.Current?.Instant(VulkanDiagnosticEventIds.Readback,
                    VulkanDiagnosticCategories.Runtime, FrameTraceContext{ WindowId: endpoint.WindowId },
                    source: "capture.command")
                return session.CapturePayload(client.Capture)
            }
        }
        session.RequireNoInputGesture()
        switch cmd {
            case "inspect.enter", "inspect.start" {
                session.EnterInspectMode()
                return inspectResp("inspect.enter", "inspecting", session.IsInspecting)
            }
            case "inspect.exit", "inspect.stop" {
                session.ExitInspectMode()
                return inspectResp("inspect.exit", "inspecting", session.IsInspecting)
            }
            case "inspect.clear", "clear" {
                session.ClearSelection()
                return inspectResp("inspect.clear", "inspecting", session.IsInspecting)
            }
            case "inspect.select", "select" { return selectCmd(payload) }
            case "override", "property.override" { return session.OverridePayload(payload) }
            case "reset", "property.reset" { return session.ResetPayload(payload) }
            case _ { throw InvalidOperationException("Unsupported Goo DevTools command: " + cmd) }
        }
    }

    private func selectCmd(payload JsonElement) string {
        let hasT = payload.TryGetProperty("target", out var tv)
        let hasN = payload.TryGetProperty("nodeId", out var nv)
        if hasT && hasN { throw ArgumentException("Use target or nodeId, not both.") }
        let sel = if hasT { session.SelectTarget(DiagnosticJson.ParseTarget(tv)) }
            else if hasN { session.SelectNode(readI64(nv, "nodeId")) }
            else {
                let pt = payload.TryGetProperty("point", out var n) ? n : payload
                session.SelectAt(readF64(pt, "x"), readF64(pt, "y"))
            }
        return inspectResp("inspect.select", "selected", sel)
    }

    private func hello() string {
        let caps = List[string]([]string{
            "tree.snapshot", "tree.resolved-semantics", "target.handles",
            "inspect.enter", "inspect.exit", "inspect.select", "inspect.clear",
            "capture.rgba8", "runtime-overrides", "runtime-overrides.describe", "profiler.trace.v1",
        })
        if session.AllowsInput {
            caps.Add("input")
            caps.Add("input.gesture-lease")
        }
        return DiagnosticJson.Obj([]object?{
            "type", "hello", "protocol", endpoint.Protocol, "version", endpoint.Version,
            "pid", endpoint.ProcessId, "process", endpoint.ProcessName,
            "windowId", endpoint.WindowId, "title", session.WindowTitle, "sessionId", endpoint.SessionId,
            "capabilities", caps.ToArray(),
            "runtimeOverrideProperties", CoreSubDiagRaw(DiagnosticOverrideStore.PropertiesPayload()),
        })
    }

    private func okResp(id string, payload string) string -> DiagnosticJson.Obj([]object?{
        "type", "response", "id", id, "ok", true, "payload", CoreSubDiagRaw(payload) })

    private func errorResp(id string, code string, msg string) string -> DiagnosticJson.Obj([]object?{
        "type", "response", "id", id, "ok", false,
        "error", CoreSubDiagRaw(DiagnosticJson.Obj([]object?{ "code", code, "message", msg })) })

    private func inspectResp(cmd string, flag string, val bool) string -> DiagnosticJson.Obj([]object?{
        "command", cmd, flag, val, "selectedId", session.SelectedNodeId })

    private func writeNodes(w Utf8JsonWriter, name string, items IReadOnlyList[DiagnosticNodeSnapshot]) {
        w.WriteStartArray(name)
        for item in items { w.WriteRawValue(item.WireJson) }
        w.WriteEndArray()
    }

    private func snapshotPayload(v DiagnosticSnapshot) string -> DiagnosticJson.Write((w Utf8JsonWriter) -> {
        let tid = DiagnosticJson.Obj([]object?{
            "pid", endpoint.ProcessId, "windowId", endpoint.WindowId, "sessionId", endpoint.SessionId })
        w.WriteStartObject()
        DiagnosticJson.WriteFields(w, []object?{
            "command", "snapshot", "sequence", v.Sequence, "full", v.IsFull, "hasChanges", v.HasChanges,
            "windowId", v.WindowId, "title", session.WindowTitle, "dimensions", session.WindowDimensions,
            "scale", session.WindowScale, "targetIdentity", CoreSubDiagRaw(tid),
            "rootId", v.RootId, "hoveredId", v.HoveredId, "selectedId", v.SelectedId,
        })
        writeNodes(w, "added", v.Added)
        writeNodes(w, "updated", v.Updated)
        w.WriteStartArray("removed")
        for id in v.Removed { w.WriteNumberValue(id) }
        w.WriteEndArray()
        w.WriteEndObject()
    })

    private func readF64(root JsonElement, name string) float64 ->
        root.TryGetProperty(name, out var v) && v.TryGetDouble(out var d) ? d : 0.0

    private func readI64(root JsonElement, name string) int64 ->
        DiagnosticJson.TryInt64(root, out var n) ? n
        : (root.TryGetProperty(name, out var v) && DiagnosticJson.TryInt64(v, out var m) ? m : 0)

    private func profileInt(payload JsonElement, name string, fallback int64) int64 {
        if !payload.TryGetProperty(name, out var v) { return fallback }
        if DiagnosticJson.TryInt64(v, out var n, false) { return n }
        throw ArgumentException(name + " must be a nonnegative integer.")
    }

    private func startProfile(client DiagnosticPipeClient, payload JsonElement) string {
        let req = profileInt(payload, "bufferBytes", int64(FrameRecorder.DefaultBufferBytes))
        let bufBytes = int32(Math.Clamp(req, 65536L, int64(FrameRecorder.DefaultBufferBytes)))
        let allocSecs = profileInt(payload, "allocationSeconds", 0L)
        lock client.RecorderGate {
            if client.IsClosed { throw ObjectDisposedException("DiagnosticPipeClient") }
            if client.TraceOwner == Guid.Empty { client.TraceOwner = Guid.NewGuid() }
            if let prev = client.Recorder
                && prev.Owns(client.TraceOwner) && Object.ReferenceEquals(FrameRecorder.Current, prev) {
                return "{\"command\":\"profiler.start\",\"state\":\"Busy\"}"
            }
            guard let cur = FrameRecorder.Start(client.TraceOwner, bufBytes) else {
                return "{\"command\":\"profiler.start\",\"state\":\"Busy\"}"
            }
            client.Recorder = cur
            if allocSecs > 0L { cur.CaptureAllocations(int32(Math.Clamp(allocSecs, 2L, 60L))) }
            session.SampleProfile(cur)
            var dev = session.ProfileMetadata()
            dev.Ticks = Stopwatch.GetTimestamp() - cur.Origin
            cur.Publish(dev)
            Window.ProfileWindows(cur, endpoint.WindowId)
            let phases = [int32(FrameProfileStage.Count)]string
            for i in 0 ... phases.Length { phases[i] = FrameProfileStage(i).ToString() }
            let devJson = "[" + DiagnosticJson.Obj([]object?{
                "id", tid(dev.Context.DeviceId), "generation", tid(dev.Context.DeviceGeneration),
                "name", trunc(dev.Name, 128), "source", trunc(dev.Source, 64), "validity", trunc(dev.Validity, 32),
            }) + "]"
            let prefix = DiagnosticJson.Obj([]object?{
                "command", "profiler.start", "state", "Recording", "traceId", cur.TraceId,
                "schemaVersion", 1, "pid", endpoint.ProcessId, "sessionId", endpoint.SessionId,
                "windowId", endpoint.WindowId, "originTicks", cur.Origin.ToString(inv),
                "frequency", Stopwatch.Frequency.ToString(inv), "startedUtc", cur.StartedUtc,
                "bufferBytes", cur.BufferBytes, "maxBatchBytes", FrameRecorder.MaxBatchBytes,
                "devices", CoreSubDiagRaw(devJson), "phaseNames", phases,
                "ownerKinds", Enum.GetNames[VulkanMemoryOwnerKind](),
                "resourceKinds", Enum.GetNames[FrameResourceKind](),
            })
            return prefix.Substring(0, prefix.Length - 1) + "," + profilerStaticMeta + "}"
        }
    }

    private func requireProfile(client DiagnosticPipeClient, payload JsonElement) FrameRecorder {
        guard let cur = client.Recorder else { throw ArgumentException("No trace belongs to this client.") }
        if DiagnosticJson.Text(payload, "traceId") != cur.TraceId || !cur.Owns(client.TraceOwner) {
            throw ArgumentException("traceId does not belong to this client.")
        }
        return cur
    }

    private func stopProfile(client DiagnosticPipeClient, payload JsonElement) string {
        let cur = requireProfile(client, payload)
        if Object.ReferenceEquals(FrameRecorder.Current, cur) { session.SampleProfile(cur, force: true) }
        cur.Stop(false)
        return DiagnosticJson.Obj([]object?{
            "command", "profiler.stop", "traceId", cur.TraceId,
            "state", "Stopping", "partial", false, "more", true })
    }

    private func readProfile(client DiagnosticPipeClient, payload JsonElement) string {
        let cur = requireProfile(client, payload)
        let afterSeq = profileInt(payload, "afterSeq", 0L)
        let maxBytes = int32(Math.Clamp(profileInt(payload, "maxBytes", int64(FrameRecorder.MaxBatchBytes)),
            8192L, int64(FrameRecorder.MaxBatchBytes)))
        let values = cur.Read(afterSeq, (maxBytes - 2048) / FrameRecorder.WireRecordBudgetBytes,
            out var nextSeq, out var more, out var state, out var dropped)
        let firstSeq = values.Length == 0 ? nextSeq : values[0].Seq
        return DiagnosticJson.Write((w Utf8JsonWriter) -> {
            w.WriteStartObject()
            DiagnosticJson.WriteFields(w, []object?{
                "command", "profiler.read", "traceId", cur.TraceId,
                "firstSeq", firstSeq.ToString(inv), "nextSeq", nextSeq.ToString(inv),
                "more", more, "state", state == "Partial" ? "Complete" : state,
                "partial", state == "Partial", "dropped", dropped, "pollDelayMs", more ? 0 : 100,
            })
            w.WriteStartArray("records")
            for i in 0 ... values.Length { writeTraceRecord(w, values[i]) }
            w.WriteEndArray()
            w.WriteEndObject()
        })
    }

    private func trunc(v string?, maxLen int32) string? ->
        v != nil ? (v.Length > maxLen ? v.Substring(0, maxLen) : v) : nil

    private func tid(v uint64) string? -> v == 0uL ? nil : v.ToString(inv)

    private func writeTraceRecord(w Utf8JsonWriter, r FrameTraceRecord) {
        let c = r.Context
        w.WriteStartObject()
        DiagnosticJson.WriteFields(w, []object?{
            "seq", r.Seq.ToString(inv), "kind", r.Kind.ToString().ToLowerInvariant(),
            "ticks", r.Ticks.ToString(inv),
            "endTicks", r.Kind == FrameTraceKind.Duration ? r.EndTicks.ToString(inv) : nil,
            "threadId", r.ThreadId, "windowId", trunc(c.WindowId, 64),
            "pumpId", tid(c.PumpId), "frameId", tid(c.FrameId), "submissionId", tid(c.SubmissionId),
            "sceneVersion", tid(c.SceneVersion), "generation", tid(c.Generation), "imageIndex", c.ImageIndex,
            "eventId", r.EventId.ToString(inv), "deviceId", tid(c.DeviceId),
            "deviceGeneration", tid(c.DeviceGeneration), "category", r.Category.ToString(inv),
            "resourceId", tid(r.ResourceId), "parentId", tid(r.ParentId),
            "resourceGeneration", tid(r.ResourceGeneration), "resourceKind", r.ResourceKind,
            "ownerKind", r.OwnerKind, "result", r.Result, "allocatedBytes", r.AllocatedBytes,
            "gcPauseTicks", r.GcPauseTicks, "value0", r.Value0, "value1", r.Value1,
            "gpuElapsedNs", r.GpuElapsedNs, "payloadBytes", r.PayloadBytes,
            "requirementBytes", r.RequirementBytes, "placementBytes", r.PlacementBytes,
            "blockBytes", r.BlockBytes, "x", r.X, "y", r.Y, "width", r.Width, "height", r.Height,
            "memoryType", r.MemoryType, "heapIndex", r.HeapIndex, "heapFlags", r.HeapFlags,
            "dedicated", r.Dedicated, "sampleTicks", r.SampleTicks, "gcIndex", r.GcIndex,
            "source", trunc(r.Source, 64), "validity", trunc(r.Validity, 32),
            "unit", trunc(r.Unit, 16), "name", trunc(r.Name, 128),
        })
        w.WriteEndObject()
    }
}

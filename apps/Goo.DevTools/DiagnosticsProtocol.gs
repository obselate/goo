package GooDevTools

import Goo
import System
import System.Collections.Generic
import System.Text.Json

enum DiagnosticConnectionState {
    Disconnected;
    Connecting;
    Connected;
    Reconnecting;
    Faulted
}

enum DiagnosticMessageKind {
    Unknown;
    Hello;
    Snapshot;
    TreeDelta;
    Selection;
    Hover;
    PropertyOverride;
    InputTrace;
    Log;
    Screenshot;
    WindowAdded;
    WindowRemoved;
    HotReload;
    Error;
}

data struct DiagnosticProtocolVersion(Major int32, Minor int32) { }

data struct DiagnosticCapabilities {
    var TreeSnapshots bool
    var TreeDeltas bool
    var Properties bool
    var Layout bool
    var Events bool
    var Logs bool
    var RuntimeOverrides bool
    var Screenshots bool
    var InputTrace bool
    var Accessibility bool
    var SourceNavigation bool
    var HotReload bool
    var ProfilerTrace bool
}

data struct DiagnosticEndpoint {
    var ProcessId int32
    var ProcessName string
    var PipeName string
    var Protocol DiagnosticProtocolVersion
    var Transport string
    var DescriptorPath string
    var ApplicationName string
    var WindowTitle string
    var StartedAt string
}

class DiagnosticMessage {
    var Protocol DiagnosticProtocolVersion
    var Kind DiagnosticMessageKind
    var Sequence int64
    var SessionId string
    var WindowId string
    var Payload string
    var Raw string = ""
    var TypeName string = ""
    var RequestId string = ""
    var Command string = ""
    var CapabilitiesText string = ""
    var OverridePropertiesText string = ""
    var IsResponse bool
    var Succeeded bool = true
    var ErrorText string
    var DelayMs int32
    var ProfilerState string = ""
    var More bool

    init(
        protocolVersion DiagnosticProtocolVersion,
        kind DiagnosticMessageKind,
        sequenceNumber int64,
        sessionId string,
        windowId string,
        payload string
    ) {
        Protocol = protocolVersion
        Kind = kind
        Sequence = sequenceNumber
        SessionId = sessionId
        WindowId = windowId
        Payload = payload
        ErrorText = kind == DiagnosticMessageKind.Error ? payload : ""
    }
}

interface DiagnosticTransport {
    prop State DiagnosticConnectionState {
        get;
    }
    prop Endpoint DiagnosticEndpoint {
        get;
    }
    prop Capabilities DiagnosticCapabilities {
        get;
    }
    prop IsSample bool {
        get;
    }
    func Connect() bool;

    func Disconnect();

    func Poll() List[DiagnosticMessage];

    func Send(message DiagnosticMessage) bool;

    func SetWake(callback Action?);
}

class SampleDiagnosticTransport : DiagnosticTransport {
    private let endpoint DiagnosticEndpoint = DiagnosticEndpoint{
        ProcessId: 42160,
        ProcessName: "Goo.SampleApp",
        PipeName: "goo-diagnostics-42160",
        Protocol: DiagnosticProtocolVersion(1, 0),
        Transport: "sample",
        DescriptorPath: "",
        ApplicationName: "Goo Sample App",
        WindowTitle: "Main Window",
        StartedAt: "",
    }
    private let capabilities DiagnosticCapabilities = DiagnosticCapabilities{
        TreeSnapshots: true,
        TreeDeltas: true,
        Properties: true,
        Layout: true,
        Events: true,
        Logs: true,
        RuntimeOverrides: true,
        Screenshots: true,
        InputTrace: true,
        Accessibility: true,
        SourceNavigation: true,
        HotReload: true,
    }
    private let pending List[DiagnosticMessage] = List[DiagnosticMessage]()
    private var sequenceNumber int64
    private var wake Action?

    prop State DiagnosticConnectionState {
        get;
        private set
    }
    prop Endpoint DiagnosticEndpoint {
        get -> endpoint
    }
    prop Capabilities DiagnosticCapabilities {
        get -> capabilities
    }
    prop IsSample bool {
        get -> true
    }

    func Connect() bool {
        State = DiagnosticConnectionState.Connected
        enqueue(
            DiagnosticMessageKind.Hello,
            "sample-session",
            "main-window",
            "{\"agent\":\"Goo.SampleApp\",\"mode\":\"sample\"}"
        )
        enqueue(DiagnosticMessageKind.Snapshot, "sample-session", "main-window", "{\"nodes\":12,\"windows\":2}")
        wake?.Invoke()
        return true
    }

    func Disconnect() {
        State = DiagnosticConnectionState.Disconnected
        pending.Clear()
        wake?.Invoke()
    }

    func Poll() List[DiagnosticMessage] {
        let res = List[DiagnosticMessage](pending)
        pending.Clear()
        return res
    }

    func Send(message DiagnosticMessage) bool {
        if State != DiagnosticConnectionState.Connected {
            return false
        }
        enqueue(DiagnosticMessageKind.Selection, message.SessionId, message.WindowId, message.Payload)
        wake?.Invoke()
        return true
    }

    func SetWake(callback Action?) {
        wake = callback
    }

    private func enqueue(kind DiagnosticMessageKind, sid string, wid string, payload string) {
        sequenceNumber++
        pending.Add(DiagnosticMessage(endpoint.Protocol, kind, sequenceNumber, sid, wid, payload))
    }
}

class DiagnosticTreeNode {
    var Id string
    var TypeName string
    var DisplayName string
    var CellName string
    var Key string
    var Bounds string
    var Properties string
    var Computed string
    var Layout string
    var State string
    var Events string
    var Accessibility string
    var Changes string
    var Visible bool = true
    var Clipped bool
    var Actionable bool
    var ActionStatus string = ""
    var ActionPoint string = ""
    var TextValue string = ""
    var TextLength int32
    var Caret int32?
    var SelectionLength int32?
    var LayerReasons string = ""
    let Children List[DiagnosticTreeNode] = List[DiagnosticTreeNode]()

    init(
        id string,
        typeName string,
        displayName string,
        cellName string,
        key string,
        bounds string,
        properties string,
        computed string,
        layout string,
        state string,
        events string,
        accessibility string,
        changes string
    ) {
        Id = id
        TypeName = typeName
        DisplayName = displayName
        CellName = cellName
        Key = key
        Bounds = bounds
        Properties = properties
        Computed = computed
        Layout = layout
        State = state
        Events = events
        Accessibility = accessibility
        Changes = changes
    }
}

data struct DiagnosticTreeRow(Node DiagnosticTreeNode, Depth int32) { }

data struct DiagnosticLogEntry(Id string, Timestamp string, Level string, Source string, Message string) { }

data struct DiagnosticScreenshot(
    Id string,
    WindowName string,
    CapturedAt string,
    Dimensions string,
    Bytes string,
    Image ImageSource? = nil
) { }

class DiagnosticWindow {
    var Id string
    var Title string
    var Dimensions string
    var Scale string
    var Root DiagnosticTreeNode

    init(id string, title string, dimensions string, scale string, root DiagnosticTreeNode) {
        Id = id
        Title = title
        Dimensions = dimensions
        Scale = scale
        Root = root
    }
}

class DiagnosticSession {
    private let transport DiagnosticTransport
    private let windows List[DiagnosticWindow] = List[DiagnosticWindow]()
    private let logs List[DiagnosticLogEntry] = List[DiagnosticLogEntry]()
    private let screenshots List[DiagnosticScreenshot] = List[DiagnosticScreenshot]()
    private var screenshotSequence int32
    private var logSequence int64
    private var pendingOvNode string = ""
    private var pendingOvProp string = ""
    private var pendingOvVal string = ""
    private let activeOverrides Dictionary[string, Dictionary[string, string]] =
    Dictionary[string, Dictionary[string, string]]()
    internal var Profiler ProfilerTrace?
    private var profilerReadPending bool
    private var profilerStopSent bool
    private var profilerCommands Dictionary[string, string]?

    prop State DiagnosticConnectionState {
        get;
        private set
    }
    prop Endpoint DiagnosticEndpoint {
        get -> transport.Endpoint
    }
    prop Capabilities DiagnosticCapabilities {
        get -> transport.Capabilities
    }
    prop Query string {
        get;
        private set
    }
    prop Inspecting bool {
        get;
        private set
    }
    prop SelectedWindowId string {
        get;
        private set
    }
    prop SelectedNodeId string {
        get;
        private set
    }
    prop HoveredNodeId string {
        get;
        private set
    }
    prop OverrideText string {
        get;
        private set
    }
    prop SelectedOverrideProperty string {
        get;
        private set
    }
    prop OverrideProperties[]string {
        get;
        private set
    }
    prop Sequence int64 {
        get;
        private set
    }
    prop IsSample bool {
        get -> transport.IsSample
    }
    prop Windows IReadOnlyList[DiagnosticWindow] {
        get -> windows
    }
    prop Logs IReadOnlyList[DiagnosticLogEntry] {
        get -> logs
    }
    prop Screenshots IReadOnlyList[DiagnosticScreenshot] {
        get -> screenshots
    }
    prop ActiveOverrideCount int32 {
        get {
            var count int32
            for pair in activeOverrides {
                count += pair.Value.Count
            }
            return count
        }
    }

    convenience init() {
        init(SampleDiagnosticTransport{}, true)
        SelectedWindowId = "main-window"
        SelectedNodeId = "root"
    }

    init(selectedTransport DiagnosticTransport, seedSample bool) {
        transport = selectedTransport
        Query = ""
        SelectedWindowId = ""
        SelectedNodeId = ""
        HoveredNodeId = ""
        OverrideText = ""
        SelectedOverrideProperty = "BackgroundColor"
        OverrideProperties =
        "BackgroundColor Color Opacity Width Height Padding Margin Gap BorderRadius FontSize".Split(' ')
        if seedSample {
            seedWindows()
            for row in[]string{
                "04:17:51|info|watch|dotnet watch is waiting for a target",
                "04:17:54|debug|reconcile|Mounted root Cell WorkspaceCell",
                "04:17:55|debug|layout|Layout settled in 0.42 ms",
                "04:17:58|info|accessibility|Published 12 semantic nodes",
            } {
                let p = row.Split('|')
                AppendLog(p[0], p[1], p[2], p[3])
            }
            screenshots.Add(
                DiagnosticScreenshot("capture-0", "Main Window", "04:17:59", "1280 × 800 @ 1.0x", "baseline")
            )
        } else {
            seedDisconnectedWindow()
        }
    }

    private func j1(k string, v string) string -> "{\"$k\":\"${DiagnosticWire.Escape(v)}\"}"

    private func j2(k1 string, v1 string, k2 string, v2 string) string ->
    "{\"$k1\":\"${DiagnosticWire.Escape(v1)}\",\"$k2\":\"${DiagnosticWire.Escape(v2)}\"}"

    internal func Connect() bool {
        State = DiagnosticConnectionState.Connecting
        let ok = transport.Connect()
        State = transport.State
        if !ok && State == DiagnosticConnectionState.Connecting {
            State = DiagnosticConnectionState.Faulted
        }
        LogNow(
            ok ? "info" : "error",
            "transport",
            ok ? "Connecting to " + transport.Endpoint.PipeName : "Could not start the local diagnostics connection"
        )
        return ok
    }

    func Disconnect() {
        transport.Disconnect()
        State = transport.State
        Inspecting = false
        LogNow("info", "transport", "Detached from target")
    }

    func ToggleConnection() {
        if State == DiagnosticConnectionState.Connected {
            Disconnect()
        } else {
            Connect()
        }
    }

    func ToggleInspect() {
        Inspecting = !Inspecting
        let sent = SendRequest(Inspecting ? "inspect.enter" : "inspect.exit", "{}")
        LogNow(sent ? "info" : "debug", "inspector", Inspecting ? "Inspect mode enabled" : "Inspect mode paused")
    }

    func SetQuery(value string) {
        Query = value ?? ""
    }

    func SetOverrideText(value string) {
        OverrideText = value ?? ""
    }

    func SetSelectedOverrideProperty(value string) {
        if value != nil && value != "" {
            SelectedOverrideProperty = value
        }
    }

    func ClearLogs() {
        logs.Clear()
    }

    func BindWake(callback Action?) {
        transport.SetWake(callback)
    }

    internal func ClearProfiler() {
        if Profiler?.Active != true {
            Profiler = nil
        }
    }

    func SelectWindow(id string) {
        for w in windows {
            if w.Id != id {
                continue
            }
            SelectedWindowId = id
            SelectedNodeId = w.Root.Id
            if SelectedNodeId != "" {
                SendRequest("select", j1("nodeId", SelectedNodeId))
            }
            LogNow("debug", "window", "Selected " + w.Title)
            return
        }
    }

    func SelectNode(id string) {
        if FindNode(id) == nil {
            return
        }
        SetSelectedNode(id)
        SendRequest("select", j2("nodeId", id, "windowId", SelectedWindowId))
    }

    private func SetSelectedNode(id string) {
        if SelectedNodeId == id {
            return
        }
        SelectedNodeId = id
        OverrideText = SelectedNodeId != "" && activeOverrides.TryGetValue(SelectedNodeId, out var entries)
        && entries.TryGetValue(SelectedOverrideProperty, out var v) ? v : ""
    }

    func ClearSelection() {
        SelectedNodeId = ""
        HoveredNodeId = ""
        SendRequest("clear", "{}")
        LogNow("debug", "inspector", "Cleared remote selection")
    }

    func NodeOverrides(nodeId string) Dictionary[string, string]? ->
    nodeId != "" && activeOverrides.TryGetValue(nodeId, out var e) && e.Count > 0 ? e : nil

    func ApplyOverride() {
        let raw = OverrideText.Trim()
        if raw.Length == 0 {
            return
        }
        let eq = raw.IndexOf('=')
        if eq > 0 && eq < raw.Length - 1 {
            ApplyPropertyOverride(raw.Substring(0, eq).Trim(), raw.Substring(eq + 1).Trim())
        } else {
            ApplyPropertyOverride(SelectedOverrideProperty, raw)
        }
    }

    private func sendOverride(cmd string, payload string, action string) bool {
        if State != DiagnosticConnectionState.Connected {
            LogNow("error", "override", "Cannot $action an override while disconnected")
            return false
        }
        if !transport.Capabilities.RuntimeOverrides {
            LogNow("debug", "override", "Target does not advertise runtime overrides")
            return false
        }
        if !SendRequest(cmd, payload) {
            LogNow("error", "override", "${action == "apply" ? "Override" : "Reset"} request could not be sent")
            return false
        }
        return true
    }

    func ApplyPropertyOverride(property string, value string) {
        let p = property.Trim()
        let v = value.Trim()
        if p == "" || v == "" {
            return
        }
        let node = SelectedNode()
        let payload = "{\"nodeId\":\"${DiagnosticWire.Escape(node.Id)}\","
        + "\"property\":\"${DiagnosticWire.Escape(p)}\",\"value\":\"${DiagnosticWire.Escape(v)}\"}"
        if !sendOverride("override", payload, "apply") {
            return
        }
        SelectedOverrideProperty = p
        if transport.IsSample {
            RecordOverride(node.Id, p, v)
            LogNow("info", "override", "${nodeLabel(node)}: $p = $v")
        } else {
            setPendingOv(node.Id, p, v)
        }
    }

    func ResetOverride() {
        let node = SelectedNode()
        if !sendOverride("reset", j1("nodeId", node.Id), "reset") {
            return
        }
        if transport.IsSample {
            activeOverrides.Remove(node.Id)
            OverrideText = ""
            LogNow("info", "override", "Reset overrides on " + nodeLabel(node))
        } else {
            setPendingOv(node.Id, "", "")
        }
    }

    private func setPendingOv(nodeId string, propName string, propVal string) {
        pendingOvNode = nodeId
        pendingOvProp = propName
        pendingOvVal = propVal
    }

    private func RecordOverride(nodeId string, property string, value string) {
        if nodeId == "" || property == "" {
            return
        }
        if !activeOverrides.TryGetValue(nodeId, out var e) {
            e = Dictionary[string, string](StringComparer.OrdinalIgnoreCase)
            activeOverrides[nodeId] = e
        }
        e[property] = value
    }

    private func nodeLabel(n DiagnosticTreeNode) string ->
    n.Key != "" ? "#" + n.Key : (n.CellName != "" ? n.CellName : n.DisplayName)

    func CaptureScreenshot() {
        let conn = State == DiagnosticConnectionState.Connected
        if conn && !transport.Capabilities.Screenshots {
            LogNow("debug", "capture", "Capture is not advertised by the target")
            return
        }
        let win = SelectedWindow()
        if conn && !transport.IsSample {
            SendRequest("capture", j2("windowId", SelectedWindowId, "format", "png"))
            LogNow("info", "capture", "Capture requested from " + win.Title)
            return
        }
        screenshotSequence++
        screenshots.Add(
            DiagnosticScreenshot(
                "capture-$screenshotSequence",
                win.Title,
                DiagnosticWire.Clock(),
                win.Dimensions,
                conn ? "2.8 MB" : "preview"
            )
        )
        LogNow("info", "capture", "Captured " + win.Title)
    }

    internal func Pump() bool {
        var changed = State != transport.State
        State = transport.State
        if State != DiagnosticConnectionState.Connected && Profiler?.Active == true {
            FailProfiler("Target disconnected. The trace is partial.")
        }
        for msg in transport.Poll() {
            Apply(msg)
            changed = true
        }
        return changed
    }

    private func SendRequest(command string, payload string, delayMs int32 = 0) bool {
        let msg = DiagnosticMessage(
            transport.Endpoint.Protocol,
            DiagnosticMessageKind.Unknown,
            0,
            "",
            SelectedWindowId,
            payload
        )
        msg.Command = command
        msg.Raw = DiagnosticWire.Request(command, payload, out var reqId)
        msg.DelayMs = delayMs
        let sent = transport.Send(msg)
        if sent && command.StartsWith("profiler.", DevToolsTheme.Ord) {
            if let cmds = profilerCommands {
                cmds[reqId] = command
            }
        }
        return sent
    }

    internal func StartProfiler(allocationSamples bool = false) {
        if !Capabilities.ProfilerTrace || State != DiagnosticConnectionState.Connected
        || Profiler?.Active == true {
            return
        }
        let trace = ProfilerTrace()
        for w in windows {
            trace.WindowNames[w.Id] = w.Title
        }
        Profiler = trace
        profilerReadPending = false
        profilerStopSent = false
        profilerCommands = Dictionary[string, string]()
        let payload = allocationSamples
        ? "{\"bufferBytes\":16777216,\"allocationSeconds\":10}" : "{\"bufferBytes\":16777216}"
        if !SendRequest("profiler.start", payload) {
            FailProfiler("Could not queue profiler.start")
        }
    }

    internal func StopProfiler() {
        guard let trace = Profiler else {
            return
        }
        if !trace.Active || trace.Id == "" || profilerStopSent {
            return
        }
        profilerStopSent = true
        trace.State = "Stopping"
        if !SendRequest("profiler.stop", j1("traceId", trace.Id)) {
            FailProfiler("Could not queue profiler.stop", true)
        }
    }

    private func ReadProfiler(delayMs int32) {
        guard let trace = Profiler else {
            return
        }
        if profilerReadPending {
            return
        }
        let payload = "{\"traceId\":\"${DiagnosticWire.Escape(trace.Id)}\","
        + "\"afterSeq\":\"${trace.Next}\",\"maxBytes\":262144}"
        profilerReadPending = SendRequest("profiler.read", payload, delayMs)
        if !profilerReadPending {
            FailProfiler("Could not queue profiler.read", true)
        }
    }

    private func FailProfiler(reason string, disconnect bool = false) {
        if let trace = Profiler {
            trace.State = "Complete"
            trace.Partial = true
            trace.Reason = reason
            trace.Revision++
        }
        profilerReadPending = false
        profilerCommands = nil
        if disconnect {
            transport.Disconnect()
        }
    }

    private func ApplyProfiler(msg DiagnosticMessage) {
        guard let trace = Profiler else {
            return
        }
        if !msg.Succeeded {
            FailProfiler(msg.ErrorText, true)
            return
        }
        try {
            using let doc = JsonDocument.Parse(msg.Payload)
            let root = doc.RootElement
            if msg.Command == "profiler.start" {
                trace.Start(root)
                ReadProfiler(0)
            } else if msg.Command == "profiler.read" {
                profilerReadPending = false
                trace.Append(root)
                if trace.BudgetFull {
                    StopProfiler()
                }
                if trace.Active || msg.More {
                    ReadProfiler(msg.More ? 0 : int32(ProfilerTrace.Number(root, "pollDelayMs") ?? 100uL))
                }
            } else if msg.Command == "profiler.stop" {
                trace.State = "Stopping"
            }
        } catch (err Exception) {
            FailProfiler(err.Message, msg.Command != "profiler.start")
        }
    }

    private func applyTree(msg DiagnosticMessage, allowFull bool) {
        if let v = DiagnosticWire.ParseSnapshot(msg.Payload, msg.WindowId, false) {
            if v.Sequence > 0 {
                Sequence = v.Sequence
            }
            if allowFull && v.Full {
                ApplySnapshot(v)
            } else {
                ApplyDelta(v)
            }
        }
    }

    private func applySel(payload string, includeSelected bool) {
        let sel = DiagnosticWire.ParseSelection(payload)
        if includeSelected && sel.HasSelectedId {
            SelectedNodeId = sel.SelectedId
        }
        if sel.HasHoveredId {
            HoveredNodeId = sel.HoveredId
        }
    }

    private func Apply(msg DiagnosticMessage) {
        if msg.IsResponse {
            ApplyResponse(msg)
            return
        }
        switch msg.Kind {
            case DiagnosticMessageKind.Hello: {
                State = DiagnosticConnectionState.Connected
                let parsed = msg.OverridePropertiesText.Split(",", StringSplitOptions.RemoveEmptyEntries)
                if parsed.Length > 0 {
                    OverrideProperties = parsed
                }
                let ep = transport.Endpoint
                let name = ep.ApplicationName != "" ? ep.ApplicationName
                : (ep.ProcessName != "" ? ep.ProcessName : "target")
                LogNow("info", "session", "Connected to $name" + (ep.ProcessId > 0 ? " (PID ${ep.ProcessId})" : ""))
            }
            case DiagnosticMessageKind.Snapshot: applyTree(msg, true)
            case DiagnosticMessageKind.TreeDelta: applyTree(msg, false)
            case DiagnosticMessageKind.Selection: applySel(msg.Payload, true)
            case DiagnosticMessageKind.Hover: applySel(msg.Payload, false)
            case DiagnosticMessageKind.Log, DiagnosticMessageKind.InputTrace: {
                let e = DiagnosticWire.ParseLog(msg.Payload, msg.Kind)
                AppendLog(e.Timestamp, e.Level, e.Source, e.Message)
            }
            case DiagnosticMessageKind.Screenshot: AddScreenshot(msg.Payload)
            case DiagnosticMessageKind.Error: LogNow("error", "protocol", msg.ErrorText)
            case DiagnosticMessageKind.HotReload: LogNow("info", "hot-reload", "Target reported a UI reload")
            default: { }
        }
    }

    private func ApplyResponse(msg DiagnosticMessage) {
        if let cmds = profilerCommands {
            if cmds.Remove(msg.RequestId, out var c) {
                msg.Command = c
            }
        }
        if msg.Command.StartsWith("profiler.", DevToolsTheme.Ord) {
            ApplyProfiler(msg)
            return
        }
        if !msg.Succeeded {
            LogNow("error", "protocol", msg.ErrorText)
            return
        }
        let lbl = (id string) -> {
            if let n = FindNode(id) {
                return nodeLabel(n)
            }
            return "#" + id
        }
        switch msg.Command {
            case "snapshot", "tree.snapshot": {
                if msg.Sequence > 0 {
                    Sequence = msg.Sequence
                }
                applyTree(msg, true)
            }
            case "capture": {
                if DiagnosticWire.ParseCapture(msg.Payload).Pending {
                    SendRequest("capture", j2("windowId", SelectedWindowId, "format", "png"))
                } else {
                    AddScreenshot(msg.Payload)
                }
            }
            case "logs", "events": {
                let k = msg.Command == "events" ? DiagnosticMessageKind.InputTrace : DiagnosticMessageKind.Log
                for e in DiagnosticWire.ParseLogs(msg.Payload, k) {
                    AppendLog(e.Timestamp == "" ? DiagnosticWire.Clock() : e.Timestamp, e.Level, e.Source, e.Message)
                }
            }
            case "select", "inspect.select": applySel(msg.Payload, true)
            case "clear", "inspect.clear": {
                SelectedNodeId = ""
                HoveredNodeId = ""
            }
            case "override", "property.override": {
                if pendingOvNode != "" && pendingOvProp != "" {
                    RecordOverride(pendingOvNode, pendingOvProp, pendingOvVal)
                    LogNow("info", "override", "${lbl(pendingOvNode)}: $pendingOvProp = $pendingOvVal")
                }
                setPendingOv("", "", "")
            }
            case "reset", "property.reset": {
                if pendingOvNode != "" {
                    activeOverrides.Remove(pendingOvNode)
                    LogNow("info", "override", "Reset overrides on " + lbl(pendingOvNode))
                }
                setPendingOv("", "", "")
                OverrideText = ""
            }
            case "inspect.enter": Inspecting = true
            case "inspect.exit": Inspecting = false
            default: { }
        }
    }

    private func ApplySnapshot(snap DiagnosticWireSnapshot) {
        let ep = transport.Endpoint
        let fb = ep.WindowTitle != "" ? ep.WindowTitle : (ep.ProcessName != "" ? ep.ProcessName : "Remote target")
        windows.Clear()
        for w in snap.Windows {
            if let r = w.Root {
                windows.Add(DiagnosticWindow(w.Id, w.Title == "" ? fb : w.Title, w.Dimensions, w.Scale, ToNode(r)))
            }
        }
        if windows.Count == 0 {
            windows.Add(BuildWindow(snap, fb))
        }
        if snap.WindowId != "" {
            SelectedWindowId = snap.WindowId
        }
        if snap.Full || snap.HasSelectedId {
            SetSelectedNode(snap.SelectedId)
        }
        if snap.Full || snap.HasHoveredId {
            HoveredNodeId = snap.HoveredId
        }
        EnsureSelection()
    }

    private func ApplyDelta(snap DiagnosticWireSnapshot) {
        let curWin = windows.Count > 0 ? SelectedWindow() : nil
        if curWin == nil || curWin.Id == "disconnected" || curWin.Root.Id == "disconnected-root"
        || curWin.Root.Id == "" {
            if snap.Nodes.Count == 0 {
                snap.Nodes.AddRange(snap.Added)
                snap.Nodes.AddRange(snap.Updated)
            }
            if snap.Nodes.Count != 0 {
                ApplySnapshot(snap)
            }
            return
        }
        let win = curWin
        let rootRemoved = snap.Removed.Contains(win.Root.Id)
        let detached = Dictionary[string, DiagnosticTreeNode]()
        if rootRemoved {
            var rep DiagnosticWireNode?
            for w in snap.Added {
                if w.ParentId == "" {
                    rep = w
                    break
                }
            }
            if let next = rep {
                win.Root = ToNode(next)
                CollectDetached(win.Root, detached)
            } else {
                win.Root = DiagnosticTreeNode(
                    "remote-root",
                    "Target",
                    "No live root reported",
                    "",
                    "",
                    "",
                    "",
                    "",
                    "",
                    "",
                    "",
                    "",
                    ""
                )
            }
        }
        for id in snap.Removed {
            if !rootRemoved || id != win.Root.Id {
                for w in windows {
                    if DetachNode(w.Root, id) != nil || w.Root.Id == id {
                        break
                    }
                }
            }
        }
        let pending = List[DiagnosticWireNode]()
        let stage = (list List[DiagnosticWireNode], skipDet bool) -> {
            for w in list {
                let id = w.Node.Id
                if !skipDet || !detached.ContainsKey(id) {
                    if let target = detached.TryGetValue(id, out var d) ? d : FindNode(id) {
                        CollectDetached(target, detached)
                        if target.Id != win.Root.Id {
                            DetachNode(win.Root, target.Id)
                        }
                        w.Node.Children.Clear()
                        w.Node.Children.AddRange(target.Children)
                        detached[id] = w.Node
                        if target.Id == win.Root.Id {
                            win.Root = w.Node
                        }
                    } else {
                        CollectDetached(ToNode(w), detached)
                    }
                }
                pending.Add(w)
            }
        }
        stage(snap.Updated, false)
        stage(snap.Added, true)
        var i int32
        while i < pending.Count {
            let w = pending[i]
            if !detached.TryGetValue(w.Node.Id, out var node) {
                node = ToNode(w)
                CollectDetached(node, detached)
            }
            let par = w.ParentId == "" ? win.Root
            : (detached.TryGetValue(w.ParentId, out var dp) ? dp : FindNode(w.ParentId))
            if let p = par {
                if p.Id != node.Id {
                    InsertChild(p, node, w.ChildIndex)
                }
                pending.RemoveAt(i)
            } else {
                i++
            }
        }
        for w in pending {
            if detached.TryGetValue(w.Node.Id, out var n) && n.Id != win.Root.Id {
                InsertChild(win.Root, n, w.ChildIndex)
            }
        }
        if snap.HasSelectedId {
            SetSelectedNode(snap.SelectedId)
        }
        if snap.HasHoveredId {
            HoveredNodeId = snap.HoveredId
        }
        EnsureSelection()
        if snap.Added.Count > 0 || snap.Removed.Count > 0 {
            LogNow("info", "reconcile", "Tree updated (+${snap.Added.Count} / -${snap.Removed.Count} nodes)")
        }
    }

    private func BuildWindow(snap DiagnosticWireSnapshot, fb string) DiagnosticWindow {
        let nodes = Dictionary[string, DiagnosticTreeNode]()
        for w in snap.Nodes {
            if w.Node.Id != "" {
                nodes[w.Node.Id] = ToNode(w)
            }
        }
        for w in snap.Nodes {
            if !nodes.TryGetValue(w.Node.Id, out var cur) {
                continue
            }
            for cid in w.ChildIds {
                if nodes.TryGetValue(cid, out var c) && !cur.Children.Contains(c) {
                    cur.Children.Add(c)
                }
            }
            if w.ParentId != "" && nodes.TryGetValue(w.ParentId, out var p) && !p.Children.Contains(cur) {
                p.Children.Add(cur)
            }
        }
        var root DiagnosticTreeNode?
        if snap.RootId != "" && nodes.TryGetValue(snap.RootId, out var byId) {
            root = byId
        }
        if root == nil {
            for w in snap.Nodes {
                if w.ParentId == "" && nodes.TryGetValue(w.Node.Id, out var f) {
                    root = f
                    break
                }
            }
        }
        if root == nil && snap.Nodes.Count != 0 {
            root = nodes[snap.Nodes[0].Node.Id]
        }
        return DiagnosticWindow(
            snap.WindowId == "" ? "remote-window" : snap.WindowId,
            snap.Title == "" ? fb : snap.Title,
            snap.Dimensions == "" ? "unknown size" : snap.Dimensions,
            snap.Scale == "" ? "1.0x" : snap.Scale,
            root ?? DiagnosticTreeNode("", "", "No root", "", "", "", "", "", "", "", "", "", "")
        )
    }

    private func ToNode(wire DiagnosticWireNode) DiagnosticTreeNode {
        let node = wire.Node
        node.Children.Clear()
        for child in wire.Children {
            let next = ToNode(child)
            if !node.Children.Exists((e DiagnosticTreeNode) -> e.Id == next.Id) {
                node.Children.Add(next)
            }
        }
        return node
    }

    private func walk(n DiagnosticTreeNode, seen HashSet[string], fn Func[DiagnosticTreeNode, bool]) bool {
        if n.Id != "" && !seen.Add(n.Id) {
            return false
        }
        if fn(n) {
            return true
        }
        for c in n.Children {
            if walk(c, seen, fn) {
                return true
            }
        }
        return false
    }

    private func CollectDetached(node DiagnosticTreeNode, dst Dictionary[string, DiagnosticTreeNode]) {
        walk(
            node,
            HashSet[string](),
            (n DiagnosticTreeNode) -> {
                if n.Id != "" {
                    dst[n.Id] = n
                }
                return false
            }
        )
    }

    private func DetachNode(parent DiagnosticTreeNode, id string, visited HashSet[string]? = nil) DiagnosticTreeNode? {
        let seen = visited ?? HashSet[string]()
        if parent.Id != "" && !seen.Add(parent.Id) {
            return nil
        }
        for c in parent.Children {
            if c.Id == id {
                parent.Children.Remove(c)
                return c
            }
            if let r = DetachNode(c, id, seen) {
                return r
            }
        }
        return nil
    }

    private func InsertChild(parent DiagnosticTreeNode, node DiagnosticTreeNode, childIndex int32) {
        if Object.ReferenceEquals(parent, node) || parent.Id == node.Id {
            return
        }
        if parent.Id != "" && findNode(node, parent.Id) != nil {
            return
        }
        parent.Children.RemoveAll((c DiagnosticTreeNode) -> c.Id == node.Id)
        if childIndex < 0 || childIndex > parent.Children.Count {
            parent.Children.Add(node)
        } else {
            parent.Children.Insert(childIndex, node)
        }
    }

    private func AddScreenshot(payload string) {
        let cap = DiagnosticWire.ParseCapture(payload)
        screenshotSequence++
        let win = SelectedWindow()
        screenshots.Add(
            DiagnosticScreenshot(
                "capture-$screenshotSequence",
                cap.WindowName == "" ? win.Title : cap.WindowName,
                cap.CapturedAt == "" ? DiagnosticWire.Clock() : cap.CapturedAt,
                cap.Dimensions == "" ? win.Dimensions : cap.Dimensions,
                cap.Bytes,
                cap.Image
            )
        )
        LogNow("info", "capture", "Captured ${win.Title} (${cap.Dimensions})")
    }

    private func EnsureSelection() {
        if windows.Count == 0 {
            seedDisconnectedWindow()
            return
        }
        if !windows.Exists((w DiagnosticWindow) -> w.Id == SelectedWindowId) {
            SelectedWindowId = windows[0].Id
        }
        if SelectedNodeId != "" && FindNode(SelectedNodeId) == nil {
            SetSelectedNode(SelectedWindow().Root.Id)
        }
    }

    func SelectedWindow() DiagnosticWindow {
        for w in windows {
            if w.Id == SelectedWindowId {
                return w
            }
        }
        return windows[0]
    }

    func SelectedNode() DiagnosticTreeNode -> FindNode(SelectedNodeId) ?? SelectedWindow().Root

    func VisibleRows() List[DiagnosticTreeRow] {
        let res = List[DiagnosticTreeRow]()
        if SelectedWindow().Root.Id != "" {
            appendRows(SelectedWindow().Root, 0, res)
        }
        return res
    }

    func NodePath(id string) List[DiagnosticTreeNode] {
        let path = List[DiagnosticTreeNode]()
        let root = SelectedWindow().Root
        if root.Id != "" && id != "" {
            collectPath(root, id, path, HashSet[string]())
        }
        return path
    }

    private func collectPath(
        n DiagnosticTreeNode,
        targetId string,
        path List[DiagnosticTreeNode],
        seen HashSet[string]
    ) bool {
        if n.Id != "" && !seen.Add(n.Id) {
            return false
        }
        path.Add(n)
        if n.Id == targetId {
            return true
        }
        for c in n.Children {
            if collectPath(c, targetId, path, seen) {
                return true
            }
        }
        path.RemoveAt(path.Count - 1)
        return false
    }

    func CellCount() int32 {
        let cells = HashSet[string](StringComparer.Ordinal)
        walk(
            SelectedWindow().Root,
            HashSet[string](),
            (n DiagnosticTreeNode) -> {
                if n.CellName != "" {
                    cells.Add(n.CellName)
                }
                return false
            }
        )
        return cells.Count
    }

    private func appendRows(
        n DiagnosticTreeNode,
        depth int32,
        res List[DiagnosticTreeRow],
        visited HashSet[string]? = nil
    ) {
        let seen = visited ?? HashSet[string]()
        if n.Id != "" && !seen.Add(n.Id) {
            return
        }
        if Query.Length == 0 || walk(n, HashSet[string](), matchesNode) {
            res.Add(DiagnosticTreeRow(n, depth))
            for c in n.Children {
                appendRows(c, depth + 1, res, seen)
            }
        }
    }

    private func matchesNode(n DiagnosticTreeNode) bool {
        let q = Query.ToLowerInvariant()
        return n.DisplayName.ToLowerInvariant().Contains(q) || n.TypeName.ToLowerInvariant().Contains(q)
        || n.CellName.ToLowerInvariant().Contains(q) || n.Key.ToLowerInvariant().Contains(q)
    }

    private func FindNode(id string) DiagnosticTreeNode? {
        for w in windows {
            if let n = findNode(w.Root, id) {
                return n
            }
        }
        return nil
    }

    private func findNode(node DiagnosticTreeNode, id string) DiagnosticTreeNode? {
        var found DiagnosticTreeNode?
        walk(
            node,
            HashSet[string](),
            (n DiagnosticTreeNode) -> {
                if n.Id == id {
                    found = n
                }
                return found != nil
            }
        )
        return found
    }

    private func LogNow(level string, source string, msg string) {
        AppendLog(DiagnosticWire.Clock(), level, source, msg)
    }

    private func AppendLog(ts string, level string, source string, msg string) {
        logSequence++
        logs.Add(DiagnosticLogEntry(logSequence.ToString(), ts, level, source, msg))
        while logs.Count > 200 {
            logs.RemoveAt(0)
        }
    }

    private func seedDisconnectedWindow() {
        let root = DiagnosticTreeNode(
            "disconnected-root",
            "Target",
            "No live target",
            "",
            "",
            "",
            "Waiting for a goo.devtools/1 descriptor",
            "",
            "",
            "",
            "",
            "",
            "Connect a running Goo process or launch with --sample"
        )
        windows.Add(DiagnosticWindow("disconnected", "No live target", "", "", root))
        SelectedWindowId = "disconnected"
        SelectedNodeId = root.Id
    }

    private func seedWindows() {
        let specs = []string{
            "|root|ScreenPanel|MainWindow|WorkspaceCell|main|0, 0 · 1280 × 800|Background = #0D1117; Padding = 24|"
            + "Display = Flex|1232 × 752|role=application; name=Goo Sample App|"
            + "rebuilt 18 ms ago; layout clean; paint clean|pointerdown → WorkspaceCell → MainWindow|"
            + "focused=false; hovered=false; enabled=true",
            "root|shell||Shell|WorkspaceCell|shell|24, 24 · 1232 × 752|FlexDirection = Row; Gap = 20|"
            + "FlexGrow = 1|1212 × 732|role=group; name=Workspace|rebuilt 18 ms ago; diff retained|"
            + "capture route: Shell → MainWindow|",
            "shell|rail||NavigationRail|NavigationCell|rail|24, 24 · 224 × 752|"
            + "Width = 224; Background = #121820; Padding = 16||192 × 720|role=navigation; name=Primary|"
            + "style changed 42 ms ago||",
            "shell|content||ContentColumn|ContentCell|content|268, 24 · 988 × 752|"
            + "FlexDirection = Column; Gap = 16; FlexGrow = 1|FlexGrow = 1|988 × 752|role=region; name=Content|"
            + "layout invalidated by width|pointermove → ContentColumn|hovered=true; focusable=false",
            "content|header||Toolbar|ToolbarCell|toolbar|268, 24 · 988 × 56|"
            + "FlexDirection = Row; AlignItems = Center||956 × 40|role=toolbar; name=Actions|paint retained|"
            + "pointerdown → Toolbar|",
            "header|search|TextEntry|SearchNodes|ToolbarCell|search|284, 36 · 360 × 32|"
            + "Placeholder = Filter by type, Cell, or key||344 × 16|role=searchbox; name=Filter visual tree|"
            + "value changed 3 ms ago|keydown → TextEntry → ToolbarCell|focused=true; hovered=false; enabled=true",
            "content|inspector||InspectorSurface|InspectorCell|inspector|268, 96 · 988 × 412|"
            + "Background = #18212A; BorderRadius = 8; Padding = 16||956 × 380|role=region; name=Rendered target|"
            + "last paint 1.6 ms|pointerdown → InspectorSurface|",
            "inspector|card||ResultCard|ResultCell|card-1|292, 132 · 420 × 156|"
            + "Background = #202B36; Padding = 16; BorderRadius = 6||388 × 124|role=article; name=Selected result|"
            + "reconciled 12 ms ago; paint invalidated|pointerdown → ResultCard → InspectorSurface|"
            + "hovered=true; pressed=false; enabled=true",
            "card|title|Text|ResultTitle|ResultCell|title|308, 148 · 388 × 24|Content = Hello Goo; FontSize = 18||"
            + "388 × 24|role=text; name=Hello Goo|text atlas reused||",
            "card|action|Button|PrimaryAction|ResultCell|primary|308, 220 · 132 × 32|"
            + "Content = Continue; Background = #56D6C0||108 × 16|role=button; name=Continue; action=activate|"
            + "event handler unchanged|click → ResultCell → InspectorSurface|"
            + "hovered=false; focused=false; enabled=true",
            "content|footer||StatusBar|StatusCell|status|268, 524 · 988 × 252|"
            + "FlexDirection = Column; Gap = 8||988 × 252|role=status; name=Runtime status|repaint skipped||",
            "footer|status-text|Text|RuntimeStatus|StatusCell|status-text|268, 524 · 988 × 20|"
            + "Content = Connected||988 × 20|role=status; name=Connected|updated 22 ms ago||",
            "|popup-root|ScreenPanel|OverlayWindow|OverlayCell|overlay|0, 0 · 480 × 280|"
            + "Background = #0D1117; Padding = 16||448 × 248|role=dialog; name=Overlay preview|"
            + "mounted 2.1 s ago; layout clean|pointerdown → OverlayWindow|"
            + "hovered=false; focused=false; enabled=true",
            "popup-root|popup-card||OverlayCard|OverlayCell|dialog|16, 16 · 448 × 248|"
            + "Background = #202B36; BorderRadius = 8; Padding = 20||408 × 208|role=dialog; name=Overlay preview|"
            + "reconciled 2.1 s ago|pointerdown → OverlayCard|",
        }
        let byId = Dictionary[string, DiagnosticTreeNode]()
        for spec in specs {
            let p = spec.Split('|')
            let sz = p[6].Split(" · ")[1].Split(" × ")
            let comp = "Width = ${sz[0]}; Height = ${sz[1]}" + (p[8] == "" ? "" : "; ${p[8]}")
            let node = DiagnosticTreeNode(
                p[1],
                p[2] == "" ? "Container" : p[2],
                p[3],
                p[4],
                p[5],
                p[6],
                p[7],
                comp,
                "${p[6]} · content ${p[9]}",
                p[13] == "" ? "hovered=false; focusable=false" : p[13],
                p[12] == "" ? "none" : p[12],
                p[10],
                p[11]
            )
            byId[p[1]] = node
            if p[0] != "" {
                byId[p[0]].Children.Add(node)
            }
        }
        windows.Add(DiagnosticWindow("main-window", "Main Window", "1280 × 800", "1.0x", byId["root"]))
        windows.Add(DiagnosticWindow("overlay-window", "Overlay Window", "480 × 280", "1.0x", byId["popup-root"]))
    }
}

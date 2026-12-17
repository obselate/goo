package GooDevTools

import Goo
import Gsharp
import Gsharp.Extensions.Go
import System
import System.Buffers.Text
import System.Collections.Generic
import System.Diagnostics
import System.Globalization
import System.IO
import System.Reflection
import System.Text
import System.Text.Json
import System.Threading

class DiagnosticWire {
    shared {
        internal let Version string = typeof(DiagnosticWire)
            .Assembly
            .GetCustomAttribute[AssemblyInformationalVersionAttribute]()
            .InformationalVersion
            .Split('+')[0]

        private let ConfigFields[]string = (
            "width height minWidth minHeight maxWidth maxHeight "
            + "padding paddingLeft paddingTop paddingRight paddingBottom "
            + "margin marginLeft marginTop marginRight marginBottom "
            + "gap rowGap columnGap flexBasis left top right bottom "
            + "flexDirection flexWrap justifyContent alignItems alignSelf "
            + "alignContent position flexGrow flexShrink aspectRatio"
        ).Split(' ')
        private let ComputedFields[]string = (
            "display direction overflowX overflowY opacity backgroundColor "
            + "borderColor borderWidth borderRadius fontFamily fontSize fontWeight "
            + "fontStyle color textAlign textWrap textTrimming layerReasons"
        ).Split(' ')
        private let LayoutFields[]string = (
            "width height padding paddingLeft paddingTop paddingRight paddingBottom "
            + "margin marginLeft marginTop marginRight marginBottom gap rowGap columnGap"
        ).Split(' ')
        private let StateFields[]string = "hovered pressed focused disabled focusable hitTestSelf".Split(' ')
        private let EventFields[]string = "hasClickHandler hasPointerHandlers hasKeyboardHandlers".Split(' ')
        private let A11yLabels[]string = (
            "role customRole name description value hidden checked "
            + "selected expanded readOnly required invalid busy state"
        ).Split(' ')

        func Clock() string -> DateTime.Now.ToString("HH:mm:ss", DevToolsTheme.Inv)

        func Escape(value string) string -> DiagnosticJson.Escape(value)

        internal func WriteRequest(id string, command string, payload string) string -> DiagnosticJson.Write(
            (w Utf8JsonWriter) -> {
                w.WriteStartObject()
                w.WriteString("type", "request")
                w.WriteString("id", id)
                w.WriteString("command", command)
                w.WritePropertyName("payload")
                w.WriteRawValue(payload)
                w.WriteEndObject()
            }
        )

        func Request(command string, payload string, out requestId string) string {
            requestId = Guid.NewGuid().ToString("N")
            return WriteRequest(requestId, command, payload)
        }

        private func parseJson[T](text string?, fallback T, fn Func[JsonElement, T]) T {
            if text == nil || text.Trim().Length == 0 {
                return fallback
            }
            try {
                using let doc = JsonDocument.Parse(text)
                return fn(doc.RootElement)
            } catch (_ Exception) {
                return fallback
            }
        }

        func ParseMessage(line string) DiagnosticMessage? -> parseJson[DiagnosticMessage?](
            line,
            nil,
            (root JsonElement) -> {
                if root.ValueKind != JsonValueKind.Object {
                    return nil
                }
                let msgType = Text(root, "type event kind")
                let cmd = Text(root, "command method")
                let payload = Element(root, "payload")?.GetRawText() ?? ""
                let pRoot = payload == "" ? root : parseJson(payload, root, (r JsonElement) -> r.Clone())
                let eff = cmd == "" ? Text(pRoot, "command method") : cmd
                let msg = DiagnosticMessage(
                    ParseProtocol(root),
                    MessageKind(msgType, eff, pRoot),
                    Number(root, "sequence seq revision"),
                    Text(root, "sessionId session connectionId"),
                    Text(root, "windowId window targetWindowId"),
                    payload == "" ? line : payload
                )
                msg.Raw = line
                msg.TypeName = msgType
                msg.RequestId = Text(root, "id requestId")
                msg.Command = eff
                msg.CapabilitiesText = ArrayText(root, pRoot, "capabilities features")
                msg.OverridePropertiesText = ArrayText(root, pRoot, "runtimeOverrideProperties")
                msg.IsResponse = msgType.Equals("response", DevToolsTheme.OrdI)
                msg.Succeeded = Bool(root, "ok", true)
                if eff.StartsWith("profiler.", DevToolsTheme.Ord) {
                    msg.ProfilerState = Text(pRoot, "state")
                    msg.More = Bool(pRoot, "more", false)
                    msg.Raw = ""
                }
                if !msg.Succeeded {
                    let err = Text(root, "error message")
                    msg.ErrorText = err == "" ? Text(pRoot, "error message") : err
                }
                return msg
            }
        )

        func ParseSnapshot(
            payload string,
            fallbackWindowId string,
            fullDefault bool
        ) DiagnosticWireSnapshot? -> parseJson[DiagnosticWireSnapshot?](
            payload,
            nil,
            (root JsonElement) ->
            root.ValueKind != JsonValueKind.Object ? nil : Snapshot(root, fallbackWindowId, fullDefault)
        )

        func ParseSelection(payload string) DiagnosticWireSelection -> parseJson(
            payload,
            DiagnosticWireSelection("", "", false, false),
            (root JsonElement) -> {
                let sk = "selectedId selectedNodeId nodeId id"
                let hk = "hoveredId hoveredNodeId hoverId"
                return DiagnosticWireSelection(
                    Text(root, sk),
                    Text(root, hk),
                    Element(root, sk) != nil,
                    Element(root, hk) != nil
                )
            }
        )

        func ParseLog(payload string, kind DiagnosticMessageKind) DiagnosticWireLog -> parseJson(
            payload,
            DiagnosticWireLog("", "info", "runtime", payload),
            (root JsonElement) -> {
                let lv = Text(root, "level severity")
                let src = Text(root, "source logger category")
                let msg = Text(root, "message text content")
                let inp = kind == DiagnosticMessageKind.InputTrace
                return DiagnosticWireLog(
                    Text(root, "timestamp time createdAt"),
                    lv == "" ? (inp ? "debug" : "info") : lv,
                    src == "" ? (inp ? "input" : "runtime") : src,
                    msg == "" ? root.GetRawText() : msg
                )
            }
        )

        func ParseLogs(payload string, kind DiagnosticMessageKind) List[DiagnosticWireLog] {
            let res = List[DiagnosticWireLog]()
            let ok = parseJson(
                payload,
                false,
                (root JsonElement) -> {
                    let arr = root.ValueKind == JsonValueKind.Array ? root : Element(root, "logs events items")
                    if let a = arr {
                        if a.ValueKind == JsonValueKind.Array {
                            for v in a.EnumerateArray() {
                                res.Add(ParseLog(v.GetRawText(), kind))
                            }
                            return true
                        }
                    }
                    return false
                }
            )
            if !ok {
                res.Add(ParseLog(payload, kind))
            }
            return res
        }

        func ParseCapture(payload string) DiagnosticWireCapture -> parseJson(
            payload,
            DiagnosticWireCapture("", "", "", "capture received", false, nil),
            (root JsonElement) -> {
                let data = Text(root, "contentBase64 base64 data path")
                let wText = Text(root, "width")
                let hText = Text(root, "height")
                let dims = Text(root, "dimensions size")
                let resolved = dims != "" ? dims : (wText != "" && hText != "" ? "$wText × $hText" : "")
                var bytes = data == "" ? "capture received"
                : (Text(root, "path") == data ? "file: $data" : "${data.Length} base64 chars")
                var image ImageSource?
                if let rgba = Element(root, "rgbaBase64") {
                    bytes = "invalid RGBA base64"
                    let enc = rgba.ValueKind == JsonValueKind.String ? rgba.GetString() ?? "" : ""
                    if rgba.ValueKind == JsonValueKind.String && Base64.IsValid(enc.AsSpan(), out var len) {
                        let kb = float64(len) / 1024.0
                        bytes = kb >= 1024.0 ? (kb / 1024.0).ToString("0.0", DevToolsTheme.Inv) + " MB"
                        : Math.Round(kb).ToString("0", DevToolsTheme.Inv) + " KB"
                        let w = int32(Number(root, "width"))
                        let h = int32(Number(root, "height"))
                        if w > 0 && h > 0 && int64(w) * int64(h) * 4L == int64(len) {
                            try {
                                image = ImageSource(w, h, Convert.FromBase64String(enc))
                            } catch (_ Exception) { }
                        }
                    }
                }
                return DiagnosticWireCapture(
                    Text(root, "windowName windowTitle window"),
                    Text(root, "capturedAt timestamp createdAt"),
                    resolved,
                    bytes,
                    Bool(root, "pending", false),
                    image
                )
            }
        )

        func ParseProtocol(root JsonElement) DiagnosticProtocolVersion {
            guard let a = Element(root, "protocol protocolVersion") else {
                return DiagnosticProtocolVersion{}
            }
            if a.ValueKind == JsonValueKind.Object {
                return DiagnosticProtocolVersion(int32(Number(a, "major")), int32(Number(a, "minor")))
            }
            if a.ValueKind != JsonValueKind.String {
                return DiagnosticProtocolVersion{}
            }
            let raw = a.GetString() ?? ""
            let sl = raw.LastIndexOf("/")
            let ver = sl >= 0 ? raw.Substring(sl + 1) : raw
            let dot = ver.IndexOf(".")
            let majS = dot >= 0 ? ver.Substring(0, dot) : ver
            let minS = dot >= 0 ? ver.Substring(dot + 1) : "0"
            return Int32.TryParse(majS, NumberStyles.Integer, DevToolsTheme.Inv, out var maj)
            && Int32.TryParse(minS, NumberStyles.Integer, DevToolsTheme.Inv, out var min)
            ? DiagnosticProtocolVersion(maj, min) : DiagnosticProtocolVersion{}
        }

        private func MessageKind(msgType string, cmd string, payload JsonElement) DiagnosticMessageKind ->
        switch (msgType == "" ? cmd : msgType).ToLowerInvariant() {
            case "hello": DiagnosticMessageKind.Hello
            case "snapshot", "tree.snapshot": DiagnosticMessageKind.Snapshot
            case "tree", "delta", "tree.delta":
            Bool(payload, "full", false) ? DiagnosticMessageKind.Snapshot : DiagnosticMessageKind.TreeDelta
            case "selection", "select", "inspect.select": DiagnosticMessageKind.Selection
            case "hover", "inspect.hover": DiagnosticMessageKind.Hover
            case "override", "property.override": DiagnosticMessageKind.PropertyOverride
            case "input", "input.trace": DiagnosticMessageKind.InputTrace
            case "log", "logs": DiagnosticMessageKind.Log
            case "capture", "screenshot": DiagnosticMessageKind.Screenshot
            case "window.added": DiagnosticMessageKind.WindowAdded
            case "window.removed": DiagnosticMessageKind.WindowRemoved
            case "hot-reload", "hotreload": DiagnosticMessageKind.HotReload
            case "error": DiagnosticMessageKind.Error
            default: DiagnosticMessageKind.Unknown
        }

        private func Snapshot(root JsonElement, fallbackWindowId string, fullDefault bool) DiagnosticWireSnapshot {
            let sk = "selectedId selectedNodeId"
            let hk = "hoveredId hoveredNodeId"
            let winId = Text(root, "windowId window targetWindowId")
            let res = DiagnosticWireSnapshot(){
                Full = Bool(root, "full", fullDefault),
                Sequence = Number(root, "sequence seq revision"),
                WindowId = winId == "" ? fallbackWindowId : winId,
                RootId = Text(root, "rootId root"),
                HoveredId = Text(root, hk),
                SelectedId = Text(root, sk),
                HasSelectedId = Element(root, sk) != nil,
                HasHoveredId = Element(root, hk) != nil,
                Title = Text(root, "title windowTitle"),
                Dimensions = Text(root, "dimensions size"),
                Scale = Text(root, "scale displayScale"),
            }
            eachArr(
                root,
                "windows targets",
                (v JsonElement) -> {
                    if v.ValueKind != JsonValueKind.Object {
                        return
                    }
                    let id = Text(v, "id windowId")
                    let w = DiagnosticWireWindow(){
                        Id = id == "" ? "remote-window" : id,
                        Title = Text(v, "title windowTitle name"),
                        Dimensions = Text(v, "dimensions size"),
                        Scale = Text(v, "scale displayScale"),
                    }
                    if let r = Element(v, "root node") {
                        w.Root = Node(r, "")
                    }
                    AddNodes(v, "nodes added", w.Nodes)
                    res.Windows.Add(w)
                }
            )
            AddNodes(root, "nodes", res.Nodes)
            AddNodes(root, "added", res.Added)
            AddNodes(root, "updated", res.Updated)
            eachArr(
                root,
                "removed removedIds",
                (v JsonElement) -> {
                    let id = Scalar(v)
                    if id != "" {
                        res.Removed.Add(id)
                    }
                }
            )
            if res.Nodes.Count == 0 && res.Added.Count == 0 {
                if let a = Element(root, "root node") {
                    if let n = Node(a, "") {
                        res.Nodes.Add(n)
                    }
                } else if let n = Node(root, "") {
                    if n.Node.Id != "" {
                        res.Nodes.Add(n)
                    }
                }
            }
            if res.RootId == "" {
                for n in res.Nodes {
                    if n.ParentId == "" {
                        res.RootId = n.Node.Id
                        break
                    }
                }
            }
            if res.Full && res.Nodes.Count == 0 && res.Added.Count != 0 {
                res.Nodes.AddRange(res.Added)
            }
            return res
        }

        private func eachArr(root JsonElement, keys string, fn Action[JsonElement]) {
            if let a = Element(root, keys) {
                if a.ValueKind == JsonValueKind.Array {
                    for v in a.EnumerateArray() {
                        fn(v)
                    }
                }
            }
        }

        private func AddNodes(root JsonElement, keys string, dst List[DiagnosticWireNode]) {
            eachArr(
                root,
                keys,
                (v JsonElement) -> {
                    if let n = Node(v, "") {
                        dst.Add(n)
                    }
                }
            )
        }

        private func Node(v JsonElement, parentId string) DiagnosticWireNode? {
            if v.ValueKind != JsonValueKind.Object {
                return nil
            }
            let id = Text(v, "id nodeId uid")
            if id == "" {
                return nil
            }
            let kind = Text(v, "kind type typeName class")
            let rType = kind == "" ? "Node" : kind
            let disp = Text(v, "content displayName name text label")
            let pId = Text(v, "parentId parent")
            let pref = (a string, b string) -> a == "" ? b : a
            let objTxt = (keys string) -> {
                guard let a = Element(v, keys) else {
                    return ""
                }
                return a.ValueKind == JsonValueKind.String ? a.GetString() ?? ""
                : a.ValueKind != JsonValueKind.Null && a.ValueKind != JsonValueKind.Undefined
                ? a.GetRawText() : ""
            }
            let flds = (names[]string) -> {
                let sb = StringBuilder()
                for n in names {
                    AppendField(sb, n, Text(v, n))
                }
                return sb.ToString()
            }
            let a11y = StringBuilder()
            for lbl in A11yLabels {
                let k = "accessibility" + Char.ToUpperInvariant(lbl[0]).ToString() + lbl.Substring(1)
                AppendField(a11y, lbl, Text(v, k))
            }
            let lay = StringBuilder()
            let boxTxt = (keys string) -> {
                guard let a = Element(v, keys) else {
                    return ""
                }
                return a.ValueKind == JsonValueKind.String ? a.GetString() ?? ""
                : a.ValueKind == JsonValueKind.Object ? FormatBounds(a) : ""
            }
            AppendField(lay, "borderBox", boxTxt("borderBox bounds rect"))
            for n in "paddingBox contentBox marginBox clipBox".Split(' ') {
                AppendField(lay, n, boxTxt(n))
            }
            for n in LayoutFields {
                AppendField(lay, n, Text(v, n))
            }
            AppendField(lay, "scrollOffset", PairText(v, "scrollOffset", ", "))
            AppendField(lay, "contentSize", PairText(v, "contentSize", " × "))
            let node = DiagnosticTreeNode(
                id,
                rType,
                disp == "" ? rType : disp,
                Text(v, "ownerType cellName owner"),
                Text(v, "key idKey"),
                FormatBounds(v),
                pref(flds(ConfigFields), objTxt("properties configuration")),
                pref(flds(ComputedFields), objTxt("computed")),
                pref(lay.ToString(), objTxt("layout")),
                pref(flds(StateFields), objTxt("state")),
                pref(flds(EventFields), objTxt("events")),
                pref(a11y.ToString(), objTxt("accessibility accessibilityState")),
                objTxt("changes change")
            )
            node.Visible = Bool(v, "visible", true)
            node.Clipped = Bool(v, "clipped", false)
            node.Actionable = Bool(v, "actionable", false)
            node.ActionStatus = Text(v, "actionStatus")
            node.ActionPoint = PairText(v, "actionPoint", ", ")
            node.TextValue = Text(v, "text")
            node.TextLength = int32(Number(v, "textLength"))
            node.Caret = optI32(v, "caret")
            node.SelectionLength = optI32(v, "selectionLength")
            node.LayerReasons = Text(v, "layerReasons")
            let res = DiagnosticWireNode(node, pId == "" ? parentId : pId, int32(Number(v, "childIndex index")))
            eachArr(
                v,
                "children",
                (c JsonElement) -> {
                    if c.ValueKind == JsonValueKind.Object {
                        if let ch = Node(c, id) {
                            res.Children.Add(ch)
                        }
                    } else {
                        let cid = Scalar(c)
                        if cid != "" {
                            res.ChildIds.Add(cid)
                        }
                    }
                }
            )
            eachArr(
                v,
                "childIds childrenIds",
                (c JsonElement) -> {
                    let cid = Scalar(c)
                    if cid != "" && !res.ChildIds.Contains(cid) {
                        res.ChildIds.Add(cid)
                    }
                }
            )
            return res
        }

        private func optI32(v JsonElement, k string) int32? {
            if let el = Element(v, k) {
                if el.ValueKind == JsonValueKind.Number && el.TryGetInt32(out var n) {
                    return n
                }
            }
            return nil
        }

        private func AppendField(sb StringBuilder, label string, value string) {
            if value == "" {
                return
            }
            if sb.Length != 0 {
                sb.Append("; ")
            }
            sb.Append(label).Append(" = ").Append(value)
        }

        private func FormatBounds(root JsonElement) string {
            let fmt = (el JsonElement, allowEmpty bool) -> {
                let x = MetricField(el, "x left")
                let y = MetricField(el, "y top")
                let w = MetricField(el, "width w")
                let h = MetricField(el, "height h")
                return allowEmpty || x != "" || y != "" || w != "" || h != "" ? "$x, $y · $w × $h" : ""
            }
            if let a = Element(root, "bounds borderBox rect") {
                if a.ValueKind == JsonValueKind.String {
                    return a.GetString() ?? ""
                }
                if a.ValueKind == JsonValueKind.Object {
                    return fmt(a, true)
                }
            }
            return fmt(root, false)
        }

        private func PairText(root JsonElement, name string, sep string) string {
            guard let v = Element(root, name) else {
                return ""
            }
            return v.ValueKind != JsonValueKind.Object
            ? Text(root, name) : MetricField(v, "x") + sep + MetricField(v, "y")
        }

        private func ArrayText(root JsonElement, payload JsonElement, keys string) string {
            guard let a = Element(root, keys) ?? Element(payload, keys) else {
                return ""
            }
            if a.ValueKind != JsonValueKind.Array {
                return Scalar(a)
            }
            let items = List[string]()
            for v in a.EnumerateArray() {
                let s = Scalar(v)
                if s != "" {
                    items.Add(s)
                }
            }
            return String.Join(",", items)
        }

        private func Element(root JsonElement, keys string) JsonElement? {
            if root.ValueKind != JsonValueKind.Object {
                return nil
            }
            if !keys.Contains(' ') {
                return root.TryGetProperty(keys, out var v) ? v : nil
            }
            for name in keys.Split(' ') {
                if root.TryGetProperty(name, out var v) {
                    return v
                }
            }
            return nil
        }

        private func Text(root JsonElement, keys string) string {
            guard let a = Element(root, keys) else {
                return ""
            }
            let s = Scalar(a)
            if s != "" || a.ValueKind == JsonValueKind.String {
                return s
            }
            return a.ValueKind == JsonValueKind.Object && keys.Contains("error", DevToolsTheme.Ord)
            ? Text(a, "message detail") : ""
        }

        private func MetricField(root JsonElement, keys string) string {
            if let a = Element(root, keys) {
                if a.ValueKind == JsonValueKind.Number && a.TryGetDouble(out var n) {
                    return n.ToString("0.#", DevToolsTheme.Inv)
                }
            }
            return Text(root, keys)
        }

        private func Scalar(v JsonElement) string -> switch v.ValueKind {
            case JsonValueKind.String: v.GetString() ?? ""
            case JsonValueKind.Number, JsonValueKind.True, JsonValueKind.False: v.ToString()
            default: ""
        }

        private func Number(root JsonElement, keys string) int64 {
            guard let a = Element(root, keys) else {
                return 0
            }
            if a.ValueKind == JsonValueKind.Number && a.TryGetInt64(out var n) {
                return n
            }
            return a.ValueKind == JsonValueKind.String
            && Int64.TryParse(a.GetString(), NumberStyles.Integer, DevToolsTheme.Inv, out var v) ? v : 0
        }

        private func Bool(root JsonElement, name string, fallback bool) bool {
            guard let a = Element(root, name) else {
                return fallback
            }
            if a.ValueKind == JsonValueKind.True || a.ValueKind == JsonValueKind.False {
                return a.GetBoolean()
            }
            return a.ValueKind == JsonValueKind.String && Boolean.TryParse(a.GetString(), out var p) ? p : fallback
        }
    }
}

class DiagnosticWireNode {
    var Node DiagnosticTreeNode
    var ParentId string
    var ChildIndex int32
    let ChildIds List[string] = List[string]()
    let Children List[DiagnosticWireNode] = List[DiagnosticWireNode]()

    init(node DiagnosticTreeNode, parentId string, childIndex int32) {
        Node = node
        ParentId = parentId
        ChildIndex = childIndex
    }
}

class DiagnosticWireWindow {
    var Id string = ""
    var Title string = ""
    var Dimensions string = ""
    var Scale string = ""
    var Root DiagnosticWireNode?
    let Nodes List[DiagnosticWireNode] = List[DiagnosticWireNode]()
}

class DiagnosticWireSnapshot {
    var Full bool
    var Sequence int64
    var WindowId string = ""
    var RootId string = ""
    var HoveredId string = ""
    var SelectedId string = ""
    var HasSelectedId bool
    var HasHoveredId bool
    var Title string = ""
    var Dimensions string = ""
    var Scale string = ""
    let Windows List[DiagnosticWireWindow] = List[DiagnosticWireWindow]()
    let Nodes List[DiagnosticWireNode] = List[DiagnosticWireNode]()
    let Added List[DiagnosticWireNode] = List[DiagnosticWireNode]()
    let Updated List[DiagnosticWireNode] = List[DiagnosticWireNode]()
    let Removed List[string] = List[string]()
}

data struct DiagnosticWireSelection(SelectedId string, HoveredId string, HasSelectedId bool, HasHoveredId bool) { }

data struct DiagnosticWireLog(Timestamp string, Level string, Source string, Message string) { }

data struct DiagnosticWireCapture(
    WindowName string,
    CapturedAt string,
    Dimensions string,
    Bytes string,
    Pending bool,
    Image ImageSource?
) { }

class DiagnosticPipeTransport : DiagnosticTransport {
    private let endpoint DiagnosticEndpoint
    private let gate object = Object()
    private let pending Queue[DiagnosticMessage] = Queue[DiagnosticMessage]()
    private var state DiagnosticConnectionState = DiagnosticConnectionState.Disconnected
    private var capabilities DiagnosticCapabilities
    private var wake Action?
    private var connGen int32
    private var stream Stream?
    private var reader StreamReader?
    private var stopRequested bool
    private var reqSeq int64
    private var outgoing chan[DiagnosticMessage]?
    private var snapshotPending bool
    private var snapshotsEnabled bool = true
    private var snapshotDue int64
    private var snapshotReqId string = ""
    private var pendingBytes int64

    init(value DiagnosticEndpoint) {
        endpoint = value
    }

    prop State DiagnosticConnectionState {
        get {
            lock gate {
                return state
            }
        }
    }
    prop Endpoint DiagnosticEndpoint {
        get -> endpoint
    }
    prop Capabilities DiagnosticCapabilities {
        get {
            lock gate {
                return capabilities
            }
        }
    }
    prop IsSample bool {
        get -> false
    }

    private func errMsg(msg string) DiagnosticMessage ->
    DiagnosticMessage(endpoint.Protocol, DiagnosticMessageKind.Error, 0, "", "", msg)

    func Connect() bool {
        var gen int32
        lock gate {
            if state == DiagnosticConnectionState.Connected || state == DiagnosticConnectionState.Connecting {
                return true
            }
            stopRequested = false
            state = DiagnosticConnectionState.Connecting
            connGen++
            gen = connGen
        }
        try {
            go Run(gen)
            Signal()
            return true
        } catch (err Exception) {
            lock gate {
                state = DiagnosticConnectionState.Faulted
            }
            Enqueue(errMsg(err.Message))
            return false
        }
    }

    func Disconnect() {
        var cur Stream?
        lock gate {
            stopRequested = true
            state = DiagnosticConnectionState.Disconnected
            cur = stream
            stream = nil
            reader = nil
        }
        cur?.Dispose()
        Signal()
    }

    func Poll() List[DiagnosticMessage] {
        let res = List[DiagnosticMessage]()
        lock gate {
            while pending.Count != 0 {
                let v = pending.Dequeue()
                res.Add(v)
                if v.IsResponse && snapshotPending && v.RequestId == snapshotReqId {
                    snapshotPending = false
                    snapshotDue = Stopwatch.GetTimestamp() + Stopwatch.Frequency / 10L
                }
            }
            pendingBytes = 0L
        }
        return res
    }

    func Send(msg DiagnosticMessage) bool {
        var queue chan[DiagnosticMessage]?
        lock gate {
            if state != DiagnosticConnectionState.Connected {
                return false
            }
            queue = outgoing
        }
        guard let active = queue else {
            return false
        }
        if Encoding.UTF8.GetByteCount(msg.Raw == "" ? msg.Payload : msg.Raw) > 64 * 1024 {
            return false
        }
        select {
            case active <- msg {
                return true
            }
            default {
                return false
            }
        }
    }

    func SetWake(callback Action?) {
        lock gate {
            wake = callback
        }
    }

    private func isCurrent(pipe Stream) bool {
        lock gate {
            return !stopRequested && Object.ReferenceEquals(stream, pipe)
        }
    }

    private func Run(gen int32) {
        var cur Stream?
        try {
            let created = await DiagnosticClientTransport.ConnectStreamAsync(
                endpoint.PipeName,
                endpoint.Transport,
                TimeSpan.FromMilliseconds(3000),
                CancellationToken.None
            )
            cur = created
            lock gate {
                if stopRequested || gen != connGen {
                    return
                }
                stream = created
            }
            using let lr = StreamReader(created, Encoding.UTF8, false, 16 * 1024, true)
            using let lw = StreamWriter(created, Encoding.UTF8, 16 * 1024, true)
            lw.AutoFlush = true
            lw.NewLine = "\n"
            let queue = chan[DiagnosticMessage](64)
            lock gate {
                if stopRequested || !Object.ReferenceEquals(stream, created) {
                    return
                }
                reader = lr
                state = DiagnosticConnectionState.Connected
                outgoing = queue
                snapshotsEnabled = true
                snapshotPending = true
            }
            await lw.WriteLineAsync(
                "{\"type\":\"hello\",\"protocol\":\"goo.devtools/1\",\"client\":\"goo-devtools\","
                + "\"version\":\"${DiagnosticWire.Version}\",\"capabilities\":[\"tree\",\"properties\","
                + "\"layout\",\"events\",\"logs\",\"accessibility\",\"capture\",\"source-navigation\",\"hot-reload\"]}"
            )
            await lw.WriteLineAsync(RequestLine("snapshot", "{\"full\":true}"))
            go WriteRequests(created, lw, queue)
            Signal()
            while isCurrent(created) {
                let line = await lr.ReadLineAsync()
                if line == nil {
                    return
                }
                guard let v = DiagnosticWire.ParseMessage(line) else {
                    throw InvalidDataException("Invalid diagnostics message")
                }
                UpdateCapabilities(v)
                Enqueue(v)
                lock gate {
                    if v.Command.StartsWith("profiler.", DevToolsTheme.Ord) && !v.Succeeded
                    || v.Command == "profiler.start" && v.ProfilerState != "Recording"
                    || v.Command == "profiler.read" && v.ProfilerState == "Complete" && !v.More {
                        snapshotsEnabled = true
                    }
                }
            }
        } catch (err Exception) {
            lock gate {
                if !stopRequested && gen == connGen {
                    state = DiagnosticConnectionState.Faulted
                    pending.Enqueue(errMsg(err.Message))
                }
            }
        } finally {
            cur?.Dispose()
            lock gate {
                if cur != nil && Object.ReferenceEquals(stream, cur) {
                    stream = nil
                    reader = nil
                    outgoing = nil
                    if state == DiagnosticConnectionState.Connected
                    || state == DiagnosticConnectionState.Connecting {
                        state = DiagnosticConnectionState.Disconnected
                    }
                }
            }
            Signal()
        }
    }

    private func WriteRequests(pipe Stream, output StreamWriter, queue chan[DiagnosticMessage]) {
        try {
            using let pulse = tick(TimeSpan.FromMilliseconds(100))
            var delayed DiagnosticMessage?
            var due = 0L
            while isCurrent(pipe) {
                var req DiagnosticMessage?
                select {
                    case let msg = <- queue {
                        req = msg
                    }
                    case <- pulse {
                        let now = Stopwatch.GetTimestamp()
                        if delayed != nil && now >= due {
                            req = delayed
                            delayed = nil
                        } else {
                            lock gate {
                                if snapshotsEnabled && !snapshotPending && now >= snapshotDue {
                                    let next = DiagnosticMessage(
                                        endpoint.Protocol,
                                        DiagnosticMessageKind.Unknown,
                                        0,
                                        "",
                                        "",
                                        "{\"full\":true}"
                                    )
                                    next.Command = "snapshot"
                                    req = next
                                    snapshotPending = true
                                }
                            }
                        }
                    }
                }
                if let m = req {
                    if m.DelayMs > 0 {
                        delayed = m
                        due = Stopwatch.GetTimestamp() + int64(m.DelayMs) * Stopwatch.Frequency / 1000L
                        m.DelayMs = 0
                    } else {
                        if m.Command == "profiler.start" {
                            lock gate {
                                snapshotsEnabled = false
                            }
                        }
                        await output.WriteLineAsync(m.Raw == "" ? RequestLine(m.Command, m.Payload) : m.Raw)
                    }
                }
            }
        } catch (err Exception) {
            lock gate {
                if stopRequested || !Object.ReferenceEquals(stream, pipe) {
                    return
                }
                state = DiagnosticConnectionState.Faulted
            }
            Enqueue(errMsg(err.Message))
            pipe.Dispose()
        }
    }

    private func RequestLine(command string, payload string) string {
        reqSeq++
        let id = "goo-devtools-" + reqSeq.ToString(DevToolsTheme.Inv)
        if command == "snapshot" || command == "tree.snapshot" {
            lock gate {
                snapshotReqId = id
            }
        }
        return DiagnosticWire.WriteRequest(id, command, payload)
    }

    private func UpdateCapabilities(msg DiagnosticMessage) {
        if msg.CapabilitiesText == "" {
            return
        }
        lock gate {
            var next = capabilities
            for v in msg.CapabilitiesText.Split(",", StringSplitOptions.RemoveEmptyEntries) {
                switch v.Trim().ToLowerInvariant() {
                    case "tree", "tree.snapshot": {
                        next.TreeSnapshots = true
                    }
                    case "tree.delta", "deltas": next.TreeDeltas = true
                    case "properties": next.Properties = true
                    case "layout": next.Layout = true
                    case "events": next.Events = true
                    case "logs", "log": next.Logs = true
                    case "runtime-overrides", "override": next.RuntimeOverrides = true
                    case "capture", "capture.rgba8", "screenshots": next.Screenshots = true
                    case "input", "input-trace": next.InputTrace = true
                    case "accessibility": next.Accessibility = true
                    case "source-navigation": next.SourceNavigation = true
                    case "hot-reload": next.HotReload = true
                    case "profiler.trace.v1": next.ProfilerTrace = true
                    default: { }
                }
            }
            if next.TreeSnapshots {
                next.TreeDeltas = true
            }
            capabilities = next
        }
    }

    private func Enqueue(msg DiagnosticMessage) {
        var disc Stream?
        lock gate {
            pendingBytes += int64(msg.Raw.Length + msg.Payload.Length) * 2L
            if pendingBytes > 16L * 1024L * 1024L {
                state = DiagnosticConnectionState.Faulted
                stopRequested = true
                disc = stream
                pending.Clear()
                pendingBytes = 0L
                pending.Enqueue(errMsg("Diagnostics pending-message budget exceeded"))
            } else {
                pending.Enqueue(msg)
            }
        }
        disc?.Dispose()
        Signal()
    }

    private func Signal() {
        var cb Action?
        lock gate {
            cb = wake
        }
        cb?.Invoke()
    }
}

class DiagnosticDisconnectedTransport : DiagnosticTransport {
    private let endpoint DiagnosticEndpoint = DiagnosticEndpoint{
        ProcessName: "No live target",
        PipeName: "discovery pending",
        Protocol: DiagnosticProtocolVersion(1, 0),
        Transport: "disconnected",
        DescriptorPath: "",
        ApplicationName: "",
        WindowTitle: "",
        StartedAt: "",
    }
    private var wake Action?

    prop State DiagnosticConnectionState {
        get -> DiagnosticConnectionState.Disconnected
    }
    prop Endpoint DiagnosticEndpoint {
        get -> endpoint
    }
    prop Capabilities DiagnosticCapabilities {
        get -> DiagnosticCapabilities{}
    }
    prop IsSample bool {
        get -> false
    }

    func Connect() bool -> false

    func Disconnect() { }

    func Poll() List[DiagnosticMessage] -> List[DiagnosticMessage]()

    func Send(message DiagnosticMessage) bool -> false

    func SetWake(callback Action?) {
        wake = callback
    }
}

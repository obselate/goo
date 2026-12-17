package GooDevTools

import System
import System.Collections.Generic
import System.Globalization
import System.IO
import System.Text.Json
import System.Text.Json.Serialization

internal partial class ProfilerTrace {
    internal const FileLimit int64 = 256L * 1024L * 1024L
    private const EventLimit int32 = 524288
    private const NameLimit int32 = 4096
    private const ArgumentLimit int32 = 65536

    internal func SaveFile(path string) {
        if Active {
            throw InvalidOperationException("Stop recording before exporting a trace")
        }
        let dest = Path.GetFullPath(path)
        let tmp = dest + "." + Guid.NewGuid().ToString("N") + ".tmp"
        try {
            {
                using let stream = FileStream(tmp, FileMode.CreateNew, FileAccess.Write, FileShare.None)
                using let w = Utf8JsonWriter(stream)
                let opts = RecordOptions()
                let tracks = [Records.Count]int32
                let names = List[string]()
                for lane in Lanes {
                    lane.Prepare(Records)
                    let byTh = Dictionary[uint64, List[List[int64]]]()
                    let tNums = Dictionary[uint64, List[int32]]()
                    for idx in lane.Records {
                        let r = Records[idx]
                        let th = r.Thread ?? 0uL
                        if !byTh.TryGetValue(th, out var stacks) {
                            stacks = List[List[int64]]()
                            byTh.Add(th, stacks)
                            tNums.Add(th, List[int32]())
                        }
                        var slot = 0
                        if IsSlice(r) {
                            while slot < stacks.Count {
                                let st = stacks[slot]
                                while st.Count > 0 && st[st.Count - 1] <= r.Ticks {
                                    st.RemoveAt(st.Count - 1)
                                }
                                if st.Count == 0 || r.EndTicks <= st[st.Count - 1] {
                                    break
                                }
                                slot++
                            }
                        }
                        if slot == stacks.Count {
                            stacks.Add(List[int64]())
                            let win = lane.Window == "" ? "" : WindowName(lane.Window) + " · "
                            names.Add("$win${lane.Name}" + (slot == 0 ? "" : " · overlap ${slot + 1}"))
                            tNums[th].Add(names.Count)
                        }
                        tracks[idx] = tNums[th][slot]
                        if IsSlice(r) {
                            stacks[slot].Add(r.EndTicks)
                        }
                    }
                }
                let writeMetaName = (kind string, th int32, name string) -> {
                    WriteHeader(w, "M", kind, th, -1L)
                    w.WritePropertyName("args")
                    w.WriteStartObject()
                    w.WriteString("name", name)
                    w.WriteEndObject()
                    w.WriteEndObject()
                }
                w.WriteStartObject()
                w.WriteString("displayTimeUnit", "ms")
                w.WritePropertyName("traceEvents")
                w.WriteStartArray()
                writeMetaName("process_name", 0, Process == "" ? "Imported Chrome trace" : "Goo profiler · $Process")
                for i in 0 ... names.Count {
                    writeMetaName("thread_name", i + 1, names[i])
                }
                let flowIds = Dictionary[string, int64]()
                var flowSerial = 0L
                for idx in 0 ... Records.Count {
                    let r = Records[idx]
                    let ctr = r.FloatingValue ?? (r.Value == nil ? nil : float64(r.Value ?? 0uL))
                    let gpu = r.Source.StartsWith("vulkan.timestamp", DevToolsTheme.Ord)
                    let value = gpu ? (r.GpuNs == nil ? nil : float64(r.GpuNs ?? 0uL)) : ctr
                    var ph = IsSlice(r) ? "X" : (r.Kind == "counter" || gpu) && value != nil ? "C" : "i"
                    var cat = r.Source
                    var flowId = 0L
                    var binding = ""
                    if r.Source == "chrome.flow" {
                        using let orig = JsonDocument.Parse(r.Chrome)
                        let fl = orig.RootElement[0]
                        ph = Text(fl, "ph")
                        cat = Text(fl, "cat")
                        let key = "${r.Window}:$cat:" + Text(fl, "id")
                        if !flowIds.TryGetValue(key, out flowId) {
                            flowSerial++
                            flowId = flowSerial
                            flowIds.Add(key, flowId)
                        }
                        binding = Text(fl, "bp")
                    }
                    let name = gpu
                    ? GpuStage(r.Event) + (r.GpuNs == nil ? " · ${r.Source}" : " elapsed (ns)")
                    + " / device ${r.Device} generation ${r.DeviceGeneration}"
                    : ph == "C" ? names[tracks[idx] - 1] : EventName(r)
                    WriteHeader(w, ph, name, tracks[idx], r.Ticks)
                    if ph == "X" {
                        w.WriteNumber("dur", Microseconds(r.EndTicks - r.Ticks))
                    }
                    if ph == "i" {
                        w.WriteString("s", "t")
                    }
                    w.WriteString("cat", cat)
                    if flowId > 0L {
                        w.WriteNumber("id", flowId)
                    }
                    if binding != "" {
                        w.WriteString("bp", binding)
                    }
                    w.WritePropertyName("args")
                    w.WriteStartObject()
                    if ph == "C" {
                        w.WriteNumber(gpu ? "elapsed_ns" : r.Unit == "" ? "value" : r.Unit, value ?? 0.0)
                    } else {
                        w.WriteString("source", r.Source)
                        w.WriteString("validity", r.Validity)
                        w.WriteString("sequence", r.Sequence.ToString(DevToolsTheme.Inv))
                        let opt = (k string, v uint64?) -> {
                            if let n = v {
                                w.WriteString(k, n.ToString(DevToolsTheme.Inv))
                            }
                        }
                        let uKeys = "submissionId resourceId parentId pumpId gpuElapsedNs payloadBytes requirementBytes".Split(
                            ' '
                        )
                        let uVals = []uint64? {
                            r.Submission,
                            r.Resource,
                            r.Parent,
                            r.Pump,
                            r.GpuNs,
                            r.Payload,
                            r.Requirement,
                        }
                        for i in 0 ... uKeys.Length {
                            opt(uKeys[i], uVals[i])
                        }
                        if !r.Source.StartsWith("chrome.", DevToolsTheme.Ord) {
                            w.WriteNumber("result", r.Result)
                        }
                        w.WriteString("unit", r.Unit)
                        if r.ResourceKind != nil {
                            w.WriteString("resourceKind", ResourceName(r.ResourceKind))
                        }
                        if r.Owner != nil {
                            w.WriteString("ownerKind", OwnerName(r.Owner))
                        }
                        if r.Chrome != "" {
                            w.WritePropertyName("original")
                            using let orig = JsonDocument.Parse(r.Chrome)
                            orig.RootElement.WriteTo(w)
                        }
                    }
                    w.WriteEndObject()
                    w.WritePropertyName("goo")
                    JsonSerializer.Serialize[ProfilerRecord](w, r, opts)
                    w.WriteEndObject()
                }
                let subs = Dictionary[string, int32]()
                let resMap = Dictionary[uint64, int32]()
                let emitFlow = (prev int32, cur int32) -> {
                    flowSerial++
                    WriteFlow(w, flowSerial, prev, cur, tracks)
                }
                for idx in 0 ... Records.Count {
                    let r = Records[idx]
                    if !IsSlice(r) || r.EndTicks <= r.Ticks {
                        continue
                    }
                    if let sub = r.Submission {
                        let key = "${r.Device}:${r.DeviceGeneration}:${sub.ToString(DevToolsTheme.Inv)}"
                        if subs.TryGetValue(key, out var prev) {
                            emitFlow(prev, idx)
                        }
                        subs[key] = idx
                    }
                    if let parent = r.Parent {
                        if resMap.TryGetValue(parent, out var prev) {
                            emitFlow(prev, idx)
                        }
                    }
                    if let res = r.Resource {
                        resMap[res] = idx
                    }
                }
                w.WriteEndArray()
                w.WritePropertyName("goo")
                w.WriteStartObject()
                let meta = []string{
                    "format",
                    "goo.profiler/1",
                    "traceId",
                    Id,
                    "frequency",
                    Frequency.ToString(DevToolsTheme.Inv),
                    "originTicks",
                    Origin.ToString(DevToolsTheme.Inv),
                    "nextSeq",
                    Next.ToString(DevToolsTheme.Inv),
                    "lastSequence",
                    LastSequence.ToString(DevToolsTheme.Inv),
                    "endTicks",
                    End.ToString(DevToolsTheme.Inv),
                    "dropped",
                    Dropped.ToString(DevToolsTheme.Inv),
                    "state",
                    State,
                    "reason",
                    Reason,
                    "process",
                    Process,
                    "devices",
                    Devices,
                }
                var mi = 0
                while mi < meta.Length {
                    w.WriteString(meta[mi], meta[mi + 1])
                    mi += 2
                }
                w.WriteBoolean("partial", Partial)
                w.WriteBoolean("budgetFull", BudgetFull)
                let wp = (n string, fn Action) -> {
                    w.WritePropertyName(n)
                    fn()
                }
                wp("phaseNames", () -> JsonSerializer.Serialize[List[string]](w, Phases))
                wp("ownerKinds", () -> JsonSerializer.Serialize[List[string]](w, Owners))
                wp("resourceKinds", () -> JsonSerializer.Serialize[List[string]](w, Resources))
                wp("deviceIds", () -> JsonSerializer.Serialize[List[uint64]](w, DeviceIds, opts))
                wp("windowNames", () -> JsonSerializer.Serialize[Dictionary[string, string]](w, WindowNames))
                wp("threadNames", () -> JsonSerializer.Serialize[Dictionary[uint64, string]](w, ThreadNames))
                wp("start", () -> w.WriteRawValue(StartMetadata))
                w.WriteEndObject()
                w.WriteEndObject()
                w.Flush()
                if stream.Length > FileLimit {
                    throw InvalidOperationException("Trace export exceeds the 256 MiB file limit")
                }
            }
            File.Move(tmp, dest, true)
        } finally {
            if File.Exists(tmp) {
                File.Delete(tmp)
            }
        }
    }

    private func WriteHeader(w Utf8JsonWriter, phase string, name string, thread int32, ticks int64) {
        w.WriteStartObject()
        w.WriteString("ph", phase)
        w.WriteString("name", name)
        w.WriteNumber("pid", 1)
        w.WriteNumber("tid", thread)
        if ticks >= 0L {
            w.WriteNumber("ts", Microseconds(ticks))
        }
    }

    private func Microseconds(ticks int64) float64 -> float64(ticks) * 1000000.0 / float64(Frequency)

    private func WriteFlow(w Utf8JsonWriter, id int64, first int32, last int32, tracks[]int32) {
        if Records[first].Ticks > Records[last].Ticks || tracks[first] == tracks[last] {
            return
        }
        for isEnd in[]bool{false, true} {
            let idx = isEnd ? last : first
            WriteHeader(w, isEnd ? "f" : "s", "Goo correlation", tracks[idx], Records[idx].Ticks)
            w.WriteString("cat", "goo.correlation")
            w.WriteNumber("id", id)
            if isEnd {
                w.WriteString("bp", "e")
            }
            w.WriteEndObject()
        }
    }

    internal func WindowName(id string) string {
        if !WindowNames.TryGetValue(id, out var title) {
            return "Window " + id
        }
        var ord = 0
        for p in WindowNames {
            if p.Value == title {
                ord++
            }
            if p.Key == id {
                break
            }
        }
        return ord > 1 ? "$title #$ord" : title
    }

    shared {
        private func check(cond bool, msg string) {
            if !cond {
                throw InvalidDataException(msg)
            }
        }

        private func RecordOptions() JsonSerializerOptions -> JsonSerializerOptions{
            IncludeFields: true,
            NumberHandling: JsonNumberHandling.WriteAsString | JsonNumberHandling.AllowReadingFromString,
        }

        private func IsSlice(r ProfilerRecord) bool -> r.Kind == "duration" && r.GpuNs == nil
        && !r.Source.StartsWith("vulkan.timestamp", DevToolsTheme.Ord)
        && !r.Source.Contains("derived", DevToolsTheme.Ord)

        internal func GpuStage(id int32) string {
            let table = "316=Upload|318=Main|319=Effects|320=Offscreen|336=Frame|337=Clip|338=Primitive upload"
            let prefix = id.ToString(DevToolsTheme.Inv) + "="
            for e in table.Split('|') {
                if e.StartsWith(prefix, DevToolsTheme.Ord) {
                    return e.Substring(prefix.Length)
                }
            }
            return "GPU event " + id.ToString(DevToolsTheme.Inv)
        }

        internal func LoadFile(path string) ProfilerTrace {
            let file = FileInfo(path)
            check(
                (file.Attributes & (FileAttributes.Directory | FileAttributes.Device)) == 0 && file.Length > 0L,
                "Trace input must be a nonempty regular file"
            )
            using let stream = FileStream(path, FileMode.Open, FileAccess.Read, FileShare.Read)
            check(stream.Length <= FileLimit, "Trace file exceeds the 256 MiB limit")
            using let doc = JsonDocument.Parse(stream, JsonDocumentOptions{MaxDepth: 32})
            let root = doc.RootElement
            let events = root.ValueKind == JsonValueKind.Array ? root : root.GetProperty("traceEvents")
            check(
                events.ValueKind == JsonValueKind.Array && events.GetArrayLength() <= EventLimit,
                "Trace event array is invalid or exceeds 524288 events"
            )
            let trace = ProfilerTrace()
            if root.ValueKind == JsonValueKind.Object && root.TryGetProperty("goo", out var meta)
            && Text(meta, "format").StartsWith("goo.profiler/", DevToolsTheme.Ord) {
                check(Text(meta, "format") == "goo.profiler/1", "Unsupported Goo trace file version")
                trace.LoadGoo(meta, events)
            } else {
                trace.LoadChrome(events)
            }
            trace.FileName = Path.GetFileName(path)
            trace.PrepareLanes()
            return trace
        }

        private func CheckedText(root JsonElement, name string) string {
            let v = Text(root, name)
            check(v.Length <= NameLimit, "Trace field exceeds its size limit: " + name)
            return v
        }

        private func CheckedI64(root JsonElement, name string) int64 ->
        Int64.Parse(CheckedText(root, name), DevToolsTheme.Inv)

        private func ChromeNumber(root JsonElement, name string) float64 {
            check(
                root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number,
                "Chrome event requires a numeric " + name
            )
            let n = v.GetDouble()
            check(
                Double.IsFinite(n) && Math.Abs(n) <= 9000000000000000.0,
                "Chrome timestamp or duration is out of range"
            )
            return n
        }

        private func ChromeIdentity(root JsonElement, name string) {
            let v = CheckedText(root, name)
            check(
                v != "" && Int64.TryParse(v, NumberStyles.Integer, DevToolsTheme.Inv, out var _),
                "Chrome event requires an integer " + name
            )
        }
    }

    private func LoadGoo(meta JsonElement, events JsonElement) {
        Id = CheckedText(meta, "traceId")
        Frequency = CheckedI64(meta, "frequency")
        Origin = CheckedI64(meta, "originTicks")
        Next = CheckedI64(meta, "nextSeq")
        let last = CheckedI64(meta, "lastSequence")
        let end = CheckedI64(meta, "endTicks")
        Dropped = UInt64.Parse(CheckedText(meta, "dropped"), DevToolsTheme.Inv)
        State = CheckedText(meta, "state")
        Reason = CheckedText(meta, "reason")
        Process = CheckedText(meta, "process")
        Devices = CheckedText(meta, "devices")
        Partial = meta.GetProperty("partial").GetBoolean()
        BudgetFull = meta.GetProperty("budgetFull").GetBoolean()
        check(
            Id != "" && Frequency > 0L && Frequency <= 1000000000000L && !Active
            && end >= 0L && end <= Int64.MaxValue / 1024L && Next >= last && last >= 0L,
            "Invalid or unfinished Goo trace metadata"
        )
        for key in "phaseNames ownerKinds resourceKinds".Split(' ') {
            let vals = meta.GetProperty(key)
            check(vals.GetArrayLength() <= 512, "Too many trace names")
            let dst = key == "phaseNames" ? Phases : key == "ownerKinds" ? Owners : Resources
            for v in vals.EnumerateArray() {
                let s = v.GetString() ?? ""
                check(s.Length <= NameLimit, "Trace name is too long")
                dst.Add(s)
            }
        }
        for v in meta.GetProperty("deviceIds").EnumerateArray() {
            check(DeviceIds.Count < 128, "Too many trace devices")
            DeviceIds.Add(UInt64.Parse(v.GetString() ?? "", DevToolsTheme.Inv))
        }
        for p in meta.GetProperty("windowNames").EnumerateObject() {
            let v = p.Value.GetString() ?? ""
            check(
                WindowNames.Count < 512 && p.Name.Length <= NameLimit && v.Length <= NameLimit,
                "Invalid trace window names"
            )
            WindowNames.Add(p.Name, v)
        }
        for p in meta.GetProperty("threadNames").EnumerateObject() {
            let v = p.Value.GetString() ?? ""
            check(ThreadNames.Count < 8192 && v.Length <= NameLimit, "Invalid trace thread names")
            ThreadNames.Add(UInt64.Parse(p.Name, DevToolsTheme.Inv), Intern(v))
        }
        StartMetadata = meta.GetProperty("start").GetRawText()
        check(StartMetadata.Length <= ArgumentLimit, "Trace start metadata is too large")
        RetainedBytes += int64(StartMetadata.Length) * 2L
        check(RetainedBytes <= BudgetBytes && strings.Count < 8192, "Imported metadata exceeds the retention budget")
        let opts = RecordOptions()
        for item in events.EnumerateArray() {
            if !item.TryGetProperty("goo", out var v) {
                continue
            }
            let r = v.Deserialize[ProfilerRecord](opts)
            check(r.Sequence > LastSequence, "Repeated or unordered imported record")
            LastSequence = r.Sequence
            ImportRecord(r)
        }
        check(
            LastSequence <= last && (BudgetFull || LastSequence == last) && End <= end,
            "Goo trace metadata does not match its records"
        )
        LastSequence = last
        End = end
    }

    private func ImportRecord(r ProfilerRecord) {
        for v in[]string{r.Kind ?? "", r.Window ?? "", r.Name ?? "", r.Source ?? "", r.Unit ?? "", r.Validity ?? "",} {
            check(v.Length <= NameLimit, "Imported trace label is too long")
        }
        let chromeLen = (r.Chrome ?? "").Length
        check(
            chromeLen <= ArgumentLimit && RetainedBytes + 1536L + int64(chromeLen) * 2L <= BudgetBytes
            && strings.Count < 8192,
            "Imported trace exceeds the 128 MiB retention budget"
        )
        check(r.FloatingValue == nil || Double.IsFinite(r.FloatingValue ?? 0.0), "Imported counter is not finite")
        switch r.Kind {
            case "duration",
            "instant",
            "counter",
            "resourcebaseline",
            "resourcelifecycle",
            "metadata",
            "gap",
            "end": { }
            case _: throw InvalidDataException("Unsupported Goo record kind")
        }
        Store(r)
    }

    private func LoadChrome(events JsonElement) {
        Id = Guid.NewGuid().ToString("N")
        State = "Complete"
        Frequency = 1000000000L
        Process = ""
        var origin = Double.PositiveInfinity
        let procNames = Dictionary[string, string]()
        let thNames = Dictionary[string, string]()
        for item in events.EnumerateArray() {
            let ph = CheckedText(item, "ph")
            ChromeIdentity(item, "pid")
            if ph != "M" {
                ChromeIdentity(item, "tid")
            }
            for k in[]string{"name", "cat"} {
                if item.TryGetProperty(k, out var lbl) {
                    check(lbl.ValueKind == JsonValueKind.String, "Chrome event label is not a string")
                }
                CheckedText(item, k)
            }
            if ph == "s" || ph == "t" || ph == "f" {
                check(CheckedText(item, "id") != "", "Chrome flow requires an id")
            }
            check(item.GetRawText().Length <= ArgumentLimit / 2, "Chrome event arguments are too large")
            if ph != "M" {
                origin = Math.Min(origin, ChromeNumber(item, "ts"))
            } else if item.TryGetProperty("args", out var args) {
                let pid = CheckedText(item, "pid")
                let name = CheckedText(args, "name")
                if Text(item, "name") == "process_name" {
                    procNames[pid] = name
                }
                if Text(item, "name") == "thread_name" {
                    thNames["$pid:" + CheckedText(item, "tid")] = name
                }
            }
        }
        if !Double.IsFinite(origin) {
            origin = 0.0
        }
        let chromeTicks = (el JsonElement) -> {
            let v = (ChromeNumber(el, "ts") - origin) * 1000.0
            check(v >= 0.0 && v < float64(Int64.MaxValue / 1024L), "Chrome timestamp span is out of range")
            return int64(Math.Round(v))
        }
        let threads = Dictionary[string, uint64]()
        let begins = Dictionary[string, List[JsonElement]]()
        var unsupported = 0
        for item in events.EnumerateArray() {
            let ph = Text(item, "ph")
            if ph == "M" {
                continue
            }
            let pid = CheckedText(item, "pid")
            let tid = CheckedText(item, "tid")
            let key = "$pid:$tid"
            let win = "chrome:$pid"
            let proc = procNames.GetValueOrDefault(pid, "Process") + " (pid $pid)"
            WindowNames[Intern(win)] = Intern(proc)
            if !threads.TryGetValue(key, out var th) {
                th = uint64(threads.Count + 1)
                threads.Add(key, th)
                ThreadNames[th] = Intern(thNames.GetValueOrDefault(key, "Thread $tid"))
            }
            check(
                RetainedBytes <= BudgetBytes && strings.Count < 8192,
                "Imported metadata exceeds the retention budget"
            )
            if ph == "B" {
                addList(begins, key, item)
                continue
            }
            let ticks = chromeTicks(item)
            var src = item
            var chrome = "[" + item.GetRawText() + "]"
            var end = ticks
            if ph == "E" {
                check(begins.TryGetValue(key, out var stack) && stack.Count > 0, "Unmatched Chrome end event")
                src = stack[stack.Count - 1]
                stack.RemoveAt(stack.Count - 1)
                check(ticks >= chromeTicks(src), "Chrome end precedes begin")
                chrome = "[" + src.GetRawText() + "," + item.GetRawText() + "]"
            } else if ph == "X" {
                let dur = ChromeNumber(item, "dur")
                check(dur >= 0.0 && dur * 1000.0 <= float64(Int64.MaxValue / 1024L - ticks), "Invalid Chrome duration")
                end = ticks + int64(Math.Round(dur * 1000.0))
            }
            let isFlow = ph == "s" || ph == "t" || ph == "f"
            var r = ProfilerRecord{
                Sequence: LastSequence + 1L,
                Kind: ph == "X" || ph == "E" ? "duration" : ph == "C" ? "counter" : "instant",
                Ticks: ph == "E" ? chromeTicks(src) : ticks,
                EndTicks: end,
                Window: win,
                Thread: th,
                Category: -1,
                Name: CheckedText(src, "name"),
                Source: "chrome." + (isFlow ? "flow" : CheckedText(src, "cat")),
                Unit: "",
                Validity: "imported",
                Chrome: chrome,
            }
            if ph == "C" {
                var count = 0
                for v in item.GetProperty("args").EnumerateObject() {
                    if v.Value.ValueKind != JsonValueKind.Number {
                        unsupported++
                        continue
                    }
                    let num = v.Value.GetDouble()
                    check(Double.IsFinite(num), "Chrome counter is not finite")
                    r.Name = "$proc / " + CheckedText(item, "name") + " / ${v.Name}"
                    r.FloatingValue = num
                    r.Chrome = count == 0 ? chrome : ""
                    r.Sequence = LastSequence + 1L
                    LastSequence = r.Sequence
                    ImportRecord(r)
                    count++
                }
                if count > 0 {
                    continue
                }
                r.Kind = "instant"
            }
            switch ph {
                case "M", "X", "E", "i", "I", "C", "s", "t", "f": { }
                case _: {
                    unsupported++
                    r.Name = "Unsupported $ph: ${r.Name}"
                }
            }
            LastSequence = r.Sequence
            ImportRecord(r)
        }
        for pair in begins {
            check(pair.Value.Count == 0, "Unmatched Chrome begin event")
        }
        Next = LastSequence
        if unsupported > 0 {
            Reason = "$unsupported unsupported Chrome events or counter arguments retained as generic data."
        }
    }
}

package GooDevTools

import System
import System.Collections.Generic
import System.Text.Json

internal data struct ProfilerRecord {
    var Sequence int64
    var Kind string
    var Ticks int64
    var EndTicks int64
    var Window string
    var Thread uint64?
    var Pump uint64?
    var Frame uint64?
    var Submission uint64?
    var Device uint64?
    var DeviceGeneration uint64?
    var Scene uint64?
    var Generation uint64?
    var ImageIndex uint64?
    var Event int32
    var Category int32
    var Resource uint64?
    var Parent uint64?
    var ResourceGeneration uint64?
    var ResourceKind uint64?
    var Owner uint64?
    var Result int32
    var Allocated uint64?
    var GcPauseTicks uint64?
    var Value uint64?
    var Value1 uint64?
    var GpuNs uint64?
    var Payload uint64?
    var Requirement uint64?
    var Placement uint64?
    var Block uint64?
    var Width uint64?
    var Height uint64?
    var X int64?
    var Y int64?
    var MemoryType uint64?
    var Heap uint64?
    var HeapFlags uint64?
    var Dedicated bool?
    var SampleTicks int64?
    var GcIndex int64?
    var Name string
    var Source string
    var Unit string
    var Validity string
    var FloatingValue float64?
    var Chrome string
}

internal class ProfilerLane {
    internal let Name string
    internal let Group string
    internal let Window string
    internal let Records List[int32] = List[int32]()
    internal var Dirty bool

    internal init(name string, group string, window string) {
        Name = name
        Group = group
        Window = window
    }

    internal func Prepare(records List[ProfilerRecord]) {
        if !Dirty {
            return
        }
        Records.Sort(
            (a int32, b int32) -> {
                let o = records[a].Ticks.CompareTo(records[b].Ticks)
                return o != 0 ? o : records[b].EndTicks.CompareTo(records[a].EndTicks)
            }
        )
        Dirty = false
    }
}

internal class ProfilerFrame {
    internal let Record int32
    internal let Phases[]int32
    internal let Ticks[]int64
    internal let Other int64
    internal var Wait int64

    internal init(record int32, phases[]int32, ticks[]int64, other int64) {
        Record = record
        Phases = phases
        Ticks = ticks
        Other = other
    }
}

internal partial class ProfilerTrace {
    internal const BudgetBytes int64 = 128L * 1024L * 1024L
    internal let Records List[ProfilerRecord] = List[ProfilerRecord]()
    internal let Lanes List[ProfilerLane] = List[ProfilerLane]()
    private let lanesByKey Dictionary[string, ProfilerLane] = Dictionary[string, ProfilerLane]()
    private let strings Dictionary[string, string] = Dictionary[string, string]()
    internal let Phases List[string] = List[string]()
    internal let Owners List[string] = List[string]()
    internal let Resources List[string] = List[string]()
    internal let DeviceIds List[uint64] = List[uint64]()
    internal let ResourceNames Dictionary[uint64, string] = Dictionary[uint64, string]()
    internal let ResourceReleased Dictionary[uint64, int64] = Dictionary[uint64, int64]()
    internal let ResourceRetired Dictionary[uint64, int64] = Dictionary[uint64, int64]()
    internal let ResourceInfo Dictionary[uint64, int32] = Dictionary[uint64, int32]()
    internal let ResourceCreated Dictionary[uint64, int64] = Dictionary[uint64, int64]()
    internal let PositiveOwners Dictionary[uint64, uint64] = Dictionary[uint64, uint64]()
    internal let WindowNames Dictionary[string, string] = Dictionary[string, string]()
    internal let ThreadNames Dictionary[uint64, string] = Dictionary[uint64, string]()
    internal let Frames List[ProfilerFrame] = List[ProfilerFrame]()
    internal let FramePhases List[string] = List[string]()
    internal let PumpGpu Dictionary[string, List[int32]] = Dictionary[string, List[int32]]()
    private let framePhaseIds Dictionary[string, int32] = Dictionary[string, int32]()
    private let pumpScopes Dictionary[string, List[int32]] = Dictionary[string, List[int32]]()
    internal let PumpFrames Dictionary[string, int32] = Dictionary[string, int32]()
    internal var StartMetadata string = "{}"
    internal var FileName string = ""
    internal var Id string = ""
    internal var State string = "Starting"
    internal var Reason string = ""
    internal var Process string = ""
    internal var Devices string = ""
    internal var Frequency int64 = 1L
    internal var Origin int64
    internal var Next int64
    internal var LastSequence int64
    internal var End int64
    internal var Dropped uint64
    internal var Partial bool
    internal var BudgetFull bool
    internal var Revision int32
    internal var RetainedBytes int64

    internal prop Active bool {
        get -> State == "Starting" || State == "Recording" || State == "Stopping"
    }

    internal func Start(root JsonElement) {
        Id = Text(root, "traceId")
        State = Text(root, "state")
        if Id == "" || Number(root, "schemaVersion") != 1uL {
            throw InvalidOperationException(
                State == "Busy" ? "Another client is recording this target" : "Unsupported profiler trace schema"
            )
        }
        Origin = I64(root, "originTicks")
        Frequency = I64(root, "frequency")
        if Frequency <= 0L {
            throw InvalidOperationException("Invalid profiler clock frequency")
        }
        Process = Text(root, "pid") + " / " + Text(root, "sessionId")
        let devNames = List[string]()
        for dev in root.GetProperty("devices").EnumerateArray() {
            devNames.Add(Text(dev, "name"))
            if let id = Number(dev, "id") {
                DeviceIds.Add(id)
            }
        }
        Devices = String.Join(", ", devNames)
        for p in[]string{"phaseNames", "ownerKinds", "resourceKinds"} {
            let dst = p == "phaseNames" ? Phases : p == "ownerKinds" ? Owners : Resources
            for item in root.GetProperty(p).EnumerateArray() {
                dst.Add(item.GetString() ?? "")
            }
        }
        Revision++
        StartMetadata = root.GetRawText()
        RetainedBytes += int64(StartMetadata.Length) * 2L
    }

    internal func Append(root JsonElement) {
        if Text(root, "traceId") != Id {
            throw InvalidOperationException("Trace identity changed")
        }
        for item in root.GetProperty("records").EnumerateArray() {
            let seq = I64(item, "seq")
            if seq <= LastSequence {
                throw InvalidOperationException("Repeated or unordered profiler record")
            }
            LastSequence = seq
            if BudgetFull {
                continue
            }
            if RetainedBytes + 1536L > BudgetBytes || strings.Count >= 8192 {
                BudgetFull = true
                Partial = true
                Reason = "UI trace budget reached. Recording stopped. The retained prefix is partial."
                continue
            }
            let ticks = I64(item, "ticks")
            let endText = Text(item, "endTicks")
            let ded = item.GetProperty("dedicated")
            Store(
                ProfilerRecord{
                    Sequence: seq,
                    Kind: Text(item, "kind"),
                    Ticks: ticks,
                    EndTicks: endText == "" ? ticks : Int64.Parse(endText, DevToolsTheme.Inv),
                    Window: Text(item, "windowId"),
                    Thread: Number(item, "threadId"),
                    Pump: Number(item, "pumpId"),
                    Frame: Number(item, "frameId"),
                    Submission: Number(item, "submissionId"),
                    Device: Number(item, "deviceId"),
                    DeviceGeneration: Number(item, "deviceGeneration"),
                    Scene: Number(item, "sceneVersion"),
                    Generation: Number(item, "generation"),
                    ImageIndex: Number(item, "imageIndex"),
                    Event: Int32.Parse(Text(item, "eventId"), DevToolsTheme.Inv),
                    Category: Int32.Parse(Text(item, "category"), DevToolsTheme.Inv),
                    Resource: Number(item, "resourceId"),
                    Parent: Number(item, "parentId"),
                    ResourceGeneration: Number(item, "resourceGeneration"),
                    ResourceKind: Number(item, "resourceKind"),
                    Owner: Number(item, "ownerKind"),
                    Result: item.GetProperty("result").GetInt32(),
                    Allocated: Number(item, "allocatedBytes"),
                    GcPauseTicks: Number(item, "gcPauseTicks"),
                    Value: Number(item, "value0"),
                    Value1: Number(item, "value1"),
                    GpuNs: Number(item, "gpuElapsedNs"),
                    Payload: Number(item, "payloadBytes"),
                    Requirement: Number(item, "requirementBytes"),
                    Placement: Number(item, "placementBytes"),
                    Block: Number(item, "blockBytes"),
                    Width: Number(item, "width"),
                    Height: Number(item, "height"),
                    X: Signed(item, "x"),
                    Y: Signed(item, "y"),
                    MemoryType: Number(item, "memoryType"),
                    Heap: Number(item, "heapIndex"),
                    HeapFlags: Number(item, "heapFlags"),
                    Dedicated: ded.ValueKind == JsonValueKind.Null ? nil : ded.GetBoolean(),
                    SampleTicks: Signed(item, "sampleTicks"),
                    GcIndex: Signed(item, "gcIndex"),
                    Name: Text(item, "name"),
                    Source: Text(item, "source"),
                    Unit: Text(item, "unit"),
                    Validity: Text(item, "validity"),
                }
            )
        }
        Next = I64(root, "nextSeq")
        State = Text(root, "state")
        Dropped = Number(root, "dropped") ?? 0uL
        Partial = Partial || root.GetProperty("partial").GetBoolean()
        PrepareLanes()
    }

    internal func Store(value ProfilerRecord) {
        if value.Ticks < 0L || value.EndTicks < value.Ticks {
            throw InvalidOperationException("Invalid profiler interval")
        }
        var r = value
        r.Kind = Intern(value.Kind ?? "")
        r.Window = Intern(value.Window ?? "")
        r.Name = Intern(value.Name ?? "")
        r.Source = Intern(value.Source ?? "")
        r.Unit = Intern(value.Unit ?? "")
        r.Validity = Intern(value.Validity ?? "")
        r.Chrome = value.Chrome ?? ""
        let idx = Records.Count
        Records.Add(r)
        RetainedBytes += 1536L + int64(r.Chrome.Length) * 2L
        End = Math.Max(End, r.EndTicks)
        if let res = r.Resource {
            if r.Name != "" {
                ResourceNames[res] = r.Name
            }
            if r.Kind == "resourcelifecycle" {
                switch r.Event {
                    case 203, 221, 121: ResourceReleased[res] = r.Ticks
                    case 202: ResourceRetired[res] = r.Ticks
                    case 200, 220, 120: ResourceCreated[res] = r.Ticks
                    case _: { }
                }
            }
            if !ResourceInfo.ContainsKey(res) || r.Parent != nil || r.Owner != nil {
                ResourceInfo[res] = idx
            }
        }
        if r.Kind == "counter" && r.Value != nil && r.Device != nil && r.Owner != nil
        && (r.Value ?? 0uL) > 0uL && (r.Owner ?? 0uL) < 8uL {
            let dev = r.Device ?? 0uL
            PositiveOwners[dev] = PositiveOwners.GetValueOrDefault(dev, 0uL) | (1uL << int32(r.Owner ?? 0uL))
        }
        AddLane(idx, r)
        if let pump = r.Pump {
            Attribute(idx, r, "${r.Window}:$pump")
        }
        if r.Kind == "gap" {
            Partial = true
        }
    }

    internal func PrepareLanes() {
        for lane in Lanes {
            if lane.Group == "Markers" || lane.Group == "Memory" {
                lane.Prepare(Records)
            }
        }
        Revision++
    }

    private func addList[V](dict Dictionary[string, List[V]], key string, item V) {
        if !dict.TryGetValue(key, out var list) {
            list = List[V]()
            dict.Add(key, list)
        }
        list.Add(item)
    }

    private func Attribute(index int32, r ProfilerRecord, key string) {
        if r.GpuNs != nil {
            addList(PumpGpu, key, index)
            return
        }
        if r.Kind != "duration" || r.Source == "cpu.instrumented"
        || r.Source.Contains("derived", DevToolsTheme.Ord)
        || r.Source.EndsWith("-observed", DevToolsTheme.Ord) {
            return
        }
        if r.Category == 0 && r.Event == 0 {
            AddFrame(index, r, key)
        } else if r.Category == 0 && PhaseName(r.Event) == "CapWait" {
            if PumpFrames.TryGetValue(key, out var frame) {
                Frames[frame].Wait += r.EndTicks - r.Ticks
            }
        } else {
            addList(pumpScopes, key, index)
        }
    }

    private func AddFrame(index int32, frame ProfilerRecord, key string) {
        let scopes = List[int32]()
        if pumpScopes.Remove(key, out var pending) {
            for item in pending {
                let r = Records[item]
                if r.Thread == frame.Thread && r.Ticks >= frame.Ticks && r.EndTicks <= frame.EndTicks {
                    scopes.Add(item)
                }
            }
        }
        scopes.Sort(
            (a int32, b int32) -> {
                let o = Records[a].Ticks.CompareTo(Records[b].Ticks)
                return o != 0 ? o : Records[b].EndTicks.CompareTo(Records[a].EndTicks)
            }
        )
        let totals = Dictionary[int32, int64]()
        let phases = List[int32]()
        let ends = List[int64]()
        var other = 0L
        var cursor = frame.Ticks
        let popCredit = () -> {
            let last = ends.Count - 1
            totals[phases[last]] += ends[last] - cursor
            cursor = ends[last]
            phases.RemoveAt(last)
            ends.RemoveAt(last)
        }
        for item in scopes {
            let r = Records[item]
            while ends.Count > 0 && ends[ends.Count - 1] <= r.Ticks {
                popCredit()
            }
            if ends.Count > 0 {
                totals[phases[phases.Count - 1]] += r.Ticks - cursor
            } else {
                other += r.Ticks - cursor
            }
            cursor = r.Ticks
            let name = r.Category == 0 ? PhaseName(r.Event) : r.Source
            if !framePhaseIds.TryGetValue(name, out var phase) {
                phase = FramePhases.Count
                FramePhases.Add(name)
                framePhaseIds.Add(name, phase)
            }
            phases.Add(phase)
            ends.Add(ends.Count > 0 ? Math.Min(r.EndTicks, ends[ends.Count - 1]) : r.EndTicks)
            if !totals.ContainsKey(phase) {
                totals.Add(phase, 0L)
            }
        }
        while ends.Count > 0 {
            popCredit()
        }
        other += frame.EndTicks - cursor
        let ids = List[int32](totals.Keys)
        ids.Sort()
        let ticks = [ids.Count]int64
        for i in 0 ... ids.Count {
            ticks[i] = totals[ids[i]]
        }
        PumpFrames[key] = Frames.Count
        Frames.Add(ProfilerFrame(index, ids.ToArray(), ticks, other))
    }

    internal func FirstFrame(tick int64) int32 {
        var lo = 0
        var hi = Frames.Count
        while lo < hi {
            let mid = lo + (hi - lo) / 2
            if tick > Records[Frames[mid].Record].EndTicks {
                lo = mid + 1
            } else {
                hi = mid
            }
        }
        return lo
    }

    private func AddLane(index int32, r ProfilerRecord) {
        let s = r.Source
        let sw = (p string) -> s.StartsWith(p, DevToolsTheme.Ord)
        let group = sw("vulkan.timestamp") ? "GPU"
        : r.Kind == "counter" ? "Memory"
        : r.Kind == "resourcebaseline" || r.Kind == "resourcelifecycle" || r.Resource != nil ? "Resources"
        : sw("submit.") || sw("present.") || sw("graphics.") || sw("vkQueue") ? "Queue"
        : sw("capture.") || s == "recording.stop" ? "Markers"
        : r.Category == 0 || sw("chrome.") || r.Kind == "duration" ? "CPU" : "Frames"
        let name = switch group {
            case "Memory": r.Name + (r.Owner == nil ? "" : " / " + OwnerName(r.Owner))
            + (r.Device == nil ? "" : " / device ${r.Device}")
            + (r.Heap == nil ? "" : " / heap ${r.Heap}")
            case "GPU": "GPU stages"
            case "Resources": ResourceLaneName(r)
            case "CPU": ThreadNames.TryGetValue(r.Thread ?? 0uL, out var title) ? title : "CPU thread ${r.Thread}"
            case "Queue": sw("present.") || s == "vkQueuePresentKHR" ? "Present" : "Submit"
            case "Markers": "Markers"
            case _: "Frame"
        }
        let win = group == "Frames" || group == "CPU" || group == "Queue" ? r.Window : ""
        let key = "$group:$name:$win"
        if !lanesByKey.TryGetValue(key, out var lane) {
            lane = ProfilerLane(name, group, win)
            lanesByKey.Add(key, lane)
            Lanes.Add(lane)
        }
        if lane.Records.Count > 0 {
            let last = Records[lane.Records[lane.Records.Count - 1]]
            lane.Dirty = lane.Dirty || last.Ticks > r.Ticks
            || (last.Ticks == r.Ticks && last.EndTicks < r.EndTicks)
        }
        lane.Records.Add(index)
    }

    private func ResourceLaneName(r ProfilerRecord) string {
        let kind = ResourceName(r.ResourceKind)
        if r.Owner != nil {
            return kind + " / " + OwnerName(r.Owner)
        }
        let table = "MemoryBlock=Allocator blocks|Font=Font files (CPU)|FontFace=Font faces"
        + "|ImageSource=Decoded images|Image=Image uploads|Shader=Shaders|Pipeline=Pipelines"
        + "|PipelineCache=Pipeline caches|Swapchain=Swapchain (WSI, estimated payload)"
        for entry in table.Split('|') {
            if entry.StartsWith(kind + "=", DevToolsTheme.Ord) {
                return entry.Substring(kind.Length + 1)
            }
        }
        return kind
    }

    internal func OwnerChain(record ProfilerRecord) string {
        let names = List[string]()
        var cur = record
        let seen = HashSet[uint64]()
        if cur.Owner != nil {
            names.Add(OwnerName(cur.Owner))
        }
        for _ in 0 ... 16 {
            guard let parent = cur.Parent else {
                break
            }
            if !seen.Add(parent) {
                break
            }
            if ResourceNames.TryGetValue(parent, out var name) && name != ""
            && !name.StartsWith("vulkan.", DevToolsTheme.Ord) {
                names.Add(name)
            }
            if !ResourceInfo.TryGetValue(parent, out var idx) {
                break
            }
            cur = Records[idx]
            if cur.Owner != nil {
                names.Add(OwnerName(cur.Owner))
            }
        }
        return String.Join(" ← ", names)
    }

    internal func EventName(r ProfilerRecord) string {
        if let res = r.Resource {
            return ResourceNames.TryGetValue(res, out var name) && name != ""
            && !name.StartsWith("vulkan.", DevToolsTheme.Ord) ? name : ResourceName(r.ResourceKind)
        }
        return r.Category == 0 && r.Source == "cpu.phase" ? PhaseName(r.Event)
        : r.Name != "" ? r.Name : r.Category == 0 ? PhaseName(r.Event) : r.Source
    }

    internal func PhaseName(i int32) string ->
    i >= 0 && i < Phases.Count ? Phases[i] : "Phase " + i.ToString(DevToolsTheme.Inv)

    internal func OwnerName(i uint64?) string ->
    i != nil && i < uint64(Owners.Count) ? Owners[int32(i)] : "Unknown owner"

    internal func ResourceName(i uint64?) string ->
    i != nil && i < uint64(Resources.Count) ? Resources[int32(i)] : "Resource"

    internal func Milliseconds(ticks int64) float64 -> float64(ticks) * 1000.0 / float64(Frequency)

    private func Intern(value string) string {
        if strings.TryGetValue(value, out var existing) {
            return existing
        }
        strings.Add(value, value)
        RetainedBytes += int64(value.Length) * 2L + 64L
        return value
    }

    shared {
        internal func Text(root JsonElement, name string) string {
            if !root.TryGetProperty(name, out var v) || v.ValueKind == JsonValueKind.Null {
                return ""
            }
            return v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : v.GetRawText()
        }

        internal func Number(root JsonElement, name string) uint64? {
            let v = Text(root, name)
            return v == "" ? nil : UInt64.Parse(v, DevToolsTheme.Inv)
        }

        private func I64(root JsonElement, name string) int64 -> Int64.Parse(Text(root, name), DevToolsTheme.Inv)

        private func Signed(root JsonElement, name string) int64? ->
        Text(root, name) == "" ? nil : Int64.Parse(Text(root, name), DevToolsTheme.Inv)
    }
}

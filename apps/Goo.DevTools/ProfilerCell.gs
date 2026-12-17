package GooDevTools

import Goo
import System
import System.Collections.Generic

internal data struct ProfilerTableRow(Cells[]string, Values[]float64, Id string) { }

internal data struct Profiler(
    Session DiagnosticSession,
    Owner Window?,
    Width float64,
    Trace ProfilerTrace?,
    Revision int32,
    State DiagnosticConnectionState,
    CanRecord bool,
    WindowCount int32
) { }

internal partial class ProfilerCell : Cell[Profiler] {
    protected override func PropsChanged(previous Profiler) {
        session = Props.Session
        owner = Props.Owner
        Refresh(Props.Width)
    }

    private const Pad float64 = 8.0
    private const Span float64 = 1000.0
    internal var session DiagnosticSession
    private var width float64 = 1400.0
    private var start int64
    private var end int64 = 1L
    private var selectionStart int64
    private var selectionEnd int64
    private var selected int32 = -1
    private var selectedFrame int32 = -1
    private var hovered int32 = -1
    private var hoverX float64
    private var pressX float64
    private var anchor int64
    private var selecting bool
    private var filterWindow string = ""
    private var follow bool = true
    private var allocationSamples bool
    private var traceRef ProfilerTrace?
    private var revision int32 = -1
    private var tab string = "Timers"
    private var sortColumn int32 = 3
    private var descending bool = true
    private var tableKey string = ""
    private var tableRows[]DevToolsGridRow = []DevToolsGridRow{}
    private var tableColumns[]DevToolsGridColumn = []DevToolsGridColumn{}
    private var columns[]int32 = []int32{}
    private var scale float64 = 1.0
    private let rects Dictionary[string, List[ProfilerRect]] = Dictionary[string, List[ProfilerRect]]()
    private var detailsWidth float64 = 380.0
    private var gutter float64

    internal func Refresh(value float64) {
        var changed = width != value
        width = value
        let traceChanged = !object.ReferenceEquals(traceRef, session.Profiler)
        traceRef = session.Profiler
        if let trace = session.Profiler {
            if traceChanged || revision != trace.Revision {
                revision = trace.Revision
                changed = true
                if follow {
                    let span = Math.Max(end - start, trace.Frequency * 2L)
                    end = Math.Max(1L, trace.End)
                    start = trace.Active ? Math.Max(0L, end - span) : 0L
                }
            }
        } else if traceChanged {
            revision = -1
            changed = true
        }
        if changed {
            rects.Clear()
            Rebuild()
        }
    }

    protected override func Build() Blob {
        let t = DevToolsTheme.Ink
        let sbGutter = t.Scrollbar.Thickness + t.Scrollbar.Inset
        if gutter != sbGutter {
            gutter = sbGutter
            rects.Clear()
        }
        let banner = (k string, tone DevToolsTone, txt string, live bool) -> Container{
            Key: k,
            FlexShrink: 0,
            Padding: Edges{Left: Pad, Right: Pad, Top: 4},
            dtBanner(tone, txt, live: live),
        }
        let children = List[Blob](){Toolbar(t)}
        if fileAction != "" {
            children.Add(FilePanel())
        }
        if fileStatus != "" && !fileStatus.StartsWith("Exported ", DevToolsTheme.Ord) {
            children.Add(banner("profiler-file-status", DevToolsTone.Danger, fileStatus, true))
        }
        let problem = Problem()
        if problem != "" {
            children.Add(banner("profiler-problem", DevToolsTone.Warning, problem, false))
        }
        if let trace = session.Profiler {
            children.AddRange([]Blob{Ruler(trace, t), Timing(trace, t), Legend(t), Analysis(trace, t)})
        } else {
            children.Add(
                dtFlex(
                    dtEmpty(
                        "No trace",
                        "Select Record, use the app, then select Stop.",
                        dtIcon("monitoring", 32, t.FaintTextColor)
                    ),
                    key: "profiler-empty"
                )
            )
        }
        return Column{
            Key: "profiler-panel",
            Width: DevToolsTheme.Full,
            Height: 0,
            MinHeight: 0,
            FlexGrow: 1,
            Children: children,
        }
    }

    private func Toolbar(t DevToolsTheme) Blob {
        let trace = session.Profiler
        let active = trace?.Active == true
        let idle = !active && !fileBusy
        let tool = (k string, icon string, tip string, fn Action, en bool, act bool) -> {
            let btn = dtIconBtn(
                dtIcon(icon, 18, act ? t.LinkColor : t.MutedTextColor),
                tip,
                () -> {
                    fn()
                    Rebuild()
                },
                key: k,
                active: act,
                disabled: !en
            )
            return owner == nil ? btn : dtTip("$k-tooltip", tip, btn)
        }
        let controls = List[Blob](){
            dtBtn(
                active ? "Stop" : "Record",
                () -> {
                    if active {
                        session.StopProfiler()
                    } else {
                        session.StartProfiler(allocationSamples)
                        clearSelection()
                        revision = -1
                        follow = true
                        rects.Clear()
                    }
                    Rebuild()
                },
                key: "profiler-record",
                leading: dtIcon(active ? "stop" : "fiber_manual_record", 18, t.DangerColor),
                disabled: fileBusy || session.State != DiagnosticConnectionState.Connected
                || !session.Capabilities.ProfilerTrace
            ),
            tool(
                "profiler-allocation-samples",
                "category",
                "Allocation types (10 s)",
                () -> {
                    allocationSamples = !allocationSamples
                },
                true,
                allocationSamples
            ),
            tool(
                "profiler-clear",
                "delete_sweep",
                "Clear",
                () -> {
                    session.ClearProfiler()
                    clearSelection()
                    tableRows = []DevToolsGridRow{}
                    tableKey = ""
                    rects.Clear()
                },
                idle && trace != nil,
                false
            ),
            tool("profiler-import", "file_open", "Import", () -> ShowFile("Import"), idle, false),
            tool(
                "profiler-export",
                "save",
                "Export",
                () -> ShowFile("Export"),
                idle && (trace?.Records.Count ?? 0) > 0,
                false
            ),
        }
        let opts = List[DevToolsOption](){DevToolsOption("all", "All windows")}
        if let tr = trace {
            for id in tr.WindowNames.Keys {
                opts.Add(DevToolsOption(id, WindowTitle(id)))
            }
        } else {
            for w in session.Windows {
                opts.Add(DevToolsOption(w.Id, WindowTitle(w.Id)))
            }
        }
        if opts.Count > 2 {
            controls.Add(
                dtSelect(
                    "profiler-window",
                    opts.ToArray(),
                    filterWindow == "" ? "all" : filterWindow,
                    (id string) -> {
                        filterWindow = id == "all" ? "" : id
                        tableKey = ""
                        rects.Clear()
                        Rebuild()
                    },
                    "Window",
                    180
                )
            )
        }
        controls.AddRange(
            []Blob{
                tool(
                    "profiler-fit",
                    "fit_screen",
                    "Fit",
                    () -> {
                        if let tr = session.Profiler {
                            start = 0L
                            end = Math.Max(1L, tr.End)
                            Changed()
                        }
                    },
                    trace != nil,
                    false
                ),
                tool(
                    "profiler-zoom-selection",
                    "zoom_in_map",
                    "Zoom to selection",
                    () -> {
                        start = selectionStart
                        end = selectionEnd
                        selectionStart = 0L
                        selectionEnd = 0L
                        Changed()
                    },
                    selectionEnd > selectionStart,
                    false
                ),
                tool("profiler-zoom-out", "zoom_out", "Zoom out", () -> Zoom(2.0, 0.5), trace != nil, false),
                tool("profiler-zoom-in", "zoom_in", "Zoom in", () -> Zoom(0.5, 0.5), trace != nil, false),
                tool(
                    "profiler-follow",
                    "last_page",
                    "Follow",
                    () -> {
                        follow = !follow
                    },
                    trace != nil,
                    follow
                ),
            }
        )
        if let cur = trace {
            let name = cur.FileName != "" ? "Imported " + cur.FileName
            : session.Endpoint.ApplicationName == "" ? "Target" : session.Endpoint.ApplicationName
            let pid = cur.Process.Split(" / ")[0]
            let status = "${cur.State} · ${cur.Records.Count} records · ${Time(cur, cur.End)} · $name"
            + (pid == "" ? "" : " (pid $pid)")
            + (fileStatus.StartsWith("Exported ", DevToolsTheme.Ord) ? " · " + fileStatus : "")
            let st = t.Txt(
                status,
                color: cur.Active ? t.DangerColor : t.MutedTextColor,
                ellipsis: true,
                align: TextAlign.Right,
                key: "profiler-status",
                grow: true
            )
            st.Margin = Edges{Left: Pad}
            controls.Add(st)
        }
        let bar = dtBar("profiler-toolbar", controls, padH: 8, padV: 8)
        bar.OverflowX = Overflow.Hidden
        return bar
    }

    private func clearSelection() {
        Select(-1)
        selectionStart = 0L
        selectionEnd = 0L
    }

    private func Problem() string {
        guard let trace = session.Profiler else {
            return session.State == DiagnosticConnectionState.Connected && !session.Capabilities.ProfilerTrace
            ? "Recording is not available for this target" : ""
        }
        let parts = List[string]()
        if trace.Reason != "" {
            parts.Add(trace.Reason)
        } else if trace.Partial {
            parts.Add("Partial trace")
        }
        if trace.Dropped > 0uL {
            parts.Add("${trace.Dropped} dropped")
        }
        return String.Join(" · ", parts)
    }

    private func WindowTitle(id string) string {
        if let trace = session.Profiler {
            if trace.WindowNames.ContainsKey(id) {
                return trace.WindowName(id)
            }
        }
        var title = "Window"
        for w in session.Windows {
            if w.Id == id {
                title = w.Title
            }
        }
        var same = 0
        for w in session.Windows {
            if w.Title == title {
                same++
            }
            if w.Id == id {
                break
            }
        }
        return same > 1 ? "$title #$same" : title
    }

    private func endSelection(e PointerEvent) {
        selecting = false
        e.ReleaseCapture()
    }

    private func Ruler(trace ProfilerTrace, t DevToolsTheme) Container {
        let target = float64(Math.Max(1L, end - start)) / 7.0
        let power = Math.Pow(10.0, Math.Floor(Math.Log10(target)))
        let norm = target / power
        let step = int64(Math.Max(1.0, (norm <= 1.0 ? 1.0 : norm <= 2.0 ? 2.0 : norm <= 5.0 ? 5.0 : 10.0) * power))
        let stepMs = trace.Milliseconds(step)
        let uScale = stepMs >= 1000.0 ? 0.001 : stepMs >= 1.0 ? 1.0 : 1000.0
        let unit = stepMs >= 1000.0 ? "s" : stepMs >= 1.0 ? "ms" : "µs"
        let dec = Math.Clamp(int32(Math.Ceiling(-Math.Log10(stepMs * uScale))), 0, 6)
        let bDec = Math.Clamp(int32(Math.Ceiling(-Math.Log10(stepMs / 1000.0))) + 2, 0, 9)
        let lbl = (k string, text string, left float64) -> {
            let x = t.Txt(text, color: t.MutedTextColor, mono: true, key: k)
            x.Position = PositionType.Absolute
            x.Left = left
            x.Top = 2
            return x
        }
        let ticks = List[Blob](){lbl(
                "ruler-base",
                (trace.Milliseconds(start) / 1000.0).ToString("F$bDec", DevToolsTheme.Inv) + " s",
                0
            ),
        }
        var tick = start + step
        while tick <= end {
            let x = X(tick)
            if x >= 100.0 && x < PlotWidth() - 60.0 {
                ticks.Add(
                    lbl(
                        "ruler-$tick",
                        "+${(trace.Milliseconds(tick - start) * uScale).ToString("F$dec", DevToolsTheme.Inv)} $unit",
                        x
                    )
                )
            }
            tick += step
        }
        return Container{
            Key: "profiler-ruler",
            Width: PlotWidth(),
            Height: 22,
            FlexShrink: 0,
            Margin: Edges{Left: Pad, Top: 4},
            Position: PositionType.Relative,
            Children: ticks,
            OnPointerDown: BeginSelection,
            OnPointerMove: MoveSelection,
            OnPointerUp: endSelection,
            OnPointerCancel: endSelection,
        }
    }

    private func FrameChart(trace ProfilerTrace, t DevToolsTheme) Container {
        let w = PlotWidth()
        if !rects.ContainsKey("other") {
            DrawFrames(trace, w)
        }
        let gc = GroupNames.Length
        let phaseLayers = [gc]List[ProfilerRect]
        for g in 0 ... gc {
            phaseLayers[g] = rects["phase$g"]
        }
        let (other, clipped, markers, budget) = (rects["other"], rects["clipped"], rects["markers"], rects["budget"])
        let hlRect = (frame int32) -> {
            let list = List[ProfilerRect]()
            if frame < 0 {
                return list
            }
            let first = Array.IndexOf(columns, frame)
            if first >= 0 {
                let last = Array.LastIndexOf(columns, frame)
                Rect(list, Math.Max(0.0, float64(first) - 1.0), 0, float64(last - first) + 3.0, Span)
            }
            return list
        }
        let (sel, selFrame, hovFrame) = (SelectionRect(w, Span), hlRect(selectedFrame), hlRect(hovered))
        let scaleTxt = t.Txt(
            Time(trace, int64(scale)),
            color: t.MutedTextColor,
            mono: true,
            key: "profiler-frame-scale"
        )
        scaleTxt.Position = PositionType.Absolute
        scaleTxt.Left = 6
        scaleTxt.Top = 4
        let shapes = List[Blob](){
            RectShape(
                (p Painter, size LayoutSize) -> {
                    let sy = size.Height / Span
                    DrawLayer(p, sel, t.AccentColor.WithOpacity(0.18), sy)
                    DrawLayer(p, selFrame, t.AccentColor.WithOpacity(0.35), sy)
                    DrawLayer(p, hovFrame, t.HoverColor, sy)
                    for g in 0 ... gc {
                        DrawLayer(p, phaseLayers[g], GroupColor(t, g), sy)
                    }
                    DrawLayer(p, other, t.FaintTextColor, sy)
                    DrawLayer(p, clipped, t.TextColor, sy)
                    DrawLayer(p, markers, t.AccentColor, sy)
                    DrawLayer(p, budget, t.WarningColor, sy)
                }
            ),
            scaleTxt,
        }
        if hovered >= 0 && hovered < trace.Frames.Count && !selecting {
            shapes.Add(
                Tooltip(
                    "profiler-frame-tooltip",
                    framesHandle,
                    hoverX,
                    8,
                    t,
                    Breakdown(trace, trace.Frames[hovered], t, 8)
                )
            )
        }
        let frameAt = (x float64) -> {
            let col = int32(x)
            for d in 0 ... 7 {
                for c in[]int32{col - d, col + d} {
                    if c >= 0 && c < columns.Length && columns[c] >= 0 {
                        return columns[c]
                    }
                }
            }
            return -1
        }
        return timelinePlot(
            "profiler-frames",
            framesHandle,
            w,
            FramesHeight,
            "Frames",
            t,
            shapes,
            (e PointerEvent) -> {
                let frame = frameAt(e.Position.X)
                hoverX = e.Position.X
                if frame != hovered {
                    hovered = frame
                    Rebuild()
                }
            },
            () -> {
                if hovered >= 0 {
                    hovered = -1
                    Rebuild()
                }
            },
            (e PointerEvent) -> {
                let frame = frameAt(e.Position.X)
                if frame >= 0 {
                    Select(trace.Frames[frame].Record)
                    selectedFrame = frame
                    let r = trace.Records[selected]
                    selectionStart = r.Ticks
                    selectionEnd = Math.Max(r.Ticks + 1L, r.EndTicks)
                } else {
                    selectionStart = 0L
                    selectionEnd = 0L
                }
            },
            focusable: true
        )
    }

    private func DrawFrames(trace ProfilerTrace, w float64) {
        let count = Math.Max(1, int32(Math.Ceiling(w)))
        let best = [count]int32
        let longest = [count]int64
        Array.Fill(best, -1)
        let durs = List[int64]()
        for index in trace.FirstFrame(start) ... trace.Frames.Count {
            let r = trace.Records[trace.Frames[index].Record]
            if r.Ticks > end {
                break
            }
            if filterWindow != "" && r.Window != filterWindow {
                continue
            }
            let d = r.EndTicks - r.Ticks
            durs.Add(d)
            let left = Math.Clamp(int32(X(r.Ticks)), 0, count - 1)
            let right = Math.Clamp(int32(X(r.EndTicks)), left, count - 1)
            for col in left ... right + 1 {
                if best[col] < 0 || d > longest[col] {
                    best[col] = index
                    longest[col] = d
                }
            }
        }
        durs.Sort()
        let budgetTicks = trace.Frequency / 60L
        scale = Math.Max(
            1.15 * float64(budgetTicks),
            durs.Count == 0 ? 1.0 : Math.Max(
                1.0,
                Math.Min(float64(durs[durs.Count - 1]), 2.0 * float64(durs[int32(float64(durs.Count - 1) * 0.95)]))
            )
        )
        let builders = List[List[ProfilerRect]]()
        for _ in 0 ... GroupNames.Length {
            builders.Add(List[ProfilerRect]())
        }
        let other = List[ProfilerRect]()
        let clipped = List[ProfilerRect]()
        let stack = (list List[ProfilerRect], x float64, bw float64, bot float64, ticks int64) -> {
            let top = Math.Max(0.0, bot - float64(ticks) / scale * Span)
            if bot > top {
                Rect(list, x, top, bw, bot - top)
            }
            return top
        }
        var col = 0
        while col < count {
            let idx = best[col]
            var next = col + 1
            while next < count && best[next] == idx {
                next++
            }
            if idx >= 0 {
                let frame = trace.Frames[idx]
                let r = trace.Records[frame.Record]
                let x = float64(col)
                let bw = float64(next - col >= 4 ? next - col - 1 : next - col)
                var bot = Span
                for k in 0 ... frame.Phases.Length {
                    bot = stack(
                        builders[Math.Max(0, GroupOf(trace.FramePhases[frame.Phases[k]]))],
                        x,
                        bw,
                        bot,
                        frame.Ticks[k]
                    )
                }
                stack(other, x, bw, bot, frame.Other)
                if float64(r.EndTicks - r.Ticks) > scale {
                    Rect(clipped, x, 0, bw, 12)
                }
            }
            col = next
        }
        let markers = List[ProfilerRect]()
        for lane in trace.Lanes {
            if lane.Group != "Markers" {
                continue
            }
            for idx in lane.Records {
                let tick = trace.Records[idx].Ticks
                if tick >= start && tick <= end {
                    Rect(markers, Math.Min(w - 2.0, X(tick)), 0, 2, 60)
                }
            }
        }
        let budget = List[ProfilerRect]()
        Rect(budget, 0, Span - float64(budgetTicks) / scale * Span, w, Span / FramesHeight)
        rects["budget"] = budget
        for g in 0 ... builders.Count {
            rects["phase$g"] = builders[g]
        }
        rects["other"] = other
        rects["clipped"] = clipped
        rects["markers"] = markers
        columns = best
    }

    private func Legend(t DevToolsTheme) Blob {
        let items = List[Blob]()
        let add = (name string, color Color) -> items.Add(
            Row{
                Key: "legend-" + name,
                AlignItems: AlignItems.Center,
                Gap: 5,
                Swatch(color),
                t.Txt(name, color: t.MutedTextColor, ellipsis: true, key: "label"),
            }
        )
        for g in 0 ... GroupNames.Length {
            add(GroupNames[g], GroupColor(t, g))
        }
        add("Frame, wait and other", t.FaintTextColor)
        add("Work per frame", t.AccentColor)
        add("Allocated per frame", t.WarningColor)
        return Row{
            Key: "profiler-legend",
            Width: DevToolsTheme.Full,
            FlexShrink: 0,
            FlexWrap: FlexWrap.Wrap,
            ColumnGap: 12,
            RowGap: 2,
            Padding: t.Pad(Pad, 6),
            Children: items,
        }
    }

    private func Breakdown(trace ProfilerTrace, frame ProfilerFrame, t DevToolsTheme, limit int32) List[Blob] {
        let r = trace.Records[frame.Record]
        let rows = List[Blob](){Segment("Frame", r.EndTicks - r.Ticks, nil, t, trace)}
        let order = List[int32]()
        for k in 0 ... frame.Phases.Length + 1 {
            order.Add(k)
        }
        let ticks = (k int32) -> k < frame.Phases.Length ? frame.Ticks[k] : frame.Other
        order.Sort((a int32, b int32) -> ticks(b).CompareTo(ticks(a)))
        for k in order.GetRange(0, Math.Min(limit, order.Count)) {
            if k == frame.Phases.Length {
                rows.Add(Segment("Other", frame.Other, t.FaintTextColor, t, trace))
            } else {
                let phase = trace.FramePhases[frame.Phases[k]]
                rows.Add(Segment(LaneTitle(phase), frame.Ticks[k], GroupColor(t, GroupOf(phase)), t, trace))
            }
        }
        if frame.Wait > 0L {
            rows.Add(Segment("Wait", frame.Wait, Color.Transparent, t, trace))
        }
        return rows
    }

    private func Segment(name string, ticks int64, color Color?, t DevToolsTheme, trace ProfilerTrace) Blob {
        let items = List[Blob]()
        if let sw = color {
            items.Add(Swatch(sw))
        }
        items.Add(
            t.Txt(
                name,
                color: color == nil ? t.TextColor : t.MutedTextColor,
                weight: color == nil ? 600 : 400,
                ellipsis: true,
                grow: true
            )
        )
        items.Add(t.Txt(Time(trace, ticks), mono: true))
        return Row{
            Key: "segment-" + name,
            Height: 20,
            FlexShrink: 0,
            AlignItems: AlignItems.Center,
            Gap: 6,
            Children: items,
        }
    }

    private func Analysis(trace ProfilerTrace, t DevToolsTheme) Blob {
        PrepareTable(trace)
        let note = "Scopes that start in the selection or view. — : no data in the trace."
        + " GPU timers have no start time and are not drawn."
        let tabNames = "Timers Phases Memory Types Resources".Split(' ')
        let tabs = [tabNames.Length]DevToolsTabItem
        for i in 0 ... tabNames.Length {
            tabs[i] = DevToolsTabItem("profiler-tab-" + tabNames[i], tabNames[i])
        }
        let summary = Column{
            Key: "profiler-summary",
            Width: DevToolsTheme.Full,
            Height: DevToolsTheme.Full,
            MinWidth: 0,
            dtTabs(
                "profiler-tabs",
                tabs,
                "profiler-tab-" + tab,
                (id string) -> {
                    tab = id.Substring(13)
                    sortColumn = ([]int32{3, 2, 0, 1, 4})[Math.Max(0, Array.IndexOf(tabNames, tab))]
                    descending = tab != "Memory"
                    tableKey = ""
                    Rebuild()
                },
                "Summary"
            ),
            dtDataGrid(
                tab,
                tableColumns,
                tableRows,
                "c$sortColumn",
                descending,
                (id string) -> {
                    let col = Int32.Parse(id.Substring(1), DevToolsTheme.Inv)
                    descending = col == sortColumn ? !descending : false
                    sortColumn = col
                    tableKey = ""
                    Rebuild()
                },
                selected >= 0 ? "profiler-event-$selected" : "",
                (id string) -> {
                    if id.StartsWith("profiler-event-", DevToolsTheme.Ord) {
                        if let cur = session.Profiler {
                            SelectRecord(cur, Int32.Parse(id.Substring(15), DevToolsTheme.Inv))
                        }
                    }
                },
                tab == "Types" ? dtEmpty(
                    "No allocation samples",
                    "Turn on Allocation types in the toolbar, then record."
                ) : nil,
                tab
            ),
            Container{
                Key: "profiler-timers-note",
                Display: tab == "Timers" ? Display.Flex : Display.None,
                Padding: t.Pad(Pad, 4),
                t.Txt(note, color: t.MutedTextColor, ellipsis: true, key: "note"),
            },
        }
        let content Blob = if selected >= 0 && selected < trace.Records.Count {
            let detW = Math.Clamp(detailsWidth, 260.0, Math.Max(260.0, width - 520.0))
            let detailsPane = Column{
                Key: "profiler-details",
                Width: DevToolsTheme.Full,
                Height: DevToolsTheme.Full,
                OverflowY: Overflow.Scroll,
                ScrollbarY: t.Scrollbar,
                Padding: Edges{Left: Pad, Right: Pad, Top: 4},
                Children: Details(trace, t),
            }
            dtSplit(
                "profiler-split",
                summary,
                detailsPane,
                Math.Max(260.0, width - detW),
                260,
                260,
                "Resize details",
                (v float64) -> {
                    detailsWidth = Math.Clamp(width - v, 260.0, Math.Max(260.0, width - 520.0))
                    Rebuild()
                },
                "profiler-details-divider"
            )
        } else {
            summary
        }
        return Row{
            Key: "profiler-analysis",
            Width: DevToolsTheme.Full,
            Height: 0,
            MinHeight: 180,
            FlexGrow: 1,
            BorderWidth: Edges{Top: 1},
            BorderColor: t.BorderColor,
            content,
        }
    }

    private func scopeName(trace ProfilerTrace, r ProfilerRecord, gpu bool) string {
        let name = gpu ? "GPU " + ProfilerTrace.GpuStage(r.Event) : LaneTitle(trace.EventName(r))
        return filterWindow == "" && trace.WindowNames.Count > 1 && r.Window != ""
        ? WindowTitle(r.Window) + " / " + name : name
    }

    private func PrepareTable(trace ProfilerTrace) {
        let (lo, hi) = selectionEnd > selectionStart ? (selectionStart, selectionEnd) : (start, end)
        let key = "${trace.Id}:${trace.Revision}:$lo:$hi:$filterWindow:$tab:$sortColumn$descending"
        if tableKey == key {
            return
        }
        tableKey = key
        let rows = List[ProfilerTableRow]()
        let names = switch tab {
            case "Timers": []string{"Name", "Count", "Inclusive", "Exclusive", "Allocated", "Self allocated"}
            case "Phases": "Name Count Total p50 p99 Max Alloc".Split(' ')
            case "Memory": "Counter Start End Change Peak".Split(' ')
            case "Types": []string{"Type", "Samples", "Sampled bytes", "Status"}
            case _: "Start Duration Kind Name Bytes Owner Result".Split(' ')
        }
        switch tab {
            case "Timers": TimersTable(trace, lo, hi, rows)
            case "Phases": PhasesTable(trace, lo, hi, rows)
            case "Types": {
                for i in 0 ... trace.Records.Count {
                    let r = trace.Records[i]
                    let k = "profiler-event-$i"
                    if (r.Name == "allocation.samples" || r.Name == "allocation.types")
                    && r.Validity == "unavailable" {
                        rows.Add(ProfilerTableRow([]string{r.Source, "", "", "Unavailable"}, []float64{0, 0, 0, 0}, k))
                    } else if r.Source == "GCAllocationTick_V4 samples" {
                        rows.Add(
                            ProfilerTableRow(
                                []string{
                                    r.Name,
                                    (r.Value ?? 0uL).ToString(),
                                    Bytes(float64(r.Value1 ?? 0uL)),
                                    "Sampled"
                                },
                                []float64{0, float64(r.Value ?? 0uL), float64(r.Value1 ?? 0uL), 0},
                                k
                            )
                        )
                    }
                }
            }
            case "Memory": MemoryTable(trace, lo, hi, rows)
            case _: ResourcesTable(trace, lo, hi, rows)
        }
        let numeric = tab == "Resources" ? sortColumn == 0 || sortColumn == 1 || sortColumn == 4 || sortColumn == 6
        : sortColumn != 0 && !(tab == "Types" && sortColumn == 3)
        rows.Sort(
            (a ProfilerTableRow, b ProfilerTableRow) -> {
                let o = numeric ? a.Values[sortColumn].CompareTo(b.Values[sortColumn])
                : String.Compare(a.Cells[sortColumn], b.Cells[sortColumn], DevToolsTheme.Ord)
                return descending ? -o : o
            }
        )
        let gridRows = [rows.Count]DevToolsGridRow
        for row in 0 ... rows.Count {
            let vals = Dictionary[string, string]()
            for col in 0 ... names.Length {
                vals["c$col"] = rows[row].Cells[col]
            }
            gridRows[row] = DevToolsGridRow(rows[row].Id, rows[row].Cells[0], vals)
        }
        tableRows = gridRows
        let gridCols = [names.Length]DevToolsGridColumn
        for col in 0 ... names.Length {
            let text = tab == "Resources" ? col == 3 || col == 5 : col == 0
            let num = tab == "Resources" ? col == 0 || col == 1 || col == 4
            : col != 0 && !(tab == "Types" && col == 3)
            gridCols[col] = DevToolsGridColumn(
                "c$col",
                names[col],
                text ? 0.0 : num ? 120.0 : 110.0,
                text ? 120.0 : 56.0,
                text ? 1.0 : 0.0,
                num ? TextAlign.Right : TextAlign.Left,
                true
            )
        }
        tableColumns = gridCols
    }

    private func PhasesTable(trace ProfilerTrace, lo int64, hi int64, rows List[ProfilerTableRow]) {
        let groups = Dictionary[string, List[int64]]()
        let allocs = Dictionary[string, List[int64]]()
        for r in trace.Records {
            let gpu = r.GpuNs != nil
            let skip = gpu ? r.Ticks < lo || r.Ticks >= hi
            : r.Kind != "duration" || r.Resource != nil || r.EndTicks <= lo || r.Ticks >= hi
            if skip || (filterWindow != "" && r.Window != "" && r.Window != filterWindow) {
                continue
            }
            let name = scopeName(trace, r, gpu)
            if !groups.TryGetValue(name, out var list) {
                list = List[int64]()
                groups[name] = list
                allocs[name] = List[int64]()
            }
            if gpu {
                list.Add(gpuTicks(trace, r))
                continue
            }
            let full = r.Ticks >= lo && r.EndTicks <= hi
            list.Add(full ? r.EndTicks - r.Ticks : -(Math.Min(hi, r.EndTicks) - Math.Max(lo, r.Ticks)) - 1L)
            allocs[name].Add(full && r.Allocated != nil ? int64(r.Allocated ?? 0uL) : -1L)
        }
        var reconcile = 0L
        var buildStyle = 0L
        for pair in groups {
            var total = 0L
            var maxD = 0L
            let durs = List[int64](pair.Value.Count)
            for v in pair.Value {
                let d = v < 0L ? -v - 1L : v
                total += d
                maxD = Math.Max(maxD, d)
                if v >= 0L {
                    durs.Add(d)
                }
            }
            var alloc = 0L
            var meas = 0
            for v in allocs[pair.Key] {
                if v >= 0L {
                    alloc += v
                    meas++
                }
            }
            if pair.Key == "Reconcile" {
                reconcile += total
            }
            if pair.Key == "Build" || pair.Key == "StyleResolve" {
                buildStyle += total
            }
            let cnt = pair.Value.Count
            durs.Sort()
            let p50 = durs.Count == 0 ? -1L : durs[(durs.Count - 1) / 2]
            let p99 = durs.Count == 0 ? -1L : durs[int32(Math.Ceiling(float64(durs.Count) * 0.99)) - 1]
            let aStr = pair.Key.StartsWith("GPU ", DevToolsTheme.Ord) ? ""
            : (meas == 0 ? "—" : Bytes(float64(alloc))) + (meas < cnt ? " *" : "")
            rows.Add(
                ProfilerTableRow(
                    []string{
                        pair.Key,
                        cnt.ToString(),
                        Time(trace, total),
                        p50 < 0L ? "partial" : Time(trace, p50),
                        p99 < 0L ? "partial" : Time(trace, p99),
                        Time(trace, maxD),
                        aStr,
                    },
                    []float64{
                        0,
                        float64(cnt),
                        float64(total),
                        float64(p50),
                        float64(p99),
                        float64(maxD),
                        meas == 0 ? -1.0 : float64(alloc),
                    },
                    "summary-row-" + pair.Key
                )
            )
        }
        if reconcile > 0L {
            let diff = Math.Max(0L, reconcile - buildStyle)
            rows.Add(
                ProfilerTableRow(
                    []string{"Diff (derived)", "", Time(trace, diff), "", "", "", ""},
                    []float64{0, 0, float64(diff), 0, 0, 0, -1},
                    "summary-row-Diff (derived)"
                )
            )
        }
    }

    private func MemoryTable(trace ProfilerTrace, lo int64, hi int64, rows List[ProfilerTableRow]) {
        for lane in trace.Lanes {
            if lane.Group != "Memory" {
                continue
            }
            var initV float64?
            var endV float64?
            var peak float64?
            var unit = ""
            for off in 0 ... lane.Records.Count {
                let r = trace.Records[lane.Records[off]]
                if r.Ticks > hi {
                    break
                }
                unit = lane.Name.StartsWith("managed.allocated", DevToolsTheme.Ord) ? "bytes/s" : r.Unit
                let v = SeriesValue(trace, lane, off)
                if r.Ticks <= lo || initV == nil {
                    initV = v
                }
                endV = v
                if r.Ticks >= lo {
                    if let s = v {
                        peak = Math.Max(peak ?? s, s)
                    }
                }
            }
            peak = peak ?? initV
            let delta float64? = initV != nil && endV != nil ? endV - initV : nil
            let title = LaneTitle(lane.Name)
            rows.Add(
                ProfilerTableRow(
                    []string{
                        title,
                        OptVal(initV, unit),
                        OptVal(endV, unit),
                        delta == nil ? "—" : (delta > 0.0 ? "+" : "") + Value(delta, unit),
                        OptVal(peak, unit),
                    },
                    []float64{0, initV ?? -1, endV ?? -1, delta ?? -1, peak ?? -1},
                    "summary-row-" + title
                )
            )
        }
    }

    private func ResourcesTable(trace ProfilerTrace, lo int64, hi int64, rows List[ProfilerTableRow]) {
        for index in 0 ... trace.Records.Count {
            let r = trace.Records[index]
            if r.Resource == nil || r.Ticks < lo || r.Ticks > hi {
                continue
            }
            let kind = trace.ResourceName(r.ResourceKind)
            let bytes = r.Payload ?? r.Requirement
            let id = r.Resource ?? 0uL
            var dur = r.EndTicks - r.Ticks
            var durTxt = Time(trace, dur)
            if r.Kind != "duration" {
                if trace.ResourceRetired.TryGetValue(id, out var ret)
                || trace.ResourceReleased.TryGetValue(id, out ret) {
                    let cr = trace.ResourceCreated.TryGetValue(id, out var ticks) ? ticks : 0L
                    dur = Math.Max(0L, ret - cr)
                    durTxt = (trace.ResourceCreated.ContainsKey(id) ? "" : "≥ ") + Time(trace, dur)
                } else {
                    dur = Math.Max(0L, trace.End - r.Ticks)
                    durTxt = "live"
                }
            }
            var name = trace.EventName(r)
            if name == kind {
                if let w = r.Width {
                    if let h = r.Height {
                        name = "${w}×$h " + kind.ToLowerInvariant()
                    }
                } else if let sz = bytes {
                    name = Bytes(float64(sz)) + " " + kind.ToLowerInvariant()
                }
            }
            rows.Add(
                ProfilerTableRow(
                    []string{
                        Time(trace, r.Ticks),
                        durTxt,
                        kind,
                        name,
                        bytes == nil ? "—" : Bytes(float64(bytes)),
                        trace.OwnerChain(r),
                        Result(r),
                    },
                    []float64{
                        float64(r.Ticks),
                        float64(dur),
                        0,
                        0,
                        bytes == nil ? -1 : float64(bytes),
                        0,
                        float64(r.Result),
                    },
                    "profiler-event-$index"
                )
            )
        }
    }

    private func Details(trace ProfilerTrace, t DevToolsTheme) List[Blob] {
        let r = trace.Records[selected]
        let rows = List[Blob]()
        let add = (k string, v string) -> rows.Add(Detail(k, v, t))
        let addU = (k string, v uint64?) -> {
            if let n = v {
                add(k, n.ToString())
            }
        }
        let addB = (k string, v uint64?) -> {
            if let b = v {
                add(k, Bytes(float64(b)))
            }
        }
        if selectedFrame >= 0 && selectedFrame < trace.Frames.Count
        && trace.Frames[selectedFrame].Record == selected {
            rows.AddRange(Breakdown(trace, trace.Frames[selectedFrame], t, Int32.MaxValue))
            if trace.PumpGpu.TryGetValue("${r.Window}:${r.Pump}", out var gpu) {
                for idx in gpu {
                    let s = trace.Records[idx]
                    rows.Add(
                        Segment(
                            "GPU " + ProfilerTrace.GpuStage(s.Event),
                            gpuTicks(trace, s),
                            Color.Transparent,
                            t,
                            trace
                        )
                    )
                }
            }
        } else {
            let hdr = t.Txt(ScopeTitle(trace, r), size: t.FontSize, weight: 600, wrap: true)
            hdr.Padding = Edges{Top: 4, Bottom: 4}
            rows.Add(hdr)
            add("Duration", r.GpuNs != nil ? TimeNs(float64(r.GpuNs ?? 0uL)) : Time(trace, r.EndTicks - r.Ticks))
        }
        add("Start", (trace.Milliseconds(r.Ticks) / 1000.0).ToString("F4", DevToolsTheme.Inv) + " s")
        if let pause = r.GcPauseTicks {
            add("GC pause", (float64(pause) / 10000.0).ToString("F3", DevToolsTheme.Inv) + " ms")
        }
        if r.Window != "" {
            add("Window", WindowTitle(r.Window))
        }
        addU("Pump", r.Pump)
        addU("Frame", r.Frame)
        addU("Submission", r.Submission)
        add("Result", Result(r))
        if let res = r.Resource {
            add("Kind", trace.ResourceName(r.ResourceKind))
            let owner = trace.OwnerChain(r)
            if owner != "" {
                add("Owner", owner)
            }
            add("Resource", "$res · generation ${r.ResourceGeneration}")
            if r.Width != nil && r.Height != nil {
                add("Dimensions", "${r.Width} × ${r.Height}")
            }
            addB("Payload", r.Payload)
            addB("Requirement", r.Requirement)
            addB("Placement", r.Placement)
            addB("Block", r.Block)
            if let f = r.HeapFlags {
                add("Heap", (f & 1uL) != 0uL ? "Device-local" : "Host-visible")
            }
            if let d = r.Dedicated {
                add("Dedicated", d ? "Yes" : "No")
            }
            if trace.ResourceRetired.TryGetValue(res, out var ret) {
                add("Retired", Time(trace, ret))
            }
            if trace.ResourceReleased.TryGetValue(res, out var rel) {
                add("Released", Time(trace, rel))
            }
        }
        if r.Kind == "counter" {
            if let v = r.FloatingValue {
                add("Value", Value(v, r.Unit))
            } else if let v = r.Value {
                add("Value", Value(float64(v), r.Unit))
            }
            if r.Source != "" {
                add("Source", r.Source)
            }
            if let s = r.SampleTicks {
                add("Sample age", Time(trace, Math.Max(0L, r.Ticks - s)))
            }
        }
        if r.Chrome != "" {
            add("Chrome event", r.Chrome)
        }
        addB("Allocated", r.Allocated)
        if r.X != nil && r.Y != nil {
            add("Damage origin", "${r.X}, ${r.Y}")
        }
        addU("Scene", r.Scene)
        return rows
    }

    private func SeriesValue(trace ProfilerTrace, lane ProfilerLane, off int32) float64? {
        let r = trace.Records[lane.Records[off]]
        if let v = r.FloatingValue {
            return v
        }
        guard let v = r.Value else {
            return nil
        }
        if !lane.Name.StartsWith("managed.allocated.total", DevToolsTheme.Ord) {
            return float64(v)
        }
        if off == 0 {
            return nil
        }
        let prev = trace.Records[lane.Records[off - 1]]
        guard let before = prev.Value else {
            return nil
        }
        return r.Ticks <= prev.Ticks || v < before ? nil
        : float64(v - before) * float64(trace.Frequency) / float64(r.Ticks - prev.Ticks)
    }

    private func Select(index int32) {
        selected = index
        selectedFrame = -1
    }

    private func SelectRecord(trace ProfilerTrace, index int32) {
        Select(index)
        let r = trace.Records[index]
        selectionStart = r.Ticks
        selectionEnd = Math.Max(r.Ticks + 1L, r.EndTicks)
        let pad = Math.Max(trace.Frequency / 1000L, (selectionEnd - selectionStart) / 4L)
        start = Math.Max(0L, selectionStart - pad)
        end = selectionEnd + pad
        Changed()
    }

    private func BeginSelection(e PointerEvent) {
        if e.Button != PointerButton.Primary {
            return
        }
        e.Capture()
        selecting = true
        anchor = Tick(e.Position.X)
    }

    private func MoveSelection(e PointerEvent) {
        if !selecting {
            return
        }
        let tick = Tick(e.Position.X)
        Select(-1)
        selectionStart = Math.Min(anchor, tick)
        selectionEnd = Math.Max(anchor, tick)
        Rebuild()
    }

    private func Keys(e KeyEvent) bool {
        switch e.Key {
            case Key.Equal, Key.KeypadAdd: Zoom(0.5, 0.5)
            case Key.Minus, Key.KeypadSubtract: Zoom(2.0, 0.5)
            case Key.Left, Key.Right: Pan(e.Key == Key.Left ? -0.1 : 0.1)
            case Key.Escape: {
                clearSelection()
                tableKey = ""
                Rebuild()
            }
            case _: {
                return false
            }
        }
        e.PreventDefault()
        return true
    }

    private func Pan(amount float64) {
        let span = end - start
        start = Math.Max(0L, start + int64(float64(span) * amount))
        end = start + span
        Changed()
    }

    private func Zoom(factor float64, fraction float64) {
        let span = Math.Max(1L, int64(float64(end - start) * factor))
        let center = start + int64(float64(end - start) * fraction)
        start = Math.Max(0L, center - int64(float64(span) * fraction))
        end = start + span
        Changed()
    }

    private func Changed() {
        follow = false
        hovered = -1
        rects.Clear()
        tableKey = ""
        Rebuild()
    }

    private func PlotWidth() float64 -> Math.Max(100.0, width - 2.0 * Pad - gutter)

    private func X(tick int64) float64 -> float64(tick - start) / float64(Math.Max(1L, end - start)) * PlotWidth()

    private func Tick(x float64) int64 ->
    start + int64(Math.Clamp(x / PlotWidth(), 0.0, 1.0) * float64(end - start))

    private func ScopeTitle(trace ProfilerTrace, r ProfilerRecord) string {
        let name = trace.EventName(r)
        return r.Name != "" && r.Name != name ? LaneTitle(name) + " · " + r.Name : LaneTitle(name)
    }

    shared {
        private let laneTitles Dictionary[string, string] = buildLaneTitles()

        private func buildLaneTitles() Dictionary[string, string] {
            let dict = Dictionary[string, string](StringComparer.Ordinal)
            let raw = "vkQueueSubmit2=Queue submit call|vkQueuePresentKHR=Queue present call"
            + "|submit.enqueue=Submit enqueue|submit.completion-observed=Submit completion"
            + "|submit.prepare-to-observed=Submit prepare to completion|present.enqueue=Present enqueue"
            + "|present.completion-observed=Present completion"
            + "|present.prepare-to-observed=Present prepare to completion|cpu.instrumented=Instrumented CPU"
            + "|command.record=Command recording|upload.prepare=Upload preparation"
            + "|graphics.completion-observed=Graphics completion|NativeResize=Native resize"
            + "|CapWait=Wait for next frame|Swapchain=Swapchain recreation|DeviceIdle=Device idle"
            + "|ClipAtlas=Clip atlas replacement|LayerCollect=Layer collection|LayerCreate=Layer creation"
            + "|managed.heap.estimate=Managed heap (estimate)|managed.allocated.total=Managed allocation rate"
            + "|managed.committed.last_gc=Managed committed (last GC)|managed.heap.last_gc=Managed heap (last GC)"
            + "|managed.fragmented.last_gc=Managed fragmented (last GC)|process.rss=Process RSS"
            + "|process.pss=Process PSS|driver.heap.usage.estimate=Driver heap usage (estimate)"
            + "|driver.heap.budget=Driver heap budget|vulkan.blocks=Allocator blocks"
            for entry in raw.Split('|') {
                let p = entry.Split('=')
                dict[p[0]] = p[1]
            }
            return dict
        }

        private func gpuTicks(trace ProfilerTrace, r ProfilerRecord) int64 ->
        int64(float64(r.GpuNs ?? 0uL) * float64(trace.Frequency) / 1000000000.0)

        private func LaneTitle(name string) string {
            let slash = name.IndexOf(" /", DevToolsTheme.Ord)
            let counter = slash < 0 ? name : name.Substring(0, slash)
            var suffix = slash < 0 ? "" : name.Substring(slash)
            let dev = suffix.IndexOf(" / device ", DevToolsTheme.Ord)
            if dev >= 0 {
                let heap = suffix.IndexOf(" / heap ", DevToolsTheme.Ord)
                suffix = suffix.Substring(0, dev) + (heap >= 0 ? suffix.Substring(heap) : "")
            }
            suffix = suffix.Replace(" / heap ", " · heap ")
            let title = laneTitles.TryGetValue(counter, out var mapped) ? mapped
            : counter.StartsWith("vulkan.live.", DevToolsTheme.Ord) ? "GPU live " + counter.Substring(12)
            : counter.StartsWith("vulkan.retired.", DevToolsTheme.Ord)
            ? "GPU retired " + counter.Substring(15)
            : counter.Replace(".", " ")
            return title + suffix
        }

        private func Result(r ProfilerRecord) string -> r.Kind == "resourcebaseline" ? "Live before recording"
        : r.Category == 0 && r.Event == 0
        ? (r.Result == 1 ? "Rendered" : r.Result == 2 ? "Deferred" : r.Result < 0 ? "Failed" : "Skipped")
        : r.Validity != "" ? r.Validity
        : r.Result == 0 ? "Success" : r.Result.ToString(DevToolsTheme.Inv)

        private func PhaseColor(t DevToolsTheme, phase int32) Color {
            let s = t.SeriesPalette
            let color = s[phase % s.Length]
            let round = phase / s.Length
            return round == 0 ? color : Color.Lerp(
                color,
                round % 2 == 1 ? Color.Black : Color.White,
                Math.Min(0.8, 0.35 * float64((round + 1) / 2))
            )
        }

        private func Swatch(color Color) Container ->
        Container{Width: 9, Height: 9, FlexShrink: 0, BorderRadius: 2, BackgroundColor: color}

        private func Detail(label string, value string, t DevToolsTheme) Blob {
            let k = t.Txt(label, color: t.MutedTextColor, wrap: true)
            k.Width = Length.Percent(36)
            return Row{
                Key: "detail-" + label,
                Width: DevToolsTheme.Full,
                MinHeight: 24,
                FlexShrink: 0,
                AlignItems: AlignItems.Center,
                Gap: 8,
                k,
                t.Txt(value, wrap: true, grow: true),
            }
        }

        private func RectShape(draw Action[Painter, LayoutSize]) Shape -> Shape{
            Draw: draw,
            Position: PositionType.Absolute,
            Left: 0,
            Top: 0,
            Width: DevToolsTheme.Full,
            Height: DevToolsTheme.Full,
        }

        private func DrawLayer(p Painter, list List[ProfilerRect], color Color, scaleY float64 = 1.0) {
            if list.Count == 0 {
                return
            }
            p.Fill = color
            for r in list {
                p.Rect(r.X, r.Y * scaleY, r.W, r.H * scaleY, 0)
            }
        }

        private func Rect(list List[ProfilerRect], x float64, y float64, w float64, h float64) {
            list.Add(ProfilerRect(x, y, w, h))
        }

        private func fmtG3(v float64) string -> v.ToString("G3", DevToolsTheme.Inv)

        private func Time(trace ProfilerTrace, ticks int64) string ->
        TimeNs(float64(ticks) / float64(trace.Frequency) * 1000000000.0)

        private func TimeNs(ns float64) string -> ns >= 1000000000.0 ? fmtG3(ns / 1000000000.0) + " s"
        : ns >= 1000000.0 ? fmtG3(ns / 1000000.0) + " ms" : fmtG3(ns / 1000.0) + " µs"

        private func Bytes(v float64) string ->
        Math.Abs(v) >= 1073741824.0 ? fmtG3(v / 1073741824.0) + " GiB"
        : Math.Abs(v) >= 1048576.0 ? fmtG3(v / 1048576.0) + " MiB"
        : Math.Abs(v) >= 1024.0 ? fmtG3(v / 1024.0) + " KiB" : fmtG3(v) + " B"

        private func Value(v float64, unit string) string -> switch unit {
            case "bytes": Bytes(v)
            case "bytes/s": Bytes(v) + "/s"
            case "ns": TimeNs(v)
            case _: fmtG3(v) + " " + unit
        }

        private func OptVal(v float64?, unit string) string -> v != nil ? Value(v, unit) : "—"
    }
}

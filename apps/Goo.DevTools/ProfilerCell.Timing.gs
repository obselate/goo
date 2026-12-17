package GooDevTools

import Goo
import System
import System.Collections.Generic
import System.Threading

internal data struct ProfilerRect(X float64, Y float64, W float64, H float64) { }

internal data struct ProfilerBar(Record int32, Track int32, Depth int32, Left float64, Width float64) { }

internal partial class ProfilerCell {
    private const Row float64 = 18.0
    private const FramesHeight float64 = 88.0
    private const StripHeight float64 = 14.0
    private let scopes List[ProfilerScope] = List[ProfilerScope]()
    private let bars List[ProfilerBar] = List[ProfilerBar]()
    private let peaks Dictionary[string, float64] = Dictionary[string, float64]()
    private var nesting ProfilerNesting = ProfilerNesting([]ProfilerScope{}, 0)
    private var nestTrace string = ""
    private var nestRevision int32 = -1
    private var nestScanned int32
    private var nestBusy bool
    private var hoveredBar int32 = -1
    private var hoverY float64
    private let framesHandle ElementHandle = ElementHandle{}
    private let trackHandles[]ElementHandle = []ElementHandle{ElementHandle{}, ElementHandle{}, ElementHandle{}}

    private func timelinePlot(
        key string,
        handle ElementHandle,
        w float64,
        h float64,
        name string,
        t DevToolsTheme,
        shapes List[Blob],
        onHover Action[PointerEvent],
        onLeave Action,
        onClick Action[PointerEvent],
        focusable bool = false
    ) Container -> Container{
        Key: key,
        Handle: handle,
        Width: w,
        Height: h,
        FlexShrink: 0,
        Margin: Edges{Left: Pad},
        Position: PositionType.Relative,
        BackgroundColor: t.SunkenColor,
        BorderRadius: 4,
        Focusable: focusable,
        FocusStyle: focusable ? t.FocusRing() : nil,
        Accessibility: Accessibility{Role: AccessibilityRole.Group, Name: name},
        OnWheel: (e WheelEvent) -> {
            if e.Modifiers.HasCtrl {
                e.PreventDefault()
                Zoom(e.Delta.Y > 0.0 ? 0.8 : 1.25, Math.Clamp(e.Position.X / w, 0.0, 1.0))
            } else if e.Modifiers.HasShift {
                e.PreventDefault()
                Pan(e.Delta.Y > 0.0 ? -0.1 : 0.1)
            }
        },
        OnPointerDown: (e PointerEvent) -> {
            pressX = e.Position.X
            BeginSelection(e)
        },
        OnPointerMove: (e PointerEvent) -> {
            if selecting {
                if Math.Abs(e.Position.X - pressX) > 3.0 {
                    MoveSelection(e)
                }
                return
            }
            onHover(e)
        },
        OnPointerLeave: (_ PointerEvent) -> onLeave(),
        OnPointerUp: (e PointerEvent) -> {
            if !selecting {
                return
            }
            endSelection(e)
            if Math.Abs(e.Position.X - pressX) <= 3.0 {
                onClick(e)
            }
            tableKey = ""
            Rebuild()
        },
        OnPointerCancel: endSelection,
        OnKeyDown: focusable ? Keys : nil,
        Children: shapes,
    }

    private func Timing(trace ProfilerTrace, t DevToolsTheme) Blob {
        Nest(trace)
        if !rects.ContainsKey("tracks") {
            DrawTracks(trace, PlotWidth())
        }
        let items = List[Blob](){Lane(trace, t, "Frames", -1, FrameChart(trace, t))}
        for i in 0 ... TrackNames.Length {
            items.Add(Lane(trace, t, TrackNames[i], i, Track(trace, t, i)))
        }
        return Column{
            Key: "profiler-timing",
            Width: DevToolsTheme.Full,
            OverflowY: Overflow.Scroll,
            ScrollbarY: t.ScrollbarAlways,
            Gap: 4,
            Children: items,
        }
    }

    private func Lane(trace ProfilerTrace, t DevToolsTheme, name string, track int32, plot Container) Blob {
        let key = "strip$track"
        if !rects.ContainsKey(key + "a") {
            DrawStrips(trace, track, key)
        }
        let header = List[Blob](){t.Txt(name, weight: 600, wrap: true)}
        let mTxt = (k string, txt string) -> t.Txt(txt, color: t.MutedTextColor, ellipsis: true, key: k)
        if track < 0 {
            header.Add(mTxt("budget", "Line: ${Time(trace, trace.Frequency / 60L)} budget at 60 Hz"))
        } else {
            header.AddRange(
                []Blob{
                    Swatch(t.AccentColor),
                    mTxt("time", "Work per frame, max " + Time(trace, int64(peaks[key + "t"]))),
                }
            )
        }
        header.AddRange(
            []Blob{
                Swatch(t.WarningColor),
                mTxt(
                    "alloc",
                    peaks[key + "a"] < 0.0
                    ? "No allocation data" : "Allocated per frame, max " + Bytes(peaks[key + "a"])
                ),
            }
        )
        let strip = (sk string, c Color) -> {
            let layer = rects[sk]
            return Container{
                Key: sk,
                Width: PlotWidth(),
                Height: StripHeight,
                Margin: Edges{Left: Pad},
                Position: PositionType.Relative,
                HitTestSelf: false,
                RectShape((p Painter, _ LayoutSize) -> DrawLayer(p, layer, c)),
            }
        }
        let items = List[Blob](){Row{
                Height: Row,
                Margin: Edges{Left: Pad},
                AlignItems: AlignItems.Center,
                Gap: 6,
                Children: header
            },
        }
        if track >= 0 {
            items.Add(strip(key + "t", t.AccentColor))
        }
        items.Add(strip(key + "a", t.WarningColor))
        items.Add(plot)
        return Column{Key: "lane-" + name, FlexShrink: 0, Gap: 2, Children: items}
    }

    private func DrawStrips(trace ProfilerTrace, track int32, key string) {
        let w = PlotWidth()
        let time = List[float64]()
        let alloc = List[float64]()
        let lefts = List[float64]()
        let widths = List[float64]()
        var timePeak = 0.0
        var allocPeak = -1.0
        for index in trace.FirstFrame(start) ... trace.Frames.Count {
            let r = trace.Records[trace.Frames[index].Record]
            if r.Ticks > end {
                break
            }
            if filterWindow != "" && r.Window != filterWindow {
                continue
            }
            var ticks = r.EndTicks - r.Ticks
            var bytes = r.Allocated == nil ? -1L : int64(r.Allocated ?? 0uL)
            if track >= 0 {
                let has = nesting.FrameTotals.TryGetValue("$track:${r.Window}:${r.Pump}", out var tot)
                ticks = has ? tot[0] : 0L
                bytes = has ? tot[1] : -1L
            }
            let left = Math.Max(0.0, X(r.Ticks))
            lefts.Add(left)
            widths.Add(Math.Max(1.0, Math.Min(w, X(r.EndTicks)) - left))
            time.Add(float64(ticks))
            alloc.Add(float64(bytes))
            timePeak = Math.Max(timePeak, float64(ticks))
            allocPeak = Math.Max(allocPeak, float64(bytes))
        }
        let addBars = (vals List[float64], peak float64) -> {
            let outR = List[ProfilerRect]()
            for i in 0 ... lefts.Count {
                if vals[i] > 0.0 {
                    let h = Math.Max(1.0, vals[i] / peak * StripHeight)
                    Rect(outR, lefts[i], StripHeight - h, widths[i], h)
                }
            }
            return outR
        }
        rects[key + "t"] = addBars(time, timePeak)
        rects[key + "a"] = addBars(alloc, allocPeak)
        peaks[key + "t"] = timePeak
        peaks[key + "a"] = allocPeak
    }

    private func Track(trace ProfilerTrace, t DevToolsTheme, track int32) Container {
        let w = PlotWidth()
        let height = float64(nesting.TrackRows[track]) * Row
        let gc = GroupNames.Length + 1
        let fill = [gc]List[ProfilerRect]
        let edge = [gc]List[ProfilerRect]
        for g in 0 ... gc {
            fill[g] = rects["t${track}g$g"]
            edge[g] = rects["t${track}e$g"]
        }
        let lblStyle = Style{
            FontFamily: t.FontFamily,
            FontSize: 12,
            Color: t.TextColor,
            TextWrap: TextWrap.NoWrap,
            TextTrimming: TextTrimming.Ellipsis,
        }
        let sel = SelectionRect(w, height)
        let shapes = List[Blob](){RectShape(
                (p Painter, _ LayoutSize) -> {
                    DrawLayer(p, sel, t.AccentColor.WithOpacity(0.18))
                    for g in 0 ... gc {
                        let c = GroupColor(t, g - 1)
                        DrawLayer(p, fill[g], c.WithOpacity(0.45))
                        DrawLayer(p, edge[g], c)
                    }
                    var labels = 0
                    for bar in bars {
                        if bar.Track != track || bar.Width < 40.0 || labels >= 300 {
                            continue
                        }
                        labels++
                        let r = trace.Records[bar.Record]
                        let name = ScopeTitle(trace, r)
                        let txt = bar.Width >= 120.0 ? "$name  ${Time(trace, r.EndTicks - r.Ticks)}" : name
                        p.Text(
                            txt,
                            ElementRect(bar.Left + 4.0, float64(bar.Depth) * Row, bar.Width - 6.0, Row),
                            lblStyle
                        )
                    }
                }
            ),
        }
        if hoveredBar >= 0 && bars[hoveredBar].Track == track {
            let bar = bars[hoveredBar]
            shapes.Add(
                Container{
                    Key: "bar-hover",
                    Position: PositionType.Absolute,
                    Left: bar.Left,
                    Top: float64(bar.Depth) * Row + 1.0,
                    Width: Math.Max(2.0, bar.Width),
                    Height: Row - 2.0,
                    BorderWidth: 1,
                    BorderColor: t.FocusColor,
                    HitTestSelf: false,
                }
            )
            if !selecting {
                let r = trace.Records[bar.Record]
                let own = nesting.SelfAllocated[bar.Record]
                shapes.Add(
                    Tooltip(
                        "profiler-scope-tooltip",
                        trackHandles[bar.Track],
                        hoverX,
                        hoverY + 14.0,
                        t,
                        []Blob{
                            t.Txt(ScopeTitle(trace, r), size: t.FontSize, weight: 600, wrap: true),
                            Detail("Inclusive", Time(trace, r.EndTicks - r.Ticks), t),
                            Detail("Exclusive", Time(trace, Math.Max(0L, nesting.Exclusive[bar.Record])), t),
                            Detail("Allocated", r.Allocated == nil ? "No data" : Bytes(float64(r.Allocated ?? 0uL)), t),
                            Detail("Self allocated", own < 0L ? "No data" : Bytes(float64(own)), t),
                            Detail("Start", trace.Milliseconds(r.Ticks).ToString("F3", DevToolsTheme.Inv) + " ms", t),
                        }
                    )
                )
            }
        }
        let barAt = (x float64, y float64) -> {
            let depth = int32(y / Row)
            for i in 0 ... bars.Count {
                let b = bars[i]
                if b.Track == track && b.Depth == depth && x >= b.Left - 1.0 && x <= b.Left + b.Width + 1.0 {
                    return i
                }
            }
            return -1
        }
        return timelinePlot(
            "profiler-track-$track",
            trackHandles[track],
            w,
            height,
            TrackNames[track],
            t,
            shapes,
            (e PointerEvent) -> {
                let bar = barAt(e.Position.X, e.Position.Y)
                hoverX = e.Position.X
                hoverY = e.Position.Y
                if bar != hoveredBar {
                    hoveredBar = bar
                    Rebuild()
                }
            },
            () -> {
                if hoveredBar >= 0 {
                    hoveredBar = -1
                    Rebuild()
                }
            },
            (e PointerEvent) -> {
                let bar = barAt(e.Position.X, e.Position.Y)
                Select(bar >= 0 ? bars[bar].Record : -1)
                selectionStart = bar >= 0 ? trace.Records[selected].Ticks : 0L
                selectionEnd = bar >= 0 ? Math.Max(selectionStart + 1L, trace.Records[selected].EndTicks) : 0L
            }
        )
    }

    private func Tooltip(
        key string,
        anchor ElementHandle,
        x float64,
        y float64,
        t DevToolsTheme,
        children IList[Blob]
    ) Portal -> Portal{
        Key: key,
        Anchor: anchor,
        AnchorRect: ElementRect{X: x, Y: y},
        Placement: PortalPlacement.RightStart,
        Padding: t.Pad(14),
        Container{
            Width: 234,
            Padding: 8,
            Gap: 2,
            BackgroundColor: t.OverlayColor,
            BorderWidth: 1,
            BorderColor: t.BorderColor,
            BorderRadius: 6,
            BoxShadow: t.ElevationMd,
            HitTestSelf: false,
            Children: children,
        },
    }

    private func SelectionRect(w float64, h float64) List[ProfilerRect] {
        let list = List[ProfilerRect]()
        if selectionEnd > selectionStart && selectionEnd > start && selectionStart < end {
            let left = Math.Max(0.0, X(selectionStart))
            Rect(list, left, 0, Math.Max(1.0, Math.Min(w, X(selectionEnd)) - left), h)
        }
        return list
    }

    private func DrawTracks(trace ProfilerTrace, w float64) {
        bars.Clear()
        hoveredBar = -1
        let groups = GroupNames.Length + 1
        let edges = TrackNames.Length * groups
        let builders = List[List[ProfilerRect]]()
        for _ in 0 ... edges * 2 {
            builders.Add(List[ProfilerRect]())
        }
        let last = Dictionary[int32, int32]()
        for idx in nesting.Nested {
            let r = trace.Records[idx]
            if r.Ticks > end {
                break
            }
            if r.EndTicks < start || (filterWindow != "" && r.Window != filterWindow) {
                continue
            }
            let name = trace.EventName(r)
            let track = TrackOf(name)
            let depth = nesting.Depths[idx]
            let left = Math.Max(0.0, X(r.Ticks))
            let bw = Math.Max(1.0, Math.Min(w, X(r.EndTicks)) - left)
            let slot = track * 4096 + depth
            if bw <= 1.0 && last.TryGetValue(slot, out var prev) && int32(left) <= prev {
                continue
            }
            last[slot] = int32(left + bw)
            let si = track * groups + GroupOf(name) + 1
            let top = float64(depth) * Row + 1.0
            Rect(builders[si], left, top, bw > 3.0 ? bw - 1.0 : bw, Row - 2.0)
            Rect(builders[edges + si], left, top, Math.Min(2.0, bw), Row - 2.0)
            bars.Add(ProfilerBar(idx, track, depth, left, bw))
        }
        for k in 0 ... edges {
            rects["t${k / groups}g${k % groups}"] = builders[k]
            rects["t${k / groups}e${k % groups}"] = builders[edges + k]
        }
        rects["tracks"] = List[ProfilerRect]()
    }

    private func Nest(trace ProfilerTrace) {
        if nestTrace != trace.Id {
            nestTrace = trace.Id
            nestBusy = false
            nestRevision = -1
            nestScanned = 0
            scopes.Clear()
            nesting = ProfilerNesting([]ProfilerScope{}, 0)
        }
        if nestBusy || nestRevision == trace.Revision {
            return
        }
        nestRevision = trace.Revision
        let count = trace.Records.Count
        for idx in nestScanned ... count {
            let r = trace.Records[idx]
            if r.Kind == "duration" && r.Resource == nil && r.GpuNs == nil {
                let name = trace.EventName(r)
                scopes.Add(
                    ProfilerScope(
                        idx,
                        r.Ticks,
                        r.EndTicks,
                        name,
                        TrackOf(name),
                        r.Window,
                        r.Thread,
                        r.Pump,
                        r.Allocated == nil ? -1L : int64(r.Allocated ?? 0uL),
                        r.Source.EndsWith("-observed", DevToolsTheme.Ord)
                    )
                )
            }
        }
        nestScanned = count
        nestBusy = true
        let snap = scopes.ToArray()
        let token = Latest("nesting")
        go (
            () -> {
                try {
                    token.ThrowIfCancellationRequested()
                    let res = ProfilerNesting(snap, count)
                    Post(
                        () -> {
                            if !token.IsCancellationRequested {
                                nesting = res
                                nestBusy = false
                                rects.Clear()
                                tableKey = ""
                                Rebuild()
                            }
                        }
                    )
                } catch (_ OperationCanceledException) { } catch (err Exception) {
                    let msg = err.Message
                    Post(
                        () -> {
                            if !token.IsCancellationRequested {
                                nestBusy = false
                                fileStatus = msg
                                Rebuild()
                            }
                        }
                    )
                }
            }
        )()
    }

    private func TimersTable(trace ProfilerTrace, lo int64, hi int64, rows List[ProfilerTableRow]) {
        Nest(trace)
        let timers = Dictionary[string, []int64]()
        for idx in 0 ... trace.Records.Count {
            let r = trace.Records[idx]
            let gpu = r.GpuNs != nil
            if (!gpu && (idx >= nesting.Depths.Length || nesting.Depths[idx] < 0))
            || r.Ticks < lo || r.Ticks >= hi
            || (filterWindow != "" && r.Window != "" && r.Window != filterWindow) {
                continue
            }
            let name = scopeName(trace, r, gpu)
            if !timers.TryGetValue(name, out var t) {
                t = []int64{0, 0, 0, 0, 0, 0, gpu ? 1 : 0}
                timers[name] = t
            }
            t[0]++
            if gpu {
                t[1] += gpuTicks(trace, r)
                continue
            }
            if !nesting.Repeated[idx] {
                t[1] += r.EndTicks - r.Ticks
            }
            t[2] += Math.Max(0L, nesting.Exclusive[idx])
            if r.Allocated != nil {
                t[5]++
                if !nesting.Repeated[idx] {
                    t[3] += int64(r.Allocated ?? 0uL)
                }
                t[4] += Math.Max(0L, nesting.SelfAllocated[idx])
            }
        }
        for pair in timers {
            let t = pair.Value
            let gpu = t[6] == 1L
            let mark = t[5] > 0L && t[5] < t[0]? " *" : ""
            rows.Add(
                ProfilerTableRow(
                    []string{
                        pair.Key,
                        t[0].ToString(DevToolsTheme.Inv),
                        Time(trace, t[1]),
                        gpu ? "—" : Time(trace, t[2]),
                        t[5] == 0L ? "—" : Bytes(float64(t[3])) + mark,
                        t[5] == 0L ? "—" : Bytes(float64(t[4])) + mark,
                    },
                    []float64{
                        0,
                        float64(t[0]),
                        float64(t[1]),
                        gpu ? -1 : float64(t[2]),
                        t[5] == 0L ? -1 : float64(t[3]),
                        t[5] == 0L ? -1 : float64(t[4]),
                    },
                    "timer-" + pair.Key
                )
            )
        }
    }

    shared {
        private let GroupNames[]string = []string{
            "Input",
            "Build",
            "Layout",
            "Animation",
            "Paint",
            "GPU and present",
            "DevTools",
        }
        private let TrackNames[]string = []string{"UI thread", "GPU and present", "DevTools"}

        private func GroupOf(name string) int32 -> switch name {
            case "Frame", "CapWait": -1
            case "Events", "Input", "InputTree": 0
            case "Tree", "Reconcile", "Build", "Diff", "StyleResolve", "Virtualization": 1
            case "Layout": 2
            case "Motion", "Transitions": 3
            case "Render", "Paint", "LayerCollect", "LayerCreate", "ClipAtlas", "CanvasFlush": 4
            case "Diagnostics": 6
            case _: 5
        }

        private func TrackOf(name string) int32 -> GroupOf(name) < 5 ? 0 : GroupOf(name) - 4

        private func GroupColor(t DevToolsTheme, g int32) Color -> g < 0 ? t.FaintTextColor : PhaseColor(t, g)
    }
}

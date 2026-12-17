package GooDevTools

import Goo
import System
import System.Collections.Generic
import System.Globalization
import System.Threading

internal data struct TreeNodeMeta(
    KindLabel string,
    KeyLabel string,
    CellLabel string,
    PreviewText string,
    StatusTag string,
    StatusColor Color,
    IsCellBoundary bool,
    IsDimmed bool
) { }

class DevToolsCell : Cell {
    private let session DiagnosticSession
    private let collapsed HashSet[string] = HashSet[string]()
    private let collapsedSections HashSet[string] = HashSet[string]()
    private var showDefaults bool
    private const LayoutNames string =
    "width height minWidth minHeight maxWidth maxHeight flexBasis flexGrow flexShrink aspectRatio "
    + "position left top right bottom display flexDirection flexWrap justifyContent alignItems "
    + "alignSelf alignContent gap rowGap columnGap overflowX overflowY direction"
    private const StyleNames string =
    "opacity backgroundColor borderColor borderWidth borderRadius fontFamily fontSize fontWeight "
    + "fontStyle color textAlign textWrap textTrimming"
    private const TextNames string =
    ";fontFamily;fontSize;fontWeight;fontStyle;color;textAlign;textWrap;textTrimming;"
    private const DefaultValues string =
    ";flexDirection=Column;flexWrap=NoWrap;justifyContent=FlexStart;alignItems=Stretch;"
    + "alignSelf=Auto;alignContent=FlexStart;position=Relative;flexGrow=0;flexShrink=1;"
    + "aspectRatio=0;display=Flex;direction=Auto;overflowX=Visible;overflowY=Visible;opacity=1;"
    + "backgroundColor=0,0,0,0;borderColor=0,0,0,0;fontFamily=;fontStyle=Normal;fontWeight=400;"
    + "fontSize=16px;textAlign=Start;textWrap=Wrap;textTrimming=None;"
    private const EditableNames string =
    ";backgroundColor;color;opacity;width;height;padding;margin;gap;borderRadius;fontSize;"
    private let nodeMeta Dictionary[string, TreeNodeMeta] = Dictionary[string, TreeNodeMeta]()
    private var treeNodes[]DevToolsTreeNode = []DevToolsTreeNode{}
    private var expandedIds[]string = []string{}
    private var elementCount int32
    private var cellCount int32
    private var window Window?
    private var wakePending int32
    private var showProfiler bool
    private var showCaptures bool
    private var showActivity bool
    private var detailsHidden bool
    private var detailsWidth float64
    private var layoutWidth float64 = 1540.0

    public init(sessionValue DiagnosticSession) {
        session = sessionValue
    }

    private func act(fn Action) Action -> () -> {
        fn()
        Rebuild()
    }

    internal func AttachWindow(window Window) {
        this.window = window
        layoutWidth = window.Size.Width
        window.MetricsChanged += (m WindowMetrics) -> {
            let nextW = float64(m.NativeWidth) / float64(m.UiScale)
            if nextW != layoutWidth {
                layoutWidth = nextW
                Rebuild()
            }
        }
        session.BindWake(
            () -> {
                if Interlocked.Exchange(&wakePending, 1) != 0 {
                    return
                }
                try {
                    Application.Post(
                        () -> {
                            Interlocked.Exchange(&wakePending, 0)
                            let prevState = session.State
                            let prevTrace = session.Profiler
                            let prevRev = session.Profiler?.Revision ?? -1
                            let prevCap = session.Capabilities.ProfilerTrace
                            if session.Pump() &&
                                (
                                !showProfiler || prevState != session.State
                                || !object.ReferenceEquals(prevTrace, session.Profiler)
                                || prevRev != (session.Profiler?.Revision ?? -1)
                                || prevCap != session.Capabilities.ProfilerTrace
                            ) {
                                Rebuild()
                            }
                        }
                    )
                } catch (_ Exception) {
                    Interlocked.Exchange(&wakePending, 0)
                }
            }
        )
    }

    protected override func Build() Blob {
        session.Pump()
        let t = DevToolsTheme.Ink
        let lead = Row{
            AlignItems: AlignItems.Center,
            Gap: 8,
            Padding: Edges{Left: 8},
            Row{
                AlignItems: AlignItems.Center,
                Gap: 4,
                dtIcon("developer_board", 16, t.LinkColor),
                t.Txt("DevTools", color: t.MutedTextColor, weight: 600),
            },
            dtTabs(
                "main-tabs",
                []DevToolsTabItem{
                    DevToolsTabItem("tab-elements", "Elements"),
                    DevToolsTabItem("tab-profiler", "Profiler"),
                },
                showProfiler ? "tab-profiler" : "tab-elements",
                (id string) -> {
                    showProfiler = id == "tab-profiler"
                    Rebuild()
                },
                "View"
            ),
        }
        let body Blob = showProfiler
        ? Cell.Mount[Profiler, ProfilerCell](
            Profiler(
                session,
                window,
                layoutWidth,
                session.Profiler,
                session.Profiler?.Revision ?? -1,
                session.State,
                session.Capabilities.ProfilerTrace,
                session.Windows.Count
            ),
            "profiler"
        )
        : BuildElements(t)
        return Column{
            Key: "devtools-root",
            Width: DevToolsTheme.Full,
            Height: DevToolsTheme.Full,
            BorderRadius: 8,
            BorderWidth: 1,
            BorderColor: t.BorderColor,
            Overflow: Overflow.Hidden,
            BackgroundColor: t.CanvasColor,
            FontFamily: t.FontFamily,
            FontSize: t.FontSize,
            LineHeight: 1.35,
            Color: t.TextColor,
            Container{
                Key: "chrome",
                Width: DevToolsTheme.Full,
                FlexShrink: 0,
                Overflow: Overflow.Hidden,
                dtChrome(window, lead),
            },
            body,
        }
    }

    private func BuildElements(t DevToolsTheme) Blob {
        UpdateTree(t)
        let treePane = Column{
            Width: DevToolsTheme.Full,
            Height: DevToolsTheme.Full,
            MinHeight: 0,
            BackgroundColor: t.CanvasColor,
            dtFlex(BuildTree(t)),
            BuildBreadcrumbs(t),
        }
        let panes Blob = detailsHidden ? treePane : dtSplit(
            "details-split",
            treePane,
            BuildInspector(t),
            layoutWidth - (detailsWidth > 0.0 ? detailsWidth : Math.Max(460.0, layoutWidth * 0.56)),
            260,
            380,
            "Resize details",
            (v float64) -> {
                detailsWidth = layoutWidth - v
                Rebuild()
            }
        )
        let children = List[Blob](){BuildToolbar(t)}
        let st = session.State
        if !session.IsSample && st != DiagnosticConnectionState.Connected
        && st != DiagnosticConnectionState.Connecting {
            children.Add(
                dtBanner(
                    st == DiagnosticConnectionState.Faulted ? DevToolsTone.Danger : DevToolsTone.Warning,
                    st == DiagnosticConnectionState.Faulted ? "Connection failed" : st.ToString(),
                    key: "connection-banner",
                    action: st == DiagnosticConnectionState.Reconnecting ? nil
                    : dtBtn("Connect", act(() -> session.ToggleConnection()), key: "connection-toggle"),
                    borderRadius: 0
                )
            )
        }
        children.Add(dtFlex(panes, grow: 7, key: "panes"))
        if showActivity {
            children.Add(BuildActivity(t))
        }
        children.Add(BuildStatusBar(t))
        return Column{
            Key: "elements",
            Width: DevToolsTheme.Full,
            Height: 0,
            MinHeight: 0,
            FlexGrow: 1,
            Children: children,
        }
    }

    private func BuildToolbar(t DevToolsTheme) Blob {
        let windows = List[DevToolsOption]()
        for w in session.Windows {
            windows.Add(DevToolsOption(w.Id, w.Title))
        }
        let items = List[Blob](){dtSelect(
                "window-picker",
                windows.ToArray(),
                session.SelectedWindowId,
                (id string) -> session.SelectWindow(id),
                "Window",
                136
            ),
        }
        if !session.IsSample {
            items.Add(
                dtBtn(
                    session.Inspecting ? "Stop" : "Pick element",
                    () -> session.ToggleInspect(),
                    key: "inspect-toggle",
                    leading: dtIcon("arrow_selector_tool", 16),
                    pressed: session.Inspecting,
                    disabled: session.State != DiagnosticConnectionState.Connected
                )
            )
            if session.State == DiagnosticConnectionState.Connected {
                items.Add(
                    ToolBtn("connection-toggle", "link_off", "Disconnect", false, () -> session.ToggleConnection())
                )
            }
        }
        items.Add(Container{Key: "toolbar-space", FlexGrow: 1, MinWidth: 8})
        items.Add(
            Container{
                Key: "tree-search",
                Width: 204,
                MinWidth: 150,
                FlexShrink: 1,
                dtInput(
                    session.Query,
                    (v string) -> {
                        session.SetQuery(v)
                        collapsed.Clear()
                    },
                    "Filter key, Cell, type, text",
                    "Find element",
                    leading: dtIcon("search", 16, t.MutedTextColor),
                    clearable: true,
                    width: DevToolsTheme.Full
                ),
            }
        )
        let countLbl = cellCount > 0
        ? "$elementCount nodes · $cellCount" + (cellCount == 1 ? " Cell" : " Cells")
        : elementCount == 1 ? "1 node" : "$elementCount nodes"
        let countTxt = t.Txt(countLbl, size: t.CodeFontSize, color: t.MutedTextColor, mono: true, key: "tree-count")
        countTxt.FlexShrink = 0
        items.AddRange(
            []Blob{
                countTxt,
                ToolBtn(
                    "activity-toggle",
                    "bottom_panel_open",
                    "Activity",
                    showActivity,
                    () -> {
                        showActivity = !showActivity
                    }
                ),
                ToolBtn(
                    "details-toggle",
                    "right_panel_open",
                    "Details",
                    !detailsHidden,
                    () -> {
                        detailsHidden = !detailsHidden
                    }
                ),
            }
        )
        return dtBar("toolbar", items, padH: 8, padV: 6)
    }

    private func ToolBtn(key string, icon string, name string, active bool, action Action) Blob {
        let t = DevToolsTheme.Ink
        return dtTip(
            key + "-tooltip",
            name,
            dtIconBtn(
                dtIcon(icon, 18, active ? t.LinkColor : t.MutedTextColor),
                name,
                act(action),
                key: key,
                active: active
            )
        )
    }

    private func UpdateTree(t DevToolsTheme) {
        let rows = session.VisibleRows()
        elementCount = rows.Count
        cellCount = session.CellCount()
        nodeMeta.Clear()
        let expanded = List[string]()
        let path = List[DiagnosticTreeNode]()
        let levels = List[List[DevToolsTreeNode]](){List[DevToolsTreeNode]()}
        for row in rows {
            while path.Count > row.Depth {
                CloseTreeNode(path, levels, expanded)
            }
            let parentCell = path.Count > 0 ? path[path.Count - 1].CellName : ""
            path.Add(row.Node)
            levels.Add(List[DevToolsTreeNode]())
            nodeMeta[row.Node.Id] = BuildNodeMeta(row.Node, parentCell, t)
        }
        while path.Count > 0 {
            CloseTreeNode(path, levels, expanded)
        }
        treeNodes = levels[0].ToArray()
        expandedIds = expanded.ToArray()
    }

    private func BuildNodeMeta(node DiagnosticTreeNode, parentCell string, t DevToolsTheme) TreeNodeMeta {
        let fields = Fields(node)
        let isCell = node.CellName != "" && node.CellName != parentCell
        let isText = node.TypeName == "Text" || node.TypeName == "TextEntry" || node.TypeName == "Editor"
        let raw = isText
        ? (node.TextValue != "" ? node.TextValue : node.DisplayName != node.TypeName ? node.DisplayName : "")
        : ""
        let cleaned = raw.Replace("\r", " ").Replace("\n", " ").Trim()
        let preview = cleaned == "" ? ""
        : cleaned.Length > 26 ? "\"" + cleaned.Substring(0, 25) + "…\"" : "\"$cleaned\""
        let hasOv = session.NodeOverrides(node.Id) != nil
        let focused = isTrue(fields, "focused")
        let tag = hasOv ? "override" : focused ? "focused"
        : !node.Visible ? "hidden" : node.Clipped ? "clipped" : node.LayerReasons != "" ? "layer" : ""
        let col = hasOv ? t.LinkColor : focused ? t.SuccessColor : tag != "" ? t.WarningColor : t.MutedTextColor
        return TreeNodeMeta(
            SemanticKind(node, fields),
            node.Key != "" ? "#" + node.Key : "",
            isCell ? node.CellName : "",
            preview,
            tag,
            col,
            isCell,
            !node.Visible
        )
    }

    private func SemanticKind(node DiagnosticTreeNode, fields Dictionary[string, string]) string {
        if node.TypeName != "Container" {
            return node.TypeName
        }
        if fields.GetValueOrDefault("overflowY", "") == "Scroll"
        || fields.GetValueOrDefault("overflowX", "") == "Scroll" {
            return "Scroll"
        }
        return switch fields.GetValueOrDefault("flexDirection", "") {
            case "Row", "RowReverse": "Row"
            case "Column", "ColumnReverse": "Column"
            case _: "Container"
        }
    }

    private func CloseTreeNode(
        path List[DiagnosticTreeNode],
        levels List[List[DevToolsTreeNode]],
        expanded List[string]
    ) {
        let node = path[path.Count - 1]
        let children = levels[levels.Count - 1]
        path.RemoveAt(path.Count - 1)
        levels.RemoveAt(levels.Count - 1)
        if children.Count > 0 && !collapsed.Contains(node.Id) && !IsShapeOnlyGroup(node) {
            expanded.Add(node.Id)
        }
        let lbl = nodeMeta.TryGetValue(node.Id, out var meta)
        ? (meta.IsCellBoundary ? meta.CellLabel : meta.KindLabel) : node.DisplayName
        levels[levels.Count - 1].Add(DevToolsTreeNode(node.Id, lbl, children.ToArray()))
    }

    private func IsShapeOnlyGroup(node DiagnosticTreeNode) bool {
        if node.TypeName == "Vector" {
            return true
        }
        if node.Children.Count == 0 {
            return false
        }
        for c in node.Children {
            if c.TypeName != "Shape" && !IsShapeOnlyGroup(c) {
                return false
            }
        }
        return true
    }

    private func pill(
        t DevToolsTheme,
        text string,
        bg Color,
        fg Color,
        size float64 = 11.5,
        bold bool = false,
        border Color? = nil,
        padH float64 = 5.0,
        padV float64 = 1.0,
        marginLeft float64 = 0.0
    ) Container -> Container{
        Margin: marginLeft > 0.0 ? Edges{Left: marginLeft} : Edges{},
        Padding: t.Pad(padH, padV),
        BackgroundColor: bg,
        BorderWidth: border != nil ? 1 : 0,
        BorderColor: border ?? Color.Transparent,
        BorderRadius: 4,
        t.Txt(text, size: size, color: fg, weight: bold ? 600 : 400, mono: true),
    }

    private func BuildTree(t DevToolsTheme) Blob {
        if treeNodes.Length == 0 {
            return dtEmpty(session.Query == "" ? "No elements" : "No matches")
        }
        return Cell.Mount[DevToolsTreeProps, DevToolsTreeCell](
            DevToolsTreeProps(
                treeNodes,
                expandedIds,
                session.SelectedNode().Id,
                session.HoveredNodeId,
                10,
                "Elements",
                (id string, expanded bool) -> {
                    if expanded {
                        collapsed.Remove(id)
                    } else {
                        collapsed.Add(id)
                    }
                    Rebuild()
                },
                (id string) -> {
                    session.SelectNode(id)
                    Rebuild()
                },
                (row DevToolsTreeRow) -> {
                    if !nodeMeta.TryGetValue(row.Node.Id, out var m) {
                        return t.Txt(row.Node.Label, size: t.FontSize)
                    }
                    let items = List[Blob]()
                    if m.IsCellBoundary {
                        items.Add(
                            pill(
                                t,
                                m.CellLabel,
                                Color.Rgba(71, 138, 209, 36),
                                Color.Hex(0x8CC2FF),
                                size: t.CodeFontSize,
                                bold: true
                            )
                        )
                        items.Add(t.Txt(m.KindLabel, size: t.CodeFontSize, color: t.MutedTextColor))
                    } else {
                        items.Add(
                            t.Txt(m.KindLabel, size: t.FontSize, color: m.IsDimmed ? t.FaintTextColor : t.TextColor)
                        )
                    }
                    if m.KeyLabel != "" {
                        items.Add(t.Txt(m.KeyLabel, size: t.CodeFontSize, color: t.LinkColor, mono: true))
                    }
                    if m.PreviewText != "" {
                        items.Add(
                            t.Txt(
                                m.PreviewText,
                                size: t.CodeFontSize,
                                color: t.MutedTextColor,
                                mono: true,
                                ellipsis: true
                            )
                        )
                    }
                    if m.StatusTag != "" {
                        items.Add(
                            pill(t, m.StatusTag, Color.Rgba(255, 255, 255, 14), m.StatusColor, size: 10, marginLeft: 4)
                        )
                    }
                    return Row{AlignItems: AlignItems.Center, Gap: 6, Children: items}
                }
            ),
            "element-tree"
        )
    }

    private func BuildBreadcrumbs(t DevToolsTheme) Blob {
        let path = session.NodePath(session.SelectedNode().Id)
        let labels = List[string]()
        for i in 0 ... path.Count {
            let item = path[i]
            labels.Add(
                item.Key != "" ? "#" + item.Key
                : item.CellName != "" && (i == 0 || path[i - 1].CellName != item.CellName) ? item.CellName
                : SemanticKind(item, Fields(item))
            )
        }
        let rightPane = detailsHidden ? 0.0
        : (detailsWidth > 0.0 ? detailsWidth : Math.Max(460.0, layoutWidth * 0.56))
        let maxChars = int32(Math.Max(18.0, Math.Max(220.0, layoutWidth - rightPane - 32.0) / 8.5))
        var start = path.Count - 1
        var used = start >= 0 ? labels[start].Length : 0
        while start > 0 && used + labels[start - 1].Length + 7 <= maxChars {
            start -= 1
            used += labels[start].Length + 3
        }
        let crumbs = List[Blob]()
        if start > 0 {
            crumbs.Add(t.Txt("…", size: t.CodeFontSize, color: t.FaintTextColor, mono: true))
        }
        for i in start ... path.Count {
            let isLast = i == path.Count - 1
            if i > start || start > 0 {
                crumbs.Add(t.Txt("›", size: t.CodeFontSize, color: t.FaintTextColor))
            }
            let targetId = path[i].Id
            crumbs.Add(
                Container{
                    Padding: t.Pad(4, 2),
                    BorderRadius: 4,
                    BackgroundColor: isLast ? Color.Rgba(71, 138, 209, 34) : Color.Transparent,
                    OnClick: act(() -> session.SelectNode(targetId)),
                    t.Txt(
                        labels[i],
                        size: t.CodeFontSize,
                        color: isLast ? t.TextColor : t.MutedTextColor,
                        mono: true,
                        ellipsis: true
                    ),
                }
            )
        }
        let row = dtBar("tree-breadcrumbs", crumbs, topBorder: true, height: 28, padH: 8, gap: 4)
        row.OverflowX = Overflow.Hidden
        return row
    }

    private func BuildInspector(t DevToolsTheme) Blob {
        let node = session.SelectedNode()
        if node.Id == "" {
            return dtEmpty("No root")
        }
        let fields = Fields(node)
        let kind = SemanticKind(node, fields)
        let border = Box(fields, "borderBox")
        let contentBox = Box(fields, "contentBox")
        let textNode = node.TypeName == "Text" || node.TypeName == "TextEntry" || node.TypeName == "Editor"
        let items = List[DevToolsPropertyItem]()
        let put = (sec string, k string, v string, ov string) -> AddValue(items, sec, k, v, false, t, ov)
        put("Layout", "Position", "${Number(border[0])}, ${Number(border[1])}", "")
        put("Layout", "Size", "${Number(border[2])} × ${Number(border[3])}", "")
        for edge in[]string{"Padding", "Margin"} {
            let sum = EdgeSummary(fields, edge.ToLowerInvariant())
            if sum != "" {
                put("Layout", edge, sum, edge)
            }
        }
        let getF = (k string) -> fields.GetValueOrDefault(k, "")
        if (getF("overflowX") + getF("overflowY")).Contains("Scroll") {
            put("Layout", "Scroll", getF("scrollOffset") + " / " + getF("contentSize"), "")
        }
        AddSet(items, "Layout", fields, LayoutNames, textNode, t)
        AddSet(items, "Style", fields, StyleNames, textNode, t)
        if node.LayerReasons != "" {
            put("Style", "Layer promotion", node.LayerReasons, "")
        }
        if textNode && (node.TextLength > 0 || node.Caret != nil) {
            let caret = node.Caret != nil ? "caret ${node.Caret}" : ""
            let sel = (node.SelectionLength ?? 0) > 0 ? ", sel ${node.SelectionLength}" : ""
            put("Style", "TextState", "${node.TextLength} chars" + (caret != "" ? " · $caret$sel" : ""), "")
        }
        let hit = node.Actionable
        ? (node.ActionPoint != "" ? "Actionable (${node.ActionPoint})" : "Actionable") : node.ActionStatus
        let sem = "Hit-Test & Semantics"
        put(sem, "Hit test", hit, "")
        put(sem, "State", Flags(fields, "hovered pressed focused disabled focusable"), "")
        put(sem, "Handlers", Flags(fields, "hasClickHandler hasPointerHandlers hasKeyboardHandlers"), "")
        put(sem, "Accessibility", Accessible(fields), "")
        if node.Changes != "" {
            for f in node.Changes.Split("; ") {
                let sep = f.IndexOf(" = ")
                put(
                    "Changes",
                    sep <= 0 ? "Changes" : Char.ToUpperInvariant(f[0]).ToString() + f.Substring(1, sep - 1),
                    sep <= 0 ? f : f.Substring(sep + 3),
                    ""
                )
            }
        }
        let sections = List[string]()
        for item in items {
            if !sections.Contains(item.Section) && !collapsedSections.Contains(item.Section) {
                sections.Add(item.Section)
            }
        }
        let badges = List[Blob]()
        let badge = (cond bool, lbl string, tone DevToolsTone) -> {
            if cond {
                badges.Add(dtBadge(lbl, tone))
            }
        }
        badge(session.NodeOverrides(node.Id) != nil, "OVERRIDDEN", DevToolsTone.Info)
        badge(isTrue(fields, "focused"), "FOCUSED", DevToolsTone.Success)
        badge(!node.Visible, "HIDDEN", DevToolsTone.Warning)
        badge(node.Visible && node.Clipped, "CLIPPED", DevToolsTone.Warning)
        badge(node.LayerReasons != "", "LAYER", DevToolsTone.Warning)
        let subParts = List[string]()
        if node.CellName != "" {
            subParts.Add(node.CellName)
        }
        if border[2] > 0.0 || border[3] > 0.0 {
            subParts.Add(BoxText(border))
        }
        return Column{
            Key: "inspector",
            Width: DevToolsTheme.Full,
            Height: DevToolsTheme.Full,
            BackgroundColor: t.PanelColor,
            dtBar(
                "inspector-header",
                List[Blob](){
                    Column{
                        Key: "inspector-node-name",
                        FlexGrow: 1,
                        MinWidth: 0,
                        Gap: 2,
                        t.Txt(node.Key != "" ? "$kind #${node.Key}" : kind, size: 15, weight: 600, ellipsis: true),
                        t.Txt(
                            String.Join(" · ", subParts),
                            size: t.CodeFontSize,
                            color: t.MutedTextColor,
                            mono: true,
                            ellipsis: true
                        ),
                    },
                    Row{AlignItems: AlignItems.Center, Gap: 6, FlexShrink: 0, Children: badges},
                },
                padH: 12,
                padV: 6
            ),
            Column{
                Key: "details-viewport",
                Width: DevToolsTheme.Full,
                Height: 0,
                FlexGrow: 1,
                MinHeight: 0,
                Padding: Edges{Left: 12, Right: 12, Top: 6, Bottom: 12},
                Gap: 6,
                OverflowY: Overflow.Scroll,
                OverflowX: Overflow.Hidden,
                ScrollbarY: t.Scrollbar,
                BoxDiagram(node, fields, border, contentBox, t),
                BuildOverrides(node, t),
                dtPropGrid(
                    items.ToArray(),
                    sections.ToArray(),
                    (sec string, exp bool) -> {
                        collapsedSections.Remove(sec)
                        if !exp {
                            collapsedSections.Add(sec)
                        }
                        Rebuild()
                    }
                ),
                Row{
                    JustifyContent: JustifyContent.End,
                    dtBtn(
                        showDefaults ? "Hide defaults" : "Show defaults",
                        act(
                            () -> {
                                showDefaults = !showDefaults
                            }
                        )
                    ),
                },
            },
        }
    }

    private func EdgeSummary(fields Dictionary[string, string], prefix string) string {
        let edge = (s string) -> {
            let r = fields.GetValueOrDefault(prefix + s, "")
            return r == "" || r == "unset" || r == "0" || r == "0px" ? "0"
            : r.EndsWith("px") ? r.Substring(0, r.Length - 2) : r
        }
        let (l, top, r, b) = (edge("Left"), edge("Top"), edge("Right"), edge("Bottom"))
        return l == "0" && top == "0" && r == "0" && b == "0" ? ""
        : l == top && top == r && r == b ? l + "px"
        : top == b && l == r ? "${top}px ${l}px" : "$top $r $b $l"
    }

    private func Fields(node DiagnosticTreeNode) Dictionary[string, string] {
        let fields = Dictionary[string, string]()
        for text in[]string{node.Properties, node.Computed, node.Layout, node.State, node.Events, node.Accessibility,} {
            for field in text.Split("; ") {
                let sep = field.IndexOf(" = ")
                if sep > 0 {
                    fields[field.Substring(0, sep)] = field.Substring(sep + 3)
                }
            }
        }
        return fields
    }

    private func AddSet(
        items List[DevToolsPropertyItem],
        section string,
        fields Dictionary[string, string],
        names string,
        text bool,
        t DevToolsTheme
    ) {
        for name in names.Split(' ') {
            let value = fields.GetValueOrDefault(name, "")
            let unset = value == "" || value.Replace("unset", "").Replace(",", "") == ""
            let muted = unset || DefaultValues.Contains(";$name=$value;")
            if (showDefaults || !muted) && (text || !TextNames.Contains(";$name;")) {
                let lbl = Char.ToUpperInvariant(name[0]).ToString() + name.Substring(1)
                let shown = unset ? "unset" : name.EndsWith("Color") ? Hex(value) : Compact(value)
                AddValue(items, section, lbl, shown, muted, t, EditableNames.Contains(";$name;") ? lbl : "")
            }
        }
    }

    private func AddValue(
        items List[DevToolsPropertyItem],
        section string,
        label string,
        value string,
        muted bool,
        t DevToolsTheme,
        overrideProp string
    ) {
        let id = "$section:$label"
        if value == "" || items.Exists((item DevToolsPropertyItem) -> item.Id == id) {
            return
        }
        let txt = t.Txt(
            value,
            size: t.CodeFontSize,
            color: muted ? t.FaintTextColor : t.TextColor,
            mono: true,
            wrap: true
        )
        let inner Blob = value.StartsWith("#")
        ? Row{
            AlignItems: AlignItems.Center,
            Gap: 4,
            Container{
                Width: 12,
                Height: 12,
                BorderRadius: 3,
                BorderWidth: 1,
                BorderColor: t.StrongBorderColor,
                BackgroundColor: Color.TryParse(value, out var sw) ? sw : Color.Transparent,
            },
            txt,
        }
        : txt
        let editor Blob = if overrideProp != "" && value != "unset" {
            let capProp = overrideProp
            let capVal = value
            Container{
                Padding: t.Pad(4, 1),
                BorderRadius: 4,
                OnClick: () -> {
                    session.SetSelectedOverrideProperty(capProp)
                    session.SetOverrideText(capVal)
                    Rebuild()
                },
                inner,
            }
        } else {
            inner
        }
        items.Add(DevToolsPropertyItem(id, label, section, editor))
    }

    private func isTrue(fields Dictionary[string, string], name string) bool ->
    fields.GetValueOrDefault(name, "").Equals("true", DevToolsTheme.OrdI)

    private func Compact(value string) string {
        let p = value.Replace("px", "").Split(",")
        return Array.TrueForAll(p, (x string) -> x == p[0]) ? p[0] : String.Join(" ", p)
    }

    private func Flags(fields Dictionary[string, string], names string) string {
        let labels = List[string]()
        for n in names.Split(' ') {
            if isTrue(fields, n) {
                labels.Add(
                    n.StartsWith("has")
                    ? n.Substring(3).Replace("Handlers", "").Replace("Handler", "")
                    : Char.ToUpperInvariant(n[0]).ToString() + n.Substring(1)
                )
            }
        }
        return String.Join(", ", labels)
    }

    private func Accessible(fields Dictionary[string, string]) string {
        let role = fields.GetValueOrDefault("role", "")
        if role == "" {
            return ""
        }
        if isTrue(fields, "hidden") {
            return role + ", hidden"
        }
        let name = fields.GetValueOrDefault("name", "")
        let parts = List[string](){name == "" ? role : "$role \"$name\""}
        for key in "description value checked selected expanded required invalid busy".Split(' ') {
            let v = fields.GetValueOrDefault(key, "")
            if v != "" && v != "Unspecified" && !v.Equals("false", DevToolsTheme.OrdI) {
                parts.Add("$key $v")
            }
        }
        return String.Join(", ", parts)
    }

    private func Hex(value string) string {
        let parts = value.Split(",")
        if parts.Length != 4 {
            return value
        }
        let norm = Array.Exists(parts, (p string) -> p.Contains("."))
        let ch = [4]int32
        for i in 0 ... 4 {
            if !Double.TryParse(parts[i], NumberStyles.Float, DevToolsTheme.Inv, out var n) {
                return value
            }
            ch[i] = Math.Clamp(int32(Math.Round(norm ? n * 255.0 : n)), 0, 255)
        }
        var text = "#"
        for i in 0 ... (ch[3] == 255 ? 3 : 4) {
            text += ch[i].ToString("X2")
        }
        return text
    }

    private func Box(fields Dictionary[string, string], name string)[]float64 {
        let res = [4]float64
        let parts = fields
            .GetValueOrDefault(name, "")
            .Replace("·", " ")
            .Replace("×", " ")
            .Replace(",", " ")
            .Split(" ", StringSplitOptions.RemoveEmptyEntries)
        for i in 0 ... Math.Min(4, parts.Length) {
            res[i] = Double.Parse(parts[i], DevToolsTheme.Inv)
        }
        return res
    }

    private func Number(v float64) string -> Math.Round(v, 1).ToString(DevToolsTheme.Inv)

    private func BoxText(b[]float64) string ->
    "${Number(b[0])}, ${Number(b[1])} · ${Number(b[2])} × ${Number(b[3])}"

    private func BoxDiagram(
        node DiagnosticTreeNode,
        fields Dictionary[string, string],
        borderBox[]float64,
        contentBox[]float64,
        t DevToolsTheme
    ) Blob {
        let size = Container{
            AlignItems: AlignItems.Center,
            Padding: t.Pad(8, 4),
            BackgroundColor: Color.Rgba(71, 138, 209, 32),
            BorderWidth: 1,
            BorderColor: Color.Rgba(71, 138, 209, 110),
            BorderRadius: 4,
            t.Txt("${Number(contentBox[2])} × ${Number(contentBox[3])}", size: t.CodeFontSize, weight: 600, mono: true),
        }
        let pad = BoxLayer(
            "pad",
            Box(fields, "paddingBox"),
            contentBox,
            size,
            Color.Rgba(108, 188, 95, 16),
            Color.Rgba(108, 188, 95, 68),
            t
        )
        let items = List[Blob](){BoxLayer(
                "margin",
                Box(fields, "marginBox"),
                borderBox,
                pad,
                t.SunkenColor,
                t.StrongBorderColor,
                t
            ),
        }
        if node.Clipped {
            items.Add(
                Row{
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.SpaceBetween,
                    Padding: t.Pad(6, 3),
                    BackgroundColor: Color.Rgba(249, 162, 56, 20),
                    BorderRadius: 4,
                    t.Txt("Clipped visible rect", size: t.CodeFontSize, color: t.WarningColor),
                    t.Txt(BoxText(Box(fields, "clipBox")), size: t.CodeFontSize, mono: true),
                }
            )
        }
        return Column{Key: "box-diagram", Width: DevToolsTheme.Full, Gap: 6, Children: items}
    }

    private func BoxLayer(
        label string,
        outer[]float64,
        inner[]float64,
        child Blob,
        fill Color,
        stroke Color,
        t DevToolsTheme
    ) Container {
        let edge = (v float64) -> t.Txt(
            Math.Abs(v) < 0.05 ? "0" : Number(v),
            size: 10,
            color: Math.Abs(v) < 0.05 ? t.FaintTextColor : t.MutedTextColor,
            mono: true
        )
        return Container{
            Padding: t.Pad(6, 2),
            BackgroundColor: fill,
            BorderWidth: 1,
            BorderColor: stroke,
            BorderRadius: 5,
            Row{
                AlignItems: AlignItems.Center,
                Container{FlexGrow: 1, FlexBasis: 0, t.Txt(label, size: 10, color: t.FaintTextColor, mono: true)},
                edge(inner[1] - outer[1]),
                Container{FlexGrow: 1, FlexBasis: 0},
            },
            Row{
                AlignItems: AlignItems.Center,
                Gap: 6,
                edge(inner[0] - outer[0]),
                Container{FlexGrow: 1, child},
                edge(outer[0] + outer[2] - inner[0] - inner[2]),
            },
            Container{AlignItems: AlignItems.Center, edge(outer[1] + outer[3] - inner[1] - inner[3])},
        }
    }

    private func BuildOverrides(node DiagnosticTreeNode, t DevToolsTheme) Blob {
        let ov = session.OverrideProperties
        let opts = [ov.Length]DevToolsOption
        for i in 0 ... ov.Length {
            opts[i] = DevToolsOption(ov[i], ov[i])
        }
        let ph = session.SelectedOverrideProperty.EndsWith("Color") ? "#1E293B"
        : session.SelectedOverrideProperty == "Opacity" ? "0.85" : "12px"
        let disabled = !session.IsSample && !session.Capabilities.RuntimeOverrides
        let items = List[Blob](){
            Row{
                Width: DevToolsTheme.Full,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.SpaceBetween,
                t.Txt(
                    "Live override",
                    weight: 600,
                    color: session.NodeOverrides(node.Id) != nil ? t.LinkColor : t.MutedTextColor
                ),
                t.Txt("Click any style value to edit", size: t.CodeFontSize, color: t.FaintTextColor),
            },
            Row{
                Width: DevToolsTheme.Full,
                AlignItems: AlignItems.Center,
                Gap: 6,
                dtSelect(
                    "override-property",
                    opts,
                    session.SelectedOverrideProperty,
                    (id string) -> {
                        session.SetSelectedOverrideProperty(id)
                        Rebuild()
                    },
                    "Override property",
                    178
                ),
                Container{
                    Width: 0,
                    MinWidth: 72,
                    FlexGrow: 1,
                    dtInput(
                        session.OverrideText,
                        (v string) -> {
                            session.SetOverrideText(v)
                            Rebuild()
                        },
                        ph,
                        "Style override",
                        key: "override-entry",
                        width: DevToolsTheme.Full
                    ),
                },
                dtBtn(
                    "Apply",
                    act(() -> session.ApplyOverride()),
                    key: "override-apply",
                    disabled: session.OverrideText == "" || disabled
                ),
                dtBtn("Reset", act(() -> session.ResetOverride()), key: "override-reset", disabled: disabled),
            },
        }
        if let activeMap = session.NodeOverrides(node.Id) {
            let chips = List[Blob]()
            for p in activeMap {
                chips.Add(
                    pill(
                        t,
                        "${p.Key}: ${p.Value}",
                        Color.Rgba(71, 138, 209, 34),
                        t.TextColor,
                        size: t.CodeFontSize,
                        border: Color.Rgba(71, 138, 209, 96),
                        padH: 6,
                        padV: 2
                    )
                )
            }
            items.Add(Row{Width: DevToolsTheme.Full, FlexWrap: FlexWrap.Wrap, Gap: 6, Children: chips})
        }
        return Column{
            Key: "overrides",
            Width: DevToolsTheme.Full,
            Gap: 8,
            Padding: t.Pad(10, 8),
            BackgroundColor: t.SunkenColor,
            BorderWidth: 1,
            BorderColor: t.BorderColor,
            BorderRadius: 4,
            Children: items,
        }
    }

    private func BuildStatusBar(t DevToolsTheme) Blob {
        let dot = switch session.State {
            case DiagnosticConnectionState.Connected: t.SuccessColor
            case DiagnosticConnectionState.Faulted: t.DangerColor
            case DiagnosticConnectionState.Connecting, DiagnosticConnectionState.Reconnecting: t.WarningColor
            case _: t.FaintTextColor
        }
        let win = session.SelectedWindow()
        let app = session.Endpoint.ApplicationName != "" ? session.Endpoint.ApplicationName
        : win.Title != "" ? win.Title : "No target"
        let pid = session.Endpoint.ProcessId > 0 ? " (PID ${session.Endpoint.ProcessId})" : ""
        let right = List[string]()
        if win.Dimensions != "" && win.Dimensions != "unknown size" {
            right.Add(win.Dimensions + (win.Scale != "" ? " @ " + win.Scale : ""))
        }
        if session.Sequence > 0 {
            right.Add("Seq #${session.Sequence}")
        }
        let ov = session.ActiveOverrideCount
        if ov > 0 {
            right.Add("$ov" + (ov == 1 ? " override" : " overrides"))
        }
        return dtBar(
            "status-bar",
            List[Blob](){
                Row{
                    AlignItems: AlignItems.Center,
                    Gap: 8,
                    Container{Width: 7, Height: 7, BorderRadius: 4, BackgroundColor: dot},
                    t.Txt("${session.State} · $app$pid", size: t.CodeFontSize, color: t.MutedTextColor, mono: true),
                },
                t.Txt(String.Join(" · ", right), size: t.CodeFontSize, color: t.MutedTextColor, mono: true),
            },
            topBorder: true,
            height: 26,
            padH: 8,
            between: true
        )
    }

    private func BuildActivity(t DevToolsTheme) Blob {
        let header = List[Blob](){
            dtTabs(
                "activity-view",
                []DevToolsTabItem{
                    DevToolsTabItem("drawer-console", "Console ${session.Logs.Count}"),
                    DevToolsTabItem("drawer-captures", "Captures ${session.Screenshots.Count}"),
                },
                showCaptures ? "drawer-captures" : "drawer-console",
                (id string) -> {
                    showCaptures = id == "drawer-captures"
                    Rebuild()
                },
                "Activity view",
                segmented: true
            ),
            Container{Key: "activity-space", FlexGrow: 1},
        }
        if !showCaptures {
            header.Add(
                dtBtn("Clear", act(() -> session.ClearLogs()), key: "clear-logs", leading: dtIcon("clear_all", 16))
            )
        }
        header.Add(
            dtBtn(
                "Capture",
                act(() -> session.CaptureScreenshot()),
                key: "capture-bottom",
                leading: dtIcon("screenshot_monitor", 16),
                disabled: !session.IsSample && session.State != DiagnosticConnectionState.Connected
            )
        )
        let rows = showCaptures
        ? dtVirtual(session.Screenshots, 68, (s DiagnosticScreenshot) -> s.Id, BuildCaptureRow)
        : dtVirtual(session.Logs, t.ControlHeight, (e DiagnosticLogEntry) -> e.Id, BuildLogRow, followEnd: true)
        dtScroll(rows, key: showCaptures ? "capture-rows" : "log-rows")
        let body Blob = showCaptures && session.Screenshots.Count == 0
        ? dtFlex(dtEmpty("No captures", "Select Capture to snapshot the target window."), key: "captures-empty")
        : rows
        return Column{
            Key: "activity",
            Width: DevToolsTheme.Full,
            Height: 0,
            MinHeight: 0,
            FlexGrow: 3,
            BackgroundColor: t.PanelColor,
            BorderWidth: Edges{Top: 1},
            BorderColor: Edges[Color]{Top: t.BorderColor},
            Row{
                Key: "activity-header",
                Width: DevToolsTheme.Full,
                AlignItems: AlignItems.Center,
                Gap: 6,
                Padding: t.Pad(8, 6),
                Children: header,
            },
            body,
        }
    }

    private func BuildLogRow(e DiagnosticLogEntry) Blob {
        let t = DevToolsTheme.Ink
        let tone = switch e.Level {
            case "error": DevToolsTone.Danger
            case "warn", "warning": DevToolsTone.Warning
            case "info": DevToolsTone.Info
            case _: DevToolsTone.Neutral
        }
        let src = t.Txt(e.Source, size: t.FontSize, color: t.MutedTextColor, ellipsis: true, key: "log-source")
        src.Width = t.ControlHeight * 3.0
        src.FlexShrink = 0
        return Row{
            Width: DevToolsTheme.Full,
            AlignItems: AlignItems.Center,
            Gap: 6,
            Padding: t.Pad(8, 4),
            t.Txt(e.Timestamp, size: t.CodeFontSize, color: t.MutedTextColor, mono: true, key: "log-time"),
            Container{
                Key: "log-level",
                Width: t.ControlHeight * 2.0,
                FlexShrink: 0,
                AlignItems: AlignItems.Start,
                dtBadge(e.Level.ToUpperInvariant(), tone),
            },
            src,
            t.Txt(e.Message, size: t.FontSize, ellipsis: true, key: "log-message", grow: true),
        }
    }

    private func BuildCaptureRow(c DiagnosticScreenshot) Blob {
        let t = DevToolsTheme.Ink
        let items = List[Blob]()
        if let image = c.Image {
            items.Add(
                Container{
                    Width: 92,
                    Height: 56,
                    FlexShrink: 0,
                    BorderRadius: 4,
                    BorderWidth: 1,
                    BorderColor: t.BorderColor,
                    Overflow: Overflow.Hidden,
                    BackgroundColor: t.CanvasColor,
                    BackgroundImageSource: image,
                    BackgroundImageFit: ContentFit.Contain,
                }
            )
        }
        items.Add(
            Column{
                Width: 0,
                MinWidth: 0,
                FlexGrow: 1,
                Gap: 2,
                t.Txt(c.WindowName, size: t.FontSize, ellipsis: true, key: "capture-window"),
                t.Txt(
                    "${c.CapturedAt} · ${c.Bytes}",
                    size: t.CodeFontSize,
                    color: t.MutedTextColor,
                    mono: true,
                    key: "capture-time"
                ),
            }
        )
        items.Add(t.Txt(c.Dimensions, size: t.CodeFontSize, mono: true, key: "capture-dimensions"))
        return Row{
            Width: DevToolsTheme.Full,
            AlignItems: AlignItems.Center,
            Gap: 6,
            Padding: t.Pad(8, 6),
            Children: items,
        }
    }
}

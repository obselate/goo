package GooDevTools

import Goo
import System
import System.Collections.Generic
import System.Globalization
import System.Threading

internal class TreeNodeMeta {
    internal let KindLabel string
    internal let KeyLabel string
    internal let CellLabel string
    internal let PreviewText string
    internal let StatusTag string
    internal let StatusColor Color
    internal let IsCellBoundary bool
    internal let IsDimmed bool

    internal init(
        kindLabel string,
        keyLabel string,
        cellLabel string,
        previewText string,
        statusTag string,
        statusColor Color,
        isCellBoundary bool,
        isDimmed bool
    ) {
        KindLabel = kindLabel
        KeyLabel = keyLabel
        CellLabel = cellLabel
        PreviewText = previewText
        StatusTag = statusTag
        StatusColor = statusColor
        IsCellBoundary = isCellBoundary
        IsDimmed = isDimmed
    }
}

class DevToolsCell : Cell {
    private let session DiagnosticSession
    private let logRow((DiagnosticLogEntry) -> Blob)
    private let captureRow((DiagnosticScreenshot) -> Blob)
    private let collapsed HashSet[string] = HashSet[string]()
    private let collapsedSections HashSet[string] = HashSet[string]()
    private var showDefaults bool
    private const LayoutNames string = "width height minWidth minHeight maxWidth maxHeight flexBasis flexGrow flexShrink aspectRatio position left top right bottom display flexDirection flexWrap justifyContent alignItems alignSelf alignContent gap rowGap columnGap overflowX overflowY direction"
    private const StyleNames string = "opacity backgroundColor borderColor borderWidth borderRadius fontFamily fontSize fontWeight fontStyle color textAlign textWrap textTrimming"
    private const TextNames string = ";fontFamily;fontSize;fontWeight;fontStyle;color;textAlign;textWrap;textTrimming;"
    private const DefaultValues string = ";flexDirection=Column;flexWrap=NoWrap;justifyContent=FlexStart;alignItems=Stretch;alignSelf=Auto;alignContent=FlexStart;position=Relative;flexGrow=0;flexShrink=1;aspectRatio=0;display=Flex;direction=Auto;overflowX=Visible;overflowY=Visible;opacity=1;backgroundColor=0,0,0,0;borderColor=0,0,0,0;fontFamily=;fontStyle=Normal;fontWeight=400;fontSize=16px;textAlign=Start;textWrap=Wrap;textTrimming=None;"
    private const EditableNames string = ";backgroundColor;color;opacity;width;height;padding;margin;gap;borderRadius;fontSize;"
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
        logRow = (entry DiagnosticLogEntry) -> BuildLogRow(entry)
        captureRow = (capture DiagnosticScreenshot) -> BuildCaptureRow(capture)
    }

    internal func AttachWindow(window Window) {
        this.window = window
        layoutWidth = window.Size.Width
        window.MetricsChanged += (metrics WindowMetrics) -> {
            let nextWidth = float64(metrics.NativeWidth) / float64(metrics.UiScale)
            if nextWidth != layoutWidth {
                layoutWidth = nextWidth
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
                            let previousState = session.State
                            let previousTrace = session.Profiler
                            let previousProfiler = session.Profiler?.Revision ?? -1
                            let previousCapability = session.Capabilities.ProfilerTrace
                            if session.Pump() {
                                if !showProfiler || previousState != session.State
                                || !object.ReferenceEquals(previousTrace, session.Profiler)
                                || previousProfiler != (session.Profiler?.Revision ?? -1)
                                || previousCapability != session.Capabilities.ProfilerTrace {
                                    Rebuild()
                                }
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
        let theme = DevToolsTheme.Ink
        let body Blob = if showProfiler {
            BuildProfiler()
        } else {
            BuildElements(theme)
        }
        return Column{
            Key: "devtools-root",
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            BorderRadius: theme.PanelRadius,
            BorderWidth: theme.BorderWidth,
            BorderColor: theme.BorderColor,
            Overflow: Overflow.Hidden,
            BackgroundColor: theme.CanvasColor,
            FontFamily: theme.FontFamily,
            FontSize: theme.FontSize,
            LineHeight: theme.LineHeight,
            Color: theme.TextColor,
            Container{
                Key: "chrome",
                Width: Length.Percent(100),
                FlexShrink: 0.0,
                Overflow: Overflow.Hidden,
                DevToolsWindowChrome.Build(window, BuildChromeLeading(theme)),
            },
            body,
        }
    }

    private func BuildChromeLeading(theme DevToolsTheme) Blob -> Row{
        AlignItems: AlignItems.Center,
        Gap: theme.Spacing * 2.0,
        Padding: Edges{Left: theme.Spacing * 2.0},
        Row{
            AlignItems: AlignItems.Center,
            Gap: theme.Spacing,
            DevToolsIcons.Create("developer_board", 16.0, theme.LinkColor),
            Text{
                Content: "DevTools",
                FontSize: theme.CaptionFontSize,
                FontWeight: 600.0,
                Color: theme.MutedTextColor,
                TextWrap: TextWrap.NoWrap,
            },
        },
        BuildMainTabs(),
    }

    private func BuildMainTabs() Blob -> DevToolsControls.Tabs(
        "main-tabs",
        []DevToolsTabItem{
            DevToolsTabItem{Id: "tab-elements", Label: "Elements"},
            DevToolsTabItem{Id: "tab-profiler", Label: "Profiler"},
        },
        showProfiler ? "tab-profiler" : "tab-elements",
        (id string) -> {
            showProfiler = id == "tab-profiler"
            Rebuild()
        },
        "View"
    )

    private func BuildProfiler() Blob -> Cell.Mount[Profiler, ProfilerCell](
        Profiler(){
            Session = session,
            Owner = window,
            Width = layoutWidth,
            Trace = session.Profiler,
            Revision = session.Profiler?.Revision ?? -1,
            State = session.State,
            CanRecord = session.Capabilities.ProfilerTrace,
            WindowCount = session.Windows.Count,
        },
        "profiler"
    )

    private func BuildElements(theme DevToolsTheme) Blob {
        UpdateTree(theme)
        let treePane = BuildTreePane(theme)
        let panes Blob = if detailsHidden {
            treePane
        } else {
            Cell.Mount[DevToolsSplitProps, DevToolsSplitPane](
                DevToolsSplitProps(){
                    First = treePane,
                    Second = BuildInspector(theme),
                    Value = layoutWidth - (detailsWidth > 0.0 ? detailsWidth : Math.Max(460.0, layoutWidth * 0.56)),
                    MinimumFirst = 260.0,
                    MinimumSecond = 380.0,
                    AccessibilityName = "Resize details",
                    OnChange = (value float64) -> {
                        detailsWidth = layoutWidth - value
                        Rebuild()
                    },
                },
                "details-split"
            )
        }
        let children = List[Blob]()
        children.Add(BuildToolbar(theme))
        let state = session.State
        if !session.IsSample && state != DiagnosticConnectionState.Connected
        && state != DiagnosticConnectionState.Connecting {
            let connect Blob = DevToolsControls.ButtonControl(
                "Connect",
                () -> {
                    session.ToggleConnection()
                    Rebuild()
                },
                key: "connection-toggle"
            )
            children.Add(
                DevToolsControls.Banner(
                    state == DiagnosticConnectionState.Faulted ? DevToolsTone.Danger : DevToolsTone.Warning,
                    state == DiagnosticConnectionState.Faulted ? "Connection failed" : state.ToString(),
                    key: "connection-banner",
                    action: state == DiagnosticConnectionState.Reconnecting ? nil : connect,
                    borderRadius: 0.0
                )
            )
        }
        children.Add(Container{Key: "panes", Width: Length.Percent(100), Height: 0, MinHeight: 0, FlexGrow: 7.0, panes})
        if showActivity {
            children.Add(BuildActivity(theme))
        }
        children.Add(BuildStatusBar(theme))
        return Column{
            Key: "elements",
            Width: Length.Percent(100),
            Height: 0,
            MinHeight: 0,
            FlexGrow: 1.0,
            Children: children
        }
    }

    private func BuildToolbar(theme DevToolsTheme) Blob {
        let windows = List[DevToolsOption]()
        for target in session.Windows {
            windows.Add(DevToolsOption{Id: target.Id, Label: target.Title})
        }
        let children = List[Blob]()
        children.Add(
            DevToolsControls.Select(
                "window-picker",
                windows.ToArray(),
                session.SelectedWindowId,
                (id string) -> {
                    session.SelectWindow(id)
                    Rebuild()
                },
                "Window",
                136.0
            )
        )
        if !session.IsSample {
            children.Add(
                DevToolsControls.ButtonControl(
                    session.Inspecting ? "Stop" : "Pick element",
                    () -> {
                        session.ToggleInspect()
                        Rebuild()
                    },
                    key: "inspect-toggle",
                    leading: DevToolsIcons.Create("arrow_selector_tool", 16.0),
                    pressed: session.Inspecting,
                    disabled: session.State != DiagnosticConnectionState.Connected
                )
            )
            if session.State == DiagnosticConnectionState.Connected {
                children.Add(
                    ToolButton("connection-toggle", "link_off", "Disconnect", false, () -> session.ToggleConnection())
                )
            }
        }
        children.Add(Container{Key: "toolbar-space", FlexGrow: 1.0, MinWidth: 8.0})
        children.Add(
            Container{
                Key: "tree-search",
                Width: 204.0,
                MinWidth: 150.0,
                FlexShrink: 1.0,
                DevToolsControls.Input(
                    session.Query,
                    (value string) -> {
                        session.SetQuery(value)
                        collapsed.Clear()
                        Rebuild()
                    },
                    "Filter key, Cell, type, text",
                    "Find element",
                    leading: DevToolsIcons.Create("search", 16.0, theme.MutedTextColor),
                    clearable: true,
                    width: Length.Percent(100)
                ),
            }
        )
        let countLabel = if cellCount > 0 {
            elementCount.ToString() + " nodes · " + cellCount.ToString() + (cellCount == 1 ? " Cell" : " Cells")
        } else {
            elementCount == 1 ? "1 node" : elementCount.ToString() + " nodes"
        }
        children.Add(
            Text{
                Key: "tree-count",
                Content: countLabel,
                FontFamily: theme.MonoFontFamily,
                FontSize: theme.CodeFontSize,
                Color: theme.MutedTextColor,
                TextWrap: TextWrap.NoWrap,
                FlexShrink: 0.0,
            }
        )
        children.Add(
            ToolButton(
                "activity-toggle",
                "bottom_panel_open",
                "Activity",
                showActivity,
                () -> {
                    showActivity = !showActivity
                }
            )
        )
        children.Add(
            ToolButton(
                "details-toggle",
                "right_panel_open",
                "Details",
                !detailsHidden,
                () -> {
                    detailsHidden = !detailsHidden
                }
            )
        )
        return Row{
            Key: "toolbar",
            Width: Length.Percent(100),
            FlexShrink: 0.0,
            AlignItems: AlignItems.Center,
            Gap: theme.ControlGap,
            Padding: Edges{
                Left: theme.Spacing * 2.0,
                Right: theme.Spacing * 2.0,
                Top: theme.Spacing * 1.5,
                Bottom: theme.Spacing * 1.5,
            },
            BackgroundColor: theme.PanelColor,
            BorderWidth: Edges{Bottom: theme.BorderWidth},
            BorderColor: Edges[Color]{Bottom: theme.BorderColor},
            Children: children,
        }
    }

    private func ToolButton(key string, icon string, name string, active bool, action Action) Blob {
        let theme = DevToolsTheme.Ink
        let button = DevToolsControls.IconButtonControl(
            DevToolsIcons.Create(icon, 18.0, active ? theme.LinkColor : theme.MutedTextColor),
            name,
            () -> {
                action()
                Rebuild()
            },
            key: key,
            active: active
        )
        return DevToolsControls.Tooltip(key + "-tooltip", name, button, PortalPlacement.Bottom)
    }

    private func UpdateTree(theme DevToolsTheme) {
        let rows = session.VisibleRows()
        elementCount = rows.Count
        cellCount = session.CellCount()
        nodeMeta.Clear()
        let expanded = List[string]()
        let path = List[DiagnosticTreeNode]()
        let levels = List[List[DevToolsTreeNode]]()
        levels.Add(List[DevToolsTreeNode]())
        for row in rows {
            while path.Count > row.Depth {
                CloseTreeNode(path, levels, expanded)
            }
            let parentCell = path.Count > 0 ? path[path.Count - 1].CellName : ""
            path.Add(row.Node)
            levels.Add(List[DevToolsTreeNode]())
            nodeMeta[row.Node.Id] = BuildNodeMeta(row.Node, parentCell, theme)
        }
        while path.Count > 0 {
            CloseTreeNode(path, levels, expanded)
        }
        treeNodes = levels[0].ToArray()
        expandedIds = expanded.ToArray()
    }

    private func BuildNodeMeta(node DiagnosticTreeNode, parentCell string, theme DevToolsTheme) TreeNodeMeta {
        let fields = Fields(node)
        let semanticKind = SemanticKind(node, fields)
        let isCellBoundary = node.CellName != "" && node.CellName != parentCell
        let keyLabel = node.Key != "" ? "#" + node.Key : ""
        let cellLabel = if isCellBoundary {
            node.CellName
        } else {
            ""
        }
        let rawPreview = if node.TypeName == "Text" || node.TypeName == "TextEntry" || node.TypeName == "Editor" {
            node.TextValue != "" ? node.TextValue : (node.DisplayName != node.TypeName ? node.DisplayName : "")
        } else {
            ""
        }
        let cleaned = rawPreview.Replace("\r", " ").Replace("\n", " ").Trim()
        let preview = if cleaned == "" {
            ""
        } else if cleaned.Length > 26 {
            "\"" + cleaned.Substring(0, 25) + "…\""
        } else {
            "\"" + cleaned + "\""
        }
        var statusTag = ""
        var statusColor = theme.MutedTextColor
        let hasOverrides = session.NodeOverrides(node.Id) != nil
        let focused = fields.GetValueOrDefault("focused", "").Equals("true", StringComparison.OrdinalIgnoreCase)
        if hasOverrides {
            statusTag = "override"
            statusColor = theme.LinkColor
        } else if focused {
            statusTag = "focused"
            statusColor = Color.Hex(0x6CBC5F)
        } else if !node.Visible {
            statusTag = "hidden"
            statusColor = Color.Hex(0xF9A238)
        } else if node.Clipped {
            statusTag = "clipped"
            statusColor = Color.Hex(0xF9A238)
        } else if node.LayerReasons != "" {
            statusTag = "layer"
            statusColor = Color.Hex(0xF9A238)
        }
        return TreeNodeMeta(
            semanticKind,
            keyLabel,
            cellLabel,
            preview,
            statusTag,
            statusColor,
            isCellBoundary,
            !node.Visible
        )
    }

    private func SemanticKind(node DiagnosticTreeNode, fields Dictionary[string, string]) string {
        if node.TypeName != "Container" {
            return node.TypeName
        }
        let overflowY = fields.GetValueOrDefault("overflowY", "")
        let overflowX = fields.GetValueOrDefault("overflowX", "")
        if overflowY == "Scroll" || overflowX == "Scroll" {
            return "Scroll"
        }
        let dir = fields.GetValueOrDefault("flexDirection", "")
        if dir == "Row" || dir == "RowReverse" {
            return "Row"
        }
        if dir == "Column" || dir == "ColumnReverse" {
            return "Column"
        }
        return "Container"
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
        let isVectorDetail = IsShapeOnlyGroup(node)
        if children.Count > 0 && !collapsed.Contains(node.Id) && !isVectorDetail {
            expanded.Add(node.Id)
        }
        let label = if nodeMeta.TryGetValue(node.Id, out var meta) {
            meta.IsCellBoundary ? meta.CellLabel : meta.KindLabel
        } else {
            node.DisplayName
        }
        levels[levels.Count - 1].Add(DevToolsTreeNode(node.Id, label, children.ToArray()))
    }

    private func IsShapeOnlyGroup(node DiagnosticTreeNode) bool {
        if node.TypeName == "Vector" {
            return true
        }
        if node.Children.Count == 0 {
            return false
        }
        for child in node.Children {
            if child.TypeName != "Shape" && !IsShapeOnlyGroup(child) {
                return false
            }
        }
        return true
    }

    private func BuildTreePane(theme DevToolsTheme) Blob -> Column{
        Width: Length.Percent(100),
        Height: Length.Percent(100),
        MinHeight: 0,
        BackgroundColor: theme.CanvasColor,
        Container{Width: Length.Percent(100), Height: 0, MinHeight: 0, FlexGrow: 1.0, BuildTree(theme),},
        BuildBreadcrumbs(theme),
    }

    private func BuildTree(theme DevToolsTheme) Blob {
        if treeNodes.Length == 0 {
            return DevToolsControls.EmptyState(session.Query == "" ? "No elements" : "No matches")
        }
        return Cell.Mount[DevToolsTreeProps, DevToolsTreeCell](
            DevToolsTreeProps(){
                Nodes = treeNodes,
                ExpandedIds = expandedIds,
                SelectedId = session.SelectedNode().Id,
                HoveredId = session.HoveredNodeId,
                Indent = theme.Spacing * 2.5,
                AccessibilityName = "Elements",
                OnExpandedChange = (id string, expanded bool) -> {
                    if expanded {
                        collapsed.Remove(id)
                    } else {
                        collapsed.Add(id)
                    }
                    Rebuild()
                },
                OnSelect = (id string) -> {
                    session.SelectNode(id)
                    Rebuild()
                },
                RenderContent = (row DevToolsTreeRow) -> {
                    if !nodeMeta.TryGetValue(row.Node.Id, out var meta) {
                        return Text{
                            Content: row.Node.Label,
                            FontSize: theme.FontSize,
                            Color: theme.TextColor,
                            TextWrap: TextWrap.NoWrap,
                        }
                    }
                    let items = List[Blob]()
                    if meta.IsCellBoundary {
                        items.Add(
                            Container{
                                Padding: Edges{Left: 5.0, Right: 5.0, Top: 1.0, Bottom: 1.0},
                                BackgroundColor: Color.Rgba(71, 138, 209, 36),
                                BorderRadius: 4.0,
                                Text{
                                    Content: meta.CellLabel,
                                    FontFamily: theme.MonoFontFamily,
                                    FontSize: theme.CodeFontSize,
                                    FontWeight: 600.0,
                                    Color: Color.Hex(0x8CC2FF),
                                    TextWrap: TextWrap.NoWrap,
                                },
                            }
                        )
                        items.Add(
                            Text{
                                Content: meta.KindLabel,
                                FontSize: theme.CodeFontSize,
                                Color: theme.MutedTextColor,
                                TextWrap: TextWrap.NoWrap,
                            }
                        )
                    } else {
                        items.Add(
                            Text{
                                Content: meta.KindLabel,
                                FontSize: theme.FontSize,
                                Color: meta.IsDimmed ? theme.FaintTextColor : theme.TextColor,
                                TextWrap: TextWrap.NoWrap,
                            }
                        )
                    }
                    if meta.KeyLabel != "" {
                        items.Add(
                            Text{
                                Content: meta.KeyLabel,
                                FontFamily: theme.MonoFontFamily,
                                FontSize: theme.CodeFontSize,
                                Color: theme.LinkColor,
                                TextWrap: TextWrap.NoWrap,
                            }
                        )
                    }
                    if meta.PreviewText != "" {
                        items.Add(
                            Text{
                                Content: meta.PreviewText,
                                FontFamily: theme.MonoFontFamily,
                                FontSize: theme.CodeFontSize,
                                Color: theme.MutedTextColor,
                                TextWrap: TextWrap.NoWrap,
                                TextTrimming: TextTrimming.Ellipsis,
                            }
                        )
                    }
                    if meta.StatusTag != "" {
                        items.Add(
                            Container{
                                Margin: Edges{Left: 4.0},
                                Padding: Edges{Left: 5.0, Right: 5.0, Top: 1.0, Bottom: 1.0},
                                BackgroundColor: Color.Rgba(255, 255, 255, 14),
                                BorderRadius: 4.0,
                                Text{
                                    Content: meta.StatusTag,
                                    FontFamily: theme.MonoFontFamily,
                                    FontSize: 10.0,
                                    Color: meta.StatusColor,
                                    TextWrap: TextWrap.NoWrap,
                                },
                            }
                        )
                    }
                    return Row{AlignItems: AlignItems.Center, Gap: 6.0, Children: items,}
                },
            },
            "element-tree"
        )
    }

    private func BuildBreadcrumbs(theme DevToolsTheme) Blob {
        let selected = session.SelectedNode()
        let path = session.NodePath(selected.Id)
        let labels = List[string]()
        for i in 0 ... path.Count {
            let item = path[i]
            let text = if item.Key != "" {
                "#" + item.Key
            } else if item.CellName != "" && (i == 0 || path[i - 1].CellName != item.CellName) {
                item.CellName
            } else {
                SemanticKind(item, Fields(item))
            }
            labels.Add(text)
        }
        let rightPane = detailsHidden ? 0.0 : (detailsWidth > 0.0 ? detailsWidth : Math.Max(460.0, layoutWidth * 0.56))
        let treePaneW = Math.Max(220.0, layoutWidth - rightPane - 32.0)
        let maxChars = int32(Math.Max(18.0, treePaneW / 8.5))
        var start = path.Count - 1
        var used = start >= 0 ? labels[start].Length : 0
        while start > 0 {
            let prevLen = labels[start - 1].Length + 3
            if used + prevLen + 4 > maxChars {
                break
            }
            start -= 1
            used += prevLen
        }
        let crumbs = List[Blob]()
        if start > 0 {
            crumbs.Add(
                Text{
                    Content: "…",
                    FontFamily: theme.MonoFontFamily,
                    FontSize: theme.CodeFontSize,
                    Color: theme.FaintTextColor,
                    TextWrap: TextWrap.NoWrap,
                }
            )
        }
        for i in start ... path.Count {
            let item = path[i]
            let isLast = i == path.Count - 1
            if i > start || start > 0 {
                crumbs.Add(
                    Text{
                        Content: "›",
                        FontSize: theme.CodeFontSize,
                        Color: theme.FaintTextColor,
                        TextWrap: TextWrap.NoWrap,
                    }
                )
            }
            let targetId = item.Id
            crumbs.Add(
                Container{
                    Padding: Edges{Left: 4.0, Right: 4.0, Top: 2.0, Bottom: 2.0},
                    BorderRadius: 4.0,
                    BackgroundColor: isLast ? Color.Rgba(71, 138, 209, 34) : Color.Transparent,
                    OnClick: () -> {
                        session.SelectNode(targetId)
                        Rebuild()
                    },
                    Text{
                        Content: labels[i],
                        FontFamily: theme.MonoFontFamily,
                        FontSize: theme.CodeFontSize,
                        Color: isLast ? theme.TextColor : theme.MutedTextColor,
                        TextWrap: TextWrap.NoWrap,
                        TextTrimming: TextTrimming.Ellipsis,
                    },
                }
            )
        }
        return Row{
            Key: "tree-breadcrumbs",
            Width: Length.Percent(100),
            Height: 28.0,
            FlexShrink: 0.0,
            AlignItems: AlignItems.Center,
            Gap: 4.0,
            Padding: Edges{Left: theme.Spacing * 2.0, Right: theme.Spacing * 2.0},
            BackgroundColor: theme.PanelColor,
            BorderWidth: Edges{Top: theme.BorderWidth},
            BorderColor: Edges[Color]{Top: theme.BorderColor},
            OverflowX: Overflow.Hidden,
            Children: crumbs,
        }
    }

    private func BuildInspector(theme DevToolsTheme) Blob {
        let node = session.SelectedNode()
        if node.Id == "" {
            return DevToolsControls.EmptyState("No root")
        }
        let fields = Fields(node)
        let semanticKind = SemanticKind(node, fields)
        let border = Box(fields, "borderBox")
        let contentBox = Box(fields, "contentBox")
        let details = List[Blob]()
        let textNode = node.TypeName == "Text" || node.TypeName == "TextEntry" || node.TypeName == "Editor"

        details.Add(BoxDiagram(node, fields, border, contentBox, theme))
        details.Add(BuildOverrides(node, theme))

        let items = List[DevToolsPropertyItem]()
        AddValue(items, "Layout", "Position", Number(border[0]) + ", " + Number(border[1]), false, theme, "")
        AddValue(items, "Layout", "Size", Number(border[2]) + " × " + Number(border[3]), false, theme, "")
        let paddingSummary = EdgeSummary(fields, "padding")
        if paddingSummary != "" {
            AddValue(items, "Layout", "Padding", paddingSummary, false, theme, "Padding")
        }
        let marginSummary = EdgeSummary(fields, "margin")
        if marginSummary != "" {
            AddValue(items, "Layout", "Margin", marginSummary, false, theme, "Margin")
        }
        if (fields.GetValueOrDefault("overflowX", "") + fields.GetValueOrDefault("overflowY", "")).Contains("Scroll") {
            AddValue(
                items,
                "Layout",
                "Scroll",
                fields.GetValueOrDefault("scrollOffset", "") + " / " + fields.GetValueOrDefault("contentSize", ""),
                false,
                theme,
                ""
            )
        }
        AddSet(items, "Layout", fields, LayoutNames, textNode, theme)
        AddSet(items, "Style", fields, StyleNames, textNode, theme)
        if node.LayerReasons != "" {
            AddValue(items, "Style", "Layer promotion", node.LayerReasons, false, theme, "")
        }
        if textNode && (node.TextLength > 0 || node.Caret != nil) {
            let caretText = if let caret = node.Caret {
                "caret " + caret.ToString()
            } else {
                ""
            }
            let selText = if let sel = node.SelectionLength {
                sel > 0 ? ", sel " + sel.ToString() : ""
            } else {
                ""
            }
            let summary = node.TextLength.ToString() + " chars" + (caretText != "" ? " · " + caretText + selText : "")
            AddValue(items, "Style", "TextState", summary, false, theme, "")
        }

        let hitText = if node.Actionable {
            node.ActionPoint != "" ? "Actionable (" + node.ActionPoint + ")" : "Actionable"
        } else if node.ActionStatus != "" {
            node.ActionStatus
        } else {
            ""
        }
        AddValue(items, "Hit-Test & Semantics", "Hit test", hitText, false, theme, "")
        AddValue(
            items,
            "Hit-Test & Semantics",
            "State",
            Flags(fields, []string{"hovered", "pressed", "focused", "disabled", "focusable"}),
            false,
            theme,
            ""
        )
        AddValue(
            items,
            "Hit-Test & Semantics",
            "Handlers",
            Flags(fields, []string{"hasClickHandler", "hasPointerHandlers", "hasKeyboardHandlers"}),
            false,
            theme,
            ""
        )
        AddValue(items, "Hit-Test & Semantics", "Accessibility", Accessible(fields), false, theme, "")
        AddFields(items, "Changes", node.Changes, theme)

        let sections = List[string]()
        for item in items {
            if !sections.Contains(item.Section) && !collapsedSections.Contains(item.Section) {
                sections.Add(item.Section)
            }
        }
        details.Add(
            DevToolsControls.PropertyGrid(
                items.ToArray(),
                sections.ToArray(),
                (section string, expanded bool) -> {
                    collapsedSections.Remove(section)
                    if !expanded {
                        collapsedSections.Add(section)
                    }
                    Rebuild()
                }
            )
        )
        details.Add(
            Row{
                JustifyContent: JustifyContent.End,
                DevToolsControls.ButtonControl(
                    showDefaults ? "Hide defaults" : "Show defaults",
                    () -> {
                        showDefaults = !showDefaults
                        Rebuild()
                    }
                ),
            }
        )

        let badges = List[Blob]()
        if session.NodeOverrides(node.Id) != nil {
            badges.Add(DevToolsControls.Badge("OVERRIDDEN", DevToolsTone.Info))
        }
        if fields.GetValueOrDefault("focused", "").Equals("true", StringComparison.OrdinalIgnoreCase) {
            badges.Add(DevToolsControls.Badge("FOCUSED", DevToolsTone.Success))
        }
        if !node.Visible {
            badges.Add(DevToolsControls.Badge("HIDDEN", DevToolsTone.Warning))
        } else if node.Clipped {
            badges.Add(DevToolsControls.Badge("CLIPPED", DevToolsTone.Warning))
        }
        if node.LayerReasons != "" {
            badges.Add(DevToolsControls.Badge("LAYER", DevToolsTone.Warning))
        }

        let headerTitle = if node.Key != "" {
            semanticKind + " #" + node.Key
        } else {
            semanticKind
        }
        let headerSubParts = List[string]()
        if node.CellName != "" {
            headerSubParts.Add(node.CellName)
        }
        if border[2] > 0.0 || border[3] > 0.0 {
            headerSubParts.Add(
                Number(border[0]) + ", " + Number(border[1]) + " · " + Number(border[2]) + " × " + Number(border[3])
            )
        }

        return Column{
            Key: "inspector",
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            BackgroundColor: theme.PanelColor,
            Row{
                Key: "inspector-header",
                Width: Length.Percent(100),
                FlexShrink: 0.0,
                AlignItems: AlignItems.Center,
                Gap: theme.ControlGap,
                Padding: Edges{
                    Left: theme.PanelPadding,
                    Right: theme.PanelPadding,
                    Top: theme.Spacing * 1.5,
                    Bottom: theme.Spacing * 1.5,
                },
                BorderWidth: Edges{Bottom: theme.BorderWidth},
                BorderColor: Edges[Color]{Bottom: theme.BorderColor},
                Column{
                    Key: "inspector-node-name",
                    FlexGrow: 1.0,
                    MinWidth: 0,
                    Gap: 2.0,
                    Text{
                        Content: headerTitle,
                        FontFamily: theme.FontFamily,
                        FontSize: 15.0,
                        FontWeight: 600.0,
                        Color: theme.TextColor,
                        TextWrap: TextWrap.NoWrap,
                        TextTrimming: TextTrimming.Ellipsis,
                    },
                    Text{
                        Content: String.Join(" · ", headerSubParts),
                        FontFamily: theme.MonoFontFamily,
                        FontSize: theme.CodeFontSize,
                        Color: theme.MutedTextColor,
                        TextWrap: TextWrap.NoWrap,
                        TextTrimming: TextTrimming.Ellipsis,
                    },
                },
                Row{AlignItems: AlignItems.Center, Gap: 6.0, FlexShrink: 0.0, Children: badges,},
            },
            Column{
                Key: "details-viewport",
                Width: Length.Percent(100),
                Height: 0,
                FlexGrow: 1.0,
                MinHeight: 0,
                Padding: Edges{
                    Left: theme.PanelPadding,
                    Right: theme.PanelPadding,
                    Top: theme.Spacing * 1.5,
                    Bottom: theme.PanelPadding,
                },
                Gap: theme.Spacing * 1.5,
                OverflowY: Overflow.Scroll,
                OverflowX: Overflow.Hidden,
                ScrollbarY: theme.Scrollbar,
                Children: details,
            },
        }
    }

    private func EdgeSummary(fields Dictionary[string, string], prefix string) string {
        let l = CompactEdge(fields.GetValueOrDefault(prefix + "Left", ""))
        let t = CompactEdge(fields.GetValueOrDefault(prefix + "Top", ""))
        let r = CompactEdge(fields.GetValueOrDefault(prefix + "Right", ""))
        let b = CompactEdge(fields.GetValueOrDefault(prefix + "Bottom", ""))
        if l == "" && t == "" && r == "" && b == "" {
            return ""
        }
        let lv = l == "" ? "0" : l
        let tv = t == "" ? "0" : t
        let rv = r == "" ? "0" : r
        let bv = b == "" ? "0" : b
        if lv == "0" && tv == "0" && rv == "0" && bv == "0" {
            return ""
        }
        if lv == tv && tv == rv && rv == bv {
            return lv + "px"
        }
        if tv == bv && lv == rv {
            return tv + "px " + lv + "px"
        }
        return tv + " " + rv + " " + bv + " " + lv
    }

    private func CompactEdge(raw string) string {
        if raw == "" || raw == "unset" || raw == "0" || raw == "0px" {
            return ""
        }
        return raw.EndsWith("px") ? raw.Substring(0, raw.Length - 2) : raw
    }

    private func AddFields(items List[DevToolsPropertyItem], section string, text string, theme DevToolsTheme) {
        if text == "" {
            return
        }
        for field in text.Split("; ") {
            let separator = field.IndexOf(" = ")
            if separator <= 0 {
                AddValue(items, section, section, field, false, theme, "")
            } else {
                let label = Char.ToUpperInvariant(field[0]).ToString() + field.Substring(1, separator - 1)
                AddValue(items, section, label, field.Substring(separator + 3), false, theme, "")
            }
        }
    }

    private func Fields(node DiagnosticTreeNode) Dictionary[string, string] {
        let fields = Dictionary[string, string]()
        for text in[]string{node.Properties, node.Computed, node.Layout, node.State, node.Events, node.Accessibility} {
            for field in text.Split("; ") {
                let separator = field.IndexOf(" = ")
                if separator > 0 {
                    fields[field.Substring(0, separator)] = field.Substring(separator + 3)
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
        theme DevToolsTheme
    ) {
        for name in names.Split(' ') {
            let value = fields.GetValueOrDefault(name, "")
            let unset = value == "" || value.Replace("unset", "").Replace(",", "") == ""
            let muted = unset || DefaultValues.Contains(";" + name + "=" + value + ";")
            if (showDefaults || !muted) && (text || !TextNames.Contains(";" + name + ";")) {
                let label = Char.ToUpperInvariant(name[0]).ToString() + name.Substring(1)
                let shown = unset ? "unset" : name.EndsWith("Color") ? Hex(value) : Compact(value)
                let overrideProp = EditableNames.Contains(";" + name + ";") ? label : ""
                AddValue(items, section, label, shown, muted, theme, overrideProp)
            }
        }
    }

    private func AddValue(
        items List[DevToolsPropertyItem],
        section string,
        label string,
        value string,
        muted bool,
        theme DevToolsTheme,
        overrideProp string
    ) {
        if value == "" || items.Exists((item DevToolsPropertyItem) -> item.Id == section + ":" + label) {
            return
        }
        let content = Text{
            Content: value,
            FontFamily: theme.MonoFontFamily,
            FontSize: theme.CodeFontSize,
            Color: muted ? theme.FaintTextColor : theme.TextColor,
            TextWrap: TextWrap.Wrap,
        }
        let inner Blob = if value.StartsWith("#") {
            Container{
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                Gap: theme.Spacing,
                Container{
                    Width: 12.0,
                    Height: 12.0,
                    BorderRadius: 3.0,
                    BorderWidth: theme.BorderWidth,
                    BorderColor: theme.StrongBorderColor,
                    BackgroundColor: Swatch(value),
                },
                content,
            }
        } else {
            content
        }
        let editor Blob = if overrideProp != "" && value != "unset" {
            let capturedProp = overrideProp
            let capturedVal = value
            Container{
                Padding: Edges{Left: 4.0, Right: 4.0, Top: 1.0, Bottom: 1.0},
                BorderRadius: 4.0,
                OnClick: () -> {
                    session.SetSelectedOverrideProperty(capturedProp)
                    session.SetOverrideText(capturedVal)
                    Rebuild()
                },
                inner,
            }
        } else {
            inner
        }
        items.Add(DevToolsPropertyItem{Id: section + ":" + label, Label: label, Section: section, Editor: editor,})
    }

    private func Compact(value string) string {
        let parts = value.Replace("px", "").Split(",")
        return Array.TrueForAll(parts, (part string) -> part == parts[0]) ? parts[0] : String.Join(" ", parts)
    }

    private func Flags(fields Dictionary[string, string], names[]string) string {
        let labels = List[string]()
        for name in names {
            if fields.GetValueOrDefault(name, "").Equals("true", StringComparison.OrdinalIgnoreCase) {
                labels.Add(
                    name.StartsWith("has") ? name
                        .Substring(3)
                        .Replace("Handlers", "")
                        .Replace("Handler", "") : Char
                        .ToUpperInvariant(name[0]).ToString() + name.Substring(1)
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
        if fields.GetValueOrDefault("hidden", "").Equals("true", StringComparison.OrdinalIgnoreCase) {
            return role + ", hidden"
        }
        let name = fields.GetValueOrDefault("name", "")
        let parts = List[string]([]string{name == "" ? role : role + " \"" + name + "\""})
        for key in[]string{"description", "value", "checked", "selected", "expanded", "required", "invalid", "busy"} {
            let value = fields.GetValueOrDefault(key, "")
            if value != "" && value != "Unspecified" && !value.Equals("false", StringComparison.OrdinalIgnoreCase) {
                parts.Add(key + " " + value)
            }
        }
        return String.Join(", ", parts)
    }

    private func Hex(value string) string {
        let parts = value.Split(",")
        if parts.Length != 4 {
            return value
        }
        var normalized = false
        for i in 0 ... 4 {
            if parts[i].Contains(".") {
                normalized = true
            }
        }
        let channels = [4]int32
        for i in 0 ... 4 {
            if !Double.TryParse(parts[i], NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed) {
                return value
            }
            channels[i] = Math.Clamp(int32(Math.Round(normalized ? parsed * 255.0 : parsed)), 0, 255)
        }
        var text = "#"
        for i in 0 ... (channels[3] == 255 ? 3 : 4) {
            text += channels[i].ToString("X2")
        }
        return text
    }

    private func Swatch(hex string) Color -> if Color.TryParse(hex, out var parsed) {
        parsed
    } else {
        Color.Transparent
    }

    private func Box(fields Dictionary[string, string], name string)[]float64 {
        let result = [4]float64
        let parts = fields
            .GetValueOrDefault(name, "")
            .Replace("·", " ")
            .Replace("×", " ")
            .Replace(",", " ")
            .Split(" ", StringSplitOptions.RemoveEmptyEntries)
        for i in 0 ... Math.Min(4, parts.Length) {
            result[i] = Double.Parse(parts[i], CultureInfo.InvariantCulture)
        }
        return result
    }

    private func Number(value float64) string -> Math.Round(value, 1).ToString(CultureInfo.InvariantCulture)

    private func BoxDiagram(
        node DiagnosticTreeNode,
        fields Dictionary[string, string],
        borderBox[]float64,
        contentBox[]float64,
        theme DevToolsTheme
    ) Blob {
        let paddingBox = Box(fields, "paddingBox")
        let marginBox = Box(fields, "marginBox")
        let size = Container{
            AlignItems: AlignItems.Center,
            Padding: Edges{Left: 8.0, Right: 8.0, Top: 4.0, Bottom: 4.0},
            BackgroundColor: Color.Rgba(71, 138, 209, 32),
            BorderWidth: 1.0,
            BorderColor: Color.Rgba(71, 138, 209, 110),
            BorderRadius: 4.0,
            Text{
                Content: Number(contentBox[2]) + " × " + Number(contentBox[3]),
                FontFamily: theme.MonoFontFamily,
                FontSize: theme.CodeFontSize,
                FontWeight: 600.0,
                Color: theme.TextColor,
                TextWrap: TextWrap.NoWrap,
            },
        }
        let padding = BoxLayer(
            "pad",
            paddingBox,
            contentBox,
            size,
            Color.Rgba(108, 188, 95, 16),
            Color.Rgba(108, 188, 95, 68),
            theme
        )
        let margin = BoxLayer(
            "margin",
            marginBox,
            borderBox,
            padding,
            theme.SunkenColor,
            theme.StrongBorderColor,
            theme
        )

        let cardChildren = List[Blob]()
        cardChildren.Add(margin)
        if node.Clipped {
            let clip = Box(fields, "clipBox")
            cardChildren.Add(
                Row{
                    AlignItems: AlignItems.Center,
                    JustifyContent: JustifyContent.SpaceBetween,
                    Padding: Edges{Left: 6.0, Right: 6.0, Top: 3.0, Bottom: 3.0},
                    BackgroundColor: Color.Rgba(249, 162, 56, 20),
                    BorderRadius: 4.0,
                    Text{
                        Content: "Clipped visible rect",
                        FontSize: theme.CodeFontSize,
                        Color: Color.Hex(0xF9A238),
                        TextWrap: TextWrap.NoWrap,
                    },
                    Text{
                        Content: Number(clip[0]) +
                            ", " +
                            Number(clip[1]) +
                            " · " +
                            Number(clip[2]) +
                            " × " +
                            Number(clip[3]),
                        FontFamily: theme.MonoFontFamily,
                        FontSize: theme.CodeFontSize,
                        Color: theme.TextColor,
                        TextWrap: TextWrap.NoWrap,
                    },
                }
            )
        }
        return Column{Key: "box-diagram", Width: Length.Percent(100), Gap: 6.0, Children: cardChildren,}
    }

    private func BoxLayer(
        label string,
        outer[]float64,
        inner[]float64,
        child Blob,
        fill Color,
        stroke Color,
        theme DevToolsTheme
    ) Container {
        let edge = (value float64) -> Text{
            Content: Math.Abs(value) < 0.05 ? "0" : Number(value),
            FontFamily: theme.MonoFontFamily,
            FontSize: 10.0,
            Color: Math.Abs(value) < 0.05 ? theme.FaintTextColor : theme.MutedTextColor,
            TextWrap: TextWrap.NoWrap,
        }
        return Container{
            Padding: Edges{Left: 6.0, Right: 6.0, Top: 2.0, Bottom: 2.0},
            BackgroundColor: fill,
            BorderWidth: 1.0,
            BorderColor: stroke,
            BorderRadius: 5.0,
            Container{
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                Container{
                    FlexGrow: 1.0,
                    FlexBasis: 0,
                    Text{
                        Content: label,
                        FontFamily: theme.MonoFontFamily,
                        FontSize: 10.0,
                        Color: theme.FaintTextColor,
                        TextWrap: TextWrap.NoWrap,
                    },
                },
                edge(inner[1] - outer[1]),
                Container{FlexGrow: 1.0, FlexBasis: 0},
            },
            Container{
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                Gap: 6.0,
                edge(inner[0] - outer[0]),
                Container{FlexGrow: 1.0, child},
                edge(outer[0] + outer[2] - inner[0] - inner[2]),
            },
            Container{AlignItems: AlignItems.Center, edge(outer[1] + outer[3] - inner[1] - inner[3]),},
        }
    }

    private func BuildOverrides(node DiagnosticTreeNode, theme DevToolsTheme) Blob {
        let propOptions = List[DevToolsOption]()
        for name in session.OverrideProperties {
            propOptions.Add(DevToolsOption{Id: name, Label: name})
        }
        let propPicker = DevToolsControls.Select(
            "override-property",
            propOptions.ToArray(),
            session.SelectedOverrideProperty,
            (id string) -> {
                session.SetSelectedOverrideProperty(id)
                Rebuild()
            },
            "Override property",
            178.0
        )
        let placeholder = if session.SelectedOverrideProperty.EndsWith("Color") {
            "#1E293B"
        } else if session.SelectedOverrideProperty == "Opacity" {
            "0.85"
        } else {
            "12px"
        }
        let entry = DevToolsControls.Input(
            session.OverrideText,
            (value string) -> {
                session.SetOverrideText(value)
                Rebuild()
            },
            placeholder,
            "Style override",
            key: "override-entry",
            width: Length.Percent(100)
        )
        let disabled = !session.IsSample && !session.Capabilities.RuntimeOverrides
        let apply = DevToolsControls.ButtonControl(
            "Apply",
            () -> {
                session.ApplyOverride()
                Rebuild()
            },
            key: "override-apply",
            disabled: session.OverrideText == "" || disabled
        )
        let reset = DevToolsControls.ButtonControl(
            "Reset",
            () -> {
                session.ResetOverride()
                Rebuild()
            },
            key: "override-reset",
            disabled: disabled
        )

        let cardItems = List[Blob]()
        cardItems.Add(
            Row{
                Width: Length.Percent(100),
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.SpaceBetween,
                Text{
                    Content: "Live override",
                    FontSize: theme.CaptionFontSize,
                    FontWeight: 600.0,
                    Color: session.NodeOverrides(node.Id) != nil ? theme.LinkColor : theme.MutedTextColor,
                    TextWrap: TextWrap.NoWrap,
                },
                Text{
                    Content: "Click any style value to edit",
                    FontSize: theme.CodeFontSize,
                    Color: theme.FaintTextColor,
                    TextWrap: TextWrap.NoWrap,
                },
            }
        )
        cardItems.Add(
            Row{
                Width: Length.Percent(100),
                AlignItems: AlignItems.Center,
                Gap: 6.0,
                propPicker,
                Container{Width: 0, MinWidth: 72.0, FlexGrow: 1.0, entry,},
                apply,
                reset,
            }
        )
        if let activeMap = session.NodeOverrides(node.Id) {
            let chips = List[Blob]()
            for pair in activeMap {
                chips.Add(
                    Container{
                        Padding: Edges{Left: 6.0, Right: 6.0, Top: 2.0, Bottom: 2.0},
                        BackgroundColor: Color.Rgba(71, 138, 209, 34),
                        BorderWidth: 1.0,
                        BorderColor: Color.Rgba(71, 138, 209, 96),
                        BorderRadius: 4.0,
                        Text{
                            Content: pair.Key + ": " + pair.Value,
                            FontFamily: theme.MonoFontFamily,
                            FontSize: theme.CodeFontSize,
                            Color: theme.TextColor,
                            TextWrap: TextWrap.NoWrap,
                        },
                    }
                )
            }
            cardItems.Add(Row{Width: Length.Percent(100), FlexWrap: FlexWrap.Wrap, Gap: 6.0, Children: chips,})
        }
        return Column{
            Key: "overrides",
            Width: Length.Percent(100),
            Gap: 8.0,
            Padding: Edges{Left: 10.0, Right: 10.0, Top: 8.0, Bottom: 8.0},
            BackgroundColor: theme.SunkenColor,
            BorderWidth: theme.BorderWidth,
            BorderColor: theme.BorderColor,
            BorderRadius: theme.RadiusSm,
            Children: cardItems,
        }
    }

    private func BuildStatusBar(theme DevToolsTheme) Blob {
        let dotColor = if session.State == DiagnosticConnectionState.Connected {
            Color.Hex(0x6CBC5F)
        } else if session.State == DiagnosticConnectionState.Faulted {
            theme.DangerColor
        } else if session.State == DiagnosticConnectionState.Connecting
        || session.State == DiagnosticConnectionState.Reconnecting {
            Color.Hex(0xF9A238)
        } else {
            theme.FaintTextColor
        }
        let targetWin = session.SelectedWindow()
        let appName = if session.Endpoint.ApplicationName != "" {
            session.Endpoint.ApplicationName
        } else if targetWin.Title != "" {
            targetWin.Title
        } else {
            "No target"
        }
        let pidPart = session.Endpoint.ProcessId > 0 ? "PID " + session.Endpoint.ProcessId.ToString() : ""
        let leftSummary = if pidPart != "" {
            session.State.ToString() + " · " + appName + " (" + pidPart + ")"
        } else {
            session.State.ToString() + " · " + appName
        }
        let rightParts = List[string]()
        if targetWin.Dimensions != "" && targetWin.Dimensions != "unknown size" {
            let scaleText = targetWin.Scale != "" ? " @ " + targetWin.Scale : ""
            rightParts.Add(targetWin.Dimensions + scaleText)
        }
        if session.Sequence > 0 {
            rightParts.Add("Seq #" + session.Sequence.ToString())
        }
        let overrideCount = session.ActiveOverrideCount
        if overrideCount > 0 {
            rightParts.Add(overrideCount.ToString() + (overrideCount == 1 ? " override" : " overrides"))
        }
        return Row{
            Key: "status-bar",
            Width: Length.Percent(100),
            Height: 26.0,
            FlexShrink: 0.0,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.SpaceBetween,
            Padding: Edges{Left: theme.Spacing * 2.0, Right: theme.Spacing * 2.0},
            BackgroundColor: theme.PanelColor,
            BorderWidth: Edges{Top: theme.BorderWidth},
            BorderColor: Edges[Color]{Top: theme.BorderColor},
            Row{
                AlignItems: AlignItems.Center,
                Gap: 8.0,
                Container{Width: 7.0, Height: 7.0, BorderRadius: 4.0, BackgroundColor: dotColor,},
                Text{
                    Content: leftSummary,
                    FontFamily: theme.MonoFontFamily,
                    FontSize: theme.CodeFontSize,
                    Color: theme.MutedTextColor,
                    TextWrap: TextWrap.NoWrap,
                },
            },
            Text{
                Content: String.Join(" · ", rightParts),
                FontFamily: theme.MonoFontFamily,
                FontSize: theme.CodeFontSize,
                Color: theme.MutedTextColor,
                TextWrap: TextWrap.NoWrap,
            },
        }
    }

    private func BuildActivity(theme DevToolsTheme) Blob {
        let header = List[Blob]()
        header.Add(
            DevToolsControls.Tabs(
                "activity-view",
                []DevToolsTabItem{
                    DevToolsTabItem{Id: "drawer-console", Label: "Console " + session.Logs.Count.ToString()},
                    DevToolsTabItem{Id: "drawer-captures", Label: "Captures " + session.Screenshots.Count.ToString()},
                },
                showCaptures ? "drawer-captures" : "drawer-console",
                (id string) -> {
                    showCaptures = id == "drawer-captures"
                    Rebuild()
                },
                "Activity view",
                segmented: true
            )
        )
        header.Add(Container{Key: "activity-space", FlexGrow: 1.0})
        if !showCaptures {
            header.Add(
                DevToolsControls.ButtonControl(
                    "Clear",
                    () -> {
                        session.ClearLogs()
                        Rebuild()
                    },
                    key: "clear-logs",
                    leading: DevToolsIcons.Create("clear_all", 16.0)
                )
            )
        }
        header.Add(
            DevToolsControls.ButtonControl(
                "Capture",
                () -> {
                    session.CaptureScreenshot()
                    Rebuild()
                },
                key: "capture-bottom",
                leading: DevToolsIcons.Create("screenshot_monitor", 16.0),
                disabled: !session.IsSample && session.State != DiagnosticConnectionState.Connected
            )
        )
        let rows = if showCaptures {
            DevToolsControls.VirtualRows(session.Screenshots, 68.0, (shot DiagnosticScreenshot) -> shot.Id, captureRow)
        } else {
            DevToolsControls.VirtualRows(
                session.Logs,
                theme.ControlHeight,
                (entry DiagnosticLogEntry) -> entry.Id,
                logRow,
                followEnd: true
            )
        }
        rows.Key = showCaptures ? "capture-rows" : "log-rows"
        rows.Width = Length.Percent(100)
        rows.Height = 0
        rows.MinHeight = 0
        rows.FlexGrow = 1.0
        rows.OverflowY = Overflow.Scroll
        rows.ScrollbarY = theme.Scrollbar
        let body Blob = if showCaptures && session.Screenshots.Count == 0 {
            Container{
                Key: "captures-empty",
                Height: 0,
                MinHeight: 0,
                FlexGrow: 1.0,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                DevToolsControls.EmptyState("No captures", "Select Capture to snapshot the target window."),
            }
        } else {
            rows
        }
        return Column{
            Key: "activity",
            Width: Length.Percent(100),
            Height: 0,
            MinHeight: 0,
            FlexGrow: 3.0,
            BackgroundColor: theme.PanelColor,
            BorderWidth: Edges{Top: theme.BorderWidth},
            BorderColor: Edges[Color]{Top: theme.BorderColor},
            Row{
                Key: "activity-header",
                Width: Length.Percent(100),
                AlignItems: AlignItems.Center,
                Gap: theme.ControlGap,
                Padding: Edges{
                    Left: theme.Spacing * 2.0,
                    Right: theme.Spacing * 2.0,
                    Top: theme.Spacing * 1.5,
                    Bottom: theme.Spacing * 1.5,
                },
                Children: header,
            },
            body,
        }
    }

    private func BuildLogRow(entry DiagnosticLogEntry) Blob {
        let theme = DevToolsTheme.Ink
        let tone = if entry.Level == "error" {
            DevToolsTone.Danger
        } else if entry.Level == "warn" || entry.Level == "warning" {
            DevToolsTone.Warning
        } else if entry.Level == "info" {
            DevToolsTone.Info
        } else {
            DevToolsTone.Neutral
        }
        return Row{
            Width: Length.Percent(100),
            AlignItems: AlignItems.Center,
            Gap: theme.ControlGap,
            Padding: Edges{
                Left: theme.ControlPadding,
                Right: theme.ControlPadding,
                Top: theme.Spacing,
                Bottom: theme.Spacing,
            },
            Text{
                Key: "log-time",
                Content: entry.Timestamp,
                FontFamily: theme.MonoFontFamily,
                FontSize: theme.CodeFontSize,
                Color: theme.MutedTextColor,
                TextWrap: TextWrap.NoWrap,
            },
            Container{
                Key: "log-level",
                Width: theme.ControlHeight * 2.0,
                FlexShrink: 0.0,
                AlignItems: AlignItems.Start,
                DevToolsControls.Badge(entry.Level.ToUpperInvariant(), tone),
            },
            Text{
                Key: "log-source",
                Content: entry.Source,
                Width: theme.ControlHeight * 3.0,
                FlexShrink: 0.0,
                Color: theme.MutedTextColor,
                TextWrap: TextWrap.NoWrap,
                TextTrimming: TextTrimming.Ellipsis,
            },
            Text{
                Key: "log-message",
                Content: entry.Message,
                Width: 0,
                MinWidth: 0,
                FlexGrow: 1.0,
                TextWrap: TextWrap.NoWrap,
                TextTrimming: TextTrimming.Ellipsis,
            },
        }
    }

    private func BuildCaptureRow(capture DiagnosticScreenshot) Blob {
        let theme = DevToolsTheme.Ink
        let items = List[Blob]()
        if let image = capture.Image {
            items.Add(
                Container{
                    Width: 92.0,
                    Height: 56.0,
                    FlexShrink: 0.0,
                    BorderRadius: 4.0,
                    BorderWidth: theme.BorderWidth,
                    BorderColor: theme.BorderColor,
                    Overflow: Overflow.Hidden,
                    BackgroundColor: theme.CanvasColor,
                    BackgroundImageSource: image,
                    BackgroundImageFit: ContentFit.Contain,
                }
            )
        }
        items.Add(
            Column{
                Width: 0,
                MinWidth: 0,
                FlexGrow: 1.0,
                Gap: 2.0,
                Text{
                    Key: "capture-window",
                    Content: capture.WindowName,
                    TextWrap: TextWrap.NoWrap,
                    TextTrimming: TextTrimming.Ellipsis,
                },
                Text{
                    Key: "capture-time",
                    Content: capture.CapturedAt + " · " + capture.Bytes,
                    FontFamily: theme.MonoFontFamily,
                    FontSize: theme.CodeFontSize,
                    Color: theme.MutedTextColor,
                    TextWrap: TextWrap.NoWrap,
                },
            }
        )
        items.Add(
            Text{
                Key: "capture-dimensions",
                Content: capture.Dimensions,
                FontFamily: theme.MonoFontFamily,
                FontSize: theme.CodeFontSize,
                TextWrap: TextWrap.NoWrap,
            }
        )
        return Row{
            Width: Length.Percent(100),
            AlignItems: AlignItems.Center,
            Gap: theme.ControlGap,
            Padding: Edges{Left: theme.ControlPadding, Right: theme.ControlPadding, Top: 6.0, Bottom: 6.0,},
            Children: items,
        }
    }
}

package GooDevTools

import Goo
import System
import System.Collections.Generic

internal enum DevToolsTone {
    Neutral;
    Info;
    Success;
    Warning;
    Danger;
}

internal class DevToolsTheme {
    internal let CanvasColor Color = Color.Hex(0x11141B)
    internal let PanelColor Color = Color.Hex(0x181C25)
    internal let SunkenColor Color = Color.Hex(0x0D1016)
    internal let OverlayColor Color = Color.Hex(0x1E2330)
    internal let HoverColor Color = Color.Hex(0x252B3A)
    internal let SelectedColor Color = Color.Rgba(71, 138, 209, 52)
    internal let BorderColor Color = Color.Hex(0x2A303E)
    internal let StrongBorderColor Color = Color.Hex(0x3C4457)
    internal let TextColor Color = Color.Hex(0xE6EAF2)
    internal let MutedTextColor Color = Color.Hex(0x9BA4B5)
    internal let FaintTextColor Color = Color.Hex(0x677084)
    internal let AccentColor Color = Color.Hex(0x478AD1)
    internal let LinkColor Color = Color.Hex(0x6CB0F6)
    internal let FocusColor Color = Color.Hex(0x5FA5F5)
    internal let InfoColor Color = Color.Hex(0x478AD1)
    internal let SuccessColor Color = Color.Hex(0x6CBC5F)
    internal let WarningColor Color = Color.Hex(0xF9A238)
    internal let DangerColor Color = Color.Hex(0xE55B5B)
    internal let FontFamily string = "Vend Sans"
    internal let MonoFontFamily string = "JetBrains Mono"
    internal let FontSize float64 = 13.0
    internal let CaptionFontSize float64 = 12.0
    internal let CodeFontSize float64 = 11.5
    internal let LineHeight float64 = 1.35
    internal let Spacing float64 = 4.0
    internal let ControlGap float64 = 6.0
    internal let ControlHeight float64 = 28.0
    internal let ControlPadding float64 = 8.0
    internal let PanelPadding float64 = 12.0
    internal let BorderWidth float64 = 1.0
    internal let PanelRadius float64 = 8.0
    internal let RadiusSm float64 = 4.0
    internal let RadiusMd float64 = 6.0
    internal let ElevationMd BoxShadow = BoxShadow(0.0, 4.0, 14.0, Color.Rgba(0, 0, 0, 110))
    internal let Scrollbar Scrollbar = Scrollbar{
        Visibility: ScrollbarVisibility.Auto,
        Thickness: 8.0,
        Inset: 2.0,
        ThumbColor: Color.Rgba(155, 164, 181, 95),
        ThumbHoverColor: Color.Rgba(155, 164, 181, 155),
        ThumbActiveColor: Color.Rgba(155, 164, 181, 210),
        TrackColor: Color.Transparent,
    }
    internal let ScrollbarAlways Scrollbar = Scrollbar{
        Visibility: ScrollbarVisibility.Always,
        Thickness: 8.0,
        Inset: 2.0,
        ThumbColor: Color.Rgba(155, 164, 181, 95),
        ThumbHoverColor: Color.Rgba(155, 164, 181, 155),
        ThumbActiveColor: Color.Rgba(155, 164, 181, 210),
        TrackColor: Color.Transparent,
    }
    internal let SeriesPalette[]Color = []Color{
        Color.Hex(0x5B9CF5),
        Color.Hex(0x3EC1A8),
        Color.Hex(0x7CC76B),
        Color.Hex(0xF3A645),
        Color.Hex(0xB381F2),
        Color.Hex(0xE86E7A),
        Color.Hex(0x4FC3E0),
    }

    internal func ToneColor(tone DevToolsTone) Color -> switch tone {
        case DevToolsTone.Info: InfoColor
        case DevToolsTone.Success: SuccessColor
        case DevToolsTone.Warning: WarningColor
        case DevToolsTone.Danger: DangerColor
        case _: MutedTextColor
    }

    shared {
        internal let Ink DevToolsTheme = DevToolsTheme()
    }
}

internal data struct DevToolsTabItem {
    var Id string
    var Label string
}

internal data struct DevToolsOption {
    var Id string
    var Label string
}

internal class DevToolsTreeNode {
    internal let Id string
    internal let Label string
    internal let Children[]DevToolsTreeNode

    internal init(id string, label string, children[]DevToolsTreeNode) {
        Id = id
        Label = label
        Children = children
    }
}

internal data struct DevToolsTreeRow {
    var Node DevToolsTreeNode
    var Depth int32
    var HasChildren bool
    var Expanded bool
    var Selected bool
}

internal data struct DevToolsPropertyItem {
    var Id string
    var Label string
    var Section string
    var Editor Blob
}

internal data struct DevToolsGridColumn {
    var Id string
    var Label string
    var Width float64
    var Minimum float64
    var Flex float64
    var Alignment TextAlign
    var Sortable bool
}

internal data struct DevToolsGridRow {
    var Id string
    var Label string
    var Values Dictionary[string, string]
}

internal sealed class DevToolsTooltipProps : IEquatable[DevToolsTooltipProps] {
    internal var Text string
    internal var Target Blob
    internal var Placement PortalPlacement

    public func Equals(other DevToolsTooltipProps?) bool ->
    other != nil && String.Equals(Text, other.Text, StringComparison.Ordinal)
    && Object.Equals(Target, other.Target) && Placement == other.Placement

    public override func Equals(obj object?) bool -> Equals(obj as DevToolsTooltipProps?)

    public override func GetHashCode() int32 -> HashCode.Combine(Text, Target, int32(Placement))
}

internal class DevToolsTooltipCell : Cell[DevToolsTooltipProps] {
    private let handle ElementHandle = ElementHandle{}
    private var hovered bool

    protected override func Build() Blob {
        let theme = DevToolsTheme.Ink
        let children = List[Blob]()
        children.Add(Props.Target)
        if hovered && Props.Text != "" {
            children.Add(
                Portal{
                    Anchor: handle,
                    Placement: Props.Placement,
                    Padding: Edges{Top: 6.0, Bottom: 6.0, Left: 6.0, Right: 6.0},
                    HitTestSelf: false,
                    Container{
                        Padding: Edges{Left: 8.0, Right: 8.0, Top: 4.0, Bottom: 4.0},
                        BackgroundColor: theme.OverlayColor,
                        BorderWidth: theme.BorderWidth,
                        BorderColor: theme.StrongBorderColor,
                        BorderRadius: theme.RadiusSm,
                        BoxShadow: theme.ElevationMd,
                        HitTestSelf: false,
                        Accessibility: Accessibility{Role: AccessibilityRole.Tooltip, Name: Props.Text},
                        Text{
                            Content: Props.Text,
                            FontFamily: theme.FontFamily,
                            FontSize: theme.CaptionFontSize,
                            Color: theme.TextColor,
                            TextWrap: TextWrap.NoWrap,
                        },
                    },
                }
            )
        }
        return Container{
            Handle: handle,
            OnPointerEnter: (_ PointerEvent) -> {
                if !hovered {
                    hovered = true
                } else {
                    SkipRebuild()
                }
            },
            OnPointerLeave: (_ PointerEvent) -> {
                if hovered {
                    hovered = false
                } else {
                    SkipRebuild()
                }
            },
            Children: children,
        }
    }
}

internal sealed class DevToolsSelectProps : IEquatable[DevToolsSelectProps] {
    internal var Items[]DevToolsOption
    internal var SelectedId string
    internal var OnSelect Action[string]
    internal var AccessibilityName string
    internal var Width Length

    public func Equals(other DevToolsSelectProps?) bool ->
    other != nil && Object.Equals(Items, other.Items)
    && String.Equals(SelectedId, other.SelectedId, StringComparison.Ordinal)
    && Object.Equals(OnSelect, other.OnSelect)
    && String.Equals(AccessibilityName, other.AccessibilityName, StringComparison.Ordinal)
    && Width == other.Width

    public override func Equals(obj object?) bool -> Equals(obj as DevToolsSelectProps?)

    public override func GetHashCode() int32 -> HashCode.Combine(Items, SelectedId, OnSelect, AccessibilityName, Width)
}

internal class DevToolsSelectCell : Cell[DevToolsSelectProps] {
    private let handle ElementHandle = ElementHandle{}
    private var isOpen bool

    protected override func Build() Blob {
        let theme = DevToolsTheme.Ink
        var currentLabel = ""
        for item in Props.Items {
            if item.Id == Props.SelectedId {
                currentLabel = item.Label
                break
            }
        }
        if currentLabel == "" && Props.Items.Length > 0 {
            currentLabel = Props.Items[0].Label
        }
        let trigger = Button{
            Handle: handle,
            Width: Props.Width.Unit == LengthUnit.Unset ? Length.Px(160.0) : Props.Width,
            Height: theme.ControlHeight,
            FlexDirection: FlexDirection.Row,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.SpaceBetween,
            Gap: 6.0,
            Padding: Edges{Left: 8.0, Right: 6.0},
            BackgroundColor: theme.SunkenColor,
            BorderWidth: theme.BorderWidth,
            BorderColor: isOpen ? theme.FocusColor : theme.BorderColor,
            BorderRadius: theme.RadiusSm,
            HoverStyle: Style{BorderColor: theme.StrongBorderColor},
            FocusStyle: Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor},
            Accessibility: Accessibility{
                Role: AccessibilityRole.ComboBox,
                Name: Props.AccessibilityName,
                Value: currentLabel,
                Expanded: isOpen,
                HasPopup: true,
            },
            OnClick: () -> {
                isOpen = !isOpen
            },
            Text{
                Content: currentLabel,
                Width: 0,
                MinWidth: 0,
                FlexGrow: 1.0,
                FontFamily: theme.FontFamily,
                FontSize: theme.CaptionFontSize,
                Color: theme.TextColor,
                TextWrap: TextWrap.NoWrap,
                TextTrimming: TextTrimming.Ellipsis,
            },
            DevToolsIcons.Create("chevron_down", 12.0, theme.MutedTextColor),
        }
        if !isOpen {
            return trigger
        }
        let options = List[Blob]()
        for item in Props.Items {
            let itemId = item.Id
            let selected = itemId == Props.SelectedId
            options.Add(
                Button{
                    Key: "opt-" + itemId,
                    Width: Length.Percent(100),
                    Height: 26.0,
                    FlexDirection: FlexDirection.Row,
                    AlignItems: AlignItems.Center,
                    Padding: Edges{Left: 8.0, Right: 8.0},
                    BorderRadius: 3.0,
                    BackgroundColor: selected ? theme.SelectedColor : Color.Transparent,
                    HoverStyle: Style{BackgroundColor: selected ? theme.SelectedColor : theme.HoverColor},
                    Accessibility: Accessibility{
                        Role: AccessibilityRole.MenuItem,
                        Name: item.Label,
                        Selected: selected,
                    },
                    OnClick: () -> {
                        isOpen = false
                        Dispatch(Props.OnSelect, itemId)
                    },
                    Text{
                        Content: item.Label,
                        FontFamily: theme.FontFamily,
                        FontSize: theme.CaptionFontSize,
                        Color: theme.TextColor,
                        TextWrap: TextWrap.NoWrap,
                        TextTrimming: TextTrimming.Ellipsis,
                    },
                }
            )
        }
        return Container{
            Children: []Blob{
                trigger,
                Portal{
                    Anchor: handle,
                    Placement: PortalPlacement.BottomStart,
                    Padding: Edges{Top: 4.0},
                    OnDismiss: (_ PopupDismissReason) -> {
                        isOpen = false
                    },
                    Column{
                        MinWidth: 160.0,
                        MaxHeight: 280.0,
                        Padding: 4.0,
                        Gap: 2.0,
                        BackgroundColor: theme.OverlayColor,
                        BorderWidth: theme.BorderWidth,
                        BorderColor: theme.StrongBorderColor,
                        BorderRadius: theme.RadiusMd,
                        BoxShadow: theme.ElevationMd,
                        OverflowY: Overflow.Scroll,
                        ScrollbarY: theme.Scrollbar,
                        Accessibility: Accessibility{Role: AccessibilityRole.Menu, Name: Props.AccessibilityName},
                        Children: options,
                    },
                },
            },
        }
    }
}

internal sealed class DevToolsSplitProps : IEquatable[DevToolsSplitProps] {
    internal var First Blob
    internal var Second Blob
    internal var Value float64
    internal var MinimumFirst float64
    internal var MinimumSecond float64
    internal var AccessibilityName string
    internal var OnChange Action[float64]

    public func Equals(other DevToolsSplitProps?) bool ->
    other != nil && Object.Equals(First, other.First) && Object.Equals(Second, other.Second)
    && Value.Equals(other.Value) && MinimumFirst.Equals(other.MinimumFirst)
    && MinimumSecond.Equals(other.MinimumSecond)
    && String.Equals(AccessibilityName, other.AccessibilityName, StringComparison.Ordinal)
    && Object.Equals(OnChange, other.OnChange)

    public override func Equals(obj object?) bool -> Equals(obj as DevToolsSplitProps?)

    public override func GetHashCode() int32 ->
    HashCode.Combine(First, Second, Value, MinimumFirst, MinimumSecond, AccessibilityName, OnChange)
}

internal class DevToolsSplitPane : Cell[DevToolsSplitProps] {
    private var dragging bool
    private var pointerId int64
    private var startX float64
    private var startValue float64

    protected override func Build() Blob {
        let theme = DevToolsTheme.Ink
        let current = Math.Max(Props.MinimumFirst, Props.Value)
        return Row{
            Width: Length.Percent(100),
            Height: Length.Percent(100),
            MinHeight: 0,
            Container{
                Width: current,
                MinWidth: Props.MinimumFirst,
                Height: Length.Percent(100),
                MinHeight: 0,
                FlexShrink: 0.0,
                Props.First,
            },
            Container{
                Width: 5.0,
                Height: Length.Percent(100),
                FlexShrink: 0.0,
                Focusable: true,
                Cursor: Cursor.ResizeHorizontal,
                BackgroundColor: dragging ? theme.AccentColor : theme.PanelColor,
                HoverStyle: Style{BackgroundColor: theme.StrongBorderColor},
                FocusStyle: Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor},
                BorderWidth: Edges{Left: theme.BorderWidth},
                BorderColor: Edges[Color]{Left: theme.BorderColor},
                Accessibility: Accessibility{
                    Role: AccessibilityRole.Separator,
                    Name: Props.AccessibilityName,
                    Orientation: AccessibilityOrientation.Vertical,
                },
                OnPointerDown: (e PointerEvent) -> {
                    if e.Button != PointerButton.Primary || dragging {
                        return
                    }
                    e.Capture()
                    e.PreventDefault()
                    dragging = true
                    pointerId = e.PointerId
                    startX = e.WindowPosition.X
                    startValue = current
                },
                OnPointerMove: (e PointerEvent) -> {
                    if dragging && e.PointerId == pointerId {
                        let next = Math.Max(Props.MinimumFirst, startValue + e.WindowPosition.X - startX)
                        Dispatch(Props.OnChange, next)
                    }
                },
                OnPointerUp: (e PointerEvent) -> {
                    if dragging && e.PointerId == pointerId {
                        e.ReleaseCapture()
                        dragging = false
                    }
                },
                OnPointerCancel: (e PointerEvent) -> {
                    if dragging && e.PointerId == pointerId {
                        e.ReleaseCapture()
                        dragging = false
                    }
                },
                OnKeyDown: (e KeyEvent) -> {
                    if e.Key == Key.Left || e.Key == Key.Right {
                        let delta = e.Key == Key.Left ? -16.0 : 16.0
                        Dispatch(Props.OnChange, Math.Max(Props.MinimumFirst, current + delta))
                        return true
                    }
                    return false
                },
            },
            Container{
                Width: 0,
                MinWidth: Props.MinimumSecond,
                FlexGrow: 1.0,
                Height: Length.Percent(100),
                MinHeight: 0,
                Props.Second,
            },
        }
    }
}

internal class DevToolsVirtualSource[T] : VirtualSource {
    private let items IReadOnlyList[T]
    private let rowHeight float64
    private let keyOf Func[T, string]
    private let build Func[T, Blob]
    private let followEnd bool

    internal init(
        items IReadOnlyList[T],
        rowHeight float64,
        keyOf Func[T, string],
        build Func[T, Blob],
        followEnd bool
    ) {
        this.items = items
        this.rowHeight = rowHeight
        this.keyOf = keyOf
        this.build = build
        this.followEnd = followEnd
    }

    public func State(current VirtualState?) VirtualState {
        if let state = current as DevToolsVirtualState[T] {
            state.Update(items, rowHeight, keyOf, build, followEnd)
            return state
        }
        return DevToolsVirtualState[T](items, rowHeight, keyOf, build, followEnd)
    }
}

internal class DevToolsVirtualState[T] : VirtualState {
    private var items IReadOnlyList[T]
    private var rowHeight float64
    private var keyOf Func[T, string]
    private var build Func[T, Blob]
    private var followEnd bool
    private var dirty bool = true
    private var realizedStart int32 = -1
    private var realizedEnd int32 = -1
    private var realizedCount int32 = -1
    private var pendingStart int32
    private var pendingEnd int32
    private var pendingCount int32

    internal init(
        items IReadOnlyList[T],
        rowHeight float64,
        keyOf Func[T, string],
        build Func[T, Blob],
        followEnd bool
    ) {
        this.items = items
        this.rowHeight = rowHeight
        this.keyOf = keyOf
        this.build = build
        this.followEnd = followEnd
    }

    internal func Update(
        items IReadOnlyList[T],
        rowHeight float64,
        keyOf Func[T, string],
        build Func[T, Blob],
        followEnd bool
    ) {
        this.items = items
        this.rowHeight = rowHeight
        this.keyOf = keyOf
        this.build = build
        this.followEnd = followEnd
        dirty = true
    }

    private func firstIndex(scrollY float64, count int32) int32 -> count <= 0 ? 0 : Math.Clamp(
        int32(Math.Floor(scrollY / rowHeight)) - 2,
        0,
        count
    )

    private func endIndex(bottomY float64, count int32, start int32) int32 -> count <= 0 ? 0 : Math.Clamp(
        int32(Math.Ceiling(bottomY / rowHeight)) + 2,
        start,
        count
    )

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        let count = items.Count
        let size = viewport.Size
        let contentHeight = float64(count) * rowHeight
        var scrollY = viewport.ScrollOffset.Y
        if followEnd && count > realizedCount && realizedCount >= 0 {
            let maxScroll = Math.Max(0.0, contentHeight - size.Height)
            scrollY = maxScroll
            output.ScrollOffset = Point{X: viewport.ScrollOffset.X, Y: maxScroll}
        }
        pendingStart = firstIndex(scrollY, count)
        pendingEnd = endIndex(scrollY + size.Height, count, pendingStart)
        pendingCount = count
        for i in pendingStart ... pendingEnd {
            let item = items[i]
            output.Add(
                VirtualItem{
                    Key: keyOf(item),
                    Index: i,
                    X: 0.0,
                    Y: float64(i) * rowHeight,
                    Width: size.Width,
                    Height: rowHeight,
                    Content: build(item),
                }
            )
        }
        output.ContentSize = LayoutSize(size.Width, contentHeight)
        output.ItemCount = count
    }

    public override func NeedsRealize(viewport VirtualViewport) bool {
        if dirty || items.Count != realizedCount {
            return true
        }
        let scrollY = viewport.ScrollOffset.Y
        let start = firstIndex(scrollY, items.Count)
        let end = endIndex(scrollY + viewport.Size.Height, items.Count, start)
        return start != realizedStart || end != realizedEnd
    }

    public override func Commit() {
        dirty = false
        realizedStart = pendingStart
        realizedEnd = pendingEnd
        realizedCount = pendingCount
    }
}

internal sealed class DevToolsTreeProps : IEquatable[DevToolsTreeProps] {
    internal var Nodes[]DevToolsTreeNode
    internal var ExpandedIds[]string
    internal var SelectedId string
    internal var HoveredId string
    internal var Indent float64
    internal var AccessibilityName string
    internal var OnExpandedChange Action[string, bool]
    internal var OnSelect Action[string]
    internal var RenderContent Func[DevToolsTreeRow, Blob]

    public func Equals(other DevToolsTreeProps?) bool ->
    other != nil && Object.Equals(Nodes, other.Nodes) && Object.Equals(ExpandedIds, other.ExpandedIds)
    && String.Equals(SelectedId, other.SelectedId, StringComparison.Ordinal)
    && String.Equals(HoveredId, other.HoveredId, StringComparison.Ordinal)
    && Indent.Equals(other.Indent)
    && String.Equals(AccessibilityName, other.AccessibilityName, StringComparison.Ordinal)
    && Object.Equals(OnExpandedChange, other.OnExpandedChange)
    && Object.Equals(OnSelect, other.OnSelect)
    && Object.Equals(RenderContent, other.RenderContent)

    public override func Equals(obj object?) bool -> Equals(obj as DevToolsTreeProps?)

    public override func GetHashCode() int32 {
        let hash = HashCode()
        hash.Add(Nodes)
        hash.Add(ExpandedIds)
        hash.Add(SelectedId)
        hash.Add(HoveredId)
        hash.Add(Indent)
        hash.Add(AccessibilityName)
        hash.Add(OnExpandedChange)
        hash.Add(OnSelect)
        hash.Add(RenderContent)
        return hash.ToHashCode()
    }
}

internal class DevToolsTreeCell : Cell[DevToolsTreeProps] {
    protected override func Build() Blob {
        let theme = DevToolsTheme.Ink
        let expandedSet = HashSet[string](Props.ExpandedIds, StringComparer.Ordinal)
        let rows = List[DevToolsTreeRow]()
        Flatten(Props.Nodes, 0, expandedSet, Props.SelectedId, rows)
        let indent = Props.Indent
        let hoveredId = Props.HoveredId
        let onSelect = Props.OnSelect
        let onExpand = Props.OnExpandedChange
        let renderContent = Props.RenderContent
        let list = DevToolsControls.VirtualRows[DevToolsTreeRow](
            rows,
            24.0,
            (row DevToolsTreeRow) -> "tree-row-" + row.Node.Id,
            (row DevToolsTreeRow) -> {
                let id = row.Node.Id
                let bg = if row.Selected {
                    theme.SelectedColor
                } else if id == hoveredId {
                    theme.HoverColor
                } else {
                    Color.Transparent
                }
                let toggle Blob = if row.HasChildren {
                    Button{
                        Width: 16.0,
                        Height: 16.0,
                        FlexShrink: 0.0,
                        AlignItems: AlignItems.Center,
                        JustifyContent: JustifyContent.Center,
                        BorderRadius: 3.0,
                        HoverStyle: Style{BackgroundColor: theme.HoverColor},
                        Accessibility: Accessibility{
                            Role: AccessibilityRole.Button,
                            Name: row.Expanded ? "Collapse" : "Expand",
                        },
                        OnClick: () -> Dispatch(onExpand, id, !row.Expanded),
                        DevToolsIcons.Create(
                            row.Expanded ? "chevron_down" : "chevron_right",
                            10.0,
                            theme.MutedTextColor
                        ),
                    }
                } else {
                    Container{Width: 16.0, Height: 16.0, FlexShrink: 0.0}
                }
                return Row{
                    Key: "tree-row-" + id,
                    Width: Length.Percent(100),
                    Height: 24.0,
                    AlignItems: AlignItems.Center,
                    Gap: 4.0,
                    Padding: Edges{Left: 6.0 + float64(row.Depth) * indent, Right: 8.0},
                    BackgroundColor: bg,
                    HoverStyle: Style{BackgroundColor: row.Selected ? theme.SelectedColor : theme.HoverColor},
                    Accessibility: Accessibility{
                        Role: AccessibilityRole.TreeItem,
                        Name: row.Node.Label,
                        Selected: row.Selected,
                        Expanded: row.HasChildren ? row.Expanded : nil,
                        Level: row.Depth + 1,
                    },
                    OnClick: () -> Dispatch(onSelect, id),
                    toggle,
                    Container{Width: 0, MinWidth: 0, FlexGrow: 1.0, OverflowX: Overflow.Hidden, renderContent(row)},
                }
            }
        )
        list.Width = Length.Percent(100)
        list.Height = Length.Percent(100)
        list.BackgroundColor = theme.CanvasColor
        list.OverflowY = Overflow.Scroll
        list.OverflowX = Overflow.Hidden
        list.ScrollbarY = theme.Scrollbar
        list.Focusable = true
        list.FocusStyle = Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor}
        list.Accessibility = Accessibility{Role: AccessibilityRole.Tree, Name: Props.AccessibilityName}
        list.OnKeyDown = (e KeyEvent) -> HandleKey(e, rows)
        return list
    }

    private func HandleKey(e KeyEvent, rows List[DevToolsTreeRow]) bool {
        if rows.Count == 0 {
            return false
        }
        var index = -1
        for i in 0 ... rows.Count {
            if rows[i].Node.Id == Props.SelectedId {
                index = i
                break
            }
        }
        if e.Key == Key.Down {
            let next = index < 0 ? 0 : Math.Min(rows.Count - 1, index + 1)
            Dispatch(Props.OnSelect, rows[next].Node.Id)
            return true
        }
        if e.Key == Key.Up {
            let prev = index < 0 ? 0 : Math.Max(0, index - 1)
            Dispatch(Props.OnSelect, rows[prev].Node.Id)
            return true
        }
        if index >= 0 && (e.Key == Key.Right || e.Key == Key.Left) {
            let row = rows[index]
            if row.HasChildren {
                if e.Key == Key.Right && !row.Expanded {
                    Dispatch(Props.OnExpandedChange, row.Node.Id, true)
                    return true
                }
                if e.Key == Key.Left && row.Expanded {
                    Dispatch(Props.OnExpandedChange, row.Node.Id, false)
                    return true
                }
            }
        }
        return false
    }

    shared {
        private func Flatten(
            nodes[]DevToolsTreeNode,
            depth int32,
            expanded HashSet[string],
            selectedId string,
            output List[DevToolsTreeRow]
        ) {
            for node in nodes {
                let hasChildren = node.Children.Length > 0
                let isExpanded = hasChildren && expanded.Contains(node.Id)
                output.Add(
                    DevToolsTreeRow{
                        Node: node,
                        Depth: depth,
                        HasChildren: hasChildren,
                        Expanded: isExpanded,
                        Selected: node.Id == selectedId,
                    }
                )
                if isExpanded {
                    Flatten(node.Children, depth + 1, expanded, selectedId, output)
                }
            }
        }
    }
}

internal class DevToolsWindowChrome {
    shared {
        internal func ReplaceTitlebar(window Window) {
            window.Decorated = false
        }

        internal func Build(window Window?, leading Blob?) Blob {
            let theme = DevToolsTheme.Ink
            let children = List[Blob]()
            if let lead = leading {
                children.Add(lead)
            }
            children.Add(Container{Key: "chrome-drag", FlexGrow: 1.0, Height: Length.Percent(100), DragsWindow: true,})
            if let host = window {
                children.Add(
                    Row{
                        Key: "chrome-controls",
                        AlignItems: AlignItems.Center,
                        Height: Length.Percent(100),
                        FlexShrink: 0.0,
                        ChromeButton(
                            "chrome-minimize",
                            "Minimize",
                            "win_min",
                            false,
                            false,
                            () -> {
                                host.State = WindowState.Minimized
                            }
                        ),
                        ChromeButton(
                            "chrome-maximize",
                            "Maximize",
                            "win_max",
                            true,
                            false,
                            () -> {
                                host.State = host.State == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized
                            }
                        ),
                        ChromeButton(
                            "chrome-close",
                            "Close",
                            "win_close",
                            false,
                            true,
                            () -> {
                                host.RequestClose()
                            }
                        ),
                    }
                )
            }
            return Row{
                Width: Length.Percent(100),
                Height: 36.0,
                AlignItems: AlignItems.Center,
                BackgroundColor: theme.PanelColor,
                BorderWidth: Edges{Bottom: theme.BorderWidth},
                BorderColor: Edges[Color]{Bottom: theme.BorderColor},
                Children: children,
            }
        }

        private func ChromeButton(
            key string,
            name string,
            icon string,
            maximizes bool,
            danger bool,
            onClick Action
        ) Blob {
            let theme = DevToolsTheme.Ink
            return Button{
                Key: key,
                Width: 42.0,
                Height: Length.Percent(100),
                MaximizesWindow: maximizes,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                BackgroundColor: Color.Transparent,
                HoverStyle: Style{BackgroundColor: danger ? theme.DangerColor : theme.HoverColor},
                FocusStyle: Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor},
                Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: name},
                OnClick: onClick,
                DevToolsIcons.Create(icon, 12.0, theme.MutedTextColor),
            }
        }
    }
}

internal class DevToolsControls {
    shared {
        internal func ButtonControl(
            content string,
            onClick Action,
            key string? = nil,
            leading Blob? = nil,
            pressed bool = false,
            disabled bool = false
        ) Blob {
            let theme = DevToolsTheme.Ink
            let items = List[Blob]()
            if let lead = leading {
                items.Add(lead)
            }
            items.Add(
                Text{
                    Content: content,
                    FontFamily: theme.FontFamily,
                    FontSize: theme.CaptionFontSize,
                    FontWeight: 500.0,
                    Color: disabled ? theme.FaintTextColor : pressed ? theme.LinkColor : theme.TextColor,
                    TextWrap: TextWrap.NoWrap,
                }
            )
            return Button{
                Key: key,
                Height: theme.ControlHeight,
                FlexShrink: 0.0,
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                Gap: 6.0,
                Padding: Edges{Left: 10.0, Right: 10.0},
                BackgroundColor: pressed ? theme.SelectedColor : theme.OverlayColor,
                BorderWidth: theme.BorderWidth,
                BorderColor: pressed ? theme.AccentColor : theme.BorderColor,
                BorderRadius: theme.RadiusSm,
                Disabled: disabled,
                HoverStyle: Style{
                    BackgroundColor: pressed ? theme.SelectedColor : theme.HoverColor,
                    BorderColor: theme.StrongBorderColor,
                },
                FocusStyle: Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor},
                DisabledStyle: Style{Opacity: 0.55},
                Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: content},
                OnClick: onClick,
                Children: items,
            }
        }

        internal func IconButtonControl(
            icon Blob,
            name string,
            onClick Action,
            key string? = nil,
            active bool = false,
            disabled bool = false
        ) Blob {
            let theme = DevToolsTheme.Ink
            return Button{
                Key: key,
                Width: theme.ControlHeight,
                Height: theme.ControlHeight,
                FlexShrink: 0.0,
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                BackgroundColor: active ? theme.SelectedColor : Color.Transparent,
                BorderWidth: theme.BorderWidth,
                BorderColor: active ? theme.AccentColor : Color.Transparent,
                BorderRadius: theme.RadiusSm,
                Disabled: disabled,
                HoverStyle: Style{BackgroundColor: active ? theme.SelectedColor : theme.HoverColor},
                FocusStyle: Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor},
                DisabledStyle: Style{Opacity: 0.45},
                Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: name},
                OnClick: onClick,
                icon,
            }
        }

        internal func Tooltip(
            key string,
            text string,
            target Blob,
            placement PortalPlacement = PortalPlacement.Bottom
        ) Blob -> Cell
            .Mount[DevToolsTooltipProps, DevToolsTooltipCell](
            DevToolsTooltipProps(){Text = text, Target = target, Placement = placement},
            key
        )

        internal func Tabs(
            key string,
            items[]DevToolsTabItem,
            selectedId string,
            onSelect Action[string],
            accessibilityName string,
            segmented bool = false
        ) Blob {
            let theme = DevToolsTheme.Ink
            let tabs = List[Blob]()
            for item in items {
                let id = item.Id
                let selected = id == selectedId
                if segmented {
                    tabs.Add(
                        Button{
                            Key: id,
                            Height: 24.0,
                            Padding: Edges{Left: 8.0, Right: 8.0},
                            AlignItems: AlignItems.Center,
                            JustifyContent: JustifyContent.Center,
                            BorderRadius: 3.0,
                            BackgroundColor: selected ? theme.SelectedColor : Color.Transparent,
                            HoverStyle: Style{BackgroundColor: selected ? theme.SelectedColor : theme.HoverColor},
                            FocusStyle: Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor},
                            Accessibility: Accessibility{
                                Role: AccessibilityRole.Tab,
                                Name: item.Label,
                                Selected: selected,
                            },
                            OnClick: () -> onSelect(id),
                            Text{
                                Content: item.Label,
                                FontFamily: theme.FontFamily,
                                FontSize: theme.CaptionFontSize,
                                FontWeight: selected ? 600.0 : 400.0,
                                Color: selected ? theme.TextColor : theme.MutedTextColor,
                                TextWrap: TextWrap.NoWrap,
                            },
                        }
                    )
                } else {
                    tabs.Add(
                        Button{
                            Key: id,
                            Height: 30.0,
                            Padding: Edges{Left: 10.0, Right: 10.0},
                            AlignItems: AlignItems.Center,
                            JustifyContent: JustifyContent.Center,
                            BackgroundColor: Color.Transparent,
                            BorderWidth: Edges{Bottom: 2.0},
                            BorderColor: Edges[Color]{Bottom: selected ? theme.AccentColor : Color.Transparent},
                            HoverStyle: Style{BackgroundColor: theme.HoverColor},
                            FocusStyle: Style{OutlineWidth: 1.0, OutlineColor: theme.FocusColor},
                            Accessibility: Accessibility{
                                Role: AccessibilityRole.Tab,
                                Name: item.Label,
                                Selected: selected,
                            },
                            OnClick: () -> onSelect(id),
                            Text{
                                Content: item.Label,
                                FontFamily: theme.FontFamily,
                                FontSize: theme.CaptionFontSize,
                                FontWeight: selected ? 600.0 : 500.0,
                                Color: selected ? theme.TextColor : theme.MutedTextColor,
                                TextWrap: TextWrap.NoWrap,
                            },
                        }
                    )
                }
            }
            return Row{
                Key: key,
                FlexShrink: 0.0,
                AlignItems: AlignItems.Center,
                Gap: 2.0,
                Padding: segmented ? Edges{Left: 2.0, Right: 2.0, Top: 2.0, Bottom: 2.0} : Edges{},
                BackgroundColor: segmented ? theme.SunkenColor : Color.Transparent,
                BorderWidth: segmented ? Edges{Left: 1.0, Top: 1.0, Right: 1.0, Bottom: 1.0} : Edges{},
                BorderColor: segmented ? Edges[Color]{
                    Left: theme.BorderColor,
                    Top: theme.BorderColor,
                    Right: theme.BorderColor,
                    Bottom: theme.BorderColor,
                } : Edges[Color]{},
                BorderRadius: segmented ? theme.RadiusSm : 0.0,
                Accessibility: Accessibility{Role: AccessibilityRole.TabList, Name: accessibilityName},
                Children: tabs,
            }
        }

        internal func Select(
            key string,
            items[]DevToolsOption,
            selectedId string,
            onSelect Action[string],
            accessibilityName string,
            width Length
        ) Blob -> Cell
            .Mount[DevToolsSelectProps, DevToolsSelectCell](
            DevToolsSelectProps(){
                Items = items,
                SelectedId = selectedId,
                OnSelect = onSelect,
                AccessibilityName = accessibilityName,
                Width = width,
            },
            key
        )

        internal func Input(
            value string,
            onChange Action[string],
            placeholder string,
            accessibilityName string,
            key string? = nil,
            leading Blob? = nil,
            clearable bool = false,
            disabled bool = false,
            width Length = default(Length)
        ) Blob {
            let theme = DevToolsTheme.Ink
            let items = List[Blob]()
            if let lead = leading {
                items.Add(lead)
            }
            items.Add(
                TextEntry{
                    Key: key ?? "entry",
                    Width: 0,
                    MinWidth: 0,
                    FlexGrow: 1.0,
                    Height: theme.ControlHeight - 4.0,
                    Value: value,
                    Placeholder: placeholder,
                    Disabled: disabled,
                    FontFamily: theme.FontFamily,
                    FontSize: theme.CaptionFontSize,
                    Color: theme.TextColor,
                    BackgroundColor: Color.Transparent,
                    Accessibility: Accessibility{Role: AccessibilityRole.TextInput, Name: accessibilityName},
                    OnChange: onChange,
                }
            )
            if clearable && value != "" && !disabled {
                items.Add(
                    Button{
                        Width: 18.0,
                        Height: 18.0,
                        FlexShrink: 0.0,
                        AlignItems: AlignItems.Center,
                        JustifyContent: JustifyContent.Center,
                        BorderRadius: 3.0,
                        HoverStyle: Style{BackgroundColor: theme.HoverColor},
                        Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: "Clear"},
                        OnClick: () -> onChange(""),
                        DevToolsIcons.Create("win_close", 10.0, theme.MutedTextColor),
                    }
                )
            }
            return Row{
                Width: width.Unit == LengthUnit.Unset ? Length.Percent(100) : width,
                Height: theme.ControlHeight,
                AlignItems: AlignItems.Center,
                Gap: 6.0,
                Padding: Edges{Left: 8.0, Right: 6.0},
                BackgroundColor: theme.SunkenColor,
                BorderWidth: theme.BorderWidth,
                BorderColor: theme.BorderColor,
                BorderRadius: theme.RadiusSm,
                FocusStyle: Style{BorderColor: theme.FocusColor},
                Children: items,
            }
        }

        internal func Banner(
            tone DevToolsTone,
            content string,
            key string? = nil,
            action Blob? = nil,
            live bool = false,
            borderRadius float64 = 4.0
        ) Blob {
            let theme = DevToolsTheme.Ink
            let accent = theme.ToneColor(tone)
            let items = List[Blob]()
            items.Add(
                Text{
                    Content: content,
                    Width: 0,
                    MinWidth: 0,
                    FlexGrow: 1.0,
                    FontFamily: theme.FontFamily,
                    FontSize: theme.CaptionFontSize,
                    Color: theme.TextColor,
                    TextWrap: TextWrap.Wrap,
                }
            )
            if let act = action {
                items.Add(act)
            }
            return Row{
                Key: key,
                Width: Length.Percent(100),
                FlexShrink: 0.0,
                AlignItems: AlignItems.Center,
                Gap: 8.0,
                Padding: Edges{Left: 10.0, Right: 10.0, Top: 6.0, Bottom: 6.0},
                BackgroundColor: accent.WithOpacity(0.14),
                BorderWidth: theme.BorderWidth,
                BorderColor: accent.WithOpacity(0.45),
                BorderRadius: borderRadius,
                Accessibility: Accessibility{
                    Role: AccessibilityRole.Alert,
                    Name: content,
                    Live: live ? AccessibilityLive.Polite : AccessibilityLive.Off,
                },
                Children: items,
            }
        }

        internal func Badge(content string, tone DevToolsTone) Blob {
            let theme = DevToolsTheme.Ink
            let accent = theme.ToneColor(tone)
            return Container{
                Padding: Edges{Left: 6.0, Right: 6.0, Top: 2.0, Bottom: 2.0},
                BackgroundColor: accent.WithOpacity(0.18),
                BorderWidth: 1.0,
                BorderColor: accent.WithOpacity(0.4),
                BorderRadius: 4.0,
                Text{
                    Content: content,
                    FontFamily: theme.MonoFontFamily,
                    FontSize: 10.5,
                    FontWeight: 600.0,
                    Color: accent,
                    TextWrap: TextWrap.NoWrap,
                },
            }
        }

        internal func EmptyState(title string, description string = "", illustration Blob? = nil) Blob {
            let theme = DevToolsTheme.Ink
            let items = List[Blob]()
            if let icon = illustration {
                items.Add(icon)
            }
            items.Add(
                Text{
                    Content: title,
                    FontFamily: theme.FontFamily,
                    FontSize: 14.0,
                    FontWeight: 600.0,
                    Color: theme.TextColor,
                    TextAlign: TextAlign.Center,
                }
            )
            if description != "" {
                items.Add(
                    Text{
                        Content: description,
                        FontFamily: theme.FontFamily,
                        FontSize: theme.CaptionFontSize,
                        Color: theme.MutedTextColor,
                        TextAlign: TextAlign.Center,
                    }
                )
            }
            return Column{
                Width: Length.Percent(100),
                Height: Length.Percent(100),
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                Gap: 6.0,
                Padding: 16.0,
                Children: items,
            }
        }

        internal func PropertyGrid(
            items[]DevToolsPropertyItem,
            expandedSections[]string,
            onToggle Action[string, bool]
        ) Blob {
            let theme = DevToolsTheme.Ink
            let expanded = HashSet[string](expandedSections, StringComparer.Ordinal)
            let order = List[string]()
            let bySection = Dictionary[string, List[DevToolsPropertyItem]](StringComparer.Ordinal)
            for item in items {
                if !bySection.TryGetValue(item.Section, out var list) {
                    list = List[DevToolsPropertyItem]()
                    bySection[item.Section] = list
                    order.Add(item.Section)
                }
                list.Add(item)
            }
            let sections = List[Blob]()
            for name in order {
                let isOpen = expanded.Contains(name)
                let sectionName = name
                let sectionItems = List[Blob]()
                sectionItems.Add(
                    Button{
                        Width: Length.Percent(100),
                        Height: 26.0,
                        FlexDirection: FlexDirection.Row,
                        AlignItems: AlignItems.Center,
                        Gap: 6.0,
                        Padding: Edges{Left: 4.0, Right: 4.0},
                        BackgroundColor: Color.Transparent,
                        HoverStyle: Style{BackgroundColor: theme.HoverColor},
                        BorderRadius: 4.0,
                        Accessibility: Accessibility{
                            Role: AccessibilityRole.Button,
                            Name: sectionName,
                            Expanded: isOpen,
                        },
                        OnClick: () -> onToggle(sectionName, !isOpen),
                        DevToolsIcons.Create(isOpen ? "chevron_down" : "chevron_right", 10.0, theme.MutedTextColor),
                        Text{
                            Content: sectionName,
                            FontFamily: theme.FontFamily,
                            FontSize: theme.CaptionFontSize,
                            FontWeight: 600.0,
                            Color: theme.MutedTextColor,
                            TextWrap: TextWrap.NoWrap,
                        },
                    }
                )
                if isOpen {
                    for entry in bySection[name] {
                        sectionItems.Add(
                            Row{
                                Key: entry.Id,
                                Width: Length.Percent(100),
                                MinHeight: 22.0,
                                AlignItems: AlignItems.Center,
                                Gap: 8.0,
                                Padding: Edges{Left: 18.0, Right: 4.0, Top: 2.0, Bottom: 2.0},
                                BorderWidth: Edges{Bottom: 1.0},
                                BorderColor: Edges[Color]{Bottom: theme.BorderColor.WithOpacity(0.45)},
                                Text{
                                    Content: entry.Label,
                                    Width: Length.Percent(38),
                                    FlexShrink: 0.0,
                                    FontFamily: theme.FontFamily,
                                    FontSize: theme.CaptionFontSize,
                                    Color: theme.MutedTextColor,
                                    TextWrap: TextWrap.NoWrap,
                                    TextTrimming: TextTrimming.Ellipsis,
                                },
                                Container{Width: 0, MinWidth: 0, FlexGrow: 1.0, entry.Editor},
                            }
                        )
                    }
                }
                sections.Add(
                    Column{Key: "section-" + name, Width: Length.Percent(100), Gap: 2.0, Children: sectionItems}
                )
            }
            return Column{Width: Length.Percent(100), Gap: 8.0, Children: sections}
        }

        internal func DataGrid(
            key string,
            columns[]DevToolsGridColumn,
            rows[]DevToolsGridRow,
            sortColumnId string,
            descending bool,
            onSort Action[string],
            selectedId string,
            onSelect Action[string],
            emptyContent Blob?,
            accessibilityName string
        ) Blob {
            let theme = DevToolsTheme.Ink
            let headers = List[Blob]()
            for col in columns {
                let colId = col.Id
                let sorted = colId == sortColumnId
                let suffix = sorted ? (descending ? " ▼" : " ▲") : ""
                let btn = Button{
                    Key: "column:" + colId,
                    Width: col.Flex > 0.0 ? Length.Px(0.0) : Length.Px(col.Width),
                    MinWidth: col.Minimum,
                    FlexGrow: col.Flex,
                    FlexShrink: col.Flex > 0.0 ? 1.0 : 0.0,
                    Height: 26.0,
                    FlexDirection: FlexDirection.Row,
                    AlignItems: AlignItems.Center,
                    JustifyContent: col.Alignment == TextAlign.Right ? JustifyContent.End : JustifyContent.Start,
                    Padding: Edges{Left: 8.0, Right: 8.0},
                    BackgroundColor: Color.Transparent,
                    HoverStyle: Style{BackgroundColor: theme.HoverColor},
                    Accessibility: Accessibility{Role: AccessibilityRole.ColumnHeader, Name: col.Label},
                    OnClick: () -> {
                        if col.Sortable {
                            onSort(colId)
                        }
                    },
                    Text{
                        Content: col.Label + suffix,
                        FontFamily: theme.FontFamily,
                        FontSize: theme.CaptionFontSize,
                        FontWeight: 600.0,
                        Color: sorted ? theme.TextColor : theme.MutedTextColor,
                        TextAlign: col.Alignment,
                        TextWrap: TextWrap.NoWrap,
                        TextTrimming: TextTrimming.Ellipsis,
                    },
                }
                headers.Add(btn)
            }
            let body Blob = if rows.Length == 0 && emptyContent != nil {
                Container{
                    Key: "body",
                    Width: Length.Percent(100),
                    Height: 0,
                    MinHeight: 0,
                    FlexGrow: 1.0,
                    emptyContent,
                }
            } else {
                let cols = columns
                let list = VirtualRows[DevToolsGridRow](
                    rows,
                    24.0,
                    (row DevToolsGridRow) -> row.Id,
                    (row DevToolsGridRow) -> {
                        let rowId = row.Id
                        let selected = rowId == selectedId
                        let cells = List[Blob]()
                        for col in cols {
                            let val = row.Values.GetValueOrDefault(col.Id, "")
                            cells.Add(
                                Container{
                                    Key: "column:" + col.Id,
                                    Width: col.Flex > 0.0 ? Length.Px(0.0) : Length.Px(col.Width),
                                    MinWidth: col.Minimum,
                                    FlexGrow: col.Flex,
                                    FlexShrink: col.Flex > 0.0 ? 1.0 : 0.0,
                                    Padding: Edges{Left: 8.0, Right: 8.0},
                                    OverflowX: Overflow.Hidden,
                                    Text{
                                        Content: val,
                                        Width: Length.Percent(100),
                                        FontFamily: col.Alignment == TextAlign.Right ? theme.MonoFontFamily : theme.FontFamily,
                                        FontSize: theme.CodeFontSize,
                                        Color: theme.TextColor,
                                        TextAlign: col.Alignment,
                                        TextWrap: TextWrap.NoWrap,
                                        TextTrimming: TextTrimming.Ellipsis,
                                    },
                                }
                            )
                        }
                        return Row{
                            Key: rowId,
                            Width: Length.Percent(100),
                            Height: 24.0,
                            AlignItems: AlignItems.Center,
                            BackgroundColor: selected ? theme.SelectedColor : Color.Transparent,
                            BorderWidth: Edges{Bottom: 1.0},
                            BorderColor: Edges[Color]{Bottom: theme.BorderColor.WithOpacity(0.35)},
                            HoverStyle: Style{BackgroundColor: selected ? theme.SelectedColor : theme.HoverColor},
                            Accessibility: Accessibility{
                                Role: AccessibilityRole.Row,
                                Name: row.Label,
                                Selected: selected,
                            },
                            OnClick: () -> onSelect(rowId),
                            Children: cells,
                        }
                    }
                )
                list.Key = "body"
                list.Width = Length.Percent(100)
                list.Height = 0
                list.MinHeight = 0
                list.FlexGrow = 1.0
                list.OverflowY = Overflow.Scroll
                list.OverflowX = Overflow.Hidden
                list.ScrollbarY = theme.Scrollbar
                list
            }
            return Column{
                Key: key,
                Width: Length.Percent(100),
                Height: 0,
                MinHeight: 0,
                FlexGrow: 1.0,
                Accessibility: Accessibility{Role: AccessibilityRole.Grid, Name: accessibilityName},
                Row{
                    Width: Length.Percent(100),
                    FlexShrink: 0.0,
                    BackgroundColor: theme.PanelColor,
                    BorderWidth: Edges{Bottom: theme.BorderWidth},
                    BorderColor: Edges[Color]{Bottom: theme.BorderColor},
                    Children: headers,
                },
                body,
            }
        }

        internal func VirtualRows[T](
            items IReadOnlyList[T],
            rowHeight float64,
            keyOf Func[T, string],
            build Func[T, Blob],
            followEnd bool = false
        ) Virtual -> Virtual(DevToolsVirtualSource[T](items, rowHeight, keyOf, build, followEnd))
    }
}

internal class DevToolsIcons {
    shared {
        internal func Create(name string, size float64 = 16.0, color Color? = nil) Shape {
            let strokeColor = color ?? DevToolsTheme.Ink.TextColor
            return Shape{
                Width: size,
                Height: size,
                FlexShrink: 0.0,
                Draw: (p Painter, bounds LayoutSize) -> {
                    let s = Math.Min(bounds.Width, bounds.Height)
                    let u = s / 16.0
                    let sw = Math.Max(1.2, 1.4 * u)
                    switch name {
                        case "developer_board": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Rect(2.5 * u, 2.5 * u, 11.0 * u, 11.0 * u, 1.5 * u)
                            p.Rect(5.5 * u, 5.5 * u, 5.0 * u, 5.0 * u, 0.5 * u)
                        }
                        case "arrow_selector_tool": {
                            p.Fill = strokeColor
                            p.MoveTo(3.5 * u, 2.0 * u)
                            p.LineTo(3.5 * u, 13.0 * u)
                            p.LineTo(6.8 * u, 10.2 * u)
                            p.LineTo(9.4 * u, 14.0 * u)
                            p.LineTo(11.0 * u, 13.0 * u)
                            p.LineTo(8.5 * u, 9.2 * u)
                            p.LineTo(12.5 * u, 9.0 * u)
                            p.ClosePath()
                        }
                        case "link_off": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Line(2.5 * u, 2.5 * u, 13.5 * u, 13.5 * u)
                            p.Rect(2.0 * u, 6.0 * u, 4.5 * u, 4.0 * u, 2.0 * u)
                            p.Rect(9.5 * u, 6.0 * u, 4.5 * u, 4.0 * u, 2.0 * u)
                        }
                        case "search": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Circle(7.0 * u, 7.0 * u, 4.2 * u)
                            p.Line(10.2 * u, 10.2 * u, 13.8 * u, 13.8 * u)
                        }
                        case "bottom_panel_open": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Rect(2.0 * u, 2.5 * u, 12.0 * u, 11.0 * u, 1.5 * u)
                            p.Line(2.0 * u, 9.5 * u, 14.0 * u, 9.5 * u)
                        }
                        case "right_panel_open": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Rect(2.0 * u, 2.5 * u, 12.0 * u, 11.0 * u, 1.5 * u)
                            p.Line(9.5 * u, 2.5 * u, 9.5 * u, 13.5 * u)
                        }
                        case "clear_all": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Line(3.0 * u, 4.5 * u, 13.0 * u, 4.5 * u)
                            p.Line(2.0 * u, 8.0 * u, 12.0 * u, 8.0 * u)
                            p.Line(4.0 * u, 11.5 * u, 14.0 * u, 11.5 * u)
                        }
                        case "screenshot_monitor": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Rect(2.0 * u, 2.5 * u, 12.0 * u, 8.5 * u, 1.2 * u)
                            p.Line(5.5 * u, 13.5 * u, 10.5 * u, 13.5 * u)
                            p.Line(8.0 * u, 11.0 * u, 8.0 * u, 13.5 * u)
                        }
                        case "monitoring": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.MoveTo(2.0 * u, 11.5 * u)
                            p.LineTo(5.5 * u, 7.5 * u)
                            p.LineTo(8.5 * u, 9.5 * u)
                            p.LineTo(13.5 * u, 4.0 * u)
                            p.Line(2.0 * u, 13.5 * u, 14.0 * u, 13.5 * u)
                        }
                        case "stop": {
                            p.Fill = strokeColor
                            p.Rect(4.0 * u, 4.0 * u, 8.0 * u, 8.0 * u, 1.2 * u)
                        }
                        case "fiber_manual_record": {
                            p.Fill = strokeColor
                            p.Circle(8.0 * u, 8.0 * u, 4.6 * u)
                        }
                        case "category": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Triangle(Point(8.0 * u, 2.5 * u), Point(11.5 * u, 7.5 * u), Point(4.5 * u, 7.5 * u))
                            p.Circle(5.0 * u, 11.5 * u, 2.2 * u)
                            p.Rect(9.2 * u, 9.4 * u, 4.2 * u, 4.2 * u, 0.6 * u)
                        }
                        case "delete_sweep": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Line(3.0 * u, 4.5 * u, 13.0 * u, 4.5 * u)
                            p.Rect(4.2 * u, 4.5 * u, 7.6 * u, 9.0 * u, 1.0 * u)
                            p.Line(6.2 * u, 2.5 * u, 9.8 * u, 2.5 * u)
                        }
                        case "file_open": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.MoveTo(2.0 * u, 4.0 * u)
                            p.LineTo(6.5 * u, 4.0 * u)
                            p.LineTo(8.0 * u, 5.5 * u)
                            p.LineTo(14.0 * u, 5.5 * u)
                            p.LineTo(14.0 * u, 12.5 * u)
                            p.LineTo(2.0 * u, 12.5 * u)
                            p.ClosePath()
                        }
                        case "save": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Rect(2.5 * u, 2.5 * u, 11.0 * u, 11.0 * u, 1.2 * u)
                            p.Rect(5.0 * u, 2.5 * u, 6.0 * u, 4.0 * u, 0.4 * u)
                            p.Rect(4.8 * u, 9.0 * u, 6.4 * u, 4.5 * u, 0.4 * u)
                        }
                        case "fit_screen": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.MoveTo(2.5 * u, 6.0 * u)
                            p.LineTo(2.5 * u, 2.5 * u)
                            p.LineTo(6.0 * u, 2.5 * u)
                            p.MoveTo(10.0 * u, 2.5 * u)
                            p.LineTo(13.5 * u, 2.5 * u)
                            p.LineTo(13.5 * u, 6.0 * u)
                            p.MoveTo(13.5 * u, 10.0 * u)
                            p.LineTo(13.5 * u, 13.5 * u)
                            p.LineTo(10.0 * u, 13.5 * u)
                            p.MoveTo(6.0 * u, 13.5 * u)
                            p.LineTo(2.5 * u, 13.5 * u)
                            p.LineTo(2.5 * u, 10.0 * u)
                        }
                        case "zoom_in_map": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Rect(5.0 * u, 5.0 * u, 6.0 * u, 6.0 * u, 0.8 * u)
                            p.Line(2.0 * u, 2.0 * u, 5.0 * u, 5.0 * u)
                            p.Line(14.0 * u, 2.0 * u, 11.0 * u, 5.0 * u)
                            p.Line(2.0 * u, 14.0 * u, 5.0 * u, 11.0 * u)
                            p.Line(14.0 * u, 14.0 * u, 11.0 * u, 11.0 * u)
                        }
                        case "zoom_out": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Circle(7.0 * u, 7.0 * u, 4.5 * u)
                            p.Line(5.0 * u, 7.0 * u, 9.0 * u, 7.0 * u)
                            p.Line(10.5 * u, 10.5 * u, 13.8 * u, 13.8 * u)
                        }
                        case "zoom_in": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Circle(7.0 * u, 7.0 * u, 4.5 * u)
                            p.Line(5.0 * u, 7.0 * u, 9.0 * u, 7.0 * u)
                            p.Line(7.0 * u, 5.0 * u, 7.0 * u, 9.0 * u)
                            p.Line(10.5 * u, 10.5 * u, 13.8 * u, 13.8 * u)
                        }
                        case "last_page": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.MoveTo(4.0 * u, 3.5 * u)
                            p.LineTo(8.5 * u, 8.0 * u)
                            p.LineTo(4.0 * u, 12.5 * u)
                            p.Line(11.5 * u, 3.5 * u, 11.5 * u, 12.5 * u)
                        }
                        case "chevron_down": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.MoveTo(3.5 * u, 5.8 * u)
                            p.LineTo(8.0 * u, 10.5 * u)
                            p.LineTo(12.5 * u, 5.8 * u)
                        }
                        case "chevron_right": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.MoveTo(5.8 * u, 3.5 * u)
                            p.LineTo(10.5 * u, 8.0 * u)
                            p.LineTo(5.8 * u, 12.5 * u)
                        }
                        case "win_min": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Line(3.5 * u, 8.5 * u, 12.5 * u, 8.5 * u)
                        }
                        case "win_max": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Rect(3.5 * u, 3.5 * u, 9.0 * u, 9.0 * u, 0.8 * u)
                        }
                        case "win_close": {
                            p.Stroke = Stroke(Paint(strokeColor), sw, StrokeCap.Round, StrokeJoin.Round)
                            p.Line(3.8 * u, 3.8 * u, 12.2 * u, 12.2 * u)
                            p.Line(12.2 * u, 3.8 * u, 3.8 * u, 12.2 * u)
                        }
                        case _: {
                            p.Fill = strokeColor
                            p.Circle(8.0 * u, 8.0 * u, 4.0 * u)
                        }
                    }
                },
            }
        }
    }
}

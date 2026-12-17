package GooDevTools

import Goo
import System
import System.Collections.Generic
import System.Globalization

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
    internal let SuccessColor Color = Color.Hex(0x6CBC5F)
    internal let WarningColor Color = Color.Hex(0xF9A238)
    internal let DangerColor Color = Color.Hex(0xE55B5B)
    internal let FontFamily string = "Vend Sans"
    internal let MonoFontFamily string = "JetBrains Mono"
    internal let FontSize float64 = 13.0
    internal let CodeFontSize float64 = 11.5
    internal let ControlHeight float64 = 28.0
    internal let ElevationMd BoxShadow = BoxShadow(0.0, 4.0, 14.0, Color.Rgba(0, 0, 0, 110))
    internal let Scrollbar Scrollbar = makeScrollbar(ScrollbarVisibility.Auto)
    internal let ScrollbarAlways Scrollbar = makeScrollbar(ScrollbarVisibility.Always)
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
        case DevToolsTone.Info: AccentColor
        case DevToolsTone.Success: SuccessColor
        case DevToolsTone.Warning: WarningColor
        case DevToolsTone.Danger: DangerColor
        case _: MutedTextColor
    }

    internal func FocusRing() Style -> Style{OutlineWidth: 1, OutlineColor: FocusColor}

    internal func Pad(h float64, v float64 = 0.0) Edges -> Edges{Left: h, Right: h, Top: v, Bottom: v}

    internal func Txt(
        content string,
        size float64 = 12.0,
        color Color? = nil,
        weight float64 = 400.0,
        mono bool = false,
        wrap bool = false,
        ellipsis bool = false,
        align TextAlign = TextAlign.Left,
        key string? = nil,
        grow bool = false
    ) Text {
        let t = Text{
            Key: key,
            Content: content,
            FontFamily: mono ? MonoFontFamily : FontFamily,
            FontSize: size,
            FontWeight: weight,
            Color: color ?? TextColor,
            TextAlign: align,
            TextWrap: wrap ? TextWrap.Wrap : TextWrap.NoWrap,
            TextTrimming: ellipsis ? TextTrimming.Ellipsis : TextTrimming.None,
        }
        if grow {
            t.Width = 0
            t.MinWidth = 0
            t.FlexGrow = 1.0
        }
        return t
    }

    shared {
        internal let Ink DevToolsTheme = DevToolsTheme()
        internal let Full Length = Length.Percent(100)
        internal let Inv CultureInfo = CultureInfo.InvariantCulture
        internal let Ord StringComparison = StringComparison.Ordinal
        internal let OrdI StringComparison = StringComparison.OrdinalIgnoreCase

        private func makeScrollbar(vis ScrollbarVisibility) Scrollbar -> Scrollbar{
            Visibility: vis,
            Thickness: 8,
            Inset: 2,
            TrackColor: Color.Transparent,
            ThumbColor: Color.Rgba(155, 164, 181, 95),
            ThumbHoverColor: Color.Rgba(155, 164, 181, 155),
            ThumbActiveColor: Color.Rgba(155, 164, 181, 210),
        }
    }
}

internal data struct DevToolsTabItem(Id string, Label string) { }

internal data struct DevToolsOption(Id string, Label string) { }

internal data struct DevToolsTreeNode(Id string, Label string, Children[]DevToolsTreeNode) { }

internal data struct DevToolsTreeRow(
    Node DevToolsTreeNode,
    Depth int32,
    HasChildren bool,
    Expanded bool,
    Selected bool
) { }

internal data struct DevToolsPropertyItem(Id string, Label string, Section string, Editor Blob) { }

internal data struct DevToolsGridColumn(
    Id string,
    Label string,
    Width float64,
    Minimum float64,
    Flex float64,
    Alignment TextAlign,
    Sortable bool
) { }

internal data struct DevToolsGridRow(Id string, Label string, Values Dictionary[string, string]) { }

internal data struct DevToolsTooltipProps(Text string, Target Blob, Placement PortalPlacement) { }

internal class DevToolsTooltipCell : Cell[DevToolsTooltipProps] {
    private let handle ElementHandle = ElementHandle{}
    private var hovered bool

    protected override func Build() Blob {
        let t = DevToolsTheme.Ink
        let items = List[Blob](){Props.Target}
        if hovered && Props.Text != "" {
            items.Add(
                Portal{
                    Anchor: handle,
                    Placement: Props.Placement,
                    Padding: t.Pad(6, 6),
                    HitTestSelf: false,
                    Container{
                        Padding: t.Pad(8, 4),
                        BackgroundColor: t.OverlayColor,
                        BorderWidth: 1,
                        BorderColor: t.StrongBorderColor,
                        BorderRadius: 4,
                        BoxShadow: t.ElevationMd,
                        HitTestSelf: false,
                        Accessibility: Accessibility{Role: AccessibilityRole.Tooltip, Name: Props.Text},
                        t.Txt(Props.Text),
                    },
                }
            )
        }
        return Container{
            Handle: handle,
            Children: items,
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
        }
    }
}

internal data struct DevToolsSelectProps(
    Items[]DevToolsOption,
    SelectedId string,
    OnSelect Action[string],
    AccessibilityName string,
    Width Length
) { }

internal class DevToolsSelectCell : Cell[DevToolsSelectProps] {
    private let handle ElementHandle = ElementHandle{}
    private var isOpen bool

    protected override func Build() Blob {
        let t = DevToolsTheme.Ink
        var cur = Props.Items.Length > 0 ? Props.Items[0].Label : ""
        for item in Props.Items {
            if item.Id == Props.SelectedId {
                cur = item.Label
            }
        }
        let trigger = Button{
            Handle: handle,
            Width: Props.Width.Unit == LengthUnit.Unset ? Length.Px(160) : Props.Width,
            Height: t.ControlHeight,
            FlexDirection: FlexDirection.Row,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.SpaceBetween,
            Gap: 6,
            Padding: Edges{Left: 8, Right: 6},
            BackgroundColor: t.SunkenColor,
            BorderWidth: 1,
            BorderColor: isOpen ? t.FocusColor : t.BorderColor,
            BorderRadius: 4,
            HoverStyle: Style{BorderColor: t.StrongBorderColor},
            FocusStyle: t.FocusRing(),
            Accessibility: Accessibility{
                Role: AccessibilityRole.ComboBox,
                Name: Props.AccessibilityName,
                Value: cur,
                Expanded: isOpen,
                HasPopup: true,
            },
            OnClick: () -> {
                isOpen = !isOpen
            },
            t.Txt(cur, ellipsis: true, grow: true),
            dtIcon("chevron_down", 12, t.MutedTextColor),
        }
        if !isOpen {
            return trigger
        }
        let options = List[Blob]()
        for item in Props.Items {
            let id = item.Id
            let sel = id == Props.SelectedId
            options.Add(
                Button{
                    Key: "opt-$id",
                    Width: DevToolsTheme.Full,
                    Height: 26,
                    FlexDirection: FlexDirection.Row,
                    AlignItems: AlignItems.Center,
                    Padding: t.Pad(8),
                    BorderRadius: 3,
                    BackgroundColor: sel ? t.SelectedColor : Color.Transparent,
                    HoverStyle: Style{BackgroundColor: sel ? t.SelectedColor : t.HoverColor},
                    Accessibility: Accessibility{Role: AccessibilityRole.MenuItem, Name: item.Label, Selected: sel},
                    OnClick: () -> {
                        isOpen = false
                        Dispatch(Props.OnSelect, id)
                    },
                    t.Txt(item.Label, ellipsis: true),
                }
            )
        }
        return Container{
            Children: []Blob{
                trigger,
                Portal{
                    Anchor: handle,
                    Placement: PortalPlacement.BottomStart,
                    Padding: Edges{Top: 4},
                    OnDismiss: (_ PopupDismissReason) -> {
                        isOpen = false
                    },
                    Column{
                        MinWidth: 160,
                        MaxHeight: 280,
                        Padding: 4,
                        Gap: 2,
                        BackgroundColor: t.OverlayColor,
                        BorderWidth: 1,
                        BorderColor: t.StrongBorderColor,
                        BorderRadius: 6,
                        BoxShadow: t.ElevationMd,
                        OverflowY: Overflow.Scroll,
                        ScrollbarY: t.Scrollbar,
                        Accessibility: Accessibility{Role: AccessibilityRole.Menu, Name: Props.AccessibilityName},
                        Children: options,
                    },
                },
            },
        }
    }
}

internal data struct DevToolsSplitProps(
    First Blob,
    Second Blob,
    Value float64,
    MinimumFirst float64,
    MinimumSecond float64,
    AccessibilityName string,
    OnChange Action[float64],
    DividerKey string? = nil
) { }

internal class DevToolsSplitPane : Cell[DevToolsSplitProps] {
    private var dragging bool
    private var pointerId int64
    private var startX float64
    private var startValue float64

    protected override func Build() Blob {
        let t = DevToolsTheme.Ink
        let cur = Math.Max(Props.MinimumFirst, Props.Value)
        let endDrag = (e PointerEvent) -> {
            if dragging && e.PointerId == pointerId {
                e.ReleaseCapture()
                dragging = false
            }
        }
        return Row{
            Width: DevToolsTheme.Full,
            Height: DevToolsTheme.Full,
            MinHeight: 0,
            Container{
                Width: cur,
                MinWidth: Props.MinimumFirst,
                Height: DevToolsTheme.Full,
                MinHeight: 0,
                FlexShrink: 0,
                Props.First,
            },
            Container{
                Key: Props.DividerKey,
                Width: 5,
                Height: DevToolsTheme.Full,
                FlexShrink: 0,
                Focusable: true,
                Cursor: Cursor.ResizeHorizontal,
                BackgroundColor: dragging ? t.AccentColor : t.PanelColor,
                HoverStyle: Style{BackgroundColor: t.StrongBorderColor},
                FocusStyle: t.FocusRing(),
                BorderWidth: Edges{Left: 1},
                BorderColor: Edges[Color]{Left: t.BorderColor},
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
                    startValue = cur
                },
                OnPointerMove: (e PointerEvent) -> {
                    if dragging && e.PointerId == pointerId {
                        Dispatch(Props.OnChange, Math.Max(Props.MinimumFirst, startValue + e.WindowPosition.X - startX))
                    }
                },
                OnPointerUp: endDrag,
                OnPointerCancel: endDrag,
                OnKeyDown: (e KeyEvent) -> {
                    if e.Key != Key.Left && e.Key != Key.Right {
                        return false
                    }
                    Dispatch(Props.OnChange, Math.Max(Props.MinimumFirst, cur + (e.Key == Key.Left ? -16.0 : 16.0)))
                    return true
                },
            },
            Container{
                Width: 0,
                MinWidth: Props.MinimumSecond,
                FlexGrow: 1,
                Height: DevToolsTheme.Full,
                MinHeight: 0,
                Props.Second,
            },
        }
    }
}

internal data struct DevToolsVirtualConfig[T](
    Items IReadOnlyList[T],
    RowHeight float64,
    KeyOf Func[T, string],
    Build Func[T, Blob],
    FollowEnd bool
) { }

internal class DevToolsVirtualSource[T] : VirtualSource {
    private let cfg DevToolsVirtualConfig[T]
    internal init(cfg DevToolsVirtualConfig[T]) {
        this.cfg = cfg
    }

    public func State(current VirtualState?) VirtualState {
        if let state = current as DevToolsVirtualState[T] {
            state.Update(cfg)
            return state
        }
        return DevToolsVirtualState[T](cfg)
    }
}

internal class DevToolsVirtualState[T] : VirtualState {
    private var cfg DevToolsVirtualConfig[T]
    private var dirty bool = true
    private var rStart int32 = -1
    private var rEnd int32 = -1
    private var rCount int32 = -1
    private var pStart int32
    private var pEnd int32
    private var pCount int32

    internal init(cfg DevToolsVirtualConfig[T]) {
        Update(cfg)
    }

    internal func Update(cfg DevToolsVirtualConfig[T]) {
        this.cfg = cfg
        dirty = true
    }

    private func windowRange(scrollY float64, viewH float64, count int32)(int32, int32) {
        if count <= 0 {
            return (0, 0)
        }
        let s = Math.Clamp(int32(Math.Floor(scrollY / cfg.RowHeight)) - 2, 0, count)
        return (s, Math.Clamp(int32(Math.Ceiling((scrollY + viewH) / cfg.RowHeight)) + 2, s, count))
    }

    public override func Realize(viewport VirtualViewport, output VirtualOutput) {
        let count = cfg.Items.Count
        let size = viewport.Size
        let contentH = float64(count) * cfg.RowHeight
        var scrollY = viewport.ScrollOffset.Y
        if cfg.FollowEnd && count > rCount && rCount >= 0 {
            scrollY = Math.Max(0.0, contentH - size.Height)
            output.ScrollOffset = Point{X: viewport.ScrollOffset.X, Y: scrollY}
        }
        let (s, e) = windowRange(scrollY, size.Height, count)
        pStart = s
        pEnd = e
        pCount = count
        for i in s ... e {
            let item = cfg.Items[i]
            output.Add(
                VirtualItem{
                    Key: cfg.KeyOf(item),
                    Index: i,
                    X: 0,
                    Y: float64(i) * cfg.RowHeight,
                    Width: size.Width,
                    Height: cfg.RowHeight,
                    Content: cfg.Build(item),
                }
            )
        }
        output.ContentSize = LayoutSize(size.Width, contentH)
        output.ItemCount = count
    }

    public override func NeedsRealize(viewport VirtualViewport) bool {
        if dirty || cfg.Items.Count != rCount {
            return true
        }
        let (s, e) = windowRange(viewport.ScrollOffset.Y, viewport.Size.Height, cfg.Items.Count)
        return s != rStart || e != rEnd
    }

    public override func Commit() {
        dirty = false
        rStart = pStart
        rEnd = pEnd
        rCount = pCount
    }
}

internal data struct DevToolsTreeProps(
    Nodes[]DevToolsTreeNode,
    ExpandedIds[]string,
    SelectedId string,
    HoveredId string,
    Indent float64,
    AccessibilityName string,
    OnExpandedChange Action[string, bool],
    OnSelect Action[string],
    RenderContent Func[DevToolsTreeRow, Blob]
) { }

internal class DevToolsTreeCell : Cell[DevToolsTreeProps] {
    protected override func Build() Blob {
        let t = DevToolsTheme.Ink
        let expSet = HashSet[string](Props.ExpandedIds, StringComparer.Ordinal)
        let rows = List[DevToolsTreeRow]()
        Flatten(Props.Nodes, 0, expSet, Props.SelectedId, rows)
        let p = Props
        let list = dtVirtual[DevToolsTreeRow](
            rows,
            24,
            (r DevToolsTreeRow) -> "tree-row-" + r.Node.Id,
            (row DevToolsTreeRow) -> {
                let id = row.Node.Id
                let bg = row.Selected ? t.SelectedColor : id == p.HoveredId ? t.HoverColor : Color.Transparent
                let toggle Blob = row.HasChildren
                ? dtMiniBtn(
                    16,
                    row.Expanded ? "Collapse" : "Expand",
                    () -> Dispatch(p.OnExpandedChange, id, !row.Expanded),
                    dtIcon(row.Expanded ? "chevron_down" : "chevron_right", 10, t.MutedTextColor)
                )
                : Container{Width: 16, Height: 16, FlexShrink: 0}
                return Row{
                    Key: "tree-row-$id",
                    Width: DevToolsTheme.Full,
                    Height: 24,
                    AlignItems: AlignItems.Center,
                    Gap: 4,
                    Padding: Edges{Left: 6.0 + float64(row.Depth) * p.Indent, Right: 8},
                    BackgroundColor: bg,
                    HoverStyle: Style{BackgroundColor: row.Selected ? t.SelectedColor : t.HoverColor},
                    Accessibility: Accessibility{
                        Role: AccessibilityRole.TreeItem,
                        Name: row.Node.Label,
                        Selected: row.Selected,
                        Expanded: row.HasChildren ? row.Expanded : nil,
                        Level: row.Depth + 1,
                    },
                    OnClick: () -> Dispatch(p.OnSelect, id),
                    toggle,
                    Container{Width: 0, MinWidth: 0, FlexGrow: 1, OverflowX: Overflow.Hidden, p.RenderContent(row)},
                }
            }
        )
        dtScroll(list, fillHeight: true)
        list.BackgroundColor = t.CanvasColor
        list.Focusable = true
        list.FocusStyle = t.FocusRing()
        list.Accessibility = Accessibility{Role: AccessibilityRole.Tree, Name: Props.AccessibilityName}
        list.OnKeyDown = (e KeyEvent) -> {
            if rows.Count == 0 {
                return false
            }
            let idx = rows.FindIndex((r DevToolsTreeRow) -> r.Node.Id == Props.SelectedId)
            if e.Key == Key.Down || e.Key == Key.Up {
                let target = idx < 0 ? 0
                : e.Key == Key.Down ? Math.Min(rows.Count - 1, idx + 1) : Math.Max(0, idx - 1)
                Dispatch(Props.OnSelect, rows[target].Node.Id)
                return true
            }
            if idx >= 0 && rows[idx].HasChildren && (e.Key == Key.Right || e.Key == Key.Left) {
                let want = e.Key == Key.Right
                if rows[idx].Expanded != want {
                    Dispatch(Props.OnExpandedChange, rows[idx].Node.Id, want)
                    return true
                }
            }
            return false
        }
        return list
    }

    shared {
        private func Flatten(
            nodes[]DevToolsTreeNode,
            depth int32,
            exp HashSet[string],
            selectedId string,
            output List[DevToolsTreeRow]
        ) {
            for node in nodes {
                let has = node.Children.Length > 0
                let isExp = has && exp.Contains(node.Id)
                output.Add(DevToolsTreeRow(node, depth, has, isExp, node.Id == selectedId))
                if isExp {
                    Flatten(node.Children, depth + 1, exp, selectedId, output)
                }
            }
        }
    }
}

internal func dtChrome(window Window?, leading Blob?) Blob {
    let t = DevToolsTheme.Ink
    let items = List[Blob]()
    if let lead = leading {
        items.Add(lead)
    }
    items.Add(Container{Key: "chrome-drag", FlexGrow: 1, Height: DevToolsTheme.Full, DragsWindow: true})
    if let host = window {
        let btn = (k string, name string, icon string, max bool, danger bool, fn Action) -> Button{
            Key: k,
            Width: 42,
            Height: DevToolsTheme.Full,
            MaximizesWindow: max,
            AlignItems: AlignItems.Center,
            JustifyContent: JustifyContent.Center,
            BackgroundColor: Color.Transparent,
            HoverStyle: Style{BackgroundColor: danger ? t.DangerColor : t.HoverColor},
            FocusStyle: t.FocusRing(),
            Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: name},
            OnClick: fn,
            dtIcon(icon, 12, t.MutedTextColor),
        }
        items.Add(
            Row{
                Key: "chrome-controls",
                AlignItems: AlignItems.Center,
                Height: DevToolsTheme.Full,
                FlexShrink: 0,
                btn(
                    "chrome-minimize",
                    "Minimize",
                    "win_min",
                    false,
                    false,
                    () -> {
                        host.State = WindowState.Minimized
                    }
                ),
                btn(
                    "chrome-maximize",
                    "Maximize",
                    "win_max",
                    true,
                    false,
                    () -> {
                        host.State = host.State == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized
                    }
                ),
                btn("chrome-close", "Close", "win_close", false, true, () -> host.RequestClose()),
            }
        )
    }
    return Row{
        Width: DevToolsTheme.Full,
        Height: 36,
        AlignItems: AlignItems.Center,
        BackgroundColor: t.PanelColor,
        BorderWidth: Edges{Bottom: 1},
        BorderColor: Edges[Color]{Bottom: t.BorderColor},
        Children: items,
    }
}

internal func dtBar(
    key string,
    children List[Blob],
    topBorder bool = false,
    height float64 = 0.0,
    padH float64 = 8.0,
    padV float64 = 0.0,
    gap float64 = 6.0,
    between bool = false
) Row {
    let t = DevToolsTheme.Ink
    return Row{
        Key: key,
        Width: DevToolsTheme.Full,
        Height: height > 0.0 ? height : Length.Auto,
        FlexShrink: 0,
        AlignItems: AlignItems.Center,
        JustifyContent: between ? JustifyContent.SpaceBetween : JustifyContent.Start,
        Gap: gap,
        Padding: t.Pad(padH, padV),
        BackgroundColor: t.PanelColor,
        BorderWidth: topBorder ? Edges{Top: 1} : Edges{Bottom: 1},
        BorderColor: topBorder ? Edges[Color]{Top: t.BorderColor} : Edges[Color]{Bottom: t.BorderColor},
        Children: children,
    }
}

internal func dtFlex(child Blob, grow float64 = 1.0, minH float64 = 0.0, key string? = nil) Container ->
Container{Key: key, Width: DevToolsTheme.Full, Height: 0, MinHeight: minH, FlexGrow: grow, child}

internal func dtSplit(
    key string,
    first Blob,
    second Blob,
    value float64,
    min1 float64,
    min2 float64,
    name string,
    onChange Action[float64],
    dividerKey string? = nil
) Blob -> Cell
    .Mount[DevToolsSplitProps, DevToolsSplitPane](
    DevToolsSplitProps(first, second, value, min1, min2, name, onChange, dividerKey),
    key
)

internal func dtScroll(list Virtual, key string? = nil, fillHeight bool = false) {
    if let k = key {
        list.Key = k
    }
    list.Width = DevToolsTheme.Full
    list.Height = fillHeight ? DevToolsTheme.Full : Length.Px(0)
    if !fillHeight {
        list.MinHeight = 0
        list.FlexGrow = 1.0
    }
    list.OverflowY = Overflow.Scroll
    list.OverflowX = Overflow.Hidden
    list.ScrollbarY = DevToolsTheme.Ink.Scrollbar
}

internal func dtMiniBtn(size float64, name string, onClick Action, icon Blob) Button -> Button{
    Width: size,
    Height: size,
    FlexShrink: 0,
    AlignItems: AlignItems.Center,
    JustifyContent: JustifyContent.Center,
    BorderRadius: 3,
    HoverStyle: Style{BackgroundColor: DevToolsTheme.Ink.HoverColor},
    Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: name},
    OnClick: onClick,
    icon,
}

internal func dtActionBtn(
    name string,
    onClick Action,
    children List[Blob],
    key string? = nil,
    active bool = false,
    disabled bool = false,
    square bool = false
) Button {
    let t = DevToolsTheme.Ink
    return Button{
        Key: key,
        Width: square ? Length.Px(t.ControlHeight) : Length.Auto,
        Height: t.ControlHeight,
        FlexShrink: 0,
        FlexDirection: FlexDirection.Row,
        AlignItems: AlignItems.Center,
        JustifyContent: JustifyContent.Center,
        Gap: square ? 0 : 6,
        Padding: square ? Edges{} : t.Pad(10),
        BackgroundColor: active ? t.SelectedColor : square ? Color.Transparent : t.OverlayColor,
        BorderWidth: 1,
        BorderColor: active ? t.AccentColor : square ? Color.Transparent : t.BorderColor,
        BorderRadius: 4,
        Disabled: disabled,
        HoverStyle: Style{
            BackgroundColor: active ? t.SelectedColor : t.HoverColor,
            BorderColor: square ? Color.Transparent : t.StrongBorderColor,
        },
        FocusStyle: t.FocusRing(),
        DisabledStyle: Style{Opacity: square ? 0.45 : 0.55},
        Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: name},
        OnClick: onClick,
        Children: children,
    }
}

internal func dtBtn(
    content string,
    onClick Action,
    key string? = nil,
    leading Blob? = nil,
    pressed bool = false,
    disabled bool = false
) Blob {
    let t = DevToolsTheme.Ink
    let items = List[Blob]()
    if let lead = leading {
        items.Add(lead)
    }
    let fg = disabled ? t.FaintTextColor : pressed ? t.LinkColor : t.TextColor
    items.Add(t.Txt(content, color: fg, weight: 500))
    return dtActionBtn(content, onClick, items, key, pressed, disabled, false)
}

internal func dtIconBtn(
    icon Blob,
    name string,
    onClick Action,
    key string? = nil,
    active bool = false,
    disabled bool = false
) Blob -> dtActionBtn(name, onClick, List[Blob](){icon}, key, active, disabled, true)

internal func dtTip(
    key string,
    text string,
    target Blob,
    placement PortalPlacement = PortalPlacement.Bottom
) Blob -> Cell.Mount[DevToolsTooltipProps, DevToolsTooltipCell](DevToolsTooltipProps(text, target, placement), key)

internal func dtTabs(
    key string,
    items[]DevToolsTabItem,
    selectedId string,
    onSelect Action[string],
    accessibilityName string,
    segmented bool = false
) Blob {
    let t = DevToolsTheme.Ink
    let tabs = List[Blob]()
    for item in items {
        let id = item.Id
        let sel = id == selectedId
        tabs.Add(
            Button{
                Key: id,
                Height: segmented ? 24 : 30,
                Padding: t.Pad(segmented ? 8 : 10),
                AlignItems: AlignItems.Center,
                JustifyContent: JustifyContent.Center,
                BorderRadius: segmented ? 3 : 0,
                BackgroundColor: segmented && sel ? t.SelectedColor : Color.Transparent,
                BorderWidth: segmented ? Edges{} : Edges{Bottom: 2},
                BorderColor: segmented ? Edges[Color]{}
                : Edges[Color]{Bottom: sel ? t.AccentColor : Color.Transparent},
                HoverStyle: Style{BackgroundColor: segmented && sel ? t.SelectedColor : t.HoverColor},
                FocusStyle: t.FocusRing(),
                Accessibility: Accessibility{Role: AccessibilityRole.Tab, Name: item.Label, Selected: sel},
                OnClick: () -> onSelect(id),
                t.Txt(
                    item.Label,
                    color: sel ? t.TextColor : t.MutedTextColor,
                    weight: sel ? 600 : segmented ? 400 : 500
                ),
            }
        )
    }
    return Row{
        Key: key,
        FlexShrink: 0,
        AlignItems: AlignItems.Center,
        Gap: 2,
        Padding: segmented ? t.Pad(2, 2) : Edges{},
        BackgroundColor: segmented ? t.SunkenColor : Color.Transparent,
        BorderWidth: segmented ? 1 : 0,
        BorderColor: segmented ? t.BorderColor : Color.Transparent,
        BorderRadius: segmented ? 4 : 0,
        Accessibility: Accessibility{Role: AccessibilityRole.TabList, Name: accessibilityName},
        Children: tabs,
    }
}

internal func dtSelect(
    key string,
    items[]DevToolsOption,
    selectedId string,
    onSelect Action[string],
    accessibilityName string,
    width Length
) Blob -> Cell
    .Mount[DevToolsSelectProps, DevToolsSelectCell](
    DevToolsSelectProps(items, selectedId, onSelect, accessibilityName, width),
    key
)

internal func dtInput(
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
    let t = DevToolsTheme.Ink
    let items = List[Blob]()
    if let lead = leading {
        items.Add(lead)
    }
    items.Add(
        TextEntry{
            Key: key ?? "entry",
            Width: 0,
            MinWidth: 0,
            FlexGrow: 1,
            Height: t.ControlHeight - 4,
            Value: value,
            Placeholder: placeholder,
            Disabled: disabled,
            FontFamily: t.FontFamily,
            FontSize: 12,
            Color: t.TextColor,
            BackgroundColor: Color.Transparent,
            Accessibility: Accessibility{Role: AccessibilityRole.TextInput, Name: accessibilityName},
            OnChange: onChange,
        }
    )
    if clearable && value != "" && !disabled {
        items.Add(dtMiniBtn(18, "Clear", () -> onChange(""), dtIcon("win_close", 10, t.MutedTextColor)))
    }
    return Row{
        Width: width.Unit == LengthUnit.Unset ? DevToolsTheme.Full : width,
        Height: t.ControlHeight,
        AlignItems: AlignItems.Center,
        Gap: 6,
        Padding: Edges{Left: 8, Right: 6},
        BackgroundColor: t.SunkenColor,
        BorderWidth: 1,
        BorderColor: t.BorderColor,
        BorderRadius: 4,
        FocusStyle: Style{BorderColor: t.FocusColor},
        Children: items,
    }
}

internal func dtBanner(
    tone DevToolsTone,
    content string,
    key string? = nil,
    action Blob? = nil,
    live bool = false,
    borderRadius float64 = 4.0
) Blob {
    let t = DevToolsTheme.Ink
    let accent = t.ToneColor(tone)
    let items = List[Blob](){t.Txt(content, wrap: true, grow: true)}
    if let act = action {
        items.Add(act)
    }
    return Row{
        Key: key,
        Width: DevToolsTheme.Full,
        FlexShrink: 0,
        AlignItems: AlignItems.Center,
        Gap: 8,
        Padding: t.Pad(10, 6),
        BackgroundColor: accent.WithOpacity(0.14),
        BorderWidth: 1,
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

internal func dtBadge(content string, tone DevToolsTone) Blob {
    let t = DevToolsTheme.Ink
    let a = t.ToneColor(tone)
    return Container{
        Padding: t.Pad(6, 2),
        BackgroundColor: a.WithOpacity(0.18),
        BorderWidth: 1,
        BorderColor: a.WithOpacity(0.4),
        BorderRadius: 4,
        t.Txt(content, size: 10.5, color: a, weight: 600, mono: true),
    }
}

internal func dtEmpty(title string, description string = "", illustration Blob? = nil) Blob {
    let t = DevToolsTheme.Ink
    let items = List[Blob]()
    if let icon = illustration {
        items.Add(icon)
    }
    items.Add(t.Txt(title, size: 14, weight: 600, wrap: true, align: TextAlign.Center))
    if description != "" {
        items.Add(t.Txt(description, color: t.MutedTextColor, wrap: true, align: TextAlign.Center))
    }
    return Column{
        Width: DevToolsTheme.Full,
        Height: DevToolsTheme.Full,
        AlignItems: AlignItems.Center,
        JustifyContent: JustifyContent.Center,
        Gap: 6,
        Padding: 16,
        Children: items,
    }
}

internal func dtPropGrid(items[]DevToolsPropertyItem, expandedSections[]string, onToggle Action[string, bool]) Blob {
    let t = DevToolsTheme.Ink
    let expanded = HashSet[string](expandedSections, StringComparer.Ordinal)
    let order = List[string]()
    let bySec = Dictionary[string, List[DevToolsPropertyItem]](StringComparer.Ordinal)
    for item in items {
        if !bySec.TryGetValue(item.Section, out var list) {
            list = List[DevToolsPropertyItem]()
            bySec[item.Section] = list
            order.Add(item.Section)
        }
        list.Add(item)
    }
    let sections = List[Blob]()
    for name in order {
        let isOpen = expanded.Contains(name)
        let secName = name
        let rows = List[Blob](){Button{
                Width: DevToolsTheme.Full,
                Height: 26,
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                Gap: 6,
                Padding: t.Pad(4),
                BackgroundColor: Color.Transparent,
                HoverStyle: Style{BackgroundColor: t.HoverColor},
                BorderRadius: 4,
                Accessibility: Accessibility{Role: AccessibilityRole.Button, Name: secName, Expanded: isOpen},
                OnClick: () -> onToggle(secName, !isOpen),
                dtIcon(isOpen ? "chevron_down" : "chevron_right", 10, t.MutedTextColor),
                t.Txt(secName, color: t.MutedTextColor, weight: 600),
            },
        }
        if isOpen {
            for e in bySec[name] {
                let lbl = t.Txt(e.Label, color: t.MutedTextColor, ellipsis: true)
                lbl.Width = Length.Percent(38)
                lbl.FlexShrink = 0
                rows.Add(
                    Row{
                        Key: e.Id,
                        Width: DevToolsTheme.Full,
                        MinHeight: 22,
                        AlignItems: AlignItems.Center,
                        Gap: 8,
                        Padding: Edges{Left: 18, Right: 4, Top: 2, Bottom: 2},
                        BorderWidth: Edges{Bottom: 1},
                        BorderColor: Edges[Color]{Bottom: t.BorderColor.WithOpacity(0.45)},
                        lbl,
                        Container{Width: 0, MinWidth: 0, FlexGrow: 1, e.Editor},
                    }
                )
            }
        }
        sections.Add(Column{Key: "section-$name", Width: DevToolsTheme.Full, Gap: 2, Children: rows})
    }
    return Column{Width: DevToolsTheme.Full, Gap: 8, Children: sections}
}

internal func dtDataGrid(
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
    let t = DevToolsTheme.Ink
    let headers = List[Blob]()
    for col in columns {
        let colId = col.Id
        let sorted = colId == sortColumnId
        headers.Add(
            Button{
                Key: "column:$colId",
                Width: col.Flex > 0.0 ? Length.Px(0) : Length.Px(col.Width),
                MinWidth: col.Minimum,
                FlexGrow: col.Flex,
                FlexShrink: col.Flex > 0.0 ? 1 : 0,
                Height: 26,
                FlexDirection: FlexDirection.Row,
                AlignItems: AlignItems.Center,
                JustifyContent: col.Alignment == TextAlign.Right ? JustifyContent.End : JustifyContent.Start,
                Padding: t.Pad(8),
                BackgroundColor: Color.Transparent,
                HoverStyle: Style{BackgroundColor: t.HoverColor},
                Accessibility: Accessibility{Role: AccessibilityRole.ColumnHeader, Name: col.Label},
                OnClick: () -> {
                    if col.Sortable {
                        onSort(colId)
                    }
                },
                t.Txt(
                    col.Label + (sorted ? (descending ? " ▼" : " ▲") : ""),
                    color: sorted ? t.TextColor : t.MutedTextColor,
                    weight: 600,
                    ellipsis: true,
                    align: col.Alignment
                ),
            }
        )
    }
    let body Blob = if rows.Length == 0 && emptyContent != nil {
        dtFlex(emptyContent, key: "body")
    } else {
        let cols = columns
        let list = dtVirtual[DevToolsGridRow](
            rows,
            24,
            (r DevToolsGridRow) -> r.Id,
            (row DevToolsGridRow) -> {
                let rowId = row.Id
                let sel = rowId == selectedId
                let cells = List[Blob]()
                for col in cols {
                    let ct = t.Txt(
                        row.Values.GetValueOrDefault(col.Id, ""),
                        size: t.CodeFontSize,
                        mono: col.Alignment == TextAlign.Right,
                        ellipsis: true,
                        align: col.Alignment
                    )
                    ct.Width = DevToolsTheme.Full
                    cells.Add(
                        Container{
                            Key: "column:${col.Id}",
                            Width: col.Flex > 0.0 ? Length.Px(0) : Length.Px(col.Width),
                            MinWidth: col.Minimum,
                            FlexGrow: col.Flex,
                            FlexShrink: col.Flex > 0.0 ? 1 : 0,
                            Padding: t.Pad(8),
                            OverflowX: Overflow.Hidden,
                            ct,
                        }
                    )
                }
                return Row{
                    Key: rowId,
                    Width: DevToolsTheme.Full,
                    Height: 24,
                    AlignItems: AlignItems.Center,
                    BackgroundColor: sel ? t.SelectedColor : Color.Transparent,
                    BorderWidth: Edges{Bottom: 1},
                    BorderColor: Edges[Color]{Bottom: t.BorderColor.WithOpacity(0.35)},
                    HoverStyle: Style{BackgroundColor: sel ? t.SelectedColor : t.HoverColor},
                    Accessibility: Accessibility{Role: AccessibilityRole.Row, Name: row.Label, Selected: sel},
                    OnClick: () -> onSelect(rowId),
                    Children: cells,
                }
            }
        )
        dtScroll(list, key: "body")
        list
    }
    return Column{
        Key: key,
        Width: DevToolsTheme.Full,
        Height: 0,
        MinHeight: 0,
        FlexGrow: 1,
        Accessibility: Accessibility{Role: AccessibilityRole.Grid, Name: accessibilityName},
        Row{
            Width: DevToolsTheme.Full,
            FlexShrink: 0,
            BackgroundColor: t.PanelColor,
            BorderWidth: Edges{Bottom: 1},
            BorderColor: Edges[Color]{Bottom: t.BorderColor},
            Children: headers,
        },
        body,
    }
}

internal func dtVirtual[T](
    items IReadOnlyList[T],
    rowHeight float64,
    keyOf Func[T, string],
    build Func[T, Blob],
    followEnd bool = false
) Virtual -> Virtual(DevToolsVirtualSource[T](DevToolsVirtualConfig[T](items, rowHeight, keyOf, build, followEnd)))

internal func dtIcon(name string, size float64 = 16.0, color Color? = nil) Shape {
    let c = color ?? DevToolsTheme.Ink.TextColor
    let table =
    "arrow_selector_tool=Fp 3.5 2 3.5 13 6.8 10.2 9.4 14 11 13 8.5 9.2 12.5 9~stop=fR 4 4 8 8 1.2"
    + "~fiber_manual_record=fC 8 8 4.6~developer_board=R 2.5 2.5 11 11 1.5 5.5 5.5 5 5 0.5"
    + "~link_off=L 2.5 2.5 13.5 13.5|R 2 6 4.5 4 2 9.5 6 4.5 4 2~search=L 10.2 10.2 13.8 13.8|C 7 7 4.2"
    + "~bottom_panel_open=R 2 2.5 12 11 1.5|L 2 9.5 14 9.5~right_panel_open=R 2 2.5 12 11 1.5|L 9.5 2.5 9.5 13.5"
    + "~clear_all=L 3 4.5 13 4.5 2 8 12 8 4 11.5 14 11.5"
    + "~screenshot_monitor=R 2 2.5 12 8.5 1.2|L 5.5 13.5 10.5 13.5 8 11 8 13.5"
    + "~monitoring=P 2 11.5 5.5 7.5 8.5 9.5 13.5 4|L 2 13.5 14 13.5"
    + "~category=R 9.2 9.4 4.2 4.2 0.6|T 8 2.5 11.5 7.5 4.5 7.5|C 5 11.5 2.2"
    + "~delete_sweep=L 3 4.5 13 4.5 6.2 2.5 9.8 2.5|R 4.2 4.5 7.6 9 1"
    + "~file_open=Pc 2 4 6.5 4 8 5.5 14 5.5 14 12.5 2 12.5"
    + "~save=R 2.5 2.5 11 11 1.2 5 2.5 6 4 0.4 4.8 9 6.4 4.5 0.4"
    + "~fit_screen=P 2.5 6 2.5 2.5 6 2.5|P 10 2.5 13.5 2.5 13.5 6"
    + "|P 13.5 10 13.5 13.5 10 13.5|P 6 13.5 2.5 13.5 2.5 10"
    + "~zoom_in_map=R 5 5 6 6 0.8|L 2 2 5 5 14 2 11 5 2 14 5 11 14 14 11 11"
    + "~zoom_out=L 5 7 9 7 10.5 10.5 13.8 13.8|C 7 7 4.5~zoom_in=L 5 7 9 7 7 5 7 9 10.5 10.5 13.8 13.8|C 7 7 4.5"
    + "~last_page=P 4 3.5 8.5 8 4 12.5|L 11.5 3.5 11.5 12.5~chevron_down=P 3.5 5.8 8 10.5 12.5 5.8"
    + "~chevron_right=P 5.8 3.5 10.5 8 5.8 12.5~win_min=L 3.5 8.5 12.5 8.5~win_max=R 3.5 3.5 9 9 0.8"
    + "~win_close=L 3.8 3.8 12.2 12.2 12.2 3.8 3.8 12.2"
    var spec = "fC 8 8 4"
    for entry in table.Split('~') {
        if entry.StartsWith(name + "=", DevToolsTheme.Ord) {
            spec = entry.Substring(name.Length + 1)
            break
        }
    }
    return Shape{
        Width: size,
        Height: size,
        FlexShrink: 0,
        Draw: (p Painter, bounds LayoutSize) -> {
            let u = Math.Min(bounds.Width, bounds.Height) / 16.0
            let st = Stroke(Paint(c), Math.Max(1.2, 1.4 * u), StrokeCap.Round, StrokeJoin.Round)
            for cmd in spec.Split('|') {
                let tok = cmd.Split(' ')
                let v = (i int32) -> Double.Parse(tok[i], DevToolsTheme.Inv) * u
                let op = tok[0]
                if op == "fR" || op == "fC" || op == "Fp" {
                    p.Fill = c
                } else {
                    p.Stroke = st
                }
                let each = (start int32, step int32, fn Action[int32]) -> {
                    var i = start
                    while i < tok.Length {
                        fn(i)
                        i += step
                    }
                }
                if op == "L" {
                    each(1, 4, i -> p.Line(v(i), v(i + 1), v(i + 2), v(i + 3)))
                } else if op == "R" || op == "fR" {
                    each(1, 5, i -> p.Rect(v(i), v(i + 1), v(i + 2), v(i + 3), v(i + 4)))
                } else if op == "C" || op == "fC" {
                    p.Circle(v(1), v(2), v(3))
                } else if op == "T" {
                    p.Triangle(Point(v(1), v(2)), Point(v(3), v(4)), Point(v(5), v(6)))
                } else {
                    p.MoveTo(v(1), v(2))
                    each(3, 2, i -> p.LineTo(v(i), v(i + 1)))
                    if op != "P" {
                        p.ClosePath()
                    }
                }
            }
        },
    }
}

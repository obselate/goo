package Goo

import System
import System.Collections.Generic
import System.Globalization
import System.Text
import System.Text.Json

internal sealed class DiagnosticNodeIdentityValue {
    internal let Owner DiagnosticTreeState
    internal let Id int64
    internal let Generation uint64
    private var target string?

    internal init(owner DiagnosticTreeState, n Node, value int64) {
        Owner = owner
        Generation = n.MountGeneration
        Id = value
    }

    internal prop Target string { get -> target ??= Guid.NewGuid().ToString("N") }
}

internal class DiagnosticTreeState {
    private let inv CultureInfo = CultureInfo.InvariantCulture
    private let owner Window?
    private let textBuffer StringBuilder = StringBuilder()
    private var nextId int64 = 1
    private var prev Dictionary[int64, DiagnosticNodeSnapshot] = Dictionary[int64, DiagnosticNodeSnapshot]()
    private var nodes Dictionary[int64, NodeMount] = Dictionary[int64, NodeMount]()
    private var targets Dictionary[string, int64] = Dictionary[string, int64](StringComparer.Ordinal)
    private var rev int64
    private var initialized bool
    private var prevHover int64
    private var prevSel int64

    shared {
        private let LenKeys []string = []string{
            "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight",
            "padding", "paddingLeft", "paddingTop", "paddingRight", "paddingBottom",
            "margin", "marginLeft", "marginTop", "marginRight", "marginBottom",
            "gap", "rowGap", "columnGap", "flexBasis", "left", "top", "right", "bottom",
        }
        private let EnumKeys []string = []string{
            "flexDirection", "flexWrap", "justifyContent", "alignItems", "alignSelf", "alignContent",
            "position", "display", "direction", "overflowX", "overflowY",
        }
        private let StyleKeys []string = []string{
            "backgroundColor", "borderColor", "borderWidth", "borderRadius", "fontFamily", "fontSize",
            "fontStyle", "color", "textAlign", "textWrap", "textTrimming", "layerReasons",
        }
        private let BoolKeys []string = []string{
            "hovered", "pressed", "focused", "disabled", "focusable",
            "hitTestSelf", "hasClickHandler", "hasPointerHandlers", "hasKeyboardHandlers",
        }
        private let StateTags []string = []string{ "hover", "pressed", "focused", "disabled", "focusable" }
        private let EventTags []string = []string{ "click", "pointer", "keyboard" }
        private let Factors []float64 = []float64{ 0.5, 0.25, 0.75, 0.1, 0.9 }
    }

    internal init(window Window? = nil) { owner = window }

    private func validId(n Node) DiagnosticNodeIdentityValue? {
        guard let e = n.DiagnosticIdentity else { return nil }
        return if Object.ReferenceEquals(e.Owner, this) && e.Generation == n.MountGeneration { e } else { nil }
    }

    private func ensureId(n Node) DiagnosticNodeIdentityValue {
        if let e = validId(n) { return e }
        let assigned = nextId
        nextId = nextId == Int64.MaxValue ? 1 : nextId + 1
        let created = DiagnosticNodeIdentityValue(this, n, assigned)
        n.DiagnosticIdentity = created
        return created
    }

    internal func Invalidate() {
        initialized = false
        prev.Clear()
        nodes.Clear()
        targets.Clear()
        prevHover = 0
        prevSel = 0
    }

    internal func AdvanceSequence() int64 {
        rev = rev == Int64.MaxValue ? 1 : rev + 1
        return rev
    }

    internal func Capture(root Node?, windowId string, hovered Node?, selected Node?,
        semantics AccessibilityManager? = nil) DiagnosticSnapshot {
        AdvanceSequence()
        let cur = Dictionary[int64, DiagnosticNodeSnapshot]()
        let nextNodes = Dictionary[int64, NodeMount]()
        let added = List[DiagnosticNodeSnapshot]()
        let updated = List[DiagnosticNodeSnapshot]()
        let removed = List[int64]()
        var rootId int64
        if let treeRoot = root {
            rootId = ensureId(treeRoot).Id
            let hits = if let w = owner, let t = w.Tree { DiagnosticHitIndex(t) } else { nil }
            collect(treeRoot, nil, 0, cur, nextNodes, semantics, hits)
        }
        let full = !initialized
        targets.Clear()
        for pair in cur {
            targets[pair.Value.Target] = pair.Key
            if full || !prev.ContainsKey(pair.Key) { added.Add(pair.Value) }
            else if prev[pair.Key].WireJson != pair.Value.WireJson { updated.Add(pair.Value) }
        }
        for pair in prev { if !cur.ContainsKey(pair.Key) { removed.Add(pair.Key) } }
        nodes = nextNodes
        let hId = nodeId(hovered, cur)
        let sId = nodeId(selected, cur)
        let chg = full || added.Count != 0 || updated.Count != 0 || removed.Count != 0
            || hId != prevHover || sId != prevSel
        prevHover = hId
        prevSel = sId
        prev = cur
        initialized = true
        return DiagnosticSnapshot{
            Sequence: rev, IsFull: full, HasChanges: chg, WindowId: windowId,
            RootId: optId(rootId), HoveredId: optId(hId), SelectedId: optId(sId),
            Added: added, Updated: updated, Removed: removed,
        }
    }

    private func optId(v int64) int64? -> v == 0 ? nil : v

    internal func FullSnapshot(cur DiagnosticSnapshot) DiagnosticSnapshot -> DiagnosticSnapshot{
        Sequence: cur.Sequence, IsFull: true, HasChanges: true, WindowId: cur.WindowId,
        RootId: cur.RootId, HoveredId: cur.HoveredId, SelectedId: cur.SelectedId,
        Added: List[DiagnosticNodeSnapshot](prev.Values),
    }

    internal func Find(id int64) DiagnosticNodeSnapshot? ->
        prev.TryGetValue(id, out var node) ? node : nil

    internal func FindNode(id int64) Node? {
        if !nodes.TryGetValue(id, out var m) { return nil }
        if let node = m.Current { return node }
        nodes.Remove(id)
        return nil
    }

    internal func FindTarget(target string) Node? ->
        if targets.TryGetValue(target, out var id) { FindNode(id) } else { nil }

    internal func FindTargetSnapshot(target string) DiagnosticNodeSnapshot? ->
        if targets.TryGetValue(target, out var id) && FindNode(id) != nil { Find(id) } else { nil }

    private func nodeId(node Node?, values Dictionary[int64, DiagnosticNodeSnapshot]) int64 {
        guard let v = node else { return 0 }
        if v.Retired { return 0 }
        guard let e = validId(v) else { return 0 }
        return if values.ContainsKey(e.Id) { e.Id } else { 0 }
    }

    private func collect(n Node, parent Node?, childIndex int32, dest Dictionary[int64, DiagnosticNodeSnapshot],
        nextNodes Dictionary[int64, NodeMount], semantics AccessibilityManager?, hits DiagnosticHitIndex?) {
        if n.Retired { return }
        let ident = ensureId(n)
        nextNodes[ident.Id] = NodeMount(n)
        dest.Add(ident.Id, makeSnapshot(n, parent, childIndex, ident, semantics, hits))
        var i int32
        for child in n.Children {
            collect(child, n, i, dest, nextNodes, semantics, hits)
            i++
        }
    }

    private func contentBounds(n Node) TransformBounds ->
        TransformGeometry.BoundsToWindow(n, BoxGeometry.ContentLeft(n), BoxGeometry.ContentTop(n),
            BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))

    private func toRect(r TransformBounds) DiagnosticRect ->
        DiagnosticRect(float64(r.X), float64(r.Y), float64(r.W), float64(r.H))

    private func insetBox(n Node, border bool, sign float32) DiagnosticRect {
        let l = edge(n, border, PhysicalEdge.Left) * sign
        let t = edge(n, border, PhysicalEdge.Top) * sign
        let w = n.Rect.W - l - edge(n, border, PhysicalEdge.Right) * sign
        let h = n.Rect.H - t - edge(n, border, PhysicalEdge.Bottom) * sign
        return toRect(TransformGeometry.BoundsToWindow(n, n.Rect.X + l, n.Rect.Y + t,
            if border { Math.Max(0.0F, w) } else { w }, if border { Math.Max(0.0F, h) } else { h }))
    }

    private func makeSnapshot(n Node, parent Node?, childIndex int32, ident DiagnosticNodeIdentityValue,
        semantics AccessibilityManager?, hits DiagnosticHitIndex?) DiagnosticNodeSnapshot {
        let s = DiagnosticNodeSnapshot()
        s.Id = ident.Id
        s.Target = ident.Target
        s.Kind = if n.IsPortal { "Portal" } else { n.Kind.ToString() }
        s.Key = n.Key ?? ""
        s.Content = n.Content
        let border = toRect(TransformGeometry.BoundsToWindow(n))
        let clipBox = visibleBounds(n, border)
        s.BorderBox = border
        s.Bounds = border
        s.ClipBox = clipBox
        s.Visible = clipBox.Width > 0.0 && clipBox.Height > 0.0
        s.Pressed = n.Pressed
        let lens = []string{
            lt(n.Width), lt(n.Height), lt(n.MinWidth), lt(n.MinHeight), lt(n.MaxWidth), lt(n.MaxHeight), "",
            lt(n.PaddingLeft), lt(n.PaddingTop), lt(n.PaddingRight), lt(n.PaddingBottom), "",
            lt(n.MarginLeft), lt(n.MarginTop), lt(n.MarginRight), lt(n.MarginBottom),
            lt(n.RowGap) == lt(n.ColumnGap) ? lt(n.RowGap) : "", lt(n.RowGap), lt(n.ColumnGap), lt(n.FlexBasis),
            lt(n.Left), lt(n.Top), lt(n.Right), lt(n.Bottom),
        }
        let enums = []string{
            n.FlexDirection.ToString(), n.FlexWrap.ToString(), n.JustifyContent.ToString(),
            n.AlignItems.ToString(), n.AlignSelf.ToString(), n.AlignContent.ToString(),
            n.Position.ToString(), n.Display.ToString(), n.Direction.ToString(),
            n.OverflowX.ToString(), n.OverflowY.ToString(),
        }
        let styles = []string{
            ct(n.BackgroundColor), ct(n.BorderLeftColor),
            lt(n.BorderLeftWidth) + "," + lt(n.BorderTopWidth) + ","
                + lt(n.BorderRightWidth) + "," + lt(n.BorderBottomWidth),
            lt(n.BorderRadius), n.FontFamily, lt(n.FontSize), n.FontStyle.ToString(),
            ct(n.Color), n.TextAlign.ToString(), n.TextWrap.ToString(), n.TextTrimming.ToString(),
            if let w = owner { VulkanLayerPromotionFormatting.Format(w.LayerPromotionReasonsFor(n)) } else { "" },
        }
        let hasPtr = n.OnPointerDown != nil || n.OnPointerMove != nil || n.OnPointerUp != nil
            || n.OnPointerCancel != nil || n.OnPointerDrag != nil || n.OnWheel != nil
            || InputCallbacks.PointerEnter(n) != nil || InputCallbacks.PointerLeave(n) != nil
        let flags = []bool{
            n.Hovered, n.Pressed, n.Focused, n.Disabled, n.Focusable, n.HitTestSelf, n.HasClickHandler,
            hasPtr, InputCallbacks.KeyDown(n) != nil || InputCallbacks.KeyUp(n) != nil,
        }
        let a11y = if let mgr = semantics { mgr.DiagnosticNodeFor(n) } else { nil }
        if let a = a11y {
            s.AccessibilityId = a.Id.Value
            s.AccessibilityRole = a.Role.ToString()
            s.AccessibilityName = a.Name
            s.AccessibilityDescription = a.Description
            s.AccessibilityValue = a.Value
            s.SelectionStart = a.SelectionStart
            s.SelectionLength = a.SelectionLength
            s.Caret = a.Caret
            if let t = a.TextSnapshot {
                s.TextLength = t.Length
                s.TextTruncated = t.Length > 16384
                s.Text = t.GetText(TextRange{ Start: 0, Length: Math.Min(t.Length, 16384) })
            } else {
                s.Text = a.Value
                s.TextLength = s.Text.Length
            }
        }
        resolveActionability(n, s, hits)
        let scroll = TransformGeometry.ContentPoint(n, 0.0F, 0.0F)
        let contentBox = toRect(contentBounds(n))
        let childIds = List[int64](n.Children.Count)
        for c in n.Children { if !c.Retired { childIds.Add(ensureId(c).Id) } }
        let compText = String.Join(" ", []string{
            enums[7], enums[8], enums[9] + "/" + enums[10], n.Opacity.ToString(),
            styles[0], styles[1], styles[2], styles[3], styles[4], styles[5],
            n.FontWeight.ToString(), styles[6], styles[7], styles[8], styles[9], styles[10],
        })
        s.WireJson = DiagnosticJson.Write((w Utf8JsonWriter) -> {
            w.WriteStartObject()
            DiagnosticJson.WriteFields(w, []object?{
                "id", s.Id, "target", s.Target, "visible", s.Visible, "clipped", clipBox != border,
                "clipApproximate", anyAncestor(n, true, (v) -> v.HasClipPath || v.HasVisualTransform),
                "actionable", s.Actionable, "actionStatus", s.ActionStatus,
                "actionPoint", s.ActionPoint, "accessibilityId", s.AccessibilityId,
                "text", s.Text, "textLength", s.TextLength, "textTruncated", s.TextTruncated,
                "selectionStart", s.SelectionStart, "selectionLength", s.SelectionLength, "caret", s.Caret,
                "parentId", if let p = parent { ensureId(p).Id } else { nil },
                "childIndex", childIndex, "childIds", childIds.ToArray(),
                "kind", s.Kind, "key", s.Key, "content", s.Content,
                "ownerType", if let f = n.Fiber { f.GetType().Name } else { "" },
                "bounds", border, "borderBox", border, "paddingBox", insetBox(n, true, 1.0F),
                "contentBox", contentBox, "marginBox", insetBox(n, false, -1.0F), "clipBox", clipBox,
                "scrollOffset", DiagnosticPoint(float64(scroll.X), float64(scroll.Y)),
                "contentSize", DiagnosticPoint(float64(n.ContentW), float64(n.ContentH)),
                "flexGrow", n.FlexGrow, "flexShrink", n.FlexShrink, "aspectRatio", n.AspectRatio,
                "opacity", n.Opacity, "fontWeight", n.FontWeight,
                "accessibilityRole", s.AccessibilityRole, "accessibilityCustomRole", a11y?.CustomRole ?? "",
                "accessibilityName", s.AccessibilityName, "accessibilityDescription", s.AccessibilityDescription,
                "accessibilityValue", s.AccessibilityValue, "accessibilityHidden", a11y == nil,
                "accessibilityChecked", a11y?.Checked?.ToString() ?? "",
                "accessibilitySelected", a11y?.Selected, "accessibilityExpanded", a11y?.Expanded,
                "accessibilityReadOnly", a11y?.ReadOnly, "accessibilityRequired", a11y?.Required,
                "accessibilityInvalid", a11y?.Invalid, "accessibilityBusy", a11y?.Busy,
                "accessibilityState", if let a = a11y { a.Live.ToString() } else { "" },
                "configuration", joinConfig(lens, enums, n.FlexGrow, n.FlexShrink, n.AspectRatio),
                "computed", compText, "state", joinFlags(StateTags, flags, 0),
                "events", joinFlags(EventTags, flags, 6),
            })
            DiagnosticJson.WritePairs(w, LenKeys, lens)
            DiagnosticJson.WritePairs(w, EnumKeys, enums)
            DiagnosticJson.WritePairs(w, StyleKeys, styles)
            for i in 0 ... BoolKeys.Length { w.WriteBoolean(BoolKeys[i], flags[i]) }
            w.WriteEndObject()
        })
        return s
    }

    private func visibleBounds(n Node, border DiagnosticRect) DiagnosticRect {
        if anyAncestor(n, false, (v) -> v.PaintInputHidden) { return default(DiagnosticRect) }
        var res = border
        var cur Node? = n
        while let anc = cur {
            if anc.HasClipPath {
                if let cp = ClipPaths.Get(anc) {
                    let m = PathGeometry.Map(cp.Path, cp.Fit, anc.Rect.X, anc.Rect.Y, anc.Rect.W, anc.Rect.H)
                    if !m.Valid { return default(DiagnosticRect) }
                    let g = PathGeometry.For(cp.Path)
                    let p = TransformGeometry.BoundsToWindow(anc,
                        g.MinX * m.ScaleX + m.TranslateX, g.MinY * m.ScaleY + m.TranslateY,
                        (g.MaxX - g.MinX) * m.ScaleX, (g.MaxY - g.MinY) * m.ScaleY)
                    res = intersect(res, float64(p.X), float64(p.X + p.W), float64(p.Y), float64(p.Y + p.H))
                }
            }
            if anc != n {
                let clip = if anc.Kind == NodeKind.Editor { contentBounds(anc) }
                    else { TransformGeometry.BoundsToWindow(anc) }
                let all = (anc.Parent == nil && !anc.IsPortal) || anc.Kind == NodeKind.Editor
                if all || anc.OverflowX != Overflow.Visible {
                    res = intersect(res, float64(clip.X), float64(clip.X + clip.W), res.Y, res.Y + res.Height)
                }
                if all || anc.OverflowY != Overflow.Visible {
                    res = intersect(res, res.X, res.X + res.Width, float64(clip.Y), float64(clip.Y + clip.H))
                }
            }
            if anc.IsPortal {
                if let w = owner { res = intersect(res, 0.0, float64(w.LayoutWidth), 0.0, float64(w.LayoutHeight)) }
                break
            }
            cur = anc.Parent
        }
        return res
    }

    private func intersect(r DiagnosticRect, l float64, ri float64, t float64, b float64) DiagnosticRect {
        let sx = Math.Max(r.X, l)
        let sy = Math.Max(r.Y, t)
        return DiagnosticRect(sx, sy, Math.Max(0.0, Math.Min(r.X + r.Width, ri) - sx),
            Math.Max(0.0, Math.Min(r.Y + r.Height, b) - sy))
    }

    private func anyAncestor(n Node, stopPortal bool, pred Func[Node, bool]) bool {
        var cur Node? = n
        while let v = cur {
            if pred(v) { return true }
            if stopPortal && v.IsPortal { break }
            cur = v.Parent
        }
        return false
    }

    private func resolveActionability(n Node, s DiagnosticNodeSnapshot, hits DiagnosticHitIndex?) {
        guard let w = owner else {
            s.ActionStatus = "unavailable"
            return
        }
        if w.IsInputBlocked { s.ActionStatus = "window-blocked" }
        else if anyAncestor(n, false, (v) -> v.PaintInputHidden) { s.ActionStatus = "hidden" }
        else if anyAncestor(n, false, (v) -> v.Disabled) { s.ActionStatus = "disabled" }
        else if w.Tree == nil { s.ActionStatus = "detached" }
        else if !FocusScopes.Allows(w.Tree!!, n) { s.ActionStatus = "modal-blocked" }
        else if !s.Visible { s.ActionStatus = "clipped" }
        else if !n.HitTestSelf && !n.Focusable && !n.HasClickHandler && n.OnPointerDown == nil
            && n.OnPointerMove == nil && n.OnPointerUp == nil && n.OnWheel == nil {
            s.ActionStatus = "not-hit-testable"
        } else if let pt = verifiedPoint(w.Tree!!, n, s.ClipBox, hits) {
            s.Actionable = true
            s.ActionStatus = "actionable"
            s.ActionPoint = pt
        } else { s.ActionStatus = "no-verified-point" }
    }

    private func verifiedPoint(root Node, target Node, b DiagnosticRect,
        hits DiagnosticHitIndex?) DiagnosticPoint? {
        guard let index = hits else { return nil }
        for fy in Factors {
            for fx in Factors {
                let pt = DiagnosticPoint(b.X + b.Width * fx, b.Y + b.Height * fy)
                if let hit = index.Hit(float32(pt.X), float32(pt.Y))
                    && FocusScopes.Contains(target, hit) && canReceiveInput(hit) && FocusScopes.Allows(root, hit) {
                    return pt
                }
            }
        }
        return nil
    }

    private func lt(v Length) string ->
        v.Unit == LengthUnit.Auto ? "auto"
        : (v.Unit == LengthUnit.Percent ? v.Magnitude.ToString(inv) + "%"
        : (v.Unit == LengthUnit.Px ? v.Magnitude.ToString(inv) + "px" : "unset"))

    private func ct(v Color) string ->
        v.R.ToString(inv) + "," + v.G.ToString(inv) + "," + v.B.ToString(inv) + "," + v.A.ToString(inv)

    private func edge(n Node, border bool, e PhysicalEdge) float32 {
        if !n.LogicalLayout.Valid { return 0.0F }
        let v = if border { n.LogicalLayout.Border.Get(e) } else { n.LogicalLayout.Margin.Get(e) }
        return if Single.IsFinite(v) { v } else { 0.0F }
    }

    private func joinConfig(lens []string, enums []string, grow float64, shrink float64, ar float64) string {
        let b = textBuffer.Clear()
        for v in lens { b.Append(v).Append(' ') }
        for i in 0 ... 7 { b.Append(enums[i]).Append(' ') }
        return b.Append(grow).Append(' ').Append(shrink).Append(' ').Append(ar).ToString()
    }

    private func joinFlags(labels []string, flags []bool, offset int32) string {
        let b = textBuffer.Clear()
        for i in 0 ... labels.Length {
            if flags[offset + i] {
                if b.Length != 0 { b.Append(' ') }
                b.Append(labels[i])
            }
        }
        return b.ToString()
    }
}

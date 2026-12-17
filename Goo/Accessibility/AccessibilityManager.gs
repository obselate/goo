package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Runtime.InteropServices
import System.Text

internal struct CoreSubA11yClip {
    internal var HasTransform bool
    internal var HasClipPath bool
    internal var ScrollDx float32
    internal var ScrollDy float32
    internal var ClipLeft float64
    internal var ClipTop float64
    internal var ClipRight float64
    internal var ClipBottom float64
    internal var ClipEmpty bool
}

internal class AccessibilityManager(owner Window) {
    private var adapter AccessibilityAdapter?
    private let tree CoreSubA11yTree = CoreSubA11yTree()
    private let nodes Dictionary[int64, NodeMount] = Dictionary[int64, NodeMount]()
    private let linkTargets Dictionary[int64, ValueTuple[NodeMount, int32]] =
        Dictionary[int64, ValueTuple[NodeMount, int32]]()
    private let linkStates Dictionary[Node, List[RetainedAccessibilityNode]] =
        Dictionary[Node, List[RetainedAccessibilityNode]]()
    private let semanticNodes List[Node] = List[Node]()
    private let forced HashSet[Node] = HashSet[Node]()
    private let childLists List[List[AccessibilityNode]] = List[List[AccessibilityNode]]()
    private let noChildren List[AccessibilityNode] = List[AccessibilityNode]()
    private let synRoot RetainedAccessibilityNode = RetainedAccessibilityNode(AccessibilityId(0))
    private let relScratch [][]AccessibilityId = [6][]AccessibilityId
    private var childListDepth int32
    private var nextId int64 = 1
    private var epoch int64 = 1
    private var dirty bool
    private var pending bool
    private var retryUsed bool
    private var changed bool
    private var hadRels bool
    private var scopes FocusScopeStack?
    private var winW float64
    private var winH float64
    private var lastError Exception?

    internal prop Adapter AccessibilityAdapter? { get -> adapter }
    internal prop LastError Exception? { get -> lastError }
    internal prop HasDemand bool {
        get -> (adapter as NativeAccessibilityAdapter?)?.NeedsPublish != false && (dirty || pending)
    }

    internal func SetAdapter(value AccessibilityAdapter?) {
        if adapter == value { return }
        adapter = value
        lastError = nil
        retryUsed = false
        dirty = value != nil
        pending = value != nil
        if value != nil { return }
        epoch++
        nodes.Clear()
        linkTargets.Clear()
        linkStates.Clear()
        semanticNodes.Clear()
        forced.Clear()
    }

    internal func RequestDelivery() {
        pending = adapter != nil
        retryUsed = false
    }

    internal func ReportError(error Exception) { lastError = error }

    internal func MarkDirty() {
        if adapter == nil { return }
        dirty = true
        if adapter is NativeAccessibilityAdapter { pending = true }
        retryUsed = false
    }

    private func runRebuild(root Node?, markDelivery bool) {
        dirty = false
        if rebuild(root) {
            tree.MarkChanged()
            if markDelivery && adapter != nil { pending = true }
        }
    }

    internal func CaptureForDiagnostics(root Node?) -> runRebuild(root, true)
    internal func EnsureBuilt(root Node?) { if dirty { runRebuild(root, true) } }

    internal func EnsureCurrent(root Node?) AccessibilityTree? {
        if adapter == nil { return nil }
        if dirty { runRebuild(root, false) }
        pending = false
        return tree
    }

    internal func DiagnosticNodeFor(n Node) AccessibilityNode? ->
        !n.Retired && n.AccessibilityNodeState?.PublishedEpoch == epoch ? n.AccessibilityNodeState : nil

    internal func NodeFor(id AccessibilityId) Node? ->
        nodes.TryGetValue(id.Value, out var m) ? m.Current : nil

    internal func Supports(id AccessibilityId, action AccessibilityAction) bool {
        if linkTargets.TryGetValue(id.Value, out var link) {
            return link.Item1.Current != nil
                && (action == AccessibilityAction.Activate || action == AccessibilityAction.Focus)
        }
        return NodeFor(id)?.AccessibilityNodeState?.Supports(action) == true
    }

    internal func TryPerformLinkAction(id AccessibilityId, action AccessibilityAction,
        resolver Resolver) bool? {
        if !linkTargets.TryGetValue(id.Value, out var link) { return nil }
        guard let target = link.Item1.Current && canReceiveInput(target) else { return false }
        if action == AccessibilityAction.Activate { return TextLinks.Activate(target, link.Item2) }
        if action != AccessibilityAction.Focus { return false }
        owner.FocusElement(target)
        target.FocusedTextLink = link.Item2
        target.FocusVisible = true
        target.BumpScenePaintVersion()
        resolver.Invalidate(target, false)
        return true
    }

    internal func InvokeDeclared(target Node, request AccessibilityActionRequest) bool? {
        guard let decl = AccessibilityMetadata.Value(target), let handler = decl.OnAction
            && Array.IndexOf(decl.RawActions, request.Action) >= 0 else { return nil }
        let cbOwner = CellOwnership.ForCallback(target)
        let prev = cbOwner?.BeginCallbackScope()
        var handled = false
        try {
            handled = handler(request)
            return handled
        } finally { cbOwner?.EndCallbackScope(prev, handled) }
    }

    // Returns true only when a failed delivery needs the next rendered UI update.
    internal func Publish(root Node?) bool {
        guard let host = adapter else { return false }
        if (host as NativeAccessibilityAdapter?)?.NeedsPublish == false { return false }
        if dirty { runRebuild(root, true) }
        if !pending { return false }
        try {
            host.Update(tree)
            if adapter == host {
                pending = false
                lastError = nil
            }
            return false
        } catch (err Exception) {
            if adapter != host { return false }
            lastError = err
            if retryUsed {
                pending = false
                return false
            }
            retryUsed = true
            return true
        }
    }

    private func winClip(tr bool, cp bool) CoreSubA11yClip -> CoreSubA11yClip{
        HasTransform: tr, HasClipPath: cp, ClipRight: winW, ClipBottom: winH,
        ClipEmpty: winW <= 0.0 || winH <= 0.0 }

    private func rebuild(root Node?) bool {
        changed = false
        epoch++
        winW = owner.Size.Width
        winH = owner.Size.Height
        scopes = root == nil ? nil : FocusScopes.ModalStack(root)
        forced.Clear()
        if AccessibilityMetadata.HasRelationships { if let r = root { collectForced(r, false) } }
        nodes.Clear()
        linkTargets.Clear()
        semanticNodes.Clear()
        let top = rentChildren()
        try {
            if let r = root {
                appendNode(r, top, false, owner.IsInputBlocked, false, winClip(false, false))
            }
            var rootChanged = false
            if top.Count <= 1 {
                if synRoot.SetChildren(noChildren) { changed = true }
                rootChanged = tree.SetRoot(top.Count == 0 ? nil : top[0])
            } else {
                var core = CoreSubA11yCore.Empty
                core.Role = AccessibilityRole.Generic
                var rootData = CoreSubA11yData{ D: core, Disabled: owner.IsInputBlocked }
                if synRoot.Apply(ref rootData, nil, 0) { changed = true }
                if synRoot.SetChildren(top) { changed = true }
                rootChanged = tree.SetRoot(synRoot)
            }
            applyRelationships()
            return changed || rootChanged
        } finally {
            childListDepth--
            semanticNodes.Clear()
            forced.Clear()
            scopes = nil
        }
    }

    private func collectForced(n Node, inHid bool) {
        let decl = n.AccessibilityDeclaration
        let hid = isHidden(n, decl, inHid)
        if hid { return }
        if decl?.Role != AccessibilityRole.None {
            if let rels = decl?.Relationships {
                for i in 0 ... 6 { for h in rels.RawSlot(i) { force(h) } }
                if let active = rels.ActiveDescendant { force(active) }
            }
        }
        for c in n.Children { collectForced(c, hid) }
    }

    private func force(handle ElementHandle) {
        guard let t = handle.AttachedNodeFor(owner) && !t.Retired else { return }
        if let d = t.AccessibilityDeclaration && (d.Hidden || d.Role == AccessibilityRole.None) { return }
        forced.Add(t)
    }

    private func narrowClip(n Node, s CoreSubA11yClip) CoreSubA11yClip {
        if s.HasTransform || s.HasClipPath || s.ClipEmpty { return s }
        let (cx, cy, ed) = (n.OverflowX != Overflow.Visible, n.OverflowY != Overflow.Visible,
            n.Kind == NodeKind.Editor)
        let (gr, gb) = (ed || verticalScrollbarGutter(n) > 0.0F, ed || horizontalScrollbarGutter(n) > 0.0F)
        if !cx && !cy && !gr && !gb { return s }
        var next = s
        if cx {
            next.ClipLeft = Math.Max(next.ClipLeft, float64(n.Rect.X - s.ScrollDx))
            next.ClipRight = Math.Min(next.ClipRight, float64(n.Rect.X + n.Rect.W - s.ScrollDx))
        }
        if cy {
            next.ClipTop = Math.Max(next.ClipTop, float64(n.Rect.Y - s.ScrollDy))
            next.ClipBottom = Math.Min(next.ClipBottom, float64(n.Rect.Y + n.Rect.H - s.ScrollDy))
        }
        let (cl, ct) = (BoxGeometry.ContentLeft(n) - s.ScrollDx, BoxGeometry.ContentTop(n) - s.ScrollDy)
        if gr { next.ClipRight = Math.Min(next.ClipRight, float64(cl + scrollViewportWidth(n))) }
        if gb { next.ClipBottom = Math.Min(next.ClipBottom, float64(ct + scrollViewportHeight(n))) }
        if ed {
            next.ClipLeft = Math.Max(next.ClipLeft, float64(cl))
            next.ClipTop = Math.Max(next.ClipTop, float64(ct))
        }
        if next.ClipRight <= next.ClipLeft || next.ClipBottom <= next.ClipTop { next.ClipEmpty = true }
        return next
    }

    private func appendChildren(n Node, target List[AccessibilityNode], dis bool,
        noText bool, st CoreSubA11yClip) {
        let clip = narrowClip(n, st)
        let hasScroll = !st.HasTransform && (n.PlacedScrollX != 0.0F || n.PlacedScrollY != 0.0F)
        let idMat = Affine2D{ A: 1.0F, D: 1.0F }
        var normal = clip
        if hasScroll {
            let step = TransformGeometry.ScrollOffset(n, idMat, n.PlacedScrollX, n.PlacedScrollY)
            normal.ScrollDx += step.X
            normal.ScrollDy += step.Y
        }
        let isEd = n.Kind == NodeKind.Editor
        for child in n.Children {
            if hasScroll && isEd && child.EditorSlotBlock {
                var slot = clip
                slot.ScrollDy += TransformGeometry.ScrollOffset(n, idMat, 0.0F, n.PlacedScrollY).Y
                appendNode(child, target, false, dis, noText, slot)
            } else { appendNode(child, target, false, dis, noText, normal) }
        }
    }

    private func resolveVisible(n Node, b ElementRect, s CoreSubA11yClip) ElementRect? ->
        !s.HasTransform && !s.HasClipPath ? clipBounds(b, s)
            : TransformGeometry.VisibleBoundsToWindow(n, b, winW, winH)

    private func commitView(view RetainedAccessibilityNode, ref data CoreSubA11yData,
        doc TextDocument?, mask int32, kids List[AccessibilityNode], target List[AccessibilityNode]) {
        if view.Apply(ref data, doc, mask) { changed = true }
        if view.SetChildren(kids) { changed = true }
        view.PublishedEpoch = epoch
        target.Add(view)
    }

    private func appendNode(n Node, target List[AccessibilityNode], inHid bool,
        inDis bool, noText bool, inherited CoreSubA11yClip) {
        let decl = n.AccessibilityDeclaration
        if isHidden(n, decl, inHid) { return }
        var state = n.IsPortal ? winClip(n.HasVisualTransform, n.HasClipPath) : inherited
        if !n.IsPortal {
            if n.HasVisualTransform { state.HasTransform = true }
            if n.HasClipPath { state.HasClipPath = true }
        }
        let dis = inDis || n.Disabled
        if noText && n.Kind == NodeKind.Text && decl == nil { return }
        let role = decl?.Role == AccessibilityRole.None ? AccessibilityRole.Auto : resolvedRole(n, decl)
        if role == AccessibilityRole.Auto {
            appendChildren(n, target, dis, noText, state)
            return
        }
        let hasName = decl != nil && decl.Name != ""
        let kids = rentChildren()
        try {
            appendChildren(n, kids, dis, role == AccessibilityRole.Button && !hasName, state)
            if n.Kind == NodeKind.Text {
                if let links = n.TextLinks && links.Length > 0 { appendTextLinks(n, links, kids, dis, state) }
            }
            let view = stateFor(n)
            let ts = textStateFor(n)
            let bounds = !state.HasTransform && n.Rect.W >= 0.0F && n.Rect.H >= 0.0F
                ? ElementRect{ X: float64(n.Rect.X - state.ScrollDx), Y: float64(n.Rect.Y - state.ScrollDy),
                    Width: float64(n.Rect.W), Height: float64(n.Rect.H) }
                : ElementHandles.BorderBox(n)
            var core = decl?.D ?? CoreSubA11yCore.Empty
            if let r = core.Range && r.Now == nil && r.Minimum == nil && r.Maximum == nil && r.Text == "" {
                core.Range = nil
            }
            core.Role = role
            core.Name = hasName ? decl!!.Name : (role == AccessibilityRole.Button ? buttonName(n, view) : "")
            core.Value = resolvedValue(n, decl)
            core.ReadOnly = resolvedReadOnly(n, decl)
            core.PositionInSet ??= Virtualization.Position(n)
            core.SizeOfSet ??= Virtualization.ItemCount(n)
            if n.IsPortal && Portals.State(n)?.Options?.Modal == true { core.Modal = true }
            core.Multiline = resolvedMultiline(n, decl)
            var nextData = CoreSubA11yData{
                D: core, Disabled: dis, Focused: n.Focused, Bounds: bounds,
                VisibleBounds: resolveVisible(n, bounds, state),
                IsPassword: n.Kind == NodeKind.Entry && n.Password,
                ScrollInfo: scrollInfo(n, !state.HasTransform),
                SelectionStart: ts.Start, SelectionLength: ts.Length, Caret: ts.Caret,
            }
            commitView(view, ref nextData, ts.Document,
                resolvedActionMask(n, role, dis, decl), kids, target)
            nodes[view.Id.Value] = NodeMount(n)
            semanticNodes.Add(n)
        } finally { childListDepth-- }
    }

    private func bit(a AccessibilityAction) int32 -> 1 << int32(a)

    private func appendTextLinks(n Node, links []TextLinkSpan, target List[AccessibilityNode],
        disabled bool, state CoreSubA11yClip) {
        var states List[RetainedAccessibilityNode]
        if !linkStates.TryGetValue(n, out states) {
            states = List[RetainedAccessibilityNode](links.Length)
            linkStates[n] = states
        }
        while states.Count < links.Length { states.Add(RetainedAccessibilityNode(AccessibilityId(nextId++))) }
        let actions = disabled || owner.IsInputBlocked ? 0
            : bit(AccessibilityAction.Activate) | bit(AccessibilityAction.Focus)
        for i in 0 ... links.Length {
            let link = links[i]
            let linkView = states[i]
            let start = Math.Clamp(link.Range.Start, 0, n.Content.Length)
            let len = Math.Clamp(link.Range.Length, 0, n.Content.Length - start)
            let lb = TextLinks.Bounds(n, link.Range, float64(state.ScrollDx), float64(state.ScrollDy))
            var core = CoreSubA11yCore.Empty
            core.Role = AccessibilityRole.Link
            core.Name = len > 0 ? n.Content.Substring(start, len) : ""
            var linkData = CoreSubA11yData{
                D: core, Disabled: disabled, Focused: n.Focused && n.FocusedTextLink == i,
                Bounds: lb, VisibleBounds: resolveVisible(n, lb, state),
            }
            commitView(linkView, ref linkData, nil, actions, noChildren, target)
            linkTargets[linkView.Id.Value] = ValueTuple[NodeMount, int32](NodeMount(n), i)
        }
    }

    private func stateFor(n Node) RetainedAccessibilityNode ->
        AccessibilityNodeStates.Get(n) ?? AccessibilityNodeStates.GetOrAdd(n, AccessibilityId(nextId++))

    private func scrollInfo(n Node, untransformed bool) AccessibilityScrollInfo? {
        if n.Kind != NodeKind.Editor && n.OverflowX != Overflow.Scroll && n.OverflowY != Overflow.Scroll {
            return nil
        }
        let max = scrollRange(n)
        let s = untransformed
            ? TransformGeometry.ScrollOffset(n, Affine2D{ A: 1.0F, D: 1.0F }, n.PlacedScrollX, n.PlacedScrollY)
            : ScrollTranslation{}
        let pt = untransformed ? TransformPoint{ X: s.X, Y: s.Y } : TransformGeometry.ContentPoint(n, 0.0F, 0.0F)
        return AccessibilityScrollInfo{
            X: float64(pt.X), Y: float64(pt.Y),
            TargetX: n.EditorController?.ScrollTargetX ?? float64(n.ScrollTargetX),
            TargetY: n.EditorController?.ScrollTargetY ?? float64(n.ScrollTargetY),
            MaximumX: max.X, MaximumY: max.Y,
            ViewportWidth: float64(scrollViewportWidth(n)), ViewportHeight: float64(scrollViewportHeight(n)),
        }
    }

    private func clipBounds(b ElementRect, s CoreSubA11yClip) ElementRect? {
        if s.ClipEmpty { return nil }
        let (l, t) = (Math.Max(s.ClipLeft, b.X), Math.Max(s.ClipTop, b.Y))
        let (r, bt) = (Math.Min(s.ClipRight, b.X + b.Width), Math.Min(s.ClipBottom, b.Y + b.Height))
        return r <= l || bt <= t ? nil : ElementRect{ X: l, Y: t, Width: r - l, Height: bt - t }
    }

    private func resolvedRole(n Node, decl Accessibility?) AccessibilityRole {
        if let m = decl && m.Role != AccessibilityRole.Auto { return m.Role }
        return switch n.Kind {
            case NodeKind.Button: AccessibilityRole.Button
            case NodeKind.Text: AccessibilityRole.Text
            case NodeKind.Entry: AccessibilityRole.TextInput
            case NodeKind.Editor: AccessibilityRole.TextEditor
            case NodeKind.Image: AccessibilityRole.Image
            case NodeKind.Container: n.DeclaredBlobKind == BlobKind.Virtual ? AccessibilityRole.List
                : (n.Focusable || n.HasClickHandler || decl != nil || forced.Contains(n)
                    || n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll
                    ? AccessibilityRole.Generic : AccessibilityRole.Auto)
            default: decl != nil || forced.Contains(n) ? AccessibilityRole.Generic : AccessibilityRole.Auto
        }
    }

    private func isHidden(n Node, decl Accessibility?, inherited bool) bool ->
        inherited || n.PaintInputHidden || decl?.Hidden == true || (scopes != nil && !scopes!!.Visible(n))

    private func buttonName(n Node, view RetainedAccessibilityNode) string {
        let fp = buttonNameHash(n, 14695981039346656037uL, false)
        if view.HasCachedButtonName && view.CachedButtonNameGeneration == n.MountGeneration
            && view.CachedButtonNameHash == fp { return view.CachedButtonName }
        let sb = StringBuilder()
        if !n.PaintInputHidden { appendNodeText(n, sb, false) }
        let val = sb.ToString().Trim()
        AccessibilityButtonNames.Set(n, fp, val)
        return val
    }

    private func buttonNameHash(n Node, hash uint64, hidden bool) uint64 {
        let decl = n.AccessibilityDeclaration
        let hid = isHidden(n, decl, hidden)
        var v = a11yHash(a11yHash(hash, uint64(int32(n.Kind))), hid ? 1uL : 0uL)
        if hid { return v }
        v = a11yHash(v, uint64(int32(decl?.Role ?? AccessibilityRole.Auto)))
        if n.Kind == NodeKind.Text && n.Content != "" {
            v = a11yHash(v, uint64(n.Content.Length))
            for i in 0 ... n.Content.Length { v = a11yHash(v, uint64(n.Content[i])) }
        }
        for c in n.Children { v = buttonNameHash(c, v, hid) }
        return v
    }

    private func appendNodeText(n Node, sb StringBuilder, hidden bool) {
        let decl = n.AccessibilityDeclaration
        let hid = isHidden(n, decl, hidden)
        if hid { return }
        if decl?.Role != AccessibilityRole.None && n.Kind == NodeKind.Text && n.Content != "" {
            if sb.Length > 0 { sb.Append(' ') }
            sb.Append(n.Content)
        }
        for c in n.Children { appendNodeText(c, sb, hid) }
    }

    private func resolvedValue(n Node, decl Accessibility?) string ->
        n.Kind == NodeKind.Entry && n.Password ? protectedTextMask(n.Buffer)
        : (decl != nil && decl.Value != "" ? decl.Value
            : (n.Kind == NodeKind.Text ? n.Content : (n.Kind == NodeKind.Entry ? n.Buffer : "")))

    private func resolvedReadOnly(n Node, decl Accessibility?) bool? ->
        n.Selectable || ((n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor) && n.EditorReadOnly) ? true
        : (decl?.ReadOnly ?? (n.Kind == NodeKind.Editor || n.Kind == NodeKind.Entry ? n.EditorReadOnly : nil))

    private func resolvedMultiline(n Node, decl Accessibility?) bool? ->
        decl?.Multiline ?? (n.Kind == NodeKind.Entry ? false : n.Kind == NodeKind.Editor ? true : nil)

    private func resolvedActionMask(n Node, role AccessibilityRole, disabled bool, decl Accessibility?) int32 {
        var res = owner.IsInputBlocked ? 0 : bit(AccessibilityAction.ScrollIntoView)
        if disabled { return res }
        if n.Focusable && canReceiveInput(n) { res |= bit(AccessibilityAction.Focus) }
        if n.Focused { res |= bit(AccessibilityAction.Blur) }
        if role == AccessibilityRole.Button || n.HasClickHandler { res |= bit(AccessibilityAction.Activate) }
        if n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor || n.Selectable {
            res |= bit(AccessibilityAction.SetSelection)
            if resolvedReadOnly(n, decl) != true { res |= bit(AccessibilityAction.SetValue) }
        }
        if n.Kind == NodeKind.Editor || n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll {
            res |= bit(AccessibilityAction.Scroll)
        }
        if let m = decl { for a in m.RawActions { res |= bit(a) } }
        return res
    }

    private func textStateFor(n Node) A11yTextState {
        if n.Kind == NodeKind.Entry || n.Selectable {
            let (s, e) = (Math.Min(n.Anchor, n.Caret), Math.Max(n.Anchor, n.Caret))
            if !n.Password { return A11yTextState(nil, s, e - s, n.Caret) }
            let ds = protectedTextDisplayOffset(n.Buffer, s, TextAffinity.Upstream)
            let de = protectedTextDisplayOffset(n.Buffer, e, TextAffinity.Downstream)
            return A11yTextState(nil, ds, de - ds,
                protectedTextDisplayOffset(n.Buffer, n.Caret, n.CaretAffinity))
        }
        if n.Kind == NodeKind.Editor {
            if let c = n.EditorController {
                let (a, f) = (c.Selection.Anchor.Offset, c.Selection.Active.Offset)
                return A11yTextState(c.Document, Math.Min(a, f), Math.Abs(f - a), f)
            }
        }
        return A11yTextState(nil, nil, nil, nil)
    }

    private func applyRelationships() {
        if !AccessibilityMetadata.HasRelationships && !hadRels { return }
        var any = false
        for n in semanticNodes {
            guard let view = n.AccessibilityNodeState else { continue }
            guard let rels = n.AccessibilityDeclaration?.Relationships else {
                if view.ClearRelationships() { changed = true }
                continue
            }
            any = true
            if view.RelationshipsMatch(this, rels) { continue }
            for i in 0 ... 6 { relScratch[i] = idsFor(rels.RawSlot(i)) }
            if view.ApplyRelationships(relScratch, IdFor(rels.ActiveDescendant)) { changed = true }
        }
        hadRels = any
    }

    private func idsFor(handles []ElementHandle) []AccessibilityId {
        if handles.Length == 0 { return AccessibilityMetadata.EmptyIds }
        let res = List[AccessibilityId]()
        for h in handles { if let id = IdFor(h) { res.Add(id) } }
        return res.Count == 0 ? AccessibilityMetadata.EmptyIds : res.ToArray()
    }

    internal func HasResolved(handles []ElementHandle) bool {
        for h in handles { if IdFor(h) != nil { return true } }
        return false
    }

    internal func IdFor(handle ElementHandle?) AccessibilityId? {
        guard let t = handle?.AttachedNodeFor(owner),
            let st = t.AccessibilityNodeState && !t.Retired else { return nil }
        return nodes.ContainsKey(st.Id.Value) ? st.Id : nil
    }

    private func rentChildren() List[AccessibilityNode] {
        if childListDepth == childLists.Count { childLists.Add(List[AccessibilityNode]()) }
        let res = childLists[childListDepth++]
        res.Clear()
        return res
    }
}

private data struct A11yTextState(Document TextDocument?, Start int32?, Length int32?, Caret int32?) { }
private func a11yHash(hash uint64, value uint64) uint64 -> (hash ^ value) * 1099511628211uL

internal unsafe partial class SdlHost {
    shared {
        private let focusForwarderGate object = Object()
        private let forwardedWindowClasses HashSet[string] = HashSet[string](StringComparer.Ordinal)
    }

    internal func AccessibilityWindowHandle() nint ->
        SDL.GetPointerPropertyRaw(SDL.GetWindowPropertiesRaw(windowHandle),
            OperatingSystem.IsWindows() ? "SDL.window.win32.hwnd" : "SDL.window.cocoa.window", nint(0))

    internal func InstallAccessibilityFocusForwarder(handle nint) {
        let name = AccessKitObjcClassName(AccessKitObjcClass(handle))
        let text = Marshal.PtrToStringUTF8(name) ?? ""
        if text.Length == 0 { throw PlatformNotSupportedException("Cocoa window has no Objective-C class") }
        lock focusForwarderGate {
            if forwardedWindowClasses.Add(text) {
                AccessKitNative.MacFocusForwarder(name, uint64(Encoding.UTF8.GetByteCount(text)))
            }
        }
    }
}

@DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "object_getClass", CallingConvention: CallingConvention.Cdecl)
internal func AccessKitObjcClass(value nint) nint;
@DllImport("/usr/lib/libobjc.A.dylib", EntryPoint: "class_getName", CallingConvention: CallingConvention.Cdecl)
internal func AccessKitObjcClassName(value nint) nint;

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// State, IsFocused, Size, Metrics, UiScale, PixelScale, Preferences and Modifiers track reads in Build and retained builders.
/// Other mutable window getters keep automatic callback rebuilding.
public partial class Window {
    internal prop IsNativeAccessibilityThread bool {
        get -> Environment.CurrentManagedThreadId == ownerThreadId
    }
    internal func RequireNativeAccessibilityThread() -> requireUiThread("NativeAccessibilityAdapter")
    internal func ReportNativeAccessibilityError(error Exception) -> accessibility?.ReportError(error)
    internal func NativeAccessibilityNodeFor(id AccessibilityId) Node? -> accessibility?.NodeFor(id)

    internal func RequestNativeAccessibilityDelivery(adapter NativeAccessibilityAdapter) {
        if accessibility?.Adapter != adapter || !IsOpen { return }
        accessibility!!.RequestDelivery()
        requestRender()
    }

    internal func EnsureNativeAccessibilityCurrent(adapter NativeAccessibilityAdapter) {
        if accessibility?.Adapter != adapter { return }
        if let cur = accessibility!!.EnsureCurrent(node) { adapter.SetTree(cur) }
    }
}

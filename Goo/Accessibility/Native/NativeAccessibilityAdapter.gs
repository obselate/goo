package Goo.Embedding

import Goo
import System
import System.Collections.Concurrent
import System.Collections.Generic
import System.Globalization
import System.Runtime.ExceptionServices
import System.Runtime.InteropServices
import System.Text
import System.Threading

internal data struct CoreSubA11yRoot(Id int64, Title string, W int32, H int32, Vis bool)
internal data struct CoreSubA11yScroll(X float64, Y float64, MaxX float64, MaxY float64)

internal class NativeAccessibilityNodeCache {
    internal var Revision int64 = -1
    internal var Generation int64
    internal var Snapshot TextSnapshot?
    internal var TextLayout object?
    internal var TextLines List[TextEditorVisualLine]?
    internal var TextPartitionsValid bool
    internal var Scroll CoreSubA11yScroll
    internal var SizeOfSet int32?
    internal var Value string = ""
    internal var Text string = ""
    internal var Boundaries List[int32]?
    internal let Runs List[NativeAccessibilityTextRun] = List[NativeAccessibilityTextRun]()
}

internal class NativeAccessibilityTextRun {
    internal var Id uint64
    internal var Owner AccessibilityId
    internal var Start int32
    internal var Text string = ""
    internal var Starts []int32 = []int32{}
    internal var Lengths []uint8 = []uint8{}
    internal var Words []uint8 = []uint8{}
    internal var Geometry bool
    internal var Bounds ElementRect
    internal var Direction uint8
    internal var Positions []float32 = []float32{}
    internal var Widths []float32 = []float32{}
    internal var Dirty bool = true
}

internal class NativeAccessibilityRequest {
    internal var Action uint8
    internal var Target uint64
    internal var Tag int32 = -1
    internal var Value string = ""
    internal var Number float64
    internal var X float64
    internal var Y float64
    internal var Custom int32
    internal var AnchorNode uint64
    internal var AnchorIndex uint64
    internal var FocusNode uint64
    internal var FocusIndex uint64
}

/// Publishes a desktop window to AT-SPI, UI Automation, or macOS Accessibility through AccessKit.
/// Assign before Window.Open. Requires the optional Goo.Accessibility native runtime package.
internal class NativeAccessibilityAdapter : AccessibilityAdapter, IDisposable {
    private var owner Window?
    private var native nint
    private var binding int64
    private var platform int32
    private var activated bool
    private var disposed bool
    private var tree AccessibilityTree?
    private var full bool = true
    private var factoryError Exception?
    private let cache Dictionary[int64, NativeAccessibilityNodeCache] =
        Dictionary[int64, NativeAccessibilityNodeCache]()
    private let textRuns Dictionary[uint64, NativeAccessibilityTextRun] =
        Dictionary[uint64, NativeAccessibilityTextRun]()
    private let retired List[int64] = List[int64]()
    private var generation int64
    private var nextTextId uint64 = 9223372036854775808uL
    private var rootState CoreSubA11yRoot = CoreSubA11yRoot(-1, "", 0, 0, false)
    private var scaleX float64 = 1.0
    private var scaleY float64 = 1.0

    /// Creates an unattached adapter. Assign it to exactly one Window.AccessibilityAdapter.
    public init() { }

    /// Receives a retained tree on the owning window's UI thread.
    /// @param tree The current retained semantic tree.
    public func Update(tree AccessibilityTree) {
        ArgumentNullException.ThrowIfNull(tree)
        if disposed { throw ObjectDisposedException("NativeAccessibilityAdapter") }
        guard let win = owner else {
            throw InvalidOperationException(
                "Assign the adapter to Window.AccessibilityAdapter before updating it")
        }
        win.RequireNativeAccessibilityThread()
        this.tree = tree
        if native == nint(0) { return }
        factoryError = nil
        let d = nint(binding)
        if platform == 1 { akUnixUpd(native, factoryAddr, d) }
        else {
            let k = platform == 2
                ? "windows_subclassing_adapter_update_if_active"
                : "macos_subclassing_adapter_update_if_active"
            raise(akSubUpd(k, native, factoryAddr, d))
        }
        if let err = factoryError { ExceptionDispatchInfo.Capture(err).Throw() }
    }

    /// Detaches from its window and releases native objects on the owning UI thread. Idempotent.
    public func Dispose() {
        if disposed { return }
        owner?.RequireNativeAccessibilityThread()
        if let win = owner { win.AccessibilityAdapter = nil }
        disposed = true
    }

    internal prop NeedsPublish bool { get -> native == nint(0) || activated }
    internal func SetTree(value AccessibilityTree) { tree = value }

    internal func CheckOwner(window Window) {
        if disposed { throw ObjectDisposedException("NativeAccessibilityAdapter") }
        if owner != nil && owner != window {
            throw InvalidOperationException("A native accessibility adapter belongs to one window")
        }
    }

    internal func SetOwner(window Window) {
        CheckOwner(window)
        owner = window
    }

    internal func Detach() {
        Unbind()
        owner = nil
    }

    internal func Bind(host SdlHost) {
        if native != nint(0) { return }
        if !IsAvailable {
            throw PlatformNotSupportedException(
                "Native accessibility requires a 64-bit desktop and Goo.Accessibility 0.23")
        }
        guard let win = owner else { throw InvalidOperationException("Native accessibility has no owner") }
        win.RequireNativeAccessibilityThread()
        platform = OperatingSystem.IsLinux() ? 1 : (OperatingSystem.IsWindows() ? 2 : 3)
        binding = Interlocked.Increment(&nextBinding)
        bindings[binding] = WeakReference[NativeAccessibilityAdapter](this)
        try {
            activated = false
            let d = nint(binding)
            if platform == 1 { native = akUnixNew(actAddr, d, actionAddr, d, deactAddr, d) }
            else {
                let h = host.AccessibilityWindowHandle()
                if h == nint(0) { throw PlatformNotSupportedException("No accessibility window handle") }
                if platform == 3 { host.InstallAccessibilityFocusForwarder(h) }
                let k = platform == 2 ? "windows_subclassing_adapter_new" : "macos_subclassing_adapter_for_window"
                native = akSubNew(k, h, actAddr, d, actionAddr, d)
            }
            if native == nint(0) { throw InvalidOperationException("AccessKit could not create adapter") }
            FocusChanged(win.IsFocused)
        } catch (_ Exception) {
            Unbind()
            rethrow
        }
    }

    internal func Unbind() {
        let prev = native
        native = nint(0)
        activated = false
        if binding != 0 { bindings.TryRemove(binding, out var _) }
        binding = 0
        if prev != nint(0) {
            akCall(platform == 1 ? "unix_adapter_free"
                : (platform == 2 ? "windows_subclassing_adapter_free" : "macos_subclassing_adapter_free"), prev)
        }
        tree = nil
        reset()
    }

    internal func FocusChanged(value bool) {
        if native == nint(0) { return }
        let flag = value ? uint8(1) : uint8(0)
        if platform == 1 { akU8("unix_adapter_update_window_focus_state", native, flag) }
        else if platform == 3 { raise(akMacFocus(native, flag)) }
    }

    private func raise(ev nint) {
        if ev == nint(0) { return }
        akCall(platform == 2 ? "windows_queued_events_raise" : "macos_queued_events_raise", ev)
    }

    private func reset() {
        full = true
        cache.Clear()
        textRuns.Clear()
        retired.Clear()
        rootState = CoreSubA11yRoot(-1, "", 0, 0, false)
    }

    private func Encode(all bool) nint {
        let m = owner?.CurrentWindowMetrics() ?? WindowMetrics{}
        let ui = float64(owner?.UiScale ?? 1.0F)
        let sx = (platform == 2 && m.DisplayScaleX > 0.0 ? m.DisplayScaleX : 1.0) * ui
        let sy = (platform == 2 && m.DisplayScaleY > 0.0 ? m.DisplayScaleY : 1.0) * ui
        let complete = all || sx != scaleX || sy != scaleY
        scaleX = sx
        scaleY = sy
        generation++
        let upd = akNewU64("tree_update_with_focus", 1uL)
        try {
            let curRoot = tree?.Root
            let nextRoot = CoreSubA11yRoot(curRoot?.Id.Value ?? -1, owner?.Title ?? "Goo",
                owner?.NativeLogicalWidth ?? 0, owner?.NativeLogicalHeight ?? 0, owner?.IsVisible == true)
            if complete || rootState != nextRoot {
                let root = withNode(WindowRole, (r) -> {
                    akStr(r, "node_set_label", nextRoot.Title)
                    akRect(r, nativeBounds(ElementRect{
                        Width: float64(nextRoot.W) / ui, Height: float64(nextRoot.H) / ui }))
                    if !nextRoot.Vis { akCall("node_set_hidden", r) }
                    if let c = curRoot { akU64("node_push_child", r, nodeId(c.Id)) }
                })
                akBuf("tree_update_push_node", upd, 1uL, root)
            }
            if complete {
                let info = akNewU64("tree_info_new", 1uL)
                try {
                    akStr(info, "tree_info_set_toolkit_name", "Goo")
                    akStr(info, "tree_info_set_toolkit_version",
                        typeof(Window).Assembly.GetName().Version?.ToString() ?? "")
                } catch (_ Exception) {
                    akCall("tree_info_free", info)
                    rethrow
                }
                akPtr("tree_update_set_tree_info", upd, info)
            }
            var focus = 1uL
            if let root = curRoot { encodeNode(upd, root, complete, ref focus) }
            akU64("tree_update_set_focus", upd, focus)
            retired.Clear()
            for pair in cache { if pair.Value.Generation != generation { retired.Add(pair.Key) } }
            for id in retired {
                for r in cache[id].Runs { textRuns.Remove(r.Id) }
                cache.Remove(id)
            }
            rootState = nextRoot
            full = false
            return upd
        } catch (_ Exception) {
            AccessKitNative.TreeUpdateFree(upd)
            rethrow
        }
    }

    private func encodeNode(upd nint, node AccessibilityNode, all bool, ref focus uint64, depth int32 = 0) {
        Reconciler.CheckTreeDepth(depth)
        var ret NativeAccessibilityNodeCache
        if !cache.TryGetValue(node.Id.Value, out ret) {
            ret = NativeAccessibilityNodeCache()
            cache.Add(node.Id.Value, ret)
        }
        ret.Generation = generation
        let rev = (node as RetainedAccessibilityNode?)?.Revision ?? tree?.Version ?? 0
        let src = owner?.NativeAccessibilityNodeFor(node.Id)
        let sp = src != nil ? TransformGeometry.ContentPoint(src, 0.0F, 0.0F) : TransformPoint{ Valid: true }
        let ext = src != nil ? scrollRange(src) : Point{}
        let sc = CoreSubA11yScroll(float64(sp.X), float64(sp.Y), ext.X, ext.Y)
        let textChg = updateText(node, ret, src)
        updateTextGeometry(src, ret)
        let setSize = collectionSize(node)
        if all || ret.Revision != rev || textChg || sc != ret.Scroll || ret.SizeOfSet != setSize {
            let nat = withNode(nodeRole(node), (t) -> {
                if node.Role != AccessibilityRole.Text || node.Name != node.Value {
                    akStr(t, "node_set_label", node.Name)
                }
                akStr(t, "node_set_description", node.Description)
                akStr(t, "node_set_value", node.ValueText != "" ? node.ValueText : node.Value, true)
                if node.Role == AccessibilityRole.Custom { akStr(t, "node_set_role_description", node.CustomRole) }
                akRect(t, nativeBounds(node.Bounds))
                encodeState(t, node, setSize)
                if supports(node, AccessibilityAction.Scroll) {
                    setScroll(t, "x", sc.X, sc.MaxX)
                    setScroll(t, "y", sc.Y, sc.MaxY)
                }
                encodeRelationships(t, node.Relationships)
                encodeActions(t, node)
                for c in node.Children { akU64("node_push_child", t, nodeId(c.Id)) }
                for r in ret.Runs { akU64("node_push_child", t, r.Id) }
                encodeSelection(t, node, ret)
            })
            akBuf("tree_update_push_node", upd, nodeId(node.Id), nat)
            ret.Revision = rev
            ret.Scroll = sc
            ret.SizeOfSet = setSize
        }
        if node.Focused { focus = nodeId(node.Id) }
        for run in ret.Runs {
            if all || run.Dirty {
                akBuf("tree_update_push_node", upd, run.Id, encodeTextRun(run))
                run.Dirty = false
            }
        }
        for c in node.Children { encodeNode(upd, c, all, ref focus, depth + 1) }
    }

    private func nativeBounds(b ElementRect) AccessKitRect -> AccessKitRect{
        X0: b.X * scaleX, Y0: b.Y * scaleY,
        X1: (b.X + b.Width) * scaleX, Y1: (b.Y + b.Height) * scaleY }

    private func dispatchAction(expected int64, req NativeAccessibilityRequest) {
        if binding != expected || native == nint(0) { return }
        guard let win = owner else { return }
        try {
            var id AccessibilityId
            if req.Target >= 9223372036854775808uL {
                if !textRuns.TryGetValue(req.Target, out var run) { return }
                id = run.Owner
            } else if req.Target < 2uL { return }
            else { id = AccessibilityId(int64(req.Target - 2uL)) }
            guard let src = win.NativeAccessibilityNodeFor(id),
                let sem = AccessibilityNodeStates.Get(src) else { return }
            if let v = convertAction(req, sem, src) { win.PerformAccessibilityAction(id, v) }
        } catch (err Exception) { win.ReportNativeAccessibilityError(err) }
    }

    private func convertAction(req NativeAccessibilityRequest, node AccessibilityNode,
        src Node) AccessibilityActionRequest? {
        let code = int32(req.Action)
        if code == 0 {
            for a in defaultActionOrder {
                if (a == AccessibilityAction.Deselect && node.Selected != true)
                    || (a == AccessibilityAction.Collapse && node.Expanded != true) { continue }
                if supports(node, a) { return AccessibilityActionRequest(a) }
            }
            return nil
        }
        if code < simpleActions.Length && simpleActions[code] >= 0 {
            return AccessibilityActionRequest(AccessibilityAction(simpleActions[code]))
        }
        return switch code {
            case 5: req.Tag == 0 && (req.Custom == 100 + int32(AccessibilityAction.Select)
                || req.Custom == 100 + int32(AccessibilityAction.Deselect))
                ? AccessibilityActionRequest(AccessibilityAction(req.Custom - 100)) : nil
            case 11, 12, 13, 14: scrollAction(req, code, src)
            case 17: req.Tag == 6 && Double.IsFinite(req.X) && Double.IsFinite(req.Y)
                ? AccessibilityActionRequest.Scroll(Math.Max(0.0, req.X), Math.Max(0.0, req.Y)) : nil
            case 18: req.Tag == 7 && tryTextOffset(node.Id, req.AnchorNode, req.AnchorIndex, out var a)
                && tryTextOffset(node.Id, req.FocusNode, req.FocusIndex, out var f)
                ? AccessibilityActionRequest.SetSelection(Math.Min(a, f), Math.Abs(a - f), f) : nil
            case 20: req.Tag == 1 ? AccessibilityActionRequest.SetValue(req.Value)
                : (req.Tag == 2 && Double.IsFinite(req.Number)
                    ? AccessibilityActionRequest.SetValue(req.Number.ToString(CultureInfo.InvariantCulture)) : nil)
            default: nil
        }
    }

    private func scrollAction(req NativeAccessibilityRequest, code int32, src Node) AccessibilityActionRequest {
        let page = req.Tag == 3 && req.Custom == 1
        let dx = page ? float64(src.Rect.W) : 40.0
        let dy = page ? float64(src.Rect.H) : 40.0
        let bx = src.EditorController?.ScrollTargetX ?? float64(src.ScrollTargetX)
        let by = src.EditorController?.ScrollTargetY ?? float64(src.ScrollTargetY)
        let x = bx + (code == 12 ? -dx : (code == 13 ? dx : 0.0))
        let y = by + (code == 14 ? -dy : (code == 11 ? dy : 0.0))
        return AccessibilityActionRequest.Scroll(Math.Max(0.0, x), Math.Max(0.0, y))
    }

    private func tryTextOffset(ownerId AccessibilityId, id uint64, index uint64, out offset int32) bool {
        offset = 0
        if !textRuns.TryGetValue(id, out var run) || run.Owner != ownerId
            || index >= uint64(run.Starts.Length) { return false }
        offset = run.Start + run.Starts[int32(index)]
        return true
    }

    private func updateText(node AccessibilityNode, ret NativeAccessibilityNodeCache, src Node?) bool {
        let textual = node.SelectionStart != nil || node.TextSnapshot != nil || node.Role == AccessibilityRole.Text
        let snap = node.TextSnapshot
        let same = textual && Object.ReferenceEquals(snap, ret.Snapshot)
            && node.Value == ret.Value && ret.Boundaries != nil
        var count = 0
        var changed = false
        if textual {
            if src != nil { TextGeometryQueries.Prepare(src) }
            let layout = textPartitionLayout(src)
            if same && textPartitionsCurrent(ret, layout) { return false }
            let text = same ? ret.Text : (snap != nil ? snap.GetText() : node.Value)
            let bounds = same ? ret.Boundaries!! : textBoundaries(text)
            ret.TextPartitionsValid = false
            ret.Snapshot = snap
            ret.Value = node.Value
            ret.Text = text
            ret.Boundaries = bounds
            var first = 0
            var trailing = text.EndsWith("\n", StringComparison.Ordinal)
            while first < bounds.Count - 1 || count == 0 || trailing {
                if first == bounds.Count - 1 { trailing = false }
                let end = textRunEnd(src, layout, text, bounds, first)
                let start = bounds[first]
                let vLen = bounds[end] - start
                var run NativeAccessibilityTextRun
                if count < ret.Runs.Count && ret.Runs[count].Text.Length == vLen
                    && String.CompareOrdinal(text, start, ret.Runs[count].Text, 0, vLen) == 0 {
                    run = ret.Runs[count]
                } else {
                    run = buildTextRun(node.Id, text, bounds, first, end, start, vLen)
                    if count < ret.Runs.Count {
                        textRuns.Remove(ret.Runs[count].Id)
                        ret.Runs[count] = run
                    } else { ret.Runs.Add(run) }
                    textRuns.Add(run.Id, run)
                    changed = true
                }
                run.Start = start
                count++
                first = end
                if first == bounds.Count - 1 && !trailing { break }
            }
            retainLayout(ret, layout)
        } else {
            ret.Snapshot = nil
            ret.Value = node.Value
            ret.Text = ""
            ret.Boundaries = nil
            ret.TextLayout = nil
            ret.TextLines = nil
            ret.TextPartitionsValid = false
        }
        while ret.Runs.Count > count {
            textRuns.Remove(ret.Runs[ret.Runs.Count - 1].Id)
            ret.Runs.RemoveAt(ret.Runs.Count - 1)
            changed = true
        }
        return changed
    }

    private func buildTextRun(ownerId AccessibilityId, text string, bounds List[int32],
        first int32, end int32, start int32, vLen int32) NativeAccessibilityTextRun {
        let len = end - first
        let run = NativeAccessibilityTextRun{
            Id: nextTextId++, Owner: ownerId, Text: text.Substring(start, vLen),
            Starts: [len + 1]int32, Lengths: [len]uint8, Positions: [len]float32, Widths: [len]float32 }
        let words = List[uint8]()
        var prevWord = false
        for i in 0 ... len {
            let b0 = bounds[first + i]
            run.Starts[i] = b0 - start
            run.Lengths[i] = uint8(Encoding.UTF8.GetByteCount(text, b0, bounds[first + i + 1] - b0))
            let word = Char.IsLetterOrDigit(text, b0)
            if word && !prevWord { words.Add(uint8(i)) }
            prevWord = word
        }
        run.Starts[len] = vLen
        run.Words = words.ToArray()
        return run
    }

    private func updateTextGeometry(src Node?, ret NativeAccessibilityNodeCache) {
        for run in ret.Runs {
            if (src == nil || src.Password || !readTextGeometry(src, run)) && run.Geometry {
                run.Geometry = false
                run.Dirty = true
            }
        }
    }

    private func caretRect(src Node, off int32, up bool, space TextCoordinateSpace,
        out r ElementRect) bool -> TextGeometryQueries.CaretRect(src,
        TextPosition{ Offset: off, Affinity: up ? TextAffinity.Upstream : TextAffinity.Downstream },
        space, out r)

    private func readTextGeometry(src Node, run NativeAccessibilityTextRun) bool {
        var end = run.Text.Length
        if end > 0 && run.Text[end - 1] == '\n' {
            end--
            if end > 0 && run.Text[end - 1] == '\r' { end-- }
        }
        let ws = TextCoordinateSpace.Window
        if !caretRect(src, run.Start, false, ws, out var first)
            || !caretRect(src, run.Start + end, true, ws, out var last)
            || Math.Abs(first.Y - last.Y) > 0.1 { return false }
        let ob = ElementHandles.BorderBox(src)
        if first.Y + first.Height <= ob.Y || first.Y >= ob.Y + ob.Height { return false }
        let dir = last.X < first.X ? uint8(1) : uint8(0)
        let bounds = ElementRect{ X: Math.Min(first.X, last.X), Y: first.Y,
            Width: Math.Abs(last.X - first.X), Height: first.Height }
        var dirty = !run.Geometry || run.Bounds != bounds || run.Direction != dir
        var prev = first.X
        for i in 0 ... run.Lengths.Length {
            let fin = Math.Min(run.Starts[i + 1], end)
            if !caretRect(src, run.Start + fin, true, ws, out var next)
                || Math.Abs(next.Y - first.Y) > 0.1 { return false }
            let adv = dir == uint8(0) ? next.X - prev : prev - next.X
            if adv < -0.1 { return false }
            let pos = float32(Math.Abs(prev - first.X) * scaleX)
            let w = float32(Math.Max(0.0, adv) * scaleX)
            if run.Positions[i] != pos || run.Widths[i] != w { dirty = true }
            run.Positions[i] = pos
            run.Widths[i] = w
            prev = next.X
        }
        run.Geometry = true
        run.Bounds = bounds
        run.Direction = dir
        run.Dirty = run.Dirty || dirty
        return true
    }

    private func encodeTextRun(run NativeAccessibilityTextRun) nint -> withNode(TextRunRole, (r) -> {
        akStr(r, "node_set_value", run.Text, true)
        setPinned(r, "node_set_character_lengths", run.Lengths, true)
        setPinned(r, "node_set_word_starts", run.Words, true)
        if run.Geometry {
            akRect(r, nativeBounds(run.Bounds))
            akU8("node_set_text_direction", r, run.Direction)
            setPinned(r, "node_set_character_positions", run.Positions, false)
            setPinned(r, "node_set_character_widths", run.Widths, false)
        }
    })

    private func textPartitionLayout(src Node?) object? ->
        src == nil ? nil : switch src.Kind {
            case NodeKind.Text: TextLayouts.CurrentForGeometry(src)
            case NodeKind.Entry: src.EntryShape
            case NodeKind.Editor: TextEditorLayouts.CurrentForGeometry(src)
            default: nil
        }

    private func textPartitionsCurrent(ret NativeAccessibilityNodeCache, layout object?) bool {
        if !ret.TextPartitionsValid || !Object.ReferenceEquals(ret.TextLayout, layout) { return false }
        if let ed = layout as TextEditorVisualLayout? {
            guard let lines = ret.TextLines && lines.Count == ed.Lines.Count else { return false }
            for i in 0 ... lines.Count { if lines[i] != ed.Lines[i] { return false } }
        }
        return true
    }

    private func retainLayout(ret NativeAccessibilityNodeCache, layout object?) {
        ret.TextLayout = layout
        if let ed = layout as TextEditorVisualLayout? {
            let lines = ret.TextLines ?? List[TextEditorVisualLine]()
            lines.Clear()
            lines.AddRange(ed.Lines)
            ret.TextLines = lines
        } else { ret.TextLines = nil }
        ret.TextPartitionsValid = true
    }

    private func boundIdx(bounds List[int32], target int32) int32 {
        let b = bounds.BinarySearch(target)
        return b >= 0 ? b : -b - 1
    }

    private func textRunEnd(src Node?, layout object?, text string, bounds List[int32], first int32) int32 {
        let limit = Math.Min(first + 200, bounds.Count - 1)
        if first == limit { return first }
        var (gStart, gEnd) = (0, text.Length)
        if src?.Kind == NodeKind.Editor {
            if let ed = layout as TextEditorVisualLayout? && ed.Lines.Count > 0 {
                gStart = ed.Lines[0].SourceStart
                gEnd = ed.Lines[ed.Lines.Count - 1].SourceEnd
            } else { gEnd = 0 }
        }
        if src == nil || src.Password || layout == nil || bounds[first] < gStart || bounds[first] >= gEnd {
            let end = bounds[first] < gStart ? Math.Min(limit, boundIdx(bounds, gStart)) : limit
            let nl = text.IndexOf('\n', bounds[first], bounds[end] - bounds[first])
            return nl >= 0 ? boundIdx(bounds, nl + 1) : end
        }
        var (end, prevDir, hasGeo) = (first, 0, false)
        var prev ElementRect
        while end < limit {
            let (s, f) = (bounds[end], bounds[end + 1])
            if text[f - 1] == '\n' { return end + 1 }
            if s >= gEnd { break }
            if caretRect(src, s, false, TextCoordinateSpace.Element, out var lead)
                && caretRect(src, f, true, TextCoordinateSpace.Element, out var trail) {
                let dir = trail.X < lead.X ? -1 : 1
                if hasGeo && (Math.Abs(lead.Y - prev.Y) > 0.1
                    || Math.Abs(lead.X - prev.X) > 0.1 || dir != prevDir) { break }
                prev = trail
                prevDir = dir
                hasGeo = true
            } else if hasGeo { break }
            end++
        }
        return end
    }

    shared {
        private const WindowRole uint8 = 133
        private const TextRunRole uint8 = 1
        private let roleMap []uint8 = []uint8{
            14, 14, 14, 3, 18, 17, 31, 4, 15, 16, 29, 113, 114, 107, 101, 78,
            24, 7, 30, 11, 121, 120, 66, 44, 80, 5, 129, 9, 76, 77, 6, 22,
            21, 56, 32, 116, 78, 115, 122, 127, 128,
        }
        private let actionCodes []uint8 = []uint8{ 1, 0, 20, 18, 7, 6, 255, 255, 4, 3, 255, 2, 15 }
        private let defaultActionOrder []AccessibilityAction = []AccessibilityAction{
            AccessibilityAction.Deselect, AccessibilityAction.Select, AccessibilityAction.Activate,
            AccessibilityAction.Collapse, AccessibilityAction.Expand,
        }
        private let simpleActions []int32 = []int32{
            -1, int32(AccessibilityAction.Focus), int32(AccessibilityAction.Blur),
            int32(AccessibilityAction.Collapse), int32(AccessibilityAction.Expand), -1,
            int32(AccessibilityAction.Decrement), int32(AccessibilityAction.Increment),
            -1, -1, -1, -1, -1, -1, -1, int32(AccessibilityAction.ScrollIntoView),
        }
        private let emptyBytes []uint8 = []uint8{ 0 }
        private let emptyCoords []float32 = []float32{ 0.0F }
        private let loadGate object = Object()
        private var availability int32
        private var nextBinding int64
        private let bindings ConcurrentDictionary[int64, WeakReference[NativeAccessibilityAdapter]] =
            ConcurrentDictionary[int64, WeakReference[NativeAccessibilityAdapter]]()
        private let actCb AccessKitActivation = activate
        private let factoryCb AccessKitActivation = factory
        private let actionCb AccessKitAction = action
        private let deactCb AccessKitDeactivation = deactivate
        private let actAddr nint = Marshal.GetFunctionPointerForDelegate(actCb)
        private let factoryAddr nint = Marshal.GetFunctionPointerForDelegate(factoryCb)
        private let actionAddr nint = Marshal.GetFunctionPointerForDelegate(actionCb)
        private let deactAddr nint = Marshal.GetFunctionPointerForDelegate(deactCb)

        /// Reports whether the versioned native runtime can load on this 64-bit desktop platform.
        public prop IsAvailable bool {
            get {
                let cached = Volatile.Read(in availability)
                if cached != 0 { return cached > 0 }
                if nint.Size != 8 || (!OperatingSystem.IsLinux()
                    && !OperatingSystem.IsWindows() && !OperatingSystem.IsMacOS()) {
                    Volatile.Write(ref availability, -1)
                    return false
                }
                lock loadGate {
                    let cur = Volatile.Read(in availability)
                    if cur != 0 { return cur > 0 }
                    let loaded = AccessKitNative.TryLoad()
                    Volatile.Write(ref availability, loaded ? 1 : -1)
                    return loaded
                }
            }
        }

        private func withNode(role uint8, fill Action[nint]) nint {
            let nat = akNewU8("node_new", role)
            try {
                fill(nat)
                return nat
            } catch (_ Exception) {
                akCall("node_free", nat)
                rethrow
            }
        }

        private func find(data nint) NativeAccessibilityAdapter? ->
            bindings.TryGetValue(int64(data), out var w) && w.TryGetTarget(out var a) ? a : nil

        private func activate(data nint) nint {
            guard let a = find(data), let win = a.owner else { return nint(0) }
            if win.IsNativeAccessibilityThread {
                a.activated = true
                win.EnsureNativeAccessibilityCurrent(a)
                return encodeSafely(a, true)
            }
            let exp = int64(data)
            win.Post(() -> {
                if a.binding != exp || a.native == nint(0) { return }
                a.activated = true
                a.full = true
                a.owner?.RequestNativeAccessibilityDelivery(a)
            })
            return nint(0)
        }

        private func factory(data nint) nint ->
            if let a = find(data) { encodeSafely(a, a.full) } else { emptyUpdate() }

        private func encodeSafely(a NativeAccessibilityAdapter, all bool) nint {
            try { return a.Encode(all) }
            catch (err Exception) {
                a.factoryError = err
                a.reset()
                a.owner?.ReportNativeAccessibilityError(err)
                return emptyUpdate()
            }
        }

        private func emptyUpdate() nint {
            let u = akNewU64("tree_update_with_focus", 1uL)
            akPtr("tree_update_set_tree_info", u, akNewU64("tree_info_new", 1uL))
            akBuf("tree_update_push_node", u, 1uL, akNewU8("node_new", WindowRole))
            return u
        }

        private func deactivate(data nint) {
            guard let a = find(data), let win = a.owner else { return }
            let exp = int64(data)
            win.Post(() -> {
                if a.binding != exp { return }
                a.activated = false
                a.reset()
            })
        }

        private func action(request nint, data nint) {
            try {
                guard let a = find(data), let win = a.owner else { return }
                let owned = ReadAction(request)
                let exp = int64(data)
                win.Post(() -> a.dispatchAction(exp, owned))
            } catch (err Exception) {
                if let a = find(data), let win = a.owner {
                    win.Post(() -> win.ReportNativeAccessibilityError(err))
                }
            } finally { akCall("action_request_free", request) }
        }

        private func nodeId(id AccessibilityId) uint64 {
            if id.Value < 0 || uint64(id.Value) >= 9223372036854775806uL {
                throw InvalidOperationException("Accessibility identity exceeds the native ID range")
            }
            return uint64(id.Value) + 2uL
        }

        private func nodeRole(node AccessibilityNode) uint8 {
            if node.IsPassword { return uint8(40) }
            if node.Role == AccessibilityRole.List {
                for c in node.Children {
                    if c.Role == AccessibilityRole.ListItem && c.Selected != nil { return uint8(87) }
                }
            }
            if node.Role == AccessibilityRole.ListItem && node.Selected != nil { return uint8(10) }
            if node.Role == AccessibilityRole.TextInput && node.Multiline == true { return uint8(31) }
            return roleMap[int32(node.Role)]
        }

        private func setScroll(t nint, ax string, v float64, max float64) {
            akF64("node_set_scroll_" + ax, t, v)
            akF64("node_set_scroll_" + ax + "_min", t, 0.0)
            akF64("node_set_scroll_" + ax + "_max", t, max)
        }
        private func setBool(t nint, v bool?, k string) {
            if let b = v { akU8("node_set_" + k, t, b ? uint8(1) : uint8(0)) }
        }

        private func encodeState(t nint, n AccessibilityNode, sizeOfSet int32?) {
            let flags = [](bool, string){
                (n.Disabled, "disabled"), (n.ReadOnly == true, "read_only"), (n.Required == true, "required"),
                (n.Busy == true, "busy"), (n.Modal == true, "modal"),
                (n.MultiSelectable == true, "multiselectable"), (n.Atomic == true, "live_atomic") }
            for f in flags { if f.Item1 { akCall("node_set_" + f.Item2, t) } }
            setBool(t, n.Selected, "selected")
            setBool(t, n.Expanded, "expanded")
            if n.Invalid == true { akU8("node_set_invalid", t, uint8(0)) }
            if n.Checked != AccessibilityChecked.Unspecified {
                akU8("node_set_toggled", t, uint8(n.Checked) - uint8(1))
            }
            if n.Orientation != AccessibilityOrientation.Unspecified {
                akU8("node_set_orientation", t, uint8(n.Orientation) - uint8(1))
            }
            if n.HasPopup == true {
                akU8("node_set_has_popup", t, n.Role == AccessibilityRole.ComboBox ? uint8(1) : uint8(0))
            }
            akU8("node_set_live", t, uint8(n.Live))
            if let v = n.Level { akU64("node_set_level", t, uint64(v - 1)) }
            let nus = [](int32?, string){
                (n.PositionInSet, "position_in_set"), (sizeOfSet, "size_of_set"), (n.RowIndex, "row_index"),
                (n.ColumnIndex, "column_index"), (n.RowCount, "row_count"), (n.ColumnCount, "column_count") }
            for e in nus { if let v = e.Item1 { akNu("node_set_" + e.Item2, t, nuint(v)) } }
            let f64s = [](float64?, string){
                (n.ValueNow, "numeric_value"), (n.ValueMinimum, "min_numeric_value"),
                (n.ValueMaximum, "max_numeric_value") }
            for e in f64s { if let v = e.Item1 { akF64("node_set_" + e.Item2, t, v) } }
        }

        private func collectionSize(node AccessibilityNode) int32? {
            if node.PositionInSet != nil { return node.SizeOfSet }
            var size int32?
            for c in node.Children {
                if c.PositionInSet == nil { continue }
                if node.Role == AccessibilityRole.Tree { return nil }
                guard let count = c.SizeOfSet else { return node.SizeOfSet }
                if size != nil && size != count { return nil }
                size = count
            }
            return size ?? node.SizeOfSet
        }

        private func pushIds(t nint, k string, ids IReadOnlyList[AccessibilityId]) {
            for id in ids { akU64("node_push_" + k, t, nodeId(id)) }
        }

        private func encodeRelationships(t nint, v AccessibilityRelationshipIds) {
            pushIds(t, "labelled_by", v.LabelledBy)
            pushIds(t, "described_by", v.DescribedBy)
            pushIds(t, "controlled", v.Controls)
            pushIds(t, "owned", v.Owns)
            pushIds(t, "flow_to", v.FlowTo)
            if let a = v.ActiveDescendant { akU64("node_set_active_descendant", t, nodeId(a)) }
            if v.ErrorMessage.Count > 0 {
                akU64("node_set_error_message", t, nodeId(v.ErrorMessage[0]))
                for i in 1 ... v.ErrorMessage.Count {
                    akU64("node_push_described_by", t, nodeId(v.ErrorMessage[i]))
                }
            }
        }

        private func readF64(req nint, off int32) float64 ->
            BitConverter.Int64BitsToDouble(Marshal.ReadInt64(req, off))

        internal func ReadAction(req nint) NativeAccessibilityRequest {
            if req == nint(0) { throw ArgumentNullException("request") }
            // Pinned accesskit_action_request: action@0, tree UUID@1, node@24,
            // optional flag@32, data tag@40, payload union@48; sizeof=80 on x64/arm64.
            let r = NativeAccessibilityRequest{
                Action: Marshal.ReadByte(req, 0), Target: uint64(Marshal.ReadInt64(req, 24)) }
            if Marshal.ReadByte(req, 32) == 0 { return r }
            r.Tag = Marshal.ReadInt32(req, 40)
            switch r.Tag {
                case 0 { r.Custom = Marshal.ReadInt32(req, 48) }
                case 1 { r.Value = Marshal.PtrToStringUTF8(Marshal.ReadIntPtr(req, 48)) ?? "" }
                case 2 { r.Number = readF64(req, 48) }
                case 3 { r.Custom = int32(Marshal.ReadByte(req, 48)) }
                case 5, 6 {
                    r.X = readF64(req, 48)
                    r.Y = readF64(req, 56)
                }
                case 7 {
                    r.AnchorNode = uint64(Marshal.ReadInt64(req, 48))
                    r.AnchorIndex = uint64(Marshal.ReadInt64(req, 56))
                    r.FocusNode = uint64(Marshal.ReadInt64(req, 64))
                    r.FocusIndex = uint64(Marshal.ReadInt64(req, 72))
                }
            }
            return r
        }

        private func supports(node AccessibilityNode, action AccessibilityAction) bool {
            for a in node.Actions { if a == action { return true } }
            return false
        }

        private func encodeActions(t nint, node AccessibilityNode) {
            if node.Disabled {
                if supports(node, AccessibilityAction.ScrollIntoView) { akU8("node_add_action", t, uint8(15)) }
                return
            }
            if supports(node, AccessibilityAction.Select) || supports(node, AccessibilityAction.Deselect)
                || supports(node, AccessibilityAction.Expand) || supports(node, AccessibilityAction.Collapse) {
                akU8("node_add_action", t, uint8(0))
            }
            for a in node.Actions {
                let code = actionCodes[int32(a)]
                if code != uint8(255) { akU8("node_add_action", t, code) }
                else if a == AccessibilityAction.Scroll {
                    akU8("node_add_action", t, uint8(17))
                    for dir in 11 ... 15 { akU8("node_add_action", t, uint8(dir)) }
                } else {
                    akU8("node_add_action", t, uint8(5))
                    let custom = akNewI32("custom_action_new", 100 + int32(a))
                    try {
                        akStr(custom, "custom_action_set_description",
                            a == AccessibilityAction.Select ? "Select" : "Deselect")
                    } catch (_ Exception) {
                        akCall("custom_action_free", custom)
                        rethrow
                    }
                    akPtr("node_push_custom_action", t, custom)
                }
            }
        }

        private func textBoundaries(text string) List[int32] {
            let graphemes = UnicodeGraphemes.Starts(text)
            let res = List[int32](graphemes.Length + 1)
            for i in 0 ... graphemes.Length {
                let s = graphemes[i]
                let e = i + 1 < graphemes.Length ? graphemes[i + 1] : text.Length
                if Encoding.UTF8.GetByteCount(text, s, e - s) <= 255 { res.Add(s) } else {
                    var off = s
                    while off < e {
                        res.Add(off)
                        off += Char.IsHighSurrogate(text[off]) && off + 1 < e ? 2 : 1
                    }
                }
            }
            res.Add(text.Length)
            return res
        }

        private func encodeSelection(t nint, node AccessibilityNode, ret NativeAccessibilityNodeCache) {
            guard let start = node.SelectionStart, let len = node.SelectionLength else { return }
            if ret.Runs.Count == 0 { return }
            let caret = node.Caret ?? start + len
            akSel(t, AccessKitTextSelection{
                Anchor: textPosFor(ret, caret == start ? start + len : start), Focus: textPosFor(ret, caret) })
        }

        private func textPosFor(ret NativeAccessibilityNodeCache, offset int32) AccessKitTextPosition {
            var idx = 0
            while idx + 1 < ret.Runs.Count && ret.Runs[idx + 1].Start <= offset { idx++ }
            let run = ret.Runs[idx]
            var ch = Array.BinarySearch[int32](run.Starts, Math.Clamp(offset - run.Start, 0, run.Text.Length))
            if ch < 0 { ch = Math.Max(0, -ch - 2) }
            return AccessKitTextPosition{ Node: run.Id, CharacterIndex: uint64(ch) }
        }

        private func setPinned(t nint, k string, values object, isBytes bool) {
            let (src, len) = if isBytes {
                let b = cast[[]uint8](values)
                (b.Length > 0 ? cast[object](b) : cast[object](emptyBytes), uint64(b.Length))
            } else {
                let f = cast[[]float32](values)
                (f.Length > 0 ? cast[object](f) : cast[object](emptyCoords), uint64(f.Length))
            }
            let h = GCHandle.Alloc(src, GCHandleType.Pinned)
            try { akBuf(k, t, len, h.AddrOfPinnedObject()) }
            finally { h.Free() }
        }
    }
}

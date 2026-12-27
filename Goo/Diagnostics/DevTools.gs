package Goo

import Goo.Embedding
import System
import System.Collections.Generic
import System.Globalization
import System.Runtime.ExceptionServices
import System.Text.Json
import System.Threading

/// Attaches Goo DevTools diagnostics to a window.
public shared class DevTools {
    private let gate object = Object()
    private let sessions List[DevToolsSession] = List[DevToolsSession]()
    private var sessionCount int32

    internal prop HasSessions bool { get -> Volatile.Read(&sessionCount) != 0 }

    /// Attaches Goo DevTools diagnostics to the window.
    /// @param window The window to expose through Goo DevTools.
    /// @returns An object that removes the diagnostics attachment when disposed.
    public func Attach(window Window) IDisposable {
        ArgumentNullException.ThrowIfNull(window)
        return window.AttachDiagnostics()
    }

    /// Attaches local diagnostics and optionally permits input commands through normal UI routing.
    /// Input remains disabled unless explicitly allowed here or by GOO_DEVTOOLS_INPUT=1 at automatic attachment.
    /// @param window The window to expose through Goo DevTools.
    /// @param allowInput Whether to permit local application input commands for this session.
    /// @returns An object that removes the diagnostics attachment when disposed.
    public func Attach(window Window, allowInput bool) IDisposable {
        ArgumentNullException.ThrowIfNull(window)
        return window.AttachDiagnostics(allowInput)
    }

    internal func Register(session DevToolsSession) { updateSession(session, true) }
    internal func Unregister(session DevToolsSession) { updateSession(session, false) }

    private func updateSession(session DevToolsSession, add bool) {
        lock gate {
            if add { if !sessions.Contains(session) { sessions.Add(session) } }
            else { sessions.Remove(session) }
            Volatile.Write(&sessionCount, sessions.Count)
        }
    }

    internal func MetadataUpdated() {
        var pending []DevToolsSession
        lock gate { pending = sessions.ToArray() }
        for s in pending { s.MetadataUpdated() }
    }
}

internal class DiagnosticCaptureTracker {
    private var accepted bool
    internal prop NeedsRequest bool { get -> !accepted }
    internal func Reset() { accepted = false }
    internal func Observe(status WindowReadbackRequestStatus) {
        if status == WindowReadbackRequestStatus.Accepted { accepted = true }
        else if status == WindowReadbackRequestStatus.NotReady || status == WindowReadbackRequestStatus.Busy {
            accepted = false
        }
    }
}

internal class DiagnosticInputException : InvalidOperationException {
    internal let Code string
    internal init(code string, message string) : base(message) { Code = code }
}

internal class DevToolsSession : IDisposable {
    private const InputPointerId int64 = -9223372036854775807L
    private const InputGestureLeaseMs int32 = 30000
    private let inv CultureInfo = CultureInfo.InvariantCulture
    private let owner Window
    private let identity DiagnosticTreeState
    private let endpoint DiagnosticEndpoint
    private let windowId string
    private let emptyOverlay DiagnosticOverlay = DiagnosticOverlay(0, nil, nil, nil, nil, "")
    private var snapshot DiagnosticSnapshot?
    private var inspecting bool
    private var clickLocked bool
    private var disposed bool
    private var pending bool = true
    private var hoveredMount NodeMount
    private var selectedMount NodeMount
    private var prevSelMount NodeMount
    private var pointerX float32
    private var pointerY float32
    private var pointerValid bool
    private let captureTracker DiagnosticCaptureTracker = DiagnosticCaptureTracker()
    private let overrideStore DiagnosticOverrideStore = DiagnosticOverrideStore()
    private let debugNodes Dictionary[int64, NodeMount] = Dictionary[int64, NodeMount]()
    private let snapshotChanged List[Action[DiagnosticSnapshot]] = List[Action[DiagnosticSnapshot]]()
    private var pipe DiagnosticPipeHost?
    private var inputAllowed bool
    private var inputUsed bool
    private var inputGestureId string?
    private var inputGestureVersion int64
    private var inputGestureTimer Timer?
    private let inputButtons HashSet[PointerButton] = HashSet[PointerButton]()
    private let inputKeys HashSet[Key] = HashSet[Key]()
    private let retiredGestureIds HashSet[string] = HashSet[string](StringComparer.Ordinal)
    private let retiredGestureOrder Queue[string] = Queue[string]()

    internal prop Endpoint DiagnosticEndpoint { get -> endpoint }
    internal prop IsInspecting bool { get -> inspecting }
    internal prop IsAttached bool { get -> !disposed && owner.DiagnosticsSession == this }
    internal prop WindowTitle string { get -> owner.title }
    internal prop OverrideStore DiagnosticOverrideStore { get -> overrideStore }
    internal prop AllowsInput bool { get -> Volatile.Read(&inputAllowed) }
    internal func EnableInput() { Volatile.Write(&inputAllowed, true) }
    internal func ProfileMetadata() FrameTraceRecord -> owner.ProfileMetadata()
    internal func SampleProfile(recorder FrameRecorder, force bool = false) {
        owner.SampleProfile(recorder, force)
    }

    internal prop WindowDimensions string {
        get -> Math.Round(owner.Size.Width).ToString("0", inv) + " × "
            + Math.Round(owner.Size.Height).ToString("0", inv)
    }
    internal prop WindowScale string { get -> owner.PixelScale.ToString("0.##", inv) + "x" }
    internal prop CurrentSnapshot DiagnosticSnapshot? {
        get {
            owner.RequireElementHandleThread("DevToolsSession.CurrentSnapshot")
            return captureIfNeeded()
        }
    }
    internal prop Overlay DiagnosticOverlay {
        get {
            owner.RequireElementHandleThread("DevToolsSession.Overlay")
            if !inspecting && hoveredMount.Current == nil && selectedMount.Current == nil { return emptyOverlay }
            return makeOverlay(captureIfNeeded())
        }
    }
    internal prop SelectedNodeId int64? {
        get {
            owner.RequireElementHandleThread("DevToolsSession.SelectedNodeId")
            return captureIfNeeded()?.SelectedId
        }
    }

    internal event SnapshotChanged Action[DiagnosticSnapshot] {
        add { if !snapshotChanged.Contains(value) { snapshotChanged.Add(value) } }
        remove { snapshotChanged.Remove(value) }
    }

    internal init(window Window, allowInput bool = false) {
        owner = window
        identity = DiagnosticTreeState(window)
        endpoint = DiagnosticEndpointDiscovery.Create(window)
        windowId = endpoint.WindowId
        inputAllowed = allowInput
        pipe = DiagnosticPipeHost(this, endpoint)
    }

    private func requireOpen(member string) {
        owner.RequireElementHandleThread(member)
        if disposed { throw ObjectDisposedException("DevToolsSession") }
    }

    private func markFrame() {
        pending = true
        owner.RequestDiagnosticsFrame()
    }

    private func commitSelection(node Node?) {
        selectedMount = NodeMount(node)
        clickLocked = true
        markFrame()
    }

    internal func EnterInspectMode() {
        requireOpen("DevToolsSession.EnterInspectMode")
        if inspecting { return }
        prevSelMount = selectedMount
        owner.ResetInputForDiagnostics()
        inspecting = true
        clickLocked = false
        markFrame()
    }

    internal func ExitInspectMode() {
        owner.RequireElementHandleThread("DevToolsSession.ExitInspectMode")
        if !disposed && (inspecting || hoveredMount.Current != nil) { finishInspectMode() }
    }

    private func finishInspectMode() {
        inspecting = false
        clickLocked = false
        hoveredMount = NodeMount(nil)
        prevSelMount = NodeMount(nil)
        markFrame()
    }

    internal func ClearSelection() {
        owner.RequireElementHandleThread("DevToolsSession.ClearSelection")
        selectedMount = NodeMount(nil)
        prevSelMount = NodeMount(nil)
        clickLocked = false
        markFrame()
    }

    internal func SelectAt(x float64, y float64) bool {
        owner.RequireElementHandleThread("DevToolsSession.SelectAt")
        if !Double.IsFinite(x) || !Double.IsFinite(y) { throw ArgumentOutOfRangeException("point") }
        guard let tree = owner.Tree else {
            selectedMount = NodeMount(nil)
            pending = true
            return false
        }
        let target = hitTopmost(tree, float32(x), float32(y))
        commitSelection(target)
        return target != nil
    }

    internal func SelectNode(id int64) bool {
        requireOpen("DevToolsSession.SelectNode")
        captureIfNeeded()
        guard let target = identity.FindNode(id) else { return false }
        commitSelection(target)
        return true
    }

    internal func SelectTarget(target string) bool {
        requireOpen("DevToolsSession.SelectTarget")
        CaptureSnapshot(true)
        guard let node = identity.FindTarget(target) else {
            throw KeyNotFoundException("The selection target no longer exists in this window.")
        }
        commitSelection(node)
        return true
    }

    internal func CaptureSnapshot(full bool = false) DiagnosticSnapshot {
        requireOpen("DevToolsSession.CaptureSnapshot")
        owner.FlushDeferredVirtualization()
        guard let cur = full ? captureCurrent(true) : captureIfNeeded() else {
            throw InvalidOperationException("The diagnostics snapshot is unavailable.")
        }
        return full ? identity.FullSnapshot(cur) : cur
    }

    internal func PointerEvent(root Node?, kind PointerEventKind, x float32, y float32,
        button PointerButton) bool {
        if disposed || !inspecting { return false }
        if kind == PointerEventKind.Cancel {
            if !clickLocked { return false }
            clickLocked = false
            return true
        }
        if kind == PointerEventKind.Move || (kind == PointerEventKind.Press && button == PointerButton.Primary) {
            pointerX = x
            pointerY = y
            pointerValid = true
            updateHover(root, x, y)
            if kind == PointerEventKind.Move { return false }
            commitSelection(hoveredMount.Current)
            return true
        }
        if kind == PointerEventKind.Release && button == PointerButton.Primary && clickLocked {
            finishInspectMode()
            return true
        }
        return false
    }

    internal func KeyEvent(key Key) bool {
        if disposed || !inspecting || key != Key.Escape { return false }
        owner.RequireElementHandleThread("DevToolsSession.EscapeInspectMode")
        selectedMount = prevSelMount
        finishInspectMode()
        return true
    }

    internal func OnTreeUpdated(root Node?, effects ReconcileEffects, layoutChanged bool, changed bool) {
        if disposed { return }
        if inspecting && pointerValid { updateHover(root, pointerX, pointerY) }
        if !pending && int32(effects) == 0 && !layoutChanged && !changed { return }
        pending = true
        if snapshotChanged.Count > 0 || debugNodes.Count > 0 { captureCurrent(true) }
    }

    internal func MetadataUpdated() {
        if disposed { return }
        try {
            owner.PostEnvironment(() -> {
                if disposed { return }
                clearOverrides()
                identity.Invalidate()
                snapshot = nil
                pending = true
                owner.RequestDiagnosticsRebuild()
            })
        } catch (_ Exception) { }
    }

    internal func Post(action Action) {
        if disposed { throw ObjectDisposedException("DevToolsSession") }
        owner.PostDiagnostics(action)
    }

    internal func CapturePayload() string -> CapturePayload(captureTracker)

    internal func CapturePayload(tracker DiagnosticCaptureTracker) string {
        requireOpen("DevToolsSession.CapturePayload")
        if tracker.NeedsRequest {
            let st = owner.RequestDiagnosticsCapture()
            if st != WindowReadbackRequestStatus.Accepted && st != WindowReadbackRequestStatus.NotReady
                && st != WindowReadbackRequestStatus.Busy {
                tracker.Reset()
                throw InvalidOperationException("Capture request was not accepted: " + st.ToString())
            }
            tracker.Observe(st)
            if st == WindowReadbackRequestStatus.Accepted {
                FrameRecorder.Current?.Instant(VulkanDiagnosticEventIds.Readback,
                    VulkanDiagnosticCategories.Runtime, FrameTraceContext{ WindowId: windowId },
                    result: int32(st), source: "capture.request.accepted")
            }
            if st == WindowReadbackRequestStatus.NotReady { return "{\"command\":\"capture\",\"pending\":true}" }
        }
        guard let res = owner.PollDiagnosticsCapture() else {
            tracker.Reset()
            return "{\"command\":\"capture\",\"pending\":true}"
        }
        tracker.Reset()
        return DiagnosticJson.Obj([]object?{
            "command", "capture", "pending", false, "format", "rgba8-srgb-premultiplied", "origin", "top-left",
            "width", res.Width, "height", res.Height, "stride", res.RowBytes,
            "layerResolutionShift", res.LayerResolutionShift,
            "degraded", res.LayerResolutionShift > 0, "rgbaBase64", res.Pixels })
    }

    private func resolveTarget(payload JsonElement, fallbackId int64,
        out snap DiagnosticNodeSnapshot?, out resolvedId int64) Node? {
        let hasT = payload.TryGetProperty("target", out var tv)
        let hasN = payload.TryGetProperty("nodeId", out var nv)
        if hasT && hasN { throw ArgumentException("Use target or nodeId, not both.") }
        CaptureSnapshot(true)
        if hasT {
            let handle = DiagnosticJson.ParseTarget(tv)
            snap = identity.FindTargetSnapshot(handle)
            resolvedId = snap?.Id ?? 0
            return identity.FindTarget(handle)
        }
        resolvedId = fallbackId
        if hasN && fallbackId == 0 {
            if !nv.TryGetInt64(out resolvedId) || resolvedId <= 0 {
                throw ArgumentException("nodeId must be a positive integer.")
            }
        }
        snap = identity.Find(resolvedId)
        return identity.FindNode(resolvedId)
    }

    internal func OverridePayload(payload JsonElement) string {
        requireOpen("DevToolsSession.OverridePayload")
        let req = DiagnosticOverrideStore.ParseRequest(payload)
        let spec = DiagnosticOverrideStore.Spec(req.Property)
        guard let node = resolveTarget(payload, req.NodeId, out var _, out var nodeId) else {
            throw KeyNotFoundException("Runtime override target was not found in this window.")
        }
        for entry in DiagnosticOverrideStore.Entries(spec, req.Value) { overrideStore.Set(node, entry) }
        debugNodes[nodeId] = NodeMount(node)
        owner.InvalidateDiagnosticsOverride(node)
        pending = true
        owner.RequestDiagnosticsRebuild()
        return DiagnosticJson.Obj([]object?{
            "command", "override", "nodeId", nodeId, "property", spec.Name, "value", req.Value })
    }

    internal func ResetPayload(payload JsonElement) string {
        requireOpen("DevToolsSession.ResetPayload")
        guard let node = resolveTarget(payload, DiagnosticOverrideStore.NodeId(payload),
            out var _, out var resolvedId) else {
            throw KeyNotFoundException("Runtime override target was not found in this window.")
        }
        let propName = DiagnosticJson.Text(payload, "property").Trim()
        var resetProp string?
        var restored bool
        var fields IReadOnlyList[StyleField]
        if propName == "" {
            fields = overrideFields(node)
            restored = overrideStore.Clear(node)
            debugNodes.Remove(resolvedId)
        } else {
            let spec = DiagnosticOverrideStore.Spec(propName)
            fields = spec.Fields
            resetProp = spec.Name
            restored = overrideStore.ClearFields(node, spec.Fields)
            let state = overrideStore.State(node)
            if state == nil || state.Count == 0 { debugNodes.Remove(resolvedId) }
        }
        if restored {
            owner.CompleteDiagnosticsOverrideReset(node, fields)
            pending = true
            owner.RequestDiagnosticsRebuild()
        }
        return DiagnosticJson.Obj([]object?{
            "command", "reset", "nodeId", resolvedId, "property", resetProp, "restored", restored })
    }

    internal func WindowClosed() { if !disposed { detach(false) } }

    private func detach(requestRebuild bool) {
        resetInjectedInput()
        clearOverrides()
        if requestRebuild { owner.RequestDiagnosticsRebuild() }
        owner.ClearDiagnostics(this)
        pipe?.Dispose()
        pipe = nil
        disposed = true
        DevTools.Unregister(this)
        DiagnosticEndpointDiscovery.Release(endpoint)
        snapshotChanged.Clear()
        hoveredMount = NodeMount(nil)
        selectedMount = NodeMount(nil)
        prevSelMount = NodeMount(nil)
    }

    public func Dispose() {
        if disposed { return }
        owner.RequireElementHandleThread("DevToolsSession.Dispose")
        detach(true)
    }

    private func captureIfNeeded() DiagnosticSnapshot? ->
        disposed ? nil : (!pending && snapshot != nil ? snapshot : captureCurrent(false))

    private func captureCurrent(notify bool) DiagnosticSnapshot? {
        if disposed { return nil }
        let root = owner.Tree
        let next = identity.Capture(root, windowId, hoveredMount.Current, selectedMount.Current,
            owner.CaptureDiagnosticsAccessibility(root))
        snapshot = next
        pending = false
        for id in next.Removed {
            if debugNodes.TryGetValue(id, out var m) {
                overrideStore.Drop(m)
                debugNodes.Remove(id)
            }
        }
        if notify && next.HasChanges { for cb in snapshotChanged.ToArray() { cb(next) } }
        return next
    }

    private func makeOverlay(current DiagnosticSnapshot?) DiagnosticOverlay {
        guard let snap = current else { return emptyOverlay }
        let hBox = if let id = snap.HoveredId { identity.Find(id)?.BorderBox } else { nil }
        let sBox = if let id = snap.SelectedId { identity.Find(id)?.BorderBox } else { nil }
        let det = if let id = snap.SelectedId ?? snap.HoveredId { identity.Find(id) } else { nil }
        let tip = det != nil ? det.Kind + " " + det.Bounds.Width.ToString("0.##", inv)
            + " × " + det.Bounds.Height.ToString("0.##", inv) : ""
        return DiagnosticOverlay(snap.Sequence, hBox, sBox, hoveredMount.Current, selectedMount.Current, tip)
    }

    private func updateHover(root Node?, x float32, y float32) {
        let next = root != nil ? hitTopmost(root, x, y) : nil
        if hoveredMount.Current == next { return }
        hoveredMount = NodeMount(next)
        markFrame()
    }

    private func clearOverrides() {
        let mounts = List[NodeMount](debugNodes.Values)
        debugNodes.Clear()
        for m in mounts {
            if let node = m.Current {
                let fields = overrideFields(node)
                if overrideStore.Clear(node) { owner.CompleteDiagnosticsOverrideReset(node, fields) }
            } else { overrideStore.Drop(m) }
        }
    }

    private func overrideFields(n Node) List[StyleField] {
        let res = List[StyleField]()
        if let s = overrideStore.State(n) { for p in s { res.Add(p.Key) } }
        return res
    }

    internal func InputPayload(payload JsonElement) string {
        owner.RequireElementHandleThread("DevToolsSession.InputPayload")
        if disposed || !owner.isOpen { throw ObjectDisposedException("Goo window") }
        if !inputAllowed {
            throw UnauthorizedAccessException("DevTools input is disabled.")
        }
        if inspecting { throw InvalidOperationException("Exit inspector selection mode before sending input.") }
        if payload.ValueKind != JsonValueKind.Object { throw ArgumentException("Input payload must be an object.") }
        let ev = inputText(payload, "event", true)
        let pos = ev == "pointer.move" || ev == "pointer.down" || ev == "pointer.up" || ev == "click" || ev == "wheel"
        if !pos && (DiagnosticJson.Has(payload, "target") || DiagnosticJson.Has(payload, "nodeId")) {
            throw ArgumentException("target and nodeId apply only to pointer and wheel events.")
        }
        let reqGesture = inputText(payload, "gestureId", false)
        if reqGesture.Length > 128 { throw ArgumentException("gestureId is limited to 128 characters.") }
        if ev != "reset" {
            if owner.IsInputBlocked { throw InvalidOperationException("Window input is blocked by modal child") }
            if owner.NativeInputSuppressed { throw InvalidOperationException("Input suppressed by native modal") }
            if owner.HasChildPopup { throw InvalidOperationException("Window input is blocked by open popup") }
        }
        let gesture = authorizeInputGesture(ev, reqGesture)
        owner.SetDiagnosticsInputActive(ev != "reset")
        try {
            owner.UpdateTree(0.0)
            applyInputEvent(ev, pos, payload)
            owner.UpdateTree(0.0)
            pending = true
            let rev = identity.AdvanceSequence()
            settleInputGesture(gesture)
            return DiagnosticJson.Obj([]object?{
                "command", "input", "applied", true, "sequence", rev, "gestureId", inputGestureId,
                "gestureActive", inputGestureId != nil,
                "leaseMs", inputGestureId != nil ? InputGestureLeaseMs : 0 })
        } catch (err Exception) {
            resetInjectedInput()
            ExceptionDispatchInfo.Capture(err).Throw()
            return ""
        } finally { owner.SetDiagnosticsInputActive(false) }
    }

    private func applyInputEvent(ev string, pos bool, payload JsonElement) {
        let mods = inputModifiers(payload)
        let input = owner.PlatformInputHost
        switch ev {
            case "reset" {
                owner.ResetInputForDiagnostics()
                inputUsed = false
                inputButtons.Clear()
                inputKeys.Clear()
            }
            case "pointer.cancel" {
                input.PointerCancel(InputPointerId, PointerDevice.Mouse)
                inputButtons.Clear()
            }
            case "key.down", "key.up" {
                let name = inputText(payload, "key", true)
                if !Enum.TryParse[Key](name, true, out var key) || key == Key.Unknown
                    || !String.Equals(Enum.GetName(typeof(Key), key), name, StringComparison.OrdinalIgnoreCase) {
                    throw ArgumentException("Unknown key name: " + name)
                }
                inputUsed = true
                if ev == "key.down" {
                    input.KeyPress(key, mods)
                    inputKeys.Add(key)
                } else {
                    input.KeyRelease(key)
                    inputKeys.Remove(key)
                }
            }
            case "text" {
                let value = inputText(payload, "text", false)
                if value.Length > 16384 { throw ArgumentException("Committed text limited to 16384 units.") }
                inputUsed = true
                if !input.CommitText(value) { throw InvalidOperationException("No focused editable text target.") }
            }
            case _ {
                if !pos { throw ArgumentException("Unknown input event: " + ev) }
                applyPointerEvent(ev, payload, mods, input)
            }
        }
    }

    private func applyPointerEvent(ev string, payload JsonElement, mods KeyModifiers, input PlatformInput) {
        let pt = inputPoint(payload)
        let x = pt.X * owner.EffectiveUiScale
        let y = pt.Y * owner.EffectiveUiScale
        let btnName = inputText(payload, "button", false)
        var btn = PointerButton.Primary
        if btnName != "" && (!Enum.TryParse[PointerButton](btnName, true, out btn) || btn == PointerButton.None
            || !String.Equals(Enum.GetName(typeof(PointerButton), btn), btnName, StringComparison.OrdinalIgnoreCase)) {
            throw ArgumentException("Unknown pointer button: " + btnName)
        }
        inputUsed = true
        if ev == "pointer.move" { input.PointerMove(InputPointerId, PointerDevice.Mouse, x, y, mods, 0.0F) }
        else if ev == "wheel" {
            input.PointerWheel(x, y, inputNumber(payload, "deltaX", false),
                inputNumber(payload, "deltaY", false), mods)
        } else {
            if ev != "pointer.up" {
                input.PointerPress(InputPointerId, PointerDevice.Mouse, x, y, btn, mods, 1.0F)
                if ev == "pointer.down" { inputButtons.Add(btn) }
            }
            if ev != "pointer.down" {
                input.PointerRelease(InputPointerId, PointerDevice.Mouse, x, y, btn, mods, 0.0F)
                if ev == "pointer.up" { inputButtons.Remove(btn) }
            }
        }
    }

    private func resetInjectedInput() {
        if inputUsed {
            inputUsed = false
            owner.ResetInputForDiagnostics()
        }
        inputButtons.Clear()
        inputKeys.Clear()
        releaseInputGesture()
    }

    internal func RequireNoInputGesture() {
        owner.RequireElementHandleThread("DevToolsSession.RequireNoInputGesture")
        if inputGestureId != nil {
            throw DiagnosticInputException("gesture-owned", "Another client owns the active input gesture.")
        }
    }

    private func authorizeInputGesture(ev string, requested string) string {
        if let cur = inputGestureId {
            if requested != cur {
                throw DiagnosticInputException("gesture-owned", "Another client owns the active input gesture.")
            }
            return cur
        }
        if requested != "" && retiredGestureIds.Contains(requested) {
            if ev == "reset" || ev == "pointer.cancel" { return "" }
            throw DiagnosticInputException("gesture-expired", "The input gesture lease has ended.")
        }
        if ev == "pointer.down" || ev == "key.down" {
            let created = requested == "" ? Guid.NewGuid().ToString("N") : requested
            inputGestureId = created
            return created
        }
        if requested != "" {
            throw DiagnosticInputException("gesture-expired", "The input gesture lease is not active.")
        }
        return ""
    }

    private func settleInputGesture(gesture string) {
        if gesture == "" { return }
        if inputButtons.Count == 0 && inputKeys.Count == 0 {
            releaseInputGesture()
            return
        }
        inputGestureVersion++
        let ver = inputGestureVersion
        inputGestureTimer?.Dispose()
        inputGestureTimer = Timer(_ -> {
            try { Post(() -> { if inputGestureId == gesture && inputGestureVersion == ver { resetInjectedInput() } }) }
            catch (_ Exception) { }
        }, nil, InputGestureLeaseMs, Timeout.Infinite)
    }

    private func releaseInputGesture() {
        inputGestureTimer?.Dispose()
        inputGestureTimer = nil
        guard let cur = inputGestureId else { return }
        inputGestureId = nil
        if retiredGestureIds.Add(cur) {
            retiredGestureOrder.Enqueue(cur)
            if retiredGestureOrder.Count > 64 { retiredGestureIds.Remove(retiredGestureOrder.Dequeue()) }
        }
    }

    private func inputPoint(payload JsonElement) Point {
        if !DiagnosticJson.Has(payload, "target") && !DiagnosticJson.Has(payload, "nodeId") {
            return Point{ X: inputNumber(payload, "x", true), Y: inputNumber(payload, "y", true) }
        }
        guard let targetNode = resolveTarget(payload, 0, out var bounds, out var _), let b = bounds else {
            throw KeyNotFoundException("The input target no longer exists in this window.")
        }
        if targetNode.Retired || b.BorderBox.Width <= 0 || b.BorderBox.Height <= 0 {
            throw KeyNotFoundException("The input target is no longer mounted and visible.")
        }
        if DiagnosticJson.Has(payload, "x") || DiagnosticJson.Has(payload, "y") {
            throw ArgumentException("Use target/nodeId with optional offsetX/offsetY, or x/y coordinates.")
        }
        let hasOx = DiagnosticJson.Has(payload, "offsetX")
        let hasOy = DiagnosticJson.Has(payload, "offsetY")
        if !hasOx && !hasOy {
            guard let pt = b.ActionPoint else {
                throw notActionable("Target has no verified actionable point: " + b.ActionStatus)
            }
            return Point{ X: pt.X, Y: pt.Y }
        }
        if !b.Visible || b.ActionStatus == "disabled" || b.ActionStatus == "hidden"
            || b.ActionStatus == "modal-blocked" || b.ActionStatus == "window-blocked" {
            throw notActionable("The input target is not actionable: " + b.ActionStatus)
        }
        let px = b.BorderBox.X + (hasOx ? inputNumber(payload, "offsetX", true) : b.BorderBox.Width / 2.0)
        let py = b.BorderBox.Y + (hasOy ? inputNumber(payload, "offsetY", true) : b.BorderBox.Height / 2.0)
        guard let root = owner.Tree else { throw notActionable("The input target tree is unavailable.") }
        guard let hit = hitTopmost(root, float32(px), float32(py)) else {
            throw notActionable("Requested target offset does not hit target through normal routing.")
        }
        if !FocusScopes.Contains(targetNode, hit) || !canReceiveInput(hit)
            || !FocusScopes.Allows(root, hit) {
            throw notActionable("Requested target offset does not hit target through normal routing.")
        }
        return Point{ X: px, Y: py }
    }

    private func notActionable(msg string) DiagnosticInputException ->
        DiagnosticInputException("target-not-actionable", msg)

    private func inputModifiers(payload JsonElement) KeyModifiers {
        if !payload.TryGetProperty("modifiers", out var v) { return KeyModifiers{} }
        if v.ValueKind != JsonValueKind.Object { throw ArgumentException("modifiers must be an object.") }
        return KeyModifiers.FromFlags(inputFlag(v, "alt"), inputFlag(v, "shift"),
            inputFlag(v, "ctrl"), inputFlag(v, "super"))
    }

    private func inputFlag(payload JsonElement, name string) bool {
        if !payload.TryGetProperty(name, out var v) { return false }
        if v.ValueKind != JsonValueKind.True && v.ValueKind != JsonValueKind.False {
            throw ArgumentException(name + " must be boolean.")
        }
        return v.GetBoolean()
    }

    private func inputText(payload JsonElement, name string, required bool) string {
        if !payload.TryGetProperty(name, out var v) {
            if required || name == "text" { throw ArgumentException(name + " is required.") }
            return ""
        }
        if v.ValueKind != JsonValueKind.String { throw ArgumentException(name + " must be text.") }
        let res = v.GetString() ?? ""
        if required && res.Length == 0 { throw ArgumentException(name + " must not be empty.") }
        return res
    }

    private func inputNumber(payload JsonElement, name string, required bool) float64 {
        if !payload.TryGetProperty(name, out var v) {
            if required { throw ArgumentException(name + " is required.") }
            return 0.0
        }
        if v.ValueKind != JsonValueKind.Number || !v.TryGetDouble(out var res)
            || !Double.IsFinite(res) || Math.Abs(res) > 10000000.0 {
            throw ArgumentException(name + " must be a finite number within ±10000000.")
        }
        return res
    }
}

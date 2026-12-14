package Goo

import Goo.Embedding
import System
import System.IO
import System.IO.Pipes
import System.Text.Json
import System.Threading
import Xunit

public class DiagnosticsFixtures {
    @Fact
    public func QueuedPipeConnectionsSurviveClientDisconnectContract() -> UiTestThread.Check(
        check_QueuedPipeConnectionsSurviveClientDisconnectContract
    )

    private func check_QueuedPipeConnectionsSurviveClientDisconnectContract() bool {
        let window = Window{Root: DiagnosticsOverrideCell{}, Size: LayoutSize(200, 100),}
        window.UpdateTree()
        using let session = window.AttachDiagnostics()
        for index in 0 ... 32 {
            using let firstClient = NamedPipeClientStream(
                ".",
                session.Endpoint.PipeName,
                PipeDirection.InOut,
                PipeOptions.Asynchronous
            )
            firstClient.Connect(5000)
            using let client = NamedPipeClientStream(
                ".",
                session.Endpoint.PipeName,
                PipeDirection.InOut,
                PipeOptions.Asynchronous
            )
            client.Connect(5000)
            firstClient.Dispose()
            using let reader = StreamReader(client, leaveOpen: true)
            using let writer = StreamWriter(client, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
            let hello = reader.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(5)).GetAwaiter().GetResult()
            if hello == nil {
                return false
            }
            using let greeting = JsonDocument.Parse(hello)
            if greeting.RootElement.GetProperty("type").GetString() != "hello" {
                return false
            }
            writer.WriteLine(
                "{\"type\":\"request\",\"id\":\"queued\",\"command\":\"snapshot\",\"payload\":{\"full\":true}}"
            )
            let response = reader.ReadLineAsync()
            let deadline = Environment.TickCount64 + 5000
            while !response.IsCompleted && Environment.TickCount64 < deadline {
                window.drainPostedActions()
                Thread.Sleep(1)
            }
            if !response.IsCompleted {
                return false
            }
            guard let line = response.GetAwaiter().GetResult() else {
                return false
            }
            using let document = JsonDocument.Parse(line)
            if !document.RootElement.GetProperty("ok").GetBoolean()
            || document.RootElement.GetProperty("id").GetString() != "queued" {
                return false
            }
        }
        return true
    }

    @Fact
    public func SnapshotWithNonFiniteGeometryUsesValidJsonContract() -> UiTestThread.Check(
        check_SnapshotWithNonFiniteGeometryUsesValidJsonContract
    )

    private func check_SnapshotWithNonFiniteGeometryUsesValidJsonContract() bool {
        let window = Window{Root: DiagnosticsOverrideCell{}, Size: LayoutSize(200, 100),}
        window.UpdateTree()
        guard let root = window.Tree else {
            return false
        }
        root.Rect = Rect{X: Single.NaN, Y: Single.PositiveInfinity, W: Single.NegativeInfinity, H: 100.0F}
        using let session = window.AttachDiagnostics()
        using let client = NamedPipeClientStream(
            ".",
            session.Endpoint.PipeName,
            PipeDirection.InOut,
            PipeOptions.Asynchronous
        )
        client.Connect(5000)
        using let reader = StreamReader(client, leaveOpen: true)
        using let writer = StreamWriter(client, leaveOpen: true){AutoFlush = true, NewLine = "\n"}
        if reader.ReadLine() == nil {
            return false
        }
        writer.WriteLine(
            "{\"type\":\"request\",\"id\":\"geometry\",\"command\":\"snapshot\",\"payload\":{\"full\":false}}"
        )
        let response = reader.ReadLineAsync()
        let deadline = Environment.TickCount64 + 5000
        while !response.IsCompleted && Environment.TickCount64 < deadline {
            window.drainPostedActions()
            Thread.Sleep(1)
        }
        if !response.IsCompleted {
            return false
        }
        guard let line = response.GetAwaiter().GetResult() else {
            return false
        }
        using let document = JsonDocument.Parse(line)
        let message = document.RootElement
        if !message.GetProperty("ok").GetBoolean() || message.GetProperty("id").GetString() != "geometry" {
            return false
        }
        let bounds = message.GetProperty("payload").GetProperty("added")[0].GetProperty("bounds")
        return bounds.GetProperty("x").ValueKind == JsonValueKind.Null
        && bounds.GetProperty("y").ValueKind == JsonValueKind.Null
        && bounds.GetProperty("width").ValueKind == JsonValueKind.Null
        && bounds.GetProperty("height").ValueKind == JsonValueKind.Null
    }

    @Fact
    public func PerPumpWorkCountersContract() -> UiTestThread.Check(check_PerPumpWorkCountersContract)

    private func check_PerPumpWorkCountersContract() bool {
        guard let recorder = FrameRecorder.Start(Guid.NewGuid(), FrameRecorder.DefaultBufferBytes) else {
            throw InvalidOperationException("A profiler trace is already active")
        }
        try {
            let profiler = FrameProfiler()
            profiler.BeginPump()
            let firstPump = profiler.Context.PumpId
            let start = profiler.Start()
            FrameWorkCounters.VirtualMounts += 2L
            FrameWorkCounters.VirtualReuses += 3L
            FrameWorkCounters.VirtualDiscards += 4L
            FrameWorkCounters.ShapeCalls += 5L
            profiler.EndFrame(start, false)
            profiler.BeginPump()
            let secondPump = profiler.Context.PumpId
            profiler.EndFrame(profiler.Start(), false)
            let window = Window{}
            using let session = window.AttachDiagnostics()
            var applied = false
            session.Post(
                () -> {
                    applied = true
                }
            )
            window.drainPostedActions()
            let records = recorder.Read(0L, 4096, out var next, out var more, out var state, out var dropped)
            if more || dropped != 0L {
                return false
            }
            var first = 0
            var second = 0
            var frames = 0
            var diagnostics = false
            for record in records {
                if record.Kind == FrameTraceKind.Duration && record.Source == "cpu.phase"
                && record.EventId == uint64(int32(FrameProfileStage.Diagnostics)) {
                    diagnostics = record.Context.WindowId == window.ProfileWindowId && record.EndTicks >= record.Ticks
                }
                if record.Kind == FrameTraceKind.Duration && record.EventId == uint64(int32(FrameProfileStage.Frame)) {
                    if record.Context.PumpId == firstPump || record.Context.PumpId == secondPump {
                        frames++
                    }
                }
                if record.Kind != FrameTraceKind.Counter || record.Source != "cpu.work" {
                    continue
                }
                if record.Context.WindowId != profiler.WindowId || record.Unit != "count" {
                    return false
                }
                let expected = switch record.Name {
                    case "virtual.rows.mount": 2uL
                    case "virtual.rows.reuse": 3uL
                    case "virtual.rows.discard": 4uL
                    case "text.shape.calls": 5uL
                    case _: throw InvalidOperationException("Unexpected work counter")
                }
                if record.Context.PumpId == firstPump {
                    if record.Value0 != expected {
                        return false
                    }
                    first++
                } else if record.Context.PumpId == secondPump {
                    if record.Value0 != 0uL {
                        return false
                    }
                    second++
                } else {
                    return false
                }
            }
            return first == 4 && second == 4 && frames == 2 && applied && diagnostics
        } finally {
            recorder.Stop(false)
        }
    }

    @Fact
    public func IdleFramesDeferSnapshotsUntilRequestedContract() -> UiTestThread.Check(
        check_IdleFramesDeferSnapshotsUntilRequestedContract
    )

    private func check_IdleFramesDeferSnapshotsUntilRequestedContract() bool {
        let root = DevToolsInputCell{}
        let window = Window{Root: root, Size: LayoutSize(320, 220),}
        window.UpdateTree()
        let session = window.AttachDiagnostics()
        try {
            let first = session.CaptureSnapshot()
            for value in 1 ... 4 {
                root.Clicks = value
                root.RequestRebuild()
                window.UpdateTree()
                if session.Overlay.Sequence != 0 {
                    return false
                }
            }
            let latest = session.CaptureSnapshot()
            if latest.Sequence != first.Sequence + 1 {
                return false
            }
            var updated = false
            for node in latest.Updated {
                if node.Content == "Count 3" {
                    updated = true
                }
            }
            if !updated {
                return false
            }
            var observed int64
            let changed Action[DiagnosticSnapshot] = snapshot -> observed = snapshot.Sequence
            session.SnapshotChanged += changed
            root.Clicks = 4
            root.RequestRebuild()
            window.UpdateTree()
            session.SnapshotChanged -= changed
            return observed == latest.Sequence + 1
        } finally {
            session.Dispose()
        }
    }

    @Fact
    public func SnapshotIdentityAndDeltaContract() -> UiTestThread.Check(check_SnapshotIdentityAndDeltaContract)

    private func check_SnapshotIdentityAndDeltaContract() bool {
        let root = Node()
        root.Kind = NodeKind.Container
        root.Rect = Rect{X: 0.0F, Y: 0.0F, W: 100.0F, H: 60.0F}
        let child = Node()
        child.Kind = NodeKind.Text
        child.Rect = Rect{X: 0.0F, Y: 0.0F, W: 50.0F, H: 20.0F}
        child.Content = "before"
        child.Parent = root
        root.AddChild(child)
        let state = DiagnosticTreeState()
        let first = state.Capture(root, "window-1", nil, nil)
        if !first.IsFull || first.Added.Count != 2 {
            return false
        }
        var childId int64 = 0
        for value in first.Added {
            if value.Content == "before" {
                childId = value.Id
            }
        }
        if childId == 0 {
            return false
        }
        child.Content = "after"
        let second = state.Capture(root, "window-1", nil, nil)
        if second.IsFull || second.Added.Count != 0 || second.Updated.Count != 1 {
            return false
        }
        if second.Updated[0].Id != childId {
            return false
        }
        root.Children.Remove(child)
        child.Parent = nil
        let third = state.Capture(root, "window-1", nil, nil)
        if third.RootId != first.RootId || third.Removed.Count != 1 {
            return false
        }
        if third.Removed[0] != childId {
            return false
        }
        root.AddChild(child)
        child.Parent = root
        child.Content = "again"
        let fourth = state.Capture(root, "window-1", nil, nil)
        let full = state.FullSnapshot(fourth)
        if !full.IsFull || full.Added.Count != 2 || full.Updated.Count != 0 {
            return false
        }
        child.Content = "final"
        let fifth = state.Capture(root, "window-1", nil, nil)
        return !fifth.IsFull && fifth.Added.Count == 0 && fifth.Updated.Count == 1
        && fifth.Updated[0].Content == "final"
    }

    @Fact
    public func ReboundStorageRejectsPreviousDiagnosticTargetsContract() -> UiTestThread.Check(
        check_ReboundStorageRejectsPreviousDiagnosticTargetsContract
    )

    private func check_ReboundStorageRejectsPreviousDiagnosticTargetsContract() bool {
        let reconciler = Reconciler{Res: Resolver{}}
        let node = reconciler.Mount(Button{Width: 50, Height: 40, OnClick: () -> { }})
        Layout().Calculate(node, 100.0F, 100.0F)
        let state = DiagnosticTreeState()
        let first = state.Capture(node, "mount-window", node, node)
        if first.Added.Count != 1 {
            return false
        }
        let previous = first.Added[0]
        let mount = NodeMount(node)
        let hits = DiagnosticHitIndex(node)
        let overlay = DiagnosticOverlay(first.Sequence, nil, nil, node, node, "")
        let overrides = DiagnosticOverrideStore()
        overrides.Set(node, GooTestInternals.readField(node, StyleField.Width))
        if state.FindNode(previous.Id) != node || hits.Hit(10.0F, 10.0F) != node {
            return false
        }
        NodeLifecycle.DisposeTree(node)
        if !node.TryBeginRebind() {
            return false
        }
        if reconciler.Diff(node, Button{Width: 80, Height: 40, OnClick: () -> { }}) != node {
            return false
        }
        Layout().Calculate(node, 100.0F, 100.0F)
        if state.FindNode(previous.Id) != nil || state.FindTarget(previous.Target) != nil
        || state.FindTargetSnapshot(previous.Target) != nil || hits.Hit(10.0F, 10.0F) != nil
        || overlay.HoveredNode != nil || overlay.SelectedNode != nil || overrides.State(node) != nil
        || overrides.Clear(node) || !overrides.Drop(mount) {
            return false
        }
        let second = state.Capture(node, "mount-window", nil, nil)
        if second.Added.Count != 1 || second.Removed.Count != 1 || second.Removed[0] != previous.Id {
            return false
        }
        let current = second.Added[0]
        return current.Id != previous.Id && current.Target != previous.Target
        && state.FindNode(current.Id) == node && state.FindTarget(current.Target) == node
        && DiagnosticHitIndex(node).Hit(10.0F, 10.0F) == node
    }

    @Fact
    public func CaptureRequestRetriesAfterNotReady() -> UiTestThread.Check(check_CaptureRequestRetriesAfterNotReady)

    private func check_CaptureRequestRetriesAfterNotReady() bool {
        let tracker = DiagnosticCaptureTracker()
        if !tracker.NeedsRequest {
            return false
        }
        tracker.Observe(WindowReadbackRequestStatus.NotReady)
        if !tracker.NeedsRequest {
            return false
        }
        tracker.Observe(WindowReadbackRequestStatus.Accepted)
        if tracker.NeedsRequest {
            return false
        }
        tracker.Reset()
        return tracker.NeedsRequest
    }

    @Fact
    public func ResolvedSemanticsAndEditorPrivacyContract() -> UiTestThread.Check(
        check_ResolvedSemanticsAndEditorPrivacyContract
    )

    private func check_ResolvedSemanticsAndEditorPrivacyContract() bool {
        let secret = "synthetic-password-secret"
        let document = TextDocument(String('x', 20012))
        using let controller = TextEditorController(document)
        controller.Selection = TextSelection{
            Anchor: TextPosition{Offset: 3, Affinity: TextAffinity.Upstream},
            Active: TextPosition{Offset: 9, Affinity: TextAffinity.Downstream},
        }
        let window = Window{Root: DiagnosticsSemanticsCell(secret, controller), Size: LayoutSize(420, 260),}
        window.UpdateTree()
        let session = window.AttachDiagnostics()
        try {
            let snapshot = session.CaptureSnapshot(true)
            var entry DiagnosticNodeSnapshot?
            var password DiagnosticNodeSnapshot?
            var button DiagnosticNodeSnapshot?
            var editor DiagnosticNodeSnapshot?
            for node in snapshot.Added {
                if node.Key == "entry" {
                    entry = node
                }
                if node.Key == "password" {
                    password = node
                }
                if node.Key == "button" {
                    button = node
                }
                if node.Key == "editor" {
                    editor = node
                }
            }
            guard let normal = entry, let secureNode = password, let action = button, let textEditor = editor else {
                return false
            }
            return window.AccessibilityAdapter == nil
            && normal.AccessibilityRole == "TextInput" && normal.Text == "agent value"
            && normal.AccessibilityValue == "agent value" && normal.AccessibilityId != nil
            && action.AccessibilityRole == "Button" && action.AccessibilityName == "Save"
            && secureNode.AccessibilityValue != secret && secureNode.Text != secret
            && secureNode.Content != secret && secureNode.AccessibilityName != secret
            && secureNode.AccessibilityDescription != secret
            && textEditor.AccessibilityRole == "TextEditor" && textEditor.Text.Length == 16384
            && textEditor.TextLength == 20012 && textEditor.TextTruncated
            && textEditor.SelectionStart == 3 && textEditor.SelectionLength == 6
            && textEditor.Caret == 9
        } finally {
            session.Dispose()
        }
    }

    @Fact
    public func InspectClickAndEscapeContract() -> UiTestThread.Check(check_InspectClickAndEscapeContract)

    private func check_InspectClickAndEscapeContract() bool {
        let window = Window{Root: DiagnosticsInteractionCell{}, Size: LayoutSize(200, 100),}
        window.UpdateTree()
        let session = window.AttachDiagnostics()
        try {
            guard let tree = window.Tree else {
                return false
            }
            let snapshot = session.CaptureSnapshot(true)
            var target = ""
            var targetId int64 = 0
            for node in snapshot.Added {
                if node.Key == "target" {
                    target = node.Target
                    targetId = node.Id
                }
            }
            if target == "" || !session.SelectTarget(target) || session.SelectedNodeId != targetId {
                return false
            }
            session.EnterInspectMode()
            if !session.PointerEvent(tree, PointerEventKind.Press, 20.0F, 20.0F, PointerButton.Primary) {
                return false
            }
            if !session.PointerEvent(tree, PointerEventKind.Release, 20.0F, 20.0F, PointerButton.Primary) {
                return false
            }
            if session.IsInspecting || session.SelectedNodeId == nil {
                return false
            }
            let selectedBeforePick = session.SelectedNodeId
            session.EnterInspectMode()
            guard let currentTree = window.Tree else {
                return false
            }
            if !session.PointerEvent(currentTree, PointerEventKind.Press, 500.0F, 500.0F, PointerButton.Primary) {
                return false
            }
            return if !session.KeyEvent(Key.Escape) {
                false
            } else {
                !session.IsInspecting && session.SelectedNodeId == selectedBeforePick
            }
        } finally {
            session.Dispose()
        }
    }

    @Fact
    public func RuntimeOverrideInheritanceAndResetContract() -> UiTestThread.Check(
        check_RuntimeOverrideInheritanceAndResetContract
    )

    private func check_RuntimeOverrideInheritanceAndResetContract() bool {
        let originalColor = Color.Rgb(210, 48, 42)
        let overrideColor = Color.Rgb(25, 210, 120)
        let window = Window{Root: DiagnosticsOverrideCell{}, Size: LayoutSize(200, 100),}
        window.UpdateTree()
        let session = window.AttachDiagnostics()
        try {
            let snapshot = session.CaptureSnapshot()
            guard let nodeId = snapshot.RootId else {
                return false
            }
            var target = ""
            for node in snapshot.Added {
                if node.Id == nodeId {
                    target = node.Target
                }
            }
            if target == "" {
                return false
            }
            using let invalidDocument = JsonDocument.Parse(
                "{\"target\":\"" + target
                + "\",\"nodeId\":0,\"value\":\"Color = #19D278\"}"
            )
            var rejectedBoth bool = false
            try {
                session.OverridePayload(invalidDocument.RootElement)
            } catch (_ ArgumentException) {
                rejectedBoth = true
            }
            if !rejectedBoth {
                return false
            }
            using let colorDocument = JsonDocument.Parse(
                "{\"target\":\"" + target + "\""
                + ",\"value\":\"Color = #19D278\"}"
            )
            session.OverridePayload(colorDocument.RootElement)
            using let sizeDocument = JsonDocument.Parse(
                "{\"nodeId\":" + nodeId.ToString()
                + ",\"value\":\"FontSize = 22px\"}"
            )
            session.OverridePayload(sizeDocument.RootElement)
            using let widthDocument = JsonDocument.Parse(
                "{\"nodeId\":" + nodeId.ToString()
                + ",\"property\":\"Width\",\"value\":\"100\\t\"}"
            )
            let response = session.OverridePayload(widthDocument.RootElement)
            using let parsedResponse = JsonDocument.Parse(response)
            if parsedResponse.RootElement.GetProperty("value").GetString() != "100\t" {
                return false
            }
            window.UpdateTree()
            guard let overridden = window.Tree else {
                return false
            }
            if overridden.Color != overrideColor || overridden.FontSize.Value != 22.0F
            || overridden.Width.Value != 100.0F
            || overridden.Children.Count != 1 || overridden.Children[0].Color != overrideColor
            || overridden.Children[0].FontSize.Value != 22.0F {
                return false
            }
            using let resetDocument = JsonDocument.Parse("{\"nodeId\":" + nodeId.ToString() + "}")
            session.ResetPayload(resetDocument.RootElement)
            window.UpdateTree()
            guard let restored = window.Tree else {
                return false
            }
            return restored.Color == originalColor && restored.FontSize.Value == 14.0F
            && restored.Width.Value == 200.0F
            && restored.Children.Count == 1 && restored.Children[0].Color == originalColor
            && restored.Children[0].FontSize.Value == 14.0F
        } finally {
            session.Dispose()
        }
    }

    @Fact
    public func AutomaticAttachOnOpenIsIdempotentAndCloses() -> UiTestThread.Check(
        check_AutomaticAttachOnOpenIsIdempotentAndCloses
    )

    private func check_AutomaticAttachOnOpenIsIdempotentAndCloses() bool {
        let previousEnabled = Environment.GetEnvironmentVariable("GOO_DEVTOOLS")
        let previousDirectory = Environment.GetEnvironmentVariable("GOO_DEVTOOLS_DIR")
        let directory = Path.Combine(Path.GetTempPath(), "goo-devtools-auto-" + Guid.NewGuid().ToString("N"))
        let window = Window{Root: DiagnosticsInteractionCell{}, Size: LayoutSize(200, 100),}
        try {
            Directory.CreateDirectory(directory)
            Environment.SetEnvironmentVariable("GOO_DEVTOOLS", "1")
            Environment.SetEnvironmentVariable("GOO_DEVTOOLS_DIR", directory)
            window.Open()
            guard let automatic = window.DiagnosticsSession else {
                return false
            }
            DevTools.Attach(window)
            if window.DiagnosticsSession != automatic {
                return false
            }
            window.Close()
            return window.DiagnosticsSession == nil && !automatic.IsAttached
        } finally {
            if window.IsOpen {
                window.Close()
            }
            Environment.SetEnvironmentVariable("GOO_DEVTOOLS", previousEnabled)
            Environment.SetEnvironmentVariable("GOO_DEVTOOLS_DIR", previousDirectory)
            if Directory.Exists(directory) {
                Directory.Delete(directory, true)
            }
        }
    }

    @Fact
    public func StartupGraphicsReportContract() -> UiTestThread.Check(check_StartupGraphicsReportContract)

    private func check_StartupGraphicsReportContract() bool {
        let dir = Path.Combine(Path.GetTempPath(), "goo-startup-report-" + Guid.NewGuid().ToString("N"))
        Directory.CreateDirectory(dir)
        let reportPath = Path.Combine(dir, "startup.txt")
        let prevEnabled = VulkanDiagnostics.StartupReportEnabled
        let prevPath = VulkanDiagnostics.StartupReportPath
        let originalDebug = Environment.GetEnvironmentVariable("VK_LOADER_DEBUG")
        try {
            VulkanDiagnostics.ConfigureStartupReport(nil)
            if VulkanDiagnostics.StartupReportEnabled {
                return false
            }

            VulkanDiagnostics.ConfigureStartupReport(reportPath)
            if !VulkanDiagnostics.StartupReportEnabled || !VulkanStartupReport.Begin() {
                return false
            }
            let active = VulkanStartupReport.Current!!
            active.Fallback(InvalidOperationException("primary-failed"))
            active.Device(VulkanSharedDeviceFacts{DeviceName: "MockCpu"})
            active.Exception(InvalidOperationException("test-error"))
            VulkanStartupReport.Finish()
            if VulkanStartupReport.Current != nil {
                return false
            }
            if originalDebug != Environment.GetEnvironmentVariable("VK_LOADER_DEBUG") {
                return false
            }
            if !File.Exists(reportPath) || FileInfo(reportPath).Length > 65536L {
                return false
            }
            let content = File.ReadAllText(reportPath)
            for field in[]string{
                "UTC:",
                "Application version:",
                "Executable:",
                "OS:",
                "Architecture:",
                "Platform and adapters:",
                "VulkanDrivers.Direct=",
                "VulkanDrivers.Exclusive=",
                "Attempt: initial",
                "Attempt: software fallback",
                "Selected device:",
                "Outcome:",
                "Exception:",
            } {
                if !content.Contains(field, StringComparison.Ordinal) {
                    return false
                }
            }
            return VulkanStartupReport.FailureMessage("failed").Contains(
                "Startup graphics report:",
                StringComparison.Ordinal
            )
        } finally {
            if VulkanStartupReport.Current != nil {
                VulkanStartupReport.Finish()
            }
            VulkanDiagnostics.ConfigureStartupReport(prevEnabled ? prevPath : nil)
            if Directory.Exists(dir) {
                Directory.Delete(dir, true)
            }
        }
    }

    @Fact
    public func ProfilerPauseAndAllocationSamplesContract() -> UiTestThread.Check(
        check_ProfilerPauseAndAllocationSamplesContract
    )

    private func check_ProfilerPauseAndAllocationSamplesContract() bool {
        guard let recorder = FrameRecorder.Start(Guid.NewGuid(), FrameRecorder.DefaultBufferBytes) else {
            throw InvalidOperationException("A profiler trace is already active")
        }
        try {
            recorder.CaptureAllocations(10)
            let profiler = FrameProfiler()
            profiler.BeginPump()
            let start = profiler.Start()
            for _ in 0 ... 4000 {
                let allocation = [16384]uint8
                GC.KeepAlive(allocation)
            }
            GC.Collect(2, GCCollectionMode.Forced, true, true)
            profiler.EndFrame(start, false)
            let waitDeadline = Environment.TickCount64 + 5000L
            while !recorder.HasAllocationSamples("System.Byte[]") && Environment.TickCount64 < waitDeadline {
                for _ in 0 ... 256 {
                    let allocation = [16384]uint8
                    GC.KeepAlive(allocation)
                }
                Thread.Sleep(10)
            }
            recorder.Stop(false)
            if !SpinWait.SpinUntil(
                () -> {
                    recorder.Read(0L, 1, out var next1, out var more1, out var state, out var dropped1)
                    return state == "Complete"
                },
                5000
            ) {
                return false
            }
            let records = recorder.Read(0L, 32768, out var next2, out var more2, out var state2, out var dropped2)
            var samples uint64 = 0uL
            var byteSamples uint64 = 0uL
            var maxPause int64 = 0L
            for record in records {
                if record.Name == "allocation.samples" && record.Source == "GCAllocationTick_V4 aggregate samples" {
                    samples = record.Value0 ?? 0uL
                }
                if record.Source == "GCAllocationTick_V4 samples" && record.Name == "System.Byte[]" {
                    byteSamples += record.Value0 ?? 0uL
                }
                if record.Kind == FrameTraceKind.Duration && record.EventId == 0uL {
                    let pause = record.GcPauseTicks ?? 0L
                    if pause > maxPause {
                        maxPause = pause
                    }
                }
            }
            return samples > 0uL && byteSamples > 0uL && maxPause > 0L
        } finally {
            recorder.Stop(true)
        }
    }
}

internal class DiagnosticsInteractionCell : Cell {
    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        Container{
            Key: "target",
            Width: 100.0,
            Height: 100.0,
            BackgroundColor: Color.Rgb(51, 102, 204),
            HitTestSelf: true,
        }
    }
}

internal class DiagnosticsOverrideCell : Cell {
    protected override func Build() Blob -> Container(){
        .Width: 200.0,
        .Height: 100.0,
        .Color: Color.Rgb(210, 48, 42),
        .FontSize: 14.0,
        Text{Content: "inherited"},
    }
}

internal class DiagnosticsSemanticsCell(secret string, controller TextEditorController) : Cell {
    protected override func Build() Blob -> Container(){
        .Width: 420,
        .Height: 260,
        TextEntry{Key: "entry", Width: 180, Height: 32, Value: "agent value"},
        TextEntry{
            Key: "password",
            Width: 180,
            Height: 32,
            Value: secret,
            Password: true,
            Accessibility: Accessibility{Value: secret, Name: "Password"}
        },
        Button(){.Key: "button", .Width: 100, .Height: 32, Text{Content: "Save"}},
        TextEditor{Controller: controller, Key: "editor", Width: 300, Height: 100},
    }
}

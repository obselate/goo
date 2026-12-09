package Goo

import System
import System.Collections.Generic
import System.Text.Json
import Xunit

internal class DevToolsInputCell : Cell {
    internal var Clicks int32
    internal var Value string = ""
    internal var Show bool = true
    internal var Moves int32
    internal var Cancels int32
    internal var Backspace Action?

    internal func Hide() {
        Show = false
        Rebuild()
    }

    protected override func Build() Blob {
        let action Blob = if Show {
            Button(){
                .Key: "action",
                .Width: 100,
                .Height: 40,
                .OnClick: () -> {
                    Clicks++
                    Rebuild()
                },
                Text{Content: "Count " + Clicks.ToString()}
            }
        } else {
            Container{Key: "placeholder"}
        }
        return Container(){
            .Width: 320,
            .Height: 220,
            action,
            TextEntry{
                Key: "entry",
                OnKeyDown: (e KeyEvent) -> {
                    if e.Is(Key.Backspace, KeyModifiers.None, true) {
                        Backspace?.Invoke()
                        return true
                    }
                    return false
                },
                Width: 200,
                Height: 40,
                Value: Value,
                OnChange: (value string) -> {
                    Value = value
                    Rebuild()
                }
            },
            Container{
                Key: "drag",
                Width: 100,
                Height: 40,
                OnPointerDown: (event PointerEvent) -> {
                    event.Capture()
                },
                OnPointerMove: (event PointerEvent) -> {
                    if event.Buttons != PointerButtons.None {
                        Moves++
                    }
                },
                OnPointerCancel: (event PointerEvent) -> {
                    Cancels++
                }
            }
        }
    }
}

public class DevToolsInputFixtures {
    private func send(session DevToolsSession, json string) string {
        using let document = JsonDocument.Parse(json)
        return session.InputPayload(document.RootElement)
    }

    private func find(session DevToolsSession, key string) int64 {
        let snapshot = session.CaptureSnapshot()
        for node in snapshot.Added {
            if node.Key == key {
                return node.Id
            }
        }
        for node in snapshot.Updated {
            if node.Key == key {
                return node.Id
            }
        }
        return 0
    }

    private func findTarget(session DevToolsSession, key string) string {
        let snapshot = session.CaptureSnapshot(true)
        for node in snapshot.Added {
            if node.Key == key {
                return node.Target
            }
        }
        return ""
    }

    @Fact
    public func OpaqueTargetsRejectOtherWindowsAndRemounts() -> UiTestThread.Check(
        check_OpaqueTargetsRejectOtherWindowsAndRemounts
    )

    private func check_OpaqueTargetsRejectOtherWindowsAndRemounts() bool {
        let firstRoot = DevToolsInputCell{}
        let secondRoot = DevToolsInputCell{}
        let firstWindow = Window{Root: firstRoot, Size: LayoutSize(320, 220),}
        let secondWindow = Window{Root: secondRoot, Size: LayoutSize(320, 220),}
        firstWindow.Open()
        secondWindow.Open()
        let first = firstWindow.AttachDiagnostics(true)
        let second = secondWindow.AttachDiagnostics(true)
        try {
            firstWindow.UpdateTree()
            secondWindow.UpdateTree()
            let firstTarget = findTarget(first, "action")
            let secondTarget = findTarget(second, "action")
            if firstTarget == "" || secondTarget == "" || firstTarget == secondTarget {
                return false
            }
            var wrongWindow = false
            try {
                send(second, "{\"event\":\"click\",\"target\":\"" + firstTarget + "\"}")
            } catch (_ KeyNotFoundException) {
                wrongWindow = true
            }
            if !wrongWindow || secondRoot.Clicks != 0 {
                return false
            }
            send(first, "{\"event\":\"click\",\"target\":\"" + firstTarget + "\"}")
            if firstRoot.Clicks != 1 {
                return false
            }
            firstRoot.Show = false
            firstRoot.RequestRebuild()
            var stale = false
            try {
                send(first, "{\"event\":\"click\",\"target\":\"" + firstTarget + "\"}")
            } catch (_ KeyNotFoundException) {
                stale = true
            }
            return stale && firstRoot.Clicks == 1
        } finally {
            first.Dispose()
            second.Dispose()
            firstWindow.Close()
            secondWindow.Close()
        }
    }

    @Fact
    public func OptInRoutingSettlementAndStaleTargets() -> UiTestThread.Check(
        check_OptInRoutingSettlementAndStaleTargets
    )

    private func check_OptInRoutingSettlementAndStaleTargets() bool {
        let root = DevToolsInputCell{}
        let window = Window{Root: root, Size: LayoutSize(320, 220)}
        root.Backspace = () -> {
            window.Focus.Execute(TextCommand{Kind: TextCommandKind.DeleteBackward})
        }
        window.Open()
        let session = window.AttachDiagnostics()
        try {
            window.UpdateTree()
            var disabled = false
            try {
                send(session, "{\"event\":\"click\",\"x\":10,\"y\":10}")
            } catch (_ UnauthorizedAccessException) {
                disabled = true
            }
            if !disabled || root.Clicks != 0 || session.AllowsInput {
                return false
            }
            window.AttachDiagnostics(true)
            let action = find(session, "action")
            let entry = find(session, "entry")
            if action == 0 || entry == 0 {
                return false
            }
            let before = session.CaptureSnapshot().Sequence
            using let response = JsonDocument.Parse(
                send(session, "{\"event\":\"click\",\"nodeId\":" + action.ToString() + "}")
            )
            let acknowledged = response.RootElement.GetProperty("sequence").GetInt64()
            if acknowledged <= before {
                return false
            }
            let settled = session.CaptureSnapshot()
            if settled.Sequence <= acknowledged {
                return false
            }
            var updated = false
            for node in settled.Updated {
                if node.Content == "Count 1" {
                    updated = true
                }
            }
            if !updated {
                return false
            }
            if root.Clicks != 1 {
                return false
            }
            guard let tree = window.Tree else {
                return false
            }
            if tree.Children[0].Children[0].Content != "Count 1" {
                return false
            }
            send(session, "{\"event\":\"click\",\"nodeId\":" + entry.ToString() + "}")
            send(session, "{\"event\":\"text\",\"text\":\"hello\"}")
            if root.Value != "hello" {
                return false
            }
            send(session, "{\"event\":\"key.down\",\"gestureId\":\"key-gesture\",\"key\":\"Backspace\"}")
            send(session, "{\"event\":\"key.up\",\"gestureId\":\"key-gesture\",\"key\":\"Backspace\"}")
            if root.Value != "hell" {
                return false
            }
            root.Backspace = () -> {
                root.Hide()
            }
            send(session, "{\"event\":\"key.down\",\"gestureId\":\"remove-gesture\",\"key\":\"Backspace\"}")
            send(session, "{\"event\":\"key.up\",\"gestureId\":\"remove-gesture\",\"key\":\"Backspace\"}")
            var stale = false
            try {
                send(session, "{\"event\":\"click\",\"nodeId\":" + action.ToString() + "}")
            } catch (_ KeyNotFoundException) {
                stale = true
            }
            return stale && root.Clicks == 1
        } finally {
            session.Dispose()
            window.Close()
        }
    }

    @Fact
    public func CaptureCancelAndValidation() -> UiTestThread.Check(check_CaptureCancelAndValidation)

    private func check_CaptureCancelAndValidation() bool {
        let root = DevToolsInputCell{}
        let window = Window{Root: root, Size: LayoutSize(320, 220),}
        window.Open()
        let session = window.AttachDiagnostics(true)
        try {
            window.UpdateTree()
            let action = find(session, "action")
            let drag = find(session, "drag")
            let gesture = "test-gesture"
            send(
                session,
                "{\"event\":\"pointer.down\",\"gestureId\":\"" + gesture
                + "\",\"nodeId\":" + action.ToString() + "}"
            )
            let pressed = session.CaptureSnapshot(true)
            var pressedState = false
            for node in pressed.Added {
                if node.Id == action {
                    pressedState = node.Pressed
                }
            }
            if !pressedState {
                return false
            }
            send(session, "{\"event\":\"pointer.cancel\",\"gestureId\":\"" + gesture + "\"}")
            let cancelled = session.CaptureSnapshot(true)
            for node in cancelled.Added {
                if node.Id == action && node.Pressed {
                    return false
                }
            }
            let dragGesture = "drag-gesture"
            send(
                session,
                "{\"event\":\"pointer.down\",\"gestureId\":\"" + dragGesture
                + "\",\"nodeId\":" + drag.ToString() + "}"
            )
            var rejectedOwner = false
            try {
                send(session, "{\"event\":\"pointer.move\",\"gestureId\":\"other\",\"x\":300,\"y\":200}")
            } catch (error DiagnosticInputException) {
                rejectedOwner = error.Code == "gesture-owned"
            }
            if !rejectedOwner || root.Moves != 0 {
                return false
            }
            send(
                session,
                "{\"event\":\"pointer.move\",\"gestureId\":\"" + dragGesture
                + "\",\"x\":300,\"y\":200}"
            )
            if root.Moves != 1 {
                return false
            }
            send(session, "{\"event\":\"pointer.cancel\",\"gestureId\":\"" + dragGesture + "\"}")
            if root.Cancels != 1 || root.Clicks != 0 {
                return false
            }
            var rejected int32
            for json in[]string{
                "{\"event\":\"click\",\"x\":1}",
                "{\"event\":\"key.down\",\"key\":\"999\"}",
                "{\"event\":\"wheel\",\"x\":1,\"y\":1,\"deltaY\":1e100}",
                "{\"event\":\"text\",\"text\":\"ignored\",\"target\":\"foreign\"}"
            } {
                try {
                    send(session, json)
                } catch (_ ArgumentException) {
                    rejected++
                }
            }
            return rejected == 4
        } finally {
            session.Dispose()
            window.Close()
        }
    }

    @Fact
    public func ResetAfterInvalidKeyKeepsInputAvailable() -> UiTestThread.Check(
        check_ResetAfterInvalidKeyKeepsInputAvailable
    )

    private func check_ResetAfterInvalidKeyKeepsInputAvailable() bool {
        let root = DevToolsInputCell{}
        var keyPresses int32
        root.Backspace = () -> {
            keyPresses++
        }
        let window = Window{Root: root, Size: LayoutSize(320, 220),}
        window.Open()
        let session = window.AttachDiagnostics(true)
        try {
            window.UpdateTree()
            let action = find(session, "action")
            let entry = find(session, "entry")
            if action == 0 || entry == 0 {
                return false
            }
            send(session, "{\"event\":\"click\",\"nodeId\":" + action.ToString() + "}")
            if root.Clicks != 1 {
                return false
            }
            var invalid = false
            try {
                send(session, "{\"event\":\"key.down\",\"gestureId\":\"bad-key\",\"key\":\",\"}")
            } catch (_ ArgumentException) {
                invalid = true
            }
            var expired = false
            try {
                send(session, "{\"event\":\"key.up\",\"gestureId\":\"bad-key\",\"key\":\"Comma\"}")
            } catch (error DiagnosticInputException) {
                expired = error.Code == "gesture-expired"
            }
            if !invalid || !expired {
                return false
            }
            send(session, "{\"event\":\"reset\",\"gestureId\":\"bad-key\"}")
            send(session, "{\"event\":\"click\",\"nodeId\":" + action.ToString() + "}")
            if root.Clicks != 2 {
                return false
            }
            send(session, "{\"event\":\"click\",\"nodeId\":" + entry.ToString() + "}")
            send(session, "{\"event\":\"key.down\",\"gestureId\":\"next-key\",\"key\":\"Backspace\"}")
            send(session, "{\"event\":\"key.up\",\"gestureId\":\"next-key\",\"key\":\"Backspace\"}")
            return keyPresses == 1
        } finally {
            session.Dispose()
            window.Close()
        }
    }

    @Fact
    public func InactiveWindowDiagnosticsInputAppliesAndModalBlockedFails() -> UiTestThread.Check(
        check_InactiveWindowDiagnosticsInputAppliesAndModalBlockedFails
    )

    private func check_InactiveWindowDiagnosticsInputAppliesAndModalBlockedFails() bool {
        let root = DevToolsInputCell{}
        let window = Window{Root: root, Size: LayoutSize(320, 220)}
        root.Backspace = () -> {
            window.Focus.Execute(TextCommand{Kind: TextCommandKind.DeleteBackward})
        }
        window.Open()
        let session = window.AttachDiagnostics(true)
        try {
            window.UpdateTree()
            let action = findTarget(session, "action")
            let entry = findTarget(session, "entry")
            if action == "" || entry == "" {
                return false
            }
            window.handleFocusChanged(false)
            if window.IsFocused {
                return false
            }
            using let clickResponse = JsonDocument.Parse(
                send(session, "{\"event\":\"click\",\"target\":\"" + action + "\"}")
            )
            if !clickResponse.RootElement.GetProperty("applied").GetBoolean() || root.Clicks != 1 || window.IsFocused {
                return false
            }
            send(session, "{\"event\":\"click\",\"target\":\"" + entry + "\"}")
            send(session, "{\"event\":\"text\",\"text\":\"abc\"}")
            send(session, "{\"event\":\"key.down\",\"gestureId\":\"inactive-key\",\"key\":\"Backspace\"}")
            send(session, "{\"event\":\"key.up\",\"gestureId\":\"inactive-key\",\"key\":\"Backspace\"}")
            return root.Value == "ab" && !window.IsFocused
        } finally {
            session.Dispose()
            window.Close()
        }
    }

    @Fact
    public func QueuedTimeoutCannotExecuteLater() -> UiTestThread.Check(check_QueuedTimeoutCannotExecuteLater)

    private func check_QueuedTimeoutCannotExecuteLater() bool {
        let cancelled = DiagnosticPipeCompletion()
        cancelled.CancelQueued()
        let rejected = !cancelled.Begin()
        cancelled.Release()
        cancelled.Release()
        let started = DiagnosticPipeCompletion()
        let accepted = started.Begin()
        started.CancelQueued()
        started.Done.Set()
        let retained = started.Done.Wait(0)
        started.Release()
        started.Release()
        return rejected && accepted && retained
    }
}

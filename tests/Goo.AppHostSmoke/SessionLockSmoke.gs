package GooAppHostSmoke

import Goo
import System
import System.Collections.Generic
import System.Diagnostics
import System.IO
import System.Linq

internal shared class SessionLockSmoke {
    internal func Run(mode string, root string) {
        if mode == "session-lock-absent" {
            try {
                using let session = SessionLock()
                throw InvalidOperationException("The lock manager was unexpectedly available")
            } catch (error NotSupportedException) {
                if !error.Message.Contains("ext_session_lock_manager_v1") { rethrow }
            }
            return
        }

        if mode == "session-lock-occluded-layer" {
            let layer = Window{
                LayerShell: LayerWindowOptions{
                    Anchors: LayerWindowAnchor.Top | LayerWindowAnchor.Left,
                    Layer: WindowLayer.Top,
                    Width: 200,
                    Height: 120,
                },
                Background: Color.Rgb(255, 0, 0),
                Root: EmptyCell(),
            }.Open()
            try {
                var presented = false
                layer.PresentationAccepted += _ -> { presented = true }
                let deadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 10L
                while !presented && Stopwatch.GetTimestamp() < deadline {
                    layer.Pump(0.0)
                }
                if !presented { throw InvalidOperationException("Layer window did not present before lock") }
                using let session = SessionLock()
                let windows = List[Window]()
                session.Locked += () -> {
                    let started = Stopwatch.GetTimestamp()
                    if layer.Hide() != WindowOperationResult.Accepted {
                        throw InvalidOperationException("Occluded layer Hide was rejected")
                    }
                    let elapsedMs = Stopwatch.GetElapsedTime(started).TotalMilliseconds
                    if elapsedMs >= 100.0 {
                        throw InvalidOperationException("Occluded layer Hide blocked for ${elapsedMs} ms")
                    }
                    File.WriteAllText(Path.Combine(root, "occluded-hide"), "ok")
                    if windows.Count > 0 { windows[0].RequestClose() }
                }
                session.Run(_ -> {
                    let window = Window{Size: LayoutSize(320, 200), Background: Color.Black, Root: EmptyCell()}
                    windows.Add(window)
                    return window
                })
                if !File.Exists(Path.Combine(root, "occluded-hide")) {
                    throw InvalidOperationException("Occluded layer hide check did not run")
                }
            } finally {
                layer.RequestClose()
                let closeDeadline = Stopwatch.GetTimestamp() + Stopwatch.Frequency * 5L
                while layer.IsOpen && Stopwatch.GetTimestamp() < closeDeadline {
                    layer.Pump(0.0)
                }
            }
            return
        }

        if mode == "session-lock-reentrant" {
            let window = Window{Size: LayoutSize(320, 200), Root: EmptyCell()}
            window.Open()
            window.After(0.0, () -> {
                using let session = SessionLock()
                try {
                    session.Run(_ -> throw InvalidOperationException("The lock window factory was called"))
                    throw InvalidOperationException("The running scheduler accepted a nested session lock")
                } catch (error InvalidOperationException) {
                    if error.Message != "Window scheduler is already running" { rethrow }
                } finally { window.RequestClose() }
            })
            Application.Run(window)
            return
        }

        using let session = SessionLock()
        let windows = Dictionary[int32, Window]()
        var locked int32
        var finished int32
        var unlockRequested bool
        var keyboardChanges int32
        session.Finished += () -> { finished++ }
        session.KeyboardLayoutChanged += () -> {
            if let name = session.KeyboardLayoutName {
                keyboardChanges++
                File.WriteAllText(Path.Combine(root, "layout-" + keyboardChanges.ToString()), name)
            }
        }
        session.Locked += () -> {
            locked++
            if mode == "session-lock-denied" {
                throw InvalidOperationException("The competing lock was unexpectedly accepted")
            }
            let initial = windows.Values.First()
            initial.Every(16.0, () -> {
                for entry in windows {
                    if !entry.Value.IsOpen {
                        File.WriteAllText(Path.Combine(root, "removed-" + entry.Key.ToString()), "closed")
                    }
                }
                if mode == "session-lock-close" && File.Exists(Path.Combine(root, "close")) {
                    initial.RequestClose()
                }
                if mode == "session-lock-unlock" && !unlockRequested && File.Exists(Path.Combine(root, "unlock")) {
                    unlockRequested = true
                    ReportUnlock(session, root)
                }
            })
            File.WriteAllText(Path.Combine(root, "locked"), "locked")
        }

        try {
            session.Run(_ -> {
                let index = windows.Count + 1
                let window = Window{Size: LayoutSize(320, 200), Background: Color.Black, Root: EmptyCell(), VSync: index == 3}
                windows.Add(index, window)
                window.PresentationAccepted += _ -> {
                    if index == 3 { window.Background = Color.White }
                    let pixelWidth = int32(Math.Round(float64(window.NativeWidth) * window.PixelScale))
                    let pixelHeight = int32(Math.Round(float64(window.NativeHeight) * window.PixelScale))
                    File.WriteAllText(Path.Combine(root, "output-" + index.ToString()),
                        "${window.NativeWidth}x${window.NativeHeight}@${pixelWidth}x${pixelHeight}")
                }
                return window
            })
        } catch (error InvalidOperationException) {
            if mode == "session-lock-denied" && finished == 1 && locked == 0 &&
                error.Message.Contains("rejected the session lock") { return }
            rethrow
        }
        if locked != 1 || finished != 0 || (mode == "session-lock-unlock" && !File.Exists(Path.Combine(root, "unlocked"))) {
            throw InvalidOperationException("Session lock events or unlock completion did not match the request")
        }
    }

    private async func ReportUnlock(session SessionLock, root string) void {
        await session.UnlockAsync()
        File.WriteAllText(Path.Combine(root, "unlocked"), "unlocked")
    }
}

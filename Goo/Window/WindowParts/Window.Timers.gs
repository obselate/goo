package Goo

import System
import System.Collections.Generic
import System.Diagnostics

/// A cancellable callback scheduled on a Window's UI thread.
public class WindowTimer : IDisposable {
    private let owner Window?
    private let callback Action
    private let periodTicks float64
    internal var DueTicks float64
    private var active bool
    private var cellOwner Cell?

    internal init(window Window?, action Action, delayMs float64, intervalMs float64, scheduled bool = true) {
        owner = window
        callback = action
        periodTicks = intervalMs * float64(Stopwatch.Frequency) / 1000.0
        DueTicks = float64(Stopwatch.GetTimestamp())
        + delayMs * float64(Stopwatch.Frequency) / 1000.0
        active = scheduled
    }

    shared {
        internal func Inactive() WindowTimer -> WindowTimer(nil, () -> {}, 0.0, 0.0, false)
    }

    internal func SetCellOwner(cell Cell) {
        cellOwner = cell
        cell.OwnTimer(this)
    }

    /// Reports whether the callback remains scheduled.
    public prop IsActive bool {
        get -> active
    }

    /// Cancels the callback. Call this on the Window's UI thread.
    public func Dispose() {
        if !active {
            return
        }
        owner?.RemoveTimer(this)
        Cancel()
    }

    internal func Cancel() {
        active = false
        cellOwner?.ReleaseTimer(this)
        cellOwner = nil
    }

    internal func Fire(nowTicks float64) {
        if !active {
            return
        }
        let cell = cellOwner
        if periodTicks <= 0.0 {
            Cancel()
        } else {
            let elapsed = Math.Max(0.0, nowTicks - DueTicks)
            DueTicks = DueTicks + (Math.Floor(elapsed / periodTicks) + 1.0) * periodTicks
        }
        if let owner = cell { owner.RunOwnedAction(callback) } else { callback() }
    }
}

/// Hosts a Goo tree in a native window.
public partial class Window {
    private let timers List[WindowTimer] = List[WindowTimer]()
    private let timerBatch List[WindowTimer] = List[WindowTimer]()
    private var pendingCellMounts Queue[Cell]?

    internal func QueueCellMount(cell Cell) {
        pendingCellMounts ??= Queue[Cell]()
        pendingCellMounts!!.Enqueue(cell)
    }

    private func completeCellMounts() {
        guard let pending = pendingCellMounts else { return }
        let count = pending.Count
        for _ in 0 ... count {
            if !pending.TryDequeue(out var cell) { return }
            cell.CompleteMount()
        }
    }

    /// Runs an action once on the UI thread after a delay. Call on the UI thread while the window is open.
    /// Does not rebuild a Cell. Closing the window cancels pending timers.
    /// @param delay finite, nonnegative delay
    /// @param action callback to run once
    /// @returns a timer to cancel on the UI thread, or an inactive timer when the window rejects work
    /// @exception InvalidOperationException when called off the UI thread or before opening the window
    /// @exception ArgumentNullException when action is nil and the window accepts work
    /// @exception ArgumentOutOfRangeException when delay is negative and the window accepts work
    public func After(delay TimeSpan, action Action) WindowTimer {
        if !acceptingPosts { return WindowTimer.Inactive() }
        let ms = delay.TotalMilliseconds
        validateTimer(action, ms, false)
        return addTimer(action, ms, 0.0)
    }

    /// Runs an action repeatedly on the UI thread. Call on the UI thread while the window is open.
    /// Skips missed ticks. Does not rebuild a Cell. Closing the window cancels pending timers.
    /// @param interval finite, positive interval
    /// @param action callback to run at each interval
    /// @returns a timer to cancel on the UI thread, or an inactive timer when the window rejects work
    /// @exception InvalidOperationException when called off the UI thread or before opening the window
    /// @exception ArgumentNullException when action is nil and the window accepts work
    /// @exception ArgumentOutOfRangeException when interval is nonpositive and the window accepts work
    public func Every(interval TimeSpan, action Action) WindowTimer {
        if !acceptingPosts { return WindowTimer.Inactive() }
        let ms = interval.TotalMilliseconds
        validateTimer(action, ms, true)
        return addTimer(action, ms, ms)
    }


    internal func AddCellTimer(cell Cell, milliseconds float64, action Action, repeating bool) WindowTimer {
        validateTimer(action, milliseconds, repeating)
        let timer = addTimer(action, milliseconds, repeating ? milliseconds : 0.0)
        if timer.IsActive { timer.SetCellOwner(cell) }
        return timer
    }
    private func validateTimer(action Action, milliseconds float64, repeating bool) {
        if !acceptingPosts { return }
        requireUiThread("Window timer")
        if !IsOpen {
            throw InvalidOperationException("Window timers require an open window")
        }
        if action == nil {
            throw ArgumentNullException("action")
        }
        if !Double.IsFinite(milliseconds) || milliseconds < 0.0 || (repeating && milliseconds == 0.0) {
            throw ArgumentOutOfRangeException(repeating ? "interval" : "delay")
        }
    }

    private func addTimer(callback Action, delayMs float64, intervalMs float64) WindowTimer {
        if !acceptingPosts { return WindowTimer.Inactive() }
        let timer = WindowTimer(this, callback, delayMs, intervalMs)
        timers.Add(timer)
        host?.Wake()
        return timer
    }

    internal func RemoveTimer(timer WindowTimer) {
        requireUiThread("WindowTimer.Dispose")
        timers.Remove(timer)
    }

    private func drainTimers(nowTicks float64) {
        timerBatch.Clear()
        for i in 0 ... timers.Count {
            let timer = timers[i]
            if timer.IsActive && timer.DueTicks <= nowTicks {
                timerBatch.Add(timer)
            }
        }
        try {
            var i int32
            while i < timerBatch.Count && IsOpen {
                timerBatch[i].Fire(nowTicks)
                i++
            }
        } finally {
            timerBatch.Clear()
            var i = timers.Count - 1
            while i >= 0 {
                if !timers[i].IsActive {
                    timers.RemoveAt(i)
                }
                i--
            }
        }
    }

    private func nextTimerDeadlineSeconds() float64 {
        let now = float64(Stopwatch.GetTimestamp())
        var deadline = Double.PositiveInfinity
        for i in 0 ... timers.Count {
            let timer = timers[i]
            if timer.IsActive {
                let candidate = (timer.DueTicks - now) / float64(Stopwatch.Frequency)
                if candidate < deadline {
                    deadline = candidate
                }
            }
        }
        return deadline
    }

    private func clearTimers() {
        pendingCellMounts?.Clear()
        for i in 0 ... timers.Count {
            timers[i].Cancel()
        }
        timers.Clear()
        timerBatch.Clear()
    }
}

package Goo

import System
import Xunit

public class MotionFixtures {
    internal let pump MotionPump

    init() {
        pump = MotionPump()
    }

    private func withCell(body Func[MotionFixtureCell, bool]) bool {
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        try {
            return body(cell)
        } finally {
            cell.DisposeMounted()
        }
    }

    @Fact
    public func TweenInterpolatesExtremeFiniteEndpoints() {
        let tween = Motion.Tween(TimeSpan.FromMilliseconds(1000.0))
        for from in[]float64{Double.MaxValue, -Double.MaxValue} {
            let simulation = tween(from, -from, 0.0)
            Assert.Equal(from, simulation.Position(TimeSpan.Zero))
            Assert.InRange(simulation.Position(TimeSpan.FromSeconds(0.25)) / from, 0.4999999999999999, 0.5000000000000001)
            Assert.Equal(0.0, simulation.Position(TimeSpan.FromSeconds(0.5)))
            Assert.InRange(simulation.Position(TimeSpan.FromSeconds(0.75)) / from, -0.5000000000000001, -0.4999999999999999)
            Assert.Equal(-from, simulation.Position(TimeSpan.FromSeconds(1.0)))
        }
    }

    @Fact
    public func LayoutTransitionTimeScaleContract() -> UiTestThread.Check(check_LayoutTransitionTimeScaleContract)

    private func check_LayoutTransitionTimeScaleContract() bool {
        let original = Motion.TimeScale
        let state = LayoutTransitionState(Node{})
        let resolve = (x float32) -> {
            state.Resolve(x, 0.0F, x, 0.0F, 0.0F, 0.0F, LayoutTransitionPhase.StandaloneSizes)
            return state.Resolve(x, 0.0F, x, 0.0F, 0.0F, 0.0F, LayoutTransitionPhase.StandalonePositions).X
        }
        try {
            state.Configure(LayoutTransition{Duration: TimeSpan.FromMilliseconds(1000.0), Easing: Easing.Linear}, pump, nil)
            resolve(0.0F)
            Motion.TimeScale = 0.5
            resolve(100.0F)
            pump.Sweep(0.25)
            if resolve(100.0F) != 12.5F {
                return false
            }
            Motion.TimeScale = 2.0
            if resolve(100.0F) != 50.0F {
                return false
            }
            Motion.TimeScale = 0.0
            pump.Sweep(0.0)
            if pump.Active || resolve(100.0F) != 100.0F {
                return false
            }
            Motion.TimeScale = -1.0
            if resolve(200.0F) != 200.0F || pump.Active {
                return false
            }
            var velocity = -1.0
            state.Configure(
                LayoutTransition{
                    SimulationFactory: (from float64, to float64, speed float64) -> {
                        velocity = speed
                        return clockEchoSim()
                    },
                },
                pump,
                nil
            )
            Motion.TimeScale = 0.5
            resolve(300.0F)
            pump.Sweep(0.25)
            resolve(400.0F)
            if velocity != 0.125 {
                return false
            }
            Motion.TimeScale = -1.0
            pump.Sweep(0.0)
            return !pump.Active && resolve(400.0F) == 400.0F
        } finally {
            state.Dispose()
            Motion.TimeScale = original
        }
    }

    @Fact
    public func TweenFactoryContract() -> UiTestThread.Check(check_TweenFactoryContract)

    private func check_TweenFactoryContract() bool {
        let tween = Motion.Tween(duration: TimeSpan.FromMilliseconds(2000.0), easing: Easing.EaseInOut)
        let simulation = tween(2.0, 10.0, 99.0)
        let instantTween = Motion.Tween(TimeSpan.Zero)
        let instant = instantTween(2.0, 10.0, 99.0)
        return Math.Abs(simulation.Position(TimeSpan.FromSeconds(0.5)) - 3.0) < 1e-9
        && Math.Abs(simulation.Velocity(TimeSpan.FromSeconds(0.5)) - 4.0) < 1e-9
        && Math.Abs(simulation.Position(TimeSpan.FromSeconds(1.5)) - 9.0) < 1e-9
        && Math.Abs(simulation.Velocity(TimeSpan.FromSeconds(1.5)) - 4.0) < 1e-9
        && !simulation.Done(TimeSpan.FromSeconds(1.999))
        && simulation.Done(TimeSpan.FromSeconds(2.0))
        && simulation.Position(TimeSpan.FromSeconds(2.0)) == 10.0
        && simulation.Velocity(TimeSpan.FromSeconds(2.0)) == 0.0
        && instant.Done(TimeSpan.Zero)
        && instant.Position(TimeSpan.Zero) == 10.0
        && instant.Velocity(TimeSpan.Zero) == 0.0
    }

    @Fact
    public func PlayRestartsAndRoutesSpecificationsContract() -> UiTestThread.Check(
        check_PlayRestartsAndRoutesSpecificationsContract
    )

    private func check_PlayRestartsAndRoutesSpecificationsContract() bool {
        return withCell(
            (cell MotionFixtureCell) -> {
                var changes = 0
                let scalar = cell.Animate(
                    0.0,
                    (value float64) -> {
                        changes++
                    }
                )
                let point = cell.Animate(Point{})
                scalar.Play(2.0, 10.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
                point.Play(Point{X: 2.0, Y: 4.0}, Point{X: 10.0, Y: 12.0}, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)), Motion.Tween(TimeSpan.FromMilliseconds(2000.0)))
                if changes != 0 || scalar.Value != 2.0 || scalar.Target != 10.0 || !scalar.IsRunning {
                    return false
                }
                pump.Sweep(0.5)
                if scalar.Value != 6.0 || point.Value.X != 6.0 || point.Value.Y != 6.0 {
                    return false
                }
                scalar.Pause()
                cell.ClearDirty()
                scalar.Play(4.0, 8.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
                if changes != 1 || cell.HasDirtyFor(LayoutCause.None) || scalar.Value != 4.0 || scalar.IsPaused {
                    return false
                }
                pump.Sweep(1.0)
                return scalar.Value == 8.0 && !scalar.IsRunning && changes == 2
                && point.Value.X == 10.0 && point.Value.Y == 10.0
            }
        )
    }

    @Fact
    public func DelayHoldsAndOffsetsSimulationContract() -> UiTestThread.Check(
        check_DelayHoldsAndOffsetsSimulationContract
    )

    private func check_DelayHoldsAndOffsetsSimulationContract() bool {
        let spec = Motion.Delay(TimeSpan.FromMilliseconds(500.0), Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
        let simulation = spec(2.0, 10.0, 99.0)
        let zero = Motion.Delay(TimeSpan.Zero, Motion.Tween(TimeSpan.Zero))
        let instant = Motion.Delay(TimeSpan.FromMilliseconds(500.0), Motion.Tween(TimeSpan.Zero))
        let immediate = zero(2.0, 10.0, 0.0)
        let delayed = instant(2.0, 10.0, 0.0)
        return simulation.Position(TimeSpan.FromSeconds(0.25)) == 2.0 && simulation.Velocity(TimeSpan.FromSeconds(0.25)) == 0.0
        && !simulation.Done(TimeSpan.FromSeconds(0.25)) && simulation.Position(TimeSpan.FromSeconds(0.5)) == 2.0
        && simulation.Velocity(TimeSpan.FromSeconds(0.5)) == 8.0 && !simulation.Done(TimeSpan.FromSeconds(0.5))
        && simulation.Position(TimeSpan.FromSeconds(1.0)) == 6.0 && simulation.Velocity(TimeSpan.FromSeconds(1.0)) == 8.0
        && !simulation.Done(TimeSpan.FromSeconds(1.499)) && simulation.Done(TimeSpan.FromSeconds(1.5))
        && simulation.Position(TimeSpan.FromSeconds(1.5)) == 10.0 && simulation.Velocity(TimeSpan.FromSeconds(1.5)) == 0.0
        && immediate.Done(TimeSpan.Zero) && immediate.Position(TimeSpan.Zero) == 10.0
        && !delayed.Done(TimeSpan.FromSeconds(0.499)) && delayed.Done(TimeSpan.FromSeconds(0.5)) && delayed.Position(TimeSpan.FromSeconds(0.5)) == 10.0
        &&
            throws(
            () -> {
                let ignored = Motion.Delay(TimeSpan.FromMilliseconds(-1.0), Motion.Tween(TimeSpan.FromMilliseconds(1.0)))
            }
        )
        &&
            throws(
            () -> {
                let ignored = Motion.Delay(TimeSpan.MinValue, Motion.Tween(TimeSpan.FromMilliseconds(1.0)))
            }
        )
    }

    @Fact
    public func DelayedAnimationCompletesAndSkipsDisabledMotionContract() -> UiTestThread.Check(
        check_DelayedAnimationCompletesAndSkipsDisabledMotionContract
    )

    private func check_DelayedAnimationCompletesAndSkipsDisabledMotionContract() bool {
        let originalScale = Motion.TimeScale
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        var changes = 0
        var finished = 0
        var reduced = 0
        var disabled = 0
        let anim = cell.Animate(
            0.0,
            (value float64) -> {
                changes++
            }
        )
        anim.Completed += reason -> {
            if reason == MotionCompletionReason.Finished {
                finished++
            }
            if reason == MotionCompletionReason.ReducedMotion {
                reduced++
            }
            if reason == MotionCompletionReason.Disabled {
                disabled++
            }
        }
        try {
            Motion.TimeScale = 2.0
            anim.Play(2.0, 10.0, Motion.Delay(TimeSpan.FromMilliseconds(500.0), Motion.Tween(TimeSpan.FromMilliseconds(1000.0))))
            pump.Sweep(0.125)
            if anim.Value != 2.0 || changes != 0 || !anim.IsRunning {
                return false
            }
            pump.Sweep(0.375)
            if anim.Value != 6.0 || changes != 1 {
                return false
            }
            pump.Sweep(0.25)
            if anim.Value != 10.0 || finished != 1 || anim.IsRunning {
                return false
            }
            anim.Play(0.0, 1.0, Motion.Delay(TimeSpan.FromMilliseconds(10000.0), Motion.Tween(TimeSpan.FromMilliseconds(1000.0))))
            pump.ReducedMotion = true
            pump.Sweep(0.0)
            if anim.Value != 1.0 || reduced != 1 || anim.IsRunning {
                return false
            }
            pump.ReducedMotion = false
            for scale in[]float64{0.0, -1.0} {
                Motion.TimeScale = scale
                anim.Play(0.0, 1.0, Motion.Delay(TimeSpan.FromMilliseconds(10000.0), Motion.Tween(TimeSpan.FromMilliseconds(1000.0))))
                pump.Sweep(0.0)
                if anim.Value != 1.0 || anim.IsRunning {
                    return false
                }
            }
            return disabled == 2 && !pump.Active
        } finally {
            Motion.TimeScale = originalScale
            cell.DisposeMounted()
        }
    }

    @Fact
    public func PauseResumeSeekContract() -> UiTestThread.Check(check_PauseResumeSeekContract)

    private func check_PauseResumeSeekContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            var changes = 0
            var completions = 0
            let anim = cell.Animate(
                0.0,
                (value float64) -> {
                    changes++
                }
            )
            let other = cell.Animate(0.0)
            anim.Completed += (reason MotionCompletionReason) -> {
                if reason == MotionCompletionReason.Finished {
                    completions++
                }
            }
            anim.To(8.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            other.To(8.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            pump.Sweep(0.25)
            anim.Pause()
            anim.Pause()
            pump.Sweep(0.25)
            pump.Sweep(0.25)
            if !anim.IsPaused || !anim.IsRunning || anim.Value != 2.0
            || other.Value != 6.0 || changes != 1 || completions != 0 {
                return false
            }
            anim.Resume()
            anim.Resume()
            pump.Sweep(0.25)
            if anim.IsPaused || anim.Value != 4.0 || other.Value != 8.0 {
                return false
            }
            anim.Seek(TimeSpan.FromMilliseconds(250.0))
            if anim.Value != 2.0 {
                return false
            }
            pump.Sweep(0.25)
            if anim.Value != 4.0 {
                return false
            }
            anim.Pause()
            anim.Seek(TimeSpan.FromMilliseconds(750.0))
            pump.Sweep(1.0)
            if anim.Value != 6.0 || !anim.IsPaused || completions != 0 {
                return false
            }
            anim.Seek(TimeSpan.FromMilliseconds(2000.0))
            if anim.Value != 8.0 || completions != 0 {
                return false
            }
            pump.Sweep(0.0)
            pump.Sweep(1.0)
            return completions == 1 && !anim.IsRunning && !anim.IsPaused && !pump.Active
        }
    )

    @Fact
    public func PausedSimulationAndForcedCompletionContract() -> UiTestThread.Check(
        check_PausedSimulationAndForcedCompletionContract
    )

    private func check_PausedSimulationAndForcedCompletionContract() bool {
        let originalScale = Motion.TimeScale
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        let anim = cell.Animate(0.0)
        var reduced = 0
        var disabled = 0
        anim.Completed += (reason MotionCompletionReason) -> {
            if reason == MotionCompletionReason.ReducedMotion {
                reduced++
            }
            if reason == MotionCompletionReason.Disabled {
                disabled++
            }
        }
        try {
            anim.To(8.0, (from float64, to float64, velocity float64) -> clockEchoSim())
            pump.Sweep(0.25)
            anim.Pause()
            try {
                anim.Seek(TimeSpan.FromMilliseconds(500.0))
                return false
            } catch (error InvalidOperationException) {
                if !error.Message.Contains("Motion.Tween") {
                    return false
                }
            }
            pump.Sweep(0.5)
            if anim.Value != 0.25 || !anim.IsPaused {
                return false
            }
            anim.Resume()
            pump.Sweep(0.25)
            if anim.Value != 0.5 {
                return false
            }
            anim.To(8.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            anim.Pause()
            pump.ReducedMotion = true
            pump.Sweep(0.0)
            if reduced != 1 || anim.Value != 8.0 || anim.IsRunning || anim.IsPaused {
                return false
            }
            pump.ReducedMotion = false
            anim.To(16.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            anim.Pause()
            Motion.TimeScale = 0.0
            pump.Sweep(0.0)
            return disabled == 1 && anim.Value == 16.0 && !anim.IsRunning && !anim.IsPaused && !pump.Active
        } finally {
            Motion.TimeScale = originalScale
            cell.DisposeMounted()
        }
    }

    @Fact
    public func CallbackAnimationContract() -> UiTestThread.Check(check_CallbackAnimationContract)

    private func check_CallbackAnimationContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            var calls = 0
            var latest = -1.0
            let anim = cell.Animate(
                0.0,
                (value float64) -> {
                    calls++
                    latest = value
                }
            )
            anim.Set(2.0)
            if calls != 1 || latest != 2.0 || cell.HasDirtyFor(LayoutCause.None) {
                return false
            }
            anim.To(10.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0), Easing.EaseIn))
            pump.Sweep(0.5)
            if calls != 2 || latest != 4.0 || cell.HasDirtyFor(LayoutCause.None) {
                return false
            }
            pump.Sweep(0.5)
            if calls != 3 || latest != 10.0 || anim.IsRunning || cell.HasDirtyFor(LayoutCause.None) {
                return false
            }
            cell.DisposeMounted()
            anim.To(20.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            pump.Sweep(1.0)
            return calls == 3
        }
    )

    @Fact
    public func RunningUnchangedTicksDoNotNotifyContract() -> UiTestThread.Check(
        check_RunningUnchangedTicksDoNotNotifyContract
    )

    private func check_RunningUnchangedTicksDoNotNotifyContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            var calls = 0
            let anim = cell.Animate(
                0.0,
                (value float64) -> {
                    calls++
                }
            )
            anim.To(10.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            pump.Sweep(0.0)
            if calls != 0 || !anim.IsRunning {
                return false
            }
            pump.Sweep(0.25)
            if calls != 1 {
                return false
            }
            pump.Sweep(0.0)
            pump.Sweep(0.0)
            if calls != 1 {
                return false
            }
            pump.Sweep(0.75)
            return calls == 2 && !anim.IsRunning && anim.Value == 10.0
        }
    )

    @Fact
    public func CompletionChainsAfterCompactionContract() -> UiTestThread.Check(
        check_CompletionChainsAfterCompactionContract
    )

    private func check_CompletionChainsAfterCompactionContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            var changes = 0
            let anim = cell.Animate(
                0.0,
                (value float64) -> {
                    changes++
                }
            )
            var completions = 0
            var reasonsCorrect = true
            var rejectedReentry = false
            anim.Completed += (reason MotionCompletionReason) -> {
                completions++
                reasonsCorrect = reasonsCorrect && reason == MotionCompletionReason.Finished
                if completions == 1 {
                    try {
                        pump.Sweep(0.0)
                    } catch (error InvalidOperationException) {
                        rejectedReentry = true
                    }
                    anim.To(20.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
                }
            }
            anim.To(10.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            pump.Sweep(1.0)
            if completions != 1 || !reasonsCorrect || !rejectedReentry
            || !anim.IsRunning || anim.Value != 10.0 || !pump.Active {
                return false
            }
            pump.Sweep(1.0)
            pump.Sweep(1.0)
            return completions == 2 && reasonsCorrect && changes == 2
            && !anim.IsRunning && !pump.Active && anim.Value == 20.0
        }
    )

    @Fact
    public func CompletionReasonsAndCancellationContract() -> UiTestThread.Check(
        check_CompletionReasonsAndCancellationContract
    )

    private func check_CompletionReasonsAndCancellationContract() bool {
        let originalScale = Motion.TimeScale
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        let anim = cell.Animate(0.0)
        var finished = 0
        var disabled = 0
        var reduced = 0
        anim.Completed += (reason MotionCompletionReason) -> {
            if reason == MotionCompletionReason.Finished {
                finished++
            }
            if reason == MotionCompletionReason.Disabled {
                disabled++
            }
            if reason == MotionCompletionReason.ReducedMotion {
                reduced++
            }
        }
        try {
            Motion.TimeScale = 1.0
            anim.To(1.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            anim.To(2.0, Motion.Tween(TimeSpan.Zero))
            pump.Sweep(0.0)
            if finished != 1 {
                return false
            }
            anim.To(3.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            anim.Set(4.0)
            anim.To(5.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            anim.Snap(6.0)
            pump.Sweep(1.0)
            if finished != 1 || disabled != 0 || reduced != 0 {
                return false
            }
            Motion.TimeScale = 0.0
            anim.To(7.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            pump.Sweep(0.0)
            if disabled != 1 {
                return false
            }
            Motion.TimeScale = 1.0
            pump.ReducedMotion = true
            anim.To(8.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            pump.Sweep(0.0)
            if reduced != 1 {
                return false
            }
            anim.To(9.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            cell.DisposeMounted()
            pump.Sweep(1.0)
            return anim.IsDisposed && !anim.IsRunning
            && finished == 1 && disabled == 1 && reduced == 1
        } finally {
            Motion.TimeScale = originalScale
            cell.DisposeMounted()
        }
    }

    @Fact
    public func UnboundZeroDurationCompletionWaitsForPumpContract() -> UiTestThread.Check(
        check_UnboundZeroDurationCompletionWaitsForPumpContract
    )

    private func check_UnboundZeroDurationCompletionWaitsForPumpContract() bool {
        let cell = MotionFixtureCell{}
        let anim = cell.Animate(0.0)
        var completions = 0
        anim.Completed += (reason MotionCompletionReason) -> {
            completions++
        }
        try {
            anim.To(1.0, Motion.Tween(TimeSpan.Zero))
            if completions != 0 || !anim.IsRunning {
                return false
            }
            cell.BindPump(pump)
            pump.Sweep(0.0)
            return completions == 1 && !anim.IsRunning && anim.Value == 1.0
        } finally {
            cell.DisposeMounted()
        }
    }

    @Fact
    public func CompletionFailureDrainsBatchAndAllowsReuseContract() -> UiTestThread.Check(
        check_CompletionFailureDrainsBatchAndAllowsReuseContract
    )

    private func check_CompletionFailureDrainsBatchAndAllowsReuseContract() bool {
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        secondCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        var delivered = 0
        let fail Action[MotionCompletionReason] = (reason MotionCompletionReason) -> {
            throw InvalidOperationException("completion failed")
        }
        first.Completed += fail
        second.Completed += (reason MotionCompletionReason) -> {
            delivered++
        }
        try {
            first.To(1.0, Motion.Tween(TimeSpan.Zero))
            second.To(1.0, Motion.Tween(TimeSpan.Zero))
            let failed = throws(() -> pump.Sweep(0.0))
            if !failed || delivered != 1 || pump.Active {
                return false
            }
            first.Completed -= fail
            first.To(2.0, Motion.Tween(TimeSpan.Zero))
            pump.Sweep(0.0)
            return delivered == 1 && !first.IsRunning && !pump.Active
        } finally {
            firstCell.DisposeMounted()
            secondCell.DisposeMounted()
        }
    }

    @Fact
    public func CompletionRetargetCancelsQueuedSignalContract() -> UiTestThread.Check(
        check_CompletionRetargetCancelsQueuedSignalContract
    )

    private func check_CompletionRetargetCancelsQueuedSignalContract() bool {
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        secondCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        var delivered = 0
        first.Completed += (reason MotionCompletionReason) -> {
            second.To(2.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
        }
        second.Completed += (reason MotionCompletionReason) -> {
            delivered++
        }
        try {
            first.To(1.0, Motion.Tween(TimeSpan.Zero))
            second.To(1.0, Motion.Tween(TimeSpan.Zero))
            pump.Sweep(0.0)
            if delivered != 0 || !second.IsRunning || !pump.Active {
                return false
            }
            pump.Sweep(1.0)
            return delivered == 1 && !second.IsRunning && !pump.Active && second.Value == 2.0
        } finally {
            firstCell.DisposeMounted()
            secondCell.DisposeMounted()
        }
    }

    @Fact
    public func TerminalChangeFailureStillCompletesContract() -> UiTestThread.Check(
        check_TerminalChangeFailureStillCompletesContract
    )

    private func check_TerminalChangeFailureStillCompletesContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(
                0.0,
                (value float64) -> {
                    throw InvalidOperationException("terminal change failed")
                }
            )
            var completed = 0
            anim.Completed += (reason MotionCompletionReason) -> {
                completed++
            }
            anim.To(1.0, Motion.Tween(TimeSpan.Zero))
            let failed = throws(() -> pump.Sweep(0.0))
            pump.Sweep(0.0)
            return failed && completed == 1 && !anim.IsRunning && !pump.Active
        }
    )

    @Fact
    public func CompletionTeardownCancelsRemainingBatchContract() -> UiTestThread.Check(
        check_CompletionTeardownCancelsRemainingBatchContract
    )

    private func check_CompletionTeardownCancelsRemainingBatchContract() bool {
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        secondCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        var delivered = 0
        first.Completed += (reason MotionCompletionReason) -> {
            pump.Clear()
        }
        second.Completed += (reason MotionCompletionReason) -> {
            delivered++
        }
        try {
            first.To(1.0, Motion.Tween(TimeSpan.Zero))
            second.To(1.0, Motion.Tween(TimeSpan.Zero))
            pump.Sweep(0.0)
            pump.Sweep(0.0)
            return delivered == 0 && !pump.Active
        } finally {
            firstCell.DisposeMounted()
            secondCell.DisposeMounted()
        }
    }

    @Fact
    public func CompletionCanCloseOwningWindowContract() -> UiTestThread.Check(
        check_CompletionCanCloseOwningWindowContract
    )

    private func check_CompletionCanCloseOwningWindowContract() bool {
        let cell = MotionFixtureCell{}
        let window = Window{Size: LayoutSize(100, 100), Root: cell}
        let anim = cell.Animate(0.0)
        var completed = 0
        anim.Completed += (reason MotionCompletionReason) -> {
            completed++
            window.Close()
        }
        try {
            window.UpdateTree()
            anim.To(1.0, Motion.Tween(TimeSpan.Zero))
            window.UpdateTree(0.0)
            return completed == 1 && window.Tree == nil && anim.IsDisposed && !anim.IsRunning
        } finally {
            window.Close()
        }
    }

    @Fact
    public func RetargetPreservesVelocityContract() -> UiTestThread.Check(check_RetargetPreservesVelocityContract)

    private func check_RetargetPreservesVelocityContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            anim.To(10.0, clockEchoSpec)
            pump.Sweep(3.0)
            var captured = -1.0
            let captureSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                captured = velocity
                return clockEchoSim()
            }
            anim.To(20.0, captureSpec)
            return anim.IsRunning && captured == 3.0
        }
    )

    @Fact
    public func RetargetAcrossDifferentSpanPreservesRealVelocityContract() -> UiTestThread.Check(
        check_RetargetAcrossDifferentSpanPreservesRealVelocityContract
    )

    private func check_RetargetAcrossDifferentSpanPreservesRealVelocityContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            let startSpec(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> LinearTimed(1.0, from, to)
            anim.To(100.0, startSpec)
            pump.Sweep(0.5)
            let valueBefore = anim.Value
            var captured = -1.0
            let captureSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                captured = velocity
                return LinearTimed(1.0, from, to)
            }
            anim.To(valueBefore + 1.0, captureSpec)
            return Math.Abs(captured - 100.0) < 1e-9
        }
    )

    @Fact
    public func LandsAtSimResultNotTargetContract() -> UiTestThread.Check(check_LandsAtSimResultNotTargetContract)

    private func check_LandsAtSimResultNotTargetContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            anim.To(100.0, restsShortOfTargetSpec)
            pump.Sweep(0.001)
            return !anim.IsRunning && anim.Value == 3.0
        }
    )

    @Fact
    public func ExplicitVelocitySeedsFreshSimContract() -> UiTestThread.Check(
        check_ExplicitVelocitySeedsFreshSimContract
    )

    private func check_ExplicitVelocitySeedsFreshSimContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(5.0)
            var captured = -1.0
            anim.To(
                5.0,
                MotionVelocity.Uniform(42.0),
                (from float64, to float64, velocity float64) -> {
                    captured = velocity
                    return clockEchoSim()
                }
            )
            return captured == 42.0 && anim.IsRunning
        }
    )

    @Fact
    public func FinishLandsExactlyOnTargetContract() -> UiTestThread.Check(check_FinishLandsExactlyOnTargetContract)

    private func check_FinishLandsExactlyOnTargetContract() bool {
        let cell = CountingMotionFixtureCell{}
        let anim = cell.anim
        let window = Window{Size: LayoutSize(100, 100), Root: cell}
        try {
            window.UpdateTree()
            anim.To(100.0)
            window.UpdateTree(0.1)
            if !anim.IsRunning || cell.Builds != 2 {
                return false
            }
            window.UpdateTree(0.08)
            if anim.IsRunning || anim.Value != 100.0 || cell.Builds != 3 {
                return false
            }
            window.UpdateTree(0.1)
            return cell.Builds == 3
        } finally {
            cell.DisposeMounted()
        }
    }

    @Fact
    public func DisposedCellDeregistersContract() -> UiTestThread.Check(check_DisposedCellDeregistersContract)

    private func check_DisposedCellDeregistersContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            anim.To(1.0, clockEchoSpec)
            if !anim.IsRunning {
                return false
            }
            cell.DisposeMounted()
            if anim.IsRunning {
                return false
            }
            anim.To(5.0, clockEchoSpec)
            return !anim.IsRunning
        }
    )

    @Fact
    public func TimeScaleZeroCompletesInstantlyContract() -> UiTestThread.Check(
        check_TimeScaleZeroCompletesInstantlyContract
    )

    private func check_TimeScaleZeroCompletesInstantlyContract() bool {
        let originalScale = Motion.TimeScale
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        let anim = cell.Animate(0.0)
        try {
            Motion.TimeScale = 1.0
            anim.To(50.0, clockEchoSpec)
            pump.Sweep(0.01)
            if !anim.IsRunning {
                return false
            }
            Motion.TimeScale = 0.0
            pump.Sweep(0.01)
            return !anim.IsRunning && anim.Value == 50.0
        } finally {
            Motion.TimeScale = originalScale
            cell.DisposeMounted()
        }
    }

    @Fact
    public func PointRetargetCarriesIndependentVelocityContract() -> UiTestThread.Check(
        check_PointRetargetCarriesIndependentVelocityContract
    )

    private func check_PointRetargetCarriesIndependentVelocityContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(Point{X: 0.0, Y: 0.0})
            var initialCalls = 0
            let initialSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                initialCalls = initialCalls + 1
                return constantVelocitySim(from, initialCalls == 1 ? 3.0 : -4.0)
            }
            anim.To(Point{X: 20.0, Y: 40.0}, initialSpec)
            pump.Sweep(0.5)
            var retargetCalls = 0
            var xVelocity = 0.0
            var yVelocity = 0.0
            let captureSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                retargetCalls = retargetCalls + 1
                if retargetCalls == 1 {
                    xVelocity = velocity
                } else {
                    yVelocity = velocity
                }
                return clockEchoSim()
            }
            anim.To(Point{X: 60.0, Y: 80.0}, captureSpec)
            return xVelocity == 3.0 && yVelocity == -4.0
        }
    )

    @Fact
    public func PointSpecRoutingContract() -> UiTestThread.Check(check_PointSpecRoutingContract)

    private func check_PointSpecRoutingContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(Point{X: 1.0, Y: 2.0})
            var uniformCalls = 0
            let uniformSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                uniformCalls = uniformCalls + 1
                return clockEchoSim()
            }
            anim.To(Point{X: 3.0, Y: 5.0}, uniformSpec)
            anim.Set(Point{X: 1.0, Y: 2.0})
            var xCalled = false
            var yCalled = false
            let xSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                xCalled = from == 1.0 && to == 3.0
                return clockEchoSim()
            }
            let ySpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                yCalled = from == 2.0 && to == 5.0
                return clockEchoSim()
            }
            anim.To(Point{X: 3.0, Y: 5.0}, xSpec, ySpec)
            return uniformCalls == 2 && xCalled && yCalled
        }
    )

    @Fact
    public func MotionVelocityRoutingContract() -> UiTestThread.Check(check_MotionVelocityRoutingContract)

    private func check_MotionVelocityRoutingContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(Point{X: 0.0, Y: 0.0})
            var calls = 0
            var first = 0.0
            var second = 0.0
            let uniformSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                calls = calls + 1
                if calls == 1 {
                    first = velocity
                } else {
                    second = velocity
                }
                return clockEchoSim()
            }
            anim.To(Point{X: 1.0, Y: 1.0}, MotionVelocity.Uniform(7.0), uniformSpec)
            if first != 7.0 || second != 7.0 {
                return false
            }
            anim.Set(Point{X: 0.0, Y: 0.0})
            calls = 0
            first = 0.0
            second = 0.0
            let componentSpec(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> {
                calls = calls + 1
                if calls == 1 {
                    first = velocity
                } else {
                    second = velocity
                }
                return clockEchoSim()
            }
            anim.To(Point{X: 1.0, Y: 1.0}, MotionVelocity.Components(2.0, -3.0), componentSpec)
            return first == 2.0 && second == -3.0
        }
    )

    @Fact
    public func InvalidVelocityAndSpecLeaveStateUntouchedContract() -> UiTestThread.Check(
        check_InvalidVelocityAndSpecLeaveStateUntouchedContract
    )

    private func check_InvalidVelocityAndSpecLeaveStateUntouchedContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let scalar = cell.Animate(4.0)
            let point = cell.Animate(Point{X: 1.0, Y: 2.0})
            let componentVelocityFails = throws(
                () -> scalar.To(6.0, MotionVelocity.Components(1.0, 2.0), clockEchoSpec)
            )
            let specCountFails = throws(
                () -> point.To(Point{X: 3.0, Y: 4.0}, clockEchoSpec, clockEchoSpec, clockEchoSpec)
            )
            let nonFiniteUniformFails = throws(
                () -> {
                    let ignored = MotionVelocity.Uniform(Double.NaN)
                }
            )
            let nonFiniteComponentsFail = throws(
                () -> {
                    let ignored = MotionVelocity.Components(Double.PositiveInfinity)
                }
            )
            let emptyComponentsFail = throws(
                () -> {
                    let ignored = MotionVelocity.Components()
                }
            )
            return componentVelocityFails && specCountFails
            && nonFiniteUniformFails && nonFiniteComponentsFail && emptyComponentsFail
            && scalar.Value == 4.0 && scalar.Target == 4.0 && !scalar.IsRunning
            && point.Value.X == 1.0 && point.Value.Y == 2.0
            && point.Target.X == 1.0 && point.Target.Y == 2.0 && !point.IsRunning
        }
    )

    @Fact
    public func ThrowingSpecLeavesAnimReusableContract() -> UiTestThread.Check(
        check_ThrowingSpecLeavesAnimReusableContract
    )

    private func check_ThrowingSpecLeavesAnimReusableContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(Point{X: 1.0, Y: 2.0})
            let failed = throws(() -> anim.To(Point{X: 3.0, Y: 4.0}, clockEchoSpec, throwingMotionSpec))
            if !failed || anim.IsRunning || anim.Target.X != 1.0 || anim.Target.Y != 2.0 {
                return false
            }
            anim.To(Point{X: 3.0, Y: 4.0}, clockEchoSpec)
            return anim.IsRunning
        }
    )

    @Fact
    public func TypedColorAnimationContract() -> UiTestThread.Check(check_TypedColorAnimationContract)

    private func check_TypedColorAnimationContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(Color.Black)
            anim.To(Color.White)
            pump.Sweep(0.09)
            let midpoint = anim.Value
            if !anim.IsRunning || Math.Abs(float64(midpoint.R01) - 0.5) > 0.005 {
                return false
            }
            pump.Sweep(0.09)
            return !anim.IsRunning && anim.Value == Color.White
        }
    )

    @Fact
    public func RelativeTransformTransitionContract() -> UiTestThread.Check(check_RelativeTransformTransitionContract)

    private func check_RelativeTransformTransitionContract() bool {
        for unit in[]Length{Length.Em(1), Length.Rem(1), Length.Vw(1), Length.Vh(1), Length.Vmin(1), Length.Vmax(1)} {
            let resolver = Resolver{}
            let node = Reconciler{Res: resolver}.Mount(
                Container{
                    Width: 100,
                    Height: 100,
                    FontSize: 10,
                    TransitionDuration: TimeSpan.FromMilliseconds(1000),
                    TransitionEasing: Easing.Linear,
                    TransitionProperties: []TransitionProperty{TransitionProperty.Transform},
                    Transform: Transform{TranslateX: unit},
                    HoverStyle: Style{Transform: Transform{TranslateX: unit * 2.0}},
                }
            )
            try {
                let layout = Layout()
                layout.Calculate(node, 200.0F, 200.0F)
                let initial = Transforming.TranslateX(node).Value
                node.Hovered = true
                resolver.Invalidate(node, false)
                resolver.Flush()
                layout.Calculate(node, 200.0F, 200.0F)
                resolver.Advance(0.25)
                layout.Calculate(node, 200.0F, 200.0F)
                if MathF.Abs(Transforming.TranslateX(node).Value - initial * 1.25F) > 0.001F {
                    return false
                }
                resolver.Advance(0.75)
                layout.Calculate(node, 200.0F, 200.0F)
                if MathF.Abs(Transforming.TranslateX(node).Value - initial * 2.0F) > 0.001F {
                    return false
                }
            } finally {
                NodeLifecycle.DisposeTree(node)
            }
        }
        return true
    }

    @Fact
    public func LengthValidationContract() -> UiTestThread.Check(check_LengthValidationContract)

    private func check_LengthValidationContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let pixels Length = 10.0
            let anim = cell.Animate(pixels)
            let targetFails = throws(() -> anim.To(Length.Percent(25.0), clockEchoSpec))
            let setFails = throws(() -> anim.Set(Length.Percent(25.0)))
            let autoFails = throws(
                () -> {
                    let ignored = cell.Animate(Length.Auto)
                }
            )
            let mixedFails = throws(
                () -> {
                    let ignored = cell.Animate(Length.Percent(50) + Length.Em(1))
                }
            )
            for initial in[]Length{Length.Em(0), Length.Rem(0), Length.Vw(0), Length.Vh(0)} {
                let relative = cell.Animate(initial)
                let target = switch initial.Unit {
                    case LengthUnit.Em: Length.Em(4)
                    case LengthUnit.Rem: Length.Rem(4)
                    case LengthUnit.Vw: Length.Vw(4)
                    case _: Length.Vh(4)
                }
                relative.To(target)
                pump.Sweep(0.09)
                if relative.Value.Unit != initial.Unit || !relative.IsRunning {
                    throw InvalidOperationException(
                        "relative midpoint: ${initial.Unit}, ${relative.Value.Unit}, ${relative.IsRunning}"
                    )
                }
                pump.Sweep(0.1)
                if relative.IsRunning || !relative.Value.Equals(target) {
                    throw InvalidOperationException(
                        "relative completion: ${initial.Unit}, ${relative.Value.Unit}, ${relative.IsRunning}, ${relative.Value.Value}"
                    )
                }
            }
            if !targetFails || !setFails || !autoFails || !mixedFails {
                throw InvalidOperationException("length rejection: $targetFails, $setFails, $autoFails, $mixedFails")
            }
            return targetFails && setFails && autoFails && mixedFails
            && anim.Value.Magnitude == 10.0 && anim.Target.Magnitude == 10.0 && !anim.IsRunning
        }
    )

    @Fact
    public func SetDuringBuildLeavesAnimUnchangedContract() -> UiTestThread.Check(
        check_SetDuringBuildLeavesAnimUnchangedContract
    )

    private func check_SetDuringBuildLeavesAnimUnchangedContract() bool {
        let cell = SetDuringBuildFixtureCell{}
        guard let anim = cell.anim else {
            return false
        }
        let threw = throws(
            () -> {
                let ignored = cell.Render()
            }
        )
        cell.DisposeMounted()
        return threw && anim.Value == 0.0 && anim.Target == 0.0 && !anim.IsRunning
    }

    @Fact
    public func VelocityGetterReportsLiveAndRestingVelocityContract() -> UiTestThread.Check(
        check_VelocityGetterReportsLiveAndRestingVelocityContract
    )

    private func check_VelocityGetterReportsLiveAndRestingVelocityContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            let velocity = [1]float64
            anim.Velocity.CopyInto(velocity)
            if velocity[0] != 0.0 {
                return false
            }
            let spec(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> LinearTimed(1.0, from, to)
            anim.To(10.0, spec)
            pump.Sweep(0.25)
            anim.Velocity.CopyInto(velocity)
            if Math.Abs(velocity[0] - 10.0) > 1e-9 {
                return false
            }
            pump.Sweep(2.0)
            anim.Velocity.CopyInto(velocity)
            return !anim.IsRunning && velocity[0] == 0.0
        }
    )

    @Fact
    public func VelocityGetterMatchesRetargetSeedContract() -> UiTestThread.Check(
        check_VelocityGetterMatchesRetargetSeedContract
    )

    private func check_VelocityGetterMatchesRetargetSeedContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            anim.To(10.0, clockEchoSpec)
            pump.Sweep(3.0)
            let observed = [1]float64
            anim.Velocity.CopyInto(observed)
            var captured = -1.0
            let captureSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                captured = velocity
                return clockEchoSim()
            }
            anim.To(20.0, captureSpec)
            return observed[0] == captured
        }
    )

    @Fact
    public func VelocityGetterReportsPerDimensionPointVelocityContract() -> UiTestThread.Check(
        check_VelocityGetterReportsPerDimensionPointVelocityContract
    )

    private func check_VelocityGetterReportsPerDimensionPointVelocityContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(Point{X: 0.0, Y: 0.0})
            let fast(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> LinearTimed(1.0, from, to)
            let slow(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> LinearTimed(2.0, from, to)
            anim.To(Point{X: 10.0, Y: 10.0}, fast, slow)
            pump.Sweep(0.25)
            let velocity = [2]float64
            anim.Velocity.CopyInto(velocity)
            return Math.Abs(velocity[0] - 10.0) < 1e-9 && Math.Abs(velocity[1] - 5.0) < 1e-9
        }
    )

    @Fact
    public func VelocityGetterPreservesRawColorComponentsContract() -> UiTestThread.Check(
        check_VelocityGetterPreservesRawColorComponentsContract
    )

    private func check_VelocityGetterPreservesRawColorComponentsContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(Color.Black)
            let r(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> constantVelocitySim(from, -2.0)
            let g(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> constantVelocitySim(from, 3.0)
            let b(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> constantVelocitySim(from, -4.0)
            let a(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> constantVelocitySim(from, 5.0)
            anim.To(Color.White, r, g, b, a)
            pump.Sweep(0.25)
            let velocity = [4]float64
            anim.Velocity.CopyInto(velocity)
            return velocity[0] == -2.0 && velocity[1] == 3.0
            && velocity[2] == -4.0 && velocity[3] == 5.0
        }
    )

    @Fact
    public func MotionVelocityAdditionPreservesShapeContract() -> UiTestThread.Check(
        check_MotionVelocityAdditionPreservesShapeContract
    )

    private func check_MotionVelocityAdditionPreservesShapeContract() bool {
        let mixed = [2]float64
        MotionVelocity.Components(-2.0, 3.0).Add(MotionVelocity.Uniform(0.5)).CopyInto(mixed)
        let uniform = [3]float64
        MotionVelocity.Uniform(1.5).Add(MotionVelocity.Uniform(-0.5)).CopyInto(uniform)
        let paired = [2]float64
        MotionVelocity.Components(1.0, 2.0).Add(MotionVelocity.Components(3.0, -5.0)).CopyInto(paired)
        let defaultSum = [2]float64
        MotionVelocity{}.Add(MotionVelocity.Uniform(1.0)).CopyInto(defaultSum)
        let mismatchFails = throws(
            () -> {
                let ignored = MotionVelocity.Components(1.0).Add(MotionVelocity.Components(1.0, 2.0))
            }
        )
        return mixed[0] == -1.5 && mixed[1] == 3.5
        && uniform[0] == 1.0 && uniform[1] == 1.0 && uniform[2] == 1.0
        && paired[0] == 4.0 && paired[1] == -3.0
        && defaultSum[0] == 1.0 && defaultSum[1] == 1.0 && mismatchFails
    }

    @Fact
    public func SnapDuringBuildAppliesValueContract() -> UiTestThread.Check(check_SnapDuringBuildAppliesValueContract)

    private func check_SnapDuringBuildAppliesValueContract() bool {
        let cell = SnapDuringBuildFixtureCell{}
        cell.BindPump(pump)
        guard let anim = cell.anim else {
            return false
        }
        try {
            let ignored = cell.Render()
            if anim.Value != 1.0 || anim.Target != 1.0 || anim.IsRunning {
                return false
            }
            cell.Play = true
            cell.ClearDirty()
            let played = cell.Render()
            return anim.Value == 0.0 && anim.Target == 1.0 && anim.IsRunning && !cell.HasDirtyFor(LayoutCause.None)
        } finally {
            cell.DisposeMounted()
        }
    }

    @Fact
    public func SnapStopsRunningAnimationWithoutInvalidateContract() -> UiTestThread.Check(
        check_SnapStopsRunningAnimationWithoutInvalidateContract
    )

    private func check_SnapStopsRunningAnimationWithoutInvalidateContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            let spec(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> LinearTimed(1.0, from, to)
            anim.To(10.0, spec)
            pump.Sweep(0.25)
            cell.ClearDirty()
            anim.Snap(4.0)
            if cell.HasDirtyFor(LayoutCause.None) {
                return false
            }
            let velocity = [1]float64
            anim.Velocity.CopyInto(velocity)
            if anim.IsRunning || anim.Value != 4.0 || anim.Target != 4.0 || velocity[0] != 0.0 {
                return false
            }
            pump.Sweep(1.0)
            return anim.Value == 4.0
        }
    )

    @Fact
    public func InvalidConverterFailsBeforeRegistrationContract() -> UiTestThread.Check(
        check_InvalidConverterFailsBeforeRegistrationContract
    )

    private func check_InvalidConverterFailsBeforeRegistrationContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let invalidDimensions = throws(
                () -> {
                    let ignored = MotionConverter[float64](0, readFloatMotion, writeFloatMotion)
                }
            )
            let invalidInitial = throws(
                () -> {
                    let ignored = cell.Animate(Double.NaN)
                }
            )
            let rejectedInitial = throws(
                () -> {
                    let rejectedConverter = MotionConverter[float64](1, rejectInitialMotion, writeFloatMotion)
                    let ignored = cell.Animate(0.0, converter: rejectedConverter)
                }
            )
            let valid = cell.Animate(0.0)
            valid.To(1.0, clockEchoSpec)
            return invalidDimensions && invalidInitial && rejectedInitial && valid.IsRunning
        }
    )

    @Fact
    public func SameClockScaleChangeRecomputesValueContract() -> UiTestThread.Check(
        check_SameClockScaleChangeRecomputesValueContract
    )

    private func check_SameClockScaleChangeRecomputesValueContract() bool {
        let originalScale = Motion.TimeScale
        return withCell(
            (cell MotionFixtureCell) -> {
                let anim = cell.Animate(0.0)
                var positionCalls = 0
                let simulation = FuncSimulation(
                    position: (elapsed float64) -> {
                        positionCalls++
                        return elapsed
                    }
                )
                try {
                    Motion.TimeScale = 1.0
                    let spec(float64, float64, float64) -> Simulation = (
                        from float64,
                        to float64,
                        velocity float64
                    ) -> simulation
                    anim.To(1.0, spec)
                    pump.Sweep(0.1)
                    let first = anim.Value
                    Motion.TimeScale = 2.0
                    let second = anim.Value
                    return first == 0.1 && second == 0.2 && positionCalls == 2
                } finally {
                    Motion.TimeScale = originalScale
                }
            }
        )
    }

    @Fact
    public func ForcedCompletionSeedsNextRetargetFromTargetContract() -> UiTestThread.Check(
        check_ForcedCompletionSeedsNextRetargetFromTargetContract
    )

    private func check_ForcedCompletionSeedsNextRetargetFromTargetContract() bool {
        let originalScale = Motion.TimeScale
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        let anim = cell.Animate(0.0)
        try {
            Motion.TimeScale = 1.0
            anim.To(10.0, clockEchoSpec)
            pump.Sweep(0.1)
            Motion.TimeScale = 0.0
            pump.Sweep(0.1)
            Motion.TimeScale = 1.0
            var capturedFrom = -1.0
            let captureSpec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> {
                capturedFrom = from
                return clockEchoSim()
            }
            anim.To(20.0, captureSpec)
            return capturedFrom == 10.0
        } finally {
            Motion.TimeScale = originalScale
            cell.DisposeMounted()
        }
    }

    @Fact
    public func DisposeRetainsPartialProgressContract() -> UiTestThread.Check(
        check_DisposeRetainsPartialProgressContract
    )

    private func check_DisposeRetainsPartialProgressContract() bool {
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        let anim = cell.Animate(0.0)
        let spec(float64, float64, float64) -> Simulation = (from float64, to float64, velocity float64) -> LinearTimed(
            1.0,
            from,
            to
        )
        anim.To(100.0, spec)
        pump.Sweep(0.5)
        cell.DisposeMounted()
        return !anim.IsRunning && anim.Value == 50.0 && anim.Target == 100.0
    }

    @Fact
    public func WindowOwnsMotionClockContract() -> UiTestThread.Check(check_WindowOwnsMotionClockContract)

    private func check_WindowOwnsMotionClockContract() bool {
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        let firstWindow = Window{Size: LayoutSize(100, 100), Root: firstCell}
        let secondWindow = Window{Size: LayoutSize(100, 100), Root: secondCell}
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        try {
            firstWindow.UpdateTree()
            secondWindow.UpdateTree()
            first.To(1.0, clockEchoSpec)
            second.To(1.0, clockEchoSpec)
            firstWindow.UpdateTree(0.1)
            return first.Value == 0.1 && second.Value == 0.0
        } finally {
            firstWindow.Close()
            secondWindow.Close()
        }
    }

    @Fact
    public func CloseIsolatesWindowPumpContract() -> UiTestThread.Check(check_CloseIsolatesWindowPumpContract)

    private func check_CloseIsolatesWindowPumpContract() bool {
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        let firstWindow = Window{Size: LayoutSize(100, 100), Root: firstCell}
        let secondWindow = Window{Size: LayoutSize(100, 100), Root: secondCell}
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        try {
            firstWindow.UpdateTree()
            secondWindow.UpdateTree()
            first.To(1.0, clockEchoSpec)
            second.To(1.0, clockEchoSpec)
            firstWindow.Close()
            secondWindow.UpdateTree(0.1)
            return !first.IsRunning && second.IsRunning && second.Value == 0.1
        } finally {
            firstWindow.Close()
            secondWindow.Close()
        }
    }

    @Fact
    public func WindowCloseContinuesAfterAnimationFailureContract() -> UiTestThread.Check(
        check_WindowCloseContinuesAfterAnimationFailureContract
    )

    private func check_WindowCloseContinuesAfterAnimationFailureContract() bool {
        let cell = MotionFixtureCell{}
        let window = Window{Size: LayoutSize(100, 100), Root: cell}
        let first = cell.Animate(0.0)
        let second = cell.Animate(0.0)
        var positionCalls = 0
        let firstSimulation = throwingPositionSim(
            () -> {
                positionCalls++
            }
        )
        let firstSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> firstSimulation
        let secondSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation()
        window.UpdateTree()
        first.To(1.0, firstSpec)
        second.To(1.0, secondSpec)
        var threw = false
        try {
            window.Close()
        } catch (error Exception) {
            threw = true
        }
        let result = threw && window.Tree == nil && positionCalls == 1
        && !first.IsRunning && !second.IsRunning
        window.Close()
        return result
    }

    @Fact
    public func WindowCloseTraversesSiblingCellsContract() -> UiTestThread.Check(
        check_WindowCloseTraversesSiblingCellsContract
    )

    private func check_WindowCloseTraversesSiblingCellsContract() bool {
        WindowSiblingRetainedCell.Disposals = 0
        let parent = WindowSiblingParent{}
        let window = Window{Size: LayoutSize(100, 100), Root: parent}
        window.UpdateTree()
        guard let first = parent.First, let later = parent.Later else {
            window.Close()
            return false
        }
        var positionCalls = 0
        var laterDoneCalls = 0
        let firstSimulation = throwingPositionSim(
            () -> {
                positionCalls++
            }
        )
        let firstSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> firstSimulation
        let laterSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation(
            done: (_ float64) -> {
                laterDoneCalls++
                return false
            }
        )
        first.Animation.To(1.0, firstSpec)
        later.Animation.To(1.0, laterSpec)
        var threw = false
        try {
            window.Close()
        } catch (error Exception) {
            threw = true
        }
        later.Value = 1
        let result = threw && window.Tree == nil && positionCalls == 1
        && !first.Animation.IsRunning && !later.Animation.IsRunning
        && WindowSiblingRetainedCell.Disposals == 1
        && laterDoneCalls == 0
        window.Close()
        return result
    }

    @Fact
    public func PreMountAnimationWaitsForWindowContract() -> UiTestThread.Check(
        check_PreMountAnimationWaitsForWindowContract
    )

    private func check_PreMountAnimationWaitsForWindowContract() bool {
        let unattached = MotionFixtureCell{}
        let other = MotionFixtureCell{}
        let anim = unattached.Animate(0.0)
        let otherWindow = Window{Size: LayoutSize(100, 100), Root: other}
        let attachingWindow = Window{Size: LayoutSize(100, 100), Root: unattached}
        try {
            anim.To(1.0, clockEchoSpec)
            otherWindow.UpdateTree()
            otherWindow.UpdateTree(0.5)
            if anim.Value != 0.0 {
                return false
            }
            attachingWindow.UpdateTree()
            if anim.Value != 0.0 {
                return false
            }
            attachingWindow.UpdateTree(0.25)
            return anim.Value == 0.25
        } finally {
            otherWindow.Close()

            attachingWindow.Close()
        }
    }

    @Fact
    public func PumpThrowingTickRemainsRegisteredContract() -> UiTestThread.Check(
        check_PumpThrowingTickRemainsRegisteredContract
    )

    private func check_PumpThrowingTickRemainsRegisteredContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            var shouldThrow = true
            var complete = false
            var doneCalls = 0
            let simulation = FuncSimulation(
                done: (_ float64) -> {
                    doneCalls++
                    if shouldThrow {
                        throw InvalidOperationException("tick failed")
                    }
                    return complete
                }
            )
            let spec(float64, float64, float64) -> Simulation = (
                from float64,
                to float64,
                velocity float64
            ) -> simulation
            anim.To(1.0, spec)
            let threw = throws(() -> pump.Sweep(0.1))
            shouldThrow = false
            pump.Sweep(0.1)
            if !threw || doneCalls != 2 || !anim.IsRunning {
                return false
            }
            complete = true
            pump.Sweep(0.1)
            if anim.IsRunning || pump.Active {
                return false
            }
            complete = false
            anim.To(2.0, spec)
            pump.Sweep(0.1)
            return anim.IsRunning && doneCalls == 4
        }
    )

    @Fact
    public func PumpRejectsReentrantSweepContract() -> UiTestThread.Check(check_PumpRejectsReentrantSweepContract)

    private func check_PumpRejectsReentrantSweepContract() bool {
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        secondCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        var secondDoneCalls = 0
        let secondSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation(
            done: (_ float64) -> {
                secondDoneCalls++
                return false
            }
        )
        var attempted = false
        var rejected = false
        var firstDoneCalls = 0
        let firstSimulation = FuncSimulation(
            done: (_ float64) -> {
                firstDoneCalls++
                if !attempted {
                    attempted = true
                    try {
                        pump.Sweep(0.1)
                    } catch (error InvalidOperationException) {
                        rejected = true
                    }
                }
                return false
            }
        )
        let firstSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> firstSimulation
        try {
            first.To(1.0, firstSpec)
            second.To(1.0, secondSpec)
            pump.Sweep(0.1)
            if !rejected || firstDoneCalls != 1 || secondDoneCalls != 1
            || !first.IsRunning || !second.IsRunning || !pump.Active {
                return false
            }
            pump.Sweep(0.1)
            return firstDoneCalls == 2 && secondDoneCalls == 2
            && first.IsRunning && second.IsRunning
        } finally {
            firstCell.DisposeMounted()
            secondCell.DisposeMounted()
        }
    }

    @Fact
    public func PumpExceptionPreservesDeferredRegistrationContract() -> UiTestThread.Check(
        check_PumpExceptionPreservesDeferredRegistrationContract
    )

    private func check_PumpExceptionPreservesDeferredRegistrationContract() bool {
        let firstCell = MotionFixtureCell{}
        let throwingCell = MotionFixtureCell{}
        let deferredCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        throwingCell.BindPump(pump)
        deferredCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let throwing = throwingCell.Animate(0.0)
        let deferred = deferredCell.Animate(0.0)
        var deferredDoneCalls = 0
        let deferredSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation(
            done: (_ float64) -> {
                deferredDoneCalls++
                return false
            }
        )
        var added = false
        var firstDoneCalls = 0
        let firstSimulation = FuncSimulation(
            done: (_ float64) -> {
                firstDoneCalls++
                if !added {
                    added = true
                    deferred.To(1.0, deferredSpec)
                }
                return false
            }
        )
        var shouldThrow = true
        var throwingDoneCalls = 0
        let throwingSimulation = FuncSimulation(
            done: (_ float64) -> {
                throwingDoneCalls++
                if shouldThrow {
                    throw InvalidOperationException("tick failed")
                }
                return false
            }
        )
        let firstSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> firstSimulation
        let throwingSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> throwingSimulation
        try {
            first.To(1.0, firstSpec)
            throwing.To(1.0, throwingSpec)
            let threw = throws(() -> pump.Sweep(0.1))
            if !threw || !added || firstDoneCalls != 1
            || throwingDoneCalls != 1 || deferredDoneCalls != 0 {
                return false
            }
            shouldThrow = false
            pump.Sweep(0.1)
            return firstDoneCalls == 2 && throwingDoneCalls == 2
            && deferredDoneCalls == 1 && first.IsRunning && throwing.IsRunning
            && deferred.IsRunning && pump.Active
        } finally {
            firstCell.DisposeMounted()
            throwingCell.DisposeMounted()
            deferredCell.DisposeMounted()
        }
    }

    @Fact
    public func PumpDefersReentrantRegistrationContract() -> UiTestThread.Check(
        check_PumpDefersReentrantRegistrationContract
    )

    private func check_PumpDefersReentrantRegistrationContract() bool {
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        secondCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        var secondDoneCalls = 0
        let secondSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation(
            done: (_ float64) -> {
                secondDoneCalls++
                return false
            }
        )
        var added = false
        var firstDoneCalls = 0
        let firstSimulation = FuncSimulation(
            done: (_ float64) -> {
                firstDoneCalls++
                if !added {
                    added = true
                    second.To(1.0, secondSpec)
                }
                return false
            }
        )
        let firstSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> firstSimulation
        try {
            first.To(1.0, firstSpec)
            pump.Sweep(0.1)
            if !added || firstDoneCalls != 1 || secondDoneCalls != 0 {
                return false
            }
            pump.Sweep(0.1)
            return secondDoneCalls == 1
        } finally {
            firstCell.DisposeMounted()
            secondCell.DisposeMounted()
        }
    }

    @Fact
    public func PumpDeregisterStopsLaterParticleContract() -> UiTestThread.Check(
        check_PumpDeregisterStopsLaterParticleContract
    )

    private func check_PumpDeregisterStopsLaterParticleContract() bool {
        let firstCell = MotionFixtureCell{}
        let laterCell = MotionFixtureCell{}
        let thirdCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        laterCell.BindPump(pump)
        thirdCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let later = laterCell.Animate(0.0)
        let third = thirdCell.Animate(0.0)
        var laterDoneCalls = 0
        var thirdDoneCalls = 0
        let laterSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation(
            done: (_ float64) -> {
                laterDoneCalls++
                return false
            }
        )
        let thirdSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation(
            done: (_ float64) -> {
                thirdDoneCalls++
                return false
            }
        )
        var firstDoneCalls = 0
        let firstSimulation = FuncSimulation(
            done: (_ float64) -> {
                firstDoneCalls++
                later.Set(0.0)
                return false
            }
        )
        let firstSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> firstSimulation
        try {
            first.To(1.0, firstSpec)
            later.To(1.0, laterSpec)
            third.To(1.0, thirdSpec)
            pump.Sweep(0.1)
            if firstDoneCalls != 1 || laterDoneCalls != 0 || thirdDoneCalls != 1 {
                return false
            }
            pump.Sweep(0.1)
            return laterDoneCalls == 0 && thirdDoneCalls == 2
        } finally {
            firstCell.DisposeMounted()
            laterCell.DisposeMounted()
            thirdCell.DisposeMounted()
        }
    }

    @Fact
    public func PumpWakesOnlyOnFirstRegistrationContract() -> UiTestThread.Check(
        check_PumpWakesOnlyOnFirstRegistrationContract
    )

    private func check_PumpWakesOnlyOnFirstRegistrationContract() bool {
        var wakes = 0
        pump.Wake = func () {
            wakes++
        }
        let firstCell = MotionFixtureCell{}
        let secondCell = MotionFixtureCell{}
        firstCell.BindPump(pump)
        secondCell.BindPump(pump)
        let first = firstCell.Animate(0.0)
        let second = secondCell.Animate(0.0)
        try {
            first.To(1.0, clockEchoSpec)
            second.To(1.0, clockEchoSpec)
            if wakes != 1 {
                return false
            }
            first.Set(0.0)
            second.Set(0.0)
            if pump.Active {
                return false
            }
            first.To(1.0, clockEchoSpec)
            return wakes == 2
        } finally {
            firstCell.DisposeMounted()
            secondCell.DisposeMounted()
        }
    }

    @Fact
    public func SetStopsAndAllowsReuseContract() -> UiTestThread.Check(check_SetStopsAndAllowsReuseContract)

    private func check_SetStopsAndAllowsReuseContract() bool -> withCell(
        (cell MotionFixtureCell) -> {
            let anim = cell.Animate(0.0)
            anim.To(1.0, clockEchoSpec)
            pump.Sweep(0.1)
            anim.Set(7.0)
            if anim.IsRunning || anim.Value != 7.0 {
                return false
            }
            anim.To(9.0, clockEchoSpec)
            pump.Sweep(0.1)
            return anim.IsRunning
        }
    )

    @Fact
    public func CellDisposeContinuesAfterPositionFailureContract() -> UiTestThread.Check(
        check_CellDisposeContinuesAfterPositionFailureContract
    )

    private func check_CellDisposeContinuesAfterPositionFailureContract() bool {
        let cell = MotionFixtureCell{}
        cell.BindPump(pump)
        let first = cell.Animate(0.0)
        let second = cell.Animate(0.0)
        var positionCalls = 0
        let firstSimulation = throwingPositionSim(
            () -> {
                positionCalls++
            }
        )
        let firstSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> firstSimulation
        let secondSpec(float64, float64, float64) -> Simulation = (
            from float64,
            to float64,
            velocity float64
        ) -> FuncSimulation()
        first.To(1.0, firstSpec)
        second.To(1.0, secondSpec)
        var threw = false
        try {
            cell.DisposeMounted()
        } catch (error Exception) {
            threw = true
        }
        if !threw || positionCalls != 1 || first.IsRunning || second.IsRunning || pump.Active {
            return false
        }
        return withCell(
            (reuseCell MotionFixtureCell) -> {
                let reuse = reuseCell.Animate(0.0)
                var reuseDoneCalls = 0
                let reuseSpec(float64, float64, float64) -> Simulation = (
                    from float64,
                    to float64,
                    velocity float64
                ) -> FuncSimulation(
                    done: (_ float64) -> {
                        reuseDoneCalls++
                        return false
                    }
                )
                reuse.To(1.0, reuseSpec)
                pump.Sweep(0.1)
                return reuse.IsRunning && reuseDoneCalls == 1 && pump.Active
            }
        )
    }
}

internal class MotionFixtureCell : Cell {
    internal func Animate[TValue](
        initial TValue,
        onChange Action[TValue]? = nil,
        converter MotionConverter[TValue]? = nil
    ) Anim[TValue] ->
    base.Animate[TValue](initial, onChange, converter)
}

internal class WindowSiblingParent : Cell {
    internal var First WindowSiblingThrowingCell?
    internal var Later WindowSiblingRetainedCell?

    protected override func Build() Blob -> Container(){
        Cell.Mount[WindowSiblingThrowingCell](
            () -> {
                let child = WindowSiblingThrowingCell()
                First = child
                return child
            },
            "first"
        ),
        Cell.Mount[WindowSiblingRetainedCell](
            () -> {
                let child = WindowSiblingRetainedCell()
                Later = child
                return child
            },
            "later"
        )
    }
}

internal class WindowSiblingThrowingCell : Cell {
    internal let Animation Anim[float64]

    init() {
        Animation = Animate(0.0)
    }

    protected override func Build() Blob -> Text{Content: "first"}
}

internal class WindowSiblingRetainedCell : Cell, IDisposable {
    shared {
        internal var Disposals int32
    }
    internal let Animation Anim[float64]
    internal var Value int32

    init() {
        Animation = Animate(0.0)
    }

    func Dispose() {
        Disposals = Disposals + 1
    }

    protected override func Build() Blob -> Text{Content: "${Value}"}
}

internal class CountingMotionFixtureCell : Cell {
    internal let anim Anim[float64]
    internal var Builds int32

    init() {
        anim = Animate(0.0)
    }

    protected override func Build() Blob {
        Builds = Builds + 1
        let _ = anim.Value
        return Container{}
    }
}

internal class SetDuringBuildFixtureCell : Cell {
    internal var anim Anim[float64]?

    init() {
        anim = Animate(0.0)
    }

    protected override func Build() Blob {
        if let value = anim {
            value.Set(1.0)
        }
        return Container{}
    }
}

internal class SnapDuringBuildFixtureCell : Cell {
    internal var anim Anim[float64]?
    internal var Play bool

    init() {
        anim = Animate(0.0)
    }

    protected override func Build() Blob {
        if let value = anim {
            if Play {
                value.Play(0.0, 1.0, Motion.Tween(TimeSpan.FromMilliseconds(1000.0)))
            } else {
                value.Snap(1.0)
            }
        }
        return Container{}
    }
}

internal class FuncSimulation(
    position Func[float64, float64]? = nil,
    velocity Func[float64, float64]? = nil,
    done Func[float64, bool]? = nil
) : Simulation {
    public override func Position(elapsed TimeSpan) float64 -> if let f = position {
        f(elapsed.TotalSeconds)
    } else {
        elapsed.TotalSeconds
    }

    public override func Velocity(elapsed TimeSpan) float64 -> if let f = velocity {
        f(elapsed.TotalSeconds)
    } else {
        0.0
    }

    public override func Done(elapsed TimeSpan) bool -> if let f = done {
        f(elapsed.TotalSeconds)
    } else {
        false
    }
}

internal func clockEchoSim() Simulation -> FuncSimulation(velocity: (t float64) -> t)

internal func clockEchoSpec(from float64, to float64, velocity float64) Simulation -> clockEchoSim()

internal func throwingPositionSim(onCall Action) Simulation ->
FuncSimulation(
    position: func (_ float64) float64 {
        onCall()
        throw InvalidOperationException("dispose position failed")
    }
)

internal func constantVelocitySim(from float64, velocity float64) Simulation ->
FuncSimulation(position: (t float64) -> from + velocity * t, velocity: (_ float64) -> velocity)

internal func restsShortOfTargetSpec(from float64, to float64, velocity float64) Simulation ->
FuncSimulation(position: (_ float64) -> from + 3.0, done: (_ float64) -> true)

internal func throwingMotionSpec(from float64, to float64, velocity float64) Simulation {
    throw InvalidOperationException("motion spec failed")
}

internal func readFloatMotion(value float64, into[]float64) { }

internal func rejectInitialMotion(value float64, into[]float64) {
    throw ArgumentException("initial value rejected")
}

internal func writeFloatMotion(dims[]float64) float64 -> dims[0]

internal func throws(action Action) bool {
    try {
        action()
    } catch (error Exception) {
        return true
    }
    return false
}

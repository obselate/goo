package Goo

import System

/// Evaluates a closed-form motion at an elapsed time. No numeric integration:
/// every override is a pure function of elapsed time, so evaluation is
/// idempotent and safe to repeat within a frame.
public open class Simulation {
  /// Initializes a simulation subclass.
  protected init() { }

  /// Gets whether this simulation runs indefinitely. The default is false.
  /// An animation with only infinite simulations skips ticks while its node is fully
  /// clipped or its window is hidden, then resumes at the current clock phase.
  public open prop IsInfinite bool { get -> false }

  /// Gets the scalar coordinate at the specified elapsed time.
  /// @param elapsed time since the simulation began
  /// @returns the coordinate value at elapsed
  public open func Position(elapsed TimeSpan) float64;

  /// Gets the rate of change of progress at the specified elapsed time, in units per second.
  /// @param elapsed time since the simulation began
  /// @returns the velocity at elapsed
  public open func Velocity(elapsed TimeSpan) float64;

  /// Gets whether the simulation has settled at the specified elapsed time.
  /// @param elapsed time since the simulation began
  /// @returns true once the simulation has reached its target
  public open func Done(elapsed TimeSpan) bool;
}

internal func secondsToTimeSpan(seconds float64) TimeSpan {
  if seconds <= 0.0 || !Double.IsFinite(seconds) { return TimeSpan.Zero }
  let ticks = Math.Round(seconds * float64(TimeSpan.TicksPerSecond))
  if ticks >= float64(Int64.MaxValue) { return TimeSpan.MaxValue }
  return TimeSpan.FromTicks(int64(ticks))
}

internal sealed class LinearTimed : Simulation {
  private let duration float64
  private let from float64
  private let to float64
  private let easing Easing

  internal init(duration float64, from float64, to float64, easing Easing = Easing.Linear) {
    this.duration = duration
    this.from = from
    this.to = to
    this.easing = easing
  }

  public override func Position(elapsed TimeSpan) float64 {
    let seconds = elapsed.TotalSeconds
    if seconds < 0.0 {
      return from
    }
    if duration <= 0.0 {
      return to
    }
    if seconds == 0.0 {
      return from
    }
    if Done(elapsed) {
      return to
    }
    let t = ease(easing, seconds / duration)
    return from * (1.0 - t) + to * t
  }

  public override func Velocity(elapsed TimeSpan) float64 {
    let seconds = elapsed.TotalSeconds
    if duration <= 0.0 || seconds < 0.0 || seconds >= duration {
      return 0.0
    }
    return (to - from) * tweenSlope(easing, seconds / duration) / duration
  }

  public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= duration
}

private func tweenSlope(easing Easing, t float64) float64 {
  if easing == Easing.EaseIn {
    return 2.0 * t
  }
  if easing == Easing.EaseOut {
    return 2.0 * (1.0 - t)
  }
  return if easing == Easing.EaseInOut { t < 0.5 ? 4.0 * t : 4.0 * (1.0 - t) } else { 1.0 }
}

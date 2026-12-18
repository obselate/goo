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
  return ticks >= float64(Int64.MaxValue) ? TimeSpan.MaxValue : TimeSpan.FromTicks(int64(ticks))
}

internal sealed class LinearTimed(dur float64, from float64, to float64,
  easing Easing = Easing.Linear) : Simulation {

  public override func Position(elapsed TimeSpan) float64 {
    let s = elapsed.TotalSeconds
    if s < 0.0 || (s == 0.0 && dur > 0.0) { return from }
    if dur <= 0.0 || s >= dur { return to }
    let t = ease(easing, s / dur)
    return from * (1.0 - t) + to * t
  }

  public override func Velocity(elapsed TimeSpan) float64 {
    let s = elapsed.TotalSeconds
    if dur <= 0.0 || s < 0.0 || s >= dur { return 0.0 }
    let u = s / dur
    let slope = switch easing {
      case Easing.EaseIn: 2.0 * u
      case Easing.EaseOut: 2.0 * (1.0 - u)
      case Easing.EaseInOut: u < 0.5 ? 4.0 * u : 4.0 * (1.0 - u)
      case _: 1.0
    }
    return (to - from) * slope / dur
  }

  public override func Done(elapsed TimeSpan) bool -> elapsed.TotalSeconds >= dur
}

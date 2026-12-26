package Goo

import System
import System.Collections.Generic
import System.Runtime.ExceptionServices

/// Configures the animation core.
/// Animation durations use TimeSpan. Simulation velocities use units per second.
public shared class Motion {
  private var timeScale float64

  /// Gets or sets the global playback rate. 1 is normal speed; 0 or lower
  /// lands every running animation on its target on the next tick.
  public prop TimeScale float64 { get -> timeScale set -> timeScale = CoreSubMotionFin(value, "value") }

  /// Gets or sets the sim factory used by `To(target)` when no spec is
  /// given. Core wires a 180 ms linear timed sim at startup.
  public prop Default ((float64, float64, float64) -> Simulation) { get; set; }

  /// Creates an exact-duration scalar simulation factory.
  /// @param duration The nonnegative tween duration.
  /// @param easing The easing curve to apply.
  /// @returns A simulation factory.
  public func Tween(duration TimeSpan, easing Easing = Easing.Linear)
    (float64, float64, float64) -> Simulation {
    let s = CoreSubMotionNonNeg(duration.TotalSeconds, "duration")
    if int32(easing) < 0 || int32(easing) > 3 { throw ArgumentOutOfRangeException("easing") }
    return (from float64, to float64, _ float64) -> LinearTimed(s, from, to, easing)
  }

  /// Holds the start value before running a scalar simulation factory.
  /// @param delay The nonnegative delay before the inner simulation starts.
  /// @param spec The inner simulation factory.
  /// @returns A delayed simulation factory.
  public func Delay(delay TimeSpan, spec (float64, float64, float64) -> Simulation)
    (float64, float64, float64) -> Simulation {
    let _ = CoreSubMotionNonNeg(delay.TotalSeconds, "delay")
    let fn = spec ?? throw ArgumentNullException("spec")
    return delay == TimeSpan.Zero ? fn
      : (from float64, to float64, v float64) -> DelayedSimulation(delay, from, fn(from, to, v))
  }

  init {
    TimeScale = 1.0
    Default = Tween(TimeSpan.FromMilliseconds(180.0))
  }
}

private sealed class DelayedSimulation(delay TimeSpan, from float64, inner Simulation) : Simulation {
  private let sim Simulation = inner ?? throw InvalidOperationException("motion specification returned nil")

  public override prop IsInfinite bool { get -> sim.IsInfinite }
  public override func Position(e TimeSpan) float64 -> e < delay ? from : sim.Position(e - delay)
  public override func Velocity(e TimeSpan) float64 -> e < delay ? 0.0 : sim.Velocity(e - delay)
  public override func Done(e TimeSpan) bool -> e >= delay && sim.Done(e - delay)
}

/// Identifies why an animation reached its terminal value. Finished means all
/// simulations ended naturally. ReducedMotion means the host requested less motion.
/// Disabled means Motion.TimeScale is zero or negative and takes precedence.
public enum MotionCompletionReason { Finished; ReducedMotion; Disabled }

internal class MotionPump {
  private var now float64
  private var wallNow float64
  private let active List[MotionParticle] = List[MotionParticle]()
  private let deferred List[MotionParticle] = List[MotionParticle]()
  private let completed List[MotionParticle] = List[MotionParticle]()
  private var sweeping bool
  private var dispatching bool
  private var clearVer int64
  private var count int32
  private var nextGen int64
  internal let Owner Window?
  internal var ReducedMotion bool

  internal init(owner Window? = nil) { Owner = owner }

  internal prop Wake (() -> void)? { get; set; }
  internal prop PaintWake Action? { get; set; }
  internal prop Now float64 { get -> now }
  internal prop WallNow float64 { get -> wallNow }
  internal prop ClearVersion int64 { get -> clearVer }
  internal prop Active bool { get -> count != 0 && (needsFrame(active) || needsFrame(deferred)) }

  private func needsFrame(list List[MotionParticle]) bool {
    for p in list { if p.registrationPump == this && p.RequestsFrame() { return true } }
    return false
  }

  private func live(p MotionParticle, gen int64) bool ->
    p.registrationPump == this && p.registrationGeneration <= gen

  internal func Register(p MotionParticle) {
    if p.registrationPump == this && p.registrationGeneration != 0 { return }
    p.registrationPump?.Deregister(p)
    nextGen++
    p.registrationPump = this
    p.registrationGeneration = nextGen
    let wasEmpty = !Active
    count++
    (sweeping ? deferred : active).Add(p)
    if wasEmpty { Wake?.Invoke() }
  }

  internal func Deregister(p MotionParticle) {
    if !drop(p) || sweeping { return }
    active.Remove(p)
    deferred.Remove(p)
  }

  internal func Sweep(dt float64) -> Sweep(dt, dt)

  internal func Sweep(dt float64, wallDt float64) {
    if sweeping || dispatching { throw InvalidOperationException("MotionPump.Sweep cannot be reentered") }
    let (d, wd) = (CoreSubMotionNonNeg(dt, "dt"), CoreSubMotionNonNeg(wallDt, "wallDt"))
    wallNow += wd
    now += d
    let (orig, gen) = (active.Count, nextGen)
    var failure Exception?
    sweeping = true
    try {
      for i in 0 ... orig {
        let p = active[i]
        if !live(p, gen) || !p.RequestsFrame() { continue }
        var threw = false
        try { if p.Tick(now) { continue } } catch (err Exception) {
          failure = err
          threw = true
        }
        if !threw || p.HasCompletion() {
          let _ = drop(p)
          if p.HasCompletion() { completed.Add(p) }
        }
        if threw { break }
      }
    } finally {
      sweeping = false
      var write = 0
      for i in 0 ... active.Count {
        let p = active[i]
        if live(p, gen) {
          if write != i { active[write] = p }
          write++
        }
      }
      if write < active.Count { active.RemoveRange(write, active.Count - write) }
      for i in 0 ... deferred.Count {
        let p = deferred[i]
        if p.registrationPump == this && p.registrationGeneration > gen && !active.Contains(p) {
          active.Add(p)
        }
      }
      deferred.Clear()
    }
    if completed.Count != 0 {
      let batch = completed.ToArray()
      completed.Clear()
      let ver = clearVer
      dispatching = true
      try {
        for p in batch {
          if clearVer != ver { break }
          let prev = LayoutOrigin.Current
          LayoutOrigin.Current = LayoutCause.Application
          try { p.DeliverCompletion() } catch (err Exception) { failure ??= err }
          finally { LayoutOrigin.Current = prev }
        }
      } finally { dispatching = false }
    }
    if let err = failure { ExceptionDispatchInfo.Capture(err).Throw() }
  }

  internal func Clear() {
    clearVer++
    for p in active { let _ = drop(p) }
    for p in deferred { let _ = drop(p) }
    active.Clear()
    deferred.Clear()
    completed.Clear()
    count = 0
    sweeping = false
  }

  private func drop(p MotionParticle) bool {
    if p.registrationPump != this || p.registrationGeneration == 0 { return false }
    p.registrationPump = nil
    p.registrationGeneration = 0
    count--
    return true
  }
}

internal func motionNodeVisible(node Node?, window Window?) bool {
  guard let n = node, let host = window else { return true }
  if n.Retired || (host.isOpen && !host.IsVisible) { return false }
  var cur Node? = n
  while let a = cur {
    if a.PaintInputHidden { return false }
    cur = a.Parent
  }
  if !n.LogicalLayout.Valid { return true }
  let b = TransformGeometry.BoundsToWindow(n)
  return TransformGeometry.VisibleBoundsToWindow(n,
    ElementRect{ X: float64(b.X), Y: float64(b.Y), Width: float64(b.W), Height: float64(b.H) },
    float64(host.LayoutWidth), float64(host.LayoutHeight)) != nil
}

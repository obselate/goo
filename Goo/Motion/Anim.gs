package Goo

import System
import System.Collections.Generic

internal open class MotionParticle {
  internal var registrationPump MotionPump?
  internal var registrationGeneration int64
  internal open func Tick(now float64) bool;
  internal open func RequestsFrame() bool -> true
  internal open func HasCompletion() bool -> false
  internal open func DeliverCompletion() { }
  internal open func Dispose();
  internal open func Bind(pump MotionPump) { }
  internal open prop PaintSource object? { get -> nil }
  internal open prop PaintDisposed bool { get -> true }
  internal open prop PaintPump MotionPump? { get -> nil }
  internal open func BindPaint(pump MotionPump, node Node) { }
  internal open func UnbindPaint(node Node) { }
}

private sealed class AnimHandle[T](owner Anim[T]) : MotionParticle {
  internal override func Tick(now float64) bool {
    // An error of a custom Simulation or MotionConverter stops the run.
    try { return owner.tickInternal(now) }
    catch (err Exception) { if owner.owner?.CatchError(err, owner.owner!!, true) == nil { rethrow } }
    return false
  }
  internal override func RequestsFrame() bool -> owner.requestsFrameInternal()
  internal override func HasCompletion() bool -> owner.pending != nil
  internal override func DeliverCompletion() -> owner.completeInternal()
  internal override func Dispose() -> owner.disposeInternal()
  internal override func Bind(pump MotionPump) -> owner.bindInternal(pump)
  internal override prop PaintSource object? { get -> owner }
  internal override prop PaintDisposed bool { get -> owner.IsDisposed }
  internal override prop PaintPump MotionPump? { get -> owner.pump }
  internal override func BindPaint(pump MotionPump, node Node) -> owner.BindPaint(pump, node)
  internal override func UnbindPaint(node Node) { owner.targets?.Remove(node) }
}

/// Bridges scalar simulations to a Cell-owned animated value.
/// @typeparam T animated value type
public class Anim[T] {
  private let conv MotionConverter[T]
  private let sims []Simulation?
  private let work []float64
  private let notified []float64
  private let velDims []float64
  private var compared []?float64
  private let onChg Action[T]?
  private let dep StateDependency = StateDependency()
  internal let Handle MotionParticle
  private var cur T
  private var dst T
  private var t0 float64
  private var dtOff float64
  private var paused bool
  private var running bool
  private var disposed bool
  private var mutating bool
  internal var pump MotionPump?
  private var memoT float64 = Double.NaN
  private var memoS float64
  private var memoV T
  internal var pending MotionCompletionReason?
  internal var owner Cell?
  internal var targets List[Node]?
  private var infinite bool
  private var completed CellHandlers[Action[MotionCompletionReason]]

  /// Reports completion once after the owning motion pump settles, on its UI thread.
  /// Retarget, Snap, and disposal cancel pending delivery. A handler may retarget
  /// this animation; the new run advances on a later pump. Handler failures propagate
  /// after the remaining completion batch is delivered, unless the window closes.
  public event Completed Action[MotionCompletionReason] {
    add { completed.Add(value, owner) }
    remove { completed.Remove(value) }
  }

  internal init(initial T, converter MotionConverter[T], owner Cell?, onChange Action[T]?) {
    conv = converter ?? throw ArgumentNullException("converter")
    let n = conv.Dimensions
    if n < 1 { throw ArgumentOutOfRangeException("converter") }
    sims = [n]Simulation?
    work = [n]float64
    notified = [n]float64
    velDims = [n]float64
    conv.Read(initial, Span[float64](work))
    Array.Copy(work, notified, n)
    cur = initial
    dst = initial
    memoV = initial
    this.owner = owner
    onChg = onChange
    Handle = AnimHandle[T](this)
  }

  /// Gets the current value at the current motion clock time.
  /// Subscribes the active Cell build scope when read during Build.
  public prop Value T {
    get {
      requireThread("Anim.Value")
      if ContextEnvironment.HasActiveBuildScope() {
        if let r = StateDependency.Reader() { dep.Read(r) }
      }
      return RawValue
    }
  }

  private func requireThread(operation string) -> pump?.Owner?.requireUiThread(operation)
  private func onUi[TValue](operation string, value TValue) TValue {
    requireThread(operation)
    return value
  }

  internal prop RawValue T {
    get {
      if !running || paused || pump == nil { return cur }
      let now = nowVal()
      return memoT == now && memoS == Motion.TimeScale ? memoV : memoize(now)
    }
  }

  /// Gets the target value for the current or last animation.
  public prop Target T { get -> onUi("Anim.Target", dst) }

  /// Gets the current velocity in converter-coordinate units per second.
  /// A resting or paused animation reports zero velocity in every dimension.
  public prop Velocity MotionVelocity {
    get {
      requireThread("Anim.Velocity")
      if !running || paused || disposed || pump == nil { return MotionVelocity.Uniform(0.0) }
      let dt = secondsToTimeSpan(elapsedAt(nowVal()))
      for i in 0 ... sims.Length { velDims[i] = simAt(i).Velocity(dt) }
      return velDims.Length == 1 ? MotionVelocity.Uniform(velDims[0]) : MotionVelocity.Components(velDims)
    }
  }

  /// Gets whether an animation is active, including while paused.
  public prop IsRunning bool { get -> onUi("Anim.IsRunning", running) }
  /// Gets whether this animation is paused. A paused animation remains running.
  public prop IsPaused bool { get -> onUi("Anim.IsPaused", paused) }
  /// Gets whether the owning Cell has disposed this animation.
  public prop IsDisposed bool { get -> disposed }

  internal func BindPaint(p MotionPump, node Node) {
    if pump != p { throw InvalidOperationException("A paint animation must belong to the element's window") }
    (targets ??= List[Node]()).Add(node)
  }

  private func wakePaint() { if let ts = targets && ts.Count > 0 { pump?.PaintWake?.Invoke() } }

  /// Animates toward target with Motion.Default.
  /// Does nothing when target is the current Target, unless the animation is paused.
  /// Pass a specification or a velocity to start again.
  /// @param target value to animate toward
  public func To(target T) {
    requireThread("Anim.To")
    if paused || !isEqual(target, dst) { start(target) }
  }

  private func start(target T) -> retarget(target, MotionVelocity{}, false, true, nil, nil)

  private func isEqual(a T, b T) bool {
    let n = sims.Length
    let both = Span[float64](compared ??= [n * 2]float64)
    conv.Read(a, both.Slice(0, n))
    conv.Read(b, both.Slice(n))
    return both.Slice(0, n).SequenceEqual(both.Slice(n))
  }

  /// Animates toward target with one shared or one-per-dimension specification.
  /// @param target value to animate toward
  /// @param spec first specification
  /// @param specs remaining specifications, empty for shared behavior
  public func To(target T, spec (float64, float64, float64) -> Simulation,
    specs ... ((float64, float64, float64) -> Simulation)) ->
    retarget(target, MotionVelocity{}, false, false, spec, specs)

  /// Snaps to the start value, then animates with Motion.Default.
  /// Restarts on every call. Call it from an event, Mounted or a callback, not unconditionally in Build.
  /// @param from value to start from
  /// @param to value to animate toward
  public func Play(from T, to T) {
    requireThread("Anim.Play")
    Snap(from)
    start(to)
  }

  /// Snaps to the start value, then animates toward the target.
  /// Restarts on every call. Call it from an event, Mounted or a callback, not unconditionally in Build.
  /// @param from value to start from
  /// @param to value to animate toward
  /// @param spec first specification
  /// @param specs remaining specifications, empty for shared behavior
  public func Play(from T, to T, spec (float64, float64, float64) -> Simulation,
    specs ... ((float64, float64, float64) -> Simulation)) {
    requireThread("Anim.Play")
    Snap(from)
    To(to, spec, specs)
  }

  /// Animates toward target with an explicit initial converter-coordinate velocity.
  /// @param target value to animate toward
  /// @param velocity uniform or dimension-ordered initial velocity
  public func To(target T, velocity MotionVelocity) -> retarget(target, velocity, true, true, nil, nil)

  /// Animates toward target with explicit velocity and shared or per-dimension specifications.
  /// @param target value to animate toward
  /// @param velocity uniform or dimension-ordered initial velocity
  /// @param spec first specification
  /// @param specs remaining specifications, empty for shared behavior
  public func To(target T, velocity MotionVelocity, spec (float64, float64, float64) -> Simulation,
    specs ... ((float64, float64, float64) -> Simulation)) ->
    retarget(target, velocity, true, false, spec, specs)

  private func mutate(fn Action) {
    if disposed { return }
    if mutating { throw InvalidOperationException("Anim cannot be mutated during a motion callback") }
    mutating = true
    try { fn() } finally { mutating = false }
  }

  /// Holds the current value until Resume, retargeting, or forced completion.
  public func Pause() {
    requireThread("Anim.Pause")
    if !running || paused { return }
    mutate(() -> {
      let now = nowVal()
      cur = memoize(now)
      dtOff = elapsedAt(now)
      paused = true
    })
  }

  /// Continues a paused animation from its held elapsed time.
  public func Resume() {
    requireThread("Anim.Resume")
    if !paused { return }
    mutate(() -> {
      t0 = nowVal()
      paused = false
      memoT = Double.NaN
    })
  }

  /// Sets elapsed time on an active Motion.Tween animation, preserving pause state.
  /// Times beyond the duration land on the target. Completion is delivered on the
  /// next pump, even when paused. Non-tween or inactive animations throw InvalidOperationException.
  /// @param elapsed nonnegative elapsed time, independent of TimeScale
  public func Seek(elapsed TimeSpan) {
    requireThread("Anim.Seek")
    mutate(() -> {
      let s = CoreSubMotionNonNeg(elapsed.TotalSeconds, "elapsed")
      if !running { throw InvalidOperationException("Seek requires an active Motion.Tween animation") }
      for i in 0 ... sims.Length {
        if !(simAt(i) is LinearTimed) {
          throw InvalidOperationException("Seek requires Motion.Tween in every dimension")
        }
      }
      dtOff = s
      t0 = nowVal()
      memoT = Double.NaN
      cur = memoize(t0)
      notifyOwner(cur)
    })
  }

  /// Snaps to value, stops all scalar simulations, and rebuilds every Cell that reads Value.
  /// Does nothing when the animation rests at an equal value. A build in progress reads the new value.
  /// @param value value to set
  public func Snap(value T) {
    requireThread("Anim.Snap")
    if !disposed && (running || !isEqual(value, cur)) { applySnap(value) }
  }

  private func applySnap(value T) {
    mutate(() -> {
      conv.Read(value, Span[float64](work))
      cur = value
      dst = value
      stopSims(true)
      notifyOwner(value)
    })
  }

  private func retarget(target T, vel MotionVelocity, explicitVel bool, useDef bool,
    spec ((float64, float64, float64) -> Simulation)?,
    specs ([]((float64, float64, float64) -> Simulation))?) {
    requireThread("Anim.To")
    mutate(() -> {
      let n = sims.Length
      let defSpec = useDef
        ? (Motion.Default ?? throw InvalidOperationException("Motion.Default is nil"))
        : (spec ?? throw ArgumentNullException("spec"))
      if let extra = specs {
        if extra.Length > 0 && extra.Length + 1 != n {
          throw ArgumentException("spec count must be one or match converter dimensions", "specs")
        }
        for s in extra { if s == nil { throw ArgumentNullException("specs") } }
      }
      let (toDims, next) = ([n]float64, [n]Simulation?)
      conv.Read(target, Span[float64](toDims))
      if running && pump != nil {
        let dt = secondsToTimeSpan(elapsedAt(nowVal()))
        for i in 0 ... n {
          let s = simAt(i)
          work[i] = s.Position(dt)
          velDims[i] = paused ? 0.0 : s.Velocity(dt)
        }
      } else { Array.Clear(velDims, 0, n) }
      if explicitVel { vel.CopyInto(velDims) }
      var allInf = true
      for i in 0 ... n {
        let fn = if let extra = specs && extra.Length > 0 && i > 0 { extra[i - 1] } else { defSpec }
        let built = fn(work[i], toDims[i], velDims[i])
          ?? throw InvalidOperationException("motion specification returned nil")
        next[i] = built
        if !built.IsInfinite { allInf = false }
      }
      Array.Copy(next, sims, n)
      resetRun(true)
      infinite = allInf
      dst = target
      t0 = nowVal()
      if let p = pump && Handle.registrationPump != p { p.Register(Handle) }
    })
  }

  private func resetRun(run bool) {
    running = run
    paused = false
    pending = nil
    dtOff = 0.0
    memoT = Double.NaN
  }

  private func stopSims(dereg bool) {
    resetRun(false)
    Array.Clear(sims, 0, sims.Length)
    if dereg { Handle.registrationPump?.Deregister(Handle) }
  }

  private func memoize(now float64) T {
    let dt = secondsToTimeSpan(elapsedAt(now))
    for i in 0 ... sims.Length { work[i] = simAt(i).Position(dt) }
    memoT = now
    memoS = Motion.TimeScale
    memoV = conv.Write(ReadOnlySpan[float64](work))
    return memoV
  }

  internal func disposeInternal() {
    if disposed { return }
    disposed = true
    wakePaint()
    try { if running { cur = RawValue } } finally {
      stopSims(true)
      pump = nil
      owner = nil
      targets?.Clear()
    }
  }

  private func finish(value T, reason MotionCompletionReason) bool {
    cur = value
    stopSims(false)
    pending = reason
    notifyOwner(value)
    return false
  }

  private prop instant bool { get -> Motion.TimeScale <= 0.0 || pump?.ReducedMotion == true }

  internal func tickInternal(time float64) bool {
    if !running { return false }
    if instant {
      conv.Read(dst, Span[float64](work))
      return finish(dst, Motion.TimeScale <= 0.0
        ? MotionCompletionReason.Disabled : MotionCompletionReason.ReducedMotion)
    }
    let now = infinite ? (pump?.WallNow ?? time) : time
    let dt = secondsToTimeSpan(elapsedAt(now))
    var done = true
    for i in 0 ... sims.Length { if !simAt(i).Done(dt) { done = false } }
    if done { return finish(memoize(now), MotionCompletionReason.Finished) }
    if !paused {
      let value = memoize(now)
      if !ReadOnlySpan[float64](work).SequenceEqual(notified) { notifyOwner(value) }
    }
    return true
  }

  internal func requestsFrameInternal() bool {
    if !infinite || instant { return true }
    let w = pump?.Owner
    if let list = targets && list.Count > 0 {
      for i in 0 ... list.Count { if motionNodeVisible(list[i], w) { return true } }
      return false
    }
    return (dep.HasReaders || onChg != nil) && motionNodeVisible(owner?.mountedNode, w)
  }

  private func notifyOwner(value T) {
    Array.Copy(work, notified, work.Length)
    dep.Changed()
    if onChg != nil {
      let prev = mutating
      mutating = true
      try { report(value) } finally { mutating = prev }
    }
    wakePaint()
  }

  private func report(value T) {
    guard let fn = onChg else { return }
    try { fn(value) } catch (err Exception) { if !CallbackDispatch.Take(err, owner) { rethrow } }
  }

  internal func completeInternal() {
    guard let reason = pending else { return }
    pending = nil
    if !disposed { completed.Raise(reason, (h, v) -> h(v)) }
  }

  private func nowVal() float64 -> if let p = pump { infinite ? p.WallNow : p.Now } else { 0.0 }

  internal func bindInternal(p MotionPump) {
    if disposed || pump == p { return }
    if let ts = targets && ts.Count > 0 {
      throw InvalidOperationException("A paint animation cannot move to another window while bound")
    }
    Handle.registrationPump?.Deregister(Handle)
    pump = p
    if running {
      t0 = nowVal()
      memoT = Double.NaN
      p.Register(Handle)
    }
  }

  private func elapsedAt(now float64) float64 -> paused ? dtOff : dtOff + (now - t0) * Motion.TimeScale
  private func simAt(i int32) Simulation -> sims[i] ?? throw InvalidOperationException("missing simulation")
}

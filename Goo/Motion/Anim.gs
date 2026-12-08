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
  internal open func Bind(pump MotionPump);
}

internal sealed class AnimHandle[T] : MotionParticle {
  private let owner Anim[T]

  internal init(owner Anim[T]) { this.owner = owner }

  internal override func Tick(now float64) bool -> owner.tickInternal(now)
  internal override func RequestsFrame() bool -> owner.requestsFrameInternal()
  internal override func HasCompletion() bool -> owner.hasCompletionInternal()
  internal override func DeliverCompletion() { owner.completeInternal() }
  internal override func Dispose() { owner.disposeInternal() }
  internal override func Bind(pump MotionPump) { owner.bindInternal(pump) }
}

/// Bridges scalar simulations to a Cell-owned animated value.
/// @typeparam T animated value type
public class Anim[T] {
  private let converter MotionConverter[T]
  private let sims []Simulation?
  private let nextSims []Simulation?
  private let work []float64
  private let notified []float64
  private let toDims []float64
  private let velDims []float64
  private let velRead []float64
  private let invalidate Action?
  private let onChange Action[T]?
  private let dependency StateDependency = StateDependency()
  private let handle AnimHandle[T]
  private var currentT T
  private var toT T
  private var startTime float64
  private var elapsedOffset float64
  private var paused bool
  private var running bool
  private var disposed bool
  private var mutating bool
  private var boundPump MotionPump?
  private var memoTime float64
  private var memoScale float64
  private var memoValue T
  private var memoValid bool
  private var pendingCompletion MotionCompletionReason?
  private var owner Cell?
  private var paintTargets List[Node]?
  private var infinite bool

  /// Reports completion once after the owning motion pump settles, on its UI thread.
  /// Retarget, Set, Snap, and disposal cancel pending delivery. A handler may retarget
  /// this animation; the new run advances on a later pump. Handler failures propagate
  /// after the remaining completion batch is delivered, unless the window closes.
  public event Completed Action[MotionCompletionReason]

  internal init(initial T, converter MotionConverter[T], invalidate Action?, onChange Action[T]?) {
    if converter == nil {
      throw ArgumentNullException("converter")
    }
    let dimensions = converter.Dimensions
    if dimensions < 1 {
      throw ArgumentOutOfRangeException("converter")
    }
    this.converter = converter
    sims = [dimensions]Simulation?
    nextSims = [dimensions]Simulation?
    work = [dimensions]float64
    notified = [dimensions]float64
    toDims = [dimensions]float64
    velDims = [dimensions]float64
    velRead = [dimensions]float64
    converter.Read(initial, Span[float64](work))
    for var i = 0; i < dimensions; i++ { notified[i] = work[i] }
    currentT = initial
    toT = initial
    memoValue = initial
    this.invalidate = invalidate
    this.onChange = onChange
    handle = AnimHandle[T](this)
  }

  /// Gets the current value at the current motion clock time.
  /// Subscribes the active Cell build scope when read during Build.
  public prop Value T {
    get {
      if ContextEnvironment.HasActiveBuildScope() {
        if let reader = StateDependency.Reader() { dependency.Read(reader) }
      }
      return RawValue
    }
  }

  internal prop RawValue T {
    get {
      if !running || paused {
        return currentT
      }
      if boundPump == nil { return currentT }
      let now = currentNow()
      return if memoValid && memoTime == now && memoScale == Motion.TimeScale { memoValue } else { memoize(now) }
    }
  }

  /// Gets the target value for the current or last animation.
  public prop Target T{ get -> toT }

  /// Gets the current velocity in converter-coordinate units per second.
  /// A resting or paused animation reports zero velocity in every dimension.
  public prop Velocity MotionVelocity{
    get {
      if !running || paused || disposed {
        return zeroVelocity()
      }
      if boundPump == nil { return zeroVelocity() }
      let elapsed = elapsedAt(currentNow())
      for var i = 0; i < sims.Length; i++ {
        velRead[i] = simAt(i).Velocity(elapsed)
      }
      return if velRead.Length == 1 { MotionVelocity.Uniform(velRead[0]) } else { MotionVelocity.Components(velRead) }
    }
  }

  /// Gets whether an animation is active, including while paused.
  public prop IsRunning bool{ get -> running }

  /// Gets whether this animation is paused. A paused animation remains running.
  public prop IsPaused bool{ get -> paused }

  /// Gets whether the owning Cell has disposed this animation.
  public prop IsDisposed bool{ get -> disposed }

  internal prop Handle MotionParticle{ get -> handle }
  internal prop PaintPump MotionPump? { get -> boundPump }
  internal func SetOwner(cell Cell) { owner = cell }

  internal func BindPaint(pump MotionPump, node Node) {
    if boundPump != pump {
      throw InvalidOperationException("A paint animation must belong to the element's window")
    }
    paintTargets ??= List[Node]()
    paintTargets!!.Add(node)
  }

  internal func UnbindPaint(node Node) { paintTargets?.Remove(node) }

  private func wakePaint() {
    if paintTargets?.Count > 0 { boundPump?.PaintWake?.Invoke() }
  }

  /// Animates toward target with Motion.Default.
  /// @param target value to animate toward
  public func To(target T) {
    retargetDefault(target, MotionVelocity{}, false)
  }

  /// Animates toward target with one shared or one-per-dimension specification.
  /// @param target value to animate toward
  /// @param spec first specification
  /// @param specs remaining specifications, empty for shared behavior
  public func To(
    target T,
    spec(float64, float64, float64) -> Simulation,
    specs ... ((float64, float64, float64) -> Simulation)) {
      retargetRequired(target, MotionVelocity{}, false, spec, specs)
    }

  /// Snaps to the start value, then animates with Motion.Default.
  /// Restarts on every call. Call it from an event, Mounted or a callback, not unconditionally in Build.
  /// @param from value to start from
  /// @param to value to animate toward
  public func Play(from T, to T) {
    Snap(from)
    To(to)
  }

  /// Snaps to the start value, then animates toward the target.
  /// Restarts on every call. Call it from an event, Mounted or a callback, not unconditionally in Build.
  /// @param from value to start from
  /// @param to value to animate toward
  /// @param spec first specification
  /// @param specs remaining specifications, empty for shared behavior
  public func Play(
    from T,
    to T,
    spec(float64, float64, float64) -> Simulation,
    specs ... ((float64, float64, float64) -> Simulation)) {
      Snap(from)
      To(to, spec, specs)
    }

  /// Animates toward target with an explicit initial converter-coordinate velocity.
  /// @param target value to animate toward
  /// @param velocity uniform or dimension-ordered initial velocity
  public func To(target T, velocity MotionVelocity) {
    retargetDefault(target, velocity, true)
  }

  /// Animates toward target with explicit velocity and shared or per-dimension specifications.
  /// @param target value to animate toward
  /// @param velocity uniform or dimension-ordered initial velocity
  /// @param spec first specification
  /// @param specs remaining specifications, empty for shared behavior
  public func To(
    target T,
    velocity MotionVelocity,
    spec(float64, float64, float64) -> Simulation,
    specs ... ((float64, float64, float64) -> Simulation)) {
      retargetRequired(target, velocity, true, spec, specs)
    }

  /// Holds the current value until Resume, retargeting, or forced completion.
  public func Pause() {
    if disposed || !running || paused { return }
    beginMutation()
    try {
      let now = currentNow()
      currentT = memoize(now)
      elapsedOffset = elapsedAt(now)
      paused = true
    } finally {
      mutating = false
    }
  }

  /// Continues a paused animation from its held elapsed time.
  public func Resume() {
    if disposed || !paused { return }
    beginMutation()
    try {
      startTime = currentNow()
      paused = false
      memoValid = false
    } finally {
      mutating = false
    }
  }

  /// Sets elapsed time on an active Motion.Tween animation, preserving pause state.
  /// Times beyond the duration land on the target. Completion is delivered on the
  /// next pump, even when paused. Non-tween or inactive animations throw InvalidOperationException.
  /// @param elapsedMs finite, nonnegative elapsed milliseconds, independent of TimeScale
  public func Seek(elapsedMs float64) {
    if disposed { return }
    beginMutation()
    try {
      if !motionFinite(elapsedMs) || elapsedMs < 0.0 {
        throw ArgumentOutOfRangeException("elapsedMs")
      }
      if !running {
        throw InvalidOperationException("Seek requires an active Motion.Tween animation")
      }
      for var i = 0; i < sims.Length; i++ {
        if !(simAt(i) is LinearTimed) {
          throw InvalidOperationException("Seek requires Motion.Tween in every dimension")
        }
      }
      elapsedOffset = elapsedMs / 1000.0
      startTime = currentNow()
      memoValid = false
      currentT = memoize(startTime)
      notifyOwner(currentT)
    } finally {
      mutating = false
    }
  }

  /// Sets elapsed time on an active Motion.Tween animation, preserving pause state.
  public func Seek(elapsed TimeSpan) { Seek(elapsed.TotalMilliseconds) }

  /// Snaps to value, stops all scalar simulations, and notifies the owner.
  /// @param value value to set
  public func Set(value T) {
    applySnap(value, true)
  }

  /// Snaps to value and stops all scalar simulations without invalidating the
  /// owner. Safe during Build; the build in progress reads the new value.
  /// @param value value to set
  public func Snap(value T) {
    applySnap(value, false)
  }

  private func applySnap(value T, notify bool) {
    if disposed {
      return
    }
    if notify && Cell.IsBuilding {
      throw InvalidOperationException("Anim.Set cannot be called during Build: use Snap during Build or Set from an event handler.")
    }
    beginMutation()
    try {
      converter.Read(value, Span[float64](toDims))
      if notify {
        dependency.Changed()
        if let rebuild = invalidate {
          rebuild()
        }
      }
      for var i = 0; i < work.Length; i++ {
        work[i] = toDims[i]
        notified[i] = toDims[i]
        sims[i] = nil
        nextSims[i] = nil
      }
      currentT = value
      toT = value
      memoValid = false
      running = false
      paused = false
      pendingCompletion = nil
      if let owner = handle.registrationPump {
        owner.Deregister(handle)
      }
      wakePaint()
      if notify {
        notifyChange(value)
      }
    } finally {
      mutating = false
    }
  }

  private func zeroVelocity() MotionVelocity -> MotionVelocity.Uniform(0.0)

  private func retargetDefault(target T, velocity MotionVelocity, explicitVelocity bool) {
    if disposed {
      return
    }
    beginMutation()
    var committed = false
    try {
      let spec = Motion.Default
      if spec == nil {
        throw InvalidOperationException("Motion.Default is nil")
      }
      committed = buildSims(target, velocity, explicitVelocity, (i int32) -> spec)
    } finally {
      if !committed {
        clearNextSims()
      }
      mutating = false
    }
  }

  private func retargetRequired(
    target T,
    velocity MotionVelocity,
    explicitVelocity bool,
    spec(float64, float64, float64) -> Simulation,
    specs ... ((float64, float64, float64) -> Simulation)) {
      if disposed {
        return
      }
      beginMutation()
      var committed = false
      try {
        validateRequiredSpecs(spec, specs)
        committed = buildSims(target, velocity, explicitVelocity,
          (i int32) -> specs.Length == 0 || i == 0 ? spec : specs[i - 1])
      } finally {
        if !committed {
          clearNextSims()
        }
        mutating = false
      }
    }

  private func buildSims(target T, velocity MotionVelocity, explicitVelocity bool,
    selectSpec(int32) -> (float64, float64, float64) -> Simulation) bool{
      let now = prepareRetarget(target, velocity, explicitVelocity)
      for var i = 0; i < sims.Length; i++ {
        let built = selectSpec(i)(work[i], toDims[i], velDims[i])
        if built == nil {
          throw InvalidOperationException("motion specification returned nil")
        }
        nextSims[i] = built
      }
      commitRetarget(target, now)
      return true
    }

  private func prepareRetarget(target T, velocity MotionVelocity, explicitVelocity bool) float64 {
    converter.Read(target, Span[float64](toDims))
    let now = currentNow()
    if running && boundPump != nil {
      let elapsed = elapsedAt(now)
      for var i = 0; i < sims.Length; i++ {
        let sim = simAt(i)
        work[i] = sim.Position(elapsed)
        velDims[i] = if paused { 0.0 } else { sim.Velocity(elapsed) }
      }
    } else {
      for var i = 0; i < velDims.Length; i++ {
        velDims[i] = 0.0
      }
    }
    if explicitVelocity {
      velocity.CopyInto(velDims)
    }
    return now
  }

  private func commitRetarget(target T, now float64) {
    pendingCompletion = nil
    for var i = 0; i < sims.Length; i++ {
      sims[i] = nextSims[i]
      nextSims[i] = nil
    }
    toT = target
    infinite = true
    for sim in sims {
      if sim?.IsInfinite != true { infinite = false }
    }
    startTime = if infinite { boundPump?.WallNow ?? now } else { boundPump?.Now ?? now }
    elapsedOffset = 0.0
    paused = false
    memoValid = false
    running = true
    if let pump = boundPump {
      if handle.registrationPump != pump {
        pump.Register(handle)
      }
    }
  }

  private func validateRequiredSpecs(
    spec(float64, float64, float64) -> Simulation,
    specs []((float64, float64, float64) -> Simulation)) {
      let count = specs.Length + 1
      if count != 1 && count != sims.Length {
        throw ArgumentException("spec count must be one or match converter dimensions", "specs")
      }
      if spec == nil {
        throw ArgumentNullException("spec")
      }
      for var i = 0; i < specs.Length; i++ {
        if specs[i] == nil {
          throw ArgumentNullException("specs")
        }
      }
    }

  private func beginMutation() {
    if mutating {
      throw InvalidOperationException("Anim cannot be mutated while a motion callback is running")
    }
    mutating = true
  }

  private func clearNextSims() {
    for var i = 0; i < nextSims.Length; i++ {
      nextSims[i] = nil
    }
  }

  private func memoize(now float64) T {
    let scale = Motion.TimeScale
    let elapsed = elapsedAt(now)
    for var i = 0; i < sims.Length; i++ {
      work[i] = simAt(i).Position(elapsed)
    }
    let value = converter.Write(ReadOnlySpan[float64](work))
    memoTime = now
    memoScale = scale
    memoValue = value
    memoValid = true
    return value
  }

  internal func disposeInternal() {
    if disposed {
      return
    }
    disposed = true
    wakePaint()
    try {
      if running {
        currentT = RawValue
      }
    } finally {
      running = false
      paused = false
      pendingCompletion = nil
      if let owner = handle.registrationPump {
        owner.Deregister(handle)
      }
      boundPump = nil
      owner = nil
      paintTargets?.Clear()
      memoValid = false
      for var i = 0; i < sims.Length; i++ {
        sims[i] = nil
        nextSims[i] = nil
      }
    }
  }

  internal func tickInternal(time float64) bool {
    let now = if infinite { boundPump?.WallNow ?? time } else { time }
    if !running {
      return false
    }
    if Motion.TimeScale <= 0.0 || boundPump?.ReducedMotion == true {
      converter.Read(toT, Span[float64](work))
      currentT = toT
      running = false
      paused = false
      clearSims()
      pendingCompletion = if Motion.TimeScale <= 0.0 { MotionCompletionReason.Disabled }
        else { MotionCompletionReason.ReducedMotion }
      notifyOwner(currentT)
      return false
    }
    let elapsed = elapsedAt(now)
    var done = true
    for var i = 0; i < sims.Length; i++ {
      if !simAt(i).Done(elapsed) {
        done = false
      }
    }
    if done {
      currentT = memoize(now)
      running = false
      paused = false
      clearSims()
      memoValid = false
      pendingCompletion = MotionCompletionReason.Finished
      notifyOwner(currentT)
      return false
    }
    if paused { return true }
    let value = memoize(now)
    var changed = false
    for var i = 0; i < work.Length; i++ {
      if work[i] != notified[i] { changed = true }
    }
    if changed {
      notifyOwner(value)
    }
    return true
  }

  internal func requestsFrameInternal() bool {
    if !infinite || Motion.TimeScale <= 0.0 || boundPump?.ReducedMotion == true { return true }
    let window = boundPump?.Owner
    if paintTargets?.Count > 0 {
      for node in paintTargets!! {
        if motionNodeVisible(node, window) { return true }
      }
      return false
    }
    return (dependency.HasReaders || invalidate != nil || onChange != nil)
      && motionNodeVisible(owner?.mountedNode, window)
  }

  private func notifyOwner(value T) {
    for var i = 0; i < work.Length; i++ { notified[i] = work[i] }
    dependency.Changed()
    if let rebuild = invalidate {
      rebuild()
    }
    notifyChange(value)
    wakePaint()
  }

  private func notifyChange(value T) {
    guard let changed = onChange else {
      return
    }
    let wasMutating = mutating
    mutating = true
    try {
      changed(value)
    } finally {
      mutating = wasMutating
    }
  }
  internal func hasCompletionInternal() bool -> pendingCompletion != nil

  internal func completeInternal() {
    guard let reason = pendingCompletion else { return }
    pendingCompletion = nil
    if !disposed { Completed?.Invoke(reason) }
  }
  private func currentNow() float64 {
    guard let pump = boundPump else {
      return 0.0
    }
    return if infinite { pump.WallNow } else { pump.Now }
  }

  internal func bindInternal(pump MotionPump) {
    if disposed || boundPump == pump {
      return
    }
    if paintTargets?.Count > 0 && boundPump != pump {
      throw InvalidOperationException("A paint animation cannot move to another window while bound")
    }
    if let owner = handle.registrationPump {
      owner.Deregister(handle)
    }
    boundPump = pump
    if running {
      startTime = currentNow()
      memoValid = false
      pump.Register(handle)
    }
  }

  private func clearSims() {
    for var i = 0; i < sims.Length; i++ {
      sims[i] = nil
    }
  }

  private func elapsedAt(now float64) float64 ->
    if paused { elapsedOffset } else { elapsedOffset + (now - startTime) * Motion.TimeScale }

  private func simAt(i int32) Simulation {
    guard let sim = sims[i] else {
      throw InvalidOperationException("running animation is missing a simulation")
    }
    return sim
  }
}

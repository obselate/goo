package Goo

import System
import System.Collections.Generic
import System.Numerics

internal enum LayoutCause { None; Application; Environment }

internal shared class LayoutOrigin {
  @ThreadStatic private var current LayoutCause
  @ThreadStatic internal var Baseline bool
  @ThreadStatic internal var TrackPresentation bool
  internal prop Current LayoutCause {
    get -> current == LayoutCause.None ? LayoutCause.Application : current
    set(v) -> current = v
  }
  internal func Combine(a LayoutCause, b LayoutCause) LayoutCause -> LayoutCause(int32(a) | int32(b))
  internal func IsApplication(c LayoutCause) bool -> (int32(c) & int32(LayoutCause.Application)) != 0
}

internal enum LayoutTransitionPhase { Immediate; Staged; StandaloneSizes; StandalonePositions }

/// Describes an opt-in transition for application changes to computed bounds using Duration and Easing, or a custom SimulationFactory.
/// Environment changes apply at once and preserve the current application offset and velocity.
public struct LayoutTransition : IEquatable[LayoutTransition] {
  /// Gets or sets the transition duration when SimulationFactory is nil.
  public prop Duration TimeSpan { get; init; }
  /// Gets or sets the easing curve when SimulationFactory is nil.
  public prop Easing Easing { get; init; }
  /// Creates an optional simulation for each changed size axis and each position axis not handled by animated size placement.
  /// Omission uses Duration and Easing.
  /// The simulation starts at from with the supplied velocity and settles at to.
  public prop SimulationFactory ((float64, float64, float64) -> Simulation)? { get; init; }

  /// Initializes a default layout transition.
  public init() { }

  /// Initializes a timed layout transition from a TimeSpan.
  public init(duration TimeSpan, easing Easing = Easing.EaseOut) {
    Duration = duration
    Easing = easing
  }

  /// Initializes a layout transition driven by a custom simulation factory.
  public init(simulationFactory (float64, float64, float64) -> Simulation) {
    SimulationFactory = simulationFactory ?? throw ArgumentNullException("simulationFactory")
  }

  /// Reports whether this layout transition equals another.
  public func Equals(other LayoutTransition) bool ->
    Duration == other.Duration && Easing == other.Easing
      && Object.Equals(SimulationFactory, other.SimulationFactory)

  /// Reports whether this layout transition equals another object.
  public override func Equals(obj object?) bool -> if obj is LayoutTransition o { Equals(o) } else { false }

  /// Returns a hash code consistent with value equality.
  public override func GetHashCode() int32 -> HashCode.Combine(Duration, int32(Easing), SimulationFactory)
}

/// Reports whether two layout transitions are equal.
public func (left LayoutTransition) operator == (right LayoutTransition) bool -> left.Equals(right)
/// Reports whether two layout transitions differ.
public func (left LayoutTransition) operator != (right LayoutTransition) bool -> !left.Equals(right)

private data struct TransitionAxis(Sim Simulation?, Offset float32, Start float64)
private data struct LayoutSnap(Target Rect, Ideal Vector2, Place Vector2)

internal sealed class LayoutTransitionState(n Node) : MotionParticle {
  internal let Node Node = n
  private var onInvalid Action[ReconcileEffects]?
  private var cur LayoutSnap
  private var baseSnap LayoutSnap
  private let axes []TransitionAxis = [4]TransitionAxis
  private var hasBounds bool
  private var disposed bool
  private var pump MotionPump?
  internal var Value LayoutTransition
  private var baseValid bool
  private var stagedFresh bool

  internal prop SizeOffset Vector2 { get -> Vector2(axes[2].Offset, axes[3].Offset) }
  internal prop HasSizeOffset bool { get -> axes[2].Offset != 0.0F || axes[3].Offset != 0.0F }

  internal func Configure(value LayoutTransition, pump MotionPump?, cb Action[ReconcileEffects]?) {
    onInvalid = cb
    Value = value
    if let o = registrationPump && pump != o { o.Deregister(this) }
    if this.pump != pump {
      this.pump?.Owner?.RemoveLayoutTransition(this)
      pump?.Owner?.AddLayoutTransition(this)
      Array.Clear(axes, 0, 4)
      this.pump = pump
    }
  }

  internal func Resolve(baseX float32, baseY float32, localX float32, localY float32,
    width float32, height float32, phase LayoutTransitionPhase,
    placementX float32 = 0.0F, placementY float32 = 0.0F,
    idealX float32 = 0.0F, idealY float32 = 0.0F) Rect {
    if phase == LayoutTransitionPhase.StandaloneSizes && !baseValid && !stagedFresh {
      if let p = pump { let _ = sample(p.Now) }
      BeginApplication()
    }
    if phase == LayoutTransitionPhase.Staged && !hasBounds { stagedFresh = true }
    hasBounds = true
    let prev = cur.Target
    let ll = Node.LogicalLayout
    let rawOff = ll.Valid ? Vector2(ll.Raw.X - ll.Snapped.X, ll.Raw.Y - ll.Snapped.Y) : Vector2.Zero
    cur = LayoutSnap(Rect{ X: localX, Y: localY, W: width, H: height },
      Vector2(localX + idealX, localY + idealY) + rawOff, Vector2(placementX, placementY))
    if phase == LayoutTransitionPhase.StandaloneSizes { commitSize(prev) }
    else if phase == LayoutTransitionPhase.StandalonePositions { CommitApplication() }
    return Rect{ X: baseX + axes[0].Offset, Y: baseY + axes[1].Offset,
      W: MathF.Max(0.0F, width + axes[2].Offset), H: MathF.Max(0.0F, height + axes[3].Offset) }
  }

  internal func BeginApplication() {
    baseSnap = cur
    baseValid = hasBounds && !Node.Retired
    stagedFresh = !hasBounds
  }

  internal func CommitSize() -> commitSize(baseSnap.Target)

  private func animatePair(a int32, d0 float32, d1 float32) {
    if (d0 == 0.0F && d1 == 0.0F) || !canAnimate() { return }
    retarget(a, axes[a].Offset + d0)
    retarget(a + 1, axes[a + 1].Offset + d1)
    guard let p = pump else { return }
    if sample(p.Now) { p.Register(this) } else { p.Deregister(this) }
    notify()
  }

  private func commitSize(b Rect) {
    if baseValid && hasBounds && !Node.Retired { animatePair(2, b.W - cur.Target.W, b.H - cur.Target.H) }
  }

  internal func CommitApplication() {
    stagedFresh = false
    let ok = baseValid
    baseValid = false
    if !ok || !hasBounds || Node.Retired { return }
    let d = Vector2(baseSnap.Target.X - cur.Target.X, baseSnap.Target.Y - cur.Target.Y)
      + baseSnap.Place - cur.Place
    animatePair(0, posDelta(d.X, baseSnap.Ideal.X, cur.Ideal.X),
      posDelta(d.Y, baseSnap.Ideal.Y, cur.Ideal.Y))
  }

  internal func AbortApplication() {
    if stagedFresh { hasBounds = false }
    stagedFresh = false
    if baseValid { cur = baseSnap }
    baseValid = false
  }

  private func posDelta(vis float32, o float32, n float32) float32 {
    let s = MathF.Max(MathF.Abs(o), MathF.Abs(n))
    return MathF.Abs(o - n) <= 4.0F * (MathF.BitIncrement(s) - s) ? 0.0F : vis
  }

  private func canAnimate() bool {
    if pump != nil && pump?.ReducedMotion != true && Motion.TimeScale > 0.0
      && (Value.SimulationFactory != nil || Value.Duration > TimeSpan.Zero) { return true }
    Array.Clear(axes, 0, 4)
    pump?.Deregister(this)
    return false
  }

  private func elapsed(now float64, start float64) TimeSpan ->
    secondsToTimeSpan(Math.Max(0.0, now - start) * Motion.TimeScale)

  private func retarget(i int32, next float32) {
    if next == axes[i].Offset { return }
    let now = pump?.Now ?? 0.0
    let vel = axes[i].Sim?.Velocity(elapsed(now, axes[i].Start)) ?? 0.0
    let sim Simulation? = if next == 0.0F && vel == 0.0 { nil }
      else if let fn = Value.SimulationFactory {
        fn(float64(next), 0.0, vel)
          ?? throw InvalidOperationException("LayoutTransition simulation factory returned null")
      } else { LinearTimed(Value.Duration.TotalSeconds, float64(next), 0.0, Value.Easing) }
    axes[i] = TransitionAxis(sim, next, now)
  }

  private func notify() ->
    onInvalid?.Invoke(ReconcileEffects.Rect | ReconcileEffects.Paint
      | ReconcileEffects.Input | ReconcileEffects.Accessibility)

  internal override func Tick(now float64) bool {
    if disposed || Node.Retired { return false }
    let run = pump?.ReducedMotion != true && Motion.TimeScale > 0.0 && sample(now)
    if !run { Array.Clear(axes, 0, 4) }
    notify()
    return run
  }

  private func sample(now float64) bool {
    var active = false
    for i in 0 ... 4 {
      guard let sim = axes[i].Sim else { continue }
      let dt = elapsed(now, axes[i].Start)
      let done = sim.Done(dt)
      axes[i] = done ? TransitionAxis{} : TransitionAxis(sim, float32(sim.Position(dt)), axes[i].Start)
      if !done { active = true }
    }
    return active
  }

  internal override func Dispose() {
    if disposed { return }
    disposed = true
    registrationPump?.Deregister(this)
    pump?.Owner?.RemoveLayoutTransition(this)
    baseValid = false
    Array.Clear(axes, 0, 4)
    pump = nil
    onInvalid = nil
  }
}

internal shared class LayoutTransitions {
  internal var ActiveCount int32
  internal func Value(n Node) LayoutTransition? -> n.RetainedLayoutTransition?.Value

  private func unsyncUp(n Node) {
    var c Node? = n
    while let item = c {
      item.LogicalLayout.RectSynced = false
      c = item.Parent
    }
  }

  internal func Configure(n Node, value LayoutTransition?, pump MotionPump?,
    invalidated Action[ReconcileEffects]?) {
    guard let next = value else {
      Dispose(n)
      return
    }
    var s = n.RetainedLayoutTransition
    if s == nil {
      s = LayoutTransitionState(n)
      n.RetainedLayoutTransition = s
      ActiveCount++
      unsyncUp(n)
    }
    s.Configure(next, pump, invalidated)
  }

  internal func Resolve(n Node, baseX float32, baseY float32, localX float32, localY float32,
    width float32, height float32, phase LayoutTransitionPhase,
    placementX float32, placementY float32, idealX float32, idealY float32) Rect ->
    n.RetainedLayoutTransition?.Resolve(baseX, baseY, localX, localY, width, height, phase,
      placementX, placementY, idealX, idealY) ?? Rect{ X: baseX, Y: baseY, W: width, H: height }

  internal func Dispose(n Node) {
    guard let s = n.RetainedLayoutTransition else { return }
    n.RetainedLayoutTransition = nil
    if ActiveCount > 0 { ActiveCount-- }
    unsyncUp(n)
    s.Dispose()
  }
}

/// Hosts a Goo tree on one process-wide UI thread.
/// After Open or Attach, only RequestClose is safe from another thread. Use Application.Post or Application.InvokeAsync to marshal work to the UI thread.
/// Each instance has one lifetime. Create a new Window after closing.
/// A Cell or retained builder that reads a property in Build rebuilds when that property changes.
/// Event handlers and timers rebuild the Cell that adds them, except MetricsChanged and FramePresented handlers.
public partial class Window {
  private var layoutTransitions List[LayoutTransitionState]?

  internal prop DeferLayoutTargets bool {
    get -> layoutTransitions?.Count > 0 && !cellTransactionActive
      && layout.TransitionPhase == LayoutTransitionPhase.Immediate
  }

  internal func AddLayoutTransition(state LayoutTransitionState) {
    (layoutTransitions ??= List[LayoutTransitionState]()).Add(state)
    layout.HasWindowLayoutTransitions = true
  }

  internal func RemoveLayoutTransition(state LayoutTransitionState) {
    layoutTransitions?.Remove(state)
    layout.HasWindowLayoutTransitions = layoutTransitions?.Count > 0
  }

  private func walkTransitions(step int32) bool {
    guard let list = layoutTransitions else { return false }
    var hasPortal = false
    for s in list {
      switch step {
        case 0: s.BeginApplication()
        case 1: s.AbortApplication()
        case 2: s.CommitSize()
        case 3: if s.Node.IsPortal { hasPortal = true } else { s.CommitApplication() }
        case _: if s.Node.IsPortal { s.CommitApplication() }
      }
    }
    return hasPortal
  }

  private func beginLayoutApplication() {
    let _ = walkTransitions(0)
    layout.TransitionPhase = LayoutTransitionPhase.Staged
  }

  private func abortLayoutApplication() { let _ = walkTransitions(1) }

  private func commitLayoutApplication() {
    let _ = walkTransitions(2)
    if let root = node { layout.RefreshRects(root, portalRoot) }
    let portals = walkTransitions(3)
    layout.TransitionPhase = LayoutTransitionPhase.Immediate
    if !portals { return }
    let prev = LayoutOrigin.Current
    LayoutOrigin.Current = LayoutCause.Environment
    try { if let root = node { layout.RefreshRects(root, portalRoot) } }
    finally { LayoutOrigin.Current = prev }
    let _ = walkTransitions(4)
  }
}

internal func validLayoutTransition(value LayoutTransition) bool ->
  Double.IsFinite(value.Duration.TotalMilliseconds) && value.Duration >= TimeSpan.Zero
    && int32(value.Easing) >= 0 && int32(value.Easing) <= 3

internal func sameLayoutTransition(left LayoutTransition?, right LayoutTransition?) bool ->
  if let l = left, let r = right { l.Equals(r) } else { left == nil && right == nil }

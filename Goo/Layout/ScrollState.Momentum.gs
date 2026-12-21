package Goo

import System

internal class ScrollMomentum : Simulation {
  private const DecayRate float64 = 2.6
  internal var X float32
  internal var Y float32
  internal var VelocityX float32
  internal var VelocityY float32

  public override func Position(elapsed TimeSpan) float64 -> (1.0 - Velocity(elapsed)) / DecayRate

  public override func Velocity(elapsed TimeSpan) float64 ->
    Math.Exp(-Math.Max(0.0, elapsed.TotalSeconds) * DecayRate)

  public override func Done(elapsed TimeSpan) bool ->
    float64(Math.Max(Math.Abs(VelocityX), Math.Abs(VelocityY))) * Velocity(elapsed) < 8.0
}

internal partial class ScrollState {
  shared {
    internal func StartMomentum(n Node, velocityX float32, velocityY float32) {
      let s = ScrollActivityStates.For(n)
      let m = ScrollMomentum{ X: n.ScrollX, Y: n.ScrollY, VelocityX: velocityX, VelocityY: velocityY }
      s.Momentum = m.Done(TimeSpan.Zero) ? nil : m
      s.MomentumElapsed = 0.0
    }

    internal func StopMomentum(n Node) {
      if let s = ScrollActivityStates.TryGet(n) { s.Momentum = nil }
    }

    internal func StopMomentumTree(root Node?) {
      guard let n = root else { return }
      StopMomentum(n)
      for i in 0 ... n.Children.Count { StopMomentumTree(n.Children[i]) }
    }

    private func clampAxis(cur float32, target float32, ref orig float32, ref vel float32) {
      if cur == target { return }
      orig = cur
      vel = 0.0F
    }

    private func stepMomentum(n Node, dt float32, reducedMotion bool) bool {
      guard let s = ScrollActivityStates.TryGet(n), let m = s.Momentum else { return false }
      if reducedMotion || n.Retired || !canReceiveInput(n) {
        s.Momentum = nil
        return false
      }
      s.MomentumElapsed += float64(dt)
      let elapsed = secondsToTimeSpan(s.MomentumElapsed)
      let dist = float32(m.Position(elapsed))
      let x = m.X + m.VelocityX * dist
      let y = m.Y + m.VelocityY * dist
      let changed = setTarget(n, x, y, true, true)
      if !reducedMotion {
        let hitVx = n.ScrollX != x ? m.VelocityX * float32(m.Velocity(elapsed)) : 0.0F
        let hitVy = n.ScrollY != y ? m.VelocityY * float32(m.Velocity(elapsed)) : 0.0F
        if hitVx != 0.0F || hitVy != 0.0F { AbsorbOverscroll(n, hitVx, hitVy) }
      }
      clampAxis(n.ScrollX, x, ref m.X, ref m.VelocityX)
      clampAxis(n.ScrollY, y, ref m.Y, ref m.VelocityY)
      if m.Done(elapsed) { s.Momentum = nil }
      return changed
    }
  }
}

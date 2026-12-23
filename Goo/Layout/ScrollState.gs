package Goo

import System
import System.Diagnostics

internal class ScrollAxisActivity {
  internal var Alpha float32
  internal var Idle float32
  internal var Hovered bool
  internal var Captured bool
  internal var ThumbPressed bool
  internal var TrackPressed bool
  internal var HideDeadlineTicks float64
  internal var Descriptor Scrollbar?
  internal var Visibility ScrollbarVisibility

  internal func Clear() {
    Alpha = 0.0F
    Idle = 0.0F
    Hovered = false
    Captured = false
    ThumbPressed = false
    TrackPressed = false
    HideDeadlineTicks = 0.0
  }
}

internal class ScrollNodeActivity {
  internal let Horizontal ScrollAxisActivity = ScrollAxisActivity{}
  internal let Vertical ScrollAxisActivity = ScrollAxisActivity{}
  internal var Momentum ScrollMomentum?
  internal var MomentumElapsed float64
  internal var OverscrollTop float32
  internal var OverscrollBottom float32
  internal var OverscrollLeft float32
  internal var OverscrollRight float32
  internal var OverscrollHolding bool
}

internal class ScrollActivityStates {
  shared {
    internal func Remove(n Node) { n.ScrollActivityState = nil }
    internal func For(n Node) ScrollNodeActivity -> n.ScrollActivityState ??= ScrollNodeActivity()
    internal func TryGet(n Node) ScrollNodeActivity? -> n.ScrollActivityState
  }
}

internal partial class ScrollState {
  shared {
    private func revealDelta(pos float32, len float32, lo float32, hi float32, ok bool) float32 ->
      !ok ? 0.0F : (pos < lo ? pos - lo : (pos + len > hi ? pos + len - hi : 0.0F))

    internal func IntoView(n Node, maxVisibleWindowY float32 = Single.PositiveInfinity, immediate bool = false) bool {
      var moved = false
      var (sx, sy) = (0.0F, 0.0F)
      var parent = n.IsPortal ? nil : n.Parent
      while let anc = parent {
        let (ex, ey) = (anc.OverflowX == Overflow.Scroll || anc.Kind == NodeKind.Editor,
          anc.OverflowY == Overflow.Scroll || anc.Kind == NodeKind.Editor)
        if ex || ey {
          SyncEditor(anc)
          let (sub, win) = (TransformGeometry.BoundsToNode(n, anc, sx, sy), TransformGeometry.WindowMatrix(anc))
          let (prev, l, t) = (TransformGeometry.ScrollOffset(anc, win), BoxGeometry.ContentLeft(anc), BoxGeometry.ContentTop(anc))
          var viewH = scrollViewportHeight(anc)
          if ey && Single.IsFinite(maxVisibleWindowY) {
            let ancWin = TransformGeometry.BoundsToWindow(anc)
            let overlap = MathF.Max(0.0F, (ancWin.Y + ancWin.H) - maxVisibleWindowY)
            if overlap > 0.0F { viewH = MathF.Max(0.0F, viewH - overlap) }
          }
          let (oldTx, oldTy) = (anc.ScrollTargetX, anc.ScrollTargetY)
          To(anc,
            anc.ScrollX + revealDelta(sub.X, sub.W, l, l + scrollViewportWidth(anc), ex),
            anc.ScrollY + revealDelta(sub.Y, sub.H, t, t + viewH, ey),
            immediate)
          if anc.ScrollTargetX != oldTx || anc.ScrollTargetY != oldTy { moved = true }
          let next = TransformGeometry.ScrollOffset(anc, win, anc.ScrollTargetX, anc.ScrollTargetY)
          sx += prev.X - next.X
          sy += prev.Y - next.Y
        }
        parent = anc.IsPortal ? nil : anc.Parent
      }
      return moved
    }

    private func axis(n Node, v bool) ScrollAxisActivity ->
      v ? ScrollActivityStates.For(n).Vertical : ScrollActivityStates.For(n).Horizontal
    private func tryAxis(n Node, v bool) ScrollAxisActivity? ->
      if let s = ScrollActivityStates.TryGet(n) { v ? s.Vertical : s.Horizontal } else { nil }
    private func scheduleHide(s ScrollAxisActivity, d Scrollbar) {
      s.HideDeadlineTicks = float64(Stopwatch.GetTimestamp())
        + d.HideDelay.TotalSeconds * float64(Stopwatch.Frequency)
    }
    private func overflowing(n Node, v bool) bool -> (v ? maxScrollY(n) : maxScrollX(n)) > 0.0F
    private func canFade(s ScrollAxisActivity) bool ->
      s.Visibility == ScrollbarVisibility.Auto && s.Alpha > 0.0F && !s.Hovered && !s.Captured
    private func isBaselineApp(n Node) bool ->
      LayoutOrigin.Baseline && LayoutOrigin.IsApplication(n.EditorState?.PresentationCause ?? LayoutCause.None)

    private func show(s ScrollAxisActivity, hide bool) {
      s.Alpha = 1.0F
      s.Idle = 0.0F
      if hide { scheduleHide(s, s.Descriptor!!) } else { s.HideDeadlineTicks = 0.0 }
    }

    private func syncAxis(n Node, v bool) bool {
      let desc = effectiveScrollbar(n, v)
      if desc == nil && ScrollActivityStates.TryGet(n) == nil { return false }
      let s = axis(n, v)
      let vis = desc?.Visibility ?? ScrollbarVisibility.Hidden
      var changed = !Object.ReferenceEquals(s.Descriptor, desc) || s.Visibility != vis
      if changed {
        s.Descriptor = desc
        s.Visibility = vis
        s.Clear()
      }
      if desc == nil || vis == ScrollbarVisibility.Hidden || n.Disabled || n.PaintInputHidden || !overflowing(n, v) {
        if s.Alpha != 0.0F || s.Idle != 0.0F || s.Hovered || s.Captured {
          s.Clear()
          changed = true
        }
      } else if vis == ScrollbarVisibility.Always && s.Alpha != 1.0F {
        show(s, false)
        changed = true
      }
      if changed { n.MarkSceneChromeDirty() }
      return changed
    }

    private func sync(n Node) {
      syncAxis(n, false)
      syncAxis(n, true)
    }

    private func prepareScroll(n Node) {
      Virtualization.State(n)?.CancelScroll()
      StopMomentum(n)
      SyncEditor(n)
    }

    internal func To(n Node, x float32, y float32, immediate bool = false, activity bool = true) bool {
      prepareScroll(n)
      return setTarget(n, x, y, immediate, activity)
    }

    internal func By(n Node, dx float32, dy float32, immediate bool = false) Point {
      prepareScroll(n)
      let (px, py) = immediate ? (n.ScrollX, n.ScrollY) : (n.ScrollTargetX, n.ScrollTargetY)
      setTarget(n, px + dx, py + dy, immediate, true)
      return Point{ X: float64(n.ScrollTargetX - px), Y: float64(n.ScrollTargetY - py) }
    }

    private func setTarget(n Node, x float32, y float32, immediate bool, activity bool) bool {
      let (nx, ny, jump) = (clampOffset(x, maxScrollX(n)), clampOffset(y, maxScrollY(n)),
        immediate || n.Kind == NodeKind.Editor)
      let (cx, cy) = (n.ScrollTargetX != nx || (jump && n.ScrollX != nx),
        n.ScrollTargetY != ny || (jump && n.ScrollY != ny))
      n.ScrollTargetX = nx
      n.ScrollTargetY = ny
      if jump {
        n.ScrollX = nx
        n.ScrollY = ny
      }
      if activity && cx { touchAxis(n, false) }
      if activity && cy { touchAxis(n, true) }
      n.EditorController?.SetScrollTarget(float64(nx), float64(ny))
      return cx || cy
    }

    internal func SyncEditor(n Node) {
      guard let ctrl = n.EditorController else { return }
      syncEditorExtent(n)
      if isBaselineApp(n) {
        SetExtent(n, n.ContentW, n.ContentH)
        return
      }
      if let req = ctrl.ScrollRequest, let s = n.EditorState
        && BoxGeometry.ViewportWidth(n) > 0.0F && BoxGeometry.ViewportHeight(n) > 0.0F {
        s.ResolvingScroll = true
        try {
          while true {
            let builds = s.ParagraphBuildCount
            let pt = if let pos = req.Reveal { TextEditorLayouts.RevealOffset(n, pos) }
              else { Point{ X: req.X, Y: req.Y } }
            let moved = setTarget(n, float32(pt.X), float32(pt.Y), true, false)
            syncEditorExtent(n)
            if !moved && s.ParagraphBuildCount == builds { break }
          }
        } finally { s.ResolvingScroll = false }
        ctrl.ScrollRequest = nil
      } else { setTarget(n, float32(ctrl.ScrollTargetX), float32(ctrl.ScrollTargetY), true, false) }
    }

    internal func ShiftEditor(n Node, dy float32) {
      guard let ctrl = n.EditorController else { return }
      n.ScrollY += dy
      n.ScrollTargetY += dy
      if !isBaselineApp(n) { ctrl.SetScrollTarget(ctrl.ScrollTargetX, ctrl.ScrollTargetY + float64(dy)) }
    }

    private func syncEditorExtent(n Node) {
      let g = verticalScrollbarGutter(n)
      for pass in 0 ... 2 {
        let ext = TextEditorLayouts.ScrollExtent(n)
        n.ContentW = float32(ext.X)
        n.ContentH = float32(ext.Y)
        if pass == 0 && (n.TextWrap != TextWrap.Wrap || verticalScrollbarGutter(n) == g) { break }
      }
    }

    private func clampScroll(n Node, mx float32, my float32) {
      n.ScrollTargetX = clampOffset(n.ScrollTargetX, mx)
      n.ScrollTargetY = clampOffset(n.ScrollTargetY, my)
      n.ScrollX = clampOffset(n.ScrollX, mx)
      n.ScrollY = clampOffset(n.ScrollY, my)
    }

    internal func RefreshAxes(n Node) {
      if n.Kind != NodeKind.Editor {
        clampScroll(n, n.OverflowX == Overflow.Scroll ? Single.PositiveInfinity : 0.0F,
          n.OverflowY == Overflow.Scroll ? Single.PositiveInfinity : 0.0F)
      }
      sync(n)
    }

    internal func SetExtent(n Node, width float32, height float32) {
      n.ContentW = width
      n.ContentH = height
      clampScroll(n, maxScrollX(n), maxScrollY(n))
      sync(n)
    }

    private func activeBar(n Node, v bool) ScrollAxisActivity? {
      syncAxis(n, v)
      guard let s = tryAxis(n, v) else { return nil }
      return s.Descriptor != nil && s.Visibility != ScrollbarVisibility.Hidden && overflowing(n, v) ? s : nil
    }

    private func touchAxis(n Node, v bool) {
      guard let s = activeBar(n, v) else { return }
      if s.Alpha != 1.0F { n.MarkSceneChromeDirty() }
      show(s, true)
    }

    internal func Hover(n Node, vertical bool, value bool) bool -> setAxisInteraction(n, vertical, true, value)
    internal func Capture(n Node, vertical bool, value bool) bool -> setAxisInteraction(n, vertical, false, value)

    internal func SetPartPressed(n Node, vertical bool, thumb bool, pressed bool) {
      let s = axis(n, vertical)
      if (thumb ? s.ThumbPressed : s.TrackPressed) == pressed { return }
      if thumb { s.ThumbPressed = pressed } else { s.TrackPressed = pressed }
      n.MarkSceneChromeDirty()
    }

    private func setAxisInteraction(n Node, v bool, hover bool, value bool) bool {
      guard let s = activeBar(n, v) else { return false }
      if (hover ? s.Hovered : s.Captured) == value { return false }
      if hover { s.Hovered = value } else { s.Captured = value }
      n.MarkSceneChromeDirty()
      if value { show(s, false) } else {
        s.Idle = 0.0F
        scheduleHide(s, s.Descriptor!!)
      }
      return true
    }

    private var overscrollEdgeHits int32

    internal func ConsumeOverscrollEdgeHit() bool {
      if overscrollEdgeHits <= 0 { return false }
      overscrollEdgeHits = 0
      return true
    }

    internal func HasOverscroll(n Node) bool {
      guard let s = ScrollActivityStates.TryGet(n) else { return false }
      return s.OverscrollTop > 0.002F || s.OverscrollBottom > 0.002F
        || s.OverscrollLeft > 0.002F || s.OverscrollRight > 0.002F
    }

    internal func TryOverscroll(n Node, out top float32, out bottom float32,
      out left float32, out right float32) bool {
      top = 0.0F
      bottom = 0.0F
      left = 0.0F
      right = 0.0F
      guard let s = ScrollActivityStates.TryGet(n) else { return false }
      top = s.OverscrollTop
      bottom = s.OverscrollBottom
      left = s.OverscrollLeft
      right = s.OverscrollRight
      return top > 0.002F || bottom > 0.002F || left > 0.002F || right > 0.002F
    }

    private func addOverscrollPull(ref edge float32, delta float32) bool {
      let mag = MathF.Abs(delta)
      if mag <= 0.1F { return false }
      let prev = edge
      edge = MathF.Min(1.0F, prev + mag * (1.0F - prev * 0.72F) / 260.0F)
      if prev <= 0.002F && edge > 0.002F { overscrollEdgeHits++ }
      return edge != prev
    }

    internal func PullOverscroll(n Node, remX float32, remY float32) {
      var changed = false
      let mx = n.OverflowX == Overflow.Scroll ? maxScrollX(n) : 0.0F
      let my = n.OverflowY == Overflow.Scroll ? maxScrollY(n) : 0.0F
      if mx <= 0.0F && my <= 0.0F { return }
      let s = ScrollActivityStates.For(n)
      if my > 0.0F {
        if remY < -0.1F && n.ScrollY <= 0.5F { changed = addOverscrollPull(ref s.OverscrollTop, remY) || changed }
        else if remY > 0.1F && n.ScrollY >= my - 0.5F { changed = addOverscrollPull(ref s.OverscrollBottom, remY) || changed }
      }
      if mx > 0.0F {
        if remX < -0.1F && n.ScrollX <= 0.5F { changed = addOverscrollPull(ref s.OverscrollLeft, remX) || changed }
        else if remX > 0.1F && n.ScrollX >= mx - 0.5F { changed = addOverscrollPull(ref s.OverscrollRight, remX) || changed }
      }
      if changed {
        s.OverscrollHolding = true
        n.MarkSceneChromeDirty()
      }
    }

    internal func AbsorbOverscroll(n Node, velX float32, velY float32) {
      var changed = false
      let s = ScrollActivityStates.For(n)
      if MathF.Abs(velY) > 120.0F {
        let pulse = Math.Clamp(MathF.Abs(velY) / 2200.0F, 0.14F, 0.75F)
        if velY < 0.0F && pulse > s.OverscrollTop {
          if s.OverscrollTop <= 0.002F { overscrollEdgeHits++ }
          s.OverscrollTop = pulse
          changed = true
        } else if velY > 0.0F && pulse > s.OverscrollBottom {
          if s.OverscrollBottom <= 0.002F { overscrollEdgeHits++ }
          s.OverscrollBottom = pulse
          changed = true
        }
      }
      if MathF.Abs(velX) > 120.0F {
        let pulse = Math.Clamp(MathF.Abs(velX) / 2200.0F, 0.14F, 0.75F)
        if velX < 0.0F && pulse > s.OverscrollLeft {
          if s.OverscrollLeft <= 0.002F { overscrollEdgeHits++ }
          s.OverscrollLeft = pulse
          changed = true
        } else if velX > 0.0F && pulse > s.OverscrollRight {
          if s.OverscrollRight <= 0.002F { overscrollEdgeHits++ }
          s.OverscrollRight = pulse
          changed = true
        }
      }
      if changed {
        s.OverscrollHolding = false
        n.MarkSceneChromeDirty()
      }
    }

    internal func ReleaseOverscroll(n Node?) {
      guard let cur = n, let s = ScrollActivityStates.TryGet(cur) else { return }
      if s.OverscrollHolding {
        s.OverscrollHolding = false
        cur.MarkSceneChromeDirty()
      }
    }

    private func decayOverscroll(n Node, dt float32, reducedMotion bool) bool {
      guard let s = ScrollActivityStates.TryGet(n) else { return false }
      if s.OverscrollHolding { return false }
      if s.OverscrollTop <= 0.0F && s.OverscrollBottom <= 0.0F
        && s.OverscrollLeft <= 0.0F && s.OverscrollRight <= 0.0F { return false }
      let factor = reducedMotion ? 0.0F : MathF.Exp(-9.5F * MathF.Max(0.0F, dt))
      s.OverscrollTop = s.OverscrollTop * factor < 0.003F ? 0.0F : s.OverscrollTop * factor
      s.OverscrollBottom = s.OverscrollBottom * factor < 0.003F ? 0.0F : s.OverscrollBottom * factor
      s.OverscrollLeft = s.OverscrollLeft * factor < 0.003F ? 0.0F : s.OverscrollLeft * factor
      s.OverscrollRight = s.OverscrollRight * factor < 0.003F ? 0.0F : s.OverscrollRight * factor
      n.MarkSceneChromeDirty()
      return true
    }

    internal func ResetActivity(n Node) {
      guard let s = ScrollActivityStates.TryGet(n) else { return }
      if s.Horizontal.Alpha != 0.0F || s.Vertical.Alpha != 0.0F || HasOverscroll(n) { n.MarkSceneChromeDirty() }
      s.Momentum = nil
      s.OverscrollTop = 0.0F
      s.OverscrollBottom = 0.0F
      s.OverscrollLeft = 0.0F
      s.OverscrollRight = 0.0F
      s.OverscrollHolding = false
      s.Horizontal.Clear()
      s.Vertical.Clear()
    }

    internal func Alpha(n Node, vertical bool) float32 {
      sync(n)
      return tryAxis(n, vertical)?.Alpha ?? 0.0F
    }

    internal func HasDemand(n Node) bool {
      sync(n)
      if n.ScrollX != n.ScrollTargetX || n.ScrollY != n.ScrollTargetY { return true }
      guard let s = ScrollActivityStates.TryGet(n) else { return false }
      return s.Momentum != nil || (!s.OverscrollHolding && HasOverscroll(n))
        || fadeDemand(s.Horizontal) || fadeDemand(s.Vertical)
    }

    internal func DeadlineSeconds(n Node) float64 {
      sync(n)
      guard let s = ScrollActivityStates.TryGet(n) else { return Double.PositiveInfinity }
      return Math.Min(deadlineSeconds(s.Horizontal), deadlineSeconds(s.Vertical))
    }

    private func fadeDemand(s ScrollAxisActivity) bool -> s.Descriptor != nil && canFade(s)
      && (s.Idle >= float32(s.Descriptor!!.HideDelay.TotalSeconds) || hideReached(s))
    private func hideReached(s ScrollAxisActivity) bool ->
      s.HideDeadlineTicks > 0.0 && float64(Stopwatch.GetTimestamp()) >= s.HideDeadlineTicks

    private func deadlineSeconds(s ScrollAxisActivity) float64 {
      guard let d = s.Descriptor else { return Double.PositiveInfinity }
      if !canFade(s) || fadeDemand(s) { return Double.PositiveInfinity }
      if s.HideDeadlineTicks <= 0.0 { scheduleHide(s, d) }
      let rem = s.HideDeadlineTicks - float64(Stopwatch.GetTimestamp())
      return Math.Max(0.0, rem / float64(Stopwatch.Frequency))
    }

    internal func Step(n Node, k float32, dt float32 = 0.0F, reducedMotion bool = false) bool {
      let mom = stepMomentum(n, dt, reducedMotion)
      let over = decayOverscroll(n, dt, reducedMotion)
      let (x, y) = (approach(n.ScrollX, n.ScrollTargetX, k), approach(n.ScrollY, n.ScrollTargetY, k))
      let changed = x != n.ScrollX || y != n.ScrollY
      n.ScrollX = x
      n.ScrollY = y
      return changed || mom || over
    }

    internal func Fade(n Node, dt float32) bool {
      let changed = syncAxis(n, false) | fadeAxis(n, false, dt) | syncAxis(n, true) | fadeAxis(n, true, dt)
      if changed { n.MarkSceneChromeDirty() }
      return changed
    }

    private func fadeAxis(n Node, v bool, dt float32) bool {
      guard let s = tryAxis(n, v), let d = s.Descriptor else { return false }
      if !canFade(s) { return false }
      let delay = float32(d.HideDelay.TotalSeconds)
      let prev = hideReached(s) && s.Idle < delay ? delay : s.Idle
      s.Idle = prev + dt
      if s.Idle <= delay { return false }
      let ms = float32(d.FadeDuration.TotalMilliseconds)
      let next = ms <= 0.0F ? 0.0F
        : MathF.Max(0.0F, s.Alpha - (prev < delay ? s.Idle - delay : dt) * 1000.0F / ms)
      if next == s.Alpha { return false }
      s.Alpha = next
      return true
    }

    private func approach(v float32, t float32, k float32) float32 {
      let next = v + (t - v) * k
      return v == t || MathF.Abs(t - next) < 0.5F ? t : next
    }
  }
}

package Goo

import System
import System.Collections.Generic
import System.Text

internal enum VectorPaintKind {
  Solid;
  LinearGradient;
  RadialGradient;
}

internal enum VectorAnimationKind {
  Transform;
  Opacity;
  Color;
  Stroke;
  Morph;
}

internal enum VectorEasingKind {
  Linear;
  Step;
  Cubic;
}

internal class VectorAnimationFlags {
  shared {
    internal const MissingIndex uint32 = 0xffffffffu
    internal const Loop uint32 = 1u
  }
}

private func hasAnimIdx(v uint32) bool -> v != VectorAnimationFlags.MissingIndex

internal data struct VectorAnimationNode(PaintIndex uint32, StrokeIndex uint32,
  TransformTrackIndex uint32, OpacityTrackIndex uint32, MorphTrackIndex uint32)
internal data struct VectorAnimationPaint(Kind VectorPaintKind, TrackIndex uint32)
internal data struct VectorAnimationStroke(Width float32, MiterLimit float32, Cap StrokeCap,
  Join StrokeJoin, DashOffset float32, PaintIndex uint32, TrackIndex uint32,
  DashStart uint32, DashCount uint32)
internal data struct VectorAnimationTrack(Kind VectorAnimationKind, KeyframeStart uint32,
  KeyframeCount uint32, Duration float32, Flags uint32)
internal data struct VectorAnimationKeyframe(Time float32, A float32, B float32, C float32,
  D float32, E float32, F float32, Easing VectorEasingKind, ControlA float32, ControlB float32,
  ControlC float32, ControlD float32, TargetCurveStart uint32, TargetCurveCount uint32)
internal data struct VectorAnimationCurve(X0 float32, Y0 float32, CX float32, CY float32,
  X1 float32, Y1 float32)

internal sealed data class VectorAssetAnimation(Nodes []VectorAnimationNode,
  Paints []VectorAnimationPaint, Strokes []VectorAnimationStroke, Tracks []VectorAnimationTrack,
  Keyframes []VectorAnimationKeyframe, MorphCurves []VectorAnimationCurve, DashValues []float32) {
  shared {
    internal func MatrixTransform(a float32, b float32, c float32, d float32,
      tx float32, ty float32) Transform {
      let (eps, r2d) = (0.0000001F, 180.0F / MathF.PI)
      let mk = (rot float32, sx float32, sy float32, kx float32, ky float32) -> Transform{
        TranslateX: float64(tx), TranslateY: float64(ty), Rotate: float64(rot * r2d),
        ScaleX: float64(sx), ScaleY: float64(sy), SkewX: float64(kx * r2d), SkewY: float64(ky * r2d) }
      let (l1, l2) = (MathF.Sqrt(a * a + c * c), MathF.Sqrt(b * b + d * d))
      if l1 <= eps {
        return l2 > eps ? mk(MathF.Atan2(-b, d), 0.0F, l2, 0.0F, 0.0F) : mk(0.0F, 0.0F, 0.0F, 0.0F, 0.0F)
      }
      let rad = MathF.Atan2(c, a)
      let (cos, sin) = (MathF.Cos(rad), MathF.Sin(rad))
      let s2 = cos * d - sin * b
      if MathF.Abs(s2) > eps { return mk(rad, l1, s2, MathF.Atan((cos * b + sin * d) / s2), 0.0F) }
      if l2 > eps {
        let ar = MathF.Atan2(-b, d)
        let (ac, sn) = (MathF.Cos(ar), MathF.Sin(ar))
        let aScale = ac * a + sn * c
        if MathF.Abs(aScale) > eps { return mk(ar, aScale, l2, 0.0F, MathF.Atan((-sn * a + ac * c) / aScale)) }
      }
      return mk(rad, l1, 0.0F, 0.0F, 0.0F)
    }
  }
}

private data struct RenderSubAnimVal(A float32, B float32, C float32, D float32, E float32, F float32)
internal data struct VectorStrokeOverride(Valid bool, Width float32, MiterLimit float32,
  Cap StrokeCap, Join StrokeJoin, Dashes DashPattern?)
private data struct RenderSubMorph(Path VectorPath, Quadratics []PathQuadratic, Contours []PathContour)

private struct RenderSubNodeAnim {
  internal var Transform Transform?
  internal var TransformVal RenderSubAnimVal?
  internal var Opacity float32?
  internal var FillColor Color?
  internal var StrokeColor Color?
  internal var Stroke VectorStrokeOverride
  internal var Morph RenderSubMorph?
}

private struct RenderSubPaintAnim {
  internal var Val RenderSubAnimVal?
  internal var FillTargets List[int32]?
  internal var StrokeTargets List[int32]?
}

private struct RenderSubStrokeAnim {
  internal var Val RenderSubAnimVal?
  internal var Dashes DashPattern?
  internal var Targets List[int32]?
}

internal sealed class VectorAnimationPlayer : MotionParticle {
  private let ownerNode Node
  private let invalidated Action[ReconcileEffects]?
  private let asset VectorAsset
  private let anim VectorAssetAnimation
  private let nodes []RenderSubNodeAnim
  private let paints []RenderSubPaintAnim
  private let strokes []RenderSubStrokeAnim
  private let transformNodes List[int32] = List[int32]()
  private let opacityNodes List[int32] = List[int32]()
  private let morphNodes List[int32] = List[int32]()
  private let activePaints List[int32] = List[int32]()
  private let activeStrokes List[int32] = List[int32]()
  private let activeTracks List[int32] = List[int32]()
  private var playing bool = true
  private var started bool
  private var startTime float64
  private var pausedElapsed float64
  private var disposed bool

  internal init(rootNode Node, asset VectorAsset, invalidated Action[ReconcileEffects]?) {
    ownerNode = rootNode
    this.invalidated = invalidated
    this.asset = asset
    anim = asset.RequireAnimation()
    nodes = [asset.NodeCount]RenderSubNodeAnim
    paints = [anim.Paints.Length]RenderSubPaintAnim
    strokes = [anim.Strokes.Length]RenderSubStrokeAnim
    for i in 0 ... nodes.Length {
      let nd = anim.Nodes[i]
      addTrack(transformNodes, i, nd.TransformTrackIndex)
      addTrack(opacityNodes, i, nd.OpacityTrackIndex)
      if hasAnimIdx(nd.PaintIndex) { regPaint(int32(nd.PaintIndex), i, true) }
      if hasAnimIdx(nd.StrokeIndex) {
        let sIdx = int32(nd.StrokeIndex)
        (strokes[sIdx].Targets ??= List[int32]()).Add(i)
        let st = anim.Strokes[sIdx]
        if hasAnimIdx(st.PaintIndex) { regPaint(int32(st.PaintIndex), i, false) }
        addTrack(activeStrokes, sIdx, st.TrackIndex)
      }
      if hasAnimIdx(nd.MorphTrackIndex) {
        let g = PathGeometry.For(asset.NodeAt(i).Path)
        let owner = VectorPathNormalizedOwner(g.QuadraticCount, g.ContourCount,
          0.0, 0.0, asset.ViewBoxWidth, asset.ViewBoxHeight)
        owner.Update(g.Quadratics, g.QuadraticCount, g.Contours, g.ContourCount)
        nodes[i].Morph = RenderSubMorph(
          VectorPath.CreateMutableNormalized(owner, 0.0, 0.0, asset.ViewBoxWidth, asset.ViewBoxHeight),
          owner.Quadratics.AsSpan(0, owner.QuadraticCount).ToArray(),
          owner.Contours.AsSpan(0, owner.ContourCount).ToArray())
        addTrack(morphNodes, i, nd.MorphTrackIndex)
      }
    }
    for i in 0 ... strokes.Length {
      let st = anim.Strokes[i]
      if st.DashCount == 0u || !hasAnimIdx(st.TrackIndex)
        || anim.Tracks[int32(st.TrackIndex)].Kind != VectorAnimationKind.Stroke { continue }
      let iv = [int32(st.DashCount)]float64
      for d in 0 ... iv.Length { iv[d] = float64(anim.DashValues[int32(st.DashStart) + d]) }
      let pat = DashPattern(iv, float64(st.DashOffset))
      strokes[i].Dashes = pat
      if let targets = strokes[i].Targets {
        for t in targets {
          let b = asset.NodeAt(t).Stroke
          nodes[t].Stroke = VectorStrokeOverride(true, float32(b?.Width ?? 0.0),
            float32(b?.MiterLimit ?? 4.0), b?.Cap ?? StrokeCap.Butt, b?.Join ?? StrokeJoin.Miter, pat)
        }
      }
    }
  }

  internal func EffectiveTransform(index int32, fallback Transform) Transform ->
    nodes[index].Transform ?? fallback
  internal func EffectiveOpacity(index int32, fallback float64) float32 ->
    nodes[index].Opacity ?? float32(fallback)
  internal func EffectivePath(index int32, fallback VectorPath) VectorPath ->
    nodes[index].Morph?.Path ?? fallback

  private func tryCol(v Color?, out color Color) bool {
    color = v ?? Color{}
    return v != nil
  }

  internal func TryEffectiveFillColor(index int32, out color Color) bool ->
    tryCol(nodes[index].FillColor, out color)
  internal func TryEffectiveStrokeColor(index int32, out color Color) bool ->
    tryCol(nodes[index].StrokeColor, out color)

  internal func TryEffectiveStroke(index int32, out result VectorStrokeOverride) bool {
    result = nodes[index].Stroke
    return result.Valid
  }

  internal func Configure(pump MotionPump?, nextPlaying bool) {
    if disposed { return }
    if playing != nextPlaying {
      if !nextPlaying {
        if started { if let p = registrationPump ?? pump { pausedElapsed = playbackTime(p.Now) } }
        playing = false
        registrationPump?.Deregister(this)
        return
      }
      playing = true
      if let p = pump && started {
        startTime = Motion.TimeScale > 0.0 ? p.Now - pausedElapsed / Motion.TimeScale : p.Now
      }
    }
    if let target = pump && playing { Bind(target) }
  }

  internal override func Tick(now float64) bool {
    if disposed || !playing || registrationPump?.ReducedMotion == true || ownerNode.Retired { return false }
    let elapsed = playbackTime(now)
    var changed = false
    for idx in transformNodes {
      let ti = int32(anim.Nodes[idx].TransformTrackIndex)
      if sample(ref nodes[idx].TransformVal, ti, elapsed, false, out var v) {
        nodes[idx].Transform = VectorAssetAnimation.MatrixTransform(v.A, v.B, v.C, v.D, v.E, v.F)
        changed = true
      }
    }
    for idx in opacityNodes {
      if evalTrack(int32(anim.Nodes[idx].OpacityTrackIndex), elapsed, false, out var v) {
        let op = Math.Clamp(v.A, 0.0F, 1.0F)
        if nodes[idx].Opacity != op {
          nodes[idx].Opacity = op
          changed = true
        }
      }
    }
    for idx in morphNodes { if applyMorph(idx, elapsed) { changed = true } }
    for idx in activePaints { if applyPaint(idx, elapsed) { changed = true } }
    for idx in activeStrokes { if applyStroke(idx, elapsed) { changed = true } }
    if changed {
      ownerNode.BumpScenePaintVersion()
      invalidated?(ReconcileEffects.Paint)
    }
    if Motion.TimeScale <= 0.0 { return false }
    for idx in activeTracks {
      let tr = anim.Tracks[idx]
      if tr.KeyframeCount != 0u
        && ((tr.Flags & VectorAnimationFlags.Loop) != 0u || elapsed < float64(tr.Duration)) { return true }
    }
    return false
  }

  internal override func Dispose() {
    disposed = true
    registrationPump?.Deregister(this)
  }

  internal override func Bind(pump MotionPump) {
    if disposed || !playing || registrationPump == pump { return }
    registrationPump?.Deregister(this)
    pump.Register(this)
  }

  private func addUnique(list List[int32], idx int32) { if !list.Contains(idx) { list.Add(idx) } }

  private func addTrack(list List[int32], item int32, trackIdx uint32) {
    if !hasAnimIdx(trackIdx) { return }
    addUnique(list, item)
    addUnique(activeTracks, int32(trackIdx))
  }

  private func regPaint(pIdx int32, nIdx int32, fill bool) {
    if fill { (paints[pIdx].FillTargets ??= List[int32]()).Add(nIdx) }
    else { (paints[pIdx].StrokeTargets ??= List[int32]()).Add(nIdx) }
    let p = anim.Paints[pIdx]
    if p.Kind == VectorPaintKind.Solid { addTrack(activePaints, pIdx, p.TrackIndex) }
  }

  private func playbackTime(now float64) float64 {
    if !started {
      startTime = now
      started = true
    }
    return Math.Max(0.0, (now - startTime) * Motion.TimeScale)
  }

  private func evalTrack(ti int32, elapsed float64, discrete bool, out val RenderSubAnimVal) bool {
    val = RenderSubAnimVal{}
    if ti < 0 || ti >= anim.Tracks.Length || anim.Tracks[ti].KeyframeCount == 0u { return false }
    findSegment(anim.Tracks[ti], elapsed, out var f, out var s, out var e)
    val = RenderSubAnimVal(f.A + (s.A - f.A) * e, f.B + (s.B - f.B) * e,
      discrete ? f.C : f.C + (s.C - f.C) * e, discrete ? f.D : f.D + (s.D - f.D) * e,
      f.E + (s.E - f.E) * e, f.F + (s.F - f.F) * e)
    return true
  }

  private func sample(ref cached RenderSubAnimVal?, ti int32, elapsed float64,
    discrete bool, out val RenderSubAnimVal) bool {
    if !evalTrack(ti, elapsed, discrete, out val) { return false }
    if let prev = cached && prev == val { return false }
    cached = val
    return true
  }

  private func findSegment(tr VectorAnimationTrack, elapsed float64,
    out first VectorAnimationKeyframe, out second VectorAnimationKeyframe, out progress float32) {
    let dur = float64(tr.Duration)
    let time = if Motion.TimeScale <= 0.0 { dur }
      else if dur <= 0.0 || elapsed <= dur { Math.Max(0.0, elapsed) }
      else if (tr.Flags & VectorAnimationFlags.Loop) == 0u { dur }
      else { Math.Max(0.0, elapsed - Math.Floor(elapsed / dur) * dur) }
    let (start, count) = (int32(tr.KeyframeStart), int32(tr.KeyframeCount))
    for seg in 0 ... count - 1 {
      let (f, s) = (anim.Keyframes[start + seg], anim.Keyframes[start + seg + 1])
      if time < float64(s.Time) {
        let span = float64(s.Time - f.Time)
        let raw = Math.Clamp(float32(span <= 0.0 ? 1.0 : (time - float64(f.Time)) / span), 0.0F, 1.0F)
        first = f
        second = s
        progress = switch f.Easing {
          case VectorEasingKind.Step: 0.0F
          case VectorEasingKind.Cubic: cubic(f.ControlA, f.ControlB, f.ControlC, f.ControlD, raw)
          case _: raw
        }
        return
      }
    }
    first = anim.Keyframes[start + count - 1]
    second = first
    progress = 0.0F
  }

  private func applyMorph(index int32, elapsed float64) bool {
    guard let st = nodes[index].Morph else { return false }
    let tr = anim.Tracks[int32(anim.Nodes[index].MorphTrackIndex)]
    if tr.Kind != VectorAnimationKind.Morph || tr.KeyframeCount == 0u { return false }
    findSegment(tr, elapsed, out var f, out var s, out var p)
    for c in 0 ... st.Quadratics.Length {
      let fc = anim.MorphCurves[int32(f.TargetCurveStart) + c]
      let sc = anim.MorphCurves[int32(s.TargetCurveStart) + c]
      st.Quadratics[c] = PathQuadratic(fc.X0 + (sc.X0 - fc.X0) * p, fc.Y0 + (sc.Y0 - fc.Y0) * p,
        fc.CX + (sc.CX - fc.CX) * p, fc.CY + (sc.CY - fc.CY) * p,
        fc.X1 + (sc.X1 - fc.X1) * p, fc.Y1 + (sc.Y1 - fc.Y1) * p)
    }
    return st.Path.UpdateNormalized(st.Quadratics, st.Quadratics.Length, st.Contours, st.Contours.Length)
  }

  private func applyColorTargets(targets List[int32]?, fill bool, color Color) bool {
    guard let list = targets else { return false }
    var changed = false
    for idx in list {
      let prev = fill ? nodes[idx].FillColor : nodes[idx].StrokeColor
      if let p = prev && p.ContentEquals(color) { continue }
      if fill { nodes[idx].FillColor = color } else { nodes[idx].StrokeColor = color }
      changed = true
    }
    return changed
  }

  private func applyPaint(index int32, elapsed float64) bool {
    let p = anim.Paints[index]
    if !hasAnimIdx(p.TrackIndex) || p.Kind != VectorPaintKind.Solid
      || !sample(ref paints[index].Val, int32(p.TrackIndex), elapsed, false, out var v) { return false }
    let c = Color.FromNormalized(Math.Clamp(v.A, 0.0F, 1.0F), Math.Clamp(v.B, 0.0F, 1.0F),
      Math.Clamp(v.C, 0.0F, 1.0F), Math.Clamp(v.D, 0.0F, 1.0F))
    let a = applyColorTargets(paints[index].FillTargets, true, c)
    return applyColorTargets(paints[index].StrokeTargets, false, c) || a
  }

  private func applyStroke(index int32, elapsed float64) bool {
    let st = anim.Strokes[index]
    if !hasAnimIdx(st.TrackIndex)
      || !sample(ref strokes[index].Val, int32(st.TrackIndex), elapsed, true, out var v) { return false }
    var changed = false
    let (w, miter) = (MathF.Max(0.0F, v.A), MathF.Max(0.0F, v.B))
    let cap = StrokeCap(Math.Clamp(int32(v.C + 0.5F), 0, 2))
    let join = StrokeJoin(Math.Clamp(int32(v.D + 0.5F), 0, 2))
    let dashes = strokes[index].Dashes
    if let d = dashes && d.Offset != float64(v.E) {
      d.SetOffset(float64(v.E))
      changed = true
    }
    let dc = changed
    if let targets = strokes[index].Targets {
      for idx in targets {
        let prev = nodes[idx].Stroke
        if !prev.Valid || dc || prev.Width != w || prev.MiterLimit != miter
          || prev.Cap != cap || prev.Join != join {
          nodes[idx].Stroke = VectorStrokeOverride(true, w, miter, cap, join,
            dashes ?? asset.NodeAt(idx).Stroke?.InternalDashes)
          changed = true
        }
      }
    }
    return changed
  }

  private func cubic(x1 float32, y1 float32, x2 float32, y2 float32, x float32) float32 {
    var t = x
    for _ in 0 ... 5 {
      let inv = 1.0F - t
      let d = 3.0F * inv * inv * x1 + 6.0F * inv * t * (x2 - x1) + 3.0F * t * t * (1.0F - x2)
      if MathF.Abs(d) < 0.000001F { break }
      t = Math.Clamp(t - (cubicVal(t, x1, x2) - x) / d, 0.0F, 1.0F)
    }
    var (lo, hi) = (0.0F, 1.0F)
    for _ in 0 ... 8 {
      if cubicVal(t, x1, x2) < x { lo = t } else { hi = t }
      t = (lo + hi) * 0.5F
    }
    return Math.Clamp(cubicVal(t, y1, y2), 0.0F, 1.0F)
  }

  private func cubicVal(t float32, p1 float32, p2 float32) float32 ->
    3.0F * (1.0F - t) * (1.0F - t) * t * p1 + 3.0F * (1.0F - t) * t * t * p2 + t * t * t
}

internal open class VectorGradientBase : Gradient, IStyleGradient {
  protected let stops []GradientStop
  protected let stopView IReadOnlyList[GradientStop]
  protected let currentColorStops ([]bool)?
  protected var p0 float64
  protected var p1 float64
  protected var p2 float64
  protected var p3 float64
  protected let kindTag int32
  protected var contentHash int32

  public override prop Stops IReadOnlyList[GradientStop] { get -> stopView }
  internal prop CurrentColorStops ([]bool)? { get -> currentColorStops }
  internal prop ContentHashForCache int32 { get -> contentHash }

  protected init(kindTag int32, p0 float64, p1 float64, p2 float64, p3 float64,
    stops []GradientStop, currentColorStops ([]bool)?) {
    this.kindTag = kindTag
    this.p0 = p0
    this.p1 = p1
    this.p2 = p2
    this.p3 = p3
    this.stops = validateGradientStops(stops)
    this.currentColorStops = currentColorStops
    stopView = Array.AsReadOnly(this.stops)
    contentHash = computeGradientContentHash4(kindTag, p0, p1, p2, p3, this.stops)
  }

  protected convenience init(s VectorGradientBase) {
    init(s.kindTag, s.p0, s.p1, s.p2, s.p3, cloneGradientStops(s.stops), s.currentColorStops)
  }

  func (IStyleGradient) SameGeometry(other Gradient) bool ->
    if other is VectorGradientBase t {
      kindTag == t.kindTag && p0 == t.p0 && p1 == t.p1 && p2 == t.p2 && p3 == t.p3
    } else { false }

  internal open func CloneGradient() Gradient;
  func (IStyleGradient) CloneForTransition() Gradient -> CloneGradient()

  func (IStyleGradient) SampleTransition(from Gradient, to Gradient, t float64) {
    let (a, b) = (cast[VectorGradientBase](from), cast[VectorGradientBase](to))
    p0 = a.p0 + (b.p0 - a.p0) * t
    p1 = a.p1 + (b.p1 - a.p1) * t
    p2 = a.p2 + (b.p2 - a.p2) * t
    p3 = a.p3 + (b.p3 - a.p3) * t
    interpolateGradientStops(a.stops, b.stops, stops, t)
    contentHash = computeGradientContentHash4(kindTag, p0, p1, p2, p3, stops)
  }
}

internal sealed class VectorLinearGradient : VectorGradientBase {
  internal prop X0 float64 { get -> p0 }
  internal prop Y0 float64 { get -> p1 }
  internal prop X1 float64 { get -> p2 }
  internal prop Y1 float64 { get -> p3 }
  internal init(x0 float64, y0 float64, x1 float64, y1 float64,
    stops []GradientStop, currentColorStops ([]bool)? = nil)
    : base(3, x0, y0, x1, y1, stops, currentColorStops) { }
  private init(s VectorLinearGradient) : base(s) { }
  internal override func CloneGradient() Gradient -> VectorLinearGradient(this)
}

internal sealed class VectorRadialGradient : VectorGradientBase {
  internal prop CenterX float64 { get -> p0 }
  internal prop CenterY float64 { get -> p1 }
  internal prop RadiusX float64 { get -> p2 }
  internal prop RadiusY float64 { get -> p3 }
  internal init(centerX float64, centerY float64, radiusX float64, radiusY float64,
    stops []GradientStop, currentColorStops ([]bool)? = nil)
    : base(4, centerX, centerY, radiusX, radiusY, stops, currentColorStops) { }
  private init(s VectorRadialGradient) : base(s) { }
  internal override func CloneGradient() Gradient -> VectorRadialGradient(this)
}

internal sealed class NodeVectorState {
  internal var Source VectorAsset?
  internal var Fit ContentFit
  internal var Playing bool = true
  internal var Player VectorAnimationPlayer?
  private var textNodes ([]Node?)?

  internal func DisposePlayer() {
    if let p = Player {
      Player = nil
      p.Dispose()
    }
  }

  internal func DisposeTextNodes() {
    guard let nodes = textNodes else { return }
    textNodes = nil
    for tn in nodes {
      if let a = tn {
        TextLayouts.Dispose(a)
        a.ReleaseSceneIdentity()
      }
    }
  }

  internal func EnsureTextNode(nodeIndex int32, nodeCount int32, text VectorText,
    inheritedColor Color) Node {
    var nodes = textNodes
    if nodes?.Length != nodeCount {
      DisposeTextNodes()
      nodes = [nodeCount]Node?
      textNodes = nodes
    }
    let resolvedColor = if let fill = text.Fill {
      !fill.IsCurrentColor ? fill.Color
        : inheritedColor.WithAlphaByte(uint8((int32(inheritedColor.A) * int32(fill.Color.A) + 127) / 255))
    } else { Color.Transparent }
    if let ex = nodes!![nodeIndex] {
      if !ex.Color.ContentEquals(resolvedColor) {
        ex.Color = resolvedColor
        ex.BumpScenePaintVersion()
      }
      return ex
    }
    let created = Node{
      Kind: NodeKind.Text, SvgTextLayout: true,
      SvgAlphabeticBaseline: text.Baseline == VectorTextBaseline.Alphabetic,
      TextScaleFactor: 1.0F, TextWrap: TextWrap.NoWrap,
      FontSize: NodeLength{ Unit: LengthUnit.Px, Value: float32(text.FontSize) },
      FontWeight: text.FontWeight, FontStyle: text.FontStyle, TextDecoration: text.Decoration,
      FontFamily: text.FontFamily ?? "",
      LetterSpacing: NodeLength{ Unit: LengthUnit.Px, Value: float32(text.LetterSpacing) },
      Color: resolvedColor,
    }
    if text.StrokeWidth > 0.0 && text.StrokeColor.A > 0.0F {
      created.TextStrokeWidth = Length.Px(text.StrokeWidth)
      created.TextStrokeColor = text.StrokeColor
    }
    if let spans = text.Spans {
      let (sb, ranges) = (StringBuilder(), List[TextStyleRange](spans.Length))
      for s in spans {
        let start = sb.Length
        sb.Append(s.Content)
        if sb.Length <= start { continue }
        let st = Style{ FontSize: s.FontSize, FontWeight: s.FontWeight,
          FontStyle: s.FontStyle, TextDecoration: s.Decoration }
        if let fam = s.FontFamily { st.FontFamily = fam }
        if s.LetterSpacing != 0.0 { st.LetterSpacing = s.LetterSpacing }
        if let fill = s.Fill && !fill.IsCurrentColor { st.Color = fill.Color }
        else if s.Fill == nil { st.Color = Color.Transparent }
        if s.StrokeWidth > 0.0 && s.StrokeColor.A > 0.0F {
          st.TextStrokeWidth = s.StrokeWidth
          st.TextStrokeColor = s.StrokeColor
        }
        ranges.Add(TextStyleRange(TextRange(start, sb.Length - start), st))
      }
      created.Content = sb.ToString()
      let _ = PassiveTextPresentations.Apply(created, created.Content, ranges.ToArray())
    } else { created.Content = text.Content }
    let measured = TextLayouts.For(created, -1.0F, measuring: true)
    let dx = text.Anchor == VectorTextAnchor.Middle ? -measured.Width * 0.5F
      : (text.Anchor == VectorTextAnchor.End ? -measured.Width : 0.0F)
    let dy = text.Baseline == VectorTextBaseline.Central ? -measured.Height * 0.5F : 0.0F
    created.Rect = Rect{ X: float32(text.X) + dx, Y: float32(text.Y) + dy,
      W: measured.Width, H: measured.Height }
    nodes!![nodeIndex] = created
    return created
  }
}

internal class VectorLayouts {
  shared {
    internal func Ensure(n Node) NodeVectorState {
      let st = NodeRareStyle.Ensure(n).Vector ??= NodeVectorState()
      n.HasVectorState = true
      return st
    }
    internal func Get(n Node) NodeVectorState? -> n.HasVectorState ? n.RareStyle?.Vector : nil
    internal func Dispose(n Node) {
      if let rare = n.RareStyle, let st = rare.Vector {
        st.DisposePlayer()
        st.DisposeTextNodes()
        st.Source = nil
        rare.Vector = nil
        NodeRareStyle.Prune(n)
      }
      n.HasVectorState = false
      n.ImageIntrinsicWidth = 0.0F
      n.ImageIntrinsicHeight = 0.0F
    }
  }
}

internal class VectorAsset {
  private let document VectorAssetDocument
  private let animation VectorAssetAnimation?

  internal init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode, trustedNormalized bool = false) {
    document = VectorAssetDocument(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, roots, trustedNormalized)
  }

  internal init(viewBoxX float64, viewBoxY float64, viewBoxWidth float64,
    viewBoxHeight float64, roots []VectorNode, animation VectorAssetAnimation,
    trustedNormalized bool = false) {
    document = VectorAssetDocument(viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight, roots, trustedNormalized)
    if animation.Nodes.Length != document.Nodes.Length {
      throw ArgumentException("Animation node count does not match the vector asset", "animation")
    }
    this.animation = animation
  }

  internal prop Document VectorAssetDocument { get -> document }
  internal prop ViewBoxX float64 { get -> document.ViewBoxX }
  internal prop ViewBoxY float64 { get -> document.ViewBoxY }
  internal prop ViewBoxWidth float64 { get -> document.ViewBoxWidth }
  internal prop ViewBoxHeight float64 { get -> document.ViewBoxHeight }
  internal prop Nodes IReadOnlyList[VectorNode] { get -> document.PublicNodes }
  internal prop NodeCount int32 { get -> document.Nodes.Length }
  internal prop ContourCount int32 { get -> document.ContourCount }
  internal prop CurveCount int32 { get -> document.CurveCount }
  internal prop PaintCount int32 { get -> document.PaintCount }
  internal prop StrokeCount int32 { get -> document.StrokeCount }
  internal prop ClipCount int32 { get -> document.ClipCount }
  internal prop HasPlaybackTracks bool { get -> animation != nil && animation.Tracks.Length != 0 }
  internal func PathForNode(index int32) VectorPath -> NodeAt(index).Path

  internal func NodeAt(index int32) VectorNode ->
    if index < 0 || index >= document.Nodes.Length { throw ArgumentOutOfRangeException("index") }
    else { document.Nodes[index] }

  internal func RequireAnimation() VectorAssetAnimation ->
    animation ?? throw InvalidOperationException("Authored vector assets have no playback data")

  internal func IsStrokeVisible(index int32, stroke Stroke?) bool {
    guard let active = stroke else { return false }
    if active.Width > 0.0 { return true }
    guard let cur = animation && hasAnimIdx(cur.Nodes[index].StrokeIndex) else { return false }
    let s = cur.Strokes[int32(cur.Nodes[index].StrokeIndex)]
    if !hasAnimIdx(s.TrackIndex) { return false }
    let tr = cur.Tracks[int32(s.TrackIndex)]
    for f in int32(tr.KeyframeStart) ... int32(tr.KeyframeStart + tr.KeyframeCount) {
      if cur.Keyframes[f].A > 0.0F { return true }
    }
    return false
  }
}

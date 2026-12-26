package Goo

import System
import System.Collections.Generic
import System.Runtime.CompilerServices

internal struct SoftwareScrollCopy {
  internal var Region VulkanDamageRegion
  internal var Offset int32
}

private data struct SceneSubSwDraw(Key uint64, Bounds ConservativeBounds)

private sealed class SceneSubSwScrollSnap {
  internal var Valid bool
  internal var Owner uint64
  internal var Offset int32
  internal var Clip ConservativeBounds
  internal let Fixed List[SceneSubSwDraw] = List[SceneSubSwDraw]()
  internal let Moving List[SceneSubSwDraw] = List[SceneSubSwDraw]()
}

internal sealed class SoftwareEditorDamageState {
  internal var Stamp uint64
  internal var StateKey uint64
  internal var Prev List[SceneSubSwDraw] = List[SceneSubSwDraw]()
  internal var Cur List[SceneSubSwDraw] = List[SceneSubSwDraw]()
}

internal partial class VulkanSceneCompiler {
  private let opacityCheckBounds []ConservativeBounds = [8]ConservativeBounds
  private let cornerRadii []float32 = [4]float32
  private let cornerCounts []int32 = [4]int32
  private var prevSwScroll SceneSubSwScrollSnap?
  private var nextSwScroll SceneSubSwScrollSnap?

  private func HasShapePath(n Node) bool -> n.Kind == NodeKind.Shape && n.ShapePainterDraw == nil

  private func ShapePaintNeedsMask(n Node) bool ->
    HasShapePath(n)
      && (n.ShapeFillGradient != nil
        || (n.HasBackgroundImageState && BackgroundImageLayouts.Source(n) != nil))

  private func ClipDepthOk(parentChain int32, out depth int32) bool {
    depth = parentChain > 0 && parentChain < frame.ClipChainCount ? frame.ClipChains[parentChain].Depth : 0
    return parentChain >= 0 && parentChain < frame.ClipChainCount && depth < MaxPathClipDepth
  }

  private func AppendZeroPathClip(parentChain int32, key uint64) int32 ->
    frame.AddZeroClipChain(parentChain, key)

  private func CommitClipMask(parentChain int32, depth int32, key uint64, mask ClipMaskRecord) int32 ->
    frame.AddClipChain(ClipChainRecord{
      ParentIndex: parentChain, MaskIndex: frame.AddClipMask(mask), Depth: depth + 1, ContentKey: key,
    })

  private func MakePathMask(
    enc PathBandEncoding, b ConservativeBounds, pb ConservativeBounds, m PathMapping,
    fit ContentFit, fr uint32, tr int32, key uint64,
    stroke PathStrokeStyle = default(PathStrokeStyle), curves uint32 = 0u) ClipMaskRecord ->
    ClipMaskRecord{
      Encoding: enc, GeometryRevision: enc.GeometryRevision,
      AtlasWordOffset: frame.GetOrAddPath(enc), AtlasWordCount: uint32(enc.WordCount),
      CurveCount: curves, Stroke: stroke, Bounds: b, PathBounds: pb, Fit: fit, FillRule: fr,
      ScaleX: m.ScaleX, ScaleY: m.ScaleY, TranslateX: m.TranslateX, TranslateY: m.TranslateY,
      TransformIndex: tr, ContentKey: key,
    }

  private func PublishPathClip(
    parentChain int32, depth int32, key uint64, enc PathBandEncoding, b ConservativeBounds,
    m PathMapping, fit ContentFit, fillRule uint32, tr int32) int32 ->
    CommitClipMask(parentChain, depth, key,
      MakePathMask(enc, b, MappedPathBounds(enc.Bounds, m), m, fit, fillRule, tr, key))

  private func PublishAnalyticClip(
    parentChain int32, depth int32, key uint64, b ConservativeBounds,
    r0 float32, r1 float32, r2 float32, r3 float32, tr int32, linear bool) int32 ->
    CommitClipMask(parentChain, depth, key, ClipMaskRecord{
      Bounds: b, ScaleX: b.Width, ScaleY: b.Height, TranslateX: b.X, TranslateY: b.Y,
      TransformIndex: tr, ContentKey: key, AnalyticBox: !linear, LinearMask: linear,
      RadiusTopLeft: r0, RadiusTopRight: r1, RadiusBottomRight: r2, RadiusBottomLeft: r3,
    })

  private func TryPublishClip(
    n Node, dp VectorPath, fit ContentFit, fillRule uint32, keyB ConservativeBounds,
    cov ConservativeBounds, m PathMapping, tr int32, parentChain int32, salt uint64 = 0uL) int32 {
    if !ClipDepthOk(parentChain, out var depth) { return -1 }
    guard let enc = PathBandEncoder.EnsureEncoded(dp) else { return -1 }
    var key = ClipContentKey(n, dp, fit, fillRule, keyB, tr)
    if salt != 0uL { key = SceneSubHashMix(key, salt) }
    return PublishPathClip(parentChain, depth, key, enc, cov, m, fit, fillRule, tr)
  }

  private func EmitClipPath(
    n Node, path VectorPath, fillRule FillRule, fallbackB ConservativeBounds, m PathMapping,
    tr int32, parentChain int32, salt uint64, allowZero bool, unionWithFallback bool) int32 {
    if path.CommandCount == 0 || !ClipDepthOk(parentChain, out _) { return -1 }
    let scale = PathDeviceScale(tr)
    let dp = scale > 0.0F ? PathGeometry.ForDrawing(path, scale) : path
    let cg = PathGeometry.For(dp)
    let closed = allowZero ? ClosedPathBounds(cg) : ConservativeBounds{}
    if !cg.HasFillContour || (allowZero && closed.IsEmpty) {
      return allowZero ? AppendZeroPathClip(parentChain,
        SceneSubHashMix(ClipContentKey(n, dp, ContentFit.Fill, uint32(fillRule), fallbackB, tr), salt)) : -1
    }
    let cb = allowZero
      ? (unionWithFallback ? SceneSubUnionBounds(fallbackB, closed.Inflate(1.0F)) : closed.Inflate(1.0F))
      : {
        let mapped = MappedPathBounds(GeomBounds(cg), m).Inflate(1.0F)
        mapped.IsEmpty ? fallbackB : mapped
      }
    return TryPublishClip(n, dp, ContentFit.Fill, uint32(fillRule), allowZero ? fallbackB : cb,
      cb, m, tr, parentChain, salt)
  }

  private func ResolveShapePaintClip(
    n Node, b ConservativeBounds, shape ResolvedShapeGeometry, tr int32, parentChain int32) int32 {
    if !ClipDepthOk(parentChain, out var depth) { return -1 }
    let key = ClipContentKey(n, shape.Path, ContentFit.Fill, uint32(n.ShapeFillRule), b, tr)
    let geom = PathGeometry.For(shape.Path)
    let closed = ClosedPathBounds(geom)
    if !geom.HasFillContour || closed.IsEmpty { return AppendZeroPathClip(parentChain, key) }
    guard let enc = PathBandEncoder.EnsureEncoded(shape.Path) else {
      return AppendZeroPathClip(parentChain, key)
    }
    let cov = n.ShapeFillGradient != nil
      ? unionVulkanSceneBounds(b, MappedPathBounds(closed, shape.Mapping).Inflate(1.0F)) : b
    return PublishPathClip(
      parentChain, depth, key, enc, cov, shape.Mapping, ContentFit.Fill, uint32(n.ShapeFillRule), tr)
  }

  private func ResolvePathClip(n Node, b ConservativeBounds, tr int32, parentChain int32) int32 {
    if !n.HasClipPath { return -1 }
    guard let clip = ClipPaths.Get(n) else { return -1 }
    if !ClipDepthOk(parentChain, out var depth) { return -1 }
    let key = ClipContentKey(n, clip.Path, clip.Fit, uint32(clip.FillRule), b, tr)
    let geom = PathGeometry.For(clip.Path)
    let m = geom.HasFillContour && !ClosedPathBounds(geom).IsEmpty
      ? PathGeometry.Map(clip.Path, clip.Fit, b.X, b.Y, b.Width, b.Height) : PathMapping{}
    if !m.Valid || m.ScaleX == 0.0F || m.ScaleY == 0.0F { return AppendZeroPathClip(parentChain, key) }
    let scale = PathDeviceScale(tr) * MathF.Max(MathF.Abs(m.ScaleX), MathF.Abs(m.ScaleY))
    guard let enc = PathBandEncoder.EnsureEncoded(PathGeometry.ForDrawing(clip.Path, scale)) else {
      return AppendZeroPathClip(parentChain, key)
    }
    return PublishPathClip(parentChain, depth, key, enc, b, m, clip.Fit, uint32(clip.FillRule), tr)
  }

  private func PadRadii(n Node, b ConservativeBounds, ins ConservativeBounds, content bool = false)
    (float32, float32, float32, float32) -> (
    InnerRadius(n, n.BorderTopLeftRadius, n.BorderRadius, b, ins, true, true, content),
    InnerRadius(n, n.BorderTopRightRadius, n.BorderRadius, b, ins, false, true, content),
    InnerRadius(n, n.BorderBottomRightRadius, n.BorderRadius, b, ins, false, false, content),
    InnerRadius(n, n.BorderBottomLeftRadius, n.BorderRadius, b, ins, true, false, content)
  )

  private func OverflowRadii(n Node, b ConservativeBounds, ins ConservativeBounds)
    (float32, float32, float32, float32) -> PadRadii(n, b, ins, n.Kind == NodeKind.Image)

  private func MatchesRoundedOverflow(n Node, b ConservativeBounds, trIdx int32, ctx SceneSubCtx) bool {
    guard let owner = ctx.OvOwner else { return false }
    if b.IsEmpty || !HasRadius(n, b) { return false }
    let ob = NodeBounds(owner)
    let cb = OverflowB(owner, ob)
    if cb.IsEmpty { return false }
    let t = FrameTr(trIdx)
    let ct = FrameTr(ctx.OvTr)
    if t.A * b.Width != ct.A * cb.Width || t.B * b.Width != ct.B * cb.Width
      || t.C * b.Height != ct.C * cb.Height || t.D * b.Height != ct.D * cb.Height
      || t.A * b.X + t.C * b.Y + t.TX != ct.A * cb.X + ct.C * cb.Y + ct.TX
      || t.B * b.X + t.D * b.Y + t.TY != ct.B * cb.X + ct.D * cb.Y + ct.TY { return false }
    let (tl, tr, br, bl) = Radii(n, b)
    let (ctl, ctr, cbr, cbl) = OverflowRadii(owner, ob, cb)
    return tl / b.Width == ctl / cb.Width && tl / b.Height == ctl / cb.Height
      && tr / b.Width == ctr / cb.Width && tr / b.Height == ctr / cb.Height
      && br / b.Width == cbr / cb.Width && br / b.Height == cbr / cb.Height
      && bl / b.Width == cbl / cb.Width && bl / b.Height == cbl / cb.Height
  }

  private func ClampFadeAxis(ov Overflow, sc float32, maxSc float32, ref lo float32, ref hi float32) {
    if ov == Overflow.Visible {
      lo = 0.0F
      hi = 0.0F
    } else if ov == Overflow.Scroll {
      let s = MathF.Max(0.0F, sc)
      lo = MathF.Min(lo, s)
      hi = MathF.Min(hi, MathF.Max(0.0F, maxSc - s))
    }
  }

  private func ResolveEffectiveOverflowFade(
    n Node, cb ConservativeBounds,
    out ft float32, out fr float32, out fb float32, out fl float32) bool {
    ft = 0.0F
    fr = 0.0F
    fb = 0.0F
    fl = 0.0F
    if !n.HasOverflowFade || cb.IsEmpty
      || !OverflowFading.ResolveEdges(n, cb.Width, cb.Height, out fl, out ft, out fr, out fb) { return false }
    ClampFadeAxis(n.OverflowX, n.ScrollX, maxScrollX(n), ref fl, ref fr)
    ClampFadeAxis(n.OverflowY, n.ScrollY, maxScrollY(n), ref ft, ref fb)
    return ft > 0.0F || fr > 0.0F || fb > 0.0F || fl > 0.0F
  }

  private func PublishFadeClip(
    n Node, cb ConservativeBounds, ft float32, fr float32, fb float32, fl float32,
    tr int32, parentChain int32, depth int32) int32 ->
    PublishAnalyticClip(parentChain, depth,
      SceneSubHashMix(AnalyticClipKey(OwnerId(n) | LinearFadeMaskBit, cb, ft, fr, fb, fl, tr),
        LinearFadeMaskBit), cb, ft, fr, fb, fl, tr, true)

  private func ResolveOverflowFadeClip(n Node, cb ConservativeBounds, tr int32, parentChain int32) int32 ->
    ResolveEffectiveOverflowFade(n, cb, out var ft, out var fr, out var fb, out var fl)
      && ClipDepthOk(parentChain, out var depth)
      ? PublishFadeClip(n, cb, ft, fr, fb, fl, tr, parentChain, depth) : -1

  private func ResolveTextTrimmingFadeClip(n Node, tr int32, parentChain int32) int32 {
    if n.Kind != NodeKind.Text || n.TextTrimming != TextTrimming.Fade { return -1 }
    let (cw, ch) = (BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
    if cw <= 0.0F || ch <= 0.0F { return -1 }
    let layout = TextLayouts.For(n, cw)
    if !(layout.Width > cw + 0.5F || layout.Clamped) || !ClipDepthOk(parentChain, out var depth) { return -1 }
    let rtl = layout.Lines.Count > 0 ? layout.Lines[layout.Lines.Count - 1].RightToLeft
      : n.Direction == Direction.RightToLeft
    var fw = OverflowFading.ResolveEdge(
      OverflowFading.GetEdge(n, rtl ? StyleField.OverflowFadeLeft : StyleField.OverflowFadeRight), cw)
    if fw <= 0.0F { fw = 2.2F * TextLayouts.resolvedLineHeight(n) }
    fw = MathF.Min(fw, cw)
    if fw <= 0.0F { return -1 }
    var cb = SceneSubRect(BoxGeometry.ContentLeft(n), BoxGeometry.ContentTop(n), cw, ch)
    if layout.Clamped && layout.Width <= cw + 0.5F && layout.Lines.Count > 0 {
      let li = layout.Lines.Count - 1
      let line = layout.Lines[li]
      let lw = if let rich = layout.Rich { rich.Lines[li].Width } else { line.Width }
      if lw > 0.0F {
        let lx = cb.X + TextLayouts.lineOffset(n, lw, line.RightToLeft, cw)
        let (l, r) = (MathF.Max(cb.X, lx), MathF.Min(cb.X + cw, lx + lw))
        if r > l {
          cb = SceneSubRect(l, cb.Y, r - l, ch)
          fw = MathF.Min(fw, cb.Width)
        }
      }
    }
    return PublishFadeClip(n, cb, 0.0F, rtl ? 0.0F : fw, 0.0F, rtl ? fw : 0.0F, tr, parentChain, depth)
  }

  private func HashTransformChain(ref h SceneSubHasher, trIdx int32) {
    var idx = trIdx
    var steps = 0
    while idx >= 0 && idx < frame.TransformCount && steps++ < frame.TransformCount {
      let tr = frame.Transforms[idx]
      h.F4(tr.A, tr.B, tr.C, tr.D)
      h.F2(tr.TX, tr.TY)
      idx = tr.ParentIndex
    }
  }

  private func AnalyticClipKey(
    id uint64, b ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32, tr int32) uint64 {
    var h = SceneSubHasher{ V: PathHashOffset }
    h.U(id)
    h.Rect(b)
    h.F4(r0, r1, r2, r3)
    HashTransformChain(ref h, tr)
    return h.V
  }

  private func ResolveRoundedOverflowClip(
    n Node, b ConservativeBounds, cb ConservativeBounds, tr int32, parentChain int32,
    borderBox bool = false) int32 {
    let maskBit = borderBox ? BackdropBlurMaskBit : OverflowClipMaskBit
    if b.IsEmpty || !ClipDepthOk(parentChain, out var depth) { return -1 }
    let sid = OwnerId(n) | maskBit
    if cb.IsEmpty {
      var h = SceneSubHasher{ V: sid }
      h.Rect(cb)
      h.U(maskBit)
      return AppendZeroPathClip(parentChain, h.V)
    }
    let (r0, r1, r2, r3) = borderBox ? Radii(n, b) : OverflowRadii(n, b, cb)
    return PublishAnalyticClip(parentChain, depth, AnalyticClipKey(sid, cb, r0, r1, r2, r3, tr),
      cb, r0, r1, r2, r3, tr, false)
  }

  private func ResolveMixedOverflowClip(
    n Node, b ConservativeBounds, tr int32, parentChain int32, clipsX bool) int32 {
    if !ClipDepthOk(parentChain, out var depth) { return -1 }
    let sid = OwnerId(n) | OverflowClipMaskBit
    let tag = clipsX ? 1uL : 2uL
    if clipsX ? b.Width <= 0.0F : b.Height <= 0.0F {
      var h = SceneSubHasher{ V: sid }
      h.Rect(b)
      h.U2(OverflowClipMaskBit, tag)
      return AppendZeroPathClip(parentChain, h.V)
    }
    if clipViewportWidth <= 0.0F || clipViewportHeight <= 0.0F { return -1 }
    let p0 = TransformGeometry.WindowToNode(n, 0.0F, 0.0F)
    let p1 = TransformGeometry.WindowToNode(n, clipViewportWidth, 0.0F)
    let p2 = TransformGeometry.WindowToNode(n, 0.0F, clipViewportHeight)
    let p3 = TransformGeometry.WindowToNode(n, clipViewportWidth, clipViewportHeight)
    if !p0.Valid || !p1.Valid || !p2.Valid || !p3.Valid { return -1 }
    let (v0, v1, v2, v3) = clipsX ? (p0.Y, p1.Y, p2.Y, p3.Y) : (p0.X, p1.X, p2.X, p3.X)
    let lo = MathF.Min(MathF.Min(v0, v1), MathF.Min(v2, v3))
    let hi = MathF.Max(MathF.Max(v0, v1), MathF.Max(v2, v3))
    let span = hi - lo + 4.0F
    if !Single.IsFinite(lo) || !Single.IsFinite(hi) || !Single.IsFinite(span) || span <= 0.0F { return -1 }
    let cb = clipsX ? SceneSubRect(b.X, lo - 2.0F, b.Width, span) : SceneSubRect(lo - 2.0F, b.Y, span, b.Height)
    let key = SceneSubHashMix(AnalyticClipKey(sid, cb, 0.0F, 0.0F, 0.0F, 0.0F, tr), tag)
    return PublishAnalyticClip(parentChain, depth, key, cb, 0.0F, 0.0F, 0.0F, 0.0F, tr, false)
  }

  private func GradientPrim(g Gradient) SceneSubUPrim -> switch g {
    case _ is VectorLinearGradient, _ is LinearGradient: SceneSubUPrim.LinearGradient
    case _ is VectorRadialGradient, _ is RadialGradient: SceneSubUPrim.RadialGradient
    case _: SceneSubUPrim.Gradient
  }

  private func MarkShapePaintUnsupported(n Node) {
    if let g = n.BackgroundGradient { MarkUnsupported(n, SceneSubUField.BackgroundGradient, GradientPrim(g)) }
    if n.HasBackgroundImageState && BackgroundImageLayouts.Source(n) != nil {
      RecUnsup(n, SceneSubUField.BackgroundImageSource, SceneSubUPrim.BackgroundImage)
    }
  }

  private func MarkPathClipUnsupported(n Node) {
    MarkUnsupported(n, SceneSubUField.ClipPath, SceneSubUPrim.ClipPath)
    if ClipPaths.Fit(n) != ContentFit.Fill {
      RecUnsup(n, SceneSubUField.ClipPathFit, SceneSubUPrim.ClipPath)
    }
  }

  private func ClosedPathBounds(g PathGeometry) ConservativeBounds {
    if g.EdgeCount == 0 { return ConservativeBounds{} }
    var (x0, y0) = (Single.PositiveInfinity, Single.PositiveInfinity)
    var (x1, y1) = (Single.NegativeInfinity, Single.NegativeInfinity)
    for i in 0 ... g.EdgeCount {
      let e = g.Edges[i]
      x0 = MathF.Min(x0, MathF.Min(e.A.X, e.B.X))
      y0 = MathF.Min(y0, MathF.Min(e.A.Y, e.B.Y))
      x1 = MathF.Max(x1, MathF.Max(e.A.X, e.B.X))
      y1 = MathF.Max(y1, MathF.Max(e.A.Y, e.B.Y))
    }
    return Single.IsFinite(x0) && Single.IsFinite(y0) && Single.IsFinite(x1) && Single.IsFinite(y1)
      ? SceneSubRect(x0, y0, x1 - x0, y1 - y0) : ConservativeBounds{}
  }

  private func MappedPathBounds(src ConservativeBounds, m PathMapping) ConservativeBounds {
    let (l, t) = (src.X * m.ScaleX + m.TranslateX, src.Y * m.ScaleY + m.TranslateY)
    let (r, b) = (src.Right * m.ScaleX + m.TranslateX, src.Bottom * m.ScaleY + m.TranslateY)
    return SceneSubRect(MathF.Min(l, r), MathF.Min(t, b), MathF.Abs(r - l), MathF.Abs(b - t))
  }

  private func ClipContentKey(
    n Node, path VectorPath, fit ContentFit, fillRule uint32, b ConservativeBounds, tr int32) uint64 {
    var h = SceneSubHasher{ V: PathHashOffset }
    h.U4(OwnerId(n), path.Hash, path.GeometryRevision, uint64(int32(fit)))
    h.U(uint64(fillRule))
    if n.Kind == NodeKind.Shape {
      h.U(n.ShapeStrokeInset ? 1uL : 0uL)
      if n.ShapeVectorEffect == VectorEffect.NonScalingStroke {
        h.U3(uint64(int32(n.ShapeVectorEffect)),
          uint64(int32(n.ShapeStrokeCap)), uint64(int32(n.ShapeStrokeJoin)))
        h.F4(n.ShapeStrokeWidth.PxValue, float32(n.MiterLimit), float32(n.StrokeStart), float32(n.StrokeEnd))
        if let dashes = n.Dashes {
          h.U2(uint64(uint32(RuntimeHelpers.GetHashCode(dashes))), dashes.Revision)
        }
      }
    }
    h.Rect(b)
    HashTransformChain(ref h, tr)
    return h.V
  }

  private func HasNoBoxDecoration(n Node, b ConservativeBounds) bool ->
    n.BackgroundGradient == nil && !n.HasBackgroundImageState && !n.HasOutlineState
      && boxShadowCount(n.BoxShadows) == 0 && n.BackdropBlur <= 0.0F
      && n.BlendMode == BlendMode.Normal && !styleMaskHas(n.AppliedMask, StyleField.Shader)
      && !HasBorder(n, b)

  private func SkipCheckNode(n Node) bool ->
    n.IsPortal || n.Retired || n.Display == Display.None
      || n.Visibility == Visibility.Hidden || n.Opacity <= 0.0F

  private func MayScroll(n Node) bool ->
    n.Kind == NodeKind.Editor || n.OverflowX == Overflow.Scroll || n.OverflowY == Overflow.Scroll
      || n.ScrollX != 0.0F || n.ScrollY != 0.0F

  private func OwnBoxPaintLayerCount(n Node) int32 ->
    (n.BackgroundColor.A > 0.0F || n.BackgroundGradient != nil ? 1 : 0)
      + (n.HasBackgroundImageState ? 1 : 0)
      + (n.BackdropBlur > 0.0F || styleMaskHas(n.AppliedMask, StyleField.Shader)
        || n.BlendMode != BlendMode.Normal ? 2 : 0)
      + (n.Kind == NodeKind.Text ? (n.TextDecoration != TextDecoration.None ? 2 : 1)
        : (n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor) ? (n.Focused || n.Anchor != n.Caret ? 2 : 1)
        : n.Kind == NodeKind.Image ? 1 : 0)

  private func OwnOutsetPaintLayerCount(n Node) int32 ->
    (n.HasOutlineState ? 1 : 0) + (boxShadowCount(n.BoxShadows) != 0 ? 1 : 0)
      + (n.Kind == NodeKind.Text && (n.HasTextShadowState || n.HasTextStrokeState) ? 1
        : n.HasVectorState ? CountNodeVectorDraws(n)
        : n.Kind == NodeKind.Shape
          ? (n.ShapePainterDraw != nil ? 2
            : (n.EffectiveShapeFillColor().A > uint8(0) || n.ShapeFillGradient != nil ? 1 : 0)
              + (n.ShapeStrokeWidth.HasMagnitude && n.EffectiveShapeStrokeColor().A > uint8(0) ? 1 : 0))
        : 0)

  private func OwnTotalLayers(n Node, b ConservativeBounds) int32 ->
    OwnBoxPaintLayerCount(n) + OwnOutsetPaintLayerCount(n) + (HasBorder(n, b) ? 1 : 0)

  private func XformCheckB(exp ConservativeBounds, tr PrimitiveTransform) ConservativeBounds ->
    exp.IsEmpty ? ConservativeBounds{}
      : tr.A == 1.0F && tr.B == 0.0F && tr.C == 0.0F && tr.D == 1.0F ? XformB(exp, tr)
      : XformB(exp, tr).Inflate(0.5F)

  private func TextOnlyCornerBounds(n Node, r ConservativeBounds) ConservativeBounds {
    if n.Kind != NodeKind.Text || n.BackgroundColor.A > 0.0F || !HasNoBoxDecoration(n, r) {
      return ExpandedPaintBounds(n, r)
    }
    var baseB = r
    if let scene = textScene && scene.TryGetCachedTextPaintBounds(n, r, out var cached) { baseB = cached }
    else if n.TextWrap == TextWrap.Wrap {
      baseB = SceneSubRect(BoxGeometry.ContentLeft(n), BoxGeometry.ContentTop(n),
        BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
    }
    return n.HasTextShadowState || n.HasTextStrokeState ? baseB.Inflate(8.0F) : baseB
  }

  private func EdgeCornerHit(
    x float32, y float32, w float32, h float32, tr PrimitiveTransform,
    clip ConservativeBounds, rad float32, c int32) bool ->
    OverlapsCorner(XformCheckB(SceneSubRect(x, y, w, h), tr), clip, rad, c)

  private func BorderOverlapsCorner(
    n Node, r ConservativeBounds, tr PrimitiveTransform,
    clip ConservativeBounds, rad float32, c int32) bool {
    if rad <= 0.0F || r.IsEmpty { return false }
    let (tw, rw, bw, lw) = BorderWidths(n, r)
    let (r0, r1, r2, r3) = Radii(n, r)
    let ts = MathF.Max(tw, MathF.Max(lw > 0.0F ? r0 : 0.0F, rw > 0.0F ? r1 : 0.0F))
    let bs = MathF.Max(bw, MathF.Max(lw > 0.0F ? r3 : 0.0F, rw > 0.0F ? r2 : 0.0F))
    let ls = MathF.Max(lw, MathF.Max(tw > 0.0F ? r0 : 0.0F, bw > 0.0F ? r3 : 0.0F))
    let rs = MathF.Max(rw, MathF.Max(tw > 0.0F ? r1 : 0.0F, bw > 0.0F ? r2 : 0.0F))
    return (tw > 0.0F && EdgeCornerHit(r.X, r.Y, r.Width, ts, tr, clip, rad, c))
      || (bw > 0.0F && EdgeCornerHit(r.X, r.Bottom - bs, r.Width, bs, tr, clip, rad, c))
      || (lw > 0.0F && EdgeCornerHit(r.X, r.Y, ls, r.Height, tr, clip, rad, c))
      || (rw > 0.0F && EdgeCornerHit(r.Right - rs, r.Y, rs, r.Height, tr, clip, rad, c))
  }

  private func ExpandedPaintBounds(n Node, b ConservativeBounds) ConservativeBounds {
    if !n.HasOutlineState && boxShadowCount(n.BoxShadows) == 0 && n.Kind != NodeKind.Shape
      && !n.HasTextShadowState && !n.HasTextStrokeState && !n.SvgAlphabeticBaseline { return b }
    let res = ExpandedChunkBounds(n, b, CanShadow(n))
    return n.HasTextShadowState || n.HasTextStrokeState ? res.Inflate(8.0F) : res
  }

  private func OverlapsCorner(w ConservativeBounds, clip ConservativeBounds, r float32, c int32) bool {
    if r <= 0.0F || w.IsEmpty { return false }
    let (isLeft, isTop) = (c == 0 || c == 3, c < 2)
    let (cx, cy) = (isLeft ? clip.X + r : clip.Right - r, isTop ? clip.Y + r : clip.Bottom - r)
    if (isLeft ? (w.X >= cx - 0.001F || w.Right <= clip.X) : (w.Right <= cx + 0.001F || w.X >= clip.Right))
      || (isTop ? (w.Y >= cy - 0.001F || w.Bottom <= clip.Y) : (w.Bottom <= cy + 0.001F || w.Y >= clip.Bottom)) {
      return false
    }
    let safeR = r - 0.5F
    if safeR <= 0.0F { return true }
    let dx = cx - (isLeft ? MathF.Max(w.X, clip.X) : MathF.Min(w.Right, clip.Right))
    let dy = cy - (isTop ? MathF.Max(w.Y, clip.Y) : MathF.Min(w.Bottom, clip.Bottom))
    return dx * dx + dy * dy > safeR * safeR
  }

  private func OverlapsAnyCorner(w ConservativeBounds, clip ConservativeBounds) bool ->
    OverlapsCorner(w, clip, cornerRadii[0], 0) || OverlapsCorner(w, clip, cornerRadii[1], 1)
      || OverlapsCorner(w, clip, cornerRadii[2], 2) || OverlapsCorner(w, clip, cornerRadii[3], 3)

  private func ScrollbarAxisTouchesCorner(n Node, vert bool, clip ConservativeBounds) bool {
    if scrollbarAlpha(n, vert) <= 0.0F { return false }
    guard let d = effectiveScrollbar(n, vert) else { return false }
    var geom ScrollThumbGeometry
    if !(vert ? verticalScrollThumb(n, out geom) : horizontalScrollThumb(n, out geom)) { return false }
    if (d.TrackColor.A > uint8(0) || (d.TrackHoverColor?.A ?? uint8(0)) > uint8(0))
      && OverlapsAnyCorner(SceneSubToBounds(geom.TrackBounds), clip) { return true }
    var thumb = geom.Bounds
    if let exp = d.ThumbThickness {
      let tw = MathF.Min(float32(exp), vert ? thumb.W : thumb.H)
      if vert {
        thumb.X += (thumb.W - tw) * 0.5F
        thumb.W = tw
      } else {
        thumb.Y += (thumb.H - tw) * 0.5F
        thumb.H = tw
      }
    }
    return OverlapsAnyCorner(SceneSubToBounds(thumb), clip)
  }

  private func ScrollbarTouchesAnyCorner(n Node, clip ConservativeBounds) bool ->
    ScrollbarAxisTouchesCorner(n, true, clip) || ScrollbarAxisTouchesCorner(n, false, clip)

  private func NeedsRoundedLayer(
    n Node, b ConservativeBounds, hasBorder bool, scrolls bool,
    hasScrollbars bool, worldTr PrimitiveTransform, activeClip ConservativeBounds) bool {
    let clip = hasBorder ? PadB(n, b) : b
    if clip.IsEmpty { return false }
    let (r0, r1, r2, r3) = hasBorder ? PadRadii(n, b, clip) : Radii(n, b)
    cornerRadii[0] = r0
    cornerRadii[1] = r1
    cornerRadii[2] = r2
    cornerRadii[3] = r3
    var anyVis = false
    for c in 0 ... 4 {
      cornerCounts[c] = 0
      let r = cornerRadii[c]
      if r <= 0.0F { continue }
      if worldTr.B == 0.0F && worldTr.C == 0.0F && IsDisjoint(XformB(SceneSubRect(
        (c == 0 || c == 3) ? clip.X : clip.Right - r, c < 2 ? clip.Y : clip.Bottom - r, r, r),
        worldTr), activeClip) {
        cornerRadii[c] = 0.0F
        continue
      }
      anyVis = true
    }
    if !anyVis { return false }
    let limit = hasBorder && n.Kind != NodeKind.Image ? 1 : 0
    if n.Kind == NodeKind.Editor {
      let ec = TextEditorContentBounds(n)
      let edL = n.Focused || n.Anchor != n.Caret ? 2 : 1
      for c in 0 ... 4 {
        if OverlapsCorner(ec, clip, cornerRadii[c], c) {
          cornerCounts[c] += edL
          if cornerCounts[c] > limit { return true }
        }
      }
      let gw = n.EditorShowLineNumbers ? TextEditorLayouts.GutterWidth(n) : 0.0F
      if gw > 0.0F {
        let g = SceneSubRect(b.X, b.Y, gw, b.Height)
        if (OverlapsCorner(g, clip, cornerRadii[0], 0) && ++cornerCounts[0] > limit)
          || (OverlapsCorner(g, clip, cornerRadii[3], 3) && ++cornerCounts[3] > limit) { return true }
      }
    }
    if hasScrollbars && ScrollbarTouchesAnyCorner(n, clip) { return true }
    let contentTr = ChildScrollTr(n, PrimitiveTransform{ A: 1.0F, D: 1.0F }, scrolls)
    var visited = 0
    let children = n.Children
    let blocks = n.SubtreeChildBlocks
    let blkArr = blocks != nil && blocks.Length == ((children.Count + 31) >> 5) ? blocks : nil
    for idx in 0 ... (blkArr != nil ? blkArr.Length : children.Count) {
      var start = idx
      var end = idx + 1
      if let ba = blkArr {
        let blk = ba[idx]
        if blk.W < 0.0F || blk.H < 0.0F
          || !OverlapsAnyCorner(XformCheckB(SceneSubToBounds(blk), contentTr), clip) { continue }
        start = idx << 5
        end = Math.Min(children.Count, start + 32)
      }
      for i in start ... end {
        if CheckRoundedCorners(children[i], contentTr, clip, limit, ref visited) { return true }
      }
    }
    return false
  }

  private func ChildScrollTr(n Node, tr PrimitiveTransform, mayScroll bool) PrimitiveTransform ->
    mayScroll ? PrimitiveTransform{
      A: tr.A, B: tr.B, C: tr.C, D: tr.D, TX: tr.TX - n.ScrollX, TY: tr.TY - n.ScrollY,
    } : tr

  private func CheckRoundedCorners(
    n Node, relTr PrimitiveTransform, clip ConservativeBounds, limit int32, ref visited int32) bool {
    if SkipCheckNode(n) { return false }
    if visited++ >= 2048 { return true }
    let childTr = n.HasVisualTransform ? MulTr(relTr, CompilerTransform(n)) : relTr
    let rect = NodeBounds(n)
    let exp = n.Kind == NodeKind.Text ? TextOnlyCornerBounds(n, rect) : ExpandedPaintBounds(n, rect)
    let world = XformCheckB(exp, childTr)
    if OverlapsAnyCorner(world, clip) {
      let hasBorder = HasBorder(n, rect)
      let boxL = OwnBoxPaintLayerCount(n)
      let outL = OwnOutsetPaintLayerCount(n)
      if boxL > 0 || outL > 0 || hasBorder {
        let diff = !SceneSubSameBounds(exp, rect)
        let boxW = diff && n.Kind != NodeKind.Text ? XformCheckB(rect, childTr) : world
        for c in 0 ... 4 {
          let r = cornerRadii[c]
          if !OverlapsCorner(world, clip, r, c) { continue }
          let inBox = !diff || n.Kind == NodeKind.Text || OverlapsCorner(boxW, clip, r, c)
          cornerCounts[c] += outL + (inBox ? boxL : 0)
            + (hasBorder && inBox && BorderOverlapsCorner(n, rect, childTr, clip, r, c) ? 1 : 0)
          if cornerCounts[c] > limit { return true }
        }
      }
    } else if n.PaintContained || n.Kind == NodeKind.Editor
      || (n.OverflowX != Overflow.Visible && n.OverflowY != Overflow.Visible)
      || (n.SubtreeCullable && n.SubtreeBounds.W >= 0.0F && n.SubtreeBounds.H >= 0.0F
        && !OverlapsAnyCorner(XformCheckB(SceneSubToBounds(n.SubtreeBounds), childTr), clip)) {
      return false
    }
    let mayScroll = MayScroll(n)
    if mayScroll && HasActiveScrollbars(n) { return true }
    let contentTr = ChildScrollTr(n, childTr, mayScroll)
    for i in 0 ... n.Children.Count {
      if CheckRoundedCorners(n.Children[i], contentTr, clip, limit, ref visited) { return true }
    }
    return false
  }

  private func NeedsOpLayer(n Node, b ConservativeBounds, hasScrollbars bool) bool {
    if hasScrollbars || n.Kind == NodeKind.Editor || OwnTotalLayers(n, b) != 0 { return true }
    var (count, visited) = (0, 0)
    let contentTr = ChildScrollTr(n, PrimitiveTransform{ A: 1.0F, D: 1.0F }, ScrollsContent(n))
    for i in 0 ... n.Children.Count {
      if CheckOpacityOverlap(n.Children[i], contentTr, ref count, ref visited) { return true }
    }
    return false
  }

  private func CheckOpacityOverlap(
    n Node, relTr PrimitiveTransform, ref count int32, ref visited int32) bool {
    if SkipCheckNode(n) { return false }
    if visited++ >= 32 { return true }
    let mayScroll = MayScroll(n)
    if n.Kind == NodeKind.Editor || n.BackdropBlur > 0.0F || NodeShader(n) != nil
      || n.BlendMode != BlendMode.Normal || (mayScroll && HasActiveScrollbars(n)) { return true }
    let rect = NodeBounds(n)
    let layers = OwnTotalLayers(n, rect)
    if layers > 1 { return true }
    let childTr = n.HasVisualTransform ? MulTr(relTr, CompilerTransform(n)) : relTr
    if layers == 1 {
      if count >= opacityCheckBounds.Length { return true }
      let exp = ExpandedPaintBounds(n, rect)
      let painted = exp.IsEmpty ? ConservativeBounds{} : XformB(exp, childTr).Inflate(1.0F)
      if !painted.IsEmpty {
        for i in 0 ... count {
          if !IsDisjoint(opacityCheckBounds[i], painted) { return true }
        }
        opacityCheckBounds[count++] = painted
      }
    }
    let contentTr = ChildScrollTr(n, childTr, mayScroll)
    for i in 0 ... n.Children.Count {
      if CheckOpacityOverlap(n.Children[i], contentTr, ref count, ref visited) { return true }
    }
    return false
  }

  private func CompilerTransform(node Node) PrimitiveTransform {
    if !node.HasVisualTransform { return PrimitiveTransform{ A: 1.0F, D: 1.0F } }
    let m = TransformGeometry.Matrix(node)
    return PrimitiveTransform{ A: m.A, B: m.B, C: m.C, D: m.D, TX: m.TX, TY: m.TY }
  }

  private func MulTr(o PrimitiveTransform, i PrimitiveTransform) PrimitiveTransform -> PrimitiveTransform{
    A: o.A * i.A + o.C * i.B, B: o.B * i.A + o.D * i.B,
    C: o.A * i.C + o.C * i.D, D: o.B * i.C + o.D * i.D,
    TX: o.A * i.TX + o.C * i.TY + o.TX, TY: o.B * i.TX + o.D * i.TY + o.TY,
  }

  private func FrameTrs(index int32, out world PrimitiveTransform, out noScroll PrimitiveTransform) {
    var res = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    var (cur, steps, sx, sy) = (index, 0, 0.0F, 0.0F)
    while cur >= 0 {
      if cur >= frame.TransformCount || steps++ >= frame.TransformCount {
        throw InvalidOperationException("Vulkan scene transform chain is invalid")
      }
      let v = frame.Transforms[cur]
      if v.IsScrollPlacement {
        sx += v.TX
        sy += v.TY
      } else {
        res = MulTr(PrimitiveTransform{ A: v.A, B: v.B, C: v.C, D: v.D, TX: v.TX, TY: v.TY }, res)
      }
      cur = v.ParentIndex
    }
    noScroll = res
    world = res
    world.TX -= sx
    world.TY -= sy
  }

  private func FrameTr(index int32, includeScroll bool = false) PrimitiveTransform {
    FrameTrs(index, out var world, out var noScroll)
    return includeScroll ? world : noScroll
  }

  private func PathDeviceScale(trIdx int32) float32 {
    let m = FrameTr(trIdx)
    let (f, s, dot) = (m.A * m.A + m.B * m.B, m.C * m.C + m.D * m.D, m.A * m.C + m.B * m.D)
    return MathF.Sqrt(0.5F * (f + s + MathF.Sqrt((f - s) * (f - s) + 4.0F * dot * dot))) *
      (textScene?.PixelScale ?? 1.0F)
  }

  private func XformB(b ConservativeBounds, t PrimitiveTransform) ConservativeBounds {
    if b.IsEmpty { return b }
    if t.B == 0.0F && t.C == 0.0F && t.A == 1.0F && t.D == 1.0F {
      return SceneSubRect(b.X + t.TX, b.Y + t.TY, b.Width, b.Height)
    }
    let ax0 = t.A * b.X
    let ax1 = t.A * b.Right
    let cy0 = t.C * b.Y
    let cy1 = t.C * b.Bottom
    let bx0 = t.B * b.X
    let bx1 = t.B * b.Right
    let dy0 = t.D * b.Y
    let dy1 = t.D * b.Bottom
    let l = MathF.Min(ax0, ax1) + MathF.Min(cy0, cy1) + t.TX
    let top = MathF.Min(bx0, bx1) + MathF.Min(dy0, dy1) + t.TY
    return SceneSubRect(l, top, MathF.Max(ax0, ax1) + MathF.Max(cy0, cy1) + t.TX - l,
      MathF.Max(bx0, bx1) + MathF.Max(dy0, dy1) + t.TY - top)
  }

  private func IsDisjoint(b ConservativeBounds, clip ConservativeBounds) bool ->
    b.IsEmpty || clip.IsEmpty || b.Right <= clip.X || b.X >= clip.Right
      || b.Bottom <= clip.Y || b.Y >= clip.Bottom

  private func ClipB(a ConservativeBounds, b ConservativeBounds) ConservativeBounds ->
    SceneSubClipBounds(a, b)

  private func OvClip(n Node, b ConservativeBounds, parentClipDepth int32) SceneSubOvClip {
    let roundImage = n.Kind == NodeKind.Image && HasRadius(n, b)
    let cx = n.OverflowX != Overflow.Visible || roundImage
    let cy = n.OverflowY != Overflow.Visible || roundImage
    let both = cx && cy
    let ex = parentClipDepth >= MaxRectClipDepth
    return SceneSubOvClip(cx, cy, both, both && HasRadius(n, b), ex, both && !ex)
  }

  private func TextEditorContentBounds(n Node) ConservativeBounds -> SceneSubRect(
    TextEditorLayouts.TextLeft(n), BoxGeometry.ContentTop(n),
    MathF.Max(0.0F, BoxGeometry.ViewportWidth(n) - TextEditorLayouts.GutterWidth(n)),
    BoxGeometry.ViewportHeight(n))

  private func StrictTextViewportCulled(
    n Node, b ConservativeBounds, clip ConservativeBounds,
    parentTr int32, axisAligned bool, parentIso bool) bool {
    if !ClipB(b, clip).IsEmpty || parentTr != -1 || !axisAligned || parentIso
      || n.Kind != NodeKind.Text || n.Children.Count != 0
      || n.HasTextShadowState || n.HasTextStrokeState || n.TextDecoration != TextDecoration.None
      || n.BackgroundColor.A > 0.0F || n.HasClipPath || n.HasTransformState || n.HasVisualTransform
      || !HasNoBoxDecoration(n, b) || n.BorderTopColor.A > 0.0F || n.BorderRightColor.A > 0.0F
      || n.BorderBottomColor.A > 0.0F || n.BorderLeftColor.A > 0.0F
      || PassiveTextPresentations.Read(n) != nil
      || (n.Selectable && n.Anchor != n.Caret) || n.ScrollX != 0.0F || n.ScrollY != 0.0F
      || !((n.OverflowX == Overflow.Visible && n.OverflowY == Overflow.Visible)
        || (n.OverflowX == Overflow.Hidden && n.OverflowY == Overflow.Hidden && !HasRadius(n, b))) {
      return false
    }
    let (fs, lh) = (TextLayouts.fontSize(n), TextLayouts.resolvedLineHeight(n))
    let (cw, ch) = (BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
    guard let ts = textScene else { return false }
    return Single.IsFinite(fs) && fs > 0.0F && Single.IsFinite(lh) && lh > 0.0F
      && Single.IsFinite(cw) && cw >= 0.0F && Single.IsFinite(ch) && ch >= 0.0F
      && ts.TryGetCachedTextPaintBounds(n, b, out var pb) && ClipB(pb, clip).IsEmpty
  }

  private func EmittedPathClipBounds(chainIdx int32) ConservativeBounds {
    if chainIdx < 0 || chainIdx >= frame.ClipChainCount { return ConservativeBounds{} }
    let maskIdx = frame.ClipChains[chainIdx].MaskIndex
    if maskIdx < 0 || maskIdx >= frame.ClipMaskCount { return ConservativeBounds{} }
    let m = frame.ClipMasks[maskIdx]
    let tr = FrameTr(m.TransformIndex, true)
    let outer = XformB(m.Bounds, tr)
    let clipped = ClipB(outer, XformB(m.PathBounds, tr))
    return clipped.IsEmpty ? outer : clipped.Inflate(1.0F)
  }

  private func ClipAxes(
    b ConservativeBounds, clip ConservativeBounds, cx bool, cy bool) ConservativeBounds {
    if cx && cy { return ClipB(b, clip) }
    let l = cx ? MathF.Max(b.X, clip.X) : b.X
    let t = cy ? MathF.Max(b.Y, clip.Y) : b.Y
    let r = cx ? MathF.Min(b.Right, clip.Right) : b.Right
    let bot = cy ? MathF.Min(b.Bottom, clip.Bottom) : b.Bottom
    return r <= l || bot <= t ? ConservativeBounds{} : SceneSubRect(l, t, r - l, bot - t)
  }

  private func LayerSubtreeBounds(
    n Node, parentTr PrimitiveTransform, clip ConservativeBounds) VulkanSceneLayerCoverage {
    if n.Retired || n.Display == Display.None || n.Visibility == Visibility.Hidden
      || EffectiveOpacity(1.0F, n.Opacity) <= 0.0F { return VulkanSceneLayerCoverage{} }
    let tr = MulTr(parentTr, CompilerTransform(n))
    let nb = NodeBounds(n)
    var paint = XformB(ExpandedChunkBounds(n, nb, CanShadow(n)), tr)
    var res = ClipB(paint, clip)
    let cx = n.Kind == NodeKind.Editor || n.OverflowX != Overflow.Visible
    let cy = n.Kind == NodeKind.Editor || n.OverflowY != Overflow.Visible
    let ovB = cx || cy ? XformB(PadB(n, nb), tr) : ConservativeBounds{}
    let children = Stacking.Children(n)
    for i in 0 ... children.Count {
      if children[i].IsPortal { continue }
      let child = LayerSubtreeBounds(children[i], tr, clip)
      res = SceneSubUnionBounds(res, child.Bounds)
      var cp = child.PaintBounds
      if !cp.IsEmpty && ((cx && cy) || ((cx || cy) && tr.B == 0.0F && tr.C == 0.0F)) {
        cp = ClipAxes(cp, ovB, cx, cy)
      }
      paint = SceneSubUnionBounds(paint, cp)
    }
    return VulkanSceneLayerCoverage{ Bounds: res, PaintBounds: paint }
  }

  private func MakeLayerRecord(
    ownerId uint64, cov VulkanSceneLayerCoverage, op float32, blend BlendMode, effect Shader?) LayerRecord {
    let lb = cov.Bounds.IsEmpty ? SceneSubRect(0.0F, 0.0F, 1.0F, 1.0F) : cov.Bounds
    var (cap, progId, effVer, effIdx, flags) = (lb, 0uL, 0uL, -1, 0u)
    if let shader = effect {
      shader.CopySnapshot(out var snap)
      progId = snap.ProgramId
      effVer = snap.Version
      effIdx = frame.AddShaderEffect(snap)
      if snap.SamplesBackdrop {
        flags = uint32(LayerRecordFlags.SamplesBackdrop)
        if snap.BackdropOutset > 0.0F { cap = lb.Inflate(snap.BackdropOutset) }
      }
    }
    let pb = cov.PaintBounds.IsEmpty ? lb : cov.PaintBounds
    let (ox, oy, ew, eh) = SceneSubPixelExtent(cap.X, cap.Y, cap.Right, cap.Bottom)
    if effIdx >= 0 { frame.BoundLayerCoverage(Math.Max(lastResult.VisibleNodeCount, cs.Visible)) }
    let refIdx = effIdx < 0 ? -1 : frame.AddLayerCoverage(VulkanSceneLayerCoverage{
      Bounds: lb, PaintBounds: pb, CaptureOriginX: ox, CaptureOriginY: oy,
    })
    return LayerRecord{
      Bounds: effIdx < 0 ? pb : lb, ReferenceIndex: refIdx, Opacity: op, BlendMode: uint32(int32(blend)),
      OffscreenTargetId: ResourceId{ Kind: SceneResourceKind.OffscreenTarget, LogicalId: ownerId, Version: 1uL },
      EffectProgramId: progId, EffectVersion: effVer, EffectIndex: effIdx, Flags: flags,
      TransformIndex: frame.ActiveTransformIndex, OriginX: ox, OriginY: oy, ExtentWidth: ew, ExtentHeight: eh,
    }
  }

  private func SameSwDraw(l SceneSubSwDraw, r SceneSubSwDraw) bool ->
    l.Key == r.Key && SceneSubExactBounds(l.Bounds, r.Bounds)

  internal func ClearSoftwareScroll() {
    if let s = prevSwScroll { s.Valid = false }
  }

  internal func UpdateSoftwareScroll(allowCopy bool, out copy SoftwareScrollCopy) bool {
    copy = SoftwareScrollCopy{}
    let cur = nextSwScroll ?? SceneSubSwScrollSnap()
    let prev = prevSwScroll
    prevSwScroll = cur
    nextSwScroll = prev
    cur.Valid = ReadSoftwareScroll(cur)
    if !allowCopy || !cur.Valid || prev == nil || !prev.Valid || cur.Owner != prev.Owner
      || !SceneSubExactBounds(cur.Clip, prev.Clip) || cur.Fixed.Count != prev.Fixed.Count { return false }
    for i in 0 ... cur.Fixed.Count {
      if !SameSwDraw(cur.Fixed[i], prev.Fixed[i]) { return false }
    }
    let off = cur.Offset - prev.Offset
    if off == 0 || Math.Abs(off) >= int32(cur.Clip.Height) { return false }
    let (top, bot) = (cur.Clip.Y + Math.Max(cur.Offset, prev.Offset),
      cur.Clip.Bottom + Math.Min(cur.Offset, prev.Offset))
    var (l, r) = (0, 0)
    while true {
      while l < prev.Moving.Count
        && !(prev.Moving[l].Bounds.Bottom + 2.0F > top && prev.Moving[l].Bounds.Y - 2.0F < bot) { l++ }
      while r < cur.Moving.Count
        && !(cur.Moving[r].Bounds.Bottom + 2.0F > top && cur.Moving[r].Bounds.Y - 2.0F < bot) { r++ }
      if l == prev.Moving.Count || r == cur.Moving.Count {
        if l != prev.Moving.Count || r != cur.Moving.Count { return false }
        break
      }
      if !SameSwDraw(prev.Moving[l++], cur.Moving[r++]) { return false }
    }
    copy = SoftwareScrollCopy{
      Region: VulkanDamageRegion{
        X: int32(cur.Clip.X), Y: int32(cur.Clip.Y),
        Width: int32(cur.Clip.Width), Height: int32(cur.Clip.Height),
      },
      Offset: off,
    }
    return true
  }

  private func ReadSoftwareScroll(res SceneSubSwScrollSnap) bool {
    if ex.ScrollFractional || frame.TransformCount != 1
      || frame.LayerCount != 0 || frame.BackdropBlurCount != 0 { return false }
    let sc = frame.Transforms[0]
    if sc.Kind != SceneTransformKind.ScrollPlacement || sc.ParentIndex != -1 || sc.TX != 0.0F
      || sc.TY < 0.0F || sc.TY >= 8388608.0F || sc.TY != sc.ScrollPixelY { return false }
    res.Owner = sc.ScrollOwnerId
    res.Offset = int32(sc.TY)
    res.Fixed.Clear()
    res.Moving.Clear()
    var clip = ConservativeBounds{}
    var stage = 0
    for i in 0 ... frame.DrawRefCount {
      let d = frame.DrawRefs[i]
      if d.ClipChainId != 0 || d.Flags != 0u { return false }
      if d.Kind == SceneDrawKind.Transform { continue }
      if d.Kind == SceneDrawKind.RectClipBegin {
        if stage != 0 { return false }
        let rc = frame.RectClips[d.Index]
        clip = rc.Bounds
        if rc.TransformIndex != -1 || rc.ParentIndex != -1 || clip.IsEmpty || !IntegralB(clip)
          || !SceneSubExactBounds(ClipB(clip, frame.ViewportBounds), clip) { return false }
        for st in res.Fixed {
          let inter = ClipB(st.Bounds, clip)
          if !inter.IsEmpty && !SceneSubExactBounds(inter, clip) { return false }
        }
        stage = 1
        continue
      }
      if d.Kind == SceneDrawKind.RectClipEnd {
        if stage != 1 { return false }
        stage = 2
        continue
      }
      if stage != 1 && d.Kind != SceneDrawKind.SolidBox { return false }
      var ok = false
      var tr = -1
      var b ConservativeBounds
      switch d.Kind {
        case SceneDrawKind.SolidBox {
          let v = frame.SolidBoxes[d.Index]
          ok = true
          tr = v.TransformIndex
          b = v.Bounds
        }
        case SceneDrawKind.RoundedBox {
          let v = frame.RoundedBoxes[d.Index]
          ok = true
          tr = v.TransformIndex
          b = v.Bounds
        }
        case SceneDrawKind.CachedImage {
          let v = frame.CachedImages[d.Index]
          ok = true
          tr = v.TransformIndex
          b = v.Bounds
        }
        case SceneDrawKind.CachedTextSegment {
          let v = frame.CachedTextSegments[d.Index]
          ok = v.Segment?.ClipChainId == 0 && v.Segment?.EffectMode == 0u
          tr = v.TransformIndex
          b = v.Bounds
        }
        case _ { }
      }
      if !ok || (d.Kind != SceneDrawKind.CachedTextSegment && !IntegralB(b)) { return false }
      let draw = SceneSubSwDraw(frame.DrawContentDigest(d), b)
      if stage == 0 && tr == -1 { res.Fixed.Add(draw) }
      else if stage == 1 && tr == 0 { res.Moving.Add(draw) }
      else { return false }
    }
    res.Clip = clip
    return stage == 2
  }

  private func IntegralB(b ConservativeBounds) bool ->
    b.X == MathF.Truncate(b.X) && b.Y == MathF.Truncate(b.Y)
      && b.Width == MathF.Truncate(b.Width) && b.Height == MathF.Truncate(b.Height)

  private func UpdateSoftwareEditorDamage(
    slot int32, n Node, firstChunk int32, endChunk int32,
    staticKey uint64, vis ConservativeBounds, activeClip ConservativeBounds) ConservativeBounds? {
    let st = paintCache.GetOrCreateEditorDamageState(slot)
    let old = st.Prev
    let cur = st.Cur
    cur.Clear()
    let clip = ClipB(activeClip, vis)
    var kh = SceneSubHasher{ V: PathHashOffset }
    kh.U2(n.MountGeneration, staticKey)
    kh.Rect(clip)
    kh.F2(n.PlacedScrollX, n.PlacedScrollY)
    for c in firstChunk ... endChunk {
      let ch = frame.Chunks[c]
      for i in ch.FirstDraw ... ch.FirstDraw + ch.DrawCount {
        let d = frame.DrawRefs[i]
        if d.ClipChainId != 0 {
          st.Stamp = 0uL
          return nil
        }
        if d.Kind == SceneDrawKind.Transform || d.Kind == SceneDrawKind.RectClipBegin
          || d.Kind == SceneDrawKind.RectClipEnd {
          kh.U(frame.DrawContentDigest(d))
          continue
        }
        if d.Kind != SceneDrawKind.SolidBox && d.Kind != SceneDrawKind.CachedTextSegment {
          st.Stamp = 0uL
          return nil
        }
        let (b, tr) = d.Kind == SceneDrawKind.SolidBox
          ? (frame.SolidBoxes[d.Index].Bounds, frame.SolidBoxes[d.Index].TransformIndex)
          : (frame.CachedTextSegments[d.Index].Bounds, frame.CachedTextSegments[d.Index].TransformIndex)
        cur.Add(SceneSubSwDraw(
          frame.DrawContentDigest(d), ClipB(XformB(b, FrameTr(tr, true)).Inflate(2.0F), clip)))
      }
    }
    let valid = st.Stamp != 0uL && st.Stamp + 1uL == compileStamp && st.StateKey == kh.V
    st.StateKey = kh.V
    st.Stamp = compileStamp
    st.Prev = cur
    st.Cur = old
    if !valid { return nil }
    var (start, oldEnd, newEnd) = (0, old.Count, cur.Count)
    while start < old.Count && start < cur.Count && SameSwDraw(old[start], cur[start]) { start++ }
    while oldEnd > start && newEnd > start && SameSwDraw(old[oldEnd - 1], cur[newEnd - 1]) {
      oldEnd--
      newEnd--
    }
    var total = ConservativeBounds{}
    for i in start ... oldEnd { total = SceneSubUnionBounds(total, old[i].Bounds) }
    for i in start ... newEnd { total = SceneSubUnionBounds(total, cur[i].Bounds) }
    return total
  }
}

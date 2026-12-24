package Goo

import System
import System.Collections.Generic

internal partial class VulkanSceneCompiler {
  private const MaxVectorRenderDepth int32 = 1024

  private func NodeBounds(n Node) ConservativeBounds -> SceneSubRect(
    finiteVulkanSceneValue(n.Rect.X) ? n.Rect.X : 0.0F,
    finiteVulkanSceneValue(n.Rect.Y) ? n.Rect.Y : 0.0F,
    finiteVulkanSceneValue(n.Rect.W) && n.Rect.W > 0.0F ? n.Rect.W : 0.0F,
    finiteVulkanSceneValue(n.Rect.H) && n.Rect.H > 0.0F ? n.Rect.H : 0.0F)

  private func EffectiveOpacity(parent float32, value float64) float32 {
    let loc = float32(value)
    return !Single.IsFinite(parent) || !Single.IsFinite(loc) || loc <= 0.0F || parent <= 0.0F
      ? 0.0F : Math.Clamp(parent * MathF.Min(loc, 1.0F), 0.0F, 1.0F)
  }

  private func ToTrRec(m PrimitiveTransform, parent int32) TransformRecord -> TransformRecord{
    A: m.A, B: m.B, C: m.C, D: m.D, TX: m.TX, TY: m.TY, ParentIndex: parent,
  }

  private func AddNodeTransform(n Node, parentIdx int32, out axisAligned bool) int32 {
    if !n.HasVisualTransform {
      axisAligned = true
      return parentIdx
    }
    let m = TransformGeometry.Matrix(n)
    axisAligned = m.B == 0.0F && m.C == 0.0F
    BoundTr()
    return frame.AddTransform(TransformRecord{
      A: m.A, B: m.B, C: m.C, D: m.D, TX: m.TX, TY: m.TY, ParentIndex: parentIdx,
    })
  }

  private func RecordUnsupportedFields(n Node, b ConservativeBounds) {
    if n.HasBackgroundImageState && BackgroundImageLayouts.Source(n) != nil && imageScene == nil {
      RecUnsup(n, SceneSubUField.BackgroundImageSource, SceneSubUPrim.BackgroundImage)
      if n.BackgroundImageFit != ContentFit.Cover {
        RecUnsup(n, SceneSubUField.BackgroundImageFit, SceneSubUPrim.BackgroundImage)
      }
    }
    if n.BlendMode != BlendMode.Normal && (!blendModeSupported
      || int32(n.BlendMode) < 0 || int32(n.BlendMode) > int32(BlendMode.Luminosity)) {
      RecUnsup(n, SceneSubUField.BlendMode, SceneSubUPrim.Blend)
    }
    let overStroke = n.HasTextStrokeState && n.TextStrokeWidth.HasMagnitude
      && n.TextStrokeColor.A > uint8(0) && (n.TextStrokeWidth.Unit != LengthUnit.Px
        || n.TextStrokeWidth.PxValue > VulkanTextScene.MaximumStrokeWidth)
    if overStroke { RecUnsup(n, SceneSubUField.TextStrokeWidth, SceneSubUPrim.TextStroke) }
    if n.Kind != NodeKind.Text && n.Kind != NodeKind.Entry && n.Kind != NodeKind.Editor
      && n.TextDecoration != TextDecoration.None {
      RecUnsup(n, SceneSubUField.TextDecoration, SceneSubUPrim.Text)
    }
    if n.BorderStyle != BorderStyle.Solid && n.BorderStyle != BorderStyle.Dashed
      && n.BorderStyle != BorderStyle.Dotted && HasBorder(n, b) {
      RecUnsup(n, SceneSubUField.BorderStyle, SceneSubUPrim.Border)
    }
    if n.Kind == NodeKind.Image && n.ImageSource != nil && imageScene == nil {
      RecUnsup(n, SceneSubUField.ImageSource, SceneSubUPrim.Image)
      if n.ImageFit != ContentFit.Contain {
        RecUnsup(n, SceneSubUField.ImageFit, SceneSubUPrim.Image)
      }
    } else if !overStroke && ((n.Kind == NodeKind.Text && PassiveTextPresentations.Read(n) != nil)
      || (n.Kind == NodeKind.Editor && n.EditorState != nil)) {
      var (s, k) = (false, false)
      ScanTextRunEffects(n, n.Kind == NodeKind.Editor, true, ref s, ref k)
    }
  }

  private func CheckRunEffects(
    n Node, shadows []?BoxShadow, sw float32, col Color,
    lim bool, ref sh bool, ref st bool) bool {
    if lim {
      if sw <= VulkanTextScene.MaximumStrokeWidth || col.A == uint8(0) { return false }
      RecUnsup(n, SceneSubUField.TextStrokeWidth, SceneSubUPrim.TextStroke)
      return true
    }
    if !sh {
      for i in 0 ... textShadowCount(shadows) {
        if textShadowAt(shadows, i).Color.A == uint8(0) { continue }
        RecUnsup(n, SceneSubUField.TextShadows, SceneSubUPrim.TextShadow)
        sh = true
        break
      }
    }
    if !st && sw > 0.0F && col.A > uint8(0) {
      RecUnsup(n, SceneSubUField.TextStrokeWidth, SceneSubUPrim.TextStroke)
      st = true
    }
    return sh && st
  }

  private func ScanTextRunEffects(n Node, ed bool, lim bool, ref sh bool, ref st bool) {
    if ed {
      let lay = TextEditorLayouts.For(n, BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
      for li in 0 ... lay.Lines.Count {
        for r in lay.Lines[li].Runs {
          let s = r.Style
          if CheckRunEffects(n, s.Shadows, s.StrokeWidth, s.StrokeColor, lim, ref sh, ref st) { return }
        }
      }
      return
    }
    guard let rich = TextLayouts.For(n, BoxGeometry.ContentWidth(n)).Rich else { return }
    for line in rich.Lines {
      for run in line.Runs {
        let s = run.Style
        if CheckRunEffects(n, s.Shadows, s.StrokeWidth, s.StrokeColor, lim, ref sh, ref st) { return }
      }
    }
  }

  private func FinishTextEmit(r VulkanTextScene, n Node, emitted bool, prim SceneSubUPrim) {
    if r.ConsumeColorEffectSkipped() {
      var (sh, st) = (false, false)
      let sw = n.HasTextStrokeState && n.TextStrokeWidth.Unit == LengthUnit.Px
        ? n.TextStrokeWidth.PxValue : 0.0F
      if !CheckRunEffects(n, n.HasTextShadowState ? n.TextShadows : nil, sw, n.TextStrokeColor,
        false, ref sh, ref st) && (n.Kind == NodeKind.Text || n.Kind == NodeKind.Editor) {
        ScanTextRunEffects(n, n.Kind == NodeKind.Editor, false, ref sh, ref st)
      }
    }
    if r.ConsumeColorGlyphFallback() { RecUnsup(n, SceneSubUField.Content, prim) }
    if !emitted && !r.ConsumePublicationPending() {
      MarkUnsupported(n, SceneSubUField.Content, prim, true)
    }
  }

  private func TextClipSupported(n Node, clipDepth int32) bool {
    if clipDepth < MaxRectClipDepth { return true }
    if n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor {
      MarkUnsupported(n, SceneSubUField.None, SceneSubUPrim.RectClipDepth, true)
    }
    return false
  }

  private func BorderWidths(n Node, b ConservativeBounds) (float32, float32, float32, float32) {
    let md = MathF.Min(b.Width, b.Height)
    return (ResLen(n.BorderTopWidth, md), ResLen(n.BorderRightWidth, md),
      ResLen(n.BorderBottomWidth, md), ResLen(n.BorderLeftWidth, md))
  }

  private func HasBorder(n Node, b ConservativeBounds) bool {
    let (t, r, bot, l) = BorderWidths(n, b)
    return t > 0.0F || r > 0.0F || bot > 0.0F || l > 0.0F
  }

  private func PaintNodeBackground(
    n Node, b ConservativeBounds, op float32, tr int32,
    clipOwnsOuter bool = false, paintOuterShadow bool = true) {
    if paintOuterShadow { PaintBoxShadows(n, b, op, tr, false) }
    if let g = n.BackgroundGradient { PaintGradient(n, g, b, op, tr, clipOwnsOuter) }
    else { PaintSolid(n.BackgroundColor, n, b, op, tr, clipOwnsOuter) }
    imageScene?.Emit(frame, b, BackgroundImageLayouts.Binding(n), n.BackgroundImageFit, op, tr)
    if n.Kind != NodeKind.Image { PaintBoxShadows(n, b, op, tr, true) }
  }

  private func PaintNode(
    n Node, ownerId uint64, b ConservativeBounds, op float32, tr int32, axisAligned bool,
    clipDepth int32, shapePaintClip bool, shapeParentChain int32, contentChain int32,
    activeClip ConservativeBounds, shapeGeom ResolvedShapeGeometry, out textComplete bool) {
    textComplete = n.Kind != NodeKind.Text
    if n.HasVectorState {
      PaintVectorAsset(n, ownerId, b, op, tr, contentChain, activeClip)
      return
    }
    if n.Kind == NodeKind.Shape {
      if n.ShapePainterDraw != nil {
        textComplete = PaintPainterShape(n, b, op, tr, shapeParentChain)
        return
      }
      let outline = ShapeGeometry.Stroke(n, shapeGeom)
      PaintShapeBoxShadows(n, b, op, tr, shapeGeom, outline, false)
      PaintShape(n, b, op, tr, shapeGeom, outline, shapePaintClip, shapeParentChain)
      return
    }
    SetClip(contentChain)
    if n.Kind == NodeKind.Image {
      if let img = imageScene {
        if n.HasGpuSurfaceState {
          img.EmitGpuSurface(frame, b, GpuSurfaceLayouts.Binding(n), n.ImageFit, op, tr)
        } else { img.Emit(frame, b, ImageLayouts.Binding(n), n.ImageFit, op, tr) }
      }
    } else if n.Kind == NodeKind.Text {
      if let ts = textScene {
        let fadeId = n.TextTrimming == TextTrimming.Fade
          ? ResolveTextTrimmingFadeClip(n, tr, contentChain) : -1
        if fadeId >= 0 { ex.PathClips++ }
        let em = ts.Emit(frame, n, op, tr, out var comp,
          baseClipChainId: contentChain, fadeClipChainId: fadeId)
        textComplete = em && comp
        FinishTextEmit(ts, n, em, SceneSubUPrim.Text)
      }
    } else if n.Kind == NodeKind.Entry && TextClipSupported(n, clipDepth) {
      if let ts = textScene {
        let em = ts.Emit(frame, n, op, tr, out var comp)
        textComplete = em && comp
        FinishTextEmit(ts, n, em, SceneSubUPrim.TextEntry)
      }
    }
    SetClip(shapeParentChain)
  }

  private func PaintEditorContent(
    n Node, op float32, tr int32, lineNums bool = false, vpTr int32 = -1, vertTr int32 = -1) {
    guard let r = textScene else { return }
    let em = lineNums ? r.EmitEditorLineNumbers(frame, n, op, tr, vpTr) : r.Emit(frame, n, op, tr, vertTr)
    FinishTextEmit(r, n, em, SceneSubUPrim.TextEditor)
  }

  private func TryEmitShapeBand(
    path VectorPath, forStroke bool, b ConservativeBounds, stroke PathStrokeStyle,
    includeCurves bool, fillCol uint32, fillRule uint32, op float32, m PathMapping, tr int32) {
    if path.CommandCount == 0 { return }
    guard let enc = PathBandEncoder.EnsureEncoded(path, forStroke: forStroke) else { return }
    frame.AddAnalyticPathBand(AnalyticPathBandRecord{
      Bounds: b, Encoding: enc, GeometryRevision: enc.GeometryRevision,
      AtlasWordOffset: frame.GetOrAddPath(enc), AtlasWordCount: uint32(enc.WordCount),
      CurveCount: includeCurves ? uint32(enc.CurveCount) : 0u,
      Stroke: stroke, FillColor: fillCol, FillRule: fillRule, Opacity: op,
      ScaleX: m.ScaleX, ScaleY: m.ScaleY, TranslateX: m.TranslateX, TranslateY: m.TranslateY,
      TransformIndex: tr,
    })
  }

  private func PaintShape(
    n Node, b ConservativeBounds, op float32, tr int32,
    geom ResolvedShapeGeometry, outline VectorPath, shapePaintClip bool, parentChain int32) {
    let hasBgImg = n.HasBackgroundImageState && BackgroundImageLayouts.Source(n) != nil
    let fillCol = n.EffectiveShapeFillColor()
    let fillGrad = n.ShapeFillGradient
    let fillVis = fillCol.A > uint8(0) || fillGrad != nil || hasBgImg
    if b.IsEmpty || op <= 0.0F || (!fillVis && !geom.StrokeVisible)
      || n.ShapePath.CommandCount == 0 || !geom.Mapping.Valid || geom.Path.CommandCount == 0 { return }
    let strokeBands = geom.StrokeVisible && n.ShapeVectorEffect == VectorEffect.NonScalingStroke
    if shapePaintClip {
      if let grad = fillGrad {
        let mIdx = frame.ClipChains[frame.ActiveClipChainId].MaskIndex
        PaintGradient(n, grad, b, op, tr, paintBounds: mIdx >= 0 ? frame.ClipMasks[mIdx].Bounds : b)
      } else { PaintSolid(fillCol, n, b, op, tr) }
      imageScene?.Emit(frame, b, BackgroundImageLayouts.Binding(n), n.BackgroundImageFit, op, tr)
      SetClip(parentChain)
    } else if fillVis && fillGrad == nil && !hasBgImg {
      TryEmitShapeBand(geom.Path, strokeBands, b, PathStrokeStyle{}, false,
        fillCol.ToPackedRgba(), uint32(n.ShapeFillRule), op, geom.Mapping, tr)
    }
    let filled = fillVis && PathGeometry.For(geom.Path).HasFillContour
    if filled { PaintShapeBoxShadows(n, b, op, tr, geom, outline, true) }
    if geom.StrokeVisible {
      let src = strokeBands ? geom.Path : outline
      TryEmitShapeBand(src, strokeBands, b.Inflate(geom.StrokeExtent), ShapeGeometry.StrokeStyle(n), true,
        n.EffectiveShapeStrokeColor().ToPackedRgba(), 0u, op, geom.Mapping, tr)
    }
    if !filled { PaintShapeBoxShadows(n, b, op, tr, geom, outline, true) }
  }

  private func ValidShadowGeometry(s BoxShadow) bool ->
    Single.IsFinite(float32(s.OffsetX)) && Single.IsFinite(float32(s.OffsetY))
      && Single.IsFinite(float32(s.Blur)) && Single.IsFinite(float32(s.Spread)) && s.Blur >= 0.0

  private func EmitShadow(
    b ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32,
    s BoxShadow, op float32, maskIdx int32, inset bool, tr int32) {
    frame.AddShadow(ShadowRecord{
      Bounds: b, RadiusTopLeft: r0, RadiusTopRight: r1, RadiusBottomRight: r2, RadiusBottomLeft: r3,
      OffsetX: float32(s.OffsetX), OffsetY: float32(s.OffsetY), Spread: float32(s.Spread),
      Blur: float32(s.Blur), Color: EffCol(s.Color, op), MaskIndex: maskIdx,
      Inset: inset, TransformIndex: tr,
    })
  }

  private func PaintBoxShadows(n Node, b ConservativeBounds, op float32, tr int32, insetOnly bool) {
    var i = boxShadowCount(n.BoxShadows) - 1
    let sup = CanShadow(n)
    while i >= 0 {
      let s = boxShadowAt(n.BoxShadows, i--)
      if s.Inset != insetOnly { continue }
      let sb = insetOnly ? PadB(n, b) : b
      if !sup || !ValidShadowGeometry(s) { RecUnsup(n, SceneSubUField.BoxShadows, SceneSubUPrim.BoxShadow) }
      else if s.Color.A > uint8(0) && !sb.IsEmpty {
        let (r0, r1, r2, r3) = insetOnly ? PadRadii(n, b, sb) : Radii(n, b)
        EmitShadow(sb, r0, r1, r2, r3, s, op, -1, insetOnly, tr)
      }
    }
  }

  private func PaintShapeBoxShadows(
    n Node, b ConservativeBounds, op float32, tr int32,
    geom ResolvedShapeGeometry, outline VectorPath, insetOnly bool) {
    var i = boxShadowCount(n.BoxShadows) - 1
    if i < 0 || b.IsEmpty || op <= 0.0F || n.ShapePath.CommandCount == 0 { return }
    while i >= 0 && boxShadowAt(n.BoxShadows, i).Inset != insetOnly { i-- }
    let m = geom.Mapping
    let sp = geom.Path
    if i < 0 || !m.Valid || m.ScaleX == 0.0F || m.ScaleY == 0.0F || sp.CommandCount == 0 { return }
    let fillVis = (n.EffectiveShapeFillColor().A > uint8(0) || n.ShapeFillGradient != nil
      || n.HasBackgroundImageState) && PathGeometry.For(sp).HasFillContour
    let baseB = ShapePaintedBounds(b, geom)
    let strokeBands = geom.StrokeVisible && n.ShapeVectorEffect == VectorEffect.NonScalingStroke
    let fillEnc = fillVis ? PathBandEncoder.EnsureEncoded(sp, forStroke: strokeBands) : nil
    let strokeSrc = strokeBands ? sp : outline
    // Like a border, the stroke covers a filled shape's inset shadow, which starts at the stroke's inner edge.
    let underStroke = insetOnly && fillEnc != nil && geom.StrokeVisible
    let strokeEnc = geom.StrokeVisible && !underStroke && strokeSrc.CommandCount != 0
      ? PathBandEncoder.EnsureEncoded(strokeSrc, forStroke: strokeBands) : nil
    while i >= 0 {
      let idx = i
      var s = boxShadowAt(n.BoxShadows, i--)
      if s.Inset != insetOnly { continue }
      if !ValidShadowGeometry(s) {
        RecUnsup(n, SceneSubUField.BoxShadows, SceneSubUPrim.BoxShadow)
        continue
      }
      if underStroke {
        s = BoxShadow(s.OffsetX, s.OffsetY, s.Blur, s.Color, s.Spread + float64(geom.StrokeWidth) * 0.5, true)
      }
      let blur = float32(s.Blur)
      let maskB = baseB.Inflate((blur > 0.0F ? blur * 2.0F + 2.0F : 1.0F) + MathF.Abs(float32(s.Spread)))
      if s.Color.A <= uint8(0) || maskB.IsEmpty { continue }
      for pass in 0 ... 2 {
        let stroke = pass == 1
        guard let enc = stroke ? strokeEnc : fillEnc else { continue }
        let fr = stroke ? FillRule.NonZero : n.ShapeFillRule
        var h = SceneSubHasher{ V: ClipContentKey(n, sp, n.ShapeFit, uint32(fr), maskB, tr) }
        h.U4(enc.EncodingId, enc.GeometryRevision, uint64(idx + 1), stroke ? 3uL : 5uL)
        h.U(insetOnly ? 7uL : 11uL)
        h.F4(float32(s.OffsetX), float32(s.OffsetY), float32(s.Spread), blur)
        let maskIdx = frame.AddClipMask(MakePathMask(enc, maskB, maskB, m, ContentFit.Fill,
          uint32(fr), tr, h.V, stroke ? ShapeGeometry.StrokeStyle(n) : PathStrokeStyle{},
          uint32(enc.CurveCount)))
        if maskIdx >= 0 { EmitShadow(baseB, 0.0F, 0.0F, 0.0F, 0.0F, s, op, maskIdx, insetOnly, tr) }
      }
    }
  }

  private func ShapePaintedBounds(b ConservativeBounds, shape ResolvedShapeGeometry) ConservativeBounds ->
    !shape.Mapping.Valid || shape.Path.CommandCount == 0 ? b
      : unionVulkanSceneBounds(b,
        MappedPathBounds(GeomBounds(PathGeometry.For(shape.Path)), shape.Mapping)
          .Inflate(shape.StrokeExtent + 1.0F))

  private func PadB(n Node, b ConservativeBounds) ConservativeBounds {
    let (l, t) = (BoxGeometry.BorderWidth(n, PhysicalEdge.Left), BoxGeometry.BorderWidth(n, PhysicalEdge.Top))
    let w = b.Width - l - BoxGeometry.BorderWidth(n, PhysicalEdge.Right)
    let h = b.Height - t - BoxGeometry.BorderWidth(n, PhysicalEdge.Bottom)
    return w <= 0.0F || h <= 0.0F ? ConservativeBounds{} : SceneSubRect(b.X + l, b.Y + t, w, h)
  }

  private func ScrollbarViewportBounds(n Node, pad ConservativeBounds) ConservativeBounds {
    let (v, h) = (verticalScrollbarGutter(n), horizontalScrollbarGutter(n))
    if v <= 0.0F && h <= 0.0F { return ConservativeBounds{} }
    return SceneSubRect(pad.X, pad.Y,
      MathF.Max(0.0F, v > 0.0F
        ? BoxGeometry.ContentLeft(n) - BoxGeometry.PaddingEdgeLeft(n) + scrollViewportWidth(n) : pad.Width),
      MathF.Max(0.0F, h > 0.0F
        ? BoxGeometry.ContentTop(n) - BoxGeometry.PaddingEdgeTop(n) + scrollViewportHeight(n) : pad.Height))
  }

  private func PaddingEdgeRadius(
    n Node, v Length, fb Length, b ConservativeBounds, ins ConservativeBounds, l bool, t bool) float32 ->
    Math.Clamp(Radius(v, fb, b) - MathF.Max(
      BoxGeometry.BorderWidth(n, l ? PhysicalEdge.Left : PhysicalEdge.Right),
      BoxGeometry.BorderWidth(n, t ? PhysicalEdge.Top : PhysicalEdge.Bottom)),
      0.0F, MathF.Min(ins.Width, ins.Height) * 0.5F)

  private func PaintOutline(n Node, b ConservativeBounds, op float32, tr int32, inset bool = false) {
    var ring = inset ? b : OutlineBounds(n, b)
    if ring.IsEmpty || op <= 0.0F { return }
    var (c0, c1, c2, c3) = (0.0F, 0.0F, 0.0F, 0.0F)
    var (fitX, fitY, cur) = (true, true, n)
    while (fitX || fitY) && !cur.IsPortal && !cur.HasVisualTransform {
      guard let anc = cur.Parent else { break }
      cur = anc
      fitX = fitX && maxScrollX(anc) <= 0.0F && anc.ScrollX == 0.0F
      fitY = fitY && maxScrollY(anc) <= 0.0F && anc.ScrollY == 0.0F
      let cx = fitX && anc.OverflowX != Overflow.Visible
      let cy = fitY && anc.OverflowY != Overflow.Visible
      let ancB = NodeBounds(anc)
      let clip = PadB(anc, ancB)
      if (!cx && !cy) || clip.IsEmpty { continue }
      let over = MathF.Max(cx ? MathF.Max(clip.X - ring.X, ring.Right - clip.Right) : 0.0F,
        cy ? MathF.Max(clip.Y - ring.Y, ring.Bottom - clip.Bottom) : 0.0F)
      let outset = MathF.Min(MathF.Min(b.X - ring.X, b.Y - ring.Y),
        MathF.Min(ring.Right - b.Right, ring.Bottom - b.Bottom))
      if over > 0.0F && outset > 0.0F {
        PaintOutline(n, b, op, tr, true)
        return
      }
      ring = ClipAxes(ring, clip, cx, cy)
      if ring.IsEmpty { return }
      if cx && cy {
        let (a0, a1, a2, a3) = PadRadii(anc, ancB, clip)
        let (o0, o1, o2, o3) = OutlineCornerRadii(n, b, ring)
        c0 = MathF.Max(c0, ClipCornerRadius(a0, ring.X - clip.X, ring.Y - clip.Y, o0))
        c1 = MathF.Max(c1, ClipCornerRadius(a1, clip.Right - ring.Right, ring.Y - clip.Y, o1))
        c2 = MathF.Max(c2, ClipCornerRadius(a2, clip.Right - ring.Right, clip.Bottom - ring.Bottom, o2))
        c3 = MathF.Max(c3, ClipCornerRadius(a3, ring.X - clip.X, clip.Bottom - ring.Bottom, o3))
      }
    }
    if !inset && (c0 > 0.0F || c1 > 0.0F || c2 > 0.0F || c3 > 0.0F)
      && (ring.X < b.X || ring.Y < b.Y || ring.Right > b.Right || ring.Bottom > b.Bottom) {
      PaintOutline(n, b, op, tr, true)
      return
    }
    let (r0, r1, r2, r3) = OutlineCornerRadii(n, b, ring)
    EmitUniformBorder(ring, SnapDensity(n, n.OutlineWidth.PxValue, true),
      MathF.Max(c0, r0), MathF.Max(c1, r1), MathF.Max(c2, r2), MathF.Max(c3, r3),
      EffCol(n.OutlineColor, op), tr)
  }

  private func OutlineCornerRadii(
    n Node, b ConservativeBounds, ring ConservativeBounds) (float32, float32, float32, float32) -> (
    OutlineRadius(n.BorderTopLeftRadius, n.BorderRadius, b, MathF.Min(b.X - ring.X, b.Y - ring.Y)),
    OutlineRadius(n.BorderTopRightRadius, n.BorderRadius, b, MathF.Min(ring.Right - b.Right, b.Y - ring.Y)),
    OutlineRadius(n.BorderBottomRightRadius, n.BorderRadius, b,
      MathF.Min(ring.Right - b.Right, ring.Bottom - b.Bottom)),
    OutlineRadius(n.BorderBottomLeftRadius, n.BorderRadius, b,
      MathF.Min(b.X - ring.X, ring.Bottom - b.Bottom))
  )

  private func ClipCornerRadius(r float32, x float32, y float32, own float32) float32 {
    let rem = r - own
    let cx = rem - x
    let cy = rem - y
    return cx > 0.0F && cy > 0.0F && cx * cx + cy * cy > rem * rem ? r - MathF.Min(x, y) : 0.0F
  }

  private func OutlineBounds(n Node, b ConservativeBounds) ConservativeBounds {
    if n.Kind == NodeKind.Shape || !n.HasOutlineState || b.IsEmpty || n.OutlineColor.A <= 0.0F {
      return ConservativeBounds{}
    }
    let w = SnapDensity(n, n.OutlineWidth.PxValue, true)
    let off = SnapDensity(n, n.OutlineOffset.PxValue, false)
    if !Single.IsFinite(w) || !Single.IsFinite(off) || w <= 0.0F || !Single.IsFinite(off + w) {
      return ConservativeBounds{}
    }
    let res = b.Inflate(off + w)
    return Single.IsFinite(res.X) && Single.IsFinite(res.Y) && Single.IsFinite(res.Width)
      && Single.IsFinite(res.Height) && !res.IsEmpty ? res : ConservativeBounds{}
  }

  private func SnapDensity(n Node, v float32, minOne bool) float32 {
    if !Single.IsFinite(v) || (minOne ? v <= 0.0F : v == 0.0F) { return v }
    let d = TransformGeometry.PixelDensity(n)
    let s = MathF.Round(v * d, MidpointRounding.AwayFromZero)
    return (minOne ? MathF.Max(1.0F, s) : s) / d
  }

  private func OutlineRadius(v Length, fb Length, b ConservativeBounds, amount float32) float32 {
    let r = Radius(v, fb, b)
    return r > 0.0F && r + amount > 0.0F && Single.IsFinite(r + amount) ? r + amount : 0.0F
  }

  private func ExpandedChunkBounds(n Node, b ConservativeBounds, eligible bool) ConservativeBounds {
    if b.IsEmpty { return b }
    var res = n.Kind != NodeKind.Shape && HasRadius(n, b)
      && (n.BackgroundColor.A > 0.0F || n.BackgroundGradient != nil || HasBorder(n, b))
      ? b.Inflate(1.0F) : b
    if n.Kind == NodeKind.Shape {
      res = ShapePaintedBounds(res, ShapeGeometry.Resolve(n, Rect{ X: b.X, Y: b.Y, W: b.Width, H: b.Height }))
    } else if n.SvgAlphabeticBaseline {
      let asc = n.FontSize.Unit == LengthUnit.Px && Single.IsFinite(n.FontSize.Value)
        ? MathF.Max(0.0F, n.FontSize.Value) * 1.25F : 20.0F
      res = unionVulkanSceneBounds(res, SceneSubRect(b.X, b.Y - asc, b.Width, b.Height + asc))
    }
    res = SceneSubUnionBounds(res, OutlineBounds(n, b))
    if eligible {
      let src = n.Kind == NodeKind.Shape ? res : b
      for i in 0 ... boxShadowCount(n.BoxShadows) {
        let s = boxShadowAt(n.BoxShadows, i)
        if s.Inset || s.Color.A == uint8(0) || !ValidShadowGeometry(s) { continue }
        let blur = float32(s.Blur)
        let ext = (blur > 0.0F ? blur * 2.0F + 2.0F : 0.0F) + MathF.Max(float32(s.Spread), 0.0F)
        res = unionVulkanSceneBounds(res, SceneSubRect(
          src.X + float32(s.OffsetX) - ext, src.Y + float32(s.OffsetY) - ext,
          src.Width + ext * 2.0F, src.Height + ext * 2.0F))
      }
    }
    if n.Kind == NodeKind.Text || n.Kind == NodeKind.Entry || n.Kind == NodeKind.Editor {
      let pad = TextEffectChunkPad(n)
      if pad > 0.0F { res = res.Inflate(pad) }
    }
    return res
  }

  private func TextEffectChunkPad(n Node) float32 {
    var res = textPaintPad(n.TextStrokeWidth.PxValue, n.TextShadows)
    if n.Kind == NodeKind.Editor {
      let lay = TextEditorLayouts.For(n, BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
      for li in 0 ... lay.Lines.Count {
        let line = lay.Lines[li]
        if let bs = line.Paragraph.BaseStyle {
          res = MathF.Max(res, textPaintPad(bs.StrokeWidth, bs.Shadows))
        }
        for run in line.Runs {
          res = MathF.Max(res, textPaintPad(run.Style.StrokeWidth, run.Style.Shadows))
        }
      }
    } else if n.Kind == NodeKind.Text && PassiveTextPresentations.Read(n) != nil {
      if let rich = TextLayouts.For(n, BoxGeometry.ContentWidth(n)).Rich {
        for line in rich.Lines { res = MathF.Max(res, line.PaintPad) }
      }
    }
    return res
  }

  private func CanShadow(n Node) bool -> uint32(int32(n.Kind)) <= 6u

  private func Radii(n Node, b ConservativeBounds) (float32, float32, float32, float32) -> (
    Radius(n.BorderTopLeftRadius, n.BorderRadius, b),
    Radius(n.BorderTopRightRadius, n.BorderRadius, b),
    Radius(n.BorderBottomRightRadius, n.BorderRadius, b),
    Radius(n.BorderBottomLeftRadius, n.BorderRadius, b)
  )

  private func EmitBox(
    b ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32,
    c Color, op float32, tr int32, obw float32 = 0.0F) bool {
    if b.IsEmpty || c.A == uint8(0) || op <= 0.0F { return false }
    if r0 > 0.0F || r1 > 0.0F || r2 > 0.0F || r3 > 0.0F {
      frame.AddRoundedBox(RoundedBoxRecord{
        Bounds: b, RadiusTopLeft: r0, RadiusTopRight: r1, RadiusBottomRight: r2, RadiusBottomLeft: r3,
        OpaqueBorderWidth: obw, OpaqueBorderHeight: obw, Color: c.ToPackedRgba(), Opacity: op,
        TransformIndex: tr,
      })
    } else {
      frame.AddSolidBox(SolidBoxRecord{
        Bounds: b, Color: c.ToPackedRgba(), Opacity: op, TransformIndex: tr,
      })
    }
    return true
  }

  private func PaintSolid(
    c Color, n Node, b ConservativeBounds, op float32, tr int32, clipOwnsOuter bool = false) {
    if c.A == uint8(0) || op <= 0.0F || b.IsEmpty { return }
    let (r0, r1, r2, r3) = clipOwnsOuter ? (0.0F, 0.0F, 0.0F, 0.0F) : Radii(n, b)
    let obw = r0 > 0.0F || r1 > 0.0F || r2 > 0.0F || r3 > 0.0F ? OpaqueRoundedBorderComp(n, b, op) : 0.0F
    let _ = EmitBox(b, r0, r1, r2, r3, c, op, tr, obw)
  }

  private func OpaqueRoundedBorderComp(n Node, b ConservativeBounds, op float32) float32 {
    if (n.Kind != NodeKind.Container && n.Kind != NodeKind.Button) || b.IsEmpty || op != 1.0F
      || n.Opacity != 1.0 || n.BackgroundColor.A != uint8(255) || n.BackgroundGradient != nil
      || n.HasBackgroundImageState || boxShadowCount(n.BoxShadows) != 0
      || n.BorderStyle != BorderStyle.Solid { return 0.0F }
    let (top, right, bot, left) = BorderWidths(n, b)
    let (r0, r1, r2, r3) = Radii(n, b)
    let col = n.BorderTopColor.ToPackedRgba()
    return top > 0.0F && right == top && bot == top && left == top
      && r0 >= top && r1 == r0 && r2 == r0 && r3 == r0
      && n.BorderTopColor.A == uint8(255) && n.BorderRightColor.ToPackedRgba() == col
      && n.BorderBottomColor.ToPackedRgba() == col && n.BorderLeftColor.ToPackedRgba() == col ? top : 0.0F
  }

  private func PaintBorder(
    n Node, b ConservativeBounds, op float32, tr int32, clipOwnsOuter bool = false) {
    let (t, r, bot, l) = BorderWidths(n, b)
    if t <= 0.0F && r <= 0.0F && bot <= 0.0F && l <= 0.0F { return }
    if n.BorderStyle != BorderStyle.Solid && n.BorderStyle != BorderStyle.Dashed
      && n.BorderStyle != BorderStyle.Dotted {
      ex.UnsupPrims++
      return
    }
    let (r0, r1, r2, r3) = Radii(n, b)
    frame.AddPerEdgeBorder(PerEdgeBorderRecord{
      Bounds: b, TopWidth: t, RightWidth: r, BottomWidth: bot, LeftWidth: l,
      RadiusTopLeft: r0, RadiusTopRight: r1, RadiusBottomRight: r2, RadiusBottomLeft: r3,
      TopColor: EffCol(n.BorderTopColor, op), RightColor: EffCol(n.BorderRightColor, op),
      BottomColor: EffCol(n.BorderBottomColor, op), LeftColor: EffCol(n.BorderLeftColor, op),
      Style: uint32(int32(n.BorderStyle)), ClipOwnsOuterCoverage: clipOwnsOuter, TransformIndex: tr,
    })
  }

  private func PaintGradient(
    n Node, gradient Gradient, b ConservativeBounds, op float32, tr int32,
    clipOwnsOuter bool = false, paintBounds ConservativeBounds = default(ConservativeBounds),
    currentColorOverride Color? = nil,
    explicitRadii bool = false, er0 float32 = 0.0F, er1 float32 = 0.0F, er2 float32 = 0.0F, er3 float32 = 0.0F) {
    if b.IsEmpty { return }
    let prim = GradientPrim(gradient)
    let stops = gradient.Stops
    if prim == SceneSubUPrim.Gradient || stops.Count < 2 {
      MarkUnsupported(n, SceneSubUField.BackgroundGradient, prim)
      return
    }
    let start = frame.GradientStopCount
    let ccStops = (gradient as VectorGradientBase)?.CurrentColorStops
    let cc = currentColorOverride ?? n.Color
    for i in 0 ... stops.Count {
      let st = stops[i]
      let col = ccStops != nil && ccStops[i]
        ? Color.FromNormalized(cc.R01, cc.G01, cc.B01, cc.A01 * st.Color.A01) : st.Color
      frame.AddGradientStop(GradientStopRecord{ Offset: float32(st.Offset), Color: col.ToPackedRgba() })
    }
    let cov = paintBounds.IsEmpty ? b : paintBounds
    let (r0, r1, r2, r3) = if explicitRadii { (er0, er1, er2, er3) }
      else if clipOwnsOuter { (0.0F, 0.0F, 0.0F, 0.0F) }
      else { Radii(n, b) }
    if prim == SceneSubUPrim.LinearGradient {
      let (sx, sy, ex, ey) = if let c = gradient as VectorLinearGradient? {
        (b.X + b.Width * float32(c.X0), b.Y + b.Height * float32(c.Y0),
         b.X + b.Width * float32(c.X1), b.Y + b.Height * float32(c.Y1))
      } else {
        let rad = float32(cast[LinearGradient](gradient).Angle % 360.0) * MathF.PI / 180.0F
        let (dx, dy) = (MathF.Sin(rad), -MathF.Cos(rad))
        let half = 0.5F * (MathF.Abs(dx) * b.Width + MathF.Abs(dy) * b.Height)
        let (cx, cy) = (b.X + b.Width * 0.5F, b.Y + b.Height * 0.5F)
        (cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half)
      }
      frame.AddLinearGradient(LinearGradientRecord{
        Bounds: cov, RadiusTopLeft: r0, RadiusTopRight: r1, RadiusBottomRight: r2, RadiusBottomLeft: r3,
        StartX: sx, StartY: sy, EndX: ex, EndY: ey,
        StopStart: start, StopCount: stops.Count, Opacity: op, TransformIndex: tr,
      })
    } else {
      let (cx, cy, rx, ry) = if let c = gradient as VectorRadialGradient? {
        (b.X + b.Width * float32(c.CenterX), b.Y + b.Height * float32(c.CenterY),
         b.Width * float32(c.RadiusX), b.Height * float32(c.RadiusY))
      } else {
        let rad = cast[RadialGradient](gradient)
        (b.X + b.Width * float32(rad.CenterX), b.Y + b.Height * float32(rad.CenterY),
         b.Width * float32(rad.Radius), b.Height * float32(rad.Radius))
      }
      frame.AddRadialGradient(RadialGradientRecord{
        Bounds: cov, RadiusTopLeft: r0, RadiusTopRight: r1, RadiusBottomRight: r2, RadiusBottomLeft: r3,
        CenterX: cx, CenterY: cy, RadiusX: rx, RadiusY: ry,
        StopStart: start, StopCount: stops.Count, Opacity: op, TransformIndex: tr,
      })
    }
  }

  private func HasRadius(n Node, b ConservativeBounds) bool {
    let (r0, r1, r2, r3) = Radii(n, b)
    return r0 > 0.0F || r1 > 0.0F || r2 > 0.0F || r3 > 0.0F
  }

  private func Radius(v Length, fb Length, b ConservativeBounds) float32 ->
    BoxGeometry.Radius(v, fb, b.Width, b.Height)

  private func ResLen(v Length, basis float32) float32 {
    if !v.HasMagnitude || !Single.IsFinite(v.Value) { return 0.0F }
    let res = v.Unit == LengthUnit.Percent ? basis * v.Value / 100.0F : v.Value
    return Single.IsFinite(res) && res > 0.0F ? res : 0.0F
  }

  private func EffCol(c Color, op float32) uint32 ->
    Color.FromNormalized(c.R01, c.G01, c.B01, c.A01 * op).ToPackedRgba()

  private func GeomBounds(g PathGeometry) ConservativeBounds ->
    SceneSubRect(g.MinX, g.MinY, g.MaxX - g.MinX, g.MaxY - g.MinY)

  private func PushPainterTransform(rec TransformRecord) int32 {
    ex.PainterTransforms++
    BoundTr(ex.PainterTransforms)
    return frame.AddTransform(rec)
  }

  private func BuildAffineFromTransform(t Transform, refW float32, refH float32) PrimitiveTransform {
    let rad = (t.Rotate % 360.0) * Math.PI / 180.0
    let (cosR, sinR) = (float32(Math.Cos(rad)), float32(Math.Sin(rad)))
    let tanX = t.SkewX == 0.0 ? 0.0F : float32(Math.Tan((t.SkewX % 360.0) * Math.PI / 180.0))
    let tanY = t.SkewY == 0.0 ? 0.0F : float32(Math.Tan((t.SkewY % 360.0) * Math.PI / 180.0))
    let (sx, sy) = (float32(t.Scale * t.ScaleX), float32(t.Scale * t.ScaleY))
    return PrimitiveTransform{
      A: (cosR - sinR * tanY) * sx, B: (sinR + cosR * tanY) * sx,
      C: (cosR * tanX - sinR) * sy, D: (sinR * tanX + cosR) * sy,
      TX: t.TranslateX.Unit == LengthUnit.Percent ? t.TranslateX.Value * 0.01F * refW : t.TranslateX.PxValue,
      TY: t.TranslateY.Unit == LengthUnit.Percent ? t.TranslateY.Value * 0.01F * refH : t.TranslateY.PxValue,
    }
  }

  private func ResolveVectorColor(paint Paint, cur Color) Color ->
    !paint.IsCurrentColor ? paint.Color : paint.Color.A01 >= 1.0F ? cur
      : Color.FromNormalized(cur.R01, cur.G01, cur.B01, cur.A01 * paint.Color.A01)

  private func EmitVectorPath(
    n Node, raw VectorPath, fillRule FillRule, baseBox ConservativeBounds, m PathMapping,
    scale float32, op float32, tr int32, clip int32, salt uint64,
    fill Paint?, curCol Color, hasAnimFill bool, animFill Color,
    strokeStyle PathStrokeStyle, strokeCol Color, strokeFx VectorEffect,
    strokeBands bool, clipOwnsOuter bool, passCurCol bool) {
    let dp = scale > 0.0F ? PathGeometry.ForDrawing(raw, scale) : raw
    if dp.CommandCount == 0 { return }
    let geom = PathGeometry.For(dp)
    let mapped = MappedPathBounds(GeomBounds(geom), m).Inflate(1.0F)
    let cov = mapped.IsEmpty ? baseBox : unionVulkanSceneBounds(baseBox, mapped)
    if let fl = fill {
      if let grad = fl.Gradient {
        if geom.HasFillContour {
          let c = TryPublishClip(n, dp, ContentFit.Fill, uint32(fillRule), cov, cov, m, tr, clip, salt)
          if c >= 0 {
            SetClip(c)
            PaintGradient(n, grad, passCurCol ? baseBox : cov, op, tr,
              clipOwnsOuter, cov, passCurCol ? curCol : nil)
            SetClip(clip)
          }
        }
      } else {
        let col = hasAnimFill ? animFill : ResolveVectorColor(fl, curCol)
        if col.A > uint8(0) {
          TryEmitShapeBand(dp, strokeBands, cov, PathStrokeStyle{}, false,
            col.ToPackedRgba(), uint32(fillRule), op, m, tr)
        }
      }
    }
    if strokeStyle.Width <= 0.0F || strokeCol.A == uint8(0) { return }
    let ext = resolveShapeStrokeExtent(
      strokeStyle.Width, strokeStyle.Join, strokeStyle.MiterLimit, strokeStyle.Cap)
    if strokeFx == VectorEffect.NonScalingStroke {
      let s = PathStrokeStyle(strokeStyle.Width, strokeStyle.Cap, strokeStyle.Join,
        strokeStyle.MiterLimit, strokeStyle.Start, 1.0F, strokeStyle.Dashes)
      TryEmitShapeBand(dp, true, cov.Inflate(ext), s, true, strokeCol.ToPackedRgba(), 0u, op, m, tr)
      return
    }
    let outline = PathStrokeCache.Shared.Resolve(dp, m, strokeStyle.Width, strokeStyle.Cap,
      strokeStyle.Join, strokeStyle.MiterLimit, strokeStyle.Dashes, 0.0, 1.0)
    if outline.CommandCount == 0 { return }
    TryEmitShapeBand(outline, false, cov.Inflate(ext), PathStrokeStyle{}, true,
      strokeCol.ToPackedRgba(), 0u, op, m, tr)
  }

  private func PopStack(stack List[int32]?, cur int32) int32 {
    if stack == nil || stack.Count == 0 { return cur }
    let v = stack[stack.Count - 1]
    stack.RemoveAt(stack.Count - 1)
    return v
  }

  private func PaintPainterShape(
    n Node, b ConservativeBounds, op float32, tr int32, parentChain int32) bool {
    if b.IsEmpty || op <= 0.0F { return true }
    guard let painter = ShapeGeometry.EnsurePainter(
      n, Rect{ X: b.X, Y: b.Y, W: b.Width, H: b.Height }) else { return true }
    let cmds = painter.Commands
    if cmds.Count == 0 { return true }
    var textComplete = true
    let cx = b.X + resolveEdgePadding(n, PhysicalEdge.Left, b.Width)
    let cy = b.Y + resolveEdgePadding(n, PhysicalEdge.Top, b.Width)
    var (activeTr, activeClip) = (tr, parentChain)
    var clipStack List[int32]? = nil
    var trStack List[int32]? = nil
    SetClip(activeClip)
    for i in 0 ... cmds.Count {
      let cmd = cmds[i]
      let salt = uint64(i + 1) * 1315423911uL
      let cmdOp = op * cmd.Opacity
      switch cmd.Kind {
        case PainterCommandKind.ClipRectBegin, PainterCommandKind.ClipPathBegin {
          (clipStack ??= List[int32](4)).Add(activeClip)
          let clip = if cmd.Kind == PainterCommandKind.ClipRectBegin {
            let cb = SceneSubRect(cx + cmd.BoundsX, cy + cmd.BoundsY,
              MathF.Max(0.0F, cmd.BoundsW), MathF.Max(0.0F, cmd.BoundsH))
            if ClipDepthOk(activeClip, out var depth) {
              var h = SceneSubHasher{ V: PathHashOffset }
              h.U(salt)
              h.Rect(cb)
              h.F(cmd.ClipRadius)
              let r = MathF.Min(cmd.ClipRadius, MathF.Min(cb.Width, cb.Height) * 0.5F)
              PublishAnalyticClip(activeClip, depth, h.V, cb, r, r, r, r, activeTr, false)
            } else { -1 }
          } else {
            EmitClipPath(n, cmd.Path, cmd.FillRule, b,
              PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F, TranslateX: cx, TranslateY: cy },
              activeTr, activeClip, salt, false, false)
          }
          if clip >= 0 {
            activeClip = clip
            SetClip(activeClip)
          }
        }
        case PainterCommandKind.ClipEnd {
          activeClip = PopStack(clipStack, activeClip)
          SetClip(activeClip)
        }
        case PainterCommandKind.TransformBegin {
          (trStack ??= List[int32](4)).Add(activeTr)
          var m = BuildAffineFromTransform(cmd.TransformValue, b.Width, b.Height)
          let ox = cx + cmd.OriginX
          let oy = cy + cmd.OriginY
          m.TX += ox - m.A * ox - m.C * oy
          m.TY += oy - m.B * ox - m.D * oy
          activeTr = PushPainterTransform(ToTrRec(m, activeTr))
        }
        case PainterCommandKind.TransformEnd { activeTr = PopStack(trStack, activeTr) }
        case PainterCommandKind.Text {
          if cmdOp > 0.0F && cmd.ResourceIndex >= 0 {
            if let ts = textScene {
              let em = ts.Emit(frame, painter.TextNodeAt(cmd.ResourceIndex), cmdOp, activeTr, out var comp)
              if !em || !comp { textComplete = false }
              FinishTextEmit(ts, n, em, SceneSubUPrim.Text)
            }
          }
        }
        case PainterCommandKind.Image {
          if cmdOp > 0.0F && cmd.ResourceIndex >= 0 {
            if let img = imageScene {
              let dst = SceneSubRect(cx + cmd.BoundsX, cy + cmd.BoundsY, cmd.BoundsW, cmd.BoundsH)
              let src ConservativeBounds? = cmd.HasSourceRect
                ? SceneSubRect(cmd.SourceX, cmd.SourceY, cmd.SourceW, cmd.SourceH) : nil
              img.Emit(frame, dst, painter.ImageBindingAt(cmd.ResourceIndex),
                cmd.Fit, cmdOp, activeTr, src)
            }
          }
        }
        case PainterCommandKind.Box {
          if cmdOp <= 0.0F { continue }
          let box = SceneSubRect(cx + cmd.BoundsX, cy + cmd.BoundsY, cmd.BoundsW, cmd.BoundsH)
          if box.IsEmpty { continue }
          let r = MathF.Min(cmd.ClipRadius, MathF.Min(box.Width, box.Height) * 0.5F)
          if let fl = cmd.Fill {
            if let grad = fl.Gradient {
              PaintGradient(n, grad, box, cmdOp, activeTr,
                explicitRadii: true, er0: r, er1: r, er2: r, er3: r)
            } else {
              let _ = EmitBox(box, r, r, r, r, ResolveVectorColor(fl, n.Color), cmdOp, activeTr)
            }
          }
          if let st = cmd.Stroke && st.Width > 0.0 {
            let sCol = ResolveVectorColor(st.Paint, n.Color)
            if sCol.A > uint8(0) {
              let sw = float32(st.Width)
              let ring = box.Inflate(sw * 0.5F)
              let outerR = r > 0.0F ? r + sw * 0.5F : 0.0F
              EmitUniformBorder(ring, sw, outerR, outerR, outerR, outerR, EffCol(sCol, cmdOp), activeTr)
            }
          }
        }
        case PainterCommandKind.BoxBatch {
          if cmdOp <= 0.0F || cmd.BatchCount <= 0 { continue }
          guard let fl = cmd.Fill else { continue }
          let rects = painter.BatchRects
          let start = cmd.ResourceIndex
          let end = start + cmd.BatchCount
          let reqR = cmd.ClipRadius
          if let grad = fl.Gradient {
            for j in start ... end {
              let er = rects[j]
              let box = SceneSubRect(cx + float32(er.X), cy + float32(er.Y), float32(er.Width), float32(er.Height))
              if box.IsEmpty { continue }
              let r = reqR > 0.0F ? MathF.Min(reqR, MathF.Min(box.Width, box.Height) * 0.5F) : 0.0F
              PaintGradient(n, grad, box, cmdOp, activeTr,
                explicitRadii: true, er0: r, er1: r, er2: r, er3: r)
            }
          } else {
            let col = ResolveVectorColor(fl, n.Color)
            if col.A > uint8(0) {
              let packed = col.ToPackedRgba()
              if reqR <= 0.0F {
                for j in start ... end {
                  let er = rects[j]
                  let box = SceneSubRect(cx + float32(er.X), cy + float32(er.Y), float32(er.Width), float32(er.Height))
                  if !box.IsEmpty {
                    frame.AddSolidBox(SolidBoxRecord{ Bounds: box, Color: packed, Opacity: cmdOp, TransformIndex: activeTr })
                  }
                }
              } else {
                for j in start ... end {
                  let er = rects[j]
                  let box = SceneSubRect(cx + float32(er.X), cy + float32(er.Y), float32(er.Width), float32(er.Height))
                  if !box.IsEmpty {
                    let r = MathF.Min(reqR, MathF.Min(box.Width, box.Height) * 0.5F)
                    frame.AddRoundedBox(RoundedBoxRecord{
                      Bounds: box, RadiusTopLeft: r, RadiusTopRight: r, RadiusBottomRight: r, RadiusBottomLeft: r,
                      Color: packed, Opacity: cmdOp, TransformIndex: activeTr,
                    })
                  }
                }
              }
            }
          }
        }
        case _ {
          if cmdOp <= 0.0F || cmd.Path.CommandCount == 0 { continue }
          let m = cmd.HasCustomBounds ? PathGeometry.Map(
            cmd.Path, cmd.Fit, cx + cmd.BoundsX, cy + cmd.BoundsY, cmd.BoundsW, cmd.BoundsH)
            : PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F, TranslateX: cx, TranslateY: cy }
          if !m.Valid { continue }
          let ps = if let st = cmd.Stroke && st.Width > 0.0 {
            PathStrokeStyle{
              Width: float32(st.Width), Cap: st.Cap, Join: st.Join,
              MiterLimit: float32(st.MiterLimit), Dashes: st.InternalDashes,
            }
          } else { PathStrokeStyle{} }
          let sCol = cmd.Stroke != nil ? ResolveVectorColor(cmd.Stroke.Paint, n.Color) : Color.Transparent
          let sc = PathDeviceScale(activeTr) * MathF.Max(MathF.Abs(m.ScaleX), MathF.Abs(m.ScaleY))
          EmitVectorPath(n, cmd.Path, cmd.FillRule, b, m, sc, cmdOp, activeTr, activeClip, salt,
            cmd.Fill, n.Color, false, Color.Transparent, ps, sCol,
            cmd.Stroke?.VectorEffect ?? VectorEffect.None, false, false, false)
        }
      }
    }
    SetClip(parentChain)
    return textComplete
  }

  private func PaintVectorAsset(
    n Node, ownerId uint64, b ConservativeBounds, op float32,
    tr int32, parentClip int32, activeClip ConservativeBounds) {
    if b.IsEmpty || op <= 0.0F { return }
    guard let vs = VectorLayouts.Get(n), let asset = vs.Source else { return }
    let (dw, dh) = (BoxGeometry.ContentWidth(n), BoxGeometry.ContentHeight(n))
    if dw <= 0.0F || dh <= 0.0F || !PathCurves.ComputeShapeFitScaleAndOffset(
      float32(asset.ViewBoxWidth), float32(asset.ViewBoxHeight),
      BoxGeometry.ContentLeft(n), BoxGeometry.ContentTop(n), dw, dh, vs.Fit,
      out var sx, out var sy, out var ox, out var oy) { return }
    let vpTr = PushPainterTransform(TransformRecord{
      A: sx, D: sy, TX: ox - sx * float32(asset.ViewBoxX), TY: oy - sy * float32(asset.ViewBoxY),
      ParentIndex: tr,
    })
    let svgBox = SceneSubRect(0.0F, 0.0F, float32(asset.ViewBoxWidth), float32(asset.ViewBoxHeight))
    SetTr(vpTr)
    SetClip(parentClip)
    for rootIdx in asset.Document.Roots {
      PaintVectorNode(n, vs, asset, asset.Document, vs.Player, rootIdx, 0,
        ownerId, svgBox, op, n.Color, vpTr, parentClip, activeClip)
    }
    SetTr(tr)
    SetClip(parentClip)
  }

  private func IsIdentityVectorTransform(t Transform) bool ->
    (t.TranslateX.Unit == LengthUnit.Unset
      || (t.TranslateX.Unit == LengthUnit.Px && t.TranslateX.Value == 0.0F))
      && (t.TranslateY.Unit == LengthUnit.Unset
        || (t.TranslateY.Unit == LengthUnit.Px && t.TranslateY.Value == 0.0F))
      && t.Rotate == 0.0 && t.Scale == 1.0 && t.ScaleX == 1.0 && t.ScaleY == 1.0
      && t.SkewX == 0.0 && t.SkewY == 0.0

  private func CountNodeVectorDraws(n Node) int32 {
    guard let vs = VectorLayouts.Get(n), let asset = vs.Source else { return 0 }
    var draws = 0
    for rootIdx in asset.Document.Roots {
      CountVectorDraws(asset, asset.Document, vs.Player, rootIdx, 0, ref draws)
      if draws >= 2 { return 2 }
    }
    return draws
  }

  private func CountVectorDraws(
    asset VectorAsset, doc VectorAssetDocument, player VectorAnimationPlayer?,
    nodeIdx int32, depth int32, ref draws int32) {
    if draws >= 2 || depth >= MaxVectorRenderDepth { return }
    let v = doc.Nodes[nodeIdx]
    if (player?.EffectiveOpacity(nodeIdx, v.Opacity) ?? float32(v.Opacity)) <= 0.0F { return }
    if (player?.EffectivePath(nodeIdx, v.Path) ?? v.Path).CommandCount != 0 {
      if v.Fill != nil { draws++ }
      if asset.IsStrokeVisible(nodeIdx, v.Stroke) { draws++ }
    }
    if v.Text != nil { draws++ }
    let first = doc.FirstChildren[nodeIdx]
    if draws >= 2 || first < 0 { return }
    for ci in first ... first + doc.ChildCounts[nodeIdx] {
      CountVectorDraws(asset, doc, player, ci, depth + 1, ref draws)
      if draws >= 2 { return }
    }
  }

  private func NodeStrokeStyle(
    bs Stroke, player VectorAnimationPlayer?, nodeIdx int32) PathStrokeStyle ->
    player != nil && player.TryEffectiveStroke(nodeIdx, out var ov)
      ? PathStrokeStyle{
          Width: ov.Width, MiterLimit: ov.MiterLimit, Cap: ov.Cap, Join: ov.Join, Dashes: ov.Dashes,
        }
      : PathStrokeStyle{
          Width: float32(bs.Width), MiterLimit: float32(bs.MiterLimit),
          Cap: bs.Cap, Join: bs.Join, Dashes: bs.InternalDashes,
        }

  private func ComputeVectorSubtreeWorldBounds(
    asset VectorAsset, doc VectorAssetDocument, player VectorAnimationPlayer?,
    nodeIdx int32, depth int32, svgBox ConservativeBounds, worldTr PrimitiveTransform,
    ref acc ConservativeBounds) {
    if depth >= MaxVectorRenderDepth { return }
    let v = doc.Nodes[nodeIdx]
    if (player?.EffectiveOpacity(nodeIdx, v.Opacity) ?? float32(v.Opacity)) <= 0.0F { return }
    let path = player?.EffectivePath(nodeIdx, v.Path) ?? v.Path
    if path.CommandCount != 0 {
      var local = GeomBounds(PathGeometry.For(path))
      if let bs = v.Stroke {
        let st = NodeStrokeStyle(bs, player, nodeIdx)
        if st.Width > 0.0F {
          local = local.Inflate(resolveShapeStrokeExtent(st.Width, st.Join, st.MiterLimit, st.Cap))
        }
      }
      if !local.IsEmpty { acc = SceneSubUnionBounds(acc, XformB(local, worldTr).Inflate(1.0F)) }
    }
    if v.Text != nil { acc = SceneSubUnionBounds(acc, XformB(svgBox, worldTr).Inflate(1.0F)) }
    let first = doc.FirstChildren[nodeIdx]
    if first < 0 { return }
    for ci in first ... first + doc.ChildCounts[nodeIdx] {
      let ct = player?.EffectiveTransform(ci, doc.Nodes[ci].Transform) ?? doc.Nodes[ci].Transform
      let childW = IsIdentityVectorTransform(ct) ? worldTr
        : MulTr(worldTr, BuildAffineFromTransform(ct, svgBox.Width, svgBox.Height))
      ComputeVectorSubtreeWorldBounds(asset, doc, player, ci, depth + 1, svgBox, childW, ref acc)
    }
  }

  private func PaintVectorNode(
    n Node, vs NodeVectorState, asset VectorAsset, doc VectorAssetDocument,
    player VectorAnimationPlayer?, nodeIdx int32, depth int32, ownerId uint64,
    svgBox ConservativeBounds, inhOp float32, inhCol Color,
    parentTr int32, parentClip int32, activeClipB ConservativeBounds) {
    if depth >= MaxVectorRenderDepth {
      throw InvalidOperationException("Vector asset render depth exceeded")
    }
    let v = doc.Nodes[nodeIdx]
    let localOp = player?.EffectiveOpacity(nodeIdx, v.Opacity) ?? float32(v.Opacity)
    if localOp <= 0.0F { return }
    let localCol = v.LocalColor ?? inhCol
    let localTr = player?.EffectiveTransform(nodeIdx, v.Transform) ?? v.Transform
    let activeTr = IsIdentityVectorTransform(localTr) ? parentTr
      : PushPainterTransform(ToTrRec(BuildAffineFromTransform(localTr, svgBox.Width, svgBox.Height), parentTr))
    SetTr(activeTr)
    var draws = 0
    if localOp < 1.0F { CountVectorDraws(asset, doc, player, nodeIdx, depth, ref draws) }
    let isolates = localOp < 1.0F && draws >= 2
    var layerRec LayerRecord
    var (layerBaseClip, nodeOp) = (parentClip, inhOp * localOp)
    if isolates {
      let wTr = FrameTr(activeTr)
      var wBounds = ConservativeBounds{}
      ComputeVectorSubtreeWorldBounds(asset, doc, player, nodeIdx, depth, svgBox, wTr, ref wBounds)
      if wBounds.IsEmpty { wBounds = XformB(svgBox, wTr).Inflate(1.0F) }
      let clipped = ClipB(wBounds, activeClipB)
      SetClip(parentClip)
      SetTr(activeTr)
      layerRec = MakeLayerRecord(ownerId ^ (uint64(nodeIdx + 1) * 11400714819323198485uL),
        VulkanSceneLayerCoverage{ Bounds: clipped.IsEmpty ? wBounds : clipped, PaintBounds: wBounds },
        nodeOp, BlendMode.Normal, nil)
      frame.AddLayerBegin(layerRec)
      layerBaseClip = 0
      nodeOp = 1.0F
    }
    var activeClip = layerBaseClip
    SetClip(activeClip)
    let idMap = PathMapping{ Valid: true, ScaleX: 1.0F, ScaleY: 1.0F }
    if v.ClipPath.CommandCount != 0 {
      let clip = EmitClipPath(n, v.ClipPath, v.ClipPathFillRule, svgBox, idMap, activeTr, activeClip,
        uint64(nodeIdx + 1) * 1315423911uL, true, true)
      if clip >= 0 {
        activeClip = clip
        if frame.ClipChains[clip].MaskIndex >= 0 { ex.PathClips++ }
        SetClip(activeClip)
      }
    }
    let rawPath = player?.EffectivePath(nodeIdx, v.Path) ?? v.Path
    if rawPath.CommandCount != 0 {
      var animFill Color
      let hasAnimFill = v.Fill != nil && player != nil && player.TryEffectiveFillColor(nodeIdx, out animFill)
      let sb = asset.IsStrokeVisible(nodeIdx, v.Stroke)
        && v.Stroke?.VectorEffect == VectorEffect.NonScalingStroke
      let st = if let bs = v.Stroke { NodeStrokeStyle(bs, player, nodeIdx) } else { PathStrokeStyle{} }
      let sCol = if let bs = v.Stroke {
        player != nil && player.TryEffectiveStrokeColor(nodeIdx, out var anim)
          ? anim : ResolveVectorColor(bs.Paint, localCol)
      } else { Color.Transparent }
      EmitVectorPath(n, rawPath, v.FillRule, svgBox, idMap, PathDeviceScale(activeTr), nodeOp, activeTr,
        activeClip, uint64(nodeIdx + 1) * 2654435761uL, v.Fill, localCol, hasAnimFill, animFill,
        st, sCol, v.Stroke?.VectorEffect ?? VectorEffect.None, sb, true, true)
    }
    if let vtext = v.Text {
      if let ts = textScene {
        let em = ts.Emit(frame, vs.EnsureTextNode(nodeIdx, doc.Nodes.Length, vtext, localCol),
          nodeOp, activeTr, out _, baseClipChainId: activeClip)
        FinishTextEmit(ts, n, em, SceneSubUPrim.Text)
      }
    }
    let first = doc.FirstChildren[nodeIdx]
    if first >= 0 {
      for ci in first ... first + doc.ChildCounts[nodeIdx] {
        PaintVectorNode(n, vs, asset, doc, player, ci, depth + 1,
          ownerId, svgBox, nodeOp, localCol, activeTr, activeClip, activeClipB)
      }
    }
    SetClip(layerBaseClip)
    if isolates {
      SetClip(parentClip)
      SetTr(-1)
      frame.AddLayerEnd(layerRec)
    }
    SetTr(parentTr)
    SetClip(parentClip)
  }
}

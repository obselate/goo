package Goo

import System
import System.Collections.Generic
import System.Numerics

internal unsafe sealed partial class VulkanTextScene {
  internal func EmitShapeForTest(
    frame SceneFrame, shape ShapedText, fontSize float32, lineX float32, baseline float32,
    fillColor Color, opacity float32, parentTransformIndex int32, strokeWidth float32,
    strokeColor Color, shadows []?BoxShadow, cacheOverride VulkanTextNodeSegmentCache? = nil) bool {
    let cache = cacheOverride ?? VulkanTextNodeSegmentCache()
    cache.BeginBuild()
    activeNodeSegments = cache
    activeSegmentReuse = true
    try {
      return EmitShapeWithStyle(frame, shape, fontSize, lineX, baseline, fillColor,
        opacity, parentTransformIndex, strokeWidth, strokeColor, shadows)
    } finally { activeNodeSegments = nil }
  }

  private func EmitShapeWithStyle(
    frame SceneFrame, shape ShapedText, fontSize float32, lx float32, baseY float32,
    fill Color, opacity float32, xform int32, strokeW float32, strokeCol Color,
    shadows []?BoxShadow) bool {
    var complete = true
    return EmitShapeWithStyle(frame, shape, fontSize, lx, baseY, fill, opacity, xform,
      strokeW, strokeCol, shadows, ref complete)
  }

  private func EmitShapeWithStyle(
    frame SceneFrame, shape ShapedText, fontSize float32, lx float32, baseY float32,
    fill Color, opacity float32, xform int32, strokeW float32, strokeCol Color,
    shadows []?BoxShadow, ref complete bool) bool {
    let n = textShadowCount(shadows)
    for i in 0 ... n {
      let sh = textShadowAt(shadows, n - 1 - i)
      if sh.Color.A == uint8(0) { continue }
      let blur = float32(sh.Blur)
      let pass = VkTextPass(shape, fontSize, lx, baseY, PackedColor(sh.Color, opacity),
        blur > 0.0F ? TextEffectBlurShadow : TextEffectShadow, blur,
        float32(sh.OffsetX), float32(sh.OffsetY))
      if !EmitGlyphPass(frame, pass, xform, ref complete) { return false }
    }
    if strokeW > 0.0F && strokeW <= MaximumStrokeWidth && strokeCol.A > 0.0F {
      let pass = VkTextPass(shape, fontSize, lx, baseY, PackedColor(strokeCol, opacity),
        TextEffectStroke, strokeW * 0.5F, 0.0F, 0.0F)
      if !EmitGlyphPass(frame, pass, xform, ref complete) { return false }
    }
    if fill.A <= 0.0F { return true }
    let pass = VkTextPass(shape, fontSize, lx, baseY, PackedColor(fill, opacity),
      TextEffectFill, 0.0F, 0.0F, 0.0F)
    return EmitGlyphPass(frame, pass, xform, ref complete)
  }

  private func EstimateRemainingVectorGlyphs(shape ShapedText, startRun int32, startGlyph int32) int32 {
    var count = 0
    for r in startRun ... shape.Runs.Count {
      let run = shape.Runs[r]
      for i in (r == startRun ? startGlyph : 0) ... run.Glyphs.Length {
        if run.Glyphs[i] == 0u { continue }
        if i < run.Clusters.Length {
          let ci = int32(run.Clusters[i])
          if ci >= 0 && ci < run.Text.Length {
            let ch = run.Text[ci]
            if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' { continue }
          }
        }
        count++
      }
    }
    return count > 0 ? count : 1
  }

  private func FinalizeSegment(
    frame SceneFrame, seg VulkanRetainedTextSegment, pass VkTextPass,
    sizeChanged bool, unfitted bool, parent PrimitiveTransform, xform int32, extColor bool) {
    seg.Shape = pass.Shape
    seg.RendererValidationCacheEligible = activeSegmentReuse && !extColor
    seg.FontSize = pass.FontSize
    seg.SizeChanged = sizeChanged
    seg.Unfitted = unfitted
    seg.LineX = pass.LineX
    seg.Baseline = pass.Baseline
    seg.Color = pass.Color
    seg.EffectMode = pass.EffectMode
    seg.EffectRadiusPixels = pass.EffectRadiusPixels
    seg.EffectOffsetX = pass.EffectOffsetX
    seg.EffectOffsetY = pass.EffectOffsetY
    seg.ParentTransform = parent
    seg.BaselineReusable = xform == -1 && !extColor
    seg.HasExternalColorGlyphs = extColor
    frame.AddCachedTextSegment(seg.CreateReference())
  }

  private func TryReuseSegment(
    ex VulkanRetainedTextSegment, frame SceneFrame, pass VkTextPass,
    parent PrimitiveTransform, xform int32) bool {
    let hit = (IsExactSegmentHit(ex, frame, pass, parent, pass.LineX, pass.Baseline) && ProtectSegmentAtlases(ex))
      || (IsSegmentBaseHit(ex, frame, pass, pass.LineX, pass.Baseline) && ProtectSegmentAtlases(ex)
        && RetransformSegment(ex, parent, xform))
      || (xform == -1 && ex.BaselineReusable && pass.EffectMode == TextEffectFill
        && IsExactSegmentHit(ex, frame, pass, parent, ex.LineX, ex.Baseline)
        && ProtectSegmentAtlases(ex) && MoveSegmentOffset(ex, pass.LineX, pass.Baseline))
    if !hit { return false }
    ex.SizeChanged = false
    AdvanceSegmentCursor()
    frame.AddCachedTextSegment(ex.CreateReference())
    return true
  }

  private func DeferResource(ref complete bool, ref result bool) {
    ResourceDeferred = true
    publicationPending = true
    complete = false
    result = false
  }

  private func AccumulateBounds(
    ref has bool, target VulkanTextSegmentStorage?,
    ref fb ConservativeBounds, next ConservativeBounds) {
    if !has {
      if let a = target { a.Bounds = next } else { fb = next }
      has = true
    } else if let a = target { a.Bounds = unionVulkanSceneBounds(a.Bounds, next) }
    else { fb = unionVulkanSceneBounds(fb, next) }
  }

  private func ComposeGlyph(p PrimitiveTransform, gx float32, gy float32, sc float32) PrimitiveTransform ->
    PrimitiveTransform{
      A: p.A * sc, B: p.B * sc, C: -p.C * sc, D: -p.D * sc,
      TX: p.A * gx + p.C * gy + p.TX, TY: p.B * gx + p.D * gy + p.TY,
    }

  private func EmitGlyphPass(
    frame SceneFrame, pass VkTextPass, xform int32, ref complete bool) bool {
    let shape = pass.Shape
    let fs = pass.FontSize
    let lx = pass.LineX
    let baseY = pass.Baseline
    let mode = pass.EffectMode
    let exSeg = PeekSegment(frame)
    let sizeChg = exSeg != nil && exSeg.Version != 0uL && !SceneSubExactFloat(exSeg.FontSize, fs)
    let unfitted = scaleAnimating || (sizeChg && exSeg!!.SizeChanged)
    var parent = PrimitiveTransform{ A: 1.0F, D: 1.0F }
    let parentOk = xform == -1 || ComposeLogicalTransform(frame, xform, parent, out parent)
    if activeSegmentReuse && parentOk && !unfitted {
      if let ex = exSeg && TryReuseSegment(ex, frame, pass, parent, xform) { return true }
    }
    if shape.GlyphCount <= 0 || shape.Runs.Count == 0 {
      if exSeg != nil { AdvanceSegmentCursor() }
      return true
    }
    let useDirect = exSeg == nil || exSeg.Version == 0uL
    var directSeg = useDirect ? exSeg : nil
    var storage VulkanTextSegmentStorage? = nil
    if !useDirect {
      buildWs.BeginBuild(ResourceGeneration, frame.ActiveClipChainId)
      storage = buildWs
    }
    let pScale = xform == -1 ? 1.0F : (parentOk
      ? MinimumTransformScale(parent.A, parent.B, parent.C, parent.D)
      : ParentTransformMinimumScale(frame, xform))
    EncodedForeground(pass.Color, 0u, mode, out var pmR, out var pmG, out var pmB, out var fgA)
    var stR = pmR
    var stG = pmG
    var stB = pmB
    if mode == TextEffectFill { EncodedForeground(pass.Color, 1u, mode, out stR, out stG, out stB, out _) }
    let valid = parentOk && Single.IsFinite(fs) && fs > 0.0F && Single.IsFinite(lx)
      && Single.IsFinite(baseY) && Single.IsFinite(pass.EffectRadiusPixels)
      && pass.EffectRadiusPixels >= 0.0F && Single.IsFinite(pass.EffectOffsetX)
      && Single.IsFinite(pass.EffectOffsetY)
    let doOff = mode == TextEffectShadow || mode == TextEffectBlurShadow
    let hasRad = mode == TextEffectStroke || mode == TextEffectBlurShadow
    let radNum = hasRad ? (pass.EffectRadiusPixels / pScale) : 0.0F
    let clipU = uint32(frame.ActiveClipChainId)
    let bmpPpem = BitmapPpem(fs)
    let colorOp = float32(int32(pass.Color) & 255) / 255.0F
    var fbBounds = ConservativeBounds{}
    var hasBounds = false
    var extOrSkip = false
    var ok = true
    for ri in 0 ... shape.Runs.Count {
      let run = shape.Runs[ri]
      let prov = run.Provider
      let tbl = GetProviderGlyphTable(prov)
      let ppem = unfitted ? 0 : HintPpem(prov, fs)
      let rx = lx + MathF.Min(run.VisualStart, run.VisualEnd)
      let rox = parent.A * rx + parent.C * baseY + parent.TX
      let roy = parent.B * rx + parent.D * baseY + parent.TY
      let runOk = valid && Single.IsFinite(rox) && Single.IsFinite(roy)
      for gi in 0 ... run.Glyphs.Length {
        let gid = run.Glyphs[gi]
        if gid == 0u { continue }
        guard let fg = GetGlyph(tbl, run, gid, ppem, bmpPpem) else {
          DeferResource(ref complete, ref ok)
          continue
        }
        var g = fg
        if mode != TextEffectFill && fg.RenderMode != ModeMono {
          if fg.RenderMode == ModeEmptySkip {
            extOrSkip = true
            continue
          }
          if fg.RenderMode == ModeEmptyInk { continue }
          guard let eg = GetEffectOutlineGlyph(tbl, run, gid, ppem) else {
            DeferResource(ref complete, ref ok)
            continue
          }
          if IsEmptyMode(eg.RenderMode) || eg.ByteLength == 0u {
            extOrSkip = true
            colorEffectSkipped = true
            continue
          }
          g = eg
        }
        if g.RenderMode == ModeEmptySkip {
          extOrSkip = true
          continue
        }
        if g.RenderMode == ModeEmptyInk { continue }
        if g.RenderMode == ModeColorAtlas {
          MarkActiveAtlas(g)
          if !CanRender(g) {
            DeferResource(ref complete, ref ok)
            continue
          }
          extOrSkip = true
          let pt = run.Points[gi]
          if TryComputeGlyphRect(g.Extents, g.Scale, fs, lx + pt.X, baseY - pt.Y,
              out var qx0, out var qy0, out var qx1, out var qy1) {
            let p = g.ColorPlacement
            frame.AddCachedImage(CachedImageRefRecord{
              Bounds: ConservativeBounds{ X: qx0, Y: qy0, Width: qx1 - qx0, Height: qy1 - qy0 },
              ImageId: p.ImageId, SamplerId: p.SamplerId, SourceX: p.SourceX, SourceY: p.SourceY,
              SourceWidth: p.SourceWidth, SourceHeight: p.SourceHeight,
              Opacity: colorOp, Sampling: 1u, TransformIndex: xform,
            })
            if TransformGlyphBounds(parent, qx0, qy0, qx1, qy1, out var cb) {
              AccumulateBounds(ref hasBounds, storage, ref fbBounds, cb)
            }
          }
          continue
        }
        if g.ByteLength == 0u { continue }
        let ext = mode == TextEffectFill ? g.Extents : g.EffectExtents
        let minX = float32(ext.XBearing)
        let minY = float32(ext.YBearing + ext.Height)
        let maxX = float32(ext.XBearing + ext.Width)
        let maxY = float32(ext.YBearing)
        if maxX <= minX || maxY <= minY { continue }
        MarkActiveAtlas(g)
        if !CanRender(g) {
          DeferResource(ref complete, ref ok)
          continue
        }
        if !runOk || g.Scale <= 0 {
          return AbortGlyphPassEmission(ref complete, useDirect, directSeg, exSeg)
        }
        let sc = fs / float32(g.Scale)
        if sc <= 0.0F || !Single.IsFinite(sc) {
          return AbortGlyphPassEmission(ref complete, useDirect, directSeg, exSeg)
        }
        let pt = run.Points[gi]
        let ox = lx + pt.X
        let oy = baseY - pt.Y
        let eRad = hasRad ? (radNum / sc) : 0.0F
        let sRad = mode == TextEffectBlurShadow ? pass.EffectRadiusPixels : eRad
        let lMinX = minX - eRad
        let lMinY = minY - eRad
        let lMaxX = maxX + eRad
        let lMaxY = maxY + eRad
        let gx = doOff ? ox + pass.EffectOffsetX : ox
        let gy = doOff ? oy + pass.EffectOffsetY : oy
        let comp = ComposeGlyph(parent, gx, gy, sc)
        let isPaint = mode == TextEffectFill && g.RenderMode == ModeColorPaint
        if (mode == TextEffectFill && g.RenderMode != ModeMono && !isPaint)
          || !TransformGlyphBounds(comp, lMinX, lMinY, lMaxX, lMaxY, out var gb) {
          return AbortGlyphPassEmission(ref complete, useDirect, directSeg, exSeg)
        }
        let tgt = if let es = storage { es } else {
          let est = EstimateRemainingVectorGlyphs(shape, ri, gi)
          let seg = if let d = directSeg {
            d.EnsureRecordCapacity(est)
            d
          } else {
            let p = AcquireSegmentFromPoolOrNew(est)
            directSeg = p
            p
          }
          seg.ResetBuildState(ResourceGeneration, frame.ActiveClipChainId)
          if hasBounds { seg.Bounds = fbBounds }
          storage = seg
          seg
        }
        let idx = tgt.RecordCount
        tgt.EnsureRecordCapacity(idx + 1)
        tgt.GlyphLocals[idx] = VulkanGlyphLocal{ OriginX: gx, PointY: pt.Y, Scale: sc, RunX: rx }
        let bOff = mode == TextEffectFill ? g.ByteOffset : g.EffectByteOffset
        tgt.Records[idx] = HbGpuTextInstanceRecord{
          transform_m00: comp.A, transform_m01: comp.B, transform_m10: comp.C, transform_m11: comp.D,
          transform_m22: 1.0F, transform_m30: comp.TX, transform_m31: comp.TY, transform_m33: 1.0F,
          glyphBounds_x: lMinX, glyphBounds_y: lMinY, glyphBounds_z: lMaxX, glyphBounds_w: lMaxY,
          glyphInput_x: bOff / 8u, glyphInput_y: mode, glyphInput_z: clipU,
          glyphInput_w: uint32(BitConverter.SingleToInt32Bits(sRad)),
          foreground_x: isPaint ? stR : pmR, foreground_y: isPaint ? stG : pmG,
          foreground_z: isPaint ? stB : pmB, foreground_w: fgA,
          runOrigin_x: rox, runOrigin_y: roy,
        }
        tgt.RecordCount = idx + 1
        tgt.GlyphCount = tgt.RecordCount
        let bEnd = Math.Max(uint64(g.ByteOffset) + uint64(g.ByteLength),
          uint64(g.EffectByteOffset) + uint64(g.EffectByteLength))
        AddSegmentRun(tgt, idx, g.AtlasId, isPaint ? 1u : 0u, bEnd, g.AtlasSlotIndex)
        tgt.Bounds = hasBounds ? unionVulkanSceneBounds(tgt.Bounds, gb) : gb
        hasBounds = true
      }
    }
    if unfitted {
      complete = false
      RedrawRequired = true
    }
    if useDirect {
      if let fin = directSeg {
        if ok && fin.RecordCount > 0 {
          if fin.Id == 0uL { fin.Id = AllocateSegmentId() }
          fin.Version = 1uL
          FinalizeSegment(frame, fin, pass, sizeChg, unfitted, parent, xform, extOrSkip)
          if exSeg == nil { CommitSegmentSlot(fin) } else { AdvanceSegmentCursor() }
        } else { RecycleOrAdvanceSegment(fin, exSeg) }
      } else if exSeg != nil { AdvanceSegmentCursor() }
    } else {
      let seg = exSeg!!
      if ok && buildWs.RecordCount > 0 {
        CommitSegment(seg)
        FinalizeSegment(frame, seg, pass, sizeChg, unfitted, parent, xform, extOrSkip)
      }
      AdvanceSegmentCursor()
    }
    return ok
  }

  private func RecycleOrAdvanceSegment(
    seg VulkanRetainedTextSegment?, ex VulkanRetainedTextSegment?) {
    if let d = seg {
      d.ResetForReuse()
      if ex == nil { ReturnSegmentToPool(d) } else { AdvanceSegmentCursor() }
    } else if ex != nil { AdvanceSegmentCursor() }
  }

  private func AbortGlyphPassEmission(
    ref complete bool, useDirect bool,
    direct VulkanRetainedTextSegment?, ex VulkanRetainedTextSegment?) bool {
    emissionFailed = true
    complete = false
    if useDirect { RecycleOrAdvanceSegment(direct, ex) }
    else if ex != nil { AdvanceSegmentCursor() }
    return false
  }

  private func IsSegmentBaseHit(
    s VulkanRetainedTextSegment, frame SceneFrame, pass VkTextPass, lx float32, baseY float32) bool ->
    s.Version != 0uL && s.RecordCount > 0 && Object.ReferenceEquals(s.Shape, pass.Shape)
      && s.AtlasGeneration == ResourceGeneration && s.ClipChainId == frame.ActiveClipChainId
      && s.Color == pass.Color && s.EffectMode == pass.EffectMode
      && !s.Unfitted && !s.HasExternalColorGlyphs
      && SceneSubExactFloat(s.FontSize, pass.FontSize)
      && SceneSubExactFloat(s.LineX, lx) && SceneSubExactFloat(s.Baseline, baseY)
      && SceneSubExactFloat(s.EffectRadiusPixels, pass.EffectRadiusPixels)
      && SceneSubExactFloat(s.EffectOffsetX, pass.EffectOffsetX)
      && SceneSubExactFloat(s.EffectOffsetY, pass.EffectOffsetY)

  private func IsExactSegmentHit(
    s VulkanRetainedTextSegment, frame SceneFrame,
    pass VkTextPass, p PrimitiveTransform, lx float32, baseY float32) bool ->
    IsSegmentBaseHit(s, frame, pass, lx, baseY)
      && SceneSubExactFloat(s.ParentTransform.A, p.A)
      && SceneSubExactFloat(s.ParentTransform.B, p.B)
      && SceneSubExactFloat(s.ParentTransform.C, p.C)
      && SceneSubExactFloat(s.ParentTransform.D, p.D)
      && SceneSubExactFloat(s.ParentTransform.TX, p.TX)
      && SceneSubExactFloat(s.ParentTransform.TY, p.TY)

  private func AdvanceSegmentVersion(s VulkanRetainedTextSegment, validated bool) {
    s.Version++
    if validated { s.SceneValidationVersion = s.Version }
  }

  private func RetransformSegment(
    seg VulkanRetainedTextSegment, p PrimitiveTransform, xform int32) bool {
    if seg.Version == uint64.MaxValue { return false }
    let prev = seg.ParentTransform
    let pureTrans = SceneSubExactFloat(prev.A, p.A) && SceneSubExactFloat(prev.B, p.B)
      && SceneSubExactFloat(prev.C, p.C) && SceneSubExactFloat(prev.D, p.D)
    if !pureTrans && seg.EffectMode != TextEffectFill { return false }
    let validated = seg.SceneValidationVersion == seg.Version
    if pureTrans {
      let dx = p.TX - prev.TX
      let dy = p.TY - prev.TY
      let nx = seg.Bounds.X + dx
      let ny = seg.Bounds.Y + dy
      if !Single.IsFinite(dx) || !Single.IsFinite(dy) || !Single.IsFinite(nx) || !Single.IsFinite(ny) {
        return false
      }
      for i in 0 ... seg.RecordCount {
        let tx = seg.Records[i].transform_m30 + dx
        let ty = seg.Records[i].transform_m31 + dy
        let rx = seg.Records[i].runOrigin_x + dx
        let ry = seg.Records[i].runOrigin_y + dy
        if !Single.IsFinite(tx) || !Single.IsFinite(ty) || !Single.IsFinite(rx) || !Single.IsFinite(ry) {
          seg.Shape = nil
          return false
        }
        seg.Records[i].transform_m30 = tx
        seg.Records[i].transform_m31 = ty
        seg.Records[i].runOrigin_x = rx
        seg.Records[i].runOrigin_y = ry
      }
      seg.Bounds = ConservativeBounds{ X: nx, Y: ny, Width: seg.Bounds.Width, Height: seg.Bounds.Height }
    } else {
      let baseY = seg.Baseline
      var bounds ConservativeBounds
      var has = false
      for i in 0 ... seg.RecordCount {
        let loc = seg.GlyphLocals[i]
        let comp = ComposeGlyph(p, loc.OriginX, baseY - loc.PointY, loc.Scale)
        let rx = p.A * loc.RunX + p.C * baseY + p.TX
        let ry = p.B * loc.RunX + p.D * baseY + p.TY
        let r = seg.Records[i]
        if !Single.IsFinite(comp.TX) || !Single.IsFinite(comp.TY) || !Single.IsFinite(rx)
          || !Single.IsFinite(ry)
          || !TransformGlyphBounds(comp, r.glyphBounds_x, r.glyphBounds_y,
            r.glyphBounds_z, r.glyphBounds_w, out var gb) {
          seg.Shape = nil
          return false
        }
        seg.Records[i].transform_m00 = comp.A
        seg.Records[i].transform_m01 = comp.B
        seg.Records[i].transform_m10 = comp.C
        seg.Records[i].transform_m11 = comp.D
        seg.Records[i].transform_m30 = comp.TX
        seg.Records[i].transform_m31 = comp.TY
        seg.Records[i].runOrigin_x = rx
        seg.Records[i].runOrigin_y = ry
        bounds = has ? unionVulkanSceneBounds(bounds, gb) : gb
        has = true
      }
      if !has { return false }
      seg.Bounds = bounds
    }
    seg.ParentTransform = p
    seg.BaselineReusable = xform == -1
    AdvanceSegmentVersion(seg, validated)
    return true
  }

  private func MoveSegmentOffset(seg VulkanRetainedTextSegment, lx float32, baseY float32) bool {
    if !Single.IsFinite(lx) || !Single.IsFinite(baseY) || seg.Version == uint64.MaxValue { return false }
    let dx = lx - seg.LineX
    if !Single.IsFinite(dx) { return false }
    let sameX = SceneSubExactFloat(seg.LineX, lx)
    let bx = sameX ? seg.Bounds.X : seg.Bounds.X + dx
    if !Single.IsFinite(bx) { return false }
    let validated = seg.SceneValidationVersion == seg.Version
    var bounds = ConservativeBounds{ X: bx, Y: seg.Bounds.Y, Width: seg.Bounds.Width, Height: seg.Bounds.Height }
    for i in 0 ... seg.RecordCount {
      let r = seg.Records[i]
      let oy = baseY - seg.GlyphLocals[i].PointY
      let y0 = r.transform_m01 * r.glyphBounds_x + r.transform_m11 * r.glyphBounds_y + oy
      let y1 = r.transform_m01 * r.glyphBounds_z + r.transform_m11 * r.glyphBounds_y + oy
      let y2 = r.transform_m01 * r.glyphBounds_x + r.transform_m11 * r.glyphBounds_w + oy
      let y3 = r.transform_m01 * r.glyphBounds_z + r.transform_m11 * r.glyphBounds_w + oy
      let top = MathF.Min(MathF.Min(y0, y1), MathF.Min(y2, y3))
      let bot = MathF.Max(MathF.Max(y0, y1), MathF.Max(y2, y3))
      let ox = sameX ? r.transform_m30 : r.transform_m30 + dx
      let rx = sameX ? r.runOrigin_x : r.runOrigin_x + dx
      if !Single.IsFinite(ox) || !Single.IsFinite(rx) || !Single.IsFinite(oy)
        || !Single.IsFinite(top) || !Single.IsFinite(bot) || bot <= top {
        seg.Shape = nil
        return false
      }
      let gt = top - 1.0F
      let gh = bot - top + 2.0F
      let nt = i == 0 ? gt : MathF.Min(bounds.Y, gt)
      let nh = i == 0 ? gh : MathF.Max(bounds.Bottom, gt + gh) - nt
      bounds = ConservativeBounds{ X: bx, Y: nt, Width: bounds.Width, Height: nh }
      if !sameX {
        seg.Records[i].transform_m30 = ox
        seg.Records[i].runOrigin_x = rx
        seg.GlyphLocals[i].OriginX += dx
        seg.GlyphLocals[i].RunX += dx
      }
      seg.Records[i].transform_m31 = oy
      seg.Records[i].runOrigin_y = baseY
    }
    seg.Bounds = bounds
    seg.LineX = lx
    seg.Baseline = baseY
    AdvanceSegmentVersion(seg, validated)
    return true
  }

  private func StampCache(c VulkanTextNodeSegmentCache, token uint64, gen uint64) {
    c.SceneToken = token
    c.Generation = gen
    c.SceneEpoch = segmentEpoch
  }

  private func GetNodeSegmentCache(node Node, gutter bool = false) VulkanTextNodeSegmentCache {
    var primary VulkanTextNodeSegmentCache
    var token = 0uL
    if !CacheAtNode {
      let tbl = ephemeralSegments
        ?? Dictionary[Node, VulkanTextNodeSegmentCache](ReferenceEqualityComparer.Instance)
      ephemeralSegments = tbl
      if tbl.TryGetValue(node, out var ex) { primary = ex } else {
        primary = VulkanTextNodeSegmentCache()
        StampCache(primary, 0uL, node.MountGeneration)
        tbl[node] = primary
      }
    } else {
      let sid = node.EnsureSceneIdentity(out token)
      if sid >= nodeSegments.Length {
        nodeSegments = GrowArray(nodeSegments, nodeSegments.Length, sid + 1, 16)
      }
      if let ex = nodeSegments[sid] { primary = ex } else {
        primary = VulkanTextNodeSegmentCache()
        StampCache(primary, token, node.MountGeneration)
        nodeSegments[sid] = primary
      }
    }
    if (CacheAtNode && primary.SceneToken != token)
      || primary.Generation != node.MountGeneration || primary.SceneEpoch != segmentEpoch {
      RecycleSegmentCache(primary)
      StampCache(primary, token, node.MountGeneration)
      if let g = primary.Gutter {
        RecycleSegmentCache(g)
        StampCache(g, token, node.MountGeneration)
      }
    }
    if !gutter { return primary }
    if let ex = primary.Gutter { return ex }
    let created = VulkanTextNodeSegmentCache()
    StampCache(created, token, node.MountGeneration)
    primary.Gutter = created
    return created
  }

  internal func ReclaimRetiredNodeSegments() {
    for var sid = 1; sid < nodeSegments.Length; sid++ {
      if let e = nodeSegments[sid] && !NodeSceneIds.IsCurrent(sid, e.SceneToken) {
        nodeSegments[sid] = nil
        RecycleSegmentCache(e)
        if let g = e.Gutter {
          RecycleSegmentCache(g)
          e.Gutter = nil
        }
      }
    }
  }

  private func SegmentBucket(cap int32) int32 ->
    cap <= 4 ? 0 : Math.Min(BitOperations.Log2(uint32(cap - 1)) - 1, PoolBuckets - 1)

  private func ReturnSegmentToPool(seg VulkanRetainedTextSegment) {
    let cap = seg.Records.Length
    seg.ResetForReuse()
    if pooledCount >= MaxPooledSegments || cap > MaxPooledCap { return }
    var b = SegmentBucket(cap)
    if cap < (4 << b) {
      if b == 0 { return }
      b--
    }
    let list = segmentPool[b] ?? List[VulkanRetainedTextSegment](8)
    segmentPool[b] = list
    list.Add(seg)
    pooledCount++
  }

  private func TryPopPool(bucket int32, targetCap int32) VulkanRetainedTextSegment? {
    guard let list = segmentPool[bucket] else { return nil }
    if list.Count == 0 { return nil }
    let last = list.Count - 1
    let seg = list[last]
    list.RemoveAt(last)
    pooledCount--
    seg.EnsureRecordCapacity(targetCap)
    return seg
  }

  private func AcquireSegmentFromPoolOrNew(cap int32) VulkanRetainedTextSegment {
    let res = Math.Max(1, cap)
    if res > MaxPooledCap { return VulkanRetainedTextSegment(res) }
    let b = SegmentBucket(res)
    for i in b ... (Math.Min(b + 2, PoolBuckets - 1) + 1) {
      if let r = TryPopPool(i, res) { return r }
    }
    let bCap = 4 << b
    for off in 1 ... (b + 1) { if let r = TryPopPool(b - off, bCap) { return r } }
    return VulkanRetainedTextSegment(bCap)
  }

  private func RecycleSegmentCache(c VulkanTextNodeSegmentCache) {
    for i in 0 ... c.Segments.Length {
      if let seg = c.Segments[i] {
        c.Segments[i] = nil
        ReturnSegmentToPool(seg)
      }
    }
    c.Cursor = 0
    c.ClearPaintCache()
  }

  private func RequireActiveCache() VulkanTextNodeSegmentCache ->
    activeNodeSegments ?? throw InvalidOperationException("Vulkan text segment cache is not active")

  private func PeekSegment(frame SceneFrame) VulkanRetainedTextSegment? {
    let c = RequireActiveCache()
    if frame.ActiveClipChainId < 0 { throw InvalidOperationException("Vulkan text clip chain is invalid") }
    return c.Cursor < c.Segments.Length ? c.Segments[c.Cursor] : nil
  }

  private func AdvanceSegmentCursor() { RequireActiveCache().Cursor++ }

  private func CommitSegmentSlot(seg VulkanRetainedTextSegment) {
    let c = RequireActiveCache()
    let idx = c.Cursor
    c.EnsureCapacity(idx + 1)
    c.Segments[idx] = seg
    c.Cursor = idx + 1
  }

  private func AllocateSegmentId() uint64 {
    if nextSegmentId == 0uL { throw InvalidOperationException("Vulkan text segment identity overflow") }
    let id = nextSegmentId
    nextSegmentId++
    return id
  }

  private func CommitSegment(seg VulkanRetainedTextSegment) {
    if seg.Id == 0uL { seg.Id = AllocateSegmentId() }
    let ws = buildWs
    if seg.Version != 0uL && SameSegmentContent(seg, ws) {
      Array.Copy(ws.GlyphLocals, seg.GlyphLocals, ws.RecordCount)
      return
    }
    if seg.Version == uint64.MaxValue {
      throw InvalidOperationException("cached text segment version overflow")
    }
    seg.EnsureRecordCapacity(ws.RecordCount)
    seg.EnsureRunCapacity(ws.RunCount)
    Array.Copy(ws.Records, seg.Records, ws.RecordCount)
    Array.Copy(ws.GlyphLocals, seg.GlyphLocals, ws.RecordCount)
    Array.Copy(ws.Runs, seg.Runs, ws.RunCount)
    seg.Bounds = ws.Bounds
    seg.GlyphCount = ws.GlyphCount
    seg.ClipChainId = ws.ClipChainId
    seg.RecordCount = ws.RecordCount
    seg.RunCount = ws.RunCount
    seg.AtlasGeneration = ws.AtlasGeneration
    seg.Version++
  }

  private func SameSegmentContent(seg VulkanRetainedTextSegment, ws VulkanTextSegmentBuildWorkspace) bool {
    if seg.RecordCount != ws.RecordCount || seg.RunCount != ws.RunCount
      || seg.GlyphCount != ws.GlyphCount || seg.ClipChainId != ws.ClipChainId
      || seg.AtlasGeneration != ws.AtlasGeneration || !SceneSubExactBounds(seg.Bounds, ws.Bounds) {
      return false
    }
    fixed lhs *HbGpuTextInstanceRecord = seg.Records {
      fixed rhs *HbGpuTextInstanceRecord = ws.Records {
        for i in 0 ... ws.RecordCount {
          if !MemoryExtensions.SequenceEqual(
              ReadOnlySpan[uint32](lhs + i, 30), ReadOnlySpan[uint32](rhs + i, 30)) { return false }
        }
      }
    }
    for i in 0 ... ws.RunCount {
      let l = seg.Runs[i]
      let r = ws.Runs[i]
      if l.FirstInstance != r.FirstInstance || l.InstanceCount != r.InstanceCount
        || !SameResourceId(l.AtlasId, r.AtlasId) || l.PipelineKind != r.PipelineKind
        || l.ByteRangeEnd != r.ByteRangeEnd { return false }
    }
    return true
  }

  private func AddSegmentRun(
    st VulkanTextSegmentStorage, first int32, atlasId ResourceId,
    kind uint32, byteEnd uint64, hint int32 = -1) {
    if st.RunCount > 0 {
      let li = st.RunCount - 1
      var last = st.Runs[li]
      if SameResourceId(last.AtlasId, atlasId) && last.PipelineKind == kind {
        if last.InstanceCount == Int32.MaxValue {
          throw InvalidOperationException("Vulkan text segment run overflow")
        }
        last.InstanceCount++
        if byteEnd > last.ByteRangeEnd { last.ByteRangeEnd = byteEnd }
        st.Runs[li] = last
        return
      }
    }
    let ri = st.RunCount
    if ri < 0 || ri == Int32.MaxValue || first < 0 || first >= st.RecordCount {
      throw InvalidOperationException("Vulkan text segment run overflow")
    }
    st.EnsureRunCapacity(ri + 1)
    st.Runs[ri] = VulkanTextSegmentRun{
      FirstInstance: first, InstanceCount: 1, AtlasId: atlasId,
      PipelineKind: kind, ByteRangeEnd: byteEnd, AtlasSlotHint: hint,
    }
    st.RunCount = ri + 1
  }

  private func WalkTransformChain(
    frame SceneFrame, parentIdx int32, inner PrimitiveTransform,
    skipScroll bool, out res PrimitiveTransform) bool {
    var (a, b, c, d, tx, ty) = (inner.A, inner.B, inner.C, inner.D, inner.TX, inner.TY)
    var cur = parentIdx
    var steps = 0
    while cur >= 0 {
      if cur >= frame.TransformCount || steps >= frame.TransformCount {
        res = PrimitiveTransform{}
        return false
      }
      let o = frame.Transforms[cur]
      cur = o.ParentIndex
      steps++
      if skipScroll && o.IsScrollPlacement { continue }
      let (na, nb, nc, nd) = (
        o.A * a + o.C * b, o.B * a + o.D * b, o.A * c + o.C * d, o.B * c + o.D * d)
      let (ntx, nty) = (o.A * tx + o.C * ty + o.TX, o.B * tx + o.D * ty + o.TY)
      a = na
      b = nb
      c = nc
      d = nd
      tx = ntx
      ty = nty
    }
    res = PrimitiveTransform{ A: a, B: b, C: c, D: d, TX: tx, TY: ty }
    return true
  }

  private func ComposeLogicalTransform(
    frame SceneFrame, parentIdx int32, inner PrimitiveTransform, out res PrimitiveTransform) bool {
    if !WalkTransformChain(frame, parentIdx, inner, true, out res)
      || !Single.IsFinite(res.A) || !Single.IsFinite(res.B) || !Single.IsFinite(res.C)
      || !Single.IsFinite(res.D) || !Single.IsFinite(res.TX) || !Single.IsFinite(res.TY) {
      res = PrimitiveTransform{}
      return false
    }
    return true
  }

  private func TransformGlyphBounds(
    t PrimitiveTransform, x0 float32, y0 float32, x1 float32, y1 float32,
    out res ConservativeBounds) bool {
    let bx = Vector2(t.A, t.B)
    let by = Vector2(t.C, t.D)
    let tr = Vector2(t.TX, t.TY)
    let p0 = bx * x0 + by * y0 + tr
    let p1 = bx * x1 + by * y0 + tr
    let p2 = bx * x0 + by * y1 + tr
    let p3 = bx * x1 + by * y1 + tr
    let lo = Vector2.Min(Vector2.Min(p0, p1), Vector2.Min(p2, p3))
    let hi = Vector2.Max(Vector2.Max(p0, p1), Vector2.Max(p2, p3))
    if !Single.IsFinite(lo.X) || !Single.IsFinite(lo.Y) || !Single.IsFinite(hi.X)
      || !Single.IsFinite(hi.Y) || hi.X <= lo.X || hi.Y <= lo.Y {
      res = ConservativeBounds{}
      return false
    }
    res = ConservativeBounds{
      X: lo.X - 1.0F, Y: lo.Y - 1.0F, Width: hi.X - lo.X + 2.0F, Height: hi.Y - lo.Y + 2.0F,
    }
    return true
  }

  private func EncodedForeground(
    color uint32, kind uint32, mode uint32,
    out r float32, out g float32, out b float32, out a float32) {
    let p = int32(color)
    a = float32(p & 255) / 255.0F
    let mul = (kind == 0u || mode != TextEffectFill) ? a / 255.0F : 1.0F / 255.0F
    r = float32((p >> 24) & 255) * mul
    g = float32((p >> 16) & 255) * mul
    b = float32((p >> 8) & 255) * mul
  }

  private func MinimumTransformScale(a float32, b float32, c float32, d float32) float32 {
    let det = MathF.Abs(a * d - b * c)
    let len = MathF.Max(MathF.Sqrt(a * a + b * b), MathF.Sqrt(c * c + d * d))
    return det <= 0.0001F || len <= 0.0001F ? 0.0001F : MathF.Max(0.0001F, det / len)
  }

  private func ParentTransformMinimumScale(frame SceneFrame, parentIdx int32) float32 ->
    WalkTransformChain(frame, parentIdx, PrimitiveTransform{ A: 1.0F, D: 1.0F }, false, out var t)
      ? MinimumTransformScale(t.A, t.B, t.C, t.D) : 1.0F

  private func ContentBounds(node Node) ConservativeBounds -> ConservativeBounds{
    X: BoxGeometry.ContentLeft(node), Y: BoxGeometry.ContentTop(node),
    Width: BoxGeometry.ContentWidth(node), Height: BoxGeometry.ContentHeight(node),
  }

  private func AddSelectionBoxes(
    frame SceneFrame, values IReadOnlyList[float32], ox float32, y float32,
    h float32, color Color, opacity float32, xform int32) {
    if color.A <= 0.0F || opacity <= 0.0F { return }
    var i = 0
    while i + 1 < values.Count {
      let l = values[i]
      let r = values[i + 1]
      if r > l {
        AddSolid(frame, ConservativeBounds{ X: ox + l, Y: y, Width: r - l, Height: h },
          color, opacity, xform, true)
      }
      i += 2
    }
  }

  private func AddSolid(
    frame SceneFrame, bounds ConservativeBounds, color Color, opacity float32,
    xform int32, snap bool = false) {
    if color.A <= 0.0F || opacity <= 0.0F || bounds.IsEmpty { return }
    frame.AddSolidBox(SolidBoxRecord{
      Bounds: bounds, Color: PackedColor(color, opacity),
      Opacity: 1.0F, TransformIndex: xform, SnapToPixels: snap,
    })
  }

  private func PackedColor(c Color, opacity float32) uint32 ->
    Color.FromNormalized(c.R01, c.G01, c.B01, c.A01 * opacity).ToPackedRgba()

  private func BlinkVisible(v float64) bool -> (v - Math.Floor(v)) < 0.5
}

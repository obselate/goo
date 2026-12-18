package Goo

import System

internal struct SceneExtent2D {
  internal var Width uint32
  internal var Height uint32
  internal init(width uint32, height uint32) {
    Width = width
    Height = height
  }
}

internal shared class SceneGpuPacking {
  internal const PathMinPixelsPerUnit float32 = 0.0000152587890625F

  internal func SnapBorderWidth(v float32) float32 ->
    v > 0.0F ? MathF.Max(MathF.Round(v, MidpointRounding.AwayFromZero), 1.0F) : 0.0F

  internal func Quantize(v float32, maximum uint32) uint32 ->
    uint32(int32(Math.Clamp(v, 0.0F, 1.0F) * float32(maximum) + 0.5F))

  internal func PackColor(v uint32, op float32) PackedPrimitiveColor {
    let rgba = int32(v)
    let eff = Math.Clamp(float32(rgba & 255) / 255.0F * op, 0.0F, 1.0F)
    let r = int32(Quantize(float32((rgba >> 24) & 255) / 255.0F * eff, 2047u))
    let g = int32(Quantize(float32((rgba >> 16) & 255) / 255.0F * eff, 2047u))
    let b = int32(Quantize(float32((rgba >> 8) & 255) / 255.0F * eff, 1023u))
    return PackedPrimitiveColor{ Rgb: uint32(r | (g << 11) | (b << 22)), Alpha: Quantize(eff, 1023u) }
  }

  internal func PackAlphaTriplet(a uint32, b uint32, c uint32) uint32 ->
    uint32((int32(a) & 1023) | ((int32(b) & 1023) << 10) | ((int32(c) & 1023) << 20))

  internal func PackBatchedUiHeader(kind uint32, expandQuad bool) float32 ->
    BitConverter.UInt32BitsToSingle((expandQuad ? 1u : 0u) | ((kind & 7u) << 1))

  internal func FillContentTransform(ref push VulkanPrimitiveGpuRecord, b ConservativeBounds, t PrimitiveTransform, slot uint32) {
    push.rect_x = BitConverter.UInt32BitsToSingle(slot)
    push.rect_y = 0.0F
    push.rect_z = b.Width
    push.rect_w = b.Height
    push.transform0_x = t.A
    push.transform0_y = t.C
    push.transform0_z = t.A * b.X + t.C * b.Y + t.TX
    push.transform0_w = 0.0F
    push.transform1_x = t.B
    push.transform1_y = t.D
    push.transform1_z = t.B * b.X + t.D * b.Y + t.TY
    push.transform1_w = 0.0F
  }

  private func FillFourColors(ref p VulkanPrimitiveGpuRecord, c0 uint32, c1 uint32, c2 uint32, c3 uint32, op float32) {
    let p0 = PackColor(c0, op)
    let p1 = PackColor(c1, op)
    let p2 = PackColor(c2, op)
    let p3 = PackColor(c3, op)
    p.packedColors_x = p0.Rgb
    p.packedColors_y = p1.Rgb
    p.packedColors_z = p2.Rgb
    p.packedColors_w = PackAlphaTriplet(p0.Alpha, p1.Alpha, p2.Alpha)
    p.packedColorsExtra_x = p3.Rgb
    p.packedColorsExtra_y = p3.Alpha
  }

  private func InitUi(
    b ConservativeBounds, t PrimitiveTransform, slot uint32, kind uint32, exp bool,
    r0 float32, r1 float32, r2 float32, r3 float32,
    p0 float32 = 0.0F, p1 float32 = 0.0F, p2 float32 = 0.0F, p3 float32 = 0.0F,
    c uint32 = 0u, op float32 = 0.0F, fillCol bool = false) VulkanPrimitiveGpuRecord {
    let pc = fillCol ? PackColor(c, op) : PackedPrimitiveColor{}
    var p = VulkanPrimitiveGpuRecord{
      radii_x: r0, radii_y: r1, radii_z: r2, radii_w: r3,
      params_x: p0, params_y: p1, params_z: p2, params_w: p3,
      packedColors_x: pc.Rgb, packedColors_w: pc.Alpha,
    }
    FillContentTransform(ref p, b, t, slot)
    p.transform1_w = PackBatchedUiHeader(kind, exp)
    return p
  }

  private func NeedsExpand(r0 float32, r1 float32, r2 float32, r3 float32, t PrimitiveTransform) bool ->
    r0 > 0.0F || r1 > 0.0F || r2 > 0.0F || r3 > 0.0F || t.B != 0.0F || t.C != 0.0F

  internal func PackSolid(
    b ConservativeBounds, r0 float32, r1 float32, r2 float32, r3 float32,
    obw float32, obh float32, col uint32, op float32, t PrimitiveTransform, slot uint32) VulkanPrimitiveGpuRecord ->
    InitUi(b, t, slot, VulkanShaderAbi.GooUiKindSolid, NeedsExpand(r0, r1, r2, r3, t), r0, r1, r2, r3,
      SnapBorderWidth(obw), SnapBorderWidth(obh), 0.0F, 0.0F, col, op, true)

  internal func PackBorder(
    v PerEdgeBorderRecord, tw float32, rw float32, bw float32, lw float32,
    t PrimitiveTransform, slot uint32, rounded bool, rotated bool) VulkanPrimitiveGpuRecord {
    var p = InitUi(v.Bounds, t, slot, VulkanShaderAbi.GooUiKindBorder, rounded || rotated, tw, rw, bw, lw)
    p.stopPositions_x = v.RadiusTopLeft
    p.stopPositions_y = v.RadiusTopRight
    p.stopPositions_z = v.RadiusBottomRight
    p.stopPositions_w = v.RadiusBottomLeft
    FillFourColors(ref p, v.TopColor, v.RightColor, v.BottomColor, v.LeftColor, 1.0F)
    p.packedColorsExtra_z = v.ClipOwnsOuterCoverage ? 1u : 0u
    p.packedColorsExtra_w = v.Style
    return p
  }

  internal func PackGradient(
    b ConservativeBounds, rTL float32, rTR float32, rBR float32, rBL float32,
    p0 float32, p1 float32, p2 float32, p3 float32,
    frame SceneFrame, stopStart int32, stopCount int32, op float32,
    t PrimitiveTransform, slot uint32, kind uint32) VulkanPrimitiveGpuRecord {
    var p = InitUi(b, t, slot, kind, NeedsExpand(rTL, rTR, rBR, rBL, t), rTL, rTR, rBR, rBL, p0, p1, p2, p3)
    FillGradientStops(ref p, frame, stopStart, stopCount, op)
    return p
  }

  internal func FillGradientStops(ref push VulkanPrimitiveGpuRecord, frame SceneFrame, start int32, count int32, op float32) {
    let s0 = frame.GradientStops[start]
    let s1 = frame.GradientStops[start + Math.Min(1, count - 1)]
    let s2 = count >= 3 ? frame.GradientStops[start + 2] : s1
    let s3 = count >= 4 ? frame.GradientStops[start + 3] : s1
    push.stopPositions_x = s0.Offset
    push.stopPositions_y = s1.Offset
    push.stopPositions_z = s2.Offset
    push.stopPositions_w = s3.Offset
    FillFourColors(ref push, s0.Color, s1.Color, s2.Color, s3.Color, op)
    push.packedColorsExtra_z = uint32(count)
    push.packedColorsExtra_w = 0u
  }

  internal func TryPackShadowBase(v ShadowRecord, t PrimitiveTransform, slot uint32, out push VulkanPrimitiveGpuRecord) bool {
    push = VulkanPrimitiveGpuRecord{}
    if v.Bounds.IsEmpty || (!v.Inset && (v.Bounds.Width + v.Spread * 2.0F <= 0.0F
      || v.Bounds.Height + v.Spread * 2.0F <= 0.0F)) { return false }
    let blur = v.Blur > 0.0F ? v.Blur * 2.0F + 2.0F : 0.0F
    let exp = v.Inset ? MathF.Max(blur, MathF.Max(MathF.Abs(v.OffsetX), MathF.Abs(v.OffsetY)))
      : blur + MathF.Max(v.Spread, 0.0F)
    let sb = ConservativeBounds(v.Bounds.X + v.OffsetX - exp, v.Bounds.Y + v.OffsetY - exp,
      v.Bounds.Width + exp * 2.0F, v.Bounds.Height + exp * 2.0F)
    if sb.IsEmpty { return false }
    push = InitUi(sb, t, slot, VulkanShaderAbi.GooUiKindShadow, false,
      v.RadiusTopLeft, v.RadiusTopRight, v.RadiusBottomRight, v.RadiusBottomLeft,
      v.Spread, v.Blur, v.OffsetX, v.OffsetY, v.Color, 1.0F, true)
    push.packedColorsExtra_x = v.Inset ? 1u : 0u
    return true
  }

  internal func StrokeSampleInflation(
    t PrimitiveTransform, sx float32, sy float32, stroke PathStrokeStyle, includeStroke bool,
    fsx float32, fsy float32) (float32, float32) {
    let m00 = t.A * sx
    let m01 = t.C * sy
    let m10 = t.B * sx
    let m11 = t.D * sy
    let det = MathF.Abs(m00 * m11 - m01 * m10)
    if det <= 0.0000001F { return (0.0F, 0.0F) }
    let ext = includeStroke
      ? resolveShapeStrokeExtent(stroke.Width, stroke.Join, stroke.MiterLimit, stroke.Cap) : 0.0F
    let sc = (includeStroke ? ext * MathF.Max(fsx, fsy) + 1.0F : 1.0F) / det
    return ((MathF.Abs(m11) + MathF.Abs(m01)) * sc, (MathF.Abs(m10) + MathF.Abs(m00)) * sc)
  }

  internal func PackPathBand(
    v AnalyticPathBandRecord, enc PathBandEncoding, t PrimitiveTransform, slot uint32, stroke bool,
    styleOffset uint32, fsx float32, fsy float32) VulkanPrimitiveGpuRecord {
    let m00 = t.A * v.ScaleX
    let m01 = t.C * v.ScaleY
    let m10 = t.B * v.ScaleX
    let m11 = t.D * v.ScaleY
    let tx = t.A * v.TranslateX + t.C * v.TranslateY + t.TX
    let ty = t.B * v.TranslateX + t.D * v.TranslateY + t.TY
    var (infX, infY) = StrokeSampleInflation(t, v.ScaleX, v.ScaleY, v.Stroke, stroke, fsx, fsy)
    var (maxX, maxY) = (enc.MaximumX, enc.MaximumY)
    if slot == 0u && m01 == 0.0F && m10 == 0.0F {
      if m00 > 0.0F {
        let px0 = MathF.Floor((enc.MinimumX - infX) * m00 + tx)
        if Single.IsFinite(px0) {
          infX = MathF.Max(infX, enc.MinimumX - (px0 - tx) / m00)
          let px1 = MathF.Ceiling((maxX + infX) * m00 + tx)
          if Single.IsFinite(px1) { maxX = MathF.Max(maxX, (px1 - tx) / m00 - infX) }
        }
      }
      if m11 > 0.0F {
        let py0 = MathF.Floor((enc.MinimumY - infY) * m11 + ty)
        if Single.IsFinite(py0) {
          infY = MathF.Max(infY, enc.MinimumY - (py0 - ty) / m11)
          let py1 = MathF.Ceiling((maxY + infY) * m11 + ty)
          if Single.IsFinite(py1) { maxY = MathF.Max(maxY, (py1 - ty) / m11 - infY) }
        }
      }
    }
    let rgba = int32(v.FillColor)
    let eff = Math.Clamp(float32(rgba & 255) / 255.0F * v.Opacity, 0.0F, 1.0F)
    return VulkanPrimitiveGpuRecord{
      rect_x: enc.MinimumX, rect_y: enc.MinimumY, rect_z: maxX, rect_w: maxY,
      transform0_x: m00, transform0_y: m01,
      transform0_z: tx,
      transform1_x: m10, transform1_y: m11,
      transform1_z: ty,
      radii_x: MathF.Max(MathF.Sqrt(m00 * m00 + m10 * m10), PathMinPixelsPerUnit),
      radii_y: MathF.Max(MathF.Sqrt(m01 * m01 + m11 * m11), PathMinPixelsPerUnit),
      radii_z: infX, radii_w: infY,
      params_x: float32((rgba >> 24) & 255) / 255.0F * eff,
      params_y: float32((rgba >> 16) & 255) / 255.0F * eff,
      params_z: float32((rgba >> 8) & 255) / 255.0F * eff, params_w: eff,
      packedColors_x: v.AtlasWordOffset, packedColors_y: v.FillRule == 1u ? 1u : 0u,
      packedColors_z: stroke ? styleOffset : 0u, packedColors_w: slot,
    }
  }
}

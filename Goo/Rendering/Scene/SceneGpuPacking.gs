package Goo

import System

internal data struct SceneExtent2D {
  internal var Width uint32
  internal var Height uint32
}

internal shared class SceneGpuPacking {
  internal const PathMinPixelsPerUnit float32 = 0.0000152587890625F

  internal func SnapBorderWidth(value float32) float32 ->
    value > 0.0F ? MathF.Max(MathF.Round(value, MidpointRounding.AwayFromZero), 1.0F) : 0.0F

  internal func Quantize(value float32, maximum uint32) uint32 ->
    uint32(int32(Math.Clamp(value, 0.0F, 1.0F) * float32(maximum) + 0.5F))

  internal func PackColor(value uint32, opacity float32) PackedPrimitiveColor {
    let rgba = int32(value)
    let red = (rgba >> 24) & 255
    let green = (rgba >> 16) & 255
    let blue = (rgba >> 8) & 255
    let effectiveAlpha = Math.Clamp(float32(rgba & 255) / 255.0F * opacity, 0.0F, 1.0F)
    let packedRed = Quantize(float32(red) / 255.0F * effectiveAlpha, 2047u)
    let packedGreen = Quantize(float32(green) / 255.0F * effectiveAlpha, 2047u)
    let packedBlue = Quantize(float32(blue) / 255.0F * effectiveAlpha, 1023u)
    let packedAlpha = Quantize(effectiveAlpha, 1023u)
    let packedRgb = uint32(int32(packedRed) | (int32(packedGreen) << 11) | (int32(packedBlue) << 22))
    return PackedPrimitiveColor{ Rgb: packedRgb, Alpha: packedAlpha }
  }

  internal func PackAlphaTriplet(first uint32, second uint32, third uint32) uint32 ->
    uint32((int32(first) & 1023) | ((int32(second) & 1023) << 10) | ((int32(third) & 1023) << 20))

  internal func PackBatchedUiHeader(kind uint32, expandQuad bool) float32 {
    let bits = (expandQuad ? 1u : 0u) | ((kind & 7u) << 1)
    return BitConverter.UInt32BitsToSingle(bits)
  }

  internal func FillContentTransform(
    ref push VulkanPrimitiveGpuRecord,
    bounds ConservativeBounds,
    contentTransform PrimitiveTransform,
    transformSlot uint32) {
      let originX = contentTransform.A * bounds.X + contentTransform.C * bounds.Y + contentTransform.TX
      let originY = contentTransform.B * bounds.X + contentTransform.D * bounds.Y + contentTransform.TY
      push.rect_x = BitConverter.UInt32BitsToSingle(transformSlot)
      push.rect_y = 0.0F
      push.rect_z = bounds.Width
      push.rect_w = bounds.Height
      push.transform0_x = contentTransform.A
      push.transform0_y = contentTransform.C
      push.transform0_z = originX
      push.transform0_w = 0.0F
      push.transform1_x = contentTransform.B
      push.transform1_y = contentTransform.D
      push.transform1_z = originY
      push.transform1_w = 0.0F
    }

  internal func PackSolid(
    bounds ConservativeBounds,
    radiusTopLeft float32, radiusTopRight float32,
    radiusBottomRight float32, radiusBottomLeft float32,
    opaqueBorderWidth float32, opaqueBorderHeight float32,
    color uint32, opacity float32,
    contentTransform PrimitiveTransform, transformSlot uint32) VulkanPrimitiveGpuRecord {
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, bounds, contentTransform, transformSlot)
      let expand = radiusTopLeft > 0.0F || radiusTopRight > 0.0F
        || radiusBottomRight > 0.0F || radiusBottomLeft > 0.0F
        || contentTransform.B != 0.0F || contentTransform.C != 0.0F
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindSolid, expand)
      push.radii_x = radiusTopLeft
      push.radii_y = radiusTopRight
      push.radii_z = radiusBottomRight
      push.radii_w = radiusBottomLeft
      push.params_x = SnapBorderWidth(opaqueBorderWidth)
      push.params_y = SnapBorderWidth(opaqueBorderHeight)
      let packed = PackColor(color, opacity)
      push.packedColors_x = packed.Rgb
      push.packedColors_w = packed.Alpha
      return push
    }

  internal func PackBorder(
    value PerEdgeBorderRecord,
    topWidth float32, rightWidth float32, bottomWidth float32, leftWidth float32,
    contentTransform PrimitiveTransform, transformSlot uint32,
    rounded bool, rotated bool) VulkanPrimitiveGpuRecord {
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, value.Bounds, contentTransform, transformSlot)
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindBorder, rounded || rotated)
      push.radii_x = topWidth
      push.radii_y = rightWidth
      push.radii_z = bottomWidth
      push.radii_w = leftWidth
      push.stopPositions_x = value.RadiusTopLeft
      push.stopPositions_y = value.RadiusTopRight
      push.stopPositions_z = value.RadiusBottomRight
      push.stopPositions_w = value.RadiusBottomLeft
      let top = PackColor(value.TopColor, 1.0F)
      let right = PackColor(value.RightColor, 1.0F)
      let bottom = PackColor(value.BottomColor, 1.0F)
      let left = PackColor(value.LeftColor, 1.0F)
      push.packedColors_x = top.Rgb
      push.packedColors_y = right.Rgb
      push.packedColors_z = bottom.Rgb
      push.packedColors_w = PackAlphaTriplet(top.Alpha, right.Alpha, bottom.Alpha)
      push.packedColorsExtra_x = left.Rgb
      push.packedColorsExtra_y = left.Alpha
      push.packedColorsExtra_z = value.ClipOwnsOuterCoverage ? 1u : 0u
      push.packedColorsExtra_w = value.Style
      return push
    }

  internal func PackGradient(
    bounds ConservativeBounds,
    rTL float32, rTR float32, rBR float32, rBL float32,
    p0 float32, p1 float32, p2 float32, p3 float32,
    frame SceneFrame, stopStart int32, stopCount int32, opacity float32,
    contentTransform PrimitiveTransform, transformSlot uint32,
    kind uint32) VulkanPrimitiveGpuRecord {
      var push = VulkanPrimitiveGpuRecord{}
      FillContentTransform(ref push, bounds, contentTransform, transformSlot)
      let expand = rTL > 0.0F || rTR > 0.0F || rBR > 0.0F || rBL > 0.0F
        || contentTransform.B != 0.0F || contentTransform.C != 0.0F
      push.transform1_w = PackBatchedUiHeader(kind, expand)
      push.radii_x = rTL
      push.radii_y = rTR
      push.radii_z = rBR
      push.radii_w = rBL
      push.params_x = p0
      push.params_y = p1
      push.params_z = p2
      push.params_w = p3
      FillGradientStops(ref push, frame, stopStart, stopCount, opacity)
      return push
    }

  internal func FillGradientStops(
    ref push VulkanPrimitiveGpuRecord,
    frame SceneFrame, start int32, count int32, opacity float32) {
      let first = frame.GradientStops[start]
      let second = frame.GradientStops[start + Math.Min(1, count - 1)]
      let third = count >= 3 ? frame.GradientStops[start + 2] : second
      let fourth = count >= 4 ? frame.GradientStops[start + 3] : second
      push.stopPositions_x = first.Offset
      push.stopPositions_y = second.Offset
      push.stopPositions_z = third.Offset
      push.stopPositions_w = fourth.Offset
      let packedFirst = PackColor(first.Color, opacity)
      let packedSecond = PackColor(second.Color, opacity)
      let packedThird = PackColor(third.Color, opacity)
      let packedFourth = PackColor(fourth.Color, opacity)
      push.packedColors_x = packedFirst.Rgb
      push.packedColors_y = packedSecond.Rgb
      push.packedColors_z = packedThird.Rgb
      push.packedColors_w = PackAlphaTriplet(packedFirst.Alpha, packedSecond.Alpha, packedThird.Alpha)
      push.packedColorsExtra_x = packedFourth.Rgb
      push.packedColorsExtra_y = packedFourth.Alpha
      push.packedColorsExtra_z = uint32(count)
      push.packedColorsExtra_w = 0u
    }

  internal func TryPackShadowBase(
    value ShadowRecord,
    contentTransform PrimitiveTransform, transformSlot uint32,
    out push VulkanPrimitiveGpuRecord) bool {
      push = VulkanPrimitiveGpuRecord{}
      if value.Bounds.IsEmpty { return false }
      let sourceWidth = value.Bounds.Width + value.Spread + value.Spread
      let sourceHeight = value.Bounds.Height + value.Spread + value.Spread
      if !value.Inset && (sourceWidth <= 0.0F || sourceHeight <= 0.0F) { return false }
      let spread = value.Spread
      let blurExtent = value.Blur > 0.0F ? value.Blur * 2.0F + 2.0F : 0.0F
      let offsetExtent = MathF.Max(MathF.Abs(value.OffsetX), MathF.Abs(value.OffsetY))
      let expansion = value.Inset ? MathF.Max(blurExtent, offsetExtent) : blurExtent + MathF.Max(spread, 0.0F)
      let shadowBounds = ConservativeBounds{
        X: value.Bounds.X + value.OffsetX - expansion,
        Y: value.Bounds.Y + value.OffsetY - expansion,
        Width: value.Bounds.Width + expansion + expansion,
        Height: value.Bounds.Height + expansion + expansion,
      }
      if shadowBounds.IsEmpty { return false }
      FillContentTransform(ref push, shadowBounds, contentTransform, transformSlot)
      push.transform1_w = PackBatchedUiHeader(VulkanShaderAbi.GooUiKindShadow, false)
      push.radii_x = value.RadiusTopLeft
      push.radii_y = value.RadiusTopRight
      push.radii_z = value.RadiusBottomRight
      push.radii_w = value.RadiusBottomLeft
      push.params_x = spread
      push.params_y = value.Blur
      push.params_z = value.OffsetX
      push.params_w = value.OffsetY
      let packed = PackColor(value.Color, 1.0F)
      push.packedColors_x = packed.Rgb
      push.packedColors_w = packed.Alpha
      push.packedColorsExtra_x = value.Inset ? 1u : 0u
      return true
    }

  internal func StrokeSampleInflation(
    transform PrimitiveTransform,
    scaleX float32, scaleY float32,
    stroke PathStrokeStyle, includeStroke bool,
    frameScaleX float32, frameScaleY float32) (float32, float32) {
      let matrix00 = transform.A * scaleX
      let matrix01 = transform.C * scaleY
      let matrix10 = transform.B * scaleX
      let matrix11 = transform.D * scaleY
      let determinant = matrix00 * matrix11 - matrix01 * matrix10
      if MathF.Abs(determinant) <= 0.0000001F { return (0.0F, 0.0F) }
      let inverseDeterminant = 1.0F / MathF.Abs(determinant)
      var inflationX = (MathF.Abs(matrix11) + MathF.Abs(matrix01)) * inverseDeterminant
      var inflationY = (MathF.Abs(matrix10) + MathF.Abs(matrix00)) * inverseDeterminant
      if includeStroke {
        let extent = resolveShapeStrokeExtent(stroke.Width, stroke.Join, stroke.MiterLimit, stroke.Cap)
        let padding = extent * MathF.Max(frameScaleX, frameScaleY) + 1.0F
        inflationX *= padding
        inflationY *= padding
      }
      return (inflationX, inflationY)
    }

  internal func PackPathBand(
    value AnalyticPathBandRecord,
    encoding PathBandEncoding,
    contentTransform PrimitiveTransform, transformSlot uint32,
    stroke bool, styleOffset uint32,
    frameScaleX float32, frameScaleY float32) VulkanPrimitiveGpuRecord {
      let m00 = contentTransform.A * value.ScaleX
      let m01 = contentTransform.C * value.ScaleY
      let m10 = contentTransform.B * value.ScaleX
      let m11 = contentTransform.D * value.ScaleY
      let (inflationX, inflationY) = StrokeSampleInflation(
        contentTransform, value.ScaleX, value.ScaleY, value.Stroke, stroke, frameScaleX, frameScaleY)
      let rgba = int32(value.FillColor)
      let red = (rgba >> 24) & 255
      let green = (rgba >> 16) & 255
      let blue = (rgba >> 8) & 255
      let alpha = float32(rgba & 255) / 255.0F
      let effectiveAlpha = Math.Clamp(alpha * value.Opacity, 0.0F, 1.0F)
      return VulkanPrimitiveGpuRecord{
        rect_x: encoding.MinimumX,
        rect_y: encoding.MinimumY,
        rect_z: encoding.MaximumX,
        rect_w: encoding.MaximumY,
        transform0_x: m00,
        transform0_y: m01,
        transform0_z: contentTransform.A * value.TranslateX + contentTransform.C * value.TranslateY + contentTransform.TX,
        transform1_x: m10,
        transform1_y: m11,
        transform1_z: contentTransform.B * value.TranslateX + contentTransform.D * value.TranslateY + contentTransform.TY,
        radii_x: MathF.Max(MathF.Sqrt(m00 * m00 + m10 * m10), PathMinPixelsPerUnit),
        radii_y: MathF.Max(MathF.Sqrt(m01 * m01 + m11 * m11), PathMinPixelsPerUnit),
        radii_z: inflationX,
        radii_w: inflationY,
        params_x: float32(red) / 255.0F * effectiveAlpha,
        params_y: float32(green) / 255.0F * effectiveAlpha,
        params_z: float32(blue) / 255.0F * effectiveAlpha,
        params_w: effectiveAlpha,
        packedColors_x: value.AtlasWordOffset,
        packedColors_y: value.FillRule == 1u ? 1u : 0u,
        packedColors_z: stroke ? styleOffset : 0u,
        packedColors_w: transformSlot,
      }
    }
}

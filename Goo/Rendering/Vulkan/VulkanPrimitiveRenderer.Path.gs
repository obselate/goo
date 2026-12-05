package Goo

import System

internal unsafe partial class VulkanPrimitiveRenderer {
  private const PathMinPixelsPerUnit float32 = 0.0000152587890625F

  private func EmitPathPrepass(
    extent VkExtent2D,
    value AnalyticPathBandRecord,
    frame SceneFrame,
    index int32) {
      ValidateBounds(value.Bounds)
      ValidateTransformIndex(frame, value.TransformIndex)
      guard let encoding = value.Encoding else {
        throw ArgumentException("analytic path encoding is missing")
      }
      if value.FillRule != 0u && value.FillRule != 1u {
        throw NotSupportedException("Vulkan path renderer supports only NonZero and EvenOdd fill rules")
      }
      ValidateFinite(value.ScaleX, "path scale x")
      ValidateFinite(value.ScaleY, "path scale y")
      ValidateFinite(value.TranslateX, "path translate x")
      ValidateFinite(value.TranslateY, "path translate y")
      if value.ScaleX == 0.0F || value.ScaleY == 0.0F {
        throw ArgumentOutOfRangeException("path scale")
      }
      ValidateOpacity(value.Opacity)
      let atlasCapacity = pathFrameData.WordCapacity(primitiveFrameSlot)
      let atlasOffset = uint64(value.AtlasWordOffset)
      let atlasCount = uint64(value.AtlasWordCount)
      if atlasCount == 0uL || atlasOffset >= atlasCapacity || atlasCount > atlasCapacity - atlasOffset {
        throw ArgumentOutOfRangeException("analytic path atlas range")
      }
      if value.Bounds.IsEmpty {
        let _ = ActiveScissorChainId()
        return
      }
      let stroke = value.Stroke.Width > 0.0F
      if stroke {
        PrepareStroke(index, false, frame)
      }
      let transform = LocalizeTransform(ResolveTransform(frame, value.TransformIndex))
      let width = float32(extent.width)
      let height = float32(extent.height)
      let m00 = transform.A * value.ScaleX
      let m01 = transform.C * value.ScaleY
      let m10 = transform.B * value.ScaleX
      let m11 = transform.D * value.ScaleY
      let (inflationX, inflationY) = StrokeSampleInflation(transform, value.ScaleX, value.ScaleY, value.Stroke, stroke)
      let rgba = int32(value.FillColor)
      let red = (rgba >> 24) & 255
      let green = (rgba >> 16) & 255
      let blue = (rgba >> 8) & 255
      let alpha = float32(rgba & 255) / 255.0F
      let effectiveAlpha = Math.Clamp(alpha * value.Opacity, 0.0F, 1.0F)
      var record = VulkanPrimitiveGpuRecord{
        rect_x: encoding.MinimumX,
        rect_y: encoding.MinimumY,
        rect_z: encoding.MaximumX,
        rect_w: encoding.MaximumY,
        transform0_x: 2.0F * m00 / width,
        transform0_y: 2.0F * m01 / width,
        transform0_z: 2.0F * (transform.A * value.TranslateX + transform.C * value.TranslateY + transform.TX) / width - 1.0F,
        transform1_x: 2.0F * m10 / height,
        transform1_y: 2.0F * m11 / height,
        transform1_z: 2.0F * (transform.B * value.TranslateX + transform.D * value.TranslateY + transform.TY) / height - 1.0F,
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
        packedColors_z: stroke ? pathStrokeFrameData!!.StyleOffset(index, false) : 0u,
        packedColors_w: 0u,
      }
      WritePrepassRecord(ref record)
    }
}
